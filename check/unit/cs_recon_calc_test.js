/* 週間計画の「請求の照合」の純関数（cs-recon-calc.js）の試験（2026-12-18 新設・本人指示／2026-12-19 介護度だけに絞る・代表者の決定）
   実行: node check/unit/cs_recon_calc_test.js
   何を守るか:
     1. 請求の CSV（架空・被保険者番号も事業所番号も架空）を読み、提供月・介護度を拾う（文字の区切り・BOM・複数ファイル・重なり）
     2. 請求の介護度と受け口の答えたその月の介護度が1つで違う時だけ「介護度の違い」（氏名・2つの介護度・過誤申立の1行）
     3. 月の途中で介護度が変わった・受け口が答えなかった・被保険者番号の重なり・ファイルごとの介護度の違い・事業対象者は比べられない（数だけ）
     4. 請求にあって週間計画で見つからない方・被保険者番号の無い方は数だけ（氏名を出さない）
     5. 端末に残す控えは月・件数・種類だけ（被保険者番号・氏名・番号を入れない・前の版の控えは読まない）
     6. 崩れた入力で例外を外へ出さない
     7. 窓の部品の守り（印刷で隠す・端末に残すのは cs_recon_last だけ・console に出さない・消した決まりの名前を読まない）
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
function basic(ym, ins, lv, rt) { const r = new Array(58).fill(''); r[0] = '2'; r[2] = rt || '7131'; r[3] = '01'; r[4] = ym; r[6] = INS; r[7] = ins; r[16] = lv; return r.join(','); }
function line(ym, ins, svc, code, per, count, total, rt) {
  const r = new Array(20).fill(''); r[0] = '3'; r[2] = rt || '7131'; r[3] = '02'; r[4] = ym; r[6] = INS; r[7] = ins;
  r[8] = svc; r[9] = '"' + code + '"'; r[10] = String(per); r[11] = String(count); r[15] = String(total); return r.join(',');
}
function sum(ym, ins, n) { const r = new Array(40).fill(''); r[0] = '4'; r[2] = '7131'; r[3] = '10'; r[4] = ym; r[6] = INS; r[7] = ins; r[10] = String(n); return r.join(','); }
/* 架空の受け口の答え（levels の形は cs-units の答えと同じ） */
function ans(level, extra) { return Object.assign({ ok: true, level: level, levels: [{ level: level, days: 30 }], monthUnits: 1000, events: {} }, extra || {}); }

eq('1-1 月の終わり', C.monthEnd('2026-11'), '2026-11-30');
eq('1-2 崩れた月の終わりは空', C.monthEnd('2026-13'), '');

/* 方A: 請求 要介護2・認定 要介護2＝同じ */
/* 方B: 請求 要介護3・認定 要介護3＝同じ（通所・明細の回数は見ない） */
/* 方C: 請求 要介護4・認定 要介護3＝介護度の違い */
/* 方D: 請求 要介護1・認定 要介護1・回数や減算が予定と違っていても見ない＝同じ */
/* 方E: 総合事業（71R1）請求 要支援2・認定 要支援1＝介護度の違い */
/* 方F: 週間計画にいるが請求に居ない＝数えない */
/* 方G: 月の途中で介護度が変わった＝比べられない */
/* 方H: 被保険者番号なし＝数だけ */
/* 請求だけにいる方（週間計画で見つからない）: 9999999999 */
const ym = '202611';
const csv = [head(),
  basic(ym, '1000000001', '22'), line(ym, '1000000001', '11', '2013', 371, 5, 1855), line(ym, '1000000001', '11', '4114', 0, 1, -185), line(ym, '1000000001', '11', '6183', 151, 1, 151), sum(ym, '1000000001', 1855),
  basic(ym, '1000000002', '23'), line(ym, '1000000002', '15', '2248', 502, 3, 1506), line(ym, '1000000002', '15', '5611', -94, 3, -282),
  basic(ym, '1000000003', '24'), line(ym, '1000000003', '15', '2249', 560, 4, 2240),
  basic(ym, '1000000004', '21'), line(ym, '1000000004', '11', '2013', 371, 1, 371),
  basic(ym, '1000000005', '13', '71R1'), line(ym, '1000000005', 'A2', '1111', 0, 1, 980, '71R1'),
  basic(ym, '1000000007', '22'), line(ym, '1000000007', '11', '2013', 371, 2, 742),
  basic(ym, '9999999999', '22'), line(ym, '9999999999', '11', '2013', 371, 1, 371),
  basic('202610', '1000000001', '23'), line('202610', '1000000001', '11', '2013', 371, 4, 1484)
].join('\r\n') + '\r\n';

