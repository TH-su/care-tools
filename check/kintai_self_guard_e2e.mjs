/* check/kintai_self_guard_e2e.mjs — 自分の勤怠（職員本人のスマホの画面・kintai-self.html）の守りの通し試験（2026-12-07 本人指示「kintai-self の守りを試験で固定」）
 *
 *   node check/kintai_self_guard_e2e.mjs
 *
 * 本物の Chromium（iPhone の幅 390px）で、通信は全部横取りする（外へは出ない・架空の職員と架空の金額だけ）。受け口 kintai-self は偽物。
 * 回数と時間で止めるのはデータベース（care-backend の試験 99ks-4・99kg-1）で、画面はその答えを見せるだけ。ここでは画面の側を固める:
 *   P. 暗証番号を続けて違えて止まった（locked）: 時刻を出し、開かず、中身を読みに行かない
 *   R. 端末の鍵を取り消した（nokey）: 給与明細を開いている最中なら、明細を画面から捨て、鍵を端末から消して登録の画面へ。
 *      次に開いた時も（給与明細のタブを覚えていても）、暗証番号の答えが nokey なら明細を読みに行かず登録からやり直し
 *   S. 退職・休止（inactive）: 暗証番号の時は開かず中身を読まない。給与明細を開いている最中なら、明細を捨てて暗証番号の画面へ（鍵は消さない）
 *   T. 給与明細を開いたまま2分さわらない: 明細を画面から捨て、画面の文字・端末（localStorage・sessionStorage・IndexedDB・Cache Storage）のどこにも金額が残らない。
 *      閉じた後に届いた明細の答えは描かない。隠れている間に2分を過ぎた時（タイマーが止まる端末）も、戻った時に閉じて捨てる
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer } from './lib.mjs';
import { openLeave } from './self-menu-open.mjs';

const repoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = loadPlaywright();
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const EP = '/functions/v1/kintai-self';
const KEY = 'b'.repeat(64), OPEN = 'c'.repeat(64);
const SID = 'kakuu-s1';
let ok = 0, ng = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

const pad = (n) => (n < 10 ? '0' : '') + n;
const jst = new Date(Date.now() + 9 * 3600000);
const YM = jst.getUTCFullYear() + '-' + pad(jst.getUTCMonth() + 1);
const lastDay = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
const MONTH = {
  ok: true, period: { from: YM + '-01', to: YM + '-' + pad(lastDay(YM)), lead_from: YM + '-01', close_day: 0 },
  staff: [{ staff_id: SID, name: '架空 本人', display_name: '表示 架空', office: 'facility', employment: null, active: true }],
  punches: [], schedule: [], days: [], month: null, settings: { config: {} }, leave_uses: [],
};
/* 金額は画面の他の数字とぶつからない架空の値（見つけたら残っているとわかる） */
const NET1 = 187654, NET2 = 176543, BASIC = 213579, HEALTH = 13579;
const AMOUNTS = ['187,654', '176,543', '213,579', '13,579', String(NET1), String(NET2), String(BASIC), String(HEALTH)];
const SLIP = { ym: '2027-04', pay_date: '2027-04-25', period: { from: '2027-03-16', to: '2027-04-15' }, company_name: '見本の会社', name: '表示 架空',
  gross: 227158, deduct: 39504, net: NET1,
  lines: [{ sec: 'pay', code: 'basic', name: '基本給', qty: null, amount: BASIC }, { sec: 'deduct', code: 'health', name: '健康保険', qty: null, amount: HEALTH }] };

/* 偽の受け口。st.mode で答えを変える（'ok'・'revoked'・'inactive'・'locked'） */
function fake() {
  const st = { bodies: [], outside: [], mode: 'ok', hold: null };
  st.handle = async (b) => {
    if (b.op === 'forget') return { ok: true };
    if (b.key !== KEY || st.mode === 'revoked') return { ok: false, error: 'nokey' };
    if (st.mode === 'inactive') return { ok: false, error: 'inactive' };
    if (b.op === 'punch_state') return { ok: true, on: false, state: null, last_at: null, today: [], view: true };   /* メニューを出すと決めた人（統合 0294） */
    if (b.op === 'pin') {
      if (st.mode === 'locked') return { ok: false, error: 'locked', until: new Date(Date.now() + 15 * 60000).toISOString() };
      return b.pin === '1357' ? { ok: true, open: OPEN, name: '表示 架空', until: new Date(Date.now() + 300000).toISOString() } : { ok: false, error: 'wrong', left: 1 };
    }
    if (b.open !== OPEN) return { ok: false, error: 'closed' };
    if (b.op === 'month') return MONTH;
    if (b.op === 'payslips') return { ok: true, months: [{ ym: '2027-04', pay_date: '2027-04-25', net: NET1 }, { ym: '2027-03', pay_date: '2027-03-25', net: NET2 }] };
    if (b.op === 'payslip') { if (st.hold) await st.hold; return b.ym === '2027-04' ? { ok: true, slip: SLIP } : { ok: false, error: 'notfound' }; }
    return { ok: false, error: 'format' };
  };
  return st;
}

