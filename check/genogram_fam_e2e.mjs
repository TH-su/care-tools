/* check/genogram_fam_e2e.mjs — 家族構成図：入居者マスタの家族の欄を正本として読み、図で直した人を「直しの候補」として送る（2026-12-12 本人指示）の通し試験
 *   node check/genogram_fam_e2e.mjs
 * 本物の Chromium で genogram.html?resident=T901 を開き（入居者マスタの読み取り SUResRead と共通 DB の SUAuth は偽物・外へは出ない）、
 *   1. 事務所の端末・事務所のログイン: 開いただけでは図も端末の控えも変わらない。family の欄だけを読み、見出しに「違い n」が出る
 *   2. 窓: 違う方の行（既定は「図を入居者マスタに合わせる」）・入居者マスタにしかいない方・図にだけいる方の数。危ない文字はそのまま文字
 *   3. 合わせる: 図の人が入居者マスタの値になり、候補は送らない
 *   4. 図で直す（氏名・連絡先）→ 既定は「候補を送る」→ 確かめの窓の後 geno_fam_propose に直す前と後が入る
 *   5. 保存: 連絡先は端末の控えに入らない・氏名を直した人には結び付けの印（famLink）だけが残る
 *   6. キーパーソンの印を付けると図の人に kp が付き、違いに数える
 *   7. 「図に足す」で入居者マスタにしかいない方が図に入る（連絡先は入れない）
 *   8. 別の方の図に切り替えるとボタンが消える
 *   9. 現場の端末・入居者マスタを切り替える前（liveReady が偽）: ボタンを出さず、入居者マスタも共通 DB も読まない
 *  10. 共通 DB に候補の関数がまだ無い時: 窓に「準備中」・送る方は選べない
 *   画面のエラー 0
 * ★架空データだけ（見本の氏名・000 で始まる番号）。check/out/genogram_fam/ に絵を残す。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, ensureDir } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = ensureDir(path.join(HERE, 'out', 'genogram_fam'));
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } };

const RID = 'T901', RNAME = '架空 甲';
const XSS = '<img src=x onerror="window.__xss=1">';
const FAMILY = [
  { name: '架空 乙', relation: '長男', phone: '000-0000-0001', address: '見本の住所', kp: true },
  { name: '架空 丙', relation: '長女', phone: '000-0000-0002', kp: false },
  { name: '架空 丁', relation: '次男', phone: '000-0000-0003', kp: false },
  { name: XSS, relation: '孫', phone: '', kp: false },
  { name: '架空 戊', relation: '父', phone: '', kp: false },   // 図では亡くなった方（違いにも候補にも「図にいない方」にもしない）
];
const DOC = {
  nodes: [
    { id: 'n1', type: 'female', x: 300, y: 200, name: RNAME, age: '', relation: '本人', note: '', deceased: false, isIP: true },
    { id: 'n2', type: 'male', x: 200, y: 320, name: '架空 乙', age: '', relation: '長男', note: '', deceased: false, isIP: false, kp: false },
    { id: 'n3', type: 'female', x: 400, y: 320, name: '架空 丙', age: '', relation: '長女', note: '', deceased: false, isIP: false },
    { id: 'n4', type: 'male', x: 300, y: 80, name: '架空 戊', age: '', relation: '夫', note: '', deceased: true, isIP: false },
    { id: 'n5', type: 'unknown', x: 520, y: 200, name: '見本 知人', age: '', relation: '知人', note: '', deceased: false, isIP: false },
  ],
  lines: [], frames: [], texts: [], updatedAt: '2026-12-01T00:00:00.000Z',
};
const OTHER = { nodes: [{ id: 'm1', type: 'male', x: 300, y: 200, name: '見本 別人', age: '', relation: '本人', note: '', deceased: false, isIP: true }], lines: [], frames: [], texts: [], updatedAt: '2026-12-01T00:00:00.000Z' };

async function open(browser, server, { device = 'office', live = true, listErr = null }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  /* 外への通信は全部止める（同じサイトの部品だけ通す）。切り替えスイッチは空 */
  await ctx.route((u) => !u.href.startsWith(server.url), (r) => r.abort());
  await ctx.route((u) => /su-backend\.json/.test(u.pathname), (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"supabase":{}}' }));
  const st = {
    su_device_role: device,
    su_residents_common: JSON.stringify({ residents: [{ masterId: RID, name: RNAME }] }),
    ['genogram:doc:' + RNAME]: JSON.stringify(DOC),
    ['genogram:doc:見本 別人']: JSON.stringify(OTHER),
    'genogram:index': JSON.stringify([{ name: RNAME, updatedAt: DOC.updatedAt }, { name: '見本 別人', updatedAt: OTHER.updatedAt }]),
  };
  await ctx.addInitScript(({ st, family, rid, rname, live, listErr }) => {
    if (!sessionStorage.getItem('__seeded')) { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); sessionStorage.setItem('__seeded', '1'); }
    const log = window.__log = { read: [], rpc: [] };
    window.SUResRead = {
      liveReady: () => Promise.resolve(live),
      call: (req, gasFn, opts) => { log.read.push({ req, opts }); return Promise.resolve({ section: { id: rid, name: rname, family: JSON.parse(JSON.stringify(family)) } }); },
    };
    let pending = JSON.parse(sessionStorage.getItem('__pend') || 'null'), seq = pending ? 5 : 0;   // 読み込み直しても反映待ちは残る（共通 DB の代わり）
    const client = {
      rpc: (name, args) => {
        log.rpc.push({ name, args: JSON.parse(JSON.stringify(args || {})) });
        if (name === 'geno_fam_list') {
          if (listErr || window.__listFail) return Promise.resolve({ data: null, error: { code: listErr || 'XX000', message: 'x' } });
          return Promise.resolve({ data: { ok: true, rows: pending ? [pending] : [] }, error: null });
        }
        if (name === 'geno_fam_propose') {
          pending = { id: '00000000-0000-4000-8000-00000000000' + (++seq), resident_id: args.p_resident, resident_name: args.p_name, state: 'pending', items: args.p_items, sent_at: '2026-12-12T01:00:00Z', rev: 1 };
          sessionStorage.setItem('__pend', JSON.stringify(pending));
          return Promise.resolve({ data: { ok: true, row: pending }, error: null });
        }
        return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'none' } });
      },
      auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
    };
    window.SUAuth = { STATUS: { OK: 'ok' }, client: () => client, check: () => Promise.resolve({ status: 'ok', role: 'office' }) };
  }, { st, family: FAMILY, rid: RID, rname: RNAME, live, listErr });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(server.url + '/genogram.html?resident=' + RID);
  await page.waitForFunction(() => window.GenoFamHost && window.GenoFamHost.state().doc.nodes.length >= 1 && window.GenoFam, null, { timeout: 20000 });
  return { ctx, page, errs };
}
const okDialog = async (page) => { const b = page.locator('.sud-dlg .sud-btn.pri:visible'); await b.waitFor({ timeout: 10000 }); await page.waitForTimeout(400); await b.click(); };
const famBtn = (page) => page.evaluate(() => { const b = document.getElementById('btnFam'); return { hidden: b.hidden, text: b.textContent }; });
const node = (page, id) => page.evaluate((id) => JSON.parse(JSON.stringify(window.GenoFamHost.state().doc.nodes.find((n) => n.id === id) || null)), id);
const select = (page, id) => page.evaluate((id) => { const s = window.GenoFamHost.state(); s.selectedId = id; s.selectedType = 'node'; window.GenoFamHost.showProperties(); }, id);

