/* 職員マスタの「勤怠の実績」の純関数（staff-actual-calc.js・2026-12-08 本人指示）の試験
   実行: node check/unit/staff_actual_calc_test.js
   守ること:
     1. 答えの形の確かめ（ok でない・配列でない・月分の外の行・形の違う行は捨てる）
     2. 事業所への分け方は勤怠の事業所別（kintai-yearly.js の siteTable）の1人分と同じ（同じ材料で合計が一致する）
     3. 実績の比率は整数の%で合計100（端数の大きい順に1ずつ）
     4. 常勤換算は標準様式1 の考え（常勤・専従は主の事業所で1人・非常勤は常勤の時間が上限・小数第2位以下切り捨て）
     5. 締めた月が無い時は nodata（画面は「実績なし」）・結んでいない・実働0・比べられない方には印を付けない
     6. 差が幅を「超える」時だけ印（ちょうどは付けない）
     7. 欄へ入れる値は勤怠の3つの事業所だけ（居宅・足した区分は返さない）
     9. freee から取り込んだ月分・厨房の方は比べない・常勤・専従は主の事業所に勤務のある月分だけ1人・常勤も1か月1.0まで・届いていないは月分ごと
   ★公開リポジトリの試験。架空の id だけを使う。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'staff-actual-calc.js'));
const Y = require(path.join(ROOT, 'kintai-yearly.js'));
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const M3 = [{ ym: '2098-03', from: '2098-02-16', to: '2098-03-15' }, { ym: '2098-02', from: '2098-01-16', to: '2098-02-15' }];
function resp(rows, months) { return { ok: true, months: months || M3, rows: rows }; }

console.log('1. 答えの形');
t('1a ok でない・形が違えば null', C.normalize(null) === null && C.normalize({ ok: false }) === null && C.normalize({ ok: true, months: {}, rows: [] }) === null);
const n1 = C.normalize(resp([
  { ym: '2098-03', master_id: 'S9001', office: 'facility', workMin: 100, paidMin: 0, byOffice: { facility: 100, cm: 5 } },
  { ym: '2097-01', master_id: 'S9001', office: 'facility', workMin: 50, byOffice: {} },     /* 月分の外 */
  { ym: '2098-03', master_id: '', workMin: 1 }, 'x', null,
  { ym: '2098-02', master_id: 'S9001', office: 'kitchen', workMin: 'x', paidMin: -5, byOffice: { day: 'bad', visit: 30 }, imported: 1 }
]));
t('1b 月分は新しい順・日数つき', eq(n1.months.map(m => m.ym + ':' + m.days), ['2098-03:28', '2098-02:31']));
t('1c 月分の外・id の無い行・形の違う行は捨てる', n1.byMaster.S9001.length === 2 && Object.keys(n1.byMaster).length === 1);
t('1d 事業所は3つの鍵の数だけ・主の事業所は3つ以外なら空・数でない実働は0・負の有休は0・取り込みは true だけ',
  eq(n1.byMaster.S9001[1], { ym: '2098-02', days: 31, office: '', workMin: 0, paidMin: 0, byOffice: { visit: 30 }, imported: false })
  && eq(n1.byMaster.S9001[0].byOffice, { facility: 100 }));
t('1e 締めた月が無い答えは months が空', C.normalize({ ok: true, months: [], rows: [] }).months.length === 0);

