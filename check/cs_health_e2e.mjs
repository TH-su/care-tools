/* check/cs_health_e2e.mjs — 接続設定：「接続を確かめる」（本人指示 2026-12-12）
 *
 * 使い方: node check/cs_health_e2e.mjs [リポジトリの場所（既定は1つ上）] [絵を残す場所（任意）]
 * ★架空データだけ。通信は全部横取りし、Google の受け口は偽物が答える。外へは出さない。
 * 確かめること:
 *   1. 押すと、まだ Google の受け口を使う系統ごとに「つながる・版・読む・書く」の1行が出る。ログインだけで使える系統は出さない
 *   2. 食い違い（合言葉違い・見るだけの合言葉・古い版・読み取りにログインが要る）は ⚠ の1文と、畳んだ「管理者向けの直し方」で出す
 *   3. 版の番号は管理者のログインの時だけ出る。事務所のログインでは番号を出さない
 *   4. 合言葉・受け口の答えの中身（承認の URL）が画面に出ない。送ったのは ping と stateRev だけ
 *   5. ping の口の無い系統（排泄ケア記録）へ合言葉を送らない
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer } from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(process.argv[2] || path.join(here, '..'));
const shotDir = process.argv[3] || '';
const { chromium } = loadPlaywright();

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'OK  ' : 'NG  ') + msg); if (!cond) fails++; };

const TOK = 'TOKEN-SENTINEL-架空-5a6b';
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
/* 偽の受け口の答え。計画書は合言葉違い・家族構成図は見るだけ・過去シフトは古い版・入居申込・調整は読み取りにログインが要る */
function answer(key, body) {
  if (key === 'WS') return { ok: true, server: 'silverunix-sync', codeVersion: '2026-10-17.1' };
  if (key === 'ADM') return { ok: true, server: 'silverunix-admission', codeVersion: '2026-10-29.1', readRole: 'on', authUrl: 'https://example.invalid/AUTH-SECRET-URL' };
  if (key === 'TP') return { ok: false, error: 'unauthorized' };
  if (key === 'MA') return body.action === 'stateRev' ? { ok: true, rev: 7 } : { ok: true, role: 'full', readRole: 'off' };
  if (key === 'MSK') return { ok: true, role: 'full', ver: '2026-11-18b' };
  if (key === 'GE') return { ok: true, auth: 'ok', role: 'view', codeVersion: '2026-11-03.1', cutover: true };
  if (key === 'AN') return { ok: true, server: 'shiftanalyzer-gas', role: 'rw', codeVersion: '2026-10-06.1' };
  if (key === 'HB') return { ok: false, error: 'unknown action' };
  return { ok: false, error: 'unknown action' };
}
const STUB = {
  'su-app-gate.js': `window.SUAppGate={ run:function(){ return Promise.resolve(true); } };`,
  'su-data.js': `window.SU=window.SU||{}; SU.data={ _flagOn:function(){ return false; }, admission:{ liveReady:function(){ return Promise.resolve(false); } }, training:{ liveReady:function(){ return Promise.resolve(false); } } };`,
  'su-data-gas.js': '', 'su-data-supabase.js': '',
  /* 家族構成図の「ログインだけで使えるか」は場面ごとに変える（window.__CSH.geno: 'false'・'late'＝2秒後に true・'never'＝答えない） */
  'su-geno.js': `window.SUGeno={ liveReady:function(){ var m=(window.__CSH||{}).geno;
    if(m==='late') return new Promise(function(ok){ setTimeout(function(){ ok(true); }, 2000); });
    if(m==='never') return new Promise(function(){});
    return Promise.resolve(false); } };`,
  'su-sa.js': `window.SUSa={ probe:function(){ return Promise.resolve(false); } };`,
  'su-auth.js': '', 'su-net.js': '', 'su-report.js': ''
};

const srv = await startServer(repo);
const browser = await chromium.launch();

