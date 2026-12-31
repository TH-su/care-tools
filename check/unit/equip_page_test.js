/* 設備・修繕の記録のページ（equip-log.html）の配線の試験（2026-11-03 新設・本人の決定 2026-11-03）
   実行: node check/unit/equip_page_test.js
   やり方: ページの HTML から画面のスクリプトを読み、トップレベルの関数と var を1つずつ切り出して vm で動かす
          （ats_page_test.js と同じ作法。HTML 全体は評価しない。通信・画面の部品は偽物）。計算の部品は本物の equip-calc.js。
   守ること:
     1. 現場端末では通信0（データベース・ログインの役割の確かめのどれも呼ばない）・端末に何も書かない
     2. ログインの役割で開けない時・確かめる部品が無い時は何も読まない
     3. 開けた時は eq_list を1回だけ呼び、図面の部屋を押すとその部屋の設備と記録が出る（氏名は扱わない）
     4. 設備・対応の記録（故障日・依頼日・対応日・完了日・増やした項目）を保存すると一覧・時系列・予定・費用・CSV に出る
     5. 古い版の保存は「他で直されました。読み直してください」を出して行を差し替える（入力は残す）
     6. 取り消した記録は印つきで残り、費用の合計から外れる
     7. 準備中（PGRST202・PGRST205・42P01）は帯を出し、保存・追加・取り消し・項目の設定を押せない。ほかの失敗は通常のエラー
     8. 端末に残すのは eql_tab・eql_floor・eql_filter だけ（UI 状態の復元のホワイトリスト・未知値は既定へ）。
        ほかはメニューの札の件数 eql_menu_due だけ（件数と数えた日だけ・2026-11-13 代表者の指示）
     9. 危険な値（<img onerror> など）がエスケープされる
    10. 増やした項目の値が種類違いなら保存の前に断る・「使わない」は値を消さない・削除の操作は無い
    11. 添付は JPEG・PNG・PDF・10MB まで・台帳 → 置き場の順・置けなければ台帳から外す
    13. 使いやすさ（2026-11-03 追補 U1〜U8）: どのタブからも押せる「＋ 記録を足す」「＋ 設備を足す」（選んだ場所入り）・上部の検索1つ
        （設備・対応の記録・予定を絞る・端末に保存しない）・図面の印（期限切れ・修理中・凡例・階の名前）・設備のカルテ
        （保証の残り・累計費用・時系列・添付の数）・業者のその場の追加と直前の記録の続き・閉じる／タブを移る前の窓の中の確かめ・
        空の時の案内・幅 900px 未満の札の表示
     ほか: 読み込む部品の並び・CSP・インラインの on〜 なし・console なし
   ★データはすべて架空（業者「架空設備」・部屋 101 など）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* 試験の時計を 2026-11-03 12:00（日本時間）に止める。
   期限切れ・もうすぐ・保証の残り・「今日」ボタンなどは今日の日付で決まるため、実際の日付で回すと
   架空データの予定日を過ぎた日から結果が変わってしまう（2026-11-04 に「修理中」の確かめが落ちた）。
   引数なしの new Date() と Date.now() だけを止め、日付を渡す new Date(…)・Date.UTC などはそのまま使う。
   画面のスクリプト（vm の中）と計算の部品（EquipCalc）の両方がこの時計を使う。 */
const FIXED_NOW = Date.parse('2026-11-03T12:00:00+09:00');
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...a) { if (a.length === 0) super(FIXED_NOW); else super(...a); }
  static now() { return FIXED_NOW; }
}
globalThis.Date = FixedDate;

const ROOT = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(process.env.EQUIP_HTML || path.join(ROOT, 'equip-log.html'), 'utf8');
const CALC = require(path.join(ROOT, 'equip-calc.js'));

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
/* 文字列・コメント・正規表現の中のかっこを数えない切り出し（ats_page_test.js と同じ作り） */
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

function fakeStorage(log, init) {
  const m = new Map(Object.entries(init || {}));
  return {
    m,
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { log.push(['set', k, String(v)]); m.set(k, String(v)); },
    removeItem(k) { log.push(['remove', k]); m.delete(k); },
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] || null; }
  };
}
/* 架空の間取り（1階・2階・名前の箱）。部屋番号と名前の箱だけで、氏名は無い */
const PLAN = {
  f1: { title: '1階', cols: [40, 180, 180, 40], rows: [40, 120, 120], cells: [{ r: 1, c: 1, rs: 1, cs: 1, room: '101' }, { r: 1, c: 2, rs: 1, cs: 1, room: '102' }, { r: 2, c: 1, rs: 1, cs: 2, t: '厨房' }] },
  f2: { title: '2階', cols: [40, 180, 180, 40], rows: [40, 120], cells: [{ r: 1, c: 1, rs: 1, cs: 1, room: '201' }, { r: 1, c: 2, rs: 1, cs: 1, room: '202' }] }
};
const OFFICE = { 施設: '施設の名前', 訪問: '訪問の名前', 通所: '通所の名前' };
function baseData() {
  return {
    ok: true,
    assets: [{ id: 'a1', kind: 'facility', place_key: 'room:101', category: 'aircon', name: '架空エアコン', status: 'active', cycle_months: 6, bought_on: '2026-04-10', rev: 1, extra: {} }],
    events: [{ id: 'e1', asset_id: 'a1', place_key: 'room:101', etype: 'repair', found_on: '2026-05-01', handled_on: '2026-05-03', amount: 11000, vendor_id: 'v1', body: '架空の修理', rev: 1, extra: {} }],
    vendors: [{ id: 'v1', name: '架空設備', field: '空調', rev: 1 }],
    places: [{ id: 'p1', kind: 'visit', name: '訪問の車', sort: 10, rev: 1 }],
    fields: [
      { id: 'fd1', target: 'event', name: '見積受領日', ftype: 'date', sort: 10, disabled: false, rev: 1 },
      { id: 'fd2', target: 'event', name: '緊急度', ftype: 'select', options: ['高', '低'], sort: 20, disabled: false, rev: 1 },
      { id: 'fa1', target: 'asset', name: '資産番号', ftype: 'text', sort: 10, disabled: false, rev: 1 }
    ]
  };
}
function load(opt) {
  opt = opt || {};
  const writes = [], log = [];
  const ls = fakeStorage(writes, opt.local || {});
  if (opt.role) ls.m.set('su_device_role', opt.role);
  const els = {};
  /* 部品を作って textContent・appendChild で入れる所（2026-12-06）を確かめるための小さな部品。
     本物のブラウザと同じ書き出し（属性は付けた順・文字と属性の値はエスケープ・子は足した順・空要素は閉じタグを書かない・値が空の属性は ="" ）で innerHTML の文にする。
     文字の部品（createTextNode）も持つ（画面を部品だけで組むようにした・2026-12-08） */
  const VOID = new Set(['input', 'br', 'img', 'col']);
  const textNode = (v) => ({ nodeType: 3, get outerHTML() { return escT(v); }, get textContent() { return v; } });
  const escT = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escA = (v) => escT(v).replace(/"/g, '&quot;');
  const node = (tag) => {
    const at = new Map(), kids = [];
    const n = {
      tag, setAttribute(k, v) { at.set(k, String(v)); }, getAttribute(k) { return at.has(k) ? at.get(k) : null; },
      appendChild(c) { kids.push(c); return c; },
      click() { log.push({ kind: 'download', name: this.download }); },
      get outerHTML() { return '<' + tag + [...at].map(([k, v]) => ' ' + k + '="' + escA(v) + '"').join('') + '>' + (VOID.has(tag) ? '' : kids.map((c) => c.outerHTML).join('') + '</' + tag + '>'); }
    };
    for (const [prop, attr] of [['className', 'class'], ['type', 'type'], ['href', 'href']]) {
      Object.defineProperty(n, prop, { get() { return at.get(attr) || ''; }, set(v) { at.set(attr, String(v)); } });
    }
    Object.defineProperty(n, 'textContent', { get() { return kids.map((c) => c.textContent).join(''); }, set(v) { kids.length = 0; const t = v == null ? '' : String(v); if (t !== '') kids.push(textNode(t)); } });
    return n;
  };
  const mk = (id) => {
    const attrs = {};
    let txt = '';
    return { id, innerHTML: '', get textContent() { return txt; }, set textContent(v) { txt = v == null ? '' : String(v); this.innerHTML = escT(txt); },
      appendChild(c) { this.innerHTML += c.outerHTML; txt += c.textContent; return c; }, className: '', hidden: id === 'e-app' || id === 'e-gate' || id === 'e-band', disabled: false, value: '', checked: false, files: [], style: {}, open: false,
      classList: { add() {}, remove() {} }, setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; },
      addEventListener() {}, focus() {}, click() { log.push({ kind: 'click', id }); }, showModal() { this.open = true; }, close() { this.open = false; } };
  };
  const el = (id) => (els[id] = els[id] || mk(id));
  const rpcFn = opt.rpc || {};
  const db = {
    rpc(name, args) {
      log.push({ kind: 'rpc', name, args: JSON.parse(JSON.stringify(args || {})) });
      const f = rpcFn[name];
      const v = f ? f(args) : { ok: true };
      return Promise.resolve(v && v.__error ? { data: null, error: v.__error } : { data: v, error: null });
    },
    /* 表から読むのは添付の台帳（eq_files）だけ。opt.tables で行を差し替える */
    from(table) {
      const b = { ops: [] };
      ['select', 'eq', 'in', 'order', 'range', 'insert', 'update', 'delete', 'upsert'].forEach((k) => { b[k] = function () { b.ops.push([k].concat([].slice.call(arguments))); return b; }; });
      b.then = function (ok, ng) { log.push({ kind: 'table', table, ops: b.ops }); return Promise.resolve({ data: JSON.parse(JSON.stringify((opt.tables || {})[table] || [])), error: null }).then(ok, ng); };
      return b;
    },
    storage: {
      from(bucket) {
        const st = opt.storage || {};
        const call = (op, args, def) => { log.push({ kind: 'storage', bucket, op, args }); const f = st[op]; return Promise.resolve(f ? f.apply(null, args) : def); };
        return {
          upload(key, file, o) { return call('upload', [key, file && file.name, o], { data: { path: key }, error: null }); },
          remove(keys) { return call('remove', [keys], { data: keys.map((k) => ({ name: k })), error: null }); },
          createSignedUrl(key, sec) { return call('createSignedUrl', [key, sec], { data: { signedUrl: 'https://kakuu.example/s/' + key }, error: null }); }
        };
      }
    }
  };
  const gateCalls = [];
  const SUAppGate = { run(key, o) { gateCalls.push({ key, o }); return Promise.resolve(opt.gate === undefined ? true : opt.gate); } };
  const SUFacility = { roomPlan() { return opt.noPlan ? null : JSON.parse(JSON.stringify(opt.plan || PLAN)); }, officeName(k) { return OFFICE[k] || ''; }, onReady(fn) { fn(); },
    section(n) { return opt.sections && Object.prototype.hasOwnProperty.call(opt.sections, n) ? JSON.parse(JSON.stringify(opt.sections[n])) : null; }, sectionKnown() { return !opt.secUnknown; } };
  const hist = { state: null, replaceState(st, ti, u) { log.push({ kind: 'replace', url: u }); } };
  const win = { history: hist, addEventListener() {}, SUAuth: { client() { return db; } }, SUAppGate: opt.noGate ? undefined : SUAppGate, SUFacility, confirm() { return opt.confirm === undefined ? true : opt.confirm; },
    open() { return { closed: false, location: { replace(u) { log.push({ kind: 'open', url: u }); } } }; } };
  const body = { textContent: '', appendChild(x) { log.push({ kind: 'body-append', tag: x && x.tag }); }, removeChild() {} };
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date, RegExp, Error, parseInt, isFinite, encodeURIComponent, Blob,
    URL: { createObjectURL: () => 'blob:kakuu-1', revokeObjectURL() {} },
    setTimeout(fn, ms) { if (!(ms >= 1000)) setImmediate(fn); return 0; }, clearTimeout() {},
    localStorage: ls, window: win, EquipCalc: CALC,
    document: { hidden: false, getElementById: el, body, createElement(tag) { return node(tag); }, createTextNode(v) { return textNode(String(v)); }, addEventListener() {} },
    history: hist,
    location: { hash: opt.hash || '', search: opt.search || '', pathname: '/equip-log.html', reload() { log.push({ kind: 'reload' }); } }
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx, { filename: 'equip-log.html（切り出し）' });
  const toasts = [];
  ctx.toast = (m) => toasts.push(String(m));
  const rpcs = (n) => log.filter((x) => x.kind === 'rpc' && (!n || x.name === n));
  return { ctx, ls, writes, log, el, els, toasts, rpcs, gateCalls, stores: () => log.filter((x) => x.kind === 'storage') };
}
const okList = (d) => () => Object.assign(baseData(), d || {});
/* 保存の偽物: 版が合えば rev+1 の行を返し、違えば {conflict:true, row:今の行} */
function saver(store) {
  let n = 0;
  return (a) => {
    const cur = a.p_row.id != null ? store[a.p_row.id] : null;
    if (cur && cur.rev !== a.p_rev) return { ok: false, conflict: true, row: cur };
    const row = Object.assign({}, cur || {}, a.p_row, { id: a.p_row.id || ('new-' + (++n)), rev: (cur ? cur.rev : 0) + 1, created_at: '2026-11-03T00:00:0' + n + 'Z' });
    store[row.id] = row;
    return { ok: true, row };
  };
}
async function opened(opt) {
  const L = load(Object.assign({ rpc: { eq_list: okList() } }, opt || {}));
  await L.ctx.boot_(); await settle();
  return L;
}
const BAD = '<img src=x onerror=alert(1)>"><script>alert(2)</script>';
const allPanels = (L) => { const out = []; for (const tb of CALC.TABS) { L.ctx.tab = tb; L.ctx.paintAll_(); out.push(L.els['p-' + tb].innerHTML); } return out.join('\n'); };

