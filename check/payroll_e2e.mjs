/* check/payroll_e2e.mjs — 給与の画面（payroll.html）の通し試験と撮影（2026-11-19 新設）
 *
 *   node check/payroll_e2e.mjs [--shots <保存先>]
 *
 * 偽のデータベース（check/fixtures/payroll.mjs・統合 0102 の関数の引数の名前と形の確かめを写したもの）と本物の計算・書き出しの部品で、本物の Chromium で開き、
 *   1. 計算する → 下書き保存 → 確定（確認の窓に件数・総額・警告・今月変わった設定）→ 確定済み
 *   2. 確定の窓を開いた後に入力が変わると（設定の版が上がる）、確定しないで数え直しを促す
 *   3. 保存の時に stale と言われると、読み直して計算し直す（自動で確定しない）
 *   4. 給与明細の全員分の印刷（1人1ページ・PDF のページ数＝人数）
 *   5. 振込と書き出し（全銀のスイッチの入・切・総額の照合・ダウンロード）
 *   6. 覆い（42501・aal1）・端末に残すのはタブだけ・15分で金額を消す
 *   7. 画面のエラー（pageerror・console.error）0
 * を確かめる。--shots を付けると PC・iPhone 幅・暗い表示・印刷の絵を残す。外へは通信しない（Supabase は全部横取り）。
 * ★架空データだけ。本物の給与・口座は使わない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, pdfPages, ensureDir } from './lib.mjs';
import * as FX from './fixtures/payroll.mjs';

const repoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const SHOTS = args.shots ? ensureDir(path.resolve(String(args.shots))) : null;
const { chromium } = loadPlaywright();
const srv = await startServer(repoDir);
const browser = await chromium.launch({ args: ['--disable-font-subpixel-positioning'] });
/* 月分は 2026-11（期間 10/16〜11/15・支給日 11/27）。率表（令和8年3月分〜）の中で本物の率のまま計算するため、撮影の道具の固定の日（2026-01）ではなくこの日に固定する */
const CLOCK = new Date('2026-11-20T09:00:00+09:00');
const YM = '2026-11';
const run = (o) => o.routes.db.runs[YM] || { status: null, rev: 0 };
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }
/* 場面ごとに囲む（2026-11-27）: 1つの場面が時間切れ・例外で止まっても、どの場面で何が起きたかを出し、その場面の画面を閉じて次の場面へ進む。
   止まった場面は失敗に数える（終了コードは 0 以外）。前は止まった所で全体が落ち、出力の最後が Node の版の行だけで、どの場面か追えなかった */
let scene = '（場面の外）';
const liveCtx = new Set();
const errText = (e) => (e && e.stack ? String(e.stack).split('\n').slice(0, 8).join('\n      ') : String(e));
async function scene_(name, fn) {
  scene = name;
  try { await fn(); } catch (e) {
    fail++;
    console.log('  ✗ 場面「' + name + '」が途中で止まりました（この場面のここから後は確かめていません）\n      ' + errText(e));
    for (const c of [...liveCtx]) await c.close().catch(() => {});
  } finally { liveCtx.clear(); scene = '（場面の外）'; }
}
/* 場面の外で起きた捕まえていない例外も、場面の名前と中身を出してから 0 以外で終える（握りつぶさない） */
for (const ev of ['unhandledRejection', 'uncaughtException']) {
  process.on(ev, async (e) => {
    console.log('\n  ✗ 捕まえていない' + (ev === 'uncaughtException' ? '例外' : '約束の失敗') + '（場面「' + scene + '」の間）\n      ' + errText(e));
    console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + (fail + 1) + ' 件失敗（途中で止まった） ──────────');
    await browser.close().catch(() => {});
    process.exit(1);
  });
}

async function open(opt = {}) {
  const ctx = await browser.newContext({ viewport: opt.viewport || { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', colorScheme: opt.dark ? 'dark' : 'light', acceptDownloads: true });
  liveCtx.add(ctx); ctx.on('close', () => liveCtx.delete(ctx));
  const routes = FX.routesFor(Object.assign({ ym: YM, now: CLOCK }, opt));
  /* 場面の材料を偽の DB へ入れるのは、ページを開く前（seed）。開いた後に入れると、画面の最初の読み込み（年末調整の確かめなど）が
     入れる前の DB を読んで、知らせが出ないまま時間切れになることがあった（2026-11-27） */
  if (typeof opt.seed === 'function') opt.seed(routes.db);
  const outside = [];
  await ctx.route('**/*', (route) => { const u = new URL(route.request().url()); if (u.origin === srv.url || u.origin === FX.URL) return route.fallback(); outside.push(u.origin); return route.abort(); });
  for (const r of routes) await ctx.route(r.match, r.handle);
  for (const r of (opt.extraRoutes || [])) await ctx.route(r.match, r.handle);   /* 場面だけの口（後から足した口が先に効く・2026-11-26 暗証番号の画面を通る場面） */
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, FX.storageFor(opt));
  ctx.on('page', trackDb);   /* この画面の後から開くタブ（ctx.newPage）も数える */
  const page = await ctx.newPage();
  /* 時計は固定の日（月分は 2026-11＝材料の月分）。タイマーは動かす */
  /* opt.fakeTimers: タイマーも試験の時計に載せる（画面の「10秒で解く」を、本物の10秒を待たずに時計を送って確かめる場面） */
  if (opt.fakeTimers) { await page.clock.install({ time: CLOCK }); await page.clock.resume(); }
  else await page.clock.setFixedTime(CLOCK);
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  /* 暗証番号の状態（payroll_pin_status）は、偽の DB がわざと置いていない（統合 0110 より前の DB の真似＝鍵の画面を出さずに開く）。
     その1つの住所の読み込みの失敗だけは画面のエラーに数えない（ほかの住所の失敗は今までどおり数える・2026-11-21） */
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const loc = (m.location && m.location().url) || '';
    if (/^Failed to load resource/.test(m.text()) && /\/rest\/v1\/rpc\/payroll_pin_status$/.test(loc)) return;
    /* 賞与（2026-11-23）: 0121 の前の DB の真似（noBonusDb）の賞与の口と、年末調整の記録（0122）を置いていない場面のその口だけは数えない */
    if (/^Failed to load resource/.test(m.text()) && ((opt.noBonusDb && /\/rest\/v1\/rpc\/payroll_bonus_bootstrap$/.test(loc)) || (opt.bonus && !opt.ytd && /\/rest\/v1\/rpc\/payroll_ytd_get$/.test(loc)))) return;
    errors.push('console: ' + m.text() + (loc && /^Failed to load resource/.test(m.text()) ? ' @' + loc.replace(/^https?:\/\/[^/]+/, '') : ''));
  });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'log' || m.type() === 'info') logs.push(m.text()); });
  await page.goto(srv.url + '/' + (opt.path || 'payroll.html'));   /* path: 勤怠管理から来た形（payroll.html?ym=…）で開く時だけ（2026-11-25） */
  return { ctx, page, routes, errors, outside, logs };
}
/* 画面の中の窓（su-dialog.js）に答える。開いてすぐの押下は受けないので少し待ってから押す。出た文を返す（窓が出なければ ''） */
async function sud(page, answer = 'ok', wait = 5000) {
  try { await page.waitForSelector('dialog.sud-dlg[open]', { timeout: wait }); } catch (e) { return ''; }
  const msg = await page.textContent('dialog.sud-dlg[open] .sud-msg');
  await page.waitForTimeout(400);
  await page.click(answer === 'ok' ? 'dialog.sud-dlg[open] .sud-btn.pri' : 'dialog.sud-dlg[open] .sud-btn:not(.pri)');
  await page.waitForFunction(() => !document.querySelector('dialog.sud-dlg[open]'), null, { timeout: 5000 }).catch(() => {});
  return msg;
}
const shot = async (page, name, full = true) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: full }); };
/* 画面が開き、職員の並び（入職順・kintai_master_list）の読み込みと描き直しまで落ち着くのを待つ（描き直しの途中でファイルの欄などを触らない・2026-11-21） */
/* 読み直し（読み込みの表示）と通信が落ち着くのを待つ。
   2026-11-27 直し: 前は「読み込みの表示が消えた」＋ waitForLoadState('networkidle') だったが、networkidle はページを開いた時に一度済むと
   すぐ返るので、読み直しの後の通信（締めた勤怠の確かめ kintai_month_get・職員の並び）を待っていなかった。その答えで #p-main が
   描き直され（innerHTML）、ファイルの欄が入れ替わった所へファイルを選ぶと、選んだ変化が画面に届かず取り込みの表が出ないまま止まった。
   今は (1) 読み込みの表示が消え (2) 偽の DB への通信が全部答えを受け取り (3) #p-main と読み込みの表示が 300ms 変わらない、が
   そろうまで待つ（そろう前に通信や表示が動いたら、もう一度確かめる）。時間の上限は今までと同じ 10 秒 */
const inflight = new WeakMap();
const busyN = (page) => (inflight.get(page) || new Set()).size;
/* 偽の DB へ出ていて、まだ答えの届いていない通信（settle が「通信が終わった」を確かめる）。open() の画面の全部のタブで数える。
   読み込み直し・移動で切られた通信は requestfinished も requestfailed も来ない（確かめた）ので、ページの読み込みが始まったら
   （一番外の枠の移動の要求）、前の文書の分を捨てる。URL だけを書き換える移動（history）は要求が出ないので捨てない */
function trackDb(page) {
  const live = new Set(); inflight.set(page, live);
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) { live.clear(); return; }
    if (r.url().startsWith(FX.URL)) live.add(r);
  });
  const doneReq = (r) => { live.delete(r); };
  page.on('requestfinished', doneReq); page.on('requestfailed', doneReq);
}
const settle = async (page, timeout = 10000) => {
  const end = Date.now() + timeout, left = () => Math.max(1, end - Date.now());
  const why = (s) => new Error('settle: ' + s + '（' + timeout + 'ms の間に落ち着かない）');
  for (;;) {
    await page.waitForFunction(() => !document.getElementById('p-sync').textContent, null, { timeout: left() });
    while (busyN(page) > 0) { if (Date.now() > end) throw why('偽の DB への通信が ' + busyN(page) + ' 本終わらない'); await new Promise((r) => setTimeout(r, 25)); }
    const q = await page.evaluate(([ms, cap]) => new Promise((res) => {
      let tm = 0, n = 0, last = '';
      const ob = new MutationObserver((ms0) => { n += ms0.length; const m = ms0[ms0.length - 1], el = m.target.nodeType === 1 ? m.target : m.target.parentElement; last = m.type + ' ' + (el ? el.tagName + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '') : '') + (m.attributeName ? ' [' + m.attributeName + ']' : ''); clearTimeout(tm); tm = setTimeout(() => fin(true), ms); });
      const capT = setTimeout(() => fin(false), cap);
      const fin = (v) => { ob.disconnect(); clearTimeout(tm); clearTimeout(capT); res({ v, n, last }); };
      ['p-main', 'p-sync'].forEach((id) => { const el = document.getElementById(id); if (el) ob.observe(el, { childList: true, subtree: true, characterData: true, attributes: true }); });
      tm = setTimeout(() => fin(true), ms);
    }), [300, left()]);
    if (!q.v) throw why('画面の描き直しが止まらない（変化 ' + q.n + ' 回・最後は ' + q.last + '）');
    if (busyN(page) === 0 && !(await page.evaluate(() => document.getElementById('p-sync').textContent))) return;
    if (Date.now() > end) throw why('通信か読み込みの表示が続く');
  }
};
const waitApp = async (page) => {
  await page.waitForFunction(() => !document.getElementById('p-app').hidden && !document.querySelector('#p-main .skel'), null, { timeout: 15000 });
  await page.waitForLoadState('networkidle').catch(() => {});
};
/* ファイルを選ぶ窓を開いたまま画面を描き直させ、その後に選ぶ（人の手順の写し・2026-11-27）。
   窓を開いた後に #p-main へ印を1つ置き、描き直し（repaint）で印が消えた＝#p-main が作り直されたのを確かめてから、落ち着くのを待って選ぶ。
   選んだ物は、窓を開いた時の欄に入る（Playwright の filechooser）。前の画面は描き直すたびに欄を作り直していたので、ここで選んだ物が画面に届かなかった */
const pickAcross = async (page, sel, files, repaint) => {
  const [ch] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }), page.click(sel)]);
  await page.evaluate(() => { const x = document.createElement('i'); x.hidden = true; x.setAttribute('data-e2e-old', '1'); document.getElementById('p-main').appendChild(x); });
  await repaint();
  await page.waitForFunction(() => !document.querySelector('#p-main [data-e2e-old]'), null, { timeout: 10000 });
  await settle(page);
  await ch.setFiles(files);
};
/* 条件が満たされたかを真偽で返す（満たされなければ t の失敗に数える。時間切れで場面を止めない） */
const seen = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 10000 }).then(() => true, () => false);

/* ── 1. 計算→下書き保存→確定 ── */
console.log('\n— 1. 計算 → 下書き保存 → 確定 —');
await scene_('1. 計算 → 下書き保存 → 確定', async () => {
  const o = await open({ tab: 'run', start: 'none' });
  const p = o.page;
  await waitApp(p);
  t('今月の給与のタブで開く（端末に残したタブ）', await p.evaluate(() => document.querySelector('.tabs [aria-selected="true"]').getAttribute('data-tab')) === 'run');
  t('管理者には設定のタブが出る', await p.evaluate(() => !document.querySelector('.tabs [data-tab="settings"]').hidden));
  t('期間つきの月分を出す', /11月分（10\/16〜11\/15）/.test(await p.textContent('#p-period')));
  await p.click('[data-act="compute"]');
  t('計算すると給与の設定がある10人分の行が出る（設定の無い人は計算しない）', (await p.locator('details.it').count()) === 10 && (await p.locator('details.it[data-sid="s-11"]').count()) === 0);
  t('偽の部品ではなく本物の部品を読んでいる', await p.evaluate(() => !window.PayrollCalc.STUB && !window.PayrollExport.STUB && typeof window.PayrollRates.health === 'function'));
  t('下書き保存の前は確定を押せない', await p.isDisabled('[data-act="confirm"]'));
  await shot(p, 'payroll.run.pc');
  await p.click('details.it[data-sid="s-01"] > summary');
  await p.waitForSelector('details.it[data-sid="s-01"] [data-act="adj"]');
  t('行を開くと支給・控除・勤怠の根拠が出る', await p.locator('details.it[data-sid="s-01"] table').count() >= 3);
  const body1 = await p.textContent('details.it[data-sid="s-01"]');
  t('本物の部品の明細: 基本給・資格手当・健康保険料・厚生年金保険料・雇用保険料・所得税・住民税の行', ['基本給', '資格手当', '健康保険料', '厚生年金保険料', '雇用保険料', '所得税', '住民税'].every((k) => body1.includes(k)), body1.slice(0, 400));
  t('勤怠の根拠は締めた勤怠（予定どおりの20日×8時間＝160:00）・名前の「（分）」は見せない', /総労働160:00/.test(body1.replace(/\s+/g, '')) && !/総労働（分）/.test(body1), body1.slice(0, 600));
  t('締めた勤怠を数え直して控えと合うことを確かめた（kintai_month_get を読んだ）', o.routes.calls.some((c) => c.name === 'kintai_month_get' && c.args.p_ym === YM));
  /* 手で確かめた値（契約 §0 の決まりで電卓で出した・2026-11-19）: 見本 一郎＝月給 240,000・資格手当 10,000・通勤 8,000（非課税）・時間外なし（予定どおりの勤怠）・
     健保と厚年の標準報酬 260,000・令和8年4月分〜の熊本の率・翌月徴収（対象月 2026-10）
       総支給 240,000＋10,000＋8,000＝258,000
       健保 260,000×10.08%÷2＝13,104・介護 260,000×1.62%÷2＝2,106・支援金 260,000×0.23%÷2＝299・厚年 260,000×18.3%÷2＝23,790
       雇保 258,000×0.5%＝1,290
       課税対象 258,000−4,200−(13,104＋2,106＋299＋23,790＋1,290)＝213,211
     ★総点検（2026-11-21）: 通勤手当の非課税の上限を国税庁の表で入れた（車・片道6km は月4,200円まで・令和7年4月1日以後）ので、
       非課税は 8,000 でなく 4,200、課税対象は 209,411 から 213,211 に改めた（前は上限の表が空で通勤手当の全額を非課税にしていた）
     所得税（税額表の引き）・住民税（設定の額）は手で確かめていない値なので比べない */
  await shot(p, 'payroll.run-open.pc');
  const s01 = await p.evaluate(() => { const o = {}; document.querySelectorAll('details.it[data-sid="s-01"] tbody tr').forEach((tr) => { const td = tr.querySelectorAll('td'); if (td.length >= 3) o[td[0].textContent.trim()] = td[2].textContent.trim(); }); return o; });
  const y = (k) => Number(String(s01[k] || '').replace(/[^\d]/g, ''));
  t('手で確かめた値と一致（時間外の行なし・健保 13,104・介護 2,106・支援金 299・厚年 23,790・雇保 1,290）', !('時間外労働' in s01) && y('健康保険料') === 13104 && y('介護保険料') === 2106 && y('子ども・子育て支援金') === 299 && y('厚生年金保険料') === 23790 && y('雇用保険料') === 1290, s01);
  t('手で確かめた値と一致（総支給 258,000・課税対象 213,211）', /258,000/.test(await p.textContent('details.it[data-sid="s-01"] > summary')) && /課税対象 213211/.test(body1), body1.slice(0, 200));
  /* その月だけの調整（理由が無いと足せない） */
  await p.click('details.it[data-sid="s-01"] [data-act="adj"]');
  await p.fill('#a-name', '見本の立替');
  await p.fill('#a-amt', '3000');
  await p.click('[data-act="adj-go"]');
  const mAdj = await sud(p);
  t('理由が無いと調整を足さない（画面の中の窓で知らせ・入力の窓は開いたまま）', /理由を書いてください/.test(mAdj) && await p.evaluate(() => document.getElementById('p-dlg').open), mAdj);
  await p.fill('#a-reason', '見本の理由');
  await p.click('[data-act="adj-go"]');
  t('調整を足すと計算し直し、その行に出る', /見本の立替/.test(await p.textContent('details.it[data-sid="s-01"]')));
  await p.click('[data-act="save"]');
  await p.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  t('下書き保存すると確定を押せる', true);
  await p.click('[data-act="confirm"]');
  const dlg = await p.textContent('#p-dlg');
  t('確定の窓に人数・総額・警告・今月変わった設定と調整が出る', /10 人/.test(dlg) && /差引の合計/.test(dlg) && /残っている警告/.test(dlg) && /今月変わった設定と調整/.test(dlg) && /見本の立替/.test(dlg) && /見本 一郎：給与の設定/.test(dlg), dlg.slice(0, 300));
  await shot(p, 'payroll.confirm-dialog.pc', false);
  await p.emulateMedia({ media: 'print' });
  t('窓を開いたまま Cmd/Ctrl+P で刷っても、窓（総額）は紙に出ない', await p.evaluate(() => getComputedStyle(document.getElementById('p-dlg')).display === 'none' && getComputedStyle(document.getElementById('p-app')).display === 'none'));
  await p.emulateMedia({ media: 'screen' });
  await p.click('[data-act="confirm-go"]');
  await sud(p);
  t('警告に印を入れないと確定しない', await p.evaluate(() => document.getElementById('p-dlg').open) && run(o).status === 'draft');
  await p.check('#c-ack');
  await p.click('[data-act="confirm-go"]');
  await p.waitForFunction(() => /確定済み/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('確定すると確定済みになり、計算するのボタンが消える', run(o).status === 'confirmed' && (await p.locator('[data-act="compute"]').count()) === 0);
  const sv = o.routes.calls.filter((c) => c.name === 'payroll_run_save').pop();
  /* ★2026-11-21（反証レビュー 5）: 計算の版の印を payroll-calc-2・率表の版を rates-2026-11-21 に上げたので期待を改めた
     ★2026-11-23: 令和9年分の電算機特例と熊本の最低賃金を足して payroll-calc-3・rates-2026-11-23 に上げたので期待を改めた。★2026-11-28: 手当の月の上限で payroll-calc-4 に上げた。★2026-12-05: 控除の wage_out で payroll-calc-5 に上げた。★2026-12-08: 勤怠の手当で payroll-calc-6 に上げた。★2026-12-09: 勤怠の手当の反証レビューの直しで payroll-calc-7 に上げた。★2026-12-21: 日割りと期間の途中の改定で payroll-calc-10、2026-12-22 に payroll-calc-11、2026-12-23 に payroll-calc-12、2026-12-26 に payroll-calc-13 に上げた */
  t('下書き保存は {staff_id, item, adjustments} の形（item に氏名・口座を入れない）・指紋は bootstrap の値＋率と計算の版', !!sv && sv.args.p_items.every((x) => Object.keys(x).sort().join() === 'adjustments,item,staff_id' && !('name' in x.item) && !('bank_last4' in x.item) && /^\d{4}-\d{2}-\d{2}$/.test(x.item.pay_date))
    && sv.args.p_fingerprint.rates_ver === 'rates-2026-11-23' && sv.args.p_fingerprint.calc_ver === 'payroll-calc-13' && 'kintai_locked_at' in sv.args.p_fingerprint && 'allowances' in sv.args.p_fingerprint, sv && Object.keys(sv.args.p_fingerprint));
  t('支給日は 2026-11-27（金曜・手で確かめた値）を明細に写し、指紋にも入れた', !!sv && sv.args.p_items.every((x) => x.item.pay_date === '2026-11-27') && sv.args.p_fingerprint.pay_date === '2026-11-27');
  t('確定を押した時にもう一度読み直し、締めた勤怠も数え直した（bootstrap → kintai_month_get → 確定）', (() => { const n = o.routes.calls.map((c) => c.name); const i = n.lastIndexOf('payroll_run_confirm'); return i > 1 && n[i - 1] === 'kintai_month_get' && n[i - 2] === 'payroll_bootstrap'; })());
  t('端末に残したのは payroll_tab だけ（月分・金額・氏名なし・施設情報の共通の控えは除いて数える）', await p.evaluate(() => { const ks = []; for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i)); return ks.filter((k) => /payroll/.test(k)).join() === 'payroll_tab' && !ks.filter((k) => k !== 'su_facility_json_v1').some((k) => /見本 [一二三四五六七八九十]|見本銀行|\d{1,3},\d{3}/.test(localStorage.getItem(k) || '')); }));
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  t('console.log に何も出さない', o.logs.length === 0, o.logs);
  t('外への通信 0', o.outside.length === 0, o.outside);
  await o.ctx.close();
});

