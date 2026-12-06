/* 家族構成図の版の履歴と戻す（統合 0162・本人指示 2026-12-06）の試験。架空データのみ。
   守ること:
     A su-geno.js: hist（版の一覧）・histget（前の版の図）・restore（前の版に戻す）は Google へ1回も送らない
       （スイッチが切・写しの期間・ログインしていない・使える人に無い・データベースが写しの期間と答えた・現場の端末・現場のアカウント）。
       それぞれ職員向けの文で断る。関数がまだ無い（0162 の前）は「準備されていません」、権限の断りは「事務所か管理者」
     B su-geno.js: 切り替えた後の事務所のログインでは geno_hist・geno_hist_get・geno_restore を呼び、氏名・番号・元の版・利用者No を添える。
       番号でない値・元の版の無い戻しは送らない
     C genogram.html: su-geno.js が無い時も版の履歴は Google へ送らない（gasCall の最初で断る）・戻しは書き込みの列を通す
     D 版の履歴の窓（GenoHist）: 前の版を開いても端末に何も書かない・作図の画面の図は元のまま（絵にする間だけ差し替える）・
       一覧の文字は textContent だけで入れる（危ない文字の直した人・日時もそのまま文字）
     E 戻す: 一覧を開いた時の今の版を元の版として送る。戻せた時だけ端末の図（updatedAt は新しい版）・同期の基準を直す。
       食い違い・断り・今と同じ中身の時は端末に何も書かない。クラウドへまだ送っていない端末の図は、戻す前に別の名前で残す。
       待つ間に別の図を開いた時は画面と端末の図を変えない
     F 現場の端末にはボタンを出さない
   実行: node check/unit/genogram_history_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'su-geno.js'), 'utf8');
const PAGE = fs.readFileSync(path.join(ROOT, 'genogram.html'), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(n, c, e) { if (c) { pass++; say('  ✓ ' + n); } else { fail++; say('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 300) : '')); } }

/* ───────── A・B: su-geno.js ───────── */
function box(o) {
  o = o || {};
  const store = { su_backend_flags: JSON.stringify({ supabase: o.flags || {} }) };
  if (o.field) store.su_device_role = 'field';
  const rpcs = [];
  const A = {
    STATUS: { SIGNED_OUT: 'signed_out', DENIED: 'denied', MFA_ENROLL: 'mfa_enroll', MFA_VERIFY: 'mfa_verify', OK: 'ok', ERROR: 'error' },
    check: () => Promise.resolve({ status: o.status || 'ok', role: o.role || 'office' }),
    client: () => ({
      rpc: (n, a) => {
        rpcs.push({ n, a: JSON.parse(JSON.stringify(a || {})) });
        if (n === 'geno_mode_public') return Promise.resolve({ data: { ok: true, mode: o.pub || 'live' } });
        if (n === 'geno_mode_get') return Promise.resolve({ data: { ok: true, mode: o.mode || 'shadow', version: 3 } });
        if (o.rpcErr) return Promise.resolve({ error: o.rpcErr });
        if ('reply' in o) return Promise.resolve({ data: o.reply });
        return Promise.resolve({ data: { ok: true, via: n } });
      }
    })
  };
  const w = {
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: () => {}, removeItem: () => {} },
    fetch: (url) => /su-backend\.json/.test(url) ? Promise.resolve({ ok: true, json: async () => ({ supabase: o.flags || {} }) }) : Promise.reject(new Error('fetch ' + url)),
    setTimeout, clearTimeout, Promise, JSON, Object, Error, String, Number, Date, Math, Array, isFinite, SUAuth: A
  };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(SRC, w);
  let gasCalls = 0;
  const gasCall = () => { gasCalls++; return Promise.resolve({ ok: true, via: 'gas' }); };
  const call = async (action, params, ctx) => { try { return { d: await w.SUGeno.call(action, params || {}, gasCall, ctx) }; } catch (e) { return { e }; } };
  return { call, rpcs, gas: () => gasCalls, names: () => rpcs.map(r => r.n) };
}
const ON = { genogram: true };
const HIST_ACTIONS = [['hist', { name: '架空 一郎' }], ['histget', { name: '架空 一郎', seq: 5 }], ['restore', { name: '架空 一郎', seq: 5, base: '2026-12-01T00:00:00.000Z' }]];

