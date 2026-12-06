/* check/yakujo_manual_e2e.mjs — 入居者マスタ「📥 薬情の取り込み」の手で入れる印（2026-12-06 本人指示）を、
 * 本物の画面（resident-master.html）と架空の入居者・架空の薬情で通して確かめる。
 *
 *   node check/yakujo_manual_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること:
 *   1. 薬情よみとり 1.3 が手で入れる印（manual）を付けた書類だけ、振り分けと一覧に「✍ 手で入れる書類（理由）」が出る。印の無い書類・前の版の結果のファイルには出ない
 *   2. 印の書類はまとめて反映に入らず、1人ずつの理由に「手で入れる印の書類です」が出る
 *   3. 印の書類を確かめると、手で入れる欄が先に開き（焦点も欄へ）、確認表と「反映する」はまだ出ない
 *   4. 空のまま「この行で確認表を作る」を押すと止まる。行を入れて押すと、手で入れた行で確認表ができ、変える・足す行の全部に ⚠ が付く
 *   5. 印を全部付けて反映すると、送るのは手で入れた行の全文。変更記録の文に「手で入れた行」と書く。一致率の記録は行を数えず、理由の符号と typed だけ
 *   6. 「読み取った行に戻す」で読み取りの行の確認表に戻り、その行にも ⚠ が付く
 *   7. 印の文字と地の差は 4.5:1 以上・iPhone の幅で横にはみ出さない・印刷に出ない・画面の JS エラーなし
 * ★架空データだけ（CLAUDE.md §2-1）。通信は全部横取りし、外へは出ない。ログインの証明は架空の文字列を返す。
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

const MEDS = { R01: 'マグミット錠250mg 1回1錠 朝食後', R04: 'マグミット錠250mg 1回1錠 朝食後' };
const L = (t, x, y, w) => ({ t, x, y, w: w || 0.4, h: 0.02, c: 0.3 });
const IMG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP////////////////////////////////////////////////////////////////////////////////////8AAAsIAAEAAQEBEQD/xAAUAAEAAAAAAAAAAAAAAAAAAAAA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwBH/9k=';   // 1画素の白い画像（架空）
const page = (name, kana, drugs) => ({ no: 1, w: 1000, h: 1400, img: IMG, codes: { qr: 0, other: 0 }, lines: [
  L(name + ' 様', 0.1, 0.05), L(kana, 0.1, 0.07), L('調剤日 2026年11月01日', 0.5, 0.05),
  ...drugs.flatMap((d, i) => [L('Rp' + (i + 1) + ' ' + d[2] + ' 14日分', 0.1, 0.12 + i * 0.09, 0.6), L(d[0], 0.1, 0.15 + i * 0.09), L(d[1], 0.6, 0.15 + i * 0.09)]),
] });
/* 書類1（架空 一郎）: 手書きらしく読み違えた行（読み取りのまま反映すると誤る）。書類2（仮名 一郎）: 印の無い書類 */
const D1 = [['マグミツト錠25Omg', '1回1錠', '1日2回 朝夕食後']];
const D2 = [['マグミット錠250mg', '1回1錠', '1日2回 朝夕食後']];
const resultFile = (withMark) => JSON.stringify({ kind: 'yakujo-yomitori', v: 1, createdAt: new Date().toISOString(), skipped: [], docs: [
  Object.assign({ no: 1, file: 'a.jpg', type: 'photo', error: '', pages: [page('架空 一郎', 'カクウ イチロウ', D1)] }, withMark ? { manual: { on: true, why: ['hand', 'skew'] } } : {}),
  Object.assign({ no: 2, file: 'b.jpg', type: 'photo', error: '', pages: [page('仮名 一郎', 'カメイ イチロウ', D2)] }, withMark ? { manual: { on: false, why: [] } } : {}),
] });

