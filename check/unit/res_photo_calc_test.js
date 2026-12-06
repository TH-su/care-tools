/* 入居者の顔写真の純関数（res-photo-calc.js）と、写真の部品・画面の守り（2026-12-02 本人指示）
   実行: node check/unit/res_photo_calc_test.js
   守ること:
     1. 番号は ^[A-Za-z0-9_.:-]{1,80}$ だけ（idOk・cleanIds）
     2. 写真は JPEG の data URL で 400,000 字以内だけ（photoOk）
     3. 縮める寸法は長い辺 600px 以内・比は保つ・拡大しない（fitSize）
     4. 一度に読むのは 20 人まで（chunk）
     5. 答えは頼んだ番号で形の正しい行だけ（getRows）・失敗の種類の分け方（rpcKind）
     6. 年齢は今日を引数で受けて満年齢（ageOn）・選び（pickIds・normMode）
     7. 写真の部品・画面は写真を端末に書かない（localStorage・sessionStorage・IndexedDB に写真を書く行が無い）・console に出さない
     8. 写真の部品は現場の端末とログインの控えの無い端末では関数を呼ばない
   ★番号・氏名は全て架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'res-photo-calc.js'));
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
const J = C.PHOTO_HEAD;

/* 1 */
t('1. 番号の形', C.idOk('R01') && C.idOk('a.b:c_d-1') && !C.idOk('') && !C.idOk('R 01') && !C.idOk('あ') && !C.idOk('x'.repeat(81)) && C.idOk('x'.repeat(80)) && !C.idOk(12));
t('1b. cleanIds は形の違う番号と重なりを除き、数も文字にする', JSON.stringify(C.cleanIds(['R01', 'R01', 'bad id', 3, null, 'R02'])) === JSON.stringify(['R01', '3', 'R02']));
/* 2 */
t('2. JPEG の data URL だけ通す', C.photoOk(J + 'AAAA') && !C.photoOk('data:image/png;base64,AAAA') && !C.photoOk(J) && !C.photoOk(J + 'AA<>') && !C.photoOk(null));
t('2b. 400,000 字ちょうどは通り、1字でも超えると通さない', C.photoOk(J + 'A'.repeat(400000 - J.length)) && !C.photoOk(J + 'A'.repeat(400001 - J.length)));
t('2c. javascript: や引用符を含む値は通さない', !C.photoOk('javascript:alert(1)') && !C.photoOk(J + 'AAAA" onerror="x'));
/* 3 */
const f1 = C.fitSize(1200, 900), f2 = C.fitSize(900, 1600), f3 = C.fitSize(300, 400), f4 = C.fitSize(4000, 3);
t('3. 長い辺 600・比は保つ', f1.w === 600 && f1.h === 450 && f2.h === 600 && f2.w === 338, { f1, f2 });
t('3b. 小さい絵は拡大しない・細い絵も1px以上', f3.w === 300 && f3.h === 400 && f4.w === 600 && f4.h === 1, { f3, f4 });
t('3c. 読めない寸法は null', C.fitSize(0, 10) === null && C.fitSize(NaN, 10) === null && C.fitSize(10, -1) === null);
/* 4 */
const ids = Array.from({ length: 650 }, (_, i) => 'R' + i);
const ch = C.chunk(ids, C.BATCH);
t('4. 20人ずつに分ける（1回の応答の大きさを抑える）', C.BATCH === 20 && ch.length === 33 && ch[0].length === 20 && ch[32].length === 10);
/* 5 */
const rows = C.getRows({ ok: true, rows: [
  { id: 'R01', photo: J + 'AAAA', rev: 3, at: '2026-01-01T00:00:00Z' },
  { id: 'R01', photo: J + 'BBBB', rev: 4 },              // 同じ番号の2行目は捨てる
  { id: 'R09', photo: J + 'CCCC', rev: 1 },              // 頼んでいない番号は捨てる
  { id: 'R02', photo: 'data:image/png;base64,AAAA' },     // 形の違う写真は捨てる
  null, 'x',
] }, ['R01', 'R02']);
t('5. 頼んだ番号で形の正しい行だけ', Object.keys(rows).join() === 'R01' && rows.R01.photo === J + 'AAAA' && rows.R01.rev === 3, rows);
t('5b. 関数が無い（PGRST202・404・文）は nofunc', C.rpcKind({ error: { code: 'PGRST202' } }).kind === 'nofunc' && C.rpcKind({ error: { code: '', message: 'Could not find the function public.res_photo_get' } }).kind === 'nofunc' && C.rpcKind({ status: 404, error: { code: 'X' } }).kind === 'nofunc');
t('5c. 権限なし（42501・PGRST301）は denied・番号の無い失敗は line', C.rpcKind({ error: { code: '42501' } }).kind === 'denied' && C.rpcKind({ error: { code: 'PGRST301' } }).kind === 'denied' && C.rpcKind({ error: { message: 'Failed to fetch' } }).kind === 'line');
t('5d. 衝突は rev つき・badid は bad・形の違う答えは fail', C.rpcKind({ data: { ok: false, conflict: true, rev: 7 } }).rev === 7 && C.rpcKind({ data: { ok: false, error: 'badid' } }).kind === 'bad' && C.rpcKind({ data: [] }).kind === 'fail' && C.rpcKind({ data: { ok: true, rows: [] } }).kind === 'ok');
t('5e. 保存の答え', C.saveResult({ ok: true, rev: 2, at: 'x', unchanged: true }).unchanged === true && C.saveResult({ ok: true, deleted: true, rev: 1 }).deleted === true && C.saveResult({ ok: false }) === null);
/* 6 */
t('6. 満年齢（誕生日の前日・当日・閏日）', C.ageOn('1930-11-08', '2026-11-07') === 95 && C.ageOn('1930-11-07', '2026-11-07') === 96 && C.ageOn('1932-02-29', '2026-02-28') === 93 && C.ageOn('1932-02-29', '2026-03-01') === 94);
t('6b. 読めない・未来・ありえない日付は null', C.ageOn('', '2026-11-07') === null && C.ageOn('2030-01-01', '2026-11-07') === null && C.ageOn('1930-02-30', '2026-11-07') === null && C.ageOn('1800-01-01', '2026-11-07') === null);
t('6c. 選び: all は全員（並びのまま）・pick は選んだ方だけ・知らない値は all', JSON.stringify(C.pickIds('all', ['B', 'A'], {})) === '["B","A"]' &&
  JSON.stringify(C.pickIds('pick', ['B', 'A', 'C'], { A: true, C: true, Z: true })) === '["A","C"]' && C.normMode('toString') === 'all' && C.normMode('pick') === 'pick' &&
  C.pickIds('pick', ['toString'], {}).length === 0);
