/* check/help-shots.mjs — 使い方（help.html）の画面ごとの節に添える「画面の絵」を、架空データで撮る（2026-12-06 本人指示）
 *
 *   node check/help-shots.mjs [--pages care-schedule,kintai] [--out help-img] [--keep-png]（元の大きさの png は check/out/help-png へ）
 *
 * 撮るもの: help-img/<画面>.webp（PC 幅 1280×800 の最初の画面を 800×500 に縮めた絵・1枚ずつ）
 *   画面の一覧は help-sec.js の対応表（SEC）の値。help.html の節と同じ並び。
 *
 * 材料: check/fixtures/<画面名>.mjs がある画面は、その材料（storage・match/respond・routes）をそのまま使う＝帳票の撮影と同じ架空データ。
 *   材料の無い画面は、下の SHOTS に書いた「架空の端末の設定」と「架空の答え」だけで開く（多くは最初の空の画面）。
 *   SHOTS の prepare は、開いた後にページの中で動かす関数（架空の方を選ぶ・タブを開く等）。画面のコードは変えない。
 * 守り:
 *   - 通信は全部横取りする。手元のサーバー以外へ出る要求は、材料・SHOTS が答えないものは止める（lib.mjs の止めも効く）
 *   - 時計は固定（lib.FIXED_TIME）。「不具合を報告」のボタンと初回の案内の帯は消して撮る（画面の中身を見せるため）
 *   - 氏名は材料の見本の語だけ。施設名は見本（facility-profile.sample.json）。撮った絵は人の目で確かめてから入れる
 * 縮めるのは Chromium の canvas（画像ライブラリは使わない・compare.mjs と同じ考え方）。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { loadPlaywright, parseArgs, startServer, ensureDir, FIXED_TIME } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const repoDir = path.resolve(args.dir || '.');
const outDir = ensureDir(path.resolve(args.out || path.join(repoDir, 'help-img')));
const keepPng = args['keep-png'] === 'true';
const DEBUG = args.debug === 'true';
const W = 1280, H = 800, OW = 800, OH = 500;
/* 「最初の30分で覚える5つ」の現場の絵（first-*）は、現場の端末のスマートフォンの幅で撮り、縮めずに入れる（2026-12-09 本人指示） */
const MW = 390, MH = 740;

/* 画面の一覧（help-sec.js の SEC の鍵） */
function secKeys() {
  const src = fs.readFileSync(path.join(repoDir, 'help-sec.js'), 'utf8');
  const m = /var SEC = (\{[\s\S]*?\});/.exec(src);
  return Object.keys(vm.runInNewContext('(' + m[1] + ')', {}));
}
let pages = null;   // 下の FIRST_KEYS の後で決める

