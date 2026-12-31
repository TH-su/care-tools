/* 勤怠管理（kintai-calc.js）の純関数の試験（2026-11-18 新設・凍結仕様 ~/Claude/Work/勤怠管理アプリ/ROOT.md v1）
   実行: node check/unit/kintai_calc_test.js（環境変数 KINTAI_CALC で別の版を当てられる）
   守りたいこと:
     1. 予定より早い出勤は予定の開始（6:50→7:00）、予定より遅い退勤は予定の終わり（16:10→16:00）
     2. 遅刻・早退は打刻どおり。境目（30分）以上ずれた打刻は要確認。早出・残業を認めた日は打刻どおり
     3. 夜勤（22→翌8）の実働・深夜、月末の夜勤（翌月の上がり）
     4. 退勤漏れ・出勤漏れ・打刻なし・予定なし・分割勤務・有休・取り消した打刻
     5. 法定外（変形あり/なし）・月の30分の四捨五入・36協定の警告
     6. CSV の列・従業員コードの無い人の警告・式として読まれない
     7. shift-symbols.js がシフトアプリの原本と1字も違わない（原本の無い環境は省略）
     8. 0101 月を締め日で切る: 期間の名前・期間の日だけ数える・週40時間を期間をまたいで数える・変形の日→週→総枠・
        時間の区分（重ならない4つの和が総労働・60時間超・夜勤の回数・所定日数・記号ごとの回数）。回帰の例外3つは節の頭に理由
     9. v4（2026-11-20）手で入れた有休の使用（leave_uses）: シフトの有休の行がある日は足さない・所定（予定の実働か480分）×日数・
        無い時は結果が1バイトも変わらない・締めの控え（paidDays・paidMin）に入る
    10. v6（2026-11-24）休憩の打刻（設定 breakPunch）: 鍵が無い・false の時は休憩の打刻が混じっても答えと締めの控えが1バイトも変わらない・
        数えた区間で切る・6時間ちょうど・休憩0分・区間の外・夜勤と日をまたぐ休憩・丸め・終わりの無い休憩（breakopen）・二度押し・塊をまたぐ組
   ★職員は架空（試験 甲・試験 乙）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(process.env.KINTAI_CALC || path.join(ROOT, 'kintai-calc.js'));
const Sym = require(path.join(ROOT, 'shift-symbols.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const YM = '2026-12';
const NOW = Date.parse('2027-01-10T12:00:00+09:00');
const at = (d, hm) => C.jstMs(d, +hm.split(':')[0] * 60 + +hm.split(':')[1]);
let pid = 0;
const P = (sid, kind, d, hm, extra) => Object.assign({ id: 'p' + (++pid), staff_id: sid, kind, at: new Date(at(d, hm)).toISOString(), source: 'tablet', created_at: new Date(at(d, hm)).toISOString() }, extra || {});
const STAFF = [
  { id: 'sT01', name: '試験 甲', mainDivision: '施設', empCode: '9001', employment: '正社員', active: true },
  { id: 'sT02', name: '試験 乙', mainDivision: '訪問', empCode: '', employment: 'パート', active: true }
];
const K_STAFF = [
  { staff_id: 'sT01', name: '試験 甲', office: 'facility', emp_code: '9001' },
  { staff_id: 'sT02', name: '試験 乙', office: 'visit', emp_code: null }
];
function sched(cells1, cells2, sub, next) {
  return C.buildSchedule({ ym: YM, plan: { cells: { sT01: cells1 || {}, sT02: cells2 || {} }, subCells: sub || {} }, nextPlan: next || {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } });
}
function month(schedRows, punches, days, config) {
  return C.computeMonth({ ym: YM, staff: K_STAFF, schedule: schedRows, punches, days: days || [], config: config || {}, now: NOW });
}
function dayOf(m, sid, date) { const p = m.people.find((x) => x.staff.staff_id === sid); return p && p.days.find((d) => d.date === date); }
function sumOf(m, sid) { return m.people.find((x) => x.staff.staff_id === sid).sum; }

console.log('\n— 0. シフト → 予定 —');
{
  const s = sched({ 1: '早', 2: '(22', 3: '8)', 5: '有', 6: '休' });
  const r = s.rows.filter((x) => x.staff_id === 'sT01');
  t('早 → 7:00〜16:00・休憩60分・施設', r[0].work_date === '2026-12-01' && r[0].start_at === '2026-12-01T07:00:00+09:00' && r[0].end_at === '2026-12-01T16:00:00+09:00' && r[0].break_min === 60 && r[0].office === 'facility', r[0]);
  t('(22 と翌日 8) → 22:00〜翌8:00・夜勤の休憩120分', r[1].kind === 'night' && r[1].end_at === '2026-12-03T08:00:00+09:00' && r[1].break_min === 120, r[1]);
  t('8) の日は行を作らない・休は行なし・有は paid 480分', r.length === 3 && r[2].kind === 'paid' && r[2].paid_min === 480, r.map((x) => x.kind));
  /* 2026-11-20（統合 0109）: 従業員コードの無い人は emp_code の欄を送らない（DB の今の値のまま） */
  t('名簿: 従業員コード・主事業所（従業員コードの無い人は欄を送らない）', s.staff[0].emp_code === '9001' && s.staff[0].office === 'facility' && !('emp_code' in s.staff[1]) && s.staff[1].office === 'visit');
  /* 2026-11-20 代表者の指示・統合 0108: シフトの freee の欄の A001 の形は A を抜いた4桁で送る（ほかの形は変えない） */
  const ec = (code) => C.buildSchedule({ ym: YM, plan: { cells: {} }, nextPlan: {}, staff: [{ id: 'sT09', name: '試験 丙', mainDivision: '施設', empCode: code, active: true }], symbols: Sym.DEFAULT_SYMBOLS, settings: {} }).staff[0].emp_code;
  t('名簿: 従業員コードの A001 → 0001・A12 → 0012・E02 と B0007 と 9001 と A12345 はそのまま・空は欄なし',
    ec('A001') === '0001' && ec('A12') === '0012' && ec('E02') === 'E02' && ec('B0007') === 'B0007' && ec('9001') === '9001' && ec('A12345') === 'A12345' && ec('') === undefined, [ec('A001'), ec('A12')]);
  const m = sched({ 31: '(22' }, {}, {}, { cells: { sT01: { 1: '8)' } } });
  t('月末の夜勤は翌月の1日の上がりで終わる', m.rows[0].end_at === '2027-01-01T08:00:00+09:00', m.rows[0]);
  const m2 = sched({ 31: '(21' });
  t('翌日の上がりが無い夜勤は定時の上がりで置いて警告', m2.rows[0].end_at === '2027-01-01T07:00:00+09:00' && m2.warnings.length === 1, m2.warnings);
  const v = C.buildSchedule({ ym: YM, plan: { cells: { sX: { 1: '早' }, sY: { 1: '早' }, sZ: { 1: '早' } } }, staff: [
    { id: 'sX', name: 'x', active: false }, { id: 'sY', name: 'y', status: '休職' }, { id: 'sZ', name: 'z', retireMonth: '2026-11' }], symbols: Sym.DEFAULT_SYMBOLS });
  t('在籍していない・休職・退職月の後の職員は出さない', v.rows.length === 0 && v.staff.length === 0);
  const sp = sched({ 4: '7-9 17-21' });
  t('分割勤務 7-9 17-21 は2行（休憩なし）', sp.rows.length === 2 && sp.rows.every((x) => x.break_min === 0), sp.rows);
  const sub = sched({ 7: '早' }, {}, { sT01: { '通所': { 7: '9-12' } } });
  const blocks = C.blocksOf(sub.rows);
  t('同じ日に重なる副区分の勤務は1つの塊（7-16・事業所の割合）', blocks.length === 1 && Math.abs(blocks[0].officeShare.day - 180 / 660) < 1e-9 && blocks[0].office === 'facility', blocks[0]);
  const bad = sched({ 8: '謎' });
  t('解釈できない記号は警告に出す', bad.rows.length === 0 && bad.warnings.some((w) => /解釈できない/.test(w.msg)));
}

console.log('\n— 1. 丸め（代表者の例）—');
{
  const s = sched({ 1: '早', 2: '早', 3: '早', 4: '早' }).rows;
  const m = month(s, [
    P('sT01', 'in', '2026-12-01', '6:50'), P('sT01', 'out', '2026-12-01', '16:10'),
    P('sT01', 'in', '2026-12-02', '7:20'), P('sT01', 'out', '2026-12-02', '15:30'),
    P('sT01', 'in', '2026-12-03', '6:20'), P('sT01', 'out', '2026-12-03', '16:40'),
    P('sT01', 'in', '2026-12-04', '6:20'), P('sT01', 'out', '2026-12-04', '16:40')
  ], [{ staff_id: 'sT01', work_date: '2026-12-04', early_ok: true, overtime_ok: true }]);
  const b1 = dayOf(m, 'sT01', '2026-12-01').blocks[0];
  t('6:50 出勤 → 7:00 から数える', C.jstHM(b1.countStart) === '07:00', C.jstHM(b1.countStart));
  t('16:10 退勤 → 16:00 まで数える', C.jstHM(b1.countEnd) === '16:00', C.jstHM(b1.countEnd));
  t('実働 8時間（9h−休憩1h）・残業0・要確認なし', b1.workMin === 480 && b1.overtimeMin === 0 && !b1.flags.some((f) => C.REVIEW[f]), b1);
  const b2 = dayOf(m, 'sT01', '2026-12-02').blocks[0];
  t('7:20 出勤は遅刻20分・15:30 退勤は早退30分（打刻どおり）', b2.lateMin === 20 && b2.earlyLeaveMin === 30 && b2.workMin === 490 - 60 && C.jstHM(b2.countStart) === '07:20', b2);
  const b3 = dayOf(m, 'sT01', '2026-12-03').blocks[0];
  t('40分早い出勤・40分遅い退勤は要確認（数えるのは予定どおり）', b3.flags.includes('early') && b3.flags.includes('overtime') && b3.workMin === 480, b3.flags);
  const b4 = dayOf(m, 'sT01', '2026-12-04').blocks[0];
  t('早出・残業を認めた日は打刻どおり（6:20〜16:40・残業80分）', C.jstHM(b4.countStart) === '06:20' && C.jstHM(b4.countEnd) === '16:40' && b4.overtimeMin === 80 && !b4.flags.includes('early'), b4);
  const sm = sumOf(m, 'sT01');
  t('月: 出勤4日・遅刻1回20分・早退1回30分・残業80分', sm.workDays === 4 && sm.lateCount === 1 && sm.lateMin === 20 && sm.earlyLeaveCount === 1 && sm.earlyLeaveMin === 30 && sm.overtimeMin === 80, sm);
  const m2 = month(s.slice(0, 1), [P('sT01', 'in', '2026-12-01', '6:50'), P('sT01', 'out', '2026-12-01', '16:10')], [], { earlyAlertMin: 5, overtimeAlertMin: 5 });
  t('境目を5分にすると10分のずれも要確認', dayOf(m2, 'sT01', '2026-12-01').blocks[0].flags.includes('overtime'));
}

console.log('\n— 2. 夜勤 —');
{
  const s = sched({ 10: '(22', 11: '8)', 31: '(22' }, {}, {}, { cells: { sT01: { 1: '8)' } } }).rows;
  const m = month(s, [P('sT01', 'in', '2026-12-10', '21:45'), P('sT01', 'out', '2026-12-11', '8:05'), P('sT01', 'in', '2026-12-31', '21:58'), P('sT01', 'out', '2027-01-01', '8:00')]);
  const b = dayOf(m, 'sT01', '2026-12-10').blocks[0];
  t('22:00〜翌8:00・実働8h（休憩2h）', C.jstHM(b.countStart) === '22:00' && C.jstHM(b.countEnd) === '08:00' && b.workMin === 480, b);
  t('深夜 22-5 の7h から休憩2hを引いて5h', b.nightMin === 300, b.nightMin);
  t('夜勤の日の翌日（明け）に塊は無い', !dayOf(m, 'sT01', '2026-12-11'));
  const e = dayOf(m, 'sT01', '2026-12-31');
  t('月末の夜勤は12月に数える（翌月1日の上がりで）', e && e.blocks[0].workMin === 480, e && e.blocks[0]);
  t('変形労働（既定）では夜勤8hに法定外なし', sumOf(m, 'sT01').legalOverMin === 0);
  t('深夜の計算: 21:00〜翌7:00 は 7時間', C.nightMinutes(at('2026-12-10', '21:00'), at('2026-12-11', '7:00')) === 420);
}

console.log('\n— 3. 打刻の漏れ・予定なし・分割・有休・取り消し —');
{
  const s = sched({ 1: '早', 2: '早', 3: '早', 4: '7-9 17-21', 5: '有' }).rows;
  const m = month(s, [
    P('sT01', 'in', '2026-12-01', '6:55'),
    P('sT01', 'out', '2026-12-02', '16:00'),
    P('sT01', 'in', '2026-12-04', '6:58'), P('sT01', 'out', '2026-12-04', '9:01'),
    P('sT01', 'in', '2026-12-04', '16:59'), P('sT01', 'out', '2026-12-04', '21:00'),
    P('sT01', 'in', '2026-12-06', '9:03'), P('sT01', 'out', '2026-12-06', '12:00'),
    P('sT01', 'in', '2026-12-07', '7:00', { voided_at: '2026-12-07T10:00:00+09:00' })
  ]);
  t('出勤だけの日は「退勤の打刻がありません」で実働0', dayOf(m, 'sT01', '2026-12-01').blocks[0].flags.includes('missing_out') && dayOf(m, 'sT01', '2026-12-01').workMin === 0);
  t('退勤だけの日は「出勤の打刻がありません」', dayOf(m, 'sT01', '2026-12-02').blocks[0].flags.includes('missing_in'));
  t('予定があって打刻が無い過ぎた日は「打刻なし」', dayOf(m, 'sT01', '2026-12-03').blocks[0].flags.includes('no_punch'));
  const d4 = dayOf(m, 'sT01', '2026-12-04');
  t('分割勤務は塊2つ・2h＋4h', d4.blocks.length === 2 && d4.blocks[0].workMin === 120 && d4.blocks[1].workMin === 240, d4.blocks.map((b) => b.workMin));
  t('有休の日は paid 480分・有休日数1', dayOf(m, 'sT01', '2026-12-05').paidMin === 480 && sumOf(m, 'sT01').paidDays === 1);
  const d6 = dayOf(m, 'sT01', '2026-12-06');
  t('予定の無い日の打刻は「予定の無い勤務」で打刻どおり3h（休憩なし）', d6.blocks[0].flags.includes('no_schedule') && d6.workMin === 177, d6.workMin);
  t('取り消した打刻は数えない', !dayOf(m, 'sT01', '2026-12-07'));
  t('打刻なし日数1・要確認は数える', sumOf(m, 'sT01').noPunchDays === 1 && sumOf(m, 'sT01').reviewCount >= 4, sumOf(m, 'sT01'));
  const f = month([], [P('sT01', 'in', '2026-12-08', '7:00'), P('sT01', 'in', '2026-12-08', '7:30'), P('sT01', 'out', '2026-12-08', '16:00')]);
  t('10分を超えて離れた二重の出勤は前の方を退勤漏れにし、後の方と退勤を組む', dayOf(f, 'sT01', '2026-12-08').blocks.length === 2);
  const g = month([], [P('sT01', 'in', '2026-12-08', '7:00'), P('sT01', 'out', '2026-12-09', '9:00')]);
  t('24時間を超える出勤と退勤は組まない', dayOf(g, 'sT01', '2026-12-08').blocks[0].flags.includes('missing_out') && dayOf(g, 'sT01', '2026-12-09').blocks[0].flags.includes('missing_in'));
  const o = month(sched({ 9: '早' }).rows, [P('sT01', 'in', '2026-12-09', '7:00', { source: 'offline' }), P('sT01', 'out', '2026-12-09', '16:00', { source: 'office' })]);
  t('通信できない時の打刻・事務所が足した打刻に印', dayOf(o, 'sT01', '2026-12-09').blocks[0].flags.includes('offline') && dayOf(o, 'sT01', '2026-12-09').blocks[0].flags.includes('office'));
  const brk = month(sched({ 9: '早' }).rows, [P('sT01', 'in', '2026-12-09', '7:00'), P('sT01', 'out', '2026-12-09', '16:00')], [{ staff_id: 'sT01', work_date: '2026-12-09', break_min: 45 }]);
  t('休憩を直した日は直した分（45分）', dayOf(brk, 'sT01', '2026-12-09').blocks[0].breakMin === 45 && dayOf(brk, 'sT01', '2026-12-09').workMin === 495);
  const short = month(sched({ 9: '早' }).rows, [P('sT01', 'in', '2026-12-09', '7:00'), P('sT01', 'out', '2026-12-09', '11:00')]);
  t('早退で6時間未満になった昼の勤務は休憩0', dayOf(short, 'sT01', '2026-12-09').blocks[0].breakMin === 0 && dayOf(short, 'sT01', '2026-12-09').workMin === 240);
  const ghost = month([], [P('sZZ', 'in', '2026-12-09', '7:00'), P('sZZ', 'out', '2026-12-09', '16:00')]);
  t('名簿に無い人の打刻も落とさず警告', ghost.people.some((p) => p.staff.staff_id === 'sZZ' && p.sum.warnings.length));
  const lock = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: sched({ 9: '早' }).rows, punches: [P('sT01', 'in', '2026-12-09', '7:00'), P('sT01', 'out', '2026-12-09', '16:00', { created_at: '2027-01-05T09:00:00+09:00' })], now: NOW, lockedAt: '2027-01-03T09:00:00+09:00' });
  t('締めた後に足された打刻に印', dayOf(lock, 'sT01', '2026-12-09').blocks[0].flags.includes('after_lock'));
}

console.log('\n— 4. 法定外・月の端数・警告 —');
{
  const s = sched({ 1: '7-18' }).rows;   /* 拘束11h・休憩1h・実働10h */
  const ps = [P('sT01', 'in', '2026-12-01', '7:00'), P('sT01', 'out', '2026-12-01', '18:00')];
  t('変形あり: 予定の実働10hは法定外0', sumOf(month(s, ps), 'sT01').legalOverMin === 0);
  t('変形なし: 8h を超えた2hが法定外', sumOf(month(s, ps, [], { variableMonth: false }), 'sT01').legalOverMin === 120);
  t('30分の四捨五入: 89分→60分・90分→120分', C.round30(89) === 60 && C.round30(90) === 120 && C.round30(29) === 0);
  const many = [];
  const cells = {};
  for (let d = 1; d <= 23; d++) { cells[d] = '早'; many.push(P('sT01', 'in', C.iso(at('2026-12-' + String(d).padStart(2, '0'), '7:00')).slice(0, 10), '7:00')); many.push(P('sT01', 'out', '2026-12-' + String(d).padStart(2, '0'), '18:00')); }
  const mm = month(sched(cells).rows, many, Object.keys(cells).map((d) => ({ staff_id: 'sT01', work_date: '2026-12-' + String(d).padStart(2, '0'), overtime_ok: true })));
  /* 日の法定外 23×2h＋月の枠（40h×31÷7＝10628分）を超えた分（23×10h−46h＝11040分 → 412分） */
  t('月の法定外（日の分＋変形の月の枠を超えた分）が45h以上で36協定の警告', sumOf(mm, 'sT01').legalOverMin === 23 * 120 + 412 && sumOf(mm, 'sT01').warnings.some((w) => /36協定/.test(w)), sumOf(mm, 'sT01').legalOverMin);
  const bad = C.fillConfig({ breakH: -3, earlyAlertMin: 'x', variableMonth: 'yes', csvTime: 'zz' });
  t('壊れた設定は既定へ戻す', bad.breakH === 1 && bad.earlyAlertMin === 30 && bad.variableMonth === true && bad.csvTime === 'hmm');
}

console.log('\n— 4b. 反証レビュー（2026-11-18）の指摘の再発防止 —');
{
  const H = sched({ 1: '早', 2: '(22', 3: '8)', 4: '早', 5: '13-22', 6: '9-12', 8: '早', 9: '早' }).rows;
  const m = month(H, [
    P('sT01', 'in', '2026-12-01', '7:00'), P('sT01', 'out', '2026-12-01', '12:00'), P('sT01', 'in', '2026-12-01', '13:00'), P('sT01', 'out', '2026-12-01', '16:00'),
    P('sT01', 'in', '2026-12-02', '21:55'), P('sT01', 'out', '2026-12-03', '0:30'),
    P('sT01', 'in', '2026-12-04', '7:00'), P('sT01', 'out', '2026-12-04', '13:00'),
    P('sT01', 'in', '2026-12-05', '12:55'), P('sT01', 'out', '2026-12-06', '12:00'),
    P('sT01', 'in', '2026-12-08', '7:00'), P('sT01', 'in', '2026-12-08', '7:02'), P('sT01', 'out', '2026-12-08', '16:00'),
    { id: 'sec', staff_id: 'sT01', kind: 'in', at: '2026-12-09T07:00:30+09:00', source: 'tablet' }, P('sT01', 'out', '2026-12-09', '16:00')
  ]);
  const d1 = dayOf(m, 'sT01', '2026-12-01').blocks[0];
  t('指摘1: 昼休みを打刻した日は休憩を二重に引かない（実働8h）', d1.workMin === 480 && d1.breakMin === 0, d1);
  const d2 = dayOf(m, 'sT01', '2026-12-02').blocks[0];
  t('指摘2: 夜勤を2時間半で帰った日は休憩を引かない（実働2.5h・深夜2.5h）', d2.workMin === 150 && d2.nightMin === 150, d2);
  t('指摘14: ちょうど6時間は休憩を引かない', dayOf(m, 'sT01', '2026-12-04').blocks[0].workMin === 360);
  t('指摘5: 遅番の退勤漏れと翌日の出勤漏れを1組にしない', dayOf(m, 'sT01', '2026-12-05').blocks[0].flags.includes('missing_out') && dayOf(m, 'sT01', '2026-12-06').blocks[0].flags.includes('missing_in'), [dayOf(m, 'sT01', '2026-12-05').blocks[0].flags, dayOf(m, 'sT01', '2026-12-06').blocks[0].flags]);
  const d8 = dayOf(m, 'sT01', '2026-12-08').blocks[0];
  t('指摘6: 10分以内の二度押しの出勤は1つ（遅刻0・実働8h）', d8.lateMin === 0 && d8.workMin === 480 && !d8.flags.includes('missing_out'), d8);
  const d9 = dayOf(m, 'sT01', '2026-12-09').blocks[0];
  t('指摘7: 秒は数えない（7:00:30 は遅刻にしない）', d9.lateMin === 0 && !d9.flags.includes('late'), d9.flags);
  const j = C.blocksOf(sched({ 10: '7-12' }, {}, { sT01: { '通所': { 10: '12-17' } } }).rows, C.fillConfig({}));
  t('指摘8: 5h＋5h の接する勤務は塊の拘束10hで休憩60分', j[0].breakMin === 60 && j[0].schedWork === 540, j[0]);
  const k = C.blocksOf(sched({ 10: '7-13' }, {}, { sT01: { '通所': { 10: '13-19' } } }).rows, C.fillConfig({}));
  t('指摘8: 6h＋6h は休憩120分にしない（60分）', k[0].breakMin === 60, k[0].breakMin);
  const o = month(sched({ 11: '9-18' }, {}, { sT01: { '通所': { 11: '7-9' } } }).rows, [P('sT01', 'in', '2026-12-11', '7:00'), P('sT01', 'out', '2026-12-11', '18:00')]);
  t('指摘9: 塊の事業所は主区分（施設）', dayOf(o, 'sT01', '2026-12-11').blocks[0].office === 'facility');
  t('指摘10: 予定なしの丸め単位は設定できない（1分固定）', C.fillConfig({ noScheduleUnit: 15 }).noScheduleUnit === 1);
  const w = [];
  for (let d = 6; d <= 11; d++) { const ds = '2026-12-' + String(d).padStart(2, '0'); w.push(P('sT01', 'in', ds, '9:00'), P('sT01', 'out', ds, '17:00'));   /* 拘束8h−休憩1h＝実働7h */ }
  t('指摘11: 変形なしで週6日×7h（日曜始まり）は週40hを超えた2hが法定外', sumOf(month([], w, [], { variableMonth: false }), 'sT01').legalOverMin === 120, sumOf(month([], w, [], { variableMonth: false }), 'sT01').legalOverMin);
  const r30 = month(sched({ 12: '早' }).rows, [P('sT01', 'in', '2026-12-12', '7:00'), P('sT01', 'out', '2026-12-12', '16:40')], [{ staff_id: 'sT01', work_date: '2026-12-12', overtime_ok: true }], { monthRound30: true });
  const s30 = sumOf(r30, 'sT01');
  t('指摘12: 30分の四捨五入でも 所定内＋残業＝総労働', s30.schedInMin + s30.overtimeMin === s30.workMin, s30);
  const sp = month(sched({ 13: '7-9 17-21' }).rows, [P('sT01', 'in', '2026-12-13', '17:00'), P('sT01', 'out', '2026-12-13', '21:00')], [{ staff_id: 'sT01', work_date: '2026-12-13', break_min: 30 }]);
  t('指摘13: 分割勤務で前の塊に打刻が無くても、直した休憩は打刻のある塊に当たる', dayOf(sp, 'sT01', '2026-12-13').workMin === 210, dayOf(sp, 'sT01', '2026-12-13').blocks.map((b) => [b.breakMin, b.workMin]));
  const rv = month(sched({ 14: '早' }).rows, [P('sT01', 'in', '2026-12-14', '6:20', { source: 'offline' }), P('sT01', 'in', '2026-12-14', '6:25'), P('sT01', 'out', '2026-12-14', '16:40')]);
  t('指摘15: 要確認は勤務ごとに1件（印の数で数えない）', sumOf(rv, 'sT01').reviewCount === 1, sumOf(rv, 'sT01').reviewCount);
  const mi = month([], [P('sT01', 'in', '2026-12-03', '7:00')]);
  const cs = C.buildCsv(mi);
  t('指摘3・4: 出勤だけの人も集計と日ごとの CSV に出る', cs.summary.split('\r\n')[1].startsWith('9001,') && /退勤の打刻がありません/.test(cs.daily), cs);
}

