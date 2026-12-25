/* check/dcr_tr_e2e.mjs — デイ利用表「送迎表」のタブの通し試験（2026-12-08 新設）
 *   node check/dcr_tr_e2e.mjs [--shots <保存先>]
 *
 * 何を守るか（本人指示 2026-12-08「迎え・送りの便ごとの送迎表を作って印刷・順は手で並べ替えて保存・住所は印刷にだけ・送迎なしの施設では出さない」）:
 *   1. 事務所のアカウントで、その日の送迎の方が迎え・送りの便に並ぶ（時刻つき）。画面の一覧（#dtrBox）に住所の文字は出ない
 *   2. 並べ替え（▼）→［この日の送迎表を保存］で、共通 DB の口（dcr_tr_plan_put）へ番号と便だけを送る（氏名・住所は送らない）
 *   3. 読み込み直しても、保存した順で並ぶ
 *   4. 印刷のボタンで住所の口（dcr_tr_addr）を読み、紙の箱（#dtrPrint）にだけ住所が入る。刷った後（afterprint）は紙の箱を空にし、住所を捨てる
 *   5. 現場の端末では送迎表のタブを出さず、送迎表の口を1つも呼ばない
 *   6. 施設情報の daycareTransport が { use: false }（送迎なし）の施設では、送迎表のタブを出さず、口を1つも呼ばない。
 *      前に送迎表のタブを開いていた端末でも利用表に戻る
 *   7. 週間計画の塊の保存（kv_put）・Google へは何も送らない・画面の例外 0
 * ★通信は全部横取りする（外へは出ない）。データは check/fixtures/flow.mjs の架空の入居者と、架空の住所だけ。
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
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 400))); }
}
async function waitFor(fn, timeout = 30000, step = 200) {   // 初めの起動は遅いことがある（15秒で一度落ちた）
  const t0 = Date.now();
  for (;;) {
    let v; try { v = await fn(); } catch (e) { v = null; }
    if (v) return v;
    if (Date.now() - t0 > timeout) return v;
    await new Promise((r) => setTimeout(r, step));
  }
}
/* 今日から8日以内の月曜（架空の方のデイの曜日・日本時間） */
function nextMonday() {
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  for (let i = 0; i < 8; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + i));
    if (d.getUTCDay() === 1) return d.toISOString().slice(0, 10);
  }
  return '';
}
const DAY = nextMonday();
const ADDR = '架空県見本市1-2-3';
const PLACE = '見本の角';
const sampleProfile = JSON.parse(fs.readFileSync(path.join(repoDir, 'facility-profile.sample.json'), 'utf8'));

const srv = await startServer(repoDir);
const browser = await chromium.launch();
const FLAGS_ON = { supabase: { ...F.FLAGS_OFF.supabase, care_schedule_v2: true, master_live: true } };
const DB0 = F.careDb();
const NAMES = DB0.residents.map((r) => r.name);
const IDS = DB0.residents.slice(0, 4).map((r) => String(r.id));   // デイ（月・木）の4名
/* 共通 DB の偽物（端末をまたいで同じ） */
const shared = {
  plans: {},   // leg → {trips, rev}
  people: { [IDS[0]]: { pick: true, drop: true, hasAddr: true, hasInfo: true, rev: 1 }, [IDS[1]]: { pick: true, drop: true, hasAddr: false, hasInfo: false, rev: 1 },
            [IDS[2]]: { pick: true, drop: false, hasAddr: true, hasInfo: true, rev: 1 } },
  addr: { [IDS[0]]: { addr: ADDR, place: PLACE }, [IDS[2]]: { addr: ADDR, place: '' } },
};

