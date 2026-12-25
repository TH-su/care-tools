/* 使い方の頁の「最初の30分で覚える5つ（役割ごと）」（help-start.js・2026-12-09 本人指示）の試験。
 * 確かめること:
 *   A 頁の形: 「はじめて使う時」のすぐ下にある。役割は4つ（介護職・看護職・事務所・管理者）で、どれも手順がちょうど5つ。
 *     どの手順にも架空のデータの画面の絵（help-img/*.webp・公開の許可リストにある・ファイルがある・webp の形）と、その画面の節へのリンク（節がある）。
 *     介護職・看護職の絵は現場の端末で撮った絵（first-*）。事務所向けのアプリ（現場では開けない）を介護職・看護職の手順に入れない。
 *     電話番号・メールアドレスを書かない。「画面ごとの使い方」の形（sec- の節・dl.hs-faq）を使わない＝困りごとの索引に混ざらない
 *   B 純関数: ?start=<役割> は4つの値だけ受ける・控え「役割:番号」は形の合う値だけ・数える印は s30-<役割>（help_note の印の形）・
 *     「最後まで見た」は1〜5を全部見て次へで5へ進んだ時だけ
 *   C 頁の動き（架空の頁で動かす）: ?start= で開く／次へを4回で1回だけ数える／同じ頁で二度は数えない／再読み込みで同じ番号に戻り、数え直さない／
 *     住所で5番目を開いた・控えから5番目に戻っただけでは数えない／決まっていない値・壊れた控えでは何もしない／控えに足すのは日と印と回数だけ
 *   D 管理者の表（help-stats.js）: s30- の回数は探した回数（見つかった・見つからなかった・割合）に混ぜず、役割ごとの表に出す。知らない s30- の印は出さない
 *   E 読み込みと公開: help.html が help-find-calc.js の後に読む・先読みの指示・公開の許可リスト・innerHTML・console を使わない
 * 架空データだけを使う。実行: node check/unit/help_start30_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const H = read('help.html');
const JS = read('help-start.js');
const GI = read('.gitignore');
let ok = 0, ng = 0;
function t(name, cond, info) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const ROLES = ['care', 'nurse', 'office', 'admin'];

console.log('\n— A. 頁の形 —');
const iStart = H.indexOf('aria-labelledby="h-start"'), iFirst = H.indexOf('id="fs-box"'), iToc = H.indexOf('aria-labelledby="h-screens"');
t('「はじめて使う時」のすぐ下（画面ごとの使い方の目次より前）にある', iStart > 0 && iFirst > iStart && iToc > iFirst, [iStart, iFirst, iToc]);
const box = H.slice(iFirst, H.indexOf('\n  </section>', iFirst));
t('見出しは「最初の30分で覚える5つ（役割ごと）」で、焦点を当てられる', /<h2 id="h-first" tabindex="-1">最初の30分で覚える5つ（役割ごと）<\/h2>/.test(box));
/* 事務所向けの画面: 手で書いた一覧に、su-app-gate.js の APPS（現場が既定で開けない）とメニューの定義（officeOnly の印のある入口）から取った画面を足す。
   同じファイルに現場の開ける入口が1つでもあれば（ヒヤリハット＝accident-report.html?view=hiyari）事務所向けにしない */
