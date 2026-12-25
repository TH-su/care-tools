/* 家族構成図の家族の人と入居者マスタの家族の欄を照らす純関数（geno-fam-calc.js・2026-12-12 本人指示）の試験
   実行: node check/unit/geno_fam_calc_test.js
   架空データのみ（氏名は「見本」の架空の名前・電話は 000 で始まる架空の番号）。
   守りたいこと:
     1. 入居者マスタの家族の欄が正本。図の人とは氏名（空白を除く）で結び付け、結び付けの印 famLink があればそれを先に使う
     2. 本人（IP）と亡くなった方は結び付けない＝図にしかいない人は図の側だけ（候補にしない）
     3. 入居者マスタで同じ氏名が2行以上・同じ行を2人が指す時は推測で結び付けない
     4. 違いの既定: この画面で直した人は「候補を送る」、それ以外は「図を入居者マスタに合わせる」
     5. 連絡先は図に保存しない（画面のメモリの値が無ければ入居者マスタの値＝違いにならない）
     6. 送る候補は「直す前（入居者マスタ）→ 直した後（図）」だけ。追加・削除の候補は作らない。20件まで・形は共通 DB の 0199 と同じ
     7. 入居者マスタの側は、直す前と今の行が同じ時だけ当て、ほかの項目（間柄・住所・緊急連絡）と当てない行はそのまま */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'geno-fam-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const fam = () => ([
  { name: '架空 丙', relation: '長女', role: '主介護者', phone: '000-0000-0001', address: '架空市1-1', emergency: true, kp: true },
  { name: '架空 丁', relation: '長男', role: '', phone: '000-0000-0002', address: '', emergency: false, kp: false },
  { name: '', relation: '', phone: '000-0000-0009', address: '', emergency: false, kp: false }   // 氏名の無い行
]);
const nodes = () => ([
  { id: 'n0', type: 'female', name: '架空 甲', isIP: true },                       // 本人
  { id: 'n1', type: 'female', name: '架空　丙', relation: '長女', kp: true },        // 全角の空白でも同じ人
  { id: 'n2', type: 'male', name: '架空 丁', relation: '長男' },
  { id: 'n3', type: 'male', name: '架空 乙', relation: '夫', deceased: true },       // 亡くなった方（図だけ）
  { id: 'n4', type: 'male', name: '架空 戊', relation: '次男' }                      // 図にしかいない人
]);

console.log('■ 1. 結び付け');
let L = C.link(nodes(), fam());
t('氏名（空白を除く）で2人が結び付く', L.pairs.length === 2 && L.pairs[0].nodeId === 'n1' && L.pairs[1].nodeId === 'n2', L.pairs);
t('本人・亡くなった方は結び付けず、図にしかいない人は数えるだけ', L.graphOnly === 1 && !L.pairs.some(p => p.nodeId === 'n0' || p.nodeId === 'n3'), L);
t('氏名の無い家族の行は使わない（入居者マスタにだけいる人にも出さない）', L.famOnly.length === 0, L.famOnly);
let ns = nodes(); ns[1].name = '架空 己'; ns[1].famLink = '架空 丙';
L = C.link(ns, fam());
t('図で氏名を直しても、結び付けの印 famLink で同じ人のまま', L.pairs.some(p => p.nodeId === 'n1' && p.idx === 0), L.pairs);
ns = nodes(); ns.splice(2, 1);
L = C.link(ns, fam());
t('入居者マスタにしかいない人は famOnly（追加の候補にはしない）', L.famOnly.length === 1 && L.famOnly[0].m.name === '架空 丁', L.famOnly);
const famDup = fam(); famDup.push({ name: '架空 丁', relation: '孫', phone: '', kp: false });
L = C.link(nodes(), famDup);
t('入居者マスタに同じ氏名が2行あれば結び付けない（推測しない）', !L.pairs.some(p => p.nodeId === 'n2') && L.dupNames.indexOf('架空 丁') >= 0, L);
ns = nodes(); ns.push({ id: 'n5', type: 'male', name: '架空 丁', relation: '長男' });
L = C.link(ns, fam());
t('同じ家族の行を2人が指し、印が無ければどちらも結び付けない', !L.pairs.some(p => p.idx === 1), L.pairs);
ns[5].famLink = '架空 丁';
L = C.link(ns, fam());
t('印のある1人だけを結び付ける', L.pairs.some(p => p.idx === 1 && p.nodeId === 'n5') && !L.pairs.some(p => p.nodeId === 'n2'), L.pairs);
t('崩れた値でも止まらない', C.link(null, 'x').pairs.length === 0 && C.link([null, 1, 'a'], [null, 3]).pairs.length === 0);

