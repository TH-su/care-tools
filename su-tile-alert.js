/*
 * su-tile-alert.js — メニューのボタンの中の注意の札を、赤い星の印と小窓にまとめる（2026-12-25 本人指示）
 * ════════════════════════════════════════════════════════════════
 * ボタンに札（期限の件数・法定の期限切れ・連絡の順番・証の期限・写しの古さ・本番の健康など）が1つでも付くと、
 *   ・札の文はボタンの中に見せず（ボタンの大きさは札が無い時と同じ）、右上の角に赤い星を1つ出す
 *   ・ボタンにカーソルを合わせる（キーボードで選ぶ・指で使う端末では星を押す）と、小窓に札の文を全部出す
 * ★札そのものはボタンの中に残す（各部品の付け直し・今日やることの帯・読み上げ・印刷は今までどおり）。隠すのは画面の見た目だけで、
 *   この部品が印（data-alert）を付けたボタンだけ。読み込めない・動かない時は、今までどおり札の文がボタンの中に出る（注意が消えない）。
 * ★札の種類は決め打ちしない（ボタンの直下の、絵・名前・説明・星でない物を札とみなす）。札の部品を足しても、ここは直さなくてよい。
 * ★札だけの行き先（data-due-go・data-legal-go）がある札は、小窓の中で押せる。押した時は元の札を押したのと同じ道を通す（回数の数え方も同じ）。
 * 通信しない・端末に何も残さない・文は textContent だけ・例外を外に出さない。
 *   使い方（index.html）: SUTileAlert.start(main)
 */
