/* check/kintai_oncall_e2e.mjs — オンコール手当（本人指示 2026-12-22）を、勤怠管理（kintai.html）で入れて締め、その控えを給与の計算の部品に渡す所まで通しで確かめる
 *
 *   node check/kintai_oncall_e2e.mjs（run-all には入れない）
 *
 * 確かめること: 1. 設定で単価を変えて保存すると allowItems と補助項目 oncall が送られる  2. 手当のタブで職員・日・回数を入れる・上限と二重の止め・直す
 *   3. 表と合計・締めの控え・給与の計算の部品の額が 回数×単価  4. 締めた後は入れられない・iPhone 幅で押す所 44px 以上・横はみ出し0・例外0
 * 通信は全部偽物・★架空データだけ。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..'), OUT = ensureDir(path.join(HERE, 'out', 'kintai_oncall'));
const PC = require(path.join(ROOT, 'payroll-calc.js'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const YM = '2025-12', iso = (d, hm) => d + 'T' + hm + ':00+09:00';
let pid = 0;
const P = (sid, kind, d, hm) => ({ id: '00000000-0000-4000-8000-' + String(920000000000 + (++pid)), staff_id: sid, kind, at: iso(d, hm), source: 'tablet', created_at: iso(d, hm), voided_at: null });
const PUN = []; FX.monthOf(YM).schedule.filter((r) => r.kind === 'work').forEach((r) => PUN.push(P(r.staff_id, 'in', r.work_date, '09:00'), P(r.staff_id, 'out', r.work_date, '18:00')));
const st = { calls: [], config: { legal_holiday: 0 }, rev: 3, rows: [], locked: false, snapshot: null };
const shiftInit = (ym) => { let kv; Object.defineProperty(window, 'SUKv', { configurable: true, get() { return kv; }, set(v) { kv = v; if (v && typeof v === 'object') v.callShift = () => Promise.resolve({ ok: true, entries: { ['sched:' + ym + ':plan']: { data: { cells: {}, meta: { confirmedAt: ym + '-01T00:00:00+09:00' } } }, staff: { data: [] }, symbols: { data: [] }, settings: { data: {} } } }); } }); };

const server = await startServer(ROOT), browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript((s) => { try { for (const k in s) localStorage.setItem(k, s[k]); } catch (e) { /* 既定で動く */ } }, Object.assign({}, FX.storage, { kintai_tab: 'allow', kintai_ym: YM }));
  await ctx.addInitScript(shiftInit, YM);
  for (const r of FX.routes) {
    if (r.match !== FX.URL + '/**') { await ctx.route(r.match, r.handle); continue; }
    await ctx.route(r.match, (route) => {
      const req = route.request(), m = /\/rest\/v1\/rpc\/([a-z_0-9]+)/.exec(req.url()), name = m ? m[1] : '';
      let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
      const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }, body: JSON.stringify(v) });
      if (req.method() === 'OPTIONS') return r.handle(route);
      if (name) st.calls.push([name, p]);
      if (name === 'kintai_month_get') { const mm = FX.monthOf(p.p_ym); if (mm.ok && p.p_ym === YM) { mm.punches = PUN; mm.settings = { config: st.config, rev: st.rev }; if (st.locked) mm.month = { ym: YM, locked_at: '2026-01-14T09:00:00+09:00', snapshot: st.snapshot, history: [] }; } return json(mm); }
      if (name === 'kintai_month_lock') { st.locked = true; st.snapshot = p.p_snapshot; return json({ ok: true }); }
      if (name === 'kintai_settings_put') { st.config = p.p_config; st.rev++; return json({ ok: true, rev: st.rev }); }
      if (name === 'kintai_extras_get') return json({ ok: true, from: p.p_ym + '-01', to: p.p_ym + '-31', rows: st.rows.filter((x) => !x.voided_at && x.date.slice(0, 7) === p.p_ym) });
      if (name === 'kintai_extra_put') { st.rows.forEach((x) => { if (!x.voided_at && x.staff_id === p.p_staff && x.date === p.p_date && x.code === p.p_code) x.voided_at = 'now'; }); const id = '00000000-0000-4000-8000-0000000f' + String(1000 + st.rows.length); st.rows.push({ id, staff_id: p.p_staff, date: p.p_date, code: p.p_code, qty: p.p_qty, minutes: p.p_minutes, note: p.p_note }); return json({ ok: true, id }); }
      return r.handle(route);
    });
  }
  const page = await ctx.newPage(), errs = [];
  await page.clock.setFixedTime(FIXED_TIME);
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('dialog', (d) => d.accept());
  await page.goto(server.url + '/kintai.html');
  const sent = (n) => st.calls.filter((c) => c[0] === n), oc = () => page.textContent('#g-oncall');
  const toast = (re) => page.waitForFunction((s) => new RegExp(s).test(document.getElementById('g-toast').textContent), re, { timeout: 15000 });

  await page.waitForSelector('[data-act="oc-set"]', { timeout: 20000 });
  t('設定の前: 案内と「設定のタブを開く」だけ（入れるボタンなし）', /まだ使い始めていません/.test(await oc()) && !(await page.$('[data-act="oc-open"]')));
  await page.click('[data-act="oc-set"]');
  await page.waitForSelector('#als-r-oncall', { timeout: 15000 });
  t('設定: 単価の初めの値は 2000', (await page.inputValue('#als-r-oncall')) === '2000');
  await page.fill('#als-r-oncall', '2500');
  await page.click('[data-act="als-save"]'); await toast('保存しました');
  const cf = sent('kintai_settings_put').slice(-1)[0][1].p_config;
  t('保存: 単価 2500 と補助項目 oncall（回数）が送られ、ほかの設定は残る', cf.allowItems.some((x) => x.code === 'oncall' && x.rate === 2500) && cf.extraItems.some((x) => x.code === 'oncall' && x.kind === 'count' && x.active) && cf.legal_holiday === 0, cf);

  await page.click('[data-tab="allow"]'); await page.waitForSelector('[data-act="oc-open"]', { timeout: 15000 });
  await page.click('[data-act="oc-open"]'); await page.waitForSelector('#oc-sid');
  const sid = await page.$eval('#oc-sid option:nth-child(2)', (o) => o.value);
  await page.fill('#ex-date', YM + '-10');
  await page.click('[data-act="ex-save"]');
  t('職員を選ばないと送らない', /職員を選んで/.test(await page.textContent('#e-msg')) && sent('kintai_extra_put').length === 0);
  await page.selectOption('#oc-sid', sid); await page.fill('#ex-qty', '2000'); await page.click('[data-act="ex-save"]');
  t('回数に金額（2000）を入れたら送らない', /金額ではなく回数/.test(await page.textContent('#e-msg')) && sent('kintai_extra_put').length === 0);
  await page.screenshot({ path: path.join(OUT, 'dlg.png') });
  await page.fill('#ex-qty', '1'); await page.click('[data-act="ex-save"]'); await toast('補助項目を保存しました');
  await page.waitForSelector('#g-oncall tbody tr', { timeout: 15000 });
  await page.click('[data-act="oc-open"]'); await page.selectOption('#oc-sid', sid); await page.fill('#ex-date', YM + '-10'); await page.click('[data-act="ex-save"]');
  t('同じ人・同じ日の二重は止める', /もう入っています/.test(await page.textContent('#e-msg')) && sent('kintai_extra_put').length === 1);
  st.rows.push({ id: '00000000-0000-4000-8000-0000000f9999', staff_id: sid, date: YM + '-15', code: 'oncall', qty: 2, minutes: null, note: null });   /* ほかの端末が先に入れた */
  await page.fill('#ex-date', YM + '-15'); await page.click('[data-act="ex-save"]');
  await page.waitForFunction(() => /もう入っています/.test(document.getElementById('e-msg').textContent), null, { timeout: 15000 });
  t('ほかの端末で先に入れた日は、送る直前の読み直しで止める', sent('kintai_extra_put').length === 1);
  st.rows.pop();
  await page.fill('#ex-date', YM + '-11'); await page.click('[data-act="ex-save"]');
  await page.waitForFunction(() => document.querySelectorAll('#g-oncall tbody tr').length === 2, null, { timeout: 15000 });
  await page.click('#g-oncall tbody tr:nth-child(2) [data-act="ex-open"]'); await page.waitForSelector('#ex-qty'); await page.fill('#ex-qty', '2'); await page.click('[data-act="ex-save"]');
  await page.waitForFunction(() => /2回/.test((document.querySelector('#g-oncall tbody tr:nth-child(2)') || {}).textContent || ''), null, { timeout: 15000 });
  t('「直す」で 2回に直り、一覧は2行', (await page.$$('#g-oncall tbody tr')).length === 2);
  t('手当の表に 3回・7,500円', /3回\s*7,500/.test(await page.textContent('#g-main')), (await page.textContent('#g-main')).slice(0, 300));
  await page.screenshot({ path: path.join(OUT, 'allow_pc.png'), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const small = await page.$$eval('#g-oncall button', (b) => b.map((x) => x.getBoundingClientRect().height).filter((h) => h < 44)), over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  t('iPhone 幅: 押す所 44px 以上・横はみ出し0', small.length === 0 && over <= 0, [small, over]);
  await page.screenshot({ path: path.join(OUT, 'allow_iphone.png'), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.click('[data-tab="close"]'); await page.waitForSelector('[data-act="lock"]', { timeout: 15000 });
  await page.click('[data-act="lock"]'); await page.waitForSelector('[data-act="lock-go"]', { timeout: 15000 }); await page.click('[data-act="lock-go"]');
  for (let i = 0; i < 60 && !st.locked; i++) await page.waitForTimeout(250);
  await page.waitForFunction(() => !document.getElementById('g-dlg').open, null, { timeout: 15000 });
  const row = st.snapshot && st.snapshot.rows.find((r) => r.staff_id === sid);
  t('締めの控え: 3回・単価2500・7500円', !!row && JSON.stringify(row.allow.items.oncall) === '{"qty":3,"unit":2500,"amt":7500}', row && row.allow);
  /* 給与の画面を同じブラウザで読み込み（通信なし）、画面の本物の写し方（attFromKintai）で控えを渡す */
  const pp = await browser.newPage();
  await pp.route('**/*', (r) => r.request().url().startsWith(server.url) ? r.continue() : r.abort());
  await pp.goto(server.url + '/payroll.html');
  await pp.waitForFunction(() => window.__payrollTest, null, { timeout: 15000 });
  const att = await pp.evaluate((r) => window.__payrollTest.attFromKintai(r), row);
  await pp.close();
  const it = PC.computeItem({ ym: YM, period: { from: YM + '-01', to: YM + '-31' }, payDate: YM + '-25', settings: {}, profile: { pay_type: 'hourly', base: 1000, ins: {}, tax: { col: 'none' } }, allowanceDefs: [{ code: 'kt_oncall', name: 'オンコール手当', sec: 'pay', calc: 'count', order: 1, round: 'none', attrs: { income_tax: true } }], att, adjustments: [] });
  const ln = it.lines.find((x) => x.code === 'fkt_oncall');
  t('その控えを給与の計算に渡すと、支給の「オンコール手当」に 7500円', !!ln && ln.amount === 7500 && ln.qty === 3 && ln.unit === 2500, ln);
  await page.click('[data-tab="allow"]'); await page.waitForFunction(() => /締めた月分のため/.test((document.getElementById('g-oncall') || {}).textContent || ''), null, { timeout: 15000 });
  t('締めた後: 一覧は残り、入れる・直す・取り消すは無い', (await page.$$('#g-oncall tbody tr')).length === 2 && (await page.$$('#g-oncall button')).length === 0);
  t('画面の例外 0', errs.length === 0, errs);
} catch (e) { t('途中で止まった', false, String(e && e.stack || e)); } finally { await browser.close(); await server.close(); }
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
