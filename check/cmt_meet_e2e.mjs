/* check/cmt_meet_e2e.mjs — 職員マスタの委員会の「会議と議事録」を本物の画面で通す試験（2026-12-25 新設）
 *   node check/cmt_meet_e2e.mjs [--shots <保存先>]
 * 材料は check/fixtures/staff-master.mjs の架空の職員に架空の4名を足す。共通 DB の口（cmt_meet_list・cmt_meet_put）は試験の中の真似で答える（ネットへは出ない）。
 * 確かめること: 期限の一覧・予定（議題の案つき）・議事録の保存と次回の予定の自動作成・開催していない期間の記録・紙（A4 縦）・係の割り振りの案・入れ替え・画面の例外 0 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, pdfPages, ensureDir } from './lib.mjs';
import * as fx from './fixtures/staff-master.mjs';
const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), args = parseArgs(process.argv.slice(2));
const OUT = ensureDir(path.resolve(String(args.shots || path.join(repoDir, 'check/out/cmt_meet'))));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + String(JSON.stringify(e)).slice(0, 600)); } }
const STAFF = JSON.parse(JSON.stringify(fx.STAFF)), saves = [];
[['S0004', '検証 丁', 'ケンショウ テイ', '介護職員', '主任'], ['S0005', '例示 戊', 'レイジ ボ', '生活相談員', ''], ['S0006', '仮名 己', 'カメイ キ', '看護職員', ''], ['S0007', '練習 庚', 'レンシュウ コウ', '事務員', '']]
  .forEach(([id, name, kana, jobTitle, position]) => STAFF.push(Object.assign(JSON.parse(JSON.stringify(fx.STAFF[1])), { id, name, kana, jobTitle, position, committeesJson: [] })));
STAFF[5].qualsJson = [{ code: 'nurse', acquiredOn: '' }];
const DB = new Map();               /* 真似の共通 DB: 記録の番号 → いちばん新しい行 */
const srv = await startServer(repoDir), browser = await loadPlaywright().chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.route(fx.match, (route) => {
  let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { b = {}; }
  let out = fx.respond(b);
  if (b.action === 'list') out = { ok: true, ver: 1, rows: JSON.parse(JSON.stringify(STAFF)) };
  if (b.action === 'bulkSave') {
    saves.push(b.rows);
    out = { ok: true, ver: 2, conflicts: [], applied: b.rows.map((r) => { const s = STAFF.find((x) => x.id === r.id); s.rev++; s.committeesJson = r.fields.committeesJson || []; return { id: r.id, rev: s.rev }; }) };
  }
  route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(out) });
});
for (const rt of fx.routes) await ctx.route(rt.match, rt.handle);
await ctx.route('**/rest/v1/rpc/cmt_meet_*', (route) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const json = (v) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
  if (/cmt_meet_list/.test(route.request().url())) return json({ ok: true, rows: [...DB.values()].filter((r) => !r.void) });
  const p = JSON.parse(route.request().postData() || '{}'), last = DB.get(p.p_id);
  if ((last ? last.rev : 0) !== (p.p_rev || 0)) return json({ ok: false, error: 'conflict', rev: last ? last.rev : 0 });
  const n = { id: p.p_id, code: p.p_code, status: p.p_status, date: p.p_date, body: p.p_body, rev: (p.p_rev || 0) + 1, at: '2026-12-25T10:00:00+09:00', void: !!p.p_void };
  DB.set(p.p_id, n); return json({ ok: true, rev: n.rev, at: n.at });
});
await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }, fx.storage);
const page = await ctx.newPage(), errs = []; page.setDefaultTimeout(15000); page.on('pageerror', (e) => errs.push(e.message));
await page.goto(srv.url + '/staff-master.html');
await page.waitForFunction(() => typeof ST === 'object' && ST && ST.loaded && ST.cmtLoaded);
await page.click('#tabCmt');
await page.waitForSelector('#cmtMeetSum table');
const TODAY = await page.evaluate(() => StaffCalc.today());

/* 1. 期限の一覧 */
const sum = await page.evaluate(() => ({ rows: document.querySelectorAll('#cmtMeetSum tbody tr').length, over: document.querySelectorAll('#cmtMeetSum tr.cmtm-over').length, text: document.querySelector('#cmtMeetSum p').textContent }));
t('期限の一覧: 会議の定めのある係だけ並び、1度も開催していない係は期限を過ぎていると出る', sum.rows >= 6 && sum.over >= 1 && /期限を過ぎている会議/.test(sum.text), sum);
await page.locator('#cmtMeetCard').screenshot({ path: path.join(OUT, '1_sum.png') });

