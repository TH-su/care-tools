/* 勤怠の手当の自動の数え（kintai-allow.js）の試験（2026-12-08 新設・本人指示「カスタム項目で手当を付与」）
   実行: node check/unit/kintai_allow_test.js
   守りたいこと:
     1. 設定の掃除: 単価の既定・壊れた値は既定・知らない code を捨てる・人ごとの扱い・距離の小数1桁・書き戻しの形
     2. 早遅手当: 早番（7:00〜）・遅番（〜21:00）を1回ずつ、両方に当たる塊は2回、夜勤は数えない、働いていない塊は数えない、
        早遅手当なしの日は数えない、境目の設定で変わる
     3. 夜勤手当: 働いた夜勤の塊ごと（kintai-calc の nightShiftCount と同じ）・夜勤専従は数えない
     4. 通勤: 実際に働いた日（有給だけの日は数えない）× 1日の距離 × 単価・距離が無い人は回数だけ
     5. 年末年始（12/31〜1/3）・日曜（日数・時間・雇用区分の既定・人ごとの上書き）・移動距離（補助項目の合計）
     6. 対象外の人は何も数えない・freee の取り込みの人は数えない・使わない項目は出さない
     7. 締めの控え: stamp で行に固め、readRow で読み、sameAsSnapshot で数え直して同じ・食い違いを見つける
     8. 単価を変えると額が変わる（月額へ反映）・控えの額は控えの設定で数え直す（後から単価を変えても締めた月は変わらない）
   ★架空データだけ（職員は sA… の番号）。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'kintai-calc.js'));
const Sym = require(path.join(ROOT, 'shift-symbols.js'));
const A = require(path.join(ROOT, 'kintai-allow.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const YM = '2026-12';
const NOW = Date.parse('2027-01-10T12:00:00+09:00');
const at = (d, hm) => C.jstMs(d, +hm.split(':')[0] * 60 + +hm.split(':')[1]);
let pid = 0;
const P = (sid, kind, d, hm) => ({ id: 'p' + (++pid), staff_id: sid, kind, at: new Date(at(d, hm)).toISOString(), source: 'tablet', created_at: new Date(at(d, hm)).toISOString() });
const STAFF = [
  { id: 'sA01', name: '架空 一', mainDivision: '施設', empCode: '9101', active: true },
  { id: 'sA02', name: '架空 二', mainDivision: '施設', empCode: '9102', active: true }
];
const K_STAFF = [
  { staff_id: 'sA01', name: '架空 一', office: 'facility', emp_code: '9101', employment: 'regular' },
  { staff_id: 'sA02', name: '架空 二', office: 'facility', emp_code: '9102', employment: 'パート' }
];
function sched(c1, c2, next) {
  return C.buildSchedule({ ym: YM, plan: { cells: { sA01: c1 || {}, sA02: c2 || {} } }, nextPlan: next || {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } }).rows;
}
function month(rows, punches, ym) {
  return C.computeMonth({ ym: ym || YM, staff: K_STAFF, schedule: rows, punches: punches || [], days: [], config: {}, now: NOW });
}
const person = (m, sid) => m.people.find((x) => x.staff.staff_id === sid);
/* 予定どおりに打刻した日（d: 日付, a: 出勤, b: 退勤） */
const work = (sid, d, a, b, d2) => [P(sid, 'in', d, a), P(sid, 'out', d2 || d, b)];

console.log('\n— 1. 設定の掃除 —');
const c0 = A.cleanConfig({});
t('8つの手当と既定の単価（夜勤5000・早遅300・通勤10・年末年始2000・日曜300・日曜時間40・移動距離10・オンコール2000）',
  JSON.stringify(c0.items.map((x) => [x.code, x.rate, x.active])) === JSON.stringify([['night', 5000, true], ['hayaoso', 300, true], ['commute', 10, true], ['newyear', 2000, true], ['sunday', 300, true], ['sunday_h', 40, true], ['dist', 10, true], ['oncall', 2000, true]]), c0.items);
t('境目の既定は 7:00 と 21:00', c0.early === 420 && c0.late === 1260);
const c1 = A.cleanConfig({ allowItems: [{ code: 'night', rate: 6000 }, { code: 'hayaoso', rate: -1 }, { code: 'zzz', rate: 1 }, { code: 'dist', rate: 1.5 }, { code: 'sunday', active: false }, { code: 'night', rate: 1 }],
  allowEarly: '6:30', allowLate: '25:00', allowStaff: { sA01: { none: true, km: 12.5 }, sA02: { sunday: 'off', km: 12.55, nightOnly: 'yes' }, 'bad id!': { none: true }, sA03: {} } });
