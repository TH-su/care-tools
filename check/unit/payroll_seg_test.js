/* 給与：期間の途中の改定で勤怠を区切りに分ける部品（payroll-seg.js）の試験（2026-12-21 新設）
   実行: node check/unit/payroll_seg_test.js
   守りたいこと:
     1. bounds: 期間の途中に始まる版から区切りを作る（初日の版・期間の外・同じ日の重なりは使わない・途中の版が無ければ null）
     2. split: 区切りの勤怠を全部足すと月の控えと同じ（分・日・回数・法定休日の日ごとの実働）。後ろの区切りは「開始日から末日までの数え」と同じ
     3. 60時間超の上乗せは時の順で付け直し、合計は月の控えと同じ
     4. 勤怠の手当・要確認・締めの印は最初の区切りだけ・取り込みの印はどの区切りにも
     5. splitByRatio: freee から取り込んだ人は予定の所定日数の比で分け、合計は月の値と同じ・estimated の印
     6. 架空の打刻で勤怠を数え（kintai-calc.js）、区切りの後ろの数えと分けた結果が一致する
   ★職員は架空。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const S = require(path.join(ROOT, 'payroll-seg.js'));
const KC = require(path.join(ROOT, 'kintai-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }
const PER = { from: '2026-11-16', to: '2026-12-15' };

console.log('1. 区切り（bounds）');
{
  const first = { pay_type: 'hourly', base: 1000 };
  t('途中の版が無ければ null', S.bounds(PER, first, []) === null && S.bounds(PER, first, [{ effective_from: '2026-11-16', data: {} }]) === null);
  const b = S.bounds(PER, first, [{ effective_from: '2026-12-05', data: { base: 1100 } }, { effective_from: '2026-11-25', data: { base: 1050 } }, { effective_from: '2026-12-20', data: { base: 9 } }]);
  t('日の順に3つ・期間の外の版は使わない', b && b.length === 3 && b[0].from === '2026-11-16' && b[0].to === '2026-11-24' && b[1].from === '2026-11-25' && b[1].to === '2026-12-04' && b[2].from === '2026-12-05' && b[2].to === '2026-12-15', b);
  t('最初の区切りは初日の版・後ろはその版の中身', b[0].profile === first && b[1].profile.base === 1050 && b[2].profile.base === 1100);
  const many = []; for (let i = 0; i < 12; i++) many.push({ effective_from: S.addDays('2026-11-17', i), data: {} });
  t('区切りが12を超えると null（計算は12まで）', S.bounds(PER, first, many) === null);
}

console.log('2〜4. 分ける（split）');
{
  const full = { workDays: 20, paidDays: 1.5, workMin: 9600, schedInMin: 9000, legalInOverMin: 120, legalOverMin: 4200, over60Min: 600, nightMin: 300, holidayMin: 480,
    absentDays: 0, lateMin: 10, earlyLeaveMin: 0, nightShiftCount: 3, schedDays: 20, reviewCount: 0, sepOverMin: 60, holidayWorkDays: 1, holidayDaysMin: [480], counts: { '夜': 3, '早': 2 },
    missing: [], allow: { x: 1 }, lockedAt: '2026-12-16T00:00:00Z', imported: undefined };
  const tail = { workDays: 9, paidDays: 0.5, workMin: 4300, schedInMin: 4000, legalInOverMin: 60, legalOverMin: 2400, over60Min: 0, nightMin: 100, holidayMin: 0,
    absentDays: 0, lateMin: 0, earlyLeaveMin: 0, nightShiftCount: 1, schedDays: 9, reviewCount: 0, sepOverMin: 0, holidayWorkDays: 0, holidayDaysMin: [], counts: { '夜': 1 } };
  const sg = S.split(full, [tail], 2);
  const keys = ['workDays', 'paidDays', 'workMin', 'schedInMin', 'legalInOverMin', 'legalOverMin', 'over60Min', 'nightMin', 'holidayMin', 'nightShiftCount', 'schedDays', 'holidayWorkDays'];
  t('全部の区切りを足すと月の控え', keys.every((k) => sg[0][k] + sg[1][k] === full[k]), sg);
  t('後ろの区切りは開始日からの数えのまま', sg[1].workMin === 4300 && sg[1].paidDays === 0.5 && sg[1].counts['夜'] === 1 && !sg[1].counts['早']);
  t('前の区切りは差（記号の回数・法定休日の日ごとの実働も）', sg[0].workMin === 5300 && sg[0].paidDays === 1 && sg[0].counts['夜'] === 2 && sg[0].counts['早'] === 2 && JSON.stringify(sg[0].holidayDaysMin) === '[480]' && JSON.stringify(sg[1].holidayDaysMin) === '[]');
  t('60時間超は時の順: 前の法定外1800分では超えず、後ろで 1800＋2400−3600＝600分', sg[0].over60Min === 0 && sg[1].over60Min === 600, sg.map((s) => s.over60Min));
  t('勤怠の手当・締めの印は最初の区切りだけ', sg[0].allow && sg[0].lockedAt && !sg[1].allow && !sg[1].lockedAt);
  t('別に支給する残業は区切りの法定外まで', sg.every((s) => s.sepOverMin <= s.legalOverMin));
  /* 1か月単位の変形労働で後ろの区切りだけの総枠が狭く、後ろの法定外が月より多い時（反証レビュー 2026-12-21）: 分けずに null（画面が比で分け直す） */
  const varFull = Object.assign({}, full, { legalOverMin: 0, over60Min: 0, sepOverMin: 0 });
  const varTail = Object.assign({}, tail, { legalOverMin: 300 });
  t('区切りの和が月の控えと合わない時は分けない（null）', S.split(varFull, [varTail], 2) === null);
}

