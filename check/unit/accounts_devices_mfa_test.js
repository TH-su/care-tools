/* 使える人の管理の「登録した端末」と「2段階認証を外す」、ログインの画面の「認証アプリをなくした時」と「招待の案内」の試験
   （2026-12-05 本人指示・代表者の決定・care-backend 統合 0160）。架空のデータだけを使う。
   1. 登録した端末（accounts-enroll.js）: 結んでいて取り消していない端末だけを、最後に使った日の新しい順に出す・用途・登録した日・最後に使った日・
      切れるまでの日数・1台ずつの取り消し（同じ口と確かめ直し）・データベースが古い時は「分かりません」
   2. 2段階認証を外す（accounts-mfa.js）: 選べない人は選ばせない・管理者が足りない時の知らせ・依頼・承認は窓の後に確かめ直す・
      断りの文・取り下げ・関数が無い時は「まだ使えません」・窓で「キャンセル」なら何も送らない
   3. 招待の案内（login-invite.js）: 管理者の時だけ出す・住所に ? と # を付けない・施設情報が読めた時だけ刷る・刷り終えたら紙を隠す
   4. ファイルの決まり: 置き場所・読み込みの順番・CSP・端末に残さない・HTML を文字列で組まない・紙に氏名やメールを書かない・公開の許可
   実行: node check/unit/accounts_devices_mfa_test.js
   ★出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let ok = 0, ng = 0;
const say = (m) => process.stdout.write(m + '\n');
function group(n) { say('\n— ' + n + ' —'); }
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 30); i++) await tick(); }

function mkEl(id, tag) {
  const e = {
    id, tag: tag || '', hidden: false, textContent: '', className: '', value: '', disabled: false, type: '', src: '',
    children: [], attrs: {}, listeners: {}, selectedOptions: [],
    classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); }, contains(c) { return this.set.has(c); } },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    appendChild(c) { this.children.push(c); if (this.onAppend) this.onAppend(c); return c; },
    replaceChildren(...c) { this.children = c; }, addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); },
    focus() {}, click() { (this.listeners.click || []).forEach((f) => f({})); },
  };
  return e;
}
function mkDom(ids) {
  const els = {};
  ids.forEach((i) => { els[i] = mkEl(i); });
  const document = {
    hidden: false,
    documentElement: mkEl('html'),
    head: mkEl('head'),
    getElementById: (i) => els[i] || null,
    createElement: (tag) => mkEl('', tag),
    createElementNS: (ns, tag) => mkEl('', tag),
  };
  return { els, document };
}
/* 子をたどって文字を集める */
function textOf(e) { return (e.textContent || '') + (e.children || []).map(textOf).join(''); }
function buttons(e, out) { out = out || []; if (e.tag === 'button') out.push(e); (e.children || []).forEach((c) => buttons(c, out)); return out; }

/* ── 1. 登録した端末 ── */
const ENROLL_IDS = ['en-msg', 'en-form', 'en-acct', 'en-role', 'en-label', 'b-enroll', 'b-enroll-revoke-all', 'b-enroll-close', 'en-qr', 'en-qr-img',
  'en-qr-for', 'en-qr-short-box', 'en-qr-short', 'en-qr-short-none', 'en-qr-exp', 'en-list', 'sec-enroll', 'sec-devices', 'dv-count', 'dv-msg', 'dv-list'];
function runEnroll(opt) {
  opt = opt || {};
  const { els, document } = mkDom(ENROLL_IDS);
  const calls = [];
  const confirms = [];
  const ctx = {
    document, Date, Math, Object, Array, String, Number, JSON, Promise, URL, setInterval: () => 1, clearInterval() {}, setTimeout,
    location: { href: 'https://example.invalid/care-tools/accounts.html' },
    addEventListener() {},
    SUQr: { svg: () => mkEl('', 'svg') },
    SUDialog: { confirm: async (q) => { confirms.push(q); return opt.confirm !== false; } },
    SUAuth: { client: () => ({ rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'device_enroll_candidates') return { data: { ok: true, rows: [] }, error: null };
      if (name === 'device_enroll_list') return { data: { ok: true, rows: opt.rows || [] }, error: null };
      if (name === 'device_enroll_revoke') return { data: { ok: true }, error: null };
      return { data: null, error: { code: 'x', message: 'x' } };
    } }) },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('accounts-enroll.js'), ctx);
  return { els, ctx, calls, confirms };
}
const DAY = 86400000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();

