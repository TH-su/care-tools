/* check/cs_version_reload_e2e.mjs — 週間計画の「新しい版が公開されたら読み込み直す」を本物のブラウザで確かめる（2026-12-06）
 *
 *   node check/cs_version_reload_e2e.mjs
 *
 * 公開中のページの取り直し（care-schedule.html?vc=…）だけを横取りし、中身を同じ／部品の版が違う形にして返す。
 *   A 公開中が同じ版 → 読み込み直さない
 *   B 公開中が別の版 → 知らせを出して読み込み直す
 *   C 予定の編集の窓が開いている間は読み込み直さず、閉じたら読み込み直す
 *   D 読み込み直した後も公開中が同じ別の版のまま（配信の控えが古い）→ 2回目は読み込み直さず、知らせだけ
 *   E 30分ごとの確かめ（使っていない時だけ）で、直前に操作があった → 読み込み直さない
 *   F 未送信の変更（端末の控え）は読み込み直した後も残る
 *   G 開いた後に部品の読み込みが script を足しても（ログイン・同期の部品）、公開中が同じ版なら読み込み直さない
 *   H 利用者の選択欄にフォーカスが残っていても読み込み直す（選択欄は書きかけが無い）
 *   I 同じ版への控えが15分より前なら、もう一度読み込み直す（配信の控えが古いうちに読み込んだ時の取り直し）・3回目の後は止める
 *   J 公開中が取れなかった時は「同じ版」と扱わず、やり直しを1回だけ予約する
 * データはすべて架空。外への通信はしない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer } from './lib.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = loadPlaywright();
const HTML = fs.readFileSync(path.join(repoDir, 'care-schedule.html'), 'utf8');
const m = /<script src="(care-plan-calc\.js\?v=[^"]+)"/.exec(HTML);
if (!m) { console.log('  ✗ 部品の src が見つかりません'); process.exit(1); }
const NEWER = HTML.replace(m[0], m[0].replace(m[1], m[1] + '.next'));

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + String(JSON.stringify(info)).slice(0, 400)); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(browser, base, published) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const st = { loads: 0, vc: 0 };
  page.on('load', () => { st.loads++; });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  await page.route(/\/su-backend\.json/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{"supabase":{}}' }));
  await page.route(/care-schedule\.html\?vc=/, (route) => { st.vc++; return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: st.published }); });
  st.published = published;
  await page.goto(base + '/care-schedule.html');
  await page.waitForFunction(() => typeof window.csVerCheck_ === 'function');
  await hookToast(page);
  return { ctx, page, st };
}
/* 知らせ（showToast）を sessionStorage に控える（読み込み直した後も読めるように） */
async function hookToast(page) {
  await page.evaluate(() => {
    const orig = window.showToast;
    window.showToast = function (msg) { try { sessionStorage.setItem('test_toast', (sessionStorage.getItem('test_toast') || '') + '|' + msg); } catch (e) {} return orig.apply(this, arguments); };
  });
}
const toasts = (page) => page.evaluate(() => sessionStorage.getItem('test_toast') || '');
async function waitLoads(st, n, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (st.loads >= n) return true; await sleep(200); }
  return st.loads >= n;
}