console.log('\n— 5. CSV —');
{
  const s = sched({ 1: '早', 5: '有' }, { 1: '早' }).rows;
  const m = month(s, [P('sT01', 'in', '2026-12-01', '6:50'), P('sT01', 'out', '2026-12-01', '16:10'), P('sT02', 'in', '2026-12-01', '7:00'), P('sT02', 'out', '2026-12-01', '16:00')]);
  const csv = C.buildCsv(m, { nameOf: (d) => d + '事業所' });
  const sl = csv.summary.split('\r\n');
  t('集計の見出し', sl[0] === C.SUMMARY_HEAD.join(','), sl[0]);
  t('集計の行（コード・出勤1日・有休1日・総労働8:00）', sl[1].startsWith('9001,試験 甲,施設事業所,1,1,8:00,8:00,0:00,0:00,0:00,0,0:00,0,0:00,0,0'), sl[1]);
  t('従業員コードの無い人は出さずに警告', sl.length === 3 && csv.warnings.length === 1 && /試験 乙/.test(csv.warnings[0]), csv.warnings);
  const dl = csv.daily.split('\r\n');
  t('日ごとの行（数えた時刻 07:00〜16:00・休憩60・実働8:00）', dl[1] === '9001,2026-12-01,07:00,16:00,60,8:00,0:00,施設事業所,早,', dl[1]);
  t('有休の日の行', /^9001,2026-12-05,,,0,0:00,0:00,,有,有休 8:00$/.test(dl[2]), dl[2]);
  const dec = C.buildCsv(C.computeMonth({ ym: YM, staff: K_STAFF, schedule: s, punches: [P('sT01', 'in', '2026-12-01', '7:00'), P('sT01', 'out', '2026-12-01', '16:00')], config: { csvTime: 'dec' }, now: NOW }));
  t('時間を10進（8.00）で書ける', dec.summary.split('\r\n')[1].indexOf(',8.00,') > 0);
  t('式として読まれる文字の頭に引用符・カンマは囲む', C.csvCell('=1+1') === "'=1+1" && C.csvCell('a,b') === '"a,b"' && C.csvCell('-5') === "'-5");
  const sj = C.encodeSjis('9001,試験 甲,髙\r\n');
  t('Shift_JIS に変える（「試」は 0x8E 0x8E）', sj.bytes[5] === 0x8E && sj.bytes[6] === 0x8E && sj.unknown.length === 0, Array.from(sj.bytes.slice(0, 8)));
  t('Shift_JIS に無い文字は ? にして知らせる', C.encodeSjis('a😀').unknown.length === 1);
  const snap = C.snapshotOf(m);
  t('締めの凍結に氏名を入れない', JSON.stringify(snap).indexOf('試験') < 0 && snap.rows.length === 2);
}

console.log('\n— 5b. 夜勤を有給で休む書き方「(」「有)」（代表者の決定 2026-12-01: 有給は明けの日に1日・入りの「(」は数えない） —');
{
  const r = C.buildSchedule({ ym: YM, plan: { cells: { sT01: { '4': '(', '5': '有)(', '6': '有)', '20': '(', '21': '有)(21', '22': '7)' } } }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } });
  const mine = r.rows.filter(x => x.staff_id === 'sT01');
  const sig = mine.map(x => x.work_date.slice(-2) + x.kind).join(',');
  t('入りの「(」の日は何も作らず、明けの「有)」の日に有給を1日', sig === '05paid,06paid,21paid,21night', sig);
  const n21 = mine.filter(x => x.kind === 'night')[0];
  t('「有)(21」の夜勤入りは21時から翌日の明け「7)」まで', !!n21 && n21.start_at.indexOf('T21:00') > 0 && n21.end_at.indexOf('T07:00') > 0);
  t('読めない記号の知らせを出さない', r.warnings.filter(w => w.staff_id === 'sT01').length === 0, r.warnings);
  /* 夜勤専従は入りの日に有休（本人指示 2026-12-31）。日勤の人は上のとおり明けの日のまま */
  {
    const nb = (cells, next, sub, nsub) => C.buildSchedule({ ym: YM, plan: { cells: { n1: cells }, subCells: sub ? { n1: sub } : {} }, nextPlan: { cells: { n1: next || {} }, subCells: nsub ? { n1: nsub } : {} },
      staff: [{ id: 'n1', name: '試験 夜', group: 'night', mainDivision: '施設' }], symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } }).rows;
    const sg = rows => rows.map(x => x.work_date.slice(-2) + x.kind).join(',');
    t('夜勤専従: 「(」「有)(」「有)」は入りの日に有休・「有)(21」の夜勤はそのまま', sg(nb({ '4': '(', '5': '有)(', '6': '有)', '20': '(', '21': '有)(21', '22': '7)' })) === '04paid,05paid,20paid,21night');
    t('夜勤専従: 「7)(」の日に有休・区分の行が分かれても1つ', sg(nb({ '27': '7)(', '28': '有)' })) === '27paid' && sg(nb({ '14': '(' }, null, { '訪問': { '15': '有)' } })) === '14paid');
    t('夜勤専従: 月末の入りは翌月の「有)」を読んで末日に、翌月の1日には作らない（別の区分の行でも）', sg(nb({ '31': '(' }, { '1': '有)(21' })) === '31paid' && sg(nb({ '31': '(' }, null, null, { '訪問': { '1': '有)' } })) === '31paid' && sg(nb({ '1': '有)(21', '2': '7)' })) === '01night');
    t('夜勤専従: 前の日に夜勤や別の有休がある二重の書き方は動かさない', sg(nb({ '20': '(21', '21': '有)' })) === '20night,21paid' && sg(nb({ '20': '有', '21': '有)' })) === '20paid,21paid' && sg(nb({ '19': '(21', '20': '有)(', '21': '有)' })) === '19night,20paid,21paid');
    {
      const two = (dec, jan) => { const B = (ym, plan, x) => sg(C.buildSchedule(Object.assign({ ym, plan: { cells: { n1: plan } }, staff: [{ id: 'n1', name: '試験 夜', group: 'night' }], symbols: Sym.DEFAULT_SYMBOLS, settings: {} }, x)).rows);
        return B('2026-12', dec, { nextPlan: { cells: { n1: jan } } }) + '/' + B('2027-01', jan, { prevPlan: { cells: { n1: dec } } }); };
      t('夜勤専従: 月をまたぐ二重の書き方も動かさない・ふつうの書き方は末日に1つだけ（両方の月で同じ決め方）',
        two({ '31': '(21' }, { '1': '有)' }) === '31night/01paid' && two({ '31': '有' }, { '1': '有)' }) === '31paid/01paid' && two({ '30': '(21', '31': '有)(' }, { '1': '有)' }) === '30night,31paid/01paid' && two({ '30': '(', '31': '有)(' }, { '1': '有)' }) === '30paid,31paid/' && two({ '31': '(' }, { '1': '有)' }) === '31paid/',
        [two({ '31': '(21' }, { '1': '有)' }), two({ '30': '(', '31': '有)(' }, { '1': '有)' })]);
      t('夜勤専従: 前の月の予定が無い時は1日のまま（落とさない）', sg(C.buildSchedule({ ym: YM, plan: { cells: { n1: { '1': '有)' } } }, prevPlan: null, staff: [{ id: 'n1', name: 'x', group: 'night' }], symbols: Sym.DEFAULT_SYMBOLS, settings: {} }).rows) === '01paid');
    }
    t('夜勤専従: ふつうの「有」「7)(有」はその日のまま', sg(nb({ '9': '有', '12': '7)(有' })) === '09paid,12paid');
    const sm = C.computeMonth({ ym: YM, staff: [{ staff_id: 'n1', name: '試験 夜', office: 'facility' }], schedule: nb({ '20': '(', '21': '有)(21', '22': '7)', '27': '7)(', '28': '有)' }), punches: [], days: [], config: {}, now: Date.parse('2027-01-10T12:00:00+09:00') }).people[0].sum;
    t('夜勤専従: 有休の日数と時間は変わらない（2回＝2日・16時間）', sm.paidDays === 2 && sm.paidMin === 960 && sm.paidNoSchedDays === 2, sm);
  }
  /* 月の集計: 「有)(21」の日の有休は、同じマスの夜勤入りの予定を所定に入れず1日（反証レビュー 2026-12-01: 0.5日に落ちていた） */
  const NOW5 = Date.parse('2027-01-10T12:00:00+09:00');
  const at5 = (d, hm) => new Date(C.jstMs(d, +hm.split(':')[0] * 60 + +hm.split(':')[1])).toISOString();
  const P5 = (id, k, d, hm) => ({ id, staff_id: 'sT01', kind: k, at: at5(d, hm), source: 'tablet', created_at: at5(d, hm) });
  const K5 = [{ staff_id: 'sT01', name: '試験 甲', office: 'facility', emp_code: '9001' }];
  const r21 = C.buildSchedule({ ym: YM, plan: { cells: { sT01: { '20': '(', '21': '有)(21', '22': '7)' } } }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } }).rows.filter(x => x.staff_id === 'sT01');
  for (const punches of [[], [P5('a', 'in', '2026-12-21', '21:00'), P5('b', 'out', '2026-12-22', '07:00')]]) {
    const pm = C.computeMonth({ ym: YM, staff: K5, schedule: r21, punches, days: [], config: {}, now: NOW5 }).people[0];
    t('「有)(21」の有休は1日（打刻' + (punches.length ? 'あり' : 'なし') + '）', pm.sum.paidDays === 1, pm.sum.paidDays);
    if (punches.length) t('「有)(21」の記号の回数は1回（有休と夜勤で2回にしない）', pm.sum.counts['有)(21'] === 1, pm.sum.counts);
  }
  /* 本人指示 2026-12-10: 予定の休憩は拘束が6時間を超える時だけ・夜勤の所定は定時の上がりまで（休憩2時間で実質8時間） */
  {
    const bs = cells => C.buildSchedule({ ym: YM, plan: { cells: { sT01: cells } }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } });
    const w6 = bs({ '3': '9-15', '4': '9-16' }).rows.filter(x => x.staff_id === 'sT01');
    t('拘束ちょうど6時間の予定は休憩0（6時間を超える時だけ引く）', w6[0].break_min === 0, w6[0]);
    t('拘束7時間の予定は休憩60分', w6[1].break_min === 60, w6[1]);
    const w6m = C.computeMonth({ ym: YM, staff: K5, schedule: w6.slice(0, 1), punches: [P5('a', 'in', '2026-12-03', '09:00'), P5('b', 'out', '2026-12-03', '15:00')], days: [], config: {}, now: NOW5 }).people[0].sum;
    t('9-15 を予定どおり働いた日は残業0', w6m.overtimeMin === 0 && w6m.workMin === 360, w6m);
    const lt = C.buildSchedule({ ym: YM, plan: { cells: { sT01: { '20': '(', '21': '有)(21', '22': '8)' } } }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } });
    const ltn = lt.rows.filter(x => x.staff_id === 'sT01' && x.kind === 'night')[0];
    t('「有)(21」→「8)」も予定は 7:00 まで・有給の行は残る', !!ltn && ltn.end_at.indexOf('T07:00') > 0 && lt.rows.some(x => x.kind === 'paid' && x.work_date.slice(-2) === '21'), lt.rows);
    const xm = C.buildSchedule({ ym: YM, plan: { cells: { sT01: { '31': '(21' } } }, nextPlan: { cells: { sT01: { '1': '8)' } } }, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } });
    const xn = xm.rows.filter(x => x.kind === 'night')[0];
    t('月末の「(21」→翌月「8)」も予定は 7:00 まで・知らせを出す', !!xn && xn.end_at.indexOf('T07:00') > 0 && xm.warnings.some(w => /定時より遅い/.test(w.msg)), xm);
    const nr = bs({ '10': '(21', '11': '8)' });
    const nn = nr.rows.filter(x => x.staff_id === 'sT01' && x.kind === 'night')[0];
    t('「(21」→「8)」の予定は定時の上がり 7:00 まで（休憩2時間で実働8時間）', !!nn && nn.end_at.indexOf('T07:00') > 0 && nn.break_min === 120, nn);
    t('定時より遅い上がりは知らせを出す', nr.warnings.some(w => /定時より遅い/.test(w.msg)), nr.warnings);
    const n7 = bs({ '10': '(21', '11': '7)' });
    t('定時どおりの上がりは知らせを出さない', !n7.warnings.some(w => /定時より遅い/.test(w.msg)), n7.warnings);
  }
  /* 反証レビュー2: 前からの書き方の数え方は変えない・日給の有休を落とさない */
  const mOf = (cells, punches) => C.computeMonth({ ym: YM, staff: K5, schedule: C.buildSchedule({ ym: YM, plan: { cells: { sT01: cells } }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } }).rows.filter(x => x.staff_id === 'sT01'), punches: punches || [], days: [], config: {}, now: NOW5 }).people[0].sum;
  const pN = [P5('a', 'in', '2026-12-21', '21:00'), P5('b', 'out', '2026-12-22', '07:00')];
  const sOld = mOf({ '21': '有 (21', '22': '8)' }, pN);
  t('「有 (21」は今までどおり 0.5日・記号は2回', sOld.paidDays === 0.5 && sOld.counts['有(21'] === 2, [sOld.paidDays, sOld.counts]);
  const sDay = mOf({ '10': '日1 有' }, [P5('c', 'in', '2026-12-10', '08:00'), P5('d', 'out', '2026-12-10', '17:00')]);
  t('「日1 有」の記号は今までどおり2回', sDay.counts['日1有'] === 2, sDay.counts);
  const sNew = mOf({ '20': '(', '21': '有)(21', '22': '8)' }, pN);
  t('「有)(21」の日に夜勤を打刻しても、働いていない日の有休（日給）と予定の無い日の有休（時給）に1日', sNew.paidOffDays === 1 && sNew.paidNoSchedDays === 1, [sNew.paidOffDays, sNew.paidNoSchedDays]);
  const wSub = C.buildSchedule({ ym: YM, plan: { cells: { sT01: { '20': '(' } }, subCells: { sT01: { '訪問': { '21': '有)' } } } }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: {} }).warnings.filter(w => w.staff_id === 'sT01' && /翌日/.test(w.msg));
  t('「(」と「有)」が別の区分の行でも誤って知らせない', wSub.length === 0, wSub);
  const wEnd = C.buildSchedule({ ym: YM, plan: { cells: { sT01: { '31': '(' } } }, nextPlan: { cells: { sT01: {} } }, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: {} }).warnings.filter(w => w.staff_id === 'sT01' && /翌日/.test(w.msg));
  t('末日の「(」は翌月を確かめない（シフトアプリとそろえる）', wEnd.length === 0, wEnd);
  const wOf = (cells) => C.buildSchedule({ ym: YM, plan: { cells: { sT01: cells } }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: {} }).warnings.filter(w => w.staff_id === 'sT01').map(w => w.date.slice(-2) + w.msg);
  t('「(」の翌日が「有)」でない時は入りの日に知らせる', wOf({ '20': '(', '21': '7)' }).some(m => m.indexOf('20「(」の翌日') === 0), wOf({ '20': '(', '21': '7)' }));
  t('「有)」の前日に夜勤入りがある時は知らせる（二重）', wOf({ '20': '(21', '21': '有)' }).some(m => m.indexOf('21前日に夜勤入り') === 0), wOf({ '20': '(21', '21': '有)' }));
}

console.log('\n— 6. 記号パーサの写しが原本と同じ —');
{
  const orig = path.join(process.env.HOME || '', 'Claude', 'Projects', 'シフト作成・管理アプリ', 'src', 'logic', 'symbols.js');
  if (fs.existsSync(orig)) t('shift-symbols.js はシフトアプリの symbols.js と1字も違わない', fs.readFileSync(orig, 'utf8') === fs.readFileSync(path.join(ROOT, 'shift-symbols.js'), 'utf8'));
  else console.log('  ⏸ 省略（シフトアプリの原本が無い環境）');
  t('番号の形（4〜6桁の数字）', C.isCode('1234') && C.isCode('123456') && !C.isCode('123') && !C.isCode('12a4') && !C.isCode(1234));
}

