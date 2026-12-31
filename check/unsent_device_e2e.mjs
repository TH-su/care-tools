/* check/unsent_device_e2e.mjs — 送信待ちが24時間以上残っている端末を事務所へ知らせる流れの通し試験（2027-01-01 代表者の決定・統合 0296）
 *   node check/unsent_device_e2e.mjs
 * 本物の Chromium で開き（外へは通信しない・ログインと答えは偽物・架空データだけ）、
 *   A 現場の端末の体重管理: 右上の丸の部品から知らせる部品が動き、件数といちばん古い日の4つだけを受け口へ1回送る（CSP の中で動く）
 *   B 未送信の一覧の画面: 受け口へ何も送らない・行き先の1行が出る   C 控えの無い端末: 受け口へ何も送らない
 *   D アプリの使える人: 合計の1行・端末ごとの件数・3日以上の赤。スマホの幅でも横にはみ出さない   E メニュー: 管理者の札
 * を確かめ、check/out/unsent-device/ に絵を残す。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'unsent-device'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co', TOKEN = 'sb-jhbernqawjrzqwrmqrih-auth-token';
const srv = await startServer(ROOT), browser = await chromium.launch();
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const UID = '00000000-0000-4000-8000-0000000acc01', MAIL = 'check-un@example.invalid';
const JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: UID, email: MAIL, role: 'authenticated', aal: 'aal2', exp: 4102444800 }) + '.check';
const SESSION = JSON.stringify({ access_token: JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh', user: { id: UID, email: MAIL, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const jst = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10), NOW = Date.now(), DAY = 86400000, TODAY = jst(NOW), OLD = jst(NOW - 4 * DAY);
const KEY = '0123456789abcdef0123456789abcdef';
const dev = (key, x) => Object.assign({ key, short: key.slice(0, 8), seenRole: 'field', login: false, lastDay: TODAY, role: 'field', label: '', updatedAt: '2026-12-01T00:00:00+00:00', updatedBy: '', unsent: null, unsentOldest: null, unsentDay: null, unsentApps: null }, x);
const ROWS = [
  dev('a1b2c3d4e5f60718293a4b5c6d7e8f90', { label: '見本 事務所の机', seenRole: 'office', role: 'office', login: true }),
  dev('b2c3d4e5f60718293a4b5c6d7e8f90a1', { label: '見本 1階の棚', unsent: 1, unsentOldest: jst(NOW - 1 * DAY), unsentDay: TODAY, unsentApps: [{ app: 'hb', n: 1 }] }),
  dev('c3d4e5f60718293a4b5c6d7e8f90a1b2', { label: '見本 2階の詰所', lastDay: null, seenRole: null, login: null, unsent: 8, unsentOldest: OLD, unsentDay: jst(NOW - 1 * DAY), unsentApps: [{ app: 'cl', n: 5 }, { app: 'ct', n: 3 }] })
];
async function open(o) {
  const ctx = await browser.newContext({ viewport: o.vp || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', deviceScaleFactor: 2 });
  const beats = [];
  await ctx.route((u) => !String(u).startsWith(srv.url + '/'), (r) => r.abort());
  await ctx.route((u) => String(u).startsWith(SB), (route) => {
    const req = route.request(), u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (v, code) => route.fulfill({ status: code || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
    if (/functions\/v1\/device-seen/.test(u.pathname)) { const b = JSON.parse(req.postData() || '{}'); if ('un' in b) beats.push(b); return json({ ok: true, role: null }); }
    const m = /\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(u.pathname);
    if (m) {
      if (m[1] === 'my_account') return json({ role: 'admin', mfa: true });
      if (m[1] === 'menu_get') return json({ ok: true, role: 'admin', config: null });
      if (m[1] === 'app_access_mine') return json({ ok: true, role: 'admin', rules: null, mine: null, updatedAt: null });
      if (m[1] === 'app_access_get') return json({ ok: true, config: null, updatedAt: null });
      if (m[1] === 'device_role_list') return json({ ok: true, today: TODAY, rows: ROWS });
      if (m[1] === 'device_unsent_summary') return json({ ok: true, today: TODAY, devices: 2, oldest: OLD });
      return json({ code: 'PGRST202', message: 'not served' }, 404);
    }
    if (/allowed_accounts/.test(u.pathname)) { const one = { role: 'admin', label: '架空 管理', email: MAIL, is_active: true, allow_password: false }; return json(/vnd\.pgrst\.object/.test(req.headers().accept || '') ? one : [one]); }
    if (/\/auth\/v1\/user/.test(u.pathname)) return json({ id: UID, email: MAIL, aud: 'authenticated', role: 'authenticated' });
    if (/factors|\/mfa/.test(u.pathname)) return json({ currentLevel: 'aal2', nextLevel: 'aal2', all: [], totp: [] });
    return json([]);
  });
  await ctx.addInitScript((s) => { try { for (const k of Object.keys(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, s[k]); } catch (e) { /* 空の端末 */ } }, Object.assign({ su_device_key: KEY, su_device_role: 'field' }, o.store || {}));
  const page = await ctx.newPage(), csp = [];
  page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) csp.push(m.text().slice(0, 200)); });
  await page.goto(srv.url + '/' + o.page);
  return { ctx, page, beats, csp };
}
const q = JSON.stringify([{ action: 'saveRecord', at: NOW - 4 * DAY, data: { name: '甲野乙子', note: '架空の記録' } }, { action: 'saveRecord', at: NOW - 3600000, data: {} }]);
const admin = { [TOKEN]: SESSION, su_device_role: 'office' };

