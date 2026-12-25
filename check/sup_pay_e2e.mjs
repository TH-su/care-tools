/* check/sup_pay_e2e.mjs — 消耗品管理の「入金の記録」と「入金の状況（月ごと）」と「freee の入金の CSV」を、
 * 本物の画面（supplies.html）と架空の2名で通して確かめる（2026-12-13 本人指示）。
 *
 *   node check/sup_pay_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること:
 *   1. 締めた月の請求書の表に「入金」の欄が出て、予定日を過ぎた方に ⚠、まだの方に予定日が出る
 *   9. 画面を読み直す前に別の端末で確かめた入金は、CSV の取り込みで上書きしない（共通 DB の断り paidalready を分けて数える・統合 0217）
 *   2. 「入金を記録」で確かめた日・方法・額を入れて保存すると、sup_payment_put に決まった7項目だけが送られ、欄が ✓ に変わる
 *   3. メニューの札の控え（sup_menu_due）には、予定日の日付と数えた日だけが入る（氏名・番号は入らない）
 *   4. 月ごとの表に請求額・入金額・未入金が出て、予定日を過ぎた一覧に氏名が出る（画面だけ・印刷に出さない）
 *   5. freee の入金の CSV（UTF-8）を読むと、金額と日付で候補が出て、✔︎は初め外れている。✔︎を付けて「取り込む」→窓で OK を押した分だけ src=csv で送る
 *   6. 入金の関数が無い（準備中）時は入金の欄だけが止まり、控えの札（sup_menu_due）は消える
 *   7. CSV で✔︎を付けた後に、同じ請求書の入金を手で確かめると、読み直しで✔︎が外れ、取り込みで上書きしない（反証レビュー指摘1）
 *   方法の既定は、その請求書の予定に入れた方法（反証レビュー指摘3）
 *   8. 入金の窓・月ごとの表・CSV の候補の3つの場面で、PC（1280px）と iPhone（375px）の横はみ出しが 0（--shots があれば撮る）
 * ★架空データだけ（CLAUDE.md §2-1）。通信は全部横取りし、外へは出ない。共通 DB の呼び出しは画面のメモリの偽物（invRpc）に差し替える。
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, parseArgs, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/supplies.mjs';

const { chromium } = loadPlaywright();
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || '';
if (shots) fs.mkdirSync(shots, { recursive: true });
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const NOW = new Date('2026-12-13T10:00:00+09:00');
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

async function open(opts) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route(fx.match, (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true}' }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  /* 本番の共通 DB・ログインへは出さない（呼んだら失敗にする） */
  await ctx.route('https://*.supabase.co/**', (route) => route.abort());
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, fx.storage);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(NOW);
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 200)));
  await p.goto(srv.url + '/supplies.html', { waitUntil: 'load' });
  await p.waitForFunction(() => window.SUFacility && window.SUFacility.ready() && window.SupPayCalc && typeof window.invRpc === 'function', null, { timeout: 20000 });
  /* 架空の材料（2026年11月を締めた月として、2名の出庫）と、共通 DB の偽物 */
  await p.evaluate((o) => {
    ST.role = 'admin';
    ST.items = [{ id: 'it_1', name: '架空の手袋', units: [{ name: '箱' }, { name: '枚', per: 30 }], billIdx: 0, billType: 'unit', taxRate: 10 }].map(normItem);
    ST.byId = {}; ST.items.forEach((it) => { ST.byId[it.id] = it; });
    ST.prices = {};
    ST.roster = [{ masterId: '901', name: '架空 一郎', active: true }, { masterId: '902', name: '架空 花子', active: true }];
    ST.rosterOk = true;
    ST.closed = ['2026-11'];
    ST.billMoves = [
      { id: 'mv_1', type: 'out', date: '2026-11-05', itemId: 'it_1', residentId: '901', qtyBill: 2, qty: -60, amount: 3000 },
      { id: 'mv_2', type: 'out', date: '2026-11-08', itemId: 'it_1', residentId: '902', qtyBill: 1, qty: -30, amount: 1500 }
    ];
    ST.billNotes = []; ST.billNotesCap = true; ST.billNotesOk = true; ST.billMonth = '2026-11';
    document.getElementById('billMonth').value = '2026-11';
    /* 偽の共通 DB: 2名とも 11/30 に渡した。901 は予定日 12/10（過ぎた）、902 は予定日 12/20 */
    const DB = window.__db = { calls: [], pay: { '2026-11|901': { due: '2026-12-10', paid: null, method: null, amount: null, src: 'hand' }, '2026-11|902': { due: '2026-12-20', paid: null, method: null, amount: null, src: 'hand' } } };
    const bill = { '901': 3000, '902': 1500 };
    window.invRpc = function (fn, args) {
      DB.calls.push([fn, JSON.parse(JSON.stringify(args))]);
      if (fn === 'sup_handover_list') {
        return Promise.resolve({ ok: true, rows: Object.keys(bill).map((r, i) => ({ id: i + 1, action: 'give', resident: r, method: 'hand', on: '2026-11-30', amount: bill[r], by: '架空の職員', at: '2026-11-30T09:00:00+09:00' })) });
      }
      if (fn === 'sup_payment_list') {
        if (o.nofn) return Promise.reject(new Error('INV_NOFN'));
        const inv = Object.keys(bill).map((r) => ({ ym: '2026-11', resident: r, billed: bill[r], handedOn: '2026-11-30', pay: DB.pay['2026-11|' + r] }));
        const due = inv.filter((x) => x.pay && x.pay.due && !x.pay.paid).map((x) => x.pay.due);
        return Promise.resolve({ ok: true, invoices: inv, orphans: [], due });
      }
      if (fn === 'sup_payment_put') {
        /* 共通 DB と同じ断り（統合 0217）: CSV の当てからは、今の記録がすでに入金を確かめていれば書かない（同じ内容は unchanged） */
        const cur = DB.pay[args.p_ym + '|' + args.p_resident];
        if (args.p_src === 'csv' && cur && cur.paid) {
          if (cur.due === args.p_due && cur.paid === args.p_paid && cur.method === args.p_method && cur.amount === args.p_amount) return Promise.resolve({ ok: true, unchanged: true });
          return Promise.resolve({ ok: false, error: 'paidalready' });
        }
        DB.pay[args.p_ym + '|' + args.p_resident] = { due: args.p_due, paid: args.p_paid, method: args.p_method, amount: args.p_amount, src: args.p_src };
        return Promise.resolve({ ok: true });
      }
      return Promise.reject(new Error('INV_NOFN'));
    };
    ST.month = '2026-11';
    showScreen('bill', true);
    document.getElementById('billMonth').value = '2026-11';
    renderBill();
  }, opts || {});
  return { p, ctx, errors };
}
/* 8. その場面の横はみ出しを PC と iPhone の幅で測る（撮影の置き場があれば、その部品を撮る） */
async function wide(p, name, sel) {
  for (const w of [1280, 375]) {
    await p.setViewportSize({ width: w, height: 900 });
    await new Promise((r) => setTimeout(r, 150));
    const o = await p.evaluate((q) => {
      const d = document.documentElement, el = document.querySelector(q);
      const r = el ? el.getBoundingClientRect() : null;
      return { page: d.scrollWidth - d.clientWidth, right: r ? Math.round(r.right - d.clientWidth) : null, shown: !!(el && r.width > 0) };
    }, sel);
    t('8 ' + name + '（' + w + 'px）横はみ出し 0', o.shown && o.page <= 0 && o.right <= 0, o);
    if (shots) await p.locator(sel).screenshot({ path: path.join(shots, 'sup-pay-' + name + '-' + w + '.png') });
  }
  await p.setViewportSize({ width: 1280, height: 900 });
}
const cellOf = (p, rid) => p.evaluate((r) => {
  const tr = Array.from(document.querySelectorAll('#invBody tr')).find((x) => x.cells[0] && x.cells[0].textContent === r);
  if (!tr) return null;
  const th = Array.from(document.querySelectorAll('#invCard thead th')).map((x) => x.textContent.trim());
  const i = th.indexOf('入金');
  return i < 0 ? null : tr.cells[i].textContent;
}, rid);

