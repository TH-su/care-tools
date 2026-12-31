/* samebld-diff-calc.js — 入居者マスタ「💴 収支の見通し」の中の「同一建物減算（訪問介護）が12%になった時の差の見込み」の純関数（2026-12-31 新設・本人指示 2026-12-31）
 *
 * 画面の部品 rm-samebld.js と試験（check/unit/samebld_diff_calc_test.js）が使う。通信・端末への保存・画面の部品には触らない。
 * 施設の値・今の率・金額は全部呼び出し側が渡す（ここに書かない）。
 *
 * 約束:
 *   1. 判定期間と適用期間: 前期＝その年の 3/1〜8/31 → 適用 10月〜翌年3月（計算書の期限 9/15）
 *      後期＝9/1〜翌年2月の末日 → 適用 4月〜9月（計算書の期限 3/15）
 *      出すのは、期限がまだ過ぎていない物のうち、期限がいちばん近い判定期間（期限の日までは、終わったばかりの判定期間の分。ワークスケジュールの割合の画面と同じ選び方）
 *   2. 月ごとの差＝訪問介護の見込み ×（なった時の率 − 今の率）÷ 100 を、1か月ごとに四捨五入。合計は四捨五入した値を足す（合計と内訳を一致させる）
 *   3. 差は減る額を正の数で返す。今の率が既になった時の率以上なら、差は0で reason が 'already'
 *   4. 読めない率・額は推測で埋めず、null を返す
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-31';

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function daysIn(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

  /* 今日（YYYY-MM-DD）から見て、計算書の期限（3/15・9/15。当日を含む）がいちばん近い判定期間と、その割合で決まる適用期間。読めない日付は null */
  function applyPeriod(today) {
    var t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(today == null ? '' : today));
    if (!t) return null;
    var y = +t[1], m = +t[2], d = +t[3];
    if (m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
    var md = m * 100 + d, first = md > 315 && md <= 915, base = md <= 315 ? y - 1 : y;   /* 3/15 までは前の年の9月に始まった後期・9/15 までは前期 */
    var judge = first
      ? { from: base + '-03-01', to: base + '-08-31', label: '前期' }
      : { from: base + '-09-01', to: (base + 1) + '-02-' + pad2(daysIn(base + 1, 2)), label: '後期' };
    var months = [];
    for (var i = 0; i < 6; i++) {
      var k = (first ? 10 : 4) + i;
      months.push((first ? base + (k > 12 ? 1 : 0) : base + 1) + '-' + pad2(k > 12 ? k - 12 : k));
    }
    return { judge: judge, apply: { fromYm: months[0], toYm: months[5], months: months }, due: first ? base + '-09-15' : (base + 1) + '-03-15' };
  }

  function rate(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v < 100; }

  /* input = { months: [{ ym, visitYen }], nowPct, toPct（既定 12） } */
  function diff(input) {
    input = input || {};
    var now = input.nowPct, to = input.toPct == null ? 12 : input.toPct, ms = input.months;
    if (!rate(now) || !rate(to) || !Array.isArray(ms) || !ms.length) return null;
    if (!ms.every(function (x) { return x && typeof x.visitYen === 'number' && isFinite(x.visitYen) && x.visitYen >= 0; })) return null;
    var already = now >= to, total = 0;
    var rows = ms.map(function (x) {
      var v = already ? 0 : Math.round(x.visitYen * (to - now) / 100);
      total += v;
      return { ym: x.ym, visitYen: x.visitYen, diffYen: v };
    });
    return { rows: rows, totalDiff: total, monthlyAvg: Math.round(total / rows.length), nowPct: now, toPct: to, reason: already ? 'already' : '' };
  }

  var api = { VERSION: VERSION, applyPeriod: applyPeriod, diff: diff };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SameBldDiffCalc = api;
})(typeof window !== 'undefined' ? window : this);
