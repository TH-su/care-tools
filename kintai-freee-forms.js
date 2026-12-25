/* kintai-freee-forms.js — 勤怠管理（kintai.html）の「締めと出力」の「freee と同じ形で出す」（2026-12-25 新設・本人指示）
 *
 * ・freee 勤怠管理Plus の 日別データ・月別データ（CSV）・タイムカード（紙）・年次有給休暇管理簿（Excel・1人1シート）・従業員データ（CSV）と、
 *   freee 人事労務の出勤簿（紙）と同じ項目の名前・並びで出す。今までの CSV・印刷は変えない
 * ・数え方は持たない。kintai.js が作った月（computeMonth の people）と有給のまとめ（kintai-leave.js）を並べ替えるだけ
 *   所定時間＝予定の中で働いた時間（法定休日を除く）・所定外時間＝予定を超えたが法定の中の時間・残業時間＝法定外の時間
 *   日の残業時間は1日8時間の決まりの分。週40時間・月の総枠で法定外になった分は月別データにだけ入る（freee の月の集計と同じく、日の和と月の値は違うことがある）
 *   深夜は、残業の無い日は「深夜所定時間」に入れる。残業のある日は内訳（所定・所定外・残業のどれが深夜か）を持っていないので3つの欄を空欄にし、合計を末尾の「深夜合計時間」に出す
 * ・休憩の打刻・年度ごとの決算月など、アプリに無い物は推測で埋めず空欄にする
 * ・★項目の名前と並びは freee の公式の説明による。会社が決めた並び（レイアウト）の実物が届いたら合わせる（仮置き）
 * ・試験: check/unit/kintai_freee_forms_test.js（架空の職員だけ） */
