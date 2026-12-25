/* check/patch_marks_e2e.mjs — 貼り薬カレンダーの「貼った印」・予定日を過ぎても印の無い方の帯・未実施の一覧の印刷と、
 * メニューの札（2026-12-12 本人指示・統合 0205）を本物の画面で通して確かめる。通信は全部偽物・架空の氏名だけ。
 *
 *   node check/patch_marks_e2e.mjs
 *
 * 守ること:
 *   1. 事務所PC: 帯に人数と氏名（居室つき）と印の無い日。名簿に無い方は人数だけ。印の欄に方ごとのボタン
 *   2. ［今日 貼った］を押すと patch_mark_put を1回呼び、読み直して描き直す。送れない時は知らせてボタンを戻す（端末に控えない）
 *   3. 現場の端末: 共有名簿を読まず、名簿の口（officeOnly）で読んだ氏名を姓だけで出す。氏名も印も端末に残さない
 *   4. ログインしていない・口が無い（0205 の前）時は欄も帯も出さず、呼ばない
 *   5. 未実施の一覧の印刷: 読み直してから刷る・紙は一覧だけ（カレンダーは隠れる）・刷った後はカレンダーの紙に戻る。読めない時は刷らない
 *   6. カレンダーの［印刷］の紙には一覧も帯も欄も出ない
 *  10. 前の日の「貼った」の印も7日前まで後から取り消せる（統合 0207 の doneDays）・押した後に「元に戻す」
 *   7. メニュー: 現場の端末にも事務所PCにも札「予定日を過ぎて印なしn人（m/d時点）」（氏名なし）。0人・口が無い・ログインしていない時は出さない
 */
import { startServer, loadPlaywright } from './lib.mjs';
import fs from 'node:fs';
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i > 0 ? process.argv[i + 1] : ''; })();

const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const ROSTER = { residents: [
  { masterId: 'r1', name: '甲山 一郎', room: '101', active: true },
  { masterId: 'r2', name: '乙川 二子', room: '102', active: true },
  { masterId: 'r3', name: '丙野 三子', room: '103', active: true }
] };
const LIST = { ok: true, ver: 1, today: '2026-12-12', rows: [
  { id: 'r1', tracked: true, miss: ['2026-12-10', '2026-12-11'], today: 'due' },
  { id: 'r2', tracked: true, miss: [], today: 'done' },
  { id: 'r3', tracked: false, miss: [], today: 'due' },
  { id: 'r9', tracked: true, miss: ['2026-12-11'], today: 'due' }
] };

const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

/* opts: role（端末の用途）・login（false でログインしていない）・acct（アカウントの役割）・list（patch_due_list の答え・'nofn' で口が無い）・
   putFail（印を送れない）・count（patch_due_count の答え）・fieldRoster（名簿の口の答え） */
