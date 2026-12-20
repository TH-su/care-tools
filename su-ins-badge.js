/*
 * su-ins-badge.js — メニューの「入居者マスタ」のタイルに、証の期限（認定・負担割合証・医療保険証／資格確認書）の
 *   期限切れ・30日以内・60日以内の数の札を出す（本人依頼 2026-12-20・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「証 切れ2・30日1・60日3」（文は res-ins-calc.js の badgeText・0の区分は省く）。全部0・読めない時は出さない（今と同じ見た目）。
 * ★事務所の端末で、事務所・管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口
 *   （統合 0237 の res_ins_count）を読む。答えは数だけで、氏名・番号は答えにも無い。端末には何も残さない。現場の端末では聞かない。
 * ★.due を付けない（札の付け直し・今日やることの帯に拾われない）。口が無い（0237 の前）・断られた・読めない・形が違う時は札を出さない。
 *   使い方（index.html）: SUInsBadge.start(root) / SUInsBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/su_ins_badge_test.js
 */
(function () {
  'use strict';
  if (window.SUInsBadge) return;

  /* 札の文（res-ins-calc.js の badgeText）。部品が無い・形が違えば ''（出さない） */
  function text(d) { try { return window.ResInsCalc && typeof window.ResInsCalc.badgeText === 'function' ? window.ResInsCalc.badgeText(d) : ''; } catch (e) { return ''; } }

  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'resident-master.html', cls: 'insdue',   /* .due を付けない: メニューの札の付け直し（refreshDue）に外されず、今日やることの帯にも拾われない。見た目は index.html の .tile .insdue */
    roles: ['admin', 'office'],                    /* 現場の端末・現場のアカウントでは聞かない */
    rpc: 'res_ins_count',
    text: text
  }) : null;
  if (!b) return;
  window.SUInsBadge = { start: b.start, apply: b.apply, text: text };
})();