console.log('\n— 7. v2（2026-11-19 凍結仕様 ROOT-v2-polish.md の B）—');
{
  const monthAt = (now, schedRows, punches, days, config) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: schedRows, punches, days: days || [], config: config || {}, now });
  const blk = (m, date, i) => dayOf(m, 'sT01', date).blocks[i || 0];
  const S15 = sched({ 15: '早' }).rows;
  const in15 = [P('sT01', 'in', '2026-12-15', '7:00')];

  /* B-1 勤務中 */
  const w1 = monthAt(at('2026-12-15', '16:29'), S15, in15);
  t('B1: 予定の終わり＋猶予30分より前（16:29）は勤務中・退勤漏れにしない・要確認0', blk(w1, '2026-12-15').working === true && blk(w1, '2026-12-15').flags.includes('working') && !blk(w1, '2026-12-15').flags.includes('missing_out') && sumOf(w1, 'sT01').reviewCount === 0, blk(w1, '2026-12-15').flags);
  const w2 = monthAt(at('2026-12-15', '16:30'), S15, in15);
  t('B1: 猶予ちょうど（16:30）は退勤漏れ・要確認1', blk(w2, '2026-12-15').working === false && blk(w2, '2026-12-15').flags.includes('missing_out') && sumOf(w2, 'sT01').reviewCount === 1, blk(w2, '2026-12-15').flags);
  const w3 = monthAt(at('2026-12-15', '16:31'), S15, in15);
  t('B1: 猶予を1分超（16:31）も退勤漏れ', blk(w3, '2026-12-15').flags.includes('missing_out') && !blk(w3, '2026-12-15').working);
  const w4 = monthAt(at('2026-12-15', '16:40'), S15, in15, [], { overtimeAlertMin: 60 });
  t('B1: 猶予は設定 overtimeAlertMin（60分なら 16:40 も勤務中）', blk(w4, '2026-12-15').working === true);
  const ns = [P('sT01', 'in', '2026-12-16', '9:00')];
  const w5 = monthAt(at('2026-12-17', '0:59'), [], ns);
  t('B1: 予定の無い日は出勤から16時間より前（15:59後）は勤務中', blk(w5, '2026-12-16').working === true && !blk(w5, '2026-12-16').flags.includes('missing_out'), blk(w5, '2026-12-16').flags);
  const w6 = monthAt(at('2026-12-17', '1:00'), [], ns);
  t('B1: 予定の無い日は出勤からちょうど16時間で退勤漏れ', blk(w6, '2026-12-16').flags.includes('missing_out') && !blk(w6, '2026-12-16').working);
  const w7 = monthAt(at('2026-12-15', '10:00'), S15, [P('sT01', 'in', '2026-12-15', '7:00'), P('sT01', 'in', '2026-12-15', '8:00')]);
  t('B1: 前の離れた出勤は退勤漏れのまま・最後の出勤だけ勤務中', blk(w7, '2026-12-15').flags.includes('missing_out') && blk(w7, '2026-12-15').working === true, blk(w7, '2026-12-15').flags);
  const w8 = monthAt(at('2026-12-15', '14:00'), S15, [P('sT01', 'in', '2026-12-15', '7:00'), P('sT01', 'out', '2026-12-15', '12:00'), P('sT01', 'in', '2026-12-15', '13:00')]);
  t('B1: 昼休みを打刻して戻った後も勤務中（早退にしない・午前の5hは数える）', blk(w8, '2026-12-15').working && !blk(w8, '2026-12-15').flags.includes('early_leave') && blk(w8, '2026-12-15').earlyLeaveMin === 0 && blk(w8, '2026-12-15').workMin === 300, blk(w8, '2026-12-15'));
  const NS = sched({ 20: '(22', 21: '8)' }).rows;
  const w9 = monthAt(at('2026-12-21', '3:00'), NS, [P('sT01', 'in', '2026-12-20', '21:55')]);
  t('B1: 夜勤の途中（翌3:00）は勤務中', blk(w9, '2026-12-20').working === true && !blk(w9, '2026-12-20').flags.includes('missing_out'));
  const w10 = monthAt(at('2026-12-21', '8:30'), NS, [P('sT01', 'in', '2026-12-20', '21:55')]);
  t('B1: 夜勤の上がり8:00＋猶予30分ちょうどで退勤漏れ', blk(w10, '2026-12-20').flags.includes('missing_out') && !blk(w10, '2026-12-20').working);

  /* B-2 未出勤 */
  const n1 = monthAt(at('2026-12-15', '7:15'), S15, []);
  t('B2: 予定の開始＋15分ちょうど（7:15）はまだ印なし', blk(n1, '2026-12-15').flags.length === 0, blk(n1, '2026-12-15').flags);
  const n2 = monthAt(at('2026-12-15', '7:16'), S15, []);
  t('B2: 予定の開始＋15分を1分超（7:16）は not_in_yet・要確認に数えない', blk(n2, '2026-12-15').flags.join() === 'not_in_yet' && sumOf(n2, 'sT01').reviewCount === 0 && sumOf(n2, 'sT01').noPunchDays === 0);
  const n3 = monthAt(at('2026-12-15', '16:00'), S15, []);
  t('B2: 予定の終わりちょうど（16:00）はまだ not_in_yet', blk(n3, '2026-12-15').flags.join() === 'not_in_yet');
  const n4 = monthAt(at('2026-12-15', '16:01'), S15, []);
  t('B2: 予定の終わりを過ぎたら従来どおり no_punch（要確認）', blk(n4, '2026-12-15').flags.join() === 'no_punch' && sumOf(n4, 'sT01').reviewCount === 1);
  t('B2: 猶予は固定15分（定数）', C.NOT_IN_GRACE_MIN === 15 && C.fillConfig({ NOT_IN_GRACE_MIN: 60 }).NOT_IN_GRACE_MIN === undefined);

  /* B-3 day_mark */
  const S16 = sched({ 16: '早', 17: '早', 18: '早' }).rows;
  const dm = month(S16, [P('sT01', 'in', '2026-12-16', '6:20'), P('sT01', 'out', '2026-12-16', '16:00')],
    [{ staff_id: 'sT01', work_date: '2026-12-16', day_mark: 'checked' }, { staff_id: 'sT01', work_date: '2026-12-17', day_mark: 'absent' }]);
  const c16 = blk(dm, '2026-12-16');
  t('B3: checked の日は印（早出）を残して checked:true・要確認に数えない', c16.checked === true && c16.flags.includes('early') && c16.flags.includes('checked'), c16.flags);
  const a17 = blk(dm, '2026-12-17');
  t('B3: absent の日は no_punch を absent に変える', a17.absent === true && a17.flags.join() === 'absent', a17.flags);
  const sdm = sumOf(dm, 'sT01');
  t('B3: 要確認は18日の打刻なしの1件だけ・欠勤1日・打刻なし1日', sdm.reviewCount === 1 && sdm.absentDays === 1 && sdm.noPunchDays === 1, sdm);
  t('B3: 日に印の値（mark）と欠勤（absent）', dayOf(dm, 'sT01', '2026-12-17').mark === 'absent' && dayOf(dm, 'sT01', '2026-12-17').absent === true && dayOf(dm, 'sT01', '2026-12-16').mark === 'checked');
  const dm2 = monthAt(at('2026-12-15', '9:00'), S15, [], [{ staff_id: 'sT01', work_date: '2026-12-15', day_mark: 'absent' }]);
  t('B3: 当日の未出勤も absent の日は欠勤', blk(dm2, '2026-12-15').flags.join() === 'absent' && sumOf(dm2, 'sT01').absentDays === 1);
  const dm3 = month(S16.slice(0, 1), [P('sT01', 'in', '2026-12-16', '7:00'), P('sT01', 'out', '2026-12-16', '16:00')], [{ staff_id: 'sT01', work_date: '2026-12-16', day_mark: 'absent' }]);
  t('B3: 打刻のある日に absent が付いていても実働は消さない（欠勤に数えない）', blk(dm3, '2026-12-16').workMin === 480 && sumOf(dm3, 'sT01').absentDays === 0);
  const dm4 = month(sched({ 13: '7-9 17-21' }).rows, [P('sT01', 'in', '2026-12-13', '17:00'), P('sT01', 'out', '2026-12-13', '21:00')], [{ staff_id: 'sT01', work_date: '2026-12-13', break_min: 30, day_mark: 'checked' }]);
  t('B3: 休憩を直した分割勤務の日も、両方の塊に checked が届く', dayOf(dm4, 'sT01', '2026-12-13').blocks.every((b) => b.checked) && sumOf(dm4, 'sT01').reviewCount === 0, dayOf(dm4, 'sT01', '2026-12-13').blocks.map((b) => b.flags));

  /* B-4 部分承認 */
  const pa = (d, extra) => month(sched({ 15: '早' }).rows, [P('sT01', 'in', '2026-12-15', d[0]), P('sT01', 'out', '2026-12-15', d[1])], [Object.assign({ staff_id: 'sT01', work_date: '2026-12-15' }, extra)]);
  const iso15 = (hm) => new Date(at('2026-12-15', hm)).toISOString();
  const p1 = blk(pa(['6:20', '16:40'], { early_from: iso15('6:40'), ot_until: iso15('16:20') }), '2026-12-15');
  t('B4: early_from 6:40・ot_until 16:20 → 6:40〜16:20 を数える・早出/残業の印は消える・残業40分', C.jstHM(p1.countStart) === '06:40' && C.jstHM(p1.countEnd) === '16:20' && !p1.flags.includes('early') && !p1.flags.includes('overtime') && p1.workMin === 520 && p1.overtimeMin === 40, p1);
  const p2 = blk(pa(['6:20', '16:40'], { early_from: iso15('7:30'), ot_until: iso15('15:30') }), '2026-12-15');
  t('B4: 予定の内側の時刻を入れても予定の開始・終わりより内に食い込まない（7:00〜16:00）', C.jstHM(p2.countStart) === '07:00' && C.jstHM(p2.countEnd) === '16:00' && p2.workMin === 480 && p2.lateMin === 0 && p2.earlyLeaveMin === 0, p2);
  const p3 = blk(pa(['6:20', '16:40'], { early_from: iso15('6:00'), ot_until: iso15('17:00') }), '2026-12-15');
  t('B4: 打刻より前の early_from・後の ot_until は打刻どおり（6:20〜16:40）', C.jstHM(p3.countStart) === '06:20' && C.jstHM(p3.countEnd) === '16:40', [C.jstHM(p3.countStart), C.jstHM(p3.countEnd)]);
  const p4 = blk(pa(['7:20', '15:30'], { early_from: iso15('6:40'), ot_until: iso15('16:30') }), '2026-12-15');
  t('B4: 遅刻・早退の日は打刻どおり（early_from・ot_until で予定へ引き戻さない）', C.jstHM(p4.countStart) === '07:20' && C.jstHM(p4.countEnd) === '15:30' && p4.lateMin === 20 && p4.earlyLeaveMin === 30, p4);
  const spl = month(sched({ 13: '7-9 17-21' }).rows, [P('sT01', 'in', '2026-12-13', '6:20'), P('sT01', 'out', '2026-12-13', '9:40'), P('sT01', 'in', '2026-12-13', '16:20'), P('sT01', 'out', '2026-12-13', '21:40')],
    [{ staff_id: 'sT01', work_date: '2026-12-13', early_from: new Date(at('2026-12-13', '6:30')).toISOString(), ot_until: new Date(at('2026-12-13', '21:30')).toISOString() }]);
  const sb = dayOf(spl, 'sT01', '2026-12-13').blocks;
  t('B4: 分割勤務の日は early_from を最初の塊・ot_until を最後の塊にだけ当てる', C.jstHM(sb[0].countStart) === '06:30' && C.jstHM(sb[0].countEnd) === '09:00' && sb[0].flags.includes('overtime') && C.jstHM(sb[1].countStart) === '17:00' && sb[1].flags.includes('early') && C.jstHM(sb[1].countEnd) === '21:30', sb.map((b) => [C.jstHM(b.countStart), C.jstHM(b.countEnd), b.flags]));

  const iso13 = (hm) => new Date(at('2026-12-13', hm)).toISOString();
  const S13 = sched({ 13: '7-9 17-21' }).rows;
  const q1 = dayOf(month(S13, [P('sT01', 'in', '2026-12-13', '16:30'), P('sT01', 'out', '2026-12-13', '21:00')], [{ staff_id: 'sT01', work_date: '2026-12-13', early_from: iso13('16:40') }]), 'sT01', '2026-12-13').blocks;
  t('B4: 分割勤務で打刻のある後ろの塊だけの日も early_from 16:40 が当たる（数える開始 16:40）', C.jstHM(q1[1].countStart) === '16:40' && !q1[1].flags.includes('early'), q1.map((b) => [C.jstHM(b.countStart), b.flags]));
  const q2 = dayOf(month(S13, [P('sT01', 'in', '2026-12-13', '7:00'), P('sT01', 'out', '2026-12-13', '9:40')], [{ staff_id: 'sT01', work_date: '2026-12-13', ot_until: iso13('9:30') }]), 'sT01', '2026-12-13').blocks;
  t('B4: 分割勤務で打刻のある前の塊だけの日も ot_until 9:30 が当たる（数える終わり 9:30）', C.jstHM(q2[0].countEnd) === '09:30' && !q2[0].flags.includes('overtime'), q2.map((b) => [C.jstHM(b.countEnd), b.flags]));

  /* B-5 数えなかった分 */
  const u = month(sched({ 15: '早', 16: '早', 17: '早' }).rows, [
    P('sT01', 'in', '2026-12-15', '6:50'), P('sT01', 'out', '2026-12-15', '16:10'),
    P('sT01', 'in', '2026-12-16', '6:50'), P('sT01', 'out', '2026-12-16', '16:10'),
    P('sT01', 'in', '2026-12-17', '7:00'), P('sT01', 'out', '2026-12-17', '12:00'), P('sT01', 'in', '2026-12-17', '13:00'), P('sT01', 'out', '2026-12-17', '16:10')
  ], [{ staff_id: 'sT01', work_date: '2026-12-16', early_ok: true, overtime_ok: true }]);
  t('B5: 6:50〜16:10 を 7:00〜16:00 で数えた日は uncountedMin 20', blk(u, '2026-12-15').uncountedMin === 20, blk(u, '2026-12-15').uncountedMin);
  t('B5: 早出・残業を認めた日は 0', blk(u, '2026-12-16').uncountedMin === 0);
  t('B5: 昼休みを打刻した日は昼休みを入れない（退勤の10分だけ）', blk(u, '2026-12-17').uncountedMin === 10, blk(u, '2026-12-17').uncountedMin);
  t('B5: 月の合計 30分・日にも出す', sumOf(u, 'sT01').uncountedMin === 30 && dayOf(u, 'sT01', '2026-12-15').uncountedMin === 20, sumOf(u, 'sT01').uncountedMin);

  /* B-6 有休日数 */
  const paidRow = (d, min) => ({ staff_id: 'sT01', work_date: '2026-12-' + d, seq: 9, kind: 'paid', start_at: null, end_at: null, break_min: 0, paid_min: min, office: 'facility', symbol: '有' });
  const pdm = month(sched({ 22: '7-11' }).rows.concat([paidRow('19', 240), paidRow('20', 480), paidRow('21', 241), paidRow('22', 240), paidRow('23', 120)]), [P('sT01', 'in', '2026-12-22', '7:00'), P('sT01', 'out', '2026-12-22', '11:00')]);
  t('B6: 予定の無い日の有休4h は 0.5 日', dayOf(pdm, 'sT01', '2026-12-19').paidDays === 0.5);
  t('B6: 8h は 1 日・4h1分（0.5超）は 1 日・2h は 0.5 日', dayOf(pdm, 'sT01', '2026-12-20').paidDays === 1 && dayOf(pdm, 'sT01', '2026-12-21').paidDays === 1 && dayOf(pdm, 'sT01', '2026-12-23').paidDays === 0.5);
  t('B6: 午前4h勤務＋有休4h の日は 0.5 日（所定＝予定の実働＋有休）', dayOf(pdm, 'sT01', '2026-12-22').paidDays === 0.5);
  t('B6: 月の有休日数 3.5・有休時間 1321分', sumOf(pdm, 'sT01').paidDays === 3.5 && sumOf(pdm, 'sT01').paidMin === 1321, [sumOf(pdm, 'sT01').paidDays, sumOf(pdm, 'sT01').paidMin]);

  /* B-7 日ごとの CSV は1人1日1行 */
  const d7 = month(sched({ 4: '7-9 17-21' }).rows, [P('sT01', 'in', '2026-12-04', '6:58'), P('sT01', 'out', '2026-12-04', '9:01'), P('sT01', 'in', '2026-12-04', '16:59'), P('sT01', 'out', '2026-12-04', '21:20')]);
  const c7 = C.buildCsv(d7, { nameOf: (d) => d + '事業所' }).daily.split('\r\n').filter((l) => l.startsWith('9001,2026-12-04'));
  t('B7: 分割勤務の日は1行（出勤は最初・退勤は最後・実働は合計6h）', c7.length === 1 && c7[0] === '9001,2026-12-04,07:00,21:00,0,6:00,0:00,施設事業所,' + blk(d7, '2026-12-04').symbol + ',' && blk(d7, '2026-12-04', 1).symbol === blk(d7, '2026-12-04').symbol, c7);
  const c7x = C.buildCsv(d7, { nameOf: (d) => d + '事業所', extraCols: true }).daily.split('\r\n').filter((l) => l.startsWith('9001,2026-12-04'));
  t('B7: 拡張の列でも1行・生の打刻は最初の出勤 6:58〜最後の退勤 21:20・予定 7:00〜21:00', c7x.length === 1 && c7x[0].split(',').slice(10, 15).join(',') === '試験 甲,07:00,21:00,06:58,21:20', c7x);

  /* B-8 CSV の列を末尾に足す */
  const m8 = month(sched({ 1: '早', 2: '早', 5: '有' }).rows, [P('sT01', 'in', '2026-12-01', '6:50'), P('sT01', 'out', '2026-12-01', '16:10')], [{ staff_id: 'sT01', work_date: '2026-12-02', day_mark: 'absent' }]);
  const plain = C.buildCsv(m8, { nameOf: (d) => d + '事業所' });
  t('B8: extraCols を付けない時は v1 の見出しのまま', plain.summary.split('\r\n')[0] === C.SUMMARY_HEAD.join(',') && plain.daily.split('\r\n')[0] === C.DAILY_HEAD.join(','));
  const x8 = C.buildCsv(m8, { nameOf: (d) => d + '事業所', extraCols: true });
  const xs = x8.summary.split('\r\n'), xd = x8.daily.split('\r\n');
  t('B8: 集計の見出し＝v1 の列のあとに 欠勤日数・有休時間・数えなかった時間・休日労働・実働_<事業所名>', xs[0] === C.SUMMARY_HEAD.concat(['欠勤日数', '有休時間', '数えなかった時間', '休日労働', '実働_施設事業所']).join(','), xs[0]);
  t('B8: 集計の行の先頭は v1 と同じ・末尾は 欠勤1・有休8:00・数えなかった0:20・休日0:00・施設8:00', xs[1].startsWith(plain.summary.split('\r\n')[1]) && xs[1].endsWith(',1,8:00,0:20,0:00,8:00'), xs[1]);
  /* 0120: 末尾に「数えなかった時間」「数えなかった理由」の2列を足した（列が増えた分だけ期待の文を延ばした・前の列は1字も変えない） */
  t('B8: 日ごとの見出し＝v1 の列のあとに 氏名〜印・数えなかった時間・数えなかった理由', xd[0] === C.DAILY_HEAD.concat(['氏名', '予定の開始', '予定の終わり', '打刻の出勤（生）', '打刻の退勤（生）', '残業', '休日労働', '有休時間', '印', '数えなかった時間', '数えなかった理由']).join(','), xd[0]);
  t('B8: 日ごとの行（先頭は v1 と同じ・生の打刻 06:50/16:10）', xd[1] === '9001,2026-12-01,07:00,16:00,60,8:00,0:00,施設事業所,早,,試験 甲,07:00,16:00,06:50,16:10,0:00,0:00,0:00,,0:20,', xd[1]);
  t('B8: 欠勤の日も行に出て、印は「欠勤」', xd[2] === '9001,2026-12-02,,,0,0:00,0:00,施設事業所,早,,試験 甲,07:00,16:00,,,0:00,0:00,0:00,欠勤,0:00,', xd[2]);
  t('B8: 有休の日の行の有休時間 8:00', /^9001,2026-12-05,,,0,0:00,0:00,,有,有休 8:00,試験 甲,,,,,0:00,0:00,8:00,,0:00,$/.test(xd[3]), xd[3]);
  const onlyAbs = C.buildCsv(month(sched({ 2: '早' }).rows, [], [{ staff_id: 'sT01', work_date: '2026-12-02', day_mark: 'absent' }]));
  t('B8: 欠勤だけの人も集計に出る', onlyAbs.summary.split('\r\n')[1].startsWith('9001,'), onlyAbs.summary);

  /* B-9 法定休日（2026-12-06 は日曜） */
  t('B9: 設定の確かめ（null・"3"・6 は可／7・1.5・"x" は不可）', C.checkLegalHoliday(null).ok && C.checkLegalHoliday(null).value === null && C.checkLegalHoliday('3').value === 3 && C.checkLegalHoliday(6).value === 6 && !C.checkLegalHoliday(7).ok && !C.checkLegalHoliday(1.5).ok && !C.checkLegalHoliday('x').ok);
  t('B9: 既定は null・壊れた値は null・0 は日曜で残る', C.fillConfig({}).legal_holiday === null && C.fillConfig({ legal_holiday: 9 }).legal_holiday === null && C.fillConfig({ legal_holiday: 0 }).legal_holiday === 0);
  const H6 = sched({ 6: '7-18' }).rows, h6p = [P('sT01', 'in', '2026-12-06', '7:00'), P('sT01', 'out', '2026-12-06', '18:00')];
  const hNone = month(H6, h6p, [], { variableMonth: false }), hSun = month(H6, h6p, [], { variableMonth: false, legal_holiday: 0 });
  t('B9: 決めない時は休日労働0・法定外は従来どおり120分', sumOf(hNone, 'sT01').holidayMin === 0 && sumOf(hNone, 'sT01').legalOverMin === 120);
  t('B9: 日曜を法定休日にすると10hが休日労働・法定外には重ねない（0）', sumOf(hSun, 'sT01').holidayMin === 600 && sumOf(hSun, 'sT01').legalOverMin === 0 && dayOf(hSun, 'sT01', '2026-12-06').holidayMin === 600, sumOf(hSun, 'sT01'));
  t('B9: ほかの曜日（土曜）を決めた時は日曜の勤務は休日労働にならない', sumOf(month(H6, h6p, [], { variableMonth: false, legal_holiday: 6 }), 'sT01').holidayMin === 0);
  const hn = month(sched({ 5: '(22', 6: '8)(22', 7: '8)' }).rows, [P('sT01', 'in', '2026-12-05', '22:00'), P('sT01', 'out', '2026-12-06', '8:00'), P('sT01', 'in', '2026-12-06', '22:00'), P('sT01', 'out', '2026-12-07', '8:00')], [], { legal_holiday: 0 });
  t('B9: 夜勤は暦日で分ける（土22→日8 は 8/10 の 384分・日22→月8 は 2/10 の 96分）', blk(hn, '2026-12-05').holidayMin === 384 && blk(hn, '2026-12-06').holidayMin === 96, [blk(hn, '2026-12-05').holidayMin, dayOf(hn, 'sT01', '2026-12-06') && blk(hn, '2026-12-06').holidayMin]);
  const wk = [];
  for (let d = 6; d <= 12; d++) { const ds = '2026-12-' + String(d).padStart(2, '0'); wk.push(P('sT01', 'in', ds, '9:00'), P('sT01', 'out', ds, '17:00')); }
  t('B9: 変形なしの週: 7日×7h は決めない時 9h・日曜を法定休日にすると残り6日の 2h が法定外', sumOf(month([], wk, [], { variableMonth: false }), 'sT01').legalOverMin === 540 && sumOf(month([], wk, [], { variableMonth: false, legal_holiday: 0 }), 'sT01').legalOverMin === 120);

  /* B-9w 法定休日の週の決まり（代表者の決定 2026-11-25）: 月曜〜日曜の週に休みが1日も無い時だけ、その週の最後の勤務日（日曜）を法定休日にする。
     2026-12-07 は月曜・12-13 は日曜。勤務がかかるかは暦の日ごと（夜勤は 0:00 で分ける・仮置き） */
  const A36 = require(path.join(ROOT, 'kintai-36.js'));
  const dsW = (d) => (d > 31 ? '2027-01-' + String(d - 31).padStart(2, '0') : '2026-12-' + String(d).padStart(2, '0'));
  const days9 = (list) => list.flatMap((d) => [P('sT01', 'in', dsW(d), '9:00'), P('sT01', 'out', dsW(d), '17:00')]);
  t('B9w: 設定の確かめ（\'week\' は週の決まりとして通る・\'Week\'・\'w\' は不可）・fillConfig に残る', C.checkLegalHoliday('week').ok && C.checkLegalHoliday('week').value === 'week' && !C.checkLegalHoliday('Week').ok && !C.checkLegalHoliday('w').ok && C.fillConfig({ legal_holiday: 'week' }).legal_holiday === 'week');
  const W7 = month([], days9([7, 8, 9, 10, 11, 12, 13]), [], { legal_holiday: 'week' });
  const w7days = [7, 8, 9, 10, 11, 12, 13].map((d) => dayOf(W7, 'sT01', dsW(d)).holidayMin);
  t('B9w: 7日続けて働いた週は日曜だけが休日労働（7h＝420分）・ほかの6日は0・法定休日に働いた日1日', w7days.join() === '0,0,0,0,0,0,420' && sumOf(W7, 'sT01').holidayMin === 420 && sumOf(W7, 'sT01').holidayWorkDays === 1 && JSON.stringify(sumOf(W7, 'sT01').holidayDaysMin) === '[420]', w7days);
  t('B9w: 変形なしの7日×7h は日曜を曜日で決めた時と同じ（法定外 120分・控えも1バイト同じ）', JSON.stringify(C.snapshotOf(month([], days9([7, 8, 9, 10, 11, 12, 13]), [], { variableMonth: false, legal_holiday: 'week' })).rows) === JSON.stringify(C.snapshotOf(month([], days9([7, 8, 9, 10, 11, 12, 13]), [], { variableMonth: false, legal_holiday: 0 })).rows) && sumOf(month([], days9([7, 8, 9, 10, 11, 12, 13]), [], { variableMonth: false, legal_holiday: 'week' }), 'sT01').legalOverMin === 120);
  const W6 = month([], days9([7, 8, 9, 10, 11, 12]), [], { legal_holiday: 'week' });
  t('B9w: 6日勤務の週（日曜は休み）は休日労働0', sumOf(W6, 'sT01').holidayMin === 0 && sumOf(W6, 'sT01').holidayWorkDays === 0);
  const W6b = month([], days9([8, 9, 10, 11, 12, 13]), [], { legal_holiday: 'week' });
  t('B9w: 月曜が休みで火〜日の6日勤務の週も0（日曜を曜日で決めた時の420分は付かない）', sumOf(W6b, 'sT01').holidayMin === 0 && sumOf(month([], days9([8, 9, 10, 11, 12, 13]), [], { legal_holiday: 0 }), 'sT01').holidayMin === 420);
  const W14 = month([], days9([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]), [], { legal_holiday: 'week' });
  t('B9w: 2週続けて働けば日曜2日（12/13・12/20）だけ', sumOf(W14, 'sT01').holidayMin === 840 && dayOf(W14, 'sT01', '2026-12-13').holidayMin === 420 && dayOf(W14, 'sT01', '2026-12-20').holidayMin === 420 && sumOf(W14, 'sT01').holidayWorkDays === 2);
  /* 週をまたぐ夜勤: 月〜土は日勤・日曜 22時〜月曜 8時の夜勤（予定つき・夜勤の休憩120分）。日曜に勤務がかかるので7日そろい、日曜の部分（22〜24時）だけ */
  const nW = sched({ 7: '9-17', 8: '9-17', 9: '9-17', 10: '9-17', 11: '9-17', 12: '9-17', 13: '(22', 14: '8)' }).rows;
  const nWp = days9([7, 8, 9, 10, 11, 12]).concat([P('sT01', 'in', '2026-12-13', '22:00'), P('sT01', 'out', '2026-12-14', '8:00')]);
  const MN = month(nW, nWp, [], { legal_holiday: 'week' });
  t('B9w: 週をまたぐ夜勤（日22→月8）は日曜の部分だけ（2/10 の 96分）・月曜の部分は次の週', dayOf(MN, 'sT01', '2026-12-13').blocks[0].holidayMin === 96 && sumOf(MN, 'sT01').holidayMin === 96 && sumOf(MN, 'sT01').holidayWorkDays === 0, sumOf(MN, 'sT01').holidayMin);
  t('B9w: 同じ夜勤を曜日（日曜）で決めた時と同じ分（暦の日の分け方は今のまま）', sumOf(month(nW, nWp, [], { legal_holiday: 0 }), 'sT01').holidayMin === 96);
  /* 土曜 22時〜日曜 8時の夜勤で日曜に始まる勤務が無い週: 日曜に勤務がかかるので休みの無い週になり、日曜の 0〜8時（8/10 の 384分）が休日労働（暦の日で見る・仮置き） */
  const sW = sched({ 7: '9-17', 8: '9-17', 9: '9-17', 10: '9-17', 11: '9-17', 12: '(22', 13: '8)' }).rows;
  const sWp = days9([7, 8, 9, 10, 11]).concat([P('sT01', 'in', '2026-12-12', '22:00'), P('sT01', 'out', '2026-12-13', '8:00')]);
  t('B9w: 土22→日8 の夜勤の明けだけの日曜も勤務のある日に数え、日曜の部分 384分（仮置き）', sumOf(month(sW, sWp, [], { legal_holiday: 'week' }), 'sT01').holidayMin === 384);
  const sW2 = sched({ 7: '9-17', 8: '9-17', 9: '9-17', 10: '9-17', 11: '9-17', 12: '(22', 13: '8)' }).rows;
  const sW2p = days9([7, 8, 9, 10]).concat([P('sT01', 'in', '2026-12-12', '22:00'), P('sT01', 'out', '2026-12-13', '8:00')]);
  t('B9w: 金曜が休み（打刻なし）なら同じ夜勤でも0', sumOf(month(sW2, sW2p, [], { legal_holiday: 'week' }), 'sT01').holidayMin === 0);
  /* 締めが週の途中で切れる時（16日始まり）: 期間 12/16（水）〜1/15。12/14（月）〜12/20（日）の週は、前の期間の 12/14・15 も見て決める */
  const P16 = { from: '2026-12-16', to: '2027-01-15' };
  const m16 = (pun, cfg) => C.computeMonth({ ym: '2027-01', period: P16, staff: K_STAFF, schedule: [], punches: pun, days: [], config: cfg, now: NOW });
  const a16 = m16(days9([14, 15, 16, 17, 18, 19, 20]), { legal_holiday: 'week' });
  t('B9w: 16日始まり: 前の期間の 12/14・15 も働いていれば 12/20（日）が休日労働 420分・12/14・15 は期間の外で日の一覧に出ない', sumOf(a16, 'sT01').holidayMin === 420 && dayOf(a16, 'sT01', '2026-12-20').holidayMin === 420 && !dayOf(a16, 'sT01', '2026-12-14'), sumOf(a16, 'sT01').holidayMin);
  t('B9w: 16日始まり: 12/14 に休めば（12/15〜20 の6日）0', sumOf(m16(days9([15, 16, 17, 18, 19, 20]), { legal_holiday: 'week' }), 'sT01').holidayMin === 0);
  t('B9w: 期間の終わりの週が途中で切れる（1/11 月〜1/17 日を働き、期間は 1/15 まで）時は、その週の日曜は次の期間で数える（0）', sumOf(m16(days9([42, 43, 44, 45, 46, 47, 48]), { legal_holiday: 'week' }), 'sT01').holidayMin === 0 && new Date(C.jstMs('2027-01-11', 720)).getUTCDay() === 1);
  /* 期間の初日が日曜（12/20〜1/19）: 月曜 12/14 は前の日（12/13＝期間の7日前）に始まる夜勤の明けだけ。DB は7日前の打刻・予定を返すので拾う */
  const P20 = { from: '2026-12-20', to: '2027-01-19' };
  const pre = [P('sT01', 'in', '2026-12-13', '22:00'), P('sT01', 'out', '2026-12-14', '8:00')].concat(days9([15, 16, 17, 18, 19, 20]));
  const a20 = C.computeMonth({ ym: '2027-01', period: P20, staff: K_STAFF, schedule: [], punches: pre, days: [], config: { legal_holiday: 'week' }, now: NOW });
  t('B9w: 期間の初日の週の月曜が、7日前に始まる夜勤の明けだけでも勤務のある日に数える（12/20 が 420分）', sumOf(a20, 'sT01').holidayMin === 420, sumOf(a20, 'sT01').holidayMin);
  t('B9w: 決めない時（null）・曜日で決めた時の結果は週の決まりの道を通らない（7日の週を null で数えると0・日曜で 420）', sumOf(month([], days9([7, 8, 9, 10, 11, 12, 13]), [], {}), 'sT01').holidayMin === 0 && sumOf(month([], days9([7, 8, 9, 10, 11, 12, 13]), [], { legal_holiday: 0 }), 'sT01').holidayMin === 420);
  const swW = (lh) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: [], punches: days9([7, 8, 9, 10, 11, 12, 13]), days: [], absences: [{ id: 'w1', staff_id: 'sT01', date: '2026-12-09', kind: 'swap', link_date: '2026-12-13' }], config: { legal_holiday: lh }, now: NOW });
  t('B9w: 振替（日曜を働く日にした）は週の決まりでは使わない（実際に働いた日で決める・12/9 は0・12/13 は 420）／日曜で決めた時は振替で 12/9 に移る（今のまま）',
    dayOf(swW('week'), 'sT01', '2026-12-09').holidayMin === 0 && dayOf(swW('week'), 'sT01', '2026-12-13').holidayMin === 420 && dayOf(swW(0), 'sT01', '2026-12-09').holidayMin === 420 && dayOf(swW(0), 'sT01', '2026-12-13').holidayMin === 0,
    [dayOf(swW('week'), 'sT01', '2026-12-09').holidayMin, dayOf(swW(0), 'sT01', '2026-12-09').holidayMin]);
  /* 反証レビュー（2026-11-26）2: 期間の末日が土曜（12/12 締め）で、その夜勤（土22→日8）が日曜にかかる時は、末日の翌日の日曜も決めて、日曜の部分を休日労働に入れる */
  const P12 = { from: '2026-11-13', to: '2026-12-12' };
  const satN = C.computeMonth({ ym: '2026-12', period: P12, staff: K_STAFF, schedule: sched({ 7: '9-17', 8: '9-17', 9: '9-17', 10: '9-17', 11: '9-17', 12: '(22', 13: '8)' }).rows, punches: sWp.concat([P('sT01', 'in', '2026-12-11', '9:00'), P('sT01', 'out', '2026-12-11', '17:00')]).filter((x, i, a) => a.findIndex((y) => y.at === x.at && y.kind === x.kind) === i), days: [], config: { legal_holiday: 'week' }, now: NOW });
  t('B9w: 期間の末日（土）の夜勤が日曜にかかる時は、日曜の部分 384分をこの期間で数える（日曜で決めた時と同じ）', sumOf(satN, 'sT01').holidayMin === 384, sumOf(satN, 'sT01').holidayMin);
  const nxt = C.computeMonth({ ym: '2027-01', period: { from: '2026-12-13', to: '2027-01-12' }, staff: K_STAFF, schedule: sched({ 7: '9-17', 8: '9-17', 9: '9-17', 10: '9-17', 11: '9-17', 12: '(22', 13: '8)' }).rows, punches: sWp, days: [], config: { legal_holiday: 'week' }, now: NOW });
  t('B9w: 同じ夜勤は次の期間（12/13 から）では数えない（前の6日の日なので二重にしない）', sumOf(nxt, 'sT01').holidayMin === 0);
  /* 反証レビュー（2026-11-26）1: 前の6日に入る日曜（初日の前日より前）は前の月分で法定休日だったかを確かめられない。変形なしの時だけ知らせる（法定休日にせず週40時間に積む） */
  const lw = (vm) => C.computeMonth({ ym: '2027-01', period: P16, staff: K_STAFF, schedule: [], punches: days9([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]), days: [], config: { legal_holiday: 'week', variableMonth: vm }, now: NOW });
  t('B9w: 変形なし・前の6日の日曜（12/13）の週に勤務がそろう時は知らせを出す／変形ありは出さない／曜日で決めた時は出さない',
    sumOf(lw(false), 'sT01').warnings.some((w) => /週の決まり.*12\/13/.test(w)) && !sumOf(lw(true), 'sT01').warnings.some((w) => /週の決まり/.test(w)) &&
    !sumOf(C.computeMonth({ ym: '2027-01', period: P16, staff: K_STAFF, schedule: [], punches: days9([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]), days: [], config: { legal_holiday: 0, variableMonth: false }, now: NOW }), 'sT01').warnings.some((w) => /週の決まり/.test(w)), sumOf(lw(false), 'sT01').warnings);
  t('B9w: 36協定の判定は週の決まりを「法定休日を決めた」扱いにする（「少なく出ています」を出さない）', A36.judge([{ ym: '2026-12', legalOverMin: 600, holidayMin: 0 }], '2026-12', { legal_holiday: 'week' }, {}).holidayUnknown === false && A36.judge([{ ym: '2026-12', legalOverMin: 600, holidayMin: 0 }], '2026-12', { legal_holiday: null }, {}).holidayUnknown === true);

  /* B-10 事業所別 */
  const o10 = month(sched({ 11: '9-18' }, { 11: '早' }, { sT01: { '通所': { 11: '7-9' } } }).rows, [P('sT01', 'in', '2026-12-11', '7:00'), P('sT01', 'out', '2026-12-11', '18:00'), P('sT02', 'in', '2026-12-11', '7:00'), P('sT02', 'out', '2026-12-11', '16:00')]);
  const bo = sumOf(o10, 'sT01').byOffice;
  t('B10: 個人の byOffice（施設＋通所＝実働）', bo.facility > 0 && bo.day > 0 && bo.facility + bo.day === sumOf(o10, 'sT01').workMin, bo);
  t('B10: 月全体の totals.byOffice・totals.workMin', o10.totals && o10.totals.workMin === sumOf(o10, 'sT01').workMin + sumOf(o10, 'sT02').workMin && o10.totals.byOffice.visit === 480 && o10.totals.byOffice.facility === bo.facility, o10.totals);

  const snapH = C.snapshotOf(hSun).rows.find((r) => r.staff_id === 'sT01');
  const snapA = C.snapshotOf(dm).rows.find((r) => r.staff_id === 'sT01');
  const snapU = C.snapshotOf(u).rows.find((r) => r.staff_id === 'sT01');
  t('B9/B10: 締めの控えに休日労働・欠勤日数・有休時間・数えなかった時間・事業所別が入る', snapH.holidayMin === 600 && snapA.absentDays === 1 && snapU.uncountedMin === 30 && C.snapshotOf(pdm).rows.find((r) => r.staff_id === 'sT01').paidMin === 1321 && snapH.byOffice.facility === 600, [snapH, snapA.absentDays, snapU.uncountedMin]);

  /* B-11 要確認の一覧 */
  const r11 = month(sched({ 3: '早', 9: '7-9 17-21', 10: '早' }, { 2: '早' }).rows, [
    P('sT01', 'in', '2026-12-03', '6:20'), P('sT01', 'out', '2026-12-03', '16:00'),
    P('sT01', 'in', '2026-12-09', '7:00'), P('sT01', 'out', '2026-12-09', '9:00'), P('sT01', 'in', '2026-12-09', '17:00'),
    P('sT01', 'in', '2026-12-10', '6:20'), P('sT01', 'out', '2026-12-10', '16:00')
  ], [{ staff_id: 'sT01', work_date: '2026-12-10', day_mark: 'checked' }]);
  const rl = C.reviewList(r11);
  t('B11: 日付順（乙の2日→甲の3日→甲の9日）・確認済み（10日）は入れない', rl.map((x) => x.staffId + '@' + x.date).join() === 'sT02@2026-12-02,sT01@2026-12-03,sT01@2026-12-09', rl);
  t('B11: 形は { staffId, date, marks, blockIndex }・marks は要確認の印だけ', JSON.stringify(rl[1]) === JSON.stringify({ staffId: 'sT01', date: '2026-12-03', marks: ['early'], blockIndex: 0 }) && rl[0].marks.join() === 'no_punch', rl);
  t('B11: 分割勤務の後ろの塊は blockIndex 1', rl[2].blockIndex === 1 && rl[2].marks.join() === 'missing_out', rl[2]);
  t('B11: 件数は reviewCount の合計と同じ', rl.length === sumOf(r11, 'sT01').reviewCount + sumOf(r11, 'sT02').reviewCount && rl.length === r11.totals.reviewCount);
  t('B11: 空の結果でも配列', Array.isArray(C.reviewList({ people: [] })) && C.reviewList({ people: [] }).length === 0);
}