async function testDevices() {
  group('1. 登録した端末（accounts-enroll.js）');
  const rows = [
    { id: 11, state: 'active', email: 'dv-a@example.invalid', label: '架空 現場A', deviceLabel: '2階の iPad', deviceRole: 'field', boundAt: iso(40), lastUsedAt: iso(12), createdAt: iso(40) },
    { id: 12, state: 'active', email: 'dv-b@example.invalid', label: '架空 現場B', deviceLabel: '', deviceRole: null, boundAt: iso(170), lastUsedAt: iso(160), createdAt: iso(170) },
    { id: 13, state: 'revoked', email: 'dv-c@example.invalid', label: '架空 現場C', deviceLabel: '取り消した', deviceRole: 'field', boundAt: iso(5), lastUsedAt: null, createdAt: iso(5) },
    { id: 14, state: 'open', email: 'dv-d@example.invalid', label: '架空 現場D', deviceLabel: '待ち', deviceRole: null, createdAt: iso(0) },
    { id: 15, state: 'active', email: 'dv-e@example.invalid', label: '架空 現場E', deviceLabel: '古いデータベース', deviceRole: 'office', boundAt: iso(3), createdAt: iso(3) },
    { id: 16, state: 'active', email: 'dv-f@example.invalid', label: '架空 現場F', deviceLabel: '今日使った', deviceRole: 'office', boundAt: iso(3), lastUsedAt: iso(0), createdAt: iso(3) },
  ];
  const r = runEnroll({ rows });
  r.ctx.SUAccountsEnroll._renderDevices(rows);
  const list = r.els['dv-list'].children;
  const txt = list.map(textOf);
  t('結んでいて取り消していない端末だけを出す（取り消した・QR の待ちは出さない）', list.length === 4 && !txt.some((x) => /取り消した|待ち/.test(x)), txt);
  t('最後に使った日の新しい順（今日→最後に使った日の無い行は登録した日（3日前）で並ぶ→12日前→160日前）',
    /今日使った/.test(txt[0]) && /古いデータベース/.test(txt[1]) && /2階の iPad/.test(txt[2]) && /呼び名なし/.test(txt[3]), txt);
  t('台数を見出しに出す', r.els['dv-count'].textContent === '4台', r.els['dv-count'].textContent);
  t('用途（QR を出した時の値）を出す・決めていない時はそう出す', /用途: 現場の端末/.test(txt[2]) && /用途: 決めていない/.test(txt[3]) && /用途: 事務所PC/.test(txt[0]), txt);
  t('最後に使った日と何日前か・今日なら（今日）', /最後に使った日 \d{4}\/\d{1,2}\/\d{1,2}（12日前）/.test(txt[2]) && /（今日）/.test(txt[0]), txt);
  // 日付の変わり目: 前の日の 23:59 に使った端末は、今朝見ても「（1日前）」（経過の時間でなく暦の日で数える・反証レビュー 2026-12-05）
  const y = new Date(); y.setDate(y.getDate() - 1); y.setHours(23, 59, 0, 0);
  const rowY = { id: 17, state: 'active', email: 'dv-g@example.invalid', label: '架空 現場G', deviceLabel: '前の日の夜', deviceRole: 'field', boundAt: iso(9), lastUsedAt: y.toISOString(), createdAt: iso(9) };
  const ry = runEnroll({ rows: [rowY] });
  ry.ctx.SUAccountsEnroll._renderDevices([rowY]);
  const ty = textOf(ry.els['dv-list'].children[0]);
  t('前の日の夜に使った端末は「今日」でなく「（1日前）」と出す', /（1日前）/.test(ty) && !/今日/.test(ty), ty);
  t('登録した日を出す', /登録 \d{4}\/\d{1,2}\/\d{1,2}/.test(txt[2]), txt[2]);
  t('180日まで30日を切った端末に「あとN日使わないと切れます」', /あと20日使わないと切れます/.test(txt[3]) && !/使わないと切れます/.test(txt[2]), txt);
  t('データベースが 0160 の前（最後に使った時刻が来ない）は「分かりません」と出し、ほかは出す', /最後に使った日: 分かりません/.test(txt[1]) && /用途: 事務所PC/.test(txt[1]), txt[1]);
  t('アカウントの名前とメールを出す', /架空 現場A ・ dv-a@example\.invalid/.test(txt[2]), txt[2]);
  const bs = list.map((li) => buttons(li));
  t('1台ずつ「この端末を取り消す」があり、読み上げの名前に呼び名が入る', bs.every((b) => b.length === 1 && b[0].textContent === 'この端末を取り消す')
    && bs[2][0].attrs['aria-label'] === '2階の iPad の端末を取り消す', bs.map((b) => b.map((x) => x.attrs['aria-label'])));
  // 取り消し: 窓の後に一覧を読み直し、同じ行のまま（ログイン）なら同じ口で取り消す
  bs[2][0].click();
  await settle();
  const rev = r.calls.filter((c) => c[0] === 'device_enroll_revoke');
  t('取り消しは窓で確かめてから、同じ口（device_enroll_revoke）に番号だけを送る', r.confirms.length === 1 && /端末のログインを取り消しますか/.test(r.confirms[0])
    && rev.length === 1 && JSON.stringify(rev[0][1]) === JSON.stringify({ p_id: 11 }), { confirms: r.confirms, rev });
  t('取り消した後は「端末を取り消しました。」と出す', r.els['dv-msg'].textContent === '端末を取り消しました。', r.els['dv-msg'].textContent);
  // 窓で「キャンセル」なら送らない
  const r2 = runEnroll({ rows, confirm: false });
  r2.ctx.SUAccountsEnroll._renderDevices(rows);
  buttons(r2.els['dv-list'].children[0])[0].click();
  await settle();
  t('窓で「キャンセル」なら何も送らない', !r2.calls.some((c) => c[0] === 'device_enroll_revoke'), r2.calls);
  // 一件も無い時
  const r3 = runEnroll({ rows: [] });
  r3.ctx.SUAccountsEnroll._renderDevices([rows[2], rows[3]]);
  t('登録した端末が無い時は「ありません」と出し、台数は出さない', /登録した端末はありません/.test(textOf(r3.els['dv-list'])) && r3.els['dv-count'].textContent === '', textOf(r3.els['dv-list']));
}