const OFFICE_SETS = (() => {
  const set = new Set(['resident-master', 'staff-master', 'admission-flow', 'care-meeting', 'training-plan', 'connection-settings', 'equip-log', 'hospital-visit', 'kintai', 'payroll', 'ats', 'accounts', 'app-access', 'menu-settings', 'shadow-check', 'care-schedule', 'moushiokuri-viewer']);
  const fieldOk = new Set(), office = new Set();
  const fileOf = (href) => (/^([a-z0-9-]+)\.html/.exec(href || '') || [])[1];
  for (const m of read('su-app-gate.js').matchAll(/href: '([^']+)'[^}]*def: \{ office: (?:true|false), field: (true|false) \}/g)) {
    const f = fileOf(m[1]); if (!f) continue; (m[2] === 'true' ? fieldOk : office).add(f);
  }
  const mdef = /<script type="application\/json" id="menuDef">([\s\S]*?)<\/script>/.exec(read('index.html'));
  const walk = (o, off) => {
    if (Array.isArray(o)) { o.forEach((x) => walk(x, off)); return; }
    if (!o || typeof o !== 'object') return;
    const here = off || o.officeOnly === true;
    const f = fileOf(o.go || o.href);
    if (f && here) office.add(f);   // メニューで出していても画面の側で止める事務所向けの画面があるので、メニューからは事務所向けだけを取る
    Object.keys(o).forEach((k) => { if (o[k] && typeof o[k] === 'object') walk(o[k], here); });
  };
  try { walk(JSON.parse(mdef[1]), false); } catch (x) { office.add('(メニューの定義を読めない)'); }
  const derived = [...office].filter((f) => !fieldOk.has(f));
  derived.forEach((f) => set.add(f));
  return { all: [...set], derived };
})();
const OFFICE_ONLY = OFFICE_SETS.all;
t('事務所向けの画面の一覧を APPS とメニューの定義からも取れている（現場の開けるヒヤリハットの画面は入れない）', ['resident-master', 'payroll', 'hospital-visit', 'staff-master'].every((f) => OFFICE_SETS.derived.includes(f)) && !OFFICE_SETS.derived.includes('accident-report') && !OFFICE_SETS.derived.includes('(メニューの定義を読めない)'), OFFICE_SETS.derived);
for (const r of ROLES) {
  const a = box.indexOf('id="first-' + r + '"');
  const e = box.indexOf('id="fs-end-' + r + '"', a);
  const part = a > 0 && e > a ? box.slice(a, e) : '';
  const steps = part.split('<li>').slice(1);
  t(r + ': 役割の箱と選ぶボタン（初めは隠す＝部品が動かない時は手順だけが読める）がある', a > 0 && new RegExp('<button type="button" class="fs-rb" id="fs-b-' + r + '" aria-pressed="false" aria-controls="first-' + r + '" hidden>').test(box));
  t(r + ': 手順がちょうど5つ', steps.length === 5, steps.length);
  steps.forEach((li, i) => {
    const num = (/<span class="fs-n">(\d)<\/span>/.exec(li) || [])[1];
    const img = (/<img src="help-img\/([a-z0-9-]+)\.webp"/.exec(li) || [])[1];
    const sec = (/<a href="#(h-[a-z0-9-]+)">/.exec(li) || [])[1];
    const f = img ? path.join(ROOT, 'help-img', img + '.webp') : '';
    let webp = false;
    try { const b = fs.readFileSync(f); webp = b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP'; } catch (x) { webp = false; }
    t(r + ' の ' + (i + 1) + ': 番号・架空のデータの絵（webp）・節へのリンク（節がある）',
      num === String(i + 1) && webp && /alt="[^"]+（架空のデータ）"/.test(li) && /<figcaption>画面の例（架空のデータ）<\/figcaption>/.test(li) && !!sec && H.indexOf('id="' + sec + '"') > 0,
      { num, img, sec, webp });
    if (r === 'care' || r === 'nurse') {
      t(r + ' の ' + (i + 1) + ': 現場の端末で撮った絵（first-*）で、事務所向けの画面へのリンクではない', /^first-/.test(img || '') && OFFICE_ONLY.every((k) => sec !== 'h-' + k), { img, sec });
    }
  });
}
t('使う絵は公開の許可リストに入る（help-img/*.webp）', /^!\/help-img\/\*\.webp$/m.test(GI));
t('電話番号らしい数字の並び・tel:・メールアドレスを書かない', !/\d{2,4}-\d{2,4}-\d{3,4}/.test(box) && !/tel:/.test(box) && !/[\w.+-]+@[\w-]+\.[\w.]+/.test(box));
t('「画面ごとの使い方」の形（sec- の節・dl.hs-faq）を使わない＝困りごとの索引に混ざらない', !/class="cd hs"/.test(box) && !/hs-faq/.test(box) && !/id="sec-/.test(box));
for (const r of ROLES) {
  t(r + ': 本物の頁に、部品が使う箱（ボタン・前へ・次へ・番号・送りの箱・おわりの文）が全部ある', ['fs-b-', 'first-', 'fs-prev-', 'fs-next-', 'fs-pos-', 'fs-nav-', 'fs-end-', 'fs-h-'].every((pre) => box.indexOf('id="' + pre + r + '"') > 0));
}
t('役割のボタンは hidden の時に必ず隠れる（.fs-rb の display に負けない）', /\.fs-rb\[hidden\] \{ display: none; \}/.test(H));
t('介護職・看護職の1番目は、名前のある現場のアカウントの帯の文（○○でログイン中（現場））も書く', (box.match(/「（名前）でログイン中（現場）」/g) || []).length === 2 && /n \+ 'でログイン中（' \+ ROLE_JA\[role\] \+ '）'/.test(read('su-menu.js')));
t('看護職の貼り薬カレンダーの手順は、現場のスマホの手入力（入居者名）で書く（名簿から選ぶとは書かない）', /「入居者名」に名前を手で入れて/.test(box) && !/入居者・「開始日」/.test(box) && /<label for="nm">入居者名/.test(read('patch-calendar.html')));
/* 2026-12-15: かかった時間の区切りも数えるようにしたので、頁の説明もそれを書く（反証レビュー） */
t('最後まで見た回数・かかった時間の区切り・「ここで分からなかった」の回数だけを数えると頁に書いてある', /最後まで見た回数と、最後まで見るのにかかった時間の目安（10分ごとの区切り）と、「ここで分からなかった」を押した回数を数えます/.test(box) && /名前・端末の中身・始めた時刻は数えません/.test(box));
t('部品が動かない時は前へ・次へを出さない（.fs-on の時だけ）', /\.fs-nav \{ display: none; \}/.test(H) && /\.fs-on \.fs-nav \{ display: flex;/.test(H));
t('印刷では役割のボタン・前へ次へ・絵を出さず、隠した手順も全部出す', /@media print \{ \.fs-roles, \.fs-nav, \.fs-fig, \.fs-end \{ display: none !important; \} \.fs-role\[hidden\], \.fs-steps > li\[hidden\] \{ display: block !important; \}/.test(H));

console.log('\n— B. 純関数 —');
const ctxP = { window: undefined };
vm.createContext(ctxP);
vm.runInContext(JS.replace("(typeof window !== 'undefined' ? window : this)", '(this)'), ctxP);
const P = ctxP.HelpStart;
t('部品が読める（document の無い所では純関数だけ）', !!P && typeof P.fromQuery === 'function');
t('?start= は4つの値だけ受ける', ROLES.every((r) => P.fromQuery('?start=' + r) === r) && P.fromQuery('?x=1&start=nurse&y=2') === 'nurse');
t('決まっていない値・壊れた値・タグ入りは受けない', [null, '', '?start=', '?start=Care', '?start=cares', '?start=care%3Cb', '?start=<b>', '?start=admin#x', '?starts=care', '?start=care1'].every((q) => P.fromQuery(q) === null));
t('控えは「役割:番号（1〜5）」の形だけ', JSON.stringify(P.parseView('office:3')) === '{"r":"office","s":3}' && [null, '', 'office:0', 'office:6', 'x:1', 'office:3:1', 'office: 3', '{"r":"care"}'].every((v) => P.parseView(v) === null));
t('数える印は s30-<役割>（help_note の印の形 ^[a-z][a-z0-9-]{0,23}$）', ROLES.every((r) => P.topicOf(r) === 's30-' + r && /^[a-z][a-z0-9-]{0,23}$/.test(P.topicOf(r))) && P.topicOf('x') === null);
const all = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1 };
t('最後まで見た: 1〜5を全部見て次へで5へ進んだ時だけ', P.isDone(all, 5, true) && !P.isDone(all, 5, false) && !P.isDone(all, 4, true) && !P.isDone({ 1: 1, 2: 1, 3: 1, 5: 1 }, 5, true) && !P.isDone(null, 5, true));
const FC = read('help-find-calc.js');
const fcIds = [...FC.matchAll(/id: '([a-z0-9-]+)'/g)].map((m) => m[1]);
t('探す入口の言葉のまとまりの印と重ならない（s30- で始まる印が無い）', fcIds.length > 5 && fcIds.every((x) => !/^s30-/.test(x)), fcIds);

console.log('\n— C. 頁の動き（架空の頁） —');
function mkEl(id) {
  const el = { id, hidden: false, disabled: false, textContent: '', parentNode: null, attrs: {}, listeners: {}, children: [], cls: new Set(),
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
    addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); },
    click() { (this.listeners.click || []).forEach((f) => f({})); },
    appendChild(c) { if (c.parentNode) c.parentNode.children = c.parentNode.children.filter((x) => x !== c); c.parentNode = this; this.children.push(c); return c; },
    focus() { focused.push(this.id); }, scrollIntoView() {},
    classList: { add: (c) => el.cls.add(c), contains: (c) => el.cls.has(c) } };
  return el;
}
let focused = [];
let scrolled = [];
function page(search, store, navType, place) {
  focused = []; scrolled = [];
  const els = {};
  const g = (id) => (els[id] = els[id] || mkEl(id));
  ['fs-box', 'h-first'].forEach(g);
  const lis = {};
  ROLES.forEach((r) => {
    ['fs-b-', 'first-', 'fs-pos-', 'fs-prev-', 'fs-next-', 'fs-end-', 'fs-nav-'].forEach((p) => g(p + r));
    g('fs-b-' + r).hidden = true;
    g('fs-end-' + r).hidden = true;
    lis[r] = [1, 2, 3, 4, 5].map((i) => { const li = mkEl('li-' + r + '-' + i); const txt = mkEl('txt-' + r + '-' + i); const h = mkEl('h-' + r + '-' + i);
      li.querySelector = (s) => (s === '.fs-txt' ? txt : null); txt.h = h; return li; });
    g('first-' + r).querySelectorAll = () => lis[r];
  });
  const ls = Object.assign({}, store || {});
  const localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
  const document = { readyState: 'complete', getElementById: (id) => els[id] || null,
    querySelector: (s) => { const m = /#first-([a-z]+) ol\.fs-steps > li:not\(\[hidden\]\) \.fs-h/.exec(s); if (!m) return null; const li = lis[m[1]].find((x) => !x.hidden); return li ? li.querySelector('.fs-txt').h : null; },
    addEventListener() {} };
  els['fs-box'].contains = (x) => x === els['fs-box'];
  document.documentElement = { contains: () => true };
  if (place) {   // 先に別の節へ移っていた時（?sec= など）: 焦点のある見出しの位置は、隠した手順の箱の数だけ上へずれる
    const target = mkEl('target');
    target.getBoundingClientRect = () => ({ top: place - 3000 * ROLES.filter((r) => els['first-' + r].hidden).length });
    document.activeElement = target;
  }
  const performance = { getEntriesByType: () => [{ type: navType || 'navigate' }] };
  const ctx = { document, localStorage, location: { search }, performance, scrollY: place ? 9000 : 0, scrollBy: (x, y) => scrolled.push(y), Date, JSON, Math, Object, Number, String };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(FC, ctx);
  vm.runInContext(JS, ctx);
  return { els, lis, ls, ctx, visible: (r) => lis[r].findIndex((x) => !x.hidden) + 1 };
}
const qOf = (ls) => JSON.parse(ls.su_help_q || '{}');
const sumS30 = (ls, r) => Object.keys(qOf(ls)).filter((k) => k.endsWith('|hit|s30-' + r)).reduce((a, k) => a + qOf(ls)[k], 0);

let p = page('', {});
t('役割をまだ選んでいない時は、4つのボタンだけを出し、手順の箱を隠す', ROLES.every((r) => p.els['fs-b-' + r].hidden === false && p.els['first-' + r].hidden === true) && p.els['fs-box'].cls.has('fs-on'));
p.els['fs-b-office'].click();
t('役割を押すとその役割の1番目だけを出し、ボタンを押した形にする', p.visible('office') === 1 && p.lis.office.filter((x) => !x.hidden).length === 1 && p.els['first-office'].hidden === false && p.els['first-care'].hidden === true
  && p.els['fs-b-office'].attrs['aria-pressed'] === 'true' && p.els['fs-b-care'].attrs['aria-pressed'] === 'false' && p.els['fs-pos-office'].textContent === '1 / 5');
t('前へ・次へは今の手順の文の下へ移る', p.els['fs-nav-office'].parentNode && p.els['fs-nav-office'].parentNode.id === 'txt-office-1');
t('1番目では前へを押せない・5番目までは「おわり」の文を出さない', p.els['fs-prev-office'].disabled === true && p.els['fs-end-office'].hidden === true);

p = page('?start=care', {});
t('?start=care で介護職の1番目を開き、見出しへ焦点を移す', p.visible('care') === 1 && p.els['first-care'].hidden === false && focused.indexOf('h-first') >= 0);
t('開いただけでは数えない', !p.ls.su_help_q);
for (let i = 0; i < 3; i++) p.els['fs-next-care'].click();
t('4番目まででは数えない', p.visible('care') === 4 && !p.ls.su_help_q);
p.els['fs-next-care'].click();
t('次へで5番目へ進むと1回数える（印 s30-care）', p.visible('care') === 5 && sumS30(p.ls, 'care') === 1, p.ls.su_help_q);
t('5番目では次へを隠し、「おわり」の文を出す', p.els['fs-next-care'].hidden === true && p.els['fs-end-care'].hidden === false && p.els['fs-pos-care'].textContent === '5 / 5');
/* 2026-12-15 本人指示: 最後まで見た時に、かかった時間の区切り（s30m-<役割>-<区切り>）も1回足すようにしたので、その印も受ける */
t('控えに足すのは「日|hit|s30-care」と「日|hit|s30m-care-<区切り>」と回数だけ（時刻は持たない）', Object.keys(qOf(p.ls)).every((k) => /^\d{4}-\d{2}-\d{2}\|hit\|(s30-care|s30m-care-(u10|u20|u30|u45|u60|o60))$/.test(k)) &&
  Object.keys(qOf(p.ls)).filter((k) => /\|s30m-/.test(k)).length === 1 && Object.values(qOf(p.ls)).every((n) => n === 1), qOf(p.ls));
p.els['fs-prev-care'].click(); p.els['fs-next-care'].click();
t('同じ頁で戻ってもう一度5番目へ進んでも、二度は数えない', sumS30(p.ls, 'care') === 1);
t('今いる役割と番号を控える（役割:番号だけ）', p.ls.su_help_start === 'care:5');
const kept = Object.assign({}, p.ls);
p = page('?start=care', Object.assign({}, kept), 'navigate');
t('新しく開いた時（共有のスマホで次の人が QR を読んだ時）は、控えが5番目でも1番目から', p.visible('care') === 1 && sumS30(p.ls, 'care') === 1);
p = page('?start=care', kept, 'reload');
t('再読み込み（同じ住所）で5番目に戻り、数え直さない', p.visible('care') === 5 && sumS30(p.ls, 'care') === 1);
p.els['fs-prev-care'].click(); p.els['fs-next-care'].click();
t('戻した位置から1つ戻して進んでも、1〜5を全部見ていないので数えない', sumS30(p.ls, 'care') === 1);
{ /* 反証レビュー 2026-12-15: 途中で再読み込みした後に前へで1まで戻って5まで進んだ時は、最後まで見たとは数えても、時間は測り直さない（短く出さない） */
  const q0 = page('?start=care', { su_help_start: 'care:3' }, 'reload');
  q0.els['fs-prev-care'].click(); q0.els['fs-prev-care'].click();
  for (let i = 0; i < 4; i++) q0.els['fs-next-care'].click();
  t('再読み込みの後に前へで1へ戻った時は時間を測らない（s30-care は数えても s30m- は足さない）', sumS30(q0.ls, 'care') === 1 && !Object.keys(qOf(q0.ls)).some((k) => /\|s30m-/.test(k)), qOf(q0.ls));
  const q1 = page('', {}, 'navigate');
  q1.els['fs-b-office'].click(); for (let i = 0; i < 4; i++) q1.els['fs-next-office'].click();
  t('役割のボタンから1〜5を見た時は時間の区切りを1回足す', Object.keys(qOf(q1.ls)).filter((k) => /\|hit\|s30m-office-u10$/.test(k)).length === 1, qOf(q1.ls));
}
p = page('', { su_help_start: 'nurse:5' }, 'reload');
t('住所の無い時の再読み込みは控えの役割と番号に戻す（数えない）', p.visible('nurse') === 5 && !p.ls.su_help_q);
p = page('', { su_help_start: 'nurse:3' }, 'back_forward');
t('戻る・進むで開き直した時も控えの番号に戻す', p.visible('nurse') === 3);
p = page('', { su_help_start: 'nurse:5' }, 'navigate');
t('メニューなどから新しく開いた時は控えに戻さず、役割のボタンだけを出す（共有のスマホで前の人の続きから始めない）', ROLES.every((r) => p.els['first-' + r].hidden === true && p.els['fs-b-' + r].hidden === false));
p = page('?start=care', { su_help_start: 'care:3' }, 'back_forward');
t('?start= でも戻る・進むなら控えの番号に戻す', p.visible('care') === 3);
p = page('?start=admin', { su_help_start: 'nurse:3' });
t('住所の役割が先（控えの役割が違えば1番目から）', p.visible('admin') === 1 && p.els['first-nurse'].hidden === true);
p = page('?start=<b>', { su_help_start: 'garbage' });
t('決まっていない値・壊れた控えでは何も開かない（値を画面に書かない）', ROLES.every((r) => p.els['first-' + r].hidden === true) && ROLES.every((r) => p.els['fs-pos-' + r].textContent === ''));
p = page('?sec=kintai-clock', {}, 'navigate', 393);
t('先に別の節へ移っていた時は、手順の箱を縮めてずれた分だけ戻す（見出しが画面の同じ位置に残る）', scrolled.length === 1 && scrolled[0] === -12000, scrolled);
p = page('?start=care', {}, 'navigate', 393);
t('?start= の時は位置を戻さない（最初の30分の見出しへ移る）', scrolled.length === 0 && focused.indexOf('h-first') >= 0, scrolled);
p = page('', { su_help_q: JSON.stringify({ '2000-01-01|hit|save': 3, '9999-12-31|hit|save': 1 }) });
p.els['fs-b-admin'].click(); for (let i = 0; i < 4; i++) p.els['fs-next-admin'].click();
t('数える時は控えの古い日・先の日の組を落とし（help-find-calc と同じ規則）、s30-admin を足す', sumS30(p.ls, 'admin') === 1 && !('2000-01-01|hit|save' in qOf(p.ls)) && !('9999-12-31|hit|save' in qOf(p.ls)));
p = page('?start=office', {});
p.els['fs-next-office'].click(); p.els['fs-b-nurse'].click(); for (let i = 0; i < 4; i++) p.els['fs-next-nurse'].click();
t('別の役割へ移った時は、その役割の1〜5を見た時だけ数える（office は数えない）', sumS30(p.ls, 'nurse') === 1 && sumS30(p.ls, 'office') === 0);

console.log('\n— D. 管理者の表（help-stats.js） —');
const ctxS = { window: {}, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} } };
ctxS.window.HelpFindCalc = { topicById: (x) => (x === 'save' ? { label: '保存' } : null) };
vm.createContext(ctxS);
vm.runInContext(read('help-stats.js'), ctxS);
const v = ctxS.window.HelpStats.shape({ ok: true, days: 30, from: '2026-11-10', to: '2026-12-09', rows: [
  { kind: 'hit', topic: 'save', n: 4 }, { kind: 'miss', topic: '-', n: 1 }, { kind: 'hit', topic: 's30-care', n: 3 }, { kind: 'hit', topic: 's30-admin', n: 2 }, { kind: 'hit', topic: 's30-bogus', n: 9 }] });
