/* check/facesheet_emg_e2e.mjs — フェイスシートの「病院・救急隊用」の紙を、本物の画面と架空の方で通して確かめる（本人指示 2026-12-21）
 *
 *   node check/facesheet_emg_e2e.mjs [--shots <撮影の置き場>]
 *
 * 確かめること（共通 DB の fs_emg_get・fs_emg_log は、この試験の中の偽物で答える）:
 *   1. 現場の端末・現場のログイン: 一覧の札ごとに「病院・救急隊用」があり、押す→確かめの窓の OK の2押しで印刷が始まる。
 *      呼ぶ口は fs_emg_get の1本だけ（番号だけを送る）。紙に8つの節と目印の語が全部あり、PDF は A4 1枚。
 *      刷った後は紙の箱が空。端末（localStorage・sessionStorage）・URL に氏名・薬・電話番号が残らない
 *   2. 書いてある量がいちばん多い方（定期薬20行・既往12件・測定40件・食事21件）でも PDF は1枚
 *   3. 確かめの窓でやめると口を呼ばない。ログインしていない端末は「ログインすると刷れます」で口を呼ばない
 *   4. 口が無い・断られた・回数の止め・別の方の答えの時は、紙を作らず職員向けの文を出す
 *   5. 答えを待つ間に端末の用途が変わったら、遅れて届いた答えを紙に入れない
 *   6. 事務所PC: 詳細の「渡す相手」で「病院・救急隊用」を選ぶと、前に刷った控えを窓に出してから刷り、選びは社内用へ戻る。
 *      一覧の札にボタンは出ない
 *   8. afterprint が来ない端末でも、次の印刷が始まる時に前の方の紙を捨てる
 *   7. iPhone の幅（375px）の現場の端末: ページが横に送られない・ボタンが 44px 以上
 * ★架空データだけ（CLAUDE.md §2-1）。通信は全部横取りし、外へは出ない。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { startServer, parseArgs, loadPlaywright } from './lib.mjs';
import * as fx from './fixtures/facesheet.mjs';

const { chromium } = loadPlaywright();
const args = parseArgs(process.argv.slice(2));
const shots = args.shots || '';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };

const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const TODAY = '2026-12-22';
const M = {   /* 目印（実在しない語） */
  med: 'ﾒｼﾞﾙｼ定期薬', prn: 'ﾒｼﾞﾙｼ頓服', alg: 'ﾒｼﾞﾙｼアレルギー', dis: 'ﾒｼﾞﾙｼ既往名', mob: 'ﾒｼﾞﾙｼ移動', cog: 'ﾒｼﾞﾙｼ認知', fam: 'ﾒｼﾞﾙｼ家族', tel: '000-0000-9001',
  dnar: 'ﾒｼﾞﾙｼDNAR', doc: 'ﾒｼﾞﾙｼ主治医', flag: 'ﾒｼﾞﾙｼ目印', name: '見本 救子',
};
function day(n) { const d = new Date(Date.UTC(2026, 11, 22 - n)); return d.toISOString().slice(0, 10); }
function answer(id, big) {
  const meds = [], dis = [], vit = [], meals = [];
  const nMed = big ? 20 : 3, nDis = big ? 14 : 2;
  for (let i = 0; i < nMed; i++) meds.push(M.med + (i + 1) + ' 架空錠5mg 1回1錠 1日3回 毎食後（見本の長い用法の説明つき）');
  for (let i = 0; i < nDis; i++) dis.push({ name: M.dis + (i + 1), onset: '20' + (10 + i), hospital: '見本病院' });
  for (let d = 0; d < 7; d++) {
    const per = big ? 6 : 1;
    for (let k = 0; k < per && vit.length < 40; k++) vit.push({ d: day(d), t: '0' + (6 + k) + ':30', temp: 36.5 + k / 10, sys: 120 + k, dia: 70 + k, pulse: 70 + k, spo2: 97, flags: d === 0 && k === 0 ? [M.flag] : [] });
    ['breakfast', 'lunch', 'dinner'].forEach((slot, i) => meals.push({ d: day(d), slot, main: 10 - i, side: 8, status: '', flags: d === 1 && i === 0 ? '食欲低下' : '' }));
  }
  return { ok: true, ver: 1, at: TODAY + ' 02:10', today: TODAY,
    r: { id, name: M.name, kana: 'ミホン キュウコ', room: '103', gender: '女', birthDate: '1940-02-03', careLevel: '要介護2', height: '150', weight: '45.0', bloodType: 'A', hospitalized: false },
    meds: { regular: meds.join('\n'), prn: M.prn + ' 架空散 発熱時', notes: big ? '見本の備考。'.repeat(20) : '', highRisk: big ? '見本の注意薬' : '', sideEffects: '', sleep: '' },
    alg: { allergy: M.alg, allergenTags: ['ebi', 'kani', 'zzz'], forbiddenTags: ['a'], infections: '', medicalCare: big ? '見本の医療的ケア。'.repeat(10) : '' },
    hist: { diseases: dis, current: big ? '見本の現病。'.repeat(30) : '', past: big ? '見本の既往。'.repeat(30) : '', psych: '' },
    adl: { adl: 'A2', bedriddenRank: 'A2', mobility: M.mob, moveAid: '歩行器', swallow: '良好', mealForm: '常食', thickener: '', denture: '有', excreteWay: 'トイレ', vision: '', hearing: '' },
    cog: { dementia: 'Ⅱa', exists: '有', type: M.cog, score: '', commLevel: '可', communicate: '', decision: '' },
    fam: [{ order: '1', relation: '長女', name: M.fam + '一', phone: M.tel, time: '昼', method: '電話' }, { order: '2', relation: '長男', name: M.fam + '二', phone: '000-0000-9002', time: '', method: '' },
          { order: '3', relation: '孫', name: M.fam + '三', phone: '', time: '', method: '' }, { order: '', relation: '甥', name: M.fam + '四', phone: '000-0000-9004' }],
    wish: { dnar: M.dnar, acp: big ? '見本の意向。'.repeat(40) : '' },
    doc: { doctor: M.doc, hospital: '見本医院', hospitalTel: '000-0000-9100', emergencyHospital: '見本救急病院', emergencyHospitalTel: '000-0000-9200', pharmacy: '見本薬局', pharmacyTel: '000-0000-9300' },
    vit, meals, miss: ['dnar', 'zzz'] };
}
const store = { calls: [], mode: 'ok', big: false, delay: 0, otherId: false };
function rpcAnswer(name, a) {
  if (store.mode === 'nofunc') return { status: 404, body: { code: 'PGRST202', message: 'Could not find the function public.' + name } };
  if (store.mode === 'denied') return { status: 403, body: { code: '42501', message: 'x' } };
  if (name === 'fs_emg_log') return { body: { ok: true, ver: 1, today: TODAY, rows: [{ id: 5, to: 'emg', at: '2026-12-20 23:05', role: 'field' }, { id: 4, to: 'boss', at: '2026-12-19 10:00', role: 'office' }] } };
  if (name === 'fs_emg_get') {
    if (store.mode === 'limited') return { body: { ok: false, error: 'limited' } };
    return { body: answer(store.otherId ? 'ZZZ9' : a.p_resident_id, store.big) };
  }
  return { status: 404, body: { code: 'PGRST202', message: 'not served' } };
}