console.log('\n— 0101. 月を締め日で切る（期間・週の段・時間の区分）—');
/* 凍結仕様 ROOT-payroll.md「A.」・設計検品 review-2026-11-19.md の重大6・7・中1・給与の契約 CONTRACT-payroll-v1.md §2。
   ★回帰の例外（締め日が月末＝期間がカレンダー月のままでも結果が変わる所・仕様が求める直し。下の「例外」の付いた試験が新しい期待を固定する）:
     例外1（重大7）: 変形なし・月の初日をまたぐ週は、前の月の日も積み上げて週40時間を数える（旧: その月の日だけ＝前の月の分の超過を落としていた）
     例外2（重大6）: 変形あり（1か月単位）に週の段を足す（旧: 週の枠を見ず、総枠内なら週48時間でも法定外0＝未払い側）
     例外3（給与の契約 §2）: schedInMin は「所定内の実働」（重ならない4つの1つ・法定休日と法定外を含まない）。旧は 総労働−残業 で、
            法定休日の実働と予定の中で法定外になった分（変形なしの9時間の予定など）を含んでいた。CSV の「所定内」の列は今までどおり 総労働−残業 で出す */
{
  let qid = 0;
  const Q = (d, hm0, hm1) => [hm0, hm1].map((hm, i) => ({ id: 'q' + (++qid), staff_id: 'sT01', kind: i ? 'out' : 'in', at: new Date(at(d, hm)).toISOString(), source: 'tablet', created_at: new Date(at(d, hm)).toISOString() }));
  const KS = [{ staff_id: 'sT01', name: '試験 甲', office: 'facility', emp_code: '9001' }];
  const sch = (ym, cells) => C.buildSchedule({ ym, plan: { cells: { sT01: cells } }, staff: [STAFF[0]], symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } }).rows;
  const run = (ym, period, schedule, dates, hm0, hm1, days, config) => {
    const punches = []; dates.forEach((d) => punches.push(...Q(d, hm0, hm1)));
    return C.computeMonth({ ym, period, staff: KS, schedule, punches, days: days || [], config: config || {}, now: Date.parse('2027-02-01T00:00:00+09:00') });
  };
  const S = (m) => m.people[0].sum;
  const parts = (s) => s.schedInMin + s.legalInOverMin + s.legalOverMin + s.holidayMin === s.workMin;
  const range = (a, n) => Array.from({ length: n }, (_, i) => C.addDays(a, i));

  t('期間の名前は「2026年12月分（11/16〜12/15）」・年をまたぐ月分・省いた時と形の違う時はその月の1日〜末日',
    C.periodLabel('2026-12', { from: '2026-11-16', to: '2026-12-15' }) === '2026年12月分（11/16〜12/15）' && C.periodLabel('2027-01', { from: '2026-12-16', to: '2027-01-15' }) === '2027年1月分（12/16〜1/15）' &&
    C.periodLabel('2026-12') === '2026年12月分（12/1〜12/31）' && C.periodLabel('2026-12', { from: 'x', to: 'y' }) === '2026年12月分（12/1〜12/31）' &&
    C.periodOf('2026-12', { from: '2026-12-15', to: '2026-12-01' }).from === '2026-12-01' && C.periodOf('2026-02', { from: '2026-02-30', to: '2026-03-01' }).to === '2026-02-28' &&
    C.periodDays({ from: '2026-11-16', to: '2026-12-15' }) === 30);
  const mb = run('2026-12', { from: '2026-11-16', to: '2026-12-15' }, [], ['2026-11-20', '2026-12-10', '2026-12-20'], '9:00', '12:00');
  t('期間の日だけを数える（11/20 と 12/10 は入り、12/20 は入らない）・結果に period', mb.people[0].days.map((d) => d.date).join() === '2026-11-20,2026-12-10' && S(mb).workMin === 360 && mb.period.from === '2026-11-16' && mb.period.to === '2026-12-15', mb.people[0].days.map((d) => d.date));
  const dates6 = ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
  const cJan = run('2027-01', { from: '2026-12-16', to: '2027-01-15' }, [], dates6, '9:00', '17:00', [], { variableMonth: false });
  const cDec = run('2026-12', { from: '2026-11-16', to: '2026-12-15' }, [], dates6, '9:00', '17:00', [], { variableMonth: false });
  t('変形なし・期間をまたぐ週（日曜 12/13〜土曜 12/19）: 前の月分の3日21hと今の月分の3日21hで42h＝2hが今の月分の法定外・前の6日分は日の一覧に出さない',
    S(cJan).legalOverMin === 120 && S(cJan).weekOverMin === 120 && cJan.people[0].days.map((d) => d.date).join() === '2026-12-16,2026-12-17,2026-12-18' && S(cJan).workMin === 1260, S(cJan));
  t('同じ打刻を前の月分（11/16〜12/15）で数えると週は21hだけ＝法定外0（二重に数えない）', S(cDec).legalOverMin === 0 && S(cDec).workMin === 1260, S(cDec));
  const lead42 = run('2027-01', { from: '2026-12-19', to: '2027-01-18' }, [], ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'], '9:00', '17:00', [], { variableMonth: false });
  t('前の6日分だけで週40hを超えた分は前の月分の物・今の月分の 12/19 の7hは全部法定外', S(lead42).legalOverMin === 420 && S(lead42).workMin === 420, S(lead42));
  const d0 = run('2026-12', null, [], ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], '9:00', '17:00', [], { variableMonth: false });
  t('例外1: 締め日が月末でも、変形なしの月の初日をまたぐ週は前の月の 11/29・11/30 を積み上げる（旧は12月の4日28hだけで0・新は42h＝2h）', S(d0).legalOverMin === 120 && S(d0).workMin === 1680, S(d0));
  const e0 = run('2026-12', null, [], range('2026-12-06', 6), '8:00', '17:00');
  t('例外2: 変形あり・予定の無い週6日×8h（48h）は、総枠内でも週の段で8hが法定外（旧は0）', S(e0).legalOverMin === 480 && S(e0).weekOverMin === 480 && S(e0).frameOverMin === 0, S(e0));
  const e1 = run('2026-12', null, sch('2026-12', { 6: '早', 7: '早', 8: '早', 9: '早', 10: '早', 11: '早' }), range('2026-12-06', 6), '7:00', '16:00');
  t('変形あり・予定どおり週6日×8h（予定の週48h）は週の段でも法定外0（予定の週の実働と40hの長い方を超えた分だけ）', S(e1).legalOverMin === 0 && S(e1).schedInMin === 2880, S(e1));
  const e2 = run('2026-12', { from: '2026-11-16', to: '2026-12-15' }, [], range('2026-11-16', 6), '9:00', '16:00');
  t('変形あり・期間の端の6日の週（11/16 月〜11/21 土）の40hは 40h×6÷7＝2057分（切り捨て・仮置き）: 6日×6h＝2160分 → 103分が法定外', S(e2).legalOverMin === 103 && S(e2).weekOverMin === 103, S(e2));
  const fr = run('2026-12', { from: '2026-11-16', to: '2026-12-15' }, sch('2026-12', {}).concat(sch('2026-11', {})), range('2026-11-16', 30).filter((d, i) => i % 7 !== 6), '8:00', '13:00');
  t('変形あり・総枠は期間の日数で 40h×30÷7＝10285分（5h×26日＝7800分は枠の内・端の6日の週も 1500分で 2057分の内）', S(fr).frameOverMin === 0 && S(fr).legalOverMin === 0 && S(fr).workMin === 26 * 300, S(fr));
  const fr3 = run('2026-12', { from: '2026-11-16', to: '2026-12-15' }, [], range('2026-11-16', 30), '8:00', '15:00');
  t('変形あり・予定の無い 6h×30日: 週の段が 端の6日の週 103分＋7日の週3つ 各120分＋最後の3日（1028分）52分＝515分・残り 10285分はちょうど総枠で超過0', S(fr3).weekOverMin === 515 && S(fr3).frameOverMin === 0 && S(fr3).legalOverMin === 515, S(fr3));
  const every = {}; for (let d = 1; d <= 31; d++) every[d] = '早';
  const fr4 = run('2026-12', { from: '2026-11-16', to: '2026-12-15' }, sch('2026-11', every).concat(sch('2026-12', every)), range('2026-11-16', 30), '7:00', '16:00');
  t('変形あり・予定どおり毎日8h（予定の週が40hを超える）: 日・週の段は0・総枠 10285分を超えた 14400−10285＝4115分が法定外', S(fr4).weekOverMin === 0 && S(fr4).frameOverMin === 4115 && S(fr4).legalOverMin === 4115 && S(fr4).schedInMin === 14400 - 4115, S(fr4));
  const fr4s = run('2026-12', { from: '2026-11-16', to: '2026-12-15' }, sch('2026-11', every).concat(sch('2026-12', every)), range('2026-11-16', 30), '7:00', '16:00', [], { frameSched: true });
  t('総枠を予定に合わせる（frameSched）: 予定どおり毎日8h は総枠の超過0・法定外0（代表者の決定 2026-12-19「freee に合わせる」）', S(fr4s).frameOverMin === 0 && S(fr4s).legalOverMin === 0 && S(fr4s).workMin === S(fr4).workMin, S(fr4s));
  const fr3s = run('2026-12', { from: '2026-11-16', to: '2026-12-15' }, [], range('2026-11-16', 30), '9:00', '15:00', [], { frameSched: true });
  t('frameSched: 予定の無い勤務は今までどおり（予定の合計が法定の総枠より少ない時は法定の総枠のまま）', S(fr3s).legalOverMin === S(fr3).legalOverMin && S(fr3s).frameOverMin === S(fr3).frameOverMin, [S(fr3s).legalOverMin, S(fr3).legalOverMin]);
  {
    /* 反証レビュー 2026-12-19: 平日23日の予定（早 7:00〜16:00）＝184時間。総枠は 40h×31÷7＝10628分 */
    const wdC = {}, wdD = []; for (let d = 1; d <= 31; d++) { const w = new Date(Date.UTC(2026, 11, d)).getUTCDay(); if (w >= 1 && w <= 5) { wdC[d] = '早'; wdD.push('2026-12-' + String(d).padStart(2, '0')); } }
    const rw = (dates, cfg) => S(run('2026-12', null, sch('2026-12', wdC), dates, '7:00', '16:00', [], cfg));
    const a0 = rw(wdD, {}), a1 = rw(wdD, { frameSched: true });
    t('frameSched: 平日23日×8h の予定どおりは 鍵なし 412分 → 鍵あり 0分', a0.legalOverMin === 412 && a1.legalOverMin === 0 && a1.frameOverMin === 0, [a0.legalOverMin, a1.legalOverMin]);
    t('frameSched: 36協定の判定の値（legalOverRawMin）は法定の総枠で数えた 412分のまま', a1.legalOverRawMin === 412 && a0.legalOverRawMin === 412, [a0.legalOverRawMin, a1.legalOverRawMin]);
    const c0 = rw(wdD.concat(['2026-12-12']), {}), c1 = rw(wdD.concat(['2026-12-12']), { frameSched: true });
    t('frameSched: 予定どおり＋予定の無い土曜8h は、足した 480分が今までどおり法定外（予定を超えた分は漏れない）', c1.legalOverMin === 480 && c0.legalOverMin - a0.legalOverMin === 480, [c0.legalOverMin, c1.legalOverMin]);
    const bD = wdD.filter((d) => d !== '2026-12-07').concat(['2026-12-12']);
    const b0 = rw(bD, {}), b1 = rw(bD, { frameSched: true });
    t('frameSched: 欠勤の日の予定は総枠に入れない（同じ週で予定外に振り替えた時は鍵なしと同じ法定外）', b1.legalOverMin === b0.legalOverMin && b1.legalInOverMin === b0.legalInOverMin && b0.legalOverMin > 0, [b0.legalOverMin, b1.legalOverMin]);
    const hC = Object.assign({}, wdC, { 13: '早' }), hD = wdD.concat(['2026-12-13']);
    const rh = (dates, cfg) => S(run('2026-12', null, sch('2026-12', hC), dates, '7:00', '16:00', [], Object.assign({ legal_holiday: 0 }, cfg)));
    const h0 = rh(hD, {}), h1 = rh(hD.concat(['2026-12-19']), {}), g0 = rh(hD, { frameSched: true }), g1 = rh(hD.concat(['2026-12-19']), { frameSched: true });
    t('frameSched: 法定休日の予定は総枠に入れない（予定の無い土曜8h を足すと、鍵ありでも 480分が法定外に増える）', h0.holidayMin > 0 && h1.legalOverMin - h0.legalOverMin === 480 && g1.legalOverMin - g0.legalOverMin === 480, [h0.holidayMin, h0.legalOverMin, h1.legalOverMin, g0.legalOverMin, g1.legalOverMin]);
  }
  t('fillConfig: frameSched は真偽の true の時だけ鍵を作る', C.fillConfig({ frameSched: true }).frameSched === true && !('frameSched' in C.fillConfig({ frameSched: 'true' })) && !('frameSched' in C.fillConfig({ frameSched: false })) && !('frameSched' in C.fillConfig({})), null);
  const fr2 = run('2026-12', { from: '2026-12-01', to: '2026-12-07' }, [], range('2026-12-01', 7), '8:00', '15:00');
  t('変形あり・7日の短い期間（切り替えの月）は総枠 2400分・週の段（12/1〜12/5 の5日は 1714分を超えた86分・12/6〜7 の2日は 685分を超えた35分）を除いた残りが総枠の超過（2399分＝0）', S(fr2).weekOverMin === 86 + 35 && S(fr2).frameOverMin === Math.max(0, 2520 - S(fr2).weekOverMin - 2400) && S(fr2).legalOverMin === S(fr2).weekOverMin + S(fr2).frameOverMin, S(fr2));
  const g0 = run('2026-12', null, sch('2026-12', { 6: '7-18' }), ['2026-12-06'], '7:00', '18:00', [], { variableMonth: false, legal_holiday: 0 });
  t('例外3: 予定のある法定休日の10hは holidayMin だけ（所定内0・旧の所定内は 600）', S(g0).holidayMin === 600 && S(g0).schedInMin === 0 && S(g0).legalOverMin === 0 && parts(S(g0)), S(g0));
  const h0 = run('2026-12', null, sch('2026-12', { 7: '7-17' }), ['2026-12-07'], '7:00', '17:00', [], { variableMonth: false });
  t('例外3: 変形なしの9hの予定を予定どおり働いた日は 所定内8h・法定外1h（旧の所定内は 540）', S(h0).schedInMin === 480 && S(h0).legalOverMin === 60 && S(h0).legalInOverMin === 0 && parts(S(h0)), S(h0));
  const csvH = C.buildCsv(h0, {}).summary.split('\r\n')[1].split(',');
  t('例外3: CSV の「所定内」の列は今までどおり 総労働−残業（9:00）', csvH[C.SUMMARY_HEAD.indexOf('所定内')] === '9:00', csvH);
  const csvG = C.buildCsv(g0, {}).summary.split('\r\n')[1].split(',');
  t('例外3: 予定のある法定休日の10hも、CSV の「所定内」の列は今までどおり 総労働−残業（10:00・画面の所定内（法定内）は 0）', csvG[C.SUMMARY_HEAD.indexOf('所定内')] === '10:00' && csvG[C.SUMMARY_HEAD.indexOf('総労働時間')] === '10:00', csvG);
  const i0 = run('2026-12', null, sch('2026-12', { 8: '9-14' }), ['2026-12-08'], '9:00', '16:00', [{ staff_id: 'sT01', work_date: '2026-12-08', overtime_ok: true }]);
  t('法定内残業: 予定5hのパートが7h働いた日は 所定内5h・法定内残業2h・法定外0', S(i0).schedInMin === 300 && S(i0).legalInOverMin === 120 && S(i0).legalOverMin === 0 && parts(S(i0)), S(i0));
  const f0 = run('2026-12', null, [], range('2026-12-01', 20), '7:00', '20:00', [], { variableMonth: false });
  t('60時間超: 日4h×20日＋週の超過32h＝112h の法定外のうち 60h を超えた52hが over60Min（法定外に含む）', S(f0).legalOverMin === 6720 && S(f0).over60Min === 3120 && S(f0).weekOverMin === 1920 && parts(S(f0)), S(f0));
  const j0 = C.computeMonth({ ym: '2026-12', staff: KS, schedule: sch('2026-12', { 1: '早', 3: '(22', 4: '8)', 5: '有', 6: '早' }), days: [],
    punches: [...Q('2026-12-01', '7:00', '16:00'), { id: 'n1', staff_id: 'sT01', kind: 'in', at: new Date(at('2026-12-03', '22:00')).toISOString(), source: 'tablet' }, { id: 'n2', staff_id: 'sT01', kind: 'out', at: new Date(at('2026-12-04', '8:00')).toISOString(), source: 'tablet' }, ...Q('2026-12-09', '9:00', '12:00')],
    config: {}, now: Date.parse('2027-02-01T00:00:00+09:00') });
  t('夜勤の回数は実際に働いた夜勤の塊の数（1）・所定日数は予定か有休のある日（早2・夜勤1・有1＝4）・記号ごとの回数は働いた塊と有休（打刻の無い 12/6 の早は数えない）',
    S(j0).nightShiftCount === 1 && S(j0).schedDays === 4 && S(j0).counts['早'] === 1 && S(j0).counts['有'] === 1 && Object.keys(S(j0).counts).length === 3 && parts(S(j0)), S(j0));
  const k0 = C.computeMonth({ ym: '2026-12', staff: KS, schedule: sch('2026-12', { 8: '9-14', 9: '7-17' }), days: [{ staff_id: 'sT01', work_date: '2026-12-08', overtime_ok: true }],
    punches: [...Q('2026-12-08', '9:00', '16:00'), ...Q('2026-12-09', '7:00', '17:00')], config: { variableMonth: false }, now: Date.parse('2027-02-01T00:00:00+09:00') });
  t('法定内残業は日ごと: 予定5hを7h働いた日（法定内2h）と予定9hを9h働いた日（法定外1h）が同じ月でも 所定内780・法定内残業120・法定外60（月の合計どうしで引かない）',
    S(k0).schedInMin === 780 && S(k0).legalInOverMin === 120 && S(k0).legalOverMin === 60 && parts(S(k0)), S(k0));
  const sp0 = C.computeMonth({ ym: '2026-12', staff: KS, schedule: sch('2026-12', { 4: '7-9 17-21' }), days: [], punches: [...Q('2026-12-04', '7:00', '9:00'), ...Q('2026-12-04', '17:00', '21:00')], config: {}, now: Date.parse('2027-02-01T00:00:00+09:00') });
  t('記号の回数: 分割勤務の1マス（7-9 17-21）を両方働いても、その記号は1回', S(sp0).counts[sch('2026-12', { 4: '7-9 17-21' })[0].symbol] === 1 && sch('2026-12', { 4: '7-9 17-21' }).length === 2 && Object.keys(S(sp0).counts).length === 1, S(sp0).counts);
  const wk7 = {}; for (let d = 6; d <= 11; d++) wk7[d] = '9-17';
  const w7 = C.computeMonth({ ym: '2026-12', staff: KS, schedule: sch('2026-12', wk7), days: [{ staff_id: 'sT01', work_date: '2026-12-06', overtime_ok: true }],
    punches: [...Q('2026-12-06', '9:00', '18:00'), ...range('2026-12-07', 5).flatMap((d) => Q(d, '9:00', '17:00'))], config: { variableMonth: false }, now: Date.parse('2027-02-01T00:00:00+09:00') });
  t('反証レビューの指摘2: 変形なし・日〜金に7hの予定（週42h）で日曜に8h働いた週は、日曜の1hは法定内（週の頭）・金曜の予定の3hが週40hの超過＝所定内2340・法定内残業60・法定外180',
    S(w7).workMin === 2580 && S(w7).schedInMin === 2340 && S(w7).legalInOverMin === 60 && S(w7).legalOverMin === 180 && parts(S(w7)), S(w7));
  const w8 = C.computeMonth({ ym: '2026-12', staff: KS, schedule: sch('2026-12', wk7), days: [{ staff_id: 'sT01', work_date: '2026-12-11', overtime_ok: true }],
    punches: [...range('2026-12-06', 5).flatMap((d) => Q(d, '9:00', '17:00')), ...Q('2026-12-11', '9:00', '18:00')], config: { variableMonth: false }, now: Date.parse('2027-02-01T00:00:00+09:00') });
  t('同じ週で金曜の終わりに1h働いた時は、その1hも週40hの後ろ＝法定外（所定内2400・法定内残業0・法定外180）', S(w8).schedInMin === 2400 && S(w8).legalInOverMin === 0 && S(w8).legalOverMin === 180 && parts(S(w8)), S(w8));
  const mk = (cells, punches, days) => C.computeMonth({ ym: '2026-12', staff: KS, schedule: sch('2026-12', cells), days: days || [], punches, config: { variableMonth: false }, now: Date.parse('2027-02-01T00:00:00+09:00') });
  const pre39 = [...range('2026-12-06', 4).flatMap((d) => Q(d, '9:00', '18:00')), ...Q('2026-12-10', '9:00', '17:00')];   /* 予定の無い 8h×4日＋7h＝39h（日〜木） */
  const ea0 = mk({ 11: '9-17' }, [...pre39, ...Q('2026-12-11', '8:00', '17:00')], [{ staff_id: 'sT01', work_date: '2026-12-11', early_ok: true }]);
  t('見直し1: 週の累計39hの金曜に 8〜9時の早出＋9〜17時の予定（7h）→ 週の超過7hは時刻の後ろ（予定の7h）から当たり、早出の1hは法定内（所定内0・法定内残業 39h＋1h・法定外7h）',
    S(ea0).schedInMin === 0 && S(ea0).legalInOverMin === 2400 && S(ea0).legalOverMin === 420 && parts(S(ea0)), S(ea0));
  const pre36 = [...range('2026-12-06', 4).flatMap((d) => Q(d, '9:00', '18:00')), ...Q('2026-12-10', '9:00', '13:00')];   /* 32h＋4h＝36h */
  const sp1 = mk({ 11: '7-9 17-21' }, [...pre36, ...Q('2026-12-11', '6:00', '9:00'), ...Q('2026-12-11', '17:00', '21:00')], [{ staff_id: 'sT01', work_date: '2026-12-11', early_ok: true }]);
  t('見直し1: 分割勤務（7-9・17-21）の朝に1hの早出・週の累計36h → 超過3hは後ろの塊の予定から当たり、早出の1hは法定内（所定内180・法定内残業 36h＋1h・法定外180）',
    S(sp1).schedInMin === 180 && S(sp1).legalInOverMin === 2220 && S(sp1).legalOverMin === 180 && parts(S(sp1)), S(sp1));
  const sp2 = mk({ 11: '7-9 17-21' }, [...pre36, ...Q('2026-12-11', '7:00', '9:00'), ...Q('2026-12-11', '17:00', '22:00')], [{ staff_id: 'sT01', work_date: '2026-12-11', overtime_ok: true }]);
  t('見直し1: 分割勤務の夜に1hの残業・週の累計36h → 超過3hは後ろの残業1h＋予定2h（所定内240・法定内残業 36h・法定外180）',
    S(sp2).schedInMin === 240 && S(sp2).legalInOverMin === 2160 && S(sp2).legalOverMin === 180 && parts(S(sp2)), S(sp2));
  const ed0 = mk({ 11: '9-17' }, [...Q('2026-12-11', '8:00', '18:00')], [{ staff_id: 'sT01', work_date: '2026-12-11', early_ok: true, overtime_ok: true }]);
  t('見直し1: 日の8h超えも時刻の後ろから（早出1h＋予定7h＋残業1h＝9h → 後ろの残業1hが法定外・早出1hは法定内・所定内7h）',
    S(ed0).schedInMin === 420 && S(ed0).legalInOverMin === 60 && S(ed0).legalOverMin === 60 && parts(S(ed0)), S(ed0));
  const all = [ea0, sp1, sp2, ed0, w7, w8, k0, sp0, mb, cJan, cDec, lead42, d0, e0, e1, e2, fr, fr2, fr3, fr4, g0, h0, i0, f0, j0];
  t('どの場面でも 所定内＋法定内残業＋法定外＋法定休日＝総労働・どれも0以上・over60Min は法定外−60h', all.every((m) => { const s = S(m); return parts(s) && s.schedInMin >= 0 && s.legalInOverMin >= 0 && s.over60Min === Math.max(0, s.legalOverMin - 3600); }));
  const sn = C.snapshotOf(j0);
  t('締めの控えに期間と、給与の入力（法定内残業・60時間超・夜勤の回数・所定日数・記号ごとの回数）が入る', sn.period.from === '2026-12-01' && sn.rows[0].nightShiftCount === 1 && sn.rows[0].schedDays === 4 && sn.rows[0].counts['有'] === 1 && 'legalInOverMin' in sn.rows[0] && 'over60Min' in sn.rows[0]);
  t('CSV の見出しの列は変えない', C.buildCsv(j0, {}).summary.split('\r\n')[0] === C.SUMMARY_HEAD.join(','));
}

