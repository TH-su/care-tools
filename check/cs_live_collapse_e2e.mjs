/* check/cs_live_collapse_e2e.mjs — 接続設定：ログインだけで使える系統を1行にまとめる・配った接続先を受け取っていない端末の一覧（本人指示 2026-12-06）
 *
 * 使い方: node check/cs_live_collapse_e2e.mjs [リポジトリの場所（既定は1つ上）]
 * ★架空データだけ。通信は全部横取りし、持ち主の画面の確かめ（liveReady／probe）とログインの部品は偽物が答える。外へは出さない。
 * 確かめること:
 *   1. 「使える」と答えた系統（入居申込・調整・計画書・家族構成図・過去シフト・体重管理）の欄は畳んだ中へ移り、上に「〇〇・〇〇：設定は要りません（ログインで使えます）」の1行が出る。
 *      まだ要る系統（統合同期・排泄など）は今までどおり並ぶ
 *   2. 答えが分からない（返事が来ない・例外・false）系統は移さない＝欄を今までどおり出す。全部分からない時は1行を出さない
 *   3. 入力の途中の欄（保存していない値がある）は、答えが後から来ても移さない
 *   4. 畳んだ中の欄も、控えから戻す・一括保存で今までどおり値が入り保存される
 *   5. 一括保存などで畳んだ中の欄に ⚠ が出たら、畳みを開いて見せる
 *   6. 体重管理は体重の記録を読まずに確かめる（weight_mirror_state と weight_mode だけ）
 *   7. 管理者（2段階認証）には「配った接続先を受け取っていない端末」が出て、端末の番号は頭8文字だけ・用途・最後に見た日が出る。
 *      0台なら「ありません」、一覧の口が無い（古いデータベース）時は何も出さない。管理者でない時は呼ばない
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(process.argv[2] || path.join(here, '..'));
const { chromium } = loadPlaywright();

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'OK  ' : 'NG  ') + msg); if (!cond) fails++; };

/* 持ち主の画面の確かめの偽物。window.__CS.live[id] が true/false/'never'/'throw'、数なら その ms 後に true */
const ans = (id) => `(function(){ var v=(window.__CS&&window.__CS.live||{})['${id}'];
  if(v==='never') return new Promise(function(){});
  if(v==='throw') return Promise.reject(new Error('x'));
  if(typeof v==='number') return new Promise(function(ok){ setTimeout(function(){ ok(true); }, v); });
  return Promise.resolve(v===true); })()`;
const STUB = {
  'su-app-gate.js': `window.SUAppGate={ run:function(){ return Promise.resolve(true); } };`,
  'su-data.js': `window.SU=window.SU||{}; SU.data={ _flagOn:function(sb,k){ return !!(sb&&sb[k]===true); },
    admission:{ liveReady:function(){ return ${ans('adm')}; } }, training:{ liveReady:function(){ return ${ans('tp')}; } } };`,
  'su-data-gas.js': '', 'su-data-supabase.js': '',
  'su-geno.js': `window.SUGeno={ liveReady:function(){ return ${ans('geno')}; } };`,
  'su-sa.js': `window.SUSa={ probe:function(){ return ${ans('analyzer')}; } };`,
  'su-res-read.js': `window.SUResRead={ liveReady:function(){ return ${ans('master')}; } };`,
  'su-ho-read.js': `window.SUHoRead={ liveReady:function(){ return ${ans('msk')}; } };`,
  'su-auth.js': '', 'su-net.js': '', 'su-report.js': ''
};