async function run({ device = 'office', role = 'office', profile = null, tab = 'sc-transport', facCache = null, profileDelay = 0 }) {
  const st = { sb: [], tr: [], gas: [], ext: [], errors: [], puts: [], planPuts: [], addrCalls: 0 };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  const s = F.storage(device);
  delete s.rmaster_cfg; delete s.su_sync_common; delete s.ws_settings;
  s.su_backend_flags = JSON.stringify(FLAGS_ON);
  s.dcr_activeTab = tab;
  if (facCache) s.su_facility_json_v1 = JSON.stringify(facCache);
  await context.addInitScript((x) => { try { if (localStorage.getItem('__seeded') === '1') return; for (const [k, v] of Object.entries(x)) localStorage.setItem(k, v); localStorage.setItem('__seeded', '1'); } catch (e) {} }, s);
  const base = F.supabase(st, role);
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  await context.route('**/*', (route) => {
    const req = route.request();
    const u = req.url();
    if (u.startsWith(srv.url + '/')) {
      const p = u.slice(srv.url.length);
      if (/^[^?]*\/su-backend\.json(\?|$)/.test(p)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FLAGS_ON) });
      if (profile && /^\/facility-profile\.json(\?|$)/.test(p)) {
        const send = () => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(profile) }).catch(() => {});
        if (profileDelay) { setTimeout(send, profileDelay); return; }
        return send();
      }
      return route.continue();
    }
    if (u.startsWith('https://script.google.com/')) { st.gas.push(u.slice(0, 80)); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false,"error":"test"}' }); }
    if (u.startsWith(F.SB + '/')) {
      const m = /\/rest\/v1\/rpc\/(kv_get|kv_put|kv_head|res_mode_get|dcr_day_req_list|dcr_tr_[a-z_]+)$/.exec(new URL(u).pathname);
      if (!m || req.method() === 'OPTIONS') return base(route);
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
      st.sb.push(m[1]);
      if (/^dcr_tr_/.test(m[1])) st.tr.push({ fn: m[1], body: b });
      let out;
      if (m[1] === 'kv_get') out = { ok: true, rev: 3, data: F.careDb(), updatedAt: '' };
      else if (m[1] === 'kv_head') out = { revs: { [b.p_keys && b.p_keys[0]]: 3 } };
      else if (m[1] === 'kv_put') { st.puts.push(1); out = { ok: false, conflict: true, rev: 3 }; }
      else if (m[1] === 'res_mode_get') out = { mode: 'live', stateRev: 1 };
      else if (m[1] === 'dcr_day_req_list') out = { ok: true, can_decide: true, rows: [] };
      else if (m[1] === 'dcr_tr_get') {
        const plans = {};
        for (const l of ['pick', 'drop']) if (shared.plans[l]) plans[l] = { trips: shared.plans[l].trips, rev: shared.plans[l].rev, who: 'test', at: '2026-12-08T01:00:00Z' };
        out = { ok: true, day: b.p_day, settings: { cars: [{ id: 'car-aaaaaa', name: '1号車' }], drivers: ['運転手A'], rev: 1 },
          people: Object.fromEntries(Object.entries(shared.people)), plans, seed: {} };
      }
      else if (m[1] === 'dcr_tr_addr') {
        st.addrCalls++;
        const rows = {}; for (const id of b.p_ids || []) if (shared.addr[id]) rows[id] = shared.addr[id];
        out = { ok: true, rows };
      }
      else if (m[1] === 'dcr_tr_plan_put') {
        st.planPuts.push(b);
        const legs = (b.p && b.p.legs) || {};
        let conflict = false;
        for (const l of Object.keys(legs)) if ((shared.plans[l] ? shared.plans[l].rev : 0) !== legs[l].rev) conflict = true;
        if (conflict) out = { ok: false, error: 'conflict' };
        else {
          const revs = {};
          for (const l of Object.keys(legs)) { const r = (shared.plans[l] ? shared.plans[l].rev : 0) + 1; shared.plans[l] = { trips: legs[l].trips, rev: r }; revs[l] = r; }
          out = { ok: true, revs, who: 'test' };
        }
      }
      else out = { ok: false, error: 'test' };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(out) });
    }
    st.ext.push(req.method() + ' ' + u.slice(0, 120));
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => st.errors.push(String(e && e.message).slice(0, 200)));
  page.on('dialog', (d) => d.accept());
  await page.goto(srv.url + '/daycare-roster.html', { waitUntil: 'load' });
  return { page, st, context };
}
const boxText = (page) => page.evaluate(() => (document.getElementById('dtrBox') || {}).innerText || '');
const boxHtml = (page) => page.evaluate(() => (document.getElementById('dtrBox') || {}).outerHTML || '');
const tabShown = (page) => page.evaluate(() => { const b = document.querySelector('.tnav button[data-sc="sc-transport"]'); return !!b && !b.hidden; });
/* 迎えの便の乗る方の名前の並び（画面） */
const pickOrder = (page) => page.evaluate(() => {
  const leg = document.querySelector('#dtrBox .dtr-leg');
  return leg ? [...leg.querySelectorAll('.dtr-trip:not(.dtr-unplaced) .dtr-row .dtr-name')].map((x) => x.firstChild ? x.firstChild.textContent : '') : [];
});

