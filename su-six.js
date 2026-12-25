/*
 * su-six.js — メニューの上の「今日の数字」（要注意・受診・デイ・出勤・在庫・体重の6つ。2026-12-25・6つの中身と文と位置は仮置き）
 * ════════════════════════════════════════════════════════════════
 * ★出すのは、事務所の端末で、事務所・管理者としてログインしている時だけ。現場の端末・現場のアカウント・ログインしていない時は、枠ごと出さず何も読まない。
 * ★出すのは数だけ。氏名・番号は画面に出さず、端末にも残さない（答えはその場で数えて捨てる）。数え方は su-six-calc.js。
 *   控えを読む3つ: 要注意（cl_alerts_due・ケアログ）・在庫（sup_low_due・消耗品管理）・体重（wt_miss_due・体重管理）。どれも件数と日付だけで、書くのはその画面。
 *   共通 DB に聞く3つ: 受診（hv_visits の今日の件数だけ）・デイ（daycare_plan）・出勤（carelog_shift_duty）。どれも今ある口で、使えるかは共通 DB が決める。
 * ★メニューにその画面のボタンが無い時（管理者が隠した・その施設に無い）は、その数字も出さない。
 * ★メニューの表示は待たせない。読めない数字は「—」にし、押せば画面を開ける。遅れた答えは世代で捨てる。例外を外に出さない。印刷しない。
 *   使い方（index.html）: SUSix.start(#sixBand, main) / SUSix.role(役割)（役割が分かった・変わった時、並べ直した後）
 */
