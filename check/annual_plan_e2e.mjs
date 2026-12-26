/* check/annual_plan_e2e.mjs — 「委員会・研修・訓練」を本物の画面で通す試験（2026-12-26 新設・本人指示）
 *   node check/annual_plan_e2e.mjs [--shots <保存先>]
 * 材料は check/fixtures/annual-plan.mjs の架空の職員と架空の記録。共通 DB の口は材料の中の真似が答える（ネットへは出ない）。時計は 2026-01-14（2025年度）。
 * 確かめること: 年間の表と期限の順の一覧の切り替え・回の窓（研修の出欠の保存は番号だけ・委員会の予定）・開いた記録を自動で作らない・
 *   後から受けた記録（3問）・過去の記録・紙・見張りの控えとメニューの札・現場の端末と現場のアカウントの守り・口が無い時の帯。
 * ★架空データだけ。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, ensureDir, FIXED_TIME } from './lib.mjs';
import * as fx from './fixtures/annual-plan.mjs';
const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = parseArgs(process.argv.slice(2));
const OUT = ensureDir(path.resolve(String(args.shots || path.join(repoDir, 'check/out/annual_plan'))));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + String(JSON.stringify(e)).slice(0, 600)); } }
const NAMES = fx.STAFF.map((s) => s.name);
const srv = await startServer(repoDir), browser = await loadPlaywright().chromium.launch();

async function open(opt, file) {
  const log = [], ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  for (const rt of fx.routesFor(Object.assign({ log }, opt))) await ctx.route(rt.match, rt.handle);
  const st = Object.assign({}, fx.storage, opt.storage || {});
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, s[k]); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, st);
  const page = await ctx.newPage(), errs = [];
  page.setDefaultTimeout(15000); page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await page.clock.setFixedTime(FIXED_TIME);
  await page.goto(srv.url + '/' + (file || 'annual-plan.html'));
  return { page, ctx, log, errs, rpcs: () => log.filter((l) => !/^(sign|storage|acc_reports)/.test(l.name)).map((l) => l.name) };
}
const ready = (page) => page.waitForFunction(() => window.Anp && window.Anp.S.state === 'ok' && !document.getElementById('anp-app').hidden);
const text = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent : null; }, sel);

/* ── 1. 事務所: 年間の表が主・一覧へ切り替えられる ── */
console.log('1. 年間の表と期限の順の一覧');
const A1 = await open({ role: 'office' });
await ready(A1.page);
const v1 = await A1.page.evaluate(() => ({ year: !!document.getElementById('anp-year'), list: !!document.getElementById('anp-list'), rows: document.querySelectorAll('#anp-year tbody tr').length, done: document.querySelectorAll('#anp-year .cell.done').length, late: document.querySelectorAll('#anp-year .cell.late').length, sum: document.getElementById('anp-sum').textContent, fy: document.getElementById('anp-fy').textContent }));
t('はじめは年間の表（2025年度）で、開いた回と期限を過ぎた回が並ぶ', v1.year && !v1.list && v1.rows >= 15 && v1.done >= 5 && v1.late >= 5 && /2025年度/.test(v1.fy), v1);
t('まとめに 期限を過ぎて開いていない回・今月の予定・受けていない職員 の数が出る', /期限を過ぎて開いていない\s*\d+\s*回/.test(v1.sum) && /今月の予定\s*\d+\s*回/.test(v1.sum) && /受けていない職員\s*\d+\s*人/.test(v1.sum), v1.sum);
await A1.page.screenshot({ path: path.join(OUT, '1_year.png') });
await A1.page.click('#anp-sum .seg button:has-text("期限の順の一覧")');
await A1.page.waitForSelector('#anp-list');
const v2 = await A1.page.evaluate(() => ({ year: !!document.getElementById('anp-year'), heads: [...document.querySelectorAll('#anp-list tr.gh')].map((r) => r.textContent), first: document.querySelector('#anp-list tbody tr:not(.gh)').className, view: localStorage.getItem('anp_view') }));
t('一覧は期限を過ぎた回が上・選んだ表示だけを端末に残す', !v2.year && /期限を過ぎて開いていない/.test(v2.heads[0] || '') && /late/.test(v2.first) && v2.view === 'list', v2);
await A1.page.click('#anp-list .rowbtn >> nth=0');
await A1.page.waitForSelector('#anp-pane #anp-win-h');
t('一覧では、選んだ回が右の列に開く（一覧は残る）', await A1.page.evaluate(() => !!document.getElementById('anp-list') && !!document.querySelector('#anp-pane #anp-win-h')));
await A1.page.screenshot({ path: path.join(OUT, '2_list.png') });
await A1.page.click('#anp-sum .seg button:has-text("年間の表")');
await A1.page.waitForSelector('#anp-year');
t('年間の表へ戻せる', (await A1.page.evaluate(() => localStorage.getItem('anp_view'))) === 'table');
t('開いただけでは、開いた記録・予定を1件も作らない（保存は見張りの控えだけ）', A1.log.filter((l) => l.name === 'cmt_meet_put').length === 0 && A1.log.filter((l) => l.name === 'anp_put').every((l) => l.body.p_kind === 'watch'), A1.rpcs());
const w0 = A1.log.filter((l) => l.name === 'anp_put' && l.body.p_kind === 'watch');
t('見張りの控えは期限の日付と数だけ（氏名・番号を入れない）', w0.length === 1 && Array.isArray(w0[0].body.p_body.ses) && Object.keys(w0[0].body.p_body).sort().join() === 'asOf,ses,stf' && !/S000\d/.test(JSON.stringify(w0[0].body.p_body)) && NAMES.every((n) => JSON.stringify(w0[0].body.p_body).indexOf(n) < 0), w0.map((l) => l.body.p_body));

