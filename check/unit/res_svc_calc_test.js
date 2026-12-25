/* 入居者マスタの自費サービスの月の額と入力の読み取り（res-svc-calc.js・2026-12-25 代表者の指示）の試験
   実行: node check/unit/res_svc_calc_test.js  ★架空の額と月だけ。 */
'use strict';
const C = require('../../res-svc-calc.js');
let pass = 0, fail = 0;
const t = (n, ok, info) => { if (ok) { pass++; process.stdout.write('  ✓ ' + n + '\n'); } else { fail++; process.stdout.write('  ✗ ' + n + ' → ' + JSON.stringify(info) + '\n'); } };
const eq = (n, a, b) => t(n, JSON.stringify(a) === JSON.stringify(b), a);
const R = { from: '2000-01', ex: 12000, me: 8000, ti: 5000, unit: 500, tax: 10 };
const S = (o) => Object.assign({ ex: false, me: false, ti: false, mi: 0, to: null, ty: 0, from: '2000-01', rev: 1 }, o);

eq('全部使う: 13,200＋8,800＋5,500＋60分2,200＋トロミ3,000（税込のまま）', C.monthTotal(S({ ex: true, me: true, ti: true, mi: 60, to: true, ty: 3000 }), R), { ex: 13200, me: 8800, ti: 5500, mi: 2200, to: 3000, total: 32700 });
eq('自費支援は15分ごとに切り上げ（0・1・15・16分）', [0, 1, 15, 16].map((m) => C.monthTotal(S({ mi: m }), R).mi), [0, 550, 550, 1100]);
eq('トロミを使っていない・未確認の時は月額を足さない', [C.monthTotal(S({ to: false, ty: 500 }), R).to, C.monthTotal(S({ ty: 500 }), R).to], [0, 0]);
eq('消費税の端数は1つずつ四捨五入', C.monthTotal(S({ ex: true, me: true }), { ex: 105, me: 105, ti: 0, unit: 0, tax: 10 }).total, 232);
eq('単価が無い・崩れている時は null（0円と出さない）', [C.monthTotal(S({ ex: true }), null), C.monthTotal(S({ ex: true }), { ex: 1, me: 1, ti: 1, unit: '600', tax: 10 }), C.sum([[S({ ex: true })]], [], '2027-01')], [null, null, { n: 1, total: null }]);
const H = [S({ ex: true, from: '2027-02', rev: 3 }), S({ me: true, rev: 2 })];   // 前から食事・2027-02 から排泄（順番はばらばらでも読む）
eq('その月に効くのは、いつからがその月以前でいちばん新しい行', ['2027-01', '2027-02', '2030-01'].map((m) => { const r = C.at(H, m); return [r.ex, r.me]; }), [[false, true], [true, false], [true, false]]);
eq('まだ始まっていない・行が無い時は null', [C.at([S({ from: '2027-02' })], '2027-01'), C.at([], '2027-01'), C.at(undefined, '2027-01'), C.last([])], [null, null, null, null]);
eq('いちばん新しい行と版（rev の合計）', [C.last(H).from, C.ver(H), C.ver([]), C.ver(undefined)], ['2027-02', 5, 0, 0]);
eq('合計は、その月の内容とその月の単価で出す（使っていない方は数えない）', ['2027-01', '2027-02', '2027-04'].map((m) => C.sum([H, [S({ to: false })], []], [R, Object.assign({}, R, { from: '2027-04', ex: 30000 })], m)), [{ n: 1, total: 8800 }, { n: 1, total: 13200 }, { n: 1, total: 33000 }]);
eq('その月の単価がまだ無い時は額を出さない', C.sum([H], [Object.assign({}, R, { from: '2027-04' })], '2027-01'), { n: 1, total: null });
eq('トロミだけ（月額0）の方も使う方に数える', C.sum([[S({ to: true })], [S({})]], [R], '2027-01'), { n: 1, total: 0 });
eq('月の足し引き（年をまたぐ）と書き方', [C.ymAdd('2026-12', 1), C.ymAdd('2027-01', -1), C.ymAdd('2027-01', -12), C.ymTxt('2000-01'), C.ymTxt('2027-02')], ['2027-01', '2026-12', '2026-01', '前から', '2027年2月分から']);
eq('数の読み取り: 空・全角・コンマ・単位', ['', ' ', '１,５００', '3000円', '60 分', '4回', '0'].map((s) => C.num(s, 1000000)), [0, 0, 1500, 3000, 60, 4, 0]);
eq('読めない・範囲の外は null', ['-1', '1.5', 'abc', '1e3', '1000001', '99999999999'].map((s) => C.num(s, 1000000)), [null, null, null, null, null, null]);
t('確かめ: 直す所の文', C.check({ mi: 0, ty: 0 }) === '' && /自費支援/.test(C.check({ mi: null, ty: 0 })) && /トロミ/.test(C.check({ mi: 0, ty: null })));
eq('同じかどうか: いつからの月は見ない・false と null（トロミ）は違う', [C.same(S({}), S({ from: '2027-01', rev: 9 })), C.same(S({ to: false }), S({ to: null })), C.same(S({ ex: true }), S({}))], [true, false, false]);
eq('額の書き方', [C.yen(0), C.yen(1234567), C.yen(null)], ['0円', '1,234,567円', '—']);
process.stdout.write('\n合格 ' + pass + ' / 不合格 ' + fail + '\n');
process.exit(fail ? 1 : 0);
