/* check/res_svc_e2e.mjs — 入居者マスタの「💴 自費サービス」の窓（rm-svc.js・2026-12-25 代表者の指示）を、本物の画面と架空データで通して確かめる。
 *
 *   node check/res_svc_e2e.mjs [絵を置くフォルダ]
 *
 * 確かめること（通信は全部横取りし、外へは出ない。共通 DB の口はこの試験の偽物が、版つきの表を1つ持って答える）:
 *   1. 事務所・管理者には入口が人数つきで出て、窓に在籍者全員が並び、単価と今月の合計が出る。現場のアカウントには出さず、口も呼ばない
 *   2. チェック・回数・トロミ・月を入れると合計がその場で変わり、「変えた n名を保存」で1人ずつ送る。送るのは番号と使用・額・月だけ（氏名を送らない）
 *   3. 分数と回数の入れ替えで値が変わらない（15分で割り切れない分も、触らなければそのまま）
 *   4. ほかの画面で先に変わっていた時は「保存しました」と出さず、今の保存を見せ、もう一度押すと上書きできる
 *   5. 答えだけ受け取れなかった時は「確かめられませんでした」と出し、もう一度押して同じ値が入っていれば保存済みとして扱う
 *   6. 読めない数は送らずに直す所を出す
 *   6c. 入れた後で内容が変わった時は「◯月分から変わる」が既定で前の月の内容が残り、「入れ間違いを直す」なら今の内容を直す・いつからの月だけも動かせる・退居した方は下に出て直せる
 *   7. 単価を「◯月分から」足せて前の単価が残る・直せる・単価が無い施設では額を0円と出さない
 *   8. 保存していない入力がある時の「閉じる」は確かめる・端末に何も残さない・iPhone 幅で横にはみ出さない・押す所44px・画面のエラー 0
 * ★架空データだけ（CLAUDE.md §2-1）。 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const OUT = process.argv[2] || '';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const SAMPLE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

/* 共通 DB の口と同じ決まりで足す・直す（L は from の古い順） */
function store(L, row, a) {
  const cur = L[L.length - 1], prev = L[L.length - 2], ver = L.reduce((n, x) => n + x.rev, 0);
  if (a.p_ver !== ver) return { ok: false, error: 'conflict', rows: L };
  const same = (r) => cur && Object.keys(row).every((k) => cur[k] === r[k]);
  if (cur && !a.p_new && same(row)) return { ok: true, written: false, ver };   // 同じ内容は書かず、版も上げない（統合 0260 と同じ）
  if (!cur || a.p_new) { if (cur && row.from <= cur.from) return { ok: false, error: 'badmonth' }; L.push(Object.assign(row, { rev: 1 })); }
  else { if (prev && row.from <= prev.from) return { ok: false, error: 'badmonth' }; L[L.length - 1] = Object.assign(row, { rev: cur.rev + 1 }); }
  return { ok: true, written: true, ver: ver + 1 };
}
async function open(o) {
  o = Object.assign({ role: 'admin', width: 1360, rates: [{ from: '2000-01', ex: 12000, me: 8000, ti: 5000, unit: 500, tax: 10, rev: 1 }] }, o || {});
  const ctx = await browser.newContext({ viewport: { width: o.width, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', deviceScaleFactor: OUT ? 2 : 1 });
  const db = { rates: o.rates, rows: o.rows || {}, calls: [], ids: [], drop: null, race: null };
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    const res = fx.respond(body);
    if (body.action === 'getRoster' && res && res.roster) db.ids = res.roster.filter((r) => r.active !== false).map((r) => String(r.id));
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  await ctx.route(/\/rest\/v1\/(rpc\/my_account|rpc\/app_access_mine|allowed_accounts)/, (route) => {
    const u = route.request().url();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const v = /my_account/.test(u) ? { role: o.role, mfa: o.role === 'admin' } : (/allowed_accounts/.test(u) ? { role: o.role, label: '' } : { ok: true, role: o.role, rules: null, mine: null, updatedAt: null });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  });
  await ctx.route(SB + '/rest/v1/rpc/res_svc_*', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = route.request().url().split('/rpc/')[1].split('?')[0];
    const a = JSON.parse(route.request().postData() || '{}');
    db.calls.push({ name, a });
    let v;
    if (name === 'res_svc_count') v = { ok: true, ver: 1, n: Object.values(db.rows).filter((x) => { const r = x.filter((y) => y.from <= '2027-01').pop(); return r && r.active && (r.ex || r.me || r.ti || r.mi || r.to); }).length };
    else if (name === 'res_svc_list') v = { ok: true, ver: 1, ym: '2027-01', rates: db.rates, people: db.ids.map((rid, i) => ({ rid, tk: i === 1 })), rows: Object.values(db.rows).flat() };
    else if (name === 'res_svc_put') {
      if (db.race) { db.race(); db.race = null; }
      const L = db.rows[a.p_resident] || (db.rows[a.p_resident] = []), row = { rid: a.p_resident, active: a.p_resident !== 'R99', from: a.p_from, ex: a.p_ex, me: a.p_me, ti: a.p_ti, mi: a.p_mi, to: a.p_to, ty: a.p_ty };
      v = store(L, row, a);
      if (db.drop) { db.drop = null; return route.abort(); }   // 書けたが答えが届かない
    } else {
      v = store(db.rates, { from: a.p_from, ex: a.p_ex, me: a.p_me, ti: a.p_ti, unit: a.p_unit, tax: a.p_tax }, a);
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  });
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e_init')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e_init', '1'); } }, fx.storage);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 160)));
  await p.goto(srv.url + '/resident-master.html', { waitUntil: 'load' });
  if (!o.gate) await p.waitForFunction(() => window.roster && roster.length > 0 && typeof revSt_ !== 'undefined' && revSt_ !== 'wait', null, { timeout: 20000 });
  const go = async () => { await p.waitForSelector('#svcOpen', { state: 'visible', timeout: 20000 }); await p.click('#svcOpen'); await p.waitForSelector('#rsvSave', { state: 'visible', timeout: 15000 }); };
  const txt = (s) => p.textContent(s);
  const q = (i, k) => `#rsvR_${i} [data-k="${k}"]`;
  const rid = (i) => p.getAttribute(q(i, 'ex'), 'data-rsv');
  const puts = () => db.calls.filter((c) => c.name === 'res_svc_put');
  const saved = () => p.waitForFunction(() => { const m = document.getElementById('rsvSMsg'); return m && m.textContent && !/保存しています/.test(m.textContent); }, null, { timeout: 15000 });
  const save = async () => { await p.click('#rsvSave'); await p.waitForTimeout(50); await saved(); };
  const shot = async (n) => { if (OUT) await p.screenshot({ path: path.join(OUT, n + '.png') }); };
  return { ctx, p, db, errs, go, txt, q, rid, puts, save, shot };
}