(function () {
  'use strict';
  if (window.SUTileAlert) return;

  var SHOW_MS = 120, HIDE_MS = 250, GAP = 6, EDGE = 8;
  var GO = /^[a-z0-9-]+\.html(\?[a-z0-9=&-]+)?$/;   /* index.html の札の行き先と同じ形の検査 */
  var NS = 'http://www.w3.org/2000/svg';
  var root = null, pop = null, cur = null, timer = 0, lastPointer = 'mouse', byMouse = false;

  function badges(tile) {
    return Array.prototype.filter.call(tile.children, function (c) {
      return !/(^|\s)(ic|nm|note|ta-star)(\s|$)/.test(c.getAttribute('class') || '') && c.textContent.trim() !== '';
    });
  }
  function star() {
    var s = document.createElement('span'), v = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.className = 'ta-star'; s.setAttribute('aria-hidden', 'true');
    v.setAttribute('viewBox', '0 0 24 24');
    p.setAttribute('d', 'M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.9l-6.4 3.5L7 14.3l-5.3-5 7.2-.9z');
    v.appendChild(p); s.appendChild(v);
    return s;
  }
  function has(tile) { return tile.hasAttribute('data-alert'); }

  /* 札の有る無しに星を合わせる。もう合っていれば何もしない（見張りが自分の変更で回り続けないため） */
  function sync() {
    try {
      var tiles = root.querySelectorAll('a.tile');
      for (var i = 0; i < tiles.length; i++) {
        var t = tiles[i], on = badges(t).length > 0, s = t.querySelector('.ta-star');
        if (on && !s) t.appendChild(star());
        if (!on && s) t.removeChild(s);
        if (on !== has(t)) { if (on) t.setAttribute('data-alert', ''); else t.removeAttribute('data-alert'); }
      }
      if (cur) { if (!root.contains(cur) || !has(cur)) hide(); else if (pop.getAttribute('data-sig') !== sig(cur)) show(cur); }
    } catch (e) { /* 星を付けられなくても、札の文がボタンの中に出る */ }
  }
  function sig(tile) { return badges(tile).map(function (b) { return b.className + ':' + b.textContent; }).join('\n'); }

  function goOf(tile, b) {
    if (!b.classList.contains('due')) return '';
    var go = (b.classList.contains('legal') && tile.getAttribute('data-legal-go')) || tile.getAttribute('data-due-go') || '';
    return GO.test(go) ? go : '';
  }
  function item(tile, b) {
    var go = goOf(tile, b), li = document.createElement('li'), x = document.createElement(go ? 'a' : 'span');
    x.className = 'ta-i' + (b.classList.contains('legal') || b.classList.contains('hlbad') ? ' ta-red' : '');
    x.textContent = b.textContent;
    if (go) {
      x.setAttribute('href', go);
      x.addEventListener('click', function (e) {
        if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !b.isConnected) return;   /* 新しいタブで開く時などはリンクのまま */
        e.preventDefault();
        b.click();
      });
    }
    li.appendChild(x);
    return li;
  }
  function make() {
    pop = document.createElement('div');
    pop.id = 'tileAlertPop'; pop.className = 'ta-pop'; pop.hidden = true;
    pop.setAttribute('role', 'group');
    pop.tabIndex = -1;   /* 小窓の文字に触れた時に、ボタンから外れたとみなして閉じないため */
    pop.addEventListener('pointerenter', function () { clearTimeout(timer); });
    pop.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') later(null); });
    document.body.appendChild(pop);
  }
  /* ボタンのすぐ下。下に入らなければ上。左右は画面からはみ出さない。画面を送った時は付いて動き、ボタンが画面の外の間は見せない */
  function place() {
    var r = cur.getBoundingClientRect(), w = pop.offsetWidth, ph = pop.offsetHeight;
    var vw = document.documentElement.clientWidth, vh = window.innerHeight;
    var top = r.bottom + GAP;
    if (top + ph > vh - EDGE && r.top - GAP - ph >= EDGE) top = r.top - GAP - ph;
    pop.style.top = Math.max(EDGE, Math.min(top, vh - EDGE - ph)) + 'px';
    pop.style.left = Math.max(EDGE, Math.min(r.left, vw - EDGE - w)) + 'px';
    pop.style.visibility = r.bottom <= 0 || r.top >= vh ? 'hidden' : '';
  }
  function show(tile) {
    try {
      clearTimeout(timer);
      if (!root.contains(tile) || !has(tile)) return hide();
      if (!pop) make();
      while (pop.firstChild) pop.removeChild(pop.firstChild);
      var nm = tile.querySelector('.nm'), h = document.createElement('p'), ul = document.createElement('ul');
      h.className = 'ta-h'; h.textContent = nm ? nm.textContent : '';
      pop.setAttribute('aria-label', h.textContent + 'の注意');
      badges(tile).forEach(function (b) { ul.appendChild(item(tile, b)); });
      pop.appendChild(h); pop.appendChild(ul);
      pop.setAttribute('data-sig', sig(tile));
      cur = tile; pop.hidden = false;
      /* 押す所の無い小窓は、カーソルを素通しにする（下のボタンをそのまま押せるように） */
      pop.classList.toggle('ta-thru', byMouse && !pop.querySelector('a'));
      place();
    } catch (e) { hide(); }
  }
  function hide() { clearTimeout(timer); cur = null; if (pop) pop.hidden = true; }
  function later(tile) {
    clearTimeout(timer);
    timer = setTimeout(function () { if (tile) show(tile); else hide(); }, tile ? SHOW_MS : HIDE_MS);
  }
  function tileOf(e) { var t = e.target && e.target.closest ? e.target.closest('a.tile') : null; return t && root.contains(t) ? t : null; }

  function start(r) {
    try {
      if (root || !r || typeof MutationObserver === 'undefined' || typeof PointerEvent === 'undefined') return;
      root = r;
      sync();
      new MutationObserver(sync).observe(root, { childList: true, subtree: true });

      document.addEventListener('pointerdown', function (e) {
        lastPointer = e.pointerType || 'mouse';
        if (cur && !pop.contains(e.target) && !cur.contains(e.target)) hide();
      }, true);
      root.addEventListener('pointerover', function (e) {
        if (e.pointerType !== 'mouse') return;
        var t = tileOf(e);
        if (!t) return;
        byMouse = true;
        if (t === cur) clearTimeout(timer); else later(has(t) ? t : null);
      });
      root.addEventListener('pointerout', function (e) {
        if (e.pointerType !== 'mouse') return;
        var t = tileOf(e);
        if (t && !t.contains(e.relatedTarget)) later(null);
      });
      root.addEventListener('focusin', function (e) {
        var t = tileOf(e);
        if (t && has(t) && t.matches(':focus-visible')) { byMouse = false; show(t); }
      });
      root.addEventListener('focusout', function (e) { if (cur && !(pop && pop.contains(e.relatedTarget))) later(null); });
      /* 指で使う端末: 星を押すと小窓（もう一度押すと閉じる）。ボタンのほかの所は今までどおり画面を開く。
         画面を開かないので、押した回数（よく使う）にも数えない */
      root.addEventListener('click', function (e) {
        var s = lastPointer !== 'mouse' && e.target && e.target.closest ? e.target.closest('.ta-star') : null;
        if (!s) return;
        e.preventDefault(); e.stopPropagation();
        var t = s.parentNode;
        byMouse = false;
        if (cur === t) hide(); else show(t);
      }, true);
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && cur) hide(); });
      window.addEventListener('scroll', function () { if (cur) place(); }, { passive: true });
      window.addEventListener('resize', function () { if (cur) hide(); });
      window.addEventListener('pagehide', hide);
    } catch (e) { /* 動かなくても、札の文がボタンの中に出る */ }
  }

  window.SUTileAlert = { start: start };
})();
