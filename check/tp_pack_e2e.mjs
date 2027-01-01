/* check/tp_pack_e2e.mjs — 個別機能訓練計画書の「書類一式」を本物の画面で通す試験（2026-12-30 本人指示）
 *   node check/tp_pack_e2e.mjs [--shots <保存先>]
 * 材料は check/fixtures/training-plan.mjs の架空の2名（T02 が書類一式の材料）。共通 DB の口（tp_eval_src）は試験の中の真似で答える（ネットへは出ない）。
 * 確かめること: 入口（加算のタブ）・運営指導で出す順に並ぶ・欠けた書類は1枚目の目次に「無し」・読めない月は「読めませんでした」（0回・無しと書かない）・
 *   共通 DB へ送るのは番号と期間だけ・氏名を端末と URL に残さない・印刷・閉じると紙が消える・ほかの画面へ移ると閉じる・遅れて届いた答えを捨てる・
 *   開いたまま現場の端末になったら作らない・画面の例外 0 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, ensureDir, FIXED_TIME } from './lib.mjs';
import * as fx from './fixtures/training-plan.mjs';
const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = parseArgs(process.argv.slice(2));
const OUT = ensureDir(path.resolve(String(args.shots || path.join(repoDir, 'check/out/tp_pack'))));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + String(JSON.stringify(e)).slice(0, 700)); } }
const NAME = '見本 花子', NAME2 = '見本花子';
const srv = await startServer(repoDir), browser = await loadPlaywright().chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.route(fx.match, (route) => {
  let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { b = {}; }
  route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(fx.respond(b)) });
});
for (const rt of fx.routes) await ctx.route(rt.match, rt.handle);
/* 共通 DB の真似の前に置く切り替え（後から足した route が先に当たる）: mode = ok（材料どおり）・forbid（断る）・slow（遅れて答える） */
const sent = []; let mode = 'ok', release = null;
await ctx.route('**/rest/v1/rpc/tp_eval_src', async (route) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  sent.push({ body: route.request().postData() || '', url: route.request().url() });
  if (mode === 'forbid') return route.fulfill({ status: 403, contentType: 'application/json', headers: cors, body: JSON.stringify({ code: '42501', message: 'check: forbidden' }) });
  if (mode === 'slow') await new Promise((r) => { release = r; });
  return route.fallback();
});
await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, fx.storage);
const page = await ctx.newPage(), errs = []; page.setDefaultTimeout(20000); page.on('pageerror', (e) => errs.push(e.message));
/* 時計を止める: 「直近2年」は今日から数えるので、止めないと材料の古い書類が期間の外へ出る日（2027-06-01）から落ちる。止める日は材料（check/fixtures/training-plan.mjs）と帳票の撮影が「今日」としている日（lib.FIXED_TIME）にそろえる */
await page.clock.setFixedTime(FIXED_TIME);
await page.goto(srv.url + '/training-plan.html');
await page.waitForSelector('button[data-id="T02"]');
const kasan = () => page.click('.bnav button[data-scr="scr-kasan"]');
const make = async (range) => {
  await page.waitForSelector('#pkWho option[value="T02"]', { state: 'attached' });
  await page.selectOption('#pkWho', 'T02');
  if (range) await page.selectOption('#pkRange', range);
  await page.click('#btnPkMake');
};

/* 1. 入口 */
await kasan();
await page.waitForSelector('#pkWho option[value="T02"]', { state: 'attached' });
const card = await page.evaluate(() => ({ shown: !document.getElementById('pkCard').hidden, opts: [...document.querySelectorAll('#pkRange option')].map((o) => o.textContent), hid: document.getElementById('packView').hidden }));
t('入口: 加算のタブに書類一式の箱が出て、期間（直近1年など）を選べ、作る前は紙が無い', card.shown && card.opts.some((x) => /直近1年/.test(x)) && card.opts.length >= 2 && card.hid, card);
await page.locator('#pkCard').screenshot({ path: path.join(OUT, '1_card.png') });

