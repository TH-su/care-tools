/* 入居申込・調整（admission-flow.html）：仕上げ番から届いた入居相談を受け取る帯の道（届く帯・代表者の決定 2026-12-12）
   守りたいこと:
     1. 帯はサーバーから台帳を読めた後（startupPull が ok の後）だけ始め、現場の端末では始めない
     2. 押した時・届いた時に編集中なら一覧を出さず断る（届いた時は空の返事）
     3. 届いた案件は控えのファイルと同じ確かめ（afIncoming_）に通し、1件ずつの一覧に「似ている今の案件」「上の行と同じ方」を出す。
        同じ番号の案件がある・似ている案件がある・上の行と同じ方かもしれない行は、初めは［もうある］
     4. 統合は選んだ新しい番号の案件だけ（keepFilled を使わない）。選んでいる間に同じ番号が入った案件は足さない
     5. 仕上げ番への返事は、統合の後に始まった送信が成功し、案件が台帳に残っている時に1回だけ。統合の前に始まった送信・失敗した送信では返さない
     6. やめる・✕・Esc は空の返事。足す物が無い時はすぐ返す
     7. 危険な値は文字のまま
   画面の実の関数を名前で切り出して vm で動かす（通信・部品は偽物・架空の案件だけ）。
   実行: node check/unit/admission_sb_link_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(process.env.ADM_HTML || path.join(ROOT, 'admission-flow.html'), 'utf8');
const SBL = require(path.join(ROOT, 'su-sb-link.js')).SUSbLink;
let ok = 0, ng = 0;
function t(name, cond, info) {
  if (cond) { ok++; process.stdout.write('  ✓ ' + name + '\n'); }
  else { ng++; process.stdout.write('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info)) + '\n'); }
}
function grabFn(name) {
  const start = src.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('関数が見つかりません: ' + name);
  let depth = 0, seen = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { for (i++; i < src.length && src[i] !== c; i++) { if (src[i] === '\\') i++; } continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = (e < 0) ? src.length : e + 1; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = (e < 0) ? src.length : e; continue; }
    if (c === '{') { depth++; seen = true; }
    else if (c === '}') { depth--; if (seen && depth === 0) return src.slice(start + 1, i + 1); }
  }
  throw new Error('関数の終わりが見つかりません: ' + name);
}
const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 12; i++) await tick(); }

const C = (id, name, o) => Object.assign({ id, name, kana: '', stage: 'inquiry', stageDates: {}, deleted: false }, o || {});
function mk(opt) {
  opt = opt || {};
  const log = { acks: [], drops: [], opens: [], starts: [], toasts: [], merges: [], dirty: 0, renders: 0, modal: [], puts: [] };
  const box = { innerHTML: '' }, go = { textContent: '' };
  const b = {
    Promise, String, Number, Object, Array, JSON, setTimeout, clearTimeout, undoHold_: () => { log.holds = (log.holds || 0) + 1; },
    window: { SUSbLink: {
      start(o) { log.starts.push(o); return true; },
      open(kind, fn) { log.opens.push(kind); b.__fn = fn; return true; },
      ack(n, done) { log.acks.push({ n, done: done.slice() }); return true; },
      drop(n) { log.drops.push(n); return true; },   /* 返事をせずに手放す（2026-12-12） */
      similarName: SBL.similarName
    } },
    $: (id) => (id === 'sbBody' ? box : id === 'sbGo' ? go : { classList: { contains: () => false } }),
    document: { querySelector: () => null },
    isObj: (o) => !!o && typeof o === 'object' && !Array.isArray(o),
    normalizeDb: (d) => ({ v: 1, updatedAt: 'x', candidates: (d && Array.isArray(d.candidates)) ? JSON.parse(JSON.stringify(d.candidates)) : [] }),
    mergeDb: (a, bb, o) => {
      log.merges.push({ ids: bb.candidates.map((c) => c.id), opt: o });
      const ids = {}; const out = a.candidates.slice();
      out.forEach((c) => { ids[c.id] = 1; });
      bb.candidates.forEach((c) => { if (!ids[c.id]) out.push(c); });
      return { v: 1, updatedAt: 'm', candidates: out };
    },
    markDirty: () => { log.dirty++; b.__setDirty(); },
    renderAll: () => { log.renders++; },
    openModal: (id) => log.modal.push('open:' + id),
    closeModal: (id) => log.modal.push('close:' + id),
    toast: (m) => log.toasts.push(m),
    busyEditing: () => !!b.__editing,
    stageLabel: (k) => ({ inquiry: '問い合わせ', visit: '見学' }[k] || String(k || '')),
    afNote_: () => {}, afDlgNote_: () => {},
    /* push のための偽物 */
    SUDialog: { busy: () => false, idle: () => Promise.resolve() },
    syncTarget: () => ({ endpoint: 'x', token: '' }), setSync() {}, saveCache() {}, schedulePush() {}, schedulePushRetry() {},
    /* 「失敗」と返った時の取り直しの確かめ（__verify が true ならサーバーに書けていた＝未送信を解消する） */
    verifyPushed: () => Promise.resolve(b.__verify ? (b.__clearDirty(), true) : false),
    nowIso: () => '2026-12-12T00:00:00.000Z',
    kvPutWithOpts: (db, rev, o) => { const ids = db.candidates.map((c) => c.id); log.puts.push(ids); return b.__put(ids); },
    __put: () => Promise.resolve({ ok: true, rev: 5 }),
    /* サーバーの内容に合わせる（afTakeServer_）のための偽物 */
    localStorage: { _m: {}, setItem(k, v) { this._m[k] = String(v); }, getItem(k) { return k in this._m ? this._m[k] : null; } },
    CACHE_DISCARD: 'admf_cache_discard', AF_TAKE_TIMEOUT_MS: 30000, KV_KEY: 'admission_db',
    afErrWords_: () => '', liveCount: (db) => db.candidates.filter((c) => c && !c.deleted).length,
    __editing: false, __box: box, __go: go
  };
  vm.createContext(b);
  vm.runInContext([
    'var DB = ' + JSON.stringify(opt.db || { v: 1, updatedAt: 'a', candidates: [C('c1', '甲野 一郎'), C('c9', '丁野 四郎')] }) + ';',
    'var dirty = ' + (opt.dirty ? 'true' : 'false') + ', pushing = false, afWipeHold_ = false, SU_DATA_READY = true, AF_LIVE = true, kvRev = 3, retryWait = 0, pushTimer = null;',
    'var afGateOk_ = true, __field = false;',
    'function afFieldNow_() { return __field; }',
    'function __setDirty() { dirty = true; DB.updatedAt = "d" + Math.random(); }',
    'function __clearDirty() { dirty = false; }',
    (src.match(/\nvar AF_SB_CHOICE = [^\n]*/) || ['var AF_SB_CHOICE = {};'])[0].trim(),
    'var afSb_ = null, afSbWait_ = null, afPushSeq_ = 0, afTaking_ = false, afTakeGen_ = 0;',
    /* 画面の esc は正規表現の中の引用符で切り出しが乱れるので、同じ置き換えをここに書く（画面と同じ5文字） */
    'function esc(s) { return String(s == null ? "" : s).replace(/[&<>"\\x27]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\\x22": "&quot;", "\\x27": "&#39;" }[c]; }); }',
    ['asObj', 'asArr', 'afIncoming_', 'afSbStart_', 'afSbPress_', 'afSbAck_', 'afSbDrop_', 'afSbOnItems_', 'afSbOptions_', 'afSbPaint_', 'afSbCancel_', 'afSbCommit_', 'afSbPushed_', 'afSbTook_', 'afSbChoose_', 'push', 'serverLooksLost', 'afTakeServer_'].map(grabFn).join('\n'),
    'this.st = function () { return { DB: DB, dirty: dirty, sb: afSb_, wait: afSbWait_ }; };',
    'this.sentAt = function () { return DB.updatedAt; };',
    'this.setField = function (v) { __field = v; };',
    'this.delCand = function (id) { DB.candidates.forEach(function (c) { if (c.id === id) c.deleted = true; }); };',
    'this.addCand = function (c) { DB.candidates.push(c); };'
  ].join('\n'), b);
  b.__setDirty = b.__setDirty || (() => {});
  return { b, log };
}
const NONCE = 'b'.repeat(32);
const ITEMS = [
  { sbid: 's1', cand: C('csb1', '乙川 花子', { kana: 'オツカワ ハナコ', stageDates: { inquiry: '2026-12-10' } }) },   // 新しい方 → 足す
  { sbid: 's2', cand: C('csb2', '甲野さん') },                                       // 今の案件（甲野 一郎）に似ている → もうある
  { sbid: 's3', cand: C('csb3', '乙川 花子さん', { stage: 'visit' }) },             // 上の行と同じ方かもしれない → もうある
  { sbid: 's4', cand: C('c9', '丁野 四郎') },                                       // 同じ番号の案件がある → もうある（足すを選べない）
  { sbid: 's5', cand: C('csb5', '<img src=x onerror=alert(1)>') }                  // 危険な値 → 足す
];
const clone = (x) => JSON.parse(JSON.stringify(x));