/* ── 2. 2段階認証を外す ── */
const MFA_IDS = ['sec-mfa', 'mf-msg', 'mf-form', 'mf-few', 'mf-target', 'b-mf-request', 'b-mf-reload', 'mf-list'];
function mkState(over) {
  return Object.assign({
    ok: true, me: 'mf-adm1@example.invalid', admins: 3,
    targets: [
      { email: 'mf-adm3@example.invalid', label: '架空 管理者丙', role: 'admin', hasFactor: true, approvers: 1 },
      { email: 'mf-off@example.invalid', label: '架空 事務所', role: 'office', hasFactor: true, approvers: 0 },
      { email: 'mf-off2@example.invalid', label: '架空 事務所2', role: 'office', hasFactor: false, approvers: 1 },
    ],
    requests: [
      { id: 7, targetEmail: 'mf-adm3@example.invalid', targetLabel: '架空 管理者丙', targetRole: 'admin', requestedBy: 'mf-adm2@example.invalid', requestedByLabel: '架空 管理者乙',
        requestedAt: iso(0), expiresAt: new Date(Date.now() + DAY).toISOString(), state: 'pending', canApprove: true, canCancel: true },
      { id: 6, targetEmail: 'mf-off@example.invalid', targetLabel: '架空 事務所', targetRole: 'office', requestedBy: 'mf-adm1@example.invalid', requestedByLabel: '架空 管理者甲',
        requestedAt: iso(1), expiresAt: iso(0), state: 'pending', canApprove: false, canCancel: true },
      { id: 5, targetEmail: 'mf-off@example.invalid', targetLabel: '架空 事務所', targetRole: 'office', requestedBy: 'mf-adm1@example.invalid', requestedByLabel: '架空 管理者甲',
        requestedAt: iso(3), expiresAt: iso(2), approvedBy: 'mf-adm2@example.invalid', approvedByLabel: '架空 管理者乙', approvedAt: iso(2), state: 'approved', canApprove: false, canCancel: false },
    ],
  }, over || {});
}
function runMfa(opt) {
  opt = opt || {};
  const { els, document } = mkDom(MFA_IDS);
  const calls = [];
  const confirms = [];
  let states = (opt.states || [mkState()]).slice();
  const ctx = {
    document, Date, Math, Object, Array, String, Number, JSON, Promise,
    addEventListener() {},
    SUDialog: { confirm: async (q) => { confirms.push(q); return opt.confirm !== false; } },
    SUAuth: { client: () => ({ rpc: async (name, args) => {
      calls.push([name, args]);
      if (opt.missing) return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
      if (name === 'mfa_reset_state') { const s = states.length > 1 ? states.shift() : states[0]; return { data: s, error: null }; }
      if (opt.answers && opt.answers[name]) return { data: opt.answers[name], error: null };
      return { data: { ok: true, expiresAt: new Date(Date.now() + DAY).toISOString(), factorsRemoved: 1 }, error: null };
    } }) },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('accounts-mfa.js'), ctx);
  return { els, ctx, calls, confirms };
}

