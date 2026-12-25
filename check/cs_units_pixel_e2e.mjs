/* check/cs_units_pixel_e2e.mjs — 週間計画: 受け口 cs-units の答えを読む画面が、計算を画面に持っていた前の画面と同じ見た目かを比べる（2026-12-12 新設）
 *
 *   node check/cs_units_pixel_e2e.mjs --old <前の care-schedule.html> [--shots <保存先>]
 *   （例: git show 97dbe13:care-schedule.html > /tmp/cs-old.html）
 *
 * 新しい保存先の道（スイッチ care_schedule_v2 を入）・事務所のアカウントで、架空の名簿（check/fixtures/flow.mjs の careDb・
 * 4名に予定・訪問とデイ）を前の画面と今の画面で開き、受け口の偽物（cs-units-fake.mjs・cs-units-calc.js で数える＝本物と同じ式）の答えが
 * 届いた後の 集計の段・盤面・利用者一覧（A3 の印刷の見た目）を1人ずつ撮って画素で比べる。前の画面は今の画面と同じ住所で横取りして返す。
 * 撮る間だけ見た目の動き（transition・animation）と知らせの帯（#toast）を止め、集計の段の操作のボタン（数の無い・端に貼り付くボタン。前の画面どうしでも文字のにじみが撮るたびに揺れる）を見えなくして撮る。違う所があれば exit 1。通信は全部偽物（外へは出ない）。run-all には入れない（前の画面のファイルを渡す道具のため）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import * as F from './fixtures/flow.mjs';
import * as GATE from './fixtures/care-plan-gate.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
if (!args.old) { console.error('使い方: node check/cs_units_pixel_e2e.mjs --old <前の care-schedule.html>'); process.exit(2); }
const OLD = fs.readFileSync(path.resolve(args.old), 'utf8');
const shots = args.shots ? path.resolve(args.shots) : '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = loadPlaywright();
const ROUTED = { supabase: Object.assign({}, F.FLAGS_OFF.supabase, { care_schedule_v2: true }) };

let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 300))); } }
async function waitFor(fn, timeout = 20000) { const t0 = Date.now(); for (;;) { let v; try { v = await fn(); } catch (e) { v = null; } if (v || Date.now() - t0 > timeout) return v; await new Promise((r) => setTimeout(r, 200)); } }

const srv = await startServer(repoDir);
const browser = await chromium.launch();

async function shootAll(useOld) {
  const db = F.careDb();
  /* 介護度・福祉用具・負担割合を散らす（限度額の超過・特定の色も出る形） */
  db.residents.forEach((r, i) => { r.welfareEquipUnits = [0, 1200, 0, 30000][i % 4]; r.copayRate = [1, 2, 3, 1][i % 4]; });
  db.currentResidentId = db.residents[0].id;
  const st = { sb: [], csUnits: [], errors: [], sbKv: { data: db, rev: 5 } };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  await context.addInitScript(({ s }) => { try { if (localStorage.getItem('__seed') === '1') return; for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); localStorage.setItem('__seed', '1'); } catch (e) { /* 何もしない */ } },
    { s: { ...F.storage('office'), su_backend_flags: JSON.stringify(ROUTED), cs_current_resident_v1: db.residents[0].id } });
  const sbBase = F.supabase(st, 'office');
  const kvRpc = {
    kv_get: () => ({ rev: st.sbKv.rev, data: st.sbKv.data, mode: 'live', updatedAt: '' }),
    kv_head: (b) => { const revs = {}; (b.p_keys || []).forEach((k) => { revs[k] = k === 'care_schedule_v2' ? st.sbKv.rev : 0; }); return { revs }; },
    kv_put: (b) => GATE.kvPut(st.sbKv, b, {}),
    cs_plan_status: () => ({ ok: true, enabled: false, minAppVer: 2026112701 }),
    cs_plan_gate: () => GATE.csPlanGate(),
  };
  const master = F.createMaster();
  const kv = F.createKv({ care_schedule_v2: db });
  await context.route('**/*', async (route) => {
    const req = route.request(); const u = req.url();
    if (u.startsWith(srv.url + '/')) {
      const p = u.slice(srv.url.length);
      if (/^\/su-backend\.json(\?|$)/.test(p)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ROUTED) });
      if (useOld && /^\/care-schedule\.html(\?|$)/.test(p)) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: OLD });
      return route.continue();
    }
    const gas = (respond) => { let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; } return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(b)) }); };
    if (u.startsWith(F.MASTER_URL)) return gas(master.respond);
    if (u.startsWith(F.SYNC_URL)) return gas(kv.respond);
    if (u.startsWith(F.SB + '/')) {
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const m = /\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(new URL(u).pathname);
      const fn = m && kvRpc[m[1]];
      if (!fn) return sbBase(route);
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(fn(b)) });
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => st.errors.push(String(e && e.message).slice(0, 200)));
  page.on('dialog', (d) => { d.dismiss().catch(() => {}); });
  await page.goto(srv.url + '/care-schedule.html', { waitUntil: 'load' });
  await page.waitForFunction(() => typeof DB !== 'undefined' && Array.isArray(DB.residents) && DB.residents.length > 3, null, { timeout: 20000 });
  await waitFor(() => page.evaluate(() => !SYNC._busy));
  if (!useOld) t('今の画面: 受け口の答えが届く（ok）', await waitFor(() => page.evaluate(() => typeof csU_ !== 'undefined' && csU_.state === 'ok')), await page.evaluate(() => (typeof csU_ !== 'undefined' ? csU_.state : 'なし')));
  /* 撮る時の揺れ（使用率の棒の動き・知らせの帯の消え方）を止める。画面のコードには触れず、撮る間だけ見た目の動きを切る */
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}#toast{display:none!important}#summary-bar .sum-edit-btn{visibility:hidden!important}' });
  await page.waitForTimeout(800);
  const ids = await page.evaluate(() => DB.residents.slice(0, 5).map((r) => r.id));
  const out = {};
  for (const id of ids) {
    await page.evaluate((x) => { DB.currentResidentId = x; renderAll(); }, id);
    await page.waitForTimeout(150);
    out['sum-' + id] = await page.locator('#summary-bar').screenshot();
    out['board-' + id] = await page.locator('#cal-wrap').screenshot();
  }
  await page.evaluate(() => { openResidentListModal(); });
  await page.waitForTimeout(300);
  out.list = await page.locator('#rl-table').screenshot();
  out.listTotal = await page.locator('#rl-total').screenshot();
  const errs = st.errors.slice();
  await context.close();
  return { out, errs, calls: st.csUnits.length };
}

try {
  const a = await shootAll(true);
  const b = await shootAll(false);
  t('前の画面は受け口を呼ばない・今の画面は呼ぶ', a.calls === 0 && b.calls >= 1, [a.calls, b.calls]);
  t('画面のエラーなし', !a.errs.length && !b.errs.length, [a.errs, b.errs]);
  for (const k of Object.keys(a.out)) {
    const same = Buffer.compare(a.out[k], b.out[k]) === 0;
    t('画素一致: ' + k, same);
    if (shots && !same) { fs.writeFileSync(path.join(shots, k + '.old.png'), a.out[k]); fs.writeFileSync(path.join(shots, k + '.new.png'), b.out[k]); }
  }
} finally {
  await browser.close(); srv.close && srv.close();
}
console.log(`\ncs_units_pixel_e2e: ${pass} 件合格 / ${fail} 件失敗`);
process.exit(fail ? 1 : 0);
