/* check/appnav_e2e.mjs — 右上に浮かぶアプリ切替のメニュー（su-appnav.js・2026-12-26 本人指示）の通し試験と撮影
 *   node check/appnav_e2e.mjs [--only basic|single|role|menuonly|same|state|overlap|scroll|follow|misc]（書かなければ全部）
 * 本物の Chromium で開き（外へは通信しない・ログインと答えは偽物・架空データだけ）、
 *   basic   丸を押すと窓が開き、押したアプリが新しいタブで開く・閉じ方・焦点・キーと二度押しが裏の画面へ抜けない
 *   single  ホーム画面に追加したアプリ（新しいタブが無い）では、確かめてから今の画面と入れ替わる
 *   role    役割の控えが無い時に1回だけ確かめる・失敗した時の確かめ直し・2分触らない窓は閉じる・定義の読み直し・遅れて届いた施設情報
 *   menuonly 使える人の管理では、一覧を読みに行かず「メニュー」だけを出す
 *   same    メニュー（index.html）に出ているタイルと、浮かぶ一覧の開く先が同じ並び（役割なし・現場の端末・管理者の控え）
 *   state   確かめ中・読み込み中・失敗ともう一度読む・ログインが変わったら閉じる
 *   overlap 載せる29画面と使える人の管理と別の正本から配る3画面×4つの幅で、丸が右上の押せる部品に重ならず、空く所があれば間を 8px 以上あける（表は check/out/appnav/overlap.json）
 *   scroll  少し送って窓を開け閉めした時・送った状態で読み込み直した時・初回の案内を閉じた時の丸の高さ・丸の二度押し
 *   follow  全画面で、ウィンドウと中の枠を送っても丸が同じ所にあり、少し送って開け閉めしても貼り付いた部品に重ならない（check/out/appnav/scroll.json）
 *   misc    枠の中では出ない・送っても付いてくる・窓・指摘の板・覆いが出ている間は隠れる・印刷に出ない・文字 200%
 *   outside 同じサイトの別のフォルダのアプリ（排泄ケア記録・ケアログ・厨房の形の架空の画面）から読んでも、見た目・一覧・開く先を care-tools の置き場から解く
 * を確かめ、check/out/appnav/ に絵を残す。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPlaywright, startServer, ensureDir, parseArgs, writeJson, FIXED_TIME } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'appnav'));
const args = parseArgs(process.argv.slice(2));
const want = (k) => !args.only || String(args.only).split(',').includes(k);
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });

const PAGES = fs.readdirSync(ROOT).filter((f) => /\.html$/.test(f) && fs.readFileSync(path.join(ROOT, f), 'utf8').includes('<script src="su-appnav.js?v=')).sort();
const PC = { width: 1280, height: 900 }, TAB = { width: 820, height: 1180 }, IPH = { width: 375, height: 812 }, BIG = { width: 195, height: 600 };
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co', TOKEN = 'sb-jhbernqawjrzqwrmqrih-auth-token';

const srv = await startServer(ROOT);
const browser = await chromium.launch();

/* ── ログインの偽物（管理者・2段階認証済み・架空のアカウント） ── */
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const UID = '00000000-0000-4000-8000-0000000a99a0', MAIL = 'check-appnav@example.invalid';
const JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: UID, email: MAIL, role: 'authenticated', aal: 'aal2', exp: 4102444800 }) + '.check';
const SESSION = JSON.stringify({ access_token: JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh',
  user: { id: UID, email: MAIL, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
function supabase(route) {
  const req = route.request(), u = new URL(req.url());
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const json = (v, st) => route.fulfill({ status: st || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  const m = /\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(u.pathname);
  if (m) {
    if (m[1] === 'my_account') return json({ role: 'admin', mfa: true });
    if (m[1] === 'menu_get') return json({ ok: true, role: 'admin', config: null });
    if (m[1] === 'app_access_mine') return json({ ok: true, role: 'admin', rules: null, mine: null, updatedAt: null });
    return json({ code: 'PGRST202', message: 'appnav_e2e: not served' }, 404);
  }
  if (/\/rest\/v1\/allowed_accounts/.test(u.pathname)) {
    const one = { role: 'admin', label: '架空 管理', email: MAIL, is_active: true, allow_password: false, tenant_id: '00000000-0000-4000-8000-0000000a99a1' };
    const more = [['office', '架空 事務'], ['field', '架空 現場']].map(([role, label], i) => Object.assign({}, one, { role, label, email: 'check-appnav' + i + '@example.invalid' }));
    return json(/vnd\.pgrst\.object/.test(req.headers().accept || '') ? one : /email=eq/.test(u.search) ? [one] : [one].concat(more));
  }
  if (/\/auth\/v1\/user/.test(u.pathname)) return json({ id: UID, email: MAIL, aud: 'authenticated', role: 'authenticated' });
  if (/\/auth\/v1\/factors|\/mfa/.test(u.pathname)) return json({ currentLevel: 'aal2', nextLevel: 'aal2', all: [], totp: [] });
  if (/\/rest\/v1\//.test(u.pathname)) return json([]);
  return json({ ok: true });
}
/* 押下の時刻の記録（ページのどの受け口より先に付けるので、部品が止めた押下も残る。読むだけで、出来事には触らない・読み込み直しの後も入る） */
const record = (ctx) => ctx.addInitScript(() => {
  window.__pd = []; window.__pu = [];
  window.addEventListener('pointerdown', (e) => { window.__pd.push(e.timeStamp); }, { capture: true, passive: true });
  window.addEventListener('pointerup', (e) => { window.__pu.push(e.timeStamp); }, { capture: true, passive: true });
});
const seed = (ctx, st) => ctx.addInitScript((o) => { try { for (const k of Object.keys(o)) if (localStorage.getItem(k) === null) localStorage.setItem(k, o[k]); } catch (e) { /* 入れられない時は空の端末 */ } }, st);

/* file を開き、丸が出るのを待つ。st＝端末の控え・setup(ctx)＝横取りを足す */
async function open(file, { vp = PC, st = {}, setup, mobile = false, wait = true, clock = false } = {}) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: mobile, hasTouch: mobile, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route((u) => !String(u).startsWith(srv.url + '/'), (r) => r.abort());
  await record(ctx);
  if (setup) await setup(ctx);
  await seed(ctx, st);
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  if (clock) await page.clock.install({ time: FIXED_TIME });   // 時計を進められる形
  await page.goto(srv.url + '/' + file, { waitUntil: 'load' });
  if (wait) await page.waitForSelector('#su-apn', { state: 'attached', timeout: 15000 });
  return { ctx, page, errs };
}
const BALL = '#su-apn .su-apn-ball', ROW = '#su-apn-panel .su-apn-item';
async function openList(page) {
  await page.click(BALL);
  await page.waitForSelector('#su-apn-panel[open] .su-apn-grid', { timeout: 10000 });
  await page.waitForTimeout(400);   // 開いてから 350ms は、指・マウスの押下を窓の中で受けない（二度押しの守り）
}
/* 窓を閉じた所を、別の押下として押せるまで待つ（閉じてから1秒は、同じ所の押下を通さない） */
const calm = (page) => page.waitForTimeout(1100);
/* 起きるまで待つ: read() を短い間をあけて読み直し、ok になった時か時間切れの時の値を返す（待つのは node の側＝ページの時計が偽物でも進む。時間切れの値は、呼んだ側の式でそのまま落ちる） */
const poll = async (page, read, ok, ms = 3000) => { const t0 = Date.now(); for (;;) { const v = await read(); if (ok(v) || Date.now() - t0 >= ms) return v; await page.waitForTimeout(50); } };
/* 窓が閉じ、close の出来事も届いて丸の印が戻るまで（dlg.open は close の出来事より先に false になる） */
const shutDone = (page) => poll(page, () => page.evaluate(() => !document.getElementById('su-apn-panel').open && document.querySelector('#su-apn .su-apn-ball').getAttribute('aria-expanded') === 'false'), (v) => v);
/* 時間の前提が崩れた回（機械が混んで、2回の押下の間が守りの時間を超えた）は数えず、元へ戻してやり直す。go は実際の間（ms）を返す。3回とも外れたら落とす */
let redo = 0;
async function within(name, limit, go, reset) {
  const seen = [];
  for (let i = 1; i <= 3; i++) {
    if (i > 1) await reset();
    const gap = await go();
    if (gap < limit) return true;
    seen.push(Math.round(gap)); redo++;
    console.log('  やり直し ' + i + '/3: ' + name + '（2回の押下の間 ' + Math.round(gap) + 'ms・上限 ' + limit + 'ms）');
  }
  t(name + ': 2回の押下の間を守りの時間の内に収められなかった（負荷）', false, seen);
  return false;
}
const IN_OPEN = 300, IN_SHUT = 900;   // 開いた直後の守り（350ms）・閉じた後の守り（1秒）より十分短い間
/* 閉じた後の守り（1秒）の外の押下: 1つ前の押下から本当に1秒より後だったかを記録で確かめ、短ければやり直す */
async function later(page, ms, tap, clear) {
  let gap = 0;
  for (let i = 1; i <= 3 && !(gap > 1000); i++) {
    if (i > 1) { redo++; console.log('  やり直し: 守りの外の押下が早すぎた（' + Math.round(gap) + 'ms）'); await clear(); }
    await page.waitForTimeout(ms); await tap();
    gap = await page.evaluate(() => window.__pd[window.__pd.length - 1] - window.__pd[window.__pd.length - 2]);
  }
  return gap > 1000;
}
/* 開いた新しいタブを片付け、窓を閉じて、守りの時間を過ぎるまで待つ */
const tidy = async (ctx, page) => { for (const p of ctx.pages()) if (p !== page) await p.close(); await page.bringToFront(); await page.keyboard.press('Escape'); await shutDone(page); await calm(page); };
/* 管理者でログインした事務所PCとして、画面ごとの架空の材料（check/fixtures）で開く */
const FX = { 'kintai-clock.html': 'kintai', 'support-overview.html': 'work-schedule' };
async function openReal(file, vp, mobile, { clock = false, setup, wait = true } = {}) {
  const name = FX[file] || file.replace('.html', ''), fp = path.join(HERE, 'fixtures', name + '.mjs');
  const fx = fs.existsSync(fp) ? await import(pathToFileURL(fp).href) : null;
  const st = Object.assign({ su_device_role: 'office', [TOKEN]: SESSION }, fx && fx.storage && typeof fx.storage === 'object' ? fx.storage : {});
  let flags = { supabase: {} }; try { if (st.su_backend_flags) flags = JSON.parse(st.su_backend_flags); } catch (e) { /* 全部切 */ }
  const ctx = await browser.newContext({ viewport: vp, isMobile: mobile, hasTouch: mobile, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route((u) => !String(u).startsWith(srv.url + '/'), (r) => r.abort());
  await ctx.route(SB + '/**', supabase);
  await ctx.route('**/su-backend.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(flags) }));
  if (fx && fx.match && fx.respond) await ctx.route(fx.match, (r) => { let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (e) { /* 本文なし */ } return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(fx.respond(b)) }); });
  for (const x of (fx && fx.routes) || []) if (x && x.match && x.handle) await ctx.route(x.match, x.handle);
  await record(ctx);
  if (setup) await setup(ctx);
  await seed(ctx, st);
  const page = await ctx.newPage(), errs = [], reqs = [];
  page.on('request', (q) => reqs.push(q.url()));
  page.on('pageerror', (e) => errs.push(String(e && e.message || e).slice(0, 160)));
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  if (clock) await page.clock.install({ time: FIXED_TIME }); else await page.clock.setFixedTime(FIXED_TIME);
  await page.goto(srv.url + '/' + file, { waitUntil: 'load', timeout: 45000 });
  if (wait) await page.waitForSelector('#su-apn', { state: 'attached', timeout: 15000 });
  return { ctx, page, errs, reqs };
}
/* 位置が落ち着く（1.2秒の間 変わらない）まで待つ */
const settle = (page, first = 2500) => page.evaluate(async (first) => {
  const g = () => { const w = document.getElementById('su-apn'); return w.getBoundingClientRect().top + '|' + w.hasAttribute('data-hide'); };
  let last = '', same = 0;
  await new Promise((r) => setTimeout(r, first));
  for (let i = 0; i < 40 && same < 6; i++) { const v = g(); same = v === last ? same + 1 : 0; last = v; await new Promise((r) => setTimeout(r, 200)); }
}, first);
/* 部品と別に、同じ決まりを素直に書いて確かめる */
const probe = (page) => page.evaluate(() => {
  const w = document.getElementById('su-apn'), b = w.getBoundingClientRect(), hid = getComputedStyle(w).visibility === 'hidden';
  const xs = [b.left + 3, (b.left + b.right) / 2, b.right - 3], ys = [b.top + 3, (b.top + b.bottom) / 2, b.bottom - 3], pts = xs.flatMap((x) => ys.map((y) => [x, y]));
  const top = (p) => document.elementsFromPoint(p[0], p[1]).filter((e) => !w.contains(e))[0];
  /* buried＝丸より手前に描かれている物（丸の点のいちばん上が丸でない）。丸が見えず押せない。覆い（窓・止めの板）の下は cover で別に見る */
  let buried = '';
  for (const p of pts) { const e0 = document.elementsFromPoint(p[0], p[1])[0]; if (e0 && !w.contains(e0)) buried = e0.id ? '#' + e0.id : e0.tagName.toLowerCase() + '.' + String(e0.getAttribute('class') || '').split(' ')[0]; }
  let press = '', soft = '', cover = '', under = '';   // under＝送られて丸の下を通っているだけの押せる部品（数えない・表に出すだけ）
  for (const p of pts) {
    const e = top(p); if (!e) continue;
    for (let a = e; a; a = a.parentElement) { const c = getComputedStyle(a); if (a.matches('dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"]') || (c.position === 'fixed' && +c.zIndex >= 40 && a.offsetWidth > innerWidth * 0.89 && a.offsetHeight > innerHeight * 0.59)) cover = a.id || a.className || a.tagName; }
    let stuck = false, moved = scrollY > 1;
    for (let a = e; a; a = a.parentElement) { const c = getComputedStyle(a); if (/fixed|sticky/.test(c.position)) stuck = true; if (a.scrollTop > 1 && a !== document.documentElement) moved = true; }
    const who = (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.className && e.className.baseVal === undefined ? e.className : '').split(' ')[0]);
    if (!stuck && moved) { if (e.closest('a[href],button,input,select,textarea,summary,label,[role="button"],[role="tab"],[role="link"],[data-on-click]')) under = who; continue; }
    if (e.closest('a[href],button,input,select,textarea,summary,label,[role="button"],[role="tab"],[role="link"],[data-on-click]')) press = who;
    else if ((() => { for (let a = e; a; a = a.parentElement) if (a.tabIndex >= 0 && a.hasAttribute('tabindex') && !/auto|scroll/.test(getComputedStyle(a).overflow)) return true; return false; })()) press = who;
    else if (e.closest('svg,img,canvas,video,iframe') || [...e.childNodes].some((n) => { if (n.nodeType !== 3 || !n.nodeValue.trim()) return false; const g = document.createRange(); g.selectNodeContents(n); return [...g.getClientRects()].some((q) => q.left < b.right && q.right > b.left && q.top < b.bottom && q.bottom > b.top); })) soft = who;
  }
  return { hid, cover, press, soft, under, buried, x: b.left, y: b.top, right: b.right, vw: visualViewport.width, shift: parseInt(w.style.getPropertyValue('--su-apn-shift') || '0', 10), over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
});
/* 丸と、いちばん近い押せる部品の間（px・41＝40px より離れている）。部品と別に、丸の外側を 1px ずつ広げながら細かく見て測る（右は画面の端なので見ない）。
   room＝上限（画面の高さの4割か 240px）の中に、押せる部品に重ならず間が 8px 以上の所があるか（無い画面だけ、間が狭いままでよい）。
   今いる所が字や絵の上でない時は、字や絵の上にしか無い所は数えない（roomText に出すだけ） */
const gapOf = (page, soft) => page.evaluate((soft) => {
  const w = document.getElementById('su-apn'), b = w.getBoundingClientRect(), cur = parseInt(w.style.getPropertyValue('--su-apn-shift') || '0', 10);
  const PRESS = 'a[href],button,input,select,textarea,summary,label,[role="button"],[role="tab"],[role="link"],[data-on-click]', memo = new Map();
  const pressEl = (e) => {
    if (memo.has(e)) return memo.get(e);
    let hit = !!e.closest(PRESS), stuck = false, moved = scrollY > 1;
    for (let a = e; a; a = a.parentElement) {
      const c = getComputedStyle(a);
      if (a.hasAttribute('tabindex') && a.tabIndex >= 0 && !/auto|scroll/.test(c.overflow)) hit = true;
      if (/fixed|sticky/.test(c.position)) stuck = true;
      if (a.scrollTop > 1 && a !== document.documentElement) moved = true;
    }
    memo.set(e, hit && (stuck || !moved)); return memo.get(e);
  };
  const at = (x, y) => { if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null; const e = document.elementsFromPoint(x, y).filter((v) => !w.contains(v))[0]; return e && pressEl(e) ? e : null; };
  const texty = (top) => {
    const box = { l: b.left, r: b.right, t: top, b: top + b.height }, seen = new Set();
    for (let y = 1; y < b.height; y += 3) for (let x = 1; x < b.width; x += 3) {
      const e = document.elementsFromPoint(b.left + x, top + y).filter((v) => !w.contains(v))[0];
      if (!e || seen.has(e)) continue; seen.add(e);
      if (e.closest('svg,img,canvas,video,iframe')) return true;
      for (const n of e.childNodes) { if (n.nodeType !== 3 || !n.nodeValue.trim()) continue; const g = document.createRange(); g.selectNodeContents(n); if ([...g.getClientRects()].some((q) => q.left < box.r && q.right > box.l && q.top < box.b && q.bottom > box.t)) return true; }
    }
    return false;
  };
  const inside = (top) => { for (let y = 1; y < b.height; y += 3) for (let x = 1; x < b.width; x += 3) if (at(b.left + x, top + y)) return true; return false; };
  const gap = (top, far) => {
    for (let d = 0; d <= far; d++) {
      const o = d + 0.5, L = b.left - o, T = top - o, B = top + b.height + o;
      for (let y = T; y <= B; y += 2) { const e = at(L, y); if (e) return [d, e]; }
      for (let x = L; x < b.right; x += 2) { const e = at(x, T) || at(x, B); if (e) return [d, e]; }
    }
    return [far + 1, null];
  };
  const [g, e] = gap(b.top, 40), out = { gap: g, near: e ? (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + String(e.getAttribute('class') || '').split(' ')[0]) : '', room: null };
  if (g < 8) { out.room = false; for (let n = 0; n <= Math.min(240, innerHeight * 0.4) && out.room === false; n += 8) { const top = b.top - cur + n; if (inside(top) || gap(top, 7)[0] < 8) continue; if (soft || !texty(top)) out.room = n; else if (out.roomText === undefined) out.roomText = n; } }
  return out;
}, soft);
/* 通所の無い架空の施設（形だけ） */
const FAC_DAYLESS = JSON.parse(fs.readFileSync(path.join(ROOT, 'facility-profile.sample.json'), 'utf8'));
FAC_DAYLESS.offices = FAC_DAYLESS.offices.filter((o) => o.kind !== '通所');
const rows = (page) => page.$$eval(ROW, (a) => a.map((x) => x.getAttribute('data-to')));
const isOpen = (page) => page.evaluate(() => document.getElementById('su-apn-panel').open);

const mid = async (page, sel) => { const l = page.locator(sel).first(); await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
/* 同じ場所を続けて2回（マウスは二度押し・指は ms 空けて2回タップ）。実際の間（1回目を離してから2回目を離すまで・ms）を返す。
   守りは click（離した時）で掛かり、2回目の押した瞬間はこの間より必ず早い。画面が移って記録を読めない時は、node の側で測った長さ（実際の間より必ず長い） */
const twice = async (page, [x, y], ms, touch) => {
  await page.evaluate(() => { window.__pd.length = 0; window.__pu.length = 0; });
  const t0 = Date.now();
  if (touch) { await page.touchscreen.tap(x, y); await page.waitForTimeout(ms); await page.touchscreen.tap(x, y); }
  else {
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(ms);
    await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 });
  }
  const took = Date.now() - t0;
  const u = await page.evaluate(() => window.__pu.slice()).catch(() => []);
  return u.length === 2 ? u[1] - u[0] : took;
};
/* 窓の外で、画面まで届いた押下を数える */
const spy = (page) => page.evaluate(() => { window.__hit = []; document.addEventListener('click', (e) => { if (!e.target.closest('#su-apn-panel')) { const b = e.target.closest('button,a,input,select') || e.target; window.__hit.push(b.id || b.className || b.tagName); } }, true); });
const hits = (page) => page.evaluate(() => window.__hit || ['画面が移った']);

try {
  if (want('basic')) {
    console.log('\n— 1. 開く・新しいタブ・閉じる —');
    const { ctx, page, errs } = await open('help.html');
    const box = await page.locator(BALL).boundingBox();
    t('丸は右上（右端から 8px 前後）・48px', Math.abs(PC.width - box.x - box.width - 8) < 20 && box.width === 48 && box.height === 48, box);
    t('開くまで index.html を読まない・su-menu.js も読まない', await page.evaluate(() => !performance.getEntriesByType('resource').some((e) => /index\.html|su-menu\.js/.test(e.name))));
    await page.waitForTimeout(1600);
    await shot(page, 'pc-closed');
    await openList(page);
    await page.waitForTimeout(300);
    await shot(page, 'pc-open');
    const st = await page.evaluate(() => {
      const d = document.getElementById('su-apn-panel'), a = [...d.querySelectorAll('a.su-apn-item')];
      return { first: d.querySelector('.su-apn-item').textContent, href: d.querySelector('.su-apn-item').getAttribute('href'), secs: d.querySelectorAll('.su-apn-sec').length, n: a.length,
        attrs: a.every((x) => x.target === '_blank' && x.rel === 'noopener'), cur: [...d.querySelectorAll('.su-apn-cur')].map((x) => x.tagName + x.textContent),
        focus: document.activeElement.className, exp: document.querySelector('#su-apn .su-apn-ball').getAttribute('aria-expanded'), ball: getComputedStyle(document.getElementById('su-apn')).visibility,
        small: a.filter((x) => x.getBoundingClientRect().height < 44).length };
    });
    t('先頭は「メニュー」・区分とアプリが並ぶ', /メニュー/.test(st.first) && st.href === 'index.html' && st.secs >= 4 && st.n >= 15, st);
    t('行は全部 新しいタブ・rel=noopener・高さ 44px 以上', st.attrs && st.small === 0, st);
    t('今の画面（使い方）は押せない行で1枚だけ', st.cur.length === 1 && /^SPAN.*使い方・困った時（今の画面）$/.test(st.cur[0]), st.cur);
    t('初めの焦点は × ・丸は隠れて aria-expanded=true', st.focus === 'su-apn-x' && st.exp === 'true' && st.ball === 'hidden', st);
    /* Tab で窓の外（画面の部品）へ出ない */
    let out = 0;
    for (let i = 0; i < st.n + 6; i++) { await page.keyboard.press('Tab'); if (await page.evaluate(() => { const a = document.activeElement; return a !== document.body && !document.getElementById('su-apn-panel').contains(a); })) out++; }
    t('Tab で裏の画面の部品へ移らない', out === 0, out);
    /* 押すと新しいタブ */
    const before = page.url();
    const [np] = await Promise.all([ctx.waitForEvent('page'), page.click(ROW + '[data-to="unsent.html"]')]);
    await np.waitForLoadState('domcontentloaded');
    t('押したアプリが新しいタブで開き、元のタブはそのまま', /\/unsent\.html$/.test(np.url()) && page.url() === before, [np.url(), page.url()]);
    await np.close();
    await page.waitForFunction(() => !document.getElementById('su-apn-panel').open);
    t('開いた後は窓が閉じる', !(await isOpen(page)));
    /* 閉じる道とキー */
    await page.evaluate(() => { window.__keys = []; document.addEventListener('keydown', (e) => window.__keys.push(e.key)); });
    const closedAt = (cls) => poll(page, () => page.evaluate((cls) => { const a = document.activeElement, b = document.querySelector('#su-apn .su-apn-ball'); return !document.getElementById('su-apn-panel').open && (cls ? a === b : a === document.body) && b.getAttribute('aria-expanded') === 'false' && getComputedStyle(b).visibility === 'visible'; }, cls), (v) => v);
    const closedOk = () => closedAt('ball'), closedBody = () => closedAt('');
    const keyOpen = async () => { await page.focus(BALL); await page.keyboard.press('Enter'); await page.waitForSelector('#su-apn-panel[open] .su-apn-grid'); await page.waitForTimeout(400); };
    /* 指・マウスで開いた時は、閉じても丸に焦点を残さない（次のキーは画面へ届く） */
    await calm(page); await openList(page); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    t('マウスで開いて Esc で閉じた後、焦点は丸に残らない', await closedBody());
    await openList(page); await page.mouse.click(200, 500); await page.waitForTimeout(100);
    t('マウスで開いて窓の外で閉じた後、焦点は丸に残らない', await closedBody());
    await openList(page); await page.click('.su-apn-x'); await page.waitForTimeout(100);
    t('マウスで開いて × で閉じた後、焦点は丸に残らない', await closedBody());
    await page.evaluate(() => { window.__keys.length = 0; });
    /* キーボードで開いた時は、閉じたら丸へ戻る */
    await keyOpen(); await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    t('Esc で閉じて丸に焦点が戻る', await closedOk());
    await page.keyboard.press('Enter'); await page.waitForSelector('#su-apn-panel[open] .su-apn-grid');
    t('丸は Enter でも開く', await isOpen(page));
    await page.waitForTimeout(400);
    await page.mouse.click(200, 500); await page.waitForTimeout(100);
    t('窓の外を押すと閉じて丸に焦点が戻る', await closedOk());
    await keyOpen(); await page.click('.su-apn-x'); await page.waitForTimeout(100);
    t('× で閉じて丸に焦点が戻る', await closedOk());
    await keyOpen(); await page.click('.su-apn-sec >> nth=0');
    t('窓の中の余白を押しても閉じない', await isOpen(page));
    const ring = () => page.evaluate(() => { const a = document.activeElement, c = getComputedStyle(a); return [a.className, a.matches(':focus-visible'), c.outlineStyle, c.boxShadow]; });
    t('余白を押した時、箱に焦点の輪を出さない（輪を消す指定を使わずに）', JSON.stringify(await ring()) === JSON.stringify(['su-apn-box', false, 'none', 'none']), await ring());
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    t('余白を押した後の Esc でも閉じる', await closedOk());
    t('窓の中のキーと、丸を押すキー（Enter）は裏の画面へ届かない', (await page.evaluate(() => window.__keys.length)) === 0, await page.evaluate(() => window.__keys));
    await page.keyboard.press('5'); await page.keyboard.press('Meta+k'); await page.keyboard.press('Tab');
    t('丸に焦点がある時の、ほかのキーは裏の画面へ届く', JSON.stringify(await page.evaluate(() => window.__keys)) === JSON.stringify(['5', 'Meta', 'k', 'Tab']), await page.evaluate(() => window.__keys));
    t('index.html を読むのはページの間に1回だけ', (await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /index\.html/.test(e.name)).length)) === 1);
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
  }

  if (want('basic')) {
    /* 週間計画の保存のキー: 窓を閉じた後（焦点は丸）も、開く前と同じに画面が受け取る */
    const { ctx, page } = await openReal('care-schedule.html', PC, false);
    await settle(page);
    await page.evaluate(() => { window.__s = []; window.addEventListener('keydown', (e) => { if (e.key === 's') window.__s.push(e.defaultPrevented); }); });
    const save = async () => { await page.evaluate(() => { window.__s.length = 0; }); await page.keyboard.press('Meta+s'); return page.evaluate(() => JSON.stringify(window.__s)); };
    const k0 = await save();
    await page.click(BALL); await page.waitForTimeout(300); const kIn = await save();
    await page.waitForTimeout(200); await page.click('.su-apn-x'); await page.waitForTimeout(200); const k1 = await save();
    await calm(page);
    await page.click(BALL); await page.waitForTimeout(300); await page.keyboard.press('Escape'); await page.waitForTimeout(200); const k2 = await save();
    t('週間計画: 窓を閉じた後も Cmd+S が画面へ届く（× の後・Esc の後）・窓の中では届かない', k0 === '[true]' && k1 === '[true]' && k2 === '[true]' && kIn === '[]', { k0, kIn, k1, k2 });
    await ctx.close();
  }

  if (want('basic')) {
    console.log('\n— 1-1b. 二度押し —');
    for (const [file, vp, mb, ms] of [['care-schedule.html', PC, false, 60], ['kintai.html', PC, false, 60], ['help.html', IPH, true, 150], ['care-schedule.html', IPH, true, 150]]) {
      let ctx, page, errs, pops, url, at;
      const start = async () => {
        if (ctx) await ctx.close();
        ({ ctx, page, errs } = await openReal(file, vp, mb));
        pops = 0; ctx.on('page', () => { pops++; });
        await settle(page); await openList(page); await spy(page);
        url = page.url(); at = await mid(page, '.su-apn-x');
      };
      await start();
      /* 外れた回の2回目は裏の画面を動かすことがあるので、開き直してやり直す */
      if (!await within(file + ' ' + vp.width + 'px: ×の二度押し', IN_SHUT, async () => { const gap = await twice(page, at, ms, mb); await page.waitForTimeout(600); return gap; }, start)) { await ctx.close(); continue; }
      await shutDone(page);
      const got = await hits(page), under = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y), b = e && (e.closest('button,a') || e); return b ? b.id || b.className || b.tagName : ''; }, at);
      t(file + ' ' + vp.width + 'px: ×の二度押しの2回目が裏の画面（真下は ' + under + '）へ届かず、窓も開き直さない', got.length === 0 && !(await isOpen(page)) && page.url() === url && pops === 0, { got, url: page.url(), pops });
      await page.evaluate(() => { document.addEventListener('click', (e) => { if (!e.target.closest('#su-apn-panel,#su-apn')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true); });   // 届いたことだけを見る（画面は動かさない）
      const out = await later(page, 1100, () => (mb ? page.touchscreen.tap(...at) : page.mouse.click(...at)), () => page.evaluate(() => { window.__hit.length = 0; }));
      await page.waitForTimeout(200);
      t(file + ' ' + vp.width + 'px: 閉じて1秒より後の、同じ所の押下は届く', out && (await hits(page)).length === 1 && errs.length === 0, [await hits(page), errs]);
      await ctx.close();
    }
    {
      /* 閉じた直後でも、ほかの場所の押下とキーボードは通す・窓の外の二度押し・行の二度押し */
      const { ctx, page } = await open('help.html');
      await page.waitForTimeout(1800); await openList(page); await spy(page);
      await page.click('.su-apn-x'); await page.mouse.click(300, 600);
      t('× を1回押して閉じた直後、ほかの場所の押下は画面へ届く', (await hits(page)).length === 1, await hits(page));
      await page.waitForTimeout(150); await page.focus(BALL); await page.keyboard.press('Enter'); await page.waitForTimeout(100);
      t('閉じた直後でも、丸は Enter で開く', await isOpen(page));
      await page.waitForTimeout(400); await page.evaluate(() => { window.__hit.length = 0; });
      const again = async () => { await tidy(ctx, page); await openList(page); await page.evaluate(() => { window.__hit.length = 0; }); };
      if (await within('窓の外の二度押し', IN_SHUT, async () => { const gap = await twice(page, [300, 600], 60, false); await page.waitForTimeout(200); await shutDone(page); return gap; }, again)) t('窓の外の二度押しは、閉じるだけで裏の画面へ届かない', !(await isOpen(page)) && (await hits(page)).length === 0, await hits(page));
      await calm(page); await openList(page); await page.evaluate(() => { window.__hit.length = 0; });
      let pops = 0; ctx.on('page', () => { pops++; });
      const rowTwice = async () => { const gap = await twice(page, await mid(page, ROW + '[data-to="unsent.html"]'), 60, false); await page.waitForTimeout(800); await poll(page, () => pops, (v) => v > 0); await shutDone(page); return gap; };
      if (await within('行の二度押し', IN_SHUT, rowTwice, async () => { await again(); pops = 0; })) t('行の二度押しで開く新しいタブは1つ・裏の画面へ届かない', pops === 1 && !(await isOpen(page)) && (await hits(page)).length === 0, [pops, await hits(page)]);
      await ctx.close();
    }
    /* 押した瞬間・離した瞬間に動く画面（ワークスケジュールの盤面など）: 閉じた所の真下に、押した瞬間に動く一時の部品を置いて確かめる。
       記録は document の bubble で取り、丸と窓（窓は丸の箱の隣にある）の中の分は数えない */
    for (const [mb, where] of [[false, '×'], [false, '窓の外'], [true, '×']]) {
      const tag = (mb ? '指' : 'マウス') + '・' + where + ': ';
      let ctx, page, errs, at;
      const start = async () => {
        if (ctx) await ctx.close();
        ({ ctx, page, errs } = await open('help.html', { vp: mb ? IPH : PC, mobile: mb }));
        await settle(page); await openList(page);
        at = where === '×' ? await mid(page, '.su-apn-x') : [300, 600];
        await page.evaluate(([x, y]) => {
          window.__ev = [];
          for (const k of ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click']) document.addEventListener(k, (e) => { if (!e.target.closest('#su-apn,#su-apn-panel')) window.__ev.push(k + ' ' + (e.target.id || e.target.tagName)); });
          const u = document.createElement('div'); u.id = 't-under';
          u.style.cssText = 'position:fixed;width:40px;height:40px;z-index:2147483647;left:' + (x - 20) + 'px;top:' + (y - 20) + 'px';
          u.addEventListener('pointerdown', () => u.setAttribute('data-hit', String(+(u.getAttribute('data-hit') || 0) + 1)));
          document.body.appendChild(u);
        }, at);
      };
      await start();
      const look = () => page.evaluate(([x, y]) => ({ ev: window.__ev.slice(), hit: document.getElementById('t-under').getAttribute('data-hit'), top: document.elementFromPoint(x, y).id, open: document.getElementById('su-apn-panel').open }), at);
      const once = ([x, y]) => (mb ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      if (!await within(tag + '二度押し（押した瞬間）', IN_SHUT, async () => { const gap = await twice(page, at, 60, mb); await page.waitForTimeout(300); return gap; }, start)) { await ctx.close(); continue; }
      await shutDone(page);
      const a = await look();
      t(tag + '二度押しで、押した瞬間・離した瞬間の出来事も裏へ1つも届かない', a.ev.length === 0 && a.hit === null && a.top === 't-under' && !a.open, a);
      const out = await later(page, 1200, () => once(at), () => page.evaluate(() => { window.__ev.length = 0; document.getElementById('t-under').removeAttribute('data-hit'); }));
      await page.waitForTimeout(100);
      const b = await look();
      t(tag + '閉じて1秒より後の、同じ所の押した瞬間は届く', out && b.hit === '1' && ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].concat(mb ? ['touchstart', 'touchend'] : []).every((k) => b.ev.includes(k + ' t-under')), b);
      const under = (v) => page.evaluate((v) => { document.getElementById('t-under').style.display = v; window.__ev.length = 0; }, v);
      const ready = async () => { await under('none'); await openList(page); await under(''); };   // 丸の上に重なるので、開く間だけ外す
      await ready();
      const near = async () => { await once(at); await once([30, (mb ? IPH : PC).height - 30]); await page.waitForTimeout(100); await shutDone(page); return page.evaluate(() => { const u = window.__pu; return u[u.length - 1] - u[u.length - 2]; }); };
      if (!await within(tag + '閉じた直後の、離れた所の押下', IN_SHUT, near, async () => { await calm(page); await ready(); })) { await ctx.close(); continue; }
      const c = await look();
      t(tag + '閉じた直後でも、離れた所（左下）の押した瞬間は届く', !c.open && c.hit === '1' && ['pointerdown', 'pointerup'].concat(mb ? ['touchstart', 'touchend'] : ['mousedown', 'mouseup']).every((k) => c.ev.some((v) => v.startsWith(k + ' '))) && errs.length === 0, [c, errs]);
      await ctx.close();
    }
    {
      /* 閉じた直後に離れた所で押し始め、閉じた所まで動かして離す: 押した瞬間が届いたなら、離した瞬間も届く（裏の画面をつかんだままにしない） */
      let ctx, page, errs, r;
      const start = async () => { if (ctx) await ctx.close(); ({ ctx, page, errs } = await open('help.html')); await settle(page); };
      await start();
      const drag = async () => {
        await openList(page);
        const at = await mid(page, '.su-apn-x');
        await page.evaluate(() => { window.__ev = []; for (const k of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) document.addEventListener(k, (e) => { if (!e.target.closest('#su-apn-panel')) window.__ev.push([k, Math.round(e.clientX), Math.round(e.timeStamp)]); }); document.addEventListener('click', (e) => { if (e.target.closest('.su-apn-x')) window.__shut = e.timeStamp; }, true); });
        await page.mouse.click(...at);
        await page.mouse.move(30, PC.height - 30); await page.mouse.down(); await page.mouse.move(...at, { steps: 3 }); await page.mouse.up(); await page.waitForTimeout(100);
        r = await page.evaluate(() => ({ ev: window.__ev, took: Math.round(window.__pu[window.__pu.length - 1] - window.__shut), open: document.getElementById('su-apn-panel').open }));
        return r.took;
      };
      if (await within('マウス・×: 閉じてから離すまで', IN_SHUT, drag, start)) t('マウス・×: 閉じた直後に離れた所で押し始め、閉じた所で離した時は、押した瞬間も離した瞬間も届く', !r.open && r.took < 1000 && JSON.stringify(r.ev.map((x) => x[0])) === JSON.stringify(['pointerdown', 'mousedown', 'pointerup', 'mouseup']) && errs.length === 0, [r, errs]);
      await ctx.close();
    }
    {
      /* 打刻: 番号を入れている途中で丸を開け閉めしても、続きの番号と Enter が画面に届く */
      const LOOK = { ok: true, staff: { id: 's1', name: '見本 一郎', kinds: ['in', 'out'] } };
      const run = async (touchBall) => {
        /* 時計の進む形で開く（止めた時計では、画面の側の重ね押しの守りが解けず、番号の画面へ進めない） */
        const { ctx, page } = await openReal('kintai-clock.html', PC, false, { clock: true, setup: (c) => c.route('**/rpc/kintai_clock_lookup*', (r) => r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(LOOK) })) });
        await settle(page);
        await page.click('[data-k="bycode"]'); await page.waitForTimeout(600);
        const at0 = await poll(page, () => page.evaluate(() => document.getElementById('k-main').getAttribute('data-v')), (v) => v === 'code');
        await page.keyboard.type('12');
        if (touchBall) { await openList(page); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
        await page.keyboard.type('34'); await page.keyboard.press('Enter'); await page.waitForTimeout(800);
        const r = await poll(page, () => page.evaluate(() => ({ kinds: document.querySelectorAll('#k-panel [data-p]').length, v: document.getElementById('k-main').getAttribute('data-v'), p: document.getElementById('k-panel').textContent.replace(/\s+/g, ' ').slice(0, 80), open: document.getElementById('su-apn-panel').open })), (v) => v.kinds === 2);
        await ctx.close();
        return Object.assign(r, { at0 });
      };
      const a = await run(false), b = await run(true);
      t('打刻: 番号の途中で丸を開いて Esc で閉じても、続きの番号と Enter は「決定」になる（丸に触らない時と同じ画面）', a.at0 === 'code' && a.kinds === 2 && JSON.stringify(a) === JSON.stringify(b) && !b.open, [a, b]);
    }
  }

  if (want('single')) {
    console.log('\n— 1-2. ホーム画面に追加したアプリ（新しいタブが無い） —');
    const { ctx, page, errs } = await open('help.html', { vp: IPH, mobile: true, setup: (c) => c.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true })) });
    let pops = 0; ctx.on('page', () => { pops++; });
    const at0 = page.url(), sub = () => page.textContent('.su-apn-sub'), asks = () => page.locator('#su-apn-ask').count();
    await openList(page);
    t('見出しの下の文は「今の画面から移ります」', (await sub()) === '今の画面から移ります', await sub());
    const n0 = (await rows(page)).length;
    await page.click(ROW + '[data-to="unsent.html"]'); await page.waitForTimeout(400);
    const face = await page.evaluate(() => { const d = document.getElementById('su-apn-panel'), b = [...d.querySelectorAll('.su-apn-acts button')]; return { p: d.querySelector('#su-apn-ask').textContent, b: b.map((x) => [x.textContent, x.getBoundingClientRect().height >= 44, getComputedStyle(x).fontSize]), rows: d.querySelectorAll('.su-apn-item').length, focus: document.activeElement.textContent }; });
    t('行を押しても移らず・新しいタブも開かず、確かめの面が出る', page.url() === at0 && pops === 0 && face.p === '「未送信の一覧」へ移ります。今の画面は閉じます。入力の途中なら、先に保存してから移ってください。' && face.rows === 0, face);
    t('ボタンは［移る］［やめる］・44px 以上・16px・初めの焦点は［やめる］', JSON.stringify(face.b) === JSON.stringify([['移る', true, '16px'], ['やめる', true, '16px']]) && face.focus === 'やめる', face);
    await shot(page, 'iphone-standalone-ask');
    await page.click('.su-apn-acts .su-apn-retry'); await page.waitForTimeout(200);
    t('［やめる］で一覧へ戻り、焦点は押した行・住所は同じ', (await rows(page)).length === n0 && page.url() === at0 && (await page.evaluate(() => document.activeElement.getAttribute('data-to'))) === 'unsent.html' && (await asks()) === 0);
    await page.click(ROW + '[data-to="index.html"]'); await page.waitForTimeout(100);
    t('メニューの行も確かめてから', page.url() === at0 && /「メニュー」へ移ります/.test(await page.textContent('#su-apn-ask')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    t('Esc で窓が閉じ、移らない', !(await isOpen(page)) && page.url() === at0);
    await openList(page);
    t('開き直したら確かめの面を残さず、一覧から', (await asks()) === 0 && (await rows(page)).length === n0);
    await page.click(ROW + '[data-to="unsent.html"]'); await page.waitForTimeout(400);
    await Promise.all([page.waitForURL(/\/unsent\.html$/), page.click('.su-apn-go')]);
    t('［移る］で同じタブの住所が変わり、新しいタブは開かない', /\/unsent\.html$/.test(page.url()) && pops === 0 && ctx.pages().length === 1);
    /* 一覧を読めない時（メニューの行だけの時）の［やめる］ */
    await ctx.route(/\/index\.html$/, (r) => r.abort());
    await page.waitForSelector('#su-apn', { state: 'attached' }); await page.waitForTimeout(500);
    await page.click(BALL); await page.waitForSelector('.su-apn-retry'); await page.waitForTimeout(400);
    await page.click(ROW); await page.waitForTimeout(400); await page.click('.su-apn-acts .su-apn-retry'); await page.waitForSelector('.su-apn-msg[role="alert"]');
    t('一覧を読めない時の［やめる］は、読み直して同じ知らせへ戻る', await isOpen(page) && (await asks()) === 0);
    t('画面のエラー 0', errs.length === 0, errs);
    await ctx.close();
    /* 行の二度押し: 2回目が、同じ場所に出た確かめの面の［移る］に当たっても移らない */
    for (const [vp, mb, gaps] of [[PC, false, [60]], [IPH, true, [60, 150]]]) for (const ms of gaps) {
      const o = await open('help.html', { vp, mobile: mb, setup: (c) => c.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true })) });
      const p = o.page, home = p.url(), tag = vp.width + 'px・' + ms + 'ms';
      await p.waitForTimeout(500); await openList(p);
      /* いちばん上の「メニュー」の行と、押した所が［移る］と重なる行（一度出して場所を測る） */
      await p.click(ROW); await p.waitForTimeout(400);
      const g = await p.locator('.su-apn-go').boundingBox(), x = g.x + g.width / 2;
      await p.click('.su-apn-acts .su-apn-retry'); await p.waitForTimeout(400);
      const over = await p.evaluate(([x, y0, y1]) => { const a = [...document.querySelectorAll('#su-apn-panel a.su-apn-item')].map((e) => [e.getAttribute('data-to'), e.getBoundingClientRect()]).filter(([, q]) => q.left <= x && q.right > x).map(([to, q]) => [to, Math.min(q.bottom, y1) - Math.max(q.top, y0)]).sort((m, n) => n[1] - m[1])[0]; return a; }, [x, g.y, g.y + g.height]);
      for (const to of ['index.html', over[0]]) {
        const q = await p.locator(ROW + '[data-to="' + to + '"]').boundingBox();
        const y = to === 'index.html' ? q.y + q.height / 2 : (Math.max(q.y, g.y) + Math.min(q.y + q.height, g.y + g.height)) / 2;
        const home2 = async () => { await p.goto(home, { waitUntil: 'load' }); await p.waitForSelector('#su-apn', { state: 'attached' }); await p.waitForTimeout(500); await openList(p); };
        if (!await within(tag + ': 「' + to + '」の行の二度押し', IN_OPEN, async () => { const gap = await twice(p, [x, y], ms, mb); await p.waitForTimeout(500); return gap; }, home2)) { await home2(); continue; }
        const at = p.url(), ask = at === home && await p.locator('#su-apn-ask').count() === 1;
        const top = at === home ? await p.evaluate(([x, y]) => document.elementFromPoint(x, y).className, [x, y]) : '移った';
        t(tag + ': 「' + to + '」の行の二度押しで、確かめの面が出たまま移らない' + (to === 'index.html' ? '' : '（2回目の真下は［移る］）'), at === home && ask && o.ctx.pages().length === 1 && (to === 'index.html' || (over[1] > 4 && top === 'su-apn-go')), { at, ask, over, top });
        if (at !== home) break;
        await p.click('.su-apn-acts .su-apn-retry'); await p.waitForTimeout(400);
      }
      if (p.url() === home) {
        const back = (await rows(p)).length > 5;
        await p.click(ROW + '[data-to="unsent.html"]'); await p.waitForTimeout(400);
        await Promise.all([p.waitForURL(/\/unsent\.html$/, { timeout: 5000 }).catch(() => {}), p.click('.su-apn-go')]);
        t(tag + ': その後の［やめる］は一覧へ戻り、350ms より後の［移る］1回で移る', back && /\/unsent\.html$/.test(p.url()) && o.errs.length === 0, [back, p.url(), o.errs]);
      }
      await o.ctx.close();
    }
    const n = await open('help.html', { vp: IPH, mobile: true });
    await openList(n.page);
    const [np] = await Promise.all([n.ctx.waitForEvent('page'), n.page.click(ROW + '[data-to="unsent.html"]')]);
    await np.waitForLoadState('domcontentloaded');
    t('ふつうのブラウザは今までどおり新しいタブ', /\/unsent\.html$/.test(np.url()) && /\/help\.html$/.test(n.page.url()) && (await n.page.textContent('.su-apn-sub')) === '新しいタブで開きます');
    await n.ctx.close();
  }

  if (want('role')) {
    console.log('\n— 1-3. 役割の控えが無い時に確かめる・開いたまま離れた時・持っている定義 —');
    const OFFICE = ['payroll.html', 'staff-master.html', 'kintai.html'], cacheOf = (page) => page.evaluate(() => localStorage.getItem('su_menu_v1'));
    const rpc = (reqs) => reqs.filter((u) => /\/rpc\/menu_get/.test(u)).length;
    {
      let hold = null;
      const { ctx, page, reqs, errs } = await openReal('unsent.html', PC, false, { setup: (c) => c.route('**/rpc/menu_get*', async (r) => { if (r.request().method() !== 'OPTIONS') await new Promise((ok) => { hold = ok; }); return r.fallback(); }) });
      await settle(page);
      const c0 = await cacheOf(page), n0 = rpc(reqs);
      await openList(page);
      const w = await page.textContent('.su-apn-note'), r0 = await rows(page);
      await page.focus(ROW + '[data-to="help.html"]');
      for (let i = 0; i < 50 && !hold; i++) await page.waitForTimeout(100);
      hold(); await page.waitForSelector(ROW + '[data-to="payroll.html"]', { timeout: 8000 });
      const r1 = await rows(page);
      t('確かめている間は「確かめています…」・事務所向けを出さない', c0 === null && n0 === 0 && w === 'ログインの役割を確かめています…' && !OFFICE.some((x) => r0.includes(x)), { c0, n0, w });
      t('管理者と分かったら、窓を開いたまま事務所向けのアプリが出る・控えはメニューの部品が書く', OFFICE.every((x) => r1.includes(x)) && (await page.locator('.su-apn-note').count()) === 0 && JSON.parse(await cacheOf(page)).role === 'admin', r1);
      t('描き直しても焦点は同じ行', (await page.evaluate(() => document.activeElement.getAttribute('data-to'))) === 'help.html');
      await page.keyboard.press('Escape'); await page.waitForTimeout(200); await openList(page); await page.waitForTimeout(300);
      t('確かめるのはページの間に1回だけ', rpc(reqs) === 1 && errs.length === 0, [rpc(reqs), errs]);
      /* ログインの期限の延長だけでは閉じない・ログアウトとログインでは閉じる */
      const p2 = await ctx.newPage(); await p2.goto(srv.url + '/help.html');
      await p2.evaluate(([k, v]) => localStorage.setItem(k, v + ' '), [TOKEN, SESSION]); await page.waitForTimeout(500);
      t('別のタブでログインの期限が延びただけなら、窓を閉じない', await isOpen(page));
      await p2.evaluate((k) => localStorage.removeItem(k), TOKEN); await page.waitForTimeout(500); await shutDone(page);
      t('別のタブでログアウトしたら閉じる', !(await isOpen(page)));
      await page.bringToFront(); await openList(page);
      await p2.evaluate(([k, v]) => localStorage.setItem(k, v), [TOKEN, SESSION]); await page.waitForTimeout(500); await shutDone(page);
      t('別のタブでログインしたら閉じる', !(await isOpen(page)));
      await ctx.close();
    }
    for (const [name, body, st, re] of [['失敗', '{"code":"XX000","message":"架空の失敗"}', 500, /役割をまだ確かめられていない/], ['使えない人', '{"code":"42501","message":"架空の断り"}', 403, null]]) {
      const { ctx, page, reqs } = await openReal('unsent.html', PC, false, { setup: (c) => c.route('**/rpc/menu_get*', (r) => r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: st, contentType: 'application/json', headers: cors, body })) });
      await settle(page); await openList(page);
      await page.waitForFunction(() => !/確かめています/.test(document.getElementById('su-apn-panel').textContent), null, { timeout: 12000 });
      const note = await page.locator('.su-apn-note').count() ? await page.textContent('.su-apn-note') : '', got = await rows(page);
      t('役割の確かめが' + name + ': ' + (re ? '案内の1行・事務所向けを出さない' : 'ログインなしの一覧'), re ? re.test(note) && !OFFICE.some((x) => got.includes(x)) : note === '' && got.length > 5 && !(await page.evaluate(() => localStorage.getItem('su_menu_v1'))), { note, got, n: rpc(reqs) });
      await ctx.close();
    }
    for (const [name, bads] of [['1回だけ失敗', 1], ['失敗が続く', 99]]) {
      /* 失敗した時だけ、次に窓を開いた時に確かめ直す（ページの間に3回まで） */
      let n = 0;
      const { ctx, page } = await openReal('unsent.html', PC, false, { setup: (c) => c.route('**/rpc/menu_get*', (r) => { if (r.request().method() === 'OPTIONS') return r.fallback(); n++; return n <= bads ? r.fulfill({ status: 500, contentType: 'application/json', headers: cors, body: '{"code":"XX000","message":"架空の失敗"}' }) : r.fallback(); }) });
      await settle(page);
      const seen = [];
      for (let i = 0; i < 5; i++) {
        await openList(page);
        await page.waitForFunction(() => !/確かめています/.test(document.getElementById('su-apn-panel').textContent), null, { timeout: 12000 });
        await page.waitForTimeout(500);   // 開いたままでは聞き直さない
        seen.push([n, (await rows(page)).includes('payroll.html')]);
        await page.keyboard.press('Escape'); await page.waitForTimeout(100);
      }
      const want5 = bads === 1 ? [[1, false], [2, true], [2, true], [2, true], [2, true]] : [[1, false], [2, false], [3, false], [3, false], [3, false]];
      t('役割の確かめが' + name + ': ' + (bads === 1 ? '開き直すと確かめ直し、事務所向けのアプリが出る・その後は呼ばない' : '開き直すたびに確かめ直すのは3回まで・開いたままでは聞き直さない'), JSON.stringify(seen) === JSON.stringify(want5), seen);
      await ctx.close();
    }
    {
      const { ctx, page, reqs } = await openReal('help.html', PC, false);
      await settle(page); await openList(page); await page.waitForTimeout(1500);
      t('ログインの部品の無い画面では、su-auth.js を読みに行かず・聞かず、案内の1行', !reqs.some((u) => /su-auth\.js/.test(u)) && rpc(reqs) === 0 && /役割をまだ確かめられていない/.test(await page.textContent('.su-apn-note')), reqs.filter((u) => /su-auth/.test(u)));
      await ctx.close();
    }
    {
      /* 2分触らなければ閉じる。打刻の画面では、その後で画面を消す動きが進む */
      const { ctx, page, errs } = await openReal('kintai-clock.html', IPH, true, { clock: true });
      await page.waitForTimeout(3000);
      const rest = () => page.evaluate(() => !document.getElementById('k-rest').hidden);
      await openList(page);
      await page.clock.runFor(115000); const a = await isOpen(page);
      await page.click('.su-apn-sec >> nth=0');
      await page.clock.runFor(115000); const b = await isOpen(page);
      await page.clock.runFor(8000); const c = await isOpen(page);
      if (!c) await shutDone(page);   // 印が戻るのは close の出来事が届いてから
      const f = await page.evaluate(() => [document.activeElement.className, document.querySelector('.su-apn-ball').getAttribute('aria-expanded'), document.getElementById('su-apn').hasAttribute('data-open')]);
      t('窓は2分触らないと閉じ、途中で触ると延びる', a && b && !c, { a, b, c });
      t('自分で閉じた時は焦点を丸へ戻さない・aria-expanded は false', f[0] !== 'su-apn-ball' && f[1] === 'false' && !f[2], f);
      const r0 = await rest(); await page.clock.runFor(5 * 60000 + 6000);
      t('打刻の画面: 窓が閉じた後、触らなければ画面が消える', !r0 && await rest(), [r0, await rest()]);
      t('画面のエラー 0', errs.length === 0, errs);
      await ctx.close();
    }
    {
      const { ctx, page } = await open('help.html', { vp: IPH, mobile: true, clock: true, setup: (c) => c.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true })) });
      const at0 = page.url();
      await page.waitForTimeout(500); await openList(page); await page.click(ROW + '[data-to="unsent.html"]'); await page.waitForSelector('#su-apn-ask');
      await page.clock.runFor(119000); const a = await isOpen(page); await page.clock.runFor(3000);
      t('確かめの面を出したまま離れても2分で閉じ、移らない', a && !(await isOpen(page)) && page.url() === at0);
      await ctx.close();
    }
    {
      let n = 0, down = false;
      const { ctx, page } = await open('help.html', { clock: true, setup: (c) => c.route(/\/index\.html$/, (r) => { n++; return down ? r.abort() : r.continue(); }) });
      await page.waitForTimeout(500);
      await openList(page); await page.keyboard.press('Escape'); await page.clock.runFor(9 * 60000);
      await openList(page); await page.keyboard.press('Escape'); const n1 = n;
      await page.clock.runFor(2 * 60000);
      await openList(page); await page.keyboard.press('Escape'); const n2 = n;
      down = true; await page.clock.runFor(11 * 60000);
      await openList(page);
      t('読んでから10分は使い回し、過ぎたら窓を開く時に読み直す・読めなければ持っている定義で描く', n1 === 1 && n2 === 2 && n === 3 && (await rows(page)).length > 5, [n1, n2, n]);
      await ctx.close();
    }
    {
      /* 施設情報が3秒より遅れて届いた時は、開いている一覧を描き直す */
      const { ctx, page } = await open('help.html', { setup: (c) => c.route('**/facility-profile.json*', async (r) => { await new Promise((ok) => setTimeout(ok, 6000)); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAC_DAYLESS) }).catch(() => {}); }) });
      await page.waitForTimeout(400); await openList(page);
      const a = await rows(page);
      await page.waitForFunction((k) => document.querySelectorAll('#su-apn-panel .su-apn-item').length !== k, a.length, { timeout: 8000 }).catch(() => {});
      const b = await rows(page);
      t('遅れて届いた施設情報（通所の無い架空の施設）で、開いている一覧が描き直される', a.includes('daycare-roster.html') && !b.includes('daycare-roster.html') && await isOpen(page), { a, b });
      await ctx.close();
    }
  }

  if (want('menuonly')) {
    console.log('\n— 1-4. 使える人の管理（一覧を読めない画面） —');
    const { ctx, page, reqs, errs } = await openReal('accounts.html', PC, false);
    await settle(page);
    await page.click(BALL); await page.waitForTimeout(600);
    const s1 = await page.evaluate(() => [...document.querySelectorAll('#su-apn-panel .su-apn-item, #su-apn-panel .su-apn-msg')].map((x) => x.textContent));
    t('窓は「メニュー」の行と案内の1文だけ', JSON.stringify(s1) === JSON.stringify(['🏠メニュー', 'この画面では、メニューを開いてからほかのアプリへ移ります。']), s1);
    await shot(page, 'pc-accounts');
    t('index.html と su-menu.js を読みに行かない', !reqs.some((u) => /index\.html|su-menu\.js/.test(u)) && errs.length === 0, errs);
    const [np] = await Promise.all([ctx.waitForEvent('page'), page.click(ROW)]);
    await np.waitForLoadState('domcontentloaded');
    t('押すと新しいタブでメニューが開く', /\/index\.html$/.test(np.url()) && /\/accounts\.html$/.test(page.url()));
    await ctx.close();
  }

  if (want('same')) {
    console.log('\n— 2. メニューと同じ並び —');
    /* ログインの部品を止めて、メニューが「確かめられない＝控えの役割のまま」で動くようにする（通信も出ない） */
    const noAuth = (ctx) => ctx.route('**/su-auth.js*', (r) => r.abort());
    const login = { [TOKEN]: '{"架空":"ログインの記録の印"}' };
    const cache = (role, config) => Object.assign({ su_menu_v1: JSON.stringify({ role, config: config || null, at: '2026-12-26T00:00:00Z' }) }, login);
    const cfg = { ver: 1, order: {}, hide: { office: ['genogram.html'] }, secs: ['sec-resident', 'sec-staff'], add: [{ href: 'https://example.com/kakuu', nm: '架空の足したタイル', sec: 'sec-staff' }] };
    for (const [name, st] of [['役割なし', {}], ['現場の端末', { su_device_role: 'field' }], ['管理者の控え', Object.assign({ su_device_role: 'office' }, cache('admin'))],
      ['事務所の控え・並び替えと非表示と足したタイル', cache('office', cfg)], ['現場の端末・管理者の控え', Object.assign({ su_device_role: 'field' }, cache('admin'))]]) {
      const m = await open('index.html', { st, setup: noAuth, wait: false });
      await m.page.waitForTimeout(1500);
      const menu = await m.page.$$eval('#menu .sec:not(.sec-freq) a.tile', (a) => a.filter((x) => x.getClientRects().length).map((x) => x.getAttribute('href')));
      await m.ctx.close();
      for (const f of ['help.html', 'unsent.html']) {
        const { ctx, page } = await open(f, { st, setup: noAuth });
        const ls0 = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
        await openList(page);
        const got = await rows(page);
        t(name + ': ' + f + ' の一覧がメニューと同じ並び（' + menu.length + '枚）', menu.length > 5 && got[0] === 'index.html' && JSON.stringify(got.slice(1)) === JSON.stringify(menu), { got, menu });
        if (f === 'unsent.html') t(name + ': 開いても端末の控えを変えない', ls0 === await page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort())));
        await ctx.close();
      }
    }
  }

  if (want('state')) {
    console.log('\n— 3. 確かめ中・読み込み中・失敗 —');
    {
      const { ctx, page } = await open('help.html', { st: { [TOKEN]: '{"架空":"印"}' }, setup: (c) => c.route('**/su-auth.js*', (r) => r.abort()) });
      await openList(page);
      const r = await rows(page);
      t('役割の控えが無い時は案内の1行を出す', /役割をまだ確かめられていない/.test(await page.textContent('.su-apn-note')));
      t('事務所向けのアプリを出さない', r.includes('help.html') && !['ats.html', 'payroll.html', 'staff-master.html', 'kintai.html', 'care-meeting.html', 'admission-flow.html', 'equip-log.html'].some((x) => r.includes(x)), r);
      await page.waitForTimeout(300); await shot(page, 'pc-pending');
      /* 別のタブでログインが変わった */
      const p2 = await ctx.newPage(); await p2.goto(srv.url + '/unsent.html');
      await p2.evaluate(() => localStorage.setItem('su_menu_v1', JSON.stringify({ role: 'admin', config: null, at: 'x' })));
      await page.waitForFunction(() => !document.getElementById('su-apn-panel').open, null, { timeout: 5000 }).catch(() => {});
      t('別のタブで役割が変わったら窓を閉じる', !(await isOpen(page)));
      await page.bringToFront(); await openList(page);
      t('次に開いた時は新しい役割で組み立てる', (await rows(page)).includes('payroll.html') && (await page.locator('.su-apn-note').count()) === 0);
      await ctx.close();
    }
    {
      let mode = 'slow', hold = null;
      const { ctx, page, errs } = await open('unsent.html', { vp: IPH, setup: (c) => c.route(/\/index\.html$/, async (r) => {
        if (mode === 'slow') { await new Promise((ok) => { hold = ok; }); return r.fulfill({ status: 500, body: 'x' }); }
        return mode === '500' ? r.fulfill({ status: 500, body: 'x' }) : mode === 'broken' ? r.fulfill({ status: 200, contentType: 'text/html', body: '<script type="application/json" id="menuDef">{</script>' }) : r.continue();
      }) });
      await page.click(BALL); await page.waitForTimeout(400);
      t('読み込み中の文と「メニュー」の行が出る', /読み込んでいます/.test(await page.textContent('.su-apn-msg')) && (await page.locator(ROW).count()) === 1);
      await shot(page, 'iphone-loading');
      await poll(page, () => hold, (v) => v, 10000); await page.click('.su-apn-x'); hold(); await page.waitForTimeout(300);
      t('閉じた後に届いた答えで窓を開かない', !(await isOpen(page)));
      await calm(page);
      for (const m of ['500', 'broken']) {
        mode = m;
        if (!(await isOpen(page))) await page.click(BALL); else await page.click('.su-apn-retry');
        await page.waitForSelector('.su-apn-retry'); await page.waitForTimeout(400);
        t('失敗（' + m + '）は「読めませんでした」・一覧は出さない・「メニュー」は出す', /アプリの一覧を読めませんでした/.test(await page.textContent('.su-apn-msg')) && (await page.locator(ROW).count()) === 1);
        await page.waitForTimeout(200);
      }
      await shot(page, 'iphone-fail');
      mode = 'ok'; await page.click('.su-apn-retry'); await page.waitForSelector('.su-apn-grid');
      t('直った後の［もう一度読む］で一覧が出て、焦点は窓の中', (await page.locator(ROW).count()) > 5 && await page.evaluate(() => document.getElementById('su-apn-panel').contains(document.activeElement)));
      await page.waitForTimeout(200); await shot(page, 'iphone-open');
      t('画面のエラー 0', errs.length === 0, errs);
      await ctx.close();
    }
    {
      const { ctx, page } = await open('help.html', { setup: (c) => c.route('**/su-menu.js*', (r) => r.abort()) });
      await page.click(BALL); await page.waitForSelector('.su-apn-retry'); await page.waitForTimeout(400);
      t('su-menu.js を読めない時も一覧を出さない（絞り込みなしで全部は出さない）', (await page.locator(ROW).count()) === 1);
      await ctx.unroute('**/su-menu.js*'); await page.click('.su-apn-retry'); await page.waitForSelector('.su-apn-grid');
      t('su-menu.js が読めれば［もう一度読む］で出る', (await page.locator(ROW).count()) > 5);
      await ctx.close();
    }
    {
      const { ctx, page } = await open('help.html', { setup: (c) => c.route('**/su-appnav.css*', (r) => r.abort()), wait: false });
      await page.waitForTimeout(800);
      t('見た目（CSS）を読めない時は丸を出さない', (await page.locator('#su-apn').count()) === 0);
      await ctx.close();
    }
  }

  if (want('overlap')) {
    console.log('\n— 4. 右上の部品に重ならない（' + PAGES.length + '画面×4つの幅） —');
    t('載せる画面は31と、使える人の管理と、別の正本から配る3（＋委員会・研修・訓練 2026-12-26・入居者一覧表 2026-12-28）', PAGES.length === 35 && ['accounts.html', 'work-schedule.html', 'shift-app.html', 'shift-analyzer.html'].every((f) => PAGES.includes(f)), PAGES.length);
    const table = [], lateRows = [], lateMiss = [], early = [];
    /* 接続先の案内の帯（su-cfg-hint.js）を、「帯の前」を測り終えるまで出さない。中身は同じまま、開いて4秒後の合図だけを、測り終えた印の後に通す。
       測り終えるのがちょうど4秒ごろで、帯が出てから丸がよけるまでの約0.2秒に当たると、よける前の丸を測って落ちていた（2026-12-28 に2回・申送ビューア 195px） */
    const hintJs = fs.readFileSync(path.join(ROOT, 'su-cfg-hint.js'), 'utf8');
    const holdHint = (c) => c.route('**/su-cfg-hint.js*', (q) => q.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8',
      body: '(function (setTimeout) {\n' + hintJs + '\n})(function (f, ms) { return window.setTimeout(function () { if (window.__hintGo) f(); else window.__hintFn = f; }, ms); });' }));
    const letHint = (page) => page.evaluate(() => { window.__hintGo = true; const f = window.__hintFn; window.__hintFn = null; if (f) f(); });
    async function one(file, vp, mobile) {
      const { ctx, page, errs, reqs } = await openReal(file, vp, mobile, { setup: holdHint });
      await settle(page);
      const r = await probe(page);
      if (!r.hid) Object.assign(r, await gapOf(page, !!r.soft));
      if (await page.evaluate(() => !!document.getElementById('su-cfg-hint'))) early.push(file + ' ' + vp.width + 'px');
      await letHint(page);
      /* 後から出る帯（接続先が空の時の案内・su-cfg-hint.js は開いて4秒より後に出す）で丸が動く画面は、出た後の落ち着いた所も測る。
         出る前だけを測ると、測る早さ（機械の混み具合）で結果が変わる（2026-12-26 に夜だけの通し試験が1回落ちた） */
      if (await page.evaluate(() => !!(window.SUCfgHint && window.SUCfgHint._empty && window.SUCfgHint._empty()))) {
        const came = await page.waitForSelector('#su-cfg-hint', { state: 'attached', timeout: 15000 }).then(() => true, () => false);
        if (!came) lateMiss.push(file + ' ' + vp.width + 'px');
        if (came) {
          await settle(page, 600);
          const r2 = await probe(page);
          if (!r2.hid) Object.assign(r2, await gapOf(page, !!r2.soft));
          await shot(page, 'ov-' + file.replace('.html', '') + '-' + vp.width + '-hint');
          lateRows.push(Object.assign({ file, w: vp.width }, r2));
        }
      }
      r.quiet = [reqs.filter((u) => /\/rpc\/menu_get/.test(u)).length, await page.evaluate(() => localStorage.getItem('su_menu_v1') !== null)];
      await shot(page, 'ov-' + file.replace('.html', '') + '-' + vp.width);
      await ctx.close();
      table.push(Object.assign({ file, w: vp.width, errs }, r));
    }
    const jobs = [];
    for (const f of PAGES) for (const [vp, mb] of [[PC, false], [TAB, true], [IPH, true], [BIG, true]]) jobs.push([f, vp, mb]);
    await Promise.all(Array.from({ length: 4 }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await one(...j).catch((e) => table.push({ file: j[0], w: j[1].width, bad: String(e.message).slice(0, 200), errs: [] })); }));
    table.sort((a, b) => a.file.localeCompare(b.file) || b.w - a.w);
    writeJson(path.join(OUT, 'overlap.json'), table);
    for (const r of table) t(r.file + ' ' + r.w + 'px: ' + (r.hid ? '覆いの下で隠れている（' + r.cover + '）' : 'ずらした量 ' + r.shift + 'px・見えている範囲の中'), !r.bad && (r.hid ? !!r.cover : !r.press && !r.cover) && r.x >= 0 && r.right <= r.vw && r.errs.length === 0, r);
    /* 丸を押さずに開いただけの画面: 役割を聞きに行かない・控えを書かない（自分で聞く画面は、この部品を外した時と同じ数） */
    for (const r of table.filter((x) => x.quiet && x.quiet[0] && x.w === PC.width)) {
      const { ctx, page, reqs } = await openReal(r.file, PC, false, { wait: false, setup: (c) => c.route('**/su-appnav.js*', (q) => q.abort()) });
      await page.waitForTimeout(3500);
      r.own = reqs.filter((u) => /\/rpc\/menu_get/.test(u)).length;
      await ctx.close();
    }
    const loud = table.filter((r) => r.w === PC.width && (!r.quiet || r.quiet[1] || r.quiet[0] !== (r.own || 0)));
    t('丸を押さずに開いただけの画面では、menu_get を呼ばず su_menu_v1 を書かない（自分で聞く画面: ' + table.filter((r) => r.own).map((r) => r.file).join('・') + '）', loud.length === 0, loud.map((r) => [r.file, r.quiet, r.own]));
    /* 押せる部品との間: 8px 以上の所が上限の中に無い画面だけ、間が狭いままでよい（名前と間を出す） */
    /* 丸より手前に描かれる物（接続先の案内の帯など）の下に、丸が入っていない（見えて押せる）。帯の後も同じ。
       分かっている例外は1つだけ: 入居申込・調整を幅 195px（文字 200% 相当）で開いて帯が出た時。丸（高さ 48px）の通る列には、上から「使い方」・再読込・帯・
       報告のボタン・「＋」・下のメニューが並び、いちばん広い空きでも 40px しか無い（2026-12-26 に列を上から下まで調べた）。帯を × で閉じると丸は出る。
       ここに無い組み合わせで起きたら落とす（部品を変えて避けさせると、空きが無い画面では押せる部品の上に乗るので、部品は変えていない） */
    const BURIED_OK = ['admission-flow.html 195 #su-cfg-hint'];
    const buried = table.concat(lateRows).filter((r) => !r.hid && !r.bad && r.buried), buriedNew = buried.filter((r) => !BURIED_OK.includes(r.file + ' ' + r.w + ' ' + r.buried));
    t('丸は、手前に描かれる物の下に入っていない（置く所が無いと分かっている ' + BURIED_OK.length + ' 通りを除く）', buriedNew.length === 0, buriedNew.map((r) => [r.file, r.w, r.buried, r.shift]));
    console.log('  手前の物の下に入っている（置く所が無い）: ' + (buried.map((r) => r.file + ' ' + r.w + 'px（' + r.buried + '）').join('、') || 'なし'));
    const seenG = table.filter((r) => !r.hid && !r.bad), tight = seenG.filter((r) => r.gap < 8);
    for (const r of seenG.filter((x) => x.gap < 8 && x.room !== false)) console.log('  間が狭い: ' + r.file + ' ' + r.w + 'px 間' + r.gap + 'px（' + r.near + '）・ずらした量 ' + r.shift + 'px・' + r.room + 'px なら空いている');
    t('押せる部品との間は 8px 以上（空く所が上限の中に無い画面を除く）', seenG.length > 0 && seenG.every((r) => r.gap >= 8 || r.room === false), tight.map((r) => [r.file, r.w, r.gap, r.near, r.room]));
    console.log('  8px あけられた ' + (seenG.length - tight.length) + ' ／ 空く所が無い ' + tight.length + ': ' + (tight.map((r) => r.file + ' ' + r.w + 'px（間 ' + r.gap + 'px・' + r.near + (r.roomText === undefined ? '' : '・字の上なら空く') + '）').join('、') || 'なし'));
    /* 帯が出た後: 同じ決まり（押せる部品に重ならない・見えている範囲の中・間は 8px 以上） */
    lateRows.sort((x, y) => x.file.localeCompare(y.file) || y.w - x.w);
    writeJson(path.join(OUT, 'overlap-hint.json'), lateRows);
    const lateBad = lateRows.filter((r) => !(r.hid ? !!r.cover : !r.press && !r.cover) || r.x < 0 || r.right > r.vw), lateG = lateRows.filter((r) => !r.hid), lateTight = lateG.filter((r) => r.gap < 8);
    for (const r of lateTight.filter((x) => x.room !== false)) console.log('  帯の後・間が狭い: ' + r.file + ' ' + r.w + 'px 間' + r.gap + 'px（' + r.near + '）・ずらした量 ' + r.shift + 'px・' + r.room + 'px なら空いている');
    t('接続先の案内の帯が出た後も、丸は押せる部品に重ならず見えている範囲の中（' + lateRows.length + '通り）', lateRows.length > 0 && lateBad.length === 0, lateBad.map((r) => [r.file, r.w, r.press, r.cover, r.x]));
    t('帯が出るはずの画面（接続先が空）では、帯が出てから測れている（待ち切れ 0）', lateMiss.length === 0, lateMiss);
    t('帯の前の分は、帯が出る前に測り終えている', early.length === 0, early);
    t('接続先の案内の帯が出た後も、押せる部品との間は 8px 以上（空く所が上限の中に無い画面を除く）', lateG.every((r) => r.gap >= 8 || r.room === false), lateTight.map((r) => [r.file, r.w, r.gap, r.near, r.room]));
    console.log('  帯の後: 8px あけられた ' + (lateG.length - lateTight.length) + ' ／ 空く所が無い ' + lateTight.length + ': ' + (lateTight.map((r) => r.file + ' ' + r.w + 'px（間 ' + r.gap + 'px・' + r.near + '）').join('、') || 'なし'));
    const seenN = table.filter((r) => !r.hid).length;
    console.log('  丸が出ていた ' + seenN + ' ／ 覆いの下で隠れていた ' + (table.length - seenN));
    console.log('  空きが無く、文字や絵の上に置いた画面: ' + (table.filter((r) => !r.hid && r.soft).map((r) => r.file + ' ' + r.w + 'px（' + r.soft + '）').join('、') || 'なし'));
    t('ほとんどの画面で丸が出た形で確かめられている', seenN >= table.length * 0.8, seenN);
  }

  if (want('scroll')) {
    console.log('\n— 5. 少し送った時・案内を閉じた時・付いてくる —');
    /* 押せる部品の右端から 12px の点が、その部品のままか（丸の下に入っていないか） */
    const edge = (page, find) => page.evaluate((f) => {
      const e = [...document.querySelectorAll(f.sel)].filter((x) => x.getClientRects().length && (!f.text || x.textContent.includes(f.text))).sort((a, b) => a.textContent.length - b.textContent.length)[0];
      if (!e) return { ok: false, why: '部品が無い' };
      const r = e.getBoundingClientRect(), y = (r.top + r.bottom) / 2, at = document.elementFromPoint(r.right - 12, y), b = document.getElementById('su-apn').getBoundingClientRect();
      return { ok: !!at && (e.contains(at) || at.contains(e)) && !at.closest('#su-apn'), ball: [b.left, b.top], part: [r.left, r.top, r.right, r.bottom], sy: scrollY };
    }, find);
    const toggle = async (page) => { await page.click(BALL); await page.waitForTimeout(200); await page.keyboard.press('Escape'); await page.waitForTimeout(900); };
    for (const [file, vp, mb, find] of [['payroll.html', PC, false, { sel: '#p-to-kin' }], ['equip-log.html', IPH, true, { sel: 'button,[data-act]', text: '30日以内の予定' }]]) {
      const { ctx, page } = await openReal(file, vp, mb);
      /* 初回の案内を閉じた端末の形にする（案内がある間は、丸はその下にいる） */
      await settle(page);
      if (await page.locator('.sui-x').count()) { await page.locator('.sui-x').first().click(); await page.mouse.move(100, 700); await page.reload({ waitUntil: 'load' }); await page.waitForSelector('#su-apn', { state: 'attached' }); await settle(page); }
      const a = await edge(page, find);
      await page.evaluate(() => window.scrollTo(0, 12)); await page.waitForTimeout(900);
      const b = await poll(page, () => edge(page, find), (v) => v.ok);
      await toggle(page);
      const c = await poll(page, () => edge(page, find), (v) => v.ok);
      t(file + ' ' + vp.width + 'px: 12px 送って窓を開け閉めしても、右上の部品の上に戻らない', a.ok && b.ok && c.ok && c.sy === 12, [a, b, c]);
      /* 読み込み直した時にブラウザが送りを戻す形（中身が後から入る画面では、送れる高さになった時にすぐ戻す） */
      await page.addInitScript(() => { const t = setInterval(() => { window.scrollTo(0, 12); if (scrollY === 12) clearInterval(t); }, 10); });
      await page.reload({ waitUntil: 'load' }); await page.waitForSelector('#su-apn', { state: 'attached' }); await settle(page);
      /* 設備の画面は、見出しが伸びる分だけブラウザが送りを足し（45px）、部品が貼り付いた見出しの下へ入る。丸の下に押せる部品が無いことで見る */
      const d = await edge(page, find), q = await probe(page);
      t(file + ' ' + vp.width + 'px: 12px 送った状態で読み込み直しても、窓を開け閉めしなくても重ならない', d.sy >= 12 && !q.hid && !q.press && !q.under && (file !== 'payroll.html' || d.ok), [d, q]);
      await ctx.close();
    }
    for (const file of ['supplies.html', 'daycare-roster.html', 'facesheet.html', 'training-plan.html', 'admission-flow.html']) {
      const { ctx, page } = await openReal(file, PC, false);
      await settle(page);
      const x = page.locator('.sui-x').first(), y0 = (await probe(page)).y;
      const had = await x.count();
      if (had) await x.click();
      await page.mouse.move(400, 700);
      /* 案内が消えて丸が置き直されるまで待ち（高さの変わらない画面では 15 秒で切り上げる）、落ち着いてから読む */
      await poll(page, async () => (await probe(page)).y, (y) => y !== y0, 15000); await settle(page);
      const y1 = (await probe(page)).y;
      await page.reload({ waitUntil: 'load' }); await page.waitForSelector('#su-apn', { state: 'attached' }); await settle(page);
      const again = await x.count(), y2 = (await probe(page)).y;
      t(file + ' 1280px: 初回の案内の × の後、案内なしで開いた時と同じ高さへ戻る（' + y0 + '→' + y1 + '）', had === 1 && again === 0 && y1 === y2 && y1 <= y0, { had, again, y0, y1, y2 });
      await ctx.close();
    }
    /* 丸の二度押し（1回目の組の長さを抑えるため、この組で回す） */
    for (const [file, vp, mb, gaps] of [['daycare-roster.html', PC, false, [60]], ['help.html', PC, false, [60]], ['care-schedule.html', IPH, true, [60, 120, 250]], ['help.html', IPH, true, [60, 120, 250]]]) {
      const { ctx, page, errs } = await openReal(file, vp, mb);
      let pops = 0; ctx.on('page', () => { pops++; });
      await settle(page);
      await openList(page); await page.keyboard.press('Escape'); await calm(page);   // 一覧を読み終えた形（2回目は行がすぐ出る）
      const bad = [];
      for (const ms of gaps) {
        if (!await within(file + ' ' + vp.width + 'px: 丸の二度押し（' + ms + 'ms）', IN_OPEN, async () => { const gap = await twice(page, await mid(page, BALL), ms, mb); await page.waitForTimeout(500); return gap; }, async () => { await tidy(ctx, page); pops = 0; })) { await tidy(ctx, page); pops = 0; continue; }
        if (!(await isOpen(page)) || pops) bad.push([ms, await isOpen(page), pops]);
        await page.keyboard.press('Escape'); await calm(page);
      }
      t(file + ' ' + vp.width + 'px: 丸の二度押し（' + gaps.join('・') + 'ms）で、窓は開いたまま・新しいタブは開かない', bad.length === 0 && errs.length === 0, [bad, errs]);
      if (file === 'help.html') {
        await openList(page);
        const [np] = await Promise.all([ctx.waitForEvent('page'), page.click(ROW + '[data-to="unsent.html"]')]);
        await np.waitForLoadState('domcontentloaded');
        t(file + ' ' + vp.width + 'px: 開いて 350ms より後の行の押下は、新しいタブで開く', /\/unsent\.html$/.test(np.url()) && pops === 1, [np.url(), pops]);
      }
      await ctx.close();
    }
  }
  if (want('follow')) {
    console.log('\n— 6. ' + PAGES.length + '画面で、送っても付いてくる・少し送って開け閉めしても重ならない —');
    const table = [];
    async function follow(file, vp, mb) {
      const { ctx, page, errs } = await openReal(file, vp, mb);
      await settle(page);
      const p0 = await probe(page), row = { file, w: vp.width, y0: p0.y, hid: p0.hid, moved: [], press: [], under: [], reach: 0, inner: 0, errs };
      const note = async (k, y) => { const p = await poll(page, () => probe(page), (v) => v.hid || (!v.press && (y === undefined || v.y === y))); if (p.press && !p.hid) row.press.push(k + ' ' + p.press); if (p.under && !p.hid) row.under.push(k + ' ' + p.under); return p; };
      if (!p0.hid) {
        for (const n of [0, 12, 24]) {
          await page.evaluate((y) => window.scrollTo(0, y), n); await page.waitForTimeout(700);
          const y0 = (await probe(page)).y;
          await page.evaluate(() => window.SUAppNav._open()); await page.waitForTimeout(120);
          await page.evaluate(() => window.SUAppNav._close()); await page.waitForTimeout(700);
          const y9 = (await note('送り' + n)).y;
          if (y9 < y0) row.moved.push(['送り' + n + 'で開け閉めした後に上へ', y0, y9]);
        }
        await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(900);
        const y1 = (await poll(page, () => probe(page), (v) => v.y === p0.y)).y;
        if (y1 !== p0.y) row.moved.push(['送り0へ戻した後', p0.y, y1]);
        for (let i = 1; i <= 4; i++) {
          await page.evaluate((y) => window.scrollTo(0, y), i * 150); await page.waitForTimeout(700);
          const p = await note('送り' + i * 150, y1); row.reach = await page.evaluate(() => scrollY);
          if (p.y !== y1 || p.x !== p0.x || p.hid) row.moved.push(['送り' + i * 150, y1, p.y, p.hid]);
        }
        await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(900);
        /* 中の送れる枠（見えている物）を全部送る */
        for (const d of [90, 400]) {
          row.inner = Math.max(row.inner, await page.evaluate((y) => [...document.querySelectorAll('body *')].filter((e) => e.clientHeight > 80 && e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.getClientRects().length && !e.closest('#su-apn-panel')).map((e) => { e.scrollTop = y; return e; }).length, d));
          await page.waitForTimeout(900);
          const p = await note('中の枠' + d, y1);
          if (p.y !== y1 || p.x !== p0.x || p.hid) row.moved.push(['中の枠' + d, y1, p.y, p.hid]);
        }
      }
      table.push(row);
      await ctx.close();
    }
    const jobs = [];
    for (const f of PAGES) for (const [vp, mb] of [[PC, false], [IPH, true]]) jobs.push([f, vp, mb]);
    await Promise.all(Array.from({ length: 4 }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await follow(...j).catch((e) => table.push({ file: j[0], w: j[1].width, bad: String(e.message).slice(0, 200) })); }));
    table.sort((a, b) => a.file.localeCompare(b.file) || b.w - a.w);
    writeJson(path.join(OUT, 'scroll.json'), table);
    for (const r of table) t(r.file + ' ' + r.w + 'px: ' + (r.hid ? '覆いの下（確かめなし）' : '送り 0・12・24 で開け閉めしても、貼り付いた部品と送り0の部品に重ならず（送られた本文の部品は scroll.json の under）、送っても同じ所（ウィンドウ ' + r.reach + 'px・中の枠 ' + r.inner + '個）'), !r.bad && (r.hid || (!r.press.length && !r.moved.length)), r);
    t('覆いの下でない形で確かめた画面がほとんど', table.filter((r) => !r.hid && !r.bad).length >= table.length * 0.8);
  }

  if (want('misc')) {
    console.log('\n— 7. 枠・送り・窓・印刷・200% —');
    {
      const { ctx, page } = await open('support-overview.html?view=compare');
      await page.waitForTimeout(3000);
      const inner = await Promise.all(page.frames().filter((f) => f !== page.mainFrame()).map((f) => f.evaluate(() => [!!window.SUAppNav, !!document.getElementById('su-apn')]).catch(() => null)));
      t('枠の中の画面には丸を出さない（外側に1つだけ）', inner.length >= 1 && inner.some((x) => x && x[0]) && inner.every((x) => !x || !x[1]) && (await page.locator('#su-apn').count()) === 1, inner);
      await shot(page, 'pc-compare');
      await ctx.close();
    }
    {
      const { ctx, page } = await open('help.html', { vp: IPH, mobile: true });
      await page.waitForTimeout(1800);
      const a = await page.locator(BALL).boundingBox();
      await page.evaluate(() => window.scrollTo(0, 3000)); await page.waitForTimeout(900);
      const b = await page.locator(BALL).boundingBox();
      t('下へ送っても同じ所に付いてくる', (await page.evaluate(() => scrollY)) > 1000 && a.x === b.x && a.y === b.y, [a, b]);
      await shot(page, 'iphone-closed-scrolled');
      await page.emulateMedia({ media: 'print' });
      t('印刷では丸も窓も出ない', await page.evaluate(() => ['su-apn', 'su-apn-panel'].every((i) => getComputedStyle(document.getElementById(i)).display === 'none')));
      await page.emulateMedia({ media: 'screen' });
      await page.evaluate(() => document.getElementById('su-apn-panel').showModal());
      await page.emulateMedia({ media: 'print' });
      t('窓を開いたままの印刷でも出ない', await page.evaluate(() => getComputedStyle(document.getElementById('su-apn-panel')).display === 'none'));
      await ctx.close();
    }
    {
      const { ctx, page } = await open('help.html', { vp: BIG });
      await openList(page); await page.waitForTimeout(300);
      const o = await page.evaluate(() => { const d = document.getElementById('su-apn-panel'), r = d.getBoundingClientRect(), b = d.querySelector('.su-apn-body'); return { l: r.left, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight, over: b.scrollWidth - b.clientWidth, cut: [...d.querySelectorAll('.su-apn-nm')].filter((x) => x.scrollWidth > x.clientWidth + 1).length }; });
      t('文字 200%（幅195px）でも窓が画面に収まり、横にはみ出さない', o.l >= 0 && o.r <= o.w && o.b <= o.h && o.over <= 0 && o.cut === 0, o);
      await shot(page, 'w195-open');
      await ctx.close();
    }
    {
      /* 画面の窓（su-dialog）が出ている間は丸を隠し、閉じたら戻す */
      const { ctx, page } = await open('weight-record.html');
      if (!(await page.evaluate(() => !!window.SUDialog))) await page.addScriptTag({ url: srv.url + '/su-dialog.js' });
      await page.waitForFunction(() => getComputedStyle(document.getElementById('su-apn')).visibility === 'visible', null, { timeout: 10000 }).catch(() => {});
      const vis = () => page.evaluate(() => getComputedStyle(document.getElementById('su-apn')).visibility);
      const v0 = await vis();
      await page.evaluate(() => { window.SUDialog.alert('架空の知らせ'); }); await page.waitForTimeout(700);
      const v1 = await poll(page, vis, (v) => v === 'hidden');
      await shot(page, 'pc-under-dialog');
      await page.keyboard.press('Enter'); await page.waitForTimeout(900); await poll(page, vis, (v) => v === 'visible');
      t('画面の窓が出ている間は丸が隠れ、閉じたら戻る', v0 === 'visible' && v1 === 'hidden' && (await vis()) === 'visible', [v0, v1, await vis()]);
      await ctx.close();
    }
    {
      /* 「画面の場所を指して報告」の透明の板が出ている間は丸を隠す（丸が指摘の対象に選ばれないように） */
      const { ctx, page } = await openReal('unsent.html', PC, false);
      await settle(page);
      const vis = () => page.evaluate(() => getComputedStyle(document.getElementById('su-apn')).visibility), v0 = await vis();
      await page.click('.su-apn-ball'); await page.waitForSelector('.su-apn-panel[open] .su-apn-rep'); await page.waitForTimeout(450); await page.click('.su-apn-rep'); await page.click('#sur-pick');   // 報告は丸の窓の行から（2027-01-01） await page.waitForSelector('.sua-board', { state: 'attached' }); await page.waitForTimeout(700);
      const v1 = await poll(page, vis, (v) => v === 'hidden');
      await page.click('.sua-bar [data-a="quit"]'); await page.waitForSelector('.sua-board', { state: 'detached' });
      await page.keyboard.press('Escape'); await page.waitForTimeout(900);   // 報告の枠へ戻るので、それも閉じる
      await poll(page, vis, (v) => v === 'visible');
      t('「画面の場所を指して報告」の板が出ている間は丸が隠れ、消えたら戻る', v0 === 'visible' && v1 === 'hidden' && (await vis()) === 'visible', [v0, v1, await vis()]);
      await ctx.close();
    }
    for (const [file, name, st] of [['care-schedule.html', '現場の端末の止めの覆い', { su_device_role: 'field' }], ['resident-master.html', '現場の端末の止めの覆い', { su_device_role: 'field' }], ['staff-master.html', 'ログイン前の覆い', { su_device_role: 'office' }]]) {
      const { ctx, page } = await open(file, { st });
      await settle(page);
      const r = await page.evaluate(() => { const b = document.querySelector('#su-apn .su-apn-ball'), q = b.getBoundingClientRect(); return { hid: getComputedStyle(b).visibility === 'hidden' || !q.width, text: document.body.innerText.trim().slice(0, 60) }; });   // 覆いの種類で、隠す（visibility）か描かれない（display）
      t(file + ': ' + name + 'では丸が出ない', r.hid && r.text.length > 5, r);
      await shot(page, 'cover-' + file.replace('.html', ''));
      await ctx.close();
    }
    {
      /* 型の違う画面の上で、窓の見た目が画面の CSS に負けない */
      for (const f of ['resident-master.html', 'care-schedule.html', 'kintai.html', 'moushiokuri-viewer.html', 'support-overview.html', 'unsent.html', 'help.html', 'app-access.html', 'genogram.html']) {
        for (const [vp, tag, mb] of [[PC, 'pc', false], [IPH, 'iphone', true]]) {
          const { ctx, page } = await openReal(f, vp, mb);
          await page.waitForTimeout(2500);
          await page.evaluate(() => window.SUAppNav._open());
          await page.waitForSelector('#su-apn-panel[open] .su-apn-grid'); await page.waitForTimeout(300);
          const s = await page.evaluate(() => {
            const d = document.getElementById('su-apn-panel'), g = (q) => getComputedStyle(d.querySelector(q)), c = getComputedStyle(d), a = g('a.su-apn-item'), x = g('.su-apn-x'), r = d.getBoundingClientRect(), bl = getComputedStyle(document.querySelector('.su-apn-ball'));
            return { bg: c.backgroundColor, rad: c.borderRadius, pad: c.padding, right: Math.round(document.documentElement.clientWidth - r.right), top: Math.round(r.top), a: [a.color, a.fontSize, a.textDecorationLine, a.backgroundColor, a.paddingLeft, a.borderTopWidth], sec: [g('.su-apn-sec').color, g('.su-apn-sec').fontSize], x: [x.color, x.backgroundColor, x.fontSize, x.borderTopWidth, x.minHeight], ball: [bl.width, bl.height, bl.backgroundColor, bl.borderRadius, bl.padding] };
          });
          const ref = { bg: 'rgba(32, 33, 36, 0.82)', rad: '10px', pad: '0px', right: 8, top: 8, a: ['rgb(255, 255, 255)', '16px', 'none', 'rgba(0, 0, 0, 0)', '14px', '0px'], sec: ['rgb(232, 234, 237)', '15px'], x: ['rgb(255, 255, 255)', 'rgba(0, 0, 0, 0)', '22px', '0px', '44px'], ball: ['48px', '48px', 'rgba(32, 33, 36, 0.45)', '50%', '0px'] };
          t(f + '（' + tag + '）: 窓と丸の見た目が指定どおり', JSON.stringify(s) === JSON.stringify(ref), Object.keys(ref).filter((k) => JSON.stringify(s[k]) !== JSON.stringify(ref[k])).map((k) => [k, s[k]]));
          await shot(page, 'panel-' + f.replace('.html', '') + '-' + tag);
          await ctx.close();
        }
      }
    }
  }

  if (want('outside')) {
    console.log('\n— 8. 同じサイトの別のフォルダのアプリから読んだ時 —');
    /* 公開のサイトと同じ並び（/care-tools/ の隣に /haiben-record/・/care-log/・/kitchen-app/）を、横取りで作る。
       /care-tools/… はこのリポジトリの同じファイル・外のアプリは、CSP が script-src 'self' で、右上に押せる部品のある架空の画面（部品の読み込みは1本だけ） */
    const VER = /var VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'su-appnav.js'), 'utf8'))[1];
    const SIB = { 'haiben-record': 'haiben-record.html', 'care-log': '', 'kitchen-app': '' };
    /* auth: 排泄ケア記録の形（ログインした端末で、care-tools のログインの部品を自分で読む画面）。通信先に共通 DB を足す */
    const AUTH_TAGS = (() => { const u = fs.readFileSync(path.join(ROOT, 'unsent.html'), 'utf8'); return [/<script src="(supabase-js-[0-9.]+\.js)"><\/script>/, /<script src="(su-auth\.js\?v=[0-9A-Za-z._-]+)"><\/script>/].map((re) => '<script src="../care-tools/' + re.exec(u)[1] + '"></script>').join(''); })();
    /* 通信先には、本物の3つのアプリと同じく共通 DB を入れる（軽い確かめが本人の決まりを1回聞くため・2026-12-29） */
    const html = (name, auth) => '<!doctype html><html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
      + '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; connect-src \'self\' ' + SB + '; object-src \'none\'; base-uri \'self\'; form-action \'self\'">'
      + '<title>架空の外のアプリ ' + name + '</title><style>body{margin:0;font:16px sans-serif}header{position:sticky;top:0;display:flex;justify-content:space-between;align-items:center;padding:8px;background:#e8eaed}'
      + 'header button{min-height:44px}main{height:2400px;padding:16px}</style></head><body><header><b>架空の外のアプリ</b><span><button type="button" id="kari-b1">架空の設定</button><button type="button" id="kari-b2">架空の連携</button></span></header>'
      + '<main>架空の本文</main>' + (auth ? AUTH_TAGS : '') + '<script src="../care-tools/su-appnav.js?v=' + VER + '"></script></body></html>';
    const site = async (ctx, seen) => {
      await ctx.route(srv.url + '/care-tools/**', (r) => { const u = r.request().url(); seen.push([r.request().resourceType(), u.slice(srv.url.length)]); return r.continue({ url: srv.url + '/' + u.slice((srv.url + '/care-tools/').length) }); });
      for (const dir of Object.keys(SIB)) await ctx.route(srv.url + '/' + dir + '/**', (r) => {
        const u = new URL(r.request().url()); seen.push([r.request().resourceType(), u.pathname + u.search]);
        const ok = r.request().resourceType() === 'document' && (u.pathname === '/' + dir + '/' || u.pathname === '/' + dir + '/' + (SIB[dir] || 'index.html'));
        return ok ? r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html(dir, u.searchParams.get('kari') === 'auth') }) : r.fulfill({ status: 404, body: 'not found' });
      });
      await ctx.addInitScript(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => { window.__csp.push(e.violatedDirective + ' ' + e.blockedURI); }); });
    };
    const admin = { su_menu_v1: JSON.stringify({ role: 'admin', config: null, at: '2026-12-26T00:00:00Z' }), [TOKEN]: SESSION, su_device_role: 'office' };
    const list = (page) => page.evaluate(() => [...document.querySelectorAll('#su-apn-panel .su-apn-item')].map((e) => ({ to: e.getAttribute('data-to'), attr: e.getAttribute('href'), href: e.href || null, cur: e.classList.contains('su-apn-cur'), nm: e.textContent })));
    const CT = srv.url + '/care-tools/';
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    /* 比べる元: care-tools の中の画面の一覧（今までと同じ・住所は定義のまま） */
    let inside = null;
    {
      const { ctx, page, errs } = await open('help.html', { st: admin });
      await openList(page);
      inside = await list(page);
      const css = await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href')).filter((h) => /su-appnav/.test(h)));
      t('care-tools の中の画面: 見た目の住所と行の住所は、今までどおり定義のまま（相対）', css.length === 1 && css[0] === 'su-appnav.css?v=' + VER && inside.length > 10 && inside.filter((x) => !x.cur).every((x) => x.attr === x.to), { css, bad: inside.filter((x) => !x.cur && x.attr !== x.to).slice(0, 3) });
      t('care-tools の中の画面: 兄弟のアプリの行は今の画面にしない・例外なし', inside.filter((x) => x.cur).every((x) => !/^\.\.\//.test(x.to)) && errs.length === 0, errs);
      await ctx.close();
    }

    for (const [dir, file, hash, mine] of [['haiben-record', 'haiben-record.html', '', '../haiben-record/haiben-record.html'], ['care-log', '', '', '../care-log/'], ['care-log', '', '#/record/daycare', '../care-log/#/record/daycare'], ['kitchen-app', 'index.html', '', '../kitchen-app/']]) {
      const seen = [], name = '/' + dir + '/' + file + hash;
      const { ctx, page, errs } = await open(dir + '/' + file + hash, { st: admin, setup: (c) => site(c, seen) });
      await settle(page, 600);
      const css = await page.evaluate(() => [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href).filter((h) => /su-appnav/.test(h)));
      const pr = await probe(page);
      t(name + ': 丸が出て、見た目は care-tools の置き場から読む', css.length === 1 && css[0] === CT + 'su-appnav.css?v=' + VER && !pr.hid, { css, pr });
      t(name + ': 丸は右上の押せる部品に重ならない', !pr.press && !pr.cover, pr);
      const y0 = pr.y;
      await page.evaluate(() => window.scrollTo(0, 900)); await settle(page, 600);
      const pr2 = await probe(page);
      t(name + ': 送っても付いてくる（貼り付いた見出しのボタンに重ならない）', !pr2.hid && !pr2.press && Math.abs(pr2.y - y0) <= 1 && Math.abs(pr2.x - pr.x) <= 1, { y0, pr2 });
      await page.evaluate(() => window.scrollTo(0, 0)); await settle(page, 600);
      await openList(page);
      const got = await list(page);
      /* 名前は比べない: 外のアプリは施設情報の部品を読まないので、事業所の名前が一般名（通所介護 など）になる */
      t(name + ': 一覧は care-tools の中の画面と同じ並び（事業所の名前は一般名・差し替えの印を残さない）', same(got.map((x) => x.to), inside.map((x) => x.to)) && got.every((x) => x.nm && !/\{\{|\}\}/.test(x.nm)), { n: got.length, want: inside.length, bad: got.filter((x) => /\{\{/.test(x.nm)) });
      t(name + ': 行の住所は care-tools の置き場から解いた物', got.filter((x) => !x.cur).every((x) => x.href === new URL(x.to, CT).href && x.attr === x.href), got.filter((x) => !x.cur && x.href !== new URL(x.to, CT).href).slice(0, 3));
      t(name + ': 今の画面の印は自分の行の1枚だけ', same(got.filter((x) => x.cur).map((x) => x.to), [mine]), got.filter((x) => x.cur));
      if (hash) t(name + ': # の続きの無いケアログの行は押せる行のまま', got.some((x) => x.to === '../care-log/' && !x.cur && x.href === srv.url + '/care-log/'));
      const paths = seen.map((x) => x[1]);
      t(name + ': 定義と su-menu.js は care-tools から読み、自分のフォルダへは読みに行かない', paths.some((p) => p === '/care-tools/index.html') && paths.some((p) => /^\/care-tools\/su-menu\.js\?v=/.test(p))
        && seen.filter((x) => x[0] !== 'document' && x[1].indexOf('/' + dir + '/') === 0).length === 0, seen.filter((x) => x[1].indexOf('/care-tools/su-appnav') !== 0));
      const csp = await page.evaluate(() => window.__csp);
      t(name + ': CSP（script-src \'self\'）のままで止められた物が無い・例外なし', csp.length === 0 && errs.length === 0, { csp, errs });
      if (!hash) await shot(page, 'outside-' + dir);
      /* care-tools の画面の行 → 新しいタブで care-tools の画面が開き、そこにも丸がある */
      const [pop] = await Promise.all([ctx.waitForEvent('page'), page.click(ROW + '[data-to="help.html"]')]);
      await pop.waitForLoadState('load'); await pop.waitForSelector('#su-apn', { state: 'attached', timeout: 15000 });
      t(name + ': 「使い方」の行は新しいタブで care-tools の使い方を開き、開いた先にも丸がある・元の画面は残る', pop.url() === CT + 'help.html' && page.url() === srv.url + name && !(await isOpen(page)), [pop.url(), page.url()]);
      /* 開いた先（care-tools）の丸から、元の外のアプリへ戻れる */
      await pop.bringToFront(); await settle(pop, 600); await openList(pop);
      const back = dir === 'care-log' ? '../care-log/' : mine;
      const [pop2] = await Promise.all([ctx.waitForEvent('page'), pop.click(ROW + '[data-to="' + back + '"]')]);
      await pop2.waitForLoadState('load'); await pop2.waitForSelector('#su-apn', { state: 'attached', timeout: 15000 });
      t(name + ': 開いた先の丸から外のアプリを開くと、そこにも丸がある', pop2.url() === new URL(back, CT).href && (await pop2.locator('#su-apn .su-apn-ball').count()) === 1, pop2.url());
      await ctx.close();
    }

    {
      /* 外のアプリどうし（ケアログ → 厨房）と「メニュー」の行 */
      const seen = [];
      const { ctx, page } = await open('care-log/', { st: admin, setup: (c) => site(c, seen) });
      await openList(page);
      const [pop] = await Promise.all([ctx.waitForEvent('page'), page.click(ROW + '[data-to="../kitchen-app/"]')]);
      await pop.waitForLoadState('load'); await pop.waitForSelector('#su-apn', { state: 'attached', timeout: 15000 });
      t('ケアログ → 厨房: 新しいタブで厨房が開き、開いた先にも丸がある', pop.url() === srv.url + '/kitchen-app/', pop.url());
      await pop.close(); await page.bringToFront(); await calm(page);
      await openList(page);
      const [pop2] = await Promise.all([ctx.waitForEvent('page'), page.click(ROW + '[data-to="index.html"]')]);
      await pop2.waitForLoadState('load');
      t('「メニュー」の行は care-tools のメニューを開く（外のアプリの index.html ではない）', pop2.url() === CT + 'index.html' && (await pop2.locator('#menuDef').count()) === 1, pop2.url());
      await ctx.close();
    }
    {
      /* ホーム画面に追加したアプリ: 確かめてから、解いた住所へ今の画面を入れ替える */
      const seen = [];
      const { ctx, page } = await open('kitchen-app/', { vp: IPH, mobile: true, st: admin, setup: async (c) => { await site(c, seen); await c.addInitScript(() => Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true })); } });
      let pops = 0; ctx.on('page', () => { pops++; });
      await openList(page);
      await page.click(ROW + '[data-to="unsent.html"]'); await page.waitForTimeout(400);
      t('ホーム画面のアプリ（厨房の形）: 行を押しても移らず、確かめの面が出る', page.url() === srv.url + '/kitchen-app/' && (await page.locator('#su-apn-ask').count()) === 1);
      await Promise.all([page.waitForURL(CT + 'unsent.html'), page.click('.su-apn-acts .su-apn-go')]);
      t('［移る］で care-tools の画面へ今の画面が入れ替わる（新しいタブは開かない）', page.url() === CT + 'unsent.html' && pops === 0, [page.url(), pops]);
      await ctx.close();
    }
    {
      /* 役割の控えが無い端末: ログインの部品を読み込まず、確かめにも行かない（事務所向けを出さずに案内の1行） */
      /* 共通 DB への通信は、開く前の軽い確かめ（su-app-gate.js）が本人の決まりを1回聞く分だけ（第3段 2026-12-29） */
      const seen = [], sb = [];
      const { ctx, page } = await open('care-log/', { st: { [TOKEN]: SESSION, su_device_role: 'office' }, setup: async (c) => { await site(c, seen); await c.route(SB + '/**', (r) => { sb.push(r.request().url()); return r.abort(); }); } });
      await openList(page);
      const got = await list(page), note = await page.evaluate(() => { const n = document.querySelector('#su-apn-panel .su-apn-note'); return n ? n.textContent : ''; });
      t('役割の控えが無い端末（ログインの部品の無い画面）: 案内の1行を出し、確かめの通信をしない・ログインの部品を読み込まない', /役割をまだ確かめられていない/.test(note) && sb.filter((u) => !/\/rest\/v1\/rpc\/app_access_mine$/.test(u)).length === 0 && sb.length <= 1 && !seen.some((x) => /su-auth|supabase-js/.test(x[1])) && got.length > 3, { note, sb, n: got.length });
      const offices = await page.evaluate(async () => { const d = JSON.parse(new DOMParser().parseFromString(await (await fetch('../care-tools/index.html')).text(), 'text/html').getElementById('menuDef').textContent); return d.sections.flatMap((s) => s.tiles.filter((x) => s.officeOnly || x.officeOnly || x.adminOnly).map((x) => x.href)); });
      t('役割の控えが無い端末: 事務所向け・管理者向けのアプリを1枚も出さない', offices.length > 3 && got.every((x) => offices.indexOf(x.to) < 0), got.filter((x) => offices.indexOf(x.to) >= 0));
      await ctx.close();
    }
    {
      /* 役割の控えが無い端末で、ログインの部品がもう読み込まれている画面（排泄ケア記録の形）: 開いただけでは聞かず、窓を開いた時に1回だけ確かめる（care-tools の中と同じ） */
      const seen = [], rpc = [];
      const { ctx, page, errs } = await open('haiben-record/haiben-record.html?kari=auth', { st: { [TOKEN]: SESSION, su_device_role: 'office' },
        setup: async (c) => { await site(c, seen); await c.route(SB + '/**', (r) => { const m = /\/rpc\/([a-z0-9_]+)/.exec(r.request().url()); if (m && r.request().method() !== 'OPTIONS') rpc.push(m[1]); return supabase(r); }); } });
      await page.waitForFunction(() => !!window.SUAuth, null, { timeout: 10000 });
      await page.waitForTimeout(600);
      const before = rpc.filter((x) => x === 'menu_get').length;
      await openList(page);
      await page.waitForFunction(() => localStorage.getItem('su_menu_v1') !== null, null, { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(500);
      const got = await list(page), note = await page.evaluate(() => { const n = document.querySelector('#su-apn-panel .su-apn-note'); return n ? n.textContent : ''; });
      t('ログインの部品がある外の画面（排泄ケア記録の形）: 開いただけでは役割を聞かず、窓を開いた時に1回だけ確かめる', before === 0 && rpc.filter((x) => x === 'menu_get').length === 1, { before, rpc });
      t('確かめた後は案内の1行が消え、care-tools の中と同じ並びが出る（今の画面の印は自分の行・CSP 違反なし・例外なし）', !/確かめられていない/.test(note) && same(got.map((x) => x.to), inside.map((x) => x.to)) && same(got.filter((x) => x.cur).map((x) => x.to), ['../haiben-record/haiben-record.html'])
        && (await page.evaluate(() => window.__csp)).length === 0 && errs.length === 0, { note, n: got.length, cur: got.filter((x) => x.cur).map((x) => x.to), errs });
      await ctx.close();
    }
    {
      /* 現場の端末: 事務所向けを出さない（care-tools の中と同じ絞り込み） */
      const seen = [];
      const { ctx, page } = await open('haiben-record/haiben-record.html', { vp: IPH, mobile: true, st: Object.assign({}, admin, { su_device_role: 'field' }), setup: (c) => site(c, seen) });
      await openList(page);
      const got = await list(page);
      const { ctx: c2, page: p2 } = await open('help.html', { vp: IPH, mobile: true, st: Object.assign({}, admin, { su_device_role: 'field' }) });
      await openList(p2);
      const want2 = await list(p2);
      t('現場の端末（排泄ケア記録の形・iPhone）: care-tools の中の画面と同じ一覧', got.length > 3 && same(got.map((x) => x.to), want2.map((x) => x.to)), { got: got.length, want: want2.length });
      await shot(page, 'outside-haiben-iphone');
      await ctx.close(); await c2.close();
    }
  }
} finally {
  await browser.close();
  await srv.close();
}
if (redo) console.log('\n時間の前提が崩れてやり直した回数: ' + redo);
console.log('\n結果: 成功 ' + pass + ' / 失敗 ' + fail);
process.exit(fail ? 1 : 0);
