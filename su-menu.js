/*
 * su-menu.js — 介護ツール メニューの「役割ごとの表示・並び」（2026-10-23 代表者の決定）
 * ════════════════════════════════════════════════════════════════
 * 目的: メニュー（index.html）のボタンを、ログインした人の役割（管理者・事務所・現場）と、
 *       管理者が「メニューの設定」（menu-settings.html）で決めた並び・非表示に合わせて出す。
 *
 * ★これは入口の整理であって守りではない。ボタンを隠しても各アプリの中身は守られない（守りは各アプリとデータベースの RLS）。
 * ★読むのは「役割」と「ボタンの並び・非表示（リンク先と区分 id だけ）」だけ。氏名・記録・合言葉は読まない・持たない。
 * ★端末の控え（localStorage の su_menu_v1）は {role, config, at} だけ。次に開いた時、通信を待たずに同じ並びで出すため
 *   （タイルが一瞬出てから消える「ちらつき」を防ぐ）。
 * ★読み込めなくても動く・例外を外に出さない。設定が読めない時は、控え→ページの中の既定の定義の順に倒す。
 * ★ログインの記録がこの端末に無ければ、ログインの部品（supabase-js）も読み込まない（重い部品を待たせない）。
 *
 * 設定（config）の形（共通 DB 0020 menu_settings と同じ）:
 *   { ver:1, order:{区分id:[ボタンの鍵…]}, hide:{admin|office|field:[ボタンの鍵…]}, secs:[区分id…],
 *     sdef:{区分id:{mk, title}}, gone:[区分id…], mv:{ボタンの鍵:区分id}, ball:'asanoha' }
 *     ← sdef・gone・mv は 0023（2026-10-26 本人指示）。ball は 0025（施設の既定の毬の柄・2026-10-26 代表者の決定）
 *   ボタンの鍵はリンク先（href）。設定に無いボタン（後から足したもの）は既定の位置関係のまま末尾・全員に出す。
 *   sdef  最初からある区分の名前・絵文字の上書き、または管理者が作った区分（id がページの定義に無いもの）
 *   gone  消した最初からある区分。中にボタンが残る時（後から足したボタン・移し先が消えた等）は消さずに出す＝ボタンを失わない
 *   mv    既定と違う区分へ移したボタン。移し先が無い・消した区分なら既定の区分に出す。
 *         事務所専用の区分（officeOnly）から移したボタンは、移した先でも事務所専用のまま（現場端末で出さない仕組みを外さない）
 *   設定に無い区分（後から足した区分）は、既定で前にある区分の直後に置く（末尾に回さない）。
 *   ball  施設の既定の毬の柄。'asanoha' の時だけ書く（無い＝藤の手毬・2026-11-10 本人指示）。'kiku' やほかの値は捨てる（菊かがりは各端末で毬を押して選ぶ）
 *   add   施設で足したタイル（共通 DB 0167・2026-12-06 本人指示）。[{href, nm, ic?, note?, sec, officeOnly?}…] 最大 ADD_MAX 件。
 *         公開のコード（index.html）には既定の並びだけを置き、施設ごとのタイルはここ（共通 DB の施設ごとの設定）にだけ置く。
 *         href は「https:// で始まる住所」か「同じサイトの 名前.html（?…・#… つき可）」だけ（javascript: などは捨てる・DB も同じ規則で断る）。
 *         既定のタイルと同じ href は捨てる（既定が勝つ）。同じサイトの画面（https の住所でも最後のファイル名）が既定のタイルと同じなら、
 *         その既定のタイルの事務所専用・管理者専用を引き継ぐ（足したタイルで役割の決まりを外せないように）。adminOnly・due・ext は受け取らない
 *         （ext は href から決める）。形の違う1件だけを捨てる。並べ替え・非表示・移し先は既定のタイルと同じく href を鍵に効く。
 *
 * よく使う（2026-12-08 本人指示）: タイルを押した回数を端末の中だけで役割ごとに数え（鍵 su_menu_freq・書くのは bumpFreq だけ・送らない）、
 *   上位6つを「よく使う」の段としてメニューの先頭に出す（freqPick）。管理者は設定の hide[役割] に予約の鍵 '#freq' を入れて、
 *   その役割を固定の並びに戻せる（freqOn）。ログインの役割が分からない時は数えない・出さない。
 *
 * 毬の柄（2026-10-26 代表者の決定・藤の手毬は 2026-11-10 本人指示）:
 *   ★端末に書いてよいのは鍵 su_menu_ball だけ、値は 'fuji'・'kiku'・'asanoha' だけ。書くのはここの setBall だけ（メニューの画面は書かない）。
 *   柄の決め方: 端末の選択 → 施設の既定（ログインして読めた設定の控えだけ）→ 藤の手毬。
 *   選んだ柄が施設の既定と同じ時は鍵を消す（端末の選択を解いて、施設の既定に従う状態に戻す）。
 *
 * 使い方:
 *   SUMenu.arrange(def, config, role) → 並べ替え・非表示を当てた定義（元の def は変えない）。純関数（check/unit/menu_arrange_test.js）
 *   SUMenu.view(def, config, role)     → arrange ＋役割の決まり（管理者専用・現場の事務所専用・役割が分かるまでの事務所専用）。
 *                                       設定が無くても役割の決まりは効く。メニューの画面はこれで組み立てる（2026-10-29 本人承認）
 *   SUMenu.view(def, config, role, apps) → 上に加えて、施設で使うアプリ（SUFacility.apps() の id の配列）に当たらないボタンを出さない（2026-11-02）。
 *                                       apps が配列でない（書いていない＝null・読めない）時は今までと同じ（同じものを返す）
 *   SUMenu.view(def, config, role, apps, absent) → absent（施設に無い事業所の種類の配列・例 ['通所']）の事業所だけのボタンを出さない（2026-12-13）
 *   SUMenu.appOf(href)                → ボタンが当たるアプリの id（APP_OF の表）。どの id にも当たらないボタンは null＝絞らない
 *   SUMenu.autoHidden(tile, secOfficeOnly, role) → 役割の決まりで出ないボタンか（メニューの設定の画面が札を出すのに使う）
 *   SUMenu.layout(def, cleaned)       → 非表示を当てる前の区分とボタンの配置（メニューの設定の画面が使う）。空の区分も残す
 *   SUMenu.readCache()                → 端末の控え {role, config} か null
 *   SUMenu.startSync(onChange, onDone) → ページの読み込みが終わってから設定を読み、控えと違えば onChange(config, role) を呼ぶ。
 *                                       onDone(kind) は結果（'ok'・'out'・'error'）が出るたびに呼ぶ
 *   SUMenu.ball()                     → 今の毬の柄 'fuji' | 'kiku' | 'asanoha'（端末の選択 → 施設の既定 → 藤の手毬）
 *   SUMenu.getBall() / setBall(kind)  → 端末の選択（無い・壊れている時は null）／端末の選択を残す（成功で true）
 *   SUMenu.chooseBall(device, config) → 柄の決め方の純関数（config は clean() を通したもの）
 *   SUMenu.hasLogin() / loadAuth()    → この端末にログインの記録があるか／ログインの部品を読み込む（二重に入れない）。
 *                                       写しが止まっている時の札（su-sync-stale.js）が使う（2026-10-26 本人指示）
 */