t('単価を変えられる・負の数と小数は既定・知らない code は捨てる・同じ code は先勝ち',
  c1.items[0].rate === 6000 && c1.items[1].rate === 300 && c1.items[6].rate === 10 && c1.items.length === 8, c1.items);
t('止めた項目は active=false', c1.items[4].active === false);
t('境目: 6:30 は使い、25:00 は既定に戻す', c1.early === 390 && c1.late === 1260);
t('人ごと: 対象外と距離・日曜の数え方は残し、距離の小数2桁と真偽でない印・形の違う番号・空の設定は捨てる',
  JSON.stringify(c1.staff) === JSON.stringify({ sA01: { none: true, km: 12.5 }, sA02: { sunday: 'off' } }), c1.staff);
const back = A.toConfig(c1);
t('書き戻しの形を読み直しても同じ', JSON.stringify(A.cleanConfig(back)) === JSON.stringify(c1), back);
t('壊れた設定（文字・配列）でも既定で動く', A.cleanConfig('x').items.length === 8 && A.cleanConfig({ allowItems: 'x', allowStaff: [] }).items[0].rate === 5000);

console.log('\n— 2. 早遅手当・夜勤手当・通勤 —');
/* 12/1（火）早番・12/2 遅番・12/3 日勤1・12/4 早番（打刻なし＝働いていない）・12/7 夜勤入り（(21→8)）・12/9 早番 */
const rows = sched({ 1: '早', 2: '遅', 3: '日1', 4: '早', 7: '(21', 8: '8)', 9: '早' });
const pun = [].concat(work('sA01', '2026-12-01', '7:00', '16:00'), work('sA01', '2026-12-02', '12:00', '21:00'), work('sA01', '2026-12-03', '8:00', '17:00'),
  work('sA01', '2026-12-07', '21:00', '8:00', '2026-12-08'), work('sA01', '2026-12-09', '7:00', '16:00'));
const m = month(rows, pun);
const p1 = person(m, 'sA01');
const r1 = A.personAllow(p1, {}, null);
t('早遅: 早番2日＋遅番1日＝3回（日勤・働いていない早番・夜勤は数えない）', r1.items.hayaoso && r1.items.hayaoso.qty === 3 && r1.items.hayaoso.amt === 900, r1.items);
t('夜勤: 1回 5000円（kintai-calc の夜勤の回数と同じ）', r1.items.night.qty === 1 && r1.items.night.amt === 5000 && p1.sum.nightShiftCount === 1, r1.items.night);
t('通勤: 働いた日＝出勤日数（夜勤は入りの日の1回）・距離が無いので額0と知らせ', r1.items.commute.qty === p1.sum.workDays && r1.items.commute.qty === 5 && r1.items.commute.amt === 0 && r1.notes.some((x) => /距離/.test(x)), [r1.items.commute, p1.sum.workDays]);
const r1off = A.personAllow(p1, {}, { offDates: ['2026-12-01', '2026-12-09', 'x'] });
t('早遅手当なしの日（同行）は数えない＝1回だけ・その日は印 off', r1off.items.hayaoso.qty === 1 && r1off.days['2026-12-01'].off === true && r1off.offDates.length === 2, r1off.items.hayaoso);
const r1n = A.personAllow(p1, { allowStaff: { sA01: { nightOnly: true, km: 12.5 } } }, null);
t('夜勤専従の人は夜勤手当を数えない', !r1n.items.night && r1n.notes.some((x) => /夜勤専従/.test(x)));
t('通勤: 12.5km×10円＝125円×5日＝625円', r1n.items.commute.unit === 125 && r1n.items.commute.amt === 625, r1n.items.commute);
const r1e = A.personAllow(p1, { allowEarly: '6:30', allowLate: '22:00' }, null);
t('境目を 6:30・22:00 にすると早番・遅番とも数えない', !r1e.items.hayaoso, r1e.items);
/* 7:00〜21:00 の長い勤務（予定の無い勤務・打刻どおり）は早出と遅出の両方で2回 */
const mLong = month(sched({}), work('sA01', '2026-12-10', '7:00', '21:00'));
const rLong = A.personAllow(person(mLong, 'sA01'), {}, null);
t('7:00〜21:00 の1つの勤務は早出と遅出の2回（予定の無い勤務は打刻の時刻で見る）', rLong.items.hayaoso && rLong.items.hayaoso.qty === 2, rLong.items);
t('塊の判定: 夜勤・働いていない塊は 0', A.hayaosoOf({ night: true, workMin: 600, sched: true, schedStart: at('2026-12-01', '7:00'), schedEnd: at('2026-12-01', '21:00') }, c0).early === 0 &&
  A.hayaosoOf({ night: false, workMin: 0, sched: true, schedStart: at('2026-12-01', '7:00'), schedEnd: at('2026-12-01', '16:00') }, c0).early === 0);