/* ── 2. 確定の窓の後に入力が変わった ── */
console.log('\n— 2. 確定の窓の後に入力が変わる —');
await scene_('2. 確定の窓の後に入力が変わる', async () => {
  const o = await open({ tab: 'run', start: 'none' });
  const p = o.page;
  await waitApp(p);
  await p.click('[data-act="compute"]');
  await p.click('[data-act="save"]');
  await p.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  await p.click('[data-act="confirm"]');
  /* 窓を開いている間に別の人が職員の設定を変えた（基本給が上がり版が進む） */
  const x = o.routes.db.profiles.find((q) => q.staff_id === 's-02'); x.data.base = 1300; x.rev++;
  await p.check('#c-ack').catch(() => {});
  await p.click('[data-act="confirm-go"]');
  await p.waitForFunction(() => /読み直したら数字が変わっていました/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('数字が変わっていたら確定しない（下書きのまま）', run(o).status === 'draft');
  t('新しい数字で計算し直し、もう一度保存を促す', !(await p.isDisabled('[data-act="save"]')) && await p.isDisabled('[data-act="confirm"]'));
  t('payroll_run_confirm を呼んでいない', !o.routes.calls.some((c) => c.name === 'payroll_run_confirm'));
  /* 3. 保存の時に stale（勤怠の締めが変わった） */
  o.routes.db.kintai.locked_at = '2026-11-17T09:00:00+09:00';   /* 締め直した（勤怠の中身は同じ） */
  await p.click('[data-act="save"]');
  await p.waitForFunction(() => /計算した後に変わりました/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('stale と言われたら読み直して計算し直す（保存も確定もしない・保存のボタンはまた押せる）', run(o).status === 'draft' && !(await p.isDisabled('[data-act="save"]')));
  await p.click('[data-act="save"]');
  await p.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  t('計算し直した後の保存は通る', run(o).rev >= 2);
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});

/* ── 通勤手当の手段が空の人がいる月は確定させない（画面だけの止め commute_input_missing・代表者の決定 2026-12-04・反証レビューの直し） ──
   材料（check/fixtures/payroll.mjs）は画素の見比べに使うので変えず、場面の中で s-01 の通勤の手段を空にし、氏名を記号的な架空の名前にする */
const BLOCK_CM = '通勤手当の手段か片道の距離が空の人は、職員の給与設定で入れてから計算し直してください。';
const cmSeed = (db) => {
  const pr = db.profiles.find((q) => q.staff_id === 's-01'); pr.data = Object.assign({}, pr.data, { commute: { monthly: 8000, means: '', distance_km: 6 } });
  const st = db.staff.find((q) => q.staff_id === 's-01'); st.name = '甲山 一';
};
const dlgState = (p) => p.evaluate(() => { const d = document.getElementById('p-dlg'), b = d && d.querySelector('[data-act="confirm-go"]');
  return { open: !!(d && d.open), go: !!b, disabled: !!(b && b.disabled), ack: !!document.getElementById('c-ack'), band: !!(d && d.querySelector('.band.ng')), text: d ? d.textContent : '',
    warnN: (() => { const m = /残っている警告（(\d+) 件）/.exec(d ? d.textContent : ''); return m ? Number(m[1]) : -1; })() }; });
console.log('\n— 通勤手当の手段が空の人がいる月の確定 —');
await scene_('通勤手当の手段が空の人がいる月は確定の窓で押せない', async () => {
  const o = await open({ tab: 'run', start: 'none', seed: cmSeed });
  const p = o.page;
  await waitApp(p);
  await p.click('[data-act="compute"]');
  await p.click('[data-act="save"]');
  await p.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  const sv = o.routes.calls.filter((c) => c.name === 'payroll_run_save').pop();
  t('保存した明細の警告は commute_input_missing（下書きは保存できる）', !!sv && sv.args.p_items.some((x) => x.staff_id === 's-01' && x.item.warnings.some((w) => w.code === 'commute_input_missing')));
  await p.click('[data-act="confirm"]');
  const d = await dlgState(p);
  t('確定の窓は開き、止めの帯と止めの文が出る', d.open && d.band && d.text.includes(BLOCK_CM) && /甲山 一：通勤の手段が空/.test(d.text), d.text.slice(0, 400));
  t('止めでない警告も残っている（チェック欄が出ないのは止めのせい）', d.warnN > 0, d.warnN);
  t('「確定する」は押せない（disabled）・「警告を確かめました」の欄は出ない', d.go && d.disabled && !d.ack, d);
  await p.click('[data-act="confirm-go"]', { force: true }).catch(() => {});
  await p.waitForTimeout(500);
  t('payroll_run_confirm を呼んでいない（下書きのまま）', !o.routes.calls.some((c) => c.name === 'payroll_run_confirm') && run(o).status === 'draft');
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});
await scene_('通勤の止めの前に保存した下書き（警告が古いコード）で確定を押す', async () => {
  const o = await open({ tab: 'run', start: 'none', seed: cmSeed });
  const p = o.page;
  await waitApp(p);
  await p.click('[data-act="compute"]');
  await p.click('[data-act="save"]');
  await p.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  /* この変更より前に保存した下書きの写し: 保存済みの明細の警告のコードだけを古い commute_limit_unknown に戻す（金額・指紋は保存したまま＝数字は変わっていない） */
  let n0 = 0;
  for (const i of o.routes.db.items[YM]) i.item.warnings = (i.item.warnings || []).map((w) => (w && w.code === 'commute_input_missing' ? (n0++, Object.assign({}, w, { code: 'commute_limit_unknown' })) : w));
  t('古い下書きの材料を作った（s-01 の警告を古いコードにした）', n0 === 1, n0);
  await p.reload();
  await waitApp(p); await settle(p);
  await p.click('[data-act="confirm"]');
  const d0 = await dlgState(p);
  t('古い下書きでは窓に止めの帯が出ず、「確定する」は押せる（古いコードは止めでない警告）', d0.open && !d0.band && !d0.disabled && d0.ack, d0);
  await p.check('#c-ack');
  await p.click('[data-act="confirm-go"]');
  await p.waitForFunction(() => /確定していません。確定できない警告（通勤手当の手段か片道の距離が空）/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 }).catch(() => {});
  const main = await p.textContent('#p-main');
  t('押すと読み直して数え直し、止めの知らせ（通勤の文）を出す・「数字が変わっていました」ではない', /確定していません。確定できない警告（通勤手当の手段か片道の距離が空）/.test(main) && main.includes(BLOCK_CM) && !/読み直したら数字が変わっていました/.test(main), main.slice(0, 500));
  t('payroll_run_confirm を呼んでいない（下書きのまま）', !o.routes.calls.some((c) => c.name === 'payroll_run_confirm') && run(o).status === 'draft');
  /* 数え直した結果を今の計算にした（未保存）ので、一覧の「確定する」は下書き保存まで押せず、同じ窓は開かない（「数字が変わっていました」の道と同じ） */
  t('知らせの後は一覧の「確定する」が押せず、「下書き保存」が押せる（押せる窓→断る→同じ窓の繰り返しにしない）', await p.isDisabled('[data-act="confirm"]') && !(await p.isDisabled('[data-act="save"]')));
  /* 下書き保存し直すと保存済みの明細も新しいコードになり、窓は止めの帯で押せない */
  await p.click('[data-act="save"]');
  await p.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  const sv2 = o.routes.calls.filter((c) => c.name === 'payroll_run_save').pop();
  t('下書き保存し直すと保存済みの明細の警告が commute_input_missing になる', o.routes.calls.filter((c) => c.name === 'payroll_run_save').length === 2 && !!sv2 && sv2.args.p_items.some((x) => x.staff_id === 's-01' && x.item.warnings.some((w) => w.code === 'commute_input_missing')));
  await p.click('[data-act="confirm"]');
  const d2 = await dlgState(p);
  t('下書き保存の後に窓を開くと、止めの帯と止めの文が出て「確定する」は押せない・チェック欄なし', d2.open && d2.band && d2.text.includes(BLOCK_CM) && d2.disabled && !d2.ack, d2);
  t('通しで payroll_run_confirm は0回', o.routes.calls.filter((c) => c.name === 'payroll_run_confirm').length === 0);
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});

/* ── 4. 給与明細と印刷 ── */
console.log('\n— 4. 給与明細と印刷 —');
await scene_('4. 給与明細と印刷', async () => {
  const o = await open({ tab: 'slip', start: 'confirmed' });
  const p = o.page;
  await waitApp(p);
  await p.waitForSelector('#p-main .slip');
  t('明細は口座を下4桁だけ出す', /＊＊＊\d{4}/.test(await p.textContent('#p-main .slip')) && !/\d{7}/.test(await p.textContent('#p-main .slip')));
  await shot(p, 'payroll.slip.pc');
  await p.evaluate(() => { window.print = function () {}; });
  await p.click('[data-act="print-all"]');
  await p.waitForFunction(() => document.body.classList.contains('su-printing'), null, { timeout: 10000 });
  t('全員分の紙は1人1枚（10枚）', (await p.locator('#p-print .slip').count()) === 10);
  t('紙の見出しに施設名と印刷日の印がある', (await p.locator('#p-print [data-su-print-head="name date"]').count()) === 10);
  t('印刷したことを記録した（種類 payslip）', o.routes.db.log.includes('payslip'));
  await p.emulateMedia({ media: 'print' });
  if (SHOTS) {
    await p.screenshot({ path: path.join(SHOTS, 'payroll.slips.print.png'), fullPage: true });
    const pdf = path.join(SHOTS, 'payroll.slips.pdf');
    await p.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
    const n = pdfPages(pdf);
    t('印刷の PDF は10ページ（1人1ページ）', n === 10, n);
  }
  await p.emulateMedia({ media: 'screen' });
  /* 確定の写し（統合 0102 の frozen）: 確定の後に設定の事業者名・口座を変えても、明細は写した名前・口座の下4桁で出す */
  {
    const o5 = await open({ tab: 'slip', start: 'confirmed' });
    o5.routes.db.settings.config.company_name = '見本の新しい名前';
    o5.routes.db.bank['s-01'] = { rev: 2, accounts: [{ bank_code: '9997', branch_code: '003', type: '1', number: '0009999', name_kana: 'ﾐﾎﾝ', amount_or_rest: 'rest' }] };
    await waitApp(o5.page); await o5.page.waitForSelector('#p-main .slip');
    const tx = await o5.page.textContent('#p-main .slip');
    t('確定した月は DB が写した設定（事業者名）・期間・口座の下4桁で明細を出し、今の値から取らない', /見本の事業者/.test(tx) && !/見本の新しい名前/.test(tx) && /10\/16〜11\/15/.test(tx) && /＊＊＊1000/.test(tx) && /＊＊＊2222/.test(tx) && !/9999/.test(tx), tx.slice(0, 300));
    await o5.ctx.close();
  }
  t('確定した月の明細は、明細に写した支給日（11/27）と DB が写した氏名で出す', /2026年11月27日/.test(await p.textContent('#p-main .slip')) && /見本 一郎/.test(await p.textContent('#p-main .slip')));
  /* 確定の取り消し（管理者・理由が要る・統合 0102 の payroll_run_unconfirm(p_ym, p_reason)） */
  await p.evaluate(() => { window.print = function () {}; });
  await p.click('[data-tab="run"]');
  await p.click('[data-act="unconfirm"]');
  await p.fill('#u-reason', '見本の直し');
  await p.click('[data-act="unconfirm-go"]');
  await p.waitForSelector('[data-act="compute"]', { timeout: 10000 });
  t('確定を取り消すと下書きに戻り、計算し直せる', run(o).status === 'draft' && o.routes.calls.some((c) => c.name === 'payroll_run_unconfirm' && c.args.p_reason === '見本の直し'));
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});

/* ── 5. 振込と書き出し ── */
console.log('\n— 5. 振込と書き出し —');
await scene_('5. 振込と書き出し', async () => {
  const o = await open({ tab: 'export', start: 'confirmed' });
  const p = o.page;
  await waitApp(p);
  t('全銀のスイッチが切の時は全銀のボタンを出さない', (await p.locator('[data-k="zengin"]').count()) === 0);
  t('総額の照合と消し方の案内が出る', /総額の照合/.test(await p.textContent('#p-main')) && /ごみ箱を空にする/.test(await p.textContent('#p-main')));
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-k="ledger"]')]);
  t('賃金台帳の CSV をダウンロードできる（記録してから）', /^payroll-ledger-2026-11\.csv$/.test(dl.suggestedFilename()) && o.routes.db.log.includes('ledger'));
  const lt = fs.readFileSync(await dl.path(), 'utf8');
  t('賃金台帳は本物の書き出し（労基則54条の見出し・期間・性別）', /従業員番号,氏名,性別,賃金計算期間/.test(lt) && /2026-10-16〜2026-11-15/.test(lt) && /見本 一郎,男/.test(lt));
  fs.rmSync(await dl.path(), { force: true });
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('[data-k="list"]')]);
  t('明細一覧の CSV は記録の種類 csv で残す', /^payroll-list-2026-11\.csv$/.test(dl2.suggestedFilename()) && o.routes.db.log.includes('csv'));
  fs.rmSync(await dl2.path(), { force: true });
  const [dl3] = await Promise.all([p.waitForEvent('download'), p.click('[data-k="journal"]')]);
  t('仕訳の CSV（借方と貸方が合う時だけ落とす）', /^payroll-journal-2026-11\.csv$/.test(dl3.suggestedFilename()) && /^\uFEFF?取引日,借方勘定科目/.test(fs.readFileSync(await dl3.path(), 'utf8')));
  fs.rmSync(await dl3.path(), { force: true });
  t('payroll_bank_export を呼んでいない（全銀を押していない）', !o.routes.calls.some((c) => c.name === 'payroll_bank_export'));
  await shot(p, 'payroll.export.pc');
  await o.ctx.close();
  const o2 = await open({ tab: 'export', start: 'confirmed', zengin: true });
  const p2 = o2.page;
  await waitApp(p2);
  const [dz] = await Promise.all([p2.waitForEvent('download'), p2.click('[data-k="zengin"]')]);
  const zp = await dz.path(), buf = fs.readFileSync(zp);
  const recs = buf.toString('latin1').split('\r\n').filter(Boolean);
  t('全銀のファイルは120バイトの行・ヘッダ→データ→トレーラ→エンドの順（本物の書き出し）', recs.length >= 4 && recs.every((r) => r.length === 120) && recs[0][0] === '1' && recs[recs.length - 2][0] === '8' && recs[recs.length - 1][0] === '9' && recs.slice(1, -2).every((r) => r[0] === '2'), recs.map((r) => r.length));
  /* ファイルが落ちた後の読み直しと描き直し（全銀の合計の行）が済んでから画面の文を読む（読み直しの前に読むと件数の行がまだ無い・CI で1回落ちた 2026-11-21） */
  await p2.waitForSelector('text=振込する分と一致');
  const zc = await p2.textContent('#p-main');
  const nData = recs.length - 3;
  t('口座を2つに分けた人は2件と数え、画面の振込の件数と全銀の件数が合う', new RegExp('振込 ' + nData + '件').test(zc) && new RegExp('全銀ファイルの合計（' + nData + '件）').test(zc), [nData, zc.slice(0, 400)]);
  await p2.waitForSelector('text=振込する分と一致');
  t('全銀の合計を振込する分と照合して出す', true);
  t('全銀の時は口座の全桁を書き出し専用の口から受け取った', o2.routes.calls.some((c) => c.name === 'payroll_bank_export'));
  /* 振込元の設定が足りない時は、口座の全桁を受け取る前に止める（月を書き出し済みにしない） */
  {
    const o3 = await open({ tab: 'export', start: 'confirmed', zengin: true });
    await waitApp(o3.page);
    delete o3.routes.db.settings.config.bank_from.consignor_code;
    await o3.page.click('#p-reload'); await waitApp(o3.page);
    await o3.page.click('[data-k="zengin"]');
    const m3 = await sud(o3.page);
    t('振込元の設定が足りない時は口座を受け取らず（bank_export・記録を呼ばない）、月も書き出し済みにしない', /振込元の設定に足りない所があるので/.test(m3) && !o3.routes.calls.some((c) => c.name === 'payroll_bank_export' || c.name === 'payroll_export_log') && run(o3).status === 'confirmed', m3);
    await o3.ctx.close();
  }
  /* 統合 0118: 書き出し済みの月をもう一度書き出す時は、確かめの窓（「いいえ」なら何も送らない・「はい」なら zengin_again を記録してから受け取る） */
  t('1回目の書き出しで月は書き出し済み', run(o2).status === 'exported');
  {
    const n0 = o2.routes.calls.length;
    await p2.click('[data-k="zengin"]');
    const ma = await sud(p2, 'cancel');
    t('書き出し済みの月の振込データは、二重の振込を確かめる窓を出し、「いいえ」なら何も送らない', /もう書き出しています/.test(ma) && /二重に振り込まれます/.test(ma)
      && !o2.routes.calls.slice(n0).some((c) => c.name === 'payroll_export_log' || c.name === 'payroll_bank_export'), ma);
    let dla = null; p2.once('download', (d) => { dla = d; });
    await p2.click('[data-k="zengin"]');
    await sud(p2, 'ok');
    await p2.waitForTimeout(800);
    const ca = o2.routes.calls.slice(n0).filter((c) => c.name === 'payroll_export_log' || c.name === 'payroll_bank_export').map((c) => c.name + ':' + (c.args.p_kind || ''));
    t('「はい」なら zengin_again を記録してから口座を受け取り、もう一度ファイルを作る', JSON.stringify(ca) === JSON.stringify(['payroll_export_log:zengin_again', 'payroll_bank_export:']) && !!dla, ca);
    if (dla) fs.rmSync(await dla.path(), { force: true });
    /* 確かめの記録が DB に残らなかった（別の画面で書き出された・10分を過ぎた）として: DB は exported で断り、画面はその知らせを出す */
    const au = o2.routes.db.audit;
    au.push = function (x) { return x && x.action === 'export_zengin_again' ? this.length : Array.prototype.push.call(this, x); };
    let dlx = false; p2.once('download', () => { dlx = true; });
    await p2.click('[data-k="zengin"]');
    await sud(p2, 'ok');
    const mx = await sud(p2);
    delete au.push;
    t('DB がもう一度の書き出しを断った（exported）時は、ファイルを作らずその知らせを出す', /もう一度作る時は/.test(mx) && !dlx, mx);
  }
  /* 確定の後に口座が直された（統合 0102 は stale で断る）: 計算し直しの知らせではなく口座の知らせ */
  /* 全銀の合計・件数が画面の振込する分と合わない（確定の後に口座の分け方が変わった・版は同じ）: ファイルを作らず知らせる */
  o2.routes.db.bank['s-01'].accounts = [o2.routes.db.bank['s-01'].accounts[0]];
  let dl9 = false; p2.once('download', () => { dl9 = true; });
  await p2.click('[data-k="zengin"]');
  await sud(p2, 'ok');   /* 0118: もう一度の書き出しの確かめ */
  const msg9 = await sud(p2);
  t('全銀の件数が画面の振込する分と合わない時はファイルを作らず知らせる', /と合いません。ファイルは作っていません/.test(msg9) && !dl9, msg9);
  /* 確定の後に口座が直された（統合 0102 は stale で断る）: 計算し直しの知らせではなく口座の知らせ */
  o2.routes.db.bank['s-02'].rev++;
  await p2.click('[data-k="zengin"]');
  await sud(p2, 'ok');   /* 0118: もう一度の書き出しの確かめ */
  const msg2 = await sud(p2);
  t('確定の後に口座が直されていたら、振込データを作らず口座の知らせを出す', /確定した後に振込先の口座が直されました/.test(msg2), msg2);
  /* 全銀を使わない設定（DB が zengin_off で断る）。ボタンは出ないが、DB の断りも口座の知らせと別の文にする */
  o2.routes.db.bank['s-02'].rev--;
  o2.routes.db.settings.config.zengin_enabled = false;
  await p2.click('[data-k="zengin"]');
  await sud(p2, 'ok');   /* 0118: もう一度の書き出しの確かめ */
  const msgOff = await sud(p2);
  t('DB が全銀を使わない設定と断った（zengin_off）時は、その知らせを出す', /管理者が「設定」で使うようにするまで使えません/.test(msgOff), msgOff);
  fs.rmSync(zp, { force: true });
  t('画面のエラー 0', o.errors.length + o2.errors.length === 0, o.errors.concat(o2.errors));
  await o2.ctx.close();
});

