/* check/undo_e2e.mjs — Command＋Z（Windows は Ctrl＋Z）で元に戻す（su-undo.js・2027-01-01 本人指示）の通し試験
 *   node check/undo_e2e.mjs [--only admission|ats|master|menu|own]（書かなければ全部）
 * 本物の Chromium で本物のキーを押す（通信は全部偽物・架空データだけ）。つないだ4画面で、
 *   (1) 入力欄の中では打った文字が戻り、画面の「元に戻す」は走らない（戻せる物がある時に確かめる）
 *   (2) 欄の外で押すと、ボタンを押した時と同じ結果になる（同じ操作を2回用意し、片方はボタン・片方はキー）
 *   (3) 戻す物が無い時に押しても何も変わらず、画面のエラーが出ない
 *   (4) 窓が開いている間は走らない（ボタンを画面の外へ送ってから開いた時も。入居者マスタは aria-modal の無い窓＝data-block に書いた窓でも）
 *   (5) Shift 付きでは走らない
 *   (6) 採用管理・入居者マスタ（直前の1件だけを戻すボタン＝data-undo-fresh）は、ボタンが出た後に別の操作をしたら走らない
 *       採用管理は、応答を待つ間に別の操作をして、その後に帯が出た時も走らない
 *   (7) 入居申込・調整は、案件の中の変更（段階・タスク・やりとりの記録）が1つずつ新しい順に戻り、外へ書いた操作（入居者マスタへの登録など）の後は走らない
 * 前から自分でキーを受けている週間計画・家族構成図は (1)(3) と、CapsLock が入っている時（字が大文字 Z で届く）も戻ることを確かめる。
 * 入力欄の文字を戻すキーは、その OS のブラウザが受けるキーを使う（Mac は Meta・Linux は Control）。画面の「元に戻す」は両方のキーで確かめる。 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import * as adm from './fixtures/admission-flow.mjs';
import * as rm from './fixtures/resident-master.mjs';
import * as cs from './fixtures/care-schedule.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2)), want = (k) => !args.only || String(args.only).split(',').includes(k);
const TEXT_KEY = (process.platform === 'darwin' ? 'Meta' : 'Control') + '+z';
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + String(JSON.stringify(e)).slice(0, 700) : '')); } };
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
const js = (r, v, status) => r.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
const bodyOf = (r) => { try { return JSON.parse(r.request().postData() || '{}'); } catch (e) { return {}; } };
const pre = (r) => r.request().method() === 'OPTIONS' && (r.fulfill({ status: 204, headers: cors }), true);
const srv = await startServer(ROOT), browser = await loadPlaywright().chromium.launch();

/* fx＝check/fixtures の材料・more(ctx)＝足す横取り（後から足した方が先に当たる）・answer＝ブラウザの確かめの窓への答え */
async function open(file, fx, { more, storage = {}, respond } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.route((u) => !String(u).startsWith(srv.url + '/'), (r) => r.abort());
  if (fx) {
    await ctx.route(fx.match, (r) => js(r, (respond && respond(bodyOf(r))) || fx.respond(bodyOf(r))));
    for (const x of fx.routes || []) await ctx.route(x.match, x.handle);
  }
  if (more) await more(ctx);
  await ctx.addInitScript((s) => { if (sessionStorage.getItem('__undo_e2e')) return; sessionStorage.setItem('__undo_e2e', '1'); for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, Object.assign({}, fx && fx.storage, storage));
  const p = await ctx.newPage(), w = { ctx, p, errs: [], dialogs: [], answer: true };
  p.setDefaultTimeout(15000);
  p.on('pageerror', (e) => w.errs.push('pageerror: ' + String(e && e.message).slice(0, 200)));
  /* 偽物が答えない口の 404 と、メニューの定義を読む所（index.html を字として読む）でブラウザが出す CSP の知らせは、前からある物なので数えない */
  const KNOWN = (m) => /^Failed to load resource/.test(m.text()) || (/^Applying inline style violates/.test(m.text()) && /\/(menu-settings|su-appnav)\.js/.test(m.location().url));
  p.on('console', (m) => { if (m.type() === 'error' && !KNOWN(m)) w.errs.push('console: ' + m.text().slice(0, 200)); });
  p.on('dialog', (d) => { w.dialogs.push(d.message()); (w.answer ? d.accept() : d.dismiss()).catch(() => {}); });
  await p.goto(srv.url + '/' + file, { waitUntil: 'load' });
  return w;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/* 手元を欄の外（どのボタンでもない所）へ出す */
const blur = (p) => p.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
const press = async (p, key) => { await p.keyboard.press(key); await p.waitForTimeout(250); };
const until = async (p, read, ok, ms = 5000) => { const t0 = Date.now(); for (;;) { const v = await read(); if (ok(v) || Date.now() - t0 > ms) return v; await p.waitForTimeout(50); } };
/* 今、人に見えるボタンか（部品とは別に見る） */
const seen = (p, sel) => p.locator(sel).first().isVisible();

/* 1つの画面の (1)(2)(4)(5)。s: { name, w, act（戻せる操作を1つする）, read（戻る対象の今の値）, btn, field（文字を打つ欄・無ければ書かない）, windows:[{ what, open, close }], renew（ボタンを新しく出し直す・data-undo-fresh の画面だけ） } */
async function suite(s) {
  const { p } = s.w, N = s.name + ': ';
  const before = await s.read();
  /* (3) まだ何も戻す物が無い */
  const e0 = s.w.errs.length;
  await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t(N + '(3) 戻す物が無い時に押しても何も変わらず、画面のエラーも確かめの窓も出ない', same(await s.read(), before) && s.w.errs.length === e0 && s.w.dialogs.length === 0, { now: await s.read(), errs: s.w.errs.slice(e0), d: s.w.dialogs });
  /* (2) の手本: ボタンを押した時 */
  await s.act();
  const changed = await until(p, s.read, (v) => !same(v, before));
  t(N + '準備: 操作すると値が変わり、元に戻すのボタンが出る', !same(changed, before) && await until(p, () => seen(p, s.btn), (v) => v), { before, changed });
  await p.click(s.btn);
  const byClick = await until(p, s.read, (v) => same(v, before));
  const d1 = s.w.dialogs.length;
  t(N + '準備: ボタンを押すと元の値に戻る', same(byClick, before), { before, byClick });
  /* 戻せる物がある状態を作り直し、走ってはいけない場面を先に全部通す */
  await s.act();
  const c2 = await until(p, s.read, (v) => same(v, changed));
  await until(p, () => seen(p, s.btn), (v) => v);
  await blur(p); await press(p, 'Meta+Shift+z'); await press(p, 'Control+Shift+z');
  t(N + '(5) Shift 付きでは走らない', same(c2, changed) && same(await s.read(), changed) && s.w.dialogs.length === d1, await s.read());
  if (s.field) {
    const f = p.locator(s.field).first(), text = () => f.evaluate((e) => e.isContentEditable ? e.innerText : e.value);
    await f.scrollIntoViewIfNeeded(); await f.click();
    const v0 = await text();
    await p.keyboard.press('End'); await p.keyboard.type('abc');
    const v1 = await text();
    for (let i = 0; i < 4 && (await text()) !== v0; i++) await press(p, TEXT_KEY);
    t(N + '(1) 入力欄の中では打った文字が戻り、画面の元に戻すは走らない', v1 === v0 + 'abc' && (await text()) === v0 && same(await s.read(), changed) && await seen(p, s.btn) && s.w.dialogs.length === d1, { v0, v1, v2: await text(), now: await s.read() });
  }
  for (const x of s.windows) {
    if (s.renew) await s.renew();
    await x.open();
    await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
    const now = await s.read();
    await x.close();
    t(N + '(4) ' + x.what + 'が開いている間は走らない', same(now, changed) && same(await s.read(), changed) && s.w.dialogs.length === d1, { now, d: s.w.dialogs });
  }
  /* (2) 欄の外で押す */
  if (s.renew) await s.renew();
  await blur(p); await p.keyboard.press('Meta+z');
  const byKey = await until(p, s.read, (v) => same(v, before));
  t(N + '(2) 欄の外で Command＋Z を押すと、ボタンを押した時と同じに戻る', same(byKey, byClick), { byClick, byKey });
  await s.act(); await until(p, s.read, (v) => same(v, changed)); await until(p, () => seen(p, s.btn), (v) => v);
  await blur(p); await p.keyboard.press('Control+z');
  const byCtrl = await until(p, s.read, (v) => same(v, before));
  t(N + '(2) Ctrl＋Z でも同じに戻る', same(byCtrl, byClick), { byClick, byCtrl });
  t(N + '画面のエラー 0', s.w.errs.length === 0, s.w.errs);
}
/* ボタンを画面の外へ送る。送れた時だけ true（画面が短くて送れない時は false） */
const away = (p, sel) => p.evaluate((q) => {
  const b = document.querySelector(q), H = innerHeight, r0 = b.getBoundingClientRect();
  window.scrollTo(0, r0.top + scrollY > document.documentElement.scrollHeight / 2 ? 0 : document.documentElement.scrollHeight);
  const r = b.getBoundingClientRect(); return r.bottom < 0 || r.top > H;
}, sel);

/* ── 入居申込・調整（何回も戻せる積み上げ・3つのボタン: 一覧・詳細・ご相談シート） ── */
async function admission() {
  console.log('\n— 入居申込・調整 —');
  const store = JSON.parse(adm.storage.admf_cache), fx = store.db.candidates.find((c) => c.id === 'fx004');
  Object.assign(fx, { desiredDate: '', stage: 'contracted', stageDates: { inquiry: '2025-12-01', contracted: '2026-01-10' }, tasks: [{ id: 't1', cat: 'other', title: '架空のタスク', dir: 'out', due: '', st: 'todo', doneAt: '', note: '' }],
    contacts: [{ id: 'k1', cat: 'caremgr', org: '架空の事業所', person: '', tel: '', fax: '', note: '' }], nudges: [{ id: 'n1', title: '架空の連絡', why: '架空', cats: ['caremgr'], done: false }] });
  const opt = { storage: { admf_view: 'list', admf_cache: JSON.stringify(store), rmaster_cfg: JSON.stringify({ url: adm.URL, token: 'check' }) },
    respond: (b) => b.action === 'saveResident' ? { ok: true, record: { id: 901, name: '見本' } } : b.action === 'getRoster' ? { ok: true, roster: [] } : null };
  const w = await open('admission-flow.html', adm, opt), { p } = w;
  const V = '#viewBox ';
  /* 案件の中身のうち、ここで戻る物だけ（時刻は見ない） */
  const read = () => p.evaluate(() => { const c = JSON.parse(localStorage.getItem('admf_cache')).db.candidates.find((x) => x.id === 'fx004');
    return { 段階: c.stage, タスク: c.tasks.map((t) => t.title + ':' + t.st + ':' + (t.doneAt ? 1 : 0)), 記録: c.log.map((l) => l.summary), 連絡: c.nudges.filter((n) => n.id === 'n1').map((n) => n.done), 番号: c.masterId || '' }; });
  const key = async (k = 'Meta+z') => { await blur(p); await press(p, k); };
  const click = (sel) => p.evaluate((q) => document.querySelector(q).click(), sel);   // 折りたたみの中のボタンも同じ処理を通す
  const empty = () => p.evaluate(() => !document.querySelector('#vUndo'));   // 積まれている物が無い＝ボタンが出ない（詳細を描き直した後）
  await p.click('[data-open="fx004"]:visible'); await p.waitForSelector(V + '.stages');
  const s0 = await read(); await key(); await key('Control+z');
  t('(3) 戻す物が無い時に押しても何も変わらず、画面のエラー 0', same(await read(), s0) && w.errs.length === 0, w.errs);
  const OPS = [
    ['段階を動かす', () => click(V + '[data-stage="decided"]')],
    ['タスクの状態を変える', () => click(V + '[data-tk="t1"]')],
    ['タスクの状態をもう1度変える', () => click(V + '[data-tk="t1"]')],
    ['タスクを足す', async () => { await p.evaluate(() => { document.querySelector('#tkTitle').value = '架空の足したタスク'; }); await click('#tkAddGo'); }],
    ['やりとりを記録する', async () => { await p.evaluate(() => { document.querySelector('#lgSummary').value = '架空の記録'; }); await click('#lgAddGo'); }],
    ['連絡の窓で記録する', async () => { await click(V + '[data-ndlog="n1"]'); await p.waitForSelector('#mk-contact.on'); await p.fill('#cnSummary', '架空の連絡の記録'); await p.click('#cnSaveBtn'); }],
  ];
  const states = [s0];
  for (const [, op] of OPS) { await op(); states.push(await until(p, read, (v) => !same(v, states[states.length - 1]))); }
  t('(7) 準備: 6つの操作がどれも案件を変える', states.every((v, i) => !i || !same(v, states[i - 1])), states);
  for (let i = OPS.length; i > 0; i--) {
    await key(i % 2 ? 'Meta+z' : 'Control+z'); const now = await until(p, read, (v) => same(v, states[i - 1]));
    t('(7) ' + OPS[i - 1][0] + ' → Command＋Z で、その操作だけが戻る', same(now, states[i - 1]), { want: states[i - 1], now });
  }
  t('(7) 操作と同じ回数で履歴が空になる（積み過ぎ・積み残しが無い）', await empty());
  /* ボタンでも同じに戻る */
  await click(V + '[data-tk="t1"]'); const tk = await read(); await click('#vUndo');
  t('(2) タスクの状態は、ボタンでも戻る', !same(tk, s0) && same(await until(p, read, (v) => same(v, s0)), s0), await read());
  await click(V + '[data-nddone="n1"]'); const nd = await read(); await key();
  t('(7) 「連絡済みにする」も戻る', !same(nd, s0) && same(await until(p, read, (v) => same(v, s0)), s0), { nd, now: await read() });
  /* 何も変わらない操作 */
  await click('#tkAddGo'); await click('#lgAddGo'); await click(V + '[data-stage="contracted"]'); await p.click('#vBack'); await p.click('[data-open="fx004"]:visible');   // 開き直して描き直す
  t('(7) 中身の無い追加・同じ段階では履歴が増えない', (await empty()) && same(await read(), s0));
  /* 走ってはいけない場面 */
  await click(V + '[data-stage="decided"]'); const st = await read();
  await blur(p); await press(p, 'Meta+Shift+z'); t('(5) Shift 付きでは走らない', same(await read(), st));
  let scrolled = true;
  for (const [what, btn, box] of [['見送りにする', '#vLost', '#mk-lost'], ['連絡の記録', V + '[data-ctlog="k1"]', '#mk-contact'], ['入居者マスタへ登録', '#msOpenBtn', '#mk-master'], ['使い方', '.bnav [data-nav="help"]', '#mk-help'], ['標準タスク', '#tkTplBtn', '#mk-tpl']]) {
    scrolled = await away(p, '#vUndo') && scrolled;
    await click(btn); await p.waitForSelector(box + '.on'); await key(); await key('Control+z');
    t('(4) ボタンを画面の外へ送ってから「' + what + '」の窓: 走らない', same(await read(), st), await read());
    await p.keyboard.press('Escape'); await p.evaluate((b) => { const m = document.querySelector(b); if (m.classList.contains('on')) m.querySelector('.md-close,[data-close]').click(); }, box); await p.waitForSelector(box + ':not(.on)', { state: 'attached' });
  }
  t('(4) の場面で、ボタンは本当に画面の外にあった', scrolled);
  /* 架空データでは開けない窓（書類の追加など）も、部品が見る印を持つ */
  t('(4) この画面の窓は全部、窓の印（role=dialog・aria-modal）を持つ', await p.evaluate(() => { const m = [...document.querySelectorAll('.mk')]; return m.length >= 6 && m.every((x) => x.getAttribute('role') === 'dialog' && x.getAttribute('aria-modal') === 'true'); }));
  /* 入力欄の中 */
  await p.evaluate(() => { document.querySelector('#lgSummary').closest('details') && (document.querySelector('#lgSummary').closest('details').open = true); });
  await p.locator('#lgSummary').scrollIntoViewIfNeeded(); await p.click('#lgSummary'); await p.keyboard.type('abc');
  const v1 = await p.inputValue('#lgSummary'); for (let i = 0; i < 4 && (await p.inputValue('#lgSummary')); i++) await press(p, TEXT_KEY);
  t('(1) 入力欄の中では打った文字が戻り、元に戻すは走らない', v1 === 'abc' && (await p.inputValue('#lgSummary')) === '' && same(await read(), st), { v1, now: await read() });
  /* 一覧とご相談シートのボタン */
  await p.click('#vSheet'); await p.waitForSelector('#shUndo'); await key();
  t('(2) ご相談シート: 欄の外で戻る', same(await until(p, read, (v) => same(v, s0)), s0), await read());
  const name = () => p.evaluate(() => JSON.parse(localStorage.getItem('admf_cache')).db.candidates.find((x) => x.id === 'fx004').assess.consulterName || '');
  const k0 = await name(), sheetEdit = async (v) => { await p.click('[data-shk="a:consulterName"]:visible'); await p.locator('.editing .shin').first().fill(v); };
  for (const [how, go] of [['ボタン', () => click('#shUndo')], ['キー', key]]) {
    await sheetEdit('架空の一'); await p.keyboard.press('Enter');   // ボタンは履歴がある時だけ出るので、先に1つ確定しておく
    const v1 = await until(p, name, (v) => v === '架空の一'); await sheetEdit('架空の二'); await go();
    const now = await until(p, name, (v) => v === '架空の一'), toast = await p.textContent('#toast');
    t('(2) ご相談シートで書きかけのまま' + how + 'で戻すと、書きかけの分だけが戻る', v1 === '架空の一' && now === '架空の一' && /元に戻しました/.test(toast), { k0, v1, now, toast });
    await key(); t('(2) ご相談シート: もう1回で、その前の編集も戻る（' + how + 'の後）', (await until(p, name, (v) => v === k0)) === k0, await name());
  }
  await p.click('#shBack'); await click(V + '[data-stage="decided"]'); await p.click('#vBack'); await p.waitForSelector('#undoBtn'); await key();
  t('(2) 一覧: 欄の外で戻る', same(await until(p, read, (v) => same(v, s0)), s0), await read());
  /* 外へ書く操作の後 */
  await p.click('[data-open="fx004"]:visible'); await click(V + '[data-tk="t1"]'); const before = await read();
  await click('#msOpenBtn'); await p.waitForSelector('#mk-master.on'); await p.click('#msSendBtn');
  const linked = await until(p, read, (v) => v.番号 === 901);
  await p.waitForSelector('#mk-master:not(.on)', { state: 'attached' }); await key(); await key('Control+z');
  t('(7) 入居者マスタへ登録した後は、キーでは前の操作が戻らない', linked.番号 === 901 && same(await read(), linked) && await seen(p, '#vUndo'), { linked, now: await read() });
  await click(V + '[data-stage="decided"]'); const c1 = await read(); await key();
  t('(7) 登録の後に積まれる操作をすれば、またキーで戻る', c1.段階 === 'decided' && same(await until(p, read, (v) => same(v, linked)), linked), await read());
  await key(); t('(7) 続けて押しても、登録より前の操作までは遡らない', same(await read(), linked), await read());
  await click('#vUndo'); const bb = await until(p, read, (v) => v.タスク[0].endsWith('todo:0'));
  t('(7) ボタンでは今までどおり前の操作が戻り、登録の番号は消えない', before.タスク[0] !== bb.タスク[0] && bb.番号 === 901, bb);
  await click(V + '[data-tk="t1"]');
  /* 段階 → タスク → 登録 → ボタンでタスクを戻す → キー。登録より前へは、ボタンで1つ戻した後もキーでは届かない */
  {
    const w2 = await open('admission-flow.html', adm, opt), q = w2.p, rd = () => q.evaluate(() => { const c = JSON.parse(localStorage.getItem('admf_cache')).db.candidates.find((x) => x.id === 'fx004'); return { stage: c.stage, st: c.tasks[0].st, id: c.masterId || '' }; });
    const ck = (sel) => q.evaluate((x) => document.querySelector(x).click(), sel), k = async () => { await blur(q); await press(q, 'Meta+z'); }, CELL = '[data-shk="a:consulterName"]';
    await q.click('[data-open="fx004"]:visible'); await ck(V + '[data-stage="decided"]'); await ck(V + '[data-tk="t1"]');
    await ck('#msOpenBtn'); await q.waitForSelector('#mk-master.on'); await q.click('#msSendBtn'); await until(q, rd, (v) => v.id === 901); await q.waitForSelector('#mk-master:not(.on)', { state: 'attached' });
    await ck('#vUndo'); const r1 = await until(q, rd, (v) => v.st === 'todo'); await k();
    t('(7) 段階 → タスク → 登録 → ボタンでタスクを戻した後も、キーでは段階が戻らない', same(r1, { stage: 'decided', st: 'todo', id: 901 }) && same(await rd(), r1) && await seen(q, '#vUndo'), { r1, now: await rd() });
    /* 登録の後にご相談シートで直し、キーを2回 */
    await q.click('#vSheet'); await q.click(CELL); await q.locator('.editing .shin').first().fill('架空の三'); await q.keyboard.press('Enter');
    const cell = () => q.evaluate((x) => document.querySelector(x).textContent.trim(), CELL); const typed = await until(q, cell, (v) => v === '架空の三'); await k();
    t('(7) ご相談シート: キーで戻すと、シートの字も戻る', typed === '架空の三' && (await until(q, cell, (v) => v !== '架空の三')) !== '架空の三', await cell());
    await k(); t('(7) ご相談シート: もう1回のキーでは、登録より前の操作（段階）まで戻らない', same(await rd(), r1) && await seen(q, '#shUndo'), await rd());
    await q.click('[data-shk="c:birthDate"]'); await q.locator('.editing .shin').first().fill('架空の四'); await q.click('#shUndo');
    t('ご相談シート: 読めない日付を書きかけのままボタンを押しても、書きかけは捨てず、前の操作も戻さない', await q.locator('.editing .shin').first().inputValue() === '架空の四' && same(await rd(), r1), await rd());
    await q.keyboard.press('Escape');
    await q.click('#shUndo'); t('(7) ご相談シート: ボタンでは戻り、履歴が空になるとボタンも消える', (await until(q, rd, (v) => v.stage === 'contracted')).stage === 'contracted' && !(await seen(q, '#shUndo')) && (await rd()).id === 901, await rd());
    /* 読めない日付を書きかけたまま「← 詳細へ」で離れた後。画面に無い書きかけを理由に断らない */
    await q.click('[data-shk="c:birthDate"]'); await q.locator('.editing .shin').first().fill('架空の四'); await q.click('#shBack'); await q.waitForSelector('#sc-view.on');
    const said = () => q.textContent('#toast'); await q.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await ck(V + '[data-stage="decided"]'); await q.click('#vSheet'); const at1 = await rd(); await q.click('#shUndo');
    t('ご相談シート: 読めない日付のまま離れて開き直しても、「元に戻す」で段階が戻り、断りの知らせも出ない', at1.stage === 'decided' && (await until(q, rd, (v) => v.stage === 'contracted')).stage === 'contracted' && /元に戻しました/.test(await said()), [await rd(), await said()]);
    await q.click('[data-shk="c:birthDate"]'); await q.locator('.editing .shin').first().fill('架空の五'); await q.click('#shBack'); await q.click('#vSheet'); await q.click(CELL);
    t('ご相談シート: 離れて開き直した後も、欄を押せば入力欄が開く', await q.waitForSelector(CELL + '.editing .shin', { timeout: 3000 }).then(() => true, () => false)); await q.keyboard.press('Escape');
    /* アセスメントを直した後に、ほかの端末の版（別の項目が新しい）を取り込む → 戻せる所が無い */
    await q.click(CELL); await q.locator('.editing .shin').first().fill('架空の六'); await q.keyboard.press('Enter'); await until(q, cell, (v) => v === '架空の六');
    const other = await q.evaluate(() => { const c = JSON.parse(localStorage.getItem('admf_cache')).db; const m = c.candidates.find((x) => x.id === 'fx004'); m.assess.consulterTel = '000-0000-0000'; m.assess.updatedAt = m.updatedAt = new Date(Date.now() + 1000).toISOString(); return JSON.stringify({ db: c }); });
    await q.setInputFiles('#importFile', { name: 'hoka.json', mimeType: 'application/json', buffer: Buffer.from(other) }); await q.waitForSelector('dialog.sud-dlg[open]'); await q.waitForTimeout(400); await q.locator('dialog.sud-dlg[open] .sud-btn', { hasText: 'OK' }).click();
    await until(q, said, (v) => /取り込みました/.test(v)); await q.click('#shUndo'); await until(q, said, (v) => !/取り込みました/.test(v));
    t('1つも戻らなかった時は「元に戻しました」と言わない', (await cell()) === '架空の六' && !/元に戻しました/.test(await said()) && /戻せませんでした（ご相談シートの編集）/.test(await said()), [await cell(), await said()]);
    t('画面のエラー 0（シート）', w2.errs.length === 0, w2.errs); await w2.ctx.close();
  }
  /* 外へ書く・取り込む操作（偽物の部品に差し替えて、画面の本物のボタンから通す）。どれも、その後のキーでは前の操作（タスク）が戻らず、ボタンは残る */
  {
    const base = JSON.parse(opt.storage.admf_cache), slot = JSON.stringify({ ...base, at: '2026-01-09T00:00:00.000Z' });
    const now = new Date().toISOString(), DOC = 'window.SUDocLive={adm:function(q){var f={fid:"d1",name:"見本.pdf",kind:"medinfo",title:"見本",mime:"application/pdf",size:4,at:"2026-01-10T00:00:00.000Z"};return Promise.resolve(q.action==="filesGet"?{ok:true,files:{},filesRev:1}:q.action==="uploadFile"?{ok:true,file:f,filesRev:2}:{ok:true,filesRev:3});}};';
    const SBJ = 'window.SUSbLink={start:function(o){window.__sb=o;return true;},open:function(k,fn){fn([{sbid:"s1",cand:{id:"sb001",name:"見本 仕上げ",stage:"inquiry",stageDates:{inquiry:"2026-01-10"}}}],"n1");return true;},ack:function(){return true;},drop:function(){return true;},similarName:function(){return false;}};';
    const serverDb = JSON.parse(JSON.stringify(base.db)); let wipe = false, puts = 0;
    const w2 = await open('admission-flow.html', adm, {
      storage: { ...opt.storage, adm_cfg: JSON.stringify({ url: adm.URL, token: 'check' }), admf_cache_bak: slot, admf_cache_discard: JSON.stringify({ ...base, at: now }) },
      respond: (b) => b.action === 'get' ? { ok: true, rev: 1, data: serverDb } : b.action === 'put' ? (puts++, wipe ? { ok: false, error: 'admwipe', was: 12, now: 1 } : { ok: true, rev: 1 }) : null,
      more: async (ctx) => { await ctx.route('**/su-doc-live.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: DOC })); await ctx.route('**/su-sb-link.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: SBJ })); } });
    const q = w2.p, ck = (sel) => q.evaluate((x) => document.querySelector(x).click(), sel);
    const st = () => q.evaluate(() => JSON.parse(localStorage.getItem('admf_cache')).db.candidates.find((x) => x.id === 'fx004').tasks[0].st);
    const sud = 'dialog.sud-dlg[open]', ok = async () => { await q.waitForSelector(sud); await q.waitForTimeout(400); await q.locator(sud + ' .sud-btn', { hasText: 'OK' }).click(); };
    const toast = (re) => until(q, () => q.textContent('#toast'), (v) => re.test(v));
    await until(q, () => q.evaluate(() => !!window.__sb), (v) => v);
    await q.click('[data-open="fx004"]:visible');
    const FILE = (name, body) => ({ name, mimeType: /json$/.test(name) ? 'application/json' : 'application/pdf', buffer: Buffer.from(body) });
    const DO = [
      ['控えのファイルの取り込み', async () => { await q.setInputFiles('#importFile', FILE('hikae.json', JSON.stringify({ db: base.db }))); await ok(); return toast(/取り込みました/); }],
      ['バックアップからの復元', async () => { await ck('#syncChip'); await q.waitForSelector('#syR1'); await ck('#syR1'); await ok(); return toast(/バックアップから復元しました/); }],
      ['合わせる前の控えからの復元', async () => { await ck('#syncChip'); await q.waitForSelector('#syRD'); await ck('#syRD'); await ok(); return toast(/戻しました/); }],
      ['書類の追加', async () => { await until(q, () => seen(q, '#flAddBtn'), (v) => v, 1500); await ck('#flAddBtn'); await q.waitForSelector('#mk-file.on'); const s0 = await st(); await blur(q); await press(q, 'Meta+z'); if (await st() !== s0) return '窓の中で走った'; await q.setInputFiles('#flPick', FILE('mihon.pdf', '%PDF')); await ck('#flGo'); return toast(/書類を保存しました/); }],
      ['書類の取り外し', async () => { await q.waitForSelector(V + '[data-fdel]', { state: 'attached' }); await ck(V + '[data-fdel]'); await ok(); return toast(/一覧から外しました/); }],
      ['仕上げ番からの追加', async () => { await q.evaluate(() => window.__sb.onPress()); await q.waitForSelector('#mk-sb.on'); await q.click('#sbGo'); return toast(/足しました/); }],
      ['サーバーの内容に合わせる', async () => { wipe = true; await q.locator(sud, { hasText: '保存を拒否' }).waitFor({ timeout: 20000 }); await q.waitForTimeout(400); await q.locator(sud + ' .sud-btn', { hasText: 'キャンセル' }).click(); await q.locator(sud, { hasText: 'サーバーの内容に合わせますか' }).waitFor(); await ok(); const r = await toast(/サーバーの内容に合わせました/); wipe = false; return r; }],
    ];
    for (const [what, run] of DO) {
      /* 直前に、戻せる操作（タスクの状態）を1つ積んでから行う */
      if (what === 'サーバーの内容に合わせる') wipe = true;
      const a = await st(); await ck(V + '[data-tk="t1"]'); const b1 = await until(q, st, (v) => v !== a);
      if (what === 'サーバーの内容に合わせる') serverDb.candidates.find((c) => c.id === 'fx004').tasks[0] = await q.evaluate(() => JSON.parse(localStorage.getItem('admf_cache')).db.candidates.find((x) => x.id === 'fx004').tasks[0]);
      const said = await run(); const b2 = await st();
      await q.waitForFunction(() => !document.querySelector('.mk.on,dialog[open]')); await blur(q); await press(q, 'Meta+z'); await press(q, 'Control+z');
      t('(7) ' + what + ' の後は、キーでは前の操作が戻らない（ボタンは残る）', a !== b1 && b2 === await st() && /ました/.test(said) && await q.locator('#vUndo').count() === 1, { a, b1, b2, now: await st(), said });
    }
    t('画面のエラー 0（外へ書く・取り込む操作）', w2.errs.length === 0, w2.errs); await w2.ctx.close();
  }
  /* 編集の保存 → タスクの状態 → 登録 の後に、ボタンで2回戻しても、登録の番号は消えない（消えると二重登録になる） */
  {
    const w2 = await open('admission-flow.html', adm, opt), q = w2.p, rd = () => q.evaluate(() => { const c = JSON.parse(localStorage.getItem('admf_cache')).db.candidates.find((x) => x.id === 'fx004'); return { kana: c.kana, st: c.tasks[0].st, id: c.masterId || '' }; });
    const ck = (sel) => q.evaluate((x) => document.querySelector(x).click(), sel);
    await q.click('[data-open="fx004"]:visible'); const r0 = await rd();
    await q.click('#vEdit'); await q.waitForSelector('#sc-edit.on'); await q.getByLabel('ふりがな', { exact: true }).first().fill('かくうのかな'); await q.click('#eSave'); await q.waitForSelector('#sc-view.on');
    const r1 = await until(q, rd, (v) => v.kana === 'かくうのかな'); await ck(V + '[data-tk="t1"]');
    await ck('#msOpenBtn'); await q.waitForSelector('#mk-master.on'); await q.click('#msSendBtn'); await until(q, rd, (v) => v.id === 901);
    await ck('#vUndo'); await ck('#vUndo'); const r2 = await until(q, rd, (v) => v.kana === r0.kana);
    t('(7) 編集 → タスク → 登録の後にボタンで2回戻しても、登録の番号は残る', r1.kana === 'かくうのかな' && same(r2, { ...r0, id: 901 }), { r0, r1, r2 });
    await w2.ctx.close();
  }
  /* 編集の保存 → 別の案件の操作 → 登録 → ボタンで2回。編集の記録が封じられていないと番号が消えた */
  for (const how of ['登録', '登録確認の応答待ち']) {
    const st2 = JSON.parse(opt.storage.admf_cache), me = st2.db.candidates.find((c) => c.id === 'fx004');
    if (how !== '登録') me.masterPendingStamp = '2026-01-10T00:00:00.000Z';
    let go = null; const wait = new Promise((ok) => { go = ok; });
    const w2 = await open('admission-flow.html', adm, { ...opt, storage: { ...opt.storage, admf_cache: JSON.stringify(st2) }, more: how === '登録' ? null : (ctx) => ctx.route(adm.match, async (r) => { if (bodyOf(r).action !== 'getRoster') return r.fallback(); await wait; return js(r, { ok: true, roster: [] }); }) });
    const q = w2.p, rd = (id) => q.evaluate((x) => { const c = JSON.parse(localStorage.getItem('admf_cache')).db.candidates.find((y) => y.id === x); return { kana: c.kana, stage: c.stage, st: c.tasks.map((k) => k.st).join(), id: c.masterId || '' }; }, id);
    const ck = (sel) => q.evaluate((x) => document.querySelector(x).click(), sel);
    if (how === '登録') {
      const other = JSON.parse(opt.storage.admf_cache).db.candidates.find((c) => c.id !== 'fx004' && !c.deleted && !['lost', 'movedin', 'screening'].includes(c.stage)).id;
      await q.click('[data-open="fx004"]:visible'); const r0 = await rd('fx004');
      await q.click('#vEdit'); await q.waitForSelector('#sc-edit.on'); await q.getByLabel('ふりがな', { exact: true }).first().fill('かくうのかな'); await q.click('#eSave'); await q.waitForSelector('#sc-view.on');
      await q.click('#vBack'); await q.click('[data-open="' + other + '"]:visible'); await ck(V + '[data-stage="screening"]'); await q.click('#vBack'); await q.click('[data-open="fx004"]:visible');
      await ck('#msOpenBtn'); await q.waitForSelector('#mk-master.on'); await q.click('#msSendBtn'); await until(q, () => rd('fx004'), (v) => v.id === 901);
      await ck('#vUndo'); await ck('#vUndo'); const r2 = await until(q, () => rd('fx004'), (v) => v.kana === r0.kana);
      t('(7) 編集 → 別の案件の操作 → 登録の後にボタンで2回戻しても、登録の番号は残る', same(r2, { ...r0, id: 901 }), { r0, r2 });
    } else {
      await q.click('[data-open="fx004"]:visible'); await ck(V + '[data-tk="t1"]'); const r1 = await rd('fx004');
      await ck('#msVerifyBtn'); await blur(q); await press(q, 'Meta+z');
      t('(7) 登録確認の応答を待つ間も、キーでは前の操作が戻らない', r1.st === 'wait' && same(await rd('fx004'), r1), await rd('fx004'));
      go(); await q.waitForTimeout(300); await blur(q); await press(q, 'Meta+z'); t('(7) 登録確認の後も、キーでは前の操作が戻らない', same(await rd('fx004'), r1));
    }
    t('画面のエラー 0（' + how + '）', w2.errs.length === 0, w2.errs); await w2.ctx.close();
  }
  /* 新しい案件を足した後（足した案件はこの履歴に積まれない） */
  const c2 = await read(); await p.click('#vBack'); await p.click('.fab:visible'); await p.waitForSelector('#sc-edit.on');
  await p.locator('#editBox input[type="text"]').first().fill('見本 新しい案件'); await click('#eSave'); await p.waitForSelector('#sc-view.on'); await key();
  t('(7) 新しい案件を足した後は、キーでは前の操作が戻らない', same(await read(), c2), { c2, now: await read() });
  t('画面のエラー 0', w.errs.length === 0, w.errs);
  await w.ctx.close();
}

