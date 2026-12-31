/*
 * menu-settings.js — メニューの設定（menu-settings.html）の動き（2026-10-23 代表者の決定）。
 * 書けるかどうかはデータベース（menu_put・管理者＋2段階認証だけ）が決める。この画面は見せ方を整えるだけ。
 * ボタンの一覧は index.html の中の定義（#menuDef）を読む。並べ替え・非表示の当て方は su-menu.js（メニューと同じ部品）。
 * 区分の作成・名前と絵文字の変更・削除・ボタンを別の区分へ移す（2026-10-26 本人指示）。保存には移行 0023 が要る。
 *   0023 の前でも、区分に触らない変更（並び・非表示）は今までどおり保存できる（sdef・gone・mv は空なら設定に書かない）。
 * メニューの毬の柄（施設の既定・2026-10-26 代表者の決定）。保存には移行 0025 が要る。
 *   画面の中では柄を持っておき（toModel で読む）、保存の時は麻の葉の時だけ ball:'asanoha' を書く（藤の手毬は書かない＝無い時は藤の手毬・2026-11-10 本人指示）。
 *   菊かがりは施設の既定に選べない（データベースが受け付けるのは麻の葉だけ）。各端末で毬を押して選ぶ。
 *   麻の葉にした後でほかの設定だけ直して保存しても、柄は消えない。0025 の前でも藤の手毬のままなら今までどおり保存できる。
 * よく使う（2026-12-08 本人指示）。役割ごとのチェックを外すと、その役割の非表示（hide）に予約の鍵 SUMenu.FREQ_OFF（'#freq'）を書く＝
 *   その役割のメニューは「よく使う」の段を出さず固定の並びだけになる。データベースの形はそのまま（hide の鍵の形に合う）。
 * 施設で足したタイル（2026-12-06 本人指示・移行 0167）。公開のコード（index.html）には既定の並びだけを置き、施設ごとのタイルは
 *   ここで足して共通 DB の施設ごとの設定（add）にだけ置く。並べ替え・非表示・区分の移動は既定のタイルと同じに効く。
 *   データベースが受け付ける印（menu_get の addOk）がある時だけ「タイルを足す」を出し、保存に add を書く（[] も書く＝消せる）。
 *   印が無い（0167 の前の）データベースでは add を書かない（今までどおり保存できる）。
 *   リンク先は「https:// で始まる住所」か「同じサイトの 名前.html」だけ（su-menu.js の tileHrefOk・データベースも同じ規則）。
 *   同じサイトの画面が最初からあるボタンと同じファイルなら、そのボタンの「現場に出さない」「管理者だけ」を引き継ぐ（外せない）。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ROLES = [['admin', '管理者'], ['office', '事務所'], ['field', '現場']];
  var def = null;          // index.html の定義
  var model = null;        // { secs:[{id, mk, title, officeOnly, custom, tiles:[tile…]}], hide:{admin:{href:1}…}, ball:'fuji'|'asanoha' }
  var defSec = {};         // 最初からある区分 id → {mk, title, officeOnly}
  var homeOf = {};         // ボタンの鍵 → 既定の区分 id
  var editing = null;      // 名前を変えている区分の id
  var MAX_SECS = 30;
  var baseline = '';       // 読んだ時（保存した時）の設定の JSON。変更の有無を見る
  var updatedAt = null;    // 読んだ時の保存日時（menu_put に返す＝他の画面の保存を消さない）
  var busy = false;
  var addOk = false;       // データベースが施設で足したタイル（add・0167）を受け付けるか（menu_get の addOk）
  var custom = {};         // 足したタイルの鍵（href）→ {href, nm, ic, note, officeOnly}（管理者が付けた分だけ。引き継いだ印は持たない）
  var tileEdit = null;     // 直している足したタイルの鍵（null は新しく足す）
  // 「タイルを足す」の欄に入れかけた文字（メモリだけ）。一覧の操作で欄を描き直しても消さない（反証レビュー 2026-12-06）
  var addDraft = null;
  function clearDraft() { addDraft = null; }

  function msg(text, kind) {
    var m = $('msg');
    m.className = 'msg ' + (kind || 'ng');
    m.textContent = text || '';
    if (text) m.scrollIntoView({ block: 'nearest' });
  }
  function view(name) {
    $('v-loading').hidden = name !== 'loading';
    $('v-gate').hidden = name !== 'gate';
    $('v-admin').hidden = name !== 'admin';
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function friendly(err) {
    var code = err && err.code;
    var m = String(err && err.message || err || '');
    if (code === '42501' || /permission denied/i.test(m)) return 'この操作をする権限がありません。管理者として2段階認証まで済んでいるか確かめてください。';
    if (code === 'PGRST202' || /menu_(get|put)/.test(m)) return 'データベースにメニューの設定の仕組みがまだありません（移行 0020 の適用が必要です）。';
    if (/failed to fetch|network|load failed/i.test(m)) return '通信できませんでした。電波・Wi-Fi を確かめてから、もう一度試してください。';
    return m || 'うまくいきませんでした。';
  }
  var ERR = {
    conflict: 'ほかの画面で先に保存されていました。画面を読み直してから、もう一度変えてください。',
    badshape: '設定の形が正しくありません。', badver: '設定の形が正しくありません。', badorder: '並びの形が正しくありません。',
    badhide: '表示の設定の形が正しくありません。', badsecs: '区分の並びの形が正しくありません。',
    badkey: 'ボタンのリンク先に使えない文字があります。', toolarge: '設定が大きすぎます。',
    badsdef: '区分の名前・絵文字の形が正しくありません（名前は1〜20字・絵文字は8字まで）。', badgone: '消した区分の形が正しくありません。',
    badmv: 'ボタンの移し先の形が正しくありません。',
    badball: 'メニューの毬の柄の形が正しくありません。「藤の手毬」か「麻の葉」を選び直してから、もう一度保存してください。',
    badadd: '足したタイルの形が正しくありません（名前は1〜20字・絵文字は8字まで・説明は40字まで・30個まで）。',
    badhref: '足したタイルのリンク先が正しくありません。「https://」で始まる住所か、この介護ツールの画面（〇〇.html）を入れてください。',
    dupadd: '同じリンク先のタイルが2つあります。どちらかを消してから保存してください。'
  };
  var NEED_0025 = 'メニューの毬の柄を「麻の葉」にして保存するには、データベースの更新（移行 0025）が必要です。毬の柄を「藤の手毬」に戻すと、ほかの変更は保存できます。';
  var NEED_0167 = 'タイルを足すには、データベースの更新（移行 0167）が必要です。画面を読み直してから、もう一度試してください。';
  var NEED_0023 = '区分の追加・名前の変更・削除・ボタンの移動を保存するには、データベースの更新（移行 0023）が必要です。区分を変えた設定が残っている間は、並び・表示の変更も保存できません。その時は区分の変更を元に戻すか、「既定に戻す」を押してください。';

  // ── 定義を読む（index.html の中の JSON。定義の正本は1つ）──
  async function loadDef() {
    var r = await fetch('index.html', { cache: 'no-store' });
    if (!r.ok) throw new Error('メニューの定義を読めませんでした（HTTP ' + r.status + '）。');
    var doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    var j = JSON.parse(doc.getElementById('menuDef').textContent);
    if (!j || !Array.isArray(j.sections)) throw new Error('メニューの定義の形が違います。');
    defSec = {}; homeOf = {};
    j.sections.forEach(function (s) {
      if (!s || typeof s.id !== 'string' || !Array.isArray(s.tiles)) return;
      defSec[s.id] = { mk: s.mk || '', title: s.title || s.id, officeOnly: !!s.officeOnly };
      s.tiles.forEach(function (t) { if (t && typeof t.href === 'string' && !(t.href in homeOf)) homeOf[t.href] = s.id; });
    });
    return j;
  }

  // 定義＋保存済みの設定 → 画面で動かす形（配置は su-menu.js の layout と同じ規則＝メニューと同じ。非表示は役割ごとに持つ）
  function toModel(cfg) {
    var c = SUMenu.clean(cfg) || SUMenu.clean({ ver: 1 });
    custom = {};
    (c.add || []).forEach(function (a) { custom[a.href] = { href: a.href, nm: a.nm, ic: a.ic || '', note: a.note || '', officeOnly: !!a.officeOnly }; });
    var hide = {};
    ROLES.forEach(function (r) {
      hide[r[0]] = {};
      (c.hide[r[0]] || []).forEach(function (k) { if (!SUMenu.KEEP[k]) hide[r[0]][k] = 1; });
    });
    return {
      secs: SUMenu.layout(def, c).filter(function (s) { return s && typeof s.id === 'string' && Array.isArray(s.tiles); }).map(function (s) {
        return { id: s.id, mk: s.mk || '', title: s.title || s.id, officeOnly: !!s.officeOnly, custom: !defSec[s.id],
                 tiles: s.tiles.filter(function (t) { return t && typeof t.href === 'string' && t.href; }) };
      }),
      hide: hide,
      ball: c.ball === 'asanoha' ? 'asanoha' : 'fuji'
    };
  }
  // 画面の形 → 保存する設定（並びは全部書く。後から足したボタンは載らない＝メニューでは区分の末尾・全員に出る）
  // 区分の名前（sdef）・消した区分（gone）・移し先（mv）は、ある時だけ書く（移行 0023 の前でも並び・非表示を保存できるように）
  function toConfig() {
    var order = {}, hide = {}, sdef = {}, mv = {}, gone = [], here = {};
    model.secs.forEach(function (s) {
      here[s.id] = 1;
      order[s.id] = s.tiles.map(function (t) { return t.href; });
      var d = defSec[s.id];
      if (!d || d.mk !== s.mk || d.title !== s.title) sdef[s.id] = { mk: s.mk, title: s.title };
      s.tiles.forEach(function (t) { if (homeOf[t.href] && homeOf[t.href] !== s.id) mv[t.href] = s.id; });
    });
    Object.keys(defSec).forEach(function (id) { if (!here[id]) gone.push(id); });
    ROLES.forEach(function (r) {
      var list = [];
      model.secs.forEach(function (s) { s.tiles.forEach(function (t) { if (model.hide[r[0]][t.href]) list.push(t.href); }); });
      // よく使うを出さない役割（固定の並び）は予約の鍵を持ち回る（ボタンではないので上の一覧には出ない・2026-12-08 本人指示）
      if (model.hide[r[0]][SUMenu.FREQ_OFF]) list.push(SUMenu.FREQ_OFF);
      // 今日やることの押されることの少ない札を「ほか」にまとめる役割も予約の鍵を持ち回る（2026-12-12 本人指示）
      if (model.hide[r[0]][SUMenu.TODAY_LOW]) list.push(SUMenu.TODAY_LOW);
      hide[r[0]] = list;
    });
    var cfg = { ver: 1, secs: model.secs.map(function (s) { return s.id; }), order: order, hide: hide };
    if (Object.keys(sdef).length) cfg.sdef = sdef;
    if (gone.length) cfg.gone = gone;
    if (Object.keys(mv).length) cfg.mv = mv;
    if (model.ball === 'asanoha') cfg.ball = 'asanoha';   // 藤の手毬は書かない（無い＝藤の手毬・0025 の前でも保存できる）
    // 施設で足したタイル（0167）。受け付けるデータベースでは、無い時も [] を書く（消したことを伝える）。置き先は今いる区分
    if (addOk) {
      var add = [];
      model.secs.forEach(function (s) {
        s.tiles.forEach(function (t) {
          var c = t && custom[t.href];
          if (!c || !t.custom) return;
          var o = { href: c.href, nm: c.nm, sec: s.id };
          if (c.ic) o.ic = c.ic;
          if (c.note) o.note = c.note;
          if (c.officeOnly) o.officeOnly = true;
          add.push(o);
        });
      });
      cfg.add = add;
    }
    return cfg;
  }
  function needs0023(cfg) { return !!(cfg && (cfg.sdef || cfg.gone || cfg.mv)); }
  // 区分の名前・絵文字の形（データベースの検査と同じ: 名前1〜20字・絵文字8字まで・制御文字なし。字数はコードポイントで数える）
  function textLen(t) { return Array.from(String(t)).length; }
  function badText(t) { return /[\u0000-\u001f\u007f-\u009f]/.test(t); }
  function newSecId() {
    var id;
    do { id = 'c-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); }
    while (model.secs.some(function (s) { return s.id === id; }) || defSec[id]);
    return id;
  }
  // この区分にボタンが残っている時は消せない（消すとボタンがメニューから消えるため。先に別の区分へ移す）
  function removeSec(si) {
    var s = model.secs[si];
    if (s.tiles.length) return;
    if (!confirm('区分「' + label(s.title) + '」を消しますか？\n\n「保存する」を押すまでは、各端末のメニューは変わりません。')) return;
    model.secs.splice(si, 1);
    if (editing === s.id) editing = null;
    var next = model.secs[Math.min(si, model.secs.length - 1)];
    render(next ? 'sec:' + next.id + ':edit' : 'add');
  }
  function moveTile(fromSi, ti, toId) {
    var from = model.secs[fromSi], to = null;
    model.secs.forEach(function (s) { if (s.id === toId) to = s; });
    if (!to || to === from) return;
    var t = from.tiles.splice(ti, 1)[0];
    to.tiles.push(t);
    render('move:' + t.href);   // 手元（キーボードの位置）は移した先の区分の欄へ付いていく＝画面もそこへ動く
  }
  // ボタンが現場端末で出ないか（ボタン自身・既定の区分・今の区分のどれかが事務所専用なら出ない＝メニューと同じ）
  function officeOnlyTile(t, s) {
    var home = defSec[homeOf[t.href]];
    return !!(t.officeOnly || (home && home.officeOnly) || s.officeOnly);
  }
  function dirty() { return JSON.stringify(toConfig()) !== baseline; }
  function refreshState() {
    var d = dirty();
    $('b-save').disabled = busy || !d;
    $('b-undo').disabled = busy || !d;
    $('b-reset').disabled = busy;
    $('state').textContent = d ? '保存していない変更があります。「保存する」を押すと各端末のメニューに反映されます。'
                               : 'まだ保存していない変更はありません。';
  }

  function moveBtn(label, dir, disabled, onClick, focusKey) {
    var b = el('button', 'btn sm mv', dir < 0 ? '↑' : '↓');
    b.type = 'button';
    b.setAttribute('aria-label', label + ' を' + (dir < 0 ? '上' : '下') + 'へ');
    b.setAttribute('data-focus', focusKey + (dir < 0 ? ':up' : ':down'));
    b.disabled = disabled || busy;
    b.addEventListener('click', onClick);
    return b;
  }
  // 名前の {{通所}} などを施設情報の事業所名に（メニューと同じ・読めない時は一般名）
  function label(t) {
    var s = String(t || '');
    try { if (window.SUFacility && SUFacility.fill) return SUFacility.fill(s); } catch (e) { /* 一般名のまま */ }
    return s.replace(/\{\{(施設名|施設|訪問|通所)\}\}/g, function (a, k) { return { '施設名': '施設', '施設': '施設', '訪問': '訪問介護', '通所': '通所介護' }[k]; });
  }
  function swap(arr, i, j) { var x = arr[i]; arr[i] = arr[j]; arr[j] = x; }

  // 区分の名前・絵文字を変える欄（「決める」で画面の中だけ変わる。各端末へは「保存する」で届く）
  function editForm(s) {
    var f = el('div', 'ms-edit');
    var d = defSec[s.id];
    var lt = el('label', 'ms-field');
    lt.appendChild(el('span', null, '名前（20字まで）'));
    var it = document.createElement('input');
    it.type = 'text'; it.value = label(s.title); it.maxLength = 40; it.autocomplete = 'off';
    it.setAttribute('data-focus', 'sec:' + s.id + ':title');
    lt.appendChild(it);
    var lm = el('label', 'ms-field mk');
    lm.appendChild(el('span', null, '絵文字（なくてもよい）'));
    var im = document.createElement('input');
    im.type = 'text'; im.value = s.mk || ''; im.maxLength = 16; im.autocomplete = 'off';
    lm.appendChild(im);
    var err = el('p', 'ms-err');
    err.setAttribute('role', 'alert');
    var acts = el('div', 'acts');
    var ok = el('button', 'btn pri sm', '決める');
    ok.type = 'button';
    ok.disabled = busy;   // 保存の返事を待つ間は決めさせない（返事の後の描き直しで黙って捨てられるため・反証レビュー 2026-12-07）
    ok.addEventListener('click', function () {
      if (busy) return;
      var title = it.value.trim(), mk = im.value.trim();
      if (!title) { err.textContent = '名前を入れてください。'; it.focus(); return; }
      if (textLen(title) > 20 || badText(title)) { err.textContent = '名前は20字までにしてください（改行などは使えません）。'; it.focus(); return; }
      if (textLen(mk) > 8 || badText(mk)) { err.textContent = '絵文字は8字までにしてください。'; im.focus(); return; }
      // 名前を変えていない時は今の書き方（{{通所}} など）のまま。最初からある区分で既定と同じ名前を入れた時は既定の書き方に戻す＝上書きしない
      if (title !== label(s.title)) s.title = (d && title === label(d.title)) ? d.title : title;
      else if (textLen(s.title) > 20) s.title = title;
      s.mk = mk;
      editing = null;
      render('sec:' + s.id + ':edit');
    });
    var ng = el('button', 'btn sm', 'やめる');
    ng.type = 'button';
    ng.addEventListener('click', function () { editing = null; render('sec:' + s.id + ':edit'); });
    acts.appendChild(ok); acts.appendChild(ng);
    if (d && (d.title !== s.title || d.mk !== s.mk)) {
      var rb = el('button', 'btn sm', '最初の名前に戻す');
      rb.type = 'button';
      rb.addEventListener('click', function () { s.title = d.title; s.mk = d.mk; editing = null; render('sec:' + s.id + ':edit'); });
      acts.appendChild(rb);
    }
    [it, im].forEach(function (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok.click(); }
        if (e.key === 'Escape') { e.preventDefault(); ng.click(); }
      });
    });
    f.appendChild(lt); f.appendChild(lm); f.appendChild(err); f.appendChild(acts);
    return f;
  }

  // ── 施設で足したタイル（0167）──
  function customCount() { return Object.keys(custom).length; }
  function allHrefs() {
    var h = {};
    model.secs.forEach(function (s) { s.tiles.forEach(function (t) { if (t && typeof t.href === 'string') h[t.href] = 1; }); });
    Object.keys(homeOf).forEach(function (k) { h[k] = 1; });
    return h;
  }
  /* 足したタイルを画面で動かす形にする（引き継ぐ印・別サイトの印はメニューと同じ部品で決める） */
  function makeTile(c, secId) {
    var tmp = SUMenu.layout(def, SUMenu.clean({ ver: 1, add: [{ href: c.href, nm: c.nm, ic: c.ic, note: c.note, sec: secId, officeOnly: c.officeOnly }] }));
    var hit = null;
    tmp.forEach(function (s) { if (s && Array.isArray(s.tiles)) s.tiles.forEach(function (t) { if (t && t.href === c.href && t.custom) hit = t; }); });
    return hit;
  }
  function removeCustom(href) {
    var c = custom[href];
    if (!c) return;
    if (!confirm('足したタイル「' + c.nm + '」を消しますか？\n\n消すと、すぐに保存して各端末のメニューから消えます。')) return;
    var other = otherDirty([href]);
    delete custom[href];
    model.secs.forEach(function (s) { s.tiles = s.tiles.filter(function (t) { return !(t && t.custom && t.href === href); }); });
    ROLES.forEach(function (r) { delete model.hide[r[0]][href]; });
    if (tileEdit === href) { tileEdit = null; clearDraft(); }
    render('addtile');
    // 足す・直すと同じく、消したらすぐ保存する（「保存する」を押し忘れて各端末に届かなかった・2026-12-07 本人指示）
    // 保存に失敗して未保存だったタイルを消した時など、保存されている設定と同じになったら送らない
    if (!dirty()) { msg('足したタイル「' + c.nm + '」を消しました（保存されている設定と同じです）。', 'ok'); return; }
    save(toConfig(), '足したタイル「' + c.nm + '」を消して保存しました。' + savedTail(other), { keep: true, focus: 'addtile' });
  }
  // このタイル（リンク先）のほかに、保存していない変更があるか（足す・直す・消すのすぐ保存の知らせに使う）
  function stripHrefs(cfg, hrefs) {
    var o = JSON.parse(JSON.stringify(cfg || {}));
    var drop = function (h) { return hrefs.indexOf(h) >= 0; };
    if (o.order) Object.keys(o.order).forEach(function (k) { if (Array.isArray(o.order[k])) o.order[k] = o.order[k].filter(function (h) { return !drop(h); }); });
    if (o.hide) Object.keys(o.hide).forEach(function (k) { if (Array.isArray(o.hide[k])) o.hide[k] = o.hide[k].filter(function (h) { return !drop(h); }); });
    if (Array.isArray(o.add)) o.add = o.add.filter(function (a) { return !(a && drop(a.href)); });
    return JSON.stringify(o);
  }
  function otherDirty(hrefs) {
    try { return stripHrefs(toConfig(), hrefs) !== stripHrefs(JSON.parse(baseline), hrefs); } catch (e) { return dirty(); }
  }
  // すぐ保存した時の知らせの後ろ（ほかに保存していない変更があった時は、一緒に保存したことを書く）
  function savedTail(other) {
    return (other ? 'ほかの保存していない変更も一緒に保存しました。' : '') + '各端末でメニューを開き直すと反映されます。';
  }
  function openTileForm(href) {
    tileEdit = href;
    clearDraft();
    drawAddCard();
    var card = $('add-card');
    if (card) card.scrollIntoView({ block: 'nearest' });
    var f = card && card.querySelector('input');
    if (f) f.focus();
  }
  function field(lbText, value, max, focusKey, cls) {
    var lb = el('label', 'ms-field' + (cls ? ' ' + cls : ''));
    lb.appendChild(el('span', null, lbText));
    var inp = document.createElement('input');
    inp.type = 'text'; inp.value = value || ''; inp.maxLength = max; inp.autocomplete = 'off';
    if (focusKey) inp.setAttribute('data-focus', focusKey);
    lb.appendChild(inp);
    return { lb: lb, inp: inp };
  }
  function drawAddCard() {
    var card = $('add-card');
    if (!card) return;
    card.hidden = !addOk || !model;
    if (card.hidden) return;
    var box = $('add-form');
    var c = tileEdit ? custom[tileEdit] : null;
    if (tileEdit && !c) tileEdit = null;
    var curSec = null;
    if (c) model.secs.forEach(function (s) { s.tiles.forEach(function (t) { if (t && t.custom && t.href === c.href) curSec = s.id; }); });
    $('add-h').textContent = c ? '足したタイルを直す' : 'タイルを足す';
    var f = el('div', 'ms-edit ms-tile-form');
    var nm = field('名前（20字まで）', c ? c.nm : '', 40, 'addtile');
    var ic = field('絵文字（なくてもよい）', c ? c.ic : '', 16, null, 'mk');
    var hr = field('リンク先（https:// で始まる住所か、〇〇.html）', c ? c.href : '', 200, null, 'href');
    hr.inp.inputMode = 'url'; hr.inp.spellcheck = false; hr.inp.setAttribute('autocapitalize', 'off');
    var nt = field('説明（40字まで・なくてもよい）', c ? c.note : '', 80, null, 'note');
    var dk = tileEdit || '';
    var dr = addDraft && addDraft.k === dk ? addDraft : null;
    var sl = el('label', 'ms-field');
    sl.appendChild(el('span', null, '区分'));
    var dd = document.createElement('select');
    model.secs.forEach(function (o) {
      var op = el('option', null, label(o.title) || o.id);
      op.value = o.id;
      if ((curSec || model.secs[0].id) === o.id) op.selected = true;
      dd.appendChild(op);
    });
    if (dr && dr.sec && model.secs.some(function (o) { return o.id === dr.sec; })) dd.value = dr.sec;
    sl.appendChild(dd);
    var oo = el('label', 'ms-chk');
    var cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = !!(c && c.officeOnly);
    if (dr) { nm.inp.value = dr.nm; ic.inp.value = dr.ic; hr.inp.value = dr.href; nt.inp.value = dr.note; cb.checked = dr.oo; }
    function keep() {
      addDraft = { k: dk, nm: nm.inp.value, ic: ic.inp.value, href: hr.inp.value, note: nt.inp.value, sec: dd.value, oo: cb.checked };
    }
    [nm.inp, ic.inp, hr.inp, nt.inp].forEach(function (inp) { inp.addEventListener('input', keep); });
    dd.addEventListener('change', keep); cb.addEventListener('change', keep);
    oo.appendChild(cb);
    oo.appendChild(document.createTextNode('現場端末・現場のアカウントには出さない'));
    var err = el('p', 'ms-err');
    err.setAttribute('role', 'alert');
    var acts = el('div', 'acts');
    var ok = el('button', 'btn pri sm', c ? '直す' : '足す');
    ok.type = 'button';
    ok.disabled = busy || (!c && customCount() >= SUMenu.ADD_MAX);
    ok.addEventListener('click', function () {
      var v = { nm: nm.inp.value.trim(), ic: ic.inp.value.trim(), href: hr.inp.value.trim(), note: nt.inp.value.trim(), officeOnly: cb.checked };
      if (!v.nm) { err.textContent = '名前を入れてください。'; nm.inp.focus(); return; }
      if (textLen(v.nm) > 20 || badText(v.nm)) { err.textContent = '名前は20字までにしてください（改行などは使えません）。'; nm.inp.focus(); return; }
      if (textLen(v.ic) > 8 || badText(v.ic)) { err.textContent = '絵文字は8字までにしてください。'; ic.inp.focus(); return; }
      if (!SUMenu.tileHrefOk(v.href)) { err.textContent = 'リンク先は「https://」で始まる住所か、この介護ツールの画面（〇〇.html）を入れてください。'; hr.inp.focus(); return; }
      if (textLen(v.note) > 40 || badText(v.note)) { err.textContent = '説明は40字までにしてください（改行などは使えません）。'; nt.inp.focus(); return; }
      var used = allHrefs();
      if (homeOf[v.href]) { err.textContent = 'このリンク先は最初からあるボタンと同じです。最初からあるボタンを使ってください。'; hr.inp.focus(); return; }
      if (used[v.href] && (!c || v.href !== c.href)) { err.textContent = '同じリンク先のタイルがもうあります。'; hr.inp.focus(); return; }
      var secId = dd.value;
      var other = otherDirty(c ? [c.href, v.href] : [v.href]);
      var t = makeTile(v, secId);
      if (!t) { err.textContent = 'タイルを作れませんでした。入れた内容を確かめてください。'; return; }
      if (c) {
        // 直す: 同じ位置のまま中身を入れ替える。リンク先を変えた時は非表示の印も付け替える。区分を変えた時はその区分の最後へ
        var at = null;
        model.secs.forEach(function (s) { s.tiles.forEach(function (x, i) { if (x && x.custom && x.href === c.href) at = [s, i]; }); });
        delete custom[c.href];
        if (v.href !== c.href) ROLES.forEach(function (r) { if (model.hide[r[0]][c.href]) { delete model.hide[r[0]][c.href]; model.hide[r[0]][v.href] = 1; } });
        if (at && at[0].id === secId) at[0].tiles[at[1]] = t;
        else {
          if (at) at[0].tiles.splice(at[1], 1);
          model.secs.forEach(function (s) { if (s.id === secId) s.tiles.push(t); });
        }
      } else {
        model.secs.forEach(function (s) { if (s.id === secId) s.tiles.push(t); });
      }
      custom[v.href] = { href: v.href, nm: v.nm, ic: v.ic, note: v.note, officeOnly: v.officeOnly };
      tileEdit = null; clearDraft();
      var fk = 'tile:' + secId + ':' + v.href + ':up';
      render(fk);
      // 足す・直すを押したらすぐ保存する（「足す」だけで止まり、各端末のメニューに出なかった・2026-12-07 本人指示）
      save(toConfig(), (c ? '足したタイル「' + v.nm + '」を直して保存しました。' : 'タイル「' + v.nm + '」を足して保存しました。') + savedTail(other), { keep: true, focus: fk });
    });
    acts.appendChild(ok);
    if (c) {
      var ng = el('button', 'btn sm', 'やめる');
      ng.type = 'button';
      ng.addEventListener('click', function () { tileEdit = null; clearDraft(); drawAddCard(); });
      acts.appendChild(ng);
    }
    [nm.inp, ic.inp, hr.inp, nt.inp].forEach(function (inp) {
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ok.click(); } });
    });
    f.appendChild(nm.lb); f.appendChild(ic.lb); f.appendChild(hr.lb); f.appendChild(nt.lb); f.appendChild(sl); f.appendChild(oo);
    f.appendChild(err); f.appendChild(acts);
    var note = el('p', 'muted', '足したタイルは ' + customCount() + ' / ' + SUMenu.ADD_MAX + ' 個です。' +
      (customCount() >= SUMenu.ADD_MAX && !c ? 'これ以上は足せません。使わないタイルを消してください。' : ''));
    box.replaceChildren(f, note);
  }

  function render(focusKey) {
    var box = $('secs');
    var frag = document.createDocumentFragment();
    model.secs.forEach(function (s, si) {
      var cd = el('section', 'cd ms-sec');
      var head = el('div', 'ms-head');
      var h2 = el('h2');
      var mk = el('span', 'mk', s.mk || ''); mk.setAttribute('aria-hidden', 'true');
      h2.appendChild(mk); h2.appendChild(document.createTextNode(label(s.title) || s.id));
      head.appendChild(h2);
      if (s.officeOnly) head.appendChild(el('span', 'tag', '区分ごと現場端末では出ません'));
      if (s.custom) head.appendChild(el('span', 'tag me', '追加した区分'));
      var ops = el('div', 'ms-ops');
      var nm = label(s.title);
      ops.appendChild(moveBtn('区分「' + nm + '」', -1, si === 0, function () { swap(model.secs, si, si - 1); render('sec:' + s.id + ':up'); }, 'sec:' + s.id));
      ops.appendChild(moveBtn('区分「' + nm + '」', 1, si === model.secs.length - 1, function () { swap(model.secs, si, si + 1); render('sec:' + s.id + ':down'); }, 'sec:' + s.id));
      var eb = el('button', 'btn sm', '名前を変える');
      eb.type = 'button';
      eb.setAttribute('aria-label', '区分「' + nm + '」の名前と絵文字を変える');
      eb.setAttribute('aria-expanded', editing === s.id ? 'true' : 'false');
      eb.setAttribute('data-focus', 'sec:' + s.id + ':edit');
      eb.disabled = busy;
      eb.addEventListener('click', function () { editing = editing === s.id ? null : s.id; render(editing ? 'sec:' + s.id + ':title' : 'sec:' + s.id + ':edit'); });
      ops.appendChild(eb);
      var db = el('button', 'btn sm ng', '消す');
      db.type = 'button';
      db.setAttribute('aria-label', '区分「' + nm + '」を消す');
      db.setAttribute('data-focus', 'sec:' + s.id + ':del');
      db.disabled = busy || s.tiles.length > 0 || model.secs.length <= 1;
      db.addEventListener('click', function () { removeSec(si); });
      ops.appendChild(db);
      head.appendChild(ops);
      cd.appendChild(head);
      if (!s.tiles.length) {
        cd.appendChild(el('p', 'muted ms-hint', 'ボタンが無い区分はメニューに出ません。ほかの区分のボタンの「区分」の欄でここを選ぶと移せます。'));
      }
      if (editing === s.id) cd.appendChild(editForm(s));

      var ul = el('ul', 'ms-list');
      s.tiles.forEach(function (t, ti) {
        var li = el('li');
        var nmBox = el('div', 'ms-nm');
        var ic = el('span', 'ic', t.ic || ''); ic.setAttribute('aria-hidden', 'true');
        nmBox.appendChild(ic);
        var txt = el('div');
        txt.appendChild(el('div', 'nm', label(t.nm) + (t.ext ? ' ↗' : '')));
        var tags = el('div', 'tags');
        if (officeOnlyTile(t, s)) tags.appendChild(el('span', 'tag', '現場端末・現場のアカウントには出ません'));
        if (t.adminOnly) tags.appendChild(el('span', 'tag', t.soumuToo ? '管理者と総務にだけ出ます' : '管理者にだけ出ます'));
        if (homeOf[t.href] && homeOf[t.href] !== s.id) tags.appendChild(el('span', 'tag me', '移したボタン'));
        if (t.custom) tags.appendChild(el('span', 'tag me', '足したタイル'));
        if (SUMenu.KEEP[t.href]) tags.appendChild(el('span', 'tag me', '全員に出ます'));
        if (tags.children.length) txt.appendChild(tags);
        nmBox.appendChild(txt);
        li.appendChild(nmBox);

        var chk = el('div', 'ms-roles');
        chk.setAttribute('role', 'group');
        chk.setAttribute('aria-label', label(t.nm) + ' を出す役割');
        ROLES.forEach(function (r) {
          var lb = el('label', 'ms-chk');
          var cb = document.createElement('input');
          cb.type = 'checkbox';
          // 役割の決まりで出ないボタン（2026-10-29 本人承認）は、外せないことが分かるように外れた形で押せなくする。
          // 保存する非表示（model.hide）は変えない（決まりが変わった時に、管理者が決めた非表示が残るように）
          var auto = !!(SUMenu.autoHidden && SUMenu.autoHidden(t, officeOnlyTile(t, s), r[0]));
          cb.checked = !auto && !model.hide[r[0]][t.href];
          cb.disabled = busy || auto || !!SUMenu.KEEP[t.href];
          if (auto) { lb.title = '自動で出ません（役割の決まり）'; cb.setAttribute('aria-label', r[1] + '（自動で出ません）'); }
          cb.addEventListener('change', function () {
            if (cb.checked) delete model.hide[r[0]][t.href]; else model.hide[r[0]][t.href] = 1;
            refreshState();
          });
          lb.appendChild(cb);
          lb.appendChild(document.createTextNode(r[1]));
          chk.appendChild(lb);
        });
        li.appendChild(chk);

        var sel = el('label', 'ms-to');
        sel.appendChild(el('span', null, '区分'));
        var dd = document.createElement('select');
        dd.setAttribute('aria-label', label(t.nm) + ' を置く区分');
        dd.setAttribute('data-focus', 'move:' + t.href);
        dd.disabled = busy || model.secs.length <= 1;
        model.secs.forEach(function (o) {
          // 隠せないボタン（使い方・困った時）は事務所専用の区分へ移せない（現場端末から消えないように・メニューの側も移さない）
          if (SUMenu.KEEP[t.href] && o.officeOnly && o.id !== s.id) return;
          var op = el('option', null, label(o.title) || o.id);
          op.value = o.id;
          if (o.id === s.id) op.selected = true;
          dd.appendChild(op);
        });
        dd.addEventListener('change', function () { moveTile(si, ti, dd.value); });
        sel.appendChild(dd);
        li.appendChild(sel);

        var mv = el('div', 'ms-ops');
        var key = 'tile:' + s.id + ':' + t.href;
        mv.appendChild(moveBtn(label(t.nm), -1, ti === 0, function () { swap(s.tiles, ti, ti - 1); render(key + ':up'); }, key));
        mv.appendChild(moveBtn(label(t.nm), 1, ti === s.tiles.length - 1, function () { swap(s.tiles, ti, ti + 1); render(key + ':down'); }, key));
        if (t.custom && custom[t.href]) {
          var edb = el('button', 'btn sm', '直す');
          edb.type = 'button';
          edb.setAttribute('aria-label', '足したタイル「' + t.nm + '」を直す');
          edb.setAttribute('data-focus', 'cedit:' + t.href);
          edb.disabled = busy;
          edb.addEventListener('click', function () { openTileForm(t.href); });
          mv.appendChild(edb);
          var rmb = el('button', 'btn sm ng', '消す');
          rmb.type = 'button';
          rmb.setAttribute('aria-label', '足したタイル「' + t.nm + '」を消す');
          rmb.disabled = busy;
          rmb.addEventListener('click', function () { removeCustom(t.href); });
          mv.appendChild(rmb);
        }
        li.appendChild(mv);
        ul.appendChild(li);
      });
      cd.appendChild(ul);
      frag.appendChild(cd);
    });
    var add = el('section', 'cd ms-add');
    var ab = el('button', 'btn', '＋ 区分を追加');
    ab.type = 'button';
    ab.setAttribute('data-focus', 'add');
    ab.disabled = busy || model.secs.length >= MAX_SECS;
    ab.addEventListener('click', function () {
      var id = newSecId();
      model.secs.push({ id: id, mk: '', title: '新しい区分', officeOnly: false, custom: true, tiles: [] });
      editing = id;
      render('sec:' + id + ':title');
    });
    add.appendChild(ab);
    if (model.secs.length >= MAX_SECS) add.appendChild(el('p', 'muted', '区分は' + MAX_SECS + 'までです。'));
    frag.appendChild(add);
    box.replaceChildren(frag);
    drawAddCard();
    syncBall();
    syncFreq();
    syncTdLow();
    refreshState();
    if (focusKey) {
      // 動かしたボタンへ手元を戻す（端まで行って押せなくなった時は、反対向きのボタンへ）
      var all = box.querySelectorAll('button[data-focus]');
      var hit = null, alt = null, other = focusKey.replace(/:(up|down)$/, function (m, d) { return d === 'up' ? ':down' : ':up'; });
      for (var i = 0; i < all.length; i++) {
        var f = all[i].getAttribute('data-focus');
        if (f === focusKey) hit = all[i];
        if (f === other) alt = all[i];
      }
      if (!hit) hit = box.querySelector('[data-focus="' + (window.CSS && CSS.escape ? CSS.escape(focusKey) : focusKey) + '"]');
      var target = (hit && !hit.disabled) ? hit : alt;
      if (target) { target.focus(); if (target.select && target.tagName === 'INPUT') target.select(); }
    }
  }

  // メニューの毬の柄（施設の既定）。選択は画面の中の model.ball だけを変え、各端末へは「保存する」で届く
  function ballRadios() { return document.querySelectorAll('#ball-card input[name="ball"]'); }
  function syncBall() {
    var rs = ballRadios();
    for (var i = 0; i < rs.length; i++) { rs[i].checked = !!model && rs[i].value === model.ball; rs[i].disabled = busy; }
  }
  (function () {
    var rs = ballRadios();
    for (var i = 0; i < rs.length; i++) rs[i].addEventListener('change', function (e) {
      if (!model || !e.target.checked || (e.target.value !== 'fuji' && e.target.value !== 'asanoha')) return;
      model.ball = e.target.value;
      refreshState();
    });
  })();
  // よく使う（2026-12-08 本人指示）。チェックあり＝出す。外すと hide[役割] に予約の鍵（SUMenu.FREQ_OFF）を入れる＝固定の並び
  function freqBoxes() { return document.querySelectorAll('#freq-card input[name="freq"]'); }
  function syncFreq() {
    var bs = freqBoxes();
    for (var i = 0; i < bs.length; i++) {
      var h = model && model.hide[bs[i].value];
      bs[i].checked = !!model && !(h && h[SUMenu.FREQ_OFF]);
      bs[i].disabled = busy || !model;
    }
  }
  (function () {
    var bs = freqBoxes();
    for (var i = 0; i < bs.length; i++) bs[i].addEventListener('change', function (e) {
      var h = model && model.hide[e.target.value];
      if (!h) return;
      if (e.target.checked) delete h[SUMenu.FREQ_OFF]; else h[SUMenu.FREQ_OFF] = 1;
      refreshState();
    });
  })();
  // 今日やること（2026-12-12 本人指示）。チェックあり＝押されることの少ない札を「ほか」にまとめる＝hide[役割] に予約の鍵（SUMenu.TODAY_LOW）
  function tdBoxes() { return document.querySelectorAll('#tdlow-card input[name="tdlow"]'); }
  function syncTdLow() {
    var bs = tdBoxes();
    for (var i = 0; i < bs.length; i++) {
      var h = model && model.hide[bs[i].value];
      bs[i].checked = !!(h && h[SUMenu.TODAY_LOW]);
      bs[i].disabled = busy || !model;
    }
  }
  (function () {
    var bs = tdBoxes();
    for (var i = 0; i < bs.length; i++) bs[i].addEventListener('change', function (e) {
      var h = model && model.hide[e.target.value];
      if (!h) return;
      if (e.target.checked) h[SUMenu.TODAY_LOW] = 1; else delete h[SUMenu.TODAY_LOW];
      refreshState();
    });
  })();
  /* 表の「写す」（2026-12-23 本人指示）。画面に出している表の中身（役割・タイルの名前・数・割合）と数えた日の数だけをクリップボードへ写す。
     送らない・端末に残さない。写せない端末では同じ文を欄に出して選ぶ */
  var tdText = '';
  function tdDays(m, today) {
    var d = {};
    Object.keys(m).forEach(function (k) { Object.keys(m[k]).forEach(function (x) { if (x <= today) d[x] = 1; }); });
    return Object.keys(d).length;
  }
  function copyTdStats() {
    if (!tdText) return;
    var text = tdText, out = $('tdlow-out'), said = $('tdlow-said');
    function hand() {
      if (text !== tdText) return;
      out.value = text; out.hidden = false; out.focus(); out.select();
      said.textContent = '自動で写せませんでした。下の文字を選んで「コピー」を押してください。';
    }
    said.textContent = '';
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () {
          if (text !== tdText) return;
          out.hidden = true; said.textContent = '写しました。貼り付けて渡せます。';
        }, hand);
        return;
      }
    } catch (e) { /* 下の欄で選ぶ */ }
    hand();
  }
  if ($('tdlow-copy')) $('tdlow-copy').addEventListener('click', copyTdStats); // 前の版の画面にはボタンが無い
  /* この端末で数えた30日分の押された割合を、役割ごとに札（タイルの名前）で並べる。氏名・札の文は持っていないので出ない。
     並びは割合の低い順（出た回数が少なく決めない札は後ろ）。読むだけで書かない */
  function drawTdStats() {
    var box = $('tdlow-stats');
    var cp = $('tdlow-copy');
    tdText = '';
    if (cp) { cp.hidden = true; $('tdlow-out').hidden = true; $('tdlow-said').textContent = ''; }
    if (!box || !window.SUMenu || typeof SUMenu.readToday !== 'function') return;
    try {
      var names = {};
      if (def && Array.isArray(def.sections)) def.sections.forEach(function (s) {
        (s && Array.isArray(s.tiles) ? s.tiles : []).forEach(function (t) { if (t && typeof t.due === 'string' && !names[t.due]) names[t.due] = String(t.nm || '').replace(/\{\{[^}]*\}\}/g, '').trim(); });
      });
      var today = SUMenu.dayStr(new Date()), f = SUMenu.readToday(today), frag = document.createDocumentFragment(), any = false, lines = [];
      ROLES.forEach(function (r) {
        var rates = SUMenu.todayRates(f.r[r[0]], today), keys = Object.keys(rates);
        if (!keys.length) return;
        any = true;
        keys.sort(function (a, b) {
          var x = rates[a], y = rates[b], xs = x.shown >= SUMenu.TODAY_MIN, ys = y.shown >= SUMenu.TODAY_MIN;
          if (xs !== ys) return xs ? -1 : 1;
          return ((x.rate === null ? 2 : x.rate) - (y.rate === null ? 2 : y.rate)) || (names[a] || a).localeCompare(names[b] || b, 'ja');
        });
        frag.appendChild(el('h3', 'ms-td-h', r[1]));
        lines.push('', '【' + r[1] + '】数えた日 ' + tdDays(f.r[r[0]], today) + '日', ['札', '出た', '押された', '押された割合'].join('\t'));
        var tb = el('table', 'ms-td'), hr = el('tr');
        ['札', '出た', '押された', '押された割合'].forEach(function (h) { var th = el('th', null, h); th.setAttribute('scope', 'col'); hr.appendChild(th); });
        var th0 = el('thead'); th0.appendChild(hr); tb.appendChild(th0);
        var bd = el('tbody');
        keys.forEach(function (k) {
          var x = rates[k], tr = el('tr');
          var pc = x.rate === null ? '—' : (Math.round(x.rate * 1000) / 10) + '%';
          if (x.shown < SUMenu.TODAY_MIN) pc += '（' + SUMenu.TODAY_MIN + '回未満・決めない）';
          else if (x.low) pc += '（ほかにまとめる対象）';
          lines.push([names[k] || k, x.shown, x.click, pc].join('\t'));
          tr.appendChild(el('td', null, names[k] || k));
          tr.appendChild(el('td', 'num', String(x.shown)));
          tr.appendChild(el('td', 'num', String(x.click)));
          tr.appendChild(el('td', x.low ? 'num low' : 'num', pc));
          bd.appendChild(tr);
        });
        tb.appendChild(bd); frag.appendChild(tb);
      });
      if (!any) frag.appendChild(el('p', 'muted', 'この端末では、まだ30日の間に今日やることの札が出ていません。'));
      box.replaceChildren(frag);
      if (any && cp) {
        tdText = ['今日やることの押された割合（この端末の30日分・' + today + ' 時点）'].concat(lines).join('\n');
        cp.hidden = false;
      }
    } catch (e) {
      try { if (window.SUErrors && SUErrors.note) SUErrors.note('メニューの設定', e, 'menu-settings.js'); } catch (e2) { /* 表なしで選べる */ }
    }
  }
  // 見本（完成した毬・メニューの見出しと同じ小さい描き方）。部品（su-itomari.js）が無い・描けない時は見本なしで選べる
  function drawBallPreviews() {
    try {
      if (!window.SUItomari || !def) return;
      var all = [];
      def.sections.forEach(function (s) {
        if (!s || typeof s.id !== 'string' || !Array.isArray(s.tiles) || s.id === 'sec-setup' || s.id === 'sec-help') return;
        s.tiles.forEach(function (t) { if (t && typeof t.href === 'string' && t.href && homeOf[t.href] === s.id && all.indexOf(t.href) < 0) all.push(t.href); });
      });
      var pv = document.querySelectorAll('#ball-card .ms-ball-pv');
      for (var i = 0; i < pv.length; i++) {
        var svg = SUItomari.render({ kind: pv[i].getAttribute('data-ball'), small: true, shown: all, all: all, px: 56 });
        if (svg) pv[i].replaceChildren(svg);
      }
    } catch (e) {
      try { if (window.SUErrors && SUErrors.note) SUErrors.note('メニューの毬', e, 'menu-settings.js'); } catch (e2) { /* 見本なしで選べる */ }
    }
  }

  // opt.keep: 足したタイルのすぐ保存（2026-12-07）。成功しても、ほかに開いている欄（区分の名前・直しかけ・入れかけ）を畳まない
  // opt.focus: 描き直した後に手元を戻す先
  async function save(cfg, label, opt) {
    opt = opt || {};
    busy = true; render(opt.focus); msg('');
    var r;
    try {
      r = await SUAuth.client().rpc('menu_put', { p_config: cfg, p_prev: updatedAt });
    } catch (e) { r = { error: e }; }
    busy = false;
    if (r.error) { render(); msg(friendly(r.error)); return; }
    var d = r.data || {};
    if (d.ok !== true) {
      render();
      // 0025 の前の menu_put は ball のキーを badshape で断る（0023 の区分のキーと同じ書き方）
      msg((d.error === 'badshape' && cfg && cfg.add) ? NEED_0167
        : (d.error === 'badshape' && cfg && cfg.ball) ? NEED_0025
        : (d.error === 'badshape' && needs0023(cfg)) ? NEED_0023 : (ERR[d.error] || ('保存できませんでした（' + (d.error || '理由不明') + '）。')));
      if (d.error === 'conflict' && confirm(ERR.conflict + '\n\n今すぐ読み直しますか？（この画面の変更は消えます）')) {
        window.removeEventListener('beforeunload', guard);
        location.reload();
      }
      return;
    }
    updatedAt = d.updatedAt;
    if (!opt.keep) { editing = null; tileEdit = null; clearDraft(); }
    model = toModel(cfg);
    baseline = JSON.stringify(toConfig());
    render(opt.focus);
    msg(label, 'ok');
  }

  $('b-save').addEventListener('click', function () {
    if (!dirty()) return;
    save(toConfig(), '保存しました。各端末でメニューを開き直すと反映されます。');
  });
  $('b-undo').addEventListener('click', function () {
    if (!confirm('保存していない変更を取り消して、保存されている設定に戻しますか？')) return;
    editing = null; tileEdit = null; clearDraft();
    model = toModel(JSON.parse(baseline));
    render(); msg('');
  });
  $('b-reset').addEventListener('click', function () {
    if (!confirm('メニューを既定の並びに戻し、すべての役割に全部のボタンを出しますか？\n\n保存されている並び・非表示・区分の名前・追加した区分・ボタンの移動・足したタイル・毬の柄（施設の既定）の設定は消えます。\n「よく使う」を出さない設定（固定の並び）も消え、すべての役割に「よく使う」を出すようになります。')) return;
    save(null, '既定に戻しました。各端末でメニューを開き直すと反映されます。');
  });

  function hasDraft() {
    return !!addDraft && !!(addDraft.nm.trim() || addDraft.ic.trim() || addDraft.href.trim() || addDraft.note.trim());
  }
  function guard(e) { if (model && (dirty() || hasDraft())) { e.preventDefault(); e.returnValue = ''; } }
  window.addEventListener('beforeunload', guard);

  async function start() {
    view('loading');
    // ログインの部品（supabase-js・su-auth.js・su-menu.js）を読み込めなかった時も「確かめています…」で止めない
    if (!window.SUAuth || !window.SUMenu) {
      $('gate-why').textContent = '画面の部品を読み込めませんでした。電波・Wi-Fi を確かめてから、読み込み直してください。';
      view('gate');
      return;
    }
    var me;
    try { me = await SUAuth.check(); } catch (e) { me = { status: 'error', message: String(e && e.message || e) }; }
    if (me.status !== SUAuth.STATUS.OK || me.role !== 'admin') {
      if (me.status === SUAuth.STATUS.MFA_VERIFY || me.status === SUAuth.STATUS.MFA_ENROLL) {
        $('gate-why').textContent = '管理者として使うには、ログインの画面で2段階認証（認証アプリの6桁）を済ませてください。';
      } else if (me.status === SUAuth.STATUS.SIGNED_OUT) {
        $('gate-why').textContent = 'ログインしていません。管理者のアカウントでログインしてください。';
      } else if (me.status === SUAuth.STATUS.ERROR) {
        $('gate-why').textContent = me.message || '確かめられませんでした。';
      }
      view('gate');
      return;
    }
    try {
      def = await loadDef();
      var r = await SUAuth.client().rpc('menu_get');
      if (r.error) throw r.error;
      if (!r.data || r.data.ok !== true) throw new Error('メニューの設定を読めませんでした。');
      updatedAt = r.data.updatedAt || null;
      addOk = r.data.addOk === true;
      model = toModel(r.data.config);
      baseline = JSON.stringify(toConfig());
      render();
      drawBallPreviews();
      drawTdStats();
      view('admin');
      // 施設情報が後から届いたら名前を差し替えて描き直す（入力中の変更は model に残っているので消えない）
      try { if (window.SUFacility && SUFacility.onReady) SUFacility.onReady(function () { if (model) render(); }); } catch (e) { /* 一般名のまま */ }
    } catch (e) {
      $('gate-why').textContent = friendly(e);
      view('gate');
    }
  }
  start().catch(function (e) {
    $('gate-why').textContent = friendly(e);
    view('gate');
  });
})();