/* ── 材料の無い画面で使う架空の答え ── */
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const UID = ['00000000', '0000', '4000', '8000', '0000000he1p0'].join('-');
const JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: UID, email: 'check-help@example.invalid', role: 'authenticated', aal: 'aal2', exp: 4102444800 }) + '.check';
const SESSION = JSON.stringify({ access_token: JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh',
  user: { id: UID, email: 'check-help@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } } });
const FLAGS_OFF = { supabase: {} };
const SAMPLE_PROFILE = fs.readFileSync(path.join(repoDir, 'facility-profile.sample.json'), 'utf8');
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };

/* 既定の端末: 事務所PC・管理者（2段階認証済み）でログイン・スイッチは全部切 */
const BASE_STORAGE = { su_device_role: 'office', 'sb-jhbernqawjrzqwrmqrih-auth-token': SESSION };
function sbDefault(rpc, rpcEmpty, selfRole) {
  return (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const u = new URL(req.url());
    const json = (v, st) => route.fulfill({ status: st || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
    const m = /\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(u.pathname);
    if (m) {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
      if (rpc && Object.prototype.hasOwnProperty.call(rpc, m[1])) return json(typeof rpc[m[1]] === 'function' ? rpc[m[1]](b) : rpc[m[1]]);
      if (m[1] === 'my_account') return json({ role: 'admin', mfa: true });
      if (m[1] === 'menu_get') return json({ ok: true, role: 'admin', config: null });
      if (m[1] === 'app_access_mine') return json({ ok: true, role: 'admin', rules: null, mine: null, updatedAt: null });
      if (DEBUG) console.log('  （既定の答え）rpc ' + m[1]);
      /* 知らない関数は「まだ無い」（PGRST202）で答える＝画面は使えない時の既定で動く */
      if (rpcEmpty) return json([]);
      return json({ code: 'PGRST202', message: 'help-shots: not served' }, 404);
    }
    /* メニューの「写しが止まっています」の札が偽の警報にならないよう、写しの記録は1時間前の成功を1件答える */
    if (/\/rest\/v1\/master_sync_runs/.test(u.pathname)) return json([{ at: new Date(FIXED_TIME.getTime() - 3600e3).toISOString(), failed: 0 }]);
    if (/\/rest\/v1\/allowed_accounts/.test(u.pathname)) {
      /* 1行だけを求める読み（maybeSingle）は本人の行、一覧の読みは架空の3人 */
      if (/vnd\.pgrst\.object/.test(req.headers()['accept'] || '')) return json({ role: selfRole || 'admin', label: '' });
      return json([
        { tenant_id: '00000000-0000-4000-8000-00000000c0de', email: 'check-help@example.invalid', role: 'admin', is_active: true, label: '見本 管理者' },
        { tenant_id: '00000000-0000-4000-8000-00000000c0de', email: 'kensho-jimu@example.invalid', role: 'office', is_active: true, label: '架空 事務' },
        { tenant_id: '00000000-0000-4000-8000-00000000c0de', email: 'kensho-genba@example.invalid', role: 'field', is_active: true, label: '試験 現場' },
      ]);
    }
    if (/\/auth\/v1\/user/.test(u.pathname)) return json({ id: UID, email: 'check-help@example.invalid', aud: 'authenticated', role: 'authenticated' });
    if (/\/auth\/v1\/factors|\/mfa/.test(u.pathname)) return json({ currentLevel: 'aal2', nextLevel: 'aal2', all: [], totp: [] });
    if (DEBUG) console.log('  （既定の答え）' + req.method() + ' ' + u.pathname);
    if (/\/rest\/v1\//.test(u.pathname) && req.method() === 'GET') return json([]);
    if (/\/functions\/v1\//.test(u.pathname)) return json({ ok: true });
    return json({}, 200);
  };
}

/* 画面ごとの撮り方。file: 開く住所・fixture: 使う材料の名前（既定は画面の名前・false で使わない）・storage: 足す端末の設定・
   rpc: 材料の無い画面で Supabase の関数に返す架空の答え・prepare: 開いた後にページの中で動かす関数（arg を受ける）・wait: 待つ ms */
/* 「クラウドから取得／集計」を押して読みに行かせる（俯瞰の画面は押すまで読まない） */
const pressCloud = async () => {
  const bs = Array.from(document.querySelectorAll('button')).filter((b) => /クラウドから(取得|集計)/.test(b.textContent) && b.offsetParent);
  bs.forEach((b) => b.click());
  await new Promise((r) => setTimeout(r, 4000));
  return bs.length;
};
/* 架空の勤務表（シフト）の答え（shift_pull）。勤怠管理・シフト作成の絵で「シフトが移っていない」の帯を出さないため。職員は架空の見本の名前だけ */
const SHIFT_STAFF = [
  { id: 'sK01', name: '見本 一郎', mainDivision: '施設', employment: '常勤' },
  { id: 'sK02', name: '見本 二美', mainDivision: '訪問', employment: 'パート' },
  { id: 'sK03', name: '見本 三郎', mainDivision: '通所', employment: '常勤' },
];
function shiftPlan(ym, days) {
  const cells = {}; const marks = ['早', '日1', '遅', '日2'];
  SHIFT_STAFF.forEach((st, i) => { cells[st.id] = {}; for (let d = 1; d <= days; d++) if ((d + i) % 7 !== 0 && (d + i) % 7 !== 3) cells[st.id][String(d)] = marks[(d + i) % 4]; });
  return { cells, meta: { confirmedAt: 1 } };
}
function shiftEntries() {
  const ent = (data) => ({ data, rev: 1, updatedAt: '2026-01-10T00:00:00Z' });
  return { staff: ent(SHIFT_STAFF), symbols: ent([]), settings: ent({ breakThresholdH: 6, breakH: 1, nightBreakH: 2, paidLeaveCountsAsWork: true, fteBaseHours: 160, weekStartDow: 6 }),
    'sched:2025-12:plan': ent(shiftPlan('2025-12', 31)), 'sched:2026-01:plan': ent(shiftPlan('2026-01', 31)), 'sched:2026-02:plan': ent(shiftPlan('2026-02', 28)) };
}
const SHIFT_ROUTE = { match: SB + '/rest/v1/rpc/shift_pull', handle: (route) => {
  let p = {}; try { p = JSON.parse(route.request().postData() || '{}'); } catch (e) { p = {}; }
  const all = shiftEntries(); const want = Array.isArray(p.p_keys) && p.p_keys.length ? p.p_keys : Object.keys(all);
  const entries = {}; want.forEach((k) => { if (all[k]) entries[k] = all[k]; });
  return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ ok: true, role: 'rw', entries }) });
} };
/* 申送ビューアの受け口の架空の答え（events は架空の2名の申し送り・ほかは中身なし・flow_e2e の偽物と同じ形） */
const MSK_URL = 'https://script.google.com/macros/s/CHECK-HELP-MSK/exec';
function mskDay(off) { return new Date(FIXED_TIME.getTime() + 9 * 3600e3 + off * 86400e3).toISOString().slice(0, 10); }
const MSK_ROUTE = { match: (u) => String(u).startsWith(MSK_URL), handle: (route) => {
  let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { b = {}; }
  let out = { ok: true };
  if (b.action === 'events') {
    const y = mskDay(-1), t = mskDay(0), got = [];
    for (let i = -60; i <= 0; i++) got.push(mskDay(i));
    out = { ok: true, from: b.from, to: b.to, ingestedDates: got, events: [
      { kind: 'resident', name: '見本 一郎', date: t, time: '08:30', shift: 'day', body: '朝食は全量。表情も穏やか。' },
      { kind: 'resident', name: '見本 一郎', date: y, time: '21:00', shift: 'night', body: '夜間は良眠。巡視時に変わりなし。' },
      { kind: 'resident', name: '見本 花子', date: y, time: '14:00', shift: 'day', body: '散歩に参加。帰室後に水分200ml。' }] };
  } else if (b.action === 'measures') out = { ok: true, rows: [] };
  return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(out) });
} };
/* 写しの見比べの「本番の健康」（save_health）の架空の答え: 全部の種類が切り替え済み・失敗0・写し返しは10分前 */
function healthRows() {
  const at = new Date(FIXED_TIME.getTime() - 10 * 60e3).toISOString();
  return { ok: true, now: FIXED_TIME.toISOString(), rows: ['res', 'tp', 'adm', 'stf', 'sup', 'sa', 'geno', 'doc_stf', 'doc_adm', 'weight']
    .map((k, i) => ({ kind: k, mode: 'live', ok: 3 + i, fails: {}, last_mirror_at: at, last_kind: 'ack', mirror_seen: true, pending: 0, oldest_pending_at: null })) };
}