try {
  {
    const w = await open(), { p, db, txt, q } = w;
    await w.go();
    const n = await p.locator('#rsvBody tbody tr:not(.rsv-st)').count();
    t('1. 在籍者全員が並び、単価と今月の合計（0名）が出る', n === db.ids.length && n > 10 && /排泄ケア 12,000円/.test(await txt('#rsvRates')) && /2027年1月）使う方 0名・合計 0円/.test(await txt('#rsvHead')), [n, await txt('#rsvHead')]);
    t('1b. 何も変えていない時は保存を押せない', await p.isDisabled('#rsvSave'));
    t('1c. トロミの記載があるのに未確認の方だけに知らせが出る', await p.locator('.rsv-st:not([hidden])').count() === 1 && /トロミの記載があります/.test(await txt('.rsv-st:not([hidden])')));
    t('1d. トロミを「使う」にするまで月額は打てない', await p.isDisabled(q(0, 'ty')));
    const names = await p.evaluate(() => [...document.querySelectorAll('.rsv-name')].map((e) => e.textContent));
    await p.check(q(0, 'ex')); await p.check(q(0, 'me')); await p.fill(q(0, 'mi'), '4'); await p.selectOption(q(0, 'to'), 'y'); await p.fill(q(0, 'ty'), '３,０００');
    t('2. 入れるとその場で合計が変わる（13,200＋8,800＋2,200＋3,000）', await txt('#rsvT_0') === '27,200円' && /＝ 60分/.test(await txt('#rsvM_0')) && /使う方 1名・合計 27,200円/.test(await txt('#rsvHead')), [await txt('#rsvT_0'), await txt('#rsvHead')]);
    await p.check(q(2, 'ti')); await p.selectOption(q(2, 'from'), '2027-02');
    t('2b. 来月からの方は今月の合計に入れず、そう出す', /使う方 1名/.test(await txt('#rsvHead')) && /これから始まる分/.test(await txt('#rsvS_2')) && await txt('#rsvSave') === '変えた 2名を保存', [await txt('#rsvS_2')]);
    await w.shot('pc-1-input');
    await w.save();
    const pu = w.puts();
    t('2c. 変えた2名だけを送り、番号・使用・額・月だけを送る', pu.length === 2 && JSON.stringify(pu[0].a) === JSON.stringify({ p_resident: await w.rid(0), p_from: '2000-01', p_new: true, p_ex: true, p_me: true, p_ti: false, p_mi: 60, p_to: true, p_ty: 3000, p_ver: 0 })
      && pu[1].a.p_from === '2027-02' && !names.some((x) => JSON.stringify(db.calls).includes(x)), pu);
    t('2d. 「2名を保存しました。」と出て、保存のボタンは押せなくなる', await txt('#rsvSMsg') === '2名を保存しました。' && await p.isDisabled('#rsvSave') && /保存しました/.test(await txt('#rsvS_0')));

    /* 3 分と回 */
    await p.check('input[name="rsvUnit"][value="fun"]');
    t('3. 分数に替えると 60 と出る・変えた扱いにならない', await p.inputValue(q(0, 'mi')) === '60' && await p.isDisabled('#rsvSave'));
    await p.fill(q(0, 'mi'), '50'); await w.save();
    await p.check('input[name="rsvUnit"][value="kai"]');
    t('3b. 50分を回数で見ると 4回・＝50分のままで、変えた扱いにならない', w.puts()[2].a.p_mi === 50 && w.puts()[2].a.p_new === false && db.rows[await w.rid(0)].length === 1 && await p.inputValue(q(0, 'mi')) === '4' && /＝ 50分/.test(await txt('#rsvM_0')) && await p.isDisabled('#rsvSave'), [w.puts()[2].a, await txt('#rsvM_0')]);

    /* 4 先に変わっていた */
    const r0 = await w.rid(0);
    db.race = () => { Object.assign(db.rows[r0][0], { ty: 9999, rev: db.rows[r0][0].rev + 1 }); };
    await p.fill(q(0, 'ty'), '3500'); await w.save();
    t('4. 先に変わっていた時は保存済みと出さず、今の保存を見せて入力を残す', /先に変わって/.test(await txt('#rsvS_0')) && /9,999円/.test(await txt('#rsvS_0')) && /残り 1名は保存していません/.test(await txt('#rsvSMsg')) && await p.inputValue(q(0, 'ty')) === '3500' && db.rows[r0][0].ty === 9999, [await txt('#rsvS_0'), await txt('#rsvSMsg')]);
    await w.shot('pc-2-conflict');
    await w.save();
    t('4b. もう一度押すと上書きできる', db.rows[r0][0].ty === 3500 && db.rows[r0].length === 1 && /1名を保存しました/.test(await txt('#rsvSMsg')));

    /* 5 答えが届かない */
    db.drop = true; await p.check(q(3, 'ex')); await p.check(q(4, 'ex'));
    const c0 = w.puts().length; await w.save();
    t('5. 答えが届かない時は「確かめられませんでした」と出し、次の方は送らない', /確かめられませんでした/.test(await txt('#rsvS_3')) && w.puts().length === c0 + 1 && /残り 2名/.test(await txt('#rsvSMsg')), [await txt('#rsvSMsg')]);
    await w.save();
    t('5b. もう一度押すと、届いていた分は保存済みとして扱い、残りも送る', /2名を保存しました/.test(await txt('#rsvSMsg')) && db.rows[await w.rid(3)][0].rev === 1 && db.rows[await w.rid(4)][0].ex === true, [await txt('#rsvSMsg')]);

    /* 6 読めない数・逆の月 */
    const c1 = w.puts().length;
    await p.fill(q(5, 'mi'), 'abc');
    t('6. 読めない数は直す所を出す・合計は — ', /数字で入れてください/.test(await txt('#rsvS_5')) && await txt('#rsvT_5') === '—');
    await w.save();
    t('6b. 読めない数の方は送らない', w.puts().length === c1 && /残り 1名/.test(await txt('#rsvSMsg')));

    /* 8 閉じる */
    await p.click('#svcClose');
    await p.waitForSelector('.sud-box, #sudBox, dialog[open], [role="alertdialog"]', { state: 'visible', timeout: 5000 }).catch(() => null);
    t('8. 保存していない入力がある時は、閉じる前に確かめる（まだ開いている）', await p.evaluate(() => document.getElementById('mSvc').classList.contains('on')) && await p.evaluate(() => /閉じると消えます/.test(document.body.innerText)));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    t('8b. やめると開いたまま・入力も残る', await p.inputValue(q(5, 'mi')) === 'abc');
    await p.fill(q(5, 'mi'), '');

    /* 7 単価 */
    await p.click('#rsvREdit'); 
    t('7a. 単価は「2027年1月分から変わる」が既定で、「前の月も直る」を選べる', await p.isChecked('input[name="rsvMode_rate"][value="new"]') && /2027年1月分から変わる/.test(await txt('#rsvRates')));
    await p.check('input[name="rsvMode_rate"][value="edit"]'); await p.fill('[data-rsv-rate="unit"]', '700'); await p.click('#rsvRSave');
    await p.waitForFunction(() => /単価を保存しました/.test(document.getElementById('rsvRates').textContent), null, { timeout: 8000 });
    t('7. 単価を直すと合計も変わる（自費支援 4回 × 700 × 1.1 ＝ 3,080）', db.rates.length === 1 && db.rates[0].unit === 700 && await txt('#rsvT_0') === '28,580円', await txt('#rsvT_0'));
    await w.shot('pc-3-saved');
    await p.click('#svcClose');
    await p.waitForFunction(() => !document.getElementById('mSvc').classList.contains('on') && /自費サービス（3名）/.test(document.getElementById('svcOpen').textContent), null, { timeout: 8000 }).catch(() => null);
    t('8c. 閉じると中身を捨て、入口の人数を読み直す（来月から始まる1名は数えない）', await p.evaluate(() => document.getElementById('rsvBody').innerHTML === '') && /自費サービス（3名）/.test(await txt('#svcOpen')), await txt('#svcOpen'));
    const kept = await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)) + location.href);
    t('8d. 端末・住所に自費サービスの値を残さない', !/res_svc|rsv|3500|28,?580|排泄ケアパック/.test(kept));
    await w.go();
    t('8e. もう一度開くと保存した値が出る', await p.isChecked(q(0, 'ex')) && await p.inputValue(q(0, 'ty')) === '3500' && await p.inputValue(q(2, 'from')) === '2027-02');
    t('8f. 画面のエラー 0 件', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
  {
    const row = (o) => Object.assign({ active: true, from: '2000-01', ex: false, me: false, ti: false, mi: 0, to: null, ty: 0, rev: 1 }, o);
    const w = await open({ rows: { R01: [row({ rid: 'R01', ex: true, to: true, ty: 1000 })], R02: [row({ rid: 'R02', me: true })], R99: [row({ rid: 'R99', active: false, ti: true })] } }), { p, db, txt } = w;
    await w.go();
    const ix = async (r) => (await p.getAttribute(`[data-rsv="${r}"][data-k="ex"]`, 'aria-label')) && p.evaluate((x) => document.querySelector(`[data-rsv="${x}"]`).closest('tr').id.slice(5), r);
    const a = await ix('R01'), b = await ix('R02'), z = await ix('R99'), last = await p.locator('#rsvBody tbody tr:not(.rsv-st)').count() - 1;
    t('6c. 退居した方は、入っている分だけがいちばん下に出て、今月の人数と合計には入らない', +z === last && /退居/.test(await txt('#rsvR_' + z)) && /使う方 2名・合計 23,000円/.test(await txt('#rsvHead')), [z, last, await txt('#rsvHead')]);
    await p.uncheck(w.q(a, 'ex')); await p.fill(w.q(a, 'ty'), '1200');
    t('6d. 前から入っている方の内容を変えると、「2027年1月分から変わる（前の月はそのまま）」が既定になり、前の内容を出す', await p.inputValue(w.q(a, 'from')) === '2027-01' && await p.isChecked(`input[name="rsvMode_${a}"][value="new"]`) && /前の内容: 前から 排泄ケアパック・トロミ 1,000円/.test(await txt('#rsvS_' + a)) && /合計 10,000円/.test(await txt('#rsvHead')), [await txt('#rsvS_' + a), await txt('#rsvHead')]);
    await w.shot('pc-4-change');
    await p.check(w.q(a, 'ex')); await p.fill(w.q(a, 'ty'), '1000');
    t('6e. 元の内容に戻すと、選びも月も元に戻り、変えた扱いにならない', await p.inputValue(w.q(a, 'from')) === '2000-01' && await p.isDisabled('#rsvSave') && await p.locator(`input[name="rsvMode_${a}"]`).count() === 0);
    await p.uncheck(w.q(a, 'ex'));
    await p.selectOption(w.q(a, 'from'), '2000-01');
    t('6f. 前の内容と重なる月は選んでも送らず、直す所を出す', /「前から」より後の月/.test(await txt('#rsvS_' + a)), await txt('#rsvS_' + a));
    await p.selectOption(w.q(a, 'from'), '2027-02'); await p.check(w.q(b, 'ti')); await p.check(`input[name="rsvMode_${b}"][value="edit"]`);
    t('6g. 来月からの変更は、今月の合計を今の内容のまま出す・「直す」は今の内容に入る', /合計 28,500円/.test(await txt('#rsvHead')) && await p.inputValue(w.q(b, 'from')) === '2000-01', await txt('#rsvHead'));
    await w.save();
    t('6h. 「変わる」は行が増えて前の月の内容が残り、「直す」は行が増えない', db.rows.R01.length === 2 && db.rows.R01[0].ex === true && db.rows.R01[1].from === '2027-02' && db.rows.R01[1].ex === false && db.rows.R02.length === 1 && db.rows.R02[0].ti === true && /2名を保存しました/.test(await txt('#rsvSMsg')), db.rows);
    await p.selectOption(w.q(a, 'from'), '2027-03'); await p.uncheck(w.q(z, 'ti')); await p.check(`input[name="rsvMode_${z}"][value="edit"]`); await w.save();
    t('6i. いつからの月だけを動かせる・退居した方も直せる', db.rows.R01.length === 2 && db.rows.R01[1].from === '2027-03' && db.rows.R99.length === 1 && db.rows.R99[0].ti === false, db.rows);
    await p.click('#rsvREdit'); await p.selectOption('[data-rsv-rfrom]', '2027-04'); await p.fill('[data-rsv-rate="me"]', '9000'); await p.click('#rsvRSave');
    await p.waitForFunction(() => /単価を保存しました/.test(document.getElementById('rsvRates').textContent), null, { timeout: 8000 });
    t('7d. ◯月分からの単価を足すと、前の単価が残り、今月の合計は変わらない', db.rates.length === 2 && db.rates[0].me === 8000 && db.rates[1].from === '2027-04' && /2027年4月分から/.test(await txt('#rsvRates')) && /合計 28,500円/.test(await txt('#rsvHead')), [db.rates, await txt('#rsvHead')]);
    /* 反証レビューの指摘（操作の順番で前の月の内容が消えない） */
    await p.check(w.q(b, 'ex'));
    t('6j. この窓で「直す」で保存した方も、次に内容を変えると「◯月分から変わる」が既定になる', await p.isChecked(`input[name="rsvMode_${b}"][value="new"]`) && await p.inputValue(w.q(b, 'from')) === '2027-01', await txt('#rsvS_' + b));
    await p.uncheck(w.q(b, 'ex'));
    await p.selectOption(w.q(b, 'from'), '2027-02');
    t('6k. 今の内容の「いつから」だけを後の月へ動かすと、間の月がどうなるかを出す', /2027年1月分までは使用なしになります/.test(await txt('#rsvS_' + b)), await txt('#rsvS_' + b));
    await p.check(w.q(b, 'ex')); await w.save();
    t('6l. 先に月を選んでから内容を変えても、前の月の内容は残る', db.rows.R02.length === 2 && db.rows.R02[0].from === '2000-01' && db.rows.R02[0].ex === false && db.rows.R02[0].me === true && db.rows.R02[1].from === '2027-02' && db.rows.R02[1].ex === true, db.rows.R02);
    const rs = async () => { await p.click('#rsvRSave'); await p.waitForFunction(() => { const x = document.querySelector('#rsvRates .rsv-msg'); return x && !/保存しています/.test(x.textContent); }, null, { timeout: 8000 }); return txt('#rsvRates'); };
    await p.click('#rsvREdit'); await p.check('input[name="rsvMode_rate"][value="edit"]'); await rs();
    await p.click('#rsvREdit'); await p.check('input[name="rsvMode_rate"][value="edit"]'); await p.fill('[data-rsv-rate="me"]', '9100');
    const rr = await rs();
    t('7e. 何も変えずに単価を保存した後も、次の単価の保存が断られない', /単価を保存しました/.test(rr) && db.rates[1].me === 9100, rr);
    await p.click('#rsvREdit'); await p.check('input[name="rsvMode_rate"][value="edit"]');
    t('7f. 単価の保存の間は、入居者の行を押せない', await p.evaluate((sel) => { document.getElementById('rsvRSave').click(); return document.querySelector(sel).disabled; }, w.q(b, 'me')));
    await p.waitForFunction((sel) => !document.querySelector(sel).disabled, w.q(b, 'me'), { timeout: 8000 });
    t('8f2. 画面のエラー 0 件', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
  {
    const w = await open({ rates: [] }), { p, txt, q } = w;
    await w.go(); await p.check(q(0, 'ex'));
    t('7b. 単価が無い施設では、額を0円と出さず単価の入力を先に出す', /単価がまだ入っていません/.test(await txt('#rsvRates')) && await txt('#rsvT_0') === '—' && /合計 —/.test(await txt('#rsvHead')));
    for (const [k, v] of [['ex', '100'], ['me', '100'], ['ti', '100'], ['unit', '10']]) await p.fill(`[data-rsv-rate="${k}"]`, v);
    await p.click('#rsvRSave'); await p.waitForFunction(() => /単価を保存しました/.test(document.getElementById('rsvRates').textContent), null, { timeout: 8000 });
    t('7c. 単価を入れると額が出て、入力中のチェックは残る', await txt('#rsvT_0') === '110円' && await p.isChecked(q(0, 'ex')));
    await w.ctx.close();
  }
  {
    const w = await open({ role: 'office' }), { p, db } = w;
    await w.go(); await p.check(w.q(0, 'ex')); await p.click('#rsvSave');
    await p.waitForFunction(() => /1名を保存しました|保存しました/.test(document.getElementById('rsvBody').textContent), null, { timeout: 8000 }).catch(() => null);
    t('1f. 事務所のアカウントでも入口が出て、開いて保存できる。収支の見通しは今までどおり出さない', db.calls.some((c) => /res_svc_put/.test(JSON.stringify(c))) && await p.isVisible('#svcOpen') === true && !(await p.isVisible('.vtab[data-v="rev"]')), db.calls);
    await w.ctx.close();
  }
  {
    const w = await open({ role: 'field', gate: true }), { p, db } = w;   // 現場のアカウントは入居者マスタの画面そのものが開かない（SUAppGate）
    await p.waitForTimeout(2500);
    t('1e. 現場のアカウントには入口を出さず、口も呼ばない', !(await p.isVisible('#svcOpen')) && db.calls.length === 0, db.calls);
    await w.ctx.close();
  }
  for (const [name, width] of [['iphone', 390], ['ipad', 820], ['laptop', 1100]]) {
    const w = await open({ width }), { p } = w;
    await w.go(); await p.check(w.q(0, 'ex')); await p.selectOption(w.q(0, 'to'), 'y');
    const r = await p.evaluate(() => {
      const box = document.querySelector('#mSvc .box'), bx = box.getBoundingClientRect(), small = [], out = [], font = [];
      box.querySelectorAll('button,select,input,label.rsv-chk').forEach((e) => { const b = e.getBoundingClientRect(); if (!b.width) return; const lb = e.closest('label.rsv-chk') || e, q = lb.getBoundingClientRect();
        if (q.height < 43.5 || q.width < 43.5) small.push(e.id || e.outerHTML.slice(0, 80)); if (b.right > bx.right + 0.5 || b.left < bx.left - 0.5) out.push(e.outerHTML.slice(0, 80)); if (/^(text)$/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16) font.push(e.outerHTML.slice(0, 60)); });
      return { over: box.scrollWidth - box.clientWidth, small: small.slice(0, 3), out: out.slice(0, 3), font: font.slice(0, 3) };
    });
    t(`8g. ${name}（幅${width}）: 横のはみ出し 0・押す所44px・入力の文字16px`, r.over <= 0 && !r.small.length && !r.out.length && !r.font.length, r);
    await p.waitForTimeout(OUT ? 2500 : 0); await w.shot(name + '-1'); if (OUT) { await p.evaluate(() => document.getElementById('rsvR_1').scrollIntoView()); await w.shot(name + '-2'); }
    await w.ctx.close();
  }
} catch (e) { fail++; console.log('  ✗ 途中で止まりました: ' + (e && e.stack || e)); }
await browser.close(); await srv.close();
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
