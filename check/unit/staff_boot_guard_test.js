/* 職員マスタ（staff-master.js）の起動の守りの試験（2026-12-14 本人指示「同じエラーが起きないよう改善せよ」）
   実行: node check/unit/staff_boot_guard_test.js
   対象を差し替える: STAFF_JS=/tmp/変異版.js node check/unit/staff_boot_guard_test.js
   守ること:
     1 起動のどこか1段で例外が出ても、一覧の読み込み（loadList）まで必ず届く。落ちた段の名前は su-errors.js の記録に残す
     2 起動の外側（start_ そのもの）で落ちても、一覧の読み込みを1回試す
     3 一度も読めていない間は、件数に「0」を出さない（職員が消えたように見せない）
     4 読み込んでいない・読み込み中でもない・案内も出ていない時は、「一覧を読み込む」の案内を必ず出す（空の表だけを残さない）
     5 一覧の読み込みの送る前の処理で例外が出ても、「読み込み中」の印を立てたままにしない（再読み込みが黙って効かなくならない）
   画面の実関数を名前で切り出し、通信と画面の部品は架空のものに差し替えて呼ぶ。氏名・実データは使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(process.env.STAFF_JS || path.join(__dirname, '..', '..', 'staff-master.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
function grab(name) {
  let i = SRC.indexOf('\nfunction ' + name + '(');
  if (i < 0) i = SRC.indexOf('\nasync function ' + name + '(');
  if (i < 0) throw new Error('関数が見つかりません: ' + name);
  let d = 0, seen = false;
  for (let k = SRC.indexOf('{', i); k < SRC.length; k++) {
    if (SRC[k] === '{') { d++; seen = true; } else if (SRC[k] === '}') { d--; if (seen && d === 0) return SRC.slice(i, k + 1); }
  }
  throw new Error('終わりが見つかりません: ' + name);
}
const flush = () => new Promise((r) => setImmediate(r));
function el() { return { textContent: '', hidden: true, classList: { add() {}, toggle() {} }, children: [] }; }

/* 起動の段（start_・startLoads_）を、段の中身を全部記録だけの偽物にして動かす */
const STEPS = ['restoreUi', 'snapshotDefaultEnumCodes', 'fillSelect', 'buildQualChips', 'buildCmtPicker', 'fillFileKinds', 'fillSettings',
  'buildCorpForm', 'bindEvents', 'buildListHead', 'showScreen', 'startWizIfNew', 'renderWiz', 'updateFilesBtn', 'updateEnumBtn',
  'refreshCaps', 'loadList', 'loadEnums', 'loadCorp', 'loadCommittees', 'applyLocality', 'probeLive'];
function bootSb(throwIn) {
  const els = {};
  const sb = {
    ST: { screen: 'list', loaded: false, loading: false },
    called: [], notes: [],
    $: (id) => els[id] || (els[id] = el()),
    cfgReady: () => true,
    setState() {},
    window: { StaffCalc: { today: () => '2026-12-14' }, SUErrors: { note: (k, e, w) => sb.notes.push(w) } },
    els
  };
  STEPS.forEach((n) => {
    sb[n] = function () {
      sb.called.push(n);
      if (throwIn.indexOf(n) >= 0) throw new Error('試験の例外');
      if (n === 'showScreen' || n === 'refreshCaps' || n === 'probeLive') return Promise.resolve();
      return undefined;
    };
  });
  vm.createContext(sb);
  const bi = SRC.indexOf('var BOOT_BUILD_STEPS');
  vm.runInContext(SRC.slice(bi, SRC.indexOf('\n', bi)) + '\n' + ['bootStep_', 'bootFail_', 'start_', 'startLoads_'].map(grab).join('\n'), sb);
  return sb;
}

