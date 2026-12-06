/* resident-photo.js — 入居者マスタの顔写真（詳細画面のひと目カード）と「🖼️ 写真つき一覧」（window.RMPhoto・2026-12-02 新設・本人指示 2026-12-02）
 *
 * resident-master.js より前に読み込む。中で使う画面の名前（devGen・curResident・getDeviceRole・shBase・bkOf・fullOf・fullMap・bkRows・
 * histDiseases・esc・toast・todayISO・fmtJDate・renderRoster・rmPrint_・shViewActive_ など）は、呼ばれた時に読む（読み込みの時には読まない）。
 *
 * 約束:
 *   ・写真の読み書きは共通部品 SUResPhoto（su-res-photo.js）だけ。写真・選んだ方の番号はメモリだけに持つ（端末に残すのは一覧の表示の選び 'all'/'pick' だけ）
 *   ・現場の端末では写真も一覧も出さない（呼ばない）。写真を出す・貼るのは、事務所・管理者としてログインしている事務所の端末だけ
 *   ・別の方を開いた・用途が現場へ変わった後に届いた答えは捨てる（端末の世代 devGen・開いている方・開いた回ごとの印で比べる）
 *   ・紙の様式（A4 様式・個票など既存の印刷）は変えない。詳細画面の写真は画面だけ（.glance は紙に出ない）
 *   ・写真つき一覧の紙は SUPrint の 'pho'（A4 縦・仮置き）。1人のカードはページをまたがない
 */