console.log('■ 2. 違いと既定の扱い');
let R = C.rows(nodes(), fam(), {}, {});
t('同じなら違いに出さない（連絡先は図に無い＝入居者マスタの値とみなす）', R.rows.length === 0, R.rows);
ns = nodes(); ns[2].relation = '息子';
R = C.rows(ns, fam(), {}, {});
t('直していない人の違いは「図を入居者マスタに合わせる」', R.rows.length === 1 && R.rows[0].action === 'match' && R.rows[0].fields.join() === 'relation', R.rows);
R = C.rows(ns, fam(), {}, { n2: true });
t('この画面で直した人は「候補を送る」', R.rows[0].action === 'send', R.rows);
R = C.rows(nodes(), fam(), { n1: '000-0000-0003' }, { n1: true });
t('画面のメモリで直した連絡先は違いになる', R.rows.length === 1 && R.rows[0].fields.join() === 'phone' && R.rows[0].after.phone === '000-0000-0003', R.rows);
ns = nodes(); ns[1].kp = false;
R = C.rows(ns, fam(), {}, { n1: true });
t('KP の印を外したのも違い', R.rows[0].fields.join() === 'kp' && R.rows[0].after.kp === false && R.rows[0].before.kp === true, R.rows);
ns = nodes(); ns[2].name = '   ';  ns[2].famLink = '架空 丁';
R = C.rows(ns, fam(), {}, { n2: true });
t('氏名を空にした人は送れない（合わせるだけ）', R.rows[0].action === 'match' && R.rows[0].why === 'noname', R.rows);

console.log('■ 3. 送る候補');
ns = nodes(); ns[2].relation = '息子'; ns[1].relation = '娘';
R = C.rows(ns, fam(), {}, { n2: true });
let its = C.items(R.rows);
// 2026-12-13 本人指示で連絡の順番・時間帯・方法の3項目を足したので、比べる項目は7つ（4項目→7項目に直した）
t('送るのは「送る」にした件だけ・直す前は入居者マスタの7項目', its.length === 1 && its[0].before.relation === '長男' && its[0].after.relation === '息子'
  && Object.keys(its[0].before).sort().join() === 'contactMethod,contactOrder,contactTime,kp,name,phone,relation', its);
t('住所・間柄・緊急連絡は候補に入れない', its.every(i => !('address' in i.after) && !('role' in i.after) && !('emergency' in i.after)));
const many = []; for (let i = 0; i < 25; i++) many.push({ action: 'send', before: C.person({ name: 'a' + i }), after: C.person({ name: 'b' + i }) });
t('20件まで', C.items(many).length === 20);
t('図に足す人の値は入居者マスタから（連絡先は入れない）', JSON.stringify(C.addPatch(C.person(fam()[0]))) === JSON.stringify({ name: '架空 丙', relation: '長女', kp: true, famLink: '架空 丙' }));

