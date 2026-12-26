/* payroll-getsuhen.js — 昇給などの後に、社会保険の等級の見直し（随時改定・月額変更届）が要る人を見つける部品（2026-12-26 本人指示「市販アプリと比べて良い機能を取り込む」・位置と文は仮置き）
 *
 * ・見つけて知らせるだけ。給与の設定（標準報酬）は書き換えない・届は作らない。計算・保存・確定の動きは変えない。
 * ・材料は payroll.js がカードを開いた時に読んだ、開いた月までの4か月分の給与（メモリだけ・端末に残さない・外へ送らない）。この部品は通信しない。
 * ・決まりの出典: 日本年金機構「随時改定（月額変更届）」（2026-12-25 に確かめた）
 *     1) 固定的賃金に変動  2) 変動月からの3か月の報酬の平均の等級が、今の等級と2等級以上違う（上限・下限の1等級の例外あり）  3) 3か月とも支払基礎日数17日以上
 *     固定的賃金の向きと等級の向きが逆の時は対象外。改定は変動後の報酬を初めて払った月から4か月目。
 * ・厚生年金の等級は、改定する月（保険料の対象月）の上限で引く（2027年9月から段階的に上がる・payroll-rates.js の PENSION_TOP）。
 * ・給与の期間の途中の昇給は、新しい額が1か月分そろった支給の月から数え、「確かめる」にする（「随時改定」のタブと同じく、対象と言い切らない）。
 * ・この画面で分からない物（休職給・さかのぼりの昇給の差額・現物の支給・手で入れた一時の支給・短時間労働者の11日の特例）は数えず、札の下の文で断る。
 * ・純関数（fixedDiff・pay・baseDays・segOf・gradeOf・step・judge）は check/unit/payroll_getsuhen_test.js で確かめる。
 */
