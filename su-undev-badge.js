/*
 * su-undev-badge.js — メニューの「未送信の一覧」のタイルに、送信待ちが24時間以上残っている端末の台数といちばん古い日の札を出す（2027-01-01 代表者の決定・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * 札の文の例: 「未送信が残っている端末 2台・いちばん古い日 12/28」。0台・読めない・形が違う時は出さない。
 * ★管理者としてログインしていると確かめられた時だけ、メニューを開いた時に数と日付だけの口（device_unsent_summary・統合 0294）を読む。
 *   端末の番号・氏名は答えにも無い。端末には何も残さない。現場の端末では聞かない。
 * ★同じタイルの「未送信n」の札（この端末の分）とは別の物。端末ごとの内訳は「アプリの使える人」の「端末の用途」に出る。
 *   使い方（index.html）: SUUndevBadge.start(root) / SUUndevBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/su_unsent_beat_test.js
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.SUUndevBadge) return;
  /* 札の文。形が違う・0台の時は ''（出さない） */
  function text(d) {
    if (!d || d.ok !== true || typeof d.devices !== 'number' || !(d.devices > 0) || d.devices > 100000 || Math.floor(d.devices) !== d.devices) return '';
    var m = typeof d.oldest === 'string' ? d.oldest.match(/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/) : null;
    return m ? '未送信が残っている端末 ' + d.devices + '台・いちばん古い日 ' + (+m[1]) + '/' + (+m[2]) : '';
  }
  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'unsent.html', cls: 'undevdue',          /* .due を付けない。見た目は index.html の .tile .undevdue */
    roles: ['admin'],                              /* 管理者だけ。現場の端末・現場のアカウントでは聞かない */
    rpc: 'device_unsent_summary',
    text: text
  }) : null;
  if (b) window.SUUndevBadge = { start: b.start, apply: b.apply, text: text };
})();
