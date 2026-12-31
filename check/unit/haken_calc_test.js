/* 派遣の枠の数え方・求人の条件の案・求人の文（haken-calc.js・2026-12-31 本人指示）の試験
   実行: node check/unit/haken_calc_test.js  ★架空の日付・額だけ（氏名は型にも無い） */
'use strict';
const path = require('path');
const K = require(path.join(__dirname, '..', '..', 'haken-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const FULL = ['visit', 420, 960, 60], DAY = ['day', 540, 960, 60], AM = ['visit', 420, 540, 0];
const days = (ym, w) => { const o = []; for (let d = 1; d <= 31; d++) { const x = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1, d)); if (x.toISOString().slice(0, 7) === ym && x.getUTCDay() === w) o.push(x.toISOString().slice(0, 10)); } return o; };
const mk = (o) => Object.assign({ ok: true, ver: 1, rev: 3, months: [{ ym: '2026-10', sched: true, hold: 0 }, { ym: '2026-11', sched: false, hold: 0 }, { ym: '2026-12', sched: true, hold: 4 }, { ym: '2027-01', sched: true, hold: 0 }],
  slots: [], set: { rate: 2000, min: 1100, burden: 15, wages: { facility: {}, visit: { job: 1000, lo: 1100, hi: 1500 }, day: { job: 1050, lo: 1100, hi: 1300 } } } }, o || {});
const S = (d, g, q) => ({ d, q: q || 'o', g });

console.log('\n— 1. 答えの読み方 —');
t('形が違う答えは null（0回と取り違えない）', [null, {}, { ok: false }, 'x', mk({ slots: null }), mk({ months: null })].every((x) => K.read(x) === null));
const r1 = K.read(mk({ slots: [S('2026-12-07', [FULL]), S('2026-12-08', [['visit', 960, 420, 0]]), S('2026-02-30', [FULL]), S('2026-12-09', [])] }));
t('時刻の逆・暦に無い日・空の行は数えず、数だけ残す', r1.slots.length === 1 && r1.bad === 3, r1.bad);
t('資格の区分が無い・知らない値は「不明」に寄せる', K.slotOf({ d: '2026-12-07', g: [FULL] }).q === 'u' && K.slotOf(S('2026-12-07', [FULL], 'zz')).q === 'u');
t('設定の額は範囲の外・文字を null にする', (() => { const s = K.normSet({ rate: '2000', min: -1, burden: 200, wages: { visit: { lo: 1e9 } } }); return s.rate === null && s.burden === null && s.wages.visit.lo === null && s.wages.day.job === null; })());

console.log('\n— 2. 回数と時間 —');
const s2 = K.slotOf(S('2026-12-07', [DAY, AM, DAY]));
t('1日に2区分・同じ行が2つあっても1回・重なりは1度だけ（訪問2時間＋通所6時間）', s2.min === 480 && s2.off.visit === 120 && s2.off.day === 360, s2);
t('始まりと終わりは区分の端から端', s2.st === 420 && s2.en === 960);
t('休憩を引く（7:00〜16:00 休憩60分＝8時間）', K.slotOf(S('2026-12-07', [FULL])).min === 480);
t('夜勤は翌日の時刻で読む', (() => { const n = K.slotOf(S('2026-12-07', [['facility', 990, 1980, 120]])); return n && n.band === 'night' && n.min === 870 && K.hm(n.en) === '翌9:00'; })(), K.slotOf(S('2026-12-07', [['facility', 990, 1980, 120]])));
const mon = days('2026-12', 1), sat = days('2026-12', 6), sun = days('2026-12', 0), fri = days('2026-12', 5), wed = days('2026-12', 3);
const d3 = K.read(mk({ slots: [].concat(days('2026-10', 1).slice(0, 2).map((d) => S(d, [FULL])), mon.concat(sat).map((d) => S(d, [AM, DAY], 'c')), sun.map((d) => S(d, [FULL])), wed.slice(0, 1).map((d) => S(d, [FULL])), fri.map((d) => S(d, [DAY], 'n')), [S('2027-01-04', [FULL], 'u')]) }));
const bm = K.byMonth(d3), dec = bm.filter((m) => m.ym === '2026-12')[0];
t('月ごとの回数・時間・費用（時間×入れた額）', dec.n === mon.length + sat.length + sun.length + 1 + fri.length && dec.cost === Math.round(dec.min / 60 * 2000) && dec.hold === 4, dec);
t('予定の記録の無い月の次は「前の月との差」を出さない', dec.diff === null && bm.filter((m) => m.ym === '2027-01')[0].diff === 1 - dec.n, bm.map((m) => m.diff));
t('額が無い時は費用を0円にせず null', K.byMonth(K.read(mk({ slots: [S('2026-12-07', [FULL])], set: null })))[2].cost === null);
const of = K.byOffice(K.inMonths(d3.slots, ['2026-12'])), rk = K.ranking(K.inMonths(d3.slots, ['2026-12']));
t('事業所ごとの回数の合計は枠の数と同じ・時間の合計も同じ（応援の時間を足し漏らさない）', of.reduce((a, c) => a + c.n, 0) === dec.n && of.reduce((a, c) => a + c.min, 0) === dec.min);
t('多い順は回数の多い順', rk.every((x, i) => !i || rk[i - 1].n >= x.n) && rk[rk.length - 1].dow === 3);