console.log('■ 4. 入居者マスタの側で当てる');
const it1 = { before: C.person(fam()[1]), after: Object.assign(C.person(fam()[1]), { relation: '息子', phone: '000-0000-0005' }) };
let A = C.applyToFamily(fam(), [it1]);
t('直す前と今の行が同じなら当てる', A.applied.join() === '0' && A.family[1].relation === '息子' && A.family[1].phone === '000-0000-0005', A);
t('当てない行・ほかの項目はそのまま', JSON.stringify(A.family[0]) === JSON.stringify(fam()[0]) && A.family[1].role === '' && A.family[1].address === '' && A.family[2].phone === '000-0000-0009');
t('元の配列は書き換えない', (() => { const f = fam(); C.applyToFamily(f, [it1]); return f[1].relation === '長男'; })());
const f2 = fam(); f2[1].phone = '000-0000-0007';
A = C.applyToFamily(f2, [it1]);
t('入居者マスタが先に直っていれば当てない（changed）', A.applied.length === 0 && A.skipped[0].why === 'changed' && A.family[1].phone === '000-0000-0007', A);
A = C.applyToFamily(fam().slice(0, 1), [it1]);
t('直す前の氏名の行が無ければ当てない（missing）', A.skipped[0].why === 'missing', A);
A = C.applyToFamily(famDup, [it1]);
t('同じ氏名が2行なら当てない（dup）', A.skipped[0].why === 'dup', A);
const ren = { before: C.person(fam()[1]), after: Object.assign(C.person(fam()[1]), { name: '架空 丙' }) };
A = C.applyToFamily(fam(), [ren]);
t('直した後の氏名がほかの行と同じなら当てない（dupname）', A.skipped[0].why === 'dupname', A);
const it2 = { before: C.person(fam()[0]), after: Object.assign(C.person(fam()[0]), { kp: false }) };
A = C.applyToFamily(fam(), [it1, it2], [1]);
t('選んだ件だけ当てる', A.applied.join() === '1' && A.family[0].kp === false && A.family[1].relation === '長男', A);
A = C.applyToFamily(fam(), [it1, { before: it1.before, after: Object.assign({}, it1.after, { relation: '三男' }) }]);
t('同じ行を2件が直す時は後の件を当てない', A.applied.join() === '0' && A.skipped[0].why === 'changed' && A.family[1].relation === '息子', A);
t('崩れた候補は当てない（bad）', C.applyToFamily(fam(), [null, { before: {}, after: { name: 'x' } }]).skipped.every(s => s.why === 'bad'));

console.log('■ 5. 読んだ候補の行');
t('形の合う行を読む', C.normRow({ id: 'u1', resident_id: 'T1', state: 'pending', items: [{ before: { name: 'a' }, after: { name: 'b' } }], rev: 2 }).rev === 2);
t('崩れた行は null', C.normRow({ id: 'u1', resident_id: 'T 1', items: [] }) === null && C.normRow(null) === null && C.normRow({ id: 1, resident_id: 'T1', items: [{}] }) === null);
t('理由は職員の言葉', /先に直っています/.test(C.whyText('changed')) && C.whyText('zzz') === '');