async function partA() {
  say('\n■ A 版の履歴は Google へ送らない');
  const cases = [
    ['スイッチが切', {}, 'su_histoff'],
    ['写しの期間', { flags: ON, mode: 'shadow' }, 'su_histoff'],
    ['ログインしていない（切り替えた後）', { flags: ON, status: 'signed_out', pub: 'live' }, 'su_login'],
    ['ログインしていない（写しの期間）', { flags: ON, status: 'signed_out', pub: 'shadow' }, 'su_login'],
    ['使える人に無い', { flags: ON, status: 'denied' }, 'su_role'],
    ['現場の端末', { flags: ON, mode: 'live', field: true }, 'su_histoff'],
    ['現場のアカウント', { flags: ON, mode: 'live', role: 'field' }, 'su_histrole'],
    ['データベースが写しの期間と答えた', { flags: ON, mode: 'live', reply: { ok: false, error: 'geno_not_live' } }, 'su_histoff'],
    ['関数がまだ無い（0162 の前）', { flags: ON, mode: 'live', rpcErr: { code: 'PGRST202' } }, 'su_histmissing'],
    ['権限の断り（42501）', { flags: ON, mode: 'live', rpcErr: { code: '42501' } }, 'su_histrole']
  ];
  for (const [label, o, code] of cases) {
    for (const [action, p] of HIST_ACTIONS) {
      const b = box(o);
      const r = await b.call(action, p, { residentId: 'R1' });
      t(label + ': ' + action + ' は断る（' + code + '）・Google を呼ばない', !r.e && r.d && r.d.ok === false && r.d.code === code && b.gas() === 0, { r: r.d, gas: b.gas() });
      t(label + ': ' + action + ' の断りの文は日本語（英字の技術語なし）', r.d && typeof r.d.error === 'string' && /[ぁ-ん]/.test(r.d.error) && !/[A-Za-z]{3,}/.test(r.d.error), r.d && r.d.error);
    }
  }
  /* ふつうの読み取りは今までどおり（写しの期間は Google） */
  const g = box({ flags: ON, mode: 'shadow' });
  await g.call('get', { name: '架空 一郎' });
  t('ふつうの読み取り（get）は写しの期間に今までどおり Google へ', g.gas() === 1);

  say('\n■ B 切り替えた後の事務所のログインはデータベースを呼ぶ');
  {
    const b = box({ flags: ON, mode: 'live' });
    await b.call('hist', { name: '架空 一郎' }, { residentId: 'R1' });
    await b.call('histget', { name: '架空 一郎', seq: 5 }, { residentId: 'R1' });
    await b.call('restore', { name: '架空 一郎', seq: 5, base: '2026-12-01T00:00:00.000Z' }, { residentId: 'R1' });
    const calls = b.rpcs.filter(x => /^geno_(hist|restore)/.test(x.n));
    t('3つの口を順に呼ぶ', calls.map(x => x.n).join(',') === 'geno_hist,geno_hist_get,geno_restore', calls.map(x => x.n));
    t('geno_hist に氏名と利用者No', JSON.stringify(calls[0].a) === JSON.stringify({ p_name: '架空 一郎', p_resident_id: 'R1' }), calls[0].a);
    t('geno_hist_get に番号', JSON.stringify(calls[1].a) === JSON.stringify({ p_name: '架空 一郎', p_seq: 5, p_resident_id: 'R1' }), calls[1].a);
    t('geno_restore に番号・元の版・利用者No', JSON.stringify(calls[2].a) === JSON.stringify({ p_name: '架空 一郎', p_seq: 5, p_base: '2026-12-01T00:00:00.000Z', p_resident_id: 'R1' }), calls[2].a);
    t('Google を呼ばない', b.gas() === 0);
  }
  {
    const b = box({ flags: ON, mode: 'live' });
    const r1 = await b.call('restore', { name: '架空 一郎', seq: 5 });
    const r2 = await b.call('histget', { name: '架空 一郎', seq: '5; drop' });
    const r3 = await b.call('restore', { name: '架空 一郎', seq: 1.5, base: 'x' });
    t('元の版の無い戻し・番号でない値は送らない', !b.names().some(n => /^geno_(hist|restore)/.test(n)) && [r1, r2, r3].every(r => r.d && r.d.ok === false) && b.gas() === 0, b.names());
  }
}

