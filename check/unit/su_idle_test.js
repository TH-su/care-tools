/* 共通部品の「休む印」data-su-idle の試験（2026-12-06 本人指示）
   全支援 週間俯瞰の左右比較の盤面（support-overview.html?view=compare の最上位の窓）は、左右の枠を並べるだけで、
   中身の通信は枠の中の全支援・訪問の盤面が行う。最上位の窓で共通部品が読み込みの時に通信を始めないよう、
   頭の1行が印 data-su-idle を付け、su-kv.js・su-facility.js・su-devcfg.js は印がある時は何もしない（読み込まなかったのと同じ）。
     A 印がある時: 3つの部品は通信しない・タイマーを置かない・聞き耳を置かない・端末に書かない・窓に名前を置かない
     B 印が無い時: 今までどおり（su-kv はスイッチを読み 1分ごとのタイマーを置く・su-facility は施設情報を読む・su-devcfg は窓に名前を置く）
     C 確かめで例外が出た時は今までどおり動く（印を確かめられない古い作りの窓）
     D 全支援 週間俯瞰の頭の1行は、最上位の窓の ?view=compare の時だけ印を付ける（枠の中・全支援・訪問の盤面では付けない） */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}

function box(idle, throwOnAttr) {
  const log = { fetch: [], timers: 0, listeners: 0, writes: 0 };
  const store = {};
  const documentElement = {
    hasAttribute(n) { if (throwOnAttr) throw new Error('x'); return idle && n === 'data-su-idle'; },
    getAttribute() { return null; }, setAttribute() {}
  };
  const document = {
    documentElement, hidden: false, visibilityState: 'visible', readyState: 'complete', cookie: '',
    addEventListener() { log.listeners++; }, removeEventListener() {},
    getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
    createElement() { return { style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }; },
    head: { appendChild() {} }, body: { appendChild() {} }
  };
  const localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { log.writes++; store[k] = String(v); }, removeItem(k) { log.writes++; delete store[k]; },
    key() { return null; }, get length() { return 0; }
  };
  const ctx = {
    document, localStorage, sessionStorage: localStorage, console, JSON, Math, Date, Promise, Object, Array, String, Number, RegExp, Error,
    location: { href: 'https://example.test/support-overview.html', search: '', pathname: '/support-overview.html', origin: 'https://example.test' },
    navigator: { onLine: true, userAgent: 'test' },
    fetch(u) { log.fetch.push(String(u)); return new Promise(() => {}); },
    setInterval() { log.timers++; return 1; }, clearInterval() {},
    setTimeout() { log.timers++; return 1; }, clearTimeout() {},
    addEventListener() { log.listeners++; }, removeEventListener() {}
  };
  ctx.window = ctx; ctx.self = ctx; ctx.top = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  return { ctx, log };
}
function run(file, idle, throwOnAttr) {
  const b = box(idle, throwOnAttr);
  let err = null;
  try { vm.runInContext(read(file), b.ctx, { filename: file }); } catch (e) { err = String(e && e.message || e); }
  return { ctx: b.ctx, log: b.log, err };
}

const PARTS = [['su-kv.js', 'SUKv'], ['su-facility.js', 'SUFacility'], ['su-devcfg.js', 'SUDevCfg']];

console.log('A 印がある時は何もしない');
for (const [f, g] of PARTS) {
  const r = run(f, true);
  t('A ' + f + ': 例外なし', r.err === null, r.err);
  t('A ' + f + ': 通信しない', r.log.fetch.length === 0, r.log.fetch);
  t('A ' + f + ': タイマー・聞き耳を置かない', r.log.timers === 0 && r.log.listeners === 0, r.log);
  t('A ' + f + ': 端末に書かない', r.log.writes === 0, r.log.writes);
  t('A ' + f + ': 窓に ' + g + ' を置かない', r.ctx[g] === undefined);
}

console.log('B 印が無い時は今までどおり');
{
  const kv = run('su-kv.js', false);
  t('B su-kv.js: 窓に SUKv を置く', !!kv.ctx.SUKv, kv.err);
  t('B su-kv.js: 読み込みの時にスイッチ（su-backend.json）を読む', kv.log.fetch.some((u) => /su-backend\.json/.test(u)), kv.log.fetch);
  t('B su-kv.js: 1分ごとの読み直しのタイマーを置く', kv.log.timers >= 1, kv.log);
  const fa = run('su-facility.js', false);
  t('B su-facility.js: 窓に SUFacility を置く', !!fa.ctx.SUFacility, fa.err);
  t('B su-facility.js: 読み込みの時に施設情報（facility-profile.json）を読む', fa.log.fetch.some((u) => /facility-profile\.json/.test(u)), fa.log.fetch);
  const dc = run('su-devcfg.js', false);
  t('B su-devcfg.js: 窓に SUDevCfg を置く', !!dc.ctx.SUDevCfg, dc.err);
}

console.log('C 確かめで例外が出た時は今までどおり');
for (const [f, g] of PARTS) {
  const r = run(f, true, true);
  t('C ' + f + ': 窓に ' + g + ' を置く', !!r.ctx[g], r.err);
}

console.log('D 頭の1行の印の付け方');
{
  const html = read('support-overview.html');
  const head = (/<script>(?:(?!<\/script>)[\s\S])*?setAttribute\('data-ov-mode', 'visit'\)[\s\S]*?<\/script>/.exec(html) || [''])[0];
  t('D 頭の1行に印 data-su-idle を付ける所が1つだけある', (head.match(/data-su-idle/g) || []).length === 1, head.slice(0, 200));
  function mode(search, isTop) {
    const attrs = {};
    const ctx = {
      location: { search }, URLSearchParams,
      document: { documentElement: { setAttribute(k, v) { attrs[k] = v; }, getAttribute(k) { return attrs[k] === undefined ? null : attrs[k]; } }, title: '' }
    };
    ctx.window = ctx; ctx.self = ctx; ctx.top = isTop ? ctx : {};
    vm.createContext(ctx);
    vm.runInContext(head.replace(/^<script>/, '').replace(/<\/script>$/, ''), ctx);
    return attrs;
  }
  const a = mode('?view=compare', true);
  t('D 最上位の窓の ?view=compare では印を付ける', Object.prototype.hasOwnProperty.call(a, 'data-su-idle') && a['data-ov-mode'] === 'compare', a);
  const b = mode('?view=compare', false);
  t('D 枠の中の ?view=compare では印を付けない', !Object.prototype.hasOwnProperty.call(b, 'data-su-idle'), b);
  const c = mode('?view=visit', true);
  t('D 訪問だけ（?view=visit）では印を付けない', !Object.prototype.hasOwnProperty.call(c, 'data-su-idle'), c);
  const d = mode('', true);
  t('D 全支援の盤面では印を付けない', !Object.prototype.hasOwnProperty.call(d, 'data-su-idle'), d);
}

console.log('E 印を読むのは3つの部品だけ（ほかの画面には付けない）');
{
  const pages = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && f !== 'support-overview.html');
  const hit = pages.filter((f) => /data-su-idle/.test(read(f)));
  t('E ほかの画面は印を付けない', hit.length === 0, hit);
}

console.log('────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
