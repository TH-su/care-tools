/* シフトの予定 → 勤怠の予定の純関数（kintai-shift-plan.js）の試験（2026-12-04 新設・凍結仕様 ~/Claude/Work/勤怠管理アプリ/ROOT-v8-shift-sync.md）
   実行: node check/unit/kintai_shift_plan_test.js（node --test でも動く）
   守りたいこと:
     1. 職員の行（staffRowsOf）が、kintai.js の本文の staffRows と同じ材料で同じ結果になる
     2. 予定の行と職員の行（planImport）が、kintai.js の本文の importShift を偽の通信で動かした時に送る中身と同じになる
        （2か月またぎ・夜勤の月またぎ・片方の月だけある・今月のシフトが空・予定が1つも無い）
     3. importShift と同じ段取りで手組みした行とも同じになる（kintai.js が変わっても、こちらで中身を見張る）
     4. TZ=UTC と TZ=Asia/Tokyo で同じ出力（受け口は UTC で動く）
   ★職員は架空（甲山 一・乙川 二・丙野 三・丁原 四）。施設の値は使わない。 */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'kintai-calc.js'));
const P = require(path.join(ROOT, 'kintai-shift-plan.js'));

/* ── kintai.js の本文から関数を取り出す（画面の本文そのものと比べるため。kintai.js は変えない） ── */
const SRC = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8');
function fnText(name) {
  const head = '\n  function ' + name + '(';
  const i = SRC.indexOf(head);
  if (i < 0) throw new Error('kintai.js に ' + name + ' が見つかりません');
  const j = SRC.indexOf('\n  }\n', i);
  return SRC.slice(i + 1, j + 4);
}
const OKOR = SRC.split('\n').find((l) => /^\s*function okOr\(r\)/.test(l));
if (!OKOR) throw new Error('kintai.js に okOr が見つかりません');

/* 画面の取り込みを、偽の通信（pullShift・rpc）と固定の月・期間・今月で動かし、送った中身を集める */
function screenImport(fx) {
  const calls = [];
  const make = new Function('C', '__fx', '__calls',
    'var ym = __fx.ym, gen = 1, shiftInfo = null, data = { staff: __fx.known };\n' +
    'function todayYm() { return __fx.cur; }\n' +
    'function per() { return { from: __fx.from, to: __fx.to }; }\n' +
    'function pullShift(keys) { __calls.push({ name: "pull", keys: keys }); var e = {}; keys.forEach(function (k) { if (__fx.entries[k]) e[k] = __fx.entries[k]; }); return Promise.resolve({ ok: true, entries: e }); }\n' +
    'function rpc(name, args) { __calls.push({ name: name, args: JSON.parse(JSON.stringify(args)) }); return Promise.resolve({ ok: true }); }\n' +
    OKOR + '\n' + fnText('staffRows') + '\n' + fnText('importShift') + '\n' +
    'return { run: function () { return importShift(1).then(function (r) { return { done: r, info: shiftInfo }; }); } };');
  return make(C, fx, calls).run().then((r) => ({ r, calls }));
}
function screenStaffRows(shiftStaff, built, activeOk, cur, known) {
  const make = new Function('C', '__cur', '__known',
    'var data = { staff: __known };\nfunction todayYm() { return __cur; }\n' + fnText('staffRows') + '\nreturn staffRows;');
  return make(C, cur, known)(shiftStaff, built, activeOk);
}
/* 画面が期間から決める月（importShift の cms と同じ決め方） */
function cmsOf(from, to) { const a = [from.slice(0, 7)]; if (to.slice(0, 7) !== a[0]) a.push(to.slice(0, 7)); return a; }

