/* kintai-sched-hist.js — 勤怠管理の「シフトの読み込みで変わった予定」を日本語に直し、前後を比べ、読み込みの回ごとにまとめる純関数（2026-12-17 新設・本人指示）
 * ════════════════════════════════════════════════════════════════
 * ・画面（kintai.js）とは通信も DOM も持たない。試験は check/unit/kintai_sched_hist_test.js
 * ・材料は共通 DB の読む口 kintai_sched_hist_get（care-backend 統合 0229）の rows の1行（id・at・by・staff_id・work_date・before・after）。
 *   before・after は勤怠の予定の行（seq・kind（work／night／paid）・symbol・start_at・end_at・break_min・paid_min・office）の配列。
 * ・時刻は日本時間（UTC＋9時間・夏時間なし）で読み、終わりがその日より後の日なら「翌」を付ける（端末の時刻帯に左右されない）。
 * ・予定の時間は（終わり−始まり−休憩）の合計（夜勤も同じ・有休の行は入れない）。前より短くなった日に short の印を付ける。
 *   ただし、有休の分が短くなった分以上に増えた日（7-16 → 7-12＋有休4時間）は、早退の分が有休になっているので covered にする（short にしない）。
 *   勤務の日が有休だけの日になり、有休の分が前の予定の時間以上の日は paidday（「この日は有休になっています」）、足りない日は off のまま（仮置き）。
 * ・読み込みの回は at（DB が付けた時刻の文字）と by（した人）が同じ行のまとまり。「初めての取り込み」の印 first は、
 *   全部の行が「予定なし→あり」で、どの行の暦の月にもその回より前の記録が無い回（候補）に付ける。締め日が月末でない時は、
 *   画面が暦の月ごとに入れ替えるので1回の読み込みが2つの回に分かれるが、どちらも候補になる。候補の行が合わせて20件を超える時だけ
 *   first にする（読みきれなかった（more）時は付けない）。月の途中で職員を足した回は、同じ暦の月に前の記録があるのでまとめない。
 * ・帯の件数は、人ごとの見た印 seen_id（読む口が返す・どの端末でも同じ）より大きい id の行のうち、初めての取り込みの回でない行の数。
 * ・崩れた値（null・壊れた日付・知らない kind・配列でない before）でも例外を出さない（読めない所は「?」や「予定なし」にする）。
 * ・氏名・業務データを端末に残さない（このファイルは計算だけ。氏名は画面が職員の番号から付ける）。試験も架空の職員だけ。
 */
