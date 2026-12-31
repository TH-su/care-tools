/* resident-list.js — 「入居者一覧表」（resident-list.html）の画面（2026-12-28 新設・本人指示）
 * ・事務所PCで、事務所・管理者としてログインしている時だけ開く（su-app-gate.js の resident-list）。現場の端末では何も読まない
 * ・読む物: 入居者マスタの名簿（SUResRead の getRoster・officeOnly）と、共通 DB の設定（res_list_cfg_get＝歯科の名前2つと受ける方の番号）・チェック一覧表の型（res_list_types_get）・
 *   列に自動で入れると選んだ項目（res_list_vals_get・選んだ時だけ・食事の形と薬局・居宅の名前だけ）
 * ・書く物: その設定（res_list_cfg_put）と型（res_list_type_put・res_list_type_del＝名前・題・見出し・項目の印・空いている居室の印）だけ。氏名は送らない。端末・URL には何も残さない
 * ・画面に見えている紙が、そのまま印刷される紙（別に組まない）。紙の形は resident-list-calc.js が決める。外部の AI へは送らない
 * ・設定の口・型の口がまだ無い時（統合 0271・0292 の前）も、その場で名前と受ける方・題と見出しを入れて刷れる
 * ・試験: check/unit/resident_list_page_test.js・check/resident_list_e2e.mjs（架空の方だけ） */
