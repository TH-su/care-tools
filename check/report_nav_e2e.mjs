/* check/report_nav_e2e.mjs — 「不具合を報告」を、どの幅でも右上の丸の窓の一番下の行から開く形の通し試験（代表者の決定 2026-12-28 案C・2027-01-01 の本人指示で PC へ広げた）
 *   node check/report_nav_e2e.mjs [--only combo|act|flash|gap|pages|wide] [--shots <置き場所>]
 * 本物の Chromium で開き、外へは通信しない（ログインと答えは偽物・架空データだけ・報告は送らない）。
 *   combo  浮いたボタンと窓の行の組み合わせ: 部品が読めない・遅い・古い版が混ざる・順番が逆・覆いなどの時も、使えるのは必ず片方だけ
 *   act    行を押した時の動き: 丸の窓が閉じてから報告の窓が出る・送る中身・焦点・Esc・二度押し・「画面の場所を指して報告」の配置図
 *   flash  確認の窓を閉じた後・門のある画面を開いた直後に、浮いたボタンと下の空きが一瞬だけ出て消えない（1コマごとに見る）
 *   gap    最後の行が下の固定の帯に隠れない（ふつうの字では空きを足さない・字200% では隠れる分だけ足す・紙には足さない）
 *   pages  su-report.js を読む全部の画面を幅390・320px で開き、丸のある画面は行へ移り、丸の無い画面（メニュー・自分の勤怠）は浮いたまま
 *   wide   同じ全部の画面を幅1280・1024・1440px で: 開いてから一度もボタンが見えない・行が窓の一番下に1つ・押すと報告の窓が出る・紙に何も出ず空きも付かない
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPlaywright, startServer, ensureDir, parseArgs } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const args = parseArgs(process.argv.slice(2)), want = (k) => !args.only || String(args.only).split(',').includes(k);
const SHOTS = args.shots ? ensureDir(path.resolve(String(args.shots))) : '';
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const srv = await startServer(ROOT), browser = await chromium.launch();
const PH = { width: 390, height: 844 }, PC = { width: 1280, height: 800 };

/* ログインの偽物（管理者・2段階認証済み・架空のアカウント） */
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const UID = '00000000-0000-4000-8000-0000000a99b0', MAIL = 'check-reportnav@example.invalid', AUTH = 'sb-jhbernqawjrzqwrmqrih-auth-' + 'token';
const JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: UID, email: MAIL, role: 'authenticated', aal: 'aal2', exp: 4102444800 }) + '.check';
const USER = { id: UID, email: MAIL, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } };
const SESSION = JSON.stringify({ access_token: JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh', user: USER });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
function supabase(route) {
  const req = route.request(), u = new URL(req.url());
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const json = (v, st) => route.fulfill({ status: st || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  const rpc = (/\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(u.pathname) || [])[1];
  if (rpc === 'my_account') return json({ role: 'admin', mfa: true });
  if (rpc === 'menu_get') return json({ ok: true, role: 'admin', config: null });
  if (rpc === 'app_access_mine') return json({ ok: true, role: 'admin', rules: null, mine: null, updatedAt: null });
  if (rpc) return json({ code: 'PGRST202', message: 'report_nav_e2e: not served' }, 404);
  if (/allowed_accounts/.test(u.pathname)) { const one = { role: 'admin', label: '架空 管理', email: MAIL, is_active: true, allow_password: false, tenant_id: UID }; return json(/vnd\.pgrst\.object/.test(req.headers().accept || '') ? one : [one]); }
  if (/\/auth\/v1\/user/.test(u.pathname)) return json(USER);
  if (/\/auth\/v1\/factors|\/mfa/.test(u.pathname)) return json({ currentLevel: 'aal2', nextLevel: 'aal2', all: [], totp: [] });
  return json(/\/rest\/v1\//.test(u.pathname) ? [] : { ok: true });
}
const FX = { 'kintai-clock.html': 'kintai', 'support-overview.html': 'work-schedule' };
const TYPE = { js: 'text/javascript', css: 'text/css', html: 'text/html; charset=utf-8' };
/* over＝{ファイル名: 差し替える中身（文字）| null＝読めない | 数＝その ms だけ遅れる} */
async function open(file, { vp = PH, over = {}, login = true, init, after = 1500, until: ready = 'load' } = {}) {
  const fp = path.join(HERE, 'fixtures', (FX[file] || file.replace('.html', '')) + '.mjs'), fx = login && fs.existsSync(fp) ? await import(pathToFileURL(fp).href) : null;
  const st = Object.assign({ su_device_role: 'office' }, login ? { [AUTH]: SESSION } : {}, fx && fx.storage && typeof fx.storage === 'object' ? fx.storage : {});
  let flags = { supabase: {} }; try { if (st.su_backend_flags) flags = JSON.parse(st.su_backend_flags); } catch (e) { /* 全部切 */ }
  const ctx = await browser.newContext({ viewport: vp, isMobile: vp.width <= 640, hasTouch: vp.width <= 640, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
  await ctx.route((u) => !String(u).startsWith(srv.url + '/'), (r) => r.abort());
  await ctx.route('https://*.supabase.co/**', supabase);
  await ctx.route('**/su-backend.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(flags) }));
  if (fx && fx.match && fx.respond) await ctx.route(fx.match, async (r) => { let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) { /* 本文なし */ } return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(await fx.respond(b)) }); });
  for (const x of (fx && fx.routes) || []) if (x && x.match && x.handle) await ctx.route(x.match, x.handle);
  for (const f of Object.keys(over)) await ctx.route((u) => u.pathname.endsWith('/' + f), async (r) => {
    if (over[f] === null) return r.abort();
    if (typeof over[f] === 'number') { await new Promise((ok) => setTimeout(ok, over[f])); return r.continue().catch(() => {}); }
    return r.fulfill({ status: 200, contentType: TYPE[f.split('.').pop()], body: over[f] });
  });
  await ctx.addInitScript((o) => { try { for (const k of Object.keys(o)) if (localStorage.getItem(k) === null) localStorage.setItem(k, o[k]); } catch (e) { /* 空の端末 */ } }, st);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(String(e && e.message || e).slice(0, 200)));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  await page.goto(srv.url + '/' + file, { waitUntil: ready });
  await page.waitForTimeout(after);
  return { ctx, page, errs };
}
/* 今、報告へ行ける道: fab＝浮いたボタンが見えて押せる・row＝丸が押せて、窓の中に行がある・gate＝画面の止めの覆いで両方とも描かれていない（今までと同じ） */
const look = (p) => p.evaluate(() => {
  const top = (e) => { if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); if (!r.width || c.visibility === 'hidden' || c.display === 'none') return false; const h = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return !!h && (h === e || e.contains(h)); };
  const f = document.querySelector('.sur-fab'), b = document.querySelector('.su-apn-ball'), r = document.querySelector('.su-apn-panel .su-apn-rep');
  return { fab: top(f), row: top(b) && !!r, seen: !!f && !!f.getClientRects().length && getComputedStyle(f).visibility !== 'hidden', inPanel: !!r, gate: !!f && getComputedStyle(f).display === 'none',
    cls: document.body.classList.contains('sur-in-nav'), pad: getComputedStyle(document.body).marginBottom, inner: document.querySelectorAll('.sur-pad-in').length };
});
const isFab = (s) => s.fab && !s.row && !s.inPanel && !s.cls, isRow = (s) => s.row && !s.fab && !s.seen && s.cls;
const until = async (p, ok, ms = 6000) => { const t0 = Date.now(); for (;;) { const s = await look(p); if (ok(s) || Date.now() - t0 > ms) return s; await p.waitForTimeout(100); } };

const GATED = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && /su-app-gate\.js/.test(read(f)) && /su-report\.js\?v=/.test(read(f)) && /su-appnav\.js\?v=/.test(read(f))).sort();
const APN = read('su-appnav.js'), REP = read('su-report.js');
const cut = (s, a, b) => { if (!s.includes(a)) throw new Error('試験の差し替えの目印が無い: ' + a); return s.replace(a, b); };

if (want('combo')) {
  console.log('■ 組み合わせ（書いていなければ幅390px・使えるのは必ず片方だけ）');
  const P = 'unsent.html', H = read(P);
  const A = /<script src="su-appnav\.js[^>]*><\/script>/.exec(H)[0], R = /<script defer src="su-report\.js[^>]*><\/script>/.exec(H)[0];
  const list = [
    ['そろっている', P, {}, isRow, '行'],
    ['ログインしていない', P, { login: false }, isRow, '行'],
    ['メニュー（丸が無い）', 'index.html', {}, isFab, 'ボタン'],
    ['自分の勤怠（丸が無い）', 'kintai-self.html', { login: false }, isFab, 'ボタン'],
    ['su-appnav.js が読めない', P, { over: { 'su-appnav.js': null } }, isFab, 'ボタン'],
    ['su-appnav.css が読めない', P, { over: { 'su-appnav.css': null } }, isFab, 'ボタン'],
    ['丸の組み立ての途中で失敗', P, { over: { 'su-appnav.js': cut(APN, 'ball.appendChild(lines());', "throw new Error('x');") } }, isFab, 'ボタン'],
    ['古い su-appnav.js と新しい su-report.js', P, { over: { 'su-appnav.js': cut(APN, 'api.report = report;', '') } }, isFab, 'ボタン'],
    ['新しい su-appnav.js と古い su-report.js', P, { over: { 'su-report.js': cut(REP, '      navLook();\n', '') } }, isFab, 'ボタン'],
    ['行を置く所で失敗', P, { over: { 'su-appnav.js': cut(APN, 'dlg.firstChild.appendChild(repRow)', "(function(){throw new Error('x');})()") } }, isFab, 'ボタン'],
    ['su-report.css が読めない', P, { over: { 'su-report.css': null } }, isRow, '行'],
    ['su-report.css が古い（空）', P, { over: { 'su-report.css': '.sur-fab{position:fixed}' } }, isRow, '行'],
    ['読む順番が逆（su-report.js が先・後読みの印を外して同期で読む＝別の正本から配る画面の形）', P, { over: { [P]: H.replace(A, '@@').replace(R, A).replace('@@', R.replace(' defer', '')) } }, isRow, '行'],
    ['su-appnav.css が4秒遅れて届く', P, { over: { 'su-appnav.css': 4000 }, after: 2600, until: 'domcontentloaded' }, isFab, 'ボタン', isRow],
    ['<dialog> を出せないブラウザ', P, { init: () => { delete HTMLDialogElement.prototype.showModal; } }, isFab, 'ボタン'],
    ['丸だけを画面が消している', P, { init: () => { setInterval(() => { const e = document.getElementById('su-apn'); if (e && e.style.display !== 'none') e.style.setProperty('display', 'none', 'important'); }, 20); } }, isFab, 'ボタン'],
    ['幅641px', P, { vp: { width: 641, height: 900 } }, isRow, '行'],
    ['幅640px', P, { vp: { width: 640, height: 900 } }, isRow, '行'],
    ['幅1280px: ログインしていない', P, { vp: PC, login: false }, isRow, '行'],
    ['幅1280px: メニュー（丸が無い）', 'index.html', { vp: PC }, isFab, 'ボタン'],
    ['幅1280px: 自分の勤怠（丸が無い）', 'kintai-self.html', { vp: PC, login: false }, isFab, 'ボタン'],
    ['幅1280px: su-appnav.js が読めない', P, { vp: PC, over: { 'su-appnav.js': null } }, isFab, 'ボタン'],
    ['幅1280px: su-appnav.css が読めない', P, { vp: PC, over: { 'su-appnav.css': null } }, isFab, 'ボタン'],
    ['幅1280px: 古い su-appnav.js と新しい su-report.js', P, { vp: PC, over: { 'su-appnav.js': cut(APN, 'api.report = report;', '') } }, isFab, 'ボタン'],
    ['幅1280px: su-report.css が読めない', P, { vp: PC, over: { 'su-report.css': null } }, isRow, '行'],
    ['幅1280px: 丸だけを画面が消している', P, { vp: PC, init: () => { setInterval(() => { const e = document.getElementById('su-apn'); if (e && e.style.display !== 'none') e.style.setProperty('display', 'none', 'important'); }, 20); } }, isFab, 'ボタン'],
  ];
  for (const [n, file, o, ok, nm, then] of list) {
    const { ctx, page, errs } = await open(file, o), s = await until(page, ok, then ? 0 : 6000);
    t(n + ' → ' + nm, ok(s) && !errs.length, { s, errs });
    if (then) { const s2 = await until(page, then); t(n + '（届いた後）→ 行へ移る', then(s2), s2); }
    if (/（丸が無い）$/.test(n)) { await page.click('.sur-fab'); t(n + ': 押すと報告の窓が出る', await page.evaluate(() => document.querySelector('.sur-dlg').open)); }
    await ctx.close();
  }
  {
    const { ctx, page } = await open('host.html', { over: { 'host.html': '<!doctype html><meta name="viewport" content="width=device-width"><body><iframe src="' + P + '" style="width:370px;height:700px;border:0"></iframe>' } }), F = () => page.frames().find((f) => f !== page.mainFrame());
    await page.waitForTimeout(2500);
    const s = await look(F()); t('枠（iframe）の中 → 丸もボタンも出さない（今までと同じ・外の画面が報告の道を持つ）', !s.seen && !s.inPanel && !s.cls, s);
    await ctx.close();
  }
  for (const vp of [PH, PC]) {
    const W = '幅' + vp.width + 'px: ', { ctx, page } = await open(P, { vp });
    await until(page, isRow);
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(900); let s = await look(page); t(W + '幅が変わっても（横向き・窓の大きさ）行のまま・空きも付かない', isRow(s) && s.pad === '0px', s);
    await page.setViewportSize(vp); await page.waitForTimeout(900); s = await look(page); t(W + '元の幅へ戻しても行のまま', isRow(s) && s.pad === '0px', s);
    /* 丸だけが隠れる覆い（右上だけの窓）: 右下に何も無ければボタンを出す。下まで覆う窓: ボタンも今までどおり窓の下なので出さない */
    await page.evaluate(() => { const d = document.createElement('div'); d.id = 'x'; d.setAttribute('role', 'dialog'); d.style.cssText = 'position:fixed;right:0;top:0;width:200px;height:200px;background:#fff;z-index:500'; document.body.appendChild(d); });
    { const t0 = Date.now(); s = await until(page, isFab); t(W + '丸だけが窓の下に隠れた時 → 待ちすぎずに（3秒以内）ボタンが出る', s.fab && !s.row && !s.cls && Date.now() - t0 < 3000, [s, Date.now() - t0]); }
    await page.evaluate(() => { document.getElementById('x').style.cssText = 'position:fixed;inset:0;background:#fff;z-index:500'; });
    await page.waitForTimeout(900); s = await look(page); t(W + '画面全体の窓の下では、ボタンも行も押せない（今までと同じ）', !s.fab && !s.row, s);
    await page.evaluate(() => document.getElementById('x').remove()); s = await until(page, isRow); t(W + '窓が消えたら行へ戻る', isRow(s), s);
    await page.emulateMedia({ media: 'print' });
    t(W + '印刷では、ボタンも丸も窓も出ない', await page.evaluate(() => ['.sur-fab', '.sur-dlg', '.su-apn', '.su-apn-panel'].every((q) => getComputedStyle(document.querySelector(q)).display === 'none')));
    await ctx.close();
  }
}

const OPENED = (p) => p.evaluate(() => ({ rep: document.querySelector('.sur-dlg').open, nav: document.querySelector('.su-apn-panel').open, act: document.activeElement.id || document.activeElement.className || document.activeElement.tagName }));
const openNav = async (p, key, touch = true) => { if (key) { await p.focus('.su-apn-ball'); await p.keyboard.press('Enter'); } else await p[touch ? 'tap' : 'click']('.su-apn-ball'); await p.waitForSelector('.su-apn-panel[open] .su-apn-rep'); await p.waitForTimeout(450); };
if (want('act')) {
  console.log('■ 行を押した時の動き');
  const norm = (s) => s.replace(/^【不具合報告】.*$/m, '【不具合報告】').replace(/画面 \d+×\d+（倍率[\d.]+）/, '画面').replace(/端末: [^/]+\/ [^/]+\//, '端末:').replace(/^版: .*$/m, '版:');   // 時刻の入る行（先頭・版）は中身を比べず、行がある事と形だけを下で見る
  const HEAD = /^【不具合報告】\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}:\d{2}$/m, VER = /^版: .+ ／ この画面を開いてから \d+分$/m;
  const fab = await open('unsent.html', { vp: { width: 1000, height: 844 }, over: { 'su-appnav.js': null } }); await until(fab.page, isFab); await fab.page.click('.sur-fab');   // 丸の部品が読めない時の浮いたボタン
  const before = norm(await fab.page.textContent('#sur-prev')); await fab.ctx.close();
  for (const vp of [PH, PC]) {
  const touch = vp === PH, press = (q) => page[touch ? 'tap' : 'click'](q);   // スマホは指・PC はマウス
  console.log('  幅' + vp.width + 'px（' + (touch ? '指' : 'マウス') + '）');
  const { ctx, page, errs } = await open('unsent.html', { vp }); await until(page, isRow);
  const ballAt = await page.evaluate(() => { const b = document.querySelector('.su-apn-ball').getBoundingClientRect(); return [(b.left + b.right) / 2, (b.top + b.bottom) / 2]; });
  await openNav(page, false, touch);
  const g = await page.evaluate(() => { const r = document.querySelector('.su-apn-rep'), q = r.getBoundingClientRect(), b = document.querySelector('.su-apn-panel').getBoundingClientRect(); return { h: q.height, bottom: Math.abs(q.bottom - b.bottom), w: b.width - q.width, name: r.textContent, seen: document.elementFromPoint(q.left + 40, q.top + q.height / 2) === r }; });
  t('行は窓の一番下・高さ44px 以上・窓の幅いっぱい・いつも見える', g.h >= 44 && g.bottom <= 1 && g.w <= 2 && g.seen, g);
  t('読み上げの名前は「不具合を報告」のボタン1つ', (await page.getByRole('button', { name: '不具合を報告', exact: true }).count()) === 1 && g.name === '不具合を報告');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'nav-open-' + vp.width + '.png') });
  await press('.su-apn-rep'); await page.waitForTimeout(300);
  let s = await OPENED(page); t('丸の窓が閉じて報告の窓が出る・焦点は書く欄', s.rep && !s.nav && s.act === 'sur-sym', s);
  t('送る中身は、浮いたボタンから開いた時と同じ', norm(await page.textContent('#sur-prev')) === before, [norm(await page.textContent('#sur-prev')), before]);
  { const v = await page.textContent('#sur-prev'); t('時刻の行と版の行も、今までの形で入っている', HEAD.test(v) && VER.test(v), v); }
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  s = await OPENED(page); t('Esc で報告の窓だけが閉じる・指・マウスで開いた時は焦点を丸に残さない', !s.rep && !s.nav && !/su-apn/.test(s.act), s);
  let st = await until(page, isRow); t('閉じた後も行のまま', isRow(st), st);
  await page.waitForTimeout(1100);
  await openNav(page, true, touch);
  let hit = false; for (let i = 0; i < 80 && !hit; i++) { await page.keyboard.press('Tab'); hit = await page.evaluate(() => document.activeElement.className === 'su-apn-rep'); }
  t('キーボードの Tab で行へ行ける', hit);
  await page.keyboard.press('Enter'); await page.waitForTimeout(300); s = await OPENED(page);
  t('Enter で報告の窓が出る', s.rep && !s.nav && s.act === 'sur-sym', s);
  await page.click('#sur-close'); await page.waitForTimeout(900); s = await OPENED(page);
  t('キーボードで開いた時は、とじると焦点が丸へ戻る', !s.rep && /su-apn-ball/.test(s.act), s);
  await page.waitForTimeout(1100); await openNav(page, false, touch); await page.mouse.click(4, 4); await page.waitForTimeout(400); s = await OPENED(page);
  t('背景を押すと丸の窓だけが閉じ、報告の窓は出ない', !s.rep && !s.nav, s);
  await page.waitForTimeout(1100); await openNav(page, false, touch);
  const q = await page.evaluate(() => { const r = document.querySelector('.su-apn-rep').getBoundingClientRect(); return [r.left + 60, r.top + r.height / 2]; });
  await page.mouse.dblclick(q[0], q[1]); await page.waitForTimeout(400); s = await OPENED(page);
  t('二度押ししても報告の窓が1つ出たまま', s.rep && !s.nav, s);
  /* 画面の場所を指して報告（管理者）: 窓や丸が配置図・指摘の対象に入らない */
  await page.waitForTimeout(700);
  await page.waitForSelector('#sur-pick', { state: 'visible', timeout: 8000 }); await press('#sur-pick'); await page.waitForSelector('.sua-board', { state: 'attached' }); await page.waitForTimeout(700);
  s = await page.evaluate(() => ({ nav: document.querySelector('.su-apn-panel').open, ball: getComputedStyle(document.querySelector('.su-apn-ball')).visibility, fab: getComputedStyle(document.querySelector('.sur-fab')).visibility }));
  t('指摘の間は、丸の窓は閉じ、丸も浮いたボタンも見えない', !s.nav && s.ball === 'hidden' && s.fab === 'hidden', s);
  await page.click('.sua-bar [data-a="move"]'); await page.waitForTimeout(200); await (touch ? page.touchscreen.tap(...ballAt) : page.mouse.click(...ballAt)); await page.waitForTimeout(300);   // 指摘の帯を下へ動かしてから、丸のあった所を指す
  /* PC の幅では、丸のあった所が画面の余白（選べる部品が無い所）なので、何も選ばれないのが正しい。その時は題の字を指して続ける */
  const sel = await page.evaluate(() => { const p = document.querySelector('.sua-pop'); return p ? p.textContent : ''; }), blank = !sel && await page.evaluate(([x, y]) => document.elementsFromPoint(x, y).every((e) => e.closest('.sua-root,.su-apn') || e === document.body || e === document.documentElement || e.tagName === 'MAIN'), ballAt);
  t('丸のあった所を指しても、丸は指摘の対象に選ばれない', sel ? !/su-apn/.test(sel) : blank, { sel, blank });
  if (!sel) { const h = await page.evaluate(() => { const r = document.querySelector('h1').getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; }); await page.mouse.click(h[0], h[1]); await page.waitForSelector('.sua-pop textarea'); }
  await page.fill('.sua-pop textarea', '架空の指摘'); await page.click('.sua-pop .sua-btn.pri'); await page.waitForTimeout(200);
  await page.click('.sua-bar [data-a="done"]'); await page.waitForTimeout(800); s = await OPENED(page);
  const pv = await page.textContent('#sur-prev'); t('「できた」で報告の窓へ戻り、指摘が入る・丸の部品の名前は入らない', s.rep && /架空の指摘/.test(pv) && !/su-apn/.test(pv), pv);
  await page.click('#sur-close'); st = await until(page, isRow); t('指摘の後も行のまま', isRow(st), st);
  t('画面のエラー 0', !errs.length, errs);
  await ctx.close();
  }
}

