/*
 * su-kclock-badge.js — メニューの「勤怠管理」のタイルに、打刻のタブレットを置いた後の最初の3日だけ、
 *   「その日に押した人数／出勤の予定の人数」の札を出す（2026-12-30 本人指示・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「打刻 5／12人」（今日タブレットで出勤を押した人数／今日の出勤の予定の人数）。予定が0人で押した人がいる日は「打刻 5人」。
 *   4日目から・置いていない・読めない・形が違う時は出さない（今と同じ見た目）。
 * ★事務所の端末で、管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口
 *   （kintai_clock_start_badge・統合 0277）を読む。答えは数だけで、氏名・職員の番号・端末の印は答えにも無い。
 *   端末には何も残さない。現場の端末では聞かない。
 * ★「置いた日」は、端末の印ごとの、タブレットで押した最初の打刻の日（データベースが数える・端末の設定は増やさない）。
 * ★.due を付けない（札の付け直し・今日やることの帯に拾われない）。口が無い・断られた（勤怠の管理の名簿に無い）時は札を出さない。
 *   使い方（index.html）: SUKclockBadge.start(root) / SUKclockBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/su_kclock_badge_test.js
 */
(function () {
  'use strict';
  if (window.SUKclockBadge) return;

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

  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'kintai.html', cls: 'kclockdue',         /* .due を付けない。見た目は index.html の .tile .kclockdue */
    roles: ['admin'],                              /* 管理者だけ。現場の端末・現場のアカウントでは聞かない */
    rpc: 'kintai_clock_start_badge',
    text: text
  }) : null;
  if (!b) return;
  window.SUKclockBadge = { start: b.start, apply: b.apply, text: text };
})();