t('試験の日（今日から8日以内の月曜）を決められた', !!DAY, DAY);

/* 1〜4: 事務所のアカウント */
let savedOrder = null;
{
  const E = await run({});
  const shown = await waitFor(() => tabShown(E.page));
  t('事務所: 送迎表のタブが出る', !!shown);
  const opened = await waitFor(async () => (await E.page.evaluate(() => document.getElementById('sc-transport').classList.contains('on'))));
  t('事務所: 前に開いていた送迎表のタブへ戻る（施設情報を待ってから）', !!opened);
  await waitFor(async () => (await E.page.locator('#dtrBox select[aria-label="送迎表の日付"]:not([disabled])').count()) > 0);
  await E.page.selectOption('#dtrBox select[aria-label="送迎表の日付"]', DAY);
  const tx = await waitFor(async () => { const x = await boxText(E.page); return x.includes('迎え（3名）') && x.includes('送り（2名）') ? x : null; });
  t('事務所: その日の迎え3名・送り2名が便に並ぶ（送迎の設定の無い方・入らない方は数えない）', !!tx, await boxText(E.page));
  t('事務所: 迎えの時刻（09:30）と送りの時刻（16:00）が出る', !!tx && tx.includes('09:30') && tx.includes('16:00'));
  t('事務所: 住所の無い方に「住所なし」の印が出る', !!tx && tx.includes('住所なし'));
  const html0 = await boxHtml(E.page);
  t('事務所: 画面の一覧に住所の文字が無い', !html0.includes(ADDR) && !html0.includes(PLACE));
  t('事務所: 開いただけでは住所の口を呼ばない', E.st.addrCalls === 0, E.st.sb);
  /* 送迎の無い方も［送迎の設定］を開ける（乗る側へ戻す入口・反証レビュー 2026-12-08） */
  const nr = E.page.locator('#dtrBox details.dtr-noride');
  t('事務所: 送迎の無い方の一覧が出る（名前と［送迎の設定］だけ）', (await nr.count()) === 1 && /送迎の無い方 \d+名/.test(await nr.locator('summary').innerText()));
  if (await nr.count()) {
    await nr.locator('summary').click();
    await nr.locator('button', { hasText: '送迎の設定' }).first().click();
    const dl = await waitFor(async () => (await E.page.locator('.dtr-dlg').count()) > 0);
    t('事務所: 送迎の無い方の［送迎の設定］で窓が開く', !!dl);
    await E.page.evaluate(() => { const o = document.querySelector('.dtr-ov'); if (o) o.remove(); });
  }
  t('事務所: 送迎の無い方の一覧にも住所の文字が無い', !(await boxHtml(E.page)).includes(ADDR));
  if (shots) await E.page.screenshot({ path: path.join(shots, 'dcr-tr-office.png'), fullPage: true });

  /* 2: 並べ替えて保存 */
  const before = await pickOrder(E.page);
  t('事務所: 迎えの便に3名が並ぶ', before.length === 3, before);
  await E.page.locator('#dtrBox .dtr-leg').first().locator('.dtr-trip:not(.dtr-unplaced) button[aria-label$="1つ下へ"]').first().click();
  const after = await pickOrder(E.page);
  t('事務所: ▼で1番目と2番目が入れ替わる', after.length === 3 && after[0] === before[1] && after[1] === before[0], { before, after });
  t('事務所: 保存していない並べ替えの知らせが出る', (await boxText(E.page)).includes('保存していない並べ替えがあります'));
  await E.page.locator('#dtrBox button', { hasText: 'この日の送迎表を保存' }).click();
  const put = await waitFor(() => E.st.planPuts.length > 0);
  t('事務所: 保存は共通 DB の口（dcr_tr_plan_put）へ1回で送る', !!put && E.st.planPuts.length === 1, E.st.tr.map((x) => x.fn));
  const sent = put ? E.st.planPuts[0] : {};
  const sentTx = JSON.stringify(sent);
  t('事務所: 送るのは日付と便（車・運転手・番号）だけ（氏名・住所は送らない）',
    !!put && sent.p.d === DAY && !NAMES.some((n) => sentTx.includes(n)) && !sentTx.includes(ADDR), sent);
  const done = await waitFor(async () => !(await boxText(E.page)).includes('保存していない並べ替えがあります'));
  t('事務所: 保存の後は「保存していない」の知らせが消える', !!done, await boxText(E.page));
  savedOrder = after;

  /* 4: 印刷 */
  await E.page.click('#btnPrint');
  const got = await waitFor(() => E.st.addrCalls > 0);
  t('事務所: 印刷のボタンで住所の口（dcr_tr_addr）を読む', !!got);
  const addrBody = E.st.tr.find((x) => x.fn === 'dcr_tr_addr');
  t('事務所: 住所の口へ送るのは番号だけ（乗る方の分・60件まで）', !!addrBody && Array.isArray(addrBody.body.p_ids) && addrBody.body.p_ids.length === 3 && addrBody.body.p_ids.every((x) => IDS.includes(x)), addrBody);
  const dlg = await waitFor(async () => (await E.page.evaluate(() => !!(document.getElementById('su-print-dialog') && document.getElementById('su-print-dialog').open))));
  t('事務所: 印刷の設定の窓が開く', !!dlg);
  t('事務所: 印刷の設定の窓が開いた後も、画面の一覧に住所の文字が無い', !(await boxHtml(E.page)).includes(ADDR));
  const paper = await E.page.evaluate(() => { window.DcrTr.printBefore(); return document.getElementById('dtrPrint').innerText; });
  t('事務所: 紙の箱（#dtrPrint）には住所と乗る場所が入る', paper.includes(ADDR) && paper.includes(PLACE), paper.slice(0, 300));
  t('事務所: 紙に「1便」「車：1号車」ではなく保存した便が並ぶ（迎え・送り）', paper.includes('迎え 1便') && paper.includes('送り 1便'), paper.slice(0, 300));
  const heads = await E.page.evaluate(() => [...document.querySelectorAll('#dtrPrint h2')].map((h) => h.textContent));
  t('事務所: 迎え・送りの紙それぞれの見出しに日付が入る（送りの紙だけでも日が分かる）', heads.length === 2 && heads[0].startsWith('迎え　') && heads[1].startsWith('送り　') && heads[0].slice(3) === heads[1].slice(3) && heads[1].length > 4, heads);
  t('事務所: 紙に週間計画を読んだ時刻が出る', /週間計画（承認した当日の変更を含む）は \d\d:\d\d に読んだ内容です/.test(paper), paper.slice(0, 300));
  await E.page.emulateMedia({ media: 'print' });
  const vis = await E.page.evaluate(() => ({ box: getComputedStyle(document.getElementById('dtrBox')).display, paper: getComputedStyle(document.getElementById('dtrPrint')).display }));
  t('事務所: 印刷では画面の一覧を隠し、紙の箱だけを出す', vis.box === 'none' && vis.paper !== 'none', vis);
  await E.page.emulateMedia({ media: 'screen' });
  t('事務所: 画面の表示では紙の箱を出さない', (await E.page.evaluate(() => getComputedStyle(document.getElementById('dtrPrint')).display)) === 'none');
  await E.page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await E.page.waitForTimeout(200);
  const after2 = await E.page.evaluate(() => { const a = document.getElementById('dtrPrint').innerText; window.DcrTr.printBefore(); const b = document.getElementById('dtrPrint').innerText; window.DcrTr.printAfter(); return { a, b }; });
  t('事務所: 刷った後（afterprint）は紙の箱が空になる', after2.a.trim() === '', after2.a.slice(0, 200));
  t('事務所: 刷った後は住所を捨てている（もう一度紙を作っても住所が入らない）', !after2.b.includes(ADDR), after2.b.slice(0, 200));
  t('事務所: 週間計画の塊を書かない（kv_put を送らない）', E.st.puts.length === 0, E.st.sb);
  t('事務所: Google へは何も送らない', E.st.gas.length === 0, E.st.gas);
  t('事務所: 外へは出ない', E.st.ext.length === 0, E.st.ext);
  t('事務所: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}

/* 3: 読み込み直しても保存した順 */
{
  const E = await run({});
  await waitFor(async () => (await E.page.locator('#dtrBox select[aria-label="送迎表の日付"]:not([disabled])').count()) > 0);
  await E.page.selectOption('#dtrBox select[aria-label="送迎表の日付"]', DAY);
  await waitFor(async () => (await pickOrder(E.page)).length === 3);
  const o = await pickOrder(E.page);
  t('読み込み直し: 保存した順で並ぶ', JSON.stringify(o) === JSON.stringify(savedOrder), { o, savedOrder });
  t('読み込み直し: 「まだ保存していません」「保存していない並べ替え」を出さない', !/まだ保存していません|保存していない並べ替え/.test(await boxText(E.page)), await boxText(E.page));
  t('読み込み直し: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}

/* 5・6: 現場の端末・送迎なしの施設 */
for (const c of [
  { label: '現場の端末', device: 'field', role: 'field', profile: null },
  { label: '現場の端末＋事務所のアカウント', device: 'field', role: 'office', profile: null },
  { label: '送迎なしの施設', device: 'office', role: 'office', profile: { ...sampleProfile, daycareTransport: { use: false } } },
]) {
  const E = await run({ device: c.device, role: c.role, profile: c.profile });
  await waitFor(async () => (await E.page.evaluate(() => document.body.innerText)).includes(NAMES[0]));
  await E.page.waitForTimeout(1500);
  t(c.label + ': 送迎表のタブを出さない', !(await tabShown(E.page)));
  t(c.label + ': 前に送迎表を開いていても、利用表を開く', await E.page.evaluate(() => document.getElementById('sc-roster').classList.contains('on')));
  t(c.label + ': 送迎表の口を1つも呼ばない', E.st.tr.length === 0, E.st.tr.map((x) => x.fn));
  t(c.label + ': 保存していたタブ（送迎表）を書き換えない', (await E.page.evaluate(() => localStorage.getItem('dcr_activeTab'))) === 'sc-transport');
  t(c.label + ': 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}

/* 5b: 事務所の端末＋現場のアカウント（画面の止めで役割も確かめ、口を呼ばない） */
{
  const E = await run({ device: 'office', role: 'field' });
  const txt = await waitFor(async () => { const x = await E.page.evaluate(() => (document.getElementById('dtrBox') || {}).innerText || ''); return x.includes('このアカウントでは送迎表を使えません') ? x : null; });
  t('事務所の端末＋現場のアカウント: 理由の文だけを出す', !!txt);
  await E.page.waitForTimeout(1000);
  t('事務所の端末＋現場のアカウント: 送迎表の口を1つも呼ばない', E.st.tr.length === 0, E.st.tr.map((x) => x.fn));
  t('送迎表の時は凡例の箱を隠す（紙の頭に空の罫線を出さない）', await E.page.evaluate(() => { const b = document.getElementById('legend'); return !!b && b.hidden && getComputedStyle(b).display === 'none'; }));
  t('事務所の端末＋現場のアカウント: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}

/* 6a: 前の版の施設情報の控えだけがある間は、送迎なしの施設でもタブを出さない（反証レビュー 2026-12-08） */
{
  const oldCache = { version: 1, corpName: '', facilityName: '', municipality: '', offices: sampleProfile.offices, floors: [], sections: {} };
  const E = await run({ profile: { ...sampleProfile, daycareTransport: { use: false } }, facCache: oldCache, profileDelay: 6000 });
  await E.page.waitForTimeout(2500);
  t('前の版の控えだけの間: 送迎表のタブを出さない', !(await tabShown(E.page)));
  t('前の版の控えだけの間: 送迎表の口を呼ばない', E.st.tr.length === 0, E.st.tr.map((x) => x.fn));
  await E.page.waitForTimeout(6000);
  t('設定（送迎なし）が届いた後も: 送迎表のタブを出さない', !(await tabShown(E.page)));
  t('設定（送迎なし）が届いた後も: 送迎表の口を呼ばない', E.st.tr.length === 0, E.st.tr.map((x) => x.fn));
  t('前の版の控え: 画面の例外 0', E.st.errors.length === 0, E.st.errors);
  await E.context.close();
}

/* 6b: 送迎「あり」を明示した施設はタブを出す（形の確かめ） */
{
  const E = await run({ profile: { ...sampleProfile, daycareTransport: { use: true } }, tab: 'sc-roster' });
  t('送迎ありを明示した施設: 送迎表のタブが出る', !!(await waitFor(() => tabShown(E.page))));
  t('送迎ありを明示した施設: タブを開くまでは送迎表の口を呼ばない', E.st.tr.length === 0, E.st.tr.map((x) => x.fn));
  await E.context.close();
}

await browser.close();
srv.close && srv.close();
console.log(`\n送迎表の通し試験: 合格 ${pass} / 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
