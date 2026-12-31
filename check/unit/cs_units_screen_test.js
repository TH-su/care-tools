/* 週間計画の画面が「受け口 cs-units の答えを読むだけ」になったことの試験（2026-12-12 新設・代表者の指示 2026-12-12）
   実行: node check/unit/cs_units_screen_test.js
   何を守るか:
     1. 数えられない時（na: 新しい保存先でない・現場の端末・ログインなし）は受け口を呼ばず、集計の段と一覧の数の欄が「—」（0 を出さない）で、理由の1行が出る
     2. 失敗（fail）は「単位を数えられませんでした」と［数え直す］。数の欄は「—」
     3. ok は受け口の答え（偽物は cs-units-calc.js の compute で数える＝本物と同じ式）の数がそのまま集計の段・一覧に出る
     4. 遅れて届いた古い答え（後から別の取り直しが始まった）は捨てる
     5. 答えが無い・古い時に ev.units を書き換えない（0 や空を書かない）。答えが今の本文の答えの時だけ書く
     6. 送る本文に支援内容（detail）・メモ（notes）・氏名・居室が入らない（予定は7項目だけ）
     7. 月の途中で介護度が変わる方は「要介護2→要介護3」と出し、限度額は重い方
     8. 知らせ（期間の外・マスタに居ない ほか）の文
     21. 数える月の1組（rate-versions.js）: 月が替わると送る報酬マスタ・事業所情報が替わる・本文に余計な鍵を足さない・部品が無くても今と同じ本文・そろわない月の帯
     22. 端末の控えの単位の書き直しは、控えと画面で施設の確定が違う時はしない
   画面の HTML から受け口の区画（「受け口 cs-units の答えを読む」〜 COLORS の前）と集計の段・一覧の関数を切り出し、
   DOM・ログイン・保存先の偽物の上で動かす（node だけ・ブラウザは使わない）。氏名は架空の記号的な語だけ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'care-schedule.html'), 'utf8');
const CUC = require(path.join(ROOT, 'cs-units-calc.js'));
const RV_SRC = fs.readFileSync(path.join(ROOT, 'rate-versions.js'), 'utf8');

let pass = 0, fail = 0;
function ok(name, cond, info) { if (cond) pass++; else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 400))); } }
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), { got: a, want: b }); }

function scanBlock(src, from, open, close) {
  let depth = 0, seen = false, q = null;
  for (let i = from; i < src.length; i++) {
    const c = src[i], n = src[i + 1], p = src[i - 1];
    if (q) { if (c === q && p !== '\\') q = null; continue; }
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); if (e < 0) return -1; i = e; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === open) { depth++; seen = true; }
    else if (c === close) { depth--; if (seen && depth === 0) return i; }
  }
  return -1;
}
function grabFn(name) {
  const start = SRC.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('関数が見つかりません: ' + name);
  const end = scanBlock(SRC, start, '{', '}');
  return SRC.slice(start + 1, end + 1);
}
/* escHtml は正規表現の中の引用符で切り出しの数え方が狂うので、1行の定義をそのまま拾う */
const ESC = (SRC.match(/\nfunction escHtml\(s\) \{\n[^\n]*\n\}/) || [''])[0];
const BEGIN = SRC.indexOf('/* ── 受け口 cs-units の答えを読む');
const END = SRC.indexOf('\nconst COLORS = {', BEGIN);
ok('受け口の区画が画面にある', BEGIN > 0 && END > BEGIN);
const BLOCK = SRC.slice(BEGIN, END);

/* ── 偽の DOM（id で引く要素だけ） ── */
function makeEl(id) {
  const el = { id, textContent: '', innerHTML: '', hidden: false, style: {}, attrs: {},
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, on) { if (on) this._s.add(c); else this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; } };
  return el;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 決まった時刻を指す時計（引数つきの new Date はそのまま） */
function clockAt(iso) {
  const at = new Date(iso).getTime();
  return class extends Date { constructor(...a) { if (a.length) super(...a); else super(at); } static now() { return at; } };
}