/* ── 2. 研修の回の窓: 出欠を直して保存 → 番号だけを送る ── */
console.log('2. 研修の回の窓');
await A1.page.click('#anp-year button[aria-label^="虐待防止の研修"]');
await A1.page.waitForSelector('#anp-win-h');
const w1 = await A1.page.evaluate(() => ({ h: document.getElementById('anp-win-h').textContent, notice: (document.querySelector('.draft') || {}).textContent || '', att: document.querySelectorAll('table[aria-label="出席と欠席"] tbody tr').length, secs: [...document.querySelectorAll('.sec > header h3')].map((x) => x.textContent) }));
t('窓に 開催の案内・資料の下書き・出席と欠席・議事録の下書き・決めたこと が並ぶ', /虐待防止の研修/.test(w1.h) && /【研修のお知らせ】/.test(w1.notice) && w1.att === 7 && ['開催の案内', '資料の下書き', '出席と欠席', '議事録の下書き', '決めたこと'].every((k) => w1.secs.some((s) => s.indexOf(k) >= 0)), w1);
await A1.page.screenshot({ path: path.join(OUT, '3_win.png'), fullPage: true });
await A1.page.click('button[aria-label="仮名 己 出席"]');
const n0 = A1.log.length;
await A1.page.click('button:has-text("開催した記録として保存")');
await A1.page.waitForFunction((n) => window.__n !== n && !document.querySelector('button[aria-label="仮名 己 出席"][aria-pressed="false"]'), n0);
await A1.page.waitForTimeout(400);
const p1 = A1.log.slice(n0).filter((l) => l.name === 'anp_put' && l.body.p_kind === 'held')[0];
t('保存した出欠は職員の番号だけ（氏名を対象・出席・後から受けた記録に入れない）', !!p1 && p1.body.p_id === 'rec0abuse00001' && p1.body.p_rev === 2 && p1.body.p_body.att.includes('S0006') && [p1.body.p_body.att, p1.body.p_body.tg, p1.body.p_body.late].every((x) => NAMES.every((n) => JSON.stringify(x).indexOf(n) < 0)), p1 && p1.body);
t('前に後から受けた方の記録を引き継ぐ', !!p1 && JSON.stringify(p1.body.p_body.late) === '[{"id":"S0004","on":"2025-07-02","ok":1}]', p1 && p1.body.p_body.late);