console.log('5. 取り込みの人（比で分ける）');
{
  const full = { workDays: 21, paidDays: 1.5, workMin: 10000, legalOverMin: 301, schedDays: 21, counts: { '夜': 5 }, imported: true, reviewCount: 2 };
  const sg = S.splitByRatio(full, [10, 11]);
  t('合計は月の値と同じ・半日きざみ', sg[0].workMin + sg[1].workMin === 10000 && sg[0].paidDays + sg[1].paidDays === 1.5 && sg[0].paidDays * 2 === Math.round(sg[0].paidDays * 2) && sg[0].counts['夜'] + sg[1].counts['夜'] === 5, sg);
  t('前は 10/21 の切り捨て（4761分）', sg[0].workMin === 4761 && sg[1].workMin === 5239);
  t('estimated・取り込みの印はどちらにも・要確認は最初だけ', sg.every((s) => s.estimated && s.imported) && sg[0].reviewCount === 2 && sg[1].reviewCount === undefined);
}

console.log('6. 架空の打刻で数えた勤怠を分ける（kintai-calc.js）');
{
  const at = (d, hm) => KC.jstMs(d, +hm.split(':')[0] * 60 + +hm.split(':')[1]);
  let pid = 0;
  const PU = (d, k, hm) => ({ id: 'p' + (++pid), staff_id: 'x', kind: k, at: new Date(at(d, hm)).toISOString(), source: 'tablet' });
  const sched = [], punches = [];
  let d = PER.from;
  while (d <= PER.to) {
    const w = new Date(d + 'T00:00:00Z').getUTCDay();
    if (w !== 0 && w !== 6) {
      sched.push({ staff_id: 'x', work_date: d, seq: 1, office: 'facility', kind: 'work', start_at: KC.iso(at(d, '9:00')), end_at: KC.iso(at(d, '18:00')), break_min: 60, paid_min: 0, symbol: '日' });
      punches.push(PU(d, 'in', '9:00'), PU(d, 'out', '20:00'));
    }
    d = S.addDays(d, 1);
  }
  const days = sched.map((s) => ({ staff_id: 'x', work_date: s.work_date, ot_ok: true }));
  const raw = { staff: [{ staff_id: 'x', office: 'facility' }], schedule: sched, punches, days, leave_uses: [], absences: [], sched_edits: [] };
  const cfg = { legal_holiday: 0 };
  const now = Date.parse('2026-12-20');
  const fullRow = S.tailRows(KC, raw, '2026-12', PER.from, PER, cfg, null, now).x;
  const tailRow = S.tailRows(KC, raw, '2026-12', '2026-12-01', PER, cfg, null, now).x;
  const num = (r) => Object.fromEntries(Object.entries(r).filter(([, v]) => typeof v === 'number'));
  const sg = S.split(Object.assign(num(fullRow), { counts: fullRow.counts || {} }), [Object.assign(num(tailRow), { counts: tailRow.counts || {} })], 2);
  t('月の勤怠が数えられている（出勤22日・実働あり）', fullRow.workDays === 22 && fullRow.workMin > 0, { wd: fullRow.workDays, wm: fullRow.workMin });
  t('後ろの区切り（12/1〜12/15）は出勤11日', sg[1].workDays === 11 && tailRow.workDays === 11, sg[1]);
  t('前と後ろを足すと月の勤怠（実働・所定内・法定外・出勤日数）', ['workMin', 'schedInMin', 'legalOverMin', 'workDays', 'schedDays'].every((k) => sg[0][k] + sg[1][k] === fullRow[k]), { a: sg[0], b: sg[1], f: num(fullRow) });
  t('前の区切りの所定日数は 11/16〜11/30 の平日11日', sg[0].schedDays === 11);
}

console.log('\n' + (fail ? '✗' : '✓') + ' 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
