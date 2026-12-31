/* check/menu_tile_alert_e2e.mjs — メニューのボタンの注意の札を、赤い星の印と小窓にまとめる部品（su-tile-alert.js・2026-12-25 本人指示）を本物のブラウザで確かめる
 *
 *   node check/menu_tile_alert_e2e.mjs [絵を置くフォルダ]
 *
 * ログイン（su-auth.js）と共通 DB の答えだけを偽物に差し替える。データはすべて架空。外への通信はしない。
 *   確かめること:
 *     1 札があるボタンだけに星が付き、ボタンの大きさと位置は札が1つも無い時と同じ・札の文は見えない
 *     2 カーソルを合わせると小窓に札の文が全部出て、小窓へ動かしても消えず、離れると消える・キーボードでも出る・Esc で閉じる
 *     3 札だけの行き先がある文を押すとそこへ、ボタンを押すと今までどおりの画面へ
 *     4 指で使う端末では星を押すと小窓（画面は移らない・回数に数えない）・ボタンのほかの所は画面を開く
 *     5 部品が読めない時は札の文がボタンの中に出る・印刷では札の文が出て星は出ない・札の付け直しで星が増えない・札が消えると星も消える
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer } from './lib.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.argv[2] || '';
if (outDir) fs.mkdirSync(outDir, { recursive: true });
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); } }
const AUTH = (rpc) => `(function(){var S={SIGNED_OUT:'signed_out',DENIED:'denied',MFA_ENROLL:'mfa_enroll',MFA_VERIFY:'mfa_verify',OK:'ok',ERROR:'error'},R=${JSON.stringify(rpc)};
  var c={auth:{getSession:function(){return Promise.resolve({data:{session:{user:{id:'x'}}}});}},
    rpc:function(n){if(n==='menu_get')return Promise.resolve({data:{ok:true,role:'admin',config:null,updatedAt:null,name:''}});if(R[n])return Promise.resolve({data:R[n],error:null});return Promise.resolve({error:{code:'PGRST202',message:n}});},
    from:function(){var q={select:function(){return q;},eq:function(){return q;},order:function(){return q;},limit:function(){return Promise.resolve({data:[],error:null});},gte:function(){return q;}};return q;}};
  window.SUAuth={STATUS:S,ROLE_LABEL:{admin:'管理者',office:'事務所',field:'現場'},client:function(){return c;},
    check:function(){return Promise.resolve({status:S.OK,role:'admin',roleLabel:'',email:'kakuu@example.com',mfa:true,label:''});}};})();`;
const pad = (n) => String(n).padStart(2, '0'), now = new Date();
const AT = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
const DUES = {
  hv_menu_due: { v: 1, at: AT, hv: true, wait: 2, tbl: '' },
  tp_menu_due: { v: 1, at: AT, overdue: 5, warn: 4, none: 6 },
  cm_menu_due: { v: 1, at: AT, cm: true, overdue: 3, soon: 1, late: 2, lateR: 0 },
  unsent_menu_due: { v: 1, at: AT, unsent: true, n: 3 }
};
const srv = await startServer(repoDir);
const browser = await chromium.launch();
async function open({ dues = DUES, width = 1280, height = 900, touch = false, noPart = false, dark = false, freq = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, colorScheme: dark ? 'dark' : 'light' });
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  await context.route('**/su-auth.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: AUTH(Object.keys(dues).length ? { res_fam_order_count: { ok: true, ver: 1, today: AT, total: 16, none: 3, nofam: 1 } } : {}) }));
  await context.route('**/su-sync-stale.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));   /* 偽物の答えでは写しの古さの札がいつも出るので、札の無い時を作るために外す */
  if (!Object.keys(dues).length) await context.route('**/su-kaitei-badge.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));   /* 改定の札は管理者に毎日出るので、札の無い時を作る場面だけ外す（2026-12-31） */
  if (noPart) await context.route('**/su-tile-alert.js*', (r) => r.abort());
  await context.addInitScript((o) => {
    if (sessionStorage.getItem('__s')) return; sessionStorage.setItem('__s', '1');
    localStorage.setItem('su_device_role', 'office');
    localStorage.setItem('sb-jhbernqawjrzqwrmqrih-auth-token', '{"架空":"ログインの記録の印"}');
    localStorage.setItem('su_menu_v1', JSON.stringify({ role: 'admin', config: null, at: '2026-12-08T00:00:00Z' }));
    if (o.freq) localStorage.setItem('su_menu_freq', JSON.stringify({ v: 1, r: { admin: { 'connection-settings.html': 9, 'resident-master.html': 8, 'hospital-visit.html': 7, 'care-meeting.html': 6, 'training-plan.html': 5, 'work-schedule.html': 4 }, office: {}, field: {} } }));
    for (const k of Object.keys(o.dues)) localStorage.setItem(k, JSON.stringify(o.dues[k]));
  }, { dues, freq });
  const page = await context.newPage();
  page.errs = []; page.on('pageerror', (e) => page.errs.push(e.message));
  await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(900);
  return { context, page };
}
const sizes = (page) => page.evaluate(() => { const m = document.querySelector('main').getBoundingClientRect(); return Array.from(document.querySelectorAll('main a.tile')).map((a) => { const r = a.getBoundingClientRect(); return [a.getAttribute('href'), Math.round((r.top - m.top) * 10) / 10, Math.round(r.left * 10) / 10, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10].join(','); }); });
const stars = (page) => page.evaluate(() => Array.from(document.querySelectorAll('main a.tile')).filter((a) => a.querySelector('.ta-star')).map((a) => a.getAttribute('href')));
const pop = (page) => page.evaluate(() => { const p = document.getElementById('tileAlertPop'); if (!p || p.hidden) return null; const r = p.getBoundingClientRect(); return { h: p.querySelector('.ta-h').textContent, items: Array.from(p.querySelectorAll('.ta-i')).map((x) => [x.textContent, x.getAttribute('href') || '']), inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight }; });
const T = (href) => `main .sec:not(.sec-freq) a.tile[href="${href}"]`;
const shot = async (page, name, o) => { if (outDir) await page.screenshot({ path: path.join(outDir, name + '.png'), ...o }); };

console.log('\n— 1. 星とボタンの大きさ —');
for (const [w, touch] of [[1280, false], [1000, false], [820, true], [390, true]]) {
  const a = await open({ width: w, touch }), b = await open({ dues: {}, width: w, touch });
  const sa = await sizes(a.page), sb = await sizes(b.page), st = await stars(a.page);
  t(`幅${w}: 札があっても、ボタンの大きさと位置は札が無い時と全部同じ（${sa.length}個）`, sa.length > 20 && JSON.stringify(sa) === JSON.stringify(sb), sa.filter((x, i) => x !== sb[i]).slice(0, 4));
  t(`幅${w}: 札のあるボタンに星が付き、札の無い時は1つも付かない`, ['resident-master.html', 'hospital-visit.html', 'care-meeting.html', 'training-plan.html'].every((h) => st.includes(h)) && !st.includes('work-schedule.html') && (await stars(b.page)).length === 0, st);
  const vis = await a.page.evaluate(() => ({ big: Array.from(document.querySelectorAll('main a.tile > .due, main a.tile > .fodue')).filter((x) => x.getBoundingClientRect().width > 2).length, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  t(`幅${w}: 札の文がボタンの中に見えない・横にはみ出さない`, vis.big === 0 && vis.over <= 0, vis);
  t(`幅${w}: 画面のエラーなし`, a.page.errs.length === 0, a.page.errs);
  await a.context.close(); await b.context.close();
}
console.log('\n— 2・3. カーソルとキーボード —');
{
  const { context, page } = await open();
  await page.locator('.sec-freq').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('.sec-freq').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(150);
  await page.hover('.sec-freq a.tile[href="hospital-visit.html"]'); await page.waitForTimeout(300);
  let p = await pop(page);
  t('カーソルを合わせると、札の文が全部小窓に出る（画面の中に収まる）', p && p.h === '受診連絡' && p.items.length === 2 && p.items[1][0] === '注意の表：薬剤師の確かめがまだ' && p.inView, p);
  await shot(page, 'pc-hover');
  const red = page.locator('#tileAlertPop .ta-red');
  await red.hover(); await page.waitForTimeout(500);
  t('小窓の中へカーソルを動かしても消えない', !!(await pop(page)));
  await page.keyboard.press('Escape');
  t('Esc で閉じる', (await pop(page)) === null);
  await page.mouse.move(5, 5); await page.waitForTimeout(100);
  await page.hover('.sec-freq a.tile[href="work-schedule.html"]'); await page.waitForTimeout(300);
  t('札の無いボタンでは出ない', (await pop(page)) === null);
  await page.hover('.sec-freq a.tile[href="resident-master.html"]'); await page.waitForTimeout(300);
  p = await pop(page);
  t('後から届く札（連絡の順番）も小窓に入る', p && p.items.some((x) => /連絡の順番なし3人/.test(x[0])), p);
  await page.mouse.move(5, 5); await page.waitForTimeout(500);
  t('離れると消える', (await pop(page)) === null);
  await page.focus('.sec-freq a.tile[href="connection-settings.html"]'); await page.keyboard.press('Tab'); await page.waitForTimeout(150);
  p = await pop(page);
  t('キーボードで選んでも出る', p && p.h === '入居者マスタ', p);
  await page.evaluate((s) => { scrollTo(0, 0); const l = Array.from(document.querySelectorAll('a[href]')), i = l.indexOf(document.querySelector(s)); l[i - 1].focus({ preventScroll: true }); }, T('care-meeting.html'));
  await page.keyboard.press('Tab'); await page.waitForTimeout(500);
  p = await pop(page);
  t('画面の外のボタンへキーボードで移って画面が送られても、小窓が残る', p && p.h === '担当者会議の記録' && p.inView && await page.evaluate(() => scrollY > 0), p);
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('.sec-freq').scrollIntoView({ block: 'center' })); await page.mouse.move(5, 5); await page.waitForTimeout(150);
  await page.hover('.sec-freq a.tile[href="resident-master.html"]'); await page.waitForTimeout(300);
  await page.mouse.wheel(0, 15); await page.waitForTimeout(500);
  p = await pop(page);
  t('カーソルを合わせたまま少し送っても消えない', p && p.h === '入居者マスタ', p);
  const under = await page.evaluate(() => { const r = document.getElementById('tileAlertPop').getBoundingClientRect(), x = document.elementFromPoint(r.left + 20, r.top + 20); return !x.closest('#tileAlertPop'); });
  t('押す所の無い小窓は、下のボタンをそのまま押せる', under);
  await page.keyboard.press('Escape');
  await page.hover('.sec-freq a.tile[href="hospital-visit.html"]'); await page.waitForTimeout(300);
  await red.click(); await page.waitForURL(/hospital-visit\.html/);
  t('札だけの行き先がある文を押すと、そこを開く', /hospital-visit\.html\?view=table$/.test(page.url()), page.url());
  await page.goto(srv.url + '/index.html'); await page.waitForTimeout(700);
  await page.click('.sec-freq a.tile[href="hospital-visit.html"]'); await page.waitForURL(/hospital-visit\.html/);
  t('ボタンを押すと、今までどおりその画面を開く', /hospital-visit\.html$/.test(page.url()), page.url());
  await context.close();
}
console.log('\n— 4. 指で使う端末 —');
for (const w of [820, 390]) {
  const { context, page } = await open({ width: w, height: 844, touch: true });
  const freq = () => page.evaluate(() => localStorage.getItem('su_menu_freq'));
  const tile = '.sec-freq a.tile[href="hospital-visit.html"]';
  await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), tile); await page.waitForTimeout(200);
  const f0 = await freq(), u0 = page.url();
  await page.tap(tile + ' .ta-star'); await page.waitForTimeout(300);
  const p = await pop(page);
  t(`幅${w}: 星を押すと小窓が出て、画面は移らず、回数にも数えない`, p && p.items.length === 2 && p.inView && page.url() === u0 && (await freq()) === f0, p);
  await shot(page, 'touch-' + w);
  await page.tap('#tileAlertPop .ta-h'); await page.waitForTimeout(500);
  t(`幅${w}: 小窓の文字に触れても閉じない`, !!(await pop(page)));
  await page.tap(tile + ' .ta-star'); await page.waitForTimeout(200);
  t(`幅${w}: もう一度押すと閉じる`, (await pop(page)) === null);
  await page.tap(tile + ' .nm'); await page.waitForURL(/hospital-visit\.html/);
  t(`幅${w}: ボタンのほかの所は画面を開く`, true);
  await context.close();
}
console.log('\n— 5. 読めない時・印刷・付け直し —');
{
  let o = await open({ noPart: true });
  t('部品が読めない時は、札の文がボタンの中に出る', await o.page.evaluate((s) => document.querySelector(s + ' > .due').getBoundingClientRect().height > 10, T('hospital-visit.html')));
  await o.context.close();
  o = await open();
  const page = o.page;
  await page.evaluate(() => { for (let i = 0; i < 3; i++) window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }); await page.waitForTimeout(200);
  t('札を付け直しても星は1つのまま', (await page.evaluate((s) => document.querySelectorAll(s + ' .ta-star').length, T('hospital-visit.html'))) === 1);
  await page.emulateMedia({ media: 'print' });
  const pr = await page.evaluate((s) => ({ due: document.querySelector(s + ' > .due').getBoundingClientRect().height, star: getComputedStyle(document.querySelector(s + ' .ta-star')).display }), T('hospital-visit.html'));
  t('印刷では札の文が出て、星は出ない', pr.due > 5 && pr.star === 'none', pr);
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => { localStorage.removeItem('hv_menu_due'); window.dispatchEvent(new StorageEvent('storage', { key: 'hv_menu_due' })); }); await page.waitForTimeout(200);
  t('札が消えると星も消える', !(await stars(page)).includes('hospital-visit.html'));
  await o.context.close();
  if (outDir) { o = await open({ dark: true }); await o.page.evaluate(() => document.querySelector('.sec-freq').scrollIntoView({ block: 'center' })); await o.page.waitForTimeout(150); await o.page.hover('.sec-freq a.tile[href="hospital-visit.html"]'); await o.page.waitForTimeout(300); await shot(o.page, 'pc-dark'); await o.context.close(); }
}
await browser.close(); await srv.close?.();
console.log(`\n合格 ${pass}・不合格 ${fail}`);
process.exit(fail ? 1 : 0);