async function testMfa() {
  group('2. 2段階認証を外す（accounts-mfa.js）');
  let r = runMfa();
  await r.ctx.SUAccountsMfa.show();
  const opts = r.els['mf-target'].children;
  t('欄を出し、選ぶ人の一覧を作る（先頭は「選んでください」）', !r.els['sec-mfa'].hidden && !r.els['mf-form'].hidden && opts.length === 4 && opts[0].value === '', opts.map((o) => o.textContent));
  t('2段階認証がある・承認できる管理者がいる人だけ選べる', !opts[1].disabled && opts[2].disabled && /承認できる管理者がいない/.test(opts[2].textContent)
    && opts[3].disabled && /2段階認証なし/.test(opts[3].textContent), opts.map((o) => [o.textContent, o.disabled]));
  t('管理者が3人いる時は足りない知らせを出さない', r.els['mf-few'].hidden === true, r.els['mf-few'].textContent);
  const li = r.els['mf-list'].children;
  const b0 = buttons(li[0]).map((b) => b.textContent), b1 = buttons(li[1]).map((b) => b.textContent), b2 = buttons(li[2]).map((b) => b.textContent);
  t('承認できる依頼には「承認して外す」と「取り下げる」', JSON.stringify(b0) === JSON.stringify(['承認して外す', '取り下げる']), b0);
  t('承認できない依頼（自分が出した等）は「取り下げる」だけと、別の管理者が承認する旨', JSON.stringify(b1) === JSON.stringify(['取り下げる']) && /別の管理者がこの画面を開いて承認します/.test(textOf(li[1])), [b1, textOf(li[1])]);
  t('済んだ依頼はボタンなしで「外しました」と承認した人', b2.length === 0 && /外しました/.test(textOf(li[2])) && /承認 .*架空 管理者乙/.test(textOf(li[2])), textOf(li[2]));

  // 管理者が足りない
  r = runMfa({ states: [mkState({ admins: 1 })] });
  await r.ctx.SUAccountsMfa.show();
  t('管理者が3人より少ない時は人数と、足りない間は代表者が外す旨を出す', !r.els['mf-few'].hidden && /今いる管理者は1人/.test(r.els['mf-few'].textContent) && /Supabase の管理画面/.test(r.els['mf-few'].textContent), r.els['mf-few'].textContent);

  // 関数が無い
  r = runMfa({ missing: true });
  await r.ctx.SUAccountsMfa.show();
  t('データベースの関数が無い時は「まだ使えません」と出し、欄は隠す', r.els['mf-form'].hidden === true && /まだ使えません/.test(r.els['mf-msg'].textContent), r.els['mf-msg'].textContent);

  // 依頼
  r = runMfa();
  await r.ctx.SUAccountsMfa.show();
  r.els['b-mf-request'].click();
  await settle();
  t('選ばずに押すと何も送らず「選んでください」', !r.calls.some((c) => c[0] === 'mfa_reset_request') && /選んでください/.test(r.els['mf-msg'].textContent), r.els['mf-msg'].textContent);
  r.els['mf-target'].value = 'mf-adm3@example.invalid';
  r.els['mf-target'].selectedOptions = [r.els['mf-target'].children[1]];
  r.els['b-mf-request'].click();
  await settle();
  const req = r.calls.filter((c) => c[0] === 'mfa_reset_request');
  t('窓で確かめてから、メールだけを送る', r.confirms.length === 1 && /外す依頼を出しますか/.test(r.confirms[0]) && req.length === 1
    && JSON.stringify(req[0][1]) === JSON.stringify({ p_email: 'mf-adm3@example.invalid' }), { confirms: r.confirms, req });
  t('出せたら、別の管理者に承認してもらう旨を出し、一覧を読み直す', /別の管理者に/.test(r.els['mf-msg'].textContent) && r.calls.filter((c) => c[0] === 'mfa_reset_state').length >= 2, r.els['mf-msg'].textContent);
  // 断り
  for (const [code, re] of [['noapprover', /承認できる管理者がいません/], ['pending', /承認を待っている依頼がもうあります/], ['self', /自分の2段階認証は外せません/], ['nofactor', /登録していません/]]) {
    const rr = runMfa({ answers: { mfa_reset_request: { ok: false, error: code } } });
    await rr.ctx.SUAccountsMfa.show();
    rr.els['mf-target'].value = 'mf-adm3@example.invalid';
    rr.els['b-mf-request'].click();
    await settle();
    t('断りの文（' + code + '）', re.test(rr.els['mf-msg'].textContent), rr.els['mf-msg'].textContent);
  }
  // 窓で「キャンセル」
  r = runMfa({ confirm: false });
  await r.ctx.SUAccountsMfa.show();
  r.els['mf-target'].value = 'mf-adm3@example.invalid';
  r.els['b-mf-request'].click();
  await settle();
  buttons(r.els['mf-list'].children[0])[0].click();
  await settle();
  t('窓で「キャンセル」なら依頼も承認も送らない', !r.calls.some((c) => c[0] === 'mfa_reset_request' || c[0] === 'mfa_reset_approve'), r.calls.map((c) => c[0]));

  // 承認（まだ承認できる）
  r = runMfa();
  await r.ctx.SUAccountsMfa.show();
  buttons(r.els['mf-list'].children[0])[0].click();
  await settle();
  const ap = r.calls.filter((c) => c[0] === 'mfa_reset_approve');
  t('承認は窓の後に読み直し、まだ承認できる時だけ番号を送る', /ログインも切れます（今開いている画面は、長くても1時間ほどで使えなくなります）/.test(r.confirms[0]) && /管理者は、次に Google でログインした時に出る登録の画面で登録し直します/.test(r.confirms[0]) && ap.length === 1 && JSON.stringify(ap[0][1]) === JSON.stringify({ p_id: 7 }), { confirms: r.confirms, ap });
  t('外せたら、管理者は次に Google でログインした時に登録し直す旨を出す', /外しました。管理者は、次に Google でログインした時に/.test(r.els['mf-msg'].textContent), r.els['mf-msg'].textContent);
  { const src = read('accounts-mfa.js');
    t('事務所の人には「2段階認証を登録する」を押して登録し直す旨・外すものが無かった時は別の文（反証レビュー 2026-12-05）',
      /事務所の人は、ログインした後の画面で「2段階認証を登録する」を押して登録し直します/.test(src) && /res\.factorsRemoved === 0\) note\([^)]*もう外れていました/.test(src)
      && /newapprover:/.test(src) && /badrequester:/.test(src) && /nouser:/.test(src), ''); }
  // 承認（窓の間に別の管理者が済ませた）
  const done = mkState();
  done.requests[0] = Object.assign({}, done.requests[0], { state: 'approved', canApprove: false, canCancel: false });
  r = runMfa({ states: [mkState(), done] });
  await r.ctx.SUAccountsMfa.show();
  buttons(r.els['mf-list'].children[0])[0].click();
  await settle();
  t('窓の間にほかの管理者が承認・取り下げを済ませていたら、送らずに知らせる', !r.calls.some((c) => c[0] === 'mfa_reset_approve') && /もう承認か取り下げが済んでいます/.test(r.els['mf-msg'].textContent), r.els['mf-msg'].textContent);
  // 承認の断り（データベースが断った）
  r = runMfa({ answers: { mfa_reset_approve: { ok: false, error: 'samerequester' } } });
  await r.ctx.SUAccountsMfa.show();
  buttons(r.els['mf-list'].children[0])[0].click();
  await settle();
  t('データベースが断った時はその理由を出す（samerequester）', /自分で出した依頼は承認できません/.test(r.els['mf-msg'].textContent), r.els['mf-msg'].textContent);
  // 取り下げ
  r = runMfa();
  await r.ctx.SUAccountsMfa.show();
  buttons(r.els['mf-list'].children[1])[0].click();
  await settle();
  const cn = r.calls.filter((c) => c[0] === 'mfa_reset_cancel');
  t('取り下げは窓で確かめて番号だけを送る', /取り下げますか/.test(r.confirms[0]) && cn.length === 1 && JSON.stringify(cn[0][1]) === JSON.stringify({ p_id: 6 }) && /取り下げました/.test(r.els['mf-msg'].textContent), { cn, msg: r.els['mf-msg'].textContent });
}

