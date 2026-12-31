/* check/kintai_self_prep_e2e.mjs — 自分の勤怠の「準備中」（登録してもメニューと中身を出さない・本人指示 2026-12-31）の通し試験
 * 本物の Chromium（iPhone の幅 390px）で、通信は全部横取りする（外へは出ない・架空の職員だけ）。
 *   A 登録した直後 … 準備中の文だけ・メニューのボタンは1つも見えない・中身の要求を1つも送らない
 *   B 登録済みのスマホ（前に給与明細で閉じた） … 同じ
 *   C 「スマホで打刻」がオンの人 … 準備中の文と、出勤・退勤だけが使える
 * 使い方: node check/kintai_self_prep_e2e.mjs [--shots <保存先>] */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer } from './lib.mjs';
import { menuIsOpen } from './self-menu-open.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
let pass = 0, fail = 0;
const t = (n, ok, d) => { if (ok) pass++; else { fail++; console.log('  ✗ ' + n + (d == null ? '' : ' ' + JSON.stringify(d))); } };
if (menuIsOpen()) { console.log('メニューを開いた版なので、準備中の試験は当てはまりません（合格 0 / 不合格 0）'); process.exit(0); }
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co', EP = '/functions/v1/kintai-self', KEY = 'a'.repeat(64), OPEN = 'd'.repeat(64);
const { chromium } = loadPlaywright();
const srv = await startServer(ROOT), browser = await chromium.launch();
async function run(name, o) {
  const ops = [], outside = [], errors = [], rows = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: o.dark ? 'dark' : 'light' });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === srv.url) return route.continue();
    if (u.origin !== SB || u.pathname !== EP) { outside.push(u.href); return route.abort(); }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
    const b = JSON.parse(route.request().postData() || '{}'); ops.push(b.op);
    let r = { ok: false, error: 'format' };
    if (b.op === 'redeem') r = { ok: true, key: KEY };
    if (b.op === 'pin') r = { ok: true, open: OPEN, name: '見本 一郎', until: new Date(Date.now() + 300000).toISOString(), req: true };
    if (b.op === 'punch_state') r = { ok: true, on: !!o.on, state: rows.length ? 'in' : null, last_at: rows.length ? rows[0].at : null, today: rows };
    if (b.op === 'punch') { rows.push({ kind: b.kind, at: new Date().toISOString() }); r = { ok: true, ...rows[0], dup: false }; }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r) });
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  if (o.enroll) {
    await page.goto(srv.url + '/kintai-self.html#c=' + '0123456789'.repeat(4));
    await page.fill('#in-pin1', '1357'); await page.fill('#in-pin2', '1357'); await page.click('#b-enroll');
  } else {
    await page.goto(srv.url + '/kintai-self.html');
    await page.evaluate((k) => { localStorage.setItem('kintai_self_key', k); localStorage.setItem('kintai_self_tab', 'slip'); }, KEY);
    await page.reload(); await page.fill('#in-pin', '1357'); await page.click('#b-pin');
  }
  await page.waitForSelector('#prep-box', { state: 'visible', timeout: 10000 });
  if (o.on) await page.waitForSelector('#pn-in', { timeout: 10000 }); else await page.waitForTimeout(600);
  const s = await page.evaluate(() => ({
    tabs: [...document.querySelectorAll('.tab, .b-menu, #b-top-menu, #b-forget')].filter((x) => x.offsetParent).map((x) => x.id || x.textContent),
    panes: [...document.querySelectorAll('[id^="p-"]')].filter((x) => x.offsetParent && x.id !== 'p-menu').map((x) => x.id),
    scr: document.getElementById('scr').textContent, close: !!document.getElementById('b-close').offsetParent, text: document.getElementById('prep-box').textContent,
    wide: document.documentElement.scrollWidth - innerWidth, key: localStorage.getItem('kintai_self_key') }));
  t(name + ': 準備中の文が出る', /ただいま準備中です/.test(s.text) && /登録はできています/.test(s.text) && s.scr === '準備中', s);
  t(name + ': メニューのボタン・中身の画面は1つも見えない', !s.tabs.length && !s.panes.length, s);
  t(name + ': 中身の要求を送らない', ops.every((x) => ['redeem', 'pin', 'punch_state'].includes(x)), ops);
  t(name + ': 登録は残る・「閉じる」がある・横はみ出し0', s.key === KEY && s.close && s.wide <= 0, s);
  t(name + ': 打刻の箱は許した人だけ', (await page.isVisible('#punch-box')) === !!o.on);
  if (shots) await page.screenshot({ path: path.join(shots, 'prep-' + (o.enroll ? 'enroll' : o.on ? 'punch' : 'pin') + '.png') });
  if (o.on) {
    await page.click('#pn-in'); await page.waitForFunction(() => /で記録しました/.test(document.getElementById('punch-msg').textContent), null, { timeout: 10000 });
    t(name + ': 出勤を打刻できる', rows.length === 1 && rows[0].kind === 'in' && ops.every((x) => ['pin', 'punch_state', 'punch'].includes(x)), ops);
    t(name + ': 隠した「各種申請」を案内しない', !/各種申請/.test(await page.textContent('#punch-box')));
  }
  await page.click('#b-close');
  t(name + ': 閉じると暗証番号へ戻る', await page.isVisible('#v-pin') && !(await page.isVisible('#prep-box')));
  t(name + ': 外への通信・画面のエラー 0', !outside.length && !errors.length, [outside, errors]);
  await context.close();
}
await Promise.all([run('A 登録した直後', { enroll: true }), run('B 登録済みのスマホ', { dark: true }), run('C スマホで打刻がオンの人', { on: true })]);
await browser.close(); await srv.close();
console.log('自分の勤怠の準備中: 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
