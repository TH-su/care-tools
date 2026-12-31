/* check/kintai_ext_e2e.mjs — 自分の勤怠の「予定と打刻（外の支援）」（kintai-self-ext.js・統合 0289・2026-12-31 本人指示）の通し試験
 *
 *   node check/kintai_ext_e2e.mjs [--shots <保存先>]
 *
 * 本物の Chromium で、通信は全部横取りする（外へは出ない・架空の職員と架空の利用者だけ）。受け口とデータベースは偽物（メモリの中）。
 *   A. 担当の無い人・古い受け口: メニューに出さない・ほかのメニューはそのまま
 *   B. 担当のある人: 「打刻できる予定」に終わった予定だけが出る・「打刻」を1回押すと送る（時刻も職員も送らない）・枠が打刻済みになる
 *   C. 枠を押すと内容（区分と支援の内容）が開く・まだ終わっていない予定は押せず理由が出る・Esc で閉じる
 *   D. 窓から日時・内容を変える（その日のその予定だけ）・変更ありの札
 *   E. 長押しで枠を動かすと、動かした先の時刻を入れた確かめの窓が開く（すぐには送らない）
 *   F. 中止・元へ戻す・予定に無い支援を足す（同じ印）・打刻の時間を直す・打刻を取り消す
 *   G. 応答だけ落ちた時は同じ中身で送り直して1件
 *   H. 3日・7日の表示・横にはみ出さない・押す所は 44px 以上・閉じると捨てる・端末に残るのは鍵とタブの印だけ
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import { openLeave } from './self-menu-open.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const { chromium } = loadPlaywright();
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co', EP = '/functions/v1/kintai-self';
const KEY = 'b'.repeat(64), OPEN = 'c'.repeat(64);
let ok = 0, ng = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 600) : '')); } }
const shot = async (page, name, full = true) => { if (shots) await page.screenshot({ path: path.join(shots, 'self-ext-' + name + '.png'), fullPage: full }); };
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const TODAY = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), YD = addDays(TODAY, -1), TM = addDays(TODAY, 1);

/* 偽の受け口（データベースの決まりの要点だけを真似る・今は 12:00） */
function fake(opts = {}) {
  const st = { on: true, old: false, now: 720, bodies: [], outside: [], rows: [], seq: 0, cids: {}, drop: 0, ...opts };
  st.res = [{ id: 'r1', name: '見本', on: true }, { id: 'r2', name: '架空 花', on: true }, { id: 'r3', name: '架空 太', on: true }];
  st.plan = [
    { res: 'r1', ev: 'y1', pd: YD, s: 960, e: 1020, cat: '生活２', detail: '掃除・洗濯' },
    { res: 'r1', ev: 'e1', pd: TODAY, s: 540, e: 600, cat: '生活３', detail: '調理・買い物' },
    { res: 'r2', ev: 'e2', pd: TODAY, s: 600, e: 630, cat: '身体１', detail: '服薬の確かめ' },
    { res: 'r3', ev: 'e3', pd: TODAY, s: 840, e: 900, cat: '身体１生活１', detail: '入浴の見守り・掃除' },
    { res: 'r2', ev: 'f1', pd: TM, s: 570, e: 630, cat: '生活３', detail: '調理' },
  ];
  const planRow = (p) => ({ id: null, res: p.res, ev: p.ev, pd: p.pd, d: p.pd, s: p.s, e: p.e, cat: p.cat, detail: p.detail, st: 'plan', mv: false, ps: p.s, pe: p.e, pcat: p.cat, pdt: p.detail, why: null, rev: 0, lk: false });
  const live = () => st.rows.filter((r) => !r.gone);
  const take = (b) => {
    if (b.id) return live().find((r) => r.id === b.id) || null;
    let r = live().find((x) => x.res === b.res && x.ev === b.ev && x.pd === b.pd);
    if (r) return r;
    const p = st.plan.find((x) => x.res === b.res && x.ev === b.ev && x.pd === b.pd);
    if (!p) return null;
    r = { ...planRow(p), id: '00000000-0000-4000-8000-' + String(++st.seq).padStart(12, '0') }; st.rows.push(r); return r;
  };
  const why = (r) => (r.d > TODAY ? 'future' : r.d === TODAY && r.e > st.now ? 'notyet' : null);
  const out = (r) => { const o = { ...r }; delete o.gone; return o; };
  st.handle = (b) => {
    if (b.op === 'pin') return { ok: true, open: OPEN, name: '架空 外回り', until: null, req: false };
    if (b.op === 'notices' || b.op === 'announces') return { ok: true, on: false, rows: [] };
    if (b.op === 'extra_info') return { ok: true, on: false, items: [], rows: [] };
    if (b.op === 'visits') return { ok: true, on: false, ym: null, rows: [], open: null };
    if (b.op === 'punch_state') return { ok: true, on: false, state: null, last_at: null, today: [], view: true };
    if (!/^ext_/.test(b.op) || st.old) return { ok: false, error: 'format' };
    if (b.key !== KEY || b.open !== OPEN) return { ok: false, error: 'nokey' };
    if (b.op === 'ext_cal') {
      if (!st.on) return { ok: true, on: false, res: [], slots: [] };
      const from = b.from || TODAY, to = addDays(from, (b.days || 7) - 1);
      const slots = live().filter((r) => r.d >= from && r.d <= to).map(out)
        .concat(st.plan.filter((p) => p.pd >= from && p.pd <= to && !live().some((r) => r.res === p.res && r.ev === p.ev && r.pd === p.pd)).map(planRow));
      return { ok: true, on: true, from, to, today: TODAY, now_min: st.now, res: st.res, slots };
    }
    if (!st.on) return { ok: false, error: 'noperm' };
    if (b.op === 'ext_add') {
      if (st.cids[b.client_id]) return { ok: true, row: out(st.cids[b.client_id]), dup: true };
      const r = { id: '00000000-0000-4000-8000-' + String(++st.seq).padStart(12, '0'), res: b.res, ev: null, pd: null, d: b.date, s: b.start_min, e: b.end_min, cat: b.cat, detail: b.detail,
        st: 'plan', mv: true, ps: null, pe: null, pcat: null, pdt: null, why: b.reason, rev: 0, lk: false };
      st.rows.push(r); st.cids[b.client_id] = r; return { ok: true, row: out(r), dup: false };
    }
    const r = take(b);
    if (!r) return { ok: false, error: 'notfound' };
    if (b.op === 'ext_done') {
      if (r.st === 'done') return { ok: true, row: out(r), dup: true };
      if (r.st === 'skip') return { ok: false, error: 'skipped' };
      if (why(r)) return { ok: false, error: why(r) };
      r.st = 'done'; r.rev++; return { ok: true, row: out(r), dup: false };
    }
    if (b.op === 'ext_move') {
      if (r.st === 'done') return { ok: false, error: 'done' };
      if (b.rev != null && b.rev !== r.rev) return { ok: false, error: 'conflict', row: out(r) };
      Object.assign(r, { d: b.date, s: b.start_min, e: b.end_min, cat: b.cat, detail: b.detail, why: b.reason, mv: true, st: 'plan' }); r.rev++; return { ok: true, row: out(r) };
    }
    if (b.op === 'ext_skip') { if (r.st === 'done') return { ok: false, error: 'done' }; r.st = 'skip'; r.mv = true; r.why = b.reason; r.rev++; return { ok: true, row: out(r), dup: false }; }
    if (b.op === 'ext_fix') { if (r.st !== 'done') return { ok: false, error: 'notdone' }; r.s = b.start_min; r.e = b.end_min; r.mv = true; r.rev++; return { ok: true, row: out(r), dup: false }; }
    if (b.op === 'ext_undo') { if (r.st !== 'done') return { ok: false, error: 'notdone' }; r.st = 'plan'; r.rev++; return { ok: true, row: out(r) }; }
    if (b.op === 'ext_reset') { if (r.st === 'done') return { ok: false, error: 'done' }; r.gone = true; return { ok: true }; }
    return { ok: false, error: 'format' };
  };
  st.sent = (op) => st.bodies.filter((b) => b.op === op);
  return st;
}
const srv = await startServer(ROOT);
const browser = await chromium.launch();
async function openSelf(st, vp = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport: vp, hasTouch: false });
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === srv.url) return route.continue();
    if (u.origin === SB && u.pathname === EP) {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 });
      const b = JSON.parse(route.request().postData() || '{}'); st.bodies.push(b);
      if (b.op !== 'ext_cal' && /^ext_/.test(b.op) && st.drop > 0) { st.drop--; st.handle(b); return route.abort(); }   /* 記録はされたが応答だけ落ちる */
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(st.handle(b)) });
    }
    st.outside.push(u.origin + u.pathname); return route.abort();
  });
  await openLeave(context);   /* 有給の残りは今は誰にも出さない（LEAVE_OPEN・2026-12-31）。中の試験は続けたいので、試験の中だけで出す形にする */
  const page = await context.newPage(), errors = [], dialogs = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  await page.goto(srv.url + '/kintai-self.html');
  await page.evaluate((k) => { localStorage.setItem('kintai_self_key', k); localStorage.setItem('kintai_self_tab', 'menu'); }, KEY);
  await page.reload();
  await page.fill('#in-pin', '1357'); await page.click('#b-pin');
  await page.waitForSelector('#p-menu:not([hidden])', { timeout: 10000 });
  return { context, page, errors, dialogs };
}
const slotSel = (ev) => `#ext-grid .xg-s[data-key*="|${ev}|"], #ext-grid .xg-s[data-ev="${ev}"]`;
const msgOk = (page) => page.waitForSelector('#ext-msg.ok:not([hidden])', { timeout: 8000 });
const settle = (page) => page.waitForTimeout(250);

