/* check/staff_kyoka_e2e.mjs — 職員マスタの「介護福祉士の割合（通所）」の窓・A4 1枚の紙・メニューの札の控えを、本物の画面で通す（2026-12-31 新設・本人指示）
 *   node check/staff_kyoka_e2e.mjs [--shots <保存先>]
 * 材料は架空の職員10名（常勤・非常勤・通所と施設の兼務・職種を兼ねる方・取得日なし・取り込みの月）。Google の受け口と共通 DB は横取りし、外へは通信しない。
 * 期待値は決まりから手で出した数（下の「手計算」）。
 *
 * 手計算（28日の月の常勤の時間 9600分・30日 10285.71…分・31日 10628.57…分）
 *   1 甲 常勤 介護福祉士 9600（＋有休480＝上限で 常勤の時間まで）  2 乙 常勤 介護福祉士 9600   3 丙 常勤 資格なし 9600   4 丁 非常勤 介護福祉士 4800（有休480は入れない）
 *   5 戊 兼務（主は施設）介護福祉士 通所の分 2400   6 己 取得日なし 4800   7 庚 生活相談員・介護職員 資格なし 4800   8 辛 看護職員   9 壬 施設だけ   10 癸 2026-01-10 に取得 4800
 *   2026年2月（28日）: 総数 9600×3＋4800＋2400＋4800＋4800＋4800＝50400 → 5.25 → 5.2／介護福祉士 9600×2＋4800＋2400＋4800＝31200 → 3.25 → 3.2／3.2÷5.2＝61.5%
 *   2026年1月（31日）: 甲は 9600＋480＝10080。総数 50880÷10628.57＝4.78… → 4.7／癸はまだ数えない: 26880÷10628.57＝2.52… → 2.5／53.1%
 *   2025年12月（31日・取り込み）: 1月と同じ時間だが、戊は内訳が無く通所0 → 総数 48480 → 4.56… → 4.5／24480 → 2.30… → 2.3／51.1%
 *   合計 14.4 と 8.0 → 55.5%・月ごとの平均（61.5＋53.1＋51.1）÷3＝55.23… → 55.2%・直近3か月 55.5% → 50%の線の上 5.5（近くない） */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, pdfPages, ensureDir } from './lib.mjs';
import * as fx from './fixtures/staff-master.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = parseArgs(process.argv.slice(2));
const OUT = ensureDir(path.resolve(String(args.shots || path.join(repoDir, 'check/out/staff_kyoka'))));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + String(JSON.stringify(e)).slice(0, 700)); } }

const CW = (d) => [{ code: 'cw', acquiredOn: d }];
const DEF = [
  ['見本 甲', '介護職員', 'full_ded', 'day', CW('2015-04-01'), 9600, 480], ['見本 乙', '介護職員', 'full_ded', 'day', CW('2018-04-01'), 9600, 0],
  ['見本 丙', '介護職員', 'full_ded', 'day', [], 9600, 0], ['見本 丁', '介護職員', 'part_ded', 'day', CW('2019-04-01'), 4800, 480],
  ['見本 戊', '介護職員', 'full_con', 'facility', CW('2012-04-01'), 9600, 0], ['見本 己', '介護職員', 'part_ded', 'day', CW(''), 4800, 0],
  ['見本 庚', '生活相談員・介護職員', 'full_con', 'day', [], 4800, 0], ['見本 辛', '看護職員', 'part_ded', 'day', [], 4800, 0],
  ['見本 壬', '介護職員', 'full_ded', 'facility', CW('2012-04-01'), 9600, 0], ['見本 癸', '介護職員', 'part_ded', 'day', CW('2026-01-10'), 4800, 0],
];
const id = (i) => 'S00' + String(i + 1).padStart(2, '0');
const STAFF = DEF.map((d, i) => Object.assign(JSON.parse(JSON.stringify(fx.STAFF[0])), { id: id(i), legacyNo: 'A' + i, name: d[0], jobTitle: d[1], workStyle: d[2], primarySite: d[3], qualsJson: d[4],
  siteDay: d[3] === 'day' || i === 4, siteFacility: d[3] === 'facility', siteVisit: false, siteRatiosJson: {} }));
