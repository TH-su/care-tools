/* 消耗品管理の「誰がどの操作をできるか」（sup-acl.js）の試験（2026-12-08 本人指示）
   実行: node check/unit/sup_acl_test.js（node --test でも動く）
   作り直し: node check/unit/sup_acl_test.js --write … 今の sup-acl.js の sha256 を check/sup-acl.json に書く
   守りたいこと:
     1. 価格改定（addPrice・repriceMoves）・価格の取消（voidPrice）・締め（setClosedMonths）と品目・設定・明細のメモの書き換えは事務所・管理者だけ。職員は一覧・入出庫・取消だけ
     2. 職員の入出庫の取消は、当日の「個数で数える品目」の入庫・出庫だけ
     3. 画面（supplies.html）の取消のボタンを出す判定（canVoid）が、受け口と同じ sup-acl.js の判定と全部の組み合わせで同じ
     4. sup-acl.js の中身が変わったら落ちて、受け口（care-backend の sup-write）の写しを同じ日に直すよう知らせる
        （受け口は写しで同じ判定をする。こちらだけ直すと、画面と受け口で断る操作が食い違う）
   一覧の値は care-backend の supabase/functions/sup-write/vendor/MANIFEST.json の files と同じ値にする。架空データだけ。 */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..', '..');
const LIST = path.join(ROOT, 'check', 'sup-acl.json');
const MSG = 'care-backend の受け口 sup-write の写しを同じ日に更新する（node tools/sup-acl-sync.mjs --write）。その後この一覧を直す（--write）';
const shaNow = () => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'sup-acl.js'))).digest('hex');