async function run(auth, shotName, csh) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const sent = [];
  await ctx.route('**/*', (route) => {
    const req = route.request(), u = req.url();
    const g = u.match(/^https:\/\/script\.google\.com\/macros\/s\/([A-Z]+)\/exec/);
    if (g) {
      let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (e) {}
      sent.push({ key: g[1], url: u, body });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer(g[1], body)) });
    }
    if (!u.startsWith(srv.url)) return route.abort();
    const name = (u.slice(srv.url.length).split('?')[0] || '').replace(/^\//, '');
    if (name === 'su-backend.json') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"supabase":{}}' });
    if (/^supabase-js-/.test(name)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
    if (Object.prototype.hasOwnProperty.call(STUB, name)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: STUB[name] });
    return route.continue();
  });
  await ctx.addInitScript(([st, a, c]) => {
    for (const k of Object.keys(st)) localStorage.setItem(k, st[k]);
    window.__CSH = c || {};
    window.SUAuth = { check() { return a === 'hang' ? new Promise(function () {}) : Promise.resolve(a); }, client() { return null; } };
  }, [LS, auth, csh || null]);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(srv.url + '/connection-settings.html', { waitUntil: 'load' });
  await page.waitForSelector('#csHealthRun', { state: 'visible', timeout: 15000 });
  const t0 = Date.now();
  await page.click('#csHealthRun');
  await page.waitForFunction(() => document.querySelectorAll('#csHealthOut li').length > 3 && !document.getElementById('csHealthRun').disabled, null, { timeout: 25000 });
  const ms = Date.now() - t0;
  const rows = await page.evaluate(() => [...document.querySelectorAll('#csHealthOut > li')].map((li) => ({
    cls: li.className, text: li.textContent, title: (li.querySelector('.stp') || {}).textContent || '', mark: (li.querySelector('.st') || {}).textContent || '',
    line: (li.querySelector('.msg') || {}).textContent || '', fix: [...li.querySelectorAll('.fix')].map((p) => p.firstChild.textContent),
    admin: [...li.querySelectorAll('details')].map((d) => d.textContent), all: li.textContent })));
  const html = await page.evaluate(() => document.getElementById('csHealth').outerHTML);
  if (shotDir && shotName) {
    await page.evaluate(() => document.querySelectorAll('#csHealthOut details').forEach((d, i) => { if (i === 0) d.open = true; }));
    await page.locator('#csHealth').screenshot({ path: path.join(shotDir, shotName) });
  }
  await ctx.close();
  return { rows, html, sent, errs, ms };
}
const row = (rows, t) => rows.find((r) => r.title === t) || {};

