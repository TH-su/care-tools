/* 週間計画の「請求の照合」の純関数（cs-recon-calc.js）の試験（2026-12-18 新設・本人指示）
   実行: node check/unit/cs_recon_calc_test.js
   何を守るか:
     1. 請求の CSV（架空・被保険者番号も事業所番号も架空）を読み、提供月・介護度・サービスごとの回数と単位を拾う
     2. 予定の側は受け口の1コマの内訳 × その月の曜日の日数（週の単位 × 4.3 は使わない）
     3. 違いを「介護度・回数・加算・減算・日割り」に分け、違いのある方だけ氏名つきで返す
     4. 請求にあって週間計画で見つからない方・比べられない方は数だけ（氏名を出さない）
     5. 過誤申立の1行（介護度・加算・減算・日割りは当たる見込み・回数だけは当たらない見込み・請求に無いのは月遅れ）
     6. 端末に残す控えは月・件数・種類だけ（被保険者番号・氏名・番号・単位を入れない）
     7. 崩れた入力で例外を外へ出さない
   氏名・番号は全部架空。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'cs-recon-calc.js'));
const fs = require('fs');

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ ' + name); } }
function eq(name, a, b) { ok(name + '（' + JSON.stringify(a) + ' / ' + JSON.stringify(b) + '）', JSON.stringify(a) === JSON.stringify(b)); }

/* ── 架空の請求の CSV を組む（実際の請求の CSV と同じ列の位置・値は架空） ── */
const INS = '000000';           /* 架空の保険者番号 */
function head() { return ['1', '1', '0', '0', '711', '', '', 'X000000000', '', '', '202612'].join(','); }
function basic(ym, ins, lv) { const r = new Array(58).fill(''); r[0] = '2'; r[2] = '7131'; r[3] = '01'; r[4] = ym; r[6] = INS; r[7] = ins; r[16] = lv; return r.join(','); }
function line(ym, ins, svc, code, per, count, total, rt) {
  const r = new Array(20).fill(''); r[0] = '3'; r[2] = rt || '7131'; r[3] = '02'; r[4] = ym; r[6] = INS; r[7] = ins;
  r[8] = svc; r[9] = '"' + code + '"'; r[10] = String(per); r[11] = String(count); r[15] = String(total); return r.join(',');
}
function sum(ym, ins, n) { const r = new Array(40).fill(''); r[0] = '4'; r[2] = '7131'; r[3] = '10'; r[4] = ym; r[6] = INS; r[7] = ins; r[10] = String(n); return r.join(','); }

/* 2026-11 の曜日の日数: 11/1 は日曜。月=5（2,9,16,23,30）火=4 水=4 木=4 金=4 土=4 日=5 */
const wd = C.weekdayCounts('2026-11');
eq('1-1 2026年11月の曜日の日数（月〜日）', wd, [5, 4, 4, 4, 4, 4, 5]);
eq('1-2 月の終わり', C.monthEnd('2026-11'), '2026-11-30');
eq('1-3 崩れた月', C.weekdayCounts('2026-13'), [0, 0, 0, 0, 0, 0, 0]);

/* 予定: 架空の受け口の答え（breakdown の形は cs-units-calc.js の getUnitBreakdown と同じ） */
function visitAns(units, gensan, shogu) {
  const b = [{ label: '身体１生活１Ⅰ', units: units }];
  if (gensan) b.push({ label: '同一建物減算（-10%）', units: gensan, hideInDisplay: true });
  if (shogu) b.push({ label: '処遇改善加算', units: shogu, outsideLimit: true });
  return { units: units, display: units, limitUnits: units, breakdown: b };
}
function dayAns(base, bath, gensan, shogu) {
  const b = [{ label: '通所介護', units: base }, { label: '個別機能訓練加算', units: 56 }];
  if (bath) b.push({ label: '入浴介助加算', units: 40 });
  if (shogu) b.push({ label: '処遇改善加算', units: shogu, outsideLimit: true });
  if (gensan) b.push({ label: '同一建物減算', units: -94, hideInDisplay: true });
  return { units: base, display: base, limitUnits: base, breakdown: b };
}
function ans(level, evs, extra) { return Object.assign({ ok: true, level: level, levels: [{ level: level, days: 30 }], monthUnits: 1000, events: evs }, extra || {}); }

/* 方A: 訪問 月曜（5回）・請求も5回＝同じ */
/* 方B: 通所 水曜（4回）・請求は3回＝回数 */
/* 方C: 通所 金曜（4回）・請求の介護度が違う＝介護度（単位も違う） */
/* 方D: 訪問 火曜（4回）・請求に同一建物減算が無い＝減算 */
/* 方E: 総合事業 月の定額・請求は日割りの額＝日割り */
/* 方F: 週間計画に予定があるのに請求に無い＝回数（請求に無い） */
/* 方G: 今の計画が 11/15 から＝比べられない */
/* 請求だけにいる方（週間計画で見つからない）: 9999999999 */
const ym = '202611';
const csv = [head(),
  basic(ym, '1000000001', '22'), line(ym, '1000000001', '11', '2013', 371, 5, 1855), line(ym, '1000000001', '11', '4114', 0, 1, -185), line(ym, '1000000001', '11', '6183', 151, 1, 151), sum(ym, '1000000001', 1855),
  basic(ym, '1000000002', '23'), line(ym, '1000000002', '15', '2248', 502, 3, 1506), line(ym, '1000000002', '15', '5051', 56, 3, 168), line(ym, '1000000002', '15', '5611', -94, 3, -282), line(ym, '1000000002', '15', '6184', 120, 1, 120), sum(ym, '1000000002', 1674),
  basic(ym, '1000000003', '24'), line(ym, '1000000003', '15', '2249', 560, 4, 2240), line(ym, '1000000003', '15', '5051', 56, 4, 224), line(ym, '1000000003', '15', '5611', -94, 4, -376), line(ym, '1000000003', '15', '6184', 150, 1, 150),
  basic(ym, '1000000004', '21'), line(ym, '1000000004', '11', '2013', 371, 4, 1484), line(ym, '1000000004', '11', '6183', 140, 1, 140),
  basic(ym, '1000000005', '13'), line(ym, '1000000005', 'A2', '1111', 0, 1, 980, '71R1'),
  basic(ym, '1000000007', '22'), line(ym, '1000000007', '11', '2013', 371, 2, 742),
  basic(ym, '9999999999', '22'), line(ym, '9999999999', '11', '2013', 371, 1, 371),
  basic('202610', '1000000001', '22'), line('202610', '1000000001', '11', '2013', 371, 4, 1484)
].join('\r\n') + '\r\n';