const lum = (rgb) => { const c = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
async function run(withMark, viewport) {
  const applied = [];
  const ctx = await browser.newContext({ viewport: viewport || { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
    let res;
    if (body.action === 'medCand' && body.op === 'ping') res = { ok: true, build: 'check 反映記録' };
    else if (body.action === 'medCand' && body.op === 'apply') { applied.push(body); res = { ok: true }; }
    else {
      res = fx.respond(body);
      if (body.action === 'getResident' && res.record && MEDS[res.record.id] != null) { res.record.medsRegular = MEDS[res.record.id]; res.record.medsHistory = []; }
    }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(res) });
  });
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  await ctx.addInitScript((st) => { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); }, fx.storage);
  const p = await ctx.newPage();
  const errors = [], dialogs = [];
  p.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 200)));
  p.on('dialog', (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  await p.exposeFunction('__sudSeen', (m) => { dialogs.push(m); });
  await p.addInitScript(() => {
    new MutationObserver(() => {
      const g = document.querySelector('dialog.sud-dlg[open]');
      if (!g || g.__seen) return;
      g.__seen = true;
      window.__sudSeen((g.querySelector('.sud-msg') || {}).textContent || '');
      /* window.__sudManual の間は自動で OK を押さない（窓の答えを試験が選ぶ時） */
      setTimeout(() => { if (window.__sudManual) return; const b = g.querySelector('.sud-btn.pri'); if (b) b.click(); }, 0);
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await p.goto(srv.url + '/resident-master.html', { waitUntil: 'load' });
  await p.waitForFunction(() => Array.isArray(window.roster) && window.roster.length >= 6, null, { timeout: 20000 });
  await p.evaluate((txt) => { window.rmAccessToken_ = function () { return Promise.resolve('check-token'); }; window.yjOpen_(); window.yjLoadText_(txt); }, resultFile(withMark));
  await p.waitForSelector('#yjGo:not([disabled])', { timeout: 10000 });
  return { p, ctx, applied, errors, dialogs };
}
const tags = (p) => p.evaluate(() => Array.from(document.querySelectorAll('#yjBody .yj-handtag')).map((e) => e.textContent));

try {
  /* 1. 振り分け・一覧の印 */
  let r = await run(true);
  let tg = await tags(r.p);
  t('★振り分け: 印の書類だけに「✍ 手で入れる書類（傾き・手書きらしい）」が出る（理由は決まった順）', tg.length === 1 && tg[0] === '✍ 手で入れる書類（傾き・手書きらしい）', tg);
  const tc = await r.p.evaluate(() => { const e = document.querySelector('#yjBody .yj-handtag'), cs = getComputedStyle(e); return { fg: cs.color, bg: cs.backgroundColor }; });
  t('★印の文字と地の差は 4.5:1 以上', ratio(tc.fg, tc.bg) >= 4.5, tc);
  await r.p.click('#yjGo');
  await r.p.waitForFunction(() => window.yjSt && window.yjSt.preTotal > 0 && window.yjSt.preDone === window.yjSt.preTotal, null, { timeout: 20000 });
  const pre = await r.p.evaluate(() => window.yjSt.docs.map((x) => x.pre && { st: x.pre.st, why: x.pre.why }));
  t('★印の書類はまとめて反映に入らず、理由に「手で入れる印の書類です（傾き・手書きらしい）」', pre[0] && pre[0].st === 'ng' && pre[0].why.some((w) => /^手で入れる印の書類です（傾き・手書きらしい）$/.test(w)), pre[0]);
  t('印の無い書類は今までどおり（まとめて反映の対象）', pre[1] && pre[1].st === 'ok', pre[1]);
  tg = await tags(r.p);
  t('一覧の行にも印が出る（印の書類だけ）', tg.length === 1, tg);

  /* 2. 確かめる: 手で入れる欄が先に開く */
  await r.p.click('[data-yjdoc="0"]');
  await r.p.waitForFunction(() => window.yjSt.cur && window.yjSt.cur.loaded && !window.yjSt.cur.busy, null, { timeout: 20000 });
  let w = await r.p.evaluate(() => ({ box: !!document.querySelector('#yjBody .yj-hand'), ta: !!document.getElementById('yjTyped'), focus: document.activeElement && document.activeElement.id,
    table: !!document.querySelector('#yjBody .yj-tbl'), apply: !!document.getElementById('yjApply'), ocr: (document.getElementById('yjUseOcr') || {}).textContent,
    h: (document.getElementById('yjHandH') || {}).textContent, label: (document.querySelector('label[for="yjTyped"]') || {}).textContent }));
  t('★手で入れる欄が先に開き、焦点が欄にある', w.box && w.ta && w.focus === 'yjTyped', w);
  t('★欄には見えるラベルが付く・見出しに理由', w.label === '手で入れる薬の行' && w.h === '✍ 手で入れる書類です（傾き・手書きらしい）', w);
  t('★行の道を選ぶまで確認表と「反映する」は出ない', !w.table && !w.apply && w.ocr === '読み取った行で確かめる（手で入れない）', w);
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await r.p.screenshot({ path: path.join(shots, 'yj-manual-open.png') }); }

  /* 3. 空のまま押すと止まる */
  await r.p.click('#yjTypedGo');
  const msg = await r.p.evaluate(() => ({ mode: window.yjSt.cur.mode, m: (document.querySelector('#yjBody .mc-msg') || {}).textContent }));
  t('★空のまま押すと止まり、理由を出す（確認表を作らない）', msg.mode === 'ask' && /手で入れる薬の行がありません/.test(msg.m), msg);

  /* 4. 行を入れて確認表を作る */
  await r.p.fill('#yjTyped', 'マグミット錠250mg 2錠分2 朝夕食後\nランソプラゾールOD錠15mg「ケミファ」 1錠分1 夕食後');
  await r.p.click('#yjTypedGo');
  w = await r.p.evaluate(() => { const c = window.yjSt.cur; return { mode: c.mode, rows: c.rows.map((x) => ({ k: x.kind, line: x.line, warns: x.warns })), apply: document.getElementById('yjApply'), dis: (document.getElementById('yjApply') || {}).disabled,
    ta: (document.getElementById('yjTyped') || {}).value, back: (document.getElementById('yjUseOcr') || {}).textContent }; });
  const ca = w.rows.filter((x) => x.k === 'change' || x.k === 'add');
  t('★手で入れた行で確認表ができる（変える1・足す1）', w.mode === 'typed' && ca.length === 2 && w.rows.some((x) => x.k === 'change') && w.rows.some((x) => x.k === 'add'), w.rows);
  t('★変える・足す行の全部に「手で入れた行です」の ⚠', ca.every((x) => x.warns.some((m) => /^手で入れた行です/.test(m))), ca);
  t('★⚠ を確かめるまで「反映する」は押せない・打った行は欄に残る', w.dis === true && /ランソプラゾール/.test(w.ta) && w.back === '読み取った行に戻す', w);

  /* 4b. 確認表を作った後に欄を直すと、作り直すまで「反映する」を止める（反証レビュー 2026-12-06 指摘1） */
  await r.p.check('#yjId');
  { const n0 = await r.p.evaluate(() => document.querySelectorAll('[data-yjchk]').length);
    for (let i = 0; i < n0; i++) { const lc = r.p.locator('[data-yjchk]:not(:checked)').first(); if (await lc.count()) await lc.click(); } }
  await r.p.fill('#yjTyped', 'マグミット錠250mg 1錠分1 朝食後');
  let st = await r.p.evaluate(() => ({ dis: document.getElementById('yjApply').disabled, note: !document.getElementById('yjTypedStale').hidden, stale: window.yjSt.cur.stale }));
  t('★確認表の後に欄を直すと「反映する」が止まり、作り直しの知らせが出る', st.dis === true && st.note === true && st.stale === true, st);
  await r.p.evaluate(() => { const b = document.getElementById('yjApply'); b.disabled = false; b.click(); });
  await r.p.waitForTimeout(300);
  st = await r.p.evaluate(() => ({ status: window.yjSt.docs[0].status, m: (document.querySelector('#yjBody .mc-msg') || {}).textContent }));
  t('★止めを外して押しても送らない（直す前の表で書かない）', st.status !== 'done' && r.applied.length === 0 && /押すまで反映できません/.test(st.m || ''), st);
  await r.p.fill('#yjTyped', 'マグミット錠250mg 2錠分2 朝夕食後\nランソプラゾールOD錠15mg「ケミファ」 1錠分1 夕食後');
  await r.p.click('#yjTypedGo');
  /* 印を付けた確認表を作り直すので確かめの窓が出る（OK は run の見張りが押す） */
  await r.p.waitForFunction(() => !window.yjSt.cur.stale, null, { timeout: 5000 });
  st = await r.p.evaluate(() => ({ stale: window.yjSt.cur.stale, note: !document.getElementById('yjTypedStale').hidden }));
  t('「この行で確認表を作る」を押し直すと止めが外れる', st.stale === false && st.note === false, st);

  /* 5. 確かめて反映 */
  await r.p.check('#yjId');
  const n = await r.p.evaluate(() => document.querySelectorAll('[data-yjchk]').length);
  /* 印を付けるたびに確認表を描き直すので、毎回まだの印を探し直して押す */
  for (let i = 0; i < n; i++) { const lc = r.p.locator('[data-yjchk]:not(:checked)').first(); if (await lc.count()) await lc.click(); }
  const dis = await r.p.evaluate(() => document.getElementById('yjApply').disabled);
  t('全部の ⚠ を確かめると「反映する」が押せる', dis === false, dis);
  await r.p.click('#yjApply');
  await r.p.waitForFunction(() => window.yjSt && window.yjSt.docs[0].status === 'done', null, { timeout: 20000 });
  const ap = r.applied[0] || {};
  t('★送るのは手で入れた行の全文（読み違えた名前は入らない）', /マグミット錠250mg/.test(ap.after || '') && /ランソプラゾールOD錠15mg/.test(ap.after || '') && !/マグミツト|25Omg/.test(ap.after || ''), ap.after);
  t('★変更記録の文に「手で入れた行（原本から）」と書く（氏名・理由は書かない）', /手で入れた行（原本から）/.test(ap.srcText || '') && !/文字読み取り/.test(ap.srcText || '') && !/傾き|手書き/.test(ap.srcText || ''), ap.srcText);
  const met = await r.p.evaluate(() => JSON.parse(localStorage.getItem('yj_metrics') || 'null'));
  const last = met && met.list && met.list[met.list.length - 1];
  t('★一致率の記録は行を数えず、理由の符号と typed だけ（氏名・薬名なし）', last && last.rows === 0 && last.fixed === 0 && last.typed === true && JSON.stringify(last.mk) === '["skew","hand"]' && !/マグミット|架空|R01/.test(JSON.stringify(last)), last);
  const mt = await r.p.evaluate(() => document.getElementById('yjMetric').textContent);
  t('一致率の欄に「手で入れる印 1 件（…／手で入れた行で反映 1 件）」', /手で入れる印 1 件（傾き 1・手書きらしい 1／手で入れた行で反映 1 件）/.test(mt), mt);
  t('画面の JS エラーなし（手で入れた行）', r.errors.length === 0, r.errors);
  await r.ctx.close();

  /* 6. 読み取った行で確かめる → 戻す */
  r = await run(true);
  await r.p.click('#yjGo');
  await r.p.waitForFunction(() => window.yjSt && window.yjSt.preDone === window.yjSt.preTotal, null, { timeout: 20000 });
  await r.p.click('[data-yjdoc="0"]');
  await r.p.waitForFunction(() => window.yjSt.cur && window.yjSt.cur.loaded && !window.yjSt.cur.busy, null, { timeout: 20000 });
  await r.p.click('#yjUseOcr');
  w = await r.p.evaluate(() => { const c = window.yjSt.cur; return { mode: c.mode, rows: c.rows.filter((x) => x.kind === 'change' || x.kind === 'add').map((x) => x.warns), table: !!document.querySelector('#yjBody .yj-tbl'),
    box: !!document.getElementById('yjTyped'), note: (document.querySelector('#yjBody .yj-hand .yj-sub:last-child') || {}).textContent }; });
  t('★読み取った行で確かめると確認表が出る（手で入れる欄は上に残る）', w.mode === 'ocr' && w.table && w.box, w);
  await r.p.fill('#yjTyped', 'カクウ錠1mg 1錠分1 朝食後');
  { const so = await r.p.evaluate(() => ({ stale: !!window.yjSt.cur.stale, note: !document.getElementById('yjTypedStale').hidden }));
    t('★読み取った行で確かめている時は、欄を触っても「反映する」の止めを立てない（止めを外すボタンが無いため）', so.stale === false && so.note === false, so); }
  /* 6b. 確認表に印を付けた後に書き方を切り替えると、作り直す前に確かめる（2026-12-06 本人指示） */
  await r.p.locator('[data-yjchk]:not(:checked)').first().click();
  await r.p.evaluate(() => { window.__sudManual = true; });
  await r.p.click('#yjTypedGo');
  await r.p.waitForSelector('dialog.sud-dlg[open]', { timeout: 10000 });
  const dq = await r.p.textContent('dialog.sud-dlg[open] .sud-msg');
  t('★印を付けた後の切り替えは確かめの窓を出す', /確認表で直した行・付けた印は消えます。手で入れた行で確認表を作り直してよいですか？/.test(dq), dq);
  await r.p.evaluate(() => document.querySelector('dialog.sud-dlg[open] .sud-btn:not(.pri)').click());
  await r.p.waitForTimeout(200);
  let sw = await r.p.evaluate(() => ({ mode: window.yjSt.cur.mode, ck: window.yjSt.cur.rows.filter((x) => x.checked).length }));
  t('★キャンセルなら作り直さない（読み取った行のまま・印も残る）', sw.mode === 'ocr' && sw.ck >= 1, sw);
  await r.p.click('#yjTypedGo');
  await r.p.waitForSelector('dialog.sud-dlg[open]', { timeout: 10000 });
  await r.p.evaluate(() => document.querySelector('dialog.sud-dlg[open] .sud-btn.pri').click());
  await r.p.waitForFunction(() => window.yjSt.cur.mode === 'typed', null, { timeout: 5000 });
  sw = await r.p.evaluate(() => ({ mode: window.yjSt.cur.mode, ck: window.yjSt.cur.rows.filter((x) => x.checked).length, dlg: !!document.querySelector('dialog.sud-dlg[open]') }));
  await r.p.evaluate(() => { window.__sudManual = false; });
  t('★OK なら手で入れた行で作り直す（印は外れる）', sw.mode === 'typed' && sw.ck === 0 && !sw.dlg, sw);
  await r.p.click('#yjUseOcr');
  await r.p.waitForTimeout(300);
  sw = await r.p.evaluate(() => ({ mode: window.yjSt.cur.mode, dlg: !!document.querySelector('dialog.sud-dlg[open]') }));
  t('★何も直していなければ確かめずに切り替える', sw.mode === 'ocr' && !sw.dlg, sw);
  t('★読み取った行でも、変える・足す行に「手で入れる印の書類です」の ⚠', w.rows.length > 0 && w.rows.every((ws) => ws.some((m) => /^手で入れる印の書類です（傾き・手書きらしい）/.test(m))), w.rows);
  await r.p.emulateMedia({ media: 'print' });
  const pv = await r.p.evaluate(() => getComputedStyle(document.getElementById('mYakujo')).display);
  t('★印刷では取り込みの窓ごと出ない（手で入れる欄も紙に出ない）', pv === 'none', pv);
  t('画面の JS エラーなし（読み取った行）', r.errors.length === 0, r.errors);
  await r.ctx.close();

  /* 7. 前の版の結果のファイル（印の項目が無い）と iPhone の幅 */
  r = await run(false, { width: 390, height: 844 });
  tg = await tags(r.p);
  t('★前の版の結果のファイルでは印を出さない', tg.length === 0, tg);
  await r.ctx.close();
  r = await run(true, { width: 390, height: 844 });
  await r.p.click('#yjGo');
  await r.p.waitForFunction(() => window.yjSt && window.yjSt.preDone === window.yjSt.preTotal, null, { timeout: 20000 });
  await r.p.click('[data-yjdoc="0"]');
  await r.p.waitForFunction(() => window.yjSt.cur && window.yjSt.cur.loaded && !window.yjSt.cur.busy, null, { timeout: 20000 });
  const ov = await r.p.evaluate(() => { const b = document.querySelector('#yjBody .yj-hand').getBoundingClientRect(), ta = document.getElementById('yjTyped');
    return { right: b.right, vw: document.documentElement.clientWidth, fs: parseFloat(getComputedStyle(ta).fontSize), bh: document.getElementById('yjTypedGo').getBoundingClientRect().height }; });
  t('★iPhone の幅で手で入れる欄が横にはみ出さない・入力の文字 16px 以上・ボタン 44px 以上', ov.right <= ov.vw + 0.5 && ov.fs >= 16 && ov.bh >= 44, ov);
  if (shots) await r.p.screenshot({ path: path.join(shots, 'yj-manual-iphone.png') });
  t('画面の JS エラーなし（iPhone）', r.errors.length === 0, r.errors);
  await r.ctx.close();
} finally {
  await browser.close();
  await srv.close();
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
