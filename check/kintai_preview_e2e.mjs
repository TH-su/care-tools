/* check/kintai_preview_e2e.mjs — 勤怠管理の「締めの前の下見」の通し試験（本人指示 2027-01-01）
 *   node check/kintai_preview_e2e.mjs（check/ で npm install 済みか NODE_PATH に playwright。run-all には入れない）
 * 偽のデータベースと本物の Chromium で、
 *   1. 「締めと出力」のいちばん上に下見の箱が出る・種類ごとの数・絞り込み・「直す」でその人・その日の窓が開く
 *   2. 数の控え（kintai_preview_put）は数だけ・同じ数は送り直さない・口が無くても画面は動く
 *   3. ホームの1行から「締めと出力」へ移れる
 *   4. 年末年始手当の確かめの箱と夜勤の1行・1回も自分で押していない人の一覧・下見の箱は紙に出さない・端末に残さない
 *   5. iPhone の幅で横はみ出し 0
 * を確かめる。★架空データだけ（見本 一郎・二美・三太）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_preview'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const YM = '2026-01';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const iso = (d, hm) => new Date(d + 'T' + hm + ':00+09:00').toISOString();
let pid = 0;
const P = (sid, kind, d, hm, x) => Object.assign({ id: 'pv' + (++pid), staff_id: sid, kind, at: iso(d, hm), client_at: null, source: 'tablet', created_at: iso(d, hm), voided_at: null }, x || {});

/* 今日は 1/14。一郎は 1/5〜1/13 の平日を全部押し、1/13 だけ退勤が無い・1/12 の出勤は通信が切れた間の打刻。
   二美は 1/5 の出勤を取り消したまま退勤だけ・ほかの日は打刻なし。三太は1回も押していない */
