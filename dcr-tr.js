/* デイ利用表「送迎表」のタブ（2026-12-08 本人指示）。
   その日の通所の方と送迎の時刻（週間計画の曜日の型と承認した当日の変更 dcrDay）から、迎え・送りの便ごとの送迎表（車・運転手・乗る方の順・時刻）を組み、
   事務所が手で並べ替えた順を共通 DB（統合 0189 の dcr_tr_plan_put）へ保存する。印刷は A4 縦（迎え・送りの便ごとの表）。
   ★住所は送迎表の印刷にだけ出す。画面の一覧には出さない（住所が入っているかの印「住所なし」だけ）。住所を読むのは
     (1) 印刷のボタンを押した時に乗る方の分だけ（印刷の箱に入れ、印刷が終わったら箱を空にしてメモリからも捨てる）
     (2) 1人の［送迎の設定］の窓を開いた時にその1人の分だけ（窓を閉じたら捨てる）。端末（localStorage 等）には何も残さない。
   ★使えるのは、施設情報で送迎ありの施設（daycareTransport.use が false でない）・事務所の端末（現場の端末ではタブ自体を出さない）・
     週間計画を新しい保存先へ切り替えた後・事務所か管理者としてログインしている時だけ。それ以外は口を1つも呼ばない。
   ★既存の5タブ・当日の変更・紙・昼食薬・非表示・同姓の目印には触らない。週間計画の塊（kv_put）には何も書かない。
   画面の本体（daycare-roster.html）は window.DcrTrHost で入口を渡し、描き直しの時に DcrTr.render()、タブを開いた時に DcrTr.shown() を呼ぶ。 */
