/* check/accident_city_e2e.mjs — 事故報告書の「市への報告の下書き」（2026-12-13 本人指示）の通し試験
 *   node check/accident_city_e2e.mjs
 * 本物の Chromium で accident-report.html を開き（通信は check/fixtures/accident-report.mjs の架空の応答だけ・外へは出ない）、
 *   1. 一覧の画面の期限の行に「市への報告が要る」の札が出る
 *   2. メニューの札の控え（acc_menu_due）に c1（市への第1報の期限の日付だけ・due の内数）が入る
 *   3. 入院の第1報を開くと、市への報告の下書きの欄に「要る」の理由・様式の版・出典のリンク（新しいタブ）が出る
 *   4. 「Word で書き出す（下書き）」で .docx がこの端末へ保存され、ファイル名に氏名が無く、中身が Word の形（3つの部品）で様式の欄が入る
 *   5. 印刷の見た目に下書きの欄が出ない・画面のエラー 0
 *   6. 「この報告を市へ出した」を付けると出した日（今日）・方法・受付の控えの欄が出て、保存の本文に入り、期限の行から第1報が消え、
 *      期間のまとめに「市への報告 n件・出し遅れ n件」が出る（2026-12-16 本人指示）
 * ★架空データだけ。check/out/accident_city/ に絵とファイルを残す。 */
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';
import * as FX from './fixtures/accident-report.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'accident_city'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };
const FIRST = 'a0000000-0000-4000-8000-000000000001';

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', acceptDownloads: true });
  const log = [];
  for (const rt of FX.routesFor({ log })) await ctx.route(rt.match, rt.handle);
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, FX.storage);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(server.url + '/accident-report.html');
  await page.waitForFunction(() => typeof chainState !== 'undefined' && chainState === 'ok' && typeof dbState !== 'undefined' && dbState === 'ok', null, { timeout: 20000 });

  console.log('\n— 1. 一覧の画面の札 —');
  const due = await page.evaluate(() => document.getElementById('a-due').innerText);
  t('期限の行に「市への報告が要る」の札', /市への報告が要る/.test(due), due);
  await page.locator('#a-due').screenshot({ path: path.join(OUT, '0-due.png') });

  console.log('\n— 2. メニューの札の控え —');
  const md = await page.evaluate(() => localStorage.getItem('acc_menu_due'));
  let mo = null; try { mo = JSON.parse(md); } catch (e) { mo = null; }
  t('控えに c1 が入り、日付だけで due の内数', mo && Array.isArray(mo.c1) && mo.c1.length >= 1 && mo.c1.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && mo.due.indexOf(d) >= 0), md);
  t('控えに氏名・番号は入らない', md && !/見本|架空|K00|a0000/.test(md), md);

  console.log('\n— 3. 下書きの欄 —');
  await page.click('#a-due [data-aid="' + FIRST + '"]');
  await page.waitForFunction((id) => typeof draft !== 'undefined' && draft && String(draft.id) === id && !loading, FIRST, { timeout: 15000 });
  const city = await page.evaluate(() => document.getElementById('a-city').innerText);
  t('「市への報告が要る事故」と理由（入院・救急搬送）', /要る/.test(city) && /入院/.test(city) && /救急搬送/.test(city), city);
  t('様式の版（施設情報の版の日付）と確かめた日', /2020年4月1日/.test(city) && /確かめた/.test(city), city);
  t('出典のリンクは新しいタブで開く', await page.evaluate(() => { const a = document.querySelector('#a-city a[href^="https://"]'); return !!a && a.target === '_blank' && /noopener/.test(a.rel); }));
  t('第1報の期限の行', /第1報/.test(city), city);
  await page.locator('#a-city').screenshot({ path: path.join(OUT, '1-city.png') });

  console.log('\n— 4. Word の書き出し —');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('#a-docx')]);
  const name = dl.suggestedFilename();
  const file = path.join(OUT, 'draft.docx');
  await dl.saveAs(file);
  t('ファイル名は .docx で、氏名を含まない', /\.docx$/.test(name) && !/架空|花子|K001/.test(name), name);
  let info = null;
  try {
    info = JSON.parse(execFileSync('python3', ['-I', '-c', 'import sys,zipfile,json;z=zipfile.ZipFile(sys.argv[1]);d=z.read("word/document.xml").decode();print(json.dumps({"n":z.namelist(),"ok":z.testzip() is None,"has":["事故状況" in d,"入院" in d,"■" in d,"再発防止策" in d]}))', file], { encoding: 'utf8' }));
  } catch (e) { info = { err: String(e) }; }
  t('Word の部品3つがそろい、壊れていない', info && info.ok === true && ['[Content_Types].xml', '_rels/.rels', 'word/document.xml'].every((x) => info.n.indexOf(x) >= 0), info);
  t('中身に様式の欄と選んだ印（■）が入る', info && info.has && info.has.every(Boolean), info);
  t('書き出しても端末の控えに報告の中身を残さない', await page.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const v = localStorage.getItem(localStorage.key(i)) || ''; if (/架空 花子|事故状況/.test(v)) return false; } return true; }));

  console.log('\n— 5. 印刷と画面のエラー —');
  await page.emulateMedia({ media: 'print' });
  t('印刷では下書きの欄を出さない', await page.evaluate(() => getComputedStyle(document.getElementById('a-city')).display === 'none'));
  await page.emulateMedia({ media: 'screen' });

  console.log('\n— 6. 市へ出した記録と出し遅れ —');
  t('印を付ける前は出した日などの欄は隠れている', await page.evaluate(() => document.getElementById('a-sent-rec').hidden === true && getComputedStyle(document.getElementById('a-sent-rec')).display === 'none'));
  await page.check('#a-sent');
  const today = await page.evaluate(() => today_());
  t('印を付けると欄が出て、出した日に今日が入る', await page.evaluate((td) => !document.getElementById('a-sent-rec').hidden && document.getElementById('a-sent-on').value === td, today));
  await page.selectOption('#a-sent-how', 'email');
  await page.fill('#a-sent-note', '受付番号 ZZ-0001');
  await page.locator('#a-bar').screenshot({ path: path.join(OUT, '6-sent.png') });
  await page.emulateMedia({ media: 'print' });
  t('印刷では出した記録の欄を出さない（印刷の見た目で隠れる・紙の枠の中身にも受付の控えが無い）', await page.evaluate(() => getComputedStyle(document.getElementById('a-sent-rec')).display === 'none'
    && !document.getElementById('a-print').contains(document.getElementById('a-sent-rec')) && document.getElementById('a-print').innerHTML.indexOf('ZZ-0001') < 0));
  await page.emulateMedia({ media: 'screen' });
  const n0 = log.length;
  await page.click('#a-save');
  await page.waitForFunction(() => /保存しました/.test(document.getElementById('toast') ? document.getElementById('toast').innerText : ''), null, { timeout: 15000 });
  const sv = log.slice(n0).find((x) => x.name === 'acc_save');
  const sd = sv && sv.body && sv.body.p_row && sv.body.p_row.data;
  t('保存の本文に印・出した日・方法・受付の控えが入る', sd && sd.sent === true && sd.sentOn === today && sd.sentHow === 'email' && sd.sentNote === '受付番号 ZZ-0001', sd);
  await page.waitForFunction(() => chainState === 'ok' && chains.some((c) => c.firstSentOn), null, { timeout: 15000 }).catch(() => {});
  const fs1 = await page.evaluate((id) => { const c = chains.find((x) => x.rowIds.indexOf(id) >= 0); return c ? c.firstSentOn : null; }, FIRST);
  t('読み直した期限の材料で、この事故の第1報を出した日が今日になる', fs1 === today, fs1);
  const mo2 = await page.evaluate(() => JSON.parse(localStorage.getItem('acc_menu_due') || 'null'));
  t('メニューの控えの c1 から、出したこの事故の第1報の期限が外れる', mo2 && Array.isArray(mo2.c1) && mo2.c1.length === mo.c1.length - 1, { before: mo.c1, after: mo2 && mo2.c1 });
  const ph = await page.evaluate(() => { const ch = chains, o = statsOpts_(); const st = C.periodStats(ch, C.addMonths(today_().slice(0, 7), -2), today_().slice(0, 7), o); return C.periodHtml(st); });
  t('期間のまとめに「市への報告 n件・出し遅れ n件」が出る（氏名・受付の控えは出さない）', /市への報告 \d+件・出し遅れ \d+件/.test(ph) && ph.indexOf('ZZ-0001') < 0 && !/架空/.test(ph), ph.slice(0, 600));
  t('画面のエラー 0', errs.length === 0, errs);
  fs.writeFileSync(path.join(OUT, 'name.txt'), name);
  await ctx.close();
} finally {
  await browser.close();
  await server.close();
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
if (fail) process.exitCode = 1;
