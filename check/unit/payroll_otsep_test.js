/* 給与の画面の勤怠の受け口と「手当と別に支給する残業」（sepOverMin・統合 0240・代表者の決定 2026-12-21）の試験（2026-12-21 新設）
   実行: node check/unit/payroll_otsep_test.js
   守りたいこと:
     1. 鍵の無い古い控え: attFromKintai は sepOverMin を 0 で読み、missing（「控えに無い数字」の警告）を増やさない
     2. 古い控え（鍵なし）と今の数え直し（印なし＝0）は attSame で一致＝締めた勤怠の確かめ（verifyKintai）が止まらない・金額が変わらない
     3. 古い画面で締めた月分に印の日がある（控えは鍵なし・数え直しは sepOverMin > 0）は食い違いで止める（黙って 0 で払わない）
     4. 新しい控えの sepOverMin がそのまま給与の計算に渡り、固定残業代のある人の残業代が増える
   ★職員は架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PC = require(path.join(ROOT, 'payroll-calc.js'));
const KC = require(path.join(ROOT, 'kintai-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }

const J = fs.readFileSync(path.join(ROOT, 'payroll.js'), 'utf8');
const between = (a, b) => { const i = J.indexOf(a), j = J.indexOf(b, i + 1); return i >= 0 && j > i ? J.slice(i, j) : ''; };
const src = between('  var ATT_KEYS', '  function kintaiBlock(');
t('給与の画面から勤怠の受け口（attFromKintai・attSame・verifyKintai）を切り出せる', src.length > 0 && /function verifyKintai\(/.test(src));
let monthRes = null;
const win = { KintaiCalc: KC };
const A = new Function('window', 'rpc', 'note', 'arr', 'obj', src + '\nreturn { attFromKintai: attFromKintai, attSame: attSame, verifyKintai: verifyKintai };')(
  win, () => Promise.resolve(monthRes), () => {}, (v) => (Array.isArray(v) ? v : []), (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}));

/* 架空の月: 12/15 に 9-18 の予定で 20:00 まで残業を認めた（時間外 120分） */
const YM = '2026-12';
const at = (d, hm) => KC.jstMs(d, +hm.split(':')[0] * 60 + +hm.split(':')[1]);
const STAFF = [{ staff_id: 'x', office: 'facility', emp_code: '9001' }];
const sch = [{ staff_id: 'x', work_date: '2026-12-15', seq: 1, office: 'facility', kind: 'work', start_at: KC.iso(at('2026-12-15', '9:00')), end_at: KC.iso(at('2026-12-15', '18:00')), break_min: 60, paid_min: 0, symbol: '日' }];
const pun = [{ id: 'p1', staff_id: 'x', kind: 'in', at: new Date(at('2026-12-15', '9:00')).toISOString(), source: 'tablet' }, { id: 'p2', staff_id: 'x', kind: 'out', at: new Date(at('2026-12-15', '20:00')).toISOString(), source: 'tablet' }];
const CFG = { variableMonth: false };
const days0 = [{ staff_id: 'x', work_date: '2026-12-15', overtime_ok: true }], days1 = [{ staff_id: 'x', work_date: '2026-12-15', overtime_ok: true, ot_sep: true }];
const mk = (days) => KC.computeMonth({ ym: YM, staff: STAFF, schedule: sch, punches: pun, days, config: CFG, now: Date.parse('2027-01-10') });
const oldRow = (m) => { const s = KC.snapshotOf(m); s.rows.forEach((r) => delete r.sepOverMin); return s; };   /* 0240 より前の画面で締めた控え（鍵なし） */

console.log('\n— 1. 鍵の無い古い控え —');
const snapOld = oldRow(mk(days0)), snapNew = KC.snapshotOf(mk(days0));
const aOld = A.attFromKintai(snapOld.rows[0]), aNew = A.attFromKintai(snapNew.rows[0]);
t('古い控え: sepOverMin は 0・missing に入れない（警告を増やさない）', aOld.sepOverMin === 0 && aOld.missing.indexOf('sepOverMin') < 0 && aOld.missing.length === aNew.missing.length, aOld.missing);
t('古い控えと新しい控え（印なし）の att は同じ', JSON.stringify(aOld) === JSON.stringify(aNew));
t('数え直しの att（印なし）と古い控えは attSame で一致', A.attSame(aNew, aOld) && A.attSame(aOld, aNew));

console.log('\n— 2・3. 締めた勤怠の確かめ（verifyKintai） —');
const boot = { kintai: { locked: true }, profiles: [{ staff_id: 'x', name: '架空 一', data: {} }] };
const ret = (days, snap) => { monthRes = { ok: true, period: { from: '2026-12-01', to: '2026-12-31' }, staff: STAFF, schedule: sch, punches: pun, days, leave_uses: [], absences: [], sched_edits: [], month: { locked_at: '2027-01-05T09:00:00+09:00', snapshot: Object.assign({}, snap, { config: CFG }) } }; return A.verifyKintai(YM, boot); };
(async () => {
  const v1 = await ret(days0, snapOld);
  t('古い控え（鍵なし）・印の無い月: 確かめは ok（止めない）', v1.state === 'ok', v1);
  const v2 = await ret(days1, snapOld);
  t('古い画面で締めた月分に印の日がある: 食い違いで止める（黙って 0 で払わない）', v2.state === 'ng' && v2.names[0] === '架空 一', v2);
  const v3 = await ret(days1, KC.snapshotOf(mk(days1)));
  t('新しい画面で印ごと締めた月分: ok', v3.state === 'ok', v3);

  console.log('\n— 4. 給与の計算へ —');
  const FOT = { code: 'fot', name: '裁量手当', sec: 'pay', calc: 'fixed', order: 3, attrs: { overtime_base: false } };
  const PF = { pay_type: 'monthly', base: 172000, allowances: [{ code: 'fot', amount: 30000 }], fixed_ot: { allowance_code: 'fot', covered_min: 330, checked: true }, ins: {}, tax: { col: 'none' } };
  const run = (prof, att) => PC.computeItem({ ym: YM, period: { from: '2026-12-01', to: '2026-12-31' }, payDate: '2027-01-25', settings: {}, profile: prof, allowanceDefs: [FOT], att: Object.assign({ reviewCount: 0 }, att), adjustments: [] });
  const iOld = run(PF, aOld), iNew = run(PF, aNew);
  t('古い控えと新しい控え（印なし）で、固定残業代のある人の明細は1円も変わらない', JSON.stringify(iOld) === JSON.stringify(iNew) && !iOld.lines.some((l) => l.code === 'ot_out'));
  const aSep = A.attFromKintai(KC.snapshotOf(mk(days1)).rows[0]);
  const iSep = run(PF, aSep), ln = iSep.lines.find((l) => l.code === 'ot_out');
  t('印の日の 120分は含む分（330分）から引かずに払う（残業代 120分・1000×1.25×120÷60＝2500）', aSep.sepOverMin === 120 && ln && ln.qty === 120 && ln.amount === 2500, [aSep.sepOverMin, ln]);
  const PN = { pay_type: 'monthly', base: 172000, ins: {}, tax: { col: 'none' } };
  t('固定残業代の無い人は印があっても明細が同じ', JSON.stringify(run(PN, aSep)) === JSON.stringify(run(PN, aNew)));
  console.log(`\n${pass} 件合格 / ${fail} 件不合格`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 例外 ' + (e && e.stack)); process.exit(1); });
