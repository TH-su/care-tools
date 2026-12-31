/* su-appnav.js — 画面の右上に、ほかのアプリへ移る黒い半透明の丸（三本線）を浮かべる共通部品（2026-12-26 本人指示）
 *
 * 何をするか:
 *   - 丸は画面の右上に固定で出し、送っても同じ所に付いてくる。右上に押せる部品や文字がある時は、下へずらして重ねない
 *     （押せる部品との間は、空く所がある限り 8px 以上あける）
 *   - 丸を押すと一覧の窓（<dialog>）を出し、選んだアプリを新しいタブで開く。今の画面はそのまま残る
 *   - 一覧の正本はメニュー（index.html の #menuDef）の1か所だけ。初めて開いた時に読み、メニューと同じ絞り込み（su-menu.js の SUMenu.view・
 *     役割・管理者の並びと非表示・施設のアプリ・端末の用途）を当てる。この部品の中にアプリの表を持たない
 * 何をしないか（CLAUDE.md §2-6 共通部品の決まり）:
 *   - 誰が何をできるかを決めない（入口の整理だけ。守りは各アプリとデータベースが持つ）
 *   - この部品は端末に何も書かない。読むのは端末の用途（su_device_role）と、su-menu.js が読む控えだけ。役割の控えが無い時に窓を開くと、
 *     メニューと同じ道（SUMenu.startSync）で1回だけ役割を確かめる（失敗した時だけ、次に窓を開いた時に確かめ直す・3回まで）。その時の控えはメニューの部品が今までどおり書く（丸を押さない限り何も起きない）
 *   - ホーム画面に追加したアプリ（iPhone・iPad・新しいタブが無い）では、押してすぐには移らず、確かめてから今の画面と入れ替える
 *   - 一覧を読めない時に、絞り込みを外して全部を出すことはしない（「読めませんでした」と出す）
 *   - 読み込めなくても画面は動く。例外を外に出さない。二重に読み込んでも1つしか動かない
 *   - 送信待ちを事務所へ知らせる部品（su-unsent-beat.js）を読み込むのもここ（2027-01-01 代表者の決定）。この部品は運ぶだけで、数える・送る・控えるのはその部品
 *   - 枠（iframe）の中では出さない。印刷の紙には出さない（su-appnav.css の @media print）
 * 使い方: 各画面の su-report.js の行の直前で <script src="su-appnav.js?v=…"></script> を1行読む。
 *   data-list="menu" を付けた画面（同じサイトの読み取りを CSP が止めている画面）では、一覧を読みに行かず「メニュー」の行だけを出す
 * 同じサイトの別のフォルダのアプリ（排泄ケア記録・ケアログ・厨房）から読む時: <script src="../care-tools/su-appnav.js?v=…"></script> の1本だけ。
 *   見た目・メニューの定義・su-menu.js・開く先は、この部品を読み込んだ住所のフォルダ（care-tools の置き場）から解く。
 *   care-tools の画面から読んだ時の住所と動きは変えない（置き場は ''＝今までどおり画面からの相対の住所） */
