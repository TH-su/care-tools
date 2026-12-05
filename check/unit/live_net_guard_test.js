/* 試験のブラウザから本番（Supabase・GAS）へ通信が出ないことの試験（2026-12-05 新設）。
   守りたいこと（check/lib.mjs の loadPlaywright が置く「本番へ出かける通信の止め」）:
     A 試験が横取りしていない Supabase・GAS への通信は止まる（本番の共通 DB に届かない）
     B 試験が自分で横取りした通信は、今までどおり試験の偽物が答える（止めが先に効かない）
     C 偽の住所（/macros/s/CHECK-FIXTURE-…）と同じサイトのファイルは止めない
     D newPage（窓口を作らずに開く形）でも同じく止まる
   playwright・ブラウザが無い環境（構文と純関数の試験）では「⏸ 省略」と出す。業務の流れの試験（flow-check.yml）では SU_REQUIRE_BROWSER=1 で回し、開けなければ失敗にする。
     E ページを閉じる最中の要求・WebSocket は横取りを通らないので、起動の引数（--host-resolver-rules）で本番の名前を引けなくしている
   実行: node check/unit/live_net_guard_test.js */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

(async () => {
  const lib = await import(path.join(ROOT, 'check', 'lib.mjs'));
  let pw;
  try { pw = lib.loadPlaywright(); } catch (e) { if (process.env.SU_REQUIRE_BROWSER === '1') { console.log('  ✗ playwright が無い'); process.exitCode = 1; return; } console.log('  ⏸ 省略（playwright が無い）'); console.log(`\n結果: ${pass} 合格 / ${fail} 失敗`); return; }
  const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
  let browser;
  try { browser = await pw.chromium.launch(); } catch (e) { if (process.env.SU_REQUIRE_BROWSER === '1') { console.log('  ✗ ブラウザを開けない'); process.exitCode = 1; return; } console.log('  ⏸ 省略（ブラウザを開けない・' + String(e && e.message).split('\n')[0].slice(0, 80) + '）'); console.log(`\n結果: ${pass} 合格 / ${fail} 失敗`); return; }
  try {
    const srv = await lib.startServer(ROOT);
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
    if (srv.close) srv.close();
  } finally {
    await browser.close();
  }
  console.log(`\n結果: ${pass} 合格 / ${fail} 失敗`);
  if (fail) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
