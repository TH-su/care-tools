/* 保存先を Supabase に切り替えた後（su-backend.json のスイッチが入った後）の経路の試験（2026-10-10 新設）。
   10/09 朝に週間計画・ワークスケジュールのスイッチが入った（e7c4ae2）。切り替え後は su-kv.js の SUKv.call が
   Supabase の関数で読み書きし、Google と同じ形の応答を返す。その「断り」を各画面が正しく受け止めるかを確かめる。
   守りたいこと:
     A su-kv.js: 未ログイン（login）・現場のアカウントの保存（forbidden）・切り替え前（shadow）・競合（conflict）・通信の失敗を
       そのまま返し、Google へは流さない（流すと、保存先が2つに割れる）。ログインの帯を出す。成功した時だけ Google へ写し返す
     B 週間計画（care-schedule.html の SYNC.push）: 断られても「同期OK」にせず、未送信の印を残す＝入力は端末に残る
       競合（conflict）はサーバーの版に自分の入力を載せ直して1回だけ送り直す（csRebaseEdits・2026-10-11 追加）
     C ワークスケジュール（work-schedule.html の pushDayNow）: 断られても未送信の印を残す。送り直すのは待てば直る断り（shadow）だけ
       （login・forbidden は 2026-10-11 から送り直しを止めて知らせる。どちらの版の画面でも見る）
     E 現場のアカウントの日データの保存（0010・2026-10-11）: 札の done・checks・comment だけを kv_put_marks へ送り、
       応答の版は「書いた版の1つ前」＝端末は次の取得でサーバーの盤面を取り込む
     D デイ利用表（daycare-roster.html の runSaver）: 断られたら切り替えを元に戻して知らせる（2026-10-10 代表者の決定）。
       偽の「保存しました」を出さない
     F 勤務表の振り分け（handlesShift / callShift・統合 0009・2026-10-16 追加）: 受け持つ形の判定・関数へ渡す引数の写し・
       応答の素通し（conflict・editlock・schedwipe）・現場の書き込みの forbidden・成功の時だけ写し返す・スイッチ切で Google へ。
       su-kv.js は変えずに、今の振る舞いを固定する
   ★画面の本物の関数を切り出して動かす。偽物にするのは、ログインの状態・データベースの応答・Google への送信だけ。
   実行: node check/unit/sukv_routed_test.js
   架空データのみ。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const clone = o => JSON.parse(JSON.stringify(o));
const tick = () => new Promise(r => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 30); i++) await tick(); }

/* 文字列・コメントの中のかっこを数えない切り出し */
function scanBlock(src, from) {
  let depth = 0, seen = false, q = null;
  for (let i = from; i < src.length; i++) {
    const c = src[i], n = src[i + 1], p = src[i - 1];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); if (e < 0) return -1; i = e; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '/' && /[=(,:!&|?{};\n]\s*$/.test(src.slice(Math.max(0, i - 20), i)) && n !== '/' && n !== '*') {
      /* 正規表現リテラル（/…/）の中のかっこを数えない */
      let j = i + 1, cls = false;
      for (; j < src.length; j++) { const d = src[j]; if (d === '\\') { j++; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; else if (d === '\n') break; }
      if (src[j] === '/') { i = j; continue; }
    }
    if (c === '{') { depth++; seen = true; }
    else if (c === '}') { depth--; if (seen && depth === 0) return i; }
  }
  return -1;
}
function grab(src, header, from) {
  const start = src.indexOf(header, from || 0);
  if (start < 0) throw new Error('見つかりません: ' + header.trim());
  const end = scanBlock(src, start);
  if (end < 0) throw new Error('終わりが見つかりません: ' + header.trim());
  return src.slice(start, end + 1);
}

/* ══ 砂場: su-kv.js（本物）＋偽のログイン・データベース ══ */
const SUKV_SRC = read('su-kv.js');
const STATUS = { SIGNED_OUT: 'signed_out', DENIED: 'denied', MFA_ENROLL: 'mfa_enroll', MFA_VERIFY: 'mfa_verify', OK: 'ok', ERROR: 'error' };
function makeKv(o) {
  o = o || {};
  const ls = new Map();
  ls.set('su_backend_flags', JSON.stringify({ supabase: o.flags || { care_schedule_v2: true, ws_weekly_master_v1: true, wsday: true, shift: false } }));
  const banners = [], rpcs = [], raws = [], timers = [];
  const db = Object.assign({ rev: 5, data: { residents: [] } }, o.db || {});
  const sb = {
    rpc(name, args) {
      rpcs.push({ name, args: clone(args) });
      if (o.rpcThrowOnce && !sb._thrown) { sb._thrown = true; return Promise.resolve({ error: { message: 'Failed to fetch' } }); }
      if (o.rpcError) return Promise.resolve({ error: o.rpcError });
      if (o.shiftRpc && /^shift_/.test(name)) return Promise.resolve(o.shiftRpc(name, args));   // F 節（勤務表）の偽のデータベース
      if (name === 'kv_get') return Promise.resolve(o.kvGetReply ? clone(o.kvGetReply) : { data: { ok: true, rev: db.rev, data: clone(db.data), updatedAt: 'x', mode: db.mode || 'live' } });
      if (name === 'kv_head') { const revs = {}; (args.p_keys || []).forEach(k => { revs[k] = db.rev; }); return Promise.resolve({ data: { revs } }); }
      if (name === 'kv_put_marks') {
        if (o.marksReply) return Promise.resolve({ data: o.marksReply });
        db.rev++; db.marks = clone(args.p_marks);   // 本物は、そろえた版が履歴にあれば古くても書く（3方向の差し込み）
        return Promise.resolve({ data: { ok: true, rev: db.rev, baseRev: db.rev - 1, marksOnly: true, applied: 1, missing: 0 } });
      }
      if (name === 'kv_put') {
        if (o.putReply) return Promise.resolve({ data: o.putReply });
        if (args.p_rev !== db.rev) return Promise.resolve({ data: { ok: false, conflict: true, rev: db.rev } });
        db.rev++; db.data = clone(args.p_data);
        return Promise.resolve({ data: { ok: true, rev: db.rev } });
      }
      return Promise.resolve({ data: null });
    }
  };
  const body = { children: [], appendChild(el) { this.children.push(el); banners.push(el); } };
  const box = {
    console, JSON, Math, Date, Number, String, Array, Object, Promise, Error,
    localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k), key: () => null, length: 0 },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ supabase: o.flags || { care_schedule_v2: true, ws_weekly_master_v1: true, wsday: true, shift: false } }) }),
    setTimeout: (f, ms) => { if (ms === 3000) return 0; timers.push(f); return timers.length; },
    clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    location: { pathname: '/care-tools/care-schedule.html' },
    document: {
      body, head: { appendChild() {} },
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {}, textContent: '' })
    }
  };
  box.window = box;
  box.SUAuth = {
    STATUS,
    check: () => o.checkHang ? new Promise(() => {}) : o.checkThrows ? Promise.reject(new Error('net')) : Promise.resolve({ status: o.status || STATUS.OK, role: o.role || 'office' }),
    client: () => sb
  };
  vm.createContext(box);
  vm.runInContext(SUKV_SRC, box, { filename: 'su-kv.js' });
  const raw = p => { raws.push(clone(p)); return Promise.resolve({ ok: true, rev: 99, revs: { other: 3 }, data: null }); };
  return { kv: box.SUKv, box, banners, rpcs, raws, timers, db, raw, ls };
}

