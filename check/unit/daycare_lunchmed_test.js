/* デイ利用表の昼食薬チェック（2026-12-05 本人指示）。
   守りたいこと:
     A ログインしていない端末では付けられない（送らない・手元も変えない・理由を出す）
     B 記録の「誰が」はログインのアカウント。切り替えた後はサーバーの返事の記録を正とする（画面は名乗りを送らない）
     C 現場の端末は、切り替えた後の昼食薬だけを共通 DB の口 kv_put_lunchmed で書ける。非表示・同姓の目印は見るだけ。切り替える前は付けられない
     D 事務所PCも切り替えた後は同じ口で書く（塊の保存 kv_put に昼食薬を乗せない）。切り替える前は塊の保存で、誰がはログインのアカウント
     E 返事の前の版が手元の版と同じ時だけ版を進め、違えば進めずに取り直す（ほかの端末の保存を巻き戻さない）
     F 断られた・口が無い時は取り消して知らせる（偽の「保存しました」を出さない・Google へ流さない）
     G 送る途中の昼食薬（仮の記録つき）は、塊の保存（非表示など）の写しに乗らない
     H ログインの確かめは現場の端末でも行い、状態が変わったら描き直す
     I チェック欄は dcrLmState_ で押せる・押せないを決め、ログインしていない時はログインの画面への案内を出す
   ★画面の本物の関数を切り出して動かす。偽物にするのは共通 DB（rpc）・塊の保存（gasCall）・描画・知らせ・タイマーだけ。利用者は架空。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(process.env.DCR_HTML || path.join(ROOT, 'daycare-roster.html'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const tick = () => new Promise(r => setImmediate(r));
const settle = async () => { for (let i = 0; i < 40; i++) await tick(); };
const clone = o => JSON.parse(JSON.stringify(o));

function grabFn(name) {
  const k = SRC.indexOf('\nasync function ' + name + '(') >= 0 ? '\nasync function ' + name + '(' : '\nfunction ' + name + '(';
  const s = SRC.indexOf(k);
  if (s < 0) throw new Error('見つかりません: ' + name);
  const line = SRC.slice(s + 1, SRC.indexOf('\n', s + 1));
  if ((line.match(/\{/g) || []).length === (line.match(/\}/g) || []).length) return line;   // 1行の関数
  return SRC.slice(s + 1, SRC.indexOf('\n}', s + 1) + 2);
}
function grabDecl(name) {
  const m = new RegExp('^(?:var|const|let)\\s+' + name + '\\s*=\\s*(.+)$', 'm').exec(SRC);
  if (!m) throw new Error('宣言なし ' + name);
  return 'var ' + name + ' = ' + m[1].replace(/\s*\/\/.*$/, '');
}

/* 偽の共通 DB の口（0159 と同じ決まり: id で1人だけ・同じ値と同じ記録の id は書かない・誰がはアカウント・いつはサーバー・返事に今の値） */
function makeServer(opt) {
  const sv = { rev: 5, data: clone(opt.data), calls: [], who: opt.who || 'office1', hold: null };
  sv.rpc = (name, args) => {
    sv.calls.push({ name, args: clone(args) });
    if (opt.rpcError) return Promise.resolve({ data: null, error: opt.rpcError });
    if (opt.reply) return Promise.resolve({ data: opt.reply, error: null });
    const run = () => {
      if (opt.bumpBefore) { sv.rev++; opt.bumpBefore = false; }   // ほかの端末の保存を挟む
      const prevRev = sv.rev; let applied = 0, missing = 0;
      for (const it of args.p_items) {
        const hits = sv.data.residents.filter(r => String(r.id) === String(it.id));
        if (hits.length !== 1) { missing++; continue; }
        const r = hits[0];
        if ((r.dcrFlagLog || []).some(e => e.id === it.lid) || !!r.lunchMed === it.v) continue;
        r.lunchMed = it.v;
        r.dcrFlagLog = [{ id: it.lid, t: '2026-12-05 10:00:00', f: 'lunchMed', v: it.v ? 1 : 0, w: sv.who }].concat(r.dcrFlagLog || []).slice(0, 10);
        applied++;
      }
      if (applied) sv.rev++;
      const ids = args.p_items.map(i => String(i.id));
      return { data: { ok: true, rev: sv.rev, prevRev, applied, unchanged: 0, missing,
        residents: sv.data.residents.filter(r => ids.indexOf(String(r.id)) >= 0).map(r => ({ id: r.id, lunchMed: !!r.lunchMed, dcrFlagLog: r.dcrFlagLog || [] })) }, error: null };
    };
    if (opt.holdRpc) return new Promise(ok => { sv.hold = () => ok(run()); });
    if (opt.holdReply) { const d = run(); return new Promise(ok => { sv.hold = () => ok(d); }); }   // サーバーでは確定・返事だけ遅れる
    return Promise.resolve(run());
  };
  return sv;
}