console.log('2. 分け方は勤怠の事業所別と同じ');
const people = [
  { staff: { office: 'facility', active: true }, sum: { workMin: 600, byOffice: { facility: 300.4, day: 200.6 } } },     /* 残り99分は主へ */
  { staff: { office: 'day', active: true }, sum: { workMin: 100, byOffice: { day: 80, visit: 40 } } },                 /* 和が超える＝縮める */
  { staff: { office: 'visit', active: true }, sum: { workMin: 250, byOffice: {} } }
];
const yt = Y.siteTable({ people: people });
const sums = { facility: 0, visit: 0, day: 0 };
people.forEach(p => { const s = C.splitMonth({ workMin: p.sum.workMin, byOffice: p.sum.byOffice, office: p.staff.office }); Object.keys(sums).forEach(k => { sums[k] += s[k]; }); });
const ap = Y.apportion({ facility: sums.facility, visit: sums.visit, day: sums.day, '': 0 }, 950);
t('2a 同じ材料で事業所ごとの合計が勤怠の事業所別と一致', yt.rows.every(r => r.office === '' || r.workMin === ap[r.office]), { yt: yt.rows.map(r => [r.office, r.workMin]), ap });
t('2b 主の事業所が無い人の残りは「どこか分からない分」', C.splitMonth({ workMin: 100, byOffice: { day: 40 }, office: '' })[''] === 60);

console.log('3. 実績の比率');
t('3a 合計100・端数の大きい順', eq(C.toPct({ facility: 1, visit: 1, day: 1 }), { facility: 34, visit: 33, day: 33 }) && eq(C.toPct({ facility: 2, day: 1 }), { facility: 67, day: 33 }));
t('3b 分が全部0なら空', eq(C.toPct({ facility: 0 }), {}));
t('3c 1つだけなら100', eq(C.toPct({ visit: 5 }), { visit: 100 }));

console.log('4. 常勤換算');
/* 28日の月分の常勤の時間 = 40h×28÷7 = 160h = 9600分 */
const one = d => [{ ym: '2098-03', days: 28, office: 'facility', workMin: d.w, paidMin: d.p || 0, byOffice: d.by, imported: false }];
let a = C.actualOf(one({ w: 9600, by: { facility: 7200, day: 2400 } }), { workStyle: 'full_con' });
t('4a 常勤・兼務は事業所ごとに時間で換算', eq(a.fte, { facility: 0.7, visit: 0, day: 0.2, total: 1 }), a.fte);
a = C.actualOf(one({ w: 9600, by: { facility: 9000, day: 600 } }), { workStyle: 'full_ded', primarySite: 'facility' });
t('4b 常勤・専従は主の事業所で1人・ほかは時間で換算', eq(a.fte, { facility: 1, visit: 0, day: 0, total: 1 }), a.fte);
a = C.actualOf(one({ w: 12000, by: { facility: 6000, day: 6000 } }), { workStyle: 'part_con' });
t('4c 非常勤は常勤の時間が上限（割合で縮める）', eq(a.fte, { facility: 0.5, visit: 0, day: 0.5, total: 1 }), a.fte);
a = C.actualOf(one({ w: 12000, by: { facility: 12000 } }), {});
t('4d 勤務形態の無い方は上限なし', a.fte.total === 1.2, a.fte);
a = C.actualOf(one({ w: 959, by: { facility: 959 } }), { workStyle: 'part_ded' });
t('4e 小数第2位以下は切り捨て（0.0998 → 0）', a.fte.facility === 0 && a.fte.total === 0, a.fte);
a = C.actualOf(one({ w: 8000, p: 1000, by: { facility: 8000 } }), { workStyle: 'full_ded', primarySite: 'facility' });
t('4f 常勤で常勤の時間（有休を含む）に届かなければ知らせ', a.fullShort === true);
a = C.actualOf(one({ w: 8600, p: 1000, by: { facility: 8600 } }), { workStyle: 'full_ded', primarySite: 'facility' });
t('4g 有休を含めて届けば知らせない', a.fullShort === false);
t('4h 行が無ければ常勤換算は null', C.actualOf([], {}).fte === null);
a = C.actualOf(one({ w: 9600, by: { facility: 9600 } }).concat([{ ym: '2098-02', days: 31, office: 'facility', workMin: 0, paidMin: 0, byOffice: {}, imported: true }]), { workStyle: 'part_con' });
t('4i 月分をまたぐ時は時間と常勤の時間を足して割る・取り込みの印を持つ', a.months === 2 && a.imported === true && a.fte.facility === Math.floor(9600 / (9600 + 40 * 60 * 31 / 7) * 10) / 10, a);

