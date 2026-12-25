/* check/meeting_plan_e2e.mjs — 担当者会議 → 週間計画「次の計画の候補」を本物の Chromium で通す試験（2026-12-08 本人指示）
 *
 *   node check/meeting_plan_e2e.mjs [--shots <保存先>] [--only 1,3]
 *
 * 担当者会議のページの代わりに「開いた元の偽物」（同じサイトの __opener.html）が、週間計画を新しいタブで開いて候補を postMessage で答える。
 * 通信は全部横取りして偽物が答える（check/care_plan_e2e.mjs と同じ作り）。データはすべて架空（check/fixtures/flow.mjs の careDb）。
 *   (1) 窓に候補が出る・✔︎は初め外れている・外す予定が出る・外す予定の無い中止は選べない・選んだ分だけ予約の編集の砂場に入る・
 *       本物のキーは保存まで変わらず送らない・候補を端末に置かない・「予約を保存」で nextPlans に入り今ある保存の道で送られる
 *   (2) 同じ開始日の予約がある時はその予約の予定に当て、その予約の編集に入る・入れた変更は保存していない変更として数える
 *   (3) 開いた元が無い・崩れた本文（危ない文字の区分）・使い始めのスイッチが切の時は何も入れずに断る
 * どの流れも、画面のエラー（pageerror）と横取りしていない外への通信が無いことを確かめる。成功で exit 0、1つでも落ちたら exit 1。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import * as F from './fixtures/flow.mjs';
import * as GATE from './fixtures/care-plan-gate.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const C = require(path.join(repoDir, 'care-plan-calc.js'));
const args = parseArgs(process.argv.slice(2));
const shots = args.shots ? path.resolve(args.shots) : '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const ONLY = args.only ? String(args.only).split(',').map((x) => x.trim()).filter(Boolean) : null;
const { chromium } = loadPlaywright();

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 500))); }
}
async function shot(page, name) {
  if (!shots) return;
  try { await page.screenshot({ path: path.join(shots, name + '.png') }); } catch (e) { /* 撮れなくても試験は続ける */ }
}
const J = (x) => JSON.stringify(x);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 15000, step = 200) {
  const t0 = Date.now();
  for (;;) {
    let v; try { v = await fn(); } catch (e) { v = null; }
    if (v) return v;
    if (Date.now() - t0 > timeout) return v;
    await new Promise((r) => setTimeout(r, step));
  }
}
const today = C.todayJst(Date.now());
function addDays(ymd, n) {
  const d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) + n * 86400000);
  return d.toISOString().slice(0, 10);
}
const YESTERDAY = addDays(today, -1);
const LATER = addDays(today, 40);
const XSS = '<img src=x onerror="window.__xss=1">';

/* 架空の名簿（flow.mjs の careDb）。1人目（fl01・masterId 1001・要介護1）を使う */
function baseDb(mut) {
  const db = F.careDb();
  db.currentResidentId = 'fl01';
  const me = db.residents[0];
  me.planFrom = '2026-04-01'; me.planGen = 1; me.planLevel = ''; me.planNote = '';
  if (mut) mut(me, db);
  return db;
}
const ROUTED = { supabase: Object.assign({}, F.FLAGS_OFF.supabase, { care_schedule_v2: true }) };

const srv = await startServer(repoDir);
const browser = await chromium.launch();

/* 1つの流れ＝1つのブラウザの文脈（端末1台） */
/* 共通 DB の版の印の門の偽物（2026-11-27）: 保存済みか送ってきた data に予約（nextPlans が空でない）か世代1以上の利用者がいる時、
   最上位の csAppVer（2026112701 以上）が無い保存を oldapp で断る。保存の前に csAppVer を取り除く */