/* ── 架空の材料 ── */
const STAFF = [
  { id: 'kt1', name: '甲山 一', mainDivision: '施設', employment: '常勤', empCode: 'A012' },
  { id: 'kt2', name: '乙川 二', mainDivision: '訪問', employment: 'パート' },
  { id: 'kt3', name: '丙野 三', mainDivision: '通所', retireMonth: '2026-11' },          // 11月で退職（12月は表示外）
  { id: 'kt4', name: '丁原 四', mainDivision: '施設', status: '休職' },                  // 休職（どの月も表示外）
];
const KNOWN = [
  { staff_id: 'kt1', name: '甲山 一', active: true },
  { staff_id: 'kt3', name: '丙野 三', active: true },                                   // 勤怠ではまだ在籍
  { staff_id: 'kt4', name: '丁原 四', active: true },                                   // 勤怠ではまだ在籍
];
const ent = (data) => ({ data, rev: 1, updatedAt: '2026-12-01T00:00:00Z' });
const NOV = { cells: { kt1: { '16': '早', '30': '(22' }, kt2: { '20': '有' }, kt3: { '18': '遅' } }, meta: { confirmedAt: 1 } };
const DEC = { cells: { kt1: { '1': '7)', '2': '日1', '31': '(22' }, kt2: { '3': '日2', '15': '遅' } },
  subCells: { kt2: { '施設': { '10': '早' } } }, meta: { confirmedAt: 1 } };
const JAN = { cells: { kt1: { '1': '8)', '5': '早' } } };                                // 未確定（meta なし）
const BASE = {
  staff: ent(STAFF), symbols: ent([]), settings: ent({ breakThresholdH: 6, breakH: 1, nightBreakH: 2 }),
  'sched:2026-11:plan': ent(NOV), 'sched:2026-12:plan': ent(DEC), 'sched:2027-01:plan': ent(JAN),
};
const without = (o, ...ks) => { const c = Object.assign({}, o); ks.forEach((k) => delete c[k]); return c; };
const FX = {
  /* 15日締め: 11/16〜12/15 の期間にかかる2か月（夜勤 11/30→12/01 の月またぎ）・今月は12月 */
  twoMonths: { ym: '2026-11', from: '2026-11-16', to: '2026-12-15', cur: '2026-12', known: KNOWN, entries: BASE },
  /* 月末締め: 12月だけ・12/31 の夜勤「(22」の上がりは1月の予定の 8) から取る（定時 8:00 と同じ・「(21」は定時の 7:00 で止まるため 2026-12-10 に (22 へ） */
  nightCross: { ym: '2026-12', from: '2026-12-01', to: '2026-12-31', cur: '2026-12', known: KNOWN, entries: BASE },
  /* 12/16〜1/15 の期間で1月の予定がまだ無い（12月だけ取り込む・1月は missing） */
  oneMissing: { ym: '2026-12', from: '2026-12-16', to: '2027-01-15', cur: '2026-12', known: KNOWN, entries: without(BASE, 'sched:2027-01:plan') },
  /* 今月（1月）のシフトが空＝休止かを決めない（active を送らない） */
  curEmpty: { ym: '2026-12', from: '2026-12-01', to: '2026-12-31', cur: '2027-01', known: KNOWN,
    entries: Object.assign({}, BASE, { 'sched:2027-01:plan': ent({ cells: {} }) }) },
  /* 期間にかかる月の予定が1つも無い */
  none: { ym: '2027-02', from: '2027-02-01', to: '2027-02-28', cur: '2026-12', known: KNOWN, entries: BASE },
};
function planOf(fx) { return P.planImport({ entries: fx.entries, knownStaff: fx.known, todayYm: fx.cur, months: cmsOf(fx.from, fx.to) }); }

/* ── 1. staffRows（kintai.js の本文）と同じ ── */
test('職員の行: kintai.js の staffRows と同じ材料で同じ結果（activeOk の真偽・今月の違い・名簿に無い人）', () => {
  const built = C.buildSchedule({ ym: '2026-12', plan: DEC, nextPlan: JAN, staff: STAFF, symbols: [], settings: {} });
  for (const cur of ['2026-11', '2026-12', '2027-01']) {
    for (const activeOk of [true, false]) {
      for (const known of [KNOWN, [], [{ staff_id: 'kt4', name: '丁原 四', active: false }, { staff_id: 'kt2', active: false }]]) {
        const a = P.staffRowsOf(STAFF, { staff: built.staff }, activeOk, cur, known);
        const b = screenStaffRows(STAFF, { staff: built.staff }, activeOk, cur, known);
        assert.deepEqual(a, b, JSON.stringify({ cur, activeOk, known }));
      }
    }
  }
  /* 中身も見る: 12月で表示外の退職者・休職者は、勤怠で在籍のままなら active:false を送る */
  const rows = P.staffRowsOf(STAFF, { staff: built.staff }, true, '2026-12', KNOWN);
  assert.deepEqual(rows.filter((r) => r.active === false).map((r) => r.staff_id).sort(), ['kt3', 'kt4']);
  assert.equal(rows.find((r) => r.staff_id === 'kt1').emp_code, '0012');
});

