/* 使える人の管理の「新しい職員の招待」と「取り消しと2段階認証の記録」、ログインの画面の招待の一文の試験
   （2026-12-06 本人指示・代表者の決定「画面か口で渡す」「招待の時だけ門番を開ける」・care-backend 統合 0163）。架空のデータだけを使う。
   1. 招待（accounts-enroll.js）: データベースが invite を返す時だけ、まだログインしていない人を選べる（古いデータベースでは今までどおり選べない）・
      選ぶと用途は「現場の端末」に決まり変えられない・ボタンの文・出す時の用途は現場・招待の QR の説明を出し、QR を消すと隠す
   2. 記録（accounts-history.js）: 種類ごとの文・誰に・誰が・承認した人・自動の取り消しの理由・関数が無い時・権限が無い時
   3. ファイルの決まり: 読み込みの順番・公開の許可・端末に残さない・HTML を文字列で組まない・ログインの画面と使い方の文・チャットやメールで送らない文
   実行: node check/unit/accounts_invite_history_test.js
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
  return {
    id, tag: tag || '', hidden: false, textContent: '', className: '', value: '', disabled: false, type: '',
    children: [], attrs: {}, listeners: {}, selectedOptions: [],
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren(...c) { this.children = c; }, addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); },
    fire(k) { (this.listeners[k] || []).forEach((f) => f({})); },
    focus() {}, click() { this.fire('click'); },
  };
}
function mkDom(ids) {
  const els = {};
  ids.forEach((i) => { els[i] = mkEl(i); });
  return { els, document: { hidden: false, getElementById: (i) => els[i] || null, createElement: (tag) => mkEl('', tag), createElementNS: (ns, tag) => mkEl('', tag) } };
}
function textOf(e) { return (e.textContent || '') + (e.children || []).map(textOf).join(''); }

/* ── 1. 招待 ── */
const ENROLL_IDS = ['en-msg', 'en-form', 'en-acct', 'en-role', 'en-label', 'b-enroll', 'b-enroll-revoke-all', 'b-enroll-close', 'en-qr', 'en-qr-img',
  'en-qr-for', 'en-qr-short-box', 'en-qr-short', 'en-qr-short-none', 'en-qr-exp', 'en-list', 'sec-enroll', 'sec-devices', 'dv-count', 'dv-msg', 'dv-list',
  'en-invite-hint', 'en-qr-invite'];
function runEnroll(cands, issueRes) {
  const { els, document } = mkDom(ENROLL_IDS);
  els['en-invite-hint'].hidden = true; els['en-qr-invite'].hidden = true; els['en-qr'].hidden = true;
  const calls = [];
  const ctx = {
    document, Date, Math, Object, Array, String, Number, JSON, Promise, URL, setInterval: () => 1, clearInterval() {}, setTimeout,
    location: { href: 'https://example.invalid/care-tools/accounts.html' },
    addEventListener() {},
    SUQr: { svg: () => mkEl('', 'svg') },
    SUDialog: { confirm: async () => true },
    SUAuth: { client: () => ({ rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === 'device_enroll_candidates') return { data: { ok: true, rows: cands }, error: null };
      if (name === 'device_enroll_list') return { data: { ok: true, rows: [] }, error: null };
      if (name === 'device_enroll_issue') return { data: issueRes, error: null };
      return { data: null, error: { code: 'x', message: 'x' } };
    } }) },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('accounts-enroll.js'), ctx);
  return { els, ctx, calls };
}
function pick(els, email) {
  const sel = els['en-acct'];
  const opt = sel.children.find((o) => o.value === email);
  sel.value = email;
  sel.selectedOptions = opt ? [opt] : [];
  sel.fire('change');
  return opt;
}

