/* check/staff_actual_e2e.mjs — 職員マスタの「勤怠の実績」（2026-12-08 本人指示）を、本物の Chromium で通す
 *
 *   node check/staff_actual_e2e.mjs [--shots <保存先>]
 *
 * 材料は check/fixtures/staff-master.mjs（架空の職員3名・Google の受け口と共通 DB は横取り）。
 * 共通 DB の kintai_actuals_get（統合 0182）の答えだけを場面ごとに差し替える。外へは通信しない。
 * 確かめること:
 *   1. 締めた月が無い時: 詳細に「実績なし（勤怠の締めた月がありません）」・一覧に印なし
 *   2. 実績がある時: 差が幅（10ポイント）を超える方だけ一覧の氏名の横に印・詳細に実績の比率と常勤換算と差
 *   3. 開いただけでは比率の欄も保存も変わらない。「実績の比率を入れる」を押した時だけ欄に入り、保存は送られない
 *   4. 勤怠と結んでいない方は「実績なし」・読めないアカウントは「確かめられません」
 *   5. 紙（印刷）には出ない
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import * as fx from './fixtures/staff-master.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const shots = args.shots ? path.resolve(args.shots) : '';
if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = loadPlaywright();

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + String(JSON.stringify(info)).slice(0, 400)); }
}

const STAFF = JSON.parse(JSON.stringify(fx.STAFF));
/* 甲: 施設80・通所20（実績 63・37 → 17ポイントの差＝印）／乙: 施設60・通所40（差3＝印なし）／丙: 勤怠と結んでいない */
STAFF[0].siteVisit = false; STAFF[0].siteRatiosJson = { facility: 80, day: 20 }; STAFF[0].workStyle = 'full_con';
STAFF[1].siteVisit = false; STAFF[1].siteRatiosJson = { facility: 60, day: 40 }; STAFF[1].workStyle = 'part_con';
const MONTHS = [{ ym: '2098-03', from: '2098-02-16', to: '2098-03-15' }];
const ROWS = [
  { ym: '2098-03', master_id: 'S0001', office: 'facility', workMin: 9600, paidMin: 0, byOffice: { facility: 6000, day: 3600 }, imported: false },
  { ym: '2098-03', master_id: 'S0002', office: 'facility', workMin: 4800, paidMin: 0, byOffice: { facility: 3000, day: 1800 }, imported: false },
];

const saves = [];
function respond(body) {
  const a = (body && body.action) || 'ping';
  if (a === 'list') return { ok: true, ver: 1, rows: JSON.parse(JSON.stringify(STAFF)) };
  if (a === 'bulkSave') { saves.push(body); return { ok: true, ver: 1, results: [] }; }
  return fx.respond(body);
}
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };

const srv = await startServer(repoDir);
const browser = await chromium.launch();
async function openPage(actual) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { body = {}; }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(respond(body)) });
  });
  for (const rt of fx.routes) await context.route(rt.match, rt.handle);
  const calls = [];
  await context.route('**/rest/v1/rpc/kintai_actuals_get', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    calls.push(route.request().postData() || '');
    if (actual.status) return route.fulfill({ status: actual.status, contentType: 'application/json', headers: cors, body: JSON.stringify(actual.body) });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(actual.body) });
  });
  await context.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, fx.storage);
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
  await page.goto(srv.url + '/staff-master.html');
  await page.waitForFunction(() => typeof ST === 'object' && ST && ST.loaded && typeof ACT === 'object' && (ACT.st === 'ok' || ACT.st === 'err'), null, { timeout: 20000 });
  return { context, page, errs, calls };
}
async function detailText(page, id) {
  await page.evaluate((x) => openDetail(x), id);
  return page.evaluate(() => ({ hidden: $('actBox').hidden, line: $('actLine').textContent, sub: $('actSub').textContent,
    gap: $('actBox').classList.contains('gap'), btn: !$('actFill').hidden, f: $('f_ratio_facility').value, d: $('f_ratio_day').value }));
}
function listMarks(page) {
  return page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#listBody tr'), (tr) => tr.getAttribute('data-id') + ':' + (tr.querySelector('.act-gap') ? 'mark' : '-')).sort().join(','));
}