/* ── 2. importShift（kintai.js の本文）が送る中身と同じ ── */
for (const [name, fx] of Object.entries(FX)) {
  test('importShift と同じ中身: ' + name, async () => {
    const { r, calls } = await screenImport(fx);
    const p = planOf(fx);
    const sync = calls.find((c) => c.name === 'kintai_staff_sync');
    const puts = calls.filter((c) => c.name === 'kintai_schedule_put');
    if (name === 'none') {
      assert.equal(r.done, null);
      assert.equal(sync, undefined);
      assert.deepEqual(p.staffRows, []);
      assert.deepEqual(p.months, []);
      assert.deepEqual(p.missing, ['2027-02']);
      return;
    }
    assert.equal(r.done, true);
    assert.deepEqual(p.staffRows, sync.args.p_rows);
    assert.deepEqual(p.months, puts.map((c) => ({ ym: c.args.p_ym, rows: c.args.p_rows })));
    assert.deepEqual(p.warnings, r.info.warnings);
    assert.equal(p.confirmed, r.info.confirmed);
    assert.deepEqual(p.missing, r.info.missing);
  });
}

/* ── 3. 手組み（importShift と同じ段取りを、ここで直に書いた物）と同じ ── */
function byHand(fx) {
  const E = fx.entries, g = (k) => E[k] && E[k].data;
  const months = [];
  let staffU = [];
  for (const cm of cmsOf(fx.from, fx.to)) {
    if (!g('sched:' + cm + ':plan')) continue;
    const b = C.buildSchedule({ ym: cm, plan: g('sched:' + cm + ':plan'), nextPlan: g('sched:' + C.nextYm(cm) + ':plan') || {},
      staff: g('staff') || [], symbols: g('symbols') || [], settings: g('settings') || {} });
    months.push({ ym: cm, rows: b.rows });
    for (const s of b.staff) if (!staffU.some((x) => x.staff_id === s.staff_id)) staffU.push(s);
  }
  const cp = g('sched:' + fx.cur + ':plan');
  const activeOk = Array.isArray(g('staff')) && g('staff').length > 0 && !!(cp && cp.cells && Object.keys(cp.cells).length);
  return { months, staffRows: screenStaffRows(g('staff'), { staff: staffU }, activeOk, fx.cur, fx.known) };
}
test('手組みと同じ: 2か月またぎ（夜勤 11/30→12/01 の上がりは12月の予定の 7) から）', () => {
  const p = planOf(FX.twoMonths), h = byHand(FX.twoMonths);
  assert.deepEqual(p.months, h.months);
  assert.deepEqual(p.staffRows, h.staffRows);
  assert.deepEqual(p.months.map((m) => m.ym), ['2026-11', '2026-12']);
  const night = p.months[0].rows.find((r) => r.staff_id === 'kt1' && r.work_date === '2026-11-30');
  assert.equal(night.kind, 'night');
  assert.equal(night.end_at, '2026-12-01T07:00:00+09:00');
  /* 11月で退職の人は11月の予定は入り、職員の行は今月（12月）の状態＝休止 */
  assert.ok(p.months[0].rows.some((r) => r.staff_id === 'kt3'));
  assert.equal(p.staffRows.find((r) => r.staff_id === 'kt3').active, false);
  assert.equal(p.confirmed, true);
});
test('手組みと同じ: 夜勤の月またぎ（12/31 の上がりは1月の予定の 8) から・1月は未確定でも12月の取り込みには効かない）', () => {
  const p = planOf(FX.nightCross), h = byHand(FX.nightCross);
  assert.deepEqual(p.months, h.months);
  assert.deepEqual(p.staffRows, h.staffRows);
  const night = p.months[0].rows.find((r) => r.staff_id === 'kt1' && r.work_date === '2026-12-31');
  assert.equal(night.end_at, '2027-01-01T08:00:00+09:00');
  assert.equal(p.confirmed, true);
});
test('手組みと同じ: 片方の月だけある（1月は missing・12月だけ）', () => {
  const p = planOf(FX.oneMissing), h = byHand(FX.oneMissing);
  assert.deepEqual(p.months, h.months);
  assert.deepEqual(p.staffRows, h.staffRows);
  assert.deepEqual(p.missing, ['2027-01']);
  /* 1月の予定が無いので 12/31 の夜勤は定時の上がりで仮に置き、知らせを出す */
  assert.ok(p.warnings.some((w) => w.staff_id === 'kt1' && w.date === '2026-12-31'));
});
test('手組みと同じ: 今月のシフトが空（active を送らない＝DB の今の値のまま）', () => {
  const p = planOf(FX.curEmpty), h = byHand(FX.curEmpty);
  assert.deepEqual(p.staffRows, h.staffRows);
  assert.ok(p.staffRows.length > 0 && p.staffRows.every((r) => !('active' in r)));
});
test('受け口の使い方: 前の月以降の予定のある月を全部渡す（未確定の月があれば confirmed は偽）', () => {
  const p = P.planImport({ entries: BASE, knownStaff: KNOWN, todayYm: '2026-12', months: ['2026-11', '2026-12', '2027-01', '2027-02'] });
  assert.deepEqual(p.months.map((m) => m.ym), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(p.missing, ['2027-02']);
  assert.equal(p.confirmed, false);
  assert.deepEqual(new Set(p.staffRows.map((r) => r.staff_id)), new Set(['kt1', 'kt2', 'kt3', 'kt4']));
});
test('シフト作成で月をロックした予定（meta.locked）は確定とみなす・ロックを外した月は未確定（2026-12-10 本人指示）', () => {
  const lk = Object.assign({}, BASE, { 'sched:2027-01:plan': ent(Object.assign({}, JAN, { meta: { locked: true } })) });
  assert.equal(P.planImport({ entries: lk, knownStaff: KNOWN, todayYm: '2026-12', months: ['2026-11', '2026-12', '2027-01'] }).confirmed, true);
  const ul = Object.assign({}, BASE, { 'sched:2027-01:plan': ent(Object.assign({}, JAN, { meta: { locked: false } })) });
  assert.equal(P.planImport({ entries: ul, knownStaff: KNOWN, todayYm: '2026-12', months: ['2026-11', '2026-12', '2027-01'] }).confirmed, false);
});
test('今月の形が違えば投げる（受け口は券ごと失敗にする）', () => {
  assert.throws(() => P.planImport({ entries: BASE, knownStaff: [], todayYm: '2026-13', months: ['2026-12'] }));
});

/* ── 4. 時刻帯 ── */
if (process.env.KSP_DUMP) {
  const out = {};
  for (const [name, fx] of Object.entries(FX)) out[name] = planOf(fx);
  out.server = P.planImport({ entries: BASE, knownStaff: KNOWN, todayYm: '2026-12', months: ['2026-11', '2026-12', '2027-01'] });
  process.stdout.write('@@' + JSON.stringify(out) + '@@');
} else {
  test('TZ=UTC と TZ=Asia/Tokyo で同じ出力', () => {
    const dump = (tz) => {
      const r = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { TZ: tz, KSP_DUMP: '1', NODE_TEST_CONTEXT: '' }), encoding: 'utf8' });
      const m = /@@(.*)@@/s.exec(r.stdout || '');
      assert.ok(m, 'TZ=' + tz + ' の出力が取れません: ' + (r.stderr || '').slice(0, 400));
      return m[1];
    };
    const a = dump('UTC'), b = dump('Asia/Tokyo');
    assert.ok(a.length > 1000);
    assert.equal(a, b);
  });
}