async function open(page0, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route('**/su-backend.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(opts.flags || { supabase: {} }) }));
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  await ctx.addInitScript((o) => {
    localStorage.setItem('su_device_role', o.role || 'office');
    if (o.roster) localStorage.setItem('su_residents_common', JSON.stringify(o.roster));
    window.__calls = []; window.__printed = 0; window.__alerts = []; window.__printSheet = null;
    window.print = function () {
      window.__printed++;
      window.__printSheet = document.documentElement.classList.contains('pm-printing') ? (document.getElementById('pmSheet') || {}).textContent : 'calendar';
      window.__printCls = document.documentElement.className;
    };
    window.alert = function (m) { window.__alerts.push(String(m)); };
    window.confirm = function () { return true; };
    if (o.login === false) return;
    localStorage.setItem('sb-check-auth-token', '{}');
    let list = JSON.parse(JSON.stringify(o.list));
    const marks = Object.assign({}, o.marks || {});
    const hist = {}, mine = {};
    window.__setToday = (d) => { list.today = d; };
    const rpc = (fn, args) => {
      window.__calls.push(fn + (args ? ':' + JSON.stringify(args) : ''));
      if (o.list === 'nofn') return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
      if (fn === 'patch_due_list') return Promise.resolve({ data: JSON.parse(JSON.stringify(list)), error: null });
      if (fn === 'patch_names') {
        if (o.names === 'denied') return Promise.resolve({ data: null, error: { code: '42501', message: 'not allowed' } });
        if (o.names === 'nofn' || !o.names) return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } });
        const n = window.__namesCall = (window.__namesCall || 0) + 1;
        const rows = o.namesLater && n > 1 ? o.namesLater : o.names;
        return Promise.resolve({ data: { ok: true, ver: 1, rows: JSON.parse(JSON.stringify(rows)) }, error: null });
      }
      if (fn === 'res_mode_get') return Promise.resolve({ data: { ok: true, mode: 'live', stateRev: 1 }, error: null });
      if (fn === 'patch_due_count') return Promise.resolve(o.count === 'err' ? { data: null, error: { code: 'x' } } : { data: o.count, error: null });
      if (fn === 'patch_mark_put') {
        if (o.putFail) return Promise.reject(new Error('offline'));
        const row = list.rows.find((x) => x.id === args.p_id);
        const key = args.p_id + '|' + args.p_day, prev = marks[key] || null;
        /* サーバーと同じ日の範囲（統合 0212）: 今日から7日前まで。ちょうど8日前は、この画面で付けた印のすぐ後の戻し（1つ前の印・無ければ取り消し）だけ。
           「同じアカウント・昨日か今日」はまねない（それは SQL の試験 pr-1・pr-2 が確かめる） */
        const back = Math.round((Date.parse(list.today) - Date.parse(args.p_day)) / 864e5), h = hist[key] || (marks[key] ? [marks[key]] : []);
        const restore = h.length >= 2 ? h[h.length - 2] : 'undo';
        if (back < 0 || back > 8 || (back === 8 && !(mine[key] && args.p_state === restore))) {
          return Promise.resolve({ data: { ok: false, error: 'badday' }, error: null });
        }
        if ((prev || 'undo') !== args.p_state) { hist[key] = h.concat(args.p_state); mine[key] = true; }
        marks[key] = args.p_state === 'undo' ? undefined : args.p_state;
        if (row && args.p_state === 'done') { if (args.p_day === list.today) row.today = 'done'; row.miss = row.miss.filter((d) => d !== args.p_day); row.tracked = true; }
        if (row && args.p_state === 'undo' && row.stopDay === args.p_day) { row.today = 'due'; row.stopDay = null; }
        else if (row && args.p_state === 'undo' && args.p_day === list.today) row.today = 'due';
        if (row && args.p_state === 'stop') { row.today = 'stop'; row.stopDay = args.p_day; row.miss = row.miss.filter((d) => d < args.p_day); }
        /* 前の日の貼った日（doneDays・統合 0207）: 貼ると足し、取り消すと外して印なしに戻す */
        if (row && Array.isArray(row.doneDays) && args.p_day < list.today) {
          row.undoneDays = row.undoneDays || [];
          if (args.p_state === 'done' && !row.doneDays.includes(args.p_day)) { row.doneDays = row.doneDays.concat(args.p_day).sort(); row.undoneDays = row.undoneDays.filter((d) => d !== args.p_day); }
          /* サーバーと同じく、数え始めの日（いちばん早い貼った日）を取り消すと印なしには戻らず undoneDays にだけ出る。それ以外は印なしにも戻る */
          if (args.p_state === 'undo' && row.doneDays.includes(args.p_day)) {
            const first = row.doneDays[0] === args.p_day;
            row.doneDays = row.doneDays.filter((d) => d !== args.p_day);
            row.undoneDays = row.undoneDays.concat(args.p_day).sort();
            if (!first) row.miss = row.miss.concat(args.p_day).sort();
          }
        }
        return Promise.resolve({ data: { ok: true, written: true, today: list.today, prev }, error: null });
      }
      return Promise.resolve({ data: null, error: { code: 'x' } });
    };
    window.SUAuth = {
      STATUS: { OK: 'ok', ERROR: 'error' },
      check: () => Promise.resolve(o.authErr ? { status: 'error' } : { status: 'ok', email: 'staff01@example.com', label: '職員甲', role: o.acct || 'office' }),
      client: () => ({ rpc }),
      onChange: () => {}
    };
    if (o.fieldRoster) {
      window.SUResRead = { call: (body, gas, opt) => { window.__calls.push('roster:' + (opt && opt.officeOnly ? 'officeOnly' : '')); return Promise.resolve(o.fieldRoster); } };
    }
  }, Object.assign({ list: LIST }, opts));
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(srv.url + '/' + page0);
  await page.waitForTimeout(opts.wait || 900);
  return { ctx, page, errs };
}
const lsDump = (page) => page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });

