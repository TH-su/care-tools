/* check/payroll_forms_e2e.mjs — 給与の「帳票（freee と同じ形）」のタブの通し試験（2026-12-25 新設）
 *   node check/payroll_forms_e2e.mjs [--shots <保存先>]
 * 偽の DB（check/fixtures/payroll.mjs）に freee の写し（架空の18人・給与10回と賞与1回）を足して開き、賃金台帳・給与明細一覧表・賞与明細一覧表の
 * CSV と PDF を出す。確かめること: ページの数・PDF がはみ出さず1人1枚・自社の確定した月と freee の月がつながる・記録・画面のエラー0・外へ通信しない。★架空データだけ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, pdfPages, ensureDir } from './lib.mjs';
import * as FX from './fixtures/payroll.mjs';
const repoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2)), OUT = ensureDir(path.resolve(String(args.shots || path.join(repoDir, 'check/out/forms'))));
const { chromium } = loadPlaywright(), srv = await startServer(repoDir), browser = await chromium.launch();
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }
const KAN = '一二三四五六七八九十'.split(''), nm = (i) => '見本 ' + (i < 10 ? KAN[i] : '十' + KAN[i - 10]);
const N = 18, num = (i) => 'X' + String(i + 1).padStart(3, '0');
const sal = (pd, i) => { const m = +pd.slice(5, 7), base = 180000 + i * 5000, ot = (i * m * 137) % 9000, com = 4200, g = base + 10000 + ot + com, h = 9900, p = 18300, e = 1100, tx = 3400, r = 5000;
  return { name: nm(i), emp_num: num(i), fixed: true, start_date: (m === 1 ? '2025-12' : '2026-' + String(m - 1).padStart(2, '0')) + '-16', closing_date: pd.slice(0, 8) + '15', pay_calc_type: 'monthly', gross: g, taxable: g - com, deduct: h + p + e + tx + r, net: g - (h + p + e + tx + r), transfer: g - (h + p + e + tx + r),
    payments: [{ name: '役員報酬', amount: 0 }, { name: '基本給', amount: base }, { name: '資格手当', amount: 10000 }, { name: '残業代', amount: ot }, { name: '非課税通勤手当(変動)', amount: com }],
    deductions: [{ name: '健康保険料', amount: h }, { name: '厚生年金保険料', amount: p }, { name: '雇用保険料', amount: e }, { name: '所得税', amount: tx }, { name: '住民税', amount: r }],
    employer: [{ name: '健康保険料(会社負担分)', amount: h }, { name: '厚生年金保険料(会社負担分)', amount: p }, { name: '雇用保険料(会社負担分)', amount: 1700.5 }],
    attendances: [{ name: '遅刻・早退', time: 0, amount: 0 }, { name: '欠勤', time: 0, amount: 0 }], overtime: [{ name: '時間外労働', time: Math.round(ot / 25), amount: ot, code: null }], remark: null }; };
const bon = (i) => ({ name: nm(i), emp_num: num(i), fixed: true, gross: 160000, taxable: 160000, deduct: 27741, net: 132259, payments: [{ name: '賞与', amount: 160000 }], deductions: [{ name: '健康保険料', amount: 8064 }, { name: '厚生年金保険料', amount: 14640 }, { name: '雇用保険料', amount: 800 }, { name: '所得税', amount: 4237 }], employer: [{ name: '健康保険料(会社負担分)', amount: 8064 }], attendances: [], overtime: [], remark: null });
const PD = Array.from({ length: 10 }, (_, m) => '2026-' + String(m + 1).padStart(2, '0') + '-27');
const rowsOf = (kind, pd) => Array.from({ length: N }, (_, i) => ({ emp_id: i + 1, data: kind === 'salary' ? sal(pd, i) : bon(i) }));
const months = PD.map((pd) => ({ kind: 'salary', pay_date: pd, n: N, gross: 1, unfixed: 0 })).concat([{ kind: 'bonus', pay_date: '2026-06-30', n: N, gross: 1, unfixed: 0 }]);
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', acceptDownloads: true });
const CLOCK = new Date('2026-11-20T09:00:00+09:00'), routes = FX.routesFor({ ym: '2026-11', now: CLOCK, tab: 'run', start: 'confirmed', bonus: true }), outside = [], calls = [];
routes.db.profiles.forEach((p) => { p.data.freee_emp_num = num(+p.staff_id.slice(2) - 1); });
await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); if (u.origin === srv.url || u.origin === FX.URL) return r.fallback(); outside.push(u.origin); return r.abort(); });
for (const r of routes) await ctx.route(r.match, r.handle);
await ctx.route(FX.URL + '/rest/v1/rpc/payroll_*', (r) => {
  const n = r.request().url().split('/').pop(), p = JSON.parse(r.request().postData() || '{}'), js = (o) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
  if (r.request().method() === 'OPTIONS') return r.fallback();
  if (/log$/.test(n)) calls.push([n, p]);
  if (n === 'payroll_freee_slips_months') return js({ ok: true, months });
  if (n === 'payroll_freee_slips_get') return js({ ok: true, rows: rowsOf(p.p_kind, p.p_pay_date) });
  return r.fallback();
});
await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, FX.storageFor({ tab: 'run' }));
const page = await ctx.newPage(); await page.clock.setFixedTime(CLOCK);
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/payroll_pin_status|payroll_ytd_get/.test((m.location() || {}).url || '')) errors.push(m.text()); });
await page.goto(srv.url + '/payroll.html');
await page.click('.tabs [data-tab="forms"]');
await page.waitForSelector('#ff-from');
await page.screenshot({ path: path.join(OUT, 'tab.png'), fullPage: true });
async function csv(what) { const [d] = await Promise.all([page.waitForEvent('download'), page.click(`[data-act="ff-go"][data-what="${what}"][data-how="csv"]`)]); const f = path.join(OUT, what + '.csv'); await d.saveAs(f); await page.waitForSelector('#p-main .band.ok, #p-main .band.warn'); return [d.suggestedFilename(), fs.readFileSync(f, 'utf8')]; }
async function pdf(what) {
  const n0 = await page.evaluate(() => window.__printed || 0);
  await page.click(`[data-act="ff-go"][data-what="${what}"][data-how="pdf"]`);
  await page.waitForFunction((n) => (window.__printed || 0) > n, n0);
  const over = await page.evaluate(() => [...document.querySelectorAll('#p-print .ffp')].length);
  const f = path.join(OUT, what + '.pdf'); await page.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint'))); await page.waitForFunction(() => !document.querySelector('#p-print .ffp'));
  return [over, pdfPages(f)];
}
const [ln, lc] = await csv('ledger');
t('賃金台帳の CSV: freee の10か月・賞与・自社の11月がつながる', /^﻿?,2026年1月 給与,/.test(lc) && lc.includes('2026年11月 給与') && lc.includes('2026年6月 賞与') && /wage-ledger-2026-01-2026-12\.csv$/.test(ln), [ln, lc.slice(0, 300)]);
t('書き出しの記録は自社の確定した月に残る', calls.some((c) => c[0] === 'payroll_export_log' && c[1].p_kind === 'ledger' && c[1].p_ym === '2026-11'), calls);
const lp = await pdf('ledger'); t('賃金台帳の PDF: 1人1枚（分かれない・はみ出さない）', lp[0] === lp[1] && lp[0] >= N, lp);
const sp0 = await pdf('salary'); t('給与明細一覧表（自社の11月）の PDF', sp0[0] === sp0[1], sp0);
await page.selectOption('#ff-sal', 'f:2026-10-27');
const [, sc] = await csv('salary'); t('給与明細一覧表の CSV: 人が横・項目が縦', sc.split('\r\n')[0].split(',').length === N + 1 && sc.includes('\r\n基本給,'));
const sp = await pdf('salary'); t('給与明細一覧表（freee の10月・18人）は2枚', sp[0] === 2 && sp[1] === 2, sp);
await csv('bonus'); const bp = await pdf('bonus'); t('賞与明細一覧表は2枚', bp[0] === 2 && bp[1] === 2, bp);
t('印刷の後に紙の中身を消す', await page.evaluate(() => document.getElementById('p-print').textContent === ''));
t('画面のエラー 0・外への通信 0', !errors.length && !outside.length, [errors, outside]);
await browser.close(); srv.close && srv.close();
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
