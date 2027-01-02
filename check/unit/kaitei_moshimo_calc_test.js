/* 改定のもしもの純関数（kaitei-moshimo-calc.js）の試験（2027-01-02 新設・本人指示 2027-01-02）
   実行: node check/unit/kaitei_moshimo_calc_test.js
   守ること: 告示の前の値を部品に書かない／改定の月より前には仮の値を掛けない／差は項目ごと・1か月ごとに四捨五入し、合計は内訳の合計と一致する
     ／告示の値が入った後は仮の値で数えない／読めない額・仮の値は推測で埋めない
   ★金額はすべて架空。期待値は手で出した値。出力に console を使わない。 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'kaitei-moshimo-calc.js'));
const PLAN = require(path.join(ROOT, 'kaitei-plan.js'));
const RV = require(path.join(ROOT, 'rate-versions.js'));

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + '  → ' + a + ' ≠ ' + b); } };
const M = (ym, visit, day, sogo, other) => ({ ym, visit, day, sogo: sogo || 0, other: other || 0 });

say('— 告示の前の値を入れない —');
const src = fs.readFileSync(path.join(ROOT, 'kaitei-moshimo-calc.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
eq('改定の月は、改定の予定の表（kaitei-plan.js の hoshu-r9・same-building）と同じ月', [C.START_YM, C.START_YM], ['hoshu-r9', 'same-building'].map((id) => PLAN.ITEMS.find((x) => x.id === id).from.slice(0, 7)));
eq('部品に書いてある数は、改定の月・見本の −5/−10/−15・入れられる幅の 50 だけ（小数の率・単位の値が無い）',
  [C.PRESETS, C.MAX, /\d+\.\d+/.test(src.replace(/'2027-01-02'/, '')), (src.match(/\b\d{3,}\b/g) || []).filter((x) => !['2027', '100'].includes(x))], [[-5, -10, -15], 50, false, []]);
eq('画面に出す札は「仮の値（告示前）」', C.LABEL, '仮の値（告示前）');
eq('国の値の行は今0行（告示が出るまで足さない・足されたら画面は仮の値の欄を出さない）', RV.NATIONAL.length, 0);
eq('端末・通信・画面の道を持たない', /localStorage|sessionStorage|fetch\(|XMLHttpRequest|document\.|console\./.test(src), false);

say('— 仮の値の読み方 —');
eq('空は0・数はそのまま', ['', null, undefined, '0', '-10', '+3', '12.5', -15, 7].map(C.normPct), [0, 0, 0, 0, -10, 3, 12.5, -15, 7]);
eq('全角・−・▲・％ を読む', ['−１０', '▲5', '－１２．５％', ' -5 % ', '＋３'].map(C.normPct), [-10, -5, -12.5, -5, 3]);
eq('読めない・幅の外は null（0 とみなさない）', ['abc', '10-', '1.25', '51', '-50.1', '100', NaN, Infinity, 60, '1e1', '--5'].map(C.normPct), Array(11).fill(null));
eq('幅の端は入る', ['50', '-50', 50, -50].map(C.normPct), [50, -50, 50, -50]);

say('— 数える —');
const MS = [M('2027-04', 100000, 80000), M('2027-05', 100000, 80000), M('2027-06', 100000, 80000, 5000, 3000), M('2027-07', 90001, 80000, 5000, 3000)];
let r = C.compute({ months: MS, pct: { visit: -10, day: -5 } });
eq('4〜5月には仮の値を掛けない（差0・今の見込みのまま）', r.rows.slice(0, 2).map((x) => [x.on, x.now, x.diff, x.after]), [[false, 180000, 0, 180000], [false, 180000, 0, 180000]]);
eq('6月から後は項目ごとに掛ける（訪問 −10%・通所 −5%・ほかは0）', r.rows.slice(2).map((x) => [x.on, x.now, x.diff, x.after, x.by.visit.diff, x.by.day.diff, x.by.sogo.diff]),
  [[true, 188000, -14000, 174000, -10000, -4000, 0], [true, 178001, -13000, 165001, -9000, -4000, 0]]);
eq('合計は6月から後だけ・内訳の合計と一致・平均は合計÷月数', [r.months, r.total.now, r.total.diff, r.total.after, r.monthlyAvg, r.before.now, r.before.n, r.total.by.visit, r.total.by.day],
  [2, 366001, -27000, 339001, -13500, 360000, 2, { now: 190001, diff: -19000 }, { now: 160000, diff: -8000 }]);
eq('四捨五入は項目ごと・1か月ごと（90,001 の −10% は −9,000）', r.rows[3].by.visit, { now: 90001, diff: -9000 });
r = C.compute({ months: MS, pct: {} });
eq('仮の値が無ければ差は全部0で、any が false', [r.any, r.total.diff, r.rows.every((x) => x.diff === 0)], [false, 0, true]);
r = C.compute({ months: MS, pct: { visit: 5, sogo: -20, other: 10 } });
eq('増える仮の値・総合事業・分けられない方も数える', [r.any, r.rows[2].diff, r.total.by.sogo.diff, r.total.by.other.diff], [true, 5000 - 1000 + 300, -2000, 600]);
r = C.compute({ months: MS.slice(0, 2), pct: { visit: -10 } });
eq('改定の月より前の月だけなら、合計0・月数0', [r.months, r.total.diff, r.monthlyAvg, r.before.n], [0, 0, 0, 2]);
r = C.compute({ months: MS, pct: { visit: -10 }, startYm: '2027-07' });
eq('改定の月を渡せば、その月から掛ける', r.rows.map((x) => x.diff), [0, 0, 0, -9000]);

say('— 止める時 —');
eq('告示の値が入った後は、仮の値で数えない', C.compute({ months: MS, pct: { visit: -10 }, national: true }), { ok: false, reason: 'national' });
eq('読めない仮の値・文字のままの仮の値・幅の外は null', [{ visit: 'x' }, { visit: '-10' }, { day: 60 }, { sogo: NaN }].map((p) => C.compute({ months: MS, pct: p })), [null, null, null, null]);
eq('読めない額・月は null（0 で埋めない）', [[M('2027-06', -1, 0)], [M('2027-6', 1, 1)], [M('2027-06', NaN, 0)], [{ ym: '2027-06', visit: 1, day: 1, sogo: 1 }], [], null, [null]].map((ms) => C.compute({ months: ms, pct: {} })), Array(7).fill(null));
eq('読めない改定の月は null', C.compute({ months: MS, pct: {}, startYm: '2027/06' }), null);

say('— 出す月 —');
eq('今日が改定より前なら、4月から6月を入れて12か月（14か月分）', [C.monthsFor('2027-01').length, C.monthsFor('2027-01')[0], C.monthsFor('2027-01')[2], C.monthsFor('2027-01')[13]], [14, '2027-04', '2027-06', '2028-05']);
eq('今日が5月なら5月から・7月なら7月から（過ぎた月は出さない）', [C.monthsFor('2027-05')[0], C.monthsFor('2027-07')[0], C.monthsFor('2027-07').length], ['2027-05', '2027-07', 11]);
eq('全部過ぎたら空・読めない月は null', [C.monthsFor('2028-06'), C.monthsFor('2027/01'), C.monthsFor('2027-01', 0)], [[], null, null]);

say('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