(function () {
  'use strict';
  if (window.SUSix) return;
  var TIMEOUT_MS = 15000, AGAIN_MS = 60000;
  var ITEMS = [
    { k: 'alerts', nm: '要注意の方', u: '名', href: '../care-log/#/alerts', tile: 'https://th-su.github.io/care-log/', ls: 'cl_alerts_due', none: '開くと数えます', hot: true },
    { k: 'visit', nm: '今日の受診', u: '件', href: 'hospital-visit.html', tile: 'hospital-visit.html' },
    { k: 'daycare', nm: 'デイの利用', u: '名', href: 'daycare-roster.html', tile: 'daycare-roster.html' },
    { k: 'duty', nm: '今日の出勤', u: '名', href: 'shift-app.html', tile: 'shift-app.html' },
    { k: 'stock', nm: '在庫が少ない品', u: '品', href: 'supplies.html', tile: 'supplies.html', ls: 'sup_low_due', none: '開くと数えます', hot: true },
    { k: 'weight', nm: '今月の体重がまだ', u: '名', href: 'weight-record.html', tile: 'weight-record.html', ls: 'wt_miss_due', none: '開くと数えます' }
  ];
  var band = null, main = null, role = null, gen = 0, lastAt = 0, vals = {};

  function field() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }
  function may() { return !field() && (role === 'office' || role === 'admin') && !!window.SUSixCalc; }
  function today() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }
  function hasTile(key) {
    var as = main ? main.querySelectorAll('a.tile') : [];
    for (var i = 0; i < as.length; i++) if ((as[i].getAttribute('data-key') || as[i].getAttribute('href')) === key) return true;
    return false;
  }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  function draw() {
    if (!band) return;
    var ul = band.querySelector('ul');
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    if (!may()) { band.hidden = true; return; }
    var day = today();
    ITEMS.forEach(function (it) {
      if (!hasTile(it.tile)) return;
      var v = null, wait = false;
      if (it.ls) { try { v = window.SUSixCalc[it.k](localStorage.getItem(it.ls), day); } catch (e) { v = null; } }
      else { v = vals[it.k] || null; wait = !(it.k in vals); }
      var li = el('li'), a = el('a', it.hot && v && v.n > 0 ? 'hot' : '');
      a.setAttribute('href', it.href);
      a.appendChild(el('span', 'sx-nm', it.nm));
      var n = el('span', 'sx-n', v ? String(v.n) : (wait ? '…' : '—'));
      if (v) n.appendChild(el('small', null, it.u));
      a.appendChild(n);
      a.appendChild(el('span', 'sx-sub', v ? v.sub : (wait ? '読んでいます' : (it.none || '読めませんでした'))));
      li.appendChild(a); ul.appendChild(li);
    });
    band.hidden = !ul.children.length;
  }

  /* ログインの部品はメニュー本体（SUMenu.startSync）が読み込む。ここから先に読み込みを始めると、本体の役割の確かめが待たされる
     （後に続く接続の毎朝の確かめも止まる）ので、入るのを待つだけにする。入らなければ数字は「—」 */
  function authReady() {
    return new Promise(function (ok) {
      var t0 = Date.now();
      (function poll() { if (window.SUAuth || Date.now() - t0 > TIMEOUT_MS) ok(); else setTimeout(poll, 100); })();
    });
  }

  function load() {
    var my = ++gen;
    lastAt = Date.now();
    if (!may() || typeof Promise === 'undefined') return;
    var M = window.SUMenu, day = today(), C = window.SUSixCalc;
    if (!M || typeof M.hasLogin !== 'function' || !M.hasLogin()) return;
    function set(k, v) { if (my !== gen || !may()) return; vals[k] = v; draw(); }
    function one(k, ask, read) {
      if (!hasTile(ITEMS.filter(function (x) { return x.k === k; })[0].tile)) return;
      var t = new Promise(function (ok) { setTimeout(function () { ok(null); }, TIMEOUT_MS); });
      Promise.race([Promise.resolve().then(ask), t]).then(function (r) { return r && !r.error ? read(r) : null; }).catch(function () { return null; }).then(function (v) { set(k, v || null); });
    }
    function none() { ['visit', 'daycare', 'duty'].forEach(function (k) { set(k, null); }); }
    authReady().then(function () {
      var A = window.SUAuth;
      if (my !== gen || !A) return none();
      return A.check().then(function (st) {
        if (my !== gen) return;
        if (!(st && st.status === (A.STATUS && A.STATUS.OK) && (st.role === 'office' || st.role === 'admin')) || !may()) return none();
        var db = A.client();
        one('visit', function () { return db.from('hv_visits').select('id', { count: 'exact', head: true }).eq('visit_date', day).is('cancelled_at', null); },
          function (r) { return typeof r.count === 'number' ? { n: r.count, sub: '受診連絡の予定' } : null; });
        one('daycare', function () { return db.rpc('daycare_plan', { p_date: day }); }, function (r) { return C.daycare(r.data); });
        one('duty', function () { return db.rpc('carelog_shift_duty', { p_months: [day.slice(0, 7)] }); }, function (r) { return C.duty(r.data, day); });
      });
    }).catch(none);
  }

  function setRole(r) {
    try {
      var was = role;
      role = r || null;
      if (role !== was) { gen++; vals = {}; }
      draw();
      if (role !== was) { if (document.readyState === 'complete') load(); else window.addEventListener('load', load, { once: true }); }
    } catch (e) { /* 出せなくてもメニューは動く */ }
  }
  function start(b, m) {
    try {
      band = b; main = m;
      var soon = function () { try { draw(); if (Date.now() - lastAt >= AGAIN_MS) load(); } catch (e) { /* 数え直せなくても前の数のまま */ } };
      window.addEventListener('pageshow', function (e) { if (e.persisted) soon(); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) soon(); });
      window.addEventListener('storage', function (e) {
        if (!e || e.key === null || e.key === 'su_device_role' || /^sb-[a-z0-9]+-auth-token$/.test(String(e.key))) { gen++; vals = {}; draw(); load(); }
        else if (/^(cl_alerts_due|sup_low_due|wt_miss_due)$/.test(e.key)) draw();
      });
    } catch (e) { /* 何もしない */ }
  }
  window.SUSix = { start: start, role: setRole };
})();
