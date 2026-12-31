/* check/app_access_e2e.mjs — 区分ごとの「使えるアプリ」の通し試験（2026-12-29 本人指示「使えないアカウントにはボタンも表示されない」）
 *   node check/app_access_e2e.mjs
 * 本物の Chromium で開き（外へは通信しない・ログインと答えは偽物・架空データだけ）、
 *   A メニュー: 現場・調理の区分のアカウントで、区分の決まりで使えないボタンが出ない。ほかのボタンと「使い方・困った時」は出る。
 *     もう一度開いた時（控えから描く時）も出ない。管理者では全部出る。決まりを読めない時は前の控えのまま隠す
 *   B アプリの使える人: 表に区分の列が並び、ます目を押して保存すると ver 2 の決まりが送られる。人の区分を変えると who に入る。
 *     段を変えた人は、決まりより先に使える人の一覧の役割が変わる。前の画面で付けた「不可」の下の決まりは見えて外せる
 * を確かめ、check/out/app-access/ に絵を残す。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'app-access'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co', TOKEN = 'sb-jhbernqawjrzqwrmqrih-auth-token';
const srv = await startServer(ROOT);
const browser = await chromium.launch();
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const UID = '00000000-0000-4000-8000-0000000acc00', MAIL = 'check-acc@example.invalid';
const JWT = (aal) => b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: UID, email: MAIL, role: 'authenticated', aal, exp: 4102444800 }) + '.check';
const SESSION = (aal) => JSON.stringify({ access_token: JWT(aal), token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh',
  user: { id: UID, email: MAIL, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } } });
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const PEOPLE = [
  { email: MAIL, role: 'admin', is_active: true, label: '架空 管理', allow_password: false },
  { email: 'check-acc-jimu@example.invalid', role: 'office', is_active: true, label: '架空 事務', allow_password: false },
  { email: 'check-acc-chori@example.invalid', role: 'field', is_active: true, label: '架空 調理', allow_password: false },
];

/* st = { role, mine（app_access_mine の答え・'fail' で失敗）, config（app_access_get）, calls（書き込みの記録） } */
function supabase(st) {
  return (route) => {
    const req = route.request(), u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (v, code) => route.fulfill({ status: code || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
    const m = /\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(u.pathname);
    let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (e) { body = {}; }
    if (m) {
      if (m[1] === 'my_account') return json({ role: st.role, mfa: st.role === 'admin' });
      if (m[1] === 'menu_get') return json({ ok: true, role: st.role, config: null });
      if (m[1] === 'app_access_mine') return st.mine === 'fail' ? json({ message: 'check: down' }, 500) : json(Object.assign({ ok: true, role: st.role, rules: null, mine: null, updatedAt: null }, st.mine || {}));
      if (m[1] === 'app_access_get') return json({ ok: true, config: st.config || null, updatedAt: null });
      if (m[1] === 'app_access_put') { st.calls.push({ name: 'put', body }); return json({ ok: true, updatedAt: '2026-12-29T00:00:00Z' }); }
      return json({ code: 'PGRST202', message: 'app_access_e2e: not served' }, 404);
    }
    if (/\/rest\/v1\/allowed_accounts/.test(u.pathname)) {
      if (req.method() === 'PATCH') { st.calls.push({ name: 'role', body, q: u.search }); return json([{ email: 'x' }]); }
      const one = { role: st.role, label: '架空の人', email: MAIL, is_active: true };
      return json(/vnd\.pgrst\.object/.test(req.headers().accept || '') ? one : /email=eq/.test(u.search) ? [one] : PEOPLE);
    }
    if (/\/auth\/v1\/user/.test(u.pathname)) return json({ id: UID, email: MAIL, aud: 'authenticated', role: 'authenticated' });
    if (/\/auth\/v1\/factors|\/mfa/.test(u.pathname)) return json({ currentLevel: 'aal2', nextLevel: 'aal2', all: [], totp: [] });
    if (/\/rest\/v1\//.test(u.pathname)) return json([]);
    return json({ ok: true });
  };
}
async function ctxOf(st, device) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route((u) => !String(u).startsWith(srv.url + '/'), (r) => r.abort());
  await ctx.route((u) => String(u).startsWith(SB), supabase(st));
  await ctx.addInitScript((o) => { try { for (const k of Object.keys(o)) if (localStorage.getItem(k) === null) localStorage.setItem(k, o[k]); } catch (e) { /* 空の端末 */ } },
    { su_device_role: device, [TOKEN]: SESSION(st.role === 'admin' ? 'aal2' : 'aal1') });
  return ctx;
}
const tiles = (page) => page.evaluate(() => Array.from(document.querySelectorAll('main a[href]')).filter((a) => a.offsetParent !== null).map((a) => a.getAttribute('href')));
const settle = (page) => page.waitForTimeout(2500);

console.log('\n— A メニュー —');
{
  const st = { role: 'field', calls: [], mine: { grp: 'chori', grpRules: { 'weight-record.html': { chori: false }, 'patch-calendar.html': { field: false, chori: true }, 'help.html': { chori: false } } } };
  const ctx = await ctxOf(st, 'field');
  const page = await ctx.newPage();
  await page.goto(srv.url + '/index.html'); await settle(page);
  let h = await tiles(page);
  t('A1 前提: メニューにボタンが出ている', h.length > 3, h.length);
  t('A2 区分の決まりで使えないボタンは出ない', !h.includes('weight-record.html'), h);
  t('A3 段では隠し、区分では使えるボタンは出る', h.includes('patch-calendar.html'), h);
  t('A4 「使い方・困った時」は隠せない', h.includes('help.html'), h);
  await page.screenshot({ path: path.join(OUT, 'menu-chori.png') });
  st.mine = 'fail';
  await page.reload(); await settle(page);
  h = await tiles(page);
  t('A5 決まりを読めない時は、前の控えのまま隠す', !h.includes('weight-record.html') && h.includes('patch-calendar.html'), h);
  st.mine = { grp: 'chori', grpRules: null };
  await page.reload(); await settle(page);
  h = await tiles(page);
  t('A6 決まりを外すと、次に開いた時にボタンが戻る', h.includes('weight-record.html'), h);
  await ctx.close();

  const st2 = { role: 'admin', calls: [], mine: { grpRules: { 'weight-record.html': { office: false, field: false } } } };
  const ctx2 = await ctxOf(st2, 'office');
  const p2 = await ctx2.newPage();
  await p2.goto(srv.url + '/index.html'); await settle(p2);
  t('A7 管理者には全部出る', (await tiles(p2)).includes('weight-record.html'));
  await ctx2.close();

  const st3 = { role: 'office', calls: [], mine: { grp: 'jimu', grpRules: { 'shift-app.html': { jimu: false } }, rules: { 'staff-master': { office: true } }, } };
  const ctx3 = await ctxOf(st3, 'office');
  const p3 = await ctx3.newPage();
  await p3.goto(srv.url + '/index.html'); await settle(p3);
  const h3 = await tiles(p3);
  t('A8 事務所・事務の区分でも、使えないボタンは出ない', !h3.includes('shift-app.html') && h3.includes('staff-master.html'), h3);
  await ctx3.close();

  /* 給与のボタンと画面（本人指示 2026-12-31）: 管理者と総務だけ */
  const force = { rules: { payroll: { office: true } }, mine: { payroll: true }, grpRules: { payroll: { jimu: true, soumu: false } } };
  for (const [nm, role, mine, want, dev] of [['総務', 'office', { grp: 'soumu' }, true, 'office'], ['事務', 'office', Object.assign({ grp: 'jimu' }, force), false, 'office'],
    ['区分なしの事務所', 'office', force, false, 'office'], ['現場', 'field', Object.assign({ grp: 'shisetsu' }, force), false, 'office'], ['決まりを読めない事務所', 'office', 'fail', false, 'office'], ['現場の端末の総務', 'office', { grp: 'soumu' }, false, 'field']]) {
    const s4 = { role, calls: [], mine }, c4 = await ctxOf(s4, dev), p4 = await c4.newPage();
    await p4.goto(srv.url + '/index.html'); await settle(p4);
    const h4 = await tiles(p4);
    t('A9 給与のボタン: ' + nm + 'には' + (want ? '出る' : '出ない'), h4.includes('payroll.html') === want && h4.includes('help.html'), h4);
    await p4.goto(srv.url + '/payroll.html'); await p4.waitForTimeout(2500);
    const o = await p4.evaluate(() => ({ cover: document.documentElement.classList.contains('sug-on'), app: !document.getElementById('p-app').hidden, txt: document.body.innerText.slice(0, 120) }));
    t('A10 給与の画面を直に開く: ' + nm + (want ? 'は門番を通る（次は2段階のログインの確かめ）' : 'は開けない'), !o.app && (want ? !o.cover : true) && (want || o.cover || dev === 'field'), o);
    if (nm === '総務') {
      await p4.goto(srv.url + '/index.html'); await settle(p4);
      t('A13 総務の「給与」の印は端末の控えに残らない', (await tiles(p4)).includes('payroll.html') && !/payroll|grant/.test(await p4.evaluate(() => localStorage.getItem('su_menu_v1') || '')));
      s4.mine = { grp: 'jimu' }; await p4.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))); await settle(p4);
      t('A14 「戻る」で戻った時も確かめ直し、事務に変わっていれば給与が消える', !(await tiles(p4)).includes('payroll.html'));
      s4.mine = 'fail'; await p4.goto(srv.url + '/index.html'); await settle(p4); t('A11 決まりを読めない時は、総務にも前の控えで給与を出さない', !(await tiles(p4)).includes('payroll.html')); await p4.goto(srv.url + '/index.html');
      s4.mine = { grp: 'jimu' }; await p4.reload(); await settle(p4); t('A12 総務から事務へ変えると、次に開いた時に給与が消える', !(await tiles(p4)).includes('payroll.html')); }
    await c4.close();
  }
}

