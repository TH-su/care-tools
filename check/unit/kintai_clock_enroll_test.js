/* 出勤・退勤の打刻（kintai-clock.js）── 完了の画面の「スマホに登録」の試験（2026-12-31・統合 0293）。動かし方は kintai_clock_undo_test.js と同じ。番号・名前は架空。
   実行: node check/unit/kintai_clock_enroll_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(process.env.KC_JS || path.join(ROOT, 'kintai-clock.js'), 'utf8');
const CALC = require(path.join(ROOT, 'kintai-calc.js'));
const { makeDoc } = require('./kc-dom.js');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 20); i++) await tick(); }

const TAIL = '\n  boot();\n})();';
if (SRC.lastIndexOf(TAIL) < 0) throw new Error('kintai-clock.js の終わりの形が見つかりません');
const HOOK = '\n  globalThis.__clk = { set: function (o) { if ("who" in o) who = o.who; if ("view" in o) view = o.view; if ("code" in o) code = o.code; }, view: function () { return view; }, punch: punch, startUndo: startUndo, startEnr: startEnr, toHome: reset, tasty: function () { paintAt = 0; }, dirtyView: function () { return view; }, press: press, reset: reset, undos: function () { return undoList; }, on: function () { return undoOn; }, home: paintHome, code: function () { return code; } };';
const CODE = SRC.slice(0, SRC.lastIndexOf(TAIL)) + HOOK + SRC.slice(SRC.lastIndexOf(TAIL));

let SKEW = 0;
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(Date.now() + SKEW); } static now() { return Date.now() + SKEW; } }
function load() {
  const dom = makeDoc(), store = new Map(), calls = [], timers = [], answers = {};
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const client = { rpc(name, args) { calls.push({ name, args }); const f = answers[name]; return f ? f(args) : Promise.resolve({ data: { ok: true, staff: [], items: [] }, error: null }); } };
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date: FakeDate, RegExp, Error, Uint8Array, isNaN, parseInt,
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, setInterval() { return 0; },
    crypto: require('crypto').webcrypto, localStorage: ls, navigator: { onLine: true },
    document: { getElementById: dom.getElementById, createElement: dom.createElement, createTextNode: dom.createTextNode, querySelector: dom.querySelector, querySelectorAll: () => [], addEventListener() {}, visibilityState: 'visible' },
    addEventListener() {}, URL, location: { href: 'https://example.invalid/t/kintai-clock.html?v=1', pathname: '/kintai-clock.html', reload() {} },
    sessionStorage: { getItem: () => null, setItem() {} }, fetch: () => Promise.reject(new Error('no fetch')),
    KintaiCalc: CALC,
    SUAppGate: { run() { return new Promise(() => {}); } },   /* 門番の後（bind・定期の読み直し）は動かさない */
    SUAuth: { client: () => client }
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx, { filename: 'kintai-clock.js' });
  const panel = () => dom.getElementById('k-panel');
  return { ctx, C: ctx.__clk, store, calls, answers, timers, dom, panel, q: () => JSON.parse(store.get('kintai_clock_queue') || '[]') };
}
const asData = (v) => ({ data: v, error: null });
const WHO = (name) => ({ code: '1234', name: name || '架空 一郎', state: 'none', flow: 'code', today: false, onShift: false });
const AT = new Date().toISOString();
/* 打刻を1件、記録できた所まで進める（返すのは控えの番号） */
async function punchOk(L, kind, ans, name) {
  L.answers.kintai_clock_punch = () => Promise.resolve(asData(Object.assign({ ok: true, at: AT, name: name || '架空 一郎', kind, dup: false }, ans || {})));
  L.C.set({ who: WHO(name), view: 'who' });
  L.C.punch(kind, true);
  await settle();
  const sent = L.calls.filter((c) => c.name === 'kintai_clock_punch');
  return sent[sent.length - 1].args.p_client_id;
}
function type(L, s) { s.split('').forEach((ch) => L.C.press(ch)); }
const enrCalls = (L) => L.calls.filter((c) => c.name === 'kintai_clock_enroll');

const HEX = 'a'.repeat(40);
function qr(L) { const u = []; L.ctx.SUQr = { svg: (href) => { u.push(href); return L.ctx.document.createElement('svg'); } }; return u; }
const btnOf = (L) => L.panel().querySelector('[data-k="enr"]');
const txt = (L) => L.panel().textContent;
async function enter(L, s) { type(L, s); L.C.tasty(); L.C.press('ok'); await settle(); }