const SAMPLE = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'facility-profile.sample.json'), 'utf8'));
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();
async function open(opts) {
  const o = Object.assign({ role: 'field', login: true, width: 1280, height: 900, mobile: false }, opts || {});
  const ctx = await browser.newContext({ viewport: { width: o.width, height: o.height }, isMobile: o.mobile, hasTouch: o.mobile, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route(fx.match, (route) => {
    let body = {};
    try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { body = {}; }
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(fx.respond(body)) });
  });
  await ctx.route('**/facility-profile.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(SAMPLE) }));
  for (const rt of (fx.routes || [])) await ctx.route(rt.match, rt.handle);
  if (o.liveOff) {
    const bk = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'su-backend.json'), 'utf8'));
    bk.supabase = Object.assign({}, bk.supabase, { master_live: false, master_roster_read: false });
    await ctx.route('**/su-backend.json*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(bk) }));
  }
  await ctx.route(SB + '/rest/v1/rpc/fs_emg_*', async (route) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const name = route.request().url().split('/rpc/')[1].split('?')[0];
    let a = {};
    try { a = JSON.parse(route.request().postData() || '{}'); } catch (e) { a = {}; }
    store.calls.push({ name, a });
    if (store.delay && name === 'fs_emg_get') await new Promise((r) => setTimeout(r, store.delay));
    const x = rpcAnswer(name, a);
    return route.fulfill({ status: x.status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(x.body) });
  });
  const st = Object.assign({}, fx.storage, { su_device_role: o.role });
  if (!o.login) delete st['sb-jhbernqawjrzqwrmqrih-auth-token'];
  await ctx.addInitScript((s) => { if (!sessionStorage.getItem('__e2e_init')) { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); sessionStorage.setItem('__e2e_init', '1'); } }, st);
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date('2026-12-22T02:10:00+09:00'));
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e && e.message)));
  await p.goto(srv.url + '/facesheet.html', { waitUntil: 'load' });
  await p.waitForFunction(() => document.querySelectorAll('#rosterBox .rcard').length > 0, null, { timeout: 20000 });
  /* 印刷の窓は開かず、押されたことだけを数える（PDF は下で Chrome に作らせる） */
  await p.evaluate(() => { window.__prints = 0; window.print = function () { window.__prints++; }; window.__toasts = []; const o = window.toast; window.toast = function (m, ms) { window.__toasts.push(String(m)); return o.apply(this, arguments); }; });
  return { ctx, p, errs };
}
const dlgText = (p) => p.evaluate(() => { const d = document.querySelector('dialog.sud-dlg[open]'); return d ? d.innerText : ''; });
async function pressOk(p, yes) {
  await p.waitForFunction(() => !!document.querySelector('dialog.sud-dlg[open] .sud-btn'), null, { timeout: 10000 });
  const txt = await dlgText(p);
  await p.evaluate((y) => { const bs = document.querySelectorAll('dialog.sud-dlg[open] .sud-btn'); for (const b of bs) if ((b.textContent.trim() === 'OK') === y) { b.click(); return; } }, yes);
  return txt;
}
function pages(file) {
  try { return +(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [file], { encoding: 'utf8' })) || [])[1]; }
  catch (e) { return (fs.readFileSync(file, 'latin1').match(/\/Type\s*\/Page(?![s])/g) || []).length; }
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fsemg-'));
async function pdfOf(p, name) {
  const f = path.join(shots || tmp, name + '.pdf');
  if (shots) fs.mkdirSync(shots, { recursive: true });
  await p.emulateMedia({ media: null });
  await p.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
  await p.emulateMedia({ media: 'screen' });
  return f;
}
const paperText = (p) => p.evaluate(() => { const x = document.getElementById('fsEmgPaper'); return x ? x.textContent : ''; });
const stored = (p) => p.evaluate(() => { let s = location.href; for (const st of [localStorage, sessionStorage]) for (let i = 0; i < st.length; i++) { const k = st.key(i); s += '\n' + k + '=' + st.getItem(k); } return s; });