console.log('\n— 3. 求人の条件の案 —');
const pl = K.plans(d3, ['2026-12']);
t('案は2〜3つで、記号は A から', pl.length >= 2 && pl.length <= 3 && pl[0].id === 'A' && pl[1].id === 'B', pl.length);
t('看護師・サ責の枠（金曜）と、資格の分からない枠は案に入れず、数を出す', pl.every((p) => p.days.every((d) => d.dow !== 5)) && JSON.stringify(K.skipped(d3, ['2026-12'])) === JSON.stringify({ n: fri.length, u: 0, gap: 0 }) && K.skipped(d3, ['2027-01']).u === 1 && K.plans(d3, ['2027-01']).length === 0);
t('月に1回だけの曜日（水曜）は案に入れない', pl.every((p) => p.days.every((d) => d.dow !== 3)));
t('週40時間を超えない・訪問の時間がある案は初任者研修以上が必ず要る', pl.every((p) => p.week <= 2400 && p.offices.indexOf('visit') >= 0 && p.needQual && /初任者研修以上/.test(p.qual)));
t('埋まる枠＋残る枠は、期間の枠の全部', pl.every((p) => p.slots + p.rest === dec.n), pl.map((p) => [p.slots, p.rest]));
t('介護福祉士の枠が替わる数を持つ', pl[0].kaifuku === mon.length + sat.length);
const A = pl[0];
t('時給の目安が最低賃金より低い時は最低賃金まで上げ、上げたと印す', A.wage.job === 1100 && A.wage.raised === true);
t('差＝今の派遣の費用 −（勤務の時間×時給×会社の負担）', A.job.month === Math.round(A.haken - A.workMin / 60 * 1100 * 1.15) && A.job.year === Math.round((A.haken - A.workMin / 60 * 1100 * 1.15) * 12), A.job);
t('勤務の時間は、枠の無い週の同じ曜日も数える（差を大きく見せない）', (() => { const d = K.read(mk({ slots: mon.slice(0, 3).concat(sat.slice(0, 3)).map((x) => S(x, [FULL])) })), p = K.plans(d, ['2026-12'])[0]; return p.slots === 6 && p.workMin === (mon.length + sat.length) * 480; })());
t('派遣の無い月を平均に入れると、枠は平均になる', (() => { const p = K.plans(d3, ['2026-12', '2026-11'])[0]; return p && p.slots === A.slots / 2; })());
t('損になる時はマイナスで出る', K.plans(K.read(mk({ slots: d3.slots.map((x) => 0) && mon.concat(sat).map((d) => S(d, [FULL])), set: { rate: 1200, burden: 15, min: 1100, wages: { visit: { hi: 1500 } } } })), ['2026-12'])[0].hi.month < 0);
t('損得の境: その額なら得・1円下なら損', (() => { const x = A.evenJob, c = A.workMin / 60 * 1100 * 1.15, h = A.slotMin / 60; return h * x >= c - 0.01 && h * (x - 1) < c; })());
t('会社の負担の率が無い時は差を出さない', K.plans(K.read(mk({ slots: mon.concat(sat).map((d) => S(d, [FULL])), set: { rate: 2000, min: 1100, wages: { visit: { lo: 1100 } } } })), ['2026-12'])[0].lo === null);
t('受け持つ時間より長い枠は「埋まる」に数えない（途中から人が減る置き換えを出さない）', (() => { const d = K.read(mk({ slots: mon.concat(sat).map((x) => S(x, [FULL])).concat([S(mon[0].replace(/..$/, '14'), [['visit', 420, 1140, 60]])].filter((z) => mon.indexOf(z.d) < 0)) })), p = K.plans(d, ['2026-12'])[0]; const e = K.read(mk({ slots: mon.concat(sat).map((x, i) => S(x, [i === 0 ? ['visit', 420, 1140, 60] : FULL])) })); const q = K.plans(e, ['2026-12'])[0]; return p.slots === mon.length + sat.length && q.slots === mon.length + sat.length - 1; })());
t('枠が無い・1曜日だけの時は案を作らない', K.plans(K.read(mk()), ['2026-12']).length === 0 && K.plans(K.read(mk({ slots: mon.map((d) => S(d, [FULL])) })), ['2026-12']).length === 0);