const bill = C.parseCsv(csv);
ok('2-1 請求の CSV として読める', bill.ok === true);
eq('2-2 提供月の一覧', bill.months, ['2026-10', '2026-11']);
const pA = bill.people['2026-11|' + INS + '|1000000001'];
ok('2-3 方Aの介護度', pA && pA.level === '要介護2');
ok('2-4 方Aの訪問の回数と単位', pA && pA.svcs.visit.baseCount === 5 && pA.svcs.visit.baseUnits === 1855);
ok('2-5 方Aの減算・処遇改善', pA && pA.svcs.visit.gensan === -185 && pA.svcs.visit.shogu === 151);
eq('2-6 項目の符号の分け方（訪問の加算・通所の加算・減算・処遇改善・総合事業）',
  [C.codeKind('visit', '4001', 200), C.codeKind('day', '5301', 40), C.codeKind('day', '5611', -94), C.codeKind('visit', '6183', 151), C.codeKind('sogo', '1111', 1176), C.codeKind('visit', '6837', 245), C.codeKind('day', '9999', 1)],
  ['kasan', 'kasan', 'gensan', 'shogu', 'base', 'base', 'unknown']);
const only11 = C.parseCsv(csv, '2026-11');
ok('2-7 提供月を絞ると10月の人は入らない', Object.keys(only11.people).every(k => k.indexOf('2026-11') === 0));
eq('2-8 請求の CSV でない文', C.parseCsv('a,b,c\n1,2,3\n').error, 'notbilling');
ok('2-9 カンマと "" を含む欄', JSON.stringify(C.splitCsv('"a,b","c""d",e\n')) === JSON.stringify([['a,b', 'c"d', 'e']]));
ok('2-10 頭の BOM を外す', C.splitCsv('\uFEFFx,y')[0][0] === 'x');

const residents = [
  { id: 'A', name: '見本 一郎', insuredNo: '1000000001', events: [{ id: 'a1', serviceType: 'visit', category: '身体１生活１', dayOfWeek: 0, startTime: '10:00', endTime: '11:00' }] },
  { id: 'B', name: '見本 二郎', insuredNo: '1000000002', events: [{ id: 'b1', serviceType: 'daycare', dayOfWeek: 2, startTime: '09:30', endTime: '16:30' }] },
  { id: 'C', name: '見本 三郎', insuredNo: '1000000003', events: [{ id: 'c1', serviceType: 'daycare', dayOfWeek: 4, startTime: '09:30', endTime: '16:30' }] },
  { id: 'D', name: '見本 四郎', insuredNo: '1000000004', events: [{ id: 'd1', serviceType: 'visit', category: '身体１生活１', dayOfWeek: 1, startTime: '10:00', endTime: '11:00' }] },
  { id: 'E', name: '見本 五郎', insuredNo: '1000000005', events: [{ id: 'e1', serviceType: 'visit', category: 'A2111', dayOfWeek: 0, startTime: '10:00', endTime: '10:45' }, { id: 'e2', serviceType: 'visit', category: 'A2111', dayOfWeek: 3, startTime: '10:00', endTime: '10:45' }] },
  { id: 'F', name: '見本 六郎', insuredNo: '1000000006', events: [{ id: 'f1', serviceType: 'visit', category: '身体１生活１', dayOfWeek: 5, startTime: '10:00', endTime: '11:00' }] },
  { id: 'G', name: '見本 七郎', insuredNo: '1000000007', planFrom: '2026-11-15', events: [{ id: 'g1', serviceType: 'visit', category: '身体１生活１', dayOfWeek: 0, startTime: '10:00', endTime: '11:00' }] },
  { id: 'H', name: '見本 八郎', insuredNo: '', events: [] }
];
const answers = {
  A: ans('要介護2', { a1: visitAns(371, -37, 31) }),
  B: ans('要介護3', { b1: dayAns(502, false, true, 30) }),
  C: ans('要介護3', { c1: dayAns(502, false, true, 30) }),
  D: ans('要介護1', { d1: visitAns(371, -37, 31) }),
  E: ans('要支援2', { e1: { units: 1176, breakdown: [{ label: '【A21】', units: 1176 }] }, e2: { units: 1176, breakdown: [{ label: '【A21】', units: 1176 }] } }),
  F: ans('要介護2', { f1: visitAns(371, -37, 31) }),
  G: ans('要介護2', { g1: visitAns(371, -37, 31) }),
  H: ans('要介護1', {}, { monthUnits: 0 })
};