(function (root) {
  'use strict';
  var L = root.ResListCalc;
  var S = { gen: 0, state: 'idle', err: '', tab: 'all', people: [], rooms: [], saved: null, cfg: null, noDb: false, cfgBad: false, at: 0, gone: false, saving: false, year: '', title: '', cols: 0, heads: [], fields: [],
    types: [], noTypes: true, typesBad: false, tid: '', tbusy: false, tdel: false, tname: '', tmsg: null, vals: null, valKeys: [], valState: '',
    vacAll: false, vacChk: true, dayChk: false, msg: null };

  function $(id) { return document.getElementById(id); }
  function txt(v) { return (v === null || v === undefined) ? '' : String(v); }
  function note(where, e) { try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('入居者一覧表', where + ': ' + txt((e && (e.code || e.message)) || e).slice(0, 120), 'resident-list.js'); } catch (x) { /* 記録できなくても続ける */ } }
  /* 部品を組む。文字は必ず文字の部品で入れる（HTML の文字から部品を作らない） */
  function h(tag, at, kids) {
    var e = document.createElement(tag), k;
    if (at) for (k in at) {
      if (!Object.prototype.hasOwnProperty.call(at, k)) continue;
      var v = at[k];
      if (k === 'class') e.className = v;
      else if (k === 'value') e.value = txt(v);
      else if (k === 'checked') e.checked = !!v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v);
    }
    (Array.isArray(kids) ? kids : [kids]).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      e.appendChild(typeof c === 'object' ? c : document.createTextNode(txt(c)));
    });
    return e;
  }
  function clear(e) { while (e && e.firstChild) e.removeChild(e.firstChild); return e; }
  function dayJST(t) { return new Date(t + 9 * 3600000).toISOString().slice(0, 10); }
  function todayJST() { return dayJST(Date.now()); }
  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }
  function F() { return root.SUFacility; }

  /* ── 共通 DB の窓口 ── */
  function rpc(name, args) {
    return Promise.resolve().then(function () { return root.SUAuth.client().rpc(name, args || {}); }).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  function missing(e) {
    var code = txt(e && e.code);
    return code === 'PGRST202' || code === '42883' || code === '42P01' || /could not find the function/i.test(txt(e && e.message));
  }

  /* ── 読み込み ── */
  function load() {
    if (S.tbusy) { S.again = true; return; }   /* 型を残している間は、終わってから読み直す */
    var my = ++S.gen;
    S.state = 'loading'; S.err = ''; S.msg = null; render();
    /* 名簿は新しい保存先からだけ読む（Google へは流さない） */
    var noGas = function () { return Promise.reject({ message: '名簿の読み先が使えません' }); };
    var pRoster = Promise.resolve().then(function () { return typeof root.SUResRead.refreshFlags === 'function' ? root.SUResRead.refreshFlags() : null; })   /* 切り替えスイッチを先に読む（端末に控えが無い初回のため） */
      .then(function () { return root.SUResRead.call({ action: 'getRoster' }, noGas, { screen: 'resident-list', officeOnly: true }); })
      .then(function (d) { if (!d || !Array.isArray(d.roster)) throw { message: 'bad answer' }; return { list: d.roster }; })
      ['catch'](function (e) { note('名簿の読み込み', e); return { e: e }; });
    var pCfg = rpc('res_list_cfg_get').then(function (d) { if (!d || d.ok !== true) throw { message: 'bad answer' }; return { d: d }; })
      ['catch'](function (e) { if (!missing(e)) note('設定の読み込み', e); return { e: e }; });
    var pTypes = readTypes();
    S.vals = null; S.valKeys = []; S.valState = '';
    return Promise.all([pRoster, pCfg, pTypes]).then(function (r) {
      if (my !== S.gen || isField()) return;
      if (r[0].e) { S.state = 'err'; S.err = '入居者マスタの名簿を読めませんでした。通信とログインを確かめてから、もう一度読み込んでください。'; render(); return; }
      S.people = L.people(r[0].list);
      try { S.rooms = L.roomsOf(F() ? F().roomPlan() : null); } catch (e) { note('居室', e); S.rooms = []; }
      S.noDb = !!r[1].e;
      S.cfgBad = !!(r[1].e && !missing(r[1].e));
      S.at = Date.now();
      S.saved = L.normCfg(r[1].d);
      S.cfg = L.normCfg(r[1].d);
      if (!r[2].bad || !S.types.length) S.types = r[2].list;   /* 読み直しで読めなかった時は、前に読めた一覧を残す */
      S.noTypes = r[2].none; S.typesBad = r[2].bad;
      S.state = 'ok'; render(); needVals();
    });
  }

  /* ── チェック一覧表の型（統合 0292） ── */
  function readTypes() {
    return rpc('res_list_types_get').then(function (d) { if (!d || d.ok !== true) throw { message: 'bad answer' }; return { list: L.normTypes(d), none: false, bad: false }; })
      ['catch'](function (e) { var m = missing(e); if (!m) note('型の読み込み', e); return { list: [], none: m, bad: !m }; });
  }
  function rereadTypes() {
    var my = S.gen;
    S.tbusy = true; paintTypes();
    readTypes().then(function (r) {
      S.tbusy = false;
      if (my !== S.gen) return;
      S.typesBad = r.bad; S.noTypes = r.none; if (!r.bad) S.types = r.list;
      paintTypes(); later();
    });
  }
  function nowType() { return L.typeOf({ title: S.title, cols: S.cols, heads: S.heads, fields: S.fields, vac: S.vacChk }); }
  function curType() { return S.types.filter(function (t) { return t.id === S.tid; })[0] || null; }
  function snap() { return { title: S.title, cols: S.cols, heads: S.heads.slice(), fields: S.fields.slice(), vac: S.vacChk, tid: S.tid }; }
  function putBack(o) { S.title = o.title; S.cols = o.cols; S.heads = o.heads.slice(); S.fields = o.fields.slice(); S.vacChk = o.vac; S.tid = o.tid; }
  function useType(t) {
    if (t.id === S.tid && L.sameType(nowType(), t)) return;   /* 続けて2回押した時に「元に戻す」を消さない */
    var was = snap(), blank = !was.tid && L.sameType(nowType(), L.typeOf({ cols: L.DEF_COLS, vac: true })), same = curType() && L.sameType(nowType(), curType());
    putBack({ title: t.title, cols: t.cols.length, heads: t.cols.map(function (c) { return c.h; }), fields: t.cols.map(function (c) { return c.f; }), vac: t.vac, tid: t.id });
    S.tdel = false;
    /* 残していない入力があった時は、戻せるようにする */
    var back = blank ? null : same ? S.tmsg && S.tmsg.back : was;   /* 続けて別の型を押した時は、手で入れた分へ戻せるままにする */
    S.tmsg = !back ? null : { cls: '', text: '入れてあった題と見出しを「' + t.name + '」に替えました。', back: back };
    paintSet(); paintSheet(); needVals(); focusOn('rl-t-' + t.id);
  }
  function focusOn(id) { var e = $(id); if (e) e.focus(); }
  function typeNg(d) {
    var er = d && d.error;
    return er === 'full' ? '型は' + L.MAX_TYPES + '個までです。使わない型を消すと、残せます。'
      : er === 'dup' ? '同じ名前の型があります。別の名前にしてください。'
        : er === 'gone' ? 'この型は、ほかの端末で消されていました。画面の内容はそのままです。残す時は、新しい名前を付けて「型に残す」を押してください。'
        : er === 'conflict' ? 'ほかの端末で先に変わっていたので、型の一覧を読み直しました。画面の内容はそのままです。確かめてから、もう一度押してください。'
          : '残せませんでした。題・見出し・名前に < > { } は使えません。';
  }
  /* 型の保存・消すの共通の流れ。成功・食い違いの後は一覧を読み直す（ほかの端末で足した型も出る） */
  function typeCall(name, args, ok) {
    if (S.tbusy) return;
    var my = S.gen;
    S.tbusy = true; S.tmsg = null; paintTypes();
    rpc(name, args).then(function (d) {
      if (!d || (d.ok !== true && !d.error)) throw { message: 'bad answer' };
      return readTypes().then(function (r) {
        S.tbusy = false;
        if (my !== S.gen) return;
        S.typesBad = r.bad;
        if (!r.bad) S.types = r.list;
        if (d.ok === true) ok(d); else S.tmsg = { cls: 'err', text: typeNg(d) };
        if (S.tid && !curType()) S.tid = '';
        S.tdel = false; paintTypes(); later();
      });
    })['catch'](function (e) {
      S.tbusy = false; note('型の保存', e);
      if (my !== S.gen) return;
      S.tmsg = { cls: 'err', text: txt(e && e.code) === '42501' ? 'このアカウントでは型を変えられません（事務所・管理者だけ）。' : '型を変えられませんでした。通信の状態を確かめて、もう一度押してください。印刷はこのままできます。' };
      paintTypes(); later();
    });
  }
  function later() { if (S.again) { S.again = false; load(); } }
  function saveType(id, rev, name) {
    var t = nowType(); t.name = txt(name).trim();
    if (!t.name) { S.tmsg = { cls: 'err', text: '型の名前を入れてください。' }; paintTypes(); focusOn('rl-tname'); return; }
    if (L.hasName([t.name, t.title].concat(t.cols.map(function (c) { return c.h; })), S.people)) { S.tmsg = { cls: 'err', text: '入居者の氏名が入っているので残せません。氏名を消してから押してください。' }; paintTypes(); return; }
    if (L.hasRoom([t.name, t.title].concat(t.cols.map(function (c) { return c.h; })), S.rooms.concat(S.people.map(function (p) { return p.room; })))) { S.tmsg = { cls: 'err', text: '居室の番号が入っているので残せません。番号を消してから押してください。' }; paintTypes(); return; }
    typeCall('res_list_type_put', { p_id: id, p_row: { name: t.name, title: t.title, cols: t.cols, vac: t.vac }, p_rev: rev }, function (d) {
      S.tid = txt(d.id);
      if (!id && S.tname.trim() === t.name) S.tname = '';   /* 待つ間に入れた次の名前は消さない */
      S.tmsg = { cls: 'ok', text: '「' + t.name + '」を残しました。ほかの事務所の端末でも使えます。' };
    });
  }
  function dropType(t) {
    typeCall('res_list_type_del', { p_id: t.id, p_rev: t.rev }, function () { S.tid = ''; S.tmsg = { cls: 'ok', text: '「' + t.name + '」を消しました。画面の内容はそのままです。' }; });
  }

  /* ── 列に自動で入れる項目（食事の形・薬局・居宅の名前は、選んだ時に初めて読む） ── */
  function wantKeys() { return S.fields.slice(0, S.cols).filter(function (k, i, a) { var f = L.fieldOf(k); return f && f.db && a.indexOf(k) === i; }); }
  function valsShort() { return S.tab === 'chk' && wantKeys().some(function (k) { return S.valKeys.indexOf(k) < 0; }); }
  /* 読めた答えに入っていない方の人数（名簿と項目を読んだ時刻がずれた時など） */
  function valsLack() { return S.tab === 'chk' && S.vals && !valsShort() && wantKeys().length ? S.people.filter(function (p) { return !S.vals[p.id]; }).length : 0; }
  function needVals(again) {
    var my = S.gen, lack = wantKeys().filter(function (k) { return S.valKeys.indexOf(k) < 0; });
    if (S.state !== 'ok' || !lack.length || S.valState === 'loading' || (S.valState === 'err' && !again)) { paintMsg(); paintPrint(); return; }
    S.valState = 'loading'; paintMsg(); paintPrint();
    rpc('res_list_vals_get', { p_keys: lack }).then(function (d) {
      if (my !== S.gen || isField()) return;
      if (!d || d.ok !== true || !Array.isArray(d.rows)) throw { message: 'bad answer' };
      S.vals = S.vals || {};
      d.rows.forEach(function (r) { var o = S.vals[r.id] = S.vals[r.id] || {}; lack.forEach(function (k) { o[k] = r[k]; }); });
      S.valKeys = S.valKeys.concat(lack); S.valState = '';
      if (S.tab === 'chk') paintSheet();
      needVals();   /* 読んでいる間に選び足した分 */
    })['catch'](function (e) {
      if (my !== S.gen) return;
      note('自動で入れる項目の読み込み', e); S.valState = 'err'; paintMsg(); paintPrint();
    });
  }

  /* ── 登録（歯科の名前と、受ける方の番号だけ） ── */
  function dirty() { return !!(!S.gone && S.cfg && S.saved && !S.noDb && !L.sameCfg(S.cfg, S.saved)); }
  function save() {
    if (S.saving || !dirty()) return;
    var c = L.normCfg({ a: S.cfg.a.trim(), b: S.cfg.b.trim(), ids: S.cfg.ids });
    S.saving = true; S.msg = null; paintMsg(); paintSave();
    rpc('res_list_cfg_put', { p_a: c.a, p_b: c.b, p_ids: c.ids, p_rev: S.saved.rev }).then(function (d) {
      S.saving = false;
      if (d && d.ok === true) { c.rev = Number(d.rev) || 0; S.saved = c; S.msg = { cls: 'ok', text: '登録しました。ほかの事務所の端末でも同じ内容になります。' }; }
      else if (d && d.error === 'conflict') {   /* 自分が変えた所だけを残し、ほかは先に登録された内容を取り込む（古い画面の値で消さない） */
        var theirs = L.normCfg(d);
        S.cfg = L.mergeCfg(S.saved, S.cfg, theirs); S.saved = theirs;
        S.msg = { cls: 'warn', text: 'ほかの端末で先に登録が変わっていたので、その内容を取り込みました。' + (dirty() ? '見直してから、もう一度「登録する」を押してください。' : '') };
        render(); return;
      }
      else S.msg = { cls: 'err', text: '登録できませんでした。歯科の名前は30字まで（< > { } は使えません）、受ける方は40人までです。' };
      paintMsg(); paintSave(); paintTabs();
    }, function (e) {
      S.saving = false; note('登録', e);
      S.msg = { cls: 'err', text: txt(e && e.code) === '42501' ? 'このアカウントでは登録できません（事務所・管理者だけ）。' : '登録できませんでした。通信の状態を確かめてください。印刷はこのままできます。' };
      paintMsg(); paintSave();
    });
  }

  /* ── 紙 ── */
  function pages() {
    if (S.tab === 'all') return L.clinicAll({ name: S.cfg.a.trim(), rows: L.rowsOf(S.people, S.vacAll ? S.rooms : []) });
    if (S.tab === 'few') {
      var on = {}; S.cfg.ids.forEach(function (i) { on['_' + i] = true; });
      return L.clinicFew({ name: S.cfg.b.trim(), year: S.year, rows: L.rowsOf(S.people.filter(function (p) { return on['_' + p.id]; }), []) });
    }
    return L.checkList({ day: S.dayChk ? L.dayText(dayJST(S.at)) : '', title: S.title.trim(), cols: S.cols, heads: S.heads.map(function (x) { return txt(x).trim(); }),
      rows: L.autoRows(L.rowsOf(S.people, S.vacChk ? S.rooms : []), S.fields.slice(0, S.cols), S.people, S.vals) });
  }
  function pt(n) { return n + 'pt'; }
  function sheet(p) {
    var cg = h('colgroup', null, p.cols.map(function (w) { var c = h('col'); c.style.width = pt(w); return c; }));
    var tb = h('tbody', null, p.rows.map(function (r) {
      var tr = h('tr', null, r.cells.map(function (c) {
        var td = h('td', { class: c.c, colspan: c.cs, rowspan: c.rs }, c.t || null);
        if (c.fs) td.style.fontSize = pt(c.fs);
        return td;
      }));
      tr.style.height = pt(r.h);
      return tr;
    }));
    var t = h('table', null, [cg, tb]); t.style.width = pt(p.tw);
    var s = h('div', { class: 'rls rls-' + p.key + (p.center ? ' mid' : '') }, [t, p.foot ? h('div', { class: 'rls-day' }, p.foot) : null]);
    s.style.padding = p.m.map(pt).join(' ');
    return s;
  }
  function paintSheet() {
    var box = $('rl-sheets'); clear(box);
    pages().forEach(function (p) { box.appendChild(sheet(p)); });
  }
  function print() {
    if (S.state !== 'ok' || (valsShort() && S.valState === 'loading')) return;
    var go = function () { if (valsShort() && S.valState === 'loading') { ng('列に入れる項目を読んでいます。終わってから、もう一度押してください。'); return; } try { if (!S.rooms.length) { S.rooms = L.roomsOf(F() ? F().roomPlan() : null); paintSheet(); } root.print(); } catch (e) { note('印刷', e); S.msg = { cls: 'err', text: '印刷を開けませんでした。もう一度押してください。' }; paintMsg(); } };
    var ng = function (m) { S.msg = { cls: 'warn', text: txt(m) }; paintMsg(); };
    if (root.SUPrint && typeof root.SUPrint.facGate === 'function') root.SUPrint.facGate(go, ng); else go();
  }

  /* ── 描く ── */
  function tabName(k) {
    var n = !S.cfg ? '' : k === 'all' ? S.cfg.a : k === 'few' ? S.cfg.b : '';
    n = n.replace(/[\s　]+/g, '');
    return k === 'chk' ? '入居者チェック一覧表' : n || (k === 'all' ? '歯科（全員）' : '歯科（受ける方だけ）');
  }
  function paintTabs() {
    Array.prototype.forEach.call($('rl-tabs').querySelectorAll('button'), function (b) {
      var k = b.getAttribute('data-tab');
      b.textContent = tabName(k);
      if (k === S.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  /* 設定を読めなかった知らせは、読めるまで出し続ける（受ける方が空の紙を、気づかずに刷らないため） */
  function paintMsg() {
    var bad = S.state === 'ok' && S.cfgBad, b = $('rl-msg');
    var short = S.state === 'ok' && valsShort() && S.valState === 'err';   /* 自動で入れる列が空のまま、気づかずに刷らないため */
    var lack = S.state === 'ok' ? valsLack() : 0;
    var m = (short ? { cls: 'warn', text: (S.msg ? S.msg.text + ' ' : '') + '列に自動で入れる項目を読めませんでした。その列は空のままです。もう一度読み込んでください。' } : null) || (lack ? { cls: 'warn', text: (S.msg ? S.msg.text + ' ' : '') + '自動で入れる項目を読めなかった方が ' + lack + '名います。その方の欄は空です。' } : null) || S.msg || (bad ? { cls: 'warn', text: '登録してある歯科の名前と受ける方を読めませんでした。もう一度読み込むか、この場で入れて印刷してください。' } : null);
    b.className = 'rl-msg' + (m ? ' ' + m.cls : ''); clear(b); b.hidden = !m;
    if (m) b.appendChild(document.createTextNode(m.text));
    if (short) b.appendChild(h('button', { type: 'button', class: 'rl-btn', id: 'rl-vals-re', onclick: function () { needVals(true); } }, 'もう一度読み込む'));
    else if (bad) b.appendChild(h('button', { type: 'button', class: 'rl-btn', id: 'rl-reload', onclick: load }, 'もう一度読み込む'));
  }
  function paintPrint() { var b = $('rl-print'), w = S.state === 'ok' && valsShort() && S.valState === 'loading'; b.disabled = S.state !== 'ok' || w; $('rl-work').classList.toggle('wait', w); b.textContent = w ? '項目を読んでいます…' : '印刷する（A4 縦）'; }
  function paintSave() { var b = $('rl-save'); if (!b) return; b.hidden = S.noDb; b.disabled = S.saving || !dirty(); b.textContent = S.saving ? '登録しています…' : dirty() ? '登録する' : '登録済み'; }
  function field(label, input, hint) { return h('label', { class: 'rl-f' }, [h('span', null, label), input, hint ? h('small', null, hint) : null]); }
  function input(id, val, at, on) {
    var o = { type: 'text', id: id, value: val, autocomplete: 'off', oninput: function () { on(this.value); paintSheet(); if (S.tab === 'chk') paintTypes(); } };
    Object.keys(at || {}).forEach(function (k) { o[k] = at[k]; });
    return h('input', o);
  }
  function check(id, label, on, set) { return h('label', { class: 'rl-c' }, [h('input', { type: 'checkbox', id: id, checked: on, onchange: function () { set(this.checked); } }), h('span', null, label)]); }
  function saveBtn() { return h('button', { type: 'button', class: 'rl-btn', id: 'rl-save', onclick: save }, '登録する'); }
  function clinicInput(key) {
    return field('歯科の名前（紙の左上）', input('rl-name', S.cfg[key], { maxlength: 30 }, function (v) { S.cfg[key] = v; paintTabs(); paintSave(); }));
  }
  function setAll() {
    return [clinicInput('a'), saveBtn(),
      check('rl-vac', '空いている居室も行を入れる', S.vacAll, function (v) { S.vacAll = v; paintSheet(); }),
      h('p', { class: 'rl-n' }, S.people.length + '名（入居者マスタの在籍の方・部屋順）')];
  }
  function setFew() {
    var on = {}; S.cfg.ids.forEach(function (i) { on['_' + i] = true; });
    var n = S.people.filter(function (p) { return on['_' + p.id]; }).length;
    var lost = S.cfg.ids.filter(function (i) { return !S.people.some(function (p) { return p.id === i; }); }).length;   /* 退居などで名簿にいない方。見えないまま残さない */
    return [clinicInput('b'),
      field('日付に入れておく年（令和）', input('rl-year', S.year, { maxlength: 2, inputmode: 'numeric', class: 'short' }, function (v) { S.year = v; }), '空にすると手書きの欄になります'),
      h('fieldset', { class: 'rl-pick' }, [h('legend', null, ['受ける方 ', h('b', { id: 'rl-n' }, n + '名')]),
        h('div', { class: 'rl-ppl' }, S.people.filter(function (p) { return on['_' + p.id]; }).concat(S.people.filter(function (p) { return !on['_' + p.id]; })).map(function (p) {   /* 今受けている方を上に */
          return check('rl-p-' + p.id, (p.room ? p.room + '　' : '') + p.name, on['_' + p.id], function (v) {
            S.cfg.ids = S.cfg.ids.filter(function (i) { return i !== p.id; });
            if (v) S.cfg.ids.push(p.id);
            $('rl-n').textContent = S.people.filter(function (q) { return S.cfg.ids.indexOf(q.id) >= 0; }).length + '名';
            paintSave(); paintSheet();
          });
        }))]),
      lost ? h('button', { type: 'button', class: 'rl-btn', id: 'rl-lost', onclick: function () {
        S.cfg.ids = S.cfg.ids.filter(function (i) { return S.people.some(function (p) { return p.id === i; }); }); paintSet(); paintSheet();
      } }, '名簿にいない方 ' + lost + '名を外す') : null,
      saveBtn()];
  }
  /* 型の箱: 一覧から1押しで呼び出す・今の内容を残す・直す・消す。口が無い時（統合 0292 の前）は出さない */
  function paintTypes() {
    var box = $('rl-types'); if (!box || (S.comp && box.contains(S.comp))) return;   /* 型の名前を日本語に変換している間は描き直さない */
    var act = document.activeElement, had = act && box.contains(act) ? act.id : '', pos = had === 'rl-tname' ? act.selectionStart : null;
    clear(box);
    if (S.noTypes) return;
    var cur = curType(), edited = cur && !L.sameType(nowType(), cur);
    box.appendChild(h('span', { class: 'rl-th' }, 'よく使う型（押すと出ます）'));
    if (S.types.length) box.appendChild(h('div', { class: 'rl-tl' }, S.types.map(function (t) {
      return h('button', { type: 'button', id: 'rl-t-' + t.id, 'aria-pressed': t.id === S.tid ? 'true' : 'false', disabled: S.tbusy, onclick: function () { useType(t); } }, [h('b', null, t.name), t.id === S.tid && edited ? h('small', null, '直しています') : h('small', null, t.cols.length + '列')]);
    })));
    else if (!S.typesBad) box.appendChild(h('p', { class: 'rl-n' }, 'まだありません。下の題と見出しを入れて、名前を付けて残すと、ここから1押しで出せます。'));
    if (S.typesBad) box.appendChild(h('p', { class: 'rl-tm err' }, ['型の一覧を読めませんでした。題と見出しを入れて刷ることはできます。', h('button', { type: 'button', class: 'rl-lk', id: 'rl-tre', disabled: S.tbusy, onclick: rereadTypes }, 'もう一度読み込む')]));
    if (S.tmsg) box.appendChild(h('p', { class: 'rl-tm ' + S.tmsg.cls, role: 'status' }, [S.tmsg.text, S.tmsg.back ? h('button', { type: 'button', class: 'rl-lk', id: 'rl-tback', onclick: function () { putBack(S.tmsg.back); S.tmsg = null; paintSet(); paintSheet(); needVals(); focusOn('rl-title'); } }, '元に戻す') : null]));
    if (cur && S.tdel) box.appendChild(h('div', { class: 'rl-ta', role: 'group', 'aria-label': '型を消す確かめ' }, [h('span', null, '「' + cur.name + '」を消しますか？'),
      h('button', { type: 'button', class: 'rl-btn', id: 'rl-tdel-ok', disabled: S.tbusy, onclick: function () { dropType(cur); } }, '消す'),
      h('button', { type: 'button', class: 'rl-btn', id: 'rl-tdel-no', disabled: S.tbusy, onclick: function () { S.tdel = false; paintTypes(); focusOn('rl-tdel'); } }, 'やめる')]));
    else if (cur) box.appendChild(h('div', { class: 'rl-ta' }, [
      h('button', { type: 'button', class: 'rl-btn', id: 'rl-tup', disabled: S.tbusy || !edited, onclick: function () { saveType(cur.id, cur.rev, cur.name); } }, S.tbusy ? '残しています…' : '直した内容で残す'),
      h('button', { type: 'button', class: 'rl-btn', id: 'rl-tdel', disabled: S.tbusy, onclick: function () { S.tdel = true; S.tmsg = null; paintTypes(); focusOn('rl-tdel-no'); } }, '消す')]));
    if (S.types.length >= L.MAX_TYPES) box.appendChild(h('p', { class: 'rl-n' }, '型は' + L.MAX_TYPES + '個までです。使わない型を消すと、新しく残せます。'));
    else if (!S.typesBad) box.appendChild(h('div', { class: 'rl-ta' }, [
      h('input', { type: 'text', id: 'rl-tname', value: S.tname, maxlength: 20, autocomplete: 'off', placeholder: '新しい型の名前', 'aria-label': '新しい型の名前', oninput: function () { S.tname = this.value; }, oncompositionstart: function () { S.comp = this; }, oncompositionend: function () { S.comp = null; S.tname = this.value; setTimeout(paintTypes, 0); } }),
      h('button', { type: 'button', class: 'rl-btn', id: 'rl-tnew', disabled: S.tbusy, onclick: function () { saveType(null, null, S.tname); } }, S.tbusy ? '残しています…' : '型に残す')]));
    if (had) { var e = $(had); if (e) { e.focus(); if (pos !== null) e.setSelectionRange(pos, pos); } }
  }
  /* 列に入れる物の選び。食事の形・薬局・居宅は、口が無い時（統合 0292 の前）は出さない */
  function fieldPick(k) {
    var sel = h('select', { id: 'rl-f' + k, 'aria-label': (k + 1) + '列目に入れる物', onchange: function () {
      var was = L.fieldOf(S.fields[k]), now = L.fieldOf(this.value), head = txt(S.heads[k]).trim();
      S.fields[k] = now ? now.k : '';
      if (!head || (was && head === was.nm)) { S.heads[k] = now ? now.nm : ''; $('rl-h' + k).value = S.heads[k]; }   /* 自分で入れた見出しは変えない */
      paintSheet(); paintTypes(); if (S.valState === 'err') S.valState = ''; needVals();
    } }, [h('option', { value: '' }, '手書き')].concat(L.FIELDS.filter(function (f) { return !f.db || !S.noTypes; }).map(function (f) { return h('option', { value: f.k }, f.nm); })));
    sel.value = txt(S.fields[k]);
    return sel;
  }
  function setChk() {
    var out = [S.noTypes ? null : h('div', { class: 'rl-types', id: 'rl-types', role: 'group', 'aria-label': 'よく使う型' }),
      field('左上の題', input('rl-title', S.title, { maxlength: 60 }, function (v) { S.title = v; })),
      h('div', { class: 'rl-f', role: 'group', 'aria-label': '記入する列の数' }, [h('span', null, '記入する列の数'), h('div', { class: 'rl-seg' }, [1, 2, 3, 4, 5, 6, 7, 8].map(function (n) {
        return h('button', { type: 'button', 'aria-pressed': n === S.cols ? 'true' : 'false', 'aria-label': n + '列', 'data-n': n, onclick: function () { S.cols = n; paintSet(); paintSheet(); needVals(); var b = document.querySelector('.rl-seg [data-n="' + n + '"]'); if (b) b.focus(); } }, n);
      }))])];
    var heads = h('div', { class: 'rl-heads', role: 'group', 'aria-label': '列の見出し' }, [h('span', null, '列の見出しと、入れる物（空のままなら手書き）')]);
    for (var i = 0; i < S.cols; i++) (function (k) {
      heads.appendChild(h('div', { class: 'rl-hd' }, [input('rl-h' + k, S.heads[k], { maxlength: 30, 'aria-label': (k + 1) + '列目の見出し', placeholder: (k + 1) + '列目' }, function (v) { S.heads[k] = v; }), fieldPick(k)]));
    })(i);
    out.push(heads, check('rl-vac', '空いている居室も行を入れる', S.vacChk, function (v) { S.vacChk = v; paintSheet(); paintTypes(); }),
      check('rl-day', '紙の右下に、名簿の日付を出す', S.dayChk, function (v) { S.dayChk = v; paintSheet(); }));
    return out;
  }
  function paintSet() {
    var box = $('rl-set'); clear(box);
    (S.tab === 'all' ? setAll() : S.tab === 'few' ? setFew() : setChk()).forEach(function (e) { if (e) box.appendChild(e); });
    paintSave(); paintTypes();
  }
  function render() {
    var ok = S.state === 'ok', st = $('rl-state');
    paintTabs(); paintMsg();
    paintPrint();
    $('rl-work').hidden = !ok; st.hidden = ok; clear(st);
    if (S.state === 'loading') st.appendChild(h('p', null, '入居者マスタの名簿を読んでいます…'));
    if (S.state === 'err') { st.appendChild(h('p', null, S.err)); st.appendChild(h('button', { type: 'button', class: 'rl-btn', onclick: load }, 'もう一度読み込む')); }
    if (ok) { paintSet(); paintSheet(); } else { clear($('rl-sheets')); clear($('rl-set')); }
  }

  /* ── 起動 ── */
  function gateText(title, line) {
    var g = $('rl-gate');
    clear(g); g.hidden = false; $('rl-app').hidden = true;
    g.appendChild(h('h2', null, title)); g.appendChild(h('p', null, line));
    g.appendChild(h('p', null, h('a', { class: 'rl-btn', href: 'index.html' }, 'メニューへ戻る')));
  }
  /* 現場の端末になっていたら、名簿と紙を先に消してから読み込み直す（離脱の確かめで氏名が残らないように） */
  function leave() {
    if (!isField()) return false;
    S.gen++; S.gone = true; S.people = []; S.vals = null; S.valKeys = []; S.cfg = S.saved = null; S.state = 'loading'; render();
    location.reload();
    return true;
  }
  function start() {
    S.year = L.defaultYear(todayJST()); S.cols = L.DEF_COLS;
    $('rl-gate').hidden = true; $('rl-app').hidden = false;
    $('rl-print').addEventListener('click', print);
    Array.prototype.forEach.call($('rl-tabs').querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () { S.tab = b.getAttribute('data-tab'); S.msg = null; if (S.tmsg && !S.tmsg.back && S.tmsg.cls !== 'err') S.tmsg = null; S.tdel = false; render(); });
    });
    root.addEventListener('beforeunload', function (e) { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
    root.addEventListener('storage', function (e) { if (!e.key || e.key === 'su_device_role') leave(); });   /* 開いている間に現場の端末へ変わった */
    root.addEventListener('pageshow', function (e) { if (e.persisted) leave(); });   /* 「戻る」で前の画面がそのまま戻った */
    /* 開いたままの画面で古い名簿を刷らない: 30分たって戻った時は読み直す（登録していない変更がある時は読み直さない） */
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || leave() || S.state !== 'ok' || S.saving || S.tbusy || S.noDb || dirty() || Date.now() - S.at < 30 * 60000) return;
      load();
    });
    if (F() && typeof F().onReady === 'function') F().onReady(function () { load(); }); else load();
  }
  function boot() {
    if (isField()) { gateText('この画面は事務所のパソコンで使います', 'この端末は「現場」として設定されているため、入居者一覧表は開きません。'); return; }
    if (!root.SUAppGate || !L || !root.SUResRead) { gateText('画面の部品を読み込めませんでした', 'ページを読み込み直してください。'); return; }
    root.SUAppGate.run('resident-list', { dirty: dirty }).then(function (ok) { if (ok) start(); })
      ['catch'](function (e) { note('起動', e); gateText('「入居者一覧表」を開けませんでした', 'ページを読み込み直してください。'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
})(window);