t('s30- の回数は探した回数に混ぜない（見つかった4・見つからなかった1・割合20%）', v && v.hitN === 4 && v.miss === 1 && v.all === 5 && v.missRate === 20 && v.hits.length === 1, v && { hitN: v.hitN, all: v.all, hits: v.hits.length });
t('役割ごとの表に出す（0回の役割も出す・知らない s30- の印は出さない）', v && JSON.stringify(v.first) === JSON.stringify([{ role: '介護職', n: 3 }, { role: '看護職', n: 0 }, { role: '事務所', n: 0 }, { role: '管理者', n: 2 }]) && v.firstN === 5, v && v.first);
t('表を描く: 読めた時の描き方（render）から役割ごとの表（renderFirst）を呼び、見出しに合わせた回数を出す', /function render\([\s\S]*?renderFirst\(v\);/.test(read('help-stats.js')) && /合わせて ' \+ v\.firstN \+ '回）'/.test(read('help-stats.js')) && /x\.n \+ '回'/.test(read('help-stats.js')));
{ /* かかった時間（2026-12-15 本人指示）: s30m- は探した回数に混ぜず、役割×区切りの表にする */
  { const b = {}; vm.runInNewContext(read('help-start.js'), b); ctxS.window.HelpStart = b.HelpStart; }
  const vt = ctxS.window.HelpStats.shape({ ok: true, days: 7, from: '2026-12-09', to: '2026-12-15', rows: [
    { kind: 'hit', topic: 'save', n: 4 }, { kind: 'hit', topic: 's30m-care-u30', n: 2 }, { kind: 'hit', topic: 's30m-nurse-o60', n: 1 }] });
  t('かかった時間の印は探した回数に混ぜない', vt && vt.hitN === 4 && vt.hits.length === 1, vt && { hitN: vt.hitN, hits: vt.hits });
  t('かかった時間を役割×区切りの表に出す（描き方から呼ぶ）', vt && vt.time && vt.time.care.u30 === 2 && vt.time.nurse.o60 === 1 && /renderStuck\(v\);\s*renderTime\(v\);/.test(read('help-stats.js')), vt && vt.time);
  const sc = read('shadow-check.html');
  t('写しの見比べに通してもらう日の1行のボタン（始める前・終わった後）と出す所がある（終わった後は初めは押せない）', /id="b-hfs-day0"/.test(sc) && /<button type="button" class="btn" id="b-hfs-day1" disabled>/.test(sc) && /id="hfs-day-out"/.test(sc));
  t('始める前の数は画面のメモリだけに控える（端末に残さない）', !/localStorage|sessionStorage/.test(read('help-stats.js')));
}
t('写しの見比べの画面は新しい版の help-stats.js を読み、説明に最後まで見た回数を書く', /help-stats\.js\?v=2026-12-15/.test(read('shadow-check.html')) && /最初の30分で覚える5つ」を最後まで見た回数/.test(read('shadow-check.html')));

console.log('\n— E. 読み込みと公開 —');
const iCalc = H.indexOf('<script src="help-find-calc.js'), iMe = H.indexOf('<script src="help-start.js');
t('help.html が help-find-calc.js の後に help-start.js を読む', iCalc > 0 && iMe > iCalc);
t('先読みの指示にも同じ版がある', /<link rel="preload" as="script" href="help-start\.js\?v=([\d.-]+)">/.test(H) && (/help-start\.js\?v=([\d.-]+)/.exec(H.slice(iMe)) || [])[1] === (/href="help-start\.js\?v=([\d.-]+)"/.exec(H) || [])[1]);
t('公開の許可リストに help-start.js とこの試験がある', /^!\/help-start\.js$/m.test(GI) && /^!\/check\/unit\/\*\.js$/m.test(GI));
t('innerHTML・console・住所への書き込みを使わない', !/innerHTML|console\.|history\.(push|replace)State|location\.(href|hash)\s*=/.test(JS));
const setKeys = [...JS.matchAll(/setItem\(\s*([^,)]+)/g)].map((m) => m[1].trim());
t('端末に残す鍵は su_help_start（役割:番号）と su_help_q だけ', setKeys.length >= 2 && setKeys.every((k) => k === 'VKEY' || k === 'QKEY') && !/sessionStorage|indexedDB|document\.cookie/.test(JS) && /VKEY = 'su_help_start'/.test(JS) && /QKEY = 'su_help_q'/.test(JS));

console.log('\n結果: 成功 ' + ok + ' / 失敗 ' + ng);
process.exit(ng ? 1 : 0);
