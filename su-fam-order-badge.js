/*
 * su-fam-order-badge.js — メニューの「入居者マスタ」のタイルに、家族の連絡の順番（1番）が決まっていない方の人数の札を出す（2026-12-13 本人指示）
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
  if (window.SUFamOrderBadge) return;

  var TIMEOUT_MS = 15000;
  var AGAIN_MS = 30000, lastAt = 0;
  var HREF = 'resident-master.html';
  var gen = 0, shown = '', root = null;

  function apply(r) {
    try {
      if (r) root = r;
      if (!root) return;
      var olds = root.querySelectorAll('a.tile .fodue');
      for (var i = 0; i < olds.length; i++) olds[i].parentNode.removeChild(olds[i]);
      if (!shown) return;
      var tiles = root.querySelectorAll('a.tile');
      for (var j = 0; j < tiles.length; j++) {
        if (tiles[j].getAttribute('href') !== HREF) continue;
        var s = document.createElement('span');
        s.className = 'fodue';   /* .due を付けない: メニューの札の付け直し（refreshDue）に外されず、今日やることの帯にも拾われない（反証レビュー 2026-12-13）。見た目は index.html の .tile .fodue */
        s.textContent = shown;
        tiles[j].appendChild(s);
      }
    } catch (e) { /* 付けられなくてもメニューは動く */ }
  }

  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }

  function fetchText(my) {
    return window.SUMenu.loadAuth().then(function () {
      if (my !== gen || !window.SUAuth || !window.FamContactCalc || isField()) return '';
      var A = window.SUAuth;
      return A.check().then(function (st) {
        if (my !== gen || isField()) return '';
        if (!(st && st.status === (A.STATUS && A.STATUS.OK) && st.role === 'admin')) return '';
        return A.client().rpc('res_fam_order_count').then(function (res) {
          if (my !== gen || !res || res.error || isField()) return '';
          return window.FamContactCalc.badgeText(window.FamContactCalc.normCount(res.data));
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

  window.SUFamOrderBadge = { start: start, apply: apply };
})();
