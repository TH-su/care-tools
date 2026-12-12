/*
 * su-patch-due-badge.js — メニューの「貼り薬カレンダー」のタイルに、貼り替えの予定日を過ぎても印の無い方の人数の札を出す（2026-12-12 本人指示）
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「予定日を過ぎて印なし2人（12/12時点）」（文は patch-due-calc.js の badgeText・仮置き）。0人・読めない時は出さない（今と同じ見た目）。
 * ★代表者「推奨どおり」（2026-12-12）: 現場の端末にも人数だけ出す。ほかの札（端末の控えを読むだけ・現場端末では読まない）と違い、
 *   この札はメニューを開いた時に共通 DB の人数だけの口（統合 0205 の patch_due_count・人数と日付だけ）を読む。氏名・番号は答えにも無い。
 * ★読むのは、この端末にログインの記録があり、現場・事務所・管理者として確かめられた時だけ（役割はデータベースが決める）。端末には何も残さない。
 * ★メニューの表示は待たせない（読み込みが終わってから裏で確かめる）。遅れて届いた答え・用途やログインが変わった後の答えは世代で捨てる。
 *   口が無い（0205 の前）・読めない・形が違う時は札を出さない。例外を外に出さない。
 *   使い方（index.html）: SUPatchDueBadge.start(root) / SUPatchDueBadge.apply(root)（組み立て直した後に付け直すだけ・通信しない）
 */
(function () {
  'use strict';
  if (window.SUPatchDueBadge) return;

  var TIMEOUT_MS = 15000;
  var AGAIN_MS = 30000, lastAt = 0;
  var HREF = 'patch-calendar.html';
  var gen = 0, shown = '', root = null;

  function apply(r) {
    try {
      if (r) root = r;
      if (!root) return;
      var olds = root.querySelectorAll('a.tile .pdue');
      for (var i = 0; i < olds.length; i++) olds[i].parentNode.removeChild(olds[i]);
      if (!shown) return;
      var tiles = root.querySelectorAll('a.tile');
      for (var j = 0; j < tiles.length; j++) {
        if (tiles[j].getAttribute('href') !== HREF) continue;
        var s = document.createElement('span');
        s.className = 'due pdue';
        s.textContent = shown;
        tiles[j].appendChild(s);
      }
    } catch (e) { /* 付けられなくてもメニューは動く */ }
  }

  function fetchText(my) {
    return window.SUMenu.loadAuth().then(function () {
      if (my !== gen || !window.SUAuth || !window.PatchDue) return '';
      var A = window.SUAuth;
      return A.check().then(function (st) {
        if (my !== gen) return '';
        if (!(st && st.status === (A.STATUS && A.STATUS.OK) && ['field', 'office', 'admin'].indexOf(st.role) >= 0)) return '';
        return A.client().rpc('patch_due_count').then(function (res) {
          if (my !== gen || !res || res.error) return '';
          return window.PatchDue.badgeText(window.PatchDue.normCount(res.data));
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

  window.SUPatchDueBadge = { start: start, apply: apply };
})();