const expA = C.expectOf('2026-11', residents[0].events, answers.A);
ok('3-1 予定は1コマ × 月曜の日数（5回・371×5）', expA.ok && expA.svcs.visit.baseCount === 5 && expA.svcs.visit.baseUnits === 1855);
ok('3-2 予定の減算・処遇改善も日数を掛ける', expA.svcs.visit.gensan === -185 && expA.svcs.visit.shogu === 155);
const expE = C.expectOf('2026-11', residents[4].events, answers.E);
ok('3-3 総合事業は月の定額（同じ区分は月に1回）', expE.svcs.sogo.baseCount === 1 && expE.svcs.sogo.baseUnits === 1176);
ok('3-4 答えの無い方は ok:false', C.expectOf('2026-11', [], null).ok === false);
{ /* 3-5 訪問・通所でない種類の予定（自費など）は、内訳があっても数えない */
  const x = C.expectOf('2026-11', [{ id: 'z1', serviceType: 'other', dayOfWeek: 0 }], { ok: true, levels: [], events: { z1: { breakdown: [{ label: '何か', units: 100 }] } } });
  ok('3-5 訪問・通所でない予定は数えない', x.ok === true && Object.keys(x.svcs || {}).length === 0); }

const res = C.reconcile({ ym: '2026-11', bill: bill, residents: residents, answers: answers });
ok('4-1 照合できる', res.ok === true);
const by = {}; res.people.forEach(p => { by[p.id] = p; });
ok('4-2 方Aは同じ（違いの一覧に出ない）', !by.A);
eq('4-3 方Bは回数', by.B && by.B.kinds, ['count']);
ok('4-4 方Cは介護度', by.C && by.C.kinds.indexOf('level') >= 0 && by.C.kinds.indexOf('count') < 0);
eq('4-5 方Dは減算', by.D && by.D.kinds, ['gensan']);
eq('4-6 方Eは日割り', by.E && by.E.kinds, ['hiwari']);
ok('4-7 方Fは請求に無い（回数）', by.F && by.F.missing === true && by.F.kinds[0] === 'count');
ok('4-8 方Gは比べられない（一覧に出ない・数だけ）', !by.G && res.cannot === 1);
eq('4-9 請求にあって週間計画で見つからない方の数', res.nomatch, 1);
ok('4-10 違いのある方だけ氏名がある', res.people.every(p => /^見本/.test(p.name)) && res.people.length === 5);
ok('4-11 答えに被保険者番号を入れない', JSON.stringify(res).indexOf('1000000') < 0 && JSON.stringify(res).indexOf('9999999999') < 0);
eq('4-12 種類ごとの人数', res.counts, { level: 1, count: 2, kasan: 0, gensan: 1, hiwari: 1 });
eq('4-13 照らした人数・同じ人数', [res.compared, res.same], [6, 1]);

/* 回数が違う時は回数だけ（週間計画は見込みなので、休んだ日の内訳で加算の額がずれても加算の違いにしない・2026-12-18 反証レビューで改めた） */
const csvB2 = [head(), basic(ym, '1000000002', '23'), line(ym, '1000000002', '15', '2248', 502, 3, 1506), line(ym, '1000000002', '15', '5051', 56, 3, 168), line(ym, '1000000002', '15', '5301', 40, 3, 120),
  line(ym, '1000000002', '15', '5611', -94, 3, -282), line(ym, '1000000002', '15', '6184', 120, 1, 120)].join('\n');
{ const g = C.reconcile({ ym: '2026-11', bill: C.parseCsv(csvB2), residents: [residents[1]], answers: answers }).people[0];
  /* 予定に無い入浴介助加算が請求にある＝加算（確かめる文）。回数のずれで動く額は比べない */
  eq('4-13b 回数の違いと、予定に無い加算', g.kinds, ['count', 'kasan']);
  ok('4-13c 予定に無い加算は「決められない」の文', /週間計画では決められません/.test(g.kago)); }
/* 加算: 請求に初回加算があり、予定に無い */
const csvK = [head(), basic(ym, '1000000001', '22'), line(ym, '1000000001', '11', '2013', 371, 5, 1855), line(ym, '1000000001', '11', '4001', 200, 1, 200),
  line(ym, '1000000001', '11', '4114', 0, 1, -185), line(ym, '1000000001', '11', '6183', 170, 1, 170)].join('\n');
const resK = C.reconcile({ ym: '2026-11', bill: C.parseCsv(csvK), residents: [residents[0]], answers: answers });
eq('4-14 初回加算は加算', resK.people[0] && resK.people[0].kinds, ['kasan']);
ok('4-14b 初回加算など実績で付く加算は「決められない」の文（当たる見込みとしない）', resK.people[0] && /週間計画では決められません/.test(resK.people[0].kago));
/* 減算の端数（月の合計に率）は回数までは違いにしない */
const csvR = [head(), basic(ym, '1000000001', '22'), line(ym, '1000000001', '11', '2013', 371, 5, 1855), line(ym, '1000000001', '11', '4114', 0, 1, -186), line(ym, '1000000001', '11', '6183', 151, 1, 151)].join('\n');
ok('4-15 減算の端数は違いにしない', C.reconcile({ ym: '2026-11', bill: C.parseCsv(csvR), residents: [residents[0]], answers: answers }).people.length === 0);
/* 処遇改善が請求に無い＝加算 */
const csvS = [head(), basic(ym, '1000000001', '22'), line(ym, '1000000001', '11', '2013', 371, 5, 1855), line(ym, '1000000001', '11', '4114', 0, 1, -185)].join('\n');
eq('4-16 処遇改善の付け忘れは加算', C.reconcile({ ym: '2026-11', bill: C.parseCsv(csvS), residents: [residents[0]], answers: answers }).people[0].kinds, ['kasan']);
/* 同じ被保険者番号の方が2人いれば、取り違えないよう2人とも照らさず比べられない方に数える */
const dup = C.reconcile({ ym: '2026-11', bill: bill, residents: [residents[1], Object.assign({}, residents[0], { insuredNo: '1000000002' })], answers: answers });
ok('4-17 同じ被保険者番号の方は2人とも比べられない方', dup.compared === 0 && dup.cannot === 2 && dup.people.length === 0);
ok('4-18 被保険者番号の全角・空白を直して照らす', C.normIns(' １０００ ０００００１ ') === '1000000001' && C.normIns('abc!') === '');

