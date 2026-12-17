/* check/kintai_sched_hist_e2e.mjs — 勤怠管理の「シフトの読み込みで変わった予定」の帯とカード（kintai-sched-hist.js・care-backend 統合 0229・本人指示 2026-12-17）の通し試験と撮影
 *   node check/kintai_sched_hist_e2e.mjs（check/ で npm install 済みか NODE_PATH に playwright。run-all には入れない）
 * 偽のデータベース（check/fixtures/kintai.mjs ＋ 読む口 kintai_sched_hist_get・見た印の口 kintai_sched_hist_seen_put の偽物）で本物の Chromium を開き、
 *   1. 見た印（seen_id）より新しい記録を数えて帯を出す（初めての取り込みの回は数えない・自動の反映の回は数える・シフトを読めなかった回も同じ）
 *   2. ［変わった予定を見る］で「締めと出力」のカードへ移り、開いている月分の見た印を送って帯を消す（「新」の札は読み直すまで残る・読み直すと見た印がサーバーから戻る）。
 *      見た印は月分ごと（1月分で見ても、id の小さい2月分の変わりは2月分で帯に出る）
 *   3. カード: 回ごと・新しい順・直しの履歴の前・短くなった日のメモ・有休で埋めた日のメモ・初めての取り込みは閉じた details・記号の < > は文字のまま・紙に出ない・幅390 で横はみ出し 0
 *   4. 月の途中で職員を足した回（前の記録がある）はまとめずに帯に数える・締め日が15日の月分で1回の読み込みが暦の月ごとの2つの回に分かれても両方まとめ、帯は出さない
 *   5. 同じ月分の読み直し（読み直す）でも読み直し、読んでいる間の読み直しで二重に出さない・入力の欄に触れている間は描き直さない
 *   6. 読む口が無い・断られた・崩れた答え・見た印を送れない（通信の失敗・ok でない答え）時も画面は止まらない（エラー 0・ok でない答えは su-errors に残す）
 *   7. 読み直しの答えを待つ間に［変わった予定を見る］を押しても、送る前の古い答えで帯が戻らない
 * を確かめ、check/out/kintai_sched_hist/ に絵を残す。★架空データだけ（見本の3名・example.invalid）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_sched_hist'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const YM = '2026-01';
const iso = (d, hm, add) => { const [h, m] = hm.split(':').map(Number); return new Date(Date.parse(d + 'T00:00:00Z') + (add ? 86400000 : 0) + (h * 60 + m) * 60000 - 9 * 3600000).toISOString().replace('.000Z', '+00:00'); };
const W = (d, s, e, br, sym) => ({ seq: 0, kind: 'work', symbol: sym || '早', start_at: iso(d, s), end_at: iso(d, e), break_min: br, paid_min: 0, office: 'facility' });
const P = (min) => ({ seq: 1, kind: 'paid', symbol: '有', paid_min: min, break_min: 0, start_at: null, end_at: null, office: null });
const OLD = '2026-01-02T01:00:00.123456+00:00', MID = '2026-01-10T02:00:00+00:00', NEW = '2026-01-13T23:30:00+00:00';
const day = (i) => '2026-01-' + String(i).padStart(2, '0');

/* 記録の見本: 初めての取り込み（24件・id 1〜24）・事務所の読み込み（id 100〜102）・自動の反映（id 110） */
function histRows() {
  const rows = [];
  for (let i = 1; i <= 24; i++) rows.push({ id: i, at: OLD, by: 'auto', staff_id: ['sK01', 'sK02', 'sK03'][i % 3], work_date: day(i), before: [], after: [W(day(i), '07:00', '16:00', 60)] });
  rows.push({ id: 100, at: MID, by: 'office@example.invalid', staff_id: 'sK01', work_date: '2026-01-13', before: [W('2026-01-13', '07:00', '16:00', 60)], after: [W('2026-01-13', '07:00', '12:00', 0)] });
  rows.push({ id: 101, at: MID, by: 'office@example.invalid', staff_id: 'sK03', work_date: '2026-01-13', before: [W('2026-01-13', '07:00', '16:00', 60)], after: [W('2026-01-13', '07:00', '12:00', 0), P(240)] });
  rows.push({ id: 102, at: MID, by: 'office@example.invalid', staff_id: 'sK02', work_date: '2026-01-14', before: [], after: [{ seq: 0, kind: 'night', symbol: '<b>夜</b>', start_at: iso('2026-01-14', '21:00'), end_at: iso('2026-01-14', '07:00', true), break_min: 120, paid_min: 0, office: 'facility' }] });
  rows.push({ id: 110, at: NEW, by: 'auto', staff_id: 'sK02', work_date: '2026-01-20', before: [W('2026-01-20', '09:00', '18:00', 60, '日')], after: [W('2026-01-20', '09:00', '18:00', 60, '遅')] });
  return rows.reverse();
}
/* 2月分の記録: id は1月分の最大（110）より小さい自動の反映の1件（見た印が月分ごとでないと隠れる） */
function febRows() {
  return [{ id: 50, at: NEW, by: 'auto', staff_id: 'sK01', work_date: '2026-02-05', before: [W('2026-02-05', '07:00', '16:00', 60)], after: [W('2026-02-05', '07:00', '16:00', 60, '日')] }];
}
/* 締め日が15日の月分: 1回の読み込みが暦の月ごとに2つの回（12/16〜31 と 1/1〜15・時刻は2秒違い）に分かれる。2人分 */
function splitRows() {
  const rows = [];
  let id = 1;
  const T1 = '2026-01-02T01:00:00+00:00', T2 = '2026-01-02T01:00:02+00:00';
  for (const sid of ['sK01', 'sK02']) {
    for (let i = 16; i <= 31; i++) { const d = '2025-12-' + i; rows.push({ id: id++, at: T1, by: 'auto', staff_id: sid, work_date: d, before: [], after: [W(d, '07:00', '16:00', 60)] }); }
    for (let i = 1; i <= 15; i++) { const d = day(i); rows.push({ id: id++, at: T2, by: 'auto', staff_id: sid, work_date: d, before: [], after: [W(d, '07:00', '16:00', 60)] }); }
  }
  return rows;
}
/* 月の途中で職員を足した回: 前の記録（1件）の後に、新しい職員の22日分が全部「予定なし→あり」 */
function midAddRows() {
  const rows = [{ id: 1, at: OLD, by: 'auto', staff_id: 'sK01', work_date: day(1), before: [], after: [W(day(1), '07:00', '16:00', 60)] }];
  for (let i = 1; i <= 22; i++) rows.push({ id: 10 + i, at: NEW, by: 'auto', staff_id: 'sK03', work_date: day(i), before: [], after: [W(day(i), '09:00', '18:00', 60, '日')] });
  return rows;
}