t('塊の判定: 日をまたぐ夜勤でない勤務は遅出', A.hayaosoOf({ night: false, workMin: 300, sched: false, countStart: at('2026-12-01', '19:00'), countEnd: at('2026-12-02', '0:30') }, c0).late === 1);

console.log('\n— 3. 有給・年末年始・日曜 —');
/* 12/6 は日曜。社員（regular）は日数、パート（part）は時間 */
const rows3 = sched({ 6: '日1', 13: '有', 31: '早' }, { 6: '日1', 13: '日1' }, { cells: { sA01: { 1: '早', 3: '早', 4: '早' } } });
const pun3 = [].concat(work('sA01', '2026-12-06', '8:00', '17:00'), work('sA01', '2026-12-31', '7:00', '16:00'), work('sA02', '2026-12-06', '8:00', '17:00'), work('sA02', '2026-12-13', '8:00', '17:00'));
const m3 = month(rows3, pun3);
const a1 = A.personAllow(person(m3, 'sA01'), {}, null), a2 = A.personAllow(person(m3, 'sA02'), {}, null);
t('社員の日曜は日数（12/6・12/13 は有給なので数えない）＝1日 300円', a1.items.sunday && a1.items.sunday.qty === 1 && a1.items.sunday.amt === 300 && !a1.items.sunday_h, a1.items);
t('有給だけの日は通勤に数えない（12/6・12/31 の2日）', a1.items.commute.qty === 2, a1.items.commute);
t('12/31 の勤務は年末年始 1日 2000円', a1.items.newyear && a1.items.newyear.qty === 1 && a1.items.newyear.amt === 2000, a1.items.newyear);
t('パートの日曜は時間（8時間×2日＝960分×40円÷60＝640円）', a2.items.sunday_h && a2.items.sunday_h.qty === 960 && a2.items.sunday_h.amt === 640 && !a2.items.sunday, a2.items);
const a2d = A.personAllow(person(m3, 'sA02'), { allowStaff: { sA02: { sunday: 'day' } } }, null);
t('人ごとに日曜の数え方を日数へ変えられる', a2d.items.sunday.qty === 2 && !a2d.items.sunday_h);
t('日曜の数え方を「数えない」にすると日曜の手当は出ない', !A.personAllow(person(m3, 'sA02'), { allowStaff: { sA02: { sunday: 'off' } } }, null).items.sunday_h);
/* 時間の端数: 50分×40円÷60＝33.33…→34円（切り上げ） */
/* 予定の無い勤務は30分単位に丸める（2026-12-09）ので、端数の出る予定のある勤務（実働50分）で確かめる */
const mOdd = month(sched({}, {}), work('sA02', '2026-12-20', '9:00', '9:50'));
const pOdd = person(mOdd, 'sA02');
const aOdd = A.personAllow(Object.assign({}, pOdd, { days: pOdd.days.map((x) => Object.assign({}, x, { blocks: (x.blocks || []).map((bk) => Object.assign({}, bk, { sched: true })) })) }), {}, null);
t('日曜の時間の円未満は月の合計で切り上げ（50分→34円）', aOdd.items.sunday_h && aOdd.items.sunday_h.qty === 50 && aOdd.items.sunday_h.amt === 34, aOdd.items);
/* 1月の 1/1〜1/3 */
const mJan = C.computeMonth({ ym: '2027-01', staff: K_STAFF, schedule: [], punches: [].concat(work('sA01', '2027-01-01', '9:00', '18:00'), work('sA01', '2027-01-03', '9:00', '18:00'), work('sA01', '2027-01-04', '9:00', '18:00')), days: [], config: {}, now: Date.parse('2027-02-10T12:00:00+09:00') });
const aJan = A.personAllow(person(mJan, 'sA01'), {}, null);
t('1/1・1/3 は年末年始・1/4 は数えない＝2日', aJan.items.newyear && aJan.items.newyear.qty === 2, aJan.items.newyear);

