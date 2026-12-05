/* 全支援俯瞰：開く時に、2週目からの盤面の読み取りを予定の型（入院の印のために名簿の答えを待つ）より先に出す（2026-12-03・通信の段を1つ減らす）の試験。
 * 実物の HTML から loadAll を切り出して動かす（写経しない）。通信は偽物・架空の値だけ。
 * 確かめること:
 *   1. 1週目の答えが届いたら、予定の型がまだ届いていなくても2〜4週目の読み取りを出す
 *   2. 予定の型が届くまでは取り込み（ingestDay）を始めない（取り込みには予定の型が要る）
 *   3. 取り込みは今週から古い順に1週ずつ・同時に読むのは WEEK_POOL 本まで・全週を読む
 *   4. 予定の型が失敗した時は、先に出した週の読み取りが終わるのを待ってから失敗を返す
 *   5. 1週目を新しい保存先から読めた時（fresh）だけ、残りの週を一度に出す（2026-12-05）。取り込みの順は変わらない
 *   6. 印 fresh は本物の gasCall・fetchWeek で、新しい保存先が答えた時だけ立つ。Google へ同時に出すのは4本まで
 *      （1週目だけ新しい保存先・2週目から Google の時も・反証レビュー 2026-12-05） */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = process.env.SO_ROOT ? path.resolve(process.env.SO_ROOT) : path.resolve(__dirname, '..', '..');
let ok = 0, ng = 0;
function t(name, cond, extra) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }

function cut(src, head) {
  const at = src.indexOf(head);
  if (at < 0) return null;
  let i = src.indexOf('{', at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
  }
  return null;
}
const SO = fs.readFileSync(path.join(ROOT, 'support-overview.html'), 'utf8');
const code = cut(SO, 'async function loadAll(');
t('0 loadAll を切り出せる', !!code);
if (!code) { console.log('ok ' + ok + ' / ng ' + ng); process.exit(1); }

function defer() { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; }
const tick = () => new Promise((r) => setImmediate(r));