(async () => {
console.log('1 起動の1段で例外が出ても、一覧の読み込みまで届く');
['restoreUi', 'bindEvents', 'buildCorpForm', 'showScreen', 'startWizIfNew', 'renderWiz', 'updateFilesBtn', 'updateEnumBtn', 'refreshCaps'].forEach((bad) => {
  const sb = bootSb([bad]);
  let threw = false;
  try { sb.start_(); } catch (e) { threw = true; }
  t(bad + ' で落ちても start_ は例外を外へ出さない', !threw);
  t(bad + ' で落ちても loadList を呼ぶ', sb.called.indexOf('loadList') >= 0, sb.called);
  t(bad + ' で落ちた段の名前を記録に残す', sb.notes.indexOf('stfm:' + bad) >= 0, sb.notes);
});
{
  const sb = bootSb(['restoreUi', 'bindEvents', 'updateEnumBtn', 'refreshCaps']);
  sb.start_();
  t('いくつ落ちても、後の読み込み（選択肢・法人設定・委員会）も呼ぶ', ['loadEnums', 'loadCorp', 'loadCommittees', 'applyLocality'].every((n) => sb.called.indexOf(n) >= 0), sb.called);
}
{
  const sb = bootSb([]);
  sb.start_();
  const order = sb.called.filter((n, i, a) => n !== 'probeLive' && n !== a[i - 1]);   /* fillSelect は選択肢ごとに4回続けて呼ぶ */
  t('何も落ちない時は、今までと同じ順で呼ぶ', JSON.stringify(order) === JSON.stringify(STEPS.filter((n) => n !== 'probeLive')), order);
  t('何も落ちない時は、記録を残さない', sb.notes.length === 0, sb.notes);
}

{
  const sb = bootSb([]);
  sb.refreshCaps = () => { sb.called.push('refreshCaps'); return Promise.reject(new Error('通信の失敗')); };
  sb.start_();
  await flush();
  t('機能の確かめの通信が失敗しても、保存は止めない（記録だけ）', !sb.ST.bootFails && sb.notes.indexOf('stfm:refreshCaps') >= 0, [sb.ST.bootFails, sb.notes]);
}
{
  const sb = bootSb(['fillSelect']);
  sb.start_();
  t('組み立ての段が落ちたら、保存を止める印を立てる', sb.ST.bootFails === 1, sb.ST.bootFails);
}
for (const bad of ['restoreUi', 'buildListHead', 'startWizIfNew', 'renderWiz', 'updateFilesBtn', 'updateEnumBtn', 'loadEnums', 'loadCorp', 'loadCommittees', 'applyLocality']) {
  const sb = bootSb([bad]);
  sb.start_();
  t(bad + ' が落ちても保存は止めない（記録だけ）', !sb.ST.bootFails && sb.notes.indexOf('stfm:' + bad) >= 0, [sb.ST.bootFails, sb.notes]);
}

console.log('2 起動の外側で落ちても、一覧の読み込みを試す');
{
  const i = SRC.indexOf("window.SUAppGate.run('staff-master'");
  const seg = SRC.slice(i, i + 300);
  t('開く前の確かめの後は bootStart_ だけを呼ぶ', /\.then\(function \(ok\) \{ if \(ok\) bootStart_\(\); \}\)/.test(seg), seg.slice(0, 200));
  for (const how of ['throw', 'ok']) {
    const sb = { ST: { loaded: false, loading: false }, notes: [], loads: 0,
      start_: () => { if (how === 'throw') throw new Error('試験の例外'); },
      loadList: () => { sb.loads++; },
      window: { SUErrors: { note: (k, e, w) => sb.notes.push(w) } } };
    vm.createContext(sb);
    vm.runInContext(['bootFail_', 'bootStart_'].map(grab).join('\n'), sb);
    let threw = false;
    try { sb.bootStart_(); } catch (e) { threw = true; }
    if (how === 'throw') {
      t('起動の外側で落ちても例外を外へ出さない', !threw);
      t('起動の外側で落ちたら記録を残し、一覧の読み込みを1回試す', sb.notes.indexOf('stfm:start') >= 0 && sb.loads === 1, [sb.notes, sb.loads]);
    } else {
      t('落ちない時は、ここから一覧を読みに行かない（二重に読まない）', !threw && sb.loads === 0 && sb.notes.length === 0);
    }
  }
}

console.log('3・4 一度も読めていない間は「0」を出さず、空の表だけを残さない');
function filterSb(st) {
  const box = el(); box.hidden = false;   /* 本番の初めの形: 見えているが中身が空（staff-master.html の listState に hidden は無い） */
  const els = { listBody: { children: [] }, lb_all: el(), lb_active: el(), lb_retired: el(), listCount: el(), listState: box };
  const sb = {
    ST: Object.assign({ q: '', rows: [], byId: {}, filter: 'retired', loaded: false, loading: false }, st),
    states: [],
    $: (id) => els[id] || (els[id] = el()),
    txt: (v) => (v == null ? '' : String(v)),
    SC: () => ({ normKana: (s) => s, normName: (s) => s, statusOf: () => 'active' }),
    mergedRow: (id) => ({ id }), asOfDate: () => '2026-12-14',
    setState: (id, kind, title, body, label, fn) => { sb.states.push({ id, kind, title, label, fn }); els[id].hidden = !(kind || title); },
    loadList: () => { sb.loadCalls = (sb.loadCalls || 0) + 1; },
    els
  };
  vm.createContext(sb);
  vm.runInContext(grab('applyFilter'), sb);
  return sb;
}
{
  const sb = filterSb({});
  sb.applyFilter();
  t('読めていない時は「すべて」に数を付けない', sb.els.lb_all.textContent === 'すべて', sb.els.lb_all.textContent);
  t('読めていない時は「在職中」「退職済」にも数を付けない', sb.els.lb_active.textContent === '在職中' && sb.els.lb_retired.textContent === '退職済');
  const s = sb.states.filter((x) => x.id === 'listState').pop();
  t('案内が出ていない時は「一覧を読み込む」の案内を出す', !!s && s.kind === 'warn' && s.label === '一覧を読み込む', s);
  if (s && s.fn) s.fn();
  t('案内のボタンで一覧を読み込む', sb.loadCalls === 1);
}
{
  const sb = filterSb({});
  sb.els.listState.hidden = true;   /* 一度読めた後に隠した箱 */
  sb.applyFilter();
  t('隠れた箱でも案内を出す', sb.states.some((x) => x.label === '一覧を読み込む'));
}
{
  const sb = filterSb({ loading: true });
  sb.applyFilter();
  t('読み込み中は案内を出し直さない（「読み込み中…」を消さない）', sb.states.length === 0, sb.states);
}
{
  const sb = filterSb({});
  sb.els.listState.hidden = false; sb.els.listState.textContent = '接続先が未設定です';   // 既に案内が出ている
  sb.applyFilter();
  t('ほかの案内が出ている時は上書きしない', sb.states.length === 0, sb.states);
}
{
  const sb = filterSb({ loaded: true, rows: [{ id: 'S0001' }, { id: 'S0002' }], byId: { S0001: {}, S0002: {} } });
  sb.applyFilter();
  t('読めた後は今までどおり数を出す', sb.els.lb_all.textContent === 'すべて 2' && sb.els.lb_active.textContent === '在職中 2' && sb.els.lb_retired.textContent === '退職済 0', [sb.els.lb_all.textContent, sb.els.lb_retired.textContent]);
}

console.log('5 送る前の処理で例外が出ても「読み込み中」を立てたままにしない');
  const els = { listWrap: el(), listState: el() };
  const sb = {
    ST: { loading: false, screen: 'cmt', rows: [], listOkAt: 0, listOkN: 0 },
    states: [],
    $: (id) => els[id] || (els[id] = el()),
    cfgReady: () => true,
    renderCmt: () => { throw new Error('試験の例外'); },   /* 委員会の描き直しが毎回落ちる端末 */
    window: { SUErrors: { note: () => {} } },
    setState: (id, kind, title) => sb.states.push({ id, kind, title }),
    apiPost: () => { sb.sent = (sb.sent || 0) + 1; return Promise.resolve({ ok: true, rows: [] }); },
    smAfterDialog_: (v) => v,
    errText: (e) => String(e && e.message), errHint: () => '',
    doneLoadList: null,
    els
  };
  vm.createContext(sb);
  vm.runInContext([grab('loadList'), grab('bootFail_'), 'function doneLoadList() { ST.loading = false; }'].join('\n'), sb);
  let threw = false, p;
  try { p = sb.loadList(); } catch (e) { threw = true; }
  t('loadList は例外を外へ出さない', !threw);
  await p; await flush();
  t('終わった後は「読み込み中」の印を下ろす', sb.ST.loading === false, sb.ST.loading);
  t('委員会の描き直しが落ちても、一覧の要求は送る', sb.sent === 1, sb.sent);
  t('描き直しの失敗では保存を止めない（記録だけ）', !sb.ST.bootFails, sb.ST.bootFails);

  console.log('6 起動の段が落ちた画面では、書く送信を止める（空の欄で消さない）');
  for (const [fails, act, want] of [[1, 'bulkSave', true], [1, 'setCorp', true], [1, 'uploadFile', true], [1, 'list', false], [0, 'bulkSave', false]]) {
    const ab = { ST: { bootFails: fails }, REQ_WRITE_ACTIONS: ['bulkSave', 'importRows', 'uploadFile', 'removeFile', 'setEnums', 'setCommittees', 'setCorp'],
      mkErr: (m) => new Error(m), loadCfg: () => { throw new Error('先へ進んだ'); } };
    vm.createContext(ab);
    vm.runInContext(grab('apiPost'), ab);
    let msg = '';
    try { await ab.apiPost(act, {}); } catch (e) { msg = e.message; }
    const blocked = /保存を止めています/.test(msg);
    t((fails ? '準備が途中の画面で ' : '普通の画面で ') + act + (want ? ' は止める' : ' は止めない'), blocked === want, msg);
  }
  const src = SRC.slice(SRC.indexOf('var REQ_WRITE_ACTIONS'), SRC.indexOf('var REQ_WRITE_ACTIONS') + 200);
  t('画面の書く action の一覧は試験と同じ', /\['bulkSave', 'importRows', 'uploadFile', 'removeFile', 'setEnums', 'setCommittees', 'setCorp'\]/.test(src), src);

  console.log('\n' + (fail ? '✗ ' : '✓ ') + pass + ' 件合格・' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
})();
