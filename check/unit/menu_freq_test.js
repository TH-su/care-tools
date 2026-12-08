/* メニューの「よく使う」の段（2026-12-08 本人指示）の試験
   実行: node check/unit/menu_freq_test.js
   守ること:
     1 数え方（su-menu.js の bumpFreq・cleanFreq）
       - 端末に書くのは鍵 su_menu_freq の { v:1, r:{ admin|office|field: { ボタンの鍵: 回数 } } } だけ（中身なし＝氏名・時刻を持たない）
       - 役割が admin・office・field の時だけ数える（ログインしていない・確かめ中は数えない）。鍵の形が違う・予約の鍵は数えない
       - 壊れた控えは空として読む。覚えるボタンは役割ごとに80まで（今押したボタンは残す）。回数の上限を超えそうなら半分にして順位を保つ
       - 保存領域が使えない端末でも例外を外に出さない
     2 上位6つの選び方（freqPick）
       - 回数の多い順・同数は画面の並び順・回数0は入れない・使い方・困った時の区分は入れない・同じ鍵は1つ
       - 事務所専用の区分の中のボタンは写しにも事務所専用の印を付ける。現場端末では事務所専用を選ばない。写しに newrow を付けない
       - 画面に出す形（役割の決まり・非表示・施設のアプリを当てた後）から選ぶ＝隠したボタンは出ない
     3 管理者の切り替え（freqOn・予約の鍵 '#freq'）
       - 設定が無い時は役割が分かれば出す。hide[役割] に '#freq' があればその役割は出さない（固定の並び）
       - 予約の鍵はリンク先になり得ず（tileHrefOk が断る）、既定のどのボタンにも当たらない。clean は残し、arrange はボタンを隠さない
     4 メニューの画面（index.html の組み立て）
       - 段は先頭に「よく使う」として出し、下の区分の並びは変えない（写しを足すだけ）
       - ログインしていない・固定の並びの役割では出さない。タイルを押すとその鍵で1回数える（写しも同じ鍵）
     5 メニューの設定（menu-settings.js）
       - 役割ごとのチェックを外すと hide[役割] に '#freq' を書き、付け直すと消える。ほかの変更だけ保存しても '#freq' は残る
     6 送らないこと
       - 鍵 su_menu_freq を書く・読む所は su-menu.js の数える関数だけ。数える所に通信の呼び出しが無い。ほかの部品はこの鍵を読まない
   画面のコードは書き換えず、そのまま読み込んで小さな DOM と偽のログイン・データベースで動かす（通信しない・架空の設定だけ）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const MENU_SRC = read('su-menu.js');
const INDEX = read('index.html');
const MS_JS = read('menu-settings.js');
const MS_HTML = read('menu-settings.html');
const DEF_JSON = INDEX.slice(INDEX.indexOf('>', INDEX.indexOf('id="menuDef"')) + 1, INDEX.indexOf('</script>', INDEX.indexOf('id="menuDef"')));
const DEF = JSON.parse(DEF_JSON);

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}

function makeStore(init, broken) {
  const m = Object.assign({}, init || {});
  return {
    m,
    getItem(k) { if (broken) throw new Error('使えない'); return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { if (broken) throw new Error('使えない'); m[k] = String(v); },
    removeItem(k) { if (broken) throw new Error('使えない'); delete m[k]; },
    key(i) { return Object.keys(m)[i] || null; },
    get length() { return Object.keys(m).length; }
  };
}
function loadMenu(store) {
  const ls = store || makeStore();
  const win = { localStorage: ls };
  const ctx = { window: win, localStorage: ls, document: { readyState: 'loading', getElementsByTagName: () => [] }, JSON, Promise, setTimeout };
  vm.createContext(ctx);
  vm.runInContext(MENU_SRC, ctx);
  return { M: win.SUMenu, ls };
}

console.log('\n— 1. 数え方 —');
{
  const { M, ls } = loadMenu();
  t('1a 役割が分かっている時だけ数える', M.bumpFreq('admin', 'shift-app.html') && M.bumpFreq('admin', 'shift-app.html') && M.bumpFreq('office', 'facesheet.html')
    && !M.bumpFreq(null, 'shift-app.html') && !M.bumpFreq('pending', 'shift-app.html') && !M.bumpFreq('none', 'shift-app.html'), ls.m);
  const raw = JSON.parse(ls.m.su_menu_freq);
  t('1b 書くのは su_menu_freq の1つの鍵だけで、中身は役割 → ボタンの鍵 → 回数だけ', Object.keys(ls.m).join() === 'su_menu_freq'
    && JSON.stringify(raw) === JSON.stringify({ v: 1, r: { admin: { 'shift-app.html': 2 }, office: { 'facesheet.html': 1 }, field: {} } }), raw);
  t('1c 鍵の形が違う・予約の鍵（#freq）・文字でない鍵は数えない', !M.bumpFreq('admin', 'javascript:alert(1) x') && !M.bumpFreq('admin', '#freq') && !M.bumpFreq('admin', 12) && !M.bumpFreq('admin', ''), ls.m);
  t('1d 読み出しは同じ形', JSON.stringify(M.readFreq()) === JSON.stringify(raw), M.readFreq());
}
{
  const C = loadMenu().M.cleanFreq;
  const empty = JSON.stringify({ v: 1, r: { admin: {}, office: {}, field: {} } });
  t('1e 壊れた控えは空として読む（null・版違い・配列・r が無い）', [null, 'x', [], { v: 2, r: {} }, { v: 1 }, { v: 1, r: [] }].every(x => JSON.stringify(C(x)) === empty), '');
  const c = C({ v: 1, r: { admin: { 'a.html': 3, 'b.html': 1.5, 'c.html': -1, 'd.html': '4', '#freq': 9, 'e f': 2, 'g.html': 100001 }, boss: { 'a.html': 1 }, field: 'x' } });
  t('1f 整数で1以上・上限以下の回数と形の合う鍵だけ残す。知らない役割は捨てる', JSON.stringify(c) === JSON.stringify({ v: 1, r: { admin: { 'a.html': 3 }, office: {}, field: {} } }), c);
  const many = {}; for (let i = 0; i < 100; i++) many['p' + i + '.html'] = i + 1;
  const cm = C({ v: 1, r: { office: many } });
  t('1g 覚えるボタンは役割ごとに80まで（回数の多い方を残す）', Object.keys(cm.r.office).length === 80 && cm.r.office['p99.html'] === 100 && !('p0.html' in cm.r.office), Object.keys(cm.r.office).length);
}
{
  const many = {}; for (let i = 0; i < 80; i++) many['p' + i + '.html'] = 5;
  const { M, ls } = loadMenu(makeStore({ su_menu_freq: JSON.stringify({ v: 1, r: { admin: many } }) }));
  M.bumpFreq('admin', 'new.html');
  const a = JSON.parse(ls.m.su_menu_freq).r.admin;
  t('1h 81個目を押すと、今押したボタンを残してほかの少ない方を1つ捨てる', Object.keys(a).length === 80 && a['new.html'] === 1, Object.keys(a).length);
}
{
  const { M, ls } = loadMenu(makeStore({ su_menu_freq: JSON.stringify({ v: 1, r: { field: { 'a.html': 100000, 'b.html': 60000, 'c.html': 1 } } }) }));
  M.bumpFreq('field', 'a.html');
  const f = JSON.parse(ls.m.su_menu_freq).r.field;
  t('1i 回数の上限を超えそうな時は全部を半分にし、順位を保つ（1は1のまま）', f['a.html'] === 50001 && f['b.html'] === 30000 && f['c.html'] === 1, f);
}
{
  const { M } = loadMenu(makeStore({}, true));
  let threw = false, r1, r2;
  try { r1 = M.bumpFreq('admin', 'a.html'); r2 = M.readFreq(); } catch (e) { threw = true; }
  t('1j 保存領域が使えない端末でも例外を出さない（数えない・空を読む）', !threw && r1 === false && JSON.stringify(r2.r.admin) === '{}', [threw, r1]);
}

console.log('\n— 2. 上位6つの選び方 —');
const M0 = loadMenu().M;
{
  const view = { sections: [
    { id: 's1', tiles: [{ href: 'a.html', newrow: true }, { href: 'b.html' }, { href: 'c.html' }] },
    { id: 's2', officeOnly: true, tiles: [{ href: 'd.html' }, { href: 'e.html', officeOnly: true }] },
    { id: 's3', tiles: [{ href: 'f.html' }, { href: 'g.html' }, { href: 'h.html' }, { href: 'a.html' }] },
    { id: 'sec-help', tiles: [{ href: 'help.html' }, { href: 'q.html' }] }
  ] };
  const counts = { 'a.html': 5, 'b.html': 2, 'c.html': 2, 'd.html': 9, 'e.html': 1, 'f.html': 0, 'g.html': 3, 'h.html': 2, 'help.html': 99, 'q.html': 50, 'z.html': 70 };
  const p = M0.freqPick(view, counts, 6, false);
  t('2a 回数の多い順・同数は画面の並び順・6つまで', p.map(x => x.href).join() === 'd.html,a.html,g.html,b.html,c.html,h.html', p.map(x => x.href));
  t('2b 回数0・画面に無いボタン・使い方・困った時の区分は入れない。同じ鍵は1つ', !p.some(x => /^(f|z|q|help)\.html$/.test(x.href)) && new Set(p.map(x => x.href)).size === p.length, p);
  t('2c 事務所専用の区分の中のボタンは写しに事務所専用の印が付く', p[0].officeOnly === true && !p[1].officeOnly, p[0]);
  t('2d2 写しに元の区分の id（srcSec）が付く', p[0].srcSec === 's2' && p[1].srcSec === 's1', [p[0].srcSec, p[1].srcSec]);
  t('2d 写しに newrow は付かない・元の定義は書き換えない', !('newrow' in p[1]) && view.sections[0].tiles[0].newrow === true && !('officeOnly' in view.sections[1].tiles[0]), p[1]);
  const pf = M0.freqPick(view, counts, 6, true);
  t('2e 現場端末では事務所専用（ボタン・区分）を選ばない', pf.map(x => x.href).join() === 'a.html,g.html,b.html,c.html,h.html', pf.map(x => x.href));
  t('2f 回数が1つも無い・形が違う時は空', M0.freqPick(view, {}, 6, false).length === 0 && M0.freqPick(null, counts).length === 0 && M0.freqPick(view, null).length === 0, '');
  t('2g n を渡さない時は6つ', M0.freqPick(view, counts).length === 6 && M0.FREQ_N === 6, '');
}
{
  // 画面に出す形（view）を通した後から選ぶ＝管理者が隠したボタン・役割の決まりで出ないボタンは選ばない
  const hidden = DEF.sections.find(s => s.id !== 'sec-help' && s.tiles.length > 1).tiles[0].href;
  const adm = DEF.sections.reduce((a, s) => a.concat(s.tiles.filter(x => x.adminOnly).map(x => x.href)), [])[0];
  const counts = {}; counts[hidden] = 9; if (adm) counts[adm] = 8;
  const v = M0.view(DEF, { ver: 1, hide: { office: [hidden] } }, 'office', null);
  const p = M0.freqPick(v, counts, 6, false);
  t('2h 管理者が隠したボタン・管理者専用（事務所の役割）は選ばない', !p.some(x => x.href === hidden || x.href === adm), p.map(x => x.href));
}

console.log('\n— 3. 管理者の切り替え —');
{
  const OFF = M0.FREQ_OFF;
  t('3a 設定が無い時は役割が分かれば出す。ログインしていない・確かめ中は出さない', M0.freqOn(null, 'admin') && M0.freqOn(null, 'office') && M0.freqOn(null, 'field')
    && !M0.freqOn(null, null) && !M0.freqOn(null, 'pending'), '');
  const cfg = { ver: 1, hide: { office: [OFF, 'shift-app.html'] } };
  t('3b hide[役割] に予約の鍵があるとその役割だけ出さない（固定の並び）', !M0.freqOn(cfg, 'office') && M0.freqOn(cfg, 'admin') && M0.freqOn(cfg, 'field'), '');
  t('3c 壊れた設定は設定なしとして出す', M0.freqOn({ ver: 2, hide: { office: [OFF] } }, 'office') && M0.freqOn('x', 'admin'), '');
  const allHref = []; DEF.sections.forEach(s => s.tiles.forEach(x => { allHref.push(x.href); if (x.go) allHref.push(x.go); }));
  t('3d 予約の鍵はリンク先になり得ず（tileHrefOk が断る）、既定のどのボタンにも当たらない', OFF === '#freq' && !M0.tileHrefOk(OFF) && allHref.indexOf(OFF) < 0, OFF);
  t('3e clean は予約の鍵を残す（共通 DB の hide の鍵の形にも合う）', M0.clean(cfg).hide.office.indexOf(OFF) >= 0 && /^[A-Za-z0-9_.:\/?=&#%~-]{1,200}$/.test(OFF), M0.clean(cfg).hide);
  const a = M0.arrange(DEF, { ver: 1, hide: { office: [OFF] } }, 'office');
  const n = v => v.sections.reduce((k, s) => k + s.tiles.length, 0);
  t('3f 予約の鍵だけの非表示はボタンを1つも隠さない', n(a) === n(DEF), [n(a), n(DEF)]);
}

console.log('\n— 4. メニューの画面の組み立て —');
const defEnd = INDEX.indexOf('</script>', INDEX.indexOf('id="menuDef"'));
const sStart = INDEX.indexOf('<script>', defEnd) + '<script>'.length;
const BUILD = INDEX.slice(sStart, INDEX.indexOf('</script>', sStart));
function makeEl(tag) {
  const e = { tagName: tag.toUpperCase(), className: '', attrs: {}, children: [], parentNode: null, _text: '', id: '', listeners: {},
    classList: { contains: () => false, add() {}, remove() {}, toggle() {} },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertBefore(c, ref) { c.parentNode = this; const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    get firstChild() { return this.children[0] || null; },
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    closest(sel) { let n = this; while (n) { if (sel === 'a.tile' && n.tagName === 'A' && /\btile\b/.test(n.className)) return n; if (sel === '[data-office-only]' && n.attrs && 'data-office-only' in n.attrs) return n; n = n.parentNode; } return null; },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = n => { for (const c of n.children || []) { if (sel.indexOf('a.tile') === 0 && c.tagName === 'A' && /\btile\b/.test(c.className) && (sel === 'a.tile' || ('data-due' in c.attrs))) out.push(c); walk(c); } };
      walk(this); return out;
    }
  };
  return e;
}
function runIndex(opt) {
  const store = makeStore(opt.store);
  if (opt.login) store.m['sb-xxx-auth-token'] = '{}';
  if (opt.cache) store.m.su_menu_v1 = JSON.stringify(opt.cache);
  const { M } = loadMenu(store);
  M.startSync = function () {};   // 通信しない
  const main = makeEl('main');
  const html = makeEl('html');
  html.classList.contains = c => c === 'is-field' && !!opt.field;
  const doc = {
    documentElement: html, readyState: 'complete',
    getElementById: id => (id === 'menu' ? main : id === 'menuDef' ? { textContent: DEF_JSON } : null),
    querySelector: () => null, querySelectorAll: () => [],
    createElement: makeEl, createTextNode: s => ({ textContent: String(s), children: [] }),
    addEventListener() {}
  };
  const win = { SUMenu: M, localStorage: store, addEventListener() {}, SUErrors: { report() {}, note() {} }, SUItomari: { familyOf: () => 2 } };
  const box = { document: doc, window: win, localStorage: store, SUMenu: M, SUErrors: win.SUErrors, SUItomari: win.SUItomari, JSON, Array, String, Object, Error, Math, Date, setTimeout };
  vm.createContext(box);
  vm.runInContext(BUILD, box);
  const secs = main.children.filter(c => c.tagName === 'SECTION');
  const tilesOf = s => { const o = []; const w = n => { for (const c of n.children || []) { if (c.tagName === 'A' && /\btile\b/.test(c.className)) o.push(c); w(c); } }; w(s); return o; };
  return { main, secs, tilesOf, store, M };
}
{
  const counts = { 'shift-app.html': 4, 'facesheet.html': 7, 'help.html': 30 };
  const base = runIndex({ login: true, cache: { role: 'admin', config: null } });
  const r = runIndex({ login: true, cache: { role: 'admin', config: null }, store: { su_menu_freq: JSON.stringify({ v: 1, r: { admin: counts } }) } });
  const first = r.secs[0];
  const fhrefs = r.tilesOf(first).map(a => a.getAttribute('data-key') || a.getAttribute('href'));
  t('4a 先頭に「よく使う」の段（id sec-freq）が出て、回数の多い順に並ぶ', first.attrs['aria-labelledby'] === 'sec-freq' && /よく使う/.test(first.textContent) && fhrefs.join() === 'facesheet.html,shift-app.html', [first.attrs, fhrefs]);
  const rest = r.secs.slice(1).map(s => r.tilesOf(s).map(a => a.getAttribute('href')).join('|')).join('/');
  const was = base.secs.map(s => base.tilesOf(s).map(a => a.getAttribute('href')).join('|')).join('/');
  t('4b 下の区分の並びは変えない（写しを足すだけ）', rest === was && base.secs.every(s => s.attrs['aria-labelledby'] !== 'sec-freq'), '');
  const off = runIndex({ login: true, cache: { role: 'admin', config: { ver: 1, hide: { admin: ['#freq'] } } }, store: { su_menu_freq: JSON.stringify({ v: 1, r: { admin: counts } }) } });
  {
    const SET = DEF.sections.find(s => s.id === 'sec-setup');
    const sh = SET && SET.tiles.find(x => !x.officeOnly && !x.adminOnly && !SET.officeOnly) || (SET && SET.tiles[0]);
    const c2 = {}; c2[sh.href] = 5; c2['weight-record.html'] = 4;
    const rr = runIndex({ login: true, cache: { role: 'admin', config: null }, store: { su_menu_freq: JSON.stringify({ v: 1, r: { admin: c2 } }) } });
    const ft = rr.tilesOf(rr.secs[0]);
    const setT = ft.find(a => a.getAttribute('href') === sh.href);
    const wT = ft.find(a => a.getAttribute('href') === 'weight-record.html');
    t('4b2 設定の区分のボタンの写しは絵の地を無地のまま（data-fam を付けない）・業務のボタンの写しには付く', setT && !('data-fam' in setT.attrs) && wT && wT.attrs['data-fam'] === '2', [setT && setT.attrs, wT && wT.attrs]);
  }
  t('4c 管理者が固定の並びにした役割では出さない', off.secs[0].attrs['aria-labelledby'] !== 'sec-freq', off.secs[0].attrs);
  const out = runIndex({ store: { su_menu_freq: JSON.stringify({ v: 1, r: { admin: counts } }) } });
  t('4d ログインしていない端末では出さない', out.secs[0].attrs['aria-labelledby'] !== 'sec-freq', out.secs[0].attrs);
  const oth = runIndex({ login: true, cache: { role: 'office', config: null }, store: { su_menu_freq: JSON.stringify({ v: 1, r: { admin: counts } }) } });
  t('4e ほかの役割の回数は使わない（事務所でログインした時に管理者の回数で出さない）', oth.secs[0].attrs['aria-labelledby'] !== 'sec-freq', oth.secs[0].attrs);
  // 押すと数える
  const click = (rr, a) => (rr.main.listeners.click || []).forEach(fn => fn({ target: a }));
  const fs1 = r.tilesOf(first)[0];
  click(r, fs1);
  const lower = r.secs.slice(1).map(s => r.tilesOf(s)).flat().find(a => a.getAttribute('href') === 'shift-app.html');
  click(r, lower);
  const after = JSON.parse(r.store.m.su_menu_freq).r.admin;
  t('4f タイルを押すとその鍵で1回数える（よく使うの写しも下の区分のボタンも同じ鍵）', after['facesheet.html'] === 8 && after['shift-app.html'] === 5, after);
  const nowr = runIndex({ store: {} });
  const a0 = nowr.tilesOf(nowr.secs[0])[0];
  click(nowr, a0);
  t('4g ログインしていない端末では押しても数えない（端末に何も書かない）', !('su_menu_freq' in nowr.store.m), nowr.store.m);
}
{
  // 現場端末: 事務所専用は選ばず、写しの印も付く
  const offHref = []; DEF.sections.forEach(s => s.tiles.forEach(x => { if (x.officeOnly || s.officeOnly) offHref.push(x.href); }));
  const counts = {}; offHref.forEach((h, i) => { counts[h] = 50 + i; }); counts['weight-record.html'] = 3;
  const r = runIndex({ field: true, login: true, cache: { role: 'admin', config: null }, store: { su_menu_freq: JSON.stringify({ v: 1, r: { admin: counts } }) } });
  const fh = r.secs[0].attrs['aria-labelledby'] === 'sec-freq' ? r.tilesOf(r.secs[0]).map(a => a.getAttribute('href')) : [];
  t('4h 現場端末では事務所専用のボタンを「よく使う」に出さない', offHref.length > 0 && fh.join() === 'weight-record.html', fh);
  const r2 = runIndex({ login: true, cache: { role: 'admin', config: null }, store: { su_menu_freq: JSON.stringify({ v: 1, r: { admin: counts } }) } });
  const ft = r2.tilesOf(r2.secs[0]);
  t('4i 事務所PCでは出し、事務所専用の写しには data-office-only が付く（現場端末に切り替わっても CSS で隠れる）', ft.length === 6 && ft.filter(a => offHref.indexOf(a.getAttribute('href')) >= 0).every(a => 'data-office-only' in a.attrs), ft.map(a => [a.getAttribute('href'), 'data-office-only' in a.attrs]));
}

console.log('\n— 5. メニューの設定 —');
function makeSEl(tag) {
  const e = {
    tagName: String(tag).toUpperCase(), attrs: {}, children: [], parentNode: null, _text: '', listeners: {},
    hidden: false, disabled: false, checked: false, value: '', type: '', className: '',
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    appendChild(c) { if (c.isFrag) { c.children.slice().forEach(x => this.appendChild(x)); c.children = []; return c; } c.parentNode = this; this.children.push(c); return c; },
    replaceChildren(...cs) { this.children = []; cs.forEach(c => this.appendChild(c)); },
    get textContent() { return this._text + this.children.map(c => c.textContent || '').join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    fire(ev) { (this.listeners[ev] || []).forEach(fn => fn({ target: this, key: '', preventDefault() {} })); },
    click() { if (!this.disabled) this.fire('click'); },
    focus() {}, select() {}, scrollIntoView() {},
    walk(fn) { for (const c of this.children) { if (c && c.tagName) { fn(c); c.walk(fn); } } },
    querySelectorAll() { return []; }, querySelector() { return null; }
  };
  return e;
}
function runSettings(config) {
  const ids = {};
  ['msg', 'v-loading', 'v-gate', 'v-admin', 'gate-why', 'secs', 'state', 'b-save', 'b-undo', 'b-reset'].forEach(id => { ids[id] = makeSEl(id === 'secs' ? 'div' : 'section'); ids[id].id = id; });
  ['b-save', 'b-undo', 'b-reset'].forEach(id => { ids[id].tagName = 'BUTTON'; });
  const boxes = ['admin', 'office', 'field'].map(v => { const c = makeSEl('input'); c.type = 'checkbox'; c.name = 'freq'; c.value = v; return c; });
  const db = { config, puts: [], updatedAt: 't0' };
  const box = {
    JSON, Array, String, Object, Error, Math, Number, Promise, setTimeout, isFinite, parseInt, Date,
    document: {
      readyState: 'complete',
      getElementById: id => ids[id] || null,
      createElement: tag => makeSEl(tag),
      createElementNS: (ns, tag) => makeSEl(tag),
      createTextNode: s => ({ textContent: String(s) }),
      createDocumentFragment: () => { const f = makeSEl('frag'); f.isFrag = true; return f; },
      querySelectorAll: sel => (sel === '#freq-card input[name="freq"]' ? boxes : []),
      getElementsByTagName: () => []
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
    fetch: async () => ({ ok: true, status: 200, text: async () => INDEX }),
    DOMParser: function () { this.parseFromString = () => ({ getElementById: id => (id === 'menuDef' ? { textContent: DEF_JSON } : null) }); },
    confirm: () => true, location: { reload() {} }, addEventListener() {}, removeEventListener() {},
    SUAuth: {
      STATUS: { OK: 'ok', MFA_VERIFY: 'mfa', MFA_ENROLL: 'enroll', SIGNED_OUT: 'out', ERROR: 'error' },
      check: async () => ({ status: 'ok', role: 'admin' }),
      client: () => ({ rpc: async (name, args) => {
        if (name === 'menu_get') return { data: { ok: true, role: 'admin', config: db.config, updatedAt: db.updatedAt, addOk: true } };
        if (name === 'menu_put') {
          const cfg = args.p_config == null ? null : JSON.parse(JSON.stringify(args.p_config));
          db.puts.push(cfg); db.config = cfg; db.updatedAt = 't' + db.puts.length;
          return { data: { ok: true, updatedAt: db.updatedAt } };
        }
        return { error: { code: 'PGRST202', message: name } };
      } })
    }
  };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(MENU_SRC, box);
  vm.runInContext(MS_JS, box);
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
  const firstCheckbox = () => { let c = null; ids.secs.walk(x => { if (!c && x.tagName === 'INPUT' && x.type === 'checkbox' && !x.disabled) c = x; }); return c; };
  return { ids, boxes, db, settle, firstCheckbox };
}

(async function main() {
  {
    const p = runSettings(null);
    await p.settle();
    t('5a 設定が無い時は3つの役割とも「よく使う」にチェックが付き、変更なし', p.boxes.every(b => b.checked && !b.disabled) && p.ids['b-save'].disabled, p.boxes.map(b => [b.checked, b.disabled]));
    p.boxes[1].checked = false; p.boxes[1].fire('change');
    t('5b 事務所のチェックを外すと保存できる', !p.ids['b-save'].disabled, p.ids.state.textContent);
    p.ids['b-save'].click(); await p.settle();
    const c1 = p.db.puts[0];
    t('5c 保存すると hide.office に予約の鍵（#freq）を書き、ほかの役割には書かない', c1 && c1.hide.office.indexOf('#freq') >= 0 && c1.hide.admin.indexOf('#freq') < 0 && c1.hide.field.indexOf('#freq') < 0, c1 && c1.hide);
    const cb = p.firstCheckbox(); cb.checked = false; cb.fire('change');
    p.ids['b-save'].click(); await p.settle();
    const c2 = p.db.puts[1];
    t('5d ほかの変更（ボタンの非表示）だけ保存しても予約の鍵は残る', c2 && c2.hide.office.indexOf('#freq') >= 0 && Object.keys(c2.hide).some(r => c2.hide[r].some(h => h !== '#freq')), c2 && c2.hide);
    p.boxes[1].checked = true; p.boxes[1].fire('change');
    p.ids['b-save'].click(); await p.settle();
    const c3 = p.db.puts[2];
    t('5e チェックを付け直して保存すると予約の鍵が消える', c3 && c3.hide.office.indexOf('#freq') < 0, c3 && c3.hide);
  }
  {
    const p = runSettings({ ver: 1, hide: { field: ['#freq'] } });
    await p.settle();
    t('5f 保存済みの「固定の並び」を読み、現場のチェックだけ外れている・開いただけでは変更にならない', p.boxes[2].checked === false && p.boxes[0].checked && p.boxes[1].checked && p.ids['b-save'].disabled, p.boxes.map(b => b.checked));
  }
  t('5g 設定の画面に「よく使う」の欄と3つの役割のチェックがある', /id="freq-card"/.test(MS_HTML) && (MS_HTML.match(/name="freq" value="(admin|office|field)"/g) || []).length === 3, '');

  console.log('\n— 6. 送らないこと —');
  {
    const files = fs.readdirSync(ROOT).filter(f => /\.(html|js)$/.test(f));
    const users = files.filter(f => read(f).indexOf('su_menu_freq') >= 0);
    t('6a 鍵 su_menu_freq に触れるのは su-menu.js（と index.html の説明の注記）だけ', users.every(f => f === 'su-menu.js' || f === 'index.html') && users.indexOf('su-menu.js') >= 0, users);
    t('6b index.html は鍵の名前を説明の注記にしか書かない（読む・書くのは部品を通す）', !/getItem\(['"]su_menu_freq|setItem\(['"]su_menu_freq/.test(INDEX), '');
    const a = MENU_SRC.indexOf('── よく使う'), b = MENU_SRC.indexOf('/* onDone(kind)', a);
    const blk = MENU_SRC.slice(a, b);
    t('6c 数える所に通信の呼び出しが無い（rpc・fetch・XMLHttpRequest・sendBeacon・WebSocket・Image）', a > 0 && b > a && !/\b(rpc|fetch|XMLHttpRequest|sendBeacon|WebSocket|Image)\s*\(|new\s+(XMLHttpRequest|WebSocket|Image)/.test(blk), '');
    const outside = MENU_SRC.slice(0, a) + MENU_SRC.slice(b);
    t('6d su-menu.js の中でも鍵（FREQ_KEY）を使うのは数える所だけ', !/FREQ_KEY/.test(outside.replace(/^\s*\*.*$/mg, '')), '');
    t('6e 端末に残す控え（su_menu_v1）・控えを送る所に回数を載せない', !/readFreq|FREQ_KEY/.test(MENU_SRC.slice(MENU_SRC.indexOf('function writeCache'), MENU_SRC.indexOf('function clearCache'))), '');
  }

  console.log('\n— 7. 版 —');
  {
    const v = s => (s.match(/su-menu\.js\?v=([0-9.-]+)/g) || []);
    const all = ['index.html', 'menu-settings.html', 'app-access.html'].map(f => v(read(f))).flat();
    t('7a su-menu.js の版は全画面で1種類', new Set(all).size === 1 && all.length >= 4, all);
  }

  console.log(`\nmenu_freq_test: ${pass} 合格 / ${fail} 不合格`);
  process.exit(fail ? 1 : 0);
})();
