/* check/fixtures/equip-log.mjs — 設備・修繕の記録を、架空の設備・記録で開くための材料（2026-11-03 新設）
 *
 * snap.mjs の材料の形（URL・match・storage・routes・sheets・respond）。
 *   sheets … 「対応の記録」の「一覧を印刷（A4 横）」で組む点検・修繕の記録の紙（SUPrint の 'evlist'・2026-11-14 代表者の決定）を、架空の記録で撮る
 * 手元の確かめ（ブラウザで開いて押す）では storage を端末に入れ、routes で通信を横取りする:
 *   storage … 事務所PCとして開き、架空の事務所のアカウントでログインしている端末にする
 *   routes  … Supabase への通信を全部横取りし、ログインの確かめ・アプリの使える人・設備・修繕の記録の RPC（eq_*）に架空の応答を返す。
 *             保存（eq_save_*・取り消し・廃棄）は横取りの間だけメモリに覚え、版（rev）が違えば {conflict:true} を返す
 *   準備中  … 環境変数 EQ_FIXTURE_PREP=1 の時、または routesFor({prep:true}) で作った routes は、eq_* に PGRST202（関数が無い）を返す
 *
 * ★架空データだけ（CLAUDE.md §2-1）。業者・設備の名前は実在しない見本の語、電話は 000- で始まる架空の番号。入居者の氏名は持たない。
 * ★鍵・メールアドレスは架空（example.invalid）。本物の Supabase へは出ない（match に当たる要求は全部ここで答える）。
 */
