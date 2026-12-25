/* check/cs_health_auto_e2e.mjs — 接続の確かめの毎朝の自動と7日分の一覧・メニューの管理者の札（本人指示 2026-12-13）を本物のブラウザで確かめる
 *
 * 使い方: node check/cs_health_auto_e2e.mjs [絵を残す場所（任意）]
 * ★架空データだけ。通信は全部横取りし、Google の受け口は偽物が答える。ログイン（su-auth.js）とメニューの設定の読み取りも偽物。外へは出さない。
 * 確かめること:
 *   1. 事務所の端末で管理者がメニューを開くと、接続設定を隠したフレームで1回だけ開き、「接続を確かめる」と同じ確かめを回して
 *      日付・系統・結果の種類だけを控え、フレームを外して、接続設定のタイルに「接続の食い違いn系統」の札を出す
 *   2. 送ったのは ping と stateRev だけ・合言葉を URL や ping の口の無い系統へ送らない・控えに合言葉・URL・版の番号が入らない
 *   3. 同じ日にもう一度メニューを開いても回さない（受け口へ1件も送らない）
 *   4. 事務所のログインでも回すが札は出さない／現場の端末・ログインしていない端末では回さない
 *   5. 接続設定の「この7日の確かめ」に日ごとの結果が出る。ボタンで確かめ直すと今日の分を上書きし、直した系統は札の数から消える
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer } from './lib.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shotDir = process.argv[2] || '';
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); } }

const TOK = 'TOKEN-SENTINEL-架空-7c8d';
const U = (k) => `https://script.google.com/macros/s/${k}/exec`;
const LS = {
  su_device_role: 'office', cs_wiz_hidden: '1',
  su_sync_common: JSON.stringify({ endpoint: U('WS'), token: TOK }),
  adm_cfg: JSON.stringify({ url: U('ADM'), token: TOK }),
  tp_cfg: JSON.stringify({ url: U('TP'), token: TOK }),
  rmaster_cfg: JSON.stringify({ url: U('MA'), token: TOK }),
  hbcr_api_url: U('HB'), hbcr_api_token: TOK,
  msk_cfg: JSON.stringify({ url: U('MSK'), token: TOK }),
  'genogram:cloudCfg': JSON.stringify({ gasUrl: U('GE'), gasToken: TOK }),
  'shiftanalyzer:v1:cloud': JSON.stringify({ url: U('AN'), token: TOK })
};
const mock = { tpBad: true };
/* 計画書は合言葉違い（直せる）・家族構成図は見るだけ・過去シフトは古い版 → 食い違いは3系統 */
function answer(key, body) {
  if (key === 'WS') return { ok: true, server: 'silverunix-sync', codeVersion: '2026-10-17.1' };
  if (key === 'ADM') return { ok: true, server: 'silverunix-admission', codeVersion: '2026-10-29.1', readRole: 'on', authUrl: 'https://example.invalid/AUTH-SECRET-URL' };
  if (key === 'TP') return mock.tpBad ? { ok: false, error: 'unauthorized' } : { ok: true, server: 'silverunix-training', codeVersion: '2026-10-29.1', readRole: 'off' };
  if (key === 'MA') return body.action === 'stateRev' ? { ok: true, rev: 7 } : { ok: true, role: 'full', readRole: 'off' };
  if (key === 'MSK') return { ok: true, role: 'full', ver: '2026-11-18b' };
  if (key === 'GE') return { ok: true, auth: 'ok', role: 'view', codeVersion: '2026-11-03.1', cutover: true };
  if (key === 'AN') return { ok: true, server: 'shiftanalyzer-gas', role: 'rw', codeVersion: '2026-10-06.1' };
  return { ok: false, error: 'unknown action' };
}
function fakeAuth(role, frameRole) {
  /* frameRole を渡した時は、隠したフレームの中（親がある時）だけ別の役割と答える（フレームの中でログインが現場に変わった場面） */
  if (frameRole) role = `' + (window.top !== window.self ? '${frameRole}' : '${role}') + '`;
  return `(function(){var S={SIGNED_OUT:'signed_out',DENIED:'denied',MFA_ENROLL:'mfa_enroll',MFA_VERIFY:'mfa_verify',OK:'ok',ERROR:'error'};
  var c={auth:{getSession:function(){return Promise.resolve({data:{session:{user:{id:'x'}}}});}},
    rpc:function(n){if(n==='menu_get')return Promise.resolve({data:{ok:true,role:'${role}',config:null,updatedAt:null,name:''}});return Promise.resolve({error:{code:'PGRST202',message:n}});},
    from:function(){var q={select:function(){return q;},eq:function(){return q;},order:function(){return q;},limit:function(){return Promise.resolve({data:[],error:null});},gte:function(){return q;}};return q;}};
  window.SUAuth={STATUS:S,ROLE_LABEL:{admin:'管理者',office:'事務所',field:'現場'},client:function(){return c;},
    check:function(){return Promise.resolve({status:S.OK,role:'${role}',roleLabel:'',email:'kakuu@example.com',mfa:true,label:''});}};})();`;
}
const STUB = {
  /* 本物のゲートと同じく、ログインの部品（su-auth.js＝ここでは偽物）を読み込んでから「開ける」と答える */
  'su-app-gate.js': `window.SUAppGate={ run:function(){ return new Promise(function(ok){ if(window.SUAuth) return ok(true);
    var s=document.createElement('script'); s.src='su-auth.js?v=e2e'; s.onload=function(){ ok(true); }; s.onerror=function(){ ok(false); }; document.head.appendChild(s); }); } };`,
  'su-data.js': `window.SU=window.SU||{}; SU.data={ _flagOn:function(){ return false; }, admission:{ liveReady:function(){ return Promise.resolve(false); } }, training:{ liveReady:function(){ return Promise.resolve(false); } } };`,
  'su-data-gas.js': '', 'su-data-supabase.js': '',
  'su-geno.js': `window.SUGeno={ liveReady:function(){ return Promise.resolve(false); } };`,
  'su-sa.js': `window.SUSa={ probe:function(){ return Promise.resolve(false); } };`,
  'su-net.js': '', 'su-report.js': ''
};
const ymd = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();

