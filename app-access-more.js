/*
 * app-access-more.js — アプリの使える人（app-access.html）に足した4つの節の動き（本人指示 2027-01-02・文と位置は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 1. メニューの試し見 … 区分を選ぶと、その区分の人に今出るメニューのボタンを並べる。読むだけ（ログインし直さない・何も保存しない）。
 *      数えるのはメニューと同じ部品（app-access-calc.js の preview が su-app-gate.js・su-menu.js を呼ぶ）。今の表（保存していない変更を含む）で数える。
 * 2. 変更の記録（直近30日）… 共通 DB の操作の記録（統合 0300 の app_access_log）を読み、いつ・誰が・どのアプリのどの区分を・どう変えたかを出す。
 * 3. 退職した方に残っている端末 … 「自分の勤怠」で登録したスマホが残っている、退職日を過ぎた方（app_access_retired_list）。
 *      ［この人の端末をすべて取り消す］は2回押し（1回目で確かめの文に変わり、5秒の間にもう1回押した時だけ取り消す・app_access_retired_revoke）。
 * 4. 区分の表を紙に刷る … A4 1枚（区分 × アプリ）。印刷の部品は押した時に読む。施設情報が読めなければ刷らない（SUPrint.facGate）。
 * ★管理者（2段階認証まで）だけ。誰に答えるかは共通 DB が決める。口がまだ無い時は節に「まだ使えません」と出すだけ（表は今までどおり動く）。
 * ★氏名は画面の中だけ（textContent）。紙には氏名・メールアドレスを出さない。端末・URL・console に何も残さない。外部の AI へ送らない。
 * ★今の表は app-access.js の窓口（window.AAView）から読むだけで、決まりは書き換えない。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var V = window.AAView, C = window.AACalc;
  if (!V || !C) return;
  var PARTS = ['su-facility.js?v=2026-12-30', 'su-print.js?v=2026-11-13'];
  var STYLES = ['su-print.css?v=2026-11-13'];
  var ARM_MS = 5000;
  var ARM_MIN = 700;   // 1回目の後、この間は2回目を受けない（ダブルクリックの2打目で取り消さない）
  var started = false, logSeq = 0, retSeq = 0, armed = null, armTm = 0, armAt = 0, retBusy = false;
  var loading = null, cssDone = false, printing = false, clearTm = 0;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function rpc(name, args) { var c = window.SUAuth.client(); return args ? c.rpc(name, args) : c.rpc(name); }
  function say(id, text, kind) { var m = $(id); if (!m) return; m.className = 'msg ' + (kind || 'ng'); m.textContent = text || ''; }

  // ── 1. メニューの試し見 ──
  var PICKS = null;
  function picks(st) {
    if (PICKS) return PICKS;
    PICKS = [];
    st.cols.forEach(function (c) {
      if (c.any) {
        PICKS.push({ v: c.id + '@office', tier: 'office', grp: c.grp, t: c.nm + '（事務所の人）' });
        PICKS.push({ v: c.id + '@field', tier: 'field', grp: c.grp, t: c.nm + '（現場の人）' });
      } else PICKS.push({ v: c.id + '@' + c.tier, tier: c.tier, grp: c.grp, t: c.grp ? c.nm : c.nm + '（区分なし）' });
    });
    return PICKS;
  }
  function renderPreview() {
    var st = V.state(), box = $('pv-out'), sel = $('pv-sel');
    if (!box || !sel) return;
    if (!st.ready) { box.textContent = ''; return; }
    var ps = picks(st);
    if (!sel.options.length) ps.forEach(function (p) { var o = el('option', null, p.t); o.value = p.v; sel.appendChild(o); });
    var p = null; ps.forEach(function (x) { if (x.v === sel.value) p = x; });
    box.textContent = '';
    if (!p) return;
    var out = C.preview(window.SUAppGate, window.SUMenu, st.menuDef, st.menuCfg, st.cfg, p.tier, p.grp);
    if (!out) { $('pv-n').textContent = ''; $('pv-note').textContent = ''; box.appendChild(el('p', 'muted', 'メニューの並びを読めなかったので、試し見を出せません。ページを読み込み直してください。')); return; }
    var n = 0;
    out.forEach(function (s) {
      var d = el('div', 'pv-sec');
      d.appendChild(el('h3', 'pv-h', s.title));
      var ul = el('ul', 'pv-tiles');
      s.tiles.forEach(function (t) { ul.appendChild(el('li', null, t.nm)); n++; });
      d.appendChild(ul); box.appendChild(d);
    });
    $('pv-n').textContent = '（' + p.t + '・ボタン ' + n + ' 個）';
    $('pv-note').textContent = st.dirty ? 'まだ保存していない変更を含めた、今の表で数えています。' : '保存してある今の表で数えています。';
  }

  // ── 2. 変更の記録 ──
  function names(st) {
    var rows = Object.create(null), apps = Object.create(null);
    st.secs.forEach(function (s) { s.rows.forEach(function (r) { if (!r.same && !rows[r.key]) rows[r.key] = { nm: r.nm, op: !!(r.app && r.app.op) }; }); });
    (window.SUAppGate.APPS || []).forEach(function (a) { apps[a.key] = { nm: a.nm, op: !!a.op }; });
    var cols = Object.create(null); st.cols.forEach(function (c) { cols[c.id] = c.grp ? c.nm : c.nm + '（区分なし）'; });
    var who = Object.create(null); st.accounts.forEach(function (a) { who[a.email] = a.label || '（名前なし）'; });
    return {
      app: function (k) { return rows[k] || apps[k] || null; },
      col: function (k) { return cols[k] || ''; },
      person: function (e) { return who[e] || ''; },
      grp: function (k) { return V.grpName(k); }
    };
  }
  function drawLog(d) {
    var ul = $('lg-list'); ul.textContent = '';
    var st = V.state(), nm = names(st), rows = d && Array.isArray(d.rows) ? d.rows : [];
    if (!rows.length) { ul.appendChild(el('li', 'lg-none', 'この30日の間に、変更はありません。')); return; }
    rows.forEach(function (r) {
      var x = C.describe(r, nm);
      if (!x.head) return;
      var li = el('li', 'lg');
      var h = el('div', 'lg-h');
      h.appendChild(el('span', 'lg-at', C.when(r.at)));
      h.appendChild(el('span', 'lg-by', (nm.person(r.by) || r.byLabel || '（今は一覧に無い人）')));
      h.appendChild(el('span', 'lg-kind', x.head));
      li.appendChild(h);
      if (x.lines.length) {
        var ol = el('ul', 'lg-lines');
        x.lines.forEach(function (t) { ol.appendChild(el('li', null, t)); });
        li.appendChild(ol);
      }
      if (x.note) li.appendChild(el('p', 'muted', x.note));
      ul.appendChild(li);
    });
    if (!ul.firstChild) ul.appendChild(el('li', 'lg-none', 'この30日の間に、出せる記録はありません。'));
  }
  function loadLog() {
    var my = ++logSeq;
    say('lg-msg', '');
    $('lg-list').textContent = '';
    $('lg-list').appendChild(el('li', 'lg-none', '読んでいます…'));
    Promise.resolve(rpc('app_access_log', { p_days: 30 })).then(function (r) {
      if (my !== logSeq) return;
      $('lg-list').textContent = '';
      if (r.error) {
        say('lg-msg', V.missingFn(r.error) ? '変更の記録は、まだ使えません（データベースの準備待ちです）。' : V.friendly(r.error), V.missingFn(r.error) ? 'warn' : 'ng');
        return;
      }
      if (!r.data || r.data.ok !== true) { say('lg-msg', '変更の記録を読めませんでした。'); return; }
      drawLog(r.data);
    }, function (e) { if (my === logSeq) { $('lg-list').textContent = ''; say('lg-msg', V.friendly(e)); } });
  }

  // ── 3. 退職した方に残っている端末 ──
  function busy(on) { retBusy = on; var b = $('rt-reload'); if (b) b.disabled = on; }
  function disarm() { armed = null; if (armTm) { clearTimeout(armTm); armTm = 0; } }
  function ymd(s) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(String(s || '')); return m ? (+m[1]) + '年' + (+m[2]) + '月' + (+m[3]) + '日' : ''; }
  var retRows = [];
  function drawRet() {
    var ul = $('rt-list'); ul.textContent = '';
    if (!retRows.length) { ul.appendChild(el('li', 'lg-none', '退職した方に残っている端末はありません。')); return; }
    retRows.forEach(function (r) {
      var li = el('li', 'rt');
      var a = el('div', 'rt-who');
      a.appendChild(el('span', 'nm', r.name || '（名前なし）'));
      var last = C.when(r.lastUsedAt);
      a.appendChild(el('span', 'sub', '退職日 ' + ymd(r.retireDate) + '・残っている端末 ' + r.devices + '台' + (last ? '・最後に使った日時 ' + last : '・まだ使っていません')));
      li.appendChild(a);
      var on = armed === r.staffId;
      var b = el('button', 'btn ng rt-b' + (on ? ' arm' : ''), on ? 'もう一度押すと、' + r.devices + '台を取り消します' : 'この人の端末をすべて取り消す');
      b.type = 'button';
      b.disabled = retBusy;
      b.setAttribute('aria-label', (r.name || '（名前なし）') + ' さん：' + b.textContent);
      b.setAttribute('data-sid', r.staffId);
      b.addEventListener('click', function () { press(r); });
      li.appendChild(b);
      ul.appendChild(li);
    });
  }
  function press(r) {
    if (retBusy) return;
    if (armed !== r.staffId) {
      /* 1回目: 確かめの文に変えるだけ。5秒の間に同じ人のボタンをもう1回押した時だけ取り消す */
      disarm(); armed = r.staffId; armAt = Date.now();
      armTm = setTimeout(function () { disarm(); drawRet(); }, ARM_MS);
      say('rt-msg', (r.name || '（名前なし）') + ' さんの端末 ' + r.devices + '台を取り消します。よければ、5秒の間に同じボタンをもう一度押してください。', 'warn');
      drawRet();
      /* 作り直したボタンへ焦点を戻す（キーボードで続けて押せるように） */
      Array.prototype.forEach.call($('rt-list').querySelectorAll('button'), function (b) { if (b.getAttribute('data-sid') === r.staffId) { try { b.focus(); } catch (e) { /* 焦点を置けなくても動く */ } } });
      return;
    }
    if (Date.now() - armAt < ARM_MIN) return;   // 速すぎる2打目（ダブルクリック）は受けない
    disarm(); busy(true); drawRet();
    /* 取り消しの答えは、一覧の読み直しの番号で捨てない（必ず止めを外して結果を出す） */
    Promise.resolve(rpc('app_access_retired_revoke', { p_staff_id: r.staffId })).then(function (x) {
      busy(false);
      if (x.error) { say('rt-msg', V.friendly(x.error)); drawRet(); return; }
      var d = x.data;
      if (d && d.ok === true && typeof d.revoked === 'number') {
        say('rt-msg', d.revoked + '台を取り消しました。取り消した記録は、下の「変更の記録」に残ります。', 'ok');
      } else if (d && d.error === 'none') {
        say('rt-msg', '取り消す端末が、もうありませんでした（ほかの画面で先に取り消されています）。', 'warn');
      } else say('rt-msg', '取り消せませんでした。');
      loadRet(true); loadLog();
    }, function (e) { busy(false); say('rt-msg', V.friendly(e)); drawRet(); });
  }
  function loadRet(keepMsg) {
    var my = ++retSeq;
    if (!keepMsg) say('rt-msg', '');
    Promise.resolve(rpc('app_access_retired_list')).then(function (r) {
      if (my !== retSeq) return;
      if (r.error) {
        retRows = []; $('rt-list').textContent = '';
        say('rt-msg', V.missingFn(r.error) ? 'この一覧は、まだ使えません（データベースの準備待ちです）。' : V.friendly(r.error), V.missingFn(r.error) ? 'warn' : 'ng');
        return;
      }
      if (!r.data || r.data.ok !== true || !Array.isArray(r.data.rows)) { retRows = []; $('rt-list').textContent = ''; say('rt-msg', '一覧を読めませんでした。'); return; }
      retRows = r.data.rows.filter(function (x) {
        return x && typeof x.staffId === 'string' && x.staffId && typeof x.devices === 'number' && x.devices >= 1;
      });
      disarm(); drawRet();   // 届いた一覧は台数が変わっているかもしれないので、確かめは外す
    }, function (e) { if (my === retSeq) { retRows = []; $('rt-list').textContent = ''; say('rt-msg', V.friendly(e)); } });
  }

  // ── 4. 区分の表を紙に刷る ──
  function loadOne(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = src; s.onload = function () { ok(); }; s.onerror = function () { ng(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  function loadCss(href) {
    return new Promise(function (ok, ng) {
      var l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = href; l.onload = function () { ok(); }; l.onerror = function () { ng(new Error('load')); };
      document.head.appendChild(l);
    });
  }
  function loadParts() {
    if (window.SUPrint && window.SUFacility && cssDone) return Promise.resolve();
    if (!loading) {
      var css = cssDone ? Promise.resolve() : Promise.all(STYLES.map(loadCss)).then(function () { cssDone = true; });
      loading = Promise.all([css, PARTS.reduce(function (p, src) { return p.then(function () { return loadOne(src); }); }, Promise.resolve())])
        .then(function () { loading = null; }, function (e) { loading = null; throw e; });
    }
    return loading;
  }
  function fillSheet() {
    var st = V.state(), sh = C.sheet(st.secs, st.cols, V.cellText);
    var t = $('sh-table'); t.textContent = '';
    var thead = el('thead'), hr = el('tr');
    hr.appendChild(el('th', 'sh-app', 'アプリ'));
    hr.appendChild(el('th', null, '管理者'));
    sh.cols.forEach(function (c) { hr.appendChild(el('th', null, c)); });
    thead.appendChild(hr); t.appendChild(thead);
    var span = sh.cols.length + 2, anyStop = false;
    sh.groups.forEach(function (g) {
      var tb = el('tbody');
      var gr = el('tr', 'sh-g'), gh = el('th', null, g.title); gh.colSpan = span; gr.appendChild(gh); tb.appendChild(gr);
      g.rows.forEach(function (r) {
        var tr = el('tr');
        tr.appendChild(el('th', 'sh-app', r.nm + (r.stop ? ' ※' : '')));
        if (r.stop) anyStop = true;
        if (r.same) { var td = el('td', 'sh-same', '「' + r.same + '」と同じ'); td.colSpan = span - 1; tr.appendChild(td); }
        else { tr.appendChild(el('td', null, '○')); r.cells.forEach(function (c) { tr.appendChild(el('td', c === '○' ? null : 'sh-ng', c)); }); }
        tb.appendChild(tr);
      });
      t.appendChild(tb);
    });
    $('sh-stop').hidden = !anyStop;
    $('aa-sheet').className = 'aa-sheet sz' + C.sheetSize(sh.n);
  }
  function done() {
    printing = false;
    if (clearTm) { clearTimeout(clearTm); clearTm = 0; }
    document.documentElement.classList.remove('su-aa-print');
    var sh = $('aa-sheet'); if (sh) sh.hidden = true;
  }
  function go() {
    /* 施設情報を待つ間に表を変えた・保存を始めた時は刷らない */
    var now = V.state();
    if (!now.ready || now.dirty || now.busy) { printing = false; V.msg('保存していない変更があります。「保存する」か「変更を取り消す」を押してから、紙に刷ってください。', 'warn'); return; }
    fillSheet();
    $('aa-sheet').hidden = false;
    document.documentElement.classList.add('su-aa-print');
    try { if (window.SUPrint && window.SUPrint.fillHeads) window.SUPrint.fillHeads($('aa-sheet')); } catch (e) { /* 見出しは beforeprint でも入る */ }
    clearTm = setTimeout(done, 60000);   // afterprint が来ない端末（iOS など）の保険
    window.print();
  }
  function print() {
    if (printing) return;
    var st = V.state();
    if (!st.ready) return;
    if (st.dirty) { V.msg('保存していない変更があります。「保存する」か「変更を取り消す」を押してから、紙に刷ってください。', 'warn'); return; }
    printing = true;
    V.msg('');
    loadParts().then(function () {
      var ran = false;
      return Promise.resolve(window.SUPrint.facGate(function () { ran = true; go(); }, function (m) { V.msg(m || '施設情報が読めません。', 'ng'); }))
        .then(function () { if (!ran) printing = false; });
    }).catch(function () { printing = false; V.msg('印刷の部品を読めませんでした。電波・Wi-Fi を確かめてから、もう一度押してください。', 'ng'); });
  }

  function start() {
    var st = V.state();
    if (started || !st.admin) return;
    started = true;
    $('v-more').hidden = false;
    $('b-print').hidden = false;
    renderPreview();
    loadLog();
    loadRet();
  }
  document.addEventListener('aa:ready', start);
  document.addEventListener('aa:render', function () { if (started) renderPreview(); });
  document.addEventListener('aa:saved', function () { if (started) loadLog(); });
  $('pv-sel').addEventListener('change', renderPreview);
  $('lg-reload').addEventListener('click', loadLog);
  $('rt-reload').addEventListener('click', function () { if (retBusy) return; disarm(); loadRet(); });
  $('b-print').addEventListener('click', print);
  window.addEventListener('afterprint', function () { if (printing) done(); });
})();