(function (g) {
  'use strict';
  if (g.RMPhoto) return;
  var MODE_KEY = 'rmaster_pho_mode';   /* 端末に残すのは 'all' / 'pick' だけ（氏名・番号は残さない） */

  var cfgDone = false;
  function P() {
    var p = g.SUResPhoto || null;
    if (p && !cfgDone && typeof g.msAuthLoad_ === 'function') { cfgDone = true; p.configure({ authLoad: g.msAuthLoad_ }); }
    return p;
  }
  function C() { return g.ResPhotoCalc || null; }
  function E(s) { return (typeof g.esc === 'function') ? g.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function field() { try { return typeof g.getDeviceRole === 'function' && g.getDeviceRole() === 'field'; } catch (e) { return true; } }
  function gen() { return typeof g.devGen === 'number' ? g.devGen : 0; }
  function say(m) { try { if (typeof g.toast === 'function') g.toast(m); } catch (e) { /* 何もしない */ } }
  function note(where, code) { try { if (typeof g.rmNote_ === 'function') g.rmNote_(where, code); } catch (e) { /* 何もしない */ } }
  function msg(k) { var c = C(); return (c && c.MSG && c.MSG[k]) || '写真を扱えませんでした'; }
  function confirmDo(text) {
    try { if (g.SUDialog && typeof g.SUDialog.confirm === 'function') return Promise.resolve(g.SUDialog.confirm(text)); } catch (e) { /* 下へ */ }
    try { return Promise.resolve(!!g.confirm(text)); } catch (e) { return Promise.resolve(false); }
  }
  /* 形を確かめた写真だけを img に入れる（文字列の連結で src を作らない） */
  function makeImg(url, name, cls) {
    var c = C();
    if (!c || !c.photoOk(url)) return null;
    var im = g.document.createElement('img');
    im.className = cls; im.alt = name ? (name + 'さんの写真') : 'この方の写真'; im.decoding = 'sync';
    im.src = url;
    return im;
  }

  /* ═══════════ 詳細画面（ひと目カード）の写真 ═══════════ */
  var D = { mem: null, seq: 0 };
  function dStale(mem, dg) {
    var cr = g.curResident;
    return dg !== gen() || field() || D.mem !== mem || !cr || String(cr.id) !== mem.id;
  }
  function reset() { D.mem = null; }

  /* 枠の中身を今の状態で描く。枠が無ければ作る（ひと目カードの先頭） */
  function dPaint() {
    var mem = D.mem, box = g.document.getElementById('viewBox');
    if (!box) return;
    var gl = box.querySelector('.glance');
    if (!gl) return;
    var slot = gl.querySelector('.rph-box');
    if (!mem || mem.state === 'off' || field()) { if (slot) slot.parentNode.removeChild(slot); gl.classList.remove('rph-on'); return; }
    if (!slot) {
      /* 見出し（氏名）の後に置く。並びは CSS の格子で左へ出す（読み上げ・文字の順は氏名が先） */
      slot = g.document.createElement('div'); slot.className = 'rph-box';
      var hd = gl.querySelector('.glance-hd');
      gl.insertBefore(slot, hd ? hd.nextSibling : gl.firstChild); gl.classList.add('rph-on');
      dBind(slot);
    }
    var nm = String((g.curResident && g.curResident.name) || '');
    var fig = g.document.createElement('div');
    fig.className = 'rph-fig';
    var im = (mem.state === 'ok' && mem.photo) ? makeImg(mem.photo, nm, 'rph-img') : null;
    if (im) fig.appendChild(im);
    else { var s = g.document.createElement('span'); s.className = 'rph-none'; s.textContent = mem.state === 'load' ? '読み込み中…' : '写真なし'; fig.appendChild(s); }
    var h = '';
    var can = mem.can && mem.state === 'ok';
    if (can) {
      h += '<button type="button" class="rph-btn" data-rph="pick"' + (mem.busy ? ' disabled' : '') + '>' + (mem.photo ? '写真を変える' : '📷 写真を貼る') + '</button>';
      if (mem.photo) h += '<button type="button" class="rph-btn" data-rph="del"' + (mem.busy ? ' disabled' : '') + '>写真を外す</button>';
      h += '<input type="file" accept="image/*" class="rph-file" hidden tabindex="-1" aria-hidden="true">';
    }
    if (mem.state === 'err') h += '<button type="button" class="rph-btn" data-rph="retry">もう一度読む</button>';
    var line = mem.busy || mem.msg || (mem.state === 'nofunc' ? msg('nofunc') : (mem.state === 'err' ? msg('readfail') : ''));
    if (line) h += '<p class="rph-msg" role="status">' + E(line) + '</p>';
    if (can) h += '<p class="rph-hint">ここへ写真を落としても貼れます</p>';
    slot.innerHTML = h;
    slot.insertBefore(fig, slot.firstChild);
    slot.classList.toggle('rph-drop', !!can);
  }
  function dBind(slot) {
    slot.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-rph]') : null;
      if (!b || b.disabled) return;
      var k = b.getAttribute('data-rph');
      if (k === 'pick') { var f = slot.querySelector('.rph-file'); if (f) { f.value = ''; f.click(); } }
      else if (k === 'del') dDelete();
      else if (k === 'retry') { if (D.mem) { var rm = D.mem; rm.state = 'load'; rm.msg = '';
        if (rm.can) dLoad(rm);
        else { var rdg = gen(); dPaint(); P().usable().then(function (u) { if (dStale(rm, rdg)) return; if (!u.ok) { rm.state = (u.why === 'line') ? 'err' : 'off'; dPaint(); return; } rm.can = true; dLoad(rm); }); } } }
    });
    slot.addEventListener('change', function (e) {
      var f = e.target;
      if (!f || !f.classList || !f.classList.contains('rph-file')) return;
      var file = f.files && f.files[0];
      f.value = '';
      if (file) dUpload(file);
    });
    slot.addEventListener('dragover', function (e) {
      if (!D.mem || !D.mem.can || D.mem.busy || D.mem.state !== 'ok') return;
      e.preventDefault(); slot.classList.add('rph-over');
      try { e.dataTransfer.dropEffect = 'copy'; } catch (er) { /* 何もしない */ }
    });
    slot.addEventListener('dragleave', function () { slot.classList.remove('rph-over'); });
    slot.addEventListener('drop', function (e) {
      slot.classList.remove('rph-over');
      if (!D.mem || !D.mem.can || D.mem.busy || D.mem.state !== 'ok') return;
      e.preventDefault();
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) dUpload(file);
    });
  }
  function dLoad(mem) {
    var dg = gen();
    dPaint();
    P().get([mem.id]).then(function (x) {
      if (dStale(mem, dg)) return;
      if (x.kind === 'ok') { var row = x.map[mem.id]; mem.photo = row ? row.photo : null; mem.rev = row ? row.rev : null; mem.state = 'ok'; }
      else if (x.kind === 'nofunc') mem.state = 'nofunc';
      else if (x.kind === 'field' || x.kind === 'nologin' || x.kind === 'denied') mem.state = 'off';
      else { mem.state = 'err'; if (x.kind === 'fail') note('res_photo_get', x.code); }
      dPaint();
    });
  }
  /* 詳細画面を描いた後に呼ぶ（renderView の最後）。同じ方の描き直しでは取り直さない */
  function paintDetail(r) {
    try {
      if (!P() || !C() || field() || !r || r.id == null || r.id === '') return;
      var id = String(r.id);
      if (D.mem && D.mem.id === id) { dPaint(); return; }
      var mem = { id: id, seq: ++D.seq, state: 'load', photo: null, rev: null, can: false, busy: '', msg: '' };
      D.mem = mem;
      var dg = gen();
      P().usable().then(function (u) {
        if (dStale(mem, dg)) return;
        /* 通信の失敗（why:'line'）は「もう一度読む」を出す（枠ごと消すとログイン中の管理者が原因を取り違えた・全体の見直し 2026-12-03） */
        if (!u.ok) { mem.state = (u.why === 'line') ? 'err' : 'off'; dPaint(); return; }
        mem.can = true;
        dLoad(mem);
      });
    } catch (e) { /* 写真が出ないだけで画面は動く */ }
  }
  function dUpload(file) {
    var mem = D.mem; if (!mem || mem.busy || !mem.can) return;
    var dg = gen();
    mem.busy = '写真を縮めています…'; mem.msg = ''; dPaint();
    P().shrink(file).then(function (s) {
      if (dStale(mem, dg)) return null;
      if (!s.ok) { mem.busy = ''; mem.msg = s.msg; dPaint(); say(s.msg); return null; }
      mem.busy = '保存しています…'; dPaint();
      listForget(mem.id);   /* 送る時にも一覧の控えを捨てる（答えを待つ間に一覧へ戻っても古い写真を出さない） */
      return P().put(mem.id, s.dataUrl, mem.photo ? mem.rev : null).then(function (x) {
        listForget(mem.id);   /* 成功・衝突・失敗のどれでも、画面が古くなっていても先に捨てる（書いたかもしれないため） */
        if (dStale(mem, dg)) return;
        mem.busy = '';
        if (x.kind === 'ok') { mem.photo = s.dataUrl; mem.rev = x.rev; mem.msg = ''; dPaint(); say('写真を保存しました'); listForget(mem.id); return; }
        dFail(mem, x, 'res_photo_put');
      });
    }).catch(function () { if (!dStale(mem, dg)) { mem.busy = ''; mem.msg = msg('fail'); dPaint(); } });
  }
  function dFail(mem, x, where) {
    if (x.kind === 'conflict') { mem.msg = msg('conflict'); say(msg('conflict')); listForget(mem.id); dLoad(mem); return; }
    var m = x.kind === 'nofunc' ? msg('nofunc') : x.kind === 'denied' ? msg('denied') : x.kind === 'line' ? msg('line') : msg('fail');
    if (x.kind === 'fail' || x.kind === 'bad') note(where, x.code || x.kind);
    mem.msg = m; dPaint(); say(m);
  }
  function dDelete() {
    var mem = D.mem; if (!mem || mem.busy || !mem.can || !mem.photo) return;
    var dg = gen(), nm = String((g.curResident && g.curResident.name) || '');
    confirmDo((nm ? nm + 'さんの写真' : 'この方の写真') + 'を外します。よろしいですか？').then(function (ok) {
      if (!ok || dStale(mem, dg) || mem.busy) return null;
      mem.busy = '写真を外しています…'; mem.msg = ''; dPaint();
      listForget(mem.id);
      return P().del(mem.id, mem.rev).then(function (x) {
        listForget(mem.id);   /* 成功・衝突・失敗のどれでも、画面が古くなっていても先に捨てる */
        if (dStale(mem, dg)) return;
        mem.busy = '';
        if (x.kind === 'ok') { mem.photo = null; mem.rev = null; dPaint(); say('写真を外しました'); listForget(mem.id); return; }
        dFail(mem, x, 'res_photo_del');
      });
    }).catch(function () { if (!dStale(mem, dg)) { mem.busy = ''; mem.msg = msg('fail'); dPaint(); } });
  }

  /* ═══════════ 写真つき一覧（表示 'pho'） ═══════════ */
  var L = { mode: 'all', picked: Object.create(null), photos: Object.create(null), ph: 'idle', key: '', gen: 0, refs: null, focus: null };
  try { var m0 = g.localStorage.getItem(MODE_KEY); L.mode = (m0 === 'pick') ? 'pick' : 'all'; } catch (e) { L.mode = 'all'; }
  function purge() {
    L.picked = Object.create(null); L.photos = Object.create(null); L.ph = 'idle'; L.key = ''; L.gen++; L.refs = null;
    D.mem = null;
  }
  function listForget(id) { if (L.photos[id] !== undefined) delete L.photos[id]; L.key = ''; if (L.ph === 'load') { L.gen++; L.ph = 'idle'; } }
  function base() { try { return typeof g.shBase === 'function' ? g.shBase() : []; } catch (e) { return []; } }
  function showIds() {
    var c = C(); if (!c) return [];
    return c.pickIds(L.mode, base().map(function (r) { return r.id; }), L.picked);
  }
  function dash(t) { t = String(t == null ? '' : t).trim(); return t ? E(t) : '<span class="pho-dash">—</span>'; }
  function ymdTx(s) { var p = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return p ? (+p[1]) + '/' + (+p[2]) + '/' + (+p[3]) : String(s || '').trim(); }
  function cardHtml(r0) {
    var c = C(), b = g.bkOf(r0), rec = g.fullOf(r0);
    var id = String(r0.id), nm = String(b.name || '');
    var bd = String(b.birthDate || '').trim();
    var age = c.ageOn(bd, typeof g.todayISO === 'function' ? g.todayISO() : '');
    var bdTx = bd ? ((typeof g.fmtJDate === 'function' ? g.fmtJDate(bd) : bd) + '生' + (age != null ? '（' + age + '歳）' : '')) : '';
    var sub = [String(b.gender || '').trim(), bdTx].filter(Boolean).join('　');
    var cs = String(b.careCertStart || '').trim(), ce = String(b.careCertEnd || '').trim();
    var cert = (cs || ce) ? (ymdTx(cs) + '〜' + ymdTx(ce)) : '';
    var lv = String(b.careLevel || '').trim();
    var doc = [String(b.hospital || '').trim().replace(/\n+/g, '・'), String(b.doctor || '').trim().replace(/\n+/g, '・')].filter(Boolean).join('　');
    var none = '<span class="pho-dash">取得できず</span>';
    var dis = rec ? dash(typeof g.histDiseases === 'function' ? g.histDiseases(rec) : '') : none;
    var past = rec ? dash(rec.pastHistory) : none;
    var meds = rec ? rec.medsRegular : b.medsRegular;
    function item(k, v, wide) { return '<div class="pho-it' + (wide ? ' pho-w' : '') + '"><dt>' + E(k) + '</dt><dd>' + v + '</dd></div>'; }
    return '<article class="pho-card" data-id="' + E(id) + '">' +
      '<div class="pho-fig" data-pho-fig="' + E(id) + '"><span class="pho-none">写真なし</span></div>' +
      '<div class="pho-main">' +
        '<div class="pho-hd">' + (b.room ? '<span class="pho-room">居室 ' + E(b.room) + '</span>' : '') +
          '<span class="pho-name">' + E(nm) + '</span>' + (b.kana ? '<span class="pho-kana">' + E(b.kana) + '</span>' : '') + '</div>' +
        (sub ? '<div class="pho-sub">' + E(sub) + '</div>' : '') +
        '<dl class="pho-dl">' +
          item('介護度・認定期間', lv || cert ? E([lv, cert].filter(Boolean).join('　')) : dash('')) +
          item('主治医', dash(doc)) +
          item('治療中の病気', dis) +
          item('既往歴', past) +
          item('定期薬', dash(meds), true) +
          item('頓服・外用等', dash(b.medsPrn)) +
          item('注意を要する薬剤', dash(b.highRiskMeds)) +
        '</dl>' +
      '</div>' +
    '</article>';
  }
  function sheetHtml() {
    var fm = g.fullMap, bk = g.bkRows;
    if (!fm || !bk) {
      var bad = !g.fullLoading && !g.bkLoading && (g.fullErr || g.bkErr);
      return '<div class="sh-sheet pho-sheet" id="phoSheet"><div class="loading">' + E(dataNote() || '取得しています…') +
        (bad ? E('　上の「🔄 最新に取り直す」を押して、もう一度取ってください') : '') + '</div></div>';
    }
    var list = base(), ids = showIds(), want = Object.create(null);
    ids.forEach(function (k) { want[k] = 1; });
    var rows = list.filter(function (r) { return want[String(r.id)]; });
    if (!rows.length) return '<div class="sh-sheet pho-sheet" id="phoSheet"><div class="empty">' +
      (L.mode === 'pick' ? '一覧に出す方を、上の一覧で選んでください' : '在籍者が居ません') + '</div></div>';
    return '<div class="sh-sheet pho-sheet" id="phoSheet" data-ph="' + E(L.ph) + '">' +
      '<div class="sh-hd su-print-head-host"><div class="st1">写真つき一覧</div><span class="su-print-head su-print-head-abs" data-su-print-head="name date"></span></div>' +
      '<div class="pho-list">' + rows.map(cardHtml).join('') + '</div>' +
      '<div class="sh-ft">' + rows.length + '名　／　対象 在籍のみ・五十音順' + (L.mode === 'pick' ? '（選んだ方だけ）' : '') + '</div>' +
    '</div>';
  }
  function pickHtml() {
    if (L.mode !== 'pick') return '';
    var list = base(), n = 0;
    var items = list.map(function (r) {
      var id = String(r.id), on = !!L.picked[id]; if (on) n++;
      return '<label class="pho-pk"><input type="checkbox" data-pk-id="' + E(id) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="pho-pk-r">' + E(r.room || '—') + '</span><span class="pho-pk-n">' + E(r.name || '') + '</span></label>';
    }).join('');
    return '<div class="pho-pick" role="group" aria-label="一覧に出す方を選ぶ">' +
      '<div class="pho-pick-hd"><span class="pho-pick-n" aria-live="polite">' + n + '名を選んでいます</span>' +
      '<button type="button" data-pk="all">全部選ぶ</button><button type="button" data-pk="none">全部外す</button></div>' +
      '<div class="pho-pick-list">' + (items || '<span class="pho-dash">在籍者が居ません</span>') + '</div></div>';
  }
  /* renderRoster から呼ぶ。同じ母集団・同じデータの時は作り直さない（検索の1打鍵ごとに通るため） */
  function listRender(box) {
    try {
      if (!C() || field()) { box.innerHTML = '<div class="empty">この端末では写真つき一覧を使えません</div>'; return; }
      /* 名簿の控えの無い端末でこの表示のまま開くと、名簿が届く前に病名・定期薬の取得が「在籍者が居ません」で止まる。
         名簿が届いて在籍者が居る時だけ、1回取り直す（通信の失敗では取り直さない＝繰り返しにならない） */
      /* 名簿が届く前に呼ばれた取得は、知らせを出さずに待つ（2026-12-03）。届いた後は、その時と「在籍者が居ません」の時に取り直す */
      if (!g.fullMap && !g.fullLoading && (g.fullErr === '在籍者が居ません' || !g.fullErr) && base().length && typeof g.fullEnsure === 'function') g.fullEnsure(false);
      if (!g.bkRows && !g.bkLoading && !g.bkErr && base().length && typeof g.bkEnsure === 'function') g.bkEnsure(false);
      var refs = [g.roster, g.fullMap, g.bkRows, g.fullBad, L.mode, g.fullErr, g.bkErr, !!g.fullLoading, !!g.bkLoading];
      var root = box.firstElementChild;
      if (root && root.id === 'phoRoot' && L.refs && refs.every(function (x, i) { return x === L.refs[i]; })) { afterSheet(); return; }
      L.refs = refs;
      box.innerHTML = '<div id="phoRoot">' + pickHtml() + '<div id="phoWrap">' + sheetHtml() + '</div></div>';
      var pk = box.querySelector('.pho-pick'); if (pk) pickBind(pk);
      afterSheet();
    } catch (e) { box.innerHTML = '<div class="empty">写真つき一覧を作れませんでした</div>'; note('写真つき一覧', 'render'); }
  }
  function redrawSheet() {
    var w = g.document.getElementById('phoWrap'); if (!w) return;
    w.innerHTML = sheetHtml();
    var n = g.document.querySelector('.pho-pick-n');
    if (n) n.textContent = Object.keys(L.picked).filter(function (k) { return L.picked[k]; }).length + '名を選んでいます';
    afterSheet();
  }
  function pickBind(pk) {
    pk.addEventListener('change', function (e) {
      var t = e.target; if (!t || !t.getAttribute) return;
      var id = t.getAttribute('data-pk-id'); if (id == null) return;
      if (t.checked) L.picked[id] = true; else delete L.picked[id];
      redrawSheet();
    });
    pk.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-pk]') : null; if (!b) return;
      var on = b.getAttribute('data-pk') === 'all';
      L.picked = Object.create(null);
      if (on) base().forEach(function (r) { L.picked[String(r.id)] = true; });
      Array.prototype.forEach.call(pk.querySelectorAll('input[data-pk-id]'), function (x) { x.checked = on; });
      redrawSheet();
    });
  }
  function afterSheet() {
    paintImgs();
    var sh = g.document.getElementById('phoSheet');
    if (sh && sh.querySelector('.pho-card')) ensurePhotos();
    paintBar();
    focusTry();
  }
  /* ═══════════ 開いた時にその方のカードへ送る（フェイスシートの入口 ?view=pho&id=番号・2026-12-06・仮置き） ═══════════
     ・受けるのは番号だけ（su-resident-hop.js と同じ形）。番号はメモリだけに持ち、1回送ったら捨てる（端末に残さない）
     ・カードが出来るまで（介護度・病名の読み取りが届くまで）待つ。読み終えてもその方のカードが無い時（知らない番号・退去）は何もしない＝今の一覧の先頭のまま。
       「選んだ方だけ」の表示の時は、在籍の名簿に居ればその方を選んだ方に足す（メモリだけ）
     ・現場の端末では何もしない。職員がタブを選び直した時は捨てる（遅れて届いた読み取りで画面を動かさない）
     ・目立たせる枠は画面だけ（紙は変えない・resident-photo.css の @media screen） */
  var FOCUS_RE = /^[0-9A-Za-z_-]{1,32}$/;
  function focusTo(id) {
    id = id == null ? '' : String(id).trim();
    L.focus = (FOCUS_RE.test(id) && !field()) ? id : null;
    if (L.focus) focusTry();
  }
  function focusTry() {
    if (!L.focus) return;
    if (field()) { L.focus = null; return; }
    var sh = g.document.getElementById('phoSheet'); if (!sh) return;
    /* 「選んだ方だけ」の表示で来た時は、その方を選んだ方に足して描き直す（選びはメモリだけ・在籍の名簿に居る方だけ・表示の選びは変えない） */
    if (L.mode === 'pick' && !L.picked[L.focus] && g.fullMap && g.bkRows && base().some(function (r) { return String(r.id) === L.focus; })) {
      L.picked[L.focus] = true;
      var pk = g.document.querySelectorAll('.pho-pick input[data-pk-id]');
      for (var j = 0; j < pk.length; j++) { if (pk[j].getAttribute('data-pk-id') === L.focus) pk[j].checked = true; }
      redrawSheet();   /* 描き直しの後の afterSheet がもう一度ここへ来て、カードへ送る */
      return;
    }
    var cards = sh.querySelectorAll('.pho-card');
    if (!cards.length) {
      /* 読み終えたのに一人も出ていない（在籍者0名・選んだ方0名）時だけ捨てる。読み取り中・失敗の時は待つ（取り直しで出来る） */
      if (g.fullMap && g.bkRows && !g.fullLoading && !g.bkLoading) L.focus = null;
      return;
    }
    var want = L.focus, hit = null;
    L.focus = null;
    for (var i = 0; i < cards.length; i++) { if (cards[i].getAttribute('data-id') === want) { hit = cards[i]; break; } }
    if (!hit) return;
    hit.classList.add('pho-focus');
    hit.setAttribute('tabindex', '-1');
    try { hit.scrollIntoView({ block: 'start' }); } catch (e) { note('写真つき一覧', 'focus'); }
    try { hit.focus({ preventScroll: true }); } catch (e) { /* 古いブラウザは焦点を当てずに続ける */ }
  }
  function paintImgs() {
    var sh = g.document.getElementById('phoSheet'); if (!sh) return;
    Array.prototype.forEach.call(sh.querySelectorAll('.pho-card'), function (card) {
      var id = card.getAttribute('data-id'), fig = card.querySelector('.pho-fig'); if (!fig) return;
      var url = L.photos[id], cur = fig.querySelector('img');
      if (url) {
        if (cur && cur.getAttribute('src') === url) return;
        var nmEl = card.querySelector('.pho-name');
        var im = makeImg(url, nmEl ? nmEl.textContent : '', 'pho-img');
        if (im) { fig.textContent = ''; fig.appendChild(im); }
      } else if (cur) { fig.innerHTML = '<span class="pho-none">写真なし</span>'; }
    });
    if (sh.querySelector('.pho-card')) sh.setAttribute('data-ph', L.ph);
  }
  function ensurePhotos() {
    var P0 = P(); if (!P0) { L.ph = 'off'; return; }
    var ids = showIds(), key = ids.join('\n');
    if (L.key === key && L.ph !== 'idle') return;
    L.key = key; var my = ++L.gen, dg = gen();
    L.ph = 'load'; paintImgs(); paintBar();
    function stale() { return my !== L.gen || dg !== gen() || field(); }
    P0.usable().then(function (u) {
      if (stale()) return null;
      if (!u.ok) { L.ph = (u.why === 'line') ? 'err' : 'off'; return null; }   // 通信の失敗は「写真を読めませんでした」（ログインしていない、とは出さない）
      return P0.get(ids).then(function (x) {
        if (stale()) return;
        ids.forEach(function (k) { if (x.map[k]) L.photos[k] = x.map[k].photo; else if (x.kind === 'ok') delete L.photos[k]; });
        L.ph = x.kind === 'ok' ? 'done' : (x.kind === 'nofunc' ? 'nofunc' : 'err');
        if (x.kind === 'fail') note('res_photo_get', x.code);
      });
    }).then(function () {
      if (stale()) return;
      if (L.ph === 'load') L.ph = 'off';
      paintImgs(); paintBar();
    });
  }
  function dataNote() {
    var a = [];
    if (g.fullLoading) a.push('取得しています… ' + (g.fullDone || 0) + ' / ' + (g.fullTotal || 0) + '名');
    else if (g.fullErr) a.push(String(g.fullErr));
    else if (!g.fullMap) a.push(typeof g.fullWaitRoster_ === 'function' && g.fullWaitRoster_() ? String(g.FULL_WAIT_NOTE) : '未取得');   /* 名簿待ちの時は原因を出す（2026-12-03） */
    else if (g.fullBad && g.fullBad.length) a.push('取得できなかった方が ' + g.fullBad.length + '名います');
    if (g.bkLoading) a.push('介護度・主治医を取得しています…');
    else if (g.bkErr) a.push('介護度・主治医を取得できませんでした（' + g.bkErr + '）');
    else if (!g.bkRows) a.push('介護度・主治医が未取得です');
    return a.join('　／　');
  }
  function photoNote() {
    if (L.ph === 'load') return '写真を読み込んでいます…';
    if (L.ph === 'off') return '写真は、事務所・管理者としてログインしている時だけ出ます';
    if (L.ph === 'nofunc') return msg('nofunc') + '（写真なしで出しています）';
    if (L.ph === 'err') return '写真を読めませんでした（写真なしで出しています）';
    return '';
  }
  /* 帳票の帯（#phoBar）。表示の切り替えのたびに paintShBars から呼ぶ */
  function paintBar() {
    var bar = g.document.getElementById('phoBar'); if (!bar) return;
    var on = g.curView === 'pho' && !field();
    bar.style.display = on ? 'flex' : 'none';
    if (!on) return;
    Array.prototype.forEach.call(bar.querySelectorAll('[data-pm]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-pm') === L.mode ? 'true' : 'false');
    });
    var st = g.document.getElementById('phoStatus');
    if (st) st.textContent = [dataNote(), photoNote()].filter(Boolean).join('　／　');
  }
  function setMode(m) {
    var c = C(); m = c ? c.normMode(m) : 'all';
    if (m === L.mode) return;
    L.mode = m;
    try { g.localStorage.setItem(MODE_KEY, m); } catch (e) { /* 残せなくても動く */ }
    if (typeof g.renderRoster === 'function') g.renderRoster();
  }
  function reload() {
    L.key = ''; L.photos = Object.create(null); L.refs = null;
    try { if (typeof g.bkEnsure === 'function') g.bkEnsure(true); if (typeof g.fullEnsure === 'function') g.fullEnsure(true); } catch (e) { /* 何もしない */ }
    if (typeof g.renderRoster === 'function') g.renderRoster();
  }
  /* 印刷の前: 写真の読み込みを待ち（読めない写真は飛ばす）、施設情報を待ってから go() */
  function printGate(go) {
    var sh = g.document.getElementById('phoSheet');
    if (!sh || !sh.querySelector('.pho-card')) { say('一覧に出す方がいません'); return; }
    if (L.ph === 'load') { say('写真を読み込んでいます。終わってから押してください'); return; }
    var imgs = Array.prototype.slice.call(sh.querySelectorAll('img.pho-img'));
    Promise.all(imgs.map(function (im) { try { return im.decode ? im.decode().catch(function () {}) : null; } catch (e) { return null; } })).then(function () {
      if (typeof g.shViewActive_ === 'function' && !g.shViewActive_('pho')) return;
      if (g.SUPrint && typeof g.SUPrint.facGate === 'function') g.SUPrint.facGate(go, function (m) { say(m); });
      else go();
    });
  }
  /* 紙の見込み枚数（SUPrint の pagesOf から・採寸窓の中＝紙の指定が当たった状態で呼ばれる）。
     カードはページをまたがないので、高さを足して紙の高さを超えるカードは次の紙へ送る形で数える。数えられない時は 0 */
  function pagesOf(pageH) {
    var sh = g.document.getElementById('phoSheet');
    if (!sh || !(pageH > 0)) return 0;
    var cards = sh.querySelectorAll('.pho-card');
    if (!cards.length) return 0;
    var top0 = g.document.body.getBoundingClientRect().top;
    var used = cards[0].getBoundingClientRect().top - top0, pages = 1;
    if (!(used >= 0)) used = 0;
    for (var i = 0; i < cards.length; i++) {
      var h = cards[i].getBoundingClientRect().height;
      if (used > 0 && used + h > pageH + 1) { pages++; used = 0; }
      used += h;
    }
    var ft = sh.querySelector('.sh-ft');
    if (ft) { var fh = ft.getBoundingClientRect().height; if (used + fh > pageH + 1) pages++; }
    return pages;
  }
  /* 帯のボタン（HTML は script より前にある） */
  function bindBar() {
    var bar = g.document.getElementById('phoBar'); if (!bar || bar.getAttribute('data-bound')) return;
    bar.setAttribute('data-bound', '1');
    bar.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button') : null; if (!b) return;
      if (b.hasAttribute('data-pm')) setMode(b.getAttribute('data-pm'));
      else if (b.id === 'phoReload') reload();
      else if (b.id === 'phoPrint') { if (typeof g.rmPrint_ === 'function') g.rmPrint_('pho'); }
    });
  }
  if (g.document.readyState === 'loading') g.document.addEventListener('DOMContentLoaded', bindBar); else bindBar();

  g.RMPhoto = { paintDetail: paintDetail, reset: reset, purge: purge, listRender: listRender, paintBar: paintBar, printGate: printGate, pagesOf: pagesOf, focusTo: focusTo };
})(window);
