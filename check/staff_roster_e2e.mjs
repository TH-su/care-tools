/* check/staff_roster_e2e.mjs — 職員マスタの「労働者名簿」（freee と同じ形）を本物の画面で印刷する通し試験（2026-12-25 新設）
 *   node check/staff_roster_e2e.mjs [--shots <保存先>]
 * 材料は check/fixtures/staff-master.mjs（架空の職員3名に架空の住所・生年月日を足す）。確かめること: 1人1枚（A4 縦）・はみ出さない・印刷の後に紙が空・保存を送らない・画面の例外 0 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, pdfPages, ensureDir } from './lib.mjs';
import * as fx from './fixtures/staff-master.mjs';
const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = parseArgs(process.argv.slice(2));
const OUT = ensureDir(path.resolve(String(args.shots || path.join(repoDir, 'check/out/staff_roster'))));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + String(JSON.stringify(e)).slice(0, 500)); } }
const STAFF = JSON.parse(JSON.stringify(fx.STAFF)), acts = [];
STAFF.forEach((s, i) => Object.assign(s, { legacyNo: 'A00' + (3 - i), address: '見本県見本市中央区見本町１丁目２−３−４０' + i, birthDate: '1983-04-0' + (i + 1), hireDate: '2015-07-01', gender: 'f' }));
STAFF[2].retireDate = '2020-03-31';
const srv = await startServer(repoDir), browser = await loadPlaywright().chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.route(fx.match, (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { b = {}; } acts.push(b.action || 'ping');
  route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b.action === 'list' ? { ok: true, ver: 1, rows: STAFF } : fx.respond(b)) }); });
for (const rt of fx.routes) await ctx.route(rt.match, rt.handle);
await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, fx.storage);
const page = await ctx.newPage(), errs = []; page.setDefaultTimeout(15000); page.on('pageerror', (e) => errs.push(e.message));
await page.goto(srv.url + '/staff-master.html');
await page.waitForFunction(() => typeof ST === 'object' && ST && ST.loaded);
await page.click('#tabIo');
await page.locator('#rstBtn').scrollIntoViewIfNeeded();
await page.locator('.cd:has(#rstBtn)').screenshot({ path: path.join(OUT, 'box.png') });
async function run(who, f) {
  await page.focus('#rstWho'); await page.selectOption('#rstWho', who); const n0 = await page.evaluate(() => window.__printed || 0); await page.click('#rstBtn'); await page.waitForFunction((n) => (window.__printed || 0) > n, n0);
  await page.emulateMedia({ media: 'print' });
  const r = await page.evaluate(() => { const p = [...document.querySelectorAll('#roster-print .rst')]; return { n: p.length, over: p.filter((e) => e.scrollHeight > e.clientHeight + 1).length, first: p[0].textContent }; });
  await page.emulateMedia({ media: null });
  await page.pdf({ path: path.join(OUT, f + '.pdf'), preferCSSPageSize: true }); r.pages = pdfPages(path.join(OUT, f + '.pdf'));
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint'))); r.left = await page.evaluate(() => document.getElementById('roster-print').textContent + document.body.className.includes('roster-print')); return r;
}
const a = await run('in', 'in'); t('在職中の全員: 退職した方を除く・1人1枚・No の順', a.n === 2 && a.pages === 2 && !a.over && a.first.includes('A002'), a);
const b = await run('all', 'all'); t('全員: 1人1枚', b.n === 3 && b.pages === 3, b);
const c = await run('S0001', 'one'); t('1人だけ', c.n === 1 && c.pages === 1 && c.first.includes('見本 甲'), c);
t('印刷の後に紙が空・印が外れる', a.left === 'false' && c.left === 'false', [a.left, c.left]);
t('保存を送らない・画面の例外 0', !acts.some((x) => /save|set|delete|import/i.test(x)) && !errs.length, [acts, errs]);
await browser.close(); srv.close && srv.close();
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