const hasPlans = (d) => !!(d && Array.isArray(d.residents) && d.residents.some((r) => r && ((typeof r.planGen === 'number' && r.planGen >= 1) || (Array.isArray(r.nextPlans) && r.nextPlans.length))));
async function makeEnv({ db, flags = F.FLAGS_OFF, rpc = {}, sbDb = null, localDb = null, noCalc = false, forceOld = false, planOn = true }) {
  const st = { kv: F.createKv({ care_schedule_v2: db }), master: F.createMaster(), req: [], rpc: [], ext: [], errors: [], sbKv: { data: JSON.parse(JSON.stringify(sbDb || db)), rev: 5 } };
  /* --width 390 --height 844 で iPhone の幅でも通せる（絵の確かめ用。既定は事務所PCの幅） */
  const context = await browser.newContext({ viewport: { width: Number(args.width) || 1280, height: Number(args.height) || 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP',
    ...(Number(args.width) && Number(args.width) < 700 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  await context.addInitScript(({ s }) => {
    try {
      if (localStorage.getItem('__cp_seeded') === '1') return;
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
      localStorage.setItem('__cp_seeded', '1');
    } catch (e) { /* 何もしない */ }
  }, { s: { ...F.storage('office'), su_backend_flags: JSON.stringify(flags), cs_current_resident_v1: 'fl01', ...(localDb ? { care_schedule_v2: JSON.stringify(localDb) } : {}) } });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  const sbBase = F.supabase({ sb: [] }, 'office');
  /* 共通のデータベースの偽物: kv_get・kv_head・kv_put（新しい保存先に切り替えた時）と、計画の版の2つの口 */
  const kvRpc = {
    kv_get: () => ({ rev: st.sbKv.rev, data: st.sbKv.data, mode: 'live', updatedAt: '' }),
    kv_head: (b) => { const revs = {}; (b.p_keys || []).forEach((k) => { revs[k] = k === 'care_schedule_v2' ? st.sbKv.rev : 0; }); return { revs }; },
    /* 門の偽物（版の印・中身の確かめ planstale・競合・印を外して保存）は check/fixtures/care-plan-gate.mjs */
    kv_put: (b) => {
      const r = GATE.kvPut(st.sbKv, b, { forceOld });
      if (r.error === 'oldapp') st.oldapp = (st.oldapp || 0) + 1;
      if (r.error === 'planstale') st.planstale = (st.planstale || 0) + 1;
      return r;
    },
    cs_plan_status: () => ({ ok: true, enabled: planOn, minAppVer: 2026112701, lastUnstampedAt: null, lastStampedAt: null }),
    /* 移行 0136 の有る無しを知る口（画面はこれが答えた時だけ版の印を付ける・反証 F1） */
    cs_plan_gate: () => GATE.csPlanGate(),
  };
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = req.url();
    if (u.startsWith(srv.url + '/')) {
      if (/^\/__opener\.html(\?|$)/.test(u.slice(srv.url.length))) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: OPENER_HTML });
      if (/^[^?]*\/su-backend\.json(\?|$)/.test(u.slice(srv.url.length))) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(flags) });
      if (noCalc && /\/care-plan-calc\.js(\?|$)/.test(u)) return route.fulfill({ status: 404, body: 'not found' });   /* 部品を読ませない端末 */
      return route.continue();
    }
    const gas = (respond, to) => {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
      st.req.push({ to, action: b.action, key: b.key, body: b });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(b)) });
    };
    if (u.startsWith(F.MASTER_URL)) return gas(st.master.respond, 'master');
    if (u.startsWith(F.SYNC_URL)) return gas(st.kv.respond, 'sync');
    if (u.startsWith(F.SB + '/')) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const m = /\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(new URL(u).pathname);
      const fn = m && (rpc[m[1]] || kvRpc[m[1]]);
      if (!fn) return sbBase(route);
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
      st.rpc.push({ fn: m[1], body: b });
      const out = await fn(b, st);
      if (out && out.__status) return route.fulfill({ status: out.__status, contentType: 'application/json', headers: cors, body: JSON.stringify(out.body) });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(out) });
    }
    st.ext.push(req.method() + ' ' + u.slice(0, 160));
    return route.abort();
  });
  context.on('page', (page) => {
    page.on('pageerror', (e) => st.errors.push(String(e && e.message).slice(0, 200)));
    page.on('dialog', (d) => { d.dismiss().catch(() => {}); });
  });
  return { context, st };
}
async function openCs(env) {
  const page = await env.context.newPage();
  await page.goto(srv.url + '/care-schedule.html', { waitUntil: 'load' });
  await page.waitForFunction(() => typeof DB !== 'undefined' && Array.isArray(DB.residents) && DB.residents.length > 0 && DB.currentResidentId === 'fl01', null, { timeout: 15000 });
  /* 起動の時の取得（kv_get）が返って、取り込みと後の処理まで終わるのを待ってから操作する。取得の最中に試験が送ると画面は送信を断り
     （SYNC._busy）、後から届いた取得は試験の書き換えを置き換える。待ち切れなくても先へ進み、その流れの確かめが落ちる */
  const idle = await waitFor(() => env.st.rpc.some((r) => r.fn === 'kv_get') && page.evaluate(() => !SYNC._busy), 15000);
  if (!idle) console.log('    （起動の時の取得が終わるのを待ち切れませんでした。通信: ' + env.st.rpc.map((r) => r.fn).join(', ') + '）');
  return page;
}
const lsRaw = (page) => page.evaluate(() => localStorage.getItem('care_schedule_v2'));
const puts = (env) => env.st.req.filter((r) => r.to === 'sync' && r.action === 'put').length + env.st.rpc.filter((r) => r.fn === 'kv_put').length;
async function sudOk(page) {
  await page.waitForSelector('dialog.sud-dlg[open] .sud-btn.pri', { timeout: 8000 });
  await page.waitForTimeout(700);   /* 窓が開いた直後の押下は守りの時間で受け付けない（su-dialog.js）＝人と同じく少し待って押す */
  await page.click('dialog.sud-dlg[open] .sud-btn.pri');
}
async function clickText(page, scope, text) {
  const loc = page.locator(scope + ' button', { hasText: text }).first();
  await loc.waitFor({ state: 'visible', timeout: 8000 });
  await loc.click();
}
function endChecks(env, label) {
  t(label + ': 画面のエラー（pageerror）なし', env.st.errors.length === 0, env.st.errors);
  t(label + ': 横取りしていない外への通信なし', env.st.ext.length === 0, env.st.ext);
}