console.log('\n— 4. 移動距離・対象外・取り込み・止めた項目 —');
const ex = [{ staff_id: 'sA01', code: 'dist', date: '2026-12-01', qty: 12.3 }, { staff_id: 'sA01', code: 'dist', date: '2026-12-02', qty: 7.75 },
  { staff_id: 'sA01', code: 'dist', date: '2026-12-03', qty: 100, voided_at: '2026-12-04T00:00:00Z' }, { staff_id: 'sA01', code: 'dist', date: '2027-01-02', qty: 5 },
  { staff_id: 'sA01', code: 'hayaoso_off', date: '2026-12-01', qty: 1 }, { staff_id: 'sA02', code: 'dist', date: '2026-12-05', qty: 'x' }];
const inp = A.inputsFromExtras(ex, m.period);
t('補助項目から: 移動距離の合計（取り消し・期間の外・数でない行は数えない）と早遅手当なしの日', inp.sA01.distKm === 20.05 && JSON.stringify(inp.sA01.offDates) === '["2026-12-01"]' && inp.sA02.distKm === 0, inp);
const all = A.monthAllow(m, {}, ex);
t('移動距離 20.05km×10円＝200.5→201円（切り上げ）', all.people.sA01.items.dist && all.people.sA01.items.dist.qty === 20.05 && all.people.sA01.items.dist.amt === 201, all.people.sA01.items.dist);
t('月の全員: 早遅手当なしの日が効く（早遅 2回）', all.people.sA01.items.hayaoso.qty === 2);
const none = A.monthAllow(m, { allowStaff: { sA01: { none: true } } }, ex).people.sA01;
t('対象外の人は何も数えない（額0・項目なし）', none.total === 0 && Object.keys(none.items).length === 0 && none.notes.some((x) => /対象外/.test(x)));
const impP = { staff: { staff_id: 'sA09' }, days: p1.days, sum: { imported: { source: 'freee' } } };
const imp = A.personAllow(impP, {}, null);
t('freee の取り込みの人は数えず、印と知らせを返す', imp.imported === true && imp.total === 0 && imp.notes.length === 1);
const off = A.personAllow(p1, { allowItems: [{ code: 'hayaoso', active: false }, { code: 'commute', active: false }] }, null);
t('使わない項目は出さない', !off.items.hayaoso && !off.items.commute && off.items.night);
t('合計は項目の額の和', r1n.total === Object.keys(r1n.items).reduce((s, k) => s + r1n.items[k].amt, 0) && r1n.total === 900 + 625);

console.log('\n— 5. 単価の変更が額に効く —');
const up = A.personAllow(p1, { allowItems: [{ code: 'night', rate: 5500 }, { code: 'hayaoso', rate: 350 }] }, null);
t('夜勤 5500・早遅 350 にすると 5500＋1050', up.items.night.amt === 5500 && up.items.hayaoso.amt === 1050 && up.items.hayaoso.unit === 350);

console.log('\n— 6. 締めの控えに固めて、数え直して比べる —');
const cfgS = { allowItems: [{ code: 'night', rate: 5000 }], allowStaff: { sA01: { km: 10 } } };
const res = A.monthAllow(m, cfgS, ex);
const snap = A.stamp(C.snapshotOf(m), res);
const row = snap.rows.find((r) => r.staff_id === 'sA01');
t('行に allow（項目・合計・早遅手当なしの日・移動距離）と上に allowCfg', row.allow && row.allow.total === res.people.sA01.total && row.allow.distKm === 20.05 && row.allow.offDates[0] === '2026-12-01' && snap.allowCfg && snap.allowCfg.allowStaff.sA01.km === 10, row.allow);
t('元の控えの鍵は変えない（counts・夜勤の回数）', JSON.stringify(row.counts) === JSON.stringify(C.snapshotOf(m).rows[0].counts) && row.nightShiftCount === 1);
const rd = A.readRow(JSON.parse(JSON.stringify(row)));
t('readRow で読める（JSON を通しても同じ額）', rd && rd.total === row.allow.total && rd.items.commute.amt === 500, rd);
t('数え直して同じ（控えの入力と設定で数える）', A.sameAsSnapshot(JSON.parse(JSON.stringify(row)), p1, snap.allowCfg) === true);
t('後から単価を変えても、控えの設定で数え直すので同じ', A.sameAsSnapshot(row, p1, snap.allowCfg) === true && A.personAllow(p1, { allowItems: [{ code: 'night', rate: 9999 }] }, null).items.night.amt === 9999);
const bad = JSON.parse(JSON.stringify(row)); bad.allow.items.night.amt = 4000;
t('控えの額が数え直しと違えば false', A.sameAsSnapshot(bad, p1, snap.allowCfg) === false);
const m2 = month(rows, pun.concat(work('sA01', '2026-12-15', '7:00', '16:00')));
t('打刻が増えて数が変われば false', A.sameAsSnapshot(row, person(m2, 'sA01'), snap.allowCfg) === false);
t('allow の無い古い控えは比べない（true）', A.sameAsSnapshot({ staff_id: 'sA01' }, p1, {}) === true);
t('形の壊れた allow は readRow が null', A.readRow({ allow: { items: { night: { qty: 1, amt: 1.5 } } } }) === null && A.readRow({ allow: 'x' }) === null && A.readRow({}) === null);
t('知らない code は readRow が捨てる', JSON.stringify(A.readRow({ allow: { items: { zz: { qty: 1, amt: 1 }, night: { qty: 1, amt: 5000 } } } }).items) === '{"night":{"qty":1,"unit":null,"amt":5000}}');

