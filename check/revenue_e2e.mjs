/* check/revenue_e2e.mjs — 入居者マスタ「💴 収支の見通し」（2026-11-07 本人指示）を、本物の画面と架空の入居者16名で通して確かめる。
 *
 *   node check/revenue_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること:
 *   1. タブを押すと、グラフ・月ごとの表・今月の内訳が出る（施設情報の residenceFees の表・週間計画の報酬マスタの限度額を使う）
 *   2. 表の今月の合計＝画面の計算部品（RevenueCalc）に同じ入力を渡した値＝内訳の合計
 *   3. 入院/復帰の記録（stateLog）がある方は、2か月後の介護報酬が入院の日数ぶん減り、理由の欄に「入院 N日」と出る
 *   4. 入居予定を足すと、その月の施設の利用料（当月の日割り＋翌月分）が増え、2か月後に介護報酬の日割りが入る
 *   5. 入居者マスタ・週間計画へ書く要求を1本も送らない。端末に残すのは表示の選びと料金表だけ（氏名を残さない）
 *   6. 現場端末では出さない（週間計画も入院の記録も読まない）
 *   0・9. 管理者だけに出す（事務所のアカウント・直リンク・前の表示の控えでは出さない・読まない。代表者の決定 2026-12-25）
 *   10. 「空室と案件」の節（2026-12-25 本人指示）: 空室・入院・案件・止まっている案件が金額で並ぶ／出来事で空室が変わる／読むだけで残さない／管理者でない人は部品も案件も読まない
 *   17. 自費サービスと生活保護の方の利用料（本人指示 2026-12-26）: 自動で足される／額の登録／使用を直すと入る／読めない・額が無い時は知らせる／管理者でない人は読まない
 *   20. 「月の請求の下書き」の節（2026-12-26 本人指示）: 押すまで何も読まない／利用料・自費・消耗品が1人1枚に合わさる／消えた項目・入金の遅れ・締めていない月を知らせる／読むだけで残さない
 *   21. 「同一建物減算（訪問介護）が12%になった時の差の見込み」の節（2026-12-31 本人指示）: 押すまで部品を読まない／週間計画の設定の率と6か月の差が出る／氏名を出さない・読むだけで残さない
 *   7. 印刷に出ない（@media print で消える）・横にはみ出さない（PC と iPhone の幅）
 * ★架空データだけ（CLAUDE.md §2-1）。通信は全部横取りし、外へは出ない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, parseArgs, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/resident-master.mjs';

const { chromium } = loadPlaywright();
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || '';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } };

const CS_URL = 'https://script.google.com/macros/s/CHECK-CS-DUMMY/exec';
const LIMITS = { '要支援1': 5032, '要支援2': 10531, '要介護1': 16765, '要介護2': 19705, '要介護3': 27048, '要介護4': 30938, '要介護5': 36217 };
/* 週間計画の報酬マスタ（割合を数える表だけ）と、名簿の1人目・2人目の予定（架空）。
   1人目＝訪問（身体１）週2回＋通所（4時間ちょうど＝3h）週1回、2人目＝通所だけ。3人目以降は週間計画に予定なし */
const RM = { careLimits: LIMITS, feePerUnit: 10, visitBase: { '身体１': 244 }, daycareBase: {
  '要介護1': { '3h': 370 }, '要介護2': { '3h': 423 }, '要介護3': { '3h': 479 }, '要介護4': { '3h': 533 }, '要介護5': { '3h': 588 } } };
function csResidents() {
  const ro = fx.respond({ action: 'getRoster' }).roster;
  const dc = { serviceType: 'daycare', startTime: '09:00', endTime: '13:00', dayOfWeek: 2 };
  return [
    { name: ro[0].name, masterId: ro[0].id, careLevel: ro[0].careLevel, events: [{ serviceType: 'visit', category: '身体１', dayOfWeek: 0 }, { serviceType: 'visit', category: '身体１', dayOfWeek: 3 }, dc] },
    { name: ro[1].name, masterId: ro[1].id, careLevel: ro[1].careLevel, events: [dc] },
  ];
}
const sample = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const NOW = new Date('2026-11-07T10:00:00+09:00');
const RM_DC = { '要介護1': 370, '要介護2': 423, '要介護3': 479, '要介護4': 533, '要介護5': 588 };

/* 入居調整の案件（架空）と、出来事の一覧の1行（架空） */
const CASES = [
  { id: 'c1', name: '架空案件 いろは', phone: '000-9999-0001', stage: 'inquiry', stageDates: { inquiry: '2026-10-20' }, careLevel: '', desiredDate: '' },
  { id: 'c2', name: '架空案件 にほへ', stage: 'applied', stageDates: { inquiry: '2026-10-01', applied: '2026-10-28' }, careLevel: '要介護3', desiredDate: '2026-12-10', room: '103' },
  { id: 'c3', name: '架空案件 <b>とち</b>', stage: 'decided', stageDates: { decided: '2026-11-05' }, careLevel: '要介護1', desiredDate: '2026-11-25' },
  { id: 'c4', name: '架空案件 りぬる', stage: 'lost', stageDates: { lost: '2026-10-05' }, careLevel: '要介護2' },
];
const evRow = (id, rid, kind, day) => ({ id, rid, kind, day, back: null, targets: ['master'], sup: false, marks: {} });

const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
/* 収支の見通しは管理者（2段階認証まで済ませたログイン）だけ（代表者の決定 2026-12-25）。ログインの確かめの答えをこの試験の中で差し替える。
   who.role: my_account の役割／who.mfa: 6桁を通したか／who.row: 使える人の行の役割／who.fail: 確かめの通信を落とす */
const ADMIN = { role: 'admin', mfa: true, row: 'admin' }, OFFICE = { role: 'office', mfa: false, row: 'office' };
const T_REV = '.vtab[data-v="rev"]';
const seen = (p, q) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; }, q);
async function open(role, width, o) {
  o = o || {};
  const who = Object.assign({}, o.who || ADMIN);
  const ctx = await browser.newContext({ viewport: { width: width || 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const sent = [], vac = { cases: [], events: 0, rows: [], fail: false };
  /* 入院中に止まる額の登録（統合 0261）の偽物。o.stop: 初めの行・'none' は口が無い時 */
  const stopDb = { row: o.stop || { rev: 0, meal: null, utility: null, base: null }, gets: 0, puts: [], fail: false };
  /* 生活保護の方の利用料（統合 0267）と自費サービス（統合 0260）の偽物。o.wel＝'none' は口が無い時・o.svc＝使用と単価。生活保護の印は o.welIds の方（架空） */
  const more = { wel: o.wel || { rev: 0, fee: null, meal: null, utility: null }, welGets: 0, welPuts: [], svc: o.svc || { rates: [], rows: [] }, svcGets: 0, svcFail: false };
  let roster = null;
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    sent.push(body.action === 'medCand' ? 'medCand:' + body.op + (body.countOnly === true ? ':count' : '') : body.action);   /* 薬の変更候補は op で読み書きを分ける（管理者で開くと数えに行く） */
    let res = fx.respond(body);
    /* 1人目（架空）に入院の記録を持たせる: 9/11 入院 → 9/21 戻る（10日）。2人目は今入院中（10/30〜） */
    /* 3人目（103）は 10/20 に退去した方にする（空室と案件の節を確かめる時だけ） */
    if (o.vac && res) for (const x of (res.roster || res.rows || [])) if (x.id === 'R03') { x.active = false; x.dischargeDate = '2026-10-20'; }
    if (o.welIds && body.action === 'getBulk' && res) for (const x of (res.rows || [])) if (o.welIds.includes(x.id)) x.welfare = true;
    if (body.action === 'getRoster' && res && res.roster) roster = res.roster;
    if (body.action === 'getResident' && res && res.record && roster) {
      if (String(body.id) === String(roster[0].id)) res.record.stateLog = [
        { ts: '2026-09-21T01:00:00Z', field: 'hospitalized', val: false, src: 'master' },
        { ts: '2026-09-11T01:00:00Z', field: 'hospitalized', val: true, src: 'master' }];
      if (String(body.id) === String(roster[1].id)) { res.record.hospitalized = true; res.record.hospitalizedAt = '2026-10-30T01:00:00Z'; res.record.stateLog = [{ ts: '2026-10-30T01:00:00Z', field: 'hospitalized', val: true }]; }
    }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  await ctx.route('https://script.google.com/macros/s/CHECK-CS-DUMMY/**', (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* なし */ }
    sent.push('cs:' + body.action + ':' + (body.key || ''));
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ ok: true, data: Object.assign({ residents: csResidents(), rateMaster: RM }, o.office ? { office: o.office } : {}) }) });
  });
  await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sample) }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  await ctx.route(/\/rest\/v1\/(rpc\/my_account|rpc\/app_access_mine|allowed_accounts)/, (route) => {
    const u = route.request().url(), h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    if (who.fail) return route.abort();
    const v = /my_account/.test(u) ? { role: who.role, mfa: who.mfa } : (/allowed_accounts/.test(u) ? { role: who.row, label: '' } : { ok: true, role: who.role, rules: null, mine: null, updatedAt: null });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify(v) });
  });
  await ctx.route((u) => u.pathname.endsWith('/functions/v1/adm-write') || u.pathname.endsWith('/rpc/res_event_list'), (route) => {
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    const ev = route.request().url().includes('res_event_list');
    if (ev) vac.events++; else vac.cases.push(JSON.parse(route.request().postData() || '{}'));
    const v = ev ? { ok: true, ver: 1, today: '2026-11-07', rows: vac.rows } : (vac.fail ? { ok: false, error: '架空の断り', code: 'role' } : { ok: true, rev: 1, data: { candidates: CASES } });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify(v) });
  });
  await ctx.route(/\/rest\/v1\/rpc\/rev_absent_stop_(get|put)/, async (route) => {
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }, q = route.request();
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    const out = (v, st) => route.fulfill({ status: st || 200, contentType: 'application/json', headers: h, body: JSON.stringify(v) });
    if (stopDb.row === 'none') { stopDb.gets++; return out({ code: 'PGRST202', message: 'none' }, 404); }
    if (/_get/.test(q.url())) { stopDb.gets++; return out(Object.assign({ ok: true, ver: 1 }, stopDb.row)); }
    const b = JSON.parse(q.postData() || '{}'); stopDb.puts.push(b);
    if (stopDb.wait) await new Promise((k) => setTimeout(k, stopDb.wait));
    if (stopDb.fail) return route.abort();
    if (b.p_rev !== stopDb.row.rev) return out(Object.assign({ ok: false, error: 'conflict' }, stopDb.row));
    stopDb.row = { rev: b.p_rev + 1, meal: b.p_meal, utility: b.p_utility, base: b.p_base };
    if (stopDb.lost) return route.abort();   /* 登録は済んだが返事が届かない */
    return out({ ok: true, written: true, rev: stopDb.row.rev });
  });
  /* 月の請求の下書きが読む物（架空）: 自費サービス・消耗品の受け口・入金の記録 */
  const bill = { calls: [], fail: false, closed: ['2026-09'] };
  await ctx.route((u) => /\/rpc\/(sup_payment_list|sup_mode_get)$|\/functions\/v1\/sup-write$/.test(u.pathname), (route) => {
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }, q = route.request();
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    const b = JSON.parse(q.postData() || '{}'), name = new URL(q.url()).pathname.split('/').pop();
    bill.calls.push(name === 'sup-write' ? 'sup:' + b.action + (b.from ? ':' + b.from + ':' + b.to : '') : name + (b.p_from ? ':' + b.p_from + ':' + b.p_to : ''));
    const mv = (id, rid, date, itemId, amount) => ({ id, type: 'out', residentId: rid, date, itemId, qty: 1, amount });
    const v = name === 'sup_mode_get' ? { mode: 'live' }
      : name === 'sup_payment_list' ? { ok: true, invoices: [{ ym: '2026-09', resident: 'R04', billed: 700, handedOn: '2026-10-10', handMethod: 'hand', pay: { due: '2026-10-27', paid: null, method: null, amount: null, src: 'hand', at: '', by: '' } }], orphans: [], due: [] }
      : bill.fail ? { ok: false, error: 'forbidden' }
      : b.action === 'list' ? { ok: true, role: 'admin', items: [{ id: 'i1', name: '架空おむつ<b>大</b>', billType: 'unit', taxRate: 10 }, { id: 'i2', name: '架空パッド', billType: 'unit', taxRate: 10 }], prices: {}, closedMonths: bill.closed }
      : { ok: true, moves: [mv('m1', 'R04', '2026-10-05', 'i1', 900), mv('m2', 'R04', '2026-09-05', 'i1', 700), mv('m3', 'R06', '2026-09-08', 'i2', 300), mv('m4', '', '2026-10-08', 'i2', 50)] };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify(v) });
  });
  await ctx.route(/\/rest\/v1\/rpc\/(rev_welfare_fee_(get|put)|res_svc_list)/, (route) => {
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }, q = route.request(), u = q.url();
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    const out = (v, st) => route.fulfill({ status: st || 200, contentType: 'application/json', headers: h, body: JSON.stringify(v) });
    if (/res_svc_list/.test(u)) { more.svcGets++; return more.svcFail ? route.abort() : out({ ok: true, ver: 1, ym: '2026-11', people: [], rates: more.svc.rates, rows: more.svc.rows }); }
    if (/_get/.test(u)) more.welGets++;
    if (more.wel === 'none') return out({ code: 'PGRST202', message: 'none' }, 404);
    if (/_get/.test(u)) return out(Object.assign({ ok: true, ver: 1 }, more.wel));
    const b = JSON.parse(q.postData() || '{}'); more.welPuts.push(b);
    if (b.p_rev !== more.wel.rev) return out(Object.assign({ ok: false, error: 'conflict' }, more.wel));
    more.wel = { rev: b.p_rev + 1, fee: b.p_fee, meal: b.p_meal, utility: b.p_utility };
    return out({ ok: true, written: true, rev: more.wel.rev });
  });
  if (!who.mfa && who.row === 'admin') await ctx.route(/\/auth\/v1\/user/, (route) => {   /* 6桁の前の管理者: 登録済みの認証アプリの一覧（架空・まだ登録なし） */
    const h = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: h, body: JSON.stringify({ id: '00000000-0000-4000-8000-0000000c4eck', email: 'check-office@example.invalid', aud: 'authenticated', role: 'authenticated', factors: [] }) });
  });
  const st = Object.assign({}, fx.storage, o.st || {}, { su_device_role: role || 'office', su_sync_common: JSON.stringify({ endpoint: CS_URL, token: 'check-dummy' }) });
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, st);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(NOW);
  const errs = [], logs = [], files = [];
  p.on('console', (m) => logs.push(m.text()));
  p.on('request', (q) => { if (/(rm-vacancy|vacancy-calc|admission-kpi-calc|rm-bill|month-bill-calc|rm-samebld|samebld-diff-calc|rm-moshimo|kaitei-moshimo-calc)\.js/.test(q.url())) files.push(q.url()); });
  p.on('pageerror', (e) => errs.push(String(e && e.message)));
  await p.goto(srv.url + '/resident-master.html' + (o.q || ''), { waitUntil: 'load' });
  return { ctx, p, sent, errs, who, vac, logs, files, stopDb, more, bill };
}