/* ───────── C: genogram.html の静的な守り ───────── */
function partC() {
  say('\n■ C genogram.html: su-geno.js が無い時も Google へ送らない・戻しは列を通す');
  const i = PAGE.indexOf('  async function gasCall(action, params, opts) {');
  const first = PAGE.slice(i, PAGE.indexOf('\n', PAGE.indexOf('\n', i) + 1));
  t('gasCall の最初で版の履歴の操作を断る（su-geno.js が無い時）', /\(action === 'hist' \|\| action === 'histget' \|\| action === 'restore'\) && !window\.SUGeno/.test(first) && /throw e/.test(first), first);
  t('su-geno.js が無い時の断りは職員向けの文', /new Error\('版の履歴は、事務所か管理者のアカウントでログインした事務所の端末で使えます/.test(first), first);
  t('戻しは書き込みの操作に数える', /const GENO_WRITE_ACTIONS = \['save', 'delete', 'restore'\];/.test(PAGE));
  t('戻しはクラウドへの書き込みの列（serial）を通す', /restore: \(name, seq, base\) => serial\(\(\) => syncCall\('restore', \{ name, seq, base \}\)\)/.test(PAGE));
  t('su-geno.js の版の印は全画面で 2026-12-06', (PAGE.match(/su-geno\.js\?v=([\d-]+)/g) || []).every(x => x.endsWith('2026-12-06'))
    && (fs.readFileSync(path.join(ROOT, 'connection-settings.html'), 'utf8').match(/su-geno\.js\?v=([\d-]+)/g) || []).every(x => x.endsWith('2026-12-06')));
  t('窓とボタンは印刷しない', /@media print\{#histModal,#btnHistory\{display:none !important\}\}/.test(PAGE));
}

/* ───────── D・E・F: 版の履歴の窓 ───────── */
const MOD_START = PAGE.indexOf('const GenoHist = (function () {');
const MOD_END = PAGE.indexOf('\n})();\n', MOD_START) + '\n})();\n'.length;
const MOD = PAGE.slice(MOD_START, MOD_END);

function fakeEl(id) {
  const e = {
    id, hidden: false, className: '', type: '', children: [], attrs: {}, listeners: {}, _text: '',
    get textContent() { return this._text + this.children.map(c => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    appendChild(c) { this.children.push(c); return c; },
    replaceChildren() { this.children = []; this._text = ''; },
    setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; if (k === 'src') delete this.src; },
    addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); },
    focus() {}, remove() {},
    querySelector(sel) { const cls = sel.replace(/^\./, ''); const walk = (n) => { for (const c of n.children) { if (c.className === cls) return c; const f = walk(c); if (f) return f; } return null; }; return walk(this); },
    click() { (this.listeners.click || []).forEach(f => f({ target: this })); }
  };
  return e;
}
function allEls(root) { const out = []; const walk = (n) => { out.push(n); n.children.forEach(walk); }; walk(root); return out; }

function page(o) {
  o = o || {};
  const els = {};
  ['btnHistory', 'histModal', 'btnHistClose', 'histList', 'histView', 'histViewHead', 'histImg', 'histImgWrap', 'btnHistBack', 'btnHistRestore', 'clientName']
    .forEach(id => { els[id] = fakeEl(id); });
  els.histModal.hidden = true; els.histView.hidden = true;
  els.clientName.value = o.name || '架空 一郎';
  const lsWrites = [];
  const store = Object.assign({ 'genogram:doc:架空 一郎': JSON.stringify({ clientName: '架空 一郎', updatedAt: 'L', nodes: [{ id: 'now' }] }) }, o.store || {});
  const calls = { hist: 0, histGet: 0, restore: [], markRestored: [], keep: [], render: 0, thumbs: 0, alerts: [], confirms: [] };
  const curDoc = { nodes: [{ id: 'now', x: 0, y: 0 }], lines: [], frames: [], texts: [] };
  const w = {
    $: (id) => els[id],
    document: { createElement: (tag) => fakeEl(tag), addEventListener: () => {} },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { lsWrites.push(k); store[k] = String(v); },
      removeItem: (k) => { lsWrites.push('-' + k); delete store[k]; }
    },
    state: { doc: curDoc, selectedId: 'now', selectedType: 'node', clientName: '架空 一郎' },
    render: () => { calls.render++; },
    hasAnyContent: (d) => !!(d.nodes && d.nodes.length),
    getContentBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }),
    stage: { toDataURL: () => { calls.pictureDoc = JSON.stringify(w.state.doc); return 'data:image/png;base64,AAAA'; } },
    layerUI: { _v: true, visible(v) { if (v === undefined) return this._v; this._v = v; } },
    loadDoc: { seq: 7 },
    loadedFrom: o.loadedFrom !== undefined ? o.loadedFrom : '架空 一郎',
    fmtTsLabel: (s) => /^\d{4}-/.test(String(s)) ? String(s).slice(0, 16).replace('T', ' ') : '',
    isFieldDevice: () => !!o.field,
    FIELD_READONLY_MSG: '閲覧専用',
    abortSuBackfill: () => { calls.abortBf = (calls.abortBf || 0) + 1; },
    genoBandWhy_: (e) => String(e && e.message),
    setSyncStatus: () => {}, flashStatus: (m) => { calls.flash = m; },
    hasUnsavedChanges: () => !!o.unsaved,
    keepLocalCopy: (name, doc, stamp) => { calls.keep.push(name); return name + '（この端末の控え ' + stamp + '）'; },
    localCopyStamp: () => '12/6 10:00',
    LS_DOC_PREFIX: 'genogram:doc:', LS_INDEX: 'genogram:index', LS_LAST: 'genogram:lastClient',
    listDocs: () => [], beforeChange: () => {}, showProperties: () => {}, markClean: () => { calls.clean = (calls.clean || 0) + 1; },
    refreshDocList: () => {}, writeSuGenogram: () => { calls.thumbs++; },
    cloudUnverified: new Set(), authUnverified: new Set(), STAGE_W: 1200, STAGE_H: 800,
    SUDialog: {
      alert: async (m) => { calls.alerts.push(m); },
      confirm: async (m) => { calls.confirms.push(m); return o.confirm !== false; }
    },
    CloudSync: {
      isConfigured: () => o.configured !== false,
      note: () => {},
      hasUnsynced: () => !!o.unsynced,
      hist: async () => { calls.hist++; if (o.histErr) throw o.histErr; return o.histReply || {
        ok: true, name: '架空 一郎', cur: 'C3',
        items: [
          { seq: null, at: '2026-12-03T00:00:00.000Z', by: '事務所 見本', current: true, restoredFrom: '2026-12-01T00:00:00.000Z' },
          { seq: 12, at: '2026-12-02T00:00:00.000Z', by: '<img src=x onerror=alert(1)>', current: false, restoredFrom: null },
          { seq: 11, at: '2026-12-01T00:00:00.000Z', by: 'gas@example.com', current: false, restoredFrom: null }
        ] }; },
      histGet: async (name, seq) => { calls.histGet++; if (o.duringGet) o.duringGet(w, els, calls); calls.histGetArgs = [name, seq]; return o.getReply || { ok: true, doc: { clientName: '架空 一郎', canvasSize: { w: 900, h: 700 }, nodes: [{ id: 'old' }], lines: [], frames: [], texts: [] }, at: '2026-12-01T00:00:00.000Z', by: 'gas@example.com' }; },
      restore: async (name, seq, base) => { calls.restore.push([name, seq, base]); if (o.during) o.during(w, els, calls); if (o.loadChange) w.loadDoc.seq = 8; if (o.restoreErr) throw o.restoreErr; return o.restoreReply || { ok: true, saved: { name, updatedAt: 'C4', cas: 1 }, restored: true, from: '2026-12-01T00:00:00.000Z' }; },
      markRestored: (name, at) => { calls.markRestored.push([name, at]); }
    },
    Promise, JSON, Object, Error, String, Number, Array, Set
  };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(MOD + '\nthis.GenoHist = GenoHist;', w);
  w.GenoHist.bind();
  return { w, els, calls, lsWrites, store, curDoc };
}
const tick = () => new Promise(r => setTimeout(r, 0));
async function openFirstOld(p) {
  p.els.btnHistory.click(); await tick(); await tick();
  const btn = allEls(p.els.histList).find(e => e.textContent === '開く' && e.listeners.click);
  btn.click(); await tick(); await tick();
}

