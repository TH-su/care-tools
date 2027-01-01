/* 勤怠管理の「締めの前の下見」（kintai-preview-calc.js）の純関数の試験（2027-01-01 新設・本人指示）
   実行: node check/unit/kintai_preview_calc_test.js
   見るもの:
     1. 5つの数（出勤だけ・退勤だけ・予定があるのに打刻が無い・打刻があるのに予定が無い・取り消した後に押し直していない・通信が切れた間）
     2. 数えない物（確認済み・欠勤・先の日・勤務中・有休の日）
     3. 年末年始手当の確かめ（12/31・1/1〜1/3・今日より前の日・夜勤は入りの日）
     4. 1回も自分で押していない人
     5. 打刻どおりに数える人（表示だけの予定から数える）
     6. 崩れた入力で例外を出さない・画面の読み込みと公開の許可
   ★職員は架空（試験 甲〜庚）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const PV = require(path.join(ROOT, 'kintai-preview-calc.js'));
const C = require(path.join(ROOT, 'kintai-calc.js'));
const AL = require(path.join(ROOT, 'kintai-allow.js'));
const Sym = require(path.join(ROOT, 'shift-symbols.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } }

const at = (d, hm) => C.jstMs(d, +hm.split(':')[0] * 60 + +hm.split(':')[1]);
let pid = 0;
const P = (sid, kind, d, hm, x) => Object.assign({ id: 'p' + (++pid), staff_id: sid, kind, at: new Date(at(d, hm)).toISOString(), source: 'tablet', created_at: new Date(at(d, hm)).toISOString() }, x || {});
const IDS = ['sP01', 'sP02', 'sP03', 'sP04', 'sP05', 'sP06', 'sP07'], NAMES = ['試験 甲', '試験 乙', '試験 丙', '試験 丁', '試験 戊', '試験 己', '試験 庚'];
const STAFF = IDS.map((id, i) => ({ id, name: NAMES[i], mainDivision: '施設', empCode: '910' + (i + 1), employment: '正社員', active: true }));
const K_STAFF = IDS.map((id, i) => ({ staff_id: id, name: NAMES[i], office: 'facility', emp_code: '910' + (i + 1) }));
const SET = { breakThresholdH: 6, breakH: 1, nightBreakH: 2 };
const sch = (ym, cells) => C.buildSchedule({ ym, plan: { cells, subCells: {} }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: SET }).rows;
const kinds = (res, sid, d) => res.rows.filter((r) => r.sid === sid && (!d || r.date === d)).map((r) => r.kind).join();

/* 12月の暦の月分（12/1〜12/31）。今日は 12/20 の 12:00 */
const YM = '2026-12', TODAY = '2026-12-20', NOW = '2026-12-20T12:00:00+09:00';
const CELLS = {
  sP01: { 10: '早', 11: '早', 12: '早', 20: '早', 25: '早' },   /* 甲: 10日=出勤だけ／11日=退勤だけ／12日=打刻なし／20日=勤務中／25日=先の日 */
  sP02: { 10: '早', 11: '早' },                                  /* 乙: 10日=打刻なしを確認済み／11日=欠勤 */
  sP03: { 10: '早' },                                            /* 丙: 10日=取り消した後に押し直した／14日=予定なしの勤務 */
  sP04: { 10: '早', 11: '早' },                                  /* 丁: 10日=出勤を取り消したまま／11日=通信が切れた間の打刻 */
  sP05: { 10: '有' },                                            /* 戊: 有休だけ */
  sP06: {}, sP07: {}
};
const PUN = [
  P('sP01', 'in', '2026-12-10', '7:00'),
  P('sP01', 'out', '2026-12-11', '16:00'),
  P('sP01', 'in', '2026-12-20', '7:00'),
  P('sP03', 'in', '2026-12-10', '7:00', { voided_at: '2026-12-10T07:01:00+09:00', voided_by: 'self' }), P('sP03', 'in', '2026-12-10', '7:02'), P('sP03', 'out', '2026-12-10', '16:00'),
  P('sP03', 'in', '2026-12-14', '9:00'), P('sP03', 'out', '2026-12-14', '12:00'),
  P('sP04', 'in', '2026-12-10', '7:00', { voided_at: '2026-12-10T07:01:00+09:00', voided_by: 'self' }), P('sP04', 'out', '2026-12-10', '16:00'),
  P('sP04', 'in', '2026-12-11', '7:00', { source: 'offline' }), P('sP04', 'out', '2026-12-11', '16:00'),
  P('sP06', 'in', '2026-12-15', '9:00', { source: 'office' }), P('sP06', 'out', '2026-12-15', '12:00', { source: 'office' })
];
const DAYS = [{ staff_id: 'sP02', work_date: '2026-12-10', day_mark: 'checked' }, { staff_id: 'sP02', work_date: '2026-12-11', day_mark: 'absent' }];
const M = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: sch(YM, CELLS), punches: PUN, days: DAYS, config: {}, now: Date.parse(NOW) });
const O = { from: '2026-12-01', to: '2026-12-31', today: TODAY, nowMs: Date.parse(NOW) };
const R = PV.scan(M, PUN, O);

