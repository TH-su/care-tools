/* 勤務表の読み取りの失敗の種類（2026-12-17 本人指示「報告を見分けられるようにする」）
   su-kv.js（本物）の callShift が返す「通信失敗」に、どの道で失敗したかの印（why）と、決まった形の符号（code）・番号（status）
   だけが付くことを確かめる。error の文字は '通信失敗' のまま（読む側の判定は変えない）。
   実行: node check/unit/shift_fail_kind_test.js
   架空データのみ。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const clone = o => JSON.parse(JSON.stringify(o));

/* ══ 砂場: su-kv.js（本物）＋偽のログイン・データベース（sukv_routed_test.js の makeKv と同じ作り） ══ */
const SUKV_SRC = read('su-kv.js');
const STATUS = { SIGNED_OUT: 'signed_out', DENIED: 'denied', MFA_ENROLL: 'mfa_enroll', MFA_VERIFY: 'mfa_verify', OK: 'ok', ERROR: 'error' };
const SESSION_LS = 'sb-jhbernqawjrzqwrmqrih-auth-token';
const ON = { care_schedule_v2: true, ws_weekly_master_v1: true, wsday: true, shift: true };
const OFF = { care_schedule_v2: true, ws_weekly_master_v1: true, wsday: true, shift: false };
function makeKv(o) {
  o = o || {};
  const ls = new Map();
  const flags = o.flags || ON;
  ls.set('su_backend_flags', JSON.stringify({ supabase: flags }));
  if (o.session !== false) ls.set(SESSION_LS, '{"x":1}');
  const banners = [], rpcs = [], raws = [], checks = [];
  const sb = {
    rpc(name, args) {
      rpcs.push({ name, args: clone(args) });
      if (o.rpcThrows) throw new Error('boom');
      return Promise.resolve(o.rpc ? o.rpc(name, args) : { data: null });
    }
  };
  const body = { children: [], appendChild(el) { this.children.push(el); banners.push(el); } };
  const box = {
    console, JSON, Math, Date, Number, String, Array, Object, Promise, Error,
    localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k), key: () => null, length: 0 },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ supabase: flags }) }),
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    location: { pathname: '/care-tools/shift-app.html' },
    document: {
      body, head: { appendChild() {} }, visibilityState: 'visible', addEventListener() {},
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {}, textContent: '' })
    }
  };
  box.window = box;
  box.SUAuth = {
    STATUS,
    check: () => { checks.push(1); return o.checkThrows ? Promise.reject(new Error('net')) : Promise.resolve({ status: o.status || STATUS.OK, role: o.role || 'office' }); },
    client: () => sb
  };
  vm.createContext(box);
  vm.runInContext(SUKV_SRC, box, { filename: 'su-kv.js' });
  const raw = p => { raws.push(clone(p)); return Promise.resolve({ ok: true }); };
  return { kv: box.SUKv, banners, rpcs, raws, checks, raw };
}

/* SUAuth も supabase も無い砂場。部品の札を入れると、すぐ読めなかった（onerror）ことにする */
function makeKvNoAuth() {
  const ls = new Map();
  ls.set('su_backend_flags', JSON.stringify({ supabase: ON }));
  ls.set(SESSION_LS, '{"x":1}');
  const tags = [];
  const box = {
    console, JSON, Math, Date, Number, String, Array, Object, Promise, Error,
    localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k), key: () => null, length: 0 },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ supabase: ON }) }),
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    location: { pathname: '/care-tools/work-schedule.html' },
    document: {
      body: { appendChild() {} }, visibilityState: 'visible', addEventListener() {},
      getElementsByTagName: () => [],
      head: { appendChild(el) { tags.push(el.src); setTimeout(() => {}, 0); Promise.resolve().then(() => el.onerror && el.onerror()); } },
      createElement: () => ({ style: {}, setAttribute() {}, getAttribute() { return null; }, appendChild() {}, addEventListener() {}, textContent: '' })
    }
  };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(SUKV_SRC, box, { filename: 'su-kv.js' });
  const raw = p => Promise.resolve({ ok: true });
  return { kv: box.SUKv, tags, raw };
}

