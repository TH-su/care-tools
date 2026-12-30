/* check/res_cert_e2e.mjs — 入居者マスタの「認定の申請」の窓（rm-cert.js・本人指示 2026-12-30）を、本物の画面と架空データで通して確かめる。
 *
 *   node check/res_cert_e2e.mjs [絵を置くフォルダ]
 *
 * 確かめること（通信は全部横取りし、外へは出ない。共通 DB の口はこの試験の偽物が、版つきの行を持って答える）:
 *   1. 事務所には入口が数つきで出て、「申請がまだ」の方が並ぶ。現場のアカウントには出さず、口も呼ばない
 *   2. 申請した日と申請した人を入れて保存すると「申請がまだ」から外れる。送るのは番号・種類・日付・決まった語だけ（氏名を送らない）
 *   3. 認定調査の日・主治医意見書を頼んだ日・結果が届いた日・新しい介護度と期間を順に入れられる。結果だけでは保存できない
 *   4. ［認定期間の履歴へ入れる］で、その方の編集画面の介護度の変更履歴に1行が入る（入居者マスタは保存を押すまで変えない）
 *   5. ほかの方が先に直していた時は「保存しました」と出さず今の内容を出す。答えが届かない時は確かめられないと出す
 *   6. 区分変更の申請を新しく記録でき、取り消せる
 *   7. 保存していない入力がある時の「閉じる」は確かめる・端末に何も残さない・iPhone 幅で横にはみ出さない・押す所44px・画面のエラー 0
 *   8. メニューから窓を指して来た時（?open=cert）は窓が開く
 * ★架空データだけ（CLAUDE.md §2-1）。 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const OUT = process.argv[2] || '';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const SAMPLE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

const TODAY = '2027-04-10';
const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/* 在籍の方の認定の終わり（架空）: 2人目は10日後・3人目は56日後・ほかは先 */
const endOf = (i) => (i === 1 ? '2027-04-20' : i === 2 ? '2027-06-05' : '2028-03-31');
const people = (db) => db.ids.map((rid, i) => {
  const end = endOf(i), rows = [...db.rows.values()].filter((r) => r.rid === rid);
  const todo = end <= add(TODAY, 60) && !rows.some((r) => (r.kind === 'renew' && r.base === end) || (r.kind === 'change' && !r.result));
  return { rid, lv: '要介護' + (i % 5 + 1), start: add(end, -364), end, todo };
});
const view = (r) => Object.assign({}, r, { late: !r.result && add(r.applied, 30) <= TODAY, inHist: false });
function put(db, x) {
  if (x.del) { const c = db.rows.get(x.id); if (!c) return { ok: false, error: 'notfound' }; if (c.rev !== x.rev) return { ok: false, error: 'conflict', row: view(c) }; db.rows.delete(x.id); return { ok: true, deleted: true }; }
  const v = { by: x.by, applied: x.applied, survey: x.survey || '', doctor: x.doctor || '', result: x.result || '', lv: x.lv || '', start: x.start || '', end: x.end || '' };
  if (x.id) {
    const c = db.rows.get(x.id); if (!c) return { ok: false, error: 'notfound' };
    if (Object.keys(v).every((k) => c[k] === v[k])) return { ok: true, written: false, row: view(c) };
    if (c.rev !== x.rev) return { ok: false, error: 'conflict', row: view(c) };
    Object.assign(c, v, { rev: c.rev + 1 }); return { ok: true, written: true, row: view(c) };
  }
  const i = db.ids.indexOf(x.rid), base = x.kind === 'renew' ? endOf(i) : '';
  const dupe = [...db.rows.values()].find((r) => r.rid === x.rid && (x.kind === 'renew' ? r.kind === 'renew' && r.base === base : r.kind === 'change' && !r.result));
  if (dupe) return { ok: false, error: 'dup', row: view(dupe) };
  const r = Object.assign({ id: ++db.seq, rid: x.rid, kind: x.kind, base, rev: 1 }, v);
  db.rows.set(r.id, r); return { ok: true, written: true, row: view(r) };
}
async function open(o) {
  o = Object.assign({ role: 'admin', width: 1280, url: '/resident-master.html' }, o || {});
  const ctx = await browser.newContext({ viewport: { width: o.width, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', deviceScaleFactor: OUT ? 2 : 1 });
  const db = { rows: new Map(), seq: 0, calls: [], gas: [], ids: [], drop: false, race: null };
  await ctx.route(fx.match, async (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    db.gas.push((body.action || '') + ':' + (body.op || ''));
    const res = fx.respond(body);
    if (body.action === 'getRoster' && res && res.roster) db.ids = res.roster.filter((r) => r.active !== false).map((r) => String(r.id));
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) }).catch(() => null);
  });
  await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  await ctx.route(/\/rest\/v1\/(rpc\/my_account|rpc\/app_access_mine|allowed_accounts)/, (route) => {
    const u = route.request().url();
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const v = /my_account/.test(u) ? { role: o.role, mfa: o.role === 'admin' } : (/allowed_accounts/.test(u) ? { role: o.role, label: '' } : { ok: true, role: o.role, rules: null, mine: null, updatedAt: null });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  });
  await ctx.route(/\/rest\/v1\/rpc\/res_cert_app_\w+/, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = route.request().url().split('/rpc/')[1].split('?')[0], a = JSON.parse(route.request().postData() || '{}');
    db.calls.push({ name, a });
    const P = people(db), rows = [...db.rows.values()].map(view);
    let v;
    if (name === 'res_cert_app_count') v = { ok: true, ver: 1, todo: P.filter((x) => x.todo).length, late: rows.filter((r) => r.late).length };
    else if (name === 'res_cert_app_list') v = { ok: true, ver: 1, today: TODAY, people: P, rows };
    else {
      if (db.race) { db.race(); db.race = null; }
      v = put(db, a.p_row);
      if (db.drop) { db.drop = false; return route.abort(); }   // 書けたが答えが届かない
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  });
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e_init')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e_init', '1'); } }, fx.storage);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 160)));
  await p.goto(srv.url + o.url, { waitUntil: 'load' });
  if (o.role !== 'field') await p.waitForFunction(() => window.roster && roster.length > 0 && typeof revSt_ !== 'undefined' && revSt_ !== 'wait', null, { timeout: 20000 });
  else await p.waitForTimeout(2500);   // 現場のアカウントは役割の確かめで覆われる（名簿は読まれない）
  const ready = () => p.waitForSelector('#caBody .ca-tabs', { state: 'visible', timeout: 15000 });
  const go = async () => { await p.waitForSelector('#certOpen', { state: 'visible', timeout: 20000 }); await p.click('#certOpen'); await ready(); };
  const body = () => p.textContent('#caBody');
  const idle = async () => { await p.waitForFunction(() => { const m = document.querySelector('#caMsg'); return !m || !/保存しています/.test(m.textContent); }, null, { timeout: 15000 }); await p.waitForTimeout(250); return (await p.locator('#caMsg').count()) ? p.textContent('#caMsg') : ''; };
  const save = async () => { await p.click('#caSave'); return idle(); };
  const puts = () => db.calls.filter((c) => c.name === 'res_cert_app_put').map((c) => c.a.p_row);
  const row = (i) => p.locator(`[data-ca-open$=":${db.ids[i]}"]`);
  const shot = async (n) => { if (OUT) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(OUT, n + '.png') }); } };
  return { ctx, p, db, errs, go, ready, body, idle, save, puts, row, shot };
}