/* 1・2 事務所PC */
{
  const { ctx, page, errs } = await open('patch-calendar.html', { roster: ROSTER });
  const band = await page.textContent('#pmBand');
  t('1a 帯に人数・居室・氏名・印の無い日', await page.isVisible('#pmBand') && band.includes('2人') && band.includes('101　甲山 一郎（12/10・12/11）') && band.includes('名簿で見つからない方 1人'), band);
  t('1b 帯に済んだ方・数え始め前の方は出ない', !band.includes('乙川') && !band.includes('丙野'));
  const rows = await page.$$eval('#pmList .pm-row', (a) => a.map((x) => x.textContent));
  t('1c 欄に名簿の並びで方ごとの行', rows.length === 4 && rows[0].startsWith('101') && rows[1].startsWith('102') && rows[2].includes('まだ数えていません') && rows[3].includes('名簿で見つからない方が 1人'), rows);
  t('1d 欄の見出しに人数', (await page.textContent('#pmSum')) === '今日まだ 2人・予定日を過ぎて印なし 2人');
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: SHOTS + '/patch_marks_office.png', clip: { x: 0, y: 0, width: 1280, height: 760 } }); }
  await page.click('#pmList .pm-row:first-child button:has-text("12/10 貼った")');
  await page.waitForTimeout(400);
  const calls = await page.evaluate(() => window.__calls);
  t('2a 押すと印を1回送って読み直す', calls.filter((c) => c.startsWith('patch_mark_put')).length === 1 && calls.includes('patch_mark_put:{"p_id":"r1","p_day":"2026-12-10","p_state":"done"}') && calls.filter((c) => c === 'patch_due_list').length === 2, calls);
  t('2b 描き直した（12/10 が消える）', (await page.textContent('#pmBand')).includes('（12/11）') && (await page.textContent('#pmMsg')).includes('12/10 の貼った印を残しました'));
  t('1e 例外なし', errs.length === 0, errs);
  await ctx.close();
}
{
  const { ctx, page } = await open('patch-calendar.html', { roster: ROSTER, putFail: true });
  const before = await lsDump(page);
  await page.click('#pmList .pm-row:first-child button:has-text("今日 貼った")');
  await page.waitForTimeout(400);
  t('2c 送れない時は知らせる（控えていないと言う）', (await page.textContent('#pmMsg')).includes('印を残せませんでした') && (await page.getAttribute('#pmMsg', 'class')).includes('ng'));
  t('2d ボタンが戻る', (await page.$$eval('#pmList button', (a) => a.filter((b) => b.disabled).length)) === 0);
  t('2e 端末に何も足さない', JSON.stringify(await lsDump(page)) === JSON.stringify(before));
  await ctx.close();
}

