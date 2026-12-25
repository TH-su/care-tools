/*
 * su-ww-badge.js — メニューの「体重管理」のタイルに、体重の見張り（減りの目安・BMI に当たった方）の人数の札を出す（2026-12-18 本人指示・札の文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js。口は呼ばず、体重管理が事務所の端末で事務所・管理者のログインで数えて残した控え（wr_watch_due・人数と日付だけ）を読む。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「体重の見張り2人（12/18時点）」・手当ての後も減り続けている方がいれば「体重の見張り2人・手当ての後も減り1人（12/18時点）」（weight-watch-calc.js の badgeText・2026-12-22）。0人・控えが無い・崩れている・30日より前・先の日付は出さない。
 * ★管理者・看護職の札: 看護職の役割はログインに無いので、事務所の端末で事務所・管理者としてログインしていると確かめられた時だけ出す（仮置き）。
 *   現場の端末では読まない。控えには氏名・番号が無い。この部品は端末に何も書かない。例外を外に出さない。
 *   使い方（index.html）: SUWwBadge.start(root) / SUWwBadge.apply(root)（組み立て直した後に付け直すだけ）
 */
(function () {
  'use strict';
  if (window.SUWwBadge || !window.SUTileBadge) return;

  var KEY = 'wr_watch_due';
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  var b = window.SUTileBadge.make({
    href: 'weight-record.html', cls: 'wwdue',     /* .due を付けない: 見た目は index.html の .tile .wwdue（記録の完成度の札と同じ） */
    roles: ['admin', 'office'],                   /* 事務所・管理者だけ・現場の端末では読まない */
    ready: function () { return !!window.WeightWatchCalc; },
    rpc: '',
    read: function () { try { return localStorage.getItem(KEY); } catch (e) { return null; } },
    text: function (raw) { return window.WeightWatchCalc.badgeText(raw, today()); }
  });
  window.SUWwBadge = { start: b.start, apply: b.apply };
})();
