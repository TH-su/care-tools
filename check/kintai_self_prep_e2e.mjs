/* check/kintai_self_prep_e2e.mjs — 自分の勤怠の「準備中」（登録してもメニューと中身を出さない・本人指示 2026-12-31）の通し試験
 * 本物の Chromium（iPhone の幅 390px）で、通信は全部横取りする（外へは出ない・架空の職員だけ）。
 *   A 登録した直後 … 準備中の文だけ・メニューのボタンは1つも見えない・中身の要求を1つも送らない
 *   B 登録済みのスマホ（前に給与明細で閉じた） … 同じ
 *   C 「スマホで打刻」がオンの人 … 準備中の文と、出勤・退勤だけが使える
 *   D メニューを出すと決めた人（受け口の view・統合 0294） … メニューとタイムカードが出る・有給の残りはどこにも出ず読みにも行かない・給与明細の勤怠の名前に「（分）」が無い
 *   E 打刻の様子を聞けない時 … 準備中のまま（出さない側に倒す）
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
    if (b.op === 'punch_state') r = { ok: true, on: !!o.on, state: rows.length ? 'in' : null, last_at: rows.length ? rows[0].at : null, today: rows, view: 'true' };   /* 真偽の true でない値では出さない */
    if (b.op === 'punch') { rows.push({ kind: b.kind, at: new Date().toISOString() }); r = { ok: true, ...rows[0], dup: false }; }
    if (o.dead && b.op === 'punch_state') return route.abort();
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
/* D: 登録中の3台と同じ形（メニューを出すと決めた人） */
async function runView(name, last, o = {}) {
  const ops = [], errors = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === srv.url) return route.continue();
    if (u.origin !== SB || u.pathname !== EP) { errors.push('外: ' + u.href); return route.abort(); }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
    const b = JSON.parse(route.request().postData() || '{}'); ops.push(b.op);
    let r = { ok: false, error: 'format' };
    if (b.op === 'pin') r = { ok: true, open: OPEN, name: '見本 一郎', until: null, req: !!o.req };
    if (o.slow && b.op === 'punch_state' && ops.filter((x) => x === 'punch_state').length === 1) await new Promise((x) => setTimeout(x, 6000));   /* 1回目だけ待ちきれない遅さ */
    if (b.op === 'leave') r = { ok: true, staff_id: 'm1', hire_date: null, profile: null, grants: [{ id: 'g1', staff_id: 'm1', grant_date: '2026-06-01', days: 10, kind: 'manual', created_at: '2026-06-01T00:00:00Z', voided_at: null }], uses: [], months: [], schedule: [] };
    if (b.op === 'requests') r = { ok: true, rows: [] };
    if (b.op === 'punch_state') r = { ok: true, on: false, state: null, last_at: null, today: [], view: true };
    if (b.op === 'notices' || b.op === 'announces') r = { ok: true, on: false, rows: [] };
    if (b.op === 'month') { const d = b.ym + '-01', p2 = (n) => (n < 10 ? '0' : '') + n; r = { ok: true, period: { from: d, to: b.ym + '-' + p2(new Date(Date.UTC(+b.ym.slice(0, 4), +b.ym.slice(5, 7), 0)).getUTCDate()), lead_from: d, close_day: 0 },
      staff: [{ staff_id: 'm1', name: '見本 一郎', display_name: '見本 一郎', office: 'facility', employment: null, active: true }], punches: [], days: [], month: null, settings: { config: {} }, leave_uses: [],
      schedule: [{ staff_id: 'm1', work_date: d, seq: 0, office: 'facility', start_at: d + 'T09:00:00+09:00', end_at: d + 'T18:00:00+09:00', break_min: 60, kind: 'work', symbol: '日', paid_min: 0 }] }; }
    if (b.op === 'payslips') r = { ok: true, months: [{ ym: '2025-11', pay_date: '2025-11-25', net: 200000 }] };
    if (b.op === 'payslip') r = { ok: true, slip: { ym: '2025-11', pay_date: '2025-11-25', gross: 240000, deduct: 40000, net: 200000, lines: [{ sec: 'pay', code: 'basic', name: '基本給', amount: 240000 }, { sec: 'att', code: 'workMin', name: '総労働（分）', qty: 9600 }, { sec: 'att', code: 'absentPartMin', name: '欠勤（分・休暇で埋まらない残り）', qty: 60 }] } };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r) });
  });
  const page = await context.newPage(); page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(srv.url + '/kintai-self.html');
  await page.evaluate(([k, l]) => { localStorage.setItem('kintai_self_key', k); localStorage.setItem('kintai_self_tab', l); }, [KEY, last]);
  await page.reload(); await page.fill('#in-pin', '1357'); await page.click('#b-pin');
  if (o.slow) t(name + ': 待つ間は「開いています…」と出る', await page.waitForFunction(() => /開いています/.test(document.getElementById('pin-msg').textContent), null, { timeout: 3000 }).then(() => true, () => false));
  await page.waitForSelector('#v-app', { state: 'visible', timeout: 10000 });
  if (o.slow) {
    await page.waitForSelector('#t-days', { state: 'visible', timeout: 15000 });
    t(name + ': 後から「出す人」と分かったら、その場でメニューに変わる', !(await page.isVisible('#prep-box')) && (await page.textContent('#scr')) === 'メニュー' && !errors.length, errors);
    await context.close(); return;
  }
  if (o.req) {
    await page.click('#t-req'); await page.click('#rk-leave'); await page.waitForSelector('#rq-lt', { state: 'visible' }); await page.waitForTimeout(500);
    t(name + ': 休暇申請でも有休の残りを出さない', ops.includes('leave') && !/残り/.test(await page.textContent('#rq-lv-remain')) && !(await page.isVisible('#t-leave')) && !errors.length, errors);
    await context.close(); return;
  }
  if (last === 'leave') {
    t(name + ': 前に休暇残数で閉じていても、メニューで開く', await page.isVisible('#p-menu') && !(await page.isVisible('#p-leave')) && (await page.textContent('#scr')) === 'メニュー');
    const tabs = await page.$$eval('#menu-nav .tab', (x) => x.filter((e) => e.offsetParent).map((e) => e.id));
    t(name + ': 準備中の文は無く、タイムカード・給与明細・番号の2つが出る（休暇残数・各種申請は出ない）', !(await page.isVisible('#prep-box')) && JSON.stringify(tabs) === JSON.stringify(['t-days', 't-slip', 't-pass', 't-mypin']), tabs);
    if (shots) await page.screenshot({ path: path.join(shots, 'prep-view-menu.png') });
    await page.click('#t-days');
  }
  await page.waitForFunction(() => document.querySelector('#days-list .day, #days-head .empty'), null, { timeout: 10000 });
  await page.waitForTimeout(500);
  t(name + ': タイムカードを見られる・有給の残りは出ず、読みにも行かない', await page.isVisible('#p-days') && ops.includes('month') && !ops.includes('leave') && !/有給の残り/.test(await page.textContent('#p-days')), ops);
  await page.click('#b-top-menu'); await page.click('#t-slip'); await page.click('.slip-row'); await page.waitForSelector('.slip-sec');
  const st = await page.textContent('#slip-box');
  t(name + ': 給与明細の勤怠の名前に「（分）」が無く、値は時間:分', /総労働160:00/.test(st) && /欠勤（休暇で埋まらない残り）1:00/.test(st) && !/（分/.test(st), st);
  if (shots) await page.screenshot({ path: path.join(shots, 'prep-view-slip.png'), fullPage: true });
  await page.click('#b-top-menu'); await page.click('#b-close');
  const left = await page.evaluate(() => Object.keys(localStorage).sort().join());
  t(name + ': 閉じると暗証番号へ戻る・端末に残す物は増えない', await page.isVisible('#v-pin') && left === 'kintai_self_key,kintai_self_tab', left);
  t(name + ': 打刻の様子は1回しか聞かない・外への通信と画面のエラー 0', ops.filter((x) => x === 'punch_state').length === 1 && !errors.length, [ops, errors]);
  await context.close();
}
await Promise.all([runView('D メニューを出す人', 'leave'), runView('D2 前にタイムカードで閉じた人', 'days'), runView('F 電波が遅い時', 'menu', { slow: true }), runView('G 各種申請も出す人', 'menu', { req: true }), run('E 打刻の様子を聞けない時', { dead: true }), run('A 登録した直後', { enroll: true }), run('B 登録済みのスマホ', { dark: true }), run('C スマホで打刻がオンの人', { on: true })]);
await browser.close(); await srv.close();
console.log('自分の勤怠の準備中: 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
