/* check/yakujo_metric_e2e.mjs — 入居者マスタ「📥 薬情の取り込み」の一致率の注意（2026-12-06 本人指示・値は仮置き）を、
 * 本物の画面（resident-master.html）と架空の記録で通して確かめる。
 *
 *   node check/yakujo_metric_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること:
 *   1. 端末の一致率の記録（yj_metrics）が目安を下回っていると、取り込みを開いた時（ファイルを選ぶ前）に注意の帯が見える
 *   2. 目安以上の記録・記録0件では帯を出さない
 *   3. 帯の文字と地の差は 4.5:1 以上・iPhone の幅で横にはみ出さない
 *   4. 帯は印刷に出ない（取り込みの窓ごと印刷しない）
 * ★架空データだけ（記録は数と日時だけ）。通信は全部横取りし、外へは出ない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, parseArgs, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || '';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const rec = (i, match, fixed) => ({ at: '2026-11-' + String(1 + i).padStart(2, '0') + 'T01:00:00.000Z', rows: 5, match, fixed, name: fixed, dose: 0, unit: 0, time: 0, other: 0 });
const LOW = JSON.stringify({ v: 1, list: Array.from({ length: 8 }, (_, i) => rec(i, i % 2 === 0, 2)) });
const HIGH = JSON.stringify({ v: 1, list: Array.from({ length: 8 }, (_, i) => rec(i, true, 0)) });

const lum = (rgb) => { const c = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
const open = async (metrics, viewport) => {
  const ctx = await browser.newContext({ viewport: viewport || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    const res = body.action === 'medCand' && body.op === 'ping' ? { ok: true, build: 'check 反映記録' } : fx.respond(body);
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  const st = Object.assign({}, fx.storage);
  if (metrics !== null) st.yj_metrics = metrics;
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, st);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 200)));
  await p.goto(srv.url + '/resident-master.html', { waitUntil: 'load' });
  await p.waitForFunction(() => Array.isArray(window.roster) && window.roster.length >= 6, null, { timeout: 20000 });
  await p.evaluate(() => window.yjOpen_());
  await p.waitForSelector('#mYakujo.on', { timeout: 5000 });
  return { ctx, p, errors };
};
const band = (p) => p.evaluate(() => { const w = document.getElementById('yjMetWarn'), r = w.getBoundingClientRect(), cs = getComputedStyle(w);
  return { hidden: w.hidden, shown: r.width > 0 && r.height > 0, text: w.textContent, fg: cs.color, bg: cs.backgroundColor, right: r.right, vw: document.documentElement.clientWidth,
    before: !!(w.compareDocumentPosition(document.getElementById('yjBody')) & Node.DOCUMENT_POSITION_FOLLOWING), met: document.getElementById('yjMetric').textContent }; });

try {
  /* 1. 低い記録 */
  let o = await open(LOW);
  let b = await band(o.p);
  t('★低い記録: 取り込みを開いた時（ファイルを選ぶ前）に注意の帯が見える', !b.hidden && b.shown && /^⚠ 直近 8 件の読み取りの一致が下がっています/.test(b.text), b);
  t('★名簿の一致 50%・直さずに使えた行 60% と目安を書く', /名簿の一致 50%（目安 90% 以上）/.test(b.text) && /直さずに使えた行 60%（目安 80% 以上）/.test(b.text), b.text);
  t('帯は一致率の欄の下・取り込みの本文の上', b.before && /^直近 8 件/.test(b.met), b);
  const cr = ratio(b.fg, b.bg);
  t('★帯の文字と地の差は 4.5:1 以上', cr >= 4.5, { cr, fg: b.fg, bg: b.bg });
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await o.p.screenshot({ path: path.join(shots, 'yj-metric-warn.png') }); }
  await o.p.emulateMedia({ media: 'print' });
  const pv = await o.p.evaluate(() => getComputedStyle(document.getElementById('mYakujo')).display);
  t('★印刷では取り込みの窓ごと出ない（帯も紙に出ない）', pv === 'none', pv);
  t('画面の JS エラーなし（低い記録）', o.errors.length === 0, o.errors);
  await o.ctx.close();

  /* 2. 目安以上の記録・記録0件 */
  o = await open(HIGH); b = await band(o.p);
  t('★目安以上の記録: 帯を出さない', b.hidden && !b.shown && b.text === '', b);
  await o.ctx.close();
  o = await open(null); b = await band(o.p);
  t('★記録0件: 帯を出さない（欄は「まだ記録がありません」）', b.hidden && !b.shown && b.met === 'まだ記録がありません', b);
  await o.ctx.close();

  /* 3. iPhone の幅 */
  o = await open(LOW, { width: 375, height: 812 }); b = await band(o.p);
  t('★iPhone の幅（375px）: 帯が見え、横にはみ出さない', b.shown && b.right <= b.vw + 0.5, { right: b.right, vw: b.vw });
  if (shots) await o.p.screenshot({ path: path.join(shots, 'yj-metric-warn-iphone.png') });
  await o.ctx.close();
} catch (e) {
  fail++; console.log('  ✗ 途中で止まった: ' + String(e && e.message || e).split('\n')[0]);
} finally {
  await browser.close();
  await srv.close();
}
console.log('\n合計: 成功 ' + pass + '・失敗 ' + fail);
process.exit(fail ? 1 : 0);
