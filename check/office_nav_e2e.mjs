/* check/office_nav_e2e.mjs — 勤怠管理・給与の「画面を切り替える小さいアイコンの列」と、勤怠管理のホームの「よく使う画面」のボタンの通し試験と撮影（2026-12-21 本人指示）
 *   node check/office_nav_e2e.mjs
 * 1. アイコンの列は出ているタブと同じ順・同じ名前で、絵は左のメニューと同じ・押すとその画面へ移る・今の画面に印
 * 2. ホームのボタンは8つ・押すとその画面へ移る・名前が切れない・描き直しても消えない
 * 3. 保存していない設定がある時は今までどおり確かめ、やめたら移らない
 * 4. 899px 以下と印刷では出さない・横はみ出し 0・画面のエラー 0
 * check/out/office_nav/ に絵を残す。★架空データだけ。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as KF from './fixtures/kintai.mjs';
import * as PF from './fixtures/payroll.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = ensureDir(path.join(HERE, 'out', 'office_nav'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };
const srv = await startServer(path.join(HERE, '..'));
const browser = await chromium.launch();

async function open(html, opt = {}) {
  const FX = html === 'kintai.html' ? KF : PF;
  const ctx = await browser.newContext({ viewport: opt.viewport || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', colorScheme: opt.dark ? 'dark' : 'light' });
  await ctx.addInitScript((s) => { for (const k in s) localStorage.setItem(k, s[k]); }, Object.assign({}, FX.storage, { kintai_tab: 'home' }));
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  const page = await ctx.newPage(), errs = [];
  await page.clock.setFixedTime(FIXED_TIME);
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(srv.url + '/' + html);
  await page.waitForSelector(html === 'kintai.html' ? '#g-main .hflow, #g-main .cd' : '#p-main > *', { timeout: 20000 });
  return { ctx, page, errs };
}
const read = (page) => page.evaluate(() => {
  const app = document.getElementById('g-app') || document.getElementById('p-app');
  const nm = (b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join('').trim();
  const mask = (b) => { const c = getComputedStyle(b, '::before'); return c.webkitMaskImage || c.maskImage; };
  const tabs = [...app.querySelectorAll(':scope > .tabs > button')].filter((b) => !b.hidden), nav = [...app.querySelectorAll(':scope > .sul-nav > button')];
  return { tabs: tabs.map(nm), nav: nav.map((b) => b.getAttribute('aria-label').replace(/（[^（）]*\d+ ?[件人]）$/, '')), cnt: [tabs, nav].map((l) => l.map((b) => { const s = b.querySelector('.tab-n, .sul-nn'); return s && !s.hidden && s.textContent.trim() !== '0' ? s.textContent.trim() : ''; }).join()), same: tabs.every((b, i) => nav[i] && mask(b) === mask(nav[i])), masks: new Set(nav.map(mask)).size,
    dot: nav.filter((b) => /circle cx='12' cy='12' r='3'\/%3E%3C\/svg/.test(mask(b))).map((b) => b.getAttribute('aria-label')), cur: nav.filter((b) => b.getAttribute('aria-current') === 'page').map((b) => b.getAttribute('aria-label')),
    small: nav.filter((b) => b.getBoundingClientRect().width < 32).length, over: document.documentElement.scrollWidth - innerWidth };
});
const shown = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((x) => x.getClientRects().length).length, sel);
const waitCur = (page, name) => page.waitForFunction((n) => { const c = document.querySelector('.sul-nav > button[aria-current="page"]'); return c && c.getAttribute('aria-label').replace(/（[^（）]*\d+ ?[件人]）$/, '') === n; }, name, { timeout: 5000 });

async function navCase(html, label) {
  const { ctx, page, errs } = await open(html);
  await page.waitForFunction(() => document.querySelectorAll('.sul-nav > button').length > 0);
  await page.waitForTimeout(600);   /* 後から足すタブを拾う間（0.4 秒ごと） */
  const r = await read(page);
  t(label + ': 列は出ているタブと同じ順・同じ名前', r.nav.length >= 7 && r.nav.join() === r.tabs.join(), r);
  t(label + ': 絵は左のメニューと同じで、全部ちがう絵・点の印のままの物は無い', r.same && r.masks === r.nav.length && !r.dot.length, { dot: r.dot, masks: r.masks, n: r.nav.length });
  t(label + ': 押す所は 32px 以上・横はみ出し 0', r.small === 0 && r.over <= 0, r);
  t(label + ': 件数の札は左のメニューの札と同じ数', r.cnt[0] === r.cnt[1] && (html !== 'kintai.html' || /\d/.test(r.cnt[1])), r.cnt);
  const miss = [];
  for (const n of r.nav.slice().reverse()) {
    await page.click('.sul-nav > button[aria-label^="' + n + '"]');
    try { await waitCur(page, n); } catch (e) { miss.push(n); }
    const sel = await page.evaluate(() => { const b = document.querySelector('.tabs > button[aria-selected="true"]'); return b ? [...b.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue).join('').trim() : ''; });
    if (sel !== n) miss.push(n + '→' + sel);
  }
  t(label + ': どのアイコンも押すとその画面へ移り、印も移る', !miss.length, miss);
  /* タブの名前が後から変わっても、焦点を置いたアイコンは残る（反証 2026-12-21） */
  await page.focus('.sul-nav > button:last-child');
  await page.evaluate(() => { const b = document.querySelector('.tabs > button[role="tab"]'); b.firstChild.nodeValue = b.firstChild.nodeValue.trim() + ' 1'; });
  await page.waitForFunction(() => / 1$/.test(document.querySelector('.sul-nav > button').getAttribute('aria-label')), null, { timeout: 3000 });
  t(label + ': タブの名前が変わると列の名前も追いつき、キーボードの焦点は残る', await page.evaluate(() => document.activeElement === document.querySelector('.sul-nav > button:last-child')));
  await page.hover('.sul-nav > button:last-child');
  t(label + ': マウスを乗せると名前が出る', await page.evaluate(() => getComputedStyle(document.querySelector('.sul-nav > button:last-child'), '::after').visibility) === 'visible');
  await page.screenshot({ path: path.join(OUT, html.replace('.html', '') + '_nav_pc.png') });
  await page.focus('.sul-nav > button:last-child'); await page.keyboard.press('Escape');
  t(label + ': 名前は Esc で消せる', await page.evaluate(() => getComputedStyle(document.querySelector('.sul-nav > button:last-child'), '::after').visibility) === 'hidden');
  await page.emulateMedia({ media: 'print' });
  t(label + ': 紙には出さない', await shown(page, '.sul-nav, .sul-qk') === 0);
  t(label + ': 画面のエラー 0', !errs.length, errs);
  await ctx.close();
}
async function homeCase() {
  const { ctx, page, errs } = await open('kintai.html');
  await page.waitForSelector('.sul-qk > button');
  await page.waitForTimeout(800);
  const q = await page.$$eval('.sul-qk > button', (bs) => bs.map((b) => ({ n: b.textContent, h: b.getBoundingClientRect().height, y: b.getBoundingClientRect().top, cut: b.scrollWidth > b.clientWidth + 1 })));
  t('ホーム: よく使う画面が8つ・1列・44px 以上・名前が切れない', q.length === 8 && q.every((x) => x.h >= 44 && x.y === q[0].y && !x.cut), q);
  const y = await page.evaluate(() => ({ act: document.querySelector('.hf-act').getBoundingClientRect().bottom, box: document.querySelector('.hbox .ht').getBoundingClientRect().bottom }));
  t('ホーム: 次に押すボタンと知らせの箱の見出しが最初の画面（900px）に残る', y.act <= 900 && y.box <= 900, y);
  await page.screenshot({ path: path.join(OUT, 'kintai_home_pc.png') });
  await page.click('#g-reload'); await page.waitForTimeout(1200);
  t('ホーム: 読み直しても消えない・二重にならない', await page.locator('.sul-qk').count() === 1 && await page.locator('.sul-nav').count() === 1);
  const miss = [];
  for (const x of q) {
    await page.click('.sul-qk > button:has-text("' + x.n + '")');
    try { await waitCur(page, x.n); } catch (e) { miss.push(x.n); }
    await page.click('.sul-nav > button[aria-label="ホーム"]'); await page.waitForSelector('.sul-qk > button');
  }
  t('ホーム: どのボタンも押すとその画面へ移る', !miss.length, miss);
  t('ホーム: 画面のエラー 0', !errs.length, errs);
  await ctx.close();
}
async function dirtyCase() {
  const { ctx, page } = await open('kintai.html');
  await page.click('.tabs [data-tab="settings"]');
  const el = page.locator('#g-main input[type="number"]:visible, #g-main input[type="text"]:visible').first();
  await el.waitFor(); await el.fill('7'); await el.dispatchEvent('change');
  let asked = 0; page.on('dialog', (d) => { asked++; d.dismiss(); });
  await page.click('.sul-nav > button[aria-label="ホーム"]'); await page.waitForTimeout(600);
  const dlg = await page.locator('dialog[open], [role="alertdialog"]').count();
  t('保存していない設定がある時は確かめ、答えるまで設定の画面のまま', (asked > 0 || dlg > 0) && (await page.getAttribute('.tabs button[data-tab="settings"]', 'aria-selected')) === 'true', { asked, dlg });
  await ctx.close();
}
async function narrowCase() {
  for (const [w, h, on] of [[900, 800, 1], [899, 800, 0], [390, 800, 0]]) {
    const { ctx, page } = await open('kintai.html', { viewport: { width: w, height: h } });
    await page.waitForTimeout(900);
    const n = await shown(page, '.sul-nav, .sul-qk'), over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    t('幅 ' + w + ': ' + (on ? '出す' : '出さない') + '・横はみ出し 0', (on ? n === 2 : n === 0) && over <= 0, { n, over });
    if (on) t('幅 ' + w + ': アイコンの列は1段', await page.$$eval('.sul-nav > button', (bs) => new Set(bs.map((b) => b.getBoundingClientRect().top)).size) === 1);
    await page.screenshot({ path: path.join(OUT, 'kintai_home_' + w + '.png') });
    await ctx.close();
  }
  const k = await open('kintai.html', { dark: true }); await k.page.waitForTimeout(900);
  await k.page.screenshot({ path: path.join(OUT, 'kintai_home_dark.png') }); await k.ctx.close();
  const { ctx, page } = await open('payroll.html', { dark: true }); await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, 'payroll_dark.png') }); await ctx.close();
}
try {
  await Promise.all([navCase('kintai.html', '勤怠管理'), navCase('payroll.html', '給与'), homeCase(), dirtyCase(), narrowCase()]);
} catch (e) { fail++; console.log('  ✗ 途中で止まった → ' + (e && e.stack || e)); }
await browser.close(); srv.close && srv.close();
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