const run = (n) => !ONLY || ONLY.includes(String(n));
/* 開いた元の偽物（担当者会議のページの代わり）: 週間計画の「受け取れます」に1回だけ候補を答える */
const OPENER_HTML = '<!doctype html><meta charset="utf-8"><title>偽の担当者会議</title><script>window.__answered=0;window.__body=null;' +
  'window.addEventListener("message",function(e){if(e.origin!==location.origin||!e.data||e.data.type!=="su-cm-plan-ready")return;' +
  'window.__answered++;e.source.postMessage({type:"su-cm-plan",body:window.__body},location.origin);});</script><p>架空</p>';
function nextMonth1() { const y = +today.slice(0, 4), m = +today.slice(5, 7); return m === 12 ? (y + 1) + '-01-01' : y + '-' + String(m + 1).padStart(2, '0') + '-01'; }
const FROM = nextMonth1();
const MP = require(path.join(repoDir, 'meeting-plan-calc.js'));
function bodyOf(text) { const ex = MP.extract(text, today); return MP.payload('1001', today, ex.cands); }
const FMD = (+FROM.slice(5, 7)) + '月' + (+FROM.slice(8, 10)) + '日から';
const TEXT = [
  '・訪問介護（身体１）を 火・木 10:00〜10:30 に変更 ' + FMD,
  '・通所介護（入浴あり）を 金 9:30〜16:00 で追加 ' + FMD,
  '・訪問介護（生活２）の 土 14:00〜14:45 を中止 ' + FMD].join('\n');

async function openFromMeeting(env, body) {
  const op = await env.context.newPage();
  await op.goto(srv.url + '/__opener.html', { waitUntil: 'load' });
  await op.evaluate((b) => { window.__body = b; }, body);
  const [cs] = await Promise.all([
    env.context.waitForEvent('page', { timeout: 10000 }),
    op.evaluate(() => { window.__w = window.open('care-schedule.html?masterId=1001&from=meeting', '_blank'); }),
  ]);
  await cs.waitForLoadState('load');
  return { op, cs };
}

