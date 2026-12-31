/* check/kintai_rejects_e2e.mjs — 勤怠管理の「記録されていない打刻」の知らせ（kintai-rejects.js・統合 0263・2026-12-26）の通し試験と撮影
 *   node check/kintai_rejects_e2e.mjs
 * 偽のデータベース（check/fixtures/kintai.mjs ＋ この中の架空の知らせ）で本物の Chromium を開き、
 *   A. 知らせが出る（名前・種類・時刻・訳・同じ頃の打刻・だれか分からない分）・足すと1回だけ送って消え、月を読み直す・足さないは確かめてから
 *   B. 断り（締めた月分）・通信の失敗は行に残り、もう一度押せる・もう片付いていた分は消える
 *   C. 知らせが無い・口がまだ無い（0263 の前）・許可が無い時は何も出さず、画面のエラーも報告も出ない
 *   D. 名前を端末に残さない・危ない字がそのまま文字で出る・幅390 と PC で横はみ出し 0・押す所の高さ・印刷に出ない
 * を確かめ、check/out/kintai_rejects/ に絵を残す。★架空データだけ。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_rejects'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };
const list = () => [
  { id: 14, staff_id: 'sK04', name: '<img src=x onerror=alert(1)>', kind: 'in', client_at: '2026-12-24T22:58:00Z', why: 'stale', at: '2026-12-25T00:00:00Z', near: null },
  { id: 13, staff_id: null, name: null, kind: 'out', client_at: '2026-12-24T09:01:00Z', why: 'many', at: '2026-12-25T00:00:00Z', near: null },
  { id: 12, staff_id: 'sK02', name: '見本 二美', kind: 'out', client_at: '2026-12-24T08:30:00Z', why: 'mismatch', at: '2026-12-25T00:00:00Z', near: '2026-12-24T08:32:00Z' },
  { id: 11, staff_id: 'sK01', name: '見本 一郎', kind: 'in', client_at: '2026-12-23T23:02:00Z', why: 'mismatch', at: '2026-12-25T00:00:00Z', near: null }];

async function open(browser, base, o) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', ...(o.view || {}) });
  await ctx.addInitScript((s) => { try { if (sessionStorage.getItem('__e2e_init')) return; sessionStorage.setItem('__e2e_init', '1'); for (const k in s) localStorage.setItem(k, s[k]); } catch (e) { /* 既定 */ } }, { ...FX.storage, kintai_tab: "home" });
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  const db = o.db, calls = [];
  await ctx.route(FX.URL + '/**', (route) => {
    const req = route.request(), m = /\/rpc\/([a-z_0-9]+)/.exec(req.url()), name = m ? m[1] : '';
    if (req.method() === 'OPTIONS' || !name) return route.fallback();
    let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
    calls.push({ name, p });
    const json = (v, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(v) });
    if (name === 'kintai_rejects_get') return o.code ? json({ code: o.code, message: 'none', details: null, hint: null }, o.code === '42501' ? 403 : 404) : json({ ok: true, rows: db.rows });
    if (name === 'kintai_reject_done') {
      if (db.next) { const n = db.next; db.next = null; if (n === 'abort') return route.abort(); return json({ ok: false, error: n }); }
      db.rows = db.rows.filter((x) => x.id !== p.p_id); return json({ ok: true, punch_id: null });
    }
    return route.fallback();
  });
  const page = await ctx.newPage(), errs = [], asks = [];
  await page.clock.setFixedTime(FIXED_TIME);
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('dialog', (d) => { asks.push(d.message()); if (db.no) { db.no = false; d.dismiss(); } else d.accept(); });
  await page.goto(base + '/kintai.html');
  await page.waitForSelector('#g-main > *');
  return { ctx, page, errs, asks, calls };
}
const li = (page, s) => page.locator('#g-rejects li', { hasText: s }).first();
const dones = (calls) => calls.filter((c) => c.name === 'kintai_reject_done').map((c) => c.p);