console.log('\n— 1. 5つの数 —');
t('出勤だけの打刻（甲 12/10）', kinds(R, 'sP01', '2026-12-10') === 'in_only', kinds(R, 'sP01', '2026-12-10'));
t('退勤だけの打刻（甲 12/11）', kinds(R, 'sP01', '2026-12-11') === 'out_only', kinds(R, 'sP01', '2026-12-11'));
t('予定があるのに打刻が無い日（甲 12/12）', kinds(R, 'sP01', '2026-12-12') === 'no_punch', kinds(R, 'sP01', '2026-12-12'));
t('打刻があるのに予定が無い日（丙 12/14）', kinds(R, 'sP03', '2026-12-14') === 'no_sched', kinds(R, 'sP03', '2026-12-14'));
t('取り消した後に押し直していない打刻（丁 12/10・退勤だけにもなる）', kinds(R, 'sP04', '2026-12-10') === 'out_only,void', kinds(R, 'sP04', '2026-12-10'));
t('通信が切れた間の打刻（丁 12/11）', kinds(R, 'sP04', '2026-12-11') === 'offline', kinds(R, 'sP04', '2026-12-11'));
t('種類ごと・日ごと・人ごとの数と合計が行の数と合う', R.total === R.rows.length && R.total === Object.keys(R.byKind).reduce((a, k) => a + R.byKind[k], 0) &&
  R.total === Object.keys(R.byDay).reduce((a, k) => a + R.byDay[k], 0) && R.total === Object.keys(R.byStaff).reduce((a, k) => a + R.byStaff[k], 0), R);
t('並びは日付の順', R.rows.every((r, i) => !i || R.rows[i - 1].date <= r.date), R.rows);
t('返す行は職員の ID・日付・種類だけ（氏名を持たない）', R.rows.every((r) => Object.keys(r).sort().join() === 'date,kind,sid') && JSON.stringify(R).indexOf('試験') < 0);
t('データベースへ控えるのは種類ごとの数だけ（鍵は英小文字と _）', Object.keys(PV.kindsOf(R)).every((k) => /^[a-z_]{1,20}$/.test(k)) && PV.kindsOf(R).voided === 1 && !('void' in PV.kindsOf(R)), PV.kindsOf(R));

console.log('\n— 2. 数えない物 —');
t('取り消した後に押し直した打刻は数えない（丙 12/10）', kinds(R, 'sP03', '2026-12-10') === '', kinds(R, 'sP03', '2026-12-10'));
t('確認済みにした日・欠勤にした日は数えない（乙）', kinds(R, 'sP02') === '', kinds(R, 'sP02'));
t('今日の勤務中の人は出勤だけに数えない（甲 12/20）', kinds(R, 'sP01', '2026-12-20') === '', kinds(R, 'sP01', '2026-12-20'));
t('先の日の予定は数えない（甲 12/25）', kinds(R, 'sP01', '2026-12-25') === '', kinds(R, 'sP01', '2026-12-25'));
t('有休だけの日は数えない（戊）', kinds(R, 'sP05') === '', kinds(R, 'sP05'));
{
  const R2 = PV.scan(M, PUN, Object.assign({}, O, { from: '2026-12-11' }));
  t('期間の外の日は数えない', !R2.rows.some((r) => r.date < '2026-12-11') && R2.total < R.total, R2.rows);
  /* 取り消した出勤の日を確認済みにしたら、取り消しの行も出さない */
  const M3 = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: sch(YM, CELLS), punches: PUN, days: DAYS.concat([{ staff_id: 'sP04', work_date: '2026-12-10', day_mark: 'checked' }]), config: {}, now: Date.parse(NOW) });
  t('その日を確認済みにしたら、取り消しの行も出さない', kinds(PV.scan(M3, PUN, O), 'sP04', '2026-12-10') === '', kinds(PV.scan(M3, PUN, O), 'sP04', '2026-12-10'));
}