(async () => {
  console.log('\n— A. su-kv.js が切り替え後の断りをそのまま返し、Google へ流さない —');
  {
    const put = { action: 'put', key: 'care_schedule_v2', rev: 5, data: { residents: [{ id: 'r1' }] } };
    let k = makeKv({ status: STATUS.SIGNED_OUT });
    t('週間計画のキーは SUKv が受け持つ', k.kv.handles(put) === true && k.kv.handles({ action: 'put', key: 'wsday_2026-10-10' }) === true);
    t('受け持たないキー（勤務表・ほかのアプリ）は受け持たない', k.kv.handles({ action: 'put', key: 'staff' }) === false && k.kv.handles({ action: 'put', key: 'genogram_x' }) === false);
    let r = await k.kv.call(put, k.raw);
    t('★未ログインの保存は login で断る', r && r.ok === false && r.error === 'login', r);
    t('★未ログインの時は Google へ流さない', k.raws.length === 0, k.raws);
    t('★「ログインしてください」の帯を出す（1回だけ）', k.banners.length === 1);
    await k.kv.call({ action: 'get', key: 'care_schedule_v2' }, k.raw);
    t('読み込みも login で断り、帯は増やさない', k.banners.length === 1 && k.raws.length === 0);
    for (const st of [STATUS.DENIED, STATUS.MFA_VERIFY, STATUS.MFA_ENROLL]) {
      k = makeKv({ status: st });
      r = await k.kv.call(put, k.raw);
      t('許可リスト外・2段階認証の途中（' + st + '）も login で断る', r.error === 'login' && k.raws.length === 0);
    }
    k = makeKv({ checkThrows: true });
    r = await k.kv.call(put, k.raw);
    t('★ログインの確認が通信で失敗したら「通信失敗」（Google へ流さない）', r.ok === false && r.error === '通信失敗' && k.raws.length === 0, r);

    k = makeKv({ role: 'field' });
    r = await k.kv.call(put, k.raw);
    t('★現場のアカウントの保存は forbidden で断る（データベースへ送らない）', r.error === 'forbidden' && !k.rpcs.some(x => x.name === 'kv_put') && k.raws.length === 0, r);
    r = await k.kv.call({ action: 'get', key: 'care_schedule_v2' }, k.raw);
    t('現場のアカウントでも読み込みはできる', r.ok === true && r.rev === 5);

    /* E（0010・2026-10-11）: 現場のアカウントの日データは印だけを kv_put_marks へ */
    const dput = { action: 'put', key: 'wsday_2026-10-10', rev: 5, data: { meta: { date: '2026-10-10' }, staff: [{ name: '架空 職員' }],
      tasks: [{ id: 't1', start: '09:00', contents: ['食事', '服薬'], done: true, checks: { 1: true, x: true, 3: true, 0: 'yes' } }, { id: 't2', done: false, comment: null }, { id: 't1', done: false }, { start: '10:00' }] } };
    /* サーバーの盤面＝端末と同じ盤面で、印だけ違う（kv_get で比べる） */
    const sameBoard = clone(dput.data); sameBoard.tasks[0].done = false; sameBoard.tasks[0].checks = {}; sameBoard.meta.rev = 4;
    k = makeKv({ role: 'field', db: { rev: 5, data: sameBoard } });
    r = await k.kv.call(dput, k.raw);
    const mk = (k.rpcs.filter(x => x.name === 'kv_put_marks')[0] || {}).args;
    t('★E 現場の日データの保存は kv_put_marks（kv_put は呼ばない）', !!mk && !k.rpcs.some(x => x.name === 'kv_put'), k.rpcs.map(x => x.name));
    t('★E 印だけを送る（checks は内容の文言で全部・後ろの欄は x:・id の無い札と同じ id の2枚目は送らない・comment:null は消す印）',
      !!mk && JSON.stringify(mk.p_marks) === JSON.stringify({ tasks: { t1: { done: true, checks: { 'c:食事': false, 'c:服薬': true, 'x:1': true } }, t2: { done: false, checks: {}, comment: null } } }) && mk.p_rev === 5, mk);
    t('★E そろえた版が今の版なら、書いた版をそのまま返す', r.ok === true && r.rev === 6 && k.db.rev === 6, r);
    t('E 書けたら Google への写し返しを予約する', k.timers.length === 1);
    k = makeKv({ role: 'field' });
    r = await k.kv.call(Object.assign({}, dput, { force: true }), k.raw);
    t('★E 現場の強制の保存（force）は送らずに forbidden', r.error === 'forbidden' && k.rpcs.length === 0, r);
    r = await k.kv.call(Object.assign({}, dput, { lockOverride: true }), k.raw);
    t('★E 現場の確定の解除（lockOverride）も送らずに forbidden', r.error === 'forbidden' && k.rpcs.length === 0, r);
    for (const e of ['noday', 'badmarks']) {
      k = makeKv({ role: 'field', marksReply: { ok: false, error: e, rev: 0 } });
      r = await k.kv.call(dput, k.raw);
      t('E 待っても直らない断り（' + e + '）は forbidden として返す', r.error === 'forbidden' && k.timers.length === 0, r);
    }
    k = makeKv({ role: 'field', db: { rev: 8 } });
    r = await k.kv.call(dput, k.raw);
    t('★E 他の端末が先に書いていた（送った版5・書く前の版8）なら、書けても conflict＝取り直して統合させる', r.ok === false && r.conflict === true && r.rev === 9 && k.timers.length === 1, r);
    k = makeKv({ role: 'field', db: { rev: 5, data: sameBoard }, marksReply: { ok: true, rev: 5, unchanged: true, marksOnly: true } });
    r = await k.kv.call(dput, k.raw);
    t('★E 変わらなかった・版も同じ・盤面も同じ → そのまま ok（写し返しもしない）', r.ok === true && r.rev === 5 && k.timers.length === 0, r);
    const movedBoard = clone(sameBoard); movedBoard.tasks[0].start = '11:00';   // 事務所の盤面では t1 は 11:00（現場の端末は 09:00 のまま）
    k = makeKv({ role: 'field', db: { rev: 5, data: movedBoard }, marksReply: { ok: true, rev: 5, unchanged: true, marksOnly: true } });
    r = await k.kv.call(dput, k.raw);
    t('★E 変わらなかった時は盤面が違っても今の版を返す（取り込み→送信の繰り返しを起こさない）', r.ok === true && r.rev === 5 && !k.rpcs.some(x => x.name === 'kv_get'), r);
    k = makeKv({ role: 'field', db: { rev: 5, data: movedBoard } });
    r = await k.kv.call(dput, k.raw);
    t('★E 端末の盤面がサーバーと違う（現場で札を動かした等）→ 1つ前の版を返して、次の取得でサーバーの盤面を取り込ませる', r.ok === true && r.rev === 5 && k.db.rev === 6, r);
    const stampedBoard = clone(sameBoard); stampedBoard.meta.updatedAt = '2000-01-01T00:00:00.000Z';   // 事務所が最後に送った時刻
    const stampedPut = clone(dput); stampedPut.data.meta.updatedAt = '2000-01-01T09:30:00.000Z';      // 現場の端末が印を付けた時刻
    k = makeKv({ role: 'field', db: { rev: 5, data: stampedBoard } });
    r = await k.kv.call(stampedPut, k.raw);
    t('★E 保存時刻（meta.updatedAt）だけが違う盤面は同じとみなし、書いた版をそのまま返す（印を付けるたびの取り直しをしない）', r.ok === true && r.rev === 6 && k.db.rev === 6, r);
    const lockedBoard = clone(stampedBoard); lockedBoard.meta.locked = true;
    k = makeKv({ role: 'field', db: { rev: 5, data: lockedBoard } });
    r = await k.kv.call(stampedPut, k.raw);
    t('E 保存時刻以外のメタ（確定など）が違えば今までどおり1つ前の版を返す', r.ok === true && r.rev === 5 && k.db.rev === 6, r);
    k = makeKv({ role: 'field', db: { rev: 5, data: sameBoard }, marksReply: { ok: true, rev: 6, baseRev: 5, marksOnly: true, applied: 1, missing: 2 } });
    r = await k.kv.call(dput, k.raw);
    t('★E 印を付けた札が作り直されていた（missing）→ 画面の下に知らせる（1日に1回）', r.ok === true && k.banners.length === 1);
    t('★E 知らせは「作り直された札に、もう一度付けてください」（開き直しを勧めない・本人指示 2026-10-12）', /件を保存できませんでした。作り直された札に、もう一度付けてください。'/.test(read('su-kv.js')) && !/画面を開き直して、もう一度付けてください/.test(read('su-kv.js')));
    await k.kv.call(dput, k.raw);
    t('E 同じ日の知らせは重ねない', k.banners.length === 1);
    k = makeKv({ role: 'field', marksReply: { ok: true, rev: 9, unchanged: true, marksOnly: true } });
    r = await k.kv.call(dput, k.raw);
    t('E 変わらなかったがサーバーの方が新しい → conflict（取り直させる）', r.conflict === true && r.rev === 9, r);
    k = makeKv({ role: 'field', db: { rev: 6, data: sameBoard }, marksReply: { ok: true, rev: 6, unchanged: true, marksOnly: true, applied: 0, missing: 1 } });
    r = await k.kv.call(dput, k.raw);
    t('★E 版が古く取り直しになる時は、知らせを出さない（取り込みで印を移せる・移せなかった分は画面が知らせる）', r.conflict === true && k.banners.length === 0, r);
    k = makeKv({ role: 'field', marksReply: { ok: false, conflict: true, rev: 9 } });
    r = await k.kv.call(dput, k.raw);
    t('★E そろえた版が履歴に無い conflict にも、印だけの保存の目印（marksOnly）を付ける', r.conflict === true && r.marksOnly === true, r);
    k = makeKv({ role: 'field' });
    const before = k.kv.marksOnlyFor('wsday_2026-10-10');
    await k.kv.call(dput, k.raw);
    t('★E marksOnlyFor: アカウントを確かめる前は null・現場と確かめた後は日データに真・ほかのキーに偽', before === null && k.kv.marksOnlyFor('wsday_2026-10-10') === true && k.kv.marksOnlyFor('care_schedule_v2') === false, before);
    k = makeKv({ role: 'office' });
    await k.kv.call(put, k.raw);
    t('E 事務所のアカウントでは marksOnlyFor は偽', k.kv.marksOnlyFor('wsday_2026-10-10') === false);
    k = makeKv({ role: 'field', marksReply: { ok: false, error: 'locked', rev: 3 } });
    r = await k.kv.call(dput, k.raw);
    t('E 確定した日は locked をそのまま返す', r.error === 'locked', r);

    k = makeKv({ putReply: { ok: false, error: 'shadow', rev: 0 } });
    r = await k.kv.call(put, k.raw);
    t('★切り替え前（管理者の「切り替える」がまだ）の保存は shadow をそのまま返す', r.ok === false && r.error === 'shadow', r);
    t('★shadow の時は Google へ流さず、写し返しも予約しない', k.raws.length === 0 && k.timers.length === 0);

    k = makeKv();
    r = await k.kv.call(Object.assign({}, put, { rev: 3 }), k.raw);
    t('★版が古い保存は conflict をそのまま返す（画面の競合の取り込みに乗る）', r.ok === false && r.conflict === true && r.rev === 5, r);
    t('競合の時も Google へ流さない', k.raws.length === 0);

    k = makeKv({ rpcError: { code: '42501', message: 'permission denied' } });
    r = await k.kv.call(put, k.raw);
    t('データベースの権限の断り（42501）は forbidden', r.error === 'forbidden' && k.raws.length === 0, r);
    k = makeKv({ rpcError: { message: 'something' } });
    r = await k.kv.call(put, k.raw);
    t('そのほかのデータベースの失敗は「通信失敗」（Google へ流さない）', r.error === '通信失敗' && k.raws.length === 0, r);
    k = makeKv({ rpcThrowOnce: true });
    r = await k.kv.call(put, k.raw);
    t('通信の失敗は1回だけやり直し、通れば保存できる', r.ok === true && k.rpcs.filter(x => x.name === 'kv_put').length === 2, k.rpcs.map(x => x.name));

    k = makeKv();
    r = await k.kv.call(put, k.raw);
    t('ログイン済み・事務所の保存は通る', r.ok === true && r.rev === 6 && k.db.rev === 6);
    t('保存の直後は Google へ流さない（写し返しは少し待ってから）', k.raws.length === 0 && k.timers.length === 1);
    k.timers[0](); await settle();
    t('★写し返しは、データベースの最新版を force で Google へ送る（読むだけの画面のため）',
      k.raws.length === 1 && k.raws[0].action === 'put' && k.raws[0].force === true && k.raws[0].key === 'care_schedule_v2' && Array.isArray(k.raws[0].data.residents), k.raws);
    t('★写し返しには mirror の印が付く（統合 GAS が切り替え済みの種類で印の無い書き込みを断っても、写し返しは通る・2026-10-17）',
      k.raws.length === 1 && k.raws[0].mirror === true && k.raws[0].rev === 0, k.raws);

    k = makeKv();
    r = await k.kv.call({ action: 'head', keys: ['care_schedule_v2', 'wsday_2026-10-10', 'other'] }, k.raw);
    t('版の問い合わせは、切り替えたキーをデータベース・残りを Google に聞いてまとめる',
      r.ok === true && r.revs.care_schedule_v2 === 5 && r.revs['wsday_2026-10-10'] === 5 && r.revs.other === 3 && k.raws.length === 1 && JSON.stringify(k.raws[0].keys) === '["other"]', r);
    k = makeKv({ status: STATUS.SIGNED_OUT });
    r = await k.kv.call({ action: 'head', keys: ['care_schedule_v2', 'other'] }, k.raw);
    t('★未ログインなら、まとめた答えを作らず login を返す（古い版を新しいと見せない）', r.ok === false && r.error === 'login', r);

    k = makeKv({ flags: { care_schedule_v2: false, ws_weekly_master_v1: false, wsday: false, shift: false }, status: STATUS.SIGNED_OUT });
    r = await k.kv.call(put, k.raw);
    t('（対照）スイッチが切なら今までどおり Google へ送る', k.raws.length === 1 && r.ok === true && k.banners.length === 0);
  }

  console.log('\n— B. 週間計画（SYNC.push）: 断られても入力を端末に残す —');
  {
    const CS = read('care-schedule.html');
    const method = name => { const s = CS.indexOf('\n  ' + name + '('); const s2 = CS.indexOf('\n  async ' + name + '('); const st = s2 >= 0 && (s < 0 || s2 < s) ? s2 : s; if (st < 0) throw new Error('メソッドなし ' + name); return CS.slice(st + 1, scanBlock(CS, st) + 1); };
    async function runPush(kvOpt) {
      const k = makeKv(kvOpt);
      const ls = new Map(); ls.set('ws_sync_revs', JSON.stringify({ care: 5 }));
      const logs = [], states = [];
      const box = {
        console, JSON, Math, Date, Number, String, Array, Object, Promise, Error, isFinite,
        SIM_ON: false, CS_DIRTY_KEY: 'care_schedule_dirty_v1',
        DB: { residents: [{ id: 'r1', name: '架空 一郎', events: [] }] },
        localStorage: { getItem: x => (ls.has(x) ? ls.get(x) : null), setItem: (x, v) => ls.set(x, String(v)), removeItem: x => ls.delete(x) },
        csMergeLocalBeforePush_() {}, ensureServiceDict_() {}, csFieldBaseBuild_: () => ({}), csFieldBaseSet_() {}, csNote_() {},
        SUKV: k.kv, RAW: k.raw
      };
      vm.createContext(box);
      vm.runInContext('var SYNC = {\n _dirty:false, _baseRev:null, _busy:false, _healPushing:false, _rebasing:false, _statusBefore:"同期", config:{},\n'
        + [method('push'), method('markDirty'), method('clearDirty'), method('loadCareRev'), method('friendlyErr'),
           method('isWrongEndpointErr'), method('isConfirmedEndpointFailMsg')].join(',\n')
        + ',\n saveCareRev(r){ var o=JSON.parse(localStorage.getItem("ws_sync_revs")||"{}"); o.care=r; localStorage.setItem("ws_sync_revs", JSON.stringify(o)); },'
        + '\n save(){}, log(m){ LOGS.push(m); }, updateStatusUI(s){ STATES.push(s); }, updateStatusUIFail(s){ STATES.push("fail:"+s); },'
        + '\n hasTarget(){ return true; }, async healStaleTarget(){ return false; },'
        + '\n gas(p){ return SUKV.handles(p) ? SUKV.call(p, RAW) : RAW(p); }\n};', Object.assign(box, { LOGS: logs, STATES: states }));
      const S = box.SYNC;
      S.markDirty();
      const before = JSON.stringify(box.DB);
      const ok = await S.push();
      return { ok, S, box, ls, logs, states, k, before };
    }
    for (const [label, opt] of [['未ログイン（login）', { status: STATUS.SIGNED_OUT }], ['現場のアカウント（forbidden）', { role: 'field' }], ['切り替え前（shadow）', { putReply: { ok: false, error: 'shadow', rev: 0 } }], ['通信の失敗', { rpcError: { message: 'x' } }]]) {
      const x = await runPush(opt);
      t('★' + label + ': 「同期OK」にしない', x.ok === false && x.states.indexOf('同期OK') < 0, x.states);
      t('★' + label + ': 未送信の印（端末に保存する印も）を残す', x.S._dirty === true && x.ls.get('care_schedule_dirty_v1') === '1');
      t(label + ': 画面のデータは書き換えない・Google へ流さない', JSON.stringify(x.box.DB) === x.before && x.k.raws.length === 0);
      t(label + ': 失敗を記録に出す', x.logs.some(m => /保存失敗/.test(m)), x.logs);
    }
    const ok = await runPush({});
    t('（対照）ログイン済みなら保存でき、未送信の印が降りる', ok.ok === true && ok.S._dirty === false && !ok.ls.has('care_schedule_dirty_v1') && ok.states.indexOf('同期OK') >= 0, ok.states);

    /* 競合（2026-10-11 追加）: 版が古い保存は conflict → サーバーの版を取り直し、本物の csRebaseEdits で自分の入力を載せ直して1回だけ送り直す。
       偽物にするのは pull（get でデータベースの版を読み、DB と版を差し替え、本物と同じく固定した版 _baseRev とメモリの未送信の印を戻す）と画面の描き直しだけ */
    const SERVER_DB = { residents: [{ id: 'r1', name: '架空 一郎', events: [{ id: 'e_other', dayOfWeek: 2, startTime: '10:00' }] }] };
    const MINE_DB = { residents: [{ id: 'r1', name: '架空 一郎', events: [{ id: 'e_mine', dayOfWeek: 1, startTime: '09:00' }] }] };
    async function runConflict(kvOpt) {
      const k = makeKv(Object.assign({ db: { rev: 6, data: clone(SERVER_DB) } }, kvOpt));
      const ls = new Map(); ls.set('ws_sync_revs', JSON.stringify({ care: 5 }));
      const logs = [], states = [], sent = [];
      const box = {
        console, JSON, Math, Date, Number, String, Array, Object, Promise, Error, isFinite,
        SIM_ON: false, CS_DIRTY_KEY: 'care_schedule_dirty_v1', csFieldsKept_: 0, csFieldChanges_: [],
        DB: clone(MINE_DB),
        localStorage: { getItem: x => (ls.has(x) ? ls.get(x) : null), setItem: (x, v) => ls.set(x, String(v)), removeItem: x => ls.delete(x) },
        csMergeLocalBeforePush_() {}, ensureServiceDict_() {}, csFieldBaseBuild_: () => ({}), csFieldBaseSet_() {}, csNote_() {},
        csApplyDeviceSelection_() {}, csFieldChangeText_: () => '', saveLocalOnly() {}, recalcAllEventUnits() {}, renderAll() {}, csRenderOrDefer_() {}, alert() {},
        SUKV: k.kv, RAW: k.raw, SENT: sent
      };
      vm.createContext(box);
      vm.runInContext(grab(CS, 'function csRebaseEdits('), box, { filename: 'care-schedule(csRebaseEdits)' });
      vm.runInContext('var SYNC = {\n _dirty:false, _baseRev:null, _busy:false, _healPushing:false, _rebasing:false, _statusBefore:"同期", config:{},\n'
        + [method('push'), method('markDirty'), method('clearDirty'), method('loadCareRev'), method('friendlyErr'),
           method('isWrongEndpointErr'), method('isConfirmedEndpointFailMsg')].join(',\n')
        + ',\n saveCareRev(r){ var o=JSON.parse(localStorage.getItem("ws_sync_revs")||"{}"); o.care=r; localStorage.setItem("ws_sync_revs", JSON.stringify(o)); },'
        + '\n save(){}, log(m){ LOGS.push(m); }, updateStatusUI(s){ STATES.push(s); }, updateStatusUIFail(s){ STATES.push("fail:"+s); },'
        + '\n hasTarget(){ return true; }, async healStaleTarget(){ return false; },'
        + '\n async pull(){ var j = await this.gas({ action: "get", key: "care_schedule_v2" }); if (j && j.ok) { DB = j.data; this.saveCareRev(j.rev); this._dirty = false; this._baseRev = null; } },'
        + '\n gas(p){ if (p.action === "put") SENT.push(JSON.parse(JSON.stringify(p))); return SUKV.handles(p) ? SUKV.call(p, RAW) : RAW(p); }\n};', Object.assign(box, { LOGS: logs, STATES: states }));
      const S = box.SYNC;
      S.markDirty();
      const ok = await S.push();
      return { ok, S, box, ls, logs, states, sent, k };
    }
    const evIds = d => ((d && d.residents && d.residents[0] && d.residents[0].events) || []).map(e => e.id).sort().join(',');
    {
      const x = await runConflict({});
      t('★競合（conflict）: 取り直したサーバーの版に、自分の入力を載せ直して送り直す（データベースに両方が残る）', evIds(x.k.db.data) === 'e_mine,e_other', x.k.db.data);
      t('★競合: 画面のデータも自分の入力を残したまま（巻き戻らない）', evIds(x.box.DB) === 'e_mine,e_other', x.box.DB);
      t('競合: 送り直しは取り直した版（6）で送る・送るのは2回だけ', x.sent.length === 2 && x.sent[0].rev === 5 && x.sent[1].rev === 6, x.sent.map(p => p.rev));
      t('競合: 送り直しが通れば未送信の印が降り、「同期OK」になる', x.S._dirty === false && !x.ls.has('care_schedule_dirty_v1') && x.states.indexOf('競合') >= 0 && x.states.indexOf('同期OK') >= 0, x.states);
      t('競合: Google へ流さない', x.k.raws.length === 0);
    }
    {
      /* 送り直しも競合（別の端末が続けて保存した）＝2回目は送らず、入力を端末に残して未送信のまま待つ */
      const x = await runConflict({ putReply: { ok: false, conflict: true, rev: 6 } });
      t('★2回続けて競合: 送り直しは1回だけ（何度も送らない）', x.sent.length === 2, x.sent.length);
      t('★2回続けて競合: 自分の入力を画面に残す（巻き戻らない）', evIds(x.box.DB) === 'e_mine,e_other', x.box.DB);
      t('★2回続けて競合: 未送信の印（端末に保存する印も）を残し、「同期OK」にしない', x.S._dirty === true && x.ls.get('care_schedule_dirty_v1') === '1' && x.states.indexOf('同期OK') < 0, x.states);
      t('2回続けて競合: Google へ流さない', x.k.raws.length === 0);
    }
  }

  console.log('\n— C. ワークスケジュール（pushDayNow）: 断られても未送信の印を残し、送り直す —');
  {
    const WS = read('work-schedule.html');
    const FN = grab(WS, 'function pushDayNow(');
    async function runDay(kvOpt) {
      const k = makeKv(kvOpt);
      const calls = [];
      const rec = name => function () { calls.push(name); };
      const day = { meta: { date: '2026-10-10', rev: 5 }, staff: [{ name: '架空 職員' }],
                    tasks: [{ id: 't1', staffId: 's1', start: '09:00', contents: ['食事'], done: true, checks: { 0: true }, comment: { text: '済', size: '中', bold: false, pinned: false, dx: null, dy: null, w: null, h: null } }] };
      const box = {
        console, JSON, Math, Date, Number, String, Array, Object, Promise, Error,
        syncOn: () => true, dayPushBusy_: false, dayPushAgain_: false, lastPushed: {}, unlockForceDates_: {}, conflictN_: {},
        store: { get: () => day, dispatch: rec('dispatch') }, daySig: () => 'SIG', dayKey: d => 'wsday_' + d,
        isRefetchHeld_: () => false, staffWipeBlocked_: () => false,
        notePush_: function (d, kind) { calls.push('notePush:' + kind); }, markDayDirty_: rec('markDayDirty'), clearDayDirty_: rec('clearDayDirty'),
        clearSeeded_: rec('clearSeeded'),   /* 仮の盤面の印を消す（work-schedule 2026-10-13〜）。呼ばれたことだけ控える */
        updateSyncBadge_() {}, saveBase_: rec('saveBase'), setSyncState: s => calls.push('state:' + s), pad2: n => ('0' + n).slice(-2),
        noteSyncSuccess_: rec('syncSuccess'), showOfflineIfPersistent_: rec('offline'), scheduleRetry_: rec('retry'),
        failReason_: e => String(e || ''), verifyPutLanded_: rec('verify'), friendlyErr: e => String(e || ''),
        handleLockedReject_: rec('locked'), handleDayConflict_: rec('conflict'), schedulePushDay: rec('again'), $: () => ({}),
        isAuthBlockErr_: (function () {   /* 新しい版の画面は本物の判定を使う（同じ式の偽物にしない） */
          const m = WS.match(/function isAuthBlockErr_\(e\) \{[^}]*\}/);
          return m ? new Function('return ' + m[0])() : (e => e === 'login' || e === 'forbidden');
        })(),
        noteAuthBlock_: e => calls.push('authBlock:' + e),
        authBlockText_: e => String(e),
        gas: (p, cb) => { (k.kv.handles(p) ? k.kv.call(p, k.raw) : k.raw(p)).then(cb); }
      };
      vm.createContext(box);
      vm.runInContext(FN, box, { filename: 'work-schedule(pushDayNow)' });
      box.pushDayNow(false);
      await settle();
      return { calls, k };
    }
    const AUTH_BLOCK = /isAuthBlockErr_\(j\.error\)/.test(FN);   // 2026-10-11 の版（login・forbidden で送り直しを止める）か
    for (const [label, opt, err] of [['未ログイン（login）', { status: STATUS.SIGNED_OUT }, 'login'], ['現場のアカウントで書けない日（forbidden）', { role: 'field', marksReply: { ok: false, error: 'noday', rev: 0 } }, 'forbidden'], ['切り替え前（shadow）', { putReply: { ok: false, error: 'shadow', rev: 0 } }, '']]) {
      const x = await runDay(opt);
      t('★' + label + ': 未送信の印を付け、降ろさない', x.calls.indexOf('markDayDirty') >= 0 && x.calls.indexOf('clearDayDirty') < 0, x.calls);
      if (AUTH_BLOCK && err) {
        t('★' + label + ': 送り直しを止め、オフラインにせず知らせる（2026-10-11 の版）', x.calls.indexOf('retry') < 0 && x.calls.indexOf('offline') < 0 && x.calls.indexOf('authBlock:' + err) >= 0, x.calls);
        /* 止めた後に必ず送り直す道（止めを外すと recoverNow_ が未送信の日を送る）が画面にあること */
        const cab = (WS.match(/function clearAuthBlock_\(retryNow\) \{[\s\S]*?\n  \}/) || [''])[0];
        t('★' + label + ': 止めを外すと未送信の日を送り直す（clearAuthBlock_ → recoverNow_）・ログインの控えの変化・設定の保存・同期の表示を押した時に外す',
          /if \(retryNow\) \{ try \{ recoverNow_\(\); \}/.test(cab) && /AUTH_SESSION_RE\.test\(ev\.key\)\) \{ try \{ clearAuthBlock_\(true\);/.test(WS)
          && /if \(clearAuthBlock_\(true\)\) \{ toast\('もう一度送ってみます'\); return; \}/.test(WS), cab.slice(0, 80));
      } else {
        t('★' + label + ': 時間をおいて送り直す（オフライン表示）', x.calls.indexOf('retry') >= 0 && x.calls.indexOf('offline') >= 0, x.calls);
      }
      t(label + ': 送った盤面を「確定した土台」にしない・「✓同期」にしない', x.calls.indexOf('saveBase') < 0 && !x.calls.some(c => /^state:✓同期/.test(c)));
      t(label + ': Google へ流さない', x.k.raws.length === 0);
    }
    const c = await runDay({ db: { rev: 7 } });
    t('★版が古い時は競合の取り込み（3方向のマージ）へ進む', c.calls.indexOf('conflict') >= 0 && c.calls.indexOf('clearDayDirty') < 0, c.calls);
    const fm = await runDay({ role: 'field' });
    const sent = fm.k.rpcs.filter(r => r.name === 'kv_put_marks')[0];
    t('★E 現場のアカウントの日データの保存は kv_put_marks へ（kv_put は呼ばない・Google へ流さない）', !!sent && !fm.k.rpcs.some(r => r.name === 'kv_put') && fm.k.raws.length === 0, fm.k.rpcs);
    t('★E 送るのは札の done・checks・comment だけ（担当・時刻・職員・メタは送らない）',
      !!sent && JSON.stringify(sent.args.p_marks) === JSON.stringify({ tasks: { t1: { done: true, checks: { 'c:食事': true }, comment: { text: '済', size: '中', bold: false, pinned: false, dx: null, dy: null, w: null, h: null } } } }), sent && sent.args);
    t('★E 書けたら未送信の印を降ろし、土台を確定する（版は書いた版）',
      fm.calls.indexOf('clearDayDirty') >= 0 && fm.calls.indexOf('saveBase') >= 0 && fm.k.db.rev === 6, fm.calls);
    const ok = await runDay({});
    t('（対照）ログイン済みなら保存でき、未送信の印が降り、土台を確定する', ok.calls.indexOf('clearDayDirty') >= 0 && ok.calls.indexOf('saveBase') >= 0 && ok.calls.some(x => /^state:✓同期/.test(x)), ok.calls);
  }

  console.log('\n— D. デイ利用表（runSaver）: 断られたら元に戻して知らせる・偽の保存OKを出さない —');
  {
    const DCR = read('daycare-roster.html');
    const dFn = name => grab(DCR, '\n' + (DCR.indexOf('\nasync function ' + name + '(') >= 0 ? 'async ' : '') + 'function ' + name + '(').trim();
    const dDecl = name => { const m = new RegExp('^(?:var|const|let)\\s+' + name + '\\s*=\\s*(.+)$', 'm').exec(DCR); if (!m) throw new Error('宣言なし ' + name); return 'var ' + name + ' = ' + m[1].replace(/\s*\/\/.*$/, ''); };
    async function runDcr(kvOpt) {
      const k = makeKv(Object.assign({ db: { rev: 5, data: { residents: [{ id: 'r1', masterId: 101, name: '架空 一郎', lunchMed: false, events: [] }] } } }, kvOpt));
      const toasts = [];
      const box = {
        JSON, Math, Date, Number, String, Array, Object, Map, Promise, Error, console,
        setTimeout: (f) => { f(); return 1; }, clearTimeout() {},
        localStorage: { getItem: () => null, setItem() {} },
        toast(m, ng) { toasts.push({ m, ng: !!ng }); }, renderAll() {}, setSyncState() {}, scheduleSaverRetry_() {},
        syncTarget() { return { endpoint: 'x', token: '' }; },
        gasCall: q => (k.kv.handles(q) ? k.kv.call(q, k.raw) : k.raw(q))
      };
      vm.createContext(box);
      vm.runInContext([
        "var LS_KEY = 'care_schedule_v2';", 'var busy = false;', 'var DB = null;',
        'var careRev = 0, saveDirty = false, saverRunning = false, flagSeq = 0, saverRetry_ = null;',
        'var pendingFlags = new Map();',
        'var dcrLmPending_ = new Map();',   /* 昼食薬を共通 DB の口で送る途中の分（2026-12-05）。この試験では空 */
        dDecl('DCR_DEVICE_KEY'), dDecl('DCR_FIELD_MSG'), dDecl('DCR_LOG_MAX'), dDecl('DCR_LOG_FIELDS'),
        'var dcrLogSeq_ = 0, dcrWhoAcct_ = "";',
        'var DCR_LIVE = false;',   /* 接続先の無い端末でログインだけで使えるか（2026-11-08）。この試験は接続先のある端末 */
        ...(DCR.indexOf('\nfunction dcrOn_(') >= 0 ? [dFn('dcrOn_')] : []),
        ...['suNormName_', 'findServerResident_', 'pendingKey_', 'dcrIsField_', 'dcrWho_', 'dcrStamp_', 'dcrMakeLog_',
            'dcrAddLog_', 'dcrRemoveLogs_', 'applyPendingFlag_', 'dcrLmRestore_', 'dcrLmApplyPending_', 'dcrLmStripPending_', 'getRemoteWithRev', 'queueFlags', 'runSaver', 'writeResidentFlag', 'writeLunchMed']
            .concat(DCR.indexOf('\nfunction dcrSaveErrText_(') >= 0 ? ['dcrSaveErrText_'] : []).concat(DCR.indexOf('\nfunction dcrSaveErrWords_(') >= 0 ? ['dcrSaveErrWords_'] : []).map(dFn)   /* 断りの言い換え（2026-10-12〜） */
      ].join('\n'), box, { filename: 'daycare-roster(切り出し)' });
      box.DB = clone(k.db.data); box.careRev = 5;
      /* 2026-12-05: 昼食薬の画面の入口（writeLunchMed）は、切り替えた後は共通 DB の口 kv_put_lunchmed へ送る（試験は daycare_lunchmed_test.js）。
         ここは塊の保存（queueFlags → runSaver）の断りの扱いを確かめるので、塊の保存の入口から昼食薬を送る */
      box.writeResidentFlag([{ rid: 'r1', masterId: 101, name: '架空 一郎' }], 'lunchMed', true, '昼食薬');
      for (let i = 0; i < 200 && (box.saverRunning || box.pendingFlags.size); i++) await tick();
      return { box, toasts, k };
    }
    for (const [label, opt] of [['未ログイン（login）', { status: STATUS.SIGNED_OUT }], ['現場のアカウント（forbidden）', { role: 'field' }], ['切り替え前（shadow）', { putReply: { ok: false, error: 'shadow', rev: 0 } }]]) {
      const x = await runDcr(opt);
      t('★' + label + ': 偽の「保存しました」を出さない', !x.toasts.some(o => /保存しました/.test(o.m)), x.toasts);
      t('★' + label + ': 「変更を取り消しました」と知らせ、昼食薬を元に戻す', x.toasts.some(o => /取り消しました/.test(o.m) && o.ng) && x.box.DB.residents[0].lunchMed === false, x.toasts);
      t(label + ': 未確定の変更は残さない（画面とサーバーが食い違わない）・Google へ流さない', x.box.pendingFlags.size === 0 && x.k.raws.length === 0 && x.k.db.data.residents[0].lunchMed === false);
    }
    /* 2026-10-12: 断りのコード（login 等）をそのまま出さず、職員に分かる文にする（本人指示）。言い換えの無い古い画面では飛ばす */
    if (DCR.indexOf('\nfunction dcrSaveErrText_(') >= 0) {
      const lg = await runDcr({ status: STATUS.SIGNED_OUT });
      t('★未ログイン: 「Google のログインが切れています。ログインしてから、もう一度押してください」と知らせる（「login」をそのまま出さない）',
        lg.toasts.some(o => o.ng && /Google のログインが切れています。ログインしてから、もう一度押してください。変更を取り消しました/.test(o.m) && !/login/.test(o.m)), lg.toasts);
      const fb = await runDcr({ role: 'field' });
      t('現場のアカウント: 事務所の端末・アカウントで操作するよう知らせる（「forbidden」を出さない）', fb.toasts.some(o => o.ng && /事務所の端末・事務所のアカウントで操作してください/.test(o.m) && !/forbidden/.test(o.m)), fb.toasts);
      const sh = await runDcr({ putReply: { ok: false, error: 'shadow', rev: 0 } });
      t('切り替え前: 切り替えが終わっていないと知らせる（「shadow」を出さない）', sh.toasts.some(o => o.ng && /保存先の切り替えがまだ終わっていません/.test(o.m) && !/shadow/.test(o.m)), sh.toasts);
      const nt = await runDcr({ rpcError: { message: 'x' } });
      t('知らない理由は今までどおり括弧で添える（何が起きたかを消さない）', nt.toasts.some(o => o.ng && /を保存できませんでした（[^）]+）。変更を取り消しました/.test(o.m)), nt.toasts);
    }
    const ok = await runDcr({});
    t('（対照）ログイン済みなら保存でき、サーバーの昼食薬が変わる', ok.k.db.data.residents[0].lunchMed === true && ok.toasts.some(o => /保存しました/.test(o.m)), ok.toasts);
  }

  console.log('\n— E. 現場への案内 —');
  {
    const idx = read('index.html'), help = read('help.html');
    t('メニューのログインの表記から「試験中」を外した（10/09 から事務所PCの保存に必須）', /<a href="login\.html">ログイン（Google）<\/a>/.test(idx) && !/ログイン（Google・試験中）/.test(idx));
    t('ヘルプに「ログインが必要です」の帯が出た時の節がある（帯のボタンの文言と同じ「ログインする」）', /id="h-login"/.test(help) && /<span class="key">ログインする<\/span>/.test(help) && /ログインする/.test(SUKV_SRC));
  }

  console.log('\n— F. 勤務表の振り分け（handlesShift / callShift）: 今の振る舞いを固定する —');
  {
    const ON = { care_schedule_v2: true, ws_weekly_master_v1: true, wsday: true, shift: true };
    const OFF = { care_schedule_v2: true, ws_weekly_master_v1: true, wsday: true, shift: false };
    /* 偽のデータベース（勤務表の関数）。reply があればそれを返し、無ければ ok と版を返す */
    const shiftDb = (reply) => (name, args) => {
      if (reply && reply[name] !== undefined) return reply[name];
      if (name === 'shift_pull') { const e = {}; (args.p_keys || ['staff']).forEach(k => { e[k] = { key: k, rev: 4, data: { v: 'db:' + k }, updatedAt: 'x' }; }); return { data: { ok: true, entries: e } }; }
      if (name === 'shift_status') { const r = {}; (args.p_keys || []).forEach(k => { r[k] = 4; }); return { data: { ok: true, revs: r, lock: null } }; }
      if (name === 'shift_push') return { data: { ok: true, rev: 5 } };
      return { data: { ok: true } };
    };
    let k = makeKv({ flags: ON, shiftRpc: shiftDb() });
    const hs = k.kv.handlesShift;

    /* F-1 受け持つ形の判定 */
    t('F push は勤務表のキーだけ受け持つ（staff・sched:YM:plan・案・req:・drafts:）',
      ['staff', 'symbols', 'settings', 'freee', 'sched:2026-10:plan', 'sched:2026-10:draft:dabc123', 'req:2026-10', 'drafts:2026-10'].every(x => hs({ action: 'push', key: x }) === true));
    t('F push は勤務表以外のキー（週間計画・日ごと・他のアプリ・形の違う月）を受け持たない',
      ['care_schedule_v2', 'wsday_2026-10-10', 'genogram_x', 'sched:2026-1:plan', 'staff; drop', '_shift_editlock', ''].every(x => hs({ action: 'push', key: x }) === false));
    t('F head は全部が勤務表のキーの時だけ受け持つ（混ざる・空・keys 無しは受け持たない）',
      hs({ action: 'head', keys: ['staff', 'req:2026-10'] }) === true && hs({ action: 'head', keys: ['staff', 'care_schedule_v2'] }) === false &&
      hs({ action: 'head', keys: [] }) === false && hs({ action: 'head' }) === false);
    t('F pull は keys が無い・空・全部勤務表の時だけ受け持つ（混ざれば受け持たない）',
      hs({ action: 'pull' }) === true && hs({ action: 'pull', keys: [] }) === true && hs({ action: 'pull', keys: ['staff', 'drafts:2026-10'] }) === true &&
      hs({ action: 'pull', keys: ['staff', 'wsday_2026-10-10'] }) === false);
    t('F 編集権・版の確かめ（lockStatus / lockAcquire / lockRenew / lockRelease / shiftStatus）は常に受け持つ',
      ['lockStatus', 'lockAcquire', 'lockRenew', 'lockRelease', 'shiftStatus'].every(a => hs({ action: a }) === true && hs({ action: a, key: 'genogram_x', keys: ['x'] }) === true));
    t('F 知らない動作（get・put・list）・空の通信は受け持たない',
      hs({ action: 'get', key: 'staff' }) === false && hs({ action: 'put', key: 'staff' }) === false && hs({ action: 'list' }) === false && hs(null) === false && hs(undefined) === false);
    t('F 週間計画の入口（handles）は勤務表のキーを受け持たない（入口が混ざらない）',
      k.kv.handles({ action: 'put', key: 'sched:2026-10:plan' }) === false && k.kv.handles({ action: 'head', keys: ['staff', 'req:2026-10'] }) === false);

    /* F-2 関数へ渡す引数の写し */
    const lastArgs = (kk, name) => ((kk.rpcs.filter(x => x.name === name).pop()) || {}).args;
    const push = (o) => Object.assign({ action: 'push', key: 'sched:2026-10:plan', baseRev: 3, data: { cells: {} } }, o || {});
    k = makeKv({ flags: ON, shiftRpc: shiftDb() });
    await k.kv.callShift(push({ editToken: 'tok-1' }), k.raw);
    let a = lastArgs(k, 'shift_push');
    t('F push は shift_push へ キー・版・中身・券をそのまま渡す（force 等は既定で偽）',
      !!a && a.p_key === 'sched:2026-10:plan' && a.p_base_rev === 3 && JSON.stringify(a.p_data) === '{"cells":{}}' && a.p_edit_token === 'tok-1' &&
      a.p_force === false && a.p_defaults_init === false && a.p_restore_backup === false, a);
    const baseOf = async (v) => { const kk = makeKv({ flags: ON, shiftRpc: shiftDb() }); await kk.kv.callShift(push({ baseRev: v }), kk.raw); return lastArgs(kk, 'shift_push').p_base_rev; };
    const bases = [await baseOf('3'), await baseOf(NaN), await baseOf(Infinity), await baseOf(null), await baseOf(undefined), await baseOf(0), await baseOf(7)];
    t('★F 版（baseRev）が数でない値（文字の "3"・NaN・Infinity・null・無し）は 0 として渡す', JSON.stringify(bases) === '[0,0,0,0,0,0,7]', bases);
    const tokOf = async (v) => { const kk = makeKv({ flags: ON, shiftRpc: shiftDb() }); await kk.kv.callShift(push({ editToken: v }), kk.raw); return lastArgs(kk, 'shift_push').p_edit_token; };
    const toks = [await tokOf(12345), await tokOf(''), await tokOf(undefined), await tokOf(null), await tokOf('abc')];
    t('★F 券（editToken）は文字にして渡す・空や無しは null', JSON.stringify(toks) === '["12345",null,null,null,"abc"]', toks);
    k = makeKv({ flags: ON, shiftRpc: shiftDb() });
    await k.kv.callShift(push({ force: true, defaultsInit: true, restoreFromBackup: true }), k.raw);
    a = lastArgs(k, 'shift_push');
    t('F force・defaultsInit（既定値の初期化）・restoreFromBackup（端末の退避からの戻し）は真の時だけ真で渡す',
      a.p_force === true && a.p_defaults_init === true && a.p_restore_backup === true, a);
    k = makeKv({ flags: ON, shiftRpc: shiftDb() });
    await k.kv.callShift(push({ force: 'true', defaultsInit: 1, restoreFromBackup: 'yes', data: undefined }), k.raw);
    a = lastArgs(k, 'shift_push');
    t('★F 真でない値（文字の "true"・1・"yes"）は偽で渡す・中身が無ければ null（データベースが nodata で断る）',
      a.p_force === false && a.p_defaults_init === false && a.p_restore_backup === false && a.p_data === null, a);
    k = makeKv({ flags: ON, shiftRpc: shiftDb() });
    await k.kv.callShift({ action: 'lockAcquire', deviceId: 'D'.repeat(80), name: 'N'.repeat(50), takeover: 'yes' }, k.raw);
    a = lastArgs(k, 'shift_lock_acquire');
    t('F 編集権の取得は 端末ID 64字・名前 40字に切り、横取りは真の時だけ', a.p_device.length === 64 && a.p_name.length === 40 && a.p_takeover === false, a);
    await k.kv.callShift({ action: 'lockRenew', deviceId: 'dev', editToken: 999 }, k.raw);
    a = lastArgs(k, 'shift_lock_renew');
    t('F 編集権の延長は 端末ID と券を文字で渡す', a.p_device === 'dev' && a.p_token === '999', a);
    await k.kv.callShift({ action: 'pull' }, k.raw);
    await k.kv.callShift({ action: 'pull', keys: [] }, k.raw);
    const pulls = k.rpcs.filter(x => x.name === 'shift_pull').map(x => x.args.p_keys);
    t('F pull は keys が無い・空なら全部（p_keys: null）', pulls.length === 2 && pulls[0] === null && pulls[1] === null, pulls);
    let r = await k.kv.callShift({ action: 'head', keys: ['staff', 'req:2026-10'] }, k.raw);
    t('F head は shift_status に聞き、{ok, revs} だけを返す（編集権の情報は混ぜない）',
      JSON.stringify(lastArgs(k, 'shift_status').p_keys) === '["staff","req:2026-10"]' && r.ok === true && r.revs.staff === 4 && !('lock' in r), r);
    r = await k.kv.callShift({ action: 'shiftStatus', keys: ['staff'] }, k.raw);
    t('F shiftStatus は shift_status の応答をそのまま返す（編集権の情報つき）', r.ok === true && 'lock' in r, r);
    t('F 勤務表の通信は Google へ流さない（スイッチ入り）', k.raws.length === 0, k.raws);

    /* F-3 応答の素通し・写し返しの予約 */
    const replies = [
      ['conflict', { conflict: true, serverRev: 9 }],
      ['editlock', { ok: false, error: 'editlock', name: '架空 職員', expiresAt: 1 }],
      ['editlock-required', { ok: false, error: 'editlock-required' }],
      ['schedwipe', { ok: false, error: 'schedwipe', was: 40, now: 3, serverRev: 9 }],
      ['shadow', { ok: false, error: 'shadow', serverRev: 2 }]
    ];
    for (const [nm, rep] of replies) {
      k = makeKv({ flags: ON, shiftRpc: shiftDb({ shift_push: { data: rep } }) });
      r = await k.kv.callShift(push(), k.raw);
      t('★F ' + nm + ' はそのまま返し、写し返しを予約しない・Google へ流さない',
        JSON.stringify(r) === JSON.stringify(rep) && k.timers.length === 0 && k.raws.length === 0, { r, timers: k.timers.length });
    }
    k = makeKv({ flags: ON, shiftRpc: shiftDb({ shift_push: { error: { code: '42501', message: 'not allowed' } } }) });
    r = await k.kv.callShift(push(), k.raw);
    t('F データベースの権限の断り（42501）は forbidden', r.ok === false && r.error === 'forbidden' && k.timers.length === 0, r);
    k = makeKv({ flags: ON, shiftRpc: shiftDb({ shift_push: { data: null } }) });
    r = await k.kv.callShift(push(), k.raw);
    t('F 応答が空なら「通信失敗」', r.ok === false && r.error === '通信失敗' && k.timers.length === 0, r);

    for (const role of ['field', 'viewer']) {
      k = makeKv({ flags: ON, role, shiftRpc: shiftDb() });
      r = await k.kv.callShift(push(), k.raw);
      const r2 = await k.kv.callShift({ action: 'lockAcquire', deviceId: 'd', name: 'n' }, k.raw);
      const r3 = await k.kv.callShift({ action: 'lockRenew', deviceId: 'd', editToken: 't' }, k.raw);
      const r4 = await k.kv.callShift({ action: 'lockRelease', deviceId: 'd', editToken: 't' }, k.raw);
      t('★F 書き手でない（' + role + '）の push・編集権の取得/延長/返却は forbidden（データベースへ送らない）',
        [r, r2, r3, r4].every(x => x.ok === false && x.error === 'forbidden') && !k.rpcs.some(x => /^shift_(push|lock_acquire|lock_renew|lock_release)$/.test(x.name)) && k.timers.length === 0,
        { r, rpcs: k.rpcs.map(x => x.name) });
      r = await k.kv.callShift({ action: 'pull', keys: ['staff'] }, k.raw);
      t('F 書き手でない（' + role + '）でも読む（pull）はデータベースへ聞く', r.ok === true && k.rpcs.some(x => x.name === 'shift_pull'), r);
    }
    /* 2026-10-17（改善プロンプト第2弾の8・代表者の決定）: 勤務表の Google への写し返しを外した（Google は厳格モードで断っていた）。
       意図的な期待値の更新: 写し返しを予約しない・Google へ送らない・写し返しのための shift_pull もしない */
    for (const role of ['office', 'admin']) {
      k = makeKv({ flags: ON, role, shiftRpc: shiftDb() });
      r = await k.kv.callShift(push(), k.raw);
      t('F ' + role + ' の push は通り、Google への写し返しは予約しない（2026-10-17 に外した）', r.ok === true && r.rev === 5 && k.timers.length === 0 && k.raws.length === 0, r);
      t('F ' + role + ' の push の後に写し返しのための読み出し（shift_pull）をしない', !k.rpcs.some(x => x.name === 'shift_pull'), k.rpcs.map(x => x.name));
    }
    t('F 写し返しの関数そのものが無い（scheduleShiftMirror）', !/scheduleShiftMirror\(/.test(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'su-kv.js'), 'utf8').replace(/\/\/[^\n]*/g, '')));

    k = makeKv({ flags: ON, status: STATUS.SIGNED_OUT, shiftRpc: shiftDb() });
    r = await k.kv.callShift(push(), k.raw);
    t('F 未ログインは login で断り、帯を出し、Google へ流さない', r.error === 'login' && k.banners.length === 1 && k.raws.length === 0 && k.rpcs.length === 0, r);
    k = makeKv({ flags: ON, checkThrows: true, shiftRpc: shiftDb() });
    r = await k.kv.callShift(push(), k.raw);
    t('F ログインの確認が通信で失敗したら「通信失敗」（Google へ流さない）', r.error === '通信失敗' && k.raws.length === 0, r);

    /* F-4 スイッチ切 */
    k = makeKv({ flags: OFF, status: STATUS.SIGNED_OUT, shiftRpc: shiftDb() });
    const p0 = push({ editToken: 'tok-1' });
    r = await k.kv.callShift(p0, k.raw);
    const r5 = await k.kv.callShift({ action: 'lockAcquire', deviceId: 'd', name: 'n' }, k.raw);
    t('★F スイッチ（shift）が切なら、受け取った通信をそのまま Google（rawGas）へ流す（データベース・ログインに触れない）',
      k.raws.length === 2 && JSON.stringify(k.raws[0]) === JSON.stringify(p0) && k.raws[1].action === 'lockAcquire' && k.rpcs.length === 0 && k.banners.length === 0 && r.ok === true && r5.ok === true,
      { raws: k.raws, rpcs: k.rpcs });

    /* F-5 通信の失敗の時の送り直し（2026-12-03 に本番の関数で確かめた今の振る舞いを固定する・仮置き）。
       編集権の取得は同じ端末の2回目に新しい券を出す・延長と返却は2回目も害が無い＝1回だけ送り直す。
       保存は二重に書かない＝届いていれば同じ版の2回目は conflict で、勤務表アプリの競合の道に乗る */
    for (const [label, p, fn] of [
      ['push', push(), 'shift_push'],
      ['lockAcquire', { action: 'lockAcquire', deviceId: 'd', name: 'n' }, 'shift_lock_acquire'],
      ['lockRenew', { action: 'lockRenew', deviceId: 'd', editToken: 'tok-1' }, 'shift_lock_renew'],
      ['lockRelease', { action: 'lockRelease', deviceId: 'd', editToken: 'tok-1' }, 'shift_lock_release'],
      ['pull', { action: 'pull' }, 'shift_pull']
    ]) {
      k = makeKv({ flags: ON, rpcThrowOnce: true, shiftRpc: shiftDb() });
      r = await k.kv.callShift(p, k.raw);
      t('F 通信の失敗（届かなかった）の時、' + label + '（' + fn + '）は1回だけ送り直し、通れば答える',
        r.ok === true && k.rpcs.filter(x => x.name === fn).length === 2 && k.raws.length === 0, { r, rpcs: k.rpcs.map(x => x.name) });
    }
    /* 届いたのに応答だけ切れた保存: データベースは1回だけ書き、2回目は同じ版の conflict。su-kv はそれをそのまま返す */
    {
      const store = { rev: 3, writes: 0 }; let first = true;
      const kk = makeKv({ flags: ON, role: 'office', shiftRpc: (name, args) => {
        if (name !== 'shift_push') return shiftDb()(name, args);
        if (args.p_base_rev !== store.rev) return { data: { ok: false, conflict: true, serverRev: store.rev } };
        store.rev++; store.writes++;
        if (first) { first = false; return { error: { message: 'Load failed' } }; }
        return { data: { ok: true, rev: store.rev } };
      } });
      const rr = await kk.kv.callShift(push({ baseRev: 3 }), kk.raw);
      t('★F 届いたのに応答だけ切れた保存は二重に書かず（書いたのは1回）、2回目の conflict をそのまま返す',
        store.writes === 1 && rr.ok === false && rr.conflict === true && rr.serverRev === 4 && kk.raws.length === 0, { rr, store });
    }
  }

  console.log('\n— L. 接続先の無い端末でもログインだけで使えるか（SUKv.liveReady・週間計画の起動の確かめ・2026-11-08 代表者の決定）—');
  {
    const SESSION = 'sb-jhbernqawjrzqwrmqrih-auth-token';
    const KEY = 'care_schedule_v2';
    async function lr(opt) {
      const k = makeKv(opt);
      if (!opt.noSession) k.ls.set(SESSION, '{"x":1}');
      if (opt.deviceField) k.ls.set('su_device_role', 'field');
      const roles = 'roles' in opt ? opt.roles : ['field'];
      const v = await k.kv.liveReady(opt.key || KEY, roles === undefined ? undefined : { roles });
      return { v, k };
    }
    /* 使える場合 */
    for (const role of ['field', 'office', 'admin']) {
      const x = await lr({ role, roles: [role] });
      t('★L 使える（役割 ' + role + ' を許した時）: スイッチ入・ログイン OK・印が live で true', x.v === true, x.v);
      t('L 使える時も Google へ送らない・帯を出さない・書くのはスイッチの控えだけ',
        x.k.raws.length === 0 && x.k.banners.length === 0 && [...x.k.ls.keys()].every(kk => kk === 'su_backend_flags' || kk === SESSION),
        { raws: x.k.raws.length, keys: [...x.k.ls.keys()] });
      t('L 確かめに使うのは kv_get だけ（書く関数を呼ばない）', x.k.rpcs.length === 1 && x.k.rpcs[0].name === 'kv_get', x.k.rpcs.map(r => r.name));
    }
    /* 使えない場合（どれも false・Google へ送らない） */
    const NG = [
      ['役割を渡さない', { roles: undefined }],
      ['役割が空', { roles: [] }],
      ['事務所のアカウント（現場だけ許す）', { role: 'office', roles: ['field'] }],
      ['管理者のアカウント（現場だけ許す）', { role: 'admin', roles: ['field'] }],
      ['ログインしていない', { status: STATUS.SIGNED_OUT }],
      ['使えないアカウント', { status: STATUS.DENIED }],
      ['2段階認証がまだ', { status: STATUS.MFA_VERIFY }],
      ['ログインの確かめが通信で失敗', { checkThrows: true }],
      ['ログインの控えが無い', { noSession: true }],
      ['現場の端末', { deviceField: true }],
      ['スイッチが切', { flags: { care_schedule_v2: false, ws_weekly_master_v1: true, wsday: true } }],
      ['週間計画のキーでない（勤務表のキー）', { key: 'staff' }],
      ['知らないキー', { key: 'other_key' }],
      ['印が写しの期間（shadow）', { db: { mode: 'shadow' } }],
      ['印が読めない（データベースの断り）', { rpcError: { code: '42501', message: 'not allowed' } }],
      ['印の応答が ok でない', { kvGetReply: { data: { ok: false, error: 'forbidden' } } }],
      ['印の応答が空', { kvGetReply: { data: null } }],
    ];
    for (const [label, opt] of NG) {
      const x = await lr(Object.assign({ role: 'field' }, opt));
      t('★L 使えない: ' + label + ' → false', x.v === false, x.v);
      t('L ' + label + ': Google へ送らない・帯を出さない', x.k.raws.length === 0 && x.k.banners.length === 0);
    }
    /* 時間切れ（8秒）: 確かめが返らない時は false */
    {
      const k = makeKv({ checkHang: true, role: 'field' });
      k.ls.set(SESSION, '{"x":1}');
      let done = null;
      const p = k.kv.liveReady(KEY, { roles: ['field'] }).then(v => { done = v; return v; });
      await settle(40);
      t('L 確かめが返らない間は答えを出さない', done === null, done);
      k.timers.slice().forEach(f => { try { f(); } catch (e) { /* 試験の打ち切りの呼び出し */ } });
      const v = await p;
      t('★L 時間切れ（8秒）は false', v === false, v);
      t('L 時間切れでも Google へ送らない', k.raws.length === 0);
    }
    t('L 打ち切りの時間は 8秒', /var LIVE_WAIT_MS = 8000;/.test(SUKV_SRC));
    t('L 例外を外に出さない（中身を try で包む）', /function liveReady\(key, opts\) \{\n\s*try \{/.test(SUKV_SRC));

    /* ── 週間計画の画面（本物の関数を切り出して動かす）── */
    const CS = read('care-schedule.html');
    const method = name => { const s = CS.indexOf('\n  ' + name + '('); const s2 = CS.indexOf('\n  async ' + name + '('); const st = s2 >= 0 && (s < 0 || s2 < s) ? s2 : s; if (st < 0) throw new Error('メソッドなし ' + name); return CS.slice(st + 1, scanBlock(CS, st) + 1); };
    const probeSrc = grab(CS, 'function csProbeLive_() {');
    const rolesM = /var CS_LIVE_ROLES = (\[[^\]]*\]);/.exec(CS);
    t('★L 週間計画で接続先なしに使える役割は現場のアカウントだけ（事務所・管理者は写し返しに接続先が要るため今までどおり）',
      !!rolesM && JSON.stringify(JSON.parse(rolesM[1].replace(/'/g, '"'))) === '["field"]', rolesM && rolesM[1]);
    t('L 起動の確かめは1回だけ呼ぶ', (CS.match(/\ncsProbeLive_\(\);/g) || []).length === 1);
    const EP = JSON.stringify({ endpoint: 'https://script.google.com/macros/s/x/exec', token: 't' });
    function page(o) {
      const calls = [], fetches = [], kvCalls = [];
      const ls = new Map(Object.entries(o.ls || {}));
      const box = {
        console, JSON, Math, Date, Number, String, Array, Object, Promise, Error, isFinite,
        SIM_ON: !!o.sim, CS_LIVE_ROLES: ['field'], CS_NO_TARGET_MSG: '同期先が入っていません。',
        localStorage: { getItem: x => (ls.has(x) ? ls.get(x) : null), setItem: (x, v) => ls.set(x, String(v)), removeItem: x => ls.delete(x) },
        suGetDeviceRole: () => o.device || 'office',
        csNote_() {}, csFirstPullDone_() {}, csRenderNoConnHint_: () => calls.push('hint'),
        csApplyMasterIdParam: (r) => calls.push('master:' + r), csFinishMasterIdPending_: (p) => calls.push('pending:' + p),
        fetch: (...a) => { fetches.push(a); return Promise.reject(new Error('no')); },
        csFetchTimeout_: (...a) => { fetches.push(a); return Promise.reject(new Error('no')); },
        SUCfgHint: { quiet: () => calls.push('quiet') }
      };
      if (!o.noKv) box.SUKv = {
        liveReady: (key, opt) => { calls.push('liveReady:' + key + ':' + JSON.stringify(opt)); return Promise.resolve(o.live === true); },
        handles: p => !!p && p.key === 'care_schedule_v2',
        call: (p) => { kvCalls.push(clone(p)); return Promise.resolve({ ok: true, rev: 3, data: null }); }
      };
      box.window = box;
      vm.createContext(box);
      vm.runInContext('var SYNC = {\n config:{ endpoint:"", token:"" },\n'
        + [method('target'), method('targetLocal'), '_liveHint: false', method('hasTarget'), method('gas')].join(',\n')
        + ',\n startupPull(){ CALLS.push("startupPull"); return Promise.resolve(true); }, startPolling(){ CALLS.push("startPolling"); }\n};\n'
        + probeSrc, Object.assign(box, { CALLS: calls }));
      return { box, calls, fetches, kvCalls, S: box.SYNC };
    }
    let x = page({ live: true });
    let r = await x.box.csProbeLive_(); await settle(10);
    t('★L 接続先の無い事務所PCで使えると答えた時: 同期先があるとみなし、起動の取得と定期の見回りを始める',
      r === true && x.S._liveHint === true && x.S.hasTarget() === true && x.calls.indexOf('startupPull') >= 0 && x.calls.indexOf('startPolling') > x.calls.indexOf('startupPull'), x.calls);
    t('L 使える時は接続設定を促す帯を出さない（quiet）・同期先の案内を描き直す', x.calls.indexOf('quiet') >= 0 && x.calls.indexOf('hint') >= 0, x.calls);
    t('L 確かめに渡す役割は現場だけ', x.calls[0] === 'liveReady:care_schedule_v2:{"roles":["field"]}', x.calls[0]);
    r = await x.S.gas({ action: 'get', key: 'care_schedule_v2' });
    t('★L 使える端末の読み取りは新しい保存先（SUKv.call）へ・Google へ0件', r.ok === true && x.kvCalls.length === 1 && x.fetches.length === 0, { r, f: x.fetches.length });
    r = await x.S.gas({ action: 'put', key: 'care_schedule_v2', rev: 3, data: { residents: [] } });
    t('★L 接続先の無い端末の保存は送らない（写し返しを取りこぼさないため）・新しい保存先へも Google へも0件',
      r.ok === false && r.error === 'forbidden' && x.kvCalls.length === 1 && x.fetches.length === 0, r);
    r = await x.S.gas({ action: 'ping' });
    t('L 新しい保存先が受け持たない通信（ping）は、送る先が無いので今までと同じ「同期先が入っていません」', r.ok === false && r.error === '同期先が入っていません。' && x.fetches.length === 0, r);
    r = await x.S.gas({ action: 'put', key: 'care_schedule_v2', rev: 0, data: {}, __raw: true });
    t('L 写し返し（__raw）も接続先が無ければ送らない（端末の控えが残る）', r.ok === false && x.fetches.length === 0, r);
    for (const [label, o, called] of [
      ['使えないと答えた', { live: false }, true],
      ['接続先がある端末', { live: true, ls: { su_sync_common: EP } }, false],
      ['現場の端末', { live: true, device: 'field' }, false],
      ['試算中', { live: true, sim: true }, false],
      ['部品が無い', { live: true, noKv: true }, false],
    ]) {
      x = page(o);
      r = await x.box.csProbeLive_(); await settle(10);
      t('★L ' + label + ': 今までどおり（起動の取得・帯の静めをしない）',
        r === false && x.S._liveHint === false && x.calls.indexOf('startupPull') < 0 && x.calls.indexOf('quiet') < 0, x.calls);
      t('L ' + label + ': 確かめを' + (called ? '1回だけ呼ぶ' : '呼ばない'), x.calls.filter(c => /^liveReady/.test(c)).length === (called ? 1 : 0), x.calls);
    }
    x = page({ live: false });
    t('L 接続先も確かめも無い端末は同期先なし（今までどおり）', x.S.hasTarget() === false);
    x = page({ ls: { su_sync_common: EP } });
    r = await x.S.gas({ action: 'put', key: 'care_schedule_v2', rev: 3, data: {} });
    t('L （対照）接続先のある端末の保存は今までどおり SUKv.call へ渡す', x.kvCalls.length === 1 && x.kvCalls[0].action === 'put', x.kvCalls);
    t('L 離脱の時の送信（sendBeacon）は接続先がある時だけ', /if \(SYNC\._dirty && SYNC\.target\(\)\.endpoint\) \{/.test(CS));
  }

  console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
