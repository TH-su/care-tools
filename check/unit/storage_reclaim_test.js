/* 週間計画・体重管理：同じサイトの保存領域を、未送信の印に触れずに空ける（2026-12-14・ワークスケジュールの QuotaExceededError の直し）
   実行: node check/unit/storage_reclaim_test.js
   守ること:
     A. 週間計画の起動の剪定（pruneCareBackups_ → pruneCareOrphanBackups_）は、日付つきの一回限りの退避のうち、
        名前が決まった形に一字一句合い、日付から90日を過ぎた物だけを消す。本体が読めない時は何も消さない
     B. 未送信の印・送信待ち（unsent-calc.js が数える鍵）・世代の控え・ワークスケジュールの控え・本体は1字も変わらない
     C. 体重管理の保存は二世代目を書かず、前の版の二世代目を捨てる。控えから戻した起動では二世代目を残す
   ★架空データのみ。実物の関数を画面から切り出して動かす */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const CS = fs.readFileSync(path.join(ROOT, 'care-schedule.html'), 'utf8');
const WR = fs.readFileSync(path.join(ROOT, 'weight-record.html'), 'utf8');
const UC = fs.readFileSync(path.join(ROOT, 'unsent-calc.js'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
function cut(src, head) { const h = src.indexOf(head); if (h < 0) throw new Error('見つからない: ' + head); let i = src.indexOf('{', h), d = 0; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } } }
function cutLine(src, head) { const h = src.indexOf(head); if (h < 0) throw new Error('見つからない: ' + head); return src.slice(h, src.indexOf('\n', h)); }
function cutArr(src, head) { const h = src.indexOf(head); if (h < 0) throw new Error('見つからない: ' + head); return src.slice(h, src.indexOf('];', h) + 2); }
function mkLS(store) {
  return {
    get length() { return Object.keys(store).length; },
    key: (i) => Object.keys(store)[i] == null ? null : Object.keys(store)[i],
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; }
  };
}