console.log('\n— 7. 補助項目の定義に「早遅手当なし」を足す —');
t('無ければ足す（今の一覧の後ろ）', JSON.stringify(A.withOffItem([{ code: 'dist', kind: 'number' }]).map((x) => x.code)) === '["dist","hayaoso_off"]');
t('設定に一覧が無ければ初期の一覧に足す', A.withOffItem(undefined, [{ code: 'dist' }]).length === 2);
t('もう使える形であれば null（書かない）', A.withOffItem([{ code: 'hayaoso_off', kind: 'count', active: true }]) === null);
t('止めてあれば使える形に戻す', A.withOffItem([{ code: 'hayaoso_off', kind: 'count', active: false }])[0].active === true);

console.log('\n— 8. 反証レビュー（2026-12-08）の直し —');
t('雇用形態は日本語（シフトの職員）と英語（職員マスタとつないだ人）のどちらでも読む', A.sundayMode({ employment: 'パート' }, {}) === 'hour' && A.sundayMode({ employment: 'part' }, {}) === 'hour' && A.sundayMode({ employment: '臨時' }, {}) === 'hour' && A.sundayMode({ employment: '正社員' }, {}) === 'day' && A.sundayMode({}, {}) === 'day');
/* 遅番（12〜21時）を 15時で早退・早番（7〜16時）を 9:30 に遅刻した日は数えない */
const mLe = month(sched({ 2: '遅', 3: '早' }), [].concat(work('sA01', '2026-12-02', '12:00', '15:00'), work('sA01', '2026-12-03', '9:30', '16:00')));
t('早退した遅番・遅刻した早番は数えない（実際に働いた時刻で決める）', !A.personAllow(person(mLe, 'sA01'), {}, null).items.hayaoso, A.personAllow(person(mLe, 'sA01'), {}, null).items);
/* 予定の無い日の打ち間違い 6:50〜6:55 と 7:00〜16:00 でも早出は1回 */
const mDup = month(sched({}), [].concat(work('sA01', '2026-12-10', '6:50', '6:55'), work('sA01', '2026-12-10', '7:00', '16:00')));
const rDup = A.personAllow(person(mDup, 'sA01'), {}, null);
t('1日に早出は1回まで（分かれた勤務・打ち間違い）', rDup.items.hayaoso && rDup.items.hayaoso.qty === 1, rDup.items);
/* 締めた後に雇用形態が変わっても、控えの日曜の数え方で数え直す */
const resP = A.monthAllow(m3, {}, []);
const snP = A.stamp(C.snapshotOf(m3), resP), rowP = snP.rows.find((r) => r.staff_id === 'sA02');
const pChanged = Object.assign({}, person(m3, 'sA02'), { staff: Object.assign({}, person(m3, 'sA02').staff, { employment: '正社員' }) });
t('控えに日曜の数え方を固める（hour）・締めた後に正社員へ変わっても数え直しは同じ', rowP.allow.sundayMode === 'hour' && A.sameAsSnapshot(rowP, pChanged, snP.allowCfg) === true);
/* 通勤の1日の額の端数: 4.1km×15円＝61.5→62円 */
const rKm = A.personAllow(p1, { allowItems: [{ code: 'commute', rate: 15 }], allowStaff: { sA01: { km: 4.1 } } }, null);
t('通勤 4.1km×15円＝62円（浮動小数で 61円にしない）', rKm.items.commute.unit === 62, rKm.items.commute);
/* 健診通勤手当なし の日は通勤に数えない */
const inpN = A.inputsFromExtras([{ staff_id: 'sA01', code: 'checkup_nocommute', date: '2026-12-01', qty: 1 }], m.period);
const rN = A.personAllow(p1, {}, inpN.sA01);
t('補助項目「健診通勤手当なし」の日は通勤に数えない（5日→4日）', rN.items.commute.qty === 4 && rN.noCommuteDates[0] === '2026-12-01', rN.items.commute);
t('掃除していない items だけの設定でも落ちない', (() => { try { A.personAllow(p1, { items: [] }, null); return true; } catch (e) { return false; } })());