(async () => {
  const srv = await startServer(repoDir);
  const base = srv.url || ('http://127.0.0.1:' + srv.port);
  const browser = await chromium.launch();
  try {
    console.log('A 公開中が同じ版');
    { const { ctx, page, st } = await open(browser, base, HTML);
      await page.evaluate(() => csVerCheck_('試験', false));
      await sleep(3500);
      t('公開中を1回取り直した', st.vc === 1, st);
      t('読み込み直さない', st.loads === 1, st);
      await ctx.close(); }

    console.log('B 公開中が別の版');
    { const { ctx, page, st } = await open(browser, base, NEWER);
      await page.evaluate(() => csVerCheck_('試験', false));
      t('読み込み直す', await waitLoads(st, 2, 8000), st);
      await page.waitForFunction(() => typeof window.csVerCheck_ === 'function');
      t('読み込み直す前に知らせを出した', /新しい版の週間計画が出ています/.test(await toasts(page)));
      await ctx.close(); }

    console.log('C 編集の窓が開いている間は待つ');
    { const { ctx, page, st } = await open(browser, base, NEWER);
      await page.evaluate(() => { document.getElementById('mk-event').classList.add('open'); csVerCheck_('試験', false); });
      await sleep(4000);
      t('窓が開いている間は読み込み直さない', st.loads === 1, st);
      await page.evaluate(() => document.getElementById('mk-event').classList.remove('open'));
      t('閉じたら読み込み直す（10秒ごとの待ち直し）', await waitLoads(st, 2, 16000), st);
      await ctx.close(); }

    console.log('D 同じ別の版へは1回だけ・F 未送信の控えは残る');
    { const { ctx, page, st } = await open(browser, base, NEWER);
      await page.evaluate(() => { localStorage.setItem('cs_ver_test_marker', '架空の未送信'); csVerCheck_('試験', false); });
      t('1回目は読み込み直す', await waitLoads(st, 2, 8000), st);
      await page.waitForFunction(() => typeof window.csVerCheck_ === 'function');
      t('端末の控えは読み込み直した後も残る', await page.evaluate(() => localStorage.getItem('cs_ver_test_marker')) === '架空の未送信');
      await hookToast(page);
      await page.evaluate(() => csVerCheck_('試験', false));
      await sleep(3500);
      const noted = /新しい版を読み込めませんでした/.test(await toasts(page));
      t('2回目は読み込み直さない', st.loads === 2, st);
      t('2回目は知らせだけ出す', noted);
      await ctx.close(); }

    console.log('E 30分ごとの確かめで、直前に操作があった');
    { const { ctx, page, st } = await open(browser, base, NEWER);
      await page.mouse.move(10, 10); await page.mouse.down(); await page.mouse.up();
      await page.evaluate(() => csVerCheck_('30分ごと', true));
      await sleep(4000);
      t('読み込み直さない', st.loads === 1, st);
      await ctx.close(); }

    console.log('G 開いた後に足された script は版の違いに数えない');
    { const { ctx, page, st } = await open(browser, base, HTML);
      await page.evaluate(() => { const s = document.createElement('script'); s.src = 'su-test-dynamic.js'; document.head.appendChild(s); csVerCheck_('試験', false); });
      await sleep(3500);
      t('公開中が同じ版なら読み込み直さない', st.loads === 1 && st.vc === 1, st);
      await ctx.close(); }

    console.log('H 選択欄にフォーカスが残っていても読み込み直す');
    { const { ctx, page, st } = await open(browser, base, NEWER);
      await page.evaluate(() => { const sel = document.getElementById('resident-select'); sel.focus(); window.__selFocused = document.activeElement === sel; csVerCheck_('試験', false); });
      t('選択欄にフォーカスがある', await page.evaluate(() => window.__selFocused) !== false);
      t('読み込み直す', await waitLoads(st, 2, 8000), st);
      await ctx.close(); }

    console.log('I 同じ版への控えの期限と回数');
    { const { ctx, page, st } = await open(browser, base, NEWER);
      await page.evaluate(() => csVerCheck_('試験', false));
      t('1回目は読み込み直す', await waitLoads(st, 2, 8000), st);
      await page.waitForFunction(() => typeof window.csVerCheck_ === 'function');
      await page.evaluate(() => { const p = sessionStorage.getItem(CS_VER_RELOAD_KEY).split('|'); sessionStorage.setItem(CS_VER_RELOAD_KEY, p[0] + '|' + (Date.now() - 16 * 60 * 1000) + '|' + p[2]); csVerCheck_('試験', false); });
      t('15分より前の控えなら、もう一度読み込み直す', await waitLoads(st, 3, 8000), st);
      await page.waitForFunction(() => typeof window.csVerCheck_ === 'function');
      await page.evaluate(() => { const p = sessionStorage.getItem(CS_VER_RELOAD_KEY).split('|'); sessionStorage.setItem(CS_VER_RELOAD_KEY, p[0] + '|' + (Date.now() - 16 * 60 * 1000) + '|3'); csVerCheck_('試験', false); });
      await sleep(3500);
      t('3回読み込み直した後は止める', st.loads === 3, st);
      await ctx.close(); }

    console.log('J 公開中が取れなかった時のやり直し');
    { const { ctx, page, st } = await open(browser, base, HTML);
      st.published = null;
      await page.unroute(/care-schedule\.html\?vc=/);
      await page.route(/care-schedule\.html\?vc=/, (route) => { st.vc++; return route.abort(); });
      const r = await page.evaluate(async () => {
        const orig = window.setTimeout; let queued = null;
        window.setTimeout = function (fn, ms) { if (ms === 60000) queued = fn; return orig.apply(this, arguments); };
        csVerCheck_('試験', false);
        for (let i = 0; i < 50 && !queued; i++) await new Promise((ok) => orig(ok, 100));
        window.setTimeout = orig;
        return !!queued;
      });
      t('取れなかった時は1分後のやり直しを予約する', r && st.loads === 1, { r, st });
      await ctx.close(); }
  } finally {
    await browser.close();
    try { srv.close(); } catch (e) {}
  }
  console.log(`\n────────── 合計: ${pass} 件成功 / ${fail} 件失敗 ──────────`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