async function partD() {
  say('\n■ D 版の履歴の窓: 開いても端末に何も書かない・画面の図は元のまま');
  t('窓の部品に innerHTML を使わない', !/innerHTML/.test(MOD));
  t('窓の補助の文字は 15px（0.9375rem）以上', ['hist-note', 'hist-by', 'hist-tag', 'hist-from'].every(c => { const m = new RegExp('\\.' + c + '\\{[^}]*font-size:([0-9.]+)rem').exec(PAGE); return m && Number(m[1]) >= 0.9375; }));
  const p = page();
  p.els.btnHistory.click(); await tick(); await tick();
  t('一覧を開く（窓が出る）', p.els.histModal.hidden === false && p.calls.hist === 1);
  const txt = p.els.histList.textContent;
  t('一覧に日時・直した人・今の版・どの版から戻したかが出る', /2026-12-03 00:00今の版/.test(txt) && /直した人: 事務所 見本/.test(txt) && /2026-12-01 00:00 の版から戻した版/.test(txt), txt);
  t('危ない文字の直した人はそのまま文字で入る（要素にならない）', txt.includes('直した人: <img src=x onerror=alert(1)>') && !allEls(p.els.histList).some(e => e.id === 'img'), txt);
  t('「開く」は前の版だけ（今の版には無い）', allEls(p.els.histList).filter(e => e.textContent === '開く').length === 2);
  const before = p.lsWrites.length;
  const btn = allEls(p.els.histList).find(e => e.textContent === '開く' && e.listeners.click);
  btn.click(); await tick(); await tick();
  t('前の版を開く（番号を添えて受け取る）', p.calls.histGet === 1 && JSON.stringify(p.calls.histGetArgs) === JSON.stringify(['架空 一郎', 12]));
  t('絵にする間だけ前の版の図に差し替える', p.calls.pictureDoc && JSON.parse(p.calls.pictureDoc).nodes[0].id === 'old');
  t('開いた後、作図の画面の図・選択は元のまま', p.w.state.doc === p.curDoc && p.w.state.selectedId === 'now' && p.w.state.selectedType === 'node' && p.w.layerUI._v === true);
  t('開いても端末に何も書かない（図・下書き・絵の控え）', p.lsWrites.length === before, p.lsWrites);
  t('絵を窓に出す', p.els.histImg.src === 'data:image/png;base64,AAAA' && p.els.histView.hidden === false && p.els.histList.hidden === true);
  t('見出しに日時と直した人', /2026-12-02 00:00 の版（直した人: <img src=x onerror=alert\(1\)>）/.test(p.els.histViewHead.textContent), p.els.histViewHead.textContent);
  /* 絵にする途中で失敗しても元の図に戻る */
  const q = page();
  q.w.getContentBounds = () => { throw new Error('boom'); };
  await openFirstOld(q);
  t('絵にできない時も作図の画面の図は元のまま・空の知らせ', q.w.state.doc === q.curDoc && q.els.histImg.hidden === true);
  /* 保存していない図・名前の違う図では開かない */
  const r = page({ loadedFrom: '' });
  r.els.btnHistory.click(); await tick();
  t('保存した図を開いていない時は一覧を読まない', r.calls.hist === 0 && /保存した図を開いてから/.test(r.calls.alerts[0] || ''));
  const s = page({ histReply: { ok: true, name: '別の 方', cur: 'C', items: [] } });
  s.els.btnHistory.click(); await tick(); await tick();
  t('クラウドの図の名前が違えば一覧を出さない', s.els.histModal.hidden === true && /名前が違う/.test(s.calls.alerts[0] || ''));
}

