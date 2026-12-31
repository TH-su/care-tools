/* シフトの反映漏れの見張り（kintai-shift-check.js）の試験（2026-12-25 新設）
   実行: node check/unit/kintai_shift_check_test.js（node --test でも動く）
   ★職員は架空（甲山 一・乙川 二・丙野 三・丁原 四・戊田 五）。施設の値は使わない。 */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'kintai-calc.js'));
const S = require(path.join(ROOT, 'kintai-shift-check.js'));

const STAFF = [
  { id: 'kt1', name: '甲山 一', mainDivision: '施設' },
  { id: 'kt2', name: '乙川 二', mainDivision: '訪問' },
  { id: 'kt3', name: '丙野 三', mainDivision: '施設', retireMonth: '2026-11' },
];
const PLAN = { cells: {
  kt1: { 1: '9-17', 2: '休', 3: '(21', 4: '7)' },
  kt2: { 1: '7-9 17-21', 5: '有' },
  kt3: { 6: '9-14' },
  kt9: { 7: '9-15', 8: '休', 20: '7-13' },   // 職員の一覧に居ない人
} };
const KNOWN = [{ staff_id: 'kt1', name: '甲山 一', active: true }, { staff_id: 'kt2', name: '乙川 二', active: true }, { staff_id: 'kt9', name: '戊田 五', active: true }];
function base(over) {
  const rows = C.buildSchedule({ ym: '2026-12', plan: PLAN, nextPlan: {}, staff: STAFF, symbols: [], settings: {} }).rows;
  /* DB は +00:00 の書き方で返す */
  const schedule = rows.map((r) => Object.assign({}, r, { start_at: r.start_at && r.start_at.replace(/(\.000)?Z$/, '+00:00'), end_at: r.end_at && r.end_at.replace(/(\.000)?Z$/, '+00:00') }));
  return Object.assign({ months: [{ ym: '2026-12', plan: PLAN, rows }], staff: STAFF, symbols: [], settings: {}, schedule, edits: [], known: KNOWN, period: { from: '2026-12-01', to: '2026-12-15' } }, over);
}
const pick = (a, why) => a.filter((x) => x.why === why);