/* 2. 予定（議題の案つき） */
await page.evaluate(() => cmtPick('abuse', false));
await page.waitForSelector('#cmtmPlanBtn');
await page.click('#cmtmPlanBtn');
await page.waitForSelector('#cmtMeetDlg[open]');
const plan = await page.evaluate(() => ({ st: $('cmeStatus').value, ag: $('cmeAgenda').value, att: document.querySelectorAll('#cmeAtt input:checked').length, hid: $('cmeDiscuss').closest('.fld').hidden }));
t('予定の窓: 議題の案が入り、今の構成員が出席の予定に入り、議事録の欄は出ない', plan.st === 'plan' && /開催できなかった期間/.test(plan.ag) && /虐待/.test(plan.ag) && plan.att === 3 && plan.hid, plan);
await page.locator('#cmtMeetDlg').screenshot({ path: path.join(OUT, '2_plan.png') });
await page.click('#cmeSave');
await page.waitForFunction(() => !document.querySelector('#cmtMeetDlg[open]'));
t('予定を保存すると一覧に出る', await page.evaluate(() => document.querySelectorAll('#cmtMeet tr.cmtm-plan').length) === 1);

/* 3. 開催した会議の記録 → 次回の予定が議題の案つきで作られる */
await page.click('#cmtmHeldBtn');
await page.waitForSelector('#cmtMeetDlg[open]');
await page.click('#cmeSave');
t('出席者も中身も無い議事録は保存しない', /出席者/.test(await page.textContent('#cmeState')));
await page.evaluate(() => { document.querySelectorAll('#cmeAtt input').forEach((c) => { c.checked = true; }); });
await page.fill('#cmeDiscuss', '架空の検討の内容\n<b>太字</b>の印はそのまま文字で出る');
await page.fill('#cmeDecide', '架空の結論');
await page.fill('#cmeCarry', '・手順書の見直し');
const NEXT = await page.evaluate((d) => CmtMeetCalc.addMonths(d, 5), TODAY);
await page.fill('#cmeNext', NEXT);
await page.fill('#cmeWriter', '見本 甲');
await page.locator('#cmtMeetDlg').screenshot({ path: path.join(OUT, '3_held.png') });
await page.click('#cmeSave');
await page.waitForFunction(() => !document.querySelector('#cmtMeetDlg[open]'));
const afterHeld = await page.evaluate(() => ({ held: document.querySelectorAll('#cmtMeet tr.cmtm-held').length, plan: document.querySelectorAll('#cmtMeet tr.cmtm-plan').length, due: document.querySelector('#cmtMeet .cmtm-due').textContent, cls: document.querySelector('#cmtMeet .cmtm-due').className }));
const nextPlan = [...DB.values()].find((r) => r.status === 'plan' && r.date === NEXT);
t('議事録を保存すると、期限が開催日から数え直され、次回の予定が持ち越しを入れた議題の案つきで作られる',
  afterHeld.held === 1 && afterHeld.plan === 2 && /cmtm-ok/.test(afterHeld.cls) && !!nextPlan && /【前回からの持ち越し】手順書の見直し/.test(nextPlan.body.agenda) && /前回（/.test(nextPlan.body.agenda), [afterHeld, nextPlan]);
await page.locator('#cmtOrgCard').screenshot({ path: path.join(OUT, '4_org.png') });

