/* アプリの使える人（app-access.js・app-access-devices.js）の「読めなかった」「読み直せなかった」の試験（2026-12-03）
   実行: node check/unit/app_access_load_fail_test.js
   対象を差し替える: AAC_JS=/tmp/変異版.js AAD_JS=/tmp/変異版2.js node check/unit/app_access_load_fail_test.js
   守ること:
     7 決まりを読めなかった後は「全部を既定に戻す」「保存する」を押せない。押しても書きに行かず、例外を出さない。
       「変更を取り消す」を押しても例外を出さない
     8 端末の用途の保存が通った後に一覧の読み直しだけ失敗しても「うまくいきませんでした」と言わず、
       「保存しました（一覧は読み直せませんでした）」と出す。手元の行は保存した用途・呼び名にする。
       用途を外した（データベースの行が消えた）後に読み直せなかった時は、次の保存を「先に保存されていました」で断らせない
   画面の部品をそのまま偽の画面（DOM）とデータベースの上で動かす。通信は全部偽物・架空データ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const AAC = fs.readFileSync(process.env.AAC_JS || path.join(ROOT, 'app-access.js'), 'utf8');
const AAD = fs.readFileSync(process.env.AAD_JS || path.join(ROOT, 'app-access-devices.js'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

/* 偽の画面の部品（使う分だけ） */
function node(tag) {
  const n = {
    tagName: String(tag || '').toUpperCase(), children: [], hidden: false, disabled: false, className: '', value: '', type: '', title: '',
    attrs: {}, handlers: {}, _text: '',
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    appendChild(c) { this.children.push(c); return c; },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); },
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    scrollIntoView() {}, closest() { return null; }, querySelector() { return null; }, showModal() {}, close() {},
    click() { (this.handlers.click || []).forEach((fn) => fn({ target: this })); }
  };
  return n;
}
function makeEnv(db) {
  const els = {};
  const byId = (id) => els[id] || (els[id] = node('div'));
  byId('b-reset'); byId('b-save').disabled = true; byId('b-undo').disabled = true;
  const segs = ['all', 'admin', 'office', 'field'].map((f) => { const b = node('button'); b.attrs['data-f'] = f; return b; });
  const errors = [];
  const rpcCalls = [];
  const q = (res) => { const o = { select: () => o, order: () => o, then: (a, b) => Promise.resolve(res).then(a, b) }; return o; };
  const sb = {
    document: { getElementById: byId, createElement: node, querySelectorAll: (s) => (s === '.seg-b' ? segs : []), activeElement: null },
    localStorage: { getItem: () => null, setItem() {} },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ supabase: { device_role: true } }) }),
    console, Promise, JSON, Object, Array, String, Number, Error, setTimeout,
    SUMenu: { clean: () => null },
    SUAppGate: {
      ROLE_LABEL: { admin: '管理者', office: '事務所', field: '現場' },
      APPS: [{ key: 'mihon', nm: '見本のアプリ', ic: '', href: 'mihon.html', def: { office: true, field: false } }], FIXED: [],
      GROUPS: [{ key: 'soumu', nm: '総務', tier: 'office' }, { key: 'shisetsu', nm: '施設', tier: 'field' }],
      grpOk: (g, r) => (g === 'soumu' && r === 'office') || (g === 'shisetsu' && r === 'field'),
      appOfHref: () => null, tileAllowed: () => true,
      effective: () => ({ allow: true, src: 'default' })
    },
    SUAuth: {
      STATUS: { OK: 'ok', SIGNED_OUT: 'out', ERROR: 'error', MFA_VERIFY: 'mv', MFA_ENROLL: 'me' },
      check: () => Promise.resolve({ status: 'ok', role: 'admin', email: 'admin@example.com' }),
      client: () => ({
        from: () => q(db.accounts()),
        rpc: (name, args) => { rpcCalls.push({ name, args }); return Promise.resolve().then(() => db.rpc(name, args)); }
      })
    },
    SUErrors: { note() {} },
    confirm: () => true,
    addEventListener() {}
  };
  sb.window = sb;
  vm.createContext(sb);
  return { sb, els: byId, segs, rpcCalls, errors };
}

process.on('unhandledRejection', (e) => { unhandled.push(String(e && e.message || e)); });
const unhandled = [];

