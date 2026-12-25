/* check/payroll_net_e2e.mjs — 給与の画面の「通信が途中で切れた時」と「社会保険の等級の見直し」の通し試験（2026-12-26 新設・本人指示）
 *   node check/payroll_net_e2e.mjs [--shots <保存先>]
 * 偽のデータベース（check/fixtures/payroll.mjs）と本物の部品で、本物の Chromium で開く。外へは通信しない。架空データだけ。
 *   1. 下書き保存・確定の答えだけが届かない（データベースには届いた）→ 読み直して「保存できていました」「いま確定済み」と出す・二重に保存しない
 *   2. データベースに届かなかった → 「保存できていません」・計算は残る・押し直せば保存できる
 *   3. 答えが返ってこない（打ち切り）・読み込みの一時の失敗（1回だけ読み直す）
 *   4. 開く時の勤怠の読み込みは1回だけで、給与の読み込みと同時に出る
 *   5. 確定した月で「社会保険の等級の見直し」を開くと、昇給した人が出る・開くまで読まない */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, ensureDir } from './lib.mjs';
import * as FX from './fixtures/payroll.mjs';
const repoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2)), SHOTS = args.shots ? ensureDir(path.resolve(String(args.shots))) : null;
const { chromium } = loadPlaywright(), srv = await startServer(repoDir), browser = await chromium.launch();
const CLOCK = new Date('2026-11-20T09:00:00+09:00'), YM = '2026-11';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } };
const seen = (p, fn, a) => p.waitForFunction(fn, a, { timeout: 10000 }).then(() => true, () => false);
const text = (re) => new RegExp(re).test(document.body.innerText);
async function open(opt = {}) {
  const ctx = await browser.newContext({ viewport: opt.viewport || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  const routes = FX.routesFor(Object.assign({ ym: YM, now: CLOCK }, opt)), db = routes.db, log = [];
  if (opt.seed) opt.seed(db);
  await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); return u.origin === srv.url || u.origin === FX.URL ? r.fallback() : r.abort(); });
  for (const r of routes) await ctx.route(r.match, r.handle);
  /* cut: { 関数名: 'lost'（届いたが答えが無い）| 'drop'（届かない）| 'hang'（答えが来ない）} を1回ずつ使う */
  const cut = Object.assign({}, opt.cut);
  await ctx.route(FX.URL + '/rest/v1/rpc/**', async (r) => {
    const n = r.request().url().split('/').pop(), p = JSON.parse(r.request().postData() || '{}'); if (r.request().method() === 'OPTIONS') return r.fallback();
    log.push({ n, p, at: Date.now() });
    if (n === 'payroll_ytd_get' && opt.ytdRows) return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ ok: true, year: p.p_year, rows: opt.ytdRows }) });
    if (opt.slow && opt.slow[n]) await new Promise((x) => setTimeout(x, opt.slow[n]));
    const m = cut[n]; if (!m) return r.fallback();
    delete cut[n];
    if (m === 'lost') routes.rpcDirect(n, p);
    if (m === 'gate') { routes.rpcDirect(n, p); return r.fulfill({ status: 502, contentType: 'text/html', headers: { 'Access-Control-Allow-Origin': '*' }, body: '<html>Bad Gateway</html>' }); }
    if (m === 'hang') return null;
    return r.abort('connectionreset');
  });
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, FX.storageFor(Object.assign({ tab: 'run' }, opt)));
  const page = await ctx.newPage(); await page.clock.install({ time: CLOCK });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(srv.url + '/payroll.html');
  await page.waitForFunction(() => !document.getElementById('p-app').hidden && !document.querySelector('#p-main .skel') && !document.getElementById('p-sync').textContent, null, { timeout: 15000 });
  return { ctx, page, db, log, cut, errors, other: (b) => routes.rpcDirect('payroll_run_save', b) };
}
const calc = async (p) => { await p.click('[data-act="compute"]'); await p.waitForSelector('[data-act="save"]:not([disabled])'); };
const n = (o, name) => o.log.filter((x) => x.n === name).length;