if (process.argv.includes('--write')) {
  fs.writeFileSync(LIST, JSON.stringify({ about: 'care-backend の受け口 sup-write が写す sup-acl.js の sha256（vendor/MANIFEST.json の files と同じ値）', files: { 'sup-acl.js': shaNow() } }, null, 2) + '\n');
  process.stdout.write('書きました: check/sup-acl.json\n');
} else {

const A = require(path.join(ROOT, 'sup-acl.js'));
const ALL = ['list', 'listPrices', 'listMoves', 'saveItem', 'addPrice', 'voidPrice', 'setProfiles', 'addMoves', 'voidMove',
  'repriceMoves', 'setNote', 'setCategories', 'setDefaults', 'setClosedMonths'];
// 消耗品管理の GAS の権限表（ACL）の staff の列（受け口の試験が本物の GAS の表と比べる・ここは同じ値の控え）
const STAFF_OK = { list: true, addMoves: true, voidMove: true, listMoves: true };

test('1 事務所・管理者はすべての操作ができ、職員は一覧・入出庫・取消だけ', () => {
  for (const a of ALL) {
    assert.equal(A.allow('admin', a), true, 'admin ' + a);
    assert.equal(A.allow('staff', a), !!STAFF_OK[a], 'staff ' + a);
  }
  for (const a of ['addPrice', 'repriceMoves', 'voidPrice', 'setClosedMonths']) assert.equal(A.allow('staff', a), false, '価格改定・締め・取消 ' + a);
  assert.deepEqual(A.OFFICE_ONLY.concat(A.ANY).sort(), ALL.slice().sort());
});

test('1b 知らない操作・知らない役割は断る', () => {
  for (const a of ['', 'ping', 'setup', 'constructor', '__proto__', 'toString', null, undefined]) {
    assert.equal(A.allow('admin', a), false);
    assert.equal(A.allow('staff', a), false);
  }
  for (const r of ['', 'office', 'field', 'ADMIN', null, undefined]) assert.equal(A.allow(r, 'list'), false, String(r));
});

test('1c ログインの役割の読み替え（管理者・事務所 → 管理者の役割／現場 → 職員）', () => {
  assert.equal(A.roleOfLogin('admin'), 'admin');
  assert.equal(A.roleOfLogin('office'), 'admin');
  assert.equal(A.roleOfLogin('field'), 'staff');
  for (const r of ['', 'staff', 'ADMIN', 'mirror', null, undefined, 'toString']) assert.equal(A.roleOfLogin(r), null, String(r));
});

const TODAY = '2026-01-15';
const CASES = [];
for (const billType of ['unit', 'profile', '', undefined])
  for (const type of ['in', 'out', 'adj', 'count', ''])
    for (const date of [TODAY, '2026-01-14', '2026-01-16', ' 2026-01-15 ', '', '2026/01/15'])
      CASES.push({ billType, type, date });

test('2 職員の取消は当日の個数で数える品目の入庫・出庫だけ', () => {
  assert.equal(A.staffCanVoidMove({ move: { type: 'out', date: TODAY }, item: { billType: 'unit' }, today: TODAY }), true);
  assert.equal(A.staffCanVoidMove({ move: { type: 'in', date: TODAY }, item: { billType: 'unit' }, today: TODAY }), true);
  assert.equal(A.staffCanVoidMove({ move: { type: 'out', date: '2026-01-14' }, item: { billType: 'unit' }, today: TODAY }), false);
  assert.equal(A.staffCanVoidMove({ move: { type: 'adj', date: TODAY }, item: { billType: 'unit' }, today: TODAY }), false);
  assert.equal(A.staffCanVoidMove({ move: { type: 'out', date: TODAY }, item: { billType: 'profile' }, today: TODAY }), false);
  assert.equal(A.staffCanVoidMove({ move: { type: 'out', date: TODAY }, item: null, today: TODAY }), false);
  assert.equal(A.staffCanVoidMove({ move: { type: 'out', date: '' }, item: { billType: 'unit' }, today: '' }), false);
  assert.equal(A.staffCanVoidMove(undefined), false);
});

/* 画面の canVoid を supplies.html から取り出し、職員として全部の組み合わせで sup-acl.js と比べる */
function screenCanVoid(withAcl) {
  const html = fs.readFileSync(path.join(ROOT, 'supplies.html'), 'utf8');
  const m = html.match(/function canVoid\(m\) \{[\s\S]*?\n\}/);
  assert.ok(m, 'supplies.html に canVoid がありません');
  const ctx = { item: null, admin: false, closed: false };
  const sb = {
    window: withAcl ? { SupAcl: A } : {}, SupAcl: withAcl ? A : undefined,
    isClosed: () => ctx.closed, ymOf: (d) => String(d).slice(0, 7), isAdmin: () => ctx.admin,
    itemById: () => ctx.item, txt: (v) => (v == null ? '' : String(v)), SPL: () => ({ today: () => TODAY })
  };
  vm.createContext(sb);
  vm.runInContext(m[0] + '\nthis.canVoid = canVoid;', sb);
  return { fn: sb.canVoid, ctx };
}

test('3 画面の取消のボタンの判定は、受け口と同じ判定（sup-acl.js）と全部の組み合わせで同じ', () => {
  const S = screenCanVoid(true);
  for (const c of CASES) {
    S.ctx.item = c.billType === undefined ? null : { billType: c.billType };
    const mv = { id: 'mv1', itemId: 'it1', type: c.type, date: c.date, voided: false };
    const want = A.staffCanVoidMove({ move: { type: c.type, date: c.date }, item: S.ctx.item, today: TODAY });
    assert.equal(S.fn(mv), want, JSON.stringify(c));
  }
  // 取り消し済み・締めた月は出さない（受け口・GAS もこの順で先に見る）。管理者はそれ以外いつでも
  S.ctx.item = { billType: 'unit' };
  assert.equal(S.fn({ type: 'out', date: TODAY, voided: true }), false);
  S.ctx.closed = true; assert.equal(S.fn({ type: 'out', date: TODAY }), false); S.ctx.closed = false;
  S.ctx.admin = true; assert.equal(S.fn({ type: 'adj', date: '2025-12-01' }), true);
});

test('3b 判定の部品を読めない時、職員には取消のボタンを出さない（断る側に倒す）', () => {
  const S = screenCanVoid(false);
  S.ctx.item = { billType: 'unit' };
  assert.equal(S.fn({ type: 'out', date: TODAY }), false);
  S.ctx.admin = true; assert.equal(S.fn({ type: 'out', date: TODAY }), true);
});

test('3c 消耗品管理は判定の部品を画面の処理より前に読み込む', () => {
  const html = fs.readFileSync(path.join(ROOT, 'supplies.html'), 'utf8');
  const i = html.indexOf('<script src="sup-acl.js?v=');
  assert.ok(i > 0, 'sup-acl.js を読み込んでいません');
  assert.ok(i < html.indexOf('function canVoid('), '画面の処理より後に読み込んでいます');
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(gi, /^!\/sup-acl\.js$/m, '.gitignore に !/sup-acl.js がありません（公開されません）');
});

test('4 sup-acl.js の中身が一覧の sha256 と同じ（変わったら受け口の写しも直す）', () => {
  const j = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  assert.deepEqual(Object.keys(j.files), ['sup-acl.js']);
  assert.match(j.files['sup-acl.js'], /^[0-9a-f]{64}$/);
  assert.equal(shaNow(), j.files['sup-acl.js'], 'sup-acl.js が変わりました。' + MSG);
});
}