(async () => {
  console.log('\n— 7 決まりを読めなかった後 —');
  for (const [label, rpcAnswer] of [['答えが ok でない', { data: { ok: false } }], ['通信に失敗した', null]]) {
    unhandled.length = 0;
    const env = makeEnv({
      accounts: () => ({ data: [{ email: 'office1@example.com', role: 'office', is_active: true, label: '見本' }], error: null }),
      rpc: (name) => {
        if (name === 'app_access_get') { if (!rpcAnswer) throw new Error('Failed to fetch'); return rpcAnswer; }
        if (name === 'app_access_put') return { data: { ok: false, error: 'conflict' } };
        return { data: null, error: null };
      }
    });
    vm.runInContext(AAC, env.sb);
    await settle();
    t('7a（' + label + '）「全部を既定に戻す」を押せない', env.els('b-reset').disabled === true, env.els('b-reset').disabled);
    t('7b（' + label + '）「保存する」も押せない', env.els('b-save').disabled === true);
    env.els('b-reset').click();
    await settle();
    t('7c（' + label + '）押しても書きに行かない', !env.rpcCalls.some((c) => c.name === 'app_access_put'), env.rpcCalls.map((c) => c.name));
    let threw = null;
    try { env.els('b-undo').click(); } catch (e) { threw = String(e && e.message || e); }
    await settle();
    t('7d（' + label + '）「変更を取り消す」を押しても例外を出さない', threw === null && unhandled.length === 0, [threw, unhandled]);
    t('7e（' + label + '）知らせの帯は読めなかったことを出す', /読み込み直して|通信できませんでした|読めませんでした/.test(env.els('state').textContent + env.els('msg').textContent), [env.els('state').textContent, env.els('msg').textContent]);
  }
  {
    const env = makeEnv({
      accounts: () => ({ data: [], error: null }),
      rpc: (name) => (name === 'app_access_get' ? { data: { ok: true, config: null, updatedAt: null } } : { data: null, error: null })
    });
    vm.runInContext(AAC, env.sb);
    await settle();
    t('7f 読めた時は今までどおり「全部を既定に戻す」を押せる', env.els('b-reset').disabled === false);
  }

  console.log('\n— 8 端末の用途の保存の後の読み直し —');
  {
    const KEY = '0123456789abcdef0123456789abcdef';
    let listN = 0;
    const env = makeEnv({
      accounts: () => ({ data: [], error: null }),
      rpc: (name) => {
        if (name === 'device_role_list') {
          listN++;
          if (listN >= 2) throw new Error('Failed to fetch');   /* 保存の後の読み直しだけ失敗する */
          return { data: { ok: true, rows: [{ key: KEY, role: null, label: '', updatedAt: '2026-12-01T00:00:00Z' }] }, error: null };
        }
        if (name === 'device_role_set') return { data: { ok: true, updatedAt: '2026-12-03T09:00:00Z' }, error: null };
        return { data: null, error: null };
      }
    });
    vm.runInContext(AAD, env.sb);
    await settle();
    const li = env.els('dv-list').children[0];
    const sel = li && li.children[1] && li.children[1].children[0] && li.children[1].children[0].children[0];
    t('8a 前提: 一覧の行と用途の選びがある', !!sel, li && li.textContent);
    sel.value = 'field';
    (sel.handlers.change || []).forEach((fn) => fn({}));
    const li2 = env.els('dv-list').children[0];
    const btn = li2.children[1].children[2];
    btn.click();
    await settle();
    const m = env.els('dv-msg');
    t('8b 「うまくいきませんでした」と言わない', !/うまくいきませんでした/.test(m.textContent), m.textContent);
    t('8c 「保存しました（一覧は読み直せませんでした）」と出す', /保存しました（一覧は読み直せませんでした）/.test(m.textContent), m.textContent);
    const li3 = env.els('dv-list').children[0];
    const sel3 = li3.children[1].children[0].children[0];
    const opts = sel3.children.filter((o) => o.attrs.selected !== undefined || o.selected);
    t('8d 手元の行は保存した用途で描き直す（保存前の値に見せない）', opts.length === 1 && opts[0].value === 'field', sel3.children.map((o) => [o.value, !!o.selected]));
    t('8e 保存のボタンは押せない（未保存の変更が無い）', li3.children[1].children[2].disabled === true);
  }

  {
    const KEY = 'fedcba9876543210fedcba9876543210';
    let listN = 0;
    const env = makeEnv({
      accounts: () => ({ data: [], error: null }),
      rpc: (name, args) => {
        if (name === 'device_role_list') {
          listN++;
          if (listN >= 2) throw new Error('Failed to fetch');
          return { data: { ok: true, rows: [{ key: KEY, role: 'office', label: '', updatedAt: '2026-12-01T00:00:00Z' }] }, error: null };
        }
        if (name === 'device_role_set') {
          /* データベースの決まり（0081）と同じ: 行が無いのに前の時刻が付いていれば食い違い */
          if (args.p_role === null) { env.dbRow = null; return { data: { ok: true, deleted: true }, error: null }; }
          if (env.dbRow === null && args.p_prev !== null) return { data: { ok: false, error: 'conflict' }, error: null };
          return { data: { ok: true, updatedAt: '2026-12-03T10:00:00Z' }, error: null };
        }
        return { data: null, error: null };
      }
    });
    vm.runInContext(AAD, env.sb);
    await settle();
    const pick = (v) => {
      const sel = env.els('dv-list').children[0].children[1].children[0].children[0];
      sel.value = v; (sel.handlers.change || []).forEach((fn) => fn({}));
      env.els('dv-list').children[0].children[1].children[2].click();
    };
    pick('');                                            /* 用途の決まりを外す（行が消える） */
    await settle();
    t('8f 前提: 外す保存は通り、読み直しだけ失敗した', /保存しました（一覧は読み直せませんでした）/.test(env.els('dv-msg').textContent), env.els('dv-msg').textContent);
    pick('field');                                       /* もう一度決める */
    await settle();
    const last = env.rpcCalls.filter((c) => c.name === 'device_role_set').pop();
    t('8g 外した後の次の保存は前の時刻を付けずに送る', last && last.args.p_prev === null, last && last.args);
    t('8h 「ほかの画面で先に保存されていました」と出さない', !/先に保存されていました/.test(env.els('dv-msg').textContent), env.els('dv-msg').textContent);
  }

  console.log(`\n${pass} 件合格／${fail} 件不合格`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 試験が止まりました: ' + (e && e.stack || e)); process.exit(1); });