const bill = C.parseCsv(csv);
ok('2-1 請求の CSV として読める', bill.ok === true);
eq('2-2 提供月の一覧', bill.months, ['2026-10', '2026-11']);
const pA = bill.people['2026-11|' + INS + '|1000000001'];
ok('2-3 方Aの介護度', pA && pA.level === '要介護2');
ok('2-4 総合事業（71R1）の介護度も読む', bill.people['2026-11|' + INS + '|1000000005'].level === '要支援2');
ok('2-5 10月の同じ方は別の人として読む', bill.people['2026-10|' + INS + '|1000000001'].level === '要介護3');
ok('2-6 事業対象者の符号は名前に直す・知らない符号は符号のまま', C.parseCsv([head(), basic(ym, '1', '06'), basic(ym, '2', '99')].join('\n')).people['2026-11|' + INS + '|1'].level === '事業対象者' &&
  C.parseCsv([head(), basic(ym, '1', '06'), basic(ym, '2', '99')].join('\n')).people['2026-11|' + INS + '|2'].level === '（符号99）');
const only11 = C.parseCsv(csv, '2026-11');
ok('2-7 提供月を絞ると10月の人は入らない', Object.keys(only11.people).every(k => k.indexOf('2026-11') === 0));
eq('2-8 請求の CSV でない文', C.parseCsv('a,b,c\n1,2,3\n').error, 'notbilling');
ok('2-9 カンマと "" を含む欄', JSON.stringify(C.splitCsv('"a,b","c""d",e\n')) === JSON.stringify([['a,b', 'c"d', 'e']]));
ok('2-10 頭の BOM を外す', C.splitCsv('\uFEFFx,y')[0][0] === 'x');
ok('2-11 改行が LF だけでも CRLF と同じに読む', JSON.stringify(C.parseCsv(csv.replace(/\r\n/g, '\n')).people) === JSON.stringify(bill.people));
ok('2-12 答えの人に単位・回数を持たない', Object.keys(pA).sort().join() === 'insuredNo,insurer,level,levels,ym');

const residents = [
  { id: 'A', name: '見本 一郎', insuredNo: '1000000001' },
  { id: 'B', name: '見本 二郎', insuredNo: '1000000002' },
  { id: 'C', name: '見本 三郎', insuredNo: '1000000003' },
  { id: 'D', name: '見本 四郎', insuredNo: '1000000004' },
  { id: 'E', name: '見本 五郎', insuredNo: '1000000005' },
  { id: 'F', name: '見本 六郎', insuredNo: '1000000006' },
  { id: 'G', name: '見本 七郎', insuredNo: '1000000007' },
  { id: 'H', name: '見本 八郎', insuredNo: '' }
];
const answers = {
  A: ans('要介護2'), B: ans('要介護3'), C: ans('要介護3'), D: ans('要介護1'), E: ans('要支援1'), F: ans('要介護2'),
  G: ans('要介護3', { levels: [{ level: '要介護2', days: 14 }, { level: '要介護3', days: 16 }] }),
  H: ans('要介護1')
};