(async () => {
  group('0. 試験の時計（実際の日付で結果が変わらない）');
  t('試験の中の今日は 2026-11-03 に止まっている（画面の計算の部品も同じ時計）', CALC.todayJST() === '2026-11-03' && Date.now() === FIXED_NOW && new Date().getTime() === FIXED_NOW, CALC.todayJST());
  t('日付を渡した日付の計算はそのまま（止めるのは今日だけ）', new Date('2027-01-10T00:00:00Z').toISOString() === '2027-01-10T00:00:00.000Z' && Date.UTC(2026, 0, 1) === RealDate.UTC(2026, 0, 1));

  group('1. 現場端末では通信0');
  {
    const L = load({ role: 'field', rpc: { eq_list: okList() } });
    const r = await L.ctx.boot_(); await settle();
    t('現場端末: 起動は field で止まり、覆い（案内）だけを出す', r === 'field' && !L.els['e-gate'].hidden && /事務所のパソコン/.test(L.els['e-gate'].innerHTML) && L.el('e-app').hidden, r);
    t('現場端末: データベース・ログインの役割の確かめのどれも呼ばない', L.log.length === 0 && L.gateCalls.length === 0, { log: L.log.length, gate: L.gateCalls.length });
    t('現場端末: 端末に何も書かない', L.writes.length === 0, L.writes);
  }

  group('2. ログインの役割で開けない時は何も読まない');
  {
    const L = load({ gate: false, rpc: { eq_list: okList() } });
    const r = await L.ctx.boot_(); await settle();
    t('開けない: su-app-gate の equip-log で確かめ、覆いのまま（記録を読まない）', r === 'gate' && L.gateCalls.length === 1 && L.gateCalls[0].key === 'equip-log' && L.rpcs().length === 0 && L.el('e-app').hidden, r);
    t('開けない: 保存していない入力があるかの問い合わせ（dirty）を渡す', typeof L.gateCalls[0].o.dirty === 'function' && L.gateCalls[0].o.dirty() === false);
    const N = load({ noGate: true, rpc: { eq_list: okList() } });
    const r2 = await N.ctx.boot_(); await settle();
    t('確かめる部品が無い: 開かず、何も読まない', r2 === 'nogate' && N.rpcs().length === 0 && N.log.some((x) => x.kind === 'body-append' && x.tag === 'p'), r2);
  }

  group('3. 開けた時: 一覧を読み、図面の部屋を押すとその部屋の設備と履歴が出る');
  {
    const L = await opened();
    const bt = L.log.filter((x) => x.kind === 'table');
    t('起動: eq_list を1回（全部の事業所 p_kind=null）だけ呼ぶ', L.rpcs().length === 1 && L.rpcs()[0].name === 'eq_list' && L.rpcs()[0].args.p_kind === null, L.rpcs());
    t('起動: 表は添付の台帳の記録の id（event_id）だけを1回読む（一覧の「添付」の数・表へは書かない・2026-12-06）', bt.length === 1 && bt[0].table === 'eq_files' && JSON.stringify(bt[0].ops) === JSON.stringify([['select', 'event_id'], ['order', 'id', { ascending: true }], ['range', 0, 999]]), bt);
    t('起動: アプリの欄を出し、準備中の帯は出さない', !L.els['e-app'].hidden && L.els['e-gate'].hidden && L.els['e-band'].hidden && L.ctx.dbState === 'ok');
    const map = L.els['p-map'].innerHTML;
    t('図面: 部屋番号と名前の箱を 44px 以上のボタンで描く（1階の 101・102・厨房）', /data-key="room:101"/.test(map) && /data-key="room:102"/.test(map) && /data-key="area:f1:厨房"/.test(map) && !/room:201/.test(map));
    t('図面: 箱の置き場所は施設情報の r・c をそのまま使う（1から数える・resident-master と同じ）', /grid-row:1 \/ span 1;grid-column:1 \/ span 1" data-act="place" data-key="room:101"/.test(map) && /grid-row:1 \/ span 1;grid-column:2 \/ span 1" data-act="place" data-key="room:102"/.test(map) && /grid-row:2 \/ span 1;grid-column:1 \/ span 2" data-act="place" data-key="area:f1:厨房"/.test(map), map.slice(0, 600));
    t('図面: その他の場所（eq_places）を名前で出す', /data-key="place:p1"/.test(map) && /訪問の車/.test(map));
    L.ctx.act_('place', { getAttribute: (k) => (k === 'data-key' ? 'room:101' : null) });
    const side = L.els['p-map'].innerHTML;
    t('図面の部屋を押すとその部屋の設備と履歴が出る', /架空エアコン/.test(side) && /架空の修理/.test(side) && /aria-pressed="true"/.test(side), side.slice(-400));
    L.ctx.act_('floor', { getAttribute: (k) => (k === 'data-floor' ? 'f2' : null) });
    t('階の切替: 2階の部屋を出し、階を端末に控える（eql_floor）', /room:201/.test(L.els['p-map'].innerHTML) && L.ls.getItem('eql_floor') === 'f2');
    const N = await opened({ noPlan: true });
    t('間取り図が無い時も落ちずに「その他の場所」を出す', /間取り図がありません/.test(N.els['p-map'].innerHTML) && /訪問の車/.test(N.els['p-map'].innerHTML));
  }

  group('4. 設備を登録し対応の記録を保存すると一覧・時系列・予定・費用集計・CSV に反映される');
  {
    const store = {};
    const L = await opened({ rpc: { eq_list: okList(), eq_save_asset: saver(store), eq_save_event: saver(store) } });
    L.ctx.openAsset_(null, 'room:102');
    t('設備の入力: 種類は 10 種・場所は押した部屋・増やした項目（資産番号）の欄がある', /id="a-category"/.test(L.els['e-dlg'].innerHTML) && (L.els['e-dlg'].innerHTML.match(/<option value="(aircon|kitchen|it|furniture|water|electric|fire|building|vehicle|other)"/g) || []).length === 10 && /資産番号/.test(L.els['e-dlg'].innerHTML));
    L.el('a-name').value = '架空冷蔵庫'; L.el('a-category').value = 'kitchen'; L.el('a-place').value = 'room:102'; L.el('a-kind').value = 'facility';
    L.el('a-purchased').value = '2026-04-01'; L.el('a-price').value = '120,000'; L.el('a-vendor').value = 'v1'; L.el('a-interval').value = '3'; L.el('a-status').value = 'active'; L.el('fx-0').value = 'K-001';
    t('周期から次回予定日を出す（購入日 2026-04-01 + 3か月）', L.ctx.calcNext_() === '2026-07-01' && L.el('a-next').value === '2026-07-01');
    const ok = await L.ctx.saveForm_(); await settle();
    const sa = L.rpcs('eq_save_asset')[0];
    t('設備の保存: eq_save_asset に p_row と p_rev（新しい行は null）を送る', ok === true && sa && sa.args.p_rev === null && sa.args.p_row.name === '架空冷蔵庫' && sa.args.p_row.price === 120000 && sa.args.p_row.extra.fa1 === 'K-001' && sa.args.p_row.place_key === 'room:102', sa && sa.args);
    t('設備の保存: 一覧に出て、窓を閉じ「保存しました」', L.ctx.data.assets.some((a) => a.name === '架空冷蔵庫') && L.ctx.form === null && L.toasts.some((x) => /保存しました/.test(x)));
    const aid = L.ctx.data.assets.find((a) => a.name === '架空冷蔵庫').id;
    L.ctx.openEvent_(null, 'room:102', aid);
    const dlg = L.els['e-dlg'].innerHTML;
    t('対応の記録の入力: 故障日・依頼日・対応日・完了日の 4 欄（各欄に「今日」）', ['v-found', 'v-requested', 'v-handled', 'v-done'].every((id) => new RegExp('id="' + id + '" type="date"').test(dlg) && new RegExp('data-act="today" data-for="' + id + '"').test(dlg)));
    t('対応の記録の入力: 増やした項目を種類に合う欄で並び順に出す（見積受領日=日付・緊急度=選択肢）', /id="fx-0" type="date"/.test(dlg) && /<select id="fx-1">/.test(dlg) && dlg.indexOf('見積受領日') < dlg.indexOf('緊急度'));
    L.el('v-place').value = 'room:102'; L.el('v-asset').value = aid; L.el('v-etype').value = 'repair';
    L.el('v-found').value = '2026-06-10'; L.el('v-requested').value = '2026-06-11'; L.el('v-handled').value = '2026-06-09'; L.el('v-done').value = '2026-06-20';
    L.el('v-amount').value = '33000'; L.el('v-vendor').value = 'v1'; L.el('v-content').value = '架空の部品交換'; L.el('v-next').value = '2026-12-01';
    L.el('fx-0').value = '2026-06-12'; L.el('fx-1').value = '高';
    L.ctx.act_('today', { getAttribute: (k) => (k === 'data-for' ? 'v-done' : null) });
    t('「今日」ボタンで今日の日付を入れる', L.el('v-done').value === CALC.todayJST());
    L.el('v-done').value = '2026-06-20';
    L.ctx.paintWarn_();
    t('日付の順の逆転は黄色で知らせる（対応日が依頼日より前）', /warn/.test(L.els['d-warn'].className) && /対応日/.test(L.els['d-warn'].textContent), L.els['d-warn'].textContent);
    const ok2 = await L.ctx.saveForm_(); await settle();
    const se = L.rpcs('eq_save_event')[0];
    t('日付の順の逆転でも保存は止めない', ok2 === true && !!se);
    t('記録の保存: 4つの日付・金額・業者・増やした項目（extra）を送る', se && se.args.p_row.found_on === '2026-06-10' && se.args.p_row.requested_on === '2026-06-11' && se.args.p_row.handled_on === '2026-06-09' && se.args.p_row.done_on === '2026-06-20'
      && se.args.p_row.amount === 33000 && se.args.p_row.vendor_id === 'v1' && se.args.p_row.extra.fd1 === '2026-06-12' && se.args.p_row.extra.fd2 === '高' && se.args.p_row.kind === 'facility', se && se.args.p_row);
    t('送る項目の名前は共通 DB（eq_*）の書ける項目だけ（設備・記録）', Object.keys(sa.args.p_row).every((k) => ['id', 'kind', 'place_key', 'place_name', 'category', 'name', 'maker', 'model', 'serial', 'bought_on', 'price', 'vendor_id', 'warranty_until', 'cycle_months', 'next_due', 'status', 'note', 'extra'].includes(k))
      && Object.keys(se.args.p_row).every((k) => ['id', 'asset_id', 'kind', 'place_key', 'etype', 'found_on', 'requested_on', 'handled_on', 'done_on', 'amount', 'vendor_id', 'staff_name', 'body', 'next_due', 'extra', 'finding', 'finding_tags', 'finding_note', 'fix_due', 'fixed_on'].includes(k)), { a: Object.keys(sa.args.p_row), e: Object.keys(se.args.p_row) });
    L.ctx.tab = 'events'; L.ctx.paintAll_();
    const ev = L.els['p-events'].innerHTML;
    t('時系列: 新しい記録が出て、増やした項目の列（見積受領日・緊急度）がある', /架空の部品交換/.test(ev) && /<th scope="col">見積受領日<\/th>/.test(ev) && /<td data-label="見積受領日"><div class="v">2026-06-12<\/div><\/td>/.test(ev) && ev.indexOf('架空の部品交換') < ev.indexOf('架空の修理'));
    L.ctx.tab = 'sched'; L.ctx.paintAll_();
    t('予定: 記録の次回予定日（2026-12-01）が出る', /2026-12-01/.test(L.els['p-sched'].innerHTML));
    L.ctx.tab = 'cost'; L.ctx.paintAll_();
    L.ctx.costFy = 2026; L.ctx.paintAll_();
    t('費用: 2026年度の合計に入る（11000 + 33000 = 44,000円）', /合計 44,000円/.test(L.els['p-cost'].innerHTML), (L.els['p-cost'].innerHTML.match(/合計[^<]*/) || [])[0]);
    const csv = L.ctx.downloadCsv_();
    t('CSV: 書き出しに増やした項目の列と新しい記録が入る', /見積受領日,緊急度/.test(csv.split('\r\n')[0]) && /架空の部品交換/.test(csv) && L.log.some((x) => x.kind === 'download' && x.name === 'equip-log-2026.csv'));
  }

  group('4b. 業者・場所の保存');
  {
    const L = await opened({ rpc: { eq_list: okList(), eq_save_vendor: saver({}), eq_save_place: saver({}) } });
    L.ctx.openVendor_(null);
    L.el('n-name').value = '架空設備2'; L.el('n-field').value = '電気'; L.el('n-tel').value = '000-0000-0009'; L.el('n-contact').value = '架空 担当'; L.el('n-memo').value = 'メモ'; L.el('n-inactive').checked = true;
    const ok = await L.ctx.saveForm_(); await settle();
    const sv = L.rpcs('eq_save_vendor')[0];
    t('業者の保存: 送る項目の名前は共通 DB（eq_*）の書ける項目だけ（name・field・phone・contact・note・disabled）', ok === true && sv && Object.keys(sv.args.p_row).sort().join() === 'contact,disabled,field,name,note,phone' && sv.args.p_row.phone === '000-0000-0009' && sv.args.p_row.disabled === true, sv && sv.args.p_row);
    L.ctx.openPlace_();
    L.el('l-name').value = '架空の駐車場'; L.el('l-kind').value = 'daycare';
    const ok2 = await L.ctx.saveForm_(); await settle();
    const sp = L.rpcs('eq_save_place')[0];
    t('場所の保存: kind・name・sort だけを送り、図面の「その他の場所」に出る', ok2 === true && sp && Object.keys(sp.args.p_row).sort().join() === 'kind,name,sort' && /架空の駐車場/.test(L.els['p-map'].innerHTML), sp && sp.args.p_row);
  }

  group('5. 古い版の保存は差し替えて知らせる');
  {
    const cur = Object.assign(baseData().assets[0], { rev: 5, name: '他で直した名前' });
    const L = await opened({ rpc: { eq_list: okList(), eq_save_asset: () => ({ ok: false, conflict: true, row: cur }) } });
    L.ctx.openAsset_('a1');
    L.el('a-name').value = '私の直し'; L.el('a-place').value = 'room:101'; L.el('a-kind').value = 'facility'; L.el('a-status').value = 'active';
    L.ctx.form.dirty = true;
    const ok = await L.ctx.saveForm_(); await settle();
    t('古い rev: 送った版は開いた時の 1', L.rpcs('eq_save_asset')[0].args.p_rev === 1);
    t('古い rev: 「他で直されました。読み直してください」を出し、行を今の行に差し替える', ok === false && /他で直されました。読み直してください/.test(L.els['d-msg'].textContent) && L.ctx.data.assets[0].name === '他で直した名前' && L.ctx.data.assets[0].rev === 5);
    t('古い rev: 窓は閉じず、入力は残す（黙って捨てない）', L.ctx.form && L.ctx.form.kind === 'asset' && L.el('a-name').value === '私の直し' && L.ctx.isDirty_() === true);
  }

  group('6. 取り消した記録は印つきで残り集計から外れる');
  {
    const store = { e1: Object.assign(baseData().events[0]) };
    const L = await opened({ rpc: { eq_list: okList(), eq_cancel_event: (a) => ({ ok: true, row: Object.assign({}, store.e1, { cancelled_at: '2026-11-03T01:00:00Z', cancelled_by: 'u-kakuu', rev: a.p_rev + 1 }) }) } });
    L.ctx.costFy = 2026; L.ctx.tab = 'cost'; L.ctx.paintAll_();
    t('取り消しの前: 費用の合計は 11,000円', /合計 11,000円/.test(L.els['p-cost'].innerHTML));
    const p = L.ctx.cancelEvent_('e1'); await settle();
    t('取り消しの確かめの窓を出す', /取り消しますか/.test(L.els['e-dlg'].innerHTML));
    L.ctx.act_('confirm-ok', {}); await p; await settle();
    const c = L.rpcs('eq_cancel_event')[0];
    t('取り消し: eq_cancel_event に p_id と p_rev を送る', c && c.args.p_id === 'e1' && c.args.p_rev === 1, c && c.args);
    L.ctx.tab = 'cost'; L.ctx.paintAll_();
    t('取り消しの除外: 費用の合計から外れる（0円）', /合計 0円/.test(L.els['p-cost'].innerHTML));
    L.ctx.tab = 'events'; L.ctx.paintAll_();
    t('取り消した記録は消えずに印つき（取り消し）で残り、取り消すボタンは出さない', /class="cxl"/.test(L.els['p-events'].innerHTML) && /取り消し<\/span>/.test(L.els['p-events'].innerHTML) && !/data-act="event-cancel"/.test(L.els['p-events'].innerHTML));
  }

  group('7. 準備中（共通 DB に関数が無い）');
  for (const code of ['PGRST202', 'PGRST205', '42P01']) {
    const L = await opened({ rpc: { eq_list: () => ({ __error: { code, message: 'not found' } }) } });
    const all = allPanels(L);
    t('準備中 ' + code + ': 帯を出す', L.ctx.dbState === 'nodb' && !L.els['e-band'].hidden && /準備中/.test(L.els['e-band'].textContent));
    const btns = all.match(/<button[^>]*data-act="(asset-new|event-new|place-new|vendor-new|field-new|asset-retire|event-cancel|field-toggle|field-edit)"[^>]*>/g) || [];
    t('準備中 ' + code + ': 追加・取り消し・項目の設定のボタンは全部押せない', btns.length > 0 && btns.every((b) => /disabled/.test(b)), btns.filter((b) => !/disabled/.test(b)));
    if (code === 'PGRST202') {
      L.ctx.openVendor_(null); L.el('n-name').value = '架空';
      const ok = await L.ctx.saveForm_(); await settle();
      t('準備中: 保存ボタンも押せず、呼んでも保存しない（RPC を送らない）', /data-act="dlg-save" disabled/.test(L.els['e-dlg'].innerHTML) && ok === false && L.rpcs('eq_save_vendor').length === 0);
    }
  }
  {
    const L = await opened({ rpc: { eq_list: () => ({ __error: { code: '500', message: 'Failed to fetch' } }) } });
    t('ほかの失敗: 準備中の帯は出さず、通常のエラー（読み直す）', L.ctx.dbState === 'error' && L.els['e-band'].hidden && /通信できませんでした/.test(L.els['e-msg'].textContent) && /data-act="reload"/.test(L.els['p-map'].innerHTML));
  }

  group('8. UI 状態の復元のホワイトリスト（未知値は既定へ）・端末に残すもの');
  {
    const L = await opened({ local: { eql_tab: 'cost', eql_floor: 'f2', eql_filter: JSON.stringify({ etype: 'repair', vendor: 'v1', fy: '2026' }) } });
    t('再読み込み: 同じタブ（費用）・同じ階（2階）のまま', L.ctx.tab === 'cost' && L.ctx.floor === 'f2' && !L.els['p-cost'].hidden && L.ctx.filter.etype === 'repair');
    const B = await opened({ local: { eql_tab: '<script>', eql_floor: 'f9', eql_filter: '{壊れ' } });
    t('UI 状態の復元のホワイトリスト（未知値は既定へ）: 図面・1階・絞り込みなし', B.ctx.tab === 'map' && B.ctx.floor === 'f1' && JSON.stringify(B.ctx.filter) === JSON.stringify(CALC.FILTER_DEF));
    B.ctx.setTab_('events');
    B.ctx.onChange_({ target: { getAttribute: (k) => (k === 'data-filter' ? 'etype' : null), value: 'cleaning' } });
    B.ctx.onChange_({ target: { getAttribute: (k) => (k === 'data-filter' ? 'kind' : null), value: '<b>' } });
    t('絞り込み: 既知の値だけを控える（不正な値は空に戻す）', JSON.parse(B.ls.getItem('eql_filter')).etype === 'cleaning' && JSON.parse(B.ls.getItem('eql_filter')).kind === '');
    const keys = [...new Set(B.writes.filter((w) => w[0] === 'set').map((w) => w[1]))].sort();
    t('端末に書く鍵は eql_tab・eql_floor・eql_filter と札の件数 eql_menu_due だけ（記録・業者・氏名は書かない）', keys.every((k) => /^eql_(tab|floor|filter|menu_due)$/.test(k)) && !B.writes.some((w) => /架空/.test(w[2] || '')), keys);
  }

  group('9. 危険な値（<img onerror>）がエスケープされる');
  {
    const d = baseData();
    d.assets[0] = Object.assign(d.assets[0], { name: BAD, maker: BAD, note: BAD, extra: { fa1: BAD } });
    d.events[0] = Object.assign(d.events[0], { body: BAD, staff_name: BAD, extra: { fd2: BAD } });
    d.vendors[0] = Object.assign(d.vendors[0], { name: BAD, field: BAD, phone: BAD });
    d.places[0] = Object.assign(d.places[0], { name: BAD });
    d.fields[0] = Object.assign(d.fields[0], { name: BAD });
    d.fields[1] = Object.assign(d.fields[1], { options: [BAD] });
    d.events.push({ id: 'e9', asset_id: null, place_key: 'area:' + BAD, etype: BAD, amount: 1, handled_on: '2026-06-01', rev: 1 });
    const L = await opened({ rpc: { eq_list: () => d } });
    L.ctx.selPlace = 'room:101';
    L.ctx.filter = { etype: '', kind: '', place: '', vendor: '', fy: '' };
    let all = allPanels(L);
    L.ctx.fieldTarget = 'asset'; L.ctx.tab = 'fields'; L.ctx.paintAll_(); all += L.els['p-fields'].innerHTML;
    L.ctx.openAsset_('a1'); all += L.els['e-dlg'].innerHTML;
    L.ctx.openEvent_('e1'); all += L.els['e-dlg'].innerHTML;
    L.ctx.openVendor_('v1'); all += L.els['e-dlg'].innerHTML;
    t('<img onerror> がエスケープされる（img・script の要素が生まれない）', !/<img|<script/i.test(all), (all.match(/<(img|script)[^>]*/gi) || []).slice(0, 3));
    t('タグの中に onerror= が入らない（属性の値の中は数えない）', !/<[^>]*onerror=/i.test(all.replace(/"[^"]*"/g, '""')));
    t('値は文字として残る', (all.match(/&lt;img src=x onerror=alert\(1\)&gt;/g) || []).length >= 8, (all.match(/&lt;img/g) || []).length);
  }

  group('10. 増やした項目の値の確かめ・「使わない」・削除なし');
  {
    const store = {};
    const L = await opened({ rpc: { eq_list: okList(), eq_save_event: saver(store), eq_save_field: saver(Object.fromEntries(baseData().fields.map((f) => [f.id, f]))) } });
    L.ctx.openEvent_(null, 'room:101', 'a1');
    L.el('v-place').value = 'room:101'; L.el('v-etype').value = 'repair'; L.el('v-amount').value = '0'; L.el('fx-0').value = '2026/06/12';
    let ok = await L.ctx.saveForm_(); await settle();
    t('増やした項目 date: YYYY-MM-DD でない値は保存の前に断る（RPC を送らない）', ok === false && L.rpcs('eq_save_event').length === 0 && /見積受領日/.test(L.els['d-msg'].textContent), L.els['d-msg'].textContent);
    L.el('fx-0').value = ''; L.el('v-amount').value = '-5';
    ok = await L.ctx.saveForm_(); await settle();
    t('金額が負なら保存の前に断る', ok === false && L.rpcs('eq_save_event').length === 0 && /金額/.test(L.els['d-msg'].textContent));
    L.el('v-amount').value = '1000';
    ok = await L.ctx.saveForm_(); await settle();
    t('正しい値なら保存する', ok === true && L.rpcs('eq_save_event').length === 1);
    L.ctx.closeDlg_();
    await L.ctx.toggleField_('fd2'); await settle();
    const tf = L.rpcs('eq_save_field')[0];
    t('「使わない」: eq_save_field に disabled=true を送る（名前・種類・選択肢はそのまま・書ける項目だけ）', tf && tf.args.p_row.disabled === true && tf.args.p_row.name === '緊急度' && tf.args.p_row.ftype === 'select' && tf.args.p_rev === 1
      && Object.keys(tf.args.p_row).every((k) => ['id', 'target', 'name', 'ftype', 'options', 'sort', 'disabled'].includes(k)), tf && tf.args);
    t('「使わない」の項目に値がある記録は、列と入力に値を残す（入力は読むだけ）', (() => {
      L.ctx.data.events[0].extra = { fd2: '高' };
      L.ctx.tab = 'events'; L.ctx.paintAll_();
      const h = L.els['p-events'].innerHTML;
      L.ctx.openEvent_('e1');
      return /<th scope="col">緊急度<\/th>/.test(h) && /value="高" readonly/.test(L.els['e-dlg'].innerHTML);
    })());
    L.el('v-place').value = 'room:101'; L.el('v-etype').value = 'repair'; L.el('v-amount').value = '11000';
    const n0 = L.rpcs('eq_save_event').length;
    ok = await L.ctx.saveForm_(); await settle();
    const last = L.rpcs('eq_save_event')[n0];
    t('「使わない」の項目の今の値は保存しても消えない', ok === true && last && last.args.p_row.extra.fd2 === '高', last && last.args.p_row.extra);
    {
      /* 選択肢から外した値を持つ記録を開いて保存しても、その値は消えない */
      const X = await opened({ rpc: { eq_list: okList(), eq_save_event: saver({}) } });
      X.ctx.data.fields.forEach((f) => { if (f.id === 'fd2') f.options = ['低']; });
      X.ctx.data.events[0].extra = { fd2: '高' };
      X.ctx.openEvent_('e1');
      const h = X.els['e-dlg'].innerHTML;
      const sel = /<select id="fx-1">([\s\S]*?)<\/select>/.exec(h);
      const picked = sel && /<option value="([^"]*)" selected="">/.exec(sel[1]);
      t('選択肢から外した今の値は、候補に残して選ばれた状態で開く', !!picked && picked[1] === '高' && /今は無い選択肢/.test(sel[1]), sel && sel[1]);
      X.el('v-place').value = 'room:101'; X.el('v-etype').value = 'repair'; X.el('v-amount').value = '11000'; X.el('fx-1').value = picked ? picked[1] : '';
      const okx = await X.ctx.saveForm_(); await settle();
      const sx = X.rpcs('eq_save_event')[0];
      t('選択肢から外した値を持つ記録を開いて保存すると、extra にその値が残る', okx === true && sx && sx.args.p_row.extra.fd2 === '高', sx && sx.args.p_row.extra);
    }
    t('削除の操作（eq_hard_delete・項目の削除）は画面に無い', !/eq_hard_delete/.test(S) && !/data-act="field-del/.test(S));
  }

  group('11. 添付（JPEG・PNG・PDF・10MB まで）');
  {
    const L = await opened({ rpc: { eq_list: okList(), eq_register_file: (a) => ({ ok: true, row: { id: 'fl1', event_id: a.p_event_id, name: a.p_name, mime: a.p_mime, size: a.p_size, object_key: 't1/e1/fl1.' + (a.p_mime === 'application/pdf' ? 'pdf' : 'jpg') } }), eq_remove_file: () => ({ ok: true }) } });
    L.ctx.openEvent_('e1'); await settle();
    const tr = L.log.filter((x) => x.kind === 'table' && JSON.stringify(x.ops) !== JSON.stringify([['select', 'event_id'], ['order', 'id', { ascending: true }], ['range', 0, 999]]));
    t('記録を開くと添付の台帳（eq_files）をその記録の分だけ読む（表へは書かない）', tr.length === 1 && tr[0].table === 'eq_files' && tr[0].ops.some((o) => o[0] === 'eq' && o[1] === 'event_id' && o[2] === 'e1') && !tr[0].ops.some((o) => /insert|update|delete|upsert/.test(o[0])), tr);
    await L.ctx.uploadFiles_([{ name: '架空.gif', type: 'image/gif', size: 10 }, { name: '大きい.pdf', type: 'application/pdf', size: 10485761 }]); await settle();
    t('種類違い・10MB 超えは台帳にも置き場にも送らない', L.rpcs('eq_register_file').length === 0 && L.stores().length === 0 && /JPEG・PNG・PDF/.test(L.els['d-fmsg'].textContent) && /10MB/.test(L.els['d-fmsg'].textContent));
    await L.ctx.uploadFiles_([{ name: '領収書.pdf', type: 'application/pdf', size: 2048 }]); await settle();
    const up = L.stores().find((x) => x.op === 'upload');
    t('台帳 → 置き場の順で、受け取った鍵で置く（eq-files）', L.rpcs('eq_register_file').length === 1 && up && up.bucket === 'eq-files' && up.args[0] === 't1/e1/fl1.pdf' && L.ctx.data.files.length === 1);
    const F = await opened({ rpc: { eq_list: okList(), eq_register_file: () => ({ ok: true, row: { id: 'fl2', event_id: 'e1', name: 'x.jpg', object_key: 't1/e1/fl2.jpg' } }), eq_remove_file: () => ({ ok: true }) }, storage: { upload: () => ({ data: null, error: { message: 'boom' } }) } });
    F.ctx.openEvent_('e1'); await settle();
    await F.ctx.uploadFiles_([{ name: 'x.jpg', type: 'image/jpeg', size: 100 }]); await settle();
    t('置けなかった時は台帳から外す（eq_remove_file）', F.rpcs('eq_remove_file').length === 1 && F.rpcs('eq_remove_file')[0].args.p_file_id === 'fl2' && F.ctx.data.files.length === 0);
    const btn = (fid) => ({ getAttribute: (k) => (k === 'data-fid' ? fid : null) });
    const rmCount = () => L.stores().filter((x) => x.op === 'remove').length;
    L.ctx.act_('file-del', btn('fl1')); await settle();
    t('「外す」を1回押しただけでは置き場から消さず、確認を出す（元に戻せないため・dev-principles 4）', rmCount() === 0 && L.rpcs('eq_remove_file').length === 0 && /元に戻せません/.test(L.els['d-files'].innerHTML) && /data-act="file-del-ok"/.test(L.els['d-files'].innerHTML));
    L.ctx.act_('file-del-no', btn('fl1')); await settle();
    t('確認で「やめる」を押すと何も消さず、確認も消える', rmCount() === 0 && L.ctx.data.files.length === 1 && !/元に戻せません/.test(L.els['d-files'].innerHTML));
    L.ctx.act_('file-del', btn('fl1')); await settle();
    await L.ctx.act_('file-del-ok', btn('fl1')); await settle();
    t('確認で「外す」を押すと置き場 → 台帳の順で外す', rmCount() === 1 && L.rpcs('eq_remove_file').length === 1 && L.ctx.data.files.length === 0);
  }

  group('11b. 共通 DB が ok:false を返した時');
  {
    const N = await opened({ rpc: { eq_list: okList(), eq_save_vendor: () => ({ ok: false, error: 'notfound' }) } });
    const notes = []; N.ctx.window.SUErrors = { note: (tool, e, where) => notes.push([tool, e && e.message, where]) };
    N.ctx.form = { kind: 'vendor', row: {}, rev: null, dirty: true, busy: false };
    const ok = await N.ctx.saveRow_('vendor', { name: '架空設備' }, null, []); await settle();
    t('保存しない・理由に合う言葉を出す（notfound → 読み直しを促す）', ok === false && /見つかりませんでした/.test(N.el('d-msg').textContent), [ok, N.el('d-msg').textContent]);
    t('不具合の記録（SUErrors.note）に残す（何度試しても通らない原因を見えるようにする）', notes.length === 1 && notes[0][2] === 'equip:eq_save_vendor' && /notfound/.test(notes[0][1]), notes);
  }

  group('13a. U1 どのタブからも押せる主ボタン（選んだ場所入り・3手）');
  {
    const store = {};
    const L = await opened({ rpc: { eq_list: okList(), eq_save_event: saver(store) } });
    t('主ボタン: タブ列の下に「＋ 記録を足す」「＋ 設備を足す」があり、タブの中（p-*）ではない', /<\/nav>\n    <div class="tools">[\s\S]*?<button type="button" class="btn pri" id="e-add-ev" data-act="event-new">＋ 記録を足す<\/button>\n        <button type="button" class="btn pri" id="e-add-as" data-act="asset-new">＋ 設備を足す<\/button>/.test(HTML));
    t('主ボタン: 読み込めた時は押せる', L.els['e-add-ev'].disabled === false && L.els['e-add-as'].disabled === false);
    L.ctx.act_('place', { getAttribute: (k) => (k === 'data-key' ? 'room:101' : null) });
    t('主ボタン: 図面で場所を選ぶと名前に場所を添える', L.els['e-add-ev'].textContent === '＋ 記録を足す（101）' && L.els['e-add-as'].textContent === '＋ 設備を足す（101）', [L.els['e-add-ev'].textContent, L.els['e-add-as'].textContent]);
    L.ctx.tab = 'cost'; L.ctx.paintAll_();
    L.ctx.act_('event-new', { getAttribute: () => null });
    t('主ボタン: 別のタブ（費用）から押しても、選んだ場所（101）入りの記録の窓で開く', L.ctx.form && L.ctx.form.kind === 'event' && L.ctx.form.row.place_key === 'room:101' && /<option value="room:101" selected="">/.test(L.els['e-dlg'].innerHTML));
    L.el('v-place').value = 'room:101'; L.el('v-etype').value = 'repair'; L.el('v-amount').value = '0';
    const ok = await L.ctx.saveForm_(); await settle();
    t('3手: 場所を選ぶ → 「＋ 記録を足す」→ 保存 で記録が残る', ok === true && L.rpcs('eq_save_event').length === 1 && L.rpcs('eq_save_event')[0].args.p_row.place_key === 'room:101');
    L.ctx.act_('asset-new', { getAttribute: () => null });
    t('「＋ 設備を足す」も選んだ場所で開く', L.ctx.form && L.ctx.form.kind === 'asset' && L.ctx.form.row.place_key === 'room:101');
    const N = await opened({ rpc: { eq_list: () => ({ __error: { code: 'PGRST202', message: 'not found' } }) } });
    t('主ボタン: 準備中（共通 DB に仕組みが無い）は押せない', N.els['e-add-ev'].disabled === true && N.els['e-add-as'].disabled === true);
  }

  group('13b. U2 上部の検索1つ（設備・対応の記録・予定を絞る・端末に保存しない）');
  {
    const d = () => {
      const x = baseData();
      x.vendors.push({ id: 'v2', name: '架空冷凍サービス', rev: 1 });
      x.assets.push({ id: 'a2', kind: 'facility', place_key: 'room:102', category: 'kitchen', name: '架空冷蔵庫', maker: 'レイゾウ工業', model: 'RF-9', serial: 'SN-55', vendor_id: 'v2', status: 'active', next_due: '2027-01-10', rev: 1, extra: { fa1: 'K-777' } });
      x.events.push({ id: 'e2', asset_id: 'a2', place_key: 'room:102', etype: 'cleaning', handled_on: '2026-06-01', amount: 3000, body: '架空の霜取り', rev: 1, extra: { fd2: '低' } });
      return x;
    };
    const L = await opened({ rpc: { eq_list: d } });
    t('検索の欄: type="search"・aria-label あり・見える名前（探す）・タブの外に1つだけ', (HTML.match(/type="search"/g) || []).length === 1 && /<label for="e-q">探す<\/label><input id="e-q" type="search" maxlength="100" autocomplete="off" aria-label="[^"]+"/.test(HTML));
    const q = (v) => L.ctx.onAppInput_({ target: { id: 'e-q', value: v } });
    L.ctx.tab = 'assets'; q('rf-9');
    let h = L.els['p-assets'].innerHTML;
    t('設備: 型番（大文字・小文字をそろえる）で絞る → 架空冷蔵庫だけ・1件', /架空冷蔵庫/.test(h) && !/架空エアコン/.test(h) && /「rf-9」で絞り込み中：1件/.test(h) && /data-act="q-clear"/.test(h));
    for (const [w, want] of [['SN-55', 'a2'], ['レイゾウ', 'a2'], ['架空冷凍', 'a2'], ['K-777', 'a2']]) {
      q(w); h = L.els['p-assets'].innerHTML;
      t('設備: 「' + w + '」（製造番号・メーカー・業者名・増やした項目）で ' + want + ' だけ', /data-id="a2"/.test(h) && !/data-id="a1"/.test(h));
    }
    L.ctx.tab = 'events'; q('霜取り');
    h = L.els['p-events'].innerHTML;
    t('対応の記録: 内容で絞る → 霜取りだけ', /架空の霜取り/.test(h) && !/架空の修理/.test(h));
    q('架空設備'); h = L.els['p-events'].innerHTML;
    t('対応の記録: 業者名で絞る → 架空設備の記録だけ', /架空の修理/.test(h) && !/架空の霜取り/.test(h));
    q('低'); h = L.els['p-events'].innerHTML;
    t('対応の記録: 増やした項目（選択肢）の値で絞る', /架空の霜取り/.test(h) && !/架空の修理/.test(h));
    q('架空冷蔵庫 霜'); h = L.els['p-events'].innerHTML;
    t('対応の記録: 付いている設備の名前と内容の AND', /架空の霜取り/.test(h) && !/架空の修理/.test(h));
    q('該当なしの語'); h = L.els['p-events'].innerHTML;
    t('合わない時は「検索と絞り込みに合う記録がありません」', /検索と絞り込みに合う記録がありません/.test(h) && !/<table/.test(h));
    L.ctx.tab = 'sched'; q('RF-9');
    h = L.els['p-sched'].innerHTML;
    t('予定: 設備の語で絞る → 架空冷蔵庫の予定だけ', /data-asset="a2"/.test(h) && !/data-asset="a1"/.test(h) && /2027-01-10/.test(h));
    L.ctx.act_('q-clear', {});
    h = L.els['p-sched'].innerHTML;
    t('「検索を消す」で全部に戻り、欄も空になる', L.ctx.query === '' && L.els['e-q'].value === '' && /data-asset="a1"/.test(h) && /data-asset="a2"/.test(h));
    t('検索語は端末に保存しない（書いたのは eql_ の鍵だけ・検索語の文字が無い）', L.writes.every((w) => /^eql_(tab|floor|filter|menu_due)$/.test(w[1])) && !L.writes.some((w) => /RF-9|霜取り|架空設備/.test(w[2] || '')), L.writes);
    t('検索の欄以外の入力（id が e-q でない）は受け付けない', L.ctx.onAppInput_({ target: { id: 'x', value: 'abc' } }) === false && L.ctx.query === '');
  }

  group('13c. U3 図面の印（期限切れ・修理中・凡例）と階の切替');
  {
    const d = () => {
      const x = baseData();
      x.assets[0].status = 'repairing';
      delete x.assets[0].cycle_months;   // 周期で次回予定日が今日より前にならないように（6か月の周期だと 2026-11-04 から期限切れになる。時計も 2026-11-03 に止めている）
      x.assets.push({ id: 'a2', kind: 'facility', place_key: 'room:102', category: 'kitchen', name: '架空冷蔵庫', status: 'active', next_due: '2020-01-01', rev: 1, extra: {} });
      return x;
    };
    const plan = JSON.parse(JSON.stringify(PLAN)); plan.f1.title = '本館１階（居室）'; plan.f2.title = '別館';
    const L = await opened({ rpc: { eq_list: d }, plan });
    const map = L.els['p-map'].innerHTML;
    const box = (k) => (new RegExp('<button type="button" class="pl[^"]*" style="[^"]*" data-act="place" data-key="' + k + '"[^>]*>[\\s\\S]*?</button>').exec(map) || [''])[0];
    t('修理中の設備がある部屋に「修理中」の印（文字つき・黄系）', /<span class="mk rep">修理中<\/span>/.test(box('room:101')) && !/mk over/.test(box('room:101')), box('room:101'));
    t('期限切れの予定がある部屋に「！期限切れ」の印（文字つき・赤系の枠）', /<span class="mk over">！期限切れ<\/span>/.test(box('room:102')) && /class="pl has-over"/.test(box('room:102')) && /設備 1/.test(box('room:102')), box('room:102'));
    t('印の無い箱には印を出さない（厨房）', !/class="mk/.test(box('area:f1:厨房')) && box('area:f1:厨房') !== '');
    t('図面の下に凡例（印の意味を文字で）', /<ul class="legend" aria-label="図面の印の意味">/.test(map) && /！期限切れ<\/span> 点検・清掃などの予定日を過ぎている/.test(map) && /修理中<\/span> 状態が「修理中」の設備がある/.test(map) && map.indexOf('class="legend"') > map.indexOf('class="plan"'));
    t('階の切替の名前: title から「N階」を抜く（本館１階（居室）→ 1階）・抜けなければ title のまま（別館）', /data-floor="f1" aria-pressed="true">1階<\/button>/.test(map) && /data-floor="f2" aria-pressed="false">別館<\/button>/.test(map), (map.match(/data-floor="[^<]*<\/button>/g) || []));
    t('押している切替に押した見た目（CSS の .btn[aria-pressed="true"] と ✓）', /\.btn\[aria-pressed="true"\]\{background:var\(--pri\); border-color:var\(--pri\); color:#fff\}/.test(HTML) && /\.btn\[aria-pressed="true"\]::before\{content:"✓ "\}/.test(HTML));
    t('印の色は今の色の名前だけ（新しい色コードを足さない）', /\.mk\.over\{background:var\(--ng-l\); color:var\(--ng\); border-color:var\(--ng\)\}/.test(HTML) && /\.mk\.rep\{background:var\(--warn-bg\); color:var\(--warn-tx\); border-color:var\(--warn-tx\)\}/.test(HTML));
  }

  group('13d. U7 設備のカルテ（読む画面）');
  {
    const soon = CALC.addDays(CALC.todayJST(), 10), past = CALC.addDays(CALC.todayJST(), -3);
    const d = () => {
      const x = baseData();
      Object.assign(x.assets[0], { maker: 'カクウ電機', model: 'AC-100', serial: 'SN-77', price: 98000, vendor_id: 'v1', warranty_until: soon, extra: { fa1: 'K-001' } });
      x.assets.push({ id: 'a2', kind: 'facility', place_key: 'room:102', category: 'kitchen', name: '架空冷蔵庫', status: 'active', warranty_until: past, rev: 1, extra: {} });
      x.events.push({ id: 'e3', asset_id: 'a1', place_key: 'room:101', etype: 'inspection', handled_on: '2026-08-01', amount: 5000, cancelled_at: '2026-08-02T00:00:00Z', rev: 2, extra: {} });
      x.events.push({ id: 'e4', asset_id: 'a1', place_key: 'room:101', etype: 'cleaning', handled_on: '2026-09-01', amount: 2200, body: '架空の清掃', rev: 1, extra: {} });
      return x;
    };
    const L = await opened({ rpc: { eq_list: d }, tables: { eq_files: [{ id: 'f1', event_id: 'e1' }, { id: 'f2', event_id: 'e1' }] } });
    L.ctx.act_('asset-edit', { getAttribute: (k) => (k === 'data-id' ? 'a1' : null) });
    let c = L.els['e-dlg'].innerHTML;
    t('設備の「開く」は、まずカルテ（読む画面）を出す（編集の欄は無い）', L.ctx.form && L.ctx.form.kind === 'card' && /<h2 id="e-dlg-h">架空エアコン<\/h2>/.test(c) && !/id="a-name"/.test(c));
    t('カルテ: 基本情報（メーカー・型番・製造番号・購入金額の桁区切り・購入先の業者・増やした項目）', /<dt>メーカー<\/dt><dd>カクウ電機<\/dd>/.test(c) && /<dt>型番<\/dt><dd>AC-100<\/dd>/.test(c) && /<dt>製造番号<\/dt><dd>SN-77<\/dd>/.test(c)
      && /<dt>購入金額<\/dt><dd>98,000円<\/dd>/.test(c) && /<dt>購入先の業者<\/dt><dd>架空設備<\/dd>/.test(c) && /<dt>資産番号<\/dt><dd>K-001<\/dd>/.test(c));
    t('カルテ: 状態・次回予定日', /<dt>状態<\/dt><dd>使用中<\/dd>/.test(c) && /<dt>次回予定日<\/dt><dd>/.test(c));
    t('カルテ: 保証の残り（あと10日・30日以内の印）', new RegExp('<dt>保証の残り</dt><dd>' + soon + 'まで（あと10日） <span class="tag soon">30日以内</span></dd>').test(c), (c.match(/<dt>保証の残り<\/dt><dd>[^]*?<\/dd>/) || [])[0]);
    t('カルテ: 累計費用は取り消しを除く（11,000 + 2,200 = 13,200円・2件）', /<dt>累計費用<\/dt><dd>13,200円（2件・取り消した記録を除く）<\/dd>/.test(c));
    const tl = /<div id="d-card-ev">([\s\S]*?)<\/div><div class="dlg-btns">/.exec(c);
    t('カルテ: その設備の対応の時系列（新しい順・取り消しも印つきで残す・ほかの設備の記録は出さない）', !!tl && tl[1].indexOf('data-id="e4"') < tl[1].indexOf('data-id="e3"') && tl[1].indexOf('data-id="e3"') < tl[1].indexOf('data-id="e1"') && /class="cxl"/.test(tl[1]) && /取り消し<\/span>/.test(tl[1]), tl && tl[1].slice(0, 300));
    t('カルテ: 「直す」「＋ 記録を足す」（設備・場所入り）「廃棄にする」のボタン', /data-act="asset-fix" data-id="a1">直す<\/button>/.test(c) && /data-act="event-new" data-key="room:101" data-asset="a1">＋ 記録を足す<\/button>/.test(c) && /data-act="asset-retire" data-id="a1">廃棄にする<\/button>/.test(c));
    await settle();
    const tr = L.log.filter((x) => x.kind === 'table' && JSON.stringify(x.ops) !== JSON.stringify([['select', 'event_id'], ['order', 'id', { ascending: true }], ['range', 0, 999]]));
    t('カルテ: 添付の台帳を1回だけ読む（その設備の記録の id で in・表へは書かない）', tr.length === 1 && tr[0].table === 'eq_files' && tr[0].ops.some((o) => o[0] === 'select' && o[1] === 'id,event_id')
      && tr[0].ops.some((o) => o[0] === 'in' && o[1] === 'event_id' && JSON.stringify(o[2]) === JSON.stringify(['e4', 'e3', 'e1'])) && !tr[0].ops.some((o) => /insert|update|delete|upsert/.test(o[0])), tr);
    c = L.els['d-card-ev'].innerHTML;
    t('カルテ: 記録ごとの添付の数（e1 は 2件・e4 は 添付なし）', /data-id="e1"/.test(c) && /架空設備・添付 2件/.test(c) && /2,200円・添付なし/.test(c), c.slice(0, 400));
    L.ctx.act_('asset-fix', { getAttribute: (k) => (k === 'data-id' ? 'a1' : null) });
    t('「直す」で今の編集の窓を開く', L.ctx.form && L.ctx.form.kind === 'asset' && L.ctx.form.row.id === 'a1' && /id="a-name"/.test(L.els['e-dlg'].innerHTML));
    L.ctx.closeDlg_();
    L.ctx.act_('asset-edit', { getAttribute: (k) => (k === 'data-id' ? 'a1' : null) });
    L.ctx.act_('event-new', { getAttribute: (k) => (k === 'data-key' ? 'room:101' : k === 'data-asset' ? 'a1' : null) });
    t('カルテの「＋ 記録を足す」は設備・場所が入った状態で開く', L.ctx.form && L.ctx.form.kind === 'event' && L.ctx.form.row.asset_id === 'a1' && L.ctx.form.row.place_key === 'room:101');
    L.ctx.closeDlg_();
    L.ctx.act_('asset-edit', { getAttribute: (k) => (k === 'data-id' ? 'a2' : null) });
    c = L.els['e-dlg'].innerHTML;
    t('カルテ: 保証が切れている時は「保証切れ」（何日前か）と出す・記録0件の案内', new RegExp('<dt>保証の残り</dt><dd>' + past + 'まで <span class="tag over">保証切れ</span>（3日前に終わりました）</dd>').test(c) && /この設備の記録はまだありません/.test(c));
    const E = await opened({ rpc: { eq_list: d } });
    E.ctx.db_ = () => ({ from() { const b = { select() { return b; }, in() { return b; }, then(ok, ng) { return Promise.resolve({ data: null, error: { code: 'PGRST205', message: 'x' } }).then(ok, ng); } }; return b; } });
    E.ctx.openCard_('a1'); await settle();
    t('カルテ: 添付の台帳が準備中の時は「添付の置き場は準備中」（落ちない）', /添付の置き場は準備中/.test(E.els['d-card-ev'].innerHTML) && E.ctx.cardState === 'nodb');
  }

  group('13e. U4 業者のその場の追加・直前の記録の続き');
  {
    const vstore = {}, estore = {};
    const L = await opened({ rpc: { eq_list: okList(), eq_save_vendor: saver(vstore), eq_save_event: saver(estore) } });
    L.ctx.openEvent_(null, 'room:101', 'a1');
    const f0 = L.ctx.form;
    t('業者の欄: 前に使った業者から選ぶ select と「＋ 新しい業者」', /<div class="fi" id="v-vendor-w"><label for="v-vendor">業者<\/label><select id="v-vendor"><option value="" selected="">（業者なし）<\/option><option value="v1">架空設備<\/option><\/select><button type="button" class="btn sm" data-act="vq-open" data-for="v-vendor">＋ 新しい業者<\/button><\/div>/.test(L.els['e-dlg'].innerHTML));
    L.el('v-content').value = '途中の入力'; L.ctx.onDlgInput_({ target: { id: 'v-content' } });
    L.ctx.act_('vq-open', { getAttribute: (k) => (k === 'data-for' ? 'v-vendor' : null) });
    t('「＋ 新しい業者」で、窓の中に名前の欄を出す（記録の窓は閉じない）', L.ctx.form === f0 && /<input id="d-vq-name" type="text" maxlength="80">/.test(L.els['v-vendor-w'].innerHTML) && /data-act="vq-save" data-for="v-vendor"/.test(L.els['v-vendor-w'].innerHTML));
    L.el('d-vq-name').value = '  ';
    let ok = await L.ctx.vqSave_('v-vendor'); await settle();
    t('名前が空なら保存しない（RPC を送らない）', ok === false && L.rpcs('eq_save_vendor').length === 0 && /業者の名前を入れてください/.test(L.els['d-vq-msg'].textContent));
    L.el('d-vq-name').value = '架空の新しい業者';
    L.ctx.onDlgInput_({ target: { id: 'd-vq-name' } });
    ok = await L.ctx.vqSave_('v-vendor'); await settle();
    const sv = L.rpcs('eq_save_vendor')[0];
    const nv = L.ctx.data.vendors.find((v) => v.name === '架空の新しい業者');
    t('名前だけで業者を保存する（送る項目は業者の保存と同じ6つ・新しい行）', ok === true && sv && Object.keys(sv.args.p_row).sort().join() === 'contact,disabled,field,name,note,phone' && sv.args.p_row.name === '架空の新しい業者' && sv.args.p_rev === null, sv && sv.args);
    t('保存した業者が選ばれた状態に戻り、名前の欄は閉じる', !!nv && L.el('v-vendor').value === String(nv.id) && /<option value="[^"]+" selected="">架空の新しい業者<\/option>/.test(L.els['v-vendor-w'].innerHTML) && !/d-vq-name/.test(L.els['v-vendor-w'].innerHTML));
    t('未保存の記録の入力は消さない（同じ窓・内容の欄の値のまま・保存していない印のまま）', L.ctx.form === f0 && L.el('v-content').value === '途中の入力' && L.ctx.form.dirty === true && L.rpcs('eq_save_event').length === 0);
    L.el('v-place').value = 'room:101'; L.el('v-etype').value = 'inspection'; L.el('v-amount').value = '0';
    ok = await L.ctx.saveForm_(); await settle();
    L.ctx.openEvent_(null, 'room:102');
    t('直前に保存した記録の種類・業者を、次の新しい記録の初期値にする', ok === true && L.ctx.form.row.etype === 'inspection' && L.ctx.form.row.vendor_id === nv.id && /<option value="inspection" selected="">/.test(L.els['e-dlg'].innerHTML) && /直前に保存した記録と同じにしています/.test(L.els['e-dlg'].innerHTML));
    L.ctx.closeDlg_();
    L.ctx.openEvent_('e1');
    t('今ある記録を開く時は、その記録の種類・業者のまま', L.ctx.form.row.etype === 'repair' && L.ctx.form.row.vendor_id === 'v1' && !/直前に保存した記録と同じ/.test(L.els['e-dlg'].innerHTML));
    t('直前の記録の続きは端末に保存しない（eql_ の鍵だけ）', L.writes.every((w) => /^eql_(tab|floor|filter|menu_due)$/.test(w[1])), L.writes);
    const N = await opened({ rpc: { eq_list: okList(), eq_save_vendor: () => ({ __error: { code: '500', message: 'Failed to fetch' } }) } });
    N.ctx.openAsset_(null, 'room:101');
    t('設備の窓の「購入先の業者」も同じ作り', /<div class="fi" id="a-vendor-w"><label for="a-vendor">購入先の業者<\/label>/.test(N.els['e-dlg'].innerHTML));
    N.ctx.act_('vq-open', { getAttribute: (k) => (k === 'data-for' ? 'a-vendor' : null) });
    N.el('d-vq-name').value = '架空';
    const okn = await N.ctx.vqSave_('a-vendor'); await settle();
    t('業者を保存できなかった時は理由を出し、名前の欄と記録の窓はそのまま', okn === false && /通信できませんでした/.test(N.els['d-vq-msg'].textContent) && N.ctx.form && N.ctx.form.kind === 'asset' && N.ctx.vqOpen === 'a-vendor');
    t('知らない欄の id では開かない', N.ctx.vqOpen_('x-vendor') === false);
  }

  group('13f. U5 保存していない入力を閉じる・タブを移る前の確かめ（窓の中の2段）');
  {
    const L = await opened();
    L.ctx.tab = 'map'; L.ctx.paintAll_();
    L.ctx.openEvent_(null, 'room:101');
    const f0 = L.ctx.form;
    L.el('v-content').value = '書きかけ'; L.ctx.onDlgInput_({ target: { id: 'v-content' } });
    const r1 = L.ctx.act_('dlg-close', {});
    t('閉じる: 保存していない入力がある時は閉じず、窓の中に「保存せずに閉じますか？」を出す', r1 === false && L.ctx.form === f0 && L.els['d-ask'].hidden === false && /保存せずに閉じますか？/.test(L.els['d-ask'].innerHTML)
      && /data-act="ask-no">入力に戻る<\/button>/.test(L.els['d-ask'].innerHTML) && /data-act="ask-ok">保存せずに閉じる<\/button>/.test(L.els['d-ask'].innerHTML));
    t('閉じる前の確かめの欄は保存の窓の決まった場所にある（保存のボタンの前）', /<div class="ask" id="d-ask" role="alert" hidden=""><\/div><div class="dlg-btns">/.test(L.els['e-dlg'].innerHTML));
    L.ctx.act_('ask-no', {});
    t('「入力に戻る」: 確かめを消し、入力はそのまま', L.els['d-ask'].hidden === true && L.ctx.form === f0 && L.el('v-content').value === '書きかけ' && L.ctx.askFor === null);
    const r2 = L.ctx.setTab_('cost');
    t('タブを移る: 保存していない入力がある時は移らず、同じ確かめを出す', r2 === false && L.ctx.tab === 'map' && L.els['d-ask'].hidden === false && L.ctx.askFor === 'cost');
    L.ctx.act_('ask-ok', {});
    t('「保存せずに閉じる」: 窓を閉じ、選んだタブ（費用）へ移る', L.ctx.form === null && L.ctx.tab === 'cost' && L.ls.getItem('eql_tab') === 'cost' && !L.els['p-cost'].hidden);
    L.ctx.openEvent_(null, 'room:101');
    const r3 = L.ctx.setTab_('events');
    t('保存していない入力が無い時は、確かめずに閉じて移る', r3 === true && L.ctx.form === null && L.ctx.tab === 'events');
    L.ctx.act_('asset-edit', { getAttribute: (k) => (k === 'data-id' ? 'a1' : null) });
    L.ctx.onDlgInput_({ target: { id: 'x' } });
    t('カルテ（読む画面）は入力が無いので、閉じる時に確かめない', L.ctx.act_('dlg-close', {}) === true && L.ctx.form === null);
    L.ctx.openEvent_(null, 'room:101');
    L.ctx.onDlgInput_({ target: { id: 'v-content' } });
    L.ctx.closeAsk_();
    t('Esc（窓の cancel）も同じ確かめを通る', L.ctx.form && L.els['d-ask'].hidden === false && L.ctx.askFor === '');
    t('window.confirm を使わない（入力が消える別の窓を出さない）', !/window\.confirm/.test(S));
  }

  group('13g. U6 空の時の案内（次に押すボタンつき）');
  {
    const empty = () => ({ ok: true, assets: [], events: [], vendors: [], places: [], fields: [] });
    const L = await opened({ rpc: { eq_list: empty } });
    const panel = (tb) => { L.ctx.tab = tb; L.ctx.paintAll_(); return L.els['p-' + tb].innerHTML; };
    const g = (h) => (/<div class="guide">[\s\S]*?<\/div>/.exec(h) || [''])[0];
    t('設備0件: 案内と「＋ 最初の設備を足す」', /設備はまだありません/.test(g(panel('assets'))) && /<button type="button" class="btn pri" data-act="asset-new">＋ 最初の設備を足す<\/button>/.test(g(panel('assets'))));
    t('記録0件: 案内と「＋ 最初の記録を足す」', /対応の記録はまだありません/.test(g(panel('events'))) && /<button type="button" class="btn pri" data-act="event-new">＋ 最初の記録を足す<\/button>/.test(g(panel('events'))));
    t('業者0件: 案内と「＋ 最初の業者を足す」', /業者はまだありません/.test(g(panel('vendors'))) && /<button type="button" class="btn pri" data-act="vendor-new">＋ 最初の業者を足す<\/button>/.test(g(panel('vendors'))));
    t('予定0件（設備も0件）: 案内と「＋ 設備を足す」', /予定はまだありません/.test(g(panel('sched'))) && /<button type="button" class="btn pri" data-act="asset-new">＋ 設備を足す<\/button>/.test(g(panel('sched'))));
    t('項目0件: 案内と「＋ 項目を足す」', /項目はまだありません/.test(g(panel('fields'))) && /<button type="button" class="btn pri" data-act="field-new">＋ 項目を足す<\/button>/.test(g(panel('fields'))));
    const A = await opened({ rpc: { eq_list: () => Object.assign(empty(), { assets: [{ id: 'a1', place_key: 'room:101', name: '架空', status: 'active', rev: 1 }] }) } });
    A.ctx.tab = 'sched'; A.ctx.paintAll_();
    t('予定0件（設備はある）: 周期の入れ方の案内と「設備の一覧を開く」（タブを移る）', /周期（月）/.test(A.els['p-sched'].innerHTML) && /<button type="button" class="btn pri" data-tab="assets">設備の一覧を開く<\/button>/.test(A.els['p-sched'].innerHTML));
    const N = await opened({ rpc: { eq_list: () => ({ __error: { code: 'PGRST205', message: 'x' } }) } });
    const all = allPanels(N);
    const gb = all.match(/<div class="guide">[\s\S]*?<\/div>/g) || [];
    t('準備中: 案内のボタン（足す）も押せない', gb.length >= 4 && gb.every((x) => (x.match(/data-act="[a-z-]+-new"[^>]*>/g) || []).every((b) => /disabled/.test(b))), gb.length);
  }

  group('13h. 幅 900px 未満では表を札（1件1枚・見出し：値）にする・XSS');
  {
    const L = await opened();
    L.ctx.costFy = 2026;
    const all = allPanels(L);
    const tds = all.match(/<td[^>]*>/g) || [];
    t('一覧の td は全部 data-label（札の見出し）を持つ（空の年度の1行だけ colspan）', tds.length > 20 && tds.every((x) => /^<td data-label="[^"]+"/.test(x) || /^<td colspan="3"/.test(x)), tds.filter((x) => !/data-label|colspan/.test(x)).slice(0, 3));
    const mq = /@media \(max-width:899px\)\{([\s\S]*?)\n\}/.exec(HTML);
    t('幅 899px 以下: 表を札に切り替え、見出しを td::before に出し、横に流さない', !!mq && /\.tbl,\.tbl tbody,\.tbl tr,\.tbl td\{display:block; width:100%\}/.test(mq[1]) && /\.tbl td::before\{content:attr\(data-label\)/.test(mq[1])
      && /\.tbl thead\{position:absolute; width:1px; height:1px; overflow:hidden/.test(mq[1]) && /\.tbl-wrap\{overflow-x:visible\}/.test(mq[1]));
    const d = baseData();
    d.assets[0] = Object.assign(d.assets[0], { name: BAD, maker: BAD, model: BAD, serial: BAD, note: BAD, warranty_until: BAD, extra: { fa1: BAD } });
    d.events[0] = Object.assign(d.events[0], { body: BAD, extra: { fd2: BAD } });
    d.vendors[0] = Object.assign(d.vendors[0], { name: BAD });
    d.fields[2] = Object.assign(d.fields[2], { name: BAD });
    const X = await opened({ rpc: { eq_list: () => d, eq_save_vendor: () => ({ ok: true, row: { id: 'v9', name: BAD, rev: 1 } }) }, tables: { eq_files: [{ id: 'f1', event_id: 'e1' }] } });
    X.ctx.onAppInput_({ target: { id: 'e-q', value: BAD } });
    let h = allPanels(X);
    X.ctx.openCard_('a1'); await settle(); h += X.els['e-dlg'].innerHTML + X.els['d-card-ev'].innerHTML;
    X.ctx.openEvent_(null, 'room:101'); X.ctx.vqOpen_('v-vendor'); X.el('d-vq-name').value = BAD; await X.ctx.vqSave_('v-vendor'); await settle(); h += X.els['e-dlg'].innerHTML + X.els['v-vendor-w'].innerHTML;
    X.ctx.onDlgInput_({ target: { id: 'v-content' } }); X.ctx.closeAsk_(''); h += X.els['d-ask'].innerHTML;
    t('検索語・カルテ・業者のその場の追加・確かめに <img onerror> が入っても要素が生まれない', !/<img|<script/i.test(h) && (h.match(/&lt;img src=x onerror=alert\(1\)&gt;/g) || []).length >= 8, (h.match(/<(img|script)[^>]*/gi) || []).slice(0, 3));
  }

  group('11b. 写真・PDF（2026-12-06 本人指示: 保存前にも付けられる・一覧に数・縮める判定・大きく見る）');
  {
    const store = {};
    const reg = (a) => ({ ok: true, row: { id: 'fn' + a.p_name.length, event_id: a.p_event_id, name: a.p_name, mime: a.p_mime, size: a.p_size, object_key: 't1/' + a.p_event_id + '/fn' + a.p_name.length + '.' + (a.p_mime === 'application/pdf' ? 'pdf' : 'jpg') } });
    const L = await opened({ rpc: { eq_list: okList(), eq_save_event: saver(store), eq_register_file: reg, eq_remove_file: () => ({ ok: true }) }, tables: { eq_files: [{ event_id: 'e1' }, { event_id: 'e1' }] } });
    L.ctx.tab = 'events'; L.ctx.paintAll_();
    let ev = L.els['p-events'].innerHTML;
    t('一覧: 「添付」の列に記録ごとの数（e1 は 📎 2）', /<th scope="col" class="c-att">添付<\/th>/.test(ev) && /<td data-label="添付" class="c-att"><div class="v"><span class="clip-n" aria-label="添付 2件">📎 2<\/span><\/div><\/td>/.test(ev), ev.slice(0, 200));
    t('一覧: 基準日を押すとその記録を開く（行の中の主な入口）', /<button type="button" class="lk" data-act="event-edit" data-id="e1">2026-05-03<\/button>/.test(ev));
    t('一覧: 4つの日付は入っている日だけを1行で短く出す（基準日と同じ年は 月/日）', /<span class="dts"><span>故障 5\/1<\/span><span>対応 5\/3<\/span><\/span>/.test(ev) && !/依頼 /.test(ev));
    const k = L.els['e-kpi'];
    t('いまの状況: 札を出し、押すとそのタブへ（期限切れ→予定・費用→費用）', !k.hidden && /data-tab="sched"><span class="kl">期限切れの予定<\/span>/.test(k.innerHTML) && /data-tab="cost" data-k="cost"><span class="kl">2026年度の費用<\/span><span class="kn">11,000<span class="ku">円<\/span>/.test(k.innerHTML), k.innerHTML.slice(0, 300));
    t('タブの数: 設備 1・対応の記録 1・業者 1', L.els['tc-assets'].textContent === '1' && L.els['tc-events'].textContent === '1' && L.els['tc-vendors'].textContent === '1');
    L.ctx.openEvent_(null, 'room:101', 'a1');
    let dlg = L.els['e-dlg'].innerHTML;
    t('新しい記録の窓: 保存の前でも写真・PDF の置き場所（選ぶ・ドラッグ・貼り付け）がある', /写真・PDF（現場の写真・領収書・見積書・点検票）/.test(dlg) && /<div class="drop" id="d-drop">/.test(dlg) && /data-act="file-pick"/.test(dlg) && /id="d-file" type="file"/.test(dlg) && !/記録を保存した後に/.test(dlg));
    t('カメラのボタンはタッチの端末だけ（PC では出さない）', !/data-act="file-cam"/.test(dlg));
    t('保存と閉じるは窓の下の帯（dlg-foot）にまとめる', /<div class="dlg-foot"><p class="msg" id="d-msg" role="alert"><\/p>/.test(dlg));
    await L.ctx.addFiles_([{ name: '現場.jpg', type: 'image/jpeg', size: 2048 }, { name: '大きい.pdf', type: 'application/pdf', size: 10485761 }, { name: '表.xlsx', type: 'application/vnd.ms-excel', size: 10 }]); await settle();
    t('保存前: 選んだ写真は並べるだけで、まだ送らない（台帳・置き場とも0）', L.ctx.pend.length === 1 && L.rpcs('eq_register_file').length === 0 && L.stores().length === 0 && /class="pend"/.test(L.els['d-files'].innerHTML) && /保存すると、この1件も一緒に付けます/.test(L.els['d-files'].innerHTML));
    t('保存前: 10MB を超える PDF・写真でも PDF でもない物は並べず、理由を出す', /PDF は 10MB までです/.test(L.els['d-fmsg'].textContent) && /JPEG・PNG・PDF と写真だけ/.test(L.els['d-fmsg'].textContent));
    t('保存前: 並べたら「保存していない入力」として閉じる前に確かめる', L.ctx.form.dirty === true);
    L.ctx.act_('file-view', { getAttribute: (kk) => (kk === 'data-fid' ? 'p:1' : null) });
    t('写真を押すと窓の中で大きく見られる（閉じるボタンつき）', /class="viewer"/.test(L.els['d-viewer'].innerHTML) && /<img src="blob:kakuu-1" alt="現場.jpg">/.test(L.els['d-viewer'].innerHTML) && /data-act="view-close"/.test(L.els['d-viewer'].innerHTML));
    L.ctx.act_('view-close', null);
    t('大きく見る窓を閉じる', L.els['d-viewer'].innerHTML === '' && L.ctx.viewAt === '');
    L.el('v-place').value = 'room:101'; L.el('v-asset').value = 'a1'; L.el('v-etype').value = 'inspection'; L.el('v-handled').value = '2026-11-02'; L.el('v-amount').value = '0';
    const ok = await L.ctx.saveForm_(); await settle(80);
    const se = L.rpcs('eq_save_event')[0], rg = L.rpcs('eq_register_file'), up = L.stores().filter((x) => x.op === 'upload');
    t('保存: 記録を保存してから、並べた写真を台帳 → 置き場の順で付ける', ok === true && !!se && rg.length === 1 && rg[0].args.p_event_id === 'new-1' && rg[0].args.p_mime === 'image/jpeg' && up.length === 1 && up[0].args[1] === '現場.jpg', { rg, up });
    t('保存: 全部付いたら窓を閉じ「保存しました（写真・PDF 1件）」・一覧の数も 1', L.ctx.form === null && L.toasts.some((x) => /保存しました（写真・PDF 1件）/.test(x)) && L.ctx.fileCnt['new-1'] === 1 && L.ctx.pend.length === 0, L.toasts);
    const F = await opened({ rpc: { eq_list: okList(), eq_save_event: saver({}), eq_register_file: reg, eq_remove_file: () => ({ ok: true }) }, storage: { upload: () => ({ data: null, error: { message: 'boom' } }) } });
    F.ctx.openEvent_(null, 'room:101', 'a1');
    await F.ctx.addFiles_([{ name: '領収書.pdf', type: 'application/pdf', size: 4096 }]); await settle();
    F.el('v-place').value = 'room:101'; F.el('v-etype').value = 'repair'; F.el('v-amount').value = '0';
    await F.ctx.saveForm_(); await settle(80);
    t('保存: 置けなかった時は台帳から外し、保存済みの記録の窓を開き直して理由を出す（記録は残る）', F.rpcs('eq_remove_file').length === 1 && F.ctx.form && F.ctx.form.kind === 'event' && F.ctx.form.row.id === 'new-1'
      && /記録は保存しました。/.test(F.els['d-msg'].textContent) && /領収書.pdf: 置けませんでした/.test(F.els['d-msg'].textContent), F.els['d-msg'].textContent);
    const G = await opened({ rpc: { eq_list: okList(), eq_register_file: reg } });
    G.ctx.openEvent_('e1'); await settle();
    await G.ctx.uploadFiles_([{ name: 'iPhone.HEIC', type: '', size: 4000000 }]); await settle();
    t('縮められない写真（HEIC などを読めない端末）は送らず、JPEG・PNG・PDF で付けるよう案内する', G.rpcs('eq_register_file').length === 0 && /この形式の写真は読めませんでした/.test(G.els['d-fmsg'].textContent));
    G.ctx.filter = { etype: 'repair', kind: '', place: '', vendor: 'v1', fy: '' }; G.ctx.tab = 'events'; G.ctx.paintAll_();
    t('絞り込みがある時だけ「絞り込みを外す」を出し、押すと全部外す', /data-act="f-clear"/.test(G.els['p-events'].innerHTML) && (G.ctx.act_('f-clear', null), G.ctx.filter.etype === '' && G.ctx.filter.vendor === '' && !/data-act="f-clear"/.test(G.els['p-events'].innerHTML)));
    G.ctx.closeDlg_();
    const H = await opened({ rpc: { eq_list: okList(), eq_save_event: saver({}) } });
    H.ctx.openEvent_(null, 'room:101', null);
    await H.ctx.addFiles_([{ name: BAD + '.jpg', type: 'image/jpeg', size: 100 }]); await settle();
    H.ctx.act_('file-view', { getAttribute: (kk) => (kk === 'data-fid' ? 'p:1' : null) });
    const fh = H.els['d-files'].innerHTML + H.els['d-viewer'].innerHTML;
    t('危険なファイル名も小さな絵・大きく見る窓でエスケープする', /&lt;img src=x onerror=alert\(1\)&gt;/.test(fh) && !/<img src=x/.test(fh) && !/<script>/.test(fh));
    H.ctx.act_('view-close', null);
    H.ctx.prepN = 1; H.el('v-place').value = 'room:101'; H.el('v-amount').value = '0';
    const blocked = await H.ctx.saveForm_();
    t('写真を確かめている間は保存しない（縮めた写真が黙って消えないように）', blocked === false && H.rpcs('eq_save_event').length === 0 && /確かめ終えるまで/.test(H.els['d-msg'].textContent));
    t('写真を確かめている間は閉じない', H.ctx.closeAsk_('') === false && H.ctx.form !== null);
    H.ctx.prepN = 0;
    let pv = false; const ta = { tagName: 'TEXTAREA' };
    H.ctx.onPaste_({ target: ta, clipboardData: { files: [{ name: 'x.png', type: 'image/png', size: 5 }], getData: () => '表の文字' }, preventDefault() { pv = true; } });
    t('入力欄へ文字と絵の両方を貼る時は横取りしない（文字がそのまま入る）', pv === false);
    G.ctx.closeDlg_();
    t('窓を閉じると保存前の写真と小さな絵（blob の URL）を捨てる', G.ctx.pend.length === 0 && Object.keys(G.ctx.thumbs).length === 0);
  }

  group('12. 読み込む部品の並び・CSP・作法');
  {
    const srcs = [...HTML.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    t('su-errors.js が最初の script', srcs[0] === 'su-errors.js?v=2026-12-23', srcs);
    t('su-app-gate.js・su-facility.js・equip-calc.js を読む', srcs.includes('su-app-gate.js?v=2026-12-30.2') && srcs.includes('su-facility.js?v=2026-12-30') && srcs.some((s) => /^equip-calc\.js\?v=/.test(s)), srcs);
    t('su-report.js（data-tool="設備・修繕の記録"）が </body> の直前', /<script defer src="su-report\.js\?v=2026-12-31" data-tool="設備・修繕の記録"><\/script>\n<\/body>/.test(HTML));
    t('<html lang="ja" data-su-theme> と su-theme.css', /<html lang="ja" data-su-theme>/.test(HTML) && /<link rel="stylesheet" href="su-theme\.css\?v=/.test(HTML));
    t('Content-Security-Policy の meta が <meta charset> の直後', /<meta charset="UTF-8">\n<meta http-equiv="Content-Security-Policy" data-su-csp content="/.test(HTML));
    t('SUAppGate.run(\'equip-log\'', /SUAppGate\.run\('equip-log'/.test(S));
    t('console を使わない・インラインの on〜 が無い', !/console\./.test(S) && !/[\s"']on(click|change|input|load|error)=["']/.test(HTML));
    const sets = [...S.matchAll(/localStorage\.setItem\(([^,]*)/g)].map((m) => m[1]);
    t('localStorage に書く鍵は全部 eql_ 始まりの文字列', sets.length === 4 && sets.every((k) => /^'eql_(tab|floor|filter|menu_due)'$/.test(k)), sets);
    t('施設名・事業所名を書かず、施設情報（SUFacility.officeName）から読む', /SUFacility\.officeName/.test(S));
    t('名簿を読まない（入居者の氏名の読み口を使わない）', !/getRoster|roster|resident/i.test(S));
  }

  group('14. 別の階の同じ名前の箱は別の場所（名前の箱の鍵は area:<階キー>:<名前>・2026-11-03）');
  {
    const plan = JSON.parse(JSON.stringify(PLAN));
    plan.f1.cells.push({ r: 3, c: 1, rs: 1, cs: 1, t: 'トイレ' });
    plan.f2.cells.push({ r: 2, c: 1, rs: 1, cs: 1, t: 'トイレ' });
    const store = {};
    const L = await opened({ rpc: { eq_list: okList(), eq_save_event: saver(store) }, plan });
    const side = () => (/<aside class="side cd" aria-live="polite">([\s\S]*)<\/aside>/.exec(L.els['p-map'].innerHTML) || ['', ''])[1];
    const h2 = () => (/<h2>([^<]*)<\/h2>/.exec(side()) || ['', null])[1];
    const box = (k) => (new RegExp('<button type="button" class="pl[^"]*" style="[^"]*" data-act="place" data-key="' + k + '"[^>]*>[\\s\\S]*?</button>').exec(L.els['p-map'].innerHTML) || [''])[0];
    t('1階の図面: トイレの箱の鍵は area:f1:トイレ・箱の中の文字は「トイレ」だけ（階を付けない）', /<span>トイレ<\/span>/.test(box('area:f1:トイレ')) && box('area:トイレ') === '' && box('area:f2:トイレ') === '', box('area:f1:トイレ'));
    L.ctx.act_('place', { getAttribute: (k) => (k === 'data-key' ? 'area:f1:トイレ' : null) });
    t('1階のトイレを押す: 見出しは「トイレ（1階）」・記録はまだ無い', h2() === 'トイレ（1階）' && /この場所の記録はまだありません。/.test(side()), h2());
    t('主ボタンにも「トイレ（1階）」を添える', L.els['e-add-ev'].textContent === '＋ 記録を足す（トイレ（1階））', L.els['e-add-ev'].textContent);
    L.ctx.act_('event-new', { getAttribute: () => null });
    const dlg = L.els['e-dlg'].innerHTML;
    t('記録の窓: 場所の選択肢は階ごとに別（1階のトイレを選んだ状態・2階のトイレは別の選択肢）', L.ctx.form && L.ctx.form.row.place_key === 'area:f1:トイレ'
      && /<option value="area:f1:トイレ" selected="">トイレ（1階）<\/option>/.test(dlg) && /<option value="area:f2:トイレ">トイレ（2階）<\/option>/.test(dlg) && !/value="area:トイレ"/.test(dlg));
    L.el('v-place').value = L.ctx.form.row.place_key; L.el('v-etype').value = 'cleaning'; L.el('v-amount').value = '500'; L.el('v-content').value = '架空の1階トイレ清掃';
    const ok = await L.ctx.saveForm_(); await settle();
    const se = L.rpcs('eq_save_event');
    t('保存: p_row.place_key は area:f1:トイレ', ok === true && se.length === 1 && se[0].args.p_row.place_key === 'area:f1:トイレ', se.map((x) => x.args.p_row.place_key));
    L.ctx.tab = 'map'; L.ctx.paintAll_();
    t('1階のトイレの見出し・一覧にその記録が出る', h2() === 'トイレ（1階）' && /架空の1階トイレ清掃/.test(side()), side());
    L.ctx.act_('floor', { getAttribute: (k) => (k === 'data-floor' ? 'f2' : null) });
    t('2階に切り替える: 2階のトイレの箱の鍵は area:f2:トイレ', box('area:f2:トイレ') !== '' && box('area:f1:トイレ') === '');
    L.ctx.act_('place', { getAttribute: (k) => (k === 'data-key' ? 'area:f2:トイレ' : null) });
    t('2階のトイレを押す: 見出しは「トイレ（2階）」・1階の記録は出ない', h2() === 'トイレ（2階）' && /この場所の記録はまだありません。/.test(side()) && !/架空の1階トイレ清掃/.test(side()), side());
    L.ctx.tab = 'events'; L.ctx.paintAll_();
    const ev = L.els['p-events'].innerHTML;
    t('対応の記録の一覧: 場所の列は「トイレ（1階）」・絞り込みの場所に 1階・2階のトイレが別々に並ぶ', /<td data-label="場所"><div class="v">トイレ（1階）<\/div><\/td>/.test(ev)
      && /<option value="area:f1:トイレ">トイレ（1階）<\/option>/.test(ev) && /<option value="area:f2:トイレ">トイレ（2階）<\/option>/.test(ev), (ev.match(/area:f[12]:トイレ[^<]*/g) || []));
  }

  group('15. メニューの札の件数（eql_menu_due）と「法定」の印（2026-11-13 代表者の指示・試験の今日は 2026-11-03）');
  {
    const due = (L) => { const v = L.ls.getItem('eql_menu_due'); return v == null ? null : JSON.parse(v); };
    const L = await opened();
    t('読めた時: 件数と数えた日だけを残す（a1 は 2026-11-03 が期限＝30日以内1）',
      JSON.stringify(due(L)) === JSON.stringify({ v: 1, at: '2026-11-03', eq: true, overdue: 0, soon: 1, legal: 0, find: 0, findOver: 0, fdue: [] }), due(L));
    t('残す中身に設備名・場所・業者を入れない', !L.writes.some((w) => w[1] === 'eql_menu_due' && /架空|room:|v1|a1/.test(w[2] || '')), L.writes);
    const n0 = L.writes.filter((w) => w[1] === 'eql_menu_due').length;
    L.ctx.setTab_('cost'); L.ctx.setTab_('map');
    t('件数が変わらない描き直しでは書き直さない', L.writes.filter((w) => w[1] === 'eql_menu_due').length === n0, L.writes.filter((w) => w[1] === 'eql_menu_due'));
    const PREV = JSON.stringify({ v: 1, at: '2026-11-02', eq: true, overdue: 4, soon: 0, legal: 2 });
    for (const code of ['PGRST202', '500']) {
      const N = await opened({ local: { eql_menu_due: PREV }, rpc: { eq_list: () => ({ __error: { code, message: code === '500' ? 'Failed to fetch' : 'not found' } }) } });
      t('読めない時（' + (code === '500' ? '通信の失敗' : '準備中') + '）は書かない＝前の件数を0件で上書きしない', N.ls.getItem('eql_menu_due') === PREV && !N.writes.some((w) => w[1] === 'eql_menu_due'), N.writes);
    }
    const F = await opened({ role: 'field', local: { eql_menu_due: PREV } });
    t('現場端末では数えない・書かない', F.ls.getItem('eql_menu_due') === PREV && F.writes.length === 0, F.writes);
    const LEG = { id: 'fl', target: 'asset', name: '法定点検', ftype: 'select', options: ['法定', '任意'], sort: 20, disabled: false, rev: 1 };
    const store = {};
    const S2 = await opened({ rpc: { eq_list: okList({ fields: baseData().fields.concat([LEG]) }), eq_save_asset: saver(store) } });
    const ok = await S2.ctx.saveRow_('asset', { kind: 'facility', place_key: 'room:102', category: 'fire', name: '架空消火器', status: 'active', next_due: '2026-10-01', extra: { fl: '法定' } }, null, []); await settle();
    t('保存の後に数え直す: 法定の印の設備の期限切れが「法定の期限切れ」に入る', ok === true && JSON.stringify(due(S2)) === JSON.stringify({ v: 1, at: '2026-11-03', eq: true, overdue: 1, soon: 1, legal: 1, find: 0, findOver: 0, fdue: [] }), due(S2));
    S2.ctx.openAsset_(null, 'room:101');
    const adlg = S2.els['e-dlg'].innerHTML;
    S2.el('a-name').value = '架空照明'; S2.el('a-category').value = 'electric'; S2.el('a-place').value = 'room:101'; S2.el('a-kind').value = 'facility'; S2.el('a-status').value = 'active';
    const okN = await S2.ctx.saveForm_(); await settle();
    const sN = S2.rpcs('eq_save_asset').slice(-1)[0];
    t('法定の項目は初め「（選ばない）」で、触らずに保存しても法定の印は付かない', /<select id="fx-1"><option value="" selected="">（選ばない）<\/option>/.test(adlg) && okN === true && sN && !Object.prototype.hasOwnProperty.call(sN.args.p_row.extra, 'fl'), sN && sN.args.p_row.extra);
    const id = S2.ctx.data.assets.find((x) => x.name === '架空消火器').id;
    await S2.ctx.saveRow_('asset', Object.assign({}, S2.ctx.data.assets.find((x) => x.id === id), { next_due: '2027-04-01' }), 1, []); await settle();
    t('直した後は札の件数も減る（0件の項目は 0 のまま書く）', JSON.stringify(due(S2)) === JSON.stringify({ v: 1, at: '2026-11-03', eq: true, overdue: 0, soon: 1, legal: 0, find: 0, findOver: 0, fdue: [] }), due(S2));
    L.ctx.setTab_('fields'); L.ctx.act_('ftarget', { getAttribute: (k) => (k === 'data-target' ? 'asset' : null) });
    let h = L.els['p-fields'].innerHTML;
    t('項目の設定（設備に付ける項目）: 「法定」の印の案内と「「法定」の印の項目を足す」を出す', /法定点検のある設備は、選択肢の項目で「法定」を選ぶと/.test(h) && /data-act="field-legal"/.test(h), h.slice(0, 600));
    L.ctx.act_('field-legal', { getAttribute: () => null });
    const dlg = L.els['e-dlg'].innerHTML;
    t('押すと名前「法定点検」・種類「選択肢」・選択肢「法定」を入れた「項目を足す」の窓を開く（自動では保存しない）',
      L.ctx.form && L.ctx.form.kind === 'field' && L.ctx.form.row.target === 'asset' && /value="法定点検"/.test(dlg) && /<option value="select" selected="">/.test(dlg) && /<textarea id="k-options">法定<\/textarea>/.test(dlg) && !L.rpcs('eq_save_field').length, dlg.slice(0, 800));
    L.ctx.closeDlg_();
    S2.ctx.setTab_('fields'); S2.ctx.act_('ftarget', { getAttribute: (k) => (k === 'data-target' ? 'asset' : null) });
    h = S2.els['p-fields'].innerHTML;
    t('印に使える項目がもうある時は、案内だけでボタンは出さない', /法定点検のある設備は/.test(h) && !/data-act="field-legal"/.test(h));
    L.ctx.act_('ftarget', { getAttribute: (k) => (k === 'data-target' ? 'event' : null) });
    t('対応の記録に付ける項目では案内を出さない', !/field-legal|法定点検のある設備/.test(L.els['p-fields'].innerHTML));
  }

  group('16. 点検・修繕の記録の紙（A4 横・SUPrint の evlist・2026-11-14 代表者の決定）');
  {
    const d = baseData();
    d.assets.push({ id: 'a2', kind: 'facility', place_key: 'room:102', category: 'furniture', name: BAD, status: 'active', rev: 1, extra: {} });
    d.events.push(
      { id: 'e2', asset_id: 'a1', place_key: 'room:101', etype: 'inspection', handled_on: '2026-06-01', amount: 2200, vendor_id: 'v1', body: BAD, rev: 1, extra: { fd2: BAD } },
      { id: 'e3', asset_id: 'a2', place_key: 'room:102', etype: 'repair', handled_on: '2026-07-01', amount: 5500, vendor_id: null, body: '架空の2件目の修理', rev: 1, extra: {} },
      { id: 'e4', asset_id: 'a1', place_key: 'room:101', etype: 'repair', handled_on: '2026-04-20', amount: 9999, vendor_id: 'v1', body: '架空の取り消した記録', cancelled_at: '2026-04-21T00:00:00Z', rev: 1, extra: {} });
    const L = await opened({ rpc: { eq_list: () => d } });
    let spec = null, printed = 0;
    L.ctx.window.SUPrint = { define(n, s) { if (n === 'evlist') spec = s; }, print(n) { if (n === 'evlist') printed++; }, facGate(go) { go(); return Promise.resolve(true); } };
    L.ctx.document.body.classList = { contains: () => false };
    L.ctx.definePrint_();
    t('A4 横・紙の根は #e-print・文字の大きさで収める（--ep-fs・zoom を使わない）', !!spec && spec.paper === 'A4 landscape' && spec.root === '#e-print' && spec.fit && spec.fit.cssVar === '--ep-fs' && !/zoom|transform\s*:\s*scale/.test(spec.fit.cssVar), spec && spec.fit);
    t('★Cmd/Ctrl+P では準備しない（押す前は when が偽＝今の画面の印刷は変えない）', spec && spec.when() === false);
    L.ctx.onAppInput_({ target: { id: 'e-q', value: '' } });
    const h = L.ctx.evPrintDom_().outerHTML;
    t('記録を設備ごとにまとめ、取り消した記録は載せずに件数だけを書く', (h.match(/<tr class="ep-g">/g) || []).length === 2 && !/架空の取り消した記録/.test(h) && /取り消した記録 1件は載せていません/.test(h), h.slice(0, 900));
    t('見出しに表題・施設名と印刷日の印（data-su-print-head="name date"）・期間（全期間と基準日の幅）・条件を書く', /点検・修繕の記録/.test(h) && /data-su-print-head="name date"/.test(h) && /期間：全期間（2026-05-03〜2026-07-01）/.test(h) && /条件：絞り込みなし/.test(h), h.slice(0, 600));
    t('★記録・設備名・増やした項目に <img onerror> が入っても要素が生まれない', !/<img|<script/i.test(h) && (h.match(/&lt;img src=x onerror=alert\(1\)&gt;/g) || []).length >= 3, (h.match(/<(img|script)[^>]*/gi) || []).slice(0, 3));
    L.ctx.filter.etype = 'repair'; L.ctx.filter.fy = '2026';
    const h2 = L.ctx.evPrintDom_().outerHTML;
    t('★今の画面の絞り込み（種類・年度）が紙にも効き、条件と期間を書く', !/>点検</.test(h2) && /架空の2件目の修理/.test(h2) && /条件：種類：修理/.test(h2) && /期間：2026年度（2026年4月1日〜2027年3月31日）/.test(h2), h2.slice(0, 700));
    L.ctx.filter.etype = ''; L.ctx.filter.fy = '';
    t('増やした項目が3つまでは1列 8%（紙の材料と同じ型）', (h.match(/<col class="c-x">/g) || []).length === 2 && !/<col style=/.test(h));
    for (let i = 3; i <= 6; i++) L.ctx.data.fields.push({ id: 'fx' + i, target: 'event', name: '架空の項目' + i, ftype: 'text', sort: 20 + i, disabled: false, rev: 1 });
    const h3 = L.ctx.evPrintDom_().outerHTML;
    t('増やした項目が4つ以上の時は合わせて 30% に収め、内容の列の幅を残す（6つ＝1列 5%）', (h3.match(/<col style="width:5%">/g) || []).length === 6 && !/<col class="c-x">/.test(h3), (h3.match(/<col[^>]*>/g) || []).join(''));
    L.ctx.data.fields.splice(L.ctx.data.fields.length - 4, 4);
    L.ctx.setTab_('events');
    t('ボタン「一覧を印刷（A4 横）」は対応の記録の絞り込みの段に置く（画面だけ）', /<button type="button" class="btn" data-act="ev-print">一覧を印刷（A4 横）<\/button>/.test(L.els['p-events'].innerHTML));
    L.ctx.act_('ev-print', { getAttribute: () => null }); await settle();
    t('押すと施設情報を確かめてから紙を作る（facGate → SUPrint.print）・準備できなければ印を残さない', printed === 1 && L.ctx.evPrintOn_ === false, { printed, on: L.ctx.evPrintOn_ });
    t('紙の CSS は印刷の時だけ紙の根を出す（ふだんは出さない）', /#e-print\{display:none\}/.test(HTML) && /@media print\{ body\.su-print-evlist\{background:#fff !important; padding:0 !important\} body\.su-print-evlist #e-print\{display:block; font-size:var\(--ep-fs,12px\)\} \}/.test(HTML));
  }

  group('17. 業者のその場の追加の連打の止め（2026-11-28）');
  {
    const vstore = {};
    const L = await opened({ rpc: { eq_list: okList(), eq_save_vendor: saver(vstore) } });
    L.ctx.openEvent_(null, 'room:101', 'a1');
    L.ctx.act_('vq-open', { getAttribute: (k) => (k === 'data-for' ? 'v-vendor' : null) });
    L.el('d-vq-name').value = '架空の連打の業者';
    const r = await Promise.all([L.ctx.vqSave_('v-vendor'), L.ctx.vqSave_('v-vendor')]); await settle();
    t('「業者を足して選ぶ」を2回続けて押しても業者は1件だけ（2回目は送らない）', L.rpcs('eq_save_vendor').length === 1 && L.ctx.data.vendors.filter((v) => v.name === '架空の連打の業者').length === 1 && r[0] === true && r[1] === false, { n: L.rpcs('eq_save_vendor').length, r });
    t('… 送り終えた後は送信中の印が戻る', L.ctx.vqBusy === false);
    const N = await opened({ rpc: { eq_list: okList(), eq_save_vendor: () => ({ __error: { code: '500', message: 'Failed to fetch' } }) } });
    N.ctx.openEvent_(null, 'room:101', 'a1');
    N.ctx.act_('vq-open', { getAttribute: (k) => (k === 'data-for' ? 'v-vendor' : null) });
    N.el('d-vq-name').value = '架空';
    await N.ctx.vqSave_('v-vendor'); await settle();
    t('保存できなかった時も送信中の印が戻り、押し直せる', N.ctx.vqBusy === false && N.ctx.vqOpen === 'v-vendor');
    t('送っている間はボタンも押せなくする（書けない時は押せないまま）', /vqBusy=true; vqBtn_\(id,true\)/.test(HTML) && /b\.disabled=!!on\|\|!canWrite_\(\)/.test(HTML));
  }

  group('18. 画面は部品だけで組む（HTML の文字から部品を作らない・2026-12-08 本人指示）');
  {
    const WORDS = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'DOMParser', 'createContextualFragment', 'srcdoc', 'document.write'];
    const hits = WORDS.filter((w) => HTML.indexOf(w) >= 0);
    t('★画面（equip-log.html）に innerHTML・outerHTML・insertAdjacentHTML・DOMParser・createContextualFragment・srcdoc・document.write の語が1つも無い', hits.length === 0, hits);
    t('文字から部品を作る別の道（template・esc の自作）も使わない', !/createElement\(\s*['"]template['"]/.test(S) && !/<template/i.test(HTML) && !/function esc\(/.test(S), null);
    const AMP = '架空A&B';
    const d = baseData();
    d.assets[0] = Object.assign(d.assets[0], { name: AMP, maker: AMP });
    d.events[0] = Object.assign(d.events[0], { body: AMP + 'の修理' });
    d.vendors[0] = Object.assign(d.vendors[0], { name: AMP + '設備' });
    const L = await opened({ rpc: { eq_list: () => d } });
    const once = (h) => h.indexOf('A&amp;B') >= 0 && h.indexOf('&amp;amp;') < 0 && !/A&B/.test(h);
    L.ctx.setTab_('assets'); const ha = L.els['p-assets'].innerHTML;
    L.ctx.setTab_('events'); const he = L.els['p-events'].innerHTML;
    t('★名前に & を含む架空の設備: 設備の一覧と対応の記録の一覧で A&amp;B と1回だけエスケープされる（&amp;amp; にならない）', once(ha) && once(he), [ha.slice(0, 300), he.slice(0, 300)]);
    L.ctx.openCard_('a1'); await settle(); const hc = L.els['e-dlg'].innerHTML;
    t('★… カルテでも A&amp;B と1回だけ（画面の文字は A&B のまま）', once(hc) && L.els['e-dlg'].textContent.indexOf(AMP) >= 0, hc.slice(0, 300));
    L.ctx.closeDlg_();
    const hp = L.ctx.evPrintDom_().outerHTML;
    t('★… 紙（点検・修繕の記録）でも A&amp;B と1回だけ', once(hp) && hp.indexOf(AMP.replace('&', '&amp;') + '設備') >= 0, hp.slice(0, 400));
  }

  group('19. 札から開く期限の絞り込み（?view=due）・添付の保管期間・期限を過ぎた添付を消す（2026-12-08 本人指示）');
  {
    const due3 = () => okList({ assets: baseData().assets.concat([
      { id: 'a2', kind: 'facility', place_key: 'room:102', category: 'kitchen', name: '架空冷蔵庫', status: 'active', next_due: '2026-10-01', rev: 1, extra: {} },
      { id: 'a3', kind: 'facility', place_key: 'room:103', category: 'fire', name: '架空消火栓', status: 'active', next_due: '2027-06-01', rev: 1, extra: {} }]) });
    const L = await opened({ search: '?view=due', rpc: { eq_list: due3() } });
    const hs = L.els['p-sched'].innerHTML;
    t('★?view=due で開くと予定のタブで、期限切れ（架空冷蔵庫）と30日以内（架空エアコン）だけを出し、先の予定（架空消火栓）は出さない',
      L.ctx.tab === 'sched' && /架空冷蔵庫/.test(hs) && /架空エアコン/.test(hs) && !/架空消火栓/.test(hs) && /id="s-due"/.test(hs), hs.slice(0, 400));
    const rp = L.log.filter((x) => x.kind === 'replace');
    t('★読んだら URL から ?view=due を外す（再読み込みで絞りが戻らない）', rp.length === 1 && rp[0].url === '/equip-log.html', rp);
    t('★読み込み直しても予定のタブのまま（今までの eql_tab に sched を控える・絞りの印は残さない）', L.ls.getItem('eql_tab') === 'sched' && !L.writes.some((w) => /due/.test(w[2] || '') && w[1] !== 'eql_menu_due'), L.writes);
    t('絞りは端末に残さない（新しい鍵を書かない・残すのは今までの eql_ の4つだけ）', L.writes.every((w) => ['eql_tab', 'eql_floor', 'eql_filter', 'eql_menu_due'].includes(w[1])), L.writes.map((w) => w[1]));
    L.ctx.act_('sched-all', { getAttribute: () => null });
    const ha = L.els['p-sched'].innerHTML;
    t('「全部の予定を出す」で先の予定も出て、絞りの知らせが消える', /架空消火栓/.test(ha) && !/id="s-due"/.test(ha), ha.slice(0, 300));
    const N = await opened({ rpc: { eq_list: due3() } });
    N.ctx.setTab_('sched');
    t('?view=due が無い時は今までどおり全部の予定（URL も触らない）', /架空消火栓/.test(N.els['p-sched'].innerHTML) && !N.log.some((x) => x.kind === 'replace'));
    const M = await opened({ search: '?view=dues', rpc: { eq_list: due3() } });
    M.ctx.setTab_('sched');
    t('似た名前（?view=dues）では絞らない', /架空消火栓/.test(M.els['p-sched'].innerHTML) && !M.log.some((x) => x.kind === 'replace'));
    const D = await opened({ search: '?view=due', rpc: { eq_list: due3() } });
    D.ctx.setTab_('assets'); D.ctx.setTab_('sched');
    t('別のタブへ移ったら絞りを外す', /架空消火栓/.test(D.els['p-sched'].innerHTML));
    const F = await opened({ role: 'field', search: '?view=due' });
    t('現場端末では ?view=due でも通信0', F.rpcs().length === 0);
  }
  {
    const set = (o) => () => Object.assign({ ok: true, file_keep_years: 5, rev: 2, admin: true }, o || {});
    const A = await opened({ rpc: { eq_list: okList(), eq_settings_get: set() } });
    A.ctx.setTab_('fields'); await settle();
    let h = A.els['p-fields'].innerHTML;
    t('★項目の設定のタブに「添付の保管期間」を出す（管理者: 年数の選ぶ欄・保存・期限を過ぎた添付を見る）',
      /添付の保管期間/.test(h) && /廃棄してから 5 年/.test(h) && /<select id="k-years">/.test(h) && /data-act="keep-save"/.test(h) && /data-act="retain-open"/.test(h) && A.rpcs('eq_settings_get').length === 1, h.slice(-900));
    const B = await opened({ rpc: { eq_list: okList(), eq_settings_get: set({ admin: false }) } });
    B.ctx.setTab_('fields'); await settle();
    h = B.els['p-fields'].innerHTML;
    t('管理者でない時は今の年数だけを出し、選ぶ欄・消す一覧のボタンは出さない', /廃棄してから 5 年/.test(h) && !/k-years|retain-open|keep-save/.test(h) && /管理者（2段階認証まで済んだログイン）だけ/.test(h));
    t('… 管理者でない時は一覧を開けない', (await B.ctx.openRetain_()) === false && !B.rpcs('eq_file_retain_list').length);
    const C = await opened({ rpc: { eq_list: okList(), eq_settings_get: () => ({ __error: { code: 'PGRST202', message: 'not found' } }) } });
    C.ctx.setTab_('fields'); await settle();
    t('仕組みがまだ無い時は「準備中」', /準備中：添付の保管期間の仕組み/.test(C.els['p-fields'].innerHTML));
    const E = await opened({ rpc: { eq_list: okList(), eq_settings_get: set({ file_keep_years: null }) } });
    E.ctx.setTab_('fields'); await settle();
    t('年数を決めていない時は「期限を過ぎた添付を見る」を押せない', /まだ決めていません/.test(E.els['p-fields'].innerHTML) && /data-act="retain-open" disabled=""/.test(E.els['p-fields'].innerHTML), E.els['p-fields'].innerHTML.slice(-600));
    /* 保存: 競合・正しい保存・崩れた値 */
    /* 偽の共通 DB は版と年数を覚え、読み直し（eq_settings_get）でも今の値を返す */
    let kdb = { file_keep_years: 5, rev: 2 };
    const K = await opened({ rpc: { eq_list: okList(), eq_settings_get: () => Object.assign({ ok: true, admin: true }, kdb), eq_settings_put: (a) => {
      if (a.p_rev === 2) { kdb = { file_keep_years: 3, rev: 4 }; return { ok: false, conflict: true, file_keep_years: 3, rev: 4 }; }
      kdb = { file_keep_years: a.p_years, rev: a.p_rev + 1 }; return { ok: true, file_keep_years: a.p_years, rev: a.p_rev + 1 }; } } });
    K.ctx.setTab_('fields'); await settle();
    K.el('k-years').value = '7';
    const r1 = await K.ctx.saveKeep_();
    t('★他で直されていた時（版が違う）は保存せず、今の年数（3年）に描き直して知らせる', r1 === false && K.ctx.keep.years === 3 && K.ctx.keep.rev === 4 && /他で年数が直されました/.test(K.els['e-msg'].textContent), K.els['e-msg'].textContent);
    t('★競合の答えに耐用年数が無い時は設定を読み直す（版だけ進めて古い耐用年数で上書きしないため・反証レビュー 2026-12-12）', K.rpcs('eq_settings_get').length >= 2, K.rpcs('eq_settings_get').length);
    await settle();
    t('… 読み直しで描き直した後も「他で年数が直されました」の知らせは残る', /他で年数が直されました/.test(K.els['e-msg'].textContent), K.els['e-msg'].textContent);
    K.el('k-years').value = '7';
    const r2 = await K.ctx.saveKeep_();
    const sp = K.rpcs('eq_settings_put').slice(-1)[0];
    t('… 読み直した版で保存すると 7 年になる（送るのは年数と版だけ）', r2 === true && K.ctx.keep.years === 7 && JSON.stringify(sp.args) === JSON.stringify({ p_years: 7, p_rev: 4 }), sp && sp.args);
    /* ★保存できた時も、答えに耐用年数が無ければ設定を読み直す（耐用年数の窓が古い値と新しい版で開かないため・反証レビュー 2026-12-12） */
    { let ldb = { file_keep_years: 5, rev: 2, life_years: { aircon: { years: 13, basis: '架空' } } };
      const L = await opened({ rpc: { eq_list: okList(), eq_settings_get: () => Object.assign({ ok: true, admin: true }, ldb), eq_settings_put: (a) => {
        ldb = { file_keep_years: a.p_years, rev: a.p_rev + 1, life_years: { aircon: { years: 15, basis: '他で直した' } } }; return { ok: true, file_keep_years: a.p_years, rev: a.p_rev + 1 }; } } });
      L.ctx.setTab_('fields'); await settle();
      const g0 = L.rpcs('eq_settings_get').length;
      L.el('k-years').value = '7';
      const rk = await L.ctx.saveKeep_(); await settle();
      t('★保管年数を保存できた後に設定を読み直し、耐用年数の窓には今の値（15・版 3）が入る', rk === true && L.rpcs('eq_settings_get').length === g0 + 1 && L.ctx.keep.life.aircon.years === 15 && L.ctx.keep.rev === 3 && L.ctx.keep.years === 7, [L.rpcs('eq_settings_get').length, L.ctx.keep]); }
    K.el('k-years').value = '';
    const r3 = await K.ctx.saveKeep_();
    t('「決めない」は null で送る', r3 === true && K.rpcs('eq_settings_put').slice(-1)[0].args.p_years === null && K.ctx.keep.years === null);
    K.el('k-years').value = '31';
    const n0 = K.rpcs('eq_settings_put').length;
    t('31年など範囲の外は送らない', (await K.ctx.saveKeep_()) === false && K.rpcs('eq_settings_put').length === n0 && /1〜30 年/.test(K.els['e-msg'].textContent));
  }
  {
    const U = (n) => '00000000-0000-4000-8000-00000000000' + n;
    const KEY = (n) => U(1) + '/' + U(2) + '/' + U(n) + '.jpg';
    const file = (n, o) => Object.assign({ id: 'f' + n, rev: 1, event_id: 'e1', name: '架空写真' + n + '.jpg', mime: 'image/jpeg', size: 10, object_key: KEY(n), asset_id: 'a1', asset_name: '架空エアコン', retired_on: '2020-01-01', added_on: '2020-01-02', until: '2025-01-01' }, o || {});
    let listed = [file(3), file(4), file(5)];
    const purge = (a) => {
      const n = a.p_file_id.slice(1);
      if (a.p_check) return n === '5' ? { ok: false, conflict: true } : { ok: true, checked: true, object_key: KEY(n) };
      if (n === '4') return { ok: false, error: 'still_there' };
      listed = listed.filter((x) => x.id !== a.p_file_id);
      return { ok: true, deleted: 1 };
    };
    const R = await opened({ rpc: {
      eq_list: okList({ files: [] }), eq_settings_get: () => ({ ok: true, file_keep_years: 5, rev: 2, admin: true }),
      eq_file_retain_list: () => ({ ok: true, years: 5, today: '2026-11-03', files: listed.concat([{ id: 'bad', rev: 1, object_key: '../x' }]), total: listed.length + 1, undated: 2 }),
      eq_file_purge: purge } });
    R.ctx.setTab_('fields'); await settle();
    await R.ctx.openRetain_(); await settle();
    const hb = R.els['rt-body'].innerHTML, hf = R.els['rt-foot'].innerHTML;
    t('★一覧: 期限を過ぎた3件を消せる日の順に出し、初めから全部に✔︎（形の合わない1件は出さない・廃棄日の無い2件は知らせる）',
      (hb.match(/class="rt-ck"/g) || []).length === 3 && (hb.match(/checked=""/g) || []).length === 3 && /形の合わない添付が 1 件/.test(hb) && /廃棄日の入っていない廃棄済みの設備の添付が 2 件/.test(hb) && /選んだ添付を消す（3件）/.test(hf), hb.slice(0, 600));
    t('一覧の文字はエスケープ（部品で組む）', !/<script/.test(hb));
    await R.ctx.retainDel_();
    t('★1回目の「消す」では消さずに確かめの文を出す（元に戻せないので2段）', !R.rpcs('eq_file_purge').length && /選んだ 3 件の写真・PDF を消します/.test(R.els['rt-foot'].innerHTML), R.els['rt-foot'].innerHTML);
    const ok = await R.ctx.retainDel_(); await settle();
    const seq = R.log.filter((x) => (x.kind === 'rpc' && x.name === 'eq_file_purge') || (x.kind === 'storage' && x.op === 'remove')).map((x) => x.kind === 'rpc' ? (x.args.p_check ? 'check:' : 'purge:') + x.args.p_file_id : 'remove:' + x.args[0][0].slice(-6));
    t('★2回目で1件ずつ: 確かめ → 置き場の中身を消す → 記録を消す の順（競合の1件は中身を消さない）',
      ok === true && JSON.stringify(seq) === JSON.stringify(['check:f3', 'remove:03.jpg', 'purge:f3', 'check:f4', 'remove:04.jpg', 'purge:f4', 'check:f5']), seq);
    const m = R.els['d-msg'].textContent;
    t('… 消せた数と消さなかった理由を出す（置き場の中身を消せなかった・他で直された）', /1件を消しました。消さなかった添付が 2 件/.test(m) && /置き場の中身を消せなかったため/.test(m) && /他で直されたため/.test(m), m);
    t('… 消した後に一覧を読み直す（残りは2件）', R.rpcs('eq_file_retain_list').length === 2 && (R.els['rt-body'].innerHTML.match(/class="rt-ck"/g) || []).length === 2);
    t('… 消している間は窓を閉じられないように busy にし、終わったら外す', R.ctx.form && R.ctx.form.busy === false);
    R.ctx.closeDlg_();
    /* 置き場の名前が合わない答えは中身を消さない */
    const W = await opened({ rpc: { eq_list: okList(), eq_settings_get: () => ({ ok: true, file_keep_years: 5, rev: 2, admin: true }),
      eq_file_retain_list: () => ({ ok: true, years: 5, files: [file(6)], total: 1, undated: 0 }),
      eq_file_purge: (a) => (a.p_check ? { ok: true, checked: true, object_key: KEY(7) } : { ok: true, deleted: 1 }) } });
    W.ctx.setTab_('fields'); await settle(); await W.ctx.openRetain_(); await settle();
    await W.ctx.retainDel_(); await W.ctx.retainDel_(); await settle();
    t('★確かめの答えの置き場の名前が一覧と違う時は、置き場も記録も消さない', !W.stores().some((x) => x.op === 'remove') && W.rpcs('eq_file_purge').length === 1 && /置き場の名前が合わない/.test(W.els['d-msg'].textContent), W.els['d-msg'].textContent);
  }
  {
    const store = {};
    const RET = { id: 'a9', kind: 'facility', place_key: 'room:101', category: 'aircon', name: '架空古エアコン', status: 'retired', retired_on: '2024-03-01', rev: 1, extra: {} };
    const S = await opened({ rpc: { eq_list: okList({ assets: baseData().assets.concat([RET]) }), eq_save_asset: saver(Object.assign(store, { a9: RET })) } });
    S.ctx.openAsset_('a9'); await settle();
    const dh = S.els['e-dlg'].innerHTML;
    t('★廃棄した設備の「直す」の窓に廃棄日の欄（今の廃棄日入り）を出す', /id="a-retired"/.test(dh) && /value="2024-03-01"/.test(dh), dh.slice(0, 300));
    S.ctx.openAsset_('a1'); // 開いている窓があるので開かない
    S.ctx.closeDlg_();
    S.ctx.openAsset_('a1'); await settle();
    t('使っている設備の窓には廃棄日の欄を出さない', !/id="a-retired"/.test(S.els['e-dlg'].innerHTML));
    S.ctx.closeDlg_();
  }

  {
    /* 反証レビュー 2026-12-09 の指摘で足した: ✔︎を外した添付は消さない・消している間は閉じない・一覧のエスケープ・ほかの失敗の道 */
    const U = (n) => '00000000-0000-4000-8000-00000000000' + n;
    const KEY = (n) => U(1) + '/' + U(2) + '/' + U(n) + '.jpg';
    const file = (n, o) => Object.assign({ id: 'f' + n, rev: 1, event_id: 'e1', name: '架空写真' + n + '.jpg', mime: 'image/jpeg', size: 10, object_key: KEY(n), asset_id: 'a1', asset_name: '架空エアコン', retired_on: '2020-01-01', added_on: '2020-01-02', until: '2025-01-01' }, o || {});
    const setOk = () => ({ ok: true, file_keep_years: 5, rev: 2, admin: true });
    const mk = async (files, purge, storage) => {
      const X = await opened({ storage, rpc: { eq_list: okList({ files: [] }), eq_settings_get: setOk,
        eq_file_retain_list: () => ({ ok: true, years: 5, files: files(), total: files().length, undated: 0 }), eq_file_purge: purge } });
      X.ctx.setTab_('fields'); await settle(); await X.ctx.openRetain_(); await settle();
      return X;
    };
    const seqOf = (X) => X.log.filter((x) => (x.kind === 'rpc' && x.name === 'eq_file_purge') || (x.kind === 'storage' && x.op === 'remove')).map((x) => x.kind === 'rpc' ? (x.args.p_check ? 'check:' : 'purge:') + x.args.p_file_id : 'remove');
    const okPurge = (a) => (a.p_check ? { ok: true, checked: true, object_key: KEY(a.p_file_id.slice(1)) } : { ok: true, deleted: 1 });
    const sel = (id, on) => ({ target: { getAttribute: (k) => (k === 'data-act-change' ? 'rt-sel' : k === 'data-id' ? id : null), checked: on } });
    let closed = null;
    const S = await mk(() => [file(3), file(4), file(5)], (a) => { if (closed === null) closed = S.ctx.closeAsk_(); return okPurge(a); });
    S.ctx.onChange_(sel('f4', false));
    t('★✔︎を外すと選んだ数が減る（2件）', /選んだ添付を消す（2件）/.test(S.els['rt-foot'].innerHTML), S.els['rt-foot'].innerHTML);
    await S.ctx.retainDel_(); await S.ctx.retainDel_(); await settle();
    t('★✔︎を外した添付（f4）は確かめも消しもしない', JSON.stringify(seqOf(S)) === JSON.stringify(['check:f3', 'remove', 'purge:f3', 'check:f5', 'remove', 'purge:f5']), seqOf(S));
    t('★消している間は窓を閉じられない（closeAsk_ が false・窓は開いたまま）', closed === false && S.ctx.form && S.ctx.form.kind === 'retain', closed);
    S.ctx.onChange_(sel('f3', false));
    const A = await mk(() => [file(3)], okPurge);
    await A.ctx.retainDel_(); A.ctx.onChange_(sel('f3', false));
    t('確かめの文を出した後に✔︎を変えると、確かめの段は外れる（次の1回では消さない）', !/rt-del-no/.test(A.els['rt-foot'].innerHTML));
    await A.ctx.retainDel_();
    t('… 何も選んでいなければ消さずに「選んでください」', !A.rpcs('eq_file_purge').length && /消す添付を選んでください/.test(A.els['d-msg'].textContent));
    const E = await mk(() => [file(6, { name: BAD, asset_name: BAD })], okPurge);
    const he = E.els['rt-body'].innerHTML;
    t('★一覧の設備名・添付の名前に危ない文字があってもタグにならない（エスケープされた文字で出る）', !/<img|<script/.test(he) && /&lt;img src=x onerror=alert\(1\)&gt;/.test(he), he.slice(0, 500));
    const G = await mk(() => [file(7)], okPurge, { remove: () => ({ data: null, error: { message: 'storage down' } }) });
    await G.ctx.retainDel_(); await G.ctx.retainDel_(); await settle();
    t('★置き場の中身を消せなかった時は記録を消さない（2回目の eq_file_purge を呼ばない）', JSON.stringify(seqOf(G)) === JSON.stringify(['check:f7', 'remove']) && /消さなかった添付が 1 件/.test(G.els['d-msg'].textContent), [seqOf(G), G.els['d-msg'].textContent]);
    const H = await mk(() => [file(8), file(9)], (a) => (a.p_file_id === 'f8' ? { ok: true, deleted: 0 } : { ok: false, error: 'not_expired', gone: true }));
    await H.ctx.retainDel_(); await H.ctx.retainDel_(); await settle();
    t('もう無い（確かめで deleted 0）は消せた数に入れ、置き場は触らない／期限前に戻って中身が無い時は「外す」の案内', JSON.stringify(seqOf(H)) === JSON.stringify(['check:f8', 'check:f9']) && /1件を消しました/.test(H.els['d-msg'].textContent) && /中身はもう消えています/.test(H.els['d-msg'].textContent), [seqOf(H), H.els['d-msg'].textContent]);
  }
  {
    /* 廃棄日の確かめ（collectAsset_）。窓の欄の値は偽の部品に直に入れる */
    const RET = { id: 'a9', kind: 'facility', place_key: 'room:101', category: 'aircon', name: '架空古エアコン', status: 'retired', retired_on: '2024-03-01', rev: 1, extra: {} };
    const run = async (v) => {
      const store = { a9: Object.assign({}, RET) };
      const S = await opened({ rpc: { eq_list: okList({ assets: baseData().assets.concat([RET]) }), eq_save_asset: saver(store) } });
      S.ctx.openAsset_('a9'); await settle();
      S.el('a-name').value = '架空古エアコン'; S.el('a-category').value = 'aircon'; S.el('a-place').value = 'room:101'; S.el('a-kind').value = 'facility'; S.el('a-status').value = 'retired';
      S.el('a-retired').value = v;
      const ok = await S.ctx.saveForm_(); await settle();
      const sa = S.rpcs('eq_save_asset').slice(-1)[0];
      return { ok, row: sa && sa.args.p_row, msg: S.els['d-msg'].textContent };
    };
    for (const v of ['2099-01-01', '1999-12-31', '2026-11-04']) {
      const r = await run(v);
      t('★廃棄日 ' + v + '（2000-01-01〜今日の外）は保存しない', r.ok === false && !r.row && /廃棄日は 2000年1月1日〜今日/.test(r.msg), r);
    }
    let r = await run('2024-03-01');
    t('★廃棄日を変えていない保存は今までと同じ形（retired_on を送らない）', r.ok === true && r.row && !Object.prototype.hasOwnProperty.call(r.row, 'retired_on'), r.row);
    r = await run('2025-05-05');
    t('変えた時だけ送る', r.ok === true && r.row && r.row.retired_on === '2025-05-05', r.row);
    r = await run('2026-11-03');
    t('今日の日付は送れる', r.ok === true && r.row && r.row.retired_on === '2026-11-03', r.row);
    r = await run('');
    t('空にした時は null を送る（期限を数えなくなる）', r.ok === true && r.row && r.row.retired_on === null, r.row);
  }

  group('Y. 年間の計画と耐用年数（2026-12-12 本人指示）');
  {
    t('タブ「年間の計画」を予定の次に置き、受け皿の区画がある', /id="t-sched"[\s\S]*?id="t-plan" data-tab="plan" aria-controls="p-plan">年間の計画<\/button>\s*<button[^>]*id="t-cost"/.test(HTML) && /<section class="cd" id="p-plan" role="tabpanel" aria-labelledby="t-plan" hidden><\/section>/.test(HTML));
    t('紙は SUPrint の yplan（A4 横・文字の大きさで収める・押した時だけ作る）', /define\('yplan',\{label:'設備の年間の計画',paper:'A4 landscape'[^}]*root:'#e-print',\s*fit:\{mode:'height',cssVar:'--ep-fs',base:11,min:7/.test(HTML) && /when:function\(\)\{ return ypPrintOn_&&view==='app'; \}/.test(HTML)
      && /body\.su-print-yplan #e-print\{display:block/.test(HTML));
    const LIFE = { aircon: { years: 1, basis: '架空の資料 第2版 5ページ' } };
    const set = (o) => () => Object.assign({ ok: true, file_keep_years: 5, rev: 2, admin: true, life_years: LIFE }, o || {});
    const P = await opened({ rpc: { eq_list: okList(), eq_settings_get: set() } });
    P.ctx.setTab_('plan'); await settle();
    let h = P.els['p-plan'].innerHTML;
    t('開くと今の年度（2026年度）・12 か月（4月〜3月）と合計の列', /<option value="2026" selected="">2026年度/.test(h) && /<th scope="col" class="num">4月<\/th>[\s\S]*<th scope="col" class="num">3月<\/th><th scope="col" class="num">合計<\/th>/.test(h)
      && (h.match(/<th scope="col" class="num">\d+月<\/th>/g) || []).length === 12, h.slice(0, 1200));
    t('点検の予定: 周期6か月の架空エアコンは最後の記録（5/3）から 11月3日に出る', /data-label="11月" class="yp-names"><ul class="yp-ul"><li>3日 架空エアコン<\/li>/.test(h), h.match(/data-label="11月"[^]*?<\/td>/));
    t('費用: 5月の実績 11,000円・前年度の修理が無いので修理の見込みは 0円', /<tr class="yp-strong"><th scope="row">実績（取り消しを除く全部の記録）<\/th><td data-label="4月" class="num yp-zero">0円<\/td><td data-label="5月" class="num">11,000円<\/td>/.test(h), h.match(/実績（[^]*?<\/tr>/));
    t('値の無い月（0円・—）には yp-zero の印（iPhone・iPad 縦では隠す）・値のある月には付けない', /<td data-label="4月" class="num yp-zero">0円/.test(h) && /<td data-label="5月" class="num">11,000円/.test(h) && HTML.split('\n').some((l) => l.startsWith('@media (max-width:899px)') && l.includes('.yp-t td.yp-zero{display:none}')));
    t('更新が近い設備: 購入日 2026-04-10＋1年＝2027-04-10（来年度）と根拠の資料を出す', /2027-04-10/.test(h) && /来年度/.test(h) && /架空の資料 第2版 5ページ/.test(h) && /<h3 id="yp-renew-h">更新が近い設備<\/h3>/.test(h));
    t('耐用年数は設定の答え（eq_settings_get）を1回だけ読む', P.rpcs('eq_settings_get').length === 1);
    t('年度・事業所の選びは端末に残さない（残すのはタブだけ）', P.writes.every((w) => w[1] === 'eql_tab' || w[1] === 'eql_menu_due') && P.ls.getItem('eql_tab') === 'plan', P.writes);
    P.ctx.onChange_({ target: { getAttribute: (k) => (k === 'data-act-change' ? 'yp-fy' : null), value: '2027' } });
    h = P.els['p-plan'].innerHTML;
    t('年度を 2027 に変えると、更新の目安（2027-04-10）が「この年度」になる', P.ctx.ypFy === 2027 && /この年度/.test(h) && /<option value="2027" selected="">/.test(h));
    P.ctx.onChange_({ target: { getAttribute: (k) => (k === 'data-act-change' ? 'yp-kind' : null), value: 'visit' } });
    t('事業所を訪問に絞ると施設の設備は出ない・知らない値は全部に戻す', P.ctx.ypKind === 'visit' && !/架空エアコン/.test(P.els['p-plan'].innerHTML));
    P.ctx.onChange_({ target: { getAttribute: (k) => (k === 'data-act-change' ? 'yp-kind' : null), value: 'x<y' } });
    t('… 知らない値は全部', P.ctx.ypKind === '');
    const pr = P.ctx.ypPrintDom_().outerHTML;
    t('紙: 題・施設名と印刷日の印・年度と事業所・月の表・更新の表（名前つき）', /設備の年間の計画/.test(pr) && /data-su-print-head="name date"/.test(pr) && /2027年度（2027-04-01〜2028-03-31）　事業所：全部/.test(pr) && /class="ep-t yp-pt"/.test(pr) && /class="ep-t yp-prt"/.test(pr), pr.slice(0, 800));
    t('紙: 画面だけのボタン・札（tag）は入れない', !/<button/.test(pr) && !/class="tag/.test(pr));
    /* 設備が多い時、紙の月の欄は名前を4件まで・年度の前から残る予定は8件まで（残りは「ほか n件」）。画面は全部（2026-12-12 設備40台で紙が3枚になったため） */
    { const six = Array.from({ length: 6 }, (_, i) => ({ asset_id: 'zz' + i, date: '2026-05-0' + (i + 1) }));
      const cell = (names) => { const r = P.ctx.ypMonthCell_({ cell: (m) => m.plan }, { plan: six }, names); return typeof r === 'string' ? r : r.outerHTML; };
      t('紙の月の欄は4件まで出し「ほか 2件」・画面（true）は6件全部', (cell(4).match(/<li>/g) || []).length === 5 && /<li>ほか 2件<\/li>/.test(cell(4)) && (cell(true).match(/<li>/g) || []).length === 6 && !/ほか/.test(cell(true)), cell(4));
      const nt = (cap) => P.ctx.ypNotes_({ carry: Array.from({ length: 10 }, (_, i) => ({ asset_id: 'zz' + i, due: '2026-01-0' + (i % 9 + 1) })), total: {}, noBought: 0 }, cap)[0];
      t('紙の年度の前から残る予定は8件まで「・ほか 2件」・画面は10件全部', /10件あります/.test(nt(8)) && /・ほか 2件）/.test(nt(8)) && (nt(8).match(/2026-01-/g) || []).length === 8 && (nt().match(/2026-01-/g) || []).length === 10 && !/ほか/.test(nt()), nt(8)); }

    const O = await opened({ rpc: { eq_list: okList(), eq_settings_get: () => ({ ok: true, file_keep_years: 5, rev: 2, admin: true }) } });
    O.ctx.setTab_('plan'); await settle();
    t('★耐用年数の仕組みがまだ無い共通 DB（答えに life_years が無い）: 月の表は出し、更新の欄は「準備中」', /準備中：耐用年数の仕組み/.test(O.els['p-plan'].innerHTML) && /yp-t/.test(O.els['p-plan'].innerHTML));
    O.ctx.setTab_('fields'); await settle();
    t('… 項目の設定でも「準備中」で、直すボタンを出さない', /準備中：耐用年数の仕組み/.test(O.els['p-fields'].innerHTML) && !/data-act="life-edit"/.test(O.els['p-fields'].innerHTML) && O.ctx.openLife_() === false);
    const Z = await opened({ rpc: { eq_list: okList(), eq_settings_get: set({ life_years: {} }) } });
    Z.ctx.setTab_('plan'); await settle();
    t('耐用年数を決めていない時は案内と「耐用年数を決める」（項目の設定へ）', /耐用年数をまだ決めていません/.test(Z.els['p-plan'].innerHTML) && /data-tab="fields"[^>]*>耐用年数を決める/.test(Z.els['p-plan'].innerHTML));
    const Q = await opened({ rpc: { eq_list: okList(), eq_settings_get: () => ({ __error: { code: 'XX000', message: 'boom' } }) } });
    Q.ctx.setTab_('plan'); await settle();
    t('読めなかった時は「読み直す」を出す（月の表は出す）', /耐用年数を読み込めませんでした/.test(Q.els['p-plan'].innerHTML) && /data-act="keep-reload"/.test(Q.els['p-plan'].innerHTML) && /yp-t/.test(Q.els['p-plan'].innerHTML));
    { const pq = Q.ctx.ypPrintDom_().outerHTML;
      t('★読めなかった時の紙は「読み込めなかったため載せていません」（「決めていない」と書かない・反証レビュー 2026-12-12）', /耐用年数を読み込めなかったため載せていません/.test(pq) && !/耐用年数を決めていないため/.test(pq)); }

    /* 耐用年数を直す（窓・保存・競合・形の確かめ） */
    let life = { aircon: { years: 13, basis: '架空の資料' }, zzz: { years: 4, basis: '' } };
    const put = (a) => (a.p_rev === 2 ? { ok: false, conflict: true, life_years: { aircon: { years: 15, basis: '他で直した' } }, file_keep_years: 6, rev: 5 } : (life = a.p_life, { ok: true, life_years: a.p_life, file_keep_years: 6, rev: a.p_rev + 1 }));
    const S = await opened({ rpc: { eq_list: okList(), eq_settings_get: set({ life_years: life }), eq_life_put: put } });
    S.ctx.setTab_('fields'); await settle();
    h = S.els['p-fields'].innerHTML;
    t('項目の設定: 「耐用年数（設備の種類ごと）」に 10 種類の年数と根拠を並べ、決めていない種類は「決めていない」', /耐用年数（設備の種類ごと）/.test(h) && /data-label="耐用年数" class="num"><div class="v">13年/.test(h) && /架空の資料/.test(h) && (h.match(/決めていない/g) || []).length === 9 && /data-act="life-edit"/.test(h), h.slice(-1500));
    t('… 耐用年数は保管期間の前に出す', h.indexOf('耐用年数（設備の種類ごと）') < h.indexOf('添付の保管期間'));
    S.ctx.act_('life-edit', { getAttribute: () => null });
    const dl = S.els['e-dlg'].innerHTML;
    t('窓: 10 種類それぞれに年数と根拠の資料の欄（ラベルつき・今の値入り）', (dl.match(/<fieldset class="lf">/g) || []).length === 10 && /<label for="lf-y-0">耐用年数（年）<\/label><input id="lf-y-0" type="text" value="13" inputmode="numeric"/.test(dl) && /<textarea id="lf-b-0" maxlength="500" rows="2">架空の資料<\/textarea>/.test(dl), dl.slice(0, 900));
    S.ctx.onDlgInput_({ target: { id: 'lf-y-0' } });
    t('窓: 打つと保存していない入力として扱う（閉じる前に確かめる）', S.ctx.form.dirty === true && S.ctx.closeAsk_('') === false && S.ctx.askFor === '');
    S.ctx.act_('ask-no', { getAttribute: () => null });
    S.el('lf-y-0').value = '0';
    const n0 = S.rpcs('eq_life_put').length;
    t('範囲の外（0年）は送らず、窓に知らせる', (await S.ctx.saveForm_()) === false && S.rpcs('eq_life_put').length === n0 && /空調の耐用年数は 1〜100/.test(S.els['d-msg'].textContent));
    S.el('lf-y-0').value = ''; S.el('lf-b-0').value = '根拠だけ';
    t('根拠だけ（年数が空）は送らない', (await S.ctx.saveForm_()) === false && /根拠の資料だけは残せません/.test(S.els['d-msg'].textContent));
    S.el('lf-y-0').value = '１５'; S.el('lf-b-0').value = BAD; S.el('lf-y-1').value = '8';
    const r1 = await S.ctx.saveForm_(); await settle();
    t('★他で直されていた時（版が違う）は保存せず、今の値と版（5）を取り込んで知らせる', r1 === false && S.ctx.keep.rev === 5 && S.ctx.keep.life.aircon.years === 15 && S.ctx.keep.years === 6 && /他で耐用年数か保管年数が直されました/.test(S.els['d-msg'].textContent));
    /* ★競合の後に同じ窓で押し直しても、窓を開いた時の版（2）で送るので止まり、他の人の値（15・他で直した）を上書きしない
       （前はここで読み直した版 5 で通り、古い入力で上書きできていた・反証レビュー 2026-12-12 で試験の期待を改めた） */
    const rAgain = await S.ctx.saveForm_(); await settle();
    const lpAgain = S.rpcs('eq_life_put').slice(-1)[0];
    t('★競合の後に同じ窓で押し直しても保存しない（送る版は窓を開いた時の 2 のまま・今の値は 15 のまま）', rAgain === false && lpAgain.args.p_rev === 2 && S.ctx.keep.life.aircon.years === 15 && S.ctx.keep.life.aircon.basis === '他で直した' && /もう一度「耐用年数を直す」を開いてください/.test(S.els['d-msg'].textContent), lpAgain && lpAgain.args);
    S.ctx.form.dirty = false; S.ctx.closeDlg_();
    S.ctx.act_('life-edit', { getAttribute: () => null });
    t('… 開き直した窓には今の値（15）が入る', /<input id="lf-y-0" type="text" value="15"/.test(S.els['e-dlg'].innerHTML));
    S.el('lf-y-0').value = '１５'; S.el('lf-b-0').value = BAD; S.el('lf-y-1').value = '8';
    const r2 = await S.ctx.saveForm_(); await settle();
    const lp = S.rpcs('eq_life_put').slice(-1)[0];
    t('… 開き直した窓の版（5）で保存: 年数（全角も読む）と根拠・画面に無い種類（zzz）は今の値のまま送る', r2 === true && lp.args.p_rev === 5 && lp.args.p_life.aircon.years === 15 && lp.args.p_life.aircon.basis === BAD && lp.args.p_life.kitchen.years === 8 && !lp.args.p_life.zzz && S.ctx.form === null && S.toasts.some((x) => /耐用年数を保存しました/.test(x)), lp && lp.args);
    t('… 保存の後は版を 6 にし、保管年数の保存も同じ版で送れる', S.ctx.keep.rev === 6);
    h = S.els['p-fields'].innerHTML;
    S.ctx.setTab_('plan'); await settle();
    const all = h + S.els['p-plan'].innerHTML + S.ctx.ypPrintDom_().outerHTML;
    t('★危険な値（根拠の資料）はエスケープして出す', !/<img src=x/.test(all) && !/<script>alert/.test(all) && /&lt;img src=x onerror=alert\(1\)&gt;/.test(all));
    const R = await opened({ rpc: { eq_list: okList(), eq_settings_get: set(), eq_life_put: () => ({ ok: false, error: 'badvalue' }) } });
    R.ctx.setTab_('fields'); await settle();
    R.ctx.openLife_(); R.el('lf-y-0').value = '5';
    t('共通 DB が形の違いで断った時（badvalue）は窓に知らせて閉じない', (await R.ctx.saveForm_()) === false && /年数は 1〜100 年/.test(R.els['d-msg'].textContent) && R.ctx.form && R.ctx.form.kind === 'life');
    const N = await opened({ rpc: { eq_list: () => ({ __error: { code: 'PGRST202', message: 'x' } }), eq_settings_get: set() } });
    t('準備中（eq_list が無い）の時は耐用年数を直せない', N.ctx.openLife_() === false);
  }

  group('21. 点検の指摘（有無・決まった語＋自由記載・直す期限・直した日）と業者の報告書の写真・札・予定・年間の計画（2026-12-13 本人指示・試験の今日は 2026-11-03）');
  {
    const store = {};
    const due = (X) => { const v = X.ls.getItem('eql_menu_due'); return v == null ? null : JSON.parse(v); };
    const L = await opened({ rpc: { eq_list: okList(), eq_save_event: saver(store) } });
    L.ctx.openEvent_(null, 'room:101', 'a1');
    let dlg = L.els['e-dlg'].innerHTML;
    t('記録の窓: 種類が点検でない時は指摘の欄を隠す（修理から始まる）', /<section class="fnd" id="v-fnd" hidden="" aria-labelledby="v-fnd-h">/.test(dlg), dlg.slice(dlg.indexOf('v-fnd') - 40, dlg.indexOf('v-fnd') + 80));
    t('記録の窓: 有無（書かない・指摘なし・指摘あり）と決まった語・自由記載・直す期限・直した日の欄がある',
      /id="v-fhas-none"/.test(dlg) && /id="v-fhas-no"/.test(dlg) && /id="v-fhas-yes"/.test(dlg) && /id="v-ftag-repair"/.test(dlg) && /id="v-ftag-wear"/.test(dlg)
      && /<textarea id="v-fnote" maxlength="1000">/.test(dlg) && /id="v-fdue" type="date"/.test(dlg) && /id="v-fixed" type="date"/.test(dlg));
    t('記録の窓: 業者の報告書の写真を付けるボタン（今の添付の口へ1枚・複数は選ばせない）',
      /data-act="file-report"/.test(dlg) && /業者の報告書の写真を付ける（1枚）/.test(dlg) && /<input id="d-rep" type="file"/.test(dlg) && !/id="d-rep"[^>]*multiple/.test(dlg));
    L.el('v-etype').value = 'inspection'; L.ctx.onDlgInput_({ target: { id: 'v-etype' } });
    t('種類を点検にすると指摘の欄を出す・「指摘あり」でないうちは中身の欄を隠す', L.el('v-fnd').hidden === false && L.el('v-fnd-body').hidden === true);
    L.el('v-fhas-yes').checked = true; L.ctx.onDlgInput_({ target: { id: 'v-fhas-yes' } });
    t('「指摘あり」を選ぶと中身の欄を出す', L.el('v-fnd-body').hidden === false && L.ctx.form.dirty === true);
    // 報告書の写真: 1枚だけ今の添付の口へ（保存前の記録は並べるだけ）
    await L.ctx.onChange_({ target: { id: 'd-rep', getAttribute: () => null, files: [{ name: '報告書.jpg', type: 'image/jpeg', size: 2048 }, { name: '2枚目.jpg', type: 'image/jpeg', size: 2048 }], value: 'x' } }); await settle();
    t('業者の報告書の写真: 1枚だけを今の添付の口（保存前は並べて保存の後に送る）へ渡す', L.ctx.pend.length === 1 && L.ctx.pend[0].name === '報告書.jpg' && L.rpcs('eq_register_file').length === 0, L.ctx.pend.map((x) => x.name));
    // 中身なしは止める
    L.el('v-place').value = 'room:101'; L.el('v-asset').value = 'a1'; L.el('v-handled').value = '2026-10-20'; L.el('v-amount').value = '0';
    t('「指摘あり」で語も自由記載も無い時は保存しない', (await L.ctx.saveForm_()) === false && /指摘の中身を、決まった語か自由記載のどちらかで書いてください/.test(L.els['d-msg'].textContent) && L.rpcs('eq_save_event').length === 0, L.els['d-msg'].textContent);
    L.el('v-ftag-repair').checked = true; L.el('v-ftag-wear').checked = true; L.el('v-fnote').value = '架空の指摘の中身'; L.el('v-fdue').value = '2026-11-01';
    const ok = await L.ctx.saveForm_(); await settle(80);
    const se = L.rpcs('eq_save_event')[0];
    t('保存: 指摘の5つを共通 DB の形で送る（語は一覧の並び・直した日は空）', ok === true && se && se.args.p_row.finding === true && se.args.p_row.finding_tags.join() === 'repair,wear'
      && se.args.p_row.finding_note === '架空の指摘の中身' && se.args.p_row.fix_due === '2026-11-01' && se.args.p_row.fixed_on === null, se && se.args.p_row);
    t('札の控え: 指摘の残り1・直す期限切れ1（件数だけ・設備名や中身は入れない）', due(L) && due(L).find === 1 && due(L).findOver === 1 && JSON.stringify(due(L).fdue) === '["2026-11-01"]' && !/架空|repair|room:/.test(L.ls.getItem('eql_menu_due')), due(L));
    L.ctx.setTab_('sched'); await settle();
    let sc = L.els['p-sched'].innerHTML;
    t('予定のタブ: 「指摘が残っている設備：1（うち直す期限切れ 1）」と表・記録を開くボタン',
      /指摘が残っている設備：1（うち直す期限切れ 1）/.test(sc) && /<span class="tag over">期限切れ<\/span>/.test(sc) && /要修理・劣化/.test(sc) && /data-act="event-edit" data-id="new-1">点検の記録を開く/.test(sc), sc.slice(0, 400));
    L.ctx.setTab_('plan'); await settle();
    t('年間の計画（画面）: 指摘の残りの数を出す', /指摘の残り 1設備（うち直す期限切れ 1）/.test(L.els['p-plan'].innerHTML));
    t('年間の計画（紙）: 見出しの下の行に指摘の残りの数を出す', /<p class="ep-cond">[^<]*指摘の残り 1設備（うち直す期限切れ 1）<\/p>/.test(L.ctx.ypPrintDom_().outerHTML));
    // 直した日を入れると残りから外れる
    const row = L.ctx.data.events.find((x) => x.id === 'new-1');
    L.ctx.openEvent_('new-1');
    L.el('v-place').value = 'room:101'; L.el('v-asset').value = 'a1'; L.el('v-etype').value = 'inspection'; L.el('v-handled').value = '2026-10-20'; L.el('v-amount').value = '0';
    L.el('v-fhas-yes').checked = true; L.el('v-ftag-repair').checked = true; L.el('v-fdue').value = '2026-11-01'; L.el('v-fixed').value = '2026-11-02';
    const ok2 = await L.ctx.saveForm_(); await settle(80);
    const se2 = L.rpcs('eq_save_event').slice(-1)[0];
    t('直した日を入れて保存すると、札の残りも 0（0 のまま書く）', !!row && ok2 === true && se2.args.p_row.fixed_on === '2026-11-02' && due(L).find === 0 && due(L).findOver === 0, due(L));
    L.ctx.setTab_('sched'); await settle();
    t('予定のタブ: 残りが無ければ指摘の表は出さない', !/指摘が残っている設備/.test(L.els['p-sched'].innerHTML));
    // 点検でない種類にすると5つとも空を送る（前の指摘を残さない）
    L.ctx.openEvent_('new-1');
    L.el('v-place').value = 'room:101'; L.el('v-asset').value = 'a1'; L.el('v-etype').value = 'repair'; L.el('v-amount').value = '0';
    L.el('v-fhas-yes').checked = true; L.el('v-ftag-repair').checked = true;
    await L.ctx.saveForm_(); await settle(80);
    const se3 = L.rpcs('eq_save_event').slice(-1)[0];
    t('種類を点検からほかへ変えると、指摘の5つは空（null）を明示して送る', ['finding', 'finding_tags', 'finding_note', 'fix_due', 'fixed_on'].every((k) => Object.prototype.hasOwnProperty.call(se3.args.p_row, k) && se3.args.p_row[k] === null), se3.args.p_row);
    // 危険な値と、ほかの種類の記録
    const BAD = '<img src=x onerror=alert(1)>';
    const X = await opened({ rpc: { eq_list: okList({ events: baseData().events.concat([{ id: 'e9', asset_id: 'a1', place_key: 'room:101', etype: 'inspection', handled_on: '2026-10-01', amount: 0, finding: true, finding_note: BAD, fix_due: '2026-12-01', rev: 1, extra: {} }]) }) } });
    X.ctx.setTab_('sched'); await settle();
    const xs = X.els['p-sched'].innerHTML;
    t('★危険な値（指摘の中身）はエスケープして出す・期限前は「残り」', !/<img src=x/.test(xs) && /&lt;img src=x onerror=alert\(1\)&gt;/.test(xs) && /<span class="tag soon">残り<\/span>/.test(xs) && /指摘が残っている設備：1<\/h3>/.test(xs), xs.slice(0, 300));
    t('読み込んだ時の札の控え: 残り1・期限切れ0', due(X).find === 1 && due(X).findOver === 0, due(X));
    X.ctx.openEvent_('e9');
    const xd = X.els['e-dlg'].innerHTML;
    t('保存済みの点検の記録を開くと、指摘の欄を出し「指摘あり」に印を付けて中身を入れる',
      /<section class="fnd" id="v-fnd" aria-labelledby="v-fnd-h">/.test(xd) && /id="v-fhas-yes" value="yes" checked=""/.test(xd) && /<div id="v-fnd-body">/.test(xd) && /&lt;img src=x onerror=alert\(1\)&gt;<\/textarea>/.test(xd) && /id="v-fdue" type="date" value="2026-12-01"/.test(xd), xd.slice(xd.indexOf('v-fnd') - 20, xd.indexOf('v-fnd') + 300));
  }

  group('22. 点検の指摘の反証レビューの直し（2026-12-13）');
  {
    const ins = (o) => Object.assign({ asset_id: 'a1', place_key: 'room:101', etype: 'inspection', amount: 0, rev: 1, extra: {}, finding: true }, o);
    const evs = baseData().events.concat([
      ins({ id: 'x1', handled_on: '2026-09-01', finding_tags: ['repair'], fix_due: '2026-10-01' }),
      ins({ id: 'x2', handled_on: '2026-10-15', finding_tags: ['wear'], fix_due: '2026-12-01' }),
      ins({ id: 'x3', asset_id: 'a2', handled_on: '2026-10-20', finding_tags: ['oldword'], fix_due: '2026-12-20' })
    ]);
    const fill = (L, asset, etype) => { L.el('v-place').value = 'room:101'; L.el('v-asset').value = asset; L.el('v-etype').value = etype; L.el('v-handled').value = '2026-10-20'; L.el('v-amount').value = '0'; L.el('v-fhas-yes').checked = true; };
    const store = {};
    const Y = await opened({ rpc: { eq_list: okList({ events: evs }), eq_save_event: saver(store) } });
    Y.ctx.setTab_('sched'); await settle();
    const ys = Y.els['p-sched'].innerHTML;
    const row1 = ys.slice(ys.indexOf('要修理'), ys.indexOf('要修理') + 600);
    t('同じ設備に期限切れと期限内の指摘がある時、「点検の記録を開く」は期限切れの方（x1）を開く', /data-act="event-edit" data-id="x1">点検の記録を開く/.test(ys) && !/data-id="x2">点検の記録を開く/.test(ys), row1);
    // 今の一覧に無い語は、ほかの欄を直して保存しても残す
    Y.ctx.openEvent_('x3'); fill(Y, 'a2', 'inspection');
    Y.el('v-amount').value = '1000';
    const okk = await Y.ctx.saveForm_(); await settle(80);
    const sk = Y.rpcs('eq_save_event').slice(-1)[0];
    t('今の一覧に無い前の語（oldword）は、ほかの欄を直して保存しても消さずに送る', okk === true && sk && sk.args.p_row.finding_tags.join() === 'oldword', sk && sk.args.p_row);
    // 種類を点検からほかへ変える時は、1回目は知らせて止め、2回目で進む
    Y.ctx.openEvent_('x1'); fill(Y, 'a1', 'inspection'); Y.el('v-ftag-repair').checked = true;
    Y.el('v-etype').value = 'repair'; Y.ctx.onDlgInput_({ target: { id: 'v-etype' } });
    const n0 = Y.rpcs('eq_save_event').length;
    const s1 = await Y.ctx.saveForm_();
    t('残っている指摘のある点検を、ほかの種類にして保存する1回目は送らずに知らせる', s1 === false && Y.rpcs('eq_save_event').length === n0 && /この記録の指摘（直した日がまだの分）は消え/.test(Y.els['d-msg'].textContent), Y.els['d-msg'].textContent);
    Y.el('v-etype').value = 'clean'; Y.ctx.onDlgInput_({ target: { id: 'v-etype' } });
    const s1b = await Y.ctx.saveForm_();
    t('種類を選び直したら、もう一度知らせる', s1b === false && Y.rpcs('eq_save_event').length === n0);
    const s2 = await Y.ctx.saveForm_(); await settle(80);
    const sr = Y.rpcs('eq_save_event').slice(-1)[0];
    t('知らせた後にもう一度「保存する」を押すと、指摘を空にして送る', s2 === true && Y.rpcs('eq_save_event').length === n0 + 1 && sr.args.p_row.finding === null && sr.args.p_row.etype === 'clean', sr && sr.args.p_row);
    // 報告書の写真: 添付の一覧を読んでいる間は付けずに知らせる
    Y.ctx.openEvent_('x2');
    Y.ctx.filesState = 'loading';
    const p0 = Y.rpcs('eq_register_file').length;
    await Y.ctx.onChange_({ target: { id: 'd-rep', getAttribute: () => null, files: [{ name: '報告書.jpg', type: 'image/jpeg', size: 2048 }], value: 'x' } }); await settle();
    t('保存済みの記録で添付を読んでいる間は、報告書の写真を黙って捨てずに知らせる', Y.rpcs('eq_register_file').length === p0 && /今は報告書の写真を付けられません/.test(Y.els['d-msg'].textContent), Y.els['d-msg'].textContent);
    // 共通 DB が badfinding で断った時の文
    const Z = await opened({ rpc: { eq_list: okList({ events: evs }), eq_save_event: () => ({ ok: false, error: 'badfinding' }) } });
    Z.ctx.openEvent_('x2'); fill(Z, 'a1', 'inspection'); Z.el('v-ftag-wear').checked = true; Z.el('v-amount').value = '500';
    await Z.ctx.saveForm_(); await settle(80);
    t('共通 DB が指摘の値を断った時は、指摘の欄を確かめる文を出す', /指摘の欄の値を確かめてください/.test(Z.els['d-msg'].textContent + Z.els['e-msg'].textContent), Z.els['d-msg'].textContent);
  }

  group('23. 更新を考える（直近3年の指摘・修繕・費用・50%・同じ指摘3回）と見込みの費用なしの札（2026-12-14 本人指示・試験の今日は 2026-11-03）');
  {
    const AS = [
      { id: 'a1', kind: 'facility', place_key: 'room:101', category: 'aircon', name: '架空エアコン', status: 'active', cycle_months: 6, bought_on: '2026-04-10', price: 20000, rev: 1, extra: {} },
      { id: 'a2', kind: 'visit', place_key: 'place:p1', category: 'vehicle', name: '架空の車<b>', status: 'active', rev: 1, extra: {} },
      { id: 'a3', kind: 'facility', place_key: 'room:102', category: 'water', name: '架空給湯器', status: 'active', price: 50000, rev: 1, extra: {} },
    ];
    const ins = (id, d) => ({ id, asset_id: 'a2', place_key: 'place:p1', etype: 'inspection', handled_on: d, finding: true, finding_tags: ['wear'], amount: 0, rev: 1, extra: {} });
    const EV = baseData().events.concat([ins('i1', '2024-01-10'), ins('i2', '2025-01-10'), ins('i3', '2026-01-10')]);
    const life = (o) => () => Object.assign({ ok: true, file_keep_years: 5, rev: 2, admin: true, life_years: { aircon: { years: 13, basis: '架空' } } }, o || {});
    const P = await opened({ rpc: { eq_list: okList({ assets: AS, events: EV }), eq_settings_get: life() } });
    P.ctx.setTab_('plan'); await settle();
    const h = P.els['p-plan'].innerHTML;
    t('画面: 「更新を考える」を「更新が近い設備」の前に出す', /<h3 id="yp-rt-h">更新を考える/.test(h) && h.indexOf('id="yp-rt-h"') < h.indexOf('id="yp-renew-h"'), h.slice(0, 400));
    t('画面: 修繕の費用が見込みの50%を超えた設備（11,000円÷20,000円＝55%）と、同じ指摘3回の設備を並べる', /修繕の費用が見込みの 55%/.test(h) && /同じ指摘（劣化 3回）/.test(h) && /data-act="asset-edit" data-id="a1">架空エアコン<\/button>/.test(h), h);
    t('画面: 50%以下の設備（記録なし）は並べない', !/架空給湯器/.test(h.slice(h.indexOf('id="yp-rt-h"'), h.indexOf('id="yp-renew-h"'))));
    t('画面: 設備ごとの数（指摘の数・修繕の回数・費用・見込みの費用）', /data-label="指摘の数" class="num"><div class="v">3件/.test(h) && /data-label="修繕の回数" class="num"><div class="v">1回/.test(h) && /data-label="修繕の費用" class="num"><div class="v">11,000円/.test(h) && /data-label="更新の見込みの費用" class="num"><div class="v"><span class="muted">（入っていません）/.test(h), h);
    t('★札: 更新の見込みの費用が入っていない設備の数（1台）', /<span class="tag soon" id="yp-rt-nocost">更新の見込みの費用が入っていない設備 1台<\/span>/.test(h), h.match(/yp-rt-h[^]*?<\/h3>/));
    t('★危険な値（設備の名前）はエスケープして出す', /架空の車&lt;b&gt;/.test(h) && !/架空の車<b>/.test(h));
    const pr = P.ctx.ypPrintDom_().outerHTML;
    t('紙: 同じ表を月の表の後に（ボタン・札なし）・見込みの費用なしは ※ の1行', /class="ep-t yp-prt yp-prk"/.test(pr) && pr.indexOf('yp-pt') < pr.indexOf('yp-prk') && /※更新の見込みの費用が入っていない設備 1台/.test(pr) && !/<button/.test(pr) && !/class="tag/.test(pr), pr);
    t('紙の表は列ごとに幅を決める（理由の欄を広く）', /#e-print \.yp-prk th:nth-child\(8\)\{width:33%\}/.test(HTML) && /#e-print \.yp-prk th:nth-child\(1\)\{width:15%\}/.test(HTML));
    t('割合の文は部品（rethinkRatioText）を通す（50%を超えた設備に「50%」と出さない）', (HTML.match(/EquipCalc\.rethinkRatioText\(r\)/g) || []).length === 2 && !/'\+r\.ratio\+'%/.test(HTML));
    P.ctx.onChange_({ target: { getAttribute: (k) => (k === 'data-act-change' ? 'yp-kind' : null), value: 'facility' } });
    t('事業所で絞る（施設だけ: 車は出ず、札も出さない）', /修繕の費用が見込みの 55%/.test(P.els['p-plan'].innerHTML) && !/架空の車/.test(P.els['p-plan'].innerHTML) && !/yp-rt-nocost/.test(P.els['p-plan'].innerHTML));
    const O = await opened({ rpc: { eq_list: okList({ assets: AS, events: EV }), eq_settings_get: () => ({ ok: true, file_keep_years: 5, rev: 2, admin: true }) } });
    O.ctx.setTab_('plan'); await settle();
    t('★耐用年数が準備中・読めない時も、画面と紙に「更新を考える」を出す', /id="yp-rt-h"/.test(O.els['p-plan'].innerHTML) && /yp-prk/.test(O.ctx.ypPrintDom_().outerHTML));
    const Q = await opened({ rpc: { eq_list: okList({ assets: [AS[2]], events: [] }), eq_settings_get: life() } });
    Q.ctx.setTab_('plan'); await settle();
    t('当たる設備が無い時: 画面は「ありません」・札は出さない・紙は1行だけ', /いま更新を考える設備はありません/.test(Q.els['p-plan'].innerHTML) && !/yp-rt-nocost/.test(Q.els['p-plan'].innerHTML)
      && /更新を考える設備（直近3年＝2023-11-03〜2026-11-03）：ありません/.test(Q.ctx.ypPrintDom_().outerHTML) && !/yp-prk/.test(Q.ctx.ypPrintDom_().outerHTML));
    /* 紙は8台まで（残りは「ほか n台」） */
    const many = Array.from({ length: 10 }, (_, i) => ({ id: 'm' + i, kind: 'facility', place_key: 'room:101', category: 'aircon', name: '架空' + i, status: 'active', price: 100, rev: 1, extra: {} }));
    const mev = many.map((a, i) => ({ id: 'mr' + i, asset_id: a.id, place_key: 'room:101', etype: 'repair', handled_on: '2026-01-01', amount: 100, rev: 1, extra: {} }));
    const M = await opened({ rpc: { eq_list: okList({ assets: many, events: mev }), eq_settings_get: life() } });
    M.ctx.setTab_('plan'); await settle();
    const mp = M.ctx.ypPrintDom_().outerHTML;
    t('紙は8台まで・残りは「ほか 2台」・画面は10台全部', (mp.slice(mp.indexOf('yp-prk')).match(/data-label="設備"/g) || []).length === 8 && /ほか 2台/.test(mp)
      && (M.els['p-plan'].innerHTML.match(/data-act="asset-edit"/g) || []).length >= 10, mp.slice(mp.indexOf('yp-prk'), mp.indexOf('yp-prk') + 300));
    P.ctx.openCard_('a1');
    const dl = P.els['e-dlg'].innerHTML;
    t('設備の窓: 「直近3年」に指摘・修繕の回数と費用・見込みの費用の割合と「更新を考える」の札', /<dt>直近3年<\/dt><dd>指摘 0件・修繕 1回 11,000円（更新の見込みの費用の 55%） <span class="tag soon">更新を考える<\/span><\/dd>/.test(dl), dl.match(/直近3年[^]*?<\/dd>/));
    { const seen = {}, dup = []; (HTML.match(/\bfunction ([A-Za-z0-9_$]+)\s*\(/g) || []).forEach((x) => { const n = x.replace(/^function\s+|\s*\($/g, ''); if (seen[n]) dup.push(n); seen[n] = 1; });
      t('★同じ名前の関数を2つ書かない（後の方が前の方を黙って上書きする・2026-12-14 に添付を消す窓の理由の文が壊れかけた）', dup.length === 0, dup); }
    t('数え方は部品（EquipCalc.rethinkList）だけで、画面は数えない', /EquipCalc\.rethinkList\(data\.assets,data\.events,today_\(\)\)/.test(HTML) && !/repairSum\s*\+=/.test(HTML) && !/\*\s*2\s*>\s*r\.cost/.test(HTML));
  }

  group('24. 来年度の更新の予算案（A4 縦の紙・月ごとの支出の CSV・補助金の候補は施設情報から・2026-12-15 本人指示・試験の今日は 2026-11-03＝来年度は 2027年度）');
  {
    const FL = [{ id: 'imp', target: 'asset', ftype: 'select', name: '止まった時の影響', options: ['影響大', '影響中', '影響小'], rev: 1 }];
    const AS = [
      // 目安 2027-06-01（空調 13年）・影響大・修繕 55%
      { id: 'a1', kind: 'facility', place_key: 'room:101', category: 'aircon', name: '架空エアコン<img src=x onerror=alert(1)>', status: 'active', bought_on: '2014-06-01', price: 20000, rev: 1, extra: { imp: '影響大' } },
      // 同じ指摘3回（「更新を考える」だけ）・購入金額なし
      { id: 'a2', kind: 'visit', place_key: 'place:p1', category: 'vehicle', name: '架空の車', status: 'active', rev: 1, extra: {} },
      // どちらにも当たらない
      { id: 'a3', kind: 'facility', place_key: 'room:102', category: 'water', name: '架空給湯器', status: 'active', price: 50000, rev: 1, extra: {} },
    ];
    const ins = (id, d) => ({ id, asset_id: 'a2', place_key: 'place:p1', etype: 'inspection', handled_on: d, finding: true, finding_tags: ['wear'], amount: 0, rev: 1, extra: {} });
    const EV = [{ id: 'r1', asset_id: 'a1', place_key: 'room:101', etype: 'repair', handled_on: '2026-05-01', amount: 11000, rev: 1, extra: {} }, ins('i1', '2024-01-10'), ins('i2', '2025-01-10'), ins('i3', '2026-01-10')];
    const life = () => ({ ok: true, file_keep_years: 5, rev: 2, admin: true, life_years: { aircon: { years: 13, basis: '架空' } } });
    const SUBS = { equipSubsidies: { items: [{ name: '架空の省エネ補助&', deadline: '2027-01-31', categories: ['aircon'] }, { name: '架空の終わった補助', deadline: '2026-10-01', categories: ['aircon'] }, { name: '', deadline: 'x', categories: [] }] } };
    const P = await opened({ sections: SUBS, rpc: { eq_list: okList({ assets: AS, events: EV, fields: FL }), eq_settings_get: life } });
    P.ctx.setTab_('plan'); await settle();
    const h = P.els['p-plan'].innerHTML;
    const bg = h.slice(h.indexOf('id="bg-h"'));
    t('画面: 「更新を考える」の後に「来年度の更新の予算案」（2027年度）と2つのボタン', h.indexOf('id="yp-rt-h"') < h.indexOf('id="bg-h"') && /2027年度（2027-04-01〜2028-03-31）/.test(bg)
      && /data-act="bg-print">予算案を印刷（A4 縦・1枚）<\/button>/.test(bg) && /data-act="bg-csv">月ごとの支出の見込みを CSV に書き出す<\/button>/.test(bg), bg.slice(0, 600));
    t('急ぐ順: 影響大のエアコンが1番・車が2番・当たらない給湯器は出ない', bg.indexOf('data-id="a1"') > 0 && bg.indexOf('data-id="a1"') < bg.indexOf('data-id="a2"') && !/架空給湯器/.test(bg.slice(0, bg.indexOf('bg-mt'))), bg);
    t('行: 置く月・見込みの費用・影響・修繕費の割合・補助金の候補（締め切り前の物だけ）', /2027年6月（耐用年数の目安）/.test(bg) && /data-label="止まった時の影響"><div class="v">大/.test(bg) && /data-label="修繕費の割合" class="num"><div class="v">55%/.test(bg)
      && /data-label="補助金の候補"><div class="v">架空の省エネ補助&amp;</.test(bg) && /2027年4月（更新を考える）/.test(bg), bg);
    t('★危険な値（設備の名前・補助金の名前）はエスケープ', /架空エアコン&lt;img/.test(bg) && !/<img src=x/.test(h) && !/架空の省エネ補助&</.test(h));
    t('合計: 更新 1台 20,000円（入っていない1台は除く）', /更新 1台 20,000円（見込みの費用が入っていない 1台は除く）/.test(bg), (bg.match(/id="bg-sum"[^]*?<\/p>/) || [])[0]);
    t('補助金の候補の一覧: 締め切りを過ぎた候補は件数だけ・崩れた候補は件数を知らせる', /締め切りを過ぎた候補 1件（当てはめていません）/.test(bg) && /書き方が崩れているため使っていません/.test(bg) && !/架空の終わった補助/.test(bg), bg);
    const pr = P.ctx.bgPrintDom_().outerHTML;
    t('紙: 題・施設名と印刷日の印・候補の表・月の表・補助金・※（ボタンなし）', /来年度の設備の更新の予算案/.test(pr) && /data-su-print-head="name date"/.test(pr) && /class="ep-t yp-prt bg-pt"/.test(pr) && /class="ep-t bg-pm"/.test(pr)
      && /補助金の候補（施設情報）/.test(pr) && /※急ぐ順/.test(pr) && !/<button/.test(pr), pr.slice(0, 500));
    const csv = P.ctx.bgCsv_();
    t('CSV: 月ごとの支出の見込み（更新は capex・ファイル名に年度）', /^﻿名前,種類,事業所,年月,金額（税込）,区分,内訳\r\n/.test(csv) && /\r\n設備の更新 1台,capex,全部,2027-06,20000,設備の購入など,架空エアコン<img src=x onerror=alert\(1\)>\r\n/.test(csv)
      && P.log.some((x) => x.kind === 'download' && x.name === 'equip-budget-2027.csv'), csv);
    P.ctx.onChange_({ target: { getAttribute: (k) => (k === 'data-act-change' ? 'yp-kind' : null), value: 'visit' } });
    t('事業所で絞る（訪問だけ: 車だけ・CSV の事業所とファイル名も）', /data-id="a2"/.test(P.els['p-plan'].innerHTML.slice(P.els['p-plan'].innerHTML.indexOf('id="bg-h"'))) && !/data-id="a1"/.test(P.els['p-plan'].innerHTML.slice(P.els['p-plan'].innerHTML.indexOf('id="bg-h"')))
      && P.log.some((x) => x.kind === 'download' && x.name === 'equip-budget-2027.csv') && /equip-budget-2027-visit\.csv/.test((() => { P.ctx.bgCsv_(); return JSON.stringify(P.log); })()));
    const N = await opened({ rpc: { eq_list: okList({ assets: AS, events: EV, fields: FL }), eq_settings_get: life } });
    N.ctx.setTab_('plan'); await settle();
    t('補助金の候補を書いていない施設: 「施設情報に書いていません」・行の補助金は —', /補助金の候補：施設情報に書いていません/.test(N.els['p-plan'].innerHTML) && /data-label="補助金の候補"><div class="v">—/.test(N.els['p-plan'].innerHTML));
    const U = await opened({ secUnknown: true, sections: SUBS, rpc: { eq_list: okList({ assets: AS, events: EV, fields: FL }), eq_settings_get: life } });
    U.ctx.setTab_('plan'); await settle();
    t('★施設情報の控えが前の版でこの塊を知らない時は「書いていない」と取り違えない', /補助金の候補：施設情報を読み込めていないため当てはめていません/.test(U.els['p-plan'].innerHTML));
    // 反証レビュー 2026-12-15: 耐用年数を読めていない間は、更新が抜けた CSV を黙って書き出さない
    const X = await opened({ rpc: { eq_list: okList({ assets: AS, events: EV, fields: FL }), eq_settings_get: () => ({ __error: { code: 'PGRST202', message: 'not found' } }) } });
    X.ctx.setTab_('plan'); await settle();
    const dl0 = X.log.filter((x) => x.kind === 'download').length;
    t('★耐用年数を読めていない時は CSV を書き出さず、理由を出す', X.ctx.bgCsv_() === false && X.log.filter((x) => x.kind === 'download').length === dl0
      && /耐用年数を読み込めないため、CSV を書き出しませんでした/.test(X.els['e-msg'] ? X.els['e-msg'].textContent : '') && X.ctx.bgPrint_() === false && /予算案を印刷しませんでした/.test(X.els['e-msg'].textContent), X.log.slice(-3));
    t('紙の行の補助金の候補は先頭2件と「ほか n件」・画面は全部', P.ctx.bgSubCell_(['甲', '乙', '丙', '丁'], true) === '甲・乙・ほか 2件' && P.ctx.bgSubCell_(['甲', '乙', '丙'], false) === '甲・乙・丙' && P.ctx.bgSubCell_(['甲', '乙'], true) === '甲・乙');
    t('数え方は部品（EquipCalc.budgetPlan・buildBudgetCsv）だけ・補助金の名前をコードに書かない', /EquipCalc\.budgetPlan\(/.test(HTML) && /EquipCalc\.buildBudgetCsv\(/.test(HTML) && !/補助金'\s*,\s*deadline/.test(HTML));
    t('紙の定義: A4 縦・施設情報の門（facGate）を通る', /SUPrint\.define\('budget',\{label:'来年度の設備の更新の予算案',paper:'A4 portrait'/.test(HTML) && /function bgPrint_\(\)[^]*?SUPrint\.facGate\(go/.test(HTML));
    t('端末に何も残さない（予算案の部品は localStorage・sessionStorage に触れない）', !/(localStorage|sessionStorage)/.test(HTML.slice(HTML.indexOf('var bgPrintOn_'), HTML.indexOf('function ypDom_'))));
  }

  say('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('  ✗ 試験が途中で止まりました: ' + (e && e.stack || e)); process.exit(1); });
