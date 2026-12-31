/*
 * su-voice-badge.js — メニューの「話して残す」のタイルに、30分を超えて文字になっていない録音と、文字にできなかった録音の数の札を出す（2026-12-31 本人指示・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文: 「録音の文字待ち30分超え1本・文字にできなかった録音2本」。両方0・読めない時は出さない（今と同じ見た目）。
 * ★事務所の端末で、管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口（統合 0295 の vn_badge）を読む。
 *   答えは数だけで、氏名・録音・文は答えにも無い。端末には何も残さない。現場の端末では聞かない。
 * ★.due を付けない（札の付け直し・今日やることの帯に拾われない）。口が無い（0295 の前）・断られた・読めない・形が違う時は札を出さない。
 *   文はここに持つ（メニューで su-voice-calc.js を読まないため）。試験は check/unit/su_voice_badge_test.js
 */
(function () {
  'use strict';
  if (window.SUVoiceBadge || !window.SUTileBadge) return;
  function n(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v; }
  function text(d) {
    if (!d || d.ok !== true || !n(d.late) || !n(d.failed)) return '';
    var o = [];
    if (d.late) o.push('録音の文字待ち30分超え' + d.late + '本');
    if (d.failed) o.push('文字にできなかった録音' + d.failed + '本');
    return o.join('・');
  }
  var b = window.SUTileBadge.make({ href: 'voice-note.html', cls: 'vndue', roles: ['admin'], rpc: 'vn_badge', text: text });
  window.SUVoiceBadge = { start: b.start, apply: b.apply, text: text };
})();
