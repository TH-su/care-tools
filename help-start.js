/*
 * help-start.js — 使い方の頁（help.html）の「最初の30分で覚える5つ」を、役割ごとに1つずつ送って見せる部品（2026-12-09 本人指示・文と絵は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 1. 役割は4つ（介護職 care・看護職 nurse・事務所 office・管理者 admin）。手順の文と絵は help.html の中にあり（id="first-<役割>" の箱に
 *    5つの li）、この部品は二重に持たない。部品が読めない時は、4つの役割の5つの手順が全部そのまま読める。
 * 2. 住所の ?start=<役割> で、その役割の手順を開いて見出しへ移る（招待の紙の QR から1押しで来る）。受ける値は ROLES の4つだけ
 *    （決まっていない値では何もしない・値を画面に書かない）。
 * 3. 再読み込みで今いる役割と手順の番号に戻す（端末に残すのは鍵 su_help_start の「役割:番号」だけ・決まった値だけ受ける・
 *    住所の ?start= の役割が先で、控えが同じ役割の時だけ番号を戻す）。
 * 4. 「最後まで見た」は、この頁を開いてから、その役割の1〜5を全部見て、次へで5へ進んだ時（戻した位置・住所で開いた位置からは数えない）。
 *    1つの頁で役割ごとに1回だけ、使い方で探した回数と同じ控え su_help_q に印 s30-<役割> の回数だけを足す（日と印と回数だけ・中身なし）。
 *    控えはメニュー（su-help-send.js）がログインしている時に共通 DB（統合 0166 の help_note）へ送り、管理者は写しの見比べで見る（help-stats.js）。
 * ★文字は textContent だけ。例外を外に出さない。画面の動き・保存・通信には触れない（数えるのは端末の控えに足すだけ）。
 */
