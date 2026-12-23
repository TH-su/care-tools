/* 試験のブラウザから本番（Supabase・GAS）へ通信が出ないことの試験（2026-12-05 新設）。
   守りたいこと（check/lib.mjs の loadPlaywright が置く「本番へ出かける通信の止め」）:
     A 試験が横取りしていない Supabase・GAS への通信は止まる（本番の共通 DB に届かない）
     B 試験が自分で横取りした通信は、今までどおり試験の偽物が答える（止めが先に効かない）
     C 偽の住所（/macros/s/CHECK-FIXTURE-…）と同じサイトのファイルは止めない
     D newPage（窓口を作らずに開く形）でも同じく止まる
   playwright・ブラウザが無い環境（構文と純関数の試験）では「⏸ 省略」と出す。業務の流れの試験（flow-check.yml）では SU_REQUIRE_BROWSER=1 で回し、開けなければ失敗にする。
     E ページを閉じる最中の要求・WebSocket は横取りを通らないので、起動の引数（--host-resolver-rules）で本番の名前を引けなくしている
     F 通信が中継を通る環境（HTTPS_PROXY）でも、横取りを通らない通信が中継まで出ない（手元だけの偽の中継を立てて数える・外へは何も出さない）
     G 試験の道具は、止めの入った共通の部品（loadPlaywright）を通してだけブラウザを開く
   実行: node check/unit/live_net_guard_test.js */
'use strict';
const path = require('path');
const fs = require('fs');
const net = require('net');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

/* check/ の道具のうち、共通の部品を通さずにブラウザを開く物（引用符の中が playwright・puppeteer で終わる＝部品の名前か住所・ブラウザを直接動かす引数や名前） */
const DIRECT = /['"`](?:[^'"`\s]*\/)?(?:playwright|puppeteer)(?:-core)?['"`]|['"`]--headless|['"`](?:[^'"`\s]*\/)?(?:google-chrome|chromium-browser)[^'"`\s]*['"`]/;
function direct(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'out' ? [] : direct(f);
    if (!/\.(mjs|cjs|js)$/.test(e.name) || f === path.join(ROOT, 'check', 'lib.mjs')) return [];
    return f !== __filename && DIRECT.test(fs.readFileSync(f, 'utf8')) ? [path.relative(ROOT, f)] : [];
  });
}