const MONTHS = [['2026-02', '2026-02-28'], ['2026-01', '2026-01-31'], ['2025-12', '2025-12-31']].map(([ym, to]) => ({ ym, from: ym + '-01', to }));
const ROWS = MONTHS.flatMap((m) => DEF.map((d, i) => ({ ym: m.ym, master_id: id(i), office: d[3], workMin: d[5], paidMin: d[6],
  byOffice: i === 4 && m.ym !== '2025-12' ? { facility: 7200, day: 2400 } : {}, imported: m.ym === '2025-12' })));

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const srv = await startServer(repoDir), browser = await loadPlaywright().chromium.launch();
async function openPage(o) {
  const op = Object.assign({ w: 1280, scheme: 'light', answer: { status: 200, body: { ok: true, months: MONTHS, rows: ROWS } } }, o), acts = [], calls = [], errs = [];
  const ctx = await browser.newContext({ viewport: { width: op.w, height: op.w < 700 ? 800 : 900 }, colorScheme: op.scheme, isMobile: !!op.touch, hasTouch: !!op.touch });
  await ctx.route(fx.match, (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { b = {}; }
    acts.push(b.action || 'ping');
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b.action === 'list' ? { ok: true, ver: 1, rows: STAFF } : fx.respond(b)) });
  });
  for (const rt of fx.routes) await ctx.route(rt.match, rt.handle);
  await ctx.route('**/rest/v1/rpc/kintai_actuals_get', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    calls.push(JSON.parse(route.request().postData() || '{}').p_n);
    return route.fulfill({ status: op.answer.status, contentType: 'application/json', headers: cors, body: JSON.stringify(op.answer.body) });
  });
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) if (localStorage.getItem(k) === null) localStorage.setItem(k, st[k]); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, fx.storage);
  const page = await ctx.newPage(); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errs.push(e.message));
  /* 日付は、4月〜2月の11か月がそろう3月に止める（直近の続いた3か月＝12月〜2月も数えられる） */
  await page.clock.setFixedTime(new Date('2026-03-20T10:00:00+09:00'));
  await page.goto(srv.url + '/staff-master.html');
  await page.waitForFunction(() => typeof ST === 'object' && ST && ST.loaded && typeof ACT === 'object' && (ACT.st === 'ok' || ACT.st === 'err'));
  await page.click('#tabIo');
  calls.length = 0;
  return { ctx, page, acts, calls, errs };
}
const cells = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s + ' tr')].map((r) => [...r.children].map((c) => c.textContent).join('|')), sel);

