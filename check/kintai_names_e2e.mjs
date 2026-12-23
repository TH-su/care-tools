/* check/kintai_names_e2e.mjs — 勤怠管理の「打刻画面の名前」（kintai-names.js・2026-12-23 本人指示）の通し試験と撮影
 *   node check/kintai_names_e2e.mjs
 * 偽のデータベース（check/fixtures/kintai.mjs ＋ この中の架空の36人）で本物の Chromium を開き、
 *   A. 管理者: 上のボタンで窓が開く・全員が並ぶ・切り替えると1回だけ送る・「職員と番号」の表にすぐ出る・失敗は「保存していません」で元のまま
 *   B. 勤怠の名簿に無い事務所: 断りの代わりに一覧だけ・タブと月分の行は無い・切り替えられる／口がまだ無い時は今までの断りの帯のまま
 *   C. 切り替えた結果が打刻の画面（kintai-clock.html）の名前に出る・消える
 *   D. 現場の端末では開かない・名前を端末に残さない・幅390 と PC で横はみ出し 0・押す所 44px 以上・画面のエラー 0
 * を確かめ、check/out/kintai_names/ に絵を残す。★架空データだけ。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir, FIXED_TIME } from './lib.mjs';
import * as FX from './fixtures/kintai.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = ensureDir(path.join(HERE, 'out', 'kintai_names'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const DENIED = '勤怠の管理を許された事務所・管理者だけが使えます';

/* 架空の36人（先頭の3人は fixtures/kintai.mjs の職員と同じ id）。危ない字の名前を1人入れる */
const people = () => Array.from({ length: 36 }, (_, i) => ({ id: 'sK' + String(i + 1).padStart(2, '0'),
  name: i === 0 ? '見本 一郎' : i === 1 ? '見本 二美' : i === 2 ? '見本 三太' : i === 3 ? '<img src=x onerror=alert(1)>' : '見本 職員' + (i + 1), office: ['facility', 'visit', 'day'][i % 3], visible: i !== 5 }));

async function open(browser, base, o) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' }, o.view || {}));
  await ctx.addInitScript((s) => { try { if (sessionStorage.getItem('__e2e_init')) return; sessionStorage.setItem('__e2e_init', '1'); for (const k in s) localStorage.setItem(k, s[k]); } catch (e) { /* 既定 */ } }, Object.assign({}, FX.storage, { kintai_tab: 'staff' }, o.storage || {}));
  for (const r of FX.routes) await ctx.route(r.match, r.handle);
  const db = o.db, calls = [];
  await ctx.route(FX.URL + '/**', (route) => {
    const req = route.request(), u = req.url();
    if (req.method() === 'OPTIONS') return route.fallback();
    const json = (v, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }, body: JSON.stringify(v) });
    const m = /\/rpc\/([a-z_0-9]+)/.exec(u), name = m ? m[1] : '';
    let p = {}; try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
    if (name) calls.push({ name, p });
    if (o.role && name === 'my_account') return json({ role: o.role, mfa: false });
    if (o.role && /\/rest\/v1\/allowed_accounts/.test(u)) return json({ role: o.role, label: '' });
    if (o.role && name === 'app_access_mine') return json({ ok: true, role: o.role, rules: null, mine: null, updatedAt: null });
    if (name === 'kintai_month_get' && !o.denied) {   /* 本物と同じく、聞かれた時の印を返す。slowMonth の時は、その答えを遅らせて届ける */
      const d = FX.monthOf(p.p_ym); d.staff.forEach((x) => { const y = db.list.find((z) => z.id === x.staff_id); if (y) x.clock_visible = y.visible; });
      const body = JSON.parse(JSON.stringify(d));
      if (db.slowMonth) { db.slowMonth = false; return new Promise((q) => { db.release = q; }).then(() => json(body)); }
      return json(body);
    }
    if (name === 'kintai_clock_names_get') return o.noFn ? json({ code: 'PGRST202', message: 'none', details: null, hint: null }, 404) : json({ ok: true, staff: db.list });
    if (name === 'kintai_clock_names_put') {
      if (db.failNext) { db.failNext = false; return json({ code: 'XX000', message: 'boom', details: null, hint: null }, 500); }
      const s = db.list.find((x) => x.id === p.p_staff_id);
      if (!s) return json({ ok: false, error: 'notfound' });
      if (db.dropBefore) { db.dropBefore = false; return route.abort(); }                     /* 届く前に切れた */
      if (db.dropAfter) { db.dropAfter = false; s.visible = p.p_visible; return route.abort(); }   /* 保存はできたが返事が届かない */
      s.visible = p.p_visible;
      return new Promise((r) => setTimeout(r, 150)).then(() => json({ ok: true, visible: s.visible }));
    }
    if (name === 'kintai_clock_roster') return json({ ok: true, staff: db.list.filter((s) => s.visible).map((s, i) => ({ id: s.id, name: s.name, office: s.office, hire_order: i + 1, kana_order: i + 1, kana_row: 6 })) });
    if (name === 'kintai_clock_recent') return json({ ok: true, rows: [] });
    if (o.denied && /^kintai_/.test(name)) return json({ code: '42501', message: DENIED, details: null, hint: null }, 403);
    return route.fallback();
  });
  const page = await ctx.newPage();
  if (o.page !== '/kintai-clock.html') await page.clock.setFixedTime(FIXED_TIME);
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('dialog', (d) => { errs.push('dialog: ' + d.message()); d.accept(); });
  await page.goto(base + (o.page || '/kintai.html'));
  return { ctx, page, errs, calls };
}
const over = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const row = (page, name) => page.locator('.kn-list li', { hasText: name }).first();
const puts = (calls) => calls.filter((c) => c.name === 'kintai_clock_names_put');
const small = (page) => page.$$eval('.kn-sw button, .kn-bar button', (bs) => bs.filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43.5).length);