test('全部入っていれば missing は0（時刻の書き方の違いは同じとみなす）', () => {
  assert.equal(pick(S.leaks(base()), 'missing').length, 0);
});
test('1件抜ける・時刻が違う・分割の片方だけ抜けるのを、人と日で知らせる', () => {
  const o = base();
  o.schedule = o.schedule.filter((r) => !(r.staff_id === 'kt2' && r.work_date === '2026-12-01' && r.seq === 2));
  o.schedule.find((r) => r.staff_id === 'kt1' && r.kind === 'night').end_at = '2026-12-03T23:00:00+00:00';
  const m = pick(S.leaks(o), 'missing');
  assert.deepEqual(m.map((x) => [x.staff_id, x.dates, x.alert]), [['kt1', ['2026-12-03'], true], ['kt2', ['2026-12-01'], true]]);
});
test('予定の手直しのある日と、期間の外の日は比べない（取り消した手直しは比べる）', () => {
  const o = base({ schedule: [], period: { from: '2026-12-02', to: '2026-12-15' }, edits: [{ staff_id: 'kt1', work_date: '2026-12-03' }] });
  assert.deepEqual(pick(S.leaks(o), 'missing').map((x) => [x.staff_id, x.dates]), [['kt2', ['2026-12-05']]]);
  o.edits[0].voided_at = '2026-12-01T00:00:00Z';
  assert.equal(pick(S.leaks(o), 'missing').length, 2);
});
test('職員の一覧に居ない人に残った勤務のマスを知らせる（休みのマスと期間の外は数えない・勤怠で休止なら帯に出さない）', () => {
  const g = pick(S.leaks(base()), 'gone');
  assert.deepEqual(g.map((x) => [x.staff_id, x.name, x.dates, x.alert]), [['kt9', '戊田 五', ['2026-12-07'], true]]);
  const k = KNOWN.map((x) => (x.staff_id === 'kt9' ? Object.assign({}, x, { active: false }) : x));
  assert.equal(pick(S.leaks(base({ known: k })), 'gone')[0].alert, false);
});
test('退職の月の後に残ったマスは一覧だけ（帯に出さない）', () => {
  assert.deepEqual(pick(S.leaks(base()), 'hidden').map((x) => [x.staff_id, x.dates, x.alert]), [['kt3', ['2026-12-06'], false]]);
});
test('材料が空でも落ちない・理由の文がそろっている', () => {
  assert.deepEqual(S.leaks({}), []);
  ['missing', 'gone', 'hidden'].forEach((w) => assert.ok(S.WHY[w]));
});
test('画面のつなぎ: 取り込んだ後の予定で比べ、材料を捨てる・公開の許可・読み込みの順', () => {
  const K = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8'), H = fs.readFileSync(path.join(ROOT, 'kintai.html'), 'utf8');
  assert.match(K, /data = d; checkShift\(\); show\(\);/);
  assert.match(K, /var s = shiftInfo\.src; shiftInfo\.src = null;/);
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^!\/kintai-shift-check\.js$/m);
  const at = (n) => H.indexOf('<script src="' + n + '?v=');
  assert.ok(at('kintai-calc.js') > 0 && at('kintai-calc.js') < at('kintai-shift-check.js') && at('kintai-shift-check.js') < at('kintai.js'));
});
test('打刻どおりに数える人のシフトの時刻はシフト表に出る（計算の塊がある日はそちら・有休の日は有休）', () => {
  const w = {}; new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'kintai-list.js'), 'utf8'))(w, {});
  const f = w.KintaiList.shiftCell, hm = String, free = [{ schedStart: 'a', schedEnd: 'b', schedWork: 60 }];
  assert.deepEqual([f(null, hm, free).text, f(null, hm, free).min, f({ blocks: [], paidMin: 480 }, hm, free).text, f(null, hm).kind], ['a-b', 60, '有休', 'off']);
  assert.equal(f({ blocks: [{ schedStart: 'x', schedEnd: 'y', schedWork: 1 }] }, hm, free).text, 'x-y');
});
test('休みの日の文字: 休・公・希は公休、明けだけは夜勤明け。空欄・勤務・有休・夜勤の入り・読めない記号・応援で働く日・退職の後は出さない', () => {
  const plan = { cells: {
    kt1: { 1: '9-17', 2: '休', 3: '(21', 4: '7)', 5: '公', '06': '希', 7: '明', 8: '7)(希', 9: '有', 10: '有)', 11: '欠', 12: '(', 13: '', 14: '7)(21', 31: '休' },
    kt2: { 1: '休', 2: '休' }, kt3: { 6: '休' },
  }, subCells: { kt2: { '施設': { 1: '9-15' }, '通所': { 3: '休' } } } };
  assert.deepEqual(S.offDays({ months: [{ ym: '2026-12', plan }], staff: STAFF, symbols: [] }), {
    'kt1|2026-12-02': '公休', 'kt1|2026-12-04': '夜勤明け', 'kt1|2026-12-05': '公休', 'kt1|2026-12-06': '公休', 'kt1|2026-12-07': '夜勤明け', 'kt1|2026-12-08': '公休', 'kt1|2026-12-31': '公休',
    'kt2|2026-12-02': '公休', 'kt2|2026-12-03': '公休' });
  const past = { cells: { a: { 1: '休' }, b: { 1: '休' }, c: { 1: '休' } } };
  assert.deepEqual(Object.keys(S.offDays({ months: [{ ym: '2026-12', plan: past }], staff: [{ id: 'a', status: '休職' }, { id: 'b', active: false }, { id: 'c', retireMonth: '2026-11' }] })), ['a|2026-12-01', 'b|2026-12-01'], '後から休職・休止にした人も出す');
  assert.deepEqual(S.offDays({}), {});
});
test('夜勤専従の人は、明けだけの日と有休の明け「有)」の日も公休。日勤の人が夜勤に入った時は夜勤明けのまま（本人指示 2026-12-31）', () => {
  const c = { 1: '(21', 2: '7)(22', 3: '8)', 4: '休', 5: '(', 6: '有)(21', 7: '7)(', 8: '有)', 9: '有' };
  const r = S.offDays({ months: [{ ym: '2026-12', plan: { cells: { n: c, d: c } } }], staff: [{ id: 'n', group: 'night' }, { id: 'd', group: 'visit' }], symbols: [] });
  assert.deepEqual(r, { 'n|2026-12-03': '公休', 'n|2026-12-04': '公休', 'n|2026-12-08': '公休', 'd|2026-12-03': '夜勤明け', 'd|2026-12-04': '公休' });
});
test('締めた後に期間の初日へ書き足した「有)」（有休は締めた末日になる）は知らせる。初日に前からの有休の行がある時は知らせない', () => {
  const row = (d) => ({ staff_id: 'n', work_date: d, kind: 'paid', symbol: '有)', start_at: null, end_at: null }), o = (sch) => S.leaks({ months: [{ ym: '2026-12', plan: {}, rows: [row('2026-12-15')] }], staff: [{ id: 'n', group: 'night' }], schedule: sch, period: { from: '2026-12-16', to: '2027-01-15' } }).map((x) => x.why + x.dates + x.alert);
  assert.deepEqual([o([]), o([row('2026-12-15')]), o([row('2026-12-16')])], [['missing2026-12-15true'], [], []]);
});
test('前提の時間の休み（土日・国の祝日・年末年始）は公休。効く日の新しい版で決め、取り消した版・前提なし・版の前の日は出さない', () => {
  const w = (hol) => { const o = { 0: { off: true }, 6: { off: true } }; for (let i = 1; i < 6; i++) o[i] = { start: '08:30', end: '17:30', break_min: 60 }; if (hol) o.hol = { off: true }; return o; };
  const H = require('../../kintai-holiday.js'), nat = (d) => H.dayInfo(null, d).national;
  const v = [{ valid_from: '2026-12-16', week: w(true) }, { valid_from: '2026-09-16', week: w(false) }, { valid_from: '2026-12-20', week: null, voided_at: 'x' }];
  const f = (d) => S.fixedOff(v, d, nat);
  assert.deepEqual(['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-31', '2027-01-01', '2027-01-04', '2027-01-11', '2026-11-23', '2026-11-22', '2026-09-13'].map(f), [true, true, false, true, true, false, true, false, true, false]);
  assert.equal(S.fixedOff([{ valid_from: '2026-01-01', week: null }], '2026-12-20', nat), false);
  assert.equal(S.fixedOff([], '2026-12-20', nat), false);
});
test('休みの日の文字はシフト表の升にも出る（予定・有休が先・分からない日は今までどおり所定休日）', () => {
  const w = {}; new Function('window', 'document', fs.readFileSync(path.join(ROOT, 'kintai-list.js'), 'utf8'))(w, {});
  const f = w.KintaiList.shiftCell;
  assert.deepEqual([f(null, String, null, '公休'), f(null, String, null, '').text, f({ blocks: [], paidMin: 480 }, String, null, '公休').text], [{ kind: 'off', text: '公休', min: 0 }, '所定休日', '有休']);
});