async function partE() {
  say('\n■ E 戻す');
  {
    const p = page({ unsaved: true });
    await openFirstOld(p);
    const before = p.lsWrites.length;
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick();
    t('確かめの文に日時・直した人・今の版も残ること・保存していない変更がなくなること', /2026-12-02 00:00 の版/.test(p.calls.confirms[0]) && /今の版も版の履歴に残ります/.test(p.calls.confirms[0]) && /保存していない変更はなくなります/.test(p.calls.confirms[0]), p.calls.confirms[0]);
    t('一覧を開いた時の今の版を元の版として送る', JSON.stringify(p.calls.restore) === JSON.stringify([['架空 一郎', 12, 'C3']]), p.calls.restore);
    const saved = JSON.parse(p.store['genogram:doc:架空 一郎']);
    t('戻せた後: 端末の図は前の版の中身・updatedAt は新しい版', saved.updatedAt === 'C4' && saved.nodes[0].id === 'old' && saved.canvasSize.w === 900, saved);
    t('戻せた後: 一覧・最後に開いた図も書く', p.lsWrites.slice(before).join(',') === 'genogram:doc:架空 一郎,genogram:index,genogram:lastClient', p.lsWrites.slice(before));
    t('戻せた後: 同期の基準を新しい版へ・画面の図も前の版・ほかの画面の絵も送る・窓を閉じる',
      JSON.stringify(p.calls.markRestored) === JSON.stringify([['架空 一郎', 'C4']]) && p.w.state.doc.nodes[0].id === 'old' && p.calls.thumbs === 1 && p.els.histModal.hidden === true && p.calls.clean >= 1);
    t('戻せた知らせ', /版に戻しました/.test(p.calls.flash || ''));
  }
  {
    const e = new Error('別の端末で新しい版が保存されていたため、書き込みませんでした'); e.conflict = true;
    const p = page({ restoreErr: e });
    await openFirstOld(p);
    const before = p.lsWrites.length;
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick();
    t('食い違い: 端末に何も書かない・基準を変えない・画面の図は元のまま', p.lsWrites.length === before && p.calls.markRestored.length === 0 && p.w.state.doc === p.curDoc);
    t('食い違い: 開き直すよう知らせる', /ほかの端末で新しい版が保存されていた/.test(p.calls.alerts.join('|')));
  }
  {
    const e = new Error('版の履歴は、事務所か管理者のアカウントで使えます');
    const p = page({ restoreErr: e });
    await openFirstOld(p);
    const before = p.lsWrites.length;
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick();
    t('断り: 端末に何も書かない・理由を出す', p.lsWrites.length === before && p.calls.markRestored.length === 0 && /事務所か管理者/.test(p.calls.alerts.join('|')));
  }
  {
    const p = page({ restoreReply: { ok: true, saved: { name: '架空 一郎', updatedAt: 'C3' }, restored: false } });
    await openFirstOld(p);
    const before = p.lsWrites.length;
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick();
    t('今と同じ中身: 端末に何も書かない・戻す必要はなかったと知らせる', p.lsWrites.length === before && p.calls.markRestored.length === 0 && /戻す必要はありませんでした/.test(p.calls.alerts.join('|')));
  }
  {
    const p = page({ confirm: false });
    await openFirstOld(p);
    p.els.btnHistRestore.click(); await tick(); await tick();
    t('確かめでやめた時は送らない', p.calls.restore.length === 0);
  }
  {
    const p = page({ unsynced: true });
    await openFirstOld(p);
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick();
    t('クラウドへまだ送っていない端末の図は、戻す前に別の名前で残し、知らせる', JSON.stringify(p.calls.keep) === JSON.stringify(['架空 一郎']) && p.calls.restore.length === 1 && /として残しました/.test(p.calls.alerts.join('|')));
  }
  {
    const p = page({ loadChange: true });
    await openFirstOld(p);
    const before = p.lsWrites.length;
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick();
    t('待つ間に別の図を開いた時は、画面と端末の図を変えない', p.lsWrites.length === before && p.calls.markRestored.length === 0 && p.w.state.doc === p.curDoc && /開いている図は変えていません/.test(p.calls.flash || ''));
  }
}