const server = await startServer(ROOT);
const browser = await chromium.launch();
try {
  console.log('\n— 1. 事務所の端末で開く —');
  const { ctx, page, errs } = await open(browser, server, {});
  await page.waitForFunction(() => /違い/.test(document.getElementById('btnFam').textContent), null, { timeout: 15000 });
  const b1 = await famBtn(page);
  t('見出しに「入居者マスタの家族（違い 1）」が出る（キーパーソンの印の違い1人）', !b1.hidden && b1.text === '入居者マスタの家族（違い 1）', b1);
  const log1 = await page.evaluate(() => window.__log);
  t('入居者マスタは family の欄だけを番号で読む（Google へは読まない）', log1.read.length === 1 && log1.read[0].req.action === 'getSection' && log1.read[0].req.id === RID
    && log1.read[0].req.section === 'family' && log1.read[0].opts.screen === 'genogram', log1.read);
  t('反映待ちの候補を共通 DB に聞く（geno_fam_list・この方の番号）', log1.rpc.some((x) => x.name === 'geno_fam_list' && x.args.p_resident === RID), log1.rpc);
  const s1 = await page.evaluate((k) => ({ raw: localStorage.getItem(k), nodes: JSON.stringify(window.GenoFamHost.state().doc.nodes) }), 'genogram:doc:' + RNAME);
  t('開いただけでは端末の控えも画面の図も変わらない', s1.raw === JSON.stringify(DOC) && s1.nodes === JSON.stringify(DOC.nodes), s1.raw);
  await page.screenshot({ path: path.join(OUT, '1-open.png') });

  console.log('\n— 2. 窓 —');
  await page.click('#btnFam');
  await page.waitForSelector('#famModal:not([hidden]) .fam-row');
  const m2 = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('#famBody .fam-row')].map((f) => ({ legend: f.querySelector('legend').textContent, checked: (f.querySelector('input:checked') || {}).value })),
    only: [...document.querySelectorAll('#famBody .fam-only li')].map((li) => li.textContent),
    text: document.getElementById('famBody').innerText, img: document.querySelectorAll('#famBody img').length, xss: window.__xss,
  }));
  t('違う方は「架空 乙」の1行・既定は「図を入居者マスタに合わせる」', m2.rows.length === 1 && m2.rows[0].legend === '架空 乙' && m2.rows[0].checked === 'match', m2.rows);
  t('入居者マスタにしかいない方（2人）を並べる', m2.only.length === 2 && /架空 丁（次男）/.test(m2.only[0]), m2.only);
  t('危ない文字の氏名はそのまま文字で出る（絵にならない・動かない）', m2.only[1].indexOf(XSS) === 0 && m2.img === 0 && m2.xss === undefined, m2.only[1]);
  t('図にだけいる方は1人（本人・亡くなった方は数えない）', /図にだけいる方が 1人/.test(m2.text), m2.text);
  t('図で亡くなった方（架空 戊）は、違いにも「図にいない方」にも出ない', !/架空 戊/.test(m2.text), m2.text);
  t('キーパーソンの印に触っていない図の人（架空 丙）は、入居者マスタと違いにしない', !m2.rows.some((r) => r.legend === '架空 丙'), m2.rows);
  t('連絡先は窓に出ない（キーパーソンの違いだけ）', !/000-0000/.test(m2.text), m2.text);
  await page.screenshot({ path: path.join(OUT, '2-modal.png') });

  console.log('\n— 3. 図を入居者マスタに合わせる —');
  await page.click('#btnFamDo');
  const d3 = await page.locator('.sud-dlg:visible').innerText({ timeout: 10000 });
  t('合わせるだけの時も確かめの窓に合わせる方の名前を出す', /図を入居者マスタに合わせます: 架空 乙/.test(d3), d3);
  await okDialog(page);
  await page.waitForFunction(() => document.getElementById('famModal').hidden, null, { timeout: 10000 });
  const n2 = await node(page, 'n2');
  const b3 = await famBtn(page);
  const log3 = await page.evaluate(() => window.__log.rpc.filter((x) => x.name === 'geno_fam_propose'));
  t('図の「架空 乙」にキーパーソンの印が付き、違いが無くなる', n2.kp === true && n2.name === '架空 乙' && n2.relation === '長男' && b3.text === '入居者マスタの家族', { n2, b3 });
  t('合わせるだけの時は候補を送らない', log3.length === 0, log3);
  t('合わせた人に連絡先は入らない（図の文書に phone は無い）', !('phone' in n2) && !('address' in n2), n2);

  console.log('\n— 4. 図で直して候補を送る —');
  await select(page, 'n3');
  const pv = await page.evaluate(() => ({ row: document.getElementById('pPhoneRow').hidden, phone: document.getElementById('pPhone').value, kp: document.getElementById('pKp').checked, hint: document.getElementById('pFamHint').textContent }));
  t('入居者マスタの家族の方を選ぶと、連絡先の欄に入居者マスタの値が出る', pv.row === false && pv.phone === '000-0000-0002' && pv.kp === false && /入居者マスタの家族の欄の方/.test(pv.hint), pv);
  await page.fill('#pName', '架空 丙改');
  await page.fill('#pPhone', '000-0000-0009');
  await page.waitForFunction(() => /違い 1/.test(document.getElementById('btnFam').textContent));
  await page.click('#btnFam');
  await page.waitForSelector('#famModal:not([hidden]) .fam-row');
  const m4 = await page.evaluate(() => { const f = document.querySelector('#famBody .fam-row'); return { legend: f.querySelector('legend').textContent, checked: f.querySelector('input:checked').value, diffs: f.querySelector('.fam-diffs').innerText }; });
  t('直した方の既定は「入居者マスタへ直しの候補を送る」', m4.legend === '架空 丙改' && m4.checked === 'send' && /架空 丙/.test(m4.diffs) && /000-0000-0009/.test(m4.diffs), m4);
  await page.click('#btnFamDo');
  await okDialog(page);
  await page.waitForFunction(() => window.__log.rpc.some((x) => x.name === 'geno_fam_propose') && document.getElementById('famModal').hidden, null, { timeout: 10000 });
  const pr = await page.evaluate(() => window.__log.rpc.filter((x) => x.name === 'geno_fam_propose'));
  const it = pr[0] && pr[0].args.p_items;
  t('geno_fam_propose を1回・この方の番号と氏名で送る', pr.length === 1 && pr[0].args.p_resident === RID && pr[0].args.p_name === RNAME, pr);
  t('直す前（入居者マスタ）と後（図）が入る', Array.isArray(it) && it.length === 1
    && JSON.stringify(it[0].before) === JSON.stringify({ name: '架空 丙', relation: '長女', phone: '000-0000-0002', kp: false })
    && JSON.stringify(it[0].after) === JSON.stringify({ name: '架空 丙改', relation: '長女', phone: '000-0000-0009', kp: false }), it);
  const n3 = await node(page, 'n3');
  t('送っても図はそのまま（図は直した値のまま）', n3.name === '架空 丙改', n3);
  await page.click('#btnFam');
  await page.waitForSelector('#famModal:not([hidden]) .fam-state');
  const st4 = await page.evaluate(() => document.querySelector('#famBody .fam-state').textContent);
  t('窓を開き直すと反映待ちの候補が出る', /反映待ちの候補があります/.test(st4) && /1人分/.test(st4), st4);
  await page.click('#btnFamCancel');

  console.log('\n— 5. 保存 —');
  await page.click('#btnSave');
  await page.waitForTimeout(500);
  const s5 = await page.evaluate((k) => {
    let all = ''; for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); all += key + '=' + localStorage.getItem(key) + '\n'; }
    let all2 = ''; for (let i = 0; i < sessionStorage.length; i++) { const key = sessionStorage.key(i); if (key === '__pend') continue; all2 += sessionStorage.getItem(key) + '\n'; }   // __pend は試験の偽の共通 DB の控え（画面の物ではない）
    const d = JSON.parse(localStorage.getItem(k) || 'null');
    return { all, all2, n3: d && d.nodes.find((n) => n.id === 'n3'), n2: d && d.nodes.find((n) => n.id === 'n2') };
  }, 'genogram:doc:' + RNAME);
  t('保存した図に、氏名を直した人の結び付けの印（入居者マスタの氏名）が残る', s5.n3 && s5.n3.name === '架空 丙改' && s5.n3.famLink === '架空 丙', s5.n3);
  t('氏名を直していない人には結び付けの印を足さない・キーパーソンの印は残る', s5.n2 && !('famLink' in s5.n2) && s5.n2.kp === true, s5.n2);
  t('連絡先（直した値・入居者マスタの値）は端末の控えのどこにも無い', !/000-0000-000[1239]/.test(s5.all) && !/000-0000-000[1239]/.test(s5.all2), (s5.all.match(/000-0000-\d+/g) || []));

  console.log('\n— 5b. 読み込み直した後も、反映待ちの直しを消さない —');
  /* 反映待ちに、図にいない方（架空 丁）の直しも入っている場面にする */
  await page.evaluate(() => { const p = JSON.parse(sessionStorage.getItem('__pend'));
    p.items.push({ before: { name: '架空 丁', relation: '次男', phone: '000-0000-0003', kp: false }, after: { name: '架空 丁', relation: '三男', phone: '000-0000-0003', kp: false } });
    sessionStorage.setItem('__pend', JSON.stringify(p)); });
  await page.reload();
  await page.waitForFunction(() => /違い 1/.test(document.getElementById('btnFam').textContent), null, { timeout: 15000 });
  await page.click('#btnFam');
  await page.waitForSelector('#famModal:not([hidden]) .fam-row');
  const m5b = await page.evaluate(() => { const f = document.querySelector('#famBody .fam-row'); return { legend: f.querySelector('legend').textContent, checked: f.querySelector('input:checked').value, diffs: f.querySelector('.fam-diffs').innerText, keep: (f.querySelector('.fam-note') || {}).textContent || '' }; });
  t('開き直しても、反映待ちの方の既定は「送る」・送った連絡先は引き継ぐと窓に出る（メモリには戻さない）', m5b.legend === '架空 丙改' && m5b.checked === 'send' && !/000-0000-0009/.test(m5b.diffs)
    && /反映待ちの直しも引き継ぎます：連絡先 → 000-0000-0009/.test(m5b.keep), m5b);
  await page.click('#btnFamDo');
  const d5b = await page.locator('.sud-dlg:visible').innerText({ timeout: 10000 });
  await okDialog(page);
  await page.waitForFunction(() => window.__log.rpc.some((x) => x.name === 'geno_fam_propose'), null, { timeout: 10000 });
  const its5b = await page.evaluate(() => window.__log.rpc.filter((x) => x.name === 'geno_fam_propose').pop().args.p_items);
  t('送り直すと、窓に出ていない反映待ちの方（架空 丁）の直しも残して送る', its5b.length === 2 && its5b.some((x) => x.before.name === '架空 丙' && x.after.phone === '000-0000-0009')
    && its5b.some((x) => x.before.name === '架空 丁' && x.after.relation === '三男') && /反映待ちのまま一緒に送り直す方: 架空 丁/.test(d5b), { its5b, d5b });
  t('送る直前に反映待ちの一覧を読み直す', await page.evaluate(() => window.__log.rpc.filter((x) => x.name === 'geno_fam_list').length >= 2));
  await page.waitForFunction(() => document.getElementById('famModal').hidden, null, { timeout: 10000 });

  console.log('\n— 5c. 送る直前に反映待ちを読めない時は送らない —');
  await select(page, 'n2');
  await page.fill('#pRelation', '長男改');
  await page.evaluate(() => { window.__listFail = true; });
  const nP = await page.evaluate(() => window.__log.rpc.filter((x) => x.name === 'geno_fam_propose').length);
  await page.click('#btnFam');
  await page.waitForSelector('#famModal:not([hidden]) .fam-row');
  await page.click('#btnFamDo');
  const d5c = await page.locator('.sud-dlg:visible').innerText({ timeout: 10000 });
  await okDialog(page);
  t('反映待ちを確かめられない時は送らずに知らせる（前に送った件を差し替えない）', /反映待ちの候補を確かめられませんでした/.test(d5c)
    && await page.evaluate((n) => window.__log.rpc.filter((x) => x.name === 'geno_fam_propose').length === n, nP), d5c);
  await page.evaluate(() => { window.__listFail = false; });

  console.log('\n— 5d. 反映待ちの方を「合わせる」にした時は送り直しに含めない —');
  t('確かめられなかった時は窓を開いたまま', await page.evaluate(() => !document.getElementById('famModal').hidden));
  await page.waitForTimeout(300);
  const rows5d = await page.evaluate(() => [...document.querySelectorAll('#famBody .fam-row')].map((f) => f.querySelector('legend').textContent));
  await page.evaluate(() => { document.querySelectorAll('#famBody .fam-row').forEach((f) => {
    const want = f.querySelector('legend').textContent === '架空 丙改' ? 'match' : 'send';
    const r = f.querySelector('input[value="' + want + '"]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }); });
  await page.click('#btnFamDo');
  const d5d = await page.locator('.sud-dlg:visible').innerText({ timeout: 10000 });
  await okDialog(page);
  await page.waitForFunction((n) => window.__log.rpc.filter((x) => x.name === 'geno_fam_propose').length === n + 1, nP, { timeout: 10000 });
  const its5d = await page.evaluate(() => window.__log.rpc.filter((x) => x.name === 'geno_fam_propose').pop().args.p_items);
  t('合わせた反映待ちの方（架空 丙）は送らず、直した方（架空 乙）と窓に出ていない反映待ち（架空 丁）を送る', rows5d.length === 2
    && its5d.length === 2 && its5d.some((x) => x.before.name === '架空 乙' && x.after.relation === '長男改') && its5d.some((x) => x.before.name === '架空 丁')
    && !its5d.some((x) => x.before.name === '架空 丙'), { rows5d, its5d, d5d });
  await page.waitForFunction(() => document.getElementById('famModal').hidden, null, { timeout: 10000 });
  await page.click('#btnFam');
  await page.waitForSelector('#famModal:not([hidden])');
  await page.waitForTimeout(300);
  const left5d = await page.evaluate(() => [...document.querySelectorAll('#famBody .fam-row')].map((f) => f.querySelector('legend').textContent));
  t('合わせた後、架空 丙改 は違いから消える（図が入居者マスタの氏名に戻る）', !left5d.includes('架空 丙改'), left5d);
  await page.click('#btnFamCancel');

  console.log('\n— 6. キーパーソンの印 —');
  await select(page, 'n5');
  const pv5 = await page.evaluate(() => ({ row: document.getElementById('pPhoneRow').hidden, hint: document.getElementById('pFamHint').textContent }));
  t('入居者マスタにいない方は連絡先の欄を出さず「図の側だけに残します」', pv5.row === true && /図の側だけに残します/.test(pv5.hint), pv5);
  await select(page, 'n4');
  t('亡くなった方は「入居者マスタへは送りません」', /亡くなった方は図の側だけ/.test(await page.evaluate(() => document.getElementById('pFamHint').textContent)));
  await select(page, 'n3');
  const cnt = (b) => +((/違い (\d+)/.exec(b.text) || [0, 0])[1]);
  const b6a = await famBtn(page);
  await page.check('#pKp');
  const n6 = await node(page, 'n3');
  const b6 = await famBtn(page);
  t('印を付けると図の人に kp が付き、違いに数える（付ける前より1つ増える）', n6.kp === true && cnt(b6) === cnt(b6a) + 1, { n6, b6a, b6 });
  t('キーパーソンの印は図に「KP」と描く', await page.evaluate(() => Konva.stages.some((sg) => sg.find('Text').some((x) => x.text() === 'KP'))));

  console.log('\n— 7. 図に足す —');
  await page.click('#btnFam');
  await page.waitForSelector('#famModal:not([hidden]) [data-famadd]');
  const before7 = await page.evaluate(() => window.GenoFamHost.state().doc.nodes.length);
  await page.click('#famBody [data-famadd]');
  const s7 = await page.evaluate(() => { const d = window.GenoFamHost.state().doc; const n = d.nodes[d.nodes.length - 1]; return { len: d.nodes.length, n: JSON.parse(JSON.stringify(n)), only: document.querySelectorAll('#famBody .fam-only li').length }; });
  t('「架空 丁（次男）」が図に入る（連絡先は入れない）', s7.len === before7 + 1 && s7.n.name === '架空 丁' && s7.n.relation === '次男' && !('phone' in s7.n), s7.n);
  t('足した方は入居者マスタにしかいない方の一覧から消える', s7.only === 1, s7.only);
  await page.keyboard.press('Escape');

  console.log('\n— 8. 別の方の図 —');
  await select(page, 'n2');
  await page.fill('#pPhone', '000-0000-0005');   // 送っていない連絡先の直し（図には保存しない）
  t('送っていない連絡先の直しがあると分かる', await page.evaluate(() => window.GenoFam.unsent() === true));
  await page.selectOption('#docList', '見本 別人');
  await okDialog(page);   // 保存していない変更（図に足した方）を破棄して開く
  const d8 = await page.locator('.sud-dlg:visible').innerText({ timeout: 10000 });
  t('別の図を開く前に、送っていない連絡先の直しを確かめる', /まだ送っていない連絡先の直し/.test(d8), d8);
  await okDialog(page);
  await page.waitForFunction(() => document.getElementById('btnFam').hidden, null, { timeout: 10000 });
  t('別の方の図ではボタンを出さない', (await famBtn(page)).hidden === true);
  t('画面のエラー 0', errs.length === 0, errs);
  await ctx.close();

  console.log('\n— 9. 現場の端末・切り替える前 —');
  for (const c of [{ name: '現場の端末', o: { device: 'field' } }, { name: '入居者マスタを切り替える前', o: { live: false } }]) {
    const r = await open(browser, server, c.o);
    await r.page.waitForTimeout(1500);
    const s9 = await r.page.evaluate(() => ({ hidden: document.getElementById('btnFam').hidden, log: window.__log, phoneRow: document.getElementById('pPhoneRow').hidden }));
    t(c.name + ': ボタンを出さない', s9.hidden === true, s9);
    t(c.name + ': 入居者マスタも共通 DB の候補も読まない', s9.log.read.length === 0 && !s9.log.rpc.some((x) => /^geno_fam_/.test(x.name)), s9.log);
    t(c.name + ': 画面のエラー 0', r.errs.length === 0, r.errs);
    await r.ctx.close();
  }

  console.log('\n— 10. 候補の関数がまだ無い —');
  {
    const r = await open(browser, server, { listErr: 'PGRST202' });
    await r.page.waitForFunction(() => /違い/.test(document.getElementById('btnFam').textContent), null, { timeout: 15000 });
    await select(r.page, 'n3');
    await r.page.fill('#pName', '架空 丙改');
    await r.page.click('#btnFam');
    await r.page.waitForSelector('#famModal:not([hidden]) .fam-warn');
    const s10 = await r.page.evaluate(() => ({ warn: document.querySelector('#famBody .fam-warn').textContent,
      send: [...document.querySelectorAll('#famBody input[value=send]')].map((x) => x.disabled), match: [...document.querySelectorAll('#famBody input[value=match]')].map((x) => x.checked) }));
    t('窓に「準備中」・送る方は選べず、合わせる方が選ばれている', /準備中/.test(s10.warn) && s10.send.every(Boolean) && s10.match.every(Boolean), s10);
    t('画面のエラー 0', r.errs.length === 0, r.errs);
    await r.ctx.close();
  }
} catch (e) {
  fail++; console.log('  ✗ 試験が途中で止まった  → ' + (e && e.stack || e));
} finally {
  await browser.close();
  server.close();
}
console.log('\n家族構成図の家族（入居者マスタ）の通し: ' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
