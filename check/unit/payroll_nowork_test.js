/* 給与の計算: 勤務も有休も無い月は、特別な指示が無い限り払わない（本人指示 2026-12-26）の試験
   実行: node check/unit/payroll_nowork_test.js
   架空の職員と架空の金額だけ */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'payroll-calc.js'));
const KC = require(path.join(ROOT, 'kintai-calc.js'));
let pass = 0, fail = 0;
function t(n, ok, got) { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (got !== undefined ? '  → ' + JSON.stringify(got) : '')); } }
const eq = (n, a, b) => t(n + '（' + b + '）', a === b, a);
const PERIOD = { from: '2026-12-16', to: '2027-01-15' };
const DEFS = [
  { code: 'q', name: '資格手当', sec: 'pay', calc: 'fixed', order: 1, attrs: { overtime_base: true, attendance_base: true } },
  { code: 'n', name: '回数の手当', sec: 'pay', calc: 'count', order: 2 },
  { code: 'kt_oncall', name: 'オンコール手当', sec: 'pay', calc: 'count', order: 3 }];
/* 勤怠の画面が渡す形（全部の鍵が 0 で入っている） */
const ZERO = { workDays: 0, paidDays: 0, paidMin: 0, workMin: 0, schedInMin: 0, legalInOverMin: 0, legalOverMin: 0, over60Min: 0, nightMin: 0, holidayMin: 0, absentDays: 0, lateMin: 0,
  earlyLeaveMin: 0, nightShiftCount: 0, schedDays: 0, reviewCount: 0, hourlyPaidMin: 0, specialPaidMin: 0, specialPaidDays: 0, specialUnpaidDays: 0, compDays: 0, counts: {} };
const Z = (o) => Object.assign({}, ZERO, o || {});
const P = (o) => Object.assign({ pay_type: 'monthly', base: 200000, day_hours: 8, allowances: [{ code: 'q', amount: 10000 }, { code: 'n', count_source: 'manual', count: 2, amount: 1000 }],
  commute: { monthly: 5000, means: 'transit' }, ins: { health: { on: true, std: 200000 }, pension: { on: true, std: 200000 }, emp: { on: true } }, birth_date: '1990-04-10', tax: { col: 'kou', dependents: 0 } }, o || {});
const run = (p, att, more, set) => C.computeItem(Object.assign({ ym: '2027-01', period: PERIOD, payDate: '2027-01-27', settings: Object.assign({ absence_deduct: true }, set || {}), profile: p, allowanceDefs: DEFS, att, adjustments: [] }, more || {}));
const W = (it, c) => it.warnings.some((w) => w.code === c);
const L = (it, c) => { const l = it.lines.find((x) => x.sec === 'pay' && x.code === c); return l ? l.amount : undefined; };
const FULL = 200000 + 10000 + 2000 + 5000;

