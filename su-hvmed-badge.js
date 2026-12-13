/*
 * su-hvmed-badge.js — メニューの「入居者マスタ」のタイルに、受診の結果の薬の変更の候補のうち、渡してから3日以上確定されていない数の札を出す
 *   （2026-12-14 本人指示「候補が3日以上確定されていない数を看護職の札に出す」・文は仮置き）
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

  var TIMEOUT_MS = 15000;
  var AGAIN_MS = 30000, lastAt = 0;
  var HREF = 'resident-master.html';
  var gen = 0, shown = '', root = null;

  function num(n) { return typeof n === 'number' && isFinite(n) && n >= 0 && n <= 9999 && Math.floor(n) === n; }
  /* 札の文。形が1つでも違えば ''（出さない） */
  function text(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1 || !num(d.n) || !num(d.wait) || d.n > d.wait) return '';
    if (typeof d.today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.today)) return '';
    return d.n > 0 ? '受診の薬の確定待ち（3日以上）' + d.n + '件' : '';
  }

  function apply(r) {
    try {
      if (r) root = r;
      if (!root) return;
      var olds = root.querySelectorAll('a.tile .hvdue');
      for (var i = 0; i < olds.length; i++) olds[i].parentNode.removeChild(olds[i]);
      if (!shown) return;
      var tiles = root.querySelectorAll('a.tile');
      for (var j = 0; j < tiles.length; j++) {
        if (tiles[j].getAttribute('href') !== HREF) continue;
        var s = document.createElement('span');
        s.className = 'hvdue';   /* .due を付けない: メニューの札の付け直し（refreshDue）に外されず、今日やることの帯にも拾われない（連絡の順番の札と同じ）。見た目は index.html の .tile .hvdue */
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
        return A.client().rpc('hv_med_stale_count').then(function (res) {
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

  window.SUHvMedBadge = { start: start, apply: apply, text: text };
})();
