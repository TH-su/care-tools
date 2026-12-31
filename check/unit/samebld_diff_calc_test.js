/* 同一建物減算が12%になった時の差の見込みの純関数（samebld-diff-calc.js）の試験（2026-12-31 新設・本人指示 2026-12-31）
   実行: node check/unit/samebld_diff_calc_test.js
   守ること: 判定期間・適用期間・計算書の期限が決まりどおり／差は1か月ごとに四捨五入し、合計は内訳の合計と一致する／読めない率・額は推測しない
   ★金額はすべて架空。期待値は手で出した値。出力に console を使わない。 */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'samebld-diff-calc.js'));

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + '  → ' + a + ' ≠ ' + b); } };

say('— 判定期間と適用期間 —');
const LATE26 = { judge: { from: '2026-09-01', to: '2027-02-28', label: '後期' }, apply: { fromYm: '2027-04', toYm: '2027-09', months: ['2027-04', '2027-05', '2027-06', '2027-07', '2027-08', '2027-09'] }, due: '2027-03-15' };
const EARLY27 = { judge: { from: '2027-03-01', to: '2027-08-31', label: '前期' }, apply: { fromYm: '2027-10', toYm: '2028-03', months: ['2027-10', '2027-11', '2027-12', '2028-01', '2028-02', '2028-03'] }, due: '2027-09-15' };
eq('12/31 は後期（適用は翌年4〜9月・期限 3/15）', C.applyPeriod('2026-12-31'), LATE26);
eq('年をまたいだ 1/1 も同じ後期', C.applyPeriod('2027-01-01'), LATE26);
eq('後期の終わり 2/28 と、書類を作る期限の日（3/1・3/10・3/15）までは、終わった後期の分', ['2027-02-28', '2027-03-01', '2027-03-10', '2027-03-15'].map(C.applyPeriod), [LATE26, LATE26, LATE26, LATE26]);
eq('期限の次の日 3/16 からは前期（適用は10月〜翌年3月・期限 9/15）', C.applyPeriod('2027-03-16'), EARLY27);
eq('前期の終わり 8/31 と、期限の日（9/1・9/10・9/15）までは前期の分', ['2027-08-31', '2027-09-01', '2027-09-10', '2027-09-15'].map(C.applyPeriod), [EARLY27, EARLY27, EARLY27, EARLY27]);
eq('期限の次の日 9/16 からは後期', [C.applyPeriod('2026-09-16'), C.applyPeriod('2027-09-16').due], [LATE26, '2028-03-15']);
eq('うるう年は 2/29 まで', [C.applyPeriod('2027-10-01').judge.to, C.applyPeriod('2028-02-29').judge.to, C.applyPeriod('2028-02-29').apply.fromYm], ['2028-02-29', '2028-02-29', '2028-04']);
eq('うるう年でない 2100年は 2/28 まで', C.applyPeriod('2099-12-01').judge.to, '2100-02-28');
eq('読めない日付は null', ['', null, undefined, '2027-02-29', '2027-13-01', '2027-00-10', '2027-04-31', '2027/04/01'].map(C.applyPeriod), Array(8).fill(null));

say('— 差 —');
const ms = (...v) => v.map((visitYen, i) => ({ ym: '2027-0' + (4 + i), visitYen }));
eq('10% → 12%: 2ポイント分の差・合計・平均', C.diff({ months: ms(100000, 200000, 0), nowPct: 10 }),
  { rows: [{ ym: '2027-04', visitYen: 100000, diffYen: 2000 }, { ym: '2027-05', visitYen: 200000, diffYen: 4000 }, { ym: '2027-06', visitYen: 0, diffYen: 0 }], totalDiff: 6000, monthlyAvg: 2000, nowPct: 10, toPct: 12, reason: '' });
/* 125円の2%は2.5円 → 1か月ごとに3円。先に足すと15円になるが、内訳の合計の18円を返す */
const r6 = C.diff({ months: ms(125, 125, 125, 125, 125, 125), nowPct: 10, toPct: 12 });
eq('1か月ごとに四捨五入し、合計は内訳の合計', [r6.rows.map((x) => x.diffYen), r6.totalDiff, r6.monthlyAvg], [[3, 3, 3, 3, 3, 3], 18, 3]);
eq('四捨五入の境目（124円→2円・175円→4円）', C.diff({ months: ms(124, 175), nowPct: 10 }).rows.map((x) => x.diffYen), [2, 4]);
eq('今が減算なし（0）なら12ポイント分', C.diff({ months: ms(100000), nowPct: 0 }).totalDiff, 12000);
eq('今が15%・12% なら差は0で already', [15, 12].map((nowPct) => { const d = C.diff({ months: ms(100000, 50000), nowPct }); return [d.reason, d.totalDiff, d.monthlyAvg, d.rows.map((x) => x.diffYen)]; }), [['already', 0, 0, [0, 0]], ['already', 0, 0, [0, 0]]]);
eq('なった時の率を変えられる', C.diff({ months: ms(100000), nowPct: 10, toPct: 11.5 }).totalDiff, 1500);
eq('今の率が読めない時は null', [null, undefined, '', '10', NaN, Infinity, -1, 100, true].map((nowPct) => C.diff({ months: ms(100000), nowPct })), Array(9).fill(null));
eq('額・月が読めない時も null', [[], null, ms(NaN), ms(-1), ms('100'), [null]].map((months) => C.diff({ months, nowPct: 10 })).concat([C.diff()]), Array(7).fill(null));

say('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