/* 1コマごとに、浮いたボタンが見えたか・下の空き（72px）が付いたかを数える */
const WATCH = () => { window.__seen = { fab: 0, pad: 0, n: 0 }; const f = () => { const b = document.querySelector('.sur-fab'); window.__seen.n++;
  if (b) { const c = getComputedStyle(b); if (c.display !== 'none' && c.visibility !== 'hidden' && b.getClientRects().length) window.__seen.fab++; }
  if (document.body && document.body.classList.contains('sur-has-fab')) window.__seen.pad++; requestAnimationFrame(f); }; requestAnimationFrame(f); };
if (want('flash')) {
  console.log('■ ボタンが一瞬だけ出て消えない（幅390・1280px）');
  for (const f of ['resident-master.html', 'facesheet.html', 'supplies.html', 'weight-record.html', 'hospital-visit.html', 'staff-master.html']) for (const vp of [PH, PC]) {
    const { ctx, page } = await open(f, { vp, after: 2600 }); await until(page, isRow);
    await page.evaluate(WATCH);
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => { window.__p = window.SUDialog.confirm('架空の確認です'); }); await page.waitForTimeout(700 + i * 130);
      await page.keyboard.press('Escape'); await page.waitForTimeout(900);
    }
    const s = await page.evaluate(() => window.__seen), e = await until(page, isRow);
    t(f + ' ' + vp.width + 'px: 確認の窓を4回閉じても、ボタンも下の空きも出ない', s.n > 20 && !s.fab && !s.pad && isRow(e), { s, e }); await ctx.close();
  }
  for (const f of GATED) {   // PC の幅は wide の組が全部の画面で見る
    const { ctx, page } = await open(f, { init: WATCH, after: 3500 }); const e = await until(page, isRow), s = await page.evaluate(() => window.__seen);
    t(f + ': 門のある画面を開いた直後にも、ボタンは見えない', s.n > 20 && !s.fab && isRow(e), { s, e }); await ctx.close();
  }
}