console.log('\n— 9. v4 手で入れた有休の使用（leave_uses・L8） —');
{
  const paidRow = (d, min) => ({ staff_id: 'sT01', work_date: '2026-12-' + d, seq: 9, kind: 'paid', start_at: null, end_at: null, break_min: 0, paid_min: min, office: 'facility', symbol: '有' });
  const U = (sid, d, days, extra) => Object.assign({ id: 'u-' + sid + d, staff_id: sid, use_date: '2026-12-' + d, days }, extra || {});
  const base = sched({ 2: '早', 9: '早' }).rows.concat([paidRow('05', 480)]);
  const pun = [P('sT01', 'in', '2026-12-02', '7:00'), P('sT01', 'out', '2026-12-02', '16:00')];
  const mk2 = (uses) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: base, punches: pun, days: [], config: {}, now: NOW, leave_uses: uses });
  const m0 = month(base, pun);
  t('leave_uses が無い・空の配列・形の違う値の時は、結果が1バイトも変わらない', JSON.stringify(mk2(undefined)) === JSON.stringify(m0) && JSON.stringify(mk2([])) === JSON.stringify(m0) && JSON.stringify(mk2('x')) === JSON.stringify(m0));
  const m1 = mk2([U('sT01', '05', 1), U('sT01', '12', 1), U('sT01', '13', 0.5), U('sT01', '09', 1), U('sT01', '14', 1, { voided_at: '2026-12-15T00:00:00Z' }), U('sT01', '15', 2), { id: 'x', staff_id: 'sT01', use_date: '2027-01-02', days: 1 }]);
  const s1 = sumOf(m1, 'sT01');
  t('シフトの有休の行がある日（12/5）は手入力を足さない（1日・480分のまま・印なし）', dayOf(m1, 'sT01', '2026-12-05').paidDays === 1 && dayOf(m1, 'sT01', '2026-12-05').paidMin === 480 && !dayOf(m1, 'sT01', '2026-12-05').leaveUse);
  t('予定の無い日の手入力の1日は480分・半日は240分（日数は入れたまま）', dayOf(m1, 'sT01', '2026-12-12').paidMin === 480 && dayOf(m1, 'sT01', '2026-12-12').paidDays === 1 && dayOf(m1, 'sT01', '2026-12-13').paidMin === 240 && dayOf(m1, 'sT01', '2026-12-13').paidDays === 0.5);
  t('予定（早 7-16・実働480分）のある日の手入力の1日は、その日の所定480分・1日（比の式で0.5日にしない）', dayOf(m1, 'sT01', '2026-12-09').paidMin === 480 && dayOf(m1, 'sT01', '2026-12-09').paidDays === 1, dayOf(m1, 'sT01', '2026-12-09'));
  t('手入力を数えた日にだけ leaveUse の印（id と日数）', dayOf(m1, 'sT01', '2026-12-12').leaveUse.id === 'u-sT0112' && dayOf(m1, 'sT01', '2026-12-13').leaveUse.days === 0.5 && !('leaveUse' in dayOf(m1, 'sT01', '2026-12-02')));
  t('取り消した使用・日数の形の違う使用（2日）・期間の外の使用は数えない', !dayOf(m1, 'sT01', '2026-12-14') && !dayOf(m1, 'sT01', '2026-12-15') && !m1.people[0].days.some((d) => d.date > '2026-12-31'));
  t('月の有休日数 1＋1＋0.5＋1＝3.5日・有休時間 480＋480＋240＋480＝1680分', s1.paidDays === 3.5 && s1.paidMin === 1680, [s1.paidDays, s1.paidMin]);
  t('有休の日は所定日数に入り、予定のある日の手入力の有休は欠勤・打刻なしの日に数えない', s1.schedDays === sumOf(m0, 'sT01').schedDays + 2 && s1.noPunchDays === sumOf(m0, 'sT01').noPunchDays - 1 && s1.absentDays === 0, [s1.schedDays, s1.noPunchDays]);
  const sn = C.snapshotOf(m1).rows.find((r) => r.staff_id === 'sT01');
  t('締めの控え（給与の att）に有休日数・有休時間が入る', sn.paidDays === 3.5 && sn.paidMin === 1680, sn);
  t('月の合計の有休時間にも入る', m1.totals.paidMin === m0.totals.paidMin + 1200);
  const csv = C.buildCsv(m1, { extraCols: true });
  t('CSV の見出しの列は変えない（手入力の有休が無い月と同じ見出し）', csv.summary.split('\r\n')[0] === C.buildCsv(m0, { extraCols: true }).summary.split('\r\n')[0] && csv.daily.split('\r\n')[0] === C.buildCsv(m0, { extraCols: true }).daily.split('\r\n')[0]);
  t('日ごとの明細に手入力の有休の日の行（有）が出る', csv.daily.split('\r\n').some((l) => l.indexOf('9001,2026-12-12,') === 0 && /,有,/.test(l)));
  const m2 = mk2([U('sT09', '12', 1)]);
  t('名簿に無い職員の手入力の使用も落とさない（名簿に無い記録の印）', m2.people.some((p) => p.staff.staff_id === 'sT09' && p.staff.missingStaff && p.sum.paidDays === 1));
  const m3 = mk2([U('sT01', '12', 1), U('sT01', '12', 0.5)]);
  t('同じ人・同じ日の2行目は数えない（DB も1行だけ）', dayOf(m3, 'sT01', '2026-12-12').paidDays === 1);
}

console.log('\n— 9b. 半日有休の日に予定の終わりの後まで働いた分（本人指示 2026-12-14「計算を直して」）—');
{
  /* 早 7:00〜16:00（休憩60分・実働480分）の日に午前を手入力の有休（半日＝240分）にして、12:00 に出て 17:30 まで働き残業を認めた。
     有休240分＋実働330分＝570分で予定の480分を90分超える。前は実働330分だけを予定と比べて残業0分（どこにも払われない）だった */
  const d = YM + '-03';
  const rows = sched({ 3: '早' }).rows;
  const pun = [P('sT01', 'in', d, '12:00'), P('sT01', 'out', d, '17:30')];
  const lu = [{ id: 'h1', staff_id: 'sT01', use_date: d, days: 0.5 }];
  const ok = [{ staff_id: 'sT01', work_date: d, overtime_ok: true }];
  const mk = (days, uses) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: rows, punches: pun, days, config: { variableMonth: true }, now: NOW, leave_uses: uses });
  const m1 = mk(ok, lu), x1 = dayOf(m1, 'sT01', d), s1 = sumOf(m1, 'sT01');
  t('実働330分・有休240分（半日）', x1.workMin === 330 && x1.paidMin === 240 && x1.paidDays === 0.5, [x1.workMin, x1.paidMin, x1.paidDays]);
  t('予定を超えた90分を残業に数える（塊の残業も90分）', x1.blocks[0].overtimeMin === 90 && s1.overtimeMin === 90, [x1.blocks[0].overtimeMin, s1.overtimeMin]);
  t('実働は8時間に届かないので法定内残業90分・法定外0分', s1.legalInOverMin === 90 && s1.legalOverMin === 0, [s1.legalInOverMin, s1.legalOverMin]);
  t('遅刻は有休で埋まるので0分（今までどおり）', s1.lateMin === 0, s1.lateMin);
  t('所定内＋法定内＋法定外＋休日＝実働（4つの和がそろう）', s1.schedInMin + s1.legalInOverMin + s1.legalOverMin + s1.holidayMin === s1.workMin, s1);
  const m2 = mk([], lu), s2 = sumOf(m2, 'sT01');
  t('残業を認めていない日は予定の終わりで切るので残業0分（今までどおり）', s2.overtimeMin === 0 && dayOf(m2, 'sT01', d).workMin === 240, [s2.overtimeMin, dayOf(m2, 'sT01', d).workMin]);
  const m3 = mk(ok, []), s3 = sumOf(m3, 'sT01');
  t('有休の無い日は遅れて来て残業した分を今までどおり相殺する（残業0分）', s3.overtimeMin === 0 && dayOf(m3, 'sT01', d).workMin === 330, [s3.overtimeMin]);
  const inW = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: rows, punches: [P('sT01', 'in', d, '11:00'), P('sT01', 'out', d, '16:00')], days: ok, config: { variableMonth: true }, now: NOW, leave_uses: lu });
  t('予定の時刻の中だけで働いた日（11:00〜16:00・実働300分＋有休240分）は、予定を超えて見えても残業にしない', sumOf(inW, 'sT01').overtimeMin === 0 && sumOf(inW, 'sT01').lateMin === 0, sumOf(inW, 'sT01'));
  /* 反証レビュー（2026-12-14）: 予定の後に中抜けがある日は、中抜けを上限に入れない */
  const gapM = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: rows, punches: [P('sT01', 'in', d, '12:00'), P('sT01', 'out', d, '16:00'), P('sT01', 'in', d, '17:00'), P('sT01', 'out', d, '17:30')], days: ok, config: { variableMonth: true }, now: NOW, leave_uses: lu });
  t('予定の後に中抜け60分があって 17:00〜17:30 に戻った日は、予定の外で数えた30分だけ残業にする（中抜けを入れない）', sumOf(gapM, 'sT01').overtimeMin === 30 && dayOf(gapM, 'sT01', d).workMin === 270, [sumOf(gapM, 'sT01').overtimeMin, dayOf(gapM, 'sT01', d).workMin]);
  t('塊の数えない印 outMin は結果の JSON に出さない', JSON.stringify(dayOf(gapM, 'sT01', d).blocks[0]).indexOf('outMin') < 0);
  /* 分割勤務（A 8〜12・B 13〜17）で午後を有休、A の早出 7:00〜8:00 を認め、B は予定の中だけ: 足す残業は A に付ける */
  const W = (seq, s, e) => ({ staff_id: 'sT01', work_date: d, seq, kind: 'work', start_at: d + 'T' + s + ':00+09:00', end_at: d + 'T' + e + ':00+09:00', break_min: 0, office: 'facility' });
  const spl = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: [W(1, '08:00', '12:00'), W(2, '13:00', '17:00')], punches: [P('sT01', 'in', d, '7:00'), P('sT01', 'out', d, '10:00'), P('sT01', 'in', d, '13:00'), P('sT01', 'out', d, '15:00')], days: [{ staff_id: 'sT01', work_date: d, early_ok: true }], config: { variableMonth: true }, now: NOW, leave_uses: lu });
  const sb = dayOf(spl, 'sT01', d).blocks;
  t('分割勤務で前の塊の早出の分は前の塊の残業にし、予定の中だけで働いた後ろの塊には付けない', sb.length === 2 && sb[0].overtimeMin === 60 && sb[1].overtimeMin === 0 && sumOf(spl, 'sT01').legalInOverMin === 60, sb.map((x) => [x.workMin, x.overtimeMin]));
  const m4 = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: sched({ 3: '有 12-17' }).rows, punches: pun, days: ok, config: { variableMonth: true }, now: NOW, leave_uses: lu });
  const r4 = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: sched({ 3: '有 12-17' }).rows, punches: pun, days: ok, config: { variableMonth: true }, now: NOW });
  t('シフトの有休の行のある日は足さない（手入力の有休が無い時と残業が同じ）', sumOf(m4, 'sT01').overtimeMin === sumOf(r4, 'sT01').overtimeMin, [sumOf(m4, 'sT01').overtimeMin, sumOf(r4, 'sT01').overtimeMin]);
}

{ /* シフトのタイミー枠のマスの数字はデイの人数（2026-12-04）。予定・記号の警告にしない。数字でない値と、タイミー枠でない行の数字は今までどおり */
  const tStaff = [{ id: 'sTm1', name: 'タイミー介', mainDivision: '訪問', active: true }, { id: 'sTm2', name: '試験 丁', mainDivision: '施設', active: true }];
  const r = C.buildSchedule({ ym: YM, plan: { cells: { sTm2: { 3: '2' } }, subCells: { sTm1: { '通所': { 1: '2', 2: '０', 3: '9-14', 4: '休' } } } }, nextPlan: {}, staff: tStaff, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } });
  const tw = r.warnings.filter((w) => w.staff_id === 'sTm1');
  t('タイミー枠の数字（2・全角０）は記号の警告に出ない', tw.length === 0, tw);
  t('タイミー枠の数字の日は予定の行を作らない', !r.rows.some((x) => x.staff_id === 'sTm1' && (x.work_date === '2026-12-01' || x.work_date === '2026-12-02')));
  t('タイミー枠の 9-14 は今までどおり予定になる', r.rows.some((x) => x.staff_id === 'sTm1' && x.kind === 'work'), r.rows.filter((x) => x.staff_id === 'sTm1'));
  t('タイミー枠でない行の数字は今までどおり警告に出る', r.warnings.some((w) => w.staff_id === 'sTm2'));
  /* 人数として数えるのは通所の行だけ（シフト作成と同じ）。主の行（訪問）の数字は今までどおり警告 */
  const r2 = C.buildSchedule({ ym: YM, plan: { cells: { sTm1: { 5: '3' } }, subCells: { sTm1: { '通所': { 1: '2' } } } }, nextPlan: {}, staff: tStaff, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } });
  t('タイミー枠の主の行（通所でない）の数字は警告に出る', r2.warnings.some((w) => w.staff_id === 'sTm1' && w.date === '2026-12-05'), r2.warnings);
  t('タイミー枠の通所の行の数字は警告に出ない', !r2.warnings.some((w) => w.staff_id === 'sTm1' && w.date === '2026-12-01'), r2.warnings);
}

console.log('\n— 人ごとの休憩（本人の希望で長く取る人・2026-12-09 本人指示）—');
{
  const d0 = YM + '-08';
  const rows = sched({ 8: '遅' }, { 8: '遅' }).rows;
  const pun = [P('sT01', 'in', d0, '11:45'), P('sT01', 'out', d0, '21:03'), P('sT02', 'in', d0, '11:45'), P('sT02', 'out', d0, '21:03')];
  const m0 = month(rows, pun), m1 = month(rows, pun, [], { staffBreak: { sT01: 120 } });
  const b0 = dayOf(m0, 'sT01', d0), b1 = dayOf(m1, 'sT01', d0), o1 = dayOf(m1, 'sT02', d0);
  t('遅番 12:00〜21:00: 既定は休憩1時間で8時間', b0.workMin === 480, b0.workMin);
  t('休憩120分の人は7時間（ほかの人は8時間のまま）', b1.workMin === 420 && o1.workMin === 480, [b1.workMin, o1.workMin]);
  t('fillConfig は形の正しい人だけ残し、無い時は鍵を作らない', JSON.stringify(C.fillConfig({ staffBreak: { sT01: 120, sT02: 500, 'x y': 60, sT03: 1.5 } }).staffBreak) === '{"sT01":120}' && !('staffBreak' in C.fillConfig({})) && !('staffBreak' in C.fillConfig({ staffBreak: { a: -1 } })));
  const short = month(sched({ 9: '9-15' }).rows, [P('sT01', 'in', YM + '-09', '9:00'), P('sT01', 'out', YM + '-09', '15:00')], [], { staffBreak: { sT01: 120 } });
  t('6時間ちょうどは休憩120分の人でも引かない', dayOf(short, 'sT01', YM + '-09').workMin === 360, dayOf(short, 'sT01', YM + '-09').workMin);
  const nm = month(sched({ 10: '(21', 11: '8)' }).rows, [P('sT01', 'in', YM + '-10', '21:00'), P('sT01', 'out', YM + '-11', '8:00')]);
  const nb = month(sched({ 10: '(21', 11: '8)' }).rows, [P('sT01', 'in', YM + '-10', '21:00'), P('sT01', 'out', YM + '-11', '8:00')], [], { staffBreak: { sT01: 0 } });
  const ot = month(rows, [P('sT01', 'in', d0, '11:50'), P('sT01', 'out', d0, '22:00')], [{ staff_id: 'sT01', work_date: d0, overtime_ok: true }], { staffBreak: { sT01: 120 } });
  const otb = dayOf(ot, 'sT01', d0);
  t('休憩120分の人は所定も7時間で、予定の終わりの後に認めた1時間は残業に数える', otb.workMin === 480 && otb.schedWorkMin === 420 && otb.blocks[0].overtimeMin === 60, [otb.workMin, otb.schedWorkMin, otb.blocks[0].overtimeMin]);
  const ns = month([], [P('sT01', 'in', YM + '-12', '9:00'), P('sT01', 'out', YM + '-12', '18:00')], [], { staffBreak: { sT01: 120 } });
  t('予定の無い勤務は人ごとの休憩を当てない（シフトの休憩の決まりのまま）', dayOf(ns, 'sT01', YM + '-12').workMin === 480, dayOf(ns, 'sT01', YM + '-12').workMin);
  const ed = month(rows, pun, [{ staff_id: 'sT01', work_date: d0, break_min: 30 }], { staffBreak: { sT01: 120 } });
  t('事務所が日の休憩を直した日はその値が先', dayOf(ed, 'sT01', d0).workMin === 510, dayOf(ed, 'sT01', d0).workMin);
  const pl = month(sched({ 15: '有', 16: '有' }, { 15: '有' }).rows, [], [], { staffBreak: { sT01: 120 } });
  t('休憩120分の人のシフトの有休1日は7時間（ほかの人は8時間のまま）', dayOf(pl, 'sT01', YM + '-15').paidMin === 420 && dayOf(pl, 'sT02', YM + '-15').paidMin === 480 && sumOf(pl, 'sT01').paidDays === 2, [dayOf(pl, 'sT01', YM + '-15').paidMin, dayOf(pl, 'sT02', YM + '-15').paidMin, sumOf(pl, 'sT01').paidDays]);
  const pl0 = month(sched({ 15: '有' }).rows, [], []);
  t('鍵の無い時の有休1日は今までどおり8時間', dayOf(pl0, 'sT01', YM + '-15').paidMin === 480);
  t('夜勤の休憩は人ごとの休憩で変えない', dayOf(nm, 'sT01', YM + '-10').workMin === dayOf(nb, 'sT01', YM + '-10').workMin);
}