t('6d. 行に割る', JSON.stringify(C.lines('a\r\n\n b \n')) === '["a","b"]');

/* 7. 写真を端末に書かない・console に出さない */
const PART = fs.readFileSync(path.join(ROOT, 'su-res-photo.js'), 'utf8');
const SCR = fs.readFileSync(path.join(ROOT, 'resident-photo.js'), 'utf8');
const CALC = fs.readFileSync(path.join(ROOT, 'res-photo-calc.js'), 'utf8');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
t('7. 写真の部品・純関数は端末に書かない（setItem・sessionStorage・indexedDB が無い）', !/setItem|sessionStorage|indexedDB/.test(code(PART)) && !/localStorage|sessionStorage|indexedDB/.test(code(CALC)));
const sets = code(SCR).match(/setItem\([^)]*\)/g) || [];
t('7b. 画面が端末に書くのは表示の選び（rmaster_pho_mode）だけ', sets.length === 1 && /MODE_KEY/.test(sets[0]) && /MODE_KEY = 'rmaster_pho_mode'/.test(SCR) && !/sessionStorage|indexedDB/.test(code(SCR)), sets);
t('7c. console に出さない', !/console\./.test(code(PART) + code(SCR) + code(CALC)));
t('7d. 写真の src は形を確かめてから入れる（文字の連結で img を作らない）', !/<img/.test(code(SCR)) && /photoOk\(url\)/.test(SCR));

