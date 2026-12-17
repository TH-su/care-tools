/*
 * su-rc-badge.js — メニューの「入居者マスタ」のタイルに、記録の完成度で欠けのある方の人数の札を出す（2026-12-17 本人指示・札の文は仮置き）
 * ★作りは共通の部品 su-tile-badge.js。口は呼ばず、入居者マスタが管理者のログインで数えて残した控え（rm_rc_due・人数と日付だけ）を読む。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「記録の欠け3人（12/17時点）」（rec-complete-calc.js の badgeText）。0人・控えが無い・崩れている・30日より前は出さない。
 * ★管理者の札: 事務所の端末で、管理者としてログインしていると確かめられた時だけ出す。現場の端末では読まない。
 *   控えには氏名・番号が無い。この部品は端末に何も書かない。例外を外に出さない。
 *   使い方（index.html）: SURcBadge.start(root) / SURcBadge.apply(root)（組み立て直した後に付け直すだけ）
 */
(function () {
  'use strict';
  if (window.SURcBadge || !window.SUTileBadge) return;

  var KEY = 'rm_rc_due';
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  var b = window.SUTileBadge.make({
    href: 'resident-master.html', cls: 'rcdue',   /* .due を付けない: 札の付け直し（refreshDue）に外されず、今日やることの帯にも拾われない。見た目は index.html の .tile .rcdue */
    roles: ['admin'],                             /* 管理者だけ・現場の端末では読まない */
    ready: function () { return !!window.RecCompleteCalc; },
    rpc: '',
    read: function () { try { return localStorage.getItem(KEY); } catch (e) { return null; } },
    text: function (raw) { return window.RecCompleteCalc.badgeText(raw, today()); }
  });
  window.SURcBadge = { start: b.start, apply: b.apply };
})();