const server = await startServer(path.join(HERE, '..'));
const browser = await chromium.launch();
try {
  await Promise.all([
    (async () => {
      const db = { list: people() };
      const { ctx, page, errs, calls } = await open(browser, server.url, { db });
      await page.waitForSelector('[data-act="m-vis"]', { timeout: 20000 });
      await page.click('#g-names');
      await page.waitForSelector('#kn-dlg .kn-list li');
      t('A 窓に36人・1人は「出さない」・人数の札', await page.locator('.kn-list li').count() === 36 && await page.locator('.kn-list li.off').count() === 1
        && /全員 36人/.test(await page.textContent('.kn-bar')) && /出さない人だけ 1人/.test(await page.textContent('.kn-bar')));
      t('A 危ない字の名前は文字のまま出る', await page.locator('#kn-dlg img').count() === 0 && (await page.textContent('.kn-list')).includes('<img src=x'));
      t('A 開いた時は見出しから読める（焦点が見出し）', await page.evaluate(() => document.activeElement && document.activeElement.id) === 'kn-h');
      await page.screenshot({ path: path.join(OUT, 'admin_pc.png') });
      const b = row(page, '見本 二美').getByRole('button', { name: '出さない' });
      await b.evaluate((x) => { x.click(); x.click(); });
      await page.waitForFunction(() => /二美 さんを「出さない」にしました/.test(document.querySelector('.kn-msg').textContent));
      t('A 続けて2回押しても送るのは1回・送る中身は id と出すかだけ', puts(calls).length === 1 && JSON.stringify(puts(calls)[0].p) === '{"p_staff_id":"sK02","p_visible":false}', puts(calls));
      t('A 押した印と人数が変わる', await b.getAttribute('aria-pressed') === 'true' && /出さない人だけ 2人/.test(await page.textContent('.kn-bar')));
      db.list[4].visible = false;   /* ほかの人が先に「出さない」にした（この一覧ではまだ「出す」） */
      await row(page, '見本 職員5').getByRole('button', { name: '出す', exact: true }).click();
      await page.waitForFunction(() => /職員5 さんを「出す」にしました/.test(document.querySelector('.kn-msg').textContent));
      t('A ほかの人が先に変えていても、押した方に直る', db.list[4].visible === true);
      db.failNext = true;
      await row(page, '見本 三太').getByRole('button', { name: '出さない' }).click();
      await page.waitForSelector('.kn-msg.ng');
      t('A 失敗した時は「保存していません」・印は元のまま', /保存していません/.test(await page.textContent('.kn-msg')) && await row(page, '見本 三太').getByRole('button', { name: '出す', exact: true }).getAttribute('aria-pressed') === 'true');
      await row(page, '見本 職員7').getByRole('button', { name: '出す', exact: true }).click();
      await page.waitForFunction(() => /職員7 さんを「出す」にしました/.test(document.querySelector('.kn-msg').textContent));
      t('A 続けて別の人が成功しても、失敗した人の行に「保存していません」が残る', /保存していません/.test(await row(page, '見本 三太').locator('.kn-err').textContent()) && await row(page, '見本 三太').locator('.kn-err').isVisible());
      db.dropAfter = true;
      await row(page, '見本 職員8').getByRole('button', { name: '出さない' }).click();
      await page.waitForFunction(() => /職員8 さんを「出さない」にしました/.test(document.querySelector('.kn-msg').textContent));
      t('A 返事だけ届かない時は読み直して、保存できたことを正しく出す', db.list[7].visible === false && await row(page, '見本 職員8').getByRole('button', { name: '出さない' }).getAttribute('aria-pressed') === 'true');
      db.dropBefore = true;
      await row(page, '見本 職員8').getByRole('button', { name: '出す', exact: true }).click();
      await page.waitForFunction(() => /職員8 さん: 保存していません/.test(document.querySelector('.kn-msg').textContent));
      t('A 届く前に切れた時は読み直して「保存していません」', db.list[7].visible === false);
      await row(page, '見本 職員8').getByRole('button', { name: '出す', exact: true }).click();
      await page.waitForFunction(() => /職員8 さんを「出す」にしました/.test(document.querySelector('.kn-msg').textContent));
      t('A やり直して成功すると、その人の失敗の文は消える', !(await row(page, '見本 職員8').locator('.kn-err').isVisible()));
      await page.click('.kn-bar button:nth-child(2)');
      t('A 「出さない人だけ」で2人に絞れる', await page.locator('.kn-list li:visible').count() === 2);
      await row(page, '見本 二美').getByRole('button', { name: '出す', exact: true }).click();
      await page.waitForFunction(() => /「出す」にしました/.test(document.querySelector('.kn-msg').textContent));
      t('A 絞り込み中に「出す」へ戻しても、その行はすぐ消えない', await page.locator('.kn-list li:visible').count() === 2);
      await row(page, '見本 二美').getByRole('button', { name: '出さない' }).click();
      await page.waitForFunction(() => /「出さない」にしました/.test(document.querySelector('.kn-msg').textContent));
      await page.click('.kn-bar button:nth-child(1)');
      db.slowMonth = true;   /* 切り替える前に聞いた答えが、切り替えた後に届く */
      await page.evaluate(() => document.getElementById('g-reload').click());
      for (let i = 0; i < 100 && !db.release; i++) await page.waitForTimeout(30);
      await row(page, '見本 一郎').getByRole('button', { name: '出さない' }).click();
      await page.waitForFunction(() => /一郎 さんを「出さない」にしました/.test(document.querySelector('.kn-msg').textContent));
      db.release();
      await page.waitForFunction(() => { const b = document.querySelector('[data-act="m-vis"][data-sid="sK01"]'); return /読み込みました/.test(document.body.textContent) && b; });
      await page.waitForTimeout(300);
      t('A 先に聞いた古い答えが後から届いても、切り替えた印は戻らない', await page.locator('[data-act="m-vis"][data-sid="sK01"]').textContent() === '打刻画面に出す');
      await row(page, '見本 一郎').getByRole('button', { name: '出す', exact: true }).click();
      await page.waitForFunction(() => /一郎 さんを「出す」にしました/.test(document.querySelector('.kn-msg').textContent));
      const left = await page.evaluate(() => { document.querySelector('#kn-dlg .dlg-f button').click(); return document.querySelectorAll('#kn-dlg li').length; });
      t('A 「閉じる」を押したその場で、窓の名前は消える', left === 0 && !(await page.isVisible('#kn-dlg')), left);
      const lab = await page.locator('[data-act="m-vis"][data-sid="sK02"]').textContent();
      t('A 閉じると、下の「職員と番号」の表が読み直しなしで変わっている', lab === '打刻画面に出す', lab);
      const ls = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)));
      t('D 端末に名前を残さない', !/見本 (一郎|二美|三太|職員)/.test(ls), (ls.match(/.{40}見本 (一郎|二美|三太|職員).{10}/) || [])[0]);
      t('A 画面のエラー 0・確かめの窓 0', errs.length === 0, errs);
      await ctx.close();
    })(),
    (async () => {
      const db = { list: people() };
      const { ctx, page, errs, calls } = await open(browser, server.url, { db, role: 'office', denied: true });
      await page.waitForSelector('.kn-only .kn-list li', { timeout: 20000 });
      t('B 名簿に無い事務所: 一覧だけ・タブと月分の行は見えない・断りの赤い帯は無い', await page.locator('.kn-list li').count() === 36
        && !(await page.isVisible('#g-app > .tabs')) && !(await page.isVisible('#g-app > .bar')) && await page.locator('.band.ng').count() === 0 && /「打刻画面の名前」だけ/.test(await page.textContent('#g-main')));
      t('B 使えない画面へ行くボタンが見えない', await page.$$eval('[data-tab],[data-sul-go],.sul-m', (bs) => bs.filter((b) => b.offsetParent).length) === 0);
      await page.screenshot({ path: path.join(OUT, 'office_pc.png') });
      await page.emulateMedia({ media: 'print' }); t('B 紙には名前を出さない', !(await page.isVisible('.kn-list'))); await page.emulateMedia({ media: 'screen' });
      await page.locator('.kn-list li').last().scrollIntoViewIfNeeded();
      await row(page, '見本 職員9').getByRole('button', { name: '出さない' }).click();
      await page.locator('.kn-list li').last().scrollIntoViewIfNeeded();
      await page.waitForFunction(() => /職員9 さんを「出さない」にしました/.test(document.querySelector('.kn-msg').textContent));
      t('B 下へ送って切り替えても、結果の文が見える', await page.evaluate(() => { const r = document.querySelector('.kn-msg').getBoundingClientRect(); return r.top >= -1 && r.bottom <= innerHeight; }));
      t('B 事務所も切り替えられる・画面のエラー 0', puts(calls).length === 1 && db.list[8].visible === false && errs.length === 0, errs);
      await ctx.close();
      /* C: 同じ偽のデータベースで打刻の画面を開く */
      const c = await open(browser, server.url, { db, page: '/kintai-clock.html', storage: { su_device_role: 'field' }, role: 'field', view: { viewport: { width: 1194, height: 834 } } });
      await c.page.waitForSelector('[data-g="in"]:visible', { timeout: 20000 });
      await c.page.waitForTimeout(500);
      await c.page.click('[data-g="in"]'); await c.page.waitForSelector('.names .nm');
      const names = await c.page.$$eval('.names .nm', (x) => x.map((b) => b.textContent.trim()));
      t('C 打刻の画面: 出さない2人（6・9）が消え、34人が並ぶ', names.length === 34 && names.indexOf('見本 職員9') < 0 && names.indexOf('見本 職員6') < 0 && names.indexOf('見本 職員10') >= 0, names.length);
      await c.ctx.close();
    })(),
    (async () => {
      const { ctx, page } = await open(browser, server.url, { db: { list: people() }, role: 'office', denied: true, noFn: true });
      await page.waitForSelector('#g-main .band.ng', { timeout: 20000 }); await page.waitForTimeout(500);
      t('B 口がまだ無い時は今までの断りの帯のまま', /勤怠管理を使う許可がありません/.test(await page.textContent('#g-main')) && await page.locator('.kn-only').count() === 0);
      await ctx.close();
      const f = await open(browser, server.url, { db: { list: people() }, role: 'office', storage: { su_device_role: 'field' } });
      await f.page.waitForSelector('#g-gate:visible', { timeout: 20000 }); await f.page.waitForTimeout(500);
      t('D 現場の端末では開かず、名前も読まない', !f.calls.some((c) => /^kintai_/.test(c.name)));
      await f.ctx.close();
    })(),
    ...[['admin_iphone', {}, false], ['office_iphone', { role: 'office', denied: true }, false], ['office_iphone_dark', { role: 'office', denied: true }, true], ['admin_pc_dark', { wide: true }, true]].map(async ([key, o, dark]) => {
      const { ctx, page, errs } = await open(browser, server.url, Object.assign({ db: { list: people() }, view: { viewport: o.wide ? { width: 1280, height: 900 } : { width: 390, height: 844 }, colorScheme: dark ? 'dark' : 'light' } }, o));
      if (!o.denied) { await page.waitForSelector('[data-act="m-vis"]', { state: 'attached', timeout: 20000 }); await page.click('#g-names'); }
      await page.waitForSelector('.kn-list li:visible', { timeout: 20000 });
      const inner = await page.$eval('.kn-list', (u) => u.scrollWidth - u.clientWidth);
      t('D ' + key + ': 横はみ出し 0・押す所 44px 以上・エラー 0', (o.denied ? await over(page) <= 0 : true) && inner <= 0 && await small(page) === 0 && errs.length === 0, { over: await over(page), inner, small: await small(page), errs });
      await page.screenshot({ path: path.join(OUT, key + '.png') });
      await ctx.close();
    }),
  ]);
} finally { await browser.close(); await server.close(); }
console.log('\n' + pass + ' 件成功・' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
