/* check/kintai_self_punch_e2e.mjs — 許可した職員だけのスマホの打刻（kintai-self-punch.js・勤怠管理の「スマホで打刻」・統合 0279・2026-12-30 本人指示）の通し試験
 *
 *   node check/kintai_self_punch_e2e.mjs [--shots <保存先>]
 *
 * 本物の Chromium で、通信は全部横取りする（外へは出ない・架空の職員だけ）。受け口とデータベースは偽物（メモリの中）。
 *   A. オフの人・古い受け口: 打刻の箱を出さない・ほかのメニューはそのまま・打刻を送らない
 *   B. オンの人: 出勤 → 退勤。送る形・二度押しは1回・今の様子と今日の打刻
 *   C. もう出勤している時の「出勤」・出勤の無い「退勤」は確かめてから送る
 *   D. 応答だけ落ちた時は同じ印で送り直して1件・ずっと届かない時は文を出し、次に押しても同じ印
 *   E. 途中でオフになった時は断りの文を出し、ボタンを消す
 *   F. 閉じると箱を捨てる・端末に残るのは鍵とタブの印だけ・はみ出し無し・44px 以上
 *   G. 勤怠管理: 初めは全員オフ → 1回押すとその人だけオン（ほかの設定・ほかの人の印は残る）→ 「手当の単価と対象」の保存でも消えない → オフに戻る・打刻の出どころに「スマホ」と出る
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';
import { openLeave } from './self-menu-open.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = loadPlaywright();
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co', EP = '/functions/v1/kintai-self';
const KEY = 'b'.repeat(64), OPEN = 'c'.repeat(64);
let ok = 0, ng = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 500) : '')); } }
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, 'self-punch-' + name + '.png'), fullPage: true }); };

/* 偽の受け口（データベースの決まりの要点だけを真似る） */
function fake(opts = {}) {
  const st = { on: true, old: false, bodies: [], outside: [], rows: [], cids: {}, drop: 0, dead: false, ...opts };
  st.handle = (b) => {
    if (b.op === 'pin') return { ok: true, open: OPEN, name: '架空 外回り', until: null, req: st.req !== false };
    if (b.op === 'notices' || b.op === 'announces') return { ok: true, on: false, rows: [] };
    if (b.op === 'extra_info') return { ok: true, on: false, items: [], rows: [] };
    if (b.op === 'visits') return { ok: true, on: false, ym: null, rows: [], open: null };
    if (b.op !== 'punch_state' && b.op !== 'punch') return { ok: false, error: 'format' };
    if (st.old) return { ok: false, error: 'format' };
    if (b.key !== KEY || b.open !== OPEN) return { ok: false, error: 'nokey' };
    const last = st.rows[st.rows.length - 1];
    if (b.op === 'punch_state') return st.on ? { ok: true, on: true, state: last ? last.kind : null, last_at: last ? last.at : null, today: st.rows.map((r) => ({ kind: r.kind, at: r.at })), view: true } : { ok: true, on: false, state: null, last_at: null, today: [], view: true };
    if (!st.on) return { ok: false, error: 'noperm' };
    if (st.cids[b.client_id]) return { ok: true, ...st.cids[b.client_id], dup: true };
    const r = { kind: b.kind, at: new Date().toISOString() }; st.rows.push(r); st.cids[b.client_id] = r;
    return { ok: true, ...r, dup: false };
  };
  st.punches = () => st.bodies.filter((b) => b.op === 'punch');
  return st;
}
const srv = await startServer(ROOT);
const browser = await chromium.launch();
async function openSelf(st) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === srv.url) return route.continue();
    if (u.origin === SB && u.pathname === EP) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const b = JSON.parse(route.request().postData() || '{}'); st.bodies.push(b);
      if (b.op === 'punch' && st.dead) return route.abort();
      if (b.op === 'punch' && st.drop > 0) { st.drop--; st.handle(b); return route.abort(); }   /* 記録はされたが応答だけ落ちる */
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(st.handle(b)) });
    }
    st.outside.push(u.origin + u.pathname); return route.abort();
  });
  await openLeave(context);   /* 有給の残りは今は誰にも出さない（LEAVE_OPEN・2026-12-31）。中の試験は続けたいので、試験の中だけで出す形にする */
  const page = await context.newPage(), errors = [], dialogs = [];
  let accept = true;
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => { dialogs.push(d.message()); if (accept) d.accept(); else d.dismiss(); });
  await page.goto(srv.url + '/kintai-self.html');
  await page.evaluate((k) => { localStorage.setItem('kintai_self_key', k); localStorage.setItem('kintai_self_tab', 'menu'); }, KEY);
  await page.reload();
  await page.fill('#in-pin', '1357'); await page.click('#b-pin');
  await page.waitForSelector('#p-menu:not([hidden])', { timeout: 10000 });
  return { context, page, errors, dialogs, setAccept: (v) => { accept = v; } };
}
const waitMsg = (page, re) => page.waitForFunction((s) => { const m = document.getElementById('punch-msg'); return m && !m.hidden && new RegExp(s).test(m.textContent); }, re.source, { timeout: 15000 });
const idle = (page) => page.waitForFunction(() => { const b = document.getElementById('pn-in'); return b && !b.disabled; }, null, { timeout: 15000 });