async function run() {
  console.log('— 1・2. 帯を始める・押す —');
  {
    const p = mk();
    p.b.afSbStart_();
    const s = p.log.starts[0] || {};
    t('1-1 帯は入居申込・調整の種類・入れ物 sbBand で始める（今は聞いてよい）', s.kind === 'admission' && s.el === 'sbBand' && s.alive() === true && typeof s.onPress === 'function', s);
    p.b.setField(true);
    t('1-2 現場の端末に変わったら聞かない', s.alive() === false);
    p.b.afSbStart_();
    t('1-3 現場の端末では始めない', p.log.starts.length === 1);
    t('1-4 始めるのは startupPull が ok の後だけ', /startupPull\(\)\.then\(function \(ok\) \{ if \(ok\) admFullAuto_\(\); if \(ok\) afSbStart_\(\); return refreshFiles\(\); \}/.test(src) && (src.match(/afSbStart_\(\);/g) || []).length === 1);
  }
  {
    const p = mk(); p.b.__editing = true;
    p.b.afSbPress_();
    t('2-1 押した時に編集中なら ⟳ と同じ断りで、窓を開かない', p.log.opens.length === 0 && p.log.toasts[0] === '編集中は取り込みません。保存してから押してください');
    p.b.__editing = false; p.b.afSbPress_();
    t('2-2 編集中でなければ仕上げ番の窓を開く', JSON.stringify(p.log.opens) === '["admission"]');
    p.b.__editing = true;
    p.b.__fn(SBL._t.cleanItems('admission', clone(ITEMS)), NONCE);
    t('2-3 届いた時に編集中なら一覧を出さず、空の返事と断り', p.b.st().sb === null && JSON.stringify(p.log.acks) === JSON.stringify([{ n: NONCE, done: [] }]) && /編集を終えてから、もう一度［選んで受け取る］を押してください/.test(p.log.toasts[1]) && p.log.modal.length === 0, p.log);
  }

  console.log('— 3. 1件ずつの一覧 —');
  {
    const p = mk();
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS)), NONCE);
    const s = p.b.st().sb, ch = s && s.rows.map((r) => r.choice);
    t('3-1 初めの選び: 新しい方は足す・似ている／上の行と同じ方／同じ番号はもうある', JSON.stringify(ch) === JSON.stringify(['add', 'have', 'have', 'have', 'add']), ch);
    t('3-2 似ている今の案件は氏名の似方で見つけ、同じ番号の案件と自分は似ている案件に数えない', s.rows[1].similar.map((c) => c.id).join() === 'c1' && s.rows[2].prev === 0 && s.rows[3].inDb === true && s.rows[3].similar.length === 0, s.rows.map((r) => [r.similar.map((c) => c.id), r.prev, r.inDb]));
    const h = p.b.__box.innerHTML;
    t('3-3 一覧を窓で出す', JSON.stringify(p.log.modal) === '["open:mk-sb"]' && /<th>似ている今の案件<\/th>/.test(h) && /<th>どうする<\/th>/.test(h));
    t('3-4 似ている案件・上の行と同じ方・同じ番号の知らせ', h.includes('甲野 一郎（問い合わせ）') && h.includes('上の行と同じ方かもしれません（1番）') && h.includes('同じ番号の案件がもう台帳にあります'));
    t('3-5 同じ番号の案件の行は「足す」を選べない', /<select data-sbc="3"[^>]*><option value="have" selected>もうある（足さない）<\/option><option value="skip">取り込まない<\/option><\/select>/.test(h));
    t('3-6 危険な値は文字のまま', !h.includes('<img src=x') && h.includes('&lt;img src=x onerror=alert(1)&gt;'));
    t('3-7 ボタンの文は足す件数', p.b.__go.textContent === '2件を足して、仕上げ番に知らせる', p.b.__go.textContent);
    p.b.afSbChoose_({ value: 'add', getAttribute: () => '3' });
    p.b.afSbChoose_({ value: 'skip', getAttribute: () => '2' });
    t('3-8 選べない値は受け付けない・選んだ値は残る', p.b.st().sb.rows[3].choice === 'have' && p.b.st().sb.rows[2].choice === 'skip');
  }

  console.log('— 4・5. 統合と返事 —');
  {
    const p = mk();
    let release; p.b.__put = () => new Promise((r) => { release = r; });
    /* 統合の前に始まった送信（未送信を抱えていた） */
    p.b.st(); p.b.__setDirty();
    p.b.push(); await settle();
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS)), NONCE);
    p.b.addCand(C('csb5', '<img src=x onerror=alert(1)>'));   /* 選んでいる間にほかの端末から同じ番号が入った */
    p.b.afSbCommit_();
    const m = p.log.merges[0] || {};
    t('4-1 統合は新しい番号の案件だけ（keepFilled を使わない・選んでいる間に入った番号は足さない）', p.log.merges.length === 1 && JSON.stringify(m.ids) === '["csb1"]' && m.opt === undefined, p.log.merges);
    t('4-2 統合の後は送信待ちにして描き直す・窓を閉じる', p.log.dirty === 1 && p.log.renders === 1 && p.log.modal.indexOf('close:mk-sb') >= 0);
    t('4-3 統合しただけでは返事をしない', p.log.acks.length === 0);
    release({ ok: true, rev: 4 }); await settle();
    t('5-1 統合の前に始まった送信の成功では返事をしない', p.log.acks.length === 0 && p.log.puts.length === 1 && p.log.puts[0].indexOf('csb1') < 0, p.log.puts);
    p.b.__put = () => Promise.resolve({ ok: false, error: 'x' });
    p.b.push(); await settle();
    t('5-2 失敗した送信では返事をしない', p.log.acks.length === 0);
    p.b.__put = () => Promise.resolve({ ok: true, rev: 6 });
    p.b.push(); await settle();
    const a = p.log.acks[0] || { done: [] };
    t('5-3 統合の後に始まった送信が成功したら1回だけ返す（足した・もうある・同じ番号・選んでいる間に入った番号）', p.log.acks.length === 1 && a.n === NONCE && JSON.stringify(a.done.slice().sort()) === JSON.stringify(['s1', 's2', 's3', 's4', 's5']), p.log.acks);
    p.b.push(); await settle();
    t('5-4 2回目の成功では返さない', p.log.acks.length === 1 && p.b.st().wait === null);
  }
  {
    const p = mk();
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS.slice(0, 1))), NONCE);
    p.b.afSbCommit_();
    p.b.delCand('csb1');   /* 保存の前に消した */
    p.b.push(); await settle();
    t('5-5 台帳に残っていない（消した）案件の番号は返さない', p.log.acks.length === 1 && p.log.acks[0].done.length === 0, p.log.acks);
  }
  {
    /* 保存の中で他の端末と食い違った（conflict）時は、統合し直して送った2回目の成功で返す */
    const p = mk();
    const answers = [{ ok: false, conflict: true }, { ok: true, rev: 8 }];
    p.b.__put = () => Promise.resolve(answers.shift());
    p.b.SU = { data: { admission: { get: () => Promise.resolve({ ok: true, rev: 7, data: { candidates: [] } }) } } };
    p.b.KV_KEY = 'admission_db';
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS.slice(0, 1))), NONCE);
    p.b.afSbCommit_();
    p.b.push(); await settle();
    t('5-6 食い違いの後に送り直した保存の成功でも返す', p.log.acks.length === 1 && JSON.stringify(p.log.acks[0].done) === '["s1"]', p.log.acks);
  }

  {
    /* 「失敗」と返ったが、取り直すとサーバーに書けていた時も保存が通ったとみなして返す */
    const p = mk();
    p.b.__put = () => Promise.resolve({ ok: false, error: 'x' });
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS.slice(0, 1))), NONCE);
    p.b.afSbCommit_();
    p.b.__verify = true;
    p.b.push(); await settle();
    t('5-7 失敗と返っても取り直してサーバーに書けていたら返す', p.log.acks.length === 1 && JSON.stringify(p.log.acks[0].done) === '["s1"]', p.log.acks);
  }

  {
    /* 統合の前に始まった送信が食い違い（conflict）で返り、取り直して統合した後の送り直しが成功した時も返す（反証レビュー 2026-12-12） */
    const p = mk();
    let release; const later = [{ ok: true, rev: 9 }];
    p.b.__put = () => (release ? Promise.resolve(later.shift()) : new Promise((r) => { release = r; }));
    p.b.SU = { data: { admission: { get: () => Promise.resolve({ ok: true, rev: 8, data: { candidates: [C('c1', '甲野 一郎'), C('c9', '丁野 四郎')] } }) } } };
    p.b.__setDirty();
    p.b.push(); await settle();
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS.slice(0, 1))), NONCE);
    p.b.afSbCommit_();
    t('5-8 統合の前に始まった送信の答えを待つ間は返さない', p.log.acks.length === 0 && p.log.puts.length === 1 && p.log.puts[0].indexOf('csb1') < 0);
    release({ ok: false, conflict: true }); await settle();
    t('5-9 食い違いで取り直して統合し、送り直した保存（足した案件を含む）の成功で1回だけ返す', p.log.puts.length === 2 && p.log.puts[1].indexOf('csb1') >= 0 && p.log.acks.length === 1 && JSON.stringify(p.log.acks[0].done) === '["s1"]' && p.b.st().wait === null, { puts: p.log.puts, acks: p.log.acks });
  }
  {
    /* 統合の前に始まった送信が「失敗」と返り、取り直すとサーバーに書けていた（足した案件も入っていた）時も返す（最初の送信の番号で決めない・反証レビュー 2026-12-12） */
    for (const del of [false, true]) {
      const p = mk();
      let release; p.b.__put = () => new Promise((r) => { release = r; });
      p.b.__setDirty();
      p.b.push(); await settle();
      p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone([ITEMS[0], ITEMS[1]])), NONCE);
      p.b.afSbCommit_();
      if (del) p.b.delCand('csb1');   /* 取り直した台帳では足した案件が消されていた */
      p.b.__verify = true;
      release({ ok: false, error: 'x' }); await settle();
      if (!del) t('5-7b 送信の途中で足し、失敗と返っても取り直した台帳に足した案件があれば1回だけ返す（もうあるの行と一緒に）', p.log.acks.length === 1 && JSON.stringify(p.log.acks[0].done.slice().sort()) === '["s1","s2"]' && p.b.st().wait === null, p.log.acks);
      else t('5-7c 取り直した台帳で足した案件が消されていた時は返さず、待つのもやめる', p.log.acks.length === 0 && p.b.st().wait === null, p.log.acks);
    }
  }
  {
    /* 大きく減る保存の守り（admwipe）で止まり、サーバーの内容に合わせた時: 足した案件がサーバーにあれば返す */
    const p = mk();
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone([ITEMS[0], ITEMS[1]])), NONCE);
    p.b.afSbCommit_();
    t('5-10 足した後に送っていない間は返さない', p.log.acks.length === 0 && p.b.st().wait !== null);
    p.b.SU = { data: { admission: { get: () => Promise.resolve({ ok: true, rev: 9, data: { candidates: [C('c1', '甲野 一郎'), C('csb1', '乙川 花子'), C('c9', '丁野 四郎')] } }) } } };
    const r = await p.b.afTakeServer_(p.b.sentAt()); await settle();
    t('5-11 サーバーの内容に合わせ、足した案件が残っていれば返す（もうあるの行と一緒に）', r === true && p.log.acks.length === 1 && JSON.stringify(p.log.acks[0].done.slice().sort()) === '["s1","s2"]' && p.b.st().wait === null, p.log.acks);
  }
  {
    /* 合わせた台帳に足した案件が無い（または消した）時は返さず、待つのもやめる（窓の時間切れに任せる） */
    for (const [label, cands] of [['無い', [C('c1', '甲野 一郎'), C('c9', '丁野 四郎')]], ['消されていた', [C('c1', '甲野 一郎'), C('csb1', '乙川 花子', { deleted: true }), C('c9', '丁野 四郎')]]]) {
      const p = mk();
      p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone([ITEMS[0], ITEMS[1]])), NONCE);
      p.b.afSbCommit_();
      p.b.SU = { data: { admission: { get: () => Promise.resolve({ ok: true, rev: 9, data: { candidates: cands } }) } } };
      const r = await p.b.afTakeServer_(p.b.sentAt()); await settle();
      p.b.__setDirty(); p.b.push(); await settle();
      t('5-12 合わせた台帳に足した案件が' + label + '時は返さない（後の別の送信でも返さない）', r === true && p.log.acks.length === 0 && p.b.st().wait === null, p.log.acks);
      t('5-12b 合わせた台帳に足した案件が' + label + '時は、部品に手放させる（読み込み直さなくても次の窓を開ける・2026-12-12）', JSON.stringify(p.log.drops) === JSON.stringify([NONCE]), p.log.drops);
    }
  }
  {
    /* admwipe で止まっただけ（キャンセル・サーバーに合わせない）の時は返さない（端末にあってもサーバーには無い） */
    const p = mk();
    p.b.__put = () => Promise.resolve({ ok: false, error: 'admwipe', was: 10, now: 3 });
    p.b.SUDialog = { busy: () => false, idle: () => Promise.resolve(), confirm: () => Promise.resolve(false) };
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS.slice(0, 1))), NONCE);
    p.b.afSbCommit_();
    p.b.push(); await settle();
    t('5-13 大きく減る保存の守りで止まっただけでは返さない（待ちは残す）', p.log.acks.length === 0 && p.b.st().wait !== null, p.log.acks);
  }

  console.log('— 6. やめる・足す物が無い —');
  {
    const p = mk();
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS)), NONCE);
    p.b.afSbCancel_();
    t('6-1 やめると空の返事・窓を閉じる・統合しない', JSON.stringify(p.log.acks) === JSON.stringify([{ n: NONCE, done: [] }]) && p.log.merges.length === 0 && p.b.st().sb === null);
    p.b.afSbCancel_();
    t('6-2 2回目のやめるでは返さない', p.log.acks.length === 1);
  }
  {
    const p = mk();
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone([ITEMS[1], ITEMS[3]])), NONCE);
    p.b.afSbCommit_();
    t('6-3 足す物が無く未送信も無い時はすぐ返す', p.log.merges.length === 0 && p.log.acks.length === 1 && JSON.stringify(p.log.acks[0].done.slice().sort()) === '["s2","s4"]' && /足した案件はありません/.test(p.log.toasts[0]), p.log);
    t('6-3a1 返事を送れた時は「選んだ物を仕上げ番に知らせました」と出す', p.log.toasts.length === 1 && p.log.toasts[0] === '足した案件はありません。選んだ物を仕上げ番に知らせました', p.log.toasts);
  }
  {
    /* 部品が返事を断った時（仕上げ番の窓が閉じていた等）は「知らせました」と出さず、知らせていないと出す（文は仮置き） */
    const p = mk();
    p.b.window.SUSbLink.ack = (n, done) => { p.log.acks.push({ n, done: done.slice() }); return false; };
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone([ITEMS[1], ITEMS[3]])), NONCE);
    p.b.afSbCommit_();
    t('6-3a2 返事を断られた時は「仕上げ番の窓が閉じていたので知らせていません」と出し、「知らせました」と出さない', p.log.acks.length === 1 && p.log.toasts.length === 1 && p.log.toasts[0] === '仕上げ番の窓が閉じていたので知らせていません。次に受け取る時に［もうある］で片づけてください' && !/知らせました/.test(p.log.toasts[0]), p.log.toasts);
  }
  {
    /* 消した案件（deleted）と同じ番号に［もうある］を選んだ時は、今すぐ返す道でも返さない（待つ道と同じ・反証レビュー 2026-12-12） */
    const p = mk({ db: { v: 1, updatedAt: 'a', candidates: [C('c1', '甲野 一郎'), C('c9', '丁野 四郎', { deleted: true })] } });
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone([ITEMS[1], ITEMS[3]])), NONCE);
    const h = p.b.__box.innerHTML, r3 = p.b.st().sb.rows[1];
    t('6-3b 消した案件と同じ番号の行は「同じ番号の案件がもう台帳にあります」の次に「消した案件です」を1行出す・選べるのはもうある・取り込まない', r3.inDb === true && r3.inDel === true && r3.choice === 'have' && h.includes('同じ番号の案件がもう台帳にあります<br>消した案件です') && (h.match(/消した案件です/g) || []).length === 1 && /<select data-sbc="1"[^>]*><option value="have" selected>/.test(h), h);
    p.b.afSbCommit_();
    t('6-3c 今すぐ返す道でも、消した案件の番号は返さない（もうあるの s2 だけ）', p.log.acks.length === 1 && JSON.stringify(p.log.acks[0].done) === '["s2"]', p.log.acks);
  }
  {
    /* 消した案件と同じ番号の行だけを［もうある］にした時は、返す番号が空なので返事を送らず、知らせたとも言わない（反証レビュー 2026-12-12・文は仮置き） */
    const p = mk({ db: { v: 1, updatedAt: 'a', candidates: [C('c1', '甲野 一郎'), C('c9', '丁野 四郎', { deleted: true })] } });
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone([ITEMS[3]])), NONCE);
    p.b.afSbCommit_();
    t('6-3d 返す番号が空なら返事を送らず「仕上げ番に知らせる物はありません」と出す（「知らせました」と出さない）', p.log.acks.length === 0 && p.log.merges.length === 0 && p.b.st().wait === null && p.log.toasts.length === 1 && /仕上げ番に知らせる物はありません/.test(p.log.toasts[0]) && !/知らせました/.test(p.log.toasts[0]), p.log);
    t('6-3e 返す番号が空の時は、部品に手放させる（読み込み直さなくても次の窓を開ける・2026-12-12）', JSON.stringify(p.log.drops) === JSON.stringify([NONCE]) && p.log.acks.length === 0, p.log.drops);
  }
  {
    const p = mk({ dirty: true });
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone([ITEMS[1], ITEMS[3]])), NONCE);
    p.b.afSbCommit_();
    t('6-4 足す物が無くても、同じ番号の案件が未送信なら保存を待つ', p.log.acks.length === 0);
    p.b.push(); await settle();
    t('6-5 未送信が無くなった保存の成功で返す', p.log.acks.length === 1 && JSON.stringify(p.log.acks[0].done.slice().sort()) === '["s2","s4"]', p.log.acks);
  }
  {
    const p = mk();
    p.b.afSbOnItems_(SBL._t.cleanItems('admission', clone(ITEMS)), NONCE);
    p.b.setField(true); p.b.afSbCommit_();
    t('6-6 現場の端末に変わった後は統合せず空の返事', p.log.merges.length === 0 && JSON.stringify(p.log.acks[0]) === JSON.stringify({ n: NONCE, done: [] }));
  }
  t('6-7 ✕・やめる・Esc は空の返事（共通の data-close を使わない）', /<button class="md-close" type="button" data-sb-cancel aria-label="閉じる">✕<\/button>/.test(src) && /<button class="btn" type="button" data-sb-cancel>やめる<\/button>/.test(src)
    && /ev\.key === 'Escape' && afSb_ && !\$\('mk-sb'\)\.classList\.contains\('on'\)\) afSbCancel_\(\)/.test(src));
  t('6-8 ファイルの道（afImportText_）は keepFilled のまま・帯の道（afSbCommit_）は keepFilled を使わない', /function afImportText_[\s\S]*?mergeDb\(DB, incoming, \{ keepFilled: true \}\)/.test(src) && !/keepFilled/.test(grabFn('afSbCommit_').replace(/\/\*[\s\S]*?\*\//g, '')));
  t('6-9 部品は画面のスクリプトより前・CSP の印は仕上げ番', src.indexOf('<script src="su-sb-link.js?v=') > 0 && src.indexOf('<script src="su-sb-link.js?v=') < src.indexOf('<script>\n/*') && /<meta name="su-csp-connect" content="local-shiageban">/.test(src) && /connect-src[^;"]*http:\/\/127\.0\.0\.1:8971/.test(src));

  console.log('\n' + ok + ' 件成功 / ' + ng + ' 件失敗');
  process.exit(ng ? 1 : 0);
}
run().catch((e) => { process.stdout.write('試験そのものが落ちました: ' + (e && e.stack) + '\n'); process.exit(1); });
