/* check/kintai_visit_e2e.mjs — 自分の勤怠の「支援の時間」（kintai-self-visit.js・統合 0193・2026-12-10）の通し試験
 *
 *   node check/kintai_visit_e2e.mjs [--shots <保存先>]
 *
 * 本物の Chromium（iPhone の幅 390px）で、通信は全部横取りする（外へは出ない・架空の職員と架空の時刻だけ）。受け口は偽物（メモリの中）。
 *   A. 許可の無い人（on:false）: メニューに「支援の時間」が出ない・ほかのボタンはそのまま
 *   B. 許可のある人: メニューに出る → 開く → 「支援を始める」→ 支援中の帯と「支援を終える」→ 終える → 今日の合計と一覧に出る
 *   C. 二度押し: 始めるを続けて2回押しても送るのは1回（送り直しの印も同じ）
 *   D. 手で入れる: 終わりが開始より前は送らずに断る → 正しく入れると一覧に「手入力」で出る → 重なりの断りの文が出る
 *   E. 取り消す: 確かめの窓で OK → 一覧から消える
 *   F. 閉じる: 暗証番号の画面へ戻り、支援の時間の中身が画面から消える。端末に残るのは鍵とタブの印だけ
 *   G. 古い受け口（op を知らない＝形の違い）: メニューに出さない・画面のエラーなし
 *   H. 横にはみ出さない・画面のエラーなし
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import { openLeave } from './self-menu-open.mjs';

const repoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = loadPlaywright();
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const EP = '/functions/v1/kintai-self';
const KEY = 'b'.repeat(64), OPEN = 'c'.repeat(64);
let ok = 0, ng = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

const jst = new Date(Date.now() + 9 * 3600000);
const TODAY = jst.toISOString().slice(0, 10);
const NOWMIN = jst.getUTCHours() * 60 + jst.getUTCMinutes();
const YD = new Date(Date.now() + 9 * 3600000 - 86400000).toISOString().slice(0, 10);

/* 偽の受け口（データベースの決まりの要点だけを真似る） */
function fake(opts = {}) {
  const st = { bodies: [], outside: [], rows: [], n: 0, cids: {} };
  st.handle = (b) => {
    if (b.op === 'punch_state') return { ok: true, on: false, state: null, last_at: null, today: [], view: true };   /* メニューを出すと決めた人（統合 0294） */
    if (b.op === 'pin') return { ok: true, open: OPEN, name: '架空 支援', until: null, req: true };
    if (b.op === 'notices' || b.op === 'announces') return { ok: true, on: false, rows: [] };
    if (b.op === 'extra_info') return { ok: true, on: false, items: [], rows: [] };
    if (b.op.indexOf('visit') === 0 && opts.old) return { ok: false, error: 'format' };
    if (b.op.indexOf('visit') === 0 && (b.key !== KEY || b.open !== OPEN)) return { ok: false, error: 'nokey' };
    const live = () => st.rows.filter((r) => !r.voided);
    const pub = (r) => ({ id: r.id, work_date: r.work_date, ym: TODAY.slice(0, 7), start_min: r.start_min, end_min: r.end_min, src: r.src });
    if (b.op === 'visits') {
      if (!opts.on) return { ok: true, on: false, ym: null, rows: [], open: null };
      const o = live().find((r) => r.end_min == null);
      const ym = b.ym || TODAY.slice(0, 7);   /* 月分ごとに返す（前の月分を聞かれたら、その月分の行だけ） */
      return { ok: true, on: true, ym, rows: live().filter((r) => r.work_date.slice(0, 7) === ym).map(pub), open: o ? pub(o) : null };
    }
    if (b.op === 'visit_start') {
      if (b.client_id && st.cids[b.client_id]) return { ok: true, row: pub(st.cids[b.client_id]), dup: true };
      if (live().some((r) => r.end_min == null)) return { ok: false, error: 'running' };
      const r = { id: '00000000-0000-4000-8000-0000000000' + (10 + st.n++), work_date: TODAY, start_min: Math.max(0, NOWMIN - 30), end_min: null, src: 'tap' };
      st.rows.push(r); if (b.client_id) st.cids[b.client_id] = r; return { ok: true, row: pub(r) };
    }
    if (b.op === 'visit_end') { const r = live().find((x) => x.id === b.id); if (!r) return { ok: false, error: 'notfound' }; r.end_min = r.start_min + 30; return { ok: true, row: pub(r) }; }
    if (b.op === 'visit_add') {
      if (live().some((x) => x.work_date === b.work_date && x.start_min < b.end_min && (x.end_min == null ? 1440 : x.end_min) > b.start_min)) return { ok: false, error: 'overlap' };
      const r = { id: '00000000-0000-4000-8000-0000000000' + (10 + st.n++), work_date: b.work_date, start_min: b.start_min, end_min: b.end_min, src: 'manual' };
      st.rows.push(r); return { ok: true, row: pub(r) };
    }
    if (b.op === 'visit_void') { const r = live().find((x) => x.id === b.id); if (!r) return { ok: false, error: 'notfound' }; r.voided = true; return { ok: true }; }
    return { ok: false, error: 'format' };
  };
  return st;
}