const res = C.reconcile({ ym: '2026-11', bill: bill, residents: residents, answers: answers });
ok('4-1 照合できる', res.ok === true);
const by = {}; res.people.forEach(p => { by[p.id] = p; });
ok('4-2 方A・B・Dは同じ（違いの一覧に出ない・回数や減算は見ない）', !by.A && !by.B && !by.D);
ok('4-3 方Cは介護度の違い（請求 要介護4・認定 要介護3）', by.C && by.C.billLevel === '要介護4' && by.C.certLevel === '要介護3');
ok('4-4 方Eは総合事業でも介護度の違い（要支援2・要支援1）', by.E && by.E.billLevel === '要支援2' && by.E.certLevel === '要支援1');
ok('4-5 方Fは請求に居ないので一覧に出ない', !by.F);
ok('4-6 方Gは月の途中で介護度が変わったので比べられない', !by.G);
eq('4-7 比べた・同じ・比べられない・見つからない・番号なし', [res.compared, res.same, res.cannot, res.nomatch, res.noIns], [5, 3, 1, 1, 1]);
ok('4-8 違いのある方だけ氏名がある', res.people.length === 2 && res.people.every(p => /^見本/.test(p.name)));
eq('4-9 1人分の答えの鍵', Object.keys(by.C).sort(), ['billLevel', 'certLevel', 'id', 'kago', 'mixed', 'name']);
ok('4-10 答えに被保険者番号を入れない', JSON.stringify(res).indexOf('1000000') < 0 && JSON.stringify(res).indexOf('9999999999') < 0);
eq('4-11 種類ごとの人数は介護度だけ', res.counts, { level: 2 });
eq('4-12 種類は介護度だけ', C.KINDS, ['level']);
/* 同じ被保険者番号の方が2人いれば、取り違えないよう2人とも照らさず比べられない方に数える */
const dup = C.reconcile({ ym: '2026-11', bill: bill, residents: [residents[1], Object.assign({}, residents[0], { insuredNo: '1000000002' })], answers: answers });
ok('4-13 同じ被保険者番号の方は2人とも比べられない方', dup.compared === 0 && dup.cannot === 2 && dup.people.length === 0 && dup.nomatch === 6);
ok('4-14 被保険者番号の全角・空白を直して照らす', C.normIns(' １０００ ０００００１ ') === '1000000001' && C.normIns('abc!') === '');
ok('4-15 全角の被保険者番号でも照らせる', C.reconcile({ ym: '2026-11', bill: bill, residents: [Object.assign({}, residents[2], { insuredNo: '１００００００００３' })], answers: answers }).people.length === 1);