console.log('\n— 2b. 反証レビュー 2027-01-01 の場面 —');
{
  const V = (sid, kind, d, hm) => P(sid, kind, d, hm, { voided_at: '2026-12-10T00:00:00Z', voided_by: 'self' });
  const cells = { sP01: { 10: '早' }, sP02: { 10: '(21', 11: '8)' }, sP03: { 10: '早' }, sP04: { 10: '早' }, sP05: { 10: '早' }, sP06: { 10: '早' } };
  const pn = [
    /* 甲: 退勤のつもりで出勤を押し、取り消して、すぐ退勤を押した */
    P('sP01', 'in', '2026-12-10', '7:00'), V('sP01', 'in', '2026-12-10', '16:00'), P('sP01', 'out', '2026-12-10', '16:01'),
    /* 乙: 12/10 入りの夜勤。12/11 3:00 の退勤を取り消し、事務所が 7:05 の退勤を足した */
    P('sP02', 'in', '2026-12-10', '21:00'), V('sP02', 'out', '2026-12-11', '3:00'), P('sP02', 'out', '2026-12-11', '7:05', { source: 'office' }),
    /* 丙: 13:00 の誤った出勤を取り消し、事務所が 7:00 の出勤を足した（出勤と退勤がそろう） */
    V('sP03', 'in', '2026-12-10', '13:00'), P('sP03', 'in', '2026-12-10', '7:00', { source: 'office' }), P('sP03', 'out', '2026-12-10', '18:30')
  ];
  const lu = [{ staff_id: 'sP04', use_date: '2026-12-10', days: 1 }];
  const st = K_STAFF.map((x) => Object.assign({}, x)); st[4].active = false;
  const m = C.computeMonth({ ym: YM, staff: st, schedule: sch(YM, cells), punches: pn, days: [], leave_uses: lu, config: {}, now: Date.parse(NOW) });
  const r = PV.scan(m, pn, O);
  t('押し間違いを取り消して正しい方を押した人は出さない（甲）', kinds(r, 'sP01') === '', kinds(r, 'sP01'));
  t('夜勤の明けの取り消しは、事務所が足して出勤と退勤がそろえば出さない（乙・翌日にも出さない）', kinds(r, 'sP02') === '', r.rows.filter((x) => x.sid === 'sP02'));
  t('事務所が3時間より離れた時刻で足し直して、出勤と退勤がそろった日は出さない（丙）', kinds(r, 'sP03') === '', kinds(r, 'sP03'));
  t('予定のある日に手で入れた1日の有休の人は「打刻が無い」に数えない（丁）', kinds(r, 'sP04') === '', kinds(r, 'sP04'));
  t('休止にした人は数えない（戊）', kinds(r, 'sP05') === '', kinds(r, 'sP05'));
  t('比べる相手: 何もしていない人は「打刻が無い」に数える（己）', kinds(r, 'sP06') === 'no_punch', kinds(r, 'sP06'));
  /* 夜勤の明けの取り消しで、退勤がまだ無い時は入りの日に数える */
  const pn2 = [P('sP02', 'in', '2026-12-10', '21:00'), V('sP02', 'out', '2026-12-11', '7:00')];
  const m2 = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: sch(YM, { sP02: { 10: '(21', 11: '8)' } }), punches: pn2, days: [], config: {}, now: Date.parse(NOW) });
  const r2 = PV.scan(m2, pn2, O).rows.filter((x) => x.sid === 'sP02');
  t('夜勤の明けの取り消しは入りの日（12/10）に数える', r2.filter((x) => x.kind === 'void').map((x) => x.date).join() === '2026-12-10', r2);
  /* 打刻どおりに数える人で、シフトに載らない人の打刻は「予定が無い」に数えない */
  const pn3 = [P('sP07', 'in', '2026-12-10', '9:00'), P('sP07', 'out', '2026-12-10', '10:00')];
  const m3 = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: [], punches: pn3, days: [], config: { freeStaff: { sP07: true } }, now: Date.parse(NOW) });
  t('打刻どおりに数える人は「打刻があるのに予定が無い日」に数えない', kinds(PV.scan(m3, pn3, Object.assign({}, O, { free: () => [], isFree: (x) => x === 'sP07' })), 'sP07') === '', null);
}

