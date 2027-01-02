/* kaitei-moshimo-calc.js — 入居者マスタ「💴 収支の見通し（管理者機能）」の中の「改定のもしも」の純関数（2027-01-02 新設・本人指示 2027-01-02）
 *
 * 画面の部品 rm-moshimo.js と試験（check/unit/kaitei_moshimo_calc_test.js）が使う。通信・端末への保存・画面の部品には触らない。
 * 令和9年度の介護報酬の改定（令和9年6月等）で、項目ごとに人がその場で入れた仮の増減（％）を、収支の見通しと同じ見込みに掛けて、今との差を出すだけ。
 *
 * 約束:
 *   1. ここに新しい単位・率・限度額を1つも書かない（告示の前の値を入れない）。書いてあるのは、改定の月（一次資料の「令和9年6月等」を6月として）と、人が押せる仮の値の見本（−5・−10・−15）だけ
 *   2. 仮の値は呼び出し側が渡す。ここは保存しない・報酬マスタへ入れない
 *   3. 改定の月より前の月（4〜5月など）には仮の値を掛けない（今の数え方のまま）
 *   4. 差＝今の見込み × 仮の増減 ÷ 100 を、項目ごと・1か月ごとに四捨五入。合計は四捨五入した値を足す（合計と内訳を一致させる）
 *   5. 告示の値がアプリに入った後（national が真）は、仮の値で数えない（null を返し、reason が 'national'）
 *   6. 読めない額・月は推測で埋めず、null を返す。読めない仮の値は null（0 とみなさない）。空は 0
 */
(function (root) {
  'use strict';

  var VERSION = '2027-01-02';
  var START_YM = '2027-06';                 /* 改定の月。check/kaitei/kaitei-r9.md・kaitei-plan.js の hoshu-r9（令和9年6月等・6月1日として）と同じ。試験が見張る */
  var LABEL = '仮の値（告示前）';
  var PRESETS = [-5, -10, -15];             /* 押せる見本。事実ではない */
  var MAX = 50;                             /* 入れられる幅（±50%）。打ち間違いを止めるための幅で、予想ではない */
  /* 収支の見通しが数えられる項目だけ（入居者の分）。在宅の方の訪問・外から通う方の通所・処遇改善加算は、収支の見通しに無いので入れない */
  var ITEMS = [
    { key: 'visit', label: '訪問介護（同じ建物の方）' },
    { key: 'day', label: '通所介護（同じ建物の方）' },
    { key: 'sogo', label: '総合事業（要支援の方）' },
    { key: 'other', label: '訪問・通所に分けられない方' }
  ];
  var NOT_IN = ['訪問介護（在宅の方）', '通所介護（外から通う方・送迎をしない方）', '処遇改善加算'];

  function isYm(s) { return typeof s === 'string' && /^\d{4}-\d{2}$/.test(s) && +s.slice(5, 7) >= 1 && +s.slice(5, 7) <= 12; }
  function yen(v) { return typeof v === 'number' && isFinite(v) && v >= 0; }

  /* 入力欄の文字 → 仮の増減（％）。空は 0。全角の数字・記号は半角に直す。読めない・幅の外は null */
  function normPct(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return isFinite(v) && Math.abs(v) <= MAX ? Math.round(v * 10) / 10 : null;
    var s = String(v).replace(/[０-９．]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/[−ー－‐▲△]/g, '-').replace(/[＋]/g, '+').replace(/[%％\s]/g, '');
    if (s === '') return 0;
    if (!/^[+-]?\d{1,2}(\.\d)?$/.test(s)) return null;
    var n = Number(s);
    return Math.abs(n) <= MAX ? n : null;
  }

  /* input = { months: [{ ym, visit, day, sogo, other }], pct: { visit, day, sogo, other }（％・数）, startYm（既定 START_YM）, national（告示の値が入っていれば真） } */
  function compute(input) {
    input = input || {};
    if (input.national) return { ok: false, reason: 'national' };
    var ms = input.months, start = input.startYm == null ? START_YM : input.startYm, pct = input.pct || {}, P = {}, bad = false;
    if (!isYm(start) || !Array.isArray(ms) || !ms.length) return null;
    ITEMS.forEach(function (it) { var n = normPct(pct[it.key] === undefined ? 0 : pct[it.key]); if (n == null || typeof pct[it.key] === 'string') bad = true; P[it.key] = n; });
    if (bad) return null;
    if (!ms.every(function (m) { return m && isYm(m.ym) && ITEMS.every(function (it) { return yen(m[it.key]); }); })) return null;
    var tot = { now: 0, diff: 0, after: 0, by: {} }, pre = { now: 0, n: 0 }, n = 0;
    ITEMS.forEach(function (it) { tot.by[it.key] = { now: 0, diff: 0 }; });
    var rows = ms.map(function (m) {
      var on = m.ym >= start, now = 0, diff = 0, by = {};
      ITEMS.forEach(function (it) {
        var a = m[it.key], d = on ? Math.round(a * P[it.key] / 100) : 0;
        by[it.key] = { now: a, diff: d }; now += a; diff += d;
        if (on) { tot.by[it.key].now += a; tot.by[it.key].diff += d; }
      });
      if (on) { tot.now += now; tot.diff += diff; tot.after += now + diff; n++; } else { pre.now += now; pre.n++; }
      return { ym: m.ym, on: on, now: now, diff: diff, after: now + diff, by: by };
    });
    return { ok: true, reason: '', rows: rows, total: tot, before: pre, months: n, monthlyAvg: n ? Math.round(tot.diff / n) : 0, pct: P, startYm: start,
      any: ITEMS.some(function (it) { return P[it.key] !== 0; }) };
  }

  /* 画面に出す月の並び: 改定の2か月前（4月）から、改定の月を入れて after か月（既定 12）。今日がもう先なら、今月から */
  function monthsFor(todayYm, after) {
    if (!isYm(todayYm)) return null;
    var k = after == null ? 12 : after, out = [], y = +START_YM.slice(0, 4), m = +START_YM.slice(5, 7) - 2;
    if (!(k >= 1 && k <= 36 && Math.floor(k) === k)) return null;
    for (var i = 0; i < k + 2; i++) {
      var mm = m + i, ym = (y + Math.floor((mm - 1) / 12)) + '-' + ('0' + (((mm - 1) % 12) + 1)).slice(-2);
      if (ym >= todayYm) out.push(ym);
    }
    return out;
  }

  var api = { VERSION: VERSION, START_YM: START_YM, LABEL: LABEL, PRESETS: PRESETS, MAX: MAX, ITEMS: ITEMS, NOT_IN: NOT_IN, normPct: normPct, compute: compute, monthsFor: monthsFor };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KaiteiMoshimoCalc = api;
})(typeof window !== 'undefined' ? window : this);