console.log('\n— 9. 早遅手当なしの人・取り込んだ月分の参考（2026-12-09 代表者「推奨どおり」）—');
const rH = A.personAllow(p1, { allowStaff: { sA01: { noHayaoso: true, km: 12.5 } } }, null);
t('早遅手当なしの人は早遅手当だけ数えない（夜勤・通勤は数える）', !rH.items.hayaoso && rH.items.night && rH.items.commute.amt === 625 && rH.notes.some((x) => /早遅手当なしの人/.test(x)), rH.items);
t('早遅手当なしの印は読み直しても残り・真でない値は落とす', A.cleanConfig({ allowStaff: { sA01: { noHayaoso: true }, sA02: { noHayaoso: 'yes' } } }).staff.sA01.noHayaoso === true && !A.cleanConfig({ allowStaff: { sA02: { noHayaoso: 'yes' } } }).staff.sA02);
t('書き戻しても早遅手当なしの印が残る', A.toConfig(A.cleanConfig({ allowStaff: { sA01: { noHayaoso: true } } })).allowStaff.sA01.noHayaoso === true);
const pImp = Object.assign({}, p1, { sum: Object.assign({}, p1.sum, { imported: { source: 'freee_api' } }) });
const rImp = A.personAllow(pImp, {}, null), rRef = A.personAllow(pImp, {}, null, { refImported: true });
t('取り込んだ人は今までどおり数えない（opt なし）', rImp.imported === true && rImp.total === 0 && !rImp.ref && Object.keys(rImp.items).length === 0);
t('参考の数え（refImported）は打刻から数え、ref の印と知らせを付ける', rRef.ref === true && rRef.imported === true && rRef.items.hayaoso.qty === 3 && rRef.total === r1.total && rRef.notes.indexOf(A.REF_NOTE) >= 0, rRef);
const mImp = Object.assign({}, m, { people: m.people.map((x) => x.staff.staff_id === 'sA01' ? pImp : x) });
const resRef = A.monthAllow(mImp, {}, [], { refImported: true });
const snRef = A.stamp(C.snapshotOf(m), resRef), rowRef = snRef.rows.find((r) => r.staff_id === 'sA01');
t('参考の額は締めの控えに固めない（imported・額0・給与へ渡さない）', rowRef.allow.imported === true && rowRef.allow.total === 0 && Object.keys(rowRef.allow.items).length === 0 && resRef.people.sA01.ref === true);
t('締める道（opt なしの monthAllow）は取り込んだ人を数えず、控えも0', (() => { const r0 = A.monthAllow(mImp, {}, []); const s0 = A.stamp(C.snapshotOf(m), r0).rows.find((r) => r.staff_id === 'sA01'); return !r0.people.sA01.ref && r0.people.sA01.total === 0 && s0.allow.total === 0; })());
/* オンコール手当（2026-12-22 本人指示） */
const OCR = [{ staff_id: 'sA01', code: 'oncall', date: '2026-12-01', qty: 1 }, { staff_id: 'sA01', code: 'oncall', date: '2026-12-05', qty: 2 }, { staff_id: 'sA01', code: 'oncall', date: '2026-12-06', qty: 5, voided_at: 'x' }, { staff_id: 'sA01', code: 'oncall', date: '2027-02-01', qty: 9 }];
const oN = A.monthAllow(m, {}, OCR).people.sA01;
t('オンコール: 日ごとの回数の合計×単価（3回×2000＝6000）・取り消した行と期間の外は数えない・ほかの手当は変わらない', oN.items.oncall.qty === 3 && oN.items.oncall.amt === 6000 && oN.total === A.monthAllow(m, {}, []).people.sA01.total + 6000, oN.items);
t('オンコール: 単価を変えると新しい単価で数える', A.monthAllow(m, { allowItems: [{ code: 'oncall', rate: 3000 }] }, OCR).people.sA01.items.oncall.amt === 9000);
const oS = A.stamp(C.snapshotOf(m), A.monthAllow(m, {}, OCR)), oRow = oS.rows.find((r) => r.staff_id === 'sA01');
t('オンコール: 控えに固めた額は、控えの設定で数え直すと同じ・回数か額が違えば食い違い', oRow.allow.oncall === 3 && A.sameAsSnapshot(oRow, m.people.find((x) => x.staff.staff_id === 'sA01'), oS.allowCfg) && !A.sameAsSnapshot(Object.assign({}, oRow, { allow: Object.assign({}, oRow.allow, { oncall: 2 }) }), m.people.find((x) => x.staff.staff_id === 'sA01'), oS.allowCfg));
const oI = A.monthAllow(mImp, {}, OCR).people.sA01, oRef = A.monthAllow(mImp, {}, OCR, { refImported: true });
t('オンコール: freee から取り込んだ人にも数え、ほかの手当は数えない', oI.imported === true && Object.keys(oI.items).join() === 'oncall' && oI.total === 6000, oI);
const oSR = A.stamp(C.snapshotOf(m), oRef).rows.find((r) => r.staff_id === 'sA01');
t('オンコール: 参考の表からは oncall だけを払う分にし（paidOf）、控えにも oncall だけを固める', A.paidOf(oRef.people.sA01).total === 6000 && oRef.people.sA01.total > 6000 && Object.keys(oSR.allow.items).join() === 'oncall' && oSR.allow.total === 6000 && A.sameAsSnapshot(oSR, pImp, oS.allowCfg), oSR.allow);
const oX = A.monthAllow(m, { allowStaff: { sA01: { none: true } } }, OCR).people.sA01, oY = A.monthAllow(m, { allowItems: [{ code: 'oncall', active: false }] }, OCR).people.sA01;
t('オンコール: 給与へ渡す読み方（readRow）に回数が入る', A.readRow(oRow).oncall === 3);
t('オンコール: 対象外の人・使わない設定では払わず、回数があることを知らせる', !oX.items.oncall && oX.notes.some((x) => /3回/.test(x)) && !oY.items.oncall && oY.notes.some((x) => /3回/.test(x)), [oX.notes, oY.notes]);
t('オンコール: 回数の無い人の控えには鍵を足さない（今までの控えと同じ形）', !('oncall' in rowRef.allow));
t('補助項目「オンコール」を足す・使える形なら null・止めてあれば名前を残して戻す', A.withOncallItem([{ code: 'dist' }]).length === 2 && A.withOncallItem([A.ONCALL_ITEM]) === null && (() => { const w = A.withOncallItem([{ code: 'oncall', name: '待機', kind: 'count', active: false }]); return w.length === 1 && w[0].active === true && w[0].name === '待機'; })());
t('控えの確かめ（sameAsSnapshot）は参考を数えず合う', A.sameAsSnapshot(rowRef, pImp, snRef.allowCfg) === true);