(function () {
  'use strict';
  var C = window.DcrTrCalc, DC = window.DcrDayCalc;
  var H = function () { return window.DcrTrHost || null; };
  var WAIT_MS = 20000;
  var ADDR_FRESH_MS = 120000;   // 印刷のボタンで読んだ住所を使ってよい長さ（印刷の画面を開くまでの間）

  var st = {
    day: null,          // 見ている日（端末に残さない）
    data: null,         // dcr_tr_get の答え（住所の中身は入っていない）
    settings: { cars: [], drivers: [], rev: 0 },
    people: {},         // res_id → {pick, drop, hasAddr, rev}
    legs: null,         // {pick: {trips, unplaced}, drop: {...}} 画面で並べている形
    saved: { pick: null, drop: null },   // 共通 DB にある並び（null＝この日はまだ保存していない）
    base: { pick: null, drop: null },    // 共通 DB の並びをその日の乗る方で合わせた形（自動で外した・足した方は「変更」に数えない）
    touched: false,     // この画面で手で並べ替えた（保存するか読み直すまで）
    later: false,       // 入力中で描き直しを後に回した
    revs: { pick: 0, drop: 0 },
    from: { pick: '', drop: '' },
    rd: null,           // C.riders の答え
    loadErr: '', loading: false, gen: 0, busy: false, conflict: false,
    printAddr: null,    // {rows, at} 印刷のボタンで読んだ住所（印刷が終わった・日付やタブを変えた・時間が過ぎたら捨てる）
    printTm: null,
    printing: false
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function note(where, e) { try { if (window.SUErrors && typeof SUErrors.note === 'function') SUErrors.note(where, e, 'daycare-roster'); } catch (x) { /* 記録できなくても続ける */ } }
  function toast(msg, ng) { var h = H(); try { if (h && h.toast) h.toast(msg, ng); } catch (e) { note('送迎表の知らせ', e); } }
  function today() { return DC.todayJst(Date.now()); }
  function hval(k, d) { var h = H(); try { return h && typeof h[k] === 'function' ? h[k]() : d; } catch (e) { return d; } }

  /* 施設が送迎ありで、この端末が事務所の端末か（タブを出すか）。施設情報を読む前は null（まだ分からない） */
  function available() {
    var h = H();
    if (!C || !DC || !h) return false;
    var en = hval('enabled', null);
    if (en === null) return null;
    return en === true && !hval('isField', false);
  }
  /* 使えるか: {ok} か {ok:false, msg, login} */
  function gate() {
    var av = available();
    if (av === null) return { ok: false, msg: '施設情報を読んでいます…' };
    if (!av) return { ok: false, msg: 'この端末では送迎表を使いません' };
    if (!window.CarePlanCalc || typeof CarePlanCalc.eventsFor !== 'function') return { ok: false, msg: '部品を読み込めませんでした。画面を読み込み直してください' };
    if (!hval('routed', false)) return { ok: false, msg: '週間計画が新しい保存先へ切り替わるまで、送迎表は使えません' };
    var a = hval('auth', 'no');
    if (a === 'wait') return { ok: false, msg: 'ログインを確かめています…' };
    if (a !== 'ok') return { ok: false, msg: '事務所か管理者のアカウントでログインすると送迎表を使えます（住所を扱うため）', login: true };
    /* 週間計画をこのページで保存先から取り直せた後だけ（端末の控えの古い名簿で並びから方を外して保存しないため） */
    if (!hval('fresh', false)) return { ok: false, msg: '週間計画を保存先から読んでいます…（読めない時は右上の［更新］を押してください）' };
    return { ok: true };
  }

  function rpc(name, args) {
    var h = H();
    return Promise.resolve().then(function () { return h.client(); }).then(function (sb) {
      if (!sb || typeof sb.rpc !== 'function') throw new Error('ログインの部品を読めませんでした');
      var tm = null;
      var late = new Promise(function (ok, ng) { tm = setTimeout(function () { var e = new Error('timeout'); e.trTimeout = true; ng(e); }, WAIT_MS); });
      return Promise.race([Promise.resolve(sb.rpc(name, args)), late]).then(function (r) {
        clearTimeout(tm);
        if (r && r.error) { var e = new Error(String(r.error.message || '')); e.code = r.error.code; throw e; }
        return r ? r.data : null;
      }, function (e) { clearTimeout(tm); throw e; });
    });
  }
  function callErr(e) {
    var code = (e && e.code) ? String(e.code) : '';
    if (code === '42501') return 'このアカウントでは送迎表を使えません（事務所か管理者のアカウントでログインしてください）';
    if (code === 'PGRST202' || code === '42883') return '送迎表の保存先がまだ用意されていません。事務所に連絡してください';
    if (e && e.trTimeout) return '通信がうまくいきませんでした。つながってからもう一度押してください';
    return '通信がうまくいきませんでした。もう一度押してください';
  }
  function newCarId() {
    var a = new Uint8Array(6);
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    return 'car-' + Array.prototype.map.call(a, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
  }

  /* 保存していない変更があるか */
  function dirty() { return !!st.legs && st.touched; }
  /* 保存する物があるか: まだ保存していない日（前の同じ曜日・時刻ごとの便）は並びがあれば、保存済みの日は手で変えた時だけ */
  function legDirty(l) {
    if (!st.legs) return false;
    if (st.saved[l] === null) return st.legs[l].trips.length > 0;
    return !C.sameTrips(st.legs[l].trips, st.base[l] || []);
  }

  /* その日の乗る方を週間計画から数える（入院中は外す） */
  function countRiders() {
    var db = hval('dbView', null), res = db && Array.isArray(db.residents) ? db.residents : [], hosp = {};
    res.forEach(function (r) { if (r && r.hospitalized && r.id != null) hosp[String(r.id)] = true; });
    return C.riders(res, st.day, { people: st.people, hosp: hosp });
  }
  function byIdOf(list) { var m = {}; (list || []).forEach(function (r) { m[r.id] = r; }); return m; }

  /* 乗る方と並びを合わせ直す。keep=true の時は画面で並べている形（保存していない変更）を元にする */
  function rebuild(keep) {
    st.rd = countRiders();
    var legs = {};
    C.LEGS.forEach(function (l) {
      var cur = keep && st.legs ? st.legs[l].trips : null;
      var plan = st.data && st.data.plans && st.data.plans[l] ? st.data.plans[l].trips : null;
      var seed = st.data && st.data.seed ? st.data.seed[l] : null;
      var m = C.merge(cur || plan, cur ? null : seed, st.rd[l]);
      legs[l] = { trips: m.trips, unplaced: m.unplaced };
      if (!cur) { st.from[l] = m.from; st.base[l] = m.trips; }
    });
    st.legs = legs;
  }

  /* ── その日の送迎表を読む ── */
  function load(force) {
    var g = gate();
    if (!g.ok) { render(); return Promise.resolve(); }
    if (!force && dirty()) { rebuild(true); render(); return Promise.resolve(); }   // 保存していない並べ替えは読み直しで消さない
    var gen = ++st.gen;
    st.loading = true; st.loadErr = '';
    render();
    return rpc('dcr_tr_get', { p_day: st.day }).then(function (res) {
      if (gen !== st.gen) return;
      if (!res || res.ok !== true) { st.data = null; st.legs = null; st.loadErr = C.errText(res && res.error); return; }
      st.data = res;
      st.settings = C.normSettings(res.settings);
      st.people = {};
      var pp = res.people && typeof res.people === 'object' ? res.people : {};
      Object.keys(pp).forEach(function (k) { var x = pp[k]; if (x && typeof x.pick === 'boolean' && typeof x.drop === 'boolean') st.people[k] = { pick: x.pick, drop: x.drop, hasAddr: x.hasAddr === true, rev: typeof x.rev === 'number' ? x.rev : 0 }; });
      C.LEGS.forEach(function (l) {
        var p = res.plans && res.plans[l];
        var tr = p ? C.normTrips(p.trips) : null;
        st.saved[l] = tr;
        st.revs[l] = p && typeof p.rev === 'number' ? p.rev : 0;
      });
      st.conflict = false; st.touched = false;
      rebuild(false);
    }, function (e) {
      if (gen !== st.gen) return;
      note('送迎表を読む', e);
      st.data = null; st.legs = null; st.loadErr = callErr(e);
    }).then(function () { if (gen === st.gen) { st.loading = false; render(); } });
  }

  /* ── 保存（迎え・送りのうち保存する物がある方を1回で送る・どちらかの版が古ければ共通 DB が両方とも断る）── */
  function save() {
    if (st.busy || !st.legs) return Promise.resolve();
    var g = gate(); if (!g.ok) { toast(g.msg, true); return Promise.resolve(); }
    var todo = C.LEGS.filter(legDirty);
    if (!todo.length) { toast('変更はありません'); return Promise.resolve(); }
    if (!st.rd.pick.length && !st.rd.drop.length) { toast('この日は送迎の方がいないので保存しません', true); return Promise.resolve(); }
    var bad = null, legs = {};
    todo.forEach(function (l) { var b = C.buildPlan(st.legs[l]); if (!b.ok) bad = b.msg; else legs[l] = { rev: st.revs[l], trips: b.trips }; });
    if (bad) { toast(bad, true); return Promise.resolve(); }
    st.busy = true; render();
    var day = st.day, gen = st.gen;
    return rpc('dcr_tr_plan_put', { p: { d: day, legs: legs } }).then(function (res) {
      if (day !== st.day || gen !== st.gen) return;
      if (res && res.ok === true && res.revs) {
        todo.forEach(function (l) { st.saved[l] = legs[l].trips; st.base[l] = legs[l].trips; st.revs[l] = Number(res.revs[l]) || st.revs[l]; st.from[l] = 'saved'; });
        st.touched = false;
        toast('送迎表を保存しました');
        return;
      }
      if (res && res.error === 'conflict') st.conflict = true;
      toast(C.errText(res && res.error), true);
    }, function (e) { note('送迎表を保存', e); toast(callErr(e), true); }).then(function () { st.busy = false; render(); });
  }

  /* ── 操作 ── */
  function apply(l, next, failMsg) {
    if (!next) { toast(failMsg || 'これ以上は入りません', true); return; }
    if (next === st.legs[l]) return;
    st.legs[l] = next; st.touched = true;
    render();
  }
  function changeDay(d) {
    if (d === st.day) return;
    if (dirty() && !window.confirm('保存していない並べ替えがあります。保存せずに日付を変えますか？')) { render(); return; }
    dropAddr();
    st.day = d; st.data = null; st.legs = null; st.saved = { pick: null, drop: null }; st.base = { pick: null, drop: null }; st.revs = { pick: 0, drop: 0 }; st.conflict = false; st.touched = false;
    load(true);
  }

  /* ── 車と運転手の設定の窓 ── */
  function openSettings(opener) {
    var cars = st.settings.cars.map(function (c) { return { id: c.id, name: c.name }; });
    var drivers = st.settings.drivers.slice();
    var ov = el('div', 'dtr-ov'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'dtrSetTitle');
    var box = el('div', 'dtr-dlg'); ov.appendChild(box);
    function close() { ov.remove(); try { if (opener) opener.focus(); } catch (e) { /* 戻せなくてよい */ } }
    function list(title, items, getName, setName, add, del, label) {
      var sec = el('div', 'dtr-set-sec');
      sec.appendChild(el('h3', 'dtr-h3', title));
      items.forEach(function (it, i) {
        var row = el('div', 'dtr-set-row');
        var inp = el('input', 'dtr-in'); inp.type = 'text'; inp.value = getName(it); inp.maxLength = C.NAME_MAX;
        inp.setAttribute('aria-label', label + (i + 1) + 'の名前');
        inp.addEventListener('input', function () { setName(i, inp.value); });
        var x = el('button', 'dtr-btn', '外す'); x.type = 'button'; x.setAttribute('aria-label', label + (i + 1) + 'を一覧から外す');
        x.addEventListener('click', function () { del(i); draw(); });
        row.appendChild(inp); row.appendChild(x); sec.appendChild(row);
      });
      var a = el('button', 'dtr-btn', '＋ ' + label + 'を足す'); a.type = 'button';
      a.addEventListener('click', function () { add(); draw(); var ins = sec.parentNode && sec.parentNode.querySelectorAll('input'); });
      sec.appendChild(a);
      return sec;
    }
    function draw() {
      box.textContent = '';
      box.appendChild(el('h2', 'dtr-h2', '車と運転手')).id = 'dtrSetTitle';
      box.appendChild(el('p', 'dtr-sub', '送迎表の便で選ぶ車と運転手の一覧です（全端末で共通）。名前は' + C.NAME_MAX + '字まで。車を外しても、保存済みの送迎表のその便は「車：未定」になるだけです。'));
      box.appendChild(list('車（' + C.MAX_CARS + '台まで）', cars, function (c) { return c.name; }, function (i, v) { cars[i].name = v; },
        function () { if (cars.length < C.MAX_CARS) cars.push({ id: newCarId(), name: '' }); }, function (i) { cars.splice(i, 1); }, '車'));
      box.appendChild(list('運転手（' + C.MAX_DRIVERS + '人まで）', drivers, function (d) { return d; }, function (i, v) { drivers[i] = v; },
        function () { if (drivers.length < C.MAX_DRIVERS) drivers.push(''); }, function (i) { drivers.splice(i, 1); }, '運転手'));
      var foot = el('div', 'dtr-foot');
      var cancel = el('button', 'dtr-btn', 'やめる'); cancel.type = 'button'; cancel.addEventListener('click', close);
      var ok = el('button', 'dtr-btn dtr-pri', '保存する'); ok.type = 'button';
      ok.addEventListener('click', function () {
        var b = C.buildSettings(cars, drivers);
        if (!b.ok) { toast(b.msg, true); return; }
        ok.disabled = true;
        rpc('dcr_tr_settings_put', { p: { cars: b.p.cars, drivers: b.p.drivers, rev: st.settings.rev } }).then(function (res) {
          if (res && res.ok === true) { toast('車と運転手を保存しました'); close(); return load(false); }
          toast(C.errText(res && res.error), true); ok.disabled = false;
          if (res && res.error === 'conflict') { close(); return load(false); }
        }, function (e) { note('送迎表の車と運転手を保存', e); toast(callErr(e), true); ok.disabled = false; });
      });
      foot.appendChild(cancel); foot.appendChild(ok); box.appendChild(foot);
    }
    ov.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    draw();
    document.body.appendChild(ov);
    var f = box.querySelector('input,button'); if (f) f.focus();
  }

  /* ── 1人の送迎の設定の窓（住所はこの窓を開いた時だけ1人分を読み、閉じたら捨てる）── */
  function openPerson(r, opener) {
    var cur = st.people[r.id] || null;
    var ride = C.rideOf(findRes(r.id), cur);
    var ov = el('div', 'dtr-ov'); ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-labelledby', 'dtrPerTitle');
    var box = el('div', 'dtr-dlg'); ov.appendChild(box);
    var closed = false;
    function close() { closed = true; ov.remove(); try { if (opener) opener.focus(); } catch (e) { /* 戻せなくてよい */ } }
    box.appendChild(el('h2', 'dtr-h2', r.name + ' さんの送迎')).id = 'dtrPerTitle';
    box.appendChild(el('p', 'dtr-sub', '住所は送迎表の印刷にだけ出ます（画面の一覧には出しません）。'));
    function chk(label, v) {
      var lab = el('label', 'dtr-check'); var c = el('input'); c.type = 'checkbox'; c.checked = v;
      lab.appendChild(c); lab.appendChild(document.createTextNode(label)); box.appendChild(lab); return c;
    }
    var cP = chk('迎えあり', ride.pick), cD = chk('送りあり', ride.drop);
    function field(label, max) {
      var w = el('label', 'dtr-field'); w.appendChild(el('span', 'dtr-lab', label));
      var i = el('input', 'dtr-in dtr-wide'); i.type = 'text'; i.maxLength = max; i.disabled = true; i.autocomplete = 'off';
      w.appendChild(i); box.appendChild(w); return i;
    }
    var iA = field('住所（' + C.ADDR_MAX + '字まで）', C.ADDR_MAX), iP = field('乗る場所のメモ（' + C.PLACE_MAX + '字まで・例 玄関前）', C.PLACE_MAX);
    var stEl = el('p', 'dtr-sub', '住所を読んでいます…'); stEl.setAttribute('role', 'status'); box.appendChild(stEl);
    var foot = el('div', 'dtr-foot');
    var cancel = el('button', 'dtr-btn', 'やめる'); cancel.type = 'button'; cancel.addEventListener('click', close);
    var ok = el('button', 'dtr-btn dtr-pri', '保存する'); ok.type = 'button'; ok.disabled = true;
    foot.appendChild(cancel); foot.appendChild(ok); box.appendChild(foot);
    ov.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    document.body.appendChild(ov);
    cP.focus();
    var loaded = !(cur && cur.hasAddr);   // 住所が入っていない方は読まなくてよい
    function ready() { iA.disabled = false; iP.disabled = false; ok.disabled = false; stEl.textContent = ''; }
    if (loaded) ready();
    else rpc('dcr_tr_addr', { p_ids: [r.id] }).then(function (res) {
      if (closed) return;
      if (!res || res.ok !== true) { stEl.textContent = '住所を読めませんでした。窓を閉じてもう一度開いてください'; return; }
      var a = res.rows && res.rows[r.id] ? res.rows[r.id] : {};
      iA.value = typeof a.addr === 'string' ? a.addr : ''; iP.value = typeof a.place === 'string' ? a.place : '';
      ready();
    }, function (e) { if (closed) return; note('送迎表の住所を読む（1人）', e); stEl.textContent = callErr(e); });
    ok.addEventListener('click', function () {
      var f = C.checkPerson({ addr: iA.value, place: iP.value, pick: cP.checked, drop: cD.checked });
      if (!f.ok) { toast(f.msg, true); return; }
      ok.disabled = true;
      rpc('dcr_tr_person_put', { p: { id: r.id, pick: f.pick, drop: f.drop, addr: f.addr || null, place: f.place || null, rev: cur ? cur.rev : 0 } }).then(function (res) {
        if (res && res.ok === true) {
          st.people[r.id] = { pick: f.pick, drop: f.drop, hasAddr: res.hasAddr === true, rev: res.rev };
          toast('送迎の設定を保存しました'); close(); rebuild(true); render(); return;
        }
        toast(C.errText(res && res.error), true); ok.disabled = false;
        if (res && res.error === 'conflict') { close(); load(true); }
      }, function (e) { note('送迎表の1人の設定を保存', e); toast(callErr(e), true); ok.disabled = false; });
    });
  }
  function findRes(id) {
    var db = hval('dbView', null), res = db && Array.isArray(db.residents) ? db.residents : [];
    for (var i = 0; i < res.length; i++) if (res[i] && String(res[i].id) === id) return res[i];
    return null;
  }

  /* ── 画面を描く ── */
  function render() {
    var box = $('dtrBox');
    if (!box) return;
    var ae = document.activeElement, keepFocus = ae && box.contains(ae) && ae.dataset ? ae.dataset.k : '';
    box.textContent = '';
    if (!st.day || (st.day < today() && !dirty())) { if (st.day && st.day < today()) { st.data = null; st.legs = null; } st.day = today(); }
    var g = gate();
    if (!g.ok && (st.data || st.printAddr)) { st.data = null; st.legs = null; dropAddr(); }   // ログアウト・切り替えた後は手元の分を捨てる
    var head = el('div', 'dtr-head');
    var lab = el('label', 'dtr-lab-in'); lab.appendChild(el('span', 'dtr-lab', '日付'));
    var sel = el('select', 'dtr-sel'); sel.setAttribute('aria-label', '送迎表の日付');
    var t0 = today();
    DC.dateChoices(t0).forEach(function (d) { var o = el('option', null, DC.dateLabel(d, t0)); o.value = d; if (d === st.day) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', function () { changeDay(sel.value); });
    lab.appendChild(sel); head.appendChild(lab);
    box.appendChild(head);
    if (!g.ok) {
      sel.disabled = true;
      var p = el('p', 'dtr-gate', g.msg); p.setAttribute('role', 'status'); box.appendChild(p);
      if (g.login) { var a = el('a', 'dtr-btn', 'ログインの画面を開く'); a.href = 'login.html?next=' + encodeURIComponent('daycare-roster.html'); box.appendChild(a); }
      return;
    }
    var bSet = el('button', 'dtr-btn', '車と運転手の設定'); bSet.type = 'button'; bSet.dataset.k = 'set';
    bSet.addEventListener('click', function () { openSettings(bSet); });
    var bSave = el('button', 'dtr-btn dtr-pri', st.busy ? '保存しています…' : 'この日の送迎表を保存'); bSave.type = 'button'; bSave.dataset.k = 'save';
    bSave.disabled = st.busy || !st.legs || !C.LEGS.some(legDirty);
    bSave.addEventListener('click', save);
    head.appendChild(bSet); head.appendChild(bSave);
    if (st.loading) { box.appendChild(el('p', 'dtr-sub', '読み込んでいます…')); return; }
    if (st.loadErr) {
      box.appendChild(el('p', 'dtr-err', st.loadErr));
      var rt = el('button', 'dtr-btn', 'もう一度読む'); rt.type = 'button'; rt.addEventListener('click', function () { load(true); }); box.appendChild(rt);
      return;
    }
    if (!st.legs) return;
    var info = el('div', 'dtr-info'); info.setAttribute('role', 'status');
    if (st.touched) info.appendChild(el('p', 'dtr-warn', '保存していない並べ替えがあります（［この日の送迎表を保存］を押すと全端末に残ります）'));
    else if (C.LEGS.some(function (l) { return st.saved[l] === null && st.legs[l].trips.length; })) info.appendChild(el('p', 'dtr-warn', 'この日の送迎表はまだ保存していません（並びを確かめて［この日の送迎表を保存］を押してください）'));
    if (!st.settings.cars.length) info.appendChild(el('p', 'dtr-sub', '車がまだ登録されていません。［車と運転手の設定］で足すと、便ごとに選べます'));
    if (st.conflict) {
      var cf = el('p', 'dtr-err', 'ほかの端末でこの日の送迎表が変わりました。');
      var rb = el('button', 'dtr-btn', '読み直す（この画面の並べ替えは消えます）'); rb.type = 'button';
      rb.addEventListener('click', function () { if (window.confirm('この画面の保存していない並べ替えを捨てて、読み直しますか？')) load(true); });
      cf.appendChild(rb); info.appendChild(cf);
    }
    var notes = [];
    if (st.from.pick === 'seed' || st.from.drop === 'seed') notes.push('この日はまだ保存していないので、前の同じ曜日の並びを元にしています');
    if (st.from.pick === 'auto' && st.from.drop === 'auto') notes.push('この日はまだ保存していないので、時刻ごとに便を分けています');
    if (st.rd.hosp) notes.push('入院中の ' + st.rd.hosp + '名は外しています');
    if (st.rd.noRide) notes.push('送迎の無い方 ' + st.rd.noRide + '名（施設の方など）は入れていません（［送迎の設定］で変えられます）');
    if (st.rd.dup) notes.push('週間計画で同じ番号の方が' + st.rd.dup + '組いるため外しています（週間計画で確かめてください）');
    notes.forEach(function (n) { info.appendChild(el('p', 'dtr-sub', n)); });
    box.appendChild(info);
    var carName = {}; st.settings.cars.forEach(function (c) { carName[c.id] = c.name; });
    C.LEGS.forEach(function (l) { box.appendChild(legView(l, carName)); });
    if (keepFocus) { var f = box.querySelector('[data-k="' + keepFocus + '"]'); if (f) try { f.focus(); } catch (e) { /* 戻せなくてよい */ } }
  }

  function legView(l, carName) {
    var sec = el('section', 'dtr-leg'); sec.setAttribute('aria-label', C.LEG_LABEL[l]);
    var lg = st.legs[l], by = byIdOf(st.rd[l]);
    var h = el('h2', 'dtr-h2', C.LEG_LABEL[l] + '（' + st.rd[l].length + '名）');
    sec.appendChild(h);
    if (!st.rd[l].length) { sec.appendChild(el('p', 'dtr-sub', 'この日は' + C.LEG_LABEL[l] + 'の方がいません')); }
    lg.trips.forEach(function (t, i) { sec.appendChild(tripView(l, i, t, by, carName)); });
    var add = el('button', 'dtr-btn', '＋ ' + C.LEG_LABEL[l] + 'の便を足す'); add.type = 'button'; add.dataset.k = l + '-add';
    add.addEventListener('click', function () { apply(l, C.addTrip(lg), '便は' + C.MAX_TRIPS + 'つまでです'); });
    if (lg.unplaced.length) {
      var u = el('div', 'dtr-trip dtr-unplaced');
      u.appendChild(el('h3', 'dtr-h3', 'まだ便に入れていない方（' + lg.unplaced.length + '名）'));
      u.appendChild(el('p', 'dtr-sub', '「移す先」で便を選んでください。このままでは紙の最後に「便に入れていない方」として出ます。'));
      u.appendChild(rowsView(l, -1, lg.unplaced, by));
      sec.appendChild(u);
    }
    sec.appendChild(add);
    return sec;
  }

  function tripView(l, i, t, by, carName) {
    var lg = st.legs[l];
    var card = el('div', 'dtr-trip');
    var top = el('div', 'dtr-trip-top');
    var tt = C.tripTimes(t.ids, by);
    top.appendChild(el('h3', 'dtr-h3', C.LEG_LABEL[l] + ' ' + (i + 1) + '便' + (tt ? '　' + tt : '')));
    var cs = el('select', 'dtr-sel'); cs.setAttribute('aria-label', C.LEG_LABEL[l] + (i + 1) + '便の車'); cs.dataset.k = l + '-car-' + i;
    var o0 = el('option', null, '車：未定'); o0.value = ''; cs.appendChild(o0);
    st.settings.cars.forEach(function (c) { var o = el('option', null, '車：' + c.name); o.value = c.id; if (c.id === t.car) o.selected = true; cs.appendChild(o); });
    if (t.car && !carName[t.car]) { var ox = el('option', null, '車：一覧に無い車（選び直してください）'); ox.value = t.car; ox.selected = true; cs.appendChild(ox); }
    cs.addEventListener('change', function () { apply(l, C.setTrip(lg, i, 'car', cs.value)); });
    var ds = el('select', 'dtr-sel'); ds.setAttribute('aria-label', C.LEG_LABEL[l] + (i + 1) + '便の運転手'); ds.dataset.k = l + '-drv-' + i;
    var d0 = el('option', null, '運転手：未定'); d0.value = ''; ds.appendChild(d0);
    var names = st.settings.drivers.slice(); if (t.driver && names.indexOf(t.driver) < 0) names.push(t.driver);
    names.forEach(function (n) { var o = el('option', null, '運転手：' + n); o.value = n; if (n === t.driver) o.selected = true; ds.appendChild(o); });
    ds.addEventListener('change', function () { apply(l, C.setTrip(lg, i, 'driver', ds.value)); });
    top.appendChild(cs); top.appendChild(ds);
    if (!t.ids.length) {
      var rm = el('button', 'dtr-btn', 'この便を消す'); rm.type = 'button'; rm.dataset.k = l + '-rm-' + i;
      rm.addEventListener('click', function () { apply(l, C.removeTrip(lg, i)); });
      top.appendChild(rm);
    }
    card.appendChild(top);
    if (t.ids.length) card.appendChild(rowsView(l, i, t.ids, by));
    else card.appendChild(el('p', 'dtr-sub', 'まだ誰も乗っていません'));
    return card;
  }

  /* 乗る方の行（順番・時刻・氏名・当日の変更の印・住所なしの印・上下・移す先・送迎の設定）。★住所は出さない */
  function rowsView(l, ti, ids, by) {
    var lg = st.legs[l];
    var ol = el('ol', 'dtr-rows');
    ids.forEach(function (id, k) {
      var r = by[id] || { id: id, name: '（週間計画に見つからない方）', t: '', chg: '', hasAddr: false };
      var li = el('li', 'dtr-row');
      li.appendChild(el('span', 'dtr-no', ti >= 0 ? String(k + 1) : '・'));
      li.appendChild(el('span', 'dtr-time', r.t || '—'));
      var nm = el('span', 'dtr-name', r.name);
      if (r.chg) nm.appendChild(el('span', 'dtr-chg', r.chg === 'extra' ? '◆追加' : '◆時間の変更'));
      if (by[id] && !(st.people[id] && st.people[id].hasAddr)) nm.appendChild(el('span', 'dtr-noaddr', '住所なし'));
      li.appendChild(nm);
      var acts = el('span', 'dtr-acts');
      if (ti >= 0) {
        var up = el('button', 'dtr-btn dtr-ic', '▲'); up.type = 'button'; up.setAttribute('aria-label', r.name + ' さんを1つ上へ'); up.disabled = k === 0; up.dataset.k = l + '-up-' + id;
        up.addEventListener('click', function () { apply(l, C.step(lg, id, -1)); });
        var dn = el('button', 'dtr-btn dtr-ic', '▼'); dn.type = 'button'; dn.setAttribute('aria-label', r.name + ' さんを1つ下へ'); dn.disabled = k === ids.length - 1; dn.dataset.k = l + '-dn-' + id;
        dn.addEventListener('click', function () { apply(l, C.step(lg, id, 1)); });
        acts.appendChild(up); acts.appendChild(dn);
      }
      var mv = el('select', 'dtr-sel'); mv.setAttribute('aria-label', r.name + ' さんを移す先'); mv.dataset.k = l + '-mv-' + id;
      var m0 = el('option', null, '移す先…'); m0.value = ''; mv.appendChild(m0);
      lg.trips.forEach(function (t, j) { if (j !== ti) { var o = el('option', null, (j + 1) + '便へ'); o.value = String(j); mv.appendChild(o); } });
      if (ti >= 0) { var ou = el('option', null, '便から外す'); ou.value = '-1'; mv.appendChild(ou); }
      mv.addEventListener('change', function () { if (mv.value === '') return; apply(l, C.move(lg, id, Number(mv.value)), '1便' + C.MAX_IN_TRIP + '人までです'); });
      acts.appendChild(mv);
      if (by[id]) {
        var ps = el('button', 'dtr-btn', '送迎の設定'); ps.type = 'button'; ps.setAttribute('aria-label', r.name + ' さんの送迎の設定（住所）を開く');
        ps.addEventListener('click', function () { openPerson(r, ps); });
        acts.appendChild(ps);
      }
      li.appendChild(acts);
      ol.appendChild(li);
    });
    return ol;
  }

  /* ── 印刷 ──
     印刷のボタン（本体）→ preparePrint()（乗る方の住所を読む）→ SUPrint.openDialog → before で印刷の箱を作る → after で箱を空にして住所を捨てる */
  function allIds() {
    var s = {};
    if (st.legs) C.LEGS.forEach(function (l) { st.legs[l].trips.forEach(function (t) { t.ids.forEach(function (id) { s[id] = 1; }); }); st.legs[l].unplaced.forEach(function (id) { s[id] = 1; }); });
    return Object.keys(s);
  }
  function preparePrint() {
    var g = gate();
    if (!g.ok) { toast(g.msg, true); return Promise.resolve(false); }
    if (!st.legs) { toast('送迎表を読み込めていません。少し待ってからもう一度押してください', true); return Promise.resolve(false); }
    if (st.printing) return Promise.resolve(false);
    st.printing = true;
    var ids = allIds(), chunks = [];
    for (var i = 0; i < ids.length; i += 60) chunks.push(ids.slice(i, i + 60));
    var rows = {}, gen = st.gen;
    var p = chunks.reduce(function (pr, ch) {
      return pr.then(function (okSoFar) {
        if (!okSoFar) return false;
        return rpc('dcr_tr_addr', { p_ids: ch }).then(function (res) {
          if (!res || res.ok !== true) return false;
          var r = res.rows && typeof res.rows === 'object' ? res.rows : {};
          Object.keys(r).forEach(function (k) { if (ch.indexOf(k) >= 0) rows[k] = r[k]; });
          return true;
        });
      });
    }, Promise.resolve(true));
    return p.then(function (ok) {
      if (gen !== st.gen) { st.printAddr = null; return false; }   // 読んでいる間に日付を変えた
      if (!ok) { toast('住所を読めませんでした。住所の欄を空けて印刷します', true); st.printAddr = null; return true; }
      st.printAddr = { rows: rows, at: Date.now() };
      clearTimeout(st.printTm); st.printTm = setTimeout(dropAddr, ADDR_FRESH_MS);
      return true;
    }, function (e) {
      note('送迎表の印刷の住所を読む', e);
      toast('住所を読めませんでした（' + callErr(e) + '）。住所の欄を空けて印刷します', true);
      st.printAddr = null; return true;
    }).then(function (v) { st.printing = false; return v; });
  }
  function printBefore() {
    var host = $('dtrPrint');
    if (!host) return;
    host.textContent = '';
    if (!st.legs) return;
    var fresh = st.printAddr && Date.now() - st.printAddr.at < ADDR_FRESH_MS;
    var by = { pick: byIdOf(st.rd.pick), drop: byIdOf(st.rd.drop) };
    var model = C.printModel(st.legs, by, st.settings.cars, fresh ? st.printAddr.rows : null, !!fresh);
    var head = el('div', 'dtr-p-head su-print-head-host');
    head.appendChild(el('div', 'dtr-p-title', '送迎表　' + DC.dateLabel(st.day, '')));
    var stamp = el('span', 'su-print-head dtr-p-fac'); stamp.setAttribute('data-su-print-head', 'name'); stamp.setAttribute('data-su-print-kind', '通所');
    head.appendChild(stamp);
    host.appendChild(head);
    if (!fresh) host.appendChild(el('p', 'dtr-p-note', '住所は画面の［印刷］のボタンから印刷した時だけ入ります'));
    if (dirty()) host.appendChild(el('p', 'dtr-p-note', '※ 保存していない並べ替えを含みます'));
    model.forEach(function (m) {
      var sec = el('section', 'dtr-p-leg');
      sec.appendChild(el('h2', 'dtr-p-h', m.label));
      if (!m.trips.length && !m.unplaced.length) sec.appendChild(el('p', 'dtr-p-note', m.label + 'の方はいません'));
      /* 便に入れていない方は先頭に出す（入れ忘れで紙から落ちて迎え漏れにならないように） */
      if (m.unplaced.length) sec.appendChild(printTable('⚠ ' + m.label + '　便に入れていない方 ' + m.unplaced.length + '名', m.unplaced, 'dtr-p-warn'));
      m.trips.forEach(function (t) { sec.appendChild(printTable(m.label + ' ' + t.no + '便　' + (t.times || '') + '　車：' + t.car + '　運転手：' + t.driver, t.rows)); });
      host.appendChild(sec);
    });
    try { if (window.SUPrint && SUPrint.fillHeads) SUPrint.fillHeads(); } catch (e) { note('送迎表の紙の見出し', e); }
  }
  function printTable(cap, rows, cls) {
    var tb = el('table', 'dtr-p-tbl' + (cls ? ' ' + cls : ''));
    tb.appendChild(el('caption', null, cap));
    var th = el('thead'), tr = el('tr');
    ['順', '時刻', '氏名', '住所', '乗る場所'].forEach(function (x) { tr.appendChild(el('th', null, x)); });
    th.appendChild(tr); tb.appendChild(th);
    var bd = el('tbody');
    rows.forEach(function (r) {
      var row = el('tr');
      row.appendChild(el('td', 'dtr-p-n', String(r.n)));
      row.appendChild(el('td', 'dtr-p-t', r.t || ''));
      row.appendChild(el('td', 'dtr-p-name', r.name + (r.chg ? '◆' : '')));
      row.appendChild(el('td', 'dtr-p-addr', r.addr));
      row.appendChild(el('td', 'dtr-p-place', r.place || ''));
      bd.appendChild(row);
    });
    tb.appendChild(bd);
    return tb;
  }
  /* 印刷の準備のたび（su-print は印刷の窓を開いた時と設定を変えた時にも採寸のために準備→後始末をする）: 箱を空にするだけ。
     住所の控えはここでは捨てない（捨てると印刷の窓を開いた時点で消え、刷る時に住所が無くなる） */
  function printAfter() {
    var host = $('dtrPrint');
    if (host) host.textContent = '';
  }
  /* 住所の控えを捨てる: 実際の印刷が終わった（afterprint）・時間が過ぎた・日付やタブを変えた・ページを離れる・ログインが変わった */
  function dropAddr() {
    clearTimeout(st.printTm); st.printTm = null;
    st.printAddr = null;
    printAfter();
  }

  /* ── 本体から呼ばれる入口 ── */
  var api = {
    available: available,
    shown: function () { if (!st.day) st.day = today(); if (!st.data && !st.loading) load(true); else render(); },
    render: function () {
      if (!$('dtrBox')) return;
      /* 選ぶ欄・入力欄を触っている間は作り直さない（開いた選択が閉じる・入れかけが消えるため）。焦点が外れた時に描く */
      var ae = document.activeElement;
      if (ae && $('dtrBox').contains(ae) && (ae.tagName === 'SELECT' || ae.tagName === 'INPUT')) { st.later = true; return; }
      if (st.legs && gate().ok) { rebuild(true); }   // 週間計画を取り直した時は乗る方だけ合わせ直す（並べ替えは消さない）
      var sc = $('sc-transport');
      if (sc && sc.classList.contains('on') && !st.data && !st.loading && gate().ok) { load(true); return; }
      render();
    },
    dirty: dirty,
    hidden: dropAddr,          // 送迎表のタブを離れた
    preparePrint: preparePrint,
    printBefore: printBefore,
    printAfter: printAfter
  };
  window.DcrTr = api;
  try { var h0 = H(); if (h0 && typeof h0.ready === 'function') h0.ready(); } catch (e) { note('送迎表のタブを出す', e); }   // 本体が先に施設情報を読み終えていた時もタブを出す
  window.addEventListener('pagehide', dropAddr);
  window.addEventListener('afterprint', function () { setTimeout(dropAddr, 0); });   // 実際に刷った後（窓を開いただけでは来ない）
  document.addEventListener('focusout', function (e) {
    if (!st.later) return;
    var b = $('dtrBox'); if (!b || !b.contains(e.target)) return;
    setTimeout(function () { var ae = document.activeElement; if (st.later && !(ae && b.contains(ae) && (ae.tagName === 'SELECT' || ae.tagName === 'INPUT'))) { st.later = false; api.render(); } }, 0);
  });
  /* 端末の用途が現場へ変わったら、住所・並びを捨ててページを読み込み直す（起動の守りに任せる・CLAUDE.md §2-5） */
  window.addEventListener('storage', function (e) {
    if (e.key !== 'su_device_role') return;
    var v = null; try { v = localStorage.getItem('su_device_role'); } catch (x) { v = null; }
    if (v === 'field') { dropAddr(); st.data = null; st.legs = null; try { location.reload(); } catch (x) { /* 読み込み直せなくても控えは捨てた */ } }
  });
})();
