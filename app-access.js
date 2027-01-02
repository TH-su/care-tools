/*
 * app-access.js — アプリの使える人（app-access.html）の動き（2026-10-29 本人指示・2026-12-29 本人指示で1画面に作り直し）。
 * 左で人の区分を選び、右の表（アプリ × 区分）で、区分ごとに使えるアプリを決める。「使える」＝メニューに出て開ける。「―」＝メニューに出ず開けない。
 * 書けるかどうかはデータベース（app_access_put・allowed_accounts の更新・どちらも管理者＋2段階認証だけ）が決める。この画面は見せ方を整えるだけ。
 * 区分の一覧・アプリの既定・使えるかの計算は su-app-gate.js（各アプリが開く時・メニューがボタンを隠す時に使うのと同じ部品）。
 * 表の行はメニューの定義（index.html の #menuDef）とメニューの設定（menu_get）から作る（一覧の正本はメニュー）。読めない時は確かめのあるアプリだけを並べる。
 * 設定の形（統合 0033・0273）:
 *   {ver:2, role:{アプリ:{office,field}}, grp:{行の鍵:{office|field|区分:真偽}}, who:{メールアドレス:区分}, acct:{メールアドレス:{行の鍵:真偽}}}
 *   行の鍵は、確かめのあるアプリはアプリの鍵、確かめの無いアプリはメニューのボタンのリンク先。
 * 段（管理者・事務所・現場）を変えた時は、保存の時に先に使える人の一覧（allowed_accounts）の役割を変え、その後に決まりを保存する。
 * 端末には何も残さない。名前・メールアドレスは画面の中だけ（textContent）。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var G = window.SUAppGate;
  var ROLE = G.ROLE_LABEL;
  var KEY_RE = /^[A-Za-z0-9_.:\/?=&#%~-]{1,200}$/;
  /* 表の列。段の列（区分なし）と区分の列 */
  var COLS = [{ id: 'office', nm: ROLE.office, sub: '区分なし', tier: 'office', grp: null }]
    .concat(G.GROUPS.filter(function (g) { return g.tier === 'office'; }).map(function (g) { return { id: g.key, nm: g.nm, sub: ROLE.office, tier: 'office', grp: g.key }; }))
    .concat([{ id: 'field', nm: ROLE.field, sub: '区分なし', tier: 'field', grp: null }])
    .concat(G.GROUPS.filter(function (g) { return g.tier !== 'office'; }).map(function (g) {
      /* 訪問・通所（any）は事務所の人にも現場の人にも付く。ます目は事務所の人の見え方で出す（現場の人に開けないアプリは、現場の人には今までどおり開けない） */
      return g.tier === 'any' ? { id: g.key, nm: g.nm, sub: ROLE.office + '・' + ROLE.field, tier: 'office', any: true, grp: g.key }
                              : { id: g.key, nm: g.nm, sub: ROLE.field, tier: 'field', grp: g.key };
    }));

  var me = null;
  var accounts = [];        // [{email, label, role, is_active, allow_password}]
  var cfg = null;           // 画面で動かしている設定 {role, grp, who, acct}
  var roleEdit = {};        // {メールアドレス: 新しい段}（保存の時に使える人の一覧へ書く）
  var baseFlat = null;      // 読んだ時（保存した時）の設定を平らにしたもの
  var updatedAt = null;
  var secs = [];            // 表の行 [{title, rows:[{key, href, nm, app, officeOnly, adminOnly, same}]}]
  var menuHide = {};        // {role: {href: true}}（メニューの設定で隠しているボタン）
  var menuDef = null;       // メニューの定義（試し見が使う・読めない時は null）
  var menuClean = null;     // メニューの設定（clean 済み・無ければ null）
  var canWrite = false;     // 全部を読めた時だけ
  var busy = false;
  var sel = null;           // 左で選んでいる人のメールアドレス

  function msg(text, kind) {
    var m = $('msg');
    m.className = 'msg ' + (kind || 'ng');
    m.textContent = text || '';
    if (text && m.scrollIntoView) m.scrollIntoView({ block: 'nearest' });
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
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function isBool(v) { return v === true || v === false; }
  function friendly(err) {
    var code = err && err.code;
    var m = String(err && err.message || err || '');
    if (code === '42501' || /permission denied/i.test(m)) return 'この操作をする権限がありません。管理者として2段階認証まで済んでいるか確かめてください。';
    if (/failed to fetch|network|load failed/i.test(m)) return '通信できませんでした。電波・Wi-Fi を確かめてから、もう一度試してください。';
    if (/last admin|最後の管理者/i.test(m)) return '管理者が1人もいなくなる変更はできません。';
    return m || 'うまくいきませんでした。';
  }
  function missingFn(err) {
    var m = String(err && err.message || '');
    return !!err && (err.code === 'PGRST202' || /could not find the function/i.test(m));
  }
  var ERR = {
    conflict: 'ほかの画面で先に保存されていました。ページを読み込み直してから、もう一度変えてください（いまの変更は消えます）。',
    badshape: '設定の形が正しくありません。', badver: '設定の形が正しくありません。',
    badrole: '役割の決まりの形が正しくありません。', badacct: '人ごとの決まりの形が正しくありません。',
    badgrp: '区分の決まりの形が正しくありません。', badwho: '人の区分の形が正しくありません。',
    noacct: '使える人の一覧に無いアカウントの決まりが入っています。画面を読み直してから、もう一度変えてください。',
    toolarge: '決まりが多すぎて保存できません。'
  };
  // Google のアカウントが無い現場の職員の代わりの住所は札と見分けの印にする（accounts-noemail.js・2026-12-12）
  function mail(e) { return window.SUNoEmail ? window.SUNoEmail.show(e) : (e == null ? '' : String(e)); }
  function noMail(e) { return !!(window.SUNoEmail && window.SUNoEmail.is(e)); }
  function acctOf(email) { for (var i = 0; i < accounts.length; i++) if (accounts[i].email === email) return accounts[i]; return null; }
  /* その人の、保存した後の段と区分 */
  function roleOf(a) { return roleEdit[a.email] || a.role; }
  function grpOf(a) { var g = cfg && cfg.who[a.email]; return G.grpOk(g, roleOf(a)) ? g : null; }
  function grpName(k) { for (var i = 0; i < G.GROUPS.length; i++) if (G.GROUPS[i].key === k) return G.GROUPS[i].nm; return ''; }

  // ── 設定の掃除（形の違う所は捨てる）──
  function cleanCfg(c) {
    var out = { role: {}, grp: {}, who: {}, acct: {} };
    if (!isObj(c) || (c.ver !== 1 && c.ver !== 2)) return out;
    var known = {}; G.APPS.forEach(function (a) { known[a.key] = 1; });
    var colIds = COLS.map(function (x) { return x.id; });
    /* 管理者の人の決まり・区分は持たない（表で変えられない＝見えないまま効かせない。2段階認証の前は事務所として扱われるため・反証レビューの指摘） */
    var emails = {}; accounts.forEach(function (a) { if (a.role !== 'admin') emails[a.email] = 1; });
    if (isObj(c.role)) Object.keys(c.role).forEach(function (k) {
      if (!known[k] || fixedKey(k) || !isObj(c.role[k])) return;
      ['office', 'field'].forEach(function (r) { if (isBool(c.role[k][r])) { out.role[k] = out.role[k] || {}; out.role[k][r] = c.role[k][r]; } });
    });
    if (isObj(c.grp)) Object.keys(c.grp).forEach(function (k) {
      if (!KEY_RE.test(k) || fixedKey(k) || !isObj(c.grp[k])) return;
      colIds.forEach(function (g) { if (isBool(c.grp[k][g])) { out.grp[k] = out.grp[k] || {}; out.grp[k][g] = c.grp[k][g]; } });
    });
    if (isObj(c.who)) Object.keys(c.who).forEach(function (e) {
      if (emails[e] && G.grpOk(c.who[e], acctOf(e).role)) out.who[e] = c.who[e];
    });
    if (isObj(c.acct)) Object.keys(c.acct).forEach(function (e) {
      if (!emails[e] || !isObj(c.acct[e])) return;
      Object.keys(c.acct[e]).forEach(function (k) {
        if (KEY_RE.test(k) && !fixedKey(k) && isBool(c.acct[e][k])) { out.acct[e] = out.acct[e] || {}; out.acct[e][k] = c.acct[e][k]; }
      });
    });
    return out;
  }
  function toSave(c) {
    var o = { ver: 2 };
    function nonEmpty(m) { var r = {}; Object.keys(m).forEach(function (k) { if (Object.keys(m[k]).length) r[k] = m[k]; }); return r; }
    var role = nonEmpty(c.role), grp = nonEmpty(c.grp), acct = {}, who = {};
    /* 管理者にする人の決まり・区分は書かない。段と合わない区分も書かない */
    Object.keys(c.acct).forEach(function (e) { var a = acctOf(e); if (a && roleOf(a) !== 'admin' && Object.keys(c.acct[e]).length) acct[e] = c.acct[e]; });
    Object.keys(c.who).forEach(function (e) { var a = acctOf(e); if (a && G.grpOk(c.who[e], roleOf(a))) who[e] = c.who[e]; });
    if (Object.keys(role).length) o.role = role;
    if (Object.keys(grp).length) o.grp = grp;
    if (Object.keys(who).length) o.who = who;
    if (Object.keys(acct).length) o.acct = acct;
    return o;
  }
  /* 変更を数えるために平らにする（{種類|鍵|列: 値}） */
  function flat() {
    var f = {}, s = toSave(cfg);
    ['role', 'grp', 'acct'].forEach(function (kind) {
      Object.keys(s[kind] || {}).forEach(function (k) { Object.keys(s[kind][k]).forEach(function (c) { f[kind + '|' + k + '|' + c] = s[kind][k][c]; }); });
    });
    Object.keys(s.who || {}).forEach(function (e) { f['who|' + e] = s.who[e]; });
    Object.keys(roleEdit).forEach(function (e) { f['tier|' + e] = roleEdit[e]; });
    return f;
  }
  function changes() {
    if (!cfg || !baseFlat) return 0;
    var now = flat(), n = 0, seen = {};
    Object.keys(now).concat(Object.keys(baseFlat)).forEach(function (k) {
      if (seen[k]) return; seen[k] = 1;
      if (now[k] !== baseFlat[k]) n++;
    });
    return n;
  }
  function dirty() { return changes() > 0; }

  // ── 読む ──
  /* 表の行をメニューから作る。読めない時は確かめのあるアプリだけ（メニューの名前は出せるが、メニューだけのボタンは出せない） */
  async function loadRows(menuCfg) {
    var out = [], used = {};
    var exact = {};   // リンク先がアプリの href と一字一句同じボタンがあるアプリ（その行を主にする・並べ替えで ? つきのボタンが先に来ても変わらない）
    function rowOf(t, sec) {
      var app = G.appOfHref(t.href);
      if (app && exact[app.key] && t.href !== app.href) {
        return { href: t.href, nm: String(t.nm || t.href), app: app, key: app.key, officeOnly: true, adminOnly: false, same: exact[app.key] };
      }
      var r = { href: t.href, nm: String(t.nm || t.href), app: app, key: app ? app.key : t.href,
        officeOnly: !!(t.officeOnly || sec.officeOnly), adminOnly: !!t.adminOnly, same: null };
      if (app) { if (used[app.key]) r.same = used[app.key]; else used[app.key] = r.nm; }
      return r;
    }
    try {
      var res = await fetch('index.html', { cache: 'no-store' });
      if (!res.ok) throw new Error('menu');
      var doc = new DOMParser().parseFromString(await res.text(), 'text/html');
      var def = JSON.parse(doc.getElementById('menuDef').textContent);
      menuDef = def; menuClean = menuCfg || null;
      var lay = SUMenu.layout(def, menuCfg || SUMenu.clean({ ver: 1 }));
      lay.forEach(function (s) {
        (s && Array.isArray(s.tiles) ? s.tiles : []).forEach(function (t) {
          var a = t && typeof t.href === 'string' ? G.appOfHref(t.href) : null;
          if (a && t.href === a.href && !exact[a.key]) exact[a.key] = String(t.nm || t.href);
        });
      });
      lay.forEach(function (s) {
        if (!s || !Array.isArray(s.tiles)) return;
        var rows = s.tiles.filter(function (t) { return t && typeof t.href === 'string' && KEY_RE.test(t.href) && t.href !== 'help.html'; })
          .map(function (t) { return rowOf(t, s); });
        if (rows.length) out.push({ title: String(s.title || '').replace(/\{\{(.+?)\}\}/g, '$1'), rows: rows });
      });
    } catch (e) {
      out = [];
      used = {}; exact = {};
      menuDef = null; menuClean = null;
    }
    /* メニューに無い、確かめのあるアプリ・操作の許可 */
    var rest = G.APPS.filter(function (a) { return !used[a.key]; }).map(function (a) {
      return { href: a.href, nm: a.nm, app: a, key: a.key, officeOnly: false, adminOnly: false, same: null, noMenu: true };
    });
    if (rest.length) out.push({ title: out.length ? 'メニューに無いアプリ・操作の許可' : 'アプリ（メニューを読めなかったので、開く前に確かめるアプリだけを出しています）', rows: rest });
    return out;
  }
  async function load() {
    var ra = await SUAuth.client().from('allowed_accounts').select('email,role,is_active,label,allow_password')
      .order('role', { ascending: true }).order('email', { ascending: true });
    if (ra.error) throw ra.error;
    accounts = (ra.data || []).filter(function (a) { return a && typeof a.email === 'string' && ROLE[a.role]; });

    var c = null; canWrite = true; updatedAt = null;
    var rg = await SUAuth.client().rpc('app_access_get');
    if (rg.error) {
      if (!missingFn(rg.error)) throw rg.error;
      canWrite = false;
      msg('データベースに「アプリの使える人」の仕組みがまだありません（移行 0033 の適用が必要です）。表は既定の決まりで出しています。変える・保存するのは、適用の後にできます。', 'warn');
    } else if (!rg.data || rg.data.ok !== true) {
      throw new Error('決まりを読めませんでした。');
    } else {
      c = rg.data.config; updatedAt = rg.data.updatedAt || null;
    }
    roleEdit = {};
    cfg = cleanCfg(c);
    baseFlat = flat();

    menuHide = {};
    var mc = null;
    try {
      var rm = await SUAuth.client().rpc('menu_get');
      mc = !rm.error && rm.data && rm.data.ok ? SUMenu.clean(rm.data.config) : null;
      if (mc && mc.hide) Object.keys(mc.hide).forEach(function (r) {
        menuHide[r] = {}; mc.hide[r].forEach(function (h) { menuHide[r][h] = true; });
      });
    } catch (e) { mc = null; /* メニューの印が出せないだけ（表は出す） */ }
    secs = await loadRows(mc);
  }

  // ── 計算 ──
  /* 列（段か区分）の今の答え。grp を抜いた答え（inh）は、区分の列で「段の決まりどおりか」を見るのに使う */
  function colState(row, col, withGrp, asTier) {
    var acc = { rules: cfg.role, mine: null, grp: withGrp === false ? null : col.grp, grpRules: cfg.grp }, tier = asTier || col.tier;
    return row.app ? G.effective(row.app.key, tier, acc.rules, null, acc.grp, acc.grpRules) : G.tileAllowed(row.href, tier, acc);
  }
  function personState(row, a, withMine) {
    var acc = { rules: cfg.role, mine: withMine === false ? null : (cfg.acct[a.email] || null), grp: grpOf(a), grpRules: cfg.grp };
    var r = roleOf(a);
    return row.app ? G.effective(row.app.key, r, acc.rules, acc.mine, acc.grp, acc.grpRules) : G.tileAllowed(row.href, r, acc);
  }
  /* 変えられない理由（無ければ ''）。tier はその列・その人の段 */
  /* has = そのます目に決まりが残っている（前の画面で付けた・段を変える前に付けた）。残っている時は止めずに見せて、押して外せるようにする（反証レビュー 2026-12-29）。
     給与（onlyGrp）は管理者と総務だけに固定で、この表では変えられない（fixedText が答えの字だけを出す・本人指示 2026-12-31） */
  function lockWhy(row, tier, has) {
    if (row.same) return '「' + row.same + '」と同じ';
    if (has) return '';
    if (tier === 'field' && (row.officeOnly || row.adminOnly || (row.app && row.app.op))) return '不可';
    if (tier === 'any' && row.app && row.app.op) return '不可';   // 操作の許可（薬の見直し）は受け口が区分を見ないので、訪問・通所の列では決めない（人ごとの列で決める）
    if (row.adminOnly && !row.app) return '管理者だけ';
    return '';
  }
  function isFixed(row) { return !!(row.app && row.app.onlyGrp); }
  function fixedText(st) { return st.allow ? '使える' : '―'; }
  /* 固定のアプリ（給与）の鍵か（前に付けた決まりは読まない・保存しない＝残っていても効かないため） */
  function fixedKey(k) { return G.APPS.some(function (a) { return a.onlyGrp && a.key === k; }); }
  function colHas(row, col) {
    var m = col.grp || !row.app ? cfg.grp[row.key] : cfg.role[row.key];
    return isObj(m) && isBool(m[col.grp || col.tier]);
  }
  function setIn(map, k, c, v) {
    if (v === null) { if (map[k]) { delete map[k][c]; if (!Object.keys(map[k]).length) delete map[k]; } return; }
    map[k] = map[k] || {}; map[k][c] = v;
  }
  /* ます目を押した時: 今の答えの逆にする。まず自分の決まりを外し、外した後の答えが逆と同じなら外したまま（＝上の決まりに従う）、違えば逆を決まりとして入れる。
     外した後の答えは、その列の人（その区分の付いた人・区分なしの段の人）の答えで数える。区分の付け忘れの守りで「―」になった段のます目も、押すと「使える」の決まりが入る（2026-12-30） */
  function toggleCol(row, col) {
    var next = !colState(row, col).allow;
    var map = col.grp || !row.app ? cfg.grp : cfg.role, c = col.grp || col.tier;
    setIn(map, row.key, c, null);
    /* 訪問・通所（事務所の人にも現場の人にも付く列）は、事務所の段と現場の段の両方で同じ時だけ外したままにする */
    var same = colState(row, col).allow === next && (!col.any || colState(row, col, undefined, 'field').allow === next);
    if (!same) setIn(map, row.key, c, next);
  }
  function togglePerson(row, a) {
    var has = isObj(cfg.acct[a.email]) && isBool(cfg.acct[a.email][row.key]);
    setIn(cfg.acct, a.email, row.key, has ? null : !personState(row, a, false).allow);
  }

  // ── 左: 人と区分 ──
  var PICKS = [{ v: 'admin', role: 'admin', grp: null, t: ROLE.admin }]
    .concat(COLS.map(function (c) { return { v: c.id, role: c.any ? 'any' : c.tier, grp: c.grp, t: c.grp ? c.nm : c.nm + '（区分なし）' }; }));
  /* 事務所の人にも現場の人にも付く区分（訪問・通所）か。その人の行に今の段を添えて見分ける */
  function anyGrp(k) { return G.GROUPS.some(function (g) { return g.key === k && g.tier === 'any'; }); }
  function pickOf(a) { var g = grpOf(a); return g || roleOf(a); }
  function setPick(a, v) {
    var p = null; PICKS.forEach(function (x) { if (x.v === v) p = x; });
    if (!p) return;
    if (p.role === 'any') { /* 訪問・通所は段を変えない（保存してある段へ戻し、区分だけ付ける＝選び直しの途中の段を残さない）。管理者だった人は事務所の段にする */ if (a.role === 'admin') roleEdit[a.email] = 'office'; else delete roleEdit[a.email]; } else if (p.role === a.role) delete roleEdit[a.email]; else roleEdit[a.email] = p.role;
    if (p.grp) cfg.who[a.email] = p.grp; else delete cfg.who[a.email];
  }
  function countIn(col) {
    return accounts.filter(function (a) { return a.is_active && (col.any ? roleOf(a) !== 'admin' : roleOf(a) === col.tier) && grpOf(a) === col.grp; }).length;
  }
  function renderPeople() {
    var ul = $('people'); ul.textContent = '';
    var act = accounts.filter(function (a) { return a.is_active; }), off = accounts.filter(function (a) { return !a.is_active; });
    $('pp-n').textContent = '（' + act.length + '）';
    var order = { admin: 0, office: 1, field: 2 };
    act.slice().sort(function (x, y) { return order[x.role] - order[y.role]; }).forEach(function (a) {
      var isMe = !!me && a.email === me.email;
      var li = el('li', 'pp' + (sel === a.email ? ' sel' : ''));
      var b = el('button', 'pp-who'); b.type = 'button';
      b.appendChild(el('span', 'nm', a.label || '（名前なし）'));
      b.appendChild(el('span', 'em', mail(a.email) + (isMe ? '（自分）' : '') + (anyGrp(grpOf(a)) ? '・' + ROLE[roleOf(a)] : '')));
      b.setAttribute('aria-pressed', sel === a.email ? 'true' : 'false');
      b.setAttribute('aria-label', (a.label || mail(a.email)) + ' を選ぶ（表にこの人の列を出す）');
      b.addEventListener('click', function () { sel = sel === a.email ? null : a.email; render(); });
      li.appendChild(b);
      var s = el('select', 'pp-sel');
      s.setAttribute('aria-label', (a.label || mail(a.email)) + ' の区分');
      PICKS.forEach(function (p) {
        var o = el('option', null, p.t); o.value = p.v;
        // パスワード可の行（施設共有）は管理者にできない（データベースの約束）。Google なしの行は現場だけ（事務所・管理者は Google で入るため）
        if (p.role === 'admin' && a.allow_password) o.disabled = true;
        if (p.role !== 'field' && p.role !== 'any' && noMail(a.email)) o.disabled = true;
        s.appendChild(o);
      });
      s.value = pickOf(a);
      // 自分の行はここでは変えられない（自分を締め出さない）
      if (isMe || !canWrite || busy) s.disabled = true;
      if (roleEdit[a.email] || (cfg.who[a.email] || '') !== (baseFlat['who|' + a.email] || '')) s.classList.add('chg');
      s.addEventListener('change', function () { setPick(a, s.value); render(); });
      li.appendChild(s);
      ul.appendChild(li);
    });
    if (off.length) {
      var lo = el('li', 'pp off');
      lo.appendChild(el('span', 'nm', '停止中 ' + off.length + '人（ログインしても何も開けません）'));
      ul.appendChild(lo);
    }
  }

  // ── 右: アプリ × 区分 ──
  function cell(row, st, why, changed, own, label, onClick) {
    var td = el('td');
    if (why) { td.className = 'na'; td.textContent = why; return td; }
    var b = el('button', 'cell ' + (st.allow ? 'ok' : 'ng') + (changed ? ' chg' : '') + (own ? ' own' : ''));
    b.type = 'button';
    var yes = row.app && row.app.op ? '押せる' : '使える';
    b.appendChild(el('span', 't', st.allow ? yes : '―'));
    if (own) b.appendChild(el('span', 'bdg own', 'この人だけ'));
    var ng = !own && st.src === 'nogrp';   // 区分の付け忘れの守りで「―」（ほかの区分の列の「―」から決まる）
    if (ng) b.appendChild(el('span', 'bdg own', '区分なしの守り'));
    b.setAttribute('aria-pressed', st.allow ? 'true' : 'false');
    b.setAttribute('aria-label', label + '：' + (st.allow ? yes : (row.app && row.app.op ? '押せない' : '使えない')) + (own ? '（この人だけの決まり）' : '') + (ng ? '（区分の無い現場の人には出さない守り）' : '') + (changed ? '・未保存' : ''));
    if (!canWrite || busy) b.disabled = true;
    else b.addEventListener('click', function () { onClick(); render(); });
    td.appendChild(b);
    return td;
  }
  function colChanged(row, col) {
    var k = col.grp ? 'grp|' + row.key + '|' + col.grp : (row.app ? 'role|' + row.key + '|' + col.tier : 'grp|' + row.key + '|' + col.tier);
    var now = col.grp ? (cfg.grp[row.key] || {})[col.grp] : (row.app ? (cfg.role[row.key] || {})[col.tier] : (cfg.grp[row.key] || {})[col.tier]);
    return now !== baseFlat[k];
  }
  function renderTable() {
    var t = $('mx');
    t.textContent = '';
    var person = sel ? acctOf(sel) : null;
    if (person && (!person.is_active || roleOf(person) === 'admin')) person = null;
    var pcol = person ? pickOf(person) : null;
    var thead = el('thead'), hr = el('tr');
    var c0 = el('th', 'appc', 'アプリ'); c0.scope = 'col'; hr.appendChild(c0);
    var ca = el('th', 'col adm', ROLE.admin); ca.scope = 'col'; hr.appendChild(ca);
    COLS.forEach(function (c) {
      var th = el('th', 'col' + (pcol === c.id ? ' hl' : '') + (c.grp ? '' : ' tier')); th.scope = 'col';
      th.appendChild(el('span', 'nm', c.nm));
      th.appendChild(el('span', 'sub', c.sub + ' ' + countIn(c) + '人'));
      hr.appendChild(th);
    });
    if (person) {
      var tp = el('th', 'col pcol'); tp.scope = 'col';
      tp.appendChild(el('span', 'nm', person.label || mail(person.email)));
      tp.appendChild(el('span', 'sub', 'この人だけの決まり'));
      hr.appendChild(tp);
    }
    thead.appendChild(hr); t.appendChild(thead);
    var span = COLS.length + 2 + (person ? 1 : 0);
    secs.forEach(function (s) {
      var tb = el('tbody');
      var gr = el('tr', 'gh'), gh = el('th', null, s.title); gh.scope = 'colgroup'; gh.colSpan = span; gr.appendChild(gh); tb.appendChild(gr);
      s.rows.forEach(function (row) {
        var tr = el('tr');
        var th = el('th', 'appc'); th.scope = 'row';
        th.appendChild(el('span', 'nm', row.nm));
        var tags = [];
        if (!row.app && !row.adminOnly && !(G.softOfHref && G.softOfHref(row.href))) tags.push('メニューに出すかだけ');
        ['office', 'field'].forEach(function (r) { if (menuHide[r] && menuHide[r][row.href]) tags.push('メニューの設定で' + ROLE[r] + 'に非表示'); });
        if (isFixed(row)) tags.push('管理者と総務だけ（変えられません）');
        /* 「―」にするとデータの読み書きまで止まるアプリの印（給与・勤怠管理・受診連絡・本人指示 2027-01-02・文は仮置き） */
        if (row.app && !row.same && window.AACalc && window.AACalc.dbStop(row.app.key)) tags.push('「―」の人はデータの読み書きも止まります');
        if (tags.length) th.appendChild(el('span', 'sub', tags.join('・')));
        tr.appendChild(th);
        /* ほかの行と同じ決まりで動く行（誕生日一覧など）は、列に分けず1つのセルにまとめて中央に出す（列ごとに書くと文字が重なって読めないため・本人指示 2026-12-31） */
        if (row.same) {
          var ts = el('td', 'na same'); ts.colSpan = span - 1;
          ts.appendChild(el('span', 't', lockWhy(row, 'office', false)));
          tr.appendChild(ts); tb.appendChild(tr);
          return;
        }
        tr.appendChild(el('td', 'adm', '常に'));
        COLS.forEach(function (c) {
          var why = isFixed(row) ? fixedText(colState(row, c)) : lockWhy(row, c.any ? 'any' : c.tier, colHas(row, c));
          var td = cell(row, why ? null : colState(row, c), why, !why && colChanged(row, c), false, c.nm + (c.grp ? '' : '（区分なし）') + '・' + row.nm, function () { toggleCol(row, c); });
          if (pcol === c.id) td.classList.add('hl');
          tr.appendChild(td);
        });
        if (person) {
          var own = isObj(cfg.acct[person.email]) && isBool(cfg.acct[person.email][row.key]);
          var w = isFixed(row) ? fixedText(personState(row, person)) : lockWhy(row, roleOf(person), own);
          own = own && !w;
          var chg = !w && (cfg.acct[person.email] || {})[row.key] !== baseFlat['acct|' + person.email + '|' + row.key];
          var tdp = cell(row, w ? null : personState(row, person), w, chg, own, (person.label || mail(person.email)) + '・' + row.nm, function () { togglePerson(row, person); });
          tdp.classList.add('pcol');
          tr.appendChild(tdp);
        }
        tb.appendChild(tr);
      });
      t.appendChild(tb);
    });
  }
  function renderFixed() {
    var ul = $('fixed'); ul.textContent = '';
    G.FIXED.forEach(function (f) {
      var li = el('li');
      li.appendChild(el('span', 'nm', f.nm));
      li.appendChild(el('span', 'tag', '管理者＋2段階認証だけ'));
      ul.appendChild(li);
    });
  }
  function paintState() {
    var n = changes();
    $('state').textContent = !cfg ? '決まりを読めなかったので、変える・保存するはできません。ページを読み込み直してください。'
      : !canWrite ? '移行 0033 の適用の後に、変える・保存するができます。'
      : (n ? '保存していない変更が ' + n + ' か所あります。「保存する」を押すまで、メニューと各アプリには効きません。' : 'まだ保存していない変更はありません。');
    $('b-save').disabled = busy || !canWrite || !n;
    $('b-undo').disabled = busy || !n;
    $('b-reset').disabled = busy || !canWrite;
  }
  function render() {
    if (!cfg) { $('mx').textContent = ''; $('people').textContent = ''; paintState(); return; }   // 決まりを読めなかった時は表を描かない（ボタンだけ止める・2026-12-03）
    renderPeople();
    renderTable();
    paintState();
    tell();
  }

  /* 変更の記録・メニューの試し見・紙（app-access-more.js）へ、今の表を渡す窓口（読むだけ・本人指示 2027-01-02） */
  function tell() { try { document.dispatchEvent(new CustomEvent('aa:render')); } catch (e) { /* 知らせられなくても表は動く */ } }
  function cellText(row, c) {
    if (row.same) return '';
    if (isFixed(row)) return fixedText(colState(row, c));
    if (lockWhy(row, c.any ? 'any' : c.tier, colHas(row, c))) return '―';
    return colState(row, c).allow ? '使える' : '―';
  }
  window.AAView = {
    state: function () {
      return { ready: !!cfg, cfg: cfg ? toSave(cfg) : null, secs: secs, cols: COLS, accounts: accounts, menuDef: menuDef, menuCfg: menuClean,
        dirty: dirty(), busy: busy, admin: !!me && me.role === 'admin' };
    },
    cellText: cellText, grpName: grpName, msg: msg, friendly: friendly, missingFn: missingFn
  };

  // ── 保存 ──
  function movedNote(n) { return n ? '（' + n + '人の役割は変わっています。区分の決まりは保存できていません。ページを読み込み直してから、続きを変えてください）' : ''; }
  async function save(reset) {
    if (busy || !canWrite || !cfg) return;
    if (reset && !window.confirm('区分の決まり・役割の決まり・人の区分・人ごとの決まりを全部消して、既定（管理者・事務所は開ける・現場は開けない）に戻します。区分も消えるので、総務の人も給与を開けなくなります（区分を付け直すと戻ります）。人の役割（管理者・事務所・現場）は変えません。よろしいですか？')) return;
    var ups = reset ? [] : Object.keys(roleEdit).map(function (e) { return { email: e, to: roleEdit[e], a: acctOf(e) }; });
    var toAdmin = ups.filter(function (u) { return u.to === 'admin'; });
    if (toAdmin.length && !window.confirm('次の人を管理者にします。管理者は、すべてのアプリと、この画面・使える人の管理を使えます。よろしいですか？\n' +
      toAdmin.map(function (u) { return '・' + (u.a.label || mail(u.email)); }).join('\n'))) return;
    busy = true; render(); msg('');
    var moved = 0;
    try {
      /* 先に段（使える人の一覧の役割）を変える。途中で断られたら、決まりは保存せずに読み直す（変わった分を画面に合わせる） */
      for (var i = 0; i < ups.length; i++) {
        var r0 = await SUAuth.client().from('allowed_accounts').update({ role: ups[i].to }).eq('email', ups[i].email).select('email');
        if (r0.error) throw r0.error;
        if (!r0.data || !r0.data.length) throw new Error('役割を変えられませんでした（' + (ups[i].a.label || mail(ups[i].email)) + '）。');
        ups[i].a.role = ups[i].to; delete roleEdit[ups[i].email]; moved++;
      }
      var r = await SUAuth.client().rpc('app_access_put', { p_config: reset ? null : toSave(cfg), p_prev: updatedAt });
      if (r.error) throw r.error;
      if (!r.data || r.data.ok !== true) { msg((ERR[r.data && r.data.error] || '保存できませんでした。') + movedNote(moved), 'ng'); return; }
      updatedAt = r.data.updatedAt || null;
      if (reset) { cfg = cleanCfg(null); roleEdit = {}; }
      baseFlat = flat();
      msg(reset ? '既定に戻しました。メニューと各アプリを次に開いた時から効きます。' : '保存しました。メニューと各アプリを次に開いた時から効きます。', 'ok');
      try { document.dispatchEvent(new CustomEvent('aa:saved')); } catch (e2) { /* 記録の読み直しができないだけ */ }
    } catch (e) {
      msg(friendly(e) + movedNote(moved), 'ng');
    } finally {
      busy = false; render();
    }
  }

  async function start() {
    view('loading');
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
    // 読めなかった時は、変える・保存する・既定に戻すを止めてから知らせる（押すと読めていない決まりで書きに行くため・2026-12-03）
    try { await load(); } catch (e) { cfg = null; canWrite = false; view('admin'); msg(friendly(e), 'ng'); paintState(); return; }
    renderFixed();
    render();
    view('admin');
    try { document.dispatchEvent(new CustomEvent('aa:ready')); } catch (e3) { /* 足した節が出ないだけ */ }
  }

  $('b-save').addEventListener('click', function () { save(false); });
  $('b-reset').addEventListener('click', function () { save(true); });
  $('b-undo').addEventListener('click', function () {
    if (!cfg || busy) return;
    /* 読んだ時の形へ戻す（読み直す＝ほかの画面の保存も拾う） */
    msg(''); busy = true; render();
    load().then(function () { busy = false; render(); }, function (e) { busy = false; cfg = null; canWrite = false; msg(friendly(e), 'ng'); render(); });
  });
  window.addEventListener('beforeunload', function (e) { if (dirty()) { e.preventDefault(); e.returnValue = ''; return ''; } });
  start();
})();