{ /* 同じ分の退勤と出勤（訪問の続けての支援）は退勤を先にして組む（2026-12-15） */
  const d = YM + '-20';
  const sm = month(sched({ 20: '9-17' }).rows, [P('sT01', 'in', d, '9:00'), P('sT01', 'in', d, '10:30'), P('sT01', 'out', d, '10:30'), P('sT01', 'out', d, '12:00'), P('sT01', 'in', d, '13:00'), P('sT01', 'out', d, '17:00')]);
  const sd = dayOf(sm, 'sT01', d), fl = sd.blocks.reduce((a, b) => a.concat(b.flags), []);
  t('同じ分の「退勤・出勤」は前の組を閉じてから次の組を始める（実働7h・打刻漏れなし）', sd.workMin === 420 && !fl.includes('missing_in') && !fl.includes('missing_out'), [sd.workMin, fl]);
  /* 反証レビュー: 出勤が開いていない時の同じ分の「出勤・退勤」（押し間違えの打ち消し）は今までの順のまま */
  const d2 = YM + '-21';
  const um = month(sched({ 20: '9-17', 21: '9-17' }).rows, [P('sT01', 'in', d, '9:00'), P('sT01', 'out', d, '17:00'), P('sT01', 'in', d, '17:05'), P('sT01', 'out', d, '17:05'), P('sT01', 'in', d2, '9:00'), P('sT01', 'out', d2, '17:00')]);
  const ufl = [d, d2].reduce((a, x) => a.concat(dayOf(um, 'sT01', x).blocks.reduce((b, k) => b.concat(k.flags), [])), []);
  t('開いていない時の同じ分の「出勤・退勤」は退勤漏れにしない', !ufl.includes('missing_out') && !ufl.includes('missing_in'), ufl);
}

{ /* 法定外休日の勤務の印（kintai_days.hol_out・代表者の決定 2026-12-15「印を作って freee と同じに」） */
  const cells = {}, pun = [];
  for (let d = 1; d <= 26; d++) {
    if (new Date(Date.UTC(2026, 11, d)).getUTCDay() === 0) continue;   /* 日曜は休み */
    cells[d] = '9-18'; const ds = YM + '-' + String(d).padStart(2, '0');
    pun.push(P('sT01', 'in', ds, '9:00'), P('sT01', 'out', ds, '18:00'));
  }
  const rows = sched(cells).rows;
  const base = month(rows, pun, []), s0 = sumOf(base, 'sT01');
  const hd = [{ staff_id: 'sT01', work_date: YM + '-24', hol_out: true }, { staff_id: 'sT01', work_date: YM + '-25', hol_out: true }, { staff_id: 'sT01', work_date: YM + '-26', hol_out: true }];
  const hm = month(rows, pun, hd), s1 = sumOf(hm, 'sT01');
  t('印の無い月は今までどおり: 23日×8h が変形の総枠を超えた分だけ法定外', s0.legalOverMin === s0.frameOverMin && s0.frameOverMin > 0 && s0.schedDays === 23, [s0.legalOverMin, s0.frameOverMin, s0.schedDays]);
  t('印の3日は数えた実働を全部時間外（480分×3）にし、総枠・所定日数に入れない', s1.legalOverMin === 1440 && s1.frameOverMin === 0 && s1.schedDays === 20 && s1.workMin === s0.workMin && s1.legalInOverMin === 0, [s1.legalOverMin, s1.frameOverMin, s1.schedDays]);
  t('印の日の行に holOut が付き、日の法定外は実働と同じ', dayOf(hm, 'sT01', YM + '-24').holOut === true && dayOf(hm, 'sT01', YM + '-24').legalOverMin === 480 && dayOf(base, 'sT01', YM + '-24').holOut === undefined);
  t('時間の区分の和は総労働のまま', s1.schedInMin + s1.legalInOverMin + s1.legalOverMin + s1.holidayMin === s1.workMin, [s1.schedInMin, s1.legalInOverMin, s1.legalOverMin]);
  /* hol_out が false・文字の 'true' は印なし（合計は印の無い時と同じ） */
  const fs0 = sumOf(month(rows, pun, [{ staff_id: 'sT01', work_date: YM + '-24', hol_out: false }]), 'sT01'), fs1 = sumOf(month(rows, pun, [{ staff_id: 'sT01', work_date: YM + '-24', hol_out: 'true' }]), 'sT01');
  t('印が false・文字の true の時の合計は印の無い時と同じ', JSON.stringify(fs0) === JSON.stringify(s0) && JSON.stringify(fs1) === JSON.stringify(s0));
  /* 予定の無い日の勤務にも効く（法定内の残業でなく時間外） */
  const np = pun.concat([P('sT01', 'in', YM + '-27', '9:00'), P('sT01', 'out', YM + '-27', '15:30')]);
  const n0 = sumOf(month(rows, np, []), 'sT01'), n1 = sumOf(month(rows, np, [{ staff_id: 'sT01', work_date: YM + '-27', hol_out: true }]), 'sT01');
  const nday = dayOf(month(rows, np, [{ staff_id: 'sT01', work_date: YM + '-27', hol_out: true }]), 'sT01', YM + '-27');
  t('予定の無い日に印を付けると、その日の実働は全部時間外（法定内の残業にしない）', nday.legalOverMin === nday.workMin && nday.workMin > 0 && n1.legalOverMin - n0.legalOverMin >= nday.workMin - (n0.legalOverMin - s0.legalOverMin) && n1.legalInOverMin <= n0.legalInOverMin, [nday.workMin, n0.legalOverMin, n1.legalOverMin, n0.legalInOverMin, n1.legalInOverMin]);
  /* 法定休日に当たる日は法定休日が先（時間外に重ねない） */
  const sun = YM + '-27';   /* 日曜 */
  const lh = month(rows, np, [{ staff_id: 'sT01', work_date: sun, hol_out: true }], { legal_holiday: 0 });
  t('法定休日の日は法定休日が先で、時間外に重ねない', dayOf(lh, 'sT01', sun).holidayMin === dayOf(lh, 'sT01', sun).workMin && dayOf(lh, 'sT01', sun).legalOverMin === 0, [dayOf(lh, 'sT01', sun).holidayMin, dayOf(lh, 'sT01', sun).legalOverMin]);
  /* 反証レビュー（2026-12-15）: 印の日は所定の日でないので、遅刻・早退・欠勤・予定の無い勤務の警告に数えない */
  const lp = pun.filter((p) => !(p.at.startsWith(YM + '-24') || p.at.startsWith(YM + '-23T15'))).concat([P('sT01', 'in', YM + '-24', '11:00'), P('sT01', 'out', YM + '-24', '15:00')]);
  const le0 = sumOf(month(rows, lp, []), 'sT01'), le1 = sumOf(month(rows, lp, [{ staff_id: 'sT01', work_date: YM + '-24', hol_out: true }]), 'sT01');
  t('印の日の遅刻・早退は数えない（印が無ければ今までどおり数える）', le0.lateCount === 1 && le0.earlyLeaveCount === 1 && le1.lateCount === 0 && le1.earlyLeaveCount === 0 && le1.lateMin === 0, [le0.lateCount, le0.earlyLeaveCount, le1.lateCount, le1.earlyLeaveCount]);
  const ab = pun.filter((p) => !p.at.startsWith(YM + '-24') && !p.at.startsWith(YM + '-23T15'));
  const ab0 = sumOf(month(rows, ab, [{ staff_id: 'sT01', work_date: YM + '-24', day_mark: 'absent' }]), 'sT01'), ab1 = sumOf(month(rows, ab, [{ staff_id: 'sT01', work_date: YM + '-24', day_mark: 'absent', hol_out: true }]), 'sT01');
  t('印の日は欠勤に数えない（印が無ければ欠勤1日）', ab0.absentDays === 1 && ab1.absentDays === 0, [ab0.absentDays, ab1.absentDays]);
  t('印の日の予定の無い勤務は給与の警告（予定の無い勤務の実働）に積まない', n1.noSchedWorkMin === n0.noSchedWorkMin - nday.workMin && n0.noSchedWorkMin >= nday.workMin, [n0.noSchedWorkMin, n1.noSchedWorkMin, nday.workMin]);
  /* 変形なしでも印の日は全部時間外 */
  const v0 = month(rows, pun, hd, { variableMonth: false });
  t('変形なしでも印の日は全部時間外', dayOf(v0, 'sT01', YM + '-25').legalOverMin === 480);
}

{ /* 早出の日の時間の区分（2026-12-17 本人指示の freee との突き合わせで判明）: 1日8時間を超えた分は予定の外の時間から先に時間外にする */
  const d = YM + '-20';
  const em = month(sched({ 20: '9-18' }).rows, [P('sT01', 'in', d, '8:00'), P('sT01', 'out', d, '18:00')], [{ staff_id: 'sT01', work_date: d, early_from: new Date(Date.parse(d + 'T08:00:00+09:00')).toISOString() }]);
  const es = sumOf(em, 'sT01'), ed = dayOf(em, 'sT01', d);
  t('1時間の早出は時間外60分だけで、法定内残業に重ねない（所定内は480分のまま）', ed.workMin === 540 && es.legalOverMin === 60 && es.legalInOverMin === 0 && es.schedInMin === 480 && es.schedInMin + es.legalInOverMin + es.legalOverMin + es.holidayMin === es.workMin, [ed.workMin, es.schedInMin, es.legalInOverMin, es.legalOverMin]);
  /* 時刻を決めずに全部認めた日は打刻どおり（変えていないことの見張り） */
  const oa = month(sched({ 20: '9-18' }).rows, [P('sT01', 'in', d, '9:00'), P('sT01', 'out', d, '20:00')], [{ staff_id: 'sT01', work_date: d, overtime_ok: true }]);
  t('時刻を決めずに全部認めた日は今までどおり打刻どおり（残業120分）', C.jstHM(dayOf(oa, 'sT01', d).blocks[0].countEnd) === '20:00' && dayOf(oa, 'sT01', d).blocks[0].overtimeMin === 120);
}

console.log('\n— 日の窓の休憩あり・なし（案B・代表者の決定 2026-12-18）：早退の日の休憩と時間単位の有休 —');
{
  const d = '2026-12-09', s = sched({ 9: '早' }).rows;
  const run = (outHm, br, hourly) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: s, punches: [P('sT01', 'in', d, '7:00'), P('sT01', 'out', d, outHm)],
    days: br == null ? [] : [{ staff_id: 'sT01', work_date: d, break_min: br }], absences: hourly ? [{ id: 'a' + (++pid), staff_id: 'sT01', date: d, kind: 'hourly_paid', minutes: hourly }] : [],
    leave_uses: [], config: { hourlyPaidLeave: true }, now: NOW });
  const w = (m) => dayOf(m, 'sT01', d).workMin, pd = (m) => sumOf(m, 'sT01').hourlyPaidEffMin;
  t('前提: 早の予定は 7:00〜16:00・休憩60分', dayOf(run('16:00'), 'sT01', d).blocks[0].schedBreak === 60);
  t('自動: 13時に帰った日（ちょうど6時間）は休憩を引かない＝実働6時間・有休3時間のうち2時間だけ効く', w(run('13:00', null, 180)) === 360 && pd(run('13:00', null, 180)) === 120);
  t('休憩あり（60）: 13時に帰った日は実働5時間・有休3時間が全部効く', w(run('13:00', 60, 180)) === 300 && pd(run('13:00', 60, 180)) === 180);
  t('自動: 12時に帰った日（休憩の前）は実働5時間・有休3時間が全部効く', w(run('12:00', null, 180)) === 300 && pd(run('12:00', null, 180)) === 180);
  t('休憩なし（0）: 14時に帰った日は休憩を引かない＝実働7時間', w(run('14:00', 0)) === 420 && w(run('14:00')) === 360);
}

console.log('\n— 認めた残業の日ごとの切り捨て（otFloorMin・代表者の決定 2026-12-18「freee に合わせる」）—');
{
  const d = YM + '-20', s = sched({ 20: '9-18' }).rows, iso = (hm) => new Date(Date.parse(d + 'T' + hm + ':00+09:00')).toISOString();
  const run = (outHm, dayRow, cfg) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: s, punches: [P('sT01', 'in', d, '9:00'), P('sT01', 'out', d, outHm)],
    days: dayRow ? [Object.assign({ staff_id: 'sT01', work_date: d }, dayRow)] : [], absences: [], leave_uses: [], config: cfg || {}, now: NOW });
  const ot = (m) => dayOf(m, 'sT01', d).blocks[0].overtimeMin, ce = (m) => C.jstHM(dayOf(m, 'sT01', d).blocks[0].countEnd);
  t('鍵の無い時・0 の時は今までどおり（18:12 は残業12分）', ot(run('18:12', { overtime_ok: true })) === 12 && JSON.stringify(sumOf(run('18:12', { overtime_ok: true }, { otFloorMin: 0 }), 'sT01')) === JSON.stringify(sumOf(run('18:12', { overtime_ok: true }), 'sT01')) && ce(run('18:12', { overtime_ok: true }, { otFloorMin: 0 })) === '18:12');
  t('fillConfig: 15・30 だけ鍵を作り、ほか（0・10・文字）は作らない', C.fillConfig({ otFloorMin: 30 }).otFloorMin === 30 && C.fillConfig({ otFloorMin: 15 }).otFloorMin === 15 && !('otFloorMin' in C.fillConfig({ otFloorMin: 0 })) && !('otFloorMin' in C.fillConfig({ otFloorMin: 10 })) && !('otFloorMin' in C.fillConfig({ otFloorMin: '30' })));
  const F = { otFloorMin: 30 };
  t('30分: 打刻どおり認めた 18:12 は 18:00 まで（残業0）', ot(run('18:12', { overtime_ok: true }, F)) === 0 && ce(run('18:12', { overtime_ok: true }, F)) === '18:00');
  t('30分: 打刻どおり認めた 19:47 は 19:30 まで（残業90分）', ot(run('19:47', { overtime_ok: true }, F)) === 90 && ce(run('19:47', { overtime_ok: true }, F)) === '19:30');
  t('30分: 打刻どおり認めた 20:00 ちょうどは 20:00 のまま（残業120分）', ot(run('20:00', { overtime_ok: true }, F)) === 120);
  t('30分: この時刻まで認める 19:20 は 19:00 まで（残業60分）', ot(run('19:40', { ot_until: iso('19:20') }, F)) === 60);
  t('30分: 認めていない残業は今までどおり予定の終わりまで（残業0・要確認の印は残る）', ot(run('19:40', null, F)) === 0 && dayOf(run('19:40', null, F), 'sT01', d).blocks[0].flags.indexOf('overtime') >= 0);
  t('30分: 切り捨てた分は「数えなかった時間」に入る（18:47 → 17分）', dayOf(run('18:47', { overtime_ok: true }, F), 'sT01', d).blocks[0].uncountedMin === 17);
  t('30分: 予定の中の早退は変えない（17:10 退勤は早退50分）', dayOf(run('17:10', null, F), 'sT01', d).blocks[0].earlyLeaveMin === 50);
  t('15分: 18:44 は 18:30 まで（残業30分）', ot(run('18:44', { overtime_ok: true }, { otFloorMin: 15 })) === 30);
  t('丸めの単位15分と一緒: 18:44 は切り上げ 18:45 の後に30分で切り捨て 18:30（残業30分）', ot(run('18:44', { overtime_ok: true }, { otFloorMin: 30, roundUnitMin: 15 })) === 30);
  /* 反証レビュー 2026-12-18: 切り捨てで拘束が6時間以下になっても休憩は引く（実働が増えない） */
  const late = (inHm, outHm, cfg) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: s, punches: [P('sT01', 'in', d, inHm), P('sT01', 'out', d, outHm)],
    days: [{ staff_id: 'sT01', work_date: d, overtime_ok: true }], absences: [], leave_uses: [], config: cfg || {}, now: NOW });
  const wk = (m) => dayOf(m, 'sT01', d).workMin;
  t('12:05〜18:10（認めた）: 切り捨てても休憩60分を引き、実働は切り捨てた10分だけ減る（305→295）', wk(late('12:05', '18:10')) === 305 && wk(late('12:05', '18:10', F)) === 295, [wk(late('12:05', '18:10')), wk(late('12:05', '18:10', F))]);
  t('12:00〜18:20（認めた）: 切り捨てても実働は増えない（320→300）', wk(late('12:00', '18:20')) === 320 && wk(late('12:00', '18:20', F)) === 300, [wk(late('12:00', '18:20')), wk(late('12:00', '18:20', F))]);
  /* 人ごとの切り捨て（otFloorStaff・全体の設定より先） */
  t('fillConfig: 人ごとは 0・15・30 だけ残し、形の違う値は捨てる', JSON.stringify(C.fillConfig({ otFloorStaff: { sT01: 30, sT02: 0, sT03: 10, 'a b': 30 } }).otFloorStaff) === JSON.stringify({ sT01: 30, sT02: 0 }) && !('otFloorStaff' in C.fillConfig({ otFloorStaff: { x: 5 } })));
  t('人ごと30分（全体は切り捨てない）: その人の 19:47 は 19:30 まで（残業90分）', ot(run('19:47', { overtime_ok: true }, { otFloorStaff: { sT01: 30 } })) === 90);
  t('人ごと0（全体は30分）: その人は切り捨てない（19:47 で残業107分）', ot(run('19:47', { overtime_ok: true }, { otFloorMin: 30, otFloorStaff: { sT01: 0 } })) === 107);
  t('人ごとにほかの人だけ（全体は30分）: この人は全体の30分（残業90分）', ot(run('19:47', { overtime_ok: true }, { otFloorMin: 30, otFloorStaff: { sT02: 0 } })) === 90);
}

console.log('\n— 予定の手直しの休憩を人ごとの休憩より先にする（2026-12-20）—');
{
  const d = YM + '-21';
  const W = (sid, dd, s0, e0, br) => ({ staff_id: sid, work_date: dd, kind: 'work', start_at: new Date(at(dd, s0)).toISOString(), end_at: new Date(at(dd, e0)).toISOString(), break_min: br, office: 'facility', symbol: '' });
  const rows = [W('sT01', d, '9:00', '18:00', 60)];
  const pun = [P('sT01', 'in', d, '9:00'), P('sT01', 'out', d, '18:00')];
  const run = (edits) => C.computeMonth(Object.assign({ ym: YM, staff: K_STAFF, schedule: rows, punches: pun, days: [], config: { staffBreak: { sT01: 120 } }, now: NOW }, edits === undefined ? {} : { schedEdits: edits }));
  const E = (o) => Object.assign({ staff_id: 'sT01', work_date: d, off: false, start_at: rows[0].start_at, end_at: rows[0].end_at, break_min: 60 }, o || {});
  const b = (m) => dayOf(m, 'sT01', d);
  t('手直しの無い日は今までどおり人ごとの休憩（120分）で7時間', b(run()).workMin === 420 && b(run()).schedWorkMin === 420, [b(run()).workMin, b(run()).schedWorkMin]);
  t('手直しで休憩60分を入れた日は、その60分で8時間・所定も8時間・残業0', b(run([E()])).workMin === 480 && b(run([E()])).schedWorkMin === 480 && b(run([E()])).blocks[0].overtimeMin === 0, [b(run([E()])).workMin, b(run([E()])).schedWorkMin]);
  t('手直しの休憩0分も手直しの値を使う（予定の行の休憩0なら拘束9時間でも休憩0で9時間）', (() => { const r0 = [Object.assign({}, rows[0], { break_min: 0 })]; const m = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: r0, punches: pun, days: [], config: { staffBreak: { sT01: 120 } }, now: NOW, schedEdits: [E({ break_min: 0 })] }); return b(m).workMin === 540; })());
  t('休みの手直し（off）・休憩が数でない手直し・ほかの日の手直しは今までどおり', b(run([E({ off: true })])).workMin === 420 && b(run([E({ break_min: null })])).workMin === 420 && b(run([E({ work_date: YM + '-22' })])).workMin === 420 && b(run([E({ staff_id: 'sT02' })])).workMin === 420);
  t('schedEdits が無い・空・配列でない時は、合計が今と1バイトも変わらない', JSON.stringify(run().people) === JSON.stringify(run([]).people) && JSON.stringify(run().people) === JSON.stringify(run('x').people));
  t('人ごとの休憩の無い人には効かない（予定の休憩のまま）', JSON.stringify(C.computeMonth({ ym: YM, staff: K_STAFF, schedule: rows, punches: pun, days: [], config: {}, now: NOW, schedEdits: [E()] }).people) === JSON.stringify(C.computeMonth({ ym: YM, staff: K_STAFF, schedule: rows, punches: pun, days: [], config: {}, now: NOW }).people));
  t('blocksOf は第3引数を省いても今までどおり（人ごとの休憩を当てる）', C.blocksOf(rows, C.fillConfig({ staffBreak: { sT01: 120 } }))[0].breakMin === 120 && C.blocksOf(rows, C.fillConfig({ staffBreak: { sT01: 120 } }), { ['sT01|' + d]: true })[0].breakMin === 60);
}

console.log('\n— 打刻が2組以上の日も、認めていない予定の外の分を数えない（2026-12-20）—');
{
  const d = YM + '-23';
  const W = (s0, e0, br) => ({ staff_id: 'sT02', work_date: d, kind: 'work', start_at: new Date(at(d, s0)).toISOString(), end_at: new Date(at(d, e0)).toISOString(), break_min: br || 0, office: 'visit', symbol: '' });
  const iso2 = (hm) => new Date(at(d, hm)).toISOString();
  const run = (rows, hms, dayRow, cfg) => {
    const pun = []; for (let i = 0; i < hms.length; i += 2) { pun.push(P('sT02', 'in', d, hms[i])); pun.push(P('sT02', 'out', d, hms[i + 1])); }
    return dayOf(C.computeMonth({ ym: YM, staff: K_STAFF, schedule: rows, punches: pun, days: dayRow ? [Object.assign({ staff_id: 'sT02', work_date: d }, dayRow)] : [], config: cfg || {}, now: NOW }), 'sT02', d);
  };
  const R = [W('7:00', '9:00')], H = ['6:30', '9:03', '10:41', '12:03'];
  const n0 = run(R, H);
  t('予定 7:00〜9:00・打刻 6:30>9:03>10:41>12:03・承認なし → 120分（9:00〜9:03 の3分も数えない）', n0.workMin === 120 && n0.blocks[0].overtimeMin === 0, [n0.workMin, n0.blocks[0].overtimeMin]);
  t('承認なしの日は早出・残業の確認の印が今までどおり付き、数えなかった時間は 235−120＝115分', n0.blocks[0].flags.indexOf('early') >= 0 && n0.blocks[0].flags.indexOf('overtime') >= 0 && n0.uncountedMin === 115, [n0.blocks[0].flags, n0.uncountedMin]);
  const n1 = run(R, H, { ot_until: iso2('11:38') });
  t('「11:38 まで認める」→ 7:00〜9:03 と 10:41〜11:38 で180分（残業60分）', n1.workMin === 180 && n1.blocks[0].overtimeMin === 60, [n1.workMin, n1.blocks[0].overtimeMin]);
  const n2 = run(R, H, { overtime_ok: true });
  t('残業を全部認めた日 → 終わりは打刻どおり（早出は認めていないので 7:00 から）205分', n2.workMin === 205, n2.workMin);
  const n3 = run(R, H, { overtime_ok: true, early_ok: true });
  t('早出も残業も全部認めた日 → 打刻どおり235分', n3.workMin === 235, n3.workMin);
  const n4 = run(R, H, { early_from: iso2('6:45'), ot_until: iso2('11:38') });
  t('「6:45 から・11:38 まで認める」→ 195分', n4.workMin === 195, n4.workMin);
  const n5 = run(R, ['6:00', '6:20', '6:30', '9:00']);
  t('予定の開始より前に終わった組と、開始をまたぐ組（承認なし）→ 7:00〜9:00 の120分だけ', n5.workMin === 120, n5.workMin);
  const n6 = run(R, H, { overtime_ok: true }, { otFloorMin: 30 });
  t('残業を全部認めた日の切り捨て30分 → 終わりは 12:00 まで（9:00 から180分で切る）202分', n6.workMin === 202 && C.jstHM(n6.blocks[0].countEnd) === '12:00', [n6.workMin, n6.blocks[0].countEnd && C.jstHM(n6.blocks[0].countEnd)]);
  const n7 = run(R, H, { ot_until: iso2('11:38') }, { roundUnitMin: 15 });
  t('丸めの単位15分と「11:38 まで認める」→ 180分（丸めた値は丸めない値より短くならない）', n7.workMin === 180, n7.workMin);
  /* 今と変わらない場面 */
  t('打刻が1組の日は今までどおり（6:30〜9:03・承認なし → 120分・残業の承認で 123分）', run(R, ['6:30', '9:03']).workMin === 120 && run(R, ['6:30', '9:03'], { overtime_ok: true }).workMin === 123);
  const RL = [W('7:00', '12:00')];
  t('全部の組が予定の中の日は今までどおり（7:00〜9:00・10:00〜12:00 → 240分・中抜けは休憩に数える）', run(RL, ['7:00', '9:00', '10:00', '12:00']).workMin === 240 && run(RL, ['7:00', '9:00', '10:00', '12:00']).blocks[0].uncountedMin === 0);
  t('遅刻・早退の印と分は今までどおり（7:20〜9:00・10:00〜11:30 → 遅刻20分・早退30分・190分）', (() => { const x = run(RL, ['7:20', '9:00', '10:00', '11:30']); return x.workMin === 190 && x.blocks[0].lateMin === 20 && x.blocks[0].earlyLeaveMin === 30; })());
  t('予定の無い勤務は打刻どおり（2組で 6:30〜9:03・10:41〜12:03 → 235分）', run([], H).workMin === 235, run([], H).workMin);
}