/* ═════ (1) 渡された候補を確かめて、選んだ分だけ予約の編集へ入れる→保存で nextPlans に入る ═════ */
if (run(1)) {
  console.log('\n— (1) 担当者会議から渡された候補: 窓に出る→✔︎は初め外れている→選んだ分だけ予約の編集へ→本物は保存まで変わらない→保存で予約に入る —');
  const env = await makeEnv({ db: baseDb(), flags: ROUTED });
  try {
    const { op, cs } = await openFromMeeting(env, bodyOf(TEXT));
    await cs.waitForSelector('#mk-meet-cand.open', { timeout: 20000 });
    await shot(cs, 'mp1-window');
    t('(1) 開いた元へ1回だけ「受け取れます」を送り、候補を受け取った', (await op.evaluate(() => window.__answered)) === 1);
    t('(1) URL から印が消えている（端末にも残さない）', await cs.evaluate(() => location.search === ''));
    const w = await cs.evaluate(() => {
      const items = [...document.querySelectorAll('#mk-meet-cand .cs-meet-item')];
      return { n: items.length, text: items.map((x) => x.innerText), checked: items.map((x) => x.querySelector('input').checked), disabled: items.map((x) => x.querySelector('input').disabled),
        from: document.getElementById('cs-meet-from').value, base: document.querySelector('#mk-meet-cand .cs-pl-meta:nth-of-type(2)') ? '' : '' };
    });
    t('(1) 候補3件が出て、✔︎は初めどれも外れている', w.n === 3 && w.checked.every((x) => !x), w);
    t('(1) 適用開始日の既定は会議で書いた開始日', w.from === FROM, w.from);
    t('(1) 変更の候補に外す今の予定（火 08:00〜08:30）が出る', /外す予定：火 08:00〜08:30/.test(w.text[0]), w.text[0]);
    t('(1) 外す予定の無い中止は選べない', w.disabled[2] === true && /外す予定が今の計画にありません/.test(w.text[2]), w.text[2]);
    const raw0 = await lsRaw(cs), put0 = puts(env);
    /* 何も選ばずに押すと止まる */
    await clickText(cs, '#mk-meet-cand', '選んだ変更を次の計画の編集に入れる');
    t('(1) 何も選ばずに押すと「✔︎を付けてください」で止まる', await cs.evaluate(() => /✔︎を付けてください/.test(document.querySelector('#mk-meet-cand .cs-pl-errs').textContent) && !SIM_ON));
    await cs.click('#mk-meet-cand .cs-meet-item:nth-child(1) input');
    await cs.click('#mk-meet-cand .cs-meet-item:nth-child(2) input');
    await clickText(cs, '#mk-meet-cand', '選んだ変更を次の計画の編集に入れる');
    await cs.waitForFunction(() => document.body.classList.contains('plan-mode'), null, { timeout: 8000 });
    await shot(cs, 'mp1-plan-mode');
    /* 足した予定の時間の知らせ（2時間ルールなど）が出たら読んで閉じる */
    const warn = await waitFor(() => cs.evaluate(() => { const d = document.querySelector('dialog.sud-dlg[open]'); return d ? d.innerText : ''; }), 2500);
    if (warn) { console.log('    （入れた後の知らせ: ' + warn.replace(/\s+/g, ' ').slice(0, 200) + '）'); await sudOk(cs); }
    const sb = await cs.evaluate(() => { const r = DB.residents.find((x) => x.id === 'fl01'); return { ev: r.events.map((e) => [e.dayOfWeek, e.serviceType, e.category, e.startTime, e.endTime, e.bathing]), from: SIM.plan.from, isNew: SIM.plan.isNew, note: SIM.plan.note }; });
    t('(1) 予約の編集の砂場: 火の身体１が外れ、火・木の 10:00〜10:30 と金の通所（入浴）が入る', J(sb.ev.slice().sort()) === J([
      [0, 'daycare', '', '09:30', '16:00', true], [3, 'daycare', '', '09:30', '16:00', true], [1, 'visit', '身体１', '10:00', '10:30', false], [3, 'visit', '身体１', '10:00', '10:30', false], [4, 'daycare', '', '09:30', '16:00', true]].sort()) ||
      J(sb.ev.map((e) => e.slice(0, 5)).sort()) === J([[0, 'daycare', '', '09:30', '16:00'], [3, 'daycare', '', '09:30', '16:00'], [1, 'visit', '身体１', '10:00', '10:30'], [3, 'visit', '身体１', '10:00', '10:30'], [4, 'daycare', '', '09:30', '16:00']].sort()), sb.ev);
    t('(1) 新しい次の計画（開始日は選んだ日・メモに氏名なし）', sb.from === FROM && sb.isNew === true && /^担当者会議（\d+月\d+日）の決定から$/.test(sb.note), sb);
    t('(1) 入れた後も本物のキー care_schedule_v2 は変わらず、保存（put）も飛ばない', (await lsRaw(cs)) === raw0 && puts(env) === put0);
    const st0 = await cs.evaluate(() => { const o = []; for (let i = 0; i < localStorage.length; i++) o.push(localStorage.key(i) + '=' + localStorage.getItem(localStorage.key(i))); for (let i = 0; i < sessionStorage.length; i++) o.push(sessionStorage.key(i) + '=' + sessionStorage.getItem(sessionStorage.key(i))); return o.join('\n'); });
    t('(1) 候補（受け渡しの本文・会議の開催日）は端末に置いていない', !/su-cm-plan|"cands"/.test(st0));
    /* 保存 */
    const rpcMark = env.st.rpc.length;
    await cs.click('#cs-plan-btn');
    await cs.waitForSelector('#mk-plan.open');
    await clickText(cs, '#mk-plan', '💾 予約を保存');
    await waitFor(() => cs.evaluate(() => { const r = DB.residents.find((x) => x.id === 'fl01'); return !!(r && Array.isArray(r.nextPlans) && r.nextPlans.length); }), 8000);
    const after = await cs.evaluate(() => { const r = DB.residents.find((x) => x.id === 'fl01'); return { events: r.events.length, next: r.nextPlans }; });
    t('(1) 「予約を保存」で nextPlans に1件（開始日・予定5件）入り、今の予定は3件のまま', after.next && after.next.length === 1 && after.next[0].from === FROM && after.next[0].events.length === 5 && after.events === 3, after);
    const sent = await waitFor(() => env.st.rpc.slice(rpcMark).find((r) => r.fn === 'kv_put'), 8000);
    t('(1) 保存は今ある保存の道（kv_put）で送られる', !!sent);
    await cs.close(); await op.close();
  } finally { endChecks(env, '(1)'); await env.context.close(); }
}