const srv = await startServer(repoDir);
const browser = await chromium.launch();
async function openPage(st) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === srv.url) return route.continue();
    if (u.origin === SB && u.pathname === EP) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const b = JSON.parse(route.request().postData() || '{}');
      st.bodies.push(b);
      if (st.dropOnce && b.op === st.dropOnce) { st.dropOnce = null; st.handle(b); return route.abort(); }   /* 記録はされたが応答だけ落ちる */
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(st.handle(b)) });
    }
    st.outside.push(u.origin + u.pathname);
    return route.abort();
  });
  await openLeave(context);   /* 有給の残りは今は誰にも出さない（LEAVE_OPEN・2026-12-31）。中の試験は続けたいので、試験の中だけで出す形にする */
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  await page.goto(srv.url + '/kintai-self.html');
  await page.evaluate((k) => { localStorage.setItem('kintai_self_key', k); localStorage.setItem('kintai_self_tab', 'menu'); }, KEY);
  await page.reload();
  await page.fill('#in-pin', '1357'); await page.click('#b-pin');
  await page.waitForSelector('#p-menu:not([hidden])', { timeout: 10000 });
  return { context, page, errors };
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, 'kintai-visit-' + name + '.png'), fullPage: true }); };
const settle = (page) => page.waitForTimeout(400);