async function open(browser, base, o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: o.viewport || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.addInitScript((s) => { try { if (sessionStorage.getItem('__e2e_init')) return; sessionStorage.setItem('__e2e_init', '1'); for (const k in s) localStorage.setItem(k, s[k]); } catch (e) { /* 既定 */ } }, Object.assign({}, FX.storage, { kintai_tab: o.tab || 'home', kintai_ym: YM }));
  /* シフトの読み口（SUKv.callShift）は偽物にする: 確定済みの空のシフト（取り込みは通る）。failShift の時は今の材料のまま（読めない） */
  if (!o.failShift) await ctx.addInitScript((ym) => {
    let kv;
    Object.defineProperty(window, 'SUKv', { configurable: true, get() { return kv; }, set(v) {
      kv = v;
      if (v && typeof v === 'object') v.callShift = () => Promise.resolve({ ok: true, entries: { ['sched:' + ym + ':plan']: { data: { cells: {}, meta: { confirmedAt: ym + '-01T00:00:00+09:00' } } }, staff: { data: [] }, symbols: { data: [] }, settings: { data: {} } } });
    } });
  }, YM);
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  const st = { get: 0, put: [], putYm: [], inflight: 0, maxInflight: 0, seen: { '2026-01': o.seen || 0 } };   /* 見た印は月分ごと */
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  const json = (route, v, s) => route.fulfill({ status: s || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  await ctx.route('**/rest/v1/rpc/kintai_sched_hist_get', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    st.get++; st.inflight++; st.maxInflight = Math.max(st.maxInflight, st.inflight);
    try {
      let q0 = {}; try { q0 = JSON.parse(route.request().postData() || '{}'); } catch (e) { q0 = {}; }
      const seenAtAsk = st.seen[q0.p_ym] || 0;   /* 答えは聞かれた時点の見た印で作る（遅れて届く古い答えを真似る） */
      if (o.delay) await new Promise((r) => setTimeout(r, o.delay));
      if (o.mode === 'nodb') return await json(route, { code: 'PGRST202', message: 'not found', details: null, hint: null }, 404);
      if (o.mode === 'denied') return await json(route, { code: '42501', message: '勤怠の管理を許された事務所・管理者だけが使えます', details: null, hint: null }, 403);
      if (o.mode === 'bad') return await json(route, { ok: true, rows: [null, 1, { staff_id: 'sK01', work_date: 'x' }, { id: 'zz', staff_id: 'sK01', work_date: '2026-01-05', at: NEW, before: 'zz', after: [{ kind: 'zzz' }] }], more: 'x', seen_id: 'x' });
      let q = {}; try { q = JSON.parse(route.request().postData() || '{}'); } catch (e) { q = {}; }
      const rows = q.p_ym === '2026-02' ? febRows() : q.p_ym !== YM ? [] : o.mode === 'midadd' ? midAddRows() : o.mode === 'split' ? splitRows() : o.mode === 'firstonly' ? histRows().filter((r) => r.id < 100) : histRows();
      return await json(route, { ok: true, rows, more: false, seen_id: seenAtAsk });
    } finally { st.inflight--; }
  });
  await ctx.route('**/rest/v1/rpc/kintai_sched_hist_seen_put', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let p = {}; try { p = JSON.parse(route.request().postData() || '{}'); } catch (e) { p = {}; }
    st.put.push(p.p_id); st.putYm.push(p.p_ym);
    if (o.putFail) return json(route, { code: 'XX000', message: 'boom', details: null, hint: null }, 500);
    if (o.putNotOk) return json(route, { ok: false, error: 'noemail' });
    const cap = p.p_ym === '2026-02' ? 50 : p.p_ym === YM ? 110 : 0;   /* その月分の期間の記録の最大の id で切り詰める */
    st.seen[p.p_ym] = Math.max(st.seen[p.p_ym] || 0, Math.min(+p.p_id, cap));
    return json(route, { ok: true, seen_id: st.seen[p.p_ym] });
  });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(FIXED_TIME);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('dialog', (d) => d.accept());
  st.warn = [];
  page.on('console', (m) => { if (m.type() === 'warning' && /変わった予定の見た印/.test(m.text())) st.warn.push(m.text()); });
  await page.goto(base + '/kintai.html');
  return { ctx, page, errs, st };
}
const bandText = async (page) => (await page.locator('#g-main .band.no-print', { hasText: '件の予定が変わりました' }).count()) ? (await page.locator('#g-main .band.no-print', { hasText: '件の予定が変わりました' }).first().textContent()) : '';
const waitGets = async (page, st, n) => { for (let i = 0; i < 60 && st.get < n; i++) await page.waitForTimeout(100); await page.waitForTimeout(300); };

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1・2・3. 帯・見た印・カード —');
  {
    const { ctx, page, errs, st } = await open(browser, server.url);
    await page.waitForSelector('#g-main .band', { timeout: 20000 });
    await waitGets(page, st, 1);
    const band = await bandText(page);
    t('帯: 見た印 0 より新しい4件（初めての取り込みの24件は数えない・自動の反映の1件は数える）', /シフトを読み込み直したところ、4 件の予定が変わりました。/.test(band), band);
    await page.screenshot({ path: path.join(OUT, 'home_pc.png') });
    await page.click('[data-act="shh-go"]');
    await page.waitForSelector('#g-shist');
    t('締めと出力へ移った', (await page.getAttribute('.tabs button[data-tab="close"]', 'aria-selected')) === 'true');
    await page.waitForTimeout(300);
    t('見た印は、開いている月分（2026-01）の最大の id（110）で1回だけ送る', st.put.length === 1 && st.put[0] === 110 && st.putYm[0] === YM, { put: st.put, ym: st.putYm });
    t('押した後は帯が消える', (await bandText(page)) === '');
    const card = await page.textContent('#g-shist');
    t('カード: 3つの回（新しい順・自動の反映が先頭）', (card.match(/の読み込み（/g) || []).length === 3 && card.indexOf('シフトの自動の反映・1 件') < card.indexOf('office@example.invalid'), card.slice(0, 300));
    t('「新」の札は見ていなかった2つの回に付き、初めての取り込みには付かない（押した後も読み直すまで残る）', (await page.locator('#g-shist .tag', { hasText: '新' }).count()) === 2);
    t('短くなった日のメモ', card.indexOf('予定が短くなりました。早退・有休の分は有休や休暇を入れてください') >= 0);
    t('有休で埋めた日のメモ（short に数えない）', card.indexOf('早退の分は有休になっています') >= 0 && card.indexOf('短くなった日 1 件') >= 0);
    t('前・後の言い方', card.indexOf('早 7:00〜16:00（休憩60分）') >= 0 && card.indexOf('早 7:00〜12:00／有 有休 4時間') >= 0 && card.indexOf('21:00〜翌7:00（休憩120分）') >= 0);
    t('記号の中の < > は文字のまま（esc）', card.indexOf('<b>夜</b>') >= 0 && (await page.locator('#g-shist b', { hasText: '夜' }).count()) === 0);
    t('初めての取り込みの回は閉じた details', (await page.locator('#g-shist details').count()) === 1 && !(await page.locator('#g-shist details').evaluate((d) => d.open)));
    t('カードは直しの履歴のカードの前', await page.evaluate(() => { const a = document.getElementById('g-shist'), b = document.querySelector('.pr-edits-cd'); return !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); }));
    t('氏名は職員の表示名', card.indexOf('見本 一郎') >= 0);
    await page.screenshot({ path: path.join(OUT, 'close_pc.png'), fullPage: true });
    await page.emulateMedia({ media: 'print' });
    t('紙ではカードを出さない', !(await page.locator('#g-shist').isVisible()));
    await page.emulateMedia({ media: 'screen' });
    const n0 = st.get;
    await page.click('#g-reload');
    await waitGets(page, st, n0 + 1);
    t('同じ月分の読み直し（読み直す）でも読み直す', st.get === n0 + 1, st.get - n0);
    t('読み直すと見た印がサーバーから戻り、帯も「新」の札も出ない', (await bandText(page)) === '' && (await page.locator('#g-shist .tag', { hasText: '新' }).count()) === 0);
    await page.click('#g-next');
    for (let i = 0; i < 60 && !(await bandText(page)); i++) await page.waitForTimeout(100);
    t('別の月分（2月分・id 50 は1月分の見た印 110 より小さい）の変わりは、2月分の帯に出る（見た印は月分ごと）', /1 件の予定が変わりました/.test(await bandText(page)), await bandText(page));
    await page.click('[data-act="shh-go"]');
    await page.waitForTimeout(300);
    t('2月分で押すと、2月分の印（id 50）を送る', st.put.length === 2 && st.put[1] === 50 && st.putYm[1] === '2026-02', { put: st.put, ym: st.putYm });
    t('1月分の印は2月分の操作で変わらない', st.seen[YM] === 110 && st.seen['2026-02'] === 50, st.seen);
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { seen: 102 });
    await page.waitForSelector('#g-main .band', { timeout: 20000 });
    await waitGets(page, st, 1);
    t('見た印 102 なら、自動の反映の1件だけを数える（別の端末で見た分はどの端末でも出ない）', /1 件の予定が変わりました/.test(await bandText(page)), await bandText(page));
    t('画面のエラー 0（見た印 102）', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { failShift: true });
    await page.waitForSelector('#g-main .band', { timeout: 20000 });
    await waitGets(page, st, 1);
    t('シフトを読めなかった回も、見た印より新しい記録（自動の反映など）は帯に出す', /4 件の予定が変わりました/.test(await bandText(page)) && /シフトを読めませんでした/.test(await page.textContent('#g-main')));
    t('画面のエラー 0（シフトを読めない）', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { viewport: { width: 390, height: 844 } });
    await page.waitForSelector('[data-act="shh-go"]', { timeout: 20000 });
    await page.click('[data-act="shh-go"]');
    await page.waitForSelector('#g-shist');
    const ow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    t('幅390: 横はみ出し 0', ow <= 0, ow);
    await page.screenshot({ path: path.join(OUT, 'close_390.png'), fullPage: true });
    t('画面のエラー 0（390）', errs.length === 0 && st.put.length === 1, { errs, put: st.put });
    await ctx.close();
  }
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { putFail: true });
    await page.waitForSelector('[data-act="shh-go"]', { timeout: 20000 });
    await page.click('[data-act="shh-go"]');
    await page.waitForSelector('#g-shist');
    await page.waitForTimeout(400);
    t('見た印を送れなくても画面は止まらず、帯はこの画面では消える', st.put.length === 1 && (await bandText(page)) === '' && errs.length === 0, { put: st.put, errs });
    const n0 = st.get;
    await page.click('#g-reload');
    await waitGets(page, st, n0 + 1);
    t('送れなかった時は、読み直すと帯が戻る', /4 件の予定が変わりました/.test(await bandText(page)));
    await ctx.close();
  }
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { putNotOk: true });
    await page.waitForSelector('[data-act="shh-go"]', { timeout: 20000 });
    await page.click('[data-act="shh-go"]');
    await page.waitForSelector('#g-shist');
    await page.waitForTimeout(400);
    t('見た印の口が ok でない答え（noemail）を返した時は、su-errors に残す', st.warn.length >= 1, st.warn);
    const n0 = st.get;
    await page.click('#g-reload');
    await waitGets(page, st, n0 + 1);
    t('ok でない答えの時も、読み直すと帯が戻る（画面のエラー 0）', /4 件の予定が変わりました/.test(await bandText(page)) && errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 7. 読み直しの答えを待つ間に押す —');
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { delay: 2000 });
    await page.waitForSelector('[data-act="shh-go"]', { timeout: 20000 });
    const n0 = st.get;
    await page.click('#g-reload');
    for (let i = 0; i < 30 && st.get < n0 + 1; i++) await page.waitForTimeout(50);
    t('前提: 読み直しの答えはまだ来ていない（聞いた時の見た印は 0）', st.inflight === 1, st.inflight);
    await page.click('[data-act="shh-go"]');
    await page.waitForSelector('#g-shist');
    for (let i = 0; i < 80 && st.inflight > 0; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(400);
    t('押す前に出た読み直しの古い答え（seen_id 0）が届いても、帯は戻らない', st.put.length === 1 && (await bandText(page)) === '', { put: st.put, band: await bandText(page) });
    t('画面のエラー 0（待つ間に押す）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 4. 月の途中で職員を足した回・初めての取り込みだけの月 —');
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { mode: 'midadd' });
    await page.waitForSelector('#g-main .band', { timeout: 20000 });
    await waitGets(page, st, 1);
    t('前の記録がある回（22件が全部「予定なし→あり」）はまとめずに帯に数える（前の回の1件と合わせて23件）', /23 件の予定が変わりました/.test(await bandText(page)), await bandText(page));
    await page.click('.tabs button[data-tab="close"]');
    await page.waitForSelector('#g-shist');
    t('カードではその回を開いたまま出す（details にしない）', (await page.locator('#g-shist details').count()) === 0, await page.locator('#g-shist details').count());
    t('画面のエラー 0（職員を足した回）', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { mode: 'split' });
    await page.waitForSelector('#g-main .cd', { timeout: 20000 });
    await waitGets(page, st, 1);
    t('締め日15日（期間が暦の月2つにまたがる）: 2つの回とも初めての取り込みとして帯を出さない', (await bandText(page)) === '', await bandText(page));
    await page.click('.tabs button[data-tab="close"]');
    await page.waitForSelector('#g-shist');
    t('締め日15日: カードでは2つの回とも閉じた details（「新」の札なし）', (await page.locator('#g-shist details').count()) === 2 && (await page.locator('#g-shist .tag', { hasText: '新' }).count()) === 0);
    t('画面のエラー 0（締め日15日）', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { mode: 'firstonly' });
    await page.waitForSelector('#g-main .cd', { timeout: 20000 });
    await waitGets(page, st, 1);
    t('初めての取り込みだけの月は帯を出さない', (await bandText(page)) === '');
    t('画面のエラー 0（初めての取り込みだけ）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 5. 読み直しの二重の通信と、入力中の描き直し —');
  {
    const { ctx, page, errs, st } = await open(browser, server.url, { delay: 4000, tab: 'close' });
    await page.waitForSelector('#g-enc', { timeout: 20000 });
    await page.click('#g-reload');
    await page.waitForSelector('#g-enc');
    await page.click('#g-reload');
    await page.waitForSelector('#g-enc');
    t('読んでいる間の読み直しで、同じ月分の通信を二重に出さない（同時に1本まで）', st.maxInflight === 1, st.maxInflight);
    await page.waitForTimeout(800);   /* 月の読み込み（偽物はすぐ答える）が描き終わるのを待つ。変わった予定の答えはまだ来ない */
    t('前提: 変わった予定の答えはまだ来ていない', st.inflight === 1, st.inflight);
    await page.focus('#g-enc');
    const before = await page.evaluate(() => { window.__enc = document.getElementById('g-enc'); return !!window.__enc; });
    for (let i = 0; i < 120 && (st.get < 2 || st.inflight > 0); i++) await page.waitForTimeout(100);
    await page.waitForTimeout(400);
    t('入力の欄に触れている間は描き直さない（選んでいる欄が作り直されない）', before && (await page.evaluate(() => document.activeElement === window.__enc && window.__enc.isConnected)));
    t('答えが来た後にもう一度だけ読む（全部で3本以下）', st.get >= 2 && st.get <= 3, st.get);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.click('.tabs button[data-tab="home"]');
    t('欄から離れて描き直すと帯が出る', /4 件の予定が変わりました/.test(await bandText(page)));
    t('画面のエラー 0（読み直し）', errs.length === 0, errs);
    await ctx.close();
  }

  console.log('\n— 6. 読む口が無い・断られた・崩れた答え —');
  for (const mode of ['nodb', 'denied', 'bad']) {
    const { ctx, page, errs, st } = await open(browser, server.url, { mode });
    await page.waitForSelector('#g-main .band, #g-main .cd', { timeout: 20000 });
    await waitGets(page, st, 1);
    t(mode + ': 帯は出ない', (await page.locator('[data-act="shh-go"]').count()) === 0);
    await page.click('.tabs button[data-tab="close"]');
    await page.waitForSelector('.pr-edits-cd');
    const has = await page.locator('#g-shist').count();
    if (mode === 'bad') t('bad: 崩れた答えでも止まらない（読めた1行だけを出す）', has === 1 && (await page.locator('#g-shist tbody tr').count()) === 1);
    else t(mode + ': カードは出ない', has === 0);
    if (mode === 'nodb') {
      const n0 = st.get;
      await page.click('#g-reload');
      await page.waitForTimeout(800);
      t('nodb: 関数が無いと分かった後は聞き直さない', st.get === n0, st.get - n0);
    }
    t(mode + ': 画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格（撮った絵: check/out/kintai_sched_hist/）');
process.exit(fail ? 1 : 0);
