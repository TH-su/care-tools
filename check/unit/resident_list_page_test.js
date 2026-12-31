/* 「入居者一覧表」の画面の守りと登録（2026-12-28 本人指示）の試験
   実行: node check/unit/resident_list_page_test.js
   ★データは使わない（書いてある文だけを見る）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + String(JSON.stringify(info)).slice(0, 400)); } }
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const HTML = read('resident-list.html'), JS = strip(read('resident-list.js')), CALC = strip(read('resident-list-calc.js')), CSS = strip(read('resident-list.css'));

console.log('1. 入口の守り');
t('事務所向けのアプリの表に、現場は開けない既定で登録がある', /key: 'resident-list', href: 'resident-list\.html'[^}]*def: \{ office: true, field: false \}/.test(read('su-app-gate.js')));
const boot = JS.slice(JS.indexOf('function boot('));
t('現場の端末の止め → 部品が無い時の止め → 役割の確かめ → 読み込み の順', boot.indexOf('isField()') < boot.indexOf('!root.SUAppGate') && boot.indexOf('!root.SUAppGate') < boot.indexOf("SUAppGate.run('resident-list'") && boot.indexOf('SUAppGate.run') < boot.indexOf('start()'));
t('名簿は名簿だけの入口（officeOnly）で読み、ほかの読み取りをしない', /call\(\{ action: 'getRoster' \}, noGas, \{ screen: 'resident-list', officeOnly: true \}\)/.test(JS) && (JS.match(/SUResRead\.call\(/g) || []).length === 1);
const rpcs = [...new Set((JS.match(/(?:rpc|typeCall)\('([a-z_]+)'/g) || []).map((x) => x.replace(/^.*\('|'$/g, '')))].sort();
t('共通 DB の口は 設定の2つ・型の3つ・自動で入れる項目の1つだけ', rpcs.join() === 'res_list_cfg_get,res_list_cfg_put,res_list_type_del,res_list_type_put,res_list_types_get,res_list_vals_get', rpcs);

console.log('2. 端末に残さない・外へ出さない');
t('端末に書かない（読むのは端末の用途だけ）', !/setItem|sessionStorage|indexedDB|document\.cookie/.test(JS + CALC) && (JS.match(/localStorage\.getItem\(([^)]*)\)/g) || []).every((m) => /su_device_role/.test(m)));
t('console に出さない・HTML の文字から部品を作らない・外の住所と AI の中継を呼ばない', !/console\.|innerHTML|insertAdjacentHTML|https?:\/\/|su-ai|functions\/v1/.test(JS + CALC));
t('現場の端末へ変わった時は、名簿を消してから読み込み直す', /S\.gone = true; S\.people = \[\][\s\S]{0,120}location\.reload\(\)/.test(JS));
t('登録で送るのは 名前2つ・番号・版 だけ', /rpc\('res_list_cfg_put', \{ p_a: c\.a, p_b: c\.b, p_ids: c\.ids, p_rev: S\.saved\.rev \}\)/.test(JS));

t('型で送るのは 名前・題・列（見出しと項目の印）・空いている居室の印・版 だけ', /'res_list_type_put', \{ p_id: id, p_row: \{ name: t\.name, title: t\.title, cols: t\.cols, vac: t\.vac \}, p_rev: rev \}/.test(JS) && /'res_list_type_del', \{ p_id: t\.id, p_rev: t\.rev \}/.test(JS));
t('型を送る前に、名簿の方の氏名と居室の番号が入っていないかを確かめる', /L\.hasName\([\s\S]{0,120}S\.people\)[\s\S]{0,200}return; \}\s*if \(L\.hasRoom\([^\n]*return; \}\s*typeCall\('res_list_type_put'/.test(JS));
t('現場の端末へ変わった時は、自動で入れる項目も消す', /S\.people = \[\]; S\.vals = null; S\.valKeys = \[\];/.test(JS));

console.log('3. 紙');
t('A4 縦・ページの余白は 0（紙の部品の中に余白を取る）', /@page \{ size: A4 portrait; margin: 0; \}/.test(CSS));
t('zoom・transform を使わない', !/zoom|transform\s*:/.test(CSS + JS));
t('書体は ＭＳ Ｐゴシック が先頭', /\.rls \{[^}]*font-family: "ＭＳ Ｐゴシック", "MS PGothic"/.test(CSS));
t('施設名と印刷日の印を付けない（Excel の表と同じ見た目）', !/data-su-print-head/.test(HTML + JS));
t('印刷は施設情報の門を通す', /SUPrint\.facGate\(go, ng\)/.test(JS));

console.log('4. 登録');
const IDX = read('index.html');
const def = JSON.parse((IDX.match(/<script type="application\/json" id="menuDef">([\s\S]*?)<\/script>/) || [])[1] || '{}');
const sec = (def.sections || []).find((s) => s.id === 'sec-resident') || { tiles: [] }, hr = sec.tiles.map((x) => x.href);
const tile = sec.tiles.find((x) => x.href === 'resident-list.html') || {};
t('メニューの入居者の区分で、入居者マスタの次に「入居者一覧表」・事務所だけ', hr[hr.indexOf('resident-master.html') + 1] === 'resident-list.html' && tile.nm === '入居者一覧表' && tile.officeOnly === true, hr);
const GI = read('.gitignore').split('\n');
t('公開の許可に部品が全部ある', ['resident-list.html', 'resident-list.js', 'resident-list-calc.js', 'resident-list.css', 'check/resident_list_e2e.mjs', '.claude/rules/resident-list.md'].every((f) => GI.includes('!/' + f)));
t('材料の歯科の名前は架空（見本・架空で始まる）・画面と決まりに「◯◯歯科」の名前を直書きしない', /a: '見本第一歯科', b: '架空歯科'/.test(read('check/fixtures/resident-list.mjs')) && !/[ァ-ヶー一-龠々]歯科/.test(HTML + JS + CALC), (HTML + JS + CALC).match(/.{0,6}[ァ-ヶー一-龠々]歯科/g));
t('決まりの文書の索引がある', /\.claude\/rules\/resident-list\.md` … /.test(read('CLAUDE.md')));

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