async function testInvite() {
  group('1. 新しい職員の招待（accounts-enroll.js）');
  const NEW = 'iv-new@example.invalid', OLD = 'iv-old@example.invalid';
  const cands = [
    { email: NEW, label: '架空 新しい職員', role: 'field', ready: false, invite: true },
    { email: OLD, label: '架空 前からの職員', role: 'field', ready: true, invite: false },
  ];
  const res = { ok: true, id: 41, code: 'a'.repeat(40), short: 'K7MP2XQ9', expiresAt: new Date(Date.now() + 600000).toISOString(), email: NEW, deviceRole: 'field', invite: true };
  const r = runEnroll(cands, res);
  await r.ctx.SUAccountsEnroll.show();
  await settle();
  const optNew = r.els['en-acct'].children.find((o) => o.value === NEW);
  const optOld = r.els['en-acct'].children.find((o) => o.value === OLD);
  t('まだログインしていない人は「招待になります」として選べる', optNew && !optNew.disabled
    && /まだログインしていない（招待になります）$/.test(optNew.textContent), optNew && optNew.textContent);
  t('ログインしたことのある人は今までどおり（招待の文なし）', optOld && !optOld.disabled && !/招待/.test(optOld.textContent), optOld && optOld.textContent);
  pick(r.els, NEW);
  t('招待の人を選ぶと用途は「現場の端末」に決まり変えられない・説明を出す・ボタンは「招待の QR を出す」',
    r.els['en-role'].value === 'field' && r.els['en-role'].disabled === true && r.els['en-invite-hint'].hidden === false
    && r.els['b-enroll'].textContent === '招待の QR を出す', { v: r.els['en-role'].value, d: r.els['en-role'].disabled, b: r.els['b-enroll'].textContent });
  r.els['en-role'].value = 'office';   // 何かの拍子に用途が変わっていても
  r.els['b-enroll'].click();
  await settle();
  const iss = r.calls.filter((c) => c[0] === 'device_enroll_issue');
  t('出す時の用途はいつも現場（p_device_role=field）', iss.length === 1 && iss[0][1].p_device_role === 'field' && iss[0][1].p_email === NEW, iss);
  t('招待の QR: 「招待：」で始まり、名前に「招待になります」を付けない・現場の端末', /^招待：架空 新しい職員（現場） ・ 現場の端末$/.test(r.els['en-qr-for'].textContent), r.els['en-qr-for'].textContent);
  t('招待の説明（自分のスマホのカメラ・登録の番号・チャットやメールで送らない）を出す', r.els['en-qr-invite'].hidden === false && r.els['en-qr'].hidden === false, r.els['en-qr-invite'].hidden);
  t('8文字の番号を ABCD-EFGH の形で出す', r.els['en-qr-short'].textContent === 'K7MP-2XQ9', r.els['en-qr-short'].textContent);
  r.els['b-enroll-close'].click();
  t('QR を消すと招待の説明も隠し、番号の文字も消す', r.els['en-qr-invite'].hidden === true && r.els['en-qr-short'].textContent === '' && r.els['en-qr'].hidden === true);
  pick(r.els, OLD);
  t('ログインしたことのある人に選び直すと、用途を選べるようにしボタンを「QR を出す」に戻す',
    r.els['en-role'].disabled === false && r.els['b-enroll'].textContent === 'QR を出す' && r.els['en-invite-hint'].hidden === true);
  t('選び直すと用途を招待の前の値（決めない＝空）へ戻し、現場のまま送らない', r.els['en-role'].value === '', r.els['en-role'].value);

  // 古いデータベース（0163 の前・invite を返さない）
  const r2 = runEnroll([{ email: NEW, label: '架空 新しい職員', role: 'field', ready: false }], res);
  await r2.ctx.SUAccountsEnroll.show();
  await settle();
  const o2 = r2.els['en-acct'].children.find((o) => o.value === NEW);
  t('古いデータベース（invite が無い）では、まだログインしていない人は今までどおり選べない', o2 && o2.disabled === true && / … まだログインしていない$/.test(o2.textContent), o2 && o2.textContent);
  // 古いデータベースの応答（invite が無い）の QR には「招待：」を付けない
  const r3 = runEnroll([cands[1]], { ok: true, id: 42, code: 'b'.repeat(40), short: null, expiresAt: new Date(Date.now() + 600000).toISOString(), email: OLD, deviceRole: null });
  await r3.ctx.SUAccountsEnroll.show();
  await settle();
  pick(r3.els, OLD);
  r3.els['b-enroll'].click();
  await settle();
  t('招待でない QR は「招待：」を付けず、招待の説明を出さない', !/^招待/.test(r3.els['en-qr-for'].textContent) && r3.els['en-qr-invite'].hidden === true, r3.els['en-qr-for'].textContent);

  // 招待の途中で止まった人（利用者はある＝ready・まだ端末を登録していない＝invite）も招待のまま（反証レビュー 2026-12-06）
  const r4 = runEnroll([{ email: NEW, label: '架空 新しい職員', role: 'field', ready: true, invite: true }], res);
  await r4.ctx.SUAccountsEnroll.show();
  await settle();
  const o4 = r4.els['en-acct'].children.find((o) => o.value === NEW);
  pick(r4.els, NEW);
  t('招待の途中で止まった人（ready かつ invite）も「招待になります」で、用途は現場に決まり変えられない',
    o4 && !o4.disabled && /招待になります）$/.test(o4.textContent) && r4.els['en-role'].value === 'field' && r4.els['en-role'].disabled === true,
    o4 && o4.textContent);
}

