/* check/support_free_e2e.mjs — 入居者マスタの「支援経過（自由記載）」と、全項目を印刷の紙の薬剤情報の脚注（2026-12-08 本人指示）を、
 * 本物の画面（resident-master.html）と架空の入居者で通して確かめる。
 *
 *   node check/support_free_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること:
 *   1. 詳細画面に「支援経過（自由記載）」の欄が支援経過の直後に出て、書いた文が改行・字下げのまま出る
 *   2. 編集画面の空欄に書いて保存すると、saveResident の record に supportFree が書いたまま（末尾の改行だけ外して）載る
 *   3. 「印刷しない欄」で選ぶと、その欄だけ紙に出ない（画面には出る）。選ばなければ紙に出る
 *   4. 薬剤情報の脚注: 画面は「＊＝薬剤師が未確認の効能」、紙は「＊ 最新情報はお薬手帳等を確認してください」だけ
 * ★架空データだけ（CLAUDE.md §2-1）。通信は全部横取りし、外へは出ない。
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

const FREE = '　見本の自由記載です。\n  字下げした2行目\n\n空行の後の4行目';
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
async function run(extra) {
  const saved = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    let res = fx.respond(body);
    if (body.action === 'getResident' && res && res.ok && res.record) Object.assign(res.record, extra || {});
    if (body.action === 'saveResident') { saved.push(body); res = { ok: true, record: Object.assign({}, body.record, { updatedAt: new Date().toISOString() }) }; }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, fx.storage);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 200)));
  p.on('dialog', (d) => d.accept().catch(() => {}));
  await p.goto(srv.url + '/resident-master.html', { waitUntil: 'load' });
  await p.waitForFunction(() => Array.isArray(window.roster) && window.roster.length >= 6, null, { timeout: 20000 });
  /* 架空の2人目（i=1）は未確認の効能の薬（架空錠B・見本カプセルY）だけ＝脚注の＊が付く */
  const id = await p.evaluate(() => String(window.roster[1].id));
  await p.evaluate((x) => window.openResident(x), id);
  await p.waitForFunction(() => { const v = document.getElementById('sc-view'); return v && v.classList.contains('on') && /支援経過（自由記載）/.test(v.textContent); }, null, { timeout: 15000 });
  return { p, ctx, saved, errors, id };
}
const secOf = (p, lbl) => p.evaluate((l) => {
  const x = Array.from(document.querySelectorAll('#sc-view .sec-lbl')).find((e) => e.textContent.trim() === l);
  if (!x) return null;
  const s = x.parentElement;
  return { text: (s.querySelector('.fulltext') || {}).textContent, disp: getComputedStyle(s).display, nop: s.getAttribute('data-nop') };
}, lbl);

