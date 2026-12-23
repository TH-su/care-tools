/*
 * su-event-badge.js — メニューの「入居者マスタ」のタイルに、まだ確定していない出来事（入院・退院など）の数の札を出す（2026-12-23 本人指示・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文: 「出来事の未確定2件」（文は res-event-calc.js の badgeText）。0件・読めない時は出さない（今と同じ見た目）。
 * ★事務所の端末で、管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口（統合 0249 の res_event_due）を読む。
 *   答えは数だけで、氏名・番号は答えにも無い。端末には何も残さない。現場の端末では聞かない。
 * ★.due を付けない（札の付け直し・今日やることの帯に拾われない）。口が無い（0249 の前）・断られた・読めない・形が違う時は札を出さない。
 *   試験は check/unit/res_event_calc_test.js
 */
(function () {
  'use strict';
  if (window.SUEventBadge || !window.SUTileBadge) return;
  function text(d) { try { return window.ResEventCalc ? window.ResEventCalc.badgeText(d) : ''; } catch (e) { return ''; } }
  var b = window.SUTileBadge.make({ href: 'resident-master.html', cls: 'evdue', roles: ['admin'], rpc: 'res_event_due', text: text });
  window.SUEventBadge = { start: b.start, apply: b.apply, text: text };
})();