/* ── 2. 記録 ── */
function runHistory(reply) {
  const { els, document } = mkDom(['sec-history', 'hi-msg', 'b-hi-reload', 'hi-list']);
  els['sec-history'].hidden = true;
  const calls = [];
  const ctx = { document, Date, Object, Array, String, Number, JSON, Promise,
    SUAuth: { client: () => ({ rpc: async (name, args) => { calls.push([name, args]); return reply; } }) } };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read('accounts-history.js'), ctx);
  return { els, ctx, calls };
}
const at = (h) => new Date(Date.now() - h * 3600000).toISOString();
async function testHistory() {
  group('2. 取り消しと2段階認証の記録（accounts-history.js）');
  const rows = [
    { at: at(1), kind: 'mfa-approve', by: 'hi-adm1@example.invalid', byLabel: '架空 管理者甲', target: 'hi-off@example.invalid', targetLabel: '架空 事務所',
      deviceRole: 'office', approver: 'hi-adm2@example.invalid', approverLabel: '架空 管理者乙', factorsRemoved: 1 },
    { at: at(2), kind: 'mfa-request', by: 'hi-adm1@example.invalid', byLabel: '架空 管理者甲', target: 'hi-off@example.invalid', targetLabel: '架空 事務所', deviceRole: 'office' },
    { at: at(3), kind: 'revoke', by: 'hi-adm1@example.invalid', byLabel: '架空 管理者甲', target: 'hi-f1@example.invalid', targetLabel: '架空 現場一', deviceLabel: '架空のスマホ', deviceRole: 'field', why: 'admin' },
    { at: at(4), kind: 'revoke', by: null, target: 'hi-f2@example.invalid', targetLabel: '架空 現場二', deviceLabel: '', deviceRole: null, why: 'idle' },
    { at: at(5), kind: 'revoke', by: null, target: 'hi-f3@example.invalid', targetLabel: '', why: 'account' },
    { at: at(6), kind: 'invite-used', target: 'hi-f1@example.invalid', targetLabel: '架空 現場一', deviceRole: 'field' },
    { at: at(7), kind: 'invite', by: 'hi-adm1@example.invalid', byLabel: '架空 管理者甲', target: 'hi-f1@example.invalid', targetLabel: '架空 現場一', deviceRole: 'field' },
    { at: at(8), kind: 'mfa-cancel', by: 'hi-adm2@example.invalid', byLabel: '', target: 'hi-adm3@example.invalid', targetLabel: '架空 管理者丙', deviceRole: 'admin' },
    { at: at(9), kind: 'mfa-expire', by: null, target: 'hi-adm3@example.invalid', targetLabel: '架空 管理者丙', deviceRole: 'admin' },
    { at: at(10), kind: 'mfa-approve', by: 'hi-adm1@example.invalid', target: 'hi-off2@example.invalid', approver: 'hi-adm2@example.invalid', factorsRemoved: 0 },
  ];
  const r = runHistory({ data: { ok: true, rows }, error: null });
  await r.ctx.SUAccountsHistory.show();
  const li = r.els['hi-list'].children.map(textOf);
  t('記録の欄を出し、口 account_history を引数なしで1回呼ぶ', r.els['sec-history'].hidden === false && r.calls.length === 1 && r.calls[0][0] === 'account_history', r.calls);
  t('1件1行・並びはデータベースの順のまま', li.length === rows.length);
  t('2段階認証を外した: 対象・依頼した人・承認した人・外した数', /2段階認証を外した（承認）/.test(li[0]) && /対象: 架空 事務所（hi-off@example\.invalid）・事務所/.test(li[0])
    && /依頼した人: 架空 管理者甲（hi-adm1@example\.invalid）/.test(li[0]) && /承認した人: 架空 管理者乙（hi-adm2@example\.invalid）/.test(li[0]) && /外した数 1/.test(li[0]), li[0]);
  t('外すものが無かった承認は「外すものはありませんでした」・呼び名が無い人はメールだけ', /外すものはありませんでした/.test(li[9]) && /承認した人: hi-adm2@example\.invalid/.test(li[9]), li[9]);
  t('依頼: 依頼した人', /2段階認証を外す依頼を出した/.test(li[1]) && /依頼した人: 架空 管理者甲/.test(li[1]), li[1]);
  t('人の取り消し: 取り消した人・呼び名・用途', /端末・QR を取り消した/.test(li[2]) && /取り消した人: 架空 管理者甲/.test(li[2]) && /呼び名: 架空のスマホ/.test(li[2]) && /現場の端末/.test(li[2]), li[2]);
  t('自動の取り消し: 理由を出し、人は出さない（180日・アカウントの変更）', /180日使わなかったので自動/.test(li[3]) && !/取り消した人/.test(li[3])
    && /アカウントの変更で自動/.test(li[4]) && /対象: hi-f3@example\.invalid/.test(li[4]), [li[3], li[4]]);
  t('招待を出した（出した人）・招待で初めてログインした', /招待を出した/.test(li[6]) && /出した人: 架空 管理者甲/.test(li[6]) && /招待で初めてログインし、端末を登録した/.test(li[5]), [li[5], li[6]]);
  t('取り下げ（取り下げた人）・期限切れ（人なし）', /依頼を取り下げた/.test(li[7]) && /取り下げた人: hi-adm2@example\.invalid/.test(li[7]) && /期限切れ（24時間）/.test(li[8]) && !/人:/.test(li[8]), [li[7], li[8]]);
  t('時刻を年/月/日 時:分で出す', /\d{4}\/\d{1,2}\/\d{1,2} \d{2}:\d{2}/.test(li[0]), li[0]);
  t('知らない種類・知らない理由でも止まらない（「記録」「自動」）', (() => {
    const x = textOf(r.ctx.SUAccountsHistory._line({ at: at(1), kind: 'zzz', target: 'a@example.invalid' }));
    const y = textOf(r.ctx.SUAccountsHistory._line({ at: at(1), kind: 'revoke', why: 'zzz', target: 'a@example.invalid' }));
    return /^記録/.test(x) && /自動/.test(y);
  })());
  const r0 = runHistory({ data: { ok: true, rows: [] }, error: null });
  await r0.ctx.SUAccountsHistory.show();
  t('記録が無い時は「まだ記録はありません。」', textOf(r0.els['hi-list']) === 'まだ記録はありません。');
  const r1 = runHistory({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.account_history' } });
  await r1.ctx.SUAccountsHistory.show();
  t('データベースにまだ口が無い時は「まだ使えません」', /まだ使えません/.test(r1.els['hi-msg'].textContent) && r1.els['hi-list'].children.length === 0, r1.els['hi-msg'].textContent);
  const r2 = runHistory({ data: null, error: { code: '42501', message: 'not allowed' } });
  await r2.ctx.SUAccountsHistory.show();
  t('権限が無い時は管理者と2段階認証を確かめる文', /権限がありません。管理者として2段階認証/.test(r2.els['hi-msg'].textContent), r2.els['hi-msg'].textContent);
  const r3 = runHistory({ data: { ok: true }, error: null });
  await r3.ctx.SUAccountsHistory.show();
  t('形の崩れた答えは読めなかったと出す', /記録を読めませんでした/.test(r3.els['hi-msg'].textContent), r3.els['hi-msg'].textContent);
  r.els['b-hi-reload'].click();
  await settle();
  t('「読み直す」でもう一度呼ぶ', r.calls.length === 2);
}

/* ── 3. ファイルの決まり ── */
function testFiles() {
  group('3. ファイルの決まり');
  const ah = read('accounts.html'), hj = read('accounts-history.js'), ej = read('accounts-enroll.js'), lh = read('login.html'), gi = '\n' + read('.gitignore') + '\n', help = read('help.html');
  const pos = (s) => ah.indexOf('<script src="' + s);
  t('使える人の管理: 記録の部品は本体（accounts.js）より前に読む', pos('accounts-history.js?v=') > 0 && pos('accounts-history.js?v=') < pos('accounts.js?v='));
  t('記録の欄は初め隠してあり、本体が管理者の時だけ開く', /<section class="cd" id="sec-history" hidden>/.test(ah) && /SUAccountsHistory\.show\(\)/.test(read('accounts.js')));
  t('公開の許可（.gitignore）に accounts-history.js がある', gi.includes('\n!/accounts-history.js\n'));
  t('記録の部品は端末に残さない・HTML を文字列で組まない・console を使わない',
    !/localStorage|sessionStorage|innerHTML|insertAdjacentHTML|console\./.test(hj.replace(/^\s*\*.*$/gm, '').replace(/\/\/.*$/gm, '')));
  t('招待の欄にも端末に残さない（localStorage・sessionStorage を使わない）', !/localStorage|sessionStorage/.test(ej.replace(/^\s*\*.*$/gm, '').replace(/\/\/.*$/gm, '')));
  t('招待の説明に「チャット・メールでは送らない」がある（代表者の決定 2026-12-06「画面か口で渡す」）',
    /id="en-qr-invite"[^>]*>[^<]*チャット・メールでは送らないでください/.test(ah));
  t('ログインの画面の登録の番号の欄に、新しい職員の招待の一文がある（見出しは今までのまま）',
    lh.includes('<h2>登録の番号で登録（ホーム画面のアプリ）</h2>') && /新しい職員の方: 管理者から招待の8文字を聞いたら/.test(lh));
  t('使い方に招待の QR の一文がある', /<strong>招待の QR<\/strong>/.test(help));
  t('招待の用途は現場に決める（画面もデータベースと同じ）', /var role = inv \? 'field'/.test(ej));
}

(async () => {
  await testInvite();
  await testHistory();
  testFiles();
  say('\n' + ok + ' 件 OK / ' + ng + ' 件 NG');
  process.exit(ng ? 1 : 0);
})();