try {
  /* ── 1: 現場の端末・現場のログイン ── */
  {
    const { ctx, p, errs } = await open({});
    const n = await p.evaluate(() => ({ cards: document.querySelectorAll('#rosterBox .rcard').length, btns: document.querySelectorAll('#rosterBox .fsemg-btn').length,
      label: (document.querySelector('#rosterBox .fsemg-btn') || {}).textContent, aud: document.getElementById('fsAudWrap').hidden }));
    t('1a. 一覧の札ごとに「病院・救急隊用」のボタンがある（渡す相手の選びは現場では出ない）', n.cards > 0 && n.btns === n.cards && n.label === '病院・救急隊用' && n.aud, n);
    const id = await p.evaluate(() => document.querySelector('#rosterBox .fsemg-btn').getAttribute('data-fsemg-id'));
    await p.evaluate(() => document.querySelector('#rosterBox .fsemg-btn').click());           /* 1押し目 */
    const txt = await pressOk(p, true);                                                          /* 2押し目 */
    await p.waitForFunction(() => window.__prints === 1, null, { timeout: 15000 });
    t('1b. 2押し（札のボタン→確かめの窓の OK）で印刷が始まる', true);
    t('1c. 確かめの窓に相手の種類と「控えに残ります」の文がある', /病院・救急隊用/.test(txt) && /控えに残ります/.test(txt), txt);
    t('1d. 呼ぶ口は fs_emg_get の1本だけ・送るのは番号だけ', store.calls.length === 1 && store.calls[0].name === 'fs_emg_get' && JSON.stringify(store.calls[0].a) === JSON.stringify({ p_resident_id: id }), store.calls);
    t('1e. 押しても詳細は開かない（札の押した時の動きと分かれている）', await p.evaluate(() => !document.getElementById('sc-view').classList.contains('on')));
    const pt = await paperText(p);
    const secs = ['今の定期薬と頓服', 'アレルギーと禁忌', '既往', 'ADL と認知の状態', '直近7日のバイタルと食事', 'ご家族の連絡の順番', 'DNAR などの意向', 'かかりつけ医'];
    t('1f. 紙に8つの節がある', secs.every((s) => pt.indexOf(s) >= 0), secs.filter((s) => pt.indexOf(s) < 0));
    const want = [M.name, M.med + '1', M.prn, M.alg, 'えび・かに', M.dis + '1', M.mob, M.cog, M.fam + '一', M.tel, M.dnar, M.doc, M.flag, '食欲低下', '36.5℃', '120/70', '朝 10/8', '病院・救急隊用', '2026年12月22日 02:10 印刷', '記載なしの項目: DNAR'];
    t('1g. 紙に目印の語（薬・アレルギー・既往・ADL・ご家族の1〜3番と電話番号・意向・かかりつけ医・バイタル・食事・目印・刷った日時と相手の種類）が全部ある', want.every((w) => pt.indexOf(w) >= 0), want.filter((w) => pt.indexOf(w) < 0));
    t('1h. ご家族は3人まで・知らない符号は出さない', pt.indexOf(M.fam + '四') < 0 && pt.indexOf('zzz') < 0);
    t('1i. 紙は画面には見えない（印刷の時だけ）', await p.evaluate(() => getComputedStyle(document.getElementById('fsEmgPaper')).display === 'none'));
    const f = await pdfOf(p, 'emg-field');
    t('1j. PDF は A4 1枚', pages(f) === 1, pages(f));
    let ptxt = null;
    try { ptxt = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' }); } catch (e) { ptxt = null; }
    if (ptxt != null) t('1k. PDF に氏名と電話番号があり、画面の一覧は出ていない', ptxt.indexOf('000-0000-9001') >= 0 && ptxt.split('病院・救急隊用').length === 2 && ptxt.indexOf('階別4列') < 0 && ptxt.indexOf('不具合を報告') < 0, ptxt.slice(0, 300));
    else console.log('  - 1k. pdftotext が無いため未実施');
    await p.waitForFunction(() => !document.documentElement.classList.contains('fs-emg-on'), null, { timeout: 5000 }).catch(() => {});
    t('1l. 刷った後は紙の箱が空・印が外れる', (await paperText(p)) === '' && await p.evaluate(() => !document.documentElement.classList.contains('fs-emg-on')));
    const st = await stored(p);
    const leak = [M.name, M.med, M.tel, M.dnar, M.fam].filter((w) => st.indexOf(w) >= 0);
    t('1m. 端末（localStorage・sessionStorage）・URL に氏名・薬・電話番号・意向が残らない', leak.length === 0, leak);
    t('1n. 画面の例外なし', errs.length === 0, errs);

    /* ── 2: 量がいちばん多い方 ── */
    store.calls = []; store.big = true;
    await p.evaluate(() => document.querySelector('#rosterBox .fsemg-btn').click());
    await pressOk(p, true);
    await p.waitForFunction(() => window.__prints === 2, null, { timeout: 15000 });
    const fs2 = await p.evaluate(() => document.getElementById('fsEmgPaper').style.getPropertyValue('--fe-fs'));
    const f2 = await pdfOf(p, 'emg-big');
    t('2a. 定期薬20行・既往14件・測定40件・食事21件でも PDF は1枚（文字 ' + fs2 + '）', pages(f2) === 1, pages(f2));
    t('2b. 収まらない時の知らせは出ていない', !(await p.evaluate(() => window.__toasts.some((m) => /2枚目/.test(m)))));
    store.big = false;

    /* ── 3: やめる ── */
    store.calls = [];
    await p.evaluate(() => document.querySelector('#rosterBox .fsemg-btn').click());
    await pressOk(p, false);
    await p.waitForTimeout(600);
    t('3a. 確かめの窓でやめると口を呼ばず、印刷もしない', store.calls.length === 0 && await p.evaluate(() => window.__prints === 2), store.calls);

    /* ── 4: 口が無い・断られた・回数の止め・別の方の答え ── */
    for (const [mode, re] of [['nofunc', /まだ使えません/], ['denied', /このログインでは/], ['limited', /回数が多い/]]) {
      store.calls = []; store.mode = mode;
      await p.evaluate(() => { window.__toasts = []; document.querySelector('#rosterBox .fsemg-btn').click(); });
      await pressOk(p, true);
      await p.waitForFunction((src) => window.__toasts.some((m) => new RegExp(src).test(m)), re.source, { timeout: 10000 }).catch(() => {});
      const ts = await p.evaluate(() => window.__toasts);
      t('4. ' + mode + ' の時は紙を作らず職員向けの文を出す', ts.some((m) => re.test(m)) && (await paperText(p)) === '' && await p.evaluate(() => window.__prints === 2), ts);
    }
    store.mode = 'ok'; store.otherId = true; store.calls = [];
    await p.evaluate(() => { window.__toasts = []; document.querySelector('#rosterBox .fsemg-btn').click(); });
    await pressOk(p, true);
    await p.waitForFunction(() => window.__toasts.some((m) => /作れませんでした/.test(m)), null, { timeout: 10000 }).catch(() => {});
    t('4d. 頼んだ方と違う番号の答えは紙に入れない', (await paperText(p)) === '' && await p.evaluate(() => window.__prints === 2 && window.__toasts.some((m) => /作れませんでした/.test(m))));
    store.otherId = false;

    /* ── 5: 待つ間に端末の用途が変わる ── */
    store.calls = []; store.delay = 1200;
    await p.evaluate(() => { window.__toasts = []; document.querySelector('#rosterBox .fsemg-btn').click(); });
    await pressOk(p, true);
    await p.waitForFunction(() => window.__toasts.some((m) => /用意しています/.test(m)), null, { timeout: 5000 });
    await p.evaluate(() => { devGen++; });
    await p.waitForTimeout(2000);
    t('5a. 答えを待つ間に用途の世代が変わったら、遅れて届いた答えを紙に入れない・刷らない', store.calls.length === 1 && (await paperText(p)) === '' && await p.evaluate(() => window.__prints === 2));
    /* 待つ間に一覧の種類が変わる（用紙の向きの違う一覧へ移った時に、救急の紙を出さない） */
    store.calls = [];
    await p.evaluate(() => { window.__toasts = []; document.querySelector('#rosterBox .fsemg-btn').click(); });
    await pressOk(p, true);
    await p.waitForFunction(() => window.__toasts.some((m) => /用意しています/.test(m)), null, { timeout: 5000 });
    const cv = await p.evaluate(() => { const v = curView; curView = 'fl2'; return v; });
    await p.waitForTimeout(2000);
    t('5b. 答えを待つ間に一覧の種類が変わったら、遅れて届いた答えを紙に入れない・刷らない', store.calls.length === 1 && (await paperText(p)) === '' && await p.evaluate(() => window.__prints === 2));
    await p.evaluate((v) => { curView = v; }, cv);
    store.delay = 0;

    /* ── 8: afterprint が来ない端末でも、次の印刷に前の方の紙を出さない ── */
    await p.evaluate(() => { window.__toasts = []; document.querySelector('#rosterBox .fsemg-btn').click(); });
    await pressOk(p, true);
    await p.waitForFunction(() => window.__prints === 3, null, { timeout: 15000 });
    const seen = await p.evaluate(() => {
      let other = 0; const h = () => { other++; };
      window.addEventListener('beforeprint', h);
      window.dispatchEvent(new Event('beforeprint'));           /* この部品が始めた印刷（afterprint は来ない端末のつもり） */
      const first = { other, on: document.documentElement.classList.contains('fs-emg-on'), text: document.getElementById('fsEmgPaper').textContent.length };
      window.dispatchEvent(new Event('beforeprint'));           /* 次の印刷（ブラウザのメニューなど） */
      const second = { other, on: document.documentElement.classList.contains('fs-emg-on'), text: document.getElementById('fsEmgPaper').textContent.length };
      window.removeEventListener('beforeprint', h);
      return { first, second };
    });
    t('8a. この部品が始めた1回は、画面のほかの印刷の前処理を通さずに紙を出す', seen.first.other === 0 && seen.first.on && seen.first.text > 0, seen);
    t('8b. 次の印刷が始まる時は、先に紙を捨てる（前の方の紙を出さない）', seen.second.other === 1 && !seen.second.on && seen.second.text === 0, seen);
    await ctx.close();
  }

  /* ── 3b: ログインしていない現場の端末 ── */
  {
    store.calls = [];
    const { ctx, p } = await open({ login: false, liveOff: true });
    const has = await p.evaluate(() => document.querySelectorAll('#rosterBox .fsemg-btn').length);
    await p.evaluate(() => document.querySelector('#rosterBox .fsemg-btn').click());
    await p.waitForTimeout(800);
    const ts = await p.evaluate(() => window.__toasts);
    t('3b. ログインしていない端末は「ログインすると刷れます」と出し、窓も口も出さない', has > 0 && ts.some((m) => /ログインすると刷れます/.test(m)) && store.calls.length === 0 && (await dlgText(p)) === '', { has, ts, calls: store.calls });
    await ctx.close();
  }

  /* ── 6: 事務所PC ── */
  {
    store.calls = [];
    const { ctx, p, errs } = await open({ role: 'office' });
    t('6a. 事務所PCの一覧の札にはボタンを出さない', await p.evaluate(() => document.querySelectorAll('#rosterBox .fsemg-btn,#rosterBox .fsemg-cell').length === 0));
    const id = await p.evaluate(() => document.querySelector('#rosterBox .rcard').getAttribute('data-id'));
    await p.evaluate((i) => openResident(i), id);
    await p.waitForFunction((i) => window.curRec && String(curRec.id) === i, id, { timeout: 15000 });
    t('6b. 「渡す相手」に「病院・救急隊用」がある', await p.evaluate(() => !document.getElementById('fsAudWrap').hidden && Array.prototype.some.call(document.getElementById('fsAud').options, (o) => o.value === 'emg' && o.textContent === '病院・救急隊用')));
    await p.evaluate(() => { const s = document.getElementById('fsAud'); s.value = 'emg'; s.dispatchEvent(new Event('change')); });   /* 1押し目（選ぶ） */
    const txt = await pressOk(p, true);                                                                                                  /* 2押し目 */
    await p.waitForFunction(() => window.__prints === 1, null, { timeout: 15000 });
    t('6c. 選ぶ→OK の2押しで刷り、選びは社内用へ戻る', await p.evaluate(() => document.getElementById('fsAud').value === 'staff'));
    t('6d. 確かめの窓に前に刷った控え（形の合う行だけ）が出る', /前に刷った控え: 12\/20 23:05 現場/.test(txt) && !/12\/19/.test(txt), txt);
    t('6e. 口は控え→紙の順に1本ずつ・番号だけ', store.calls.map((c) => c.name).join() === 'fs_emg_log,fs_emg_get' && store.calls.every((c) => JSON.stringify(c.a) === JSON.stringify({ p_resident_id: id })), store.calls);
    const f = await pdfOf(p, 'emg-office');
    t('6f. 事務所PCでも PDF は1枚', pages(f) === 1, pages(f));
    await p.waitForFunction(() => !document.documentElement.classList.contains('fs-emg-on'), null, { timeout: 5000 }).catch(() => {});
    const f2 = await pdfOf(p, 'office-after');
    let after = null;
    try { after = execFileSync('pdftotext', ['-layout', f2, '-'], { encoding: 'utf8' }); } catch (e) { after = null; }
    if (after != null) t('6g. 刷った後の普通の印刷に救急の紙の中身が残らない', after.indexOf(M.tel) < 0 && after.indexOf(M.dnar) < 0);
    else console.log('  - 6g. pdftotext が無いため未実施');
    t('6i. 救急の紙の印刷では、ほかの紙の知らせ（効能欄・施設情報）を出さない', !(await p.evaluate(() => window.__toasts.some((m) => /効能欄|施設情報/.test(m)))), await p.evaluate(() => window.__toasts));
    t('6h. 画面の例外なし', errs.length === 0, errs);
    await ctx.close();
  }

  /* ── 7: iPhone の幅の現場の端末 ── */
  {
    const { ctx, p } = await open({ width: 375, height: 760, mobile: true });
    const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small: Array.prototype.filter.call(document.querySelectorAll('#rosterBox .fsemg-btn'), (b) => { const r = b.getBoundingClientRect(); return r.height < 44 || r.width < 44; }).length,
      fs: parseFloat(getComputedStyle(document.querySelector('#rosterBox .fsemg-btn')).fontSize) }));
    t('7a. 375px でページが横に送られない・ボタンは 44px 以上・文字 16px 以上', m.over <= 0 && m.small === 0 && m.fs >= 16, m);
    if (shots) await p.screenshot({ path: path.join(shots, 'emg-field-375.png'), fullPage: false });
    await ctx.close();
  }
} catch (e) {
  fail++; console.log('  ✗ 例外: ' + (e && e.stack || e));
} finally {
  await browser.close();
  await srv.close();
}
console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