function mk() {
  const log = [];
  const got = [];   // 取り込みに渡った予定の型（約束のままでなく、待ち終えた中身か・反証レビュー 2026-12-03）
  const weeks = {};
  const ctx = {
    enumerateWeeks: (N) => Array.from({ length: N }, (_, w) => Array.from({ length: 7 }, (_, d) => 'w' + w + 'd' + d)),
    careDow: (k) => Number(String(k).slice(-1)),
    ingestDay: (day, dow, wi, agg, coverage, masks) => { log.push('ingest:' + wi); got.push(masks); },
    fetchWeek: (days) => {
      const w = Number(days[0].slice(1, days[0].indexOf('d')));
      log.push('fetch:' + w);
      const d = defer();
      weeks[w] = d;
      return d.p;
    },
    Map, Set, Promise, Array, Number, String, Object
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return { ctx, log, weeks, got };
}
const weekAnswer = (w) => { const data = {}; for (let d = 0; d < 7; d++) data['w' + w + 'd' + d] = { tasks: [] }; return { data, gotResponse: true, hadError: false }; };

(async () => {
  console.log('— 1・2. 2週目からの読み取りは予定の型を待たない —');
  {
    const { ctx, log, weeks, got } = mk();
    const masks = defer();
    const run = ctx.loadAll(8, masks.p, null);
    await tick();
    t('1-1 初めは1週目だけ出す', log.join(',') === 'fetch:0', log);
    weeks[0].res(weekAnswer(0));
    await tick(); await tick();
    const fetched = log.filter((x) => x.startsWith('fetch:'));
    t('1-2 1週目の答えの後、予定の型が届く前に2〜4週目を出す', fetched.join(',') === 'fetch:0,fetch:1,fetch:2,fetch:3', log);
    t('2-1 予定の型が届くまで取り込みを始めない', !log.some((x) => x.startsWith('ingest:')), log);
    const M = { hosp: {} };
    const atMasks = log.length;   // 予定の型を答えた時点の記録の長さ
    masks.res(M);
    for (let w = 1; w < 8; w++) { await tick(); await tick(); if (weeks[w]) weeks[w].res(weekAnswer(w)); }
    for (let i = 0; i < 20; i++) await tick();
    // 残りの週は1つ答えるたびに1本ずつ出る
    for (let w = 4; w < 8; w++) { if (weeks[w]) weeks[w].res(weekAnswer(w)); await tick(); await tick(); }
    const out = await run;
    const ing = [...new Set(log.filter((x) => x.startsWith('ingest:')))];
    t('3-1 全週を読む', out.weeksFetched === 8 && out.weeksTotal === 8, out && { f: out.weeksFetched, t: out.weeksTotal });
    t('3-2 取り込みは今週から古い順', ing.join(',') === 'ingest:0,ingest:1,ingest:2,ingest:3,ingest:4,ingest:5,ingest:6,ingest:7', ing);
    t('3-3 取り込みの最初は予定の型が届いた後', log.indexOf('ingest:0') >= atMasks, { at: atMasks, log });
    t('3-3b 取り込みには待ち終えた予定の型そのもの（約束のままではない）が渡る', got.length > 0 && got.every((m) => m === M), got.map((m) => m === M ? 'M' : (m && typeof m.then === 'function' ? 'Promise' : typeof m)));
  }
  console.log('— 3. 同時に読むのは WEEK_POOL 本まで —');
  {
    const { ctx, log, weeks } = mk();
    const run = ctx.loadAll(8, Promise.resolve({ hosp: {} }), null);
    await tick();
    weeks[0].res(weekAnswer(0));
    for (let i = 0; i < 5; i++) await tick();
    t('3-4 1週目の後に同時に出るのは3本（2〜4週目）', log.filter((x) => x.startsWith('fetch:')).length === 4, log);
    for (let w = 1; w < 8; w++) { for (let i = 0; i < 5; i++) await tick(); weeks[w].res(weekAnswer(w)); }
    const out = await run;
    t('3-5 全週を読み終える', out.weeksFetched === 8);
  }
  console.log('— 5. 1週目を新しい保存先から読めた時は残りを一度に出す —');
  {
    const { ctx, log, weeks } = mk();
    const run = ctx.loadAll(8, Promise.resolve({ hosp: {} }), null);
    await tick();
    weeks[0].res(Object.assign(weekAnswer(0), { fresh: true }));
    for (let i = 0; i < 5; i++) await tick();
    t('5-1 1週目の後に残りの7週をすぐ出す', log.filter((x) => x.startsWith('fetch:')).join(',') === 'fetch:0,fetch:1,fetch:2,fetch:3,fetch:4,fetch:5,fetch:6,fetch:7', log);
    for (let w = 7; w >= 1; w--) weeks[w].res(weekAnswer(w));   // 古い週から先に答えても
    const out = await run;
    const ing = [...new Set(log.filter((x) => x.startsWith('ingest:')))];
    t('5-2 取り込みは今週から古い順のまま', ing.join(',') === 'ingest:0,ingest:1,ingest:2,ingest:3,ingest:4,ingest:5,ingest:6,ingest:7', ing);
    t('5-3 全週を読み終える', out.weeksFetched === 8 && out.weeksTotal === 8);
  }
  {
    const { ctx, log, weeks } = mk();
    const run = ctx.loadAll(8, Promise.resolve({ hosp: {} }), null);
    await tick();
    weeks[0].res(Object.assign(weekAnswer(0), { fresh: 'true' }));   // true そのものでなければ今までどおり
    for (let i = 0; i < 5; i++) await tick();
    t('5-4 印が true でない時は今までどおり3本まで', log.filter((x) => x.startsWith('fetch:')).length === 4, log);
    for (let w = 1; w < 8; w++) { for (let i = 0; i < 5; i++) await tick(); weeks[w].res(weekAnswer(w)); }
    await run;
  }
  {
    const { ctx, log, weeks } = mk();
    const run = ctx.loadAll(3, Promise.resolve({ hosp: {} }), null);   // 週が少ない時に余分に出さない
    await tick();
    weeks[0].res(Object.assign(weekAnswer(0), { fresh: true }));
    for (let i = 0; i < 5; i++) await tick();
    t('5-5 3週の時は3本だけ', log.filter((x) => x.startsWith('fetch:')).join(',') === 'fetch:0,fetch:1,fetch:2', log);
    weeks[1].res(weekAnswer(1)); weeks[2].res(weekAnswer(2));
    const out = await run;
    t('5-6 3週を読み終える', out.weeksFetched === 3);
  }
  console.log('— 6. 本物の gasCall・fetchWeek で印と Google への本数 —');
  {
    const parts = ['function dayKey(', 'function noteCopyRead_(', 'function gasSlot_(', 'function gasFree_(', 'async function gasCall(', 'async function fetchWeek('].map((h) => cut(SO, h));
    const gasMax = /const GAS_MAX = (\d+);/.exec(SO);
    t('6-0 部品を切り出せる', parts.every(Boolean) && !!gasMax);
    const mk2 = (routedAnswers) => {
      let busy = 0, peak = 0, gasN = 0, routedN = 0;
      const ctx = {
        window: {}, Promise, Array, Object, JSON, Error, String, Number,
        SUKv: { readRouted: () => { routedN++; return Promise.resolve(routedN <= routedAnswers ? { ok: true, entries: { wsday_x: { data: { tasks: [] } } } } : null); }, routed: () => true },
        fetch: () => { gasN++; busy++; peak = Math.max(peak, busy); return new Promise((r) => setTimeout(() => { busy--; r({ ok: true, json: () => Promise.resolve({ ok: true, entries: {} }) }); }, 5)); },
        setTimeout
      };
      ctx.window.SUKv = ctx.SUKv;
      vm.createContext(ctx);
      vm.runInContext('var TARGET = { endpoint: "https://example.invalid/x", token: "t" }; var getOnlyMode = false; var copyUsed_ = false, srcFresh_ = false, srcGoogle_ = false;\nconst GAS_MAX = ' + gasMax[1] + '; let gasBusy_ = 0; const gasWait_ = [];\n' + parts.join('\n') + '\nthis.fetchWeek = fetchWeek;', ctx);
      return { ctx, stat: () => ({ peak, gasN, routedN }) };
    };
    const A = mk2(99);
    const r1 = await A.ctx.fetchWeek(['x']);
    t('6-1 新しい保存先が答えた時は fresh が true', r1.fresh === true && A.stat().gasN === 0, { r1, s: A.stat() });
    const B = mk2(0);
    const r2 = await B.ctx.fetchWeek(['x']);
    t('6-2 Google から読んだ時は fresh が true でない', r2.fresh !== true && B.stat().gasN === 1, { r2, s: B.stat() });
    const C = mk2(1);   // 1週目だけ新しい保存先・残りの7週は Google
    const w0 = await C.ctx.fetchWeek(['x']);
    const rest = await Promise.all(Array.from({ length: 7 }, () => C.ctx.fetchWeek(['x'])));
    t('6-3 1週目は新しい保存先', w0.fresh === true);
    t('6-4 残りの7週が Google へ流れても同時に出すのは ' + gasMax[1] + ' 本まで', C.stat().gasN === 7 && C.stat().peak <= Number(gasMax[1]) && C.stat().peak >= 1, C.stat());
    t('6-5 7週とも読み終える', rest.length === 7 && rest.every((r) => r.gotResponse === true));
    t('6-6 上限は今までの最大と同じ4本', gasMax[1] === '4', gasMax[1]);
  }
  console.log('— 4. 予定の型が失敗した時 —');
  {
    const { ctx, log, weeks } = mk();
    const masks = defer();
    const run = ctx.loadAll(8, masks.p, null);
    let settled = false;
    run.then(() => { settled = 'ok'; }, () => { settled = 'ng'; });
    await tick();
    weeks[0].res(weekAnswer(0));
    await tick(); await tick();
    masks.rej(new Error('x'));
    for (let i = 0; i < 5; i++) await tick();
    t('4-1 先に出した週が終わるまで失敗を返さない', settled === false, settled);
    for (let w = 1; w < 4; w++) if (weeks[w]) weeks[w].res(weekAnswer(w));
    for (let i = 0; i < 5; i++) await tick();
    t('4-2 先に出した週が終わったら失敗を返す', settled === 'ng', settled);
  }
  console.log('ok ' + ok + ' / ng ' + ng);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.log('✗ 例外 ' + (e && e.stack)); process.exit(1); });