(function (root) {
  'use strict';
  var ROLES = ['care', 'nurse', 'office', 'admin'];
  var STEPS = 5, QKEY = 'su_help_q', VKEY = 'su_help_start';

  /* ── 純関数（試験 check/unit/help_start30_test.js） ── */
  function roleOk(r) { return typeof r === 'string' && ROLES.indexOf(r) >= 0; }
  /* 住所の ?start=<役割>（決まった4つだけ） */
  function fromQuery(search) {
    var m = /[?&]start=([a-z]{1,10})(?:&|$)/.exec(String(search || ''));
    return m && roleOk(m[1]) ? m[1] : null;
  }
  /* 控えの「役割:番号」→ {r, s}（形の合わない値は null） */
  function parseView(v) {
    var m = /^([a-z]{1,10}):([1-5])$/.exec(String(v || ''));
    return m && roleOk(m[1]) ? { r: m[1], s: Number(m[2]) } : null;
  }
  /* 数える印（help_note の印の形 ^[a-z][a-z0-9-]{0,23}$ に収まる） */
  function topicOf(r) { return roleOk(r) ? 's30-' + r : null; }
  /* 最後まで見たか: 1〜STEPS を全部見て、次へで最後へ進んだ時だけ */
  function isDone(seen, step, byNext) {
    if (!byNext || step !== STEPS || !seen) return false;
    for (var i = 1; i <= STEPS; i++) if (!seen[i]) return false;
    return true;
  }
  var api = { ROLES: ROLES, STEPS: STEPS, roleOk: roleOk, fromQuery: fromQuery, parseView: parseView, topicOf: topicOf, isDone: isDone };
  root.HelpStart = api;
  if (typeof document === 'undefined') return;

  function note(e) { try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('help-start', e); } catch (x) { /* 何もしない */ } }
  function $(id) { return document.getElementById(id); }

  var cur = null, step = 1, seen = {}, counted = {};

  function saveView() { try { root.localStorage.setItem(VKEY, cur + ':' + step); } catch (e) { /* 残せなくても動く */ } }
  function count(r) {
    try {
      if (counted[r]) return;
      counted[r] = true;
      var C = root.HelpFindCalc, t = topicOf(r);
      if (!C || typeof C.bump !== 'function' || !t) return;
      var q = C.clean(JSON.parse(root.localStorage.getItem(QKEY) || '{}'), Date.now());
      root.localStorage.setItem(QKEY, JSON.stringify(C.bump(q, { k: 'hit', t: t }, Date.now())));
    } catch (e) { note(e); }
  }
  function show(r, s, byNext) {
    if (!roleOk(r)) return;
    if (r !== cur) seen = {};
    cur = r; step = Math.min(Math.max(1, s | 0), STEPS);
    seen[step] = true;
    ROLES.forEach(function (x) {
      var b = $('fs-b-' + x), box = $('first-' + x);
      if (b) b.setAttribute('aria-pressed', x === r ? 'true' : 'false');
      if (box) box.hidden = x !== r;
    });
    var box = $('first-' + r);
    var items = box ? box.querySelectorAll('ol.fs-steps > li') : [];
    for (var i = 0; i < items.length; i++) items[i].hidden = (i + 1) !== step;
    /* 前へ・次へは今の手順の文のすぐ下へ移す（PC では絵の横・スマートフォンでは絵の上＝読み終えた所で押せる） */
    var nav = $('fs-nav-' + r), txt = items[step - 1] ? items[step - 1].querySelector('.fs-txt') : null;
    if (nav && txt && nav.parentNode !== txt) txt.appendChild(nav);
    var endp = $('fs-end-' + r);
    if (endp && txt && endp.parentNode !== txt) txt.appendChild(endp);
    var pos = $('fs-pos-' + r);
    if (pos) pos.textContent = step + ' / ' + STEPS;
    var prev = $('fs-prev-' + r), next = $('fs-next-' + r), end = $('fs-end-' + r);
    if (prev) prev.disabled = step === 1;
    if (next) next.hidden = step === STEPS;
    if (end) end.hidden = step !== STEPS;
    saveView();
    if (isDone(seen, step, byNext)) count(r);
  }
  function focusStep() {
    try { var h = document.querySelector('#first-' + cur + ' ol.fs-steps > li:not([hidden]) .fs-h'); if (h) h.focus({ preventScroll: false }); } catch (e) { /* 何もしない */ }
  }
  /* 開き方が再読み込みか戻る・進むか（新しく開いた時は控えへ戻さない。共有の現場スマホで前の人の続きから始めないため） */
  function isReturn() {
    try {
      var pf = root.performance;
      var n = pf && pf.getEntriesByType ? pf.getEntriesByType('navigation')[0] : null;
      if (n) return n.type === 'reload' || n.type === 'back_forward';
      return !!(pf && pf.navigation && (pf.navigation.type === 1 || pf.navigation.type === 2));
    } catch (e) { return false; }
  }
  /* 手順の箱を縮めると、その下で先に節へ移っていた所（?sec=・?t=・# で開いた時）が上へずれる。
     焦点のある要素（無ければ画面の上の要素）の画面上の位置を縮める前後で比べ、ずれた分だけ戻す（ブラウザの自動の補正に頼らない） */
  function keepPlace(wrap, fn) {
    var a = null, t0 = null;
    try {
      if ((root.scrollY || root.pageYOffset || 0) > 0) {
        a = document.activeElement;
        if (!a || a === document.body || a === document.documentElement) a = document.elementFromPoint ? document.elementFromPoint(8, 8) : null;
        if (a && wrap.contains(a)) a = null;
        if (a && a.getBoundingClientRect) t0 = a.getBoundingClientRect().top;
      }
    } catch (e) { a = null; }
    fn();
    try {
      if (a && t0 !== null && document.documentElement.contains(a)) {
        var d = a.getBoundingClientRect().top - t0;
        if (Math.abs(d) > 1 && root.scrollBy) root.scrollBy(0, d);
      }
    } catch (e) { note(e); }
  }
  function boot() {
    try {
      var wrap = $('fs-box');
      if (!wrap) return;
      /* ?start= の時は自分で「最初の30分」の見出しへ移るので位置は戻さない */
      if (fromQuery(root.location && root.location.search)) setup(wrap);
      else keepPlace(wrap, function () { setup(wrap); });
    } catch (e) { note(e); }
  }
  function setup(wrap) {
    try {
      wrap.classList.add('fs-on');   // 部品が動く時だけ、1つずつ送る形にする（動かない時は全部の手順が読める）
      ROLES.forEach(function (r) {
        var b = $('fs-b-' + r);
        if (b) { b.hidden = false; b.addEventListener('click', function () { show(r, 1, false); focusStep(); }); }
        var prev = $('fs-prev-' + r), next = $('fs-next-' + r);
        if (prev) prev.addEventListener('click', function () { show(r, step - 1, false); focusStep(); });
        if (next) next.addEventListener('click', function () { show(r, step + 1, true); focusStep(); });
      });
      var q = fromQuery(root.location && root.location.search);
      var v = null;
      try { v = parseView(root.localStorage.getItem(VKEY)); } catch (e) { v = null; }
      if (q) {
        /* 住所の役割が先。再読み込み・戻るで同じ役割を見ていた時だけ、その番号に戻す（新しく開いた時は1から） */
        show(q, v && v.r === q && isReturn() ? v.s : 1, false);
        var h = $('h-first');
        if (h) { if (h.scrollIntoView) h.scrollIntoView({ block: 'start' }); if (h.focus) h.focus({ preventScroll: true }); }
        return;
      }
      if (v && isReturn()) show(v.r, v.s, false);
      else {   // 新しく開いた時・役割をまだ選んでいない時は、手順を出さずに役割のボタンだけを並べる
        ROLES.forEach(function (r) { var box = $('first-' + r); if (box) box.hidden = true; });
      }
    } catch (e) { note(e); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : this);