const srv = await startServer(repo);
const browser = await chromium.launch();

const GATE_NO = `window.SUAppGate={ run:function(){ return Promise.resolve(false); } };`;
async function ctxOf({ role = 'admin', login = true, device = 'office', seed = null, gateNo = false, frameRole = null, extra = {} } = {}) {
  const st = { sent: [], external: [], errs: [] };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route('**/*', (route) => {
    const req = route.request(), u = req.url();
    const g = u.match(/^https:\/\/script\.google\.com\/macros\/s\/([A-Z]+)\/exec/);
    if (g) {
      let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (e) { /* 空 */ }
      st.sent.push({ key: g[1], url: u, body });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer(g[1], body)) });
    }
    if (!u.startsWith(srv.url)) { st.external.push(u); return route.abort(); }
    const name = (u.slice(srv.url.length).split('?')[0] || '').replace(/^\//, '');
    if (name === 'su-backend.json') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"supabase":{}}' });
    if (name === 'su-auth.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: fakeAuth(role, frameRole) });
    if (gateNo && name === 'su-app-gate.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: GATE_NO });
    if (/^supabase-js-/.test(name)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    if (Object.prototype.hasOwnProperty.call(STUB, name)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: STUB[name] });
    return route.continue();
  });
  await context.addInitScript(([ls, o]) => {
    if (window.top !== window.self) return;
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    for (const k of Object.keys(ls)) localStorage.setItem(k, ls[k]);
    localStorage.setItem('su_device_role', o.device);
    if (o.login) {
      localStorage.setItem('sb-jhbernqawjrzqwrmqrih-auth-token', '{"架空":"ログインの記録の印"}');
      localStorage.setItem('su_menu_v1', JSON.stringify({ role: o.role, config: null, at: '2026-12-08T00:00:00Z' }));
    }
    if (o.seed) localStorage.setItem('cs_health_log', o.seed);
  }, [Object.assign({}, LS, extra), { role, login, device, seed }]);
  /* 開いたフレームの数を数える（すぐに外れるフレームも見落とさない） */
  await context.addInitScript(() => {
    if (window.top !== window.self) return;
    window.__csOpened = 0;
    new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.tagName === 'IFRAME' && /connection-settings\.html/.test(n.src)) window.__csOpened++; })))
      .observe(document, { childList: true, subtree: true });
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => st.errs.push(String(e)));
  return { context, page, st };
}
const logOf = (page) => page.evaluate(() => localStorage.getItem('cs_health_log'));
const opened = (page) => page.evaluate(() => window.__csOpened || 0);
const tryOf = (page) => page.evaluate(() => localStorage.getItem('cs_health_try'));
const badge = (page) => page.evaluate(() => {
  const a = document.querySelector('a.tile[href="connection-settings.html"]');
  return a ? Array.from(a.querySelectorAll('.due')).map((x) => x.textContent).join('|') : null;
});
const frames = (page) => page.evaluate(() => document.querySelectorAll('iframe[src*="connection-settings.html"]').length);
async function waitLog(page, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const l = await logOf(page); if (l && JSON.parse(l).at === ymd && (await frames(page)) === 0) return l; await page.waitForTimeout(300); }
  return await logOf(page);
}

