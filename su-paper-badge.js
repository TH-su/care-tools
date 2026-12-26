/*
 * su-paper-badge.js — メニューの「入居者マスタ」のタイルに、書類の台帳の「今週動く書類」と「提供票まだ」の数の札を出す（2026-12-26 本人の依頼・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「今週動く書類3・提供票まだ12」（文は res-paper-calc.js の badgeText・0の分は省く）。両方0・読めない時は出さない（今と同じ見た目）。
 *   今週動く書類＝期限が7日以内・過ぎた・そろう予定日の無い書類の数。証の期限と計画書の期限は、それぞれの札が別に出すので入れない。
 * ★事務所の端末で、事務所・管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口
 *   （統合 0268 の res_paper_count）を読む。答えは数だけで、氏名・番号は答えにも無い。端末には何も残さない。現場の端末では聞かない。
 * ★.due は付けない（札の付け直しに外されないように）。「今日やること」の帯には、index.html の drawToday がこの札（.paperdue）を1行として読む（提案書の「朝の一覧に1行」）。
 *   答えが届いた時は onChange を呼んで帯を組み直してもらう。口が無い（0268 の前）・断られた・読めない・形が違う時は札を出さない。
 *   使い方（index.html）: SUPaperBadge.start(root, onChange) / SUPaperBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/su_paper_badge_test.js
 */
(function () {
  'use strict';
  if (window.SUPaperBadge) return;
  function text(d) { try { return window.ResPaperCalc && typeof window.ResPaperCalc.badgeText === 'function' ? window.ResPaperCalc.badgeText(d) : ''; } catch (e) { return ''; } }
  var change = null;
  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'resident-master.html', cls: 'paperdue',
    roles: ['admin', 'office'],   /* 現場の端末・現場のアカウントでは聞かない */
    rpc: 'res_paper_count',
    text: text,
    after: function () { if (typeof change === 'function') change(); }
  }) : null;
  if (!b) return;
  window.SUPaperBadge = { start: function (root, onChange) { change = onChange; b.start(root); }, apply: b.apply, text: text };
})();