try {
  console.log('1. 締めた月が無い');
  {
    const { context, page, errs, calls } = await openPage({ body: { ok: true, months: [], rows: [] } });
    t('1a 読むのは1回・3か月分を頼む', calls.length === 1 && JSON.parse(calls[0]).p_n === 3, calls);
    t('1b 一覧に印なし', (await listMarks(page)) === 'S0001:-,S0002:-,S0003:-', await listMarks(page));
    const d = await detailText(page, 'S0001');
    t('1c 詳細に「実績なし（勤怠の締めた月がありません）」', !d.hidden && d.line === '勤怠の実績：実績なし（勤怠の締めた月がありません）' && !d.btn, d);
    t('1d 画面の例外なし', errs.length === 0, errs);
    await context.close();
  }

  console.log('2. 実績がある');
  {
    const { context, page, errs } = await openPage({ body: { ok: true, months: MONTHS, rows: ROWS } });
    t('2a 差が幅を超える甲だけ一覧に印', (await listMarks(page)) === 'S0001:mark,S0002:-,S0003:-', await listMarks(page));
    const d = await detailText(page, 'S0001');
    t('2b 詳細に実績の比率・常勤換算・差', d.line.indexOf('2098年3月分（締めた月）') >= 0 && d.line.indexOf('施設 63%・通所 37%') >= 0
      && d.line.indexOf('常勤換算 施設 0.6・通所 0.3（計 1.0）') >= 0 && d.gap && d.sub.indexOf('最大 17ポイント違います') >= 0, d);
    t('2c 開いただけでは比率の欄は手で入れた値のまま・未保存にならない', d.f === '80' && d.d === '20'
      && (await page.evaluate(() => !detailDirty())), d);
    if (shots) await (await page.$('#siteBox')).screenshot({ path: path.join(shots, 'actual-gap.png') });
    t('2d 「実績の比率を入れる」が出る', d.btn, d);
    await page.click('#actFill');
    const after = await page.evaluate(() => ({ f: $('f_ratio_facility').value, d: $('f_ratio_day').value, gap: $('actBox').classList.contains('gap') }));
    t('2e 押した時だけ欄に実績の値が入り、差の印が消える・未保存として「保存」が押せる', after.f === '63' && after.d === '37' && !after.gap && (await page.evaluate(() => detailDirty() && !$('dtSave').disabled)), after);
    await page.waitForTimeout(400);
    t('2f 押しただけでは保存は送られない', saves.length === 0, saves.length);
    if (shots) await (await page.$('#siteBox')).screenshot({ path: path.join(shots, 'actual-filled.png') });
    const d2 = await detailText(page, 'S0002');
    t('2g 差が幅に収まる乙は印なし（比べた結果を出す）', !d2.gap && d2.line.indexOf('施設 63%・通所 37%') >= 0 && d2.sub.indexOf('ポイント違います') < 0, d2);
    const d3 = await detailText(page, 'S0003');
    t('2h 勤怠と結んでいない丙は「実績なし」', d3.line.indexOf('実績なし（2098年3月分（締めた月）に、この方の勤怠がありません') >= 0 && !d3.btn, d3);
    await page.evaluate((x) => openDetail(x), 'S0001');
    await page.emulateMedia({ media: 'print' });
    const vis = await page.evaluate(() => getComputedStyle($('actBox')).display);
    t('2i 紙には出ない', vis === 'none', vis);
    await page.emulateMedia({ media: 'screen' });
    t('2j 画面の例外なし', errs.length === 0, errs);
    await context.close();
  }

  console.log('3. 読めない');
  {
    const { context, page } = await openPage({ status: 403, body: { code: '42501', message: '勤怠の管理を許された事務所・管理者だけが使えます' } });
    const d = await detailText(page, 'S0001');
    t('3a 勤怠を見られないアカウントは「確かめられません」・印なし', d.line.indexOf('確かめられません（勤怠を見られるアカウントではありません') >= 0
      && (await listMarks(page)) === 'S0001:-,S0002:-,S0003:-', d);
    await context.close();
  }
  {
    const { context, page } = await openPage({ status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } });
    const d = await detailText(page, 'S0001');
    t('3b 仕組みがまだ無い時は「確かめられません（…まだ用意されていません…）」', d.line.indexOf('まだ用意されていません') >= 0, d);
    await context.close();
  }
  console.log('4. freee から取り込んだ月分・所属を足す時の知らせ（反証レビュー 2026-12-08）');
  {
    const imp = ROWS.map((r) => Object.assign({}, r, { imported: true }));
    const { context, page, errs } = await openPage({ body: { ok: true, months: MONTHS, rows: imp } });
    t('4a 取り込んだ月分を含むと一覧に印を付けない', (await listMarks(page)) === 'S0001:-,S0002:-,S0003:-', await listMarks(page));
    const d = await detailText(page, 'S0001');
    t('4b 詳細は実働だけ・兼務比率と常勤換算は出さず、入れるボタンも出さない', d.line.indexOf('実働 160時間') >= 0 && d.line.indexOf('兼務比率') < 0
      && d.sub.indexOf('freee から取り込んだ月分を含みます') >= 0 && !d.btn && !d.gap, d);
    t('4c 画面の例外なし', errs.length === 0, errs);
    await context.close();
  }
  {
    /* 乙が訪問も手伝った実績（所属に訪問は無い）→ 押すと所属に訪問が足されることを知らせる */
    const rows = [ROWS[0], Object.assign({}, ROWS[1], { byOffice: { facility: 2400, visit: 1200, day: 1200 } })];
    const { context, page, errs } = await openPage({ body: { ok: true, months: MONTHS, rows } });
    const d = await detailText(page, 'S0002');
    t('4d 差があり入れるボタンが出る', d.gap && d.btn, d);
    await page.click('#actFill');
    const msg = await page.evaluate(() => ({ toast: $('toast').textContent, visit: $('f_siteVisit') ? $('f_siteVisit').checked : null }));
    t('4e 所属に足した事業所の名前を知らせる', msg.toast.indexOf('所属に「訪問」を足しました') >= 0 && msg.visit === true, msg);
    t('4f 画面の例外なし', errs.length === 0, errs);
    await context.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
console.log(`\n合格 ${pass} / 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