async function partE2() {
  say('\n■ E2 戻す（反証レビュー 2026-12-06 の3件）');
  {
    const p = page({ duringGet: (w, els, calls) => { w.GenoHist.close(); calls.hiddenDuringGet = els.histModal.hidden; } });
    await openFirstOld(p);
    t('前の版を「開く」の通信を待つ間は、×・Esc で閉じられる（止めるのは戻す間だけ）', p.calls.hiddenDuringGet === true && p.els.histModal.hidden === true);
  }
  {
    const p = page({ during: (w, els, calls) => { w.GenoHist.close(); calls.hiddenDuring = els.histModal.hidden; } });
    await openFirstOld(p);
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick();
    t('戻す通信を待つ間は、×・Esc・外側を押しても窓を閉じない', p.calls.hiddenDuring === false);
    t('戻す前と画面を差し替える前に、まとめ反映を止める', p.calls.abortBf >= 2, p.calls.abortBf);
  }
  {
    const p = page({ during: (w) => { w.state.doc = { nodes: [{ id: 'edited' }], lines: [], frames: [], texts: [] }; } });
    await openFirstOld(p);
    const before = p.lsWrites.length;
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick(); await tick();
    t('待つ間に画面の図が変わった時: 画面の図・端末の図・同期の基準を変えない',
      p.lsWrites.length === before && p.calls.markRestored.length === 0 && p.w.state.doc.nodes[0].id === 'edited' && p.calls.thumbs === 0, p.lsWrites.slice(before));
    t('待つ間に画面の図が変わった時: クラウドでは戻したこと・画面は差し替えていないことを知らせる', /クラウドでは .* の版に戻しました/.test(p.calls.alerts.join('|')) && /画面の図は差し替えていません/.test(p.calls.alerts.join('|')), p.calls.alerts);
  }
  {
    const p = page({ restoreErr: new Error('新しい保存先の応答が時間切れになりました。もう一度お試しください（保存は、読み込み直して確かめてください）') });
    await openFirstOld(p);
    const before = p.lsWrites.length;
    p.els.btnHistRestore.click(); await tick(); await tick(); await tick();
    const a = p.calls.alerts.join('|');
    t('時間切れ: 端末に何も書かない・「変わっていません」と言い切らず、版の履歴で確かめるよう出す',
      p.lsWrites.length === before && p.calls.markRestored.length === 0 && !/変わっていません/.test(a) && /版の履歴を開き直すと確かめられます/.test(a), a);
  }
}

async function partF() {
  say('\n■ F 現場の端末');
  const p = page({ field: true });
  t('現場の端末はボタンを隠し、押しても何もしない', p.els.btnHistory.hidden === true && !(p.els.btnHistory.listeners.click || []).length);
}

(async () => {
  await partA();
  partC();
  await partD();
  await partE();
  await partE2();
  await partF();
  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