console.log('\n— B アプリの使える人 —');
{
  const st = { role: 'admin', calls: [], config: { ver: 2, who: { 'check-acc-chori@example.invalid': 'chori' } } };
  const ctx = await ctxOf(st, 'office');
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  await page.goto(srv.url + '/app-access.html');
  await page.waitForSelector('#mx tbody tr', { timeout: 15000 });
  const heads = await page.evaluate(() => Array.from(document.querySelectorAll('#mx thead th .nm')).map((e) => e.textContent));
  t('B1 列は 事務所・総務・事務・現場・施設・訪問・通所・調理', heads.join() === '事務所,総務,事務,現場,施設,訪問,通所,調理', heads);
  const rows = await page.evaluate(() => document.querySelectorAll('#mx tbody tr:not(.gh)').length);
  t('B2 メニューのボタンが行に並ぶ（20行以上）', rows >= 20, rows);
  t('B3 開いた時は保存を押せない', await page.evaluate(() => document.getElementById('b-save').disabled));
  await page.selectOption('select[aria-label="架空 事務 の区分"]', 'houmon');
  const hm = await page.evaluate(() => ({ v: document.querySelector('select[aria-label="架空 事務 の区分"]').value,
    sub: Array.from(document.querySelectorAll('#mx thead th')).filter((th) => th.querySelector('.nm') && th.querySelector('.nm').textContent === '訪問').map((th) => th.querySelector('.sub').textContent).join(),
    ok: !!document.querySelector('button[aria-label^="訪問・職員マスタ"]') }));
  t('B1b 事務所の人を訪問にできる（段は変わらず、訪問の列の人数に数える・事務所向けのアプリのます目も押せる）', hm.v === 'houmon' && /事務所・現場 1人/.test(hm.sub) && hm.ok, hm);
  const who1 = await page.evaluate(() => document.querySelector('#people .pp:nth-child(2) .em').textContent);
  t('B1d 訪問の人の行に、今の段（事務所）が出る', /・事務所$/.test(who1), who1);
  t('B1e 訪問・通所の列では、薬の見直し（操作の許可）は決められない', await page.evaluate(() => !document.querySelector('button[aria-label^="訪問・薬の見直し"]') && !!document.querySelector('button[aria-label^="事務・薬の見直し"]')));
  await page.selectOption('select[aria-label="架空 調理 の区分"]', 'jimu');
  await page.selectOption('select[aria-label="架空 調理 の区分"]', 'tsusho');
  const who2 = await page.evaluate(() => document.querySelector('#people .pp:nth-child(3) .em').textContent);
  t('B1f 現場の人を「事務」にしてから「通所」に選び直しても、段は現場のまま（事務所の段が残らない）', /・現場$/.test(who2), who2);
  await page.selectOption('select[aria-label="架空 調理 の区分"]', 'chori');
  await page.selectOption('select[aria-label="架空 事務 の区分"]', 'office');
  /* 区分の付け忘れの守り（本人指示 2026-12-30）: 調理の「―」で「現場（区分なし）」が守りの「―」になり、押すと使えるに変えられ、どれも押し戻すと元に戻る */
  const lab = (pre) => page.evaluate((q) => { const b = document.querySelector('button[aria-label^="' + q + '"]'); return b ? b.getAttribute('aria-label') : null; }, pre);
  const tap = (pre) => page.click('button[aria-label^="' + pre + '"]');
  const f0 = await lab('現場（区分なし）・体重管理'), c0 = await lab('調理・体重管理');
  await tap('調理・体重管理');
  const f1 = await lab('現場（区分なし）・体重管理');
  t('B1g 調理を「―」にすると、現場（区分なし）が守りの「―」になる', /使える/.test(f0) && /使えない/.test(f1) && /守り/.test(f1), f0 + ' → ' + f1);
  await tap('現場（区分なし）・体重管理');
  const f2 = await lab('現場（区分なし）・体重管理');
  t('B1h 守りの「―」のます目は、押すと「使える」に変えられる', /：使える/.test(f2) && /未保存/.test(f2), f2);
  await tap('現場（区分なし）・体重管理');
  t('B1i もう一度押すと守りの「―」に戻る', /守り/.test(await lab('現場（区分なし）・体重管理')));
  await tap('調理・体重管理');
  const c1 = await lab('調理・体重管理'), f3 = await lab('現場（区分なし）・体重管理');
  t('B1j 調理を押し戻すと、決まりが残らず元どおり（未保存の印なし）', c1 === c0 && f3 === f0, c1 + ' / ' + f3);
  t('B1c 元の区分へ戻すと、保存は押せないまま', await page.evaluate(() => document.getElementById('b-save').disabled));
  await page.click('button[aria-label^="調理・体重"]');
  t('B4 ます目を押すと「―」になり、保存を押せる', await page.evaluate(() => /―/.test(document.querySelector('button[aria-label^="調理・体重"]').textContent) && !document.getElementById('b-save').disabled));
  await page.selectOption('select[aria-label="架空 事務 の区分"]', 'soumu');
  await page.selectOption('select[aria-label="架空 調理 の区分"]', 'office');
  await page.click('#b-save'); await page.waitForTimeout(800);
  const put = st.calls.filter((c) => c.name === 'put')[0], role = st.calls.filter((c) => c.name === 'role');
  const cfg = put && put.body.p_config;
  t('B5 段を変えた人は、先に使える人の一覧の役割を変える', role.length === 1 && role[0].body.role === 'office' && /check-acc-chori/.test(decodeURIComponent(role[0].q)) && st.calls[0].name === 'role', st.calls.map((c) => c.name));
  t('B6 保存は ver 2・区分の決まり', !!cfg && cfg.ver === 2 && cfg.grp && cfg.grp['weight-record.html'] && cfg.grp['weight-record.html'].chori === false, cfg);
  t('B7 人の区分は who に入り、段と合わなくなった区分は外れる', !!cfg && cfg.who && cfg.who['check-acc-jimu@example.invalid'] === 'soumu' && !('check-acc-chori@example.invalid' in cfg.who), cfg && cfg.who);
  t('B8 保存の後は「保存しました」', /保存しました/.test(await page.textContent('#msg')));
  await page.click('#people .pp:nth-child(2) .pp-who');
  t('B9 人を押すと、その人だけの列が出る', await page.evaluate(() => !!document.querySelector('#mx thead th.pcol')));
  /* 給与は管理者と総務だけに固定（本人指示 2026-12-31）: 押せるます目が1つも無く、答えの字だけが出る */
  const payRow = (p) => p.evaluate(() => { const tr = [...document.querySelectorAll('#mx tbody tr')].find((r) => (r.querySelector('th .nm') || {}).textContent === '給与');
    const hs = [...document.querySelectorAll('#mx thead th .nm')].map((e) => e.textContent); return { btn: tr.querySelectorAll('button').length, sub: (tr.querySelector('th .sub') || {}).textContent, hs, tds: [...tr.querySelectorAll('td')].map((d) => d.textContent) }; });
  const pr = await payRow(page);
  t('B9b 給与の行に押せるます目が無い（人ごとの列も）', pr.btn === 0 && /管理者と総務だけ（変えられません）/.test(pr.sub), pr);
  t('B9d 給与は、管理者が「常に」・総務が「使える」・ほかは全部「―」', pr.tds[0] === '常に' && pr.tds.slice(1, 9).join() === '―,使える,―,―,―,―,―,―' && pr.tds.length === 10, pr);
  t('B9h 採用管理は「管理者だけ」のまま', await page.evaluate(() => !document.querySelector('button[aria-label*="・採用管理"]')));
  {
    const st5 = { role: 'admin', calls: [], config: { ver: 2, role: { payroll: { office: true } }, grp: { payroll: { soumu: false, jimu: true } }, acct: { 'check-acc-jimu@example.invalid': { payroll: true } }, who: { 'check-acc-jimu@example.invalid': 'jimu' } } };
    const c5 = await ctxOf(st5, 'office'); const p5 = await c5.newPage(); p5.on('dialog', (d) => d.accept());
    await p5.goto(srv.url + '/app-access.html'); await p5.waitForSelector('#mx tbody tr', { timeout: 15000 });
    await p5.click('#people .pp:nth-child(2) .pp-who');
    const q = await payRow(p5);
    t('B9e 前に付けた給与の決まりが残っていても、同じ固定の表示・未保存にならない', q.btn === 0 && q.tds.slice(1, 9).join() === '―,使える,―,―,―,―,―,―' && q.tds[9] === '―' && await p5.evaluate(() => document.getElementById('b-save').disabled), q);
    await p5.click('button[aria-label^="事務・体重"]'); await p5.click('#b-save'); await p5.waitForTimeout(800);
    const cf = (st5.calls.filter((c) => c.name === 'put')[0] || { body: {} }).body.p_config;
    t('B9f ほかの決まりを保存すると、残っていた給与の決まりは送らない', !!cf && !/payroll/.test(JSON.stringify(cf)), cf);
    await c5.close();
  }
  t('B9c 送っていない間は、区分の選択を押せる', await page.evaluate(() => !document.querySelector('#people .pp:nth-child(2) select').disabled));
  await page.screenshot({ path: path.join(OUT, 'app-access.png') });
  /* 誕生日一覧（入居者マスタと同じ）は1つのセルにまとめて中央（本人指示 2026-12-31）。人の列が出ている時・狭い幅でも、文字が見えている範囲に収まる */
  for (const w of [1280, 900, 700, 375]) {
    await page.setViewportSize({ width: w, height: 900 });
    const sm = await page.evaluate(() => {
      const td = document.querySelector('#mx td.same'); if (!td) return null;
      td.scrollIntoView({ block: 'center', inline: 'nearest' }); document.querySelector('.mx-wrap').scrollLeft = 0;
      const tr = td.parentNode, s = td.querySelector('.t').getBoundingClientRect(), c = td.getBoundingClientRect(), wr = document.querySelector('.mx-wrap').getBoundingClientRect(), n = tr.querySelector('th').getBoundingClientRect();
      return { cells: tr.children.length, span: td.colSpan + 1, cols: document.querySelectorAll('#mx thead th').length, txt: td.textContent, name: tr.querySelector('th .nm').textContent,
        seen: s.left >= n.right && s.right <= wr.right, off: Math.round((s.left + s.right) / 2 - (c.left + c.right) / 2), fits: c.right <= wr.right, h: Math.round(s.height) };
    });
    t('B14 「入居者マスタと同じ」は1つのセルで、文字が全部見える（幅' + w + '）', !!sm && sm.cells === 2 && sm.span === sm.cols && /^「入居者マスタ」と同じ$/.test(sm.txt) && sm.seen && (!sm.fits || Math.abs(sm.off) <= 1), sm);
    await page.screenshot({ path: path.join(OUT, 'app-access-same-' + w + '.png') });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  t('B10 自分の区分は変えられない', await page.evaluate(() => document.querySelector('#people .pp:nth-child(1) select').disabled));
  {
    const st4 = { role: 'admin', calls: [], config: { ver: 1, role: { 'staff-master': { field: true } } } };
    const c4 = await ctxOf(st4, 'office'); const p4 = await c4.newPage();
    await p4.goto(srv.url + '/app-access.html'); await p4.waitForSelector('#mx tbody tr', { timeout: 15000 });
    const sel = 'button[aria-label^="現場（区分なし）・職員マスタ"]';
    t('B12 前に付けた「不可」の下の決まりは、ます目で見える', await p4.evaluate((q) => { const b = document.querySelector(q); return !!b && /使える/.test(b.textContent); }, sel));
    await p4.click(sel);
    t('B13 押して外すと「不可」に戻り、保存できる', await p4.evaluate((q) => !document.querySelector(q) && !document.getElementById('b-save').disabled, sel));
    await c4.close();
  }
  await page.setViewportSize({ width: 375, height: 812 }); await page.waitForTimeout(300);
  t('B11 幅375pxで頁が横にはみ出さない', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await page.evaluate(() => document.documentElement.scrollWidth));
  await page.screenshot({ path: path.join(OUT, 'app-access-375.png') });
  await ctx.close();
}

console.log('\n— C 軽い確かめ（開く前の確かめを持たない画面）—');
{
  const covered = (page) => page.evaluate(() => { const b = document.getElementById('su-app-gate'); return !!b && document.documentElement.classList.contains('sug-on') && /開けません/.test(b.textContent); });
  const open = async (st, device, file, noLogin) => {
    const ctx = await ctxOf(st, device);
    if (noLogin) await ctx.addInitScript((k) => { try { localStorage.removeItem(k); } catch (e) { /* 空の端末 */ } }, TOKEN);
    const page = await ctx.newPage();
    await page.goto(srv.url + '/' + file); await page.waitForTimeout(3500);
    const r = await covered(page);
    return { ctx, page, r };
  };
  const deny = { grp: 'chori', grpRules: { 'weight-record.html': { chori: false }, 'visit-overview.html': { field: false } } };
  let x = await open({ role: 'field', calls: [], mine: deny }, 'field', 'weight-record.html');
  t('C1 区分で「―」にした人が開くと「開けません」で覆う', x.r === true);
  t('C1b 覆いに画面の名前とメニューへの道がある', await x.page.evaluate(() => { const b = document.getElementById('su-app-gate'); return /体重管理/.test(b.textContent) && !!b.querySelector('a[href="index.html"]'); }));
  await x.page.setViewportSize({ width: 390, height: 844 });
  await x.page.screenshot({ path: path.join(OUT, 'soft-cover-390.png') });
  await x.ctx.close();
  x = await open({ role: 'field', calls: [], mine: deny }, 'field', 'support-overview.html?view=visit');
  t('C2 俯瞰は、メニューのボタン（週間計画俯瞰）の決まりで覆う', x.r === true); await x.ctx.close();
  x = await open({ role: 'field', calls: [], mine: deny }, 'field', 'patch-calendar.html');
  t('C3 決まりの無い画面は覆わない', x.r === false); await x.ctx.close();
  x = await open({ role: 'field', calls: [], mine: deny }, 'field', 'weight-record.html', true);
  t('C4 ログインしていない端末は覆わない（今までどおり開く）', x.r === false); await x.ctx.close();
  x = await open({ role: 'field', calls: [], mine: 'fail' }, 'field', 'weight-record.html');
  t('C5 決まりを読めない時は覆わない', x.r === false); await x.ctx.close();
  x = await open({ role: 'admin', calls: [], mine: deny }, 'office', 'weight-record.html');
  t('C6 管理者は覆わない', x.r === false); await x.ctx.close();
  x = await open({ role: 'field', calls: [], mine: Object.assign({}, deny, { mine: { 'weight-record.html': true } }) }, 'field', 'weight-record.html');
  t('C7 その人だけ「使える」にした人は覆わない', x.r === false); await x.ctx.close();
  const deny3 = { grp: 'chori', grpRules: { 'shift-app.html': { chori: false } } };
  x = await open({ role: 'field', calls: [], mine: deny3 }, 'office', 'shift-app.html');
  t('C8 読み込みの行の無い画面（シフト作成）も、丸の部品が確かめを運んで覆う', x.r === true); await x.ctx.close();
  x = await open({ role: 'field', calls: [], mine: deny3 }, 'office', 'shift-analyzer.html');
  t('C9 決まりの無い画面（過去シフト分析）は覆わない', x.r === false); await x.ctx.close();
  x = await open({ role: 'field', calls: [], mine: deny3 }, 'office', 'shift-app.html', true);
  t('C10 ログインしていない端末は、シフト作成も今までどおり開く', x.r === false); await x.ctx.close();
}

await browser.close(); await srv.close();
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