/* ── 6. 覆い・設定・iPhone・暗い表示・15分 ── */
console.log('\n— 6. 覆い・その他 —');
await scene_('6. 覆い・その他', async () => {
  const o = await open({ tab: 'run', deny: true });
  await o.page.waitForFunction(() => !document.getElementById('p-gate').hidden, null, { timeout: 15000 });
  t('42501 なら覆いの画面だけ（給与の名簿に入っていない）', /給与の名簿に入っていません/.test(await o.page.textContent('#p-gate')) && await o.page.evaluate(() => document.getElementById('p-app').hidden));
  await shot(o.page, 'payroll.denied.pc', false);
  await o.ctx.close();
  const o2 = await open({ tab: 'run', role: 'office', aal: 'aal1' });
  await o2.page.waitForFunction(() => !document.getElementById('p-gate').hidden, null, { timeout: 15000 });
  t('二段階のログインが無ければ案内して何も読まない', /二段階のログイン/.test(await o2.page.textContent('#p-gate')) && !o2.routes.calls.some((c) => c.name === 'payroll_bootstrap'));
  await o2.ctx.close();
  const o3 = await open({ tab: 'settings', role: 'office' });
  await waitApp(o3.page);
  t('事務員（名簿の人）には設定のタブを出さず、設定のタブを残していても今月の給与で開く', await o3.page.evaluate(() => document.querySelector('.tabs [data-tab="settings"]').hidden && document.querySelector('.tabs [aria-selected="true"]').getAttribute('data-tab') === 'run'));
  await o3.ctx.close();
  const o4 = await open({ tab: 'bogus', start: 'confirmed' });
  await waitApp(o4.page);
  t('知らないタブの値は今月の給与に戻す', await o4.page.evaluate(() => document.querySelector('.tabs [aria-selected="true"]').getAttribute('data-tab')) === 'run');
  await o4.page.click('[data-tab="settings"]');
  await shot(o4.page, 'payroll.settings.pc');
  await o4.page.click('[data-tab="profile"]');
  await shot(o4.page, 'payroll.profile.pc');
  t('職員の給与設定で抜けを赤の札で出す（口座の無い人）', /抜け：口座/.test(await o4.page.textContent('#p-main')));
  /* 給与設定の保存: 画面に無い項目を消さない・理由が要る。住民税は今の年度と前の年度より古い月を外して送る */
  o4.routes.db.profiles.find((q) => q.staff_id === 's-02').data.resident_tax['2024-06'] = 5000;
  o4.routes.db.profiles.find((q) => q.staff_id === 's-02').data.resident_tax['2025-06'] = 6000;
  await o4.page.click('#p-reload'); await waitApp(o4.page);
  await o4.page.click('[data-act="prof"][data-sid="s-02"]');
  await o4.page.waitForSelector('#p-dlg[open] #f-reason'); /* 2026-12-21: 窓は改定の履歴を読んでから開く */
  await o4.page.fill('#f-base', '1150');
  await o4.page.fill('#f-reason', '見本の昇給');
  await o4.page.click('[data-act="prof-go"]');
  await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 10000 });
  const pc = o4.routes.calls.filter((c) => c.name === 'payroll_profile_put').pop();
  t('給与設定の保存: 変えた値・期間の初日・新しい版（rev 0）・理由を送り、画面に無い項目（住民税・性別）は消さない', !!pc && pc.args.p_data.base === 1150 && pc.args.p_effective_from === '2026-10-16' && pc.args.p_rev === 0 && pc.args.p_reason === '見本の昇給'
    && pc.args.p_data.resident_tax['2026-11'] === 9000 && pc.args.p_data.gender === 'F' && pc.args.p_data.ins.health.std === 150000, pc && pc.args);
  t('給与設定の保存: 甲乙・扶養を確かめた印（確かめた人は印が入って開く）をそのまま送る', !!pc && pc.args.p_data.tax.dependents_checked === true, pc && pc.args.p_data.tax);
  t('住民税: 前の年度より古い月（2024-06）は外し、前の年度（2025-06）と今の年度（2026-11）は残す', !!pc && !('2024-06' in pc.args.p_data.resident_tax) && pc.args.p_data.resident_tax['2025-06'] === 6000 && pc.args.p_data.resident_tax['2026-11'] === 9000, pc && pc.args.p_data.resident_tax);
  t('給与設定の保存は DB の形の確かめを通った（新しい版が足された）', o4.routes.db.profiles.some((q) => q.staff_id === 's-02' && q.effective_from === '2026-10-16' && q.data.base === 1150));
  t('従業員番号を空のまま保存しても、鍵を足さない', !!pc && !('freee_emp_num' in pc.args.p_data));
  t('遅刻・早退の控除を「全体の設定に従う」のまま保存しても、鍵を足さない（統合 0235）', !!pc && !('late_deduct' in pc.args.p_data));
  /* 遅刻・早退の控除を人ごとに「する」にして保存し、「全体の設定に従う」に戻すと鍵を外す（統合 0235・代表者の決定 2026-12-19） */
  const ldTag = async (sid) => o4.page.evaluate((id) => { const b = document.querySelector('[data-act="prof"][data-sid="' + id + '"]'); const tr = b && b.closest('tr'); return tr ? tr.textContent : null; }, sid);
  for (const [sid, val, want] of [['s-02', 'on', 'on'], ['s-02', '', undefined], ['s-06', 'on', 'on'], ['s-06', '', undefined]]) {
    await o4.page.click('[data-act="prof"][data-sid="' + sid + '"]');
    await o4.page.selectOption('#f-late', val);
    await o4.page.fill('#f-reason', '見本の遅刻早退の控除');
    await o4.page.click('[data-act="prof-go"]');
    await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 10000 });
    await waitApp(o4.page);
    const pl = o4.routes.calls.filter((c) => c.name === 'payroll_profile_put').pop();
    t('遅刻・早退の控除「' + (val || '全体の設定に従う') + '」の保存（' + sid + '）は DB の形の確かめを通り、鍵は ' + (want || 'なし'), !!pl && pl.args.p_staff_id === sid && pl.args.p_data.late_deduct === want && ('late_deduct' in pl.args.p_data) === (want !== undefined)
      && o4.routes.db.profiles.some((q) => q.staff_id === sid && q.data.late_deduct === want), pl && pl.args.p_data);
    const row = await ldTag(sid);
    /* 札は月給の人だけ（s-06 は月給・s-02 は時給・反証レビュー 2026-12-19） */
    if (sid === 's-06' && want === 'on') t('月給の人を「する」で保存すると、一覧の氏名に札「遅刻早退の控除：する」が出る', /遅刻早退の控除：する/.test(row || ''), row);
    else if (want === 'on') t('時給の人は「する」で保存しても、一覧に札を出さない', row != null && !/遅刻早退の控除：/.test(row), row);
  }
  t('一覧の氏名に人ごとの印は、戻した後は出ない', !/遅刻早退の控除：/.test(await o4.page.textContent('#p-main')));
  /* freee に登録の無い人（契約社員）の従業員番号を「直す」で手で入れる（2026-11-23 検収の直し） */
  await o4.page.click('[data-act="prof"][data-sid="s-02"]');
  await o4.page.waitForSelector('#p-dlg[open] #f-reason'); /* 2026-12-21: 窓は改定の履歴を読んでから開く */
  t('「直す」に従業員番号（freee の番号）の欄と、A9 で始まる番号は比べる対象から外す説明', (await o4.page.locator('#f-emp').count()) === 1 && /A9 で始まる番号（例 A901）/.test(await o4.page.textContent('#p-dlg')));
  await o4.page.fill('#f-emp', 'A901');
  await o4.page.fill('#f-reason', '見本の契約社員の番号');
  await o4.page.click('[data-act="prof-go"]');
  await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 10000 });
  const pe = o4.routes.calls.filter((c) => c.name === 'payroll_profile_put').pop();
  t('手で入れた従業員番号 A901 を送り、DB の形の確かめを通る・「比べる対象から外します」と知らせる', !!pe && pe.args.p_data.freee_emp_num === 'A901'
    && o4.routes.db.profiles.some((q) => q.staff_id === 's-02' && q.data.freee_emp_num === 'A901') && /比べる対象から外します/.test(await o4.page.textContent('body')), pe && pe.args.p_data.freee_emp_num);
  /* 後の取り込みの場面（従業員番号で結ぶ）に響かないよう、入れた番号を外して読み直す */
  o4.routes.db.profiles.filter((q) => q.staff_id === 's-02').forEach((q) => { delete q.data.freee_emp_num; });
  await o4.page.click('#p-reload'); await waitApp(o4.page);
  /* 固定残業代の欄（手当・含む時間（分）・確かめた）: s-09 の夜勤手当を固定残業代として 600分・確かめた */
  await o4.page.click('[data-act="prof"][data-sid="s-09"]');
  await o4.page.waitForSelector('#p-dlg[open] #f-reason'); /* 2026-12-21: 窓は改定の履歴を読んでから開く */
  await o4.page.selectOption('#f-fot', 'night'); await o4.page.fill('#f-fotmin', '600'); await o4.page.check('#f-fotok');
  await o4.page.fill('#f-reason', '見本の固定残業');
  await o4.page.click('[data-act="prof-go"]');
  await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 10000 });
  const pf = o4.routes.calls.filter((c) => c.name === 'payroll_profile_put').pop();
  t('固定残業代: 手当・含む時間（分）・確かめた を送り、DB の確かめを通る', !!pf && JSON.stringify(pf.args.p_data.fixed_ot) === JSON.stringify({ allowance_code: 'night', covered_min: 600, checked: true })
    && o4.routes.db.profiles.some((q) => q.staff_id === 's-09' && q.effective_from === '2026-10-16' && q.data.fixed_ot && q.data.fixed_ot.checked === true), pf && pf.args.p_data.fixed_ot);
  /* 統合 0143: 住民税の納め先（市町村の名前・団体コード6桁は任意・全角の数字も受ける）。s-09 に入れて送り、DB の確かめを通る */
  await o4.page.click('[data-act="prof"][data-sid="s-09"]');
  await o4.page.waitForSelector('#p-dlg[open] #f-reason'); /* 2026-12-21: 窓は改定の履歴を読んでから開く */
  t('住民税の納め先の欄（名前・団体コード）が税の欄にある', (await o4.page.locator('#f-rc-name').count()) === 1 && (await o4.page.locator('#f-rc-code').count()) === 1);
  await o4.page.fill('#f-rc-name', '見本市'); await o4.page.fill('#f-rc-code', '９９９９９９');
  await o4.page.fill('#f-reason', '見本の納め先');
  await o4.page.click('[data-act="prof-go"]');
  await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 10000 });
  const prc = o4.routes.calls.filter((c) => c.name === 'payroll_profile_put').pop();
  t('住民税の納め先: resident_city {name, code（半角に直す）} で送り、DB の確かめを通る', !!prc && JSON.stringify(prc.args.p_data.resident_city) === JSON.stringify({ name: '見本市', code: '999999' })
    && o4.routes.db.profiles.some((q) => q.staff_id === 's-09' && q.data.resident_city && q.data.resident_city.name === '見本市'), prc && prc.args.p_data.resident_city);
  await o4.page.click('[data-act="prof"][data-sid="s-09"]');
  await o4.page.waitForSelector('#p-dlg[open] #f-reason'); /* 2026-12-21: 窓は改定の履歴を読んでから開く */
  await o4.page.fill('#f-rc-name', ''); await o4.page.fill('#f-rc-code', '12');
  await o4.page.fill('#f-reason', '見本の納め先の誤り');
  const callsRc = o4.routes.calls.length;
  await o4.page.click('[data-act="prof-go"]');
  const rcMsg = await sud(o4.page);
  t('住民税の納め先: 名前が空で団体コードだけの時は送らず、名前を入れるよう知らせる（窓は開いたまま）', /市町村の名前を入れてから/.test(rcMsg) && o4.routes.calls.filter((c, i) => i >= callsRc && c.name === 'payroll_profile_put').length === 0 && await o4.page.evaluate(() => document.getElementById('p-dlg').open), rcMsg);
  await o4.page.fill('#f-rc-name', ''); await o4.page.fill('#f-rc-code', '');
  await o4.page.fill('#f-reason', '見本の納め先を外す');
  await o4.page.click('[data-act="prof-go"]');
  await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 10000 });
  const prx = o4.routes.calls.filter((c) => c.name === 'payroll_profile_put').pop();
  t('住民税の納め先: 両方空にすると、前に値があった人は null で送る', !!prx && prx.args.p_data.resident_city === null, prx && prx.args.p_data.resident_city);
  /* 統合 0118: 通勤手当の駐車場の料金（本人が負担・月）の欄。s-01（車・片道6km）に 3000円 */
  await o4.page.click('[data-act="prof"][data-sid="s-01"]');
  await o4.page.waitForSelector('#p-dlg[open] #f-reason'); /* 2026-12-21: 窓は改定の履歴を読んでから開く */
  await o4.page.fill('#f-cmp', '3000');
  await o4.page.fill('#f-reason', '見本の駐車場');
  await o4.page.click('[data-act="prof-go"]');
  await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 10000 });
  const pk = o4.routes.calls.filter((c) => c.name === 'payroll_profile_put').pop();
  t('駐車場の料金: 通勤手当の parking_monthly で送り（手段・距離・月の額はそのまま）、DB の確かめを通る', !!pk && pk.args.p_staff_id === 's-01'
    && JSON.stringify(pk.args.p_data.commute) === JSON.stringify({ monthly: 8000, means: 'car', distance_km: 6, parking_monthly: 3000 })
    && o4.routes.db.profiles.some((q) => q.staff_id === 's-01' && q.effective_from === '2026-10-16' && q.data.commute.parking_monthly === 3000), pk && pk.args.p_data.commute);
  t('給与の設定の無い人には印を出す', /給与の設定なし/.test(await o4.page.textContent('#p-main')));
  /* freee の書き出しの取り込み: 画面の中だけで読み、違いの表は口座を下4桁だけ・送る時に全桁 */
  const csv = '従業員番号,氏名,給与形態,基本給,時給,口座種別,銀行コード,支店コード,口座番号,口座名義\r\nF-1,見本 一郎,月給,245000,,普通,9999,001,7654321,ﾐﾎﾝ ｲﾁﾛｳ\r\nF-9,見本 不明,時給,,1000,,,,,\r\n,見本 二子,,,,普通,9999,001,1111111,\r\n';
  await settle(o4.page);   /* 直前の設定の保存の後の読み直しが終わってから選ぶ（読み直しの間に読んだファイルは、画面が古いとして捨てる） */
  await o4.page.setInputFiles('#i-file', { name: 'freee.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await o4.page.waitForSelector('[data-act="imp-go"]');
  const it = await o4.page.textContent('#p-main');
  t('取り込み: 違い（基本給）と口座の下4桁を見せ、全桁は出さない・名簿に無い人は送らない', /基本給・時給など：240,000円 → 245,000円/.test(it) && /口座：＊＊＊4321/.test(it) && !/7654321/.test(it) && /見つかりません（送りません）/.test(it) && /2人分を送る/.test(it));   /* 見本 二子は口座を送らず、甲乙・扶養の「未確認」だけを送る（2026-11-19） */
  t('取り込み: 口座名義が空の行は口座を送らないと知らせる', /口座名義が無いので送りません/.test(it));
  t('取り込み: 表の上に読めた項目の数と読めなかった主な項目を1行で出す（2026-11-20）', /見出しから読めた項目：10個（読めなかった主な項目：標準報酬・加入・納税者区分・扶養）/.test(it));
  t('取り込み: 扶養・甲乙の列が無い人は「未確認」で入れると表に出す', /甲乙・扶養の確かめ：確かめた → 未確認|甲乙・扶養の確かめ：（空） → 未確認/.test(it));
  await shot(o4.page, 'payroll.import.pc');
  await o4.page.click('[data-act="imp-go"]');
  await sud(o4.page);
  await o4.page.waitForFunction(() => !document.querySelector('[data-act="imp-go"]'), null, { timeout: 10000 });
  const ic = o4.routes.calls.filter((c) => c.name === 'payroll_import_put').pop();
  const pl = ic && ic.args.p_payload;
  t('取り込み: 扶養・甲乙の列が無い人は dependents_checked=false で送る', !!pl && pl.profiles.length === 2 && pl.profiles.every((x) => x.data.tax.dependents_checked === false));
  t('取り込み: 送るのは名簿に合った人だけ・今の設定に違いを当てた全体（期間の初日）と口座の全桁（口座名義の無い人の口座は送らない）', !!pl && pl.profiles[0].staff_id === 's-01' && pl.profiles[1].staff_id === 's-02' && pl.profiles[0].effective_from === '2026-10-16' && pl.profiles[0].data.base === 245000
    && pl.profiles[0].data.ins.health.std === 260000 && pl.banks.length === 1 && pl.banks[0].accounts[0].number === '7654321', pl);
  t('取り込みは足すだけ（この月分の版・口座がもうある人は書き換えず、そう知らせる）', /この月分の版がもうあるので設定は書き換えません/.test(it) && /口座がもうあるので口座は書き換えません/.test(it) && o4.routes.db.profiles.filter((q) => q.staff_id === 's-01' && q.effective_from === '2026-10-16')[0].data.base === 240000);
  /* 加入の列から ins.*.on を作る（無ければ標準報酬の有無）・給与の設定が無い人（s-11）は新しい設定として足す */
  const csv2 = '従業員番号,氏名,給与形態,基本給,健康保険の標準報酬月額,厚生年金保険の標準報酬月額,健康保険,雇用保険\r\nF-11,見本 十一,月給,205000,200000,200000,加入,未加入\r\n';
  /* 1つ目を送った後の読み直しが終わってから選ぶ（読み直しの間に読んだファイルは、画面が古いとして捨てるため・2026-11-21） */
  await settle(o4.page);
  await o4.page.setInputFiles('#i-file', { name: 'freee2.csv', mimeType: 'text/csv', buffer: Buffer.from(csv2, 'utf8') });
  await o4.page.waitForSelector('[data-act="imp-go"]');
  t('取り込み: 加入の違いを表に出す', /健康保険の加入：（空） → 加入/.test(await o4.page.textContent('#p-main')) && /雇用保険の加入：（空） → 加入しない/.test(await o4.page.textContent('#p-main')));
  await o4.page.click('[data-act="imp-go"]');
  await sud(o4.page);
  await o4.page.waitForFunction(() => !document.querySelector('[data-act="imp-go"]'), null, { timeout: 10000 });
  const ic2 = o4.routes.calls.filter((c) => c.name === 'payroll_import_put').pop(), d11 = ic2 && ic2.args.p_payload.profiles && ic2.args.p_payload.profiles[0].data;
  t('取り込み: 健保は列で加入・厚年は列が無いので標準報酬ありで加入・雇保は列で加入しない（DB の確かめを通って足された）', !!d11 && d11.ins.health.on === true && d11.ins.pension.on === true && d11.ins.emp.on === false
    && o4.routes.db.profiles.some((q) => q.staff_id === 's-11' && q.effective_from === '2026-10-16'), d11 && d11.ins);
  await o4.page.click('[data-act="bank"][data-sid="s-01"]');
  await shot(o4.page, 'payroll.bank-dialog.pc', false);
  await o4.page.keyboard.press('Escape');
  /* 設定のタブ: 設定の保存・手当の定義・名簿・操作の記録（管理者だけ）。どれも統合 0102 の形の確かめを通る */
  await o4.page.click('[data-tab="settings"]');
  /* 支給日の欄（2026-11-24）: 空は「空です」と言って欄へ移り赤枠・送らない／「２７日」（全角・日つき）は 27 と読む */
  const pdKeep = await o4.page.inputValue('#s-payday');
  const putN0 = o4.routes.calls.filter((c) => c.name === 'payroll_settings_put').length;
  await o4.page.fill('#s-payday', '');
  await o4.page.click('[data-act="set-go"]');
  const pdMsg = await sud(o4.page);
  t('支給日が空: 「支給日が空です」と知らせ、欄へ移って赤枠にし、保存を送らない', /支給日が空です/.test(pdMsg) && await o4.page.evaluate(() => document.activeElement && document.activeElement.id === 's-payday' && document.getElementById('s-payday').getAttribute('aria-invalid') === 'true')
    && o4.routes.calls.filter((c) => c.name === 'payroll_settings_put').length === putN0, pdMsg);
  await o4.page.fill('#s-payday', '３１日');
  await o4.page.click('[data-act="set-go"]');
  await o4.page.waitForFunction(() => /設定を保存しました/.test(document.getElementById('p-toast').textContent), null, { timeout: 10000 });
  const spz = o4.routes.calls.filter((c) => c.name === 'payroll_settings_put').pop();
  t('支給日に「３１日」（全角・日つき）: 31 と読んで送る', !!spz && spz.args.p_config.pay_day === 31, spz && spz.args.p_config.pay_day);
  await o4.page.evaluate(() => { document.getElementById('p-toast').textContent = ''; });
  await settle(o4.page);
  await o4.page.click('[data-tab="settings"]');
  await o4.page.fill('#s-payday', pdKeep);
  await o4.page.click('[data-act="set-go"]');
  await o4.page.waitForFunction(() => /設定を保存しました/.test(document.getElementById('p-toast').textContent), null, { timeout: 10000 });
  const sp = o4.routes.calls.filter((c) => c.name === 'payroll_settings_put').pop();
  t('設定の保存: 理由の引数なし・全銀を使う印（zengin_enabled・既定は使わない）を真偽で送る・DB の確かめを通って版が上がる', !!sp && sp.args.p_config.zengin_enabled === false && o4.routes.db.settings.rev === 5 && o4.routes.db.settings.config.bank_from.bank_kana === 'ﾐﾎﾝｷﾞﾝｺｳ', sp && sp.args);
  /* 夜勤手当は深夜の割増を含む（代表者の答え）: 手当の定義の窓に「深夜の割増を含む（夜勤手当）」の欄があり、夜勤手当では印が入っている */
  await o4.page.click('[data-act="alw"][data-code="night"]');
  t('手当の定義に「深夜の割増を含む（夜勤手当）」の欄があり、夜勤手当は印が入っている', await o4.page.isChecked('#w-a-includes_night_premium'));
  await o4.page.keyboard.press('Escape');
  await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 5000 });
  await o4.page.click('[data-act="alw"][data-code="qual"]');
  await o4.page.fill('#w-name', '資格手当（見本）');
  await o4.page.click('[data-act="alw-go"]');
  await o4.page.waitForFunction(() => /手当・控除の定義を保存しました/.test(document.getElementById('p-toast').textContent), null, { timeout: 10000 });
  const ap = o4.routes.calls.filter((c) => c.name === 'payroll_allowance_put').pop();
  t('手当の定義の保存: 今の版で送り、DB の確かめを通る（名前が変わり版が上がる）', !!ap && ap.args.p_rev === 1 && o4.routes.db.allowances.find((a) => a.code === 'qual').rev === 2 && o4.routes.db.allowances.find((a) => a.code === 'qual').def.name === '資格手当（見本）', ap && ap.args);
  t('手当の定義の保存: 印を付けていない定義には wage_out を送らない（統合 0157 より前の DB が断るため・2026-12-05）', !!ap && !('wage_out' in (ap.args.p_def.attrs || {})), ap && ap.args.p_def.attrs);
  await o4.page.click('[data-act="mem-load"]');
  await o4.page.waitForSelector('#m-add');
  await o4.page.fill('#m-add', 'check-new@example.invalid');
  await o4.page.click('[data-act="mem-add"]');
  await o4.page.waitForFunction(() => /check-new@example\.invalid/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  const mp = o4.routes.calls.filter((c) => c.name === 'payroll_members_put').pop();
  t('名簿に足す: 1人ずつ（p_email・p_on）', !!mp && mp.args.p_email === 'check-new@example.invalid' && mp.args.p_on === true, mp && mp.args);
  await o4.page.click('[data-act="aud-load"]');
  await o4.page.waitForFunction(() => /手当・控除の定義/.test((document.querySelector('#p-main .cd:last-child') || {}).textContent || ''), null, { timeout: 10000 });
  t('操作の記録を設定のタブの下の節に出す（何を・いつ・だれが）', /操作の記録/.test(await o4.page.textContent('#p-main')) && /給与の設定/.test(await o4.page.textContent('#p-main .cd:last-child')));
  await shot(o4.page, 'payroll.settings-full.pc');
  /* 口座を全部消す（統合 0102 は accounts=[] と理由で消す）: 確かめの窓が出ている間に15分たったら金額を隠し、後から OK を押しても消さない */
  await o4.page.click('[data-tab="profile"]');
  await o4.page.click('[data-act="bank"][data-sid="s-02"]');
  await o4.page.fill('#b-reason', '見本の退職');
  await o4.page.click('[data-act="bank-go"]');
  await o4.page.waitForSelector('dialog.sud-dlg[open]');
  t('口座を全部消す時は画面の中の窓で確かめる', /口座を全部消して「口座なし（振込しない）」にしますか/.test(await o4.page.textContent('dialog.sud-dlg[open] .sud-msg')));
  /* 15分操作が無い（時計を進める代わりに最後の操作の時刻を戻す）。窓が出ていても隠す処理が動く */
  await o4.page.evaluate(() => { const ev = new Event('visibilitychange'); Date.now = ((n) => () => n + 16 * 60 * 1000)(Date.now()); document.dispatchEvent(ev); });
  await o4.page.waitForSelector('text=金額を隠しました');
  t('15分操作が無ければ金額を画面から消す（確かめの窓が出ていても・数字が残らない）', !/\d{2,3},\d{3}/.test(await o4.page.textContent('#p-main')) && !/\d,\d{3}/.test(await o4.page.textContent('#p-print')));
  await sud(o4.page);
  t('隠した後に確かめの窓の OK を押しても口座は消さない', !o4.routes.calls.some((c) => c.name === 'payroll_bank_put' && c.args.p_staff_id === 's-02') && !!o4.routes.db.bank['s-02']);
  await shot(o4.page, 'payroll.masked.pc', false);
  const nb = o4.routes.calls.filter((c) => c.name === 'payroll_bootstrap').length;
  await o4.page.evaluate(() => { Date.now = (() => { const f = Date.now; return () => f(); })(); });
  await o4.page.click('[data-act="unmask"]');
  await o4.page.waitForFunction(() => !/金額を隠しました/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('「金額を表示する」の後は DB に確かめ直す（読み直しがある）', o4.routes.calls.filter((c) => c.name === 'payroll_bootstrap').length > nb);
  /* 口座を全部消す（隠していない時） */
  await o4.page.click('[data-tab="profile"]');
  await o4.page.click('[data-act="bank"][data-sid="s-02"]');
  await o4.page.fill('#b-reason', '見本の退職');
  await o4.page.click('[data-act="bank-go"]');
  await sud(o4.page);
  await o4.page.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 10000 });
  const bp = o4.routes.calls.filter((c) => c.name === 'payroll_bank_put').pop();
  t('口座を全部消す: accounts=[] と理由を送り、DB から消えた', !!bp && Array.isArray(bp.args.p_accounts) && bp.args.p_accounts.length === 0 && bp.args.p_reason === '見本の退職' && !o4.routes.db.bank['s-02'], bp && bp.args);
  t('画面のエラー 0', o4.errors.length === 0, o4.errors);
  await o4.ctx.close();
  /* v4（2026-11-20）: 手で入れた有休の使用がある月を締めた控えは、数え直し（leave_uses を渡す）と一致して止まらない */
  {
    const o7 = await open({ tab: 'run', start: 'none', kintaiLeave: true });
    await waitApp(o7.page);
    const k7 = o7.routes.db.kraw[YM], r3 = k7 && k7.snapshot.rows.find((r) => r.staff_id === 's-03');
    t('材料: s-03 の締めの控えに手入力の有休 1日・480分が入っている（シフトの有休の行は無い）', !!r3 && r3.paidDays === 1 && r3.paidMin === 480 && k7.raw.leave_uses.length === 1 && !k7.raw.schedule.some((x) => x.staff_id === 's-03' && x.kind === 'paid'), r3);
    await o7.page.click('[data-act="compute"]');
    t('手入力の有休がある月でも、控えと数え直しが一致して計算できる（10人分・食い違いの知らせなし）', (await o7.page.locator('details.it').count()) === 10 && !/控えと、今の勤怠の記録が合わない人がいます/.test(await o7.page.textContent('#p-main')));
    t('数え直しは kintai_month_get の leave_uses を受け取った', o7.routes.calls.some((c) => c.name === 'kintai_month_get'));
    t('画面のエラー 0（手入力の有休）', o7.errors.length === 0, o7.errors);
    await o7.ctx.close();
  }
  /* 締めの控えと今の勤怠の記録が食い違う（review 9）: 計算・保存を止めて、食い違う人の名前を出す */
  {
    const o6 = await open({ tab: 'run', start: 'none', kintaiDrift: true });
    await waitApp(o6.page);
    await o6.page.waitForSelector('text=控えと、今の勤怠の記録が合わない人がいます', { timeout: 10000 });
    await o6.page.click('[data-act="compute"]');
    const mk = await sud(o6.page);
    t('締めの控えと今の勤怠が食い違う人がいれば計算しない（名前を出す）', /見本 二子/.test(mk) && (await o6.page.locator('details.it').count()) === 0, mk);
    await shot(o6.page, 'payroll.kintai-drift.pc', false);
    await o6.ctx.close();
  }
  /* 読んだ後に名簿から外された（42501）: 描いた物を消して覆いに倒す */
  {
    const o7 = await open({ tab: 'run', start: 'none' });
    await waitApp(o7.page);
    await o7.page.click('[data-act="compute"]');
    o7.routes.opt.deny = true;
    await o7.page.click('[data-act="save"]');
    await o7.page.waitForFunction(() => !document.getElementById('p-gate').hidden, null, { timeout: 10000 });
    t('保存の時に 42501 なら覆いに倒し、描いた金額を消す', /給与の名簿に入っていません/.test(await o7.page.textContent('#p-gate')) && await o7.page.evaluate(() => document.getElementById('p-app').hidden && !/\d{2,3},\d{3}/.test(document.getElementById('p-main').textContent)));
    await o7.ctx.close();
  }
  for (const [nm, vp, dark, tabn] of [['run.ph', { width: 390, height: 844 }, false, 'run'], ['slip.ph', { width: 390, height: 844 }, false, 'slip'], ['run.dark', { width: 1280, height: 900 }, true, 'run'], ['run.ph-dark', { width: 390, height: 844 }, true, 'run'], ['profile.ph', { width: 390, height: 844 }, false, 'profile']]) {
    const q = await open({ tab: tabn, start: 'confirmed', viewport: vp, dark });
    await waitApp(q.page);
    if (tabn === 'run') { await q.page.click('details.it[data-sid="s-09"] > summary'); await q.page.waitForSelector('details.it[data-sid="s-09"] table'); }
    const over = await q.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    t(nm + ': 画面の横はみ出し 0（表は枠の中で横に送る）', over <= 0, over);
    await shot(q.page, 'payroll.' + nm);
    t(nm + ': 画面のエラー 0', q.errors.length === 0, q.errors);
    await q.ctx.close();
  }
});

/* ── 年末調整のタブ（2026-11-23・ROOT-yearend.md の C）: 開く・freee の明細を取り込む・1人を開いて計算・コンソールのエラー 0 ── */
console.log('\n— 年末調整のタブ —');
await scene_('年末調整のタブ', async () => {
  const o = await open({ tab: 'yearend', start: 'confirmed' });
  const p = o.page;
  await waitApp(p);
  t('端末に残したタブ（yearend）で開く', await p.evaluate(() => document.querySelector('.tabs [aria-selected="true"]').getAttribute('data-tab')) === 'yearend');
  await p.waitForFunction(() => /職員ごとの累計と年末調整/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('payroll_ytd_get(p_year=2026) を読み、5つの節を出す', o.routes.calls.some((c) => c.name === 'payroll_ytd_get' && c.args.p_year === 2026)
    && await p.evaluate(() => ['freee の明細を取り込む', 'freee と比べる', '職員ごとの累計と年末調整', '精算する月分の給与へ入れる', '源泉徴収票と合計表の値'].every((x) => document.getElementById('p-main').textContent.indexOf(x) >= 0)));
  /* 架空の freee の明細（氏名で結ぶ1人＋結べない1人） */
  const csv = '﻿氏名,支給日,総支給額,課税支給額,健康保険料,厚生年金保険料,雇用保険料,所得税\r\n見本 一郎,2026/03/25,"250,000","242,000","13,000","23,790","1,375","5,130"\r\n居ない 人,2026/03/25,"100,000","100,000",0,0,0,0\r\n';
  await p.setInputFiles('#ye-files', { name: 'freee-2026-03.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await p.waitForSelector('[data-act="ye-imp-go"]', { timeout: 10000 });
  t('取り込みの下見: 結べた1回分・結べない行を見せる（まだ送らない）', /1回分を累計に入れる/.test(await p.textContent('[data-act="ye-imp-go"]')) && /職員に結べない行（1行/.test(await p.textContent('#p-main')) && !o.routes.calls.some((c) => c.name === 'payroll_ytd_put'));
  await p.click('[data-act="ye-imp-go"]');
  await p.waitForFunction(() => /給与 1・賞与 0/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  const put = o.routes.calls.find((c) => c.name === 'payroll_ytd_put');
  t('「累計に入れる」で payroll_ytd_put（source=freee・data の鍵だけ）', !!put && put.args.p_rows.length === 1 && put.args.p_rows[0].source === 'freee' && put.args.p_rows[0].staff_id === 's-01' && put.args.p_rows[0].data.income_tax === 5130, put && put.args);
  t('取り込んだ CSV・累計・年は端末に残さない（給与の鍵は payroll_tab だけ・値に氏名・金額なし・施設情報の共通の控えは除く）', await p.evaluate(() => { const ks = []; for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i)); return ks.filter((k) => /payroll|yearend|ytd/.test(k)).join() === 'payroll_tab' && localStorage.getItem('payroll_tab') === 'yearend' && !ks.filter((k) => k !== 'su_facility_json_v1').some((k) => /見本 一郎|居ない 人|5,?130|250,?000|2026/.test(localStorage.getItem(k) || '') && k !== 'sb-jhbernqawjrzqwrmqrih-auth-token'); }));
  await p.click('[data-act="ye-open"][data-sid="s-01"]');
  await p.waitForSelector('#p-dlg[open] #ye-kou');
  t('申告の窓: 紙の順の5つの欄・マイナンバーの欄は無い', await p.evaluate(() => { const tx = document.getElementById('p-dlg-b').textContent; const L = ['扶養控除等（異動）申告書', '配偶者控除等申告書', '保険料控除申告書', '住宅借入金等特別控除申告書', '前職の源泉徴収票'].map((x) => tx.indexOf(x)); return L.every((x, i) => x > 0 && (i === 0 || x > L[i - 1])) && !/個人番号/.test(tx) && !document.querySelector('#p-dlg [id*="mynum"], #p-dlg [id*="my_number"]'); }));
  await p.fill('#ye-i-life_new_general', '80000');
  await p.click('[data-act="ye-calc"]');
  await p.waitForFunction(() => /計算の結果|計算を止めました|年末調整の対象外/.test(document.getElementById('ye-res').textContent), null, { timeout: 5000 });
  t('「計算する」で内訳と過不足（または止める知らせ）を窓の中に出す', /計算の結果|計算を止めました/.test(await p.textContent('#ye-res')));
  await shot(p, 'payroll.yearend.dlg', false);
  await p.click('[data-act="ye-save"]');
  for (let i = 0; i < 50 && !o.routes.calls.some((c) => c.name === 'payroll_yearend_put'); i++) await p.waitForTimeout(100);
  const yp = o.routes.calls.find((c) => c.name === 'payroll_yearend_put');
  t('下書き保存: basis.ytd は (pay_date・kind・rev・fp) で、fp は ytd_get が返した DB の指紋をそのまま写す', !!yp && yp.args.p_basis.ytd.length === 1 && /^[0-9a-f]{8}$/.test(yp.args.p_basis.ytd[0].fp) && Object.keys(yp.args.p_basis.ytd[0]).sort().join() === 'fp,kind,pay_date,rev' && o.routes.db.yearend.length === 1, yp && yp.args.p_basis);
  await p.click('#p-dlg [data-act="dlg-close"]');
  await sud(p, 'ok', 1500);
  await shot(p, 'payroll.yearend.pc');
  t('年末調整のタブ: 画面のエラー 0', o.errors.length === 0, o.errors);
  t('年末調整のタブ: 外へ通信しない', o.outside.length === 0, o.outside);
  await o.ctx.close();
});

/* ── freee と比べる: 横持ちの賃金台帳（freee の実物の形）と説明のつく差（2026-12-05・代表者の決定「推奨どおり」）──
   今月の給与で計算した後、年末調整のタブで横持ちの CSV を読む。1回目で自社の値を表から読み、2回目は
   所得税だけ 10円ずらし・早遅手当の行を足した CSV で、画面の数え直し（whatIf）が動いたこと（「回数の手当を足した後」）を見る */
await scene_('freee と比べる（横持ちの賃金台帳・説明のつく差）', async () => {
  const o = await open({ tab: 'run', start: 'none' });
  const p = o.page;
  await waitApp(p);
  await p.click('[data-act="compute"]');
  await p.waitForSelector('details.it[data-sid="s-01"]');
  await p.click('[data-tab="yearend"]');
  await p.waitForFunction(() => /freee と比べる/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  await settle(p);
  const ITEM_ROWS = ['総支給額', '課税支給額合計', '健康保険料', '介護保険料', '子ども・子育て支援金', '厚生年金保険料', '雇用保険料', '社会保険料控除合計', '所得税', '住民税', '控除合計', '差引支給金額'];
  const wide = (vals, extra) => '﻿,2026年11月 給与,2026年11月 賞与,総合計\r\n従業員名,見本 一郎,見本 一郎,\r\n支給月日,2026/11/27,,\r\n'
    + (extra || '') + ITEM_ROWS.map((k) => k + ',' + (vals[k] == null ? 1 : vals[k]) + ',0,').join('\r\n') + '\r\n';
  await p.setInputFiles('#ye-cmpfile', { name: 'wage-ledger.csv', mimeType: 'text/csv', buffer: Buffer.from(wide({}), 'utf8') });
  await p.waitForFunction(() => /差あり|差の内訳/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('横持ちの賃金台帳を読む（見出しが読めないと断らない）', !/読めなかった見出し/.test(await p.textContent('#p-main')));
  const LBL = { '総支給': '総支給額', '課税の総支給': '課税支給額合計', '健康保険': '健康保険料', '介護保険': '介護保険料', '子ども子育て支援金': '子ども・子育て支援金', '厚生年金': '厚生年金保険料', '雇用保険': '雇用保険料', '社保等の合計': '社会保険料控除合計', '所得税': '所得税', '住民税': '住民税', '控除の合計': '控除合計', '差引の支給額': '差引支給金額' };
  if (!(await p.isChecked('#ye-cmpall'))) { await p.check('#ye-cmpall'); await settle(p); }
  const ours = await p.evaluate((LBL) => { const o = {}; document.querySelectorAll('#p-main table tr').forEach((tr) => { const td = tr.querySelectorAll('td'); if (td.length >= 5 && /見本 一郎/.test(td[0].textContent) && LBL[td[1].textContent.trim()]) o[LBL[td[1].textContent.trim()]] = Number(td[2].textContent.replace(/[^\d-]/g, '')); }); return o; }, LBL);
  t('自社の12項目の値を表から読めた', Object.keys(ours).length === 12, ours);
  const v2 = Object.assign({}, ours, { '所得税': ours['所得税'] + 10, '控除合計': ours['控除合計'] + 10, '差引支給金額': ours['差引支給金額'] - 10 });
  await p.setInputFiles('#ye-cmpfile', { name: 'wage-ledger.csv', mimeType: 'text/csv', buffer: Buffer.from(wide(v2, '早遅手当,"3,000",,"3,000"\r\n'), 'utf8') });
  await p.waitForFunction(() => /回数の手当を足した後|数え直せませんでした/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 }).catch(() => null);
  const main = await p.textContent('#p-main');
  const at = main.indexOf('差の内訳');
  t('差の内訳の節が出る・説明のつかない差 1 人', /差の内訳（説明のつく差を分けた後）/.test(main) && /説明のつかない差 1 人/.test(main), main.slice(at, at + 400));
  t('画面の数え直し（whatIf）が動いた（「回数の手当を足した後」・「数え直せませんでした」ではない）', /回数の手当を足した後/.test(main) && !/数え直せませんでした/.test(main), main.slice(at, at + 1200));
  /* 反証レビュー 2026-12-05: 日数で払う通勤手当の無い人（見本の s-01）の非課税の差は「確かめる人」（黄の帯）に出す。
     1回目は非課税の差 2,000 だけを入れた CSV で、つられた雇用保険などを数え直した後の自社の値を表から読み、
     2回目はその値にそろえた CSV で、説明のつかない差が無く非課税の差だけが残る時の帯と表を見る */
  const v3 = Object.assign({}, ours, { '総支給額': ours['総支給額'] + 2000, '差引支給金額': ours['差引支給金額'] + 2000 });
  const ntRow = (n) => '非課税支給額合計,"' + n.toLocaleString('en-US') + '",0,\r\n';
  await p.setInputFiles('#ye-cmpfile', { name: 'wage-ledger.csv', mimeType: 'text/csv', buffer: Buffer.from(wide(v3, ntRow(2000)), 'utf8') });
  await p.waitForFunction(() => /差の内訳/.test(document.getElementById('p-main').textContent) && /2,000|説明のつかない差/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 }).catch(() => null);
  await settle(p);
  const re = await p.evaluate((LBL) => { const o = {}; const cap = [...document.querySelectorAll('#p-main caption')].find((c) => c.textContent === '説明のつかない差'); if (!cap) return o; cap.closest('table').querySelectorAll('tbody tr').forEach((tr) => { const td = tr.querySelectorAll('td'); const k = LBL[td[1].textContent.trim()]; if (k) o[k] = Number(td[2].textContent.replace(/[^\d-]/g, '')); }); return o; }, LBL);
  const v4 = Object.assign({}, v3, re);
  await p.setInputFiles('#ye-cmpfile', { name: 'wage-ledger.csv', mimeType: 'text/csv', buffer: Buffer.from(wide(v4, ntRow(2000)), 'utf8') });
  await p.waitForFunction(() => /非課税の支給の差を確かめる人（/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 }).catch(() => null);
  const m4 = await p.textContent('#p-main');
  const a4 = m4.indexOf('差の内訳');
  t('日数払いの通勤手当の無い人の非課税の差は「確かめる人」の表に出る・勤怠管理Plus 由来に入れない', /非課税の支給の差を確かめる人（/.test(m4) && /非課税の支給の差を確かめる 1 人・説明のつかない差 0 人/.test(m4) && /勤怠管理Plus 由来 0 人/.test(m4), m4.slice(a4, a4 + 600));
  t('説明のつかない差が無くても非課税の差がある時は黄の帯（緑の「説明のつかない差はありません」は出さない）', await p.evaluate(() => !!document.querySelector('#p-main .band.warn') && !/✓ 説明のつかない差はありません/.test(document.getElementById('p-main').textContent)));
  /* 説明のつかない差もある時は赤の帯のまま、非課税の差の表も下に出る（12/22 の見え方） */
  const v5 = Object.assign({}, v4, { '所得税': v4['所得税'] + 10, '控除合計': v4['控除合計'] + 10, '差引支給金額': v4['差引支給金額'] - 10 });
  const o2 = Object.assign({}, v5);
  await p.setInputFiles('#ye-cmpfile', { name: 'wage-ledger.csv', mimeType: 'text/csv', buffer: Buffer.from(wide(o2, ntRow(2000)), 'utf8') });
  await p.waitForFunction(() => /説明のつかない差 1 人/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 }).catch(() => null);
  const m5 = await p.textContent('#p-main');
  t('同じ人に説明のつかない差もある時は「説明のつかない差」に入る（非課税の表で隠さない）', /説明のつかない差 1 人/.test(m5) && !/非課税の支給の差を確かめる人（/.test(m5), m5.slice(m5.indexOf('差の内訳'), m5.indexOf('差の内訳') + 600));
  /* 累計の取り込み: 種類を「給与」にして給与と賞与の列がある横持ちを読むと、賞与の列を読まなかったことを知らせる。種類を選ばなければ「給与と賞与」 */
  const mix = '﻿,2026年11月 給与,2026年12月 賞与,総合計\r\n従業員名,見本 一郎,見本 一郎,\r\n支給月日,2026/11/27,2026/12/10,\r\n総支給額,"200,000","100,000","300,000"\r\n課税支給額合計,"200,000","100,000","300,000"\r\n所得税,"4,000","2,000","6,000"\r\n控除合計,"4,000","2,000","6,000"\r\n差引支給金額,"196,000","98,000","294,000"\r\n';
  const filesTxt = async () => { const m = (await p.textContent('#p-main')).match(/読んだファイル:[^\n]*/); return m ? m[0].slice(0, 200) : ''; };
  await p.selectOption('#ye-kind', 'salary');
  await p.setInputFiles('#ye-files', { name: 'ledger-mix.csv', mimeType: 'text/csv', buffer: Buffer.from(mix, 'utf8') });
  await p.waitForFunction(() => /ledger-mix\.csv（/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 }).catch(() => null);
  t('取り込み: 種類を「給与」にすると、賞与の列を読まなかったことを数で知らせる', /ledger-mix\.csv（給与・1回・選んだ種類でない列 1 列は読んでいません/.test(await p.textContent('#p-main')), await filesTxt());
  await p.selectOption('#ye-kind', '');
  await p.setInputFiles('#ye-files', { name: 'ledger-mix2.csv', mimeType: 'text/csv', buffer: Buffer.from(mix, 'utf8') });
  await p.waitForFunction(() => /ledger-mix2\.csv（/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 }).catch(() => null);
  t('取り込み: 種類を選ばなければ給与と賞与の両方を読み「給与と賞与・2回」と出す', /ledger-mix2\.csv（給与と賞与・2回）/.test(await p.textContent('#p-main')), await filesTxt());
  t('数え直しは保存しない（下書き保存・確定の口を呼ばない）', !o.routes.calls.some((c) => /payroll_run_save|payroll_run_confirm/.test(c.name)));
  t('比べた CSV・金額を端末に残さない', await p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k === 'su_facility_json_v1' || /auth-token/.test(k)) continue; if (/見本 一郎|早遅手当/.test(localStorage.getItem(k) || '')) return false; } return true; }));
  t('freee と比べる（横持ち）: 画面のエラー 0', o.errors.length === 0, o.errors);
  t('freee と比べる（横持ち）: 外へ通信しない', o.outside.length === 0, o.outside);
  await o.ctx.close();
});