try {
  say('A. 担当の無い人・古い受け口');
  for (const [name, o] of [['担当の無い人', { on: false }], ['古い受け口', { old: true }]]) {
    const st = fake(o), s = await openSelf(st);
    await s.page.waitForTimeout(600);
    t('A. ' + name + ': メニューに「予定と打刻」を出さない・ほかのメニューは出る', await s.page.evaluate(() => document.getElementById('t-ext').hidden && !document.getElementById('t-days').hidden));
    t('A. ' + name + ': 予定の操作を送らない・エラーなし', st.bodies.every((b) => !/^ext_(?!cal)/.test(b.op)) && s.errors.length === 0, s.errors);
    await s.context.close();
  }

  say('B. 打刻できる予定と、1回押す打刻');
  const st = fake(), s = await openSelf(st), page = s.page;
  await page.waitForSelector('#t-ext:not([hidden])', { timeout: 8000 });
  t('B. メニューに「予定と打刻（外の支援）」が出る', (await page.textContent('#t-ext')) === '予定と打刻（外の支援）');
  await page.click('#t-ext'); await page.waitForSelector('#ext-list .xr-row');
  await settle(page);
  t('B. 上に「一覧」「カレンダー」が左右に並び、初めは一覧だけが出る', await page.evaluate(() => { const a = document.getElementById('ext-v-list'), c = document.getElementById('ext-v-cal'), ra = a.getBoundingClientRect(), rc = c.getBoundingClientRect(); return a.textContent === '一覧' && c.textContent === 'カレンダー' && a.getAttribute('aria-pressed') === 'true' && c.getAttribute('aria-pressed') === 'false' && Math.abs(ra.top - rc.top) < 2 && ra.right <= rc.left && ra.height >= 44 && rc.height >= 44 && document.getElementById('ext-cal').hidden && document.getElementById('ext-grid').getBoundingClientRect().height === 0 && ra.top < document.getElementById('ext-list').getBoundingClientRect().top; }));
  const rd = await page.$$eval('.xr-row .xr-when', (a) => a.map((x) => x.textContent));
  t('B. 一覧は今日の予定だけ（きのうの終わった予定は出ない）・始まりの順', rd.length === 3 && /^9:00〜10:00　見本 様/.test(rd[0]) && /^10:00〜10:30　架空 花 様/.test(rd[1]) && /^14:00〜15:00/.test(rd[2]), rd);
  t('B. 「打刻」が出るのは終わった2件だけ・まだの予定には終わりの時刻', await page.evaluate(() => { const r = Array.from(document.querySelectorAll('.xr-row')); return !!r[0].querySelector('.xr-do') && !!r[1].querySelector('.xr-do') && !r[2].querySelector('.xr-do') && r[2].querySelector('.xr-st').textContent === '15:00 から'; }));
  t('B. 見出しに今日の日付と件数・打刻できる件数', /^今日　\d+\/\d+（.）の予定 3件$/.test(await page.textContent('.xr .bar')) && (await page.textContent('.xr .xr-n')) === '打刻できる予定 2件', await page.textContent('.xr .bar'));
  await shot(page, '0-list');
  await page.click('#ext-v-cal'); await page.waitForSelector('#ext-grid .xg-s'); await settle(page);
  t('B. 「カレンダー」を押すと盤面だけになる', await page.evaluate(() => document.getElementById('ext-list').hidden && !document.getElementById('ext-cal').hidden && document.getElementById('ext-v-cal').getAttribute('aria-pressed') === 'true' && document.activeElement === document.getElementById('ext-v-cal')));
  const g0 = await page.$$eval('#ext-grid .xg-s', (a) => a.map((x) => x.querySelector('.xg-l1').textContent + '／' + x.querySelector('.xg-l2').textContent));
  t('B. 盤面に今日の3件が、時間・名前・区分と内容つきで出る', g0.length === 3 && g0[0] === '9:00〜10:00　見本／生活３　調理・買い物' && g0[2] === '14:00〜15:00　架空 太／身体１生活１　入浴の見守り・掃除', g0);
  await shot(page, '1-day');
  await page.click('#ext-v-list'); await page.waitForSelector('#ext-list .xr-do');
  await page.click('.xr-row >> nth=0 >> .xr-do', { clickCount: 2, delay: 20 }).catch(() => {});
  await msgOk(page); await settle(page);
  const d1 = st.sent('ext_done');
  t('B. 「打刻」は1回だけ送る・送るのは予定を指す3つだけ（時刻・職員は送らない）', d1.length === 1 && JSON.stringify(Object.keys(d1[0]).sort()) === JSON.stringify(['ev', 'key', 'op', 'open', 'pd', 'res']) && d1[0].ev === 'e1', d1);
  t('B. できた文に出勤と退勤の時刻', /見本 \d+\/\d+（.） 出勤 9:00・退勤 10:00 で記録しました。/.test(await page.textContent('#ext-msg')), await page.textContent('#ext-msg'));
  t('B. 枠が打刻済みになり、一覧のその行は「打刻済み」・「打刻」は1件に減る', await page.evaluate(() => !!document.querySelector('#ext-grid .xg-s.st-done .xg-tag') && document.querySelectorAll('.xr-row').length === 3 && document.querySelectorAll('.xr-do').length === 1 && document.querySelector('.xr-row .xr-st.done').textContent === '打刻済み'));
  await page.click('#ext-v-cal'); await page.waitForSelector('#ext-grid .xg-s'); await settle(page);

  say('C. 枠を押すと内容が開く');
  await page.click('#ext-grid .xg-s:nth-of-type(3)').catch(async () => { await page.click('#ext-grid .xg-s >> nth=2'); });
  await page.waitForSelector('#ext-sheet .xs');
  const v = await page.evaluate(() => ({ t: document.getElementById('ext-st').textContent, what: document.querySelector('.xs-what').textContent, dis: document.getElementById('ext-do').disabled, why: document.getElementById('ext-why').textContent, modal: document.querySelector('.xs').getAttribute('aria-modal') }));
  t('C. 窓に区分と支援の内容が出る', v.t === '架空 太 様' && v.what === '身体１生活１　入浴の見守り・掃除' && v.modal === 'true', v);
  t('C. まだ終わっていない予定は押せず、理由が出る', v.dis === true && /終わりの時刻を過ぎてから/.test(v.why), v);
  await page.waitForTimeout(350); await shot(page, '2-sheet', false);
  await page.keyboard.press('Escape');
  t('C. Esc で閉じる', await page.evaluate(() => !document.getElementById('ext-sheet') && !document.documentElement.classList.contains('xs-open')));

  say('C2. 予定の打刻は当日だけ');
  await page.click('.xn-b[aria-label="前へ"]'); await page.waitForSelector('#ext-grid .xg-s'); await settle(page);
  await page.click('#ext-grid .xg-s'); await page.waitForSelector('#ext-sheet .xs');
  const pv = await page.evaluate(() => ({ dis: document.getElementById('ext-do').disabled, why: document.getElementById('ext-why').textContent }));
  t('C2. きのうの終わった予定は押せず、「当日だけ」の理由が出る', pv.dis === true && /当日だけ/.test(pv.why) && /事務所に伝えて/.test(pv.why), pv);
  await page.keyboard.press('Escape');
  t('C2. 押せない予定からは何も送らない', st.sent('ext_done').length === 1);
  await page.click('.xn button:has-text("今日")'); await page.waitForSelector('#ext-grid .xg-s'); await settle(page);

  say('D. 窓から日時・内容を変える');
  await page.click('#ext-grid .xg-s >> nth=2'); await page.click('#ext-sheet button:has-text("日時・内容を変える")');
  await page.fill('#ext-f-s', '10:30'); await page.fill('#ext-f-e', '11:15'); await page.selectOption('#ext-f-c', '生活３'); await page.fill('#ext-f-t', '調理・買い物'); await page.fill('#ext-f-r', '時間の変更');
  await page.click('#ext-sheet button:has-text("この内容で変える")'); await msgOk(page); await settle(page);
  const mv = st.sent('ext_move')[0];
  t('D. 変更は元の予定を指して送る（その日のその予定だけ）', mv && mv.res === 'r3' && mv.ev === 'e3' && mv.pd === TODAY && mv.date === TODAY && mv.start_min === 630 && mv.end_min === 675 && mv.cat === '生活３' && mv.detail === '調理・買い物' && mv.reason === '時間の変更' && !('rev' in mv) && !('id' in mv), mv);
  t('D. 枠に「変更あり」の札・終わった時刻になったので打刻できる予定に入る', await page.evaluate(() => !!document.querySelector('#ext-grid .xg-s.mv') && /変更あり/.test(document.querySelector('#ext-grid .xg-s.mv .xg-tag').textContent) && document.querySelectorAll('.xr-do').length === 2));

  say('E. 長押しで枠を動かす');
  await page.click('.xn-b[aria-label="次へ"]'); await page.waitForSelector('#ext-grid .xg-s'); await settle(page);
  const bb = await (await page.$('#ext-grid .xg-s')).boundingBox();
  await page.evaluate((y) => window.scrollTo(0, Math.max(0, window.scrollY + y - 300)), bb.y); await settle(page);
  const b2 = await (await page.$('#ext-grid .xg-s')).boundingBox();
  const before = st.sent('ext_move').length;
  await page.mouse.move(b2.x + 60, b2.y + 20); await page.mouse.down(); await page.waitForTimeout(600);
  t('E. 長押しで枠が持ち上がる', await page.evaluate(() => !!document.querySelector('#ext-grid .xg-s.drag')));
  await page.mouse.move(b2.x + 60, b2.y + 20 + 44, { steps: 4 }); await page.mouse.move(b2.x + 60, b2.y + 20 + 88, { steps: 4 });
  const live1 = await page.evaluate(() => document.querySelector('#ext-grid .xg-s.drag .xg-l1').textContent);
  await shot(page, '3-drag', false);
  await page.mouse.up(); await page.waitForSelector('#ext-sheet .xs');
  const pre = await page.evaluate(() => ({ s: document.getElementById('ext-f-s').value, e: document.getElementById('ext-f-e').value, d: document.getElementById('ext-f-d').value }));
  t('E. 動かしている間、枠に新しい時刻が出る（1時間 下へ）', /^10:30〜11:30/.test(live1), live1);
  t('E. 離すと、動かした先の日時を入れた確かめの窓が開く（まだ送らない）', pre.s === '10:30' && pre.e === '11:30' && pre.d === TM && st.sent('ext_move').length === before, pre);
  await page.click('#ext-sheet button:has-text("この内容で変える")'); await msgOk(page); await settle(page);
  const mv2 = st.sent('ext_move').pop();
  t('E. 「この内容で変える」で送る', mv2.ev === 'f1' && mv2.start_min === 630 && mv2.end_min === 690 && mv2.date === TM, mv2);
  /* 短く押しただけなら動かさずに内容が開く */
  await page.click('#ext-grid .xg-s'); await page.waitForSelector('#ext-sheet .xs');
  t('E. 短く押した時は内容が開く（動かさない）', (await page.textContent('#ext-st')) === '架空 花 様');

  say('F. 中止・戻す・足す・直す・取り消す');
  await page.click('#ext-sheet button:has-text("この日の支援を中止にする")'); await page.fill('#ext-f-r', '先方の都合'); await page.click('#ext-sheet button:has-text("中止にする")'); await msgOk(page); await settle(page);
  t('F. 中止: 理由つきで送り、枠は「中止」', st.sent('ext_skip')[0].reason === '先方の都合' && await page.evaluate(() => /中止/.test(document.querySelector('#ext-grid .xg-s.st-skip .xg-tag').textContent)));
  await page.click('#ext-grid .xg-s'); await page.click('#ext-sheet button:has-text("元の予定へ戻す")'); await msgOk(page); await settle(page);
  t('F. 元へ戻す: 確かめてから送り、元の時刻の予定に戻る', s.dialogs.some((d) => /元の予定へ戻しますか/.test(d)) && st.sent('ext_reset').length === 1 && await page.evaluate(() => /^9:30〜10:30/.test(document.querySelector('#ext-grid .xg-s .xg-l1').textContent) && !document.querySelector('#ext-grid .xg-s.mv')));
  await page.click('.xn button:has-text("今日")'); await page.waitForSelector('#ext-grid .xg-s'); await settle(page);
  await page.click('#ext-box button:has-text("予定に無い支援を足す")');
  await page.selectOption('#ext-f-res', 'r2'); await page.fill('#ext-f-s', '11:00'); await page.fill('#ext-f-e', '11:30'); await page.selectOption('#ext-f-c', '身体１'); await page.fill('#ext-f-t', '臨時の支援');
  st.drop = 1;
  await page.click('#ext-sheet button:has-text("この支援を足す")'); await msgOk(page); await settle(page);
  const ad = st.sent('ext_add');
  t('G. 応答だけ落ちても、同じ印で送り直して1件', ad.length === 2 && ad[0].client_id === ad[1].client_id && st.rows.filter((r) => r.ev === null).length === 1, ad.length);
  t('F. 足した支援が盤面に出る', await page.evaluate(() => Array.prototype.some.call(document.querySelectorAll('#ext-grid .xg-s .xg-l2'), (x) => x.textContent === '身体１　臨時の支援')));
  await page.click('#ext-grid .xg-s.st-done'); await page.click('#ext-sheet button:has-text("打刻の時間を直す")');
  await page.fill('#ext-f-s', '09:05'); await page.fill('#ext-f-e', '09:50'); await page.click('#ext-sheet button:has-text("この時間に直す")'); await msgOk(page); await settle(page);
  const fx = st.sent('ext_fix')[0];
  t('F. 打刻の時間を直す: 行の番号と時刻を送る', fx && typeof fx.id === 'string' && fx.start_min === 545 && fx.end_min === 590 && /出勤 9:05・退勤 9:50 に直しました/.test(await page.textContent('#ext-msg')), fx);
  t('F. 保存して盤面を描き直した後も、焦点が同じ枠（無ければ足すボタン）に戻る', await page.evaluate(() => { const a = document.activeElement; return !!a && a !== document.body && !!a.closest('#ext-grid, .xr-row, #ext-box, section') && (a.hasAttribute('data-key') || /予定に無い支援を足す/.test(a.textContent)); }));
  await page.click('#ext-grid .xg-s.st-done'); await page.click('#ext-sheet button:has-text("打刻を取り消す")'); await msgOk(page); await settle(page);
  t('F. 打刻を取り消す: 確かめてから送り、打刻済みの枠が無くなる', s.dialogs.some((d) => /取り消しますか/.test(d)) && st.sent('ext_undo').length === 1 && await page.evaluate(() => !document.querySelector('#ext-grid .xg-s.st-done')));

  say('H. 表示の切り替え・はみ出し・閉じる');
  await shot(page, '4-day-after');
  for (const n of [3, 7]) {
    await page.click('.xn-seg button:has-text("' + n + '日")'); await page.waitForSelector('#ext-grid.d' + n + ' .xg-s'); await settle(page);
    t('H. ' + n + '日の表示: 列が ' + n + ' つ・横にはみ出さない', await page.evaluate((k) => document.querySelectorAll('#ext-grid .xg-c').length === k && document.documentElement.scrollWidth <= window.innerWidth + 1, n));
    await shot(page, '5-' + n + 'days');
  }
  await page.click('.xn-seg button:has-text("1日")'); await page.waitForSelector('#ext-grid.d1 .xg-s'); await settle(page);
  const smallOf = () => page.evaluate(() => Array.prototype.filter.call(document.querySelectorAll('#ext-box button'), (b) => { const r = b.getBoundingClientRect(); return b.offsetParent !== null && (r.height < 43.5 || r.width < 43.5); }).map((b) => b.className + ':' + Math.round(b.getBoundingClientRect().height)));
  const small = await smallOf();
  t('H. 1日の表示: 押す所は 44px 以上・横にはみ出さない', small.length === 0 && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), small);
  await page.click('#ext-v-list'); await page.waitForSelector('#ext-list .xr-row'); await settle(page);
  const small2 = await smallOf();
  t('H. 一覧の表示: 押す所は 44px 以上・横にはみ出さない・盤面は出ない', small2.length === 0 && await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.getElementById('ext-cal').hidden), small2);
  await page.click('#ext-v-cal'); await page.waitForSelector('#ext-grid .xg-s'); await settle(page);
  t('H. 画面に HTML の代入・style の属性なし・エラーなし・外への通信なし', s.errors.length === 0 && st.outside.length === 0, { e: s.errors, o: st.outside });
  await page.click('#b-top-menu'); await page.click('#b-close'); await page.waitForSelector('#v-pin:not([hidden])', { timeout: 10000 });
  const left = await page.evaluate(() => ({ n: document.getElementById('ext-box').childElementCount, hid: document.getElementById('t-ext').hidden, ls: Object.keys(localStorage).sort().join(), ss: sessionStorage.length }));
  t('H. 閉じると中身を捨て、メニューのボタンも隠す・端末に残るのは鍵とタブの印だけ', left.n === 0 && left.hid === true && left.ls === 'kintai_self_key,kintai_self_tab' && left.ss === 0, left);
  await s.context.close();

  if (shots) {   /* 暗い表示と、文字の多い時の絵 */
    const st2 = fake(), c2 = await openSelf(st2);
    await c2.page.emulateMedia({ colorScheme: 'dark' });
    await c2.page.waitForSelector('#t-ext:not([hidden])'); await c2.page.click('#t-ext'); await c2.page.waitForSelector('#ext-list .xr-row'); await settle(c2.page);
    await shot(c2.page, '6-dark');
    await c2.page.click('#ext-v-cal'); await c2.page.waitForSelector('#ext-grid .xg-s'); await settle(c2.page);
    await shot(c2.page, '7-dark-cal');
    await c2.context.close();
  }
} finally { await browser.close(); srv.close(); }
say('\n合格 ' + ok + ' / 不合格 ' + ng);
process.exit(ng ? 1 : 0);