console.log('\n— 予定を使わず打刻どおりに数える人（設定の freeStaff・2026-12-20 案C）—');
{
  const FS = { freeStaff: { sT02: true } };
  const d = YM + '-08', rows = sched({}, { 8: '9-17' }).rows;
  const vis = [P('sT02', 'in', d, '8:30'), P('sT02', 'out', d, '10:00'), P('sT02', 'in', d, '10:30'), P('sT02', 'out', d, '12:00'), P('sT02', 'in', d, '13:00'), P('sT02', 'out', d, '16:30')];
  const m0 = month(rows, vis), m1 = month(rows, vis, [], FS), s0 = sumOf(m0, 'sT02'), s1 = sumOf(m1, 'sT02');
  t('前提: 予定 9-17 の日に打刻3組・設定なしは予定で切る（早出の印・早退）', s0.workMin < 390 && s0.earlyLeaveMin > 0 && s0.reviewCount > 0, [s0.workMin, s0.earlyLeaveMin, s0.reviewCount]);
  t('予定 9-17 の日に打刻3組 → 打刻どおり 90＋90＋210＝390分・所定内＝実働・法定内残業0', s1.workMin === 390 && s1.schedInMin === 390 && s1.legalInOverMin === 0 && s1.legalOverMin === 0, [s1.workMin, s1.schedInMin, s1.legalInOverMin, s1.legalOverMin]);
  t('遅刻・早退0・要確認0・予定の無い勤務の印なし', s1.lateMin === 0 && s1.earlyLeaveMin === 0 && s1.lateCount === 0 && s1.earlyLeaveCount === 0 && s1.reviewCount === 0 && dayOf(m1, 'sT02', d).flags.indexOf('no_schedule') < 0, [s1.lateMin, s1.earlyLeaveMin, s1.reviewCount, dayOf(m1, 'sT02', d).flags]);
  t('予定を無視した日の塊は overtimeMin 0・予定の無い勤務の実働に足さない', dayOf(m1, 'sT02', d).blocks.every((b) => b.overtimeMin === 0 && !b.sched) && s1.noSchedWorkMin === 0 && s1.overtimeMin === 0);
  t('打刻の組の出勤漏れ・退勤漏れの印は今までどおり', (() => { const m = month(rows, [P('sT02', 'in', d, '9:00')], [], FS); return dayOf(m, 'sT02', d).flags.indexOf('missing_out') >= 0 && sumOf(m, 'sT02').reviewCount === 1; })());
  const dn = YM + '-12', ns = [P('sT02', 'in', dn, '9:00'), P('sT02', 'out', dn, '12:00')];
  const n0 = month([], ns), n1 = month([], ns, [], FS);
  t('予定の無い日の勤務: 設定なしは no_schedule・noSchedWorkMin 180', dayOf(n0, 'sT02', dn).flags.indexOf('no_schedule') >= 0 && sumOf(n0, 'sT02').noSchedWorkMin === 180 && sumOf(n0, 'sT02').legalInOverMin === 180);
  t('予定の無い日の勤務: 打刻どおりの人は no_schedule なし・noSchedWorkMin 0・所定内180・要確認0', dayOf(n1, 'sT02', dn).flags.indexOf('no_schedule') < 0 && sumOf(n1, 'sT02').noSchedWorkMin === 0 && sumOf(n1, 'sT02').schedInMin === 180 && sumOf(n1, 'sT02').legalInOverMin === 0 && sumOf(n1, 'sT02').reviewCount === 0);
  const lg = month(rows, [P('sT02', 'in', d, '7:00'), P('sT02', 'out', d, '19:00')], [], FS), sl = sumOf(lg, 'sT02');
  t('1日8時間超は法定外: 7:00〜19:00（休憩60）＝660分 → 法定外180・所定内480・法定内残業0', sl.workMin === 660 && sl.legalOverMin === 180 && sl.schedInMin === 480 && sl.legalInOverMin === 0, [sl.workMin, sl.legalOverMin, sl.schedInMin, sl.legalInOverMin]);
  /* 有休・休暇のある日は予定を今までどおり使う（その人の結果が丸ごと同じ） */
  const pOf = (m) => JSON.stringify(m.people.find((x) => x.staff.staff_id === 'sT02'));
  const runL = (cfg, extra) => C.computeMonth(Object.assign({ ym: YM, staff: K_STAFF, schedule: rows, punches: [], days: [], config: cfg, now: NOW }, extra));
  const lu1 = { leave_uses: [{ id: 'lu1', staff_id: 'sT02', use_date: d, days: 1 }] };
  t('手入力の有休1日の日は予定ありの時と同じ（paidMin・paidDays・所定日数）', pOf(runL({}, lu1)) === pOf(runL(FS, lu1)) && sumOf(runL(FS, lu1), 'sT02').paidMin === 420 && sumOf(runL(FS, lu1), 'sT02').paidDays === 1, sumOf(runL(FS, lu1), 'sT02').paidMin);
  const hp = { absences: [{ id: 'ah1', staff_id: 'sT02', date: d, kind: 'hourly_paid', minutes: 120 }], punches: [P('sT02', 'in', d, '11:00'), P('sT02', 'out', d, '17:00')] };
  t('時間単位の有休（2時間）と 11:00〜17:00 の打刻の日は予定ありの時と同じ（効く分＝予定の実働420−予定の中で働いた360＝60分）', pOf(runL({ hourlyPaidLeave: true }, hp)) === pOf(runL({ hourlyPaidLeave: true, freeStaff: { sT02: true } }, hp)) && sumOf(runL({ hourlyPaidLeave: true, freeStaff: { sT02: true } }, hp), 'sT02').hourlyPaidEffMin === 60);
  const sp = sched({}, { 8: '有', 9: '9-17' }).rows;
  const runS = (cfg) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: sp, punches: [P('sT02', 'in', YM + '-09', '9:00'), P('sT02', 'out', YM + '-09', '17:00')], days: [], config: cfg, now: NOW });
  const sp0 = sumOf(runS({}), 'sT02'), sp1 = sumOf(runS(FS), 'sT02');
  t('シフトの有休の行の日は同じ分数（paidMin・paidDays）・その日は予定を使う', sp0.paidMin === sp1.paidMin && sp0.paidDays === sp1.paidDays && sp1.paidMin > 0 && dayOf(runS(FS), 'sT02', YM + '-08').paidMin === dayOf(runS({}), 'sT02', YM + '-08').paidMin, [sp0.paidMin, sp1.paidMin]);
  t('有休の無い隣の日（9-17 を予定どおり）は打刻どおり 480−60＝420分・所定日数は有休の日だけ', sp1.workMin === 420 && sp1.schedInMin === 420 && sp0.schedDays === 2 && sp1.schedDays === 1, [sp1.workMin, sp0.schedDays, sp1.schedDays]);
  /* 打刻どおりの人でない人は変わらない */
  const both = [P('sT01', 'in', d, '6:30'), P('sT01', 'out', d, '18:30')].concat(vis), rb = sched({ 8: '日1' }, { 8: '9-17' }).rows;
  const b0 = month(rb, both), b1 = month(rb, both, [], FS);
  t('freeStaff でない人（試験 甲）の結果は1バイトも変わらない', JSON.stringify(b0.people.find((x) => x.staff.staff_id === 'sT01')) === JSON.stringify(b1.people.find((x) => x.staff.staff_id === 'sT01')));
  t('freeStaff が空・無い時は結果が同じ', JSON.stringify(month(rb, both)) === JSON.stringify(month(rb, both, [], { freeStaff: {} })) && JSON.stringify(month(rb, both)) === JSON.stringify(month(rb, both, [], { freeStaff: { sT02: false } })));
  t('fillConfig は値が true の鍵だけ残し、無い時は鍵を作らない', JSON.stringify(C.fillConfig({ freeStaff: { sT01: true, sT02: 1, sT03: 'true', 'x y': true, sT04: false } }).freeStaff) === '{"sT01":true}' && !('freeStaff' in C.fillConfig({})) && !('freeStaff' in C.fillConfig({ freeStaff: { a: false } })) && !('freeStaff' in C.fillConfig({ freeStaff: [true] })));
  t('cleanFreeStaff を外から使える', typeof C.cleanFreeStaff === 'function' && C.cleanFreeStaff(null) === null);
  /* 反証レビュー 2026-12-20: 夜勤の予定のある日は予定を残す（休憩・深夜・夜勤の回数・夜勤手当を変えない） */
  const dN = YM + '-10', dN1 = YM + '-11';
  const NR = [{ staff_id: 'sT02', work_date: dN, kind: 'night', start_at: new Date(at(dN, '17:00')).toISOString(), end_at: new Date(at(dN1, '9:00')).toISOString(), break_min: 120, office: 'visit', symbol: '夜' }];
  const NP = [P('sT02', 'in', dN, '17:00'), P('sT02', 'out', dN1, '9:00')];
  const nt0 = month(NR, NP), nt1 = month(NR, NP, [], FS);
  t('夜勤 17:00〜翌9:00・休憩120分の日は、設定の有無でその人の結果が丸ごと同じ（実働840・夜勤1回）', pOf(nt0) === pOf(nt1) && sumOf(nt1, 'sT02').workMin === 840 && sumOf(nt1, 'sT02').nightShiftCount === 1, [sumOf(nt1, 'sT02').workMin, sumOf(nt1, 'sT02').nightShiftCount]);
  /* 仕様として残す動き: 予定のある日に打刻が無くても、打刻なし・欠勤・まだ出勤していないに出ない */
  const np0 = month(rows, []), np1 = month(rows, [], [], FS);
  t('前提: 設定なしは予定 9-17 の日に打刻が無いと打刻なし1日・要確認1', sumOf(np0, 'sT02').noPunchDays === 1 && sumOf(np0, 'sT02').reviewCount === 1);
  t('打刻どおりの人は予定 9-17 の日に打刻が無くても、打刻なし0・欠勤0・要確認0・その日の行も出ない', sumOf(np1, 'sT02').noPunchDays === 0 && sumOf(np1, 'sT02').absentDays === 0 && sumOf(np1, 'sT02').reviewCount === 0 && !dayOf(np1, 'sT02', d));
}

console.log('\n— 手当と別に支給する残業の印（kintai_days.ot_sep・統合 0240・代表者の決定 2026-12-21）—');
{
  /* 印の日の時間外を sepOverMin に数える（legalOverMin の内数）。印の無い月は 0・ほかの鍵は印があっても変わらない */
  const NV = { variableMonth: false };
  const pOf = (m, sid) => { const p = JSON.parse(JSON.stringify(m.people.find((x) => x.staff.staff_id === sid))); delete p.sum.sepOverMin; p.days.forEach((x) => { delete x.otSep; if (x.note) delete x.note.ot_sep; }); return JSON.stringify(p); };   /* 日の行の note は渡した日の行そのもの */
  /* (1) 9-18 の日に 20:00 まで残業を認めた日が2日（12/15・12/16）。12/15 だけ印 */
  const r1 = sched({ 15: '9-18', 16: '9-18', 17: '9-18' }).rows;
  const p1 = [P('sT01', 'in', YM + '-15', '9:00'), P('sT01', 'out', YM + '-15', '20:00'), P('sT01', 'in', YM + '-16', '9:00'), P('sT01', 'out', YM + '-16', '20:00'), P('sT01', 'in', YM + '-17', '9:00'), P('sT01', 'out', YM + '-17', '18:00')];
  const ok2 = [{ staff_id: 'sT01', work_date: YM + '-15', overtime_ok: true }, { staff_id: 'sT01', work_date: YM + '-16', overtime_ok: true }];
  const m0 = month(r1, p1, ok2, NV), m1 = month(r1, p1, ok2.map((x) => x.work_date === YM + '-15' ? Object.assign({ ot_sep: true }, x) : x), NV);
  t('印の無い月は sepOverMin 0（鍵はある）', sumOf(m0, 'sT01').sepOverMin === 0 && sumOf(m0, 'sT02').sepOverMin === 0);
  t('印の日（12/15）の時間外 120分だけが sepOverMin・時間外は2日で 240分', sumOf(m1, 'sT01').sepOverMin === 120 && sumOf(m1, 'sT01').legalOverMin === 240, [sumOf(m1, 'sT01').sepOverMin, sumOf(m1, 'sT01').legalOverMin]);
  t('印があっても sepOverMin のほかの鍵と日の行は同じ（印の日の行に otSep が付くだけ）', pOf(m0, 'sT01') === pOf(m1, 'sT01') && dayOf(m1, 'sT01', YM + '-15').otSep === true && dayOf(m1, 'sT01', YM + '-16').otSep === undefined && dayOf(m0, 'sT01', YM + '-15').otSep === undefined);
  t('印が false・文字の true・数の 1 は印なし', ['x', false, 'true', 1].every((v) => sumOf(month(r1, p1, ok2.map((x) => x.work_date === YM + '-15' ? Object.assign({ ot_sep: v }, x) : x), NV), 'sT01').sepOverMin === 0));
  t('締めの控えの行に sepOverMin が入る（印の無い人は 0）', C.snapshotOf(m1).rows.find((r) => r.staff_id === 'sT01').sepOverMin === 120 && C.snapshotOf(m0).rows.every((r) => r.sepOverMin === 0));
  /* (2) 週40時間の超過は、印の日の予定の外の分だけ（予定の中の分は入れない）: 12/7〜11 は 9-18（8h×5＝40h）・12/12（土）は 9-13 の予定で 9-14 まで残業を認めた */
  const c2 = { 7: '9-18', 8: '9-18', 9: '9-18', 10: '9-18', 11: '9-18', 12: '9-13' }, p2 = [];
  for (const d of [7, 8, 9, 10, 11]) { const ds = YM + '-' + String(d).padStart(2, '0'); p2.push(P('sT01', 'in', ds, '9:00'), P('sT01', 'out', ds, '18:00')); }
  p2.push(P('sT01', 'in', YM + '-12', '9:00'), P('sT01', 'out', YM + '-12', '14:00'));
  const w1 = month(sched(c2).rows, p2, [{ staff_id: 'sT01', work_date: YM + '-12', overtime_ok: true, ot_sep: true }], NV);
  t('週の超過 300分のうち、印の日の予定の外の 60分だけが sepOverMin（予定の 240分は入れない）', sumOf(w1, 'sT01').legalOverMin === 300 && sumOf(w1, 'sT01').sepOverMin === 60, [sumOf(w1, 'sT01').legalOverMin, sumOf(w1, 'sT01').sepOverMin]);
  /* (3) 法定内残業のまま（時間外でない）の分は入れない: 9-15 の予定（6時間・休憩なし）で 9-17 まで認めた日（実働 7h＝8時間の内） */
  const r3 = sched({}, { 15: '9-15' }).rows, p3 = [P('sT02', 'in', YM + '-15', '9:00'), P('sT02', 'out', YM + '-15', '17:00')];
  const s3 = sumOf(month(r3, p3, [{ staff_id: 'sT02', work_date: YM + '-15', overtime_ok: true, ot_sep: true }]), 'sT02');
  t('法定内残業の分（時間外 0）は sepOverMin 0', s3.legalOverMin === 0 && s3.legalInOverMin > 0 && s3.sepOverMin === 0, [s3.legalOverMin, s3.legalInOverMin, s3.sepOverMin]);
  /* (4) 月の30分丸めの後の時間外を超えない: 20分の時間外は丸めて 0 */
  const r4 = sched({ 15: '9-18' }).rows, p4 = [P('sT01', 'in', YM + '-15', '9:00'), P('sT01', 'out', YM + '-15', '18:20')];
  const s4 = sumOf(month(r4, p4, [{ staff_id: 'sT01', work_date: YM + '-15', overtime_ok: true, ot_sep: true }], { variableMonth: false, monthRound30: true }), 'sT01');
  t('月の30分丸めで時間外が 0 になる月は sepOverMin も 0（丸めた時間外を超えない）', s4.legalOverMin === 0 && s4.sepOverMin === 0, [s4.legalOverMin, s4.sepOverMin]);
  /* (5) 法定外休日の勤務の日に印: その日の時間外（実働の全部）が入る */
  const r5 = sched({ 15: '9-18' }).rows, p5 = p4.concat([P('sT01', 'in', YM + '-20', '9:00'), P('sT01', 'out', YM + '-20', '13:00')]);
  const s5 = sumOf(month(r5, p5, [{ staff_id: 'sT01', work_date: YM + '-20', hol_out: true, ot_sep: true }], NV), 'sT01');
  t('法定外休日の勤務の日に印: その日の実働 240分が全部 sepOverMin', s5.sepOverMin === 240 && s5.legalOverMin >= 240, [s5.sepOverMin, s5.legalOverMin]);
  /* (6) 変形あり（既定）: 印の日の日の法定外は入り、0 以上・時間外以下 */
  const s6 = sumOf(month(r1, p1, [{ staff_id: 'sT01', work_date: YM + '-15', overtime_ok: true, ot_sep: true }, ok2[1]]), 'sT01');
  t('変形あり: 印の日の時間外 120分', s6.sepOverMin === 120 && s6.sepOverMin <= s6.legalOverMin, [s6.sepOverMin, s6.legalOverMin]);
  /* (7) 予定の無い日の勤務に印（変形なし）: その日の時間外（8時間を超えた分）が入る */
  const p7 = [P('sT01', 'in', YM + '-21', '8:00'), P('sT01', 'out', YM + '-21', '19:00')];
  const s7 = sumOf(month([], p7, [{ staff_id: 'sT01', work_date: YM + '-21', ot_sep: true }], NV), 'sT01');
  t('予定の無い日の勤務に印: 8時間を超えた 120分が sepOverMin', s7.sepOverMin === 120 && s7.legalOverMin === 120, [s7.sepOverMin, s7.legalOverMin, s7.workMin]);
  /* (8) 月の30分丸め（反証レビュー 2026-12-21）: 時間外 100分が全部印の日 → 丸めた後の 120分を全部別に支給。印が一部の月は丸めた後の時間外で切るだけ */
  const R30 = { variableMonth: false, monthRound30: true };
  const r8 = sched({ 15: '9-18', 16: '9-18' }).rows;
  const p8 = [P('sT01', 'in', YM + '-15', '9:00'), P('sT01', 'out', YM + '-15', '19:40')];
  const s8 = sumOf(month(r8, p8, [{ staff_id: 'sT01', work_date: YM + '-15', overtime_ok: true, ot_sep: true }], R30), 'sT01');
  t('丸めあり・時間外 100分が全部印の日 → 時間外 120分・sepOverMin 120（丸めで切り上がった分も別に支給）', s8.legalOverMin === 120 && s8.sepOverMin === 120, [s8.legalOverMin, s8.sepOverMin]);
  const p8b = p8.concat([P('sT01', 'in', YM + '-16', '9:00'), P('sT01', 'out', YM + '-16', '19:00')]);
  const d8b = [{ staff_id: 'sT01', work_date: YM + '-15', overtime_ok: true, ot_sep: true }, { staff_id: 'sT01', work_date: YM + '-16', overtime_ok: true }];
  const s8b = sumOf(month(r8, p8b, d8b, R30), 'sT01');
  t('丸めあり・印が一部（100分＋印なし60分＝160→180分）→ sepOverMin は印の日の 100分のまま', s8b.legalOverMin === 180 && s8b.sepOverMin === 100, [s8b.legalOverMin, s8b.sepOverMin]);
  t('丸めなしの同じ月は sepOverMin 100（今までどおり）', sumOf(month(r8, p8, [{ staff_id: 'sT01', work_date: YM + '-15', overtime_ok: true, ot_sep: true }], NV), 'sT01').sepOverMin === 100);
  /* (9) 予定を使わず打刻どおりに数える人（freeStaff）の塊: 集計では予定の無い勤務に数えない（sepOverMin 0）ので、直す窓・決める窓も「予定の無い勤務の日」として✔︎を使わせない（kintai.js の otSepNoSched・反証レビュー 2026-12-21） */
  const KJ = fs.readFileSync(path.join(__dirname, '..', '..', 'kintai.js'), 'utf8');
  const iNs = KJ.indexOf('  function otSepNoSched('), noSchedOf = iNs >= 0 ? new Function(KJ.slice(iNs, KJ.indexOf('\n', iNs)) + '\nreturn otSepNoSched;')() : null;
  const d9 = YM + '-12', p9 = [P('sT02', 'in', d9, '8:00'), P('sT02', 'out', d9, '19:00')];
  const m9f = month([], p9, [{ staff_id: 'sT02', work_date: d9, ot_sep: true }], { variableMonth: false, freeStaff: { sT02: true } }), m9 = month([], p9, [], NV);
  t('打刻どおりに数える人の塊は予定の無い勤務に当たらない（✔︎を使わせない）・ふつうの人の予定の無い勤務は当たる', !!noSchedOf && noSchedOf(dayOf(m9f, 'sT02', d9).blocks) === false && noSchedOf(dayOf(m9, 'sT02', d9).blocks) === true);
  t('打刻どおりに数える人の予定の無い日に印があっても sepOverMin は 0（集計に効かない＝窓で使わせない理由）', sumOf(m9f, 'sT02').sepOverMin === 0 && sumOf(m9f, 'sT02').legalOverMin > 0, [sumOf(m9f, 'sT02').sepOverMin, sumOf(m9f, 'sT02').legalOverMin]);
}

