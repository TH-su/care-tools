/* check/kintai_ext_office_e2e.mjs — 勤怠管理の「支援の時間」のタブの下の「外の支援の予定の変更」「外の支援の担当」（kintai-ext.js・統合 0289・2026-12-31）を、本物の画面（kintai.html）で通しで確かめる
 *
 * 実行: node check/kintai_ext_office_e2e.mjs（check/ で npm install 済みか NODE_PATH に playwright）
 * 通信は全部偽物（check/fixtures/kintai.mjs の架空の職員に、外の支援の4つの関数をこの試験の中だけで足す）。本物の Supabase へは届かない。
 * 確かめること:
 *   1. 関数がまだ無い時: 「まだ使えません」と出て、タブの名前に数が出ない・画面のエラーが無い
 *   2. 関数がある時: タブの名前に未確認の数・変更の一覧（前後と理由）・「確認した」で数が減る
 *   3. 担当: 職員を選ぶ → ✔︎ → 一覧の読み直しでも✔︎が残る → 保存で送る中身 → 一覧に出る
 *      担当の抜け（外部で訪問の予定があるのに担当の職員がいない方・統合 0300・2027-01-02）: 名前が出る・保存すると読み直す・口が無ければ出ない
 *   4. 今ある補助項目のボタン（ex- で始まる操作）を、外の支援の振り分けが横取りしない（反証レビュー 2026-12-31 の重大1）
 *   5. 氏名を端末に残さない・危ない文字の名前が画面で動かない
 * ★架空データだけ（CLAUDE.md §2-1）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const YM = '2025-12';
const SID = FX.monthOf(YM).staff[0].staff_id, SNAME = FX.monthOf(YM).staff[0].display_name || FX.monthOf(YM).staff[0].name;
const EVIL = '架空 <img src=x onerror="window.__xss=1">';
const shiftInit = (ym) => {
  let kv;
  Object.defineProperty(window, 'SUKv', { configurable: true, get() { return kv; }, set(v) {
    kv = v;
    if (v && typeof v === 'object') v.callShift = () => Promise.resolve({ ok: true, entries: { ['sched:' + ym + ':plan']: { data: { cells: {}, meta: { confirmedAt: ym + '-01T00:00:00+09:00' } } }, staff: { data: [] }, symbols: { data: [] }, settings: { data: {} } } });
  } });
};
const slot = (id, o) => Object.assign({ id, res: 'r1', ev: 'e1', pd: '2025-12-08', d: '2025-12-08', s: 600, e: 660, cat: '生活３', detail: '調理・買い物', st: 'plan', mv: true, ps: 600, pe: 660, pcat: '生活３', pdt: '調理・買い物', why: null, rev: 1,
  staff_id: SID, staff: SNAME, name: '見本 一郎', at: '2025-12-08T09:00:00+09:00', seen: false }, o);

async function open(browser, st) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript((s) => { try { for (const k in s) localStorage.setItem(k, s[k]); } catch (e) { /* 控えが使えない時は既定 */ } }, Object.assign({}, FX.storage, { kintai_tab: 'visit', kintai_ym: YM }));
  await ctx.addInitScript(shiftInit, YM);
  for (const r of FX.routes) {
    if (r.match === FX.URL + '/**') {
      await ctx.route(r.match, (route) => {
        const req = route.request(), m = /\/rest\/v1\/rpc\/([a-z_0-9]+)/.exec(req.url()), name = m ? m[1] : '';
        let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
        const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
        const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
        if (req.method() === 'OPTIONS') return r.handle(route);
        if (name) st.calls.push([name, p]);
        if (name === 'kintai_visits_list') return json({ ok: true, rows: [] });
        if (st.withExtras && name === 'kintai_extras_get') return json({ ok: true, from: p.p_ym + '-01', to: p.p_ym + '-31', rows: [] });
        if (st.on && name === 'kintai_ext_changes_get') return json({ ok: true, unseen: st.rows.filter((x) => !x.seen).length, rows: st.rows });
        if (st.on && name === 'kintai_ext_seen_put') { let n = 0; st.rows.forEach((x) => { if (p.p_ids.includes(x.id) && !x.seen) { x.seen = true; n++; } }); return json({ ok: true, n }); }
        if (st.on && name === 'kintai_ext_assign_get') return json({ ok: true, live: true, staff: [{ id: SID, name: SNAME, active: true }],
          residents: [{ id: 'r1', name: '見本 一郎', external: true, split: true }, { id: 'r2', name: EVIL, external: true, split: true }, { id: 'r3', name: '架空花子', external: true, split: false }], assign: st.assign });
        if (st.on && st.gap && name === 'kintai_ext_gap_get') return json({ ok: true, ids: ['r1', 'r2', 'r3'].filter((x) => !st.assign.some((a) => a.res_id === x)) });
        if (st.on && name === 'kintai_ext_assign_put') { st.assign = p.p_res.map((x) => ({ staff_id: p.p_staff, res_id: x })); return json({ ok: true }); }
        return r.handle(route);
      });
    } else await ctx.route(r.match, r.handle);
  }
  const page = await ctx.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(st.base + '/kintai.html');
  return { ctx, page, errs };
}
const sentOf = (st, name) => st.calls.filter((c) => c[0] === name);
const tabText = (page) => page.textContent('.tabs button[data-tab="visit"]');

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1. 関数がまだ無い時 —');
  {
    const st = { base: server.url, calls: [], on: false, rows: [], assign: [] };
    const { ctx, page, errs } = await open(browser, st);
    await page.waitForSelector('.ex-office', { timeout: 20000 });
    await page.waitForFunction(() => /まだ使えません/.test(document.querySelector('#g-main').textContent), null, { timeout: 15000 });
    const txt = await page.textContent('#g-main');
    t('「外の支援の予定はまだ使えません」「外の支援の担当はまだ使えません」と出る', /外の支援の予定はまだ使えません/.test(txt) && /外の支援の担当はまだ使えません/.test(txt));
    t('担当の抜けの文は出ない', !/担当の職員がいない|担当の抜け/.test(txt));
    t('タブの名前は「支援の時間」のまま', (await tabText(page)) === '支援の時間', await tabText(page));
    t('画面のエラーが無い', errs.length === 0, errs);
    await ctx.close();
  }
  console.log('\n— 2. 予定の変更 —');
  const st = { base: server.url, calls: [], on: true, withExtras: true, assign: [], gap: true,
    rows: [slot('00000000-0000-4000-8000-00000000e001', { d: '2025-12-09', s: 630, e: 690, why: 'ご家族の都合' }),
      slot('00000000-0000-4000-8000-00000000e002', { st: 'skip', ev: 'e2', why: '受診のため', name: EVIL }),
      slot('00000000-0000-4000-8000-00000000e003', { ev: 'e3', seen: true, st: 'done', s: 605 })] };
  const { ctx, page, errs } = await open(browser, st);
  await page.waitForSelector('[data-act="xt-seen"]', { timeout: 20000 });
  t('タブの名前に、まだ確認していない数', (await tabText(page)) === '支援の時間（変更 2）', await tabText(page));
  const main = () => page.textContent('#g-main');
  t('前後と理由が出る', /変更: 12\/8（月） 10:00〜11:00　生活３　調理・買い物 → 12\/9（火） 10:30〜11:30/.test(await main()) && /ご家族の都合/.test(await main()) && /中止: 12\/8（月） 10:00〜11:00/.test(await main()), (await main()).slice(0, 600));
  t('危ない文字の名前は文字のまま出て、動かない', (await page.evaluate(() => window.__xss)) === undefined && (await page.$('#g-main img[src="x"]')) === null && /onerror/.test(await main()));
  await page.click('[data-act="xt-seen"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-act="xt-seen"]').length === 1, null, { timeout: 15000 });
  t('「確認した」で1件だけ送り、数が減る', sentOf(st, 'kintai_ext_seen_put').length === 1 && sentOf(st, 'kintai_ext_seen_put')[0][1].p_ids.length === 1 && (await tabText(page)) === '支援の時間（変更 1）', await tabText(page));

  console.log('\n— 3. 担当 —');
  await page.waitForFunction(() => /担当の職員がいない方が 3 人います/.test(document.querySelector('#g-main').textContent), null, { timeout: 15000 });
  t('担当の抜け: 人数と名前が出る・危ない文字は動かない', /3 人います：見本 一郎、架空 <img src=x onerror="window.__xss=1">、架空花子/.test(await main()) && (await page.evaluate(() => window.__xss)) === undefined);
  await page.selectOption('#xt-staff', SID);
  await page.waitForSelector('input[data-xt-res="r1"]', { timeout: 10000 });
  t('空白の無い名前の方には、氏名がそのまま出る知らせ', /姓と名の間に空白が無いため/.test(await main()));
  await page.check('input[data-xt-res="r1"]');
  await page.check('input[data-xt-res="r3"]');
  await page.click('[data-act="xt-reload"]');   /* 変更の一覧を読み直す＝画面を描き直す */
  await page.waitForTimeout(800);
  t('一覧を読み直しても、保存する前の✔︎が残る', (await page.isChecked('input[data-xt-res="r1"]')) && (await page.isChecked('input[data-xt-res="r3"]')) && !(await page.isChecked('input[data-xt-res="r2"]')));
  await page.click('[data-act="xt-as-save"]');
  await page.waitForFunction(() => /見本 一郎、架空花子/.test(document.querySelector('#g-main').textContent), null, { timeout: 15000 });
  const put = sentOf(st, 'kintai_ext_assign_put');
  t('保存で送るのは職員と利用者の番号だけ', put.length === 1 && put[0][1].p_staff === SID && JSON.stringify(put[0][1].p_res) === '["r1","r3"]' && Object.keys(put[0][1]).sort().join() === 'p_res,p_staff', put[0] && put[0][1]);
  await page.waitForFunction(() => /担当の職員がいない方が 1 人います/.test(document.querySelector('#g-main').textContent), null, { timeout: 15000 }).catch(() => {});
  t('担当の抜け: 保存すると読み直して減る', /担当の職員がいない方が 1 人います/.test(await main()));
  t('担当の一覧に出る', /見本 一郎、架空花子/.test(await main()));

  console.log('\n— 4. 補助項目のボタンを横取りしない —');
  await page.click('[data-tab="settings"]');
  await page.waitForSelector('#ex-s-rows', { timeout: 15000 });
  const n0 = await page.$$eval('#ex-s-rows tr', (a) => a.length);
  await page.click('[data-act="ex-add-row"]');
  t('設定の補助項目の「行を足す」が今までどおり効く', (await page.$$eval('#ex-s-rows tr', (a) => a.length)) === n0 + 1, n0);

  console.log('\n— 5. 端末に残さない —');
  const ls = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)));
  t('利用者の氏名・予定の中身を端末に残していない', !/見本 一郎|架空花子|調理・買い物|ご家族の都合/.test(ls));
  t('画面のエラーが無い', errs.length === 0, errs);
  await ctx.close();
} finally {
  await browser.close(); await server.close();
}
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
