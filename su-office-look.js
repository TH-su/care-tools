/* su-office-look.js — 事務所の管理画面（勤怠管理・給与）の PC の見た目の部品（2026-11-27 本人指示・su-office-look.css と組み）
 *
 * 足すのは3つだけで、どちらも見た目の部品（画面の動き・保存・通信には触れない）:
 *   1. パンくず（メニュー › 勤怠管理 › 今のタブ）… 「メニュー」は index.html へ、真ん中はホームのタブ（給与は最初のタブ）のボタンを押すのと同じ
 *   2. 丸い月の並び（← 2026年 1月…12月 →）… 押すと今の月分の欄（#g-ym・#p-ym）に値を入れ、change を送るだけ。
 *      月分を変えるかどうか（保存していない設定・賞与の確かめなど）は今までどおり画面が決め、欄の値が戻ればこの並びも戻る（0.4 秒ごとに欄を見て合わせる）
 *   3. 画面を切り替える小さいアイコンの列（パンくずの右・2026-12-21 本人指示）… 今出ているタブと同じ順で並べ、押すと本物のタブのボタンを押すのと同じ
 *      （保存していない設定の確かめなどは今までどおり画面が決める）。隠したタブは出さず、後から足されたタブも 0.4 秒ごとに拾う。絵は左のメニューの絵（--sul-ic）を読んで使う
 * ほかに、左に立てたメニュー（PC）では上下の矢印でタブを移れるようにする（給与は今の左右の矢印と同じ道へ渡す）。
 * 読み込めなくても画面は今のまま動く。例外は外に出さず su-errors の記録に残す。文字は textContent で入れる。端末には何も残さない。
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined' || window.__suOfficeLook) return;
  window.__suOfficeLook = true;
  function note(e, where) { try { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('見た目の部品', String(e && e.message || e), 'su-office-look ' + where); } catch (x) { /* 記録できなくても止めない */ } }
  function el(tag, cls, txt) { var x = document.createElement(tag); if (cls) x.className = cls; if (txt != null) x.textContent = txt; return x; }
  function isYm(v) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || '')); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function start() {
    var app = document.getElementById('g-app') || document.getElementById('p-app');
    if (!app) return;
    var isK = app.id === 'g-app';
    var ym = document.getElementById(isK ? 'g-ym' : 'p-ym');
    var bar = app.querySelector(':scope > .bar');
    var tabs = app.querySelector(':scope > .tabs');
    var h1 = document.querySelector('.hdr h1');
    var wide = window.matchMedia ? window.matchMedia('(min-width: 900px)') : { matches: true };

    /* ── 1. パンくず ── */
    var crumb = el('nav', 'sul-crumb no-print'), ol = el('ol'), liMenu = el('li'), aMenu = el('a', '', 'メニュー'), liApp = el('li'), bApp = el('button', '', h1 ? h1.textContent : ''), liNow = el('li'), sNow = el('span', '');
    crumb.setAttribute('aria-label', '今いる場所');
    aMenu.href = 'index.html';
    bApp.type = 'button';
    sNow.setAttribute('aria-current', 'page');
    liMenu.appendChild(aMenu); liApp.appendChild(bApp); liNow.appendChild(sNow);
    ol.appendChild(liMenu); ol.appendChild(liApp); ol.appendChild(liNow); crumb.appendChild(ol);
    app.insertBefore(crumb, app.firstChild);
    function visTabs() { return tabs ? Array.prototype.filter.call(tabs.querySelectorAll(':scope > button[role="tab"]'), function (b) { return !b.hidden; }) : []; }
    function tabName(b) {   /* ボタンの中の文字のうち、件数の札（.tab-n）を除いた名前 */
      var s = ''; if (!b) return s;
      Array.prototype.forEach.call(b.childNodes, function (n) { if (n.nodeType === 3) s += n.nodeValue; });
      return s.trim();
    }
    bApp.addEventListener('click', function () {
      try { var all = visTabs(), first = isK ? tabs.querySelector('button[data-tab="home"]') : all[0]; if (first && first.getAttribute('aria-selected') !== 'true') first.click(); } catch (e) { note(e, 'crumb'); }
    });

    /* ── 3. 画面を切り替える小さいアイコンの列（data-tab は付けない＝本物のタブのボタンと取り違えないため） ── */
    var nav = null, navKey = '';
    if (tabs) {
      nav = el('nav', 'sul-nav no-print');
      nav.setAttribute('aria-label', '画面をアイコンで切り替える');
      app.insertBefore(nav, crumb.nextSibling);
      nav.addEventListener('click', function (e) {
        try {
          var b = e.target && e.target.closest ? e.target.closest('button') : null, k = b && nav.contains(b) ? b.getAttribute('data-sul-go') : '';
          var to = k && visTabs().filter(function (x) { return x.getAttribute('data-tab') === k; })[0];
          if (to) to.click();   /* 今の画面のアイコンも、本物のタブと同じく押すと読み直す */
        } catch (x) { note(x, 'nav'); }
      });
    }
    /* 名前の吹き出しは Esc で消せる（次に乗せる・移ると、また出る） */
    if (nav) {
      nav.addEventListener('keydown', function (e) { if (e.key === 'Escape') nav.setAttribute('data-sul-quiet', '1'); });
      ['mouseover', 'focusin'].forEach(function (k) { nav.addEventListener(k, function () { nav.removeAttribute('data-sul-quiet'); }); });
    }
    function paintNav() {
      if (!nav) return;
      var all = visTabs(), key = (wide.matches ? 'w' : 'n') + all.map(function (b) { return b.getAttribute('data-tab'); }).join('|'), i, b, ic;
      if (key !== navKey) {   /* 並びが変わった時だけ作り直す（押している途中・名前を出している途中のボタンを消さない） */
        navKey = key;
        var on = document.activeElement, back = on && nav.contains(on) ? on.getAttribute('data-sul-go') : '';   /* 焦点のあったアイコン（作り直した後に戻す） */
        while (nav.firstChild) nav.removeChild(nav.firstChild);
        for (i = 0; i < all.length; i++) {
          b = el('button', ''); b.type = 'button';
          b.setAttribute('data-sul-go', all[i].getAttribute('data-tab'));
          ic = window.getComputedStyle ? window.getComputedStyle(all[i]).getPropertyValue('--sul-ic') : '';
          if (ic) b.style.setProperty('--sul-ic', ic);
          nav.appendChild(b);
          if (back && b.getAttribute('data-sul-go') === back) b.focus();
        }
      }
      for (i = 0; i < all.length; i++) {
        b = nav.children[i]; if (!b) continue;
        /* 件数の札（要確認・申請）は左のメニューの札と同じ数をそのまま出す。無い・0 の時は出さない */
        var tn = all[i].querySelector('.tab-n'), cnt = tn && !tn.hidden ? tn.textContent.trim() : '', sp = b.querySelector('.sul-nn');
        if (cnt === '0') cnt = '';
        if ((sp ? sp.textContent : '') !== cnt) {
          if (sp) b.removeChild(sp);
          if (cnt) b.appendChild(el('span', 'sul-nn', cnt));
        }
        /* 名前は件数が変わっても作り直さずに書き換える（キーボードの焦点を飛ばさない）。タブが読み上げの名前を持つ時（社保の「n 人」など）はそれを使う */
        var nm = all[i].getAttribute('aria-label') || tabName(all[i]) + (cnt ? '（' + cnt + '件）' : '');
        if (b.getAttribute('aria-label') !== nm) b.setAttribute('aria-label', nm);
        if (all[i].getAttribute('aria-selected') === 'true') b.setAttribute('aria-current', 'page'); else if (b.hasAttribute('aria-current')) b.removeAttribute('aria-current');
      }
    }

    /* ── 2. 丸い月の並び ── */
    var box = null, shownY = 0, lastVal = '', lastNow = '';
    if (ym && bar) {
      box = el('div', 'sul-months no-print');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', '月分を選ぶ');
      bar.insertBefore(box, bar.firstChild);
      box.addEventListener('click', function (e) {
        try {
          var b = e.target && e.target.closest ? e.target.closest('button') : null;
          if (!b || b.disabled || !box.contains(b)) return;
          if (b.hasAttribute('data-sul-y')) { shownY += Number(b.getAttribute('data-sul-y')); paintMonths(true); return; }
          var v = b.getAttribute('data-sul-ym');
          if (!isYm(v) || v === ym.value || ym.disabled) return;
          ym.value = v;
          ym.dispatchEvent(new Event('change', { bubbles: true }));
          setTimeout(sync, 0);
        } catch (x) { note(x, 'months'); }
      });
    }
    function inRange(v) { return (!ym.min || !isYm(ym.min) || v >= ym.min) && (!ym.max || !isYm(ym.max) || v <= ym.max); }
    function paintMonths(keepFocusY) {
      if (!box) return;
      var cur = isYm(ym.value) ? ym.value : '';
      if (!shownY) shownY = cur ? Number(cur.slice(0, 4)) : new Date().getFullYear();
      var focusY = keepFocusY && document.activeElement && box.contains(document.activeElement) ? document.activeElement.getAttribute('data-sul-y') : null;
      while (box.firstChild) box.removeChild(box.firstChild);
      var prev = el('button', 'sul-yb', '←'), next = el('button', 'sul-yb', '→'), yr = el('span', 'sul-yr', String(shownY));
      prev.type = next.type = 'button';
      prev.setAttribute('data-sul-y', '-1'); next.setAttribute('data-sul-y', '1');
      prev.setAttribute('aria-label', (shownY - 1) + '年の月を出す'); next.setAttribute('aria-label', (shownY + 1) + '年の月を出す');
      prev.disabled = !!(ym.min && isYm(ym.min) && Number(ym.min.slice(0, 4)) >= shownY);
      next.disabled = !!(ym.max && isYm(ym.max) && Number(ym.max.slice(0, 4)) <= shownY);
      yr.appendChild(el('small', '', '年'));
      box.appendChild(prev); box.appendChild(yr);
      for (var m = 1; m <= 12; m++) {
        var v = shownY + '-' + pad(m), b = el('button', 'sul-m', String(m));
        b.type = 'button';
        b.setAttribute('data-sul-ym', v);
        b.setAttribute('aria-label', shownY + '年' + m + '月分');
        b.setAttribute('aria-pressed', v === cur ? 'true' : 'false');
        b.disabled = !inRange(v) || !!ym.disabled;
        b.appendChild(el('small', '', '月'));
        box.appendChild(b);
      }
      box.appendChild(next);
      if (focusY) { var f = box.querySelector('[data-sul-y="' + focusY + '"]'); if (f && !f.disabled) f.focus(); }
    }

    /* ── 欄の値・今のタブに合わせる（画面が欄の値を直に書き換えても追いつく） ── */
    function sync() {
      try {
        if (box && ym.value !== lastVal) { lastVal = ym.value; shownY = isYm(lastVal) ? Number(lastVal.slice(0, 4)) : shownY; paintMonths(false); }
        var sel = tabs && tabs.querySelector(':scope > button[aria-selected="true"]'), now = tabName(sel);
        if (now !== lastNow) { lastNow = now; sNow.textContent = now; liNow.hidden = !now; }
        paintNav();
        if (tabs) tabs.setAttribute('aria-orientation', wide.matches ? 'vertical' : 'horizontal');
      } catch (e) { note(e, 'sync'); }
    }
    sync();
    setInterval(function () { if (!document.hidden) sync(); }, 400);
    document.addEventListener('click', function () { setTimeout(sync, 0); }, true);

    /* ── 左に立てたメニューの上下の矢印 ── */
    if (tabs) tabs.addEventListener('keydown', function (e) {
      try {
        if (!wide.matches || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
        e.preventDefault();
        if (!isK) { (e.target || tabs).dispatchEvent(new KeyboardEvent('keydown', { key: e.key === 'ArrowDown' ? 'ArrowRight' : 'ArrowLeft', bubbles: true })); setTimeout(focusSel, 0); return; }
        var all = visTabs(), i = all.indexOf(document.activeElement);
        if (i < 0) i = all.indexOf(tabs.querySelector(':scope > button[aria-selected="true"]'));
        var to = all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length];
        if (to) { to.click(); setTimeout(function () { var s = tabs.querySelector(':scope > button[aria-selected="true"]'); if (s) s.focus(); }, 0); }
      } catch (x) { note(x, 'keys'); }
    });
    function focusSel() { var s = tabs.querySelector(':scope > button[aria-selected="true"]'); if (s) s.focus(); }
  }
  try {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { try { start(); } catch (e) { note(e, 'start'); } });
    else start();
  } catch (e) { note(e, 'start'); }
})();
