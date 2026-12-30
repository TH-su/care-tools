/*
 * su-cert-badge.js — メニューの「入居者マスタ」のタイルに、認定の申請の「申請がまだ」と「30日たっても結果が無い」の数の札を出す（本人指示 2026-12-30・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「認定の申請 まだ2・30日結果なし1」（文は res-cert-calc.js の badgeText・0の分は省く）。両方0・読めない時は出さない（今と同じ見た目）。
 *   まだ＝認定の終わりまで60日以内（過ぎた方も）で、申請の記録が無い在籍の方の数／30日結果なし＝申請した日から30日たっても結果の無い申請の数。
 *   数え方は共通 DB（統合 0278）の1か所だけで、ここでは数え直さない。
 * ★事務所の端末で、事務所・管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口
 *   （res_cert_app_count）を読む。答えは数だけで、氏名・番号は答えにも無い。端末には何も残さない。現場の端末では聞かない。
 * ★.due は付けない（札の付け直しに外されないように）。「今日やること」の帯には、index.html の drawToday がこの札（.certdue）を1行として読む。
 *   答えが届いた時は onChange を呼んで帯を組み直してもらう。口が無い（0278 の前）・断られた・読めない・形が違う時は札を出さない。
 *   使い方（index.html）: SUCertBadge.start(root, onChange) / SUCertBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/su_cert_badge_test.js
 */
(function () {
  'use strict';
  if (window.SUCertBadge) return;
  function text(d) { try { return window.ResCertCalc && typeof window.ResCertCalc.badgeText === 'function' ? window.ResCertCalc.badgeText(d) : ''; } catch (e) { return ''; } }
  var change = null;
  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'resident-master.html', cls: 'certdue',
    roles: ['admin', 'office'],   /* 現場の端末・現場のアカウントでは聞かない */
    rpc: 'res_cert_app_count',
    text: text,
    after: function () { if (typeof change === 'function') change(); }
  }) : null;
  if (!b) return;
  window.SUCertBadge = { start: function (root, onChange) { change = onChange; b.start(root); }, apply: b.apply, text: text };
})();