/* 4. 紙（議事録・A4 縦・1枚）。危ない文字は文字のまま */
async function paper(click, f) {
  const n0 = await page.evaluate(() => window.__printed || 0); await click(); await page.waitForFunction((n) => (window.__printed || 0) > n, n0);
  const r = await page.evaluate(() => ({ n: document.querySelectorAll('#cmtmeet-print .cms').length, b: document.querySelectorAll('#cmtmeet-print b').length, text: document.getElementById('cmtmeet-print').textContent }));
  await page.pdf({ path: path.join(OUT, f + '.pdf'), preferCSSPageSize: true }); r.pages = pdfPages(path.join(OUT, f + '.pdf'));
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  r.left = await page.evaluate(() => document.getElementById('cmtmeet-print').textContent + document.body.className.includes('cmtmeet-print')); return r;
}
const p1 = await paper(() => page.click('#cmtMeet tr.cmtm-held td.act button:nth-of-type(2)'), 'minutes');
t('議事録の紙: A4 縦1枚・第1回・出席者と結論が出る・危ない文字は文字のまま', p1.n === 1 && p1.pages === 1 && p1.b === 0 && /議事録/.test(p1.text) && /第1回/.test(p1.text) && /架空の結論/.test(p1.text) && /<b>太字<\/b>/.test(p1.text) && /見本 甲/.test(p1.text), p1);
const p2 = await paper(() => page.click('#cmtMeet .cmtm-acts button:nth-of-type(3)'), 'list');
t('開催の記録の一覧の紙: 期間ごとに出る', p2.n === 1 && p2.pages >= 1 && /開催の記録の一覧/.test(p2.text) && /未開催（記録なし）/.test(p2.text), p2);
t('印刷の後に紙が空・印が外れる', p1.left === 'false' && p2.left === 'false', [p1.left, p2.left]);

/* 4-1b. 「委員会・研修・訓練」へのリンク（2027-01-01）: 上の札と、開いている委員会の欄の2か所・新しいタブ・紙に出ない箱の中 */
const jl = await page.evaluate(() => [...document.querySelectorAll('.cmtm-jump a')].map((a) => [a.getAttribute('href'), a.target, a.rel, !!a.closest('.cmt-noprint')]));
t('委員会・研修・訓練へのリンク: 上の札と委員会の欄に1つずつ・新しいタブ・印刷しない', jl.length === 2 && jl.every((x) => x[0] === 'annual-plan.html?tab=plan' && x[1] === '_blank' && x[2] === 'noopener' && x[3]), jl);
/* 4-1c. 国の指針の項と時期（2027-01-01）: 施設が対象の委員会の「根拠」「いつから」に添える・画面だけ（紙では隠す型） */
const gd = await page.evaluate(() => [...document.querySelectorAll('#cmtBody tr[data-cmt]')].map((tr) => [tr.getAttribute('data-cmt'), [...tr.querySelectorAll('.cmt-guide')].map((e) => [e.textContent, e.classList.contains('mst')])]));
const gOf = (c) => (gd.filter((x) => x[0] === c)[0] || [0, []])[1];
t('国の指針の文: 虐待防止は項と「令和3年7月1日から（国の指針の適用日）」・身体拘束は平成30年7月1日・紙で隠す型',
  gOf('abuse').length === 2 && gOf('abuse')[0][0] === '国の指針 9(4)' && gOf('abuse')[1][0] === '国の指針: 令和3年7月1日から（国の指針の適用日）' &&
  gOf('restraint')[1] && gOf('restraint')[1][0] === '国の指針: 平成30年7月1日から（国の指針の適用日）' && gd.every((x) => x[1].every((y) => y[1])), gd.filter((x) => x[1].length));
