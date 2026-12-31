/*
 * su-haken-badge.js — メニューの「過去シフト分析」のタイルに、派遣の枠が前の月より増えた時だけの札を出す（本人指示 2026-12-31・タイルと文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「派遣の枠 1月 18回（前の月 17回）」。今月の回数が前の月より多い時だけ（同じ・減った・口が無い・断られた・形が違う時は出さない）。
 * ★管理者（2段階認証まで）だけ・現場の端末では聞かない。読むのは数だけの口（haken_slots_badge・統合 0297）で、氏名・時刻・金額は答えにも無い。端末に何も残さない。
 * ★.due を付けない（札の付け直し・今日やることの帯に拾われない）。見た目は index.html の .tile .hakendue。
 *   使い方（index.html）: SUHakenBadge.start(root) / SUHakenBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/haken_page_test.js
 */
(function () {
  'use strict';
  if (window.SUHakenBadge || !window.SUTileBadge) return;
  function int(v, a) { return typeof v === 'number' && Math.floor(v) === v && v >= a && v <= 100000; }
  /* haken-calc.js の badgeText と同じ文（メニューで大きい部品を読まないため、ここに短く持つ。同じことは試験で確かめる） */
  function text(d) {
    if (!d || d.ok !== true || d.show !== true || typeof d.ym !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(d.ym) || !int(d.count, 1) || !int(d.prev, 0) || d.count <= d.prev) return '';
    return '派遣の枠 ' + (+d.ym.slice(5)) + '月 ' + d.count + '回（前の月 ' + d.prev + '回）';
  }
  var b = window.SUTileBadge.make({ href: 'shift-analyzer.html', cls: 'hakendue', roles: ['admin'], rpc: 'haken_slots_badge', text: text });
  window.SUHakenBadge = { start: b.start, apply: b.apply, text: text };
})();