function makeBox(opt) {
  const els = {};
  const $ = (sel) => { const id = sel.replace(/^#/, ''); return els[id] || (els[id] = makeEl(id)); };
  const store = { su_device_role: opt.field ? 'field' : 'office' };
  const calls = [];
  const notes = [];
  const box = {
    console, JSON, Math, Number, String, Array, Object, Set, Map, Promise, Date: opt.now ? clockAt(opt.now) : Date, isFinite, parseInt, isNaN, Error,
    setTimeout, clearTimeout,
    document: { hidden: false, addEventListener() {}, querySelectorAll() { return []; } },
    localStorage: { getItem: (k) => (k in store ? store[k] : null) },
    window: {},
    $,
    els, calls, notes,
  };
  box.window.SUKv = { routed: () => !!opt.routed };
  box.window.SUAuth = {
    STATUS: { OK: 'ok' },
    check: async () => ({ status: opt.login === false ? 'nologin' : 'ok', role: opt.role || 'office' }),
    client: () => ({ functions: { invoke: (name, arg) => {
      const body = JSON.parse(JSON.stringify(arg.body));
      calls.push({ name, body });
      return opt.invoke(body, calls.length);
    } } }),
  };
  box.SUAuth = box.window.SUAuth; box.SUKv = box.window.SUKv;   /* ブラウザでは window の物がそのまま名前で読める */
  vm.createContext(box);
  /* 数える月の1組を選ぶ部品（本物）。改定の予定の表は 21. だけが架空の物を渡す（ほかの場面の結果が実際の日付で変わらないように） */
  if (opt.rv !== false) vm.runInContext(RV_SRC, box);
  if (opt.national) { const RV = box.window.SURateVersions, pick = RV.resolve; RV.resolve = (ym, saved) => pick(ym, saved, { national: opt.national, plan: [] }); }
  else if (opt.plan) box.window.KaiteiPlan = { ITEMS: opt.plan };
  const pre = [
    'var SU_DEVICE_KEY = "su_device_role";',
    'var SIM_ON = false; var SIM = { kind: "sim", plan: null };',
    'var DB = { residents: [], office: null, rateMaster: null, currentResidentId: null };',
    'var FEE_PER_UNIT = 10;',
    "var RATE_DISCLAIMER = '参考値';",
    "var DAYS_JA = ['月','火','水','木','金','土','日'];",
    "var TOKUTEI_LIMIT_NOTE = '特定施設';",
    'function csNote_(w, e) { notes.push(w); }',
    'function csAuthLoad_() { return Promise.resolve(); }',
    'function csProfileUnitPrice_() { return 0; }',
    'function csRenderOrDefer_() { renderSummaryBar(DB.residents.find(function (r) { return r.id === DB.currentResidentId; })); }',
    'function renderResidentListTable_stub() {}',
    'function csEditedText_() { return ""; }',
    'function isTokuteiFacility_() { return false; }',
    'function csVisibleResidents() { return DB.residents; }',
    'function csResidentSort() { return 0; }',
    'function csDcDays_() { return [0, 1, 2, 3, 4, 5]; }',
    'function csHasDaycare_() { return true; }',
    'var CS_DC_DAYS_DEFAULT = [0, 1, 2, 3, 4, 5];',
    'function csDcDayHead_() {}',
    'function residentDaycareDays_(res, days) { return days.map(function () { return false; }); }',
    'function residentCatMismatchCount_() { return 0; }',
    'function csIsMasterLinked_(r) { return !!(r && r.masterId != null && r.masterId !== ""); }',
  ].join('\n');
  vm.runInContext(pre + '\n' + grabFn('suGetDeviceRole') + '\n' + ESC + '\n' + grabFn('careLevelShort_') + '\n' + BLOCK + '\n'
    + grabFn('renderSummaryBar') + '\n' + grabFn('renderResidentListTable') + '\n' + grabFn('recalcAllEventUnits') + '\n'
    + 'this.__api = { csU_: csU_, csUnitsRefresh_: csUnitsRefresh_, csUnitsKick_: csUnitsKick_, csUBody_: csUBody_, computeResidentSummary: computeResidentSummary, renderSummaryBar: renderSummaryBar,'
    + ' renderResidentListTable: renderResidentListTable, recalcAllEventUnits: recalcAllEventUnits, getUnitBreakdown: getUnitBreakdown, getEventCoverage: getEventCoverage,'
    + ' csURmSnap_: csURmSnap_, csUMergeDropUnits_: csUMergeDropUnits_, setDB: function (d) { DB = d; }, getDB: function () { return DB; }, setSim: function (on, kind, plan) { SIM_ON = on; SIM.kind = kind; SIM.plan = plan; } };', box);
  /* renderSummaryBar の中の csPlanRenderBar_ は typeof で守られている */
  return box;
}

/* 架空の利用者（氏名は記号的な語・居室も架空） */
function fakeDb() {
  return { currentResidentId: 'r1', office: null, rateMaster: null, residents: [
    { id: 'r1', name: '試験 甲', room: '901', masterId: 7001, careLevel: '要介護2', copayRate: 1, welfareEquipUnits: 300, events: [
      { id: 'a1', dayOfWeek: 0, serviceType: 'visit', category: '身体１', startTime: '10:00', endTime: '10:30', detail: '架空の支援内容', notes: '架空のメモ', units: 111, bathing: false },
      { id: 'a2', dayOfWeek: 2, serviceType: 'daycare', category: '', startTime: '09:30', endTime: '16:00', detail: '入浴', notes: '', units: 222, bathing: true }] },
    { id: 'r2', name: '見本 乙', room: '902', careLevel: '要介護4', copayRate: 2, welfareEquipUnits: 0, events: [
      { id: 'b1', dayOfWeek: 1, serviceType: 'visit', category: '身体２', startTime: '08:00', endTime: '09:00', detail: '', notes: '', units: 333, bathing: false }] },
  ] };
}
/* 本物の受け口と同じ順で数える偽物（cs-units-calc.js） */
function realAnswer(body, levels) {
  const ym = body.ym;
  const end = ym + '-' + String(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()).padStart(2, '0');
  const full = (lv, src) => [{ from: ym + '-01', to: end, level: lv || '', src }];
  const nomaster = [];
  const residents = body.residents.map((r) => {
    let sp;
    if (typeof r.levelOverride === 'string') sp = full(r.levelOverride, 'plan');
    else if (r.masterId != null) { const g = levels ? levels(String(r.masterId), ym, end) : full(r.careLevel, 'cert'); if (g) sp = g; else { nomaster.push(r.id); sp = full(r.careLevel, 'nomaster'); } }
    else sp = full(r.careLevel, 'plan');
    return { id: r.id, spans: sp, events: r.events, welfareEquipUnits: r.welfareEquipUnits, copayRate: r.copayRate };
  });
  const out = JSON.parse(JSON.stringify(CUC.compute({ ym, asOf: body.asOf, rateMaster: body.rateMaster, office: body.office, baseUnitPrice: body.baseUnitPrice, residents })));
  nomaster.forEach((id) => out.residents[id].notices.push({ kind: 'nomaster' }));
  return out;
}

(async () => {
  console.log('1. 数えられない時（na）');
  for (const [name, opt] of [['新しい保存先でない', { routed: false }], ['現場の端末', { routed: true, field: true }], ['ログインしていない', { routed: true, login: false }], ['現場のアカウント', { routed: true, role: 'field' }]]) {
    const box = makeBox(Object.assign({ invoke: () => { throw new Error('呼ばない'); } }, opt));
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok(name + ': 状態は na・受け口を呼ばない', A.csU_.state === 'na' && box.calls.length === 0, A.csU_.state);
    const s = A.computeResidentSummary(A.getDB().residents[0]);
    ok(name + ': 集計の数は null（0 を出さない）', s.na === true && s.monthUnits === null && s.limit === null && s.pct === null && s.fee === null && s.copayAmt === null, s);
    A.renderSummaryBar(A.getDB().residents[0]);
    const E = box.els;
    eq(name + ': 集計の段は「—」', [E['sum-week'].textContent, E['sum-month'].textContent, E['sum-total'].textContent, E['sum-limit'].textContent, E['sum-copay'].textContent, E['sum-pct'].textContent],
      ['—', '—', '—', '—', '—円', '—%']);
    eq(name + ': 理由の1行', [E['sum-units-note'].textContent, E['sum-units-note'].style.display, E['sum-units-retry'].hidden], ['単位は、ログインしている事務所の端末で数えます', '', true]);
    A.renderResidentListTable();
    const row = E['rl-tbody'].innerHTML.split('</tr>')[0];   /* 1人目（福祉用具 300 は入力の値なのでそのまま出す） */
    ok(name + ': 一覧の数の欄は「—」で 0 を出さない', /<td>—<\/td><td>—<\/td><td>300<\/td><td class="rl-mid">—<\/td><td class="rl-fee">—<\/td><td class="rl-fee rl-fee-exp">—<\/td>$/.test(row) && !/>0<\/td>/.test(row), row.slice(0, 600));
    ok(name + ': 一覧の合計も「—」', /¥—/.test(E['rl-total'].innerHTML) && /rl-fee rl-fee-exp">—/.test(E['rl-tfoot'].innerHTML));
    eq(name + ': 内訳は空・超過の色の判定は無し', [A.getUnitBreakdown(A.getDB().residents[0].events[0], A.getDB().residents[0]), A.getEventCoverage(A.getDB().residents[0].events, A.getDB().residents[0])], [[], null]);
  }

  console.log('2. 失敗（fail）');
  {
    const box = makeBox({ routed: true, invoke: async () => ({ data: null, error: { name: 'FunctionsHttpError' } }) });
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok('状態は fail・失敗を記録に残す', A.csU_.state === 'fail' && box.notes.includes('単位の受け口'), [A.csU_.state, box.notes]);
    A.renderSummaryBar(A.getDB().residents[0]);
    eq('「単位を数えられませんでした」と［数え直す］', [box.els['sum-units-note'].textContent, box.els['sum-units-retry'].hidden], ['単位を数えられませんでした（通信を確かめてください）', false]);
    eq('数の欄は「—」', box.els['sum-month'].textContent, '—');
    const before = A.getDB().residents.map((r) => r.events.map((e) => e.units));
    A.recalcAllEventUnits();
    eq('失敗の時は ev.units を書き換えない', A.getDB().residents.map((r) => r.events.map((e) => e.units)), before);
  }
  {
    const box = makeBox({ routed: true, invoke: async () => ({ data: { ok: true, residents: [] } }) });
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok('形の崩れた答えも fail', A.csU_.state === 'fail');
  }

  console.log('3. ok（受け口の答えをそのまま出す）');
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body), error: null }) });
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok('状態は ok・1回だけ呼ぶ', A.csU_.state === 'ok' && box.calls.length === 1 && box.calls[0].name === 'cs-units');
    const body = box.calls[0].body;
    const want = realAnswer(body).residents.r1;
    A.renderSummaryBar(A.getDB().residents[0]);
    const E = box.els;
    eq('集計の段は答えの数', [E['sum-level'].textContent, E['sum-limit'].textContent, E['sum-week'].textContent, E['sum-month'].textContent, E['sum-welfare'].textContent, E['sum-total'].textContent, E['sum-copay'].textContent],
      [want.level, want.limit.toLocaleString(), want.weekUnits.toLocaleString(), want.monthUnits.toLocaleString(), want.welfareUnits.toLocaleString(), want.totalUnits.toLocaleString(), want.copayAmt.toLocaleString() + '円']);
    eq('知らせが無ければ理由の行は出さない', [E['sum-units-note'].textContent, E['sum-units-note'].style.display], ['', 'none']);
    A.renderResidentListTable();
    const row = E['rl-tbody'].innerHTML;
    ok('一覧の行に月の単位・報酬額', row.includes('<td>' + want.monthUnits.toLocaleString() + '</td>') && row.includes('>' + want.fee.toLocaleString() + '</td>'), row.slice(0, 500));
    const w2 = realAnswer(body).residents.r2;
    ok('一覧の合計は2人の報酬額の和', E['rl-total'].innerHTML.includes('¥' + (want.fee + w2.fee).toLocaleString()));
    eq('内訳は答えの breakdown', A.getUnitBreakdown(A.getDB().residents[0].events[0], A.getDB().residents[0]), want.events.a1.breakdown);
    /* ev.units は今の本文の答えの時だけ書く */
    A.recalcAllEventUnits();
    eq('答えが今の本文の答えなら ev.units を書く', A.getDB().residents[0].events.map((e) => e.units), [want.events.a1.units, want.events.a2.units]);
    A.getDB().residents[1].events[0].startTime = '20:00';   /* 中身を変えた＝今の答えは古い */
    A.getDB().residents[1].events[0].units = 99999;          /* 前の値（古い答えで書き換えられたら分かる値） */
    const keep = 99999;
    A.recalcAllEventUnits();
    eq('答えが古い（中身を変えた後）時は ev.units を書き換えない', A.getDB().residents[1].events[0].units, keep);

    console.log('6. 送る本文');
    const sent = JSON.stringify(body);
    ok('支援内容・メモ・氏名・居室・保存された単位を送らない', !/架空の支援内容|架空のメモ|試験 甲|見本 乙|"room"|"name"|"detail"|"notes"|"units"/.test(sent), sent.slice(0, 300));
    eq('予定は7項目だけ', Object.keys(body.residents[0].events[0]).sort(), ['bathing', 'category', 'dayOfWeek', 'endTime', 'id', 'serviceType', 'startTime']);
    eq('利用者は番号・マスタの番号・介護度・福祉用具・負担割合・予定', Object.keys(body.residents[0]).sort(), ['careLevel', 'copayRate', 'events', 'id', 'masterId', 'welfareEquipUnits']);
    ok('月と基準の日は日本時間の今日', /^\d{4}-\d{2}$/.test(body.ym) && body.asOf.slice(0, 7) === body.ym);
  }

  console.log('4. 遅れて届いた古い答えを捨てる');
  {
    let release1;
    const box = makeBox({ routed: true, invoke: (body, n) => {
      if (n === 1) return new Promise((r) => { release1 = () => r({ data: { ok: true, residents: { r1: Object.assign(realAnswer(body).residents.r1, { monthUnits: 1 }) } } }); });
      return Promise.resolve({ data: realAnswer(body) });
    } });
    const A = box.__api; A.setDB(fakeDb());
    const p1 = A.csUnitsRefresh_(true);
    for (let i = 0; i < 20 && !release1; i++) await sleep(5);
    A.getDB().residents[0].events[0].startTime = '11:00';   /* 新しい編集 */
    await A.csUnitsRefresh_(true);
    release1(); await p1;
    const s = A.computeResidentSummary(A.getDB().residents[0]);
    ok('後から始めた取り直しの答えが残り、先の答え（monthUnits=1）は捨てる', box.calls.length === 2 && A.csU_.state === 'ok' && s.monthUnits !== 1 && s.monthUnits === realAnswer(box.calls[1].body).residents.r1.monthUnits, s.monthUnits);
  }

  console.log('7. 月の途中で介護度が変わる方・8. 知らせの文');
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body, (mid, ym, end) => (mid === '7001'
      ? [{ from: ym + '-01', to: ym + '-10', level: '要介護2', src: 'hist' }, { from: ym + '-11', to: end, level: '要介護3', src: 'cert' }] : null)) }) });
    const A = box.__api; const db = fakeDb(); db.residents[1].masterId = 7002; A.setDB(db);
    await A.csUnitsRefresh_(true);
    const s = A.computeResidentSummary(A.getDB().residents[0]);
    eq('限度額は重い方（要介護3）', s.limit, 27048);
    A.renderSummaryBar(A.getDB().residents[0]);
    eq('集計の段の介護度は「要介護2→要介護3」', box.els['sum-level'].textContent, '要介護2→要介護3');
    ok('変わり目の知らせの文', /^月の途中で介護度が変わります（要介護2→要介護3）。限度額は重い方で数えています$/.test(box.els['sum-units-note'].textContent), box.els['sum-units-note'].textContent);
    A.renderResidentListTable();
    ok('一覧の介護度は「2→3」', box.els['rl-tbody'].innerHTML.includes('<td class="rl-mid">2→3</td>'));
    A.setDB(Object.assign(A.getDB(), { currentResidentId: 'r2' }));
    A.renderSummaryBar(A.getDB().residents[1]);
    eq('入居者マスタに居ない方の知らせ', box.els['sum-units-note'].textContent, '入居者マスタに居ないため、週間計画の介護度で数えています');
  }
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body, (mid, ym) => [{ from: ym + '-01', to: ym + '-05', level: '要介護2', src: 'cert' }, { from: ym + '-06', to: ym + '-28', level: '要介護2', src: 'outside' }]) }) });
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    A.renderSummaryBar(A.getDB().residents[0]);
    ok('期間の外・穴の日の知らせ', /^認定の期間の外の日が23日あり、今の介護度で数えています／介護度の分からない日が\d+日あり、近い日の介護度で数えています$/.test(box.els['sum-units-note'].textContent), box.els['sum-units-note'].textContent);
  }

  console.log('9. 予約の編集の砂場はその方に予約の介護度（levelOverride）を付ける');
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body) }) });
    const A = box.__api; const db = fakeDb(); db.residents[0].careLevel = '要介護5'; A.setDB(db);
    A.setSim(true, 'plan', { resId: 'r1', careLevel: '要介護5' });
    const b = A.csUBody_();
    eq('予約の方だけ levelOverride', [b.residents[0].levelOverride, b.residents[1].levelOverride], ['要介護5', undefined]);
    A.setSim(true, 'sim', null);
    eq('試算では付けない', A.csUBody_().residents[0].levelOverride, undefined);
  }

  console.log('10. きっかけの最初の1回はすぐ呼び、続けて来たきっかけは 400ms でまとめて1回（前の答えを今の答えのように出す間を短く）');
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body) }) });
    const A = box.__api; const db = fakeDb(); A.setDB(db);
    A.csUnitsKick_(false);
    await sleep(60);
    ok('最初のきっかけは 400ms を待たずに呼ぶ（60ms で ok）', box.calls.length === 1 && A.csU_.state === 'ok', [box.calls.length, A.csU_.state]);
    db.residents[0].welfareEquipUnits = 111; A.csUnitsKick_(false);
    db.residents[0].welfareEquipUnits = 222; A.csUnitsKick_(false);
    await sleep(60);
    ok('400ms の間に続いたきっかけはすぐには呼ばない', box.calls.length === 1, box.calls.length);
    await sleep(500);
    ok('続いたきっかけは最後の中身で1回だけ呼ぶ', box.calls.length === 2 && box.calls[1].body.residents[0].welfareEquipUnits === 222 && A.csU_.state === 'ok', [box.calls.length, box.calls[1] && box.calls[1].body.residents[0].welfareEquipUnits]);
  }

  /* ── 11〜14（2026-12-12 反証レビューの5件の直し）: 区画の中の関数をそのまま使う。待つ長さの試験は、偽の箱の時計を 1/100 に縮めて回す ── */
  const more = (box) => { vm.runInContext('this.__more = { csUCan_: csUCan_, csUnitsWait_: csUnitsWait_, csUnitsBusy_: csUnitsBusy_, csUDropUnits_: csUDropUnits_, csUEvMoved_: csUEvMoved_, csUnitsRetry_: csUnitsRetry_, WAIT: CS_UNITS_WAIT_MS };', box); return box.__more; };
  const fastClock = (box) => { box.asked = []; box.setTimeout = (fn, ms) => { box.asked.push(Number(ms) || 0); return setTimeout(fn, Math.max(0, Math.floor((Number(ms) || 0) / 100))); }; };

  console.log('11. 中身を変えた方は、数え直しの間に前の答えを今の答えのように出さない（「—」と「単位を数えています」）');
  {
    let hold = null;
    const box = makeBox({ routed: true, invoke: (body, n) => {
      if (n === 1) return Promise.resolve({ data: realAnswer(body) });
      return new Promise((r) => { hold = () => r({ data: realAnswer(body) }); });
    } });
    const A = box.__api; const db = fakeDb(); A.setDB(db);
    await A.csUnitsRefresh_(true);
    A.recalcAllEventUnits();
    const r1 = db.residents[0], r2 = db.residents[1];
    const old = A.computeResidentSummary(r1), old2 = A.computeResidentSummary(r2);
    const oldBd = A.getUnitBreakdown(r1.events[0], r1);
    ok('前提: 1回目の答えで数が出ている', old.monthUnits > 0 && oldBd.length > 0 && old2.monthUnits > 0, [old.monthUnits, oldBd.length]);
    r1.events[0].category = '生活２';   /* 身体１ → 生活２ */
    A.recalcAllEventUnits();            /* 保存の後と同じ（取り直しを頼む） */
    for (let i = 0; i < 20 && !hold; i++) await sleep(5);
    ok('数え直しが走っている（loading）', A.csU_.state === 'loading' && box.calls.length === 2, [A.csU_.state, box.calls.length]);
    eq('変えた方の内訳は前の区分の数を出さない（空）', A.getUnitBreakdown(r1.events[0], r1), []);
    const s = A.computeResidentSummary(r1);
    ok('変えた方の集計は「—」（前の月の単位・使用率を出さない）', s.na === true && s.monthUnits === null && s.pct === null, [s.monthUnits, s.pct]);
    A.renderSummaryBar(r1);
    eq('集計の段は「—」と「単位を数えています」', [box.els['sum-month'].textContent, box.els['sum-pct'].textContent, box.els['sum-units-note'].textContent, box.els['sum-units-retry'].hidden], ['—', '—%', '単位を数えています', true]);
    eq('変えていない方は前の答えのまま（数が消えない）', A.computeResidentSummary(r2).monthUnits, old2.monthUnits);
    A.renderResidentListTable();
    const rows = box.els['rl-tbody'].innerHTML.split('</tr>');
    ok('一覧も変えた方だけ「—」', /<td>—<\/td><td>—<\/td>/.test(rows[0]) && rows[1].includes('<td>' + old2.monthUnits.toLocaleString() + '</td>'), rows.slice(0, 2).map((x) => x.slice(0, 200)));
    ok('一覧の合計は、1人でも「—」なら「—」（数えた方だけの和を合計として出さない）', /¥—/.test(box.els['rl-total'].innerHTML) && /rl-fee rl-fee-exp">—/.test(box.els['rl-tfoot'].innerHTML), box.els['rl-total'].innerHTML);
    hold(); await A.csU_.pend;
    const now = A.computeResidentSummary(r1);
    ok('答えが届いたら今の答えを出す', A.csU_.state === 'ok' && now.monthUnits === realAnswer(box.calls[1].body).residents.r1.monthUnits && now.monthUnits !== null, now.monthUnits);
    eq('答えが届いた後の内訳は新しい区分の数', A.getUnitBreakdown(r1.events[0], r1), realAnswer(box.calls[1].body).residents.r1.events.a1.breakdown);
    /* 400ms の間（まとめて1回の待ち）に変えた時も、前の答えを出さない */
    r1.welfareEquipUnits = 999; A.csUnitsKick_(false);
    ok('まとめの待ちの間に変えた方も「—」', A.computeResidentSummary(r1).monthUnits === null && A.computeResidentSummary(r2).monthUnits !== null);
    for (let i = 0; i < 40 && !hold; i++) await sleep(20);
  }
  {
    /* 報酬マスタ・事業所情報が変わった時は全員「—」 */
    let hold = null;
    const box = makeBox({ routed: true, invoke: (body, n) => (n === 1 ? Promise.resolve({ data: realAnswer(body) }) : new Promise((r) => { hold = () => r({ data: realAnswer(body) }); })) });
    const A = box.__api; const db = fakeDb(); A.setDB(db);
    await A.csUnitsRefresh_(true);
    db.office = { visit: { tokuteiJigyosho: 0 } };
    A.recalcAllEventUnits();
    ok('事業所情報を変えた後の数え直しの間は全員「—」', A.computeResidentSummary(db.residents[0]).monthUnits === null && A.computeResidentSummary(db.residents[1]).monthUnits === null);
    for (let i = 0; i < 20 && !hold; i++) await sleep(5);
    if (hold) { hold(); await A.csU_.pend; }
  }
  {
    /* 待ち切れた時（受け口が答えない）: 待ちは CS_UNITS_WAIT_MS で終わり、変えた方は「—」のまま（印刷・送信は「—」・単位を書き直さない） */
    const box = makeBox({ routed: true, invoke: (body, n) => (n === 1 ? Promise.resolve({ data: realAnswer(body) }) : new Promise(() => {})) });
    fastClock(box);
    const A = box.__api, M = more(box); const db = fakeDb(); A.setDB(db);
    await A.csUnitsRefresh_(true); A.recalcAllEventUnits();
    const u0 = db.residents[0].events.map((e) => e.units);
    db.residents[0].events[0].category = '生活２';
    A.recalcAllEventUnits();
    const t0 = Date.now();
    await M.csUnitsWait_(M.WAIT);
    ok('待ちは受け口の打ち切りと同じ長さで終わる（縮めた時計で 150ms 前後）', Date.now() - t0 < 1500, Date.now() - t0);
    await A.csU_.pend;
    ok('答えが来ないまま打ち切り＝失敗（［数え直す］）', A.csU_.state === 'fail', A.csU_.state);
    eq('変えた方の集計は「—」のまま', A.computeResidentSummary(db.residents[0]).monthUnits, null);
    A.recalcAllEventUnits();
    eq('答えが無い時は ev.units を書き直さない', db.residents[0].events.map((e) => e.units), u0);
  }

  console.log('12. 中身（送る7項目）を変えた予定は前の単位を外す（答えが届かないまま送っても前の区分の単位を送らない）');
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body) }) });
    const A = box.__api, M = more(box); const db = fakeDb(); A.setDB(db);
    for (const k of ['category', 'serviceType', 'dayOfWeek', 'startTime', 'endTime', 'bathing', 'id']) {
      const prev = Object.assign({}, db.residents[0].events[0]);
      const ev = Object.assign({}, prev, { [k]: k === 'dayOfWeek' ? 3 : (k === 'bathing' ? true : 'x') });
      M.csUDropUnits_(prev, ev);
      ok(k + ' を変えた予定は単位を外す（JSON に units が出ない）', ev.units === undefined && !/"units"/.test(JSON.stringify(ev)), JSON.stringify(ev));
    }
    const prev = Object.assign({}, db.residents[0].events[0]);
    const same = Object.assign({}, prev, { detail: '架空の別の支援内容', notes: '架空の別のメモ' });
    M.csUDropUnits_(prev, same);
    eq('支援内容・メモだけを変えた予定は単位を残す', same.units, 111);
    const ev = Object.assign({}, prev, { category: '生活２' });
    M.csUDropUnits_(prev, ev);
    eq('外した後も項目の並びは変えない（units の位置のまま）', Object.keys(ev), Object.keys(prev));
    db.residents[0].events[0] = ev;
    await A.csUnitsRefresh_(true); A.recalcAllEventUnits();
    const want = realAnswer(box.calls[box.calls.length - 1].body).residents.r1.events.a1.units;
    ok('答えが届いたら新しい区分の単位が同じ位置に入る', ev.units === want && Object.keys(ev).join() === Object.keys(prev).join(), [ev.units, want]);
    const noUnits = { id: 'z', serviceType: 'visit', category: '身体１', dayOfWeek: 0, startTime: '10:00', endTime: '10:30' };
    M.csUDropUnits_(null, noUnits);
    ok('単位を持たない予定に units の項目を足さない', !Object.prototype.hasOwnProperty.call(noUnits, 'units'));
  }

  console.log('13. ログインを確かめられない（通信など）時は失敗として［数え直す］を出す・スイッチを読めてから数え直す');
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body) }) });
    box.SUAuth.STATUS.ERROR = 'error';
    box.SUAuth.check = async () => ({ status: 'error', message: '通信' });
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok('確かめの通信の失敗は fail（na の「ログインしている事務所の端末で」ではない）', A.csU_.state === 'fail' && box.calls.length === 0, [A.csU_.state, A.csU_.why]);
    A.renderSummaryBar(A.getDB().residents[0]);
    eq('「単位を数えられませんでした」と［数え直す］', [box.els['sum-units-note'].textContent, box.els['sum-units-retry'].hidden], ['単位を数えられませんでした（通信を確かめてください）', false]);
    box.SUAuth.check = async () => ({ status: 'ok', role: 'office' });
    more(box).csUnitsRetry_(); await A.csU_.pend;
    ok('［数え直す］で数え直せる', A.csU_.state === 'ok' && box.calls.length === 1, A.csU_.state);
  }
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body) }) });
    box.SUAuth.STATUS.ERROR = 'error';
    box.SUAuth.check = async () => { throw new Error('架空の通信の失敗'); };
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok('確かめが例外を出した時も fail', A.csU_.state === 'fail', A.csU_.state);
  }
  {
    const box = makeBox({ routed: true, login: false, invoke: async (body) => ({ data: realAnswer(body) }) });
    box.SUAuth.STATUS.ERROR = 'error';
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok('ログインしていない時は今までどおり na（理由はログイン）', A.csU_.state === 'na' && A.csU_.why === 'login', [A.csU_.state, A.csU_.why]);
  }
  {
    /* スイッチをまだ読めていない（SUKv._flags() が null）間は「新しい保存先でない」。読めたら数え直す */
    const box = makeBox({ routed: false, invoke: async (body) => ({ data: realAnswer(body) }) });
    fastClock(box);
    let flags = null;
    box.SUKv.routed = () => !!(flags && flags.supabase && flags.supabase.care_schedule_v2);
    box.SUKv._flags = () => flags;
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok('読めていない間は na（route）・受け口は呼ばない', A.csU_.state === 'na' && A.csU_.why === 'route' && box.calls.length === 0);
    await sleep(30);
    flags = { supabase: { care_schedule_v2: true } };
    for (let i = 0; i < 50 && A.csU_.state !== 'ok'; i++) await sleep(10);
    ok('スイッチが読めたら数え直して ok', A.csU_.state === 'ok' && box.calls.length === 1, [A.csU_.state, box.calls.length]);
  }
  {
    /* 端末の控えの古い「切」で起動し、読み直しで「入」が届いた時も数え直す */
    const box = makeBox({ routed: false, invoke: async (body) => ({ data: realAnswer(body) }) });
    fastClock(box);
    let flags = { supabase: {} };
    box.SUKv.routed = () => !!(flags && flags.supabase && flags.supabase.care_schedule_v2);
    box.SUKv._flags = () => flags;
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok('控えの「切」の間は na（route）', A.csU_.state === 'na' && A.csU_.why === 'route' && box.calls.length === 0);
    await sleep(25);
    flags = { supabase: { care_schedule_v2: true } };   /* su-kv.js の読み直しは控えの物を入れ替える */
    for (let i = 0; i < 50 && A.csU_.state !== 'ok'; i++) await sleep(10);
    ok('読み直しで「入」が届いたら数え直して ok', A.csU_.state === 'ok' && box.calls.length === 1, [A.csU_.state, box.calls.length]);
  }
  {
    /* 読み直した後も「切」の時は、それ以上は見ない（受け口を呼ばない・見回りも止まる） */
    const box = makeBox({ routed: false, invoke: async (body) => ({ data: realAnswer(body) }) });
    fastClock(box);
    let flags = { supabase: {} };
    box.SUKv._flags = () => flags;
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    await sleep(25);
    flags = { supabase: {} };   /* 読み直した（中身は同じ「切」） */
    await sleep(150);
    ok('読み直した後も「切」なら見回りを止める', A.csU_.state === 'na' && box.calls.length === 0 && !A.csU_.flagTimer && A.csU_.flagTry === 10, [A.csU_.flagTry, box.calls.length]);
  }
  {
    /* 読めないまま（最大10回見て止まる） */
    const box = makeBox({ routed: false, invoke: async (body) => ({ data: realAnswer(body) }) });
    fastClock(box);
    box.SUKv._flags = () => null;
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    for (let i = 0; i < 60 && A.csU_.flagTry < 10; i++) await sleep(10);
    await sleep(50);
    ok('スイッチを読めないままなら10回見て止まる', A.csU_.flagTry === 10 && !A.csU_.flagTimer && box.calls.length === 0, A.csU_.flagTry);
  }

  console.log('14. ログインの確かめが答えない時も、受け口の打ち切りと同じ長さで失敗にする（数え中のままにしない）');
  {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body) }) });
    fastClock(box);
    box.SUAuth.check = () => new Promise(() => {});   /* 答えない */
    const A = box.__api, M = more(box); A.setDB(fakeDb());
    const p = A.csUnitsRefresh_(true);
    ok('確かめを待つ間は loading', A.csU_.state === 'loading');
    const t0 = Date.now();
    await M.csUnitsWait_(M.WAIT);
    await p;
    ok('打ち切りで fail・受け口は呼ばない', A.csU_.state === 'fail' && box.calls.length === 0 && Date.now() - t0 < 1500, [A.csU_.state, Date.now() - t0]);
    ok('時間切れを記録に残す', box.notes.includes('単位の受け口のログインの確かめ'), box.notes);
    eq('呼び出しの外の確かめ（予定の窓など）も打ち切る', await M.csUCan_(), 'error');
  }
  {
    /* 確かめに時間を使った分、受け口を待つ長さを縮める（合わせて CS_UNITS_WAIT_MS で打ち切る） */
    const box = makeBox({ routed: true, invoke: () => new Promise(() => {}) });
    fastClock(box);
    box.SUAuth.check = () => new Promise((r) => setTimeout(() => r({ status: 'ok', role: 'office' }), 100));   /* 縮めた時計で 2/3 ほど */
    const A = box.__api; A.setDB(fakeDb());
    const t0 = Date.now();
    await A.csUnitsRefresh_(true);
    const took = Date.now() - t0;
    const W = more(box).WAIT;
    ok('確かめと受け口を合わせて打ち切りの長さで終わる', A.csU_.state === 'fail' && took < 260, [A.csU_.state, took]);
    ok('受け口を待つ長さは、確かめに使った分だけ短い（打ち切りの長さより短く頼む）', box.asked.some((ms) => ms > W - 5000 && ms < W) && box.calls.length === 1, box.asked);
  }

  console.log('15. 送信の前の別タブ取り込み（csRebaseEdits）で、相手の区分・時間・曜日・種類・入浴を採った予定は、このタブの古い単位を外す（2026-12-13 反証レビューの残り 1）');
  {
    /* 本物の csRebaseEdits と3-wayの判定・単位を外す関数（区画の CS_UNITS_EV_KEYS・csUDropUnits_）を切り出して動かす */
    const grabLine = (re, name) => { const m = SRC.match(re); if (!m) throw new Error('宣言が見つかりません: ' + name); return m[0].replace(/^const /, 'var '); };
    const unitsKeys = grabLine(/\nconst CS_UNITS_EV_KEYS = \[[^\n]*\];/, 'CS_UNITS_EV_KEYS');
    const evMoved = (SRC.match(/\nfunction csUEvMoved_\(a, b\) \{[^\n]*\}/) || [''])[0];
    ok('単位を外す部品を切り出せた', !!evMoved && unitsKeys.includes('bathing'));
    const mb = { JSON, Math, Number, String, Array, Object, console, SYNC: { _dirty: false }, base: {} };
    vm.createContext(mb);
    vm.runInContext([
      'function csNote_() {}',
      grabLine(/\nconst CS_MERGE_FIELDS\s*=\s*\[[^\n]*\];/, 'CS_MERGE_FIELDS'),
      grabLine(/\nconst CS_STAMP_AT = \{[^\n]*\};/, 'CS_STAMP_AT'),
      grabLine(/\nconst CS_STAMP_FP = \{[^\n]*\};/, 'CS_STAMP_FP'),
      grabFn('csFingerprint_'), (SRC.match(/\nfunction csAuthorFp_\(v\) \{[^\n]*\}/) || [''])[0],
      grabFn('csAuthoredAt_'), grabFn('csPickField_'), grabFn('csPickFieldStamped_'),
      'var csBathRestored_ = 0, csFieldsKept_ = 0, csFieldChanges_ = [], csPlanDropped_ = 0, csPlanLost_ = 0, csPlanTook_ = {};',
      'function csFieldBaseLoad_() { return base; }',
      'function csFieldBaseRec_(id) { return Object.prototype.hasOwnProperty.call(base, id) ? base[id] : null; }',
      unitsKeys, evMoved, grabFn('csUDropUnits_'),
      grabFn('csRebaseEdits'),
      'this.__rb = csRebaseEdits;',
    ].join('\n'), mb);
    const ev = (o) => Object.assign({ serviceType: 'visit', category: '身体１', dayOfWeek: 0, startTime: '10:00', endTime: '10:30', detail: '架空の支援', notes: '', bathing: false, units: 500 }, o);
    const baseOf = (e) => ({ detail: e.detail, category: e.category, startTime: e.startTime, endTime: e.endTime, dayOfWeek: String(e.dayOfWeek), serviceType: e.serviceType, notes: e.notes });
    const mineEvs = [ev({ id: 'm1' }), ev({ id: 'm2', serviceType: 'daycare', category: '', startTime: '09:30', endTime: '16:00' }), ev({ id: 'm3' }), ev({ id: 'm4', startTime: '14:00', endTime: '14:30' }),
      ev({ id: 'm5' }), ev({ id: 'm6' }), ev({ id: 'm7' })];
    /* 土台（最後にサーバーと一致した時）: m4 は自分が時間を変えた（土台は 10:00）。ほかは自分の予定のまま */
    mb.base = {};
    mineEvs.forEach((e) => { mb.base[e.id] = baseOf(e); });
    mb.base.m4 = baseOf(ev({ id: 'm4' }));
    const serverEvs = [
      ev({ id: 'm1', category: '生活２', units: 700 }),                         /* 相手が区分を変えた */
      ev({ id: 'm2', serviceType: 'daycare', category: '', startTime: '09:30', endTime: '16:00', bathing: true, units: 900 }),   /* 相手が入浴を付けた（和で戻る） */
      ev({ id: 'm3', detail: '架空の別の支援', notes: '架空のメモ', units: 700 }), /* 相手は支援内容・メモだけ */
      ev({ id: 'm4', units: 700 }),                                              /* 自分が時間を変えて自分が勝つ */
      ev({ id: 'm5', startTime: '11:00', endTime: '11:30', units: 700 }),        /* 相手が時間を変えた */
      ev({ id: 'm6', dayOfWeek: 3, units: 700 }),                                /* 相手が曜日を変えた */
      ev({ id: 'm7', serviceType: 'other', units: 700 }),                        /* 相手が種類を変えた */
    ];
    const out = mb.__rb({ residents: [{ id: 'r1', events: serverEvs }] }, { residents: [{ id: 'r1', events: mineEvs }] });
    const got = {}; out.residents[0].events.forEach((e) => { got[e.id] = e; });
    const dropped = (e) => e.units === undefined && !/"units"/.test(JSON.stringify(e));
    ok('相手の区分を採った予定は単位を外す', got.m1.category === '生活２' && dropped(got.m1), got.m1);
    ok('入浴が戻った予定は単位を外す', got.m2.bathing === true && dropped(got.m2), got.m2);
    ok('相手の時間を採った予定は単位を外す', got.m5.startTime === '11:00' && dropped(got.m5), got.m5);
    ok('相手の曜日を採った予定は単位を外す', String(got.m6.dayOfWeek) === '3' && dropped(got.m6), got.m6);
    ok('相手の種類を採った予定は単位を外す', got.m7.serviceType === 'other' && dropped(got.m7), got.m7);
    ok('支援内容・メモだけを採った予定は単位を残す', got.m3.detail === '架空の別の支援' && got.m3.units === 500, got.m3);
    ok('自分が変えて自分が勝った予定は単位を残す', got.m4.startTime === '14:00' && got.m4.units === 500, got.m4);
    eq('外した予定も項目の並びは変えない（units の位置のまま）', Object.keys(got.m1), Object.keys(mineEvs[0]));
    ok('自分の元の予定は書き換えない', mineEvs.every((e) => e.units === 500));
  }

  console.log('15b. 統合で相手の介護度・負担割合・福祉用具・報酬マスタ・事業所情報を採った時も、自分の材料で数えた単位を外す（2026-12-13 反証レビュー 3回目）');
  {
    const grabLine = (re, name) => { const m = SRC.match(re); if (!m) throw new Error('宣言が見つかりません: ' + name); return m[0].replace(/^\s*const /, 'var '); };
    const mb = { JSON, Math, Number, String, Array, Object, console, SYNC: { _dirty: false }, base: {} };
    vm.createContext(mb);
    vm.runInContext([
      'function csNote_() {}', 'var SIM_ON = false;',
      grabLine(/\nconst CS_MERGE_FIELDS\s*=\s*\[[^\n]*\];/, 'CS_MERGE_FIELDS'),
      grabLine(/\nconst CS_STAMP_AT = \{[^\n]*\};/, 'CS_STAMP_AT'),
      grabLine(/\nconst CS_STAMP_FP = \{[^\n]*\};/, 'CS_STAMP_FP'),
      grabFn('csFingerprint_'), (SRC.match(/\nfunction csAuthorFp_\(v\) \{[^\n]*\}/) || [''])[0],
      grabFn('csAuthoredAt_'), grabFn('csPickField_'), grabFn('csPickFieldStamped_'),
      'var csBathRestored_ = 0, csFieldsKept_ = 0, csFieldChanges_ = [], csPlanDropped_ = 0, csPlanLost_ = 0, csPlanTook_ = {};',
      'function csFieldBaseLoad_() { return base; }',
      'function csFieldBaseRec_(id) { return null; }',
      grabLine(/\nconst CS_UNITS_EV_KEYS = \[[^\n]*\];/, 'CS_UNITS_EV_KEYS'), (SRC.match(/\nfunction csUEvMoved_\(a, b\) \{[^\n]*\}/) || [''])[0],
      grabFn('csUDropUnits_'), grabFn('csUResBody_'), grabFn('csUStableKey_'), grabFn('csUResMat_'), grabFn('csUSheetKey_'), grabFn('csUDropResUnits_'), grabFn('csUToday_'), grabFn('csURatePair_'), grabFn('csUMergeDropUnits_'),
      grabFn('csRebaseEdits'),
      'this.__rb = csRebaseEdits; this.__drop = csUMergeDropUnits_;',
    ].join('\n'), mb);
    const jsonbOrder = (v) => { if (Array.isArray(v)) return v.map(jsonbOrder); if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).forEach((k) => { o[k] = jsonbOrder(v[k]); }); return o; } return v; };
    const mk = (over) => {
      const d = fakeDb();
      d.rateMaster = { rev: 3, visit: { '身体１': { units: 244 }, '生活２': { units: 179 } } };
      d.office = { unitPrice: 10.21, visitAddons: { tokuteijigyo: 0, svcStrength: 0 }, daycareAddons: { bathingType: 0, heavyCare: 0 } };
      return Object.assign(d, over || {});
    };
    /* 競合の送り直しの道と同じく、統合（csRebaseEdits）の後に最終の中身で判定する（2026-12-13 反証レビュー 4回目で判定を呼び出し元へ移した） */
    const run = (server, mine) => { const sv = JSON.parse(JSON.stringify(server)), mn = JSON.parse(JSON.stringify(mine)); const out = mb.__rb(sv, mn); mb.__drop(out, mn, sv); return out; };
    const has = (r) => r.events.every((e) => typeof e.units === 'number');
    const none = (r) => r.events.every((e) => e.units === undefined) && !/"units"/.test(JSON.stringify(r.events));
    {
      const mine = mk(), server = mk(); server.residents[0].careLevel = '要介護4';   /* 別タブで介護度を変えた */
      const out = run(server, mine);
      ok('別タブで介護度を変えた方の予定は、統合で単位が外れる', out.residents[0].careLevel === '要介護4' && none(out.residents[0]), out.residents[0].events);
      ok('材料の同じ方は単位を残す', has(out.residents[1]), out.residents[1].events);
    }
    {
      const mine = mk(), server = mk(); server.residents[1].copayRate = 3;
      ok('相手の負担割合を採った方も外れる', none(run(server, mine).residents[1]));
    }
    {
      const mine = mk(), server = mk(); server.rateMaster = { rev: 4, visit: { '身体１': { units: 250 }, '生活２': { units: 179 } } };
      const out = run(server, mine);
      ok('報酬マスタが違えば全員外れる', none(out.residents[0]) && none(out.residents[1]));
    }
    {
      const mine = mk(), server = mk(); server.office = Object.assign({}, server.office, { unitPrice: 11.4 });
      const out = run(server, mine);
      ok('事業所情報が違えば全員外れる', none(out.residents[0]) && none(out.residents[1]));
    }
    {
      /* 材料が同じ（共通 DB から戻った鍵の並び・報酬マスタの版数だけ違う）なら外さない */
      const mine = mk(), server = mk();
      server.rateMaster = jsonbOrder(Object.assign({}, server.rateMaster, { rev: 9 }));
      server.office = jsonbOrder(server.office);
      server.residents = server.residents.map(jsonbOrder);
      const out = run(server, mine);
      ok('材料が同じなら外さない（鍵の並び・報酬マスタの版数だけ違う）', has(out.residents[0]) && has(out.residents[1]), out.residents.map((r) => r.events.map((e) => e.units)));
    }
  }

  console.log('15c. 別タブの取り込み（csMergeEventsFrom_・csAbsorbForeignWrite_）は報酬マスタ・介護度を自分のまま残すので、材料の変わっていない自分の予定の単位は外さない・相手にしかない予定は相手の材料と違えば外して数え直す（2026-12-13 反証レビュー 4回目）');
  {
    const grabLine = (re, name) => { const m = SRC.match(re); if (!m) throw new Error('宣言が見つかりません: ' + name); return m[0].replace(/^\s*const /, 'var '); };
    const store = {};
    const ab = { JSON, Math, Number, String, Array, Object, console, kicks: 0, recalcs: 0, toasts: [],
      localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } } };
    vm.createContext(ab);
    vm.runInContext([
      'function csNote_() {}', 'var SIM_ON = false; var DB = null; var LS_KEY = "care_schedule_v2";',
      grabLine(/\nconst CS_LOCAL_FP_KEY\s*=[^\n]*;/, 'CS_LOCAL_FP_KEY'),
      'var SYNC = { _dirty: false, log: function () {} };',
      'function showToast(m) { toasts.push(m); }', 'function recalcAllEventUnits() { recalcs++; }', 'function csUnitsKick_() { kicks++; }',
      'function csNoteOldPeerWrite_() {}',
      grabLine(/\nconst CS_MERGE_FIELDS\s*=\s*\[[^\n]*\];/, 'CS_MERGE_FIELDS'),
      grabLine(/\nconst CS_STAMP_AT = \{[^\n]*\};/, 'CS_STAMP_AT'),
      grabLine(/\nconst CS_STAMP_FP = \{[^\n]*\};/, 'CS_STAMP_FP'),
      grabFn('csFingerprint_'), (SRC.match(/\nfunction csAuthorFp_\(v\) \{[^\n]*\}/) || [''])[0],
      grabFn('csAuthoredAt_'), grabFn('csPickField_'), grabFn('csPickFieldStamped_'), grabFn('csFieldChangeText_'),
      'var csBathRestored_ = 0, csFieldsKept_ = 0, csFieldChanges_ = [], csPlanDropped_ = 0, csPlanLost_ = 0, csPlanTook_ = {};',
      'function csFieldBaseLoad_() { return null; }', 'function csFieldBaseRec_() { return null; }',
      grabLine(/\nconst CS_UNITS_EV_KEYS = \[[^\n]*\];/, 'CS_UNITS_EV_KEYS'), (SRC.match(/\nfunction csUEvMoved_\(a, b\) \{[^\n]*\}/) || [''])[0],
      grabFn('csUDropUnits_'), grabFn('csUResBody_'), grabFn('csUStableKey_'), grabFn('csUResMat_'), grabFn('csUSheetKey_'), grabFn('csUDropResUnits_'),
      grabFn('csUToday_'), grabFn('csURatePair_'), grabFn('csUMergeDropUnits_'), grabFn('csUAfterMergeDrop_'),
      grabFn('csRebaseEdits'), grabFn('csMergeEventsFrom_'), grabFn('csLocalReplacedJson_'), grabFn('csCountEventsAll_'),
      'var _csAbsorbing = false;', grabFn('csAbsorbForeignWrite_'),
      'this.__ab = { absorb: csAbsorbForeignWrite_, setDB: function (d) { DB = d; }, getDB: function () { return DB; } };',
    ].join('\n'), ab);
    const FPKEY = vm.runInContext('CS_LOCAL_FP_KEY', ab);
    const ev = (o) => Object.assign({ serviceType: 'visit', category: '身体１', dayOfWeek: 0, startTime: '10:00', endTime: '10:30', detail: '', notes: '', bathing: false }, o);
    const mine = () => ({ rateMaster: { rev: 5, x: 2 }, office: { unitPrice: 10 }, residents: [
      { id: 'r1', careLevel: '要介護3', copayRate: 1, welfareEquipUnits: 0, events: [ev({ id: 'e1', units: 300 }), ev({ id: 'e2', startTime: '14:00', endTime: '14:30', units: 200 })] }] });
    const other = (extra) => ({ rateMaster: { rev: 4, x: 1 }, office: { unitPrice: 10 }, residents: [
      { id: 'r1', careLevel: '要介護2', copayRate: 1, welfareEquipUnits: 0, events: [ev({ id: 'e1', units: 290 }), ev({ id: 'e2', startTime: '14:00', endTime: '14:30', units: 190 })].concat(extra || []) }] });
    const absorb = (m, o) => {
      ab.kicks = 0;
      ab.__ab.setDB(m);
      const raw = JSON.stringify(o);
      store.care_schedule_v2 = raw; store[FPKEY] = 'stale-fp';   /* 別タブが書いた（指紋が合わない） */
      const r = ab.__ab.absorb();
      return { r, db: ab.__ab.getDB() };
    };
    {
      const { r, db } = absorb(mine(), other());
      const r1 = db.residents.find((x) => x.id === 'r1');
      eq('レビューの再現: 報酬マスタ・介護度は自分のまま、自分の予定の単位は残る（300/200）', [db.rateMaster.x, r1.careLevel, r1.events.map((e) => e.units)], [2, '要介護3', [300, 200]]);
      eq('外していない時は数え直しを起こさない', ab.kicks, 0);
      ok('前提: 取り込みは走った', r && typeof r.changed === 'boolean');
    }
    {
      const { db } = absorb(mine(), other([ev({ id: 'e9', dayOfWeek: 4, units: 150 })]));
      const r1 = db.residents.find((x) => x.id === 'r1');
      const e9 = r1.events.find((e) => e.id === 'e9');
      ok('相手にしかない予定（相手の材料で数えた単位）は、最終の材料が相手と違えば外れる', e9 && e9.units === undefined && Object.prototype.hasOwnProperty.call(e9, 'units'), e9);
      eq('自分の予定の単位は残る', r1.events.filter((e) => e.id !== 'e9').map((e) => e.units), [300, 200]);
      eq('外した時は数え直しを起こす', ab.kicks, 1);
    }
    {
      /* 相手にしかない予定でも、相手の材料が最終と同じ（報酬マスタは版数だけ違う・同じ介護度）なら残す */
      const o = other([ev({ id: 'e9', dayOfWeek: 4, units: 150 })]); o.rateMaster = { rev: 9, x: 2 }; o.residents[0].careLevel = '要介護3';
      const { db } = absorb(mine(), o);
      const e9 = db.residents[0].events.find((e) => e.id === 'e9');
      eq('相手の材料が最終と同じなら、相手にしかない予定の単位も残す', [e9 && e9.units, ab.kicks], [150, 0]);
    }
    {
      /* 相手にしか居ない方（丸ごと足す）も、相手の材料で数えた単位なので、報酬マスタが違えば外す */
      const o = other(); o.residents.push({ id: 'r2', careLevel: '要介護1', copayRate: 1, welfareEquipUnits: 0, events: [ev({ id: 'f1', units: 120 })] });
      const { db } = absorb(mine(), o);
      const r2 = db.residents.find((x) => x.id === 'r2');
      ok('相手にしか居ない方の予定も、報酬マスタが違えば外す', r2 && r2.events[0].units === undefined && ab.kicks === 1, r2 && r2.events);
    }
  }

  console.log('16. スイッチ待ちは一度きりにしない（後から画面が見えた時・オンラインに戻った時の読み直しでも数え直す・2026-12-13 反証レビューの残り 2）');
  {
    const box = makeBox({ routed: false, invoke: async (body) => ({ data: realAnswer(body) }) });
    fastClock(box);
    let flags = null;
    box.SUKv.routed = () => !!(flags && flags.supabase && flags.supabase.care_schedule_v2);
    box.SUKv._flags = () => flags;
    const A = box.__api; A.setDB(fakeDb());
    vm.runInContext('this.__wake = csUnitsWake_;', box);
    await A.csUnitsRefresh_(true);
    for (let i = 0; i < 60 && A.csU_.flagTry < 10; i++) await sleep(10);
    await sleep(30);
    ok('前提: 10回見ても読めないまま止まった（受け口は呼ばない）', A.csU_.state === 'na' && A.csU_.why === 'route' && A.csU_.flagTry === 10 && !A.csU_.flagTimer && box.calls.length === 0, A.csU_.flagTry);
    box.__wake();   /* 画面が見えた（su-kv.js はここで読み直しを始める） */
    await sleep(30);
    ok('画面が見えたら見回りを始め直す', !!A.csU_.flagTimer && A.csU_.flagTry < 10, [A.csU_.flagTry, !!A.csU_.flagTimer]);
    flags = { supabase: { care_schedule_v2: true } };   /* 読み直しが後から届いた */
    for (let i = 0; i < 50 && A.csU_.state !== 'ok'; i++) await sleep(10);
    ok('後から届いた読み直しで数え直して ok', A.csU_.state === 'ok' && box.calls.length === 1, [A.csU_.state, box.calls.length]);
    await sleep(150);
    ok('見回りは止まっている（止まらない見張りを置かない）', !A.csU_.flagTimer);
  }
  {
    /* 見えた後の読み直しも「切」なら、その回はそこで止める（始め直しを繰り返さない） */
    const box = makeBox({ routed: false, invoke: async (body) => ({ data: realAnswer(body) }) });
    fastClock(box);
    let flags = { supabase: {} };
    box.SUKv._flags = () => flags;
    const A = box.__api; A.setDB(fakeDb());
    vm.runInContext('this.__wake = csUnitsWake_;', box);
    await A.csUnitsRefresh_(true);
    for (let i = 0; i < 60 && A.csU_.flagTry < 10; i++) await sleep(10);
    await sleep(30);
    box.__wake();
    await sleep(25);
    flags = { supabase: {} };   /* 読み直した（中身は同じ「切」） */
    await sleep(200);
    ok('見えた後の読み直しも「切」なら止まる', A.csU_.state === 'na' && box.calls.length === 0 && !A.csU_.flagTimer && A.csU_.flagTry === 10, [A.csU_.flagTry, box.calls.length]);
  }
  {
    /* オンラインに戻った時の聞き手が単位の数え直し（retry つき）を呼ぶ（同期の聞き手と並べる・試算中・同期先の無い時も） */
    const m = SRC.match(/window\.addEventListener\('online', \(\) => \{([\s\S]*?)\n\}\);/);
    ok('オンラインに戻った時の聞き手がある', !!m);
    const body = m ? m[1] : '';
    const iWake = body.indexOf('csUnitsWake_()'), iSim = body.indexOf('if (SIM_ON) return;'), iPush = body.indexOf('SYNC.push()');
    ok('聞き手は試算・同期先の止めより前に単位の数え直しを呼ぶ', iWake >= 0 && iSim > iWake && iPush > iWake, [iWake, iSim, iPush]);
    /* 呼ばれた時は、失敗（fail）からも数え直す */
    const box = makeBox({ routed: true, invoke: (body, n) => (n === 1 ? Promise.resolve({ data: null, error: { name: 'FunctionsFetchError' } }) : Promise.resolve({ data: realAnswer(body) })) });
    const A = box.__api; A.setDB(fakeDb());
    vm.runInContext('this.__wake = csUnitsWake_;', box);
    await A.csUnitsRefresh_(true);
    ok('前提: 通信の失敗で fail', A.csU_.state === 'fail');
    box.__wake(); await A.csU_.pend;
    ok('オンラインに戻ったら数え直して ok', A.csU_.state === 'ok' && box.calls.length === 2, [A.csU_.state, box.calls.length]);
  }

  console.log('17. ログインの部品を読めない（読み込みの失敗・時間切れ）時は失敗として［数え直す］を出す（2026-12-13 反証レビューの残り 3）');
  for (const why of ['load', 'timeout']) {
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body) }) });
    let broken = true;
    vm.runInContext('csAuthLoad_ = function () { return __broken() ? Promise.reject(new Error(__why)) : Promise.resolve(); };', Object.assign(box, { __broken: () => broken, __why: why }));
    const A = box.__api; A.setDB(fakeDb());
    await A.csUnitsRefresh_(true);
    ok(why + ': fail（na の「ログインしている事務所の端末で」ではない）・受け口は呼ばない', A.csU_.state === 'fail' && A.csU_.why === 'net' && box.calls.length === 0, [A.csU_.state, A.csU_.why]);
    ok(why + ': 記録に残す', box.notes.includes('単位の受け口のログインの部品'), box.notes);
    A.renderSummaryBar(A.getDB().residents[0]);
    eq(why + ': 「単位を数えられませんでした」と［数え直す］', [box.els['sum-units-note'].textContent, box.els['sum-units-retry'].hidden], ['単位を数えられませんでした（通信を確かめてください）', false]);
    eq(why + ': 予定の窓などの確かめも失敗（error）', await more(box).csUCan_(), 'error');
    broken = false;
    more(box).csUnitsRetry_(); await A.csU_.pend;
    ok(why + ': 読めるようになったら［数え直す］で ok', A.csU_.state === 'ok' && box.calls.length === 1, A.csU_.state);
  }
  {
    /* 部品は読めたがログインの部品の形が違う（check が無い）時も、ログインしていないと確かめられたのではない＝失敗 */
    const box = makeBox({ routed: true, invoke: async (body) => ({ data: realAnswer(body) }) });
    const A = box.__api; A.setDB(fakeDb());
    const keep = box.window.SUAuth.check; delete box.window.SUAuth.check;
    await A.csUnitsRefresh_(true);
    ok('部品の形が違う時も fail', A.csU_.state === 'fail' && box.calls.length === 0, A.csU_.state);
    box.window.SUAuth.check = keep;
  }

  console.log('18. 介護情報・報酬マスタ・事業所情報で単位の材料を変えた時点で、その方（報酬マスタ・事業所情報は全員）の前の単位を外す（2026-12-13 反証レビューの medium・親の判断）');
  /* 本物の保存の関数（saveCareInfo・saveOfficeInfo・rmApplyConfirmed・rmUndo）を偽の箱に入れて動かす。saveDB は控え（端末の localStorage）に今の DB を書くだけの偽物 */
  const grabAsync = (name) => {
    const start = SRC.indexOf('\nasync function ' + name + '(');
    if (start < 0) throw new Error('関数が見つかりません: ' + name);
    return SRC.slice(start + 1, scanBlock(SRC, start, '{', '}') + 1);
  };
  const saveBox = (invoke) => {
    const box = makeBox({ routed: true, invoke });
    const ls = {}; box.ls = ls; box.toasts = [];
    box.localStorage = { getItem: (k) => (k in ls ? ls[k] : (k === 'su_device_role' ? 'office' : null)), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; }, key: (i) => Object.keys(ls)[i], get length() { return Object.keys(ls).length; } };
    box.SUDialog = { confirm: async () => true };
    vm.runInContext([
      'var LS_KEY = "care_schedule_v2";',
      'var SYNC = { hasTarget: function () { return false; } };',
      'function currentResident() { return DB.residents.find(function (r) { return r.id === DB.currentResidentId; }); }',
      'function saveDB() { localStorage.setItem(LS_KEY, JSON.stringify(DB)); return true; }',
      'function closeCareInfoModal() {} function closeOfficeInfoModal() {} function closeRmPreview() {}',
      'function renderAll() { csUnitsKick_(false); }   /* 本物の描き直しと同じく、単位のきっかけを出す */',
      'function showToast(m) { toasts.push(m); }',
      'function rmDefaultUnitPrice_() { return 10; }',
      'function ensureRateMaster_() {} function ensureServiceDict_() {} function refreshRateMasterUI_() {} function renderRateMasterEditor_() {}',
      'var RM_PENDING = null, RM_UNDO = null, RM_FILLED_AT_LOAD = [];',
      grabFn('rmClone_'), grabFn('saveOfficeInfo'), grabFn('rmApplyConfirmed'),
      grabAsync('saveCareInfo'), grabAsync('rmUndo'),
      'this.__save = { saveCareInfo: saveCareInfo, saveOfficeInfo: saveOfficeInfo, rmApplyConfirmed: rmApplyConfirmed, rmUndo: rmUndo, setPending: function (m) { RM_PENDING = m; }, csUDropResUnits_: csUDropResUnits_ };',
    ].join('\n'), box);
    return box;
  };
  const okAlways = async (body) => ({ data: realAnswer(body) });
  const okThenFail = (body, n) => (n === 1 ? Promise.resolve({ data: realAnswer(body) }) : Promise.resolve({ data: null, error: { name: 'FunctionsFetchError' } }));
  const unitsOf = (r) => r.events.map((e) => e.units);
  const noUnits = (r) => r.events.every((e) => e.units === undefined) && !/"units"/.test(JSON.stringify(r.events));
  const savedRes = (box, id) => JSON.parse(box.ls.care_schedule_v2).residents.find((r) => r.id === id);
  const ciForm = (box, lv, copay, wf) => { box.$('#ci-level').value = lv; box.$('#ci-copay').value = String(copay); box.$('#ci-welfare').value = String(wf); };
  const ofForm = (box, unit, tokutei) => {
    box.$('#oi-unit-price').value = String(unit);
    ['oi-v-tokuteijigyo', 'oi-v-svc-strength', 'oi-v-chiiki', 'oi-v-nursing', 'oi-v-douitsu', 'oi-dc-bathing', 'oi-dc-heavy', 'oi-dc-dementia', 'oi-dc-training', 'oi-dc-svc-strength', 'oi-dc-nursing', 'oi-dc-douitsu'].forEach((id) => { box.$('#' + id).value = '0'; });
    box.$('#oi-v-tokuteijigyo').value = String(tokutei);
  };
  {
    /* 介護度を変えて保存（受け口はつながらない）→ 控えの単位が消え、読み込み直した後も単位なしのまま送る */
    const box = saveBox(okThenFail);
    const A = box.__api, S = box.__save; const db = fakeDb(); db.residents[0].masterId = undefined; A.setDB(db);
    await A.csUnitsRefresh_(true); A.recalcAllEventUnits();
    const u2 = unitsOf(db.residents[1]);
    ciForm(box, '要介護4', 1, 300);
    await S.saveCareInfo(); await A.csU_.pend;
    ok('前提: 数え直しは失敗', A.csU_.state === 'fail', A.csU_.state);
    ok('介護度を変えた時点でメモリの単位を外す（項目は残し値だけ外す）', noUnits(db.residents[0]) && db.residents[0].events.every((e) => Object.prototype.hasOwnProperty.call(e, 'units')), unitsOf(db.residents[0]));
    ok('控え（端末に書いた中身）からも単位が消える', !/"units"/.test(JSON.stringify(savedRes(box, 'r1').events)), savedRes(box, 'r1').events);
    eq('変えていない方は単位つきのまま', [unitsOf(db.residents[1]), savedRes(box, 'r2').events.map((e) => e.units)], [u2, u2]);
    const reloaded = JSON.parse(box.ls.care_schedule_v2);   /* 読み込み直した（メモリは消える）＝控えから送る */
    ok('読み込み直した後も単位なしのまま送る', !/"units"/.test(JSON.stringify(reloaded.residents.find((r) => r.id === 'r1').events)) && /"units"/.test(JSON.stringify(reloaded.residents.find((r) => r.id === 'r2').events)));
  }
  {
    /* 同じ値で保存しても消えない */
    const box = saveBox(okThenFail);
    const A = box.__api, S = box.__save; const db = fakeDb(); db.residents[0].masterId = undefined; A.setDB(db);
    await A.csUnitsRefresh_(true); A.recalcAllEventUnits();
    const u1 = unitsOf(db.residents[0]);
    ciForm(box, '要介護2', 1, 300);
    await S.saveCareInfo();
    eq('介護情報を同じ値で保存しても単位は消えない', [unitsOf(db.residents[0]), savedRes(box, 'r1').events.map((e) => e.units)], [u1, u1]);
  }
  {
    /* 負担割合・福祉用具も材料（受け口へ送る項目）なので、変えた方は外す */
    const box = saveBox(okThenFail);
    const A = box.__api, S = box.__save; const db = fakeDb(); A.setDB(db);
    await A.csUnitsRefresh_(true); A.recalcAllEventUnits();
    ciForm(box, '要介護2', 2, 300);
    await S.saveCareInfo();
    ok('負担割合を変えた方は単位を外す', noUnits(db.residents[0]));
  }
  {
    /* 答えが届けば戻る（メモリと控え） */
    const box = saveBox(okAlways);
    const A = box.__api, S = box.__save; const db = fakeDb(); db.residents[0].masterId = undefined; A.setDB(db);
    await A.csUnitsRefresh_(true); A.recalcAllEventUnits();
    ciForm(box, '要介護4', 1, 300);
    await S.saveCareInfo();
    ok('変えた直後は外れている', noUnits(db.residents[0]));
    await A.csU_.pend; A.recalcAllEventUnits();
    const want = realAnswer(box.calls[box.calls.length - 1].body).residents.r1.events;
    eq('答えが届けば新しい介護度の単位が入る', unitsOf(db.residents[0]), [want.a1.units, want.a2.units]);
  }
  {
    /* 報酬マスタを適用（受け口はつながらない）→ 全員の単位を外す。同じ中身（版数だけ違う）を適用しても外さない。戻すも同じ */
    const box = saveBox(okThenFail);
    const A = box.__api, S = box.__save; const db = fakeDb(); db.rateMaster = { rev: 1, note: '架空' }; A.setDB(db);
    await A.csUnitsRefresh_(true); A.recalcAllEventUnits();
    const u = db.residents.map(unitsOf);
    S.setPending({ rev: 1, note: '架空' });
    S.rmApplyConfirmed();
    eq('報酬マスタを同じ中身で適用しても単位は消えない', db.residents.map(unitsOf), u);
    /* 共通 DB から戻った報酬マスタ（中の表も鍵の並びが変わる）に、同じ中身を適用しても外さない（2026-12-13 反証レビュー 3回目） */
    A.getDB().rateMaster = { note: '架空', rev: 2, table: { visitLongName: { units: 1 }, b: { zz: 2, a: 3 } } };
    S.setPending({ rev: 2, table: { b: { a: 3, zz: 2 }, visitLongName: { units: 1 } }, note: '架空' });
    S.rmApplyConfirmed();
    eq('鍵の並びの違う同じ中身の報酬マスタを適用しても単位は消えない', db.residents.map(unitsOf), u);
    S.setPending({ rev: 1, note: '架空' });
    S.rmApplyConfirmed();
    eq('前提: 元の報酬マスタに戻すと（中身が変わる）外れる', db.residents.map((r) => r.events.every((e) => e.units === undefined)), [true, true]);
    db.residents.forEach((r, i) => r.events.forEach((e, j) => { e.units = u[i][j]; }));
    S.setPending({ rev: 1, note: '架空の改訂' });
    S.rmApplyConfirmed(); await A.csU_.pend;
    ok('報酬マスタを適用した時点で全員の単位を外す（控えも）', noUnits(db.residents[0]) && noUnits(db.residents[1]) && !/"units"/.test(box.ls.care_schedule_v2), db.residents.map(unitsOf));
    db.residents.forEach((r, i) => r.events.forEach((e, j) => { e.units = u[i][j]; }));
    await S.rmUndo();
    ok('報酬マスタを戻した時も全員の単位を外す', noUnits(db.residents[0]) && noUnits(db.residents[1]));
  }
  {
    /* 事業所情報 */
    const box = saveBox(okThenFail);
    const A = box.__api, S = box.__save; const db = fakeDb(); A.setDB(db);
    ofForm(box, 10, 0); S.saveOfficeInfo();   /* 起動の時の事業所情報 */
    db.residents.forEach((r) => r.events.forEach((e, j) => { e.units = 100 + j; }));
    await A.csUnitsRefresh_(true); A.recalcAllEventUnits();
    const u = db.residents.map(unitsOf);
    ofForm(box, 10, 0); S.saveOfficeInfo();
    eq('事業所情報を同じ値で保存しても単位は消えない', db.residents.map(unitsOf), u);
    /* 共通 DB（jsonb）から戻った事業所情報は鍵の並びが変わる（短い鍵が先）。同じ値で保存しても外さない（2026-12-13 反証レビュー 3回目） */
    const jsonbOrder = (v) => { if (Array.isArray(v)) return v.map(jsonbOrder); if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).forEach((k) => { o[k] = jsonbOrder(v[k]); }); return o; } return v; };
    db.office = jsonbOrder(JSON.parse(JSON.stringify(db.office)));
    ok('前提: 鍵の並びが窓の並びと違う', JSON.stringify(Object.keys(db.office.visitAddons)) !== JSON.stringify(['tokuteijigyo', 'svcStrength', 'chiikiKasan', 'nursingKasan', 'douitsuGensan']));
    await A.csUnitsRefresh_(true);   /* 受け口はつながらない（答えで書き戻せない＝外れたら外れたまま） */
    ok('前提: 数え直しは失敗', A.csU_.state === 'fail', A.csU_.state);
    ofForm(box, 10, 0); S.saveOfficeInfo();
    eq('鍵の並びの違う事業所情報を同じ値で保存しても単位は消えない', db.residents.map(unitsOf), u);
    ofForm(box, 10, 10); S.saveOfficeInfo(); await A.csU_.pend;
    ok('事業所情報を変えた時点で全員の単位を外す（控えも）', noUnits(db.residents[0]) && noUnits(db.residents[1]) && !/"units"/.test(box.ls.care_schedule_v2), db.residents.map(unitsOf));
  }
  {
    /* 受け口を使えない端末（na）でも、変えた時に外す（予定の7項目と同じ） */
    const box = saveBox(() => { throw new Error('呼ばない'); });
    box.SUKv.routed = () => false;
    const A = box.__api, S = box.__save; const db = fakeDb(); db.residents[0].masterId = undefined; A.setDB(db);
    await A.csUnitsRefresh_(true);
    ciForm(box, '要介護4', 1, 300);
    await S.saveCareInfo();
    ok('答えの無い端末でも、介護度を変えた方は単位を外す', A.csU_.state === 'na' && noUnits(db.residents[0]) && db.residents[1].events[0].units === 333);
  }
  {
    /* 試算・予約の編集の砂場の中では外さない（送らない） */
    const box = saveBox(okAlways);
    const A = box.__api, S = box.__save; const db = fakeDb(); A.setDB(db);
    A.setSim(true, 'sim', null);
    eq('試算の間は外さない', [S.csUDropResUnits_(db.residents[0]), unitsOf(db.residents[0])], [0, [111, 222]]);
  }

  console.log('19. ログインの部品の読み込みに失敗した後の［数え直す］で読み直す（入れた要素を外す・2026-12-13 親の判断）');
  {
    const added = [];
    let fail = true;
    const scripts = [];
    const doc = {
      get scripts() { return scripts; },
      createElement: () => ({ attrs: {}, set src(v) { this.attrs.src = v; }, getAttribute(k) { return k === 'src' ? this.attrs.src : null; }, parentNode: null }),
      head: { appendChild(s) { s.parentNode = this; scripts.push(s); added.push(s.attrs.src); setTimeout(() => { if (fail) s.onerror(); else { if (/supabase-js/.test(s.attrs.src)) lb.window.supabase = {}; else lb.window.SUAuth = {}; s.onload(); } }, 1); },
              removeChild(s) { const i = scripts.indexOf(s); if (i >= 0) scripts.splice(i, 1); s.parentNode = null; } },
    };
    const lb = { window: {}, document: doc, Promise, Error, setTimeout, notes: [], Array };
    vm.createContext(lb);
    vm.runInContext('function csNote_(w) { notes.push(w); }\n' + grabFn('csAuthLoad_') + '\nthis.__load = csAuthLoad_;', lb);
    /* 箱の中で window の物を名前で読む（ブラウザと同じ） */
    Object.defineProperty(lb, 'supabase', { get() { return lb.window.supabase; } });
    Object.defineProperty(lb, 'SUAuth', { get() { return lb.window.SUAuth; } });
    let e1 = null; try { await lb.__load(); } catch (e) { e1 = e; }
    ok('1回目は読み込みの失敗', !!e1 && e1.message === 'load', e1 && e1.message);
    eq('失敗した要素は残さない', scripts.length, 0);
    fail = false;
    let e2 = null; try { await lb.__load(); } catch (e) { e2 = e; }
    ok('［数え直す］（2回目）は読み直して読める', !e2 && !!lb.window.SUAuth && added.length === 3, [e2 && e2.message, added]);
  }
  {
    /* よその部品（su-kv.js など）が入れて読み込みに失敗した su-auth.js の要素が残っていても、待った後に外して入れ直す（2026-12-13 反証レビュー 3回目） */
    const added = [];
    const scripts = [];
    const mkEl = (src) => ({ attrs: { src }, set src(v) { this.attrs.src = v; }, getAttribute(k) { return k === 'src' ? this.attrs.src : null; }, parentNode: null });
    const doc = {
      get scripts() { return scripts; },
      createElement: () => mkEl(undefined),
      head: { appendChild(s) { s.parentNode = this; scripts.push(s); added.push(s.attrs.src); setTimeout(() => { lb.window.SUAuth = {}; s.onload(); }, 1); },
              removeChild(s) { const i = scripts.indexOf(s); if (i >= 0) scripts.splice(i, 1); s.parentNode = null; } },
    };
    const foreign = mkEl('su-auth.js?v=2026-11-21'); foreign.parentNode = doc.head; scripts.push(foreign);   /* よその部品が入れて失敗した要素（読み終わらない） */
    const lb = { window: { supabase: {} }, document: doc, Promise, Error, Array, notes: [], setTimeout: (fn, ms) => setTimeout(fn, Math.floor((Number(ms) || 0) / 100)) };
    vm.createContext(lb);
    vm.runInContext('function csNote_(w) { notes.push(w); }\n' + grabFn('csAuthLoad_') + '\nthis.__load = csAuthLoad_;', lb);
    Object.defineProperty(lb, 'supabase', { get() { return lb.window.supabase; } });
    Object.defineProperty(lb, 'SUAuth', { get() { return lb.window.SUAuth; } });
    let e1 = null; try { await lb.__load(); } catch (e) { e1 = e; }
    ok('よその部品の失敗した要素が残っていても、待った後に入れ直して読める', !e1 && !!lb.window.SUAuth && added.length === 1 && !scripts.includes(foreign), [e1 && e1.message, added, scripts.length]);
  }
  {
    /* su-auth.js は2回目の読み込みでは何もしない（入れ直しで二重に動かないことの前提） */
    const AUTH = fs.readFileSync(path.join(ROOT, 'su-auth.js'), 'utf8');
    ok('su-auth.js の頭に「既にあれば何もしない」がある', /\(function \(\) \{\s*'use strict';[\s\S]{0,400}?\n\s*if \(window\.SUAuth\) return;/.test(AUTH));
  }

  {
    /* 20. 送信の頭: 取り込み（csMergeLocalBeforePush_）で単位を外して数え直しが始まった時は、もう一度待ってから送る
       （待たずに put へ進むと受け口が正常でも単位なしで送っていた・2026-12-13 反証レビュー 5 の M1） */
    const iPut = SRC.indexOf("action: 'put', key: 'care_schedule_v2'");
    const head = iPut > 0 ? SRC.slice(SRC.lastIndexOf('async push(', iPut), iPut) : '';
    const iLoop = head.indexOf('for (let csURound = 0; csURound < 2; csURound++)');
    const loop = iLoop >= 0 ? head.slice(iLoop, head.indexOf('ensureServiceDict_()', iLoop)) : '';
    const iWait = loop.indexOf('await csUnitsWait_(CS_UNITS_WAIT_MS)'), iMerge = loop.indexOf('csMergeLocalBeforePush_()'), iBreak = loop.indexOf('if (!(typeof csUnitsBusy_ === \'function\' && csUnitsBusy_())) break;');
    ok('送信の頭で、待つ→取り込む→まだ数えていればもう一度待つ、を2回まで回す', iLoop >= 0 && iWait >= 0 && iMerge > iWait && iBreak > iMerge, [iLoop, iWait, iMerge, iBreak]);
    ok('取り込みは待ちの外に1回だけ残っていない（回す中だけで呼ぶ）', (head.match(/csMergeLocalBeforePush_\(\)/g) || []).length === 1);
    /* 動きの確かめ: 1回目の取り込みで外して数え直しが始まれば、2回目の待ちを通ってから送る */
    let busy = false, waits = 0, merges = 0;
    const csUnitsBusy_ = () => busy, csUnitsWait_ = async () => { waits++; busy = false; }, recalcAllEventUnits = () => {}, csNote_ = () => {};
    const csMergeLocalBeforePush_ = () => { merges++; if (merges === 1) busy = true; };
    const CS_UNITS_WAIT_MS = 15000;
    const run = new Function('csUnitsBusy_', 'csUnitsWait_', 'recalcAllEventUnits', 'csNote_', 'csMergeLocalBeforePush_', 'CS_UNITS_WAIT_MS', 'return (async () => {' + loop + '})();');
    await run(csUnitsBusy_, csUnitsWait_, recalcAllEventUnits, csNote_, csMergeLocalBeforePush_, CS_UNITS_WAIT_MS);
    ok('取り込みで数え直しが始まった時は、もう一度待ってから送る', waits === 1 && merges === 2 && busy === false, [waits, merges, busy]);
  }

  console.log('21. 数える月の1組（2026-12-31・架空の国の行はこの試験の中だけ）');
  {
    /* 架空の値は 9 から始まる大きい数で、本物の単位と取り違えない */
    const saved = Object.assign(JSON.parse(JSON.stringify(CUC.DEFAULT_RATES)), { rev: 3, municipality: '架空市' });
    const office = { unitPrice: 10, visitAddons: { tokuteijigyo: 0, svcStrength: 0, chiikiKasan: 0, nursingKasan: 0, douitsuGensan: 0 },
      daycareAddons: { bathingType: 0, heavyCare: 0, dementia: 0, indvTraining: 0, svcStrength: 0, nursingKasan: 0, douitsuGensan: 0 } };
    const office2 = JSON.parse(JSON.stringify(office)); office2.unitPrice = 99;
    const each = (o, v) => { const x = {}; Object.keys(o).forEach((k) => { x[k] = v; }); return x; };
    const row = { from: '2031-05', rev: 2, label: '架空の改定', calcRev: 1, covers: ['kakuu'], src: { name: '架空の告示', url: 'https://example.invalid/k', checked: '2031-04-01' },
      master: { visitBase: each(saved.visitBase, 9001), visitCodeTable: { '架空': 9002 }, daycareBase: { '要介護2': each(saved.daycareBase['要介護2'], 9003), '要介護4': each(saved.daycareBase['要介護4'], 9004) },
        careLimits: { '要介護2': 99902, '要介護4': 99904 }, timeZones: [{ startH: 0, endH: 1, pct: 99, label: '架空の帯' }], tokuteiTierMap: { 99: '架空' }, timeZoneShort: { '架空の帯': '架' } } };
    const confirmed = { '2031-05': { rowRev: 2, confirmedAt: '2031-04-10', office: office2, sogo: 'same' } };
    const db = (over) => Object.assign(fakeDb(), JSON.parse(JSON.stringify({ rateMaster: saved, office, rateVersions: confirmed })), over || {});
    const answerNow = async (b) => ({ data: realAnswer(b) });
    const EVE = '2031-04-30T23:59:00+09:00', DAY = '2031-05-01T00:01:00+09:00';
    const sent = async (now, d, opt) => { const box = makeBox(Object.assign({ routed: true, invoke: answerNow, now, national: [row] }, opt)); box.__api.setDB(d); await box.__api.csUnitsRefresh_(true); return box; };
    const before = await sent(EVE, db()), after = await sent(DAY, db());
    const b0 = before.calls[0].body, b1 = after.calls[0].body;
    const KEYS = ['ym', 'asOf', 'rateMaster', 'office', 'baseUnitPrice', 'residents'];
    eq('前の月の終わり: 保存の報酬マスタ・事業所情報をそのまま送る', [b0.ym, b0.rateMaster, b0.office], ['2031-04', saved, office]);
    eq('その月の始まり（日本時間）: 国の表は架空の行・事業所情報は確定した1組・施設の値（総合事業・自治体）は保存のまま', [b1.ym, b1.rateMaster, b1.office], ['2031-05', Object.assign({}, saved, row.master), office2]);
    eq('本文の鍵と並びは増えない・変わらない', [Object.keys(b0), Object.keys(b1)], [KEYS, KEYS]);
    before.__api.recalcAllEventUnits(); after.__api.recalcAllEventUnits();
    eq('予定の単位も月で替わる（身体１）', [before.__api.getDB().residents[0].events[0].units, after.__api.getDB().residents[0].events[0].units], [244, 9001]);
    eq('保存データの報酬マスタ・事業所情報・確定は変えない', [after.__api.getDB().rateMaster, after.__api.getDB().office, after.__api.getDB().rateVersions], [saved, office, confirmed]);

    /* 報酬マスタの確認の窓: 直した報酬マスタを渡しても、今月の1組に通してから数える */
    const edited = JSON.parse(JSON.stringify(saved)); edited.visitBase['身体１'] = 777; edited.feePerUnit = 88;
    await after.__api.csURmSnap_(edited); await before.__api.csURmSnap_(edited);
    const last = (box) => { const b = box.calls[box.calls.length - 1].body; return [b.rateMaster.visitBase['身体１'], b.rateMaster.feePerUnit, b.office]; };
    eq('確認の窓: 前の月は直した報酬マスタのまま・その月からは国の表は架空の行（直した施設の値は入る）', [last(before), last(after)], [[777, 88, office], [9001, 88, office2]]);

    /* 統合: 施設の確定だけが違う時（確定の無い自分・確定のある相手と最終の中身）。今月の材料が違えば外し、版の効く前の月なら外さない */
    const drop = (box) => box.__api.csUMergeDropUnits_(db(), db({ rateVersions: undefined }), db());
    eq('統合: 今月の1組が違う予定の単位だけ外す', [drop(before), drop(after)], [0, 3]);

    /* 部品が無い端末 */
    const noPart = await sent(DAY, db(), { rv: false, national: null });
    noPart.__api.renderSummaryBar(noPart.__api.getDB().residents[0]);
    eq('部品が無い時: 保存の1組をそのまま送る', [noPart.calls[0].body.rateMaster, noPart.calls[0].body.office, Object.keys(noPart.calls[0].body)], [saved, office, KEYS]);
    eq('部品が無い時: 記録は1回だけ・帯は出さない・数は出す', [noPart.notes.filter((w) => w === '単位の版の読み口').length, noPart.els['sum-rate-pending'].style.display, noPart.els['sum-week'].textContent !== '—'], [1, 'none', true]);
    const nul = async (o) => (await sent('2026-12-31T12:00:00+09:00', fakeDb(), Object.assign({ national: null }, o))).calls[0].body;
    const nA = await nul(), nB = await nul({ rv: false });
    ok('報酬マスタ・事業所情報が null の端末は、部品の有る無しで同じ本文（null のまま）', JSON.stringify(nA) === JSON.stringify(nB) && nA.rateMaster === null && nA.office === null, [nA.rateMaster, nA.office]);

    /* 帯（国の行が無いまま予定の月が来た時） */
    const TXT = '改定後の単位は、まだアプリに入っていません（報酬マスタに入っている単位で数えています）';
    const plan = [{ id: 'kakuu', from: '2031-05-01', rate: true, done: false }];
    const band = async (now, opt) => { const box = await sent(now, db({ rateVersions: undefined }), Object.assign({ national: null, plan }, opt)); box.__api.renderSummaryBar(box.__api.getDB().residents[0]);
      const e = box.els['sum-rate-pending']; return [e.textContent, e.style.display, box.els['sum-week'].textContent]; };
    const eve = await band(EVE), day = await band(DAY);
    eq('予定の月の前: 帯は出ない', eve.slice(0, 2), ['', 'none']);
    ok('予定の月から: 帯が出て、数は報酬マスタに入っている単位のまま出る', day[0] === TXT && day[1] === '' && day[2] === eve[2] && day[2] !== '—', [eve, day]);
    eq('数えられない時は帯を出さない（「数えています」と言わない）', await band(DAY, { invoke: async () => ({ data: null, error: { name: 'x' } }) }), ['', 'none', '—']);
  }

  console.log('22. 端末の控えの単位の書き直し: 控えと画面で施設の確定（rateVersions）だけが違う時は、控えへ書かない');
  {
    const patched = async (local, mine) => {
      const box = saveBox(okAlways);
      vm.runInContext((SRC.match(/\nconst CS_LOCAL_FP_KEY\s*=[^\n]*;/) || [''])[0].replace('const ', 'var ') + '\n' + grabFn('csFingerprint_') + '\n' + grabFn('csRememberLocalFp_'), box);
      const raw = JSON.stringify(Object.assign(fakeDb(), local)); box.ls.care_schedule_v2 = raw;
      vm.runInContext('csRememberLocalFp_(localStorage.getItem(LS_KEY));', box);   /* この画面が自分で書いた控え */
      box.__api.setDB(Object.assign(fakeDb(), mine));
      await box.__api.csUnitsRefresh_(true);
      vm.runInContext('csUPatchLocal_();', box);
      return { same: box.ls.care_schedule_v2 === raw, unit: savedRes(box, 'r1').events[0].units, state: box.__api.csU_.state };
    };
    const conf = (at) => ({ rateVersions: { '2031-05': { rowRev: 1, confirmedAt: at } } });
    eq('確定だけが違う: 控えは1文字も変わらない', await patched(conf('2031-04-10'), conf('2031-04-11')), { same: true, unit: 111, state: 'ok' });
    eq('控えに確定が無く、画面にはある: 書かない', await patched({}, conf('2031-04-11')), { same: true, unit: 111, state: 'ok' });
    eq('確定が同じ・どちらにも無い: 答えの単位に書き直す', [await patched(conf('2031-04-10'), conf('2031-04-10')), await patched({}, {})], Array(2).fill({ same: false, unit: 244, state: 'ok' }));
  }

  console.log(`\ncs_units_screen_test: ${pass} 件合格 / ${fail} 件失敗`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