try {
  /* ── 事務所PC ── */
  const { ctx, p, sent, errs, stopDb } = await open('office', 1280);
  await p.waitForFunction(() => window.roster && roster.length > 0, null, { timeout: 20000 });
  await p.waitForSelector(T_REV, { state: 'visible', timeout: 20000 });
  t('0. 管理者には「💴 収支の見通し（管理者機能）」のボタンが出る', (await p.textContent(T_REV)).trim() === '💴 収支の見通し（管理者機能）');
  await p.click(T_REV);
  await p.waitForSelector('#revMain .rev-tbl tbody tr', { timeout: 20000 });
  await p.waitForFunction(() => window.REV && REV.st && !REV.stLoading && window.bkRows && window.csRateMaster_, null, { timeout: 30000 });
  await p.waitForTimeout(300);
  t('1. グラフ・月ごとの表（半年前の5か月＋今月から先12か月＝17か月）・内訳が出る', await p.$('#revRoot svg.rev-svg') && (await p.$$('#revMain .rev-tbl:not(.det) tbody tr')).length === 17 && await p.$('#revMain .rev-tbl.det tbody tr'));
  const warn = await p.$eval('#revMain', (el) => (el.querySelector('.rev-warn') || {}).textContent || '');
  t('1b. 料金表（施設情報）と週間計画の限度額が使えている（知らせの帯に料金表・限度額の文が無い）', !/利用料の表が入っていません|全国の既定/.test(warn), warn);
  const prem = await p.$eval('#revRoot > .rev-prem', (el) => el.textContent);
  t('1c. 計算の前提の欄も「週間計画の報酬マスタ」になる（読み終えた後に古い文が残らない）', /週間計画の報酬マスタ/.test(prem) && !/全国の既定/.test(prem));
  const chk = await p.evaluate(() => {
    const o = revCompute_(), M = o.months.find((x) => x.ym === '2026-11');
    const firstRow = document.querySelector('#revMain .rev-tbl:not(.det) tbody tr[data-ym="2026-11"] td.tot').textContent;
    const det = [...document.querySelectorAll('#revMain .rev-tbl.det tbody tr td.tot')].reduce((s, td) => s + Number(td.textContent.replace(/[^\d]/g, '')), 0);
    return { total: M.total, shown: Number(firstRow.replace(/[^\d]/g, '')), det, src: o.F.src, fromSch: o.L.fromSchedule };
  });
  t('2. 表の今月の合計＝計算部品の値＝内訳の合計', chk.total > 0 && chk.total === chk.shown && chk.total === chk.det && chk.src === 'facility' && chk.fromSch, chk);

  /* 8. 表示の始まり・折れ線・訪問と通所（2026-11-07 本人指示） */
  const st8 = await p.evaluate(() => ({ first: document.querySelector('#revMain .rev-tbl:not(.det) tbody tr').getAttribute('data-ym'),
    sel: (document.querySelector('#revMain .rev-tbl:not(.det) tbody tr.on') || {}).getAttribute && document.querySelector('#revMain .rev-tbl:not(.det) tbody tr.on').getAttribute('data-ym'),
    pts: (document.querySelector('#revRoot polyline.fline') || { getAttribute: () => '' }).getAttribute('points').trim().split(/\s+/).length,
    dots: document.querySelectorAll('#revRoot circle.fdot').length, now: !!document.querySelector('#revRoot line.now') }));
  t('8. 既定の表示の始まりは半年前（11月なら6月）・選んでいる月は今月', st8.first === '2026-06' && st8.sel === '2026-11', st8);
  t('8b. 施設の利用料は同じグラフの折れ線（17か月ぶんの点）・今月の印', st8.pts === 17 && st8.dots === 17 && st8.now, st8);
  const fac = await p.evaluate(() => { const o = revCompute_(); return o.months.map((M) => M.facility); });
  const lineY = await p.evaluate(() => document.querySelector('#revRoot polyline.fline').getAttribute('points').trim().split(/\s+/).map((q) => +q.split(',')[1]));
  t('8c. 折れ線の高さの並びが施設の利用料の大小と同じ向き', fac.every((v, i) => i === 0 || Math.sign(fac[i - 1] - v) === Math.sign(lineY[i] - lineY[i - 1]) || fac[i - 1] === v), { fac, lineY });
  await p.focus('#revRoot input[data-rev="split"]');
  await p.check('#revRoot input[data-rev="split"]');
  await p.waitForSelector('#revMain .rev-tbl:not(.det) thead th:nth-child(4)');
  const sp = await p.evaluate(() => {
    const o = revCompute_(), M = o.months.find((x) => x.ym === '2026-11');
    const id0 = String(roster[0].id), id1 = String(roster[1].id), id2 = String(roster[2].id);
    const r0 = M.rows.find((r) => r.key === id0), r1 = M.rows.find((r) => r.key === id1), r2 = M.rows.find((r) => r.key === id2);
    const heads = [...document.querySelectorAll('#revMain .rev-tbl:not(.det) thead th')].map((th) => th.textContent);
    return { sum: M.careVisit + M.careDay + M.careOther === M.care, s0: r0 && r0.visitShare, s1: r1 && r1.visitShare, s2: r2 ? r2.visitShare : 'x', heads, legend: !!document.querySelector('#revRoot .rev-leg .sw.d'), ui: JSON.parse(localStorage.getItem('rmaster_rev_ui')).split };
  });
  const lv0 = await p.evaluate(() => RevenueCalc.normLevel(roster[0].careLevel));
  const exp0 = (244 * 2) / (244 * 2 + RM_DC[lv0]);
  t('8d. 訪問と通所に分けると、表に訪問・通所・分けられない分の列が出て、足すと介護報酬', sp.sum && sp.heads.includes('訪問') && sp.heads.includes('通所') && sp.heads.includes('分けられない分') && sp.legend && sp.ui === true, sp);
  t('8e. 割合は週間計画の予定の基本単位から（1人目＝訪問2回と通所1回・2人目＝通所だけ＝0・予定の無い方＝分けられない）', Math.abs(sp.s0 - exp0) < 1e-9 && sp.s1 === 0 && sp.s2 === null, { sp, exp0 });
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, 'rev-split.png'), fullPage: true }); }
  await p.focus('#revRoot select[data-rev="startBack"]');
  await p.selectOption('#revRoot select[data-rev="startBack"]', '0');
  await p.waitForFunction(() => document.querySelector('#revMain .rev-tbl:not(.det) tbody tr').getAttribute('data-ym') === '2026-11');
  t('8f. 表示の始まりを「今月から」に変えられ、端末に残る', JSON.parse(await p.evaluate(() => localStorage.getItem('rmaster_rev_ui'))).startBack === 0);
  await p.selectOption('#revRoot select[data-rev="startBack"]', '5');
  await p.uncheck('#revRoot input[data-rev="split"]');

  /* 3. 入院の記録: 1人目は9月に10日入院 → 11月の入金（9月分）が減る */
  const hosp = await p.evaluate(() => {
    const o = revCompute_(), M = o.months.find((x) => x.ym === '2026-11'), id = String(roster[0].id), r = M.rows.find((x) => x.key === id);
    const id2 = String(roster[1].id), M1 = o.months.find((x) => x.ym === '2027-01'), r2 = M1.rows.find((x) => x.key === id2);
    return { absent: r && r.svcAbsent, lost: r && r.careLostAbsent, r2abs: r2 && r2.svcAbsent, monthLost: M.careLostAbsent };
  });
  t('3. 入院の記録（9/11〜9/20）で11月の入金が10日分減る', hosp.absent === 10 && hosp.lost > 0 && hosp.monthLost >= hosp.lost, hosp);
  t('3b. 今入院中で戻る日が分からない方は「今月末に戻る」とみなす（11月分＝1月の入金で入院は11月の30日のうち10/30〜の分）', hosp.r2abs === 30, hosp);
  await p.click('#revRoot tr[data-ym="2026-11"]');
  const why = await p.$eval('#revMain .rev-tbl.det', (el) => el.textContent);
  t('3c. 11月の内訳の理由に「入院 10日」が出る', /入院 10日/.test(why));

  /* 3d. 入院中に止まる食費・光熱費（本人指示 2026-12-25） */
  const stop = await p.evaluate(() => { const o = revCompute_(), id = String(roster[0].id), g = (ym) => o.months.find((x) => x.ym === ym).rows.find((r) => r.key === id);
    const f = o.F.fees[g('2026-09').level]; return { f, sep: g('2026-09').facilityAccrual, sepCash: g('2026-09').facility, octCash: g('2026-10').facility, tile: document.querySelectorAll('#revMain .rev-tile')[3].textContent, warn: (document.querySelector('#revMain .rev-warn') || {}).textContent || '' }; });
  t('3d. 9月の入院10日分の食費・光熱費（18,000円）が利用した月で減り、受け取りは10月に差し引く（施設情報の額を使う）', stop.f - stop.sep === 18000 && stop.sepCash === stop.f && stop.f - stop.octCash === 18000 && /介護報酬と食費・光熱費/.test(stop.tile) && !/入院中に止まる/.test(stop.warn), stop);
  await p.click('#revRoot tr[data-ym="2026-10"]');
  t('3e. 10月の内訳の理由に、前の月の入院で差し引いた額が出る', /前の月の入院 10日で食費・光熱費 −18,000円/.test(await p.$eval('#revMain .rev-tbl.det', (el) => el.textContent)));
  /* 直すと共通 DB に登録され、全部の端末に効く。端末には残さない（本人指示 2026-12-25「私の手作業が極限まで減るよう」） */
  const IN = (k) => '#revRoot input[data-rev="stop"][data-k="' + k + '"]';
  const SAVE = '#revRoot [data-rev="stopsave"]', NOFOCUS = () => p.evaluate(() => document.activeElement && document.activeElement.blur());
  const saveStop = async () => { await p.click(SAVE); await p.waitForFunction(() => !REV.stopDb.busy); await p.waitForTimeout(100); };
  const put = async (k, v) => { await p.fill(IN(k), v); await saveStop(); };
  const FEE1 = sample.residenceFees.monthly['要介護1'];
  const st0 = () => p.evaluate(() => ({ total: (revStop_().stop || {}).total, src: document.getElementById('revStopSrc').textContent, ls: Object.keys(localStorage).filter((k) => /rev_stop/.test(k)).length, vals: [...document.querySelectorAll('#revRoot input[data-rev="stop"]')].map((e) => e.value).join() }));
  await p.fill(IN('meal'), '30000'); await NOFOCUS(); await p.waitForTimeout(200);
  t('3f0. 打っただけでは登録しない・計算も変えない・描き直しても入れた額が残る', stopDb.puts.length === 0 && (await st0()).total === 54000 && await p.evaluate(() => { revRedraw_(); return document.querySelector('#revRoot input[data-rev="stop"]').value; }) === '30000');
  await put('meal', '30000');
  const st2 = await st0();
  t('3f. 画面で食費を直すと共通 DB に登録され、すぐ数え直す・端末には残さない', st2.total === 39000 && st2.ls === 0 && /全部の端末/.test(st2.src) && JSON.stringify(stopDb.puts) === JSON.stringify([{ p_meal: 30000, p_utility: 9000, p_base: FEE1, p_rev: 0 }]), { st2, puts: stopDb.puts });
  stopDb.fail = true; await put('meal', '31000'); stopDb.fail = false;
  const st3 = await st0();
  t('3f2. 登録できない時は計算を変えず、入れた額は欄に残す', st3.total === 39000 && st3.vals === '31000,9000', st3);
  stopDb.row = { rev: 5, meal: 41000, utility: 9500, base: null }; await put('meal', '32000');
  const st4 = await st0();
  t('3f3. ほかの端末が先に直していた時は上書きせず、今の額を出す', stopDb.row.meal === 41000 && st4.vals === '41000,9500' && st4.total === 50500, st4);
  stopDb.lost = true; await put('meal', '42000'); stopDb.lost = false;
  const st6 = await st0();
  t('3f5. 登録は済んで返事だけ届かない時は、読み直して登録済みにする', st6.total === 51500 && /登録済み/.test(st6.src) && stopDb.row.rev === 6, { st6, row: stopDb.row });
  const n6 = stopDb.puts.length;
  await p.click(IN('meal')); await p.keyboard.press('Control+A'); await p.keyboard.type('49-500'); await saveStop();
  t('3f6. 数字として読めない額は登録しない', stopDb.puts.length === n6 && stopDb.row.meal === 42000, stopDb.puts.slice(n6));
  stopDb.wait = 400; await p.fill(IN('meal'), '43000'); await p.click(SAVE); await p.click(SAVE, { force: true }).catch(() => {}); await p.click(IN('utility')); await p.keyboard.type('85', { delay: 100 }); await p.waitForFunction(() => !REV.stopDb.busy); await p.keyboard.type('00', { delay: 50 }); await p.waitForTimeout(300); stopDb.wait = 0;
  t('3f7. 登録中に続けて打っても・二度押しでも、打ちかけの額は登録されない', stopDb.puts.length === n6 + 1 && stopDb.row.meal === 43000 && stopDb.row.utility === 9500, stopDb.puts.slice(n6));
  await p.fill(IN('meal'), ''); await p.fill(IN('utility'), ''); await saveStop();
  const st5 = await st0();
  t('3f4. 両方を空にすると施設情報の額に戻り、欄にもその額が出る', st5.vals === '45000,9000' && /施設情報/.test(st5.src) && stopDb.row.meal === null && stopDb.row.utility === null, { st5, row: stopDb.row });
  await p.evaluate(() => { SUFacility.__s = SUFacility.section; SUFacility.section = (n) => (n === 'residenceFees' ? { monthly: SUFacility.__s(n).monthly } : SUFacility.__s(n)); revRedraw_(); });
  t('3g. 額がどこにも無い時は、入院で減る分が少ないと知らせる', /入院中に止まる食費・光熱費の額が入っていない/.test(await p.$eval('#revMain .rev-warn', (e) => e.textContent)) && /介護報酬だけ/.test(await p.$$eval('#revMain .rev-tile', (l) => l[3].textContent)));
  await p.evaluate(() => { SUFacility.section = SUFacility.__s; revRedraw_(); });

  /* 4. 入居予定を足す（12/10・要介護3） */
  const before = await p.evaluate(() => { const o = revCompute_(), g = (ym) => o.months.find((x) => x.ym === ym); return { dec: g('2026-12').facility, feb: g('2027-02').care }; });
  await p.focus('#revPType');
  await p.selectOption('#revPType', 'in');
  await p.selectOption('#revPLv', '要介護3');
  await p.fill('#revPDate', '2026-12-10');
  await p.click('[data-rev="addplan"]');
  await p.waitForSelector('#revRoot .rev-plist li');
  const after = await p.evaluate(() => { const o = revCompute_(), g = (ym) => o.months.find((x) => x.ym === ym); return { dec: g('2026-12').facility, feb: g('2027-02').care }; });
  const fee3 = sample.residenceFees.monthly['要介護3'];
  t('4. 12月の施設の利用料の入金が「12月の日割り（22/31）＋1月分」増える', after.dec - before.dec === Math.round(fee3 * 22 / 31) + fee3, { before, after });
  t('4b. 2か月後（2月）の入金に12月分の介護報酬の日割り（5日以降なので差し引かない）', after.feb - before.feb === Math.round(LIMITS['要介護3'] * 22 / 31 * 10), { before, after });

  /* 5. 書かない・残さない */
  const writes = sent.filter((a) => a && !/^(getRoster|getBulk|getResident|stateRev|ping|getMealList|getListFull|getMedDict|getSection|getMedsBulk|medCand:ping|medCand:list|medCand:yjAudit:count|cs:get:care_schedule_v2)$/.test(a));
  t('5. 入居者マスタ・週間計画へ書く要求が0本', writes.length === 0, writes);
  const ls = await p.evaluate(() => ({ ui: localStorage.getItem('rmaster_rev_ui'), fees: localStorage.getItem('rmaster_rev_fees'), all: Object.keys(localStorage).map((k) => k + '=' + localStorage.getItem(k)).join('\n') }));
  const names = await p.evaluate(() => roster.map((r) => r.name));
  t('5b. 端末に氏名を残していない（収支の見通しの鍵にも名簿の氏名が入っていない）', !names.some((n) => (ls.ui || '').includes(n) || (ls.fees || '').includes(n)));
  await p.focus('#revRoot select[data-rev="months"]');   /* 実機では選んだ時にフォーカスが残る（反証レビュー指摘1） */
  await p.selectOption('#revRoot select[data-rev="months"]', '6');
  await p.waitForFunction(() => document.querySelectorAll('#revMain .rev-tbl:not(.det) tbody tr').length === 11);
  /* 前提の数字を入力中（フォーカスあり）に Enter で確定しても描き直す（反証レビュー指摘1） */
  const bLost = await p.evaluate(() => revCompute_().months[0].care);
  await p.fill('#revRoot input[data-k="deduct"]', '3000');
  await p.press('#revRoot input[data-k="deduct"]', 'Enter');
  await p.waitForTimeout(200);
  const shownNow = await p.$eval('#revMain .rev-tbl:not(.det) tbody tr td.tot', (td) => Number(td.textContent.replace(/[^\d]/g, '')));
  const calcNow = await p.evaluate(() => revCompute_().months[0].total);
  t('5d. 差し引く単位を入力して確定すると、すぐ表が変わる（入力中の守りに止められない）', shownNow === calcNow && (await p.evaluate(() => revCompute_().months[0].care)) < bLost, { shownNow, calcNow });
  await p.fill('#revRoot input[data-k="deduct"]', '2000');
  await p.press('#revRoot input[data-k="deduct"]', 'Enter');
  /* 2回目の審査の指摘: 金額を入れて Tab で次の欄へ移れる・裏の描き直しで入れかけの予定が消えない */
  await p.focus('#revRoot input[data-lv="要支援1"]');
  await p.keyboard.type('90000');
  await p.keyboard.press('Tab');
  await p.waitForTimeout(150);
  const fk = await p.evaluate(() => { const a = document.activeElement; return a && a.getAttribute('data-lv'); });
  t('5e. 金額を入れて Tab を押すと次の欄（要支援2）へ移る（描き直しで入力欄から外れない）', fk === '要支援2', fk);
  await p.selectOption('#revPType', 'out');
  await p.fill('#revPDate', '2027-01-15');
  await p.evaluate(() => { renderRoster(); });
  await p.waitForTimeout(100);
  const kept = await p.evaluate(() => ({ ty: document.getElementById('revPType').value, d: document.getElementById('revPDate').value }));
  t('5f. 1分ごとの読み直し（renderRoster）が走っても、入れかけの予定（種類・日付）が消えない', kept.ty === 'out' && kept.d === '2027-01-15', kept);
  await p.evaluate(() => { REV.force = true; renderRoster(); });
  const kept2 = await p.evaluate(() => ({ ty: document.getElementById('revPType').value, d: document.getElementById('revPDate').value }));
  t('5g. 画面を作り直しても、入れかけの予定はメモリの控えから戻る', kept2.ty === 'out' && kept2.d === '2027-01-15', kept2);
  await p.evaluate(() => { REV.form = {}; localStorage.removeItem('rmaster_rev_fees'); REV.force = true; renderRoster(); });
  t('5c. 期間の選びは端末に残る（読み込み直しても6か月）', JSON.parse(await p.evaluate(() => localStorage.getItem('rmaster_rev_ui'))).months === 6);

  /* 7. 印刷に出ない・はみ出さない */
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await p.screenshot({ path: path.join(shots, 'rev-pc.png'), fullPage: true }); }
  await p.emulateMedia({ media: 'print' });
  t('7. 印刷では収支の見通しを出さない', await p.$eval('#revRoot', (el) => getComputedStyle(el).display) === 'none');
  await p.emulateMedia({ media: 'screen' });
  const ov = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  t('7b. PC の幅で横にはみ出さない', ov <= 0, ov);
  const col = await p.evaluate(() => { const T = document.querySelector('#revMain .rev-tbl:not(.det)'), x = (r) => [...r.children].map((c) => Math.round(c.getBoundingClientRect().right)); return { h: x(T.tHead.rows[0]), b: x(T.tBodies[0].rows[0]), al: getComputedStyle(T.tBodies[0].rows[0].cells[2]).textAlign }; });
  t('7b2. 表の見出しと数字の列がそろう（出来事の窓の見た目が掛からない）', JSON.stringify(col.h) === JSON.stringify(col.b) && col.al === 'right', col);
  t('7c. 画面の例外0件', errs.length === 0, errs);
  await p.reload({ waitUntil: 'load' });
  await p.waitForSelector('#revMain .rev-tbl tbody tr', { timeout: 20000 });
  t('7d. 読み込み直しても収支の見通しのまま（原則11）', await p.$eval('.vtab[data-v="rev"]', (b) => b.getAttribute('aria-selected')) === 'true');
  await ctx.close();

  /* iPhone の幅 */
  {
    const o2 = await open('office', 390);
    await o2.p.waitForFunction(() => window.roster && roster.length > 0, null, { timeout: 20000 });
    /* スマホではタブが「表示」のボタンに畳まれている（2026-12-27 案B）ので、開いてから選ぶ */
    await o2.p.waitForFunction((q) => !document.querySelector(q).hidden, T_REV, { timeout: 20000 });
    await o2.p.click('#vfSeeBtn');
    await o2.p.waitForSelector(T_REV, { state: 'visible', timeout: 20000 });
    await o2.p.click(T_REV);
    await o2.p.waitForSelector('#revMain .rev-tbl tbody tr', { timeout: 20000 });
    await o2.p.waitForTimeout(800);
    const ov2 = await o2.p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    t('7e. iPhone の幅（390px）で横にはみ出さない（表は枠の中で横に送る）', ov2 <= 0, ov2);
    const small = await o2.p.evaluate(() => [...document.querySelectorAll('#revRoot button, #revRoot select, #revRoot input')].filter((el) => el.offsetParent && (el.type === 'checkbox' ? el.closest('label') : el).getBoundingClientRect().height < 44)   /* チェックボックスは押せる範囲＝ラベル全体で測る */.map((el) => el.outerHTML.slice(0, 80)));
    t('7f. iPhone の幅で押す所は高さ44px以上', small.length === 0, small);
    if (shots) await o2.p.screenshot({ path: path.join(shots, 'rev-iphone.png'), fullPage: true });
    await o2.ctx.close();
  }

  /* 10. 空室と案件（管理者だけ） */
  {
    const q = await open('office', 1280, { q: '?view=rev', vac: true }), { p: v, vac } = q;
    await v.waitForFunction(() => {
      const e = document.querySelector('#revVac');
      return e && e.querySelector('.vac-two') && !e.textContent.includes('読み込み中') && REV.st && !REV.stLoading && window.csRateMaster_;
    }, null, { timeout: 30000 });
    await v.waitForTimeout(400);
    const txt = () => v.$eval('#revVac', (e) => e.innerText);
    const has = (re) => v.waitForFunction((s) => new RegExp(s).test(document.querySelector('#revVac').innerText), re.source, { timeout: 10000 }).then(() => true, () => false);
    const T1 = await v.$$eval('#revVac .rev-tile', (l) => l.map((e) => e.innerText.replace(/\s+/g, ' ')));
    t('10. 今の空室・1室1日の額・入院中の減り・止まっている案件の4つが出る', T1.length === 4 && /今の空室 1 ?室/.test(T1[0]) && /入院中 1名/.test(T1[2]) && /止まっている案件 2 ?件/.test(T1[3]), T1);
    const exp = await v.evaluate(() => {
      const o = revCompute_(), M = o.months.find((x) => x.ym === '2026-11'), Y = RevenueCalc.yen;
      const care = (lv) => Math.max(0, o.L.limits[lv] - 2000) * o.L.feePerUnit;
      const full = M.rows.filter((r) => r.stay === r.md && o.F.fees[r.level] != null);
      return { day: Y(full.reduce((s, r) => s + o.F.fees[r.level] + care(r.level), 0) / full.length / 30), hz: Y((care(roster[1].careLevel) + 45000 + 9000) / 30),
        week3: Y((care('要介護3') + o.F.fees['要介護3']) / 30 * 7), m3: Y(care('要介護3') + o.F.fees['要介護3']), m1: Y(care('要介護1') + o.F.fees['要介護1']) };
    });
    t('10b. 1室1日の額・入院中の1日の減りが、収支の見通しの計算から出した額と同じ', T1[1].includes(exp.day) && T1[2].includes(exp.hz), { T1, exp });
    const s1 = await txt();
    t('10c. 段階ごとに件数と月の合計が並ぶ（確度は掛けない・見送りは出ない）', s1.includes(exp.m3 + '円') && s1.includes(exp.m1 + '円') && /確度は掛けていません/.test(s1) && !/りぬる/.test(s1));
    t('10d. 止まっている案件に「1週間早く決まると」と、予定の居室の空いた日数が並ぶ', s1.includes('約 ' + exp.week3 + '円') && /103（空いて18日）/.test(s1) && /（平均で）/.test(s1), s1);
    t('10e. 見込みの数字で請求には使わないと明記し、案件の名前の記号は文字のまま出る', /見込みの数字です。請求には使いません。/.test(s1) && (await v.$$('#revVac td b, #revVac th b')).length === 0);
    t('10f. 台帳は読み取り1回だけで、開いた画面の名前を添える', vac.cases.length === 1 && vac.cases[0].action === 'get' && vac.cases[0].screen === 'resident-master-rev' && vac.events === 1, vac);
    const tops = [];
    for (const w of [1440, 1280, 1100, 1024]) { await v.setViewportSize({ width: w, height: 900 }); tops.push([w].concat(await v.$$eval('#revVac .vac-two thead', (l) => l.map((x) => Math.round(x.getBoundingClientRect().top * 10) / 10)))); }
    const fit = [];
    for (const w of [1440, 1280, 1024, 900, 390]) { await v.setViewportSize({ width: w, height: 900 }); fit.push([w].concat(await v.evaluate(() => [
      [...document.querySelectorAll('#revVac .rev-tile .k')].filter((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().height > parseFloat(getComputedStyle(e).fontSize) * 1.9; }).length,
      [...document.querySelectorAll('#revVac .vac-two .rev-tw')].filter((e) => e.scrollWidth > e.clientWidth + 1).length]))); }
    t('10f3. 大きな数字のタイトルがどの幅でも1行・左右の表の右端が切れない', fit.every((x) => x[1] === 0 && x[2] === 0), fit);
    await v.setViewportSize({ width: 1280, height: 900 });
    t('10f2. 「空いている部屋」と「止まっている案件」の表の見出しの行が、どの幅でも同じ高さにそろう', tops.every((x) => x.length === 3 && Math.abs(x[1] - x[2]) < 1), tops);
    if (shots) { await v.evaluate(() => { document.querySelectorAll('body *').forEach((e) => { if (/fixed|sticky/.test(getComputedStyle(e).position)) e.style.visibility = 'hidden'; }); }); }   /* 画面の下に付いた帯が表に重なって写らないように */
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await v.locator('#revVac').screenshot({ path: path.join(shots, 'vac-pc.png') }); }
    await v.click('#vacSum-cases');
    await v.evaluate(() => { renderRoster(); });
    await v.waitForTimeout(300);
    t('10g. 描き直しても、開いた「案件ごとの見込み」が閉じず、台帳も読み直さない', await v.$eval('[data-vac="cases"]', (d) => d.open) && vac.cases.length === 1 && vac.events === 1);
    const s2 = await v.$eval('[data-vac="cases"]', (d) => d.innerText);
    t('10g2. 案件ごとの見込みに、入居の予定日と介護度が未定の印が出る', /2026\/12\/10/.test(s2) && /介護度が未定/.test(s2), s2);
    /* 下の収支の見通しの本体にも自動で入る（本人指示 2026-12-25） */
    const au = () => v.evaluate(() => { const o = revCompute_(), g = (ym) => o.months.find((x) => x.ym === ym); return { nov: g('2026-11').people, dec: g('2026-12').people, c3: g('2026-12').rows.filter((r) => r.key === 'case-c3').map((r) => [r.level, r.facilityAccrual, r.visitShare != null]), list: (document.querySelector('[data-rev-auto]') || {}).textContent || '', shown: document.querySelector('#revMain .rev-tbl:not(.det) tr[data-ym="2026-12"] td').textContent }; });
    const a1 = await au();
    t('10p. 入居決定の案件が、手で足さなくても本体の見通しに入り、一覧に出る（名前の記号は文字のまま）', a1.c3.length === 1 && a1.c3[0][0] === '要介護1' && a1.c3[0][2] && /2026\/11\/25　入居（決まった案件）：架空案件 <b>とち<\/b>/.test(a1.list) && a1.shown === a1.dec + '名', a1);
    await v.click('#revAutoSum');
    await v.uncheck('[data-rev="auto"]');
    const a2 = await au();
    t('10q. チェックを外すと自動の分が抜け、端末に選びだけが残る', a2.dec === a1.dec - 1 && a2.list === '' && await v.evaluate(() => JSON.parse(localStorage.getItem('rmaster_rev_ui')).auto === false), a2);
    await v.check('[data-rev="auto"]');
    t('10r. 戻すとまた入り、開いた一覧は開いたまま', (await au()).dec === a1.dec && await v.$eval('[data-rev-auto]', (d) => d.open));
    /* 退去の出来事が入った日に見通しが変わる（出来事の窓を閉じた時の合図） */
    vac.rows = [evRow(1, 'R04', 'leave', '2026-11-06'), evRow(2, 'R01', 'leave', '2026-11-20')];
    await v.evaluate(() => { RmVacancy.refresh(); });
    const up = await has(/今の空室\s*2\s*室/), s3 = await txt();
    t('10h. 退去の出来事を入れると、確定の前でも空室が2室になり、先の退去が「これからの空室」に出る', up && /出来事・確定前/.test(s3) && /11\/21から 3室/.test(s3), s3.slice(-1500));
    const a3 = await au();
    t('10s. 退去の出来事が、本体の人数と一覧にも自動で入る（2名の退去で12月は2名減る）', a3.dec === a1.dec - 2 && /退去/.test(a3.list), a3);
    vac.rows = [];
    await v.evaluate(() => { RmVacancy.refresh(); });
    t('10h2. 出来事を取り消すと1室へ戻る', await has(/今の空室\s*1\s*室/));
    /* 開いたまま朝になった時・押している間に届いた時・名簿が空の時 */
    await v.evaluate(() => { REV.ptrDown = true; window.revToday_ = () => '2026-11-08'; RmVacancy.show(false); });
    const held = /103\s*18日/.test(await txt());
    await v.evaluate(() => { window.dispatchEvent(new PointerEvent('pointerup')); });
    t('10h3. 日が変わると空いた日数が進み、案件を読み直す（押している間は待ち、離すと出る）', held && await has(/103\s*19日/) && vac.cases.length === 2, vac.cases.length);
    await v.evaluate(() => { window.__r = roster; roster = []; RmVacancy.show(false); });
    t('10h4. 名簿が読めていない時は、全室空室と言わない', await has(/名簿をまだ読めていません/) && !/今の空室/.test(await txt()));
    await v.evaluate(() => { roster = window.__r; RmVacancy.show(false); });
    vac.fail = true;
    await v.click('[data-rev="reload"]');
    t('10i. 台帳を読めない時は知らせ、前に読めた案件で出していると書く', await has(/案件を読めませんでした（前に読めた時の案件/));
    vac.fail = false;
    const left = await v.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)) + location.href);
    t('10j. 端末・住所・console に案件の名前と電話が残らない', !/架空案件|000-9999/.test(left) && !q.logs.some((x) => /架空案件|000-9999/.test(x)));
    t('10k. 電話などの使わない項目を画面に出さず、Google の台帳を読まない', !(await v.content()).includes('000-9999') && !q.sent.some((a) => /admission/.test(a || '')));
    t('10l. 横にはみ出さない・画面の例外0件', (await v.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0 && q.errs.length === 0, q.errs);
    Object.assign(q.who, OFFICE);
    await v.evaluate(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' })); });
    await v.waitForFunction(() => revSt_ === 'no', null, { timeout: 10000 });
    t('10m. 事務所のアカウントへ替わると、案件も金額も画面から消える', !(await v.content()).includes('架空案件') && !(await seen(v, '#revVac')));
    await q.ctx.close();
    const m = await open('office', 390, { q: '?view=rev', vac: true });
    await m.p.waitForSelector('#revVac .vac-two .rev-tbl', { timeout: 30000 });
    await m.p.waitForTimeout(800);
    const mo = await m.p.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small: [...document.querySelectorAll('#revVac summary, #revVac a')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44).length }));
    t('10n. iPhone の幅で横にはみ出さず、押す所は44px以上', mo.over <= 0 && mo.small === 0, mo);
    t('10o. iPhone の幅でも表の形のまま（見出しの行が出る）', await m.p.$eval('#revVac .rev-tbl', (T) => getComputedStyle(T.rows[1]).display === 'table-row' && getComputedStyle(T.tHead).display !== 'none'));
    /* 画面の下に固定の帯（一覧・新規…）は、文章の上を通るだけ。いちばん下まで送った時に、何も帯の下に残らない */
    const end = await m.p.evaluate(async () => { window.scrollTo(0, document.documentElement.scrollHeight); await new Promise((k) => setTimeout(k, 200)); return { last: document.getElementById('revRoot').getBoundingClientRect().bottom, bar: document.querySelector('.bnav').getBoundingClientRect().top }; });
    t('10p. iPhone の幅で、いちばん下まで送ると最後の文章が下の帯に隠れない', end.last <= end.bar, end);
    await m.p.evaluate(() => { document.querySelectorAll('#revVac details, #revVac [aria-expanded]').forEach((d) => { if ('open' in d) d.open = true; }); });   /* 畳んだ表も開いて測る */
    const wide = await m.p.$$eval('#revVac .rev-tw', (l) => l.filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.querySelector('caption').textContent + ' ' + e.scrollWidth + '>' + e.clientWidth));
    t('10q. iPhone の幅で、表の右側が切れない（横に送らなくても全部の列が見える）', wide.length === 0, wide);
    await m.p.evaluate(() => { document.querySelectorAll('#revVac details').forEach((d) => { d.open = false; }); });
    /* 固定の帯・見出し・報告のボタンが、文章に重なって写らないように */
    if (shots) await m.p.evaluate(() => { document.querySelectorAll('body *').forEach((e) => { if (/fixed|sticky/.test(getComputedStyle(e).position)) e.style.visibility = 'hidden'; }); });
    if (shots) await m.p.locator('#revVac').screenshot({ path: path.join(shots, 'vac-iphone.png') });
    await m.ctx.close();
  }

  /* 17. 自費サービスと生活保護の方の利用料（金額は架空） */
  {
    const SVC = { rates: [{ from: '2000-01', ex: 1000, me: 2000, ti: 3000, unit: 100, tax: 10, rev: 1 }],
      rows: [{ rid: 'R01', active: true, from: '2000-01', ex: true, me: false, ti: false, mi: 30, to: true, ty: 900, rev: 1 }, { rid: 'R05', active: true, from: '2026-11', ex: false, me: true, ti: false, mi: 0, to: null, ty: 0, rev: 1 }] };
    const q = await open('office', 1280, { q: '?view=rev', welIds: ['R02'], svc: { rates: SVC.rates, rows: SVC.rows.slice() } }), v = q.p, more = q.more;
    await v.waitForFunction(() => document.querySelector('#revMain .rev-tbl') && REV.st && !REV.stLoading && REV.svc.st === 'ok' && REV.welDb.st === 'ok' && bkRows && document.querySelector('#revVac .vac-two'), null, { timeout: 30000 });
    await v.waitForTimeout(400);
    const look = () => v.evaluate(() => { const o = revCompute_(), g = (ym, k) => (o.months.find((x) => x.ym === ym).rows.find((x) => x.key === k) || {}), M = o.months.find((x) => x.ym === '2026-11'), T = document.querySelector('#revMain .rev-tbl:not(.det)');
      const n = (e) => Number(e.textContent.replace(/[^\d]/g, ''));
      return { heads: [...T.tHead.rows[0].cells].map((c) => c.textContent), self: M.self, total: M.total, shown: n(T.querySelector('tr[data-ym="2026-11"] td.tot')), det: [...document.querySelectorAll('#revMain .rev-tbl.det tbody td.tot')].reduce((s, e) => s + n(e), 0),
        r1: g('2026-11', 'R01').self, r1acc9: g('2026-09', 'R01').selfAccrual, r1cash10: g('2026-10', 'R01').self, r5: [g('2026-11', 'R05').self, g('2026-12', 'R05').self], w: g('2027-02', 'R02').facilityAccrual, wl: o.F.fees[g('2027-02', 'R02').level],
        warn: (document.querySelector('#revMain .rev-warn') || {}).textContent || '', detail: document.querySelector('#revMain .rev-tbl.det').textContent, vac: document.querySelector('#revVac').innerText, tip: document.querySelector('#revRoot g.bar[data-ym="2026-11"] title').textContent }; });
    const a = await look();
    t('17. 自費サービスが自動で入り、表・内訳・グラフの説明に出て、足すと合計に一致する', a.heads.includes('自費サービス') && a.self === 2220 && a.r1 === 2220 && a.total === a.shown && a.total === a.det && /自費サービス 2,220円/.test(a.tip) && /10月分の自費サービス/.test(a.detail), a);
    t('17b. 入院の10日分は支援とトロミ代だけが減り、翌月に入る・「◯月分から」の方は11月分から（入るのは12月）', a.r1acc9 === 1100 + Math.round(1120 * 20 / 30) && a.r1cash10 === a.r1acc9 && a.r5[0] === 0 && a.r5[1] === 2200, a);
    t('17c. 生活保護の額がまだ無い時は、ほかの方と同じ表で数えて知らせる', a.w === a.wl && /生活保護の方が1名いますが/.test(a.warn) && /今は額が入っていないので/.test(await v.$eval('[data-vac="how"]', (e) => e.textContent)), a.warn);
    const F = (k) => '#revRoot input[data-rev="wel"][data-k="' + k + '"]';
    await v.fill(F('fee'), '20000'); await v.fill(F('meal'), '30000'); await v.click('[data-rev="welsave"]'); await v.waitForTimeout(200);
    t('17d. 食費・光熱費が利用料より多い時は登録しない', more.welPuts.length === 0);
    await v.fill(F('fee'), '60000'); await v.fill(F('utility'), '3000'); await v.click('[data-rev="welsave"]');
    await v.waitForFunction(() => REV.welDb.rev === 1 && !REV.welDb.busy); await v.waitForTimeout(200);
    const b = await look();
    t('17e. 登録すると、その方の利用料がすぐ生活保護の額になり、知らせが消える（ほかの方は変わらない）', b.w === 60000 && !/生活保護/.test(b.warn) && JSON.stringify(more.welPuts) === JSON.stringify([{ p_fee: 60000, p_meal: 30000, p_utility: 3000, p_rev: 0 }]) && q.stopDb.puts.length === 0 && /登録済みの額/.test(await v.$eval('#revWelSrc', (e) => e.textContent)), { b, puts: more.welPuts });
    const hz = await v.evaluate(() => { const L = revLimits_(), lv = RevenueCalc.normLevel(roster[1].careLevel); return RevenueCalc.yen(((L.limits[lv] - 2000) * L.feePerUnit + 33000) / 30); });
    t('17f. 「空室と案件」の入院中の減収も、生活保護の食費・光熱費で数える', b.vac.includes(hz + '円') || b.vac.replace(/\s/g, '').includes(hz + '円'), { hz, v: b.vac.slice(0, 500) });
    t('17g. PC の幅で横にはみ出さず、表の見出しと数字の列がそろう', await v.evaluate(() => { const T = document.querySelector('#revMain .rev-tbl:not(.det)'); return document.documentElement.scrollWidth <= document.documentElement.clientWidth && T.tHead.rows[0].cells.length === T.tBodies[0].rows[0].cells.length && (() => { const D = document.querySelector('#revMain .rev-tbl.det'); return D.tHead.rows[0].cells.length === D.tBodies[0].rows[0].cells.length && D.tFoot.rows[0].cells.length === D.tHead.rows[0].cells.length; })(); }));
    if (shots) { await v.screenshot({ path: path.join(shots, 'svc-pc.png'), fullPage: true }); }
    await v.check('#revRoot input[data-rev="split"]');
    t('17h. 訪問と通所に分けても、列の数がそろう', await v.evaluate(() => [...document.querySelectorAll('#revMain .rev-tbl')].every((T) => [...T.rows].filter((x) => !x.querySelector('caption')).every((x) => x.cells.length === T.tHead.rows[0].cells.length))));
    await v.uncheck('#revRoot input[data-rev="split"]');
    more.svc.rows[0] = Object.assign({}, more.svc.rows[0], { me: true, rev: 2 });
    await v.evaluate(() => { revSvcChanged_(); });
    t('17i. 自費サービスの窓で直した使用が、閉じた時の合図で入る', await v.waitForFunction(() => revCompute_().months.find((x) => x.ym === '2026-11').self === 4420, null, { timeout: 5000 }).then(() => true, () => false));
    more.svcFail = true; await v.evaluate(() => { revSvcChanged_(); });
    t('17j. 読み直せない時は、前に読んだ内容で数えて知らせる', await v.waitForFunction(() => /自費サービスを読めなかったため、前に読んだ内容/.test((document.querySelector('#revMain .rev-warn') || {}).textContent || ''), null, { timeout: 5000 }).then(() => true, () => false) && (await look()).self === 4420);
    more.svcFail = false; more.svc.rates = [];
    await v.evaluate(() => { revSvcChanged_(); });
    t('17k. 単価が無い時は0円で数えて知らせる', await v.waitForFunction(() => /自費サービスの単価が無い月/.test((document.querySelector('#revMain .rev-warn') || {}).textContent || ''), null, { timeout: 5000 }).then(() => true, () => false));
    const left = await v.evaluate(() => Object.entries(localStorage).concat(Object.entries(sessionStorage)).filter(([k, x]) => /svc|welfare|wel_/.test(k) || (/^rmaster_rev/.test(k) && /60000|welfare|svc/.test(x))));
    t('17l. 使用・単価・生活保護の額を端末に残さない・画面の例外0件', left.length === 0 && q.errs.length === 0, { left, e: q.errs });
    Object.assign(q.who, OFFICE);
    await v.evaluate(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' })); });
    await v.waitForFunction(() => revSt_ === 'no', null, { timeout: 10000 });
    t('17m. 事務所のアカウントへ替わると、使用・単価・額を捨てる', await v.evaluate(() => !REV.svc.st && !REV.welDb.st && !REV.svc.by));
    await q.ctx.close();
    const n = await open('office', 390, { q: '?view=rev', welIds: ['R02'], svc: SVC, wel: 'none' });
    await n.p.waitForFunction(() => document.querySelector('#revMain .rev-tbl') && REV.svc.st === 'ok' && REV.welDb.st === 'none' && bkRows, null, { timeout: 30000 });
    await n.p.waitForTimeout(500);
    t('17n. 口が無い時（統合 0267 の前）も今までどおり動き、準備がまだと知らせる・iPhone の幅ではみ出さない', await n.p.evaluate(() => /額を登録する準備がまだです/.test(document.querySelector('#revMain .rev-warn').textContent) && document.querySelector('[data-rev="welsave"]').disabled && document.documentElement.scrollWidth <= document.documentElement.clientWidth) && n.errs.length === 0, n.errs);
    if (shots) await n.p.screenshot({ path: path.join(shots, 'svc-iphone.png'), fullPage: true });
    await n.ctx.close();
  }

  /* 20. 月の請求の下書き（管理者だけ） */
  for (const w of [1280, 390]) {
    const q = await open('office', w, { q: '?view=rev', welIds: ['R06'], wel: { rev: 1, fee: 61000, meal: 30000, utility: 3000 }, svc: { rates: [{ from: '2000-01', ex: 1000, me: 2000, ti: 3000, unit: 100, tax: 10, rev: 1 }],
      rows: [{ rid: 'R04', from: '2000-01', ex: true, me: false, ti: false, mi: 30, to: true, ty: 1500, rev: 1 }, { rid: 'R05', from: '2000-01', ex: false, me: true, ti: false, mi: 0, to: null, ty: 0, rev: 1 }, { rid: 'R05', from: '2026-10', ex: false, me: false, ti: false, mi: 0, to: null, ty: 0, rev: 1 }] } }), { p: v, bill } = q, at = w === 390 ? 'iPhone' : 'PC';
    await v.waitForFunction(() => document.querySelector('#revVac .vac-two') && REV.st && !REV.stLoading && RmVacancy.state() === 'ok' && REV.svc.st === 'ok' && REV.welDb.st === 'ok', null, { timeout: 30000 });
    if (w === 1280) t('20. 押すまでは、部品も消耗品も入金の記録も読まない', bill.calls.length === 0 && !q.files.some((x) => /bill/.test(x)), bill.calls);
    await v.click('#billOpen');
    await v.waitForFunction(() => { const e = document.getElementById('revBill'); return e.querySelector('.bill-tbl') && !/読んでいます/.test(e.innerText); }, null, { timeout: 20000 });
    const box = (s) => v.$eval('#revBill', (e) => e.innerText.replace(/[\s ]+/g, ' ')), T = await box();
    if (w === 1280) {
      const M = await v.evaluate(() => { const o = RevenueCalc.compute({ residents: RmVacancy.forecast(revScope_().map((r) => { const b = bkOf(r), s = REV.st[r.id]; return { key: String(r.id), name: r.name, welfare: bulkTruthy(b.welfare), careLevel: r.careLevel, admit: _ymd(b.admissionDate), leave: _ymd(b.dischargeDate), active: true, hz: s.hz, absences: s.ab.map((a) => ({ from: a.from, to: a.to || '2026-11-08' })) }; })).list, start: '2026-11', months: 1, fees: revFees_().fees, absentStop: revStop_().stop, welfareFee: revWelfare_() }); return { fac: o.months[0].facility, ui: RevenueCalc.yen(o.months[0].facility) }; });
      const own = 1100 + 220 + 1500, total = M.fac + own + 900;
      t('20b. 利用料（収支の見通しと同じ計算）＋自費サービス＋消耗品が、1つの合計になる', T.includes('利用料 ' + M.ui + '・自費 2,820・消耗品 900') && T.includes(total.toLocaleString('en-US') + '円'), { M, T: T.slice(0, 900) });
      t('20c. 前の月にあって消えた項目を、氏名つきで出す', /消えた項目：食事サポートパック/.test(T) && /消えた項目：架空パッド/.test(T) && /前の月から消えた項目 2件/.test(T), T.slice(0, 1500));
      t('20d. 9月分の消耗品が未入金で、10月分と重なると知らせる', /9月分 700円 の消耗品の入金をまだ確かめていません（10月分と重なります）。予定日を過ぎています/.test(T));
      t('20e. 締めていない月・共用の分を知らせ、確定も送付もしないと明記する', /10月の消耗品はまだ締めていません/.test(T) && /共用の）消耗品 1回分/.test(T) && /確定も送付もしません/.test(T));
      t('20f. 読んだのは要る2か月分だけで、書く要求は0本', JSON.stringify(bill.calls.filter((x) => x !== 'sup_mode_get').sort()) === JSON.stringify(['sup:list', 'sup:listMoves:2026-09-01:2026-10-31', 'sup_payment_list:2023-10:2026-09'].sort()), bill.calls);
    }
    const idx = await v.evaluate(() => [...document.querySelectorAll('#revBill .bill-nm')].findIndex((e) => e.textContent === roster.find((r) => r.id === 'R04').name));
    await v.click('#billN' + idx);
    const one = await v.$eval('#revBill .bill-one', (e) => e.innerText.replace(/[\s ]+/g, ' '));
    t('20g. ' + at + '：名前を押すと1枚が開き、項目と前の月との違いが並ぶ（記号は文字のまま）', /排泄ケアパック 10月分/.test(one) && /架空おむつ<b>大<\/b> 10月分/.test(one) && /増えた 架空おむつ<b>大<\/b> 700円 900円/.test(one), one);
    const lay = await v.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut: [...document.querySelectorAll('#revBill .rev-tw')].filter((e) => e.scrollWidth > e.clientWidth + 1).length,
      small: [...document.querySelectorAll('#revBill button, #revBill select')].filter((e) => e.getBoundingClientRect().height < 44).length }));
    t('20h. ' + at + '：横にはみ出さない・表の右が切れない・押す所は44px以上', lay.over <= 0 && lay.cut === 0 && lay.small === 0, lay);
    if (shots) { await v.addStyleTag({ content: '#suReportBtn{visibility:hidden}' }); await v.evaluate(() => { document.querySelectorAll('body *').forEach((e) => { if (/fixed|sticky/.test(getComputedStyle(e).position)) e.style.visibility = 'hidden'; }); }); await v.locator('#revBill').screenshot({ path: path.join(shots, 'bill-' + w + '.png') }); }
    if (w === 1280) {
      await v.evaluate(() => { REV.force = true; renderRoster(); });
      t('20i. 画面を作り直しても、開いた1枚が残り、読み直さない', await v.$('#revBill .bill-one') !== null && bill.calls.filter((x) => x === 'sup:list').length === 1);
      await v.selectOption('#billYm', '-1');
      await v.waitForFunction(() => /10月の請求の合計/.test(document.getElementById('revBill').innerText) && !/読んでいます/.test(document.getElementById('revBill').innerText));
      t('20j. 請求する月を替えると、その月に要る分を読み直す', bill.calls.includes('sup:listMoves:2026-08-01:2026-09-30'), bill.calls);
      bill.fail = true; await v.click('[data-rev="reload"]');
      await v.waitForFunction(() => /消耗品を読めなかったため/.test(document.getElementById('revBill').innerText), null, { timeout: 10000 });
      const F = await box();
      t('20k. 消耗品を読めない時は0円と言わず、入っていないと知らせる', /消耗品 —/.test(F) && /未読/.test(F), F.slice(0, 600));
      const nm = await v.evaluate(() => roster.map((r) => r.name).filter(Boolean)), left = await v.evaluate(() => { const o = {}; Object.keys(localStorage).filter((k) => /rev|bill|sup/i.test(k)).forEach((k) => { o[k] = localStorage.getItem(k); }); return JSON.stringify(o) + JSON.stringify(Object.assign({}, sessionStorage)) + location.href; });
      t('20l. 端末・住所・console に氏名と品目が残らない・画面の例外0件', !nm.some((n) => left.includes(n) || q.logs.some((x) => x.includes(n))) && !/架空おむつ/.test(left) && q.errs.length === 0, q.errs);
      Object.assign(q.who, OFFICE); await v.evaluate(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' })); });
      await v.waitForFunction(() => revSt_ === 'no', null, { timeout: 10000 });
      t('20m. 事務所のアカウントへ替わると、下書きが画面から消える', !(await v.content()).includes('架空おむつ') && !(await seen(v, '#revBill')));
    }
    await q.ctx.close();
  }

  /* 21. 同一建物減算が12%になった時の差の見込み（管理者だけ） */
  for (const w of [1280, 390]) {
    const at = w === 390 ? 'iPhone' : 'PC', q = await open('office', w, { q: '?view=rev', office: { visitAddons: { douitsuGensan: 10 } } }), v = q.p;
    await v.waitForFunction(() => document.querySelector('#revVac .vac-two') && REV.st && !REV.stLoading && RmVacancy.state() === 'ok' && !!csShare_, null, { timeout: 30000 });
    const sentBefore = q.sent.length;
    if (w === 1280) t('21. 押すまでは部品を読まない', !q.files.some((x) => /samebld/.test(x)) && await seen(v, '#sbOpen'), q.files);
    if (w === 1280) { await v.focus('#sbOpen'); await v.keyboard.press('Enter'); } else await v.click('#sbOpen');
    await v.waitForSelector('#revSb .rev-tbl', { timeout: 15000 });
    if (w === 1280) t('21i. キーボードで押した後、焦点は節の見出しに移る', await v.evaluate(() => document.activeElement.id) === 'revSbH', await v.evaluate(() => document.activeElement.outerHTML.slice(0, 120)));
    const T = await v.$eval('#revSb', (e) => e.innerText.replace(/[\s ]+/g, ' '));
    if (w === 1280) {
      /* 訪問の割合が分かり、訪問を使うのは1人目だけ: 訪問 244単位×週2回・通所 週1回（介護度の3h）。適用期間は 2027年4〜9月で、1か月まるごと居る */
      const lv = fx.respond({ action: 'getRoster' }).roster[0].careLevel, full = (LIMITS[lv] - 2000) * 10, visit = Math.round(full * 488 / (488 + RM_DC[lv])), cut = Math.round(visit * 2 / 100), c = (n) => n.toLocaleString('en-US');
      t('21b. 週間計画の設定の率と、適用期間の6か月の差・合計・平均が出る', T.includes('今入っている率：−10%') && T.includes('2027年4月 ' + c(visit) + ' −' + c(cut)) && T.includes('2027年9月 ' + c(visit) + ' −' + c(cut)) && T.includes('6か月の合計 ' + c(visit * 6) + ' −' + c(cut * 6)) && T.includes('1か月の平均 ' + c(visit) + ' −' + c(cut)), { visit, cut, T: T.slice(0, 700) });
      t('21c. 分けられない方は数だけを知らせ、新しい読み取り・書き込みは0本', /分けられない方 \d+名は入れていません/.test(T) && q.sent.length === sentBefore, q.sent.slice(sentBefore));
    }
    const lay = await v.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut: [...document.querySelectorAll('#revSb .rev-tw')].filter((e) => e.scrollWidth > e.clientWidth + 1).length, al: getComputedStyle(document.querySelector('#revSb tbody td')).textAlign }));
    t('21d. ' + at + '：横にはみ出さない・表の右が切れない・数字は右寄せ', lay.over <= 0 && lay.cut === 0 && lay.al === 'right', lay);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await v.addStyleTag({ content: '#suReportBtn,#suAppNavBtn{visibility:hidden}' }); await v.locator('#revSb').screenshot({ path: path.join(shots, 'samebld-' + w + '.png') }); }
    if (w === 1280) {
      /* 前提の「差し引く単位」を 2,000 → 3,000 に変える（数字だけの描き直し）。訪問の見込みが (限度額−3,000)×10円 の訪問の分に変わる */
      const lv2 = fx.respond({ action: 'getRoster' }).roster[0].careLevel, visit2 = Math.round((LIMITS[lv2] - 3000) * 10 * 488 / (488 + RM_DC[lv2])), c2 = (n) => n.toLocaleString('en-US');
      await v.fill('[data-rev="p"][data-k="deduct"]', '3000'); await v.press('[data-rev="p"][data-k="deduct"]', 'Tab');
      const T2 = await v.$eval('#revSb', (e) => e.innerText.replace(/[\s ]+/g, ' '));
      t('21j. 前提の数字を変えると、節の見込みと差も変わる', !T.includes('2027年4月 ' + c2(visit2)) && T2.includes('2027年4月 ' + c2(visit2) + ' −' + c2(Math.round(visit2 * 2 / 100))), T2.slice(0, 400));
      await v.evaluate(() => { REV.force = true; renderRoster(); });
      t('21e. 画面を作り直しても、出した表が残る', await v.$('#revSb .rev-tbl') !== null);
      const nm = await v.evaluate(() => roster.map((r) => r.name).filter(Boolean)), left = await v.evaluate(() => { const o = {}; Object.keys(localStorage).filter((k) => /rev|same|douitsu/i.test(k)).forEach((k) => { o[k] = localStorage.getItem(k); }); return JSON.stringify(o) + JSON.stringify(Object.assign({}, sessionStorage)) + location.href; });
      t('21f. 節に氏名を出さず、端末・住所・console に金額が残らない・画面の例外0件', !nm.some((n) => T.includes(n)) && !/−\d/.test(left) && !/douitsu|visitYen/.test(left) && !q.logs.some((x) => /visitYen|同一建物/.test(x)) && q.errs.length === 0, q.errs);
      await v.emulateMedia({ media: 'print' });
      t('21g. 印刷に出ない', !(await seen(v, '#revSb')));
      await v.emulateMedia({ media: 'screen' });
      Object.assign(q.who, OFFICE); await v.evaluate(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' })); });
      await v.waitForFunction(() => revSt_ === 'no', null, { timeout: 10000 });
      t('21h. 事務所のアカウントへ替わると、節が画面から消え、率も捨てる', !(await seen(v, '#revSb')) && await v.evaluate(() => csDouitsu_ === null));
    }
    await q.ctx.close();
  }

  /* 22. 改定のもしも（管理者だけ・仮の値は保存しない・2027-01-02） */
  for (const w of [1280, 390]) {
    const at = w === 390 ? 'iPhone' : 'PC', q = await open('office', w, { q: '?view=rev', office: { visitAddons: { douitsuGensan: 10 } } }), v = q.p;
    await v.waitForFunction(() => document.querySelector('#revVac .vac-two') && REV.st && !REV.stLoading && RmVacancy.state() === 'ok' && !!csShare_, null, { timeout: 30000 });
    const sentBefore = q.sent.length;
    if (w === 1280) t('22. 押すまでは部品を読まない・押す前から「仮の値（告示前）」と出す', !q.files.some((x) => /moshimo/.test(x)) && (await v.$eval('#revMs', (e) => e.innerText)).includes('仮の値（告示前）'), q.files);
    await v.click('#msOpen'); await v.waitForSelector('#revMs .kmo-tbl', { timeout: 15000 });
    const T0 = await v.$eval('#revMs', (e) => e.innerText.replace(/[\s ]+/g, ' '));
    await v.click('#msPre10'); await v.waitForFunction(() => /−\d/.test(document.querySelector('#revMs tfoot').innerText), null, { timeout: 10000 });
    const T = await v.$eval('#revMs', (e) => e.innerText.replace(/[\s ]+/g, ' '));
    if (w === 1280) {
      const big = await v.$eval('#revMs .kmo-big', (e) => ({ t: e.innerText, fs: parseFloat(getComputedStyle(e).fontSize), base: parseFloat(getComputedStyle(document.querySelector('#revMs .rev-note')).fontSize) }));
      t('22b. 「仮の値（告示前）」を本文より大きく出す', big.t === '仮の値（告示前）' && big.fs >= big.base * 1.4, big);
      t('22c. 入れる前は差0・−10% を押すと6月から後に差が出て、4〜5月は変わらない', /2027年6月 [\d,]+ 0 /.test(T0) && /2027年6月 [\d,]+ −[\d,]+ /.test(T) && /2027年4月 [\d,]+ 12%になった時 −[\d,]+ /.test(T) && T.includes('12か月の合計（仮の値（告示前））'), T.slice(0, 600));
      t('22d. 新しい読み取り・書き込みは0本', q.sent.length === sentBefore, q.sent.slice(sentBefore));
      await v.fill('#msIn_day', '-5'); await v.press('#msIn_day', 'Tab');
      t('22e. 欄に入れて Tab を押すと、入れた値が残り、焦点は次の欄へ移る', await v.$eval('#msIn_day', (e) => e.value) === '-5' && await v.$eval('#msIn_visit', (e) => e.value) === '-10' && await v.evaluate(() => document.activeElement.id) === 'msIn_sogo', await v.evaluate(() => document.activeElement.id));
      await v.keyboard.type('-1'); await v.keyboard.press('Enter'); await v.keyboard.type('5'); await v.keyboard.press('Enter');
      t('22k. Enter で確かめた後に続けて打っても、文字は後ろに入る', await v.$eval('#msIn_sogo', (e) => e.value) === '-15' && await v.evaluate(() => document.activeElement.id) === 'msIn_sogo', await v.$eval('#msIn_sogo', (e) => e.value));
      await v.evaluate(() => { REV.force = true; renderRoster(); });
      t('22f. 画面を作り直しても、入れた値と表が残る', await v.$('#revMs .kmo-tbl') !== null && await v.$eval('#msIn_visit', (e) => e.value) === '-10');
      const nm = await v.evaluate(() => roster.map((r) => r.name).filter(Boolean)), left = await v.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)) + location.href);
      t('22g. 節に氏名を出さず、端末・住所・console に仮の値が残らない・画面の例外0件', !nm.some((n) => T.includes(n)) && !/moshimo|kmo|仮の値/.test(left) && !q.logs.some((x) => /仮の値|moshimo/.test(x)) && q.errs.length === 0, q.errs);
      await v.emulateMedia({ media: 'print' });
      t('22h. 印刷に出ない', !(await seen(v, '#revMs')));
      await v.emulateMedia({ media: 'screen' });
    }
    const lay = await v.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth, cut: [...document.querySelectorAll('#revMs .rev-tw')].filter((e) => e.scrollWidth > e.clientWidth + 1).length, small: [...document.querySelectorAll('#revMs button,#revMs input')].filter((e) => e.getBoundingClientRect().height < 44).length, fs: parseFloat(getComputedStyle(document.querySelector('#revMs input')).fontSize) }));
    t('22i. ' + at + '：横にはみ出さない・表の右が切れない・押す所は44px以上・入力の文字は16px以上', lay.over <= 0 && lay.cut === 0 && lay.small === 0 && lay.fs >= 16, lay);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await v.addStyleTag({ content: '#suReportBtn,#suAppNavBtn{visibility:hidden}' }); await v.locator('#revMs').screenshot({ path: path.join(shots, 'moshimo-' + w + '.png') }); }
    if (w === 1280) {
      Object.assign(q.who, OFFICE); await v.evaluate(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' })); });
      await v.waitForFunction(() => revSt_ === 'no', null, { timeout: 10000 });
      t('22j. 事務所のアカウントへ替わると、節が画面から消える', !(await seen(v, '#revMs')));
    }
    await q.ctx.close();
  }

  {   /* 率は週間計画の応答から読む: 応答が0なら「なし」と12ポイント分の差になる */
    const q = await open('office', 1280, { q: '?view=rev', office: { visitAddons: { douitsuGensan: 0 } } });
    await q.p.waitForFunction(() => document.querySelector('#sbOpen') && !!csShare_, null, { timeout: 30000 });
    await q.p.click('#sbOpen'); await q.p.waitForSelector('#revSb .rev-tbl', { timeout: 15000 });
    const T = await q.p.$eval('#revSb', (e) => e.innerText.replace(/[\s ]+/g, ' ')), lv = fx.respond({ action: 'getRoster' }).roster[0].careLevel, visit = Math.round((LIMITS[lv] - 2000) * 10 * 488 / (488 + RM_DC[lv]));
    t('21k. 応答の率が0の時は「なし（対象外）」と12ポイント分の差・請求を確かめる文が出る', T.includes('今入っている率：なし（対象外）') && T.includes('2027年4月 ' + visit.toLocaleString('en-US') + ' −' + Math.round(visit * 12 / 100).toLocaleString('en-US')) && /請求で減算が入っているかを確かめてください/.test(T), T.slice(0, 500));
    await q.ctx.close();
  }

  /* 6. 現場端末 */
  {
    const fee1 = sample.residenceFees.monthly['要介護1'];
    for (const [nm, row, src, warn] of [['登録済みの額を、手で入れずに使う', { rev: 1, meal: 40000, utility: 8000, base: fee1 }, /登録済みの額/, null],
      ['登録の元の料金表と今の利用料の表が違う時は知らせる', { rev: 1, meal: 40000, utility: 8000, base: fee1 + 5000 }, /登録済みの額/, /税の扱いか料金の改定を確かめて/],
      ['口が無い時（統合 0261 の前）は施設情報の額で動き、画面からは直せない', 'none', /施設情報の額・画面から登録する準備がまだ/, null]]) {
      const q = await open('office', 1280, { q: '?view=rev', stop: row });
      await q.p.waitForFunction((re) => { const e = document.getElementById('revStopSrc'); return e && new RegExp(re).test(e.textContent); }, src.source, { timeout: 15000 });
      const r = await q.p.evaluate(() => ({ total: revStop_().stop.total, w: (document.querySelector('#revMain .rev-warn') || {}).textContent || '', ro: document.querySelector('#revRoot input[data-rev="stop"]').readOnly, val: document.querySelector('#revRoot input[data-rev="stop"]').value }));
      t('16. ' + nm, r.total === (row === 'none' ? 54000 : 48000) && r.val === (row === 'none' ? '45000' : '40000') && r.ro === (row === 'none') && (warn ? warn.test(r.w) : !/入院中に止まる/.test(r.w)) && q.stopDb.gets === 1 && q.stopDb.puts.length === 0, { r, gets: q.stopDb.gets });
      if (warn) { await q.p.click('#revRoot [data-rev="stopsave"]'); await q.p.waitForFunction(() => !REV.stopDb.busy);
        t('16b. 額が合っていれば、そのまま登録を押すと知らせが消える', !/料金の改定/.test(await q.p.evaluate(() => (document.querySelector('#revMain .rev-warn') || {}).textContent || '')) && q.stopDb.row.base === fee1 && q.stopDb.row.meal === 40000, q.stopDb.row); }
      await q.ctx.close();
    }
    const o3 = await open('field', 1280);
    await o3.p.waitForTimeout(1500);
    await o3.p.evaluate(() => { try { setView('rev'); } catch (e) { /* 止めの画面 */ } });
    await o3.p.waitForTimeout(1500);
    const csRead = o3.sent.filter((a) => /^cs:|getResident|getBulk/.test(a || ''));
    t('6. 現場端末では週間計画・入院の記録・入居日を読まない', csRead.length === 0, csRead);
    t('6b. 現場端末では空室と案件の部品・案件・出来事を読まない', o3.vac.cases.length === 0 && o3.vac.events === 0 && o3.files.length === 0 && o3.stopDb.gets === 0 && o3.more.welGets === 0 && o3.more.svcGets === 0 && o3.bill.calls.length === 0, o3.files);
    await o3.ctx.close();
  }

  /* 9. 管理者でない人には出さない（同時に確かめる） */
  const ready = (q, noRoster) => q.p.waitForFunction((nr) => window.roster && (nr || roster.length > 0) && typeof revSt_ !== 'undefined' && revSt_ !== 'wait', !!noRoster, { timeout: 20000 });
  const shut = async (name, o) => {
    const q = await open('office', 1280, o);
    await ready(q, o.noRoster);
    await q.p.waitForTimeout(500);
    const r = { btn: await seen(q.p, T_REV), view: await q.p.evaluate(() => curView), num: await seen(q.p, '#revMain') };
    await q.p.evaluate(() => setView('rev'));
    r.forced = await seen(q.p, '#revMain');
    /* 矢印キーで隠れたタブへ移らない（隣の「未入力」から右へ） */
    await q.p.focus('.vtab[data-v="miss"]'); await q.p.keyboard.press('ArrowRight'); await q.p.waitForTimeout(200);
    r.key = await q.p.evaluate(() => document.activeElement.getAttribute('data-v') + '/' + curView);
    r.read = q.sent.filter((a) => a === 'getResident' || /^cs:/.test(a || '')).length;
    t('9. ' + name + '：ボタンも中身も出ない・入院の記録と週間計画を読まない・矢印キーは次のタブへ', !r.btn && r.view !== 'rev' && !r.num && !r.forced && r.read === 0 && !/rev/.test(r.key) && r.key.split('/')[0] === r.key.split('/')[1] && q.errs.length === 0, { r, e: q.errs });
    t('9. ' + name + '：空室と案件の部品・案件・出来事の一覧を読まない', q.vac.cases.length === 0 && q.vac.events === 0 && q.files.length === 0 && q.stopDb.gets === 0 && q.more.welGets === 0 && q.more.svcGets === 0 && q.bill.calls.length === 0 && !(await seen(q.p, '#revVac')), { f: q.files, v: q.vac });
    await q.ctx.close();
  };
  await Promise.all([
    shut('事務所のアカウント', { who: OFFICE }),
    shut('事務所のアカウントの直リンク', { who: OFFICE, q: '?view=rev' }),
    /* この架空の材料は6桁の前の名簿を返さないので、名簿は待たない（見るのはボタン・中身・週間計画の読み取り） */
    shut('6桁をまだ入れていない管理者', { noRoster: true, who: { role: 'office', mfa: false, row: 'admin' }, q: '?view=rev' }),
    shut('事務所のアカウント・前に開いていた表示が収支', { who: OFFICE, st: { rmaster_view: 'rev' } }),
    (async () => {   /* 管理者 → 別のタブで事務所に替わる → 管理者に戻る */
      const q = await open('office', 1280, { q: '?view=rev' });
      await q.p.waitForSelector('#revMain .rev-tbl tbody tr', { timeout: 20000 });
      t('9b. 管理者は直リンクでも開ける', await seen(q.p, T_REV));
      const fire = () => q.p.evaluate(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' })); });
      q.who.fail = true; await fire(); await q.p.waitForTimeout(1500);
      t('9c. 開いた後に確かめの通信だけ落ちても、今の表示のまま', await seen(q.p, '#revMain') && await seen(q.p, T_REV));
      /* 期限の切れたログインの更新が通信で失敗した形（印は残る・確かめの答えは「ログインしていない」） */
      await q.p.evaluate(() => { REV.plan.push({ check: 1 }); window.__chk = SUAuth.check; SUAuth.check = () => Promise.resolve({ status: SUAuth.STATUS.SIGNED_OUT, message: '' }); });
      await fire(); await q.p.waitForTimeout(500);
      const keep = await q.p.evaluate(() => { const v = { st: revSt_, v: curView, plan: REV.plan.length }; REV.plan = []; SUAuth.check = window.__chk; return v; });
      t('9c2. 期限の更新が通信で失敗しても、今の表示と足した予定が残る', keep.st === 'ok' && keep.v === 'rev' && keep.plan === 1 && await seen(q.p, '#revMain'), keep);
      Object.assign(q.who, OFFICE, { fail: false }); await fire();
      await q.p.waitForFunction(() => revSt_ === 'no', null, { timeout: 10000 });
      const r = await q.p.evaluate(() => ({ v: curView, st: REV.st, plan: REV.plan.length, rm: csRateMaster_, html: !!document.querySelector('#revMain') }));
      t('9d. 開いた後に事務所のアカウントへ替わると、中身を捨てて標準の一覧へ戻る', r.v === 'std' && r.st === null && r.plan === 0 && r.rm === null && !r.html && !(await seen(q.p, T_REV)), r);
      Object.assign(q.who, ADMIN); await fire();
      await q.p.waitForSelector(T_REV, { state: 'visible', timeout: 10000 });
      await q.p.click(T_REV);
      await q.p.waitForSelector('#revMain .rev-tbl tbody tr', { timeout: 20000 });
      const back = await q.p.waitForFunction(() => !!csRateMaster_ && !!csShare_, null, { timeout: 10000 }).then(() => true, () => false);
      t('9e. 管理者に戻るとボタンがまた出て、開き直すと週間計画の限度額も読み直す・画面の例外0件', back && q.errs.length === 0, { back, e: q.errs });
      await q.ctx.close();
    })(),
  ]);
} finally {
  await browser.close();
  srv.close();
}
console.log('\n合格 ' + pass + ' ／ 不合格 ' + fail);
process.exit(fail ? 1 : 0);