try {
  console.log('\n— 1〜3. 管理者・事務所の端末 —');
  {
    const { context, page, st } = await ctxOf({ role: 'admin' });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    const raw = await waitLog(page, 40000);
    const o = raw ? JSON.parse(raw) : null;
    const r = o && o.days && o.days[0] ? o.days[0].r : {};
    t('今日の分を控えた（日付・系統・結果の種類）', o && o.v === 1 && o.csh === true && o.at === ymd && o.days.length === 1, o);
    t('結果の種類: 計画書=読めない・書けない／家族構成図=書けない／過去シフト=版が違う／入居者マスタ=ok／統合同期=確かめられない／体重管理=入っていない／入居申込・調整（読むにログインが要る）=管理者で ok',
      String(r.tp) === 'read,write' && String(r.geno) === 'write' && String(r.analyzer) === 'ver' && String(r.master) === 'ok' && String(r.ws) === 'unk' && String(r.weight) === 'none' && String(r.adm) === 'ok', r);
    t('控えに合言葉・URL・版の番号・答えの中身が入らない', raw && raw.indexOf(TOK) < 0 && raw.indexOf('http') < 0 && !/2026-1[01]-\d\d\./.test(raw) && raw.indexOf('AUTH') < 0, raw);
    t('隠したフレームは終わったら外す', (await frames(page)) === 0);
    await page.waitForTimeout(500);
    t('接続設定のタイルに管理者の札「接続の食い違い3系統」', /^接続の食い違い3系統（\d+\/\d+時点）$/.test(await badge(page) || ''), await badge(page));
    t('送ったのは ping と stateRev だけ', st.sent.length > 0 && st.sent.every((s) => s.body.action === 'ping' || s.body.action === 'stateRev'), [...new Set(st.sent.map((s) => s.body.action))]);
    t('合言葉を URL に載せない・ping の口の無い排泄ケア記録へ合言葉を送らない', st.sent.every((s) => s.url.indexOf(TOK) < 0) && st.sent.filter((s) => s.key === 'HB').every((s) => !('token' in s.body)));
    t('画面の例外 0', st.errs.length === 0, st.errs);
    if (shotDir) await page.locator('#sec-setup, section:has(a[href="connection-settings.html"])').first().screenshot({ path: path.join(shotDir, 'cs_health_menu_badge.png') }).catch(() => {});
    const n0 = st.sent.length;
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(3000);
    t('同じ日にもう一度メニューを開いても回さない（受け口へ送らない・フレームを開かない）', st.sent.length === n0 && (await frames(page)) === 0, st.sent.length - n0);
    t('開き直しても札は出たまま', /^接続の食い違い3系統/.test(await badge(page) || ''), await badge(page));

    console.log('\n— 6. 札を押すと直し方の窓（2026-12-15）—');
    /* 札の文はボタンにカーソルを合わせた時の小窓に出る（2026-12-25・su-tile-alert.js） */
    await page.hover('a.tile[href="connection-settings.html"]');
    await page.click('#tileAlertPop a.ta-i');
    await page.waitForURL(/connection-settings\.html\?view=fix$/, { timeout: 15000 });
    await page.waitForSelector('#csFixDlg[open]', { timeout: 15000 });
    const fx = await page.evaluate(() => ({
      items: Array.from(document.querySelectorAll('#csFixBody .cs-fix-list > li')).map((li) => li.textContent),
      html: document.getElementById('csFixDlg').outerHTML,
      modal: document.getElementById('csFixDlg').matches(':modal')
    }));
    t('札の1押しで接続設定を開き、窓が開く（食い違いの3系統）', fx.modal && fx.items.length === 3, fx.items.length);
    t('系統ごとに種類・頼む先・直し方が出る', fx.items.every((x) => /食い違い：/.test(x) && /頼む先：(事務所で直せる|Claude に頼む|業者)/.test(x)) && fx.items.some((x) => /過去シフト分析/.test(x) && /版が違う/.test(x) && /Claude に頼む/.test(x)), fx.items);
    t('窓に合言葉・URL・版の番号を出さない', fx.html.indexOf(TOK) < 0 && fx.html.indexOf('script.google.com') < 0 && !/2026-1[01]-\d\d\./.test(fx.html));
    if (shotDir) await page.locator('#csFixDlg').screenshot({ path: path.join(shotDir, 'cs_fix_dialog.png') });
    await page.click('#csFixClose');
    t('［閉じる］で閉じる', await page.evaluate(() => !document.getElementById('csFixDlg').open));
    t('画面の例外 0（窓）', st.errs.length === 0, st.errs);

    console.log('\n— 5. 7日分の一覧とボタンでの上書き —');
    await page.goto(srv.url + '/connection-settings.html', { waitUntil: 'load' });
    await page.waitForSelector('#csHealthRun', { state: 'visible', timeout: 15000 });
    const list = await page.evaluate(() => Array.from(document.querySelectorAll('#csHealthLog > li')).map((li) => li.textContent));
    t('「この7日の確かめ」に今日の分が出る（食い違い3件・種類の言葉で）', list.length === 1 && /食い違い 3 件/.test(list[0]) && /個別機能訓練計画書：読めない・書けない/.test(list[0]) && /過去シフト分析：版が違う/.test(list[0]) && !/体重管理/.test(list[0]), list);
    const html = await page.evaluate(() => document.getElementById('csHealth').outerHTML);
    t('一覧に合言葉・URL を出さない', html.indexOf(TOK) < 0 && html.indexOf('script.google.com') < 0);
    if (shotDir) await page.locator('#csHealth').screenshot({ path: path.join(shotDir, 'cs_health_log.png') });
    mock.tpBad = false;
    await page.click('#csHealthRun');
    await page.waitForFunction(() => document.querySelectorAll('#csHealthOut li').length > 3 && !document.getElementById('csHealthRun').disabled, null, { timeout: 30000 });
    const o2 = JSON.parse(await logOf(page));
    t('ボタンで確かめると今日の分を上書きする（1日に1件・直した計画書は ok）', o2.days.length === 1 && String(o2.days[0].r.tp) === 'ok', o2.days[0]);
    const list2 = await page.evaluate(() => document.querySelector('#csHealthLog > li').textContent);
    t('一覧もその場で描き直す（食い違い2件）', /食い違い 2 件/.test(list2), list2);
    t('印刷には出さない', await page.evaluate(() => { const s = Array.from(document.styleSheets).some((ss) => { try { return Array.from(ss.cssRules).some((r) => r.media && /print/.test(r.media.mediaText) && /#csHealth\b/.test(r.cssText)); } catch (e) { return false; } }); return s; }));
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    t('メニューの札も2系統になる', /^接続の食い違い2系統/.test(await badge(page) || ''), await badge(page));
    mock.tpBad = true;
    await context.close();
  }
  console.log('\n— 前の日の控えがある時 —');
  {
    const old = JSON.stringify({ v: 1, csh: true, at: '2000-01-01', days: [{ d: '2000-01-01', r: { ws: ['reach'] } }] });
    const { context, page } = await ctxOf({ role: 'admin', seed: old });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    const raw = await waitLog(page, 40000);
    const o = JSON.parse(raw);
    t('前の日の分しか無ければ回し、7日より前の分は捨てる', o.at === ymd && o.days.length === 1, o.days.map((x) => x.d));
    await context.close();
  }
  console.log('\n— 4. 事務所・現場・ログインなし —');
  {
    const { context, page, st } = await ctxOf({ role: 'office' });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    const raw = await waitLog(page, 40000);
    await page.waitForTimeout(500);
    t('事務所のログインでも回して控える', raw && JSON.parse(raw).at === ymd && st.sent.length > 0);
    t('事務所には札を出さない', (await badge(page)) === '', await badge(page));
    await context.close();
  }
  {
    const { context, page, st } = await ctxOf({ role: 'admin', device: 'field' });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(4000);
    t('現場の端末では管理者でも回さない（送らない・控えない・フレームなし）', st.sent.length === 0 && !(await logOf(page)) && (await frames(page)) === 0, st.sent.length);
    await context.close();
  }
  {
    const { context, page, st } = await ctxOf({ login: false });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(4000);
    t('ログインしていない端末では回さない', st.sent.length === 0 && !(await logOf(page)) && (await frames(page)) === 0, st.sent.length);
    await context.close();
  }
  console.log('\n— 5. 反証レビューで足した場面 —');
  {
    const { context, page, st } = await ctxOf({ role: 'admin', gateNo: true });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    const t0 = Date.now();
    let seen = false;
    while (Date.now() - t0 < 15000) { if ((await opened(page)) && !(await frames(page))) { seen = true; break; } await page.waitForTimeout(200); }
    t('接続設定のゲートが断った時は、すぐにフレームを外す（120秒を待たない）', seen && (await frames(page)) === 0 && Date.now() - t0 < 15000, Date.now() - t0);
    t('ゲートが断った時は送らない・控えない・その日は開かない印 x だけを書く', st.sent.length === 0 && !(await logOf(page)) && /^\d+x$/.test(await tryOf(page) || ''), await tryOf(page));
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    t('ゲートが断った後は、メニューを開き直してもその日はフレームを開かない', (await opened(page)) === 0 && st.sent.length === 0, await opened(page));
    await context.close();
  }
  {
    const { context, page, st } = await ctxOf({ role: 'admin', frameRole: 'field' });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    const t0 = Date.now();
    let seen = false;
    while (Date.now() - t0 < 40000) { if ((await opened(page)) && !(await frames(page))) { seen = true; break; } await page.waitForTimeout(300); }
    t('フレームの中のログインが現場のアカウントの時は控えに残さず、フレームは外す', seen && !(await logOf(page)) && (await frames(page)) === 0, await logOf(page));
    t('画面の例外 0（フレームの中が現場）', st.errs.length === 0, st.errs);
    await context.close();
  }
  {
    const { context, page, st } = await ctxOf({ role: 'admin', extra: { cs_health_try: String(Date.now() - 5 * 60000) } });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(4000);
    t('回し始めて30分の間（途中でメニューを離れた直後）に開いても回し直さない（フレームも開かない）', st.sent.length === 0 && (await opened(page)) === 0 && !(await logOf(page)), st.sent.length);
    await context.close();
  }
  {
    const reach = JSON.stringify({ v: 1, csh: true, at: ymd, days: [{ d: ymd, r: { tp: ['reach'] } }] });
    const tOld = Date.now() - 61 * 60000;
    const { context, page, st } = await ctxOf({ role: 'admin', seed: reach, extra: { cs_health_try: String(tOld) } });
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    const t0 = Date.now();
    while (Date.now() - t0 < 40000) { const l = await logOf(page); if (l && JSON.parse(l).days[0].r.tp && String(JSON.parse(l).days[0].r.tp) !== 'reach' && (await frames(page)) === 0) break; await page.waitForTimeout(300); }
    const o = JSON.parse(await logOf(page));
    t('今日の分に「つながらない」があり60分を過ぎていれば1回回し直す（今日の分を上書き・印 r）', st.sent.length > 0 && o.days.length === 1 && String(o.days[0].r.tp) !== 'reach' && /^\d+r$/.test(await tryOf(page) || '') && parseInt(await tryOf(page), 10) > tOld, o.days[0]);
    const n0 = st.sent.length;
    await page.goto(srv.url + '/index.html', { waitUntil: 'load' });
    await page.waitForTimeout(3000);
    t('回し直した後に開き直しても、すぐにはもう回さない', st.sent.length === n0 && (await frames(page)) === 0, st.sent.length - n0);
    await context.close();
  }
} finally {
  await browser.close();
  srv.close && srv.close();
}
console.log('\n' + (fail ? '✗' : '✓') + ' 接続の確かめの毎朝の自動（本物のブラウザ）: 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