/* unsent-calc.js が数える鍵（未送信・送信待ちの印）を、そのファイルから取り出す（一覧が増えたら試験も自動で増える） */
const UNSENT = Array.from(new Set((UC.match(/get\(st, *'([^']+)'\)/g) || []).map(s => s.replace(/^get\(st, *'|'\)$/g, ''))));
t('0. 未送信の鍵の一覧を unsent-calc.js から取り出せた（10件以上）', UNSENT.length >= 10, UNSENT);

/* ── A・B 週間計画 ── */
const csCode = [
  cutLine(CS, "const LS_KEY     = 'care_schedule_v2';"),
  cutLine(CS, "const CS_FIELD_BASE_KEY = "),
  cutArr(CS, 'const CS_ORPHAN_BACKUP_RE_ = ['),
  cutLine(CS, 'const CS_ORPHAN_BACKUP_DAYS_ = '),
  cut(CS, 'function pruneCareOrphanBackups_('),
  cut(CS, 'function pruneCareBackups_('),
  'this.pruneCareBackups_ = pruneCareBackups_; this.pruneCareOrphanBackups_ = pruneCareOrphanBackups_;'
].join('\n');
function csWorld(store, now) {
  const ctx = { localStorage: mkLS(store), JSON, console: { error() {}, warn() {}, info() {} } };
  const RealDate = Date;
  ctx.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
  vm.createContext(ctx); vm.runInContext(csCode, ctx);
  return ctx;
}
const NOW = new Date(2026, 11, 14, 9, 0, 0).getTime();
const body = JSON.stringify({ residents: [{ id: 'r1', name: '架空 花子', events: [] }] });
const keepStore = {
  care_schedule_v2: body,
  cs_backup_gens_v1: JSON.stringify([{ at: 1, json: body }]),
  cs_residents_backup_v1: JSON.stringify({ at: 1, residents: [] }),
  care_schedule_v2_backup_ws: 'w'.repeat(50),
  care_schedule_v2_gens_ws: '[]',
  ['care_schedule_v2_backup_' + (NOW - 1000)]: 'newest-ts',
  care_schedule_v2_bak_20261201_namefix: 'recent',          /* 90日以内は残す */
  care_schedule_v2_bak_20260803_NameFix: 'upper',           /* 形が違う（大文字）は当てない */
  care_schedule_v2_bak_20260803: 'noname',                  /* 名前の無い形は当てない */
  cs_undo_bath_2026080: 'short-date',                       /* 日付が7桁は当てない */
  cs_undo_other_20260805: 'other-kind',                     /* 決まった種類でない */
  'x_care_schedule_v2_bak_20260803_bath': 'prefixed',       /* 頭に別の字 */
  cs_field_base_v1: 'fb',
  cs_writer_stamp_v1: '1'
};
UNSENT.forEach((k, i) => { if (!(k in keepStore)) keepStore[k] = '{"u":' + i + '}'; });
const orphan = {
  care_schedule_v2_bak_20260803_premasterimport: 'a'.repeat(30),
  care_schedule_v2_bak_20260803_namefix: 'b'.repeat(30),
  care_schedule_v2_bak_20260805_bath: 'c'.repeat(30),
  care_schedule_v2_prefloor_backup_20260717: 'd'.repeat(30),
  cs_undo_bath_20260803: 'e', cs_undo_bath_20260805: 'f', cs_undo_delete_20260805: 'g',
  cs_watch_base_20260804: 'h', cs_watch_log_20260804: 'i'
};
{
  const store = Object.assign({}, keepStore, orphan);
  const before = Object.assign({}, keepStore);
  const ctx = csWorld(store, NOW);
  ctx.pruneCareBackups_();
  const gone = Object.keys(orphan).filter(k => !(k in store));
  t('A1. 90日を過ぎた日付つきの一回限りの退避（9件）を全部消す', gone.length === Object.keys(orphan).length, Object.keys(orphan).filter(k => k in store));
  const changed = Object.keys(before).filter(k => store[k] !== before[k]);
  t('B1. 未送信の印・世代の控え・ワークスケジュールの控え・本体・形の違う名前は1字も変わらない', changed.length === 0, changed);
  t('B2. unsent-calc.js の鍵は全部そのまま', UNSENT.every(k => store[k] === before[k]), UNSENT.filter(k => store[k] !== before[k]));
}
{
  const store = Object.assign({}, keepStore, orphan); store.care_schedule_v2 = '{壊れた';
  const ctx = csWorld(store, NOW);
  ctx.pruneCareOrphanBackups_();
  t('A2. 本体が読めない時は日付つきの退避を1件も消さない', Object.keys(orphan).every(k => k in store));
}
{
  const store = Object.assign({}, orphan);
  const ctx = csWorld(store, NOW);
  ctx.pruneCareOrphanBackups_();
  t('A3. 本体が無い時も消さない', Object.keys(orphan).every(k => k in store));
}
{
  const store = Object.assign({}, keepStore, orphan);
  const ctx = csWorld(store, new Date(2026, 8, 1).getTime());   /* 2026-09-01 では一番古い 7/17 も 90日以内 */
  ctx.pruneCareOrphanBackups_();
  t('A4. 日付から90日以内の時は消さない', Object.keys(orphan).every(k => k in store));
}

/* ── C 体重管理 ── */
function wrWorld(store, recovered) {
  const ctx = { localStorage: mkLS(store), console: { error() {}, info() {}, warn() {} }, JSON, Date, window: { dispatchEvent() {} }, CustomEvent: function () {},
    LS_KEY: 'wtmgr_v1', LS_BAK: 'wtmgr_v1_bak', LS_BAK2: 'wtmgr_v1_bak2', LS_LAST_SAVE: 'wtmgr_last_save_at',
    wrNote_: () => {}, toast: () => {}, DB: { residents: [{ id: 1, name: '架空 一郎' }], records: [{ v: 'n' }] }, _wrBootRecovered: !!recovered };
  vm.createContext(ctx);
  vm.runInContext('let _lastSaveOk=true, _lastSaveAt=null, _pqReady=false;\n' + cut(WR, 'function wrIsQuota_(') + '\n' + cut(WR, 'function wrSetMakingRoom_(') + '\n' + cut(WR, 'function _readDbFromKey(') + '\n' + cut(WR, 'function save(') + '\nthis.save=save;', ctx);
  return ctx;
}
const w1 = JSON.stringify({ residents: [{ id: 1, name: '架空 一郎' }], records: [{ v: 'a'.repeat(60) }] });
const w0 = JSON.stringify({ residents: [{ id: 1, name: '架空 一郎' }], records: [{ v: 'b'.repeat(60) }] });
{
  const store = { wtmgr_v1: w1, wtmgr_v1_bak: w0, wtmgr_v1_bak2: 'old2', wtmgr_pq_v1: '[{"id":"q1"}]', wtmgr_mirror_q: '[{"m":1}]' };
  const ctx = wrWorld(store, false);
  const ok = ctx.save();
  t('C1. 保存は本体と一世代目だけを書き、二世代目を捨てる', ok && store.wtmgr_v1 === JSON.stringify(ctx.DB) && store.wtmgr_v1_bak === w1 && !('wtmgr_v1_bak2' in store), Object.keys(store));
  t('C2. 体重の送信待ち（wtmgr_pq_v1・wtmgr_mirror_q）はそのまま', store.wtmgr_pq_v1 === '[{"id":"q1"}]' && store.wtmgr_mirror_q === '[{"m":1}]');
}
{
  const store = { wtmgr_v1: w1, wtmgr_v1_bak: w0 };
  const ctx = wrWorld(store, false); ctx.save(); ctx.save();
  t('C3. 何度保存しても二世代目を作らない', !('wtmgr_v1_bak2' in store), Object.keys(store));
}
{
  const store = { wtmgr_v1: w1, wtmgr_v1_bak: w0, wtmgr_v1_bak2: 'keep-me' };
  const ctx = wrWorld(store, true); ctx.save();
  t('C4. 控えから戻した起動では二世代目を残す', store.wtmgr_v1_bak2 === 'keep-me');
}
/* 実物の load() を動かして、控えから戻した時・全部読めなかった時・例外の時に印が立つこと（文字を数えるだけでなく・2026-12-14 反証レビュー） */
function loadWorld(store) {
  const ctx = { localStorage: mkLS(store), sessionStorage: mkLS({}), console: { error() {}, info() {}, warn() {} }, JSON, Date, Math, Object, Array, String,
    LS_KEY: 'wtmgr_v1', LS_BAK: 'wtmgr_v1_bak', LS_BAK2: 'wtmgr_v1_bak2', TOGGLES: [], DEFAULT_DB: { residents: [], records: [] } };
  vm.createContext(ctx);
  vm.runInContext('var _wrBootRecovered = false;\n' + cut(WR, 'function deepClone(') + '\n' + cut(WR, 'function _readDbFromKey(') + '\n' + cut(WR, 'function load(') +
    '\nthis.load=load; this.flag=function(){return _wrBootRecovered;};', ctx);
  return ctx;
}
const good = JSON.stringify({ residents: [{ id: 'a', name: '架空 一郎' }], records: [] });
{ const c = loadWorld({ wtmgr_v1: good, wtmgr_v1_bak: good }); c.load(); t('C6a. 本体を素直に読めた起動では印は立たない', c.flag() === false); }
{ const c = loadWorld({ wtmgr_v1: '{壊れ', wtmgr_v1_bak: good }); c.load(); t('C6b. 一世代目から戻した起動で印が立つ', c.flag() === true); }
{ const c = loadWorld({ wtmgr_v1: '{壊れ', wtmgr_v1_bak: '{壊れ', wtmgr_v1_bak2: good }); c.load(); t('C6c. 二世代目から戻した起動で印が立つ', c.flag() === true); }
{ const c = loadWorld({ wtmgr_v1: '{壊れ' }); c.load(); t('C6d. 全部読めなかった起動で印が立つ', c.flag() === true); }
{ const c = loadWorld({ wtmgr_v1: good }); vm.runInContext('var normalizeResident = function(){ throw new Error("x"); };', c); c.load(); t('C6e. 読み込みの途中の例外で印が立つ', c.flag() === true); }
{
  /* 戻した起動の最初の保存で、壊れた本体が良い一世代目を上書きしない */
  const store = { wtmgr_v1: '{壊れた本体' + 'x'.repeat(40), wtmgr_v1_bak: good };
  const ctx = wrWorld(store, true); ctx.save();
  t('C8. 控えから戻した起動の保存で、壊れた本体を一世代目へ送らない', store.wtmgr_v1_bak === good && store.wtmgr_v1 === JSON.stringify(ctx.DB), Object.keys(store));
}
/* 起動の直後の捨て方と、控えから戻した印の立て方が画面に入っていること */
t('C5. 起動の直後に、控えから戻していない時だけ二世代目を捨てる', /let DB = load\(\);\n[^\n]*\n?if\(!_wrBootRecovered\)\{ try\{ if\(localStorage\.getItem\(LS_BAK2\) !== null\) localStorage\.removeItem\(LS_BAK2\);/.test(WR));
const loadSrc = cut(WR, 'function load(');
t('C6. 控えから戻した時・全部読めなかった時・例外の時に印を立てる', (loadSrc.match(/_wrBootRecovered = true/g) || []).length === 3);
t('C7. 保存は二世代目へ書かない', !/setItem\(LS_BAK2/.test(cut(WR, 'function save(')));

console.log('\n' + (fail ? '✗' : '✓') + ' storage_reclaim: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
