/*
 * su-kclock-badge.js — メニューの「勤怠管理」のタイルに、打刻のタブレットを置いた後の最初の3日だけ、
 *   「その日に押した人数／出勤の予定の人数」の札を出す（2026-12-30 本人指示・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文と、置いた日の読み方だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「打刻 5／12人」（始業の時刻を過ぎた今日の出勤の予定の人数のうち、タブレットで出勤を押した人数／その予定の人数・数え方は統合 0282）。予定が0人で押した人がいる日は「打刻 5人」。
 *   4日目から・置いていない・読めない・形が違う時は出さない（今と同じ見た目）。
 * ★事務所の端末で、管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口
 *   （kintai_clock_start_badge・統合 0277・0280）を読む。答えは数だけで、氏名・職員の番号・端末の印は答えにも無い。
 *   端末には何も残さない。現場の端末では聞かない。
 * ★「置いた日」は施設情報の kintaiClock.placedOn（YYYY-MM-DD・日本時間の日付・2026-12-30 本人指示）。書いてあれば、その日から3日目までだけ
 *   その日付を口へ渡して聞き、4日目から・先の日は聞かない（端末を入れ替えても数え直さない）。
 *   書いていない・崩れている・前の版の施設情報の控えの時は、今までどおり値なしで聞く（データベースが端末の印ごとの最初の打刻の日から数える）。
 * ★聞き始めるのは、施設情報を読み終えた後（読めないと分かった後・3秒で打ち切り）。古い控えの日付で聞かないため。
 * ★月に1回の札（2026-12-31 本人指示・文と日数は仮置き）: 月分が終わった翌日から7日の間だけ、その月分に自分で1回も打刻を押していない人の数を
 *   「1月分 1回も押していない人 2人」と出す（別の札・別の口 kintai_clock_month_badge・統合 0291・期間と数える人は口が決める・数だけ）。
 *   0人・期間の外・口が無い・形が違う時は出さない。役割・端末・残さない決まりは上の札と同じ。
 * ★.due を付けない（札の付け直し・今日やることの帯に拾われない）。口が無い・断られた（勤怠の管理の名簿に無い）時は札を出さない。
 * ★締めの前の下見の札と年末年始手当の確かめの札（2027-01-01 本人指示・文と出す日は仮置き）: 別の札・別の口（kintai_preview_badge・kintai_newyear_badge・統合 0298）。
 *   下見は締め日の5日前と当日だけ「下見 残りn件」（その日に勤怠管理の画面が数えた数・まだ数えていない日は「下見 未確認」）、
 *   年末年始は 1/1〜1/10 の間だけ「年末年始手当の確かめ n名」。数だけで、役割・端末・残さない決まりは上の札と同じ。
 * ★3日たっても確認していない、外の支援の予定の変更の札（2027-01-02 本人指示・文と位置は仮置き）: 別の札・別の口（kintai_ext_stale_badge・統合 0300）。
 *   最後に変わってから3日たち、まだ「確認した」を押していない変更・中止の数だけを「支援の変更 3日未確認 n件」と出す。0件・口が無い時は出さない。
 *   使い方（index.html）: SUKclockBadge.start(root) / SUKclockBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   公開の前の確かめ（check/facility-secret-check.mjs）は、この部品の checkSection をそのまま使う。
 *   試験は check/unit/su_kclock_badge_test.js
 */
