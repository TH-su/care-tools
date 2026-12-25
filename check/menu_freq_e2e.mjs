/* check/menu_freq_e2e.mjs — メニューの「よく使う」の段（2026-12-08 本人指示）を本物のブラウザで確かめる
 *
 *   node check/menu_freq_e2e.mjs [--shots <保存先>]
 *
 * 本物の Chromium で index.html を開き、ログイン（su-auth.js）とメニューの設定の読み取り（menu_get）だけを偽物に差し替える。
 *   確かめること:
 *     1 管理者でログインし、この端末で押した回数がある時は、先頭に「よく使う」の段が出る（回数の多い順・6つまで・下の区分はそのまま）
 *     2 タイルを押すと、その鍵で回数が1つ増える（端末の中だけ・数える時に外への通信が出ない）
 *     3 管理者が「固定の並び」（hide[役割] に '#freq'）にした役割では出ない
 *     4 ログインしていない端末では出ない・押しても数えない
 *     5 iPhone の幅でも横にはみ出さない（印刷の紙には段を出さない＝2e）
 * データはすべて架空。外への通信はしない（Supabase は全部横取り）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const shots = args.shots ? path.resolve(args.shots) : '';
const { chromium } = loadPlaywright();

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info).slice(0, 400)); }
}

/* ログインの偽物。menu_get だけ答え、ほかの呼び出しは「関数が無い」で断る */
function fakeAuth(role, config) {
  return `(function(){var S={SIGNED_OUT:'signed_out',DENIED:'denied',MFA_ENROLL:'mfa_enroll',MFA_VERIFY:'mfa_verify',OK:'ok',ERROR:'error'};
  var cfg=${JSON.stringify(config)};
  var c={auth:{getSession:function(){return Promise.resolve({data:{session:{user:{id:'x'}}}});}},
    rpc:function(n){window.__rpc=(window.__rpc||[]).concat([n]);if(n==='menu_get')return Promise.resolve({data:{ok:true,role:'${role}',config:cfg,updatedAt:null,name:''}});return Promise.resolve({error:{code:'PGRST202',message:n}});},
    from:function(){var q={select:function(){return q;},eq:function(){return q;},order:function(){return q;},limit:function(){return Promise.resolve({data:[],error:null});},gte:function(){return q;}};return q;}};
  window.SUAuth={STATUS:S,ROLE_LABEL:{admin:'管理者',office:'事務所',field:'現場'},client:function(){return c;},
    check:function(){return Promise.resolve({status:S.OK,role:'${role}',roleLabel:'',email:'kakuu@example.com',mfa:true,label:''});}};})();`;
}

const srv = await startServer(repoDir);
const browser = await chromium.launch();
const COUNTS = { 'facesheet.html': 9, 'shift-app.html': 7, 'weight-record.html': 5, 'care-schedule.html': 4, 'genogram.html': 3, 'patch-calendar.html': 2, 'supplies.html': 1, 'help.html': 40 };

async function openMenu({ login = true, role = 'admin', config = null, freq = { admin: COUNTS }, viewport = { width: 1280, height: 900 } } = {}) {
  const state = { external: [], errors: [] };
  const context = await browser.newContext({ viewport });
  await context.route('**/su-auth.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: fakeAuth(role, config) }));
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => { state.external.push(route.request().url()); return route.abort(); });
  await context.addInitScript((o) => {
    if (sessionStorage.getItem('__seeded')) return;   // 押した後に開き直した時は入れ直さない
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem('su_device_role', 'office');
    if (o.login) {
      localStorage.setItem('sb-jhbernqawjrzqwrmqrih-auth-token', '{"架空":"ログインの記録の印"}');
      localStorage.setItem('su_menu_v1', JSON.stringify({ role: o.role, config: o.config, at: '2026-12-08T00:00:00Z' }));
    }
    localStorage.setItem('su_menu_freq', JSON.stringify({ v: 1, r: o.freq }));
  }, { login, role, config, freq });
  const page = await context.newPage();
  page.on('pageerror', (e) => state.errors.push(String(e.message).slice(0, 160)));
  await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(600);
  return { context, page, state };
}
const firstSec = (page) => page.evaluate(() => {
  const s = document.querySelector('#menu section.sec');
  return s ? { id: s.getAttribute('aria-labelledby'), title: s.querySelector('h2').textContent, tiles: Array.from(s.querySelectorAll('a.tile')).map((a) => a.getAttribute('data-key') || a.getAttribute('href')) } : null;
});
const restOrder = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#menu section.sec')).filter((s) => s.getAttribute('aria-labelledby') !== 'sec-freq')
  .map((s) => Array.from(s.querySelectorAll('a.tile')).map((a) => a.getAttribute('href')).join('|')).join('/'));
