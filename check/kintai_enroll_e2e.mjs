/* check/kintai_enroll_e2e.mjs — 打刻の後の「スマホに登録」と、勤怠管理の「スマホの登録の進み具合」・配る紙の通し試験と撮影（2026-12-31・統合 0293）
 *   node check/kintai_enroll_e2e.mjs
 *   A. 打刻の画面: 完了 → パスコード →（はじめのままなら変える）→ QR。QR の中身を読み戻す・氏名なし・端末に残さない・2台の幅ではみ出し 0
 *   B. 勤怠管理: 数・確かめ待ち・確かめる・取り消すへの道・確かめられない人・紙に出ない
 *   C. 配る紙: A4 1枚・ほかの節が刷られない
 * ★架空データだけ。絵は check/out/kintai_enroll/ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_enroll'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const HEX = 'ab12'.repeat(10);
const PEOPLE = [['sK01', '見本 一郎', 'facility'], ['sK02', '見本 二美', 'visit'], ['sK03', '見本 三太', 'day']];
const DEV = () => [
  { id: 11, staff_id: 'sK01', state: 'active', created_at: '2025-11-01T01:00:00Z', last_used_at: '2025-11-02T01:00:00Z', revoked_at: null, via: 'admin', confirmed: true, confirmed_at: null },
  { id: 12, staff_id: 'sK02', state: 'active', created_at: '2026-01-14T00:05:00Z', last_used_at: '2026-01-14T00:06:00Z', revoked_at: null, via: 'tablet', confirmed: false, confirmed_at: null }];

async function open(browser, base, o) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }, o.view || {}));
  await ctx.addInitScript((s) => { try { for (const k in s) if (localStorage.getItem(k) === null) localStorage.setItem(k, s[k]); } catch (e) { /* 既定 */ } }, Object.assign({}, FX.storage, { kintai_tab: 'staff' }, o.storage || {}));
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  const calls = [], st = o.st || {};
  await ctx.route(FX.URL + '/**', (route) => {
    const req = route.request(), u = req.url();
    if (req.method() === 'OPTIONS') return route.fallback();
    const json = (v, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(v) });
    const m = /\/rpc\/([a-z_0-9]+)/.exec(u), name = m ? m[1] : '';
    let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
    if (name) calls.push({ name, p });
    if (o.role && name === 'my_account') return json({ role: o.role, mfa: false });
    if (o.role && /\/rest\/v1\/allowed_accounts/.test(u)) return json({ role: o.role, label: '' });
    if (o.role && name === 'app_access_mine') return json({ ok: true, role: o.role, rules: null, mine: null, updatedAt: null });
    if (name === 'kintai_clock_roster') return json({ ok: true, staff: PEOPLE.map((x, i) => ({ id: x[0], name: x[1], office: x[2], hire_order: i + 1, kana_order: i + 1, kana_row: 6 })) });
    if (name === 'kintai_clock_recent') return json({ ok: true, items: [], rows: [] });
    if (name === 'kintai_clock_check') return json(p.p_code === st.pass ? { ok: true, staff: { id: 'sK01', name: '見本 一郎', office: 'facility', state: 'none', today: false, on_shift: false } } : { ok: false, error: 'notfound' });
    if (name === 'kintai_clock_punch') return json({ ok: true, name: '見本 一郎', at: new Date().toISOString(), dup: false });
    if (name === 'kintai_clock_enroll') {
      if (p.p_code !== st.pass) return json({ ok: false, error: 'mismatch' });
      if (st.initial && !p.p_new) return json({ ok: false, error: 'initial' });
      return json({ ok: true, code: HEX, expiresAt: '2099-01-01T00:00:00Z', changed: !!p.p_new });
    }
    if (name === 'kintai_requests_list') return json({ ok: true, rows: [], pending: 0, month_confirmed: 0, active_staff: 3 });
    if (name === 'kintai_notices_list') return json({ ok: true, rows: [] });
    if (name === 'kintai_self_devices') return json({ ok: true, can_confirm: o.canConfirm !== false, devices: st.dev, codes: [] });
    if (name === 'kintai_self_devices_confirm') { st.dev.forEach((d) => { if (p.p_ids.indexOf(d.id) >= 0) { d.confirmed = true; d.confirmed_at = '2026-01-14T01:00:00Z'; } }); return json({ ok: true, n: p.p_ids.length }); }
    return route.fallback();
  });
  const page = await ctx.newPage(), errs = [];
  if (o.fixed) await page.clock.setFixedTime(FIXED_TIME);
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(base + o.page);
  return { ctx, page, errs, calls };
}
const over = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
async function pass4(page, s) { await page.waitForTimeout(900); for (const c of s) await page.click('#k-panel [data-k="' + c + '"]'); await page.click('#k-panel [data-k="ok"]'); }