/* ── 3. 後から受けた記録（確かめの問い 3問） ── */
console.log('3. 後から受けた記録');
await A1.page.click('.sec button:has-text("資料と問いで受ける")');
await A1.page.waitForSelector('#anp-dlg[open]');
for (const a of ['問い 1 に ○', '問い 2 に ○', '問い 3 に ○']) await A1.page.click('#anp-dlg button[aria-label="' + a + '"]');
const n1 = A1.log.length;
await A1.page.click('#anp-dlg button:has-text("全部合ったら、受けた記録を残す")');
await A1.page.waitForTimeout(300);
t('1問でも違えば残さない（どの問いかを出す）', A1.log.slice(n1).filter((l) => l.name === 'anp_put').length === 0 && /合っていない問いがあります（1問目）/.test(await text(A1.page, '#anp-dlg .msg')), await text(A1.page, '#anp-dlg .msg'));
await A1.page.click('#anp-dlg button[aria-label="問い 1 に ×"]');
await A1.page.click('#anp-dlg button:has-text("全部合ったら、受けた記録を残す")');
await A1.page.waitForFunction(() => !document.querySelector('#anp-dlg[open]'));
const p2 = A1.log.slice(n1).filter((l) => l.name === 'anp_put' && l.body.p_kind === 'held')[0];
t('3問とも合った時だけ、番号と受けた日を足して残す', !!p2 && p2.body.p_id === 'rec0abuse00001' && p2.body.p_body.late.length === 2 && p2.body.p_body.late[1].id === 'S0007' && p2.body.p_body.late[1].on === '2026-01-14', p2 && p2.body.p_body.late);

/* ── 4. 委員会の回: 予定として保存（開いた記録にはしない） ── */
console.log('4. 委員会の予定');
await A1.page.click('.crumb button:has-text("年間の表へ")');
await A1.page.waitForSelector('#anp-year');
await A1.page.click('#anp-year button[aria-label^="感染対策委員会 9月"]');
await A1.page.waitForSelector('#anp-win-h');
const c1 = await A1.page.evaluate(() => ({ members: document.querySelectorAll('table[aria-label="出席と欠席"] tbody tr').length, agenda: [...document.querySelectorAll('.sec textarea')].map((x) => x.value).filter((v) => /感染/.test(v)).length, discuss: [...document.querySelectorAll('.sec textarea')].filter((x) => /開いた後に/.test(x.placeholder || '')).map((x) => x.value).join('|') }));
t('委員は職員マスタの今の委員会の欄から・議題の案だけ入り、話し合った事・決めた事は空', c1.members === 3 && c1.agenda === 1 && c1.discuss === '|', c1);
const n2 = A1.log.length;
await A1.page.click('button:has-text("開催した記録として保存")');
await A1.page.waitForTimeout(300);
t('日付・出席者・話し合った事の無い回は「開催した」で保存できない', A1.log.slice(n2).filter((l) => l.name === 'cmt_meet_put').length === 0, A1.log.slice(n2).map((l) => l.name));
await A1.page.fill('label.f:has-text("日付") input[type="date"]', '2026-02-05');
await A1.page.click('button:has-text("予定として保存")');
await A1.page.waitForFunction((n) => true, n2); await A1.page.waitForTimeout(500);
const p3 = A1.log.slice(n2).filter((l) => l.name === 'cmt_meet_put')[0];
t('予定は職員マスタの会議と同じ口へ、予定として保存する', !!p3 && p3.body.p_code === 'infection' && p3.body.p_status === 'plan' && p3.body.p_date === '2026-02-05' && p3.body.p_rev === 0, p3 && p3.body);
t('この間、開催した会議を1件も作っていない', A1.log.filter((l) => l.name === 'cmt_meet_put' && l.body.p_status === 'held').length === 0);