/* 2. 作る → 運営指導で出す順・目次の「無し」 */
await make('y2');
await page.waitForFunction(() => document.querySelectorAll('#packHost .pk-page').length >= 7);
const made = await page.evaluate(() => {
  const pages = [...document.querySelectorAll('#packHost .pk-page')];
  const kind = (pg) => pg.querySelector('.pk-toc') ? 'toc' : pg.querySelector('.tp-sheet, .sheet') ? 'sheet' : 'list';
  const toc = pages[0], cells = [...toc.querySelectorAll('td')].map((td) => ({ x: td.textContent, none: td.classList.contains('pk-none') }));
  return { n: pages.length, kinds: pages.map(kind), tocText: toc.textContent, none: cells.filter((c) => c.none).length, noneOk: cells.every((c) => c.none === (/^無し/.test(c.x) || c.x === '読めませんでした')),
    last2: pages.slice(-2).map((p) => p.textContent.slice(0, 400)), info: document.getElementById('pkInfo').textContent, open: document.body.classList.contains('pk-open'), scr: getComputedStyle(document.getElementById('scr-kasan')).display };
});
t('並び: 1枚目が目次・続いて計画書と評価・終わりに一覧の2枚', made.n === 7 && made.kinds.join(',') === 'toc,sheet,sheet,sheet,sheet,list,list', made.kinds);
t('目次: 欠けている書類は「無し」と出て太字の印が付き、計画書の無い期も行になる', made.none >= 5 && made.noneOk && /無し/.test(made.tocText) && /計画書が無い期|無し/.test(made.tocText), { none: made.none, ok: made.noneOk });
t('目次: 評価の時期がまだ来ていない期は「無し（評価の時期の前）」と出る（材料の3つ目の期）', /無し（評価の時期の前）/.test(made.tocText), made.none);
t('目次: 氏名は紙の中に出て、欠けの数の1行と綴じている順が付く', made.tocText.includes(NAME) && /「無し」/.test(made.tocText) && /居宅訪問/.test(made.last2[0]) && /月ごとの回数/.test(made.last2[1]), made.last2);
t('作っている間は紙だけを出す（加算の表を隠す）', made.open && made.scr === 'none' && made.info.includes('全 7点'), made.info);
await page.locator('#packHost .pk-page').first().screenshot({ path: path.join(OUT, '2_toc.png') });

/* 3. 共通 DB へ送るのは番号と期間だけ・氏名を端末と URL に残さない */
const bodies = sent.map((s) => { try { return JSON.parse(s.body); } catch (e) { return null; } });
t('共通 DB へ送るのは番号と期間の3つだけ（1回200日まで）', bodies.length >= 4 && bodies.every((b) => b && Object.keys(b).sort().join(',') === 'p_from,p_mid,p_to' && b.p_mid === 'T02' && (Date.parse(b.p_to) - Date.parse(b.p_from)) / 864e5 < 200), bodies);
const store = await page.evaluate(() => { const o = {}; for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) o[s.key(i)] = s.getItem(s.key(i)); return { o, url: location.href }; });
const leak = Object.keys(store.o).filter((k) => store.o[k].includes(NAME) || store.o[k].includes(NAME2) || /^pk|pack/i.test(k));
t('氏名を端末に残さない・書類一式の控えを端末に作らない・URL に番号も氏名も付けない', leak.length === 0 && !/T02|%E8%A6%8B/.test(store.url) && sent.every((s) => !decodeURIComponent(s.url).includes('見本')), { leak, url: store.url });

/* 4. 印刷 */
await page.click('#btnPkPrint');
await page.waitForFunction(() => window.__printed >= 1, null, { timeout: 15000 }).catch(() => {});
const pr = await page.evaluate(() => ({ n: window.__printed || 0, still: document.querySelectorAll('#packHost .pk-page').length }));
t('印刷: 印刷の窓を1回開き、紙はそのまま残る', pr.n === 1 && pr.still === 7, pr);
await page.emulateMedia({ media: 'print' });
const prt = await page.evaluate(() => ({ bar: getComputedStyle(document.querySelector('#packView .pv-bar')).display, card: getComputedStyle(document.getElementById('pkCard')).display, pg: getComputedStyle(document.querySelector('#packHost .pk-page')).display }));
await page.emulateMedia({ media: 'screen' });
t('紙には操作の帯と入口の箱を出さない', prt.bar === 'none' && prt.card === 'none' && prt.pg !== 'none', prt);

