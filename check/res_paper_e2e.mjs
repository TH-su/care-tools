/* check/res_paper_e2e.mjs — 入居者マスタの「📁 書類の台帳」の窓（rm-paper.js・2026-12-26 本人の依頼）を、本物の画面と架空データで通して確かめる。
 *
 *   node check/res_paper_e2e.mjs [絵を置くフォルダ]
 *
 * 確かめること（通信は全部横取りし、外へは出ない。共通 DB の口はこの試験の偽物が、版つきの行を持って答える）:
 *   1. 事務所には入口が出て、記録の無い時は「まだ記録が無い書類」だけが出る。現場のアカウントには出さず、口も呼ばない
 *   2. ケアプランを入れてまとめて保存すると、近い物だけが「動く書類」に出る。送るのは番号・種類・日付・状態だけ（氏名・居宅を送らない）
 *   3. 契約書をまとめて「そろった」にして、足りない方だけ直せる
 *   4. 提供票を居宅ごとにまとめて「届いた」にでき、取り消せる
 *   5. ほかの画面で先に変わっていた時は「保存しました」と出さず、もう一度押すと上書きできる。答えが届かない時は確かめられないと出し、もう一度押せる
 *   6. 居宅へ聞く文に、その居宅の方の足りない書類が入る。証の期限・計画書の期限も並び、読めない時はそう出す
 *   7. 保存していない入力がある時の「閉じる」は確かめる・端末に何も残さない・iPhone 幅で横にはみ出さない・押す所44px・画面のエラー 0
 *   8. メニューから窓を指して来た時（?open=paper）は窓が開く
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

const TODAY = '2027-01-28';
const add = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const half = (d) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 6); return x.toISOString().slice(0, 10); };
const DEAL = ['keiyaku', 'juyo', 'doi', 'fukushi'];
/* 在籍の1人目は自立（ケアプランの要らない方）。居宅は3つと、登録の無い方 */
const person = (rid, i) => ({ rid, lv: i === 0 ? '自立' : '要介護' + (i % 5 + 1), office: i === 0 || i === 5 ? '' : ['架空みどり居宅', '架空あおば居宅', '架空さくら居宅'][i % 3], cm: i ? ['見本 一', '見本 二', '見本 三'][i % 3] : '', tel: '000-0000-000' + (i % 3), fax: '' });
/* 動く書類の決まりの写し（本物は統合 0268 の private.rp_due・決まりの試験は care-backend） */
function due(db) {
  const out = [], P = db.ids.map(person), tk = [...db.rows.values()].filter((r) => r.kind === 'teikyo').map((r) => r.ym).sort()[0];
  for (const r of db.rows.values()) {
    if (r.na || r.kind === 'teikyo') continue;
    const end = r.kind === 'plan' ? r.until || add(r.got, 365) : r.kind === 'mon' ? half(r.got) : r.st === 'done' ? 'x' : r.until || null;
    if (end === null || end <= add(TODAY, 30)) out.push({ rid: r.rid, kind: r.kind, ym: '', end });
  }
  if (tk) for (const ym of ['2027-01', '2027-02']) if (ym >= tk) P.forEach((p) => { if (/^要/.test(p.lv) && !db.rows.has(p.rid + '|teikyo|' + ym)) out.push({ rid: p.rid, kind: 'teikyo', ym, end: ym + '-01' }); });
  return out;
}
function put(db, x) {
  const k = x.rid + '|' + x.kind + '|' + (x.ym || ''), cur = db.rows.get(k);
  if (x.del) { if (!cur) return { ok: false, error: 'notfound' }; if (cur.rev !== x.rev) return { ok: false, error: 'conflict', row: cur }; db.rows.delete(k); return { ok: true, deleted: true }; }
  const v = { got: x.got || '', until: x.until || '', st: x.st || '', na: x.na === true };
  if (cur && Object.keys(v).every((f) => cur[f] === v[f])) return { ok: true, written: false, id: cur.id, rev: cur.rev };
  if ((cur ? cur.rev : undefined) !== x.rev) return { ok: false, error: 'conflict', row: cur || null };
  const r = Object.assign({ id: cur ? cur.id : ++db.seq, rid: x.rid, kind: x.kind, ym: x.ym || '', rev: cur ? cur.rev + 1 : 1 }, v);
  db.rows.set(k, r); return { ok: true, written: true, id: r.id, rev: r.rev };
}
async function open(o) {
  o = Object.assign({ role: 'admin', width: 1280, url: '/resident-master.html' }, o || {});
  const ctx = await browser.newContext({ viewport: { width: o.width, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', deviceScaleFactor: OUT ? 2 : 1 });
  const db = { rows: new Map(), seq: 0, calls: [], ids: [], drop: null, race: null, side: true };
  await ctx.route(fx.match, async (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    const res = fx.respond(body);
    if (body.action === 'getRoster' && res && res.roster) db.ids = res.roster.filter((r) => r.active !== false).map((r) => String(r.id));
    if (o.slow && body.action === 'getRoster') await new Promise((r) => setTimeout(r, o.slow));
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
  await ctx.route(/\/rest\/v1\/rpc\/(res_paper_\w+|res_ins_list|res_ins_count|carelog_training_due_index)/, (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = route.request().url().split('/rpc/')[1].split('?')[0], a = JSON.parse(route.request().postData() || '{}');
    db.calls.push({ name, a });
    let v;
    if (name === 'res_paper_count') { const d = due(db); v = { ok: true, ver: 1, due: d.filter((x) => x.kind !== 'teikyo' && (x.end === null || x.end <= add(TODAY, 7))).length, teikyo: d.filter((x) => x.kind === 'teikyo').length }; }
    else if (name === 'res_paper_list') v = { ok: true, ver: 1, today: db.today || TODAY, people: db.ids.map((r, i) => Object.assign(person(r, i), { adm: i === 1 ? db.adm || '' : '' })), rows: [...db.rows.values()], due: due(db) };
    else if (name === 'res_paper_put') {
      if (db.race) { db.race(); db.race = null; }
      v = { ok: true, results: a.p_rows.map((x) => put(db, x)) };
      if (db.drop) { db.drop = null; return route.abort(); }   // 書けたが答えが届かない
    } else if (!db.side && name !== 'res_ins_count') return route.fulfill({ status: 500, contentType: 'application/json', headers: cors, body: '{"message":"x"}' });
    else if (name === 'res_ins_count') v = { ok: true, ver: 1, over: 0, d30: 1, d60: 0 };
    else if (name === 'res_ins_list') v = { ok: true, ver: 1, today: TODAY, people: db.ids.map((rid, i) => ({ rid, certEnd: i === 2 ? '2027-02-15' : '2028-03-31', copay: '1' })), rows: [] };
    else v = { ok: true, mode: 'live', data: { rows: { [db.ids[3]]: { latestPlanDate: '2026-10-30', nextDue: '2027-01-30' } }, settings: {} } };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  });
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e_init')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e_init', '1'); } }, fx.storage);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 160)));
  await p.goto(srv.url + o.url, { waitUntil: 'load' });
  if (!o.gate && !o.slow) await p.waitForFunction(() => window.roster && roster.length > 0 && typeof revSt_ !== 'undefined' && revSt_ !== 'wait', null, { timeout: 20000 });
  const ready = () => p.waitForSelector('#ppBody .pp-main', { state: 'visible', timeout: 15000 });
  const go = async () => { await p.waitForSelector('#paperOpen', { state: 'visible', timeout: 20000 }); await p.click('#paperOpen'); await ready(); };
  const body = () => p.textContent('#ppBody');
  const at = (i, k) => p.evaluate((rid) => document.querySelector(`[data-pp-in="${rid}"]`).closest('tr').id.slice(4), db.ids[i]).then((n) => `#ppI_${n}_${k}`);
  const idle = async (sel) => { await p.waitForFunction((s) => { const m = document.querySelector(s); return m && m.textContent && !/保存しています/.test(m.textContent); }, sel, { timeout: 15000 }); await p.waitForTimeout(200); return p.textContent(sel); };
  const save = async () => { await p.click('#ppSave'); return idle('#ppSMsg'); };
  const puts = () => db.calls.filter((c) => c.name === 'res_paper_put').map((c) => c.a.p_rows);
  const shot = async (n) => { if (OUT) { await p.waitForFunction(() => !/読み込んでいます/.test((document.querySelector('.toast.on,.toast.show,#toast.on,#toast.show') || {}).textContent || ''), null, { timeout: 6000 }).catch(() => null); await p.waitForTimeout(400); await p.screenshot({ path: path.join(OUT, n + '.png') }); } };
  return { ctx, p, db, errs, go, ready, body, at, idle, save, puts, shot };
}