console.log('■ 6. 反証レビューの直し（2026-12-12）');
{
  const F = [{ name: '架空　乙', relation: '長男  ', phone: '000-0000-0001', kp: true, address: '見本' }, { name: '架空 戊', relation: '父', phone: '', kp: false }];
  /* 図に kp の印が無い人は、入居者マスタの値と同じとみなす（今ある図で違いを作らない） */
  const N = [{ id: 'a', name: '架空 乙', relation: '長男' }, { id: 'd', name: '架空 戊', relation: '父', deceased: true }];
  const R = C.rows(N, F, {}, {});
  t('kp の印が図に無い人は違いにしない', R.rows.length === 0, R.rows);
  t('亡くなった方は結び付けるが、違いにも「図にいない方」にも出さない', R.famOnly.length === 0 && R.graphOnly === 0, R);
  const R2 = C.rows([{ id: 'a', name: '架空 乙', relation: '長男', kp: false }], F, {}, { a: true });
  t('kp の印を外した時は違いにする（送るの既定）', R2.rows.length === 1 && R2.rows[0].fields.join() === 'kp' && R2.rows[0].action === 'send', R2.rows);
  /* 違う項目だけ書く・ほかの項目は元の文字のまま */
  const it = { before: C.person(F[0]), after: Object.assign(C.person(F[0]), { kp: false }) };
  const A = C.applyToFamily(F, [it]);
  t('反映は違う項目だけ書く（氏名の全角の空白・続柄の空白はそのまま・住所も残る）', A.applied.join() === '0' && A.family[0].name === '架空　乙'
    && A.family[0].relation === '長男  ' && A.family[0].kp === false && A.family[0].address === '見本', A.family[0]);
  /* もう直した後の値になっている件は done（書かない） */
  const F2 = JSON.parse(JSON.stringify(F)); F2[0].kp = false;
  const A2 = C.applyToFamily(F2, [it]);
  t('もう直した後の値の件は done・書かない', A2.applied.length === 0 && A2.skipped[0].why === 'done', A2);
  const ren = { before: C.person(F[0]), after: Object.assign(C.person(F[0]), { name: '架空 乙改' }) };
  const F3 = JSON.parse(JSON.stringify(F)); F3[0].name = '架空 乙改';
  t('氏名を直した件で、もう直した後の氏名の行がある時も done', C.applyToFamily(F3, [ren]).skipped[0].why === 'done');
  t('done の理由は職員の言葉', /もう直した後/.test(C.whyText('done')));
}

console.log('■ 7. 2回目の反証レビューの直し（2026-12-12）');
{
  const F = [{ name: '架空 乙', relation: '長男', phone: '000-0000-0001', kp: false }];
  /* 亡くなった方と同じ氏名の存命の方は、存命の方を結び付ける */
  const L = C.link([{ id: 'd', name: '架空 乙', deceased: true }, { id: 'a', name: '架空 乙' }], F);
  t('亡くなった方と同じ氏名の存命の方を結び付ける', L.pairs.length === 1 && L.pairs[0].nodeId === 'a' && L.famOnly.length === 0 && L.graphOnly === 0, L);
  const L2 = C.link([{ id: 'a', name: '架空 乙' }, { id: 'b', name: '架空 乙' }], F);
  t('存命の方が2人の時は今までどおり結び付けない', L2.pairs.length === 0, L2);
  /* 反映待ちの直しを引き継ぐ: 今回直していない項目は反映待ちの値 */
  const before = C.person(F[0]);
  const pend = { before: before, after: Object.assign({}, before, { name: '架空 乙改', phone: '000-0000-0009' }) };
  const m1 = C.mergeAfter(before, Object.assign({}, before, { relation: '次男' }), pend);
  t('今回直した項目は今回の値・直していない項目は反映待ちの値を引き継ぐ', m1.relation === '次男' && m1.name === '架空 乙改' && m1.phone === '000-0000-0009', m1);
  const m2 = C.mergeAfter(before, Object.assign({}, before, { phone: '000-0000-0005' }), pend);
  t('今回直した連絡先は今回の値が勝つ', m2.phone === '000-0000-0005' && m2.name === '架空 乙改', m2);
  const m3 = C.mergeAfter(before, Object.assign({}, before, { relation: '次男' }), { before: Object.assign({}, before, { relation: '長女' }), after: Object.assign({}, before, { name: 'x' }) });
  t('反映待ちの直す前が今の入居者マスタと違う時は引き継がない', m3.name === '架空 乙' && m3.relation === '次男', m3);
  t('反映待ちが無い時はそのまま', JSON.stringify(C.mergeAfter(before, before, null)) === JSON.stringify(before));
}