const srv = await startServer(repoDir);
const browser = await chromium.launch();

async function openPage(st, tab) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === srv.url) return route.continue();
    if (u.origin === SB && u.pathname === EP) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const b = JSON.parse(route.request().postData() || '{}');
      st.bodies.push(b);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(await st.handle(b)) });
    }
    st.outside.push(u.origin + u.pathname);
    return route.abort();
  });
  await openLeave(context);   /* 有給の残りは今は誰にも出さない（LEAVE_OPEN・2026-12-31）。中の試験は続けたいので、試験の中だけで出す形にする */
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.goto(srv.url + '/kintai-self.html');
  await page.evaluate(([k, tb]) => { localStorage.setItem('kintai_self_key', k); localStorage.setItem('kintai_self_tab', tb); }, [KEY, tab || 'days']);
  await page.reload();
  await page.waitForSelector('#v-pin:not([hidden])', { timeout: 10000 });
  return { context, page, errors };
}
const vis = (page, sel) => page.isVisible(sel).catch(() => false);
/* 2026-12-09（freee勤怠管理Plus の型・本人指示）: 上のタブはメニューに変えた。今の画面の「メニューへ」を押してから、メニューのボタンを押す */
const goTab = async (page, x) => { if (!(await page.isVisible('#p-menu').catch(() => false))) await page.locator('.b-menu:visible').first().click(); await page.click('#t-' + x); };
/* 画面の文字と端末の置き場の全部を集め、架空の金額が1つでも残っているかを見る */
async function leftovers(page) {
  return page.evaluate(async (amounts) => {
    const ls = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
    const ss = {}; for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); ss[k] = sessionStorage.getItem(k); }
    let idb = []; try { idb = (await indexedDB.databases()).map((d) => d.name); } catch (e) { idb = ['?']; }
    let cs = []; try { cs = await caches.keys(); } catch (e) { cs = ['?']; }
    const text = document.body.innerText + '\n' + document.body.textContent + '\n' + Array.from(document.querySelectorAll('input,textarea')).map((x) => x.value).join('\n')
      + '\n' + document.title;
    const all = text + JSON.stringify(ls) + JSON.stringify(ss);
    return { found: amounts.filter((a) => all.includes(a)), lsKeys: Object.keys(ls).sort(), ss: Object.keys(ss), idb, cs, slip: document.getElementById('slip-box').textContent };
  }, AMOUNTS);
}
async function openSlip(page) {
  await page.fill('#in-pin', '1357'); await page.click('#b-pin');
  await page.waitForSelector('#v-app:not([hidden])', { timeout: 10000 });
  if ((await page.getAttribute('#t-slip', 'aria-current')) !== 'page') await goTab(page, 'slip');
  await page.waitForSelector('#slip-box .slip-row', { timeout: 10000 });
  await page.click('#slip-box .slip-row >> nth=0');
  await page.waitForSelector('#slip-box .slip-tot', { timeout: 10000 });
}

