/* check/annual_plan_e2e.mjs — 「委員会・研修・訓練」を本物の画面で通す試験（2026-12-26 新設・本人指示）
 *   node check/annual_plan_e2e.mjs [--shots <保存先>]
 * 材料は check/fixtures/annual-plan.mjs の架空の職員と架空の記録。共通 DB の口は材料の中の真似が答える（ネットへは出ない）。時計は 2026-01-14（2025年度）。
 * 確かめること: 年間の表と期限の順の一覧の切り替え・回の窓（研修の出欠の保存は番号だけ・委員会の予定）・開いた記録を自動で作らない・
 *   後から受けた記録（3問）・過去の記録・紙・見張りの控えとメニューの札・現場の端末と現場のアカウントの守り・口が無い時の帯・
 *   過去の記録を表から貼ってまとめて入れる・見張りを始める日の前と後の数・実施状況の一覧（A4 1枚）。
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
t('研修の回の窓には、職員マスタの委員会へのリンクを出さない', (await A1.page.evaluate(() => [...document.querySelectorAll('.sec .ops a')].map((a) => [a.getAttribute('href'), a.target, a.rel]))).length === 0);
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
const cL = await A1.page.evaluate(() => [...document.querySelectorAll('.sec .ops a')].map((a) => [a.getAttribute('href'), a.target, a.rel]));
t('委員会の回の窓: その委員会を開いた形の職員マスタへのリンク（新しいタブ）が出る', cL.length === 1 && cL[0][0] === 'staff-master.html?scr=cmt&cmt=infection' && cL[0][1] === '_blank' && cL[0][2] === 'noopener', cL);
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
const gL = await A1.page.evaluate(() => [...document.querySelectorAll('#anp-main .foot a')].map((a) => [a.getAttribute('href'), a.target, a.rel]));
t('ひな形と回数: 職員マスタの委員会を新しいタブで開くリンクがある', gL.length === 1 && gL[0][0] === 'staff-master.html?scr=cmt' && gL[0][1] === '_blank' && gL[0][2] === 'noopener', gL);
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

/* ── 9. 過去の記録を表から貼ってまとめて入れる・見張りを始める日の前と後・実施状況の一覧（2026-12-31 本人指示） ── */
console.log('9. 表から貼ってまとめて入れる・見張りの前と後・実施状況の一覧');
{
  const P = await open({ role: 'office' }); await ready(P.page);
  const okBtn = async () => { await P.page.waitForSelector('dialog.sud-dlg[open]'); await P.page.evaluate(() => document.querySelector('dialog.sud-dlg[open] .sud-btn.pri').click()); };
  await P.page.click('#anp-tabs [data-tab="past"]');
  await P.page.waitForSelector('#anp-paste-sec textarea');
  const sheet = ['開いた日\t種類\t題\t出席の人数\t記録のある場所',
    '令和7年5月21日\t消防訓練\t夜間を想定した避難\t12名\t事務所の棚の青いファイル',
    '2025/10/2\t感染症\t\t\t',
    '12/9\t虐待防止研修\t\t\t',
    'R7.12.3\t身体拘束適正化委員会\t\t6\t書庫の委員会のファイル',
    '2025/5/21\t消防訓練\t\t\t'].join('\n');
  const n0 = P.log.length;
  await P.page.fill('#anp-paste-sec textarea', sheet);
  await P.page.click('#anp-paste-sec button:has-text("一覧で確かめる")');
  await P.page.waitForSelector('#anp-paste');
  const v = await P.page.evaluate(() => ({ sum: document.getElementById('anp-paste-sum').textContent, rows: [...document.querySelectorAll('#anp-paste tbody tr')].map((r) => ({ on: r.querySelector('input').checked, dis: r.querySelector('input').disabled, why: r.lastChild.textContent })), go: document.getElementById('anp-paste-go').textContent }));
  t('貼った表は、入れる前に一覧で出る（入れられる2・直す所がある2・もう入っている1）', /読んだ行\s*5\s*件/.test(v.sum) && /入れられる\s*2\s*件/.test(v.sum) && /直す所がある\s*2\s*件/.test(v.sum) && /もう入っている\s*1\s*件/.test(v.sum) && v.rows.length === 5, v);
  t('年の無い日付・種類が決まらない行・同じ日の同じ種類は、✔︎を付けられない。名前から種類を選んだ行は、初めは✔︎が外れている', !v.rows[0].on && !v.rows[0].dis && /名前から選びました/.test(v.rows[0].why) && !v.rows[3].on && [1, 2, 4].every((i) => !v.rows[i].on && v.rows[i].dis) && /種類を選んでください/.test(v.rows[1].why) && /読めません/.test(v.rows[2].why) && /もう入っています/.test(v.rows[4].why), v.rows);
  t('一覧で確かめただけでは、1件も保存しない', P.log.slice(n0).filter((l) => /_put$/.test(l.name)).length === 0 && /0 件を入れる/.test(v.go), P.log.slice(n0).map((l) => l.name));
  await P.page.check('#anp-paste input[aria-label="2行目を入れる"]');
  await P.page.check('#anp-paste input[aria-label="5行目を入れる"]');
  t('人が✔︎を付けた行だけが、入れる数に入る', /2 件を入れる/.test(await text(P.page, '#anp-paste-go')));
  t('貼った文字と一覧を端末に残さない', await P.page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).every((k) => { const x = String(localStorage.getItem(k) || sessionStorage.getItem(k) || ''); return x.indexOf('青いファイル') < 0 && x.indexOf('消防訓練') < 0; })));
  await P.page.screenshot({ path: path.join(OUT, '9_paste.png'), fullPage: true });
  await P.page.click('#anp-paste-go');
  await P.page.waitForSelector('dialog.sud-dlg[open]');
  const ask = await text(P.page, 'dialog.sud-dlg[open] .sud-msg');
  t('入れる前に、件数を出して確かめる', /2 件/.test(ask) && /よろしいですか/.test(ask), ask);
  await okBtn();
  await P.page.waitForFunction(() => /2 件を入れました/.test((document.querySelector('#anp-paste-sec .msg') || {}).textContent || ''));
  const puts = P.log.slice(n0).filter((l) => /_put$/.test(l.name) && !(l.name === 'anp_put' && l.body.p_kind === 'watch'));
  const pa = puts.find((l) => l.name === 'anp_put'), pm = puts.find((l) => l.name === 'cmt_meet_put');
  t('入れるのは✔︎を付けた2件だけ（研修・訓練は過去の記録・委員会は紙の記録の会議）', puts.length === 2 && !!pa && !!pm && pa.body.p_kind === 'past' && pa.body.p_item === 'd_fire' && pa.body.p_date === '2025-05-21', puts.map((l) => [l.name, l.body.p_kind, l.body.p_item, l.body.p_date]));
  t('題・出席の人数・記録のある場所は、メモの決まった行で残る', !!pa && pa.body.p_body.note === '題：夜間を想定した避難\n出席：12名\n記録の場所：事務所の棚の青いファイル' && JSON.stringify(pa.body.p_body.sites) === '["facility"]', pa && pa.body.p_body);
  const mb = pm && (pm.body.p_body || {});
  t('委員会は、話し合った事が決まった文で始まる「開催した」会議として入る', !!pm && pm.body.p_status === 'held' && pm.body.p_date === '2025-12-03' && String(mb.discuss || '').indexOf('紙・ファイルで保管している記録のとおり') === 0 && /出席：6名\n記録の場所：書庫の委員会のファイル$/.test(mb.discuss), pm && pm.body);
  t('送る中身に氏名が無い', puts.every((l) => NAMES.every((n) => JSON.stringify(l.body).indexOf(n) < 0)));
  const after = await P.page.evaluate(() => ({ left: document.querySelectorAll('#anp-paste tbody tr').length, list: [...document.querySelectorAll('table[aria-label="入れた過去の記録"] tbody tr')].map((r) => r.textContent) }));
  t('入れた行は一覧から消え、直す所のある行は残る。入れた記録は下の一覧に出る', after.left === 3 && after.list.some((x) => /2025年5月21日/.test(x) && /消火・避難の訓練/.test(x)) && after.list.some((x) => /2025年12月3日/.test(x)), after);
  /* 種類を人が選ぶと入れられる */
  await P.page.selectOption('#anp-paste select[aria-label="3行目の種類"]', { label: '研修：感染症の予防及びまん延の防止のための研修' });
  const v2 = await P.page.evaluate(() => ({ row: [...document.querySelectorAll('#anp-paste tbody tr')][0].lastChild.textContent, go: document.getElementById('anp-paste-go').textContent, dis: document.getElementById('anp-paste-go').disabled }));
  t('種類が決まらない行は、人が選ぶと入れられる', /入れられます/.test(v2.row) && /1 件を入れる/.test(v2.go) && !v2.dis, v2);
  /* 入れている途中に事業所を替えても、終わりの知らせまで進む */
  await P.page.click('#anp-paste-go'); await okBtn();
  const sw = await P.page.evaluate(() => { const X = window.Anp, now = X.S.site; X.go(() => { X.S.site = 'visit'; X.S.win = null; }); return new Promise((r) => setTimeout(() => r([now, X.S.site]), 0)); });
  await P.page.waitForFunction(() => /1 件を入れました/.test((document.querySelector('#anp-paste-sec .msg') || {}).textContent || ''));
  t('入れている途中に事業所を替えても、入れ終えた知らせが出る（画面は止まらない）', sw[0] !== sw[1] && P.errs.length === 0, [sw, P.errs]);
  await P.page.evaluate(() => { const X = window.Anp; X.go(() => { X.S.site = 'facility'; }); });
  /* 見張りを始める日の前と後 */
  await P.page.click('#anp-tabs [data-tab="cfg"]');
  await P.page.waitForSelector('#anp-watch-pre');
  const w0 = await text(P.page, '#anp-watch-pre');
  const n1 = P.log.length;
  await P.page.fill('#anp-watch-from', '2024-04-01');
  await P.page.waitForFunction(() => /この日にすると/.test(document.getElementById('anp-watch-pre').textContent));
  const w1 = await text(P.page, '#anp-watch-pre');
  const num = (s, re) => { const m = re.exec(s); return m ? [+m[1], +m[2]] : null; };
  const a = num(w1, /今の見張り（2025年4月1日 から）：未開催(\d+)回・未受講(\d+)人/), b = num(w1, /この日にすると（2024年4月1日 から）：未開催(\d+)回・未受講(\d+)人/);
  t('はじめは今の見張りの数だけが出る', /今の見張り（2025年4月1日 から）：未開催\d+回・未受講\d+人/.test(w0) && !/この日にすると/.test(w0), w0);
  t('日付を変えると、変えた後の「未開催 n・未受講 n」と、新しく数える回が並ぶ', !!a && !!b && b[0] > a[0] && new RegExp('新しく「未開催」に数える回 ' + (b[0] - a[0]) + '回').test(w1), w1.slice(0, 300));
  t('今の見張りの数は、年間計画のまとめ・札と同じ', await P.page.evaluate((n) => { const w = window.AnpCalc.badgeText; const c = window.Anp.watchCount(window.Anp.watchFrom()); return c.over === n[0] && c.staff === n[1] && typeof w === 'function'; }, a || [-1, -1]));
  t('数を出すだけでは保存しない（見張りは「保存」を押すまで変わらない）', P.log.slice(n1).filter((l) => /_put$/.test(l.name)).length === 0);
  t('見張りの前と後の一覧に氏名が無い', NAMES.every((n) => w1.indexOf(n) < 0));
  await P.page.screenshot({ path: path.join(OUT, '9_watch.png'), fullPage: true });
  await P.page.fill('#anp-watch-from', '2025-04-01');
  /* 実施状況の一覧 */
  await P.page.click('#anp-tabs [data-tab="plan"]');
  await P.page.click('#anp-sum button:has-text("実施状況の一覧を刷る")');
  await P.page.waitForSelector('#anp-print .anps-st', { state: 'attached' });
  await P.page.waitForFunction(() => window.__printed >= 1);
  const st = await P.page.evaluate(() => { const e = document.querySelector('#anp-print .anps-st'); return { text: e.textContent, heads: [...e.querySelectorAll('thead th')].map((x) => x.textContent), sites: e.querySelectorAll('tr.sts').length, rows: e.querySelectorAll('tbody tr:not(.sts)').length, fire: ([...e.querySelectorAll('tbody tr')].find((r) => /消火・避難の訓練/.test(r.textContent)) || {}).textContent }; });
  t('実施状況の一覧は 事業所ごと・種類ごとに 決まった回数・開いた回数・次の予定・記録の有無・根拠 を並べる', st.heads.join() === '種別,名前,決まった回数,開いた回数（開いた日）,次の予定,記録の有無,根拠' && st.sites === 3 && st.rows >= 30, st.heads);
  t('貼って入れた回が、開いた回数と記録の有無（場所）に数えられる', /5\/21/.test(st.fire || '') && /場所1/.test(st.fire || ''), st.fire);
  t('紙の下に 根拠の基準の条 と、一次資料の確かめた日 がある', /根拠の基準の条/.test(st.text) && /確かめた日 2026年12月26日/.test(st.text) && /消防法施行規則/.test(st.text), st.text.slice(-500));
  t('紙に氏名が無い・施設名と印刷日がある', NAMES.every((n) => st.text.indexOf(n) < 0) && /印刷日/.test(st.text));
  await P.page.emulateMedia({ media: 'print' });
  const pdf = await P.page.pdf({ preferCSSPageSize: true, printBackground: true });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
  t('架空の3事業所の実施状況の一覧は A4 1枚に収まる', pages === 1, pages);
  t('画面のエラーは無い', P.errs.length === 0, P.errs);
  await P.ctx.close();
}