await Promise.all([
  (async () => {
    const x = await open({ page: 'weight-record.html', store: { wtmgr_pq_v1: q } });
    await x.page.waitForTimeout(8000);
    t('A 体重管理: 件数といちばん古い日の4つだけを1回送る', JSON.stringify(x.beats) === JSON.stringify([{ k: KEY, app: 'ct', un: 1, od: OLD }]), x.beats);
    t('A CSP に止められない', x.csp.length === 0, x.csp);
    await x.ctx.close();
  })(),
  (async () => {
    const x = await open({ page: 'unsent.html', store: { wtmgr_pq_v1: q } });
    await x.page.waitForTimeout(8000);
    t('B 未送信の一覧の画面は受け口へ何も送らない', x.beats.length === 0, x.beats);
    t('B ほかの端末の分の行き先が出る', await x.page.locator('main a[href="app-access.html#v-devices"]').isVisible());
    await x.page.screenshot({ path: path.join(OUT, 'unsent.png'), fullPage: true });
    await x.ctx.close();
  })(),
  (async () => {
    const x = await open({ page: 'weight-record.html' });
    await x.page.waitForTimeout(8000);
    t('C 送信待ちの無い端末は何も送らない', x.beats.length === 0, x.beats);
    await x.ctx.close();
  })(),
  (async () => {
    for (const [nm, vp] of [['pc', { width: 1280, height: 900 }], ['sp', { width: 390, height: 844 }]]) {
      const x = await open({ page: 'app-access.html#v-devices', vp, store: admin });
      await x.page.locator('#dv-unsent').waitFor({ state: 'visible', timeout: 15000 });
      const r = await x.page.evaluate(() => ({ sum: document.getElementById('dv-unsent').textContent, first: document.querySelector('#dv-list .dv-un').textContent, red: document.querySelectorAll('#dv-list .dv-un.dv-red').length, un: document.querySelectorAll('#dv-list .dv-un').length,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth, col: getComputedStyle(document.querySelector('#dv-list .dv-un.dv-red')).color, ov: Array.from(document.querySelectorAll('#v-devices *')).filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').length }));
      t('D ' + nm + ' 合計の1行と端末ごとの件数・3日以上は赤', r.sum === '未送信が残っている端末 2台・いちばん古い日 ' + OLD + '（3日以上残っている端末 1台）' && /^未送信 8件/.test(r.first) && r.red === 1 && r.un === 2 && r.col === 'rgb(143, 12, 12)', r);
      t('D ' + nm + ' 端末の欄が横にはみ出さない', r.ov === 0, r);
      await x.page.locator('#v-devices').screenshot({ path: path.join(OUT, 'devices-' + nm + '.png') });
      await x.ctx.close();
    }
  })(),
  (async () => {
    const x = await open({ page: 'index.html', store: admin });
    const b = x.page.locator('a.tile[href="unsent.html"] .undevdue');
    await b.waitFor({ state: 'attached', timeout: 15000 });
    t('E メニューの札', /^未送信が残っている端末 2台・いちばん古い日 \d+\/\d+$/.test(await b.textContent()), await b.textContent());
    const tile = x.page.locator('a.tile[href="unsent.html"]');
    await tile.scrollIntoViewIfNeeded(); await tile.hover(); await x.page.waitForTimeout(500);
    await x.page.screenshot({ path: path.join(OUT, 'menu.png') });
    await x.ctx.close();
  })()
]);
await browser.close(); srv.close && srv.close();
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