/* 5. 閉じる → 紙が消える */
await page.click('#btnPkClose');
const closed = await page.evaluate(() => ({ hid: document.getElementById('packView').hidden, n: document.getElementById('packHost').childNodes.length, info: document.getElementById('pkInfo').textContent, open: document.body.classList.contains('pk-open'), txt: document.getElementById('packView').textContent }));
t('閉じると紙と氏名が画面から消え、加算の表へ戻る', closed.hid && closed.n === 0 && closed.info === '' && !closed.open && !closed.txt.includes(NAME), closed);

/* 6. ほかの画面へ移ると閉じる */
await make('y1');
await page.waitForFunction(() => document.querySelectorAll('#packHost .pk-page').length >= 3);
await page.click('.bnav button[data-scr="scr-list"]');
const moved = await page.evaluate(() => ({ hid: document.getElementById('packView').hidden, n: document.getElementById('packHost').childNodes.length, open: document.body.classList.contains('pk-open') }));
t('ほかの画面へ移ると書類一式を閉じる', moved.hid && moved.n === 0 && !moved.open, moved);

/* 7. 記録を読めない時は「読めませんでした」（無し・0回と書かない） */
mode = 'forbid'; sent.length = 0;
await kasan();
await make('y1');
await page.waitForFunction(() => document.querySelectorAll('#packHost .pk-page').length >= 3);
const unread = await page.evaluate(() => {
  const pages = [...document.querySelectorAll('#packHost .pk-page')], last = pages[pages.length - 1];
  const cells = [...last.querySelectorAll('tbody td')].map((td) => td.textContent);
  return { n: cells.filter((x) => x === '読めませんでした').length, zero: cells.filter((x) => /^無し/.test(x) || /^0\s*回?$/.test(x)).length, text: last.textContent.slice(0, 600), toc: pages[0].textContent };
});
t('断られた時: 月ごとの回数は全部の月が「読めませんでした」で、「無し」「0回」と書かない', unread.n >= 12 && unread.zero === 0 && /読めませんでした/.test(unread.toc), unread);
t('断られた後は残りの期間を聞きに行かない（1回だけ）', sent.length === 1, sent.length);
await page.locator('#packHost .pk-page').last().screenshot({ path: path.join(OUT, '7_unread.png') });
await page.click('#btnPkClose');

/* 8. 遅れて届いた答えを捨てる */
mode = 'slow'; release = null;
await make('m6');
await page.waitForFunction(() => /読んでいます/.test(document.getElementById('pkState').textContent));
for (let i = 0; i < 100 && !release; i++) await page.waitForTimeout(50);
await page.click('.bnav button[data-scr="scr-list"]');
mode = 'ok'; if (release) release();
await page.waitForTimeout(1200);
const late = await page.evaluate(() => ({ hid: document.getElementById('packView').hidden, n: document.getElementById('packHost').childNodes.length, open: document.body.classList.contains('pk-open'), dis: document.getElementById('btnPkMake').disabled }));
t('読んでいる間にほかの画面へ移ったら、後から届いた答えで紙を出さない', late.hid && late.n === 0 && !late.open && !late.dis, late);

/* 9. 開いたまま端末の用途が「現場」へ変わったら作らない・聞きに行かない */
await kasan();
sent.length = 0;
await page.evaluate(() => localStorage.setItem('su_device_role', 'field'));
await page.selectOption('#pkWho', 'T02').catch(() => {});
await page.click('#btnPkMake', { timeout: 3000 }).catch(() => {});
await page.waitForTimeout(800);
const fld = await page.evaluate(() => ({ hid: document.getElementById('packView').hidden, n: document.getElementById('packHost').childNodes.length }));
t('開いたまま端末の用途が現場へ変わったら、書類一式を作らず、記録も聞きに行かない', fld.hid && fld.n === 0 && sent.length === 0, { fld, sent: sent.length });
await page.evaluate(() => localStorage.setItem('su_device_role', 'office'));

t('画面の例外 0', errs.length === 0, errs);
await browser.close(); await srv.close();
console.log('\n書類一式の通しの試験: ' + pass + ' 件成功・' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
