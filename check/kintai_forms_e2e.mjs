/* check/kintai_forms_e2e.mjs — 勤怠管理の「締めと出力」の「freee と同じ形で出す」の通し試験（2026-12-25 新設）
 *   node check/kintai_forms_e2e.mjs [--shots <保存先>]
 * 架空の職員3人（check/fixtures/kintai.mjs）に打刻を足して開き、タイムカード・出勤簿の PDF、日別・月別・従業員データの CSV、年次有給休暇管理簿の Excel を出す。
 * 確かめること: 紙は1人1枚ではみ出さない・CSV の列と行の数・月の合計が今の CSV と同じ・Excel が1人1シート・書き込みの口を呼ばない・画面のエラー0。★架空データだけ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, pdfPages, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';
const repoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2)), OUT = ensureDir(path.resolve(String(args.shots || path.join(repoDir, 'check/out/kintai_forms'))));
const { chromium } = loadPlaywright(), srv = await startServer(repoDir), browser = await chromium.launch();
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } }
let pid = 0; const iso = (d, hm) => d + 'T' + hm + ':00+09:00';
const P = (sid, kind, d, hm) => ({ id: '00000000-0000-4000-8000-' + String(930000000000 + (++pid)), staff_id: sid, kind, at: iso(d, hm), source: 'tablet', created_at: iso(d, hm), voided_at: null });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', acceptDownloads: true }), calls = [];
await ctx.addInitScript((s) => { for (const k in s) localStorage.setItem(k, s[k]); const ck = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl = this.download; return ck.call(this); }; window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, Object.assign({}, FX.storage, { kintai_tab: 'close', kintai_ym: '2025-12' }));
for (const r of FX.routes) await ctx.route(r.match, (route) => {
  const m = /\/rpc\/([a-z_0-9]+)/.exec(route.request().url());
  if (m && route.request().method() !== 'OPTIONS') {
    calls.push(m[1]);
    if (m[1] === 'kintai_month_get') {
      const ym = JSON.parse(route.request().postData() || '{}').p_ym, mm = FX.monthOf(ym);
      /* 見本 一郎は毎週月曜に 19:30 まで（残業）・ほかは予定どおり */
      if (mm.ok) (mm.schedule || []).filter((x) => x.kind === 'work').forEach((x) => { const mon = x.staff_id === 'sK01' && new Date(x.work_date + 'T00:00:00Z').getUTCDay() === 1; mm.punches.push(P(x.staff_id, 'in', x.work_date, '08:58'), P(x.staff_id, 'out', x.work_date, mon ? '19:30' : '18:03')); if (mon) mm.days.push({ staff_id: x.staff_id, work_date: x.work_date, overtime_ok: true, note: '見本の残業' }); });
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(mm) });
    }
  }
  return r.handle(route);
});
const page = await ctx.newPage(); page.setDefaultTimeout(15000); await page.clock.setFixedTime(FIXED_TIME);
const errors = [], alerts = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('dialog', (d) => { alerts.push(d.message()); d.accept(); });
await page.goto(srv.url + '/kintai.html');
await page.waitForSelector('#g-kff');
await page.locator('#g-kff').screenshot({ path: path.join(OUT, 'box.png') });
async function dl(k, sel) { const [d] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click(sel || `[data-act="kff"][data-k="${k}"]`)]); const name = await page.evaluate(() => window.__dl), f = path.join(OUT, k + path.extname(name)); await d.saveAs(f); return [name, f]; }
const rows = (f) => fs.readFileSync(f, 'utf8').replace(/^﻿/, '').trim().split('\r\n').map((l) => l.split(','));
async function pdf(k) {
  const n0 = await page.evaluate(() => window.__printed || 0);
  await page.click(`[data-act="kff"][data-k="${k}"]`); await page.waitForFunction((n) => (window.__printed || 0) > n, n0);
  const v = await page.evaluate(() => [...document.querySelectorAll('#k-ledger .kff')].length);
  await page.emulateMedia({ media: 'print' });
  const over = await page.evaluate(() => [...document.querySelectorAll('#k-ledger .kff')].filter((e) => e.scrollHeight > e.clientHeight + 1 || [...e.querySelectorAll('td,th')].some((c) => c.scrollWidth > c.clientWidth + 1)).length);
  /* 紙を作ってから印刷の見た目をやめる。先にやめると、su-print.js が「印刷が終わった」と受け取って紙の中身を片付け、PDF が白紙1枚になることがある（2026-12-26 実測・人の印刷ではこの順にならない） */
  const f = path.join(OUT, k + '.pdf'); await page.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: null });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint'))); await page.waitForFunction(() => !document.querySelector('#k-ledger .kff'));
  return [v, pdfPages(f), over];
}
const [dn, df] = await dl('daily'), D = rows(df);
t('日別データの CSV: 3人×31日・列の数がそろう', D.length === 1 + 93 && D.every((r) => r.length === D[0].length) && dn === '日別データ_2025-12_締め前.csv', [dn, D.length, D[0]]);
t('日別データ: 出勤・退勤は打刻の時刻・残業の日は 1:30', D[1][13] === '08:58' && D[1][14] === '19:30' && D[1][35] === '1:30' && D[1][10] === '見本の残業' && D[2][14] === '18:03', D[1]);
const [, mf] = await dl('monthly').catch(async (e) => { console.log(await page.textContent('#g-toast'), alerts, errors); throw e; }), M = rows(mf);
const [, of] = await dl('own', '[data-act="csv-sum"]'), O = rows(of), col = (T, n, i) => T[i][T[0].indexOf(n)];
t('月別データの CSV: 3人・総労働と残業は今の CSV と同じ', M.length === 4 && M.every((r) => r.length === M[0].length) && [1, 2, 3].every((i) => col(M, '従業員コード', i) === col(O, '従業員コード', i) && col(M, '労働合計時間', i) === col(O, '総労働時間', i) && col(M, '残業時間', i) === col(O, '法定外', i)), [M[1], O[0], O[1]]);
t('月別データ: 有休の残りが入る', col(M, '有休残日数', 1) !== '', M[1]);
const [, ef] = await dl('emp'), E = rows(ef); t('従業員データの CSV: 21列・3人', E.length === 4 && E[0].length === 21 && E[1][2] === '見本' && E[1][4] === '一郎', E);
const [ln, lf] = await dl('leave'); t('年次有給休暇管理簿の Excel（.xlsx）', /年度\.xlsx$/.test(ln) && fs.readFileSync(lf).subarray(0, 2).toString() === 'PK', ln);
const tc = await pdf('timecard'); t('タイムカード: 1人1枚・はみ出さない', tc[0] === 3 && tc[1] === 3 && tc[2] === 0, tc);
const at = await pdf('attendance'); t('出勤簿: 1人1枚・はみ出さない', at[0] === 3 && at[1] === 3 && at[2] === 0, at);
await page.selectOption('#g-kff-sid', 'sK02'); const one = await pdf('timecard'); t('1人を選ぶとその人だけ', one[0] === 1 && one[1] === 1, one);
t('書き込みの口を呼ばない・画面のエラー 0', !calls.some((c) => /_(put|add|void|set|lock|unlock|import)$/.test(c) && !/schedule_put/.test(c)) && !errors.length, [calls, errors]);
await browser.close(); srv.close && srv.close();
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
