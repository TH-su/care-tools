/*
 * login-invite.js — ログインの画面（login.html）の「新しい職員への招待の案内」を印刷する（2026-12-05 本人指示・代表者の決定「管理者のログイン後だけ」）
 * ════════════════════════════════════════════════════════════════
 * 1. login.js が「使える状態」を出す時に toggle(管理者か) を呼ぶ。管理者の時だけボタンの欄を出す（判定はデータベースの役割＝my_role の答え）
 * 2. ボタンを押すと、初めての時だけ部品（su-facility.js・su-print.js・su-qr.js と、紙の見た目 su-print.css・login-invite.css・どれも同じサイト）を読み込む
 *    ＝ふだんのログイン（現場の端末も）の読み込みは変えない（版は各画面と同じ値・試験 accounts_devices_mfa_test が照らし合わせる）
 * 3. 紙にこのサイトのログインの住所と、その QR を入れ、施設情報が読めるのを待ってから（SUPrint.facGate・最大3秒）刷る。読めなければ刷らずに知らせる
 * 4. 印刷の間だけ html に印 su-inv-print を付け、印刷の CSS（login-invite.css）が紙だけを出す。終わったら印を外す
 * 5. 紙の「最初の30分で覚える5つを見る」に、役割ごと（介護職・看護職・事務所・管理者）の QR を4つ入れる（2026-12-09 本人指示）。
 *    行き先はこのサイトの help.html?start=<役割>（役割の4つの値だけ・ほかの ? と # は付けない）。読むと使い方の頁のその役割の手順が開く（help-start.js）
 * 6. 「最初の30分を通す日の紙」（2026-12-15 本人指示・文は仮置き）: 選んだ役割1つの help.html?start=<役割> の QR と、ログインの画面・メニュー（index.html・? と # なし）の QR だけ。
 *    招待の QR（1回だけ・10分）は紙に載せない（画面か口で渡す決まり）。名前の欄は置かない。刷り方は招待の案内と同じ（facGate・印刷の間だけ印 su-day-print）
 * ★紙に入れるのは住所（このサイトの login.html・? と # は付けない。最初の30分の QR だけは help.html?start=<役割>）と手順だけ。氏名・メール・施設名は文に書かない（見出しの右上の施設名と印刷日は su-print.js）。
 * ★端末には何も残さない。表示はすべて textContent。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var PARTS = ['su-facility.js?v=2026-12-17', 'su-print.js?v=2026-11-13', 'su-qr.js?v=2026-11-08'];
  var STYLES = ['su-print.css?v=2026-11-13', 'login-invite.css?v=2026-12-15'];
  var loading = null;
  var printing = false;
  var clearTm = null;

  function note(text, kind) {
    var m = $('invite-msg');
    if (!m) return;
    m.className = 'msg ' + (text ? kind || 'ng' : '');
    m.textContent = text || '';
  }
  function loadOne(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { ok(); };
      s.onerror = function () { ng(new Error('load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function loadCss(href) {
    return new Promise(function (ok, ng) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = href;
      l.onload = function () { ok(); };
      l.onerror = function () { if (l.parentNode) l.parentNode.removeChild(l); ng(new Error('load ' + href)); };
      document.head.appendChild(l);
    });
  }
  var cssDone = false;
  function loadParts() {
    if (window.SUPrint && window.SUFacility && window.SUQr && cssDone) return Promise.resolve();
    if (!loading) {
      var css = cssDone ? Promise.resolve() : Promise.all(STYLES.map(loadCss)).then(function () { cssDone = true; });
      loading = Promise.all([css, PARTS.reduce(function (p, src) { return p.then(function () { return loadOne(src); }); }, Promise.resolve())])
        .catch(function (e) { loading = null; throw e; });
    }
    return loading;
  }
  /* ログインの住所（このサイトの login.html。? と # は付けない＝次の画面・戻り先・番号を紙に載せない） */
  function loginUrl() {
    var u = new URL('login.html', location.href);
    u.search = '';
    u.hash = '';
    return u.href;
  }
  /* 最初の30分で覚える5つの住所（このサイトの help.html?start=<役割>・決まった4つだけ） */
  var START_ROLES = ['care', 'nurse', 'office', 'admin'];
  function startUrl(role) {
    if (START_ROLES.indexOf(role) < 0) return '';
    var u = new URL('help.html', location.href);
    u.search = '?start=' + role;
    u.hash = '';
    return u.href;
  }
  /* メニューの住所（このサイトの index.html・? と # は付けない） */
  function menuUrl() {
    var u = new URL('index.html', location.href);
    u.search = '';
    u.hash = '';
    return u.href;
  }
  var ROLE_NAME = { care: '介護職', nurse: '看護職', office: '事務所', admin: '管理者' };
  function qrInto(id, url, px, label) {
    var box = $(id), svg = null;
    if (!box) return;
    try { svg = url ? window.SUQr.svg(url, { px: px, label: label }) : null; } catch (e) { svg = null; }
    if (svg) box.replaceChildren(svg); else box.replaceChildren();
  }
  function fillDay(role) {
    $('day-role-name').textContent = ROLE_NAME[role];
    qrInto('day-qr-login', loginUrl(), 160, 'ログインの画面の QR コード');
    qrInto('day-qr-start', startUrl(role), 200, '最初の30分で覚える5つ（' + ROLE_NAME[role] + '）の QR コード');
    qrInto('day-qr-menu', menuUrl(), 160, 'メニューの QR コード');
  }
  function fill() {
    var url = loginUrl();
    $('invite-url').textContent = url;
    var box = $('invite-qr');
    var svg = null;
    try { svg = window.SUQr.svg(url, { px: 160, label: 'ログインの画面の QR コード' }); } catch (e) { svg = null; }
    if (svg) box.replaceChildren(svg); else box.replaceChildren();
    var st = document.querySelectorAll('[data-inv-start]');
    for (var i = 0; i < st.length; i++) {
      var role = st[i].getAttribute('data-inv-start'), su = startUrl(role), s2 = null;
      try { s2 = su ? window.SUQr.svg(su, { px: 110, label: '最初の30分で覚える5つ（' + (st[i].nextElementSibling ? st[i].nextElementSibling.textContent : '') + '）の QR コード' }) : null; } catch (e) { s2 = null; }
      if (s2) st[i].replaceChildren(s2); else st[i].replaceChildren();
    }
  }
  function done() {
    if (clearTm) { clearTimeout(clearTm); clearTm = null; }
    document.documentElement.classList.remove('su-inv-print');
    document.documentElement.classList.remove('su-day-print');
    var sh = $('invite-sheet');
    if (sh) sh.hidden = true;
    var dy = $('day-sheet');
    if (dy) dy.hidden = true;
    printing = false;
  }
  function go(kind, role) {
    var id = kind === 'day' ? 'day-sheet' : 'invite-sheet';
    if (kind === 'day') fillDay(role); else fill();
    $(id).hidden = false;
    document.documentElement.classList.add(kind === 'day' ? 'su-day-print' : 'su-inv-print');
    try { if (window.SUPrint && window.SUPrint.fillHeads) window.SUPrint.fillHeads($(id)); } catch (e) { /* 見出しは beforeprint でも入る */ }
    clearTm = setTimeout(done, 60000);   // afterprint が来ない端末（iOS など）の保険
    window.print();
  }
  async function print(ev, kind) {
    if (printing) return;
    var role = null;
    if (kind === 'day') {
      role = ($('day-role') || {}).value;
      if (START_ROLES.indexOf(role) < 0 || !$('day-sheet')) return;
    }
    printing = true;
    note('');
    var btn = $(kind === 'day' ? 'b-day' : 'b-invite');
    btn.disabled = true;
    try {
      await loadParts();
    } catch (e) {
      btn.disabled = false;
      printing = false;
      note('印刷の部品を読み込めませんでした。電波・Wi-Fi を確かめてから、もう一度押してください。');
      return;
    }
    btn.disabled = false;
    var ran = false;
    await window.SUPrint.facGate(function () { ran = true; go(kind, role); }, function (msg) { note(msg || '施設情報が読めません。'); });
    if (!ran) printing = false;
  }
  function toggle(on) {
    var box = $('ok-invite');
    if (box) box.hidden = !on;
    if (!on) note('');
  }

  window.addEventListener('afterprint', function () { if (printing) done(); });
  var b = $('b-invite');
  if (b) b.addEventListener('click', function (ev) { print(ev, 'invite'); });
  var bd = $('b-day');
  if (bd) bd.addEventListener('click', function (ev) { print(ev, 'day'); });

  window.SULoginInvite = { toggle: toggle, _loginUrl: loginUrl, _startUrl: startUrl, _menuUrl: menuUrl };
})();