console.log('\n— 3. 年末年始手当の確かめ —');
{
  /* 1月分（12/16〜1/15）。甲: 12/31 夜勤の入り（打刻あり・1/1 に明ける）／乙: 1/1 早番で打刻なし／丙: 1/2 早番で打刻あり／丁: 1/3 早番で打刻なし／戊: 12/30 と 1/4 に打刻なし */
  const sA = sch('2026-12', { sP01: { 31: '(21' }, sP05: { 30: '早' } }).filter((r) => r.work_date >= '2026-12-16');
  const sB = sch('2027-01', { sP01: { 1: '8)' }, sP02: { 1: '早' }, sP03: { 2: '早' }, sP04: { 3: '早' }, sP05: { 4: '早' } }).filter((r) => r.work_date <= '2027-01-15');
  const pn = [P('sP01', 'in', '2026-12-31', '21:00'), P('sP01', 'out', '2027-01-01', '7:00'), P('sP03', 'in', '2027-01-02', '7:00'), P('sP03', 'out', '2027-01-02', '16:00')];
  const per = { from: '2026-12-16', to: '2027-01-15', close_day: 15 };
  const mk = (now) => C.computeMonth({ ym: '2027-01', period: per, staff: K_STAFF, schedule: sA.concat(sB), punches: pn, days: [], config: {}, now: Date.parse(now) });
  const sc = (now, td) => PV.scan(mk(now), pn, { from: per.from, to: per.to, today: td, nowMs: Date.parse(now) });
  const n5 = PV.newYear(sc('2027-01-05T09:00:00+09:00', '2027-01-05').rows, '2027-01-05');
  t('1/5 の朝: 1/1 と 1/3 の2名（12/30・1/4 は年末年始の日でない）', n5.count === 2 && n5.rows.map((r) => r.sid + r.date.slice(5)).join() === 'sP0201-01,sP0401-03', n5);
  t('12/31 入りの夜勤は打刻があるので出ない・1/1 の明けの日を「打刻なし」に数えない', !n5.rows.some((r) => r.sid === 'sP01'), n5);
  const n2 = PV.newYear(sc('2027-01-02T09:00:00+09:00', '2027-01-02').rows, '2027-01-02');
  t('1/2 の朝: 1/1 の分だけ（今日より前の日だけ）', n2.count === 1 && n2.rows[0].date === '2027-01-01', n2);
  t('年末年始の4日は手当の部品と同じ', !AL.NEWYEAR || JSON.stringify(AL.NEWYEAR) === JSON.stringify(PV.NEWYEAR), [AL.NEWYEAR, PV.NEWYEAR]);
  t('年末年始の入る月分だけ箱を出す', PV.hasNewYear('2026-12-16', '2027-01-15') && PV.hasNewYear('2026-12-01', '2026-12-31') && !PV.hasNewYear('2027-01-16', '2027-02-15') && !PV.hasNewYear('', 'x'));
  t('夜勤の1行は「入りの日で数える」と書く', /12\/31 に入って 1\/1 に明ける夜勤は、12\/31 の1日分として数えます/.test(PV.NIGHT_LINE));
  /* 決まりの答え合わせ: 手当の部品も 12/31 入りの夜勤を 12/31 の1日分だけに数える */
  const m = mk('2027-01-05T09:00:00+09:00'), pa = m.people.filter((p) => p.staff.staff_id === 'sP01')[0];
  const wd = pa.days.filter((d) => d.workMin > 0).map((d) => d.date);
  t('計算の部品でも、12/31 入りの夜勤の働いた日は 12/31 だけ（1/1 に働いた日を作らない）', wd.join() === '2026-12-31', wd);
}

console.log('\n— 4. 1回も自分で押していない人 —');
{
  const st = K_STAFF.map((s) => Object.assign({}, s));
  st[4].active = false; st[6].clock_visible = false;
  const nv = PV.neverPunched(st, PUN);
  t('自分で押した打刻が無い人だけ（乙・己）。事務所が足した打刻だけの己は「押していない」', nv.join() === 'sP02,sP06', nv);
  t('取り消した打刻だけの人も「押していない」', PV.neverPunched([{ staff_id: 'x1' }], [{ staff_id: 'x1', kind: 'in', at: '2026-12-10T00:00:00Z', voided_at: '2026-12-10T00:01:00Z' }]).join() === 'x1');
  t('休止の人・打刻の画面に出さない人は出さない（戊・庚）', nv.indexOf('sP05') < 0 && nv.indexOf('sP07') < 0, nv);
  t('除く人（後から入職・退職）は渡した決まりで外す', PV.neverPunched(st, PUN, (s) => s.staff_id === 'sP02').join() === 'sP06');
  t('スマホ・予定から・送信待ちの打刻は「押した」', ['phone', 'plan', 'offline', 'tablet'].every((src) => PV.neverPunched([{ staff_id: 'x1' }], [{ staff_id: 'x1', kind: 'in', at: '2026-12-10T00:00:00Z', source: src }]).length === 0));
}

