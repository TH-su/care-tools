/* 家族構成図：端末の控え（su_genograms）の絵の二重持ちを詰めても、入居者マスタ・フェイスシートに出る絵・送る絵・送信待ちは変わらない（2026-12-14）
   実行: node check/unit/genogram_pack_test.js
   守ること:
     1. 詰めるのは、masterId の記録の絵が同じ氏名の氏名キーの絵と一字一句同じで、日時も同じ時だけ
     2. 詰めた後も、読み手の getGenogramRec（入居者マスタ・フェイスシートの実物）が出す絵と日時は前と同じ（一致・氏名違い・番号なし・同姓同名・名前を直した方）
     3. 画面の中で戻した形（suGenoHydrate）は詰める前と同じ。起動のまとめ送りの対象（suGenoThumbTodo）も同じ
     4. 氏名キーだけを書き換えると、組の崩れた masterId の記録には絵が戻ったまま書かれる
     5. 送った控え（genogram:thumbSent）・送信待ち（genogram:pendingSync）・unsent-calc.js の鍵は詰める処理で変わらない
   ★架空データのみ。実物の関数を画面から切り出して動かす */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const G = fs.readFileSync(path.join(ROOT, 'genogram.html'), 'utf8');
const RM = fs.readFileSync(path.join(ROOT, 'resident-master-core.js'), 'utf8');
const FP = fs.readFileSync(path.join(ROOT, 'facesheet-print.js'), 'utf8');
const UC = fs.readFileSync(path.join(ROOT, 'unsent-calc.js'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 300) : '')); } }
function cut(src, head) { const h = src.indexOf(head); if (h < 0) throw new Error('見つからない: ' + head); let i = src.indexOf('{', h), d = 0; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } } }
function mkLS(store) {
  return { get length() { return Object.keys(store).length; }, key: (i) => Object.keys(store)[i] == null ? null : Object.keys(store)[i],
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
}
function box(store) {
  const ctx = { localStorage: mkLS(store), JSON, Object, String, Array, CloudSync: { note() {} }, window: {} };
  vm.createContext(ctx);
  vm.runInContext(['function suGenoNorm(', 'function suGenoHydrate(', 'function suGenoPack(', 'function suGenoCompactStored(', 'function suGenoThumbTodo('].map(h => cut(G, h)).join('\n') +
    '\nthis.suGenoHydrate=suGenoHydrate;this.suGenoPack=suGenoPack;this.suGenoCompactStored=suGenoCompactStored;this.suGenoThumbTodo=suGenoThumbTodo;', ctx);
  return ctx;
}
function reader(src, store) {
  const ctx = { localStorage: mkLS(store), JSON, String };
  vm.createContext(ctx);
  vm.runInContext("var SU_GENO_KEY='su_genograms';\n" + cut(src, 'function getGenogramRec(') + '\nthis.get=getGenogramRec;', ctx);
  return ctx.get;
}
const A = 'data:image/jpeg;base64,' + 'A'.repeat(400), B = 'data:image/jpeg;base64,' + 'B'.repeat(400), C = 'data:image/jpeg;base64,' + 'C'.repeat(300);
const T1 = '2026-12-01T10:00:00+09:00', T2 = '2026-12-02T10:00:00+09:00';
const before = {
  'R-1': { image: A, name: '架空 一郎', updatedAt: T1 },          /* 同じ保存で両方へ書いた組 → 詰める */
  'name:架空一郎': { image: A, name: '架空 一郎', updatedAt: T1 },
  'R-2': { image: B, name: '架空 花子', updatedAt: T1 },          /* 氏名キーが後で書き換わった組 → 詰めない */
  'name:架空花子': { image: C, name: '架空 花子', updatedAt: T2 },
  'R-3': { image: C, name: '架空 旧姓', updatedAt: T2 },          /* 名前を直した方（氏名キーは無い）→ 詰めない */
  'R-4': { image: A, name: '架空 次郎' },                         /* 日時の無い古い記録 → 詰めない */
  'name:架空次郎': { image: A, name: '架空 次郎' },
  'name:架空三郎': { image: B, name: '架空 三郎', updatedAt: T1 }  /* 番号なしで開いた図だけ */
};
const raw0 = JSON.stringify(before);
const store = { su_genograms: raw0, 'genogram:thumbSent': JSON.stringify({ 'R-1': T1 }), 'genogram:pendingSync': '[{"n":1}]' };
const UNSENT = Array.from(new Set((UC.match(/get\(st, *'([^']+)'\)/g) || []).map(s => s.replace(/^get\(st, *'|'\)$/g, ''))));
UNSENT.forEach((k, i) => { if (!(k in store)) store[k] = '{"u":' + i + '}'; });
const keep = Object.assign({}, store); delete keep.su_genograms;
const g = box(store);
const freed = g.suGenoCompactStored();
const after = JSON.parse(store.su_genograms);
t('1. 同じ絵・同じ日時の組だけを詰め、印 img:"name" を付ける', after['R-1'].img === 'name' && after['R-1'].image === undefined && after['R-1'].updatedAt === T1, after['R-1']);
t('1. 絵が違う組・氏名キーの無い記録・日時の無い記録・氏名キーは触らない', ['R-2', 'R-3', 'R-4', 'name:架空一郎', 'name:架空花子', 'name:架空次郎', 'name:架空三郎'].every(k => JSON.stringify(after[k]) === JSON.stringify(before[k])));
t('1. 短くなった分だけ空く（絵1枚ぶん）', freed > 400 && store.su_genograms.length === raw0.length - freed, freed);
t('1. もう一度呼んでも何も書かない', g.suGenoCompactStored() === 0);

const cases = [['R-1', '架空 一郎'], ['R-1', '架空一郎'], ['R-2', '架空 花子'], ['R-3', '架空 新姓'], ['R-3', '架空 旧姓'], ['R-4', '架空 次郎'], ['', '架空 三郎'], ['R-9', '架空 一郎'], ['R-1', '架空 花子'], ['', '']];
for (const [nm, src] of [['入居者マスタ', RM], ['フェイスシート', FP]]) {
  const r0 = reader(src, { su_genograms: raw0 }), r1 = reader(src, { su_genograms: store.su_genograms });
  const diff = cases.filter(([id, n]) => JSON.stringify(r0(id, n)) !== JSON.stringify(r1(id, n)));
  t('2. ' + nm + 'の読み手が出す絵と日時は詰める前と同じ（' + cases.length + '通り）', diff.length === 0, diff);
}
t('3. 画面の中で戻した形は詰める前と同じ', JSON.stringify(g.suGenoHydrate(JSON.parse(store.su_genograms))) === raw0);
const roster = [{ masterId: 'R-1', name: '架空 一郎' }, { masterId: 'R-2', name: '架空 花子' }, { masterId: 'R-4', name: '架空 次郎' }];
t('3. まとめ送りの対象は詰める前と同じ（送った控えあり・なし）', ['{}', store['genogram:thumbSent']].every(sent =>
  JSON.stringify([...g.suGenoThumbTodo(JSON.parse(raw0), roster, JSON.parse(sent))]) === JSON.stringify([...g.suGenoThumbTodo(g.suGenoHydrate(JSON.parse(store.su_genograms)), roster, JSON.parse(sent))])));
{
  /* 氏名キーだけを書き換える保存（まとめ反映・番号なしで開いた保存）と同じ流れ: 読んで戻す → 氏名キーを書く → 詰めて書く */
  const m = g.suGenoHydrate(JSON.parse(store.su_genograms));
  m['name:架空一郎'] = { image: B, name: '架空 一郎', updatedAt: T2 };
  const out = g.suGenoPack(m);
  t('4. 氏名キーだけを書き換えると、組の崩れた masterId の記録に絵が戻ったまま書かれる', out['R-1'].image === A && out['R-1'].updatedAt === T1 && out['R-1'].img === undefined, out['R-1']);
}
{
  const s2 = { su_genograms: JSON.stringify({ 'R-1': { img: 'name', name: '架空 一郎', updatedAt: T1 } }) };
  const g2 = box(s2);
  t('4. 戻す絵が無い印だけの記録は、戻さず・作らず、そのまま（読み手は出さない）', JSON.stringify(g2.suGenoHydrate(JSON.parse(s2.su_genograms))) === s2.su_genograms && reader(RM, s2)('R-1', '架空 一郎') === null);
}
t('5. 送った控え・送信待ち・unsent-calc.js の鍵は1字も変わらない', Object.keys(keep).every(k => store[k] === keep[k]), Object.keys(keep).filter(k => store[k] !== keep[k]));
t('5. 読んで壊れていた控えは書き換えない', (() => { const s3 = { su_genograms: '{壊れ' }; box(s3).suGenoCompactStored(); return s3.su_genograms === '{壊れ'; })());
{
  /* 実物の保存（writeSuGenogram）を、詰めた控えに番号なしで書かせる（まとめ反映・一覧から開いた保存と同じ道・2026-12-14 反証レビュー） */
  const s4 = { su_genograms: store.su_genograms };
  const ctx = { localStorage: mkLS(s4), JSON, Object, String, Array, Promise, CloudSync: { note() {} }, window: {},
    hasAnyContent: () => true, buildExportCanvas: (cb) => cb({ toDataURL: () => B }), nowISO: () => T2,
    suGenoMasterIdFor: () => 'R-1', suGenoPutThumb: () => 'ok', suGenoMarkSent() {} };
  vm.createContext(ctx);
  vm.runInContext(['function suGenoNorm(', 'function suGenoHydrate(', 'function suGenoPack(', 'function suGenoNameKey(', 'function writeSuGenogram(', 'function suGenoThumbTodo('].map(h => cut(G, h)).join('\n') +
    '\nthis.w=writeSuGenogram;this.todo=suGenoThumbTodo;this.hyd=suGenoHydrate;', ctx);
  ctx.w('架空 一郎', { nameKeyOnly: true });
  const m4 = JSON.parse(s4.su_genograms);
  t('7. 実物の保存で氏名キーだけを書き換えると、masterId の記録は絵が戻ったまま残る', m4['R-1'].image === A && m4['R-1'].updatedAt === T1 && m4['R-1'].img === undefined && m4['name:架空一郎'].image === B, m4['R-1']);
  const r4 = reader(RM, s4)('R-1', '架空 一郎');
  t('7. その後も入居者マスタの読み手は masterId の絵と日時を出す', r4 && r4.image === A && r4.at === T1, r4 && r4.at);
  t('7. まだ送っていない masterId の版はまとめ送りの対象に残る', JSON.stringify([...ctx.todo(ctx.hyd(m4), roster, {})]).indexOf('R-1') >= 0);
}
{
  /* 詰める・戻す条件を1つずつ外した組（絵だけ同じ・日時だけ同じ・氏名だけ違う） */
  const g5 = box({});
  const p1 = g5.suGenoPack({ 'R-1': { image: A, name: '架空 一郎', updatedAt: T1 }, 'name:架空一郎': { image: A, name: '架空 一郎', updatedAt: T2 } });
  t('8. 絵が同じでも日時が違えば詰めない', p1['R-1'].image === A && p1['R-1'].img === undefined);
  const p2 = g5.suGenoPack({ 'R-1': { image: A, name: '架空 一郎', updatedAt: T1 }, 'name:架空一郎': { image: B, name: '架空 一郎', updatedAt: T1 } });
  t('8. 日時が同じでも絵が違えば詰めない', p2['R-1'].image === A && p2['R-1'].img === undefined);
  const h1 = g5.suGenoHydrate({ 'R-1': { img: 'name', name: '架空 一郎', updatedAt: T1 }, 'name:架空一郎': { image: B, name: '架空 一郎', updatedAt: T2 } });
  t('8. 氏名キーの日時が違えば戻さない', h1['R-1'].image === undefined);
  const h2 = g5.suGenoHydrate({ 'R-1': { img: 'name', name: '架空 一郎', updatedAt: T1 }, 'name:架空一郎': { image: B, name: '架空 二郎', updatedAt: T1 } });
  t('8. 氏名が違えば戻さない', h2['R-1'].image === undefined);
}
/* 画面の中の読み書きは全部、戻す・詰めるを通る */
const reads = (G.match(/localStorage\.getItem\('su_genograms'\)/g) || []).length;
const hyd = (G.match(/suGenoHydrate\(JSON\.parse\(localStorage\.getItem\('su_genograms'\)/g) || []).length;
const writes = (G.match(/localStorage\.setItem\('su_genograms', JSON\.stringify\(/g) || []).length;
const packW = (G.match(/localStorage\.setItem\('su_genograms', JSON\.stringify\(suGenoPack\(/g) || []).length;
t('6. 端末の控えへ書く所は全部、詰めてから書く', writes === packW && writes >= 2, { writes, packW });
t('6. 端末の控えを読む所は全部、戻してから使う（書く前の読みと詰める処理を除く）', hyd === reads - 2, { reads, hyd });
t('6. 起動の掃除で、誤りの掃除の後・まとめ反映の前に詰める', /pruneWrongMasterGenograms\(\);[\s\S]{0,600}suGenoCompactStored\(\);[\s\S]{0,200}backfillSuGenograms\(\);/.test(G));

console.log('\n' + (fail ? '✗' : '✓') + ' genogram_pack: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