/* 見本の記録（架空） */
function seed(db) {
  const s = (i, kind, o) => put(db, Object.assign({ rid: db.ids[i], kind }, o));
  db.ids.forEach((r, i) => { if (i && i < 12) s(i, 'plan', { got: '2026-08-01', until: i === 1 ? '2027-01-20' : i === 2 ? '2027-01-31' : i === 4 ? '2027-02-20' : '2027-07-31' }); if (i && i < 9) s(i, 'mon', { got: i === 3 ? '2026-07-10' : '2026-12-20' }); });
  db.ids.forEach((r, i) => { DEAL.forEach((k) => { if (i < 14) s(i, k, i === 6 && k === 'doi' ? { st: 'unsigned' } : i === 7 && k === 'fukushi' ? { st: 'bring', until: '2027-02-03' } : { st: 'done' }); }); if (i) s(i, 'teikyo', { ym: '2027-01', got: '2026-12-27' }); if (i && i % 3 === 1) s(i, 'teikyo', { ym: '2027-02', got: '2027-01-27' }); });
}

try {
  {
    const w = await open({ role: 'office' }), { p, db } = w;
    await w.go();
    const n = db.ids.length;
    t('1. 記録の無い時は、動く書類に証と計画書だけ・まだ記録が無い書類が人数つきで出る', await p.locator('.pp-due tbody tr').count() === 2 && new RegExp('ケアプラン ' + (n - 1) + '名').test(await w.body()) && new RegExp('契約書 ' + n + '名').test(await w.body()) && /提供票 入れた月から毎月/.test(await w.body()), await w.body());
    t('1b. 入口は数なしで出る（0件でも入れられる）', await p.textContent('#paperOpen') === '📁 書類の台帳');
    await w.shot('pc-0-first');

    /* 2 ケアプラン */
    await p.click('.pp-blank [data-pp-go="plan"]');
    t('2. 自立の方は出ない・何も変えていない時は保存を押せない', await p.locator('.pp-in tbody tr').count() === n - 1 && await p.isDisabled('#ppSave'));
    await p.fill(await w.at(1, 'got'), '2026-08-01'); await p.fill(await w.at(1, 'until'), '2027-01-20');
    await p.fill(await w.at(2, 'got'), '2026-09-01'); await p.fill(await w.at(2, 'until'), '2027-08-31');
    await p.check(await w.at(3, 'na')); await p.fill(await w.at(4, 'until'), '2027-08-31');
    t('2b. 対象外の方は日を打てない・届いた日の無い方は直す所が出る', await p.isDisabled(await w.at(3, 'got')) && /届いた日も入れてください/.test(await p.textContent((await w.at(4, 'got')).replace(/I_(\d+)_got/, 'S_$1'))));
    const m1 = await w.save(), r1 = w.puts()[0];
    t('2c. 直す所のある方だけを残して3件を保存する', /3件を保存しました。残り 1件/.test(m1) && r1.length === 3 && JSON.stringify(r1[0]) === JSON.stringify({ rid: db.ids[1], kind: 'plan', got: '2026-08-01', until: '2027-01-20' }) && JSON.stringify(r1[2]) === JSON.stringify({ rid: db.ids[3], kind: 'plan', na: true }), [m1, r1]);
    await w.shot('pc-1-input');
    const names = await p.evaluate(() => [...document.querySelectorAll('.pp-name')].map((e) => e.textContent));
    await p.fill(await w.at(4, 'until'), '');
    t('2d. 空に戻すと変えた扱いが消える', await p.isDisabled('#ppSave'));
    await p.click('#ppTab_due');
    t('2e. 期限の過ぎた1名だけが動く書類の先頭に出て、「入れる」でその方の欄へ移る', await p.locator('.pp-due tbody tr').count() === 3 && /過ぎています 2027\/1\/20 8日超過/.test(await p.textContent('.pp-due tbody tr:first-child')), await p.textContent('.pp-due tbody'));
    await p.click('.pp-due tbody tr:first-child [data-pp-go]');
    t('2f. その方の「届いた日」に焦点が移る', await p.evaluate(() => document.activeElement.id) === (await w.at(1, 'got')).slice(1));

    /* 5 先に変わっていた・答えが届かない */
    const k1 = db.ids[1] + '|plan|';
    db.race = () => { const r = db.rows.get(k1); r.until = '2027-03-31'; r.rev++; };
    await p.fill(await w.at(1, 'until'), '2027-09-30');
    const m2 = await w.save();
    t('5. 先に変わっていた時は保存済みと出さず、今の保存を見せて入力を残す', /残り 1件は保存していません/.test(m2) && /ほかの画面で先に変わっていました（今の保存: 2027\/3\/31まで）/.test(await w.body()) && await p.inputValue(await w.at(1, 'until')) === '2027-09-30' && db.rows.get(k1).until === '2027-03-31', m2);
    t('5b. もう一度押すと上書きできる', /^1件を保存しました。/.test(await w.save()) && db.rows.get(k1).until === '2027-09-30');
    db.drop = true; await p.fill(await w.at(1, 'until'), '2027-10-31');
    t('5c. 答えが届かない時は「確かめられませんでした」と出し、入力は残る', /保存できたか確かめられませんでした/.test(await w.save()) && !(await p.isDisabled('#ppSave')));
    t('5d. もう一度押すと、届いていた分は保存済みとして扱う', /^1件を保存しました。/.test(await w.save()) && db.rows.get(k1).until === '2027-10-31' && db.rows.get(k1).rev === 4, db.rows.get(k1));

    /* 3 契約書 */
    await p.click('.pp-tab[data-pp-go="keiyaku"]'); await p.click('#ppFill');
    await p.selectOption(await w.at(2, 'st'), 'bring'); await p.fill(await w.at(2, 'until'), '2027-02-01');
    t('3. まとめて「そろった」にして、足りない方だけ直して保存できる（1回の通信）', new RegExp('^' + n + '件を保存しました').test(await w.save()) && w.puts().pop().length === n && db.rows.get(db.ids[2] + '|keiyaku|').st === 'bring' && db.rows.get(db.ids[0] + '|keiyaku|').st === 'done');

    /* 4 提供票 */
    await p.click('#ppTab_tei');
    t('4. 25日を過ぎたので来月分を先に出し、居宅ごとに分ける', await p.getAttribute('.pp-tab[data-pp-ym="2027-02"]', 'aria-pressed') === 'true' && await p.locator('.pp-of').count() === 4 && /居宅の登録が無い方/.test(await p.textContent('.pp-of:last-child')));
    const c0 = w.puts().length; await p.click('#ppAll_0'); const m4 = await w.idle('#ppBody .pp-msg');
    t('4b. 1つの居宅の分をまとめて「届いた」にでき、済んだ居宅は後ろへ回る', w.puts().length === c0 + 1 && w.puts().pop().every((x) => x.kind === 'teikyo' && x.ym === '2027-02' && x.got === TODAY) && /2月分の \d名を保存しました/.test(m4) && !/済み/.test(await p.textContent('.pp-of:first-of-type h3')), m4);
    await p.click('.pp-of.pp-done [data-pp-t="del"] >> nth=0'); await w.idle('#ppBody .pp-msg');
    t('4c. 取り消せる', w.puts().pop()[0].del === true && /取り消しました/.test(await w.body()));
    await p.click('[data-pp-t="na"] >> nth=0'); await w.idle('#ppBody .pp-msg');
    t('4d. この月は要らない、も残せる', /この月は要らない/.test(await w.body()));
    t('2g. 送った中に氏名・居宅の名前が無い', names.length > 5 && !names.concat(['架空みどり居宅', '見本 一']).some((x) => JSON.stringify(w.puts()).includes(x)));

    /* 7 閉じる・残さない */
    await p.click('#ppTab_in'); await p.selectOption(await w.at(0, 'st'), 'blank'); await p.click('#paperClose'); await p.waitForTimeout(300);
    t('7. 保存していない入力がある時は、閉じる前に確かめる（まだ開いている）', await p.evaluate(() => document.getElementById('mPaper').classList.contains('on')) && /保存していない入力があります。閉じると消えます/.test(await p.evaluate(() => document.body.textContent)));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    await p.selectOption(await w.at(0, 'st'), 'done'); await p.click('#paperClose');
    await p.waitForFunction(() => !document.getElementById('mPaper').classList.contains('on') && /提供票まだ/.test(document.getElementById('paperOpen').textContent), null, { timeout: 8000 }).catch(() => null);
    t('7b. 閉じると中身を捨て、入口の数を読み直す', await p.evaluate(() => document.getElementById('ppBody').innerHTML === '') && /^📁 書類の台帳（今週動く書類1・提供票まだ\d+）$/.test(await p.textContent('#paperOpen')), await p.textContent('#paperOpen'));
    const kept = await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)) + location.href);
    t('7c. 端末・住所に台帳の値を残さない', !/res_paper|架空みどり|teikyo|keiyaku|2027-10-31/.test(kept));
    t('7d. 画面のエラー 0 件', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
  {
    const w = await open(), { p, db } = w;
    seed(db); await w.go();
    const rows = await p.locator('.pp-due tbody tr').allTextContents();
    t('6. 過ぎた→7日以内→予定日なし→30日以内の順に、証と計画書も並ぶ', rows.length === 8 && /過ぎています/.test(rows[0]) && /7日以内/.test(rows[2]) && /計画書を開く/.test(rows.join()) && /予定日なし/.test(rows[5]) && /証の期限を開く/.test(rows[6]), rows);
    t('6b. 提供票のまだの人数が月ごとに1行で出る', /2月分の提供票 まだ届いていない方 \d+名/.test(await w.body()) && !/1月分の提供票 まだ/.test(await w.body()));
    await w.shot('pc-2-due');
    const tx = await p.inputValue('#ppAskT'), op = await p.locator('#ppAsk option').count();
    t('6c. 居宅へ聞く文に、方ごとの足りない書類が入り、居宅を選び直せる', op >= 2 && /様：.*2月分の提供票/.test(tx) && !/undefined|氏名を読めない/.test(tx), tx);
    await p.evaluate(() => document.getElementById('ppAskH').scrollIntoView()); await w.shot('pc-3-ask');
    await p.selectOption('#ppAsk', { index: 1 }); t('6d. 選び直すと文が替わる', await p.inputValue('#ppAskT') !== tx);
    await p.click('#ppTab_tei'); await w.shot('pc-4-teikyo');
    await p.click('[data-pp-ask] >> nth=0'); t('6e. 提供票から「聞く文」へ移れる', await p.isVisible('#ppAskT') && await p.evaluate(() => document.activeElement.id) === 'ppAskH');
    await p.click('#ppTab_in'); await p.click('.pp-tab[data-pp-go="doi"]'); await w.shot('pc-5-deal');
    await p.click('#ppTab_all'); t('6f. 全員の表は全員×7つの書類', await p.locator('.pp-all tbody tr').count() === db.ids.length && await p.locator('.pp-all thead th').count() === 8); await w.shot('pc-6-all');
    await p.click('#ppTab_due'); await p.click('[data-pp-ins] >> nth=0'); await p.waitForSelector('#mIns.on', { timeout: 15000 });
    t('6g. 「証の期限を開く」で台帳を閉じて証の期限の窓が開く', !(await p.evaluate(() => document.getElementById('mPaper').classList.contains('on'))));
    for (let i = 2; i < 4; i++) {
      await p.waitForTimeout(500); await p.click('#insClose'); await p.waitForFunction(() => !document.querySelector('.modal.on')); await p.waitForTimeout(300);
      await p.click('#paperOpen'); await w.ready(); await p.click('[data-pp-ins] >> nth=0'); await p.waitForTimeout(1200);
      t('6g-' + i + '. ' + i + '回目も証の期限の窓が開いたままになる', await p.evaluate(() => document.getElementById('mIns').classList.contains('on') && !document.getElementById('mPaper').classList.contains('on')));
    }
    t('6h. 画面のエラー 0 件', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
  {
    const w = await open({ url: '/resident-master.html?open=paper' }), { p, db } = w;
    db.side = false; await w.ready();
    t('8. メニューから窓を指して来た時は窓が開き、印は住所に残らない', !/open=/.test(p.url()));
    await p.click('#paperReload'); await w.ready().catch(() => null); await p.waitForFunction(() => /証の期限を読めませんでした/.test(document.getElementById('ppBody').textContent), null, { timeout: 15000 }).catch(() => null);
    t('6i. 証・計画書の期限が読めない時は、そう出して台帳は使える', /証の期限を読めませんでした/.test(await w.body()) && /計画書の期限を読めませんでした/.test(await w.body()) && await p.isVisible('.pp-blank'));
    await w.ctx.close();
  }
  {
    /* 9 日付の途中・元に戻した行・入居前の月・日またぎ（反証レビュー 2026-12-26 の指摘） */
    const w = await open(), { p, db } = w; db.adm = '2027-02';
    seed(db); await w.go();
    const K = db.ids[1] + '|plan|';
    await p.click('#ppTab_in'); const c0 = w.puts().length;
    await p.focus(await w.at(1, 'got')); await p.keyboard.press('Delete');
    t('9. 日付を途中まで消すと「最後まで入れてください」と出る', /日付を最後まで入れてください/.test(await w.body()) && await p.evaluate((s) => document.querySelector(s).validity.badInput, await w.at(1, 'got')));
    const m = await w.save();
    t('9b. 保存を押しても記録を消さず、前の日付に戻して知らせる', w.puts().length === c0 && db.rows.has(K) && !/件を保存しました/.test(m) && /前の日付に戻した/.test(await w.body()) && await p.inputValue(await w.at(1, 'got')) === '2026-08-01', m);
    await p.fill(await w.at(1, 'got'), ''); await p.fill(await w.at(1, 'until'), '');
    t('9c. 全部消した時は、記録を取り消すと出す', /保存すると、記録を取り消します/.test(await w.body()));
    await p.fill(await w.at(1, 'got'), '2026-08-01'); await p.fill(await w.at(1, 'until'), '2027-01-20');
    const r = db.rows.get(K); r.until = '2027-03-31'; r.rev++;
    await p.fill(await w.at(2, 'until'), '2027-08-31'); await w.save(); await p.waitForTimeout(500);
    t('9d. 元に戻した行は、ほかの人の直しの後に「変えた」としてよみがえらない', await p.isDisabled('#ppSave') && await p.inputValue(await w.at(1, 'until')) === '2027-03-31' && db.rows.get(K).until === '2027-03-31');
    await p.click('#ppTab_tei'); await p.click('.pp-tab[data-pp-ym="2026-12"]');
    const has = (i) => p.locator(`.pp-of [data-pp-rid="${db.ids[i]}"]`).count();
    t('9e. 入居の月より前の提供票には並ばず、まとめて「届いた」にも入らない', await has(1) === 0 && await has(2) > 0);
    await p.click('.pp-tab[data-pp-ym="2027-02"]');
    db.today = '2027-01-29'; await p.evaluate(() => { const f = Date.now; Date.now = () => f() + 86400000; });
    await p.click('[data-pp-t="got"] >> nth=0'); await w.idle('#ppBody .pp-msg');
    t('9f. 開いたまま日をまたいでも、「届いた」は新しい日で保存する', w.puts().pop()[0].got === '2027-01-29', w.puts().pop());
    t('9g. 画面のエラー 0 件', w.errs.length === 0, w.errs);
    await w.ctx.close();
  }
  {
    const w = await open({ url: '/resident-master.html?open=paper', slow: 5000 }), { p, db } = w;
    db.ids = JSON.parse(JSON.stringify(fx.respond({ action: 'getRoster' }).roster.filter((r) => r.active !== false).map((r) => String(r.id))));
    await w.ready();
    const early = /名簿に無い方/.test(await w.body());
    await p.waitForFunction(() => !/名簿に無い方/.test(document.getElementById('ppBody').textContent), null, { timeout: 12000 }).catch(() => null);
    t('8b. 名簿が窓より後に届いても、氏名が出る', !/名簿に無い方/.test(await w.body()), { early });
    if (!early) console.log('    （名簿が先に届いたため、後から届く道は通っていない）');
    await w.ctx.close();
  }
  {
    const w = await open({ role: 'field', gate: true }), { p, db } = w;   // 現場のアカウントは入居者マスタの画面そのものが開かない（SUAppGate）
    await p.waitForTimeout(2500);
    t('1c. 現場のアカウントには入口を出さず、口も呼ばない', !(await p.isVisible('#paperOpen')) && db.calls.length === 0, db.calls);
    await w.ctx.close();
  }
  for (const [name, width] of [['iphone', 390], ['ipad', 820], ['laptop', 1100]]) {
    const w = await open({ width }), { p, db } = w, bad = [];
    seed(db); await w.go(); await p.waitForTimeout(OUT ? 2500 : 0);
    for (const tab of ['due', 'tei', 'in', 'all']) {
      await p.click('#ppTab_' + tab);
      const r = await p.evaluate(() => {
        const box = document.querySelector('#mPaper .box'), bx = box.getBoundingClientRect(), out = [];
        if (box.scrollWidth > box.clientWidth) out.push('横 ' + (box.scrollWidth - box.clientWidth));
        box.querySelectorAll('button,a.btn,select,input,textarea').forEach((e) => { const q = (e.closest('label.pp-chk') || e).getBoundingClientRect(); if (!q.width) return;
          if (q.height < 43.5 || q.width < 43.5) out.push('小 ' + e.outerHTML.slice(0, 80)); if (q.right > bx.right + 0.5 || q.left < bx.left - 0.5) out.push('外 ' + e.outerHTML.slice(0, 80)); if (/^(date|select-one|textarea)$/.test(e.type) && parseFloat(getComputedStyle(e).fontSize) < 16) out.push('字 ' + e.outerHTML.slice(0, 60)); });
        return out.slice(0, 3);
      });
      if (r.length) bad.push(tab, r);
      await w.shot(name + '-' + tab);
    }
    t(`7e. ${name}（幅${width}）: 4つの表示とも横のはみ出し 0・押す所44px・入力の文字16px`, !bad.length, bad);
    await w.ctx.close();
  }
} catch (e) { fail++; console.log('  ✗ 途中で止まりました: ' + (e && e.stack || e)); }
await browser.close(); await srv.close();
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
