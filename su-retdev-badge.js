/*
 * su-retdev-badge.js — メニューの「職員マスタ」のタイルに、退職した方に登録した端末が残っている時だけの札を出す（本人指示 2027-01-02・タイルと文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「退職者の端末 2台（アプリの使える人で取り消す）」。退職日を過ぎた方の「自分の勤怠」の登録端末が1台でも残っている時だけ
 *   （0台・口が無い・断られた・形が違う時は出さない）。取り消すのは「アプリの使える人」の「退職した方に残っている端末」。
 * ★管理者（2段階認証まで）だけ・現場の端末では聞かない。読むのは数だけの口（app_access_retired_badge・統合 0300）で、氏名は答えにも無い。端末に何も残さない。
 * ★.due を付けない（札の付け直し・今日やることの帯に拾われない）。見た目は index.html の .tile .retdevdue。
 *   使い方（index.html）: SURetdevBadge.start(root) / SURetdevBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/app_access_more_test.js
 */
(function () {
  'use strict';
  if (window.SURetdevBadge || !window.SUTileBadge) return;
  function int(v) { return typeof v === 'number' && Math.floor(v) === v && v >= 1 && v <= 100000; }
  /* app-access-calc.js の badgeText と同じ文（メニューでほかの部品を読まないため、ここに短く持つ。同じことは試験で確かめる） */
  function text(d) {
    if (!d || d.ok !== true || !int(d.staff) || !int(d.devices)) return '';
    return '退職者の端末 ' + d.devices + '台（アプリの使える人で取り消す）';
  }
  var b = window.SUTileBadge.make({ href: 'staff-master.html', cls: 'retdevdue', roles: ['admin'], rpc: 'app_access_retired_badge', text: text });
  window.SURetdevBadge = { start: b.start, apply: b.apply, text: text };
})();
