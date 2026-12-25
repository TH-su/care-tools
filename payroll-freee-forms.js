/* payroll-freee-forms.js — 給与の画面（payroll.html）の「帳票（freee と同じ形）」のタブ（2026-12-25 新設・本人指示）
 * ════════════════════════════════════════════════════════════════
 * ・freee 人事労務の帳票と同じ項目の並び・同じ向きで、賃金台帳（人ごと・期間）・給与明細一覧表・賞与明細一覧表を、紙（PDF）と CSV で出す
 * ・材料は2つ: freee で払った回は「過去の明細（freee）」の写し（payroll_freee_slips_*）、自社で払う回は確定した給与・賞与（payroll_bootstrap・payroll_bonus_bootstrap）。
 *   同じ支給月に両方ある時は freee の写しを使う（実際に払った方・仮置き）。確定していない月は入れず、知らせる
 * ・読むだけ。計算・保存・確定にはつながない。写しに無い項目（freee の回の労働日数・総勤務時間・標準報酬月額など）は推測で埋めず空欄にする
 * ・純関数は slipOfFreee・slipOfApp（どちらも同じ形の1人1回分にする）→ ledgerRows・listRows（表の行）→ *Csv・*Html。画面と通信は下半分
 * ・個人情報: 読んだ明細はメモリだけ。端末に残さない・console に出さない。15分で金額を隠す・鍵・覆いの時は payroll.js が reset() を呼び、遅れて届いた答えは世代で捨てる
 * ★試験・見本は架空の職員と架空の金額だけ
 */
