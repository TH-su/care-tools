/* check/menu_today_stat_e2e.mjs — 今日やることの札の出た回数・押された回数と「ほか」へのまとめ（2026-12-12 本人指示）を本物のブラウザで確かめる
 *
 *   node check/menu_today_stat_e2e.mjs
 *
 * 本物の Chromium で index.html を開き、ログイン（su-auth.js）とメニューの設定の読み取り（menu_get）だけを偽物に差し替える。
 *   確かめること:
 *     1 帯に出た札を、役割ごとに1回だけ数える（組み直しで重ねない）・押すと押された回数が1つ増える・外への通信が出ない
 *     2 管理者が「ほか」にまとめると選んだ役割では、30日に10回以上出て10%未満の札が帯の最後の「ほか」の1行に移る
 *     3 選んでいない時はまとめない・ログインしていない端末では数えない
 *     4 メニューの設定の表の「写す」が、表と同じ中身だけをクリップボードへ写す・写せない端末では欄に出して選ぶ・数が無い時は出ない（2026-12-23）
 * データはすべて架空。外への通信はしない（Supabase は全部横取り）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer } from './lib.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); } }
function fakeAuth(role, config) {
  return `(function(){var S={SIGNED_OUT:'signed_out',DENIED:'denied',MFA_ENROLL:'mfa_enroll',MFA_VERIFY:'mfa_verify',OK:'ok',ERROR:'error'};
  var cfg=${JSON.stringify(config)};
  var c={auth:{getSession:function(){return Promise.resolve({data:{session:{user:{id:'x'}}}});}},
    rpc:function(n){if(n==='menu_get')return Promise.resolve({data:{ok:true,role:'${role}',config:cfg,updatedAt:null,name:''}});return Promise.resolve({error:{code:'PGRST202',message:n}});},
    from:function(){var q={select:function(){return q;},eq:function(){return q;},order:function(){return q;},limit:function(){return Promise.resolve({data:[],error:null});},gte:function(){return q;}};return q;}};
  window.SUAuth={STATUS:S,ROLE_LABEL:{admin:'管理者',office:'事務所',field:'現場'},client:function(){return c;},
    check:function(){return Promise.resolve({status:S.OK,role:'${role}',roleLabel:'',email:'kakuu@example.com',mfa:true,label:''});}};})();`;
}
const srv = await startServer(repoDir);
const browser = await chromium.launch();
const today = await (async () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
const AT = '2026-12-01';

async function open({ login = true, role = 'admin', config = null, stat = null } = {}) {
  const state = { external: [] };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route('**/su-auth.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: fakeAuth(role, config) }));
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => { state.external.push(route.request().url()); return route.abort(); });
  await context.addInitScript((o) => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    localStorage.setItem('su_device_role', 'office');
    if (o.login) {
      localStorage.setItem('sb-jhbernqawjrzqwrmqrih-auth-token', '{"架空":"ログインの記録の印"}');
      localStorage.setItem('su_menu_v1', JSON.stringify({ role: o.role, config: o.config, at: '2026-12-08T00:00:00Z' }));
    }
    localStorage.setItem('unsent_menu_due', JSON.stringify({ v: 1, at: o.at, unsent: true, n: 3 }));
    localStorage.setItem('hv_menu_due', JSON.stringify({ v: 1, at: o.at, hv: true, wait: 2 }));
    if (o.stat) localStorage.setItem('su_menu_today', JSON.stringify(o.stat));
  }, { login, role, config, at: AT, stat });
  const page = await context.newPage();
  await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(800);
  return { context, page, state };
}
const band = (page) => page.evaluate(() => ({
  hidden: document.getElementById('todayBand').hidden,
  keys: Array.from(document.querySelectorAll('#todayBand a[data-td]')).map((a) => a.getAttribute('data-td')),
  low: (document.querySelector('#todayBand .td-low') || {}).textContent || ''
}));
const stat = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('su_menu_today') || 'null'));