/* ── 5. 研修の受講・過去の記録・ひな形と回数 ── */
console.log('5. ほかのタブ');
await A1.page.click('.crumb button:has-text("年間の表へ")').catch(() => {});
await A1.page.click('#anp-tabs [data-tab="staff"]');
await A1.page.waitForSelector('#anp-staff');
const s1 = await A1.page.evaluate(() => ({ rows: [...document.querySelectorAll('#anp-staff tbody tr')].map((r) => r.querySelector('th').textContent), cells: [...document.querySelectorAll('#anp-staff tbody tr')].map((r) => r.children[2].textContent), nc: [...document.querySelectorAll('table[aria-label="新しく入った方に要る研修"] tr.gh')].map((r) => r.textContent) }));
t('受講の表は在籍のその事業所の職員だけ（退職した方・ほかの事業所だけの方は出ない）', s1.rows.length === 6 && !s1.rows.includes('退職 壬') && !s1.rows.includes('例示 戊'), s1.rows);
t('後から受けた方は受けた日が出る', s1.cells[s1.rows.indexOf('模擬 庚')].indexOf('1/14') >= 0 && s1.cells[s1.rows.indexOf('検証 丁')].indexOf('7/2') >= 0, s1.cells);
t('新しく入った方に要る研修が入職日つきで並ぶ', s1.nc.length === 2 && /練習 辛/.test(s1.nc.join()) && /2025年12月1日 入職/.test(s1.nc.join()), s1.nc);
await A1.page.screenshot({ path: path.join(OUT, '4_staff.png'), fullPage: true });
await A1.page.click('#anp-tabs [data-tab="past"]');
await A1.page.waitForSelector('table[aria-label="入れた過去の記録"]');
await A1.page.selectOption('label.f:has-text("種類") select', { label: '研修：虐待防止の研修' }).catch(async () => { await A1.page.evaluate(() => { const s = document.querySelector('label.f select'); const o = [...s.options].find((x) => /虐待防止の研修/.test(x.textContent)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); s.dispatchEvent(new Event('input', { bubbles: true })); }); });
await A1.page.fill('label.f:has-text("開いた日") input[type="date"]', '2025-04-22');
const n3 = A1.log.length;
await A1.page.click('button:has-text("入れる")');
await A1.page.waitForFunction(() => document.querySelectorAll('table[aria-label="入れた過去の記録"] tbody tr').length >= 2);
const p4 = A1.log.slice(n3).filter((l) => l.name === 'anp_put')[0];
t('過去の記録は 種類・開いた日 だけで入る', !!p4 && p4.body.p_kind === 'past' && p4.body.p_item === 't_abuse' && p4.body.p_date === '2025-04-22', p4 && p4.body);
await A1.page.click('#anp-tabs [data-tab="cfg"]');
await A1.page.waitForSelector('#anp-cfg');
const g1 = await A1.page.evaluate(() => ({ rows: document.querySelectorAll('#anp-cfg tbody tr').length, links: [...document.querySelectorAll('table.srcs a')].map((a) => a.href), checked: document.getElementById('anp-main').textContent.indexOf('確かめた日') >= 0, sel: document.querySelectorAll('#anp-cfg select').length }));
t('ひな形と回数: 回数を直せる欄と、もとにした資料の URL・確かめた日が出る', g1.rows >= 15 && g1.sel >= 10 && g1.links.length >= 6 && g1.links.every((u) => /^https:\/\//.test(u)) && g1.checked, g1);
await A1.page.selectOption('#anp-cfg tbody tr:has-text("虐待防止の研修") select >> nth=0', '2');
await A1.page.waitForTimeout(500);
const p5 = A1.log.filter((l) => l.name === 'anp_put' && l.body.p_kind === 'cfg').pop();
t('回数を直すと設定として保存する（事業所ごと）', !!p5 && p5.body.p_body.n && p5.body.p_body.n.t_abuse && p5.body.p_body.n.t_abuse.facility === 2, p5 && p5.body.p_body);

/* ── 6. 紙 ── */
console.log('6. 紙');
await A1.page.click('#anp-tabs [data-tab="plan"]');
await A1.page.waitForSelector('#anp-year');
await A1.page.click('#anp-sum button:has-text("年度の一覧を刷る")');
await A1.page.waitForSelector('#anp-print .anps-year', { state: 'attached' });
const pr = await A1.page.evaluate(() => ({ n: document.querySelectorAll('#anp-print .anps-year').length, printed: window.__printed || 0, cls: document.body.classList.contains('anp-printing'), top: (document.querySelector('#anp-print .anps-top') || {}).textContent || '', all: document.getElementById('anp-print').textContent }));
t('年度の一覧は全部の事業所を1つの紙に組み、右上に施設名と印刷日', pr.n === 1 && pr.printed === 1 && /2026年1月14日/.test(pr.top) && ['見本ホーム', '見本ヘルパー', '見本の里'].every((k) => pr.all.indexOf(k) >= 0) && /2025年度/.test(pr.all), { n: pr.n, printed: pr.printed, top: pr.top });
const pdf = await A1.page.pdf({ preferCSSPageSize: true });
t('紙に組める（PDF になる）', pdf.length > 5000, pdf.length);
t('画面のエラーが出ていない', A1.errs.length === 0, A1.errs);
await A1.ctx.close();

/* ── 7. メニューの札（管理者だけ） ── */
console.log('7. メニューの札');
const seedWatch = { ses: ['2025-06-30', '2025-09-30', '2026-03-31'], stf: { '2025-07-18': 2, '2026-02-01': 5 }, asOf: '2026-01-14' };
const M1 = await open({ role: 'admin' }, 'index.html');
await M1.page.evaluate(async (w) => { await fetch('https://jhbernqawjrzqwrmqrih.supabase.co/rest/v1/rpc/anp_put', { method: 'POST', body: JSON.stringify({ p_id: 'watch0main', p_kind: 'watch', p_item: 'watch', p_date: '', p_body: w, p_rev: 0, p_void: false }) }); }, seedWatch).catch(() => {});
await M1.page.reload();
const badge = await M1.page.waitForSelector('a.tile[href="annual-plan.html"] .anpdue', { timeout: 15000 }).then((e) => e.textContent()).catch(() => null);
t('管理者のメニューに、今日より前の期限だけを数えた札が出る', badge === '未開催2・未受講2', badge);
t('札は .due でない', await M1.page.evaluate(() => { const b = document.querySelector('a.tile[href="annual-plan.html"] .anpdue'); return !!b && !b.classList.contains('due'); }));
await M1.ctx.close();
const M2 = await open({ role: 'office' }, 'index.html');
await M2.page.waitForSelector('a.tile[href="annual-plan.html"]');
await M2.page.waitForTimeout(1500);
t('事務所の役割のメニューでは札の口を聞かない', M2.log.filter((l) => l.name === 'anp_badge').length === 0 && (await M2.page.evaluate(() => !document.querySelector('.anpdue'))));
await M2.ctx.close();

/* ── 8. 守り ── */
console.log('8. 守り');
const F1 = await open({ role: 'office', storage: { su_device_role: 'field' } });
await F1.page.waitForSelector('#anp-gate:not([hidden])');
await F1.page.waitForTimeout(800);
t('現場の端末では案内だけを出し、共通 DB を1回も読まない', /事務所のパソコンで使います/.test(await text(F1.page, '#anp-gate')) && F1.log.length === 0 && (await F1.page.evaluate(() => document.getElementById('anp-app').hidden)), F1.rpcs());
await F1.ctx.close();
const F2 = await open({ role: 'field' });
await F2.page.waitForTimeout(2500);
t('現場のアカウントでは開かず、この画面の口を読まない', (await F2.page.evaluate(() => document.getElementById('anp-app').hidden)) && F2.log.filter((l) => /^(anp_|cmt_meet_)/.test(l.name)).length === 0, F2.rpcs());
await F2.ctx.close();
const N1 = await open({ role: 'office', noDb: true });
await ready(N1.page);
const nd = await N1.page.evaluate(() => ({ band: document.getElementById('anp-band').textContent, year: !!document.getElementById('anp-year') }));
t('共通 DB に仕組みが無い間は「準備中」の帯を出し、ひな形と予定は見られる', /準備中/.test(nd.band) && nd.year, nd);
await N1.ctx.close();
const N2 = await open({ role: 'office', staffNotLive: true });
await ready(N2.page);
t('職員の名簿を読めない時も年間の表は出る', await N2.page.evaluate(() => !!document.getElementById('anp-year') && /職員/.test(document.getElementById('anp-band').textContent)), await text(N2.page, '#anp-band'));
await N2.ctx.close();

/* ── 11. 反証レビュー（2026-12-26）で見つけた場面 ── */
console.log('11. 反証レビューで見つけた場面');
const R1 = await open({ role: 'office' });
await ready(R1.page);
/* 確かめの窓は、開いてすぐのマウスの押下を受けない守りがある（時計を止めた試験では時間が進まない）ので、キーボードと同じ押し方（el.click）で答える */
const sud = async (page, ok) => { await page.waitForSelector('dialog.sud-dlg[open]'); await page.evaluate((sel) => document.querySelector(sel).click(), 'dialog.sud-dlg[open] .sud-btn' + (ok ? '.pri' : ':not(.pri)')); await page.waitForFunction(() => !document.querySelector('dialog.sud-dlg[open]')); };
/* 過去の記録（紙）の回は窓で開かない（開いて保存すると予定に書き換わり、メモが消えるため） */
await R1.page.click('#anp-year button[aria-label^="業務継続計画（BCP）の研修 9月"]');
await R1.page.waitForFunction(() => window.Anp.S.tab === 'past');
t('「過去の記録」で入れた回を年間の表で押すと、窓ではなく「過去の記録」のタブへ移る', await R1.page.evaluate(() => !document.getElementById('anp-win-h') && /「過去の記録」で入れた回/.test(document.getElementById('anp-band').textContent)), await text(R1.page, '#anp-band'));
await R1.page.click('#anp-tabs [data-tab="plan"]');
await R1.page.waitForSelector('#anp-year');
/* 開催した記録を予定に戻す時は、話し合った事が空でも必ず確かめる */
await R1.page.click('#anp-year button[aria-label^="消火・避難の訓練"][aria-label*="5月"]');
await R1.page.waitForSelector('#anp-win-h');
const r0 = R1.log.length;
await R1.page.click('button:has-text("予定として保存")');
await R1.page.waitForSelector('dialog.sud-dlg[open]');
const askText = await text(R1.page, 'dialog.sud-dlg[open] .sud-msg');
await sud(R1.page, false);
await R1.page.waitForTimeout(300);
t('開催した記録を「予定として保存」すると、中身に関わらず確かめが出て、やめれば何も送らない', /予定に戻すと、出欠・後から受けた記録/.test(askText || '') && R1.log.slice(r0).filter((l) => l.name === 'anp_put' && l.body.p_kind !== 'watch').length === 0, askText);
/* 保存していない入力がある時は、画面を離れる前に確かめる */
await R1.page.fill('label.f:has-text("場所") input', '2階の食堂');
t('入力の後は、再読み込み・タブを閉じる前に確かめる（beforeunload を止める）', await R1.page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return window.Anp.win.dirty() && e.defaultPrevented; }));
await R1.page.click('header.bar a.hdr-btn');
await R1.page.waitForSelector('dialog.sud-dlg[open]');
const leaveText = await text(R1.page, 'dialog.sud-dlg[open] .sud-msg');
await sud(R1.page, false);
await R1.page.waitForTimeout(200);
t('見出しの「← メニュー」も、入力がある時は確かめてから移る', /保存していない入力があります/.test(leaveText || '') && /annual-plan\.html/.test(R1.page.url()), [leaveText, R1.page.url()]);
/* ほかの端末が先に保存 → 「読み直す」の後は、入力を残したまま保存できる */
await R1.page.evaluate(() => window.Anp.rpc('anp_put', { p_id: 'rec0fire000001', p_kind: 'held', p_item: 'd_fire', p_date: '2025-05-20', p_body: { sites: ['facility'], content: '別の端末の保存', others: '外部の方' }, p_rev: 1, p_void: false }));
const r1 = R1.log.length;
await R1.page.click('button:has-text("開催した記録として保存")');
await R1.page.waitForFunction(() => /読み直す/.test(document.getElementById('anp-band').textContent));
t('版が食い違った保存は「保存しました」と出さず、「読み直す」を案内する', /先に保存/.test(await text(R1.page, '#anp-win-msg')) && !/保存しました/.test(await text(R1.page, '#anp-win-msg')), await text(R1.page, '#anp-win-msg'));
await R1.page.click('#anp-band button:has-text("読み直す")');
await ready(R1.page);
await R1.page.waitForSelector('#anp-win-h');
const keep = await R1.page.evaluate(() => ({ place: document.querySelector('label.f input[placeholder="例 会議室"]').value, msg: document.getElementById('anp-win-msg').textContent }));
t('読み直した後も窓の入力は残り、先に保存された事を知らせる', keep.place === '2階の食堂' && /先に保存していました/.test(keep.msg), keep);
await R1.page.click('button:has-text("開催した記録として保存")');
await R1.page.waitForFunction(() => /開催した記録を保存しました/.test(document.getElementById('anp-win-msg').textContent));
const p9 = R1.log.slice(r1).filter((l) => l.name === 'anp_put' && l.body.p_kind === 'held').pop();
t('読み直した後の保存は、新しい版で通る', !!p9 && p9.body.p_rev === 2 && p9.body.p_body.place === '2階の食堂', p9 && p9.body);
/* 対象外は確かめてから・表から戻せる */
await R1.page.click('#anp-tabs [data-tab="staff"]');
await R1.page.waitForSelector('#anp-staff');
const who = await R1.page.evaluate(() => document.querySelector('#anp-staff button[aria-label$="受けた日を入れる"]').getAttribute('aria-label'));
await R1.page.click('#anp-staff button[aria-label="' + who + '"]');
await R1.page.waitForSelector('#anp-dlg[open]');
const r2 = R1.log.length;
await R1.page.click('#anp-dlg button:has-text("この研修の対象外にする")');
await sud(R1.page, true);
await R1.page.waitForSelector('#anp-staff button[aria-label*="対象外（押すと対象に戻せます）"]');
const ex1 = R1.log.slice(r2).filter((l) => l.name === 'anp_put' && l.body.p_kind === 'cfg').pop();
await R1.page.click('#anp-staff button[aria-label*="対象外（押すと対象に戻せます）"]');
await sud(R1.page, true);
await R1.page.waitForFunction(() => !document.querySelector('#anp-staff button[aria-label*="対象外（押すと対象に戻せます）"]'));
const ex2 = R1.log.slice(r2).filter((l) => l.name === 'anp_put' && l.body.p_kind === 'cfg').pop();
const exN = (x) => x ? Object.keys(x.body.p_body.exempt || {}).reduce((a, k) => a + x.body.p_body.exempt[k].length, 0) : -1;
t('対象外は確かめてから入り、表の「対象外」を押すと対象に戻せる（番号だけを送る）', exN(ex1) === 1 && exN(ex2) === 0 && NAMES.every((n) => JSON.stringify(ex1.body.p_body).indexOf(n) < 0), [exN(ex1), exN(ex2)]);
t('この通しの間に、画面のエラーは無い', R1.errs.length === 0, R1.errs);
await R1.ctx.close();