/* ═════ (2) 同じ開始日の予約があればその予約の編集へ入れる ═════ */
if (run(2)) {
  console.log('\n— (2) 同じ開始日の予約がある時は、その予約の予定に当てて、その予約の編集へ入れる —');
  const db = baseDb((me) => {
    me.nextPlans = [{ id: 'pl_x1', from: FROM, careLevel: '要介護2', note: '架空の予約', updatedAt: '2026-11-01T00:00:00.000Z',
      events: [{ id: 'px1', dayOfWeek: 2, serviceType: 'visit', category: '身体１', startTime: '08:00', endTime: '08:30', detail: '', notes: '', bathing: false }] }];
  });
  const env = await makeEnv({ db, flags: ROUTED });
  try {
    const { op, cs } = await openFromMeeting(env, bodyOf(TEXT));
    await cs.waitForSelector('#mk-meet-cand.open', { timeout: 20000 });
    const txt = await cs.evaluate(() => document.querySelector('#mk-meet-cand .md').innerText);
    t('(2) 「〜からの予約があります。その予約の編集に入れます」が出て、外す予定は予約の物（水 08:00）', /からの予約があります/.test(txt) && /外す予定：水 08:00〜08:30/.test(txt), txt.slice(0, 400));
    await cs.click('#mk-meet-cand .cs-meet-item:nth-child(1) input');
    await clickText(cs, '#mk-meet-cand', '選んだ変更を次の計画の編集に入れる');
    await cs.waitForFunction(() => document.body.classList.contains('plan-mode'), null, { timeout: 8000 });
    const sb = await cs.evaluate(() => ({ id: SIM.plan.planId, isNew: SIM.plan.isNew, lv: SIM.plan.careLevel, note: SIM.plan.note, ev: DB.residents.find((x) => x.id === 'fl01').events.map((e) => [e.dayOfWeek, e.startTime]) }));
    t('(2) 予約 pl_x1 の編集（介護度・メモは予約のまま）・予定は水が外れ火・木が入る', sb.id === 'pl_x1' && sb.isNew === false && sb.lv === '要介護2' && sb.note === '架空の予約' && J(sb.ev.sort()) === J([[1, '10:00'], [3, '10:00']]), sb);
    /* 閉じる時は、入れた変更を保存していない変更として確かめる */
    const sig = await cs.evaluate(() => SIM.planSig_() !== SIM.startSig);
    t('(2) 入れた変更は「保存していない変更」として数える（閉じる時に確かめる）', sig === true);
    await cs.close(); await op.close();
  } finally { endChecks(env, '(2)'); await env.context.close(); }
}