function makeBox(opt) {
  opt = opt || {};
  const data = opt.data || { residents: [
    { id: 'r1', masterId: 101, name: '架空 一郎', lunchMed: false, events: [], dcrFlagLog: [] },
    { id: 'r2', masterId: 102, name: '架空 花子', lunchMed: true, events: [] }
  ] };
  const sv = makeServer(Object.assign({ data }, opt));
  const out = { toasts: [], puts: [], gets: 0, refresh: 0, render: 0, timers: [] };
  const box = {
    JSON, Math, Date, Number, String, Array, Object, Map, Promise, Error, console, isFinite,
    setTimeout: (f, ms) => { if (!(ms >= 1000)) Promise.resolve().then(f); else out.timers.push(f); return 1; }, clearTimeout() {},   // 時間切れの見張り（20秒）は走らせない
    localStorage: { getItem: k => (k === 'su_device_role' ? (opt.field ? 'field' : null) : null), setItem() {}, length: 0, key: () => null },
    toast(m, ng) { out.toasts.push({ m, ng: !!ng }); }, renderAll() { out.render++; }, setSyncState() {}, scheduleSaverRetry_() {},
    refresh() { out.refresh++; },
    syncTarget() { return { endpoint: 'x', token: '' }; },
    dcrAuthLoad_: () => Promise.resolve(),
    dcrGateNote_() {},
    dcrPutStamp_: null, dcrGateRecheck_: () => Promise.resolve(false),
    gasCall: q => {
      if (q.action === 'put') {
        out.puts.push(clone(q));
        if (!opt.realPut) return Promise.resolve({ ok: true, rev: (q.rev || 0) + 1 });
        if (q.rev !== sv.rev) return Promise.resolve({ ok: false, conflict: true, rev: sv.rev });   // 本物の kv_put と同じ版の確かめ
        sv.data = clone(q.data); sv.rev++; return Promise.resolve({ ok: true, rev: sv.rev });
      }
      out.gets++;
      if (opt.holdGet) return new Promise(ok => { const d = { ok: true, rev: sv.rev, data: clone(sv.data) }; out.releaseGet = () => ok(d); });
      return Promise.resolve({ ok: true, rev: sv.rev, data: clone(sv.data) });
    }
  };
  box.window = box;
  box.SUKv = { routed: k => k === 'care_schedule_v2' && opt.routed !== false };
  let checkN = 0;
  box.SUAuth = { client: () => ({ rpc: sv.rpc }), check: () => { checkN++; if (opt.authSeq) return Promise.resolve(opt.authSeq[Math.min(checkN, opt.authSeq.length) - 1]); return Promise.resolve(opt.authSt || { status: 'ok', email: (opt.acct || 'office1') + '@example.com' }); } };
  out.checks = () => checkN;
  vm.createContext(box);
  vm.runInContext([
    "var LS_KEY = 'care_schedule_v2';", 'var busy = false;', 'var DB = null;',
    'var careRev = 0, saveDirty = false, saverRunning = false, flagSeq = 0, saverRetry_ = null;',
    'var pendingFlags = new Map();', 'var DCR_LIVE = false;',
    grabDecl('DCR_DEVICE_KEY'), grabDecl('DCR_FIELD_MSG'), grabDecl('DCR_LOG_MAX'), grabDecl('DCR_LOG_FIELDS'),
    'var dcrLogSeq_ = 0, dcrWhoAcct_ = "", dcrWhoGen_ = 0;',
    grabDecl('dcrAuthSt_'), grabDecl('DCR_SESSION_RE'),
    grabDecl('DCR_LM_NOLOGIN_MSG'), grabDecl('DCR_LM_FIELD_MSG'), grabDecl('DCR_LM_FIELD_OFF_MSG'), grabDecl('DCR_LM_WAIT_MS'),
    'var dcrLmPending_ = new Map();', 'var dcrLmRunning_ = false, dcrLmSeq_ = 0, dcrLmRefetch_ = false, dcrLmTouch_ = 0;',
    grabDecl('DCR_WHO_RETRY_MS'), 'var dcrWhoRetry_ = null;',
    ...['dcrOn_', 'suNormName_', 'findServerResident_', 'pendingKey_', 'dcrIsField_', 'dcrNoCfgToast_', 'dcrWho_', 'dcrStamp_', 'dcrMakeLog_',
        'dcrAddLog_', 'dcrRemoveLogs_', 'applyPendingFlag_', 'getRemoteWithRev', 'queueFlags', 'runSaver', 'writeResidentFlag',
        'dcrSaveErrText_', 'dcrSaveErrWords_', 'dcrSetAuthSt_', 'dcrHasSession_', 'dcrWhoRetryLater_', 'dcrResolveWho_',
        'dcrLmRouted_', 'dcrLmState_', 'dcrLmRestore_', 'dcrLmApplyPending_', 'dcrLmStripPending_', 'dcrLmSend_', 'dcrLmErrText_',
        'writeLunchMed', 'dcrLmRun_'].map(grabFn),
    ...(opt.realRefresh ? ['function $() { return { disabled: false }; }', 'async function fetchRemote() { const j = await gasCall({ action: "get", key: LS_KEY }); return { data: j.data, rev: j.rev }; }', grabFn('refresh')] : [])
  ].join('\n'), box, { filename: 'daycare-roster(切り出し)' });
  box.DB = clone(data); box.careRev = opt.careRev != null ? opt.careRev : 5;
  if (opt.auth !== undefined) box.dcrAuthSt_ = opt.auth; else box.dcrAuthSt_ = 'ok';
  if (box.dcrAuthSt_ === 'ok') box.dcrWhoAcct_ = opt.acct || 'office1';
  return { box, sv, out };
}
const R1 = [{ rid: 'r1', masterId: 101, name: '架空 一郎' }];
const r1 = b => b.DB.residents.find(r => r.id === 'r1');