/* 3 現場の端末 */
{
  const fieldRoster = { roster: [{ id: 'r1', name: '甲山 一郎', room: '101', active: true }, { id: 'r2', name: '乙川 二子', room: '102', active: true }] };
  const { ctx, page, errs } = await open('patch-calendar.html', { role: 'field', acct: 'field', roster: ROSTER, fieldRoster });
  const band = await page.textContent('#pmBand');
  t('3a 現場は姓だけ（名は出さない）', band.includes('101　甲山（12/10・12/11）') && !band.includes('一郎'), band);
  t('3b 名簿の口を officeOnly で読んだ（共有名簿の3人目は出ない＝読んでいない）', (await page.evaluate(() => window.__calls)).includes('roster:officeOnly') && band.includes('名簿で見つからない方 1人'));
  const ls = await lsDump(page);
  t('3c 端末に氏名も印も残さない', !Object.keys(ls).some((k) => !['su_device_role', 'su_residents_common', 'sb-check-auth-token', 'su_facility_json_v1'].includes(k) && /甲山|r1|patch|pm/.test(k + ls[k])), Object.keys(ls));
  t('3d 例外なし', errs.length === 0, errs);
  t('3e 名簿の口で読めた時は氏名だけの口を呼ばない', !(await page.evaluate(() => window.__calls)).includes('patch_names'));
  await ctx.close();
}

/* 9 現場の端末に事務所・管理者のアカウントでログインした時（2026-12-12 本人指示）: 名簿の口は読まず、氏名だけの口（統合 0206）で氏名を付ける */
{
  const names = [{ id: 'r1', name: '甲山 一郎', room: '101' }, { id: 'r9', name: '丁原 九子', room: '109' }];
  for (const acct of ['office', 'admin']) {
    const { ctx, page, errs } = await open('patch-calendar.html', { role: 'field', acct, names });
    const band = await page.textContent('#pmBand');
    const calls = await page.evaluate(() => window.__calls);
    t('9a ' + acct + ': 姓だけで氏名が出る', band.includes('101　甲山（12/10・12/11）') && band.includes('109　丁原（12/11）') && !band.includes('一郎') && !band.includes('名簿で見つからない'), band);
    t('9b ' + acct + ': 氏名だけの口を呼び、名簿の口・1人ずつの口は呼ばない', calls.includes('patch_names') && !calls.some((c) => /^res_/.test(c)), calls);
    t('9c ' + acct + ': 印を付けるボタンが出る', await page.isVisible('#pmList .pm-row:has-text("甲山") button:has-text("今日 貼った")'));
    if (acct === 'office') {
      await page.click('#pmList .pm-row:has-text("甲山") button:has-text("今日 貼った")');
      await page.waitForTimeout(600);
      t('9d office: 押すと印を送る', (await page.evaluate(() => window.__calls)).includes('patch_mark_put:{"p_id":"r1","p_day":"2026-12-12","p_state":"done"}'));
    }
    const ls = await lsDump(page);
    t('9e ' + acct + ': 端末に氏名を残さない', !Object.values(ls).some((v) => /甲山|丁原/.test(v)), Object.keys(ls));
    t('9f ' + acct + ': 例外なし', errs.length === 0, errs);
    await ctx.close();
  }
  const { ctx, page, errs } = await open('patch-calendar.html', { role: 'field', acct: 'office', names: 'nofn' });
  const band = await page.textContent('#pmBand');
  t('9g 口が無い時は今までどおり人数だけ', band.includes('名簿で見つからない方 2人') && !band.includes('甲山'), band);
  t('9h 口が無い時も例外なし', errs.length === 0, errs);
  await ctx.close();
}
{
  /* 入居者マスタを切り替えた後の施設（master_live 入）でも、現場の端末の事務所のアカウントは名簿の口（事務所向けの全項目）を読まない */
  const names = [{ id: 'r1', name: '甲山 一郎', room: '101' }];
  const { ctx, page, errs } = await open('patch-calendar.html', { role: 'field', acct: 'office', names, flags: { supabase: { master_live: true } }, wait: 1500 });
  const calls = await page.evaluate(() => window.__calls);
  t('9i 切り替えた後の施設でも名簿の口・1人ずつの口は呼ばない', calls.includes('patch_names') && !calls.some((c) => /^res_(roster|get|family)/.test(c)), calls);
  t('9j 例外なし', errs.length === 0, errs);
  await ctx.close();
}
{
  const { ctx, page, errs } = await open('patch-calendar.html', { role: 'field', acct: 'office', names: 'denied' });
  const band = await page.textContent('#pmBand');
  t('9k 断られた時は人数だけ・例外なし', band.includes('名簿で見つからない方 2人') && errs.length === 0, band);
  await ctx.close();
}
{
  /* 開いたまま新しく設定した方（2回目の読み直しで初めて氏名の口に出る方）も、読み直すと氏名が付く */
  const names = [{ id: 'r1', name: '甲山 一郎', room: '101' }];
  const namesLater = [{ id: 'r1', name: '甲山 一郎', room: '101' }, { id: 'r9', name: '丁原 九子', room: '109' }];
  const { ctx, page } = await open('patch-calendar.html', { role: 'field', acct: 'office', names, namesLater });
  const b1 = await page.textContent('#pmBand');
  await page.evaluate(() => window.PatchMarks.refresh());
  await page.waitForTimeout(600);
  const b2 = await page.textContent('#pmBand');
  t('9l 氏名だけの口は控えに置かず、読み直すと新しい方にも氏名が付く', b1.includes('名簿で見つからない方 1人') && b2.includes('109　丁原（12/11）') && !b2.includes('名簿で見つからない'), [b1, b2]);
  await ctx.close();
}