console.log('\n— 3b. 反証レビューで見つかった場面（2027-01-01） —');
const P = (slots, set) => K.plans(K.read(mk(Object.assign({ slots }, set ? { set } : {}))), ['2026-12']);
const ms = mon.concat(sat), SET = (v, d) => ({ rate: 2000, min: 1000, burden: 0, wages: { visit: v, day: d || {}, facility: {} } });
t('夜勤は深夜の割増25%を費用に入れる', (() => { const p = P(ms.map((d) => S(d, [['visit', 1260, 1860, 120]])), SET({ lo: 1000 }))[0]; return p.extra && p.lo.cost === Math.round(ms.length * (480 + 420 * 0.25) / 60 * 1000); })());
t('1日8時間を超える分も25%増し', (() => { const p = P(ms.map((d) => S(d, [['visit', 420, 1140, 60]])), SET({ lo: 1000 }))[0]; return p.lo.cost === Math.round(ms.length * (660 + 180 * 0.25) / 60 * 1000); })());
t('区分をまたぐ9時間の日は、行の休憩が0分でも60分を引く', (() => { const x = K.slotOf(S('2026-12-07', [['visit', 420, 720, 0], ['day', 720, 960, 0]])); return x.min === 480 && x.br === 60 && !x.gap; })());
t('中抜けの枠は案の型にも「埋まる」にも使わず、数を出す', (() => { const l = ms.map((d, i) => S(d, i % 2 ? [['visit', 660, 900, 0]] : [['visit', 420, 600, 0], ['visit', 960, 1140, 0]])), p = P(l); return p.length > 0 && p.every((x) => x.days.every((d) => d.en - d.st === 240)) && K.skipped(K.read(mk({ slots: l })), ['2026-12']).gap === Math.ceil(ms.length / 2); })());
t('同じ日に2人いる日は、案と同じ時刻の枠を1つだけ埋め、要る資格を落とさない', (() => { const p = P([].concat(...ms.map((d) => [S(d, [DAY]), S(d, [FULL])])))[0]; return p.needQual && p.slots === ms.length && p.rest === ms.length && p.slotMin === ms.length * 480; })());
t('時給の目安が片方の事業所だけの時は、低い方で差を出さず、足りない所を言う', (() => { const p = P(ms.map((d) => S(d, [AM, DAY])), SET({ lo: 1200 }, { job: 1100, lo: 1100 }))[0]; return p.wage.job === null && p.job === null && p.wage.miss.job.join() === 'visit' && p.wage.lo === 1200 && !p.wage.miss.lo && !p.wage.miss.hi; })());
t('休憩が1件だけ長い枠に引きずられない', P(ms.map((d, i) => S(d, [['visit', 420, 960, i ? 60 : 240]])))[0].workMin === ms.length * 480);

console.log('\n— 4. もとにする期間・求人の文・札 —');
const bs = K.bases(d3, '2026-12');
t('期間は記録のある月だけ・新しい順・続けて記録のある時だけ平均を出す', bs.map((b) => b.id).join() === '2027-01,2026-12,2026-10' && /予定/.test(bs[0].label) && K.bases({ months: ['2026-10', '2026-11', '2026-12'].map((ym) => ({ ym, sched: true })), slots: [] }, '2026-12').some((b) => b.id === 'r3' && b.yms.length === 3), bs.map((b) => b.id));
t('初めは今月・今月に枠が無ければ枠のあるいちばん新しい月', K.baseDefault(bs, '2026-12') === '2026-12' && K.baseDefault(bs, '2026-10') === '2026-10' && K.baseDefault(bs, '2026-11') === '2027-01' && K.baseDefault([], '2026-12') === '');
const tx = K.jobText(A, { title: '介護職員', place: '架空市1-1', wage: [1100, 1500], note: '' }, { visit: '架空ヘルパー' });
t('求人の文: 曜日・週の日数・時給・資格・仕事・勤務地が入る', /月・土・日|月・土/.test(tx) && tx.includes('週' + A.days.length + '日') && tx.includes('【時給】1,100円〜1,500円') && /初任者研修以上/.test(tx) && tx.includes('・架空ヘルパー：') && tx.includes('【勤務地】架空市1-1') && !/ひとこと|undefined|null|NaN/.test(tx), tx);
t('決めていない所は［　］で残し、注意に数を出す', /［[^］]*］の所が/.test(K.jobCheck(tx, [1100], 1100)[0]) && K.jobCheck('全部埋めた文', [1100], 1100).length === 0);
t('最低賃金より低い時給は注意を出す', K.jobCheck('文', [1000], 1100).length === 1);
t('文に「派遣」の事情や金額の内訳を書かない', !/派遣|費用|負担/.test(tx));
t('札の文: 増えた時だけ', K.badgeText({ ok: true, show: true, ym: '2027-01', count: 18, prev: 17 }) === '派遣の枠 1月 18回（前の月 17回）' && ['x', null, { ok: true, show: false }, { ok: true, show: true, ym: '2027-01', count: 17, prev: 17 }, { ok: true, show: true, ym: '2027-13', count: 2, prev: 1 }].every((x) => K.badgeText(x) === ''));
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