/* ── 9. 反証レビュー（2026-12-18）の場面: 実績の違いだけで「当たる見込み」を出さない ── */
{
  const R = (id, evs, extra) => Object.assign({ id: id, name: '見本 ' + id, insuredNo: '20000000' + id.slice(-2), events: evs }, extra || {});
  const vEv = (id, d) => ({ id: id, serviceType: 'visit', category: '身体１生活１', dayOfWeek: d });
  const dEv = (id, d) => ({ id: id, serviceType: 'daycare', dayOfWeek: d });
  const vA = (u) => ({ units: u, breakdown: [{ label: '身体', units: u }, { label: '同一建物減算（-10%）', units: -Math.round(u / 10), hideInDisplay: true }, { label: '処遇改善加算', units: 20, outsideLimit: true }] });
  const dA = (bath) => ({ units: 502, breakdown: [{ label: '通所介護', units: 502 }, { label: '個別機能訓練加算', units: 56 }].concat(bath ? [{ label: '入浴介助加算', units: 40 }] : [])
    .concat([{ label: '処遇改善加算', units: 30, outsideLimit: true }, { label: '同一建物減算', units: -94, hideInDisplay: true }]) });
  const one = (csvRows, r, a, opt) => C.reconcile(Object.assign({ ym: '2026-11', bill: C.parseCsv([head()].concat(csvRows).join('\n')), residents: [r], answers: { [r.id]: a } }, opt || {}));
  /* 9-1 単位の違う訪問が混ざる方が月曜を1回休んだ: 回数だけ */
  const r1 = R('x01', [vEv('m', 0), vEv('t', 1)]);
  const a1 = ans('要介護2', { m: vA(464), t: vA(196) });
  const g1 = one([basic(ym, '2000000001', '22'), line(ym, '2000000001', '11', '2025', 464, 4, 1856), line(ym, '2000000001', '11', '2013', 196, 4, 784), line(ym, '2000000001', '11', '4114', 0, 1, -264), line(ym, '2000000001', '11', '6183', 150, 1, 150)], r1, a1);
  eq('9-1 混ざった訪問で1回休んだ＝回数だけ', g1.people[0] && g1.people[0].kinds, ['count']);
  /* 9-2 入浴のある曜日と無い曜日・月曜を1回休んだ: 回数だけ */
  const r2 = R('x02', [dEv('m', 0), dEv('w', 2)]);
  const a2 = ans('要介護3', { m: dA(true), w: dA(false) });
  const g2 = one([basic(ym, '2000000002', '23'), line(ym, '2000000002', '15', '2248', 502, 8, 4016), line(ym, '2000000002', '15', '5051', 56, 8, 448), line(ym, '2000000002', '15', '5301', 40, 4, 160), line(ym, '2000000002', '15', '5611', -94, 8, -752), line(ym, '2000000002', '15', '6184', 200, 1, 200)], r2, a2);
  eq('9-2 入浴のある日と無い日・1回休んだ＝回数だけ', g2.people[0] && g2.people[0].kinds, ['count']);
  /* 9-3 出席は同じで入浴を1回断った: 違いにしない */
  const g3 = one([basic(ym, '2000000002', '23'), line(ym, '2000000002', '15', '2248', 502, 9, 4518), line(ym, '2000000002', '15', '5051', 56, 9, 504), line(ym, '2000000002', '15', '5301', 40, 4, 160), line(ym, '2000000002', '15', '5611', -94, 9, -846), line(ym, '2000000002', '15', '6184', 200, 1, 200)], r2, a2);
  ok('9-3 入浴を1回断っただけは違いにしない', g3.people.length === 0 && g3.same === 1);
  /* 9-3b 個別機能訓練加算が丸ごと無い: 加算（当たる見込み） */
  const g3b = one([basic(ym, '2000000002', '23'), line(ym, '2000000002', '15', '2248', 502, 9, 4518), line(ym, '2000000002', '15', '5301', 40, 5, 200), line(ym, '2000000002', '15', '5611', -94, 9, -846), line(ym, '2000000002', '15', '6184', 200, 1, 200)], r2, a2);
  ok('9-3b 加算が丸ごと抜けたら加算・確かめる文（方ごとの対象かどうかは週間計画に無い）', g3b.people[0] && g3b.people[0].kinds.join() === 'kasan' && /^過誤申立に当たるかは週間計画では決められません/.test(g3b.people[0].kago));
  /* 9-4 同じ CSV に通所があるのに、この方の通所は0回: 回数だけ */
  const r4 = R('x04', [vEv('m', 0), dEv('w', 2)]);
  const a4 = ans('要介護2', { m: vA(371), w: dA(false) });
  const g4 = one([basic(ym, '2000000004', '22'), line(ym, '2000000004', '11', '2013', 371, 5, 1855), line(ym, '2000000004', '11', '4114', 0, 1, -185), line(ym, '2000000004', '11', '6183', 150, 1, 150),
    basic(ym, '2000000099', '22'), line(ym, '2000000099', '15', '2248', 502, 1, 502)], r4, a4);
  eq('9-4 片方のサービスが0回＝回数だけ', g4.people[0] && g4.people[0].kinds, ['count']);
  /* 9-5 総合事業と処遇改善 6183: 違いにしない */
  const r5 = R('x05', [{ id: 's', serviceType: 'visit', category: 'A2111', dayOfWeek: 0 }]);
  const a5 = ans('要支援2', { s: { units: 1176, breakdown: [{ label: '【A21】', units: 1176 }] } });
  const g5 = one([basic(ym, '2000000005', '13'), line(ym, '2000000005', 'A2', '1111', 0, 1, 1176, '71R1'), line(ym, '2000000005', 'A2', '6183', 0, 1, 160, '71R1')], r5, a5);
  ok('9-5 総合事業の処遇改善は違いにしない', g5.people.length === 0 && g5.same === 1);
  /* 9-6 月の途中で介護度が変わった方: 比べられない */
  const a6 = Object.assign(ans('要介護3', { m: dA(true), w: dA(false) }), { levels: [{ level: '要介護2', days: 15 }, { level: '要介護3', days: 15 }] });
  const g6 = one([basic(ym, '2000000002', '23'), line(ym, '2000000002', '15', '2248', 480, 9, 4320)], r2, a6);
  ok('9-6 月の途中で介護度が変わった方は比べられない', g6.people.length === 0 && g6.cannot === 1);
  /* 9-7 訪問だけの CSV: 通所の予定は比べない・通所だけの方を請求に無いとしない */
  const r7 = R('x07', [dEv('w', 2)]);
  const g7 = one([basic(ym, '2000000004', '22'), line(ym, '2000000004', '11', '2013', 371, 5, 1855)], r7, ans('要介護2', { w: dA(false) }));
  ok('9-7 CSV に無い種類だけの方は請求に無いとしない', g7.people.length === 0 && g7.compared === 0);
  const g7b = one([basic(ym, '2000000004', '22'), line(ym, '2000000004', '11', '2013', 371, 5, 1855), line(ym, '2000000004', '11', '4114', 0, 1, -185), line(ym, '2000000004', '11', '6183', 150, 1, 150)], r4, a4);
  ok('9-7b 訪問だけの CSV では通所の予定を比べない', g7b.people.length === 0 && g7b.same === 1);
  /* 9-8 月遅れの月: 請求に無い方を出さない */
  const g8 = one([basic(ym, '2000000099', '22'), line(ym, '2000000099', '11', '2013', 371, 1, 371)], r1, a1, { late: true });
  ok('9-8 月遅れの月は請求に無い方を出さない', g8.people.length === 0 && g8.cannot === 1);
  /* 9-9 要支援の通所（算定対象外）: 比べられない */
  const r9 = R('x09', [dEv('w', 2)]);
  const g9 = one([basic(ym, '2000000009', '13'), line(ym, '2000000009', 'A6', '1111', 0, 1, 1600, '71R1')], r9, ans('要支援2', { w: { units: 0, breakdown: [{ label: '通所介護', units: 0 }, { label: '算定対象外', units: 0 }] } }));
  ok('9-9 要支援の通所は比べられない', g9.people.length === 0 && g9.cannot === 1);
  /* 9-10 事業対象者の符号: 介護度の違いにしない */
  const g10 = one([basic(ym, '2000000005', '06'), line(ym, '2000000005', 'A2', '1111', 0, 1, 1176, '71R1')], r5, a5);
  ok('9-10 事業対象者は介護度の違いにしない', g10.people.length === 0);
  /* 9-11 退去・入居前など（away）の方: 請求に無いとしない */
  const g11 = one([basic(ym, '2000000099', '22'), line(ym, '2000000099', '11', '2013', 371, 1, 371)], Object.assign({}, r1, { away: true }), a1);
  ok('9-11 この月に請求が無くてよい方は出さない', g11.people.length === 0 && g11.cannot === 1);
  /* 9-12 被保険者番号の無い方は数だけ */
  const g12 = one([basic(ym, '2000000099', '22'), line(ym, '2000000099', '11', '2013', 371, 1, 371)], Object.assign({}, r1, { insuredNo: '' }), a1);
  ok('9-12 被保険者番号の無い方は数だけ', g12.people.length === 0 && g12.noIns === 1);
  /* 9-13 別の保険者の同じ番号: 照らさない */
  const csv13 = [head(), basic(ym, '2000000001', '22'), line(ym, '2000000001', '11', '2013', 196, 4, 784),
    basic(ym, '2000000001', '22').replace(',000000,', ',000001,'), line(ym, '2000000001', '11', '2013', 196, 4, 784).replace(',000000,', ',000001,')].join('\n');
  const g13 = C.reconcile({ ym: '2026-11', bill: C.parseCsv(csv13), residents: [r1], answers: { x01: a1 } });
  ok('9-13 別の保険者の同じ番号は照らさない', g13.people.length === 0 && g13.cannot === 1);
  /* 9-14 複数の CSV をまとめる（訪問と通所は別のファイル） */
  const mb = C.mergeBills([C.parseCsv([head(), basic(ym, '2000000004', '22'), line(ym, '2000000004', '11', '2013', 371, 5, 1855), line(ym, '2000000004', '11', '4114', 0, 1, -185), line(ym, '2000000004', '11', '6183', 150, 1, 150)].join('\n')),
    C.parseCsv([head(), basic(ym, '2000000004', '22'), line(ym, '2000000004', '15', '2248', 502, 4, 2008), line(ym, '2000000004', '15', '5051', 56, 4, 224), line(ym, '2000000004', '15', '5611', -94, 4, -376), line(ym, '2000000004', '15', '6184', 120, 1, 120)].join('\n')), null, { ok: false }]);
  ok('9-14 まとめた CSV は2つの種類を持つ', mb.ok && mb.svcsIn['2026-11'].visit === 1 && mb.svcsIn['2026-11'].day === 1);
  const g14 = C.reconcile({ ym: '2026-11', bill: mb, residents: [r4], answers: { x04: a4 } });
  ok('9-14b まとめた CSV で訪問と通所の両方が同じ', g14.people.length === 0 && g14.same === 1);
  ok('9-14c 何も読めない時は ok:false', C.mergeBills([null, { ok: false }]).ok === false);
  /* 9-15 崩れた請求で例外を出さない */
  let th = null;
  try { C.reconcile({ ym: '2026-11', bill: { ok: true }, residents: [r1], answers: {} }); C.reconcile({ ym: '2026-11', bill: { ok: true, people: { k: null } }, residents: [r1], answers: {} }); } catch (e) { th = e; }
  ok('9-15 崩れた請求で例外を出さない', th === null);
}

