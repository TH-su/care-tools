/* check/dcr_hosp_e2e.mjs — デイ利用表の「入院中の表示」のオン・オフの通し試験（2026-12-29 新設・本人指示）
 *   node check/dcr_hosp_e2e.mjs [--shots <保存先>]
 *
 * 何を守るか（本人指示「スイッチを使うと、このアプリ内のどの画面でも入院中が表示されないように」）:
 *   1. 既定はオンで、入院中の方は今までどおり出る
 *   2. オフにすると、7つのタブのどこにも、入院中の方の氏名も「入院」の字も出ない。ほかの方は残る
 *   3. 利用・入浴の合計はオン・オフで変わらない
 *   4. 読み込み直してもオフのまま。オンに戻すと最初と同じ中身に戻る。端末に残すのは印だけ
 *   5. 紙には人数の注記が1つ出る（氏名は出さない）。オンの紙には出ない
 *   6. スイッチは保存の口を呼ばない。全員が入院中の時は、空の理由と戻し方を出す
 * ★通信は全部横取りする（外へは出ない）。データは check/fixtures/flow.mjs の架空の入居者だけ。
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import * as F from './fixtures/flow.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const shots = args.shots ? path.resolve(args.shots) : '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 500))); }
}
async function waitFor(fn, timeout = 15000) {
  const t0 = Date.now();
  for (;;) {
    let v; try { v = await fn(); } catch (e) { v = null; }
    if (v || Date.now() - t0 > timeout) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
}
/* 今日から8日以内の月曜（架空の方のデイの日・日本時間） */
const DAY = (() => {
  const n = new Date(Date.now() + 9 * 3600 * 1000);
  for (let i = 0; i < 8; i++) { const d = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + i)); if (d.getUTCDay() === 1) return d.toISOString().slice(0, 10); }
  return '';
})();
const srv = await startServer(repoDir);
const browser = await chromium.launch();
const FLAGS = { supabase: { ...F.FLAGS_OFF.supabase, care_schedule_v2: true, master_live: true } };
const TABS = ['sc-roster', 'sc-daylist', 'sc-allweek', 'sc-med', 'sc-weekly', 'sc-today', 'sc-transport'];