const server = await startServer(path.join(HERE, '..'));
const browser = await chromium.launch();
async function clock(vn, view, initial) {
  const st = { pass: '1234', initial };
  const { ctx, page, errs, calls } = await open(browser, server.url, { page: '/kintai-clock.html', role: 'field', storage: { su_device_role: 'field' }, view: { viewport: view }, st });
  await page.waitForSelector('[data-g="in"]:visible', { timeout: 20000 }); await page.waitForTimeout(900);
  await page.click('[data-g="in"]'); await page.waitForSelector('.names .nm'); await page.waitForTimeout(900);
  await page.locator('.names .nm').first().click(); await page.waitForSelector('main[data-v="pass"]');
  await pass4(page, '1234');
  await page.waitForSelector('#k-panel [data-k="enr"]', { timeout: 10000 });
  const b = await page.$eval('#k-panel [data-k="enr"]', (x) => { const r = x.getBoundingClientRect(); return { h: r.height, in: r.top >= 0 && r.bottom <= innerHeight, two: !!document.querySelector('#k-panel [data-k="undo"]') }; });
  t('A ' + vn + ': 完了の画面で「スマホに登録」が見えて押せる・取り消すも今までどおり', b.h >= 44 && b.in && b.two && await over(page) <= 0, b);
  t('A ' + vn + ': 押す前は QR の部品を読まない', await page.evaluate(() => !window.SUQr));
  await page.screenshot({ path: path.join(OUT, 'done-' + vn + '.png') });
  await page.waitForTimeout(700); await page.click('#k-panel [data-k="enr"]'); await page.waitForSelector('main[data-v="enr"]');
  await page.screenshot({ path: path.join(OUT, 'pass-' + vn + '.png') });
  await pass4(page, '1234');
  if (initial) {
    await page.waitForFunction(() => /はじめのパスコードのまま/.test((document.getElementById('k-lbl') || {}).textContent));
    await page.screenshot({ path: path.join(OUT, 'new-' + vn + '.png') });
    t('A ' + vn + ': 新しいパスコードの画面ではみ出さない', await over(page) <= 0);
    await pass4(page, '7788'); await page.waitForFunction(() => /もう一度入れて/.test((document.getElementById('k-lbl') || {}).textContent)); await pass4(page, '7788');
  }
  await page.waitForSelector('main[data-v="qr"] .qr svg', { timeout: 10000 });
  await page.screenshot({ path: path.join(OUT, 'qr-' + vn + '.png') });
  const q = await page.evaluate(async (hex) => {
    const main = document.querySelector('main').textContent, want = new URL('kintai-self.html', location.href).href + '#c=' + hex;
    const s = document.querySelector('.qr svg'), r = s.getBoundingClientRect();
    return { same: s.innerHTML === window.SUQr.svg(want, { px: 300, label: s.getAttribute('aria-label') || '' }).innerHTML, w: r.width, in: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0, name: /見本/.test(main), ls: JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)), url: location.href };
  }, HEX);
  t('A ' + vn + ': QR は「自分の勤怠」の登録の住所・全部見える・氏名なし', q.same && q.in && q.w >= 180 && !q.name && await over(page) <= 0, q);
  t('A ' + vn + ': 番号・氏名・パスコードを端末と住所に残さない', !q.ls.includes(HEX) && !/見本/.test(q.ls) && !/"1234"|7788/.test(q.ls) && !q.url.includes(HEX));
  const c = calls.filter((x) => x.name === 'kintai_clock_enroll');
  t('A ' + vn + ': 送った回数と中身', c.length === (initial ? 2 : 1) && c.every((x) => Object.keys(x.p).sort().join() === 'p_client_id,p_code,p_device,p_new'), c);
  await page.waitForTimeout(900); await page.click('#k-panel [data-k="home"]'); await page.waitForSelector('main[data-v="home"]');
  t('A ' + vn + ': 閉じると QR が消えて待受・エラー 0', await page.locator('.qr svg').count() === 0 && errs.length === 0, errs);
  await ctx.close();
}
try {
  await Promise.all([
    clock('ipad', { width: 1194, height: 834 }, true), clock('ipad-tate', { width: 820, height: 1180 }, false), clock('phone', { width: 390, height: 844 }, true),
    (async () => {
      const st = { dev: DEV() };
      const { ctx, page, errs, calls } = await open(browser, server.url, { page: '/kintai.html', fixed: true, st });
      await page.waitForSelector('#g-enr .enr-n', { timeout: 20000 });
      const x = await page.textContent('#g-enr');
      t('B 数: 登録済み 2／3・確かめ待ち 1・30日使っていない 1', /2 人／3 人/.test(x) && /1 台本人への確かめ待ち/.test(x) && /1 人登録したが30日/.test(x), x.slice(0, 300));
      await page.check('[data-enr="12"]');
      await page.click('#g-enr-all summary'); await page.waitForTimeout(100);
      await page.click('[data-act="enr-reload"]'); await page.waitForTimeout(600);
      t('B 読み直しても ✔︎ と開いた一覧が残る', await page.isChecked('[data-enr="12"]') && await page.$eval('#g-enr-all', (d) => d.open));
      await page.locator('#g-enr').screenshot({ path: path.join(OUT, 'admin.png') });
      await page.emulateMedia({ media: 'print' }); t('B 紙には出さない', !(await page.isVisible('#g-enr'))); await page.emulateMedia({ media: 'screen' });
      await page.click('#g-enr-go'); await page.waitForSelector('dialog.sud-dlg[open]', { timeout: 10000 });
      t('B 確かめの窓に氏名と登録の日時が出る', /見本 二美 さん（2026\/1\/14 9:05 に登録）/.test(await page.textContent('dialog.sud-dlg[open] .sud-msg')));
      await page.keyboard.press('Enter');   /* 時計を止めた画面では押下を受けないため（kintai_review_e2e と同じ） */
      await page.waitForFunction(() => /0 台本人への/.test((document.getElementById('g-enr') || {}).textContent), null, { timeout: 10000 });
      const c = calls.filter((q) => q.name === 'kintai_self_devices_confirm');
      t('B 確かめると1回だけ送り、確かめ待ちが 0 になる', c.length === 1 && JSON.stringify(c[0].p) === '{"p_ids":[12]}' && /0 台本人への/.test(await page.textContent('#g-enr')), c);
      await page.locator('#g-enr-all [data-act="sp-list"][data-sid="sK02"]').click(); await page.waitForTimeout(300);
      t('B スマホの一覧に登録の道が出る', /打刻のタブレット（確かめ済み/.test(await page.textContent('body')));
      await page.screenshot({ path: path.join(OUT, 'list.png') });
      const ls = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
      t('B 端末に氏名を残さない・エラー 0', !/見本 (一郎|二美|三太)/.test(ls) && errs.length === 0, errs);
      await ctx.close();
    })(),
    (async () => {
      const { ctx, page, errs } = await open(browser, server.url, { page: '/kintai.html', fixed: true, st: { dev: DEV() }, canConfirm: false, view: { viewport: { width: 390, height: 844 } } });
      await page.waitForSelector('#g-enr .enr-n', { timeout: 20000 });
      t('B 確かめられない人には ✔︎ が無く理由が出る・390px ではみ出し 0', await page.locator('[data-enr]').count() === 0 && /管理者と総務/.test(await page.textContent('#g-enr')) && await over(page) <= 0 && errs.length === 0, [await over(page), errs]);
      await page.locator('#g-enr').screenshot({ path: path.join(OUT, 'office-phone.png') });
      await ctx.close();
      const h = await open(browser, server.url, { page: '/kintai.html', fixed: true, st: { dev: DEV() }, storage: { kintai_tab: 'home' } });
      await h.page.waitForFunction(() => /スマホの登録の確かめ待ち/.test((document.getElementById('g-main') || {}).textContent), null, { timeout: 20000 });
      await h.page.screenshot({ path: path.join(OUT, 'home.png') });
      await h.page.locator('[data-tab="staff"]', { hasText: 'スマホの登録の確かめ待ち' }).click(); await h.page.waitForSelector('#g-enr .enr-n');
      t('B ホームの箱から「職員と番号」の進み具合へ', h.errs.length === 0, h.errs);
      await h.ctx.close();
    })(),
    (async () => {
      const { ctx, page, errs } = await open(browser, server.url, { page: '/help.html' });
      await page.evaluate(() => { window.print = () => { window.__p = 1; }; });
      await page.locator('#self-sheet').scrollIntoViewIfNeeded(); await page.locator('#self-sheet').screenshot({ path: path.join(OUT, 'sheet-screen.png') });
      await page.click('#b-self-paper');
      await page.emulateMedia({ media: 'print' });
      const v = await page.evaluate(() => ({ p: window.__p, vis: [...document.body.children].filter((x) => x.getClientRects().length).map((x) => x.id) }));
      const f = path.join(OUT, 'sheet.pdf'); await page.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
      const raw = fs.readFileSync(f, 'latin1'), pages = (raw.match(/\/Type\s*\/Page[^s]/g) || []).length, box = (/\/MediaBox\s*\[([^\]]+)\]/.exec(raw) || [])[1];
      t('C 紙は A4 縦 1枚・ほかの節は刷らない', v.p === 1 && v.vis.join() === 'self-paper-out' && pages === 1 && /59[45]\S* 84[12]/.test(box || ''), { v, pages, box });
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      t('C 印刷の後は写しが消える・エラー 0', await page.locator('#self-paper-out').count() === 0 && errs.length === 0, errs);
      await ctx.close();
    })()
  ]);
} finally { await browser.close(); await server.close(); }
console.log('\n' + pass + ' 件成功・' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