console.log('\n— 10. 日曜出勤（時間）を freee に合わせる（2026-12-09 本人指示）—');
const J = (d, hm) => at(d, hm);
const blk = (sch, i, o, w) => ({ sched: sch, workMin: w, punches: [{ kind: 'in', at: J('2026-12-06', i) }, { kind: 'out', at: J('2026-12-06', o) }] });
t('予定の無い勤務: 8:26〜14:39 は 8:30〜14:30 の6時間（6時間ちょうどは休憩を引かない）', A.sundayMinOf(blk(false, '8:26', '14:39', 313)) === 360);
t('予定の無い勤務: 6:55〜16:32 は 7:00〜16:30 から休憩1時間を引いて 8時間30分', A.sundayMinOf(blk(false, '6:55', '16:32', 517)) === 510);
t('予定の無い勤務: 8:53〜15:09 は 9:00〜15:00 の6時間', A.sundayMinOf(blk(false, '8:53', '15:09', 316)) === 360);
t('予定のある勤務は勤怠が数えた実働のまま', A.sundayMinOf(blk(true, '11:40', '21:02', 480)) === 480);
t('働いていない勤務・打刻の片方が無い勤務', A.sundayMinOf(blk(false, '9:00', '9:20', 0)) === 0 && A.sundayMinOf({ sched: false, workMin: 200, punches: [{ kind: 'in', at: J('2026-12-06', '9:00') }] }) === 200);
const mSun = month(sched({}, {}), work('sA02', '2026-12-06', '8:26', '14:39'));
const aSun = A.personAllow(person(mSun, 'sA02'), {}, null);
t('パートの予定の無い日曜 8:26〜14:39 は6時間＝240円（勤怠の実働は変えない）', aSun.items.sunday_h && aSun.items.sunday_h.qty === 360 && aSun.items.sunday_h.amt === 240 && person(mSun, 'sA02').days.find((x) => x.date === '2026-12-06').workMin !== 360, aSun.items);

