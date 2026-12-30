/* 採用管理のページ（ats.html）の配線の試験（2026-10-26 新設・代表者承認の凍結仕様 v1）
   実行: node check/unit/ats_page_test.js
   やり方: ページの HTML から画面のスクリプトを読み、トップレベルの関数と var を1つずつ切り出して vm で動かす
          （care_meeting_page_test.js と同じ作法。HTML 全体は評価しない。通信・画面の部品は偽物）。計算の部品は本物の ats-calc.js。
   守ること:
     1. 現場端末では通信0（データベース・職員マスタ・ログインの部品の読み込みのどれも呼ばない）
     2. 管理者＋2段階認証でない時は案内だけ（アプリの欄は隠したまま・応募者を読まない）
     3. 危険な値（氏名に <img onerror> など）が文字のまま出る
     4. タブは hash → 端末の控え → 選考 の順で戻す（既知の名前だけ）。端末に書くのは UI の状態だけ
     5. 職員マスタへの登録の全経路で「登録しました」と偽らない
        （ok／ok:false／応答なし／FLUSH／処理中／保留の印を保存できない／確かめ: 1件・0件で8分未満・8分以上・2件以上／
         同じ受付番号の送り直し／2回押し）
     6. 送り方は職員マスタの apiPost と同じ形（POST・本文は JSON の文字列・redirect:'follow'・Content-Type を足さない）
     7. FLUSH_FAIL_MSG は職員マスタの画面の写し（＝GAS の定数）と1文字も違わない
     8. 評価は面接官ごと（p_interviewer）。ほかの評価を見た後は own の版で保存する
     9. 取り込みの試算は職員マスタの一覧を1回読む（読めなければ職員IDなし）・まとめの件数・ボードに出さない入職完了・採用率と年ごと（2026-10-27）
     12. 職種の札・カレンダー（押すと詳細・絞り込みが効く・月と種類だけを端末に控える）・応募の知らせから足す（貼った文面を保存しない・重なりを足さない）（2026-10-27）
     13. 生年月日は和暦も可・満年齢を出す・読めない値は保存しない／面接官はいつもの面接官を初めから入れ、職員の一覧を読まない／
         書類（PDF）: PDF だけ置く・置き場→台帳の順・台帳に入らなければ中身を消す・消すのは置き場→台帳・保管期限では書類を先に消す・
         ファイルのドラッグでブラウザが画面を離れない（2026-10-29 本人指示）
     ほか: 読み込む部品の並び・CSP・インラインの on〜 なし・console なし
   ★氏名・電話・メールはすべて架空（甲野 一郎・000-0000-0001・x@example.com）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
/* 職員マスタの画面のスクリプトは 2026-11-12 に staff-master.js へ移した。読み込みの札をその中身に戻し、移す前と同じ文字で確かめる */
const stfmPage_ = (h) => h.replace(/<script src="staff-master\.js\?v=[^"]*"><\/script>/, () => '<script>\n' + fs.readFileSync(path.join(__dirname, '..', '..', 'staff-master.js'), 'utf8') + '</script>');
const HTML = fs.readFileSync(process.env.ATS_HTML || path.join(ROOT, 'ats.html'), 'utf8');
const CALC = require(path.join(ROOT, 'ats-calc.js'));

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }

const SM = /<script>\n'use strict';\n([\s\S]*?)<\/script>/.exec(HTML);
if (!SM) throw new Error('画面のスクリプトが見つかりません');
const S = SM[1];
/* 文字列・コメント・正規表現の中のかっこを数えない切り出し（facility_print_gate_test.js と同じ作り） */
function scanBlock(src, from) {
  let depth = 0, seen = false, q = null;
  for (let i = from; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); if (e < 0) return -1; i = e; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '/' && /[=(,:!&|?{};\n]\s*$/.test(src.slice(Math.max(0, i - 20), i)) && n !== '/' && n !== '*') {
      let j = i + 1, cls = false;
      for (; j < src.length; j++) { const d = src[j]; if (d === '\\') { j++; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; else if (d === '\n') break; }
      if (src[j] === '/') { i = j; continue; }
    }
    if (c === '{') { depth++; seen = true; } else if (c === '}') { depth--; if (seen && depth === 0) return i; }
  }
  return -1;
}
function cutF(src, name) {
  const h = src.indexOf('\nfunction ' + name + '(');
  if (h < 0) throw new Error('関数が見つかりません: ' + name);
  return src.slice(h + 1, scanBlock(src, h + 1) + 1);
}
const VARS = S.split('\n').filter((l) => /^var /.test(l)).join('\n');
const FN_NAMES = [...S.matchAll(/^function ([A-Za-z0-9_$]+)\(/gm)].map((m) => m[1]);
const CODE = "'use strict';\n" + VARS + '\n' + FN_NAMES.map((n) => cutF(S, n)).join('\n');

const tick = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 40); i++) await tick(); }
const STF_URL = 'https://script.google.com/macros/s/KAKUU/exec';
const FLUSH = /var FLUSH_FAIL_MSG='([^']+)';/.exec(S)[1];

function fakeStorage(log, kind, init) {
  const m = new Map(Object.entries(init || {}));
  return {
    m,
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { log.push([kind, 'set', k, String(v)]); m.set(k, String(v)); },
    removeItem(k) { log.push([kind, 'remove', k]); m.delete(k); },
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] || null; }
  };
}
/* 偽のデータベース（表の読み書きと RPC）。tables は表の名前 → 行、rpc は名前 → 応答を返す関数 */
function fakeDb(opt, log) {
  const tables = opt.tables || {};
  function builder(table) {
    const b = { table, ops: [] };
    const chain = ['select', 'eq', 'order', 'insert', 'update', 'gte', 'lte', 'in', 'limit'];
    chain.forEach((k) => { b[k] = function () { b.ops.push([k].concat([].slice.call(arguments))); return b; }; });
    b.then = function (ok, ng) {
      log.push({ kind: 'table', table, ops: b.ops });
      const te = (opt.tableErr || {})[table];
      if (te) return Promise.resolve({ data: null, error: te }).then(ok, ng);
      const ins = b.ops.find((o) => o[0] === 'insert');
      const data = ins ? [Object.assign({ id: 'new-' + table }, ins[1])] : (tables[table] || []);
      return Promise.resolve({ data: JSON.parse(JSON.stringify(data)), error: null }).then(ok, ng);
    };
    return b;
  }
  return {
    from(table) { return builder(table); },
    rpc(name, args) {
      log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) });
      const f = (opt.rpc || {})[name];
      const v = f ? f(args) : { ok: true };
      return Promise.resolve(v && v.__error ? { data: null, error: v.__error } : { data: v, error: null });
    },
    auth: { getSession() { return Promise.resolve({ data: { session: { access_token: 'at-kakuu', user: { id: 'u-kakuu' } } } }); } },
    /* 偽の置き場（Storage）。opt.storage で各操作の応答を差し替える */
    storage: {
      from(bucket) {
        const st = opt.storage || {};
        const call = (op, args, def) => { log.push({ kind: 'storage', bucket, op, args }); const f = st[op]; return Promise.resolve(f ? f.apply(null, args) : def); };
        return {
          upload(key, file, o) { return call('upload', [key, file && file.name, o], { data: { path: key }, error: null }); },
          remove(keys) { return call('remove', [keys], { data: keys.map((k) => ({ name: k })), error: null }); },
          list(dir, o) { return call('list', [dir, o], { data: [], error: null }); },
          createSignedUrl(key, sec) { return call('createSignedUrl', [key, sec], { data: { signedUrl: 'https://kakuu.example/s/' + key + '?token=x' }, error: null }); },
          download(key) { return call('download', [key], { data: new Blob(['%PDF-1.4 kakuu'], { type: 'application/pdf' }), error: null }); }
        };
      }
    }
  };
}
const OK_ST = { status: 'ok', role: 'admin', mfa: true };
function load(opt) {
  opt = opt || {};
  const writes = [], log = [], fetches = [], created = [];
  const ls = fakeStorage(writes, 'local', Object.assign({ stfm_cfg: JSON.stringify({ url: STF_URL, token: 'tok-kakuu' }) }, opt.local || {}));
  const ss = fakeStorage(writes, 'session', opt.session || {});
  if (opt.role) ls.m.set('su_device_role', opt.role);
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, innerHTML: '', textContent: '', className: '', hidden: id === 'a-app' || id === 'a-gate' || id === 'a-pane', disabled: false, value: '', style: {},
    classList: { add() {}, remove() {} }, setAttribute() {}, getAttribute() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {}, focus() {}, tagName: 'INPUT', type: 'text', contains() { return true; } });
  const db = fakeDb(opt, log);
  const SUAuth = { STATUS: { SIGNED_OUT: 'signed_out', DENIED: 'denied', MFA_ENROLL: 'mfa_enroll', MFA_VERIFY: 'mfa_verify', OK: 'ok', ERROR: 'error' },
    check() { log.push({ kind: 'check' }); return Promise.resolve(opt.status || OK_ST); }, client() { return db; } };
  const win = { addEventListener() {}, SUAuth: opt.noAuth ? undefined : SUAuth, supabase: {}, crypto: nodeCrypto.webcrypto };
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date, RegExp, Error, Uint8Array, parseInt, isFinite, encodeURIComponent,
    crypto: nodeCrypto.webcrypto, TextDecoder, Blob,
    URL: { createObjectURL: () => 'blob:kakuu-1', revokeObjectURL(u) { ctx.revoked = (ctx.revoked || []).concat(u); } },
    setTimeout(fn, ms) { if (!(ms >= 3000)) setImmediate(fn); return 0; }, clearTimeout() {},
    localStorage: ls, sessionStorage: ss, window: win,
    document: { activeElement: null, getElementById: el, querySelector() { return null; }, querySelectorAll() { return []; }, scripts: [], addEventListener() {},
      createElement(tag) { const x = { tag, setAttribute() {} }; created.push(x); return x; }, head: { appendChild() {} } },
    location: { hash: opt.hash || '', reload() {} },
    history: { replaceState(a, b, u) { ctx.location.hash = u; } },
    AtsCalc: CALC,
    fetch(url, o) {
      fetches.push({ url, opt: o, body: JSON.parse(o.body) });
      const r = (opt.stf || (() => ({ ok: true })))(JSON.parse(o.body));
      if (r === 'NET') return Promise.reject(new Error('通信の失敗'));
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(typeof r === 'string' ? r : JSON.stringify(r)) });
    }
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx, { filename: 'ats.html（切り出し）' });
  const toasts = [], asks = [];
  ctx.toast = (m) => toasts.push(String(m));
  ctx.openDlg_ = (o) => { asks.push(o); return Promise.resolve(opt.answer === undefined ? (o.collect ? null : true) : opt.answer); };
  /* 書く RPC の並び。起動の時に読む定着面談の記録（ats_follow_list・読むだけ・2026-12-12）は rpcAll で見る */
  const rpcAll = () => log.filter((x) => x.kind === 'rpc');
  const rpcs = () => rpcAll().filter((x) => x.name !== 'ats_follow_list');
  const reads = () => log.filter((x) => x.kind === 'table');
  const stores = () => log.filter((x) => x.kind === 'storage');
  return { ctx, ls, ss, writes, log, fetches, created, el, els, toasts, asks, rpcs, rpcAll, reads, stores, db };
}
const UID = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const NOW_ISO = new Date().toISOString();
function app(o) {
  return Object.assign({ id: UID(1), no: 1, name: '甲野 一郎', kana: 'コウノ イチロウ', gender: 'M', birth_date: '1990-04-01', received_on: CALC.todayJST(), sources: ['紹介'], jobs: ['介護職'],
    phones: [{ num: '000-0000-0001', label: '' }], email: 'x@example.com', wish_text: '夜勤なしの希望', cond_text: '架空の条件', note_text: '架空の備考', stage: 'prep', rev: 3, start_on: CALC.addDays(CALC.todayJST(), 10),
    prep: { employmentType: 'part', workStyle: 'part_ded', sites: { facility: true }, primarySite: 'facility' }, staff_id: null, staff_pending_at: null, created_at: NOW_ISO, first_contact_at: NOW_ISO }, o || {});
}
const ENUMS = { employmentType: [{ code: 'regular', label: '正社員' }, { code: 'part', label: 'パート' }], qualCodes: [{ code: 'cw', label: '介護福祉士' }] };
/* 開いた状態を作る（読み込み済み・詳細を開いた） */
async function opened(opt) {
  const L = load(Object.assign({ tables: { ats_applicants: [opt && opt.row || app()], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] } }, opt || {}));
  await L.ctx.boot_(); await settle();
  L.ctx.curId = (opt && opt.row || app()).id;
  L.ctx.enums = ENUMS; L.ctx.enumsState = 'ok';
  return L;
}
const LIST0 = (b) => b.action === 'list' ? { ok: true, rows: [] } : { ok: true };
const stfCalls = (L) => L.fetches.map((f) => f.body.action);
const bodiesOf = (L, act) => L.fetches.filter((f) => f.body.action === act).map((f) => f.body);
const regMsg = (L, id) => String(L.ctx.reg[id || UID(1)] && L.ctx.reg[id || UID(1)].msg || '');

