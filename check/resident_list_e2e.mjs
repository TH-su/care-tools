/* check/resident_list_e2e.mjs — 「入居者一覧表」を本物の画面で通す試験（2026-12-28 新設・本人指示）
 *   node check/resident_list_e2e.mjs [--shots <保存先>]
 * 材料は check/fixtures/resident-list.mjs の架空の方。共通 DB の口は材料の中の真似が答える（ネットへは出ない）。
 * 確かめること: 部屋順・3つの紙がそれぞれ A4 縦1枚に収まる（文字の欠けなし）・受ける方と歯科の名前の登録（番号だけを送る）・列の数と見出し・
 *   端末に残さない・設定の口が無い時も刷れる・名簿を読めない時・現場の端末と現場のアカウントの守り・iPhone の横はみ出し 0・メニューのタイル。
 * ★架空データだけ。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, ensureDir, FIXED_TIME } from './lib.mjs';
import * as fx from './fixtures/resident-list.mjs';
const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = parseArgs(process.argv.slice(2));
const OUT = ensureDir(path.resolve(String(args.shots || path.join(repoDir, 'check/out/resident_list'))));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + String(JSON.stringify(e)).slice(0, 600)); } }
const srv = await startServer(repoDir), browser = await loadPlaywright().chromium.launch();

async function open(opt = {}, file) {
  const log = [], ctx = await browser.newContext(Object.assign({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }, opt.device || {}));
  for (const rt of fx.routesFor(Object.assign({ log }, opt))) await ctx.route(rt.match, rt.handle);
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, s[k]); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, Object.assign({}, fx.storage, opt.storage || {}));
  const page = await ctx.newPage(), errs = [];
  page.setDefaultTimeout(15000); page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await page.clock.setFixedTime(opt.now || FIXED_TIME);
  await page.goto(srv.url + '/' + (file || 'resident-list.html'));
  return { page, ctx, log, errs, rpcs: () => log.map((l) => l.name) };
}
const ready = (p) => p.waitForFunction(() => { const w = document.getElementById('rl-work'); return w && !w.hidden && document.querySelector('.rls'); });
const tab = (p, k) => p.click('#rl-tabs [data-tab="' + k + '"]');
/* 紙の中の表: 行の文字・紙からのはみ出し・欄に入りきらない文字 */
const read = (p) => p.evaluate(() => [...document.querySelectorAll('.rls')].map((s) => {
  const S = s.getBoundingClientRect(), T = s.querySelector('table').getBoundingClientRect();
  return { rows: [...s.querySelectorAll('tr')].map((r) => [...r.cells].map((c) => c.textContent)), w: S.width, h: S.height,
    inside: T.left >= S.left - 0.5 && T.right <= S.right + 0.5 && T.top >= S.top - 0.5 && T.bottom <= S.bottom + 0.5,
    cut: [...s.querySelectorAll('td')].filter((c) => c.textContent && (c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 2)).map((c) => c.textContent) };
}));
const pdfPages = async (p, name) => { const b = await p.pdf({ path: path.join(OUT, name + '.pdf'), preferCSSPageSize: true, printBackground: true }); return (b.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length; };

console.log('1. 歯科（全員）');
const A = await open();
await ready(A.page);
let s = await read(A.page);
let body = s[0].rows.slice(3).map((r) => r[1]);
t('居室は1階から部屋順・35名が1枚・退居の方は出ない', s.length === 1 && body.length === 35 && body.join() === fx.ROOMS.filter((r) => !fx.VACANT.includes(r)).join() && !JSON.stringify(s).includes('退居'), body);
t('左上に登録した歯科の名前・右上に日付の欄・見出し3つ', s[0].rows[0][1] === fx.CFG.a && /^令和　+年　+月　+日（　+）$/.test(s[0].rows[0][2]) && s[0].rows[2].slice(1).join('|') === '居室|名　前|処置内容 ／ 次回予定', s[0].rows.slice(0, 3));
t('氏名の空白は全角1つ', s[0].rows.slice(3).every((r) => /^[^\s]+　[^\s]+$/.test(r[2])));
t('紙からはみ出さない・文字が欠けない', s[0].inside && !s[0].cut.length, s[0].cut);
t('印刷は A4 1枚', (await pdfPages(A.page, 'all')) === 1);
await A.page.screenshot({ path: path.join(OUT, '1_all.png') });
await A.page.click('#rl-vac');
s = await read(A.page);
t('空いている居室も入れると37行・1枚に収まる', s.length === 1 && s[0].rows.length === 40 && s[0].inside && s[0].rows.find((r) => r[1] === '112')[2] === '', s[0].rows.length);

console.log('2. 歯科（受ける方だけ）');
await tab(A.page, 'few');
s = await read(A.page);
const dates = s[0].rows.filter((r) => /^令和/.test(r[1] || ''));
t('日付の欄と表が4回分・年は今年の数字', s.length === 1 && dates.length === 4 && dates.every((r) => /^令和 ８ 年　/.test(r[1])), dates);
t('1名に2行・登録した2名が部屋順・3人目の枠は空', s[0].rows.slice(4, 10).map((r) => r.length).join() === '4,2,4,2,4,2' && s[0].rows[4][1] === '204' && s[0].rows[6][1] === '207' && s[0].rows[8][1] === '', s[0].rows.slice(4, 10));
t('紙からはみ出さない・文字が欠けない・印刷は A4 1枚', s[0].inside && !s[0].cut.length && (await pdfPages(A.page, 'few')) === 1, s[0].cut);
await A.page.screenshot({ path: path.join(OUT, '2_few.png') });
await A.page.check('#rl-p-K001');
await A.page.fill('#rl-name', '見本第二歯科');
t('選ぶとすぐ紙に入り、上の切り替えの名前も変わる', (await read(A.page))[0].rows[4][1] === '101' && (await A.page.textContent('#rl-tabs [data-tab="few"]')) === '見本第二歯科');
await A.page.click('#rl-save');
await A.page.waitForSelector('#rl-msg.ok');
const put = A.log.filter((l) => l.name === 'res_list_cfg_put');
t('登録で送るのは 歯科の名前・受ける方の番号・版 だけ（氏名・居室を送らない）', put.length === 1 && Object.keys(put[0].body).sort().join() === 'p_a,p_b,p_ids,p_rev' && put[0].body.p_ids.slice().sort().join() === 'K001,K021,K024' && fx.RESIDENTS.every((r) => !JSON.stringify(put[0].body).includes(r.name)), put);
t('登録の後のボタンは「登録済み」', (await A.page.textContent('#rl-save')) === '登録済み' && await A.page.isDisabled('#rl-save'));

console.log('3. 入居者チェック一覧表');
await tab(A.page, 'chk');
s = await read(A.page);
t('はじめは7列・全室（空いている居室も）・1行おきに灰色', s[0].rows[2].length === 9 && s[0].rows.length === 40 && await A.page.evaluate(() => { const r = [...document.querySelectorAll('.rls tr')].slice(3); return r.every((x, i) => getComputedStyle(x.cells[0]).backgroundColor === (i % 2 ? 'rgb(217, 217, 217)' : 'rgba(0, 0, 0, 0)')); }), s[0].rows[2]);
await A.page.fill('#rl-title', '見本のチェック');
await A.page.click('.rl-seg [data-n="8"]');
await A.page.fill('#rl-h0', '連絡方法 LINE/TEL');
await A.page.fill('#rl-h7', 'とても長い見出しを入れた時の折り返し');
s = await read(A.page);
t('題・列の数・見出しが紙に入り、欠けない', s[0].rows[0][1] === '見本のチェック' && s[0].rows[2].length === 10 && s[0].rows[2][2] === '連絡方法 LINE/TEL' && s[0].inside && !s[0].cut.length, [s[0].rows[2], s[0].cut]);
t('印刷は A4 1枚', (await pdfPages(A.page, 'check')) === 1);
await A.page.screenshot({ path: path.join(OUT, '3_check.png') });
for (const n of [1, 3]) { await A.page.click('.rl-seg [data-n="' + n + '"]'); s = await read(A.page); t(n + '列にしても表の幅は同じ', s[0].rows[2].length === n + 2 && s[0].inside); }
await A.page.click('#rl-print');
await A.page.waitForFunction(() => window.__printed === 1);
t('「印刷する」で印刷が1回開く', true);
const left = await A.page.evaluate(() => JSON.stringify(Object.entries(localStorage).concat(Object.entries(sessionStorage))));
t('端末に氏名・歯科の名前・題を残さない', fx.RESIDENTS.every((r) => !left.includes(r.name)) && !left.includes('見本第二歯科') && !left.includes('見本のチェック'));
t('名簿は名簿の口だけで読み、画面の失敗は無い', A.errs.length === 0, [A.errs, A.rpcs()]);
await A.ctx.close();

console.log('4. 設定の口が無い・読めない・守り');
const N = await open({ noDb: true });
await ready(N.page);
await N.page.fill('#rl-name', 'その場の歯科');
t('設定の口が無くても、その場で名前を入れて刷れる（登録のボタンは出さない）', (await read(N.page))[0].rows[0][1] === 'その場の歯科' && !(await N.page.isVisible('#rl-save')) && !(await N.page.isDisabled('#rl-print')));
await tab(N.page, 'few');
t('受ける方が0人でも、空の枠3つの紙になる', (await read(N.page))[0].rows.filter((r) => /^令和/.test(r[1] || '')).length === 4);
await N.ctx.close();
/* 設定を読めない → 知らせが残る → 読み直し。続けて、ほかの端末が先に登録していた時と、名簿にいない方の番号 */
const C = await open({ cfg: Object.assign({}, fx.CFG, { ids: ['K024', 'K021', 'K999'] }) });
await ready(C.page);
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, GET = '**/rest/v1/rpc/res_list_cfg_get', PUT = '**/rest/v1/rpc/res_list_cfg_put';
const answer = (body, status) => (rt) => (rt.request().method() === 'OPTIONS' ? rt.fulfill({ status: 200, headers: cors }) : rt.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) }));
await C.page.route(GET, answer({ code: '57014', message: 'check' }, 500));
await C.page.reload(); await C.page.waitForSelector('#rl-reload', { timeout: 40000 });
await tab(C.page, 'few');
t('設定だけ読めない時は、切り替えを替えても「受ける方を読めませんでした」と読み直しのボタンが残る', /受ける方を読めませんでした/.test(await C.page.textContent('#rl-msg')) && await C.page.isVisible('#rl-reload'));
await C.page.unroute(GET); await C.page.click('#rl-reload'); await C.page.waitForSelector('#rl-lost');
t('読み直すと知らせが消え、名簿にいない方の数が出る', !(await C.page.isVisible('#rl-msg')) && /1名を外す/.test(await C.page.textContent('#rl-lost')));
await C.page.click('#rl-lost');
await C.page.route(PUT, answer({ ok: false, error: 'conflict', rev: 5, a: '先に直した歯科', b: fx.CFG.b, ids: ['K024', 'K021', 'K999', 'K001'] }));
await C.page.click('#rl-save'); await C.page.waitForFunction(() => /取り込みました/.test(document.getElementById('rl-msg').textContent));
t('先に登録された名前と足した方を取り込み、自分が外した方は外れたまま', (await C.page.textContent('#rl-tabs [data-tab="all"]')) === '先に直した歯科' && (await C.page.textContent('#rl-n')) === '3名' && !(await C.page.$('#rl-lost')) && !(await C.page.isDisabled('#rl-save')));
await C.page.evaluate(() => { localStorage.setItem('su_device_role', 'field'); window.dispatchEvent(new StorageEvent('storage', { key: 'su_device_role' })); });
await C.page.waitForFunction(() => !document.querySelector('.rls') && /事務所のパソコン/.test(document.getElementById('rl-gate').textContent));
t('登録していない変更があっても、現場の端末へ変わったら紙が消えて閉じる', true);
await C.ctx.close();
const D = await open({ now: new Date('2026-12-28T10:00:00+09:00') });
await ready(D.page); await tab(D.page, 'few');
t('12月に開くと翌年（令和９年）の日付になる', /^令和 ９ 年/.test((await read(D.page))[0].rows[1][1]));
await D.ctx.close();
const R = await open({ rosterNg: true });
await R.page.waitForSelector('#rl-state button', { timeout: 40000 });
t('名簿を読めない時は、断りと「もう一度読み込む」だけ・印刷は押せない', /名簿を読めませんでした/.test(await R.page.textContent('#rl-state')) && await R.page.isDisabled('#rl-print') && !(await R.page.$('.rls')));
await R.ctx.close();
const FD = await open({ storage: { su_device_role: 'field' } });
await FD.page.waitForSelector('#rl-gate h2');
await FD.page.waitForTimeout(500);
t('現場の端末では開かず、名簿も設定も読まない', /事務所のパソコン/.test(await FD.page.textContent('#rl-gate')) && !FD.rpcs().some((n) => /res_/.test(n)), FD.rpcs());
await FD.ctx.close();
const FA = await open({ role: 'field' });
await FA.page.waitForTimeout(2500);
t('現場のアカウントでは開かず、名簿も設定も読まない', !(await FA.page.isVisible('#rl-app')) && !FA.rpcs().some((n) => /res_/.test(n)), FA.rpcs());
await FA.ctx.close();

