/* check/unit/rm_family_rows_test.js — 入居者マスタの詳細の「家族情報」の書き出し（1人ずつの段・代表者の決定 2026-12-28 案A）の決まりを守る試験
 *   node check/unit/rm_family_rows_test.js
 * 確かめること: 住所・電話・緊急連絡先が別の人の段に入らない・落ちない・番号がずれない・項目ごとの行（広い画面と紙）が前と同じ文・
 *               文字の無害化・片方しか出ない（hidden）・見た目は 510px 以下の画面だけ。動きは check/rm_detail_family_e2e.mjs（本物の画面）。名前・住所・電話はすべて架空 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 500))); } };
const V = read('resident-master-view.js'), S = read('resident-master-sheets.js'), CSS = read('resident-master.css');
const fn = (src, n) => { const a = src.indexOf('\nfunction ' + n + '('); return a < 0 ? '' : src.slice(a, src.indexOf('\n}', a) + 2); };
const EC = ['core', 'sheets', 'detail'].map((k) => read('resident-master-' + k + '.js').match(/^function esc\(.*$/m)).find(Boolean);
const box = {}; vm.createContext(box);
vm.runInContext((EC ? EC[0] : '') + "\nvar FAM_MARKS='';" + ['famNo', 'famWho'].map((n) => fn(S, n)).join('') + ['famItems_', 'famNarrowHtml_'].map((n) => fn(V, n)).join(''), box);
if (!box.famItems_ || !box.famNarrowHtml_ || !box.esc) { console.log('  ✗ 家族の書き出しの関数（famItems_・famNarrowHtml_）が無い'); process.exit(1); }
const items = (f) => JSON.parse(JSON.stringify(box.famItems_(f)));
/* 段ごとに [項目名, 値] へ戻す */
const un = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const rows = (f) => box.famNarrowHtml_(box.famItems_(f)).split('<div class="fam-p">').slice(1).map((p) => [...p.matchAll(/<span class="lab">([^<]*)<\/span><div class="fulltext">([^<]*)<\/div>/g)].map((m) => [m[1], un(m[2])]));
const LAB = ['ご家族氏名', '住所', '電話番号', '緊急連絡先'], KEY = ['name', 'addr', 'tel', 'emg'];
/* 直す前の書き方（項目ごとに全員分をつなぐ）。広い画面と紙の文はこれと同じでなければならない */
const before = (fam) => [
  fam.map((f, i) => box.famNo(i, fam.length) + box.famWho(f) + (f.role ? ' ' + f.role : '')).join('\n'),
  fam.map((f, i) => f.address ? box.famNo(i, fam.length) + f.address : '').filter(Boolean).join('\n'),
  fam.map((f, i) => f.phone ? box.famNo(i, fam.length) + f.phone : '').filter(Boolean).join('\n'),
  fam.map((f, i) => f.emergency ? box.famNo(i, fam.length) + box.famWho(f) : '').filter(Boolean).join('\n')];
const CASES = {
  '0人': [], '1人': [{ name: '見本 一郎', relation: '長男', phone: '000-0000-0001', address: '架空県見本市1-1', emergency: true }],
  '住所は2人目だけ・電話は1人目と3人目・緊急は3人目': [{ name: '見本 一郎', relation: '長男', phone: '000-0000-0001' }, { name: '架空 花子', relation: '長女', address: '架空県試験市2-2' }, { name: '試験 次郎', relation: '次男', phone: '000-0000-0003', emergency: true }],
  '氏名の無い人に電話と住所だけある': [{ name: '', relation: '', phone: '000-0000-0001', address: '架空県見本市1-1' }, { name: '架空 花子', phone: '', address: '' }],
  '同じ氏名が2人': [{ name: '見本 一郎', phone: '000-0000-0001' }, { name: '見本 一郎', phone: '000-0000-0002', emergency: true }],
  '改行・長い文・記号': [{ name: '見本 <b>一郎</b>', relation: '"長男"&', role: '見本の役割', kp: true, phone: '000-0000-0001\n000-0000-0002', address: '架空県見本市\n' + 'あ'.repeat(120), emergency: true }, { name: '架空 花子', phone: '(3) 000-0000-0009' }],
  '6人': Array.from({ length: 6 }, (_, i) => ({ name: '見本 ' + i, phone: i % 2 ? '000-0000-000' + i : '', address: i % 3 ? '架空県' + i : '', emergency: i === 4 })),
};
console.log('■ 1人ずつの段');
for (const [nm, fam] of Object.entries(CASES)) {
  const r = rows(fam), it = items(fam), n = Math.max(1, fam.length), b = before(fam);
  t(nm + ': 段の数は人数（0人は空の1段）・どの段も4項目が同じ順番', r.length === n && r.every((p) => p.map((c) => c[0]).join() === LAB.join()), r);
  const bad = [];
  fam.forEach((f, i) => { const no = box.famNo(i, fam.length), v = r[i].map((c) => c[1]);
    const want = [no + box.famWho(f) + (f.role ? ' ' + f.role : ''), f.address ? no + f.address : '　', f.phone ? no + f.phone : '　', f.emergency ? no + box.famWho(f) : '　'];
    if (JSON.stringify(v) !== JSON.stringify(want)) bad.push([i, v, want]); });
  t(nm + ': どの値もその人の段だけにある（無い項目は空・ほかの人の値で埋めない）', !bad.length && (fam.length || r[0].every((c) => c[1] === '　')), bad);
  t(nm + ': 項目ごとの行の文は前と同じ・段の値を集めると同じ中身', KEY.every((k, j) => it.map((x) => x[k]).filter(Boolean).join('\n') === b[j] && r.map((p) => p[j][1]).filter((x) => x !== '　').join('\n') === b[j]), b);
}
t('入力された文字は esc を通す（タグが働かない）', !/<b>/.test(box.famNarrowHtml_(box.famItems_(CASES['改行・長い文・記号']))));
console.log('■ 片方だけを出す');
t('1人ずつの段は hidden で書き出す（CSS が古くても、紙でも、二重に出ない）', /^<div class="fam-n" hidden>/.test(box.famNarrowHtml_([])));
t('詳細の画面は同じ famItems_ の値から両方を作る', /var fams=famItems_\(fam\)/.test(V) && V.includes("famNarrowHtml_(fams)+'</div></div>'"));
const a = CSS.indexOf('/* FAMOFF-BEGIN'), z = CSS.indexOf('/* FAMOFF-END */'), cut = a > 0 && z > a ? CSS.slice(a, z).replace(/\/\*[\s\S]*?\*\//g, '').trim() : '';
let d = 0, end = -1; for (let i = 0; i < cut.length; i++) { if (cut[i] === '{') d++; else if (cut[i] === '}' && --d === 0) { end = i; break; } }
t('見た目は画面の 510px 以下の中だけ（紙に効かない）', cut.startsWith('@media screen and (max-width:510px){') && end === cut.length - 1);
t('その中で、項目ごとの行を消して1人ずつの段を出す', /\.sec-fam \.row-cells\{display:none\}/.test(cut) && /\.sec-fam \.fam-n\{display:block\}/.test(cut));
t('.fam-n・.fam-p の指定は FAMOFF の外に無い・:has() を使わない（古い Safari で効かない）', !/\.fam-[np]\b/.test(CSS.slice(0, a) + CSS.slice(z)) && !/:has\(/.test(cut));
console.log('\n' + (fail ? '✗' : '✓') + ' 入居者マスタの家族情報の書き出し: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