try {
  {
    const { rows, html, sent, errs } = await run({ status: 'ok', role: 'admin', mfa: true }, 'cs_health_admin.png');
    ok(errs.length === 0, '画面の例外 0（' + errs.join(' / ') + '）');
    ok(/^食い違いが 3 件あります/.test(rows[0].text), '1. 先頭に食い違いのある系統の数（計画書・家族構成図・過去シフトの3件）が出る（' + rows[0].text + '）');
    const ws = row(rows, '週間計画・ワースケ・シフト');
    ok(/つながる：できます/.test(ws.line) && /版 2026-10-17\.1/.test(ws.line) && /読む：できます/.test(ws.line) && /書く：確かめられません/.test(ws.line) && ws.mark === '・', '1. 統合同期の1行（' + ws.line + '）');
    const ma = row(rows, '入居者マスタ・フェイスシート');
    ok(ma.mark === '✓' && /版の番号を返しません/.test(ma.line) && /書く：できます/.test(ma.line), '1. 入居者マスタは ✓（' + ma.line + '）');
    const tp = row(rows, '個別機能訓練計画書');
    ok(tp.mark === '✕' && /合言葉が合っていない/.test(tp.fix.join()) && /正しい合言葉/.test(tp.admin.join()), '2. 計画書の合言葉違いは ⚠ の1文と管理者向けの直し方（' + tp.fix.join() + '）');
    const ge = row(rows, 'ジェノグラム');
    ok(ge.mark === '✕' && /見るだけの合言葉/.test(ge.fix.join()) && /書く：できません/.test(ge.line), '2. 家族構成図の見るだけの合言葉は食い違い（' + ge.line + '）');
    const an = row(rows, '過去シフト分析');
    ok(an.mark === '✕' && /古い版/.test(an.fix.join()) && /2026-11-03\.2/.test(an.admin.join()), '2. 過去シフトの古い版は食い違い（' + an.fix.join() + '）');
    const adm = row(rows, '入居申込・調整');
    ok(adm.mark === '✓' && /読む：できます/.test(adm.line), '1. 入居申込・調整（readRole on）は管理者のログインで読める（' + adm.line + '）');
    const hb = row(rows, '排泄ケア記録');
    ok(hb.mark === '・' && /読む：確かめられません/.test(hb.line), '1. 排泄ケア記録は つながるだけ（' + hb.line + '）');
    const wt = row(rows, '体重管理');
    ok(wt.mark === '・' && /接続先がまだ入っていません/.test(wt.line) && wt.fix.length === 0, '1. 接続先を入れていない系統は「まだ入っていません」で食い違いにしない（' + wt.line + '）');
    ok(html.indexOf(TOK) < 0 && html.indexOf('AUTH-SECRET-URL') < 0, '4. 合言葉・承認の URL が画面に出ない');
    ok(sent.every((s) => s.body.action === 'ping' || s.body.action === 'stateRev'), '4. 送ったのは ping と stateRev だけ（' + [...new Set(sent.map((s) => s.body.action))].join(',') + '）');
    ok(sent.every((s) => s.url.indexOf(TOK) < 0), '4. 合言葉を URL に載せない');
    ok(sent.filter((s) => s.key === 'HB').every((s) => !('token' in s.body)), '5. 排泄ケア記録へは合言葉を送らない');
  }
  {
    const { rows, html, errs } = await run({ status: 'ok', role: 'office', mfa: false }, 'cs_health_office.png');
    ok(errs.length === 0, '画面の例外 0（事務所）');
    ok(!/版 20\d\d-/.test(html) && /番号は管理者のログインで出します/.test(html), '3. 事務所のログインでは版の番号を出さない');
    const an = row(rows, '過去シフト分析');
    ok(/古い版/.test(an.fix.join()) && html.indexOf('2026-10-06') < 0 && html.indexOf('2026-10-17.1') < 0, '3. 古い版の食い違いは事務所にも出る（公開中の版の番号は行にも畳んだ直し方にも出さない）');
  }
  {
    const { rows, errs } = await run({ status: 'ok', role: 'field', mfa: false }, '');
    ok(errs.length === 0, '画面の例外 0（現場のアカウント）');
    const adm = row(rows, '入居申込・調整');
    ok(adm.mark === '✕' && /読む：できません/.test(adm.line) && /ログインし直して/.test(adm.fix.join()), '2. readRole on・現場のアカウントでは読めない食い違い（' + adm.line + '）');
  }
  {
    /* 画面を開いてすぐ押した時: 家族構成図の「ログインだけで使える」が2秒後に分かる → 待ってから対象を決め、家族構成図は確かめない */
    const { rows, errs } = await run({ status: 'ok', role: 'admin', mfa: true }, '', { geno: 'late' });
    ok(errs.length === 0 && !rows.some((r) => r.title === 'ジェノグラム'), '2. すぐ押しても、ログインだけで使える家族構成図は確かめない（' + rows.map((r) => r.title).filter(Boolean).join('・') + '）');
  }
  {
    /* 家族構成図の「ログインだけで使えるか」が答えない（時間切れ）→ 家族構成図は ✓ にせず、確かめられなかった旨を出す */
    const { rows, errs, ms } = await run({ status: 'ok', role: 'admin', mfa: true }, '', { geno: 'never' });
    const ge = row(rows, 'ジェノグラム');
    ok(errs.length === 0 && ge.mark !== '✓' && /切り替え済みかを確かめられませんでした/.test(ge.all || ''), '2. 時間切れの家族構成図は ✓ にしない（' + ge.mark + '・' + Math.round(ms / 1000) + '秒）');
  }
  {
    /* ログインの確かめが止まったまま → 10秒で打ち切ってボタンが戻る */
    const { rows, errs, ms } = await run('hang', '');
    ok(errs.length === 0 && rows.length > 3 && ms < 15000, '5. ログインの確かめが止まってもボタンが戻る（' + Math.round(ms / 1000) + '秒）');
  }
} finally {
  await browser.close();
  srv.close && srv.close();
}
console.log(fails ? `NG ${fails} 件` : 'すべて OK');
process.exit(fails ? 1 : 0);