(function () {
  'use strict';
  try {
    if (window.SUAppNav) return;
    var VERSION = '2027-01-01';
    var CSS_HREF = 'su-appnav.css?v=2027-01-01';
    var LOAD_MS = 8000, FAC_MS = 3000, KEEP_MS = 10 * 60000, IDLE_MS = 2 * 60000;   // KEEP_MS＝読めた定義を使い回す長さ・IDLE_MS＝触らない窓を閉じるまで
    var STEP = 8, MAX_SHIFT = 240, MAX_RATE = 0.4, FAR_RATE = 0.6, RIM_STEP = 2, RIM_TRIES = 6;
    /* 開く先の形。メニュー（index.html の build）が go に受ける2つの形と同じ */
    var GO_SITE = /^[a-z0-9-]+\.html(\?[a-z0-9=&-]+)?$/;
    var GO_SIB = /^\.\.\/[a-z0-9-]+\/(?:[a-z0-9-]+\.html)?(?:#\/[a-z0-9\/-]+)?$/;
    var SIB_PARTS = /^\.\.\/([a-z0-9-]+)\/([a-z0-9-]+\.html)?(#\/[a-z0-9\/-]+)?$/;   // GO_SIB と同じ形を、フォルダ・ファイル名・# の続きに分ける
    var FAC_NAME = { '施設名': '施設', '施設': '施設', '訪問': '訪問介護', '通所': '通所介護' };

    function note(where, e) {
      try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('アプリ切替のメニュー: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
    }

    /* ── 純関数（画面に触らない・試験は check/unit/su_appnav_test.js） ── */
    /* この部品の置き場（care-tools のフォルダ）。画面と同じフォルダから読まれた時は ''（今までどおり、画面からの相対の住所で読む）。
       同じサイトの別のフォルダの画面から読まれた時だけ、読み込んだ住所のフォルダ（末尾は /）。別のサイトの住所・読めない住所は ''（使わない） */
    function baseOf(src, href) {
      try {
        var s = new URL(String(src || ''), href), page = new URL('.', href), dir = new URL('.', s);
        if (!/^https?:$/.test(s.protocol) || s.origin !== page.origin) return '';
        return dir.pathname === page.pathname ? '' : dir.href;
      } catch (e) { return ''; }
    }
    /* 定義の住所 → 開く住所。置き場が '' なら定義のまま。あれば置き場から解く（xxx.html は care-tools の中・../アプリ/ は兄弟のフォルダ・https はそのまま） */
    function urlOf(to, base) {
      if (!base) return to;
      try { return new URL(to, base).href; } catch (e) { return to; }
    }
    /* 開く先。go が決まった形なら go、違えば href。リンクにしてよい形でなければ ''（その行は出さない） */
    function goOf(tile, menu) {
      if (!tile) return '';
      var go = tile.go, h = tile.href;
      if (typeof go === 'string' && (GO_SITE.test(go) || GO_SIB.test(go))) return go;
      if (typeof h !== 'string') return '';
      if (GO_SITE.test(h) || GO_SIB.test(h)) return h;
      try { return menu && typeof menu.tileHrefOk === 'function' && menu.tileHrefOk(h) ? h : ''; } catch (e) { return ''; }
    }
    /* {{通所}} などを施設情報の事業所名に（メニューと同じ・施設情報の無い画面では一般名） */
    function facName(text, fill) {
      var s = String(text == null ? '' : text);
      if (typeof fill === 'function') { try { return String(fill(s)); } catch (e) { note('事業所名', e); } }
      return s.replace(/\{\{(施設名|施設|訪問|通所)\}\}/g, function (a, k) { return FAC_NAME[k]; });
    }
    function params(q) {
      return String(q || '').replace(/^\?/, '').split('#')[0].split('&').filter(function (x) { return !!x; });
    }
    /* 今の画面の行（1枚だけ）。ファイル名が同じで、開く先の ?… が全部今の住所にもある物のうち、値の数がいちばん多い物 */
    function markCur(secs, loc) {
      if (loc && loc.out) return markSib(secs, loc);
      var file = String(loc && loc.file || '') || 'index.html', now = params(loc && loc.search), best = null, bestN = -1;
      secs.forEach(function (s) {
        s.tiles.forEach(function (t) {
          if (/^(https?:|\.\.\/)/.test(t.to) || t.to.split(/[?#]/)[0] !== file) return;
          var want = params(t.to.indexOf('?') >= 0 ? t.to.slice(t.to.indexOf('?')) : '');
          if (!want.every(function (p) { return now.indexOf(p) >= 0; })) return;
          if (want.length > bestN) { best = t; bestN = want.length; }
        });
      });
      if (best) best.cur = true;
      return secs;
    }
    /* 別のフォルダのアプリの中から開いた時の今の画面の行（1枚だけ）。フォルダとファイル名が同じ行のうち、# の続きが今の住所の頭と合う物でいちばん長い物
       （ケアログの2行は # の続きだけが違う）。care-tools の中の画面の行には付けない（ファイル名が同じでも別の画面） */
    function markSib(secs, loc) {
      var file = String(loc.file || '') || 'index.html', hash = String(loc.hash || ''), best = null, bestN = -1;
      secs.forEach(function (s) {
        s.tiles.forEach(function (t) {
          var m = SIB_PARTS.exec(t.to);
          var f = m ? (m[2] || 'index.html') : '';
          if (!m || m[1] !== loc.sib || (f !== file && f !== file + '.html')) return;   // 公開サイトは .html を省いた住所でも同じ画面を返す
          var h = m[3] || '';
          if (h && hash !== h && hash.indexOf(h + '/') !== 0 && hash.indexOf(h + '?') !== 0) return;
          if (h.length > bestN) { best = t; bestN = h.length; }
        });
      });
      if (best) best.cur = true;
      return secs;
    }
    /* 定義＋控え＋端末の用途 → 出す区分とアプリ。絞り込みはメニューと同じ SUMenu.view に任せ、現場の端末では事務所専用（区分ごと・1枚ずつ）を外す */
    function pick(def, o) {
      var field = o.deviceRole === 'field', out = [];
      var view = o.menu.view(def, o.config || null, o.role, o.apps || null, o.absent || []);
      (view && Array.isArray(view.sections) ? view.sections : []).forEach(function (s) {
        if (!s || !Array.isArray(s.tiles) || (field && s.officeOnly)) return;
        var tiles = [];
        s.tiles.forEach(function (t) {
          if (!t || (field && t.officeOnly)) return;
          var to = goOf(t, o.menu);
          if (to) tiles.push({ key: String(t.href), to: to, ic: String(t.ic || ''), nm: facName(t.nm, o.fill), cur: false });
        });
        if (tiles.length) out.push({ id: String(s.id || ''), title: facName(s.title, o.fill), tiles: tiles });
      });
      return markCur(out, o.loc);
    }
    /* 丸を下へずらす量。hitAt(n) は n だけ下げた所の当たり（0＝空き・1＝文字や絵・2＝押せる部品）。
       空いている最初の所 → 無ければ押せる部品に重ならない最初の所 → それも無ければ元の所 */
    function shiftFor(max, step, hitAt) {
      var soft = -1;
      for (var n = 0; n <= max; n += step) {
        var h = hitAt(n);
        if (!h) return n;
        if (h < 2 && soft < 0) soft = n;
      }
      return soft < 0 ? 0 : soft;
    }

    /* 丸を置く所。上限（maxes・小さい順）ごとに、外周も含めて押せる部品に当たらない所 → 無ければ、外周を見ずに押せる部品に重ならない所。
       ただし、外周まで空けると字や絵の上にしか置けず、外周を見なければ何も無い所がある時は、何も無い所（すぐそばに押せる部品があっても、字を隠さない方）。
       どの上限でも見つからなければ元の所。hitAt(n) は shiftFor と同じ・rimAt(n) は外周（すぐそば）に押せる部品があるか。同じ所は1回だけ見る */
    function seek(maxes, step, hitAt, rimAt) {
      var hits = {}, rims = {};
      function hit(n) { return n in hits ? hits[n] : (hits[n] = hitAt(n)); }
      function wide(n) { return hit(n) === 2 || (n in rims ? rims[n] : (rims[n] = !!rimAt(n))) ? 2 : hit(n); }
      for (var i = 0; i < maxes.length; i++) {
        var a = shiftFor(maxes[i], step, wide);
        if (!wide(a)) return a;
        var b = shiftFor(maxes[i], step, hit);
        if (hit(b) && wide(a) < 2) return a;
        if (hit(b) < 2) return b;
      }
      return 0;
    }

    /* 新しいタブが無い表示か（iPhone・iPad のホーム画面に追加したアプリだけ）。display-mode では見ない（PC や Android の入れたアプリでは新しい窓で開くため） */
    function oneWindow(nav) { try { return !!nav && nav.standalone === true; } catch (e) { return false; } }

    var api = { VERSION: VERSION, pick: pick, goOf: goOf, facName: facName, shiftFor: shiftFor, seek: seek, oneWindow: oneWindow, baseOf: baseOf, urlOf: urlOf };
    window.SUAppNav = api;

    var inFrame = false;
    try { inFrame = window.top !== window.self; } catch (e) { inFrame = true; }
    if (inFrame) return;

    var menuOnly = false;   // 一覧を読めない画面（読み込みの行の data-list="menu"）
    try { menuOnly = !!document.currentScript && document.currentScript.getAttribute('data-list') === 'menu'; } catch (e) { menuOnly = false; }
    var BASE = '';          // care-tools の置き場（care-tools の画面では ''）
    try { BASE = document.currentScript ? baseOf(document.currentScript.src, location.href) : ''; } catch (e) { BASE = ''; }
    function at(to) { return urlOf(to, BASE); }
    /* 開く前の「軽い確かめ」（su-app-gate.js）の読み込みの行を持たない画面（別の正本から配る3画面・別のフォルダのアプリ）の代わりに、確かめの部品を読んで呼ぶ。
       この部品は運ぶだけで、覆うか・どの画面かは su-app-gate.js が決める。読めない時は何もしない＝今までどおり開く（第3段・本人指示 2026-12-29） */
    var GATE_SRC = 'su-app-gate.js?v=2026-12-31';
    try {
      var hasGate = !!window.SUAppGate || Array.prototype.some.call(document.scripts, function (x) { return /^su-app-gate\.js/.test(String(x.getAttribute('src') || '').split('/').pop()); });
      if (!menuOnly && !hasGate) {
        var gs = document.createElement('script');
        gs.src = BASE + GATE_SRC; gs.async = true;
        gs.onload = function () { try { if (window.SUAppGate && window.SUAppGate.softAuto) window.SUAppGate.softAuto(BASE); } catch (e) { /* 覆わない */ } };
        document.head.appendChild(gs);
      }
    } catch (e) { /* 覆わない */ }

    /* 24時間以上残った送信待ちを、件数といちばん古い日だけで事務所へ知らせる部品を読む（2027-01-01 代表者の決定）。読めなくても画面は動く */
    var BEAT_SRC = 'su-unsent-beat.js?v=2027-01-01';
    try {
      if (!menuOnly && !window.SUUnsentBeat) {
        var ub = document.createElement('script');
        ub.src = BASE + BEAT_SRC; ub.async = true;
        ub.onload = function () { try { if (window.SUUnsentBeat) window.SUUnsentBeat.start(BASE); } catch (e) { /* 知らせない */ } };
        document.head.appendChild(ub);
      }
    } catch (e) { /* 知らせない */ }

    var SVG = 'http://www.w3.org/2000/svg';
    var wrap = null, ball = null, dlg = null, body = null, xBtn = null, sub = null;
    var gen = 0;         // 窓を開くたびに進める。閉じた後・開き直した後に届いた答えを捨てる
    var face = '';       // 窓の中身（'list'＝一覧・'ask'＝移る前の確かめ・''＝読み込み中や失敗）
    var single = false;  // 新しいタブが無い表示か（窓を開くたびに読む）
    var loaded = null;   // {def, at} 読めた定義（メモリだけ・10分を過ぎたら、窓を開く時に読み直す）
    var loading = null;  // 読み込みの約束（1本だけ・失敗した時だけ捨てる）

    function el(tag, cls, text) {
      var e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
    function lines() {
      var s = document.createElementNS(SVG, 'svg');
      s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
      [6, 12, 18].forEach(function (y) {
        var l = document.createElementNS(SVG, 'line');
        l.setAttribute('x1', '4'); l.setAttribute('x2', '20'); l.setAttribute('y1', String(y)); l.setAttribute('y2', String(y));
        s.appendChild(l);
      });
      return s;
    }

    /* ── 一覧の材料を読む ── */
    function loadMenuJs(doc) {
      if (window.SUMenu && typeof window.SUMenu.view === 'function') return Promise.resolve();
      var tag = doc.querySelector('script[src^="su-menu.js"]'), src = tag ? tag.getAttribute('src') : '';
      if (!/^su-menu\.js\?v=[0-9A-Za-z._-]+$/.test(src)) return Promise.reject(new Error('su-menu.js の版が分からない'));
      return new Promise(function (ok, ng) {
        var s = document.createElement('script');
        function bad() { if (s.parentNode) s.parentNode.removeChild(s); ng(new Error('su-menu.js を読めない')); }
        s.onload = function () { if (window.SUMenu && typeof window.SUMenu.view === 'function') ok(); else bad(); };
        s.onerror = bad;
        s.src = BASE + src;
        document.head.appendChild(s);
      });
    }
    function load() {
      var age = loaded ? Date.now() - loaded.at : -1;
      if (age >= 0 && age < KEEP_MS) return Promise.resolve(loaded);
      if (loading) return loading;
      var timer = 0;
      var work = fetch(BASE + 'index.html', { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      }).then(function (text) {
        var doc = new DOMParser().parseFromString(text, 'text/html'), at = doc.getElementById('menuDef');
        if (!at) throw new Error('メニューの定義が無い');
        var def = JSON.parse(at.textContent);
        if (!def || !Array.isArray(def.sections)) throw new Error('メニューの定義の形が違う');
        return loadMenuJs(doc).then(function () { return { def: def, at: Date.now() }; });
      });
      var late = new Promise(function (ok, ng) { timer = setTimeout(function () { ng(new Error('時間切れ')); }, LOAD_MS); });
      loading = Promise.race([work, late]).then(function (v) {
        clearTimeout(timer); loaded = v; loading = null; return v;
      }, function (e) {
        clearTimeout(timer); loading = null;
        if (loaded) { note('一覧の読み直し', e); return loaded; }   // 読み直せない時は、持っている定義で描く
        throw e;
      });
      return loading;
    }
    /* 施設情報を読む画面では、読み終わるのを少しだけ待つ（この部品からは su-facility.js を読み込まない） */
    function facWait() {
      var F = window.SUFacility;
      try {
        if (!F || typeof F.ready !== 'function' || F.ready() || typeof F.onReady !== 'function') return Promise.resolve();
      } catch (e) { return Promise.resolve(); }
      return new Promise(function (ok) {
        var late = false;
        setTimeout(function () { late = true; ok(); }, FAC_MS);
        /* 待つ時間より遅れて届いた時は、一覧が出ていれば1回だけ描き直す */
        try { F.onReady(function () { if (late && F.ready()) redraw(); ok(); }); } catch (e) { note('施設情報', e); ok(); }
      });
    }
    /* 役割・端末の用途・控え・施設の値は、開くたびに読み直す */
    function state() {
      var M = window.SUMenu, F = window.SUFacility, cache = null, role = null, apps = null, absent = [], dev = null;
      try { cache = M.readCache(); } catch (e) { cache = null; note('役割の控え', e); }
      try { role = cache ? cache.role : (M.hasLogin() ? 'pending' : null); } catch (e) { role = 'pending'; note('ログインの記録', e); }
      if (role === 'pending' && sync === 'out') role = null;   // 確かめたら使えるログインが無かった＝ログインなしの一覧
      try { apps = F && typeof F.apps === 'function' ? F.apps() : null; } catch (e) { apps = null; note('施設のアプリ', e); }
      try { if (F && typeof F.has === 'function') ['訪問', '通所'].forEach(function (k) { if (F.has(k) === false) absent.push(k); }); } catch (e) { absent = []; note('施設の事業所', e); }
      try { dev = localStorage.getItem('su_device_role'); } catch (e) { dev = null; }
      return { menu: M, role: role, config: cache && cache.config, apps: Array.isArray(apps) ? apps : null, absent: absent, deviceRole: dev,
        fill: F && typeof F.fill === 'function' ? function (t) { return F.fill(t); } : null, loc: locOf() };
    }
    /* 今の住所。別のフォルダのアプリの中（置き場がある時）だけ、フォルダの名前と # の続きも見る */
    function locOf() {
      var parts = String(location.pathname || '').split('/'), loc = { file: parts.pop() || 'index.html', search: String(location.search || '') };
      if (BASE) { loc.out = true; loc.sib = parts.pop() || ''; loc.hash = String(location.hash || ''); }
      return loc;
    }

    /* 役割の控えが無い時だけ、メニューと同じ道で1回だけ確かめる（窓を開いた時だけ・ログインの部品がもうある画面だけ＝ここから読み込ませない）。
       確かめが失敗した時だけ、次に窓を開いた時にもう一度（open で synced を戻す・ページの間に3回まで＝startSync は呼ぶたびに受け口を足すため）。
       sync: ''＝まだ・'wait'＝確かめ中・'ok' 'out' 'error'＝結果 */
    var sync = '', synced = false, failed = false, asked = 0, ASK_MAX = 3;
    function askRole() {
      var M = window.SUMenu;
      if (synced || !window.SUAuth || !M || typeof M.startSync !== 'function') return;
      synced = true; sync = 'wait'; failed = false;
      var my = ++asked;
      try { M.startSync(function () {}, function (kind) { if (my !== asked) return; sync = String(kind || 'error'); failed = sync === 'error'; redraw(); }); }
      catch (e) { sync = 'error'; failed = true; note('役割の確かめ', e); }
    }

    /* ── 窓の中身 ── */
    function row(t) {
      var a = el(t.cur ? 'span' : 'a', t.cur ? 'su-apn-item su-apn-cur' : 'su-apn-item');
      if (t.cur) a.setAttribute('aria-current', 'page');
      else {
        a.setAttribute('href', at(t.to)); a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener');
        /* 既定の動き（新しいタブを開く）を止めず、その後で閉じる */
        a.addEventListener('click', function (e) {
          if (single) { e.preventDefault(); ask(t); openedAt = nowMs(); } else { armGhost(e); setTimeout(close, 0); }
        });
      }
      a.setAttribute('data-to', t.to);
      var ic = el('span', 'su-apn-ic', t.ic); ic.setAttribute('aria-hidden', 'true');
      a.appendChild(ic);
      a.appendChild(el('span', 'su-apn-nm', t.nm + (t.cur ? '（今の画面）' : '')));
      return a;
    }
    function empty() { while (body.firstChild) body.removeChild(body.firstChild); }
    function clear() {
      empty(); face = '';
      body.appendChild(row({ to: 'index.html', ic: '🏠', nm: 'メニュー', cur: false }));
    }
    function msg(text, role, cls) {
      var p = el('p', 'su-apn-msg' + (cls ? ' ' + cls : ''), text);
      if (role) p.setAttribute('role', role);
      body.appendChild(p);
      return p;
    }
    function drawList(def) {
      var st = state();
      if (st.role === 'pending') { askRole(); st = state(); }
      var secs = pick(def, st);
      clear(); face = 'list';
      if (st.role === 'pending' && sync === 'wait') msg('ログインの役割を確かめています…', 'status', 'su-apn-note');
      else if (st.role === 'pending') msg('ログインの役割をまだ確かめられていないため、事務所向けのアプリを出していません。メニューを一度開くと、役割に合わせて出ます。', '', 'su-apn-note');
      secs.forEach(function (s) {
        var h = el('div', 'su-apn-sec', s.title), g = el('div', 'su-apn-grid');
        h.setAttribute('role', 'heading'); h.setAttribute('aria-level', '3');
        s.tiles.forEach(function (t) { g.appendChild(row(t)); });
        body.appendChild(h); body.appendChild(g);
      });
    }
    /* 出ている一覧だけを今の値で描き直す（読んでいた所と焦点は残す）。閉じている・確かめの面の時は何もしない（次に描く時に今の値を読む） */
    function redraw() {
      try {
        if (!dlg.open || face !== 'list' || !loaded) return;
        var a = document.activeElement, to = body.contains(a) ? a.getAttribute('data-to') : null, top = body.scrollTop;
        drawList(loaded.def);
        body.scrollTop = top;
        if (to !== null) focusRow(to);
      } catch (e) { note('描き直し', e); }
    }
    function focusRow(to) {
      var as = body.querySelectorAll('a.su-apn-item'), hit = null;
      for (var i = 0; i < as.length && !hit; i++) if (as[i].getAttribute('data-to') === to) hit = as[i];
      if (hit) hit.focus(); else focusX();
    }
    /* 一覧を読めない画面: 「メニュー」の行と案内だけ（何も読みに行かない） */
    function drawMenuOnly() {
      clear();
      msg('この画面では、メニューを開いてからほかのアプリへ移ります。');
    }
    /* 新しいタブが無い表示で行を押した時: 今の画面と入れ替わるので、入力を失わないように確かめてから移る */
    function ask(t) {
      gen++;   // 読み込みの途中の答えで、この面を上書きさせない
      empty(); face = 'ask';
      var p = msg('「' + t.nm + '」へ移ります。今の画面は閉じます。入力の途中なら、先に保存してから移ってください。');
      p.id = 'su-apn-ask';
      var box = el('div', 'su-apn-acts'), go = el('button', 'su-apn-go', '移る'), no = el('button', 'su-apn-retry', 'やめる');
      go.type = 'button'; no.type = 'button';
      no.setAttribute('aria-describedby', 'su-apn-ask');
      go.addEventListener('click', function (e) { shut(e); location.assign(at(t.to)); });
      no.addEventListener('click', function () {
        if (menuOnly) drawMenuOnly();
        else if (loaded) drawList(loaded.def);
        else { focusX(); fillList(); return; }
        focusRow(t.to);
      });
      box.appendChild(go); box.appendChild(no); body.appendChild(box);
      no.focus();
    }
    function drawFail() {
      clear();
      msg('アプリの一覧を読めませんでした。通信を確かめて、もう一度お試しください。', 'alert');
      var b = el('button', 'su-apn-retry', 'もう一度読む');
      b.type = 'button';
      b.addEventListener('click', function () { focusX(); fillList(); });   // 押したボタンは描き直しで消えるので、先に焦点を窓の中へ残す
      body.appendChild(b);
    }
    function focusX() { try { xBtn.focus({ preventScroll: true }); } catch (e) { /* 合わせられなくても使える */ } }
    function fillList() {
      var my = ++gen;
      face = '';
      if (menuOnly) { drawMenuOnly(); return; }
      function mine() { return my === gen && dlg.open; }
      clear();
      msg('読み込んでいます…', 'status');
      load().then(function (v) {
        return facWait().then(function () { if (mine()) drawList(v.def); });
      }).catch(function (e) { note('一覧', e); if (mine()) drawFail(); });
    }

    /* ── 二度押しの守り（条件は su-dialog.js の armGhost・ghostClick・tooSoon と同じ。時刻は押した時の e.timeStamp・キーボード＝e.detail が0 は通す） ── */
    var openedAt = 0, byKey = true;   // byKey＝窓を開いたのがキーボードか（閉じた時に焦点を丸へ戻すか）
    var ghostUntil = 0, ghostSeqUntil = 0, ghostOn = false, ghostX = null, ghostY = null;
    function nowMs() { try { if (window.performance && typeof performance.now === 'function') return performance.now(); } catch (e) { /* 何もしない */ } return Date.now(); }
    function evT(e) { var t = e && e.timeStamp; return typeof t === 'number' && t > 0 && t < 1e12 ? t : nowMs(); }
    function byHand(e) { return !!e && e.detail > 0; }
    /* 窓を開いた押下の続き（丸の二度押しの2回目）を、丸の上に出た窓の中で受けない。開いてから 350ms。
       行を押して確かめの面を出した時も同じ（行の二度押しの2回目が［移る］に当たって、確かめずに移らないように） */
    function tooSoon(e) {
      if (!byHand(e) || evT(e) - openedAt >= 350) return;
      e.stopImmediatePropagation(); e.preventDefault();   // 行の既定の動き（新しいタブ）も止める
    }
    /* 窓を閉じた押下の続き（［×］の二度押しの2回目）を、裏の画面と丸へ通さない。閉じてから1秒の間、同じ場所（24px の内）と同じ押下の続きだけ */
    function ghostClick(e) {
      if (!byHand(e)) return;
      var t = evT(e);
      if (t >= ghostSeqUntil) return;
      var near = ghostX != null && typeof e.clientX === 'number' ? Math.abs(e.clientX - ghostX) <= 24 && Math.abs(e.clientY - ghostY) <= 24 : t < ghostUntil;
      if (!(near || e.detail >= 2) || (dlg.open && dlg.contains(e.target))) return;
      e.stopImmediatePropagation(); e.preventDefault();
    }
    /* 押した瞬間の出来事も、同じ1秒・同じ場所だけ裏へ通さない（押した瞬間に動く画面があるため・su-dialog.js には無い守り）。
       離した瞬間は、対の押した瞬間を止めた時だけ止める（離した瞬間だけを止めると、裏の画面がつかんだままになる）。
       この6つは e.detail が 0 のことがあり、キーボードでは起きないので、byHand は見ない。
       既定の動きを止めるのは mousedown だけ（裏の入力欄へ焦点が移る・つかみが始まるのを止める）。
       右・中のボタンの押下は通す。contextmenu は、mousedown を止めた時だけ止める（Mac の Ctrl＋クリックのメニューだけが裏に出ないように） */
    var PRESS_EV = ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'contextmenu'], pressT = 0;
    var held = {};   // 止めた押した瞬間の印（pointer は pointerId ごと・touch は指ごと・mouse）
    function ghostPress(e) {
      if (e.type === 'contextmenu') { if (held.mouse) { e.stopImmediatePropagation(); e.preventDefault(); } return; }
      if (e.button > 0 && e.type.indexOf('mouse') === 0) return;   // 左ボタンの印に触らない
      /* 今置いた（離した）指の全部。1本でも通す指があれば、出来事ごと通す（指でない時は e の1つだけ） */
      var c = e.changedTouches, ps = c && c.length ? Array.prototype.slice.call(c) : [(e.touches && e.touches[0]) || e];
      var kind = e.type.replace(/down|up|start|end/, ''), t = evT(e);
      var ks = ps.map(function (p) { var id = c && c.length ? p.identifier : e.pointerId; return kind + (id == null ? '' : id); });
      var was = ks.every(function (k) { return held[k]; });
      ks.forEach(function (k) { delete held[k]; });
      if (/up$|end$/.test(e.type)) { if (was) e.stopImmediatePropagation(); return; }
      if (t >= ghostSeqUntil || e.button > 0) return;
      var near = ps.every(function (p) {
        return ghostX != null && typeof p.clientX === 'number' ? Math.abs(p.clientX - ghostX) <= 24 && Math.abs(p.clientY - ghostY) <= 24 : t < ghostUntil;
      });
      if (!near || (dlg.open && dlg.contains(e.target))) return;
      ks.forEach(function (k) { held[k] = true; });
      e.stopImmediatePropagation();
      if (e.type === 'mousedown') e.preventDefault();
    }
    function pressOff() { held = {}; PRESS_EV.forEach(function (k) { window.removeEventListener(k, ghostPress, true); }); }
    /* 付けっぱなしにしない。続けて閉じた時は、前の時計を止めてから掛け直す。外すのは少し後（1秒の内に押され、遅れて届いた分も見るため） */
    function pressOn() {
      clearTimeout(pressT); held = {};
      PRESS_EV.forEach(function (k) { window.addEventListener(k, ghostPress, { capture: true, passive: k.indexOf('touch') === 0 }); });
      pressT = setTimeout(pressOff, 1200);
    }
    function armGhost(e) {
      if (!byHand(e)) return;
      var t = evT(e), at = typeof e.clientX === 'number' && typeof e.clientY === 'number';
      ghostUntil = t + 350; ghostSeqUntil = t + 1000;
      ghostX = at ? e.clientX : null; ghostY = at ? e.clientY : null;
      if (!ghostOn) { window.addEventListener('click', ghostClick, true); window.addEventListener('dblclick', ghostClick, true); ghostOn = true; }
      pressOn();
    }

    /* ── 開く・閉じる ── */
    function open(e) {
      if (!dlg || dlg.open) return;
      try {
        dlg.showModal();
        openedAt = nowMs(); byKey = !byHand(e);
        if (failed && asked < ASK_MAX) synced = false;
        single = oneWindow(navigator);
        sub.textContent = single ? '今の画面から移ります' : '新しいタブで開きます';
        wrap.setAttribute('data-open', '1');
        touched();
        ball.setAttribute('aria-expanded', 'true');
        focusX();
        fillList();
      } catch (e) { note('窓', e); }
    }
    function shut(e) { armGhost(e); close(); }   // 押して閉じる時
    function close() { try { if (dlg && dlg.open) dlg.close(); } catch (e) { note('窓を閉じる', e); } }
    /* 開いたまま離れた窓は、2分触らなければ自分で閉じる（打刻の画面は、窓が出ている間は画面を消すのを待つため）。焦点は動かさない */
    var idleT = 0, quiet = false;
    function touched() {
      clearTimeout(idleT);
      idleT = setTimeout(function () {
        if (!dlg.open) return;
        quiet = true; close();
        if (document.activeElement === ball) ball.blur();   // <dialog> は閉じる時に自分で焦点を戻すので外す
      }, IDLE_MS);
    }
    function onClosed() {
      gen++; face = '';
      clearTimeout(idleT);
      wrap.removeAttribute('data-open');
      ball.setAttribute('aria-expanded', 'false');
      /* 指・マウスで開いた時は丸に焦点を残さない（残すと、次の Enter が画面でなく丸に届く・打刻の番号の「決定」など） */
      if (!quiet) { try { if (byKey) ball.focus({ preventScroll: true }); else ball.blur(); } catch (e) { /* 戻せなくても使える */ } }
      quiet = false;
      lookSoon();
    }

    /* ── 位置（右上の部品に重ねない・覆いが出ている間は隠れる） ── */
    var refocus = false;   // 報告の窓を閉じた後、丸が見えたら焦点を戻す（キーボードで開いた時だけ）
    var cur = 0, fresh = true, wide = 0, pendT = 0, scrollT = 0;   // scrollT＝送っている最中（最後の送りから 300ms）
    var PRESS = 'a[href],button,input,select,textarea,summary,label,[role="button"],[role="tab"],[role="link"],[data-on-click]';
    var FOCUS = '[tabindex]:not([tabindex="-1"])';
    /* .sua-board は「画面の場所を指して報告」（su-annot.js）の透明の板。role も z-index も持たず（重なりの順は外側の箱が持つ）形では見分けられないので、
       ここだけほかの部品の名前に頼る。隠さないと、丸の三本線が指摘の対象に選ばれる */
    var COVER = 'dialog[open],[role="dialog"],[role="alertdialog"],[aria-modal="true"],.sua-board';
    function own(e) { return (wrap && wrap.contains(e)) || (dlg && dlg.contains(e)); }
    /* 見る点は縦横3つずつの9点（四隅と中央だけだと、左の真ん中に掛かる見出しの字を見落とす） */
    var PTS = 9, GAP = 8;
    function stackAt(r, i) {
      var c = i % 3, l = (i - c) / 3;
      var x = c === 0 ? r.left + 3 : (c === 1 ? (r.left + r.right) / 2 : r.right - 3);
      var y = l === 0 ? r.top + 3 : (l === 1 ? (r.top + r.bottom) / 2 : r.bottom - 3);
      return document.elementsFromPoint(x, y).filter(function (e) { return !own(e); });
    }
    /* その点のいちばん上の物。1回の見直し（place）の間だけ覚え、同じ高さを2度たどらない（中身の多い画面で重いため） */
    var tops = {};
    function topAt(r, i) { var k = r.top + '|' + i; return k in tops ? tops[k] : (tops[k] = stackAt(r, i)[0]); }
    function covered(r) {
      var seen = [], W = window.innerWidth, H = window.innerHeight;
      for (var i = 0; i < PTS; i++) {
        var st = stackAt(r, i);
        for (var j = 0; j < st.length; j++) {
          var e = st[j];
          if (seen.indexOf(e) >= 0) continue;
          seen.push(e);
          if (e.closest(COVER)) return true;
          var cs = window.getComputedStyle(e);
          if (cs.position !== 'fixed' || !((parseInt(cs.zIndex, 10) || 0) >= 40)) continue;
          var b = e.getBoundingClientRect();
          if (b.width >= W * 0.9 && b.height >= H * 0.6) return true;
        }
      }
      return false;
    }
    /* 見ている部品が「貼り付いている」か「まだ送られていない」か。送られて丸の下を通るだけの本文は数えない（初めて置く時＝fresh だけは、今見えている物を全部数える） */
    function counts(e) {
      if (fresh) return true;
      var still = window.scrollY <= 1;
      for (var a = e; a && a.nodeType === 1; a = a.parentElement) {
        var cs = window.getComputedStyle(a);
        if (cs.position === 'fixed' || cs.position === 'sticky') return true;
        if (sent(a, cs)) still = false;
      }
      return still;
    }
    /* 中が送られている枠か（ウィンドウの送りは別に見る） */
    function sent(a, cs) {
      return a !== document.documentElement && a !== document.body && (a.scrollTop > 1 || a.scrollLeft > 1) &&
        /auto|scroll/.test((cs || (cs = window.getComputedStyle(a))).overflowX + ' ' + cs.overflowY);
    }
    /* その場所に見えている物が、送られている枠の中か */
    function overSent(r) {
      for (var i = 0; i < PTS; i++) for (var a = topAt(r, i); a && a.nodeType === 1; a = a.parentElement) if (sent(a)) return true;
      return false;
    }
    /* 要素の直下の文字が、実際に四角と交わるか（余白だけの所は空きとみなす） */
    function textHit(e, r) {
      var n = 0;
      for (var c = e.firstChild; c && n < 40; c = c.nextSibling) {
        if (c.nodeType !== 3 || !/\S/.test(c.nodeValue)) continue;
        n++;
        var g = document.createRange(); g.selectNodeContents(c);
        var rs = g.getClientRects();
        for (var i = 0; i < rs.length; i++) if (rs[i].left < r.right && rs[i].right > r.left && rs[i].top < r.bottom && rs[i].bottom > r.top) return true;
      }
      return false;
    }
    /* 押せる部品（かその中）か。tabindex は、キーボードで送るためだけに付けた「中が送れる枠」（デイ利用表の本文・家族構成図の右の欄など）を除く。
       除かないと、画面の下の方が全部「押せる部品」になり、よける先が無くなる */
    function pressed(e) {
      if (e.closest(PRESS)) return true;
      for (var a = e.closest(FOCUS); a; a = a.parentElement && a.parentElement.closest(FOCUS)) {
        var cs = window.getComputedStyle(a);
        if (!/auto|scroll/.test(cs.overflowX + ' ' + cs.overflowY)) return true;
      }
      return false;
    }
    function hitOf(r) {
      var worst = 0, seen = [];
      for (var i = 0; i < PTS && worst < 2; i++) {
        var e = topAt(r, i);
        if (!e || seen.indexOf(e) >= 0) continue;
        seen.push(e);
        var kind = pressed(e) ? 2 : ((e.closest('svg') || /^(IMG|CANVAS|VIDEO|IFRAME)$/.test(e.tagName) || textHit(e, r)) ? 1 : 0);
        if (kind > worst && counts(e)) worst = kind;
      }
      return worst;
    }
    /* 丸のすぐ外（上下左へ 8px）に押せる部品があるか（隣の押せる部品との間を 8px 以上あける）。字と絵は数えない・右は画面の端なので見ない。
       rimOf＝9つの点で粗く見る（安い。候補の高さを順に見る時はこれだけ）。
       rimFine＝外周を 2px おきに細かくなぞる（1回 170点ほど）。粗い点だけだと、点と点の間に入る部品（丸いボタンの角・細いボタン）を見落として、
       間が 8px に足りない所に止まる（2026-12-26）。重いので、候補の全部には掛けず、決めた1か所の確かめにだけ使う（place） */
    function rimSee(seen, x, y) {
      var e = document.elementFromPoint(x, y);   // 丸の外なので、いちばん上の1つだけでよい（画面の外の点は何も返らない）
      if (!e || own(e) || seen.indexOf(e) >= 0) return false;
      seen.push(e);
      return pressed(e) && counts(e);
    }
    function rimOf(r) {
      var L = r.left - GAP, T = r.top - GAP, B = r.bottom + GAP - 0.01, m = (r.left + r.right) / 2, h = (B - T) / 4, seen = [];
      var ps = [[L, T], [L, T + h], [L, T + 2 * h], [L, T + 3 * h], [L, B], [m, T], [m, B], [r.right - 1, T], [r.right - 1, B]];
      for (var i = 0; i < ps.length; i++) if (rimSee(seen, ps[i][0], ps[i][1])) return true;
      return false;
    }
    /* 外周（8px 外）と、その内側（4px 外）の2本の線。外から入り込む部品は外の線を必ずまたぐ。内の線は、線と線の間に角だけ入る形のため */
    function rimFine(r) {
      var seen = [];
      for (var o = GAP - 0.5; o > 0; o -= GAP / 2) {
        var l = r.left - o, t = r.top - o, b = r.bottom + o;
        for (var y = t; y <= b; y += RIM_STEP) if (rimSee(seen, l, y)) return true;
        for (var x = l; x < r.right; x += RIM_STEP) if (rimSee(seen, x, t) || rimSee(seen, x, b)) return true;
      }
      return false;
    }
    function put(n) {
      if (n === cur) return;   // 変わる時だけ書く（自分の書き込みで見張りを起こして往復しない）
      cur = n;
      wrap.style.setProperty('--su-apn-shift', n + 'px');
    }
    /* 上から決め直すのは、初めて置く時・幅が変わった時（fresh）と、ウィンドウが送られていない時だけ。
       送られている間は上へ戻さず、貼り付いた押せる部品に当たった時だけ下へ逃げる（送られた本文のボタンの上へ戻ったり、本文に合わせて動いたりしない） */
    function place() {
      try {
        if (!wrap || !wrap.isConnected || wrap.hasAttribute('data-open')) return;
        tops = {};
        var b = wrap.getBoundingClientRect();
        if (!b.width) return;   // 描かれていない（撮影の道具が隠した時など）
        var base = b.top - cur;
        var at = function (n) { return { left: b.left, right: b.right, top: base + n, bottom: base + n + b.height }; };
        if (covered(at(cur))) { if (!wrap.hasAttribute('data-hide')) wrap.setAttribute('data-hide', '1'); return; }
        if (wrap.hasAttribute('data-hide')) wrap.removeAttribute('data-hide');
        if (refocus) { refocus = false; if (!document.activeElement || document.activeElement === document.body) ball.focus({ preventScroll: true }); }
        var hit = function (n) { return hitOf(at(n)); }, H = window.innerHeight, top = window.scrollY <= 1;
        var down = !fresh && !top;   // 下へ逃げるだけ
        /* 送られた枠の上を通る高さへは戻さない（枠の中を送るたびに動かないように） */
        if (!fresh) for (var u = 0; !down && u < cur; u += STEP) down = overSent(at(u));
        if (down && hit(cur) < (top ? 1 : 2)) return;
        var from = down ? cur : 0;
        /* 上限まで押せる部品しか無い時（右端に押せる部品が縦に並ぶ画面）だけ、もう少し下まで探す＝押せる部品の上には置かない */
        /* 決めた高さだけ細かくなぞって確かめ、8px に足りなければその高さを「そばに押せる部品あり」として探し直す（RIM_TRIES 回まで）。
           空く所が無くて同じ高さへ戻った時は、今までどおりそこに置く */
        var near = {}, n = from;
        for (var tries = 0; tries <= RIM_TRIES; tries++) {
          var k0 = seek([Math.min(MAX_SHIFT, H * MAX_RATE) - from, H * FAR_RATE - from], STEP,
            function (k) { return hit(from + k); }, function (k) { return near[k] || rimOf(at(from + k)); });
          n = from + k0;
          if (near[k0] || tries === RIM_TRIES || !rimFine(at(n))) break;
          near[k0] = true;
        }
        fresh = false;
        put(n);
      } catch (e) { note('位置', e); } finally { tops = {}; }   // 画面の部品をつかんだままにしない
    }
    /* まとめて1回だけ見直す。送っている最中は動かさず、落ち着いてから見る */
    function lookSoon(ms) {
      if (pendT) return;
      pendT = setTimeout(function run() {
        if (scrollT) { pendT = setTimeout(run, 100); return; }
        pendT = 0;
        place();
      }, ms || 150);
    }
    function watch() {
      var look = function () { lookSoon(); }, first = function () { fresh = true; lookSoon(); };
      ['pageshow', 'online', 'offline'].forEach(function (k) { window.addEventListener(k, look); });
      window.addEventListener('load', first);
      window.addEventListener('orientationchange', first);
      /* 高さだけの変わり方では決め直さない（iPhone は送るとアドレスの欄が縮んで resize が来る） */
      wide = window.innerWidth;
      window.addEventListener('resize', function () { if (window.innerWidth === wide) return look(); wide = window.innerWidth; first(); });
      var later = function () { setTimeout(first, 1200); };
      if (document.readyState === 'complete') later(); else window.addEventListener('load', later);
      window.addEventListener('scroll', function () {
        clearTimeout(scrollT);
        scrollT = setTimeout(function () { scrollT = 0; }, 300);
        lookSoon();
      }, { passive: true, capture: true });
      setInterval(function () { if (!document.hidden) lookSoon(); }, 2000);
      if (typeof MutationObserver === 'function') {
        new MutationObserver(function (recs) {
          for (var i = 0; i < recs.length; i++) if (!own(recs[i].target)) { lookSoon(200); return; }
        }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
      }
    }

    /* ── 組み立て ── */
    function build() {
      if (wrap || !document.body) return;
      wrap = el('div', 'su-apn'); wrap.id = 'su-apn';
      dlg = document.createElement('dialog');
      if (typeof dlg.showModal !== 'function') {   // 窓を出せないブラウザ: 丸をメニューへのリンクにする
        dlg = null;
        ball = el('a', 'su-apn-ball');
        ball.setAttribute('href', at('index.html')); ball.setAttribute('target', '_blank'); ball.setAttribute('rel', 'noopener');
        ball.setAttribute('aria-label', 'メニューを新しいタブで開く');
      } else {
        ball = el('button', 'su-apn-ball'); ball.type = 'button';
        ball.setAttribute('aria-label', 'ほかのアプリを開く'); ball.setAttribute('aria-haspopup', 'dialog');
        ball.setAttribute('aria-expanded', 'false'); ball.setAttribute('aria-controls', 'su-apn-panel');
        ball.addEventListener('click', open);
        dlg.className = 'su-apn-panel'; dlg.id = 'su-apn-panel'; dlg.setAttribute('aria-label', 'ほかのアプリを開く');
        /* tabindex=-1: 窓の余白を押しても焦点が窓の外（body）へ抜けず、次の Esc が裏の画面に届かない */
        var box = el('div', 'su-apn-box'), hd = el('div', 'su-apn-hd'), ttl = el('div', 'su-apn-ttl', 'ほかのアプリを開く');
        box.setAttribute('tabindex', '-1');
        sub = el('span', 'su-apn-sub', '新しいタブで開きます');
        ttl.appendChild(sub);
        xBtn = el('button', 'su-apn-x', '×'); xBtn.type = 'button'; xBtn.setAttribute('aria-label', '閉じる');
        xBtn.addEventListener('click', shut);
        body = el('div', 'su-apn-body');
        hd.appendChild(ttl); hd.appendChild(xBtn); box.appendChild(hd); box.appendChild(body); dlg.appendChild(box);
        dlg.addEventListener('click', tooSoon, true);
        dlg.addEventListener('click', function (e) { if (e.target === dlg) shut(e); });   // 窓の外（箱の外）を押した時だけ
        dlg.addEventListener('close', onClosed);
        ['pointerdown', 'touchstart', 'touchmove', 'wheel', 'scroll', 'keydown'].forEach(function (k) { dlg.addEventListener(k, touched, { passive: true, capture: true }); });
        dlg.addEventListener('keydown', function (e) { e.stopPropagation(); });   // 裏の画面のキーの受け口（打刻の Enter など）へ渡さない
      }
      /* 丸を押すキーだけを裏へ渡さない（ほかのキー・保存などの組み合わせは画面へ届ける。キーボードで開いた窓を閉じた後は焦点が丸にあるため） */
      ball.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && !e.metaKey && !e.ctrlKey && !e.altKey) e.stopPropagation(); });
      ball.appendChild(lines());
      wrap.appendChild(ball);
      document.body.appendChild(wrap);
      if (dlg) document.body.appendChild(dlg);
      watch();
      lookSoon();
    }

    /* ── 窓の一番下の「不具合を報告」の行（su-report.js が、狭い幅の時だけ頼む・代表者の決定 2026-12-28 案C） ──
       report(run) … run(後)＝押した時の動き（後＝報告の窓を閉じた時に呼ぶ物・無い時は null）。行を置き、今その行へ行けるかを返す:
         'on'＝丸を押せば行がある／'hide'＝画面の窓や覆いが出ていて、丸が一時的に隠れている／''＝丸が使えない（行は置かない）
       report(null) … 行を外す。
       行を置くかは su-report.js だけが決める（浮いたボタンと行の、両方が出る・両方が消えることが無いように、決める所を1か所にする）。
       この部品の古い版（と枠の中）では report そのものが無く、su-report.js は今までどおりボタンを浮かべる */
    var repRow = null, repRun = null;
    function report(run) {
      try {
        repRun = run || null;
        var st = repRun ? reach() : '';
        if (!st) {
          if (repRow && repRow.parentNode) repRow.parentNode.removeChild(repRow);
          return '';
        }
        if (!repRow) {
          repRow = el('button', 'su-apn-rep', '不具合を報告'); repRow.type = 'button';
          repRow.setAttribute('aria-haspopup', 'dialog');
          repRow.addEventListener('click', function (e) {
            var f = repRun, key = byKey;
            shut(e);   // 先にこの窓を閉じる（報告の窓と重ねない・画面の指摘の配置図に入れない）
            quiet = true;   // 閉じた後の焦点は下で決める（報告の窓が出ている間に onClosed で動かさない）
            /* 報告の窓を閉じた後の焦点: キーボードで開いた時は丸へ戻す（丸は窓が消えるまで隠れているので、見えてから・place）。
               指・マウスで開いた時は丸に残さない（onClosed と同じ） */
            if (f) f(key ? function () { refocus = true; lookSoon(); } : null);
          });
        }
        if (!repRow.parentNode) dlg.firstChild.appendChild(repRow);
        return st;
      } catch (e) { note('報告の行', e); return ''; }
    }
    function reach() {
      if (!dlg || !wrap || !wrap.isConnected || !dlg.isConnected) return '';
      var b = wrap.getBoundingClientRect();
      if (!b.width || b.right <= 0 || b.left >= window.innerWidth || b.bottom <= 0 || b.top >= window.innerHeight) return '';   // 描かれていない・画面の外
      if (wrap.hasAttribute('data-open')) return 'on';
      if (wrap.hasAttribute('data-hide')) return 'hide';
      return window.getComputedStyle(ball).visibility === 'hidden' ? '' : 'on';
    }
    api.report = report;
    api._open = open; api._close = close; api._place = place;

    /* 「戻る」で戻った時・別のタブでログインや端末の用途が変わった時は、古い役割の一覧を残さない（次に開いた時に組み立て直す） */
    window.addEventListener('pageshow', function (ev) { if (ev && ev.persisted) close(); });
    window.addEventListener('storage', function (ev) {
      var k = ev ? ev.key : null;
      var tok = /^sb-[a-z0-9]+-auth-token$/.test(String(k));
      if (tok && ev.newValue !== null && ev.oldValue !== null) return;   // 同じログインの期限の延長だけ
      if (k === null || tok) { if (sync !== 'wait') sync = ''; }
      if (k === null || tok || k === 'su_menu_v1' || k === 'su_device_role') close();
    });

    /* 見た目（su-appnav.css）が届いてから丸を置く。読めない時は何も出さない（素のボタンを本文の終わりに出さない） */
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.onload = function () {
      var go = function () { try { build(); } catch (e) { note('組み立て', e); } };
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
    };
    link.onerror = function () { note('見た目', 'su-appnav.css を読めない'); };
    link.href = BASE + CSS_HREF;
    (document.head || document.documentElement).appendChild(link);
  } catch (e) { /* 読み込みの失敗を外に出さない */ }
})();
