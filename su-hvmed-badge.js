/*
 * su-hvmed-badge.js — メニューの「入居者マスタ」のタイルに、受診の結果の薬の変更の候補のうち、渡してから3日以上確定されていない数の札を出す
 *   （2026-12-14 本人指示「候補が3日以上確定されていない数を看護職の札に出す」・文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js（読めない時は札を出さないだけ・2026-12-16 共通化）。ここはタイル・役割・口・札の文だけを持つ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「受診の薬の確定待ち（3日以上）2件」。0件・読めない時は出さない（今と同じ見た目）。
 * ★看護職の札: 事務所の端末で、事務所・管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口
 *   （統合 0218 の hv_med_stale_count）を読む。数を返すのは反映・見送りを決められる方（管理者と「アプリの使える人」の「薬の見直し」で
 *   許した看護職・薬剤師）だけで、誰に出すかは共通 DB が決める（画面は決めない）。氏名・番号・病院・薬は答えにも無い。端末には何も残さない。
 * ★メニューの表示は待たせない（読み込みが終わってから裏で確かめる）。遅れて届いた答え・用途やログインが変わった後の答えは世代で捨てる。
 *   口が無い（0218 の前）・決められない方（denied）・読めない・形が違う時は札を出さない。例外を外に出さない。
 *   使い方（index.html）: SUHvMedBadge.start(root) / SUHvMedBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   SUHvMedBadge.text(答え) は札の文を作る純関数（試験は check/unit/hv_med_badge_test.js）
 */
(function () {
  'use strict';
  if (window.SUHvMedBadge) return;

  function num(n) { return typeof n === 'number' && isFinite(n) && n >= 0 && n <= 9999 && Math.floor(n) === n; }
  /* 札の文。形が1つでも違えば ''（出さない） */
  function text(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1 || !num(d.n) || !num(d.wait) || d.n > d.wait) return '';
    if (typeof d.today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.today)) return '';
    return d.n > 0 ? '受診の薬の確定待ち（3日以上）' + d.n + '件' : '';
  }

  var b = window.SUTileBadge ? window.SUTileBadge.make({
    href: 'resident-master.html', cls: 'hvdue',   /* .due を付けない: メニューの札の付け直し（refreshDue）に外されず、今日やることの帯にも拾われない（連絡の順番の札と同じ）。見た目は index.html の .tile .hvdue */
    roles: ['admin', 'office'],                   /* 誰に数を返すかは共通 DB が決める・現場の端末では読まない */
    rpc: 'hv_med_stale_count',
    text: text
  }) : null;
  if (!b) return;
  window.SUHvMedBadge = { start: b.start, apply: b.apply, text: text };
})();
