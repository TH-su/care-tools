/*
 * su-tile-badge.js — メニューの1つのタイルに、共通 DB の数だけの口を読んだ札を1つ出す部品の共通の作り（2026-12-16 本人指示「札の部品の共通化」）
 * ════════════════════════════════════════════════════════════════
 * 使う部品: 貼り薬の印なし（su-patch-due-badge.js）・連絡の順番（su-fam-order-badge.js）・受診の薬の確定待ち（su-hvmed-badge.js）・
 *   薬の見守りの「気になる」（su-medwatch-badge.js）。それぞれの部品は「どのタイル・どの役割・現場の端末に出すか・どの口・札の文」だけを持つ。
 *   本番の健康の札（su-health-badge.js）は複数のタイルに出す別の作りなので、ここを使わない。
 * ★聞くのは、この端末にログインの記録があり、決めた役割でログインしていると確かめられた時だけ（役割を最後に決めるのは共通 DB）。
 *   現場の端末に出さない札（fieldOk でない）は、現場の端末では確かめの前・後・答えの後のどこでも捨てる。
 * ★メニューの表示は待たせない（読み込みが終わってから裏で確かめる）。遅れて届いた答え・用途やログインが変わった後の答えは世代で捨てる。
 *   口が無い・断られた・読めない・形が違う・15秒で答えが無い時は札を出さない。例外を外に出さない。端末には何も残さない（textContent だけ）。
 * ★戻る・画面に戻った時は、前に聞いてから30秒の間は聞き直さない（同じ場面で2回呼ばないため）。用途・ログインが変わったら聞き直す。
 *   使い方: var b = SUTileBadge.make({ href, cls, due, roles, fieldOk, ready, rpc, text }); b.start(root) / b.apply(root)（付け直すだけ・通信しない）
 *     href: 札を付けるタイルの行き先 / cls: 札のクラス（古い札を外す時にも使う） / due: true なら .due も付ける（札の付け直しと今日やることの帯に拾われる）
 *     roles: 聞いてよい役割 / fieldOk: 現場の端末にも出す / ready(): 文を作る部品がそろっているか / rpc: 口の名前 / text(答え): 札の文（'' なら出さない）
 *     after(): 答えが届いて札を付けた・外した後に1回呼ぶ（今日やることの帯の組み直しなど・2026-12-26）
 *     read(): 口の代わりにこの端末の控えを返す（渡した時は rpc を呼ばない・2026-12-17）
 *     args(): 口へ渡す値（塊）を返す。null なら値なしで聞き、false なら聞かずに札を出さない（2026-12-30）
 */
(function () {
  'use strict';
  if (window.SUTileBadge) return;

  var TIMEOUT_MS = 15000;
  var AGAIN_MS = 30000;

  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }

  function make(o) {
    var gen = 0, shown = '', root = null, lastAt = 0;
    var roles = o.roles || [];
    function blocked() { return !o.fieldOk && isField(); }
    function ready() { try { return typeof o.ready !== 'function' || !!o.ready(); } catch (e) { return false; } }

    function apply(r) {
      try {
        if (r) root = r;
        if (!root) return;
        var olds = root.querySelectorAll('a.tile .' + o.cls);
        for (var i = 0; i < olds.length; i++) olds[i].parentNode.removeChild(olds[i]);
        if (!shown) return;
        var tiles = root.querySelectorAll('a.tile');
        for (var j = 0; j < tiles.length; j++) {
          if (tiles[j].getAttribute('href') !== o.href) continue;
          var s = document.createElement('span');
          s.className = o.due ? 'due ' + o.cls : o.cls;
          s.textContent = shown;
          tiles[j].appendChild(s);
        }
      } catch (e) { /* 付けられなくてもメニューは動く */ }
    }

    function fetchText(my) {
      return window.SUMenu.loadAuth().then(function () {
        if (my !== gen || !window.SUAuth || !ready() || blocked()) return '';
        var A = window.SUAuth;
        return A.check().then(function (st) {
          if (my !== gen || blocked()) return '';
          if (!(st && st.status === (A.STATUS && A.STATUS.OK) && roles.indexOf(st.role) >= 0)) return '';
          /* read を渡した札は口を呼ばず、この端末の控え（人数と日付だけ）を読む（入居者マスタの記録の完成度・2026-12-17）。役割の確かめは同じ */
          /* args を渡した札は、口へ渡す値をここで決める（null＝値なしで聞く・false＝聞かない・2026-12-30 打刻の置いた日） */
          var ag = null;
          if (typeof o.args === 'function') { try { ag = o.args(); } catch (e) { ag = null; } }
          if (ag === false) return '';
          var q = typeof o.read === 'function' ? Promise.resolve({ data: o.read() }) : (ag ? A.client().rpc(o.rpc, ag) : A.client().rpc(o.rpc));
          return q.then(function (res) {
            if (my !== gen || !res || res.error || blocked()) return '';
            return o.text(res.data);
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
          if (typeof o.after === 'function') { try { o.after(); } catch (e) { /* 付けた札はそのまま */ } }
        });
      } catch (e) { off(); }
    }

    function start(r) {
      try {
        root = r || root;
        if (document.readyState === 'complete') run();
        else window.addEventListener('load', run);
        var soon = function () { if (Date.now() - lastAt >= AGAIN_MS) run(); };
        window.addEventListener('pageshow', function (e) { if (e.persisted) soon(); });
        document.addEventListener('visibilitychange', function () { if (!document.hidden) soon(); });
        window.addEventListener('storage', function (e) {
          if (!e || e.key === null || e.key === 'su_device_role' || /^sb-[a-z0-9]+-auth-token$/.test(String(e.key))) run();
        });
      } catch (e) { /* 何もしない */ }
    }

    return { start: start, apply: apply };
  }

  window.SUTileBadge = { make: make };
})();
