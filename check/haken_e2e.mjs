/* check/haken_e2e.mjs — 「派遣の枠」（シフト分析・採用管理の求人の下書き・メニューの札・2026-12-31 本人指示）を、本物の画面と架空データで通して確かめる。
 *   node check/haken_e2e.mjs [絵を置くフォルダ]
 * 通信は全部横取りし、外へは出ない。
 *   1. 押すまで部品も口も読まない。管理者は表・案・費用の入力が出る。事務所の役割・現場の端末・ログアウトでは口を呼ばない
 *   2. 費用を入れて保存すると差が出る。食い違い・読めない数は保存済みと言わず、入れた数を残す
 *   3. 案から採用管理へ移ると同じ案・同じ期間が選ばれ、下書きができる。口へ書かない・端末に残さない
 *   4. 札は増えた時だけ・管理者だけ
 *   5. 幅390で横にはみ出さない・押す所44px・画面のエラー 0
 * ★架空データだけ（氏名は口の答えにも無い）。 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const OUT = process.argv[2] || '';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };
const SAMPLE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

/* 架空の枠: 今月−5〜今月＋1。曜日で決まる枠だけ（2か月は0回） */
const NOW = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7);
const addYm = (ym, n) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const FULL = ['visit', 420, 960, 60], AM = ['visit', 420, 540, 0], DAY = ['day', 540, 960, 60];
const RULE = { 1: ['c', [AM, DAY]], 6: ['c', [AM, DAY]], 0: ['o', [FULL]], 5: ['n', [DAY]] };
function answer(a) {
  const months = [], slots = [];
  for (let ym = a.p_from; ym <= a.p_to; ym = addYm(ym, 1)) {
    const off = [-4, -1].some((k) => addYm(NOW, k) === ym);
    months.push({ ym, sched: true, hold: ym === NOW ? 5 : 0 });
    if (off) continue;
    for (let d = 1; d <= 31; d++) {
      const x = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1, d)), r = RULE[x.getUTCDay()];
      if (r && x.toISOString().slice(0, 7) === ym) slots.push({ d: x.toISOString().slice(0, 10), q: r[0], g: r[1] });
    }
  }
  return { months, slots };
}
async function open(page, o) {
  o = Object.assign({ role: 'admin', width: 1360 }, o || {});
  const ctx = await browser.newContext({ viewport: { width: o.width, height: 950 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', deviceScaleFactor: OUT ? 2 : 1, permissions: ['clipboard-read', 'clipboard-write'] });
  const db = { rev: 1, set: { rate: null, min: 1000, burden: 15, wages: { facility: { lo: 1000, hi: 1200 }, visit: { lo: 1000, hi: 1400 }, day: { lo: 1000, hi: 1200 } } }, calls: [], next: null, other: [] };
  if (o.set) Object.assign(db.set, o.set);
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    const rq = route.request(), u = rq.url();
    if (rq.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const js = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
    let a = {}; try { a = JSON.parse(rq.postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    if (/rpc\/my_account/.test(u)) return js({ role: o.role, mfa: o.role === 'admin' && !o.nomfa });
    if (/allowed_accounts/.test(u)) return js({ role: o.role, label: '' });
    if (/rpc\/app_access_mine/.test(u)) return js({ ok: true, role: o.role, rules: null, mine: null, updatedAt: null });
    const m = /rpc\/(haken_[a-z_]+)/.exec(u);
    if (m) {
      db.calls.push({ name: m[1], a });
      if (db.next) { const f = db.next; db.next = null; return f(route, js); }
      if (m[1] === 'haken_slots_get') return js(Object.assign({ ok: true, ver: 1, rev: db.rev, set: db.set }, answer(a)));
      if (m[1] === 'haken_slots_badge') return js(o.badge || { ok: true, show: false });
      if (a.p_rev !== db.rev) return js({ ok: false, error: 'conflict' });
      db.set = { rate: a.p_rate, min: a.p_min, burden: a.p_burden, wages: a.p_wages }; db.rev++;
      return js({ ok: true, rev: db.rev });
    }
    if (rq.method() !== 'GET') db.other.push(u.split('?')[0]);
    if (/\/rest\/v1\/(?!rpc)/.test(u)) return js([]);
    return js({});
  });
  await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  const st = Object.assign({}, fx.storage, o.field ? { su_device_role: 'field' } : {});
  if (o.out) Object.keys(st).forEach((k) => { if (/^sb-/.test(k)) delete st[k]; });
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e', '1'); } }, st);
  ctx.setDefaultTimeout(12000);
  const p = await ctx.newPage(), errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 200)));
  p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/' + page, { waitUntil: 'load' });
  return { ctx, p, db, errs, txt: (s) => p.textContent(s), names: () => db.calls.map((c) => c.name) };
}
const shot = async (w, n, sel) => { if (OUT) await (sel ? w.p.locator(sel) : w.p).screenshot(Object.assign({ path: path.join(OUT, n + '.png') }, sel ? {} : { fullPage: true })); };
/* 窓は開いてすぐの押下を受けない（su-dialog.js の誤押しの守り）ので、少し待って押す */
const say = async (p, b) => { await p.waitForSelector('dialog[open]'); await p.waitForTimeout(450); await p.locator('dialog[open] button', { hasText: b }).click(); };
const small = (p, root) => p.evaluate((r) => [...document.querySelectorAll(r + ' :is(button,a,select,input,summary)')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && !(e.closest('.hks-pick')) && b.height < 43.5; }).map((e) => (e.id || e.textContent).slice(0, 20)), root);