/* hospN: デイの4名のうち後ろから何名を入院中にするか */
async function run(hospN) {
  const db = F.careDb();
  const day = db.residents.slice(0, 4);
  day.forEach((r, i) => { r.hospitalized = i >= 4 - hospN; });
  const people = {}; day.forEach((r) => { people[String(r.id)] = { pick: true, drop: true, hasAddr: false, hasInfo: false, rev: 1 }; });
  const st = { errors: [], writes: [] };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  const s = F.storage('office');
  delete s.rmaster_cfg; delete s.su_sync_common; delete s.ws_settings;
  s.su_backend_flags = JSON.stringify(FLAGS);
  await context.addInitScript((x) => { if (localStorage.getItem('__seeded') === '1') return; for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v); localStorage.setItem('__seeded', '1'); }, s);
  const base = F.supabase({ sb: [], gas: [], ext: [], errors: [] }, 'office');
  await context.route('**/*', (route) => {
    const req = route.request(), u = req.url();
    if (u.startsWith(srv.url + '/')) return /\/su-backend\.json(\?|$)/.test(u) ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FLAGS) }) : route.continue();
    if (!u.startsWith(F.SB + '/')) return route.abort();
    const m = /\/rest\/v1\/rpc\/(\w+)$/.exec(new URL(u).pathname);
    if (m && /put|_add$|_set|decide/.test(m[1]) && req.method() !== 'OPTIONS') st.writes.push(m[1]);
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
    const out = !m || req.method() === 'OPTIONS' ? null
      : m[1] === 'kv_get' ? { ok: true, rev: 3, data: db, updatedAt: '' }
      : m[1] === 'kv_head' ? { revs: { [b.p_keys && b.p_keys[0]]: 3 } }
      : m[1] === 'res_mode_get' ? { mode: 'live', stateRev: 1 }
      : m[1] === 'dcr_day_req_list' ? { ok: true, can_decide: true, rows: [] }
      : m[1] === 'dcr_tr_get' ? { ok: true, day: b.p_day, settings: { cars: [], drivers: [], rev: 1 }, people, plans: {}, seed: {} }
      : null;
    if (!out) return base(route);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(out) });
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => st.errors.push(String(e && e.message).slice(0, 200)));
  const open = async () => {
    await page.goto(srv.url + '/daycare-roster.html', { waitUntil: 'load' });
    await waitFor(() => page.evaluate(() => /取得OK/.test(document.getElementById('syncState').textContent)));
    await waitFor(() => page.evaluate(() => !document.querySelector('.tnav button[data-sc="sc-transport"]').hidden));
  };
  await open();
  return { page, st, context, open, names: day.map((r) => r.name) };
}
/* 7つのタブを順に開き、タブごとの画面の文字（読み上げ・吹き出しの字も）を集める */
async function texts(page) {
  const out = {};
  for (const sc of TABS) {
    await page.click(`.tnav button[data-sc="${sc}"]`);
    for (const [tab, sel] of [['sc-today', '#ddDay'], ['sc-transport', '#dtrBox select[aria-label="送迎表の日付"]:not([disabled])']]) {
      if (sc !== tab) continue;
      await page.locator(sel).waitFor({ timeout: 15000 });
      await page.selectOption(sel, DAY);
      await page.waitForTimeout(700);
    }
    out[sc] = await page.evaluate((id) => {
      const el = document.getElementById(id), at = [...el.querySelectorAll('[title],[aria-label]')].map((x) => (x.title || '') + ' ' + (x.getAttribute('aria-label') || '')).join(' ');
      return (el.innerText + ' ' + at + ' ' + document.getElementById('legend').innerText).replace(/[ \u3000\n\t]+/g, '');
    }, sc);
  }
  return out;
}
/* 帳票の5つのタブを印刷部品で準備し、PDF のページ数・紙に出る文字・注記の有無を見る（印刷の窓は開かない） */
async function papers(page) {
  const out = {};
  for (const sc of TABS.slice(0, 5)) {
    await page.click(`.tnav button[data-sc="${sc}"]`);
    await page.evaluate((x) => { window.print = function () {}; window.SUPrint.print(x); }, sc);
    await page.emulateMedia({ media: 'print' });
    const tx = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ''));
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    out[sc] = { n: (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, tx, note: tx.includes('※入院中の1名は載せていません') };
    await page.emulateMedia({ media: null });
    await page.evaluate(() => window.SUPrint.clear && window.SUPrint.clear());
  }
  return out;
}
const bare = (n) => n.replace(/[ \u3000]/g, '');
const totals = (page) => page.evaluate(() => [...document.querySelectorAll('#roster tfoot tr')].map((r) => r.textContent).join('|'));
const sw = (page) => page.evaluate(() => { const b = document.getElementById('btnHosp'); return [b.getAttribute('role'), b.getAttribute('aria-checked'), b.innerText.replace(/\s+/g, '')].join(' '); });
const note = (page) => page.evaluate(() => [...document.querySelectorAll('#legend .hide-print-note')].map((x) => x.textContent).join('|'));