/* 4 出さない時 */
{
  const { ctx, page } = await open('patch-calendar.html', { roster: ROSTER, login: false });
  t('4a ログインしていない: 欄も帯も出さない', !(await page.isVisible('#pmBox')) && !(await page.isVisible('#pmBand')));
  await ctx.close();
}
{
  const { ctx, page, errs } = await open('patch-calendar.html', { roster: ROSTER, list: 'nofn' });
  t('4b 口が無い: 欄も帯も出さない・カレンダーは描ける', !(await page.isVisible('#pmBox')) && (await page.$$eval('#weeks .cell', (a) => a.length)) > 27 && errs.length === 0, errs);
  await ctx.close();
}

/* 5・6 印刷 */
{
  const { ctx, page } = await open('patch-calendar.html', { roster: ROSTER });
  await page.click('#pmPrintBtn');
  await page.waitForTimeout(800);
  const sh = await page.evaluate(() => window.__printSheet);
  t('5a 一覧の紙を刷った（今日まだ・印の無い日・名簿に無い方は人数）', await page.evaluate(() => window.__printed) === 1 && sh.includes('未実施の一覧') && sh.includes('甲山 一郎') && sh.includes('12/10・12/11') && sh.includes('名簿で見つからない方 1人'), sh);
  t('5b 刷る前に読み直した', (await page.evaluate(() => window.__calls)).filter((c) => c === 'patch_due_list').length === 2);
  await page.evaluate(() => document.documentElement.classList.add('pm-printing'));
  await page.emulateMedia({ media: 'print' });
  t('5c 一覧の紙の時はカレンダーを隠す', !(await page.isVisible('#sheet')) && await page.isVisible('#pmSheet'));
  await page.evaluate(() => document.documentElement.classList.remove('pm-printing'));
  t('6a カレンダーの紙には一覧・帯・欄が出ない', await page.isVisible('#sheet') && !(await page.isVisible('#pmSheet')) && !(await page.isVisible('#pmBand')) && !(await page.isVisible('#pmBox')));
  await page.emulateMedia({ media: 'screen' });
  t('5d 画面では一覧の紙は出ない', !(await page.isVisible('#pmSheet')));
  await ctx.close();
}
{
  const { ctx, page } = await open('patch-calendar.html', { roster: ROSTER });
  await page.evaluate(() => { const o = window.SUAuth.client; window.SUAuth.client = () => ({ rpc: () => Promise.reject(new Error('offline')) }); });
  await page.click('#pmPrintBtn');
  await page.waitForTimeout(600);
  t('5e 読み直せない時は刷らずに知らせる', await page.evaluate(() => window.__printed) === 0 && (await page.textContent('#pmMsg')).includes('印刷を止めました'));
  await ctx.close();
}

