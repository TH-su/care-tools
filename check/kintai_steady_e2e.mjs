/* check/kintai_steady_e2e.mjs — 勤怠管理の「速く出る・止まらない・位置が動かない」の通し試験（総点検・本人指示 2026-12-25）
 *   node check/kintai_steady_e2e.mjs（check/ で npm install 済みか NODE_PATH に playwright。run-all には入れない）
 * 偽のデータベースと本物の Chromium で、
 *   1. シフトの読み口が遅くても、月の中身が先に出る・終わるまで締めと書き出しはしない・終わると新しい予定に変わる
 *   2. 取り込みの途中で「読み直す」を押しても、取り込みはやり直して終わる
 *   3. 窓を開いている間は裏で描き直さない（書きかけを消さない）・閉じると新しい中身になる
 *   4. 読む口が固まった・切れた時は1回だけやり直して読める。書く口が固まった時は送り直さず、窓を残して知らせ、また押せる
 *   5. 続けて読めない時は帯で「いつ読んだものか」を知らせ、つながると消える
 *   6. 保存・読み直しの後も、月の一覧の横の位置が動かない
 *   7. 要確認の種類の絞り込みと「1件目から決める」
 *   8. iPhone の幅でタブが1列・選んだタブが見える・画面の横はみ出し 0
 * を確かめる。★架空データだけ。時間切れの 20秒・30秒は、試験の中だけ短くする。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_steady'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const YM = '2026-01';
const SHIFT_STAFF = [{ id: 'sK01', name: '見本 一郎', mainDivision: '施設' }, { id: 'sK02', name: '見本 二美', mainDivision: '訪問' }, { id: 'sK03', name: '見本 三太', mainDivision: '通所' }];
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const gate = () => { const g = {}; g.p = new Promise((ok) => { g.open = ok; }); return g; };
const until = async (f, ms = 8000) => { const e = Date.now() + ms; while (Date.now() < e) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

/* w: { month, gets, puts, pulls, pull（門）, mode: { 関数名: ['hang' | 'cut' | null, …] } } */
function world() {
  const m = FX.monthOf(YM), cells = {};
  m.schedule.forEach((r) => { (cells[r.staff_id] = cells[r.staff_id] || {})[+r.work_date.slice(8)] = r.kind === 'paid' ? '有' : '9-18'; });
  return { month: m, cells, calls: {}, pull: null, mode: {}, afterPut: null };
}
async function open(browser, base, w, tab, o) {
  const ctx = await browser.newContext({ viewport: (o && o.vp) || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.addInitScript((s) => {
    for (const k in s) if (localStorage.getItem(k) == null) localStorage.setItem(k, s[k]);
  }, Object.assign({}, FX.storage, { kintai_tab: tab, kintai_ym: YM }));
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  await ctx.route(/\/rest\/v1\/rpc\/(shift_pull|kintai_month_get|kintai_month_rev|kintai_schedule_put|kintai_day_put)/, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) }).catch(() => {});
    const name = req.url().match(/rpc\/([a-z_]+)/)[1], p = JSON.parse(req.postData() || '{}');
    if (name === 'kintai_month_get' && p.p_ym !== YM) return json(FX.monthOf(p.p_ym));
    w.calls[name] = (w.calls[name] || 0) + 1;
    const md = (w.mode[name] || []).shift() || w.mode['*'];
    if (md === 'hang') return;   /* 返事をしない */
    if (md === 'cut') return route.abort('connectionfailed');
    if (name === 'shift_pull') {
      if (w.pullHang) return;
      if (w.pull) await w.pull.p;
      return json({ ok: true, entries: { staff: { data: SHIFT_STAFF, rev: 1 }, symbols: { data: [], rev: 1 }, settings: { data: {}, rev: 1 }, ['sched:' + YM + ':plan']: { data: { cells: w.cells, subCells: {}, meta: { locked: true } }, rev: 1 } } });
    }
    if (name === 'kintai_month_rev') return json('r' + (w.rev || 1));
    if (name === 'kintai_schedule_put') { if (w.afterPut) w.afterPut(w); return json({ ok: true, count: 1, skipped: 0 }); }
    if (name === 'kintai_day_put') { w.day = p; return json({ ok: true, rev: 1 }); }
    return json(w.month);
  });
  const page = await ctx.newPage(), errs = [];
  await page.clock.setFixedTime(FIXED_TIME);
  await page.addInitScript(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms === 20000 || ms === 30000 ? 900 : ms === 25000 ? 1500 : ms === 5000 ? 700 : ms, ...a); });   /* 時計の偽物の後に入れる */
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(base + '/kintai.html');
  if (!o || !o.noWait) await ready(page);
  return { ctx, page, errs };
}
const syncTx = (page) => page.textContent('#g-sync');
const ready = (page) => page.waitForFunction(() => /^読み込みました/.test(document.getElementById('g-sync').textContent), null, { timeout: 20000 });
const poke = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
/* 取り込みで 1/20 の予定が1つ増える（描き直されたかの目印） */
const add20 = (w) => { if (!w.month.schedule.some((r) => r.work_date === '2026-01-20' && r.staff_id === 'sK01')) { const r = w.month.schedule.find((x) => x.staff_id === 'sK01' && x.kind !== 'paid'); w.month.schedule.push(JSON.parse(JSON.stringify(r).split(r.work_date).join('2026-01-20'))); } };

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1・2・3. シフトの取り込みは裏で —');
  {
    const w = world(); w.pull = gate(); w.afterPut = add20;
    w.month.schedule = w.month.schedule.filter((r) => r.work_date !== '2026-01-20');
    const { ctx, page, errs } = await open(browser, server.url, w, 'shift', { noWait: true });
    t('シフトの読み口が返る前に、職員の名前が出る', await until(async () => /見本 一郎/.test(await page.textContent('#g-main'))));
    t('右上は「シフトを取り込んでいます…」', (await syncTx(page)) === 'シフトを取り込んでいます…', await syncTx(page));
    await page.click('[data-tab="review"]');
    t('取り込みの間もタブを移れる', /要確認/.test(await page.textContent('#g-main')));
    /* 2. 途中で「読み直す」 */
    const g1 = w.pull, p1 = w.calls.shift_pull; w.pull = gate();
    await page.click('#g-reload');
    t('読み直すと、取り込みもやり直す', await until(() => w.calls.shift_pull === p1 + 1), w.calls);
    g1.open(); await page.waitForTimeout(300);
    t('古い取り込みの答えは捨てる（予定を送らない）', !w.calls.kintai_schedule_put, w.calls);
    /* 3. 窓を開いたまま取り込みが終わる */
    await page.click('#g-main [data-act="edit"]'); await page.waitForSelector('#g-dlg[open]');
    await page.fill('#e-reason', '書きかけの理由');
    const g0 = w.calls.kintai_month_get; w.pull.open();
    t('取り込みは終わる', await until(() => w.calls.kintai_schedule_put >= 1));
    await page.waitForTimeout(1500);
    t('窓を開いている間は読み直さず、書きかけも残る', w.calls.kintai_month_get === g0 && (await page.inputValue('#e-reason')) === '書きかけの理由', w.calls);
    page.once('dialog', (d) => d.accept());
    await page.click('[data-act="dlg-close"]'); await ready(page);
    t('閉じると読み直して終わりの文が出る', w.calls.kintai_month_get === g0 + 1);
    await page.click('[data-tab="day"]'); await page.selectOption('#g-date', '2026-01-20').catch(() => {});
    t('取り込んだ予定（1/20）が画面に入っている', /見本 一郎/.test(await page.textContent('#g-main table')), (await page.textContent('#g-main')).slice(0, 300));
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  {
    const w = world(); w.pull = gate(); w.month.punches = []; w.month.schedule = [];
    const { ctx, page } = await open(browser, server.url, w, 'close', { noWait: true });
    await page.waitForSelector('#g-main [data-act="csv-sum"], #g-main [data-act="csv"], #g-main button');
    const b = await page.$$eval('#g-main button', (x) => x.map((e) => e.getAttribute('data-act')).filter(Boolean));
    const csv = b.find((x) => /csv/.test(x)); let msg = ''; page.on('dialog', (d) => { msg = d.message(); d.accept(); });
    if (csv) await page.click('#g-main [data-act="' + csv + '"]');
    t('取り込みの間は書き出さず知らせる', /読み込みが終わってから/.test(msg), [csv, msg]);
    const tip = async (sel) => { await page.click(sel); return /シフトを取り込んでいます/.test(await page.textContent('body')) && (await page.isVisible('.toast')); };
    let dl = 0; page.on('download', () => { dl++; });
    await page.click('#g-main [data-act="kff"][data-k="daily"]'); await page.waitForTimeout(300);
    t('freee と同じ形の書き出しも止める', dl === 0, dl);
    await page.click('[data-tab="shift"]'); t('シフト表の CSV も止める', (await tip('[data-act="kl-csv"]')) && dl === 0, dl);
    /* 取り込みは済んだが、読み直しが切れ続ける間も書き出さない */
    w.mode.kintai_month_get = ['cut', 'cut', 'cut', 'cut']; const g = w.calls.kintai_month_get; w.pull.open();
    await until(() => w.calls.kintai_month_get >= g + 2);
    await page.click('[data-act="kl-csv"]'); await page.waitForTimeout(300);
    t('取り込みの後の読み直しが切れている間も止める', dl === 0, dl);
    await ready(page);
    t('自動でやり直して読み終わる', w.calls.kintai_month_get >= g + 5, [g, w.calls]);
    await page.click('[data-act="kl-csv"]'); t('読み終わると書き出せる', await until(() => dl === 1), dl);
    await ctx.close();
  }
  {
    const w = world(); w.pullHang = true;
    const { ctx, page, errs } = await open(browser, server.url, w, 'home', { noWait: true }); await ready(page);
    t('シフトの読み口が固まっても終わり、帯で知らせる', /シフトを読めませんでした/.test(await page.textContent('#g-main')));
    const g = w.calls.kintai_month_rev || 0; await poke(page);
    t('その後も打刻の自動の読み直しは動く', await until(() => (w.calls.kintai_month_rev || 0) > g), w.calls);
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 4・5. 通信が固まる・切れる —');
  {
    const w = world(); w.mode.kintai_month_get = ['hang'];
    const { ctx, page, errs } = await open(browser, server.url, w, 'day', { noWait: true }); await ready(page);
    t('初めの読み込みが固まっても、1回やり直して出る', /見本/.test(await page.textContent('#g-main')));
    w.mode.kintai_month_get = ['cut']; await page.click('#g-reload'); await page.waitForTimeout(1200); await ready(page);
    t('通信が切れても、1回やり直して出る', /見本/.test(await page.textContent('#g-main')));
    await page.click('[data-tab="review"]'); await page.click('#g-main [data-act="edit"]'); await page.waitForSelector('#g-dlg[open]');
    await page.fill('#e-reason', '見本の理由');
    if (await page.$('#e-mark')) { const v = await page.$$eval('#e-mark option', (x) => x.map((e) => e.value).filter(Boolean)); if (v.length) await page.selectOption('#e-mark', v.includes('absent') ? 'absent' : v[0]); }
    else await page.evaluate(() => { const r = document.querySelector('#g-dlg input[value="absent"]'); if (r) r.click(); });
    w.mode.kintai_day_put = ['hang']; await page.click('[data-act="dlg-save"]');
    t('書く口が固まったら、窓を残して「保存できている場合もあります」', await until(async () => /保存できている場合もあります/.test(await page.textContent('#e-msg').catch(() => ''))), await page.textContent('#e-msg').catch(() => 'なし'));
    t('自動では送り直さない', w.calls.kintai_day_put === 1, w.calls);
    t('保存のボタンはまた押せる', await page.isEnabled('[data-act="dlg-save"]'));
    await page.click('[data-act="dlg-save"]');
    t('もう一度押すと保存できて窓が閉じる', await until(async () => !(await page.$('#g-dlg[open]'))) && w.calls.kintai_day_put === 2, w.calls);
    await ready(page);
    /* 5 */
    await page.click('[data-tab="grid"]'); await page.waitForTimeout(500);
    w.mode['*'] = 'cut'; await poke(page); await page.waitForTimeout(300);
    t('1回だけの失敗では帯を出さない', !(await page.$('#g-main .band.ng')));
    await poke(page);
    t('2回続けて読めないと、いつ読んだものかを帯で知らせる', await until(async () => /09:00 に読んだもの/.test(await page.textContent('#g-main'))), (await page.textContent('#g-main')).slice(0, 200));
    await page.screenshot({ path: path.join(OUT, 'stale.png') });
    delete w.mode['*']; await poke(page);
    t('つながると帯が消える', await until(async () => !/に読んだもの/.test(await page.textContent('#g-main'))));
    w.mode['*'] = 'hang'; await poke(page); await page.waitForTimeout(1200); await poke(page); await page.waitForTimeout(1200);
    t('固まって返事が無い時も同じ帯を出す', /に読んだもの/.test(await page.textContent('#g-main')));
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 6. 表の位置 —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'grid', { vp: { width: 900, height: 700 } });
    await page.waitForTimeout(500);
    const at = await page.evaluate(() => { const e = document.querySelector('#g-main .tw'); e.scrollLeft = 260; return e.scrollLeft; });
    await page.click('#g-reload'); await page.waitForTimeout(300); await ready(page);
    const af = await page.evaluate(() => document.querySelector('#g-main .tw').scrollLeft);
    t('読み直した後も月の一覧の横の位置が同じ', at > 0 && at === af, [at, af]);
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 7. 要確認の種類の絞り込み —');
  {
    const w = world(), sc = w.month.schedule.find((r) => r.staff_id === 'sK02' && r.kind !== 'paid' && r.work_date > '2026-01-06');
    const pu = (n, kind, hm) => ({ id: 'pz' + n, staff_id: 'sK02', kind, at: sc.work_date + 'T' + hm + ':00+09:00', recv_at: sc.work_date + 'T' + hm + ':00+09:00', source: 'tablet', voided_at: null });
    w.month.punches = (w.month.punches || []).concat([pu(1, 'in', '08:58'), pu(2, 'out', '19:40')]);
    const { ctx, page, errs } = await open(browser, server.url, w, 'review');
    const rows = () => page.locator('#g-main tbody tr').count(), all = await rows();
    const chips = await page.$$eval('[data-act="rvf"]', (x) => x.map((e) => e.textContent));
    t('種類ごとの件数の札（ある種類だけ）', /^全部 /.test(chips[0]) && chips.some((c) => /^早出・残業 1$/.test(c)) && chips.some((c) => /^打刻の漏れ/.test(c)), chips);
    await page.click('[data-act="rvf"][data-f="ot"]');
    t('押すとその種類だけになる', (await rows()) === 1 && /残業/.test(await page.textContent('#g-main tbody')), [all, await rows()]);
    await page.screenshot({ path: path.join(OUT, 'review_filter.png') });
    await page.click('[data-act="rvd-start"]'); await page.waitForSelector('#g-dlg[open]');
    t('「1件目から決める」は絞った中だけ', /1 ／ 1 件目/.test(await page.textContent('#g-dlg')) && /二美/.test(await page.textContent('#g-dlg')));
    await page.click('[data-act="dlg-close"]');
    w.month.days = (w.month.days || []).concat([{ staff_id: 'sK02', work_date: sc.work_date, overtime_ok: true, rev: 1 }]);
    await page.click('#g-reload'); await page.waitForTimeout(300); await ready(page);
    t('その種類が無くなると「全部」へ戻る', (await page.getAttribute('[data-act="rvf"][data-f=""]', 'aria-pressed')) === 'true' && (await rows()) === all - 1, [all, await rows()]);
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 8. iPhone の幅 —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'close', { vp: { width: 390, height: 844 } });
    const m = await page.evaluate(() => { const b = document.querySelector('#g-app > .tabs'), s = b.querySelector('[aria-selected="true"]').getBoundingClientRect(); return { h: b.offsetHeight, l: s.left, r: s.right, w: document.documentElement.scrollWidth }; });
    t('タブは1列・選んだタブが見える・横はみ出し 0', m.h < 70 && m.l >= 0 && m.r <= 390 && m.w === 390, m);
    await page.screenshot({ path: path.join(OUT, 'sp.png') });
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
} finally { await browser.close(); server.close && server.close(); }
console.log('\n結果: ' + pass + ' 合格 / ' + fail + ' 不合格');
process.exit(fail ? 1 : 0);
