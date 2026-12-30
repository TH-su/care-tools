/* check/gate_print_e2e.mjs — 開けない時の覆い（su-app-gate.js）が出ている間は、刷っても下の画面が紙に出ないことを確かめる（2026-12-30 本人指示）
 *   node check/gate_print_e2e.mjs
 * 覆いの部品を読む全部の画面を開き、覆いを出した形（箱 #su-app-gate と html の印 sug-on・見た目は本物の su-app-gate.css）にして、
 * 紙の見た目（印刷）で body の直下の部品が覆いのほかに1つも出ていないことを見る。画面の印刷の CSS（!important つき）が覆いの決まりに勝って紙が漏れる道の見張り。
 * 個別機能訓練計画書は架空の2名で紙（計画書・書類一式）を出してから覆い、本当の印刷（PDF）の字も見る。ネットへは出ない。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { loadPlaywright, startServer, pdfPages } from './lib.mjs';
import * as fx from './fixtures/training-plan.mjs';
const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + String(JSON.stringify(e)).slice(0, 600)); } }
const pages = fs.readdirSync(repoDir).filter((f) => /\.html$/.test(f) && /su-app-gate\.js/.test(fs.readFileSync(path.join(repoDir, f), 'utf8'))).sort();
const srv = await startServer(repoDir), browser = await loadPlaywright().chromium.launch();
/* 覆いを出した形にする（部品の show と同じ: 箱を body の末尾に足し、html に印を付ける） */
const gateOn = (page) => page.evaluate(async () => {
  if (!document.querySelector('link[href*="su-app-gate.css"]')) {
    await new Promise((res) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'su-app-gate.css'; l.onload = res; l.onerror = res; document.head.appendChild(l); });
  }
  let d = document.getElementById('su-app-gate');
  if (!d) { d = document.createElement('div'); d.id = 'su-app-gate'; d.className = 'sug'; const c = document.createElement('div'); c.className = 'sug-cd'; c.textContent = '覆いの試験'; d.appendChild(c); document.body.appendChild(d); }
  document.documentElement.classList.add('sug-on');
});
const leak = (page) => page.evaluate(() => Array.prototype.filter.call(document.body.children, (el) => el.id !== 'su-app-gate' && !/^(SCRIPT|STYLE|LINK|TEMPLATE|NOSCRIPT)$/.test(el.tagName) && getComputedStyle(el).display !== 'none')
  .map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(/\s+/)[0] : '')));

/* 1. 覆いの部品を読む全部の画面 */
t('覆いの部品を読む画面が見つかる（' + pages.length + '画面）', pages.length >= 10, pages.length);
const bad = [];
for (const f of pages) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route((u) => !String(u).startsWith(srv.url), (route) => route.abort());
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  try {
    await page.goto(srv.url + '/' + f, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    await gateOn(page);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.emulateMedia({ media: 'print' });
    const out = await leak(page);
    if (out.length) bad.push(f + ': ' + out.join(' '));
  } catch (e) { bad.push(f + ': 開けませんでした（' + String(e && e.message).slice(0, 80) + '）'); }
  await ctx.close();
}
t('どの画面も、覆いが出ている間は紙に覆いのほかの部品が出ない', bad.length === 0, bad);

/* 2. 個別機能訓練計画書: 紙を出してから覆い、本当の印刷の字を見る */
{
  const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-print-'));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(fx.match, (route) => { let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { b = {}; }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(fx.respond(b)) }); });
  for (const rt of fx.routes) await ctx.route(rt.match, rt.handle);
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, fx.storage);
  const page = await ctx.newPage(); page.setDefaultTimeout(20000);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(srv.url + '/training-plan.html');
  await page.waitForSelector('button[data-id="T01"]');
  let n = 0;
  const real = async () => { const f = path.join(TMP, 'p' + (++n) + '.pdf'); await page.emulateMedia({ media: null }); await page.pdf({ path: f, printBackground: true });
    let text = null; try { text = execFileSync('pdftotext', [f, '-'], { encoding: 'utf8' }); } catch (e) { text = null; } return { pages: pdfPages(f), text }; };
  const clean = (r) => r.pages === 1 && (r.text === null || (/覆いの試験/.test(r.text) && !/架空|見本|計画書】|作成日/.test(r.text)));
  const off = () => page.evaluate(() => { document.getElementById('su-app-gate').remove(); document.documentElement.classList.remove('sug-on'); });
  await page.click('button[data-id="T01"]');
  await page.waitForFunction(() => document.getElementById('scr-edit').classList.contains('on'));
  await page.click('.bnav button[data-scr="scr-print"]');
  await page.waitForSelector('#sheetHost .tp-sheet');
  await gateOn(page);
  const a = await real();
  t('計画書の印刷の画面を覆っている間の本当の印刷は、覆いだけの1ページ（氏名・計画書は出ない）', clean(a), { pages: a.pages, text: a.text && a.text.slice(0, 120) });
  await off();
  await page.click('.bnav button[data-scr="scr-kasan"]');
  await page.waitForSelector('#pkWho option[value="T02"]', { state: 'attached' });
  await page.selectOption('#pkWho', 'T02');
  await page.click('#btnPkMake');
  await page.waitForSelector('#packHost .pk-page');
  await gateOn(page);
  const b = await real();
  t('書類一式を覆っている間の本当の印刷も、覆いだけの1ページ', clean(b), { pages: b.pages, text: b.text && b.text.slice(0, 120) });
  await off();
  const c = await real();
  t('覆いを外せば、書類一式の紙は今までどおり出る', c.pages >= 2 && (c.text === null || /書類一式/.test(c.text)), { pages: c.pages });
  t('画面の例外 0', errs.length === 0, errs);
  await ctx.close();
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 片付けられなくても試験の結果は変えない */ }
}
await browser.close(); await srv.close();
console.log('\n覆いの間の印刷の通しの試験: ' + pass + ' 件成功・' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