/* 8 点検の指摘の直し（2026-12-12）: 過去の日からやめる・やめた印の取り消し・押した直後の取り消し・通信の失敗・刷る時の止めの印 */
{
  const { ctx, page, errs } = await open('patch-calendar.html', { roster: ROSTER });
  await page.click('#pmList .pm-row:first-child button:has-text("12/10 から貼るのをやめた")');
  await page.waitForTimeout(400);
  t('8a 印の無い最初の日から「やめた」を付けられる', (await page.evaluate(() => window.__calls)).includes('patch_mark_put:{"p_id":"r1","p_day":"2026-12-10","p_state":"stop"}')
    && (await page.textContent('#pmMsg')).includes('12/10 から貼るのをやめた印を残しました'));
  t('8b やめた方の行に「m/d のやめた印を取り消す」', await page.isVisible('#pmList .pm-row:first-child button:has-text("12/10 のやめた印を取り消す")'));
  await page.click('#pmMsg button:has-text("取り消す")');
  await page.waitForTimeout(400);
  t('8c 押した直後の「取り消す」で同じ日の印を取り消す', (await page.evaluate(() => window.__calls)).includes('patch_mark_put:{"p_id":"r1","p_day":"2026-12-10","p_state":"undo"}')
    && (await page.textContent('#pmMsg')).includes('12/10 の印を取り消しました') && !(await page.isVisible('#pmMsg button')));
  t('8d 例外なし', errs.length === 0, errs);
  await ctx.close();
}
{
  const { ctx, page } = await open('patch-calendar.html', { roster: ROSTER, authErr: true });
  const band = await page.textContent('#pmBand');
  t('8e ログインの確かめが通信で失敗: 帯で知らせて読み直せる（ログインしてとは言わない）', await page.isVisible('#pmBand') && band.includes('貼った印を読めませんでした') && !band.includes('ログイン')
    && await page.isVisible('#pmBand button:has-text("読み直す")') && !(await page.isVisible('#pmBox')), band);
  await ctx.close();
}
{
  const fieldRoster = { roster: [{ id: 'r1', name: '甲山 一郎', room: '101', active: true }] };
  const { ctx, page } = await open('patch-calendar.html', { role: 'field', acct: 'field', roster: ROSTER, fieldRoster });
  await page.evaluate(() => { document.documentElement.classList.add('pc-fieldstop'); });
  await page.click('#pmPrintBtn');
  await page.waitForTimeout(800);
  const cls = await page.evaluate(() => window.__printCls || '');
  t('8f 現場の端末で刷る時は印刷の止めの印を外して一覧を刷る', await page.evaluate(() => window.__printed) === 1 && cls.includes('pm-printing') && !cls.includes('pc-fieldstop'), cls);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  t('8g 刷った後は一覧の印を外す', !(await page.evaluate(() => document.documentElement.classList.contains('pm-printing'))));
  await ctx.close();
}

{
  const list = JSON.parse(JSON.stringify(LIST));
  list.rows[1] = { id: 'r2', tracked: true, miss: [], today: 'stop', stopDay: '2026-12-12' };
  const { ctx, page } = await open('patch-calendar.html', { roster: ROSTER, list, marks: { 'r2|2026-12-12': 'stop' } });
  await page.click('#pmList .pm-row:nth-child(2) button:has-text("今日 貼った（また数える）")');
  await page.waitForTimeout(400);
  await page.click('#pmMsg button:has-text("取り消す")');
  await page.waitForTimeout(400);
  const calls = (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('patch_mark_put'));
  t('8h 押した直後の「取り消す」はその日にもともとあった印（やめた）へ戻す', calls.length === 2 && calls[1] === 'patch_mark_put:{"p_id":"r2","p_day":"2026-12-12","p_state":"stop"}'
    && (await page.textContent('#pmMsg')).includes('前の印に戻しました'), calls);
  await ctx.close();
}
{
  const { ctx, page } = await open('patch-calendar.html', { roster: ROSTER });
  t('8i 今日すでに貼った方には「やめた」を出さない', !(await page.isVisible('#pmList .pm-row:nth-child(2) button:has-text("貼るのをやめた")'))
    && await page.isVisible('#pmList .pm-row:nth-child(2) button:has-text("今日の印を取り消す")'));
  await ctx.close();
}