/* ═════ (3) 受け取れない場面 ═════ */
if (run(3)) {
  console.log('\n— (3) 開いた元が無い・崩れた本文・予約の機能が切の時は、何も入れずに断る —');
  const env = await makeEnv({ db: baseDb(), flags: ROUTED });
  try {
    const page = await env.context.newPage();
    await page.goto(srv.url + '/care-schedule.html?masterId=1001&from=meeting', { waitUntil: 'load' });
    const toast = await waitFor(() => page.evaluate(() => { const t0 = document.getElementById('toast'); return t0 && /担当者会議の候補を受け取れませんでした/.test(t0.textContent) ? t0.textContent : ''; }), 8000);
    t('(3) 開いた元が無い時は「受け取れませんでした」と出し、窓を出さない', !!toast && !(await page.isVisible('#mk-meet-cand')), toast);
    await page.close();
    const bad = { v: 1, mid: '1001', held: today, cands: [{ op: 'add', serviceType: 'visit', category: '<img src=x onerror="window.__xss=1">', days: [1], start: '10:00', end: '10:30' }] };
    const { op, cs } = await openFromMeeting(env, bad);
    const t2 = await waitFor(() => cs.evaluate(() => { const t0 = document.getElementById('toast'); return t0 && /形が読めませんでした/.test(t0.textContent) ? t0.textContent : ''; }), 8000);
    t('(3) 区分が選択肢に無い（危ない文字）本文は捨てて断る', !!t2 && !(await cs.isVisible('#mk-meet-cand')) && !(await cs.evaluate(() => window.__xss)), t2);
    await cs.close(); await op.close();
  } finally { endChecks(env, '(3)'); await env.context.close(); }
  const env2 = await makeEnv({ db: baseDb(), flags: ROUTED, planOn: false });
  try {
    const { op, cs } = await openFromMeeting(env2, bodyOf(TEXT));
    await cs.waitForSelector('dialog.sud-dlg[open]', { timeout: 20000 });
    const msg = await cs.evaluate(() => document.querySelector('dialog.sud-dlg[open]').innerText);
    t('(3) 使い始めのスイッチが切の時は断りの文だけ（何も書き換えていない）', /まだ使い始めていません/.test(msg) && /何も書き換えていません/.test(msg) && !(await cs.isVisible('#mk-meet-cand')), msg);
    await cs.close(); await op.close();
  } finally { endChecks(env2, '(3)切'); await env2.context.close(); }
}

console.log('\n' + (fail ? '✗ ' : '✓ ') + pass + ' 件合格・' + fail + ' 件不合格');
await browser.close();
await srv.close();
process.exit(fail ? 1 : 0);