try {
  {
    const w = await open({ role: 'office' }), { p, db } = w;
    await p.waitForSelector('#certOpen', { state: 'visible', timeout: 20000 });
    await p.evaluate(() => RmCert.refresh());   // 名簿が届いた後の数で確かめる
    await p.waitForFunction(() => /まだ/.test(document.getElementById('certOpen').textContent), null, { timeout: 15000 }).catch(() => null);
    t('1. 入口は数つきで出る（絵文字なし）', await p.textContent('#certOpen') === '認定の申請（まだ2）', await p.textContent('#certOpen'));
    await w.go();
    t('1b. 申請がまだの方が、終わりの早い順に並ぶ', await p.locator('.ca-tbl tbody tr.ca-r').count() === 2 && /申請がまだ 2人/.test(await w.body()) && /4\/20（あと10日）/.test(await p.textContent('.ca-tbl tbody tr.ca-r:nth-child(1)')), await w.body());
    await w.shot('pc-0-first');

    /* 2 申請を記録する */
    await w.row(1).click();
    t('2. 開いた欄は申請した日から始まり、結果の無い間は新しい介護度と期間を打てない', await p.evaluate(() => document.activeElement.id) === 'caF_applied' && await p.isDisabled('#caF_lv') && await p.isDisabled('#caF_start'));
    t('2b. 申請した日だけでは保存しない（申請した人を求める）', /申請した日を入れてください/.test(await w.save()) && w.puts().length === 0);
    await p.fill('#caF_applied', '2027-04-05'); await p.selectOption('#caF_by', 'family');
    const m2 = await w.save(), s2 = w.puts()[0];
    t('2c. 保存できる・送るのは番号・種類・日付・決まった語だけ', /保存しました/.test(m2) && JSON.stringify(s2) === JSON.stringify({ rid: db.ids[1], kind: 'renew', by: 'family', applied: '2027-04-05', survey: '', doctor: '', result: '', lv: '', start: '', end: '' }), [m2, s2]);
    t('2d. 申請がまだから外れ、結果待ちになる・入口の数も減る', /申請がまだ 1人/.test(await w.body()) && /結果待ち/.test(await p.textContent('.ca-tbl tbody tr.ca-r.ca-k2')));
    await w.shot('pc-1-applied');

    /* 3 順に入れる */
    await p.fill('#caF_survey', '2027-04-08'); await p.fill('#caF_doctor', '2027-04-06');
    t('3. 認定調査の日と主治医意見書を頼んだ日を足せる', /保存しました/.test(await w.save()) && w.puts()[1].id === 1 && w.puts()[1].rev === 1 && w.puts()[1].survey === '2027-04-08' && !('rid' in w.puts()[1]), w.puts()[1]);
    await p.fill('#caF_result', '2027-04-09');
    t('3b. 結果が届いた日を入れると、新しい介護度と期間を打てる', !(await p.isDisabled('#caF_lv')) && !(await p.isDisabled('#caF_end')));
    t('3c. 結果だけでは保存しない', /新しい介護度を選んでください/.test(await w.save()) && w.puts().length === 2);
    await p.selectOption('#caF_lv', '要介護4'); await p.fill('#caF_start', '2027-04-21'); await p.fill('#caF_end', '2028-04-30');
    t('3d. 保存の前は履歴へ入れるボタンを出さない', await p.locator('#caHist').count() === 0);
    const m3 = await w.save();
    t('3e. 結果を保存すると「履歴へまだ」になり、履歴へ入れるボタンが出る', /保存しました/.test(m3) && await p.isVisible('#caHist') && /履歴へまだ/.test(await p.textContent('.ca-tbl tbody tr.ca-r.ca-k3')), m3);
    await w.shot('pc-2-result');

    /* 4 履歴へ入れる */
    const gasBefore = db.gas.length;
    await p.click('#caHist');
    await p.waitForSelector('#careHistList .fam-row', { state: 'visible', timeout: 20000 });
    const h = await p.evaluate(() => { const r = document.querySelector('#careHistList .fam-row'); const g = (k) => r.querySelector('[data-ck="' + k + '"]').value; return { v: g('value'), s: g('certStart'), e: g('certEnd'), c: g('changedAt'), n: g('note'), open: document.getElementById('mCert').classList.contains('on') }; });
    t('4. 窓を閉じて、その方の編集画面の介護度の変更履歴の先頭に入る', !h.open && h.v === '要介護4' && h.s === '2027-04-21' && h.e === '2028-04-30' && h.c === '2027-04-09' && /^更新認定/.test(h.n), h);
    t('4b. 入居者マスタへは書かない（読むだけ・保存は人が押す）', !db.gas.slice(gasBefore).some((a) => /save|update|put|write|apply|set|del/i.test(a)), db.gas.slice(gasBefore));
    await w.shot('pc-3-edit');
    t('4c. 画面のエラー 0', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
  {
    /* 5 先に変わっていた・答えが届かない */
    const w = await open({ role: 'admin' }), { p, db } = w;
    put(db, { rid: db.ids[1], kind: 'renew', by: 'cm', applied: '2027-03-01' });
    await w.go();
    t('5. 申請から30日たっても結果の無い申請は印を付けて上に出す', /30日結果なし/.test(await p.textContent('.ca-tbl tbody tr.ca-r.ca-k1')) && /30日たっても結果なし 1件/.test(await w.body()));
    await p.click('[data-ca-open="id:1"]').catch(() => null);
    if (!(await p.locator('#caForm').count())) await p.click('[data-ca-open="id:1"]');
    await p.fill('#caF_survey', '2027-03-10');
    db.race = () => { const c = db.rows.get(1); c.doctor = '2027-03-05'; c.rev = 2; };
    const m5 = await w.save();
    t('5b. ほかの方が先に直していた時は「保存しました」と出さず、今の内容を出す', /先に直していました/.test(m5) && !/保存しました/.test(m5) && await p.inputValue('#caF_doctor') === '2027-03-05' && await p.inputValue('#caF_survey') === '', m5);
    await p.fill('#caF_survey', '2027-03-10'); db.drop = true;
    const m6 = await w.save();
    t('5c. 答えが届かない時は、確かめられないと出して入力を残す', /確かめられませんでした/.test(m6) && await p.inputValue('#caF_survey') === '2027-03-10', m6);
    t('5d. もう一度押すと、同じ中身は保存済みとして扱う', /もう保存されています/.test(await w.save()));

    /* 6 区分変更 */
    t('6. 方を選ばずに押した時は進まない', await (async () => { await p.click('#caNew'); return (await p.locator('#caForm').count()) === 1 && !/区分変更の申請$/.test(await p.textContent('#caFH')); })());
    await p.click('[data-ca-open="id:1"]');
    await p.selectOption('#caNewRid', db.ids[5]); await p.click('#caNew');
    await p.fill('#caF_applied', '2027-04-02'); await p.selectOption('#caF_by', 'facility');
    const m7 = await w.save(), s7 = w.puts().slice(-1)[0];
    t('6b. 区分変更の申請を記録できる', /保存しました/.test(m7) && s7.kind === 'change' && s7.rid === db.ids[5] && s7.by === 'facility' && /区分変更/.test(await p.textContent('.ca-tbl tbody tr.ca-r.ca-k2')), [m7, s7]);
    t('6c. 結果待ちの区分変更がある方は、もう1つ記録する相手に出さない', await p.locator(`#caNewRid option[value="${db.ids[5]}"]`).count() === 0);
    await w.shot('pc-4-change');
    await p.click('#caDrop');
    await p.waitForTimeout(500);   // 確かめの窓は、出た直後の押し間違いを受けない
    await p.click('.sud-dlg[open] .sud-btn.pri');
    await p.waitForTimeout(500);
    await p.waitForFunction(() => !document.querySelector('.ca-k2'), null, { timeout: 15000 }).catch(() => null);
    t('6d. 取り消すと一覧から消える（番号と版だけを送る）', await p.locator('.ca-k2').count() === 0 && JSON.stringify(w.puts().slice(-1)[0]) === JSON.stringify({ id: 2, rev: 1, del: true }), w.puts().slice(-1)[0]);

    /* 7 閉じる・端末 */
    await w.row(2).click();
    await p.fill('#caF_applied', '2027-04-01');
    t('7. 保存していない入力がある印を出す', await p.isVisible('#caDirty'));
    await p.click('#caClose');
    await p.waitForTimeout(300);
    const dlg = p.locator('.sud-dlg .sud-btn:not(.pri)');
    t('7b. 閉じる前に確かめる（窓は開いたまま）', await p.evaluate(() => document.getElementById('mCert').classList.contains('on')) && await dlg.count() > 0);
    if (await dlg.count()) await dlg.first().click();
    const st = await p.evaluate(() => { const all = []; for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) all.push(s.key(i) + '=' + s.getItem(s.key(i))); return all.join('\n'); });
    t('7c. 端末と住所に、申請の日付・番号・氏名を残さない', !/2027-04-0[1-9]|res_cert|caF_/.test(st) && !/cert/.test(p.url()), st.slice(0, 200));
    t('7d. 画面のエラー 0', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
  {
    const w = await open({ role: 'field' }), { p, db } = w;
    await p.waitForTimeout(1500);
    t('1c. 現場のアカウントには入口を出さず、口も呼ばない', await p.isHidden('#certOpen') && db.calls.length === 0, db.calls);
    await w.ctx.close();
  }
  for (const [name, width] of [['iphone', 375], ['narrow', 320]]) {
    const w = await open({ role: 'office', width, url: '/resident-master.html?open=cert' }), { p, db } = w;
    await w.ready();
    if (name === 'iphone') t('8. メニューから窓を指して来た時は窓が開き、印を住所から外す', !/open=cert/.test(p.url()));
    put(db, { rid: db.ids[3], kind: 'change', by: 'cm', applied: '2027-04-01' });
    await p.click('#caReload'); await w.ready();
    await w.row(1).click();
    await p.waitForSelector('#caForm', { state: 'visible' });
    const bad = await p.evaluate(() => {
      const box = document.querySelector('#mCert .box'), bx = box.getBoundingClientRect(), out = [];
      if (box.scrollWidth > box.clientWidth) out.push('横 ' + (box.scrollWidth - box.clientWidth));
      box.querySelectorAll('button,select,input').forEach((e) => { const q = e.getBoundingClientRect(); if (!q.width) return;
        if (q.height < 43.5 || q.width < 43.5) out.push('小 ' + e.outerHTML.slice(0, 80)); if (q.right > bx.right + 0.5 || q.left < bx.left - 0.5) out.push('外 ' + e.outerHTML.slice(0, 80));
        if (/^(date|select-one)$/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16) out.push('字 ' + e.outerHTML.slice(0, 60)); });
      return out.slice(0, 4);
    });
    await w.shot(name + '-form');
    t(`7e. ${name}（幅${width}）: 横のはみ出し 0・押す所44px・入力の文字16px・画面のエラー 0`, !bad.length && w.errs.length === 0, [bad, w.errs]);
    await w.ctx.close();
  }
} catch (e) { fail++; console.log('  ✗ 途中で止まりました: ' + (e && e.stack || e)); }
await browser.close(); await srv.close();
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
