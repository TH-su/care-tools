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
    pgen: 0,            // 住所の控えの世代（捨てるたびに進める・読んでいる間に捨てた分を入れ直さない）
    edits: 0,           // 手で並べ替えた回数（保存の返事より後の並べ替えを「保存済み」にしない）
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
    /* 役割も確かめる（現場のアカウントでは口を呼ばない・最終の判定は共通 DB の役割の確かめ） */
    var r = hval('role', '');
    if (r !== 'office' && r !== 'admin') return { ok: false, msg: 'このアカウントでは送迎表を使えません。事務所か管理者のアカウントでログインしてください（住所を扱うため）', login: true };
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
      Object.keys(pp).forEach(function (k) { var x = pp[k]; if (x && typeof x.pick === 'boolean' && typeof x.drop === 'boolean') st.people[k] = { pick: x.pick, drop: x.drop, hasAddr: x.hasAddr === true, hasInfo: x.hasInfo === true || x.hasAddr === true, rev: typeof x.rev === 'number' ? x.rev : 0 }; });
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

  /* 車と運転手の一覧・方ごとの送迎の設定だけを読み直す（並び・保存していない並べ替えには触れない） */
  function refreshMeta() {
    var gen = st.gen, day = st.day;
    return rpc('dcr_tr_get', { p_day: day }).then(function (res) {
      if (gen !== st.gen || day !== st.day || !res || res.ok !== true) return;
      st.settings = C.normSettings(res.settings);
      var pp = res.people && typeof res.people === 'object' ? res.people : {}, np = {};
      Object.keys(pp).forEach(function (k) { var x = pp[k]; if (x && typeof x.pick === 'boolean' && typeof x.drop === 'boolean') np[k] = { pick: x.pick, drop: x.drop, hasAddr: x.hasAddr === true, hasInfo: x.hasInfo === true || x.hasAddr === true, rev: typeof x.rev === 'number' ? x.rev : 0 }; });
      st.people = np;
      if (st.legs) rebuild(true);
      render();
    }, function (e) { note('送迎表の設定を読み直す', e); });
  }

  /* ── 保存（迎え・送りの保存する物がある方を1回で送る・どちらかの版が古ければ共通 DB が両方とも断る）── */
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
    var day = st.day, gen = st.gen, edits0 = st.edits;
    function done(revs) {
      todo.forEach(function (l) { st.saved[l] = legs[l].trips; st.base[l] = legs[l].trips; st.revs[l] = Number(revs[l]) || st.revs[l]; st.from[l] = 'saved'; });
      if (st.edits === edits0) st.touched = false;   // 送った後に手で変えていれば「保存していない」のまま
      toast('送迎表を保存しました');
    }
    return rpc('dcr_tr_plan_put', { p: { d: day, legs: legs } }).then(function (res) {
      if (day !== st.day || gen !== st.gen) return;
      if (res && res.ok === true && res.revs) { done(res.revs); return; }
      if (res && res.error === 'conflict') st.conflict = true;
      toast(C.errText(res && res.error), true);
    }, function (e) {
      note('送迎表を保存', e);
      if (!(e && e.trTimeout)) { toast(callErr(e), true); return; }
      /* 時間切れ: 実は届いていることがあるので、共通 DB の並びを読み、送った並びと同じなら保存できたとみなす（押し直しで偽の「ほかの端末で変わった」を出さない） */
      return rpc('dcr_tr_get', { p_day: day }).then(function (res) {
        if (day !== st.day || gen !== st.gen) return;
        var revs = {}, same = !!(res && res.ok === true && res.plans);
        todo.forEach(function (l) { var q = same && res.plans[l]; if (q && C.sameTrips(C.normTrips(q.trips) || [], legs[l].trips) && typeof q.rev === 'number') revs[l] = q.rev; else same = false; });
        if (same) { done(revs); return; }
        toast(callErr(e), true);
      }, function () { toast(callErr(e), true); });
    }).then(function () { st.busy = false; render(); });
  }

  /* ── 操作 ── */
  function apply(l, next, failMsg) {
    if (!next) { toast(failMsg || 'これ以上は入りません', true); return; }
    if (next === st.legs[l]) return;
    if (st.busy) { toast('保存しています。終わってから並べ替えてください', true); return; }
    st.legs[l] = next; st.touched = true; st.edits++;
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
    var sig0 = JSON.stringify([cars, drivers]);
    function close() { ov.remove(); try { if (opener) opener.focus(); } catch (e) { /* 戻せなくてよい */ } }
    /* やめる・Esc: 入れかけた名前があれば確かめてから閉じる（黙って捨てない） */
    function cancelAsk() { if (JSON.stringify([cars, drivers]) !== sig0 && !window.confirm('入れかけた車と運転手を保存せずに閉じますか？')) return; close(); }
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
      a.addEventListener('click', function () { add(); draw(); });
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
      var cancel = el('button', 'dtr-btn', 'やめる'); cancel.type = 'button'; cancel.addEventListener('click', cancelAsk);
      var ok = el('button', 'dtr-btn dtr-pri', '保存する'); ok.type = 'button';
      ok.addEventListener('click', function () {
        var b = C.buildSettings(cars, drivers);
        if (!b.ok) { toast(b.msg, true); return; }
        ok.disabled = true;
        rpc('dcr_tr_settings_put', { p: { cars: b.p.cars, drivers: b.p.drivers, rev: st.settings.rev } }).then(function (res) {
          if (res && res.ok === true) {
            /* 送った一覧と返ってきた版をその場で使う（保存していない並べ替えがあっても新しい車を選べる） */
            st.settings = C.normSettings({ cars: b.p.cars, drivers: b.p.drivers, rev: typeof res.rev === 'number' ? res.rev : st.settings.rev + 1 });
            toast('車と運転手を保存しました'); close(); render(); return;
          }
          toast(C.errText(res && res.error), true); ok.disabled = false;
          if (res && res.error === 'conflict') { close(); return refreshMeta(); }
        }, function (e) { note('送迎表の車と運転手を保存', e); toast(callErr(e), true); ok.disabled = false; });
      });
      foot.appendChild(cancel); foot.appendChild(ok); box.appendChild(foot);
    }
    ov.addEventListener('keydown', function (e) { if (e.key === 'Escape') cancelAsk(); });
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
    var loaded = !(cur && (cur.hasInfo || cur.hasAddr));   // 住所も乗る場所のメモも無い方だけ読まなくてよい（メモだけの方も読んでから保存させる）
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
          st.people[r.id] = { pick: f.pick, drop: f.drop, hasAddr: res.hasAddr === true, hasInfo: res.hasInfo === true || res.hasAddr === true, rev: res.rev };
          toast('送迎の設定を保存しました'); close(); rebuild(true); render(); return;
        }
        toast(C.errText(res && res.error), true); ok.disabled = false;
        if (res && res.error === 'conflict') { close(); refreshMeta(); }   // 送迎の設定だけ読み直す（並べ替えは消さない）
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
    if (!st.day) st.day = today();
    if (st.day < today() && !dirty()) {   // 日付が変わった（開いたまま夜を越えた）: 今日へ移し、日付を変えた時と同じ片づけをして読み直す
      dropAddr(); st.gen++;
      st.day = today(); st.data = null; st.legs = null; st.saved = { pick: null, drop: null }; st.base = { pick: null, drop: null }; st.revs = { pick: 0, drop: 0 }; st.conflict = false; st.touched = false;
      if (gate().ok && !st.loading) { load(true); return; }
    }
    var g = gate();
    if (!g.ok && (st.data || st.printAddr)) {   // ログアウト・切り替えた後は手元の分を捨てる（住所を守るため）
      var lost = dirty();
      st.data = null; st.legs = null; st.touched = false; dropAddr();
      if (lost) toast('ログインか保存先が変わったため、保存していない送迎表の並べ替えを捨てました。もう一度並べ替えてください', true);   // 黙って捨てない
    }
    var head = el('div', 'dtr-head');
    var lab = el('label', 'dtr-lab-in'); lab.appendChild(el('span', 'dtr-lab', '日付'));
    var sel = el('select', 'dtr-sel'); sel.setAttribute('aria-label', '送迎表の日付');
    var t0 = today();
    var ch = DC.dateChoices(t0);
    /* 保存していない並べ替えを残したまま日付をまたいだ時は、前の日を先頭に足して中身と欄の日をそろえる（保存は共通 DB が断る・反証レビュー 2026-12-08） */
    if (st.day && ch.indexOf(st.day) < 0) { var po = el('option', null, DC.dateLabel(st.day, '') + '（過ぎた日・保存できません）'); po.value = st.day; po.selected = true; sel.appendChild(po); }
    ch.forEach(function (d) { var o = el('option', null, DC.dateLabel(d, t0)); o.value = d; if (d === st.day) o.selected = true; sel.appendChild(o); });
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
    else if (C.LEGS.some(function (l) { return st.saved[l] !== null && legDirty(l); })) info.appendChild(el('p', 'dtr-warn', '乗る方が変わったので並びを合わせ直しました（［この日の送迎表を保存］を押すと全端末に残ります）'));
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
    if (st.rd.hosp && hval('hospShown', true) !== false) notes.push('入院中の ' + st.rd.hosp + '名は外しています');
    if (st.rd.dup) notes.push('週間計画で同じ番号の方が' + st.rd.dup + '組いるため外しています（週間計画で確かめてください）');
    if (planOld()) info.appendChild(el('p', 'dtr-warn', '週間計画を ' + hm(planReadAt()) + ' に読んでから時間がたっています。ほかの端末で承認した当日の変更を入れるには、右上の［更新］を押してください'));
    notes.forEach(function (n) { info.appendChild(el('p', 'dtr-sub', n)); });
    if (st.rd.noRideList && st.rd.noRideList.length) info.appendChild(noRideView(st.rd.noRideList));
    box.appendChild(info);
    var carName = {}; st.settings.cars.forEach(function (c) { carName[c.id] = c.name; });
    C.LEGS.forEach(function (l) { box.appendChild(legView(l, carName)); });
    if (keepFocus) { var f = box.querySelector('[data-k="' + keepFocus + '"]'); if (f) try { f.focus(); } catch (e) { /* 戻せなくてよい */ } }
  }

  /* 送迎の無い方（施設の方・迎えも送りも外した方）。［送迎の設定］から乗る側へ戻せるように、名前とボタンだけを並べる（住所は出さない・反証レビュー 2026-12-08） */
  function noRideView(list) {
    var d = el('details', 'dtr-noride');
    d.appendChild(el('summary', 'dtr-noride-sum', '送迎の無い方 ' + list.length + '名（施設の方など・この日の便には入れていません。乗る方にする時は開いて［送迎の設定］）'));
    var ul = el('ul', 'dtr-noride-list');
    list.forEach(function (p) {
      var li = el('li', 'dtr-noride-row');
      li.appendChild(el('span', 'dtr-name', p.name || ''));
      var b = el('button', 'dtr-btn', '送迎の設定'); b.type = 'button'; b.setAttribute('aria-label', (p.name || '') + ' さんの送迎の設定（住所）を開く');
      b.addEventListener('click', function () { openPerson({ id: p.id, name: p.name, kana: p.kana, t: '', chg: '', hasAddr: !!(st.people[p.id] && st.people[p.id].hasAddr) }, b); });
      li.appendChild(b); ul.appendChild(li);
    });
    d.appendChild(ul);
    return d;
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
      u.appendChild(el('p', 'dtr-sub', '「移す先」で便を選んでください。このままでは紙の先頭に「便に入れていない方」として出ます。'));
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
  /* 週間計画を読んでから時間がたったか（ほかの端末で承認した当日の変更は、このページで週間計画を読み直すまで入らない） */
  var PLAN_OLD_MS = 15 * 60 * 1000;
  function planReadAt() { var a = Number(hval('freshAt', 0)); return a > 0 ? a : 0; }
  function planOld() { var a = planReadAt(); return a > 0 && Date.now() - a > PLAN_OLD_MS; }
  function hm(ms) { var d = new Date(ms); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }

  function preparePrint() {
    var g = gate();
    if (!g.ok) { toast(g.msg, true); return Promise.resolve(false); }
    if (!st.legs) { toast('送迎表を読み込めていません。少し待ってからもう一度押してください', true); return Promise.resolve(false); }
    if (planOld() && !window.confirm('週間計画を ' + hm(planReadAt()) + ' に読んでから時間がたっています。ほかの端末で承認した当日の変更は、右上の［更新］を押すまで入りません。このまま印刷しますか？')) return Promise.resolve(false);
    if (st.printing) return Promise.resolve(false);
    st.printing = true;
    var ids = allIds(), chunks = [];
    for (var i = 0; i < ids.length; i += 60) chunks.push(ids.slice(i, i + 60));
    var rows = {}, gen = st.gen, pg = st.pgen;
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
      if (gen !== st.gen || pg !== st.pgen) { st.printAddr = null; return false; }   // 読んでいる間に日付・タブを変えた・捨てた
      if (!ok) { toast('住所を読めませんでした。住所の欄を空けて印刷します', true); st.printAddr = { rows: null, at: Date.now(), failed: true }; return true; }
      st.printAddr = { rows: rows, at: Date.now() };
      clearTimeout(st.printTm); st.printTm = setTimeout(dropAddr, ADDR_FRESH_MS);
      return true;
    }, function (e) {
      note('送迎表の印刷の住所を読む', e);
      if (gen !== st.gen || pg !== st.pgen) { st.printAddr = null; return false; }
      toast('住所を読めませんでした（' + callErr(e) + '）。住所の欄を空けて印刷します', true);
      st.printAddr = { rows: null, at: Date.now(), failed: true }; return true;
    }).then(function (v) { st.printing = false; return v; });
  }
  function printBefore() {
    var host = $('dtrPrint');
    if (!host) return;
    host.textContent = '';
    if (!st.legs) return;
    var fresh = st.printAddr && Date.now() - st.printAddr.at < ADDR_FRESH_MS;
    var by = { pick: byIdOf(st.rd.pick), drop: byIdOf(st.rd.drop) };
    /* 住所: 読めた → 入れる／読もうとして読めなかった → 「読めませんでした」／読んでいない（Cmd+P・時間が過ぎた）→ 空欄 */
    var model = C.printModel(st.legs, by, st.settings.cars, fresh && !st.printAddr.failed ? st.printAddr.rows : null, fresh ? !st.printAddr.failed : 'unread');
    var head = el('div', 'dtr-p-head su-print-head-host');
    head.appendChild(el('div', 'dtr-p-title', '送迎表　' + DC.dateLabel(st.day, '')));
    var stamp = el('span', 'su-print-head dtr-p-fac'); stamp.setAttribute('data-su-print-head', 'name+date'); stamp.setAttribute('data-su-print-kind', '通所');
    head.appendChild(stamp);
    host.appendChild(head);
    if (!fresh) host.appendChild(el('p', 'dtr-p-note', '住所は画面の［印刷］のボタンから印刷した時だけ入ります'));
    if (planReadAt()) host.appendChild(el('p', 'dtr-p-note', '週間計画（承認した当日の変更を含む）は ' + hm(planReadAt()) + ' に読んだ内容です'));
    if (st.touched || C.LEGS.some(function (l) { return st.saved[l] !== null && legDirty(l); })) host.appendChild(el('p', 'dtr-p-note', '※ 保存していない並べ替えを含みます'));
    model.forEach(function (m) {
      var sec = el('section', 'dtr-p-leg');
      sec.appendChild(el('h2', 'dtr-p-h', m.label + '　' + DC.dateLabel(st.day, '')));   // 送りの紙だけを持っても日が分かるように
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
    st.pgen++;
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