console.log('\n— 5. 打刻どおりに数える人 —');
{
  const cells = { sP01: { 10: '早', 11: '早', 12: '早' } };
  const pn = [P('sP01', 'in', '2026-12-10', '7:00'), P('sP01', 'out', '2026-12-10', '16:00')];
  const rows = sch(YM, cells), FD = [{ staff_id: 'sP01', work_date: '2026-12-12', day_mark: 'absent' }];
  const m = C.computeMonth({ ym: YM, staff: K_STAFF, schedule: rows, punches: pn, days: FD, config: { freeStaff: { sP01: true } }, now: Date.parse(NOW) });
  const fsx = {};
  rows.forEach((r) => { if (r.kind === 'work' && r.start_at) (fsx[r.staff_id + '|' + r.work_date] = fsx[r.staff_id + '|' + r.work_date] || []).push({ schedStart: Date.parse(r.start_at), schedEnd: Date.parse(r.end_at) }); });
  const r = PV.scan(m, pn, Object.assign({}, O, { days: FD, free: (sid, d) => fsx[sid + '|' + d], isFree: (sid) => sid === 'sP01' }));
  t('シフトのある日の打刻は「予定が無い」に数えない（12/10）', kinds(r, 'sP01', '2026-12-10') === '', kinds(r, 'sP01', '2026-12-10'));
  t('シフトがあって打刻の無い日は「予定があるのに打刻が無い」（12/11）', kinds(r, 'sP01', '2026-12-11') === 'no_punch', kinds(r, 'sP01', '2026-12-11'));
  t('欠勤にした日は数えない（12/12）', kinds(r, 'sP01', '2026-12-12') === '', kinds(r, 'sP01', '2026-12-12'));
  const r0 = PV.scan(m, pn, O);
  t('表示だけの予定を渡さない時は、計算の結果だけで数える（例外なし）', Array.isArray(r0.rows));
}

console.log('\n— 6. 崩れた入力・画面の読み込み —');
{
  let ok = true;
  try {
    [[null, null, null], [{}, [], {}], [{ people: [null, {}, { staff: {}, days: [null, { date: 'x' }, { date: '2026-12-10', blocks: [null] }] }] }, [null, { voided_at: 1, kind: 'in', at: 'x' }], { from: 'a', to: 'b' }]].forEach((a) => { const r = PV.scan(a[0], a[1], a[2]); if (r.total !== 0) ok = false; });
    if (PV.newYear(null, null).count !== 0 || PV.neverPunched(null, null).length !== 0 || JSON.stringify(PV.kindsOf(null)) !== '{}') ok = false;
  } catch (e) { ok = String(e && e.stack); }
  t('崩れた入力でも例外を出さず 0 件', ok === true, ok);
  const H = fs.readFileSync(path.join(ROOT, 'kintai.html'), 'utf8'), K = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8'), S = fs.readFileSync(path.join(ROOT, 'kintai-preview-calc.js'), 'utf8');
  const i = H.indexOf('<script src="kintai-preview-calc.js?v=');
  t('kintai.html は部品を kintai-calc.js の後・kintai.js の前に ?v= つきで読む', i > H.indexOf('<script src="kintai-calc.js?v=') && i < H.indexOf('<script src="kintai.js?v='));
  t('公開の許可（.gitignore に !/kintai-preview-calc.js）', /^!\/kintai-preview-calc\.js$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')));
  t('部品は DOM・通信・端末の控え・console に触れない', !/document\.|localStorage|sessionStorage|fetch\(|XMLHttpRequest|console\./.test(S));
  t('画面は締めていない月分の「締めと出力」とホームに出し、直す先は今ある窓（data-act="edit"）', /function paintCloseTop\(\) \{ return \(isLocked\(\) \? '' : pvHtml\(\)\) \+ paintClose\(\); \}/.test(K) && /close: function \(\) \{ return paintCloseTop\(\); \},/.test(K) && /noPunchHtml\(td\) \+ pvHomeHtml\(\)/.test(K) && /id="k-pv"[\s\S]{0,3000}data-act="edit"/.test(K));
  t('数の控えは今日が入る月分だけ・数だけ（氏名・職員の ID を送らない）', /rpc\('kintai_preview_put', \{ p_ym: ym, p_n: res\.total, p_kinds: kinds \}\)/.test(K) && /ym !== todayYmOfPeriod\(\)/.test(K));
  t('下見の箱は紙に出さない・端末に残さない', /<div class="cd no-print" id="k-pv">/.test(K) && !/localStorage[^\n]*pv[FS]/.test(K));
}

console.log('\n' + (fail ? '✗ ' : '✓ ') + pass + ' 件合格・' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