/* ── 9. 比べられない場面 ── */
{
  const one = (rows, r, a, opt) => C.reconcile(Object.assign({ ym: '2026-11', bill: C.parseCsv([head()].concat(rows).join('\n')), residents: [r], answers: { [r.id]: a } }, opt || {}));
  const r = { id: 'x01', name: '見本 x01', insuredNo: '2000000001' };
  const b = (lv, rt) => [basic(ym, '2000000001', lv, rt), line(ym, '2000000001', '11', '2013', 371, 5, 1855)];
  ok('9-1 介護度が同じ＝同じ', (g => g.same === 1 && g.people.length === 0 && g.compared === 1)(one(b('22'), r, ans('要介護2'))));
  ok('9-2 介護度が違う＝違い・1行は言い切らず先に認定を確かめる文・請求月を書かない', (g => g.people.length === 1 && /^過誤申立に当たるかは、先に入居者マスタの認定/.test(g.people[0].kago) && !/\d+月請求/.test(g.people[0].kago) && g.people[0].mixed === false)(one(b('23'), r, ans('要介護2'))));
  ok('9-3 事業対象者は比べられない', (g => g.people.length === 0 && g.cannot === 1 && g.compared === 0)(one(b('06', '71R1'), r, ans('要支援1'))));
  ok('9-4 知らない介護度の符号は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one(b('99'), r, ans('要介護2'))));
  ok('9-5 基本の行が無い（介護度が空）は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one([line(ym, '2000000001', '11', '2013', 371, 5, 1855)], r, ans('要介護2'))));
  ok('9-6 受け口が答えなかった方は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one(b('23'), r, undefined)));
  ok('9-7 受け口が断った方（ok:false）は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one(b('23'), r, { ok: false })));
  ok('9-8 受け口の介護度が空の方は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one(b('23'), r, { ok: true, levels: [] })));
  ok('9-9 levels が無ければ level を使う', (g => g.people.length === 1 && g.people[0].certLevel === '要介護2')(one(b('23'), r, { ok: true, level: '要介護2' })));
  ok('9-10 月の途中で介護度が変わった方は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one(b('23'), r, ans('要介護3', { levels: [{ level: '要介護2', days: 15 }, { level: '要介護3', days: 15 }] }))));
  ok('9-10c 認定の期間の外の日がある月（受け口が今の介護度で埋めた）は比べられない', ['outside', 'nocert', 'none'].every(k => (g => g.people.length === 0 && g.cannot === 1)(one(b('23'), r, ans('要介護2', { notices: [{ kind: k, days: 5 }] })))));
  ok('9-10d 認定の側が申請中などの文字の時は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one(b('23'), r, ans('申請中'))));
  ok('9-10e 介護度の変わり目の知らせ（change）だけでは止めない（levels の数で決める）', (g => g.people.length === 1)(one(b('23'), r, ans('要介護2', { notices: [{ kind: 'change', levels: [] }] }))));
  ok('9-10b 月の一部だけ介護度のある方（空の介護度が混ざる）は比べられない', (g => g.people.length === 0 && g.cannot === 1)(one(b('23'), r, ans('要介護2', { levels: [{ level: '', days: 10 }, { level: '要介護2', days: 20 }] }))));
  ok('9-11 被保険者番号の無い方は数だけ', (g => g.people.length === 0 && g.noIns === 1 && g.nomatch === 1)(one(b('23'), Object.assign({}, r, { insuredNo: '' }), ans('要介護2'))));
  /* 別の保険者の同じ番号: 照らさない */
  const csv13 = [head(), basic(ym, '2000000001', '22'), basic(ym, '2000000001', '23').replace(',000000,', ',000001,')].join('\n');
  ok('9-12 別の保険者の同じ番号は照らさない', (g => g.people.length === 0 && g.cannot === 1 && g.nomatch === 0)(C.reconcile({ ym: '2026-11', bill: C.parseCsv(csv13), residents: [r], answers: { x01: ans('要介護3') } })));
  ok('9-13 請求の別の月の方とは照らさない', (g => g.compared === 0 && g.nomatch === 0)(C.reconcile({ ym: '2026-11', bill: C.parseCsv([head()].concat([basic('202610', '2000000001', '23')]).join('\n')), residents: [r], answers: { x01: ans('要介護2') } })));
  let th = null;
  try { C.reconcile({ ym: '2026-11', bill: { ok: true }, residents: [r], answers: {} }); C.reconcile({ ym: '2026-11', bill: { ok: true, people: { k: null } }, residents: [r], answers: {} }); } catch (e) { th = e; }
  ok('9-14 崩れた請求で例外を出さない', th === null);
}

/* ── 10. 複数の CSV をまとめる ── */
{
  const r = { id: 'q01', name: '見本 q01', insuredNo: '5000000001' };
  const vis = (lv) => [head(), basic(ym, '5000000001', lv), line(ym, '5000000001', '11', '0211', 470, 5, 2350)].join('\n');
  const day = (lv) => [head(), basic(ym, '5000000001', lv), line(ym, '5000000001', '15', '2248', 502, 4, 2008)].join('\n');
  const mb = C.mergeBills([C.parseCsv(vis('22')), C.parseCsv(day('22')), null, { ok: false }]);
  ok('10-1 訪問と通所のファイルをまとめると1人', mb.ok && Object.keys(mb.people).length === 1);
  ok('10-2 まとめた請求で介護度を照らせる', (g => g.same === 1 && g.compared === 1)(C.reconcile({ ym: '2026-11', bill: mb, residents: [r], answers: { q01: ans('要介護2') } })));
  const twice = C.mergeBills([C.parseCsv(vis('22')), C.parseCsv(vis('22'))]);
  ok('10-3 同じファイルを2回選んでも1人・介護度の食い違いにしない', Object.keys(twice.people).length === 1 && !twice.people['2026-11|' + INS + '|5000000001'].levelClash);
  const g1 = C.reconcile({ ym: '2026-11', bill: C.mergeBills([C.parseCsv(vis('22')), C.parseCsv(day('23'))]), residents: [r], answers: { q01: ans('要介護2') } });
  ok('10-4 ファイルごとに請求の介護度が違う方は、認定が1つなら氏名と両方の介護度を出す', g1.people.length === 1 && g1.people[0].mixed === true && g1.people[0].billLevel === '要介護2・要介護3' && g1.cannot === 0);
  ok('10-4b 認定が決まらない時（月の途中で変わった）は比べられない', (g => g.people.length === 0 && g.cannot === 1)(C.reconcile({ ym: '2026-11', bill: C.mergeBills([C.parseCsv(vis('22')), C.parseCsv(day('23'))]), residents: [r], answers: { q01: ans('要介護2', { levels: [{ level: '要介護2', days: 10 }, { level: '要介護3', days: 20 }] }) } })));
  const two = [head(), basic(ym, '5000000001', '23'), basic(ym, '5000000001', '22')].join('\r\n'), owt = [head(), basic(ym, '5000000001', '22'), basic(ym, '5000000001', '23')].join('\r\n');
  ok('10-4c 同じファイルに基本の行が2つあり介護度が違っても、行の順で答えを変えない', JSON.stringify(C.reconcile({ ym: '2026-11', bill: C.parseCsv(two), residents: [r], answers: { q01: ans('要介護2') } })) === JSON.stringify(C.reconcile({ ym: '2026-11', bill: C.parseCsv(owt), residents: [r], answers: { q01: ans('要介護2') } })) && C.reconcile({ ym: '2026-11', bill: C.parseCsv(two), residents: [r], answers: { q01: ans('要介護2') } }).people.length === 1);
  ok('10-4d 被保険者番号の頭の0の有無で別人にしない', (g => g.same === 1 && g.nomatch === 0)(C.reconcile({ ym: '2026-11', bill: C.parseCsv([head(), basic(ym, '0000012345', '22')].join('\r\n')), residents: [{ id: 'q01', name: '見本 q01', insuredNo: '12345' }], answers: { q01: ans('要介護2') } })) && C.normIns('0000012345') === C.normIns('12345'));
  ok('10-4e 入居者マスタに居ない方（nomaster）は比べられない', (g => g.people.length === 0 && g.cannot === 1)(C.reconcile({ ym: '2026-11', bill: C.parseCsv(vis('23')), residents: [r], answers: { q01: ans('要介護2', { notices: [{ kind: 'nomaster' }] }) } })));
  const g2 = C.reconcile({ ym: '2026-11', bill: C.mergeBills([C.parseCsv(day('23')), C.parseCsv(vis('22'))]), residents: [r], answers: { q01: ans('要介護2') } });
  ok('10-5 逆の順で選んでも同じ', JSON.stringify(g1) === JSON.stringify(g2));
  ok('10-6 基本の行の無いファイルと合わせても介護度を引き継ぐ', C.mergeBills([C.parseCsv([head(), line(ym, '5000000001', '15', '2248', 502, 4, 2008)].join('\n')), C.parseCsv(vis('22'))]).people['2026-11|' + INS + '|5000000001'].level === '要介護2');
  ok('10-7 何も読めない時は ok:false', C.mergeBills([null, { ok: false }]).ok === false);
  /* 請求の本体の月は方のいちばん多い月（月遅れのファイルだけを足しても変わらない） */
  const late = [head(), basic('202610', '3000000009', '22')].join('\n');
  const mb2 = C.mergeBills([C.parseCsv([head(), basic(ym, '3000000001', '22'), basic(ym, '3000000005', '22')].join('\n')), C.parseCsv(late)]);
  eq('10-8 請求の本体の月', mb2.main, '2026-11');
  eq('10-9 まとめた提供月の一覧', mb2.months, ['2026-10', '2026-11']);
}

/* 過誤申立の1行 */
ok('5-1 介護度の違いの1行は言い切らない', /^過誤申立に当たるかは、先に入居者マスタの認定/.test(by.C.kago));
ok('5-2 1行に請求月を書かない（月遅れで変わるため）', !/\d+月請求/.test(C.kagoLine('2026-12')));
ok('5-3 どの1行も1行（改行なし）', res.people.every(p => p.kago && p.kago.indexOf('\n') < 0));

/* 控え */
const sm = C.summaryOf(res, '2026-12-19');
eq('6-1 控えの鍵は月・件数・種類だけ', Object.keys(sm).sort(), ['cannot', 'compared', 'diff', 'kinds', 'nomatch', 'on', 'v', 'ym']);
eq('6-2 控えの版は2・種類は介護度だけ', [sm.v, sm.kinds], [2, { level: 2 }]);
ok('6-3 控えに氏名・番号・被保険者番号・介護度が無い', !/見本|1000000|"A"|"C"|要介護|要支援/.test(JSON.stringify(sm)));
eq('6-4 控えを読み直せる', C.readSummary(JSON.stringify(sm)), sm);
ok('6-5 鍵を足した控えは読まない', C.readSummary(JSON.stringify(Object.assign({ name: 'x' }, sm))) === null);
ok('6-6 壊れた控えは読まない', C.readSummary('{') === null && C.readSummary(null) === null);
ok('6-7 前の版（v:1・5つの種類）の控えは読まない', C.readSummary(JSON.stringify({ v: 1, ym: '2026-11', on: '2026-12-18', compared: 3, diff: 1, kinds: { level: 1, count: 0, kasan: 0, gensan: 0, hiwari: 0 }, nomatch: 0, cannot: 0 })) === null);
ok('6-8 版が2でも種類が多い控えは読まない', C.readSummary(JSON.stringify(Object.assign({}, sm, { kinds: { level: 1, count: 0 } }))) === null);

/* 崩れた入力 */
let threw = false;
try {
  C.parseCsv(null); C.parseCsv(12345); C.reconcile(null); C.reconcile({ ym: '2026-11' }); C.reconcile({ ym: 'x', bill: bill });
  C.reconcile({ ym: '2026-11', bill: bill, residents: [null, 1, { id: 'Z', insuredNo: {} }], answers: { Z: { ok: true, levels: [null, 'x'] } } });
  C.mergeBills(null); C.mergeBills([{ ok: true, people: { a: null, b: { ym: 'x' } } }]); C.summaryOf(null); C.kagoLine(null);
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
/* 介護度だけに絞った時（2026-12-19）に消した決まりの名前を窓が読まない（窓の描き方を走らせる試験が無いので、名前で確かめる） */
{
  const cNames = Array.from(new Set((ui.match(/\bc\.([A-Za-z_]+)/g) || []).map(x => x.slice(2))));
  ok('8-12 窓が読む calc の名前はすべて calc にある（' + cNames.join(',') + '）', cNames.length > 0 && cNames.every(n => n in C));
  const resKeys = Object.keys(res).concat(['people']);
  const rNames = Array.from(new Set((ui.match(/\bres\.([A-Za-z_]+)/g) || []).map(x => x.slice(4))));
  ok('8-13 窓が読む照合の答えの名前はすべて答えにある（' + rNames.join(',') + '）', rNames.length > 0 && rNames.every(n => resKeys.indexOf(n) >= 0));
  const pNames = Array.from(new Set((ui.match(/\bp\.([A-Za-z_]+)/g) || []).map(x => x.slice(2))));
  ok('8-14 窓が読む1人分の名前はすべて答えにある（' + pNames.join(',') + '）', pNames.length > 0 && pNames.every(n => n in by.C));
  ok('8-15 回数・加算・減算・日割りの文を窓に残さない', !/回数：|加算の|減算の|日割り|systemic|unknownCodes|KIND_LABEL|SVC_LABEL/.test(ui));
}
ok('8-16 CSV は Shift_JIS を先に試し、読めなければ UTF-8 で読む', /TextDecoder\('shift_jis', \{ fatal: true \}\)/.test(ui) && /TextDecoder\('utf-8'\)/.test(ui));
ok('8-17 窓は自分で外へ送らない（送るのは画面の受け口の呼び出し csUInvoke_ と入居者マスタの読み取りだけ）', !/fetch\(|XMLHttpRequest|sendBeacon|WebSocket/.test(ui) && /csUInvoke_\(body\)/.test(ui));
ok('8-18 送る報酬マスタ・事業所情報は、提供月で選んだ1組（週間計画の csURatePair_・2026-12-31）', /csURatePair_\(DB, ym\)/.test(ui) && !/DB\.(rateMaster|office)/.test(ui));
const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
ok('8-7 公開の許しに2つのファイル', gi.indexOf('!/cs-recon-calc.js') >= 0 && gi.indexOf('!/cs-recon.js') >= 0);

console.log('cs_recon_calc_test: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