/* ── 採用管理（動かした直後の10秒だけ出る帯） ── */
const UID = '00000000-0000-4000-8000-0000000a7501';
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const ADMIN = JSON.stringify({ access_token: b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: UID, email: 'check-undo@example.invalid', role: 'authenticated', aal: 'aal2', exp: 4102444800 }) + '.check',
  token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh', user: { id: UID, email: 'check-undo@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } } });
const TOKEN = 'sb-jhbernqawjrzqwrmqrih-auth-token';
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
async function ats() {
  console.log('\n— 採用管理 —');
  const row = { id: '00000000-0000-4000-8000-000000000001', no: 1, name: '見本 応募者', kana: 'ミホン オウボシャ', gender: 'M', birth_date: '1990-04-01', received_on: new Date().toISOString().slice(0, 10), sources: ['紹介'], jobs: ['介護職'], phones: [],
    email: '', wish_text: '', cond_text: '', note_text: '', stage: 'applied', rev: 1, start_on: null, prep: {}, staff_id: null, staff_pending_at: null, created_at: new Date().toISOString(), first_contact_at: new Date().toISOString() };
  let hold = null;   // 段階を動かす応答を待たせる時だけ約束を入れる
  const w = await open('ats.html', null, { storage: { su_device_role: 'office', [TOKEN]: ADMIN }, more: async (ctx) => {
    await ctx.route('**/su-backend.json*', (r) => js(r, { supabase: {} }));
    await ctx.route(SB + '/**', async (r) => {
      if (pre(r)) return undefined;
      const u = r.request().url(), b = bodyOf(r);
      if (/rpc\/my_account/.test(u)) return js(r, { role: 'admin', mfa: true });
      if (/allowed_accounts/.test(u)) return js(r, { role: 'admin', label: '' });
      if (/rpc\/app_access_mine/.test(u)) return js(r, { ok: true, role: 'admin', rules: null, mine: null, updatedAt: null });
      if (/rpc\/ats_set_stage/.test(u)) { if (hold) await hold; if (b.p_rev !== row.rev) return js(r, { ok: false, conflict: true, row }); row.stage = b.p_to; row.rev++; return js(r, { ok: true, row }); }
      if (/\/rest\/v1\/ats_applicants/.test(u)) return js(r, [row]);
      if (/\/rest\/v1\/rpc\//.test(u)) return js(r, { code: 'PGRST202', message: 'undo_e2e: not served' }, 404);
      return js(r, /\/auth\/v1\/factors/.test(u) ? { all: [], totp: [] } : []);
    });
  } }), { p } = w;
  await p.waitForSelector('[data-act="next"]');
  /* 帯は10秒で消えるので、場面ごとに出し直す */
  /* 段階は、画面が応答を受け取り終えてから読む（偽物の側だけを見ると、画面が新しい rev を受ける前に次を押してしまう） */
  const stage = async () => { await p.waitForFunction(() => !document.querySelector('#a-sync').textContent); return row.stage; }, next = () => p.locator('[data-act="next"]').first().click();
  const bar = '#a-undo [data-act="undo"]', gone = () => p.waitForSelector(bar, { state: 'detached', timeout: 12000 });
  const fresh = async () => { if (row.stage !== 'applied') { if (!(await seen(p, bar))) throw new Error('帯が消えた'); await blur(p); await p.click(bar); await until(p, stage, (v) => v === 'applied'); } await next(); await p.waitForSelector(bar); await until(p, stage, (v) => v !== 'applied'); };
  await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t('(3) 戻す物が無い時に押しても何も変わらず、画面のエラー 0', row.stage === 'applied' && row.rev === 1 && w.errs.length === 0, { row, e: w.errs });
  await next(); await p.waitForSelector(bar);
  const moved = await until(p, stage, (v) => v !== 'applied');
  const label = async () => (await p.locator('#a-main tr, #a-main .card').filter({ hasText: '見本 応募者' }).first().innerText()).replace(/\s+/g, ' ');
  await p.click(bar); await until(p, stage, (v) => v === 'applied'); await p.waitForTimeout(200);
  const byClick = { s: row.stage, l: await label() };
  await next(); await p.waitForSelector(bar); await until(p, stage, (v) => v === moved);
  await blur(p); await press(p, 'Meta+Shift+z');
  t('(5) Shift 付きでは走らない', row.stage === moved, row.stage);
  await fresh();
  await p.click('input[type="search"]:visible'); await p.keyboard.type('見本');
  const typed = await p.inputValue('input[type="search"]:visible');
  for (let i = 0; i < 4 && (await p.inputValue('input[type="search"]:visible')); i++) await press(p, TEXT_KEY);
  t('(1) 検索の欄の文字が戻り、元に戻すは走らない', typed === '見本' && (await p.inputValue('input[type="search"]:visible')) === '' && row.stage === moved && await seen(p, bar), { typed, now: await p.inputValue('input[type="search"]:visible'), s: row.stage });
  await fresh();
  /* 押した事で「古い」にならないよう、窓は指で押さずに開く（窓の確かめだけを見る） */
  await p.evaluate(() => document.querySelector('[data-act="new"]').click()); await p.waitForSelector('#a-dlg[open]');
  await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t('(4) 窓（応募者を足す）が開いている間は走らない', row.stage === moved && await p.locator(bar).count() === 1, row.stage);
  await p.keyboard.press('Escape'); await p.waitForSelector('#a-dlg[open]', { state: 'detached' }).catch(() => {});
  await fresh(); await blur(p); await p.keyboard.press('Meta+z'); await until(p, stage, (v) => v === 'applied'); await p.waitForTimeout(200);
  const byKey = { s: row.stage, l: await label() };
  t('(2) 欄の外で Command＋Z を押すと、ボタンを押した時と同じに戻る', moved !== 'applied' && byClick.s === 'applied' && same(byKey, byClick), { moved, byClick, byKey });
  await next(); await p.waitForSelector(bar); await until(p, stage, (v) => v === moved);
  await p.locator('[data-act="open"]').first().click(); await p.waitForSelector('#a-pane:not([hidden])'); await p.click('#a-pane [data-act="close"]');
  await blur(p); const shown = await seen(p, bar); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t('(6) 動かした後に別の操作（詳細を開いて閉じる）をしたら、帯が出ていても走らない', shown && row.stage === moved && await seen(p, bar), { shown, s: row.stage });
  await p.click(bar); await until(p, stage, (v) => v === 'applied');
  t('(6) その後も、ボタンは今までどおり効く', row.stage === 'applied', row.stage);
  /* 応答を待つ間に別の所を押し、その後に帯が出た時 */
  let release; hold = new Promise((ok) => { release = ok; });
  await next(); await p.waitForTimeout(150); await p.locator('#a-main').click({ position: { x: 2, y: 2 } });
  const early = await seen(p, bar); release(); hold = null; await p.waitForSelector(bar); await until(p, stage, (v) => v === moved);
  await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t('(6) 応答の前に別の所を押し、後から帯が出た時も走らない', !early && row.stage === moved && await seen(p, bar), { early, s: row.stage });
  await p.click(bar); await until(p, stage, (v) => v === 'applied');
  t('(6) その帯も、ボタンでは戻る', row.stage === 'applied', row.stage);
  /* 動かし方ごとに、動かした操作そのものでは外れない（応答が遅くても、別の操作が無ければ戻る） */
  const slow = async (move) => { let go; hold = new Promise((ok) => { go = ok; }); await move(); await p.waitForTimeout(400); go(); hold = null; await p.waitForSelector(bar); const s = await until(p, stage, (v) => v !== 'applied');
    await p.keyboard.press('Meta+z'); return [s, await until(p, stage, (v) => v === 'applied')].join(); };
  const focusNext = () => p.locator('[data-act="next"]').first().focus();
  for (const [what, move] of [['マウスで押す', next], ['Enter で押す', async () => { await focusNext(); await p.keyboard.press('Enter'); }], ['スペースで押す', async () => { await focusNext(); await p.keyboard.press('Space'); }]]) {
    const r = await slow(move); t('(2) ' + what + ' → 応答が遅れて帯が出る → すぐの Command＋Z で戻る', r === moved + ',applied', r);
  }
  await p.locator('[data-act="bview"][data-v="board"]').click(); await p.waitForSelector('.card[data-id="' + row.id + '"]');
  const dr = await slow(() => p.locator('.card[data-id="' + row.id + '"]').dragTo(p.locator('.col[data-stage="' + moved + '"]')));
  t('(2) つかんで別の列へ動かす → すぐの Command＋Z で戻る', dr === moved + ',applied', dr);
  await p.locator('[data-act="bview"][data-v="list"]').click();
  await p.locator('[data-act="open"]').first().click(); await p.waitForSelector('#d-stage');
  const se = await slow(() => p.selectOption('#d-stage', moved));
  t('(2) 詳細の選ぶ欄で動かす → 帯が出て、欄の外なら Command＋Z で戻る', se === moved + ',applied', se);
  await p.click('#a-pane [data-act="close"]');
  await next(); await p.waitForSelector(bar); await until(p, stage, (v) => v === moved); await gone();
  await blur(p); await press(p, 'Meta+z');
  t('(3) 帯が消えた後（10秒後）は走らない', row.stage === moved, row.stage);
  t('画面のエラー 0', w.errs.length === 0, w.errs);
  await w.ctx.close();
}

/* ── 入居者マスタ（編集の画面の「いまの定期薬」で行を消した後に出るボタン） ── */
async function master() {
  console.log('\n— 入居者マスタ —');
  const w = await open('resident-master.html', rm), { p } = w;
  await p.waitForSelector('#rosterBox .rrow[data-id="R04"]');
  await p.evaluate(() => { const b = document.querySelector('.sui-band'), x = b && [...b.querySelectorAll('button')].pop(); if (x) x.click(); });
  await p.click('#rosterBox .rrow[data-id="R04"]'); await p.waitForSelector('#viewBox .sheet');
  await p.click('#editBtn'); await p.waitForSelector('#mpkList [data-mpk-stop="0"]');
  const read = () => p.evaluate(() => document.querySelector('#editBox textarea[data-k="medsRegular"]').value);
  const sud = 'dialog.sud-dlg[open]';
  const no = async () => { await p.waitForTimeout(400); await p.locator(sud + ' .sud-btn', { hasText: 'キャンセル' }).click(); await p.waitForSelector(sud, { state: 'detached' }); };
  let scrolled = false;
  /* 古くなった帯を、本物の流れ（戻してから、もう一度「中止」を押す）で出し直す。編集の画面は開き直さない */
  const renew = async () => { if (await seen(p, '#mpkUndo')) await p.click('#mpkUndo'); await p.click('#mpkList [data-mpk-stop="0"]'); await p.waitForSelector('#mpkUndo:visible'); };
  const cancel = async () => { await p.evaluate(() => document.querySelector('#editCancel').click()); await p.waitForSelector(sud); };
  await suite({ name: '編集の画面', w, act: () => p.click('#mpkList [data-mpk-stop="0"]'), read, btn: '#mpkUndo', field: '#mpkFree', renew, windows: [
    { what: '画面の中の確かめの窓（su-dialog）', open: cancel, close: no },
    { what: 'ボタンを画面の外へ送ってから確かめの窓', open: async () => { scrolled = await away(p, '#mpkUndo'); await cancel(); }, close: no },
    /* この2つの窓には aria-modal が無い。読み込みの行の data-block で見分ける（2027-01-01） */
    ...[['同期設定', 'sync', '#mSync'], ['アプリ', 'apps', '#mApps']].map(([what, sc, box]) => ({ what: 'ボタンを画面の外へ送ってから「' + what + '」の窓',
      open: async () => { scrolled = await away(p, '#mpkUndo') && scrolled; await p.evaluate((k) => document.querySelector('.bnav [data-sc="' + k + '"],[data-sc="' + k + '"]').click(), sc);   /* 指で押すと「古い」になるので、窓の確かめだけを見る */ await p.waitForSelector(box + '.on'); },
      close: async () => { await p.mouse.click(4, 450); await p.waitForSelector(box + ':not(.on)', { state: 'attached' }); } })),
  ] });
  t('編集の画面: (4) の場面で、ボタンは本当に画面の外にあった', scrolled);
  const v0 = await read();
  await p.click('#mpkList [data-mpk-stop="0"]'); await until(p, read, (v) => v !== v0); const v1 = await read(), out = await away(p, '#mpkUndo');
  await blur(p); await p.keyboard.press('Meta+z');
  t('編集の画面: ボタンが画面の外でも、窓が無ければ戻る', v1 !== v0 && out && (await until(p, read, (v) => v === v0)) === v0, { v0, v1, out, now: await read() });
  await p.click('#mpkList [data-mpk-stop="0"]'); await until(p, read, (v) => v === v1);
  const rows = () => p.locator('#careHistList [data-ci]').count(), r0 = await rows();
  await p.click('#careHistAdd'); await until(p, rows, (v) => v === r0 + 1);
  await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t('編集の画面: (6) 行を消した後に別の操作（介護度の履歴を足す）をしたら走らない', (await read()) === v1 && (await rows()) === r0 + 1 && await seen(p, '#mpkUndo'), { now: await read(), r: await rows() });
  await p.click('#mpkUndo');
  t('編集の画面: (6) その後も、ボタンは今までどおり効く', (await until(p, read, (v) => v === v0)) === v0, await read());
  /* 続けて2つ消す。編集の画面は開き直さない */
  const stop = () => p.click('#mpkList [data-mpk-stop="0"]');
  await stop(); const d1 = await until(p, read, (v) => v !== v0); await stop(); const d2 = await until(p, read, (v) => v !== d1);
  await blur(p); await p.keyboard.press('Meta+z'); const k1 = await until(p, read, (v) => v === d1);
  await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t('編集の画面: (6) 続けて2行消す → すぐのキーで2つめが戻る → もう1回のキーでは1つめは戻らない', d2 !== d1 && d1 !== v0 && k1 === d1 && (await read()) === d1, { d1, d2, k1, now: await read() });
  t('画面のエラー 0', w.errs.length === 0, w.errs);
  await w.ctx.close();
}

/* ── メニューの設定（ボタンはブラウザの確かめの窓を出す） ── */
async function menu() {
  console.log('\n— メニューの設定 —');
  const w = await open('menu-settings.html', null, { storage: { su_device_role: 'office', [TOKEN]: ADMIN }, more: async (ctx) => {
    await ctx.route('**/su-backend.json*', (r) => js(r, { supabase: {} }));
    await ctx.route(SB + '/**', (r) => {
      if (pre(r)) return undefined;
      const u = r.request().url();
      if (/rpc\/my_account/.test(u)) return js(r, { role: 'admin', mfa: true });
      if (/allowed_accounts/.test(u)) return js(r, { role: 'admin', label: '' });
      if (/rpc\/menu_get/.test(u)) return js(r, { ok: true, role: 'admin', config: null, updatedAt: null, name: '' });
      if (/rpc\//.test(u)) return js(r, { code: 'PGRST202', message: 'undo_e2e: not served' }, 404);
      return js(r, []);
    });
  } }), { p } = w;
  await p.waitForSelector('#v-admin:not([hidden])');
  const read = () => p.evaluate(() => [...document.querySelectorAll('input[name="tdlow"]')].map((x) => x.checked).join() + '|' + document.getElementById('b-undo').disabled);
  const act = () => p.click('input[name="tdlow"][value="office"]');
  const before = await read(), e0 = w.errs.length;
  await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t('(3) 変更が無い時（ボタンが押せない時）は、確かめの窓も出ず画面のエラー 0', (await read()) === before && w.dialogs.length === 0 && w.errs.length === e0, { d: w.dialogs, e: w.errs });
  await act(); const changed = await read();
  await p.click('#b-undo'); const byClick = await until(p, read, (v) => v === before), asked = w.dialogs.slice();
  await act(); w.dialogs.length = 0;
  await blur(p); await press(p, 'Meta+Shift+z');
  t('(5) Shift 付きでは走らない', (await read()) === changed && w.dialogs.length === 0, w.dialogs);
  /* 区分の名前を変える欄を開いて打つ */
  await p.locator('#secs button', { hasText: '名前' }).first().click();
  const f = p.locator('#secs .ms-edit input[type="text"]').first(), v0 = await f.inputValue();
  await f.click(); await p.keyboard.press('End'); await p.keyboard.type('abc');
  const v1 = await f.inputValue();
  for (let i = 0; i < 4 && (await f.inputValue()) !== v0; i++) await press(p, TEXT_KEY);
  t('(1) 名前の欄の文字が戻り、確かめの窓は出ない', v1 === v0 + 'abc' && (await f.inputValue()) === v0 && (await read()) === changed && w.dialogs.length === 0, { v0, v1, v2: await f.inputValue(), d: w.dialogs });
  await p.click('#su-apn .su-apn-ball'); await p.waitForSelector('#su-apn-panel[open]');
  await blur(p); await press(p, 'Meta+z'); await press(p, 'Control+z');
  t('(4) 窓（アプリの一覧）が開いている間は走らない', (await read()) === changed && w.dialogs.length === 0, w.dialogs);
  await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('#su-apn-panel').open);
  w.answer = false; await blur(p); await press(p, 'Meta+z');
  t('(2) 欄の外で押すと、ボタンと同じ確かめの窓が1回だけ出て、キャンセルなら何も変わらない', same(w.dialogs, asked) && asked.length === 1 && (await read()) === changed, { asked, d: w.dialogs });
  w.answer = true; await p.keyboard.press('Meta+z');
  const byKey = await until(p, read, (v) => v === before);
  t('(2) OK なら、ボタンを押した時と同じに戻る', changed !== before && byClick === before && byKey === byClick, { before, changed, byClick, byKey });
  t('画面のエラー 0', w.errs.length === 0, w.errs);
  await w.ctx.close();
}

/* CapsLock が入っている時のキー（Shift 無しで大文字 Z・Shift 付きで小文字 z が届く）。mod: 2＝Ctrl・4＝Meta・8＝Shift */
async function raw(p, mod, key) {
  const c = await p.context().newCDPSession(p);
  for (const type of ['rawKeyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, modifiers: mod, key, code: 'KeyZ', windowsVirtualKeyCode: 90 });
  await c.detach(); await p.waitForTimeout(250);
}
const CAPS = [['Ctrl＋Z', 2], ['Command＋Z', 4]];

/* ── 前から自分でキーを受けている2画面（部品は入れていない） ── */
async function own() {
  console.log('\n— 週間計画・家族構成図（前からのキー） —');
  {
    const w = await open('care-schedule.html', cs), { p } = w;
    await p.waitForFunction(() => document.querySelectorAll('#res-list [data-rid], #res-list li, .res-item').length > 0 || document.querySelectorAll('input:not([type="hidden"])').length > 0);
    await p.waitForTimeout(1500);
    const read = () => p.evaluate(() => JSON.stringify(DB.residents.map((r) => [r.id, r.events.length])));   // eslint-disable-line no-undef
    const before = await read();
    await blur(p); await press(p, 'Meta+z');
    t('週間計画: (3) 戻す物が無い時に押しても予定は変わらず、画面のエラー 0', (await read()) === before && w.errs.length === 0, w.errs);
    for (const [what, mod] of CAPS) {
      await p.evaluate(() => { const r = DB.residents[0]; csSetSelection_(r.id); pushUndo(); r.events = r.events.slice(1); });   // eslint-disable-line no-undef
      const cut = await read(); await blur(p);
      await raw(p, mod | 8, 'Z'); const shifted = await read();
      await raw(p, mod, 'Z');
      t('週間計画: CapsLock が入っていても ' + what + ' で戻り、Shift 付きでは戻らない', cut !== before && shifted === cut && (await read()) === before, { cut: cut !== before, shifted: shifted === cut, back: (await read()) === before });
    }
    await p.locator('[data-on-click="openResidentModal"]:visible').first().click();
    const f = p.locator('#f-new-res'); await f.click(); const v0 = await f.inputValue(); await p.keyboard.press('End'); await p.keyboard.type('abc');
    const v1 = await f.inputValue();
    for (let i = 0; i < 4 && (await f.inputValue()) !== v0; i++) await press(p, TEXT_KEY);
    t('週間計画: (1) 入力欄の文字が戻る', v1 === v0 + 'abc' && (await f.inputValue()) === v0 && (await read()) === before && w.errs.length === 0, { v0, v1, v2: await f.inputValue(), e: w.errs });
    await w.ctx.close();
  }
  {
    const w = await open('genogram.html', null, { storage: { su_device_role: 'office' }, more: (ctx) => ctx.route('**/su-backend.json*', (r) => js(r, { supabase: {} })) }), { p } = w;
    await p.waitForSelector('.tbtn[data-add="male"]'); await p.waitForTimeout(800);
    const ppl = () => p.evaluate(() => { try { return JSON.parse(localStorage.getItem('genogram:draft')).doc.nodes.length; } catch (e) { return 0; } });
    await blur(p); await press(p, 'Meta+z');
    t('家族構成図: (3) 戻す物が無い時に押しても、画面のエラー 0', w.errs.length === 0, w.errs);
    /* 人を足すと名前の欄へ手元が移り、そこで履歴が1つ増える（前からの動き）ので、足した人が戻るのは2回目 */
    for (const [what, mod] of CAPS) {
      const n0 = await ppl(); await p.click('.tbtn[data-add="male"]'); await p.waitForFunction(() => document.activeElement.id === 'pName'); await blur(p);
      const n1 = await until(p, ppl, (v) => v === n0 + 1);
      await raw(p, mod | 8, 'Z'); await raw(p, mod | 8, 'Z'); await p.waitForTimeout(1300); const n2 = await ppl();
      await raw(p, mod, 'Z'); await raw(p, mod, 'Z'); const n3 = await until(p, ppl, (v) => v === n0);
      t('家族構成図: CapsLock が入っていても ' + what + ' で足した人が戻り、Shift 付きでは戻らない', n1 === n0 + 1 && n2 === n1 && n3 === n0, { n0, n1, n2, n3 });
    }
    await p.click('#clientName'); await p.keyboard.type('abc'); const v1 = await p.inputValue('#clientName');
    for (let i = 0; i < 4 && (await p.inputValue('#clientName')); i++) await press(p, TEXT_KEY);
    t('家族構成図: (1) 入力欄の文字が戻る', v1 === 'abc' && (await p.inputValue('#clientName')) === '' && w.errs.length === 0, { v1, v2: await p.inputValue('#clientName'), e: w.errs, n: await ppl() });
    await w.ctx.close();
  }
}

try {
  for (const [k, f] of [['admission', admission], ['ats', ats], ['master', master], ['menu', menu], ['own', own]]) {
    if (!want(k)) continue;
    try { await f(); } catch (e) { t(k + ': 途中で止まらない', false, String(e && e.stack || e).slice(0, 600)); }
  }
} finally { await browser.close(); await srv.close(); }
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