/* ログインの部品の偽物（ページより先に置く）。呼んだ RPC・表の名前を __CS.calls に残す */
function initAuth() {
  const C = window.__CS;
  C.calls = [];
  window.SUAuth = {
    check() { return Promise.resolve(C.auth); },
    client() {
      return {
        auth: { getSession: () => Promise.resolve({ data: { session: {} } }) },
        rpc(fn) {
          C.calls.push('rpc:' + fn);
          if (fn === 'device_config_get') return Promise.resolve({ data: { ok: true, role: 'office', items: {}, ver: null, allVer: null } });
          if (fn === 'weight_mirror_state') return Promise.resolve({ data: { ok: true, by: C.weightBy || 'server' } });
          if (fn === 'device_config_list') return Promise.resolve({ data: { ok: true, keys: [], rows: [] } });
          if (fn === 'device_config_pending') {
            if (C.pending === 'missing') return Promise.resolve({ error: { code: 'PGRST202', message: 'not found' } });
            return Promise.resolve({ data: C.pending });
          }
          return Promise.resolve({ error: { code: 'x' } });
        },
        from(t) {
          C.calls.push('from:' + t);
          const q = { select() { return q; }, limit() { return Promise.resolve(t === 'weight_mode' ? { data: [{ mode: C.weightMode || 'live' }] } : { error: { code: 'x' } }); } };
          return q;
        }
      };
    }
  };
}

const KEY32 = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const srv = await startServer(repo);
const browser = await chromium.launch();

async function open(cs, opt = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route('**/*', (route) => {
    const u = route.request().url();
    if (!u.startsWith(srv.url)) return route.abort();
    const name = (u.slice(srv.url.length).split('?')[0] || '').replace(/^\//, '');
    if (name === 'su-backend.json') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: { weight: cs.weightFlag !== false } }) });
    if (/^supabase-js-/.test(name)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    if (Object.prototype.hasOwnProperty.call(STUB, name)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: STUB[name] });
    return route.continue();
  });
  await ctx.addInitScript(([c, st]) => {
    window.__CS = c;
    for (const k of Object.keys(st)) localStorage.setItem(k, st[k]);
  }, [cs, Object.assign({ su_device_role: 'office', cs_wiz_hidden: '1' }, opt.ls || {})]);
  await ctx.addInitScript(initAuth);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(srv.url + '/connection-settings.html', { waitUntil: 'load' });
  await page.waitForSelector('#card-ws', { timeout: 15000 });
  return { ctx, page, errs };
}
const where = (page) => page.evaluate(() => {
  const o = {};
  document.querySelectorAll('[id^="card-"]').forEach((c) => { o[c.id.slice(5)] = c.parentNode.id || c.parentNode.tagName; });
  return o;
});
const lineText = (page) => page.evaluate(() => { const b = document.getElementById('csLive'); return b && !b.hidden ? (document.getElementById('csLiveLine') || {}).textContent || '' : ''; });

const ADMIN = { status: 'ok', role: 'admin', mfa: true };
const OFFICE = { status: 'ok', role: 'office', mfa: false };