(function (root) {
  'use strict';
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function isDate(d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function yen(v) { return Math.round(num(v)).toLocaleString('ja-JP'); }
  function dayNo(d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)) / 86400000; }
  function shiftYm(v, n) { var t = +v.slice(0, 4) * 12 + (+v.slice(5, 7)) - 1 + n, y = Math.floor(t / 12), m = t - y * 12 + 1; return y + '-' + (m < 10 ? '0' : '') + m; }
  /* 日付を月だけずらす（給与の期間の始まりの日に使う。月末が無い月は月末に収める） */
  function shiftDate(d, n) { var m = shiftYm(d.slice(0, 7), n), last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate(), dd = Math.min(+d.slice(8), last); return m + '-' + (dd < 10 ? '0' : '') + dd; }

  /* 定義の表（code → def）。支給で社会保険の対象でない手当、控除で「賃金から外す」の印を見る */
  function siOff(defs, code) { var d = obj(obj(defs)[code]); return obj(d.attrs).social_ins === false; }
  function wageOut(defs, code) { var d = obj(obj(defs)[code]); return d.sec === 'deduct' && obj(d.attrs).wage_out === true; }
  function amounts(list) { var o = {}; arr(list).forEach(function (a) { if (a && typeof a.code === 'string') o[a.code] = (o[a.code] || 0) + num(a.amount); }); return o; }
  /* 固定的賃金の変化: 前の月と今の月の給与の設定（profile の data）を比べる。勤怠から数える手当（kt_）は額が設定に無いので見ない。
     返すのは { items: [{ name, d }], dir: 1 上がった・-1 下がった・0 変わらない・null 上がった物と下がった物がある、または給与形態・時給の人の1日の時間が変わった } */
  /* 勤怠で数える手当（明細の行 fkt_）の単価の変化: 両方の月の確定した明細にあり、どちらも単価が分かる時だけ比べる（1日の通勤手当・オンコールなど） */
  function ktUnits(item) { var o = {}; arr(obj(item).lines).forEach(function (l) { if (l && l.sec === 'pay' && /^fkt_/.test(String(l.code || '')) && typeof l.unit === 'number' && isFinite(l.unit)) o[l.code] = { u: l.unit, name: l.name }; }); return o; }
  function ktDiff(ia, ib, defs) {
    var x = ktUnits(ia), y = ktUnits(ib);
    return Object.keys(y).sort().filter(function (c) { return x[c] && x[c].u !== y[c].u && !siOff(defs, c.slice(1)); }).map(function (c) { return { name: (y[c].name || '勤怠の手当') + 'の単価', d: y[c].u - x[c].u }; });
  }
  function dirOf(items) {
    var up = items.some(function (o) { return o.d > 0; }), dn = items.some(function (o) { return o.d < 0; });
    return !items.length ? 0 : (up && dn) || items.some(function (o) { return o.d == null || o.loose; }) ? null : up ? 1 : -1;
  }
  function fixedDiff(a, b, defs) {
    a = obj(a); b = obj(b);
    var out = [];
    function add(name, x, y, sign, loose) { var d = (num(y) - num(x)) * (sign || 1); if (d) out.push(loose ? { name: name, d: d, loose: true } : { name: name, d: d }); }
    if (a.pay_type !== b.pay_type) { out.push({ name: '給与形態', d: null }); }
    else {
      if (b.pay_type === 'board') add('役員報酬', a.board_pay, b.board_pay); else add(b.pay_type === 'hourly' ? '時給' : b.pay_type === 'daily' ? '日給' : '基本給', a.base, b.base);
      if ((b.pay_type === 'hourly' || b.pay_type === 'daily') && a.day_hours != null && b.day_hours != null && num(a.day_hours) !== num(b.day_hours)) { out.push({ name: '1日の労働時間', d: null }); }
    }
    var x = amounts(a.allowances), y = amounts(b.allowances), k, keys = {};
    for (k in x) keys[k] = 1; for (k in y) keys[k] = 1;
    Object.keys(keys).sort().forEach(function (c) { if (/^kt_/.test(c) || siOff(defs, c)) return; var df = obj(obj(defs)[c]); add(df.name || '手当', x[c], y[c], 1, (!df.calc || df.calc === 'fixed') && obj(df.attrs).fixed_wage === false); });
    add('通勤手当', obj(a.commute).monthly, obj(b.commute).monthly);
    x = amounts(a.deductions); y = amounts(b.deductions); keys = {};
    for (k in x) keys[k] = 1; for (k in y) keys[k] = 1;
    Object.keys(keys).sort().forEach(function (c) { if (wageOut(defs, c)) add(obj(obj(defs)[c]).name || '賃金から外す控除', x[c], y[c], -1); });
    return { items: out, dir: dirOf(out) };
  }
  /* その月の報酬: 支給の行の合計から、非課税の調整（adj_nontax）と社会保険の対象でない手当を除く。調整の行があれば adj を立てる（臨時の支払いかもしれないため確かめてもらう） */
  function pay(item, defs) {
    var o = { amount: 0, adj: false };
    arr(obj(item).lines).forEach(function (l) {
      if (!l || l.sec !== 'pay') return;
      var c = String(l.code || '');
      if (/^adj_nontax:/.test(c)) return;
      if (/^f/.test(c) && siOff(defs, c.slice(1))) return;
      if (/^adj:/.test(c) && num(l.amount)) o.adj = true;
      o.amount += num(l.amount);
    });
    return o;
  }
  /* 支払基礎日数。月給・役員は暦の日数（在籍の間だけ・欠勤がある月は 働く予定の日数−欠勤）、時給・日給は出勤した日＋働いていない日の有休。分からない時は null */
  function baseDays(p, row, per) {
    p = obj(p);
    if (!per || !isDate(per.from) || !isDate(per.to)) return null;
    var f = isDate(p.entry_date) && p.entry_date > per.from ? p.entry_date : per.from, t = isDate(p.retire_date) && p.retire_date < per.to ? p.retire_date : per.to;
    var cal = Math.max(0, dayNo(t) - dayNo(f) + 1), noAtt = p.no_attendance === true || p.pay_type === 'board';
    var r = row && typeof row === 'object' ? row : null, imp = !!(r && (r.imported === true || (r.imported && typeof r.imported === 'object' && r.imported.source && r.imported.source !== 'none')));   /* payroll.js の attFromKintai は true に直す */
    if (p.pay_type === 'hourly' || p.pay_type === 'daily') {
      if (!r || p.no_attendance === true) return null;
      return Math.max(0, num(r.workDays)) + (imp ? 0 : Math.ceil(Math.max(0, num(r.paidOffDays != null ? r.paidOffDays : r.paidDays))));
    }
    if (noAtt) return cal;
    if (!r) return null;
    /* 勤務も有休も無い月は給与を払わない（2026-12-26 本人指示・payroll-calc.js の NO_WORK）ので、基礎日数も 0（数字の無い控えは今までどおり） */
    if (r.workMin != null && r.workDays != null && !['workMin', 'workDays', 'schedInMin', 'legalInOverMin', 'legalOverMin', 'holidayMin', 'paidDays', 'paidMin', 'hourlyPaidMin', 'specialPaidDays', 'specialPaidMin'].some(function (k) { return num(r[k]) > 0; })) return 0;
    var ab = num(r.absentDays) + num(r.specialUnpaidDays) + num(r.compDays);
    if (!(ab > 0)) return cal;
    return num(r.schedDays) > 0 ? Math.max(0, num(r.schedDays) - ab) : null;
  }
  /* 改定日で区切って計算した明細か（payroll-calc.js の mergeSegLines の根拠「4/16〜5/15：…」・payroll-zuiji.js と同じ見分け方） */
  function segOf(item) { return arr(obj(item).lines).some(function (l) { return l && l.sec === 'pay' && /^\d{1,2}\/\d{1,2}〜\d{1,2}\/\d{1,2}：/.test(String(l.basis || '')); }); }
  /* 標準報酬月額 → 等級（kind: health・pension・ym は保険料の対象月で任意＝渡さなければ今の上限）。表に無ければ null */
  function gradeOf(R, kind, std, ym) {
    if (!R || typeof R.isStd !== 'function' || !R.isStd(kind, std, ym)) return null;
    var g = R.grade(std, ym); return g && g[kind].std === std ? g[kind].grade : null;
  }
  /* 今の標準報酬と3か月の平均から、等級の差が見直しの差に届くか。返す: { from, to, std, d, hit: true|false, ask: 前の報酬月額を確かめないと言えない例外,
     cap: 'new' 上がった後の厚年の上限に1等級の差で届いた・'move' 上限が上がる時に前の上限だった人（年金事務所の決定で変わることがある）。どちらも対象と言い切らない }
     厚年の上限（top）は改定する月 ym で決まる。上限の1つ下から上がる例外の額（hi・今は 665,000円）は、上限が上がった後の額の公表が 2026-12-26 の時点で見つからないので、
     上がった後は額で分けず、1等級の差で上限に届いた人を全部 ask にする（「随時改定」のタブも同じ） */
  var TOP = 99999999;
  function step(R, kind, std, avg, ym) {
    var a = gradeOf(R, kind, std, ym), g = R && R.grade(avg, ym); if (a == null || !g) return null;
    var b = g[kind].grade, s = g[kind].std, d = b - a, hit = Math.abs(d) >= 2, ask = false, H = kind === 'health', cap = null;
    if (!hit && d) {
      var top = R.grade(TOP, ym)[kind].grade, old = top, raised = false, hi = H ? 1415000 : 665000, lo = H ? 53000 : 83000;
      if (!H) {
        raised = top !== R.grade(TOP).pension.grade;
        if (ym) old = R.grade(TOP, shiftYm(ym, -2)).pension.grade;   /* 翌月徴収では、上がった月とその次の月の改定まで、給与の設定は前の上限のまま */
      }
      if (d === 1 && a === old && old < top) { hit = true; ask = true; cap = 'move'; }
      else if (d === 1 && a === top - 1 && raised) { hit = true; ask = true; cap = 'new'; }
      else if (d === 1 && a === top - 1 && avg >= hi) hit = true;
      else if (d === -1 && a === 2 && avg < lo) hit = true;
      else if ((d === 1 && a === 1) || (d === -1 && (a === top || a === old))) { hit = true; ask = true; }   /* 前の報酬月額が下限より下・上限より上だった人だけが対象 */
    }
    return { from: a, to: b, was: std, std: s, d: d, hit: hit, ask: ask, cap: cap };
  }
  function insOn(ins, per) { ins = obj(ins); return ins.on === true && num(ins.std) > 0 && !(isDate(ins.to) && per && ins.to < per.from) && !(isDate(ins.from) && per && ins.from > per.to); }

  /* 判定。months は古い順に4か月: { ym, period, defs, profiles: { sid: data }, names: { sid: 氏名 }, from: { sid: その版の適用開始日 }, items: { sid: item }（確定した回が無い月は null）, ytd: { sid: 総支給 }（freee の累計）, rows: { sid: 勤怠の控えの行 } }
     返す: { done: [変動月から3か月そろった人], wait: [途中の人], off: [等級は2つ以上違うが、対象外の人], start, revise: 改定の月, payYm: 新しい保険料を引く支給の月, applyFrom: 給与の設定の適用開始日 } */
  function judge(months, opt) {
    opt = opt || {};
    var R = opt.rates, M = arr(months), out = { done: [], wait: [], off: [], start: null, revise: null, payYm: null, applyFrom: null };
    if (M.length !== 4 || !R) return out;
    var last = M[3], plan = function (i) { var s = M[i].ym, n = opt.siMonth === 'current' ? 3 : 4; return { start: s, revise: shiftYm(s, 3), payYm: shiftYm(s, n), applyFrom: isDate(obj(M[i].period).from) ? shiftDate(M[i].period.from, n) : null }; };
    var p1 = plan(1); out.start = p1.start; out.revise = p1.revise; out.payYm = p1.payYm; out.applyFrom = p1.applyFrom;
    Object.keys(obj(last.profiles)).sort().forEach(function (sid) {
      var pr = obj(last.profiles[sid]), ins = obj(pr.ins), kinds = ['health', 'pension'].filter(function (k) { return insOn(ins[k], last.period); });
      if (!kinds.length || pr.exclude === true) return;
      var name = obj(last.names)[sid] || sid;
      function wages(from) {
        var o = { sum: 0, n: 0, src: [], days: [], lack: false, adj: false, ytd: false, few: false, dayNg: false };
        for (var i = from; i < 4; i++) {
          var m = M[i], it = m.items ? (has(m.items, sid) ? m.items[sid] : null) : null, v = null;
          if (it) { var w = pay(it, m.defs); v = w.amount; if (w.adj) o.adj = true; }
          else if (!m.items && m.ytd && has(m.ytd, sid)) { v = num(m.ytd[sid]); o.ytd = true; }
          if (v == null) { o.lack = true; continue; }
          o.sum += v; o.n++; o.src.push({ ym: m.ym, amount: v });
          var bd = baseDays(obj(m.profiles)[sid], obj(m.rows)[sid], m.period); o.days.push(bd);
          if (bd == null) o.dayNg = true; else if (bd < 17) o.few = true;
        }
        o.avg = o.n ? Math.floor(o.sum / o.n) : null;
        return o;
      }
      function stepsOf(avg, i) { var s = {}; kinds.forEach(function (k) { s[k] = avg == null ? null : step(R, k, num(ins[k].std), avg, plan(i).revise); }); return s; }
      function changeAt(i) {
        if (!has(obj(M[i - 1].profiles), sid) || !has(obj(M[i].profiles), sid)) return { items: [], dir: 0 };
        var it = fixedDiff(M[i - 1].profiles[sid], M[i].profiles[sid], M[i].defs).items.concat(ktDiff(obj(M[i - 1].items)[sid], obj(M[i].items)[sid], M[i].defs));
        return { items: it, dir: dirOf(it) };
      }
      /* 前の月分の途中から効く設定での変化か（明細に区切りがある・版の適用開始日が前の月分の途中）。給与の設定は期間の初日の版どうしを比べるので、途中の昇給は次の月（新しい額が1か月分そろった月）の変化に出る */
      function midAt(i) {
        var f = obj(M[i].from)[sid], a = obj(M[i - 1].period).from, b = obj(M[i].period).from;
        return (segOf(obj(M[i - 1].items)[sid]) || (isDate(f) && isDate(a) && isDate(b) && f > a && f < b)) && fixedDiff(obj(M[i - 1].profiles)[sid], obj(M[i].profiles)[sid], M[i].defs).items.length > 0;
      }
      /* 勤怠で数える手当を受けているのに、変わった月か前の月の単価を比べられない（freee の月など） */
      function ktUnknown() { return [1, 2, 3].some(function (i) { return arr(obj(obj(M[i].items)[sid]).lines).some(function (l) { return l && /^fkt_/.test(String(l.code || '')) && num(l.amount) && !siOff(M[i].defs, String(l.code).slice(1)); }); }) && !(obj(M[0].items)[sid] && obj(M[1].items)[sid]); }
      var ch = changeAt(1), w = wages(1), st = stepsOf(w.avg, 1), hits = kinds.filter(function (k) { return st[k] && st[k].hit; });
      var row = { sid: sid, name: name, start: M[1].ym, change: ch, avg: w.avg, pays: w.src, days: w.days, steps: st, why: [] };
      if (ch.items.length) {
        if (w.lack) { row.state = 'check'; row.why.push('3か月の総支給がそろっていません'); out.done.push(row); }
        else if (!hits.length) { row.state = 'none'; out.done.push(row); }
        else {
          var same = ch.dir == null || hits.some(function (k) { return st[k].d * ch.dir > 0 || st[k].cap === 'move'; });   /* 上限が上がる時の +1 は賃金の上げ下げと関係が無い */
          if (!same) { row.state = 'off'; row.why.push('固定の賃金の上げ下げと、等級の上げ下げが逆です'); out.off.push(row); }
          else if (w.few) { row.state = 'off'; row.why.push('給与の対象の日数が17日に届かない月があります'); out.off.push(row); }
          else {
            if (ch.dir == null) {
              var nd = ch.items.filter(function (x) { return x.d == null; }), ls = ch.items.filter(function (x) { return x.loose; }), nm = function (l) { return l.map(function (x) { return x.name; }).join('・'); };
              if (nd.length) row.why.push(nm(nd) + 'が変わっています');
              if (ls.length) row.why.push(nm(ls) + 'は、設定で固定の賃金にしていない手当です');
              if (!nd.length && !ls.length) row.why.push('上がった賃金と下がった賃金があります');
            }
            if (w.dayNg) row.why.push('給与の対象の日数が分からない月があります');
            if (midAt(1)) row.why.push('前の月分の途中から効く給与の設定があります（1か月分そろった' + mon(M[1].ym) + '支給から数えました）');
            if (segOf(obj(M[1].items)[sid])) row.why.push(mon(M[1].ym) + '支給の期間の途中でも、給与の設定が変わっています');
            if (hits.some(function (k) { return st[k].cap === 'move'; })) row.why.push('厚生年金の上限が上がる時です。年金事務所の決定で標準報酬が変わる人かを確かめてください');
            if (hits.some(function (k) { return st[k].cap === 'new'; })) row.why.push('厚生年金の新しい上限に1等級の差で届いています。1等級の差でも対象になるかを年金事務所に確かめてください');
            if (hits.some(function (k) { return st[k].ask && !st[k].cap; })) row.why.push('いちばん上か下の等級なので、前の報酬の月額を確かめてください');
            if (w.adj) row.why.push('調整で足した支給があります（一時の支払いなら除きます）');
            if (kinds.some(function (k) { var q = obj(obj(obj(M[1].profiles[sid]).ins)[k]); return num(q.std) > 0 && num(q.std) !== num(ins[k].std); })) row.why.push('3か月の間に標準報酬を直しています');
            row.state = row.why.length ? 'check' : 'target';
            out.done.push(row);
          }
          if (w.ytd) row.ytd = true;
        }
      } else if (!w.lack && !changeAt(2).items.length && !changeAt(3).items.length && kinds.some(function (k) { return st[k] && Math.abs(st[k].d) >= 2; })) { row.state = 'off'; row.why.push('固定の賃金が変わっていません' + (ktUnknown() ? '（勤怠で数える手当の単価は、freee の月と比べられないので確かめてください）' : '')); out.off.push(row); }
      [2, 3].forEach(function (i) {
        var c = changeAt(i); if (!c.items.length) return;
        var w2 = wages(i), s2 = stepsOf(w2.avg, i), pl = plan(i);
        out.wait.push({ sid: sid, name: name, start: M[i].ym, end: shiftYm(M[i].ym, 2), revise: pl.revise, change: c, mid: midAt(i), avg: w2.avg, n: w2.n, steps: s2, hint: kinds.some(function (k) { return s2[k] && s2[k].hit && (c.dir == null || s2[k].d * c.dir > 0); }) });
      });
    });
    var ord = { target: 0, check: 1, none: 2 };
    out.done.sort(function (a, b) { return ord[a.state] - ord[b.state]; });
    out.wait.sort(function (a, b) { return (a.start < b.start ? -1 : a.start > b.start ? 1 : 0) || (b.hint - a.hint); });
    return out;
  }

  /* ── 描く（給与明細一覧の「確定後の手続き」の札・payroll-list.js が置く）── */
  function mon(v) { return (+v.slice(5, 7)) + '月'; }
  function yMon(v) { return v.slice(0, 4) + '年' + mon(v); }
  function jd(d) { return d.slice(0, 4) + '年' + (+d.slice(5, 7)) + '月' + (+d.slice(8)) + '日'; }
  function chText(c) { return c.items.map(function (x) { return x.name + (x.d == null ? 'の変更' : ' ' + (x.d > 0 ? '+' : '-') + yen(Math.abs(x.d))); }).join('、'); }
  function stText(s) {
    var L = { health: '健保', pension: '厚年' };
    return ['health', 'pension'].filter(function (k) { return s[k]; }).map(function (k) { var x = s[k]; return '<span class="pg-g">' + L[k] + ' ' + esc(yen(x.was)) + (x.hit ? ' → <b>' + esc(yen(x.std)) + '</b>（' + (x.d > 0 ? '+' : '-') + Math.abs(x.d) + '等級）' : '（改定なし）') + '</span>'; }).join('<br>');
  }
  var TAG = { target: ['ng', '届け出の対象'], check: ['warn', '確かめる'], none: ['', '対象外'] };
  function bodyHtml(s) {
    if (!s || s.state === 'loading') return '<p class="help" role="status">4か月分の給与を読んでいます…</p>';
    if (s.state !== 'ok') return '<p class="help">給与の記録を読めませんでした。この札を閉じて開き直すと、もう一度読みます。</p>';
    var r = s.res, tg = r.done.filter(function (x) { return x.state === 'target'; }).length, ck = r.done.filter(function (x) { return x.state === 'check'; }).length;
    var h = '<p class="pg-sum">' + esc(yMon(r.start)) + '支給から固定の賃金が変わった人の判定: ' + (r.done.length ? '<b>届け出の対象 ' + tg + '人</b>・確かめる ' + ck + '人・対象外 ' + (r.done.length - tg - ck) + '人' : '<b>変わった人はいません</b>') + '</p>';
    if (tg + ck) h += '<p class="help">' + (tg ? '対象の人は、' : '確かめて対象だった人は、') + '年金事務所へ「月額変更届」を出してください。新しい標準報酬は' + esc(mon(r.revise)) + '分からで、' + esc(yMon(r.payYm)) + '支給の給与から引く額が変わります。' + (r.applyFrom ? '「職員の給与設定」で、適用開始日を' + esc(jd(r.applyFrom)) + 'にして標準報酬を直します（自動では直しません）。' : '') + '</p>';
    if (r.done.length) h += '<div class="tw"><table><thead><tr><th>氏名</th><th>判定</th><th>変わった賃金</th><th class="num">3か月の平均</th><th>標準報酬</th></tr></thead><tbody>' + r.done.map(function (x) {
      return '<tr><th scope="row">' + esc(x.name) + '</th><td><span class="tag ' + TAG[x.state][0] + '">' + TAG[x.state][1] + '</span>' + (x.why.length ? '<br><small>' + esc(x.why.join('。')) + '</small>' : '') + (x.ytd ? '<br><small>freee の総支給を含む平均です</small>' : '') + '</td><td>' + esc(chText(x.change)) + '</td><td class="num">' + (x.avg == null ? '—' : esc(yen(x.avg)) + ' 円') + '</td><td>' + stText(x.steps) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    if (r.wait.length) h += '<h4 class="pg-h">3か月がそろうのを待っている人（' + r.wait.length + '人）</h4><div class="tw"><table><thead><tr><th>氏名</th><th>変わった月</th><th>判定する月</th><th>変わった賃金</th><th class="num">今までの平均</th><th>今の見込み</th></tr></thead><tbody>' + r.wait.map(function (x) {
      return '<tr><th scope="row">' + esc(x.name) + '</th><td>' + esc(yMon(x.start)) + '支給' + (x.mid ? '<br><small>前の月分の途中から変わり、1か月分そろった月です</small>' : '') + '</td><td>' + esc(yMon(x.end)) + '支給</td><td>' + esc(chText(x.change)) + '</td><td class="num">' + (x.avg == null ? '—' : esc(yen(x.avg)) + ' 円') + '</td><td>' + (x.hint ? '<span class="tag warn">対象になりそう</span>' : '今のところ対象外') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    if (r.off.length) h += '<details class="pg-off"><summary>平均は2等級以上違うが、対象外の人（' + r.off.length + '人）</summary><ul>' + r.off.map(function (x) { return '<li>' + esc(x.name) + '：' + esc(x.why.join('。')) + '</li>'; }).join('') + '</ul></details>';
    h += '<p class="help">固定の賃金（基本給・手当・通勤手当など）が変わった月から3か月の平均の等級が、今と2等級以上違い、3か月とも対象の日数が17日以上ある人を見つけます。休職中の手当・さかのぼりの昇給の差額・物で支給した分・短時間労働者の11日の特例は数えていないので、ある時は年金事務所に確かめてください。</p>';
    return h;
  }
  function cardHtml(s, open) {
    var n = s && s.state === 'ok' ? s.res.done.filter(function (x) { return x.state === 'target' || x.state === 'check'; }).length : 0;
    return '<details class="pl-card" data-plo="sh"' + (open ? ' open' : '') + '><summary><span class="pl-ci" aria-hidden="true">◫</span><b>社会保険の等級の見直し</b><span class="pl-cd">昇給などの後、月額変更届が要る人を見つけます。</span>' + (n ? '<span class="pl-due">' + n + '人</span>' : '') + '<span class="pl-go" aria-hidden="true">›</span></summary><div class="pl-cb">' + bodyHtml(s) + '</div></details>';
  }

  var api = { fixedDiff: fixedDiff, pay: pay, baseDays: baseDays, segOf: segOf, gradeOf: gradeOf, step: step, judge: judge, shiftYm: shiftYm, shiftDate: shiftDate, cardHtml: cardHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PayrollGetsuhen = api;
})(typeof window !== 'undefined' ? window : this);