/* 8. 部品を偽の窓で動かす: 現場の端末・ログインの控えなしでは rpc を呼ばない */
function runPart(ls, rpcLog) {
  const store = Object.assign({}, ls);
  const localStorage = { getItem: (k) => (k in store ? store[k] : null), key: (i) => Object.keys(store)[i] || null, get length() { return Object.keys(store).length; } };
  const SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: 'office' }), client: () => ({ rpc: (n, a) => { rpcLog.push(n); return Promise.resolve({ data: { ok: true, rows: [] }, error: null }); } }) };
  const win = { localStorage, SUAuth, ResPhotoCalc: C };
  win.window = win;
  vm.runInNewContext(PART, win);
  return win.SUResPhoto;
}
(async () => {
  const L1 = []; const P1 = runPart({ su_device_role: 'field', 'sb-abc-auth-token': '{}' }, L1);
  const a = await P1.get(['R01']); const u1 = await P1.usable(); const pu = await P1.put('R01', J + 'AAAA', null); const de = await P1.del('R01', 1);
  t('8. 現場の端末では関数を呼ばない（読む・貼る・外すとも）', L1.length === 0 && a.kind === 'field' && u1.ok === false && u1.why === 'field' && pu.kind === 'field' && de.kind === 'field', { L1, a, u1 });
  const L2 = []; const P2 = runPart({ su_device_role: 'office' }, L2);
  const b = await P2.get(['R01']); const u2 = await P2.usable();
  t('8b. ログインの控えの無い端末では関数を呼ばない', L2.length === 0 && b.kind === 'nologin' && u2.why === 'nologin', { L2, b, u2 });
  const L3 = []; const P3 = runPart({ su_device_role: 'office', 'sb-abc-auth-token': '{}' }, L3);
  const c = await P3.get(['R01', 'bad id']); const u3 = await P3.usable(); const bad = await P3.put('R01', 'data:image/png;base64,AAAA', null);
  t('8c. 事務所のログインでは読む（形の違う番号は送らない）・形の違う写真は送らない', L3.length === 1 && L3[0] === 'res_photo_get' && c.kind === 'ok' && u3.ok === true && bad.kind === 'bad', { L3, c, u3 });
  const big = Array.from({ length: 21 }, (_, i) => 'R' + i);
  const L4 = []; const P4 = runPart({ su_device_role: 'office', 'sb-abc-auth-token': '{}' }, L4);
  await P4.get(big);
  t('8d. 21人は20人と1人の2回に分けて読む', L4.length === 2);
  /* 9. 同意の記録と、消す期限（統合 0169・2026-12-06 代表者「推奨どおり」） */
  t('9a. 期限は退去日から 90 日（仮置き）', C.RETAIN_DAYS === 90 && C.addDays('2026-07-01', 90) === '2026-09-29' && C.addDays('2026-12-31', 1) === '2027-01-01');
  {
    const idx = [{ id: 'A', rev: 1, agreed: true }, { id: 'B', rev: 2, agreed: true }, { id: 'C', rev: 3, agreed: null }, { id: 'D', rev: 4, agreed: true },
      { id: 'E', rev: 5, agreed: false }, { id: 'G', rev: 6, agreed: true }, { id: 'bad id', rev: 1 }, { id: 'A', rev: 9 }, { id: 'H', rev: null }, { id: 'I', rev: 1, agreed: true }];
    const ros = [{ id: 'A', active: false, dischargeDate: '2026-07-01' }, { id: 'B', active: false, dischargeDate: '2026-09-08' }, { id: 'C', active: true },
      { id: 'D', active: true }, { id: 'E', active: true }, { id: 'I', active: false, dischargeDate: '2026-09-07' }];
    const r = C.retainList(idx, ros, '2026-12-06');
    const m = Object.fromEntries(r.map((x) => [x.id, x]));
    t('9b. 退去日から 90 日を過ぎた方は expired で選ぶ（期限の日の当日・前日は残す）', m.A && m.A.reason === 'expired' && m.A.pick && m.A.due === '2026-09-29'
      && !m.I && !m.B, r);
    t('9c. 名簿に居ない方は gone で選ぶ', m.G && m.G.reason === 'gone' && m.G.pick);
    t('9d. 在籍で同意ありの方は出ない・同意の記録の無い／同意なしの方は noconsent で選ばない', !m.D && m.C && m.C.reason === 'noconsent' && !m.C.pick && m.E && m.E.reason === 'noconsent' && !m.E.pick);
    t('9e. 形の違う番号・版の無い行・同じ番号の2行目は捨てる', !m['bad id'] && !m.H && m.A.rev === 1 && r.length === 4, r.map((x) => x.id));
    const nd = C.retainList([{ id: 'N', rev: 1, agreed: true }], [{ id: 'N', active: false, dischargeDate: '未定' }], '2026-12-06');
    t('9f. 退去の印があるのに退去日が読めない方は nodate で選ばない', nd.length === 1 && nd[0].reason === 'nodate' && !nd[0].pick, nd);
    t('9g. 今日が読めない時・名簿が空の時の扱い（今日が読めなければ何も返さない）', C.retainList(idx, ros, '').length === 0 && C.retainList(idx, [], '2026-12-06').every((x) => x.reason === 'gone' || !x.pick));
    const b14 = C.retainList([{ id: 'B', rev: 2, agreed: true }], [{ id: 'B', active: false, dischargeDate: '2026-09-07' }], '2026-12-06');
    t('9h. 日数を渡せば別の期限で数える（期限の当日は残し、翌日から消す側）', b14.length === 0 && C.retainList([{ id: 'B', rev: 2, agreed: true }], [{ id: 'B', active: false, dischargeDate: '2026-09-07' }], '2026-12-07').length === 1 && C.retainList([{ id: 'B', rev: 2, agreed: true }], [{ id: 'B', active: false, dischargeDate: '2026-09-07' }], '2026-12-06', 89).length === 1);
  }
  t('9i. 送る同意の値: 決まった値・日付は 2000 年から今日の翌日まで',
    JSON.stringify(C.consentArgs({ agreed: true, on: '2026-12-07', by: 'family', doc: 'form' }, '2026-12-06')) === '{"agreed":true,"on":"2026-12-07","by":"family","doc":"form"}'
    && C.consentArgs({ agreed: true, on: '2026-12-08', by: 'family', doc: 'form' }, '2026-12-06') === null
    && C.consentArgs({ agreed: true, on: '1999-12-31', by: 'family', doc: 'form' }, '2026-12-06') === null
    && C.consentArgs({ agreed: 'yes', on: '2026-12-01', by: 'family', doc: 'form' }, '2026-12-06') === null
    && C.consentArgs({ agreed: false, on: '2026-12-01', by: 'friend', doc: 'form' }, '2026-12-06') === null
    && C.consentArgs({ agreed: false, on: '2026-12-01', by: 'self', doc: 'memo' }, '2026-12-06') === null
    && C.consentArgs({ agreed: false, on: '2026-02-30', by: 'self', doc: 'form' }, '2026-12-06') === null
    && C.consentArgs({ agreed: false, on: '2026-12-01', by: 'toString', doc: 'form' }, '2026-12-06') === null);
  const cr = C.consentRows({ rows: [{ id: 'A', agreed: true, on: '2026-01-02', by: 'self', doc: 'form', rev: 2 }, { id: 'B', agreed: 'x', on: '2026-01-02', by: 'self', doc: 'form' },
    { id: 'Z', agreed: true, on: '2026-01-02', by: 'self', doc: 'form', rev: 1 }, { id: 'A', agreed: false, on: '2026-01-03', by: 'self', doc: 'form', rev: 3 }] }, ['A', 'B']);
  t('9j. 読んだ同意: 頼んだ番号で形の正しい行だけ・同じ番号は先の行', cr.A && cr.A.rev === 2 && cr.A.agreed === true && !cr.B && !cr.Z, cr);
  t('9k. 同意の文', C.consentText(null) === '同意の記録なし' && C.consentText({ agreed: true, on: '2026-02-02', by: 'guardian', doc: 'contract' }) === '同意あり（2026/2/2・後見人・入居契約書）'
    && C.consentText({ agreed: false, on: '2026-02-05', by: 'family', doc: 'form' }) === '同意なし（2026/2/5・ご家族・同意書）');
  console.log(`\n合格 ${pass} ／ 不合格 ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 例外: ' + (e && e.stack || e)); process.exit(1); });