(function () {
  'use strict';

  function count(v) { return (typeof v === 'number' && v >= 0 && v <= 100000 && Math.floor(v) === v) ? v : -1; }
  /* 札の文。形が違う・3日を過ぎた・数えられない時は ''（出さない） */
  function text(d) {
    if (!d || d.ok !== true || d.show !== true) return '';
    if (d.day !== 1 && d.day !== 2 && d.day !== 3) return '';
    var p = count(d.punched), q = count(d.planned);
    if (p < 0 || q < 0) return '';
    if (q > 0) return '打刻 ' + p + '／' + q + '人';
    return p > 0 ? '打刻 ' + p + '人' : '';
  }

  /* 月に1回の札の文。形が違う・0人の時は ''（出さない） */
  function monthText(d) {
    if (!d || d.ok !== true || d.show !== true) return '';
    var m = typeof d.ym === 'string' ? d.ym.match(/^20\d\d-(0[1-9]|1[0-2])$/) : null, n = count(d.count);
    return m && n > 0 ? (+m[1]) + '月分 1回も押していない人 ' + n + '人' : '';
  }

  /* 締めの前の下見の札の文（2027-01-01 本人指示・文は仮置き）。出す日（締め日の5日前と当日）は口が決める。
     今日まだ勤怠管理を開いて数えていない時は「下見 未確認」。0件・形が違う時は ''（出さない） */
  function previewText(d) {
    if (!d || d.ok !== true || d.show !== true) return '';
    if (d.fresh !== true) return d.fresh === false ? '下見 未確認' : '';
    var n = count(d.n);
    return n > 0 ? '下見 残り' + n + '件' : '';
  }
  /* 年末年始手当の確かめの札の文。0名・形が違う時は ''（出さない） */
  function newYearText(d) {
    if (!d || d.ok !== true || d.show !== true) return '';
    var n = count(d.count);
    return n > 0 ? '年末年始手当の確かめ ' + n + '名' : '';
  }

  /* 3日たっても確認していない、外の支援の予定の変更の札の文。0件・形が違う時は ''（出さない） */
  function extText(d) {
    if (!d || d.ok !== true || d.show !== true) return '';
    var n = count(d.count);
    return n > 0 ? '支援の変更 3日未確認 ' + n + '件' : '';
  }

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  /* 暦にある日付（YYYY-MM-DD・2020〜2099年）なら、その日の通し番号（日）。違えば -1 */
  function dayOf(s) {
    var m = typeof s === 'string' ? s.match(/^(20[2-9]\d)-(\d\d)-(\d\d)$/) : null;
    if (!m) return -1;
    var y = +m[1], mo = +m[2], d = +m[3], t = Date.UTC(y, mo - 1, d), u = new Date(t);
    if (u.getUTCFullYear() !== y || u.getUTCMonth() !== mo - 1 || u.getUTCDate() !== d) return -1;
    return Math.round(t / 86400000);
  }
  /* 施設情報の kintaiClock {placedOn} の崩れた所の名前（公開の前の確かめと同じ物を使う）。無い（null）は崩れではない */
  function checkSection(sec) {
    if (sec == null) return [];
    if (!isObj(sec)) return ['kintaiClock'];
    var bad = [];
    Object.keys(sec).forEach(function (k) { if (k !== 'placedOn' || dayOf(sec[k]) < 0) bad.push(k); });
    return bad;
  }
  /* 置いた日（YYYY-MM-DD）。書いていない・崩れている時は '' */
  function placedOf(sec) { return (isObj(sec) && dayOf(sec.placedOn) >= 0) ? sec.placedOn : ''; }
  /* 口へ渡す値。置いた日が無ければ null（値なしで聞く）・3日の外なら false（聞かない）・3日の中なら { p_placed } 。今日は日本時間の日付 */
  function argsOf(sec, nowMs) {
    var placed = placedOf(sec);
    if (!placed) return null;
    var n = Math.floor((nowMs + 9 * 3600000) / 86400000) - dayOf(placed) + 1;
    return (n >= 1 && n <= 3) ? { p_placed: placed } : false;
  }

  var pure = { text: text, monthText: monthText, previewText: previewText, newYearText: newYearText, extText: extText, checkSection: checkSection, placedOf: placedOf, argsOf: argsOf };
  if (typeof module === 'object' && module && module.exports) module.exports = pure;
  if (typeof window === 'undefined' || window.SUKclockBadge) return;

  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'kintai.html', cls: 'kclockdue',         /* .due を付けない。見た目は index.html の .tile .kclockdue */
    roles: ['admin'],                              /* 管理者だけ。現場の端末・現場のアカウントでは聞かない */
    rpc: 'kintai_clock_start_badge',
    args: function () {
      var sec = null;
      try { if (window.SUFacility && typeof window.SUFacility.section === 'function') sec = window.SUFacility.section('kintaiClock'); } catch (e) { sec = null; }
      return argsOf(sec, Date.now());
    },
    text: text
  }) : null;
  if (!b) return;
  /* 月に1回の札。置いた日とは関係なく聞く（出す期間はデータベースが決め、外なら読むだけですぐ返る） */
  var bm = window.SUTileBadge.make({
    href: 'kintai.html', cls: 'kclockmon',         /* .due を付けない。見た目は index.html の .tile .kclockmon */
    roles: ['admin'],
    rpc: 'kintai_clock_month_badge',
    text: monthText
  });
  /* 締めの前の下見の残りの数（締め日の5日前と当日だけ・統合 0298）と、年末年始手当の確かめの人数（1/1〜1/10 の間だけ・統合 0298）。
     どちらも出す日と数はデータベースが決め、答えは数だけ。口が無い・断られた時は出さない */
  var bp = window.SUTileBadge.make({ href: 'kintai.html', cls: 'kclockpv', roles: ['admin'], rpc: 'kintai_preview_badge', text: previewText });
  var bn = window.SUTileBadge.make({ href: 'kintai.html', cls: 'kclockny', roles: ['admin'], rpc: 'kintai_newyear_badge', text: newYearText });
  /* 3日たっても確認していない、外の支援の予定の変更の数（統合 0300） */
  var bx = window.SUTileBadge.make({ href: 'kintai.html', cls: 'kclockext', roles: ['admin'], rpc: 'kintai_ext_stale_badge', text: extText });
  /* 聞き始めるのは、施設情報を読み終えた後（読めないと分かった後）か、3秒待っても終わらない時。
     端末の古い控えのまま聞いて、置いた日を読み違えないため（反証レビュー 2026-12-30）。施設情報の部品が無い時はすぐ始める */
  var WAIT_MS = 3000;
  function start(root) {
    try { bm.start(root); } catch (e) { /* 月に1回の札が出なくても、3日の札は動く */ }
    try { bp.start(root); } catch (e) { /* 下見の札が出なくても、ほかの札は動く */ }
    try { bn.start(root); } catch (e) { /* 年末年始の札が出なくても、ほかの札は動く */ }
    try { bx.start(root); } catch (e) { /* 外の支援の札が出なくても、ほかの札は動く */ }
    var done = false;
    function go() { if (done) return; done = true; b.start(root); }
    function wait() {
      try {
        var F = window.SUFacility;
        if (!F || typeof F.onReady !== 'function') return go();
        setTimeout(go, WAIT_MS);
        F.onReady(go);
      } catch (e) { go(); }
    }
    try {
      if (document.readyState === 'complete') wait();
      else window.addEventListener('load', wait);
    } catch (e) { go(); }
  }
  window.SUKclockBadge = { start: start, apply: function (root) { b.apply(root); bm.apply(root); bp.apply(root); bn.apply(root); bx.apply(root); }, text: text, monthText: monthText, previewText: previewText, newYearText: newYearText, extText: extText, argsOf: argsOf };
})();