function world(noDb) {
  const m = FX.monthOf(YM), pn = [];
  m.schedule.filter((r) => r.staff_id === 'sK01' && r.kind === 'work' && r.work_date <= '2026-01-13').forEach((r) => {
    pn.push(P('sK01', 'in', r.work_date, '09:00', r.work_date === '2026-01-12' ? { source: 'offline' } : null));
    if (r.work_date !== '2026-01-13') pn.push(P('sK01', 'out', r.work_date, '18:00'));
  });
  pn.push(P('sK02', 'in', '2026-01-05', '09:00', { voided_at: iso('2026-01-05', '09:01'), voided_by: 'self' }), P('sK02', 'out', '2026-01-05', '18:00'));
  m.punches = pn;
  return { month: m, puts: [], noDb: !!noDb };
}
async function open(browser, base, w, tab, vp) {
  const ctx = await browser.newContext({ viewport: vp || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.addInitScript((s) => { for (const k in s) if (localStorage.getItem(k) == null) localStorage.setItem(k, s[k]); }, Object.assign({}, FX.storage, { kintai_tab: tab, kintai_ym: YM }));
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  await ctx.route(/\/rest\/v1\/rpc\/(kintai_month_get|kintai_preview_put)/, async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = req.url().match(/rpc\/([a-z_]+)/)[1], p = JSON.parse(req.postData() || '{}');
    const json = (v, st) => route.fulfill({ status: st || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) }).catch(() => {});
    if (name === 'kintai_preview_put') {
      if (w.noDb) return json({ code: 'PGRST202', message: 'Could not find the function' }, 404);
      w.puts.push(p); return json({ ok: true });
    }
    return json(p.p_ym === YM ? w.month : FX.monthOf(p.p_ym));
  });
  const page = await ctx.newPage(), errs = [];
  await page.clock.setFixedTime(FIXED_TIME);
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(base + '/kintai.html');
  await page.waitForFunction(() => /^読み込みました/.test(document.getElementById('g-sync').textContent), null, { timeout: 20000 });
  return { ctx, page, errs };
}
const until = async (f, ms = 6000) => { const e = Date.now() + ms; while (Date.now() < e) { if (await f()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1・2・4. 締めと出力の下見の箱 —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'close');
    await page.waitForSelector('#k-pv');
    const s = await page.evaluate(() => {
      const b = document.getElementById('k-pv'), main = document.getElementById('g-main');
      const chips = {}; b.querySelectorAll('[data-act="pvf"]').forEach((c) => { chips[c.getAttribute('data-f') || 'all'] = +c.querySelector('b').textContent; });
      return { first: main.firstElementChild && (main.querySelector('#k-pv').compareDocumentPosition(main.querySelector('h2 ~ *') || main) !== 0), top: main.querySelector('.cd') === b || main.querySelector('#k-pv') === main.querySelector('.cd.no-print'),
        chips, rows: b.querySelectorAll('tbody tr [data-act="edit"]').length, txt: b.textContent, noPrint: b.classList.contains('no-print') };
    });
    t('種類ごとの数: 出勤だけ1・退勤だけ1・取り消したまま1・通信が切れた間1・打刻が無い日は二美と三太の分', s.chips.in_only === 1 && s.chips.out_only === 1 && s.chips.void === 1 && s.chips.offline === 1 && s.chips.no_punch > 5 && s.chips.all === s.rows, s.chips);
    t('残りの数を出す・下見の箱は紙に出さない', s.txt.indexOf('残り ' + s.chips.all + ' 件') >= 0 && s.noPrint === true);
    t('年末年始の日が入る月分には「年末年始手当の確かめ n名」と夜勤の1行を出す（1/1・1/2 に予定があって打刻の無い二美と三太）', s.txt.indexOf('年末年始手当の確かめ 2名') >= 0 && s.txt.indexOf('12/31 に入って 1/1 に明ける夜勤は、12/31 の1日分として数えます') >= 0);
    t('1回も自分で押していない人は1人（三太）。氏名はこの画面の中だけ', /まだ1回も自分で押していない人 1人/.test(s.txt) && s.txt.indexOf('見本 三太') >= 0);
    await until(() => w.puts.length >= 1);
    t('数の控えは月分・残りの数・種類ごとの数だけ（氏名・職員の ID を送らない）', w.puts.length === 1 && Object.keys(w.puts[0]).sort().join() === 'p_kinds,p_n,p_ym' && w.puts[0].p_ym === YM && w.puts[0].p_n === s.chips.all &&
      w.puts[0].p_kinds.voided === 1 && JSON.stringify(w.puts[0]).indexOf('sK0') < 0 && JSON.stringify(w.puts[0]).indexOf('見本') < 0, w.puts);
    await page.click('#k-pv [data-act="pvf"][data-f="in_only"]');
    const f = await page.evaluate(() => ({ n: document.querySelectorAll('#k-pv tbody tr [data-act="edit"]').length, sid: document.querySelector('#k-pv tbody tr [data-act="edit"]').getAttribute('data-sid'), d: document.querySelector('#k-pv tbody tr [data-act="edit"]').getAttribute('data-date') }));
    t('種類を押すとその種類だけに絞る（出勤だけ＝一郎の 1/13）', f.n === 1 && f.sid === 'sK01' && f.d === '2026-01-13', f);
    t('描き直しても同じ数は送り直さない', w.puts.length === 1, w.puts.length);
    await page.click('#k-pv tbody tr [data-act="edit"]');
    const dlg = await until(() => page.evaluate(() => { const d = document.getElementById('g-dlg'); return !!d && !d.hidden && /見本 一郎/.test(d.textContent) && /1\/13|01\/13/.test(d.textContent); }));
    t('「直す」でその人・その日の窓が開く', dlg === true);
    const ls = await page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter((k) => /pv|preview/i.test(k)));
    t('端末に残す物は増えない', ls.length === 0, ls);
    await page.screenshot({ path: path.join(OUT, 'pc.png'), fullPage: true });
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 2. 口が無いデータベース —');
  {
    const w = world(true), { ctx, page, errs } = await open(browser, server.url, w, 'close');
    await page.waitForSelector('#k-pv');
    t('口が無くても下見の箱は出る・画面のエラー 0', (await page.textContent('#k-pv')).indexOf('締めの前の下見') >= 0 && errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 3. ホームの1行 —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'home');
    await page.waitForSelector('#k-pvh');
    const tx = await page.textContent('#k-pvh');
    await page.click('#k-pvh [data-tab="close"]');
    await page.waitForSelector('#k-pv');
    t('ホームに残りの数の1行・「下見を見る」で締めと出力へ', /締めの前の下見 残り \d+件/.test(tx) && (await page.evaluate(() => document.querySelector('#g-app > .tabs [aria-selected="true"]').getAttribute('data-tab'))) === 'close', tx);
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
  console.log('\n— 5. iPhone の幅 —');
  {
    const w = world(), { ctx, page, errs } = await open(browser, server.url, w, 'close', { width: 390, height: 844 });
    await page.waitForSelector('#k-pv');
    const m = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, small: [...document.querySelectorAll('#k-pv button')].filter((b) => b.getBoundingClientRect().height < 43.5).length }));
    t('横はみ出し 0', m.w <= 390, m);
    t('押す所は 44px 以上', m.small === 0, m);
    await page.screenshot({ path: path.join(OUT, 'sp.png'), fullPage: true });
    t('画面のエラー 0', errs.length === 0, errs); await ctx.close();
  }
} finally { await browser.close(); server.close && server.close(); }
console.log('\n結果: ' + pass + ' 合格 / ' + fail + ' 不合格');
process.exit(fail ? 1 : 0);