export const URL = 'https://jhbernqawjrzqwrmqrih.supabase.co';
export const match = URL + '/rest/v1/rpc/eq_list';
const SB = URL;
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const FAKE_JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: '00000000-0000-4000-8000-0000000c4eck', email: 'check-office@example.invalid', role: 'authenticated', aal: 'aal1', exp: 4102444800 }) + '.check';
const FAKE_SESSION = JSON.stringify({
  access_token: FAKE_JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh',
  user: { id: '00000000-0000-4000-8000-0000000c4eck', email: 'check-office@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } },
});
export const storage = {
  su_device_role: 'office',
  'sb-jhbernqawjrzqwrmqrih-auth-token': FAKE_SESSION,
};
/* 点検・修繕の記録の紙（A4 横）。ページの中で動く。記録を読み終えるのを待ち、押した時と同じ道（evPrint_）で紙を組む（印刷のダイアログは開かない） */
export const sheets = [
  { key: 'evlist', arg: null, ready: '#e-print .ep-t',
    prepare: async () => {
      const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
      if (!(await wait(() => typeof evPrint_ === 'function' && window.SUPrint && typeof view !== 'undefined' && view === 'app' && typeof dbState !== 'undefined' && dbState === 'ok'))) return false;
      window.print = function () {};
      evPrint_();
      return !!(await wait(() => document.body.classList.contains('su-printing')));
    } },
  /* 年間の計画の紙（SUPrint の 'yplan'・2026-12-12 本人指示）。耐用年数を読み終えるのを待ち、押した時と同じ道（ypPrint_）で組む */
  { key: 'yplan', arg: null, ready: '#e-print .yp-pt',
    prepare: async () => {
      const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
      if (!(await wait(() => typeof ypPrint_ === 'function' && window.SUPrint && typeof view !== 'undefined' && view === 'app' && typeof dbState !== 'undefined' && dbState === 'ok'))) return false;
      if (keep.state === 'idle') loadKeep_();
      if (!(await wait(() => keep.state !== 'loading' && keep.state !== 'idle'))) return false;
      window.print = function () {};
      ypPrint_();
      return !!(await wait(() => document.body.classList.contains('su-printing')));
    } },
  /* 来年度の更新の予算案の紙（SUPrint の 'budget'・A4 縦・2026-12-15 本人指示）。耐用年数を読み終えるのを待ち、押した時と同じ道（bgPrint_）で組む */
  { key: 'budget', arg: null, ready: '#e-print .bg-pm',
    prepare: async () => {
      const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
      if (!(await wait(() => typeof bgPrint_ === 'function' && window.SUPrint && typeof view !== 'undefined' && view === 'app' && typeof dbState !== 'undefined' && dbState === 'ok'))) return false;
      if (keep.state === 'idle') loadKeep_();
      if (!(await wait(() => keep.state !== 'loading' && keep.state !== 'idle'))) return false;
      /* 多い場面（反証レビュー 2026-12-15）: この紙を組む時だけ、架空の空調24台（名前が長い・目安が来年度の中）と、
         安全の理由が長くなる直していない指摘と、名前の長い補助金の候補4件を足し、A4 1枚に収まるかを見る（ほかの紙は変えない） */
      for (let i = 1; i <= 24; i++) {
        const id = 'z-' + i;
        data.assets.push({ id, tenant_id: 'kakuu-tenant', kind: 'facility', place_key: 'room:10' + (1 + (i % 4)), category: 'aircon', name: '見本の長い名前の業務用エアコン 室外機つき 第' + i + '号',
          status: 'active', bought_on: '2013-' + String(1 + (i % 12)).padStart(2, '0') + '-01', price: 100000 + i * 1000, extra: {}, rev: 1 });
        if (i % 3 === 0) data.events.push({ id: 'zf-' + i, tenant_id: 'kakuu-tenant', asset_id: id, place_key: 'room:101', etype: 'inspection', handled_on: '2025-09-01', amount: 0,
          finding: true, finding_tags: ['legal', 'broken', 'fault'], finding_note: '', fix_due: '2025-10-01', fixed_on: null, cancelled_at: null, extra: {}, rev: 1 });
      }
      const subs = { items: [1, 2, 3, 4].map((k) => ({ name: '見本の省エネルギー設備の導入を支える架空の補助の制度 その' + k, deadline: '2026-0' + (k + 2) + '-28', categories: ['aircon', 'kitchen', 'water'] })) };
      const sec0 = window.SUFacility.section, known0 = window.SUFacility.sectionKnown;
      window.SUFacility.section = function (n) { return n === 'equipSubsidies' ? subs : sec0.apply(this, arguments); };
      window.SUFacility.sectionKnown = function (n) { return n === 'equipSubsidies' ? true : known0.apply(this, arguments); };
      window.print = function () {};
      bgPrint_();
      return !!(await wait(() => document.body.classList.contains('su-printing')));
    } },
];

const T = 'kakuu-tenant';
/* 架空の一覧（eq_list の答え）。見本の間取り（facility-profile.sample.json の 101〜104・201〜204）に合わせる */
export function seed() {
  return {
    ok: true,
    assets: [
      { id: 'a-1', tenant_id: T, kind: 'facility', place_key: 'room:101', place_name: '101', category: 'aircon', name: '見本エアコン', maker: '見本電機', model: 'MH-100', serial: 'S-0001',
        bought_on: '2025-06-01', price: 88000, vendor_id: 'v-1', warranty_until: '2027-05-31', cycle_months: 6, next_due: null, status: 'active', note: '', extra: {}, rev: 1 },
      { id: 'a-2', tenant_id: T, kind: 'facility', place_key: 'room:201', place_name: '201', category: 'furniture', name: '見本ベッド', status: 'active', cycle_months: null, extra: {}, rev: 1 },
      { id: 'a-3', tenant_id: T, kind: 'visit', place_key: 'place:p-1', place_name: '見本の車', category: 'vehicle', name: '見本の軽自動車', status: 'active', cycle_months: 12, bought_on: '2025-01-15', extra: {}, rev: 1 },
      /* 年間の計画の紙の材料（2026-12-12）: 2025年度の中に点検の予定（2月・3月）と更新の目安（購入日＋空調の13年＝2026-03-01）が来る架空の設備 */
      { id: 'a-4', tenant_id: T, kind: 'facility', place_key: 'room:202', place_name: '202', category: 'aircon', name: '見本の古いエアコン', status: 'active', cycle_months: 1, next_due: '2026-02-20', bought_on: '2013-03-01', price: 120000, extra: {}, rev: 1 },
    ],
    events: [
      { id: 'e-1', tenant_id: T, asset_id: 'a-1', place_key: 'room:101', etype: 'cleaning', found_on: null, requested_on: '2025-11-20', handled_on: '2025-12-01', done_on: '2025-12-01',
        amount: 5500, vendor_id: 'v-1', staff_name: '', body: '見本のフィルター清掃', next_due: null, cancelled_at: null, extra: {}, rev: 1, created_at: '2025-12-01T10:00:00+09:00' },
      { id: 'e-2', tenant_id: T, asset_id: 'a-3', place_key: 'place:p-1', etype: 'inspection', handled_on: '2025-10-10', amount: 22000, vendor_id: 'v-2', body: '見本の法定点検', next_due: '2026-10-10', finding: true, finding_tags: ['repair'], finding_note: '見本の指摘', fix_due: '2025-12-10', fixed_on: null, cancelled_at: null, extra: {}, rev: 1, created_at: '2025-10-10T10:00:00+09:00' },
      /* 紙（点検・修繕の記録）の材料として足した架空の記録（2026-11-14）。同じ設備の2件目・場所だけの記録・取り消した記録（紙には載せない）・増やした項目の値 */
      { id: 'e-3', tenant_id: T, asset_id: 'a-1', place_key: 'room:101', etype: 'repair', found_on: '2025-08-02', requested_on: '2025-08-03', handled_on: '2025-08-05', done_on: '2025-08-05',
        amount: 16500, vendor_id: 'v-1', body: '見本の修理（冷えない）\n見本の部品を交換した', next_due: null, cancelled_at: null, extra: { 'f-1': 'MT-0001' }, rev: 1, created_at: '2025-08-05T10:00:00+09:00' },
      { id: 'e-4', tenant_id: T, asset_id: 'a-2', place_key: 'room:201', etype: 'repair', found_on: '2025-09-12', handled_on: '2025-09-15', amount: 0, vendor_id: null, body: '見本の手すりのゆるみを締めた', next_due: null, cancelled_at: null, extra: {}, rev: 1, created_at: '2025-09-15T10:00:00+09:00' },
      { id: 'e-5', tenant_id: T, asset_id: null, place_key: 'room:102', etype: 'cleaning', handled_on: '2025-11-05', amount: 3300, vendor_id: 'v-1', body: '見本の換気扇の清掃', next_due: null, cancelled_at: null, extra: {}, rev: 1, created_at: '2025-11-05T10:00:00+09:00' },
      { id: 'e-6', tenant_id: T, asset_id: 'a-1', place_key: 'room:101', etype: 'inspection', handled_on: '2025-07-01', amount: 2200, vendor_id: 'v-1', body: '見本の取り消した点検', next_due: null, cancelled_at: '2025-07-02T10:00:00+09:00', extra: {}, rev: 1, created_at: '2025-07-01T10:00:00+09:00' },
      /* 更新を考える（2026-12-14 本人指示）の材料: 見本エアコンは直近3年の修理・交換の合計 46,500円が購入金額 88,000円の50%を超える。
         見本の軽自動車（購入金額なし）は同じ指摘「要修理」が3回（e-2 と合わせて） */
      { id: 'e-7', tenant_id: T, asset_id: 'a-1', place_key: 'room:101', etype: 'replace', handled_on: '2024-05-10', amount: 30000, vendor_id: 'v-1', body: '見本の部品の交換', next_due: null, cancelled_at: null, extra: {}, rev: 1, created_at: '2024-05-10T10:00:00+09:00' },
      { id: 'e-8', tenant_id: T, asset_id: 'a-3', place_key: 'place:p-1', etype: 'inspection', handled_on: '2024-10-10', amount: 22000, vendor_id: 'v-2', body: '見本の法定点検', next_due: null, finding: true, finding_tags: ['repair'], finding_note: '', fix_due: null, fixed_on: '2024-11-01', cancelled_at: null, extra: {}, rev: 1, created_at: '2024-10-10T10:00:00+09:00' },
      { id: 'e-9', tenant_id: T, asset_id: 'a-3', place_key: 'place:p-1', etype: 'inspection', handled_on: '2023-10-10', amount: 22000, vendor_id: 'v-2', body: '見本の法定点検', next_due: null, finding: true, finding_tags: ['repair', 'wear'], finding_note: '', fix_due: null, fixed_on: '2023-11-01', cancelled_at: null, extra: {}, rev: 1, created_at: '2023-10-10T10:00:00+09:00' },
    ],
    vendors: [
      { id: 'v-1', tenant_id: T, name: '見本設備サービス', field: '空調', phone: '000-0000-0001', contact: '見本 担当', note: '', disabled: false, rev: 1 },
      { id: 'v-2', tenant_id: T, name: '見本自動車', field: '車両', phone: '000-0000-0002', contact: '', note: '', disabled: false, rev: 1 },
    ],
    places: [{ id: 'p-1', tenant_id: T, kind: 'visit', name: '見本の車', sort: 10, rev: 1 }],
    /* 設定（2026-12-12）: 耐用年数は架空の根拠つき。車両は2年にして年間の計画の「更新が近い設備」に出す（年数は見本・実在の資料ではない） */
    settings: { file_keep_years: 5, rev: 3, life_years: { aircon: { years: 13, basis: '見本の資料 第1版 10ページ' }, vehicle: { years: 2, basis: '見本の手引き（架空）' } } },
    fields: [{ id: 'f-1', tenant_id: T, target: 'event', name: '見積番号', ftype: 'text', options: null, sort: 10, disabled: false, rev: 1 }],
    /* 添付の台帳（2026-12-06・写真・PDF の見本）。中身は下の FILE_BYTES の見本の絵と見本の PDF */
    files: [
      { id: 'fl-1', tenant_id: T, event_id: 'e-3', name: '見本の故障箇所.jpg', mime: 'image/jpeg', size: 812345, object_key: T + '/e-3/fl-1.jpg', rev: 1, created_at: '2025-08-05T10:00:00+09:00' },
      { id: 'fl-2', tenant_id: T, event_id: 'e-3', name: '見本の交換後.png', mime: 'image/png', size: 456789, object_key: T + '/e-3/fl-2.png', rev: 1, created_at: '2025-08-05T10:01:00+09:00' },
      { id: 'fl-3', tenant_id: T, event_id: 'e-3', name: '見本の領収書.pdf', mime: 'application/pdf', size: 123456, object_key: T + '/e-3/fl-3.pdf', rev: 1, created_at: '2025-08-05T10:02:00+09:00' },
      { id: 'fl-4', tenant_id: T, event_id: 'e-2', name: '見本の点検票.pdf', mime: 'application/pdf', size: 98765, object_key: T + '/e-2/fl-4.pdf', rev: 1, created_at: '2025-10-10T10:00:00+09:00' },
    ],
  };
}
/* 見本の絵（160×120 の単色の PNG・架空）。置き場（Storage）の読み出しの答えに使う */
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAKAAAAB4CAIAAAD6wG44AAABA0lEQVR42u3RIREAIBAAwU9HHDQh0Giq4ZBEoAXi2ZlLcBtrHyUuLAAswAIswAIswAIMWIAFWIAFWIAFGLAAC7AAC7AAC7AAAxZgARZgARZgAQb8rFLnPwEGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYMCAAQMGDBgwYAEWYAEWYMBKBDx6U+IAAxZgARZgARZgAQYswAIswAIswAIMWIAFWIAFWIAFWIA/6AKqEweWB6JY5wAAAABJRU5ErkJggg==';

const LIST = { eq_save_asset: 'assets', eq_save_event: 'events', eq_save_vendor: 'vendors', eq_save_place: 'places', eq_save_field: 'fields' };
/* 施設情報（facility-profile.json）は公開リポジトリに無い。撮影の道具（lib.mjs の startServer）と同じく、無い時は見本を返す。
   手元の簡易サーバーで開いた時に 404（コンソールのエラー）が出ないようにし、図面も見本の間取りで描かれるようにする */
const SAMPLE_PROFILE = new globalThis.URL('../../facility-profile.sample.json', import.meta.url);
const PROFILE_ROUTE = {
  match: '**/facility-profile.json',
  async handle(route) {
    const fs = await import('node:fs');
    return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: fs.readFileSync(SAMPLE_PROFILE, 'utf8') });
  },
};
/* routes を作る（prep: 真なら eq_* は全部「関数が無い」＝準備中） */
export function routesFor(opt = {}) {
  const prep = !!opt.prep;
  const db = seed();
  let n = 0;
  const now = () => new Date().toISOString();
  function save(list, p) {
    const row = p.p_row || {};
    const arr = db[list];
    const cur = row.id != null ? arr.find((x) => x.id === row.id) : null;
    if (cur && cur.rev !== p.p_rev) return { ok: false, conflict: true, row: cur };
    const next = Object.assign({}, cur || { tenant_id: T, created_at: now() }, row, { id: row.id != null ? row.id : list + '-new-' + (++n), rev: (cur ? cur.rev : 0) + 1, updated_at: now() });
    if (cur) arr[arr.indexOf(cur)] = next; else arr.push(next);
    return { ok: true, row: next };
  }
  function state(list, p, patch) {
    const arr = db[list];
    const cur = arr.find((x) => x.id === p.p_id);
    if (!cur) return { ok: false, error: 'notfound' };
    if (cur.rev !== p.p_rev) return { ok: false, conflict: true, row: cur };
    const next = Object.assign({}, cur, patch, { rev: cur.rev + 1, updated_at: now() });
    arr[arr.indexOf(cur)] = next;
    return { ok: true, row: next };
  }
  return [{
    match: SB + '/**',
    handle(route) {
      const req = route.request();
      const u = req.url();
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (v, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
      const missing = () => json({ code: 'PGRST202', message: 'check fixture: not served', details: null, hint: null }, 404);
      if (/\/rest\/v1\/rpc\/my_account/.test(u)) return json({ role: 'office', mfa: false });
      if (/\/rest\/v1\/allowed_accounts/.test(u)) return json({ role: 'office', label: '' });
      if (/\/rest\/v1\/rpc\/app_access_mine/.test(u)) return json({ ok: true, role: 'office', rules: null, mine: null, updatedAt: null });
      if (/\/rest\/v1\/eq_files/.test(u)) {
        if (prep || process.env.EQ_FIXTURE_PREP === '1') return json({ code: '42P01', message: 'check fixture: no table' }, 404);
        const q = new globalThis.URL(u).searchParams, eqv = /^eq\.(.+)$/.exec(q.get('event_id') || ''), inv = /^in\.\((.*)\)$/.exec(q.get('event_id') || '');
        const ids = inv ? inv[1].split(',').map((x) => x.replace(/^"|"$/g, '')) : null;
        return json(db.files.filter((f) => (eqv ? f.event_id === eqv[1] : ids ? ids.includes(f.event_id) : true)));
      }
      /* 置き場（Storage の eq-files）: 置く・読む・消す・見るためのリンク（中身はメモリだけ・見本の絵） */
      const so = /\/storage\/v1\/object\/(sign\/|authenticated\/)?eq-files\/(.+)$/.exec(u.split('?')[0]);
      if (so) {
        const key = decodeURIComponent(so[2]);
        if (so[1] === 'sign/') return json({ signedURL: '/object/sign/eq-files/' + key + '?token=check' });
        if (req.method() === 'POST' || req.method() === 'PUT') return json({ Key: 'eq-files/' + key });
        if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'image/png', headers: cors, body: Buffer.from(PNG_B64, 'base64') });
      }
      if (/\/storage\/v1\/object\/eq-files$/.test(u.split('?')[0]) && req.method() === 'DELETE') return json([]);
      const m = /\/rest\/v1\/rpc\/(eq_[a-z_]+)/.exec(u);
      if (!m) return missing();
      if (prep || process.env.EQ_FIXTURE_PREP === '1') return missing();
      let p = {};
      try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
      const name = m[1];
      if (name === 'eq_list') return json(Object.assign({}, db, { ok: true }));
      if (LIST[name]) return json(save(LIST[name], p));
      if (name === 'eq_register_file') { const id = 'fl-new-' + (++n); const ext = p.p_mime === 'application/pdf' ? 'pdf' : p.p_mime === 'image/png' ? 'png' : 'jpg'; const row = { id, tenant_id: T, event_id: p.p_event_id, name: p.p_name, mime: p.p_mime, size: p.p_size, object_key: T + '/' + p.p_event_id + '/' + id + '.' + ext, rev: 1, created_at: now() }; db.files.push(row); return json({ ok: true, row }); }
      if (name === 'eq_remove_file') { db.files = db.files.filter((f) => f.id !== p.p_file_id); return json({ ok: true }); }
      if (name === 'eq_cancel_event') return json(state('events', p, { cancelled_at: now(), cancelled_by: '00000000-0000-4000-8000-0000000c4eck' }));
      if (name === 'eq_retire_asset') return json(state('assets', p, { status: 'retired' }));
      /* 設定（0190・0197）: 保管年数と耐用年数（架空の根拠）。耐用年数の保存は版が合えば置き換える */
      if (name === 'eq_settings_get') return json({ ok: true, file_keep_years: db.settings.file_keep_years, rev: db.settings.rev, admin: false, life_years: db.settings.life_years });
      if (name === 'eq_life_put') {
        if (p.p_rev !== db.settings.rev) return json({ ok: false, conflict: true, life_years: db.settings.life_years, file_keep_years: db.settings.file_keep_years, rev: db.settings.rev });
        db.settings = Object.assign({}, db.settings, { life_years: p.p_life || {}, rev: db.settings.rev + 1 });
        return json({ ok: true, life_years: db.settings.life_years, file_keep_years: db.settings.file_keep_years, rev: db.settings.rev });
      }
      return missing();
    },
  }, PROFILE_ROUTE];
}
export const routes = routesFor();

/* snap.mjs の形に合わせた応答（match に当たる要求＝eq_list に架空の一覧を返す） */
export function respond() { return seed(); }
