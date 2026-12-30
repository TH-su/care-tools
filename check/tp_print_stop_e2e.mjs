/* check/tp_print_stop_e2e.mjs — 個別機能訓練計画書をブラウザのメニューから刷る時の止めを本物の画面で通す試験（2026-12-30 本人指示）
 *   node check/tp_print_stop_e2e.mjs
 * 材料は check/fixtures/training-plan.mjs の架空の2名。ネットへは出ない。
 * 確かめること: 施設情報を読めている時はメニューから刷っても紙がそのまま出る（計画書・書類一式）・
 *   本当の印刷（PDF）でも同じ・前の印刷の印が残っていても正しい紙を隠さない・
 *   印刷プレビューを離れたら紙を捨て、ほかの方の画面から刷っても前の方の紙が出ない・
 *   施設情報を読めていない時は「印刷」のボタンで刷らず、メニューから刷っても紙を隠して理由の文だけを出す・刷り終えたら元に戻る・画面の例外 0 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { loadPlaywright, startServer, pdfPages } from './lib.mjs';
import * as fx from './fixtures/training-plan.mjs';
const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + String(JSON.stringify(e)).slice(0, 700)); } }
const srv = await startServer(repoDir), browser = await loadPlaywright().chromium.launch();
const errs = [];
async function open(noFacility) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route(fx.match, (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { b = {}; }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(fx.respond(b)) });
  });
  for (const rt of fx.routes) await ctx.route(rt.match, rt.handle);
  if (noFacility) await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 500, contentType: 'text/plain', body: 'check: unreadable' }));
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, fx.storage);
  const page = await ctx.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(srv.url + '/training-plan.html');
  await page.waitForSelector('button[data-id="T01"]');
  return page;
}
const sheet = async (page) => {
  await page.click('button[data-id="T01"]');
  await page.waitForFunction(() => document.getElementById('scr-edit').classList.contains('on'));
  await page.click('.bnav button[data-scr="scr-print"]');
  await page.waitForSelector('#sheetHost .tp-sheet');
};
/* メニューからの印刷の真似: 印刷の前の出来事 → 紙の見た目で測る → 印刷の後の出来事 */
const menuPrint = async (page, hostSel) => {
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  await page.emulateMedia({ media: 'print' });
  const r = await page.evaluate((sel) => ({ stop: document.body.classList.contains('tp-print-stop'), host: getComputedStyle(document.querySelector(sel)).display,
    msg: getComputedStyle(document.getElementById('tpPrintStop')).display, text: document.getElementById('tpPrintStop').textContent }), hostSel);
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  r.after = await page.evaluate(() => ({ stop: document.body.classList.contains('tp-print-stop'), text: document.getElementById('tpPrintStop').textContent, scr: getComputedStyle(document.getElementById('tpPrintStop')).display, toast: (document.getElementById('toast') || {}).textContent || '' }));
  return r;
};

/* 本当の印刷（PDF にする）を通し、ページ数と紙の字を返す。字を読む道具（pdftotext）が無い環境では字は null */
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-print-stop-'));
let pdfN = 0;
const realPrint = async (page) => {
  const f = path.join(TMP, 'p' + (++pdfN) + '.pdf');
  await page.emulateMedia({ media: null });   /* 手前の測り方で画面の見た目に固定したままだと、紙でなく画面が刷られる */
  await page.pdf({ path: f, printBackground: true });
  let text = null;
  try { text = execFileSync('pdftotext', [f, '-'], { encoding: 'utf8' }); } catch (e) { text = null; }
  return { pages: pdfPages(f), text };
};

