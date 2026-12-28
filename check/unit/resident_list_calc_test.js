/* 「入居者一覧表」の並べ方と紙の形の純関数（resident-list-calc.js・2026-12-28 本人指示）の試験
   実行: node check/unit/resident_list_calc_test.js
   ★データはすべて架空。 */
'use strict';
const path = require('path');
const L = require(path.join(__dirname, '..', '..', 'resident-list-calc.js'));
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + String(JSON.stringify(info)).slice(0, 400)); } }
const rows = (n, from) => Array.from({ length: n }, (_, i) => ({ id: 'k' + i, room: String((from || 101) + i), name: '架空　花子' }));
const near = (a, b) => Math.abs(a - b) < 0.02;
const texts = (p) => p.rows.map((r) => r.cells.map((c) => c.t));

console.log('1. 並べ方');
const ppl = L.people([{ id: '3', name: '見本 乙', room: '203' }, { id: '1', name: ' 架空  甲 ', room: '１１０号室' }, { id: '2', name: '試験　丙', room: '104' }, { id: '4', name: '居室なし', room: '' }, { id: '5', name: '退居 丁', room: '101', active: false },
  { id: '6', name: '見本 戊', room: '104', kana: 'あ' }, { id: '2', name: '二重', room: '105' }, { id: '7', name: '', room: '106' }, null, 'x', { id: '8', name: '別棟 己', room: 'A1' }]);
t('1階から居室番号の順・数字でない居室は後・居室の無い方は最後・退居と氏名なしと二重は除く', ppl.map((p) => p.id).join() === '2,6,1,3,8,4' || ppl.map((p) => p.id).join() === '6,2,1,3,8,4', ppl);
t('全角の数字と「号室」をそろえる・氏名の空白は全角1つ', ppl.find((p) => p.id === '1').room === '110' && ppl.find((p) => p.id === '1').name === '架空　甲');
t('名簿が配列でない時は空', L.people(null).length === 0 && L.people({}).length === 0);
const rooms = L.roomsOf({ f2: { cells: [{ room: '202' }, { room: '201' }, { room: '' }, {}, null] }, f1: { cells: [{ room: '１０２' }, { room: '102' }, { room: '浴室' }] }, x: null });
t('間取り図から居室だけを部屋順に', rooms.join() === '102,201,202', rooms);
t('間取り図が無くても落ちない', L.roomsOf(null).length === 0);
const r2 = L.rowsOf(ppl, ['104', '105', '203']);
t('空いている居室だけ氏名の無い行を入れる・同じ居室の2名は1人1行', r2.filter((r) => r.room === '104').length === 2 && r2.filter((r) => r.room === '105').length === 1 && r2.find((r) => r.room === '105').name === '' && r2.filter((r) => r.room === '203').length === 1, r2);

console.log('2. 日付');
t('年の入った日付の行は Excel と同じ文字の並び', L.dateLine('9') === '令和 ９ 年　　　月　　　日（　　　）' && L.dateLine('') === '令和　　　年　　　月　　　日（　　　）' && L.dateLine('１０') === '令和 １０ 年　　　月　　　日（　　　）');
t('はじめの年は今年・12月は翌年・読めない日付は空', L.defaultYear('2026-11-30') === '8' && L.defaultYear('2026-12-01') === '9' && L.defaultYear('2027-01-05') === '9' && L.defaultYear('x') === '');

console.log('3. 歯科（全員）');
const a = L.clinicAll({ name: '見本歯科', rows: rows(35) });
t('35名は1枚・Excel の行の高さ（23.25pt）と列の幅の割合', a.length === 1 && near(a[0].rows[3].h, 23.25 * 0.93) && a[0].cols.map((c) => Math.round(c / 5.52 * 1000) / 1000).every((c, i) => Math.abs(c - [1.5, 7.125, 19.5, 66.125][i]) < 0.002), a[0].cols);
t('余白は Excel と同じ（左右 0.4331・上 0・下 0.1575 インチ）・中央に置く', a[0].m.join() === [0, 31.18, 11.34, 31.18].join() && a[0].center === true, a[0].m);
t('外枠は中太・見出しの下は二重・人と人の間は点・最後の行の下は中太', /tm bd lm/.test(a[0].rows[2].cells[1].c) && /^td bh lm rt$/.test(a[0].rows[3].cells[1].c) && /^th bh/.test(a[0].rows[4].cells[1].c) && /^th bm/.test(a[0].rows[37].cells[1].c));
[1, 20, 35, 38, 48].forEach((n) => { const p = L.clinicAll({ name: 'x', rows: rows(n) }); t(n + '名は1枚に収まる', p.length === 1 && p[0].th <= p[0].h - p[0].m[0] - p[0].m[2], [p.length, p[0].th]); });
const big = L.clinicAll({ name: 'x', rows: rows(80) });
t('80名は2枚に分ける・抜けと重なりが無い', big.length === 2 && big.reduce((s, p) => s + p.rows.length - 3, 0) === 80 && new Set([].concat(...big.map((p) => p.rows.slice(3).map((r) => r.cells[1].t)))).size === 80);
t('0名でも見出しの紙が出る', L.clinicAll({ name: '', rows: [] })[0].rows.length === 3);