if (want('gap')) {
  console.log('■ 最後の行が下の固定の帯に隠れない（ふつうの字・字200%）');
  for (const f of ['resident-master.html', 'facesheet.html', 'moushiokuri-viewer.html']) for (const w of [390, 320, 1280]) for (const z of [100, 200]) {
    const { ctx, page } = await open(f, { vp: { width: w, height: w === 320 ? 568 : w === 390 ? 844 : 800 }, after: 2600 });
    if (z === 200) { await page.evaluate(() => document.documentElement.style.setProperty('font-size', '200%', 'important')); await page.waitForTimeout(2300); }
    const tabs = f === 'moushiokuri-viewer.html' ? await page.$$eval('.bnav button', (a) => a.map((_, i) => i)) : [-1], out = [];
    for (const i of tabs) {
      if (i >= 0) { await page.$$eval('.bnav button', (a, i) => a[i].click(), i); await page.waitForTimeout(2300); }
      await page.evaluate(() => scrollTo(0, 1e7)); await page.waitForTimeout(600); await page.evaluate(() => scrollTo(0, 1e7)); await page.waitForTimeout(200);
      out.push(await page.evaluate(() => { const bar = document.querySelector('.bnav'), top = bar.getBoundingClientRect().top; let hid = 0;
        const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) { const e = n.parentElement; if (!n.data.trim() || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue; let a = e; while (a && getComputedStyle(a).position !== 'fixed') a = a.parentElement; if (a) continue;
          const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(); if (r.width > 1 && r.height > 1) hid = Math.max(hid, r.bottom - top); }
        return { hid: Math.round(hid), gap: document.body.classList.contains('sur-nav-gap'), mb: getComputedStyle(document.body).marginBottom, scroll: document.documentElement.scrollHeight > innerHeight + 1 }; }));
    }
    t(f + ' ' + w + 'px 字' + z + '%: 最後の行が帯の上に出る' + (z === 100 ? '・空きは足さない' : ''), out.every((o) => (o.hid <= 1 || !o.scroll) && (z !== 100 || (!o.gap && o.mb === '0px'))), out);
    if (z === 200) { await page.emulateMedia({ media: 'print' }); t(f + ' ' + w + 'px 字200%: 紙には空きを足さない', (await page.evaluate(() => getComputedStyle(document.body).marginBottom)) === '0px'); }
    await ctx.close();
  }
}