(async () => {
  console.log('\n— 1. ボタンを出す時・出さない時 —');
  { const L = load(); const cid = await punchOk(L, 'in'); const b = btnOf(L);
    t('出勤の完了の画面に「スマホに登録」が出る（控えの番号つき）', !!b && b.textContent === 'スマホに登録' && b.getAttribute('data-u') === cid);
    t('押さなければ、登録の口は呼ばない・QR の部品も読まない', enrCalls(L).length === 0); }
  { const L = load(); await punchOk(L, 'in', { dup: true }); t('少し前と同じ打刻には出さない', !btnOf(L)); }
  { const L = load(); await punchOk(L, 'break_start'); t('休憩の打刻には出さない', !btnOf(L)); }

  console.log('\n— 2. QR が出るまで —');
  { const L = load(), u = qr(L); const cid = await punchOk(L, 'out');
    L.answers.kintai_clock_enroll = () => Promise.resolve(asData({ ok: true, code: HEX, changed: false }));
    L.C.startEnr(cid);
    t('パスコードを聞く・氏名を出さない', L.C.view() === 'enr' && /いまのパスコード/.test(txt(L)) && !/架空/.test(txt(L)));
    await enter(L, '1234');
    const a = enrCalls(L)[0].args;
    t('送るのは控えの番号・パスコード・端末の印だけ', a.p_client_id === cid && a.p_code === '1234' && a.p_new === null && Object.keys(a).sort().join() === 'p_client_id,p_code,p_device,p_new', a);
    t('QR の画面になり、番号は # の後ろ・氏名も番号の文字も画面に出さない', L.C.view() === 'qr' && /#c=a{40}$/.test(u[0]) && !u[0].includes('?') && !/架空|aaaa/.test(txt(L)), [L.C.view(), u]);
    t('QR の画面は2分で閉じる', L.timers[L.timers.length - 1].ms === 120000);
    t('端末の控えに番号・パスコードを残さない', ![...L.store.values()].some((v) => v.includes(HEX) || v.includes('1234')));
    L.C.toHome(); t('閉じると待受', L.C.view() === 'home'); }

  console.log('\n— 3. はじめのパスコードの人は先に変える —');
  { const L = load(); qr(L); const cid = await punchOk(L, 'in');
    L.answers.kintai_clock_enroll = (a) => Promise.resolve(asData(a.p_new ? { ok: true, code: HEX, changed: true } : { error: 'initial' }));
    L.C.startEnr(cid); await enter(L, '1234');
    t('新しいパスコードを聞く', L.C.view() === 'enr' && /はじめのパスコードのまま/.test(txt(L)));
    await enter(L, '7788'); await enter(L, '7789');
    t('2回が違えば送らず、はじめから', enrCalls(L).length === 1 && /2回の入力が違いました/.test(txt(L)));
    await enter(L, '7788'); await enter(L, '7788');
    const a = enrCalls(L)[1].args;
    t('そろえば今と新しい物を送る・変えた事を知らせる', a.p_code === '1234' && a.p_new === '7788' && L.C.view() === 'qr' && /次の打刻から、新しいパスコード/.test(txt(L)), a); }

  console.log('\n— 4. 断られた時・通信できない時 —');
  { const L = load(); qr(L); const cid = await punchOk(L, 'in');
    L.answers.kintai_clock_enroll = () => Promise.resolve(asData({ error: 'mismatch' }));
    L.C.startEnr(cid); await enter(L, '9999'); t('違うと残りの回数', /あと 2 回/.test(txt(L)));
    await enter(L, '9999'); await enter(L, '9999'); t('3回で待受へ', L.C.view() === 'home' && /3回違いました/.test(txt(L))); }
  for (const [er, re] of [['late', /時間がたった/], ['toomany', /2台/], ['busy', /少し待って/], ['notfound', /うまくいきません/]]) {
    const L = load(); qr(L); const cid = await punchOk(L, 'in'); L.answers.kintai_clock_enroll = () => Promise.resolve(asData({ error: er }));
    L.C.startEnr(cid); await enter(L, '1234'); t('断り ' + er + ' は待受で文を出す', L.C.view() === 'home' && re.test(txt(L)), txt(L)); }
  { const L = load(); qr(L); const cid = await punchOk(L, 'in'); L.answers.kintai_clock_enroll = () => Promise.resolve(asData({ ok: true, code: '"><b>' }));
    L.C.startEnr(cid); await enter(L, '1234'); t('番号の形でない答えは QR にしない', L.C.view() === 'home'); }
  { const L = load(); qr(L); const cid = await punchOk(L, 'in'); L.answers.kintai_clock_enroll = () => Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'x' } });
    L.C.startEnr(cid); await enter(L, '1234'); await punchOk(L, 'out'); t('口がまだ無い時は、以後ボタンを出さない', !btnOf(L)); }
  { const L = load(); qr(L); const cid = await punchOk(L, 'in'); let go; L.answers.kintai_clock_enroll = () => new Promise((r) => { go = r; });
    L.C.startEnr(cid); await enter(L, '1234'); L.C.toHome(); go(asData({ ok: true, code: HEX })); await settle();
    t('待受へ戻った後に届いた QR は出さない（次の人に見せない）', L.C.view() === 'home'); }

  const ver = (s) => (/su-qr\.js\?v=([0-9.-]+)/.exec(s) || [])[1];
  t('QR の部品の版がほかの画面と同じ', ver(SRC) === ver(fs.readFileSync(path.join(ROOT, 'accounts.html'), 'utf8')) && !/su-qr/.test(fs.readFileSync(path.join(ROOT, 'kintai-clock.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '')));
  console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
