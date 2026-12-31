/*
 * su-unsent-beat.js — 端末に24時間以上残った送信待ちを、件数といちばん古い日だけで事務所へ知らせる共通部品（2027-01-01 代表者の決定・care-backend 統合 0296）
 * ════════════════════════════════════════════════════════════════
 * なぜ: 送信待ちが残っている事は、その端末の画面でしか分からず、事務所が気づけなかった
 *   （「その端末の分だけ・通信しない」（2026-11-14）を改めた。未送信の一覧の画面 unsent.html は今までどおり通信しない）。
 * 送る物（受け口 device-seen・4つだけ）: 端末の印（su_device_key・意味のない乱数）・どのアプリの分か（ct＝介護ツール・cl＝ケアログ・hb＝排泄ケア記録）・
 *   件数・いちばん古い日（日付だけ）。氏名・居室・記録の種類・中身・時刻・アカウントは送らない。
 * 送る時: 24時間以上残った送信待ちがある時（1日1回と、件数か日付が変わった時）と、前に知らせた分が無くなった時の1回だけ。
 *   何も残っていない端末は何も送らない。su-backend.json の supabase.device_seen が切の時も送らない。
 * 数え方: care-tools の画面では unsent-calc.js の stale。隣のフォルダのアプリは window.SUUnsentSource = { app, list() } を置き、
 *   list() が { ats: [1件ずつのミリ秒], bad: 読めない控えがある } を返す（置いていないアプリでは何もしない）。
 *   時刻の控えが無い種類は数えない。読めない控えがある時は「無くなった」と言わない。
 * 読み込み: su-appnav.js が読む（丸のある画面だけ・メニューとログインでは動かない）。端末に残すのは、知らせた日・件数・古い日（答えが届く前は日の代わりに ?）と、断られた時刻だけ。
 * ★読み込むだけで効く・読めなくても画面は動く・例外を外に出さない・画面に何も出さない。送信待ちの控えには触らない（読むだけ）。
 *   試験は check/unit/su_unsent_beat_test.js
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.SUUnsentBeat) return;

  var ENDPOINT = 'https://jhbernqawjrzqwrmqrih.supabase.co/functions/v1/device-seen';
  var PUBLISHABLE = 'sb_publishable_D8mWQenb7E8q7q6On45HaQ_GKxAE_zI';   // su-auth.js と同じ公開用の鍵（これだけでは何も読めない）
  var CALC = 'unsent-calc.js?v=2027-01-01';
  var DAY = 24 * 3600000, FIRST_MS = 6000, EVERY_MS = 3600000, SOON_MS = 60000, REFUSED_MS = 6 * 3600000;
  var TOLD_MS = 5 * 60000;      // 知らせた後は、送り終えたかを5分ごとに数え直す（送り終えた端末を「残っている」のままにしない）
  var ONLINE_MS = 60000;        // 電波が戻った後は、各アプリが送り直すのを待ってから数える
  var APPS = { ct: 1, cl: 1, hb: 1 };
  var base = '', busy = false, lastAt = 0, told = false;

  function jst(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 10); }
  /* 1件ずつの時刻から、24時間以上残った件数といちばん古い日（日本時間）を出す */
  function count(ats, now) {
    var n = 0, old = null;
    (Array.isArray(ats) ? ats : []).forEach(function (t) {
      if (typeof t !== 'number' || !isFinite(t) || t < Date.UTC(2020, 0, 1) || t > now - DAY) return;
      n++; if (old === null || t < old) old = t;
    });
    return { n: Math.min(n, 9999), od: n ? jst(old) : null };
  }
  /* 送るか。sent は前に知らせた控え（'日付|件数|古い日'・無ければ ''）。返す値は送る中身か null */
  function plan(c, bad, sent, today) {
    if (c.n > 0) return sent === today + '|' + c.n + '|' + c.od ? null : { n: c.n, od: c.od };
    return sent && !bad ? { n: 0, od: null } : null;
  }

  function get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function put(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* 残せなくても画面は動く */ } return get(k) === v; }
  /* 端末の印（su-login-band.js・su-device-role.js と同じ鍵・同じ作り方）。作れない・残せない端末は ''（送らない） */
  function deviceKey() {
    try {
      var k = localStorage.getItem('su_device_key');
      if (k && /^[0-9a-f]{32}$/.test(k)) return k;
      if (!window.crypto || !crypto.getRandomValues) return '';
      var a = new Uint8Array(16); crypto.getRandomValues(a);
      k = Array.prototype.map.call(a, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
      localStorage.setItem('su_device_key', k);
      return localStorage.getItem('su_device_key') === k ? k : '';
    } catch (e) { return ''; }
  }

  function loadCalc() {
    if (window.SUUnsent && window.SUUnsent.stale) return Promise.resolve(true);
    return new Promise(function (ok) {
      var s = document.createElement('script');
      s.src = CALC; s.async = true;
      s.onload = function () { ok(!!(window.SUUnsent && window.SUUnsent.stale)); };
      s.onerror = function () { if (s.parentNode) s.parentNode.removeChild(s); ok(false); };
      document.head.appendChild(s);
    });
  }
  /* 数える元: { app, ats, bad } か null */
  function source() {
    var S = window.SUUnsentSource;
    if (S && APPS[S.app] && typeof S.list === 'function') {
      return Promise.resolve().then(function () { var r = S.list(); return r ? { app: S.app, ats: r.ats, bad: !!r.bad } : null; });
    }
    if (base) return Promise.resolve(null);   // 隣のフォルダで、数え方を置いていないアプリ
    return loadCalc().then(function (ok) {
      if (!ok) return null;
      var ss = null; try { ss = window.sessionStorage; } catch (e) { ss = null; }
      var r = window.SUUnsent.stale({ local: window.localStorage, session: ss });
      return { app: 'ct', ats: r.ats, bad: r.bad };
    });
  }
  function switchOn() {
    return fetch(base + 'su-backend.json', { cache: 'no-cache' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return !!(j && j.supabase && j.supabase.device_seen === true); });
  }

  /* 数えて、要る時だけ送る。返す値は何をしたか（試験で見る） */
  function run() {
    if (busy) return Promise.resolve('busy');
    busy = true; lastAt = Date.now();
    return source().then(function (s) {
      if (!s) return 'nosource';
      var now = Date.now(), today = jst(now), SENT = 'su_unsent_sent_' + s.app, REF = 'su_unsent_refused_' + s.app;
      var c = count(s.ats, now), p = plan(c, s.bad, get(SENT), today);
      told = !!get(SENT);
      if (!p) return 'none';
      var ref = Number(get(REF)) || 0;
      if (ref > now - REFUSED_MS && ref <= now) return 'wait';   // 受け口が断った後の6時間は送らない
      return switchOn().then(function (on) {
        if (!on) return 'off';
        var k = deviceKey();
        if (!k) return 'nokey';
        /* 送る前に「知らせたかもしれない」と控える（答えが届く前に画面を閉じても、無くなった時の0件を送れるように）。控えられない端末は送らない */
        if (p.n && !put(SENT, '?|' + p.n + '|' + p.od)) return 'nostore';
        told = true;
        return fetch(ENDPOINT, {
          method: 'POST', credentials: 'omit', cache: 'no-store',
          headers: { 'Content-Type': 'application/json', apikey: PUBLISHABLE },
          body: JSON.stringify({ k: k, app: s.app, un: p.n, od: p.od })
        }).then(function (res) {
          if (!res || !res.ok) { put(REF, String(now)); return 'refused'; }
          put(REF, ''); put(SENT, p.n ? today + '|' + p.n + '|' + p.od : ''); told = !!p.n;
          return 'sent';
        });
      });
    }).catch(function () { return 'error'; }).then(function (r) { busy = false; return r; });   // 届かない時は次の回に送る
  }

  function start(b) {
    try {
      base = b || '';
      if (/\/(unsent|perf-report)\.html$/.test(location.pathname)) return;   // 未送信の一覧は通信しない（2026-11-14 の決定のまま）。動作の速さの記録は CSP が外への通信を止めている
      setTimeout(run, FIRST_MS);                                // 画面の読み込みを待たせない
      setInterval(run, EVERY_MS);                               // 開いたままの端末
      setInterval(function () { if (told) run(); }, TOLD_MS);
      var soon = function () { if (!document.hidden && Date.now() - lastAt >= SOON_MS) run(); };
      document.addEventListener('visibilitychange', soon);
      window.addEventListener('online', function () { setTimeout(run, ONLINE_MS); });
    } catch (e) { /* 知らせられなくても画面は動く */ }
  }
  window.SUUnsentBeat = { start: start, run: run, count: count, plan: plan };
})();