/* 7 メニュー */
for (const [role, acct] of [['field', 'field'], ['office', 'office']]) {
  const { ctx, page, errs } = await open('index.html', { role, acct, count: { ok: true, ver: 1, today: '2026-12-12', late: 2, todo: 1 }, wait: 1500 });
  const b = await page.$$eval('a.tile[href="patch-calendar.html"] .pdue', (a) => a.map((x) => x.textContent));
  t('7a ' + role + ': 札は人数と日付だけ', b.length >= 1 && b.every((x) => x === '予定日を過ぎて印なし2人（12/12時点）'), b);
  t('7b ' + role + ': 一覧の口は呼ばない', !(await page.evaluate(() => window.__calls)).some((c) => /patch_due_list|patch_mark_put/.test(c)));
  t('7c ' + role + ': 例外なし', errs.length === 0, errs);
  await ctx.close();
}
for (const [nm, o] of [['0人', { count: { ok: true, ver: 1, today: '2026-12-12', late: 0, todo: 4 } }], ['口が無い', { list: 'nofn' }], ['読めない', { count: 'err' }], ['ログインしていない', { login: false }]]) {
  const { ctx, page } = await open('index.html', Object.assign({ wait: 1500 }, o));
  t('7d ' + nm + ': 札を出さない', (await page.$$('a.tile .pdue')).length === 0);
  await ctx.close();
}