(async () => {
  console.log('G 共通の部品を通さない道具');
  const alone = direct(path.join(ROOT, 'check'));
  t('ブラウザの道具を直接読む試験が無い（loadPlaywright を通す）', alone.length === 0, alone);
  t('見つけ方: 直接読む書き方の見本を全部見つけ、説明の文は拾わない',
    ["import{chromium}from'playwright'", "const P = '/opt/x/playwright'; await import(P)", "createRequire(u)('playwright-core')", "execFileSync('google-chrome', [])", "spawn(x, ['--headless=new'])"].every((x) => DIRECT.test(x)) &&
    !["console.log('playwright を読めないため確かめられません')", "import { loadPlaywright } from './lib.mjs'", "// playwright は共通の部品から"].some((x) => DIRECT.test(x)));
  const lib = await import(path.join(ROOT, 'check', 'lib.mjs'));
  let pw;
  try { pw = lib.loadPlaywright(); } catch (e) { if (process.env.SU_REQUIRE_BROWSER === '1') { console.log('  ✗ playwright が無い'); process.exitCode = 1; return; } console.log('  ⏸ 省略（playwright が無い）'); console.log(`\n結果: ${pass} 合格 / ${fail} 失敗`); return; }
  const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
  let browser, srv, px;
  try { browser = await pw.chromium.launch(); } catch (e) { if (process.env.SU_REQUIRE_BROWSER === '1') { console.log('  ✗ ブラウザを開けない'); process.exitCode = 1; return; } console.log('  ⏸ 省略（ブラウザを開けない・' + String(e && e.message).split('\n')[0].slice(0, 80) + '）'); console.log(`\n結果: ${pass} 合格 / ${fail} 失敗`); return; }
  try {
    srv = await lib.startServer(ROOT);
    const ctx = await browser.newContext();
    let fakeHit = 0, fixtureHit = 0;
    await ctx.route(SB + '/rest/v1/rpc/fake_answer', (r) => { fakeHit++; return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}' }); });
    await ctx.route(SB + '/rest/v1/rpc/fall_through', (r) => r.fallback());
    await ctx.route('https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/**', (r) => { fixtureHit++; return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}' }); });
    const page = await ctx.newPage();
    await page.goto(srv.url + '/help.html');
    const before = lib.liveNetHits.length;
    const res = await page.evaluate(async (SB) => {
      const go = (u, o) => fetch(u, o).then((r) => 'ok:' + r.status, () => 'ng');
      return {
        live: await go(SB + '/functions/v1/device-seen', { method: 'POST', body: '{}' }),
        fake: await go(SB + '/rest/v1/rpc/fake_answer', { method: 'POST', body: '{}' }),
        fell: await go(SB + '/rest/v1/rpc/fall_through', { method: 'POST', body: '{}' }),
        gas: await go('https://script.google.com/macros/s/AKfyREAL/exec', { method: 'POST', body: '{}' }),
        gasWs: await go('https://script.google.com/a/macros/example.jp/s/AKfyWSREAL/exec', { method: 'POST', body: '{}' }),
        fixture: await go('https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/exec', { method: 'POST', body: '{}' }),
        own: await go('/su-backend.json'),
      };
    }, SB);
    console.log('A 横取りしていない本番への通信');
    t('Supabase の関数は止まる', res.live === 'ng', res.live);
    t('試験が fallback した Supabase の通信も止まる', res.fell === 'ng', res.fell);
    t('GAS も止まる', res.gas === 'ng', res.gas);
    t('Workspace の形の GAS も止まる', res.gasWs === 'ng', res.gasWs);
    t('止めた通信が記録に残る（4本）', lib.liveNetHits.length - before === 4, lib.liveNetHits.slice(before));
    t('記録に GAS の住所の印（デプロイの番号・ドメイン）を残さない', !lib.liveNetHits.slice(before).some((s) => /AKfy|example\.jp/.test(s)));
    console.log('B 試験の偽物');
    t('試験が横取りした通信は偽物が答える', res.fake === 'ok:200' && fakeHit === 1, [res.fake, fakeHit]);
    console.log('C 止めないもの');
    t('偽の住所（CHECK-FIXTURE-）は試験の偽物が答える', res.fixture === 'ok:200' && fixtureHit === 1, [res.fixture, fixtureHit]);
    t('同じサイトのファイルは読める', res.own === 'ok:200', res.own);
    await ctx.close();
    console.log('D newPage');
    const p2 = await browser.newPage();
    await p2.goto(srv.url + '/help.html');
    const r2 = await p2.evaluate((SB) => fetch(SB + '/rest/v1/rpc/device_config_get', { method: 'POST', body: '{}' }).then((r) => 'ok:' + r.status, () => 'ng'), SB);
    t('newPage で開いた画面からも止まる', r2 === 'ng', r2);
    console.log('E 名前の引き当ての止め（横取りを通らない通信の備え）');
    const ua = await p2.evaluate(() => navigator.userAgent);
    t('起動の引数に本番の名前を「無い」にする決まりが入っている', !!ua && process.argv.length > 0 && /--host-resolver-rules=[^\n]*supabase\.co[^\n]*script\.google\.com/.test(JSON.stringify(lib.__liveLaunchArgs || [])), lib.__liveLaunchArgs);
    await p2.close();
    console.log('F 通信が中継を通る環境（偽の中継・外へは出ない）');
    const seen = [];
    px = net.createServer((s) => { s.on('error', () => {}); s.once('data', (d) => { seen.push(String(d).split('\r\n')[0]); s.end('HTTP/1.1 403 Forbidden\r\n\r\n'); }); });
    await new Promise((r) => px.listen(0, '127.0.0.1', r));
    const at = 'http://127.0.0.1:' + px.address().port;
    const live = () => seen.filter((x) => /supabase\.co|script\.google/.test(x)).length;
    /* 横取りを通らない送り方だけを使う（WebSocket・ページを閉じる最中の sendBeacon と keepalive） */
    const out = async (b) => {
      const q = await b.newPage();
      const st = (await q.goto(srv.url + '/help.html')).status();
      const ws = await q.evaluate((h) => new Promise((done) => {
        addEventListener('pagehide', () => {
          navigator.sendBeacon(h + '/functions/v1/x', '1'); navigator.sendBeacon('https://script.google.com/macros/s/x/exec', '1');
          fetch(h + '/rest/v1/x', { method: 'POST', body: '1', keepalive: true }).catch(() => {});
        });
        const w = new WebSocket(h.replace('https:', 'wss:') + '/realtime/v1/websocket');
        w.onopen = () => done('open'); w.onerror = () => done('ng');
      }), SB);
      await q.goto(srv.url + '/login.html');
      await q.waitForTimeout(800);
      return ws + ' ' + st;
    };
    let got = '';
    const b3 = await pw.chromium.launch({ env: Object.assign({}, process.env, { HTTPS_PROXY: at, https_proxy: at, HTTP_PROXY: '', http_proxy: '', ALL_PROXY: '', all_proxy: '', NO_PROXY: '', no_proxy: '' }) });
    try { t('WebSocket はつながらない', (got = await out(b3)) === 'ng 200', got); } finally { await b3.close(); }
    t('WebSocket・ページを閉じる最中の送信が、中継まで出ない', live() === 0, seen);
    /* 裏づけ: 偽の中継を自分で渡した時は届く（数え方が効いている・渡した中継を外さない） */
    const b4 = await pw.chromium.launch({ proxy: { server: at, bypass: '127.0.0.1' } });
    try { got = await out(b4); } finally { await b4.close(); }
    const to = (h) => seen.filter((x) => x.includes(h)).length;
    t('裏づけ: 中継を自分で渡した時は、同じ画面からの同じ送信が偽の中継に届く（WebSocket と閉じる最中の送信の両方）', got === 'ng 200' && to('supabase.co') >= 2 && to('script.google.com') >= 1, [got, seen]);
  } finally {
    /* 途中で落ちても止まったままにならないように、全部ここで閉じる */
    if (px) px.close();
    if (srv && srv.close) srv.close();
    await browser.close();
  }
  console.log(`\n結果: ${pass} 合格 / ${fail} 失敗`);
  if (fail) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exit(1); });