try {
  for (const [nm, o] of [['オフの人', { on: false }], ['古い受け口', { old: true }]]) {
    say('— A. ' + nm + ' —');
    const st = fake(o), { context, page, errors } = await openSelf(st);
    await page.waitForTimeout(500);
    t('打刻の箱を出さない・中身も空', await page.isHidden('#punch-box') && await page.$eval('#punch-box', (b) => b.childElementCount) === 0);
    t(o.old ? '準備中のまま（メニューを出す人か確かめられないため）・打刻は送らない' : 'ほかのメニューはそのまま・打刻は送らない', (o.old ? await page.isVisible('#prep-box') && await page.isHidden('#t-days') : await page.isVisible('#t-days') && await page.isVisible('#t-pass')) && st.punches().length === 0);
    t('画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }

  say('— B・C・F. オンの人 —');
  {
    const st = fake(), { context, page, errors, dialogs, setAccept } = await openSelf(st);
    await page.waitForSelector('#pn-in', { timeout: 10000 });
    t('B. まだ出勤していない・「出勤」が目立つ', /まだ出勤していません/.test(await page.textContent('#punch-box')) && /pri/.test(await page.getAttribute('#pn-in', 'class')) && !/pri/.test(await page.getAttribute('#pn-out', 'class')));
    t('B. 箱はメニューの一番上', await page.evaluate(() => document.getElementById('punch-box').getBoundingClientRect().bottom <= document.getElementById('t-days').getBoundingClientRect().top));
    await shot(page, '1-before');
    setAccept(false); await page.click('#pn-out'); await page.waitForTimeout(200);
    t('C. 出勤の無い「退勤」は確かめ、やめたら送らない', dialogs.length === 1 && /出勤の打刻がありません/.test(dialogs[0]) && st.punches().length === 0, dialogs);
    setAccept(true);
    await page.evaluate(() => { const b = document.getElementById('pn-in'); b.click(); b.click(); });
    await waitMsg(page, /出勤 \d+:\d\d で記録しました/); await idle(page);
    const p0 = st.punches();
    t('B. 二度押しでも送るのは1回・形は種類と送り直しの印だけ（時刻や職員を名乗らない）', p0.length === 1 && Object.keys(p0[0]).sort().join() === 'client_id,key,kind,op,open' && p0[0].kind === 'in' && /^[0-9a-f-]{36}$/.test(p0[0].client_id), p0);
    t('B. 出勤しています・今日の打刻・次は「退勤」が目立つ', /出勤しています（\d+:\d\d から）/.test(await page.textContent('#punch-box')) && /今日の打刻: 出勤 \d+:\d\d/.test(await page.textContent('.pn-today')) && /pri/.test(await page.getAttribute('#pn-out', 'class')));
    await shot(page, '2-in');
    setAccept(false); const n = st.punches().length; await page.click('#pn-in'); await page.waitForTimeout(200);
    t('C. もう出勤している時の「出勤」は確かめ、やめたら送らない', /もう出勤しています/.test(dialogs[dialogs.length - 1]) && st.punches().length === n);
    setAccept(true); const nd = dialogs.length;
    await page.click('#pn-out'); await waitMsg(page, /退勤 \d+:\d\d で記録しました/); await idle(page);
    t('B. 出勤の後の「退勤」は確かめずに1回で送る', dialogs.length === nd && st.rows.map((r) => r.kind).join() === 'in,out' && st.punches()[1].client_id !== p0[0].client_id);
    await shot(page, '3-out');
    t('F. 横にはみ出さない・押す所は 44px 以上', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && Array.prototype.every.call(document.querySelectorAll('#punch-box button'), (b) => b.getBoundingClientRect().height >= 43.5)));
    await page.click('#b-close'); await page.waitForSelector('#v-pin:not([hidden])', { timeout: 10000 });
    const left = await page.evaluate(() => ({ n: document.getElementById('punch-box').childElementCount, hid: document.getElementById('punch-box').hidden, ls: Object.keys(localStorage).sort().join(), ss: sessionStorage.length }));
    t('F. 閉じると箱を捨て、端末に残るのは鍵とタブの印だけ', left.n === 0 && left.hid && left.ls === 'kintai_self_key,kintai_self_tab' && left.ss === 0, left);
    t('外へは出ない・画面のエラーなし', st.outside.length === 0 && errors.length === 0, [st.outside, errors]);
    await context.close();
  }

  say('— D・E. 通信の切れ・途中でオフ —');
  {
    const st = fake({ drop: 1 }), { context, page, errors } = await openSelf(st);
    await page.waitForSelector('#pn-in', { timeout: 10000 });
    await page.click('#pn-in'); await waitMsg(page, /もう記録されています（出勤/); await idle(page);
    const p = st.punches();
    t('D. 応答だけ落ちた時は同じ印で送り直し、打刻は1件', p.length === 2 && p[0].client_id === p[1].client_id && st.rows.length === 1, p.length);
    st.dead = true;
    await page.click('#pn-out'); await waitMsg(page, /確かめられませんでした/);
    t('D. 届かない時は「もう一度押して」の文・ボタンは押せる・「記録しました」と言わない', await page.isEnabled('#pn-out') && st.rows.length === 1 && !/記録しました/.test(await page.textContent('#punch-box')));
    st.dead = false;
    await page.click('#pn-out'); await waitMsg(page, /退勤 \d+:\d\d で記録しました/); await idle(page);
    t('D. 次に押した時も同じ印（二重にならない）', new Set(st.punches().filter((b) => b.kind === 'out').map((b) => b.client_id)).size === 1 && st.rows.length === 2);
    st.on = false;
    await page.click('#pn-in'); await waitMsg(page, /今は使えません/);
    t('E. 途中でオフになったら断りの文だけを残し、ボタンを消す', (await page.$('#pn-in')) === null && st.rows.length === 2);
    t('画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }

  say('— G. 勤怠管理の「スマホで打刻」 —');
  {
    const YM = '2025-12', D = '2025-12-02';
    const cfg0 = { legal_holiday: 0, breakPunch: false, allowStaff: { sK02: { distOk: true, km: 4.5 } } };
    const pun = (n, kind, hm, source) => ({ id: '00000000-0000-4000-8000-00000000027' + n, staff_id: 'sK01', kind, at: D + 'T' + hm + ':00+09:00', source, created_at: D + 'T' + hm + ':00+09:00', voided_at: null });
    const st = { config: JSON.parse(JSON.stringify(cfg0)), rev: 3, puts: [] };
    const openMain = async (tab) => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx.addInitScript((s) => { for (const k in s) localStorage.setItem(k, s[k]); }, Object.assign({}, FX.storage, { kintai_tab: tab, kintai_ym: YM }));
      for (const r of FX.routes) await ctx.route(r.match, r.match !== FX.URL + '/**' ? r.handle : (route) => {
        const req = route.request(), m = /\/rest\/v1\/rpc\/([a-z_0-9]+)/.exec(req.url()), name = m ? m[1] : '';
        let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
        const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(v) });
        if (req.method() !== 'OPTIONS' && name === 'kintai_month_get') {
          const mm = FX.monthOf(p.p_ym);
          if (mm.ok) { mm.settings = { config: st.config, rev: st.rev }; mm.punches = p.p_ym === YM ? [pun(1, 'in', '09:00', 'phone'), pun(2, 'out', '18:00', 'tablet')] : []; }
          return json(mm);
        }
        if (req.method() !== 'OPTIONS' && name === 'kintai_settings_put') { st.puts.push(p); if (p.p_rev !== st.rev) return json({ ok: false, error: 'conflict' }); st.config = p.p_config; st.rev++; return json({ ok: true, rev: st.rev }); }
        return r.handle(route);
      });
      const page = await ctx.newPage(), errs = [], alerts = [];
      await page.clock.setFixedTime(FIXED_TIME);
      page.on('pageerror', (e) => errs.push(String(e)));
      page.on('dialog', (d) => { alerts.push(d.message()); d.accept(); });
      await page.goto(srv.url + '/kintai.html');
      return { ctx, page, errs, alerts };
    };
    const { ctx, page, errs, alerts } = await openMain('staff');
    const B = (sid) => '[data-act="sp-mark"][data-key="punchOk"][data-sid="' + sid + '"]';
    await page.waitForSelector(B('sK01'), { timeout: 20000 });
    const texts = await page.$$eval('[data-act="sp-mark"][data-key="punchOk"]', (bs) => bs.map((b) => b.textContent));
    t('G. 初めは全員オフ', texts.length > 1 && texts.every((x) => x === 'スマホで打刻：オフ'), texts);
    await page.click(B('sK01'));
    await page.waitForFunction((s) => { const b = document.querySelector(s); return b && /オン/.test(b.textContent) && !b.disabled; }, B('sK01'), { timeout: 20000 });
    t('G. 1回押すとその人だけオン・ほかの設定とほかの人の印は残る', st.puts.length === 1 && JSON.stringify(st.config) === JSON.stringify({ ...cfg0, allowStaff: { sK02: { distOk: true, km: 4.5 }, sK01: { punchOk: true } } }) && /オフ/.test(await page.textContent(B('sK02'))), st.config);
    if (shots) { await page.locator(B('sK01')).scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(shots, 'self-punch-4-switch.png') }); };
    /* メニューとタイムカード（準備中の間も出す人・統合 0294・本人指示 2026-12-31）: 初めは全員「非表示」・押した人だけ表示・打刻の印は残る */
    const V = (sid) => B(sid).replace('punchOk', 'viewOk'), vt = await page.$$eval('[data-act="sp-mark"][data-key="viewOk"]', (bs) => bs.map((b) => b.textContent));
    await page.click(V('sK01'));
    await page.waitForFunction((s) => { const b = document.querySelector(s); return b && /：表示/.test(b.textContent) && !b.disabled; }, V('sK01'), { timeout: 20000 });
    t('G. メニューとタイムカードも1人ずつ切り替えられ、ほかの印は残る', vt.length > 1 && vt.every((x) => x === 'メニューとタイムカード：非表示') && JSON.stringify(st.config.allowStaff) === JSON.stringify({ sK02: { distOk: true, km: 4.5 }, sK01: { punchOk: true, viewOk: true } }), st.config.allowStaff);
    if (shots) await page.screenshot({ path: path.join(shots, 'self-view-switch.png') });
    await page.click('[data-tab="settings"]');
    await page.waitForSelector('[data-act="als-save"]', { state: 'attached', timeout: 15000 });
    await page.$eval('[data-act="als-save"]', (b) => { const d = b.closest('details'); if (d) d.open = true; });
    await page.click('[data-act="als-save"]');
    await page.waitForFunction(() => /保存しました/.test(document.getElementById('g-toast').textContent), null, { timeout: 15000 });
    t('G. 「手当の単価と対象」の保存でも印は消えない', st.puts.length === 3 && st.config.allowStaff.sK01 && st.config.allowStaff.sK01.viewOk === true && st.config.allowStaff.sK01.punchOk === true && st.config.allowStaff.sK02.distOk === true, st.config.allowStaff);
    await page.click('[data-tab="staff"]'); await page.waitForSelector(B('sK01'), { timeout: 15000 });
    st.rev++;   /* ほかの人が先に設定を変えた */
    await page.click(B('sK01')); await page.waitForTimeout(600);
    t('G. ほかの人が先に設定を変えていたら、上書きせずに知らせる', st.config.allowStaff.sK01.punchOk === true && alerts.length === 1, alerts);
    st.rev--;
    await page.click(B('sK01'));
    await page.waitForFunction((s) => { const b = document.querySelector(s); return b && /オフ/.test(b.textContent) && !b.disabled; }, B('sK01'), { timeout: 20000 });
    await page.click(V('sK01'));
    await page.waitForFunction((s) => { const b = document.querySelector(s); return b && /非表示/.test(b.textContent) && !b.disabled; }, V('sK01'), { timeout: 20000 });
    t('G. もう一度押すとオフに戻り、空の印を残さない', !('sK01' in st.config.allowStaff) && st.config.allowStaff.sK02.distOk === true, st.config.allowStaff);
    await page.click('[data-tab="person"]');
    await page.waitForSelector('[title="本人のスマホの打刻"]', { state: 'attached', timeout: 15000 });
    const src = await page.evaluate(() => [document.querySelectorAll('[title="本人のスマホの打刻"]').length, document.querySelectorAll('[title="打刻の端末"]').length]);
    t('G. 個人の月: スマホの打刻にだけスマホの印が付く', src[0] === 1 && src[1] === 1, src);
    t('G. 画面の例外 0', errs.length === 0, errs);
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
say('\n' + (ng ? '✗ 失敗 ' + ng + ' 件' : '✓ 全部合格') + '（' + ok + ' 件合格）');
process.exit(ng ? 1 : 0);