console.log('— 1. 答えだけが届かない —');
{
  const o = await open({ start: 'none' }), p = o.page; await calc(p);
  o.cut.payroll_run_save = 'lost'; await p.click('[data-act="save"]');
  t('下書き保存: 「保存できていました」と出す', await seen(p, text, '下書きは保存できていました'));
  t('送ったのは1回・版は1', n(o, 'payroll_run_save') === 1 && o.db.runs[YM].rev === 1);
  await p.waitForSelector('[data-act="confirm"]:not([disabled])');
  await p.click('[data-act="confirm"]'); await p.waitForSelector('#p-dlg[open]'); if (await p.locator('#c-ack').count()) await p.check('#c-ack');
  o.cut.payroll_run_confirm = 'lost'; await p.click('#p-dlg [data-act="confirm-go"]');
  t('確定: 「いま確定済み」と出す・窓は閉じる', await seen(p, text, 'いま確定済みです') && !(await p.locator('#p-dlg[open]').count()));
  t('確定も送ったのは1回', n(o, 'payroll_run_confirm') === 1 && o.db.runs[YM].status === 'confirmed');
  t('画面のエラー0', !o.errors.length, o.errors); await o.ctx.close();
}
{
  const o = await open({ start: 'none' }), p = o.page; await calc(p);
  o.cut.payroll_run_save = 'gate'; await p.click('[data-act="save"]');
  await p.waitForTimeout(200); await p.evaluate(() => { const e = document.getElementById('p-ym'); e.value = '2026-10'; e.dispatchEvent(new Event('change', { bubbles: true })); });
  t('途中の中継が 502 を返しても読み直して「保存できていました」・待つ間は月分を変えない', await seen(p, text, '通信が途中で切れましたが、下書きは保存できていました') && (await p.inputValue('#p-ym')) === YM);
  await o.ctx.close();
  const q = await open({ start: 'none' }); await calc(q.page);
  /* 別の人が同じ内容を先に保存した: 送る中身をそのまま先に入れておく */
  await q.ctx.route(FX.URL + '/rest/v1/rpc/payroll_run_save', (r) => { if (r.request().method() === 'POST' && !q.db.runs[YM]) q.other(JSON.parse(r.request().postData())); return r.fallback(); });
  await q.page.click('[data-act="save"]');
  t('別の人が同じ内容を先に保存した時は「通信が切れた」と言わない', await seen(q.page, text, '別の人が同じ内容の下書きを先に保存していました') && q.db.runs[YM].rev === 1);
  await q.ctx.close();
}
console.log('— 2. データベースに届かない —');
{
  const o = await open({ start: 'none' }), p = o.page; await calc(p);
  o.cut.payroll_run_save = 'drop'; await p.click('[data-act="save"]');
  t('下書き保存: 「保存できていません」と出す', await seen(p, text, '下書きは保存できていません'));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'net.drop.png') });
  await p.keyboard.press('Escape'); await p.waitForTimeout(500); const dlg = p.locator('dialog.sud-dlg[open] .sud-btn.pri'); if (await dlg.count()) await dlg.click();
  t('計算は残り、押し直せば保存できる', (await p.isEnabled('[data-act="save"]')) && !o.db.runs[YM]);
  await p.click('[data-act="save"]'); t('押し直して保存', await seen(p, text, '下書きを保存しました') && o.db.runs[YM].rev === 1);
  await p.waitForSelector('[data-act="confirm"]:not([disabled])');
  await p.click('[data-act="confirm"]'); await p.waitForSelector('#p-dlg[open]'); if (await p.locator('#c-ack').count()) await p.check('#c-ack');
  o.cut.payroll_run_confirm = 'drop'; await p.click('#p-dlg [data-act="confirm-go"]');
  t('確定: 「いま確定していません」と出す', await seen(p, text, 'いま確定していません') && o.db.runs[YM].status === 'draft');
  t('画面のエラー0', !o.errors.length, o.errors); await o.ctx.close();
}
console.log('— 3. 答えが来ない・読み込みの一時の失敗 —');
{
  const o = await open({ start: 'none' }), p = o.page; await calc(p);
  o.cut.payroll_run_save = 'hang'; await p.click('[data-act="save"]'); await p.waitForTimeout(300);
  await p.clock.fastForward(61000);
  t('60秒で打ち切り、「保存できていません」と出して押せるようにする', await seen(p, text, '下書きは保存できていません'));
  await o.ctx.close();
  const q = await open({ start: 'none', cut: { payroll_bootstrap: 'drop' } });
  t('読み込みがつながらなかった時は1回だけ自動で読み直して開く', n(q, 'payroll_bootstrap') === 2 && await q.page.isEnabled('[data-act="compute"]'), n(q, 'payroll_bootstrap'));
  await q.ctx.close();
}
console.log('— 4. 開く時の読み込み —');
{
  const o = await open({ start: 'none', slow: { payroll_bootstrap: 400 } });
  const k = o.log.filter((x) => x.n === 'kintai_month_get'), b = o.log.find((x) => x.n === 'payroll_bootstrap');
  t('勤怠の月の記録は1回だけ読む', k.length === 1, k.length);
  t('給与の読み込みの答えを待たずに出す', k.length && k[0].at - b.at < 200, k.length && k[0].at - b.at);
  t('勤怠の確かめは済んでいる（計算を押せる）', await o.page.isEnabled('[data-act="compute"]'));
  await o.ctx.close();
}
console.log('— 5. 社会保険の等級の見直し —');
for (const w of [1280, 1000]) {
  const ytdRows = ['2026-09-25', '2026-10-27'].flatMap((d) => [['s-01', 298000], ['s-06', 250000]].map(([staff_id, gross]) => ({ staff_id, pay_date: d, kind: 'salary', source: 'freee', rev: 1, data: { gross, taxable: gross, nontax: 0 } })));
  const o = await open({ start: 'confirmed', ytdRows, viewport: { width: w, height: 900 }, seed: (db) => {
    const a = db.profiles.find((x) => x.staff_id === 's-01'), d = (x) => JSON.parse(JSON.stringify(x));
    const old = d(a.data); old.base = 200000; db.profiles.unshift({ staff_id: 's-01', effective_from: '2025-04-16', rev: 1, data: old });
    a.effective_from = '2026-08-16'; a.data.base = 280000;
    const it = db.items[YM].find((x) => x.staff_id === 's-01'), ln = it.item.lines.find((l) => l.sec === 'pay'); const df = 280000 - ln.amount; ln.amount += df; it.item.gross += df; it.item.net += df; it.gross += df; it.net += df;
    const six = db.profiles.find((x) => x.staff_id === 's-06'), n6 = d(six); n6.effective_from = '2026-10-16'; n6.data.base = 300000; db.profiles.push(n6);
  } }), p = o.page;
  const y0 = n(o, 'payroll_ytd_get'), b0 = n(o, 'payroll_bootstrap');
  t(w + 'px: 札があり、開くまで読まない', (await p.locator('details[data-plo="sh"]').count()) === 1 && b0 === 1, b0);
  const w0 = await p.evaluate(() => document.documentElement.scrollWidth);
  await p.click('details[data-plo="sh"] > summary');
  t(w + 'px: 昇給した月給の人（勤怠の控えあり）が「届け出の対象」に出る', await seen(p, text, '届け出の対象 1人'), await p.locator('details[data-plo="sh"]').innerText());
  const tx = await p.locator('details[data-plo="sh"]').innerText();
  t(w + 'px: 改定の月・適用開始日・待っている人・freee の印', /12月分から/.test(tx) && /2027年1月支給/.test(tx) && /2026年12月16日/.test(tx) && /見本 一郎/.test(tx) && /待っている人（1人）[\s\S]*見本 六子[\s\S]*2027年1月支給/.test(tx) && /freee の総支給を含む/.test(tx), tx);
  t(w + 'px: 読んだのは前の3か月と累計だけ（書かない）', n(o, 'payroll_bootstrap') === b0 + 3 && n(o, 'payroll_ytd_get') === y0 + 1 && !o.log.some((x) => /_put$|_save$|_confirm$/.test(x.n)));
  t(w + 'px: 開いても横に広がらない', await p.evaluate((x) => document.documentElement.scrollWidth <= x, w0));
  t(w + 'px: 端末に金額・氏名を残さない', !/見本|298000|sh/.test(await p.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => /payroll/.test(k)).map((k) => k + localStorage[k])))));
  if (SHOTS) await p.locator('details[data-plo="sh"]').screenshot({ path: path.join(SHOTS, 'getsuhen.' + w + '.png') });
  t(w + 'px: 画面のエラー0', !o.errors.length, o.errors); await o.ctx.close();
}
await browser.close(); srv.close && srv.close();
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────'); process.exit(fail ? 1 : 0);