{
  /* 10. 前の日の「貼った」の印も後から取り消せる（統合 0207 の doneDays・本人指示 2026-12-12） */
  const list = JSON.parse(JSON.stringify(LIST));
  list.rows[1].doneDays = ['2026-12-09', '2026-12-11'];
  const { ctx, page, errs } = await open('patch-calendar.html', { roster: ROSTER, list, marks: { 'r2|2026-12-11': 'done', 'r2|2026-12-09': 'done' } });
  const row2 = '#pmList .pm-row:nth-child(2)';
  t('10a 前の日の貼った日に取り消しのボタンが出る（読み上げは日付つき）', await page.isVisible(row2 + ' .pm-past button[aria-label="12/11 の貼った印を取り消す"]')
    && await page.isVisible(row2 + ' .pm-past button[aria-label="12/9 の貼った印を取り消す"]'));
  t('10b 前の日の貼った日の無い方には出ない', (await page.$$('#pmList .pm-row:first-child .pm-past')).length === 0);
  await page.click(row2 + ' .pm-past button[aria-label="12/11 の貼った印を取り消す"]');
  await page.waitForTimeout(500);
  let calls = (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('patch_mark_put'));
  const msg = await page.textContent('#pmMsg');
  t('10c 押すとその日の印を取り消す（1回だけ送る）', calls.length === 1 && calls[0] === 'patch_mark_put:{"p_id":"r2","p_day":"2026-12-11","p_state":"undo"}', calls);
  t('10d 取り消した日が印なしに戻り、ボタンが消える', msg.includes('12/11 の印を取り消しました。') && (await page.textContent(row2)).includes('印の無い日：12/11')
    && !(await page.isVisible(row2 + ' .pm-past button[aria-label="12/11 の貼った印を取り消す"]')), msg);
  await page.click('#pmMsg button:has-text("元に戻す")');
  await page.waitForTimeout(500);
  calls = (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('patch_mark_put'));
  t('10e 押し間違いは「元に戻す」で取り消す前の印（貼った）へ戻す', calls.length === 2 && calls[1] === 'patch_mark_put:{"p_id":"r2","p_day":"2026-12-11","p_state":"done"}'
    && (await page.textContent('#pmMsg')).includes('12/11 の印を元に戻しました。') && (await page.$$('#pmMsg button')).length === 0, calls);
  /* 数え始めの日（12/9）を取り消すと印なしには出ないが、［12/9 貼った］で付け直せる */
  await page.click(row2 + ' .pm-past button[aria-label="12/9 の貼った印を取り消す"]');
  await page.waitForTimeout(500);
  const txt9 = await page.textContent(row2);
  t('10h 数え始めの日を取り消しても［m/d 貼った］で付け直せる', !txt9.includes('印の無い日：12/9') && await page.isVisible(row2 + ' button:has-text("12/9 貼った")'), txt9);
  await page.waitForTimeout(100);
  await page.evaluate(() => window.PatchMarks.refresh());
  await page.waitForTimeout(500);
  await page.click(row2 + ' button:has-text("12/9 貼った")');
  await page.waitForTimeout(500);
  calls = (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('patch_mark_put'));
  t('10i 付け直すと貼った印を送る', calls[calls.length - 1] === 'patch_mark_put:{"p_id":"r2","p_day":"2026-12-09","p_state":"done"}', calls);
  t('10f 例外なし', errs.length === 0, errs);
  await ctx.close();
}
{
  /* 11. 7日前の日の印を付けた・取り消した直後に日付が変わっても、「取り消す」「元に戻す」が通る（統合 0212・本人指示 2026-12-13） */
  const list = JSON.parse(JSON.stringify(LIST));
  list.rows[0].miss = ['2026-12-05', '2026-12-10', '2026-12-11'];
  list.rows[1].doneDays = ['2026-12-05'];
  const { ctx, page, errs } = await open('patch-calendar.html', { roster: ROSTER, list, marks: { 'r2|2026-12-05': 'done' } });
  const row1 = '#pmList .pm-row:nth-child(1)', row2 = '#pmList .pm-row:nth-child(2)';
  const puts = async () => (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('patch_mark_put'));
  /* 元に戻す: 12/5 の貼った印を取り消した後に日付が 12/13 に変わる */
  await page.click(row2 + ' .pm-past button[aria-label="12/5 の貼った印を取り消す"]');
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__setToday('2026-12-13'));
  await page.click('#pmMsg button:has-text("元に戻す")');
  await page.waitForTimeout(500);
  let calls = await puts();
  t('11a 日付が変わった後の「元に戻す」が通る', calls[calls.length - 1] === 'patch_mark_put:{"p_id":"r2","p_day":"2026-12-05","p_state":"done"}'
    && (await page.textContent('#pmMsg')).includes('12/5 の印を元に戻しました。'), [calls, await page.textContent('#pmMsg')]);
  t('11a2 例外なし', errs.length === 0, errs);
  await ctx.close();
}
{
  const list = JSON.parse(JSON.stringify(LIST));
  list.rows[0].miss = ['2026-12-05', '2026-12-10', '2026-12-11'];
  const { ctx, page, errs } = await open('patch-calendar.html', { roster: ROSTER, list });
  const row1 = '#pmList .pm-row:nth-child(1)';
  const puts = async () => (await page.evaluate(() => window.__calls)).filter((c) => c.startsWith('patch_mark_put'));
  /* 取り消す: 12/5 に貼った印を付けた後に日付が 12/13 に変わる */
  await page.click(row1 + ' button:has-text("12/5 貼った")');
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__setToday('2026-12-13'));
  await page.click('#pmMsg button:has-text("取り消す")');
  await page.waitForTimeout(500);
  let calls = await puts();
  t('11b 日付が変わった後の「取り消す」が通る', calls[calls.length - 1] === 'patch_mark_put:{"p_id":"r1","p_day":"2026-12-05","p_state":"undo"}'
    && (await page.textContent('#pmMsg')).includes('12/5 の印を取り消しました。'), [calls, await page.textContent('#pmMsg')]);
  t('11c 例外なし', errs.length === 0, errs);
  await ctx.close();
}
{
  /* 0207 の前の口（doneDays が無い）では前の日の取り消しを出さない */
  const { ctx, page } = await open('patch-calendar.html', { roster: ROSTER });
  t('10g doneDays が無い時は出さない', (await page.$$('#pmList .pm-past')).length === 0 && await page.isVisible('#pmList'));
  await ctx.close();
}

await browser.close();
srv.close();
console.log(`\n${pass} 件合格 / ${fail} 件失敗`);
process.exit(fail ? 1 : 0);