console.log('\n— 1. 数える —');
{
  const { context, page, state } = await open();
  const b = await band(page);
  t('帯に札が2つ出る', !b.hidden && b.keys.sort().join() === 'hv_menu_due,unsent_menu_due', b);
  let s = await stat(page);
  t('出た回数を管理者の分に1回ずつ数える', s && s.r.admin.hv_menu_due[today][0] === 1 && s.r.admin.unsent_menu_due[today][0] === 1, s);
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await page.waitForTimeout(300);
  s = await stat(page);
  t('残すのは控えの名前と日ごとの数だけ', JSON.stringify(Object.keys(s.r.admin.hv_menu_due)) === JSON.stringify([today]) && !/架空|結果まだ|未送信/.test(JSON.stringify(s)), s);
  await page.evaluate(() => { const a = document.querySelector('#todayBand a[data-td="hv_menu_due"]'); a.addEventListener('click', (e) => e.preventDefault(), { once: true }); a.click(); });
  s = await stat(page);
  t('押すと押された回数が1つ増える', s.r.admin.hv_menu_due[today].join() === '1,1', s.r.admin);
  t('数える時に外への通信が出ない（前からある端末の用途の受け取り device-seen を除く）', state.external.filter((u) => !/\/functions\/v1\/device-seen$/.test(u)).length === 0, state.external);
  await context.close();
}
console.log('\n— 2・3. 「ほか」へのまとめ —');
{
  const old = { v: 1, r: { admin: { unsent_menu_due: { [today]: [30, 0] }, hv_menu_due: { [today]: [30, 9] } }, office: {}, field: {} } };
  let o = await open({ config: { ver: 1, hide: { admin: ['#todaylow'] } }, stat: old });
  let b = await band(o.page);
  t('選んだ役割では押されることの少ない札が「ほか」に移る', b.keys.join() === 'hv_menu_due' && b.low === 'ほか（押されることの少ない札）：未送信の一覧', b);
  await o.context.close();
  o = await open({ config: { ver: 1, hide: { office: ['#todaylow'] } }, stat: old });
  b = await band(o.page);
  t('選んでいない役割（管理者）ではまとめない', b.keys.length === 2 && b.low === '', b);
  await o.context.close();
  o = await open({ login: false });
  const s = await stat(o.page);
  t('ログインしていない端末では数えない', s === null, s);
  await o.context.close();
}
console.log('\n— 4. 表の「写す」 —');
{
  const st = { v: 1, r: { admin: { unsent_menu_due: { [today]: [30, 0] }, hv_menu_due: { [today]: [30, 9], '2099-01-01': [1, 0] } }, office: { hv_menu_due: { [today]: [4, 1] } }, field: {} } };
  const openMs = async (o) => {
    const x = await open({ stat: o.stat });
    await x.page.addInitScript((ok) => {
      window.__cp = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (s) => { if (!ok) return Promise.reject(new Error('x')); window.__cp.push(s); return Promise.resolve(); } } });
    }, o.ok);
    if (o.width) await x.page.setViewportSize({ width: o.width, height: 844 });
    if (!o.stat) await x.page.evaluate(() => localStorage.removeItem('su_menu_today')); // open がメニューを開いた時に数えた分を消す
    await x.page.goto(srv.url + '/menu-settings.html', { waitUntil: 'load' });
    await x.page.waitForSelector('#v-admin:not([hidden])');
    x.state.external.length = 0;
    x.keys = await x.page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    return x;
  };
  const see = (p) => p.evaluate(() => ({ cp: window.__cp, said: document.getElementById('tdlow-said').textContent, out: document.getElementById('tdlow-out').hidden ? null : document.getElementById('tdlow-out').value,
    sel: getSelection().toString(), h: document.getElementById('tdlow-copy').getBoundingClientRect().height, over: document.documentElement.scrollWidth - innerWidth,
    cells: Array.from(document.querySelectorAll('#tdlow-stats tr')).map((r) => Array.from(r.children).map((c) => c.textContent).join('\t')) }));
  let x = await openMs({ stat: st, ok: true });
  await x.page.click('#tdlow-copy'); await x.page.waitForTimeout(100);
  let v = await see(x.page);
  const L = (v.cp[0] || '').split('\n');
  t('1回だけ写し、知らせを出す', v.cp.length === 1 && v.said === '写しました。貼り付けて渡せます。' && v.out === null, v);
  t('写した中身は表の行と同じ・役割と数えた日の数が付く（時計のずれで残った先の日は数えない）', L.filter((s) => s.includes('\t')).join('\n') === v.cells.join('\n') && L.includes('【管理者】数えた日 1日') && L.includes('【事務所】数えた日 1日') && L[0] === '今日やることの押された割合（この端末の30日分・' + today + ' 時点）', { L, cells: v.cells });
  t('外へ送らない・端末に残さない・保存の状態も変えない', x.state.external.length === 0 && (await x.page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()))) === x.keys && await x.page.isDisabled('#b-save'), x.state.external);
  if (process.env.SHOT) await x.page.locator('#tdlow-card').screenshot({ path: process.env.SHOT });
  await x.context.close();
  x = await openMs({ stat: st, ok: false, width: 390 });
  await x.page.click('#tdlow-copy'); await x.page.waitForTimeout(100);
  v = await see(x.page);
  t('写せない端末では同じ文を欄に出して選ぶ', !!v.out && v.sel === v.out && /自動で写せませんでした/.test(v.said), v);
  t('iPhone の幅で高さ44px以上・横はみ出し0', v.h >= 44 && v.over <= 0, v);
  await x.context.close();
  x = await openMs({ stat: null, ok: true });
  t('数が無い時は「写す」を出さない', await x.page.isHidden('#tdlow-copy'));
  await x.context.close();
}
await browser.close();
await srv.close();
console.log(`\nmenu_today_stat_e2e: ${pass} 合格 / ${fail} 不合格`);
process.exit(fail ? 1 : 0);