t('国の指針の文: 表に無い体制（BCP など）には出さない', gd.some((x) => x[0] === 'bcp') && gOf('bcp').length === 0, gd.map((x) => [x[0], x[1].length]));
/* リンクで開く: ?scr=cmt&cmt=記号 で、委員会のタブとその委員会が開く。
   別の端末（控えが空）で開き、開いただけでは画面・委員会の控えを書かない事、URL から印が外れる事、崩れた値は捨てる事を見る */
{
  const LS = () => JSON.stringify(Object.keys(localStorage).filter((k) => /scr|cmtSel/i.test(k)).sort().map((k) => [k, localStorage.getItem(k)]));
  await page.evaluate(() => { window.__ls0 = Object.keys(localStorage).filter((k) => /scr|cmtSel/i.test(k)).map((k) => [k, localStorage.getItem(k)]); });
  const keep = await page.evaluate(() => window.__ls0);
  await page.evaluate((ks) => ks.forEach((x) => localStorage.removeItem(x[0])), keep);          /* 控えを空にする（同じ端末の別のタブで開く） */
  const p2 = await page.context().newPage();
  const open = async (q) => { await p2.goto(srv.url + '/staff-master.html' + q); await p2.waitForSelector('#cmtmMonths', { timeout: 15000 }); return p2.evaluate((f) => ({ cyc: document.getElementById('cmtmMonths').value, on: document.getElementById('scr-cmt').classList.contains('on'), url: location.search, ls: eval('(' + f + ')()') }), LS.toString()); };
  const a6 = await open('?scr=cmt&cmt=infection'), a3 = await open('?scr=cmt&cmt=restraint');
  t('リンクで開く: 委員会のタブと、記号で指した委員会が開く（周期の既定が 6か月・3か月）', a6.on && a6.cyc === '6' && a3.on && a3.cyc === '3', [a6, a3]);
  t('リンクで開く: 開いただけでは画面・委員会の控えを書かない・URL から印を外す', a6.ls === '[]' && a3.ls === '[]' && a6.url === '' && a3.url === '', [a6.ls, a3.ls, a6.url]);
  await p2.reload(); await p2.waitForTimeout(1200);
  const r1 = await p2.evaluate(() => ({ list: document.getElementById('scr-list').classList.contains('on'), cmt: document.getElementById('scr-cmt').classList.contains('on') }));
  t('リンクで開いたタブを読み込み直すと、控えどおり（初めての端末は一覧）に戻る', r1.list && !r1.cmt, r1);
  await p2.goto(srv.url + '/staff-master.html?scr=%3Cx%3E&cmt=%22%3E%3Cimg%3E'); await p2.waitForTimeout(1200);
  const r2 = await p2.evaluate(() => ({ list: document.getElementById('scr-list').classList.contains('on'), url: location.search }));
  await p2.goto(srv.url + '/staff-master.html?scr=cmt&cmt=zzz_none'); await p2.waitForSelector('#cmtmMonths', { timeout: 15000 });
  const r3 = await p2.evaluate((f) => ({ on: document.getElementById('scr-cmt').classList.contains('on'), ls: eval('(' + f + ')()') }), LS.toString());
  t('リンクで開く: 崩れた値は捨てて一覧のまま・マスタに無い記号は控えを書かずに委員会のタブだけ開く', r2.list && r2.url === '' && r3.on && !/cmt/.test(r3.ls), [r2, r3]);
  await p2.close();
  await page.evaluate((ks) => ks.forEach((x) => localStorage.setItem(x[0], x[1])), keep);
}
/* 4-2. 見本の議事録（書き方の手本）: 保存しない・題の右肩に星・出席者は役の名前（実名を出さない）。担当の実名は別紙 */
const dbN0 = DB.size, names = STAFF.map((x) => String(x.name || '')).filter(Boolean);
const pS = await paper(() => page.click('#cmtSampleAllBtn'), 'sample');
const pSx = { stars: (pS.text.match(/★/g) || []).length, named: names.filter((n) => pS.text.includes(n)) };
t('見本の紙: 1回ごとに1枚・全部の題に星・出席者は役の名前で、職員の実名が1つも出ない', pS.n >= 2 && pS.pages === pS.n && pSx.stars === pS.n && /委員長/.test(pS.text) && pSx.named.length === 0, [pS.n, pS.pages, pSx]);
const pR = await paper(() => page.click('#cmtRosterBtn'), 'roster');
t('別紙（担当の一覧）: 星なし・今の担当の実名が出る', pR.n === 1 && /委員会・係の担当の一覧/.test(pR.text) && !/★/.test(pR.text) && names.some((n) => pR.text.includes(n)), pR.text.slice(0, 200));
/* 開いている委員会を替えた後の「見本の議事録を印刷」は、今開いている委員会の紙になる */
const oneLab = await page.evaluate(() => { const b = document.querySelector('#cmtOrgCard h3, #cmtOrgTtl'); return b ? b.textContent : ''; });
const pO = await paper(() => page.click('#cmtSampleOneBtn'), 'sample_one');
const pOx = await page.evaluate(() => (document.querySelector('#cmtMeet') || document.body).textContent.length);
t('この委員会の見本: 会議の箱のボタンから・全部の題に星・職員の実名が出ない', pO.n >= 1 && (pO.text.match(/★/g) || []).length === pO.n && names.filter((n) => pO.text.includes(n)).length === 0 && pOx > 0, [pO.n, oneLab]);
/* 4-3. 見本を元に、開催した会議を記録する: 議題だけ入る・話し合った事と決まった事は空（例は薄い字だけ）・出席者は誰も付かない・出席者なしでは保存できない */
await page.click('#cmtFromSampleBtn');
const fs1 = await page.evaluate(() => ({ st: document.getElementById('cmeStatus').value, ag: document.getElementById('cmeAgenda').value, di: document.getElementById('cmeDiscuss').value, de: document.getElementById('cmeDecide').value,
  ph: document.getElementById('cmeDiscuss').placeholder, chk: document.querySelectorAll('#cmeAtt input:checked').length, msg: document.getElementById('cmeState').textContent }));
