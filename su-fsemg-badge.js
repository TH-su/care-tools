/*
 * su-fsemg-badge.js — メニューの「フェイスシート」のタイルに、病院・救急隊用の紙の項目が欠けている入居者の人数の札を出す
 *   （2026-12-21 本人指示「項目が欠けている入居者の数を看護職の札に出す」・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「救急の紙の項目なし3人」（文は fs-emg-calc.js の badgeText）。0人・読めない時は出さない（今と同じ見た目）。
 * ★看護職の札: 事務所の端末で、事務所・管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口
 *   （統合 0245 の fs_emg_miss_count）を読む。数を返すのは管理者と「アプリの使える人」の「薬の見直し」で許した看護職・薬剤師だけで、
 *   誰に出すかは共通 DB が決める（画面は決めない）。氏名・番号・薬・どの項目かは答えにも無い。端末には何も残さない。
 * ★作りは薬の見守りの札（su-medwatch-badge.js）と同じ。.due を付けない（札の付け直し・今日やることの帯に拾われない）。
 *   口が無い（0245 の前）・決められない方（denied）・読めない・形が違う時は札を出さない。例外を外に出さない。
 *   使い方（index.html）: SUFsEmgBadge.start(root) / SUFsEmgBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/fs_emg_badge_test.js
 */
(function () {
  'use strict';
  if (window.SUFsEmgBadge) return;

  /* 札の文（fs-emg-calc.js の badgeText）。部品が無い・形が違えば ''（出さない） */
  function text(d) { try { return window.FsEmgCalc && typeof window.FsEmgCalc.badgeText === 'function' ? window.FsEmgCalc.badgeText(d) : ''; } catch (e) { return ''; } }

  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'facesheet.html', cls: 'fedue',   /* .due を付けない（薬の見守りの札と同じ）。見た目は index.html の .tile .fedue */
    roles: ['admin', 'office'],             /* 誰に数を返すかは共通 DB が決める・現場の端末では読まない */
    rpc: 'fs_emg_miss_count',
    text: text
  }) : null;
  if (!b) return;
  window.SUFsEmgBadge = { start: b.start, apply: b.apply, text: text };
})();