/* ── 10. 2回目の反証レビュー（2026-12-18）の場面 ── */
{
  const R = (id, evs, extra) => Object.assign({ id: id, name: '見本 ' + id, insuredNo: '30000000' + id.slice(-2), events: evs }, extra || {});
  const dEv = (id, d) => ({ id: id, serviceType: 'daycare', dayOfWeek: d });
  const vEv = (id, d) => ({ id: id, serviceType: 'visit', category: '身体２', dayOfWeek: d });
  const d4 = { units: 502, breakdown: [{ label: '通所介護', units: 502 }, { label: '加算あ', units: 45 }, { label: '加算い', units: 60 }, { label: '個別機能訓練加算', units: 56 }, { label: '入浴介助加算', units: 40 },
    { label: '処遇改善加算', units: 30, outsideLimit: true }, { label: '同一建物減算', units: -94, hideInDisplay: true }] };
  const one = (rows, r, a, opt) => C.reconcile(Object.assign({ ym: '2026-11', bill: C.parseCsv([head()].concat(rows).join('\n')), residents: [r], answers: { [r.id]: a } }, opt || {}));
  const r1 = R('y01', [dEv('w', 2)]);   /* 水曜＝11月は4回 */
  const a1 = ans('要介護3', { w: d4 });
  const base = (n, u) => [basic(ym, '3000000001', '23'), line(ym, '3000000001', '15', '2248', u || 502, n, (u || 502) * n)];
  const kas = (n, bath) => [line(ym, '3000000001', '15', '5010', 45, n, 45 * n), line(ym, '3000000001', '15', '5020', 60, n, 60 * n), line(ym, '3000000001', '15', '5051', 56, n, 56 * n)]
    .concat(bath ? [line(ym, '3000000001', '15', '5301', 40, bath, 40 * bath)] : []).concat([line(ym, '3000000001', '15', '5611', -94, n, -94 * n), line(ym, '3000000001', '15', '6184', 200, 1, 200)]);
  ok('10-1 加算が4つある方の入浴介助加算の付け忘れ（回数は同じ）＝加算', (g => g.people[0] && g.people[0].kinds.join() === 'kasan' && /^過誤申立に当たるかは週間計画では決められません/.test(g.people[0].kago))(one(base(4).concat(kas(4, 0)), r1, a1)));
  ok('10-2 1回休んだ月の入浴介助加算の付け忘れ＝回数と加算', (g => g.people[0] && g.people[0].kinds.join() === 'count,kasan' && /^過誤申立に当たるかは週間計画では決められません/.test(g.people[0].kago))(one(base(3).concat(kas(3, 0)), r1, a1)));
  ok('10-3 入浴を3回断った月は違いにしない', one(base(4).concat(kas(4, 1)), r1, a1).same === 1);
  ok('10-4 1日だけ早退して時間区分が下がった＝確かめる文', (g => g.people[0] && /週間計画では決められません/.test(g.people[0].kago))(one([basic(ym, '3000000001', '23'), line(ym, '3000000001', '15', '2248', 502, 3, 1506), line(ym, '3000000001', '15', '2247', 479, 1, 479)].concat(kas(4, 4)), r1, a1)));
  ok('10-5 表に無い 6xxx（体制強化など）は加算として読み、予定に無ければ確かめる文（処遇改善の付け忘れでもある）', (g => g.people[0] && g.people[0].kinds.join() === 'kasan' && !g.people[0].missing)(one(base(4).concat(kas(4, 4)).map(x => x.replace('"6184"', '"6110"')), r1, a1)));
  /* 訪問の同一建物減算の率: 10%を12%で請求 */
  const r2 = R('y02', [vEv('m', 0)]);   /* 月曜＝11月は5回 */
  const a2 = ans('要介護2', { m: { units: 470, breakdown: [{ label: '身体２', units: 470 }, { label: '同一建物減算（-10%）', units: -47, hideInDisplay: true }, { label: '処遇改善加算', units: 50, outsideLimit: true }] } });
  const vb = (g) => [basic(ym, '3000000002', '22'), line(ym, '3000000002', '11', '0211', 470, 5, 2350), line(ym, '3000000002', '11', '4114', 0, 1, g), line(ym, '3000000002', '11', '6275', 200, 1, 200)];
  ok('10-6 訪問の減算 10% は同じ', one(vb(-235), r2, a2).same === 1);
  ok('10-7 訪問の減算を 12% で請求＝減算', (g => g.people[0] && g.people[0].kinds.join() === 'gensan')(one(vb(-282), r2, a2)));
  ok('10-8 訪問の処遇改善 6275 は処遇改善（回数に足さない）', one(vb(-235), r2, a2).same === 1);
  ok('10-8b 訪問の表に無い 6xxx は回数に足さない', (g => g.people[0] && g.people[0].kinds.indexOf('count') < 0)(one(vb(-235).map(x => x.replace('"6275"', '"6101"')), r2, a2)));
  /* 総合事業の日割り: 月の途中で入居 */
  const r3 = R('y03', [{ id: 's', serviceType: 'visit', category: 'A2111', dayOfWeek: 0 }], { admissionDate: '2026-11-16' });
  const a3 = ans('要支援2', { s: { units: 1176, breakdown: [{ label: '【A21】', units: 1176 }] } });
  const sg = (u) => [basic(ym, '3000000003', '13'), line(ym, '3000000003', 'A2', '1111', 0, 1, u, '71R1')];
  ok('10-9 月の途中の入居で日割りした請求は違いにしない', one(sg(585), r3, a3).same === 1);
  ok('10-10 月の途中の入居なのに定額のまま＝日割り', (g => g.people[0] && g.people[0].kinds.join() === 'hiwari')(one(sg(1176), r3, a3)));
  /* 受け口が1つの予定を数えられなかった方は比べられない */
  const r4 = R('y04', [dEv('w', 2), dEv('f', 4)]);
  ok('10-11 受け口が数えられなかった予定がある方は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one(base(9).concat(kas(9, 9)).map(x => x.replace(/3000000001/g, '3000000004')), r4, ans('要介護3', { w: d4, f: { units: 0, breakdown: null } }))));
  /* 同じファイルを2回選んでも回数を倍にしない */
  const t = [head()].concat(base(4)).concat(kas(4, 4)).join('\n');
  const mb = C.mergeBills([C.parseCsv(t), C.parseCsv(t)]);
  ok('10-12 同じファイルを2回選んでも1回だけ数える', mb.dup === 1 && C.reconcile({ ym: '2026-11', bill: mb, residents: [r1], answers: { y01: a1 } }).same === 1);
  /* 請求の本体の月は方のいちばん多い月（月遅れのファイルだけを足しても変わらない） */
  const late = [head(), basic('202610', '3000000009', '22'), line('202610', '3000000009', '15', '2248', 502, 1, 502)].join('\n');
  const mb2 = C.mergeBills([C.parseCsv([head()].concat(base(4)).concat([basic(ym, '3000000005', '22'), line(ym, '3000000005', '15', '2248', 502, 4, 2008)]).join('\n')), C.parseCsv(late)]);
  eq('10-13 請求の本体の月', mb2.main, '2026-11');
  ok('10-14 2名以下の月（月遅れのファイルだけ）は請求に無い方を出さない', (g => g.people.every(p => !p.missing))(C.reconcile({ ym: '2026-10', bill: C.parseCsv(late), residents: [r1], answers: { y01: a1 } })));
}

/* ── 11. 同じ違いが多くの方に出た時は設定を確かめる文 ── */
{
  const rs = [], an = {}, rows = [];
  for (let i = 1; i <= 4; i++) {
    const id = 'z0' + i, ins = '400000000' + i;
    rs.push({ id: id, name: '見本 ' + id, insuredNo: ins, events: [{ id: 'e' + i, serviceType: 'daycare', dayOfWeek: 2 }] });
    an[id] = ans('要介護3', { ['e' + i]: { units: 502, breakdown: [{ label: '通所介護', units: 502 }, { label: '認知症加算', units: 60 }] } });
    rows.push(basic(ym, ins, '23'), line(ym, ins, '15', '2248', 502, 4, 2008));
  }
  const g = C.reconcile({ ym: '2026-11', bill: C.parseCsv([head()].concat(rows).join('\n')), residents: rs, answers: an });
  ok('11-1 全員に同じ加算の違い＝窓で設定の違いを知らせ、一人ずつの1行は替えない', g.systemic.join() === 'kasan' && g.people.length === 4 && g.people.every(p => /^過誤申立に当たるかは週間計画では決められません/.test(p.kago)));
  ok('11-2 答えに hard を残さない', g.people.every(p => !('hard' in p)));
  ok('11-3 1名だけの違いは設定の文にしない', (C.reconcile({ ym: '2026-11', bill: bill, residents: residents, answers: answers }).systemic || []).length === 0);
}


/* ── 12. 3回目の反証レビュー（2026-12-19）の場面 ── */
{
  const lvA = [head(), basic(ym, '5000000001', '22'), line(ym, '5000000001', '11', '0211', 470, 5, 2350)].join('\n');
  const lvB = [head(), basic(ym, '5000000001', '23'), line(ym, '5000000001', '15', '2248', 502, 4, 2008)].join('\n');
  const mb = C.mergeBills([C.parseCsv(lvA), C.parseCsv(lvB)]);
  const r = { id: 'q01', name: '見本 q01', insuredNo: '5000000001', events: [{ id: 'm', serviceType: 'visit', category: '身体２', dayOfWeek: 0 }, { id: 'w', serviceType: 'daycare', dayOfWeek: 2 }] };
  const a = ans('要介護2', { m: { units: 470, breakdown: [{ label: '身体２', units: 470 }] }, w: { units: 502, breakdown: [{ label: '通所介護', units: 502 }] } });
  const g = C.reconcile({ ym: '2026-11', bill: mb, residents: [r], answers: { q01: a } });
  ok('12-1 ファイルごとに請求の介護度が違う方は比べられない（選ぶ順で答えを変えない）', g.people.length === 0 && g.cannot === 1);
  const g2 = C.reconcile({ ym: '2026-11', bill: C.mergeBills([C.parseCsv(lvB), C.parseCsv(lvA)]), residents: [r], answers: { q01: a } });
  ok('12-2 逆の順で選んでも同じ', g2.people.length === 0 && g2.cannot === 1);
  ok('12-3 介護度の違いだけは当たる見込み', /^過誤申立に当たる見込み/.test(C.kagoLine(['level', 'kasan'], '2026-11', false, false)));
}

/* 過誤申立の1行 */
ok('5-1 回数だけは当たらない見込み', /^過誤申立には当たらない見込み：回数/.test(by.B.kago));
ok('5-2 介護度は当たる見込み・12月請求', /^過誤申立に当たる見込み：請求の介護度/.test(by.C.kago) && by.C.kago.indexOf('12月請求') >= 0);
ok('5-3 減算は確かめる文', /^過誤申立に当たるかは週間計画では決められません：減算/.test(by.D.kago));
ok('5-4 日割りは確かめる文', /^過誤申立に当たるかは週間計画では決められません：日割り/.test(by.E.kago));
ok('5-5 請求に無いのは月遅れ（取り下げは要らない）', /月遅れ/.test(by.F.kago));
ok('5-6 違いが無ければ空', C.kagoLine([], '2026-11', false) === '');
ok('5-7 12月の提供は翌年1月請求', C.kagoLine(['kasan'], '2026-12', false).indexOf('1月請求') >= 0);
ok('5-8 どの1行も1行（改行なし）', res.people.every(p => p.kago && p.kago.indexOf('\n') < 0));

/* 控え */
const sm = C.summaryOf(res, '2026-12-18');
eq('6-1 控えの鍵は月・件数・種類だけ', Object.keys(sm).sort(), ['cannot', 'compared', 'diff', 'kinds', 'nomatch', 'on', 'v', 'ym']);
ok('6-2 控えに氏名・番号・被保険者番号が無い', !/見本|1000000|"A"|"B"/.test(JSON.stringify(sm)));
eq('6-3 控えを読み直せる', C.readSummary(JSON.stringify(sm)), sm);
ok('6-4 鍵を足した控えは読まない', C.readSummary(JSON.stringify(Object.assign({ name: 'x' }, sm))) === null);
ok('6-5 壊れた控えは読まない', C.readSummary('{') === null && C.readSummary(null) === null);

/* 崩れた入力 */
let threw = false;
try {
  C.parseCsv(null); C.parseCsv(12345); C.reconcile(null); C.reconcile({ ym: '2026-11' }); C.reconcile({ ym: 'x', bill: bill });
  C.reconcile({ ym: '2026-11', bill: bill, residents: [null, 1, { id: 'Z', events: 'x' }], answers: { Z: { ok: true, events: null } } });
  C.expectOf('2026-11', [{ id: 'q', dayOfWeek: 'x' }], { ok: true, events: { q: { breakdown: [null, 'x'] } } });
  C.compareOne(null, null);
} catch (e) { threw = true; }
ok('7-1 崩れた入力で例外を外へ出さない', !threw);
eq('7-2 月が無いと ok:false', C.reconcile({ bill: bill }).ok, false);

/* 部品の決まり: 画面の部品は DOM に innerHTML を使わない・端末に CSV を残さない */
const ui = fs.readFileSync(path.join(ROOT, 'cs-recon.js'), 'utf8');
ok('8-1 窓の部品は innerHTML を使わない', ui.indexOf('innerHTML') < 0);
ok('8-2 端末に書く鍵は cs_recon_last の1つだけ', (ui.match(/localStorage\.setItem/g) || []).length === 1 && /localStorage\.setItem\(KEY/.test(ui) && /var KEY = 'cs_recon_last'/.test(ui));
ok('8-3 sessionStorage・indexedDB を使わない', !/sessionStorage|indexedDB/.test(ui));
ok('8-4 console に出さない', !/console\./.test(ui));
const html = fs.readFileSync(path.join(ROOT, 'care-schedule.html'), 'utf8');
ok('8-9 印刷では窓を隠す（氏名を紙に出さない）', /@media print[\s\S]*#mk-recon \{ display: none !important; \}/.test(html));
ok('8-10 CSV はまとめて選べる（訪問・通所・総合事業でファイルが分かれる）', /inp\.multiple = true/.test(ui) && /mergeBills/.test(ui));
ok('8-11 照合の失敗で「確かめています…」のまま止めない（run を包む・時間切れ）', /run_\(\)\.catch/.test(ui) && /function within\(/.test(ui));
const sCalc = html.indexOf('<script src="cs-recon-calc.js?v='), sUi = html.indexOf('<script src="cs-recon.js?v=');   /* 頭の先読み（link rel=preload）ではなく script の行で比べる */
ok('8-5 画面は calc → 窓の順に、画面の後ろで読む', sCalc > 0 && sCalc < sUi && sUi > html.lastIndexOf('const CS_ACTIONS'));
ok('8-6 ボタンは初め隠しておく（現場の端末では出さない）', /<button class="hdr-btn" id="btnRecon" hidden/.test(html));
const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
ok('8-7 公開の許しに2つのファイル', gi.indexOf('!/cs-recon-calc.js') >= 0 && gi.indexOf('!/cs-recon.js') >= 0);

console.log('cs_recon_calc_test: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