/* 1. 施設情報を読めている時 */
{
  const page = await open(false);
  await sheet(page);
  const rp = await realPrint(page);
  t('施設情報を読めている時: 本当の印刷でも計画書の紙が出る（止めの文は入らない）', rp.pages >= 1 && (rp.text === null || (!/印刷できません/.test(rp.text) && /架空/.test(rp.text))), { pages: rp.pages, text: rp.text && rp.text.slice(0, 80) });
  /* 「印刷の後」の出来事が来なかった時の残り: 印が残っていても、次の正しい印刷で紙を隠さない */
  await page.evaluate(() => { document.body.classList.add('tp-print-stop'); document.getElementById('tpPrintStop').textContent = '古い文'; });
  const stuck = await menuPrint(page, '#sheetHost');
  t('前の印刷の印が残っていても、刷ってよい時は紙を隠さない', !stuck.stop && stuck.host !== 'none' && stuck.text === '', stuck);
  const a = await menuPrint(page, '#sheetHost');
  t('施設情報を読めている時: メニューから刷っても計画書の紙がそのまま出る（止めの文は出ない）', !a.stop && a.host !== 'none' && a.msg === 'none' && a.text === '', a);
  await page.click('.bnav button[data-scr="scr-kasan"]');
  await page.waitForSelector('#pkWho option[value="T02"]', { state: 'attached' });
  await page.selectOption('#pkWho', 'T02');
  await page.click('#btnPkMake');
  await page.waitForSelector('#packHost .pk-page');
  const b = await menuPrint(page, '#packHost');
  t('施設情報を読めている時: メニューから刷っても書類一式の紙がそのまま出る', !b.stop && b.host !== 'none' && b.msg === 'none', b);
  await page.context().close();
}
/* 3. ほかの方へ移った後に、前の方の紙を出さない（2026-12-30 本人指示）。施設情報は読めている */
{
  const page = await open(false);
  await sheet(page);
  const first = await page.evaluate(() => document.querySelector('#sheetHost .tp-sheet').textContent.replace(/\s+/g, '').slice(0, 4000));
  await page.click('.bnav button[data-scr="scr-list"]');
  t('印刷プレビューを離れたら、紙の置き場を空にする', await page.evaluate(() => !document.getElementById('sheetHost').firstChild), null);
  const onList = await realPrint(page);
  t('一覧からメニューで刷っても、前の方の紙は出ない', onList.text === null || !/計画書|報告書/.test(onList.text.replace(/個別機能訓練計画書は/g, '')) || !/作成日/.test(onList.text), { pages: onList.pages, text: onList.text && onList.text.slice(0, 160) });
  await page.click('button[data-id="T02"]');
  await page.waitForFunction(() => document.getElementById('scr-edit').classList.contains('on'));
  const onEdit = await menuPrint(page, '#sheetHost');
  t('別の方の編集の画面からメニューで刷ると、紙は出さず「印刷」の画面から刷るよう知らせる', onEdit.stop && onEdit.msg === 'block' && /「印刷」の画面を開いてから/.test(onEdit.text) && onEdit.after.text === '' && !onEdit.after.stop, onEdit);
  const rp = await realPrint(page);
  t('別の方の編集の画面からの本当の印刷は、知らせの文だけの1ページ', rp.pages === 1 && (rp.text === null || /この画面は印刷できません/.test(rp.text) && !/作成日/.test(rp.text)), { pages: rp.pages, text: rp.text && rp.text.slice(0, 160) });
  await page.click('.bnav button[data-scr="scr-print"]');
  await page.waitForSelector('#sheetHost .tp-sheet');
  const second = await page.evaluate(() => document.querySelector('#sheetHost .tp-sheet').textContent.replace(/\s+/g, '').slice(0, 4000));
  const ok = await menuPrint(page, '#sheetHost');
  t('別の方の印刷の画面では、その方の紙がそのまま出る（前の方の紙ではない）', !ok.stop && ok.host !== 'none' && second !== first && second.length > 100, { stop: ok.stop, same: second === first });
  await page.context().close();
}
/* 2. 施設情報を読めていない時 */
{
  const page = await open(true);
  await sheet(page);
  await page.click('#btnPrint').catch(() => {});
  await page.waitForTimeout(400);
  t('施設情報を読めていない時:「印刷」のボタンでは刷らない（今までどおり）', await page.evaluate(() => !window.__printed), null);
  const a = await menuPrint(page, '#sheetHost');
  t('施設情報を読めていない時: メニューから刷ると、計画書の紙を隠して理由の文だけを出す', a.stop && a.host === 'none' && a.msg === 'block' && /施設情報.*印刷できません/.test(a.text), a);
  t('刷り終えたら元に戻り、画面にも理由を知らせる（止めの文は画面に残さない）', !a.after.stop && a.after.text === '' && a.after.scr === 'none' && /印刷できません/.test(a.after.toast), a.after);
  const rp = await realPrint(page);
  t('施設情報を読めていない時: 本当の印刷は理由の文だけの1ページになり、刷った後に印が残らない', rp.pages === 1 && (rp.text === null || (/印刷できません/.test(rp.text) && !/架空/.test(rp.text))) && await page.evaluate(() => !document.body.classList.contains('tp-print-stop')), { pages: rp.pages, text: rp.text && rp.text.slice(0, 120) });
  const again = await menuPrint(page, '#sheetHost');
  t('もう一度メニューから刷っても同じに止まる', again.stop && again.host === 'none', again);
  await page.context().close();
}
t('画面の例外 0', errs.length === 0, errs);
await browser.close(); await srv.close();
try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (e) { /* 片付けられなくても試験の結果は変えない */ }
console.log('\nメニューから刷る時の止めの通しの試験: ' + pass + ' 件成功・' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