(function () {
  'use strict';
  if (window.SUMenu) return;

  var CACHE_KEY = 'su_menu_v1';
  var BALL_KEY = 'su_menu_ball';
  var BALLS = ['fuji', 'kiku', 'asanoha'];
  var ROLES = ['admin', 'office', 'field'];
  var KEY_RE = /^[A-Za-z0-9_.:\/?=&#%~-]{1,200}$/;
  var SEC_RE = /^[A-Za-z0-9_-]{1,40}$/;
  var CTRL_RE = /[\u0000-\u001f\u007f-\u009f]/;
  // 隠せないボタン（全部を隠してもメニューが空にならないよう、困った時の入口だけは必ず残す）
  var KEEP = { 'help.html': 1 };
  // 施設で足したタイル（0167）。件数と字数の上限はデータベース（menu_put）と同じ
  var ADD_MAX = 30;
  var REL_RE = /^[A-Za-z0-9_-]{1,80}\.html(?:[?#][A-Za-z0-9_.=&#%~-]{0,100})?$/;
  /* https の住所は % を使えない（%2E などで .html を隠して役割の引き継ぎを外させないため・データベースも同じ・反証レビュー 2026-12-06） */
  var ABS_RE = /^https:\/\/[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?::[0-9]{1,5})?(?:[\/?#][A-Za-z0-9_.:\/?=&#~-]*)?$/;
  function tileHrefOk(h) {
    return typeof h === 'string' && h.length <= 200 && KEY_RE.test(h) && (REL_RE.test(h) || ABS_RE.test(h));
  }
  /* リンク先の最後のファイル名（? と # の前・小文字）。同じサイトの画面か・どのアプリかを見るのに使う。
     https の住所は拡張子なし（…/payroll）・末尾の / や .・.htm でも同じ画面が開くことがあるので、名前.html に直して見る
     （引き継ぎを外させない側に倒す・反証レビュー 2026-12-06） */
  function baseFile(h) {
    if (typeof h !== 'string') return '';
    var p = h.split(/[?#]/)[0];
    if (/^https:\/\//.test(p)) {
      p = p.replace(/^https:\/\/[^\/]*/, '').replace(/[\/.]+$/, '');
      p = p.slice(p.lastIndexOf('/') + 1);
      var m = /^([A-Za-z0-9_-]{1,80})(?:\.html?)?$/i.exec(p);
      return m ? m[1].toLowerCase() + '.html' : '';
    }
    return /^[A-Za-z0-9_-]{1,80}\.html$/.test(p) ? p.toLowerCase() : '';
  }
  function cleanAddOne(v) {
    if (!isObj(v) || !tileHrefOk(v.href) || !textOk(v.nm, 1, 20) || typeof v.sec !== 'string' || !SEC_RE.test(v.sec)) return null;
    if (v.ic != null && !textOk(v.ic, 0, 8)) return null;
    if (v.note != null && !textOk(v.note, 0, 40)) return null;
    if (v.officeOnly != null && typeof v.officeOnly !== 'boolean') return null;
    var o = { href: v.href, nm: v.nm, ic: v.ic || '', note: v.note || '', sec: v.sec };
    if (v.officeOnly) o.officeOnly = true;
    return o;
  }
  // ログインの部品。各画面が読む時と同じ版を書く（su-auth.js を直して ?v= を上げたら、ここも上げる・su-report.js と同じ）
  var AUTH_SRC = ['supabase-js-2.112.4.js', 'su-auth.js?v=2026-11-21'];
  // 開く前の確かめの部品（使えないアプリのボタンを隠す計算に使う・2026-12-29）。各画面が読む時と同じ版を書く（su-app-gate.js の ?v= を上げたら、ここも上げる）
  var GATE_SRC = 'su-app-gate.js?v=2026-12-31';
  var ACC_MAX = 200;

  function strArr(a, re) {
    if (!Array.isArray(a)) return null;
    for (var i = 0; i < a.length; i++) if (typeof a[i] !== 'string' || !re.test(a[i])) return null;
    return a;
  }

  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  /* 名前・絵文字の字数はコードポイントで数える（データベースの char_length と同じ。ふつうの絵文字は1字、肌色つき・結合の絵文字は数字になる）。
     制御文字の範囲もデータベース（0023）と同じ U+0000〜001F・U+007F〜009F */
  function textOk(t, min, max) {
    if (typeof t !== 'string' || CTRL_RE.test(t)) return false;
    var n = Array.from(t).length;
    return n >= min && n <= max;
  }
  function copy(o) { var n = {}; Object.keys(o).forEach(function (k) { n[k] = o[k]; }); return n; }

  /* 形の合わない設定は「設定なし」として扱う（壊れた設定でメニューが出なくなるのを防ぐ）。データベースの検査と同じ規則 */
  function clean(cfg) {
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg) || cfg.ver !== 1) return null;
    var out = { ver: 1, order: {}, hide: {}, secs: null, sdef: {}, gone: [], mv: {} };
    if (cfg.order && typeof cfg.order === 'object' && !Array.isArray(cfg.order)) {
      Object.keys(cfg.order).forEach(function (k) {
        var a = SEC_RE.test(k) ? strArr(cfg.order[k], KEY_RE) : null;
        if (a) out.order[k] = a;
      });
    }
    if (cfg.hide && typeof cfg.hide === 'object' && !Array.isArray(cfg.hide)) {
      ROLES.forEach(function (r) { var a = strArr(cfg.hide[r], KEY_RE); if (a) out.hide[r] = a; });
    }
    out.secs = strArr(cfg.secs, SEC_RE);
    // 0023 のキーは1件ずつ確かめ、形の違う1件だけを捨てる（ほかの並び・非表示は効かせる）
    if (isObj(cfg.sdef)) Object.keys(cfg.sdef).forEach(function (k) {
      var v = cfg.sdef[k];
      if (SEC_RE.test(k) && isObj(v) && textOk(v.title, 1, 20) && textOk(v.mk, 0, 8)) out.sdef[k] = { mk: v.mk, title: v.title };
    });
    out.gone = strArr(cfg.gone, SEC_RE) || [];
    if (isObj(cfg.mv)) Object.keys(cfg.mv).forEach(function (k) {
      if (KEY_RE.test(k) && typeof cfg.mv[k] === 'string' && SEC_RE.test(cfg.mv[k])) out.mv[k] = cfg.mv[k];
    });
    // 0025 の施設の既定の毬の柄。'asanoha' の時だけ持つ（'kiku'・ほかの値は捨てる＝無い時は藤の手毬）
    if (cfg.ball === 'asanoha') out.ball = 'asanoha';
    // 使えないアプリのボタン（2026-12-29・統合 0273）。データベースの設定には無く、fetchMenu が本人の決まりから数えて足す（リンク先だけ）。無い時は鍵ごと持たない
    if (Array.isArray(cfg.acc)) {
      var acc = cfg.acc.filter(function (k) { return typeof k === 'string' && KEY_RE.test(k); }).slice(0, ACC_MAX);
      if (acc.length) out.acc = acc;
    }
    // 管理者専用のボタンのうち、この人にも出してよいリンク先（総務の人の「給与」・2026-12-31）。acc と同じくデータベースの設定には無い
    if (Array.isArray(cfg.grant)) {
      var gr = cfg.grant.filter(function (k) { return typeof k === 'string' && KEY_RE.test(k); }).slice(0, 5);
      if (gr.length) out.grant = gr;
    }
    // 0167 の施設で足したタイル。形の違う1件と、同じ href の2件目からを捨てる
    out.add = [];
    if (Array.isArray(cfg.add)) {
      var seenAdd = {};
      cfg.add.forEach(function (v) {
        if (out.add.length >= ADD_MAX) return;
        var o = cleanAddOne(v);
        if (o && !seenAdd[o.href]) { seenAdd[o.href] = 1; out.add.push(o); }
      });
    }
    return out;
  }

  /* 並べ替え: 先に list の順（重複・存在しないものは飛ばす）、残りは元の順のまま後ろへ */
  function reorder(items, keyOf, list) {
    if (!list) return items.slice();
    var byKey = {}, used = {}, out = [];
    items.forEach(function (it) { var k = keyOf(it); if (k != null && !(k in byKey)) byKey[k] = it; });
    list.forEach(function (k) { if (byKey.hasOwnProperty(k) && !used[k]) { used[k] = 1; out.push(byKey[k]); } });
    items.forEach(function (it) { if (out.indexOf(it) < 0) out.push(it); });
    return out;
  }

  /* 区分の並び: 先に list の順。list に無い区分（後から足したもの）は、既定で前にある区分の直後へ置く
     （例: 入居者の直後に足した区分は、前の定義で保存した並びでも入居者の直後に出る） */
  function reorderAnchored(items, keyOf, list) {
    var out = reorder(items.filter(function (it) { var k = keyOf(it); return k != null && list.indexOf(k) >= 0; }), keyOf, list);
    var prev = null;
    items.forEach(function (it) {
      if (out.indexOf(it) >= 0) { prev = it; return; }
      out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, it);
      prev = it;
    });
    return out;
  }

  function hrefOf(t) { return t && typeof t.href === 'string' ? t.href : null; }

  /* 既定のタイルから、ファイル名ごとの事務所専用・管理者専用を集める（足したタイルが引き継ぐ） */
  function defFlags(def) {
    var f = {}, hrefs = {};
    def.sections.forEach(function (s) {
      if (!s || !Array.isArray(s.tiles)) return;
      s.tiles.forEach(function (t) {
        var h = hrefOf(t);
        if (h == null) return;
        hrefs[h] = 1;
        var b = baseFile(h);
        if (!b) return;
        var x = f[b] || (f[b] = { officeOnly: false, adminOnly: false });
        if (t.officeOnly || s.officeOnly) x.officeOnly = true;
        if (t.adminOnly) x.adminOnly = true;
      });
    });
    return { byFile: f, hrefs: hrefs };
  }
  /* 足したタイルを置く。置き先の区分が無い・消した区分なら、最初の区分（壊れていない・消していない）へ置く＝ボタンを失わない */
  function addTiles(def, cfg, byId, gone, shells) {
    if (!cfg.add || !cfg.add.length) return;
    var df = defFlags(def);
    var first = null;
    shells.forEach(function (s, i) { if (!first && s && s !== def.sections[i] && Array.isArray(s.tiles) && !gone[s.id]) first = s; });
    cfg.add.forEach(function (a) {
      if (df.hrefs[a.href]) return;   // 既定のタイルと同じリンク先は既定が勝つ
      // 置き先は移し先（mv）があればそれ、無ければ足した時の区分（sec）。どちらも無い・消した区分なら最初の区分
      var to = cfg.mv[a.href], dest = null;
      if (to && byId[to] && !gone[to]) dest = byId[to];
      else if (byId[a.sec] && !gone[a.sec]) dest = byId[a.sec];
      else dest = first;
      if (!dest) return;
      var t = { href: a.href, ic: a.ic, nm: a.nm, note: a.note, custom: true };
      if (/^https:\/\//.test(a.href)) t.ext = true;
      var inh = df.byFile[baseFile(a.href)];
      if (a.officeOnly || (inh && inh.officeOnly)) t.officeOnly = true;
      if (inh && inh.adminOnly) t.adminOnly = true;
      dest.tiles.push(t);
    });
  }

  /* 非表示を当てる前の配置。cfg は clean() を通したもの */
  function layout(def, cfg) {
    var gone = {};
    cfg.gone.forEach(function (id) { gone[id] = 1; });
    var defIds = {};
    var shells = def.sections.map(function (s) {
      if (!s || typeof s.id !== 'string' || !Array.isArray(s.tiles)) return s;   // 壊れた区分はそのまま（組み立ての側で数える）
      defIds[s.id] = 1;
      var ns = copy(s);
      var d = cfg.sdef[s.id];
      if (d) { ns.mk = d.mk; ns.title = d.title; }
      ns.tiles = [];
      return ns;
    });
    Object.keys(cfg.sdef).forEach(function (id) {
      if (defIds[id] || gone[id]) return;
      shells.push({ id: id, mk: cfg.sdef[id].mk, title: cfg.sdef[id].title, tiles: [], custom: true });
    });
    var byId = {};
    shells.forEach(function (s, i) { if (s && s !== def.sections[i] && !(s.id in byId)) byId[s.id] = s; });
    var moved = [];   // 既定と違う区分へ移すボタン（既定の区分のボタンを先に並べ、移してきたボタンはその後ろ）
    def.sections.forEach(function (s, i) {
      var home = shells[i];
      if (home === s) return;
      s.tiles.forEach(function (t) {
        var h = hrefOf(t), to = h != null ? cfg.mv[h] : null;
        var dest = (to && byId[to] && !gone[to]) ? byId[to] : home;
        // 隠せないボタン（使い方・困った時）は事務所専用の区分へ移さない（現場端末から消えないように）
        if (dest !== home && KEEP[h] && dest.officeOnly) dest = home;
        if (dest === home) { home.tiles.push(t); return; }
        if (s.officeOnly && t && !t.officeOnly) { t = copy(t); t.officeOnly = true; }
        moved.push([dest, t]);
      });
    });
    moved.forEach(function (m) { m[0].tiles.push(m[1]); });
    addTiles(def, cfg, byId, gone, shells);
    var out = [];
    shells.forEach(function (ns, i) {
      if (!ns || !Array.isArray(ns.tiles) || ns === def.sections[i]) { out.push(ns); return; }
      if (gone[ns.id] && !ns.tiles.length) return;   // 消した区分は、ボタンが残っていなければ出さない
      var orig = i < def.sections.length ? def.sections[i].tiles : [];
      var tiles = reorder(ns.tiles, hrefOf, cfg.order[ns.id]);
      // 並びを変えた区分・ボタンが出入りした区分では「新しい行から始める（newrow）」を効かせない（指定のペアの行割りは既定の並びにだけ意味がある）
      var changed = tiles.length !== orig.length || tiles.some(function (t, j) { return t !== orig[j]; });
      ns.tiles = !changed ? tiles : tiles.map(function (t) {
        if (!t || !t.newrow) return t;
        var nt = copy(t); delete nt.newrow; return nt;
      });
      out.push(ns);
    });
    return cfg.secs ? reorderAnchored(out, function (s) { return s && typeof s.id === 'string' ? s.id : null; }, cfg.secs) : out;
  }

  function arrange(def, config, role) {
    if (!def || typeof def !== 'object' || !Array.isArray(def.sections)) return def;
    var cfg = clean(config);
    if (!cfg) return def;
    var hide = {};
    if (ROLES.indexOf(role) >= 0) (cfg.hide[role] || []).forEach(function (k) { if (!KEEP[k]) hide[k] = 1; });
    // 使えないアプリのボタンは出さない（本人指示 2026-12-29・管理者は常に全部・使い方は必ず出す）
    if (role === 'office' || role === 'field') (cfg.acc || []).forEach(function (k) { if (!KEEP[k]) hide[k] = 1; });
    var out = copy(def);
    out.sections = layout(def, cfg).map(function (s) {
      if (!s || !Array.isArray(s.tiles)) return s;
      var ns = copy(s);
      ns.tiles = s.tiles.filter(function (t) { return !(t && hide[t.href]); });
      return ns;
    });
    return out;
  }

  /* ── 役割の決まり（2026-10-29 本人承認・メニューの設定では外せない）──
     role: 'admin' | 'office' | 'field' ＝ログインの役割／null ＝ログインしていない／'pending' ＝ログインの記録はあるが役割がまだ分からない
     ・管理者専用（adminOnly）は管理者にだけ出す。ただし soumuToo の印のあるボタン（給与）は、本人の決まりから「出してよい」と確かめられた
       総務の人にも出す（grant＝fetchMenu が su-app-gate.js の grantHrefs で数えたリンク先。無い・確かめられない時は出さない・本人指示 2026-12-31）
     ・事務所専用（ボタンの officeOnly か、区分の officeOnly）は、現場のアカウントと役割が分からない間は出さない
       （現場端末では今までどおり is-field の仕組みでも隠れる。分からない間に出してから消すと、一瞬でも中の名前を見せるため）
     ・使い方・困った時（KEEP）は必ず出す */
  function autoHidden(t, secOfficeOnly, role, grant) {
    if (!t || KEEP[t.href]) return false;
    if (t.adminOnly && role !== 'admin' && !(role === 'office' && t.soumuToo === true && Array.isArray(grant) && grant.indexOf(t.href) >= 0)) return true;
    if ((t.officeOnly || secOfficeOnly) && (role === 'field' || role === 'pending')) return true;
    return false;
  }
  /* 「動作の速さの記録」のリンク（メニューの下の欄・2026-11-14 代表者の決定）を出すか。
     事務所の端末で、事務所・管理者としてログインしている時だけ出す。現場端末（is-field）・現場のアカウント・
     ログインしていない・役割がまだ分からない（'pending'）時は出さない。記録そのもの（su-perf.js）は今までどおり全端末で取る */
  function perfLinkShown(role, fieldDevice) {
    if (fieldDevice) return false;
    return role === 'admin' || role === 'office';
  }
  function roleView(view, role, grant) {
    if (!view || typeof view !== 'object' || !Array.isArray(view.sections)) return view;
    var cut = false;
    var secs = view.sections.map(function (s) {
      if (!s || !Array.isArray(s.tiles)) return s;
      var keep = s.tiles.filter(function (t) { return !autoHidden(t, !!s.officeOnly, role, grant); });
      if (keep.length === s.tiles.length) return s;
      cut = true;
      var ns = copy(s); ns.tiles = keep;
      return ns;
    });
    if (!cut) return view;
    var out = copy(view); out.sections = secs;
    return out;
  }
  /* ── 施設で使うアプリ（2026-11-02・facility-profile.json の apps）──
     ボタンのリンク先 → アプリの id。切り方は接続設定（connection-settings.html の SYSTEMS と csAppUsed_）と同じ:
       ws＝週間計画・ワースケ・シフト（と同じ接続先を使うデイ利用表・訪問の俯瞰）／master＝入居者マスタ・フェイスシート／adm＝入居申込・調整／
       tp＝個別機能訓練計画書／haiben＝排泄ケア記録／weight＝体重管理／msk＝申送ビューア／geno＝ジェノグラム／analyzer＝過去シフト分析
     表に無いボタン（職員マスタ・採用管理・消耗品・ケアログ・厨房・貼り薬・担当者会議・接続設定・使い方など）は絞らない＝出す。
     ★apps を書いていない（null）施設では何も変えない。役割の決まり（roleView）の後に当てる＝メニューの設定では外せない。使い方・困った時（KEEP）は隠さない */
  var APP_OF = {
    'shift-app.html': 'ws', 'work-schedule.html': 'ws', 'care-schedule.html': 'ws', 'visit-overview.html': 'ws', 'daycare-roster.html': 'ws',
    'resident-master.html': 'master', 'resident-master.html?view=bday': 'master', 'facesheet.html': 'master',
    'admission-flow.html': 'adm',
    'training-plan.html': 'tp',
    'https://th-su.github.io/haiben-record/haiben-record.html': 'haiben',
    'weight-record.html': 'weight',
    'moushiokuri-viewer.html': 'msk',
    'genogram.html': 'geno',
    'shift-analyzer.html': 'analyzer'
  };
  function appOf(href) {
    return typeof href === 'string' && Object.prototype.hasOwnProperty.call(APP_OF, href) ? APP_OF[href] : null;
  }
  /* 施設で足したタイル（0167）は、最後のファイル名が表のどれかと同じならそのアプリとして絞る（? や # を付けて絞りを外せないように） */
  var APP_OF_FILE = {};
  Object.keys(APP_OF).forEach(function (k) { var b = baseFile(k); if (b && !APP_OF_FILE[b]) APP_OF_FILE[b] = APP_OF[k]; });
  function appOfTile(t) {
    var id = appOf(t.href);
    if (id == null && t.custom) { var b = baseFile(t.href); if (b && Object.prototype.hasOwnProperty.call(APP_OF_FILE, b)) id = APP_OF_FILE[b]; }
    return id;
  }
  /* apps は id の文字列の配列だけを受け付ける。それ以外（null・壊れた値）は「絞らない」 */
  function appsView(view, apps) {
    if (!Array.isArray(apps) || !apps.every(function (x) { return typeof x === 'string'; })) return view;
    if (!view || typeof view !== 'object' || !Array.isArray(view.sections)) return view;
    var cut = false;
    var secs = view.sections.map(function (s) {
      if (!s || !Array.isArray(s.tiles)) return s;
      var keep = s.tiles.filter(function (t) {
        if (!t || KEEP[t.href]) return true;
        var id = appOfTile(t);
        return id == null || apps.indexOf(id) >= 0;
      });
      if (keep.length === s.tiles.length) return s;
      cut = true;
      var ns = copy(s); ns.tiles = keep;
      return ns;
    });
    if (!cut) return view;
    var out = copy(view); out.sections = secs;
    return out;
  }

  /* ── 施設に無い事業所（2026-12-13 代表者の決定「通所・訪問の無い施設も導入できるようにする」）──
     施設情報の offices に通所が無い施設（SUFacility.has('通所') が false）では、通所だけのボタン（デイ利用表・個別機能訓練計画書・ケアログのデイ）を出さない。
     ボタンが無くなった区分は区分ごと出さない（見出しだけ残さない）。absent が配列でない（読めない・書いていない）時は今までと同じ（同じものを返す）。
     ★施設で足したタイル（0167）も最後のファイル名で当てる（? や # を付けて外せないように）。
     ★訪問の無い施設では「週間計画俯瞰」（開く先が訪問だけの盤面）を消さずに、開く先を全支援の盤面へ替える（鍵は今のまま・2026-12-13 構造の検品） */
  var OFFICE_OF = {
    'daycare-roster.html': '通所', 'training-plan.html': '通所', 'https://th-su.github.io/care-log/#/record/daycare': '通所'
  };
  var OFFICE_OF_FILE = { 'daycare-roster.html': '通所', 'training-plan.html': '通所' };
  function officeOfTile(t) {
    if (!t || typeof t.href !== 'string') return null;
    if (Object.prototype.hasOwnProperty.call(OFFICE_OF, t.href)) return OFFICE_OF[t.href];
    var b = baseFile(t.href);
    return (b && Object.prototype.hasOwnProperty.call(OFFICE_OF_FILE, b)) ? OFFICE_OF_FILE[b] : null;
  }
  function officesView(view, absent) {
    if (!Array.isArray(absent) || !absent.length) return view;
    if (!view || typeof view !== 'object' || !Array.isArray(view.sections)) return view;
    var cut = false, secs = [];
    view.sections.forEach(function (s) {
      if (!s || !Array.isArray(s.tiles)) { secs.push(s); return; }
      var swapped = false;
      var keep = s.tiles.filter(function (t) { var k = officeOfTile(t); return !(k && absent.indexOf(k) >= 0); }).map(function (t) {
        if (t && t.href === 'visit-overview.html' && absent.indexOf('訪問') >= 0) { swapped = true; var nt = copy(t); nt.go = 'support-overview.html'; nt.note = '全支援の週間まとめ'; return nt; }
        return t;
      });
      if (keep.length === s.tiles.length && !swapped) { secs.push(s); return; }
      cut = true;
      if (!keep.length) return;
      var ns = copy(s); ns.tiles = keep; secs.push(ns);
    });
    if (!cut) return view;
    var out = copy(view); out.sections = secs;
    return out;
  }

  /* 画面に出す形＝設定の並び・非表示（arrange）＋役割の決まり＋施設で使うアプリ＋施設に無い事業所。設定が無くても役割の決まりと施設のアプリは効く */
  function view(def, config, role, apps, absent) {
    var v = def;
    try { v = config ? arrange(def, config, role) : def; } catch (e) { v = def; }
    var cc = null; try { cc = config ? clean(config) : null; } catch (e) { cc = null; }
    v = roleView(v, role, cc && cc.grant);
    try { v = appsView(v, apps); } catch (e) { /* 絞れない時は絞らない */ }
    try { return officesView(v, absent); } catch (e) { return v; }
  }

  /* 控えはログインの記録がある時だけ使う（ログアウトした端末で前の人の並びを出さない）。
     ログアウト・ログインのし直しでは login.js が控えを消す（SUMenu.clearCache）。 */
  function readCache() {
    if (!hasLogin()) return null;
    try {
      var c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (!c || typeof c !== 'object' || ROLES.indexOf(c.role) < 0) return null;
      var cfg = clean(c.config);
      if (cfg) delete cfg.grant;   // 総務の「給与」の印は控えから読まない（下の writeCache・別の人や区分を外された人に出さない）
      return { role: c.role, config: cfg };
    } catch (e) { return null; }
  }
  /* 総務の「給与」の印（grant）は端末に残さない（そのページの間のメモリだけ）。控えには誰の物かの印が無く、別の人・区分を外された人に
     ボタンが残るため（本人指示 2026-12-31「メニューにも絶対表示されず」・反証レビュー）。メニューでは確かめが終わってから出る */
  function writeCache(role, config) {
    if (config && config.grant) { config = copy(config); delete config.grant; }
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ role: role, config: config, at: new Date().toISOString() })); } catch (e) { /* 書けなくても動く */ }
  }
  function clearCache() {
    try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* 何もしない */ }
  }

  /* この端末にログインの記録があるか（キーの名前だけを見る。中身は読まない・su-report.js と同じ） */
  function hasLogin() {
    try {
      for (var i = 0; i < localStorage.length; i++) if (/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i) || '')) return true;
    } catch (e) { /* 読めなければ無いものとする */ }
    return false;
  }
  function hasTag(name) {
    var ss = document.getElementsByTagName('script');
    for (var i = 0; i < ss.length; i++) if (String(ss[i].getAttribute('src') || '').split('?')[0].split('/').pop() === name) return true;
    return false;
  }
  function waitFor(test, ms) {
    return new Promise(function (ok, ng) {
      var t0 = Date.now();
      (function poll() { if (test()) ok(); else if (Date.now() - t0 > ms) ng(new Error('待ちきれない')); else setTimeout(poll, 100); })();
    });
  }
  function loadScript(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = src; s.async = false;
      s.onload = function () { ok(); };
      s.onerror = function () { try { s.remove(); } catch (e) { /* 何もしない */ } ng(new Error('読み込めない: ' + src)); };
      document.head.appendChild(s);
    });
  }
  /* su-report.js が同じ部品を読み込み中なら、2本目を入れずに待つ（su-auth.js を二重に動かさない） */
  function loadAuth() {
    if (window.SUAuth) return Promise.resolve();
    if (hasTag('su-auth.js')) return waitFor(function () { return !!window.SUAuth; }, 8000);
    var lib = window.supabase ? Promise.resolve()
      : (hasTag(AUTH_SRC[0]) ? waitFor(function () { return !!window.supabase; }, 8000) : loadScript(AUTH_SRC[0]));
    return lib.then(function () {
      if (window.SUAuth) return null;
      if (hasTag('su-auth.js')) return waitFor(function () { return !!window.SUAuth; }, 8000);
      return loadScript(AUTH_SRC[1]);
    });
  }

  function loadGate() {
    if (window.SUAppGate) return Promise.resolve();
    if (hasTag('su-app-gate.js')) return waitFor(function () { return !!window.SUAppGate; }, 8000);
    return loadScript(GATE_SRC);
  }
  /* 使えないアプリのボタン（リンク先の一覧）を、本人の決まり（app_access_mine・統合 0273）から数える（2026-12-29 本人指示）。
     数えるのは su-app-gate.js の hiddenHrefs（開く時の確かめと同じ計算）。候補は、確かめのあるアプリ・決まりの付いたリンク先・
     メニューの定義（この画面にある時）・施設で足したタイル。答え: { acc: 隠すリンク先, grant: 管理者専用でもこの人に出すリンク先（総務の「給与」・2026-12-31） }／null＝数えられなかった（前の控えのままにする）。
     ★端末に残るのはリンク先の一覧だけ（su_menu_v1 の config.acc）。区分・決まり・氏名は残さない */
  function accHidden(c, role, config) {
    if (role !== 'office' && role !== 'field') return Promise.resolve({ acc: [], grant: [] });
    return Promise.all([Promise.resolve(c.rpc('app_access_mine')), loadGate()]).then(function (x) {
      var r = x[0], G = window.SUAppGate;
      if (!G || typeof G.hiddenHrefs !== 'function') return null;
      if (r && r.error) return r.error.code === 'PGRST202' ? { acc: [], grant: [] } : null;   // 関数がまだ無い＝隠さない
      var d = r && r.data;
      if (!isObj(d) || d.ok !== true || d.role !== role) return null;
      var acc = { rules: d.rules, mine: d.mine, grp: d.grp, grpRules: d.grpRules };
      var hrefs = [];
      function add(h) { if (typeof h === 'string' && KEY_RE.test(h) && hrefs.indexOf(h) < 0) hrefs.push(h); }
      (G.APPS || []).forEach(function (a) { if (!a.op) add(a.href); });
      Object.keys(APP_OF).forEach(add);
      if (isObj(d.grpRules)) Object.keys(d.grpRules).forEach(add);
      if (isObj(d.mine)) Object.keys(d.mine).forEach(add);
      if (config && Array.isArray(config.add)) config.add.forEach(function (t) { add(t && t.href); });
      try {
        var at = document.getElementById('menuDef'), def = at ? JSON.parse(at.textContent) : null;
        if (def && Array.isArray(def.sections)) def.sections.forEach(function (s) { (s && Array.isArray(s.tiles) ? s.tiles : []).forEach(function (t) { add(t && t.href); }); });
      } catch (e) { /* 定義の無い画面は、上の候補だけで数える */ }
      return { acc: G.hiddenHrefs(hrefs, role, acc).filter(function (h) { return !KEEP[h]; }).slice(0, ACC_MAX),
        grant: typeof G.grantHrefs === 'function' ? G.grantHrefs(role, acc) : [] };
    }).catch(function () { return null; });
  }
  /* 設定に、使えないアプリのボタンの一覧を足す（設定が無い施設でも隠せるように、空の設定に足す）。0件の時は鍵を持たない */
  function withAcc(config, acc, grant) {
    var out = config ? copy(config) : null;
    if (out) { delete out.acc; delete out.grant; }
    var g = Array.isArray(grant) && grant.length ? grant : null;
    if ((!acc || !acc.length) && !g) return out;
    out = out || clean({ ver: 1 });
    if (acc && acc.length) out.acc = acc.slice();
    if (g) out.grant = g.slice();
    return out;
  }

  /* 設定を読む。結果: {kind:'ok', role, config} ／ {kind:'out'}（ログインしていない・使えない人）／ {kind:'error'}（確かめられない） */
  function fetchMenu() {
    if (!hasLogin()) return Promise.resolve({ kind: 'out' });
    return loadAuth().then(function () {
      var c = window.SUAuth.client();
      return c.auth.getSession().then(function (g) {
        if (!(g && g.data && g.data.session)) return { kind: g && g.error ? 'error' : 'out' };
        return c.rpc('menu_get').then(function (r) {
          // 42501＝使えない人。PGRST202（関数が無い＝移行 0020 を戻した・まだ流していない）も「設定なし」として既定に戻す
          // （控えを残すと、戻した後も前に隠した並びのまま固まるため・2026-10-23 反証レビュー）
          if (r.error) return { kind: (r.error.code === '42501' || r.error.code === 'PGRST202') ? 'out' : 'error' };
          var d = r.data;
          if (!d || d.ok !== true || ROLES.indexOf(d.role) < 0) return { kind: 'error' };
          var cfg0 = clean(d.config), name = cleanName(d.name);
          return accHidden(c, d.role, cfg0).then(function (x) {
            var acc = x ? x.acc : null;
            if (acc === null) {
              // 数えられなかった時は、同じ役割の前の控えの一覧のまま（一度隠したボタンを、通信の失敗で出さない）。給与は確かめられた時だけ出す（grant は引き継がない）
              var b = readCache();
              acc = b && b.role === d.role && b.config && Array.isArray(b.config.acc) ? b.config.acc : [];
            }
            return { kind: 'ok', role: d.role, config: withAcc(cfg0, acc, x && x.grant), name: name };
          });
        });
      });
    });
  }

  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  /* ログインしている人の表示名（使える人の管理の名前・0167 の menu_get の name）。1〜40字・制御文字なし・前後の空白を除く。
     ★端末（localStorage・sessionStorage）には残さない。メモリだけ（who()）。無い・形が違う時は '' */
  function cleanName(n) {
    if (typeof n !== 'string') return '';
    var t = n.trim();
    return textOk(t, 1, 40) ? t : '';
  }
  var lastWho = { name: '', role: null };
  function who() { return { name: lastWho.name, role: lastWho.role }; }
  /* 帯の文（2026-12-06 本人指示）: 名前がある時「○○でログイン中（管理者）」、無い時は今までの「管理者としてログイン中」 */
  var ROLE_JA = { admin: '管理者', office: '事務所', field: '現場' };
  function bandText(name, role) {
    if (!ROLE_JA[role]) return '';
    var n = cleanName(name);
    return n ? n + 'でログイン中（' + ROLE_JA[role] + '）' : ROLE_JA[role] + 'としてログイン中';
  }

  /* ── 毬の柄（2026-10-26 代表者の決定）── */
  function chooseBall(device, config) {
    if (BALLS.indexOf(device) >= 0) return device;
    return (config && typeof config === 'object' && config.ball === 'asanoha') ? 'asanoha' : 'fuji';
  }
  function getBall() {
    try { var v = localStorage.getItem(BALL_KEY); return BALLS.indexOf(v) >= 0 ? v : null; } catch (e) { return null; }
  }
  /* 施設の既定（ログインして読めた設定の控えだけ。ログインしていない端末は藤の手毬） */
  function cachedConfig() {
    try { var c = readCache(); return c && c.config; } catch (e) { return null; }
  }
  function ball() { return chooseBall(getBall(), cachedConfig()); }
  function setBall(kind) {
    if (BALLS.indexOf(kind) < 0) return false;
    try {
      // 鍵を消すのは施設の既定が分かっている時だけ（ログイン直後・電波が無い間は控えが無く、既定を藤の手毬と決めつけると最後に選んだ柄が残らない）
      var c = cachedConfig();
      if (c && kind === chooseBall(null, c)) localStorage.removeItem(BALL_KEY);
      else localStorage.setItem(BALL_KEY, kind);
      return true;
    } catch (e) { return false; }
  }

  /* ── よく使う（2026-12-08 本人指示）──
     タイルを押した回数を、この端末の中だけで役割ごとに数え、上位 FREQ_N 個を「よく使う」の段としてメニューの先頭に出す。
     ★端末に残すのは鍵 su_menu_freq の { v:1, r:{ admin|office|field: { ボタンの鍵: 回数 } } } だけ（中身なし＝氏名・記録・時刻は持たない）。
       書くのはここの bumpFreq だけ。送らない（この部品は数を通信に載せない・試験 menu_freq_test が確かめる）。
     ★数えるのも出すのも、ログインの役割が admin・office・field と分かっている時だけ（ログインしていない・確かめ中は数えない・出さない＝今の並びのまま）。
     ★管理者は「メニューの設定」で役割ごとに「よく使う」の段を出さない（固定の並びに戻す）にできる。設定の非表示（hide[役割]）に
       予約の鍵 FREQ_OFF を入れる（リンク先になり得ない形＝どのボタンにも当たらない・共通 DB の形の確かめはそのまま通る）。
     ★壊れた控えは空として扱う。保存領域が使えない端末では数えず、段も出さない（メニューは今のまま動く） */
  var FREQ_KEY = 'su_menu_freq';
  var FREQ_OFF = '#freq';
  var FREQ_N = 6;
  var FREQ_MAX_KEYS = 80;    // 役割ごとに覚えるボタンの数の上限（超えたら回数の少ない方から捨てる）
  var FREQ_CAP = 100000;     // 1つの回数の上限（超えそうな時は全部を半分にして順位を保つ）
  function cleanFreq(raw) {
    var out = { v: 1, r: { admin: {}, office: {}, field: {} } };
    if (!isObj(raw) || raw.v !== 1 || !isObj(raw.r)) return out;
    ROLES.forEach(function (role) {
      var m = raw.r[role];
      if (!isObj(m)) return;
      var keys = Object.keys(m).filter(function (k) {
        var n = m[k];
        return KEY_RE.test(k) && k !== FREQ_OFF && typeof n === 'number' && Math.floor(n) === n && n >= 1 && n <= FREQ_CAP;
      });
      if (keys.length > FREQ_MAX_KEYS) keys = keys.sort(function (a, b) { return m[b] - m[a]; }).slice(0, FREQ_MAX_KEYS);
      keys.forEach(function (k) { out.r[role][k] = m[k]; });
    });
    return out;
  }
  function readFreq() {
    try { return cleanFreq(JSON.parse(localStorage.getItem(FREQ_KEY) || 'null')); } catch (e) { return cleanFreq(null); }
  }
  /* 1回足して書く。書けた時だけ true。鍵の形・役割が違う時は何もしない */
  function bumpFreq(role, key) {
    if (ROLES.indexOf(role) < 0 || typeof key !== 'string' || !KEY_RE.test(key) || key === FREQ_OFF) return false;
    try {
      var f = readFreq(), m = f.r[role];
      var n = (m[key] || 0) + 1;
      if (n > FREQ_CAP) { Object.keys(m).forEach(function (k) { m[k] = Math.max(1, Math.floor(m[k] / 2)); }); n = (m[key] || 0) + 1; }
      m[key] = n;
      var keys = Object.keys(m);
      if (keys.length > FREQ_MAX_KEYS) {
        // 今押したボタンは残し、ほかで回数の少ない方から捨てる
        keys.filter(function (k) { return k !== key; }).sort(function (a, b) { return m[a] - m[b]; })
          .slice(0, keys.length - FREQ_MAX_KEYS).forEach(function (k) { delete m[k]; });
      }
      localStorage.setItem(FREQ_KEY, JSON.stringify(f));
      return true;
    } catch (e) { return false; }
  }
  /* この役割で「よく使う」の段を出すか（役割が分かっていて、管理者が固定の並びにしていない時）。config は生の設定でも clean 済みでもよい */
  function freqOn(config, role) {
    if (ROLES.indexOf(role) < 0) return false;
    var c = null;
    try { c = config ? clean(config) : null; } catch (e) { c = null; }
    return !(c && Array.isArray(c.hide[role]) && c.hide[role].indexOf(FREQ_OFF) >= 0);
  }
  /* 純関数: 画面に出す形（view を通した後）と回数の表から、上位 n 個のタイルの写しを返す（無ければ []）。
     ・使い方・困った時の区分（sec-help）と KEEP のボタンは入れない／回数0は入れない／同じ鍵は1つだけ
     ・同数は画面の並び順（上の区分・左のボタンが先）
     ・事務所専用の区分の中のボタンは写しにも officeOnly を付ける（写しが現場端末に出ないように）。現場端末（field=true）では事務所専用を選ばない
     ・写しに newrow・due 以外の組み立ての印は変えない（newrow は外す）。元の区分の id を srcSec に持たせる */
  function freqPick(view, counts, n, field) {
    var out = [];
    if (!view || !Array.isArray(view.sections) || !isObj(counts)) return out;
    var lim = typeof n === 'number' && n > 0 ? Math.floor(n) : FREQ_N;
    var cand = [], seen = {}, pos = 0;
    view.sections.forEach(function (s) {
      if (!s || !Array.isArray(s.tiles) || s.id === 'sec-help') return;
      s.tiles.forEach(function (t) {
        pos++;
        if (!t || typeof t.href !== 'string' || KEEP[t.href] || seen[t.href]) return;
        var c = Object.prototype.hasOwnProperty.call(counts, t.href) ? counts[t.href] : 0;
        if (typeof c !== 'number' || !(c >= 1)) return;
        var office = !!(t.officeOnly || s.officeOnly);
        if (office && field) return;
        seen[t.href] = 1;
        var nt = copy(t);
        delete nt.newrow;
        if (office) nt.officeOnly = true;
        nt.srcSec = s.id;   // 写しの元の区分（設定の区分の写しは絵の地を無地のままにするため）
        cand.push({ t: nt, c: c, p: pos });
      });
    });
    cand.sort(function (a, b) { return b.c - a.c || a.p - b.p; });
    cand.slice(0, lim).forEach(function (x) { out.push(x.t); });
    return out;
  }

  /* ── 今日やることの札の出た回数・押された回数（2026-12-12 本人指示・しきい値と日数の扱いは仮置き）──
     メニューの先頭の「今日やること」の帯で、札（タイルの期限の控えの名前＝data-due）ごとに、帯に出た回数と帯から押された回数を、
     この端末の中だけで役割ごとに日ごとに数える。
     ★端末に残すのは鍵 su_menu_today の { v:1, r:{ admin|office|field: { 控えの名前: { 'YYYY-MM-DD': [出た, 押された] } } } } だけ
       （氏名・札の文・時刻は持たない）。書くのはここの bumpToday だけ。送らない。30日より前の日は書く時に捨てる。
     ★管理者は「メニューの設定」で役割ごとに「押された割合が10%を下回る札を『ほか』にまとめる」を選べる。
       設定の非表示（hide[役割]）に予約の鍵 TODAY_LOW を入れる（よく使うの '#freq' と同じ形・共通 DB の形は変えない）。
     ★割合で決めるのは30日に TODAY_MIN 回以上出た札だけ（出た回数が少ないうちは決めない）。赤の札はまとめない（index.html が決める） */
  var TODAY_KEY = 'su_menu_today';
  var TODAY_LOW = '#todaylow';
  var TODAY_DAYS = 30;
  var TODAY_MIN = 10;
  var TODAY_RATE = 0.1;
  var TODAY_MAX_KEYS = 40;
  var DUE_RE = /^[a-z0-9_]{1,40}$/;
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  function dayStr(d) {
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  /* today（YYYY-MM-DD）を含めて30日の最初の日 */
  function todayFrom(today) {
    var m = DAY_RE.test(today || '') ? today.split('-') : null;
    if (!m) return '9999-99-99';
    var d = new Date(+m[0], +m[1] - 1, +m[2]);
    d.setDate(d.getDate() - (TODAY_DAYS - 1));
    return dayStr(d);
  }
  function okPair(v) {
    return Array.isArray(v) && v.length === 2 && v.every(function (n) { return typeof n === 'number' && Math.floor(n) === n && n >= 0 && n <= FREQ_CAP; }) && v[1] <= v[0];
  }
  /* 壊れた所を捨てる。today があれば30日より前の日も捨てる */
  function cleanToday(raw, today) {
    var out = { v: 1, r: { admin: {}, office: {}, field: {} } };
    if (!isObj(raw) || raw.v !== 1 || !isObj(raw.r)) return out;
    var from = today ? todayFrom(today) : '';
    ROLES.forEach(function (role) {
      var m = raw.r[role];
      if (!isObj(m)) return;
      Object.keys(m).forEach(function (k) {
        if (!DUE_RE.test(k) || !isObj(m[k])) return;
        var days = {};
        Object.keys(m[k]).forEach(function (d) { if (DAY_RE.test(d) && (!from || d >= from) && okPair(m[k][d])) days[d] = m[k][d].slice(); });
        if (Object.keys(days).length) out.r[role][k] = days;
      });
      var keys = Object.keys(out.r[role]);
      if (keys.length > TODAY_MAX_KEYS) keys.sort().slice(TODAY_MAX_KEYS).forEach(function (k) { delete out.r[role][k]; });
    });
    return out;
  }
  function readToday(today) {
    try { return cleanToday(JSON.parse(localStorage.getItem(TODAY_KEY) || 'null'), today || dayStr(new Date())); } catch (e) { return cleanToday(null); }
  }
  /* kind は 'shown'（帯に出た）か 'click'（帯から押された）。書けた時だけ true */
  function bumpToday(role, key, kind, today) {
    if (ROLES.indexOf(role) < 0 || typeof key !== 'string' || !DUE_RE.test(key) || (kind !== 'shown' && kind !== 'click')) return false;
    try {
      var d = DAY_RE.test(today || '') ? today : dayStr(new Date());
      var f = readToday(d), m = f.r[role];
      if (!m[key] && Object.keys(m).length >= TODAY_MAX_KEYS) return false;
      var p = (m[key] = m[key] || {})[d] || [0, 0];
      if (kind === 'shown') p[0] = Math.min(FREQ_CAP, p[0] + 1);
      else { p[1] = Math.min(FREQ_CAP, p[1] + 1); if (p[1] > p[0]) p[0] = p[1]; }
      m[key][d] = p;
      localStorage.setItem(TODAY_KEY, JSON.stringify(f));
      return true;
    } catch (e) { return false; }
  }
  /* 純関数: 1つの役割の表から30日分を札ごとに合計する。{ 控えの名前: { shown, click, rate（出た回数が0なら null）, low } } */
  function todayRates(m, today) {
    var out = {}, from = todayFrom(today);
    if (!isObj(m)) return out;
    Object.keys(m).forEach(function (k) {
      if (!DUE_RE.test(k) || !isObj(m[k])) return;
      var s = 0, c = 0;
      Object.keys(m[k]).forEach(function (d) { if (DAY_RE.test(d) && d >= from && d <= today && okPair(m[k][d])) { s += m[k][d][0]; c += m[k][d][1]; } });
      if (!s && !c) return;
      var rate = s ? c / s : null;
      out[k] = { shown: s, click: c, rate: rate, low: s >= TODAY_MIN && rate !== null && rate < TODAY_RATE };
    });
    return out;
  }
  /* この役割で、押されることの少ない札を「ほか」にまとめるか（管理者が選んだ時だけ・既定はまとめない） */
  function todayLowOn(config, role) {
    if (ROLES.indexOf(role) < 0) return false;
    var c = null;
    try { c = config ? clean(config) : null; } catch (e) { c = null; }
    return !!(c && Array.isArray(c.hide[role]) && c.hide[role].indexOf(TODAY_LOW) >= 0);
  }

  /* onDone(kind) は結果が出た時に毎回呼ぶ（'ok'・'out'・'error'。役割が分からない間の画面を、結果に合わせて組み直すため） */
  function startSync(onChange, onDone) {
    if (typeof Promise === 'undefined') return;
    function done(kind) {
      try { if (typeof onDone === 'function') onDone(kind, who()); }
      catch (e) { try { if (window.SUErrors) window.SUErrors.report('メニュー', e, 'su-menu.js'); } catch (e2) { /* 何もしない */ } }
    }
    var granted = false;   // いま総務の「給与」を出しているか（出したまま確かめ直した時は、必ず描き直す）
    function run() {
      var before = readCache(), had = granted;
      granted = false;
      var t = new Promise(function (ok) { setTimeout(function () { ok({ kind: 'error' }); }, 15000); });
      Promise.race([fetchMenu(), t]).catch(function () { return { kind: 'error' }; }).then(function (r) {
        try {
          lastWho = (r && r.kind === 'ok') ? { name: r.name || '', role: r.role } : { name: '', role: null };
          if (r.kind === 'ok') {
            writeCache(r.role, r.config);
            granted = !!(r.config && r.config.grant);
            if (had || !before || before.role !== r.role || !same(before.config, r.config)) onChange(r.config, r.role);
          } else if (r.kind === 'out') {
            // ログインしていない・使えない人は既定のメニュー（控えも消す＝前の人の並びを残さない）
            clearCache();
            if (before || had) onChange(null, null);
          } else if (had) {
            onChange(before ? before.config : null, before ? before.role : 'pending');   // 確かめ直せない時は「給与」を引っ込める
          }
          // 確かめられない（通信できない・関数がまだ無い）時は、今出している控え（または既定）のまま
        } catch (e) {
          try { if (window.SUErrors) window.SUErrors.report('メニュー', e, 'su-menu.js'); } catch (e2) { /* 何もしない */ }
        }
        done(r && r.kind);
      });
    }
    if (document.readyState === 'complete') run();
    else window.addEventListener('load', run);
    // 「戻る」でそのまま戻った時（bfcache）は load が来ないので、その時だけ読み直す（ログアウトの後に戻った時に前の並びを残さない）
    window.addEventListener('pageshow', function (e) { if (e.persisted) run(); });
  }

  window.SUMenu = { withAcc: withAcc, arrange: arrange, view: view, roleView: roleView, autoHidden: autoHidden, perfLinkShown: perfLinkShown, appsView: appsView, officesView: officesView, appOf: appOf, layout: layout, clean: clean, readCache: readCache, clearCache: clearCache, startSync: startSync, ROLES: ROLES, KEEP: KEEP,
    ball: ball, getBall: getBall, setBall: setBall, chooseBall: chooseBall, BALLS: BALLS.slice(),
    // 写しが止まっている時の札（su-sync-stale.js・2026-10-26 本人指示）が、同じログインの部品を二重に読み込まないために使う
    hasLogin: hasLogin, loadAuth: loadAuth,
    // 施設で足したタイル（0167）とログインの表示名（2026-12-06 本人指示）
    tileHrefOk: tileHrefOk, baseFile: baseFile, ADD_MAX: ADD_MAX, who: who, bandText: bandText, cleanName: cleanName,
    // よく使う（2026-12-08 本人指示）。数は端末の中だけ（送らない）
    readFreq: readFreq, bumpFreq: bumpFreq, cleanFreq: cleanFreq, freqOn: freqOn, freqPick: freqPick, FREQ_OFF: FREQ_OFF, FREQ_N: FREQ_N,
    // 今日やることの札の出た回数・押された回数（2026-12-12 本人指示）。数は端末の中だけ（送らない）
    readToday: readToday, bumpToday: bumpToday, cleanToday: cleanToday, todayRates: todayRates, todayLowOn: todayLowOn, dayStr: dayStr,
    TODAY_LOW: TODAY_LOW, TODAY_MIN: TODAY_MIN, TODAY_RATE: TODAY_RATE, TODAY_DAYS: TODAY_DAYS };
})();
