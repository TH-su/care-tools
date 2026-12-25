/* 出勤・退勤の打刻（kintai-clock.js）── 名前が分かった打刻を送る前に端末に控える試験（2026-11-28 新設・保存の穴の直し）
   実行: node check/unit/kintai_clock_queue_test.js（環境変数 KC_JS で別の版を当てられる）
   守りたいこと:
     1. 名前が分かった打刻は、送る前に端末の控え（kintai_clock_queue）に書く（送っている間に読み込み直す・タブを閉じても消えない）
     2. 控えに入るのは 番号・出勤か退勤か・控えの番号・端末の時刻 と、名前を選んだ打刻の職員ID だけ（名前は入れない）
     3. 記録できた（ok）・断られた（notfound など）時は控えから消す。通信が切れた・止め（busy）の時は控えに1件だけ残す（二重に控えない）
     4. 送っている間は裏の送り直し（flush）がその控えを送らない（「控えから」の印で先に送らない）。送り直す時は同じ控えの番号（client_id）
     5. 送っている間（sending）も「保存していない入力がある」に数える（門番の dirty）
     7. どんな失敗でも打刻を捨てない・1件の失敗で後ろを止めない・新しい版の読み込み・起動の試し直し・端末の印（2026-12-25）
     6. 名前を選んだ打刻は選んだ人（職員ID）も送る・送れなかった控えに番号（パスコード）を残さない（統合 0255・2026-12-24）
   やり方: kintai-clock.js 全体を偽の画面（document・localStorage・SUAuth・SUAppGate）の vm で動かし、
          最後の boot() の前に中の関数を取り出す口を1つだけ足す（中身は1字も変えない）。計算の部品は本物の kintai-calc.js。
   ★番号・名前は架空（1234・架空 一郎）。出力に console.log 以外を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(process.env.KC_JS || path.join(ROOT, 'kintai-clock.js'), 'utf8');
const CALC = require(path.join(ROOT, 'kintai-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 20); i++) await tick(); }

const TAIL = '\n  boot();\n})();';
if (SRC.lastIndexOf(TAIL) < 0) throw new Error('kintai-clock.js の終わりの形が見つかりません');
const HOOK = '\n  globalThis.__clk = { upd: checkUpdate, lookup: lookup, dev: ensureDeviceKey, touch: function (ms) { touchAt = Date.now() - ms; }, setCode: function (c) { code = c; view = "code"; }, foot: paintFoot, punch: punch, flush: flush, set: function (o) { who = o.who; view = o.view; busyPunch = false; }, view: function () { return view; }, check: check, press: press, code: function () { return code; }, scrub: scrubFailed, pick: function (st, k, c) { pickSt = st; pickKind = k; code = c; view = "pass"; } };';
const CODE = SRC.slice(0, SRC.lastIndexOf(TAIL)) + HOOK + SRC.slice(SRC.lastIndexOf(TAIL));

const deferred = () => { let ok, ng; const p = new Promise((a, b) => { ok = a; ng = b; }); return { p, ok, ng }; };

function fakeEl(id) {
  const attrs = {};
  const e = { id, innerHTML: '', textContent: '', className: '', hidden: false, disabled: false, value: '',
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; },
    querySelector() { return fakeEl('q'); }, querySelectorAll() { return []; }, focus() {}, addEventListener() {} };
  return e;
}
/* 時計は進められる（10分休む控えの再開を待たずに確かめる）。ふだんは本物と同じ */
let SKEW = 0;
class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(Date.now() + SKEW); } static now() { return Date.now() + SKEW; } }
/* rpc の答えは手で決める（送っている最中を作るため、打刻の答えは pending のまま止めておける） */
function load(o) {
  o = o || {};
  const store = new Map(), els = {}, calls = [], timers = [], gates = [], reloads = [], ss = new Map(), win = {};
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  let gateOpt = null;
  const answers = {};   /* name → 関数（args）→ Promise */
  const client = { rpc(name, args) { calls.push({ name, args }); const f = answers[name]; return f ? f(args) : Promise.resolve({ data: { ok: true, staff: [], items: [] }, error: null }); } };
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date: FakeDate, RegExp, Error, Uint8Array, isNaN, parseInt,
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {}, setInterval() { return 0; },
    crypto: require('crypto').webcrypto,
    localStorage: ls,
    navigator: { onLine: true },
    document: { getElementById: (id) => (els[id] = els[id] || fakeEl(id)), querySelector() { return null; }, querySelectorAll() { return (o.scripts || []).map((x) => ({ getAttribute: () => x })); }, addEventListener() {}, visibilityState: 'visible' },
    addEventListener(n, f) { win[n] = f; }, location: { pathname: '/kintai-clock.html', reload() { reloads.push(1); } },
    sessionStorage: { getItem: (k) => (ss.has(k) ? ss.get(k) : null), setItem: (k, v) => ss.set(k, String(v)) }, fetch: (u) => o.fetch(u),
    KintaiCalc: CALC,
    SUAppGate: { run(name, opt) { gateOpt = opt; const g = deferred(); gates.push(Object.assign(g, { opt })); return g.p; } },   /* 門番の後（bind・flush の定期）は動かさない */
    SUAuth: { client: () => client }
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx, { filename: 'kintai-clock.js' });
  const q = () => JSON.parse(store.get('kintai_clock_queue') || '[]');
  return { ctx, C: ctx.__clk, store, q, calls, answers, gate: () => gateOpt, els, timers, gates, reloads, win };
}
const WHO = { code: '1234', name: '架空 一郎', state: 'none', flow: 'code', today: false, onShift: false };