const NO_BALL = ['index.html', 'kintai-self.html'];
const ALL = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && /<script(?: defer)? src="su-report\.js\?v=/.test(read(f))).sort();
if (want('pages')) {
  console.log('■ su-report.js を読む全部の画面（幅390・320px）');
  const all = ALL, moved = new Set();
  t('丸の無い画面はメニューと自分の勤怠だけ（' + all.length + '画面）', JSON.stringify(all.filter((f) => !/<script src="su-appnav\.js\?v=/.test(read(f)))) === JSON.stringify(NO_BALL));
  for (const f of all) for (const w of [390, 320]) {
    const { ctx, page } = await open(f, { vp: { width: w, height: w === 320 ? 568 : 844 }, after: 1800 }), no = NO_BALL.includes(f);
    let s = await until(page, no ? isFab : (x) => isRow(x) || x.gate, 5000);
    if (!no && s.gate) { await page.waitForTimeout(3000); s = await look(page); }
    const over = await page.evaluate(() => { const b = document.querySelector('.su-apn-panel'); return b ? b.querySelectorAll('.su-apn-rep').length : -1; });
    const ok = no ? isFab(s) : (isRow(s) && over === 1 && s.pad !== '72px' && s.inner === 0);
    if (!no && s.gate) t(f + ' ' + w + 'px: 画面の止めの覆いで、丸もボタンも描かれない（今までと同じ）', !s.fab && !s.row, s);
    else { t(f + ' ' + w + 'px: ' + (no ? '浮いたボタンのまま' : 'ボタンは浮かず、行が窓の中に1つ'), ok, { s, over }); if (!no && ok) moved.add(f); }
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, f.replace('.html', '') + '-' + w + '.png') });
    await ctx.close();
  }
  console.log('  行へ移った画面: ' + moved.size + '／' + all.length);
}