const freqStore = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('su_menu_freq') || 'null'));

console.log('\n— 1・2. 管理者・回数あり —');
{
  const { context, page, state } = await openMenu();
  const f = await firstSec(page);
  t('1a 先頭に「よく使う」の段が出る', f && f.id === 'sec-freq' && /よく使う/.test(f.title), f);
  t('1b 回数の多い順に6つ（使い方・困った時は入れない）', f && f.tiles.join() === 'facesheet.html,shift-app.html,weight-record.html,care-schedule.html,genogram.html,patch-calendar.html', f && f.tiles);
  const base = await openMenu({ freq: { admin: {} } });
  t('1c 下の区分の並びは、回数が無い時と同じ', (await restOrder(page)) === (await restOrder(base.page)) && (await firstSec(base.page)).id !== 'sec-freq', '');
  await base.context.close();
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, 'menu_freq_pc.png'), fullPage: false }); }
  const before = state.external.length;
  await page.evaluate(() => { document.addEventListener('click', (e) => { if (e.target.closest('a.tile')) e.preventDefault(); }, true); });
  await page.click('#menu section.sec a.tile[href="weight-record.html"]');
  await page.click('#menu section.sec:not([aria-labelledby="sec-freq"]) a.tile[href="weight-record.html"]');
  const fs2 = await freqStore(page);
  t('2a 押すとその鍵で数える（よく使うの写しも下の区分のボタンも同じ鍵）', fs2 && fs2.r.admin['weight-record.html'] === 7, fs2 && fs2.r.admin);
  t('2b 数えた時に外への通信が出ない', state.external.length === before, state.external.slice(before));
  t('2c 端末に残す中身はボタンの鍵と回数だけ', fs2 && Object.keys(fs2).join() === 'v,r' && Object.values(fs2.r).every((m) => Object.entries(m).every(([k, n]) => /\.html/.test(k) && Number.isInteger(n))), fs2);
  t('2d 画面のエラーが出ない', state.errors.length === 0, state.errors);
  await page.emulateMedia({ media: 'print' });
  const pr = await page.evaluate(() => getComputedStyle(document.querySelector('section.sec-freq')).display);
  t('2e 印刷の紙には出さない（画面だけ）', pr === 'none', pr);
  await page.emulateMedia({ media: 'screen' });
  await context.close();
}

console.log('\n— 3. 固定の並び —');
{
  const { context, page } = await openMenu({ config: { ver: 1, hide: { admin: ['#freq'] } } });
  const f = await firstSec(page);
  t('3a 管理者が固定の並びにした役割では出ない', f && f.id !== 'sec-freq', f);
  await context.close();
  const o = await openMenu({ role: 'office', config: { ver: 1, hide: { admin: ['#freq'] } }, freq: { office: COUNTS } });
  const f2 = await firstSec(o.page);
  t('3b ほかの役割（事務所）は出る', f2 && f2.id === 'sec-freq', f2);
  await o.context.close();
}

console.log('\n— 4. ログインしていない端末 —');
{
  const { context, page } = await openMenu({ login: false });
  const f = await firstSec(page);
  t('4a 出ない', f && f.id !== 'sec-freq', f);
  await page.evaluate(() => { document.addEventListener('click', (e) => { if (e.target.closest('a.tile')) e.preventDefault(); }, true); });
  await page.click('#menu a.tile[href="weight-record.html"]');
  const fs2 = await freqStore(page);
  t('4b 押しても数えない', fs2 && fs2.r.admin['weight-record.html'] === 5, fs2);
  await context.close();
}

console.log('\n— 5. iPhone の幅 —');
{
  const { context, page } = await openMenu({ viewport: { width: 375, height: 812 } });
  const f = await firstSec(page);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  t('5a 出て、横にはみ出さない', f && f.id === 'sec-freq' && over <= 0, [f && f.id, over]);
  if (shots) await page.screenshot({ path: path.join(shots, 'menu_freq_iphone.png'), fullPage: false });
  await context.close();
}

await browser.close();
await srv.close();
console.log(`\nmenu_freq_e2e: ${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
