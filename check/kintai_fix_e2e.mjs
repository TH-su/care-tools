/* check/kintai_fix_e2e.mjs — 勤怠管理の「要確認の案」「指示を先に入れる」「直しの件数と締めの日数」の通し試験（本人指示 2027-01-02）
 *   node check/kintai_fix_e2e.mjs（check/ で npm install 済みか NODE_PATH に playwright）
 * 偽のデータベース（保存した中身を持つ）と本物の Chromium で確かめる。★架空データだけ（見本 甲一・二美・三太）。今日は 2026-01-14 09:00。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..'), OUT = ensureDir(path.join(HERE, 'out', 'kintai_fix'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };
const YM = '2026-01', cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const iso = (d, hm) => new Date(d + 'T' + hm + ':00+09:00').toISOString();
let pid = 0;
const P = (sid, kind, d, hm) => ({ id: 'fx' + (++pid), staff_id: sid, kind, at: iso(d, hm), client_at: null, source: 'tablet', created_at: iso(d, hm), voided_at: null });
/* 一郎: 1/5 残業40分・1/6 早出40分と残業30分・1/7 退勤なし・1/8 残業3時間・1/13 残業40分（申請あり）。二美: 1/5 打刻なし。ほかは1日4時間で帰った形を避け、予定どおり */
function world(o) {
  const m = FX.monthOf(YM);
  m.schedule = m.schedule.filter((r) => r.kind === 'work' && ((r.staff_id === 'sK01' && ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-13', '2026-01-20'].includes(r.work_date)) || (r.staff_id === 'sK02' && ['2026-01-05', '2026-01-14'].includes(r.work_date))));
  m.schedule.filter((r) => r.work_date === '2026-01-14').forEach((r) => { r.start_at = iso('2026-01-14', '08:00'); r.end_at = iso('2026-01-14', '17:00'); });
  m.absences = []; m.leave_uses = []; m.settings = { config: { earlyAlertMin: 35, overtimeAlertMin: 25 }, rev: 3 };
  m.punches = [P('sK01', 'in', '2026-01-05', '09:00'), P('sK01', 'out', '2026-01-05', '18:40'), P('sK01', 'in', '2026-01-06', '08:20'), P('sK01', 'out', '2026-01-06', '18:30'), P('sK01', 'in', '2026-01-07', '09:00'),
    P('sK01', 'in', '2026-01-08', '09:00'), P('sK01', 'out', '2026-01-08', '21:00'), P('sK01', 'in', '2026-01-13', '09:00'), P('sK01', 'out', '2026-01-13', '18:40')];
  return Object.assign({ m, calls: [], reqs: [{ id: 'r1', staff_id: 'sK01', name: '見本 甲一', staff_active: true, kind: 'overtime', work_date: '2026-01-13', ym: YM, body: { ot_until: iso('2026-01-13', '18:30') }, reason: '見本の会議', status: 'pending', rev: 1, created_at: iso('2026-01-13', '18:45') }], edits: [], reqFail: false, conflict: false }, o || {});
}
async function open(browser, base, w, tab, vp) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.addInitScript((s) => { for (const k in s) if (localStorage.getItem(k) == null) localStorage.setItem(k, s[k]); }, Object.assign({}, FX.storage, { kintai_tab: tab, kintai_ym: YM }));
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  await ctx.route(/\/rest\/v1\/rpc\/kintai_(month_get|day_put|punch_add|requests_list|requests_decide|edits_get)/, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = req.url().match(/rpc\/([a-z_]+)/)[1], p = JSON.parse(req.postData() || '{}');
    const json = (v, st) => route.fulfill({ status: st || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) }).catch(() => {});
    w.calls.push({ name, p });
    if (name === 'kintai_month_get') {
      if (p.p_ym === YM) return json(w.m);
      const q = FX.monthOf(p.p_ym); q.month = { history: [{ action: 'lock', at: '2026-01-06T01:00:00Z' }] }; return json(q);
    }
    if (name === 'kintai_requests_list') return w.reqFail ? json({ message: 'x', code: 'XX000' }, 500) : json({ ok: true, rows: w.reqs.filter((r) => r.status === 'pending'), pending: w.reqs.filter((r) => r.status === 'pending').length, month_confirmed: 0, active_staff: 3 });
    if (name === 'kintai_edits_get') return json({ ok: true, edits: p.p_ym === YM ? w.edits : [{ id: 1, staff_id: 'sK01', work_date: '2025-12-05', action: 'day_put', reason: '見本', before: null, after: { ot_ng: 'x' } }, { id: 2, staff_id: 'sK01', work_date: '2025-12-05', action: 'day_put', reason: '見本', before: null, after: { ot_ng: 'x' } }, { id: 3, staff_id: 'sK01', work_date: '2025-12-08', action: 'sched_set', reason: '見本', before: null, after: {} }] });
    const row = (sid, d) => w.m.days.find((x) => x.staff_id === sid && x.work_date === d);
    const put = (sid, d, patch, reason) => { let r = row(sid, d); if (!r) { r = { staff_id: sid, work_date: d, rev: 0 }; w.m.days.push(r); } const b = { ...r }; Object.assign(r, patch); r.rev++; w.edits.push({ id: 100 + w.edits.length, staff_id: sid, work_date: d, at: iso('2026-01-14', '09:00'), action: 'day_put', reason, before: b, after: { ...r } }); return r.rev; };
    if (name === 'kintai_day_put') {
      const r = row(p.p_staff_id, p.p_date);
      if (w.conflict || (r ? r.rev : 0) !== p.p_rev) { w.conflict = false; return json({ ok: false, error: 'conflict' }); }
      return json({ ok: true, rev: put(p.p_staff_id, p.p_date, p.p_patch, p.p_reason) });
    }
    if (name === 'kintai_punch_add') { const d = p.p_at.slice(0, 10), x = Object.assign(P(p.p_staff_id, p.p_kind, d, '00:00'), { at: new Date(p.p_at).toISOString(), source: 'office' }); w.m.punches.push(x); w.edits.push({ id: 100 + w.edits.length, staff_id: p.p_staff_id, work_date: d, at: iso('2026-01-14', '09:00'), action: 'punch_add', reason: p.p_reason, before: null, after: x }); return json({ ok: true }); }
    const q = w.reqs.find((x) => x.id === p.p_id); q.status = 'approved'; put(q.staff_id, q.work_date, { ot_until: q.body.ot_until }, '申請から: ' + q.reason);
    return json({ ok: true, applied: {} });
  });
  const page = await ctx.newPage(), errs = [];
  await page.clock.setFixedTime(FIXED_TIME);
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(base + '/kintai.html');
  await page.waitForFunction(() => /^読み込みました/.test(document.getElementById('g-sync').textContent), null, { timeout: 20000 });
  return { ctx, page, errs };
}
const until = async (f, ms = 6000) => { const e = Date.now() + ms; while (Date.now() < e) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
const btn = (d) => '[data-act="fx-go"][data-date="' + d + '"]';
const rows = (page) => page.evaluate(() => { const o = {}; document.querySelectorAll('#g-main tbody tr').forEach((tr) => { const e = tr.querySelector('[data-act="edit"]'), c = tr.querySelector('.fx-c'); if (e && c) o[e.getAttribute('data-date') + e.getAttribute('data-sid')] = c.textContent; }); return o; });
const writes = (w) => w.calls.filter((c) => /day_put|punch_add|decide/.test(c.name));

const server = await startServer(ROOT), browser = await chromium.launch();
try {
  console.log('\n— 要確認の案 —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'review');
    await page.waitForSelector(btn('2026-01-05'));
    const r = await rows(page);
    t('残業だけ・早出と残業・退勤なし・申請ありに案が出る', /残業 40分は認めない（18:00 まで数える）/.test(r['2026-01-05sK01']) && /早出 40分は認めない（09:00 から数える）・残業 30分は認めない/.test(r['2026-01-06sK01']) && /退勤 18:00（予定の時刻）を足す/.test(r['2026-01-07sK01']) && /申請を承認する: 残業 18:30 まで/.test(r['2026-01-13sK01']), r);
    t('3時間の残業には案を出さない・打刻の無い日は「予定を直す」', r['2026-01-08sK01'] === '' && r['2026-01-05sK02'] === '予定を直す', r);
    t('開いただけでは何も保存しない', writes(w).length === 0);
    await page.screenshot({ path: path.join(OUT, 'review.png'), fullPage: true });
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);   /* 有給・36協定のための月分の読み込みが済むまで待つ */
    const loads = w.calls.filter((c) => c.name === 'kintai_month_get' && c.p.p_ym === YM).length;
    await page.locator(btn('2026-01-05')).dblclick();
    await until(() => page.evaluate(() => !document.querySelector('[data-act="fx-go"][data-date="2026-01-05"]')));
    await page.waitForTimeout(300);
    const d1 = writes(w);
    t('2回続けて押しても1件だけ・日の行の口へ理由つきで送る', d1.length === 1 && d1[0].name === 'kintai_day_put' && JSON.stringify(d1[0].p.p_patch) === '{"ot_ng":"指示・申請が無い"}' && d1[0].p.p_rev === 0 && /^案のとおり/.test(d1[0].p.p_reason), d1);
    const after = { n: w.calls.filter((c) => c.name === 'kintai_month_get' && c.p.p_ym === YM).length, f: await page.evaluate(() => document.activeElement.getAttribute('data-date')) };
    t('月を丸ごと読み直さずに次へ進める・次の案に合わせる', after.n === loads && after.f !== '2026-01-05', { loads, after, c: w.calls.map((c) => c.name + (c.p.p_ym || '')) });
    await page.click('[data-act="fx-undo"]');
    await page.waitForSelector(btn('2026-01-05'));
    t('「元に戻す」で要確認へ戻る', writes(w).length === 2 && writes(w)[1].p.p_rev === 1 && writes(w)[1].p.p_patch.ot_ng === null, writes(w)[1]);
    t('PC の幅で「直す」まで横に送らずに見える', await page.evaluate(() => { const w = document.querySelector('#g-main td.fx-c').closest('.tw'); return w.scrollWidth <= w.clientWidth + 1; }));
    await page.waitForTimeout(750);
    await page.focus(btn('2026-01-05')); await page.keyboard.press('Enter');
    t('キーで押すと、次の案のボタンへ移る', await until(() => page.evaluate(() => document.activeElement.getAttribute('data-date') === '2026-01-06')));
    await page.click('[data-act="fx-undo"]'); await page.waitForSelector(btn('2026-01-05'));
    w.calls = w.calls.filter((c) => c.name !== 'kintai_day_put' || c.p.p_rev < 2);   /* 下の数えを変えないよう、この往復の2件を外す */
    await page.waitForTimeout(750);
    await page.click(btn('2026-01-07'));
    await until(() => page.evaluate(() => !document.querySelector('[data-act="fx-go"][data-date="2026-01-07"]')));
    t('退勤の案: 事務所が足す打刻の口へ予定の終わりの時刻で送る', writes(w)[2].name === 'kintai_punch_add' && writes(w)[2].p.p_kind === 'out' && writes(w)[2].p.p_at === '2026-01-07T18:00:00+09:00', writes(w)[2]);
    await page.waitForSelector(btn('2026-01-13')); await page.waitForTimeout(750);
    await page.click(btn('2026-01-13'));
    await until(() => page.evaluate(() => !document.querySelector('[data-act="fx-go"][data-date="2026-01-13"]')));
    t('申請の案: 申請の承認の口へ送り、要確認から消える', writes(w)[3].name === 'kintai_requests_decide' && writes(w)[3].p.p_approve === true && w.reqs[0].status === 'approved', writes(w)[3]);
    await page.waitForSelector(btn('2026-01-06')); await page.waitForTimeout(750);
    w.conflict = true;
    await page.click(btn('2026-01-06'));
    await until(() => w.calls.filter((c) => c.name === 'kintai_day_put').length === 3);
    t('ほかの人が先に直していた時は保存せず、読み直して案を出し直す', await until(() => page.evaluate(() => { const b = document.querySelector('[data-act="fx-go"][data-date="2026-01-06"]'); return !!b && !b.disabled; })) && !w.m.days.some((x) => x.work_date === '2026-01-06'));
    const ls = await page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter((k) => /fx|fix/i.test(k)));
    t('端末に残す物は増えない・画面のエラー 0', ls.length === 0 && errs.length === 0, { ls, errs });
    await page.emulateMedia({ media: 'print' });
    t('案の列と箱は紙に出さない', await page.evaluate(() => [...document.querySelectorAll('.fx-c,#k-fx')].every((e) => getComputedStyle(e).display === 'none')));
    await ctx.close();
  }
  {
    const w = world({ reqFail: true }), { ctx, page } = await open(browser, server.url, w, 'review');
    await until(() => page.evaluate(() => /申請を読めないため/.test((document.getElementById('k-fx') || {}).textContent || '')));
    t('申請を読めない時は案を出さず、その旨を出す', await page.evaluate(() => /申請を読めないため、案を出していません/.test(document.getElementById('k-fx').textContent) && !document.querySelector('[data-act="fx-go"]')));
    await ctx.close();
  }
  console.log('\n— 指示を先に入れる —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'review');
    await page.click('[data-act="fx-inst"]');
    await page.selectOption('#fi-sid', 'sK01'); await page.fill('#fi-date', '2026-01-20'); await page.dispatchEvent('#fi-date', 'change');
    t('その日の予定を出す', (await page.textContent('#fi-now')) === '予定 09:00〜18:00', await page.textContent('#fi-now'));
    await page.fill('#fi-ot', '19:30'); await page.click('[data-act="fx-inst-save"]');
    t('指示の内容が無い時は止める', /指示の内容/.test(await page.textContent('#e-msg')) && writes(w).length === 0);
    await page.fill('#e-reason', '見本の会議'); await page.screenshot({ path: path.join(OUT, 'inst.png') });
    await page.click('[data-act="fx-inst-save"]');
    await until(() => writes(w).length === 1);
    t('先の日の「この時刻まで認める」を日の行へ入れる', JSON.stringify(writes(w)[0].p.p_patch) === '{"ot_until":"2026-01-20T19:30:00+09:00"}' && writes(w)[0].p.p_reason === '指示のあった残業・早出: 見本の会議', writes(w)[0]);
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 直しの件数と締めの日数 —');
  {
    const w = world(); w.edits = [{ id: 9, staff_id: 'sK01', work_date: '2026-01-05', action: 'day_put', reason: '見本', before: null, after: { ot_ng: 'x' } }, { id: 10, staff_id: 'sK01', work_date: '2026-01-06', action: 'day_put', reason: '案のとおり: 見本', before: null, after: { ot_ng: 'x' } }];
    const { ctx, page, errs } = await open(browser, server.url, w, 'close');
    await page.waitForSelector('#k-fxst table');
    const r = await page.evaluate(() => [...document.querySelectorAll('#k-fxst tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent).join('|')));
    t('前の月分と並べる・案のとおりは分ける・差を出す', r[0] === '残業の判断|2|1|−1|0|1' && r[1] === '予定の直し|1|0|−1|0|0' && r[2] === '合計|3|1|−2|0|1', r);
    t('締めの日数: 前の月分は6日・この月分はまだ', r[3] === '2025年12月分|6日|6日|0回' && r[4] === '2026年1月分|—|—|0回', r);
    t('氏名を出さない・紙に出さない', await page.evaluate(() => { const e = document.getElementById('k-fxst'); return !/見本/.test(e.textContent) && e.classList.contains('no-print'); }));
    await page.locator('#k-fxst').screenshot({ path: path.join(OUT, 'stats.png') });
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— ホームの30分たっても打刻が無い人 —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'home');
    await page.waitForSelector('#k-np30 [data-act="edit"]');
    await page.screenshot({ path: path.join(OUT, 'home.png') });
    await page.click('#k-np30 [data-act="sched-open"]');
    t('「予定を直す」でその人・その日の窓が開く', await page.evaluate(() => document.getElementById('sc-sid').value === 'sK02' && document.getElementById('sc-from').value === '2026-01-14'));
    await page.click('#g-dlg [data-act="dlg-close"]'); await page.click('#k-np30 [data-act="edit"]');
    t('「打刻・欠勤を入れる」でその人・その日の窓が開く', /見本 乙二 さん/.test(await page.textContent('#g-dlg')) && /1\/14/.test(await page.textContent('#g-dlg')));
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— iPhone の幅 —');
  for (const tab of ['review', 'close', 'home']) {
    const { ctx, page } = await open(browser, server.url, world(), tab, { width: 390, height: 844 });
    await page.waitForSelector(tab === 'review' ? btn('2026-01-05') : tab === 'close' ? '#k-fxst table' : '#k-np30');
    t(tab + ': 横はみ出し 0', (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);
    await ctx.close();
  }
} finally { await browser.close(); server.close && server.close(); }
console.log('\n結果: ' + pass + ' 合格 / ' + fail + ' 不合格');
process.exit(fail ? 1 : 0);