/* 控えに日曜の数え方の版を持たせる（反証レビュー 2026-12-09）: 版の無い控え＝前の決まり（実働のまま）で数え直す */
const mS2 = month(sched({}, {}), work('sA02', '2026-12-06', '8:26', '14:39'));
const pS2 = person(mS2, 'sA02');
const snNew = A.stamp(C.snapshotOf(mS2), A.monthAllow(mS2, {}, [])), rowNew = snNew.rows.find((r) => r.staff_id === 'sA02');
t('新しい控えには版（sunRule）が入り、今の決まりで数え直して合う', snNew.allowCfg.sunRule === 1 && A.sameAsSnapshot(rowNew, pS2, snNew.allowCfg) === true);
const oldRow = JSON.parse(JSON.stringify(rowNew)), oldCfg = JSON.parse(JSON.stringify(snNew.allowCfg));
delete oldCfg.sunRule; oldRow.allow.items.sunday_h = { qty: pS2.days.find((x) => x.date === '2026-12-06').workMin, unit: 40, amt: Math.ceil(pS2.days.find((x) => x.date === '2026-12-06').workMin * 40 / 60) };
oldRow.allow.total = Object.values(oldRow.allow.items).reduce((x, y) => x + y.amt, 0);
t('版の無い控え（前の決まりで実働のまま固めた）は前の決まりで数え直して合う', A.sameAsSnapshot(oldRow, pS2, oldCfg) === true);
t('版の無い控えに今の決まりの額が入っていたら食い違い', A.sameAsSnapshot(rowNew, pS2, oldCfg) === false);
/* 同じ日曜に予定のある塊と予定の無い塊が並ぶ時は塊ごとに足す */
const mix = { staff: pS2.staff, sum: {}, days: [{ date: '2026-12-06', workMin: 120 + 313, blocks: [blk(true, '7:00', '9:00', 120), blk(false, '8:26', '14:39', 313)] }] };
t('予定のある塊（実働120分）と予定の無い塊（丸めて360分）は足して480分', A.personAllow(mix, {}, null).items.sunday_h.qty === 480);

t('移動距離の申請の許可: 真偽の true だけ残し、書き戻しても残る', (() => { const c = A.cleanConfig({ allowStaff: { s1: { distOk: true }, s2: { distOk: 'true' }, s3: { distOk: false } } }); return c.staff.s1 && c.staff.s1.distOk === true && !c.staff.s2 && !c.staff.s3 && A.cleanConfig(A.toConfig(c)).staff.s1.distOk === true; })());
t('スマホの打刻の許可: 真偽の true だけ残し、書き戻しても残る・移動距離の印とは別', (() => { const c = A.cleanConfig({ allowStaff: { s1: { punchOk: true }, s2: { punchOk: 'true' }, s3: { punchOk: false }, s4: { distOk: true } } }); return c.staff.s1 && c.staff.s1.punchOk === true && !c.staff.s1.distOk && !c.staff.s2 && !c.staff.s3 && !c.staff.s4.punchOk && A.cleanConfig(A.toConfig(c)).staff.s1.punchOk === true; })());
t('各種申請の表示の印: 真偽の true だけ残し、書き戻しても残る・スマホの打刻の印とは別', (() => { const c = A.cleanConfig({ allowStaff: { s1: { reqOk: true }, s2: { reqOk: 'true' }, s3: { reqOk: false }, s4: { punchOk: true } } }); return c.staff.s1 && c.staff.s1.reqOk === true && !c.staff.s1.punchOk && !c.staff.s2 && !c.staff.s3 && !c.staff.s4.reqOk && A.cleanConfig(A.toConfig(c)).staff.s1.reqOk === true; })());
t('メニューとタイムカードの印: 真偽の true だけ残し、書き戻しても残る・ほかの印とは別', (() => { const c = A.cleanConfig({ allowStaff: { s1: { viewOk: true }, s2: { viewOk: 'true' }, s3: { viewOk: false }, s4: { reqOk: true } } }); return c.staff.s1 && c.staff.s1.viewOk === true && !c.staff.s1.reqOk && !c.staff.s2 && !c.staff.s3 && !c.staff.s4.viewOk && A.cleanConfig(A.toConfig(c)).staff.s1.viewOk === true; })());

console.log('\n合計: ' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
