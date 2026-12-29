/* Google のアカウントを持たない現場の職員を、招待の QR と端末の登録だけで入れる形の試験（2026-12-12 本人指示・決まりは .claude/rules/login.md）
   架空のデータだけを使う。
   1. 代わりの住所（accounts-noemail.js）: 形は f-＋乱数12文字@noemail.invalid・予約済みの .invalid だけ・毎回違う・データベースの形の確かめ（0001）と
      画面のメールの形の確かめを通る・作れない端末では null・画面の文字は札に置き換える
   2. 使える人を追加（accounts.js）: 印を付けると役割は現場・メールの欄を隠す・送るのは代わりの住所と現場だけ・重なったら作り直す・
      印なしでこの形の住所を打っても断る・一覧に住所を出さず札を出す・役割は現場だけ（事務所・管理者は選べず、選ばれても送らない）
   3. 端末登録の QR の欄・記録（accounts-enroll.js・accounts-history.js）も住所を札に置き換える
   4. ログイン: 現場のログイン（招待で入った人も）には「2段階認証を登録する」を出さない・招待の案内の紙の文
   5. ファイルの決まり: 読み込みの順番・公開の許可・決まりの文書・端末に残さない
   実行: node check/unit/login_noemail_test.js
   ★出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let ok = 0, ng = 0;
const say = (m) => process.stdout.write(m + '\n');
function group(n) { say('\n— ' + n + ' —'); }
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 40); i++) await tick(); }

const DB_SHAPE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;   // care-backend 0001 の allowed_accounts の確かめと同じ形
const FAKE = 'f-abcdefghjkmn@noemail.invalid';  // 架空の代わりの住所

function loadNoEmail(cryptoObj) {
  const ctx = { window: {}, Uint8Array };
  if (cryptoObj !== undefined) ctx.crypto = cryptoObj;
  vm.createContext(ctx);
  vm.runInContext(read('accounts-noemail.js'), ctx);
  return ctx.window.SUNoEmail;
}
const webCrypto = { getRandomValues: (a) => nodeCrypto.randomFillSync(a) };

/* 画面のまね */
function mkEl(id, tag) {
  const e = {
    id, tag: tag || '', hidden: false, textContent: '', className: '', value: '', disabled: false, type: '', checked: false, selected: false,
    children: [], attrs: {}, listeners: {},
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...c) { this.children = c; }, addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); },
    fire(k) { (this.listeners[k] || []).forEach((f) => f.call(this, {})); },
    dispatchEvent(ev) { this.fire(ev.type); return true; },
    querySelector(q) {
      const m = /^option\[value="?([^"\]]*)"?\]$/.exec(q);
      if (!m) return null;
      return this.children.find((c) => c.tag === 'option' && c.value === m[1]) || null;
    },
    focus() {}, scrollIntoView() {}, click() { this.fire('click'); },
  };
  return e;
}
function textOf(e) { return (e.textContent || '') + (e.children || []).map(textOf).join(''); }
function allEls(e, out) { out = out || []; out.push(e); (e.children || []).forEach((c) => allEls(c, out)); return out; }

const ACC_IDS = ['b-add', 'count-off', 'count-on', 'en-acct', 'f-email', 'f-email-box', 'f-label', 'f-noemail', 'f-noemail-hint', 'f-role',
  'gate-why', 'list-off', 'list-on', 'mfa-self-box', 'msg', 'sec-mfa-self', 'sec-off', 'v-admin', 'v-gate', 'v-loading'];

