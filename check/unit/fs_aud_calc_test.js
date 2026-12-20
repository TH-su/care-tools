/* fs-aud-calc.js（フェイスシートの「渡す相手」と「渡した控え」の純関数）の試験（本人指示 2026-12-20・ケアマネ用は代表者の決定 2026-12-20）
   守ること:
     A 種類は staff・cm・family の3つだけ・知らない値は社内用
     B 伏せる対応表: ご家族用は医療・服薬・既往の5欄と3部品・ケアマネ用と社内用は空（中身は社内用と同じ）・表の欄は PRINT_SECS にある名前だけ
     C 紙の余白の印と画面の一言（ケアマネ用は「社内用と同じ内容」・表から組み立てる）
     D 控えの答えの確かめ（形の崩れた行は捨てる・番号は文字にそろえる）と1行の表示文（今年は月/日・違う年は年つき）
     E rpc の答えの分け方（nofunc・denied・line・fail・ok）
     F 渡した答えを変えない（plan の配列を書き換えても表は変わらない）
   実行: node check/unit/fs_aud_calc_test.js */
'use strict';
const path = require('path');
const fs = require('fs');
const C = require(path.join(__dirname, '..', '..', 'fs-aud-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log('A 種類');
t('A1 3つだけ', eq(C.KINDS, ['staff', 'cm', 'family']));
t('A2 知らない値・空・null・大文字は社内用', ['', null, undefined, 'FAMILY', 'boss', 1, {}].every((v) => C.normKind(v) === 'staff'));
t('A3 名前', C.label('staff') === '社内用' && C.label('cm') === 'ケアマネ用' && C.label('family') === 'ご家族用' && C.label('x') === '社内用');

console.log('B 伏せる対応表');
t('B1 ご家族用の欄は医療・服薬・既往の5つ', eq(C.plan('family').secs, ['disease', 'medical', 'meds', 'pastMeds', 'medSupport']));
t('B2 ご家族用の部品は移行前の記載・精神疾患の既往・服薬管理の行・夜間の状態の睡眠薬・夜間の補足・褥瘡・認知症の種類と HDS-R/MMSE・DNAR・入院中の札（本人指示 2026-12-20）', eq(C.plan('family').parts, ['legacy', 'psych', 'adlMed', 'nightMed', 'nightNote', 'bedsore', 'dementia', 'dnar', 'hosp']));
t('B2b 足した部品の外し方は row（セル・札・行の中の一部）', ['nightNote', 'bedsore', 'dementia', 'dnar', 'hosp'].every((p) => C.partHow(p) === 'row'));
t('B3 ケアマネ用は何も伏せない（代表者の決定 2026-12-20）', eq(C.plan('cm'), { secs: [], parts: [] }));
t('B4 社内用は何も伏せない', eq(C.plan('staff'), { secs: [], parts: [] }) && eq(C.plan('?'), { secs: [], parts: [] }));
t('B5 部品の外し方は row・frame のどちらか・知らない部品は null',
  C.partHow('psych') === 'row' && C.partHow('adlMed') === 'row' && C.partHow('nightMed') === 'row' && C.partHow('legacy') === 'frame' && C.partHow('famTel') === null);
t('B6 表の部品はすべて外し方を持つ', C.KINDS.every((k) => C.plan(k).parts.every((p) => C.partHow(p))));
/* 表の欄の名前は画面の PRINT_SECS（入居者マスタと逐語同一）にある名前だけ */
{
  const { readFacesheet } = require('../facesheet-page.cjs');
  const SRC = readFacesheet(path.join(__dirname, '..', '..', 'facesheet.html'));
  const m = SRC.match(/var PRINT_SECS=\[([\s\S]*?)\];/);
  const keys = m ? (m[1].match(/\['([A-Za-z]+)',/g) || []).map((s) => s.slice(2, -2)) : [];
  const bad = C.KINDS.flatMap((k) => C.plan(k).secs).filter((s) => keys.indexOf(s) < 0);
  t('B7 表の欄はすべて PRINT_SECS のキー', keys.length > 0 && !bad.length, { keys, bad });
}

t('B8 必ず描かれる部品の載るパネル: 精神疾患の既往は認知・服薬管理と夜間の睡眠薬は ADL・全体を印刷は all・移行前の記載と知らない部品は null',
  C.needIn('psych', false) === 'mind' && C.needIn('adlMed', false) === 'adl' && C.needIn('nightMed', false) === 'adl' &&
  ['psych', 'adlMed', 'nightMed'].every((p) => C.needIn(p, true) === 'all') && C.needIn('legacy', false) === null && C.needIn('legacy', true) === null && C.needIn('x', true) === null);
/* 夜間の補足（書いた方だけ）と入院中の札（入院中の方だけ）は描かれない方がいるので必須にできない。この2つは画面が印の外の文字を見る（facesheet_aud_page_test の H9） */
t('B9 ご家族用の行の部品は、書いた方・入院中の方だけに描かれる2つ（夜間の補足・入院中の札）を除いて、すべて必ず描かれる部品として見張る',
  C.plan('family').parts.filter((p) => C.partHow(p) === 'row' && ['nightNote', 'hosp'].indexOf(p) < 0).every((p) => C.needIn(p, false)) && !C.needIn('nightNote', false) && !C.needIn('hosp', false));
t('B10 足した必須の部品の載るパネル: 褥瘡は ADL・認知症の種類は認知・DNAR は意向', C.needIn('bedsore', false) === 'adl' && C.needIn('dementia', false) === 'mind' && C.needIn('dnar', false) === 'wishes' && C.needIn('dnar', true) === 'all');

console.log('C 余白の印と一言');
t('C1 余白の印: 社内用は空・ほかは名前', C.pageMark('staff') === '' && C.pageMark('cm') === 'ケアマネ用' && C.pageMark('family') === 'ご家族用' && C.pageMark('zz') === '');
t('C2 社内用の一言は空', C.note('staff') === '' && C.note(null) === '');
t('C3 ケアマネ用の一言', C.note('cm') === 'ケアマネ用の紙は、社内用と同じ内容です（紙の余白に「ケアマネ用」と出ます）。', C.note('cm'));
t('C4 ご家族用の一言', C.note('family') === 'ご家族用の紙には、既往歴・サービス／医療情報／薬剤情報／過去の臨時薬／医療支援経過／移行前の記載／精神疾患の既往／服薬管理（ADL の表）／夜間の状態の睡眠薬／夜間の状態の補足／褥瘡／認知症の種類・HDS-R/MMSE／DNAR／入院中の札と、サマリ・安全上の注意の帯の同じ内容を出しません。', C.note('family'));
t('C5 一言にコードや英字を出さない（画面の欄の名前の ADL・HDS-R/MMSE・DNAR は除く）', C.KINDS.every((k) => !/[A-Za-z_]/.test(C.note(k).replace(/ADL|HDS-R\/MMSE|DNAR/g, ''))));

console.log('D 控えの答えと表示');
const L = C.listRows({ ok: true, ver: 1, today: '2026-12-20', rows: [
  { id: 11, to: 'family', on: '2026-12-18' }, { id: '12', to: 'cm', on: '2025-01-05' },
  { id: 0, to: 'family', on: '2026-12-18' }, { id: -1, to: 'cm', on: '2026-12-18' }, { id: 1.5, to: 'cm', on: '2026-12-18' },
  { id: 'x', to: 'cm', on: '2026-12-18' }, { id: 13, to: 'boss', on: '2026-12-18' }, { id: 14, to: 'cm', on: '2026-02-30' },
  { id: 15, to: 'cm', on: '2026/12/18' }, null, 'x', [1], { id: 16, to: 'staff' }] });
t('D1 形の正しい行だけ・番号は文字', eq(L, { today: '2026-12-20', rows: [{ id: '11', to: 'family', on: '2026-12-18' }, { id: '12', to: 'cm', on: '2025-01-05' }] }), L);
t('D2 崩れた答え（null・配列・rows が無い・today が無い日）', eq(C.listRows(null), { today: null, rows: [] }) && eq(C.listRows({ ok: true, rows: 'x', today: '2026-13-01' }), { today: null, rows: [] }));
t('D3 1行の表示: 今年は月/日・違う年は年つき', C.lineText({ to: 'family', on: '2026-12-20' }, '2026-12-20') === '12/20 ご家族用' && C.lineText({ to: 'staff', on: '2025-12-01' }, '2026-12-20') === '2025/12/1 社内用');
t('D4 今日が分からない時は年つき・崩れた行は空', C.lineText({ to: 'cm', on: '2026-03-04' }, null) === '2026/3/4 ケアマネ用' && C.lineText({ to: 'x', on: '2026-03-04' }, '2026-12-20') === '' && C.lineText(null) === '');
t('D5 put: written・already', eq(C.putResult({ ok: true, written: true, id: 101, on: '2026-12-20' }, 'family'), { state: 'written', row: { id: '101', to: 'family', on: '2026-12-20' } }) &&
  eq(C.putResult({ ok: true, already: true, id: '9', on: '2026-12-20' }, 'cm'), { state: 'already', row: { id: '9', to: 'cm', on: '2026-12-20' } }));
t('D6 put: 崩れた答え・断り・知らない種類は null', [C.putResult({ ok: false, error: 'badto' }, 'cm'), C.putResult({ ok: true, id: 1, on: '2026-12-20' }, 'cm'),
  C.putResult({ ok: true, written: true, id: 1, on: 'x' }, 'cm'), C.putResult({ ok: true, written: true, id: 1, on: '2026-12-20' }, 'boss'), C.putResult(null, 'cm')].every((x) => x === null));
t('D7 void: voided・already・notfound・ほかは null', C.voidResult({ ok: true, voided: true }) === 'voided' && C.voidResult({ ok: true, already: true }) === 'already' &&
  C.voidResult({ ok: false, error: 'notfound' }) === 'notfound' && C.voidResult({ ok: false, error: 'x' }) === null && C.voidResult({ ok: true }) === null && C.voidResult(null) === null);
t('D8 日付の確かめ（うるう年）', C.dateOk('2028-02-29') && !C.dateOk('2026-02-29') && !C.dateOk('2026-1-01') && !C.dateOk(20261220));

console.log('E rpc の答えの分け方');
t('E1 関数が無い（PGRST202・42883・文）', ['PGRST202', '42883'].every((c) => C.rpcKind({ error: { code: c } }).kind === 'nofunc') && C.rpcKind({ error: { code: 'X', message: 'Could not find the function public.fs_handout_list' } }).kind === 'nofunc');
t('E2 権限が無い（42501・PGRST301〜303）', ['42501', 'PGRST301', 'PGRST302', 'PGRST303'].every((c) => C.rpcKind({ error: { code: c } }).kind === 'denied'));
t('E3 番号の無い失敗は届かない（line）', C.rpcKind({ error: { message: 'Failed to fetch' } }).kind === 'line' && C.rpcKind({ error: {} }).kind === 'line');
t('E4 ほかの失敗は fail と番号（20字まで）', eq(C.rpcKind({ error: { code: 'XX000' } }), { kind: 'fail', code: 'XX000' }) && C.rpcKind({ error: { code: 'A'.repeat(40) } }).code.length === 20);
t('E5 ok でない答え・形の崩れは fail', eq(C.rpcKind({ data: { ok: false, error: 'badid' } }), { kind: 'fail', code: 'badid' }) && eq(C.rpcKind({ data: [1] }), { kind: 'fail', code: 'shape' }) &&
  eq(C.rpcKind({ data: null }), { kind: 'fail', code: 'shape' }) && eq(C.rpcKind(null), { kind: 'fail', code: 'shape' }) && eq(C.rpcKind({ data: { ok: 'true' } }), { kind: 'fail', code: 'shape' }));
t('E6 ok は data をそのまま渡す', (() => { const d = { ok: true, rows: [] }; const r = C.rpcKind({ data: d }); return r.kind === 'ok' && r.data === d; })());

console.log('F 渡した答えを変えない');
{ const p = C.plan('family'); p.secs.push('wishes'); p.parts.length = 0; t('F1 plan を書き換えても表は変わらない', C.plan('family').secs.length === 5 && C.plan('family').parts.length === 9); }

console.log('G 部品の守り');
{
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'fs-aud-calc.js'), 'utf8');
  t('G1 通信・端末への保存・画面の部品に触らない', !/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|document\.|innerHTML/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
  t('G2 console を使わない', !/console\./.test(src));
  t('G3 版は 2026-12-20', C.VERSION === '2026-12-20');
}

console.log(`\n合格 ${pass} ／ 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