try {
  say('— A. 許可の無い人 —');
  {
    const st = fake({ on: false });
    const { context, page, errors } = await openPage(st);
    await settle(page);
    t('メニューに「支援の時間」を出さない', await page.isHidden('#t-visit'));
    t('ほかのメニューはそのまま', await page.isVisible('#t-days') && await page.isVisible('#t-slip'));
    t('聞いたのは visits だけ（書く op は送らない）', !st.bodies.some((b) => /^visit_/.test(b.op)), st.bodies.map((b) => b.op));
    t('画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }

  say('— B〜F. 許可のある人 —');
  {
    const st = fake({ on: true });
    const { context, page, errors } = await openPage(st);
    await page.waitForSelector('#t-visit:not([hidden])', { timeout: 10000 });
    t('B. メニューに「支援の時間」が出る', await page.isVisible('#t-visit'));
    await page.click('#t-visit');
    await page.waitForSelector('#visit-box .vs-big', { timeout: 10000 });
    t('B. 見出しの下の画面の名前', (await page.textContent('#scr')).trim() === '支援の時間');
    t('B. 初めは「支援を始める」', (await page.textContent('#visit-box .vs-big')).trim() === '支援を始める');
    await shot(page, '1-idle');
    /* C. 二度押し */
    await page.evaluate(() => { const b = document.querySelector('#visit-box .vs-big'); b.click(); b.click(); });
    await page.waitForFunction(() => /支援を終える/.test(document.querySelector('#visit-box .vs-big') && document.querySelector('#visit-box .vs-big').textContent), null, { timeout: 10000 });
    t('C. 二度押しでも始める送りは1回', st.bodies.filter((b) => b.op === 'visit_start').length === 1, st.bodies.map((b) => b.op));
    t('C. 送る中身は決まった形（鍵・印・送り直しの印だけ）', st.bodies.filter((b) => b.op === 'visit_start').every((b) => Object.keys(b).sort().join() === 'client_id,key,op,open'));
    t('B. 支援中の帯', /支援中/.test(await page.textContent('#visit-box .vs-now')));
    await shot(page, '2-running');
    await page.click('#visit-box .vs-big');
    await page.waitForFunction(() => /支援を始める/.test(document.querySelector('#visit-box .vs-big').textContent), null, { timeout: 10000 });
    t('B. 終えると今日の合計 30分（1件）', /今日の合計30分（1件）/.test((await page.textContent('#visit-box .vs-sum')).replace(/\s/g, '')));
    t('B. 一覧に1件', (await page.locator('#visit-box .vs-list li').count()) === 1);

    say('— D. 手で入れる —');
    await page.click('#visit-box .vs-add summary');
    await page.fill('#vs-date', YD); await page.fill('#vs-start', '10:00'); await page.fill('#vs-end', '09:00');
    const n0 = st.bodies.length;
    await page.click('#visit-box .vs-add button');
    await settle(page);
    t('D. 終わりが開始より前は送らずに断る', st.bodies.length === n0 && /終わりは開始より後/.test(await page.textContent('#visit-msg')));
    await page.fill('#vs-end', '11:15');
    await page.click('#visit-box .vs-add button');
    await page.waitForFunction(() => /入れました/.test(document.getElementById('visit-msg').textContent), null, { timeout: 10000 });
    const add = st.bodies.filter((b) => b.op === 'visit_add').pop();
    t('D. 送る形（日・開始と終わりの分・送り直しの印）', add && add.work_date === YD && add.start_min === 600 && add.end_min === 675 && /^[0-9a-f-]{36}$/.test(add.client_id), add);
    t('D. 一覧に「手入力」で出る', /手入力/.test(await page.textContent('#visit-box')));
    await page.click('#visit-box .vs-add summary').catch(() => {});
    if (!(await page.isVisible('#vs-date'))) await page.click('#visit-box .vs-add summary');
    await page.fill('#vs-date', YD); await page.fill('#vs-start', '11:00'); await page.fill('#vs-end', '12:00');
    await page.click('#visit-box .vs-add button');
    await page.waitForFunction(() => /重なって/.test(document.getElementById('visit-msg').textContent), null, { timeout: 10000 });
    t('D. 重なりは職員に分かる文で断る', /重なっています/.test(await page.textContent('#visit-msg')));
    await shot(page, '3-list');

    say('— E. 取り消す —');
    const before = await page.locator('#visit-box .vs-list li').count();
    await page.locator('#visit-box .vs-list li button').first().click();
    await page.waitForFunction((n) => document.querySelectorAll('#visit-box .vs-list li').length === n - 1, before, { timeout: 10000 });
    t('E. 取り消すと一覧から消える', (await page.locator('#visit-box .vs-list li').count()) === before - 1);

    say('— H. はみ出し —');
    t('H. 横にはみ出さない', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    t('H. 押す所は 44px 以上', await page.evaluate(() => Array.prototype.every.call(document.querySelectorAll('#visit-box button'), (b) => b.getBoundingClientRect().height >= 43.5)));

    say('— F. 閉じる —');
    if (await page.isVisible('#b-top-menu')) await page.click('#b-top-menu');   /* 「閉じる」はメニューの画面だけ（2026-12-30） */
    await page.click('#b-close');
    await page.waitForSelector('#v-pin:not([hidden])', { timeout: 10000 });
    const left = await page.evaluate(() => ({ box: document.getElementById('visit-box').childElementCount, btn: document.getElementById('t-visit').hidden, ls: Object.keys(localStorage).sort(), ss: sessionStorage.length }));
    t('F. 中身を画面から捨て、メニューのボタンも隠す', left.box === 0 && left.btn === true, left);
    t('F. 端末に残るのは鍵とタブの印だけ', JSON.stringify(left.ls) === JSON.stringify(['kintai_self_key', 'kintai_self_tab']) && left.ss === 0, left);
    t('外へは出ない', st.outside.length === 0, st.outside);
    t('画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }

  say('— I. 応答だけ落ちた時・前の月分 —');
  {
    const st = fake({ on: true });
    const pd = new Date(Date.now() + 9 * 3600000 - 20 * 86400000).toISOString().slice(0, 10);   /* 20日前（前の月分に入ることがある） */
    st.rows.push({ id: '00000000-0000-4000-8000-000000000099', work_date: pd, start_min: 600, end_min: 660, src: 'manual' });
    const { context, page, errors } = await openPage(st);
    await page.waitForSelector('#t-visit:not([hidden])', { timeout: 10000 });
    await page.click('#t-visit');
    await page.waitForSelector('#visit-box .vs-big', { timeout: 10000 });
    const txt = (await page.textContent('#visit-box')).replace(/\s/g, '');
    t('I. 20日前の記録が今月分か前の月分のどちらかに出る', txt.includes((+pd.slice(5, 7)) + '/' + (+pd.slice(8, 10))), pd);
    t('I. 前の月分を聞く時は ym を付ける', pd.slice(0, 7) === TODAY.slice(0, 7) || st.bodies.some((b) => b.op === 'visits' && b.ym === pd.slice(0, 7)), st.bodies.filter((b) => b.op === 'visits'));
    st.dropOnce = 'visit_start';
    await page.click('#visit-box .vs-big');
    await page.waitForFunction(() => /支援を終える/.test(document.querySelector('#visit-box .vs-big').textContent), null, { timeout: 10000 });
    const m = (await page.textContent('#visit-msg')) || '';
    t('I. 応答だけ落ちても記録されていたら「もう一度押して」と言わない', /記録されていました/.test(m) && !/もう一度押して/.test(m), m);
    t('I. 画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }

  say('— G. 古い受け口 —');
  {
    const st = fake({ on: true, old: true });
    const { context, page, errors } = await openPage(st);
    await settle(page);
    t('G. メニューに出さない', await page.isHidden('#t-visit'));
    t('G. 画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }
} finally {
  await browser.close();
  srv.close();
}
say('\n' + (ng ? '✗ 失敗 ' + ng + ' 件' : '✓ 全部合格') + '（' + ok + ' 件合格）');
process.exit(ng ? 1 : 0);
