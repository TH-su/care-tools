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

/* 回数が違っても1回あたりの加算が違えば加算 */
const csvB2 = [head(), basic(ym, '1000000002', '23'), line(ym, '1000000002', '15', '2248', 502, 3, 1506), line(ym, '1000000002', '15', '5051', 56, 3, 168), line(ym, '1000000002', '15', '5301', 40, 3, 120),
  line(ym, '1000000002', '15', '5611', -94, 3, -282), line(ym, '1000000002', '15', '6184', 120, 1, 120)].join('\n');
eq('4-13b 回数と加算の両方', C.reconcile({ ym: '2026-11', bill: C.parseCsv(csvB2), residents: [residents[1]], answers: answers }).people[0].kinds, ['count', 'kasan']);
/* 加算: 請求に初回加算があり、予定に無い */
const csvK = [head(), basic(ym, '1000000001', '22'), line(ym, '1000000001', '11', '2013', 371, 5, 1855), line(ym, '1000000001', '11', '4001', 200, 1, 200),
  line(ym, '1000000001', '11', '4114', 0, 1, -185), line(ym, '1000000001', '11', '6183', 170, 1, 170)].join('\n');
const resK = C.reconcile({ ym: '2026-11', bill: C.parseCsv(csvK), residents: [residents[0]], answers: answers });
eq('4-14 加算', resK.people[0] && resK.people[0].kinds, ['kasan']);
/* 減算の端数（月の合計に率）は回数までは違いにしない */
const csvR = [head(), basic(ym, '1000000001', '22'), line(ym, '1000000001', '11', '2013', 371, 5, 1855), line(ym, '1000000001', '11', '4114', 0, 1, -186), line(ym, '1000000001', '11', '6183', 151, 1, 151)].join('\n');
ok('4-15 減算の端数は違いにしない', C.reconcile({ ym: '2026-11', bill: C.parseCsv(csvR), residents: [residents[0]], answers: answers }).people.length === 0);
/* 処遇改善が請求に無い＝加算 */
const csvS = [head(), basic(ym, '1000000001', '22'), line(ym, '1000000001', '11', '2013', 371, 5, 1855), line(ym, '1000000001', '11', '4114', 0, 1, -185)].join('\n');
eq('4-16 処遇改善の付け忘れは加算', C.reconcile({ ym: '2026-11', bill: C.parseCsv(csvS), residents: [residents[0]], answers: answers }).people[0].kinds, ['kasan']);
/* 同じ被保険者番号の方が2人いれば後の方は照らさない */
const dup = C.reconcile({ ym: '2026-11', bill: bill, residents: [residents[1], Object.assign({}, residents[0], { insuredNo: '1000000002' })], answers: answers });
ok('4-17 同じ被保険者番号の2人目は照らさない', dup.compared === 1);
ok('4-18 被保険者番号の全角・空白を直して照らす', C.normIns(' １０００ ０００００１ ') === '1000000001' && C.normIns('abc!') === '');

/* 過誤申立の1行 */
ok('5-1 回数だけは当たらない見込み', /^過誤申立には当たらない見込み：回数/.test(by.B.kago));
ok('5-2 介護度は当たる見込み・12月請求', /^過誤申立に当たる見込み：請求の介護度/.test(by.C.kago) && by.C.kago.indexOf('12月請求') >= 0);
ok('5-3 減算は当たる見込み', /^過誤申立に当たる見込み：/.test(by.D.kago));
ok('5-4 日割りは当たる見込み', /^過誤申立に当たる見込み：日割り/.test(by.E.kago));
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
const sCalc = html.indexOf('<script src="cs-recon-calc.js?v='), sUi = html.indexOf('<script src="cs-recon.js?v=');   /* 頭の先読み（link rel=preload）ではなく script の行で比べる */
ok('8-5 画面は calc → 窓の順に、画面の後ろで読む', sCalc > 0 && sCalc < sUi && sUi > html.lastIndexOf('const CS_ACTIONS'));
ok('8-6 ボタンは初め隠しておく（現場の端末では出さない）', /<button class="hdr-btn" id="btnRecon" hidden/.test(html));
const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
ok('8-7 公開の許しに2つのファイル', gi.indexOf('!/cs-recon-calc.js') >= 0 && gi.indexOf('!/cs-recon.js') >= 0);

console.log('cs_recon_calc_test: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