(function (root) {
  'use strict';
  var X = typeof require === 'function' && typeof module !== 'undefined' ? require('./payroll-export.js') : root.PayrollExport;

  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function isDate(v) { return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v); }
  function isYm(v) { return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v); }
  function ymAdd(ym, n) { var t = +ym.slice(0, 4) * 12 + (+ym.slice(5, 7) - 1) + n, y = Math.floor(t / 12), m = t - y * 12 + 1; return y + '-' + (m < 10 ? '0' : '') + m; }
  function ymList(a, b) { var out = []; for (var y = a; y <= b && out.length < 36; y = ymAdd(y, 1)) out.push(y); return out; }
  function ymJa(ym) { return +ym.slice(0, 4) + '年' + (+ym.slice(5, 7)) + '月'; }
  function dJa(d) { return isDate(d) ? ymJa(d.slice(0, 7)) + (+d.slice(8, 10)) + '日' : ''; }
  function dSl(d) { return isDate(d) ? d.replace(/-/g, '/') : ''; }
  function comma(n) { var s = String(Math.abs(n)), p = s.split('.'); return (n < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (p[1] ? '.' + p[1] : ''); }
  function hmJa(min) { min = Math.round(num(min)); var a = Math.abs(min), m = a % 60; return (min < 0 ? '-' : '') + Math.floor(a / 60) + '時間' + (m < 10 ? '0' : '') + m + '分'; }
  var SEX = { M: '男性', male: '男性', '男': '男性', F: '女性', female: '女性', '女': '女性' };
  var PAY = { monthly: '月給', hourly: '時給', daily: '日給', board: '役員報酬' };

  /* ── 1. 1人1回分を同じ形にする ──
     { kind, pay_date, from, to, src, key（人の鍵）, name, emp_num, birth, gender, pay_type, entry, office, v: { 項目の鍵: 数 }, allow: [{name, amount}], ded: [{name, amount}] }
     v に鍵が無い＝その項目は分からない・無い（空欄で出す）。0 は 0 と出す */
  function put1(v, k, n) { v[k] = (v[k] || 0) + num(n); }
  function dyn(list, name, n) { for (var i = 0; i < list.length; i++) if (list[i].name === name) { list[i].amount += num(n); return; } list.push({ name: name, amount: num(n) }); }
  function newSlip(kind, pd) { return { kind: kind, pay_date: pd, from: null, to: null, src: '', key: '', name: '', emp_num: '', birth: '', gender: '', pay_type: '', entry: '', office: '', v: {}, allow: [], ded: [] }; }
  function empKey(n) { return String(n == null ? '' : n).trim(); }

  /* freee の行の名前 → 項目の鍵。無い名前は手当（控除は「その他の控除」）として、その名前の行を作る */
  var F_PAY = { '基本給': 'basic', '役員報酬': 'board', '残業代': 'otTotal', '割増賃金': 'otTotal', '欠勤控除': 'absence', '遅刻早退控除': 'late', '不足時間控除': 'short', '賞与': 'bonus' };
  var F_DED = { '健康保険料': 'health', '介護保険料': 'care', '子ども・子育て支援金': 'support', '厚生年金保険料': 'pension', '雇用保険料': 'emp', '所得税': 'tax', '住民税': 'resident', '年末調整精算': 'yearend', '年末調整還付': 'yearend' };
  var F_ER = { '健康保険料(会社負担分)': 'erHealth', '介護保険料(会社負担分)': 'erCare', '子ども・子育て支援金(会社負担分)': 'erSupport', '厚生年金保険料(会社負担分)': 'erPension', '子ども・子育て拠出金(会社負担分)': 'erChild', '子ども・子育て拠出金': 'erChild', '雇用保険料(会社負担分)': 'erEmp', '労災保険料(会社負担分)': 'erAccident' };
  var F_OT = { '法定内残業': ['inOverMin', 'inOverPay'], '時間外労働': ['overMin', 'overPay'], '所定休日労働': ['offMin', 'offPay'], '法定休日労働': ['holMin', 'holPay'], '深夜労働': ['nightMin', 'nightPay'], '60時間超時間外労働': ['over60Min', 'over60Pay'], '固定割増手当': [null, 'fixedOt'], '固定割増手当超過額': [null, 'fixedOtOver'] };
  var SI = ['health', 'care', 'support', 'pension', 'emp'];
  function siSum(v) { var s = 0; SI.forEach(function (k) { s += num(v[k]); }); return s; }

  /* m: PayrollFreeeArchive の normSlip の形 */
  function slipOfFreee(kind, pd, m) {
    var s = newSlip(kind, pd), v = s.v, ntc = 0, com = 0;
    s.src = 'freee'; s.name = String(m.name || ''); s.emp_num = empKey(m.emp_num); s.key = s.emp_num ? 'n:' + s.emp_num : 'f:' + m.emp_id;
    s.from = isDate(m.start_date) ? m.start_date : null; s.to = isDate(m.closing_date) ? m.closing_date : null;
    arr(m.payments).forEach(function (l) {
      var n = String(l.name || ''), a = num(l.amount);
      if (/通勤手当/.test(n)) { if (/非課税/.test(n)) ntc += a; else com += a; return; }
      if (F_PAY[n]) put1(v, F_PAY[n], a); else dyn(s.allow, n, a);
    });
    var non = m.taxable == null ? null : num(m.gross) - num(m.taxable);
    /* 「通勤手当」とだけある行は、非課税の合計の残りまでを非課税・超えた分を課税とする */
    if (com) { var ntRest = non == null ? com : Math.max(0, Math.min(com, non - ntc)); ntc += ntRest; if (com - ntRest) put1(v, 'commuteTax', com - ntRest); }
    if (ntc || arr(m.payments).some(function (l) { return /通勤手当/.test(String(l.name || '')); })) put1(v, 'commute', ntc);
    arr(m.deductions).forEach(function (l) { var n = String(l.name || ''); if (F_DED[n]) put1(v, F_DED[n], l.amount); else dyn(s.ded, n, l.amount); });
    arr(m.employer).forEach(function (l) { var k = F_ER[String(l.name || '').replace(/（/g, '(').replace(/）/g, ')')]; if (k) put1(v, k, l.amount); });
    arr(m.overtime).forEach(function (l) {
      var k = F_OT[l.name]; if (!k) return;
      if (k[0] && l.time != null) put1(v, k[0], l.time);
      if (k[1] && l.amount != null) put1(v, k[1], l.amount);
    });
    arr(m.attendances).forEach(function (l) {
      if (l.time == null) return;
      if (l.name === '欠勤') put1(v, 'absentDays', l.time); else if (l.name === '遅刻・早退') put1(v, 'lateMin', l.time); else if (l.name === '不足労働時間') put1(v, 'shortMin', l.time);
    });
    v.gross = num(m.gross); v.deduct = num(m.deduct); v.net = num(m.net);
    if (m.taxable != null) { v.taxable = num(m.taxable); v.nontax = non; v.taxBase = v.taxable - siSum(v); }
    v.si = siSum(v); v.transfer = m.transfer == null ? v.net : num(m.transfer);
    return s;
  }

  var A_OT = { ot_in: 'inOverPay', ot_out: 'overPay', ot_over60: 'over60Pay', ot_night: 'nightPay', ot_holiday: 'holPay', holiday_gap: 'holPay' };
  var A_DED = { health: 'health', care: 'care', support: 'support', pension: 'pension', emp: 'emp', income_tax: 'tax', resident_tax: 'resident' };
  var A_ER = { er_health: 'erHealth', er_care: 'erCare', er_support: 'erSupport', er_pension: 'erPension', er_child: 'erChild', er_emp: 'erEmp' };
  var A_ATT = { workDays: 'workDays', paidDays: 'paidDays', schedInMin: 'schedMin', legalInOverMin: 'inOverMin', legalOverMin: 'overMin', over60Min: 'over60Min', nightMin: 'nightMin', holidayMin: 'holMin', workMin: 'workMin', absentDays: 'absentDays', lateMin: 'lateMin', earlyLeaveMin: 'lateMin' };
  /* it: 給与の明細（flatItem の形）か賞与の明細（bonusNorm の形）。o: { kind, pay_date, period:{from,to}, profile（給与の設定 data）, office（名前） } */
  function slipOfApp(it, o) {
    o = o || {};
    var kind = o.kind || 'salary', s = newSlip(kind, o.pay_date), v = s.v, P = obj(o.profile), ins = obj(P.ins), com = 0, hasCom = false, adjN = 0;
    s.src = 'app'; s.name = String(it.name || ''); s.emp_num = empKey(P.freee_emp_num); s.key = s.emp_num ? 'n:' + s.emp_num : 's:' + it.staff_id;
    if (o.period) { s.from = o.period.from || null; s.to = o.period.to || null; }
    meta(s, P, o.office);
    if (obj(ins.health).on && num(obj(ins.health).std)) v.stdH = num(ins.health.std);
    if (obj(ins.pension).on && num(obj(ins.pension).std)) v.stdP = num(ins.pension.std);
    var yp = false;
    arr(it.lines).forEach(function (l) {
      var c = String(l.code || ''), a = num(l.amount), n = String(l.name || '');
      if (l.sec === 'pay') {
        if (kind === 'bonus') { if (c === 'bonus') put1(v, 'bonus', a); else dyn(s.allow, n, a); return; }
        if (c === 'commute' || c.indexOf('adj_commute:') === 0 || (/^f/.test(c) && /通勤/.test(n))) { com += a; hasCom = true; }
        else if (c === 'basic') put1(v, 'basic', a);
        else if (c === 'board') put1(v, 'board', a);
        else if (A_OT[c]) { put1(v, A_OT[c], a); put1(v, 'otTotal', a); }
        else if (c === 'absence' || c === 'leave_unpaid') put1(v, 'absence', a);
        else if (c === 'late') put1(v, 'late', a);
        else { if (c.indexOf('adj_nontax:') === 0) adjN += a; dyn(s.allow, n, a); }
      } else if (l.sec === 'deduct') {
        if (A_DED[c]) put1(v, A_DED[c], a);
        else if (c === 'tax_adjust' || /年末調整/.test(n)) { put1(v, 'yearend', a); yp = true; }
        else dyn(s.ded, n, a);
      } else if (l.sec === 'employer') { if (A_ER[c]) put1(v, A_ER[c], a); }
      else if (l.sec === 'att') { if (A_ATT[c]) put1(v, A_ATT[c], l.qty); }
    });
    var er = obj(it.employer);
    [['health', 'erHealth'], ['care', 'erCare'], ['support', 'erSupport'], ['pension', 'erPension'], ['childcare', 'erChild'], ['emp', 'erEmp']].forEach(function (k) { if (typeof er[k[0]] === 'number') put1(v, k[1], er[k[0]]); });
    v.gross = num(it.gross); v.deduct = num(it.deduct); v.net = num(it.net); v.transfer = v.net;
    v.taxable = num(it.taxable); v.nontax = v.gross - v.taxable;
    if (hasCom) { var nt = com < 0 ? com : Math.max(0, Math.min(com, v.nontax - adjN)); v.commute = nt; if (com - nt) v.commuteTax = com - nt; }
    v.si = it.si_total != null ? num(it.si_total) : (it.social != null ? num(it.social) : siSum(v));
    v.taxBase = it.tax_base != null ? num(it.tax_base) : v.taxable - v.si;
    return s;
  }
  function meta(s, P, office) {
    P = obj(P);
    s.birth = isDate(P.birth_date) ? P.birth_date : ''; s.gender = SEX[P.gender] || ''; s.pay_type = PAY[P.pay_type] || ''; s.entry = isDate(P.entry_date) ? P.entry_date : ''; s.office = String(office || '');
  }

  /* ── 2. 賃金台帳（freee の賃金台帳の項目の並び） ── t: t=文字 d=日数 h=時間 y=円 */
  var L_TOP = [['生年月日', 'birth', 't'], ['性別', 'gender', 't'], ['給与形態', 'pay_type', 't'], ['健康保険-標準報酬月額', 'stdH', 's'], ['厚生年金-標準報酬月額', 'stdP', 's'], ['賃金計算期間', 'period', 't'], ['支給月日', 'pay', 't'],
    ['労働日数', 'workDays', 'd'], ['有休取得日数', 'paidDays', 'd'], ['所定労働時間', 'schedMin', 'h'], ['法定内残業時間', 'inOverMin', 'h'], ['みなし外の法定内残業時間', 'inOverMin2', 'h'], ['時間外労働時間', 'overMin', 'h'], ['みなし外の時間外労働時間', 'overMin2', 'h'],
    ['法定休日労働時間', 'holMin', 'h'], ['深夜労働時間', 'nightMin', 'h'], ['60時間超時間外労働時間', 'over60Min', 'h'], ['総勤務時間', 'workMin', 'h'], ['欠勤日数', 'absentDays', 'd'], ['遅刻早退時間', 'lateMin', 'h'], ['不足時間', 'shortMin', 'h'], ['役員報酬', 'board', 'y'], ['基本給', 'basic', 'y']];
  var L_MID = [['割増賃金合計', 'otTotal', 'y'], ['課税通勤手当', 'commuteTax', 'y'], ['欠勤控除', 'absence', 'y'], ['遅刻早退控除', 'late', 'y'], ['不足時間控除', 'short', 'y'], ['非課税通勤手当', 'commute', 'y'], ['賞与', 'bonus', 'y'],
    ['課税支給額合計', 'taxable', 'y'], ['非課税支給額合計', 'nontax', 'y'], ['総支給額', 'gross', 'y'], ['住民税', 'resident', 'y']];
  var L_SI = [['健康保険料', 'health', 'y'], ['健康保険料(退職月分)', 'healthR', 'y'], ['介護保険料', 'care', 'y'], ['介護保険料(退職月分)', 'careR', 'y'], ['子ども・子育て支援金', 'support', 'y'], ['子ども・子育て支援金(退職月分)', 'supportR', 'y'], ['厚生年金保険料', 'pension', 'y'], ['厚生年金保険料(退職月分)', 'pensionR', 'y'],
    ['雇用保険料', 'emp', 'y'], ['社会保険料控除合計', 'si', 'y'], ['課税対象額', 'taxBase', 'y'], ['所得税', 'tax', 'y'], ['年末調整精算', 'yearend', 'y'], ['控除合計', 'deduct', 'y'], ['差引支給金額', 'net', 'y'], ['総振込額', 'transfer', 'y']];
  function names(slips, k) { var out = []; slips.forEach(function (s) { arr(s[k]).forEach(function (x) { if (out.indexOf(x.name) < 0) out.push(x.name); }); }); return out; }
  /* 手当の行は非課税通勤手当などより前（基本給の後）・その他の控除は年末調整精算の前（住民税の前に出る freee の並びは固定の住民税だけ） */
  function ledgerDefs(slips) {
    var al = names(slips, 'allow').map(function (n) { return [n, 'a:' + n, 'y']; }), dd = names(slips, 'ded').map(function (n) { return [n, 'd:' + n, 'y']; });
    var i = L_SI.map(function (x) { return x[1]; }).indexOf('yearend');
    return L_TOP.concat(al, L_MID, L_SI.slice(0, i), dd, L_SI.slice(i));
  }
  function periodJa(s) { return s.from && s.to ? dJa(s.from) + '〜' + dJa(s.to) : ''; }
  function valOf(s, key) {
    if (key === 'birth') return dSl(s.birth); if (key === 'gender') return s.gender; if (key === 'pay_type') return s.pay_type; if (key === 'period') return s.kind === 'salary' ? periodJa(s) : ''; if (key === 'pay') return dSl(s.pay_date);
    var list = key.indexOf('a:') === 0 ? s.allow : key.indexOf('d:') === 0 ? s.ded : null;
    if (list) { for (var i = 0; i < list.length; i++) if (list[i].name === key.slice(2)) return list[i].amount; return null; }
    return s.v[key] == null ? null : s.v[key];
  }
  function fmt(v, t) { if (v == null || v === '') return ''; if (t === 't') return String(v); if (t === 'h') return hmJa(v); if (t === 'd') return String(Math.round(v * 100) / 100); return comma(v); }
  /* 回の並び（列）: 給与を支給日の順、その後ろに賞与を支給日の順（freee の実物と同じ） */
  function roundsOf(slips) {
    var by = {}, out = [];
    slips.forEach(function (s) { var k = s.kind + '|' + s.pay_date; if (!by[k]) { by[k] = 1; out.push({ kind: s.kind, pay_date: s.pay_date }); } });
    return out.sort(function (a, b) { return a.kind !== b.kind ? (a.kind === 'salary' ? -1 : 1) : a.pay_date < b.pay_date ? -1 : 1; });
  }
  function roundJa(r) { return ymJa(r.pay_date.slice(0, 7)) + ' ' + (r.kind === 'bonus' ? '賞与' : '給与'); }
  function byNum(a, b) { var x = a.emp_num, y = b.emp_num; if (x && !y) return -1; if (!x && y) return 1; var c = String(x).localeCompare(String(y), 'ja', { numeric: true }); return c || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); }
  /* 人ごとに分ける。属性（生年月日など）は、分かっている回の新しい方の値を、空の回にも入れる（給与形態は回ごとの値だけ・無ければ今の設定） */
  function peopleOf(slips, metaBy) {
    var by = {}, out = [];
    slips.forEach(function (s) { if (!by[s.key]) { by[s.key] = { key: s.key, emp_num: s.emp_num, name: s.name, slips: [] }; out.push(by[s.key]); } by[s.key].slips.push(s); });
    out.forEach(function (p) {
      p.slips.sort(function (a, b) { return a.pay_date < b.pay_date ? -1 : 1; });
      p.name = p.slips[p.slips.length - 1].name || p.name;
      var m = obj(obj(metaBy)[p.key]);
      ['birth', 'gender', 'entry', 'pay_type'].forEach(function (k) {
        var last = ''; p.slips.forEach(function (s) { if (s[k]) last = s[k]; }); last = last || m[k] || '';
        p[k] = last; p.slips.forEach(function (s) { if (!s[k]) s[k] = last; });
      });
    });
    return out.sort(byNum);
  }
  /* 1人分の表: 行 = [項目, 回ごとの値…, 総合計]。列（回）は全員で同じ */
  function ledgerTable(p, rounds, defs) {
    var at = {}; p.slips.forEach(function (s) { at[s.kind + '|' + s.pay_date] = s; });
    return defs.map(function (d) {
      var sum = null, cells = rounds.map(function (r) {
        var s = at[r.kind + '|' + r.pay_date]; if (!s) return '';
        var v = valOf(s, d[1]); if (d[2] !== 't' && d[2] !== 's' && v != null) sum = (sum || 0) + v;
        return fmt(v, d[2] === 's' ? 'y' : d[2]);
      });
      return [d[0]].concat(cells, [sum == null ? '' : fmt(sum, d[2])]);
    });
  }
  function csv(rows) { return rows.map(function (r) { return r.map(function (c) { return typeof c === 'string' && /^-[\d,.]+$/.test(c) ? (/,/.test(c) ? '"' + c + '"' : c) : X.csvCell(c); }).join(','); }).join('\r\n') + '\r\n'; }
  /* 賃金台帳の CSV: 1列目が項目・1行目が回の名前・人の境目は「総合計」の列（freee の実物の形。payroll-freee-slips.js の wideOf で読み返せる） */
  function ledgerCsv(slips, metaBy) {
    var ps = peopleOf(slips, metaBy), rounds = roundsOf(slips), defs = ledgerDefs(slips), head = [''], nm = ['従業員名'], rows = defs.map(function (d) { return [d[0]]; });
    ps.forEach(function (p) {
      rounds.forEach(function (r) { head.push(roundJa(r)); nm.push(p.name); }); head.push('総合計'); nm.push('');
      ledgerTable(p, rounds, defs).forEach(function (r, i) { rows[i] = rows[i].concat(r.slice(1)); });
    });
    return csv([head, nm].concat(rows));
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* 長い文字は枠に合わせて小さくする（freee の紙も同じ・欄の高さは変えない） */
  function fs(txt, wmm, base) { var w = 0, s = String(txt); for (var i = 0; i < s.length; i++) w += s.charCodeAt(i) < 256 ? 0.58 : 1; var pt = w ? (wmm - 1.2) / 0.3528 / w : base; return Math.max(2.6, Math.min(base, Math.floor(pt * 10) / 10)); }
  function td(txt, w, base, cls, tag) { var f = fs(txt, w, base); return '<' + (tag || 'td') + (cls ? ' class="' + cls + '"' : '') + (f < base ? ' style="font-size:' + f + 'pt"' : '') + '>' + esc(txt) + '</' + (tag || 'td') + '>'; }
  /* 賃金台帳の紙: A4 横・1人1ページ・右下でなく中央下に「1 / n」（freee の実物と同じ） */
  function ledgerHtml(slips, metaBy, o) {
    var ps = peopleOf(slips, metaBy), rounds = roundsOf(slips), defs = ledgerDefs(slips), n = rounds.length + 1;
    var lw = 17.5, cw = Math.min(17, Math.floor((277 - lw) / n * 10) / 10), rh = Math.min(3, Math.floor(176 / (defs.length + 1) * 100) / 100), base = Math.min(6.2, Math.floor(rh / 0.3528 * 0.78 * 10) / 10);
    var ttl = o.from.slice(0, 4) + '年' + o.from.slice(5, 7) + '月〜' + o.to.slice(0, 4) + '年' + o.to.slice(5, 7) + '月 賃金台帳 ' + (o.corp || '');
    var html = ps.map(function (p, i) {
      return '<section class="ffp"><p class="ffp-t">' + esc(ttl + ' 従業員名：' + p.name + '　従業員番号：' + p.emp_num + '　入社日：' + p.entry) + '</p>' +
        '<table style="--rh:' + rh + 'mm;--fs:' + base + 'pt;width:' + (lw + cw * n).toFixed(1) + 'mm"><colgroup><col style="width:' + lw + 'mm">' + rounds.map(function () { return '<col style="width:' + cw + 'mm">'; }).join('') + '<col style="width:' + cw + 'mm"></colgroup>' +
        '<tbody><tr><th></th>' + rounds.map(function (r) { return td(roundJa(r), cw, base, '', 'th'); }).join('') + '<th>総合計</th></tr>' +
        ledgerTable(p, rounds, defs).map(function (r) { return '<tr>' + td(r[0], lw, base, '', 'th') + r.slice(1).map(function (c) { return r[0] === '賃金計算期間' && c ? '<td class="w" style="font-size:' + fs(c.slice(0, 13), cw, 3.6) + 'pt">' + esc(c) + '</td>' : td(c, cw, base); }).join('') + '</tr>'; }).join('') + '</tbody></table>' +
        '<p class="ffp-n">' + (i + 1) + ' / ' + ps.length + '</p></section>';
    }).join('');
    return { html: html, pages: ps.length };
  }

  /* ── 3. 給与明細一覧表・賞与明細一覧表（項目が縦・人が横・1ページ15人） ── m=分 e=会社負担（小数4けた） */
  var P_TOP = [['給与計算開始日(固定給)', 'from', 't'], ['給与計算締日(固定給)', 'to', 't'], ['給与計算開始日(変動給)', 'from', 't'], ['給与計算締日(変動給)', 'to', 't'], ['勤務・賃金設定', 'pay_type', 't'],
    ['労働日数', 'workDays', 'd'], ['所定労働時間数（分）', 'schedMin', 'm'], ['法定内残業時間数（分）', 'inOverMin', 'm'], ['みなし外の法定内残業時間数（分）', 'inOverMin2', 'm'], ['時間外労働時間数（分）', 'overMin', 'm'], ['みなし外の時間外労働時間数（分）', 'overMin2', 'm'],
    ['所定休日労働時間数（分）', 'offMin', 'm'], ['法定休日労働時間数（分）', 'holMin', 'm'], ['深夜労働時間数（分）', 'nightMin', 'm'], ['時間外労働時間（60時間超過分）', 'over60Min', 'm'], ['総勤務時間数（分）', 'workMin', 'm'], ['欠勤日数', 'absentDays', 'd'], ['遅刻早退時間数（分）', 'lateMin', 'm'], ['不足時間数（分）', 'shortMin', 'm'],
    ['役員報酬', 'board', 'y'], ['基本給', 'basic', 'y']];
  var P_MID = [['法定内残業手当', 'inOverPay', 'y'], ['時間外労働手当', 'overPay', 'y'], ['所定休日労働手当', 'offPay', 'y'], ['法定休日労働手当', 'holPay', 'y'], ['深夜労働手当', 'nightPay', 'y'], ['時間外労働手当（60時間超過・追加割増分）', 'over60Pay', 'y'], ['割増賃金実績合計', 'otTotal', 'y'],
    ['固定割増手当', 'fixedOt', 'y'], ['固定割増手当超過額', 'fixedOtOver', 'y'], ['割増賃金合計', 'otTotal', 'y'], ['通勤手当（課税）', 'commuteTax', 'y'], ['欠勤控除', 'absence', 'y'], ['遅刻早退控除', 'late', 'y'], ['不足時間控除', 'short', 'y'],
    ['課税支給額合計', 'taxable', 'y'], ['通勤手当（非課税）', 'commute', 'y'], ['非課税支給額合計', 'nontax', 'y'], ['総支給額', 'gross', 'y']];
  var P_SI = [['健康保険料', 'health', 'y'], ['介護保険料', 'care', 'y'], ['子ども・子育て支援金', 'support', 'y'], ['厚生年金保険料', 'pension', 'y'], ['雇用保険料', 'emp', 'y'], ['社会保険料等控除合計', 'si', 'y'], ['課税対象額', 'taxBase', 'y'], ['所得税', 'tax', 'y']];
  var P_END = [['年末調整精算', 'yearend', 'y'], ['控除合計', 'deduct', 'y'], ['差引支給金額', 'net', 'y']];
  var P_ER = [['健康保険料(会社負担分)', 'erHealth', 'e'], ['介護保険料(会社負担分)', 'erCare', 'e'], ['子ども・子育て支援金(会社負担分)', 'erSupport', 'e'], ['厚生年金保険料(会社負担分)', 'erPension', 'e'], ['子ども・子育て拠出金', 'erChild', 'e'], ['雇用保険料(会社負担分)', 'erEmp', 'e']];
  function listDefs(kind, slips) {
    var al = names(slips, 'allow').map(function (n) { return [n, 'a:' + n, 'y']; }), dd = names(slips, 'ded').map(function (n) { return [n, 'd:' + n, 'y']; });
    if (kind === 'bonus') return [['賞与', 'bonus', 'y']].concat(al, [['総支給額', 'gross', 'y']], P_SI, [['月次減税額（所得税の定額減税）', 'cut', 'y']], dd, P_END, P_ER);
    return P_TOP.concat(al, P_MID, P_SI, [['住民税', 'resident', 'y']], dd, P_END, [['経費精算額', 'expense', 'y'], ['総振込額', 'transfer', 'y'], ['集計対象部門', 'office', 't']], P_ER);
  }
  /* 金額・時間の無い項目は 0（freee の一覧表と同じ）。ただし freee の写しに無い勤怠の項目は、0 と書かず空欄にする */
  var UNKNOWN = { workDays: 1, schedMin: 1, workMin: 1 };
  function listCell(s, d) {
    var k = d[1], t = d[2];
    if (k === 'from' || k === 'to') return dSl(s[k]); if (k === 'office') return s.office; if (k === 'pay_type') return s.pay_type;
    var v = valOf(s, k);
    if (v == null) { if (UNKNOWN[k]) return ''; v = 0; }
    if (t === 'e') return comma(+v.toFixed(4)).split('.')[0] + '.' + v.toFixed(4).split('.')[1];
    return fmt(v, t === 'm' ? 'y' : t);
  }
  function listTable(kind, slips) {
    var ss = slips.slice().sort(byNum);
    return [['従業員名'].concat(ss.map(function (s) { return s.name; })), ['従業員番号'].concat(ss.map(function (s) { return s.emp_num; }))]
      .concat(listDefs(kind, ss).map(function (d) { return [d[0]].concat(ss.map(function (s) { return listCell(s, d); })); }));
  }
  function listCsv(kind, slips) { return csv(listTable(kind, slips)); }
  var PER = 15;
  function listHtml(kind, slips, o) {
    var t = listTable(kind, slips), n = slips.length, pages = Math.max(1, Math.ceil(n / PER)), lw = kind === 'bonus' ? 37 : 45, cw = Math.floor((286 - lw) / PER * 10) / 10;
    var rh = Math.min(3.35, Math.floor(177 / t.length * 100) / 100), base = Math.min(6, Math.floor(rh / 0.3528 * 0.78 * 10) / 10), out = [];
    for (var p = 0; p < pages; p++) {
      var k = Math.min(PER, n - p * PER);
      out.push('<section class="ffp ffp-l"><p class="ffp-t">' + esc(ymJa(o.ym) + '分 ' + (kind === 'bonus' ? '賞与' : '給与') + '明細一覧表 ' + (o.corp || '')) + '<small>（単位：円）</small></p>' +
        '<table style="--rh:' + rh + 'mm;--fs:' + base + 'pt;width:' + (lw + cw * k).toFixed(1) + 'mm"><colgroup><col style="width:' + lw + 'mm">' + Array(k + 1).join('<col style="width:' + cw + 'mm">') + '</colgroup><tbody>' +
        t.map(function (r) { return '<tr>' + td(r[0], lw, base, '', 'th') + r.slice(1 + p * PER, 1 + (p + 1) * PER).map(function (c) { return td(c, cw, base); }).join('') + '</tr>'; }).join('') +
        '</tbody></table><p class="ffp-n">' + (p + 1) + ' / ' + pages + '</p></section>');
    }
    return { html: out.join(''), pages: pages };
  }

  /* ── 4. 画面と通信 ── */
  var S = fresh();
  function fresh() { return { gen: (S && S.gen) || 0, months: null, runs: null, err: null, loading: false, noFz: false, noBonus: false, from: null, to: null, who: '', sal: '', bon: '', busy: '', msg: null, cache: {}, people: null }; }
  function reset() { var g = S.gen + 1; S = fresh(); S.gen = g; }
  function noDb(e) { var c = e && e.code; return c === '42883' || c === 'PGRST202' || c === '42P01' || c === 'PGRST205'; }
  function FA() { return root.PayrollFreeeArchive; }
  function bad(r) { var e = new Error(String((r && r.error) || 'ng')); e.payroll = r && r.error; return e; }
  function rpc(ctx, n, a) { return Promise.resolve().then(function () { return ctx.rpc(n, a); }).then(function (r) { if (r && r.ok === false) throw bad(r); return r; }); }
  function dropped(g) { if (g !== S.gen) { var e = new Error('dropped'); e.dropped = true; throw e; } }

  function loadRounds(ctx) {
    var g = S.gen; S.loading = true; S.err = null;
    Promise.all([
      rpc(ctx, 'payroll_freee_slips_months', {}).then(null, function (e) { if (!noDb(e)) throw e; return null; }),
      rpc(ctx, 'payroll_bonus_bootstrap', { p_bonus_id: null }).then(null, function (e) { if (!noDb(e)) throw e; return null; })
    ]).then(function (r) {
      if (g !== S.gen) return;
      S.months = FA() && r[0] ? FA().normMonths(r[0]) : [];
      S.runs = r[1] ? ctx.bonusNorm(r[1]).runs.filter(function (x) { return x.status === 'confirmed' || x.status === 'exported'; }) : [];
      var y = ctx.ym().slice(0, 4); S.from = y + '-01'; S.to = y + '-12'; S.loading = false;
      var sr = salRounds(ctx), br = bonRounds(); S.sal = sr.length ? sr[0].v : ''; S.bon = br.length ? br[0].v : '';
      ctx.paint();
    }).then(null, function (e) { if (g !== S.gen) return; S.loading = false; S.months = null; S.err = '読めませんでした。「もう一度読む」を押してください。'; ctx.fail(e, '帳票の読み込み'); ctx.paint(); });
  }
  /* 給与の回（新しい順）: freee の写しの回と、その後の月分（自社）。写しのある支給月は写しだけ */
  function fzSal(ym) { return arr(S.months).filter(function (m) { return m.kind === 'salary' && m.pay_date.slice(0, 7) === ym; }); }
  function salRounds(ctx) {
    var fz = arr(S.months).filter(function (m) { return m.kind === 'salary'; }), out = fz.map(function (m) { return { v: 'f:' + m.pay_date, ym: m.pay_date.slice(0, 7), label: ymJa(m.pay_date.slice(0, 7)) + '（freee で支給）' }; });
    var last = fz.length ? fz[fz.length - 1].pay_date.slice(0, 7) : ymAdd(ctx.ym(), -12);
    ymList(ymAdd(last, 1), ctx.ym() > last ? ctx.ym() : last).forEach(function (y) { out.push({ v: 'a:' + y, ym: y, label: ymJa(y) + '（このアプリ）' }); });
    return out.sort(function (a, b) { return a.v.slice(2) < b.v.slice(2) ? 1 : -1; });
  }
  function bonRounds() {
    return arr(S.months).filter(function (m) { return m.kind === 'bonus'; }).map(function (m) { return { v: 'f:' + m.pay_date, d: m.pay_date, label: dJa(m.pay_date) + '支給（freee で支給）' }; })
      .concat(arr(S.runs).filter(function (x) { return !arr(S.months).some(function (m) { return m.kind === 'bonus' && m.pay_date === x.pay_date; }); }).map(function (x) { return { v: 'b:' + x.bonus_id, d: x.pay_date, label: dJa(x.pay_date) + '支給（このアプリ）' }; }))
      .sort(function (a, b) { return a.d < b.d ? 1 : -1; });
  }
  /* 1回分を読む → { slips, ym, note }。読んだ物はメモリの控え（reset で消える）に置く */
  function readRound(ctx, v) {
    var g = S.gen;
    if (S.cache[v]) return Promise.resolve(S.cache[v]);
    var t = v.slice(0, 2), k = v.slice(2), pr;
    if (t === 'f:' || t === 'g:') {
      var kind = t === 'f:' ? 'salary' : 'bonus';
      pr = rpc(ctx, 'payroll_freee_slips_get', { p_kind: kind, p_pay_date: k }).then(function (r) { return { ym: k.slice(0, 7), slips: FA().normRows(r).map(function (m) { return slipOfFreee(kind, k, m); }), note: '' }; });
    } else if (t === 'a:') {
      pr = rpc(ctx, 'payroll_bootstrap', { p_ym: k }).then(function (r) {
        var b = ctx.normBoot(r); keepPeople(ctx, b);
        if (!b.run || (b.run.status !== 'confirmed' && b.run.status !== 'exported')) return { ym: k, slips: [], note: ymJa(k) + 'の給与はまだ確定していないので入れていません' };
        var pm = {}; b.profiles.forEach(function (p) { pm[p.staff_id] = p.data; });
        return { ym: k, app: k, note: '', slips: b.items.map(function (it) {
          return slipOfApp(it, { kind: 'salary', pay_date: isDate(it.pay_date) ? it.pay_date : ctx.payDateOf(k), period: it.frozen_period || b.period, profile: pm[it.staff_id], office: ctx.officeName(obj(b.staff_info[it.staff_id]).office) });
        }) };
      });
    } else {
      pr = rpc(ctx, 'payroll_bonus_bootstrap', { p_bonus_id: k }).then(function (r) {
        var b = ctx.bonusNorm(r), pm = {}; b.profiles.forEach(function (p) { pm[p.staff_id] = p.data; });
        if (!b.run || b.run.status === 'draft') return { ym: k.slice(0, 7), slips: [], note: 'この賞与はまだ確定していないので入れていません' };
        return { ym: b.run.pay_date.slice(0, 7), bonus: k, note: '', slips: b.items.map(function (it) { return slipOfApp(it, { kind: 'bonus', pay_date: b.run.pay_date, profile: pm[it.staff_id] }); }) };
      });
    }
    return pr.then(function (x) { dropped(g); S.cache[v] = x; return x; });
  }
  /* 今の給与の設定から、人の属性（生年月日・性別・入社日・給与形態）を従業員番号で引けるようにする（freee の写しには無いため） */
  function keepPeople(ctx, b) {
    S.people = S.people || {};
    arr(b.profiles).forEach(function (p) {
      var s = newSlip('salary', ''), P = obj(p.data), n = empKey(P.freee_emp_num); if (p.none) return;
      meta(s, P, ''); s.name = p.name;
      S.people[n ? 'n:' + n : 's:' + p.staff_id] = s;
    });
  }
  function needPeople(ctx) { if (S.people) return Promise.resolve(); var g = S.gen; return rpc(ctx, 'payroll_bootstrap', { p_ym: ctx.ym() }).then(function (r) { dropped(g); keepPeople(ctx, ctx.normBoot(r)); }); }
  function seq(list, fn) { var out = []; return list.reduce(function (p, x) { return p.then(function () { return fn(x); }).then(function (r) { out.push(r); }); }, Promise.resolve()).then(function () { return out; }); }
  /* 賃金台帳の期間の回 */
  function ledgerRoundIds(ctx) {
    var ids = [], cur = ctx.ym();
    ymList(S.from, S.to).forEach(function (y) { var f = fzSal(y); if (f.length) f.forEach(function (m) { ids.push('f:' + m.pay_date); }); else if (y <= cur && arr(salRounds(ctx)).some(function (r) { return r.v === 'a:' + y; })) ids.push('a:' + y); });
    bonRounds().forEach(function (r) { var y = r.d.slice(0, 7); if (y >= S.from && y <= S.to) ids.push(r.v.slice(0, 2) === 'f:' ? 'g:' + r.d : r.v); });
    return ids;
  }
  /* 記録: 自社の確定した月・賞与の回があればその回に、freee の回だけなら「明細の印刷」として残す（freee の回を読んだことは読む口が別に残す） */
  function log(ctx, rs, kind) {
    var a = rs.filter(function (r) { return r.app; }).pop(), b = rs.filter(function (r) { return r.bonus; }).pop();
    if (a) return rpc(ctx, 'payroll_export_log', { p_ym: a.app, p_kind: kind });
    if (b) return rpc(ctx, 'payroll_bonus_export_log', { p_bonus_id: b.bonus, p_kind: 'ledger' });
    return rpc(ctx, 'payroll_export_log', { p_ym: rs[rs.length - 1].ym, p_kind: 'payslip' });
  }
  /* what: ledger|salary|bonus・how: pdf|csv */
  function go(ctx, what, how) {
    if (S.busy || !S.months) return;
    var ids = what === 'ledger' ? ledgerRoundIds(ctx) : what === 'salary' ? [S.sal] : [S.bon.slice(0, 2) === 'f:' ? 'g:' + S.bon.slice(2) : S.bon], g = S.gen;
    if (what === 'ledger' && S.from > S.to) { S.msg = ['warn', '期間の始まりが終わりより後になっています。']; ctx.paint(); return; }
    ids = ids.filter(Boolean);
    if (!ids.length) { S.msg = ['warn', 'その期間に支給した給与・賞与がありません。']; ctx.paint(); return; }
    S.busy = what + how; S.msg = null; ctx.paint();
    needPeople(ctx).then(function () { return seq(ids, function (v) { return readRound(ctx, v); }); }).then(function (rs) {
      dropped(g);
      var slips = []; rs.forEach(function (r) { slips = slips.concat(r.slips.map(function (s) { return Object.assign({}, s); })); });
      if (what === 'ledger' && S.who) slips = slips.filter(function (s) { return s.key === S.who; });
      var notes = rs.map(function (r) { return r.note; }).filter(Boolean);
      slips.forEach(function (s) { var m = S.people && S.people[s.key]; if (m) ['birth', 'gender', 'entry', 'pay_type'].forEach(function (k) { if (!s[k]) s[k] = m[k]; }); });
      if (!slips.length) { S.busy = ''; S.msg = ['warn', notes.join('。') || '出す明細がありません。']; ctx.paint(); return null; }
      var used = rs.filter(function (r) { return r.slips.length; });
      return log(ctx, used, what === 'ledger' ? 'ledger' : 'csv').then(function () {
        dropped(g);
        var ym = used[0].ym, name = 'payroll-' + (what === 'ledger' ? 'wage-ledger-' + S.from + '-' + S.to : what + '-list-' + ym) + '.csv';
        S.busy = '';
        if (how === 'csv') ctx.download({ name: name, text: what === 'ledger' ? ledgerCsv(slips, S.people) : listCsv(what, slips) });
        else { var h = what === 'ledger' ? ledgerHtml(slips, S.people, { from: S.from, to: S.to, corp: ctx.corp() }) : listHtml(what, slips, { ym: ym, corp: ctx.corp() }); ctx.print(h.html, h.pages); }
        S.msg = notes.length ? ['warn', notes.join('。') + '。'] : ['ok', how === 'csv' ? 'CSV を書き出しました。使い終わったら消してください。' : '印刷の画面を開きました。PDF にする時は、送信先で「PDF に保存」を選んでください。'];
        ctx.paint();
      });
    }).then(null, function (e) {
      if (e && e.dropped) return; if (g !== S.gen) return;
      S.busy = ''; S.msg = ['ng', '作れませんでした。少し待ってからもう一度押してください。']; ctx.fail(e, '帳票'); ctx.paint();
    });
  }
  function sel(id, list, cur) { return '<select id="' + id + '">' + list.map(function (x) { return '<option value="' + esc(x.v) + '"' + (x.v === cur ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') + '</select>'; }
  function btns(what, off) {
    return '<button type="button" class="btn pri" data-act="ff-go" data-what="' + what + '" data-how="pdf"' + (off || S.busy ? ' disabled' : '') + '>' + (S.busy === what + 'pdf' ? '作っています…' : '印刷・PDF') + '</button>' +
      '<button type="button" class="btn" data-act="ff-go" data-what="' + what + '" data-how="csv"' + (off || S.busy ? ' disabled' : '') + '>' + (S.busy === what + 'csv' ? '作っています…' : 'CSV') + '</button>';
  }
  function html(ctx) {
    var h = '<div class="cd"><h2>帳票（freee と同じ形）</h2><p class="help">freee 人事労務の帳票と同じ項目の並びで出します。freee で支給した分は freee の明細の写しから、このアプリで支給した分は確定した給与・賞与から作ります。</p>';
    if (S.err) return h + '<div class="band ng" role="alert">' + esc(S.err) + '</div><button type="button" class="btn" data-act="ff-reload">もう一度読む</button></div>';
    if (!S.months) {
      if (!S.loading && ctx.live()) Promise.resolve().then(function () { if (!S.months && !S.loading && !S.err && ctx.live()) loadRounds(ctx); });
      return h + '<div aria-busy="true"><span class="skel w8"></span><span class="skel w6"></span></div></div>';
    }
    if (S.msg) h += '<div class="band ' + S.msg[0] + '" role="status">' + esc(S.msg[1]) + '</div>';
    h += '</div>';
    var who = [{ v: '', label: '全員' }].concat(whoList().map(function (p) { return { v: p.key, label: (p.emp_num ? p.emp_num + ' ' : '') + p.name }; }));
    h += '<div class="cd"><h2>賃金台帳</h2><div class="row"><label>期間 <input type="month" id="ff-from" value="' + esc(S.from) + '"></label><span>〜</span><label><span class="help">終わり</span> <input type="month" id="ff-to" value="' + esc(S.to) + '"></label>' +
      '<label>職員 ' + sel('ff-who', who, S.who) + '</label>' + btns('ledger') + '</div><p class="help">A4 横・1人1枚。月は支給した月です。freee の写しに無い項目（労働日数・有休取得日数・所定労働時間・総勤務時間・標準報酬月額）は、freee で支給した月では空欄になります。</p></div>';
    var sr = salRounds(ctx), br = bonRounds();
    h += '<div class="cd"><h2>給与明細一覧表</h2><div class="row"><label>支給した月 ' + sel('ff-sal', sr, S.sal) + '</label>' + btns('salary', !sr.length) + '</div><p class="help">A4 横・1枚に15人。</p></div>';
    h += '<div class="cd"><h2>賞与明細一覧表</h2>' + (br.length ? '<div class="row"><label>支給した日 ' + sel('ff-bon', br, S.bon) + '</label>' + btns('bonus') + '</div><p class="help">A4 横・1枚に15人。</p>' : '<p class="empty">支給した賞与がありません。</p>') + '</div>';
    h += '<div class="cd"><h2>そのほかの帳票の場所</h2><ul class="help"><li>給与明細・賞与明細: 「給与明細」「賞与」のタブ</li><li>振込データ・仕訳: 「振込と書き出し」のタブ</li><li>源泉徴収票: 「年末調整」のタブ</li>' +
      '<li>出勤簿・タイムカード・日別と月別のデータ・年次有給休暇管理簿: <a href="kintai.html">勤怠管理</a>の「締めと出力」</li><li>労働者名簿: <a href="staff-master.html">職員マスタ</a></li></ul></div>';
    return h;
  }
  function whoList() {
    var by = {}, out = []; function add(k, n, nm) { if (k && !by[k]) { by[k] = 1; out.push({ key: k, emp_num: n, name: nm }); } }
    Object.keys(S.cache).forEach(function (v) { S.cache[v].slips.forEach(function (s) { add(s.key, s.emp_num, s.name); }); });
    Object.keys(S.people || {}).forEach(function (k) { add(k, k.slice(0, 2) === 'n:' ? k.slice(2) : '', S.people[k].name); });
    return out.sort(byNum);
  }
  function onClick(ctx, act, b) {
    if (act === 'ff-reload') { reset(); ctx.paint(); }
    else if (act === 'ff-go') go(ctx, b.getAttribute('data-what'), b.getAttribute('data-how') === 'csv' ? 'csv' : 'pdf');
  }
  function onChange(ctx, t) {
    var v = String(t.value || '');
    if (t.id === 'ff-from' && isYm(v)) S.from = v; else if (t.id === 'ff-to' && isYm(v)) S.to = v;
    else if (t.id === 'ff-who') S.who = v; else if (t.id === 'ff-sal') S.sal = v; else if (t.id === 'ff-bon') S.bon = v; else return;
    S.msg = null;
  }
  /* 読み込み済みの今の月（bs）から職員の並びを先に作る（開いてすぐ職員を選べるように・読み直しはしない） */
  function seed(ctx, bs) { if (bs && !S.people) keepPeople(ctx, bs); }

  var api = { html: html, onClick: onClick, onChange: onChange, reset: reset, seed: seed,
    slipOfFreee: slipOfFreee, slipOfApp: slipOfApp, peopleOf: peopleOf, ledgerDefs: ledgerDefs, ledgerTable: ledgerTable, roundsOf: roundsOf, ledgerCsv: ledgerCsv, ledgerHtml: ledgerHtml, listTable: listTable, listCsv: listCsv, listHtml: listHtml, _state: function () { return S; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PayrollFreeeForms = api;
})(typeof window !== 'undefined' ? window : this);