try {
  console.log('— 1〜3. 請求書の表の「入金」の欄と記録 —');
  {
    const { p, ctx, errors } = await open();
    await p.waitForFunction(() => ST.payMode === 'ok' && document.querySelectorAll('#invBody tr').length === 2, null, { timeout: 10000 });
    const c1 = await cellOf(p, '901'), c2 = await cellOf(p, '902');
    t('1-1 予定日を過ぎた方に ⚠ が出る', /⚠ 予定日 2026\/12\/10 を過ぎています/.test(c1 || ''), c1);
    t('1-2 まだ過ぎていない方は予定日だけ', /^予定日 2026\/12\/20$/.test(c2 || ''), c2);
    const menu = await p.evaluate(() => localStorage.getItem('sup_menu_due'));
    let mo = null; try { mo = JSON.parse(menu); } catch (e) { /* 下で落とす */ }
    t('3-1 札の控えは日付と数えた日だけ', mo && mo.v === 1 && mo.sup === true && JSON.stringify(mo.due.slice().sort()) === '["2026-12-10","2026-12-20"]' && Object.keys(mo).sort().join() === 'at,due,sup,v', menu);
    t('3-2 札の控えに氏名・番号が入らない', !/架空|901|902/.test(menu || ''), menu);
    /* 902 の入金を記録する */
    await p.evaluate(() => { const tr = Array.from(document.querySelectorAll('#invBody tr')).find((x) => x.cells[0].textContent === '902'); Array.from(tr.querySelectorAll('button')).find((b) => b.textContent === '入金を記録').click(); });
    t('2-1 入金の窓が開き、額は請求額で始まる', await p.evaluate(() => !document.getElementById('payForm').hidden && document.getElementById('payAmt').value === '1500' && document.getElementById('payDue').value === '2026-12-20'));
    await wide(p, '入金の窓', '#invCard');
    await p.fill('#payPaid', '2026-12-12');
    /* 方法を選ばずに保存すると止まる */
    await p.evaluate(() => { const r = document.querySelector('input[name="payMethod"][value=""]'); if (r) r.checked = true; });
    await p.click('#paySave');
    t('2-2 方法を選ばないと送らずに理由を出す', await p.evaluate(() => !document.getElementById('payFormState').hidden && /方法を選んでください/.test(document.getElementById('payFormState').textContent) && !window.__db.calls.some((c) => c[0] === 'sup_payment_put')));
    await p.click('label[for="payM_transfer"]');
    await p.click('#paySave');
    await p.waitForFunction(() => window.__db.calls.some((c) => c[0] === 'sup_payment_put'), null, { timeout: 5000 });
    const put = await p.evaluate(() => window.__db.calls.find((c) => c[0] === 'sup_payment_put')[1]);
    t('2-3 送るのは決まった7項目だけ', Object.keys(put).sort().join() === 'p_amount,p_due,p_method,p_paid,p_resident,p_src,p_ym' && put.p_ym === '2026-11' && put.p_resident === '902' && put.p_paid === '2026-12-12' && put.p_method === 'transfer' && put.p_amount === 1500 && put.p_src === 'hand' && put.p_due === '2026-12-20', put);
    await p.waitForFunction(() => { const tr = Array.from(document.querySelectorAll('#invBody tr')).find((x) => x.cells[0].textContent === '902'); return tr && /✓ 振込/.test(tr.textContent); }, null, { timeout: 5000 });
    t('2-4 保存の後、欄が ✓ 振込・日付・額に変わる', /✓ 振込　2026\/12\/12　/.test(await cellOf(p, '902') || ''), await cellOf(p, '902'));
    t('2-5 窓は閉じる', await p.evaluate(() => document.getElementById('payForm').hidden));

    console.log('— 4. 月ごとの表 —');
    t('4-0 月ごとの表は画面だけ（印刷しない）', await p.evaluate(() => document.getElementById('payCard').classList.contains('noprint') && !document.getElementById('payCard').hidden));
    await p.fill('#payFrom', '2026-10');
    await p.fill('#payTo', '2026-12');
    await p.click('#payLoad');
    await p.waitForFunction(() => ST.payListMode === 'ok' && !document.getElementById('payMain').hidden, null, { timeout: 5000 });
    const rows = await p.evaluate(() => Array.from(document.querySelectorAll('#payMonths tr')).map((tr) => Array.from(tr.cells).map((c) => c.textContent)));
    const nov = rows.find((r) => /11月/.test(r[0]));
    t('4-1 11月の行: 2通・請求 4,500・入金 1,500・未入金 3,000・過ぎた 1', nov && nov[1] === '2' && /4,500/.test(nov[2]) && /1,500/.test(nov[3]) && /3,000/.test(nov[4]) && /1/.test(nov[5]), rows);
    t('4-2 月は新しい順に3か月', rows.length === 3 && /12月/.test(rows[0][0]) && /10月/.test(rows[2][0]), rows.map((r) => r[0]));
    const od = await p.evaluate(() => Array.from(document.querySelectorAll('#payOverBody tr')).map((tr) => tr.textContent));
    t('4-3 予定日を過ぎた一覧に 901 の氏名が出る（画面だけ）', od.length === 1 && /901/.test(od[0]) && /架空 一郎/.test(od[0]), od);
    await wide(p, '月ごとの表', '#payCard');

    console.log('— 5. freee の入金の CSV —');
    /* 901 の予定に「口座振替」を入れておく（方法の既定がそれになるか） */
    await p.evaluate(() => { window.__db.pay['2026-11|901'].method = 'debit'; });
    await p.click('#payLoad');
    await p.waitForFunction(() => ST.payListMode === 'ok' && window.__db.calls.filter((c) => c[0] === 'sup_payment_list').length >= 4, null, { timeout: 5000 });
    const csv = '取引日,取引内容,入金額,出金額,摘要\n2026-12-12,振込,3000,,カクウ イチロウ\n2026-12-12,振込,9999,,別の入金\n2026-12-11,引落,,500,出金\n';
    await p.setInputFiles('#payCsv', { name: 'freee.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await p.waitForFunction(() => document.querySelectorAll('#payCsvBody tr').length > 0, null, { timeout: 5000 });
    const cs = await p.evaluate(() => Array.from(document.querySelectorAll('#payCsvBody tr')).map((tr) => ({
      text: tr.textContent, cb: (tr.querySelector('input[type=checkbox]') || {}).checked, dis: (tr.querySelector('input[type=checkbox]') || {}).disabled,
      opts: Array.from((tr.querySelector('select') || { options: [] }).options).map((o) => o.textContent),
      method: (tr.querySelectorAll('select')[1] || {}).value })));
    t('5-1 入金の2行だけが並ぶ（出金は出ない）', cs.length === 2, cs.map((x) => x.text));
    const hit = cs.find((x) => /3,000/.test(x.text));
    t('5-2 3,000円の行は 901 が候補・✔︎は初め外れている', hit && hit.cb === false && hit.dis === false && hit.opts.some((o) => /901.*架空 一郎/.test(o)), hit);
    t('5-2b 方法の既定は予定に入れた方法（口座振替）', hit && hit.method === 'debit', hit && hit.method);
    await wide(p, 'CSVの候補', '#payCard');
    const miss = cs.find((x) => /9,999/.test(x.text));
    t('5-3 当てられない行は✔︎できない', miss && miss.dis === true && /当てられる請求書がありません/.test(miss.opts.join()), miss);
    /* ✔︎を付けずに取り込むと止まる */
    await p.click('#payCsvImport');
    t('5-4 ✔︎が無いと送らない', await p.evaluate(() => /✔︎を付けた行がありません/.test(document.getElementById('payCsvState').textContent) && window.__db.calls.filter((c) => c[0] === 'sup_payment_put').length === 1));
    await p.evaluate(() => { const tr = Array.from(document.querySelectorAll('#payCsvBody tr')).find((x) => /3,000/.test(x.textContent)); const cb = tr.querySelector('input[type=checkbox]'); cb.click(); });
    await p.click('#payCsvImport');
    await p.waitForSelector('.sud-dlg .sud-btn.pri', { timeout: 5000 });
    const ask = await p.evaluate(() => document.querySelector('.sud-dlg .sud-msg').textContent);
    t('5-5 取り込む前に窓で聞く', /1件の入金を記録に残します/.test(ask), ask);
    /* 時計を止めているので窓の『開いてすぐの押し間違いを捨てる』が効き続ける。初めに OK にある焦点で Enter を押す（人のキーボードの操作と同じ） */
    await p.focus('.sud-dlg .sud-btn.pri'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => window.__db.calls.filter((c) => c[0] === 'sup_payment_put').length === 2, null, { timeout: 5000 });
    const put2 = await p.evaluate(() => window.__db.calls.filter((c) => c[0] === 'sup_payment_put')[1][1]);
    t('5-6 送るのは ✔︎ の1件・src=csv・確かめた日は CSV の日付', put2.p_resident === '901' && put2.p_ym === '2026-11' && put2.p_paid === '2026-12-12' && put2.p_amount === 3000 && put2.p_src === 'csv' && put2.p_method === 'debit' && put2.p_due === '2026-12-10', put2);
    await p.waitForFunction(() => /1件を取り込みました/.test(document.getElementById('payCsvState').textContent), null, { timeout: 5000 });
    await p.waitForFunction(() => document.getElementById('payOverNone') && !document.getElementById('payOverNone').hidden, null, { timeout: 5000 });
    t('5-7 取り込んだ後、過ぎた一覧が空になり、札の控えも空になる', await p.evaluate(() => { try { return JSON.parse(localStorage.getItem('sup_menu_due')).due.length === 0; } catch (e) { return false; } }));
    const keys = await p.evaluate(() => Object.keys(localStorage).filter((k) => /sup|pay|csv/i.test(k)));
    t('5-8 CSV の中身を端末に残さない（残すのは札の控えと画面の状態だけ）', keys.every((k) => k === 'sup_menu_due' || !/pay|csv/i.test(k)), keys);
    t('5-9 画面のエラー 0', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('— 7. ✔︎の後に手で確かめた請求書は取り込まない —');
  {
    const { p, ctx, errors } = await open();
    await p.waitForFunction(() => ST.payMode === 'ok' && document.querySelectorAll('#invBody tr').length === 2, null, { timeout: 10000 });
    await p.fill('#payFrom', '2026-11'); await p.fill('#payTo', '2026-11');
    await p.click('#payLoad');
    await p.waitForFunction(() => ST.payListMode === 'ok', null, { timeout: 5000 });
    const csv = '取引日,入金額,摘要\n2026-12-12,3000,カクウ\n';
    await p.setInputFiles('#payCsv', { name: 'freee.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await p.waitForFunction(() => document.querySelectorAll('#payCsvBody tr').length === 1, null, { timeout: 5000 });
    await p.evaluate(() => document.querySelector('#payCsvBody input[type=checkbox]').click());
    t('7-1 ✔︎が付いた', await p.evaluate(() => document.querySelector('#payCsvBody input[type=checkbox]').checked));
    /* 同じ 901 を「入金を記録」から現金・別の日で確かめる */
    await p.evaluate(() => { const tr = Array.from(document.querySelectorAll('#invBody tr')).find((x) => x.cells[0].textContent === '901'); Array.from(tr.querySelectorAll('button')).find((b) => b.textContent === '入金を記録').click(); });
    await p.fill('#payPaid', '2026-12-11');
    await p.click('label[for="payM_cash"]');
    await p.click('#paySave');
    await p.waitForFunction(() => window.__db.calls.filter((c) => c[0] === 'sup_payment_put').length === 1 && window.__db.calls.filter((c) => c[0] === 'sup_payment_list').length >= 3, null, { timeout: 5000 });
    await p.waitForFunction(() => { const cb = document.querySelector('#payCsvBody input[type=checkbox]'); return cb && cb.disabled; }, null, { timeout: 5000 });
    t('7-2 読み直した後、その行の✔︎は外れて押せない', await p.evaluate(() => { const cb = document.querySelector('#payCsvBody input[type=checkbox]'); return !cb.checked && cb.disabled; }));
    await p.click('#payCsvImport');
    t('7-3 取り込んでも送らない（手で確かめた記録を上書きしない）', await p.evaluate(() => window.__db.calls.filter((c) => c[0] === 'sup_payment_put').length === 1 && window.__db.pay['2026-11|901'].method === 'cash' && /✔︎を付けた行がありません/.test(document.getElementById('payCsvState').textContent)));
    t('7-4 画面のエラー 0', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('— 9. 画面を読み直す前に別の端末で確かめた入金は、CSV の取り込みで上書きしない（統合 0217） —');
  {
    const { p, ctx, errors } = await open();
    await p.waitForFunction(() => ST.payMode === 'ok' && document.querySelectorAll('#invBody tr').length === 2, null, { timeout: 10000 });
    await p.fill('#payFrom', '2026-11'); await p.fill('#payTo', '2026-11');
    await p.click('#payLoad');
    await p.waitForFunction(() => ST.payListMode === 'ok', null, { timeout: 5000 });
    const csv = '取引日,入金額,摘要\n2026-12-12,3000,カクウ\n2026-12-13,1500,カクウ\n';
    await p.setInputFiles('#payCsv', { name: 'freee.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
    await p.waitForFunction(() => document.querySelectorAll('#payCsvBody tr').length === 2, null, { timeout: 5000 });
    await p.evaluate(() => document.querySelectorAll('#payCsvBody input[type=checkbox]').forEach((cb) => cb.click()));
    t('9-1 2行とも✔︎が付いた', await p.evaluate(() => Array.from(document.querySelectorAll('#payCsvBody input[type=checkbox]')).every((cb) => cb.checked)));
    /* 別の端末が 901 を現金・12/11 で確かめた（この画面は読み直していない） */
    await p.evaluate(() => { window.__db.pay['2026-11|901'] = { due: '2026-12-10', paid: '2026-12-11', method: 'cash', amount: 3000, src: 'hand' }; });
    await p.click('#payCsvImport');
    await p.waitForSelector('.sud-dlg .sud-btn.pri', { timeout: 5000 });
    await p.focus('.sud-dlg .sud-btn.pri'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => /件を取り込みました/.test(document.getElementById('payCsvState').textContent), null, { timeout: 5000 });
    const st = await p.evaluate(() => ({ cls: document.getElementById('payCsvState').className, text: document.getElementById('payCsvState').textContent }));
    t('9-2 902 だけ取り込み、901 は「別の端末で確かめ済み」と分けて出す（取り込めなかった数には入れない）',
      /1件を取り込みました/.test(st.text) && /1件は別の端末ですでに入金を確かめていたため、取り込みませんでした/.test(st.text) && !/取り込めませんでした/.test(st.text), st);
    t('9-3 901 の記録は別の端末の値のまま（上書きしない）・902 は CSV の値', await p.evaluate(() => window.__db.pay['2026-11|901'].method === 'cash' && window.__db.pay['2026-11|901'].paid === '2026-12-11'
      && window.__db.pay['2026-11|902'].paid === '2026-12-13' && window.__db.pay['2026-11|902'].src === 'csv'));
    t('9-4 画面のエラー 0', errors.length === 0, errors);
    await ctx.close();
  }

  console.log('— 6. 入金の関数が無い時 —');
  {
    const { p, ctx, errors } = await open({ nofn: true });
    await p.evaluate(() => localStorage.setItem('sup_menu_due', JSON.stringify({ v: 1, at: '2026-12-12', sup: true, due: ['2026-12-01'] })));
    await p.evaluate(() => { ST.invGen += 1; invLoadHandover(); });
    await p.waitForFunction(() => ST.invHoMode === 'ok' && ST.payMode === 'nofn', null, { timeout: 10000 });
    const c = await cellOf(p, '901');
    t('6-1 入金の欄は「—」・渡した控えの欄はそのまま', c === '—' && await p.evaluate(() => /✓ 手渡し/.test(document.getElementById('invBody').textContent)), c);
    t('6-2 準備中の知らせを出す', await p.evaluate(() => /入金の記録は、まだ準備中です/.test(document.getElementById('invHoNote').textContent)));
    t('6-3 札の控えは消える', await p.evaluate(() => localStorage.getItem('sup_menu_due') === null));
    t('6-4 画面のエラー 0', errors.length === 0, errors);
    await ctx.close();
  }
} catch (e) {
  fail++;
  console.log('  ✗ 途中で止まりました: ' + String(e && e.message || e).slice(0, 400));
} finally {
  await browser.close();
  srv.close();
}
console.log(`────────── 合計: ${pass} 件成功 / ${fail} 件失敗 ──────────`);
process.exit(fail ? 1 : 0);