(function (root) {
  'use strict';
  var JST = 9 * 3600 * 1000;
  var FIRST_MIN = 20;   /* 「初めての取り込み」とみなす件数（これを超える回・仮置き） */
  var KIND = { work: '勤務', night: '夜勤', paid: '有休' };

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }
  /* 時刻の文字を ms に（小数の秒が4桁以上の時は3桁に切る・読めなければ null） */
  function ms(v) {
    if (typeof v !== 'string' || !v) return null;
    var s = v.replace(/(\.\d{3})\d+/, '$1').replace(' ', 'T');
    var t = Date.parse(s);
    return isNaN(t) ? null : t;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function jstDate(t) { return new Date(t + JST).toISOString().slice(0, 10); }
  function jstHm(t) { var d = new Date(t + JST); return d.getUTCHours() + ':' + pad(d.getUTCMinutes()); }
  /* 日をまたいだ時刻は「翌」、前の日なら「前日」 */
  function hmOn(v, workDate) {
    var t = ms(v);
    if (t == null) return '?';
    var d = jstDate(t), pre = '';
    if (isDate(workDate)) pre = d > workDate ? '翌' : d < workDate ? '前日' : '';
    return pre + jstHm(t);
  }
  function int(v) { var n = typeof v === 'number' ? v : (typeof v === 'string' && /^-?\d+$/.test(v) ? +v : NaN); return isFinite(n) ? Math.round(n) : 0; }
  /* 分を「8時間」「4時間30分」「45分」に */
  function dur(min) {
    min = Math.max(0, int(min));
    var h = Math.floor(min / 60), m = min % 60;
    if (!h) return m + '分';
    return h + '時間' + (m ? m + '分' : '');
  }
  function sym(r) { return typeof r.symbol === 'string' && r.symbol.trim() ? r.symbol.trim().slice(0, 40) : ''; }
  function kindOf(r) { return r.kind === 'work' || r.kind === 'night' || r.kind === 'paid' ? r.kind : ''; }

  /* 予定の行を並べ直して読める形だけにする（配列でない・行がオブジェクトでない時は捨てる） */
  function rowsOf(a) {
    if (!Array.isArray(a)) return [];
    return a.filter(isObj).slice().sort(function (x, y) { return int(x.seq) - int(y.seq); });
  }

  /* 1行の予定を日本語に: 「早 7:00〜16:00（休憩60分）」「有休 8時間」「夜 21:00〜翌7:00（休憩120分）」 */
  function rowText(r, workDate) {
    if (!isObj(r)) return '?';
    var k = kindOf(r), s = sym(r);
    if (k === 'paid') return (s && s !== '有休' ? s + ' ' : '') + '有休 ' + dur(r.paid_min);
    var head = s || KIND[k] || '予定';
    if (r.start_at == null && r.end_at == null) return head + (k ? '' : '（種類が分かりません）');
    var t = hmOn(r.start_at, workDate) + '〜' + hmOn(r.end_at, workDate);
    var br = int(r.break_min);
    var paid = int(r.paid_min);
    return head + ' ' + t + (br > 0 ? '（休憩' + br + '分）' : '') + (paid > 0 ? '・有休 ' + dur(paid) : '');
  }
  /* 1日の予定（配列）を日本語に。無い・空は「予定なし」 */
  function dayText(arr, workDate) {
    var rs = rowsOf(arr);
    if (!rs.length) return '予定なし';
    return rs.map(function (r) { return rowText(r, workDate); }).join('／');
  }
  /* 予定の時間（分）: 勤務・夜勤の行の（終わり−始まり−休憩）の合計。有休の分は別に返す */
  function minutes(arr) {
    var rs = rowsOf(arr), work = 0, paid = 0, any = false;
    rs.forEach(function (r) {
      var k = kindOf(r);
      paid += Math.max(0, int(r.paid_min));
      if (k === 'paid') return;
      var s = ms(r.start_at), e = ms(r.end_at);
      if (s == null || e == null || e <= s) return;
      any = true;
      work += Math.max(0, Math.round((e - s) / 60000) - Math.max(0, int(r.break_min)));
    });
    return { work: work, paid: paid, hasWork: any, rows: rs.length };
  }

  /* 印の言い方（画面のメモの列に出す・short だけは本人の指示に沿った文・ほかは仮置き） */
  var NOTE = {
    short: '予定が短くなりました。早退・有休の分は有休や休暇を入れてください',
    covered: '早退の分は有休になっています',
    paidday: 'この日は有休になっています',
    off: '休みになりました',
    gone: '予定が無くなりました',
    added: '予定が増えました',
    longer: '予定が長くなりました',
    paid: '有休の分が変わりました',
    change: '予定が変わりました'
  };

  /* 1日の前後を比べる: { before, after, mark, note, short, beforeMin, afterMin } */
  function compareDay(before, after, workDate) {
    var b = minutes(before), a = minutes(after), mark;
    if (!b.rows && a.rows) mark = 'added';
    else if (b.rows && !a.rows) mark = 'gone';
    else if (b.hasWork && !a.hasWork) mark = a.paid >= b.work ? 'paidday' : 'off';   /* 1日が有休で埋まっていれば paidday（仮置きの文） */
    else if (b.hasWork && a.work < b.work) mark = (a.paid - b.paid) >= (b.work - a.work) ? 'covered' : 'short';   /* 短くなった分を有休で埋めていれば covered（仮置きの文） */
    else if (a.work > b.work && b.hasWork) mark = 'longer';
    else if (a.paid !== b.paid) mark = 'paid';
    else mark = 'change';
    return {
      before: dayText(before, workDate), after: dayText(after, workDate),
      mark: mark, note: NOTE[mark], short: mark === 'short',
      beforeMin: b.work, afterMin: a.work
    };
  }

  /* 読む口の1行を確かめて、画面で使う形に（崩れた行は null） */
  /* 記録の id（正の整数だけ・ほかは 0＝帯に数えない） */
  function idOf(v) { var n = typeof v === 'number' ? v : (typeof v === 'string' && /^\d+$/.test(v) ? +v : NaN); return isFinite(n) && n > 0 && Math.floor(n) === n ? n : 0; }
  function normRow(x) {
    if (!isObj(x) || typeof x.staff_id !== 'string' || !x.staff_id || !isDate(x.work_date)) return null;
    var at = typeof x.at === 'string' ? x.at : '', t = ms(at);
    if (t == null) return null;
    var c = compareDay(x.before, x.after, x.work_date);
    return {
      id: idOf(x.id), at: at, atMs: t, by: typeof x.by === 'string' ? x.by : '', staff_id: x.staff_id, date: x.work_date,
      before: c.before, after: c.after, mark: c.mark, note: c.note, short: c.short,
      isNew: !rowsOf(x.before).length && rowsOf(x.after).length > 0
    };
  }

  /* 読み込みの回（at と by が同じ）ごとにまとめ、新しい回から並べる。回の中は日・職員の順。
     opt.more が真（読む口が全部を返していない）の時は、前の記録が無いか分からないので first を付けない。
     返す: [{ at, atMs, by, auto, items:[normRow], first, shortN, maxId }] */
  function groups(rows, opt) {
    var more = !!(opt && opt.more);
    var map = {}, out = [];
    (Array.isArray(rows) ? rows : []).forEach(function (x) {
      var r = normRow(x);
      if (!r) return;
      var k = r.at + '\u0000' + r.by;
      if (!map[k]) { map[k] = { at: r.at, atMs: r.atMs, by: r.by, auto: r.by === 'auto' || /^auto(:|$)/.test(r.by), items: [] }; out.push(map[k]); }
      map[k].items.push(r);
    });
    /* 暦の月（YYYY-MM）ごとの、いちばん古い記録の時刻 */
    var monthFirst = {};
    out.forEach(function (g) {
      g.items.forEach(function (r) { var m = r.date.slice(0, 7); if (!(m in monthFirst) || g.atMs < monthFirst[m]) monthFirst[m] = g.atMs; });
    });
    var cand = [], candN = 0;
    out.forEach(function (g) {
      g.items.sort(function (p, q) { return p.date < q.date ? -1 : p.date > q.date ? 1 : p.staff_id < q.staff_id ? -1 : p.staff_id > q.staff_id ? 1 : 0; });
      g.shortN = g.items.filter(function (r) { return r.short; }).length;
      g.maxId = g.items.reduce(function (m, r) { return r.id > m ? r.id : m; }, 0);
      g.first = false;
      if (more || !g.items.length) return;
      var ok = g.items.every(function (r) { return r.isNew && monthFirst[r.date.slice(0, 7)] === g.atMs; });
      if (ok) { cand.push(g); candN += g.items.length; }
    });
    if (candN > FIRST_MIN) cand.forEach(function (g) { g.first = true; });
    out.sort(function (p, q) { return q.atMs - p.atMs || (p.by < q.by ? -1 : p.by > q.by ? 1 : 0); });
    return out;
  }

  function seenOf(v) { return typeof v === 'number' && isFinite(v) && v >= 0 ? v : (typeof v === 'string' && /^\d+$/.test(v) ? +v : null); }
  /* 帯の件数: 見た印 seen より大きい id の行の数。「初めての取り込み」の回は数えない（自動の反映の回も数える）。seen が読めない時は 0 */
  function countUnseen(gs, seen) {
    var s = seenOf(seen);
    if (s == null) return 0;
    var n = 0;
    (Array.isArray(gs) ? gs : []).forEach(function (g) {
      if (!g || g.first || !Array.isArray(g.items)) return;
      g.items.forEach(function (r) { if (r && r.id > s) n++; });
    });
    return n;
  }
  /* その回にまだ見ていない行があるか（カードの「新」の札・初めての取り込みの回には付けない） */
  function unseen(g, seen) {
    var s = seenOf(seen);
    return s != null && !!g && !g.first && g.maxId > s;
  }
  /* 読んだ記録の最大の id（見た印として送る値） */
  function maxId(gs) {
    return (Array.isArray(gs) ? gs : []).reduce(function (m, g) { return g && g.maxId > m ? g.maxId : m; }, 0);
  }

  /* 「2026/12/17 10:23」（日本時間） */
  function atText(t) {
    if (typeof t !== 'number' || !isFinite(t)) return '';
    var d = new Date(t + JST);
    return d.getUTCFullYear() + '/' + (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + d.getUTCHours() + ':' + pad(d.getUTCMinutes());
  }
  /* した人の言い方（auto はシフトの自動の反映） */
  function byText(by) { return !by || by === 'auto' || /^auto(:|$)/.test(by) ? 'シフトの自動の反映' : by; }

  var api = { rowText: rowText, dayText: dayText, minutes: minutes, compareDay: compareDay, normRow: normRow, groups: groups,
    countUnseen: countUnseen, unseen: unseen, maxId: maxId, atText: atText, byText: byText, NOTE: NOTE, FIRST_MIN: FIRST_MIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.KintaiSchedHist = api;
})(typeof window !== 'undefined' ? window : this);
