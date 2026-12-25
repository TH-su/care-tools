/* res-svc-calc.js — 入居者マスタ：自費サービス（3つのパック・自費支援・トロミ代）の月の額と、入力の読み取りの純関数（2026-12-25 代表者の指示）
 *
 * 入れる物は共通 DB（統合 0260）の res_svc_list の形: 使用の行 {rid, from, ex, me, ti, mi（分）, to（true／false／null）, ty（税込の円）, rev}・
 * 単価の行 {from, ex, me, ti, unit, tax, rev}（税別・tax は %）。どちらも「from（'YYYY-MM'）の月分からの内容」で、その月に効くのは from がその月以前でいちばん新しい行（at）。
 * '2000-01' は「前から」。ほかのアプリが額を出す時も、at と monthTotal と同じ数え方にする:
 *   パックと自費支援は税別の単価に消費税を足して1つずつ四捨五入・自費支援は15分ごとに切り上げ・トロミ代は税込の月額をそのまま足す。
 *   入院や月の途中の入居・退居の日割りは数えない（1か月まるごと使った時の額）。収支ダッシュボードの payer.js（svcOf）と同じ式（見本の値を両方の試験に置く）。
 * 画面・通信・端末の控えには触らない。試験は check/unit/res_svc_calc_test.js。 */
(function (root) {
  'use strict';
  var BASE = '2000-01';   // 「前から」の印（共通 DB と同じ）
  var MAX_MI = 44640, MAX_YEN = 1000000;
  function int(v) { var n = Number(v); return isFinite(n) && n > 0 ? Math.round(n) : 0; }

  /* 打った数を読む。空は 0・全角の数字とコンマ・空白・「円」「分」「回」は受ける。読めない・範囲の外は null */
  function num(s, max) {
    var t = String(s == null ? '' : s).normalize('NFKC').replace(/[,\s]/g, '').replace(/(円|分|回)$/, '');
    if (t === '') return 0;
    if (!/^\d{1,9}$/.test(t)) return null;
    var n = parseInt(t, 10);
    return n <= max ? n : null;
  }
  function ymAdd(m, n) { var p = String(m).split('-'), x = (+p[0]) * 12 + (+p[1]) - 1 + n; return Math.floor(x / 12) + '-' + ('0' + (x % 12 + 1)).slice(-2); }
  function using(s) { return !!s && (s.ex === true || s.me === true || s.ti === true || int(s.mi) > 0 || s.to === true); }
  /* その月に効いている行（from がその月以前でいちばん新しい行・無ければ null） */
  function at(rows, m) { var r = null; (rows || []).forEach(function (x) { if (x && x.from <= m && (!r || x.from > r.from)) r = x; }); return r; }
  function last(rows) { return at(rows, '9999-12'); }
  /* 共通 DB の版: その方（単価は施設）の行の rev の合計。行が無ければ 0 */
  function ver(rows) { return (rows || []).reduce(function (n, x) { return n + (x && x.rev || 0); }, 0); }
  function ratesOk(r) { return !!r && ['ex', 'me', 'ti', 'unit', 'tax'].every(function (k) { return typeof r[k] === 'number' && isFinite(r[k]) && r[k] >= 0; }); }
  /* 月の額（税込）。単価が無い・崩れている時は null（0円と出さない） */
  function monthTotal(s, rates) {
    if (!ratesOk(rates)) return null;
    var t = 1 + rates.tax / 100, z = { ex: 0, me: 0, ti: 0, mi: 0, to: 0, total: 0 };
    if (!s) return z;
    if (s.ex === true) z.ex = Math.round(rates.ex * t);
    if (s.me === true) z.me = Math.round(rates.me * t);
    if (s.ti === true) z.ti = Math.round(rates.ti * t);
    z.mi = Math.round(Math.ceil(int(s.mi) / 15) * rates.unit * t);
    if (s.to === true) z.to = int(s.ty);
    z.total = z.ex + z.me + z.ti + z.mi + z.to;
    return z;
  }
  /* 施設の合計。people は1人ごとの行の並び。その月に使っている方の数と額（単価が無ければ額は null） */
  function sum(people, rates, m) {
    var rt = at(rates, m), o = { n: 0, total: ratesOk(rt) ? 0 : null };
    (people || []).forEach(function (rows) {
      var s = at(rows, m); if (!using(s)) return;
      o.n++; if (o.total !== null) o.total += monthTotal(s, rt).total;
    });
    return o;
  }
  /* 保存の前の確かめ。直す所の文（無ければ ''）。f は読み取った値（num の答え） */
  function check(f) {
    if (f.mi === null) return '自費支援の数を、数字で入れてください（1か月 ' + MAX_MI + '分まで）。';
    if (f.ty === null) return 'トロミ代の月額を、数字で入れてください（100万円まで）。';
    return '';
  }
  /* 内容が同じか（いつからの月は見ない） */
  function same(a, b) {
    return ['ex', 'me', 'ti'].every(function (k) { return (a[k] === true) === (b[k] === true); }) && int(a.mi) === int(b.mi) &&
      (a.to == null ? null : a.to) === (b.to == null ? null : b.to) && int(a.ty) === int(b.ty);
  }
  function ymTxt(m) { return m === BASE ? '前から' : m.slice(0, 4) + '年' + parseInt(m.slice(5), 10) + '月分から'; }
  function yen(n) { return n === null || n === undefined ? '—' : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '円'; }

  var api = { MAX_MI: MAX_MI, MAX_YEN: MAX_YEN, BASE: BASE, num: num, ymAdd: ymAdd, ymTxt: ymTxt, using: using, at: at, last: last, ver: ver, ratesOk: ratesOk, monthTotal: monthTotal, sum: sum, check: check, same: same, yen: yen };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ResSvcCalc = api;
})(typeof window !== 'undefined' ? window : this);