/* ── 12. 職員マスタの「選択肢」で足した資格（記号だけが届く）を、選択肢の名前で見分ける（統合 0270・2026-12-26 本人の依頼） ── */
console.log('12. 選択肢で足した資格');
{
  const add = [
    fx.staffRow('S0101', '選択 甲', 'センタク コウ', '2024-04-01', 'f', ['x1'], []),   /* x1＝歯科衛生士（受けなくてよい） */
    fx.staffRow('S0102', '選択 乙', 'センタク オツ', '2024-04-01', 'f', ['x2'], []),   /* x2＝手話通訳（医療・福祉の資格でない） */
    fx.staffRow('S0103', '選択 丙', 'センタク ヘイ', '2024-04-01', 'f', ['x9'], []),   /* x9＝選択肢の表に無い記号 */
  ];
  const opts = [{ code: 'cw', label: '介護福祉士' }, { code: 'x1', label: '歯科衛生士' }, { code: 'x2', label: '手話通訳' }, { code: 'cook', label: '看護師' }, { bad: 1 }];
  const cellsOf = async (o) => {
    const P = await open(Object.assign({ role: 'office', staffAdd: add }, o)); await ready(P.page);
    await P.page.click('#anp-tabs [data-tab="staff"]'); await P.page.waitForSelector('#anp-staff');
    const r = await P.page.evaluate(() => {
      const tb = document.getElementById('anp-staff'), ths = [...tb.querySelectorAll('thead th')].map((x) => x.textContent);
      const col = ths.findIndex((x) => /認知症介護基礎研修/.test(x)), out = {};
      [...tb.querySelectorAll('tbody tr')].forEach((tr) => { out[tr.querySelector('th').textContent] = tr.children[col] ? tr.children[col].textContent : null; });
      return { col, out };
    });
    const errs = P.errs.slice(); await P.ctx.close();
    return Object.assign(r, { errs });
  };
  const withOpts = await cellsOf({ qualOpts: opts });
  t('選択肢の名前が届くと、歯科衛生士の方は「—」・医療や福祉でない資格の方と、表に無い記号の方は「まだ」', withOpts.col > 0 && withOpts.out['選択 甲'] === '—' && /まだ/.test(withOpts.out['選択 乙']) && /まだ/.test(withOpts.out['選択 丙']) && withOpts.errs.length === 0, withOpts);
  t('初めからある資格の方の判定は変わらない（介護福祉士は「—」・資格の無い方は「まだ」か受けた日）', withOpts.out['架空 甲'] === '—' && withOpts.out['模擬 庚'] !== '—', withOpts.out);
  const noOpts = await cellsOf({});
  t('共通 DB が古く選択肢が届かない時は、前と同じ「まだ」で、画面は落ちない', noOpts.col > 0 && /まだ/.test(noOpts.out['選択 甲']) && noOpts.out['架空 甲'] === '—' && noOpts.errs.length === 0, noOpts);
  const badOpts = await cellsOf({ qualOpts: { x1: '歯科衛生士' } });
  t('選択肢の形が違う答え（配列でない）でも落ちず、「まだ」のまま', /まだ/.test(badOpts.out['選択 甲']) && badOpts.errs.length === 0, badOpts);
}

await browser.close(); srv.close && srv.close();
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
