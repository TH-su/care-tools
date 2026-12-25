/* 印刷メディアを「抜けた」合図の試験（2026-12-04・Chrome 158.0.8127.107 以降で印刷の準備が消えて A4 で刷られた不具合の直し）。
   直す前の動き:
     Chrome 158.0.8127.107 以降の PDF 出力では、beforeprint の中で style を足すと、出来事が
     「beforeprint → 準備 → matchMedia('print') の change（matches:false）→ change（true）→ afterprint → change（false）」の順に届く。
     「matches:false なら後始末」の保険が最初の false で準備（@page・文字の収め）を消し、既定の A4 で刷られていた。
   守ること:
     1. 準備の後に matches:true を一度見る前の false では後始末しない（刷る時まで準備が残る）
     2. true の後の false では今までどおり後始末する（先に false が届かない並び＝古い Chrome・Safari）
     3. afterprint だけでも後始末する
     4. true が beforeprint より先に届く並びでも、true の後の false で後始末する
     5. true が来ないまま終わっても、時間の保険が後始末する（準備が残ったままにならない）
   本物のファイル（su-print.js・resident-master.js・facesheet.html の食形態一覧の印刷の区間）を、画面の部品だけ偽物にして動かす。
   実行: node check/unit/print_media_exit_test.js */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const { readFacesheet } = require('../facesheet-page.cjs');
const read = (f) => f === 'resident-master.js' ? require('../master-page.cjs').masterJs() : f === 'facesheet.html' ? readFacesheet(path.join(ROOT, f)) : fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

/* 偽物の window・document・matchMedia（出来事は試験が順に手で送る） */
function makeEnv() {
  const winL = {}, mqL = [], timers = [];
  const byId = {};
  function node(tag) {
    const cls = new Set();
    const n = {
      tagName: String(tag).toUpperCase(), id: '', textContent: '', parentNode: null, parentElement: null, children: [], style: { setProperty() {}, removeProperty() {} },
      classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c), toggle() {} },
      appendChild(c) { c.parentNode = n; if (c.id) byId[c.id] = c; return c; },
      insertBefore(c) { return n.appendChild(c); },
      removeChild(c) { if (c.id && byId[c.id] === c) delete byId[c.id]; c.parentNode = null; return c; },
      getBoundingClientRect: () => ({ width: 10, height: 10 }), scrollWidth: 10, scrollHeight: 10, offsetParent: {},
      querySelector: () => null, querySelectorAll: () => []
    };
    return n;
  }
  const head = node('head'), body = node('body'), root = node('div');
  const document = {
    readyState: 'complete', styleSheets: [], head, body,
    addEventListener() {}, createElement: (tag) => node(tag),
    getElementById: (id) => byId[id] || null,
    querySelector: (sel) => (sel === '#pm-root' ? root : null), querySelectorAll: () => []
  };
  const mq = {
    matches: false,
    addEventListener: (k, fn) => { if (k === 'change') mqL.push(fn); },
    removeEventListener: (k, fn) => { const i = mqL.indexOf(fn); if (i >= 0) mqL.splice(i, 1); },
    addListener: (fn) => mqL.push(fn), removeListener: (fn) => { const i = mqL.indexOf(fn); if (i >= 0) mqL.splice(i, 1); }
  };
  const win = {
    document, console, navigator: { userAgent: 'test', maxTouchPoints: 0 }, location: { pathname: '/x.html' },
    localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
    addEventListener: (k, fn) => { (winL[k] = winL[k] || []).push(fn); },
    removeEventListener: (k, fn) => { const a = winL[k] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
    matchMedia: (q) => (q === 'print' ? mq : { matches: false, addEventListener() {}, addListener() {} }),
    setTimeout: (fn, ms) => { timers.push({ fn, ms, done: false }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].done = true; },
    print() {}
  };
  win.window = win;
  const ctx = Object.assign({ Promise, Date, String, Math, JSON, Object, Array, RegExp, Number, Boolean, Error, parseFloat, parseInt, isFinite }, win);
  ctx.global = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  const ev = {
    fire(k) { (winL[k] || []).slice().forEach((fn) => fn({ type: k })); },
    mq(m) { mq.matches = m; mqL.slice().forEach((fn) => fn({ matches: m, media: 'print' })); },
    listeners: () => mqL.length,
    runTimers() { timers.forEach((x) => { if (!x.done) { x.done = true; x.fn(); } }); },
    timers, byId
  };
  return { ctx, ev, mq };
}