console.log('5. 見比べの状態');
const norm = C.normalize(resp([
  { ym: '2098-03', master_id: 'S9001', office: 'facility', workMin: 9600, byOffice: { facility: 6000, day: 3600 } },
  { ym: '2098-03', master_id: 'S9002', office: 'facility', workMin: 0, byOffice: {} },
  { ym: '2098-03', master_id: 'S9003', office: '', workMin: 100, byOffice: { day: 50 } }
]));
const act = id => C.actualOf(norm.byMaster[id] || [], {});
t('5a 締めた月が無い → nodata', C.compare(C.normalize({ ok: true, months: [], rows: [] }), 'S9001', { facility: 100 }, null).state === 'nodata');
t('5b 行が無い（勤怠と結んでいない）→ nolink', C.compare(norm, 'S9999', { facility: 100 }, C.actualOf([], {})).state === 'nolink');
t('5c 実働0 → nowork・印なし', (r => r.state === 'nowork' && !r.gap)(C.compare(norm, 'S9002', { facility: 100 }, act('S9002'))));
t('5d どこか分からない勤務 → unknown・印なし', (r => r.state === 'unknown' && !r.gap)(C.compare(norm, 'S9003', { day: 100 }, act('S9003'))));
t('5e 手の比率が無い → nohand', C.compare(norm, 'S9001', null, act('S9001')).state === 'nohand');
t('5f 居宅・足した区分に比率がある → other・印なし', (r => r.state === 'other' && !r.gap)(C.compare(norm, 'S9001', { facility: 50, cm: 50 }, act('S9001'))));
t('5g 居宅が 0 だけなら比べる', C.compare(norm, 'S9001', { facility: 63, day: 37, cm: 0 }, act('S9001')).state === 'ok');

console.log('6. 幅');
/* 実績 施設63・通所38（6000:3600 → 62.5:37.5 → 端数の大きい順は同じ 0.5 → 分の多い施設へ） */
t('6a 実績の比率', eq(act('S9001').pct, { facility: 63, day: 37 }), act('S9001').pct);
let r = C.compare(norm, 'S9001', { facility: 73, day: 27 }, act('S9001'));
t('6b ちょうど10ポイントは印なし', r.state === 'ok' && r.maxGap === 10 && eq(r.diffs, { facility: 10, day: -10 }), r);
r = C.compare(norm, 'S9001', { facility: 74, day: 26 }, act('S9001'));
t('6c 10ポイントを超えれば印', r.state === 'gap' && r.gap && r.maxGap === 11);
r = C.compare(norm, 'S9001', { facility: 100 }, act('S9001'));
t('6d 手に無い事業所の実績も差に入る', r.diffs.day === -37 && r.gap);
t('6e 幅は引数で変えられる', C.compare(norm, 'S9001', { facility: 74, day: 26 }, act('S9001'), { gapPt: 15 }).gap === false);

console.log('7. 手の比率と欄へ入れる値');
t('7a 比率があればそれ', eq(C.handRatios({ facility: 60, day: 40 }, ['facility', 'day']), { facility: 60, day: 40 }));
t('7b 比率が空で所属が1つなら100', eq(C.handRatios({}, ['visit']), { visit: 100 }));
t('7c 比率が空で所属が2つ以上なら null', C.handRatios({}, ['visit', 'day']) === null && C.handRatios(null, []) === null);
t('7d 欄へ入れる値: 実績の事業所と、手で入れて実績の無い事業所は0・居宅は返さない',
  eq(C.fillValues({ pct: { facility: 63, day: 37 } }, { facility: 50, visit: 30, cm: 20 }), { facility: 63, visit: 0, day: 37 }));
t('7e 実績が無ければ空', eq(C.fillValues(null, { facility: 100 }), {}));