console.log('1. 勤務も有休も無い月');
{
  const it = run(P(), Z());
  eq('総支給は 0', it.gross, 0);
  t('基本給・定額の手当・手入力の回数の手当は 0円の行・通勤手当の行は無い', L(it, 'basic') === 0 && L(it, 'fq') === 0 && L(it, 'fn') === 0 && L(it, 'commute') === undefined, it.lines);
  t('知らせ no_work_no_pay が出る', W(it, 'no_work_no_pay'));
  eq('雇用保険は 0（社会保険の分は今までどおり数える）', it.buckets.si_by_kind.emp, 0);
  t('社会保険だけが残る時は差引マイナスの知らせも出る', it.buckets.si_by_kind.health > 0 && it.net === -it.deduct && W(it, 'net_negative'));
  eq('勤怠の集計が無い人も 0', run(P(), null).gross, 0);
  const ab = run(P(), Z({ absentDays: 20, schedDays: 20 }));
  t('全部の日が欠勤の月も 0（欠勤控除のマイナスの行を作らない）', ab.gross === 0 && L(ab, 'absence') === undefined, ab.lines);
  eq('無給の特別休暇だけの月も 0', run(P(), Z({ specialUnpaidDays: 20 })).gross, 0);
  eq('時給の人の定額の手当・通勤手当も 0', run(P({ pay_type: 'hourly', base: 1100 }), Z()).gross, 0);
  eq('日給の人も 0', run(P({ pay_type: 'daily', base: 9000 }), Z()).gross, 0);
  t('払う物の無い時給の人には知らせを出さない', !W(run({ pay_type: 'hourly', base: 1100, ins: {}, tax: { col: 'none' } }, Z()), 'no_work_no_pay'));
}
console.log('2. 払う月（今までと同じ額）');
{
  const full = run(P(), Z({ workMin: 9600, workDays: 20, schedInMin: 9600 }));
  t('働いた月は満額・知らせなし', full.gross === FULL && !W(full, 'no_work_no_pay'), full.gross);
  [['有休 1日', { paidDays: 1, paidMin: 480 }], ['取り込みの有休（日数だけ）', { paidDays: 0.5, imported: true }], ['時間単位の有休だけ', { hourlyPaidMin: 60, paidMin: 60 }], ['有給の特別休暇', { specialPaidDays: 1, specialPaidMin: 480 }],
    ['打刻 1日', { workMin: 480, workDays: 1 }], ['法定休日の勤務だけ', { holidayMin: 60, workMin: 60 }]].forEach(([n, a]) => {
    const it = run(P(), Z(a)); t(n + 'があれば基本給と手当を払う', L(it, 'basic') === 200000 && L(it, 'fq') === 10000 && L(it, 'commute') === 5000 && !W(it, 'no_work_no_pay'), it.lines.map((l) => [l.code, l.amount]));
  });
}
console.log('3. 特別な指示');
{
  const na = run(P({ no_attendance: true }), null);
  t('「勤怠を使わない」の人は満額', na.gross === FULL && !W(na, 'no_work_no_pay'), na.gross);
  eq('役員報酬は勤怠が 0 でも払う', L(run(P({ pay_type: 'board', board_pay: 300000 }), Z()), 'board'), 300000);
  const aj = run(P(), Z(), { adjustments: [{ kind: 'pay', name: '特別の支給', amount: 50000, reason: '架空' }] });
  eq('その月だけの調整は払う（調整の分だけ）', aj.gross, 50000);
  const oc = run(P(), Z({ allow: { items: { oncall: { qty: 2, unit: 2000, amt: 4000 } }, oncall: 2 } }));
  eq('勤怠で入れたオンコール手当は払う', oc.gross, 4000);
}
console.log('4. 期間の途中の改定・入退職の月');
{
  const seg = (a, b) => [{ from: '2026-12-16', to: '2026-12-31', profile: P(), att: Z(Object.assign({ schedDays: 10 }, a)) }, { from: '2027-01-01', to: '2027-01-15', profile: P({ base: 220000 }), att: Z(Object.assign({ schedDays: 10 }, b)) }];
  const s0 = run(P(), Z({ schedDays: 20 }), { segments: seg({}, {}) }, { mid_change: true });
  t('改定の月も、期間の全体に勤務が無ければ 0', s0.gross === 0 && W(s0, 'no_work_no_pay'), s0.lines);
  const s1 = run(P(), Z({ schedDays: 20, workMin: 4800, workDays: 10 }), { segments: seg({ workMin: 4800, workDays: 10 }, {}) }, { mid_change: true });
  t('前の区切りだけ働いた月は、区切りごとに 0 にせず今までどおり（基本給 210000）', L(s1, 'basic') === 210000 && !W(s1, 'no_work_no_pay'), s1.lines);
  const e1 = run(P({ entry_date: '2027-01-05' }), Z(), {}, { prorate_mode: 'hourly8' }), e2 = run(P({ entry_date: '2027-01-05' }), Z());
  t('入職の月も勤務が無ければ 0（どちらの日割りでも）', e1.gross === 0 && e2.gross === 0, [e1.gross, e2.gross]);
}
console.log('5. 勤怠の計算から通した時');
{
  const row = (o) => KC.snapshotOf(KC.computeMonth(Object.assign({ ym: '2027-01', period: PERIOD, staff: [{ staff_id: 'x', office: 'facility' }], schedule: [], punches: [], days: [], config: {}, now: Date.parse('2027-01-20') }, o))).rows[0];
  const r0 = row({});
  eq('予定も打刻も無い人は 0', run(P(), r0 ? Object.assign({}, r0, { reviewCount: 0 }) : null).gross, 0);
  const r1 = row({ leave_uses: [{ id: 'u', staff_id: 'x', use_date: '2026-12-18', days: 1 }] });
  t('有休を1日入れると月給が出る', L(run(P(), Object.assign({}, r1, { reviewCount: 0 })), 'basic') === 200000, r1);
}
console.log('6. 反証レビュー（2026-12-26）の場面');
{
  const D2 = DEFS.concat([{ code: 'nt', name: '夜勤手当', sec: 'pay', calc: 'night_shift', order: 4 }, { code: 'sy', name: '記号の手当', sec: 'pay', calc: 'count', order: 5 }]);
  const pf = P({ allowances: [{ code: 'nt', amount: 5000 }, { code: 'sy', count_source: '早', amount: 700 }] });
  const im = run(pf, Z({ imported: true, nightShiftCount: 1, counts: { '早': 1 } }), { allowanceDefs: D2 });
  eq('予定から数えた夜勤・記号の回数だけがある月も 0', im.gross, 0);
  eq('働いた月は回数の手当を今までどおり払う', run(pf, Z({ workMin: 480, workDays: 1, nightShiftCount: 1, counts: { '早': 1 } }), { allowanceDefs: D2 }).gross, 200000 + 5000 + 5000 + 700);
  const msg = (it) => it.warnings.filter((w) => w.code === 'no_work_no_pay').map((w) => w.msg).join('');
  t('取り込みの人には取り込みの有休の日数を直すよう知らせる', /取り込みの有休の日数を直す/.test(msg(im)) && /有休の日を勤怠に入れる/.test(msg(run(P(), Z()))));
  t('勤怠の集計が無い時は「締めてから計算し直す」と知らせる', /締めてから計算し直してください/.test(msg(run(P(), null))));
  const sg = [{ from: '2026-12-16', to: '2026-12-31', profile: P(), att: Z({ schedDays: 10 }) }, { from: '2027-01-01', to: '2027-01-15', profile: P({ no_attendance: true }), att: Z({ schedDays: 10 }) }];
  eq('途中の改定から「勤怠を使わない」にした人は、その区切りの分の月給を払う', L(run(P(), Z({ schedDays: 20 }), { segments: sg }, { mid_change: true }), 'basic'), 100000);
  t('退職した後の月の知らせに「満額で数えています」と書かない', run(P({ retire_date: '2026-11-30' }), Z()).warnings.every((w) => w.msg.indexOf('満額') < 0));
  const G = require(path.join(ROOT, 'payroll-getsuhen.js'));
  t('随時改定の支払基礎日数: 勤務も有休も無い月は 0・働いた月は暦の日数', G.baseDays(P(), Z(), PERIOD) === 0 && G.baseDays(P(), Z({ workMin: 480, workDays: 1 }), PERIOD) === 31 && G.baseDays(P({ no_attendance: true }), Z(), PERIOD) === 31);
  const ST = require(path.join(ROOT, 'payroll-santei.js'));
  const days = (it) => { const r = ST.fromItems({ payMonths: ['2027-01'], boots: [{ ym: '2027-01', period: PERIOD, run: { status: 'confirmed', pay_date: '2027-01-27', period: PERIOD }, profiles: [{ staff_id: 'x', data: P() }], allowances: DEFS, items: [{ staff_id: 'x', name: '架空 一', item: it }] }] }); return JSON.stringify(r).match(/"days":(null|[\d.]+)/); };
  const d0 = days(run(P(), Z())), dA = days(run(P(), Z({ absentDays: 20, schedDays: 20 }))), d1 = days(run(P(), Z({ workMin: 480, workDays: 1 })));
  t('定時決定の支払基礎日数: 勤務も有休も無い月・全部欠勤の月は 0・働いた月は暦の日数', !!d0 && d0[1] === '0' && !!dA && dA[1] === '0' && !!d1 && d1[1] === '31', [d0 && d0[1], dA && dA[1], d1 && d1[1]]);
  /* 給与の画面の受け口（attFromKintai）を通した形でも同じ */
  const src = require('fs').readFileSync(path.join(ROOT, 'payroll.js'), 'utf8'), a = src.indexOf('  var ATT_KEYS'), b = src.indexOf('  function verifyKintai(');
  const from = new Function('window', 'function obj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }\n' + src.slice(a, b) + '\nreturn attFromKintai;')({});
  const snap = (o) => KC.snapshotOf(KC.computeMonth(Object.assign({ ym: '2027-01', period: PERIOD, staff: [{ staff_id: 'x', office: 'facility' }], schedule: [], punches: [], days: [], config: {}, now: Date.parse('2027-01-20') }, o))).rows[0];
  t('画面の受け口を通しても、何も無い人は 0・有休1日の人は月給が出る', run(P(), from(snap({}), true)).gross === 0 && L(run(P(), from(snap({ leave_uses: [{ id: 'u', staff_id: 'x', use_date: '2026-12-18', days: 1 }] }), true)), 'basic') === 200000);
}
console.log('\n' + (fail ? '✗' : '✓') + ' payroll_nowork ' + pass + ' 件成功／' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
