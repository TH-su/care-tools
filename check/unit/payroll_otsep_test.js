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

  console.log('\n— 5. freee の月の集計を取り込んだ月分（統合 0241・代表者の決定 2026-12-21） —');
  /* 取り込みの月分: 日の記録が無くても、取り込みの vals.sepOverMin が締めの控え → 給与の受け口 → 計算へ通る */
  const PER0 = KC.periodOf ? KC.periodOf(YM) : { from: '2026-12-01', to: '2026-12-31' };
  const IV = (lo, sep, hp) => { const v = { workDays: 20, workMin: 9600 + lo, schedInMin: 9600, legalInOverMin: 0, legalOverMin: lo, holidayMin: 0, nightMin: 0, over60Min: Math.max(0, lo - 3600), absentDays: 0, lateMin: 0, paidDays: 1 }; if (sep != null) v.sepOverMin = sep; if (hp != null) v.hourlyPaidMin = hp; return v; };
  const mkI = (vals, days) => KC.computeMonth({ ym: YM, staff: [Object.assign({}, STAFF[0], { month_import: { id: 'mi-x', ym: YM, period: { from: PER0.from, to: PER0.to }, vals, source: 'freee_csv' } })], schedule: sch, punches: [], days: days || [], config: CFG, now: Date.parse('2027-01-10') });
  const attI = (vals, days) => A.attFromKintai(KC.snapshotOf(mkI(vals, days)).rows[0]);
  const qOf = (prof, att) => { const l = run(prof, att).lines.find((x) => x.code === 'ot_out'); return l ? l.qty : 0; };
  const P330 = PF, P840 = Object.assign({}, PF, { fixed_ot: { allowance_code: 'fot', covered_min: 840, checked: true } });
  const a1 = attI(IV(690, 690)), a2 = attI(IV(60, 60)), a3 = attI(IV(690)), a4 = attI(IV(60));
  t('前提: 取り込みの月分の att に imported と取り込みの sepOverMin が入る（日の記録なし）', a1.imported === true && a1.sepOverMin === 690 && a2.sepOverMin === 60 && a3.sepOverMin === 0, [a1.imported, a1.sepOverMin, a2.sepOverMin, a3.sepOverMin]);
  t('含む分 330・時間外 690・sep 690 → 払う時間外 690', qOf(P330, a1) === 690, qOf(P330, a1));
  t('含む分 840・時間外 60・sep 60 → 払う時間外 60', qOf(P840, a2) === 60, qOf(P840, a2));
  t('sep 0（鍵なし）は今までどおり: 含む分 330・時間外 690 → 360・含む分 840・時間外 60 → 0', qOf(P330, a3) === 360 && qOf(P840, a4) === 0, [qOf(P330, a3), qOf(P840, a4)]);
  const aD = attI(IV(690, 100), days1);
  t('取り込みの月分に日の印 ot_sep があっても sepOverMin は取り込みの値だけ（100）', aD.sepOverMin === 100, aD.sepOverMin);
  monthRes = { ok: true, period: PER0, staff: [Object.assign({}, STAFF[0], { month_import: { id: 'mi-x', ym: YM, period: { from: PER0.from, to: PER0.to }, vals: IV(690, 690), source: 'freee_csv' } })], schedule: sch, punches: [], days: [], leave_uses: [], absences: [], sched_edits: [], month: { locked_at: '2027-01-05T09:00:00+09:00', snapshot: Object.assign({}, KC.snapshotOf(mkI(IV(690, 690))), { config: CFG }) } };
  const vI = await A.verifyKintai(YM, boot);
  t('取り込みの月分（sep つき）の締めた勤怠の確かめは ok（控えと数え直しが同じ）', vI.state === 'ok', vI);
  /* 時間単位の有休（hourlyPaidMin）: 月給は額が変わらない */
  const aH0 = attI(IV(690)), aH1 = attI(IV(690, null, 120));
  const iH0 = run(PN, aH0), iH1 = run(PN, aH1), payOf = (it) => JSON.stringify(it.lines.filter((l) => l.sec !== 'att'));
  t('月給: 取り込みの月分の時間単位の有休（120分）は額を変えない（総支給・差引・支給と控除の行が同じ）', aH1.hourlyPaidMin === 120 && iH0.gross === iH1.gross && iH0.net === iH1.net && payOf(iH0) === payOf(iH1), [aH1.hourlyPaidMin, iH0.gross, iH1.gross]);
  /* 時給・日給は取り込みの月分の時間単位の有休を計算できないので止める（行を作らず警告だけ・黙って払わない） */
  const PH = { pay_type: 'hourly', base: 1200, ins: {}, tax: { col: 'none' } }, PD = { pay_type: 'daily', base: 9000, ins: {}, tax: { col: 'none' } };
  const stop = (it) => it.lines.length === 0 && it.gross === 0 && it.warnings.some((w) => w.code === 'imported_hourly_paid' && w.msg === 'freee から取り込んだ月分の時間単位の有休は、月給の人だけ計算できます');
  t('時給・日給: 取り込みの月分で時間単位の有休がある人は計算を止める（行なし・警告「freee から取り込んだ月分の時間単位の有休は、月給の人だけ計算できます」）', stop(run(PH, aH1)) && stop(run(PD, aH1)));
  t('時給・日給: 取り込みの月分でも時間単位の有休が無い人は今までどおり計算する', !stop(run(PH, aH0)) && run(PH, aH0).gross > 0 && !stop(run(PD, aH0)) && run(PD, aH0).gross > 0);
  const aNI = Object.assign({}, aH1); delete aNI.imported;
  t('時給: 取り込みでない月分の時間単位の有休（打刻から数えた分）は今までどおり計算する', !stop(run(PH, aNI)) && run(PH, aNI).gross > 0);
  t('月給: 取り込みの月分の時間単位の有休でも止めない', !stop(run(PN, aH1)) && run(PN, aH1).gross === iH0.gross);
  console.log(`\n${pass} 件合格 / ${fail} 件不合格`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 例外 ' + (e && e.stack)); process.exit(1); });
