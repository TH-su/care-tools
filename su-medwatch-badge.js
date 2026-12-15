/*
 * su-medwatch-badge.js — メニューの「入居者マスタ」のタイルに、薬の見守りで「気になる」が付き、看護職がまだ確かめていない数の札を出す
 *   （2026-12-15 本人指示「『気になる』は看護職の札と申し送りの候補へ回す」・文は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「見守りで気になる2件」（文は med-watch-calc.js の countText）。0件・読めない時は出さない（今と同じ見た目）。
 * ★看護職の札: 事務所の端末で、事務所・管理者としてログインしていると確かめられた時だけ、メニューを開いた時に共通 DB の数だけの口
 *   （統合 0222 の med_watch_count）を読む。数を返すのは「気になる」を確かめられる方（管理者と「アプリの使える人」の「薬の見直し」で
 *   許した看護職・薬剤師）だけで、誰に出すかは共通 DB が決める（画面は決めない）。氏名・番号・薬は答えにも無い。端末には何も残さない。
 * ★作りは受診の結果の薬の確定待ちの札（su-hvmed-badge.js）と同じ。.due を付けない（札の付け直し・今日やることの帯に拾われない）。
 *   口が無い（0222 の前）・決められない方（denied）・読めない・形が違う時は札を出さない。例外を外に出さない。
 *   使い方（index.html）: SUMedWatchBadge.start(root) / SUMedWatchBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 *   試験は check/unit/med_watch_badge_test.js
 */
(function () {
  'use strict';
  if (window.SUMedWatchBadge) return;

  var TIMEOUT_MS = 15000;
  var AGAIN_MS = 30000, lastAt = 0;
  var HREF = 'resident-master.html';
  var gen = 0, shown = '', root = null;

  /* 札の文（med-watch-calc.js の countText）。部品が無い・形が違えば ''（出さない） */
  function text(d) { try { return window.MedWatch && typeof window.MedWatch.countText === 'function' ? window.MedWatch.countText(d) : ''; } catch (e) { return ''; } }

  function apply(r) {
    try {
      if (r) root = r;
      if (!root) return;
      var olds = root.querySelectorAll('a.tile .mwdue');
      for (var i = 0; i < olds.length; i++) olds[i].parentNode.removeChild(olds[i]);
      if (!shown) return;
      var tiles = root.querySelectorAll('a.tile');
      for (var j = 0; j < tiles.length; j++) {
        if (tiles[j].getAttribute('href') !== HREF) continue;
        var s = document.createElement('span');
        s.className = 'mwdue';   /* .due を付けない: メニューの札の付け直し（refreshDue）に外されず、今日やることの帯にも拾われない（受診の薬の確定待ちの札と同じ）。見た目は index.html の .tile .mwdue */
        s.textContent = shown;
        tiles[j].appendChild(s);
      }
    } catch (e) { /* 付けられなくてもメニューは動く */ }
  }

  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }

  function fetchText(my) {
    return window.SUMenu.loadAuth().then(function () {
      if (my !== gen || !window.SUAuth || isField()) return '';
      var A = window.SUAuth;
      return A.check().then(function (st) {
        if (my !== gen || isField()) return '';
        if (!(st && st.status === (A.STATUS && A.STATUS.OK) && (st.role === 'admin' || st.role === 'office'))) return '';
        return A.client().rpc('med_watch_count').then(function (res) {
          if (my !== gen || !res || res.error || isField()) return '';
          return text(res.data);
        });
      });
    });
  }

  function run() {
    var my = ++gen;
    lastAt = Date.now();
    function off() { shown = ''; apply(); }
    try {
      if (typeof Promise === 'undefined') return off();
      var M = window.SUMenu;
      if (!M || typeof M.hasLogin !== 'function' || typeof M.loadAuth !== 'function' || !M.hasLogin()) return off();
      var t = new Promise(function (ok) { setTimeout(function () { ok(''); }, TIMEOUT_MS); });
      Promise.race([fetchText(my), t]).catch(function () { return ''; }).then(function (s) {
        if (my !== gen) return;
        shown = typeof s === 'string' ? s : '';
        apply();
      });
    } catch (e) { off(); }
  }

  function start(r) {
    try {
      root = r || root;
      if (document.readyState === 'complete') run();
      else window.addEventListener('load', run);
      /* 戻る・画面に戻った時は、前に聞いてから30秒の間は聞き直さない（同じ場面で2回呼ばないため） */
      var soon = function () { if (Date.now() - lastAt >= AGAIN_MS) run(); };
      window.addEventListener('pageshow', function (e) { if (e.persisted) soon(); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) soon(); });
      window.addEventListener('storage', function (e) {
        if (!e || e.key === null || e.key === 'su_device_role' || /^sb-[a-z0-9]+-auth-token$/.test(String(e.key))) run();
      });
    } catch (e) { /* 何もしない */ }
  }

  window.SUMedWatchBadge = { start: start, apply: apply, text: text };
})();