const server = await startServer(path.join(HERE, '..'));
const browser = await chromium.launch();
try {
  await Promise.all([['PC', {}], ['スマホ', { viewport: { width: 390, height: 844 }, hasTouch: true }], ['PC 暗い表示', { colorScheme: 'dark' }]].map(async ([nm, view]) => {
    const db = { rows: list() }, { ctx, page, errs, asks, calls } = await open(browser, server.url, { db, view });
    await page.waitForSelector('#g-rejects li');
    const tx = await page.locator('#g-rejects').innerText();
    t(nm + ' A 件数・名前・種類・時刻・訳が出る', /まだ記録されていない打刻が 4 件/.test(tx) && /見本 一郎 さん\s*出勤\s*12月24日（木）08:02/.test(tx) && /パスコードが、選んだ名前と合いませんでした（打刻の後にパスコードを変えた時も出ます）/.test(tx) && /72時間/.test(tx), tx);
    t(nm + ' A 同じ頃の打刻がある分は知らせ、だれか分からない分には「足す」を出さない', /同じ頃の退勤が 17:32 に記録/.test(tx) && await li(page, 'だれの打刻か分かりません').locator('button').count() === 1);
    t(nm + ' D 危ない字の名前は文字のまま', tx.includes('<img src=x') && await page.locator('#g-rejects img').count() === 0);
    t(nm + ' D 横はみ出し 0・押す所の高さ（スマホ 44px・PC 32px 以上）', await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0 && await page.$$eval('#g-rejects button', (b, min) => b.every((x) => x.getBoundingClientRect().height >= min), nm === 'スマホ' ? 43.5 : 31.5));
    t(nm + ' A 知らせは本文の上・開いてすぐ見える所に、本文と同じ幅で出る', await page.evaluate(() => { const a = document.querySelector('#g-rejects').getBoundingClientRect(), b = document.querySelector('#g-main').getBoundingClientRect(); return a.top < innerHeight - 100 && a.bottom <= b.top + 1 && a.width > b.width * 0.85; }));
    await page.screenshot({ path: path.join(OUT, nm.replace(' ', '_') + '.png') });
    db.next = 'locked'; await li(page, '見本 一郎').getByRole('button', { name: /足す$/ }).click();
    await page.waitForSelector('#g-rejects .kr-err'); const e1 = await page.locator('#g-rejects .kr-err').innerText();
    db.next = 'abort'; await li(page, '見本 一郎').getByRole('button', { name: /足す$/ }).click();
    await page.waitForFunction(() => /通信できません/.test(document.querySelector('#g-rejects .kr-err')?.textContent || ''));
    t(nm + ' B 締めた月分・通信の失敗は行に残り、また押せる', /締めた月分なので足せません/.test(e1) && await page.locator('#g-rejects li').count() === 4 && await li(page, '見本 一郎').getByRole('button', { name: /足す$/ }).isEnabled(), e1);
    const n0 = calls.filter((c) => /kintai_month_(rev|get)/.test(c.name)).length, d0 = dones(calls).length;
    await li(page, '見本 一郎').getByRole('button', { name: /足す$/ }).dblclick();
    await page.waitForFunction(() => document.querySelectorAll('#g-rejects li').length === 3); await page.waitForTimeout(300);
    const d = dones(calls).slice(d0);
    t(nm + ' A 足すは1回だけ送り、理由が付き、行が消えて月を読み直す', d.length === 1 && d[0].p_id === 11 && d[0].p_add === true && /端末の控え/.test(d[0].p_reason) && d[0].p_reason.length <= 200 && calls.filter((c) => /kintai_month_(rev|get)/.test(c.name)).length > n0 && /記録しました/.test(await page.locator('#g-rejects .kr-ok').innerText()), d);
    db.no = true; await li(page, '見本 二美').getByRole('button', { name: /足さない/ }).click(); await page.waitForTimeout(150);
    t(nm + ' A 「足さない」はやめられる', dones(calls).length === d0 + 1 && asks.length === 1);
    await li(page, '見本 二美').getByRole('button', { name: /足さない/ }).click(); await page.waitForFunction(() => document.querySelectorAll('#g-rejects li').length === 2);
    t(nm + ' A 確かめた後は、足さない印で送る', dones(calls).slice(-1)[0].p_add === false);
    db.next = 'already'; await li(page, 'だれの打刻か').getByRole('button').click(); await page.waitForFunction(() => document.querySelectorAll('#g-rejects li').length === 1);
    t(nm + ' B ほかの人が片付けていた分は消える', true);
    await page.emulateMedia({ media: 'print' }); t(nm + ' D 印刷に出ない', !(await page.locator('#g-rejects').isVisible())); await page.emulateMedia({ media: 'screen' });
    t(nm + ' D 端末に名前を残さない・画面のエラー 0', !(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).includes('見本 二美') && errs.length === 0, errs);
    await ctx.close();
  }));
  for (const [nm, o] of [['知らせが無い', { db: { rows: [] } }], ['口がまだ無い', { db: {}, code: 'PGRST202' }], ['許可が無い', { db: {}, code: '42501' }]]) {
    const { ctx, page, errs, calls } = await open(browser, server.url, o); await page.waitForTimeout(400);
    t('C ' + nm + ': 何も出さない・エラー 0・本体は今までどおり', calls.some((c) => c.name === 'kintai_rejects_get') && !(await page.locator('#g-rejects').isVisible()) && await page.locator('#g-main > *').count() > 0 && errs.length === 0 && !calls.some((c) => /report/.test(c.name)), errs);
    await ctx.close();
  }
} finally { await browser.close(); await (server.close ? server.close() : null); }
console.log(`\n合計: ${pass} 件成功 / ${fail} 件失敗`);
process.exit(fail ? 1 : 0);