try {
  console.log('1. 窓と手計算');
  const { ctx, page, acts, calls, errs } = await openPage();
  await page.locator('#kyokaBtn').scrollIntoViewIfNeeded();
  await page.locator('.cd:has(#kyokaBtn)').screenshot({ path: path.join(OUT, 'box.png') });
  await page.click('#kyokaBtn');
  await page.waitForSelector('#kykTable table');
  t('12か月分を1回だけ読む', calls.join() === '12', calls);
  const rows = await cells(page, '#kykTable');
  t('見出しと11行と合計と平均', rows.length === 14, rows);
  t('2026年2月 5.2・3.2・61.5%・8人（未確認1・兼ねる1）', rows.some((r) => r.startsWith('2026年2月|5.2|3.2|61.5|8|1|1|')), rows);
  t('2026年1月 4.7・2.5・53.1%（1月10日に取った方はまだ数えない・常勤の有休は入る）', rows.some((r) => r.startsWith('2026年1月|4.7|2.5|53.1|8|1|1|')), rows);
  t('2025年12月 4.5・2.3・51.1%（取り込みの月・事業所の内訳なしの印）', rows.some((r) => r.startsWith('2025年12月|4.5|2.3|51.1|7|1|1|') && r.includes('事業所の内訳なし 7人')), rows);
  t('合計 14.4 と 8.0', rows.some((r) => /^合計.*\|14\.4\|8\.0\|/.test(r)), rows);
  const lines = await page.textContent('#kykLines');
  t('2つの出し方 55.5%・55.2% と、届出に使えない知らせと、直近3か月', lines.includes('55.5%') && lines.includes('55.2%') && lines.includes('11か月のうち3か月分だけの値です。届出には使えません') && lines.includes('50%の線を5.5ポイント上回っています'), lines);
  t('取得日の無い方（己）だけ氏名が出る', (await page.textContent('#kykNames')).includes('見本 己') && !(await page.textContent('#kykNames')).includes('見本 甲'));
  const due = JSON.parse(await page.evaluate(() => localStorage.getItem('stf_menu_due')));
  t('控えは数と日付だけ（50%の線・差5.5・近くない）', JSON.stringify(due) === '{"v":2,"stf":true,"day":"2026-03-20","pct":55.5,"line":50,"gap":5.5,"side":"over","near":false}', due);
  const lay = await page.evaluate(() => { const d = document.getElementById('kyokaDlg'), w = document.getElementById('kykTable'); return { dlg: d.scrollWidth - d.clientWidth, tbl: w.scrollWidth - w.clientWidth,
    fs: Math.min(...[...d.querySelectorAll('td,th,li,p,h2,h3,legend,label,button')].filter((e) => e.textContent).map((e) => parseFloat(getComputedStyle(e).fontSize))),
    tap: Math.min(...[...d.querySelectorAll('button,.seg label')].map((e) => e.getBoundingClientRect().height)) }; });
  t('PC で横にはみ出さない・字15px以上・押す所44px以上', lay.dlg <= 0 && lay.tbl <= 0 && lay.fs >= 15 && lay.tap >= 44, lay);
  await page.locator('#kyokaDlg').screenshot({ path: path.join(OUT, 'dialog.png') });
  await page.evaluate(() => { document.getElementById('kyokaDlg').scrollTop = 99999; });
  await page.locator('#kyokaDlg').screenshot({ path: path.join(OUT, 'dialog-bottom.png') });

  console.log('2. 紙');
  await page.click('#kykPrint'); await page.waitForFunction(() => window.__printed === 1);
  await page.emulateMedia({ media: 'print' });
  const pr = await page.evaluate(() => { const b = document.getElementById('kyoka-print'); return { text: b.innerText, min: Math.min(...[...b.querySelectorAll('*')].filter((e) => !e.children.length && e.textContent).map((e) => parseFloat(getComputedStyle(e).fontSize))) * 0.75, over: b.scrollWidth - b.clientWidth,
    other: [...document.body.children].filter((e) => e !== b && getComputedStyle(e).display !== 'none' && !/SCRIPT|STYLE/.test(e.tagName)).length }; });
  await page.emulateMedia({ media: null });
  await page.pdf({ path: path.join(OUT, 'paper.pdf'), preferCSSPageSize: true });
  t('A4 1ページ・字9pt以上・横にはみ出さない・ほかの物は刷らない', pdfPages(path.join(OUT, 'paper.pdf')) === 1 && pr.min >= 8.99 && pr.over <= 0 && pr.other === 0, { pages: pdfPages(path.join(OUT, 'paper.pdf')), min: pr.min, over: pr.over, other: pr.other });
  t('紙に氏名と職員の番号が無い・題・年度・印刷日・様式でない事がある', !/見本 [甲乙丙丁戊己庚辛壬癸]|S00\d\d/.test(pr.text) && !DEF.some((d) => pr.text.includes(d[0])) && ['介護福祉士の割合の根拠', '令和7年度', '印刷日：2026年3月20日', 'この紙は様式ではありません'].every((s) => pr.text.includes(s)), pr.text);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  t('印刷の後に紙が空・印が外れる', await page.evaluate(() => !document.getElementById('kyoka-print').textContent && !document.body.classList.contains('kyoka-print')));

  console.log('3. 操作');
  t('数えた月の多い今年度が選ばれている', await page.isChecked('#kykThis'));
  await page.click('label[for=kykPrev]');
  t('前年度に替わり、読み直さない・1か月も無いので刷れない', (await cells(page, '#kykTable'))[1].startsWith('2024年4月|—') && calls.length === 1 && await page.isDisabled('#kykPrint'));
  await page.click('label[for=kykThis]');
  await page.click('.kyk-who:has(#kykWho) summary');
  const who = await page.textContent('#kykWho');
  t('畳んだ欄に、数えた方8人・兼ねる方・数えなかった方（職種つき）が出る', who.includes('数えた方（8人）') && who.includes('見本 庚（生活相談員・介護職員）') && who.includes('見本 辛（看護職員）') && !who.includes('見本 壬'), who);
  await page.locator('.kyk-who:has(#kykWho)').scrollIntoViewIfNeeded(); await page.locator('#kyokaDlg').screenshot({ path: path.join(OUT, 'dialog-who.png') });
  /* 「A4で刷る」を通さずにブラウザの印刷をした時。氏名の節点（窓の中で「見本」を含む文字）が画面では出ていて、印刷では1つも出ない */
  const shown = () => page.evaluate(() => { const d = document.getElementById('kyokaDlg'), w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT), out = { names: 0, seen: 0, dlg: getComputedStyle(d).display };
    while (w.nextNode()) { const n = (w.currentNode.data.match(/見本 [甲乙丙丁戊己庚辛壬癸]/g) || []).length; out.names += n; if (w.currentNode.parentElement.getClientRects().length) out.seen += n; } return out; });
  const scr = await shown(); await page.emulateMedia({ media: 'print' }); const prn = await shown(); await page.emulateMedia({ media: null });
  t('窓を開いたままのブラウザの印刷に、氏名も窓も出ない（画面では出ている）', scr.names >= 10 && scr.seen === scr.names && prn.names === scr.names && prn.seen === 0 && prn.dlg === 'none', [scr, prn]);
  await page.click('#kykNames button');
  t('氏名を押すと窓が閉じて詳細が開く', await page.evaluate(() => !document.getElementById('kyokaDlg').open && document.getElementById('f_name').value === '見本 己'));
  /* 詳細の欄に取得日を入れた時に保存へ送る形（collect の qualsJson）を、数え方の部品がそのまま読める */
  t('詳細の欄に入れた取得日の形のまま数えられる', await page.evaluate(() => { document.getElementById('f_cwDate').value = '2020-04-01'; const q = collectForm().qualsJson; document.getElementById('f_cwDate').value = ''; return SvcKyokaCalc.qualAt(q, '2026-01') === 'yes' && SvcKyokaCalc.qualAt(q, '2020-04') === 'no'; }));
  await page.click('#tabIo'); await page.focus('#kyokaBtn'); await page.keyboard.press('Enter'); await page.waitForSelector('#kykTable table'); await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('kykTable').textContent);
  t('キーボードで開いて Esc で閉じ、ボタンへ戻る', await page.evaluate(() => !document.getElementById('kyokaDlg').open && document.activeElement.id === 'kyokaBtn' && !document.getElementById('kykTable').textContent));
  t('保存を送らない・画面の例外 0', !acts.some((x) => /save|set|delete|import/i.test(x)) && !errs.length, [acts, errs]);
  await ctx.close();

  /* いちばん長い紙: 11か月とも取り込み・締めの期間が暦の月と違う・どの線にも近い・取得日なし・兼務・職員マスタに無い方・事業所の分からない分・上限の方がいる */
  const YM = ['2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02'];
  const prev = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0'); };
  const full = await openPage({ answer: { status: 200, body: { ok: true, months: YM.map((ym) => ({ ym, from: prev(ym) + '-16', to: ym + '-15' })).reverse(),
    rows: YM.flatMap((ym) => DEF.map((d, i) => ({ ym, master_id: id(i), office: i === 1 ? null : d[3], workMin: d[5] + (i === 2 ? 6000 : 0), paidMin: d[6], byOffice: {}, imported: true })).concat({ ym, master_id: 'S0099', office: 'day', workMin: 4800, paidMin: 0, byOffice: {}, imported: true })) } } });
  await full.page.click('#kyokaBtn'); await full.page.waitForSelector('#kykTable table'); await full.page.click('#kykPrint'); await full.page.waitForFunction(() => window.__printed === 1);
  const ft = await full.page.evaluate(() => document.getElementById('kyoka-print').textContent);
  await full.page.setViewportSize({ width: 718, height: 900 }); await full.page.emulateMedia({ media: 'print' });   /* 718px＝190mm（紙の中の幅） */
  const hmm = await full.page.evaluate(() => document.getElementById('kyoka-print').getBoundingClientRect().height / 96 * 25.4); await full.page.emulateMedia({ media: null });
  await full.page.pdf({ path: path.join(OUT, 'paper-full.pdf'), preferCSSPageSize: true });
  t('11か月そろい、注記がいちばん多い紙も A4 1ページ・「届出には使えません」を出さない', pdfPages(path.join(OUT, 'paper-full.pdf')) === 1 && !ft.includes('使えません') && ft.includes('暦月でない') && hmm < 272, { hmm, pages: pdfPages(path.join(OUT, 'paper-full.pdf')), ft });
  console.log('    いちばん長い紙の高さ ' + hmm.toFixed(1) + 'mm（紙の中は 279mm）');
  /* 上の紙に、締めた月もある月へ手の数字を入れた時の2つの注意が足された紙 */
  await full.page.setViewportSize({ width: 1280, height: 900 }); await full.page.click('.kyk-who:has(#kykHand) summary');
  for (const m of ['2025-10', '2025-11', '2025-12']) { await full.page.fill('#kykHand_den_' + m, '3.7'); await full.page.fill('#kykHand_num_' + m, '1.4'); await full.page.selectOption('#kykHand_src_' + m, 'form'); }
  await full.page.click('#kykPrint'); await full.page.waitForFunction(() => window.__printed === 2);
  const f2 = await full.page.evaluate(() => document.getElementById('kyoka-print').textContent);
  await full.page.pdf({ path: path.join(OUT, 'paper-full-hand.pdf'), preferCSSPageSize: true });
  t('その紙に手で入れた月が混ざっても A4 1ページ', pdfPages(path.join(OUT, 'paper-full-hand.pdf')) === 1 && f2.includes('勤怠の締めた月もある月に、手で入れた数字を使っています'), f2);
  await full.ctx.close();

  /* アプリの外の月を手で入れる: 2025年4〜11月の8か月を入れると、締めた3か月と合わせて11か月がそろう。
     合計 14.4＋5.0×8＝54.4・8.0＋3.0×8＝32.0 → 平均 4.94…→4.9・2.90…→2.9・2.9÷4.9＝59.1% */
  console.log('3-2. アプリの外の月を手で入れる');
  const hd = await openPage();
  await hd.page.click('#kyokaBtn'); await hd.page.waitForSelector('#kykTable table'); await hd.page.click('.kyk-who:has(#kykHand) summary');
  for (const m of ['04', '05', '06', '07', '08', '09', '10', '11']) {
    await hd.page.fill('#kykHand_den_2025-' + m, '5.0'); await hd.page.fill('#kykHand_num_2025-' + m, '3.0'); await hd.page.selectOption('#kykHand_src_2025-' + m, 'plus');
  }
  const hl = await hd.page.textContent('#kykLines');
  t('8か月を入れると11か月がそろい、届出へ写す値が出る', hl.includes('届出へ写す値（11か月の平均）：介護職員 4.9人・うち介護福祉士 2.9人・割合 59.1%') && !hl.includes('使えません') && hl.includes('手で入れた月が8か月あります'), hl);
  const hf = await hd.page.evaluate(() => { const d = document.getElementById('kyokaDlg'); return { over: d.scrollWidth - d.clientWidth, h: Math.min(...[...d.querySelectorAll('#kykHand input,#kykHand select,#kykHand button')].map((e) => e.getBoundingClientRect().height)), fs: Math.min(...[...d.querySelectorAll('#kykHand input,#kykHand select,#kykHand td,#kykHand th')].map((e) => parseFloat(getComputedStyle(e).fontSize))) }; });
  t('手で入れる欄: 横にはみ出さない・押す所44px以上・字15px以上', hf.over <= 0 && hf.h >= 44 && hf.fs >= 15, hf);
  await hd.page.locator('#kykHand').scrollIntoViewIfNeeded(); await hd.page.locator('#kyokaDlg').screenshot({ path: path.join(OUT, 'hand.png') });
  await hd.page.evaluate(() => { document.getElementById('kyokaDlg').scrollTop = 0; }); await hd.page.locator('#kyokaDlg').screenshot({ path: path.join(OUT, 'hand-top.png') });
  await hd.page.click('#kykPrint'); await hd.page.waitForFunction(() => window.__printed === 1);
  const hp = await hd.page.evaluate(() => document.getElementById('kyoka-print').textContent);
  await hd.page.pdf({ path: path.join(OUT, 'paper-hand.pdf'), preferCSSPageSize: true });
  t('手で入れた月のある紙も A4 1ページ・印が出る', pdfPages(path.join(OUT, 'paper-hand.pdf')) === 1 && hp.includes('★手で入れた月（勤怠管理Plusの書き出し）') && hp.includes('届出へ写す値'), hp);
  t('保存を送らない・端末に残るのは数字と決まった語だけ・画面の例外 0', !hd.acts.some((x) => /save|set|delete|import/i.test(x)) && !hd.errs.length && await hd.page.evaluate(() => /^\{("2025-\d\d":\{"den":5,"num":3,"src":"plus"\},?){8}\}$/.test(localStorage.getItem('stf_kyoka_hand_v1'))), [hd.acts, hd.errs]);
  await hd.ctx.close();

  console.log('4. 読めない・狭い幅・暗い表示');
  const den = await openPage({ answer: { status: 403, body: { code: '42501', message: 'x' } } });
  await den.page.click('#kyokaBtn'); await den.page.waitForFunction(() => /確かめられません/.test(document.getElementById('kykState').textContent));
  t('見られないアカウント: 理由を出し、刷れない・控えを書かない', await den.page.evaluate(() => document.getElementById('kykPrint').disabled && document.getElementById('kykBody').hidden && localStorage.getItem('stf_menu_due') === null));
  await den.page.locator('#kyokaDlg').screenshot({ path: path.join(OUT, 'denied.png') });
  await den.ctx.close();
  const nar = await openPage({ w: 390, scheme: 'dark' });
  await nar.page.click('#kyokaBtn'); await nar.page.waitForSelector('#kykTable table');
  t('幅390・暗い表示: 窓は横にはみ出さない（表だけ横に送れる）', await nar.page.evaluate(() => { const d = document.getElementById('kyokaDlg'); return d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth; }));
  await nar.page.screenshot({ path: path.join(OUT, 'narrow-dark.png') });
  await nar.ctx.close();
  /* 文字を大きくした表示。195px は 390px の端末の 200%・root200 は文字だけ 200% */
  for (const [name, o] of [['PC', {}], ['390', { w: 390 }], ['195', { w: 195 }], ['390・文字200%', { w: 390, root: 1 }], ['195・タッチ', { w: 195, touch: true }], ['390・文字200%・タッチ', { w: 390, root: 1, touch: true }]]) {
    const z = await openPage(o);
    if (o.root) await z.page.evaluate(() => document.documentElement.style.setProperty('font-size', '200%', 'important'));
    const fit = (sels) => z.page.evaluate((ss) => ss.map((s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return { s, w: Math.round(r.width), h: Math.round(r.height), over: e.scrollWidth - e.clientWidth }; }), sels);
    const btn = await fit(['#kyokaBtn']);
    let opened = true; try { await z.page.click('#kyokaBtn', { timeout: 5000 }); await z.page.waitForSelector('#kykTable table'); } catch (e) { opened = false; }
    const box = opened ? await fit(['#kyokaDlg', '#kyokaDlg .fd-head', '#kykTtl', '#kykPrint', '#kykClose']) : [];
    t(name + ': 押して開け、ボタンと窓の見出しの字が切れない・題が縦並びにならない', opened && btn.concat(box).every((b) => b.over <= 0) && box[2].w >= 100 && box[3].h >= 44 && box[4].h >= 44, [opened, btn, box]);
    if (opened) await z.page.locator('#kyokaDlg').screenshot({ path: path.join(OUT, 'zoom-' + name.replace(/[・%]/g, '_') + '.png') });
    await z.ctx.close();
  }

  console.log('5. メニューの札（管理者）');
  const day = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await day.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (r) => r.abort());
  await day.route('**/su-sync-stale.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await day.route('**/su-auth.js*', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: `(function(){var S={SIGNED_OUT:'signed_out',DENIED:'denied',MFA_ENROLL:'mfa_enroll',MFA_VERIFY:'mfa_verify',OK:'ok',ERROR:'error'};
    var c={auth:{getSession:function(){return Promise.resolve({data:{session:{user:{id:'x'}}}});}},rpc:function(n){return Promise.resolve(n==='menu_get'?{data:{ok:true,role:'admin',config:null,updatedAt:null,name:''}}:{error:{code:'PGRST202',message:n}});},
      from:function(){var q={select:function(){return q;},eq:function(){return q;},order:function(){return q;},gte:function(){return q;},limit:function(){return Promise.resolve({data:[],error:null});}};return q;}};
    window.SUAuth={STATUS:S,ROLE_LABEL:{admin:'管理者',office:'事務所',field:'現場'},client:function(){return c;},check:function(){return Promise.resolve({status:S.OK,role:'admin',roleLabel:'',email:'kakuu@example.com',mfa:true,label:''});}};})();` }));
  await day.addInitScript(() => {
    localStorage.setItem('su_device_role', 'office'); localStorage.setItem('sb-jhbernqawjrzqwrmqrih-auth-token', '{"架空":"ログインの記録の印"}');
    localStorage.setItem('su_menu_v1', JSON.stringify({ role: 'admin', config: null, at: '2026-12-08T00:00:00Z' }));
    localStorage.setItem('stf_menu_due', JSON.stringify({ v: 2, stf: true, day: '2026-12-20', pct: 48, line: 50, gap: 2, side: 'under', near: true }));
  });
  const mp = await day.newPage(); await mp.clock.setFixedTime(new Date('2026-12-31T10:00:00+09:00'));
  await mp.goto(srv.url + '/index.html', { waitUntil: 'load' }); await mp.waitForTimeout(1200);
  const tag = await mp.evaluate(() => ({ tile: [...document.querySelectorAll('main a.tile[href="staff-master.html"] .due')].map((e) => e.textContent), other: [...document.querySelectorAll('main a.tile:not([href="staff-master.html"]) .due')].length,
    band: [...document.querySelectorAll('#todayBand:not([hidden]) li a')].filter((a) => a.getClientRects().length).map((a) => [a.getAttribute('href')].concat([...a.children].map((e) => e.textContent)).join('|')) }));
  t('職員マスタのタイルに札が付き、「今日やること」にも文が出る', tag.tile.includes('介護福祉士の割合 50%の線を2ポイント下回っています') && tag.band.filter((s) => s === 'staff-master.html|職員マスタ|介護福祉士の割合 50%の線を2ポイント下回っています').length === 1, tag);
  await mp.screenshot({ path: path.join(OUT, 'menu.png') });
  await day.close();
} finally { await browser.close(); await srv.close(); }
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
