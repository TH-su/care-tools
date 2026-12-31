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

console.log('型と、列に自動で入れる項目（2026-12-31）');
t('入れてよい項目は決まった11個だけ・病名と薬とアレルギーは無い', L.FIELDS.map((f) => f.k).join() === 'floor,careLevel,gender,kana,mealForm,mealStaple,mealSide,thickener,pharmacy,hospital,careOffice' && !L.fieldOf('currentDiseases') && !L.fieldOf('medsRegular') && !L.fieldOf('allergy'));
const P2 = L.people([{ id: 'a', name: '架空 花子', room: '1012', careLevel: '要介護3', gender: '女', kana: 'かくう はなこ' }, { id: 'b', name: '見本 太郎', room: '205', careLevel: '要支援1' }]);
const AR = L.autoRows(L.rowsOf(P2, ['101', '205']), ['floor', '', 'careLevel', 'pharmacy', 'currentDiseases'], P2, { b: { pharmacy: ' 見本\n薬局 ', currentDiseases: '架空の病名' } });
t('階は居室の番号から・手書きの列は空・空いている居室は階だけ・一覧に無い項目は値があっても出さない', JSON.stringify(AR.map((r) => r.v)) === JSON.stringify([['1階', '', '', '', ''], ['2階', '', '要支援1', '見本 薬局', ''], ['10階', '', '要介護3', '', '']]), AR.map((r) => r.v));
const blankP = L.checkList({ title: '題', cols: 4, heads: ['a'], rows: rows(38) }), autoP = L.checkList({ title: '題', cols: 4, heads: ['a'], rows: rows(38).map((r) => Object.assign({ v: ['1階', '', '', 'とても長い'.repeat(12)] }, r)) });
const shape = (ps) => JSON.stringify(ps.map((p) => [p.cols, p.m, p.tw, p.th, p.rows.map((r) => [r.h, r.cells.map((c) => c.c.replace(' wr', ''))])]));
t('自動で入れても、列の幅・行の高さ・罫線・縞は手書きの紙と同じ', shape(blankP) === shape(autoP));
t('手書きだけの型の紙は、これまでと一字一句同じ', JSON.stringify(blankP) === JSON.stringify(L.checkList({ title: '題', cols: 4, heads: ['a'], rows: rows(38).map((r) => Object.assign({ v: ['', '', '', ''] }, r)) })));
t('貼った文字のタブは空白に替える・居室の番号（全角も）を見つけ、日付や年は見つけない', L.typeOf({ title: 'あ\tい', cols: 1, heads: ['う\nえ'] }).cols[0].h === 'う え' && L.hasRoom(['１０１号室'], ['101']) && !L.hasRoom(['10/1', '令和7年度', '1010'], ['101', '7', '10']));
t('名簿の日付は、渡した時だけ紙に付く・表の中身は同じ', L.dayText('2026-12-31') === '令和8年12月31日の名簿から作成' && L.dayText('') === '' && L.checkList({ cols: 2, rows: rows(3), day: 'x' })[0].foot === 'x' && !('foot' in L.checkList({ cols: 2, rows: rows(3) })[0]) && JSON.stringify(L.checkList({ cols: 2, rows: rows(3), day: 'x' })[0].rows) === JSON.stringify(L.checkList({ cols: 2, rows: rows(3) })[0].rows));
const HD = L.checkList({ title: '', cols: 6, heads: ['インフル 予診票', '接種代負担', 'とても長い見出しの見本の例 備考'], rows: rows(3) })[0].rows[2].cells.slice(2).map((c) => / sp$/.test(c.c));
t('空白で2つに分かれた見出しは空白の所で折り返す・どちらかが欄より長い時と空白の無い時は今までどおり', HD.join() === 'true,false,false,false,false,false', HD);
const longC = autoP[0].rows[3].cells[5];
t('長すぎる値は折り返し、入らない分は「…」にする（黙って切らない）', / wr$/.test(longC.c) && /…$/.test(longC.t) && longC.fs >= 5, longC);
const T1 = L.typeOf({ title: ' 題 ', cols: 2, heads: ['備考', null, '3列目'], fields: ['', 'pharmacy', 'floor'], vac: 1 });
t('型は 題・列（見出しと項目の印）・空いている居室の印だけ', JSON.stringify(T1) === JSON.stringify({ title: '題', cols: [{ h: '備考', f: '' }, { h: '', f: 'pharmacy' }], vac: true }), T1);
t('同じかどうか: 見出し・項目・列の数・空室の印の違いが分かる', L.sameType(T1, JSON.parse(JSON.stringify(T1))) && !L.sameType(T1, Object.assign({}, T1, { vac: false })) && !L.sameType(T1, Object.assign({}, T1, { cols: T1.cols.slice(0, 1) })) && !L.sameType(T1, Object.assign({}, T1, { cols: [{ h: '備考', f: 'floor' }, T1.cols[1]] })));
const NT = L.normTypes({ rows: [{ id: '1', rev: 2, name: '型', title: 't', cols: [{ h: 'x', f: 'medsRegular' }, null], vac: false }, { id: '2', name: '', cols: [{}] }, { id: '3', name: '列なし', cols: [] }, null] });
t('答えの型: 形の違う行は捨てる・一覧に無い項目の印は手書きにする', NT.length === 1 && NT[0].rev === 2 && NT[0].cols.map((c) => c.f).join('|') === '|' && L.normTypes(null).length === 0 && L.normTypes({ rows: Array.from({ length: 12 }, (_, i) => ({ id: 'i' + i, name: 'n' + i, cols: [{ h: '', f: '' }] })) }).length === 10, NT);
t('型の文字に氏名が入っているかを、空白の違いによらず見つける', L.hasName(['備考', '架空　花 子 様'], P2) && !L.hasName(['備考', '架空'], P2) && !L.hasName([], P2));

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