function runAccounts(rows, opts) {
  opts = opts || {};
  const els = {};
  ACC_IDS.forEach((i) => { els[i] = mkEl(i); });
  els['f-noemail-hint'].hidden = true;
  els['en-qr'] = mkEl('en-qr'); els['en-qr'].hidden = !opts.qrShown;
  if (opts.restoredCheck) els['f-noemail'].checked = true;
  els['f-role'].value = 'field';
  ['field', 'office', 'admin'].forEach((k) => { const o = mkEl('', 'option'); o.value = k; els['f-role'].children.push(o); });
  const inserts = [], updates = [];
  let dupLeft = opts.dup || 0;
  const table = rows.slice();
  function query(result) {
    const q = { order() { return q; }, eq() { return q; }, select() { return q; }, then(res, rej) { return Promise.resolve(result()).then(res, rej); } };
    return q;
  }
  const client = {
    from: () => ({
      select: () => query(() => ({ data: table.slice(), error: null })),
      insert: (row) => {
        inserts.push(row);
        return { select: async () => {
          if (dupLeft > 0) { dupLeft--; return { data: null, error: { code: '23505', message: 'duplicate' } }; }
          table.push(Object.assign({ is_active: true, allow_password: false }, row));
          return { data: [{ email: row.email }], error: null };
        } };
      },
      update: (row) => { updates.push(row); return query(() => ({ data: [{ email: 'x' }], error: null })); },
    }),
  };
  const win = {
    SUDialog: { confirm: async () => true, alert: async () => {} },
    SUAccountsEnroll: { refresh: async () => {
      // 候補を作り直したことにする（足した人を option に入れる）
      const sel = els['en-acct'];
      sel.children = table.map((a) => { const o = mkEl('', 'option'); o.value = a.email; return o; });
    } },
  };
  if (!opts.noPart) win.SUNoEmail = loadNoEmail(webCrypto);
  const ctx = {
    window: win, Promise, Object, Array, String, Number, JSON, Math, Date, Event: function (type) { this.type = type; },
    document: { getElementById: (i) => els[i] || null, createElement: (tag) => mkEl('', tag) },
    SUAuth: {
      ROLE_LABEL: { field: '現場', office: '事務所', admin: '管理者' },
      STATUS: { OK: 'ok', SIGNED_OUT: 'signed_out', ERROR: 'error', MFA_VERIFY: 'mfa_verify', MFA_ENROLL: 'mfa_enroll' },
      check: async () => ({ status: 'ok', role: 'admin', email: 'admin-a@example.invalid' }),
      client: () => client,
    },
  };
  Object.assign(ctx, win);   // スクリプトの中の window.X と裸の X を同じものにする
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('accounts.js'), ctx);
  return { els, inserts, updates, table, ctx };
}

