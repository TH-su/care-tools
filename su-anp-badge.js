/*
 * su-anp-badge.js — メニューの「委員会・研修・訓練」のタイルに、期限を過ぎて開いていない回の数と、
 *   期限を過ぎて研修を受けていない職員の数の札を出す（2026-12-26 本人指示・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「未開催2・未受講3」（0の方は省く）。両方0・読めない時は出さない（今と同じ見た目）。
 * ★事務所の端末で、管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口（anp_badge）を読む。
 *   答えは数だけで、氏名・職員の番号は答えにも無い。端末には何も残さない。現場の端末では聞かない。
 * ★数のもとは、「委員会・研修・訓練」の画面が事務所の端末で数えて共通 DB に置いた控え（期限の日付と数だけ）。口は今日より前の期限だけを数える。
 * ★.due を付けない（札の付け直し・今日やることの帯に拾われない）。口が無い・断られた・読めない・形が違う時は札を出さない。
 *   札の文は anp-calc.js の badgeText と同じ読み方（メニューに計算の部品を読ませないため、ここに同じ文を持つ。同じであることは試験で確かめる）
 *   使い方（index.html）: SUAnpBadge.start(root) / SUAnpBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/su_anp_badge_test.js
 */
(function () {
  'use strict';
  if (window.SUAnpBadge) return;

  function count(v) { var n = Number(v); return (n > 0 && n <= 100000 && Math.floor(n) === n) ? n : 0; }
  /* 札の文。形が違う・0 だけの時は ''（出さない） */
  function text(d) {
    if (!d || d.ok !== true) return '';
    var a = count(d.over), b = count(d.staff), out = [];
    if (a) out.push('未開催' + a);
    if (b) out.push('未受講' + b);
    return out.join('・');
  }

  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'annual-plan.html', cls: 'anpdue',       /* .due を付けない。見た目は index.html の .tile .anpdue */
    roles: ['admin'],                              /* 管理者だけ。現場の端末・現場のアカウントでは聞かない */
    rpc: 'anp_badge',
    text: text
  }) : null;
  if (!b) return;
  window.SUAnpBadge = { start: b.start, apply: b.apply, text: text };
})();
