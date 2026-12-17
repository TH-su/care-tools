/*
 * su-weight-live.js — 体重管理の保存先の切り替え（統合 0032・2026-10-28 代表者の依頼「体重を作って」）
 * ════════════════════════════════════════════════════════════════
 * 体重管理（weight-record.html）の通信の入口（apiGet・apiPost）だけから呼ぶ。画面の表示・入力・印刷には触れない。
 *
 * 決めごと:
 *   ・スイッチは su-backend.json の supabase.weight。無い・true 以外・一度も読めていない＝切＝今までどおり Google（何も変わらない）。
 *   ・スイッチが入でも、データベースの印（weight_mode）が「写しの期間（shadow）」の間は、データベースが 'shadow' と答えるので
 *     今までどおり Google で読み書きする（写しも今までどおり）。管理者が写しの見比べで「切り替える」と、その次の通信から Supabase。
 *     どちらへ書くかは、書く度にデータベースが答える（印を読む・書くを同じ関数の中で行う）＝端末ごとに食い違わない。
 *   ・切り替えた後は Supabase で読み書きし、Google と同じ形の応答を返す（{ok, ver:2, residents, records, thresholds}・{ok, ver:2}）。
 *     ★Supabase に断られた時（ログインしていない・権限が無い・消しすぎ・形の違い）は Google へ流さない。
 *       失敗として返す（画面は未送信に残して後で送り直す＝「保存しました」と出さない）。
 *     ★Supabase に保存できたら、同じ書き込みを Google へも写し返す（戻せるように）。写し返しは端末の送信待ち
 *       （wtmgr_mirror_q）に積んで1件ずつ送り、Google が受け取った時だけ外す。スイッチを切った後・写しの期間に戻った後は、
 *       Google へ直接送る前に、残っている写し返しを先に送る（順番を入れ替えない）。送れない時は Google へ直接送らず失敗にする
 *       （画面の未送信に残る）。写し返しを送るのは1つのタブだけ（navigator.locks）。送信待ちが MIRROR_MAX 件に達したら、
 *       Supabase へ書く前に断る（あふれた分を捨てない）。
 *   ・ログインの控えが無い端末でスイッチが入っている時は、読み書きとも「ログインしてください」の失敗にする
 *     （切り替え済みかどうかを確かめられないため、Google へは流さない）。
 *   ・読み込み・書き込みとも、データベースに関数が無い（0032 を流す前）時は、写しの期間と同じく Google。
 *   ・統合 0075（2026-11-07）: Google への写し返しを GAS が1時間ごとに新しい保存先から引く形にした。データベースの印（weight_mirror_state）が
 *     'server'（GAS が全件を写し返し終えた後）の時だけ、端末は写し返しを積まず、残っている写し返しも送らずに外す
 *     （GAS が同じ行の今の中身を写し返すので、古い書き込みを後から送ると Google を古い中身に戻すため）。
 *     印が読めない・関数が無い（0075 の前・戻した後）・'device' の時は、今までどおり端末が写し返す。印は最長1分だけ覚える。
 *   ・2026-11-08（代表者の決定「端末ごとの設定を極限までなくす」）: Google の接続先・合言葉の無い端末でも、ログインしていれば使えるか（liveReady）。
 *     スイッチが入・ログインの控えがある・ログインを確かめられた・GAS が写し返している（weight_mirror_state が 'server'）・
 *     データベースが切り替えた後と答えた（weight_get_all が ok）、の5つがそろう時だけ使える。分からない・時間切れ（8秒）は使えない。
 *     ★写し返しを GAS がしている時だけにする（接続先の無い端末は Google へ写し返せないため。端末が写し返す間は今までどおり接続先を求める）。
 *     接続先の無い端末（noGas）が書く時は、書く前にもう一度その印を見て、'server' でなければデータベースへも書かずに断る
 *     （記録は画面の未送信に残る）。確かめに使った全件の読み込みは、直後の1回の読み込みにだけ使い回す（15秒まで）。端末には何も書かない。
 *   ・統合 0228（2026-12-17 本人指示）: 記録の取消（delRecord）に理由（reason）を添えて送る（データベースが取消の印＝だれが・いつ・理由を残す）。
 *     人が取り消した記録を保存するとデータベースは 'canceled' で断る（生き返らせない）。その時は code:'canceled' を付けて返し、
 *     画面は送り直さない（送り直しても同じため）。断りは本番の健康の失敗に数えない（決まった動き）。
 *     取り消した記録の一覧・戻す・完全に消す（canceledList・restore・purge）は管理者（2段階認証）だけ。だれが使えるかはデータベースが決める。
 *     写しの期間・スイッチが切・ログインしていない時は使えない（Google へは流さない）。返すのは職員向けの文だけ（例外は外へ出さない）。
 *     完全に消すのは、取消が Google へ写った後だけ（データベースが notmirrored で断る）。
 *     全件の読み込みは、取り消した記録と完全に消した記録の番号の一覧（canceled）も返す。画面はその番号の記録を手元から外す。
 * 読み込めなくても体重管理は今までどおり動く（画面は window.SUWeightLive が無ければ Google）。例外は外へ出さない
 * （ネットの失敗だけは、今までの Google の通信と同じく画面の失敗の扱いへ渡す）。
 */