let context, page, errors;
try {
  say('— P. 暗証番号を続けて違えて止まった（locked） —');
  {
    const st = fake(); st.mode = 'locked';
    ({ context, page, errors } = await openPage(st, 'slip'));
    await page.fill('#in-pin', '1357'); await page.click('#b-pin');
    await page.waitForFunction(() => /しばらく開けません/.test(document.getElementById('pin-msg').textContent), null, { timeout: 10000 });
    await page.waitForTimeout(800);   // 少し遅れて読みに行く形も拾うため、数える前に待つ
    const m = await page.textContent('#pin-msg');
    t('P. 止まっている間は合う番号でも開かず、「しばらく開けません」と入れられる時刻を出す', /しばらく開けません/.test(m) && /\d{1,2}:\d{2} ごろから入れられます/.test(m) && !(await vis(page, '#v-app')), m);
    t('P. 止まっている間は中身（月・給与明細）を読みに行かない', st.bodies.every((b) => b.op === 'pin'), st.bodies.map((b) => b.op));
    t('P. 鍵は端末に残る（止めは時間で明ける）', (await page.evaluate(() => localStorage.getItem('kintai_self_key'))) === KEY);
    t('P. 画面のエラーなし・外への通信なし', errors.length === 0 && st.outside.length === 0, [errors, st.outside]);
    await context.close();
  }

  say('— R. 端末の鍵を取り消した（nokey） —');
  {
    const st = fake();
    ({ context, page, errors } = await openPage(st, 'slip'));
    await openSlip(page);
    t('R. 前提: 給与明細の1枚が出ている（架空の金額）', /187,654/.test(await page.textContent('#slip-box')));
    st.mode = 'revoked';   /* 管理者が取り消した */
    await page.click('#slip-box .btn');   /* 「← 明細の一覧へ」は手元の一覧を描くだけ（通信しない）。次に別の月分の明細を開くと受け口へ行く */
    await page.click('#slip-box .slip-row >> nth=1');
    await page.waitForSelector('#v-enroll:not([hidden])', { timeout: 10000 });
    const lo = await leftovers(page);
    t('R. 開いている最中に取り消すと、登録の画面へ戻り「登録し直して」と出す', /登録し直して/.test(await page.textContent('#enroll-msg')));
    t('R. 給与明細を画面から捨て、金額が画面にも端末にも残らない', lo.slip === '' && lo.found.length === 0, lo);
    t('R. 鍵を端末から消す（残るのはタブの印だけ）', JSON.stringify(lo.lsKeys) === JSON.stringify(['kintai_self_tab']), lo.lsKeys);
    t('R. 画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }
  {
    /* 次に開いた時: 給与明細のタブを覚えた端末で、取り消し済みの鍵 */
    const st = fake(); st.mode = 'revoked';
    ({ context, page, errors } = await openPage(st, 'slip'));
    t('R2. 開いた時（暗証番号の前）は何も読みに行かない', st.bodies.length === 0, st.bodies.map((b) => b.op));
    await page.fill('#in-pin', '1357'); await page.click('#b-pin');
    await page.waitForSelector('#v-enroll:not([hidden])', { timeout: 10000 });
    await page.waitForTimeout(500);
    const lo = await leftovers(page);
    t('R2. 暗証番号の答えが nokey なら、給与明細を読みに行かずに登録の画面へ', JSON.stringify(st.bodies.map((b) => b.op)) === '["pin"]' && !(await vis(page, '#v-app')), st.bodies.map((b) => b.op));
    t('R2. 鍵を消し、金額は出ない', JSON.stringify(lo.lsKeys) === JSON.stringify(['kintai_self_tab']) && lo.found.length === 0 && lo.slip === '', lo);
    t('R2. 画面のエラーなし・外への通信なし', errors.length === 0 && st.outside.length === 0, [errors, st.outside]);
    await context.close();
  }

  say('— S. 退職・休止（inactive） —');
  {
    const st = fake(); st.mode = 'inactive';
    ({ context, page, errors } = await openPage(st, 'slip'));
    await page.fill('#in-pin', '1357'); await page.click('#b-pin');
    await page.waitForFunction(() => /開けません/.test(document.getElementById('pin-msg').textContent), null, { timeout: 10000 });
    await page.waitForTimeout(800);   // 少し遅れて読みに行く形も拾うため、数える前に待つ
    t('S. 暗証番号の時に inactive なら開かず「開けません」と出す', !(await vis(page, '#v-app')) && /事務所に知らせて/.test(await page.textContent('#pin-msg')));
    t('S. 中身（月・給与明細）を読みに行かない・鍵は消さない', st.bodies.every((b) => b.op === 'pin') && (await page.evaluate(() => localStorage.getItem('kintai_self_key'))) === KEY);
    t('S. 画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }
  {
    const st = fake();
    ({ context, page, errors } = await openPage(st, 'slip'));
    await openSlip(page);
    st.mode = 'inactive';   /* 開いている最中に休止・退職になった */
    await page.click('#slip-box .btn');
    await page.click('#slip-box .slip-row >> nth=1');
    await page.waitForFunction(() => !document.getElementById('v-pin').hidden, null, { timeout: 10000 });
    const lo = await leftovers(page);
    t('S2. 給与明細を開いている最中に inactive になると、暗証番号の画面へ戻り「開けません」と出す', /開けません/.test(await page.textContent('#pin-msg')) && !(await vis(page, '#v-app')));
    t('S2. 給与明細を画面から捨て、金額が画面にも端末にも残らない・鍵は残す（休止が明ければ使える）', lo.slip === '' && lo.found.length === 0
      && JSON.stringify(lo.lsKeys) === JSON.stringify(['kintai_self_key', 'kintai_self_tab']), lo);
    t('S2. 画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }

  say('— T. 給与明細を開いたまま2分さわらない —');
  {
    const st = fake();
    ({ context, page, errors } = await openPage(st, 'slip'));
    await page.clock.install();
    await openSlip(page);
    t('T. 前提: 給与明細の1枚が出ている', /187,654/.test(await page.textContent('#slip-box')));
    await page.clock.fastForward(110000);
    t('T. 2分より前（110秒）は開いたまま', await vis(page, '#v-app') && /187,654/.test(await page.textContent('#slip-box')));
    await page.clock.fastForward(11000);
    await page.waitForSelector('#v-pin:not([hidden])', { timeout: 5000 }).catch(() => {});
    const lo = await leftovers(page);
    t('T. 2分で暗証番号の画面へ戻り「2分間さわらなかったため閉じました」と出す', await vis(page, '#v-pin') && /2分間/.test(await page.textContent('#pin-msg')));
    t('T. 給与明細の箱は空・画面の文字にも入力欄にも題にも金額が無い', lo.slip === '' && lo.found.length === 0, lo);
    t('T. 端末に残るのは鍵とタブの印だけ（sessionStorage・IndexedDB・Cache Storage も空）',
      JSON.stringify(lo.lsKeys) === JSON.stringify(['kintai_self_key', 'kintai_self_tab']) && lo.ss.length === 0 && lo.idb.length === 0 && lo.cs.length === 0, lo);
    const n = st.bodies.length;
    await page.clock.fastForward(60000);
    t('T. 閉じた後は裏で読み直さない（通信が増えない）', st.bodies.length === n, st.bodies.slice(n).map((b) => b.op));
    t('T. 画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }
  {
    /* 明細の答えが遅れて、届く前に2分で閉じた */
    const st = fake();
    ({ context, page, errors } = await openPage(st, 'slip'));
    await page.clock.install();
    await page.fill('#in-pin', '1357'); await page.click('#b-pin');
    await page.waitForSelector('#slip-box .slip-row', { timeout: 10000 });
    let release; st.hold = new Promise((r) => { release = r; });
    await page.click('#slip-box .slip-row >> nth=0');
    await page.waitForFunction(() => /読んでいます/.test(document.getElementById('slip-box').textContent), null, { timeout: 5000 });
    await page.clock.fastForward(121000);
    await page.waitForSelector('#v-pin:not([hidden])', { timeout: 5000 }).catch(() => {});
    release();
    await page.waitForTimeout(800);
    const lo = await leftovers(page);
    t('T2. 閉じた後に届いた明細の答えは描かない（金額が出ない）', await vis(page, '#v-pin') && lo.slip === '' && lo.found.length === 0, lo);
    t('T2. 画面のエラーなし', errors.length === 0, errors);
    await context.close();
  }
  {
    /* 隠れている間にタイマーが止まる端末: 2分を過ぎてから戻った */
    const st = fake();
    ({ context, page, errors } = await openPage(st, 'slip'));
    await page.clock.install();
    await openSlip(page);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
    const now = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(now + 125000);   /* 時刻だけ進める（タイマーは動かさない＝止まっていた端末の形） */
    t('T3. 前提: タイマーが動いていない間は、まだ明細が画面にある', /187,654/.test(await page.textContent('#slip-box')));
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForSelector('#v-pin:not([hidden])', { timeout: 5000 }).catch(() => {});
    const lo = await leftovers(page);
    t('T3. 戻った時に閉じ「しばらく開いていなかったため閉じました」と出す', await vis(page, '#v-pin') && /しばらく開いていなかった/.test(await page.textContent('#pin-msg')));
    t('T3. 給与明細を画面から捨て、金額が画面にも端末にも残らない', lo.slip === '' && lo.found.length === 0
      && JSON.stringify(lo.lsKeys) === JSON.stringify(['kintai_self_key', 'kintai_self_tab']), lo);
    t('T3. 画面のエラーなし・外への通信なし', errors.length === 0 && st.outside.length === 0, [errors, st.outside]);
    await context.close();
  }
} finally {
  await browser.close();
  srv.close();
}
say('\n' + (ng ? '✗ 失敗 ' + ng + ' 件' : '✓ 全部合格') + '（' + ok + ' 件合格）');
process.exit(ng ? 1 : 0);