/* ── 14. （未記録）から記録を入れる（反証レビュー 2027-01-01 の指摘） ── */
console.log('14. （未記録）から記録を入れる');
{
  const P = await open({ role: 'office' }); await ready(P.page);
  /* 身体拘束の委員会の始める月を 2025年10月・3か月に1回にし、9月の会議が入っていない所から始める */
  await P.page.evaluate(() => {
    const X = window.Anp, C = X.C;
    X.S.meets = X.S.meets.filter((m) => m.code !== 'restraint').concat([{ id: C.cfgId('restraint'), code: 'restraint', status: 'cfg', date: '', rev: 1, body: C.normBody({ start: '2025-10', months: 3 }) }]);
    X.render();
  });
  const look = () => P.page.evaluate(() => { const tr = [...document.querySelectorAll('#anp-year tbody tr')].find((r) => /身体的拘束等適正化委員会/.test(r.textContent)); return { cells: [...tr.querySelectorAll('.cell')].map((b) => b.getAttribute('aria-label').replace(/^\S+ /, '')), prog: tr.querySelector('td.prog').textContent }; });
  const b0 = await look();
  t('始める月より前の2回は（未記録）で、年度の進みは始める月からの2回だけ', b0.prog === '0／2回' && b0.cells.filter((x) => /記録なし/.test(x)).length === 2, b0);
  /* 別の種類の下書きを残したまま、9月の（未記録）を押す */
  await P.page.click('#anp-tabs [data-tab="past"]');
  await P.page.selectOption('#anp-main select', 't_abuse');
  await P.page.fill('#anp-main input[type="date"]', '2025-06-01');
  await P.page.fill('#anp-main input[placeholder^="例 紙の議事録"]', '別の種類の下書き');
  await P.page.click('#anp-tabs [data-tab="plan"]');
  await P.page.click('#anp-year button[aria-label="身体的拘束等適正化委員会 9月 開催が必要だった月・記録なし"]');
  await P.page.waitForSelector('#anp-need');
  const d = await P.page.evaluate(() => ({ sel: document.querySelector('#anp-main select').value, date: document.querySelector('#anp-main input[type="date"]').value, memo: document.querySelector('#anp-main input[placeholder^="例 紙の議事録"]').value }));
  t('（未記録）から移った時、別の種類の下書きの日付とメモは残らない', d.sel === 'c_restraint' && d.date === '' && d.memo === '', d);
  await P.page.fill('#anp-main input[placeholder^="例 紙の議事録"]', '');
  await P.page.fill('#anp-main input[type="date"]', '2025-08-20');
  await P.page.click('#anp-main button:text-is("入れる")');
  await P.page.waitForFunction(() => /記録を入れました/.test(document.getElementById('anp-band').textContent));
  await P.page.click('#anp-tabs [data-tab="plan"]'); await P.page.waitForSelector('#anp-year');
  const b1 = await look();
  t('入れた会議が「開いた」ますになり、年度の進みの済みと分母が1ずつ増える', b1.prog === '1／3回' && b1.cells.some((x) => /^8月 2025年8月20日 に開いた$/.test(x)) && b1.cells.filter((x) => /記録なし/.test(x)).length === 1, b1);
  /* 一覧の「n回目」: 出ている回だけを 1 から数える（（未記録）の回は数えない） */
  await P.page.click('#anp-sum .seg button:has-text("期限の順の一覧")'); await P.page.waitForSelector('#anp-list');
  await P.page.click('button:has-text("済んだ回を見る")');
  const nos = await P.page.evaluate(() => [...document.querySelectorAll('#anp-list .rowbtn')].filter((b) => /身体的拘束等適正化委員会/.test(b.textContent)).map((b) => (/(\d+)回目/.exec(b.textContent) || [])[1]).sort().join());
  t('期限の順の一覧の「n回目」は、始める月より前に開いた回から 1・2・3', nos === '1,2,3', nos);
  t('画面のエラーは無い', P.errs.length === 0, P.errs);
  await P.ctx.close();
  /* 名簿を読めない時（委員会の表が既定のままになる） */
  const Q = await open({ role: 'office', staffNotLive: true }); await ready(Q.page);
  await Q.page.click('#anp-prev'); await Q.page.waitForSelector('#anp-year .cell.none');
  const q = await Q.page.evaluate(() => [...document.querySelectorAll('#anp-year .cell.none')].map((x) => x.getAttribute('aria-label')));
  t('職員の名簿を読めない時、委員会の行に（未記録）を出さない（研修・訓練は出る）', q.some((x) => /研修/.test(x)) && q.some((x) => /訓練/.test(x)) && !q.some((x) => /委員会|懇談会/.test(x)), q);
  await Q.page.click('#anp-tabs [data-tab="past"]');
  const q2 = await Q.page.evaluate(() => { const e = document.getElementById('anp-need'); return { msg: (e.querySelector('.msg') || {}).textContent, why: [...e.querySelectorAll('td.why')].map((x) => x.textContent) }; });
  t('一覧でも委員会を外し、その事を添える（名簿を読めない時）', q2.msg === '委員会の会議の記録か職員の名簿を読めていないため、委員会は出していません' && q2.why.length > 0 && !q2.why.some((x) => /委員会|懇談会/.test(x)), q2);
  t('画面のエラーは無い（名簿を読めない時）', Q.errs.length === 0, Q.errs);
  await Q.ctx.close();
}