const asData = (v) => ({ data: v, error: null });

(async () => {
  console.log('\n— 1. 送る前に控える・届いたら消す —');
  {
    const L = load();
    const d = deferred();
    L.answers.kintai_clock_punch = () => d.p;
    L.C.set({ who: Object.assign({}, WHO), view: 'who' });
    L.C.punch('in', true);
    await settle();
    const q0 = L.q();
    t('送っている最中に端末の控えへ1件書いてある（読み込み直しても残る）', q0.length === 1 && q0[0].code === '1234' && q0[0].kind === 'in' && typeof q0[0].id === 'string' && typeof q0[0].at === 'number', q0);
    t('控えに入るのは code・kind・id・at だけ（名前を入れない）', q0.length === 1 && Object.keys(q0[0]).sort().join() === 'at,code,id,kind' && !JSON.stringify(q0).includes('架空'), q0);
    t('送っている間（sending）は門番の dirty が「保存していない入力がある」と答える', L.C.view() === 'sending' && L.gate().dirty() === true, L.C.view());
    const sent = L.calls.filter((c) => c.name === 'kintai_clock_punch');
    t('打刻は控えと同じ控えの番号（client_id）で送る', sent.length === 1 && sent[0].args.p_client_id === q0[0].id && sent[0].args.p_offline === false);
    /* 送っている最中に裏の送り直しが走っても、その控えは送らない */
    await L.C.flush(); await settle();
    t('送っている最中の控えは裏の送り直しが送らない（「控えから」の印で先に送らない）', L.calls.filter((c) => c.name === 'kintai_clock_punch').length === 1 && L.q().length === 1);
    d.ok(asData({ ok: true, at: new Date().toISOString(), name: '架空 一郎', kind: 'in' }));
    await settle();
    t('記録できたら控えから消す', L.q().length === 0, L.q());
    t('… 完了の画面に移る（dirty は送信中でなくなる）', L.C.view() === 'done' && L.gate().dirty() === false, L.C.view());
  }

  console.log('\n— 2. 通信が切れた・止め・断られた時 —');
  {
    const L = load();
    L.answers.kintai_clock_punch = () => Promise.reject(new Error('Failed to fetch'));
    L.C.set({ who: Object.assign({}, WHO), view: 'who' });
    L.C.punch('out', true);
    await settle();
    const q1 = L.q();
    t('通信が切れた時は控えに1件だけ残す（二重に控えない）', q1.length === 1 && q1[0].kind === 'out', q1);
    /* つながった後の送り直しは同じ控えの番号で送り、届いたら消す */
    L.answers.kintai_clock_punch = (a) => Promise.resolve(asData({ ok: true, dup: true, at: new Date().toISOString(), name: '架空 一郎', kind: a.p_kind }));
    await L.C.flush(); await settle();
    const re = L.calls.filter((c) => c.name === 'kintai_clock_punch');
    t('送り直しは同じ控えの番号（client_id）で送る（データベースが1件にまとめる）', re.length === 2 && re[1].args.p_client_id === q1[0].id && re[1].args.p_offline === true, re.map((c) => c.args.p_client_id));
    t('… 届いたら控えから消える', L.q().length === 0);
  }
  {
    const L = load();
    L.answers.kintai_clock_punch = () => Promise.resolve(asData({ ok: false, error: 'busy' }));
    L.C.set({ who: Object.assign({}, WHO), view: 'who' });
    L.C.punch('in', true);
    await settle();
    t('番号の止め（busy）の時も控えに1件だけ残す', L.q().length === 1, L.q());
  }
  {
    const L = load();
    L.answers.kintai_clock_punch = () => Promise.resolve(asData({ ok: false, error: 'notfound' }));
    L.C.set({ who: Object.assign({}, WHO), view: 'who' });
    L.C.punch('in', true);
    await settle();
    t('断られた（番号が見つからない）時は控えから消す（画面で知らせて押し直してもらう・裏で送り続けない）', L.q().length === 0, L.q());
  }
  {
    const L = load();
    L.answers.kintai_clock_punch = () => Promise.reject(Object.assign(new Error('権限がありません'), { code: '42501' }));
    L.C.set({ who: Object.assign({}, WHO), view: 'who' });
    L.C.punch('in', true);
    await settle();
    t('通信でない失敗（権限・ログイン切れ）の時も控えに残し、残っていることと事務所への連絡を出す', L.q().length === 1 && L.C.view() === 'done' && /事務所に知らせてください（打刻は残っています）/.test(L.els['k-panel'].innerHTML), L.els['k-panel'].innerHTML);
  }
  {
    /* 送っている最中に別の画面へ移った（世代が変わった）後に届いても、控えは消す */
    const L = load();
    const d = deferred();
    L.answers.kintai_clock_punch = () => d.p;
    L.C.set({ who: Object.assign({}, WHO), view: 'who' });
    L.C.punch('in', true);
    await settle();
    L.C.set({ who: null, view: 'home' });
    d.ok(asData({ ok: true, at: new Date().toISOString(), name: '架空 一郎', kind: 'in' }));
    await settle();
    t('画面が移った後に届いた ok でも控えから消す（同じ打刻を後で送り直さない）', L.q().length === 0, L.q());
  }

  console.log('\n— 2-2. どんな失敗でも打刻を捨てない（2026-12-25） —');
  const ST = { id: 'sA', name: '架空 一郎' }, err = (code, m) => () => Promise.resolve({ data: null, error: Object.assign(new Error(m || 'x'), { code }) });
  for (const [nm, f] of [['サーバーの不調（503）', err('PGRST002', 'schema cache')], ['時間切れ（57014）', err('57014', 'canceling statement')], ['ログインの期限切れ', err('PGRST301', 'JWT expired')], ['仕組みが無い', err('PGRST205')]]) {
    const L = load(); L.answers.kintai_clock_punch = f;
    L.C.set({ who: Object.assign({}, WHO), view: 'who' }); L.C.punch('in', true); await settle();
    t(nm + ': 送る時の失敗は控えに1件残り「控えました」を出す', L.q().length === 1 && /出勤を控えました/.test(L.els['k-panel'].innerHTML), L.els['k-panel'].innerHTML);
    L.answers.kintai_clock_punch = (a) => Promise.resolve(asData({ ok: true, at: new Date().toISOString(), name: '架空 一郎', kind: a.p_kind }));
    await L.C.flush(); await settle();
    t('… 直ったら同じ控えの番号で送って消える', L.q().length === 0 && new Set(L.calls.filter((c) => c.name === 'kintai_clock_punch').map((c) => c.args.p_client_id)).size === 1);
  }
  for (const [nm, f] of [['サーバーの不調', err('PGRST002')], ['権限', err('42501')], ['番号の止め（busy）', () => Promise.resolve(asData({ ok: false, error: 'busy' }))]]) {
    const L = load(); L.answers.kintai_clock_check = f; L.C.pick(ST, 'out', '0405'); L.C.check(); await settle();
    t(nm + ': 照合できない時も、選んだ人つきで控える・名前を確定のように出さない', L.q().length === 1 && L.q()[0].sid === 'sA' && L.q()[0].kind === 'out' && /選んだ名前: 架空 一郎/.test(L.els['k-panel'].innerHTML) && !/d-name/.test(L.els['k-panel'].innerHTML), L.els['k-panel'].innerHTML);
    const M = load(); M.answers.kintai_clock_lookup = f; M.C.setCode('1234'); M.C.lookup(); await settle();
    t('… 番号の流れでも出勤・退勤を押せば控える', M.C.view() === 'who', M.C.view());
    M.C.punch('in'); await settle();
    t('… 控えに1件', M.q().length === 1 && M.q()[0].code === '1234', M.q());
  }
  {
    const L = load(), it = (id, sid) => ({ code: '1234', kind: 'in', id, at: Date.now(), sid });
    L.store.set('kintai_clock_queue', JSON.stringify([it('q1', 'bad'), it('q2', 'sB'), it('q3', 'sC')]));
    L.answers.kintai_clock_punch = (a) => (a.p_staff_id === 'bad' ? err('XX000')() : Promise.resolve(asData({ ok: true, at: new Date().toISOString() })));
    await L.C.flush(); await settle();
    t('1件が失敗しても後ろの控えは送る・失敗した控えは残る', L.q().map((x) => x.id).join() === 'q1', L.q());
    const M = load(); M.store.set('kintai_clock_queue', JSON.stringify([1, 2, 3, 4, 5].map((n) => it('q' + n, 's' + n))));
    M.answers.kintai_clock_punch = err('PGRST002'); await M.C.flush(); await settle();
    t('続けて3件失敗したら、その回はやめる（全部残る）', M.q().length === 5 && M.calls.filter((c) => c.name === 'kintai_clock_punch').length === 3, M.calls.length);
    M.C.foot(); const f1 = M.els['k-foot'].innerHTML; SKEW = 61 * 60000; M.C.foot(); SKEW = 0;
    t('1時間以上送れていない控えは、事務所へ知らせるよう出す', !/事務所/.test(f1) && /送信待ちの打刻 5 件（1時間以上 送れていません。事務所へ/.test(M.els['k-foot'].innerHTML), M.els['k-foot'].innerHTML);
  }

  console.log('\n— 2-3. 新しい版・起動の試し直し・端末の印（2026-12-25） —');
  {
    const page = (v) => '<html><script src="su-errors.js?v=1"></script><script src="kintai-clock.js?v=' + v + '"></script>';
    const mk = (v, bad) => { const seen = []; const L = load({ scripts: ['su-errors.js?v=1', 'kintai-clock.js?v=1'], fetch: (u) => { seen.push(u); return Promise.resolve({ ok: !(bad && /js/.test(u)), text: () => Promise.resolve(u[0] === '/' ? (v === 'x' ? '<html>案内' : page(v)) : '') }); } }); L.seen = seen; L.C.set({ who: null, view: 'home' }); L.C.touch(61000); return L; };
    const run = async (L) => { SKEW += 31 * 60000; await L.C.upd(); await settle(); };
    let L = mk('2'); await run(L); t('待受で空いている時、版が替わっていれば新しい部品を取ってから読み込み直す', L.reloads.length === 1 && L.seen.join() === '/kintai-clock.html,kintai-clock.js?v=2', L.seen);
    await run(L); t('… 読み込み直しても替わらない版では繰り返さない', L.reloads.length === 1);
    L = mk('1'); await run(L); t('版が同じなら何もしない', L.reloads.length === 0 && L.seen.length === 1);
    L = mk('2', true); await run(L); t('新しい部品が取れない時は読み込み直さない', L.reloads.length === 0);
    L = mk('x'); await run(L); t('この画面の HTML でない時は読み込み直さない', L.reloads.length === 0);
    L = mk('2'); L.store.set('kintai_clock_queue', JSON.stringify([{ code: '1234', kind: 'in', id: 'a', at: 1 }])); await run(L); t('送信待ちがある間は読み込み直さない', L.reloads.length === 0);
    L = mk('2'); L.C.set({ who: Object.assign({}, WHO), view: 'pass' }); await run(L); t('打刻の途中は読み込み直さない', L.reloads.length === 0);
    L = mk('2'); SKEW += 31 * 60000; L.C.touch(5000); await L.C.upd(); await settle(); t('触ってから1分たたない間は読み込み直さない', L.reloads.length === 0);
    SKEW = 0;
  }
  {
    const L = load(); t('起動で通信できない時は、覆いを出したまま20秒後に試し直す', L.gates[0].opt.onDeny({ why: 'error' }) === false && L.timers.some((x) => x.ms === 20000));
    L.gates[0].ok(false); await settle(); L.win.online(); await settle(); t('… つながった時もすぐ試し直す', L.gates.length === 2, L.gates.length);
    const M = load(); M.gates[0].opt.onDeny({ why: 'signedout' }); M.gates[0].ok(false); await settle(); M.win.online(); t('ログインしていない時は繰り返さない', M.gates.length === 1 && !M.timers.some((x) => x.ms === 20000));
    const K = load(); K.C.dev(); const k = K.store.get('su_device_key'); K.C.dev(); t('端末の印は無い時だけ作る（32文字の16進）', /^[0-9a-f]{32}$/.test(k) && K.store.get('su_device_key') === k, k);
  }

  console.log('\n— 3. 名前を選んだ打刻（統合 0255・はじめのパスコードは誕生日の4桁） —');
  const NM = Object.assign({}, WHO, { code: '0405', flow: 'name', sid: 'sA' });
  const F = (L) => JSON.parse(L.store.get('kintai_clock_failed') || '[]');
  const names = (L) => L.calls.filter((c) => /punch|check/.test(c.name)).map((c) => c.name.replace('kintai_clock_', '') + ':' + (c.args.p_staff_id || '-'));
  const noFn = (a) => Promise.resolve(a.p_staff_id ? { data: null, error: Object.assign(new Error('no function'), { code: 'PGRST202' }) } : asData({ ok: true, at: new Date().toISOString(), name: '架空 一郎', kind: a.p_kind }));
  {
    const L = load(), d = deferred();
    L.answers.kintai_clock_punch = () => d.p;
    L.C.set({ who: Object.assign({}, NM), view: 'who' });
    L.C.punch('in', true); await settle();
    t('送っている間の控えに選んだ人の職員ID が入り、名前は入らない', L.q().length === 1 && L.q()[0].sid === 'sA' && !JSON.stringify(L.q()).includes('架空'), L.q());
    t('打刻は選んだ人（p_staff_id）と番号を1回で送る（先に照合を呼ばない）', names(L).join() === 'punch:sA', names(L));
    d.ok(asData({ ok: true, at: new Date().toISOString(), name: '架空 一郎', kind: 'in' })); await settle();
    t('記録できたら控えから消え、番号は端末のどこにも残らない', L.q().length === 0 && ![...L.store.values()].join().includes('0405'), [...L.store.values()]);
  }
  {
    const L = load();
    L.answers.kintai_clock_punch = noFn;
    L.answers.kintai_clock_check = () => Promise.resolve(asData({ ok: true, staff: { name: '架空 一郎' } }));
    L.C.set({ who: Object.assign({}, NM), view: 'who' });
    L.C.punch('in', true); await settle();
    t('選んだ人つきの口がまだ無い時（0255 の前・戻した後）は、照合してから今までの形で送る', names(L).join() === 'punch:sA,check:sA,punch:-' && L.C.view() === 'done' && L.q().length === 0, names(L));
  }
  {
    const L = load();
    L.answers.kintai_clock_punch = noFn;
    L.answers.kintai_clock_check = () => Promise.resolve(asData({ ok: false, error: 'notfound' }));
    L.C.set({ who: Object.assign({}, NM), view: 'who' });
    L.C.punch('in', true); await settle();
    t('その口が無く照合も合わない時は、番号だけで送らない（同じ番号のほかの人の打刻にしない）', names(L).join() === 'punch:sA,check:sA' && L.C.view() !== 'done' && L.q().length === 0, names(L));
  }
  {
    const L = load();
    L.answers.kintai_clock_punch = () => Promise.reject(new Error('Failed to fetch'));
    L.C.set({ who: Object.assign({}, NM), view: 'who' });
    L.C.punch('out', true); await settle();
    const it = L.q()[0];
    L.answers.kintai_clock_punch = () => Promise.resolve(asData({ ok: false, error: 'mismatch' }));
    await L.C.flush(); await settle();
    const f = F(L);
    t('通信が戻った後の送り直しで番号が合わない時は「送れなかった打刻」へ移し、番号（パスコード）を 0000 に替える', L.q().length === 0 && f.length === 1 && f[0].sid === 'sA' && f[0].id === it.id && f[0].why === 'パスコードが選んだ名前と合わない' && f[0].code === '0000' && ![...L.store.values()].join().includes('0405'), f);
  }
  {
    const L = load();
    L.answers.kintai_clock_punch = () => Promise.reject(new Error('Failed to fetch'));
    L.C.set({ who: Object.assign({}, WHO), view: 'who' });
    L.C.punch('in', true); await settle();
    L.answers.kintai_clock_punch = () => Promise.resolve(asData({ ok: false, error: 'many' }));
    await L.C.flush(); await settle();
    const f = F(L);
    t('番号だけの控えが同じ番号の人2人以上に当たった時は、理由を付けて「送れなかった打刻」へ（番号の流れの控えは番号を残す＝誰の分か分かるように）', f.length === 1 && f[0].why === '同じ番号の人が2人以上いる' && f[0].code === '1234' && !f[0].sid, f);
  }
  {
    const L = load();
    L.answers.kintai_clock_punch = () => Promise.reject(new Error('timeout'));
    L.C.set({ who: Object.assign({}, NM), view: 'who' });
    L.C.punch('in', true); await settle();
    const n = () => L.calls.filter((c) => c.name === 'kintai_clock_punch').length, n0 = n();
    for (let i = 0; i < 6; i++) { await L.C.flush(); await settle(); }
    t('送り直しが打ち切られ続けると3回で休む（止めを呼び込まない・控えは残す）', n() - n0 === 3 && L.q().length === 1, n() - n0);
    SKEW = 10 * 60000 + 1000;
    L.answers.kintai_clock_punch = (a) => Promise.resolve(asData({ ok: true, at: new Date().toISOString(), name: '架空 一郎', kind: a.p_kind }));
    await L.C.flush(); await settle();
    t('10分たつとまた送り、届いたら控えから消える（画面を開いたままでも残り続けない）', n() - n0 === 4 && L.q().length === 0, [n() - n0, L.q()]);
    SKEW = 0;
  }

  {
    const L = load();
    L.answers.kintai_clock_punch = (a) => Promise.resolve({ data: null, error: Object.assign(new Error('x'), { code: a.p_staff_id ? '42883' : 'zz' }) });
    L.answers.kintai_clock_check = () => Promise.resolve(asData({ ok: true, staff: { name: '架空 一郎' } }));
    L.C.set({ who: Object.assign({}, NM), view: 'who' }); L.C.punch('in', true); await settle();
    t('口を消した直後の答え（42883）の時も、照合してから今までの形で送る', names(L).join() === 'punch:sA,check:sA,punch:-', names(L));
    const M = load();
    M.answers.kintai_clock_punch = () => Promise.resolve({ data: null, error: Object.assign(new Error('権限がありません'), { code: '42501' }) });
    M.C.set({ who: Object.assign({}, NM), view: 'who' }); M.C.punch('in', true); await settle();
    t('ほかの失敗（権限 42501）の時は、番号だけの形へ落ちない', names(M).join() === 'punch:sA', names(M));
  }
  {
    /* 0256: 画面は形（英数字4〜6文字）だけを見て、合うかはデータベースに決めさせる */
    const L = load(), st = { id: 'sA', name: '架空 一郎' };
    for (const c of ['0007', '1301', '0229', '123456', 'AB12CD', 'ABCD']) { L.C.pick(st, 'in', c); L.C.check(); await settle(); }
    t('誕生日の形でない番号・6桁・英字まじりも、その場で断らずに照合へ送る', L.calls.filter((c) => c.name === 'kintai_clock_check').map((c) => c.name + ':' + c.args.p_code).join() === ['0007', '1301', '0229', '123456', 'AB12CD', 'ABCD'].map((c) => 'kintai_clock_check:' + c).join(), L.calls);
    const press = (v, ks) => { L.C.pick(st, 'in', ''); ks.forEach((k) => L.C.press(k)); return L.C.code(); };
    t('入れられるのは英数字6文字まで・「消す」は1文字', press('', ['A', '1', 'b', '-', 'B', '2', 'C', '3', '4']) === 'A1B2C3' && press('', ['1', '2', 'clr', '3']) === '13', [L.C.code()]);
    const M = load(); M.answers.kintai_clock_check = () => Promise.reject(new Error('Failed to fetch'));
    M.answers.kintai_clock_punch = () => Promise.reject(new Error('Failed to fetch'));
    M.C.pick(st, 'in', 'AB12CD'); M.C.check(); await settle();
    t('通信が切れた時は、英字まじりでも控えて読み戻せる（読み飛ばさない）', M.q().length === 1 && M.q()[0].code === 'AB12CD' && M.q()[0].sid === 'sA', M.q());
    M.answers.kintai_clock_punch = (a) => Promise.resolve(asData({ ok: true, at: new Date().toISOString(), name: '架空 一郎', kind: a.p_kind }));
    await M.C.flush(); await settle();
    t('… つながったら同じ物で送り、届いたら端末から消える', M.q().length === 0 && M.calls.some((c) => c.name === 'kintai_clock_punch' && c.args.p_code === 'AB12CD' && c.args.p_offline === true), M.calls);
  }
  {
    const L = load();
    L.store.set('kintai_clock_failed', JSON.stringify([{ code: '0405', kind: 'in', id: 'a', at: 1, why: 'x', sid: 'sA' }, { code: '1234', kind: 'out', id: 'b', at: 2, why: 'y' }]));
    L.C.scrub();
    t('前の版の画面が「選んだ人と番号」を一緒に残した分は、起動した時に番号だけ 0000 に替える（番号だけの分は残す・件数は減らさない）', F(L).map((x) => x.id + x.code).join() === 'a0000,b1234', F(L));
  }

  console.log(`\n${pass} 件合格 / ${fail} 件不合格`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 試験が途中で止まりました: ' + (e && e.stack || e)); process.exit(1); });
