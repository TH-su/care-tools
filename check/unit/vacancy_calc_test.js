/* 空室と案件の純関数（vacancy-calc.js）の試験（2026-12-25 新設・本人指示「ゴール：」2026-12-25）
   実行: node check/unit/vacancy_calc_test.js
   守ること: 収入は収支の見通しの計算（revenue-calc.js）と同じ額／空室は間取りの居室で数え、入院中は空室にしない／
            金額を出せない案件は推測しない・確度を掛けない／止まっている案件は入居調整の集計と同じ数／
            出来事は確定前の分だけを重ね、二重に数えない
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const path = require('path');
const at = (f) => require(path.join(__dirname, '..', '..', f));
const R = at('revenue-calc.js'), A = at('admission-kpi-calc.js'), E = at('res-event-calc.js'), V = at('vacancy-calc.js');

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

const LIMITS = { '要支援1': 5032, '要支援2': 10531, '要介護1': 16765, '要介護2': 19705, '要介護3': 27048, '要介護4': 30938, '要介護5': 36217 };
const FEES = { '要介護1': 100000, '要介護2': 99000, '要介護3': 98000, '要介護4': 97000, '要介護5': 96000 };
const PRICE = { limits: LIMITS, fees: FEES, feePerUnit: 10, deductUnits: 2000, cutoffDay: 5 };
const T = '2026-11-10', M3 = (27048 - 2000) * 10 + 98000, M1 = (16765 - 2000) * 10 + 100000, C3 = (27048 - 2000) * 10;
const ROOMS = V.roomsOf({ f1: { cells: [{ room: '101' }, { room: '102' }, { t: '食堂' }, { room: '１０３号室' }] }, f2: { cells: [{ room: '201' }, { room: '101' }] } });
const p = (key, room, level, o) => Object.assign({ key, name: '架空 ' + key, room, level, admit: '2025-01-15', leave: '', active: true, hospitalized: false, absences: [] }, o || {});
const run = (o) => V.build(Object.assign({ today: T, rooms: ROOMS, residents: [], cases: [], events: null, price: PRICE }, o), { R, A, E });
const targets = (k) => E.targetsOf(k);
const evs = (rows) => E.normList({ ok: true, ver: 1, today: T, rows: rows.map((r, i) => Object.assign({ id: i + 1, targets: targets(r.kind), marks: {}, back: null, sup: false }, r)) });
const near = (a, b) => Math.abs(a - b) < 1e-6;

say('— 空いている部屋 —');
t('間取りから居室だけを、重ねずに数える（全角・号室もそろえる）', JSON.stringify(ROOMS) === '["101","102","103","201"]', ROOMS);
t('間取りが無ければ null（0室と言わない）', V.roomsOf(null) === null && V.roomsOf({ f1: { cells: [] } }) === null && run({ rooms: null }).rooms === null);
{
  const o = run({ residents: [p('a', '101', '要介護3'), p('b', '102', '要介護1', { hospitalized: true, absences: [{ from: '2026-11-06', to: '' }] }),
    p('c', '103', '要介護1', { active: false, leave: '2026-10-31' }), p('d', '103', '要介護2', { active: false, leave: '2026-05-01' }), p('e', '２０１', '要介護2', { active: false })] });
  t('入院中の方の部屋は空室にしない・退去した部屋だけが空く', JSON.stringify(o.rooms.empty.map((e) => e.room)) === '["103","201"]', o.rooms);
  t('空いた日数＝最後の退去日の翌日から今日まで（10/31退去→11/10で10日）', o.rooms.empty[0].days === 10 && o.rooms.empty[0].left === '2026-10-31');
  t('退去日の記録が無い部屋は日数を出さない', o.rooms.empty[1].days === null);
  t('入院で減る1日の額＝その方の介護報酬の1日分だけ', o.hosp.n === 1 && near(o.hosp.day, (16765 - 2000) * 10 / 30), o.hosp);
  const M = R.compute({ residents: [{ key: 'b', careLevel: '要介護1', admit: '2025-01-15', absences: [{ from: '2026-11-06', to: '2026-11-11' }] }], start: '2026-11', months: 1, limits: LIMITS, fees: FEES, feePerUnit: 10, lagMonths: 0 }).months[0];
  t('今月これまでの減り＝収支の見通しの計算と同じ（11/6〜11/10の5日分・先の日は入れない）', o.hosp.soFar === M.careLostAbsent && o.hosp.soFar > 0, o.hosp);
  t('平均＝今居る方の1か月の額の平均・1日はその月の日数で割る', near(o.avg.month, (M3 + M1) / 2) && near(o.avg.day, (M3 + M1) / 2 / 30) && o.avg.n === 2, o.avg);
}
{
  const o = run({ residents: [p('a', '101', '要介護3', { leave: T }), p('b', '102', '要介護3', { admit: '2026-11-20' }), p('c', '103', '要介護3', { admit: '2026-06-01', leave: '2026-03-01' }), p('d', '201', '自立')] });
  t('退去日の当日は居る・入居日が先の方はまだ居ない・戻って来た方の前の退去日は使わない', JSON.stringify(o.rooms.empty.map((e) => e.room)) === '["102"]' && o.rooms.empty[0].next === '2026-11-20', o.rooms.empty);
  t('介護度の無い方は平均に入れず、人数を返す', o.avg.n === 2 && o.avg.skipped === 1, o.avg);
  t('これからの空室: 今日の退去は翌日から1室増え、20日の入居で減る', JSON.stringify(o.plan.map((x) => [x.type, x.eff, x.empty])) === '[["leave","2026-11-11",2],["admit","2026-11-20",1]]', o.plan);
}
{
  const o = run({ residents: [p('a', '101', '要介護3', { leave: '2026-11-01' }), p('b', '', '要介護3'), p('c', '999', '要介護3')] });
  t('在籍のまま退去日が過ぎた方・居室なし・間取りに無い居室を数えて返す', o.oddLeave === 1 && o.rooms.noRoom === 1 && o.rooms.outside === 1, o);
}
{
  const o = run({ residents: [p('a', '101', '要介護3'), p('a2', '101', '要介護3', { leave: '2026-11-15' })] });
  t('同じ部屋に2人の時は、1人が退去しても空室は増えない', o.plan[0].empty === o.rooms.empty.length, o.plan);
}

say('— 生活保護と自費サービス（金額は架空） —');
{
  const calc = at('res-svc-calc.js'), WF = { fee: 60000, meal: 30000, utility: 3000 };
  const price = Object.assign({}, PRICE, { absentStop: { meal: 40000, utility: 5000 }, welfareFee: WF, svc: { calc, rates: [{ from: '2000-01', ex: 1000, me: 0, ti: 0, unit: 100, tax: 10 }] } });
  const svc = [{ from: '2000-01', ex: true, mi: 30 }];
  const c = { id: 'w', name: '架空 わ', stage: 'decided', stageDates: { decided: '2026-11-08' }, careLevel: '要介護3', welfare: true, desiredDate: '2026-12-01' };
  const o = run({ price, residents: [p('a', '101', '要介護3', { welfare: true, hospitalized: true, absences: [{ from: '2026-11-06', to: '' }], svc }), p('b', '102', '要介護3')], cases: [c, Object.assign({}, c, { id: 'x', careLevel: '' })] });
  const W3 = C3 + 60000;
  t('平均に生活保護の利用料と自費サービスが入る', near(o.avg.month, (W3 + 1320 + M3) / 2) && near(o.avg.base, (W3 + M3) / 2 / 30) && o.welfare === 1, o.avg);
  t('入院で減る1日の額＝介護報酬＋生活保護の食費・光熱費＋自費支援（パックは減らない）', near(o.hosp.day, (C3 + 33000 + 220) / 30), o.hosp);
  t('今月これまでの減りにも入る', o.hosp.soFar === Math.round(C3) - Math.round(C3 * 25 / 30) + Math.round(33000 * 5 / 30) + 220 - Math.round(220 * 25 / 30), o.hosp);
  const cw = o.cases.find((x) => x.id === 'w'), cx = o.cases.find((x) => x.id === 'x');
  t('生活保護の案件は生活保護の利用料・介護度が未定なら金額を出さず、平均は自費を入れない', cw.month === W3 && cw.first === W3 && cx.month === null && near(cx.week, o.avg.base * 7), { cw, cx });
  t('生活保護の額が無い時は、ほかの方と同じ利用料', run({ price: Object.assign({}, price, { welfareFee: null }), cases: [c] }).cases[0].month === M3);
  const f = V.forecast([{ key: 'a', name: 'a', careLevel: '要介護3', admit: '2025-01-01', active: true, absences: [], welfare: true, svc }], { today: T, events: null, cases: [c] }, { R, A, E });
  t('本体へ重ねる並びに、生活保護の印と自費の使用が残る', f.list[0].welfare === true && f.list[0].svc === svc && f.list[1].welfare === true, f.list);
}

say('— 案件 —');
const cs = [
  { id: '1', name: '架空 い', stage: 'inquiry', stageDates: { inquiry: '2026-11-01' }, careLevel: '', desiredDate: '' },
  { id: '2', name: '架空 ろ', stage: 'trial', stageDates: { inquiry: '2026-10-01', trial: '2026-10-20' }, careLevel: '要介護3', desiredDate: '2026-12-10', room: '103' },
  { id: '3', name: '架空 は', stage: 'decided', stageDates: { inquiry: '2026-10-01', decided: '2026-11-08' }, careLevel: '要介護1', desiredDate: '2026-11-25' },
  { id: '4', name: '架空 に', stage: 'contracted', stageDates: { contracted: '2026-11-09', movedin: '2026-11-15' }, careLevel: '要支援1', masterId: 'm1' },
  { id: '5', stage: 'lost', stageDates: {}, careLevel: '要介護3' }, { id: '6', stage: 'movedin', stageDates: {}, careLevel: '要介護3' }, { id: '7', stage: 'tour', deleted: true, stageDates: {}, careLevel: '要介護3' },
  { id: '8', stage: 'applied', stageDates: {}, careLevel: '申請中' }, null,
];
{
  const o = run({ cases: cs, residents: [p('a', '101', '要介護3'), p('m1', '102', '要支援1', { admit: '2026-11-15' })] });
  const S = Object.fromEntries(o.stages.map((s) => [s.key, s]));
  t('入居済・見送り・削除を除き、昔の段階の名前も今の段階に入れる', o.total.n === 5 && S.applied.n === 2 && S.inquiry.n === 1, o.stages);
  t('段階の合計＝1か月まるごと居た月の額（確度は掛けない）', S.applied.month === M3 && S.decided.month === M1 && o.total.month === M3 + M1, o.stages);
  t('介護度が未定・申請中・料金表に額が無い案件は金額を出さない', o.total.priced === 2 && S.contracted.month === 0 && o.cases.find((c) => c.id === '4').why === 'fee' && o.cases.find((c) => c.id === '8').why === 'level', o.cases);
  const c2 = o.cases.find((c) => c.id === '2');
  t('入居した月の分＝予定日からの日割り（12/10・5日以降なので差し引かない）', c2.first === Math.round(27048 * 22 / 31 * 10) + Math.round(98000 * 22 / 31), c2);
  t('止まっている案件の数が入居調整の集計（AdmKpiCalc）と同じ・長い順', o.stuck.length === A.summarize(cs.filter(Boolean).map((c) => c.stage === 'trial' ? Object.assign({}, c, { stage: 'applied', stageDates: { inquiry: '2026-10-01', applied: '2026-10-20' } }) : c), { today: T }).total.stuck && o.stuck[0].id === '2' && o.stuck[0].stop === 21 && o.stuckNoDate === 1, o.stuck);
  t('1週間早く決まると＝1日の額×7（介護度あり）', near(o.stuck[0].week, M3 / 30 * 7) && !o.stuck[0].weekByAvg);
  t('介護度が未定なら今の入居者の平均で出し、平均だと返す', o.stuck[1].id === '1' && o.stuck[1].weekByAvg && near(o.stuck[1].week, o.avg.day * 7), o.stuck[1]);
  t('予定の居室が空いていれば、空室と結ぶ', o.stuck[0].roomEmpty && o.stuck[0].roomEmpty.room === '103');
  t('名簿に登録済みの案件は二重に数えない（11/15は名簿の入居・11/25は案件の入居）', JSON.stringify(o.plan.map((x) => [x.type, x.day, x.empty])) === '[["admit","2026-11-15",2],["case","2026-11-25",1]]', o.plan);
}
t('案件を読めていない時は null（0件と言わない）', run({ cases: null }).cases === null);
{
  const o = run({ rooms: ['101'], residents: [p('a', '101', '要介護3')], cases: [{ id: 'x', stage: 'decided', stageDates: { decided: '2026-11-09' }, careLevel: '要介護3', desiredDate: '2026-11-12' }] });
  t('空室が足りない時は0室のまま、足りないと返す', o.plan[0].empty === 0 && o.plan[0].over === true, o.plan);
}

say('— 出来事 —');
{
  const base = [p('a', '101', '要介護3'), p('b', '102', '要介護1'), p('c', '103', '要介護3', { hospitalized: true, absences: [{ from: '2026-11-02', to: '' }] }), p('d', '201', '要介護1')];
  const o = run({ residents: base, events: evs([{ rid: 'a', kind: 'leave', day: '2026-11-08' }, { rid: 'b', kind: 'in', day: '2026-11-09' }, { rid: 'c', kind: 'out', day: '2026-11-07' }, { rid: 'd', kind: 'leave', day: '2026-11-20' }]) });
  t('退去の出来事（確定前）で、その部屋が空室になり日数が出る', o.rooms.empty.length === 1 && o.rooms.empty[0].room === '101' && o.rooms.empty[0].days === 2, o.rooms.empty);
  t('入院・退院の出来事で、減っている額が入れ替わる', o.hosp.n === 1 && near(o.hosp.day, (16765 - 2000) * 10 / 30), o.hosp);
  const m = R.compute({ residents: [{ key: 'c', careLevel: '要介護3', admit: '2025-01-15', absences: [{ from: '2026-11-02', to: '2026-11-07' }] }, { key: 'b', careLevel: '要介護1', admit: '2025-01-15', absences: [{ from: '2026-11-09', to: '2026-11-11' }] }], start: '2026-11', months: 1, limits: LIMITS, fees: FEES, feePerUnit: 10, lagMonths: 0 }).months[0].careLostAbsent;
  t('今月これまでの減りも出来事の日付で数える', o.hosp.soFar === m, [o.hosp.soFar, m]);
  t('先の退去は、これからの空室に入る', o.plan.length === 1 && o.plan[0].fromEvent && o.plan[0].eff === '2026-11-21' && o.plan[0].empty === 2, o.plan);
  t('元の入居者の並びは変えない', base[0].leave === '' && base[2].absences[0].to === '');
  const mk = (s) => evs([{ rid: 'a', kind: 'leave', day: '2026-11-08', marks: { master: { s } } }]);
  t('見送った退去・後の出来事で要らなくなった退去は使わない', run({ residents: base, events: mk('skip') }).rooms.empty.length === 0 && run({ residents: base, events: evs([{ rid: 'a', kind: 'leave', day: '2026-11-08', sup: true }]) }).rooms.empty.length === 0);
  const done = run({ residents: [p('a', '101', '要介護3', { active: false, leave: '2026-11-08' })].concat(base.slice(1)), events: mk('done') });
  t('確定した退去は名簿の分だけで1室（二重に数えない）', done.rooms.empty.length === 1 && done.rooms.empty[0].days === 2);
  const f = run({ residents: base, events: evs([{ rid: 'a', kind: 'in', day: '2026-11-15' }]) });
  t('先の入院では空室の数を変えず、1日の額を添える', f.plan[0].type === 'in' && f.plan[0].empty === undefined && near(f.plan[0].lost, C3 / 30) && f.hosp.n === 1, f.plan);
}

say('— 反証レビューで見つけた場面（2026-12-25） —');
{
  const plan = { f1: { cells: [{ room: '101' }, { room: '102', note: '応接室' }, { room: '103', note: '倉庫' }] } };
  const o = run({ rooms: V.roomsOf(plan), noted: V.roomsOf(plan, true), residents: [p('a', '103', '要介護3')] });
  t('用途の決まった居室は空室にしない。住んでいる方がいれば居室に数える', o.rooms.total === 2 && o.rooms.noted === 1 && o.rooms.outside === 0 && o.rooms.empty.map((e) => e.room).join() === '101', o.rooms);
  const re = run({ residents: [p('a', '101', '要介護3', { admit: '2026-11-01' })], events: evs([{ rid: 'a', kind: 'leave', day: '2026-09-20' }]) });
  t('退去の後に再入居した方は、決めていない古い退去で居ないことにしない', !re.rooms.empty.some((e) => e.room === '101') && re.unused === 1, re);
  const b = run({ residents: [p('a', '101', '要介護3', { absences: [{ from: '2026-11-02', to: '2026-11-06' }] })], events: evs([{ rid: 'a', kind: 'in', day: '2026-11-02' }]) });
  t('もう戻った方を、決めていない古い入院で入院中にしない', b.hosp.n === 0 && b.unused === 1, b.hosp);
  const c = run({ residents: [p('a', '101', '要介護3', { hospitalized: true, absences: [{ from: '2026-11-08', to: '' }] })], events: evs([{ rid: 'a', kind: 'out', day: '2026-11-05' }]) });
  t('入院し直した方を、決めていない古い退院で戻ったことにしない', c.hosp.n === 1 && c.unused === 1, c.hosp);
  const inn = (marks, r) => run({ residents: [p('a', '101', '要介護3', r)], events: evs([{ rid: 'a', kind: 'in', day: '2026-11-02', marks }]) }).hosp.soFar;
  t('入院を確定しても、今月これまでの減りが変わらない（出来事の日で数える）', inn({}, {}) > 0 && inn({}, {}) === inn({ master: { s: 'done', at: '2026-11-09T01:00:00Z' } }, { hospitalized: true, absences: [{ from: '2026-11-09', to: '' }] }));
  const f = run({ residents: [p('a', '101', '要支援1', { hospitalized: true, known: false, absences: [{ from: '2026-11-02', to: '' }] })] });
  t('料金表に額が無くても入院の減り（介護報酬）は出す・記録を読めていない方の数を返す', near(f.hosp.day, (5032 - 2000) * 10 / 30) && f.hosp.skipped === 0 && f.hosp.unread === 1, f.hosp);
}
say('— 食費・光熱費と、本体の見通しへの自動の反映（2026-12-25 本人指示） —');
{
  const price = Object.assign({ absentStop: { meal: 30000, utility: 6000 } }, PRICE), r = [p('a', '101', '要介護3', { hospitalized: true, absences: [{ from: '2026-11-06', to: '' }] })];
  const o = run({ residents: r, price }), b = run({ residents: r });
  t('入院の1日の減りに食費・光熱費の1日分が足され、今月これまでの分も同じ日数で増える', near(o.hosp.day - b.hosp.day, 1200) && o.hosp.soFar - b.hosp.soFar === 6000, [o.hosp, b.hosp]);
  t('1室が空いた時の額は変わらない', o.avg.day === b.avg.day);
}
{
  const f = (key, o) => Object.assign({ key, name: '架空 ' + key, careLevel: '要介護3', admit: '2025-01-15', leave: '', active: true, hz: false, absences: [] }, o || {});
  const src = [f('a'), f('b', { hz: true, absences: [{ from: '2026-11-09', to: '' }] }), f('c'), f('d', { hz: true, absences: [{ from: '2026-11-01', to: '' }] }), f('e', { admit: '2026-06-01', leave: '2026-03-01' })];
  const before = JSON.stringify(src);
  const o = V.forecast(src, { today: T, events: evs([{ rid: 'a', kind: 'leave', day: '2026-11-20' }, { rid: 'b', kind: 'in', day: '2026-11-06', back: '2026-11-25', marks: { master: { s: 'done', at: '2026-11-09T01:00:00Z' } } },
    { rid: 'c', kind: 'in', day: '2026-11-15', back: '2026-11-30' }, { rid: 'd', kind: 'out', day: '2026-11-12' }]),
    cases: [{ id: 'k1', name: '架空案件', stage: 'decided', stageDates: {}, careLevel: '要介護2', desiredDate: '2026-12-01' }, { id: 'k2', stage: 'applied', stageDates: {}, careLevel: '要介護2', desiredDate: '2026-12-01' },
      { id: 'k3', stage: 'contracted', stageDates: {}, careLevel: '', desiredDate: '2026-12-01' }, { id: 'k4', stage: 'contracted', stageDates: {}, careLevel: '要介護1', desiredDate: '2026-11-01' },
      { id: 'k5', stage: 'contracted', stageDates: {}, careLevel: '要介護1' }, { id: 'k6', stage: 'contracted', stageDates: {}, careLevel: '要介護1', desiredDate: '2026-12-01', masterId: 'a' }] }, { R, A, E });
  const g = (k) => o.list.find((x) => x.key === k);
  t('確定前の退去が、退去日として入る', g('a').leave === '2026-11-20');
  t('確定した入院は出来事の日で数え、戻る予定の日が付く', g('b').absences[0].from === '2026-11-06' && g('b').absences[0].open && g('b').absences[0].back === '2026-11-25', g('b').absences);
  t('先の入院が入り、先の退院で今の入院が閉じる', g('c').absences[0].from === '2026-11-15' && g('c').absences[0].back === '2026-11-30' && g('d').absences[0].to === '2026-11-12' && !g('d').absences[0].open, [g('c').absences, g('d').absences]);
  t('決まった案件だけが入居予定に入る（申込・介護度未定・日付なし・過ぎた日・登録済みは入れず、数を返す）', o.list.filter((x) => x.auto).map((x) => x.key).join() === 'case-k1' && o.noLevel === 1 && o.late === 1 && o.noDate === 1, o);
  t('自動で入れた分の一覧が日付の順に出る・元の並びは変えない・前の退去日は本体が知らせられるよう残す', o.auto.map((x) => x.type).join() === 'out,in,leave,back,back,case' && JSON.stringify(src) === before && g('e').leave === '2026-03-01', o.auto);
  const w = (rows, r) => V.forecast([f('w', r)], { today: T, events: evs(rows), cases: null }, { R, A, E }).list[0].absences;
  const inn = (m) => [{ rid: 'w', kind: 'in', day: '2026-11-05', back: '2026-11-28', marks: m }], hz = { hz: true, absences: [{ from: '2026-11-06', to: '' }] };
  t('入院の印を先に押し、後から出来事を入れても、出来事の日と戻る予定の日を使う（確定の前も後も）', [{}, { master: { s: 'done', at: '2026-11-09T01:00:00Z' } }].every((m) => { const a = w(inn(m), hz); return a.length === 1 && a[0].from === '2026-11-05' && a[0].back === '2026-11-28'; }), w(inn({}), hz));
  t('間に一度戻っている時は、別の入院なので直さない', w(inn({}), { hz: true, absences: [{ from: '2026-11-05', to: '2026-11-07' }, { from: '2026-11-09', to: '' }] })[1].from === '2026-11-09');
  t('前の退去日が残る再入居の方の、先の入院も入る', w([{ rid: 'w', kind: 'in', day: '2026-11-20' }], { admit: '2026-06-01', leave: '2026-03-01' }).length === 1);
  const n = V.forecast(src, { today: T, events: null, cases: null }, { R, A, E });
  t('案件も出来事も読めていない時は、今までの並びのまま', n.auto.length === 0 && n.list.length === src.length && n.list[1].absences[0].from === '2026-11-09');
}

say('\n合格 ' + pass + ' ／ 不合格 ' + fail);
process.exit(fail ? 1 : 0);
