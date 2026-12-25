/*
 * su-patch-due-badge.js — メニューの「貼り薬カレンダー」のタイルに、貼り替えの予定日を過ぎても印の無い方の人数の札を出す（2026-12-12 本人指示）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ・2026-12-16 共通化）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「予定日を過ぎて印なし2人（12/12時点）」（文は patch-due-calc.js の badgeText・仮置き）。0人・読めない時は出さない（今と同じ見た目）。
 * ★代表者「推奨どおり」（2026-12-12）: 現場の端末にも人数だけ出す。ほかの札（端末の控えを読むだけ・現場端末では読まない）と違い、
 *   この札はメニューを開いた時に共通 DB の人数だけの口（統合 0205 の patch_due_count・人数と日付だけ）を読む。氏名・番号は答えにも無い。
 * ★読むのは、この端末にログインの記録があり、現場・事務所・管理者として確かめられた時だけ（役割はデータベースが決める）。端末には何も残さない。
 * ★メニューの表示は待たせない（読み込みが終わってから裏で確かめる）。遅れて届いた答え・用途やログインが変わった後の答えは世代で捨てる。
 *   口が無い（0205 の前）・読めない・形が違う時は札を出さない。例外を外に出さない。
 *   使い方（index.html）: SUPatchDueBadge.start(root) / SUPatchDueBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 */
(function () {
  'use strict';
  if (window.SUPatchDueBadge || !window.SUTileBadge) return;

  var b = window.SUTileBadge.make({
    href: 'patch-calendar.html', cls: 'pdue', due: true,   /* .due も付ける（今と同じ） */
    roles: ['field', 'office', 'admin'], fieldOk: true,    /* 現場の端末にも人数だけ出す（代表者「推奨どおり」2026-12-12） */
    ready: function () { return !!window.PatchDue; },
    rpc: 'patch_due_count',
    text: function (d) { return window.PatchDue.badgeText(window.PatchDue.normCount(d)); }
  });
  window.SUPatchDueBadge = { start: b.start, apply: b.apply };
})();