(async () => {
  console.log('\n— 勤務表の読み取りの失敗の種類（why）—');
  const pull = { action: 'pull', keys: ['staff'] };
  let k, r;

  k = makeKv({ status: STATUS.ERROR });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('ログインの確かめが終わらない（ERROR）＝why auth・データベースへ送らない', r.ok === false && r.error === '通信失敗' && r.why === 'auth' && k.rpcs.length === 0 && k.banners.length === 0, r);

  k = makeKv({ status: STATUS.SIGNED_OUT });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('ログインしていない時は今までどおり login（why を付けない）', r.ok === false && r.error === 'login' && r.why === undefined, r);

  k = makeKv({ rpc: () => ({ error: { message: 'TypeError: Failed to fetch' }, status: 0 }) });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('通信の失敗（1回やり直した後も）＝why net・番号は付けない', r.error === '通信失敗' && r.why === 'net' && r.status === undefined && r.code === undefined && k.rpcs.length === 2, { r, n: k.rpcs.length });

  k = makeKv({ rpc: () => ({ error: { code: 'PGRST303', message: 'JWT expired' }, status: 401 }) });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('ログインの証明の断り（PGRST303・401）＝why jwt・符号と番号を付ける・やり直さない', r.error === '通信失敗' && r.why === 'jwt' && r.code === 'PGRST303' && r.status === 401 && k.rpcs.length === 1, r);

  k = makeKv({ rpc: () => ({ error: { code: '57014', message: 'canceling statement due to statement timeout' }, status: 500 }) });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('そのほかのデータベースの失敗＝why rpc・符号と番号を付ける・文は入れない', r.why === 'rpc' && r.code === '57014' && r.status === 500 && !JSON.stringify(r).includes('statement'), r);

  k = makeKv({ rpc: () => ({ error: { code: 'abc 甲乙', message: 'x' }, status: 99999 }) });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('形の違う符号・番号は入れない', r.why === 'rpc' && r.code === undefined && r.status === undefined, r);

  k = makeKv({ rpc: () => ({ data: null, status: 200 }) });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('応答の中身が空＝why empty', r.error === '通信失敗' && r.why === 'empty' && r.status === 200, r);

  k = makeKv({ rpcThrows: true });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('部品の中の例外＝why throw', r.ok === false && r.error === '通信失敗' && r.why === 'throw', r);

  k = makeKv({ checkThrows: true });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('ログインの確かめ自体が例外＝why throw', r.error === '通信失敗' && r.why === 'throw', r);

  k = makeKv({ rpc: () => ({ error: { code: '42501', message: 'not allowed' }, status: 403 }) });
  r = await k.kv.callShift(clone(pull), k.raw);
  t('断り（42501）は今までどおり forbidden だけ（why を付けない）', JSON.stringify(r) === JSON.stringify({ ok: false, error: 'forbidden' }), r);

  k = makeKv({ rpc: () => ({ data: { ok: true, revs: { staff: 3 } } }) });
  r = await k.kv.callShift({ action: 'head', keys: ['staff'] }, k.raw);
  t('成功は今までどおり（印を足さない）', JSON.stringify(r) === JSON.stringify({ ok: true, revs: { staff: 3 } }), r);

  k = makeKv({ rpc: () => ({ error: { message: 'Load failed' } }) });
  r = await k.kv.callShift({ action: 'head', keys: ['staff'] }, k.raw);
  t('版の確かめ（head）の失敗にも同じ印が付く', r.ok === false && r.error === '通信失敗' && r.why === 'net', r);

  /* ログインの部品が読めない（反証レビュー 2026-12-17）: 部品の中の例外（throw）と分けて load にする */
  k = makeKvNoAuth();
  r = await k.kv.callShift(clone(pull), k.raw);
  t('ログインの部品が読めない＝why load（例外の throw と分ける）', r.ok === false && r.error === '通信失敗' && r.why === 'load' && k.tags.length >= 1, r);

  console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
