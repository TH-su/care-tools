/* check/resident_list_e2e.mjs — 「入居者一覧表」を本物の画面で通す試験（2026-12-28 新設・本人指示）
 *   node check/resident_list_e2e.mjs [--shots <保存先>]
 * 材料は check/fixtures/resident-list.mjs の架空の方。共通 DB の口は材料の中の真似が答える（ネットへは出ない）。
 * 確かめること: 部屋順・3つの紙がそれぞれ A4 縦1枚に収まる（文字の欠けなし）・受ける方と歯科の名前の登録（番号だけを送る）・列の数と見出し・
 *   チェック一覧表の型（呼び出す・残す・直す・消す・食い違い）と列に自動で入れる項目・端末に残さない・設定の口が無い時も刷れる・名簿を読めない時・現場の端末と現場のアカウントの守り・iPhone の横はみ出し 0・メニューのタイル。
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

console.log('6. チェック一覧表の型と、列に自動で入れる項目（2026-12-31）');
let ng = true;
const T = await open({ types: fx.TYPES, valsNg: () => ng });
await ready(T.page); await tab(T.page, 'chk');
const chk = async () => (await read(T.page))[0], rpcOf = (n) => T.log.filter((l) => l.name === n), msg = () => T.page.textContent('.rl-tm');
t('選んでいない間は、自動で入れる項目を読まない', rpcOf('res_list_vals_get').length === 0);
await T.page.click('#rl-t-' + fx.TYPES[0].id);
s = await chk();
t('型を押すと、題・列の数・見出しが1押しで紙に入る・初めの画面からなら断りを出さない', s.rows[0][1] === '連絡の確認' && s.rows[2].slice(2).join('|') === '連絡方法 LINE/TEL|備考' && !(await T.page.$('.rl-tm')), s.rows.slice(0, 3));
await T.page.fill('#rl-title', '手で直した題');
t('直すと「直しています」と出て、残すボタンが押せる', /直しています/.test(await T.page.textContent('#rl-t-' + fx.TYPES[0].id)) && await T.page.isEnabled('#rl-tup') && await T.page.evaluate(() => document.activeElement.id === 'rl-title'));
await T.page.click('#rl-t-' + fx.TYPES[1].id);
await T.page.waitForSelector('#rl-vals-re');
t('項目を読めない時は知らせが残り、手で直した内容は「元に戻す」で戻せる', /その列は空のままです/.test(await T.page.textContent('#rl-msg')) && /替えました/.test(await msg()));
await T.page.click('#rl-tback');
t('元に戻すと、直した題と見出しが戻り、知らせも消える', (await chk()).rows[0][1] === '手で直した題' && !(await T.page.isVisible('#rl-msg')));
ng = false;
await T.page.click('#rl-t-' + fx.TYPES[1].id);
if (await T.page.$('#rl-vals-re')) await T.page.click('#rl-vals-re');
await T.page.waitForFunction(() => /見本薬局/.test(document.querySelector('.rls').textContent));
s = await chk();
const r101 = s.rows.find((r) => r[0] === '101'), r112 = s.rows.find((r) => r[0] === '112'), long = s.rows.find((r) => r[0] === '103');
t('階・介護度・食形態・薬局が、その方の行に入る・手書きの列は空', r101.slice(2).join('|') === '1階|要介護1|軟菜|見本薬局|', r101);
t('空いている居室は階だけ・長い薬局の名前は欄からはみ出さない', r112.slice(1).join('|') === '|1階||||' && /^とても長い/.test(long[5]) && s.inside && !s.cut.length, [r112, long, s.cut]);
t('読むのは選んだ項目だけ', rpcOf('res_list_vals_get').every((l) => l.body.p_keys.join() === 'mealForm,pharmacy'), rpcOf('res_list_vals_get').map((l) => l.body));
t('印刷は A4 1枚', (await pdfPages(T.page, 'type')) === 1);
await T.page.screenshot({ path: path.join(OUT, '7_type.png') });
await T.page.selectOption('#rl-f4', 'careOffice');
await T.page.waitForFunction(() => /見本居宅/.test(document.querySelector('.rls').textContent));
t('自分で入れた見出しは変えない', await T.page.inputValue('#rl-h4') === '確認');
await T.page.selectOption('#rl-f1', 'mealSide');
t('項目の名前のままの見出しは、選び直した項目の名前に替わる', await T.page.inputValue('#rl-h1') === '副食');
await T.page.fill('#rl-tname', '架空 花子');
await T.page.click('#rl-tnew');
t('氏名の入った名前では残さない（送らない）', /氏名が入っている/.test(await msg()) && rpcOf('res_list_type_put').length === 0);
await T.page.fill('#rl-tname', '薬局と食事'); await T.page.click('#rl-tnew');
await T.page.waitForFunction(() => /同じ名前/.test((document.querySelector('.rl-tm') || {}).textContent || ''));
t('同じ名前は断り、画面の内容は残る', (await chk()).rows[2][3] === '副食');
await T.page.fill('#rl-tname', '新しい型'); await T.page.click('#rl-tnew');
await T.page.waitForSelector('.rl-tm.ok');
const sent = rpcOf('res_list_type_put').pop().body;
t('残すと一覧に出て選ばれる・送るのは名前・題・列・空室の印・版だけ（氏名も居室も値も送らない）', (await T.page.textContent('.rl-tl [aria-pressed="true"] b')) === '新しい型' && Object.keys(sent.p_row).sort().join() === 'cols,name,title,vac'
  && sent.p_row.cols.every((c) => Object.keys(c).sort().join() === 'f,h') && !/見本薬局|一口大|"101"|花子|太郎/.test(JSON.stringify(sent)), sent);
await T.page.click('.rl-seg [data-n="3"]'); await T.page.click('#rl-tup');
await T.page.waitForFunction(() => /3列/.test(document.querySelector('.rl-tl [aria-pressed="true"]').textContent));
t('「直した内容で残す」で、同じ型が新しい内容になる', rpcOf('res_list_type_put').pop().body.p_rev === 1);
await T.page.route('**/rest/v1/rpc/res_list_type_put', answer({ ok: false, error: 'conflict' }));
await T.page.fill('#rl-title', '重なった直し'); await T.page.click('#rl-tup');
await T.page.waitForFunction(() => /先に変わっていた/.test((document.querySelector('.rl-tm') || {}).textContent || ''));
t('ほかの端末が先に直していた時は、消さずに知らせる', (await chk()).rows[0][1] === '重なった直し');
await T.page.click('#rl-tdel'); await T.page.click('#rl-tdel-no');
t('消す前に確かめ、「やめる」で何もしない', rpcOf('res_list_type_del').length === 0 && await T.page.$$eval('.rl-tl button', (b) => b.length) === 3);
await T.page.click('#rl-tdel'); await T.page.click('#rl-tdel-ok'); await T.page.waitForSelector('.rl-tm.ok');
t('消すと一覧から無くなり、画面の内容は残る', await T.page.$$eval('.rl-tl button', (b) => b.length) === 2 && (await chk()).rows[0][1] === '重なった直し');
const kept = await T.page.evaluate(() => JSON.stringify(Object.entries(localStorage).concat(Object.entries(sessionStorage))));
t('型・項目の値を端末に残さない・画面の失敗は無い', !/見本薬局|連絡の確認|新しい型|重なった/.test(kept) && T.errs.length === 0, T.errs);
await T.ctx.close();
const F10 = await open({ types: Array.from({ length: 10 }, (_, i) => Object.assign({}, fx.TYPES[0], { id: '00000000-0000-4000-8000-0000000000c' + i, name: 'とても長い名前の型の見本その' + (i + 1) })), device: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } });
await ready(F10.page); await tab(F10.page, 'chk'); await F10.page.click('.rl-tl button');
const m10 = await F10.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, small: [...document.querySelectorAll('#rl-set button, #rl-set select, #rl-set input[type=text]')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => e.id), font: [...document.querySelectorAll('#rl-set select, #rl-set input[type=text]')].every((e) => parseFloat(getComputedStyle(e).fontSize) >= 16) }));
t('10個ある時は新しく残す欄を出さない・iPhone で横はみ出し 0・44px・16px', !(await F10.page.$('#rl-tname')) && /10個まで/.test(await F10.page.textContent('#rl-types')) && m10.sw <= 390 && !m10.small.length && m10.font, m10);
await F10.page.screenshot({ path: path.join(OUT, '8_iphone_types.png') });
await F10.ctx.close();
/* 反証レビューで見つかった場面（2026-12-31） */
const RV = await open({ types: fx.TYPES });
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const slowly = (ms, body) => async (route) => { await wait(ms); return body ? answer(body)(route) : route.fallback(); };
const rmsg = () => RV.page.evaluate(() => (document.querySelector('.rl-tm') || {}).textContent || '');
await ready(RV.page); await tab(RV.page, 'chk');
await RV.page.fill('#rl-title', '手で入れた題'); await RV.page.fill('#rl-h0', '手の見出し');
await RV.page.dblclick('#rl-t-' + fx.TYPES[0].id);
t('型を続けて2回押しても「元に戻す」が残る', !!(await RV.page.$('#rl-tback')));
await RV.page.click('#rl-t-' + fx.TYPES[1].id); await tab(RV.page, 'all'); await tab(RV.page, 'chk');
await RV.page.click('#rl-tback');
t('別の型を続けて押しても、表を切り替えても、手で入れた題と見出しへ戻せる', (await RV.page.inputValue('#rl-title')) === '手で入れた題' && (await RV.page.inputValue('#rl-h0')) === '手の見出し');
await RV.page.route('**/rest/v1/rpc/res_list_vals_get', slowly(1500));
await RV.page.selectOption('#rl-f0', 'careOffice');
await RV.page.emulateMedia({ media: 'print' });
const pw = await RV.page.evaluate(() => ({ s: getComputedStyle(document.querySelector('.rls')).display, m: getComputedStyle(document.querySelector('#rl-work'), '::before').content }));
await RV.page.emulateMedia({ media: 'screen' });
t('項目を読んでいる間は、ブラウザーの印刷でも空の列の紙を出さず、途中と出す', pw.s === 'none' && /読んでいる途中/.test(pw.m), pw);
await RV.page.waitForFunction(() => /見本居宅/.test(document.querySelector('.rls').textContent));
await RV.page.emulateMedia({ media: 'print' });
t('読み終わると、いつもどおり刷れる', await RV.page.evaluate(() => getComputedStyle(document.querySelector('.rls')).display !== 'none' && getComputedStyle(document.querySelector('#rl-work'), '::before').content === 'none'));
await RV.page.emulateMedia({ media: 'screen' });
const box = () => RV.page.evaluate(() => { const o = document.querySelector('.rls').getBoundingClientRect(), b = (e) => { const r = e.getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.width, r.height].map((x) => Math.round(x * 100)).join(); }; const s = document.querySelector('.rls'); return [b(s)].concat([...s.querySelectorAll('td')].map(b)).join('|'); });
const b0 = await box(), had = await RV.page.$('.rls-day');
await RV.page.check('#rl-day');
const dd = await RV.page.evaluate(() => { const d = document.querySelector('.rls-day').getBoundingClientRect(), s = document.querySelector('.rls').getBoundingClientRect(), x = document.querySelector('.rls table').getBoundingClientRect(); return { t: document.querySelector('.rls-day').textContent, ok: d.top > x.bottom && d.bottom <= s.bottom && d.right <= s.right }; });
const b1 = await box(); await RV.page.emulateMedia({ media: null }); const dp = await pdfPages(RV.page, 'day');
t('名簿の日付は初めは出ない・選ぶと表の下の余白に出て、表は動かない・A4 1枚のまま', !had && /^令和[0-9]+年[0-9]+月[0-9]+日の名簿から作成$/.test(dd.t) && dd.ok && b0 === b1 && dp === 1, [dd, b0 === b1, dp, !!had]);
await RV.page.uncheck('#rl-day');
await RV.page.click('#rl-t-' + fx.TYPES[0].id); await RV.page.fill('#rl-title', '直した題'); await RV.page.fill('#rl-tname', '次の名前');
await RV.page.click('#rl-tup'); await RV.page.waitForSelector('.rl-tm.ok');
t('今の型を直して残しても、入れかけの新しい名前は消えない', (await RV.page.inputValue('#rl-tname')) === '次の名前');
await RV.page.route('**/rest/v1/rpc/res_list_type_put', slowly(600));
await RV.page.click('#rl-tnew'); await RV.page.fill('#rl-tname', 'その次'); await RV.page.waitForSelector('.rl-tm.ok');
t('残している間に入れた次の名前も消えない', (await RV.page.inputValue('#rl-tname')) === 'その次');
await RV.page.fill('#rl-tname', '１０１号室の表'); await RV.page.click('#rl-tnew');
t('居室の番号の入った名前では残さない', /居室の番号/.test(await rmsg()));
await RV.page.route('**/rest/v1/rpc/res_list_type_put', answer({ ok: false, error: 'gone' }));
await RV.page.fill('#rl-title', '消された型の直し'); await RV.page.click('#rl-tup'); await RV.page.waitForSelector('.rl-tm.err');
await tab(RV.page, 'all'); await tab(RV.page, 'chk');
t('消されていた型は、新しい名前で残すよう知らせ、表を切り替えても知らせが残る', /消されていました.*新しい名前/.test(await rmsg()));
t('画面の失敗は無い', RV.errs.length === 0, RV.errs);
await RV.ctx.close();
const V = await open({ types: fx.TYPES });
await V.page.route('**/rest/v1/rpc/res_list_vals_get', answer({ ok: true, rows: [] }));
await ready(V.page); await tab(V.page, 'chk'); await V.page.selectOption('#rl-f0', 'pharmacy');
await V.page.waitForFunction(() => /読めなかった方が [0-9]+名/.test(document.querySelector('#rl-msg').textContent));
t('答えに入っていない方がいる時は、人数を知らせる', true);
await V.ctx.close();
const B = await open({ types: fx.TYPES });
await B.page.route('**/rest/v1/rpc/res_list_types_get', answer({ ok: false }));
await B.page.reload(); await ready(B.page); await tab(B.page, 'chk');
await B.page.unroute('**/rest/v1/rpc/res_list_types_get');
await B.page.fill('#rl-title', '入れてあった題'); await B.page.click('#rl-tre'); await B.page.waitForSelector('.rl-tl button');
t('型の一覧だけ読めなかった時は、入れた題を残したまま一覧だけ読み直せる', (await B.page.inputValue('#rl-title')) === '入れてあった題');
await B.ctx.close();
const O = await open({ noTypes: true });
await ready(O.page); await tab(O.page, 'chk');
t('型の口が無い時は、型の箱も、読めない項目の選びも出さず、今までどおり刷れる', !(await O.page.$('#rl-types')) && (await O.page.$$eval('#rl-f0 option', (x) => x.map((e) => e.value).join())) === ',floor,careLevel,gender,kana,hospital' && await O.page.isEnabled('#rl-print') && O.errs.length === 0);
await O.ctx.close();

await browser.close(); await srv.close();
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
