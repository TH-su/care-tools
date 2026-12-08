/* menu_due_go_test.js — メニューの「設備・修繕の記録」タイルの期限の札を押すと、期限切れ・30日以内に絞った予定（equip-log.html?view=due）を開く（2026-12-08 本人指示）
   実行: node check/unit/menu_due_go_test.js
   守ること:
     1. 札（.due）を押した時だけ行き先を差し替える。札の外・修飾キー・中ボタン・ほかで止めたクリックは今までどおりタイルの行き先
     2. 行き先は同じサイトの画面の URL の形（英小文字・数字・ハイフンの .html と ?の後ろ）だけ。合わない時は付けない・差し替えない
     3. 札の行き先はメニューの定義の dueGo から付け、札（due）の無いタイルには付けない
   ★画面は架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const INDEX = fs.readFileSync(process.env.INDEX_HTML || path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}

/* 札のクリックの処理（main.addEventListener('click', … data-due-go …)）を切り出す */
const HEAD = "main.addEventListener('click', function (e) {";
let at = -1, src = '';
for (let i = INDEX.indexOf(HEAD); i >= 0; i = INDEX.indexOf(HEAD, i + 1)) {
  const end = INDEX.indexOf('\n    });', i);
  const s = INDEX.slice(i, end + '\n    });'.length);
  if (s.indexOf('data-due-go') >= 0) { at = i; src = s; break; }
}
if (at < 0) { console.log('札のクリックの処理が見つからない'); process.exit(1); }

function run(ev) {
  const loc = { href: 'index.html' };
  let fn = null;
  const box = { main: { addEventListener(k, f) { if (k === 'click') fn = f; } }, location: loc };
  vm.createContext(box);
  vm.runInContext(src, box);
  let prevented = false;
  fn(Object.assign({ defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault() { prevented = true; } }, ev));
  return { href: loc.href, prevented };
}
/* 偽の部品: .due の札 → a.tile[data-due-go] の祖先 */
function tile(go) {
  const a = { getAttribute: (k) => (k === 'data-due-go' ? go : null) };
  const due = { closest: (sel) => (sel === '.due' ? due : sel === 'a.tile[data-due-go]' ? (go == null ? null : a) : null) };
  const name = { closest: (sel) => (sel === '.due' ? null : sel === 'a.tile[data-due-go]' ? (go == null ? null : a) : null) };
  return { due, name };
}

console.log('\n— 1. 札を押した時だけ差し替える —');
const T = tile('equip-log.html?view=due');
let r = run({ target: T.due });
t('★札を押すと equip-log.html?view=due を開く（タイルの行き先は止める）', r.prevented && r.href === 'equip-log.html?view=due', r);
r = run({ target: T.name });
t('★札の外（タイルの名前）を押した時は今までどおり（差し替えない）', !r.prevented && r.href === 'index.html', r);
for (const k of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) {
  r = run({ target: T.due, [k]: true });
  t(k + ' を押しながらの時は差し替えない（新しいタブ・窓で今までの行き先）', !r.prevented && r.href === 'index.html', r);
}
r = run({ target: T.due, button: 1 });
t('中ボタンでは差し替えない', !r.prevented && r.href === 'index.html', r);
r = run({ target: T.due, defaultPrevented: true });
t('ほかの処理が先に止めたクリックは触らない', !r.prevented && r.href === 'index.html', r);
r = run({ target: tile(null).due });
t('札の行き先が無いタイル（ほかのタイルの .due）は差し替えない', !r.prevented && r.href === 'index.html', r);

console.log('\n— 2. 行き先の形 —');
for (const bad of ['https://kakuu.example/x.html', '//kakuu.example/x.html', 'javascript:alert(1)', '../x.html', 'Equip.html', 'x.html?a=<b>', '']) {
  r = run({ target: tile(bad).due });
  t('形の合わない行き先（' + (bad || '空') + '）では差し替えない', !r.prevented && r.href === 'index.html', r);
}
r = run({ target: {} });
t('closest の無い所（文字の部品など）を押しても落ちない', !r.prevented && r.href === 'index.html', r);

console.log('\n— 3. メニューの定義と札の付け方 —');
const defLine = INDEX.match(/"dueGo":\s*"([^"]*)"/g) || [];
t('★定義の dueGo は設備・修繕の記録の1つだけで、行き先は equip-log.html?view=due', defLine.length === 1 && /"equip-log\.html\?view=due"/.test(defLine[0]), defLine);
t('dueGo は札（due）があり、形の合う時だけ data-due-go に付ける', /if \(typeof t\.due === 'string' && typeof t\.dueGo === 'string' && \/\^\[a-z0-9-\]\+\\\.html\(\\\?\[a-z0-9=&-\]\+\)\?\$\/\.test\(t\.dueGo\)\) a\.setAttribute\('data-due-go', t\.dueGo\);/.test(INDEX));
t('札の下線は画面だけ（@media screen の中）', /@media screen \{ \.tile\[data-due-go\] \.due \{ text-decoration: underline;/.test(INDEX));

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