try {
  console.log('\n— 1. シフト分析 —');
  {
    const w = await open('shift-analyzer.html'), { p, db, txt } = w;
    await p.waitForSelector('[data-hks="open"]');
    t('押すまで口も計算の部品も読まない', db.calls.length === 0 && await p.evaluate(() => !window.HakenCalc && !document.querySelector('link[data-hks]')));
    await p.click('[data-hks="open"]'); await p.waitForSelector('.hks-plan');
    const g = db.calls[0].a;
    t('直近6か月と来月を1回だけ聞く', db.calls.length === 1 && g.p_from === addYm(NOW, -5) && g.p_to === addYm(NOW, 1), g);
    t('費用が無い間は0円と出さず、入れる所が開いている', /まだ入っていない/.test(await txt('#hks-in')) && await p.isVisible('#hks-rate') && !/(^|[^\d,])0円/.test(await txt('#hks-in')));
    t('月ごと・事業所ごと・多い順・案が出る', await p.locator('#hks-in table').count() === 4 && await p.locator('.hks-plan').count() >= 2);
    t('看護師・サ責の枠は案に入れず数を出し、案の曜日に金が無い', /看護師・サービス提供責任者が入った枠/.test(await txt('#hks-in')) && !(await p.locator('.hks-plan dl').allTextContents()).some((x) => /金/.test(x.split('働く所')[0])));
    t('仮の行の数を別に出す', /5回/.test(await txt('#hks-in table')));
    await p.fill('#hks-rate', '２,０００'); await p.click('[data-hks="save"]'); await p.waitForSelector('.hks-gain:has-text("円の減")');
    const put = db.calls.filter((c) => c.name === 'haken_settings_put')[0].a;
    t('費用を保存すると差が出る。送るのは額と率だけ', put.p_rate === 2000 && put.p_rev === 1 && Object.keys(put).sort().join() === 'p_burden,p_min,p_rate,p_rev,p_wages' && /保存しました/.test(await txt('#hks-setmsg')), put);
    await shot(w, 'pc-slots');
    await p.locator('#hakenSlots summary').click().catch(() => {});
    if (!(await p.isVisible('#hks-rate'))) await p.locator('#hakenSlots summary').click();
    await p.fill('#hks-burden', 'abc'); await p.click('[data-hks="save"]');
    t('読めない数は送らず、直す所を言う', db.calls.filter((c) => c.name === 'haken_settings_put').length === 1 && /会社の負担の率/.test(await txt('#hks-setmsg')) && await p.inputValue('#hks-burden') === 'abc');
    await p.fill('#hks-burden', '20'); db.rev = 9; await p.click('[data-hks="save"]'); await p.waitForFunction(() => /先に直されて/.test(document.getElementById('hks-setmsg').textContent));
    t('先に直されていた時は保存済みと言わず、入れた数を残す', await p.inputValue('#hks-burden') === '20' && db.set.burden === 15);
    db.next = (r) => r.abort(); await p.click('[data-hks="save"]'); await p.waitForFunction(() => /確かめられません/.test(document.getElementById('hks-setmsg').textContent));
    t('答えが届かない時も保存済みと言わない', true);
    await p.click('[data-hks="reload"]'); await p.waitForSelector('dialog[open]');
    t('保存していない数がある時は、読み直す前に確かめる', /捨てて進みますか/.test(await txt('dialog[open]')));
    await say(p, 'OK'); await p.waitForFunction(() => document.getElementById('hks-burden') && document.getElementById('hks-burden').value === '15');
    const ls = await p.evaluate(() => Object.keys(localStorage).filter((k) => /haken|hks|"rate"|2000|勤務/.test(k + localStorage[k])).map((k) => [k, localStorage[k].slice(0, 300)]));
    t('端末に枠も金額も残さない', ls.every((x) => /^su_(facility_json|report_auto|err)/.test(x[0]) && !/p_rate|"rate"|募集/.test(x[1])), ls);
    await p.evaluate(() => { localStorage.setItem('su_device_role', 'field'); window.dispatchEvent(new StorageEvent('storage', { key: 'su_device_role' })); });
    t('途中で現場の端末になったら中身を捨てて隠す', await p.isHidden('#hakenSlots') && (await txt('#hakenSlots')) === '');
    t('画面のエラー 0', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
  for (const [n, o, re] of [['事務所の役割', { role: 'office' }, /管理者だけ/], ['2段階認証がまだの管理者', { nomfa: true }, /2段階認証|管理者だけ|確かめられません/], ['ログインしていない', { out: true }, /ログインしていません/]]) {
    const w = await open('shift-analyzer.html', o);
    await w.p.click('[data-hks="open"]'); await w.p.waitForSelector('#hakenSlots .hks-ng');
    t(n + 'では口を呼ばず、金額も表も出さない', w.db.calls.length === 0 && re.test(await w.txt('#hakenSlots .hks-ng')) && await w.p.locator('#hakenSlots table').count() === 0, await w.txt('#hakenSlots .hks-ng'));
    await w.ctx.close();
  }
  {
    const w = await open('shift-analyzer.html', { field: true });
    await w.p.waitForTimeout(500);
    t('現場の端末では入口も出さない', await w.p.isHidden('#hakenSlots') && w.db.calls.length === 0);
    await w.ctx.close();
    const v = await open('shift-analyzer.html');
    v.db.next = (r) => r.fulfill({ status: 404, contentType: 'application/json', headers: cors, body: JSON.stringify({ code: 'PGRST202', message: 'x' }) });
    await v.p.click('[data-hks="open"]'); await v.p.waitForSelector('#hakenSlots .hks-ng');
    t('データベースの更新の前は「まだ使えません」', /まだ使えません/.test(await v.txt('#hakenSlots .hks-ng')));
    await v.ctx.close();
  }

  console.log('\n— 2. 採用管理の求人の下書き —');
  {
    const w = await open('shift-analyzer.html', { set: { rate: 2000 } }), { p, db, txt } = w;
    await p.click('[data-hks="open"]'); await p.waitForSelector('.hks-plan');
    const days = (await p.locator('.hks-plan').nth(1).locator('dd').first().textContent());
    const href = await p.locator('.hks-plan').nth(1).locator('a').getAttribute('href');
    await p.goto(srv.url + '/' + href, { waitUntil: 'load' }); await p.waitForSelector('#hkj-text', { timeout: 20000 });
    t('案から移ると、求人の下書きのタブで同じ案が選ばれている', await p.getAttribute('#t-job', 'aria-selected') === 'true' && await p.inputValue('[name="hkj-plan"]:checked') === 'B' && (await txt('.hks-pick:has(input:checked)')).includes(days), days);
    t('リンクに枠・金額を入れない', /^ats\.html\?haken=B&ym=[\w-]+#job$/.test(href), href);
    t('時給と勤務地が初めから入る', await p.inputValue('#hkj-lo') === '1000' && await p.inputValue('#hkj-hi') === '1400' && await p.inputValue('#hkj-place') !== '', await p.inputValue('#hkj-place'));
    await p.click('[data-hkj="make"]');
    const tx = await p.inputValue('#hkj-text');
    t('「この条件で求人の下書きを作る」で文ができる', tx.includes(days.split(' ')[0]) && /【時給】1,000円〜1,400円/.test(tx) && !/undefined|派遣/.test(tx), tx);
    t('空の［　］の数を注意に出す', /か所残っています/.test(await txt('#hkj-chk')));
    await shot(w, 'pc-job');
    await p.click('[data-hkj="copy"]'); await p.waitForSelector('#hkj-msg.hks-ok:has-text("写しました")');
    t('写すと同じ文がクリップボードに入る', (await p.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '') === tx);
    await p.fill('#hkj-text', tx + '\n<img src=x onerror=alert(1)>');
    await p.click('#t-dash'); await p.click('#t-job');
    t('タブを行き来しても、直した下書きが残る', (await p.inputValue('#hkj-text')).includes('onerror'));
    p.once('dialog', (d) => d.dismiss()); await p.locator('.hks-pick').first().click(); await p.waitForTimeout(200);
    t('直した下書きがある時に別の案を押すと確かめ、やめたら元の案のまま', await p.inputValue('[name="hkj-plan"]:checked') === 'B' && (await p.inputValue('#hkj-text')).includes('onerror'));
    await p.fill('#hkj-lo', '900'); await p.fill('#hkj-hi', ''); p.once('dialog', (d) => d.accept()); await p.click('[data-hkj="make"]'); await p.waitForTimeout(200);
    t('最低賃金より低い時給は注意を出す', /最低賃金/.test(await txt('#hkj-chk')));
    t('共通 DB へ書かない・端末に残さない・画面のエラー 0', !w.names().includes('haken_settings_put') && !(await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))).includes('募集職種') && w.errs.length === 0 && !w.db.other.some((u) => /ats_put|haken/.test(u)), [w.errs, w.db.other]);
    await w.ctx.close();
  }

  console.log('\n— 3. メニューの札 —');
  {
    const w = await open('index.html', { badge: { ok: true, show: true, ym: '2027-01', count: 18, prev: 17 } });
    await w.p.waitForFunction(() => [...document.querySelectorAll('.hakendue')].some((e) => e.textContent), null, { timeout: 15000 });
    t('増えた時は過去シフト分析のタイルに札', (await w.txt('a[href^="shift-analyzer.html"] .hakendue')) === '派遣の枠 1月 18回（前の月 17回）');
    await w.ctx.close();
    const v = await open('index.html', { role: 'office', badge: { ok: true, show: true, ym: '2027-01', count: 18, prev: 17 } });
    await v.p.waitForTimeout(3000);
    t('事務所の役割では聞かない', !v.names().includes('haken_slots_badge') && await v.p.locator('.hakendue').count() === 0);
    await v.ctx.close();
  }

  console.log('\n— 4. 幅390 —');
  for (const [pg, sel, n] of [['shift-analyzer.html', '#hakenSlots', 'sp-slots'], ['ats.html?haken=A#job', '#p-job', 'sp-job']]) {
    const w = await open(pg, { width: 390, set: { rate: 2000 } });
    if (/analyzer/.test(pg)) await w.p.click('[data-hks="open"]');
    await w.p.waitForSelector(/analyzer/.test(pg) ? '.hks-plan' : '#hkj-text', { timeout: 20000 });
    const o = await w.p.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [document.documentElement.scrollWidth, innerWidth, Math.round(b.right)]; }, sel);
    const sm = await small(w.p, sel + ' .hks');
    t(n + '：横にはみ出さない・押す所44px以上', o[2] <= 390 && o[0] <= 390 && sm.length === 0, [o, sm]);
    await shot(w, n, sel);
    await w.ctx.close();
  }
} catch (e) { fail++; console.log('  ✗ 途中で止まった → ' + (e && e.stack || e)); }
await browser.close(); srv.close && srv.close();
console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
