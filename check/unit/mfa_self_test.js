/* 自分の2段階認証の手段（su-mfa-self.js）の試験（2026-12-08 本人指示・ログインの画面と使える人の管理）。架空のデータだけを使う。
   1. 決まり（純関数）: 確かめ済みだけを数える・外せるのは2つ以上・1つなら予備を勧める・上限10・名前が重ならない
   2. 一覧と外す: 1つの時は外すボタンを出さない・2つの時は窓の後に読み直してから外す・最後の1つは外さない・キャンセルなら送らない
      認証アプリをなくした時／パスキーをなくした時のどちらも、残った方で外せる
   3. 予備の登録: 途中の登録を片付けてから登録・6桁でない時は送らない・確かめ終えたら QR と文字を消す・やめたら登録を片付ける
   4. 6桁を入れる画面の選択（fillPick）: 1つなら欄を出さない・2つ以上なら選ばせる
   5. ログインの画面（login.js）: 選んだ認証アプリで確かめる・「2段階認証の手段」は2段階認証を済ませた管理者だけ
   6. ファイルの決まり: 読み込みの順番・版・公開の許可・端末に残さない・HTML を文字列で組まない
   実行: node check/unit/mfa_self_test.js
   ★出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = read('su-mfa-self.js');
const LOGIN = read('login.js');
let ok = 0, ng = 0;
const say = (m) => process.stdout.write(m + '\n');
function group(n) { say('\n— ' + n + ' —'); }
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 40); i++) await tick(); }

function mkEl(tag) {
  const e = {
    tag: tag || '', id: '', hidden: false, textContent: '', className: '', value: '', disabled: false, type: '', src: '',
    children: [], attrs: {}, listeners: {},
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; if (k === 'src') this.src = ''; },
    appendChild(c) { this.children.push(c); return c; }, replaceChildren(...c) { this.children = c; },
    addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); },
    focus() {}, select() {}, click() { (this.listeners.click || []).forEach((f) => f({})); },
  };
  return e;
}
function all(e, out) { out = out || []; out.push(e); (e.children || []).forEach((c) => all(c, out)); return out; }
function textOf(e) { return all(e).filter((x) => !x.hidden || x === e).map((x) => x.textContent || '').join(''); }
function visibleButtons(e) {
  const out = [];
  (function walk(x, hid) { const h = hid || x.hidden; if (x.tag === 'button' && !h) out.push(x); (x.children || []).forEach((c) => walk(c, h)); })(e, false);
  return out;
}
const byId = (root, id) => all(root).filter((x) => x.id === id)[0];

/* 架空の Supabase の client（2段階認証の部分だけ） */
function mkClient(opt) {
  opt = opt || {};
  const calls = [];
  const st = { factors: (opt.factors || []).slice(), seq: 0 };
  const client = {
    calls, st,
    auth: {
      refreshSession: async () => { calls.push(['refresh']); return {}; },
      mfa: {
        listFactors: async () => {
          calls.push(['list']);
          if (opt.listError) return { data: null, error: { message: 'x' } };
          if (opt.afterFirstList && calls.filter((c) => c[0] === 'list').length > 1) st.factors = opt.afterFirstList.slice();
          const a = st.factors.slice();
          return { data: { all: a, totp: a.filter((f) => f.factor_type === 'totp' && f.status === 'verified'), webauthn: a.filter((f) => f.factor_type === 'webauthn' && f.status === 'verified'), phone: [] }, error: null };
        },
        unenroll: async ({ factorId }) => { calls.push(['unenroll', factorId]); st.factors = st.factors.filter((f) => f.id !== factorId); return { data: {}, error: null }; },
        enroll: async (p) => {
          calls.push(['enroll', p]);
          if (st.factors.some((f) => f.friendly_name === p.friendlyName)) return { data: null, error: { message: 'A factor with the friendly name already exists' } };
          const id = 'new' + (++st.seq);
          st.factors.push({ id, factor_type: 'totp', status: 'unverified', friendly_name: p.friendlyName });
          return { data: { id, totp: { qr_code: 'data:image/svg+xml;utf-8,QR', secret: 'SECRET' } }, error: null };
        },
        challengeAndVerify: async (p) => {
          calls.push(['verify', p]);
          if (p.code !== '123456') return { data: null, error: { code: 'mfa_verification_failed', message: 'Invalid TOTP code entered' } };
          st.factors.forEach((f) => { if (f.id === p.factorId) f.status = 'verified'; });
          return { data: {}, error: null };
        },
      },
    },
  };
  return client;
}
function loadMod(confirmAnswer) {
  const asked = [];
  const sb = {
    document: { createElement: (tag) => mkEl(tag) },
    window: { confirm: (m) => { asked.push(m); return confirmAnswer !== false; } },
    Date, String, Array, Object, Promise, isNaN,
  };
  sb.window.window = sb.window;
  vm.createContext(sb);
  vm.runInContext(SRC, sb);
  return { M: sb.window.SUMfaSelf, asked, sb };
}
const F = (id, type, status, name, at) => ({ id, factor_type: type || 'totp', status: status || 'verified', friendly_name: name == null ? '' : name, created_at: at || '2026-12-01T09:00:00Z' });