if (want('wide')) {
  console.log('■ su-report.js を読む全部の画面（幅1280・1024・1440px）');
  const moved = new Set();
  for (const f of ALL) {
    const no = NO_BALL.includes(f), { ctx, page } = await open(f, { vp: PC, init: WATCH, after: 1500 }), out = [];
    for (const w of [1280, 1024, 1440]) {
      if (w !== 1280) { await page.setViewportSize({ width: w, height: 800 }); await page.waitForTimeout(700); }
      const s = await until(page, no ? isFab : isRow);
      const g = no ? null : await page.evaluate(() => { const b = document.querySelector('.su-apn-ball').getBoundingClientRect(); return { n: document.querySelectorAll('.su-apn-panel .su-apn-rep').length, right: Math.round(innerWidth - b.right), top: Math.round(b.top) }; });
      const ok = no ? isFab(s) : isRow(s) && g.n === 1 && s.pad !== '72px' && s.inner === 0;
      t(f + ' ' + w + 'px: ' + (no ? '浮いたボタンのまま' : 'ボタンは浮かず、行が窓の中に1つ・ボタンのための空きは無い'), ok, { s, g }); out.push(ok);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, f.replace('.html', '') + '-' + w + '.png') });
    }
    if (!no) {
      const seen = await page.evaluate(() => window.__seen);
      t(f + ': 開いてから幅を変え終わるまで、ボタンも下の空きも1コマも出ない', seen.n > 20 && !seen.fab && !seen.pad, seen);
      await page.click('.su-apn-ball'); await page.waitForSelector('.su-apn-panel[open] .su-apn-rep'); await page.waitForTimeout(450);
      const r = await page.evaluate(() => { const r = document.querySelector('.su-apn-rep'), q = r.getBoundingClientRect(), b = document.querySelector('.su-apn-panel').getBoundingClientRect(); return { h: q.height, bottom: Math.abs(q.bottom - b.bottom), in: b.bottom <= innerHeight && b.right <= innerWidth, w: b.width, seen: document.elementFromPoint(q.left + 40, q.top + q.height / 2) === r }; });
      await page.click('.su-apn-rep'); await page.waitForTimeout(300);
      const o = await page.evaluate(() => ({ rep: document.querySelector('.sur-dlg').open, nav: document.querySelector('.su-apn-panel').open }));
      await page.keyboard.press('Escape'); await page.waitForTimeout(900); const e = await until(page, isRow);
      t(f + ': 行は窓の一番下（44px 以上）・押すと報告の窓だけが出て、閉じても行のまま', r.h >= 44 && r.bottom <= 1 && r.in && r.seen && o.rep && !o.nav && isRow(e), { r, o, e });
      if (out.every(Boolean)) moved.add(f);
    }
    await page.emulateMedia({ media: 'print' });
    const p = await page.evaluate(() => ({ shown: ['.sur-fab', '.sur-dlg', '.su-apn', '.su-apn-panel'].filter((q) => { const e = document.querySelector(q); return e && getComputedStyle(e).display !== 'none'; }), mb: getComputedStyle(document.body).marginBottom }));
    t(f + ': 紙にはボタンも丸も窓も出ず、空きも付かない', !p.shown.length && p.mb !== '72px', p);
    await ctx.close();
  }
  console.log('  行へ移った画面: ' + moved.size + '／' + ALL.length);
}
await browser.close(); if (srv.close) srv.close();
console.log('\n' + (fail ? '✗' : '✓') + ' 「不具合を報告」（右上の丸の窓の行）: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