try {
  /* 1. 詳細画面 */
  let r = await run({ supportFree: FREE });
  const order = await r.p.$$eval('#sc-view .sec-lbl', (els) => els.map((e) => e.textContent.trim()));
  const iS = order.indexOf('支援経過'), iF = order.indexOf('支援経過（自由記載）');
  t('★詳細画面に「支援経過（自由記載）」が支援経過の直後に出る', iS >= 0 && iF === iS + 1, order);
  const sv = await secOf(r.p, '支援経過（自由記載）');
  t('★書いた文が改行・字下げのまま出る', sv && sv.text === FREE, sv);
  const ws = await r.p.evaluate(() => { const x = Array.from(document.querySelectorAll('#sc-view .sec-lbl')).find((e) => e.textContent.trim() === '支援経過（自由記載）'); return getComputedStyle(x.parentElement.querySelector('.fulltext')).whiteSpace; });
  t('★改行を残す書き方（pre-wrap）', ws === 'pre-wrap', ws);

  /* 4. 薬剤情報の脚注（架空の辞書の未確認の行で＊が付く） */
  await r.p.waitForFunction(() => !!document.querySelector('#sc-view .meds2-ft'), null, { timeout: 15000 });
  const ftScreen = await r.p.$eval('#sc-view .meds2-ft', (e) => e.innerText.trim());
  t('★画面の脚注は「＊＝薬剤師が未確認の効能」だけ', ftScreen === '＊＝薬剤師が未確認の効能', ftScreen);
  await r.p.emulateMedia({ media: 'print' });
  const ftPrint = await r.p.$eval('#sc-view .meds2-ft', (e) => e.innerText.trim());
  const freePrint = await secOf(r.p, '支援経過（自由記載）');
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await r.p.screenshot({ path: path.join(shots, 'print-full.png'), fullPage: true }); }
  await r.p.emulateMedia({ media: 'screen' });
  t('★紙の脚注は「＊ 最新情報はお薬手帳等を確認してください」だけ（未確認の凡例は出さない）', ftPrint === '＊ 最新情報はお薬手帳等を確認してください', ftPrint);
  t('★選んでいなければ自由記載の欄は紙に出る', freePrint && freePrint.disp !== 'none' && !freePrint.nop, freePrint);
  if (shots) await r.p.screenshot({ path: path.join(shots, 'view.png'), fullPage: true });

  /* 2. 編集画面で書いて保存 */
  await r.p.evaluate(() => document.getElementById('editBtn').click());
  await r.p.waitForSelector('#supportFreeTa', { timeout: 10000 });
  const taVal = await r.p.$eval('#supportFreeTa', (e) => e.value);
  t('★編集画面の空欄に今の文が入っている', taVal === FREE, taVal);
  const taH = await r.p.$eval('#supportFreeTa', (e) => e.getBoundingClientRect().height);
  t('★空欄は書きやすい広さ（240px 以上）', taH >= 240, taH);
  const NEW = '  新しく書いた文\n二行目\n\n';
  await r.p.fill('#supportFreeTa', NEW);
  if (shots) await (await r.p.$('#supportFreeTa')).screenshot({ path: path.join(shots, 'edit.png') });
  await r.p.evaluate(() => window.saveResident());
  await r.p.waitForFunction(() => document.getElementById('sc-view').classList.contains('on'), null, { timeout: 15000 }).catch(() => {});
  const sent = r.saved.map((b) => b.record && b.record.supportFree);
  t('★保存の record に書いたまま載る（先頭の字下げは残し、末尾の改行だけ外す）', sent.length === 1 && sent[0] === '  新しく書いた文\n二行目', sent);
  t('画面の JS エラーなし', r.errors.length === 0, r.errors);
  await r.ctx.close();

  /* 3. 印刷しない欄で選んだ時 */
  r = await run({ supportFree: FREE, printHide: { secs: ['supportFree'] } });
  const hv = await secOf(r.p, '支援経過（自由記載）');
  t('★選んだ欄に「印刷しない」の印が付き、画面には出る', hv && hv.nop === '1' && hv.disp !== 'none', hv);
  await r.p.emulateMedia({ media: 'print' });
  const hp = await secOf(r.p, '支援経過（自由記載）');
  const sp = await secOf(r.p, '支援経過');
  await r.p.emulateMedia({ media: 'screen' });
  t('★紙には出ない', hp && hp.disp === 'none', hp);
  t('★支援経過（日付つき）の欄は伏せない', sp && sp.disp !== 'none', sp);
  await r.p.evaluate(() => document.getElementById('editBtn').click());
  await r.p.waitForSelector('input[data-psec="supportFree"]', { timeout: 10000 });
  t('★編集画面の「印刷しない欄」に選択肢があり、チェックが入っている', await r.p.$eval('input[data-psec="supportFree"]', (e) => e.checked && /支援経過（自由記載）/.test(e.parentElement.textContent)));
  t('画面の JS エラーなし（印刷しない欄）', r.errors.length === 0, r.errors);
  await r.ctx.close();

  /* 4b. 1行目を空けた文は、開き直しても空行が減らない（textarea の頭の改行を捨てる決まりへの守り・反証レビュー 2026-12-08）。長さの上限 */
  const LEAD = '\n\n二行空けた文';
  r = await run({ supportFree: LEAD });
  await r.p.evaluate(() => document.getElementById('editBtn').click());
  await r.p.waitForSelector('#supportFreeTa', { timeout: 10000 });
  const lv = await r.p.$eval('#supportFreeTa', (e) => e.value);
  t('★1行目を空けた文が、編集画面でも空行のまま入る', lv === LEAD, lv);
  await r.p.evaluate(() => window.saveResident());
  await r.p.waitForTimeout(300);
  const ls = r.saved.map((b) => b.record && b.record.supportFree);
  t('★開いて保存しても先頭の空行は減らない', ls.length === 1 && ls[0] === LEAD, ls);
  t('★長さの上限（maxlength 5000）', await r.p.evaluate(() => { const ta = document.getElementById('supportFreeTa'); return !ta || ta.maxLength === 5000; }));
  await r.ctx.close();

  /* 5. 何も書いていない方 */
  r = await run({});
  const ev = await secOf(r.p, '支援経過（自由記載）');
  t('★書いていない方も欄は出る（空欄）', ev && ev.text.trim() === '', ev);
  await r.ctx.close();
} catch (e) {
  fail++; console.log('  ✗ 試験が途中で止まりました  → ' + String(e && e.stack || e).slice(0, 600));
} finally {
  await browser.close();
  srv.close();
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