console.log('8. 月分の見出し');
t('8a 複数の月分', C.monthsLabel([{ ym: '2098-03' }, { ym: '2098-02' }, { ym: '2098-01' }]) === '2098年1月分〜3月分（締めた3か月）');
t('8b 年をまたぐ', C.monthsLabel([{ ym: '2099-01' }, { ym: '2098-12' }]) === '2098年12月分〜2099年1月分（締めた2か月）');
t('8c 1つ', C.monthsLabel([{ ym: '2098-11' }]) === '2098年11月分（締めた月）' && C.monthsLabel([]) === '');

console.log('9. 反証レビューで見つけた場面（2026-12-08）');
const R31 = (o) => Object.assign({ ym: '2098-01', days: 31, office: 'facility', workMin: 0, paidMin: 0, byOffice: {}, imported: false }, o);
const nImp = C.normalize(resp([{ ym: '2098-03', master_id: 'S9101', office: 'facility', workMin: 9600, byOffice: { facility: 9600 }, imported: true }]));
const aImp = C.actualOf(nImp.byMaster.S9101, { workStyle: 'full_con', primarySite: 'facility' });
t('9a freee から取り込んだ月分を含むと imported で比べない（印を付けない）',
  C.compare(nImp, 'S9101', { facility: 60, day: 40 }, aImp).state === 'imported' && C.compare(nImp, 'S9101', { facility: 60, day: 40 }, aImp).gap === false);
const nK = C.normalize(resp([{ ym: '2098-03', master_id: 'S9102', office: 'facility', workMin: 9600, byOffice: { facility: 9600 } }]));
const aK = C.actualOf(nK.byMaster.S9102, {});
t('9b 厨房の方（法人設定から出した比率）は kitchen で比べない', C.compare(nK, 'S9102', { facility: 50, day: 50 }, aK, { kitchen: true }).state === 'kitchen'
  && C.compare(nK, 'S9102', { facility: 50, day: 50 }, aK).state === 'gap');
const aNoPrim = C.actualOf([R31({ days: 28, workMin: 9600, byOffice: { visit: 9600 } })], { workStyle: 'full_ded', primarySite: 'facility' });
t('9c 常勤・専従で主の事業所に勤務が無い月分は1人と数えない（合計が2にならない）', aNoPrim.fte.total === 1 && aNoPrim.fte.facility === 0 && aNoPrim.fte.visit === 1, aNoPrim.fte);
const aMix = C.actualOf([R31({ days: 28, workMin: 9600, byOffice: { facility: 9600 } }), R31({ days: 28, workMin: 9600, byOffice: { visit: 9600 } })],
  { workStyle: 'full_ded', primarySite: 'facility' });
t('9d 主の事業所に勤務のある月分だけ1人（2か月のうち1か月なら施設0.5・訪問0.5）', aMix.fte.facility === 0.5 && aMix.fte.visit === 0.5 && aMix.fte.total === 1, aMix.fte);
const aOt = C.actualOf([R31({ days: 28, workMin: 12000, byOffice: { facility: 7200, day: 4800 } })], { workStyle: 'full_con', primarySite: 'facility' });
t('9e 常勤・兼務も1か月で1.0を超えない（残業の分で増えない）', aOt.fte.total === 1 && aOt.fte.facility === 0.6 && aOt.fte.day === 0.4, aOt.fte);
const a176 = C.actualOf([R31({ workMin: 176 * 60, byOffice: { facility: 176 * 60 } })], { workStyle: 'full_con', primarySite: 'facility' });
t('9f 31日の月分に所定の176時間を働いた常勤の方には「届いていない」を出さない（許しは1か月に8時間）', a176.fullShort === false);
const aShort = C.actualOf([R31({ workMin: 160 * 60, byOffice: { facility: 160 * 60 } }), R31({ workMin: 200 * 60, byOffice: { facility: 200 * 60 } })],
  { workStyle: 'full_con', primarySite: 'facility' });
t('9g 届いていないは月分ごとに見る（合計で足りていても、足りない月分があれば出す）', aShort.fullShort === true);

console.log(`\n合格 ${pass} / 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