/* ───────── 1. 共通の印刷部品（su-print.js）───────── */
function loadSUPrint() {
  const env = makeEnv();
  vm.runInContext(read('su-print.js'), env.ctx, { filename: 'su-print.js' });
  const P = env.ctx.SUPrint || env.ctx.window.SUPrint;
  let afters = 0;
  P.define('pm', {
    label: '試験', paper: 'A3 landscape', margin: 5, root: '#pm-root',
    fit: { measure: () => ({ fontPx: null, need: { w: 1, h: 1 } }) },
    after: () => { afters++; }
  });
  P.setActive('pm');
  const prepared = () => !!env.ev.byId['su-print-page'];
  return { P, ev: env.ev, mq: env.mq, prepared, afters: () => afters };
}

console.log('\n— 1. 共通の印刷部品（su-print.js） —');
{
  const s = loadSUPrint();
  s.ev.fire('beforeprint');
  t('Cmd/Ctrl+P: beforeprint で準備する（@page を入れる）', s.prepared());
  s.ev.mq(false);
  t('Cmd/Ctrl+P: 準備の直後に届く最初の false では消さない', s.prepared() && s.afters() === 0);
  s.ev.mq(true);
  t('Cmd/Ctrl+P: true の後も刷る時まで準備が残る', s.prepared() && s.afters() === 0);
  s.ev.fire('afterprint');
  t('Cmd/Ctrl+P: afterprint で後始末する', !s.prepared() && s.afters() === 1);
  s.ev.mq(false);
  t('Cmd/Ctrl+P: 後始末の後の false で二重に後始末しない', s.afters() === 1);
}
{
  const s = loadSUPrint();
  s.ev.fire('beforeprint');
  s.ev.mq(true);
  t('古い並び（先に false が来ない）: true の間は準備が残る', s.prepared());
  s.ev.mq(false);
  t('古い並び: true の後の false で後始末する（afterprint が来なくても）', !s.prepared() && s.afters() === 1);
}
{
  const s = loadSUPrint();
  s.ev.fire('beforeprint');
  s.ev.fire('afterprint');
  t('afterprint だけでも後始末する', !s.prepared() && s.afters() === 1);
}
{
  const s = loadSUPrint();
  s.P.print('pm');
  t('ボタン: 押した時に準備する', s.prepared());
  s.ev.fire('beforeprint');
  s.ev.mq(false);
  t('ボタン: 最初の false では消さない', s.prepared() && s.afters() === 0);
  s.ev.mq(true);
  s.ev.mq(false);
  t('ボタン: true の後の false で後始末する（afterprint が来なくても）', !s.prepared() && s.afters() === 1);
}
{
  const s = loadSUPrint();
  s.ev.mq(true);
  s.ev.fire('beforeprint');
  t('true が beforeprint より先に届く並び: 準備する', s.prepared());
  s.ev.mq(false);
  t('true が先の並び: 次の false で後始末する', !s.prepared() && s.afters() === 1);
}
{
  const s = loadSUPrint();
  s.ev.mq(true);                          // 前の回の true（false が来ないまま終わった）
  s.ev.fire('beforeprint');
  s.mq.matches = false;
  s.ev.fire('afterprint');                // 前の回の後始末（準備の前の印を入れ直す試験のため、いったん戻す）
  s.ev.fire('beforeprint');
  s.ev.mq(false);
  t('前の回の true の印を持ち越さない（準備の時に入れ直す）', s.prepared() && s.afters() === 1);
}
{
  const s = loadSUPrint();
  s.ev.fire('beforeprint');
  s.ev.mq(false);
  t('false だけ届いて true が来ない時: その場では消さない', s.prepared());
  s.ev.runTimers();
  t('false だけ届いて true が来ない時: 時間の保険が後始末する', !s.prepared() && s.afters() === 1);
}
{
  const s = loadSUPrint();
  s.P.print('pm');
  s.ev.mq(false);
  s.ev.runTimers();
  t('ボタン: true が来なくても時間の保険が後始末する', !s.prepared() && s.afters() === 1);
}