console.log('\n— 10. freee の打刻で見つけた組み方の直し（2026-11-25） —');
{
  /* 同じ分の退勤と出勤: 訪問の合間に 10:30 退勤・10:30 出勤（打刻の並びは出勤が先でも） */
  const s = sched({}, { 8: '9-17' }).rows;
  const m = month(s, [
    P('sT02', 'in', '2026-12-08', '9:30'), P('sT02', 'in', '2026-12-08', '10:30'), P('sT02', 'out', '2026-12-08', '10:30'), P('sT02', 'out', '2026-12-08', '12:00')
  ]);
  const d = dayOf(m, 'sT02', '2026-12-08');
  t('同じ分の退勤と出勤は退勤を先に組む（9:30-10:30＋10:30-12:00＝150分・漏れの印なし）', d.workMin === 150 && !d.blocks[0].flags.includes('missing_out') && !d.blocks[0].flags.includes('missing_in'), [d.workMin, d.blocks[0].flags]);
  /* 分割の予定を1組で通した日 */
  const s2 = sched({ 4: '7-9 17-21' }).rows;
  const m2 = month(s2, [P('sT01', 'in', '2026-12-04', '6:31'), P('sT01', 'out', '2026-12-04', '21:10')]);
  const d2 = dayOf(m2, 'sT01', '2026-12-04');
  t('分割の予定 7-9・17-21 を 6:31〜21:10 の1組で通した日は 2h＋4h（間は数えない）', d2.blocks.length === 2 && d2.blocks[0].workMin === 120 && d2.blocks[1].workMin === 240, d2.blocks.map((b) => [b.workMin, b.flags]));
  t('その日は漏れの印を出さない・打刻は前の塊に出勤・後ろの塊に退勤', d2.blocks.every((b) => !b.flags.includes('missing_out') && !b.flags.includes('missing_in')) && d2.blocks[0].punches.length === 1 && d2.blocks[0].punches[0].kind === 'in' && d2.blocks[1].punches.length === 1 && d2.blocks[1].punches[0].kind === 'out', d2.blocks.map((b) => b.punches.map((q) => q.kind)));
  t('前の塊は予定の終わり 9:00 まで・後ろの塊は予定の始まり 17:00 から数える', C.jstHM(d2.blocks[0].countEnd) === '09:00' && C.jstHM(d2.blocks[1].countStart) === '17:00', d2.blocks.map((b) => [C.jstHM(b.countStart), C.jstHM(b.countEnd)]));
  /* 今までどおりの道: 分割の予定でそれぞれ打刻した日は変わらない／退勤漏れ＋翌日の出勤漏れ（別の日の塊）は割る */
  const m3 = month(s2, [P('sT01', 'in', '2026-12-04', '6:58'), P('sT01', 'out', '2026-12-04', '9:01'), P('sT01', 'in', '2026-12-04', '16:59'), P('sT01', 'out', '2026-12-04', '21:00')]);
  t('分割の予定でそれぞれ打刻した日は今までどおり 2h＋4h', dayOf(m3, 'sT01', '2026-12-04').blocks.map((b) => b.workMin).join() === '120,240');
  const s4 = sched({ 1: '早', 2: '早' }).rows;
  const m4 = month(s4, [P('sT01', 'in', '2026-12-01', '7:00'), P('sT01', 'out', '2026-12-02', '16:00')]);
  t('別の日の塊にまたがる組は今までどおり割る（1日目は退勤漏れ・2日目は出勤漏れ）', dayOf(m4, 'sT01', '2026-12-01').blocks[0].flags.includes('missing_out') && dayOf(m4, 'sT01', '2026-12-02').blocks[0].flags.includes('missing_in'));
  /* 反証レビュー（2026-11-25）の指摘の試験 */
  const iso4 = (hm) => new Date(at('2026-12-04', hm)).toISOString();
  const m5 = month(s2, [P('sT01', 'in', '2026-12-04', '6:00'), P('sT01', 'out', '2026-12-04', '21:50')], [{ staff_id: 'sT01', work_date: '2026-12-04', early_from: iso4('6:00'), ot_until: iso4('21:50') }]);
  const d5 = dayOf(m5, 'sT01', '2026-12-04');
  t('1組で通した日も時刻で認めた早出・残業が効く（6:00-9:00＋17:00-21:50＝470分・早出/残業の印なし）', d5.workMin === 470 && d5.blocks.every((b) => !b.flags.includes('early') && !b.flags.includes('overtime')), d5.blocks.map((b) => [b.workMin, b.flags]));
  const sE = sched({ 9: '早' }).rows;
  const sec = (hm, s) => new Date(at('2026-12-09', hm) + s * 1000).toISOString();
  const m6 = month(sE, [P('sT01', 'in', '2026-12-09', '7:00'), P('sT01', 'out', '2026-12-09', '16:00'), Object.assign(P('sT01', 'in', '2026-12-09', '16:20'), { at: sec('16:20', 10) }), Object.assign(P('sT01', 'out', '2026-12-09', '16:20'), { at: sec('16:20', 40) })]);
  t('秒まである打刻は本当の順番で組む（16:20:10 出勤・16:20:40 退勤の押し直しに漏れの印を出さない）', dayOf(m6, 'sT01', '2026-12-09').blocks.every((b) => !b.flags.includes('missing_in') && !b.flags.includes('missing_out')), dayOf(m6, 'sT01', '2026-12-09').blocks.map((b) => b.flags));
  const m7 = month(s2, [P('sT01', 'in', '2026-12-04', '8:00'), P('sT01', 'out', '2026-12-04', '18:00')]);
  const d7f = dayOf(m7, 'sT01', '2026-12-04').blocks;
  t('塊の途中の出勤・退勤（8:00-18:00）は今までどおり割って漏れの印を出す', d7f[0].flags.includes('missing_out') && d7f[1].flags.includes('missing_in'), d7f.map((b) => b.flags));
  const s8 = s2.map((r) => r.staff_id === 'sT01' && r.work_date === '2026-12-04' && /T17:00/.test(new Date(Date.parse(r.start_at) + 9 * 3600e3).toISOString()) ? Object.assign({}, r, { kind: 'night', end_at: '2026-12-05T09:00:00+09:00' }) : r);
  const m8 = month(s8, [P('sT01', 'in', '2026-12-04', '6:31'), P('sT01', 'out', '2026-12-04', '21:10')]);
  t('片方が夜勤の塊の日は割る直しを当てない（漏れの印を出す）', dayOf(m8, 'sT01', '2026-12-04').blocks.some((b) => b.night) && dayOf(m8, 'sT01', '2026-12-04').blocks.some((b) => b.flags.includes('missing_out') || b.flags.includes('missing_in')), dayOf(m8, 'sT01', '2026-12-04').blocks.map((b) => [b.night, b.flags]));
  const s9 = sched({ 4: '7-9 12-13 17-21' }).rows;
  const m9 = month(s9, [P('sT01', 'in', '2026-12-04', '6:55'), P('sT01', 'out', '2026-12-04', '21:05')]);
  t('間に別の塊がある日は今までどおり割る', dayOf(m9, 'sT01', '2026-12-04').blocks.length === 3 && dayOf(m9, 'sT01', '2026-12-04').blocks.some((b) => b.flags.includes('missing_out') || b.flags.includes('missing_in')), dayOf(m9, 'sT01', '2026-12-04').blocks.map((b) => b.flags));
}

console.log('\n— 10. v6 休憩の打刻（設定 breakPunch・2026-11-24 ROOT-v6-break-nudge-leave.md の 1） —');
{
  const BS = (sid, d, hm) => P(sid, 'break_start', d, hm), BE = (sid, d, hm) => P(sid, 'break_end', d, hm);
  const D = (n) => '2026-12-' + String(n).padStart(2, '0');
  const base = sched({ 1: '早', 2: '早', 3: '(22', 4: '8)', 5: '早', 6: '早', 7: '早', 8: '早', 9: '早', 10: '早', 11: '早', 12: '早', 14: '早' }).rows;
  const io = (d, a, z) => [P('sT01', 'in', D(d), a), P('sT01', 'out', D(d), z)];
  /* 休憩の打刻を混ぜた架空の月（出勤・退勤は今の試験と同じ形） */
  const punIO = [...io(1, '7:00', '16:00'), ...io(2, '6:00', '16:00'), P('sT01', 'in', D(3), '22:00'), P('sT01', 'out', D(4), '8:00'), ...io(5, '7:00', '13:00'), ...io(7, '7:10', '16:20'), ...io(9, '7:00', '16:00'),
    P('sT02', 'in', D(1), '9:00'), P('sT02', 'out', D(1), '18:00')];
  const punBR = [BS('sT01', D(1), '12:00'), BE('sT01', D(1), '12:45'), BS('sT01', D(2), '6:10'), BE('sT01', D(2), '6:30'), BS('sT01', D(4), '2:00'), BE('sT01', D(4), '3:30'),
    BS('sT01', D(5), '10:00'), BE('sT01', D(5), '10:30'), BS('sT01', D(7), '12:00'), BE('sT01', D(7), '12:40'), BS('sT01', D(9), '12:00'), BS('sT02', D(1), '12:00'), BE('sT02', D(1), '13:00'), BE('sT02', D(1), '15:00')];
  const both = [...punIO, ...punBR];
  const mm = (pun, cfg, days, now) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: base, punches: pun, days: days || [], config: cfg || {}, now: now || NOW });
  const bl = (m, sid, d) => { const x = dayOf(m, sid, D(d)); return x && x.blocks[0]; };

  /* 不変: 鍵が無い・false の時は、休憩の打刻が混じっても答えが1つも変わらない（締めの控えも） */
  const m0 = mm(punIO, {}), mNo = mm(both, {}), mF = mm(both, { breakPunch: false }), mS = mm(both, { breakPunch: 'yes' });
  t('鍵が無い・false・真偽でない時は、休憩の打刻を混ぜても computeMonth の答えが1バイトも変わらない', JSON.stringify(mNo) === JSON.stringify(m0) && JSON.stringify(mF) === JSON.stringify(m0) && JSON.stringify(mS) === JSON.stringify(m0));
  t('鍵が無い時は締めの控え（snapshotOf）も同じ・config に breakPunch の鍵を作らない', JSON.stringify(C.snapshotOf(mNo)) === JSON.stringify(C.snapshotOf(m0)) && !('breakPunch' in mNo.config) && !('breakPunch' in C.fillConfig({ breakPunch: false })) && C.fillConfig({ breakPunch: true }).breakPunch === true);
  /* 締めた月分の数え直し: v6 より前に締めた控え（config に鍵なし）で、休憩の打刻が入った後に数え直しても snapshot.rows と同じ */
  const snap = C.snapshotOf(m0), re = mm(both, snap.config);
  t('締めた月分を控えの設定で数え直すと snapshot.rows と同じ（休憩の打刻が後から入っても）', JSON.stringify(C.snapshotOf(re).rows) === JSON.stringify(snap.rows));
  /* 今の試験の場面すべての出勤・退勤に、同じ日の休憩の組を混ぜても、鍵なしなら同じ */
  const wIO = [P('sT01', 'in', '2026-12-01', '6:50'), P('sT01', 'out', '2026-12-01', '16:10'), P('sT01', 'in', '2026-12-02', '21:55'), P('sT01', 'out', '2026-12-03', '8:05')];
  const w0 = month(sched({ 1: '早', 2: '(22', 3: '8)' }).rows, wIO);
  const w1 = month(sched({ 1: '早', 2: '(22', 3: '8)' }).rows, [...wIO, BS('sT01', '2026-12-01', '11:00'), BE('sT01', '2026-12-01', '11:30'), BS('sT01', '2026-12-03', '1:00')]);
  t('別の架空の月（早出・夜勤）でも、鍵なしなら休憩の打刻は読み飛ばす', JSON.stringify(w0) === JSON.stringify(w1));

  const m1 = mm(both, { breakPunch: true });
  const b1 = bl(m1, 'sT01', 1);
  t('早 7-16 に 12:00〜12:45 の休憩を打刻 → 休憩45分・実働495分（予定の60分は使わない）', b1.breakMin === 45 && b1.workMin === 495 && b1.flags.indexOf('breakopen') < 0, b1);
  t('休憩の打刻は塊の breakPunches に出し、punches（出勤・退勤）には入れない', b1.breakPunches.length === 2 && b1.breakPunches[0].kind === 'break_start' && b1.punches.every((q) => q.kind === 'in' || q.kind === 'out'));
  const b2 = bl(m1, 'sT01', 2);
  t('休憩が数えた区間の外（認めていない早出の 6:10〜6:30）だけ → 組なしとして今の休憩（60分）', b2.breakMin === 60 && b2.workMin === 480, b2);
  const b2b = bl(mm([...io(2, '6:00', '16:00'), BS('sT01', D(2), '6:50'), BE('sT01', D(2), '7:20')], { breakPunch: true }), 'sT01', 2);
  t('休憩が区間の頭に掛かる（6:50〜7:20・数えるのは7:00から）→ 区間で切って20分', b2b.breakMin === 20 && b2b.workMin === 520, b2b);
  const b3 = bl(m1, 'sT01', 3);
  t('夜勤 22-翌8 に 2:00〜3:30 の休憩 → 休憩90分・実働510分・深夜は 420−90＝330分', b3.night && b3.breakMin === 90 && b3.workMin === 510 && b3.nightMin === 330, b3);
  const b3b = bl(mm([P('sT01', 'in', D(3), '22:00'), BS('sT01', D(3), '23:30'), BE('sT01', D(4), '0:30'), P('sT01', 'out', D(4), '8:00')], { breakPunch: true }), 'sT01', 3);
  t('日をまたぐ休憩（23:30〜翌0:30）→ 60分・深夜は 420−60＝360分', b3b.breakMin === 60 && b3b.workMin === 540 && b3b.nightMin === 360, b3b);
  const b3c = bl(mm([P('sT01', 'in', D(1), '7:00'), BS('sT01', D(1), '22:15'), BE('sT01', D(1), '22:30'), P('sT01', 'out', D(1), '22:45')], { breakPunch: true }, [{ staff_id: 'sT01', work_date: D(1), overtime_ok: true }]), 'sT01', 1);
  t('日勤の塊でも、深夜に打刻した休憩は深夜の分から引く（残業を認めた 22:00〜22:45 の45分−休憩15分＝30分）', b3c.breakMin === 15 && b3c.nightMin === 30 && b3c.workMin === 930, b3c);
  const b5 = bl(m1, 'sT01', 5);
  t('境目: 拘束6時間ちょうど（7:00〜13:00）に30分の休憩を打刻 → 休憩30分・実働330分（6時間の線は使わない）', b5.breakMin === 30 && b5.workMin === 330, b5);
  const io5 = io(5, '7:00', '13:00'), b5n = bl(mm(io5, { breakPunch: true }), 'sT01', 5);
  t('境目: 6時間ちょうどで休憩の打刻が無い日は今の決まり（引かない・360分）', b5n.breakMin === 0 && b5n.workMin === 360 && JSON.stringify(b5n) === JSON.stringify(bl(mm(io5, {}), 'sT01', 5)));
  const z0 = bl(mm([...io(1, '7:00', '16:00'), BS('sT01', D(1), '12:00'), BE('sT01', D(1), '12:00')], { breakPunch: true }), 'sT01', 1);
  t('境目: 休憩0分（入ると戻るが同じ分）→ 組ありとして休憩0・実働540分（休憩不足は勤務の決まりの知らせに任せる）', z0.breakMin === 0 && z0.workMin === 540, z0);
  const R = require(path.join(ROOT, 'kintai-rules.js'));
  const z0m = mm([...io(1, '7:00', '16:00'), BS('sT01', D(1), '12:00'), BE('sT01', D(1), '12:00')], { breakPunch: true });
  const rr = R.checkMonth(z0m, {});
  t('休憩0分の日は、勤務の決まりの「休憩が足りない」に載る（計算では足さない）', JSON.stringify(rr).indexOf('break_short') >= 0, rr.totals);
  /* 丸め（15分）: 遅刻 7:07 の出勤は 7:00 に切り捨て・休憩は丸めない区間で決める */
  const b7r = bl(mm([...io(8, '7:07', '16:00'), BS('sT01', D(8), '12:00'), BE('sT01', D(8), '12:40')], { breakPunch: true, roundUnitMin: 15 }), 'sT01', 8);
  t('丸めあり（15分）: 7:07 の出勤 → 7:00 から・休憩40分 → 実働500分・遅刻0', b7r.breakMin === 40 && b7r.workMin === 500 && b7r.lateMin === 0, b7r);
  const b7 = bl(m1, 'sT01', 7);
  t('丸めなし: 遅刻 7:10〜早退ではない 16:20（残業は認めていない）・休憩40分 → 7:10〜16:00 の530分−40＝490分', b7.breakMin === 40 && b7.workMin === 490 && b7.lateMin === 10, b7);
  /* 終わりの無い休憩 → 今の休憩で数え、要確認 breakopen */
  const b9 = bl(m1, 'sT01', 9);
  t('休憩に入ったまま退勤 → 今の休憩（60分）で数え、要確認 breakopen「休憩から戻る打刻がありません」', b9.breakMin === 60 && b9.workMin === 480 && b9.flags.indexOf('breakopen') >= 0 && C.needsReview(b9) && C.FLAG_LABEL.breakopen === '休憩から戻る打刻がありません', b9);
  const rl = C.reviewList(m1).filter((x) => x.date === D(9) && x.staffId === 'sT01');
  t('要確認の一覧（reviewList）に breakopen の印で載る', rl.length === 1 && rl[0].marks.indexOf('breakopen') >= 0, rl);
  const M = require(path.join(ROOT, 'kintai-monitor.js'));
  const rb = M.boxes({ month: m1, reviewList: C.reviewList(m1) }).filter((x) => x.key === 'review')[0];
  t('ホームの「打刻漏れ・要確認」の箱に「休憩から戻る打刻がありません」の行が出る', rb.rows.some((x) => x.staff_id === 'sT01' && /12\/9 .*休憩から戻る打刻がありません/.test(x.text)), rb.rows);
  t('確認済みの印を付けた日は要確認から外れる', !C.needsReview(bl(mm(both, { breakPunch: true }, [{ staff_id: 'sT01', work_date: D(9), day_mark: 'checked' }]), 'sT01', 9)));
  /* 勤務中（まだ退勤していない）に休憩中 → 要確認にしない・表示には出す */
  const wk = bl(mm([P('sT01', 'in', D(9), '7:00'), BS('sT01', D(9), '12:00')], { breakPunch: true }, [], C.jstMs(D(9), 12 * 60 + 20)), 'sT01', 9);
  t('勤務中の休憩は breakopen にしない（表示の breakPunches には出す）', wk.working && wk.flags.indexOf('breakopen') < 0 && !C.needsReview(wk) && wk.breakPunches.length === 1, wk);
  /* 二度押し・始まりの無い戻る・塊をまたぐ組 */
  const s2 = bl(m1, 'sT02', 1);
  t('始まりの無い戻る（15:00）は読み飛ばす（9:00〜18:00・休憩60分の組だけ）', s2.breakMin === 60 && s2.workMin === 480 && s2.flags.indexOf('breakopen') < 0, s2);
  const dp = bl(mm([...io(1, '7:00', '16:00'), BS('sT01', D(1), '12:00'), BS('sT01', D(1), '12:05'), BE('sT01', D(1), '12:45')], { breakPunch: true }), 'sT01', 1);
  t('10分以内の入るの二度押しは後の方（12:05〜12:45＝40分）', dp.breakMin === 40 && dp.flags.indexOf('breakopen') < 0, dp);
  const cr = mm([...io(1, '7:00', '16:00'), BS('sT01', D(1), '15:50'), ...io(2, '7:00', '16:00'), BE('sT01', D(2), '7:10')], { breakPunch: true });
  t('休憩の組が塊をまたぐ（前の日の入る→次の日の戻る）は結ばない: 前の日は breakopen・次の日は今の休憩', bl(cr, 'sT01', 1).flags.indexOf('breakopen') >= 0 && bl(cr, 'sT01', 1).breakMin === 60 && bl(cr, 'sT01', 2).breakMin === 60 && bl(cr, 'sT01', 2).flags.indexOf('breakopen') < 0);
  /* 事務所が直した休憩（日の行の break_min）が優先・打刻した昼休み（gap）と二重にしない */
  t('事務所が休憩を直した日（30分）は直した方を使う（仮置き）', bl(mm(both, { breakPunch: true }, [{ staff_id: 'sT01', work_date: D(1), break_min: 30 }]), 'sT01', 1).breakMin === 30);
  const gp = bl(mm([...io(10, '7:00', '11:00'), ...io(10, '12:00', '16:00'), BS('sT01', D(10), '14:00'), BE('sT01', D(10), '14:15')], { breakPunch: true }), 'sT01', 10);
  t('退勤と出勤の間（11:00〜12:00）は数えた区間の外なので二重に引かない: 実働 480−15＝465分', gp.breakMin === 15 && gp.workMin === 465, gp);
  /* 法定休日（日曜 12/6）の打刻した休憩は、休日労働から時刻どおりに引く */
  const hd = bl(mm([...io(6, '7:00', '16:00'), BS('sT01', D(6), '12:00'), BE('sT01', D(6), '12:30')], { breakPunch: true, legal_holiday: 0 }), 'sT01', 6);
  t('法定休日の日の打刻した休憩30分 → 休日労働も 540−30＝510分', hd.breakMin === 30 && hd.holidayMin === 510 && hd.workMin === 510, hd);
  /* 取り消した休憩の打刻は数えない */
  const vd = bl(mm([...io(1, '7:00', '16:00'), BS('sT01', D(1), '12:00', ), Object.assign(BE('sT01', D(1), '12:45'), { voided_at: '2026-12-02T00:00:00Z' })], { breakPunch: true }), 'sT01', 1);
  t('取り消した戻るは数えない（入るだけ＝breakopen・今の休憩）', vd.breakMin === 60 && vd.flags.indexOf('breakopen') >= 0, vd);
  const sumB = sumOf(m1, 'sT01');
  t('月の合計の実働・CSV も打刻した休憩の値で出る（見出しは変えない）', sumB.workMin === m1.people[0].days.reduce((a, d) => a + d.workMin, 0) && C.buildCsv(m1, {}).summary.split('\r\n')[0] === C.SUMMARY_HEAD.join(','));
  /* ── 反証レビュー（2026-11-24）の直し: 境目の場面 ── */
  const sec = (d, hm, s0) => ({ at: new Date(at(d, hm) + s0 * 1000).toISOString() });
  /* 1. 退勤と同じ分の戻る・出勤と同じ分の入るは組に使わない */
  const e1 = bl(mm([P('sT01', 'in', D(1), '7:00'), BS('sT01', D(1), '12:00'), P('sT01', 'out', D(1), '16:00', sec(D(1), '16:00', 10)), P('sT01', 'break_end', D(1), '16:00', sec(D(1), '16:00', 40))], { breakPunch: true }), 'sT01', 1);
  t('境目: 早 7-16・12:00 入る・16:00:10 退勤・16:00:40 戻る → 戻るは退勤と同じ分なので組を閉じない＝今の休憩（60分）で数え breakopen', e1.breakMin === 60 && e1.workMin === 480 && e1.flags.indexOf('breakopen') >= 0, e1);
  const e1b = bl(mm([P('sT01', 'in', D(1), '7:00'), BS('sT01', D(1), '12:00'), BE('sT01', D(1), '15:59'), P('sT01', 'out', D(1), '16:00')], { breakPunch: true }), 'sT01', 1);
  t('境目: 退勤の1分前（15:59）の戻るは組を閉じる → 休憩239分', e1b.breakMin === 239 && e1b.flags.indexOf('breakopen') < 0, e1b);
  const e1c = bl(mm([P('sT01', 'in', D(1), '7:00', sec(D(1), '7:00', 5)), P('sT01', 'break_start', D(1), '7:00', sec(D(1), '7:00', 20)), BE('sT01', D(1), '7:30'), P('sT01', 'out', D(1), '16:00')], { breakPunch: true }), 'sT01', 1);
  t('境目: 出勤と同じ分（7:00:20）の入るは組に入れない → 始まりの無い戻るは読み飛ばし、組なし＝今の休憩（60分）・印なし', e1c.breakMin === 60 && e1c.workMin === 480 && e1c.flags.indexOf('breakopen') < 0, e1c);
  const e1d = bl(mm([...io(1, '7:00', '16:00'), BS('sT01', D(1), '7:01'), BE('sT01', D(1), '7:31')], { breakPunch: true }), 'sT01', 1);
  t('境目: 出勤の1分後（7:01）の入るは組に入る → 休憩30分', e1d.breakMin === 30 && e1d.workMin === 510, e1d);
  /* 2. 数えた区間の外に接するだけの休憩は組なし */
  const e2 = bl(mm([...io(2, '6:00', '16:00'), BS('sT01', D(2), '6:30'), BE('sT01', D(2), '7:00')], { breakPunch: true }), 'sT01', 2);
  t('境目: 区間の頭（7:00）に接するだけの休憩（6:30〜7:00）→ 組なし＝今の休憩（60分）・実働480分', e2.breakMin === 60 && e2.workMin === 480, e2);
  const e2b = bl(mm([...io(1, '7:00', '17:00'), BS('sT01', D(1), '16:00'), BE('sT01', D(1), '16:30')], { breakPunch: true }), 'sT01', 1);
  t('境目: 区間の尻（16:00・残業は認めていない）に接するだけの休憩（16:00〜16:30）→ 組なし＝今の休憩（60分）', e2b.breakMin === 60 && e2b.workMin === 480, e2b);
  const e2c = bl(mm([...io(2, '6:00', '16:00'), BS('sT01', D(2), '6:30'), BE('sT01', D(2), '7:01')], { breakPunch: true }), 'sT01', 2);
  t('境目: 区間に1分だけ掛かる休憩（6:30〜7:01）→ 組ありで1分', e2c.breakMin === 1 && e2c.workMin === 539, e2c);
  /* 4. 締めた後に足した休憩の打刻にも after_lock */
  const LK = '2027-01-03T09:00:00+09:00', late = { created_at: '2027-01-05T09:00:00+09:00' };
  const lkPun = [...io(1, '7:00', '16:00'), P('sT01', 'break_start', D(1), '12:00', late), P('sT01', 'break_end', D(1), '12:45', late)];
  const lkM = (cfg) => C.computeMonth({ ym: YM, staff: K_STAFF, schedule: base, punches: lkPun, days: [], config: cfg, now: NOW, lockedAt: LK });
  t('締めた後に足した休憩の打刻だけの日も after_lock の印（設定 breakPunch の時）', bl(lkM({ breakPunch: true }), 'sT01', 1).flags.indexOf('after_lock') >= 0, bl(lkM({ breakPunch: true }), 'sT01', 1).flags);
  const lk0 = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: base, punches: lkPun.slice(0, 2), days: [], config: {}, now: NOW, lockedAt: LK });
  t('鍵が無い時は休憩の打刻で after_lock を付けない（休憩の打刻が無い時と答えが1バイトも変わらない）', bl(lkM({}), 'sT01', 1).flags.indexOf('after_lock') < 0 && JSON.stringify(lkM({})) === JSON.stringify(lk0));
  /* 6. 名簿に無い人は出勤・退勤の打刻がある時だけ足す */
  const gh = [BS('sZZ', D(1), '12:00'), BE('sZZ', D(1), '12:30')];
  const ghF = mm([...punIO, ...gh], { breakPunch: false }), ghN = mm([...punIO, ...gh], {}), ghT = mm([...punIO, ...gh], { breakPunch: true });
  t('名簿に無い人の休憩の打刻だけでは人を足さない（鍵が false・無い時は答えが1バイトも変わらない）', JSON.stringify(ghF) === JSON.stringify(m0) && JSON.stringify(ghN) === JSON.stringify(m0) && !ghF.people.some((p) => p.staff.staff_id === 'sZZ'));
  t('鍵が true の時も休憩の打刻だけの人は足さない', !ghT.people.some((p) => p.staff.staff_id === 'sZZ'));
  const gh2 = mm([...punIO, ...gh, P('sZZ', 'in', D(1), '9:00'), P('sZZ', 'out', D(1), '18:00')], { breakPunch: true });
  t('名簿に無い人も出勤・退勤の打刻があれば今どおり足す（休憩も数える）', gh2.people.some((p) => p.staff.staff_id === 'sZZ' && p.sum.warnings.length) && bl(gh2, 'sZZ', 1).breakMin === 30, bl(gh2, 'sZZ', 1));
}

console.log(`\n${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
