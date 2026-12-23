/* 入居申込・調整：相談シートのキーパーソンを、入居者マスタへの登録で家族の欄へ入れる（2026-12-23）の試験。架空データ。
 * 確かめること: 同じ氏名の行に印／電話だけの行に入れる／いなければ1行足す／氏名が無ければ何もしない／元の案件の家族は書き換えない／緊急連絡先の印は付けない */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'admission-flow.html'), 'utf8');
let ok = 0, ng = 0;
function t(name, cond, extra) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }
const i = SRC.indexOf('function addKeyPerson_('), j = SRC.indexOf('/* 案件 → マスタ record', i);
t('切り出せる', i > 0 && j > i);
const ctx = { asStr: (v) => v == null ? '' : String(v), String, Array };
vm.createContext(ctx); vm.runInContext(SRC.slice(i, j), ctx);
const run = (fam, a) => { const r = { family: fam }; if (!fam) delete r.family; ctx.addKeyPerson_(r, a); return r.family; };
const f = (o) => Object.assign({ name: '', relation: '', role: '', address: '', phone: '', emergency: false }, o);
{ const r = run([f({ name: '架空　花子', phone: '090-0000-0001' }), f({ name: '架空 次郎' })], { kpName: '架空花子', kpRelation: '長女', kpTel: '090-0000-9999', kpAddress: '架空町1' });
  t('同じ氏名（空白の違いは同じ）の行に印を付け、空いた所だけ補う', r.length === 2 && r[0].kp === true && r[0].relation === '長女' && r[0].phone === '090-0000-0001' && r[0].address === '架空町1' && !r[1].kp, r); }
{ const r = run([f({ phone: '０９０−００００−０００１' })], { kpName: '架空 花子', kpTel: '090-0000-0001' }); t('電話だけの行は同じ方とみて氏名を入れる', r.length === 1 && r[0].name === '架空 花子' && r[0].kp === true, r); }
{ const r = run([f({ name: '架空 次郎', phone: '090-0000-0001' })], { kpName: '架空 花子', kpTel: '090-0000-0001' }); t('電話が同じでも氏名が違えば別の行にする', r.length === 2 && r[1].name === '架空 花子' && !r[0].kp, r); }
{ const r = run(null, { kpName: '架空 花子', kpRelation: '長女', kpTel: '090' }); t('家族が無ければ1行足す・緊急連絡先の印は付けない', r.length === 1 && r[0].kp === true && r[0].emergency === false, r); }
{ const r = run(null, { kpName: '　' }); t('氏名が空なら何もしない', r === undefined); }
t('登録の組み立てが、家族の写しを作った後に呼ぶ', /rec\.family = famLive_\(c\.family\)\.map\([\s\S]{0,260}addKeyPerson_\(rec, asObj\(c\.assess\)\);/.test(SRC));
/* 名簿を読めなかった時は「見つかりませんでした」で本当の理由を上書きしない（受診連絡・事故報告書） */
for (const p of ['hospital-visit.html', 'accident-report.html']) {
  const s = fs.readFileSync(path.join(__dirname, '..', '..', p), 'utf8');
  t(p + ': 名簿を読めた後だけ「見つかりませんでした」と出す', /if\(!hit\)\{ if\(rosterOk\) setMsg\(/.test(s) && /rosterOk=true;/.test(s));
}
t('受診連絡: 最初の読み取りの前に切り替えスイッチを1回読む', /resRead_\.flags=Promise\.resolve\(\)\.then\(function\(\)\{ return typeof window\.SUResRead\.refreshFlags/.test(fs.readFileSync(path.join(__dirname, '..', '..', 'hospital-visit.html'), 'utf8')));
console.log('\n結果: ' + ok + ' OK / ' + ng + ' NG'); process.exit(ng ? 1 : 0);