await page.locator('#cmtMeetDlg').screenshot({ path: path.join(OUT, '5_from_sample.png') });
t('見本から書き起こす窓: 種類は開催・議題だけ入る・話し合った事と決まった事は空・例は薄い字・出席者は0人', fs1.st === 'held' && /^1\. /.test(fs1.ag) && fs1.di === '' && fs1.de === '' && /書き方の例/.test(fs1.ph) && fs1.chk === 0 && /議題だけ見本から入れました/.test(fs1.msg), fs1);
await page.selectOption('#cmeStatus', 'plan');
t('見本から書き起こす窓: 種類を変えたら見本の案内が消える', !/議題だけ見本から/.test(await page.evaluate(() => document.getElementById('cmeState').textContent)));
await page.selectOption('#cmeStatus', 'held');
const dbN1 = DB.size; await page.click('#cmeSave'); await page.waitForTimeout(300);
const fs2 = await page.evaluate(() => ({ open: document.getElementById('cmtMeetDlg').open, msg: document.getElementById('cmeState').textContent }));
t('見本から書き起こす窓: 出席した方を入れないと保存できない（記録が増えない）', fs2.open === true && DB.size === dbN1 && /出席/.test(fs2.msg), fs2);
const closeDlg = async () => { await page.click('#cmeClose'); await page.waitForTimeout(400); await page.getByRole('button', { name: 'OK', exact: true }).click({ timeout: 1500 }).catch(() => {}); await page.waitForFunction(() => !document.getElementById('cmtMeetDlg').open); };
await closeDlg();
await page.click('#cmtmHeldBtn');
t('ふつうの「開催した会議を記録する」には書き方の例が残らない', await page.evaluate(() => document.getElementById('cmeDiscuss').placeholder === '' && document.getElementById('cmeDecide').placeholder === ''));
await closeDlg();
t('見本と別紙は保存しない（記録の件数が増えない）・ふつうの議事録の紙には星が無い', DB.size === dbN0 && !/★/.test(p1.text), [dbN0, DB.size]);

/* 5. 開催していない期間の記録をまとめて作る（開催した事にはしない） */
/* ほかの端末が同じ期間の記録を先に作っていた形（この画面の一覧にはまだ無い） */
DB.set('sk20240401bcp', { id: 'sk20240401bcp', code: 'bcp', status: 'skip', date: '2025-03-31', body: { from: '2024-04-01', to: '2025-03-31', reason: '先に書いた理由' }, rev: 1, at: '2026-12-25T09:00:00+09:00', void: false });
/* 周期の選びかけは、会議の箱を描き直しても残る */
await page.selectOption('#cmtmMonths', '4');
await page.evaluate(() => { CmtMeet.renderSum(); CmtMeet.renderOrg(); });
t('周期の選びかけが描き直しで戻らない', await page.evaluate(() => document.getElementById('cmtmMonths').value) === '4');
await page.selectOption('#cmtmMonths', '6');
await page.fill('#cmtAlias', '打ちかけの通称');
const before = [...DB.values()].filter((r) => r.status === 'held').length;
await page.click('#cmtSkipAllBtn');
await page.waitForTimeout(500);
await page.getByRole('button', { name: 'OK', exact: true }).click();
try { await page.waitForFunction(() => /開催していない期間の記録を \d+件作りました/.test(document.getElementById('cmtState').textContent), null, { timeout: 30000 }); } catch (e) { await page.screenshot({ path: path.join(OUT, 'dbg.png') }); console.log('DBG', await page.evaluate(() => [document.getElementById('cmtState').textContent, document.getElementById('cmtSkipAllBtn') && document.getElementById('cmtSkipAllBtn').outerHTML, document.querySelectorAll('dialog[open]').length]), DB.size, errs); throw e; }
const skips = [...DB.values()].filter((r) => r.status === 'skip');
t('まとめて作るのは「開催していない」という記録だけ（開催した記録は増えない・期間が入る・中身は空）',
  skips.length >= 5 && [...DB.values()].filter((r) => r.status === 'held').length === before && skips.every((r) => r.body.from && r.body.to && !r.body.discuss && !r.body.attendees), [skips.length, skips[0]]);
