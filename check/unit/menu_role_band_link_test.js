/* メニューの役割の帯の「ログインする」（2026-11-12 商用化の見直し）の試験。index.html の BAND と drawRole を切り出し、架空の document で動かす。
 * 確かめること: 帯の文そのものは変えない（本人承認 2026-10-29）／ログインしていない・確かめられない時だけリンクを足す／
 *   リンクの行き先は login.html?next=index.html／現場の端末ではリンクではなく QR の案内の文（ログインしていない時だけ）／
 *   ログイン中の役割（管理者・事務所・現場・確かめ中）では何も足さない／ログインの画面に現場の端末の QR の案内がある */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let ok = 0, ng = 0;
function t(name, cond, extra){ if(cond){ ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }

const bandSrc = (SRC.match(/  var BAND = \{[\s\S]*?\};\n/) || [''])[0];
const i = SRC.indexOf('  function drawRole(state');
const j = SRC.indexOf('\n  }\n', i);
const drawSrc = i >= 0 && j > i ? SRC.slice(i, j + 4) : '';
t('BAND と drawRole を切り出せる', !!bandSrc && !!drawSrc);

const MENU = fs.readFileSync(path.join(ROOT, 'su-menu.js'), 'utf8');
function run(state, field, name){
  const kids = [];
  const band = { textContent: '', hidden: true, attrs: {},
    setAttribute(k, v){ this.attrs[k] = v; },
    appendChild(n){ kids.push(n); return n; } };
  const document = {
    documentElement: { classList: { contains: (c) => c === 'is-field' && !!field } },
    getElementById: (id) => id === 'roleBand' ? band : null,
    createTextNode: (s) => ({ text: s }),
    createElement: (tag) => ({ tag, href: '', className: '', textContent: '' })
  };
  const win = {};
  const ctx = vm.createContext({ document, window: win, localStorage: { getItem: () => null, setItem(){}, removeItem(){} } });
  ctx.window = ctx;
  if (name !== undefined) vm.runInContext(MENU, ctx);   // 名前を出す場面だけ su-menu.js（SUMenu.bandText）を読む
  vm.runInContext(bandSrc + drawSrc + '\ndrawRole(' + JSON.stringify(state) + (name !== undefined ? ', ' + JSON.stringify(name) : '') + ');', ctx);
  return { band, kids };
}

for (const [st, txt] of [['admin', '管理者としてログイン中'], ['office', '事務所としてログイン中'], ['field', '現場としてログイン中'], ['pending', 'ログインを確かめています…']]) {
  const r = run(st, false);
  t(st + ': 帯の文はそのまま・何も足さない', r.band.textContent === txt && r.kids.length === 0, r);
}
{
  const r = run('none', false);
  const a = r.kids.find((k) => k.tag === 'a');
  t('ログインしていない（事務所PC）: 帯の文はそのまま', r.band.textContent === 'ログインしていません');
  t('ログインしていない（事務所PC）: 「ログインする」のリンクを足す', !!a && a.textContent === 'ログインする');
  t('リンクの行き先はログインの画面（戻り先はメニュー）', !!a && a.href === 'login.html?next=index.html');
}
{
  const r = run('unsure', false);
  t('確かめられない（事務所PC）: リンクを足す', r.kids.some((k) => k.tag === 'a' && k.href === 'login.html?next=index.html'));
}
{
  const r = run('none', true);
  t('ログインしていない（現場の端末）: リンクではなく QR の案内の文', r.kids.length === 1 && !r.kids[0].tag && /端末登録の QR/.test(r.kids[0].text), r.kids);
}
{
  const r = run('unsure', true);
  t('確かめられない（現場の端末）: 何も足さない（ログインの記録はある）', r.kids.length === 0);
}
/* 2026-12-06 本人指示: 表示名があれば「○○でログイン中（役割）」。無い時・形が違う時は今までの文 */
for (const [st, txt] of [['admin', '架空 太郎でログイン中（管理者）'], ['office', '架空 太郎でログイン中（事務所）'], ['field', '架空 太郎でログイン中（現場）']]) {
  const r = run(st, false, '架空 太郎');
  t(st + ': 名前があれば「○○でログイン中（役割）」', r.band.textContent === txt && r.kids.length === 0, r.band.textContent);
}
{
  t('名前が空なら今までの文', run('admin', false, '').band.textContent === '管理者としてログイン中');
  t('名前が空白だけなら今までの文', run('office', false, '   ').band.textContent === '事務所としてログイン中');
  t('名前に改行などが入っていれば今までの文', run('admin', false, 'a\nb').band.textContent === '管理者としてログイン中');
  t('名前が41字なら今までの文', run('admin', false, 'あ'.repeat(41)).band.textContent === '管理者としてログイン中');
  t('名前の前後の空白は除く', run('field', false, ' 架空 ').band.textContent === '架空でログイン中（現場）');
  const r = run('none', false, '架空 太郎');
  t('ログインしていない時は名前を出さない', r.band.textContent === 'ログインしていません');
  t('確かめ中は名前を出さない', run('pending', false, '架空 太郎').band.textContent === 'ログインを確かめています…');
  t('名前は textContent で入れる（タグの形の名前もそのまま文字）', run('admin', false, '<b>x</b>').band.textContent === '<b>x</b>でログイン中（管理者）');
}
{
  t('メニュー: 名前は確かめが ok の時だけ帯に渡す', /drawRole\(kind === 'error' \? 'unsure' : \(role \|\| 'none'\), kind === 'ok' && info \? info\.name : ''\)/.test(SRC));
  t('su-menu.js: 名前を端末に残さない（控えに name を書かない）', !/setItem\([^)]*name/.test(MENU) && /writeCache\(r\.role, r\.config\)/.test(MENU));
}
{
  const r = run('壊れた値', false);
  t('未知の値は「ログインしていません」に倒し、リンクを足す', r.band.textContent === 'ログインしていません' && r.kids.some((k) => k.tag === 'a'));
}
{
  const L = fs.readFileSync(path.join(ROOT, 'login.html'), 'utf8');
  const s = L.slice(L.indexOf('id="v-signedout"'), L.indexOf('</section>', L.indexOf('id="v-signedout"')));
  t('ログインの画面: 現場の端末は端末登録の QR でログインする案内がある', /端末登録の QR/.test(s) && /使える人の管理/.test(s));
}
console.log('\n結果: 成功 ' + ok + ' / 失敗 ' + ng);
process.exit(ng ? 1 : 0);