(async () => {
  console.log('\n— A. ログインしていない端末では付けられない —');
  for (const [label, o] of [['切り替えた後・事務所PC', {}], ['切り替える前・事務所PC', { routed: false }], ['切り替えた後・現場の端末', { field: true }]]) {
    const { box, sv, out } = makeBox(Object.assign({ auth: 'no' }, o));
    box.writeLunchMed(R1, true); await settle();
    t('★' + label + ': 共通 DB にも塊の保存にも送らない', sv.calls.length === 0 && out.puts.length === 0, { rpc: sv.calls.length, puts: out.puts.length });
    t(label + ': 手元の昼食薬は変えず、記録も積まない', r1(box).lunchMed === false && r1(box).dcrFlagLog.length === 0);
    t(label + ': 「ログインすると…付けられます」と知らせ、描き直す（見た目だけ変わったチェックを戻す）',
      out.toasts.some(x => x.ng && x.m === box.DCR_LM_NOLOGIN_MSG) && out.render > 0, out.toasts);
  }
  {
    const { box, sv, out } = makeBox({ auth: 'wait' });
    box.writeLunchMed(R1, true); await settle();
    t('ログインを確かめている間も付けられない', sv.calls.length === 0 && out.puts.length === 0 && r1(box).lunchMed === false);
  }

  console.log('\n— B・C. 現場の端末（切り替えた後・ログイン中）は昼食薬だけを共通 DB の口で書ける —');
  {
    const { box, sv, out } = makeBox({ field: true, acct: 'genba1', who: 'genba1' });
    box.writeLunchMed(R1, true); await settle();
    const c = sv.calls[0];
    t('★口 kv_put_lunchmed を1回呼ぶ・塊の保存（kv_put）は呼ばない', sv.calls.length === 1 && c.name === 'kv_put_lunchmed' && out.puts.length === 0, sv.calls);
    t('★送るのは利用者の id・値・記録の id だけ（誰が・氏名・ほかの項目は送らない）',
      c && c.args.p_items.length === 1 && JSON.stringify(Object.keys(c.args.p_items[0]).sort()) === JSON.stringify(['id', 'lid', 'v'])
      && c.args.p_items[0].id === 'r1' && c.args.p_items[0].v === true && /^[0-9a-z-]{1,40}$/.test(c.args.p_items[0].lid), c && c.args);
    t('★サーバーの昼食薬が付き、手元はサーバーの返事（記録の誰が＝ログインのアカウント）と同じ',
      sv.data.residents[0].lunchMed === true && r1(box).lunchMed === true && r1(box).dcrFlagLog.length === 1 && r1(box).dcrFlagLog[0].w === 'genba1'
      && JSON.stringify(r1(box).dcrFlagLog) === JSON.stringify(sv.data.residents[0].dcrFlagLog), r1(box).dcrFlagLog);
    t('「昼食薬を保存しました」と知らせ、送る途中の分は残らない', out.toasts.some(x => !x.ng && /昼食薬を保存しました/.test(x.m)) && box.dcrLmPending_.size === 0, out.toasts);
    t('チェック欄の案内は「昼食薬のチェックだけを付けられます」', box.dcrLmState_().can === true && box.dcrLmState_().msg === box.DCR_LM_FIELD_MSG);
  }
  for (const f of ['dcrHidden', 'dcrStar']) {
    const { box, sv, out } = makeBox({ field: true, acct: 'genba1' });
    box.writeResidentFlag(R1, f, true, f); await settle();
    t('★現場の端末: ' + f + ' は今までどおり見るだけ（送らない・断りの文）',
      sv.calls.length === 0 && out.puts.length === 0 && !r1(box)[f] && out.toasts.some(x => x.ng && x.m === box.DCR_FIELD_MSG), out.toasts);
  }
  {
    const { box, sv, out } = makeBox({ field: true, routed: false, acct: 'genba1' });
    box.writeLunchMed(R1, true); await settle();
    t('★現場の端末・切り替える前: 付けられない（送らない・切り替わるまでの案内）',
      sv.calls.length === 0 && out.puts.length === 0 && r1(box).lunchMed === false && out.toasts.some(x => x.ng && x.m === box.DCR_LM_FIELD_OFF_MSG), out.toasts);
  }

  console.log('\n— D. 事務所PC —');
  {
    const { box, sv, out } = makeBox({ acct: 'office1' });
    box.writeLunchMed(R1, true); await settle();
    t('★切り替えた後は事務所PCも口 kv_put_lunchmed で書く（塊の保存に昼食薬を乗せない）', sv.calls.length === 1 && out.puts.length === 0 && r1(box).lunchMed === true);
  }
  {
    const { box, sv, out } = makeBox({ routed: false, acct: 'office1' });
    box.writeLunchMed(R1, true); await settle();
    const put = out.puts[0];
    const pr = put && put.data.residents.find(r => r.id === 'r1');
    t('★切り替える前は塊の保存で送り、記録の誰が＝ログインのアカウント（「事務所PC」と名乗らない）',
      sv.calls.length === 0 && !!pr && pr.lunchMed === true && pr.dcrFlagLog.length === 1 && pr.dcrFlagLog[0].w === 'office1', pr && pr.dcrFlagLog);
  }
  {
    const { box, sv } = makeBox({ acct: 'office1' });
    box.writeLunchMed([{ rid: 'r1', masterId: 101, name: '架空 一郎' }, { rid: 'r2', masterId: 102, name: '架空 花子' }], false); await settle();
    t('全解除（複数の方を外す）も1回の口でまとめて送り、変わる方だけ書く',
      sv.calls.length === 1 && sv.calls[0].args.p_items.length === 1 && sv.calls[0].args.p_items[0].id === 'r2' && sv.data.residents[1].lunchMed === false, sv.calls);
  }

  console.log('\n— E. 版の扱い —');
  {
    const { box, out } = makeBox({ careRev: 5 });
    box.writeLunchMed(R1, true); await settle();
    t('★返事の前の版が手元の版と同じ（5）: 版を 6 へ進め、取り直さない', box.careRev === 6 && out.refresh === 0, { rev: box.careRev, refresh: out.refresh });
  }
  {
    const { box, out } = makeBox({ careRev: 5, bumpBefore: true });
    box.writeLunchMed(R1, true); await settle();
    t('★ほかの端末の保存を挟んだ（前の版 6）: 版は 5 のまま進めず、送り終えてから取り直す', box.careRev === 5 && out.refresh === 1, { rev: box.careRev, refresh: out.refresh });
    t('挟んだ時も、送った方の値は返事どおり手元に入る', r1(box).lunchMed === true);
  }

  console.log('\n— F. 断られた・口が無い —');
  for (const [label, o, re] of [
    ['権限で断られた（42501）', { rpcError: { code: '42501', message: 'not allowed' } }, /このアカウントでは保存できません/],
    ['口がまだ無い（PGRST202）', { rpcError: { code: 'PGRST202', message: 'Could not find the function' } }, /保存の口がまだ用意されていません/],
    ['写しの期間（shadow）', { reply: { ok: false, error: 'shadow', rev: 5 } }, /保存先の切り替えがまだ終わっていません/]
  ]) {
    const { box, sv, out } = makeBox(o);
    box.writeLunchMed(R1, true); await settle();
    t('★' + label + ': 偽の「保存しました」を出さず、取り消して理由を知らせる',
      !out.toasts.some(x => /保存しました/.test(x.m)) && out.toasts.some(x => x.ng && /取り消しました/.test(x.m) && re.test(x.m)), out.toasts);
    t(label + ': 手元の昼食薬と仮の記録を元に戻す・Google（塊の保存）へ流さない',
      r1(box).lunchMed === false && r1(box).dcrFlagLog.length === 0 && out.puts.length === 0 && box.dcrLmPending_.size === 0 && sv.data.residents[0].lunchMed === false);
  }
  {
    const { box, sv, out } = makeBox({ holdRpc: true });
    box.writeLunchMed(R1, true); await settle();
    out.timers.forEach(f => f()); await settle();   // 20秒たっても返事が来ない
    t('★返事が来ない（時間切れ）: 取り消して「通信がうまくいきませんでした」と知らせ、送り終えてから取り直す（届いたかが分からないため）',
      r1(box).lunchMed === false && box.dcrLmPending_.size === 0 && out.toasts.some(x => x.ng && /通信がうまくいきませんでした/.test(x.m)) && out.refresh === 1, { toasts: out.toasts, refresh: out.refresh });
  }
  {
    const { box, sv, out } = makeBox({ data: { residents: [{ masterId: 101, name: '架空 一郎', lunchMed: false, events: [] }] } });
    box.writeLunchMed(R1, true); await settle();
    t('週間計画の番号（id）の無い方には送らず、開き直しを知らせる', sv.calls.length === 0 && out.toasts.some(x => x.ng && /開き直して/.test(x.m)) && box.DB.residents[0].lunchMed === false);
  }

  console.log('\n— G. 送る途中の昼食薬は塊の保存に乗らない —');
  {
    const { box, sv, out } = makeBox({ holdRpc: true, acct: 'office1' });
    box.writeLunchMed(R1, true); await settle();
    t('前提: 昼食薬を送っている途中（手元には仮の値と仮の記録）', box.dcrLmPending_.size === 1 && r1(box).lunchMed === true && r1(box).dcrFlagLog.length === 1);
    box.writeResidentFlag([{ rid: 'r2', masterId: 102, name: '架空 花子' }], 'dcrHidden', true, '非表示'); await settle();
    const put = out.puts[0];
    const p1 = put && put.data.residents.find(r => r.id === 'r1');
    t('★非表示の塊の保存の写しでは、その方の昼食薬は確かめた値（外れ）のまま・仮の記録も入らない',
      !!p1 && p1.lunchMed === false && (p1.dcrFlagLog || []).length === 0 && put.data.residents.find(r => r.id === 'r2').dcrHidden === true, p1);
    t('手元の見た目は送る途中の値のまま', r1(box).lunchMed === true);
    sv.hold(); await settle();
    t('口の返事の後は、手元の昼食薬と記録がサーバーの返事になる', r1(box).lunchMed === true && r1(box).dcrFlagLog[0].w === 'office1' && box.dcrLmPending_.size === 0);
  }

  console.log('\n— H. ログインの確かめ（現場の端末でも行う）—');
  {
    const { box, out } = makeBox({ field: true, auth: 'wait', acct: 'genba1' });
    box.localStorage = { getItem: k => (k === 'su_device_role' ? 'field' : null), setItem() {}, length: 1, key: () => 'sb-abcdef-auth-token' };
    const before = out.render;
    box.dcrResolveWho_(); await settle();
    t('★現場の端末でもログインを確かめ、アカウントを覚えて描き直す', box.dcrAuthSt_ === 'ok' && box.dcrWhoAcct_ === 'genba1' && out.render > before, { st: box.dcrAuthSt_, who: box.dcrWhoAcct_ });
  }
  {
    const { box } = makeBox({ auth: 'ok', acct: 'office1' });
    box.localStorage = { getItem: () => null, setItem() {}, length: 0, key: () => null };
    box.dcrResolveWho_(); await settle();
    t('★ログアウトした（控えが無い）: 「していない」へ戻し、アカウントを忘れる', box.dcrAuthSt_ === 'no' && box.dcrWhoAcct_ === '');
  }
  {
    const { box } = makeBox({ auth: 'wait', authSt: { status: 'signed_out' } });
    box.localStorage = { getItem: () => null, setItem() {}, length: 1, key: () => 'sb-abcdef-auth-token' };
    box.dcrResolveWho_(); await settle();
    t('控えはあるがログインが切れている: 「していない」', box.dcrAuthSt_ === 'no' && box.dcrWhoAcct_ === '');
  }

  console.log('\n— J. 反証レビュー 2026-12-05 の場面 —');
  {
    /* 高1: 口はサーバーで確定・返事だけ遅れる間に、非表示の塊の保存が競合→取り直し→送り直しをしても、確定した昼食薬と記録を消さない */
    const { box, sv, out } = makeBox({ holdReply: true, realPut: true, acct: 'office1', careRev: 5 });
    box.writeLunchMed(R1, true); await settle();
    t('前提: サーバーでは昼食薬が確定（版 6）・返事はまだ', sv.data.residents[0].lunchMed === true && sv.rev === 6 && box.dcrLmPending_.size === 1);
    box.writeResidentFlag([{ rid: 'r2', masterId: 102, name: '架空 花子' }], 'dcrHidden', true, '非表示'); await settle();
    t('非表示の保存は競合→取り直し→送り直しで通った', out.puts.length === 2 && sv.data.residents[1].dcrHidden === true, out.puts.length);
    t('★高1: 送り直しの後もサーバーの昼食薬は付いたまま・記録も残る（確定した分を外さない）',
      sv.data.residents[0].lunchMed === true && (sv.data.residents[0].dcrFlagLog || []).length === 1, sv.data.residents[0]);
    sv.hold(); await settle();
    t('遅れた返事の後も、手元とサーバーが同じ（昼食薬あり・記録1件）・送る途中は空',
      r1(box).lunchMed === true && r1(box).dcrFlagLog.length === 1 && box.dcrLmPending_.size === 0);
  }
  {
    /* 中2: 取得の往復中に押して送り終えても、遅れて届いた古い取得の結果で表示と版を戻さない */
    const { box, sv, out } = makeBox({ holdGet: true, realRefresh: true, careRev: 5 });
    const pr = box.refresh(true); await settle();
    box.writeLunchMed(R1, true);
    for (let i = 0; i < 400 && !box.dcrLmPending_.size === false; i++) await tick();
    out.releaseGet(); await pr; await settle();
    t('★中2: 押した後に届いた古い取得の結果は捨てる（手元は昼食薬あり・版はサーバーと同じ）',
      r1(box).lunchMed === true && sv.data.residents[0].lunchMed === true && box.careRev === sv.rev, { lm: r1(box).lunchMed, careRev: box.careRev, sv: sv.rev });
  }
  {
    /* 中3: 返事に同じ id が2度ある（同じ id の方が2人）時は、その方に当てず取り消す */
    const { box, out } = makeBox({ reply: { ok: true, rev: 5, prevRev: 5, applied: 0, unchanged: 0, missing: 1,
      residents: [{ id: 'r1', lunchMed: false, dcrFlagLog: [] }, { id: 'r1', lunchMed: true, dcrFlagLog: [{ id: 'x', t: '2026-12-05 10:00:00', f: 'dcrStar', v: 1, w: 'b' }] }] } });
    box.writeLunchMed(R1, true); await settle();
    t('★中3: ほかの方の値と記録を写さず、元に戻して「反映できませんでした」と知らせる',
      r1(box).lunchMed === false && r1(box).dcrFlagLog.length === 0 && out.toasts.some(x => x.ng && /反映できませんでした/.test(x.m)), { r: r1(box), toasts: out.toasts });
  }
  {
    /* 低4: ログインの確かめが一度失敗しても、30秒後に取り直して付けられるようになる */
    const { box, out } = makeBox({ auth: 'wait', authSeq: [{ status: 'error' }, { status: 'ok', email: 'office1@example.com' }] });
    box.localStorage = { getItem: () => null, setItem() {}, length: 1, key: () => 'sb-abcdef-auth-token' };
    box.dcrResolveWho_(); await settle();
    t('1回目は確かめられず「していない」', box.dcrAuthSt_ === 'no' && out.timers.length === 1);
    const rt = out.timers.shift(); if (rt) rt(); await settle();
    t('★低4: 30秒後の取り直しで「ログイン中」になり付けられる', box.dcrAuthSt_ === 'ok' && box.dcrLmState_().can === true && out.checks() === 2, { st: box.dcrAuthSt_, n: out.checks() });
    t('つながった時（online）にも取り直す', /addEventListener\('online', function \(\) \{ try \{ dcrResolveWho_\(\);/.test(SRC));
  }

  console.log('\n— I. チェック欄の描き方 —');
  {
    const med = grabFn('renderMed');
    t('★チェックと全解除の押せる・押せないは dcrLmState_ で決める（現場の端末を一律に止めない）',
      /const lmSt = dcrLmState_\(\);/.test(med) && /const ro = !lmSt\.can;/.test(med) && /cb\.disabled = ro;/.test(med) && /clr\.disabled = ro;/.test(med) && !/const ro = dcrIsField_\(\);/.test(med));
    t('ログインしていない時はログインの画面への案内（戻り先はこの画面）を出す', /login\.html\?next=' \+ encodeURIComponent\('daycare-roster\.html'\)/.test(med));
    t('リンクは押しやすい高さ（44px）', /\.chk-login \{[^}]*min-height: 44px/.test(SRC));
    t('非表示・同姓の目印の窓は今までどおり現場の端末で止める', (SRC.match(/if \(ro\) box\.appendChild\(el\('div', 'dcr-ro', DCR_FIELD_MSG\)\);/g) || []).length === 2);
    t('記録の「誰が」を画面が名乗る道（「事務所PC」）は昼食薬の口では使わない', !/w: dcrWho_/.test(grabFn('dcrLmSend_')) && !/'w'/.test(grabFn('dcrLmRun_')));
  }

  console.log('\n' + (fail ? '✗ ' : '✓ ') + pass + ' 件合格・' + fail + ' 件不合格');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