/* 貼り薬カレンダーの「貼った印」の欄と帯（2026-12-12 本人指示）: 架空の3名の名簿（事務所PCの共有名簿）と、印の口（統合 0205 の patch_due_list）の架空の答え。
   日付は撮影の固定時刻（2026-01-14）に合わせる。1人は予定日を過ぎて印なし・1人は今日貼った・1人は今日まだ */
const PM_ROSTER = JSON.stringify({ residents: [
  { masterId: 'hp1', name: '見本 一郎', room: '101', active: true },
  { masterId: 'hp2', name: '架空 二美', room: '102', active: true },
  { masterId: 'hp3', name: '試験 三郎', room: '103', active: true },
] });
const PM_LIST = { ok: true, ver: 1, today: '2026-01-14', rows: [
  { id: 'hp1', tracked: true, miss: ['2026-01-12', '2026-01-13'], today: 'due' },
  { id: 'hp2', tracked: true, miss: [], today: 'done' },
  { id: 'hp3', tracked: true, miss: [], today: 'due' },
] };
const PM_RPC = { patch_due_list: () => PM_LIST };
/* 現場の端末は、入居者マスタを切り替えた後の名簿の口（res_roster・在籍者の項目だけ）から氏名を読む形で撮る（切り替える前の施設では名簿の無い形になる） */
const PM_FIELD_RPC = Object.assign({}, PM_RPC, {
  res_mode_get: () => ({ ok: true, mode: 'live', stateRev: 1 }),
  res_roster: () => ({ ok: true, rows: JSON.parse(PM_ROSTER).residents.map((r) => ({ id: r.masterId, name: r.name, kana: '', room: r.room, gender: '', careLevel: '', active: true })) }),
});
const SHOTS = {
  'patch-calendar': { storage: { su_residents_common: PM_ROSTER }, rpc: PM_RPC },
  /* 写しの見比べ: 知らない関数にも空の一覧で答える（「データベースの準備が足りません」の帯を出さない） */
  'shadow-check': { rpcEmpty: true, rpc: { save_health: () => healthRows() } },
  'index': { file: 'index.html' },
  'visit-overview': { file: 'support-overview.html?view=visit', fixture: 'work-schedule', prepare: pressCloud },
  'kintai-clock': { fixture: 'kintai' },
  /* 週間計画: 名簿の最初の方（デイも使う架空の方）を選び、盤面を朝の予定の所まで送る */
  'care-schedule': { prepare: async () => {
    for (let i = 0; i < 100 && !(typeof DB === 'object' && DB && Array.isArray(DB.residents) && DB.residents.length); i++) await new Promise((r) => setTimeout(r, 100));
    const sel = document.getElementById('resident-select');
    if (!sel || !DB.residents.length) return 'no';
    for (let i = 0; i < 50 && !sel.querySelector('option[value="' + DB.residents[0].id + '"]'); i++) await new Promise((r) => setTimeout(r, 100));
    sel.value = DB.residents[0].id; onResidentChange();
    await new Promise((r) => setTimeout(r, 800));
    const ev = document.querySelector('.event-block');
    if (ev) ev.scrollIntoView({ block: 'center' });
    window.scrollTo(0, 0);
    return [sel.value, DB.currentResidentId, !!ev];
  } },
  /* 俯瞰と左右比較: 週間計画と同じ架空の予定（統合同期の材料）で開く */
  /* 全支援の俯瞰はワークスケジュールの日ごとの盤面を重ねるので、先に同じ架空の予定でワークスケジュールを開いて今日の盤面を作らせる */
  'support-overview': { fixture: 'work-schedule', before: 'work-schedule.html', prepare: pressCloud },
  'overview-compare': { file: 'support-overview.html?view=compare', fixture: 'work-schedule', before: 'work-schedule.html', prepare: pressCloud },   // 左右比較は全支援俯瞰の「左右比較」へ統合した（2026-12-06）
  'hospital-visit': { storage: { su_backend_flags: JSON.stringify({ supabase: { master_live: true } }) } },
  'kintai-self': { fixture: 'kintai' },
  'kintai': { storage: { su_backend_flags: JSON.stringify({ supabase: { shift: true } }) }, routes: [SHIFT_ROUTE] },
  'shift-app': { storage: { su_backend_flags: JSON.stringify({ supabase: { shift: true } }), su_sync_common: JSON.stringify({ endpoint: 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/exec', token: 'check-dummy', updatedAt: 1 }) }, routes: [SHIFT_ROUTE] },
  'moushiokuri-viewer': { storage: { msk_cfg: JSON.stringify({ url: MSK_URL, token: 'check-dummy' }) }, routes: [MSK_ROUTE], prepare: async () => {
    let b = null;
    for (let i = 0; i < 50 && !b; i++) { b = Array.from(document.querySelectorAll('button')).find((x) => /^見本 一郎/.test(x.textContent.trim()) && x.offsetParent); if (!b) await new Promise((r) => setTimeout(r, 100)); }
    if (!b) return 'no';
    b.click(); window.scrollTo(0, 0); return 'ok';
  } },
  'training-plan': {
    storage: { su_sync_common: JSON.stringify({ endpoint: 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/exec', token: 'check-dummy', updatedAt: 1 }) },
    respond: (b) => (b && b.action === 'get' && b.key === 'care_schedule_v2')
      ? { ok: true, rev: 1, data: { residents: [
        { masterId: 'T01', name: '架空 一郎', events: [{ serviceType: 'daycare', dayOfWeek: 1, startTime: '09:30', endTime: '16:00' }] },
        { masterId: 'T02', name: '見本 花子', events: [{ serviceType: 'daycare', dayOfWeek: 3, startTime: '09:30', endTime: '16:00' }] }] } }
      : (b && b.action === 'get' && b.key === 'training_plan:index')
        ? { ok: true, rev: 1, data: { v: 1, rows: {
          T01: { nameNorm: '架空一郎', latestPlanId: 'P-T01-1', latestPlanDate: '2025-12-01', nextDue: '2026-03-01', status: 'signed', count: 1, gapCount: 0, prevMismatch: 0, missingCount: 0, aiDraftCount: 0, stop: null } } } }
        : undefined
  },
  /* アプリの使える人: 架空の3人に区分を付け、区分の決まりを少し入れ、現場の1人を選んだ形で撮る（2026-12-29） */
  'app-access': { rpc: { app_access_get: { ok: true, updatedAt: null, config: { ver: 2,
    who: { 'kensho-jimu@example.invalid': 'jimu', 'kensho-genba@example.invalid': 'shisetsu' },
    grp: { 'shift-app.html': { jimu: false, chori: false }, 'supplies.html': { tsusho: false, houmon: false }, 'weight-record.html': { chori: false } } } } },
    prepare: async () => {
      for (let i = 0; i < 50 && !document.querySelector('#people .pp-who'); i++) await new Promise((r) => setTimeout(r, 100));
      const b = Array.from(document.querySelectorAll('#people .pp-who')).pop();
      if (b) b.click();
      window.scrollTo(0, 0); return b ? 'ok' : 'none';
    } },
  /* 消耗品管理: 接続先の無い端末では「接続先がまだ設定されていません」だけになるので、画面のメモリへ架空の品目を入れて一覧を描く（材料 supplies.mjs と同じ見本の語） */
  'supplies': { fixture: 'supplies', prepare: async () => {
    for (let i = 0; i < 50 && typeof ST !== 'object'; i++) await new Promise((r) => setTimeout(r, 100));
    ST.role = 'admin';
    ST.items = [
      { id: 'it_1', name: '架空の手袋', category: '衛生', units: [{ name: '箱' }, { name: 'パック', per: 4 }, { name: '枚', per: 30 }], billIdx: 1, billType: 'unit', taxRate: 10 },
      { id: 'it_2', name: '架空のパッド', category: '排泄', units: [{ name: '袋' }, { name: '枚', per: 20 }], billIdx: 1, billType: 'unit', taxRate: 10 },
      { id: 'it_3', name: '見本のおしりふき', category: '排泄', units: [{ name: '箱' }, { name: '個', per: 12 }], billIdx: 1, billType: 'unit', taxRate: 10 },
      { id: 'it_4', name: '試験の口腔ケアスポンジ', category: '衛生', units: [{ name: '袋' }, { name: '本', per: 50 }], billIdx: 1, billType: 'unit', taxRate: 10 }
    ].map(normItem);
    ST.byId = {}; ST.items.forEach((it) => { ST.byId[it.id] = it; });
    ST.prices = {}; ST.profiles = []; ST.cats = []; ST.defaults = {}; ST.closed = [];
    ST.stock = { it_1: 120, it_2: 35, it_3: 8, it_4: 300 }; ST.stockGen = (ST.stockGen || 0) + 1; ST.stockAt = {}; ST.stockAll = ST.stockGen;
    ST.loaded = true;
    applyRole(); fillCatSelect(); fillItemSelects(); buildListHead(); renderList(); renderStock();
    return ST.items.length;
  } },
};

/* 「最初の30分で覚える5つ」（help-start.js）の介護職・看護職の手順の絵: 現場の端末（su_device_role=field）に現場のアカウントでログインした形で、
   スマートフォンの幅で撮る（事務所PCの絵では、現場の端末に出ないボタンまで写るため）。材料は各画面と同じ架空データ */
const fieldJson = (v) => (route) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
/* 材料が自分のログインの答えを持つ画面（事故報告書など）でも現場のアカウントになるよう、ログインの2つの答えは最後に足す横取り（＝先に効く）で返す */
const FIELD_ROUTES = [
  { match: SB + '/rest/v1/rpc/my_account', handle: fieldJson({ role: 'field', mfa: false }) },
  { match: (u) => String(u).startsWith(SB + '/rest/v1/allowed_accounts'), handle: (route) => (/vnd\.pgrst\.object/.test(route.request().headers()['accept'] || '') ? fieldJson({ role: 'field', label: '' })(route) : route.fallback()) },
];
const FIELD = { mobile: true, selfRole: 'field', storage: { su_device_role: 'field' }, routes: FIELD_ROUTES, rpc: { my_account: { role: 'field', mfa: false }, menu_get: { ok: true, role: 'field', config: null }, app_access_mine: { ok: true, role: 'field', rules: null, mine: null, updatedAt: null } } };
const FIRST = {
  'first-index': Object.assign({}, FIELD, { file: 'index.html', fixture: false }),
  /* 打刻の「今日の打刻」は材料に答えが無いと「履歴を読めません」になるので、撮影の時計の日の朝の架空の2件を返す（名前は材料の架空の職員） */
  'first-kintai-clock': Object.assign({}, FIELD, { file: 'kintai-clock.html', fixture: 'kintai', routes: FIELD_ROUTES.concat([{ match: SB + '/rest/v1/rpc/kintai_clock_recent', handle: (route) => {
    const n = new Date(FIXED_TIME.getTime() + 9 * 3600000), day0 = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) - 9 * 3600000;
    const at = (h, m) => new Date(day0 + (h * 60 + m) * 60000).toISOString();
    return fieldJson({ ok: true, items: [{ kind: 'in', name: '見本 二美', at: at(8, 57) }, { kind: 'in', name: '見本 一郎', at: at(8, 52) }] })(route);
  } }]) }),
  'first-work-schedule': Object.assign({}, FIELD, { file: 'work-schedule.html', fixture: 'work-schedule' }),
  /* 体重管理は接続先の無い端末に「サーバーに接続されていません」の帯を出すので、架空の接続先を入れて撮る（材料の答えは中身なし） */
  'first-weight-record': Object.assign({}, FIELD, { file: 'weight-record.html', fixture: 'weight-record', storage: { su_device_role: 'field', wtmgr_api_url: 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/exec' }, wait: 7000 }),
  'first-patch-calendar': Object.assign({}, FIELD, { file: 'patch-calendar.html', fixture: 'patch-calendar', rpc: Object.assign({}, FIELD.rpc, PM_FIELD_RPC),
    /* 材料はスイッチを全部切で答えるので、この絵だけ master_live を入で答える（後から足した横取りが先に効く） */
    routes: FIELD_ROUTES.concat([{ match: '**/su-backend.json*', handle: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: { master_live: true } }) }) }]) }),
  'first-hiyari': Object.assign({}, FIELD, { file: 'accident-report.html?view=hiyari', fixture: 'accident-report' }),
};
const FIRST_KEYS = Object.keys(FIRST);
Object.assign(SHOTS, FIRST);
/* 打刻の節の「タブレットを置く時の手引き」の絵（2026-12-30）: 置いたタブレットの朝の画面。現場のアカウントでログインした形・PC の幅（横向きのタブレットと同じ並び） */
const MORE = { 'kintai-clock-setup': Object.assign({}, FIRST['first-kintai-clock'], { mobile: false }) };
Object.assign(SHOTS, MORE);
pages = args.pages ? String(args.pages).split(',').map((s) => s.trim()).filter(Boolean) : secKeys().concat(FIRST_KEYS, Object.keys(MORE));

async function loadFixture(name) {
  if (name === false) return null;
  const f = path.join(repoDir, 'check', 'fixtures', name + '.mjs');
  if (!fs.existsSync(f)) return null;
  return import(pathToFileURL(f).href);
}

const { chromium } = loadPlaywright();
const srv = await startServer(repoDir);
const browser = await chromium.launch({ args: ['--disable-font-subpixel-positioning'] });
const shrink = await browser.newPage();
await shrink.setContent('<!doctype html><canvas id="c"></canvas>');

const report = [];
for (const key of pages) {
  const cfg = SHOTS[key] || {};
  const file = cfg.file || (key + '.html');
  const fx = await loadFixture(cfg.fixture === undefined ? key : cfg.fixture);
  const vw = cfg.mobile ? MW : W, vh = cfg.mobile ? MH : H;
  const context = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', isMobile: !!cfg.mobile, hasTouch: !!cfg.mobile });
  const ext = [];
  const storage = Object.assign({}, BASE_STORAGE, (fx && fx.storage && typeof fx.storage === 'object') ? fx.storage : {}, cfg.storage || {});
  let flags = FLAGS_OFF; try { if (storage.su_backend_flags) flags = JSON.parse(storage.su_backend_flags); } catch (e) { flags = FLAGS_OFF; }
  /* いちばん最初の横取り（後から足したものが先に効く）: 手元のサーバー以外は止める。su-backend.json・施設情報は架空の値 */
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url + '/')) {
      const rest = u.slice(srv.url.length);
      if (/^[^?]*\/su-backend\.json(\?|$)/.test(rest)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(flags) });
      if (/^[^?]*\/facility-profile\.json(\?|$)/.test(rest)) return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: SAMPLE_PROFILE });
      return route.continue();
    }
    if (u.startsWith(SB + '/')) return sbDefault(cfg.rpc, cfg.rpcEmpty, cfg.selfRole)(route);
    ext.push(u.slice(0, 120));
    if (DEBUG) console.log('  止めた: ' + u.slice(0, 120));
    return route.abort();
  });
  if (fx) {
    /* 画面ごとの答え（cfg.respond）があれば、材料の答えより先に聞く（undefined なら材料の答え） */
    const answer = (body) => { const v = cfg.respond ? cfg.respond(body) : undefined; return v === undefined ? fx.respond(body) : v; };
    if (fx.match && fx.respond) await context.route(fx.match, (route) => {
      let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文なし */ }
      if (DEBUG) { const a = answer(body); console.log('  GAS ' + (body.action || '?') + ' ' + (body.key || (body.keys || []).join(',') || '').slice(0, 80) + ' → ' + JSON.stringify(a).slice(0, 120)); }
      route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(answer(body)) });
    });
    for (const rt of (fx.routes || [])) if (rt && rt.match && rt.handle) await context.route(rt.match, rt.handle);
  }
  /* 画面ごとに足す横取り（材料の横取りより後に足す＝こちらが先に効く） */
  for (const rt of (cfg.routes || [])) if (rt && rt.match && rt.handle) await context.route(rt.match, rt.handle);
  await context.addInitScript((st) => { try { for (const k of Object.keys(st)) localStorage.setItem(k, st[k]); } catch (e) { /* 入れられない時は空の画面 */ } }, storage);
  await context.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = '.sur-fab,.sur-dlg,.sui-band,.su-apn,.su-apn-panel{display:none!important}*{caret-color:transparent!important}';
      document.head.appendChild(s);
    });
  });
  if (cfg.before) {
    const b0 = await context.newPage();
    await b0.clock.setFixedTime(FIXED_TIME);
    await b0.goto(srv.url + '/' + cfg.before, { waitUntil: 'load', timeout: 30000 }).catch(() => {});
    await b0.waitForTimeout(6000);
    await b0.close();
  }
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 120)));
  if (DEBUG) p.on('console', (c) => { if (c.type() === 'error' || c.type() === 'warning') console.log('  [' + c.type() + '] ' + c.text().slice(0, 160)); });
  p.on('dialog', (d) => d.dismiss().catch(() => {}));
  await p.clock.setFixedTime(FIXED_TIME);
  try {
    await p.goto(srv.url + '/' + file, { waitUntil: 'load', timeout: 30000 });
    await p.waitForTimeout(cfg.wait || 3000);
    if (cfg.prepare) { const pr = await p.evaluate(cfg.prepare, cfg.arg === undefined ? null : cfg.arg).catch((e) => console.log('  準備に失敗: ' + key + ' ' + String(e.message).split('\n')[0].slice(0, 160))); if (DEBUG) console.log('  準備の答え: ' + JSON.stringify(pr)); await p.waitForTimeout(cfg.after || 1500); }
    if (!cfg.prepare) await p.evaluate(() => { try { window.scrollTo(0, 0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) { /* 何もしない */ } });
    /* CSP で差し込んだ style が効かない画面もあるので、撮る直前に「不具合を報告」と初回の案内を画面から外す（撮影の中だけ） */
    await p.evaluate(() => { try { document.querySelectorAll('.sur-fab,.sur-dlg,.sui-band,.su-apn,.su-apn-panel').forEach((n) => n.remove()); } catch (e) { /* 何もしない */ } });
    await p.waitForTimeout(300);
    const png = await p.screenshot({ animations: 'disabled', caret: 'hide' });
    if (keepPng) { const pd = ensureDir(path.join(repoDir, 'check', 'out', 'help-png')); fs.writeFileSync(path.join(pd, key + '.png'), png); }   /* 元の大きさの絵は公開しない置き場（check/out）へ */
    const data = await shrink.evaluate(async ({ b64, ow, oh }) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.getElementById('c'); c.width = ow; c.height = oh;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, ow, oh);
      return c.toDataURL('image/webp', 0.82);
    }, { b64: png.toString('base64'), ow: cfg.mobile ? MW : OW, oh: cfg.mobile ? MH : OH });
    const buf = Buffer.from(data.split(',')[1], 'base64');
    fs.writeFileSync(path.join(outDir, key + '.webp'), buf);
    report.push(`${key}: ${Math.round(buf.length / 1024)}KB` + (errors.length ? ` / 画面のエラー ${errors.length}` : '') + (ext.length ? ` / 止めた外への通信 ${ext.length}` : ''));
  } catch (e) {
    report.push(`${key}: 撮れなかった（${String(e.message || e).split('\n')[0].slice(0, 100)}）`);
  }
  await context.close();
}
await browser.close();
await srv.close();
console.log(report.join('\n'));