console.log('■ 8. 連絡の順番・時間帯・方法（2026-12-13 本人指示）');
{
  const F = [{ name: '架空 丙', relation: '長女', phone: '000-0000-0001', kp: true, contactOrder: '1', contactTime: '平日の夕方', contactMethod: '携帯電話' },
             { name: '架空 丁', relation: '長男', phone: '000-0000-0002', kp: false }];
  const N = [{ id: 'a', name: '架空 丙', relation: '長女', kp: true }, { id: 'b', name: '架空 丁', relation: '長男' }];
  let R = C.rows(N, F, {}, {}, {});
  t('図に何も持たない時は入居者マスタの値＝違いなし', R.rows.length === 0, R.rows);
  R = C.rows(N, F, {}, { b: true }, { b: { contactOrder: '2', contactTime: '土日' } });
  t('メモリの値で違いになり、直した方は送るが既定', R.rows.length === 1 && R.rows[0].action === 'send'
    && R.rows[0].fields.join() === 'contactOrder,contactTime' && R.rows[0].after.contactOrder === '2', R.rows);
  const its = C.items(R.rows);
  t('送る候補は7項目（連絡先は図に保存しないのと同じくメモリだけ）', its.length === 1 && its[0].after.contactTime === '土日', its);
  t('連絡の順番は1〜3のほかは空にそろえる', C.person({ name: 'x', contactOrder: '4' }).contactOrder === '' && C.person({ name: 'x', contactOrder: ' 3 ' }).contactOrder === '3');
  t('時間帯41字は長すぎる', C.itemWhy(C.person({ name: 'x' }), C.person({ name: 'x', contactTime: 'あ'.repeat(41) })) === 'toolong');
  t('方法21字は長すぎる', C.itemWhy(C.person({ name: 'x' }), C.person({ name: 'x', contactMethod: 'あ'.repeat(21) })) === 'toolong');
  /* 入居者マスタへ当てる: 書くのは違う項目だけ。ほかの項目（間柄・住所）はそのまま */
  const fam2 = [{ name: '架空 丁', relation: '長男', role: '主介護者', phone: '000-0000-0002', kp: false }];
  const b = C.person(fam2[0]), a = Object.assign({}, b, { contactOrder: '1', contactMethod: 'LINE' });
  let P = C.applyToFamily(fam2, [{ before: b, after: a }]);
  t('連絡の順番と方法を当てる・ほかの項目はそのまま', P.applied.length === 1 && P.family[0].contactOrder === '1' && P.family[0].contactMethod === 'LINE'
    && P.family[0].role === '主介護者' && !('contactTime' in P.family[0]), P);
  /* 前の形（4項目だけ）の候補: 入居者マスタで後から連絡の順番を決めていても当てられ、順番は消さない */
  const fam3 = [{ name: '架空 丁', relation: '長男', phone: '000-0000-0002', kp: false, contactOrder: '1' }];
  const old = { before: { name: '架空 丁', relation: '長男', phone: '000-0000-0002', kp: false }, after: { name: '架空 丁', relation: '息子', phone: '000-0000-0002', kp: false } };
  const row = C.normRow({ id: 'r1', resident_id: 'R1', items: [old] });
  t('前の形の候補は連絡の3項目を持たないと分かる', row && row.items[0].cx === false, row);
  P = C.applyToFamily(fam3, row.items);
  t('前の形の候補は4項目だけで比べて当て、連絡の順番は残す', P.applied.length === 1 && P.family[0].relation === '息子' && P.family[0].contactOrder === '1', P);
  t('前の形の候補を送り直す時は4項目だけ', Object.keys(C.wire(row.items[0]).before).sort().join() === 'kp,name,phone,relation', C.wire(row.items[0]));
  t('新しい候補を送る時は7項目', Object.keys(C.wire(its[0]).after).length === 7, C.wire(its[0]));
  const row2 = C.normRow({ id: 'r2', resident_id: 'R1', items: [{ before: Object.assign({}, b), after: Object.assign({}, a) }] });
  t('7項目の候補は連絡の3項目も比べる（入居者マスタが先に順番を変えたら当てない）',
    C.applyToFamily([Object.assign({}, fam2[0], { contactOrder: '2' })], row2.items).skipped[0].why === 'changed');
  t('表示: 連絡の順番', C.show({ contactOrder: '2' }, 'contactOrder') === '2番' && C.show({ contactOrder: '' }, 'contactOrder') === '（決めていない）');
}

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