(async () => {
  group('1. 現場端末では通信0');
  {
    const L = load({ role: 'field' });
    const r = await L.ctx.boot_(); await settle();
    t('現場端末: 起動は field で止まる', r === 'field', r);
    t('現場端末: データベース・RPC・ログインの確かめ・職員マスタのどれも呼ばない', L.log.length === 0 && L.fetches.length === 0, { log: L.log.length, fetch: L.fetches.length });
    t('現場端末: ログインの部品を読み込まない（script を作らない）', L.created.length === 0, L.created.length);
    t('現場端末: 案内を出し、アプリの欄は隠したまま', !L.els['a-gate'].hidden && /事務所のパソコン/.test(L.els['a-gate'].innerHTML) && L.els['a-app'].hidden);
    t('現場端末: 端末に何も書かない', L.writes.length === 0, L.writes);
  }

  group('2. 管理者＋2段階認証でない時は案内だけ');
  for (const [label, st] of [['ログインしていない', { status: 'signed_out' }], ['管理者で6桁が未入力', { status: 'mfa_verify' }], ['事務所の役割', { status: 'ok', role: 'office', mfa: false }], ['管理者でも2段階認証なし', { status: 'ok', role: 'admin', mfa: false }]]) {
    const L = load({ status: st });
    const r = await L.ctx.boot_(); await settle();
    t(label + ': 案内だけ（アプリの欄は隠したまま・応募者を読まない・RPC なし）', r === 'gate' && L.els['a-app'].hidden && !L.els['a-gate'].hidden && L.reads().length === 0 && L.rpcs().length === 0, { r, reads: L.reads().length });
  }
  {
    const L = load({ tables: { ats_applicants: [app()] } });
    const r = await L.ctx.boot_(); await settle();
    t('管理者＋2段階認証: 読み込んでアプリの欄を出す', r === 'app' && !L.els['a-app'].hidden && L.els['a-gate'].hidden && L.ctx.apps.length === 1, r);
    t('読むのは応募者・面接・設定と、保管期限で消した記録（操作記録・人数と件数だけ）だけ（職員の一覧は読まない・表から読む・RPC は定着面談の記録を読む ats_follow_list だけ）', L.reads().map((x) => x.table).sort().join() === 'ats_applicants,ats_interviews,ats_settings,audit_log' && L.rpcs().length === 0 && L.rpcAll().map((x) => x.name).join() === 'ats_follow_list', { reads: L.reads().map((x) => x.table), rpc: L.rpcAll().map((x) => x.name) });
    t('起動では職員マスタへ送らない', L.fetches.length === 0);
  }

  group('3. 危険な値は文字のまま');
  {
    const BAD = '<img src=x onerror=alert(1)>"><script>alert(2)</script>';
    const L = await opened({ row: app({ name: BAD, jobs: [BAD], sources: [BAD], wish_text: BAD, note_text: BAD, address: BAD, stage: 'applied', reply_due: BAD, legacy_no: BAD }) });
    L.ctx.ivs = [{ id: UID(9), applicant_id: UID(1), round: 1, held_at: new Date(Date.now() + 3600000).toISOString(), place: BAD, interviewers: [BAD], memo: BAD }];
    L.ctx.staffNames = [BAD];
    const outs = [L.ctx.boardHtml_(), L.ctx.detailHtml_(L.ctx.rowById_(UID(1)))];
    L.ctx.showEnded = true; outs.push(L.ctx.boardHtml_());
    L.ctx.paintSched_(); outs.push(L.els['p-sched'].innerHTML);
    outs.push(L.ctx.printSchedHtml_(), L.ctx.printSheetHtml_(UID(9)));
    L.ctx.evalCtx = { iv: L.ctx.ivs[0], mine: [], who: BAD, row: null, scores: {}, overall: null, comment: BAD, peek: [{ interviewer: BAD, overall: 3, scores: {}, comment: BAD, status: 'submitted' }], msg: BAD };
    outs.push(L.ctx.evalHtml_());
    L.ctx.importPlan = CALC.planImport('氏名,受付日,経路\n"' + BAD.replace(/"/g, '""') + '",2026/10/01,x', CALC.todayJST(), CALC.DEFAULT_SETTINGS, []);
    L.ctx.paintImport_(); outs.push(L.els['p-import'].innerHTML);
    L.ctx.apps[0].retain_until = '2000-01-01'; L.ctx.apps[0].stage = 'lost'; L.ctx.paintExpire_(); outs.push(L.els['p-expire'].innerHTML);
    const all = outs.join('\n');
    t('img・script の要素が生まれない（すべて &lt; になる）', !/<img|<script/i.test(all), (all.match(/<(img|script)[^>]*/gi) || []).slice(0, 3));
    t('タグの中に onerror= が入らない（属性の値の中は " で閉じられないので数えない）', !/<[^>]*onerror=/i.test(all.replace(/"[^"]*"/g, '""')), (all.replace(/"[^"]*"/g, '""').match(/<[^>]*onerror=[^>]*>/i) || [])[0]);
    t('値は文字として残る', (all.match(/&lt;img src=x onerror=alert\(1\)&gt;/g) || []).length >= 8, (all.match(/&lt;img/g) || []).length);
  }

  group('4. タブの復元と端末に残すもの');
  {
    let L = load({ hash: '#dash' }); L.ctx.restoreUi_();
    t('hash の既知の名前を使う', L.ctx.tab === 'dash');
    L = load({ hash: '#zzz', local: { ats_view: 'import' } }); L.ctx.restoreUi_();
    t('知らない hash は端末の控えへ', L.ctx.tab === 'import');
    L = load({ hash: '', local: { ats_view: '<x>' } }); L.ctx.restoreUi_();
    t('控えも知らない名前なら選考へ', L.ctx.tab === 'board');
    L = await opened();
    L.ctx.setTab_('expire');
    t('タブを変えると hash と ats_view に入る', L.ctx.location.hash === '#expire' && L.ls.m.get('ats_view') === 'expire');
    L.ctx.setTab_('evil');
    t('知らないタブの名前は選考にする', L.ctx.tab === 'board');
    L.ctx.filter = { job: '介護職', src: '' }; L.ctx.saveFilter_();
    L.ctx.openDetail_(UID(1)); await settle();
    L.ctx.saveOpen_('甲野 一郎');
    const keys = [...new Set(L.writes.filter((w) => w[1] === 'set').map((w) => w[0] + ':' + w[2]))].sort();
    t('端末に書くのは ats_view・ats_open・ats_filter と、メニューの札の ats_menu_due（期限の日付だけ）だけ', keys.join() === ['local:ats_menu_due', 'local:ats_view', 'session:ats_filter', 'session:ats_open'].join(), keys);
    t('開いている応募者の控えは id の形の時だけ（氏名は書かない）', !L.writes.some((w) => /甲野/.test(w[3] || '')), L.writes.filter((w) => w[2] === 'ats_open'));
    t('応募者の情報（氏名・希望・電話・メール）を端末に書かない', !L.writes.some((w) => /甲野|夜勤なし|000-0000-0|example/.test(w[3] || '')), L.writes);
  }

  group('5. 職員マスタへの登録（「登録しました」と偽らない）');
  const pendOk = (a) => ({ ok: true, row: Object.assign(app(), { staff_pending_at: new Date().toISOString(), staff_req_id: a.p_req_id, staff_sent_key: a.p_sent_key, rev: 4 }) });
  const markOk = (a) => ({ ok: true, row: Object.assign(app(), { staff_id: a.p_staff_id, stage: 'hired', rev: 5 }) });
  const clearOk = () => ({ ok: true, row: Object.assign(app(), { staff_pending_at: null, rev: 6 }) });
  {
    const L = await opened({ rpc: { ats_mark_staff_pending: pendOk, ats_mark_staff: markOk }, stf: (b) => b.action === 'bulkSave' ? { ok: true, created: [{ tempId: 'ats1', id: 'S0101', rev: 1 }] } : { ok: true, rows: [] } });
    const r = await L.ctx.regStart_(); await settle();
    const names = L.rpcs().map((x) => x.name);
    t('ok で職員IDを受け取った → 控えてから「登録しました」', r === 'ok' && names.join() === 'ats_mark_staff_pending,ats_mark_staff' && regMsg(L) === '登録しました。' && L.ctx.rowById_(UID(1)).staff_id === 'S0101', { r, names, msg: regMsg(L) });
    t('確認の窓を先に出す（本人希望などの文章は送らない旨）', L.asks.length === 1 && /本人希望などの文章は送りません/.test(L.asks[0].lines.join()) && /職員マスタの欄/.test(L.asks[0].bodyHtml));
    const b = bodiesOf(L, 'bulkSave')[0], f = L.fetches.find((x) => x.body.action === 'bulkSave');
    t('送り方は職員マスタと同じ（POST・本文は JSON の文字列・redirect follow・Content-Type を足さない）', f.opt.method === 'POST' && typeof f.opt.body === 'string' && f.opt.redirect === 'follow' && !f.opt.headers && f.url === STF_URL, f.opt);
    t('本文: action・token・creates[{tempId,fields}]・reqId（保留の印と同じ番号）', b.action === 'bulkSave' && b.token === 'tok-kakuu' && b.creates.length === 1 && b.creates[0].tempId && b.creates[0].fields.name === '甲野 一郎' && /^[0-9a-f]{32}$/.test(b.reqId) && b.reqId === L.rpcs()[0].args.p_req_id, b);
    t('本人希望・条件・備考・メールの文章を送らない', !/夜勤なし|架空の条件|架空の備考|example\.com/.test(JSON.stringify(b)));
    t('保留の印（送る内容の指紋）を送る前に保存', L.log.findIndex((x) => x.name === 'ats_mark_staff_pending') >= 0 && L.rpcs()[0].args.p_sent_key === CALC.sentKey(b.creates[0].fields));
  }
  {
    const L = await opened({ rpc: { ats_mark_staff_pending: () => ({ ok: false, conflict: true, row: app({ rev: 9 }) }) }, stf: LIST0 });
    const r = await L.ctx.regStart_(); await settle();
    t('保留の印を保存できない → 職員マスタへ送らない', r === 'nomark' && bodiesOf(L, 'bulkSave').length === 0 && !/登録しました/.test(regMsg(L)), { r, f: L.fetches.length });
  }
  {
    const L = await opened({ rpc: { ats_mark_staff_pending: () => ({ __error: { message: 'Failed to fetch' } }) }, stf: LIST0 });
    const r = await L.ctx.regStart_(); await settle();
    t('保留の印の保存が通信で失敗 → 送らない', r === 'nomark' && bodiesOf(L, 'bulkSave').length === 0);
  }
  {
    const L = await opened({ rpc: { ats_mark_staff_pending: pendOk, ats_clear_staff_pending: clearOk }, stf: (b) => b.action === 'list' ? { ok: true, rows: [] } : ({ ok: false, error: '合言葉が違います' }) });
    const r = await L.ctx.regStart_(); await settle();
    t('ok:false（partial なし）→ 保留を外して「登録できませんでした（理由）」', r === 'ng' && L.rpcs().map((x) => x.name).join() === 'ats_mark_staff_pending,ats_clear_staff_pending' && /^登録できませんでした（合言葉が違います）/.test(regMsg(L)), { r, m: regMsg(L) });
  }
  for (const [label, stf] of [['応答なし（通信の失敗）', () => 'NET'], ['読めない応答', () => '<html>'], ['FLUSH_FAIL_MSG', () => ({ ok: false, error: FLUSH })],
    ['処理中（inProgress）', () => ({ ok: false, inProgress: true, error: '処理中' })], ['partial で id なし', () => ({ ok: false, partial: true, created: [] })],
    ['partial で id あり', () => ({ ok: false, partial: true, created: [{ id: 'S0102' }], error: FLUSH })], ['ok なのに id なし', () => ({ ok: true, created: [] })]]) {
    const L = await opened({ rpc: { ats_mark_staff_pending: pendOk }, stf: (b) => b.action === 'bulkSave' ? stf() : { ok: true, rows: [] } });
    const r = await L.ctx.regStart_(); await settle();
    const html = L.ctx.regHtml_(L.ctx.rowById_(UID(1)));
    t(label + ' → 「確かめ中」（保留は外さない・控えない・登録しましたと言わない）', r === 'unsure' && !L.rpcs().some((x) => x.name === 'ats_clear_staff_pending' || x.name === 'ats_mark_staff') && !/登録しました/.test(regMsg(L) + html) && /確かめ中/.test(html) && /data-act="reg-check"/.test(html) && !/data-act="reg-start"/.test(html), { r, m: regMsg(L) });
  }
  {
    const L = await opened({ row: app({ staff_pending_at: new Date().toISOString() }) });
    t('2回押し: 保留の印がある間は登録のボタンを出さず、押しても送らない', !/data-act="reg-start"/.test(L.ctx.regHtml_(L.ctx.rowById_(UID(1)))) && (await L.ctx.regStart_()) === 'blocked' && L.fetches.filter((f) => f.body.action === 'bulkSave').length === 0);
    const L2 = await opened({ row: app({ staff_id: 'S0001', stage: 'hired' }) });
    t('登録済みは「✓ 登録済み」とリンクだけ（ボタンなし）', /✓ 登録済み/.test(L2.ctx.regHtml_(L2.ctx.rowById_(UID(1)))) && !/reg-start/.test(L2.ctx.regHtml_(L2.ctx.rowById_(UID(1)))) && (await L2.ctx.regStart_()) === 'blocked');
    let release; const gate = new Promise((r) => { release = r; });
    const L3 = await opened({ rpc: { ats_mark_staff_pending: pendOk, ats_mark_staff: markOk }, stf: () => gate.then(() => ({ ok: true, created: [{ id: 'S0103' }] })) });
    L3.ctx.fetch = function (u, o) { L3.fetches.push({ url: u, opt: o, body: JSON.parse(o.body) }); if (JSON.parse(o.body).action === 'list') return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('{"ok":true,"rows":[]}') }); return gate.then(() => ({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({ ok: true, created: [{ id: 'S0103' }] })) })); };
    const p1 = L3.ctx.regStart_(); await settle();
    const r2 = await L3.ctx.regStart_();
    release(); await p1; await settle();
    t('2回押し: 送っている間の2回目は送らない', r2 === 'blocked' || r2 === 'busy', r2);
    t('2回押し: 職員マスタへの送信は1回だけ', L3.fetches.filter((f) => f.body.action === 'bulkSave').length === 1);
  }
  group('5b. 職員マスタを読み直して確かめる');
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const LIST1 = [{ id: 'S0201', name: '甲野　一郎', hireDate: app().start_on, birthDate: '1990-04-01' }];
  {
    const L = await opened({ row: app({ staff_pending_at: ago(1), staff_req_id: 'a'.repeat(32) }), rpc: { ats_mark_staff: markOk }, stf: (b) => b.action === 'list' ? { ok: true, rows: LIST1 } : { ok: true } });
    const r = await L.ctx.regCheck_(UID(1), false); await settle();
    t('1件見つかった → 控えて「登録を確かめました」', r === 'ok' && L.rpcs().map((x) => x.name).join() === 'ats_mark_staff' && L.rpcs()[0].args.p_staff_id === 'S0201' && /登録を確かめました/.test(regMsg(L)), { r, m: regMsg(L) });
    t('確かめは list を読むだけ（書く送信をしない）', stfCalls(L).join() === 'list');
  }
  {
    const L = await opened({ row: app({ staff_pending_at: ago(2), staff_req_id: 'b'.repeat(32) }), stf: (b) => b.action === 'list' ? { ok: true, rows: [] } : { ok: true } });
    const r = await L.ctx.regCheck_(UID(1), false); await settle();
    t('0件・送ってから8分未満 → 待つ（保留を外さない・送り直さない）', r === 'wait' && L.rpcs().length === 0 && /分ほど待って/.test(regMsg(L)) && !/登録しました/.test(regMsg(L)), { r, m: regMsg(L) });
  }
  {
    const REQ = 'c'.repeat(32);
    const L = await opened({ row: app({ staff_pending_at: ago(9), staff_req_id: REQ, staff_sent_key: CALC.sentKey(CALC.buildStaffCreate(app(), ENUMS).fields) }),
      rpc: { ats_clear_staff_pending: clearOk, ats_mark_staff_pending: pendOk, ats_mark_staff: markOk },
      stf: (b) => b.action === 'list' ? { ok: true, rows: [] } : { ok: true, created: [{ id: 'S0301' }] } });
    const r = await L.ctx.regCheck_(UID(1), false); await settle();
    t('0件・8分以上 → 保留を外し（自分の受付番号を添える）「同じ受付番号で送り直す」を出す', r === 'absent' && L.rpcs().map((x) => x.name).join() === 'ats_clear_staff_pending' && L.rpcs()[0].args.p_req_id === REQ && /data-act="reg-resend"/.test(L.ctx.regHtml_(L.ctx.rowById_(UID(1)))) && !/登録しました/.test(regMsg(L)), { r, m: regMsg(L) });
    const r2 = await L.ctx.regResend_(); await settle();
    const b = bodiesOf(L, 'bulkSave')[0];
    t('送り直しは同じ受付番号（保留の印も同じ番号）', r2 === 'ok' && b && b.reqId === REQ && L.rpcs().find((x) => x.name === 'ats_mark_staff_pending').args.p_req_id === REQ, { r2, req: b && b.reqId });
    t('送り直しも送る前に職員マスタの一覧で照合する', stfCalls(L).filter((x) => x === 'list').length === 2 && stfCalls(L).indexOf('bulkSave') > stfCalls(L).lastIndexOf('list'));
  }
  for (const [label, listRes, want] of [['送り直しの前の照合で1人見つかった → 送らずにつなぐ窓', { ok: true, rows: [{ id: 'S0401', name: '甲野 一郎', hireDate: app().start_on, birthDate: '1990-04-01' }] }, 'cancel'],
    ['送り直しの前の照合で2人以上 → 送らない', { ok: true, rows: [{ id: 'S0401', name: '甲野 一郎', hireDate: app().start_on, birthDate: '1990-04-01' }, { id: 'S0402', name: '甲野 一郎', hireDate: app().start_on, birthDate: '1990-04-01' }] }, 'many'],
    ['送り直しの前の照合で一覧を読めない → 送らない', 'NET', 'nolist']]) {
    const REQ = 'g'.repeat(32);
    let n = 0;
    const L = await opened({ answer: false, row: app({ staff_pending_at: ago(9), staff_req_id: REQ }), rpc: { ats_clear_staff_pending: clearOk, ats_mark_staff_pending: pendOk },
      stf: (b) => { if (b.action !== 'list') return { ok: true, created: [{ id: 'S0999' }] }; n++; return n === 1 ? { ok: true, rows: [] } : listRes; } });
    await L.ctx.regCheck_(UID(1), false); await settle();
    const r2 = await L.ctx.regResend_(); await settle();
    t(label, r2 === want && bodiesOf(L, 'bulkSave').length === 0 && !L.rpcs().some((x) => x.name === 'ats_mark_staff_pending'), { r2 });
  }
  {
    const L = await opened({ row: app({ staff_pending_at: ago(9), staff_req_id: 'h'.repeat(32) }), rpc: { ats_clear_staff_pending: () => ({ ok: false, reason: 'other_send' }) }, stf: LIST0 });
    const reads0 = L.reads().length;
    const r = await L.ctx.regCheck_(UID(1), false); await settle();
    t('保留を外す時に reason:other_send → 「ほかの画面で送り直しています。読み直しました」と出して読み直す（送り直しは出さない）', r === 'other_send' && /ほかの画面で送り直しています。読み直しました/.test(regMsg(L)) && L.reads().length > reads0 && !L.ctx.reg[UID(1)].resend, { r, m: regMsg(L) });
  }
  {
    const L = await opened({ row: app({ staff_pending_at: ago(9), staff_req_id: 'd'.repeat(32), staff_sent_key: 'old-key' }),
      rpc: { ats_clear_staff_pending: clearOk, ats_mark_staff_pending: pendOk, ats_mark_staff: markOk }, stf: (b) => b.action === 'list' ? { ok: true, rows: [] } : { ok: true, created: [{ id: 'S0302' }] } });
    await L.ctx.regCheck_(UID(1), false); await settle();
    await L.ctx.regResend_(); await settle();
    t('入職準備の中身が変わっていれば新しい番号で送る（前の答えを返されないように）', bodiesOf(L, 'bulkSave')[0].reqId !== 'd'.repeat(32));
  }
  {
    const L = await opened({ row: app({ staff_pending_at: ago(9), staff_req_id: 'e'.repeat(32) }), stf: (b) => b.action === 'list' ? { ok: true, rows: LIST1.concat([Object.assign({}, LIST1[0], { id: 'S0202' })]) } : { ok: true } });
    const r = await L.ctx.regCheck_(UID(1), false); await settle();
    t('2件以上 → 止めて「職員マスタで確かめてください」（控えない・外さない）', r === 'many' && L.rpcs().length === 0 && /職員マスタで確かめてください/.test(regMsg(L)), { r, m: regMsg(L) });
  }
  {
    const L = await opened({ row: app({ staff_pending_at: ago(9) }), stf: () => 'NET' });
    const r = await L.ctx.regCheck_(UID(1), false); await settle();
    t('一覧を読めない → 確かめ中のまま（外さない）', r === 'error' && L.rpcs().length === 0 && !/登録しました/.test(regMsg(L)));
  }
  {
    const L = await opened({ local: { stfm_cfg: '' } });
    L.ctx.enums = null; L.ctx.enumsState = 'idle';
    await L.ctx.loadEnums_();
    t('職員マスタの接続先が無い → 「職員マスタの接続先が見つかりません（接続設定）」・登録のボタンは押せない', L.ctx.enumsState === 'nocfg' && /職員マスタの接続先が見つかりません（接続設定）/.test(L.ctx.regHtml_(L.ctx.rowById_(UID(1)))) && !/data-act="reg-start"/.test(L.ctx.regHtml_(L.ctx.rowById_(UID(1)))) && L.fetches.length === 0);
    const L2 = await opened({ row: app({ prep: { workStyle: 'part_ded', sites: { facility: true }, primarySite: 'facility' }, start_on: null }) });
    const h = L2.ctx.regHtml_(L2.ctx.rowById_(UID(1)));
    t('必須がそろうまでボタンは無効・「あと2項目（雇用形態・入職日）」', /あと2項目（雇用形態・入職日）/.test(h) && /data-act="reg-start" disabled/.test(h), h.slice(0, 300));
  }

  group('5b2. 外すかどうかは、その場で読み直した行の印で決める（最終の指摘）');
  /* 画面B（古い控えの行を持つ）が開いた時、データベースの今の行を偽物で差し替える */
  const dbNow = (L, rowFn) => { L.db.from = ((orig) => (tb) => { const b = orig(tb); if (tb === 'ats_applicants' && b) { const th = b.then; b.then = (ok, ng) => { const o = b.ops.find((x) => x[0] === 'eq'); if (!o) return th.call(b, ok, ng); L.log.push({ kind: 'table', table: tb, ops: b.ops }); return Promise.resolve({ data: [rowFn()].filter(Boolean), error: null }).then(ok, ng); }; } return b; })(L.db.from.bind(L.db)); };
  {
    const REQ = 'k'.repeat(32), OLD = ago(9), NEW = ago(1);
    /* 偽のデータベースの今の印。ats_clear_staff_pending は受付番号と時刻の両方が今の印と同じ時だけ外す */
    const cur = { req: REQ, at: NEW };
    const clears = [];
    const L = await opened({ row: app({ staff_pending_at: OLD, staff_req_id: REQ }), stf: LIST0,
      rpc: { ats_clear_staff_pending: (a) => { clears.push(a); return (a.p_req_id === cur.req && a.p_pending_at === cur.at) ? clearOk() : { ok: false, reason: 'other_send' }; } } });
    dbNow(L, () => app({ staff_pending_at: cur.at, staff_req_id: cur.req }));
    L.ctx.curId = ''; L.ctx.reg = {};
    await L.ctx.openDetail_(UID(1)); await settle(60);
    t('画面Aが同じ番号で送り直して印の時刻が新しくなった後、古い控えの画面Bが開いても外さない（読み直して8分未満＝待つ）', clears.length === 0 && /分ほど待って/.test(regMsg(L)) && L.ctx.rowById_(UID(1)).staff_pending_at === NEW, { clears, m: regMsg(L) });
    cur.at = ago(10);
    const L2 = await opened({ row: app({ staff_pending_at: OLD, staff_req_id: REQ }), stf: LIST0,
      rpc: { ats_clear_staff_pending: (a) => { clears.push(a); return (a.p_req_id === cur.req && a.p_pending_at === NEW) ? clearOk() : { ok: false, reason: 'other_send' }; } } });
    dbNow(L2, () => app({ staff_pending_at: cur.at, staff_req_id: cur.req }));
    const r2 = await L2.ctx.regCheck_(UID(1), true); await settle();
    const c2 = clears[clears.length - 1];
    t('外す時は読み直した行の受付番号と時刻をそのまま渡す（{p_id, p_req_id, p_pending_at}）', c2 && Object.keys(c2).sort().join() === 'p_id,p_pending_at,p_req_id' && c2.p_req_id === REQ && c2.p_pending_at === cur.at, c2);
    t('データベースの印と合わない（その間に送り直された）→ other_send の文言で読み直す・送り直しは出さない', r2 === 'other_send' && /ほかの画面で送り直しています。読み直しました/.test(regMsg(L2)) && !L2.ctx.reg[UID(1)].resend, { r2, m: regMsg(L2) });
  }
  {
    /* データベースの時刻はマイクロ秒まで持つ。読んだ文字列をそのまま渡す（Date に通すとマイクロ秒が落ちて一致しない） */
    const d = new Date(Date.now() - 10 * 60000), MICRO = d.toISOString().slice(0, 19) + '.123456+00:00';
    const got = [];
    const L = await opened({ row: app({ staff_pending_at: MICRO, staff_req_id: 'n'.repeat(32) }), stf: LIST0, rpc: { ats_clear_staff_pending: (x) => { got.push(x); return x.p_pending_at === MICRO ? clearOk() : { ok: false, reason: 'other_send' }; } } });
    dbNow(L, () => app({ staff_pending_at: MICRO, staff_req_id: 'n'.repeat(32) }));
    const r = await L.ctx.regCheck_(UID(1), false); await settle();
    t('印の時刻はマイクロ秒つきの文字列のまま渡す（作り直さない）', r === 'absent' && got.length === 1 && got[0].p_pending_at === MICRO, { r, got });
  }
  {
    /* other_send が続いても、読み直し→開く→自動の確かめ…を繰り返さない */
    let n = 0;
    const L = await opened({ row: app({ staff_pending_at: ago(9), staff_req_id: 'p'.repeat(32) }), stf: LIST0, rpc: { ats_clear_staff_pending: () => { n++; return { ok: false, reason: 'other_send' }; } } });
    L.ctx.saveOpen_(UID(1));
    L.ctx.curId = ''; L.ctx.reg = {};
    await L.ctx.openDetail_(UID(1)); await settle(120);
    t('other_send の後の読み直しでは、開いた時の自動の確かめを走らせない（外す呼び出しは1回だけ）', n === 1, n);
  }
  {
    const L = await opened({ row: app({ staff_pending_at: ago(9), staff_req_id: 'm'.repeat(32) }), stf: LIST0, rpc: { ats_clear_staff_pending: clearOk } });
    dbNow(L, () => app({ staff_pending_at: null, staff_req_id: null }));
    const r = await L.ctx.regCheck_(UID(1), false); await settle();
    t('読み直した行に印が無い → 外さず、印の無い表示に直す', r === 'cleared' && !L.rpcs().length && !L.ctx.rowById_(UID(1)).staff_pending_at && /data-act="reg-start"/.test(L.ctx.regHtml_(L.ctx.rowById_(UID(1)))), { r });
    const L2 = await opened({ row: app({ staff_pending_at: ago(9) }), stf: LIST0, rpc: { ats_clear_staff_pending: clearOk } });
    dbNow(L2, () => app({ staff_pending_at: null, staff_id: 'S0700', stage: 'hired' }));
    const r2 = await L2.ctx.regCheck_(UID(1), false); await settle();
    t('読み直した行に職員IDがある → 外さず「登録済み」に直す', r2 === 'registered' && !L2.rpcs().length && /✓ 登録済み/.test(L2.ctx.regHtml_(L2.ctx.rowById_(UID(1)))), { r2 });
  }

  group('5c. 確かめ中は送った中身を直させない（反証レビュー 2026-10-26）');
  {
    const PEND = app({ staff_pending_at: ago(1), staff_req_id: 'f'.repeat(32) });
    const L = await opened({ row: PEND, rpc: { ats_put: () => ({ ok: false, reason: 'pending', row: PEND }), ats_set_stage: () => ({ ok: false, reason: 'pending', row: PEND }) }, stf: LIST0 });
    const h = L.ctx.detailHtml_(L.ctx.rowById_(UID(1)));
    const dis = (id) => new RegExp('id="' + id + '"[^>]*disabled').test(h);
    t('氏名・カナ・生年月日・性別・職種・電話・住所・入職予定日は入力できない', ['f-name', 'f-kana', 'f-birth', 'f-gender', 'f-jobs', 'f-phones', 'f-addr', 'f-start'].every(dis), ['f-name', 'f-kana', 'f-birth', 'f-gender', 'f-jobs', 'f-phones', 'f-addr', 'f-start'].filter((x) => !dis(x)));
    t('受付日・本人希望などは入力できる', !dis('f-recv') && !dis('f-wish') && !dis('f-email'));
    t('入職準備は全部入力できない（項目の枠ごと止める）', /<fieldset class="lockfs" disabled>/.test(h));
    t('「職員マスタへの登録を確かめ中のため直せません」と出す', /職員マスタへの登録を確かめ中のため直せません/.test(h));
    t('［終わりにする…］を出さない', !/data-act="end"/.test(h));
    L.ctx.readBasic_ = () => ({ id: UID(1), name: '別の名前', kana: 'x', gender: 'F', jobs: ['別の職種'], birth_date: '1991-01-01', phones: [], address: 'x', start_on: '2030-01-01', received_on: '2026-10-01', wish_text: '架空', email: null });
    const r = await L.ctx.saveBasic_(); await settle();
    const put = L.rpcs().find((x) => x.name === 'ats_put');
    t('確かめ中の保存は、直せない項目を送らない', put && ['name', 'kana', 'gender', 'birth_date', 'jobs', 'phones', 'address', 'start_on', 'prep'].every((k) => !(k in put.args.p_row)) && put.args.p_row.received_on === '2026-10-01', put && Object.keys(put.args.p_row));
    t('ats_put が reason:pending → 同じ文言', r === 'pending');
    const before = L.rpcs().length;
    t('入職準備の保存は送らない', (await L.ctx.savePrep_()) === 'pending' && L.rpcs().length === before);
    t('同じ受付番号の送り直しは確かめ中には出せない（保留を外した後だけ）', (await L.ctx.regResend_()) === 'blocked' && (await L.ctx.regStart_()) === 'blocked');
    await L.ctx.moveStage_(UID(1), 'offer', '', '', false); await settle();
    t('段階を動かして reason:pending → 文言を出す', /確かめ中のため直せません/.test(L.els['a-msg'].textContent));
    const old = L.ctx.apps[0]; L.ctx.apps = [old, app({ id: UID(2), stage: 'lost', retain_until: '2000-01-01', staff_pending_at: NOW_ISO }), app({ id: UID(3), stage: 'lost', retain_until: '2000-01-01' })];
    L.ctx.paintExpire_();
    const ex = L.els['p-expire'].innerHTML;
    t('保管期限の一覧: 確かめ中の方には✔を出さない', !ex.includes('data-exp="' + UID(2) + '"') && ex.includes('data-exp="' + UID(3) + '"') && /登録を確かめ中/.test(ex));
    L.ctx.expireSel = { [UID(2)]: true, [UID(3)]: true };
    L.asks.length = 0;
    await L.ctx.runPurge_(); await settle();
    const pg = L.rpcs().find((x) => x.name === 'ats_purge');
    t('消す時も確かめ中の方を入れない', pg && JSON.stringify(pg.args.p_ids) === JSON.stringify([UID(3)]), pg && pg.args);
    const L9 = await opened({ rpc: { ats_purge: () => ({ ok: true, deleted: 1, skipped_pending: 2 }) } });
    L9.ctx.apps = [app({ id: UID(3), stage: 'lost', retain_until: '2000-01-01' })]; L9.ctx.expireSel = { [UID(3)]: true };
    await L9.ctx.runPurge_(); await settle();
    t('削除の結果に skipped_pending が1件以上 → 「確かめ中の n件は消しませんでした」を添える', /1件を消しました。確かめ中の2件は消しませんでした。/.test(L9.els['a-msg'].textContent), L9.els['a-msg'].textContent);
  }
  {
    const L = load({ row: null, tables: { ats_applicants: [app({ staff_pending_at: ago(1) })], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
      rpc: { ats_mark_staff: markOk }, stf: (b) => b.action === 'list' ? { ok: true, rows: LIST1 } : { ok: true }, session: { ats_open: UID(1) } });
    await L.ctx.boot_(); await settle(60);
    t('開き直した時は先に照合する（送った時の値＝確かめ中は変わらない値で）', L.ctx.curId === UID(1) && stfCalls(L).indexOf('list') >= 0 && stfCalls(L).indexOf('bulkSave') < 0 && L.rpcs().some((x) => x.name === 'ats_mark_staff' && x.args.p_staff_id === 'S0201'), { f: stfCalls(L), r: L.rpcs().map((x) => x.name) });
  }
  group('5d. 送る前に職員マスタの一覧で同じ方を探す');
  {
    const L = await opened({ rpc: { ats_mark_staff: markOk }, stf: (b) => b.action === 'list' ? { ok: true, rows: LIST1 } : { ok: true, created: [{ id: 'S0999' }] } });
    const r = await L.ctx.regStart_(); await settle();
    t('1件いる → 「職員マスタにもういらっしゃいます」→ つなぐ（新しく作らない・保留の印も使わない）', r === 'ok' && /もういらっしゃいます/.test(L.asks[0].title) && bodiesOf(L, 'bulkSave').length === 0 && L.rpcs().map((x) => x.name).join() === 'ats_mark_staff' && L.rpcs()[0].args.p_staff_id === 'S0201' && /つなぎました/.test(regMsg(L)), { r, n: L.rpcs().map((x) => x.name), m: regMsg(L) });
    const L2 = await opened({ answer: false, stf: (b) => b.action === 'list' ? { ok: true, rows: LIST1 } : { ok: true } });
    t('つながないを選ぶ → 何も書かない・送らない', (await L2.ctx.regStart_()) === 'cancel' && L2.rpcs().length === 0 && bodiesOf(L2, 'bulkSave').length === 0);
    const L3 = await opened({ stf: (b) => b.action === 'list' ? { ok: true, rows: LIST1.concat([Object.assign({}, LIST1[0], { id: 'S0202' })]) } : { ok: true } });
    t('2件以上 → 止めて「職員マスタで確かめてください」', (await L3.ctx.regStart_()) === 'many' && L3.rpcs().length === 0 && bodiesOf(L3, 'bulkSave').length === 0 && /職員マスタで確かめてください/.test(regMsg(L3)));
    const L4 = await opened({ stf: () => 'NET' });
    t('一覧を読めない → 送らない（保留の印も付けない）', (await L4.ctx.regStart_()) === 'nolist' && L4.rpcs().length === 0 && bodiesOf(L4, 'bulkSave').length === 0 && !/登録しました/.test(regMsg(L4)));
    const L5 = await opened({ stf: (b) => b.action === 'list' ? { ok: true, rows: [{ id: 'S0203', name: '甲野一郎', hireDate: app().start_on, birthDate: '' }] } : { ok: true } , row: app({ birth_date: null }), rpc: { ats_mark_staff: markOk } });
    t('生年月日が無い方は氏名＋入職日で探す', (await L5.ctx.regStart_()) === 'ok' && L5.rpcs()[0].args.p_staff_id === 'S0203');
  }
  {
    const L = await opened({ rpc: { ats_mark_staff: markOk }, stf: (b) => b.action === 'list' ? { ok: true, rows: [Object.assign({ kana: 'コウノ イチロウ' }, LIST1[0])] } : { ok: true } });
    await L.ctx.regStart_(); await settle();
    const body = L.asks[0] && L.asks[0].bodyHtml || '';
    t('つなぐ窓は採用管理と職員マスタの氏名・フリガナ・生年月日・入職日を並べる', /<th>採用管理<\/th><th>職員マスタ（職員ID S0201）<\/th>/.test(body) && ['氏名', 'フリガナ', '生年月日', '入職日'].every((k) => body.includes('<td>' + k + '</td>')) && body.includes('甲野　一郎') && body.includes('甲野 一郎'), body.slice(0, 300));
    t('つなぐ直前に応募者の行を読み直す', L.reads().some((x) => x.table === 'ats_applicants' && x.ops.some((o) => o[0] === 'eq' && o[2] === UID(1))));
    const L2 = await opened({ rpc: { ats_mark_staff: markOk }, stf: (b) => b.action === 'list' ? { ok: true, rows: LIST1 } : { ok: true } });
    L2.db.from = ((orig) => (tb) => { const b = orig(tb); if (tb === 'ats_applicants') b.then = (ok, ng) => Promise.resolve({ data: [app({ name: '甲野 二郎' })], error: null }).then(ok, ng); return b; })(L2.db.from.bind(L2.db));
    const r2 = await L2.ctx.regStart_(); await settle();
    t('窓を開いた後に氏名・入職日・生年月日が変わっていた → 止めて「内容が変わりました。もう一度押してください」（つながない）', r2 === 'changed' && L2.rpcs().length === 0 && regMsg(L2) === '内容が変わりました。もう一度押してください。', { r2, m: regMsg(L2) });
    const L3 = await opened({ rpc: { ats_mark_staff_pending: pendOk, ats_mark_staff: markOk }, stf: (b) => b.action === 'list' ? { ok: true, rows: [Object.assign({}, LIST1[0], { retireDate: '2025-03-31' })] } : { ok: true, created: [{ id: 'S0501' }] } });
    const r3 = await L3.ctx.regStart_(); await settle();
    t('退職日のある職員は照合から外す（つながず新しく登録する）', r3 === 'ok' && bodiesOf(L3, 'bulkSave').length === 1 && !/もういらっしゃいます|同じ氏名/.test(L3.asks.map((x) => x.title).join()), { r3, asks: L3.asks.map((x) => x.title) });
    const L4 = await opened({ answer: false, stf: (b) => b.action === 'list' ? { ok: true, rows: [{ id: 'S0601', name: '甲野 一郎', hireDate: '2020-04-01', birthDate: '1980-01-01' }] } : { ok: true } });
    const r4 = await L4.ctx.regStart_(); await settle();
    t('氏名だけ一致する在籍の職員 → 「同じ氏名の職員がいます（入職日が違います）」と聞く・やめれば送らない', r4 === 'cancel' && L4.asks[0].title === '同じ氏名の職員がいます（入職日が違います）' && /それでも新しく登録しますか/.test(L4.asks[0].lines.join()) && bodiesOf(L4, 'bulkSave').length === 0 && L4.rpcs().length === 0, { r4 });
  }
  group('5e. すでに登録済み・開いていた行が消えた時');
  {
    const L = await opened({ rpc: { ats_mark_staff_pending: () => ({ ok: false, reason: 'registered', row: app({ staff_id: 'S0001', stage: 'hired' }) }) }, stf: LIST0 });
    const reads0 = L.reads().length;
    const r = await L.ctx.regStart_(); await settle();
    t('保留の印で reason:registered → 「すでに…登録が済んでいます」と出して読み直す（送らない）', r === 'registered' && /すでに職員マスタへの登録が済んでいます/.test(regMsg(L)) && L.reads().length > reads0 && bodiesOf(L, 'bulkSave').length === 0, { r, m: regMsg(L) });
    const L2 = await opened({ rpc: { ats_mark_staff: () => ({ ok: false, reason: 'registered' }) }, stf: (b) => b.action === 'list' ? { ok: true, rows: LIST1 } : { ok: true } });
    t('職員IDを控えて reason:registered → 同じく読み直す（控えられませんでしたと言わない）', (await L2.ctx.regStart_()) === 'registered' && !/控えられませんでした/.test(regMsg(L2)));
    const L3 = await opened({ rpc: { ats_purge: () => ({ ok: true, deleted: 1 }) } });
    L3.ctx.openDetail_(UID(1)); await settle();
    L3.db.from = ((orig) => (tb) => { const b = orig(tb); if (tb === 'ats_applicants') { b.then = (ok, ng) => Promise.resolve({ data: [], error: null }).then(ok, ng); } return b; })(L3.db.from.bind(L3.db));
    await L3.ctx.loadAll_(); await settle();
    t('読み直して開いていた方の行が消えた → 詳細の板を閉じる', L3.ctx.curId === '' && L3.els['a-pane'].hidden === true);
  }
  {
    const L = await opened();
    const h = L.ctx.detailHtml_(L.ctx.rowById_(UID(1)));
    t('入力の上限をデータベースに合わせる（氏名80・住所200・メール200・本人希望・条件・備考は2万字＝0030）', /id="f-name"[^>]*maxlength="80"/.test(h) && /id="f-addr"[^>]*maxlength="200"/.test(h) && /id="f-email"[^>]*maxlength="200"/.test(h) && ['f-wish', 'f-cond', 'f-note'].every((k) => new RegExp('id="' + k + '"[^>]*maxlength="20000"').test(h)) && /id="i-place"[^>]*maxlength="200"/.test(h));
  }

  group('6. 評価（面接官ごと・見た後は own の版）');
  {
    const IV = { id: UID(7), applicant_id: UID(1), round: 1, held_at: NOW_ISO, interviewers: ['乙川 花子', '丙山 三郎'] };
    const L = await opened({ tables: { ats_applicants: [app()], ats_evaluations: [{ id: 'e1', interview_id: UID(7), interviewer: '乙川 花子', status: 'submitted', rev: 2, scores: {}, overall: 4 }] },
      rpc: { ats_eval_put_v2: (a) => ({ ok: true, row: { id: 'e2', interview_id: UID(7), interviewer: a.p_interviewer, status: a.p_submit ? 'submitted' : 'draft', rev: 1, scores: a.p_scores, overall: a.p_overall } }),
        ats_eval_peek: (a) => (Object.keys(a).join() === 'p_interview_id' ? { ok: true, own: [{ id: 'e1', interview_id: UID(7), interviewer: '乙川 花子', status: 'submitted', rev: 3, peeked_at: NOW_ISO, scores: {} }], rows: [{ interviewer: '丁田 四郎', status: 'submitted', overall: 5, scores: {}, edited_after_peek: true }] } : { ok: false }),
        ats_eval_status: () => ({ ok: true, submitted: 1, drafts: 0, interviewers: 2 }) } });
    L.ctx.ivs = [IV];
    await L.ctx.openEval_(UID(7)); await settle();
    t('開いた時は、まだ入れていない面接官を選ぶ', L.ctx.evalCtx.who === '丙山 三郎' && L.ctx.evalCtx.row === null);
    L.ctx.evalCtx.overall = 3;
    await L.ctx.saveEval_(false); await settle();
    const put = L.rpcs().find((x) => x.name === 'ats_eval_put_v2');
    t('保存は面接官の名前（p_interviewer）つき・新しい行は版なし', put && put.args.p_interviewer === '丙山 三郎' && put.args.p_rev === null && put.args.p_submit === false, put && put.args);
    t('提出は全部の点が要る（足りなければ送らない）', (await L.ctx.saveEval_(true)) === false && L.rpcs().filter((x) => x.name === 'ats_eval_put_v2').length === 1);
    await L.ctx.evalSwitch_('乙川 花子'); await settle();
    t('面接官を選び直すと、その面接官の行を使う', L.ctx.evalCtx.row && L.ctx.evalCtx.row.id === 'e1');
    await L.ctx.peekEval_(); await settle();
    t('ほかの評価を見る → 提出済みだけ出し、自分の行は own の版にする', L.ctx.evalCtx.peek.length === 1 && L.ctx.evalCtx.row.rev === 3, L.ctx.evalCtx.row);
    L.ctx.evalCtx.overall = 4; settingsAll(L.ctx);
    await L.ctx.saveEval_(true); await settle();
    const put2 = L.rpcs().filter((x) => x.name === 'ats_eval_put_v2').pop();
    t('見た後の保存は own の版（3）で送る', put2.args.p_rev === 3 && put2.args.p_interviewer === '乙川 花子', put2.args);
    t('見た後に入れた評価には「ほかの評価を見た後に入力」と出す', /ほかの評価を見た後に入力/.test(L.ctx.evalHtml_()));
    const L2 = await opened({ rpc: { ats_eval_put_v2: () => ({ ok: false, reason: 'other_author' }) } });
    L2.ctx.ivs = [IV];
    await L2.ctx.openEval_(UID(7)); await settle();
    L2.ctx.evalCtx.overall = 2;
    L2.ctx.evalCtx.who = '手で入れた名前';
    const nPut = L2.rpcs().length;
    t('面接官は、その面接の面接官からだけ（それ以外は送らない）', (await L2.ctx.saveEval_(false)) === false && L2.rpcs().length === nPut && /この面接の面接官から選んで/.test(L2.ctx.evalCtx.msg));
    L2.ctx.evalCtx.who = '丙山 三郎';
    t('ほかの方が入れた評価を直そうとした → 「この評価はほかの方が入れたため直せません」', (await L2.ctx.saveEval_(false)) === false && L2.ctx.evalCtx.msg === 'この評価はほかの方が入れたため直せません。');
    await L.ctx.loadEvalStat_(UID(1)); await settle();
    t('評価の件数は submitted と interviewers から（2人中1人提出）', JSON.stringify(L.ctx.evalStat[UID(7)]) === JSON.stringify({ submitted: 1, total: 2 }), L.ctx.evalStat);
  }

  group('6b. 面接者ノートの取り込み・ボード・集計（2026-10-27 本人指示）');
  {
    const T = CALC.todayJST();
    const old = CALC.addDays(T, -61), recent = CALC.addDays(T, -10);
    const rows = [
      app({ id: UID(1), name: '甲野 一郎', stage: 'hired', staff_id: 'S0001', start_on: recent }),
      app({ id: UID(2), name: '乙川 花子', stage: 'hired', staff_id: 'S0002', start_on: old }),
      app({ id: UID(3), name: '丙山 三郎', stage: 'hired', legacy_hired: true, staff_id: null, start_on: '2019-05-01', received_on: '2019-04-01', retain_until: null, closed_on: '2019-04-15' }),
      app({ id: UID(4), name: '丁田 四郎', stage: 'lost', received_on: '2019-07-04', retain_until: null, closed_on: '2019-07-04' })
    ];
    const L = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] } });
    L.ctx.tab = 'board'; L.ctx.bView = 'board'; L.ctx.showEnded = true; L.ctx.paintBoard_();  // 列の試験はボードの形で（既定は一覧・2026-12-04）
    const b = L.els['p-board'].innerHTML;
    const cols = b.slice(b.indexOf('<div class="cols">'), b.indexOf('<section class="calw"'));
    const endTbl = b.slice(0, b.indexOf('<div class="cols">'));
    t('ボード: 入職日が60日以内の入職完了は「6. 入職完了」に出す', cols.includes('data-id="' + UID(1) + '"'));
    t('ボード: 取り込み元で入職済み・入職日が60日より前の入職完了は列に出さない', !cols.includes('data-id="' + UID(2) + '"') && !cols.includes('data-id="' + UID(3) + '"'));
    t('「終わった人」に入職完了（隠した方）も出し、開くボタンを付ける', endTbl.includes('data-act="open" data-id="' + UID(2) + '"') && endTbl.includes('data-act="open" data-id="' + UID(3) + '"') && /取り込み元で入職済み/.test(endTbl) && !endTbl.includes('data-id="' + UID(1) + '"'), endTbl.slice(0, 400));
    t('「終わった人」の件数に隠した入職完了を含める（連絡途絶1＋入職完了2）', /終わった人 3件/.test(b));
    t('取り込み元で入職済みの方は職員マスタへ登録するボタンを出さない・押しても送らない', (L.ctx.curId = UID(3), !/data-act="reg-start"/.test(L.ctx.regHtml_(L.ctx.rowById_(UID(3))))) && (await L.ctx.regStart_()) === 'blocked' && stfCalls(L).every((a) => a === 'list'), stfCalls(L));  // 定着面談のために職員マスタの一覧を読むだけ（2026-12-12）・書く送信は0
    L.ctx.paintExpire_();
    t('保管期限: 取り込んだ記録（retain_until が空）は消せる一覧に出ない', !L.els['p-expire'].innerHTML.includes(UID(3)) && !L.els['p-expire'].innerHTML.includes(UID(4)) && /保管期限を過ぎた方はいません/.test(L.els['p-expire'].innerHTML));

    /* 集計 */
    L.ctx.stageLog = []; L.ctx.dashPeriod = ''; L.ctx.ivs = [];
    L.ctx.apps = rows.map((r) => Object.assign({}, r, { received_on: r.received_on === T ? '2019-01-01' : r.received_on }));
    L.ctx.paintDash_();
    let d = L.els['p-dash'].innerHTML;
    t('集計: 今月に1件も無い時は期間の既定を全期間にする', L.ctx.dashPeriod === 'all' && /<option value="all" selected>全期間/.test(d));
    t('集計: 経路ごとの表に採用率の列・定義を1行ずつ', /<th class="num">採用率<\/th>/.test(d) && ['面接率＝', '内定率＝', '採用率＝', '入職率＝', '辞退率＝'].every((k) => d.includes('<p class="hint">' + k)), d.slice(-900));
    t('集計: 期間の選択に「年ごと」', /<option value="year">年ごと<\/option>/.test(d));
    t('集計: 期間の合計の帯（応募・面接・内定・採用・入職・辞退）と、段階と経路を横に並べる箱・率の数え方はたたむ', /<dl class="kps"/.test(d) && ['応募', '面接', '内定', '採用', '入職', '辞退'].every((k) => d.includes('<dt>' + k + '</dt>')) && /<div class="d-grid"><section class="d-st">/.test(d) && /<section class="d-src">/.test(d) && /<details class="d-defs"><summary>率の数え方<\/summary>/.test(d));
    L.ctx.ivs = []; L.ctx.paintSched_();
    t('面接予定: 7日先まで1件も無い時は表を出さず1行で知らせる', /7日先までの面接はありません/.test(L.els['p-sched'].innerHTML) && !/<table/.test(L.els['p-sched'].innerHTML));
    L.ctx.ivs = [{ id: UID(9), applicant_id: rows[0].id, round: 2, held_at: new Date(Date.now() + 86400000).toISOString(), interviewers: [], place: '' }];
    L.ctx.paintSched_(); const sh = L.els['p-sched'].innerHTML;
    t('面接予定: 今日・明日・それ以降を1つの表の日のまとまりにし、件数を帯に出す・氏名は詳細を開く', (sh.match(/<table/g) || []).length === 1 && (sh.match(/class="s-grp"/g) || []).length === 3 && /明日<span class="n">1件<\/span>/.test(sh) && /今日 <b>0<\/b>・明日 <b>1<\/b>/.test(sh) && /class="ln" data-act="open"/.test(sh) && /第2回/.test(sh), sh.slice(0, 900));
    L.ctx.ivs = [];
    L.ctx.dashPeriod = 'year'; L.ctx.paintDash_(); d = L.els['p-dash'].innerHTML;
    t('年ごと: 年×（応募・面接・採用・入職・辞退）の表を出す', /<h3>年ごと（受付日の年）<\/h3>/.test(d) && /<th>年<\/th><th class="num">応募<\/th><th class="num">面接<\/th><th class="num">採用<\/th><th class="num">入職<\/th><th class="num">辞退<\/th>/.test(d) && /<td>2019<\/td><td class="num">4<\/td><td class="num">0<\/td><td class="num">3<\/td><td class="num">3<\/td><td class="num">0<\/td>/.test(d), d.slice(0, 900));
    L.ctx.onChange_({ target: { id: 'dash-per', value: 'zzz', hasAttribute() { return false; } } });
    t('知らない期間の値は今月にする', L.ctx.dashPeriod === 'month');
    L.ctx.apps = rows; L.ctx.dashPeriod = ''; L.ctx.paintDash_();
    t('今月に応募があれば既定は今月', L.ctx.dashPeriod === 'month');
  }
  {
    const CSVN = 'No,受付日,求人媒体,氏名,性別,年齢,面接日,採用可否,可否連絡日,就業開始日,備考\n' +
      '1,2019/04/01,job Medley,甲野 一郎,男,40,4/10,採用,4/15,5/1,架空の備考\n' +
      '2,,タウン情報,乙川 花子,女,,2020/3/3,不採用,,,\n' +
      '3,2019/06/01,知人紹介,丙山 三郎,男,,,,,7/1,\n' +
      '4,2019/06/02,Indeed,,男,,,,,,';
    const STF = [{ id: 'S0101', name: '甲野一郎', hireDate: '2019-05-10', retireDate: '2020-01-31' }];
    const L = await opened({ stf: (b) => b.action === 'list' ? { ok: true, rows: STF } : { ok: true }, rpc: { ats_import: () => ({ ok: true, inserted: 3, skipped: 0 }) } });
    L.ctx.tab = 'import';
    const r = await L.ctx.planFromText_(CSVN); await settle();
    const h = L.els['p-import'].innerHTML;
    t('試算の前に職員マスタの一覧を1回だけ読む（list だけ・書く送信なし）', r === true && stfCalls(L).join() === 'list', stfCalls(L));
    t('取り込み元で入職済みの方に職員IDを付ける（退職した方も探す）', L.ctx.importPlan.items[0].row.staff_id === 'S0101' && L.ctx.importPlan.items[0].row.legacy_hired === true);
    t('試算のまとめ: 段階ごと・職員マスタで見つかった／見つからなかった・面接日・入れられない理由・経路ごと',
      /段階ごと（入れられる行）/.test(h) && /<td>6\. 入職完了<\/td><td class="num">2<\/td>/.test(h) && /<td>職員マスタで見つかった<\/td><td class="num">1<\/td>/.test(h) && /<td>見つからなかった<\/td><td class="num">1<\/td>/.test(h)
      && /<td>面接日のある行（面接の記録を作る）<\/td><td class="num">2<\/td>/.test(h) && /<td>氏名がありません<\/td><td class="num">1<\/td>/.test(h) && /<td>ジョブメドレー<\/td><td class="num">1<\/td>/.test(h), h.slice(0, 1500));
    t('その他にした元の書き方を種類の数つきで一覧に出す', /その他にした元の書き方（1種類）/.test(h) && /<li>タウン情報（1件）<\/li>/.test(h));
    t('「取り込んだ記録は保管期限の対象外です（ずっと残ります）」と1行出す', (h.match(/取り込んだ記録は保管期限の対象外です（ずっと残ります）。/g) || []).length === 1);
    t('受付日が空の行も入れられる（面接日の日付を受付日に）', L.ctx.importPlan.items[1].ok && L.ctx.importPlan.items[1].row.received_on === '2020-03-03');
    await L.ctx.runImport_(); await settle();
    const imp = L.rpcs().find((x) => x.name === 'ats_import');
    const sent = imp && imp.args.p_rows;
    t('取り込み: ✔ の行だけ・取り込み元で入職済みの項目と面接日をそのまま送る', sent && sent.length === 3 && sent[0].legacy_hired === true && sent[0].staff_id === 'S0101' && sent[0].legacy_result === '採用' && sent[0].interview_on === '2019-04-10' && sent[0].closed_on === null && sent[1].closed_on === '2020-03-03' && sent[2].legacy_hired === true && !('staff_id' in sent[2]), sent && sent.map((x) => Object.keys(x)));
    const Lx = await opened({ stf: (b) => b.action === 'list' ? { ok: true, rows: STF } : { ok: true }, rpc: { ats_import: () => ({ ok: false, error: 'badvalue', index: 1 }) } });
    Lx.ctx.tab = 'import';
    await Lx.ctx.planFromText_(CSVN); await settle();
    await Lx.ctx.runImport_(); await settle();
    t('データベースが1行を断った → 「1件も入っていません」と CSV の何行目かを出す（取り込みましたと言わない）', /取り込めませんでした（1件も入っていません）。CSV の 3行目の値/.test(Lx.els['a-msg'].textContent) && Lx.ctx.importPlan !== null, Lx.els['a-msg'].textContent);
    t('取り込み: legacy_hired を毎行送る（0030 は項目の無い送信を古い画面として断る）', sent && sent.every((x) => typeof x.legacy_hired === 'boolean'));
    for (const [err, re] of [['badshape', /^取り込めませんでした（1件も入っていません）。データベースの更新（0030）がまだです。代表者に確かめてください。$/], ['oldscreen', /^取り込めませんでした（1件も入っていません）。画面が古いままです。読み込み直してください。$/]]) {
      const Ly = await opened({ stf: (b) => b.action === 'list' ? { ok: true, rows: STF } : { ok: true }, rpc: { ats_import: () => ({ ok: false, error: err, index: 0 }) } });
      Ly.ctx.tab = 'import';
      await Ly.ctx.planFromText_(CSVN); await settle();
      await Ly.ctx.runImport_(); await settle();
      t('データベースが ' + err + ' → 専用の文言（CSV の何行目とは出さない）', re.test(Ly.els['a-msg'].textContent) && !/行目/.test(Ly.els['a-msg'].textContent), Ly.els['a-msg'].textContent);
    }
    t('取り込みで本人希望などを端末に書かない', !L.writes.some((w) => /甲野|架空の備考|タウン情報/.test(w[3] || '')));
    const L2 = await opened({ stf: () => 'NET' });
    L2.ctx.tab = 'import';
    await L2.ctx.planFromText_(CSVN); await settle();
    const h2 = L2.els['p-import'].innerHTML;
    t('職員マスタの一覧を読めない → 職員IDを付けずに試算し、そう知らせる', L2.ctx.importPlan.count === 3 && L2.ctx.importPlan.items.every((x) => !('staff_id' in x.row)) && /職員マスタの一覧を読めなかったため、職員IDは付けず「取り込み元で入職済み」の印だけで入れます/.test(h2));
    const L3 = await opened({ local: { stfm_cfg: '{}' } });
    L3.ctx.tab = 'import';
    await L3.ctx.planFromText_(CSVN); await settle();
    t('職員マスタの接続先が無い → 送らずに試算し「接続先が見つからない」と知らせる', L3.fetches.length === 0 && L3.ctx.importPlan.count === 3 && /職員マスタの接続先が見つからないため（接続設定）/.test(L3.els['p-import'].innerHTML));
    const L4 = await opened({ stf: (b) => b.action === 'list' ? { ok: true, rows: STF } : { ok: true } });
    L4.ctx.tab = 'import';
    const p4 = L4.ctx.planFromText_(CSVN); L4.ctx.gen++; const r4 = await p4; await settle();
    t('一覧を待つ間に世代が変わった → 試算を捨てる', r4 === false && L4.ctx.importPlan === null);
    const BAD = '<img src=x onerror=alert(1)>';
    const L5 = await opened({ stf: (b) => b.action === 'list' ? { ok: true, rows: [] } : { ok: true } });
    L5.ctx.tab = 'import';
    await L5.ctx.planFromText_('氏名,受付日,求人媒体,性別\n甲野 一郎,2019/01/01,"' + BAD.replace(/"/g, '""') + '","' + BAD.replace(/"/g, '""') + '"');
    await settle();
    t('その他にした元の書き方・備考に残した値も文字のまま出す', !/<img/i.test(L5.els['p-import'].innerHTML) && /&lt;img src=x onerror=alert\(1\)&gt;（1件）/.test(L5.els['p-import'].innerHTML));
  }

  group('7. 文字・部品・CSP');
  const SMH = stfmPage_(fs.readFileSync(path.join(ROOT, 'staff-master.html'), 'utf8'));
  t('FLUSH_FAIL_MSG は職員マスタの画面の写し（＝GAS の定数）と1文字も違わない', FLUSH === /var FLUSH_FAIL_MSG = '([^']+)';/.exec(SMH)[1]);
  const scripts = [...HTML.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
  t('su-errors.js がいちばん先・su-report.js が </body> の直前', /^su-errors\.js\?v=/.test(scripts[0]) && /<script defer src="su-report\.js\?v=[^"]+" data-tool="採用管理"><\/script>\n<\/body>/.test(HTML), scripts);
  t('日付の規則は職員マスタの算出モジュール（同じ版）を読む', scripts.indexOf('staff-master-calc.js?v=' + /staff-master-calc\.js\?v=([^"]+)"/.exec(SMH)[1]) >= 0 && scripts.indexOf('staff-master-calc.js?v=' + /staff-master-calc\.js\?v=([^"]+)"/.exec(SMH)[1]) < scripts.findIndex((s) => /^ats-calc\.js/.test(s)));
  t('ログインの部品は事務所PCで初めて読む（<script src> で先に読まない）', !scripts.some((s) => /^(su-auth|supabase-js)/.test(s)));
  t('インラインの on〜・console を使わない', !/\son[a-z]+=["']/.test(HTML) && !/console\./.test(HTML));
  t('丸囲み数字を使わない', !/[①-⑳⓪❶-❿]/.test(HTML + fs.readFileSync(path.join(ROOT, 'ats-calc.js'), 'utf8')));
  t('[hidden] を必ず隠す指定がある', /\[hidden\]\{display:none !important\}/.test(HTML));
  t('iPhone（700px 以下）だけで事務所の操作を隠す', /@media \(max-width:700px\)\{[\s\S]*?\.pc-only\{display:none !important\}/.test(HTML));
  t('URL に氏名・番号を載せない（hash はタブの名前だけ）', /history\.replaceState\(null,'','#'\+t\)/.test(S) && !/location\.hash\s*=/.test(S));

  group('12. 職種の札・カレンダー・応募の知らせから足す（2026-10-27）');
  {
    const T = CALC.todayJST(), YM = T.slice(0, 7);
    const BAD = '<img src=x onerror=alert(1)>';
    const rows = [
      app({ id: UID(1), name: '甲野 一郎', stage: 'interview', jobs: ['生活相談員'], received_on: T, reply_due: T, start_on: null }),
      app({ id: UID(2), name: BAD, stage: 'applied', jobs: [], received_on: T, start_on: null, sources: ['ジョブメドレー'] })
    ];
    const ivRows = [{ id: UID(9), applicant_id: UID(1), held_at: T + 'T10:00:00+09:00', round: 2, interviewers: [] }];
    const L = await opened({ tables: { ats_applicants: rows, ats_interviews: ivRows, ats_settings: [], staff_names: [], ats_contacts: [] } });
    L.ctx.tab = 'board'; L.ctx.bView = 'board'; L.ctx.paintBoard_();  // カードの試験はボードの形で（既定は一覧・2026-12-04）
    const b = L.els['p-board'].innerHTML;
    const cols = b.slice(b.indexOf('<div class="cols">'), b.indexOf('<section class="calw"'));
    t('カード: 氏名の横に職種の札・空の方は「職種未入力」・経路は別の行', /<span class="job-tag">生活相談員<\/span>/.test(cols) && /<span class="job-tag none">職種未入力<\/span>/.test(cols) && /<span class="card-s">ジョブメドレー<\/span>/.test(cols) && !/職種なし／/.test(cols));
    const cal = b.slice(b.indexOf('<section class="calw"'));
    t('カレンダーはボードの下にある', b.indexOf('<section class="calw"') > b.indexOf('<div class="cols">'));
    t('カレンダー: 面接（時刻・氏名・職種・回）・返答期限・応募を出し、押すと詳細を開く', /<span class="k">面接<\/span>10:00 甲野 一郎（生活相談員） 第2回/.test(cal) && /<span class="k">返答期限<\/span>/.test(cal) && /<span class="k">応募<\/span>/.test(cal)
      && cal.includes('data-act="open" data-id="' + UID(1) + '"'), cal.slice(0, 300));
    t('カレンダー: 危険な氏名は文字のまま', !cal.includes(BAD) && cal.includes('&lt;img src=x onerror=alert(1)&gt;'));
    t('カレンダー: iPhone 用の一覧（予定のある日だけ）と PC 用の表の両方を作る', /<ol class="cal-ag m-only">/.test(cal) && /<div class="pc-only"><table class="cal">/.test(cal));
    L.ctx.filter = { job: '生活相談員', src: '' }; L.ctx.paintBoard_();
    t('カレンダー: 職種の絞り込みが効く', !L.els['p-board'].innerHTML.slice(L.els['p-board'].innerHTML.indexOf('<section class="calw"')).includes('data-id="' + UID(2) + '"'));
    L.ctx.filter = { job: '', src: '' };
    const n0 = L.writes.length;
    L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'cal-go' : k === 'data-ym' ? '2027-01' : null), id: 'cal-next' }) } });
    t('前・次の月: 月を変えて sessionStorage の ats_cal_ym に月だけを書く', L.ctx.calYm === '2027-01' && L.ss.m.get('ats_cal_ym') === '2027-01' && L.writes.slice(n0).every((w) => w[2] === 'ats_cal_ym'), L.writes.slice(n0));
    L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'cal-go' : k === 'data-ym' ? '2027-13"><x' : null), id: 'cal-next' }) } });
    t('前・次の月: 知らない形の月は受け付けない', L.ctx.calYm === '2027-01');
    L.ctx.onChange_({ target: { hasAttribute: (k) => k === 'data-calk', getAttribute: () => 'recv', checked: false } });
    t('種類の切り替え: localStorage の ats_cal_kinds に種類の id だけを書く', JSON.parse(L.ls.m.get('ats_cal_kinds')).join() === 'iv,start,due' && L.ctx.calKinds.recv === false);
    L.ctx.onChange_({ target: { hasAttribute: (k) => k === 'data-calk', getAttribute: () => 'zzz', checked: true } });
    t('種類の切り替え: 知らない種類は無視する', !('zzz' in L.ctx.calKinds));
    let R = load({ session: { ats_cal_ym: '2026-02' }, local: { ats_cal_kinds: '["iv","bad"]' } }); R.ctx.restoreUi_();
    t('戻す: 月と種類（知っている種類だけ）', R.ctx.calYm === '2026-02' && JSON.stringify(R.ctx.calKinds) === JSON.stringify({ iv: true, start: false, due: false, recv: false }));
    R = load({ session: { ats_cal_ym: '<x>' }, local: { ats_cal_kinds: '{壊れた' } }); R.ctx.restoreUi_();
    t('戻す: 壊れた控えは既定（今月・全部の種類）', R.ctx.calYm === '' && Object.values(R.ctx.calKinds).every(Boolean));
    void YM;
  }
  {
    /* 応募の知らせから足す: 1つ目の窓は文面、2つ目の窓は確かめた行 */
    const JM = ['■応募求人', '架空事業所 生活相談員（契約職員）', '■応募者', '会員番号 7654321', 'ジョブメドレー'].join('\n');
    const L = await opened({ tables: { ats_applicants: [app({ id: UID(1), note_text: '（応募の知らせから）\n会員番号: 1111111' })], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
      rpc: { ats_put: (a) => ({ ok: true, row: Object.assign({ id: UID(5), rev: 1, no: 2 }, a.p_row) }) } });
    const seen = [];
    let second = null;
    L.ctx.openDlg_ = (o) => { seen.push(o); if (seen.length === 1) return Promise.resolve(JM); second = o; return Promise.resolve(null); };
    L.ctx.openDetail_ = () => {};
    const n0 = L.writes.length;
    await L.ctx.pasteApplicant_(); await settle();
    t('読み取った値を2つ目の窓の入力欄に入れる（経路・職種・備考の会員番号）', second && /value="ジョブメドレー"/.test(second.bodyHtml) && /value="生活相談員"/.test(second.bodyHtml) && /会員番号: 7654321/.test(second.bodyHtml) && /氏名を読めません/.test(second.lines.join('')), second && second.lines);
    t('やめた時はデータベースへ送らない・端末に何も書かない（貼った文面を保存しない）', L.rpcs().length === 0 && L.writes.length === n0, L.writes.slice(n0));
    const L2 = await opened({ tables: { ats_applicants: [app({ id: UID(1), note_text: '（応募の知らせから）\n会員番号: 1111111' })], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
      rpc: { ats_put: (a) => ({ ok: true, row: Object.assign({ id: UID(5), rev: 1, no: 2 }, a.p_row) }) } });
    const ROW = { name: '丙田 三郎', kana: null, received_on: CALC.todayJST(), stage: 'applied', sources: ['ジョブメドレー'], jobs: ['生活相談員'], quals_text: null, gender: null, birth_date: null, phones: [], email: null, address: null, note_text: '（応募の知らせから）\n会員番号: 7654321' };
    let k = 0; L2.ctx.openDlg_ = () => Promise.resolve(++k === 1 ? JM : ROW);
    let opened5 = '';
    L2.ctx.openDetail_ = (id) => { opened5 = id; };
    const ok = await L2.ctx.pasteApplicant_(); await settle();
    const put = L2.rpcs().filter((x) => x.name === 'ats_put');
    t('足す: ats_put を新規（p_rev なし）で1回・段階は応募受付・足した方の詳細を開く', ok === true && put.length === 1 && put[0].args.p_rev === null && put[0].args.p_row.stage === 'applied' && put[0].args.p_row.name === '丙田 三郎' && opened5 === UID(5) && L2.ctx.apps.length === 2, put);
    t('足す: 本文・URL など貼った文面は送らない（備考は会員番号の行だけ）', !/■|応募求人\n架空/.test(JSON.stringify(put[0].args.p_row)));
    /* 重なり: 窓の collect を本物で動かす（同じ会員番号の方がいる） */
    const L3 = await opened({ tables: { ats_applicants: [app({ id: UID(1), note_text: '（応募の知らせから）\n会員番号: 7654321' })], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] } });
    const vals = { 'd-pname': '丙田 三郎', 'd-precv': CALC.todayJST(), 'd-psrc': 'ジョブメドレー', 'd-pjobs': '生活相談員' };
    let col = null; let j = 0;
    L3.ctx.openDlg_ = (o) => { if (++j === 1) return Promise.resolve(JM); col = o.collect; return Promise.resolve(null); };
    L3.ctx.val_ = (id) => vals[id] || '';
    await L3.ctx.pasteApplicant_(); await settle();
    t('重なり: 同じ会員番号の方がいれば足さない（窓を閉じない・知らせる）', col && col() === null && L3.toasts.some((m) => /同じ会員番号の方がもういます/.test(m)), L3.toasts);
    vals['d-pname'] = '';
    t('氏名が空なら足さない', col() === null && L3.toasts.some((m) => /氏名と受付日を入れてください/.test(m)));
    vals['d-pname'] = '丁田 四郎'; vals['d-precv'] = CALC.addDays(CALC.todayJST(), 1);
    t('受付日が先の日付なら足さない', col() === null && L3.toasts.some((m) => /先の日付/.test(m)));
  }

  group('13. 生年月日（和暦も可・満年齢）・面接官（いつもの面接官）・書類（PDF）（2026-10-29）');
  const TEN = '00000000-0000-4000-8000-000000000001';
  const pdfFile = (name, head, size) => ({ name, type: /\.pdf$/i.test(name) ? 'application/pdf' : 'image/png', size: size == null ? 1000 : size,
    slice() { return { arrayBuffer: () => Promise.resolve(Uint8Array.from(Buffer.from(head)).buffer) }; } });
  {
    const L = await opened({ row: app({ birth_date: '1980-04-03' }) });
    L.ctx.paintDetail_();
    const h = L.els['a-pane'].innerHTML;
    t('詳細の生年月日は文字の欄（和暦も打てる）で、和暦と満年齢を下に出す', /id="f-birth" type="text"[^>]*data-birth="1"/.test(h) && h.includes('昭和55年4月3日・満' + CALC.ageOn('1980-04-03', CALC.todayJST()) + '歳') && !/id="f-birth" type="date"/.test(h));
    t('入職準備の生年月日にも同じ読み下しを出す', /id="p-birth" type="text"[^>]*data-birth="1"/.test(h) && /id="p-birth-n"/.test(h));
    /* 打つたびに読み下し、欄を離れた時（change）に西暦へ直す */
    const inp = L.el('f-birth'); inp.value = 'H2.4.1';
    L.ctx.onInput_({ target: Object.assign(inp, { hasAttribute: (k) => k === 'data-birth' || k === 'data-dirty', closest: () => null }) });
    t('打つたびに和暦と満年齢を出す（値はまだ直さない）', /^平成2年4月1日・満\d+歳$/.test(L.els['f-birth-n'].textContent) && inp.value === 'H2.4.1', L.els['f-birth-n'].textContent);
    L.ctx.onChange_({ target: inp });
    t('欄を離れたら YYYY-MM-DD に直す', inp.value === '1990-04-01');
    inp.value = 'あした';
    L.ctx.onInput_({ target: inp });
    t('読めない値は赤い知らせ', /読めません/.test(L.els['f-birth-n'].textContent) && /ng/.test(L.els['f-birth-n'].className));
    L.el('f-name').value = '甲野 一郎';
    const n0 = L.rpcs().length;
    const r = await L.ctx.saveBasic_(); await settle();
    t('読めない生年月日は保存しない（送らない・理由を出す）', r === 'bad' && L.rpcs().length === n0 && /読めません/.test(L.els['d-msg'].textContent), L.els['d-msg'].textContent);
    inp.value = '昭和55年4月3日';
    await L.ctx.saveBasic_(); await settle();
    const put = L.rpcs().filter((x) => x.name === 'ats_put').pop();
    t('和暦で打っても保存するのは YYYY-MM-DD', put && put.args.p_row.birth_date === '1980-04-03', put && put.args.p_row.birth_date);
    inp.value = CALC.addDays(CALC.todayJST(), 1);
    t('今日より先の生年月日も保存しない', (await L.ctx.saveBasic_()) === 'bad');
    L.el('p-birth').value = '昭和99年1月1日';
    t('入職準備: 元号の範囲を超えた年は保存しない', (await L.ctx.savePrep_()) === 'bad' && /昭和の範囲/.test(L.els['d-msg'].textContent));
  }
  {
    /* 応募の知らせから足す窓: 読めない生年月日は足さない・和暦は西暦で足す */
    const L = await opened({});
    let col = null; let j = 0;
    const vals = { 'd-pname': '丙田 三郎', 'd-precv': CALC.todayJST(), 'd-pbirth': 'S55.4.3' };
    L.ctx.openDlg_ = (o) => { if (++j === 1) return Promise.resolve('（貼った文面）'); col = o.collect; return Promise.resolve(null); };
    L.ctx.val_ = (id) => vals[id] || '';
    await L.ctx.pasteApplicant_(); await settle();
    t('足す窓の生年月日も和暦で打てる（西暦で足す）', col && col() && col().birth_date === '1980-04-03');
    vals['d-pbirth'] = '平成99年';
    t('足す窓: 読めない生年月日は足さない', col() === null && L.toasts.some((m) => /読めません/.test(m)), L.toasts);
  }
  {
    /* 面接官: いつもの面接官を初めから入れる・職員の一覧のチェックは無い */
    const L = await opened({ tables: { ats_applicants: [app()], ats_interviews: [], ats_settings: [{ default_interviewer: '架空 面接官甲' }], ats_contacts: [] } });
    L.ctx.paintDetail_();
    const h = L.els['a-pane'].innerHTML;
    t('新しい面接の面接官の欄に、いつもの面接官が入っている', /id="i-names" type="text"[^>]*value="架空 面接官甲"/.test(h) && /臨時でほかの方が対応した時だけ/.test(h));
    t('職員の一覧のチェック表は無い', !/data-ivname/.test(h) && !/i-manual/.test(h));
    L.ctx.ivs = [{ id: UID(9), applicant_id: UID(1), round: 1, held_at: NOW_ISO, interviewers: ['架空 面接官乙'] }];
    L.ctx.ivEdit = UID(9); L.ctx.paintDetail_();
    t('直す時は保存してある面接官のまま（いつもの面接官で上書きしない）', /id="i-names" type="text"[^>]*value="架空 面接官乙"/.test(L.els['a-pane'].innerHTML));
    L.ctx.ivEdit = '';
    L.el('i-at').value = '2026-11-02T10:00'; L.el('i-names').value = ' 架空 面接官甲・架空 面接官丙 、架空 面接官甲';
    await L.ctx.saveInterview_(); await settle();
    const ins = L.reads().filter((x) => x.table === 'ats_interviews' && x.ops.some((o) => o[0] === 'insert')).pop();
    t('打った面接官を「・」「、」で分け、重なりを外して保存', ins && JSON.stringify(ins.ops.find((o) => o[0] === 'insert')[1].interviewers) === JSON.stringify(['架空 面接官甲', '架空 面接官丙']), ins && ins.ops);
    /* 設定: いつもの面接官を変えた時だけ ats_iv_default_put を呼ぶ */
    L.ctx.paintSettings_();
    t('設定にいつもの面接官の欄がある', /id="set-iv"[^>]*value="架空 面接官甲"/.test(L.els['p-settings'].innerHTML));
    L.el('set-items').value = '通勤'; L.el('set-retain').value = '6'; L.el('set-lost').value = '90'; L.el('set-iv').value = '架空 面接官甲';
    await L.ctx.saveSettings_(); await settle();
    t('変えていなければ ats_iv_default_put は呼ばない', !L.rpcs().some((x) => x.name === 'ats_iv_default_put'));
    L.el('set-iv').value = '架空 面接官乙';
    L.db.rpc = ((orig) => function (name, args) { if (name === 'ats_iv_default_put') { L.log.push({ kind: 'rpc', name, args }); return Promise.resolve({ data: { ok: true, row: { default_interviewer: args.p_name } }, error: null }); } return orig.call(this, name, args); })(L.db.rpc);
    await L.ctx.saveSettings_(); await settle();
    t('変えた時は ats_iv_default_put で保存し、次の面接から入る', L.rpcs().some((x) => x.name === 'ats_iv_default_put' && x.args.p_name === '架空 面接官乙') && L.ctx.settings.defaultInterviewer === '架空 面接官乙');
  }
  {
    /* 書類: 台帳がまだ無い（0035 の前） */
    const L = await opened({ tableErr: { ats_files: { code: 'PGRST205', message: 'Could not find the table' } } });
    await L.ctx.loadFiles_(UID(1)); await settle();
    t('台帳がまだ無い時は「準備中」を出し、置く欄を出さない', L.ctx.filesState === 'nodb' && /準備中/.test(L.ctx.filesInner_(L.ctx.apps[0])) && !/d-drop/.test(L.ctx.filesInner_(L.ctx.apps[0])));
    const n0 = L.stores().length;
    await L.ctx.uploadFiles_([pdfFile('履歴書.pdf', '%PDF-')]); await settle();
    t('準備中の時は置かない', L.stores().length === n0);
  }
  {
    const row = app({ tenant_id: TEN });
    const L = await opened({ row, tables: { ats_applicants: [row], ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [] },
      rpc: { ats_file_add: (a) => ({ ok: true, row: { id: a.p_file_id, applicant_id: a.p_applicant_id, object_key: TEN + '/' + UID(1) + '/' + a.p_file_id + '.pdf', file_name: a.p_name, size_bytes: a.p_size, created_at: NOW_ISO } }) } });
    await L.ctx.loadFiles_(UID(1)); await settle();
    const inner = L.ctx.filesInner_(L.ctx.apps[0]);
    t('置く欄: ドラッグの枠と「PDF を選ぶ」ボタン（ドラッグだけにしない）', /data-drop="1"/.test(inner) && /data-act="file-pick"/.test(inner) && /accept="application\/pdf,\.pdf"/.test(inner));
    await L.ctx.uploadFiles_([pdfFile('写真.png', '\x89PNG'), pdfFile('偽.pdf', '<html')]); await settle();
    t('PDF でないもの（名前・中身）は置き場へ送らない', L.stores().length === 0 && /写真\.png: PDF ではありません/.test(L.ctx.fileMsg) && /偽\.pdf: PDF ではありません（中身/.test(L.ctx.fileMsg), L.ctx.fileMsg);
    await L.ctx.uploadFiles_([pdfFile(' 履歴書（架空）.pdf ', '%PDF-1.7', 1234)]); await settle();
    const up = L.stores().find((x) => x.op === 'upload');
    const add = L.rpcs().find((x) => x.name === 'ats_file_add');
    const KEY_RE = new RegExp('^' + TEN + '/' + UID(1) + '/[0-9a-f-]{36}\\.pdf$');
    t('置き場の名前は 事業者/応募者/書類の id.pdf（氏名・ファイル名を入れない）・上書きしない・PDF として置く', up && KEY_RE.test(up.args[0]) && up.args[2].upsert === false && up.args[2].contentType === 'application/pdf' && up.bucket === 'ats-files', up);
    t('置いた後に台帳へ（同じ id・名前は前後の空白を落とす・大きさ）', add && up.args[0].endsWith(add.args.p_file_id + '.pdf') && add.args.p_name === '履歴書（架空）.pdf' && add.args.p_size === 1234 && add.args.p_applicant_id === UID(1), add && add.args);
    t('置けたら一覧に出し、知らせる', L.ctx.files.length === 1 && /1件を置きました/.test(L.ctx.fileMsg) && /履歴書（架空）\.pdf/.test(L.ctx.filesInner_(L.ctx.apps[0])));
    t('端末に書類の名前・中身を残さない', !L.writes.some((w) => /履歴書|pdf/i.test(String(w[3] || ''))), L.writes);
    /* 開く: 押した時にすぐ新しいタブを開き、後から行き先を入れる */
    const opens = []; let tab = null;
    L.ctx.window.open = (u, n) => { opens.push([u, n, L.stores().length]); tab = { closed: false, location: { replace(x) { tab.went = x; } } }; return tab; };
    const fid = L.ctx.files[0].id;
    const p = L.ctx.openFile_(fid);
    t('開く: リンクを作る前に新しいタブを開く（ポップアップとして止められない）', opens.length === 1 && opens[0][2] === L.stores().length && opens[0][1] === '_blank');
    await p; await settle();
    const sg = L.stores().find((x) => x.op === 'createSignedUrl');
    t('開く: 期限2分のリンクを作り、開いたタブの行き先にする（元の画面を触らせない）', sg && sg.args[1] === 120 && tab.went && tab.went.includes(L.ctx.files[0].object_key) && tab.opener === null, sg);
    /* 消す: 置き場 → 台帳の順 */
    L.ctx.openDlg_ = () => Promise.resolve(true);
    L.db.rpc = ((orig) => function (name, args) { if (name === 'ats_file_del') { L.log.push({ kind: 'rpc', name, args }); return Promise.resolve({ data: { ok: true, deleted: 1 }, error: null }); } return orig.call(this, name, args); })(L.db.rpc);
    await L.ctx.delFile_(fid); await settle();
    const iRm = L.log.findIndex((x) => x.kind === 'storage' && x.op === 'remove'), iDel = L.log.findIndex((x) => x.kind === 'rpc' && x.name === 'ats_file_del');
    t('消す: 置き場から消してから台帳を消す', iRm >= 0 && iDel > iRm && L.log[iRm].args[0][0].endsWith(fid + '.pdf') && L.ctx.files.length === 0 && /消しました/.test(L.ctx.fileMsg));
  }
  {
    /* 台帳に入らなかった時は、置いた中身を消す（見えない中身を残さない） */
    const row = app({ tenant_id: TEN });
    const L = await opened({ row, tables: { ats_applicants: [row], ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [] }, rpc: { ats_file_add: () => ({ ok: false, error: 'toomany' }) } });
    await L.ctx.loadFiles_(UID(1)); await settle();
    await L.ctx.uploadFiles_([pdfFile('履歴書.pdf', '%PDF-')]); await settle();
    const up = L.stores().find((x) => x.op === 'upload'), rm = L.stores().find((x) => x.op === 'remove');
    t('台帳に入らなければ、置いた中身を消して理由を出す', up && rm && rm.args[0][0] === up.args[0] && /30件まで/.test(L.ctx.fileMsg) && L.ctx.files.length === 0, L.ctx.fileMsg);
    /* 置き場が断った時は台帳へ行かない */
    const L2 = await opened({ row, tables: { ats_applicants: [row], ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [] },
      storage: { upload: () => ({ data: null, error: { statusCode: '403', message: 'new row violates row-level security policy' } }) } });
    await L2.ctx.loadFiles_(UID(1)); await settle();
    await L2.ctx.uploadFiles_([pdfFile('履歴書.pdf', '%PDF-')]); await settle();
    /* 台帳へ届かず（通信の失敗）、後片付けも失敗した時は「管理者に知らせて」を出す */
    const L3 = await opened({ row, tables: { ats_applicants: [row], ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [] },
      rpc: { ats_file_add: () => ({ __error: { message: 'Failed to fetch' } }) }, storage: { remove: () => ({ data: null, error: { message: 'Failed to fetch' } }) } });
    await L3.ctx.loadFiles_(UID(1)); await settle();
    await L3.ctx.uploadFiles_([pdfFile('履歴書.pdf', '%PDF-')]); await settle();
    t('台帳へ届かず後片付けもできない時は「管理者に知らせて」を出す', /通信できませんでした/.test(L3.ctx.fileMsg) && /管理者に知らせてください/.test(L3.ctx.fileMsg), L3.ctx.fileMsg);
    /* 置いている途中に別の方を開いたら、その方の欄に知らせを書かない */
    const rowB = app({ id: UID(2), name: '乙川 花子', tenant_id: TEN });
    let release; const gate = new Promise((r) => { release = r; });
    const L4 = await opened({ row, tables: { ats_applicants: [row, rowB], ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [] },
      storage: { upload: () => gate.then(() => ({ data: {}, error: null })) },
      rpc: { ats_file_add: (a) => ({ ok: true, row: { id: a.p_file_id, applicant_id: a.p_applicant_id, object_key: 'k', file_name: a.p_name, size_bytes: 1 } }) } });
    await L4.ctx.loadFiles_(UID(1)); await settle();
    const pr = L4.ctx.uploadFiles_([pdfFile('履歴書.pdf', '%PDF-')]); await settle();
    L4.ctx.curId = UID(2); L4.ctx.filesFor = UID(2); L4.ctx.files = []; L4.ctx.fileMsg = '';
    release(); await pr; await settle();
    t('途中で別の方を開いたら、知らせはその方の欄に書かず、誰の分かを添えて出す', L4.ctx.fileMsg === '' && L4.toasts.some((m) => /甲野 一郎さんの書類: 1件を置きました/.test(m)) && L4.ctx.files.length === 0, { msg: L4.ctx.fileMsg, toasts: L4.toasts });
    t('置き場が断ったら台帳に足さない（権限の文を出す）', !L2.rpcs().some((x) => x.name === 'ats_file_add') && /権限がありません/.test(L2.ctx.fileMsg), L2.ctx.fileMsg);
  }
  {
    /* ドラッグ: 置き場の外で離してもブラウザが PDF を開かない／選考のカードのドラッグは今までどおり */
    const L = await opened({});
    const ev = (inZone) => { const e = { prevented: false, preventDefault() { e.prevented = true; }, dataTransfer: { types: ['Files'], files: [], dropEffect: '' }, target: { closest: (sel) => (sel === '[data-drop]' && inZone ? {} : null) } }; return e; };
    const out = ev(false); L.ctx.onDragOver_(out);
    t('ファイルを置き場の外で持っている時も既定の動き（開く）を止め、置けない印にする', out.prevented && out.dataTransfer.dropEffect === 'none');
    const inz = ev(true); L.ctx.onDragOver_(inz);
    t('置き場の上では「写す」の印', inz.prevented && inz.dataTransfer.dropEffect === 'copy');
    let upCalled = 0; L.ctx.uploadFiles_ = () => { upCalled++; return Promise.resolve(0); };
    const dOut = ev(false); L.ctx.onDrop_(dOut);
    const dIn = ev(true); L.ctx.onDrop_(dIn);
    t('置き場の外で離したら何もしない（画面を離れない）・置き場で離したら置く', dOut.prevented && dIn.prevented && upCalled === 1);
    const card = { prevented: false, preventDefault() { card.prevented = true; }, dataTransfer: { types: ['text/plain'] }, target: { closest: () => null } };
    L.ctx.onDragOver_(card);
    t('選考のカードを持っていない時の文字のドラッグには手を出さない', !card.prevented);
    const onInput = { prevented: false, preventDefault() { onInput.prevented = true; }, dataTransfer: { types: ['Files'], files: [] }, target: { closest: (sel) => (sel === 'input[type=file]' ? {} : null) } };
    L.ctx.onDragOver_(onInput); L.ctx.onDrop_(onInput);
    t('ファイルを選ぶ欄（取り込みの CSV）の上ではブラウザの動きのまま（その欄へ落とせる）', !onInput.prevented && upCalled === 1);
  }
  {
    /* 保管期限: 書類を先に消してから応募者を消す。書類を消せなければ応募者を消さない */
    const rows = [app({ id: UID(3), stage: 'lost', retain_until: '2000-01-01', tenant_id: TEN })];
    const fileRow = { id: UID(31), applicant_id: UID(3), object_key: TEN + '/' + UID(3) + '/' + UID(31) + '.pdf', file_name: '履歴書.pdf' };
    const L = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] },
      rpc: { ats_file_del: () => ({ ok: true, deleted: 1 }), ats_purge: () => ({ ok: true, deleted: 1, skipped_pending: 0 }) } });
    L.ctx.apps = rows; L.ctx.expireSel = { [UID(3)]: true };
    await L.ctx.runPurge_(); await settle();
    const rd = L.reads().find((x) => x.table === 'ats_files' && x.ops.some((o) => o[0] === 'in'));
    const order = L.log.filter((x) => (x.kind === 'storage' && x.op === 'remove') || (x.kind === 'rpc' && /ats_file_del|ats_purge/.test(x.name))).map((x) => x.op || x.name);
    t('保管期限: 選んだ方の書類を読み、置き場から消してから応募者を消す（台帳の行は ats_purge が消す・0039）', rd && JSON.stringify(rd.ops.find((o) => o[0] === 'in')[2]) === JSON.stringify([UID(3)]) && JSON.stringify(order.slice(0, 2)) === JSON.stringify(['remove', 'ats_purge']), order);
    const ls0 = L.stores().find((x) => x.op === 'list');
    t('保管期限: 置き場の「事業者/応募者」の一覧を取る', ls0 && ls0.args[0] === TEN + '/' + UID(3), ls0 && ls0.args);
    t('確かめの窓に「書類（PDF）も消える」と出す', L.asks.some((a) => (a.lines || []).some((l) => /書類（PDF）/.test(l))));
    const L2 = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] },
      storage: { remove: () => ({ data: null, error: { statusCode: '500', message: 'internal' } }) } });
    L2.ctx.apps = rows; L2.ctx.expireSel = { [UID(3)]: true };
    await L2.ctx.runPurge_(); await settle();
    const L5 = await opened({ tables: { ats_applicants: [app({ id: UID(3), stage: 'lost', retain_until: '2000-01-01', staff_pending_at: NOW_ISO, tenant_id: TEN })], ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] },
      rpc: { ats_purge: () => ({ ok: true, deleted: 0, skipped_pending: 1 }) } });
    L5.ctx.apps = rows; L5.ctx.expireSel = { [UID(3)]: true };
    await L5.ctx.runPurge_(); await settle();
    t('保管期限: 読み直して別の端末で確かめ中になっていた方の書類は消さない', L5.stores().length === 0 && !L5.rpcs().some((x) => x.name === 'ats_file_del'));
    t('保管期限: 書類を消せなければ応募者は消さない', !L2.rpcs().some((x) => x.name === 'ats_purge') && L2.els['a-msg'].textContent.length > 0, L2.els['a-msg'].textContent);
    const L3 = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [] }, tableErr: { ats_files: { code: '42P01' } },
      rpc: { ats_purge: () => ({ ok: true, deleted: 1, skipped_pending: 0 }) } });
    L3.ctx.apps = rows; L3.ctx.expireSel = { [UID(3)]: true };
    await L3.ctx.runPurge_(); await settle();
    t('保管期限: 台帳がまだ無い（0035 の前）なら今までどおり消せる', L3.rpcs().some((x) => x.name === 'ats_purge') && L3.stores().length === 0);
    /* 書類が残らないこと（2026-10-29 本人指示）: 台帳に載っていない PDF（置いた直後に台帳への登録が失敗した分）も置き場から消す */
    const orphan = { name: UID(39) + '.pdf', id: 'obj-39' };
    const L6 = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] },
      storage: { list: () => ({ data: [{ name: UID(31) + '.pdf', id: 'obj-31' }, orphan, { name: 'sub', id: null }], error: null }) },
      rpc: { ats_purge: () => ({ ok: true, deleted: 1, skipped_pending: 0, files: 1, skipped_files: 0 }) } });
    L6.ctx.apps = rows; L6.ctx.expireSel = { [UID(3)]: true };
    await L6.ctx.runPurge_(); await settle();
    const rm6 = L6.stores().find((x) => x.op === 'remove');
    const keys6 = rm6 ? rm6.args[0].slice().sort() : [];
    t('書類が残らない: 台帳に無い PDF も置き場から消す（台帳の分と合わせて2件・同じ名前は1回・フォルダは消さない）',
      JSON.stringify(keys6) === JSON.stringify([TEN + '/' + UID(3) + '/' + UID(31) + '.pdf', TEN + '/' + UID(3) + '/' + UID(39) + '.pdf'].sort()), keys6);
    t('書類が残らない: 消した結果に、置き場から消した件数（台帳に無い分を含む2件）を出す', /1件を消しました。書類（PDF）2件も消しました。/.test(L6.els['a-msg'].textContent), L6.els['a-msg'].textContent);
    const pg6 = L6.rpcs().find((x) => x.name === 'ats_purge');
    t('書類が残らない: 置き場から消した件数（p_removed）をデータベースへ渡して記録に残す', pg6 && pg6.args.p_removed === 2 && JSON.stringify(pg6.args.p_ids) === JSON.stringify([UID(3)]), pg6 && pg6.args);
    let n10 = 0;
    const L10 = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [] },
      rpc: { ats_purge: (a) => (n10++ === 0 ? { __error: { code: 'PGRST202', message: 'Could not find the function' } } : { ok: true, deleted: 1, skipped_pending: 0, argsSeen: Object.keys(a).join() }) } });
    L10.ctx.apps = rows; L10.ctx.expireSel = { [UID(3)]: true };
    await L10.ctx.runPurge_(); await settle();
    const pgs10 = L10.rpcs().filter((x) => x.name === 'ats_purge');
    t('0039 の前（2つ引数の呼び方が無い）: 1つ引数で呼び直して消せる', pgs10.length === 2 && 'p_removed' in pgs10[0].args && !('p_removed' in pgs10[1].args) && /1件を消しました/.test(L10.els['a-msg'].textContent), pgs10.map((x) => x.args));
    const L11 = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] },
      rpc: { ats_purge: () => ({ ok: true, deleted: 0, skipped_pending: 1, files: 0, skipped_files: 0 }), ats_file_del: () => ({ ok: true, deleted: 1 }) } });
    L11.ctx.apps = rows; L11.ctx.expireSel = { [UID(3)]: true };
    await L11.ctx.runPurge_(); await settle();
    const del11 = L11.rpcs().filter((x) => x.name === 'ats_file_del');
    t('消さなかった方（別の端末で確かめ中になった等）の台帳の行は、置き場を消した後に片付ける（開けない書類を並べない）', del11.length === 1 && del11[0].args.p_id === UID(31), del11.map((x) => x.args));
    const L7 = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] },
      storage: { list: () => ({ data: null, error: { statusCode: '500', message: 'internal' } }) } });
    L7.ctx.apps = rows; L7.ctx.expireSel = { [UID(3)]: true };
    await L7.ctx.runPurge_(); await settle();
    t('書類が残らない: 置き場の一覧を読めなければ、書類も応募者も消さない', !L7.stores().some((x) => x.op === 'remove') && !L7.rpcs().some((x) => x.name === 'ats_purge') && L7.els['a-msg'].textContent.length > 0, L7.els['a-msg'].textContent);
    const L8 = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] },
      rpc: { ats_purge: () => ({ ok: true, deleted: 0, skipped_pending: 0, files: 0, skipped_files: 1 }) } });
    L8.ctx.apps = rows; L8.ctx.expireSel = { [UID(3)]: true };
    await L8.ctx.runPurge_(); await settle();
    t('書類が残らない: 置き場に PDF が残っていてデータベースが断った（skipped_files）→ 消していないと出す', /置き場に残っていた1件は消していません/.test(L8.els['a-msg'].textContent), L8.els['a-msg'].textContent);
    let n9 = 0;
    const L9 = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] },
      rpc: { ats_purge: () => (n9++ === 0 ? { __error: { code: '23503', message: 'violates foreign key constraint' } } : { ok: true, deleted: 1, skipped_pending: 0 }),
        ats_file_del: () => ({ ok: true, deleted: 1 }) } });
    L9.ctx.apps = rows; L9.ctx.expireSel = { [UID(3)]: true };
    await L9.ctx.runPurge_(); await settle();
    const order9 = L9.log.filter((x) => (x.kind === 'storage' && x.op === 'remove') || (x.kind === 'rpc' && /ats_file_del|ats_purge/.test(x.name))).map((x) => x.op || x.name);
    t('0039 の前の ats_purge（台帳が残ると外部キーで止まる）: 置き場から消した後に台帳を消して呼び直す',
      JSON.stringify(order9.slice(0, 4)) === JSON.stringify(['remove', 'ats_purge', 'ats_file_del', 'ats_purge']) && /1件を消しました。書類（PDF）1件も消しました。/.test(L9.els['a-msg'].textContent), { order9, m: L9.els['a-msg'].textContent });
  }
  {
    /* メニューの札（2026-10-29 本人指示）: 端末に残すのは保管期限の日付だけ。消せない方（職員の番号あり・確かめ中）は入れない */
    const rows = [app({ id: UID(3), stage: 'lost', retain_until: '2000-01-01' }), app({ id: UID(4), stage: 'rejected', retain_until: '2999-01-01' }),
      app({ id: UID(5), stage: 'lost', retain_until: '2000-01-02', staff_pending_at: NOW_ISO }), app({ id: UID(6), stage: 'hired', staff_id: 'S1', retain_until: '2000-01-03' }), app({ id: UID(7) })];
    const L = await opened({ tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], ats_contacts: [],
      audit_log: [{ at: '2026-10-29T01:02:00Z', actor_email: 'kakuu@example.com', fields: ['count:2', 'files:3'] }, { at: '2026-04-01T00:00:00Z', actor_email: 'kakuu@example.com', fields: ['count:1'] }] } });
    const raw = L.ls.getItem('ats_menu_due'), d = JSON.parse(raw || 'null');
    t('メニューの札: 保管期限の日付だけを残す（消せる見込みの方だけ・古い順）', d && d.v === 1 && d.at === CALC.todayJST() && JSON.stringify(d.expire) === JSON.stringify(['2000-01-01', '2999-01-01']), d);
    t('メニューの札: 氏名・電話・番号を残さない', raw && !/甲野|コウノ|000-0000|x@example|0000-4000/.test(raw), raw);
    const L2 = load({ role: 'field', tables: { ats_applicants: rows } });
    await L2.ctx.boot_(); await settle();
    t('メニューの札: 現場端末では書かない', L2.ls.getItem('ats_menu_due') === null);
    /* 消した記録の一覧 */
    const rd = L.reads().find((x) => x.table === 'audit_log');
    t('消した記録: 操作記録の ats_purge の行を新しい順に20件まで読む', rd && rd.ops.some((o) => o[0] === 'eq' && o[1] === 'entity' && o[2] === 'ats_purge') && rd.ops.some((o) => o[0] === 'limit' && o[1] === 20), rd && rd.ops);
    L.ctx.tab = 'expire'; L.ctx.paintExpire_();
    const ex = L.els['p-expire'].innerHTML;
    t('消した記録: 日時（日本時間）・消した人・人数・書類の件数を出す。0039 より前の行は書類を「記録なし」', /これまでに消した記録/.test(ex) && ex.includes('2026-10-29 10:02') && ex.includes('kakuu@example.com') && /<td class="num">2<\/td><td class="num">3<\/td>/.test(ex) && /記録なし/.test(ex), ex.slice(ex.indexOf('これまで')));
    L.ctx.purgeLog = 'loading'; L.ctx.paintExpire_();
    t('消した記録: 読み込み中は「読み込んでいます」と出す（読めなかったと出さない）', /読み込んでいます/.test(L.els['p-expire'].innerHTML) && !/読めませんでした/.test(L.els['p-expire'].innerHTML));
    const L3 = await opened({ tableErr: { audit_log: { code: '42501', message: 'denied' } } });
    L3.ctx.paintExpire_();
    t('消した記録: 読めなくても画面は動き、「読めませんでした」と出す', /記録を読めませんでした/.test(L3.els['p-expire'].innerHTML));
  }
  {
    /* help.html の応募者向けの文と保管の月数をそろえる */
    const HELP = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8');
    const hm = /var HELP_RETAIN_MONTHS=(\d+);/.exec(S);
    t('help.html の保管期間・ats.html の HELP_RETAIN_MONTHS・既定の月数が同じ（6か月）',
      hm && Number(hm[1]) === CALC.normSettings(null).retainMonths && HELP.includes('選考が終わった日から' + hm[1] + 'か月で'), hm && hm[1]);
    t('help.html の応募者向けの文に、利用目的・保管期間・問い合わせ先（施設情報の support から差し込む欄）がある',
      /id="privacy"/.test(HELP) && /利用する目的/.test(HELP) && /保管する期間/.test(HELP) && (HELP.match(/data-sup="contact"/g) || []).length === 2 && (HELP.match(/data-sup="hours"/g) || []).length === 2);
    const L = await opened({});
    L.ctx.settings = CALC.normSettings({ retain_months: 12 }); L.ctx.paintSettings_();
    const sh = L.els['p-settings'].innerHTML;
    L.ctx.settings = CALC.normSettings({ retain_months: 6 }); L.ctx.paintSettings_();
    t('設定: 保管の月数が help.html の文（6か月）と違う時だけ知らせる', /今の設定（12か月）と合いません/.test(sh) && !/合いません/.test(L.els['p-settings'].innerHTML));
  }

  group('14. 入力を消さない（描き直しても戻す・離れる前に保存を聞く）・書類を左に出して入力・PDF から読み取る（2026-10-29）');
  {
    const L = await opened({ rpc: { ats_put: (a) => ({ ok: true, row: Object.assign(app(), a.p_row, { rev: 4 }) }) } });
    L.ctx.paintDetail_();
    const job = L.el('p-job'); job.value = '生活相談員'; L.ctx.onInput_({ target: job });
    const sum = L.el('c-sum'); sum.value = '架空の連絡'; L.ctx.onInput_({ target: sum });
    job.value = ''; sum.value = '';               /* 読み込みで板が描き直された（打った値が消えた）とみなす */
    L.ctx.paintDetail_();
    t('板を描き直しても、打った値を戻す（入職準備・連絡の記録）', job.value === '生活相談員' && sum.value === '架空の連絡');
    const nm = L.el('f-name'); nm.value = '甲野 一郎'; L.ctx.onInput_({ target: nm });
    await L.ctx.saveBasic_(); await settle();
    t('基本情報を保存しても、まだ保存していない入職準備の値は消さない', job.value === '生活相談員' && L.ctx.hasDraft_('p-') && !L.ctx.hasDraft_('f-'));
    /* 閉じる: やめる → 残る */
    L.ctx.openDlg_ = (o) => { L.asks.push(o); return Promise.resolve(false); };
    await L.ctx.closeDetail_(false); await settle();
    const ask = L.asks[L.asks.length - 1];
    t('保存していない値がある時に閉じると「保存して進む／保存せずに進む」を聞く（やめれば閉じない）', ask && ask.ok === '保存して進む' && ask.alt === '保存せずに進む' && /入職準備・連絡の記録/.test(ask.lines[0]) && L.ctx.curId === UID(1), ask && ask.lines);
    /* 保存して進む → 入職準備と連絡の記録を保存してから閉じる */
    L.ctx.openDlg_ = (o) => { L.asks.push(o); return Promise.resolve(true); };
    await L.ctx.closeDetail_(false); await settle();
    const puts = L.rpcs().filter((x) => x.name === 'ats_put');
    const ins = L.reads().filter((x) => x.table === 'ats_contacts' && x.ops.some((o) => o[0] === 'insert'));
    t('「保存して進む」は入職準備と連絡の記録を保存してから閉じる', puts.some((x) => x.args.p_row.prep) && ins.length === 1 && L.ctx.curId === '' && !L.ctx.hasDraft_(), { puts: puts.length, ins: ins.length, cur: L.ctx.curId });
    /* 保存せずに進む */
    await L.ctx.openDetail_(UID(1)); await settle();
    const nm2 = L.el('f-kana'); nm2.value = 'コウノ'; L.ctx.onInput_({ target: nm2 });
    L.ctx.openDlg_ = (o) => Promise.resolve('alt');
    const n0 = L.rpcs().length;
    await L.ctx.closeDetail_(false); await settle();
    t('「保存せずに進む」は保存せずに閉じる', L.ctx.curId === '' && L.rpcs().length === n0 && !L.ctx.hasDraft_());
    /* 手段を選んだだけでは聞かない */
    await L.ctx.openDetail_(UID(1)); await settle();
    const ch = L.el('c-ch'); ch.value = 'メール'; L.ctx.onChange_({ target: ch });
    let asked = 0; L.ctx.openDlg_ = () => { asked++; return Promise.resolve(true); };
    await L.ctx.closeDetail_(false); await settle();
    /* 保存の返事を待つ間に別の方を開いたら、その方の打ちかけを消さない */
    {
      let rel; const g = new Promise((r) => { rel = r; });
      const L2 = await opened({ tables: { ats_applicants: [app(), app({ id: UID(2), name: '乙川 花子' })], ats_interviews: [], ats_settings: [], ats_contacts: [] },
        rpc: { ats_put: (a) => g.then(() => ({ ok: true, row: Object.assign(app(), a.p_row, { rev: 9 }) })) } });
      L2.el('f-name').value = '甲野 一郎';
      const pr = L2.ctx.saveBasic_(); await settle();
      L2.ctx.curId = UID(2); L2.ctx.drafts = { 'f-kana': { v: 'オツカワ' } };
      rel(); await pr; await settle();
      t('保存の返事を待つ間に別の方を開いても、その方の打ちかけは消さない', L2.ctx.drafts['f-kana'] && L2.ctx.drafts['f-kana'].v === 'オツカワ');
    }
    t('連絡の手段・向きを選んだだけでは聞かずに閉じる', asked === 0 && L.ctx.curId === '');
    /* 面接を打ちかけで別の面接を直そうとしたら確かめる */
    await L.ctx.openDetail_(UID(1)); await settle();
    const ia = L.el('i-at'); ia.value = '2026-11-02T10:00'; L.ctx.onInput_({ target: ia });
    let ivAsk = 0; L.ctx.openDlg_ = (o) => { ivAsk++; return Promise.resolve(false); };
    L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: () => false, getAttribute: (k) => (k === 'data-act' ? 'iv-cancel' : '') }) } }); await settle();
    t('面接を打ちかけで「直すのをやめる」と、捨ててよいか確かめる（やめれば残る）', ivAsk === 1 && L.ctx.hasDraft_('i-'));
    /* 直している面接の打ちかけを持ったまま同じ方を開き直しても、「新しい面接」の欄に移さない（二重にしない） */
    L.ctx.ivs = [{ id: UID(9), applicant_id: UID(1), round: 1, held_at: NOW_ISO, interviewers: ['架空 面接官甲'] }];
    L.ctx.ivEdit = UID(9);
    await L.ctx.openDetail_(UID(1)); await settle();
    t('同じ方を開き直しても、直している面接と打ちかけの値はそのまま', L.ctx.ivEdit === UID(9) && L.ctx.hasDraft_('i-') && /第1回の面接を直す/.test(L.els['a-pane'].innerHTML));
    /* 保存していない基本情報があれば職員マスタへ登録しない */
    const fk = L.el('f-kana'); fk.value = 'コウノ'; L.ctx.onInput_({ target: fk });
    t('保存していない基本情報があれば、職員マスタへの登録に進まない', (await L.ctx.regStart_()) === 'dirty' && /基本情報を保存/.test(L.els['d-msg'].textContent));
    t('ページを離れる時も、保存していない値があれば止める', (() => { const e = { preventDefault() { e.p = true; } }; L.ctx.onBeforeUnload_(e); return e.p === true; })());
  }
  {
    const row = app({ tenant_id: '00000000-0000-4000-8000-000000000001', name: '甲野 一郎', kana: null, address: null, email: null, phones: [] });
    const fileRow = { id: UID(41), applicant_id: UID(1), object_key: 'k1', file_name: '履歴書（架空）.pdf', size_bytes: 10, created_at: NOW_ISO };
    const L = await opened({ row, tables: { ats_applicants: [row], ats_interviews: [], ats_settings: [], ats_contacts: [], ats_files: [fileRow] } });
    await L.ctx.loadFiles_(UID(1)); await settle();
    t('書類の一覧に「開いて入力」がある', /data-act="file-view"/.test(L.ctx.filesInner_(L.ctx.apps[0])));
    await L.ctx.openViewer_(UID(41)); await settle();
    const vw = L.els['a-viewer'].innerHTML;
    t('開いて入力: 置き場から取ってきた PDF を左の枠に出す（メモリの blob・リンクは作らない）', L.stores().some((x) => x.op === 'download' && x.args[0] === 'k1') && !L.stores().some((x) => x.op === 'createSignedUrl')
      && /<iframe[^>]*src="blob:kakuu-1"/.test(vw) && /この PDF から読み取る/.test(vw) && !L.els['a-viewer'].hidden);
    L.ctx.pdfText_ = () => Promise.resolve('ふりがな こうの いちろう\n氏 名 甲野 一郎\n昭和55年 4月 3日生\n現住所 熊本県架空市1-2-3\n電話 000-0000-0001\nE-mail x@example.com');
    let dlg = null;
    L.ctx.openDlg_ = (o) => { dlg = o; for (let i = 0; i < 7; i++) L.el('rs-' + i).checked = true; return Promise.resolve(o.collect()); };
    L.el('f-name').value = '甲野 一郎';
    const n0 = L.rpcs().length;
    await L.ctx.readViewer_(); await settle();
    t('読み取り: 拾った項目と今の欄を見比べる窓を出す（同じ値の項目は選べない）', dlg && /読み取った値/.test(dlg.bodyHtml) && /id="rs-0"[^>]*disabled/.test(dlg.bodyHtml) && /同じ/.test(dlg.bodyHtml), dlg && dlg.bodyHtml);
    t('読み取り: 選んだ項目を右の欄に入れる（和暦の生年月日は西暦で）', L.els['f-kana'].value === 'こうの いちろう' && L.els['f-birth'].value === '1980-04-03' && L.els['f-addr'].value === '熊本県架空市1-2-3' && L.els['f-phones'].value === '000-0000-0001' && L.els['f-email'].value === 'x@example.com');
    t('読み取り: 入れただけで保存はしない（保存していない入力として扱う）', L.rpcs().length === n0 && L.ctx.hasDraft_('f-') && /まだ保存していません/.test(L.els['d-msg'].textContent));
    L.ctx.pdfText_ = () => Promise.resolve('   ');
    await L.ctx.readViewer_(); await settle();
    t('文字の無い PDF（手書き・スキャン）は「左を見ながら入力」を出す', /文字が入っていません/.test(L.els['a-viewer'].innerHTML));
    L.ctx.openDlg_ = () => Promise.resolve('alt');
    await L.ctx.closeDetail_(false); await settle();
    t('詳細を閉じたら左の書類も閉じ、メモリの blob の URL を捨てる', L.els['a-viewer'].hidden && (L.ctx.revoked || []).includes('blob:kakuu-1'));
  }

  group('14. 保存の穴（連打の止め・最初の連絡の時刻の知らせ・戻るで復元した時の守り・2026-11-28）');
  {
    const row0 = app({ first_contact_at: null, stage: 'applied' });
    const okPut = (a) => ({ ok: true, row: Object.assign({}, row0, a.p_row, { rev: row0.rev + 1 }) });
    const inserts = (L) => L.reads().filter((x) => x.table === 'ats_contacts' && x.ops.some((o) => o[0] === 'insert')).length;
    const setC = (L) => { L.el('c-sum').value = '架空の連絡'; L.el('c-dir').value = 'out'; L.el('c-ch').value = 'tel'; };
    {
      const L = await opened({ row: row0, tables: { ats_applicants: [row0], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] }, rpc: { ats_put: okPut } });
      setC(L);
      const p1 = L.ctx.addContact_(), p2 = L.ctx.addContact_();
      const r = await Promise.all([p1, p2]); await settle();
      t('「連絡を記録」を2回続けて押しても連絡は1行だけ入る（2回目は送らない）', inserts(L) === 1 && r[0] === true && r[1] === false, { ins: inserts(L), r });
      t('最初の連絡の時刻を付けられた時は「連絡を記録しました。」', L.els['d-msg'].textContent === '連絡を記録しました。' && /ok/.test(L.els['d-msg'].className), L.els['d-msg'].textContent);
      setC(L);
      await L.ctx.addContact_(); await settle();
      t('送り終えた後はもう一度記録できる（送信中の印が戻る）', inserts(L) === 2 && L.ctx.contactBusy === false, inserts(L));
    }
    for (const [label, put, re] of [
      ['ok でない（受け付けない）', () => ({ ok: false }), /入りませんでした/],
      ['他で直された（conflict）', () => ({ ok: false, conflict: true }), /他で直されていた/],
      ['確かめ中（pending）', () => ({ ok: false, reason: 'pending' }), /確かめ中/],
      ['通信の失敗（投げた）', () => ({ __error: { message: 'Failed to fetch' } }), /入りませんでした/]]) {
      const L = await opened({ row: row0, tables: { ats_applicants: [row0], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] }, rpc: { ats_put: put } });
      setC(L);
      const r = await L.ctx.addContact_(); await settle();
      const m = L.els['d-msg'].textContent;
      t('最初の連絡の時刻が ' + label + ' の時は「時刻は入っていない」と知らせる（連絡の行は入ったと伝え、「記録しました」だけで終えない）', r === true && inserts(L) === 1 && /^連絡を記録しました。最初の連絡の時刻は/.test(m) && re.test(m) && /warn/.test(L.els['d-msg'].className), m);
      t('… ' + label + ' の後も送信中の印が戻る', L.ctx.contactBusy === false);
    }
    {
      const L = await opened({ row: row0, tables: { ats_applicants: [row0], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] }, tableErr: { ats_contacts: { message: 'Failed to fetch' } } });
      setC(L);
      const r = await L.ctx.addContact_(); await settle();
      t('連絡の行が入らなかった時は「記録しました」と出さず、送信中の印を戻す', r === false && !/記録しました/.test(L.els['d-msg'].textContent) && L.ctx.contactBusy === false, L.els['d-msg'].textContent);
    }
    {
      const L = await opened({ row: row0, tables: { ats_applicants: [row0], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] }, rpc: { ats_put: okPut } });
      L.el('f-name').value = '甲野 一郎';
      const n0 = L.rpcs().filter((x) => x.name === 'ats_put').length;
      const r = await Promise.all([L.ctx.saveBasic_(), L.ctx.saveBasic_()]); await settle();
      const n1 = L.rpcs().filter((x) => x.name === 'ats_put').length;
      t('「基本情報を保存」を2回続けて押しても送るのは1回だけ（2回目は busy で送らない）', n1 - n0 === 1 && r[0] === 'ok' && r[1] === 'busy', { sent: n1 - n0, r });
      t('… 送り終えた後は送信中の印が戻る', L.ctx.basicBusy === false);
    }
    {
      const L = await opened({ row: row0, tables: { ats_applicants: [row0], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] }, rpc: { ats_put: () => ({ __error: { message: 'Failed to fetch' } }) } });
      L.el('f-name').value = '甲野 一郎';
      const r = await L.ctx.saveBasic_(); await settle();
      t('基本情報の保存が通信の失敗でも送信中の印が戻る（押し直せる）', r === 'error' && L.ctx.basicBusy === false, r);
    }
    t('送っている間はボタンも押せなくする（基本情報・連絡の記録）', /basicBusy=true; actBusy_\('save-basic',true\)/.test(S) && /contactBusy=true; actBusy_\('add-contact',true\)/.test(S) && /function actBusy_\(act,on\)\{[^\n]*\.disabled=!!on/.test(S));
    t('戻るで復元した時（pageshow の persisted）に現場用なら、端末の用途の切り替えと同じ道（onStorage_）で読み込み直す',
      /window\.addEventListener\('pageshow',function\(e\)\{ try\{ if\(e&&e\.persisted&&isField\(\)\) onStorage_\(\{key:DEVICE_KEY,newValue:'field'\}\); \}catch\(err\)\{ atsNote_\(/.test(S));
  }

  group('15. メールから読み込む（代表者の決定 2026-12-04）');
  {
    const MURL = 'https://script.google.com/macros/s/AKfycbKAKUU_kakuu-0123456789abcdef/exec';
    const BAD = '<img src=x onerror=alert(1)>';
    const BADN = '<img src=x onerror=alert()>';   /* 数字の入った氏名は拾わないので、氏名に入れる方は数字なし */
    const T = CALC.todayJST();
    const isoAgo = (d) => new Date(Date.now() - d * 86400000).toISOString();
    const JM = (no) => ['【ジョブメドレー】応募がありました', '■応募求人', '架空事業所 生活相談員（契約職員）', '■応募者', '会員番号 ' + no].join('\n');
    const ITEMS = [
      { at: isoAgo(1), site: 'ジョブメドレー', text: JM('7654321') },
      { at: isoAgo(2), site: 'Indeed', text: 'Indeed\n乙川 花子さんから応募がありました\n介護職員/パート • 架空市' },
      { at: isoAgo(3), site: 'ジョブメドレー', text: JM('1111111') },
      { at: isoAgo(4), site: BAD, text: '氏名：' + BADN + '\n' + BAD }
    ];
    const SETT = [{ mail_url: MURL }];
    const base = (o) => Object.assign({ tables: { ats_applicants: [app({ id: UID(1), stage: 'applied', note_text: '（応募の知らせから）\n会員番号: 1111111' })], ats_interviews: [], ats_settings: SETT, staff_names: [], ats_contacts: [] },
      rpc: { ats_put: (a) => ({ ok: true, row: Object.assign({ id: UID(5), rev: 1, no: 2 }, a.p_row) }) } }, o || {});
    /* 窓は開いたまま（約束を返さない）にして、閉じるのは試験が決める */
    function dlgs(L) {
      const list = [];
      L.ctx.openDlg_ = (o) => new Promise((r) => { list.push({ o, close: r }); });
      return list;
    }
    function mailFetch(L, answer) {
      const calls = [];
      L.ctx.fetch = (url, o) => {
        calls.push({ url, opt: o, body: JSON.parse(o.body) });
        if (url !== MURL) return Promise.reject(new Error('知らない宛先'));
        const r = typeof answer === 'function' ? answer() : answer;
        if (r === 'NET') return Promise.reject(new Error('Failed to fetch'));
        if (r && typeof r.then === 'function') return r;
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(r))) });
      };
      return calls;
    }
    const notes = (L) => { const n = []; L.ctx.window.SUErrors = { note() { n.push(JSON.stringify([].slice.call(arguments))); } }; return n; };

    {
      const L = await opened(base({ tables: { ats_applicants: [app()], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] } }));
      const D = dlgs(L);
      L.ctx.pasteApplicant_();
      t('読み込み口が空: 「メールから読み込む」を出さない（今の窓のまま）', L.ctx.settings.mailUrl === '' && D[0] && !/mail-read/.test(D[0].o.bodyHtml) && /id="d-paste"/.test(D[0].o.bodyHtml));
      t('読み込み口が空: mailRead_ を呼んでも通信しない', (await L.ctx.mailRead_()) === 'nourl' && L.fetches.length === 0);
    }
    {
      const L = await opened(base({ tables: { ats_applicants: [app()], ats_interviews: [], ats_settings: [{ mail_url: 'https://evil.example/macros/s/AKfycbKAKUU_kakuu-0123456789/exec' }], staff_names: [], ats_contacts: [] } }));
      const D = dlgs(L);
      L.ctx.pasteApplicant_();
      t('読み込み口の形が違う値は空として扱う（ボタンを出さない）', L.ctx.settings.mailUrl === '' && !/mail-read/.test(D[0].o.bodyHtml));
    }
    {
      const L = await opened(base());
      const N = notes(L);
      const D = dlgs(L);
      L.ctx.pasteApplicant_();
      t('読み込み口がある: 窓1に「📧 メールから読み込む」と説明（貼り付けの欄はそのまま）', /data-act="mail-read">📧 メールから読み込む<\/button>/.test(D[0].o.bodyHtml)
        && D[0].o.bodyHtml.includes('代表のメールに届いた、この30日の応募の知らせ（ジョブメドレー・Indeed）を読み込みます。読んだ文面は保存しません。') && /id="d-paste"/.test(D[0].o.bodyHtml));
      t('開いただけでは通信しない', L.fetches.length === 0);
      const calls = mailFetch(L, { ok: true, ver: 1, days: 30, items: ITEMS, more: true });
      const w0 = L.writes.length;
      const r = await L.ctx.mailRead_(); await settle();
      t('押すと読み込み口へ1回だけ送る（POST・text/plain・redirect:follow・action:list とログインの証明）', r === 'ok' && calls.length === 1 && calls[0].opt.method === 'POST'
        && calls[0].opt.headers['Content-Type'] === 'text/plain;charset=utf-8' && calls[0].opt.redirect === 'follow'
        && JSON.stringify(calls[0].body) === JSON.stringify({ action: 'list', accessToken: 'at-kakuu' }), calls[0] && calls[0].body);
      const lw = D[D.length - 1];
      const h = lw && lw.o.bodyHtml || '';
      t('一覧の窓: 1行＝1人（4行）・届いた日・サイト・名前（会員番号）・「台帳にあり」か「まだ」', lw && lw.o.noOk === true && (h.match(/<tr><td>/g) || []).length === 4
        && h.includes('会員番号 7654321') && h.includes('乙川 花子') && /<td>Indeed<\/td>/.test(h) && /<td>ジョブメドレー<\/td>/.test(h), h.slice(0, 400));
      t('台帳にある方（同じ会員番号）は「台帳にあり」で足すボタンが無い', /会員番号 1111111<\/td><td>台帳にあり<\/td>/.test(h) && (h.match(/data-act="mail-add"/g) || []).length === 3, h);
      t('more が true なら「新しい50通までを出しています」', lw.o.lines.join('').includes('新しい50通までを出しています'));
      t('危ない文字（site・text から拾った値）は素のまま出ない・決まった2つ以外のサイトは「その他」', !/<img/i.test(h) && /<td>その他<\/td>/.test(h) && h.includes('&lt;img src=x onerror=alert()&gt;'));
      t('読んでも端末に何も書かない（localStorage・sessionStorage）', L.writes.length === w0, L.writes.slice(w0));
      /* 足す: 台帳に無い行（会員番号 7654321）→ 確かめの窓（今の pasteConfirm_）→ 足したら一覧へ戻り「台帳にあり」 */
      const i0 = L.ctx.mail.rows.findIndex((x) => x.p.member_no === '7654321');
      let opened5 = '';
      L.ctx.openDetail_ = (id) => { opened5 = id; };
      const nd = D.length;
      const pa = L.ctx.mailAdd_(i0);
      const cw = D[nd];
      t('「確かめて足す」: 今の確かめの窓（読み取った内容を確かめる）に会員番号・経路が入る', cw && cw.o.title === '読み取った内容を確かめる' && /value="ジョブメドレー"/.test(cw.o.bodyHtml) && /会員番号: 7654321/.test(cw.o.bodyHtml));
      t('確かめの窓へ進んでも一覧を捨てない（一覧の窓が閉じた知らせでは捨てない）', (lw.close(null), await settle(), L.ctx.mail !== null));
      const ROW = { name: '丙田 三郎', kana: null, received_on: T, stage: 'applied', sources: ['ジョブメドレー'], jobs: ['生活相談員'], quals_text: null, gender: null, birth_date: null, phones: [], email: null, address: null, note_text: '（応募の知らせから）\n会員番号: 7654321' };
      cw.close(ROW);
      const ok = await pa; await settle();
      const put = L.rpcs().filter((x) => x.name === 'ats_put');
      t('足す: ats_put を新規で1回・詳細は開かずに一覧へ戻る', ok === true && put.length === 1 && put[0].args.p_rev === null && opened5 === '' && L.ctx.apps.length === 2);
      const back = D[D.length - 1];
      t('戻った一覧ではその行が「台帳にあり」（足すボタンが1つ減る）', back !== cw && back.o.bodyHtml.includes('台帳にあり') && (back.o.bodyHtml.match(/data-act="mail-add"/g) || []).length === 2);
      t('足した行はもう足せない（窓を出さない）', (await L.ctx.mailAdd_(i0)) === false && D[D.length - 1] === back);
      t('記録（su-errors の note）に何も出ていない', N.length === 0, N);
      back.close(null); await settle();
      t('一覧の窓を閉じたら読んだ一覧は空', L.ctx.mail === null && L.ctx.mailBusy === false);
      t('通し: 端末に本文・氏名を書かない', !L.writes.some((w) => /甲野|乙川|丙田|会員番号|応募|onerror/.test(String(w[3] || ''))), L.writes);
    }
    {
      /* 名前の無い知らせだけの0件 */
      const L = await opened(base());
      dlgs(L); L.ctx.pasteApplicant_();
      mailFetch(L, { ok: true, items: [], more: false });
      await L.ctx.mailRead_(); await settle();
      t('0件: 「この30日に、読み込める応募の知らせはありませんでした」', /この30日に、読み込める応募の知らせはありませんでした/.test(L.els['d-mail-msg'].textContent) && L.ctx.mail === null);
    }
    for (const [label, ans, re] of [
      ['error:auth', { ok: false, error: 'auth', message: '甲野 一郎' }, /管理者（2段階認証）でログインし直してから、もう一度お試しください。/],
      ['error:gmail', { ok: false, error: 'gmail', message: '甲野 一郎' }, /メールを読み込めませんでした。文面を貼って足してください。/],
      ['通信の失敗', 'NET', /メールを読み込めませんでした。文面を貼って足してください。/],
      ['応答の形が違う（items が配列でない）', { ok: true, items: 'x' }, /メールを読み込めませんでした。文面を貼って足してください。/],
      ['JSON でない', () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new Error('甲野')) }), /メールを読み込めませんでした。/],
      ['HTTP が成功でない', () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }), /メールを読み込めませんでした。/]]) {
      const L = await opened(base());
      const N = notes(L);
      const D = dlgs(L); L.ctx.pasteApplicant_();
      mailFetch(L, ans);
      const r = await L.ctx.mailRead_(); await settle();
      t(label + ': 文を出し、一覧は出さない・貼り付けの窓のまま・押し直せる', re.test(L.els['d-mail-msg'].textContent) && /ng/.test(L.els['d-mail-msg'].className) && D.length === 1 && L.ctx.mail === null && L.ctx.mailBusy === false, { r, m: L.els['d-mail-msg'].textContent });
      t(label + ': 記録には決まった短い語だけ（応答の文・氏名を出さない）', N.length === 1 && !/甲野|onerror/.test(N[0]), N);
    }
    {
      const L = await opened(base());
      L.db.auth.getSession = () => Promise.resolve({ data: { session: null } });
      dlgs(L); L.ctx.pasteApplicant_();
      const calls = mailFetch(L, { ok: true, items: ITEMS });
      await L.ctx.mailRead_(); await settle();
      t('ログインの証明が取れない時は送らずに断る', calls.length === 0 && /管理者（2段階認証）でログインし直して/.test(L.els['d-mail-msg'].textContent));
    }
    {
      /* 20秒の時間切れ */
      const L = await opened(base());
      dlgs(L); L.ctx.pasteApplicant_();
      mailFetch(L, () => new Promise(() => {}));
      const st = L.ctx.setTimeout;
      L.ctx.setTimeout = (fn, ms) => { if (ms === 20000) { setImmediate(fn); return 1; } return st(fn, ms); };
      const r = await L.ctx.mailRead_(); await settle();
      L.ctx.setTimeout = st;
      t('20秒で返らなければ打ち切って「読み込めませんでした」', r === 'timeout' && /メールを読み込めませんでした/.test(L.els['d-mail-msg'].textContent) && L.ctx.mailBusy === false, r);
    }
    {
      /* 二重押し・読んでいる間に世代が変わる */
      const L = await opened(base());
      const D = dlgs(L); L.ctx.pasteApplicant_();
      let go; const calls = mailFetch(L, () => new Promise((r) => { go = r; }));
      const p1 = L.ctx.mailRead_();
      const r2 = await L.ctx.mailRead_();
      await settle();
      t('読んでいる間はもう一度押しても送らない', r2 === 'busy' && calls.length === 1 && L.ctx.mailBusy === true);
      L.ctx.gen++;
      go({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, items: ITEMS }) });
      const r1 = await p1; await settle();
      t('読んでいる間に世代が変わったら答えを捨てる（一覧を出さない・押し直せる）', r1 === 'stale' && L.ctx.mail === null && D.length === 1 && L.ctx.mailBusy === false, r1);
    }
    {
      /* 読んでいる間に窓1を閉じた */
      const L = await opened(base());
      const D = dlgs(L); L.ctx.pasteApplicant_();
      L.ctx.dlgDone_ = function w1() {};
      let go; mailFetch(L, () => new Promise((r) => { go = r; }));
      const p1 = L.ctx.mailRead_(); await settle();
      L.ctx.dlgDone_ = null;
      go({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, items: ITEMS }) });
      t('読んでいる間に窓を閉じたら答えを捨てる', (await p1) === 'stale' && L.ctx.mail === null && D.length === 1);
    }
    {
      /* タブを変えた・10分操作が無い */
      const L = await opened(base());
      dlgs(L); L.ctx.pasteApplicant_();
      mailFetch(L, { ok: true, items: ITEMS });
      let idle = null; const st = L.ctx.setTimeout;
      L.ctx.setTimeout = (fn, ms) => { if (ms === 600000) { idle = fn; return 2; } return st(fn, ms); };
      await L.ctx.mailRead_(); await settle();
      t('読めた後は10分の時計がある', L.ctx.mail !== null && typeof idle === 'function');
      idle(); await settle();
      t('10分操作が無ければ読んだ一覧を捨てる', L.ctx.mail === null);
      await L.ctx.mailRead_(); await settle();
      t('読み直した後にタブを変えたら捨てる', L.ctx.mail !== null && (L.ctx.setTab_('dash'), L.ctx.mail === null));
      L.ctx.setTimeout = st;
    }
    {
      /* 設定: 読み込み口の欄と保存 */
      const L = await opened(base({ tables: { ats_applicants: [app()], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] } }));
      L.ctx.paintSettings_();
      t('設定に読み込み口の欄（ラベルつき）がある', /<label for="set-mail">応募の知らせのメールの読み込み口（URL）<\/label><input id="set-mail" type="url"/.test(L.els['p-settings'].innerHTML));
      L.el('set-items').value = '通勤'; L.el('set-retain').value = '6'; L.el('set-lost').value = '90'; L.el('set-iv').value = '';
      L.el('set-mail').value = '';
      await L.ctx.saveSettings_(); await settle();
      t('変えていなければ ats_mail_url_put は呼ばない', !L.rpcs().some((x) => x.name === 'ats_mail_url_put'));
      L.el('set-mail').value = 'https://evil.example/exec';
      const n0 = L.rpcs().length;
      t('違う形の URL は何も保存しない（RPC を呼ばない）', (await L.ctx.saveSettings_()) === false && L.rpcs().length === n0 && /の形で入れてください/.test(L.els['a-msg'].textContent));
      L.el('set-mail').value = ' ' + MURL + ' ';
      L.db.rpc = ((orig) => function (name, args) { if (name === 'ats_mail_url_put') { L.log.push({ kind: 'rpc', name, args }); return Promise.resolve({ data: { ok: true, row: { mail_url: args.p_url } }, error: null }); } return orig.call(this, name, args); })(L.db.rpc);
      const ok = await L.ctx.saveSettings_(); await settle();
      t('正しい形は ats_mail_url_put（p_url）で保存し、ボタンが出るようになる', ok === true && L.rpcs().some((x) => x.name === 'ats_mail_url_put' && x.args.p_url === MURL) && L.ctx.settings.mailUrl === MURL && /設定を保存しました/.test(L.els['a-msg'].textContent));
      L.el('set-iv').value = '架空 面接官甲';
      await L.ctx.saveSettings_(); await settle();
      t('ほかの設定を保存しても読み込み口は消えない', L.ctx.settings.mailUrl === MURL);
      L.el('set-mail').value = '';
      await L.ctx.saveSettings_(); await settle();
      t('空にすると null で保存し、ボタンを出さない', L.rpcs().filter((x) => x.name === 'ats_mail_url_put').pop().args.p_url === null && L.ctx.settings.mailUrl === '');
    }
    {
      const L = await opened(base({ tables: { ats_applicants: [app()], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
        rpc: { ats_mail_url_put: () => ({ __error: { code: 'PGRST202', message: 'Could not find the function' } }) } }));
      L.ctx.paintSettings_();
      L.el('set-items').value = '通勤'; L.el('set-retain').value = '6'; L.el('set-lost').value = '90'; L.el('set-iv').value = '';
      L.el('set-mail').value = MURL;
      const ok = await L.ctx.saveSettings_(); await settle();
      t('RPC がまだ無い本番: 「まだ使えません」と出し、ほかの設定は保存済み・ボタンは出さない', ok === false && /まだ使えません/.test(L.els['a-msg'].textContent) && /ほかの設定は保存しました/.test(L.els['a-msg'].textContent) && L.ctx.settings.mailUrl === '', L.els['a-msg'].textContent);
    }
    t('メールの読み込みは stfPost_・SUStf を通さない（職員マスタの切り替えに乗らない）', !/stfPost_|SUStf/.test(S.slice(S.indexOf('\nfunction mailFetch_('), S.indexOf('\nfunction mailRead_('))));
  }

  group('16. メールから読み込む: 本物の窓（openDlg_）で窓1 → 一覧 → 確かめの窓と進む（2026-12-04）');
  {
    const MURL = 'https://script.google.com/macros/s/AKfycbKAKUU_kakuu-0123456789abcdef/exec';
    const JM = ['【ジョブメドレー】応募がありました', '■応募求人', '架空事業所 生活相談員（契約職員）', '■応募者', '会員番号 7654321'].join('\n');
    const L = await opened({ tables: { ats_applicants: [app({ id: UID(1), stage: 'applied', note_text: '' })], ats_interviews: [], ats_settings: [{ mail_url: MURL }], staff_names: [], ats_contacts: [] },
      rpc: { ats_put: (a) => ({ ok: true, row: Object.assign({ id: UID(5), rev: 1, no: 2 }, a.p_row) }) } });
    /* 偽の dialog: 聞き手を数え、開いたままの窓に showModal を呼ぶと投げる（ブラウザと同じ） */
    const ls = { click: [], cancel: [] };
    const D = L.els['a-dlg'] = { id: 'a-dlg', innerHTML: '', open: false, showModalErr: 0,
      addEventListener(k, f) { (ls[k] = ls[k] || []).push(f); }, removeEventListener(k, f) { ls[k] = (ls[k] || []).filter((x) => x !== f); },
      showModal() { if (this.open) { this.showModalErr++; throw new Error('InvalidStateError'); } this.open = true; }, close() { this.open = false; },
      querySelector() { return { focus() {} }; } };
    vm.runInContext(cutF(S, 'openDlg_'), L.ctx);
    const press = (which) => ls.click.slice().forEach((f) => f({ target: { closest: () => ({ getAttribute: () => which }) } }));
    L.ctx.fetch = (url, o) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, items: [{ at: new Date(Date.now() - 86400000).toISOString(), site: 'ジョブメドレー', text: JM }], more: false }) });
    L.ctx.openDetail_ = () => {};
    let p1done = 'まだ';
    L.ctx.pasteApplicant_().then((v) => { p1done = v; });
    t('窓1: 聞き手は1つ・文面の欄は5行（メールの区画の分だけ低くする）', ls.click.length === 1 && D.open && /id="d-paste" rows="5"/.test(D.innerHTML));
    await L.ctx.mailRead_(); await settle();
    t('一覧を開く前に窓1を閉じる（窓1の約束が返る・聞き手は1つ・開いたままの窓に showModal を呼ばない）', p1done === false && ls.click.length === 1 && D.open && D.showModalErr === 0 && /mail-add/.test(D.innerHTML), { p1done, n: ls.click.length, e: D.showModalErr });
    const pa = L.ctx.mailAdd_(0);
    t('確かめの窓へ進む時も一覧を閉じてから開く（聞き手は1つ・一覧は捨てない）', ls.click.length === 1 && D.showModalErr === 0 && /d-pname/.test(D.innerHTML) && L.ctx.mail !== null);
    await settle();
    L.el('d-pname').value = '丙田 三郎'; L.el('d-precv').value = CALC.todayJST(); L.el('d-psrc').value = 'ジョブメドレー'; L.el('d-pnote').value = '（応募の知らせから）\n会員番号: 7654321';
    const t0 = L.toasts.length;
    press('ok');
    const ok = await pa; await settle();
    t('確かめの窓の「足す」: 足せて、窓1の「文面を貼ってください」が出ない', ok === true && L.rpcs().filter((x) => x.name === 'ats_put').length === 1 && !L.toasts.slice(t0).some((m) => /文面を貼って/.test(m)), L.toasts.slice(t0));
    t('足した後は一覧へ戻り（聞き手は1つ）その行は「台帳にあり」', ls.click.length === 1 && D.open && D.showModalErr === 0 && /台帳にあり/.test(D.innerHTML) && !/mail-add/.test(D.innerHTML));
    press('no'); await settle();
    t('一覧の「閉じる」で窓を閉じ、聞き手は0・読んだ一覧は空', !D.open && ls.click.length === 0 && L.ctx.mail === null && D.innerHTML === '');
  }

  group('17. メールから読み込む: 反証レビューの直し（足す間のほかの窓・窓の中の失敗の文・10分・読んでいる間の開き直し）（2026-12-04）');
  {
    const MURL = 'https://script.google.com/macros/s/AKfycbKAKUU_kakuu-0123456789abcdef/exec';
    const JM = ['【ジョブメドレー】応募がありました', '■応募求人', '架空事業所 生活相談員（契約職員）', '■応募者', '会員番号 7654321'].join('\n');
    const ITEM = () => ({ at: new Date(Date.now() - 86400000).toISOString(), site: 'ジョブメドレー', text: JM });
    /* 本物の窓の部品と、聞き手を数える偽の dialog で開く */
    async function real(o) {
      const tables = { ats_applicants: [app({ id: UID(1), stage: 'applied', note_text: '' })], ats_interviews: [], ats_settings: [{ mail_url: MURL }], staff_names: [], ats_contacts: [] };
      const tableErr = {};
      const L = await opened(Object.assign({ tables, tableErr }, o || {}));
      const ls = { click: [], cancel: [] };
      const D = L.els['a-dlg'] = { id: 'a-dlg', innerHTML: '', open: false, err: 0,
        addEventListener(k, f) { (ls[k] = ls[k] || []).push(f); }, removeEventListener(k, f) { ls[k] = (ls[k] || []).filter((x) => x !== f); },
        showModal() { if (this.open) { this.err++; throw new Error('InvalidStateError'); } this.open = true; }, close() { this.open = false; },
        querySelector() { return { focus() {} }; } };
      vm.runInContext(cutF(S, 'openDlg_'), L.ctx);
      vm.runInContext(cutF(S, 'askConfirm_'), L.ctx);
      L.ctx.openDetail_ = () => {};
      const press = (which) => ls.click.slice().forEach((f) => f({ target: { closest: () => ({ getAttribute: () => which }) } }));
      const fill = () => { L.el('d-pname').value = '丙田 三郎'; L.el('d-precv').value = CALC.todayJST(); L.el('d-psrc').value = 'ジョブメドレー'; L.el('d-pnote').value = '（応募の知らせから）\n会員番号: 7654321'; };
      return { L, D, ls, press, fill, tables, tableErr };
    }
    const okFetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, items: [ITEM()], more: false }) });
    /* 窓1 → 一覧 → 確かめの窓まで進め、ats_put の答えを試験が決める */
    async function toConfirm(R) {
      let answer; const putP = new Promise((r) => { answer = r; });
      R.L.db.rpc = ((orig) => function (name, args) { if (name === 'ats_put') { R.L.log.push({ kind: 'rpc', name, args }); return putP; } return orig.call(this, name, args); })(R.L.db.rpc);
      R.L.ctx.fetch = okFetch;
      R.L.ctx.pasteApplicant_();
      await R.L.ctx.mailRead_(); await settle();
      const pa = R.L.ctx.mailAdd_(0); await settle();
      R.fill(); R.press('ok'); await settle();
      return { pa, answer };
    }
    {
      /* 軽1: 足す答えを待つ間にほかの窓を開いた */
      const R = await real();
      const { pa, answer } = await toConfirm(R);
      t('「足す」を押すと確かめの窓は閉じ、答えを待つ', !R.D.open && R.ls.click.length === 0 && R.L.ctx.mail !== null);
      R.L.ctx.askConfirm_('別の確かめ', ['架空の確かめ'], 'はい');
      answer({ data: { ok: true, row: Object.assign({ id: UID(5), rev: 1, no: 2 }, { name: '丙田 三郎', received_on: CALC.todayJST(), note_text: '（応募の知らせから）\n会員番号: 7654321' }) }, error: null });
      const ok = await pa; await settle();
      t('答えを待つ間にほかの窓を開いていたら、一覧で上書きしない（ほかの窓が残る・聞き手は1つ）', ok === true && R.D.open && /別の確かめ/.test(R.D.innerHTML) && R.ls.click.length === 1 && R.D.err === 0, R.D.innerHTML.slice(0, 120));
      t('… その時は読んだ一覧を捨てる', R.L.ctx.mail === null);
    }
    {
      /* 軽2: 書けなかったと分かる断り → 一覧の窓の中に文 */
      const R = await real();
      const { pa, answer } = await toConfirm(R);
      answer({ data: { ok: false }, error: null });
      await pa; await settle();
      t('足せなかった（断り）: 文を一覧の窓の中に出す（画面の上の欄には出さない）・その行はまだ足せる', R.D.open && /<p class="msg ng" role="alert">足せませんでした（1件も入っていません）。<\/p>/.test(R.D.innerHTML) && /mail-add/.test(R.D.innerHTML) && !R.L.el('a-msg').textContent, R.L.el('a-msg').textContent);
    }
    {
      /* 軽2: 届いたか分からない（通信の失敗）→ 台帳を読み直してから一覧を出し直す */
      const R = await real();
      const { pa, answer } = await toConfirm(R);
      const r0 = R.L.reads().filter((x) => x.table === 'ats_applicants').length;
      R.tables.ats_applicants.push(app({ id: UID(5), name: '丙田 三郎', stage: 'applied', received_on: CALC.todayJST(), note_text: '（応募の知らせから）\n会員番号: 7654321' }));
      answer({ data: null, error: { message: 'Failed to fetch' } });
      await pa; await settle();
      const h = R.D.innerHTML;
      t('通信の失敗: 台帳を読み直す', R.L.reads().filter((x) => x.table === 'ats_applicants').length === r0 + 1 && R.L.ctx.apps.length === 2);
      t('… 読み直した一覧を窓の中の文つきで出し直し、書けていた方は「台帳にあり」（もう一度足せない）', R.D.open && h.includes('通信できませんでした。') && h.includes('台帳を読み直しました。「台帳にあり」になっていれば、足せています。') && /台帳にあり/.test(h) && !/mail-add/.test(h), h.slice(0, 300));
    }
    {
      /* 軽2: 届いたか分からない＋読み直せない → 一覧を出さず、文だけ出して閉じる */
      const R = await real();
      const { pa, answer } = await toConfirm(R);
      R.tableErr.ats_applicants = { message: 'Failed to fetch' };
      answer({ data: null, error: { message: 'Failed to fetch' } });
      await pa; await settle();
      t('通信の失敗で台帳も読み直せない: 一覧を出さず（窓は閉じたまま）、画面の上に文を出して読んだ一覧を捨てる', !R.D.open && R.ls.click.length === 0 && R.L.ctx.mail === null
        && /台帳を読み直せませんでした。足せたかどうかは、選考のボードで確かめてください。/.test(R.L.el('a-msg').textContent), R.L.el('a-msg').textContent);
    }
    {
      /* 軽3: 窓の中のクリック・入力・選択で10分の時計を巻き直す・10分で一言 */
      const R = await real();
      const timers = []; const st = R.L.ctx.setTimeout;
      R.L.ctx.setTimeout = (fn, ms) => { if (ms === 600000) { timers.push(fn); return timers.length; } return st(fn, ms); };
      R.L.ctx.fetch = okFetch;
      R.L.ctx.pasteApplicant_();
      await R.L.ctx.mailRead_(); await settle();
      const n0 = timers.length;
      const stub = { hasAttribute: () => false, getAttribute: () => null, closest: () => null };
      R.L.ctx.onClick_({ target: stub });
      t('窓の中の押す所でない所のクリックでも時計を巻き直す', timers.length === n0 + 1);
      R.L.ctx.onInput_({ target: stub });
      R.L.ctx.onChange_({ target: stub });
      t('窓の中の入力・選択でも時計を巻き直す', timers.length === n0 + 3);
      timers[timers.length - 1](); await settle();
      t('10分で窓を閉じた時は一言を出す（画面の上の欄と知らせ）', R.L.ctx.mail === null && !R.D.open && /時間がたったので、読み込んだ知らせを閉じました。もう一度読み込んでください/.test(R.L.el('a-msg').textContent)
        && R.L.toasts.some((m) => /時間がたったので/.test(m)));
      R.L.ctx.setTimeout = st;
    }
    {
      /* 軽4: 読んでいる間に窓1を閉じて開き直した */
      const R = await real();
      let go; R.L.ctx.fetch = () => new Promise((r) => { go = r; });
      R.L.ctx.pasteApplicant_();
      const p1 = R.L.ctx.mailRead_(); await settle();
      R.press('no'); await settle();
      R.L.ctx.pasteApplicant_();
      const r2 = await R.L.ctx.mailRead_();
      t('読んでいる間に開き直して押すと「メールを読み込んでいます…」と出る（黙らない）', r2 === 'busy' && R.L.el('d-mail-msg').textContent === 'メールを読み込んでいます…');
      go({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, items: [ITEM()] }) });
      t('古い答えは捨て、今の窓の「読み込んでいます…」を片づけて押し直せるようにする', (await p1) === 'stale' && R.L.el('d-mail-msg').textContent === '' && R.L.ctx.mailBusy === false && R.L.ctx.mail === null);
      R.L.ctx.fetch = okFetch;
      t('… もう一度押すと読める', (await R.L.ctx.mailRead_()) === 'ok');
    }
    {
      /* 軽4: 窓1はそのままで世代が変わった */
      const R = await real();
      let go; R.L.ctx.fetch = () => new Promise((r) => { go = r; });
      R.L.ctx.pasteApplicant_();
      const p1 = R.L.ctx.mailRead_(); await settle();
      R.L.ctx.gen++;
      go({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, items: [ITEM()] }) });
      t('窓1が今のままで古い答えになった時も、止めと文を片づける', (await p1) === 'stale' && R.L.el('d-mail-msg').textContent === '' && R.L.ctx.mailBusy === false);
    }
  }

  group('間違えて入れた記録を消す（0151・2026-12-04 本人指示）');
  {
    const CT = { id: UID(21), applicant_id: UID(1), at: NOW_ISO, channel: '電話', direction: 'out', summary: '架空の連絡' };
    const IV = { id: UID(31), applicant_id: UID(1), round: 1, held_at: NOW_ISO, place: '架空', interviewers: ['架空 面接官'], memo: '' };
    /* 連絡の記録 */
    const L = await opened({ rpc: { ats_del: () => ({ ok: true, deleted: 1 }) } });
    L.ctx.contacts = [CT]; L.ctx.contactsFor = UID(1); L.ctx.ivs = [IV];
    const h = L.ctx.detailHtml_(L.ctx.rowById_(UID(1)));
    t('連絡・面接・応募者に「消す」ボタンが出る', /data-act="ct-del" data-cid="[^"]+"/.test(h) && /data-act="iv-del" data-iv="[^"]+"/.test(h) && /data-act="app-del"/.test(h));
    const r1 = await L.ctx.delContact_(UID(21)); await settle();
    const c1 = L.rpcs().find((x) => x.name === 'ats_del');
    t('連絡を消す: 確かめの窓（消す・危険の色）→ ats_del(contact, id) → 「消しました」と一覧から外す',
      r1 === true && L.asks.length === 1 && L.asks[0].danger === true && c1 && c1.args.p_kind === 'contact' && c1.args.p_id === UID(21)
      && L.ctx.contacts.length === 0 && /連絡の記録を消しました/.test(L.els['d-msg'].textContent), { r1, m: L.els['d-msg'].textContent });
    const La = await opened({ answer: false });
    La.ctx.contacts = [CT]; La.ctx.contactsFor = UID(1);
    t('やめる を選ぶと送らない', (await La.ctx.delContact_(UID(21))) === false && La.rpcs().length === 0 && La.ctx.contacts.length === 1);
    const L0 = await opened({ rpc: { ats_del: () => ({ ok: true, deleted: 0 }) } });
    L0.ctx.contacts = [CT]; L0.ctx.contactsFor = UID(1);
    const r0 = await L0.ctx.delContact_(UID(21));
    t('消えた件数が0 → 「消しました」と言わない（もう消えています）', r0 === false && !/消しました/.test(L0.els['d-msg'].textContent) && /もう消えています/.test(L0.els['d-msg'].textContent));
    const Ln = await opened({ rpc: { ats_del: () => ({ __error: { code: 'PGRST202', message: 'x' } }) } });
    Ln.ctx.contacts = [CT]; Ln.ctx.contactsFor = UID(1);
    const rn = await Ln.ctx.delContact_(UID(21));
    t('データベースにまだ無い → 「まだ使えません」（消しましたと言わない・一覧も残す）', rn === false && /まだ使えません/.test(Ln.els['d-msg'].textContent) && Ln.ctx.contacts.length === 1);
    /* 面接 */
    const Li = await opened({ rpc: { ats_del: () => ({ ok: true, deleted: 1, evals: 2 }) } });
    Li.ctx.ivs = [IV, Object.assign({}, IV, { id: UID(32), round: 2 })]; Li.ctx.evalStat[UID(31)] = { submitted: 2, total: 2 }; Li.ctx.ivEdit = UID(31);
    const ri = await Li.ctx.delInterview_(UID(31));
    const ci = Li.rpcs().find((x) => x.name === 'ats_del');
    t('面接を消す: 評価の件数を窓に出し → ats_del(interview) → 一覧・評価の件数・直している状態から外す',
      ri === true && /評価（提出済み2件/.test(Li.asks[0].lines.join('')) && ci.args.p_kind === 'interview' && ci.args.p_id === UID(31)
      && Li.ctx.ivs.length === 1 && Li.ctx.ivs[0].id === UID(32) && !Li.ctx.evalStat[UID(31)] && Li.ctx.ivEdit === '' && /面接を消しました（評価2件も）/.test(Li.els['d-msg'].textContent),
      { ri, m: Li.els['d-msg'].textContent });
    /* 応募者 */
    const Lp = await opened({ rpc: { ats_del: () => ({ ok: true, deleted: 1 }) }, tables: { ats_applicants: [app({ tenant_id: UID(99) })], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [], ats_files: [{ id: UID(41), object_key: UID(99) + '/' + UID(1) + '/' + UID(41) + '.pdf', file_name: '架空.pdf', applicant_id: UID(1) }] } });
    const rp = await Lp.ctx.delApplicant_();
    const names = Lp.rpcs().map((x) => x.name).join();
    const rm = Lp.stores().find((x) => x.op === 'remove');
    t('応募者を消す: 書類を置き場から消す → 台帳を消す → ats_del(applicant) の順。詳細を閉じ一覧から外す',
      rp === true && names === 'ats_file_del,ats_del' && rm && rm.args[0].indexOf(UID(99) + '/' + UID(1) + '/' + UID(41) + '.pdf') >= 0
      && Lp.ctx.rowById_(UID(1)) === null && Lp.ctx.curId === '' && /応募者を消しました/.test(Lp.els['a-msg'].textContent), { rp, names, m: Lp.els['a-msg'].textContent });
    const Lf = await opened({ rpc: { ats_del: () => ({ ok: false, error: 'files' }) }, tables: { ats_applicants: [app({ tenant_id: UID(99) })], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [], ats_files: [] } });
    const rf = await Lf.ctx.delApplicant_();
    t('データベースが断った（書類が残る）→ 消さず理由を出す', rf === false && Lf.ctx.rowById_(UID(1)) !== null && /書類（PDF）が置き場に残っている/.test(Lf.els['d-msg'].textContent));
    const Lr = await opened({ rpc: { ats_del: () => ({ ok: true, deleted: 1 }) }, storage: { remove: () => ({ data: null, error: { message: 'Failed to fetch' } }) }, tables: { ats_applicants: [app({ tenant_id: UID(99) })], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [], ats_files: [{ id: UID(41), object_key: 'k', file_name: 'x.pdf', applicant_id: UID(1) }] } });
    const rr = await Lr.ctx.delApplicant_();
    t('書類を置き場から消せない → 応募者は消さない（ats_del を呼ばない）', rr === false && !Lr.rpcs().some((x) => x.name === 'ats_del') && Lr.ctx.rowById_(UID(1)) !== null);
    {
      /* 手元では消せる方でも、消す直前に読み直して職員マスタへ登録済みなら、書類に触らず止める（反証レビュー 2026-12-04） */
      const T = { ats_applicants: [app({ tenant_id: UID(99) })], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [], ats_files: [{ id: UID(41), object_key: 'k', file_name: 'x.pdf', applicant_id: UID(1) }] };
      const Lz = await opened({ tables: T });
      T.ats_applicants[0] = app({ tenant_id: UID(99), staff_id: 'S0009' });
      const rz = await Lz.ctx.delApplicant_();
      t('消す直前に読み直して登録済み → 書類を消さず・ats_del も呼ばず、理由を出す', rz === false && !Lz.stores().some((x) => x.op === 'remove') && Lz.rpcs().length === 0 && /職員マスタへ登録した方は消せません/.test(Lz.els['d-msg'].textContent));
    }
    for (const [lab, row] of [['職員マスタへ登録した方', app({ staff_id: 'S0001' })], ['確かめ中の方', app({ staff_pending_at: NOW_ISO })]]) {
      const Ls = await opened({ row });
      const hs = Ls.ctx.detailHtml_(Ls.ctx.rowById_(UID(1)));
      t(lab + 'には応募者を消すボタンを出さず、押しても送らない', !/data-act="app-del"/.test(hs) && (await Ls.ctx.delApplicant_()) === false && Ls.rpcs().length === 0);
    }
    const BAD = '<img src=x onerror=alert(1)>"><script>alert(2)</script>';
    const Lb = await opened({ row: app({ name: BAD }) });
    Lb.ctx.contacts = [Object.assign({}, CT, { id: BAD })]; Lb.ctx.contactsFor = UID(1); Lb.ctx.ivs = [Object.assign({}, IV, { id: BAD })];
    const hb = Lb.ctx.detailHtml_(Lb.ctx.rowById_(UID(1)));
    t('危険な値の id はボタンの属性でエスケープ', !/<img|<script/i.test(hb.replace(/&lt;/g, '')) && !/data-cid="[^"]*"[^ >]*onerror/.test(hb));
  }

  group('取り込み元の一覧の番号を詳細に出す（2026-12-04）');
  {
    const L = await opened({ row: app({ legacy_no: '50' }) });
    const h = L.ctx.detailHtml_(L.ctx.rowById_(UID(1)));
    t('取り込んだ方は「取り込み元の一覧の番号: No.50」を出す', /取り込み元の一覧の番号: No\.50</.test(h));
    const L2 = await opened({ row: app({ legacy_no: null }) });
    t('番号の無い方には出さない', !/取り込み元の一覧の番号/.test(L2.ctx.detailHtml_(L2.ctx.rowById_(UID(1)))));
  }

  group('一覧の形と絞り込みの札・探す・詳細を右に並べる（2026-12-04 本人指示「1画面で多くの情報」）');
  {
    const T = CALC.todayJST();
    const BAD = '<img src=x onerror=alert(1)>';
    const rows = [
      app({ id: UID(1), name: '甲野 一郎', kana: 'コウノ イチロウ', stage: 'applied', jobs: ['介護職'], sources: ['紹介'], received_on: T, reply_due: T, start_on: null, phones: [{ num: '000-1111-2222', label: '' }] }),
      app({ id: UID(2), name: BAD, kana: null, stage: 'screening', jobs: [], sources: [BAD], received_on: CALC.addDays(T, -3), reply_due: null, start_on: null, first_contact_at: null, created_at: new Date(Date.now() - 50 * 3600000).toISOString() }),
      app({ id: UID(3), name: '丙山 三郎', kana: 'ヘイヤマ サブロウ', phones: [{ num: '000-3333-4444', label: '' }], stage: 'interview', jobs: ['看護職'], received_on: CALC.addDays(T, -9), reply_due: null, start_on: null })
    ];
    const ivRows = [{ id: UID(9), applicant_id: UID(3), held_at: new Date(Date.now() + 2 * 86400000).toISOString(), round: 1, interviewers: [] }];
    const L = await opened({ tables: { ats_applicants: rows, ats_interviews: ivRows, ats_settings: [], staff_names: [], ats_contacts: [] } });
    L.ctx.curId = ''; L.ctx.tab = 'board'; L.ctx.paintBoard_();
    let b = L.els['p-board'].innerHTML;
    t('既定は一覧（1人1行）・ボードの列は作らない', L.ctx.bView === 'list' && /<table class="alist">/.test(b) && !b.includes('<div class="cols">'));
    t('一覧: 段階の名前は先頭の行に見せ、読み上げには各行で伝える', /<span class="st">1\. 応募受付<span class="n">1人<\/span><\/span>/.test(b) && /class="[^"]*g1[^"]*" data-id="/.test(b) && /<span class="sr">|<span class="st">2\. 書類選考/.test(b));
    t('一覧: 氏名・職種・経路・応募日・次の予定・期限を1行に出す', /data-act="open" data-id="00000000-0000-4000-8000-000000000001">甲野 一郎<\/button><span class="kana">コウノ イチロウ<\/span>/.test(b) && />介護職<\/td>/.test(b) && />紹介<\/td>/.test(b) && /面接 \d+\/\d+ \d\d:\d\d（第1回）/.test(b) && /⏰ 返答 \d+\/\d+/.test(b));
    t('一覧: 初動遅れの方は行に印と日数・時間の文', /<tr class="late/.test(b) && /⚠ 初動遅れ \d+(日|時間)/.test(b));
    t('一覧: 危険な氏名・経路は文字のまま', !b.includes(BAD) && b.includes('&lt;img src=x onerror=alert(1)&gt;'));
    t('上の札: 段階ごとの数・注意の数・終わった人', /data-k="stage" data-v="" aria-pressed="true">すべて<b>3<\/b>/.test(b) && /data-v="applied" aria-pressed="false">応募受付<b>1<\/b>/.test(b) && /data-v="late" aria-pressed="false">⚠ 初動遅れ<b>1<\/b>/.test(b) && /data-v="week" aria-pressed="false">7日内の面接<b>1<\/b>/.test(b) && /終わった人 0件/.test(b));
    const n0 = L.writes.length;
    L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'sf' : k === 'data-k' ? 'stage' : k === 'data-v' ? 'interview' : null) }) } });
    b = L.els['p-board'].innerHTML; b = b.slice(0, b.indexOf('<section class="calw"'));
    t('段階の札を押すとその段階だけ', L.ctx.filter.stage === 'interview' && b.includes('data-id="' + UID(3) + '"') && !b.includes('data-id="' + UID(1) + '"') && !/<tbody data-stage="applied">/.test(b));
    L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'sf' : k === 'data-k' ? 'stage' : k === 'data-v' ? 'interview' : null) }) } });
    t('同じ札をもう一度押すと外す', L.ctx.filter.stage === '');
    L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'sf' : k === 'data-k' ? 'flag' : k === 'data-v' ? 'late' : null) }) } });
    b = L.els['p-board'].innerHTML;
    t('注意の札（初動遅れ）を押すと該当の方だけ', L.ctx.filter.flag === 'late' && /<tbody data-stage="screening">/.test(b) && !/<tbody data-stage="applied">/.test(b));
    L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'sf' : k === 'data-k' ? 'flag' : k === 'data-v' ? 'x"><b' : null) }) } });
    t('知らない札の値は外す（壊れた値を残さない）', L.ctx.filter.flag === '');
    const fw = String(L.writes.slice(n0).filter((w) => w[2] === 'ats_filter').map((w) => w[3]).pop() || '');
    t('絞り込みの控えは決まった値だけ（氏名・探す文字を書かない）', /"stage":""/.test(fw) && /"flag":""/.test(fw) && !/甲野|コウノ/.test(fw));
    L.els['b-body'] = { innerHTML: '' }; L.els['b-sum'] = { outerHTML: '' };
    L.ctx.onInput_({ target: { id: 'b-q', value: 'こうの', hasAttribute: () => false } });
    t('探す: ひらがなは一致しない時は0件の案内', /条件に合う方はいません/.test(L.els['b-body'].innerHTML));
    L.ctx.onInput_({ target: { id: 'b-q', value: 'コウノ', hasAttribute: () => false } });
    t('探す: フリガナで見つける・帯は描き直さず一覧だけ', L.els['b-body'].innerHTML.includes('data-id="' + UID(1) + '"') && !L.els['b-body'].innerHTML.includes('data-id="' + UID(3) + '"') && /すべて<b>1<\/b>/.test(L.els['b-sum'].outerHTML));
    L.ctx.onInput_({ target: { id: 'b-q', value: '1111-2222', hasAttribute: () => false } });
    t('探す: 電話の番号（ハイフンあり・なし）でも見つける', L.els['b-body'].innerHTML.includes('data-id="' + UID(1) + '"'));
    t('探す文字は端末に残さない', !L.writes.some((w) => /コウノ|1111/.test(String(w[3]))));
    L.ctx.onInput_({ target: { id: 'b-q', value: '', hasAttribute: () => false } });
    const nb = L.writes.length;
    L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'bview' : k === 'data-v' ? 'board' : null) }) } });
    t('ボードへ切り替える・端末には ats_bview の「board」だけを残す', L.ctx.bView === 'board' && L.els['p-board'].innerHTML.includes('<div class="cols">') && L.writes.slice(nb).map((w) => w.join(':')).join() === 'local:set:ats_bview:board', L.writes.slice(nb));
    L.els['p-board'].innerHTML = 'X'; L.els['b-body'] = { innerHTML: '' }; L.els['b-sum'] = { outerHTML: '' };
    L.ctx.onInput_({ target: { id: 'b-q', value: 'コウノ', hasAttribute: () => false } });
    t('ボードでも探す文字は本体だけを描き直す（探す欄を作り直さない＝打った字が逆順にならない）', L.els['p-board'].innerHTML === 'X' && L.els['b-body'].innerHTML.includes('<div class="cols">') && L.els['b-body'].innerHTML.includes('data-id="' + UID(1) + '"') && !L.els['b-body'].innerHTML.includes('data-id="' + UID(3) + '"'));
    L.ctx.onInput_({ target: { id: 'b-q', value: '', hasAttribute: () => false } });
    const L2 = load({ local: { ats_bview: '"><x' }, tables: { ats_applicants: rows, ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] } });
    t('控えの表示の形が壊れていれば一覧', L2.ctx.bView === 'list');
    L.ctx.bView = 'list'; L.ctx.paintBoard_();
    await L.ctx.openDetail_(UID(1)); await settle();
    t('詳細を開くと今の方の行に印（aria-current）', /aria-current="true"/.test(L.els['p-board'].innerHTML) && L.els['p-board'].innerHTML.indexOf('aria-current') > L.els['p-board'].innerHTML.indexOf('data-id="' + UID(1) + '"') - 200);
    const dh = L.els['a-pane'].innerHTML;
    t('詳細の頭: 要点（職種・経路・受付日・電話・返答期限）と節へ移るボタン', /<dl class="kv">/.test(dh) && /<dt>電話<\/dt><dd>000-1111-2222<\/dd>/.test(dh) && /data-act="jump" data-to="s-iv"/.test(dh) && /<div class="due"><dt>返答期限<\/dt>/.test(dh));
  }

  group('18. 評価の項目ごとの所見・聞いてはいけない事項の注意・評価の比較（2026-12-06 本人指示）');
  {
    const IV = { id: UID(7), applicant_id: UID(1), round: 1, held_at: NOW_ISO, interviewers: ['乙川 花子'] };
    const putOk = (a) => ({ ok: true, row: { id: 'e9', interview_id: UID(7), interviewer: a.p_interviewer, status: a.p_submit ? 'submitted' : 'draft', rev: 1, scores: a.p_scores, notes: a.p_notes, overall: a.p_overall } });
    const L = await opened({ tables: { ats_applicants: [app()], ats_evaluations: [{ id: 'e1', interview_id: UID(7), interviewer: '乙川 花子', status: 'draft', rev: 2, scores: {}, notes: { 前の項目: '前の所見', '経験・技術': '<img src=x onerror=alert(1)>' }, overall: 4 }] },
      rpc: { ats_eval_put_v2: putOk } });
    L.ctx.ivs = [IV];
    await L.ctx.openEval_(UID(7)); await settle();
    const h = L.ctx.evalHtml_();
    const items = L.ctx.settings.evalItems;
    t('評価の窓: 項目ごとに所見の欄（100字まで・説明につなぐ）がある',
      items.every((k, i) => new RegExp('<label class="ev-nl" for="ev-n' + i + '">所見（100字まで）</label><input type="text" class="ev-n" id="ev-n' + i + '" maxlength="100" aria-describedby="ev-nh"').test(h)));
    t('評価の窓: 入力欄の説明に、聞かない・書かない事項（病歴・家族・結婚や出産・本籍・住まい・宗教や支持政党）を出す',
      /id="ev-nh"/.test(h) && ['病歴', '家族', '結婚・妊娠・出産・育児', '本籍', '住まい', '宗教・支持政党', '聞かない・書かない事項'].every((w) => h.includes(w)) && /id="ev-c"[^>]*aria-describedby="ev-nh"/.test(h));
    t('評価の窓: 保存済みの所見の危険な値は文字のまま', h.includes('value="&lt;img src=x onerror=alert(1)&gt;"') && !h.includes('<img src=x'));

    /* 聞いてはいけない語のある所見 → 保存の前に確かめる。初めの手元は「戻って直す」 */
    L.el('ev-n1').value = '子どもが小さく夜勤は難しい';
    let asked = null; L.ctx.openDlg_ = (o) => { asked = o; return Promise.resolve(false); };
    const n0 = L.rpcs().length;
    const r0 = await L.ctx.saveEval_(false); await settle();
    t('聞いてはいけない語 → 保存の前に確かめの窓（題・当たった項目と種類・「戻って直す」と「このまま保存」）',
      asked && /聞いてはいけない事項/.test(asked.title) && asked.no === '戻って直す' && asked.ok === 'このまま保存' && !asked.danger
      && asked.lines.some((l) => l === items[1] + '：家族のこと') && asked.lines.some((l) => /結論だけ/.test(l)), asked);
    t('「戻って直す」→ 送らない（保存したと出さない）', r0 === false && L.rpcs().length === n0 && !/保存しました|提出しました/.test(L.ctx.evalCtx.msg));
    t('戻った後も書いた所見は窓に残る', L.ctx.evalCtx.notes[items[1]] === '子どもが小さく夜勤は難しい');
    L.ctx.openDlg_ = (o) => { asked = o; return Promise.resolve(true); };
    await L.ctx.saveEval_(false); await settle();
    const put = L.rpcs().filter((x) => x.name === 'ats_eval_put_v2').pop();
    t('「このまま保存」→ 所見つきの口（ats_eval_put_v2）で送る・前の設定の項目の所見も消さずに送る',
      put && put.args.p_notes[items[1]] === '子どもが小さく夜勤は難しい' && put.args.p_notes['前の項目'] === '前の所見' && put.args.p_rev === 2 && /下書きを保存しました/.test(L.ctx.evalCtx.msg), put && put.args);
    t('前の口（ats_eval_put）は呼ばない', !L.rpcs().some((x) => x.name === 'ats_eval_put'));

    /* 語の無い所見は確かめずに送る。全体のコメントも確かめる */
    L.el('ev-n1').value = '入浴介助の経験3年';
    asked = null;
    await L.ctx.saveEval_(false); await settle();
    t('当たる語が無ければ確かめの窓を出さずに送る', asked === null && L.rpcs().filter((x) => x.name === 'ats_eval_put_v2').pop().args.p_notes[items[1]] === '入浴介助の経験3年');
    L.el('ev-c').value = '持病の話が出た';
    L.ctx.openDlg_ = (o) => { asked = o; return Promise.resolve(false); };
    await L.ctx.saveEval_(false); await settle();
    t('全体のコメントに当たる語 → 「全体のコメント：病歴・健康のこと」で確かめる', asked && asked.lines.includes('全体のコメント：病歴・健康のこと'));
    L.el('ev-c').value = '';

    /* 断り・口が無い時 */
    const L2 = await opened({ tables: { ats_applicants: [app()], ats_evaluations: [] }, rpc: { ats_eval_put_v2: () => ({ __error: { code: 'PGRST202', message: 'no fn' } }) } });
    L2.ctx.ivs = [IV];
    await L2.ctx.openEval_(UID(7)); await settle();
    L2.ctx.evalCtx.overall = 3;
    L2.el('ev-n0').value = '架空の所見';
    t('所見つきの口がまだ無い・所見を入れた → 「保存していません」と出し、前の口でも送らない',
      (await L2.ctx.saveEval_(false)) === false && /所見を保存する仕組みがまだ使えません.*保存していません/.test(L2.ctx.evalCtx.msg) && !L2.rpcs().some((x) => x.name === 'ats_eval_put'), L2.ctx.evalCtx.msg);
    L2.el('ev-n0').value = '';
    const L2b = await opened({ tables: { ats_applicants: [app()], ats_evaluations: [{ id: 'e5', interview_id: UID(7), interviewer: '乙川 花子', status: 'draft', rev: 4, scores: {}, notes: { 前の項目: '前の所見' }, overall: 2 }] },
      rpc: { ats_eval_put_v2: () => ({ __error: { code: 'PGRST202', message: 'no fn' } }), ats_eval_put: putOk } });
    L2b.ctx.ivs = [IV];
    await L2b.ctx.openEval_(UID(7)); await settle();
    L2b.ctx.evalCtx.overall = 3;
    const okOld = await L2b.ctx.saveEval_(false); await settle();
    const old1 = L2b.rpcs().filter((x) => x.name === 'ats_eval_put').pop();
    t('所見つきの口がまだ無い・今の項目の所見が空 → 前の口（ats_eval_put）で点だけ保存する（所見は送らない・前の設定の所見は DB に残る）',
      okOld === true && old1 && !('p_notes' in old1.args) && old1.args.p_rev === 4 && old1.args.p_overall === 3 && /下書きを保存しました/.test(L2b.ctx.evalCtx.msg), old1 && old1.args);
    const L3 = await opened({ tables: { ats_applicants: [app()], ats_evaluations: [] }, rpc: { ats_eval_put_v2: () => ({ ok: false, error: 'badnotes' }) } });
    L3.ctx.ivs = [IV];
    await L3.ctx.openEval_(UID(7)); await settle();
    L3.ctx.evalCtx.overall = 3;
    t('所見の形を断られた → 「長すぎて保存できませんでした」と出して保存したと言わない', (await L3.ctx.saveEval_(false)) === false && /長すぎて保存できませんでした.*保存していません/.test(L3.ctx.evalCtx.msg));
    /* 面接官を変える確かめで「やめる」→ 打った所見を描き直しで失わない */
    const L4 = await opened({ tables: { ats_applicants: [app()], ats_evaluations: [] } });
    L4.ctx.ivs = [{ id: UID(7), applicant_id: UID(1), round: 1, held_at: NOW_ISO, interviewers: ['乙川 花子', '丙山 三郎'] }];
    await L4.ctx.openEval_(UID(7)); await settle();
    L4.ctx.evalCtx.dirty = true;
    L4.el('ev-n0').value = '打ったばかりの所見';
    L4.ctx.askConfirm_ = () => Promise.resolve(false);
    await L4.ctx.evalSwitch_('丙山 三郎'); await settle();
    t('面接官を変えるのをやめた → 打った所見が窓に残る', L4.ctx.evalCtx.who === '乙川 花子' && L4.ctx.evalCtx.notes[L4.ctx.settings.evalItems[0]] === '打ったばかりの所見' && L4.ctx.evalHtml_().includes('value="打ったばかりの所見"'));

    /* 評価の比較 */
    const X = '<img src=x onerror=alert(1)>';
    const A = [app({ id: UID(1), name: '甲野 一郎', jobs: ['介護職'], stage: 'interview' }), app({ id: UID(2), name: X, jobs: ['介護職', '看護職'], stage: 'offer' }),
      app({ id: UID(3), name: '丙山 三郎', jobs: ['介護職'], stage: 'rejected' }), app({ id: UID(4), name: '丁田 四郎', jobs: ['調理'], stage: 'interview' })];
    const cmpRows = [
      { applicant_id: UID(1), interviewer: '乙川 花子', scores: { '経験・技術': 4 }, notes: { '経験・技術': '入浴介助3年' }, overall: 4, mine: true },
      { applicant_id: UID(2), interviewer: X, scores: { '経験・技術': 5 }, notes: { '経験・技術': X }, overall: 5, mine: false },
      { applicant_id: UID(3), interviewer: '乙川 花子', scores: { '経験・技術': 3 }, notes: {}, overall: 2, mine: true }
    ];
    const LC = await opened({ tables: { ats_applicants: A, ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
      rpc: { ats_eval_compare: (a) => ({ ok: true, rows: a.p_job === '介護職' ? cmpRows.filter((r) => a.p_ended || r.applicant_id !== UID(3)) : [], hidden: 2 }) } });
    const w0 = LC.writes.length;
    LC.ctx.tab = 'cmp';
    LC.ctx.paintCmp_(); await settle();
    const ph = LC.els['p-cmp'].innerHTML;
    const cr = LC.rpcs().filter((x) => x.name === 'ats_eval_compare');
    t('比較: 初めは最初の職種で ats_eval_compare を1回呼ぶ（職種と、終わった方を出さない印だけを送る）', cr.length === 1 && JSON.stringify(cr[0].args) === JSON.stringify({ p_job: '介護職', p_ended: false }), cr);
    t('比較: 職種の選び（介護職・看護職・調理）と、終わった方を出すかの印がある',
      /<select id="cmp-job"><option value="介護職" selected>介護職<\/option><option value="看護職">看護職<\/option><option value="調理">調理<\/option><\/select>/.test(ph) && /id="cmp-ended"/.test(ph));
    t('比較: 項目ごとの行・総合の点の行・平均と件数・所見', ph.includes('<th scope="row" class="cmp-k">経験・技術</th>') && ph.includes('総合の点') && ph.includes('4.0') && ph.includes('（1件）') && ph.includes('入浴介助3年'));
    t('比較: いちばん高い方に「最も高い」', /cmp-best"><b class="cmp-v">5\.0<\/b>/.test(ph) && ph.includes('最も高い'));
    t('比較: 危険な値（氏名・面接官・所見）は文字のまま', !ph.includes('<img src=x') && ph.includes('&lt;img src=x onerror=alert(1)&gt;'));
    t('比較: 選考が終わった方（不採用）は初めは出さない・調理の方は出ない', !ph.includes('丙山 三郎') && !ph.includes('丁田 四郎'));
    t('比較: 自分の評価を出していない面接の評価の件数を知らせる', ph.includes('まだ評価を提出していない面接の評価が 2 件'));
    t('比較: 名前を押すと詳細を開く', ph.includes('data-act="open" data-id="' + UID(1) + '"'));
    LC.ctx.onChange_({ target: { id: 'cmp-ended', checked: true, hasAttribute: () => false, closest: () => null } }); await settle();
    const crE = LC.rpcs().filter((x) => x.name === 'ats_eval_compare');
    t('比較: 終わった方も出すにすると、p_ended を付けて読み直して出す（出さない方の面接に見た時刻を付けないため）',
      LC.els['p-cmp'].innerHTML.includes('丙山 三郎') && crE.length === 2 && crE[1].args.p_ended === true);
    LC.ctx.onChange_({ target: { id: 'cmp-job', value: '看護職', hasAttribute: () => false, closest: () => null } }); await settle();
    const cr2 = LC.rpcs().filter((x) => x.name === 'ats_eval_compare');
    t('比較: 職種を変えると読み直す', cr2.length === 3 && cr2[2].args.p_job === '看護職');
    t('比較: 端末に残すのは sessionStorage の ats_cmp_job（職種の名前）だけ', LC.writes.slice(w0).every((w) => w.join(':') === 'session:set:ats_cmp_job:看護職') && LC.writes.length > w0, LC.writes.slice(w0));
    await LC.ctx.loadAll_(); await settle();
    t('比較: 応募者を読み直したら比較の答えを捨てる（次に比較を開いた時に読み直す・古い答えで描かない）', LC.ctx.cmpData === null, LC.ctx.cmpData);
    LC.ctx.tab = 'cmp'; LC.ctx.paintAll_(); await settle();
    t('比較: 捨てた後に比較を開くと読み直す', LC.rpcs().filter((x) => x.name === 'ats_eval_compare').length === 4);
    const LN = await opened({ tables: { ats_applicants: A, ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] }, rpc: { ats_eval_compare: () => ({ __error: { code: 'PGRST202', message: 'no' } }) } });
    LN.ctx.tab = 'cmp'; LN.ctx.paintCmp_(); await settle();
    t('比較: 口がまだ無い → 「まだ使えません」', /評価の比較はまだ使えません/.test(LN.els['p-cmp'].innerHTML));
    t('比較: タブの名前は既知の一覧に入る（hash・控えから戻せる）', LC.ctx.TABS.indexOf('cmp') >= 0);
    /* 2026-12-08 集計のタブにも紙（採用の集計）を足したので、印刷の対象は面接予定と集計の2つ。比較のタブは今までどおり何も選ばない */
    t('比較の表は印刷に出さない（印刷の対象は面接予定と集計だけ・比較のタブでは何も選ばない）', /SUPrint\.setActive\(t==='sched'\?'sched':\(t==='dash'\?'dash':null\)\)/.test(S));
  }

  group('19. 仕上げ番から届いた応募（届く帯・代表者の決定 2026-12-12）');
  {
    const SBL = require(path.join(ROOT, 'su-sb-link.js')).SUSbLink;
    const T0 = CALC.todayJST(), D = (n) => CALC.addDays(T0, n);
    /* 偽の部品（帯・窓・返事を記録する）。似方の判定は本物 */
    function sbFake(L) {
      const f = { starts: [], opens: [], acks: [], drops: [], ackRet: null };
      L.ctx.window.SUSbLink = {
        start(o) { f.starts.push(o); return true; },
        open(kind, fn) { f.opens.push(kind); f.fn = fn; return true; },
        ack(nonce, done) { f.acks.push({ nonce, done: done.slice() }); return f.ackRet ? f.ackRet(nonce, done) : true; },
        drop(nonce) { f.drops.push(nonce); return true; },   /* 返事をせずに手放す（2026-12-12） */
        similarName: SBL.similarName
      };
      return f;
    }
    const HAVE = [app({ id: UID(1), name: '甲野 一郎', received_on: D(-10), stage: 'applied', import_key: '' }),
      app({ id: UID(2), name: '丙田 三郎', received_on: D(-20), stage: 'applied', import_key: '丙田三郎|' + D(-20) })];
    const tables = () => ({ ats_applicants: JSON.parse(JSON.stringify(HAVE)), ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] });
    const row = (o) => Object.assign({ 受付日: D(-1), 経路: 'ハローワーク', 氏名: '', 職種: '介護職', 面接日: '', 備考: '' }, o);
    const ITEMS = [
      { sbid: 'sb-1', row: row({ 氏名: '乙川 花子', 面接日: D(5) }) },          // 新しい方 → 新しく足す
      { sbid: 'sb-2', row: row({ 氏名: '甲野さん' }) },                          // 今の記録（甲野 一郎・10日前）に似ている → もうある
      { sbid: 'sb-3', row: row({ 氏名: '乙川 花子', 経路: '紹介' }) },           // 上の行と同じ方かもしれない → もうある
      { sbid: 'sb-4', row: row({ 氏名: '丙田 三郎', 受付日: D(-20) }) },         // 取り込み済み（鍵が同じ） → もうある
      { sbid: 'sb-5', row: row({ 氏名: '' }) },                                  // 氏名なし → このまま（入れられません）
      { sbid: 'sb-6', row: { 受付日: '', 経路: '', 氏名: '', 職種: '', 面接日: '', 備考: '' } },   // 全部空 → 一覧に出さず返さない
      { sbid: 'sb-7', row: row({ 氏名: '<img src=x onerror=alert(1)>' }) }       // 危険な値 → 文字のまま
    ];
    const NONCE = 'a'.repeat(32);
    async function got(opt) {
      const L = load(Object.assign({ tables: tables() }, opt || {}));
      const f = sbFake(L);
      await L.ctx.boot_(); await settle();
      return { L, f };
    }
    {
      const { L, f } = await got();
      t('19-1 全部の読み込みが成功した後に帯を始める（採用管理・入れ物 a-sb・幅700px以下で出さない）', f.starts.length === 1 && f.starts[0].kind === 'ats' && f.starts[0].el === 'a-sb' && f.starts[0].pc === true && f.starts[0].alive() === true, f.starts);
      L.ctx.gen++;
      t('19-2 世代が変わった後は聞いてよいと答えない（遅れた件数を捨てる）', f.starts[0].alive() === false);
      t('19-3 帯の入れ物はアプリの欄の中（ゲートの覆いで一緒に隠れる）', /<section id="a-app" hidden>\n\s*<!--[^\n]*-->\n\s*<div id="a-sb" hidden><\/div>/.test(HTML));
    }
    {
      const LF = load({ role: 'field', tables: tables() }); const ff = sbFake(LF);
      await LF.ctx.boot_(); await settle();
      const LG = load({ tables: tables(), status: { status: 'ok', role: 'office', mfa: true } }); const fg = sbFake(LG);
      await LG.ctx.boot_(); await settle();
      t('19-4 現場の端末・管理者でない時は帯を始めない', ff.starts.length === 0 && fg.starts.length === 0);
    }
    {
      const { L, f } = await got();
      L.ctx.sbPress_();
      t('19-5 押すと取り込みのタブへ移り、窓を開く', L.ctx.tab === 'import' && JSON.stringify(f.opens) === '["ats"]');
      f.fn(SBL._t.cleanItems('ats', ITEMS), NONCE);
      const c = L.ctx.sbCtx, ch = c && c.rows.map((r) => r.choice);
      t('19-6 届いた行を planImport に通し、全部空の行は外す（6行）', c && L.ctx.importPlan.items.length === 6 && c.rows.map((r) => r.sbid).join(',') === 'sb-1,sb-2,sb-3,sb-4,sb-5,sb-7', c && c.rows.map((r) => r.sbid));
      t('19-7 初めの選び: 新しい方は足す・似ている記録／上の行と同じ方／取り込み済みはもうある・入れられない行はこのまま', JSON.stringify(ch) === JSON.stringify(['add', 'have', 'have', 'have', 'keep', 'add']), ch);
      t('19-8 似ている今の記録は氏名の似方と受付日の前後60日で見つける', c.rows[1].similar.length === 1 && c.rows[1].similar[0].id === UID(1) && c.rows[2].prev && c.rows[2].prev.id === '1', [c.rows[1], c.rows[2]]);
      const ph = L.els['p-import'].innerHTML;
      t('19-9 一覧に「似ている今の記録」「どうする」の列・上の行と同じ方の知らせ', /<th>似ている今の記録<\/th>/.test(ph) && /<th>どうする<\/th>/.test(ph) && ph.includes('上の行と同じ方かもしれません（1番）') && ph.includes('甲野 一郎（' + D(-10) + ' 受付）'));
      t('19-10 帯の道では「保管期限の対象外」の文を出さない', !ph.includes('保管期限の対象外') && ph.includes('保管期限の対象です'));
      t('19-11 危険な値は文字のまま', !ph.includes('<img src=x') && ph.includes('&lt;img src=x onerror=alert(1)&gt;'));
      t('19-12 入れられない行は「このまま」か「取り込まない」だけを選べる', /<select data-sbc="4"[^>]*><option value="keep" selected>このまま（入れられません）<\/option><option value="skip">取り込まない<\/option><\/select>/.test(ph));
      /* 1行を取り込まないに変える */
      L.ctx.onChange_({ target: { id: '', value: 'skip', getAttribute: () => '4', hasAttribute: (k) => k === 'data-sbc', closest: () => null } });
      L.ctx.onChange_({ target: { id: '', value: 'add', getAttribute: () => '3', hasAttribute: (k) => k === 'data-sbc', closest: () => null } });
      t('19-13 選べない値（取り込み済みの行を足す）は受け付けない', L.ctx.sbCtx.rows[3].choice === 'have' && L.ctx.sbCtx.rows[4].choice === 'skip');
      const w0 = L.writes.length;
      L.ctx.rpc_ = (name, args) => { L.log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) }); return Promise.resolve({ ok: true, inserted: 2, skipped: 0, live: true }); };
      await L.ctx.sbRun_(); await settle();
      const rp = L.rpcs();
      const live = rp.filter((x) => x.name === 'ats_import_live');
      t('19-14 足すのは ats_import_live だけ（ats_import・ats_put を呼ばない）', live.length === 1 && !rp.some((x) => x.name === 'ats_import' || x.name === 'ats_put'), rp.map((x) => x.name));
      t('19-15 送るのは「新しく足す」の行だけ・面接日は面接の記録の項目で送る', live[0] && live[0].args.p_rows.length === 2 && live[0].args.p_rows[0].name === '乙川 花子' && live[0].args.p_rows[0].interview_on === D(5) && live[0].args.p_rows[1].name === '<img src=x onerror=alert(1)>', live[0] && live[0].args.p_rows.map((r) => [r.name, r.interview_on]));
      t('19-16 成功の後に1回だけ返す: 足した行と、もうある・取り込まないを選んだ行（このままの行・全部空の行は返さない）', f.acks.length === 1 && f.acks[0].nonce === NONCE && JSON.stringify(f.acks[0].done.slice().sort()) === JSON.stringify(['sb-1', 'sb-2', 'sb-3', 'sb-4', 'sb-5', 'sb-7']), f.acks);
      t('19-17 終わったら選びを捨て、読み直す・端末に何も書かない', L.ctx.sbCtx === null && L.ctx.importPlan === null && /2件を足しました/.test(L.ctx.importMsg) && L.writes.slice(w0).every((w) => w[2] !== 'su_sb_link' && !/sb/i.test(w[2])), L.writes.slice(w0));
    }
    {
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', ITEMS.slice(0, 2)), NONCE);
      L.ctx.rpc_ = (name) => { L.log.push({ kind: 'rpc', name }); return Promise.reject({ code: 'PGRST202', message: 'Could not find the function' }); };
      await L.ctx.sbRun_(); await settle();
      t('19-18 関数がまだ無い時は ats_import に落とさず「まだ使えません」・返事もしない', !L.rpcs().some((x) => x.name === 'ats_import') && f.acks.length === 0 && /仕上げ番からの取り込みはまだ使えません/.test(L.els['a-msg'].textContent) && L.ctx.sbCtx !== null, [L.els['a-msg'].textContent, f.acks]);
      L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'sb-clear' : null) }) } });
      t('19-19 やめると何も入れずに空の返事（仕上げ番は何も記録しない）', f.acks.length === 1 && f.acks[0].done.length === 0 && L.ctx.sbCtx === null, f.acks);
    }
    /* 帯から来た行の受付日は録音の日。連絡途絶の日数より前でも連絡途絶（閉じた日＝受付日・保管期限の対象）にしない（反証レビュー 2026-12-12） */
    for (const [rec, days] of [['2026-09-10', 90], ['2026-11-01', 30]]) {
      const tb = tables(); if (days !== 90) tb.ats_settings = [{ lost_days: days }];
      const { L, f } = await got({ tables: tb });
      const fileWay = CALC.planImport(CALC.sbCsv([row({ 氏名: '試験 五', 受付日: rec })]).text, L.ctx.today_(), L.ctx.settings, []);   /* 同じ行を今の設定のまま試算すると連絡途絶になる（直す前の帯の道と同じ） */
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [{ sbid: 'sb-9', row: row({ 氏名: '試験 五', 受付日: rec }) }]), NONCE);
      L.ctx.rpc_ = (name, args) => { L.log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) }); return Promise.resolve({ ok: true, inserted: 1, skipped: 0, live: true }); };
      const ch = L.ctx.sbCtx && L.ctx.sbCtx.rows[0].choice;
      await L.ctx.sbRun_(); await settle();
      const sent = (L.rpcs().find((x) => x.name === 'ats_import_live') || { args: { p_rows: [] } }).args.p_rows[0] || {};
      t('19-19b 受付日 ' + rec + '・連絡途絶の日数 ' + days + ': 帯の道では応募（applied）のまま足し、閉じた日・理由を付けない（ファイルの道は今までどおり連絡途絶）',
        L.ctx.settings.lostDays === days && fileWay.items[0].row.stage === 'lost' && ch === 'add' && sent.stage === 'applied' && !sent.closed_on && !sent.outcome_reason && sent.received_on === rec && f.acks.length === 1,
        { lostDays: L.ctx.settings.lostDays, file: fileWay.items[0] && fileWay.items[0].row.stage, ch, sent: [sent.stage, sent.closed_on, sent.outcome_reason, sent.received_on] });
    }
    /* 受付日が空の行は、試算では受付日の無い行＝終わった選考（連絡途絶・閉じた日＝今日）になる。帯の道だけ取り込めない行にし、足さない。
       選べるのは［このまま］か［取り込まない］で、［取り込まない］を選んだ時だけ返す（反証レビュー 2026-12-12・代表者の決定 2026-12-12・文は仮置き） */
    {
      const { L, f } = await got();
      const NR = [
        { sbid: 'sb-a', row: row({ 氏名: '試験 五' }) },                          // 受付日あり → 新しく足す
        { sbid: 'sb-b', row: row({ 氏名: '試験 六', 受付日: '' }) },              // 受付日が空 → このまま（入れられません）
        { sbid: 'sb-c', row: row({ 氏名: '試験 七', 受付日: '', 面接日: D(3) }) }  // 受付日が空（面接日はある） → このまま
      ];
      const fileWay = CALC.planImport(CALC.sbCsv(NR.map((x) => x.row)).text, L.ctx.today_(), L.ctx.settings, []);   /* ファイルの道（planImport）は今までどおり */
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', NR), NONCE);
      const c = L.ctx.sbCtx, pl = L.ctx.importPlan;
      t('19-19c 受付日が空の行は「受付日がありません」で入れられない行にし、初めは「このまま」', c && JSON.stringify(c.rows.map((r) => r.choice)) === '["add","keep","keep"]' && pl.items[1].ok === false && pl.items[2].ok === false && pl.items[1].issues.includes('受付日がありません') && pl.items[2].issues.includes('受付日がありません') && pl.items[0].ok === true && pl.count === 1, c && [c.rows.map((r) => r.choice), pl.items.map((x) => [x.ok, x.issues])]);
      t('19-19d 試算のまとめも入れられない行へ移す（段階・経路・面接は1件だけ・理由に受付日がありません 2件）', pl.summary.reasons['受付日がありません'] === 2 && JSON.stringify(pl.summary.stages) === '{"applied":1}' && pl.summary.interviewOn === 0 && pl.summary.sources['ハローワーク'] === 1, pl.summary);
      t('19-19e ファイルの道（planImport）は変えない（受付日の無い行も入れられる行のまま）', fileWay.items[1].ok === true && !fileWay.items[1].issues.includes('受付日がありません'));
      const ph = L.els['p-import'].innerHTML;
      const SEL = (i) => new RegExp('<select data-sbc="' + i + '"[^>]*><option value="keep" selected>このまま（入れられません）<\\/option><option value="skip">取り込まない<\\/option><\\/select>');
      t('19-19f 受付日が空の行は「このまま」「取り込まない」だけ（「新しく足す」は選べない）', SEL(1).test(ph) && SEL(2).test(ph) && ph.includes('受付日がありません'), ph);
      L.ctx.onChange_({ target: { id: '', value: 'add', getAttribute: () => '1', hasAttribute: (k) => k === 'data-sbc', closest: () => null } });
      L.ctx.onChange_({ target: { id: '', value: 'have', getAttribute: () => '2', hasAttribute: (k) => k === 'data-sbc', closest: () => null } });
      t('19-19g 受付日が空の行を足す・もうあるに変えられない', c.rows[1].choice === 'keep' && c.rows[2].choice === 'keep');
      L.ctx.onChange_({ target: { id: '', value: 'skip', getAttribute: () => '2', hasAttribute: (k) => k === 'data-sbc', closest: () => null } });
      t('19-19g2 受付日が空の行は取り込まないに変えられる', c.rows[1].choice === 'keep' && c.rows[2].choice === 'skip');
      L.ctx.rpc_ = (name, args) => { L.log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) }); return Promise.resolve({ ok: true, inserted: 1, skipped: 0, live: true }); };
      await L.ctx.sbRun_(); await settle();
      const live = L.rpcs().filter((x) => x.name === 'ats_import_live');
      t('19-19h 送るのは受付日のある行だけ・返すのは足した行と、受付日が空で「取り込まない」を選んだ行（「このまま」の行は返さない）', live.length === 1 && live[0].args.p_rows.length === 1 && live[0].args.p_rows[0].name === '試験 五' && f.acks.length === 1 && JSON.stringify(f.acks[0].done.slice().sort()) === '["sb-a","sb-c"]', { live: live.map((x) => x.args.p_rows.map((r) => r.name)), acks: f.acks });
    }
    {
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [{ sbid: 'sb-b', row: row({ 氏名: '試験 六', 受付日: '' }) }]), NONCE);
      await L.ctx.sbRun_(); await settle();
      t('19-19i 受付日が空の行が「このまま」だけの時は送らず、返事も送らない・「仕上げ番に知らせる物はありません」と出す（「知らせました」と出さない）', !L.rpcs().some((x) => /^ats_import/.test(x.name)) && f.acks.length === 0 && /仕上げ番に知らせる物はありません/.test(L.ctx.importMsg) && !/知らせました/.test(L.ctx.importMsg) && L.ctx.sbCtx === null, { rpcs: L.rpcs().map((x) => x.name), acks: f.acks, msg: L.ctx.importMsg });
      t('19-19i2 返事を送らない時は部品に手放させる（読み込み直さなくても次の窓を開ける・2026-12-12）', f.drops.length === 1 && f.drops[0] === NONCE && f.acks.length === 0, { drops: f.drops, acks: f.acks });
    }
    {
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [{ sbid: 'sb-b', row: row({ 氏名: '試験 六', 受付日: '' }) }]), NONCE);
      L.ctx.onChange_({ target: { id: '', value: 'skip', getAttribute: () => '0', hasAttribute: (k) => k === 'data-sbc', closest: () => null } });
      await L.ctx.sbRun_(); await settle();
      t('19-19j 受付日が空の行だけでも「取り込まない」を選べば送らずにその番号を返し、「選んだ 1件を仕上げ番に知らせました」と出す', !L.rpcs().some((x) => /^ats_import/.test(x.name)) && f.acks.length === 1 && JSON.stringify(f.acks[0].done) === '["sb-b"]' && /選んだ 1件を仕上げ番に知らせました/.test(L.ctx.importMsg), { rpcs: L.rpcs().map((x) => x.name), acks: f.acks, msg: L.ctx.importMsg });
    }
    {
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', ITEMS.slice(0, 1)), NONCE);
      L.ctx.rpc_ = (name) => { L.log.push({ kind: 'rpc', name }); return Promise.resolve({ ok: false, error: 'notlive', index: 0 }); };
      await L.ctx.sbRun_(); await settle();
      t('19-20 断られた（notlive）時は返事をしない・1件も入っていないと出す', f.acks.length === 0 && /1件も入っていません/.test(L.els['a-msg'].textContent));
    }
    {
      const { L, f } = await got({ answer: false });
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', ITEMS.slice(0, 1)), NONCE);
      await L.ctx.sbRun_(); await settle();
      t('19-21 確かめの窓でやめたら送らず返事もしない（選び直せる）', !L.rpcs().some((x) => x.name === 'ats_import_live') && f.acks.length === 0 && L.ctx.sbCtx !== null);
    }
    {
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [ITEMS[1], ITEMS[3]]), NONCE);
      await L.ctx.sbRun_(); await settle();
      t('19-22 足す行が無い時は送らずに、もうある・取り込まないの行だけを返す', !L.rpcs().some((x) => /^ats_import/.test(x.name)) && f.acks.length === 1 && JSON.stringify(f.acks[0].done) === '["sb-2","sb-4"]', f.acks);
    }
    {
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', ITEMS.slice(0, 2)), NONCE);
      L.ctx.onImportFile_(null);
      t('19-23 ファイルを選ばなかった時は届いた分をそのまま残す', L.ctx.sbCtx !== null && f.acks.length === 0);
      const pr = L.ctx.onImportFile_({ name: 'x.csv' });   /* ファイルの読み取り（FileReader）はこの試験に無いので、読み取りの失敗は捨てる */
      if (pr && pr.catch) pr.catch(() => {});
      await settle();
      t('19-24 選びの途中でファイルを選んだら、届いた分は空の返事で返す', f.acks.length === 1 && f.acks[0].done.length === 0 && L.ctx.sbCtx === null);
    }
    /* 職員マスタの一覧を待つ間（ファイルの試算）に仕上げ番の分が届いた時は、届いた後の試算で帯の分を上書きしない（審査の指摘・2026-12-12） */
    {
      const { L, f } = await got();
      let release; const gate = new Promise((r) => { release = r; });
      L.ctx.fetch = function (u, o) { L.fetches.push({ url: u, opt: o, body: JSON.parse(o.body) }); return gate.then(() => ({ ok: true, status: 200, text: () => Promise.resolve('{"ok":true,"rows":[]}') })); };
      L.ctx.tab = 'import';
      const pr = L.ctx.planFromText_(CALC.sbCsv([row({ 氏名: '試験 六' })]).text);
      await settle();
      const asked = L.fetches.some((x) => x.body.action === 'list');
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [{ sbid: 'sb-x', row: row({ 氏名: '試験 五' }) }]), NONCE);
      release(); const r = await pr; await settle();
      const pl = L.ctx.importPlan;
      t('19-27 一覧を待つ間に帯の分が届いたら、届いた後のファイルの試算は捨てる（帯の分のまま・読んでいますの文は消す）', asked && r === false && pl && pl.items.length === 1 && pl.items[0].row.name === '試験 五' && pl.sb === L.ctx.sbCtx && L.els['a-sync'].textContent === '', { asked, r, names: pl && pl.items.map((x) => x.row.name), sync: L.els['a-sync'].textContent });
      L.ctx.rpc_ = (name, args) => { L.log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) }); return Promise.resolve({ ok: true, inserted: 1, skipped: 0, live: true }); };
      await L.ctx.sbRun_(); await settle();
      const live = L.rpcs().filter((x) => x.name === 'ats_import_live');
      t('19-28 その後に押すと、足すのは帯の行だけ（ファイルの行を足さない）・返すのは帯の番号', live.length === 1 && JSON.stringify(live[0].args.p_rows.map((x) => x.name)) === '["試験 五"]' && f.acks.length === 1 && JSON.stringify(f.acks[0].done) === '["sb-x"]', { live: live.map((x) => x.args.p_rows.map((y) => y.name)), acks: f.acks });
    }
    {
      /* 試算が帯から作った物でない時は、足さず返事もしない（帯の行と試算の行を番号で取り違えない） */
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [{ sbid: 'sb-x', row: row({ 氏名: '試験 五' }) }]), NONCE);
      const c = L.ctx.sbCtx;
      L.ctx.importPlan = CALC.planImport(CALC.sbCsv([row({ 氏名: '試験 六' })]).text, L.ctx.today_(), L.ctx.settings, [], null);
      L.ctx.rpc_ = (name, args) => { L.log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) }); return Promise.resolve({ ok: true, inserted: 1, skipped: 0, live: true }); };
      const r = await L.ctx.sbRun_(); await settle();
      t('19-29 試算が帯から作った物でなければ足さず、返事も手放しもしない', r === false && !L.rpcs().some((x) => /^ats_import/.test(x.name)) && f.acks.length === 0 && f.drops.length === 0 && L.ctx.sbCtx === c, { rpcs: L.rpcs().map((x) => x.name), acks: f.acks });
    }
    {
      /* 足す答えを待つ間に CSV を選んだ（空の返事を送った）時は、成功の後に返事も「知らせました」も出さず、試算も触らない（審査の指摘・2026-12-12） */
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [{ sbid: 'sb-x', row: row({ 氏名: '試験 五' }) }]), NONCE);
      let release; const gate = new Promise((r) => { release = r; });
      L.ctx.rpc_ = (name, args) => { L.log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) }); return gate.then(() => ({ ok: true, inserted: 1, skipped: 0, live: true })); };
      const pr = L.ctx.sbRun_(); await settle();
      const fp = L.ctx.onImportFile_({ name: 'x.csv' });   /* ファイルの読み取り（FileReader）はこの試験に無いので、読み取りの失敗は捨てる */
      if (fp && fp.catch) fp.catch(() => {});
      await settle();
      const mine = CALC.planImport(CALC.sbCsv([row({ 氏名: '試験 六' })]).text, L.ctx.today_(), L.ctx.settings, [], null);
      L.ctx.importPlan = mine;   /* 選んだファイルの試算 */
      f.ackRet = () => false;    /* 部品は返事を断る（もう空の返事を送った） */
      release(); await pr; await settle();
      t('19-30 足す答えを待つ間にファイルを選んだら、成功の後に返事をせず「知らせました」と出さず、ファイルの試算を消さない', f.acks.length === 1 && f.acks[0].done.length === 0 && !/知らせました/.test(L.ctx.importMsg) && L.ctx.importPlan === mine && L.rpcs().filter((x) => x.name === 'ats_import_live').length === 1, { acks: f.acks, msg: L.ctx.importMsg, same: L.ctx.importPlan === mine });
    }
    {
      /* 部品が返事を断った時（窓が閉じた等）は「仕上げ番に知らせました」と出さない（文は仮置き） */
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [{ sbid: 'sb-x', row: row({ 氏名: '試験 五' }) }]), NONCE);
      f.ackRet = () => false;
      L.ctx.rpc_ = (name, args) => { L.log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) }); return Promise.resolve({ ok: true, inserted: 1, skipped: 0, live: true }); };
      await L.ctx.sbRun_(); await settle();
      const m1 = L.ctx.importMsg;
      const { L: L2, f: f2 } = await got();
      L2.ctx.sbPress_(); f2.fn(SBL._t.cleanItems('ats', [ITEMS[1]]), NONCE);
      f2.ackRet = () => false;
      await L2.ctx.sbRun_(); await settle();
      const m2 = L2.ctx.importMsg;
      t('19-31 返事を断られた時は「知らせました」と出さない（足した時・足さずに返す時）', /1件を足しました/.test(m1) && !/知らせました/.test(m1) && /足した応募はありません/.test(m2) && !/知らせました/.test(m2) && f.acks.length === 1 && f2.acks.length === 1, { m1, m2 });
      const NT = '仕上げ番の窓が閉じていたので知らせていません。次に受け取る時に［もうある］で片づけてください。';
      t('19-31b 返事を断られた時は「窓が閉じていたので知らせていません」と出す（足した時・足さずに返す時・文は仮置き）', m1.includes(NT) && m2.includes(NT), { m1, m2 });
      f2.ackRet = null;
    }
    for (const how of ['file', 'clear']) {
      /* 足す答えを待つ間に［やめる］かファイルを選んだ時も、サーバーには足されたので件数と「知らせていない」を出し、一覧を読み直す（試算・返事は触らない・審査の指摘 2026-12-12） */
      const { L, f } = await got();
      L.ctx.sbPress_(); f.fn(SBL._t.cleanItems('ats', [{ sbid: 'sb-x', row: row({ 氏名: '試験 五' }) }]), NONCE);
      let release; const gate = new Promise((r) => { release = r; });
      L.ctx.rpc_ = (name, args) => { L.log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args)) }); return gate.then(() => ({ ok: true, inserted: 1, skipped: 0, live: true })); };
      const pr = L.ctx.sbRun_(); await settle();
      if (how === 'file') {
        const fp = L.ctx.onImportFile_({ name: 'x.csv' });
        if (fp && fp.catch) fp.catch(() => {});
      } else {
        L.ctx.onClick_({ target: { closest: () => ({ hasAttribute: (k) => k === 'data-act', getAttribute: (k) => (k === 'data-act' ? 'sb-clear' : null) }) } });
      }
      await settle();
      const plan = L.ctx.importPlan;
      const orig = L.ctx.loadAll_; let reloads = 0;
      L.ctx.loadAll_ = function () { reloads++; return orig.apply(this, arguments); };
      f.ackRet = () => false;
      release(); const r = await pr; await settle();
      const msg = L.els['a-msg'].textContent;
      t('19-30b 待つ間に' + (how === 'file' ? 'ファイルを選んだ' : '［やめる］を押した') + '時も「1件を足しました（仕上げ番には知らせていません）」と出し、一覧を読み直す（返事は空の1回だけ・試算は触らない）',
        r === true && msg.includes('1件を足しました（仕上げ番には知らせていません）。') && !/知らせました/.test(msg) && reloads === 1 && f.acks.length === 1 && f.acks[0].done.length === 0 && L.ctx.importPlan === plan,
        { msg, reloads, acks: f.acks, samePlan: L.ctx.importPlan === plan });
    }
    t('19-25 部品は画面のスクリプトより前に読み、帯の文字は部品が textContent で入れる（画面は innerHTML で帯を書かない）', HTML.indexOf('<script src="su-sb-link.js?v=') > 0 && HTML.indexOf('<script src="su-sb-link.js?v=') < HTML.indexOf("<script>\n'use strict';") && !/a-sb'\)\.innerHTML|\$\('a-sb'\)\.innerHTML/.test(S));
    t('19-26 CSP の印は仕上げ番（local-shiageban）', /<meta name="su-csp-connect" content="local-shiageban">/.test(HTML) && /connect-src[^;"]*http:\/\/127\.0\.0\.1:8971/.test(HTML));
  }

  group('20. 定着面談（入職から1か月・3か月・2026-12-12 本人指示）');
  {
    const TD = CALC.todayJST(), START = CALC.addDays(TD, -25);
    const hired = (o) => app(Object.assign({ stage: 'hired', staff_id: 'S0301', start_on: START, prep: null }, o || {}));
    const putRow = (a) => ({ ok: true, row: { id: UID(61), applicantId: a.p_applicant, kind: a.p_kind, heldOn: a.p_held_on, work: a.p_work, people: a.p_people, health: a.p_health, intent: a.p_intent, note: a.p_note, rev: 1 } });
    const L = await opened({ row: hired(), tables: { ats_applicants: [hired()], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
      rpc: { ats_follow_list: () => ({ ok: true, rows: [] }), ats_follow_put: putRow } });
    t('20-1 起動の時に定着面談の記録を読む（ats_follow_list・読むだけ）', L.rpcAll().some((x) => x.name === 'ats_follow_list') && L.ctx.followSt === 'ok');
    const due = JSON.parse(L.ls.getItem('ats_menu_due') || 'null');
    t('20-2 メニューの札の控えに、まだの面談の期日だけを残す（氏名・番号・職員IDを入れない）',
      due && Array.isArray(due.follow) && due.follow.length === 2 && due.follow[0] === CALC.addMonths(START, 1) && !/甲野|S0301|0000-4000/.test(JSON.stringify(due.follow)), due);
    t('20-3 タブ「定着面談」に期限が近い数を出す', /定着面談（1）/.test(L.els['t-follow'] && L.els['t-follow'].textContent || ''), L.els['t-follow'] && L.els['t-follow'].textContent);
    L.ctx.tab = 'follow'; L.ctx.paintFollow_(); await settle();
    const fp = L.els['p-follow'].innerHTML;
    t('20-4 定着面談のタブ: 期限が近い面談を出す・対象の方がいる時は職員マスタの一覧を1回だけ読む（書く送信はしない）', /期限が近い/.test(fp) && /甲野/.test(fp) && stfCalls(L).join() === 'list', stfCalls(L));
    L.ctx.tab = 'board';
    L.ctx.paintDetail_();
    const dh = L.els['a-pane'].innerHTML;
    t('20-5 詳細に定着面談の所を出し、聞いてはいけない事項の注意を常に出す', /定着面談/.test(dh) && dh.indexOf(CALC.FOLLOW_HINT.slice(0, 20)) >= 0 && /id="u1-work"/.test(dh) && /id="u1-intent"/.test(dh) && /maxlength="200"/.test(dh));
    const fill = (note) => { L.el('u1-date').value = TD; L.el('u1-work').value = 'good'; L.el('u1-people').value = 'mid'; L.el('u1-health').value = 'good'; L.el('u1-intent').value = 'stay'; L.el('u1-note').value = note; };
    fill('通院のため早退したいと話した');
    L.ctx.openDlg_ = (o) => { L.asks.push(o); return Promise.resolve(false); };
    L.asks.length = 0;
    let r = await L.ctx.saveFollow_('m1'); await settle();
    t('20-6 所見に聞かない事項に当たりそうな語 → 確かめの窓（初めは「戻って直す」）・やめれば送らない',
      r === false && L.asks.length === 1 && L.asks[0].no === '戻って直す' && /病名・通院/.test(L.asks[0].lines.join()) && !L.rpcAll().some((x) => x.name === 'ats_follow_put'), L.asks);
    fill('夜勤は月4回までにしたい');
    r = await L.ctx.saveFollow_('m1'); await settle();
    const put = L.rpcAll().find((x) => x.name === 'ats_follow_put');
    t('20-7 保存は ats_follow_put に4項目と所見だけ（氏名を送らない）',
      r === true && put && put.args.p_kind === 'm1' && put.args.p_work === 'good' && put.args.p_intent === 'stay' && put.args.p_note === '夜勤は月4回までにしたい' && !/甲野/.test(JSON.stringify(put.args)), put && put.args);
    const due2 = JSON.parse(L.ls.getItem('ats_menu_due') || 'null');
    t('20-8 保存したら札の控えから消える', due2 && due2.follow.length === 1 && due2.follow[0] === CALC.addMonths(START, 3), due2);
    L.el('u3-date').value = ''; L.el('u3-work').value = ''; L.el('u3-people').value = ''; L.el('u3-health').value = ''; L.el('u3-intent').value = ''; L.el('u3-note').value = '';
    const n0 = L.rpcAll().length;
    r = await L.ctx.saveFollow_('m3'); await settle();
    t('20-9 足りない時は送らない', r === false && L.rpcAll().length === n0);
    /* 記録を読めない時は札の前の日付を残し、保存させない */
    const L2 = await opened({ row: hired(), tables: { ats_applicants: [hired()], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
      local: { ats_menu_due: JSON.stringify({ v: 1, at: TD, overdue: 0, warn: 0, none: 0, expire: [], follow: ['2026-12-20'] }) },
      rpc: { ats_follow_list: () => ({ __error: { message: 'Failed to fetch' } }) } });
    const due3 = JSON.parse(L2.ls.getItem('ats_menu_due') || 'null');
    t('20-10 記録を読めない時は札の前の日付を消さない', due3 && JSON.stringify(due3.follow) === '["2026-12-20"]', due3);
    L2.ctx.paintDetail_();
    r = await L2.ctx.saveFollow_('m1'); await settle();
    t('20-11 記録を読めない時は保存しない', r === false && !L2.rpcAll().some((x) => x.name === 'ats_follow_put'));
    const L3 = await opened({ row: hired(), tables: { ats_applicants: [hired()], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
      rpc: { ats_follow_list: () => ({ __error: { code: 'PGRST202', message: 'Could not find the function' } }) } });
    t('20-12 関数がまだ無い時は「まだ使えません」', L3.ctx.followSt === 'nodb');
    t('20-14 3か月定着の集計の表に「定着面談の実施」の列（済み／期限が来た数・確かめられない数）', /定着面談の実施/.test(cutF(S, 'yieldTable_')) && /fDone/.test(cutF(S, 'yieldTable_')) && /fUnk/.test(cutF(S, 'yieldTable_')));
    /* 20-15〜: 反証レビュー 2026-12-12 の場面 */
    {
      const A = hired(), B = hired({ id: UID(2), name: '乙川 二郎', staff_id: 'S0302' });
      let hold;
      const Lx = await opened({ row: A, tables: { ats_applicants: [A, B], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
        rpc: { ats_follow_list: () => ({ ok: true, rows: [] }), ats_follow_put: (a) => new Promise((res) => { hold = () => res(putRow(a)); }) } });
      Lx.ctx.paintDetail_();
      Lx.el('u1-date').value = TD; Lx.el('u1-work').value = 'good'; Lx.el('u1-people').value = 'good'; Lx.el('u1-health').value = 'good'; Lx.el('u1-intent').value = 'stay'; Lx.el('u1-note').value = '';
      const pr = Lx.ctx.saveFollow_('m1'); await settle();
      t('20-15 送信中は「保存の途中です」と知らせ、黙って止めない', (await Lx.ctx.saveDrafts_()) === false && /保存の途中/.test(Lx.els['d-msg'] ? Lx.els['d-msg'].textContent : '') , Lx.els['d-msg'] && Lx.els['d-msg'].textContent);
      await Lx.ctx.openDetail_(UID(2)); await settle();
      const w = Lx.el('u1-work'); w.value = 'bad'; Lx.ctx.onInput_({ target: w });
      hold(); await pr; await settle();
      t('20-16 Aさんの保存の答えが、開き直したBさんの打った値（同じ欄）を消さない', Lx.ctx.hasDraft_('u1-') && Lx.el('u1-work').value === 'bad');
    }
    {
      const A = hired();
      const cur = { id: UID(62), applicantId: A.id, kind: 'm1', heldOn: TD, work: 'mid', people: 'mid', health: 'mid', intent: 'unsure', note: 'ほかで入れた', rev: 2 };
      const Lc = await opened({ row: A, tables: { ats_applicants: [A], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
        rpc: { ats_follow_list: () => ({ ok: true, rows: [] }), ats_follow_put: () => ({ ok: false, conflict: true, row: cur }), ats_follow_del: () => ({ ok: true, n: 1 }) } });
      Lc.ctx.paintDetail_();
      Lc.el('u1-date').value = TD; Lc.el('u1-work').value = 'good'; Lc.el('u1-people').value = 'good'; Lc.el('u1-health').value = 'good'; Lc.el('u1-intent').value = 'stay'; Lc.el('u1-note').value = '打った所見';
      Lc.ctx.onInput_({ target: Lc.el('u1-note') });
      const r1 = await Lc.ctx.saveFollow_('m1'); await settle();
      const h1 = (Lc.els['d-follow'] || Lc.els['a-pane']).innerHTML;
      t('20-17 ぶつかった時は欄を開いたまま打った値を残し、次はほかで入れた記録の版で送る', r1 === false && /id="u1-note"/.test(h1) && Lc.el('u1-note').value === '打った所見' && Lc.ctx.followBy[A.id].m1.rev === 2 && /打った値は欄に残しています/.test(h1), { r1, v: Lc.el('u1-note').value });
      Lc.ctx.openDlg_ = (o) => { Lc.asks.push(o); return Promise.resolve(true); };
      const r2 = await Lc.ctx.delFollow_('m1'); await settle();
      const dl = Lc.rpcAll().find((x) => x.name === 'ats_follow_del');
      t('20-18 消す: 確かめの窓の後に版つきで消し、札の控えに期日が戻る', r2 === true && dl && dl.args.p_id === UID(62) && dl.args.p_rev === 2 && !Lc.ctx.followBy[A.id].m1 && JSON.parse(Lc.ls.getItem('ats_menu_due')).follow.length === 2, dl && dl.args);
      /* 全部の読み直し（記録を null に戻す）と保存の答えが重なっても止まらない */
      Lc.ctx.followBy = null; Lc.ctx.followSt = 'loading';
      let threw = false; try { Lc.ctx.putFollowRow_(cur); } catch (e) { threw = true; }
      t('20-19 全部の読み直しの途中に届いた保存の答えでエラーにならない', !threw);
    }
    {
      /* 20-20・20-21: 期限より前に退職した方の期日は札に入れない／職員マスタを読み終わるまでは前の日付のまま（反証レビュー 2026-12-12 再） */
      const A = hired();
      const Lr = await opened({ row: A, tables: { ats_applicants: [A], ats_interviews: [], ats_settings: [], staff_names: [], ats_contacts: [] },
        local: { ats_menu_due: JSON.stringify({ v: 1, at: TD, overdue: 0, warn: 0, none: 0, expire: [], follow: ['2026-12-20'] }) },
        stf: (b) => b.action === 'list' ? { ok: true, rows: [{ id: 'S0301', retireDate: CALC.addDays(TD, -1) }] } : { ok: true },
        rpc: { ats_follow_list: () => ({ ok: true, rows: [] }) } });
      const d1 = JSON.parse(Lr.ls.getItem('ats_menu_due') || 'null');
      t('20-20 期限より前に退職した方の期日は、起動の時の札の控えに入れない', Lr.ctx.stfRetireState === 'ok' && d1 && Array.isArray(d1.follow) && d1.follow.length === 0, d1);
      Lr.ls.setItem('ats_menu_due', JSON.stringify({ v: 1, at: TD, overdue: 0, warn: 0, none: 0, expire: [], follow: ['2026-12-20'] }));
      Lr.ctx.stfRetireState = 'loading'; Lr.ctx.saveMenuDue_();
      const d2 = JSON.parse(Lr.ls.getItem('ats_menu_due') || 'null');
      Lr.ctx.stfRetireState = ''; Lr.ctx.saveMenuDue_();
      const d3 = JSON.parse(Lr.ls.getItem('ats_menu_due') || 'null');
      t('20-21 職員マスタを読み終わるまで（読んでいる途中・まだ読んでいない）は前の日付のまま', JSON.stringify(d2.follow) === '["2026-12-20"]' && JSON.stringify(d3.follow) === '["2026-12-20"]', { d2, d3 });
    }
    t('20-13 定着面談の画面は印刷しない（集計の紙に氏名を出さない）', !/p-follow|followList/.test(cutF(S, 'printDashHtml_')));
  }

  say('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('  ✗ 試験が途中で止まりました: ' + (e && e.stack || e)); process.exit(1); });

/* 提出の試験で全部の点を入れる */
function settingsAll(ctx) { ctx.settings.evalItems.forEach((k) => { ctx.evalCtx.scores[k] = 4; }); }