console.log('4. 歯科（受ける方だけ）');
const few = L.clinicFew({ name: '見 本', year: '9', rows: rows(2, 212) });
t('2名: 4回分・枠は3・1名2行・行の高さは Excel の 22.5pt', few.length === 1 && few[0].times === 4 && few[0].slots === 3 && near(few[0].rows[4].h, 22.5 * 0.93) && few[0].rows[4].cells[1].rs === 2 && few[0].rows[4].cells[2].rs === 2, few[0].times);
t('記入欄の2行の間は点・人と人の間は中太', / bh /.test(few[0].rows[4].cells[3].c) && /^th bm/.test(few[0].rows[5].cells[1].c) && /^tm/.test(few[0].rows[6].cells[1].c));
t('余白は Excel と同じ（上 0.3543 インチ）', near(few[0].m[0], 25.51), few[0].m);
for (let n = 0; n <= 40; n++) { const ps = L.clinicFew({ name: 'x', year: '9', rows: rows(n) }); const ok = ps.every((p) => p.th <= p.h - p.m[0] - p.m[2] + 0.5) && new Set([].concat(...ps.map(texts)).map((r) => r[1]).filter((x) => /^\d+$/.test(x))).size === n; if (!ok || n === 40) t('0〜' + n + '名のどの人数でも、紙からはみ出さず全員が入る', ok, ps.map((p) => [p.th, p.times, p.slots])); if (!ok) break; }

console.log('5. 入居者チェック一覧表');
const c = L.checkList({ title: '見本', rows: rows(37), heads: ['連絡方法 LINE/TEL'] });
t('はじめは7列・37室が1枚・Excel の拡大 110% の行の高さと文字', c.length === 1 && c[0].cols.length === 9 && near(c[0].rows[3].h, 18.75 * 0.93 * 1.1) && c[0].rows[3].cells[0].fs === 12.1, [c[0].cols.length, c[0].rows[3]]);
t('1行おきに灰色（2行目から）', !/gy/.test(c[0].rows[3].cells[0].c) && c[0].rows[4].cells.every((x) => /gy/.test(x.c)) && !/gy/.test(c[0].rows[5].cells[0].c));
[1, 2, 3, 4, 5, 6, 7, 8].forEach((n) => { const p = L.checkList({ rows: rows(3), cols: n })[0]; t(n + '列: 列の数が合い、表の幅は変わらない', p.cols.length === n + 2 && Math.abs(p.cols.reduce((s, x) => s + x, 0) - c[0].cols.reduce((s, x) => s + x, 0)) < 0.1 && p.rows[3].cells.length === n + 2); });
t('列の数は1〜8に収める・読めない値は7', L.normCols(0) === 7 && L.normCols(99) === 8 && L.normCols('3') === 3 && L.normCols('x') === 7);
t('長い見出し・長い氏名は欄に入る大きさまで下げる', L.fitWrap('とても長い見出しを入れた時の折り返し', 50, 27, 9.9) < 9.9 && L.fit('とてもとても長いお名前の方', 90, 12.1) < 12.1 && L.fit('架空　花子', 90, 12.1) === 12.1);

console.log('6. 設定');
const g = L.normCfg({ ok: true, rev: 3, a: '甲', b: '乙', ids: ['x', 'x', '', 'y', 5] });
t('答えの形をそろえる・壊れた答えは空', g.rev === 3 && g.ids.join() === 'x,y,5' && L.normCfg(null).rev === 0 && L.normCfg({ ids: 'x' }).ids.length === 0);
t('同じ中身は並びが違っても同じと見る', L.sameCfg({ a: '甲 ', b: '', ids: ['1', '2'] }, { a: '甲', b: '', ids: ['2', '1'] }) && !L.sameCfg({ a: '甲', b: '', ids: ['1'] }, { a: '甲', b: '', ids: [] }));

const B0 = { rev: 1, a: '甲', b: '乙', ids: ['1', '2'] };
const M = L.mergeCfg(B0, { rev: 1, a: '甲改', b: '乙', ids: ['1', '4'] }, { rev: 2, a: '甲', b: '乙改', ids: ['1', '2', '3'] });
t('食い違い: 自分が変えた所だけを残し、ほかの端末の足した方・直した名前を消さない', M.rev === 2 && M.a === '甲改' && M.b === '乙改' && M.ids.join() === '1,3,4', M);
t('36名以上でも表の高さは35名の時を超えない（上の余白を狭くしない）', [36, 37, 45, 48].every((n) => L.clinicAll({ name: 'x', rows: rows(n) })[0].th <= a[0].th + 0.5));

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