/* ── 3. 招待の案内 ── */
const INV_IDS = ['ok-invite', 'b-invite', 'invite-msg', 'invite-sheet', 'invite-url', 'invite-qr',
  'b-day', 'day-role', 'day-sheet', 'day-role-name', 'day-qr-login', 'day-qr-start', 'day-qr-menu'];
function runInvite(opt) {
  opt = opt || {};
  const { els, document } = mkDom(INV_IDS);
  /* 紙の「最初の30分で覚える5つ」の役割ごとの QR の箱（2026-12-09） */
  const starts = [['care', '介護職'], ['nurse', '看護職'], ['office', '事務所'], ['admin', '管理者'], ['bogus', '決まっていない役割']].map(([r, l]) => ({
    role: r, children: [], getAttribute: (k) => (k === 'data-inv-start' ? r : null), nextElementSibling: { textContent: l },
    replaceChildren(...c) { this.children = c; } }));
  document.querySelectorAll = (sel) => (sel === '[data-inv-start]' ? starts : []);
  els['ok-invite'].hidden = true;
  els['invite-sheet'].hidden = true;
  els['day-sheet'].hidden = true;
  els['day-role'].value = opt.role || 'care';
  const prints = [];
  const listeners = {};
  const ctx = {
    document, Promise, URL, Object, Array, String, setTimeout: (f) => 1, clearTimeout() {},
    location: { href: opt.href || 'https://example.invalid/care-tools/login.html?next=weight-record.html#c=0123' },
    addEventListener(k, f) { (listeners[k] = listeners[k] || []).push(f); },
    print() {
      prints.push({ cls: document.documentElement.classList.contains('su-inv-print'), sheetHidden: els['invite-sheet'].hidden, url: els['invite-url'].textContent, qr: els['invite-qr'].children.length,
        starts: starts.map((b) => [b.role, b.children.length ? b.children[0].url : ''] ),
        day: { cls: document.documentElement.classList.contains('su-day-print'), hidden: els['day-sheet'].hidden, role: els['day-role-name'].textContent,
          qr: ['day-qr-login', 'day-qr-start', 'day-qr-menu'].map((i) => (els[i].children[0] ? els[i].children[0].url : '')) } });
      (listeners.afterprint || []).forEach((f) => f({}));
    },
  };
  ctx.window = ctx;
  if (opt.parts !== false) {
    ctx.SUFacility = { ready: () => true };
    ctx.SUQr = { svg: (u, o) => Object.assign(mkEl('', 'svg'), { url: u, opts: o }) };
    ctx.SUPrint = { fillHeads() { return 1; }, facGate: async (go, ngf) => { if (opt.facOk === false) { ngf('施設情報が読めません。'); return false; } go(); return true; } };
  }
  // 部品を読み込む時（script を head に足す）は、すぐ読めたことにする
  document.head.onAppend = (s) => { setImmediate(() => { if (opt.loadFail) { if (s.onerror) s.onerror(); } else if (s.onload) s.onload(); }); };
  vm.createContext(ctx);
  vm.runInContext(read('login-invite.js'), ctx);
  return { els, ctx, prints, document, starts };
}
async function testInvite() {
  group('3. 招待の案内（login-invite.js）');
  let r = runInvite();
  r.ctx.SULoginInvite.toggle(false);
  t('管理者でない時は印刷の欄を出さない', r.els['ok-invite'].hidden === true, r.els['ok-invite'].hidden);
  r.ctx.SULoginInvite.toggle(true);
  t('管理者の時だけ印刷の欄を出す', r.els['ok-invite'].hidden === false, r.els['ok-invite'].hidden);
  t('紙の住所はこのサイトの login.html だけ（? と # を付けない＝戻り先・番号を載せない）', r.ctx.SULoginInvite._loginUrl() === 'https://example.invalid/care-tools/login.html', r.ctx.SULoginInvite._loginUrl());
  r.els['b-invite'].click();
  await settle();
  t('押すと施設情報を確かめてから1回刷る（刷る間だけ印を付け、紙を出す）', r.prints.length === 1 && r.prints[0].cls && r.prints[0].sheetHidden === false, r.prints);
  t('紙に住所とその QR を入れる', r.prints[0] && r.prints[0].url === 'https://example.invalid/care-tools/login.html' && r.prints[0].qr === 1, r.prints);
  t('最初の30分の QR は役割ごとに4つ・行き先は help.html?start=<役割>（ほかの ? と # は付けない）', r.prints[0] && JSON.stringify(r.prints[0].starts.slice(0, 4)) === JSON.stringify(['care', 'nurse', 'office', 'admin'].map((x) => [x, 'https://example.invalid/care-tools/help.html?start=' + x])), r.prints[0] && r.prints[0].starts);
  t('決まっていない役割の箱には QR を入れない', r.prints[0] && r.prints[0].starts[4][1] === '' && r.ctx.SULoginInvite._startUrl('bogus') === '', r.prints[0] && r.prints[0].starts[4]);
  t('紙（login.html）に4つの役割の QR の箱がある', ['care', 'nurse', 'office', 'admin'].every((x) => read('login.html').indexOf('data-inv-start="' + x + '"') > 0), '');
  t('刷り終えたら印を外し、紙を隠す', !r.document.documentElement.classList.contains('su-inv-print') && r.els['invite-sheet'].hidden === true, '');
  r = runInvite({ facOk: false });
  r.els['b-invite'].click();
  await settle();
  t('施設情報が読めない時は刷らずに知らせる', r.prints.length === 0 && /施設情報が読めません/.test(r.els['invite-msg'].textContent), r.els['invite-msg'].textContent);
  r = runInvite({ parts: false, loadFail: true });
  r.els['b-invite'].click();
  await settle();
  t('部品を読み込めない時は刷らずに知らせ、もう一度押せる', r.prints.length === 0 && /部品を読み込めませんでした/.test(r.els['invite-msg'].textContent) && r.els['b-invite'].disabled === false, r.els['invite-msg'].textContent);
  /* 最初の30分を通す日の紙（2026-12-15 本人指示） */
  r = runInvite({ role: 'nurse' });
  r.els['b-day'].click();
  await settle();
  const dp = r.prints[0] && r.prints[0].day;
  t('通す日の紙: 押すと1回刷り、通す日の紙だけを出す（招待の案内の印は付けない）', r.prints.length === 1 && dp && dp.cls && dp.hidden === false && !r.prints[0].cls && r.prints[0].sheetHidden === true, r.prints);
  t('通す日の紙: 選んだ役割1つの入口と、ログインの画面・メニューの QR だけ（? と # はほかに付けない）', dp && dp.role === '看護職' &&
    JSON.stringify(dp.qr) === JSON.stringify(['https://example.invalid/care-tools/login.html', 'https://example.invalid/care-tools/help.html?start=nurse', 'https://example.invalid/care-tools/index.html']), dp);
  t('通す日の紙: 刷り終えたら印を外し、紙を隠す', !r.document.documentElement.classList.contains('su-day-print') && r.els['day-sheet'].hidden === true, '');
  r = runInvite({ role: 'bogus' });
  r.els['b-day'].click();
  await settle();
  t('通す日の紙: 決まっていない役割では刷らない', r.prints.length === 0, r.prints);
  {
    const lg = read('login.html'), day = (/<section id="day-sheet"[\s\S]*?<\/section>/.exec(lg) || [''])[0];
    t('通す日の紙: 初めは隠し、名前の欄（表）を持たず、招待の QR は紙に載せないと書く', /<section id="day-sheet" class="inv-sheet" hidden>/.test(day) && !/<table/.test(day) && !/お名前/.test(day) &&
      /紙には載せていません/.test(day) && /data-su-print-head="name date"/.test(day), '');
    t('通す日の紙: 終わったらメニューを開いて10秒ほどそのままにと書く', /メニューを開き、10秒ほどそのままに/.test(day), '');
    t('通す日の紙の印刷の欄は招待の案内の欄（管理者だけ）の中にある', (() => { const a = lg.indexOf('<div id="ok-invite" hidden>'), b = lg.indexOf('id="b-day"'), c = lg.indexOf('id="ok-mfa-self"'); return a > 0 && b > a && c > b; })(), '');
  }
  t('部品は押した時に初めて読む（同じサイトの3つ・版つき）', (() => { const src = read('login-invite.js'); return /'su-facility\.js\?v=[\d.-]+'/.test(src) && /'su-print\.js\?v=[\d.-]+'/.test(src) && /'su-qr\.js\?v=[\d.-]+'/.test(src); })(), '');
}