/* ── 13. 開催が必要だった月で、記録の無い回（未記録）（2027-01-01 本人指示） ── */
console.log('13. （未記録）');
{
  const P = await open({ role: 'office' }); await ready(P.page);
  const count = () => P.page.evaluate(() => { const c = window.Anp.watchCount(window.Anp.watchFrom()); return c.over + '/' + c.staff; });
  const c0 = await count(), n0 = P.log.length;
  t('見張りを始める日が今の年度の始まりで、どの委員会も始める月が今の年度より前の時は、今の年度に（未記録）が無い（見張りの中の回は今までどおり未開催）', await P.page.evaluate(() => document.querySelectorAll('.cell.none').length === 0 && !document.getElementById('anp-need-note') && document.querySelectorAll('.cell.late').length > 0));
  await P.page.click('#anp-prev');
  await P.page.waitForSelector('#anp-year .cell.none');
  const v = await P.page.evaluate(() => { const c = [...document.querySelectorAll('#anp-year .cell.none')]; return { n: c.length, txt: [...new Set(c.map((x) => x.textContent))], over: c.filter((x) => x.scrollWidth > x.clientWidth || x.scrollHeight > x.clientHeight).length, late: document.querySelectorAll('#anp-year .cell.late').length, sum: document.getElementById('anp-sum').textContent, note: !!document.getElementById('anp-need-note'), prog: [...document.querySelectorAll('#anp-year td.prog')].some((x) => /回/.test(x.textContent)) }; });
  t('前の年度へ戻ると（未記録）が出て、ますからはみ出さず、未開催・年度の進みには数えない', v.n > 5 && v.txt.join() === '（未記録）' && v.over === 0 && v.late === 0 && /開いていない\s*0\s*回/.test(v.sum) && v.note && !v.prog, v);
  await P.page.screenshot({ path: path.join(OUT, '13_need.png'), fullPage: true });
  await P.page.click('#anp-year button[aria-label="業務継続計画（BCP）の訓練 11月 開催が必要だった月・記録なし"]');
  await P.page.waitForSelector('#anp-need');
  const g = await P.page.evaluate(() => ({ tab: window.Anp.S.tab, win: !!document.getElementById('anp-win-h'), sel: document.querySelector('#anp-main select').value, date: document.querySelector('#anp-main input[type="date"]').value, band: document.getElementById('anp-band').textContent, years: [...document.querySelectorAll('#anp-need tbody th')].map((x) => x.textContent) }));
  t('押すと窓は開かず「過去の記録」へ移り、種類だけが選ばれ（日付は空）、案内が出る', g.tab === 'past' && !g.win && g.sel === 'd_bcp' && g.date === '' && /2024年11月に開催が必要だった「業務継続計画（BCP）の訓練」の記録がありません/.test(g.band), g);
  t('年度ごとの一覧が古い順に並び、今の年度は入らない', g.years.length >= 5 && g.years.join() === g.years.slice().sort().join() && g.years[g.years.length - 1] === '2024年度', g.years);
  await P.page.click('#anp-need button[aria-label="2022年度の表を開く"]');
  await P.page.waitForSelector('#anp-year .cell.none');
  t('「この年度の表を開く」で、その年度の年間の表が開く', (await text(P.page, '#anp-fy')) === '2022年度' && (await text(P.page, '#anp-band')) === '');
  t('見て回っただけでは1件も保存せず、札の数も変わらない', P.log.slice(n0).filter((l) => /_put$/.test(l.name) && l.body.p_kind !== 'watch').length === 0 && (await count()) === c0, [c0, P.log.slice(n0).map((l) => l.name)]);
  /* 過去の記録を入れると、その回の（未記録）が消えて「開いた」になる */
  await P.page.click('#anp-next'); await P.page.click('#anp-next');
  await P.page.click('#anp-year button[aria-label="業務継続計画（BCP）の訓練 11月 開催が必要だった月・記録なし"]');
  await P.page.fill('#anp-main input[type="date"]', '2024-11-20');
  await P.page.click('#anp-main button:text-is("入れる")');
  await P.page.waitForFunction(() => /記録を入れました/.test(document.getElementById('anp-band').textContent));
  await P.page.click('#anp-tabs [data-tab="plan"]');
  await P.page.waitForSelector('#anp-year');
  t('人が日付を入れると、その回が「開いた」になる', await P.page.evaluate(() => { const b = [...document.querySelectorAll('#anp-year button[aria-label^="業務継続計画（BCP）の訓練 11月"]')]; return b.length === 1 && b[0].classList.contains('done'); }) && (await count()) === c0);
  /* 職員マスタの「始める月」を今の年度の途中（2025年10月）にした時: 今の年度の数は始める月からの分だけ（前と同じ）・前の年度は紙の記録が出て、残りが（未記録） */
  const mid = await P.page.evaluate(() => {
    const X = window.Anp, C = X.C, keep = X.S.meets.slice(), c0 = X.watchCount('2024-04-01').list.filter((x) => x.code === 'c_restraint').map((x) => x.due);
    X.S.meets = keep.concat([{ id: C.cfgId('restraint'), code: 'restraint', status: 'cfg', date: '', rev: 1, body: C.normBody({ start: '2025-10', months: 3 }) }, { id: 'meet0restr0000', code: 'restraint', status: 'held', date: '2024-05-10', rev: 1, body: C.normBody({ discuss: X.A.PAPER }) }]);
    const row = (fy) => X.rowsFor('facility', X.fyr(fy)).find((r) => r.it.code === 'c_restraint'), f = (r) => ({ sum: X.A.rowSum(r.slots), st: r.slots.map((s) => s.state + (s.need ? '*' : '')).join() });
    const out = { y25: f(row(2025)), y24: f(row(2024)), c0, c1: X.watchCount('2024-04-01').list.filter((x) => x.code === 'c_restraint').map((x) => x.due) };
    X.S.meets = keep; return out;
  });
  t('始める月が年度の途中の委員会: 始める月より前に開いた2回も、今の年度の進みに「開いた」と数える・前の年度は紙の記録が「開いた」、残りは（未記録）', JSON.stringify(mid.y25.sum) === '{"all":4,"done":2,"over":1}' && mid.y25.st === 'held,held,over,wait' && JSON.stringify(mid.y24.sum) === '{"all":1,"done":1,"over":0}' && mid.y24.st === 'held,off*,off*,off*', mid);
  t('見張りを始める日を前にしても、始める月より前の回は未開催に数えない', mid.c0.includes('2024-06-30') && mid.c1.join() === '2025-12-31', mid);
  /* 会議の記録を読めていない時は、委員会を（未記録）と言わない */
  await P.page.evaluate(() => { window.Anp.S.meetsOk = false; window.Anp.render(); });
  t('会議の記録を読めていない時、委員会の行に（未記録）を出さない（研修・訓練は出る）', await P.page.evaluate(() => { const c = [...document.querySelectorAll('#anp-year .cell.none')]; return c.length > 0 && !c.some((x) => /委員会|懇談会/.test(x.getAttribute('aria-label'))); }));
  await P.page.click('#anp-tabs [data-tab="past"]');
  t('一覧でも委員会を外し、その事を添える', await P.page.evaluate(() => { const e = document.getElementById('anp-need'); return /委員会の会議の記録か職員の名簿を読めていないため、委員会は出していません/.test(e.textContent) && ![...e.querySelectorAll('td.why')].some((x) => /委員会|懇談会/.test(x.textContent)); }));
  /* ひな形と回数の列 */
  await P.page.click('#anp-tabs [data-tab="cfg"]');
  const k = await P.page.evaluate(() => ({ heads: [...document.querySelectorAll('#anp-cfg thead th')].map((x) => x.textContent), cell: [...document.querySelectorAll('#anp-cfg tbody tr')].filter((r) => /業務継続計画（BCP）の訓練/.test(r.textContent)).map((r) => r.children[3].textContent).join(), links: document.querySelectorAll('#anp-since-src a[target="_blank"][rel="noopener noreferrer"]').length }));
  t('「ひな形と回数」に いつから必要か の列と、確かめた資料の表がある', k.heads[3] === 'いつから必要か' && k.cell === '令和3年7月1日から（国の指針の適用日）' && k.links === 7, k);
  t('画面のエラーは無い', P.errs.length === 0, P.errs);
  await P.ctx.close();
}

await browser.close(); srv.close && srv.close();
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