(function (root) {
  'use strict';
  var N = typeof require === 'function' && typeof module !== 'undefined';
  var C = N ? require('./kintai-calc.js') : root.KintaiCalc, L = N ? require('./kintai-leave.js') : root.KintaiLeave;
  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  function dow(d) { return new Date(d + 'T00:00:00Z').getUTCDay(); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function sl(d) { return d ? d.replace(/-/g, '/') : ''; }
  function hm(v) { return v == null ? '' : C.jstHM(typeof v === 'number' ? v : Date.parse(v)); }
  function csv(rows) { return rows.map(function (r) { return r.map(C.csvCell).join(','); }).join('\r\n') + '\r\n'; }
  function uniq(a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }); }

  /* 1日分の数（日の塊の和）。d が無い日は空 */
  function dayVals(d) {
    var r = { inMin: 0, outMin: 0, otMin: 0, nightIn: 0, nightOut: 0, nightOt: 0, nightMin: 0, holMin: 0, breakMin: 0, lateMin: 0, earlyMin: 0, workMin: 0, schedMin: 0, ins: [], outs: [], ss: null, se: null, sched: false, offices: [], inOffice: '', outOffice: '', symbols: [], lateN: 0, earlyN: 0 };
    if (!d) return r;
    var ot = 0;
    d.blocks.forEach(function (b) {
      ot += b.overtimeMin || 0; r.nightMin += b.nightMin || 0; r.breakMin += b.breakMin || 0; r.workMin += b.workMin || 0; r.schedMin += b.sched ? b.schedWork || 0 : 0;
      r.lateMin += b.lateMin || 0; r.earlyMin += b.earlyLeaveMin || 0; if (b.lateMin > 0) r.lateN = 1; if (b.earlyLeaveMin > 0) r.earlyN = 1;
      if (b.schedStart != null) { r.sched = true; if (r.ss == null || b.schedStart < r.ss) r.ss = b.schedStart; } if (b.schedEnd != null && (r.se == null || b.schedEnd > r.se)) r.se = b.schedEnd;
      r.offices.push(b.office); if (b.symbol) r.symbols.push(b.symbol);
      (b.punches || []).forEach(function (p) { (p.kind === 'in' ? r.ins : r.outs).push({ at: typeof p.at === 'number' ? p.at : Date.parse(p.at), of: b.office, src: p.source }); });
    });
    r.offices = uniq(r.offices); r.symbols = uniq(r.symbols);
    r.ins.sort(function (a, b) { return a.at - b.at; }); r.outs.sort(function (a, b) { return a.at - b.at; });
    r.inOffice = r.ins.length ? r.ins[0].of : ''; r.outOffice = r.outs.length ? r.outs[r.outs.length - 1].of : '';
    r.holMin = d.holidayMin || 0; r.otMin = Math.min(d.legalOverMin || 0, Math.max(0, r.workMin - r.holMin));
    r.outMin = Math.max(0, Math.min(ot, r.workMin - r.holMin) - r.otMin); r.inMin = Math.max(0, r.workMin - r.holMin - r.otMin - r.outMin);
    if (r.nightMin) { if (r.outMin + r.otMin > 0 || r.holMin > 0) r.nightIn = r.nightOut = r.nightOt = null; else r.nightIn = r.nightMin; }
    return r;
  }
  /* 勤務日種別: 平日・法定休日・法定外休日（法定休日の曜日は設定。予定の無い土日祝などは、決まりを持っていないので働いていない日を空欄にする） */
  function dayKind(d, date, cfg) {
    if (d && d.holOut) return '法定外休日';
    if (cfg && cfg.legal_holiday != null && dow(date) === cfg.legal_holiday) return '法定休日';
    return d && d.blocks.length ? '平日' : '';
  }
  var ABS = { hourly_paid: '時間単位の有休', special: '特別休暇', comp: '代休', swap: '振替休日' };
  function leaveKind(d) {
    if (!d) return ''; var out = [];
    if (d.paidDays > 0 || d.paidMin > 0) out.push(d.paidDays === 0.5 ? '有休（半日）' : '有休');
    (d.absences || []).forEach(function (a) { if (ABS[a.kind]) out.push(ABS[a.kind]); });
    if (d.absent) out.push('欠勤');
    return uniq(out).join('・');
  }
  function noteOf(d) { return d && d.note && d.note.note ? String(d.note.note) : ''; }
  function datesOf(per) { var o = []; for (var d = per.from; d <= per.to && o.length < 62; d = C.addDays(d, 1)) o.push(d); return o; }
  /* 出す人: 従業員コードの順（freee と同じ）・コードの無い人は後ろ・記録の無い休止中の人は出さない */
  function people(o) {
    return o.month.people.filter(function (p) { return (!o.sid || p.staff.staff_id === o.sid) && (p.staff.active !== false || p.sum.workMin > 0 || p.sum.paidDays > 0); }).slice().sort(function (a, b) {
      var x = String(a.staff.emp_code || ''), y = String(b.staff.emp_code || ''); if (!!x !== !!y) return x ? -1 : 1; return x.localeCompare(y, 'ja', { numeric: true });
    });
  }
  function nm(o, p) { return o.nameOf ? o.nameOf(p.staff) : p.staff.name; }
  function ofc(o, c) { return c ? (o.officeName ? o.officeName(c) || c : c) : ''; }
  function tm(o, m) { return m == null ? '' : C.fmtMin(m, o.time || 'hmm'); }

  /* ── 日別データ（CSV） ── */
  var REST = []; (function () { for (var i = 1; i <= 8; i++) REST.push('休憩開始打刻' + i, '休憩終了打刻' + i); })();
  var DAILY = ['所属コード', '所属名', '従業員コード', '名前', '日時', '曜日', '締め状況', 'パターン名', '勤務日種別', '休暇区分', '備考', '出勤予定時刻', '退勤予定時刻', '出勤時刻', '退勤時刻', '出勤打刻所属', '退勤打刻所属'].concat(REST,
    ['所定時間', '所定外時間', '残業時間', '深夜所定時間', '深夜所定外時間', '深夜残業時間', '法定休日労働時間', '休憩時間', '遅刻時間', '早退時間', '労働合計時間', '労働予定時間', '労働時間予実差異', '深夜合計時間']);
  function dailyCsv(o) {
    var out = [DAILY], ds = datesOf(o.per);
    people(o).forEach(function (p) {
      var by = {}; p.days.forEach(function (d) { by[d.date] = d; });
      ds.forEach(function (date) {
        var d = by[date] || null, v = dayVals(d), t = function (m) { return tm(o, m); }, diff = v.workMin - v.schedMin;
        out.push([p.staff.office || '', ofc(o, p.staff.office), p.staff.emp_code || '', nm(o, p), sl(date), WD[dow(date)], o.locked ? '締め済み' : '', v.symbols.join('・'), dayKind(d, date, o.month.config), leaveKind(d), noteOf(d),
          hm(v.ss), hm(v.se), v.ins.length ? hm(v.ins[0].at) : '', v.outs.length ? hm(v.outs[v.outs.length - 1].at) : '', ofc(o, v.inOffice), ofc(o, v.outOffice)].concat(REST.map(function () { return ''; }),
          [t(v.inMin), t(v.outMin), t(v.otMin), t(v.nightIn), t(v.nightOut), t(v.nightOt), t(v.holMin), t(v.breakMin), t(v.lateMin), t(v.earlyMin), t(v.workMin), t(v.schedMin), (diff < 0 ? '-' : '') + t(Math.abs(diff)), t(v.nightMin)]));
      });
    });
    return signed(out);
  }
  /* 労働時間予実差異の -1:00 は式ではなく値として出す（csvCell は - で始まる値に ' を付けるため） */
  function signed(rows) { return rows.map(function (r) { return r.map(function (c) { return typeof c === 'string' && /^-\d+[:.]?\d*$/.test(c) ? c : C.csvCell(c); }).join(','); }).join('\r\n') + '\r\n'; }

  /* ── 月別データ（CSV） ── */
  var MONTHLY = ['所属コード', '所属名', '雇用区分', '従業員コード', '名前', '集計開始日', '集計終了日', '所定時間', '所定外時間', '残業時間', '深夜所定時間', '深夜所定外時間', '深夜残業時間', '法定休日労働時間', '休憩時間', '遅刻時間', '早退時間', '労働合計時間',
    '平日出勤日数', '法定休日出勤日数', '法定外休日出勤日数', '遅刻回数', '早退回数', '総出勤日数', '総出勤回数', '所定日数', '有休取得日数', '有休残日数', '欠勤日数', '深夜合計時間', '60時間超残業時間'];
  function monthVals(o, p) {
    var s = p.sum, m = { brk: 0, nIn: 0, nOut: 0, nOt: 0, wk: 0, hol: 0, off: 0, times: 0 }, known = true;
    p.days.forEach(function (d) {
      var v = dayVals(d); m.brk += v.breakMin; if (v.nightIn == null) known = false; else { m.nIn += v.nightIn; m.nOut += v.nightOut; m.nOt += v.nightOt; }
      if (v.workMin > 0) { m.times += Math.max(1, v.ins.length); if (d.holOut) m.off++; else if (v.holMin > 0 && v.holMin === v.workMin) m.hol++; }
    });
    if (s.imported) { m.brk = null; known = !s.nightMin; m.times = null; }
    if (!known) m.nIn = m.nOut = m.nOt = null;
    m.wk = Math.max(0, s.workDays - m.hol - m.off);
    return m;
  }
  function monthlyCsv(o) {
    var out = [MONTHLY];
    people(o).forEach(function (p) {
      var s = p.sum, m = monthVals(o, p), t = function (x) { return tm(o, x); }, em = o.employment ? o.employment(p.staff) : '', rem = o.leaveRemain ? o.leaveRemain(p.staff) : null;
      out.push([p.staff.office || '', ofc(o, p.staff.office), em || '', p.staff.emp_code || '', nm(o, p), sl(o.per.from), sl(o.per.to), t(s.schedInMin), t(s.legalInOverMin), t(s.legalOverMin), t(m.nIn), t(m.nOut), t(m.nOt), t(s.holidayMin), t(m.brk), t(s.lateMin), t(s.earlyLeaveMin), t(s.workMin),
        m.wk, m.hol, m.off, s.lateCount, s.earlyLeaveCount, s.workDays, m.times == null ? '' : m.times, s.schedDays == null ? '' : s.schedDays, s.paidDays, rem == null ? '' : rem, s.absentDays, t(s.nightMin), t(s.over60Min)]);
    });
    return csv(out);
  }

  /* ── タイムカード（Plus）と出勤簿（人事労務）の紙 ── */
  function sec(ttl, sub, body, foot) { return '<section class="kff"><h1>' + esc(ttl) + '</h1>' + sub + body + (foot || '') + '</section>'; }
  function tbl(cls, rows, head) { return '<table class="' + cls + '">' + (head ? '<thead><tr>' + head.map(function (x) { return '<th>' + esc(x) + '</th>'; }).join('') + '</tr></thead>' : '') + '<tbody>' + rows.join('') + '</tbody></table>'; }
  function tr(cells, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '>' + cells.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }
  function blank(o, m) { return m ? tm(o, m) : ''; }
  function satsun(date) { var w = dow(date); return w === 0 ? 'sun' : w === 6 ? 'sat' : ''; }
  /* 日の残業の和と月の残業が違う月（週40時間・月の総枠で法定外になった分がある月）は、紙の下に理由を書く */
  function footOf(p) { var d = p.days.reduce(function (t, x) { return t + dayVals(x).otMin; }, 0); return p.sum.legalOverMin !== d ? '<p class="kff-f">月の残業時間には、1日8時間の残業のほかに、週40時間・月の総枠を超えた分が入ります（日の行の合計とは一致しません）。</p>' : ''; }
  function timecardHtml(o) {
    var ds = datesOf(o.per), ps = people(o);
    var head = ['日付', 'スケジュール', '勤務日種別', '出勤', '退勤', '休憩', '所定', '所定外', '残業', '深夜', '法定休日', '遅刻', '早退', '労働合計', '備考'];
    return { pages: ps.length, html: ps.map(function (p) {
      var by = {}, s = p.sum, sum = {}; p.days.forEach(function (d) { by[d.date] = d; });
      ['breakMin', 'inMin', 'outMin', 'otMin', 'nightMin', 'holMin', 'lateMin', 'earlyMin', 'workMin'].forEach(function (k) { sum[k] = 0; });
      var rows = ds.map(function (date) {
        var d = by[date] || null, v = dayVals(d); Object.keys(sum).forEach(function (k) { sum[k] += v[k]; });
        var sc = v.ss != null ? hm(v.ss) + '〜' + hm(v.se) : leaveKind(d);
        return tr([sl(date).slice(5) + '（' + WD[dow(date)] + '）', sc, dayKind(d, date, o.month.config), v.ins.map(function (x) { return hm(x.at); }).join(' '), v.outs.map(function (x) { return hm(x.at); }).join(' '), blank(o, v.breakMin), blank(o, v.inMin), blank(o, v.outMin), blank(o, v.otMin), blank(o, v.nightMin), blank(o, v.holMin), blank(o, v.lateMin), blank(o, v.earlyMin), blank(o, v.workMin), [v.ss != null ? leaveKind(d) : '', noteOf(d)].filter(Boolean).join(' ')], satsun(date));
      });
      rows.push(tr(['日の合計', '', '', '', '', blank(o, sum.breakMin), blank(o, sum.inMin), blank(o, sum.outMin), blank(o, sum.otMin), blank(o, sum.nightMin), blank(o, sum.holMin), blank(o, sum.lateMin), blank(o, sum.earlyMin), blank(o, sum.workMin), ''], 'tot'));
      var m = monthVals(o, p), rem = o.leaveRemain ? o.leaveRemain(p.staff) : null;
      var top = tbl('kff-s', [tr([tm(o, s.schedInMin), tm(o, s.legalInOverMin), tm(o, s.legalOverMin), tm(o, s.nightMin), tm(o, s.holidayMin), tm(o, s.lateMin), tm(o, s.earlyLeaveMin), tm(o, s.workMin), m.wk, m.hol, m.off, s.lateCount, s.earlyLeaveCount, s.paidDays, rem == null ? '' : rem, s.absentDays])],
        ['所定時間', '所定外時間', '残業時間', '深夜時間', '法定休日時間', '遅刻時間', '早退時間', '労働合計時間', '平日出勤', '法定休日出勤', '法定外休日出勤', '遅刻回数', '早退回数', '有休取得', '有休残', '欠勤日数']);
      return sec('タイムカード', '<p class="kff-m"><span>' + esc(ofc(o, p.staff.office)) + '</span><b>' + esc((p.staff.emp_code || '') + '　' + nm(o, p)) + '</b><span>' + esc(sl(o.per.from) + '〜' + sl(o.per.to)) + (o.locked ? '（締め済み）' : '（締め前）') + '</span></p>', top + tbl('kff-d kff-tc', rows, head), footOf(p));
    }).join('') };
  }
  function attendanceHtml(o) {
    var ds = datesOf(o.per), ps = people(o), head = ['日付', '勤務区分', '始業時刻', '終業時刻', '休憩時間', '総勤務時間', '法定内残業時間', '時間外労働時間', '法定休日労働時間', '深夜労働時間', '遅刻', '早退', '備考'];
    return { pages: ps.length, html: ps.map(function (p) {
      var by = {}, s = p.sum; p.days.forEach(function (d) { by[d.date] = d; });
      var brk = 0, rows = ds.map(function (date) {
        var d = by[date] || null, v = dayVals(d); brk += v.breakMin;
        var kind = leaveKind(d), k2 = v.workMin > 0 || v.ins.length ? (kind ? '出勤・' + kind : '出勤') : kind || (v.sched ? '' : '休日');
        return tr([+date.slice(5, 7) + '月' + (+date.slice(8, 10)) + '日（' + WD[dow(date)] + '）', k2, v.ins.length ? hm(v.ins[0].at) : '', v.outs.length ? hm(v.outs[v.outs.length - 1].at) : '', blank(o, v.breakMin), blank(o, v.workMin), blank(o, v.outMin), blank(o, v.otMin), blank(o, v.holMin), blank(o, v.nightMin), blank(o, v.lateMin), blank(o, v.earlyMin), noteOf(d)], satsun(date));
      });
      rows.push(tr(['月の合計', '出勤 ' + s.workDays + '日', '', '', s.imported ? '' : tm(o, brk), tm(o, s.workMin), tm(o, s.legalInOverMin), tm(o, s.legalOverMin), tm(o, s.holidayMin), tm(o, s.nightMin), tm(o, s.lateMin), tm(o, s.earlyLeaveMin), '有休 ' + s.paidDays + '日・欠勤 ' + s.absentDays + '日'], 'tot'));
      return sec('出勤簿', '<p class="kff-m"><span>' + esc(o.corp || '') + '</span><b>' + esc(+o.ym.slice(0, 4) + '年' + (+o.ym.slice(5, 7)) + '月　' + nm(o, p) + '（従業員番号: ' + (p.staff.emp_code || '') + '）') + '</b><span>' + esc(sl(o.per.from) + '〜' + sl(o.per.to)) + '</span></p>', tbl('kff-d kff-at', rows, head), footOf(p));
    }).join('') };
  }

  /* ── 年次有給休暇管理簿（Excel・1人1シート・年度ごと） ──
     x: { name, code, sm（KintaiLeave.summary）, uses, adjusts, unit(日数)→出す数 }・year 年度・startMonth 年度の始まりの月・asOf 今日 */
  function fy(year, sm) { var from = year + '-' + (sm < 10 ? '0' : '') + sm + '-01'; return { from: from, to: L.addDays(L.addMonths(from, 12), -1), next: L.addMonths(from, 12) }; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function leaveYear(x, year, startMonth, asOf) {
    var f = fy(year, startMonth), sm = x.sm, op = { openingDate: sm.opening, adjusts: x.adjusts }, end = f.to < asOf ? f.to : asOf, done = f.to < asOf;
    var valid = (sm.lots || []).filter(function (g) { return g && !g.voided_at && (g.status == null || g.status === 'ok') && L.isDate(g.grant_date) && +g.days > 0; });
    var uses = (x.uses || []).filter(function (u) { return u && !u.voided_at && L.isDate(u.use_date) && +u.days > 0 && !(sm.opening && u.use_date < sm.opening); });
    /* その日の朝の残り: その日より前の付与と使用だけで数え、その日にもう切れている付与は入らない */
    function morning(d) { return L.balance(valid.filter(function (g) { return g.grant_date < d; }), uses.filter(function (u) { return u.use_date < d; }), d, { openingDate: sm.opening, adjusts: (x.adjusts || []).filter(function (a) { return a && a.adj_date < d; }) }).remain; }
    var grants = valid.filter(function (g) { return g.grant_date >= f.from && g.grant_date <= end; }).sort(function (a, b) { return a.grant_date < b.grant_date ? -1 : 1; });
    var taken = uses.filter(function (u) { return u.use_date >= f.from && u.use_date <= end; }).sort(function (a, b) { return a.use_date < b.use_date ? -1 : 1; });
    var bal = L.balance(valid.filter(function (g) { return g.grant_date <= end; }), uses, end, op), exp = 0;
    /* 失効: 年度の中で期限が切れた付与（期限の日が年度の末日までで、もう過ぎたもの）の、切れた時の残り */
    bal.lots.forEach(function (l) { if (l.expires >= f.from && l.expires <= f.to && l.expires < asOf) exp += Math.max(0, l.remain); });
    var base = grants.filter(function (g) { return g.kind !== 'manual'; }), sum = function (a) { return a.reduce(function (t, g) { return t + (+g.days); }, 0); }, gd = sum(grants), td = sum(taken);
    var svc = ''; if (sm.hire && sm.hire <= end) { var n = 0; while (L.addMonths(sm.hire, n + 1) <= end && n < 900) n++; svc = Math.floor(n / 12) + '年' + (n % 12) + 'か月'; }
    var before = !!(sm.opening && sm.opening > f.from);
    return { f: f, hire: sm.hire || '', service: svc, base1: base[0] ? base[0].grant_date : '', base2: base[1] ? base[1].grant_date : '', start: before ? null : r2(morning(f.from)), granted: r2(gd), taken: r2(td), rate: gd > 0 ? Math.round(td / gd * 1000) / 10 : null, expired: r2(exp),
      end: r2(bal.remain), next: done ? r2(morning(f.next)) : null, done: done, grants: grants, uses: taken, opening: before ? sm.opening : '' };
  }
  function leaveSheet(x, year, startMonth, asOf) {
    var y = leaveYear(x, year, startMonth, asOf), h = function (v) { return { v: v, s: 'h' }; }, b = function (v) { return { v: v, s: 'b' }; }, rows = [];
    rows.push([{ v: '年次有給休暇管理簿', s: 't' }], ['年度', sl(y.f.from) + '〜' + sl(y.f.to) + (y.done ? '' : '（' + sl(asOf) + ' 時点）')], ['従業員コード', x.code || ''], ['名前', x.name], []);
    rows.push([h('入社年月日'), h('勤続年数'), h('第一基準日'), h('第二基準日'), h('年度開始時点の残数'), h('付与日数累計'), h('取得日数累計'), h('取得率'), h('失効日数'), h('年度末時点の残数'), h('次年度開始時点の残数')]);
    rows.push([b(sl(y.hire)), b(y.service), b(sl(y.base1)), b(sl(y.base2)), b(y.start), b(y.granted), b(y.taken), b(y.rate == null ? '' : y.rate + '%'), b(y.expired), b(y.end), b(y.next)], []);
    if (y.opening) rows.push(['この年度の途中（' + sl(y.opening) + '）に freee から移した残りがあります。それより前の取得は、このアプリに記録がありません。'], []);
    rows.push([h('付与日'), h('付与日数'), h('付与時間'), null, h('取得日'), h('取得日数'), h('取得時間')]);
    for (var i = 0; i < Math.max(y.grants.length, y.uses.length, 1); i++) {
      var g = y.grants[i], u = y.uses[i], hr = u && u.src === 'hourly';
      rows.push([b(g ? sl(g.grant_date) : ''), b(g ? r2(+g.days) : ''), b(''), null, b(u ? sl(u.use_date) : ''), b(u && !hr ? r2(+u.days) : ''), b(hr ? C.fmtMin(+u.minutes || 0, 'hmm') : '')]);
    }
    return { name: ((x.code ? x.code + ' ' : '') + x.name), cols: [14, 12, 14, 14, 20, 14, 14, 10, 10, 18, 22], rows: rows };
  }

  /* ── 従業員データ（CSV） ── rows: [{ code, office, name, kana, hire, retire, employment }]。アプリに無い列は空欄 */
  var EMP = ['従業員コード', '所属コード', '姓', 'ミドルネーム', '名', '姓カナ', '名カナ', '男女コード', '生年月日', '入社日', '退職日', '雇用区分コード', 'メールアドレス', 'メールアドレス検証', 'メールアドレス検証有効期限', '予備メールアドレス検証有効期限', '日の契約労働時間', '週の契約労働日数', '休暇名', 'ICcardUID', 'LINE WORKSアカウントID'];
  function split(n) { var a = String(n || '').trim().split(/[\s　]+/); return a.length > 1 ? [a[0], a.slice(1).join(' ')] : [a[0] || '', '']; }
  function empCsv(rows) {
    return csv([EMP].concat(rows.map(function (r) { var n = split(r.name), k = split(r.kana); return [r.code || '', r.office || '', n[0], '', n[1], k[0], k[1], '', '', sl(r.hire), sl(r.retire), r.employment || '', '', '', '', '', '', r.week == null ? '' : r.week, '', '', '']; })));
  }

  /* ── 「締めと出力」の箱 ── */
  var sel = { sid: '', fy: null, sm: 4 };   /* 選びはメモリだけ・年度の始まりは4月（仮置き） */
  function html(o) {
    var y = +o.ym.slice(0, 4), opt = function (v, t, c) { return '<option value="' + esc(v) + '"' + (String(v) === String(c) ? ' selected' : '') + '>' + esc(t) + '</option>'; };
    var cur = +o.today.slice(5, 7) >= sel.sm ? +o.today.slice(0, 4) : +o.today.slice(0, 4) - 1; if (sel.fy == null) sel.fy = cur;
    var btn = function (k, t) { return '<button type="button" class="btn" data-act="kff" data-k="' + k + '">' + t + '</button>'; };
    return '<div class="cd no-print" id="g-kff"><h2 style="font-size:16px;margin:0 0 8px">freee と同じ形で出す</h2><p class="help">freee 勤怠管理Plus・freee 人事労務の出力に合わせた形です（項目の名前は freee の説明のとおり）。月分は、いま開いている ' + esc(y + '年' + (+o.ym.slice(5, 7)) + '月分') + 'です。' + (o.locked ? '' : 'まだ締めていないので、数字は変わることがあります。') + '</p>' +
      '<div class="row"><label>職員 <select id="g-kff-sid">' + opt('', '全員', sel.sid) + people({ month: o.month }).map(function (p) { return opt(p.staff.staff_id, (p.staff.emp_code ? p.staff.emp_code + ' ' : '') + o.nameOf(p.staff), sel.sid); }).join('') + '</select></label>' + btn('timecard', 'タイムカードを印刷・PDF') + btn('attendance', '出勤簿を印刷・PDF') + '</div>' +
      '<div class="row">' + btn('daily', '日別データの CSV') + btn('monthly', '月別データの CSV') + btn('emp', '従業員データの CSV') + '</div>' +
      '<div class="row"><label>年度 <select id="g-kff-fy">' + [cur + 1, cur, cur - 1, cur - 2].filter(function (v) { return v <= cur; }).map(function (v) { return opt(v, v + '年度', sel.fy); }).join('') + '</select></label><label>年度の始まり <select id="g-kff-sm">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (v) { return opt(v, v + '月', sel.sm); }).join('') + '</select></label>' + btn('leave', '年次有給休暇管理簿の Excel') + '</div>' +
      '<p class="help">CSV の文字コードは上の「文字コード」の選びに従います。アプリに記録の無い項目（休憩の打刻など）は空欄です。残業のある日の深夜は、どの時間帯の深夜かを分けられないため、合計だけを末尾の「深夜合計時間」に出します。</p></div>';
  }
  function onChange(t) { if (t.id === 'g-kff-sid') sel.sid = String(t.value || ''); else if (t.id === 'g-kff-fy') sel.fy = +t.value || sel.fy; else if (t.id === 'g-kff-sm') sel.sm = +t.value || 4; else return false; return true; }
  var api = { html: html, onChange: onChange, sel: function () { return { sid: sel.sid, fy: sel.fy, sm: sel.sm }; }, dayVals: dayVals, people: people, dailyCsv: dailyCsv, monthlyCsv: monthlyCsv, timecardHtml: timecardHtml, attendanceHtml: attendanceHtml, leaveYear: leaveYear, leaveSheet: leaveSheet, empCsv: empCsv, DAILY: DAILY, MONTHLY: MONTHLY, EMP: EMP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') root.KintaiFreeeForms = api;
})(typeof window !== 'undefined' ? window : this);
