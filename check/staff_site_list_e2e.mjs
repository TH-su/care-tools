/* check/staff_site_list_e2e.mjs — 職員マスタの事業所の区分の一覧（足す・名前を変える・消す）と変更の記録を、本物の Chromium で通す（2026-12-06 新設）
 *
 *   node check/staff_site_list_e2e.mjs [--shots <保存先>]
 *
 * 材料は check/fixtures/staff-master.mjs（架空の職員3名・Google の受け口は横取り）。受け口の答えだけを
 * 「区分の一覧に対応した版」（caps に siteList・法人設定に sites）へ差し替えて開く。外へは通信しない。
 * 確かめること:
 *   1. 設定の法人設定に区分の一覧（名前の欄と「消す」）が出て、足した区分（架空の「事務」）も並ぶ
 *   2. 「＋ 区分を足す」で欄が1つ増え、名前を入れて保存すると sites に新しい x コードが入って送られる
 *   3. 在職中の方がいる区分（訪問）を「消す」と、送らずに止まり、在職中の方がいる旨を出す
 *   4. 職員の詳細の所属の欄に足した区分のチェックが出て、その方の sitesJson の値で付いている
 *   5. 詳細の「変更の記録」: 切り替える前（Google）では「この保存先ではまだ見られません」と出す。
 *      記録を返す時は いつ・誰が・項目の名前 が並び、値は出ない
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

const XCODE = 'xjimu01';
const CORP = {
  activeSites: ['facility', 'visit', 'day', XCODE],
  kitchenSites: { facility: 50, day: 50 },
  sites: [
    { code: 'facility', label: '施設' }, { code: 'visit', label: '訪問' },
    { code: 'day', label: '通所' }, { code: XCODE, label: '事務' },
  ],
};
const STAFF = JSON.parse(JSON.stringify(fx.STAFF));
STAFF[0].sitesJson = [XCODE];

const sent = [];
const saves = [];
function respond(body) {
  const a = (body && body.action) || 'ping';
  if (a === 'ping') {
    const r = fx.respond(body);
    r.caps = r.caps.concat(['siteList']);
    return r;
  }
  if (a === 'list') return { ok: true, ver: 1, rows: JSON.parse(JSON.stringify(STAFF)) };
  if (a === 'getCorp') return { ok: true, ver: 1, corp: JSON.parse(JSON.stringify(CORP)), isDefault: false, corpAt: '', corpBy: '' };
  if (a === 'bulkSave') { saves.push(body); return { ok: true, ver: 1, results: [] }; }
  if (a === 'setCorp') {
    sent.push(body);
    return { ok: true, ver: 1, corp: body.corp, corpAt: '2026-12-06T10:00:00+09:00', corpBy: '検証PC' };
  }
  return fx.respond(body);
}

const srv = await startServer(repoDir);
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { body = {}; }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(respond(body)) });
  });
  for (const rt of fx.routes) await context.route(rt.match, rt.handle);
  await context.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, fx.storage);
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
  await page.goto(srv.url + '/staff-master.html');
  await page.waitForFunction(() => typeof ST === 'object' && ST && ST.loaded && typeof CORP === 'object' && CORP.loaded, null, { timeout: 20000 });

  /* 1. 設定の法人設定 */
  await page.click('#tabSet');
  await page.waitForSelector('#corpListBox:not([hidden])', { timeout: 5000 }).catch(() => {});
  const rows1 = await page.$$eval('#corpList .corp-site', (els) => els.map((e) => [e.getAttribute('data-code'), e.querySelector('input').value]));
  t('区分の一覧に4つ（足した区分も）並ぶ', rows1.length === 4 && rows1.some((r) => r[0] === XCODE && r[1] === '事務'), rows1);
  t('固定の4つのチェックの並び（corpSites）は隠れている', await page.$eval('#corpSites', (e) => e.hidden || e.offsetParent === null), null);
  if (shots) await (await page.$('#corpCard')).screenshot({ path: path.join(shots, 'corp-list.png') });

  /* 3. 在職中の方がいる区分を消す → 止まる（窓が出たら閉じる） */
  const before = sent.length;
  await page.click('#corpList .corp-site[data-code="visit"] button');
  await page.waitForTimeout(400);
  const stText = await page.$eval('#corpState', (e) => e.textContent);
  t('訪問を消すと在職中の方がいる旨を状態の欄に出す（確かめの窓は出さない）', /消せません/.test(stText) && /在職中/.test(stText), stText.slice(0, 200));
  const stillVisit = await page.$('#corpList .corp-site[data-code="visit"]');
  t('訪問は一覧に残り、何も送らない', !!stillVisit && sent.length === before, sent.length);

  /* 2. 区分を足して保存 */
  await page.click('#corpSiteAdd');
  const rows2 = await page.$$eval('#corpList .corp-site', (els) => els.map((e) => e.getAttribute('data-code')));
  const added = rows2.filter((c) => !rows1.some((r) => r[0] === c));
  t('＋ 区分を足すで欄が1つ増える（x コード）', added.length === 1 && /^x[a-z0-9]{6}$/.test(added[0]), rows2);
  if (added[0]) await page.fill('#corpL_' + added[0], '相談');
  await page.click('#corpSiteAdd');
  const rows3 = await page.$$eval('#corpList .corp-site', (els) => els.map((e) => e.getAttribute('data-code')));
  const added2 = rows3.filter((c) => rows2.indexOf(c) < 0);
  if (added2[0]) await page.fill('#corpL_' + added2[0], '居宅');
  if (shots) await (await page.$('#corpCard')).screenshot({ path: path.join(shots, 'corp-list-added.png') });
  await page.click('#corpSave');
  await page.waitForTimeout(800);
  const last = sent[sent.length - 1];
  const sites = last && last.corp && last.corp.sites;
  t('保存で sites に新しい区分が入って送られる', Array.isArray(sites) && sites.some((s) => s.code === added[0] && s.label === '相談') && last.corp.activeSites.indexOf(added[0]) >= 0, last && last.corp);
  t('一覧に無い旧い区分と同じ名前（居宅）で足すと、新しいコードを作らず旧い区分（cm）を戻す', Array.isArray(sites) && sites.some((s) => s.code === 'cm' && s.label === '居宅') && !sites.some((s) => s.code === added2[0]) && last.corp.activeSites.indexOf('cm') >= 0, sites);

  /* 4. 詳細の所属の欄 */
  await page.evaluate(() => { showScreen('list'); });
  await page.evaluate((id) => openDetail(id), 'S0001');
  await page.waitForSelector('#f_xs_' + XCODE, { timeout: 5000 }).catch(() => {});
  const xs = await page.$('#f_xs_' + XCODE);
  t('詳細の所属に足した区分のチェックが出て、付いている', !!xs && await xs.isChecked(), !!xs);
  const xs2 = await page.$('#f_xs_' + added[0]);
  t('保存した新しい区分も所属の欄に出る（付いていない）', !!xs2 && !(await xs2.isChecked()), !!xs2);

  /* 4b. 主たる事業所を直す保存には、足した区分の所属（今の値）を添える（受け口が旧い画面と見分けるため） */
  await page.selectOption('#f_primarySite', 'visit');
  await page.evaluate(() => { saveDetail(); });
  await page.waitForTimeout(500);
  const sv = saves[saves.length - 1];
  const sf = sv && sv.rows && sv.rows[0] && sv.rows[0].fields;
  t('主たる事業所の保存に sitesJson（今の所属）を添える', !!sf && sf.primarySite === 'visit' && JSON.stringify(sf.sitesJson) === JSON.stringify([XCODE]), sv);

  /* 5. 変更の記録 */
  t('変更の記録の箱が出る', await page.$eval('#histBox', (e) => !e.hidden), null);
  await page.evaluate(() => { const b = document.getElementById('histBox'); b.open = true; });
  await page.waitForTimeout(500);
  const st1 = await page.$eval('#histState', (e) => e.textContent);
  t('切り替える前は「この保存先ではまだ見られません」', /この保存先ではまだ見られません/.test(st1), st1);
  await page.evaluate(() => {
    window.SUStf.history = () => Promise.resolve({ ok: true, since: '2026-11-01T00:00:00+09:00', items: [
      { at: '2026-12-05T14:03:00+09:00', by: '架空 管理者', op: 'bulkSave', keys: ['phone', 'jobTitle', 'sitesJson'] },
      { at: '2026-12-01T09:30:00+09:00', by: '架空 事務', op: 'importRows', keys: ['empInsNo'] },
    ] });
    const b = document.getElementById('histBox'); b.open = false;
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => { document.getElementById('histBox').open = true; });
  await page.waitForTimeout(500);
  const items = await page.$$eval('#histList li', (els) => els.map((e) => e.textContent));
  t('記録が いつ・誰が・項目の名前 で並ぶ', items.length === 3 && /架空 管理者/.test(items[0]) && /連絡先/.test(items[0]) && !/0\d{1,4}-/.test(items.join('')) && /CSV の取り込み/.test(items[1]), items);
  if (shots) await (await page.$('#histBox')).screenshot({ path: path.join(shots, 'history.png') });
  t('画面のエラー 0', errs.length === 0, errs);

  /* 6. 法人設定が詳細を開いた後に届く順（反証レビュー 2026-12-06）: 足した区分の所属と比率を、開いただけ・保存で落とさない */
  {
    const staff2 = JSON.parse(JSON.stringify(fx.STAFF));
    staff2[0].sitesJson = [XCODE];
    staff2[0].siteRatiosJson = { facility: 60, [XCODE]: 40 };
    let release; const gate = new Promise((r) => { release = r; });
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx2.route(fx.match, async (route) => {
      let body = {};
      try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { body = {}; }
      const a = body.action || 'ping';
      let r;
      if (a === 'list') r = { ok: true, ver: 1, rows: JSON.parse(JSON.stringify(staff2)) };
      else if (a === 'getCorp') { await gate; r = respond(body); }
      else r = respond(body);
      route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(r) });
    });
    for (const rt of fx.routes) await ctx2.route(rt.match, rt.handle);
    await ctx2.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, fx.storage);
    const p2 = await ctx2.newPage();
    await p2.goto(srv.url + '/staff-master.html');
    await p2.waitForFunction(() => typeof ST === 'object' && ST && ST.loaded && Array.isArray(ST.caps), null, { timeout: 20000 });
    const early = await p2.evaluate(() => !CORP.loaded);
    await p2.evaluate((id) => openDetail(id), 'S0001');
    const before = await p2.evaluate(() => ({ f: collectForm(), dirty: detailDirty() }));
    t('法人設定の前に開いても、所属と比率をそのまま持ち、未保存にならない', early && JSON.stringify(before.f.sitesJson) === JSON.stringify([XCODE]) && before.f.siteRatiosJson[XCODE] === 40 && !before.dirty, before);
    release();
    await p2.waitForFunction(() => CORP.loaded, null, { timeout: 10000 });
    await p2.waitForTimeout(300);
    const after = await p2.evaluate((c) => { const e = document.getElementById('f_xs_' + c), r = document.getElementById('f_xr_' + c);
      return { on: !!(e && e.checked), v: r ? r.value : null, diff: SC().diffFields(Object.assign({}, ST.detail.base), collectForm()) }; }, XCODE);
    t('法人設定が届いた後、欄はその方の値で付き、保存の差は無い', after.on && after.v === '40' && Object.keys(after.diff).length === 0, after);
    await ctx2.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
console.log(`\n${pass} 件合格・${fail} 件不合格`);
process.exit(fail ? 1 : 0);