(async function main() {
  group('1. 決まり（純関数）');
  {
    const { M } = loadMod();
    const p0 = M.plan({ all: [] });
    t('0件: 外せない・足せない（まず登録の画面で登録）', !p0.canRemove && !p0.canAdd && !p0.needBackup);
    const p1 = M.plan({ all: [F('a'), F('u', 'totp', 'unverified')] });
    t('1件（未確認は数えない）: 外せない・予備を勧める・足せる', p1.verified.length === 1 && !p1.canRemove && p1.needBackup && p1.canAdd);
    const p2 = M.plan({ all: [F('a'), F('b', 'webauthn')] });
    t('認証アプリとパスキーの2件: 一覧は2件・外せない・予備の認証アプリを勧める', p2.verified.length === 2 && !p2.canRemove && p2.needBackup);
    const p3 = M.plan({ all: [F('a'), F('b')] });
    t('認証アプリ2件: どちらも外せる', M.removable(p3, F('a')) && M.removable(p3, F('b')));
    const ten = []; for (let i = 0; i < 10; i++) ten.push(F('f' + i));
    t('10件（上限）: もう足せない', M.plan({ all: ten }).canAdd === false);
    t('電話の手段は数えない（使っていない）', M.plan({ all: [F('a'), F('p', 'phone')] }).verified.length === 1);
    const now = new Date(2026, 11, 8, 9, 5);
    t('名前は「認証アプリ 年-月-日 時:分」', M.nameFor(now, []) === '認証アプリ 2026-12-08 09:05', M.nameFor(now, []));
    t('同じ名前がある時は (2) を足す', M.nameFor(now, [F('a', 'totp', 'verified', '認証アプリ 2026-12-08 09:05')]) === '認証アプリ 2026-12-08 09:05 (2)');
    t('(2) もある時は (3)', M.nameFor(now, [F('a', 'totp', 'verified', '認証アプリ 2026-12-08 09:05'), F('b', 'totp', 'verified', '認証アプリ 2026-12-08 09:05 (2)')]) === '認証アプリ 2026-12-08 09:05 (3)');
    t('前からの名前（care-tools 日付）は読める名前に直す', M.labelOf(F('a', 'totp', 'verified', 'care-tools 2026-10-01')) === '認証アプリ（2026-10-01 に登録）');
    t('名前の無いパスキーは「パスキー（日付 に登録）」', /^パスキー（\d{4}-\d{2}-\d{2} に登録）$/.test(M.labelOf(F('w', 'webauthn', 'verified', ''))), M.labelOf(F('w', 'webauthn', 'verified', '')));
  }

  group('2. 一覧と外す（手元の方の6桁で確かめ直してから外す）');
  const rmBtns = (box) => visibleButtons(box).filter((b) => b.textContent === 'なくしたので外す');
  {
    const { M } = loadMod();
    const c = mkClient({ factors: [F('a', 'totp', 'verified', 'care-tools 2026-10-01')] });
    const box = mkEl('div');
    await M.mount(box, c).reload();
    t('1件: 「予備がありません」を出す', /予備がありません/.test(textOf(box)));
    t('1件: 「なくしたので外す」を出さない', rmBtns(box).length === 0);
    t('1件: 「予備の認証アプリを登録する」を出す', visibleButtons(box).some((b) => b.textContent === '予備の認証アプリを登録する'));
  }
  for (const lost of [['予備の方をなくした', 'b', 'a'], ['前からの方をなくした', 'a', 'b']]) {
    const { M } = loadMod();
    const c = mkClient({ factors: [F('a', 'totp', 'verified', '認証アプリ 2026-12-01 10:00'), F('b', 'totp', 'verified', '認証アプリ 2026-12-08 09:05')] });
    const box = mkEl('div');
    await M.mount(box, c).reload();
    const rm = rmBtns(box);
    t(lost[0] + ': 2件なので「なくしたので外す」が2つ出る', rm.length === 2, rm.length);
    t(lost[0] + ': ボタンの読み上げの名前にどの手段かを入れる', /「認証アプリ 2026-12-0\d .*」をなくしたので外す/.test(rm[0].getAttribute('aria-label') || ''));
    rm[lost[1] === 'a' ? 0 : 1].click();
    await settle();
    t(lost[0] + ': 押しただけでは何も外さない（手元の6桁を求める）', !c.calls.some((x) => x[0] === 'unenroll') && byId(box, 'b-mfa-rm-ok') && !all(box).filter((x) => x.id === 'b-mfa-rm-ok')[0].hidden);
    t(lost[0] + ': 手元にある方（' + lost[2] + '）を確かめ先にする', byId(box, 'mfa-rm-keep').value === lost[2]);
    byId(box, 'code-mfa-rm').value = '12';
    byId(box, 'b-mfa-rm-ok').click();
    await settle();
    t(lost[0] + ': 6桁でない時は何も送らない', !c.calls.some((x) => x[0] === 'verify' || x[0] === 'unenroll'));
    byId(box, 'code-mfa-rm').value = '000000';
    byId(box, 'b-mfa-rm-ok').click();
    await settle();
    t(lost[0] + ': 手元の6桁が合わない時は外さない', !c.calls.some((x) => x[0] === 'unenroll') && /6桁が合いません/.test(textOf(box)));
    byId(box, 'code-mfa-rm').value = '123456';
    byId(box, 'b-mfa-rm-ok').click();
    await settle();
    const seq = c.calls.map((x) => x[0]);
    const vi = seq.lastIndexOf('verify'), ui = seq.indexOf('unenroll');
    t(lost[0] + ': 読み直し→手元の方で確かめ直し→外す の順', vi > 0 && seq[vi - 1] === 'list' && ui === vi + 1, seq);
    t(lost[0] + ': 確かめ直すのは手元の方（' + lost[2] + '）', c.calls[vi][1].factorId === lost[2]);
    t(lost[0] + ': 外すのはなくした方（' + lost[1] + '）だけ', c.calls.filter((x) => x[0] === 'unenroll').map((x) => x[1]).join() === lost[1]);
    t(lost[0] + ': 外した後はログインを読み直す', seq.includes('refresh'));
    t(lost[0] + ': 残った方（' + lost[2] + '）は残る', c.st.factors.length === 1 && c.st.factors[0].id === lost[2]);
    t(lost[0] + ': 外した後は欄を閉じ、予備を勧める', all(box).filter((x) => x.id === 'b-mfa-rm-ok')[0].disabled === false && rmBtns(box).length === 0 && /予備がありません/.test(textOf(box)));
  }
  {
    const { M } = loadMod();
    const c = mkClient({ factors: [F('a'), F('b'), F('c')] });
    const box = mkEl('div');
    await M.mount(box, c).reload();
    rmBtns(box)[0].click();
    await settle();
    t('3件で1つを外す時: 手元の方を選ぶ欄を出す（2つから選ぶ）', byId(box, 'mfa-rm-keep').children.length === 2);
    byId(box, 'b-mfa-rm-stop').click();
    await settle();
    t('「やめる」で何も外さない', !c.calls.some((x) => x[0] === 'unenroll' || x[0] === 'verify'));
  }
  {
    const { M } = loadMod();
    const c = mkClient({ factors: [F('a'), F('b')] });
    const box = mkEl('div');
    await M.mount(box, c).reload();
    const rm = rmBtns(box);
    rm[1].click();
    await settle();
    byId(box, 'code-mfa-rm').value = '123456';
    byId(box, 'b-mfa-rm-ok').click();            // 送っている間に
    const stopped = rm[0].disabled === true && byId(box, 'b-mfa-add').disabled === true && byId(box, 'b-mfa-rm-stop').disabled === true;
    rm[0].click();                               // もう1つの「外す」を押す
    byId(box, 'b-mfa-rm-ok').click();            // 確かめをもう一度押す
    await settle();
    t('続けて押しても1つしか外さない（確かめ済みは0件にならない）', c.calls.filter((x) => x[0] === 'unenroll').length === 1 && c.st.factors.length === 1, c.calls);
    t('外している間は、ほかのボタン（もう1つの外す・登録・やめる）を止める', stopped);
  }
  {
    const { M } = loadMod();
    const c = mkClient({ factors: [F('a'), F('b')], afterFirstList: [F('a')] });   // 欄を開いてから送るまでに別の画面で b が外された
    const box = mkEl('div');
    await M.mount(box, c).reload();
    rmBtns(box)[0].click();
    await settle();
    byId(box, 'code-mfa-rm').value = '123456';
    byId(box, 'b-mfa-rm-ok').click();
    await settle();
    t('送る前に1件になっていたら、最後の1つは外さない', !c.calls.some((x) => x[0] === 'unenroll' || x[0] === 'verify'), c.calls);
    t('その時は「最後の1つは外せません」と出す', /最後の1つは外せません/.test(textOf(box)));
  }
  {
    const { M } = loadMod();
    const c = mkClient({ factors: [F('a'), F('w', 'webauthn', 'verified', 'iPhone')] });
    const box = mkEl('div');
    await M.mount(box, c).reload();
    t('認証アプリ1つ＋パスキー1つ: 外すボタンは出さない（6桁で入れるのは認証アプリだけ）', rmBtns(box).length === 0);
    t('認証アプリ1つ＋パスキー1つ: 予備の認証アプリを勧める', /予備がありません/.test(textOf(box)));
    t('パスキーは一覧に「パスキー」と出す', /パスキー/.test(textOf(box)));
  }
  {
    const { M } = loadMod();
    const c = mkClient({ listError: true });
    const box = mkEl('div');
    await M.mount(box, c).reload();
    t('一覧を読めない時: ボタンを出さず、読めないと出す', visibleButtons(box).length === 0 && /読めませんでした/.test(textOf(box)), visibleButtons(box).map((b) => b.textContent));
  }

  group('3. 予備の登録');
  {
    const { M } = loadMod();
    const c = mkClient({ factors: [F('a', 'totp', 'verified', '認証アプリ 2026-12-08 09:05'), F('old', 'totp', 'unverified', 'x')] });
    const box = mkEl('div');
    await M.mount(box, c).reload();
    byId(box, 'b-mfa-add').click();
    await settle();
    t('途中でやめた未確認の登録を先に片付ける', c.calls.some((x) => x[0] === 'unenroll' && x[1] === 'old'));
    const en = c.calls.filter((x) => x[0] === 'enroll')[0];
    t('認証アプリ（totp）で登録する', en && en[1].factorType === 'totp');
    t('名前がほかの登録と重ならない', en && !c.st.factors.filter((f) => f.id !== 'new1').some((f) => f.friendly_name === en[1].friendlyName), en && en[1].friendlyName);
    const img = all(box).filter((x) => x.tag === 'img')[0];
    const code = all(box).filter((x) => x.tag === 'code')[0];
    t('QR と手で入れる文字を出す', img.src === 'data:image/svg+xml;utf-8,QR' && code.textContent === 'SECRET');
    t('登録の途中は「予備の…を登録する」を隠す', byId(box, 'b-mfa-add').hidden === true);
    const inp = byId(box, 'code-mfa-add');
    inp.value = '12345';
    byId(box, 'b-mfa-add-verify').click();
    await settle();
    t('6桁でない時は送らない', !c.calls.some((x) => x[0] === 'verify'));
    inp.value = '000000';
    byId(box, 'b-mfa-add-verify').click();
    await settle();
    t('6桁が合わない時は職員に分かる文を出す', /6桁が合いません/.test(textOf(box)));
    inp.value = '123 456';
    byId(box, 'b-mfa-add-verify').click();
    await settle();
    const v = c.calls.filter((x) => x[0] === 'verify').pop();
    t('登録した id と数字だけの6桁で確かめる', v && v[1].factorId === 'new1' && v[1].code === '123456', v);
    t('確かめ終えたら QR と文字と6桁を消す', !img.src && code.textContent === '' && inp.value === '');
    t('確かめ終えたら2件になり「外す」が出る', visibleButtons(box).filter((b) => b.textContent === 'なくしたので外す').length === 2);
    t('6桁を入れずに開いているほかの端末のログインが切れることを先に書いておく', /このアカウントで6桁を入れずに開いているほかの端末のログインは切れます/.test(SRC));
  }
  {
    const { M } = loadMod();
    const c = mkClient({ factors: [F('a')] });
    const box = mkEl('div');
    await M.mount(box, c).reload();
    byId(box, 'b-mfa-add').click();
    await settle();
    byId(box, 'b-mfa-add-stop').click();
    await settle();
    t('「やめる」で途中の登録を片付ける', c.calls.some((x) => x[0] === 'unenroll' && x[1] === 'new1') && c.st.factors.length === 1);
    const img = all(box).filter((x) => x.tag === 'img')[0];
    t('「やめる」で QR を消す', !img.src);
  }

  group('4. 6桁を入れる画面の選択（fillPick）');
  {
    const { M } = loadMod();
    const wrap = mkEl('div'), sel = mkEl('select');
    let id = await M.fillPick(wrap, sel, mkClient({ factors: [F('a')] }), 'a');
    t('1件: 欄を出さず、その1件の id を返す', wrap.hidden === true && id === 'a');
    id = await M.fillPick(wrap, sel, mkClient({ factors: [F('a', 'totp', 'verified', 'A'), F('b', 'totp', 'verified', 'B')] }), 'b');
    t('2件: 欄を出し、2つを選べる', wrap.hidden === false && sel.children.length === 2);
    t('2件: 初めは前に選ばれていた方', id === 'b' && sel.value === 'b');
    {
      const two = mkClient({ factors: [F('a', 'totp', 'verified', 'A'), F('b', 'totp', 'verified', 'B')] });
      const w2 = mkEl('div'), s2 = mkEl('select');
      const r = await Promise.all([M.fillPick(w2, s2, two, 'a'), M.fillPick(w2, s2, two, 'a')]);
      t('重なって呼ばれても候補が二重にならない（新しい方だけを使う）', s2.children.length === 2 && w2.hidden === false && r[0] === null && r[1] === 'a', { n: s2.children.length, r });
    }
    id = await M.fillPick(wrap, sel, mkClient({ listError: true }), 'a');
    t('読めない時: 欄を出さない', wrap.hidden === true && id === null);
  }

  group('5. ログインの画面（login.js）');
  {
    const cut = (name) => { const h = LOGIN.indexOf('function ' + name + '('); let i = LOGIN.indexOf('{', h), d = 0; for (; i < LOGIN.length; i++) { if (LOGIN[i] === '{') d++; else if (LOGIN[i] === '}') { d--; if (d === 0) return LOGIN.slice(h, i + 1); } } return ''; };
    const els = { 'verify-pick': mkEl('div'), 'verify-factor': mkEl('select'), 'ok-mfa-self': mkEl('div') };
    const mounted = [];
    const sb = { $: (i) => els[i], current: { factorId: 'a' }, mfaSelf: null, window: { SUMfaSelf: { mount: (box) => { mounted.push(box); return { reload() {}, stop() {} }; } } }, SUAuth: { client: () => ({}) } };
    vm.createContext(sb);
    vm.runInContext(cut('pickedFactor') + '\n' + cut('selfMfa'), sb);
    els['verify-pick'].hidden = true;
    t('選ぶ欄が隠れている時は、今までどおり最初の1つで確かめる', sb.pickedFactor() === 'a');
    els['verify-pick'].hidden = false; els['verify-factor'].value = 'b';
    t('選ぶ欄が出ている時は、選んだ認証アプリで確かめる', sb.pickedFactor() === 'b');
    sb.selfMfa({ role: 'admin', aal: 'aal1' });
    t('2段階認証を済ませていない管理者には出さない', els['ok-mfa-self'].hidden === true && mounted.length === 0);
    sb.selfMfa({ role: 'office', aal: 'aal2' });
    t('事務所のアカウントには出さない', els['ok-mfa-self'].hidden === true && mounted.length === 0);
    sb.selfMfa({ role: 'admin', aal: 'aal2' });
    t('2段階認証を済ませた管理者には出す', els['ok-mfa-self'].hidden === false && mounted.length === 1);
    t('6桁の確かめは選んだ認証アプリで行う（b-verify）', /verify\(this, \$\('code-verify'\), pickedFactor\(\)\)/.test(LOGIN));
    t('6桁を入れる画面を出す2か所で選ぶ欄を用意する', (LOGIN.match(/[;{]\s*pickFactor\((st|current)\);/g) || []).length === 2);
  }

  group('6. ファイルの決まり');
  {
    const L = read('login.html'), A = read('accounts.html'), G = read('.gitignore');
    const v = (h, f) => (h.match(new RegExp(f.replace('.', '\\.') + '\\?v=([0-9.-]+)', 'g')) || []).map((x) => x.split('=')[1]);
    t('ログインの画面: 部品を login.js より前に読む', L.indexOf('<script src="su-mfa-self.js') > 0 && L.indexOf('<script src="su-mfa-self.js') < L.indexOf('<script src="login.js'));
    t('使える人の管理: 部品を accounts.js より前に読む', A.indexOf('<script src="su-mfa-self.js') > 0 && A.indexOf('<script src="su-mfa-self.js') < A.indexOf('<script src="accounts.js'));
    const vs = v(L, 'su-mfa-self.js').concat(v(A, 'su-mfa-self.js'));
    t('部品の版は2画面の読み込みと先読みで1種類', vs.length === 4 && new Set(vs).size === 1, vs);
    t('ログインの画面に選ぶ欄と手段の欄がある', /id="verify-pick" hidden/.test(L) && /id="verify-factor"/.test(L) && /id="ok-mfa-self"[^>]*hidden/.test(L));
    t('使える人の管理に手段の欄がある（初めは隠す）', /id="sec-mfa-self" hidden/.test(A) && /id="mfa-self-box"/.test(A));
    t('公開の許可（.gitignore）に部品がある', /^!\/su-mfa-self\.js$/m.test(G));
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    t('端末に何も残さない（localStorage・sessionStorage を使わない）', !/localStorage|sessionStorage|indexedDB|document\.cookie/.test(code));
    t('HTML を文字列で組まない（innerHTML を使わない）', !/innerHTML|insertAdjacentHTML|outerHTML/.test(code));
    t('console を使わない', !/console\./.test(code));
    t('パスキーは入れていない理由を部品の頭に書いている', /パスキー（端末の指紋・顔）は、Supabase の JS 向けの資料に2段階認証の手段として載っておらず/.test(SRC));
    t('パスキーの登録の呼び出しは無い', !/webauthn\.(register|authenticate)|registerPasskey|signInWithPasskey/.test(code));
  }

  say('\n' + (ng ? '✗ ' : '✓ ') + 'mfa_self: ' + ok + ' 件合格 / ' + ng + ' 件不合格');
  process.exit(ng ? 1 : 0);
})().catch((e) => { say('✗ 試験が止まりました: ' + (e && e.stack || e)); process.exit(1); });