console.log('5. iPhone の幅とメニュー');
const P = await open({ device: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } });
await ready(P.page);
for (const k of ['all', 'few', 'chk']) {
  await tab(P.page, k);
  const m = await P.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, small: [...document.querySelectorAll('.rl-top button, #rl-set button, #rl-set label.rl-c, #rl-set input[type=text]')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => e.id || e.textContent), font: [...document.querySelectorAll('#rl-set input[type=text]')].every((e) => parseFloat(getComputedStyle(e).fontSize) >= 16) }));
  t('iPhone（' + k + '）: ページの横はみ出し 0・押す所 44px・入力の文字 16px', m.sw <= 390 && !m.small.length && m.font, m);
  if (k !== 'few') await P.page.screenshot({ path: path.join(OUT, '5_iphone_' + k + '.png') });
}
await P.ctx.close();
const M = await open({}, 'index.html');
await M.page.waitForSelector('a.tile[href="resident-list.html"]');
t('メニューの入居者マスタの次に「入居者一覧表」のタイル', await M.page.evaluate(() => { const a = [...document.querySelectorAll('a.tile')].map((x) => x.getAttribute('href')); return a[a.indexOf('resident-master.html') + 1] === 'resident-list.html'; }));
await M.page.screenshot({ path: path.join(OUT, '6_menu.png'), fullPage: true });
await M.ctx.close();

await browser.close(); await srv.close();
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
