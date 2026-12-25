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
/* 偽の部品: .due の札 → a.tile の祖先（2026-12-12 から a.tile で探し、赤の札は data-legal-go を先に見る） */
function tile(go, legalGo) {
  const a = { getAttribute: (k) => (k === 'data-due-go' ? (go == null ? null : go) : k === 'data-legal-go' ? (legalGo == null ? null : legalGo) : null) };
  const mk = (cls) => { const el = { classList: { contains: (c) => c === cls } }; el.closest = (sel) => (sel === '.due' ? el : sel === 'a.tile' ? a : null); return el; };
  const due = mk('due'), legal = mk('legal');
  const name = { closest: (sel) => (sel === '.due' ? null : sel === 'a.tile' ? a : null) };
  return { due, legal, name };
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

console.log('\n— 1b. 赤の札だけの行き先（2026-12-12 本人指示・受診連絡の注意の表の確かめ） —');
const H = tile(null, 'hospital-visit.html?view=table');
r = run({ target: H.legal });
t('★赤の札を押すと data-legal-go（hospital-visit.html?view=table）を開く', r.prevented && r.href === 'hospital-visit.html?view=table', r);
r = run({ target: H.due });
t('★同じタイルの黒の札は今までどおり（札の行き先が無ければタイルの行き先）', !r.prevented && r.href === 'index.html', r);
r = run({ target: tile('equip-log.html?view=due', null).legal });
t('赤の札だけの行き先が無い時は、赤の札も札の行き先（dueGo）を開く', r.prevented && r.href === 'equip-log.html?view=due', r);
for (const bad of ['https://kakuu.example/x.html', 'javascript:alert(1)', '../x.html']) {
  r = run({ target: tile(null, bad).legal });
  t('形の合わない赤の札の行き先（' + bad + '）では差し替えない', !r.prevented && r.href === 'index.html', r);
}

console.log('\n— 2. 行き先の形 —');
for (const bad of ['https://kakuu.example/x.html', '//kakuu.example/x.html', 'javascript:alert(1)', '../x.html', 'Equip.html', 'x.html?a=<b>', '']) {
  r = run({ target: tile(bad).due });
  t('形の合わない行き先（' + (bad || '空') + '）では差し替えない', !r.prevented && r.href === 'index.html', r);
}
r = run({ target: {} });
t('closest の無い所（文字の部品など）を押しても落ちない', !r.prevented && r.href === 'index.html', r);

console.log('\n— 3. メニューの定義と札の付け方 —');
const defLine = INDEX.match(/"dueGo":\s*"([^"]*)"/g) || [];
/* 2026-12-15 本人指示で接続設定の札（直し方の窓）を足した。2026-12-17 本人指示で週間計画俯瞰の受入れ案内の札（全支援 週間俯瞰を開く）を足した。決まった3つだけで、ほかのタイルに広げない */
t('★定義の dueGo は設備・修繕の記録（equip-log.html?view=due）と接続設定（connection-settings.html?view=fix）と週間計画俯瞰（support-overview.html）の3つだけ', defLine.length === 3 && defLine.some((x) => /"support-overview\.html"/.test(x)) && defLine.some((x) => /"equip-log\.html\?view=due"/.test(x)) && defLine.some((x) => /"connection-settings\.html\?view=fix"/.test(x)), defLine);
t('dueGo は札（due）があり、形の合う時だけ data-due-go に付ける', /if \(typeof t\.due === 'string' && typeof t\.dueGo === 'string' && \/\^\[a-z0-9-\]\+\\\.html\(\\\?\[a-z0-9=&-\]\+\)\?\$\/\.test\(t\.dueGo\)\) a\.setAttribute\('data-due-go', t\.dueGo\);/.test(INDEX));
const legalDef = INDEX.match(/"legalGo":\s*"([^"]*)"/g) || [];
t('★定義の legalGo は受診連絡（hospital-visit.html?view=table）と担当者会議の記録（care-meeting.html?view=late・2026-12-12）の2つだけ', legalDef.length === 2 && legalDef.some((x) => /"hospital-visit\.html\?view=table"/.test(x)) && legalDef.some((x) => /"care-meeting\.html\?view=late"/.test(x)), legalDef);
t('legalGo は札（due）があり、形の合う時だけ data-legal-go に付ける', /if \(typeof t\.due === 'string' && typeof t\.legalGo === 'string' && \/\^\[a-z0-9-\]\+\\\.html\(\\\?\[a-z0-9=&-\]\+\)\?\$\/\.test\(t\.legalGo\)\) a\.setAttribute\('data-legal-go', t\.legalGo\);/.test(INDEX));
t('赤の札だけの行き先のある赤の札にも下線（画面だけ）', /@media screen \{[^}]*\.tile\[data-legal-go\] \.due\.legal/.test(INDEX));
t('札の下線は画面だけ（@media screen の中）', /@media screen \{ \.tile\[data-due-go\] \.due \{ text-decoration: underline;/.test(INDEX));

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