/* ───────── 2. 食形態一覧の A3 縦（入居者マスタ・フェイスシート）───────── */
/* 区間は「function 〇MealPageOn(){」から、保険その2 の即時関数の終わり「})();」まで（本物の本文をそのまま動かす） */
function mealSection(file, pre) {
  const src = read(file);
  const a = src.indexOf('function ' + pre + 'MealPageOn(){');
  const b0 = src.indexOf('保険その2', a);
  const b = src.indexOf('})();', b0);
  if (a < 0 || b0 < 0 || b < 0) throw new Error(file + ': 食形態一覧の印刷の区間が見つかりません');
  return src.slice(a, b + 5);
}
function loadMeal(file, pre) {
  const env = makeEnv();
  const calls = { reset: 0 };
  Object.assign(env.ctx, {
    $: (id) => env.ev.byId[id] || null,
    MEAL_PAGE_MM: 8,
    mealViewActive_: () => true,
    fitMealSheet: () => {},
    mealScreenReset_: () => { calls.reset++; }
  });
  vm.runInContext(mealSection(file, pre), env.ctx, { filename: file });
  const id = pre + 'MealPage';
  return { ctx: env.ctx, ev: env.ev, mq: env.mq, prepared: () => !!env.ev.byId[id], calls, printFn: pre + 'PrintMeal' };
}
for (const [file, pre, label] of [['resident-master.js', 'ms', '入居者マスタ'], ['facesheet.html', 'fs', 'フェイスシート']]) {
  console.log('\n— 2. ' + label + '：食形態一覧の A3 縦 —');
  {
    const s = loadMeal(file, pre);
    s.ctx[s.printFn]();
    t(label + ' ボタン: 押した時に A3 の指定を入れる', s.prepared());
    s.ev.fire('beforeprint');
    s.ev.mq(false);
    t(label + ' ボタン: 最初の false では外さない', s.prepared());
    s.ev.mq(true);
    t(label + ' ボタン: true の後も刷る時まで A3 の指定が残る', s.prepared());
    s.ev.fire('afterprint');
    t(label + ' ボタン: afterprint で外す', !s.prepared());
    s.ev.mq(false);
    t(label + ' ボタン: 後の false でも例外を出さない', !s.prepared());
  }
  {
    const s = loadMeal(file, pre);
    s.ev.fire('beforeprint');
    t(label + ' Cmd/Ctrl+P: beforeprint で A3 の指定を入れる', s.prepared());
    s.ev.mq(false);
    t(label + ' Cmd/Ctrl+P: 最初の false では外さない', s.prepared());
    s.ev.mq(true);
    t(label + ' Cmd/Ctrl+P: true の後も刷る時まで残る', s.prepared());
    s.ev.fire('afterprint');
    t(label + ' Cmd/Ctrl+P: afterprint で外す', !s.prepared());
  }
  {
    const s = loadMeal(file, pre);
    s.ctx[s.printFn]();
    s.ev.fire('beforeprint');
    s.ev.mq(true);
    s.ev.mq(false);
    t(label + ' ボタン・古い並び: true の後の false で外す（afterprint が来なくても）', !s.prepared());
  }
  {
    const s = loadMeal(file, pre);
    const n0 = s.ev.listeners();
    s.ctx[s.printFn]();
    t(label + ' ボタン: 押した回だけの聞き手を足す', s.ev.listeners() === n0 + 1);
    s.ev.fire('beforeprint');
    s.ev.mq(false);
    t(label + ' ボタン: 最初の false ではその聞き手を外さない', s.ev.listeners() === n0 + 1);
    s.ev.mq(true);
    s.ev.mq(false);
    t(label + ' ボタン: true の後の false でその聞き手が後始末して外れる（残さない）', s.ev.listeners() === n0);
  }
  {
    const s = loadMeal(file, pre);
    s.ev.mq(true);                        // 前の回の true（false が来ないまま終わった）
    s.ev.fire('beforeprint');
    s.mq.matches = false;
    s.ev.fire('afterprint');
    s.ev.fire('beforeprint');
    s.ev.mq(false);
    t(label + ' Cmd/Ctrl+P: 前の回の true の印を持ち越さない（beforeprint で入れ直す）', s.prepared());
  }
  {
    const s = loadMeal(file, pre);
    s.ev.fire('beforeprint');
    s.ev.mq(true);
    s.ev.mq(false);
    t(label + ' Cmd/Ctrl+P・古い並び: true の後の false で外す（afterprint が来なくても）', !s.prepared());
  }
  {
    const s = loadMeal(file, pre);
    s.ev.fire('beforeprint');
    s.ev.fire('afterprint');
    t(label + ' afterprint だけでも外す', !s.prepared());
  }
  {
    const s = loadMeal(file, pre);
    s.ev.mq(true);
    s.ev.fire('beforeprint');
    s.ev.mq(false);
    t(label + ' true が beforeprint より先に届く並び: 次の false で外す', !s.prepared());
  }
  {
    const s = loadMeal(file, pre);
    s.ctx[s.printFn]();
    s.ev.fire('beforeprint');
    s.ev.mq(false);
    s.ev.runTimers();
    t(label + ' false だけ届いて true が来ない時: 時間の保険が外す', !s.prepared());
  }
}

console.log(`\n結果: ${pass} 件成功 ／ ${fail} 件失敗`);
process.exit(fail ? 1 : 0);
