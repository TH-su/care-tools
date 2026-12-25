/*
 * su-fam-order-badge.js — メニューの「入居者マスタ」のタイルに、家族の連絡の順番（1番）が決まっていない方の人数の札を出す（2026-12-13 本人指示）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ・2026-12-16 共通化）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「連絡の順番なし3人・家族の欄が空1人（12/13時点）」（文は fam-contact-calc.js の badgeText・仮置き）。0人・読めない時は出さない（今と同じ見た目）。
 * ★管理者の札: 事務所の端末で、管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の人数だけの口
 *   （統合 0215 の res_fam_order_count・人数と日付だけ・管理者だけが呼べる）を読む。氏名・番号・電話は答えにも無い。端末には何も残さない。
 * ★メニューの表示は待たせない（読み込みが終わってから裏で確かめる）。遅れて届いた答え・用途やログインが変わった後の答えは世代で捨てる。
 *   口が無い（0215 の前）・読めない・形が違う時は札を出さない。例外を外に出さない。
 *   使い方（index.html）: SUFamOrderBadge.start(root) / SUFamOrderBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 */
(function () {
  'use strict';
  if (window.SUFamOrderBadge || !window.SUTileBadge) return;

  var b = window.SUTileBadge.make({
    href: 'resident-master.html', cls: 'fodue',   /* .due を付けない: メニューの札の付け直し（refreshDue）に外されず、今日やることの帯にも拾われない（反証レビュー 2026-12-13）。見た目は index.html の .tile .fodue */
    roles: ['admin'],                             /* 管理者だけ・現場の端末では読まない */
    ready: function () { return !!window.FamContactCalc; },
    rpc: 'res_fam_order_count',
    text: function (d) { return window.FamContactCalc.badgeText(window.FamContactCalc.normCount(d)); }
  });
  window.SUFamOrderBadge = { start: b.start, apply: b.apply };
})();