(function () {
  'use strict';
  if (window.SUWeightLive) return;
  var FLAGS_URL = 'su-backend.json', FLAGS_LS = 'su_backend_flags', SWITCH = 'weight';
  var MIRROR_LS = 'wtmgr_mirror_q', MIRROR_MAX = 2000, MIRROR_RETRY_MS = 60000;
  var RPC_TIMEOUT_MS = 15000;
  var MIRROR_BY_TTL_MS = 60000, MIRROR_BY_TIMEOUT_MS = 5000;
  var READY_MS = 8000, PROBE_REUSE_MS = 15000;
  var SESSION_RE = /^sb-[a-z0-9]+-auth-token$/;
  var NO_FUNC = { PGRST202: 1, '42883': 1 };
  var MSG = {
    login: 'ログインしていないため、体重をサーバーへ送れません（記録はこの端末に残っています）。ログインの画面でログインしてから、体重管理を開き直してください',
    denied: 'このアカウントでは体重を保存できません（記録はこの端末に残っています）。事務所に連絡してください',
    toomany: '短い間に消す操作が多すぎるため、いったん止めました（記録はこの端末に残っています）。しばらくしてから自動で送り直します',
    badrow: 'この記録の形が正しくないため、サーバーに保存できませんでした（記録はこの端末に残っています）。事務所に連絡してください',
    toolarge: 'この記録が大きすぎるため、サーバーに保存できませんでした（記録はこの端末に残っています）。事務所に連絡してください',
    timeout: 'サーバーの応答が時間内にありませんでした（記録はこの端末に残っています）。通信を確かめてください',
    server: 'サーバーで保存できませんでした（記録はこの端末に残っています）。しばらくしてから自動で送り直します',
    mirror: 'Google へまだ送れていない記録があります（記録はこの端末に残っています）。順番が入れ替わらないよう、それを送れてから続きを送ります',
    full: 'Google へまだ送れていない記録が多すぎるため、いったん止めました（記録はこの端末に残っています）。通信を確かめてください',
    nogas: 'この端末には Google の接続先が入っていないため、今は体重をサーバーへ送れません（記録はこの端末に残っています）。事務所に連絡してください',
    canceled: 'この記録は取り消されているため、保存できませんでした。戻す時は管理者に頼んでください',
    adminOnly: '管理者（2段階認証）でログインしている時だけ使えます',
    notLive: '体重がまだ新しい保存先に切り替わっていないため、使えません',
    notReady: 'サーバーの準備がまだのため、使えません。事務所に連絡してください',
    notcanceled: 'この記録は取り消されていないため、消しませんでした',
    notmirrored: '取り消したことがまだ Google の控えに写っていないため、消しませんでした。しばらく後にもう一度押してください（何度押しても消せない時は、Google への写し返しが止まっていないかを確かめてください）',
    notfound: 'この記録が見つかりませんでした。一覧を開き直してください',
    noLogin: 'ログインしていないため使えません。メニューの『ログイン』からログインしてください'
  };
  var LOGIN_CODES = { PGRST301: 1, PGRST302: 1, '401': 1 };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsJson(k) { try { return JSON.parse(lsGet(k) || 'null'); } catch (e) { return null; } }
  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function note(where, e) { try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('保存・同期の失敗', e, 'weight-live:' + where); } catch (e2) { /* 記録できなくても動きは変えない */ } }

  // ── スイッチ（su-kv.js と同じ読み方: 1分以内なら読み直さない・3秒で見切って最後に読めた値・?t= は外さない）──
  var flags = lsJson(FLAGS_LS), flagsTriedAt = 0, flagsPromise = null;
  function fetchFlags() {
    if (flagsPromise) return flagsPromise;
    flagsTriedAt = Date.now();
    flagsPromise = fetch(FLAGS_URL + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j && isObj(j.supabase)) {
          flags = { supabase: j.supabase };
          try { localStorage.setItem(FLAGS_LS, JSON.stringify(flags)); } catch (e) { /* 控えを残せなくても次に読む */ }
        }
      })
      .catch(function () { /* 読めない時は最後に読めた値のまま */ })
      .then(function () { flagsPromise = null; });
    return flagsPromise;
  }
  function ensureFlags() {
    if (flagsTriedAt && Date.now() - flagsTriedAt < 60000 && !flagsPromise) return Promise.resolve();
    return Promise.race([fetchFlags(), new Promise(function (ok) { setTimeout(ok, 3000); })]);
  }
  function switchOn() { return !!(flags && isObj(flags.supabase) && flags.supabase[SWITCH] === true); }

  // ── ログイン（su-kv.js の ensureAuth と同じ: すでに札がある部品は入れ直さず、読み終わるのを待つ）──
  function hasSession() {
    try { for (var i = 0; i < localStorage.length; i++) if (SESSION_RE.test(localStorage.key(i) || '')) return true; } catch (e) { /* 読めない＝無い */ }
    return false;
  }
  function loadScript(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = function () { ok(); };
      s.onerror = function () { ng(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  function hasTag(name) {
    var ss = document.getElementsByTagName('script');
    for (var i = 0; i < ss.length; i++) if (String(ss[i].getAttribute('src') || '').split('?')[0].split('/').pop() === name) return true;
    return false;
  }
  function waitFor(test, ms) {
    return new Promise(function (ok, ng) {
      var t0 = Date.now();
      (function poll() { if (test()) ok(); else if (Date.now() - t0 > ms) ng(new Error('load')); else setTimeout(poll, 100); })();
    });
  }
  function ensureAuth() {
    if (window.SUAuth) return Promise.resolve();
    if (hasTag('su-auth.js')) return waitFor(function () { return !!window.SUAuth; }, 8000);
    var p = window.supabase ? Promise.resolve()
      : (hasTag('supabase-js-2.112.4.js') ? waitFor(function () { return !!window.supabase; }, 8000) : loadScript('supabase-js-2.112.4.js'));
    return p.then(function () {
      if (window.SUAuth) return null;
      if (hasTag('su-auth.js')) return waitFor(function () { return !!window.SUAuth; }, 8000);
      return loadScript('su-auth.js?v=2026-11-21');
    });
  }
  /* データベースの関数を呼ぶ。{data} か {error:{code,message}}。時間切れ・ネットの失敗は例外（画面の失敗の扱いへ） */
  function rpc(name, args, ms) {
    var call = ensureAuth().then(function () { return window.SUAuth.client().rpc(name, args); });
    var limit = new Promise(function (ok, ng) { setTimeout(function () { ng(new Error(MSG.timeout)); }, ms || RPC_TIMEOUT_MS); });
    return Promise.race([call, limit]);
  }
  /* 本番の健康（統合 0088）: 新しい保存先への体重の保存（post）の失敗だけを、理由で数える（su-health.js が無ければ何もしない）。
     写しの期間（shadow）・送信待ちが一杯・接続先の無い端末の断りは決まった動きなので数えない */
  function health(info) { try { if (window.SUHealth) window.SUHealth.fail('weight', info); } catch (e) { /* 数えられなくても止めない */ } }
  function healthOfDb(r) {
    var code = errCode(r), m = String((r && r.error && r.error.message) || '');
    health(LOGIN_CODES[code] || /jwt/i.test(m) ? { code: 'login' } : code ? { pg: code } : {});
  }
  function errCode(r) { return String((r && r.error && (r.error.code || r.error.message)) || ''); }
  /* データベースの断りを職員向けの文にする（権限・ログインの切れ・それ以外） */
  function errMsg(r) {
    var code = errCode(r), m = String((r && r.error && r.error.message) || '');
    if (code === '42501') return MSG.denied;
    if (LOGIN_CODES[code] || /jwt/i.test(m)) return MSG.login;
    return MSG.server;
  }

  // ── Google へ写し返す送信待ち（端末に積み、1件ずつ・受け取った時だけ外す）──
  function mirrorLoad() { var q = lsJson(MIRROR_LS); return Array.isArray(q) ? q : []; }
  function mirrorSave(q) {
    try { if (q.length) localStorage.setItem(MIRROR_LS, JSON.stringify(q)); else localStorage.removeItem(MIRROR_LS); }
    catch (e) { note('写し返しの控え', e); }
  }
  function mirrorPush(action, data) {
    var q = mirrorLoad();
    q.push({ action: action, data: data, at: Date.now() });
    mirrorSave(q);
  }
  function mirrorDrop() { if (mirrorLoad().length) mirrorSave([]); }
  /* 統合 0075: Google へ写し返すのは誰か（'server'＝GAS・'device'＝この端末）。データベースの印を最長1分覚える。
   * 読めない・関数が無い・時間切れ・形の違う答えは 'device'（今までどおり端末が写し返す）。例外は外へ出さない */
  var mirrorBy_ = '', mirrorByAt = 0, mirrorByP = null;
  function mirrorBy() {
    if (mirrorBy_ && Date.now() - mirrorByAt < MIRROR_BY_TTL_MS) return Promise.resolve(mirrorBy_);
    if (mirrorByP) return mirrorByP;
    mirrorByP = rpc('weight_mirror_state', {}, MIRROR_BY_TIMEOUT_MS).then(function (r) {
      return (r && !r.error && r.data && r.data.ok === true && r.data.by === 'server') ? 'server' : 'device';
    }, function () { return 'device'; }).then(function (by) {
      mirrorBy_ = by; mirrorByAt = Date.now(); mirrorByP = null; return by;
    });
    return mirrorByP;
  }
  var gasPost = null, draining = null, retryTimer = 0;
  /* 残っている写し返しを先頭から送る。失敗したらそこで止める（順番を入れ替えない）。同時に2本は走らせない。
   * 戻り値は「全部送れた」か。タブが2つある時は、ブラウザの鍵（navigator.locks）で1つのタブだけが送る
   * （鍵の無いブラウザでは、このタブの中だけで1本） */
  function withLock(fn) {
    try {
      if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') return navigator.locks.request('wtmgr_mirror_q', fn);
    } catch (e) { /* 鍵が使えなければ、このタブの中だけで1本 */ }
    return fn();
  }
  function drainMirror(post) {
    if (post) gasPost = post;
    if (draining) return draining;
    if (!gasPost || !mirrorLoad().length) return Promise.resolve(true);
    draining = withLock(function next() {
      var q = mirrorLoad();
      if (!q.length) return Promise.resolve(true);
      var it = q[0];
      return Promise.resolve()
        .then(function () { return gasPost(it.action, it.data || {}); })
        .then(function (r) {
          if (!(r && r.ok !== false)) return false;
          var cur = mirrorLoad();
          if (cur.length && cur[0].at === it.at && cur[0].action === it.action) { cur.shift(); mirrorSave(cur); }
          return next();
        }, function () { return false; });
    }).then(function (done) {
      draining = null;
      if (!done) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(function () { if (!document.hidden) drainMirror(); }, MIRROR_RETRY_MS);
      }
      return done;
    }, function (e) { draining = null; note('写し返し', e); return false; });
    return draining;
  }

  // ── 読む ──
  /* GAS の getAll はシートの列を全部の行に出す（無い値は null）。同じ形にそろえる（画面の合わせ方を変えないため） */
  function fillKeys(rows) {
    if (!Array.isArray(rows)) return [];
    var keys = {};
    rows.forEach(function (r) { if (isObj(r)) Object.keys(r).forEach(function (k) { keys[k] = 1; }); });
    var ks = Object.keys(keys);
    return rows.filter(isObj).map(function (r) {
      var o = {};
      ks.forEach(function (k) { o[k] = Object.prototype.hasOwnProperty.call(r, k) ? r[k] : null; });
      return o;
    });
  }
  var lastFrom = '';   // 'supabase'＝最後の読み込みは Supabase から（写しの部品はその時に写さない）
  /**
   * 全件を読む。null＝Google で読む（スイッチが切・写しの期間・関数がまだ無い）。それ以外は GAS の getAll と同じ形
   * （断られた時は {error: 職員向けの文}）。post は Google へ送る関数（写し返しの残りを先に送るため）
   */
  function getAll(post) {
    if (post) gasPost = post;
    return ensureFlags().then(function () {
      if (!switchOn()) { lastFrom = ''; return drainMirror().then(function (done) { return done ? null : { error: MSG.mirror }; }); }
      if (!hasSession()) { lastFrom = ''; return { error: MSG.login }; }
      var reuse = probeAll && Date.now() - probeAt < PROBE_REUSE_MS ? probeAll : null;
      probeAll = null;   // 使い回すのは確かめの直後の1回だけ
      return (reuse ? Promise.resolve(reuse) : rpc('weight_get_all', {})).then(function (r) {
        var code = errCode(r);
        if (NO_FUNC[code] || (!r.error && r.data && r.data.error === 'shadow')) {
          lastFrom = '';
          return drainMirror().then(function (done) { return done ? null : { error: MSG.mirror }; });
        }
        if (r.error) { lastFrom = ''; return { error: errMsg(r) }; }
        var d = r.data || {};
        if (!d.ok) { lastFrom = ''; return { error: String(d.error || '') || MSG.denied }; }
        lastFrom = 'supabase';
        if (mirrorLoad().length) mirrorBy().then(function (by) { if (by === 'server') mirrorDrop(); else drainMirror(); });
        var out = { ok: true, ver: 2, residents: fillKeys(d.residents), records: fillKeys(d.records),
                    thresholds: isObj(d.thresholds) ? d.thresholds : null };
        /* 取り消した記録の番号（統合 0228）。画面がこの番号の記録を手元から外す。無い・形の違う時は鍵を付けない（何も外さない） */
        if (Array.isArray(d.canceled)) out.canceled = d.canceled.filter(function (x) { return typeof x === 'string' && x.length > 0 && x.length <= 80; });
        return out;
      });
    });
  }

  // ── 書く ──
  /**
   * 1件を書く。null＝Google へ送る（スイッチが切・写しの期間・関数がまだ無い。写し返しの残りは先に送ってある）。
   * それ以外は GAS と同じ形の応答（{ok:true, ver:2} か {ok:false, error: 職員向けの文}）。
   * payload＝データベースへ送る中身（画面が GAS へ送る resident・record・id・thresholds と同じもの）。
   * data＝画面の書き込みの元（Google へ写し返す時に post(action, data) でそのまま送る）。
   */
  function post(action, payload, data, postFn, noGas) {
    if (postFn) gasPost = postFn;
    return ensureFlags().then(function () {
      if (!switchOn()) return drainMirror().then(function (done) { return done ? null : { ok: false, error: MSG.mirror }; });
      if (!hasSession()) { health({ code: 'login' }); return { ok: false, error: MSG.login }; }
      // 接続先の無い端末は、GAS が写し返している時だけ書く（Google へ写し返せないため・書く前に確かめる）
      var full = noGas === true ? mirrorBy() : (mirrorLoad().length >= MIRROR_MAX ? mirrorBy() : Promise.resolve(''));
      return full.then(function (by0) {
        if (noGas === true && by0 !== 'server') return { ok: false, error: MSG.nogas };
        if (by0 === 'server') mirrorDrop();
        else if (by0) { drainMirror(); return { ok: false, error: MSG.full }; }
        return rpc('weight_write', { p_action: action, p_payload: payload || {} }).then(null, function (e) {
          health(e && e.message === MSG.timeout ? { timeout: true } : { network: true }); throw e;
        }).then(function (r) {
          var code = errCode(r);
          if (NO_FUNC[code] || (!r.error && r.data && r.data.error === 'shadow')) {
            return drainMirror().then(function (done) { return done ? null : { ok: false, error: MSG.mirror }; });
          }
          if (r.error) { healthOfDb(r); return { ok: false, error: errMsg(r) }; }
          var d = r.data || {};
          if (!d.ok && d.error === 'canceled') return { ok: false, error: MSG.canceled, code: 'canceled' };
          if (!d.ok) { health({ code: /^[a-z_]{1,40}$/.test(String(d.error || '')) ? String(d.error) : '' }); return { ok: false, error: MSG[d.error] || String(d.error || '') || MSG.denied }; }
          return mirrorBy().then(function (by) {
            // GAS が写し返している時は積まない（残りも外す）。それ以外は今までどおり積んで送る
            if (by === 'server') { mirrorDrop(); return { ok: true, ver: 2 }; }
            try { mirrorPush(action, JSON.parse(JSON.stringify(data || {}))); } catch (e) { note('写し返しの積み込み', e); }
            drainMirror();
            return { ok: true, ver: 2 };
          });
        });
      });
    });
  }

  /* この端末が「Google の接続先・合言葉なしで、ログインだけで」体重管理の同期を使えるか（2026-11-08 代表者の決定）。
   * 上の決めごとの5つがそろう時だけ true。それ以外・分からない・時間切れ（8秒）は false（画面は今までどおり接続先の設定を求める）。
   * ログインの確かめは家族構成図（SUGeno.liveReady）と同じに、2段階認証がまだの管理者もログインしているとみなす（データベースが断れば false）。
   * 端末には何も書かない。例外は外へ出さない */
  var probeAll = null, probeAt = 0, readyOk = false;
  function liveReady() {
    try {
      var tm = null, expired = false;
      var late = new Promise(function (ok) { tm = setTimeout(function () { expired = true; ok(false); }, READY_MS); });
      var p = ensureFlags().then(function () {
        if (!switchOn() || !hasSession()) return false;
        return ensureAuth().then(function () {
          var A = window.SUAuth;
          if (!A || typeof A.check !== 'function') return false;
          return Promise.resolve().then(function () { return A.check(); }).then(function (st) {
            var s0 = st && st.status;
            if (s0 !== 'ok' && s0 !== 'mfa_verify' && s0 !== 'mfa_enroll') return false;
            return mirrorBy().then(function (by) {
              if (by !== 'server') return false;
              return rpc('weight_get_all', {}, READY_MS).then(function (r) {
                if (expired || !r || r.error || !r.data || r.data.ok !== true) return false;
                probeAll = r; probeAt = Date.now();
                return true;
              });
            });
          });
        });
      }).then(function (v) { return v === true; }, function (e) { note('起動の確かめ', e); return false; });
      return Promise.race([p, late]).then(function (v) {
        clearTimeout(tm);
        readyOk = v === true;
        if (!readyOk) probeAll = null;   // 時間切れの後に届いた読み込みは使わない
        return readyOk;
      });
    } catch (e) { note('起動の確かめ', e); return Promise.resolve(false); }
  }
  /* 起動の時に、ログインだけで使えるかもしれない端末か（スイッチの控えが入・ログインの控えがある）。通信しない・読むだけ */
  function maybeLive() { try { return switchOn() && hasSession(); } catch (e) { return false; } }

  try {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || !mirrorLoad().length) return;
      // 残りを送る前に、GAS が写し返しているかを確かめる（ログインして切り替えた後だけ。それ以外は今までどおり送る）
      if (switchOn() && hasSession()) mirrorBy().then(function (by) { if (by === 'server') mirrorDrop(); else drainMirror(); });
      else drainMirror();
    });
  } catch (e) { /* 何もしない */ }

  /* 取り消した記録（統合 0228）: 管理者だけの3つの口。答えは {ok:true, …} か {ok:false, error:職員向けの文} */
  function adminCall(name, args) {
    try {
      if (!hasSession()) return Promise.resolve({ ok: false, error: MSG.noLogin });
      return ensureFlags().then(function () {
        if (!switchOn()) return { data: { ok: false, error: 'shadow' } };   // スイッチが切の間は新しい保存先へ書かない
        return rpc(name, args || {});
      }).then(function (r) {
        var code = errCode(r);
        if (NO_FUNC[code]) return { ok: false, error: MSG.notReady };
        if (r.error) return { ok: false, error: code === '42501' ? MSG.adminOnly : errMsg(r) };
        var d = r.data;
        if (!isObj(d)) return { ok: false, error: MSG.server };
        if (d.ok) return d;
        if (d.error === 'shadow') return { ok: false, error: MSG.notLive };
        return { ok: false, error: MSG[d.error] || MSG.server };
      }, function (e) { return { ok: false, error: (e && e.message === MSG.timeout) ? MSG.timeout : MSG.server }; });
    } catch (e) { return Promise.resolve({ ok: false, error: MSG.server }); }
  }
  function canceledList() {
    return adminCall('weight_canceled_list').then(function (d) {
      if (!d.ok) return d;
      var rows = Array.isArray(d.rows) ? d.rows.filter(function (x) { return isObj(x) && typeof x.id === 'string' && isObj(x.data); }) : [];
      return { ok: true, rows: rows };
    });
  }
  function idOk(id) { return typeof id === 'string' && id.length > 0 && id.length <= 80; }
  function restore(id) { return idOk(id) ? adminCall('weight_restore', { p_id: id }) : Promise.resolve({ ok: false, error: MSG.notfound }); }
  function purge(id) { return idOk(id) ? adminCall('weight_purge', { p_id: id }) : Promise.resolve({ ok: false, error: MSG.notfound }); }

  window.SUWeightLive = {
    canceledList: canceledList,
    restore: restore,
    purge: purge,
    getAll: getAll,
    post: post,
    liveReady: liveReady,
    maybeLive: maybeLive,
    readFromSupabase: function () { return lastFrom === 'supabase'; },
    mirrorPending: function () { return mirrorLoad().length; },
    mirrorBy: function () { return mirrorBy_ || 'device'; },
    _drainMirror: drainMirror
  };
})();