(async function () {
  group('1. 代わりの住所');
  {
    const NE = loadNoEmail(webCrypto);
    const seen = new Set();
    let allShape = true, allDb = true, allPage = true;
    const PAGE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;   // accounts.js の EMAIL_RE と同じ
    for (let i = 0; i < 300; i++) {
      const e = NE.make();
      seen.add(e);
      if (!/^f-[a-hjkmnp-z2-9]{12}@noemail\.invalid$/.test(e)) allShape = false;
      if (!DB_SHAPE.test(e) || e !== e.toLowerCase() || e.length > 254) allDb = false;
      if (!PAGE.test(e)) allPage = false;
    }
    t('形は f-＋乱数12文字（i・l・o・0・1 を使わない）@noemail.invalid', allShape);
    t('予約済みの .invalid で終わる（Google アカウントを作れない住所）', NE.DOMAIN === 'noemail.invalid' && /\.invalid$/.test(NE.make()));
    t('毎回違う（300回で重なりなし）', seen.size === 300, seen.size);
    t('データベースの形の確かめ（0001）を通る', allDb);
    t('画面のメールの形の確かめ（EMAIL_RE）と同じ形を通る', allPage);
    t('accounts.js の EMAIL_RE はこの試験の形と同じ', read('accounts.js').includes("var EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$/;"));
    t('見分け: 作った形だけを Google なしとみる（大文字でも）', NE.is(FAKE) && NE.is(FAKE.toUpperCase()) && !NE.is('someone@example.invalid')
      && !NE.is('x@noemail.invalid') && !NE.is(null) && !NE.is(123));
    t('画面の文字: Google なしは札と見分けの印（f- の後ろ12文字）・ほかはそのまま・空は空', NE.show(FAKE) === 'Google なし（招待の QR で入る）・見分け abcdefghjkmn' && NE.mark(FAKE) === 'abcdefghjkmn' && NE.mark('a@example.invalid') === ''
      && NE.show('a@example.invalid') === 'a@example.invalid' && NE.show(null) === '');
    t('乱数を作れない端末では null（決まった住所を作らない）', loadNoEmail(undefined).make() === null);
    const src = read('accounts-noemail.js');
    t('Math.random を使わない（暗号の乱数だけ）', !/Math\.random/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
    t('端末に何も残さない', !/localStorage|sessionStorage|indexedDB|document\.cookie/.test(src));
  }

  group('2. 使える人を追加');
  {
    const base = [
      { email: 'admin-a@example.invalid', role: 'admin', is_active: true, allow_password: false, label: '管理者A', tenant_id: 't1' },
      { email: FAKE, role: 'field', is_active: true, allow_password: false, label: '職員B', tenant_id: 't1' },
      { email: 'staff-c@example.invalid', role: 'field', is_active: true, allow_password: false, label: '職員C', tenant_id: 't1' },
    ];
    let r = runAccounts(base);
    await settle();
    const on = r.els['list-on'];
    const rowB = on.children.find((li) => textOf(li).includes('職員B'));
    const rowC = on.children.find((li) => textOf(li).includes('職員C'));
    t('一覧: Google なしの行は住所を出さず札を出す', rowB && !textOf(rowB).includes('noemail') && textOf(rowB).includes('Google なし（招待の QR で入る）'), rowB && textOf(rowB));
    t('一覧: 画面のどこにも代わりの住所の文字が出ない', !allEls(on).some((e) => /noemail\.invalid/.test(e.textContent || '') || /noemail\.invalid/.test(JSON.stringify(e.attrs))));
    const selB = allEls(rowB).find((e) => e.tag === 'select');
    const selC = allEls(rowC).find((e) => e.tag === 'select');
    t('一覧: Google なしの行は事務所・管理者を選べない（現場だけ）', selB.querySelector('option[value=office]').disabled && selB.querySelector('option[value=admin]').disabled && !selB.querySelector('option[value=field]').disabled);
    t('一覧: ふつうの現場の行は今までどおり選べる', !selC.querySelector('option[value=office]').disabled && !selC.querySelector('option[value=admin]').disabled);
    selB.value = 'office'; selB.fire('change'); await settle();
    t('役割の変更: Google なしの行を事務所にしようとしても送らず、現場に戻して断る', r.updates.length === 0 && selB.value === 'field' && /現場」のままです/.test(r.els.msg.textContent), [r.updates, r.els.msg.textContent]);

    // 印を付けて追加
    r = runAccounts(base);
    await settle();
    r.els['f-noemail'].checked = true; r.els['f-noemail'].fire('change');
    t('印を付けると: メールの欄を隠し、役割は現場に決めて変えさせない・説明を出す', r.els['f-email-box'].hidden && r.els['f-role'].value === 'field' && r.els['f-role'].disabled && !r.els['f-noemail-hint'].hidden);
    r.els['f-role'].value = 'admin';   // 万一、役割が変わっていても現場で送る
    r.els['f-label'].value = '職員D';
    r.els['b-add'].click(); await settle();
    const ins = r.inserts[0] || {};
    t('追加: 送るのは代わりの住所と現場だけ', r.inserts.length === 1 && /^f-[a-z0-9]{12}@noemail\.invalid$/.test(ins.email) && ins.role === 'field' && ins.label === '職員D' && ins.tenant_id === 't1', ins);
    t('追加: 送る行に許可の印（パスワード可など）を足さない', Object.keys(ins).sort().join(',') === 'email,label,role,tenant_id', Object.keys(ins));
    t('追加の後: 知らせに住所を出さず、招待の QR へ案内する', !/noemail/.test(r.els.msg.textContent) && /招待の QR/.test(r.els.msg.textContent) && r.els.msg.className.includes('ok'), r.els.msg.textContent);
    t('追加の後: 印を外し、欄を元に戻す', !r.els['f-noemail'].checked && !r.els['f-email-box'].hidden && !r.els['f-role'].disabled && r.els['f-noemail-hint'].hidden);
    t('追加の後: 端末登録の QR の欄で足した人を選んでおく（QR は出さない）', r.els['en-acct'].value === ins.email);

    // 重なった時は作り直す
    r = runAccounts(base, { dup: 1 });
    await settle();
    r.els['f-noemail'].checked = true; r.els['f-noemail'].fire('change');
    r.els['f-label'].value = '職員E';
    r.els['b-add'].click(); await settle();
    t('重なった時（一意の断り）は別の住所で作り直す', r.inserts.length === 2 && r.inserts[0].email !== r.inserts[1].email && /追加しました/.test(r.els.msg.textContent), r.inserts.map((x) => x.email));
    r = runAccounts(base, { dup: 5 });
    await settle();
    r.els['f-noemail'].checked = true; r.els['f-noemail'].fire('change');
    r.els['f-label'].value = '職員E';
    r.els['b-add'].click(); await settle();
    t('作り直しは3回まで（それでも重なれば断る）', r.inserts.length === 3 && !/追加しました/.test(r.els.msg.textContent), r.inserts.length);

    // 印なしでこの形の住所を打つ
    r = runAccounts(base);
    await settle();
    r.els['f-email'].value = 'F-ABCDEFGHJKMP@noemail.invalid';
    r.els['f-label'].value = '職員F';
    r.els['b-add'].click(); await settle();
    t('印なしで代わりの住所の形を打っても追加しない', r.inserts.length === 0 && /印を付けて/.test(r.els.msg.textContent), r.els.msg.textContent);

    // 別の人の QR を出している間は選び直さない
    r = runAccounts(base, { qrShown: true });
    await settle();
    r.els['en-acct'].value = 'staff-c@example.invalid';
    r.els['f-noemail'].checked = true; r.els['f-noemail'].fire('change');
    r.els['f-label'].value = '職員H';
    r.els['b-add'].click(); await settle();
    t('別の人の QR を出している間は、足した人を自動で選ばない', r.inserts.length === 1 && r.els['en-acct'].value === 'staff-c@example.invalid', r.els['en-acct'].value);

    // 同じ名前の Google なしの行がある時は窓で知らせる
    r = runAccounts(base);
    let asked = '';
    r.ctx.SUDialog.confirm = async (q) => { asked = q; return true; };
    await settle();
    r.els['f-noemail'].checked = true; r.els['f-noemail'].fire('change');
    r.els['f-label'].value = '職員B';
    r.els['b-add'].click(); await settle();
    t('同じ名前（メモ）の Google なしの人がいる時は、追加の窓で先に知らせる', /同じ名前（メモ）の「Google なし」の人がすでにいます/.test(asked), asked);

    // ブラウザが印の状態だけを戻した時
    r = runAccounts(base, { restoredCheck: true });
    await settle();
    t('起動時に印が付いていれば、見た目（メールの欄・役割）も合わせる', r.els['f-email-box'].hidden && r.els['f-role'].disabled && r.els['f-role'].value === 'field');

    // 再開の窓
    const off = base.map((a) => a.label === '職員B' ? Object.assign({}, a, { is_active: false }) : a);
    r = runAccounts(off);
    asked = '';
    r.ctx.SUDialog.confirm = async (q) => { asked = q; return false; };
    await settle();
    const rowOff = r.els['list-off'].children.find((li) => textOf(li).includes('職員B'));
    allEls(rowOff).find((e) => e.tag === 'button').click(); await settle();
    t('Google なしの人の再開の窓は、招待の QR を出し直すと書く', /招待の QR を出し直して/.test(asked), asked);

    // ふつうの追加は今までどおり
    r = runAccounts(base);
    await settle();
    r.els['f-email'].value = 'staff-g@example.invalid'; r.els['f-role'].value = 'office'; r.els['f-label'].value = '職員G';
    r.els['b-add'].click(); await settle();
    t('印なしの追加は今までどおり（打ったメール・選んだ役割）', r.inserts.length === 1 && r.inserts[0].email === 'staff-g@example.invalid' && r.inserts[0].role === 'office');

    // 名前が無いと断る
    r = runAccounts(base);
    await settle();
    r.els['f-noemail'].checked = true; r.els['f-noemail'].fire('change');
    r.els['b-add'].click(); await settle();
    t('印を付けても名前（メモ）が無ければ断る', r.inserts.length === 0 && /名前（メモ）/.test(r.els.msg.textContent));

    // 部品が読めない時
    r = runAccounts(base, { noPart: true });
    await settle();
    t('部品が読めない時は印を選ばせない', r.els['f-noemail'].disabled === true);
  }

  group('3. 端末登録の QR の欄・記録');
  {
    const en = read('accounts-enroll.js');
    t('QR の欄: 一覧・登録した端末・取り消しの窓で住所を札に置き換える（mail）',
      /function mail\(e\) \{ return window\.SUNoEmail \? window\.SUNoEmail\.show\(e\)/.test(en)
      && (en.match(/mail\(r\.email\)/g) || []).length >= 4, (en.match(/mail\(r\.email\)/g) || []).length);
    t('QR の欄: Google なしの人の端末を取り消す窓は、Google で入る道を書かない', /Google のアカウントが無い人なので、Google では入れません/.test(en));
    t('QR の欄: 住所をそのまま画面の文字に入れる所が残っていない',
      !/el\('div', 'em', r\.email\)/.test(en) && !/' ・ ' \+ r\.email\)/.test(en) && !/\(r\.label \|\| r\.email\)/.test(en));
    // 記録の who を動かす
    const hs = read('accounts-history.js');
    const h = hs.indexOf('function who(');
    let i = hs.indexOf('{', h), d = 0;
    for (; i < hs.length; i++) { if (hs[i] === '{') d++; else if (hs[i] === '}') { d--; if (d === 0) break; } }
    const ctx = { window: { SUNoEmail: loadNoEmail(webCrypto) } };
    vm.createContext(ctx);
    vm.runInContext('who = ' + hs.slice(h, i + 1), ctx);
    t('記録: Google なしの人は札で出す', ctx.who('職員B', FAKE) === '職員B（Google なし（招待の QR で入る）・見分け abcdefghjkmn）' && !/noemail/.test(ctx.who('', FAKE)));
    t('記録: ふつうの人は今までどおり', ctx.who('職員C', 'staff-c@example.invalid') === '職員C（staff-c@example.invalid）');
  }

  group('3b. アプリの使える人');
  {
    const aa = read('app-access.js');
    t('アプリの使える人: 行の名前・列の見出し・読み上げの名前で住所を札にする', /function mail\(e\) \{ return window\.SUNoEmail \? window\.SUNoEmail\.show\(e\)/.test(aa)
      && /el\('span', 'em', mail\(a\.email\)/.test(aa) && (aa.match(/\.label \|\| mail\((a|person|ups\[i\])\.email\)/g) || []).length >= 4 && !/\.label \|\| (a|person)\.email/.test(aa));
    const ah2 = read('app-access.html');
    t('アプリの使える人: 部品を本体より前に読む', ah2.indexOf('<script src="accounts-noemail.js') > 0 && ah2.indexOf('<script src="accounts-noemail.js') < ah2.indexOf('<script src="app-access.js'));
  }

  group('4. ログイン');
  {
    {
      const L = read('login.js');
      const cut = (name) => { const h = L.indexOf('function ' + name + '('); let i = L.indexOf('{', h), d = 0; for (; i < L.length; i++) { if (L[i] === '{') d++; else if (L[i] === '}') { d--; if (d === 0) break; } } return L.slice(h, i + 1); };
      const mk = (f) => ({ textContent: '', className: '', getAttribute: () => f });
      const emailEl = mk('email');
      const note = { hidden: true };
      const c = { $: (id) => (id === 'denied-noemail' ? note : { querySelectorAll: () => [emailEl] }), howText: () => '' };
      vm.createContext(c);
      vm.runInContext(cut('noMail') + '\n' + cut('fill'), c);
      c.fill('denied', { email: FAKE });
      t('ログインの画面: 住所を出さず「Google なし」と出し、断りの画面に招待の QR の案内を出す', emailEl.textContent === 'Google なし（招待の QR で入った人）' && note.hidden === false, [emailEl.textContent, note.hidden]);
      c.fill('denied', { email: 'staff-c@example.invalid' });
      t('ログインの画面: ふつうのアカウントは今までどおり（案内は隠す）', emailEl.textContent === 'staff-c@example.invalid' && note.hidden === true);
      t('ログインの画面: 判定の形は部品と同じ', L.includes('/^f-[a-z0-9]{12}@noemail\\.invalid$/') && read('accounts-noemail.js').includes('/^f-[a-z0-9]{12}@noemail\\.invalid$/'));
      t('ログインの画面: 断りの画面の案内は初め隠す', /<p class="msg warn" id="denied-noemail" hidden>/.test(read('login.html')));
    }
    const LOGIN = read('login.js');
    const h = LOGIN.indexOf('function officeMfa(');
    let i = LOGIN.indexOf('{', h), d = 0;
    for (; i < LOGIN.length; i++) { if (LOGIN[i] === '{') d++; else if (LOGIN[i] === '}') { d--; if (d === 0) break; } }
    const els = { 'ok-mfa': { hidden: true, textContent: '', dataset: {} }, 'b-ok-mfa': { hidden: true, textContent: '', dataset: {} } };
    let listed = 0;
    const sb = { $: (id) => els[id], SUAuth: { client: () => ({ auth: { mfa: { listFactors: async () => { listed++; return { data: { totp: [] } }; } } } }) } };
    vm.createContext(sb);
    vm.runInContext('var okGen = 0; var current = null;\nofficeMfa = async ' + LOGIN.slice(h, i + 1), sb);
    const st = { status: 'ok', role: 'field', aal: 'aal1', email: FAKE };
    vm.runInContext('current = __st', Object.assign(sb, { __st: st }));
    await sb.officeMfa(st);
    t('招待で入った現場のログインには「2段階認証を登録する」を出さない', els['ok-mfa'].hidden === true, els);

    const html = read('login.html');
    const sheet = (/<section id="invite-sheet"[\s\S]*?<\/section>/.exec(html) || [''])[0];
    t('招待の案内の紙: メールの欄は「現場の方は無くてよい」', /Google のメールアドレス（現場の方は無くてよい）/.test(sheet));
    t('招待の案内の紙: 現場の方は Google を飛ばして招待の QR を読む手順がある', /4\. 現場の方（Google のアカウントが無くても使えます）/.test(sheet) && /招待の QR/.test(sheet) && /登録の番号/.test(sheet));
    t('ログインの画面: 招待の8文字の案内（Google のアカウントが無くても）は今までどおり', /Google のアカウントが無くても、このスマホで初めてのログインと端末の登録まで済みます/.test(html));
  }

  group('5. ファイルの決まり');
  {
    const ah = read('accounts.html');
    const pos = (s) => ah.indexOf('<script src="' + s);
    t('読み込みの順番: 代わりの住所の部品は QR の欄・記録・本体より前',
      pos('accounts-noemail.js?v=') > 0 && pos('accounts-noemail.js?v=') < pos('accounts-enroll.js?v=') && pos('accounts-noemail.js?v=') < pos('accounts-history.js?v=') && pos('accounts-noemail.js?v=') < pos('accounts.js?v='));
    t('使える人を追加に「Google のアカウントが無い」の印と説明（初めは隠す）',
      /<input id="f-noemail" type="checkbox">/.test(ah) && /<span class="hint" id="f-noemail-hint" hidden>/.test(ah) && /<div class="fld" id="f-email-box">/.test(ah));
    t('印の押す所は 44px 以上（su-enroll.css・部品の接頭辞つき）', /\.en-chk \{[^}]*min-height: 44px/.test(read('su-enroll.css')) && /class="en-chk"/.test(ah));
    const gi = read('.gitignore');
    t('公開の許可: 部品と決まりの文書', /^!\/accounts-noemail\.js$/m.test(gi) && /^!\/\.claude\/rules\/login\.md$/m.test(gi));
    const rule = read('.claude/rules/login.md');
    t('決まりの文書: paths に画面と部品と試験', /- "login\*"/.test(rule) && /- "accounts-noemail\.js"/.test(rule) && /check\/unit\/login_noemail_test\.js/.test(rule));
    t('決まりの文書: .invalid だけ・現場だけ・2段階認証の要る画面は使えない', /\.invalid/.test(rule) && /現場」だけ/.test(rule) && /2段階認証の要る画面/.test(rule));
    t('CLAUDE.md の索引に決まりの文書', /`\.claude\/rules\/login\.md`/.test(read('CLAUDE.md')));
    t('使い方の「使える人の管理」に Google なしの足し方', /Google のアカウントが無い現場の職員も「Google のアカウントが無い」に印を付けて足せ、招待の QR で本人のスマホから入ってもらいます。/.test(read('help.html')));
    const acc = read('accounts.js');
    t('accounts.js: console を足さない・端末に残さない', !/console\./.test(acc) && !/localStorage|sessionStorage/.test(acc));
  }

  say('\n' + ok + ' 件 合格 / ' + ng + ' 件 不合格');
  process.exit(ng ? 1 : 0);
})().catch((e) => { say('試験が止まりました: ' + (e && e.stack || e)); process.exit(1); });