/* ── 年末調整の精算（今月の給与のタブ）: 確定した人の過不足を「年末調整の精算を入れる」で入れ、確定の前の確かめ（payroll_yearend_check）を通す・合わなければ止める ── */
console.log('\n— 年末調整の精算（今月の給与） —');
await scene_('年末調整の精算（精算を入れて確定する）', async () => {
  /* 架空の年末調整の確定（精算する月分を表示中の 2026-11 にした見本・還付 1,200 円） */
  const seed = (db) => { db.yearend = [{ year: 2026, staff_id: 's-01', decl: { kou: true }, result: { eligible: true, balance: -1200, balance_settle: -1200, warnings: [] }, basis: { ytd: [], items: [] }, status: 'final', settle_ym: YM, rev: 2, finalized_at: '2026-11-20T09:00:00+09:00' }]; };   /* 開く前に入れる（開いた後に入れると最初の読み込みとの順が揃わない・2026-11-27） */
  const o = await open({ tab: 'yearend', start: 'none', seed });
  const p = o.page;
  await waitApp(p);
  await p.waitForFunction(() => /職員ごとの累計と年末調整/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  await p.click('[data-tab="run"]');
  await p.waitForSelector('[data-act="ye-settle"]', { timeout: 10000 });
  t('今月の給与: 精算がまだ入っていない人を知らせ「年末調整の精算を入れる」を出す', /まだこの月分に入っていない/.test(await p.textContent('#p-main')));
  await p.click('[data-act="ye-settle"]');
  await p.waitForFunction(() => /年末調整の精算（1 人）はこの月分に入っています/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  await p.click('[data-act="ye-settle"]');   /* 二度押し */
  await p.click('details.it[data-sid="s-01"] > summary');
  await p.waitForSelector('details.it[data-sid="s-01"] table');
  const adjN = await p.evaluate(() => (document.querySelector('details.it[data-sid="s-01"]').textContent.match(/所得税の精算：年末調整の精算/g) || []).length);
  t('「その月だけの調整」に所得税の精算が1行だけ入る（二度押しで増えない）・額は還付の −1,200', adjN === 1 && /所得税の精算：年末調整の精算 −1,200/.test(await p.textContent('details.it[data-sid="s-01"]')), adjN);
  await p.click('[data-act="save"]');
  await settle(p);
  await p.click('[data-act="confirm"]');
  await p.waitForSelector('#p-dlg[open] [data-act="confirm-go"]');
  if (await p.$('#c-ack')) await p.check('#c-ack');
  o.routes.calls.length = 0;
  await p.click('[data-act="confirm-go"]');
  await p.waitForFunction(() => /確定済み/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 });
  const iChk = o.routes.calls.findIndex((c) => c.name === 'payroll_yearend_check'), iConf = o.routes.calls.findIndex((c) => c.name === 'payroll_run_confirm');
  t('確定は payroll_yearend_check(p_year) で合っていると確かめてから payroll_run_confirm', iChk >= 0 && iConf > iChk && o.routes.calls[iChk].args.p_year === 2026, o.routes.calls.map((c) => c.name));
  t('精算: 画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});
await scene_('年末調整の精算（精算が入っていない時は確定しない）', async () => {
  const seed = (db) => { db.yearend = [{ year: 2026, staff_id: 's-01', decl: { kou: true }, result: { eligible: true, balance: -1200, balance_settle: -1200, warnings: [] }, basis: { ytd: [], items: [] }, status: 'final', settle_ym: YM, rev: 2, finalized_at: null }]; };   /* 開く前に入れる（開いた後に入れると最初の読み込みとの順が揃わない・2026-11-27） */
  const o = await open({ tab: 'yearend', start: 'none', seed });
  const p = o.page;
  await waitApp(p);
  await p.waitForFunction(() => /職員ごとの累計と年末調整/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  await p.click('[data-tab="run"]');
  await p.waitForSelector('[data-act="ye-settle"]', { timeout: 10000 });
  await settle(p);   /* 締めた勤怠の確かめ（kintai_month_get）の答えと描き直しを待ってから押す（確かめの間に押すと「少し待って」の窓が出る・2026-11-27） */
  await p.click('[data-act="compute"]');   /* 精算を入れずに計算して保存する */
  await p.click('[data-act="save"]');
  await settle(p);
  await p.click('[data-act="confirm"]');
  await p.waitForSelector('#p-dlg[open] [data-act="confirm-go"]');
  if (await p.$('#c-ack')) await p.check('#c-ack');
  await p.click('[data-act="confirm-go"]');
  await p.waitForFunction(() => /確定していません。年末調整の精算の額/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 });
  t('精算が入っていない時は確定しない（payroll_run_confirm を呼ばない）', !o.routes.calls.some((c) => c.name === 'payroll_run_confirm') && (o.routes.db.runs[YM] || {}).status === 'draft');
  t('止めた時: 画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});
/* 反証レビュー（2026-11-23）: 年末調整の確定の後に精算する月分の明細が変わった（stale）は、今月の給与のタブで知らせ、確定を止める */
await scene_('年末調整の精算（確定の後に明細が変わった stale）', async () => {
  const seed = (db) => { db.yearend = [{ year: 2026, staff_id: 's-01', decl: { kou: true }, result: { eligible: true, balance: 0, balance_settle: 0, warnings: [] }, basis: { ytd: [], items: [{ ym: YM, rev: 1, gross: 1, taxable: 1, si: 1, tax: 1 }] }, status: 'final', settle_ym: YM, rev: 2, finalized_at: null },
    { year: 2026, staff_id: 's-02', decl: { kou: true }, result: {}, basis: { ytd: [], items: [] }, status: 'draft', settle_ym: YM, rev: 1, finalized_at: null }]; };   /* 開く前に入れる（開いた後に入れると最初の読み込みとの順が揃わない・2026-11-27） */
  const o = await open({ tab: 'run', start: 'none', seed });
  const p = o.page;
  await waitApp(p);
  await p.waitForFunction(() => /年末調整を確定した後に、この月分の明細が変わりました/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('stale: 今月の給与のタブに「確定した後に明細が変わった」を出す（年末調整のタブを開かなくても）・下書きの人は止めない知らせ', /見本 一郎/.test(await p.textContent('#p-main')) && /年末調整の知らせ（確定は止めません）: 見本 二子（年末調整がまだ下書き）/.test(await p.textContent('#p-main')));
  await settle(p);   /* 同上（締めた勤怠の確かめの答えを待つ・2026-11-27） */
  await p.click('[data-act="compute"]');
  await p.click('[data-act="save"]');
  await settle(p);
  await p.click('[data-act="confirm"]');
  await p.waitForSelector('#p-dlg[open] [data-act="confirm-go"]');
  if (await p.$('#c-ack')) await p.check('#c-ack');
  await p.click('[data-act="confirm-go"]');
  await p.waitForFunction(() => /確定していません。年末調整を確定した後に/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 });
  t('stale: 確定しない（payroll_run_confirm も読み直しも呼ばない）', !o.routes.calls.some((c) => c.name === 'payroll_run_confirm') && (o.routes.db.runs[YM] || {}).status === 'draft');
  t('stale: 画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});
/* 源泉徴収票の印刷は payroll_yearend_log が通ってから */
await scene_('源泉徴収票の印刷', async () => {
  const seed = (db) => { db.yearend = [{ year: 2026, staff_id: 's-01', decl: { kou: true }, result: { eligible: false, reasons: ['not_kou'], balance: null, balance_settle: 0, warnings: [], lines: null }, basis: { ytd: [], items: [] }, status: 'final', settle_ym: '2026-12', rev: 2, finalized_at: '2026-11-20T09:00:00+09:00' }]; };   /* 開く前に入れる（開いた後に入れると最初の読み込みとの順が揃わない・2026-11-27） */
  const o = await open({ tab: 'yearend', start: 'confirmed', seed });
  const p = o.page;
  await waitApp(p);
  await p.waitForSelector('[data-act="ye-print"][data-k="all"]:not([disabled])', { timeout: 10000 });
  await p.evaluate(() => { window.print = function () {}; });
  await p.click('[data-act="ye-print"][data-k="all"]');
  await p.waitForFunction(() => document.body.classList.contains('su-printing') || /記録に残せなかった/.test(document.body.textContent), null, { timeout: 10000 }).catch(() => {});
  const lg = o.routes.calls.find((c) => c.name === 'payroll_yearend_log');
  t('源泉徴収票の印刷: payroll_yearend_log(withholding_slip・1人) が通ってから紙を作る', !!lg && lg.args.p_kind === 'withholding_slip' && lg.args.p_count === 1 && o.routes.db.log.includes('yearend:withholding_slip'), lg && lg.args);
  t('源泉徴収票の印刷: 画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});
/* 年末調整のタブの iPhone 幅・暗い表示（横はみ出し 0・エラー 0） */
await scene_('年末調整のタブの iPhone 幅・暗い表示', async () => {
for (const [nm, vp, dark] of [['yearend.ph', { width: 390, height: 844 }, false], ['yearend.dark', { width: 1280, height: 900 }, true], ['yearend.ph-dark', { width: 390, height: 844 }, true]]) {
  const q = await open({ tab: 'yearend', start: 'confirmed', viewport: vp, dark });
  await waitApp(q.page);
  await q.page.waitForFunction(() => /職員ごとの累計と年末調整/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  const over = await q.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  t(nm + ': 画面の横はみ出し 0（表は枠の中で横に送る）', over <= 0, over);
  await shot(q.page, 'payroll.' + nm);
  t(nm + ': 画面のエラー 0', q.errors.length === 0, q.errors);
  await q.ctx.close();
}
});

/* ── ファイルを選ぶ窓を開いている間に描き直されても、選んだファイルが届く（2026-11-27）: 職員の給与設定・年末調整の取り込みと比べる ── */
console.log('\n— ファイルを選ぶ窓を開いている間の描き直し —');
await scene_('ファイルを選ぶ窓を開いている間の描き直し（職員の給与設定・年末調整）', async () => {
  const csvF = '従業員番号,氏名,給与形態,基本給\r\nF-1,見本 一郎,月給,245000\r\n';
  const o = await open({ tab: 'profile', start: 'confirmed' });
  const p = o.page;
  await waitApp(p); await settle(p);
  await pickAcross(p, '#i-file', { name: 'freee.csv', mimeType: 'text/csv', buffer: Buffer.from(csvF, 'utf8') }, () => p.click('#p-reload'));
  t('職員の給与設定（#i-file）: 窓を開いている間に読み直しても、選んだ CSV の取り込みの表が出る', await seen(p, () => !!document.querySelector('[data-act="imp-go"]')));
  t('職員の給与設定: 選んだ後は欄が空（前のファイルの名前を残さない）・欄は1つだけ', await p.inputValue('#i-file') === '' && await p.evaluate(() => document.querySelectorAll('#i-file').length === 1));
  if (await p.$('[data-act="imp-cancel"]')) { await p.click('[data-act="imp-cancel"]'); await settle(p); }   /* 表が出なかった時（直す前の画面）も後の欄を確かめる */
  t('職員の給与設定: やめると取り込みの表が消える', !(await p.$('[data-act="imp-go"]')));
  /* 年末調整のタブ: 累計の取り込み（#ye-files・いくつでも）と freee と比べる（#ye-cmpfile） */
  await p.click('[data-tab="yearend"]');
  await p.waitForFunction(() => /職員ごとの累計と年末調整/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  await settle(p);
  t('年末調整: 累計の取り込みの欄は「いくつでも」選べる・CSV だけ', await p.evaluate(() => { const f = document.getElementById('ye-files'); return f.multiple && f.accept === '.csv,text/csv' && document.querySelector('label[for="ye-files"]').textContent === 'CSV のファイル'; }));
  const csvY = '\ufeff氏名,支給日,総支給額,課税支給額,健康保険料,厚生年金保険料,雇用保険料,所得税\r\n見本 一郎,2026/03/25,"250,000","242,000","13,000","23,790","1,375","5,130"\r\n';
  await pickAcross(p, '#ye-files', [{ name: 'freee-2026-03.csv', mimeType: 'text/csv', buffer: Buffer.from(csvY, 'utf8') }], () => p.click('#p-reload'));
  t('年末調整の累計の取り込み（#ye-files）: 窓を開いている間に読み直しても、選んだ CSV の下見が出る', await seen(p, () => !!document.querySelector('[data-act="ye-imp-go"]')));
  await pickAcross(p, '#ye-cmpfile', { name: 'other.csv', mimeType: 'text/csv', buffer: Buffer.from('あ,い\r\n1,2\r\n', 'utf8') }, () => p.click('#p-reload'));
  t('年末調整の freee と比べる（#ye-cmpfile）: 窓を開いている間に読み直しても、選んだ CSV を読む（見出しの読めない CSV の知らせが出る）', await seen(p, () => /読めなかった見出し/.test(document.getElementById('p-main').textContent)));
  t('年末調整: 選んだ後は2つの欄とも空', await p.inputValue('#ye-files') === '' && await p.inputValue('#ye-cmpfile') === '');
  /* 欄の無いタブにいる間に届いた選びは使わない（タブを変えた時の今の捨て方のまま） */
  await p.click('[data-tab="profile"]'); await settle(p);
  const [ch] = await Promise.all([p.waitForEvent('filechooser', { timeout: 10000 }), p.click('#i-file')]);
  await p.click('[data-tab="run"]'); await settle(p);
  await ch.setFiles({ name: 'freee.csv', mimeType: 'text/csv', buffer: Buffer.from(csvF, 'utf8') });
  await p.click('[data-tab="profile"]'); await settle(p);
  t('欄の無いタブ（今月の給与）にいる間に選んだファイルは使わない（職員の給与設定へ戻っても取り込みの表は出ない・欄は空）', !(await p.$('[data-act="imp-go"]')) && await p.inputValue('#i-file') === '');
  t('画面に出ていない欄は隠れた置き場にある（今の画面の欄のほかは見えない）', await p.evaluate(() => [...document.querySelectorAll('input[type=file]')].every((f) => f.closest('#p-main') || (f.closest('[hidden]') && f.getClientRects().length === 0))));
  await p.emulateMedia({ media: 'print' });
  t('ファイルの欄は紙に出ない（画面だけ）', await p.evaluate(() => [...document.querySelectorAll('input[type=file]')].every((f) => f.getClientRects().length === 0)));
  await p.emulateMedia({ media: 'screen' });
  t('ファイルを選ぶ窓の場面: 画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});

/* ── 職員の項目を選んで書き出す（2026-11-28） ── */
console.log('\n— 職員の項目を選んで書き出す —');
await scene_('職員の項目を選んで書き出す（CSV）', async () => {
  const o = await open({ tab: 'profile', start: 'confirmed' });
  const p = o.page;
  await waitApp(p); await settle(p);
  await p.click('[data-act="empcsv"]');
  await p.waitForSelector('#p-dlg[open] input[data-empcol]', { timeout: 10000 });
  const first = await p.evaluate(() => [...document.querySelectorAll('#p-dlg input[data-empcol]')].filter((e) => e.checked).map((e) => e.getAttribute('data-empcol')));
  t('窓: 初めは 社員番号・氏名・給与形態・基本給・標準報酬2つに✔︎', JSON.stringify(first) === JSON.stringify(['code', 'name', 'pay_type', 'base', 'health_std', 'pension_std']), first);
  t('窓: 口座の項目は無い', !(await p.evaluate(() => /口座/.test([...document.querySelectorAll('#p-dlg label')].map((l) => l.textContent).join('')))));
  await p.click('#p-dlg [data-act="empcsv-none"]');
  await p.click('#p-dlg [data-act="empcsv-go"]');
  t('何も選ばずに押すと窓の中に「1つ以上選んで」・窓は開いたまま', await p.isVisible('#empcsv-msg') && /1つ以上選んでください/.test(await p.textContent('#empcsv-msg')) && await p.evaluate(() => document.getElementById('p-dlg').open));
  const logs0 = o.routes.db.audit.filter((a) => a.action === 'export_csv').length;
  await p.check('#p-dlg input[data-empcol="name"]');
  await p.check('#p-dlg input[data-empcol="commute"]');
  await p.check('#p-dlg input[data-empcol="al:qual"]');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#p-dlg [data-act="empcsv-go"]')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').replace(/^﻿/, '');
  t('CSV の名前 payroll-staff-<月分>.csv', /^payroll-staff-\d{4}-\d{2}\.csv$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  t('CSV: 選んだ3列が画面の並び（氏名・手当・通勤）・見本 一郎の行', csv.split('\r\n')[0] === '氏名,手当：資格手当,通勤手当（月）' && /見本 一郎,10000,8000/.test(csv), csv.slice(0, 200));
  t('書き出したことを記録（export_csv が1件増える）', o.routes.db.audit.filter((a) => a.action === 'export_csv').length === logs0 + 1, o.routes.db.audit.slice(-3));
  t('窓は閉じる', !(await p.evaluate(() => document.getElementById('p-dlg').open)));
  await p.click('[data-act="empcsv"]');
  await p.waitForSelector('#p-dlg[open] input[data-empcol]', { timeout: 10000 });
  const again = await p.evaluate(() => [...document.querySelectorAll('#p-dlg input[data-empcol]')].filter((e) => e.checked).map((e) => e.getAttribute('data-empcol')));
  t('もう一度開くと前に選んだ項目のまま（この画面の中だけ）', JSON.stringify(again) === JSON.stringify(['name', 'al:qual', 'commute']), again);
  t('選んだ項目は端末に残さない（localStorage に empcol の鍵なし）', await p.evaluate(() => !Object.keys(localStorage).some((k) => /empcol|emp_sel/i.test(k))));
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});

/* ── 賞与のまとめて入れると1人だけ計算し直す（2026-11-28） ── */
console.log('\n— 賞与のまとめて入れる・1人だけ計算し直す —');
await scene_('賞与のまとめて入れる・1人だけ計算し直す', async () => {
  const o = await open({ tab: 'bonus', start: 'confirmed', bonus: true, retiredStaff: true });   /* 退職済みの見本 十二がいる回 */
  const p = o.page;
  await p.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
  await p.click('[data-act="b-new"]');
  await p.fill('#bn-date', '2026-12-24');
  await p.fill('#bn-title', '見本の冬の賞与');
  await p.click('[data-act="b-new-go"]');
  await p.waitForSelector('[data-act="b-bulk"]', { timeout: 10000 });
  const amt = (sid) => p.inputValue('[data-bk="amt"][data-bsid="' + sid + '"]');
  const toastTxt = () => p.textContent('#p-toast');
  await p.fill('[data-bk="amt"][data-bsid="s-01"]', '300000');
  await p.selectOption('#b-bulk-mode', 'flat');
  await p.fill('#b-bulk-v', '100000');
  await p.click('[data-act="b-bulk"]');
  await p.waitForFunction(() => /人に入れました/.test(document.getElementById('p-toast').textContent), null, { timeout: 5000 });
  t('同じ額: 空の人に 100000・入っていた見本 一郎は 300000 のまま', await amt('s-02') === '100000' && await amt('s-01') === '300000', [await amt('s-01'), await amt('s-02')]);
  t('同じ額: 知らせに「入っていた 1人はそのまま」', /入っていた 1人はそのまま/.test(await toastTxt()), await toastTxt());
  t('同じ額: 退職済みの見本 十二・支給日より前に退職した見本 五郎（回の対象でない）には入れない・知らせに人数', await amt('s-12') === '' && await amt('s-05') === '' && /退職した・在籍でない 2人には入れていません/.test(await toastTxt()), [await amt('s-12'), await toastTxt()]);
  await p.selectOption('#b-bulk-mode', 'mult');
  await p.fill('#b-bulk-v', '1.5');
  await p.check('#b-bulk-over');
  await p.click('[data-act="b-bulk"]');
  await p.waitForFunction(() => /月給でない/.test(document.getElementById('p-toast').textContent), null, { timeout: 5000 });
  t('倍率: 書き換えの印で見本 一郎（月給 240,000）は 360000・時給の見本 二子は 100000 のまま', await amt('s-01') === '360000' && await amt('s-02') === '100000', [await amt('s-01'), await amt('s-02')]);
  await p.fill('#b-bulk-v', 'abc');
  await p.click('[data-act="b-bulk"]');
  const mAbc = await sud(p);   /* 窓の答えはこのファイルの sud（開いてから 400ms 待って押す・閉じるまで待つ） */
  t('倍率の形が違うと知らせて入れない', /倍率は 0 より大きく 20 までの数/.test(mAbc), mAbc);
  await p.selectOption('#b-bulk-mode', 'clear');
  await p.click('[data-act="b-bulk"]');
  const mClr = await sud(p);
  t('空にする前に確かめる（人数つき）', /人の賞与額を空にしますか/.test(mClr), mClr);
  await p.waitForFunction(() => { const e = document.querySelector('[data-bk="amt"][data-bsid="s-02"]'); return e && e.value === ''; }, null, { timeout: 5000 }).catch(() => {});
  t('空にする: 確かめた後に表示中の人の賞与額を空にする', await amt('s-01') === '' && await amt('s-02') === '');
  t('空にする: 知らせは「空にしました」', /人の賞与額を空にしました/.test(await toastTxt()), await toastTxt());
  t('まとめて入れても保存しない（保存の呼び出し0）', !o.routes.calls.some((c) => c.name === 'payroll_bonus_save'));
  /* 1人だけ計算し直す */
  await p.fill('[data-bk="amt"][data-bsid="s-01"]', '300000');
  await p.fill('[data-bk="amt"][data-bsid="s-03"]', '200000');
  await p.click('[data-act="b-compute"]');
  await p.waitForSelector('details.bit');
  const gross = (nm) => p.evaluate((n) => { const d = [...document.querySelectorAll('details.bit')].find((x) => x.textContent.includes(n)); return d ? d.textContent.replace(/\s+/g, ' ') : ''; }, nm);
  const g3 = await gross('見本 三郎');
  await p.fill('[data-bk="amt"][data-bsid="s-03"]', '250000');
  await p.fill('[data-bk="amt"][data-bsid="s-01"]', '310000');
  await p.click('[data-act="b-one"][data-bsid="s-01"]');
  await p.waitForFunction(() => /見本 一郎 さんを計算し直しました/.test(document.getElementById('p-toast').textContent), null, { timeout: 5000 });
  t('1人だけ: 見本 一郎の結果が 310,000 になる・ほかの人（見本 三郎）の結果は前のまま', /310,000/.test(await gross('見本 一郎')) && await gross('見本 三郎') === g3, [await gross('見本 一郎'), (await gross('見本 三郎')).slice(0, 80)]);
  t('1人だけ: 結果の人数は2人のまま', (await p.locator('details.bit').count()) === 2);
  await p.fill('[data-bk="amt"][data-bsid="s-01"]', '');
  await p.click('[data-act="b-one"][data-bsid="s-01"]');
  await p.waitForFunction(() => /結果から外しました/.test(document.getElementById('p-toast').textContent), null, { timeout: 5000 });
  t('1人だけ: 賞与額を空にして押すと、その人を結果から外す', (await p.locator('details.bit').count()) === 1);
  t('賞与のまとめて入れる・1人だけ: 画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});

/* ── 7. 賞与のタブ（統合 0121・2026-11-23）── */
/* 賞与額が空の欄に 0 を入れる・前月の給与の欄を全員「前月の給与なし」にする（代表者の答え 2026-11-23「誰も外さない」で、空の人がいると確定できないため） */
const fillZero = async (pg, skip = []) => { const ids = await pg.evaluate((sk) => [...document.querySelectorAll('[data-bk="amt"]')].filter((e) => !e.value && !sk.includes(e.getAttribute('data-bsid'))).map((e) => e.id), skip); for (const id of ids) await pg.fill('#' + id, '0'); return ids.length; };
const allNone = async (pg) => { const sids = await pg.evaluate(() => [...document.querySelectorAll('[data-bk="pm"]')].map((e) => e.getAttribute('data-bsid'))); for (const x of sids) await pg.selectOption('[data-bk="pm"][data-bsid="' + x + '"]', 'none'); return sids.length; };
console.log('\n— 7. 賞与のタブ —');
await scene_('7. 賞与のタブ', async () => {
  /* 関数の無い DB（0121 の前）: 「まだ使えません」だけ出して何もしない */
  const o0 = await open({ tab: 'bonus', start: 'confirmed', noBonusDb: true });
  await o0.page.waitForSelector('text=賞与はまだ使えません（データベースの準備中）', { timeout: 15000 });
  t('関数の無い DB では「賞与はまだ使えません（データベースの準備中）」だけ出し、ボタンを出さない', (await o0.page.locator('[data-act^="b-"]').count()) === 0);
  t('関数の無い DB で呼んだのは一覧の読み込みだけ', o0.routes.calls.filter((c) => /^payroll_bonus_/.test(c.name)).every((c) => c.name === 'payroll_bonus_bootstrap'));
  t('関数の無い DB: 画面のエラー 0', o0.errors.length === 0, o0.errors);
  await o0.ctx.close();

  /* 11月分の給与を確定した DB（前月の給与は自社の確定した明細）・全銀のスイッチ入 */
  const o = await open({ tab: 'bonus', start: 'confirmed', bonus: true, zengin: true, retiredStaff: true });   /* 退職済みの見本 十二（給与の設定あり・在籍でない）を足した場面 */
  const p = o.page;
  await p.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
  t('賞与のタブで開く（端末に残したタブ）・回はまだ無い', await p.evaluate(() => document.querySelector('.tabs [aria-selected="true"]').getAttribute('data-tab')) === 'bonus' && /賞与の回はまだありません/.test(await p.textContent('#p-main')));
  await shot(p, 'payroll.bonus-list.pc');
  await p.click('[data-act="b-new"]');
  await p.fill('#bn-date', '2026-12-24');
  await p.fill('#bn-title', '見本の冬の賞与');
  await p.click('[data-act="b-new-go"]');
  await p.waitForSelector('[data-act="b-compute"]', { timeout: 10000 });
  t('新しい賞与を作ると回の画面が開く（支給日・題。2026-11-28 から題と「支払日」を分けて出す）', /見本の冬の賞与/.test(await p.textContent('#p-main .pl-bhd h2')) && /支払日\s*2026年12月24日/.test(await p.textContent('#p-main .pl-bhd')) && o.routes.calls.some((c) => c.name === 'payroll_bonus_create' && c.args.p_pay_date === '2026-12-24'));
  t('職員の一覧にいて在籍なのに給与の設定が無い人（s-11）を回の画面の上で知らせる（確定は止めない）', /給与の設定が無いので賞与の一覧に出ていない職員: 見本 十一（賞与の対象なら職員の給与の設定を先に入れてください）/.test(await p.textContent('#p-main')), (await p.textContent('#p-main')).slice(0, 300));
  t('前月の給与は11月分の確定した明細から読む（入れる欄を出さない）', /給与の記録/.test(await p.textContent('#p-main')) && (await p.locator('[data-bk="pm"]:not([data-bsid="s-12"])').count()) === 0);
  const idx = async (sid) => p.evaluate((s) => { const e = document.querySelector('[data-bk="amt"][data-bsid="' + s + '"]'); return e ? e.id : null; }, sid);
  await p.fill('#' + await idx('s-01'), '300000');
  await p.fill('#' + await idx('s-03'), '200000');
  await p.fill('#' + await idx('s-08'), '100000');
  /* 回の設定: 他所で払った標準賞与額（千円の倍数でないと断る） */
  await p.click('details.cd > summary');
  await p.fill('#' + await p.evaluate(() => document.querySelector('[data-bk="fy"][data-bsid="s-01"]').id), '301500');
  await p.click('[data-act="b-cfg-save"]');
  const mCfg = await sud(p);
  t('他所で払った標準賞与額は千円の倍数でないと保存しない', /千円の倍数/.test(mCfg), mCfg);
  await p.fill('#' + await p.evaluate(() => document.querySelector('[data-bk="fy"][data-bsid="s-01"]').id), '301000');
  await p.click('[data-act="b-cfg-save"]');
  await p.waitForFunction(() => /回の設定を保存しました/.test(document.getElementById('p-toast').textContent), null, { timeout: 10000 });
  t('回の設定は config_put（fy_prior_std・算定期間）で保存した', o.routes.calls.some((c) => c.name === 'payroll_bonus_config_put' && c.args.p_config.fy_prior_std['s-01'] === 301000 && c.args.p_config.bonus_period_months === 6));
  await settle(p);
  t('回の設定を保存しても、入れた賞与額は残る', await p.inputValue('#' + await idx('s-01')) === '300000');
  await p.click('[data-act="b-compute"]');
  await p.waitForSelector('details.bit');
  t('計算すると賞与額を入れた3人の結果が出る', (await p.locator('details.bit').count()) === 3);
  t('下書き保存の前は確定を押せない', await p.isDisabled('[data-act="b-confirm"]'));
  await shot(p, 'payroll.bonus-run.pc');
  /* 賞与額が空の人がいれば、下書き保存はできるが確定できない（代表者の答え 2026-11-23「誰も外さない」） */
  await p.click('[data-act="b-save"]');
  /* ★空の止めの対象を在籍・支給日より前に退職していない人に絞った（反証レビュー 2026-11-23）ので、11月10日に退職した見本 五郎も外れ、空の人は7人から6人になった（期待を改めた） */
  await p.waitForSelector('text=賞与額が空の人がいます（6人）', { timeout: 10000 });
  t('賞与額が空の人がいれば下書き保存はでき、確定は押せない（「払わない人は 0 を入れてください」）', await p.isDisabled('[data-act="b-confirm"]') && /払わない人は 0 を入れてください/.test(await p.textContent('#p-main')) && o.routes.calls.filter((c) => c.name === 'payroll_bonus_save').length === 1);
  t('空の人がいる時の確定の止めは「見本 二子」など名前で出す', /賞与額が空の人がいます（6人）：見本 二子、/.test(await p.textContent('#p-main')));
  t('給与の設定があって退職済みの人（見本 十二）は一覧に出るが、空の止めに数えない', (await p.locator('[data-bk="amt"][data-bsid="s-12"]').count()) === 1 && !/見本 十二/.test((await p.textContent('#p-main')).split('賞与額が空の人がいます')[1].split('払わない人は')[0]));
  await fillZero(p, ['s-12']);   /* 退職済みの人は空のまま */
  await p.click('[data-act="b-save"]');
  await p.waitForFunction(() => { const b = document.querySelector('[data-act="b-confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  t('空の人に 0 を入れて保存すると確定を押せる・読み直しても 0 と出る', await p.inputValue('[data-bk="amt"][data-bsid="s-02"]') === '0');
  const sv = o.routes.calls.filter((c) => c.name === 'payroll_bonus_save').pop();
  /* ★0 の人も明細にする決まり（2026-11-23）で、保存する明細は3人から10人（0 の7人を含む）に変わったので期待を改めた */
  t('0 の人は総支給0・控除0・差引0 の明細で保存する', !!sv && sv.args.p_items.filter((x) => x.item.gross === 0).every((x) => x.item.deduct === 0 && x.item.net === 0) && sv.args.p_items.filter((x) => x.item.gross === 0).length === 7);
  t('下書き保存は 0121 の形（許された鍵だけ・指紋は bootstrap の文字・前月の給与の出どころ ok）', !!sv && typeof sv.args.p_fingerprint === 'string' && sv.args.p_items.length === 10
    && sv.args.p_items.every((x) => Object.keys(x).sort().join() === 'item,prev_manual,staff_id' && x.item.prev_kind === 'ok' && !('raw' in x.item.std) && !('T' in x.item) && x.item.warns.every((w) => !('stop' in w))));
  await p.click('[data-act="b-confirm"]');
  const dlg = await p.textContent('#p-dlg');
  /* ★0 の人も明細にしたので、確定の窓の人数は3人から10人に変わった（期待を改めた） */
  t('確定の窓に人数・総額・支給日', /10 人/.test(dlg) && /差引の合計/.test(dlg) && /2026年12月24日/.test(dlg), dlg.slice(0, 300));
  if (await p.locator('#bc-ack').count()) await p.check('#bc-ack');
  await p.click('[data-act="b-confirm-go"]');
  await p.waitForFunction(() => /確定済み/.test(document.getElementById('p-main').textContent) && document.querySelector('[data-act="b-print-all"]'), null, { timeout: 10000 });
  t('確定すると確定済みになり、計算するのボタンが消える', (await p.locator('[data-act="b-compute"]').count()) === 0 && Object.values(o.routes.db.bonus.runs)[0].status === 'confirmed');
  t('確定を押した時に読み直してから確定した（bootstrap → confirm）', (() => { const n = o.routes.calls.map((c) => c.name); const i = n.lastIndexOf('payroll_bonus_confirm'); return i > 0 && n.slice(0, i).lastIndexOf('payroll_bonus_bootstrap') > n.lastIndexOf('payroll_bonus_save'); })());
  /* ── 確定した賞与を年末調整の累計へ（統合 0124・2026-11-23）── */
  await p.waitForFunction(() => /年末調整の累計に入れました/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  const bid0 = Object.keys(o.routes.db.bonus.items)[0], paid = o.routes.db.bonus.items[bid0].filter((i) => i.gross > 0);
  const yput = o.routes.calls.filter((c) => c.name === 'payroll_ytd_put').pop();
  t('確定すると、総支給が0より大きい人だけを累計へ（source=app・kind=bonus・支給日・版0・社保の和は social・所得税は tax）', !!yput && yput.args.p_year === 2026 && yput.args.p_rows.length === paid.length
    && yput.args.p_rows.every((r) => { const i = paid.find((x) => x.staff_id === r.staff_id); const d = r.data; return i && r.source === 'app' && r.kind === 'bonus' && r.pay_date === '2026-12-24' && r.rev === 0
      && d.gross === i.gross && d.income_tax === i.tax && d.si_health + d.si_care + d.si_support + d.si_pension + d.si_emp + d.si_other === i.social && d.resident_tax === 0
      && d.taxable === (Number.isInteger(i.item.taxable) ? i.item.taxable : i.gross) && d.nontax === d.gross - d.taxable; }), yput && yput.args.p_rows.map((r) => r.staff_id));
  t('モック（0124 の照合の写し）に通り、「足した N 人」と出る', new RegExp('足した ' + paid.length + ' 人・置き換えた 0 人').test(await p.textContent('#p-main')));
  const nPut = o.routes.calls.filter((c) => c.name === 'payroll_ytd_put').length;
  await p.click('[data-act="b-ytd-put"]');
  await p.waitForFunction(() => /もう入っています/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('もう一度押しても、同じ値が入っていれば送らない（版を上げない）', o.routes.calls.filter((c) => c.name === 'payroll_ytd_put').length === nPut);
  /* 確定した回を開き直すと、累計に入っているかを読んで確かめる（送らない） */
  await p.click('#p-reload'); await settle(p);
  await p.waitForFunction(() => /年末調整の累計には、この賞与が入っています/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('確定した回を開き直すと累計を確かめて「入っています」（送らない）', o.routes.calls.filter((c) => c.name === 'payroll_ytd_put').length === nPut);
  /* 累計の行を1つ消した DB で開き直すと「まだ入っていない人」を知らせる */
  const gone = o.routes.db.ytd.splice(o.routes.db.ytd.findIndex((x) => x.staff_id === paid[0].staff_id && x.kind === 'bonus'), 1)[0];
  await p.click('#p-reload'); await settle(p);
  await p.waitForFunction(() => /まだ入っていない人（値の違う人を含む）が 1 人います/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('確定の後に累計から抜けた人がいれば、開いた時に知らせる（送らない）', o.routes.calls.filter((c) => c.name === 'payroll_ytd_put').length === nPut);
  o.routes.db.ytd.push(gone);
  /* 確定し直して支給が無くなった（0円の）人の app の行が累計に残っていれば、賞与のタブから消せる（理由つき） */
  const zero = o.routes.db.bonus.items[bid0].find((i) => i.gross === 0);
  o.routes.db.ytd.push({ year: 2026, staff_id: zero.staff_id, pay_date: '2026-12-24', kind: 'bonus', source: 'app', data: { gross: 1000 }, rev: 1, src_fp: '' });
  await p.click('#p-reload'); await settle(p);
  await p.waitForSelector('[data-act="b-ytd-del"]', { timeout: 10000 });
  t('累計に前の確定の行が残る人を名前つきで出し、消すボタンを出す', /前の確定の行が残っている人/.test(await p.textContent('#p-main')) && /累計の残っている行を消す（1 人）/.test(await p.textContent('[data-act="b-ytd-del"]')));
  await p.click('[data-act="b-ytd-del"]');
  await p.waitForSelector('dialog[open]', { timeout: 5000 }); await p.waitForTimeout(500);
  await p.locator('dialog[open] button', { hasText: 'OK' }).click();
  await p.waitForFunction(() => /年末調整の累計には、この賞与が入っています/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  const del = o.routes.calls.filter((c) => c.name === 'payroll_ytd_delete').pop();
  t('消すと payroll_ytd_delete（その人・支給日・賞与・版・理由）で消え、確かめ直して「入っています」', !!del && del.args.p_staff_id === zero.staff_id && del.args.p_kind === 'bonus' && del.args.p_pay_date === '2026-12-24' && del.args.p_rev === 1 && !!del.args.p_reason
    && !o.routes.db.ytd.some((x) => x.staff_id === zero.staff_id && x.kind === 'bonus'), del && del.args);
  /* ── freee と比べる（賞与の明細の CSV・架空の値）── */
  const HEADB = '従業員番号,氏名,賞与支給日,総支給額,課税支給額合計,健康保険料,介護保険料,子ども・子育て支援金,厚生年金保険料,雇用保険料,所得税,控除合計,差引支給額';
  const rowOf = (i, o2) => { const x = Object.assign({ date: '2026/12/24', tax: i.tax }, o2 || {}), s = i.item.ins || {};
    return ['', i.frozen.name, x.date, i.gross, i.item.taxable != null ? i.item.taxable : i.gross, s.health || 0, s.care || 0, s.support || 0, s.pension || 0, s.emp || 0, x.tax, i.deduct - i.tax + x.tax, i.net + i.tax - x.tax].map((v) => '"' + v + '"').join(','); };
  const csvB = (rows) => Buffer.from('﻿' + HEADB + '\r\n' + rows.join('\r\n') + '\r\n', 'utf8');
  const up = async (buf) => { await p.setInputFiles('#b-cmpfile', { name: 'bonus.csv', mimeType: 'text/csv', buffer: buf }); await settle(p); };
  await up(csvB(paid.map((i) => rowOf(i))));
  await p.waitForFunction(() => /1円まで一致/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  const mainB = await p.textContent('#p-main');
  t('賞与の CSV と全員の全項目が同じなら「1円まで一致」の帯（比べた人数・0円で freee に行の無い人は比べない）', new RegExp('比べた ' + paid.length + ' 人の全項目').test(mainB) && /賞与額0円で freee に行の無い 7 人は比べていません/.test(mainB), mainB.slice(mainB.indexOf('freee と比べる'), mainB.indexOf('freee と比べる') + 400));
  t('比べた後もファイルの欄は空・端末に金額を残さない', await p.inputValue('#b-cmpfile') === '' && await p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const v = localStorage.getItem(localStorage.key(i)); if (/300000|300,000/.test(v)) return false; } return true; }));
  await up(csvB(paid.map((i, k) => rowOf(i, k === 0 ? { tax: i.tax + 1 } : null))));
  await p.waitForFunction(() => /差あり/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('所得税が1円違う人がいると「差あり」（所得税・控除の合計・差引の3件）・合格の帯は出さない', /差あり 3 件/.test(await p.textContent('#p-main')) && !/1円まで一致/.test(await p.textContent('#p-main')));
  await up(csvB(paid.map((i) => rowOf(i, { date: '2026/07/10' }))));
  await p.waitForFunction(() => /この回の支給日（2026-12-24）がありません/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('支給日の違う（夏の）賞与の CSV では比べない', !/1円まで一致|差あり/.test(await p.textContent('#p-main')));
  await up(csvB(paid.map((i) => rowOf(i, { date: 'R8.12.24' }))));
  await p.waitForFunction(() => /支給日の読めない行が/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('支給日の読めない賞与の CSV（R8.12.24）は比べない（合格の帯を出さない）', !/1円まで一致|差あり/.test(await p.textContent('#p-main')));
  /* 窓を開いている間に読み直しても、選んだ CSV で比べる（2026-11-27）。読み直しで前の結果は捨てる */
  await pickAcross(p, '#b-cmpfile', { name: 'bonus.csv', mimeType: 'text/csv', buffer: csvB(paid.map((i) => rowOf(i))) }, () => p.click('#p-reload'));
  t('賞与の freee と比べる（#b-cmpfile）: 窓を開いている間に読み直しても、選んだ CSV で比べる（「1円まで一致」）・欄は空', await seen(p, () => /1円まで一致/.test(document.getElementById('p-main').textContent)) && await p.inputValue('#b-cmpfile') === '');
  /* freee に登録の無い人（従業員番号 A9 始まり）: CSV に居なくても対象外として別に数え、ほかが全部同じなら合格 */
  const a9 = paid[paid.length - 1];
  o.routes.db.profiles.filter((q) => q.staff_id === a9.staff_id).forEach((q) => { q.data = Object.assign({}, q.data, { freee_emp_num: 'A901' }); });
  await p.click('#p-reload'); await settle(p);
  await p.waitForSelector('#b-cmpfile');
  await up(csvB(paid.filter((i) => i !== a9).map((i) => rowOf(i))));
  await p.waitForFunction(() => /1円まで一致/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  const mainA = await p.textContent('#p-main');
  t('A9 始まりの人は「自社だけ（freee に登録の無い人・比べる対象外）」・帯に対象外の人数', /freee に登録の無い人（比べる対象外）1 人/.test(mainA) && new RegExp('自社だけ（freee に登録の無い人・比べる対象外）：' + a9.frozen.name).test(mainA), mainA.slice(mainA.indexOf('freee と比べる'), mainA.indexOf('freee と比べる') + 600));
  await p.click('[data-act="b-cmp-clear"]');
  t('「比べた結果を消す」で帯が消える', !/1円まで一致/.test(await p.textContent('#p-main')));
  /* 明細の印刷（1人1枚・賞与の見出し） */
  await p.evaluate(() => { window.print = function () {}; });
  await p.click('[data-act="b-print-all"]');
  await p.waitForFunction(() => document.body.classList.contains('su-printing'), null, { timeout: 10000 });
  t('賞与明細の紙は1人1枚（3枚）・見出しは「賞与明細」・施設名と印刷日の印', (await p.locator('#p-print .slip').count()) === 3 && /賞与明細　見本の冬の賞与/.test(await p.textContent('#p-print')) && (await p.locator('#p-print [data-su-print-head="name date"]').count()) === 3);
  t('印刷したことを記録した（種類 slip）', o.routes.db.log.includes('bonus_slip'));
  if (SHOTS) {
    await p.emulateMedia({ media: 'print' });
    const pdf = path.join(SHOTS, 'payroll.bonus-slips.pdf');
    await p.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
    t('賞与明細の PDF は3ページ', pdfPages(pdf) === 3);
    await p.emulateMedia({ media: 'screen' });
  }
  await p.evaluate(() => document.body.classList.remove('su-printing'));
  /* 全銀（種別12・振込指定日＝支給日） */
  const [dz] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="b-zengin"]')]);
  const recs = fs.readFileSync(await dz.path()).toString('latin1').split('\r\n').filter(Boolean);
  t('賞与の振込データは種別12・振込指定日は支給日（1224）・120バイトの行', /^payroll-zengin-bonus-2026-12-24\.txt$/.test(dz.suggestedFilename()) && recs.every((r) => r.length === 120) && recs[0].slice(1, 3) === '12' && recs[0].slice(54, 58) === '1224', recs[0] && recs[0].slice(0, 60));
  fs.rmSync(await dz.path(), { force: true });
  t('全銀は記録（zengin）の後に口座の全桁を書き出し専用の口から受け取った', o.routes.calls.some((c) => c.name === 'payroll_bonus_bank_export') && o.routes.db.log.includes('bonus_zengin'));
  await settle(p);
  const [dc] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="b-shoyo"]')]);
  const csv = fs.readFileSync(await dc.path(), 'utf8');
  /* ★賞与支払届の CSV は支払った人を全員載せる決まりに改めた（2026-11-23 反証レビュー 7・仮置き）ので、保険の無い人（見本 八子）も載る期待に改めた */
  t('賞与支払届に写す値の CSV（見出し・支払った3人を全員・同じ月のほかの回が無いので合算の印なし・個人番号なし）', /^payroll-shoyo-2026-12-24\.csv$/.test(dc.suggestedFilename()) && /氏名,生年月日,支給日,賞与額,千円未満切り捨ての額,70歳以上の印,同じ月の合算の印/.test(csv)
    && /見本 一郎,1980-05-01,2026-12-24,300000,300000,,\r\n/.test(csv) && /見本 八子,/.test(csv) && csv.trim().split('\r\n').length === 4 && o.routes.db.log.includes('bonus_shoyo_csv'), csv.slice(0, 300));
  fs.rmSync(await dc.path(), { force: true });
  t('端末に残したのは payroll_tab（bonus）だけ（金額・氏名なし）', await p.evaluate(() => { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), v = localStorage.getItem(k); if (/見本|300000/.test(v) && !/^sb-|^su_fac/.test(k)) return false; } return localStorage.getItem('payroll_tab') === 'bonus'; }));
  /* 確定の取り消し（管理者・理由が要る） */
  await p.click('[data-act="b-unconfirm"]');
  await p.fill('#bu-reason', '見本の直し');
  await p.click('[data-act="b-unconfirm-go"]');
  await p.waitForSelector('[data-act="b-compute"]', { timeout: 10000 });
  t('確定を取り消すと下書きに戻る（理由つき）', o.routes.calls.some((c) => c.name === 'payroll_bonus_unconfirm' && c.args.p_reason === '見本の直し'));
  t('一度振込データを書き出した回は「消す」のボタンを出さない', (await p.locator('[data-act="b-delete"]').count()) === 0);
  /* 0121 は取り消しても確定の写しを消さない。下書きに戻った明細の見本は今の口座・「下書き（確定前）」で出す（確定の後に口座を直した人も今の口座） */
  o.routes.db.bank['s-01'] = { rev: 2, accounts: [{ bank_code: '9997', branch_code: '003', type: '1', number: '0009999', name_kana: 'ﾐﾎﾝ', bank_name: '見本の新銀行', amount_or_rest: 'rest' }] };
  await p.click('#p-reload'); await settle(p);
  await p.waitForSelector('#p-main .slip');
  const slipD = await p.textContent('#p-main .slip');
  t('取り消した下書きの明細の見本は「下書き（確定前）」・今の口座（＊＊＊9999）で出す', /下書き（確定前）/.test(slipD) && /＊＊＊9999/.test(slipD) && !/＊＊＊2222/.test(slipD), slipD.slice(0, 200));
  t('賞与: 画面のエラー 0', o.errors.length === 0, o.errors);
  t('賞与: console.log に何も出さない・外への通信 0', o.logs.length === 0 && o.outside.length === 0, [o.logs, o.outside]);
  /* 15分で金額を隠す */
  await p.evaluate(() => { const ev = new Event('visibilitychange'); Date.now = ((n) => () => n + 16 * 60 * 1000)(Date.now()); document.dispatchEvent(ev); });
  await p.waitForSelector('text=金額を隠しました', { timeout: 20000 });
  t('15分操作が無ければ賞与の金額も画面から消す', !/300,000/.test(await p.textContent('#p-main')));
  await o.ctx.close();

  /* 前月の給与が無い DB（11月分の給与がまだ無い）: 止めの警告で確定できず、「前月の給与なし」を選ぶと確定できる。年末調整の記録が無い DB では黙って飛ばす */
  const o2 = await open({ tab: 'bonus', start: 'none', bonus: true });
  const p2 = o2.page;
  await p2.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
  await p2.click('[data-act="b-new"]');
  await p2.fill('#bn-date', '2026-12-24');
  await p2.click('[data-act="b-new-go"]');
  await p2.waitForSelector('[data-act="b-compute"]', { timeout: 10000 });
  const id2 = await p2.evaluate(() => document.querySelector('[data-bk="amt"][data-bsid="s-01"]').id);
  await p2.fill('#' + id2, '300000');
  await p2.click('[data-act="b-save"]');
  await p2.waitForFunction(() => /確定できない警告/.test(document.getElementById('p-main').textContent) && !/計算した結果はまだ保存していません/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 });
  t('前月の給与が入っていない人がいれば、保存はできるが確定のボタンを押せない（止めの警告の一覧を出す）', await p2.isDisabled('[data-act="b-confirm"]') && /前月の給与/.test(await p2.textContent('#p-main')) && !!o2.routes.calls.find((c) => c.name === 'payroll_bonus_save'));
  await shot(p2, 'payroll.bonus-block.pc');
  /* ★支給日より前に退職した見本 五郎を空の止めから外した（反証レビュー 2026-11-23）ので、9人から8人に改めた */
  t('前月の給与の止めと一緒に、賞与額が空の人（8人）の止めも出す', /賞与額が空の人がいます（8人）/.test(await p2.textContent('#p-main')));
  /* 0 の人も明細なので、前月の給与の止め（DB と同じ）がかかる。0121 の確定は明細ごとに前月の給与を確かめるため、全員「前月の給与なし」にする（仮置き・要確認） */
  await fillZero(p2); await allNone(p2);
  await p2.click('[data-act="b-save"]');
  await p2.waitForFunction(() => { const b = document.querySelector('[data-act="b-confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  const sv2 = o2.routes.calls.filter((c) => c.name === 'payroll_bonus_save').pop();
  sv2.args.p_items.sort((a, b) => (a.staff_id === 's-01' ? -1 : b.staff_id === 's-01' ? 1 : 0));
  t('「前月の給与なし」は prev_manual {P:null, none:true} で送り、確定を押せる', sv2.args.p_items[0].prev_manual.none === true && sv2.args.p_items[0].prev_manual.P === null && sv2.args.p_items[0].item.prev_kind === 'none');
  t('年末調整の口が無い DB でも止まらない（画面のエラー 0）', o2.errors.length === 0, o2.errors);
  await o2.ctx.close();

  /* 年末調整の記録がある DB: 前月の給与の P を記録から取り、prev_manual（source ytd）で送る */
  const o3 = await open({ tab: 'bonus', start: 'none', bonus: true, ytd: [{ staff_id: 's-01', pay_date: '2026-11-25', kind: 'salary', source: 'freee', data: { taxable: 250000, si_health: 12000, si_pension: 22000, si_emp: 1200 } },
    { staff_id: 's-01', pay_date: '2026-07-10', kind: 'bonus', source: 'freee', data: { gross: 301234 } }] });
  const p3 = o3.page;
  await p3.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
  await p3.click('[data-act="b-new"]');
  await p3.fill('#bn-date', '2026-12-24');
  await p3.click('[data-act="b-new-go"]');
  await p3.waitForSelector('text=年末調整の記録', { timeout: 10000 });
  t('年末調整の記録から前月の給与の P（214,800 円）を出す', /年末調整の記録 214,800 円/.test((await p3.textContent('#p-main')).replace(/\s+/g, ' ')));
  await p3.fill('#' + await p3.evaluate(() => document.querySelector('[data-bk="amt"][data-bsid="s-01"]').id), '300000');
  if (!(await p3.evaluate(() => document.getElementById("b-cfg").open))) await p3.click("details.cd > summary");
  await p3.click('[data-act="b-cfg-fill"]');
  t('「年末調整の記録から埋める」で他所で払った標準賞与額（301,000）を入れる（保存は人が押す）', await p3.inputValue('[data-bk="fy"][data-bsid="s-01"]') === '301000' && !(await p3.isDisabled('[data-act="b-cfg-save"]')));
  await p3.click('[data-act="b-cfg-save"]');
  await p3.waitForFunction(() => /回の設定を保存しました/.test(document.getElementById('p-toast').textContent), null, { timeout: 10000 });
  await settle(p3);
  await fillZero(p3); await allNone(p3);
  await p3.click('[data-act="b-save"]');
  await p3.waitForFunction(() => { const b = document.querySelector('[data-act="b-confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  const sv3 = o3.routes.calls.filter((c) => c.name === 'payroll_bonus_save').pop();
  sv3.args.p_items.sort((a, b) => (a.staff_id === 's-01' ? -1 : b.staff_id === 's-01' ? 1 : 0));
  t('記録から取った前月の給与は prev_manual {P:214800, source:"ytd"}・prev_kind manual で送り、確定を押せる', sv3.args.p_items[0].prev_manual.P === 214800 && sv3.args.p_items[0].prev_manual.source === 'ytd' && sv3.args.p_items[0].item.prev_kind === 'manual' && sv3.args.p_items[0].item.P === 214800);
  t('年末調整の記録: 画面のエラー 0', o3.errors.length === 0, o3.errors);
  await o3.ctx.close();
  /* iPhone の幅で横にはみ出さない */
  /* 年末調整の記録の答えが来ない: 10秒で読めなかった扱いにして解き、手入力で進められる（後から届いた答えは使わない） */
  {
    const o5 = await open({ tab: 'bonus', start: 'none', bonus: true, ytd: [{ staff_id: 's-01', pay_date: '2026-11-25', kind: 'salary', source: 'freee', data: { taxable: 250000 } }], ytdDelay: 3000, fakeTimers: true });
    const p5 = o5.page;
    await p5.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
    await p5.click('[data-act="b-new"]'); await p5.fill('#bn-date', '2026-12-24');
    const late = p5.waitForResponse((r) => /\/rpc\/payroll_ytd_get/.test(r.url()), { timeout: 15000 }).then(() => true, () => false);   /* 遅らせた答え（本物の3秒後）が届く時 */
    await p5.click('[data-act="b-new-go"]');
    await p5.waitForSelector('[data-act="b-compute"]', { timeout: 10000 });
    const saveOff = () => p5.evaluate(() => { const b = document.querySelector('[data-act="b-save"]'); return !b || b.disabled; });
    /* 本物の10秒は待たない。画面の時計を9秒送ってもまだ待っていて、さらに 1.5秒送ると解けることを見る */
    await p5.clock.fastForward(9000); await p5.waitForTimeout(200);
    const still = await saveOff();
    await p5.clock.fastForward(1500);
    const freed = await p5.waitForFunction(() => { const b = document.querySelector('[data-act="b-save"]'); return b && !b.disabled; }, null, { timeout: 2500 }).then(() => true, () => false);
    t('記録の答えが来ない時は約10秒で待ちを解き、手入力の欄を出す', still && freed && (await p5.locator('[data-bk="pm"][data-bsid="s-01"]').count()) === 1, [still, freed]);
    const came = await late; await p5.waitForTimeout(500);
    t('時間切れの後に、遅れた記録の答えが届いている（次の確かめの前提）', came);
    t('時間切れの後に届いた記録の答えは使わない（札に変えない）', (await p5.locator('[data-bk="pm"][data-bsid="s-01"]').count()) === 1 && !/年末調整の記録 /.test(await p5.textContent('#p-main')));
    /* 「もう一度読む」の確かめ（保存していない入力がある時）: 読み直すのボタンと同じ窓 */
    await p5.fill('#' + await p5.evaluate(() => document.querySelector('[data-bk="amt"][data-bsid="s-01"]').id), '1000');
    await p5.click('#p-reload');
    const mR = await sud(p5, 'cancel');
    t('保存していない賞与の入力がある時の読み直しは確かめる（やめれば入力が残る）', /捨てて読み直しますか/.test(mR) && await p5.inputValue('[data-bk="amt"][data-bsid="s-01"]') === '1000', mR);
    t('記録の答えが来ない場面: 画面のエラー 0', o5.errors.length === 0, o5.errors);
    await o5.ctx.close();
  }
  /* 記録が後から届いて札に変わる人: 入れかけの「金額を入れる」の選びを外し、形の違いで止めない */
  {
    const o6 = await open({ tab: 'bonus', start: 'none', bonus: true, ytd: [{ staff_id: 's-01', pay_date: '2026-11-25', kind: 'salary', source: 'freee', data: { taxable: 250000 } }], ytdDelay: 3000 });
    const p6 = o6.page;
    await p6.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
    await p6.click('[data-act="b-new"]'); await p6.fill('#bn-date', '2026-12-24'); await p6.click('[data-act="b-new-go"]');
    await p6.waitForSelector('[data-bk="pm"][data-bsid="s-01"]', { timeout: 10000 });
    await p6.selectOption('[data-bk="pm"][data-bsid="s-01"]', 'P');
    await p6.fill('#' + await p6.evaluate(() => document.querySelector('[data-bk="amt"][data-bsid="s-01"]').id), '300000');
    await p6.waitForFunction(() => { const b = document.querySelector('[data-act="b-save"]'); return b && !b.disabled; }, null, { timeout: 15000 });
    await p6.click('[data-act="b-compute"]');
    const m6 = await sud(p6, 'ok', 1500);
    t('記録が後から届いた人は札に変わり、入れかけの金額の欄で止めない（計算できる）', m6 === '' && /年末調整の記録 250,000 円/.test((await p6.textContent('#p-main')).replace(/\s+/g, ' ')) && (await p6.locator('details.bit').count()) === 1, m6);
    t('記録が後から届く場面: 画面のエラー 0', o6.errors.length === 0, o6.errors);
    await o6.ctx.close();
  }
  /* 年末調整の記録の答えが遅い: 届くまで「下書き保存」「確定」を押せず、届いたら押せる */
  {
    const o4 = await open({ tab: 'bonus', start: 'none', bonus: true, ytd: [], ytdDelay: 3000 });
    const p4 = o4.page;
    await p4.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
    await p4.click('[data-act="b-new"]'); await p4.fill('#bn-date', '2026-12-24'); await p4.click('[data-act="b-new-go"]');
    await p4.waitForSelector('[data-act="b-compute"]', { timeout: 10000 });
    t('年末調整の記録を待つ間は「下書き保存」「確定」を押せない（待っている知らせを出す）', await p4.isDisabled('[data-act="b-save"]') && await p4.isDisabled('[data-act="b-confirm"]') && /年末調整の記録を確かめています/.test(await p4.textContent('#p-main')));
    await p4.waitForFunction(() => { const b = document.querySelector('[data-act="b-save"]'); return b && !b.disabled; }, null, { timeout: 15000 });
    t('記録の答えが届いたら「下書き保存」を押せる', !/年末調整の記録を確かめています/.test(await p4.textContent('#p-main')));
    t('記録の答えが遅い場面: 画面のエラー 0', o4.errors.length === 0, o4.errors);
    await o4.ctx.close();
  }
  const q = await open({ tab: 'bonus', start: 'confirmed', bonus: true, viewport: { width: 390, height: 844 } });
  await q.page.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
  t('賞与（iPhone の幅・回の一覧）: 画面の横はみ出し 0', await q.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 0);
  /* 回の画面（入力の表・回の設定・計算の結果・明細の見本）も測る */
  await q.page.click('[data-act="b-new"]'); await q.page.fill('#bn-date', '2026-12-24'); await q.page.click('[data-act="b-new-go"]');
  await q.page.waitForSelector('[data-act="b-compute"]', { timeout: 10000 });
  await q.page.fill('#' + await q.page.evaluate(() => document.querySelector('[data-bk="amt"][data-bsid="s-01"]').id), '300000');
  await q.page.click('details.cd > summary');
  await q.page.click('[data-act="b-save"]');
  await q.page.waitForSelector('#p-main .slip', { timeout: 10000 });
  await q.page.click('details.bit > summary');
  t('賞与（iPhone の幅・回の画面と明細の見本）: 画面の横はみ出し 0（表は枠の中で横に送る）', await q.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 0, await q.page.evaluate(() => document.documentElement.scrollWidth));
  await shot(q.page, 'payroll.bonus-run.ph');
  t('賞与（iPhone の幅）: 画面のエラー 0', q.errors.length === 0, q.errors);
  await q.ctx.close();
});

/* ── 勤怠管理との行き来（2026-11-25 本人指示）: ?ym= で来た月分で開き、URL から消し、「勤怠管理へ」は今の月分の締めと出力のタブへ ── */
await scene_('勤怠管理との行き来（?ym=）', async () => {
  console.log('\n— 勤怠管理との行き来 —');
  const h = await open({ path: 'payroll.html?ym=2026-10' });
  await h.page.waitForFunction(() => !document.getElementById('p-app').hidden && document.getElementById('p-main').textContent.length > 0, null, { timeout: 15000 });
  t('勤怠管理から ?ym=2026-10 で来ると 2026年10月分で開く（今日は11月）', await h.page.inputValue('#p-ym') === '2026-10');
  t('来た後は URL から月分を消す（再読み込みは今までどおり今月）', await h.page.evaluate(() => location.search) === '');
  t('月分は端末に残さない', await h.page.evaluate(() => Object.keys(localStorage).filter((k) => /^payroll/.test(k) && k !== 'payroll_tab')) .then((x) => x.length === 0));
  t('頭の「勤怠管理へ」は 10月分の締めと出力のタブへ', /\/?kintai\.html\?ym=2026-10&tab=close$/.test(await h.page.getAttribute('#p-to-kin', 'href')), await h.page.getAttribute('#p-to-kin', 'href'));
  await h.page.click('#p-next');
  await h.page.waitForFunction(() => document.getElementById('p-ym').value === '2026-11', null, { timeout: 10000 });
  t('月分を変えると「勤怠管理へ」の行き先も変わる', /kintai\.html\?ym=2026-11&tab=close$/.test(await h.page.getAttribute('#p-to-kin', 'href')), await h.page.getAttribute('#p-to-kin', 'href'));
  t('「勤怠管理へ」は 44px 以上の押す所', await h.page.evaluate(() => document.getElementById('p-to-kin').getBoundingClientRect().height >= 44));
  await shot(h.page, 'payroll.hop.pc', false);
  t('行き来の場面: 画面のエラー 0', h.errors.length === 0, h.errors);
  await h.ctx.close();
  const b = await open({ path: 'payroll.html?ym=2026-1x' });
  await b.page.waitForFunction(() => !document.getElementById('p-app').hidden && document.getElementById('p-main').textContent.length > 0, null, { timeout: 15000 });
  t('形の違う ?ym は捨てて今月（11月分）で開く', await b.page.inputValue('#p-ym') === '2026-11' && await b.page.evaluate(() => location.search) === '');
  await b.ctx.close();
  const ph = await open({ path: 'payroll.html?ym=2026-10', viewport: { width: 390, height: 844 } });
  await ph.page.waitForFunction(() => !document.getElementById('p-app').hidden && document.getElementById('p-main').textContent.length > 0, null, { timeout: 15000 });
  t('iPhone の幅: 頭に「勤怠管理へ」が入っても横はみ出し 0', await ph.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 0);
  await shot(ph.page, 'payroll.hop.ph', false);
  await ph.ctx.close();
});

/* ── 勤怠管理から締めた勤怠を受け取る（?from=kintai・2026-11-26 本人指示）: 1回だけ自動で計算し、保存・確定は人が押す ── */
await scene_('勤怠管理から締めた勤怠を受け取る（?from=kintai）', async () => {
  console.log('\n— 勤怠管理から受け取る（from=kintai） —');
  const waitRun = async (pg) => { await waitApp(pg); await pg.waitForFunction(() => !/確かめています/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 }).catch(() => {}); await settle(pg); };
  const saveCalls = (o) => o.routes.calls.filter((c) => /^payroll_run_(save|confirm)$/.test(c.name)).length;
  const band = (pg) => pg.evaluate(() => { const b = document.querySelector('#p-main .kin-band'); return b ? { cls: b.className, role: b.getAttribute('role'), text: b.textContent } : null; });
  const priAct = (pg) => pg.evaluate(() => Array.from(document.querySelectorAll('#p-main [data-act="compute"],#p-main [data-act="save"],#p-main [data-act="confirm"]')).filter((b) => b.classList.contains('pri')).map((b) => b.getAttribute('data-act')));
  /* (a) 締めた月分・下書きなし・端末に残したタブは「給与明細」でも、今月の給与で開いて自動で計算する */
  const a = await open({ tab: 'slip', start: 'none', path: 'payroll.html?ym=2026-11&from=kintai' });
  await waitRun(a.page);
  await a.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
  const ba = await band(a.page);
  t('(a) 今月の給与のタブで開く（端末のタブより先）・端末のタブは書き換えない', await a.page.evaluate(() => document.querySelector('.tabs [aria-selected="true"]').getAttribute('data-tab')) === 'run' && await a.page.evaluate(() => localStorage.getItem('payroll_tab')) === 'slip');
  t('(a) 自動で計算して10人分の行が出る', (await a.page.locator('details.it').count()) === 10);
  t('(a) 受け取りの帯（ok・role=status）が手順の段階のすぐ下に「10 人分…計算しました（警告 M 件）」', !!ba && /band ok/.test(ba.cls) && ba.role === 'status' && /^勤怠管理から 10 人分の締めた勤怠を受け取り、計算しました（警告 \d+ 件）。確かめてから「下書き保存」を押してください。$/.test(ba.text)
    && await a.page.evaluate(() => { const b = document.querySelector('#p-main .kin-band'); return !!b && b.previousElementSibling && b.previousElementSibling.matches('ol.su-steps'); }), ba);
  t('(a) 主ボタン（塗り）は「下書き保存」の1つだけ', JSON.stringify(await priAct(a.page)) === '["save"]', await priAct(a.page));
  t('(a) URL に from も ym も残さない', await a.page.evaluate(() => location.search) === '');
  t('(f) 自動で下書き保存・確定の関数を呼ばない', saveCalls(a) === 0);
  await shot(a.page, 'payroll.from-kintai.pc', false);
  /* 警告のある人だけ（B2） */
  const wn = await a.page.evaluate(() => document.querySelectorAll('details.it .tag.warn').length);
  const wb = a.page.locator('[data-act="warn-only"]');
  t('警告のある人だけ: 件数つきの切り替え（aria-pressed=false）が合計の帯と見出しの行の間に出る（2026-11-28 から合計は開け閉めの箱・切り替えは件数の段の中）', wn > 0 && (await wb.count()) === 1 && await wb.getAttribute('aria-pressed') === 'false' && (await wb.textContent()) === '警告のある人だけ（' + wn + '）'
    && await a.page.evaluate(() => { const r = document.querySelector('.wfilt'), s = document.querySelector('.sumbar'), h = document.querySelector('#p-main .ihd'); return !!r && !!s && !!h && !!(s.compareDocumentPosition(r) & 4) && !!(r.compareDocumentPosition(h) & 4); }), wn);
  await wb.click();
  t('警告のある人だけ: 押すと警告のある人だけになり aria-pressed=true・合計の帯は全員分のまま', (await a.page.locator('details.it').count()) === wn && await a.page.getAttribute('[data-act="warn-only"]', 'aria-pressed') === 'true' && /10 人/.test(await a.page.textContent('.sumbar')));
  await a.page.click('[data-act="warn-only"]');
  t('警告のある人だけ: もう一度押すと全員に戻る', (await a.page.locator('details.it').count()) === 10);
  /* 下書き保存 → 帯が消え、主ボタンは「確定する」 */
  await a.page.click('[data-act="save"]');
  await a.page.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  await settle(a.page);
  t('下書き保存の後: 受け取りの帯は消え、主ボタンは「確定する」', !(await band(a.page)) && JSON.stringify(await priAct(a.page)) === '["confirm"]', await priAct(a.page));
  await shot(a.page, 'payroll.from-kintai-saved.pc', false);
  t('(a) 画面のエラー 0', a.errors.length === 0, a.errors);
  await a.ctx.close();
  /* (b) 自動で計算した後に読み込み直す: 自動では計算しない（確かめの窓が出ても受けて進む） */
  const b = await open({ tab: 'run', start: 'none', path: 'payroll.html?ym=2026-11&from=kintai' });
  await waitRun(b.page);
  await b.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
  b.page.on('dialog', (d) => d.accept().catch(() => {}));
  await b.page.reload();
  await waitRun(b.page);
  /* 2026-11-26 本人指示で変わった所: 印が無くても締めた月分は開いた時に計算する（読み込み直しでは印なしの帯の文になる・勤怠管理から受け取った帯は二度と出ない） */
  await b.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
  const bb = await band(b.page);
  t('(b) 読み込み直すと印は無い（URL に from が無い）ので、勤怠管理から受け取った帯は出ず、印なしの自動の計算になる', !!bb && /^締めた勤怠 10 人分を読み込み、計算しました（警告 \d+ 件）。確かめてから「下書き保存」を押してください。$/.test(bb.text) && (await b.page.locator('details.it').count()) === 10 && await b.page.evaluate(() => location.search) === '', bb);
  t('(b) 自動の計算の後は主ボタンが「下書き保存」', JSON.stringify(await priAct(b.page)) === '["save"]', await priAct(b.page));
  await b.ctx.close();
  /* (c) 確定済みの月分 */
  const c = await open({ tab: 'run', start: 'confirmed', path: 'payroll.html?ym=2026-11&from=kintai' });
  await waitRun(c.page);
  await c.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
  const bc = await band(c.page);
  t('(c) 確定済みの月分では計算せず「確定済み」の帯（warn）', !!bc && /band warn/.test(bc.cls) && bc.text === 'この月分は確定済みです（計算し直していません）。' && saveCalls(c) === 0, bc);
  await shot(c.page, 'payroll.from-kintai-confirmed.pc', false);
  /* 確定後の手続き「住民税の振込」: 納め先ごとの内訳の表（架空の職員は納め先が未設定なので未設定の行と合計の行）・開け閉めは描き直しで忘れない（2026-11-28） */
  await c.page.click('details.pl-card[data-plo="res"] > summary');
  const rcT = await c.page.evaluate(() => { const d = document.querySelector('details.pl-card[data-plo="res"]'); return d && d.open ? Array.from(d.querySelectorAll('tbody tr')).map((tr) => tr.textContent.replace(/\s+/g, ' ').trim()) : null; });
  t('確定後の手続き「住民税の振込」を開くと、納め先ごとの行（未設定）と合計の行が出る', !!rcT && rcT.length === 2 && /納め先が未設定/.test(rcT[0]) && /^合計/.test(rcT[1]), rcT);
  await c.page.click('[data-act="pl-f"]');
  t('描き直しの後も「住民税の振込」は開いたまま', await c.page.evaluate(() => { const d = document.querySelector('details.pl-card[data-plo="res"]'); return !!d && d.open; }));
  await c.page.click('[data-act="pl-f"]');
  await c.ctx.close();
  /* (d) from の値が違う */
  const d = await open({ tab: 'run', start: 'none', path: 'payroll.html?ym=2026-11&from=xyz' });
  await waitRun(d.page);
  await d.page.waitForTimeout(300);
  /* 2026-11-26: from=xyz は印として使わない（受け取りの帯は出ない）。締めた月分なので印なしの自動の計算になる */
  const bd = await band(d.page);
  t('(d) from=xyz は印として使わない（勤怠管理から受け取った帯は出ない・印なしの自動の計算になる）・URL から消す', !!bd && /^締めた勤怠 10 人分を読み込み、計算しました（警告 \d+ 件）。確かめてから「下書き保存」を押してください。$/.test(bd.text) && await d.page.evaluate(() => location.search) === '', bd);
  await d.ctx.close();
  const d2 = await open({ tab: 'run', start: 'none', path: 'payroll.html?from=kintai' });
  await waitRun(d2.page);
  await d2.page.waitForTimeout(300);
  const bd2 = await band(d2.page);
  t('(d) 月分の無い from=kintai は印として使わない（印なしの自動の計算になる）・URL から from を消す', !!bd2 && /^締めた勤怠 10 人分を読み込み、計算しました（警告 \d+ 件）。確かめてから「下書き保存」を押してください。$/.test(bd2.text) && await d2.page.evaluate(() => location.search) === '', bd2);
  await d2.ctx.close();
  /* (e) 勤怠が未締め */
  const e = await open({ tab: 'run', start: 'none', kintaiUnlocked: true, path: 'payroll.html?ym=2026-11&from=kintai' });
  await waitRun(e.page);
  await e.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
  const be = await band(e.page);
  t('(e) 未締めでは計算せず「まだ締められていない」の帯', !!be && /band warn/.test(be.cls) && be.text === '勤怠がまだ締められていないため、自動では計算していません。' && (await e.page.locator('details.it').count()) === 0 && saveCalls(e) === 0, be);
  await e.ctx.close();
  /* 下書きがあって stale でない */
  const g = await open({ tab: 'run', start: 'none' });
  await waitRun(g.page);
  await g.page.click('[data-act="compute"]');
  await g.page.click('[data-act="save"]');
  await g.page.waitForFunction(() => { const x = document.querySelector('[data-act="confirm"]'); return x && !x.disabled; }, null, { timeout: 10000 });
  await settle(g.page);
  const nSave = saveCalls(g);
  await g.page.goto(srv.url + '/payroll.html?ym=2026-11&from=kintai');
  await waitRun(g.page);
  await g.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
  const bg = await band(g.page);
  t('下書きがある月分では計算し直さず「保存した下書きがあります」の帯・主ボタンは「確定する」', !!bg && bg.text === '保存した下書きがあります（計算し直していません）。' && JSON.stringify(await priAct(g.page)) === '["confirm"]' && saveCalls(g) === nSave, [bg, await priAct(g.page)]);
  await g.ctx.close();
  /* 給与明細の空の状態から今月の給与へ */
  const s = await open({ tab: 'slip', start: 'none' });
  await waitRun(s.page);
  t('給与明細の空の状態に「今月の給与を開く」', /この月分の明細はまだありません/.test(await s.page.textContent('#p-main .cd.empty')) && (await s.page.locator('#p-main .cd.empty [data-tab="run"]').count()) === 1);
  await shot(s.page, 'payroll.slip-empty.pc', false);
  await s.page.click('#p-main .cd.empty [data-tab="run"]');
  t('「今月の給与を開く」で今月の給与のタブになる', await s.page.evaluate(() => document.querySelector('.tabs [aria-selected="true"]').getAttribute('data-tab')) === 'run');
  await s.ctx.close();
  /* 自動の計算の直後は緑の帯だけ（橙の帯・トーストなし）・自動の計算だけなら離れる時に止めない・人が計算すると今までどおり（2026-11-26 検品・反証レビュー） */
  {
    const m = await open({ tab: 'run', start: 'none', path: 'payroll.html?ym=2026-11&from=kintai' });
    await waitRun(m.page);
    await m.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    const st0 = await m.page.evaluate(() => ({ warnBand: Array.from(document.querySelectorAll('#p-main .band.warn')).some((b) => /計算した結果はまだ保存していません/.test(b.textContent)), toast: (document.getElementById('p-toast') || {}).textContent || '' }));
    t('6. 自動の計算の直後: 橙の「まだ保存していません」の帯とトーストを出さない（緑の受け取りの帯だけ）', !st0.warnBand && !/人分を計算しました/.test(st0.toast), st0);
    const dlgs = [];
    m.page.on('dialog', (d) => { dlgs.push(d.type()); d.dismiss().catch(() => {}); });
    await m.page.click('#p-next');
    await m.page.waitForFunction(() => document.getElementById('p-ym').value === '2026-12', null, { timeout: 5000 }).catch(() => {});
    t('8. 自動の計算だけなら月分を変えても確かめの窓を出さない', await m.page.inputValue('#p-ym') === '2026-12' && !(await m.page.$('dialog.sud-dlg[open]')));
    await m.page.click('#p-prev');
    await waitRun(m.page);
    await m.page.click('#p-to-kin');
    await m.page.waitForURL(/kintai\.html/, { timeout: 10000 }).catch(() => {});
    t('8. 自動の計算だけなら「勤怠管理へ」で離れる時の確かめ（beforeunload）が出ない', /kintai\.html/.test(m.page.url()) && !dlgs.includes('beforeunload'), [m.page.url(), dlgs]);
    await m.ctx.close();
    const h = await open({ tab: 'run', start: 'none', path: 'payroll.html?ym=2026-11&from=kintai' });
    await waitRun(h.page);
    await h.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    await h.page.click('[data-act="compute"]');
    await h.page.waitForTimeout(200);
    const st1 = await h.page.evaluate(() => ({ band: !!document.querySelector('#p-main .kin-band'), warnBand: Array.from(document.querySelectorAll('#p-main .band.warn')).some((b) => /計算した結果はまだ保存していません/.test(b.textContent)), toast: (document.getElementById('p-toast') || {}).textContent || '' }));
    t('7. 人が「計算する」を押すと受け取りの帯が消え、トーストと橙の帯は今までどおり出る', !st1.band && st1.warnBand && /10人分を計算しました/.test(st1.toast), st1);
    const hd = [];
    h.page.on('dialog', (d) => { hd.push(d.type()); d.dismiss().catch(() => {}); });
    await h.page.click('#p-to-kin');
    await h.page.waitForTimeout(1200);
    t('8. 人が計算した後は今までどおり離れる時に確かめる（beforeunload で止まる）', hd.includes('beforeunload') && /payroll\.html/.test(h.page.url()), [hd, h.page.url()]);
    await h.ctx.close();
    /* 調整を足して計算し直すと受け取りの帯が消え、普通の未保存に戻る */
    const a2 = await open({ tab: 'run', start: 'none', path: 'payroll.html?ym=2026-11&from=kintai' });
    await waitRun(a2.page);
    await a2.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    await a2.page.click('details.it[data-sid="s-01"] > summary');
    await a2.page.waitForSelector('details.it[data-sid="s-01"] [data-act="adj"]');
    await a2.page.click('details.it[data-sid="s-01"] [data-act="adj"]');
    await a2.page.fill('#a-name', '見本の立替'); await a2.page.fill('#a-amt', '3000'); await a2.page.fill('#a-reason', '見本の理由');
    await a2.page.click('[data-act="adj-go"]');
    await a2.page.waitForTimeout(300);
    t('7. 調整を足して計算し直すと受け取りの帯が消える', !(await a2.page.$('#p-main .kin-band')) && /見本の立替/.test(await a2.page.textContent('details.it[data-sid="s-01"]')));
    await a2.ctx.close();
    /* 印を使う前に月分を変えた時は、印は使わない（締めた勤怠の確かめの答えを遅らせ、その間に次の月分へ）。
       2026-11-26: 新しい月分は印なしの自動の計算になる。前の月分の遅れた答えでは走らない（受け取りの帯が一度も出ない・帯は1回だけ） */
    const slow = { match: FX.URL + '/rest/v1/rpc/kintai_month_get', handle: async (route) => { if (route.request().method() !== 'OPTIONS') await new Promise((r) => setTimeout(r, 2500)); return route.fallback(); } };
    const y = await open({ tab: 'run', start: 'none', path: 'payroll.html?ym=2026-11&from=kintai', extraRoutes: [slow] });
    await y.page.waitForFunction(() => !document.getElementById('p-app').hidden && /確かめています|2026年11月分/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 });
    t('（前提）締めた勤怠を確かめている間は、まだ計算していない', (await y.page.locator('details.it').count()) === 0 && !(await y.page.$('#p-main .kin-band')));
    await y.page.evaluate(() => { window.__bands = []; new MutationObserver(() => { const b = document.querySelector('#p-main .kin-band'); if (b && window.__bands[window.__bands.length - 1] !== b.textContent) window.__bands.push(b.textContent); }).observe(document.getElementById('p-main'), { childList: true, subtree: true }); });
    await y.page.click('#p-next');
    await y.page.waitForTimeout(6000);
    await settle(y.page);
    const by = await y.page.evaluate(() => window.__bands.slice());
    t('(f) 印を使う前に月分を変えると、新しい月分（12月分）で印なしの自動の計算が1回・前の月分の遅れた答えでは走らない（受け取りの帯は出ない）・トーストなし', await y.page.inputValue('#p-ym') === '2026-12' && by.length === 1 && /^締めた勤怠 \d+ 人分を読み込み/.test(by[0]) && !by.some((x) => /勤怠管理から/.test(x)) && !/人分を計算しました/.test((await y.page.textContent('#p-toast').catch(() => '')) || ''), by);
    await y.page.click('#p-prev');
    await y.page.waitForTimeout(6000);
    const by2 = await y.page.evaluate(() => window.__bands.slice());
    t('(f) 戻ると11月分で印なしの自動の計算（印は捨ててある・受け取りの帯は出ない）', await y.page.inputValue('#p-ym') === '2026-11' && !!(await band(y.page)) && /^締めた勤怠 10 人分を読み込み、計算しました（警告 \d+ 件）。確かめてから「下書き保存」を押してください。$/.test((await band(y.page)).text) && !by2.some((x) => /勤怠管理から/.test(x)), by2);
    await y.ctx.close();
  }
  /* ── 開いた時の自動の計算（印なし・2026-11-26 本人指示）: 締めてあって保存した物が無い月分は、どの道から開いても1回だけ計算する ── */
  {
    const PLAIN = /^締めた勤怠 10 人分を読み込み、計算しました（警告 \d+ 件）。確かめてから「下書き保存」を押してください。$/;
    const steps = (pg) => pg.evaluate(() => Array.from(document.querySelectorAll('#p-main .su-steps li')).map((li) => li.className[0]).join(''));
    const toastTxt = async (pg) => (await pg.textContent('#p-toast').catch(() => '')) || '';
    /* (a) 印なしで開く */
    const a = await open({ tab: 'run', start: 'none' });
    await waitRun(a.page);
    await a.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    const ba = await band(a.page);
    t('(a) 印なしで開くと自動で計算し、緑の帯（印なしの文・role=status）', !!ba && /band ok/.test(ba.cls) && ba.role === 'status' && PLAIN.test(ba.text) && (await a.page.locator('details.it').count()) === 10, ba);
    t('(a) 段階は「計算 済み・下書き保存 次はここ」・塗りは「下書き保存」・橙の帯とトーストは出さない', await steps(a.page) === 'ddct' && JSON.stringify(await priAct(a.page)) === '["save"]' && !(await a.page.evaluate(() => Array.from(document.querySelectorAll('#p-main .band.warn')).some((b) => /まだ保存していません/.test(b.textContent)))) && !/人分を計算しました/.test(await toastTxt(a.page)), [await steps(a.page), await priAct(a.page)]);
    t('(a) 保存と確定の関数は呼ばない・URL は変えない', saveCalls(a) === 0 && await a.page.evaluate(() => location.search) === '');
    t('(a) 画面のエラー 0（給与の画面の間）', a.errors.length === 0, a.errors);
    /* (h) 自動の計算だけなら離れる時の確かめが出ない（移った先の勤怠管理はこの偽の DB では読めないので、エラーは移る前に数える） */
    const ad = []; a.page.on('dialog', (d) => { ad.push(d.type()); d.dismiss().catch(() => {}); });
    await a.page.click('#p-to-kin');
    await a.page.waitForURL(/kintai\.html/, { timeout: 10000 }).catch(() => {});
    t('(h) 印なしの自動の計算だけなら「勤怠管理へ」で離れる時の確かめが出ない', /kintai\.html/.test(a.page.url()) && !ad.includes('beforeunload'), ad);
    await a.ctx.close();
    /* (b) 未締め */
    const u = await open({ tab: 'run', start: 'none', kintaiUnlocked: true });
    await waitRun(u.page); await u.page.waitForTimeout(400);
    t('(b) 未締めの月分は計算しない・帯も出さない（未締めの札が理由を伝える）', !(await band(u.page)) && (await u.page.locator('details.it').count()) === 0 && /勤怠が未締め/.test(await u.page.textContent('#p-main')) && JSON.stringify(await priAct(u.page)) === '["compute"]');
    await u.ctx.close();
    /* (c) 下書きがある・(e) stale の下書き */
    const g = await open({ tab: 'run', start: 'none' });
    await waitRun(g.page);
    await g.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    await g.page.click('[data-act="save"]');
    await g.page.waitForFunction(() => { const x = document.querySelector('[data-act="confirm"]'); return x && !x.disabled; }, null, { timeout: 10000 });
    await settle(g.page);
    const n0 = saveCalls(g);
    await g.page.reload(); await waitRun(g.page); await g.page.waitForTimeout(400);
    t('(c) 下書きのある月分は計算し直さない・帯なし・塗りは「確定する」', !(await band(g.page)) && JSON.stringify(await priAct(g.page)) === '["confirm"]' && !/人分を計算しました/.test(await toastTxt(g.page)) && saveCalls(g) === n0);
    g.routes.db.settings.rev += 1;   /* 保存の後に給与の設定が変わった＝下書きが stale */
    await g.page.reload(); await waitRun(g.page); await g.page.waitForTimeout(400);
    t('(e) stale の下書きは印なしでは計算し直さない（「計算し直してください」の帯のまま・塗りは「計算する」）', !(await band(g.page)) && /保存した後に勤怠・給与の設定が変わりました/.test(await g.page.textContent('#p-main')) && JSON.stringify(await priAct(g.page)) === '["compute"]', await priAct(g.page));
    await g.page.goto(srv.url + '/payroll.html?ym=2026-11&from=kintai'); await waitRun(g.page);
    await g.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    t('(e) stale の下書きは印ありでは計算し直す（勤怠管理から受け取った帯）・保存はしない', /^勤怠管理から 10 人分/.test((await band(g.page)).text) && JSON.stringify(await priAct(g.page)) === '["save"]' && saveCalls(g) === n0);
    await g.ctx.close();
    /* (d) 確定済み */
    const c = await open({ tab: 'run', start: 'confirmed' });
    await waitRun(c.page); await c.page.waitForTimeout(400);
    t('(d) 確定済みの月分は計算しない・帯なし', !(await band(c.page)) && !/人分を計算しました/.test(await toastTxt(c.page)) && /確定済み/.test(await c.page.textContent('#p-main')));
    await c.ctx.close();
    /* (g) 給与明細のタブで開いた時は走らず、今月の給与へ切り替えると走る */
    const sl = await open({ tab: 'slip', start: 'none' });
    await waitRun(sl.page); await sl.page.waitForTimeout(400);
    t('(g) 給与明細のタブで開いた時は計算しない（明細はまだありません）', /この月分の明細はまだありません/.test(await sl.page.textContent('#p-main')));
    await sl.page.click('.tabs [data-tab="run"]');
    await sl.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    t('(g) 今月の給与へ切り替えると1回だけ計算する', PLAIN.test((await band(sl.page)).text) && (await sl.page.locator('details.it').count()) === 10);
    await sl.page.click('.tabs [data-tab="slip"]'); await sl.page.click('.tabs [data-tab="run"]');
    t('(g) もう一度切り替えても計算し直さない（帯は1回目のまま・トーストなし）', PLAIN.test((await band(sl.page)).text) && !/人分を計算しました/.test(await toastTxt(sl.page)));
    await sl.ctx.close();
    /* (j) 15分の覆い: 自動で計算した後に覆い→表示し直しても計算し直さない／明細のタブで覆い→表示し直し→今月の給与へで1回 */
    const mk = async (pg) => { await pg.evaluate(() => { const ev = new Event('visibilitychange'); Date.now = ((n) => () => n + 16 * 60 * 1000)(Date.now()); document.dispatchEvent(ev); }); await pg.waitForSelector('text=金額を隠しました'); };
    const um = async (pg) => { await pg.evaluate(() => { Date.now = (() => { const f = Date.now; return () => f(); })(); }); await pg.click('[data-act="unmask"]'); await pg.waitForFunction(() => !/金額を隠しました/.test(document.getElementById('p-main').textContent), null, { timeout: 10000 }); await waitRun(pg); await pg.waitForTimeout(400); };
    const j1 = await open({ tab: 'run', start: 'none' });
    await waitRun(j1.page); await j1.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    await mk(j1.page);
    t('(j) 覆いの間は金額も帯も出さない', !(await band(j1.page)) && !/\d{2,3},\d{3}/.test(await j1.page.textContent('#p-main')));
    await um(j1.page);
    /* 反証レビュー（2026-11-26）で変えた: 自動で計算しただけの結果は読み直しで持ち越さず、保存した物が無ければもう一度自動で計算する */
    t('(j) 表示し直すと、自動で計算しただけの結果は持ち越さず、保存した物が無いのでもう一度自動で計算する（印なしの帯・トーストなし）', (await j1.page.locator('details.it').count()) === 10 && PLAIN.test(((await band(j1.page)) || {}).text || '') && !/人分を計算しました/.test(await toastTxt(j1.page)) && JSON.stringify(await priAct(j1.page)) === '["save"]');
    await j1.ctx.close();
    const j2 = await open({ tab: 'slip', start: 'none' });
    await waitRun(j2.page);
    await mk(j2.page); await um(j2.page);
    await j2.page.click('.tabs [data-tab="run"]');
    await j2.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    t('(j) 明細のタブで覆い→表示し直し→今月の給与へで1回だけ計算する', PLAIN.test((await band(j2.page)).text) && (await j2.page.locator('details.it').count()) === 10);
    await j2.ctx.close();
    /* 反証レビュー（2026-11-26・中）: 自動の計算の後に別のタブ（別の人）が調整つきの下書きを保存 → 覆いから戻ると、保存した下書きを出す（古い自動の計算で上書きしない） */
    const r1 = await open({ tab: 'run', start: 'none' });
    await waitRun(r1.page); await r1.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    const pB = await r1.ctx.newPage(); await pB.clock.setFixedTime(CLOCK);
    await pB.goto(srv.url + '/payroll.html'); await waitRun(pB); await pB.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    await pB.click('details.it[data-sid="s-01"] > summary'); await pB.waitForSelector('details.it[data-sid="s-01"] [data-act="adj"]');
    await pB.click('details.it[data-sid="s-01"] [data-act="adj"]');
    await pB.fill('#a-name', '見本の立替B'); await pB.fill('#a-amt', '4000'); await pB.fill('#a-reason', '見本の理由B');
    await pB.click('[data-act="adj-go"]'); await pB.waitForTimeout(300);
    await pB.click('[data-act="save"]');
    await pB.waitForFunction(() => { const x = document.querySelector('[data-act="confirm"]'); return x && !x.disabled; }, null, { timeout: 10000 });
    await pB.close();
    const nSave1 = saveCalls(r1);
    await mk(r1.page); await um(r1.page);
    await r1.page.click('details.it[data-sid="s-01"] > summary'); await r1.page.waitForTimeout(300);
    t('(反証 i) 別の人が保存した下書きがある時は、覆いから戻ると保存した下書き（調整が残る・状態は下書き・塗りは確定する・緑の帯なし・下書き保存は押せない）', /見本の立替B/.test(await r1.page.textContent('details.it[data-sid="s-01"]')) && /下書き/.test(await r1.page.textContent('#p-main .tag.warn')) && JSON.stringify(await priAct(r1.page)) === '["confirm"]' && !(await band(r1.page)) && await r1.page.isDisabled('[data-act="save"]') && saveCalls(r1) === nSave1);
    await r1.ctx.close();
    /* (反証 iii) 人が「計算する」を押した後は、覆いから戻っても今までどおり計算を残す（計算し直さない・帯なし） */
    const r3 = await open({ tab: 'run', start: 'none' });
    await waitRun(r3.page); await r3.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    await r3.page.click('[data-act="compute"]'); await r3.page.waitForTimeout(300);
    await r3.page.click('details.it[data-sid="s-01"] [data-act="adj"]', { timeout: 1500 }).catch(async () => {   /* 閉じている時は開いてから押す。待ちを付けないと、出ないボタンを30秒待つ */ await r3.page.click('details.it[data-sid="s-01"] > summary'); await r3.page.click('details.it[data-sid="s-01"] [data-act="adj"]'); });
    await r3.page.fill('#a-name', '見本の立替C'); await r3.page.fill('#a-amt', '2000'); await r3.page.fill('#a-reason', '見本の理由C');
    await r3.page.click('[data-act="adj-go"]'); await r3.page.waitForTimeout(300);
    await mk(r3.page); await um(r3.page);
    t('(反証 iii) 人が計算し・調整を足した後は、覆いから戻っても計算と調整を残す（計算し直さない・帯なし・塗りは下書き保存）', /見本の立替C/.test(await r3.page.textContent('#p-main')) && !(await band(r3.page)) && JSON.stringify(await priAct(r3.page)) === '["save"]');
    await r3.ctx.close();
    /* 反証レビュー（小）: 計算できる人が0人の月分は、自動の計算の結果を残さず帯も出さない（印なし・印あり） */
    for (const pth of ['payroll.html', 'payroll.html?ym=2026-11&from=kintai']) {
      const z = await open({ tab: 'run', start: 'none', noProfiles: true, path: pth });
      await waitRun(z.page); await z.page.waitForTimeout(500);
      t('(反証 0人) ' + (/from/.test(pth) ? '印あり' : '印なし') + ': 計算できる人が0人なら帯なし・段は「計算 次はここ」・塗りは「計算する」・まだ計算していません', !(await band(z.page)) && await steps(z.page) === 'dctt' && JSON.stringify(await priAct(z.page)) === '["compute"]' && /まだ計算していません/.test(await z.page.textContent('#p-main')), [await steps(z.page), await priAct(z.page)]);
      await z.ctx.close();
    }
    /* 反証レビュー（小）: 保存していない計算を出している間は、給与明細のタブに「まだ保存していない計算の数字」の帯（紙に出さない） */
    const sb = await open({ tab: 'run', start: 'none' });
    await waitRun(sb.page); await sb.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    await sb.page.click('.tabs [data-tab="slip"]');
    const slipBand = await sb.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#p-main .band')).find((x) => /まだ保存していない計算の数字/.test(x.textContent)); return b ? { cls: b.className, role: b.getAttribute('role'), text: b.textContent } : null; });
    t('(反証 明細) 自動の計算の直後は、給与明細のタブに「まだ保存していない計算」の帯（warn・role=status・紙に出さない）', !!slipBand && /band warn/.test(slipBand.cls) && /no-print/.test(slipBand.cls) && slipBand.role === 'status' && slipBand.text === 'この明細は、まだ保存していない計算の数字です。「今月の給与」で下書き保存をしてから印刷・配布してください。', slipBand);
    await sb.page.emulateMedia({ media: 'print' });
    t('(反証 明細) 紙（印刷の見え方）には帯が出ない', await sb.page.evaluate(() => { const b = Array.from(document.querySelectorAll('#p-main .band')).find((x) => /まだ保存していない計算の数字/.test(x.textContent)); return !b || !b.getClientRects().length || getComputedStyle(b).display === 'none' || !b.offsetParent; }));
    await sb.page.emulateMedia({ media: 'screen' });
    await sb.page.click('.tabs [data-tab="run"]');
    await sb.page.click('[data-act="save"]');
    await sb.page.waitForFunction(() => { const x = document.querySelector('[data-act="confirm"]'); return x && !x.disabled; }, null, { timeout: 10000 });
    await sb.page.click('.tabs [data-tab="slip"]');
    t('(反証 明細) 下書き保存の後は帯を出さない', !(await sb.page.evaluate(() => /まだ保存していない計算の数字/.test(document.getElementById('p-main').textContent))));
    await sb.ctx.close();
  }
  /* 本番と同じく暗証番号の画面を通る: 鍵を開けるまでは計算せず、開けた後に1回だけ計算する。鍵をかけて開け直しても計算し直さず、帯は消える */
  {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    const pinCalls = [];
    const pinRoute = { match: /\/rest\/v1\/rpc\/payroll_pin_(status|unlock|touch|lock)$/, handle: (route) => {
      const req = route.request();
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const nm = /payroll_pin_([a-z]+)$/.exec(req.url())[1]; pinCalls.push(nm);
      const body = nm === 'status' ? { set: true, admin: true, locked_until: null } : nm === 'unlock' ? { ok: true } : nm === 'touch' ? { unlocked: true } : { ok: true };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    } };
    const k = await open({ tab: 'slip', start: 'none', path: 'payroll.html?ym=2026-11&from=kintai', extraRoutes: [pinRoute] });
    await k.page.waitForSelector('#p-pin', { timeout: 15000 });
    t('鍵: 暗証番号の画面の間は計算しない（中身を出さない）・URL から from を外してある', await k.page.evaluate(() => document.getElementById('p-app').hidden) && !k.routes.calls.some((c) => c.name === 'payroll_bootstrap') && await k.page.evaluate(() => location.search) === '');
    await k.page.fill('#p-pin', '2468');
    await k.page.click('[data-act="pin-open"]');
    await waitRun(k.page);
    await k.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    t('鍵: 開けた後に1回だけ自動で計算し、受け取りの帯（今月の給与のタブ）', (await k.page.locator('details.it').count()) === 10 && /^勤怠管理から 10 人分/.test((await band(k.page) || {}).text || '') && await k.page.evaluate(() => document.querySelector('.tabs [aria-selected="true"]').getAttribute('data-tab')) === 'run');
    await k.page.click('#p-lock');
    await k.page.waitForSelector('#p-pin', { timeout: 10000 });
    await k.page.fill('#p-pin', '2468');
    await k.page.click('[data-act="pin-open"]');
    await waitRun(k.page);
    await k.page.waitForTimeout(300);
    /* 反証レビュー（2026-11-26）で変えた: 自動の計算は開け直しで持ち越さず、保存した物が無いので印なしの自動の計算をもう一度（勤怠管理から受け取った帯は二度出ない） */
    t('鍵: かけて開け直すと、自動の計算は持ち越さず印なしでもう一度計算する（受け取りの帯は出ない・保存と確定の関数を呼ばない）', /^締めた勤怠 10 人分を読み込み/.test(((await band(k.page)) || {}).text || '') && (await k.page.locator('details.it').count()) === 10 && JSON.stringify(await priAct(k.page)) === '["save"]' && saveCalls(k) === 0, pinCalls);
    t('鍵: 画面のエラー 0', k.errors.length === 0, k.errors);
    await k.ctx.close();
    /* (i) 印なしでも鍵の画面の間は計算せず、開けた後に1回だけ */
    const k2 = await open({ tab: 'run', start: 'none', extraRoutes: [pinRoute] });
    await k2.page.waitForSelector('#p-pin', { timeout: 15000 });
    t('(i) 印なし: 鍵の画面の間は計算しない（読み込みもしない）', await k2.page.evaluate(() => document.getElementById('p-app').hidden) && !k2.routes.calls.some((c) => c.name === 'payroll_bootstrap'));
    await k2.page.fill('#p-pin', '2468'); await k2.page.click('[data-act="pin-open"]');
    await waitRun(k2.page);
    await k2.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    t('(i) 印なし: 鍵を開けた後に1回だけ計算する（印なしの帯）', /^締めた勤怠 10 人分を読み込み/.test((await band(k2.page)).text) && (await k2.page.locator('details.it').count()) === 10);
    await k2.page.click('#p-lock'); await k2.page.waitForSelector('#p-pin', { timeout: 10000 });
    await k2.page.fill('#p-pin', '2468'); await k2.page.click('[data-act="pin-open"]');
    await waitRun(k2.page); await k2.page.waitForTimeout(300);
    t('(i) 印なし: 鍵をかけて開け直すと、自動の計算は持ち越さずもう一度計算する（保存と確定は呼ばない）', /^締めた勤怠 10 人分を読み込み/.test(((await band(k2.page)) || {}).text || '') && (await k2.page.locator('details.it').count()) === 10 && saveCalls(k2) === 0);
    await k2.ctx.close();
  }
  /* 幅320・390・768・1280 と文字200%（ui-check と同じ見方: 根の字の大きさを 200% にする）で帯がはみ出さない */
  for (const [w, z] of [[320, 1], [390, 1], [768, 1], [1280, 1], [320, 2], [390, 2], [1280, 2]]) {
    const q = await open({ tab: 'run', start: 'none', viewport: { width: w, height: 900 }, path: 'payroll.html?ym=2026-11&from=kintai' });
    await waitRun(q.page);
    await q.page.waitForSelector('#p-main .kin-band', { timeout: 10000 });
    if (z !== 1) await q.page.evaluate(() => document.documentElement.style.setProperty('font-size', '200%', 'important'));
    const ov = await q.page.evaluate(() => { const b = document.querySelector('#p-main .kin-band'); const r = b.getBoundingClientRect(); return { doc: document.documentElement.scrollWidth - window.innerWidth, right: r.right - window.innerWidth, fs: parseFloat(getComputedStyle(b).fontSize) }; });
    t('受け取りの帯: 幅' + w + (z !== 1 ? '・文字' + (z * 100) + '%' : '') + ' で横はみ出し 0・字 15px 以上', ov.doc <= 0 && ov.right <= 0.5 && ov.fs >= 15, ov);
    const sv = await q.page.evaluate(() => Array.from(document.querySelectorAll('#p-main .su-steps li')).map((li) => { const x = li.querySelector('.su-st-s'); return { fs: parseFloat(getComputedStyle(li).fontSize), sub: !!x && getComputedStyle(x).display !== 'none' && x.getBoundingClientRect().width > 0, top: Math.round(li.getBoundingClientRect().top) }; }));
    const vert = sv.length === 4 && sv.every((x, i) => i === 0 || x.top > sv[i - 1].top);
    t('手順の段: 幅' + w + (z !== 1 ? '・文字200%' : '') + ' で4段とも名前と状態が読める（字 15px 以上）' + (w <= 420 ? '・縦に並ぶ' : ''), sv.length === 4 && sv.every((x) => x.fs >= 15 && x.sub) && (w > 420 || vert), sv);
    if (w <= 700) {
      const rows = await q.page.evaluate(() => { const all = Array.from(document.querySelectorAll('details.it')); window.scrollTo(0, all[0].getBoundingClientRect().top + window.scrollY); const H = window.innerHeight; return { fit: all.filter((d) => { const b = d.getBoundingClientRect(); return b.top >= -1 && b.bottom <= H + 1; }).length, h: Math.round(all[0].querySelector('summary').getBoundingClientRect().height), over: document.documentElement.scrollWidth - window.innerWidth, small: Array.from(document.querySelectorAll('details.it > summary .num')).some((e) => parseFloat(getComputedStyle(e).fontSize) < 15) }; });
      t('一覧（幅' + w + (z !== 1 ? '・文字200%' : '') + '）: 横はみ出し 0・押す所 44px 以上・字 15px 以上' + (w === 390 && z === 1 ? '・390×900 に 10人全部が入る（直す前は5人・行の高さ 148px）' : ''), rows.over <= 0 && rows.h >= 44 && !rows.small && (!(w === 390 && z === 1) || rows.fit === 10), rows);
      if (w === 390) {
        /* 2026-11-27: 2行目は行の幅を使って間を空ける（隣どうし 12px 以上）・7桁も小見出しと同じ行・1行目は氏名・差引（17px）・札が右端・長い氏名でも欠けない・390×844 に10人 */
        const l2 = await q.page.evaluate(() => {
          const all = Array.from(document.querySelectorAll('details.it')), top0 = all[0].getBoundingClientRect().top;
          let minGap = 1e9; const wrapped = [];
          all.forEach((d) => {
            const s = d.querySelector('summary'), g = (l) => s.querySelector('.num[data-l="' + l + '"]').getBoundingClientRect();
            const a = g('総支給'), b = g('控除'), c = g('前月差');
            minGap = Math.min(minGap, b.left - a.right, c.left - b.right);
            [a, b, c].forEach((r, i) => { if (r.height > 26) wrapped.push(i); });
          });
          const f = all[0].querySelector('summary'), fr = f.getBoundingClientRect(), r = (sel) => f.querySelector(sel).getBoundingClientRect();
          const mid = (x) => (x.top + x.bottom) / 2, row1 = Math.abs(mid(r('.nm')) - mid(r('.num[data-l="差引"]'))) < 8 && Math.abs(mid(r('.tag')) - mid(r('.nm'))) < 8 && fr.right - r('.tag').right <= 6 && r('.num[data-l="差引"]').bottom < r('.num[data-l="総支給"]').top;
          const pRight = fr.right - r('.num[data-l="前月差"]').right, gLeft = r('.num[data-l="総支給"]').left - fr.left;
          const fit844 = all.filter((d) => d.getBoundingClientRect().bottom - top0 <= 844).length;
          const hs = all.map((d) => d.querySelector('summary').getBoundingClientRect().height);
          const s1 = all[1].querySelector('summary'); s1.querySelector('.nm').textContent = '見本見本見本見本見本';
          const sr = s1.getBoundingClientRect(), nt = s1.querySelector('.num[data-l="差引"]').getBoundingClientRect(), tg = s1.querySelector('.tag').getBoundingClientRect();
          const longOk = nt.right <= sr.right + 0.5 && tg.right <= sr.right + 0.5 && nt.right <= tg.left && nt.width > 40;
          return { minGap: Math.round(minGap), wrapped: wrapped.length, row1, pRight: Math.round(pRight), gLeft: Math.round(gLeft), fit844, maxH: Math.round(Math.max(...hs)), netFs: getComputedStyle(f.querySelector('.num[data-l="差引"]')).fontSize, longOk, over: document.documentElement.scrollWidth - window.innerWidth };
        });
        t('一覧の2行目（幅390' + (z !== 1 ? '・文字200%' : '') + '）: 隣どうしの間 12px 以上・7桁の総支給と前月差も折れない・総支給は左・前月差は右端', l2.minGap >= 12 && l2.wrapped === 0 && l2.gLeft <= 4 && l2.pRight <= 4, l2);
        t('一覧の1行目（幅390' + (z !== 1 ? '・文字200%' : '') + '）: 氏名・差引（17px）・警告の札が右端・全角10字の氏名でも差引と札が欠けない・横はみ出し 0', l2.row1 && l2.netFs === '17px' && l2.longOk && l2.over <= 0, l2);
        t('一覧（幅390' + (z !== 1 ? '・文字200%' : '') + '）: 390×844 に10人が入る（1人 68px まで）', l2.fit844 === 10 && l2.maxH <= 68, l2);
      }
    }
    if (w === 390 && z === 1) await shot(q.page, 'payroll.from-kintai.ph', false);
    await q.ctx.close();
  }
});

/* 確定後の手続き「所得税徴収高計算書」（2026-11-29 本人指示）: 納付書の欄の並び。賞与の行はカードを開いた時に1回だけ読む（一覧1回＋同じ暦月の確定した回の数）。
   描き直しでは読み直さず、閉じて開き直すとちょうど1巡だけ読む。賞与の関数の無い DB では「まだ使えません」と出し、ほかの行は出す。Enter で開いた時は、答えの描き直しの後も見出しに焦点が残る */
await scene_('所得税徴収高計算書（納付書の欄・賞与の行）', async () => {
  const waitR = async (pg) => { await waitApp(pg); await pg.waitForFunction(() => !/確かめています/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 }).catch(() => {}); await settle(pg); };
  const bItem = (sid, gross, tax) => ({ staff_id: sid, item: { taxable: gross, ins: {}, std: {} }, gross, social: 0, tax, deduct: tax, net: gross - tax, frozen: { name: '見本 ' + sid, prev_manual: null, confirmed: null } });
  const seed = (db) => {
    const R = (id, status) => ({ bonus_id: id, pay_date: id.slice(0, 10), title: '見本の賞与', status, config: {}, fingerprint: null, stale: false, bank_fp: {}, totals: {}, rev: 2, saved_at: null, confirmed_at: null, exported_at: null });
    db.bonus.runs['2026-11-20#1'] = R('2026-11-20#1', 'confirmed'); db.bonus.items['2026-11-20#1'] = [bItem('s-01', 300000, 12000), bItem('s-02', 0, 0)];
    db.bonus.runs['2026-11-30#1'] = R('2026-11-30#1', 'exported'); db.bonus.items['2026-11-30#1'] = [bItem('s-01', 50000, 2000), bItem('s-03', 100000, 4000)];
    db.bonus.runs['2026-11-25#1'] = R('2026-11-25#1', 'draft'); db.bonus.items['2026-11-25#1'] = [bItem('s-04', 999999, 99999)];
    db.bonus.runs['2026-12-01#1'] = R('2026-12-01#1', 'confirmed'); db.bonus.items['2026-12-01#1'] = [bItem('s-05', 1, 1)];
  };
  const o = await open({ tab: 'run', start: 'confirmed', bonus: true, seed });
  await waitR(o.page);
  const nB = () => o.routes.calls.filter((c) => c.name === 'payroll_bonus_bootstrap').length;
  const card = 'details.pl-card[data-plo="tax"]';
  const rows = () => o.page.evaluate((sel) => { const d = document.querySelector(sel); return d ? { open: d.open, rows: Array.from(d.querySelectorAll('tbody tr')).map((tr) => Array.from(tr.children).map((x) => x.textContent.trim()).join('|')) } : null; }, card);
  const n0 = nB();
  t('開く前は賞与を読まない', n0 === 0, n0);
  await o.page.click(card + ' > summary');
  await o.page.waitForFunction((sel) => /見本|人/.test((document.querySelector(sel + ' tbody tr:nth-child(2)') || {}).textContent || '') && !/読んでいます/.test(document.querySelector(sel).textContent), card, { timeout: 10000 });
  await settle(o.page);
  const r1 = await rows(), n1 = nB();
  t('開くと一覧1回＋同じ暦月の確定した回（2回）だけ読む（下書き・翌月の回は読まない）', n1 === 3 && o.routes.calls.filter((c) => c.name === 'payroll_bonus_bootstrap').map((c) => String(c.args.p_bonus_id)).sort().join() === '2026-11-20#1,2026-11-30#1,null', o.routes.calls.filter((c) => c.name === 'payroll_bonus_bootstrap').map((c) => c.args.p_bonus_id));
  t('答えの後もカードは開いたまま・賞与の行は 2026年11月30日・2 人・450,000 円・18,000 円', !!r1 && r1.open && r1.rows[1] === '賞与|2026年11月30日|2 人|450,000 円|18,000 円' && /^俸給、給料等\|2026年11月27日\|/.test(r1.rows[0]) && /^本税（納める額）\|/.test(r1.rows[4]), r1);
  await o.page.click('[data-act="pl-f"]'); await settle(o.page); await o.page.click('[data-act="pl-f"]'); await settle(o.page);
  t('描き直しでは読み直さない・開いたまま', nB() === 3 && (await rows()).open, nB());
  await o.page.click(card + ' > summary'); await o.page.waitForTimeout(200);
  await o.page.click(card + ' > summary');
  await o.page.waitForFunction((sel) => !/読んでいます/.test(document.querySelector(sel).textContent), card, { timeout: 10000 }); await settle(o.page);
  t('閉じて開き直すと、ちょうど1巡（3回）だけ増える', nB() === 6, nB());
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
  /* Enter で開いた時: 答えの描き直しの後も見出しに焦点 */
  const f = await open({ tab: 'run', start: 'confirmed', bonus: true, seed });
  await waitR(f.page);
  await f.page.focus(card + ' > summary'); await f.page.keyboard.press('Enter');
  await f.page.waitForFunction((sel) => { const d = document.querySelector(sel); return d && d.open && /450,000 円/.test(d.textContent); }, card, { timeout: 10000 }); await settle(f.page);
  t('Enter で開いた時: 答えの描き直しの後も所得税徴収高計算書の見出しに焦点がある', await f.page.evaluate((sel) => document.activeElement === document.querySelector(sel + ' > summary'), card));
  await f.ctx.close();
  /* 開いたまま賞与のタブで確定・確定の取り消しをして戻る（反証レビュー 2026-11-29）: 戻った時に開いたままのカードが読み直し、古い合計を出さない */
  const h = await open({ tab: 'run', start: 'confirmed', bonus: true });
  await waitR(h.page);
  const hp = h.page, bRow = () => hp.evaluate((sel) => { const tr = document.querySelector(sel + ' tbody tr:nth-child(2)'); return tr ? Array.from(tr.children).map((x) => x.textContent.trim()).join('|') : null; }, card);
  await hp.click(card + ' > summary');
  await hp.waitForFunction((sel) => /確定済みの賞与はありません/.test(document.querySelector(sel).textContent), card, { timeout: 10000 });
  t('戻る場面の前: この月の確定した賞与はまだ無い', /^賞与\|この月に支払った確定済みの賞与はありません。$/.test(await bRow()), await bRow());
  await hp.click('.tabs [data-tab="bonus"]');
  await hp.waitForSelector('[data-act="b-new"]', { timeout: 15000 });
  await hp.click('[data-act="b-new"]'); await hp.fill('#bn-date', '2026-11-26'); await hp.click('[data-act="b-new-go"]');
  await hp.waitForSelector('[data-act="b-compute"]', { timeout: 10000 });
  await hp.fill('#' + await hp.evaluate(() => document.querySelector('[data-bk="amt"][data-bsid="s-01"]').id), '300000');
  await fillZero(hp); await allNone(hp);
  await hp.click('[data-act="b-save"]');
  await hp.waitForFunction(() => { const b = document.querySelector('[data-act="b-confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  await hp.click('[data-act="b-confirm"]');
  if (await hp.locator('#bc-ack').count()) await hp.check('#bc-ack');
  await hp.click('[data-act="b-confirm-go"]');
  await hp.waitForFunction(() => /確定済み/.test(document.getElementById('p-main').textContent) && document.querySelector('[data-act="b-unconfirm"]'), null, { timeout: 10000 });
  await settle(hp);
  await hp.click('.tabs [data-tab="run"]');
  await hp.waitForFunction((sel) => { const d = document.querySelector(sel); return d && d.open && /300,000 円/.test(d.textContent); }, card, { timeout: 10000 }).catch(() => {});
  await settle(hp);
  const afterConf = await bRow();
  t('賞与のタブで確定して戻ると、開いたままのカードが読み直して賞与の行に出す（2026年11月26日・1 人・300,000 円）', /^賞与\|2026年11月26日\|1 人\|300,000 円\|[\d,]+ 円$/.test(afterConf || '') && await hp.evaluate((sel) => document.querySelector(sel).open, card), afterConf);
  await hp.click('.tabs [data-tab="bonus"]');
  await hp.waitForSelector('[data-act="b-unconfirm"]', { timeout: 15000 });
  await hp.click('[data-act="b-unconfirm"]'); await hp.fill('#bu-reason', '見本の直し'); await hp.click('[data-act="b-unconfirm-go"]');
  await hp.waitForSelector('[data-act="b-compute"]', { timeout: 10000 });
  await settle(hp);
  await hp.click('.tabs [data-tab="run"]');
  await hp.waitForFunction((sel) => { const d = document.querySelector(sel); return d && d.open && /確定済みの賞与はありません/.test(d.textContent); }, card, { timeout: 10000 }).catch(() => {});
  await settle(hp);
  t('確定を取り消して戻ると、古い合計を出さず「確定済みの賞与はありません」に読み直す', /^賞与\|この月に支払った確定済みの賞与はありません。$/.test(await bRow() || ''), await bRow());
  await h.ctx.close();
  /* 賞与の関数の無い DB（0121 の前） */
  const g = await open({ tab: 'run', start: 'confirmed', noBonusDb: true });
  await waitR(g.page);
  await g.page.click(card + ' > summary');
  await g.page.waitForFunction((sel) => /まだ使えません/.test(document.querySelector(sel).textContent), card, { timeout: 10000 }).catch(() => {}); await settle(g.page);
  const r3 = await g.page.evaluate((sel) => document.querySelector(sel).textContent.replace(/\s+/g, ' '), card);
  t('賞与の関数の無い DB: 賞与の行に「読めませんでした（賞与はまだ使えません）」・俸給の行と本税（賞与を除いた額）は出す・画面のエラー 0', /賞与を読めませんでした（賞与はまだ使えません）/.test(r3) && /俸給、給料等2026年11月27日/.test(r3) && /賞与を除いた額/.test(r3) && g.errors.length === 0, { r3: r3.slice(0, 400), e: g.errors });
  await g.ctx.close();
});

/* 月途中の入退職の日割りと、期間の途中の改定（2026-12-21 事務職員の要望・推奨案で仮置き・統合 0242・0243）。
   s-02（時給 1,100）に 11/1 からの版（時給 1,300）を足す。s-04（月給）は 10/20 入職・s-05（月給）は 11/10 退職 */
await scene_('月途中の入退職の日割りと期間の途中の改定（設定が入の時）', async () => {
  const o = await open({ tab: 'run', start: 'none', seed: (db) => {
    Object.assign(db.settings.config, { mid_change: true, prorate_mode: 'hourly8' });
    const s2 = db.profiles.find((q) => q.staff_id === 's-02');
    db.profiles.push({ staff_id: 's-02', effective_from: '2026-11-01', rev: 1, data: Object.assign(JSON.parse(JSON.stringify(s2.data)), { base: 1300 }) });
    db.profiles.push({ staff_id: 's-02', effective_from: '2026-12-01', rev: 1, data: Object.assign(JSON.parse(JSON.stringify(s2.data)), { base: 1350 }) });
  } });
  const p = o.page;
  await waitApp(p);
  await p.waitForFunction(() => !/確かめています/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 }).catch(() => {});
  await settle(p);
  t('途中の版を読む口（payroll_profile_mid）を月分で読んだ', o.routes.calls.some((c) => c.name === 'payroll_profile_mid' && c.args.p_ym === YM));
  await p.click('[data-act="compute"]');
  await p.waitForSelector('details.it[data-sid="s-02"]');
  await p.click('details.it[data-sid="s-02"] > summary');
  await p.waitForSelector('details.it[data-sid="s-02"] [data-act="adj"]');
  const b2 = (await p.textContent('details.it[data-sid="s-02"]')).replace(/\s+/g, '');
  t('時給が期間の途中で変わる月: 基本給の説明に 10/16〜10/31 と 11/1〜11/15 の区切りと、それぞれの時給（1,100・1,300）が出る',
    /10\/16〜10\/31：/.test(b2) && /11\/1〜11\/15：/.test(b2) && /1100/.test(b2.replace(/,/g, '')) && /1300/.test(b2.replace(/,/g, '')), b2.slice(0, 400));
  t('先の日付の版（12/1〜）はこの月の計算に入らない', !/1350/.test(b2.replace(/,/g, '')));
  await shot(p, 'payroll.mid.s02');
  await p.click('details.it[data-sid="s-04"] > summary');
  await p.waitForSelector('details.it[data-sid="s-04"] [data-act="adj"]');
  const b4 = (await p.textContent('details.it[data-sid="s-04"]')).replace(/\s+/g, '');
  t('入職が期間の途中の月給の人: 基本給は「入職・退職の月 時給…×働いた時間」の説明で出る', /入職・退職の月時給/.test(b4) && /働いた時間/.test(b4), b4.slice(0, 400));
  await p.click('details.it[data-sid="s-05"] > summary');
  await p.waitForSelector('details.it[data-sid="s-05"] [data-act="adj"]');
  const b5 = (await p.textContent('details.it[data-sid="s-05"]')).replace(/\s+/g, '');
  t('退職が期間の途中の月給の人: 基本給は「入職・退職の月 時給…×働いた時間」の説明で出る', /入職・退職の月時給/.test(b5) && /働いた時間/.test(b5), b5.slice(0, 400));
  await shot(p, 'payroll.mid.run');
  /* 「直す」の窓: 改定の履歴（新しい順）と、期間の途中の日の欄 */
  await p.click('[data-tab="profile"]');
  await p.click('[data-act="prof"][data-sid="s-02"]');
  await p.waitForSelector('#p-dlg[open] #f-reason');
  const dl = (await p.textContent('#p-dlg')).replace(/\s+/g, ' ');
  t('「直す」の窓に改定の履歴が新しい順（12月1日〜 時給1,350円（これから）→ 11月1日〜 時給1,300円 → …）で出る',
    /改定の履歴（新しい順）/.test(dl) && dl.indexOf('12月1日〜 時給 1,350円（これから）') >= 0 && dl.indexOf('12月1日〜') < dl.indexOf('11月1日〜 時給 1,300円') && o.routes.calls.some((c) => c.name === 'payroll_profile_hist' && c.args.p_staff_id === 's-02'), dl.slice(0, 600));
  t('「直す」の窓に期間の途中の日から始める欄（f-fromd）がある', (await p.locator('#p-dlg #f-fromd').count()) === 1);
  await shot(p, 'payroll.mid.dlg', false);
  t('改定日の欄は空で開く（「設定を変える日」の選びを黙って上書きしない）', await p.inputValue('#p-dlg #f-fromd') === '');
  /* 窓の中身は 11/1 からの版。改定日を空のまま（期間の初日 10/16）で保存すると、新しい時給を前の日へ写すので止める（反証レビュー 2026-12-21） */
  const putsBefore = o.routes.calls.filter((c) => c.name === 'payroll_profile_put').length;
  await p.fill('#f-reason', '見本の直し');
  await p.click('[data-act="prof-go"]');
  const gm = await sud(p);
  t('窓に出ている版より前の日には保存しない（知らせて送らない）', /それより前の日/.test(gm) && o.routes.calls.filter((c) => c.name === 'payroll_profile_put').length === putsBefore, gm);
  await p.fill('#f-fromd', '2026-12-01');
  await p.click('[data-act="prof-go"]');
  const gm2 = await sud(p);
  t('窓に出ていない先の版（12/1〜）の日には保存しない', /すでにあり、この窓には出ていません/.test(gm2) && o.routes.calls.filter((c) => c.name === 'payroll_profile_put').length === putsBefore, gm2);
  await p.keyboard.press('Escape');
  await sud(p, 'ok', 3000);   /* 入れた理由があるので「閉じますか」の確かめに答える */
  await p.waitForFunction(() => !document.getElementById('p-dlg').open, null, { timeout: 5000 });
  await p.click('[data-tab="settings"]');
  await p.waitForSelector('#s-pro');
  t('設定のタブに「日割りと期間の途中の改定」の区画（日割りの数え方・期間の途中の改定）があり、入の値が出る',
    /日割りと期間の途中の改定/.test(await p.textContent('#p-main')) && await p.inputValue('#s-pro') === 'hourly8' && await p.isChecked('#s-mid'));
  await shot(p, 'payroll.mid.settings');
  /* 月額の分け方を「半分ずつ」にして保存できる（2026-12-23・統合 0254） */
  t('設定に「改定の月の、月給・月額の手当の分け方」があり、鍵の無い設定は「所定労働日数の比」で開く', await p.inputValue('#s-midf') === 'days');
  await p.selectOption('#s-midf', 'half');
  await p.click('[data-act="set-go"]');
  await p.waitForFunction(() => { const e = document.querySelector('#s-midf'); return e && e.value === 'half'; }, null, { timeout: 10000 });
  await settle(p);
  const sp = o.routes.calls.filter((c) => c.name === 'payroll_settings_put').pop();
  t('「半分ずつ」は設定の鍵 mid_fixed＝half で保存し、日割りと改定の2つの鍵は今までどおり', !!sp && sp.args.p_config.mid_fixed === 'half' && sp.args.p_config.mid_change === true && sp.args.p_config.prorate_mode === 'hourly8' && o.routes.db.settings.config.mid_fixed === 'half', sp && sp.args.p_config);
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
  /* 設定が切（既定）の時は途中の版を読まず、窓に日付の欄を出さない */
  const g = await open({ tab: 'run', start: 'none' });
  await waitApp(g.page); await settle(g.page);
  t('設定が切の時は途中の版を読まない', !g.routes.calls.some((c) => c.name === 'payroll_profile_mid'));
  await g.page.click('[data-tab="profile"]');
  await g.page.click('[data-act="prof"][data-sid="s-02"]');
  await g.page.waitForSelector('#p-dlg[open] #f-reason');
  t('設定が切の時は窓に期間の途中の日の欄を出さない', (await g.page.locator('#p-dlg #f-fromd').count()) === 0);
  t('設定が切でも画面のエラー 0', g.errors.length === 0, g.errors);
  await g.ctx.close();
  /* 設定を切に戻した後も途中の版が残っている月分は、その人を黙って初日の版で払わず、知らせて確定を止める（反証レビュー 2026-12-21） */
  const q = await open({ tab: 'run', start: 'none', seed: (db) => {
    const s2 = db.profiles.find((x) => x.staff_id === 's-02');
    db.profiles.push({ staff_id: 's-02', effective_from: '2026-11-01', rev: 1, data: Object.assign(JSON.parse(JSON.stringify(s2.data)), { base: 1300 }) });
  } });
  await waitApp(q.page);
  await q.page.waitForFunction(() => !/確かめています/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 }).catch(() => {});
  await settle(q.page);
  await q.page.click('[data-act="compute"]');
  await q.page.waitForSelector('details.it[data-sid="s-02"]');
  await q.page.click('details.it[data-sid="s-02"] > summary');
  await q.page.waitForSelector('details.it[data-sid="s-02"] [data-act="adj"]');
  t('設定が切でも途中の版がある人には「期間の途中の改定を使う」が切の知らせが出る', /期間の途中の改定を使う」が切/.test(await q.page.textContent('details.it[data-sid="s-02"]')));
  t('設定が切でも途中の版がある月分は、途中の版を読んだ（その人を見分けるため）', q.routes.calls.some((c) => c.name === 'payroll_profile_mid'));
  t('設定が切で途中の版がある時も画面のエラー 0', q.errors.length === 0, q.errors);
  await q.ctx.close();
});

/* 残業の分け方（1.0倍で数える時間・改定日の後の時間）と、雇用保険に数える交通費の調整（本人指示 2026-12-23・統合 0254） */
await scene_('残業の分け方と、雇用保険に数える交通費の調整', async () => {
  const o = await open({ tab: 'run', start: 'none', seed: (db) => {
    Object.assign(db.settings.config, { mid_change: true, mid_fixed: 'half' });
    const s2 = db.profiles.find((q) => q.staff_id === 's-02');
    db.profiles.push({ staff_id: 's-02', effective_from: '2026-11-01', rev: 1, data: Object.assign(JSON.parse(JSON.stringify(s2.data)), { base: 1300 }) });
  } });
  const p = o.page, card = (s) => 'details.it[data-sid="' + s + '"]';
  await waitApp(p);
  await p.waitForFunction(() => !/確かめています/.test(document.getElementById('p-main').textContent), null, { timeout: 15000 }).catch(() => {});
  await settle(p);
  await p.click('[data-act="compute"]');
  await p.waitForSelector(card('s-01'));
  await p.click(card('s-01') + ' > summary');
  await p.waitForSelector(card('s-01') + ' [data-act="split"]');
  await p.click(card('s-10') + ' > summary', { timeout: 1500 }).catch(() => {});   /* 無い時は待たずに進む（待ちを付けないと30秒待つ） */
  t('役員には「残業の分け方」のボタンを出さない', await p.evaluate(() => { const b = [...document.querySelectorAll('details.it')].filter((d) => /役員/.test(d.querySelector('summary').textContent)); return b.length > 0 && b.every((d) => !d.querySelector('[data-act="split"]')); }));
  t('調整の隣に「残業の分け方を入れる」のボタンが出る', (await p.textContent(card('s-01') + ' [data-act="split"]')).trim() === '残業の分け方を入れる');
  await p.click(card('s-01') + ' [data-act="split"]');
  await p.waitForSelector('#p-dlg[open] #os-flat');
  t('改定の無い人の窓は、1.0倍で数える残業と理由の2つの欄だけ', (await p.locator('#p-dlg #os-after').count()) === 0 && (await p.locator('#p-dlg #os-reason').count()) === 1);
  await shot(p, 'payroll.split.dlg', false);
  await p.click('[data-act="split-go"]');
  t('時間が空だと入れない', /時間を1つ以上入れてください/.test(await sud(p)) && await p.evaluate(() => document.getElementById('p-dlg').open));
  await p.fill('#os-flat', 'abc'); await p.click('[data-act="split-go"]');
  t('読めない時間は知らせて止め、その欄に印を付ける', /16・1\.5・1:30/.test(await sud(p)) && await p.getAttribute('#os-flat', 'aria-invalid') === 'true');
  await p.fill('#os-flat', '1:30'); await p.click('[data-act="split-go"]');
  t('理由が無いと入れない', /理由を書いてください/.test(await sud(p)));
  await p.fill('#os-reason', '見本の理由'); await p.click('[data-act="split-go"]');
  await p.waitForFunction((s) => /残業の分け方：1\.0倍で数える残業 1時間30分/.test((document.querySelector(s) || {}).textContent || ''), card('s-01'), { timeout: 10000 });
  t('入れると計算し直し、時間で一覧に出る（金額の 0 円は出さない）・ボタンは「直す」に変わる', !/残業の分け方[^（]*0 円/.test(await p.textContent(card('s-01'))) && (await p.textContent(card('s-01') + ' [data-act="split"]')).trim() === '残業の分け方を直す');
  await p.click(card('s-01') + ' [data-act="split"]');
  await p.waitForSelector('#p-dlg[open] #os-flat');
  t('直す時は前に入れた時間と理由が入って開く', await p.inputValue('#os-flat') === '1:30' && await p.inputValue('#os-reason') === '見本の理由');
  await p.fill('#os-flat', '0'); await p.click('[data-act="split-go"]');
  await p.waitForFunction((s) => /1\.0倍で数える残業 0時間/.test((document.querySelector(s) || {}).textContent || ''), card('s-01'), { timeout: 10000 });
  t('直しは置き換えで、2件にならない', (await p.locator(card('s-01') + ' [data-act="adj-del"]').count()) === 1);
  /* 交通費の調整: 雇用保険料が増え、課税対象は変わらない */
  const yen_ = async (nm) => p.evaluate(([s, n]) => { const r = [...document.querySelectorAll(s + ' tbody tr')].find((tr) => (tr.children[0] || {}).textContent.trim() === n); return r ? Number(r.children[2].textContent.replace(/[^\d-]/g, '')) : null; }, [card('s-01'), nm]);
  const e0 = await yen_('雇用保険料');
  await p.click(card('s-01') + ' [data-act="adj"]');
  await p.selectOption('#a-kind', 'pay_commute'); await p.fill('#a-name', '交通費'); await p.fill('#a-amt', '10000'); await p.fill('#a-reason', '見本の理由');
  await p.click('[data-act="adj-go"]');
  await p.waitForFunction((s) => /：交通費 10,000 円/.test((document.querySelector(s) || {}).textContent || ''), card('s-01'), { timeout: 10000 });
  const e1 = await yen_('雇用保険料');
  t('交通費の調整 10,000円で雇用保険料が 50円増える（率 5/1000）', e0 !== null && e1 - e0 === 50, { e0, e1 });
  /* 期間の途中の改定がある人 */
  await p.click(card('s-02') + ' > summary');
  await p.waitForSelector(card('s-02') + ' [data-act="split"]');
  await p.click(card('s-02') + ' [data-act="split"]');
  await p.waitForSelector('#p-dlg[open] #os-after');
  t('改定のある時給の人の窓には、改定日（11/1）からの残業・そのうち1.0倍・所定内の欄も出る', /改定日 11\/1 からの残業/.test(await p.textContent('#p-dlg')) && (await p.locator('#p-dlg #os-fafter').count()) === 1 && (await p.locator('#p-dlg #os-wafter').count()) === 1);
  await shot(p, 'payroll.split.dlg-mid', false);
  await p.fill('#os-after', '1'); await p.fill('#os-fafter', '2'); await p.fill('#os-reason', '見本の理由'); await p.click('[data-act="split-go"]');
  t('1.0倍の時間が改定日からの残業より長い時は入れない', /より長くできません/.test(await sud(p)));
  await p.fill('#os-fafter', ''); await p.click('[data-act="split-go"]');
  await p.waitForFunction((s) => /改定日の後の残業 1時間/.test((document.querySelector(s) || {}).textContent || ''), card('s-02'), { timeout: 10000 });
  await shot(p, 'payroll.split.run');
  await p.click('[data-act="save"]');
  await p.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 10000 });
  const sv = o.routes.calls.filter((c) => c.name === 'payroll_run_save').pop(), a1 = sv.args.p_items.find((x) => x.staff_id === 's-01').adjustments, a2 = sv.args.p_items.find((x) => x.staff_id === 's-02').adjustments;
  t('下書き保存に、分け方は金額 0・分の整数で、交通費は種類 pay_commute で入る', a1.length === 2 && a1[0].kind === 'ot_split' && a1[0].amount === 0 && a1[0].flat === 0 && a1[1].kind === 'pay_commute' && a1[1].amount === 10000 && a2[0].after === 60 && !('flat' in a2[0]) && a2[0].name === '残業の分け方（改定日 11/1）' && a1[0].name === '残業の分け方', { a1, a2 });
  await p.click('[data-act="confirm"]');
  t('確定の窓の「今月変わった設定と調整」にも時間で出る', /残業の分け方 改定日の後の残業 1時間/.test(await p.textContent('#p-dlg')));
  t('画面のエラー 0', o.errors.length === 0, o.errors);
  await o.ctx.close();
});

await browser.close();
await srv.close();
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