t('ほかの端末が先に作っていた期間は二重に作らない（先の記録の理由が残る）', /二重に作っていません/.test(await page.textContent('#cmtState')) && [...DB.values()].filter((r) => r.code === 'bcp' && r.status === 'skip' && r.body.from === '2024-04-01').length === 1 && DB.get('sk20240401bcp').body.reason === '先に書いた理由', [await page.textContent('#cmtState')]);
await page.waitForFunction(() => /記録の無い開催していない期間 0件/.test(document.querySelector('#cmtMeetSum p') ? document.querySelector('#cmtMeetSum p').textContent : ''));
t('会議の記録を保存しても、構成図の欄の打ちかけが消えない', await page.inputValue('#cmtAlias') === '打ちかけの通称');
await page.fill('#cmtAlias', await page.evaluate(() => cmtAliasSaved));
t('まとめて作った後は、記録なしの期間が0件', /記録の無い開催していない期間 0件/.test(await page.textContent('#cmtMeetSum p')));
const p3 = await paper(() => page.click('#cmtMeet tr.cmtm-skip td.act button:nth-of-type(2)'), 'skip');
t('未開催の記録の紙: 「この期間は開催していません」と出る', p3.pages === 1 && /開催していない期間の記録/.test(p3.text) && /この期間は開催していません/.test(p3.text), p3);

/* 6. 係の割り振りの案 → まとめて保存 */
await page.click('#cmtAsgBtn');
await page.waitForSelector('#cmtAsgDlg[open]');
const asg = await page.evaluate(() => [...document.querySelectorAll('#cmaBody tr')].map((tr) => ({ code: tr.querySelector('select').getAttribute('data-code'), role: tr.querySelector('select').getAttribute('data-role'), id: tr.querySelector('select').value, why: tr.lastChild.textContent })));
t('割り振りの案: 空いている役だけ・感染対策は看護職・今いる方は動かさない',
  asg.length >= 8 && !asg.some((a) => a.code === 'abuse') && !asg.some((a) => a.code === 'safety') && asg.some((a) => a.code === 'restraint' && a.role === 'chair' && a.id === 'S0004'), asg);
await page.locator('#cmtAsgDlg').screenshot({ path: path.join(OUT, '5_assign.png') });
await page.click('#cmaDo');
await page.waitForFunction(() => /人を登録しました/.test(document.getElementById('cmtState').textContent));
const sv = saves[saves.length - 1];
t('割り振りの保存: 1人1行でまとめて送り、今の所属を残したまま足す', sv.length >= 4 && sv.every((r) => Array.isArray(r.fields.committeesJson)) && STAFF[0].committeesJson.some((c) => c.code === 'abuse' && c.role === 'chair'), sv);
await page.click('#cmtAsgBtn'); await page.waitForSelector('#cmtAsgDlg[open]');
t('割り振った後は、空いている役が残らない', await page.evaluate(() => document.querySelectorAll('#cmaBody tr').length) === 0);
await page.click('#cmaClose');

/* 7. 入れ替え */
await page.evaluate(() => cmtPick('abuse', false));
await page.click('#cmtOrg .cmt-card .sw');
await page.waitForSelector('#cmtSwapDlg[open]');
await page.selectOption('#cmsPerson', 'S0007');
await page.click('#cmsDo');
await page.waitForFunction(() => /入れ替えました/.test(document.getElementById('cmtState').textContent));
const sw = saves[saves.length - 1];
t('入れ替え: 外す方と入る方の2行を1回で送り、同じ役で入る', sw.length === 2 && STAFF[6].committeesJson.some((c) => c.code === 'abuse' && c.role === 'chair') && !STAFF[0].committeesJson.some((c) => c.code === 'abuse'), sw);

/* 8. iPhone の幅・例外 */
await page.setViewportSize({ width: 390, height: 844 });
await page.locator('#cmtMeetCard').scrollIntoViewIfNeeded();
await page.screenshot({ path: path.join(OUT, '6_iphone.png') });
t('iPhone の幅で横にはみ出さない', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]));
t('画面の例外 0', !errs.length, errs);
await browser.close(); srv.close && srv.close();
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