try {
  /* 1・2・6・7（管理者・一覧あり） */
  {
    const cs = { live: { adm: true, tp: 'never', geno: 'throw', analyzer: false, master: true, msk: true }, auth: ADMIN,
      pending: { ok: true, today: '2026-12-06', allVer: '2026-12-01T00:00:00+00:00', rows: [
        { short: KEY32.slice(0, 8), role: 'field', login: true, lastDay: '2026-12-05', got: null },
        { short: 'ffeeddcc', role: 'office', login: false, lastDay: '2026-11-20', got: '2026-11-01T00:00:00+00:00' },
        { short: 'BADKEY!!', role: 'office', login: true, lastDay: '2026-12-01', got: null }] } };
    const { ctx, page, errs } = await open(cs);
    await page.waitForFunction(() => { const b = document.getElementById('csLive'); return b && !b.hidden; }, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const w = await where(page);
    const line = await lineText(page);
    ok(w.adm === 'csLiveMore' && w.weight === 'csLiveMore', `1. 使えると答えた系統（入居申込・調整・体重）は畳んだ中へ移る（${JSON.stringify(w)}）`);
    ok(line === '入居申込・調整・体重管理：設定は要りません（ログインで使えます）', `1. 1行に系統の名前と「設定は要りません（ログインで使えます）」が出る（${line}）`);
    ok(w.ws === 'cards' && w.haiben === 'cards' && w.med === 'cards' && w.report === 'cards', '1. まだ要る系統（統合同期・排泄・薬効・不具合の報告先）は今までどおり並ぶ');
    ok(w.master === 'cards' && w.msk === 'cards', '1. 入居者マスタ・申送は（持ち主の確かめが使えると答えても）接続先が要る場面があるので並べたまま');
    const loaded = await page.evaluate(() => [...document.scripts].map((x) => x.getAttribute('src') || '').filter((x) => /su-res-read|su-ho-read|su-weight-live/.test(x)));
    ok(loaded.length === 0, `1. 入居者マスタ・申送・体重の部品は読み込まない（${loaded.join(',')}）`);
    ok(w.tp === 'cards' && w.geno === 'cards' && w.analyzer === 'cards', '2. 答えが来ない・例外・false の系統（計画書・家族構成図・過去シフト）は移さない');
    const closed = await page.evaluate(() => !document.getElementById('csLiveMore').open);
    ok(closed, '1. 畳んだ中は初めは閉じている');
    const calls = await page.evaluate(() => window.__CS.calls);
    ok(calls.includes('rpc:weight_mirror_state') && calls.includes('from:weight_mode') && !calls.some((c) => /weight_get|weight_rec/.test(c)), `6. 体重は写し返しの受け持ちと印だけを読む（${calls.filter((c) => /weight/.test(c)).join(',')}）`);
    /* 7. 一覧 */
    await page.waitForSelector('#distPend table', { timeout: 10000 }).catch(() => {});
    const pend = await page.evaluate(() => {
      const p = document.getElementById('distPend');
      return p ? { text: p.textContent, rows: [...p.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent)), head: [...p.querySelectorAll('th')].map((x) => x.textContent) } : null;
    });
    ok(pend && pend.head.join('|') === '端末の番号（頭8文字）|用途|最後に見た日', `7. 見出しは 端末の番号（頭8文字）・用途・最後に見た日（${pend && pend.head.join('|')}）`);
    ok(pend && pend.rows.length === 2 && pend.rows[0].join('|') === 'a1b2c3d4|現場|2026-12-05' && pend.rows[1].join('|') === 'ffeeddcc|事務所（ログインしていない）|2026-11-20', `7. 行は頭8文字・用途・最後に見た日（形の違う番号は出さない）（${JSON.stringify(pend && pend.rows)}）`);
    const body = await page.evaluate(() => document.body.innerText);
    ok(!body.includes(KEY32) && !body.includes('BADKEY'), '7. 端末の番号の全部・形の違う番号は画面に出ない');
    const ls = await page.evaluate(() => Object.keys(localStorage).filter((k) => /pend|seen/.test(k)));
    ok(ls.length === 0, `7. 一覧を端末に残さない（${ls.join(',')}）`);
    /* 目で確かめる絵（環境変数 CS_SHOTS に置き場を書いた時だけ・架空データ） */
    if (process.env.CS_SHOTS) {
      await page.locator('#csLive').screenshot({ path: path.join(process.env.CS_SHOTS, 'cs-live.png') });
      await page.locator('#distPend').screenshot({ path: path.join(process.env.CS_SHOTS, 'dist-pend.png') });
    }
    /* 5. 畳んだ中の欄の ⚠ は畳みを開いて見せる（一括保存で URL の形が違う時） */
    await page.evaluate(() => { const d = document.getElementById('csLiveMore'); d.open = true; document.getElementById('u_adm').value = 'https://example.invalid/kakuu'; d.open = false; });
    await page.click('#saveAll');
    await page.waitForTimeout(500);
    const opened = await page.evaluate(() => ({ open: document.getElementById('csLiveMore').open, ng: !!document.querySelector('#card-adm .res.ng') }));
    ok(opened.open === true && opened.ng === true, `5. 一括保存で畳んだ中の欄に ⚠ が出たら畳みを開く（${JSON.stringify(opened)}）`);
    ok(errs.length === 0, `画面のエラーなし（${errs.join(' / ')}）`);
    await ctx.close();
  }
  /* 2. 全部分からない時は1行を出さない・7. 一覧の口が無い時は何も出さない */
  {
    const { ctx, page, errs } = await open({ live: {}, auth: ADMIN, pending: 'missing', weightMode: 'shadow' });
    await page.waitForTimeout(2500);
    const w = await where(page);
    ok(Object.values(w).every((p) => p === 'cards') && (await lineText(page)) === '', '2. どれも使えると分からない時は1行を出さず、欄を全部今までどおり並べる（体重の印が写しの期間なら体重も出す）');
    const pend = await page.evaluate(() => { const p = document.getElementById('distPend'); return p ? p.textContent : 'none'; });
    ok(pend === '', `7. 一覧の口が無い（古いデータベース）時は何も出さない（${pend}）`);
    ok(errs.length === 0, `画面のエラーなし（${errs.join(' / ')}）`);
    await ctx.close();
  }
  /* 7. 0台・管理者でない時は呼ばない */
  {
    const { ctx, page } = await open({ live: {}, auth: ADMIN, pending: { ok: true, today: '2026-12-06', allVer: '2026-12-01T00:00:00+00:00', rows: [] } });
    await page.waitForTimeout(2000);
    const t = await page.evaluate(() => (document.getElementById('distPend') || {}).textContent || '');
    ok(/受け取っていない端末はありません/.test(t), `7. 0台なら「受け取っていない端末はありません」（${t}）`);
    await ctx.close();
  }
  {
    const { ctx, page } = await open({ live: {}, auth: OFFICE, pending: { ok: true, rows: [] } });
    await page.waitForTimeout(2000);
    const calls = await page.evaluate(() => window.__CS.calls);
    ok(!calls.includes('rpc:device_config_pending') && !(await page.evaluate(() => !!document.getElementById('distPend'))), '7. 管理者（2段階認証）でない時は一覧を呼ばず出さない');
    await ctx.close();
  }
  /* 3. 入力の途中の欄は移さない */
  {
    const { ctx, page } = await open({ live: { tp: 1500, adm: 1500 }, auth: OFFICE });
    await page.fill('#u_tp', 'https://script.google.com/macros/s/KAKUU_tp_9999999999/exec');
    await page.waitForTimeout(2500);
    const w = await where(page);
    ok(w.tp === 'cards' && w.adm === 'csLiveMore', `3. 入力の途中の欄（計画書）は移さず、ほかの使える系統（入居申込・調整）は移す（${w.tp}・${w.adm}）`);
    await ctx.close();
  }
  /* 4. 畳んだ中の欄も控えから戻す・一括保存で入る */
  {
    const ADM = 'https://script.google.com/macros/s/KAKUU_adm_000000001/exec';
    const { ctx, page, errs } = await open({ live: { adm: true }, auth: OFFICE }, { ls: { adm_cfg: JSON.stringify({ url: ADM, token: 'kakuu-adm-token' }) } });
    await page.waitForFunction(() => document.getElementById('card-adm').parentNode.id === 'csLiveMore', null, { timeout: 15000 });
    await page.fill('#bkPass', 'kakuu-pass-1234');
    await page.click('#bkMake');
    await page.waitForFunction(() => document.getElementById('bkOut').value.length > 20, null, { timeout: 15000 });
    const bk = await page.evaluate(() => document.getElementById('bkOut').value);
    await page.evaluate(() => { localStorage.removeItem('adm_cfg'); });
    await page.fill('#bkPass', 'kakuu-pass-1234');
    await page.fill('#bkIn', bk);
    await page.click('#bkRestore');
    await page.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('adm_cfg') || 'null'); } catch (e) { return false; } }, null, { timeout: 15000 }).catch(() => {});
    const got = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem('adm_cfg') || 'null'); } catch (e) { return null; } });
    ok(got && got.url === ADM && got.token === 'kakuu-adm-token', `4. 畳んだ中の欄（入居申込・調整）も控えから戻して保存できる（${got ? got.url === ADM : 'なし'}）`);
    ok(errs.length === 0, `画面のエラーなし（${errs.join(' / ')}）`);
    await ctx.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
console.log(fails ? `\n失敗 ${fails} 件` : '\nすべて合格');
process.exit(fails ? 1 : 0);