/* ── 4. ファイルの決まり ── */
function testFiles() {
  group('4. ファイルの決まり');
  const acc = read('accounts.html'), login = read('login.html'), mfa = read('accounts-mfa.js'), inv = read('login-invite.js'), enr = read('accounts-enroll.js'), css = read('login-invite.css');
  const gi = read('.gitignore');
  t('公開の許可に新しいファイルを足した（accounts-mfa.js・login-invite.js・login-invite.css・この試験）',
    /^!\/accounts-mfa\.js$/m.test(gi) && /^!\/login-invite\.js$/m.test(gi) && /^!\/login-invite\.css$/m.test(gi) && /^!\/check\/unit\/\*\.js$/m.test(gi), '');
  t('使える人の管理に「登録した端末」と「2段階認証を外す」の欄（初めは隠す）', /<section class="cd" id="sec-devices" hidden>/.test(acc) && /<section class="cd" id="sec-mfa" hidden>/.test(acc), '');
  const iDlg = acc.indexOf('src="su-dialog.js'), iAuth = acc.indexOf('src="supabase-js'), iMfa = acc.indexOf('src="accounts-mfa.js'), iAcc = acc.indexOf('src="accounts.js');
  t('読み込みの順番: 窓の部品・ログインの部品の後、accounts.js の前に accounts-mfa.js', iDlg > 0 && iAuth > 0 && iMfa > iAuth && iMfa > iDlg && iAcc > iMfa, [iDlg, iAuth, iMfa, iAcc]);
  t('accounts.js が欄を開く（SUAccountsMfa.show）', /window\.SUAccountsMfa\.show\(\)/.test(read('accounts.js')), '');
  for (const [f, src] of [['accounts-mfa.js', mfa], ['login-invite.js', inv], ['accounts-enroll.js', enr]]) {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    t(f + ': 端末に残さない・HTML を文字列で組まない・console を使わない（コメントを除く）', !/localStorage|sessionStorage|innerHTML|insertAdjacentHTML|console\./.test(code), '');
  }
  const verify = (/<section class="cd" id="v-verify" hidden>[\s\S]*?<\/section>/.exec(login) || [''])[0];
  t('「認証アプリをなくした時」は6桁を求める所（v-verify）にあり、別の管理者の承認で外れる手順を書く',
    /id="mfa-lost"/.test(verify) && /別の管理者が承認すると外れます/.test(verify) && /チャットやメールで6桁や QR を送らないでください/.test(verify), '');
  const okSec = (/<section class="cd" id="v-ok" hidden>[\s\S]*?<\/section>/.exec(login) || [''])[0];
  t('招待の案内の印刷の欄は「ログインしています」の中にあり、初めは隠す', /<div id="ok-invite" hidden>/.test(okSec) && /id="b-invite"/.test(okSec), '');
  const sheet = (/<section id="invite-sheet"[\s\S]*?<\/section>/.exec(login) || [''])[0];
  t('紙は初めは隠し、見出しの右上に施設名と印刷日（ほかの紙と同じ印）', /<section id="invite-sheet" class="inv-sheet" hidden>/.test(sheet) && /data-su-print-head="name date"/.test(sheet) && /su-print-head-host/.test(sheet), '');
  t('紙の文に氏名・メールアドレス・電話・施設名を書かない（手で書く欄だけ）', !/@|\d{2,4}-\d{2,4}-\d{3,4}/.test(sheet) && /<th scope="row">お名前<\/th><td><\/td>/.test(sheet), '');
  t('ログインの画面: 直書きのスクリプトなし・CSP は自分のサイト（施設情報）と Supabase だけにつなぐ',
    !/<script>(?!<\/script>)|<script(?![^>]*\bsrc=)[^>]*>/.test(login) && /connect-src 'self' https:\/\/jhbernqawjrzqwrmqrih\.supabase\.co wss:\/\/jhbernqawjrzqwrmqrih\.supabase\.co;/.test(login), '');
  const iInv = login.indexOf('src="login-invite.js'), iLogin = login.indexOf('src="login.js');
  t('読み込みの順番: login-invite.js は login.js の前', iInv > 0 && iLogin > iInv, [iInv, iLogin]);
  t('login.js は管理者の時だけ欄を出す（役割はデータベースの答え）', /window\.SULoginInvite\.toggle\(st\.role === 'admin'\)/.test(read('login.js')), '');
  // 押した時に読む部品の版は、ほかの画面の版とそろえる（部品ごとに全画面で1種類・反証レビュー 2026-12-05）
  const fs = require('fs'), path = require('path');
  const root = path.join(__dirname, '..', '..');
  // 別の正本から配る3画面（ワークスケジュール・シフト作成・シフト分析）は版を後から追うので数えない（shared_version_test と同じ・2026-12-06）
  const htmls = fs.readdirSync(root).filter((f) => /\.html$/.test(f) && f !== 'login.html' && !/^(work-schedule|shift-app|shift-analyzer)\.html$/.test(f)).map((f) => fs.readFileSync(path.join(root, f), 'utf8'));
  const lazy = (/var PARTS = \[([^\]]*)\]/.exec(inv) || ['', ''])[1] + (/var STYLES = \[([^\]]*)\]/.exec(inv) || ['', ''])[1];
  const pairs = [...lazy.matchAll(/'([\w.-]+)\?v=([\d.-]+)'/g)].map((m) => [m[1], m[2]]);
  const off = pairs.filter(([f, v]) => {
    if (f === 'login-invite.css') return false;
    const seen = new Set();
    for (const h of htmls) for (const m of h.matchAll(new RegExp('(?:src|href)="' + f.replace(/\./g, '\\.') + '\\?v=([\\d.-]+)"', 'g'))) seen.add(m[1]);
    return seen.size !== 1 || !seen.has(v);
  });
  t('押した時に読む部品（3つの JS と su-print.css）の版が、ほかの画面の版と同じ', pairs.length === 5 && off.length === 0, { pairs, off });
  t('ふだんのログインでは紙の CSS（su-print.css・login-invite.css）を読まない（押した時に読む）',
    !/href="su-print\.css/.test(login) && !/href="login-invite\.css/.test(login), '');
  /* 2026-12-15: 通す日の紙（箱 #day-sheet・印 su-day-print）を足したので、その箱の id と印も同じ扱いで受ける */
  t('紙の CSS: 名前つきのページで A4 縦・紙の箱は画面に出さない・名前は箱の id（#invite-sheet・#day-sheet）と inv- と印（su-inv-print・su-day-print）だけ',
    /@page inv \{ size: A4 portrait;/.test(css) && /@media screen \{ #invite-sheet, #day-sheet \{ display: none !important; \} \}/.test(css)
    && css.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => /\{/.test(l) && !/^\s*@/.test(l)).every((l) => /#invite-sheet|su-inv-print|#day-sheet|su-day-print/.test(l)), '');
}

(async () => {
  await testDevices();
  await testMfa();
  await testInvite();
  testFiles();
  say('\n' + (ng ? '✗ ' : '✓ ') + '合格 ' + ok + ' / 不合格 ' + ng);
  process.exit(ng ? 1 : 0);
})().catch((e) => { say('✗ 例外: ' + (e && e.stack || e)); process.exit(1); });