{
  const E = await run(1), { page } = E, H = bare(E.names[3]), REST = E.names.slice(0, 3).map(bare);
  t('最初はオン', (await sw(page)) === 'switch true 入院中の表示オン', await sw(page));
  const on = await texts(page), sum = await totals(page);
  for (const sc of TABS) t('オン ' + sc + ': 今までどおり' + (sc === 'sc-transport' ? '「入院中の 1名は外しています」が出る' : '入院中の方が出る'), sc === 'sc-transport' ? on[sc].includes('入院中の1名は外しています') : on[sc].includes(H), on[sc].slice(0, 300));
  t('オンの紙に注記は無い', (await note(page)) === '');
  if (shots) { await page.click('.tnav button[data-sc="sc-roster"]'); await page.screenshot({ path: path.join(shots, 'dcr-hosp-on.png') }); }

  const onPages = await papers(page);
  await page.click('#btnHosp');
  t('オフの札に隠した人数が出る', (await sw(page)) === 'switch false 入院中の表示オフ（1名）', await sw(page));
  const off = await texts(page);
  for (const sc of TABS) {
    const x = off[sc];
    t('オフ ' + sc + ': 入院中の方も「入院」の字も出ず、ほかの方は残る', !x.includes(H) && !x.includes('入院') && REST.every((n) => x.includes(n)), x.slice(0, 400));
  }
  await page.click('.tnav button[data-sc="sc-today"]');
  await page.selectOption('#ddDay', DAY); await page.waitForTimeout(500);
  const plan = await page.evaluate(() => [...document.querySelectorAll('#dcrDayBox .dd-sec')].filter((q) => /この日の通所/.test(q.textContent)).map((q) => q.innerText).join('').replace(/\s+/g, ''));
  t('オフ sc-today: 入院中の方も「入院」の字も出ず、来る方は3名のまま', plan && !plan.includes(H) && !plan.includes('入院') && REST.every((n) => plan.includes(n)) && plan.includes('来る方3名') && on['sc-today'].includes('来る方3名'), plan);
  t('合計はオン・オフで同じ', sum && (await totals(page)) === sum, [sum, await totals(page)]);
  await page.click('.tnav button[data-sc="sc-med"]');
  t('オフの紙には人数だけの注記が出る', (await note(page)) === '※入院中の1名は載せていません', await note(page));
  if (shots) { await page.click('.tnav button[data-sc="sc-roster"]'); await page.screenshot({ path: path.join(shots, 'dcr-hosp-off.png') }); }
  const offPages = await papers(page);
  for (const sc of Object.keys(onPages)) t('紙 ' + sc + ': オフでもページ数は増えず、注記が出て、入院中の方は出ない', offPages[sc].n <= onPages[sc].n && offPages[sc].note && !offPages[sc].tx.includes(H) && onPages[sc].tx.includes(H) && !onPages[sc].note, [onPages[sc].n, offPages[sc].n, offPages[sc].note]);
  await E.open();
  t('読み込み直してもオフのまま', (await sw(page)) === 'switch false 入院中の表示オフ（1名）', await sw(page));
  t('端末に残すのは印だけ', (await page.evaluate(() => localStorage.getItem('dcr_hosp_off'))) === '1');
  await page.setViewportSize({ width: 390, height: 844 });
  t('スマートフォンの幅で横にはみ出さず、押す所が44px以上', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('btnHosp').getBoundingClientRect().height >= 44), await page.evaluate(() => [document.documentElement.scrollWidth, document.getElementById('btnHosp').getBoundingClientRect().height]));
  if (shots) await page.screenshot({ path: path.join(shots, 'dcr-hosp-phone.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.focus('#btnHosp'); await page.keyboard.press('Space');
  const back = await texts(page);
  t('キーボードでオンに戻すと、最初と同じ中身に戻る', JSON.stringify(back) === JSON.stringify(on), TABS.filter((s) => back[s] !== on[s]));
  t('オンに戻すと端末の印も消える', (await page.evaluate(() => localStorage.getItem('dcr_hosp_off'))) === null);
  t('スイッチは保存の口を呼ばない', E.st.writes.length === 0, E.st.writes);
  t('画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}
{
  const E = await run(4), { page } = E;
  await page.click('#btnHosp');
  const msg = await page.evaluate(() => { const b = document.getElementById('boardEmpty'); return b.classList.contains('on') ? b.innerText : ''; });
  t('全員が入院中でオフにすると、空の理由と戻し方が出る', msg.includes('4名が入院中') && msg.includes('オンにすると出ます'), msg);
  await page.click('#btnHosp');
  t('オンに戻すと出る', await page.evaluate(() => !document.getElementById('boardEmpty').classList.contains('on') && document.querySelectorAll('#roster tbody tr').length > 0));
  await E.context.close();
}
await browser.close();
srv.close && srv.close();
console.log(`\n入院中の表示の通し試験: 合格 ${pass} / 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
