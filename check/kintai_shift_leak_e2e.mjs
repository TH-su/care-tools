/* check/kintai_shift_leak_e2e.mjs — 勤怠管理の「シフトの反映漏れの見張り」と「打刻の自動の読み直し」（代表者の指示 2026-12-25）の通し試験と撮影
 *   node check/kintai_shift_leak_e2e.mjs（check/ で npm install 済みか NODE_PATH に playwright。run-all には入れない）
 * 偽のデータベース（check/fixtures/kintai.mjs ＋ シフトの読み口・月の変わりの印の偽物）で本物の Chromium を開き、
 *   1. シフトと勤怠が合っていれば帯を出さない
 *   2. 勤怠に入っていない予定・職員の一覧に居ない人に残ったマスを、帯と「職員と番号」の下の一覧で知らせる
 *   3. 打刻どおりに数える人（freeStaff）のシフトの時刻が、日ごと・シフト表・個人の月に出る
 *   4. 月の一覧・個人の月を開いたままでも、打刻が入ると読み直しなしで出る（表の横の位置は動かない）。印が同じ間は月を読まない
 *   5. 公休の日の予定に「公休」（締めた月分・開いたままの変更も）・退勤だけの打刻は「退勤」の欄（本人指示 2026-12-28）
 *   6. 画面のエラー 0
 * を確かめ、check/out/kintai_shift_leak/ に絵を残す。★架空データだけ。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_shift_leak'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const YM = '2026-01', DAY = '2026-01-13';
const SHIFT_STAFF = [{ id: 'sK01', name: '見本 一郎', mainDivision: '施設' }, { id: 'sK02', name: '見本 二美', mainDivision: '訪問' }, { id: 'sK03', name: '見本 三太', mainDivision: '通所' }];

/* 勤怠の予定からシフトの勤務表を作る（はじめは必ず合う） */
function world() {
  const m = FX.monthOf(YM), cells = {};
  m.schedule.forEach((r) => { (cells[r.staff_id] = cells[r.staff_id] || {})[+r.work_date.slice(8)] = r.kind === 'paid' ? '有' : '9-18'; });
  return { month: m, cells, rev: 'r1', gets: 0 };
}
async function open(browser, base, w, tab, vp) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.addInitScript((s) => { for (const k in s) if (localStorage.getItem(k) == null) localStorage.setItem(k, s[k]); }, Object.assign({}, FX.storage, { kintai_tab: tab, kintai_ym: YM }));
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  await ctx.route(/\/rest\/v1\/rpc\/(shift_pull|kintai_month_get|kintai_month_rev)/, (route) => {
    const req = route.request(), cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
    if (/shift_pull/.test(req.url()) && w.noShift) return json({ ok: false, error: 'x' });
    if (/shift_pull/.test(req.url())) return json({ ok: true, entries: { staff: { data: SHIFT_STAFF.map((x) => (x.id === w.nightId ? Object.assign({ group: 'night' }, x) : x)), rev: 1 }, symbols: { data: [], rev: 1 }, settings: { data: {}, rev: 1 }, ['sched:' + YM + ':plan']: { data: { cells: w.cells, subCells: {}, meta: { locked: true } }, rev: 1 } } });
    if (/month_rev/.test(req.url())) return json(w.rev);
    const p = JSON.parse(req.postData() || '{}');
    if (p.p_ym !== YM) return json(FX.monthOf(p.p_ym));
    w.gets++; return json(w.month);
  });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(base + '/kintai.html');
  await page.waitForFunction(() => /読み込みました|締め済みの月です/.test(document.body.textContent), null, { timeout: 20000 });
  return { ctx, page, errs };
}
/* 絵を撮る前に、裏で読む有給の月分が届いた後の描き直し（1回）が静まるのを待つ。重なると、撮っている表が入れ替わって撮影だけが落ちる（2026-12-30） */
const settled = (page) => page.evaluate(() => new Promise((ok) => { const m = document.querySelector('#g-main'); let t = 0; const o = new MutationObserver(() => again()), again = () => { clearTimeout(t); t = setTimeout(() => { o.disconnect(); ok(); }, 400); }; o.observe(m, { childList: true, subtree: true }); again(); }));
const poke = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));   /* 30秒の時計の代わり（同じ quietReload を呼ぶ） */

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1・2. 反映漏れの見張り —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'home');
    t('シフトと勤怠が合っていれば帯を出さない', !/勤怠に入っていない予定/.test(await page.textContent('#g-main')), (await page.textContent('#g-main')).slice(0, 300));
    await ctx.close();
    w.cells.sK99 = { 5: '9-15', 6: '休' };   /* 職員の一覧に居ない人 */
    w.month.schedule = w.month.schedule.filter((r) => !(r.staff_id === 'sK02' && r.work_date === DAY));
    const b = await open(browser, server.url, w, 'home');
    const band = await b.page.$$eval('#g-main .band.warn', (x) => x.map((y) => y.textContent).join('\n'));
    t('帯に人数・名前・日数', /入っていない予定が 2 人分/.test(band) && /見本 二美（1日）/.test(band), band);
    await b.page.click('[data-tab="staff"]');
    await b.page.waitForSelector('text=シフトから反映していない予定');
    t('「職員と番号」の下に日とわけ', /01\/13/.test(await b.page.textContent('#g-main')) && /一覧に居ないため/.test(await b.page.textContent('#g-main')));
    await b.page.screenshot({ path: path.join(OUT, 'leak_staff.png'), fullPage: true });
    t('画面のエラー 0', errs.concat(b.errs).length === 0, errs.concat(b.errs));
    await b.ctx.close();
  }
  console.log('\n— 3. 打刻どおりに数える人 —');
  {
    const w = world(); w.month.settings.config.freeStaff = { sK02: true };
    const { ctx, page, errs } = await open(browser, server.url, w, 'day');
    await page.selectOption('#g-date', DAY);
    const row = async () => page.$$eval('#g-main tbody tr', (r) => (r.map((x) => x.textContent).find((x) => /二美/.test(x)) || ''));
    t('日ごと: 打刻が無くてもシフトの時刻が出る', /9:00〜18:00（シフト・打刻どおりに数える）/.test(await row()), await row());
    await page.screenshot({ path: path.join(OUT, 'free_day.png') });
    await page.click('[data-tab="shift"]');
    const cell = await page.textContent('button.kl-sb[data-sid="sK02"][data-date="' + DAY + '"]');
    t('シフト表: 時刻が出る', /9:00-18:00/.test(cell), cell);
    await page.click('#g-main button.kl-nm[data-sid="sK02"]');
    await page.waitForSelector('#g-staff');
    t('個人の月: 時刻が出て「予定なし」と出ない', /シフト・打刻どおりに数える/.test(await page.textContent('#g-main .ktc-day')) && !/予定なし/.test(await page.textContent('#g-main .ktc-day')));
    await page.screenshot({ path: path.join(OUT, 'free_person.png') });
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  console.log('\n— 4. 打刻の自動の読み直し —');
  for (const tab of ['grid', 'person']) {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, tab, { width: 900, height: 800 });
    await poke(page); await page.waitForTimeout(400);
    const g0 = w.gets; await poke(page); await page.waitForTimeout(400);
    t(tab + ': 印が同じ間は月を読まない', w.gets === g0, [g0, w.gets]);
    await page.evaluate(() => { const e = document.querySelector('#g-main .tw'); if (e) e.scrollLeft = 120; });
    const left = await page.evaluate(() => document.querySelector('#g-main .tw').scrollLeft), before = await page.textContent('#g-main');
    w.month.punches = [{ id: 1, staff_id: 'sK01', at: DAY + 'T00:01:00+00:00', kind: 'in', source: 'tablet' }, { id: 2, staff_id: 'sK01', at: DAY + 'T09:00:00+00:00', kind: 'out', source: 'tablet' }];
    w.rev = 'r2';
    await poke(page);
    const ok = await page.waitForFunction((b) => document.querySelector('#g-main').textContent !== b, before, { timeout: 5000 }).then(() => true, () => false);
    t(tab + ': 開いたままで打刻が出る', ok && /7:59/.test(await page.textContent('#g-main')));
    t(tab + ': 表の横の位置は動かない', (await page.evaluate(() => document.querySelector('#g-main .tw').scrollLeft)) === left, left);
    t(tab + ': 画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  console.log('\n— 5. 公休の表示と退勤だけの打刻 —');
  for (const locked of [false, true]) {
    const w = world(), label = locked ? '締めた月分: ' : '';
    w.month.schedule = w.month.schedule.filter((r) => !(r.staff_id === 'sK01' && ['2026-01-13', '2026-01-14', '2026-01-15'].includes(r.work_date)));
    Object.assign(w.cells.sK01, { 13: '休', 14: '希', 15: '' });
    w.month.punches = w.month.punches.filter((q) => !(q.staff_id === 'sK01' && q.at >= '2026-01-11' && q.at < '2026-01-17'));
    w.month.punches.push({ id: 9001, staff_id: 'sK01', at: '2026-01-16T09:03:00+00:00', kind: 'out', source: 'tablet' }, { id: 9002, staff_id: 'sK01', at: '2026-01-14T00:00:00+00:00', kind: 'in', source: 'tablet' }, { id: 9003, staff_id: 'sK01', at: '2026-01-14T03:00:00+00:00', kind: 'out', source: 'tablet' });
    if (locked) w.month.month = Object.assign({}, w.month.month, { locked_at: '2026-02-01T00:00:00+00:00' });
    const { ctx, page, errs } = await open(browser, server.url, w, 'person');
    const row = (d) => page.$$eval('#g-main .ktc-day tbody tr', (rs, d2) => { const r = rs.find((x) => x.textContent.includes(d2)); return r ? [...r.cells].map((c) => c.textContent.trim()) : []; }, d);
    await page.waitForFunction(() => /公休/.test((document.querySelector('#g-main .ktc-day') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    const r13 = await row('01/13'), r14 = await row('01/14'), r15 = await row('01/15'), r16 = await row('01/16');
    t(label + '公休の日の予定に「公休」', r13[4] === '公休', r13);
    t(label + '公休の日に打刻がある日は「予定なし（公休）」', r14[4] === '予定なし（公休）', r14);
    t(label + 'シフトが空欄の日は空欄のまま', r15[4] === '', r15);
    t(label + '退勤だけの打刻は「退勤」の欄（出勤の欄は空）', r16[6] === '' && /18:03$/.test(r16[7]), r16);
    await settled(page);
    await page.locator('#g-main .ktc-day').screenshot({ path: path.join(OUT, 'off_person' + (locked ? '_locked' : '') + '.png') });
    if (!locked) {
      w.cells.sK01[15] = '公'; w.rev = 'r2';
      await poke(page);
      const ok = await page.waitForFunction(() => [...document.querySelectorAll('#g-main .ktc-day tbody tr')].some((r) => /01\/15/.test(r.textContent) && /公休/.test(r.textContent)), null, { timeout: 5000 }).then(() => true, () => false);
      t('開いたままでも、シフトの公休が後から出る', ok);
      await page.click('[data-tab="shift"]');
      t('シフト表の升に「公休」', (await page.textContent('button.kl-sb[data-sid="sK01"][data-date="2026-01-13"]')) === '公休');
      await page.screenshot({ path: path.join(OUT, 'off_shift.png') });
    }
    t(label + '画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  {
    /* 夜勤専従の明けは公休・有休は入りの日／前提の時間の人の土日祝は公休（本人指示 2026-12-31） */
    const w = world(); w.nightId = 'sK01';
    w.month.schedule = w.month.schedule.filter((r) => !(r.staff_id === 'sK01' && r.work_date >= '2026-01-12' && r.work_date <= '2026-01-16') && r.staff_id !== 'sK02');
    w.month.punches = []; delete w.cells.sK02;
    Object.assign(w.cells.sK01, { 12: '(21', 13: '7)(', 14: '有)', 15: '休', 16: '' });
    w.month.schedule.push({ staff_id: 'sK01', work_date: '2026-01-12', seq: 1, office: 'facility', start_at: '2026-01-12T21:00:00+09:00', end_at: '2026-01-13T07:00:00+09:00', break_min: 120, kind: 'night', symbol: '(21', paid_min: 0 },
      { staff_id: 'sK01', work_date: '2026-01-13', seq: 1, office: 'facility', start_at: null, end_at: null, break_min: 0, kind: 'paid', symbol: '有)', paid_min: 480 });
    const wk = { 0: { off: true }, 6: { off: true }, hol: { off: true } }; for (let i = 1; i < 6; i++) wk[i] = { start: '08:30', end: '17:30', break_min: 60 };
    w.month.fixed = [{ id: 'f1', staff_id: 'sK02', valid_from: '2025-12-16', week: wk, voided_at: null }];
    const { ctx, page, errs } = await open(browser, server.url, w, 'person');
    const row = (d) => page.$$eval('#g-main .ktc-day tbody tr', (rs, d2) => { const r = rs.find((x) => x.textContent.includes(d2)); return r ? [...r.cells].map((c) => c.textContent.trim()) : []; }, d);
    await page.waitForFunction(() => /公休/.test((document.querySelector('#g-main .ktc-day') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
    t('夜勤専従: 入りの日に「有休」・明けの日に「公休」・「夜勤明け」は出ない', (await row('01/13'))[4] === '有休' && (await row('01/14'))[4] === '公休' && !/夜勤明け/.test(await page.textContent('#g-main .ktc-day')), [await row('01/13'), await row('01/14')]);
    t('夜勤専従: 反映漏れの帯を出さない（取り込みと同じ予定）', !/入っていない予定/.test(await page.textContent('#g-main')));
    await settled(page); await page.locator('#g-main .ktc-day').screenshot({ path: path.join(OUT, 'off_night.png') });
    await page.selectOption('#g-staff', 'sK02'); await settled(page);
    t('前提の時間の人: 土・日・祝が「公休」、平日は出ない', (await row('01/10'))[4] === '公休' && (await row('01/11'))[4] === '公休' && (await row('01/12'))[4] === '公休' && (await row('01/13'))[4] === '', [await row('01/10'), await row('01/12'), await row('01/13')]);
    await page.locator('#g-main .ktc-day').screenshot({ path: path.join(OUT, 'off_fixed.png') });
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const w = world(); w.noShift = true; w.month.month = Object.assign({}, w.month.month, { locked_at: '2026-02-01T00:00:00+00:00' });
    w.month.schedule = w.month.schedule.filter((r) => !(r.staff_id === 'sK01' && r.work_date === DAY)); w.cells.sK01[13] = '休';
    const { ctx, page, errs } = await open(browser, server.url, w, 'person'), has = (re) => page.waitForFunction((x) => new RegExp(x).test(document.querySelector('#g-main').textContent), re, { timeout: 5000 }).then(() => true, () => false);
    t('休みの記号を読めない時は帯で知らせる', await has('休みの記号を読めていない'));
    w.noShift = false;
    await page.clock.setFixedTime(new Date(new Date(FIXED_TIME).getTime() + 6 * 60000));
    await poke(page);
    t('読めたら公休が出て、帯が消える', await page.waitForFunction(() => /公休/.test(document.querySelector('#g-main .ktc-day').textContent) && !/休みの記号を読めていない/.test(document.querySelector('#g-main').textContent), null, { timeout: 5000 }).then(() => true, () => false));
    t('読めない時: 画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
} finally { await browser.close(); server.close && server.close(); }
console.log(`\n合計 ${pass + fail} / 失敗 ${fail}`);
process.exit(fail ? 1 : 0);
