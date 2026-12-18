/* check/fixtures/accident-report.mjs — 事故報告書を、架空の入居者・架空の報告で開くための材料（2026-11-28 新設）
 *
 * snap.mjs の材料の形（URL・match・storage・routes・sheets・respond）。
 *   sheets … 事故報告書の紙（SUPrint の 'accident'・A4 縦）を、普通の文量（2ページ）と長い文量（2ページ＋別紙）の2通りで撮る。
 *            月ごとの集計の紙（SUPrint の 'accstats'・A4 縦・2026年3月）も撮る（2026-12-06）
 *            期間のまとめの紙（同じ 'accstats'・2026年1〜3月と前の期間）も撮る（2026-12-09）
 * 手元の確かめ（ブラウザで開いて押す）でも同じ routes で通信を横取りする:
 *   storage … 事務所PCとして開き、架空の事務所のアカウントでログインしている端末にする
 *   routes  … 切り替えスイッチ（su-backend.json）は master_live だけ入（入居者マスタは新しい保存先から読む道）。
 *             Supabase への通信を全部横取りし、ログインの確かめ・アプリの使える人・入居者マスタの読み取り（res_mode_get・res_roster・res_get）・
 *             事故報告書の RPC（acc_list・acc_save・acc_cancel）に架空の応答を返す。
 *             acc_save は共通 DB の契約どおりに断る（知らない鍵 badkey・版違い conflict・入居者の変更 resident_change・取り消し済み cancelled・
 *             無い notfound・新規で入居者が空 noresident・data が object でない／長すぎる badshape・元の報告が無い noprev）。保存は横取りの間だけメモリに覚える
 *
 * ★架空データだけ（CLAUDE.md §2-1）。氏名は記号的な架空の名前、病院・電話は実在しない見本の語と 000- の番号。施設情報は見本（facility-profile.sample.json）。
 * ★鍵・メールアドレスは架空（example.invalid）。本物の Supabase へは出ない（match に当たる要求は全部ここで答える）。
 */
export const URL = 'https://jhbernqawjrzqwrmqrih.supabase.co';
export const match = URL + '/rest/v1/rpc/acc_list';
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

/* 架空の入居者（入居者マスタの getResident と同じ平らな形） */
export const RESIDENTS = [
  { id: 'K001', name: '架空 花子', kana: 'かくう はなこ', room: '101', gender: '女', careLevel: '要介護４', active: true, birthDate: '1938-07-20',
    admissionDate: '2023-04-01', insurer: '見本市', dementia: 'IIIa' },
  { id: 'K002', name: '見本 太郎', kana: 'みほん たろう', room: '102', gender: '男', careLevel: '要支援2', active: true, birthDate: '1941-02-13',
    admissionDate: '2024/10/15', insurer: '', dementia: '自立' },
  { id: 'K003', name: '架空 長い名前の見本さん', kana: 'かくう ながい', room: '201', gender: '女', careLevel: '事業対象者', active: true, birthDate: '',
    admissionDate: '', insurer: '見本町', dementia: '' },
];

const T = 'kakuu-tenant';
const LONG = (n, s) => Array.from({ length: n }, (_, i) => s + '（' + (i + 1) + '）').join('\n');
/* 架空の報告（acc_list の行の形） */
export function seed() {
  return [
    { id: 'a0000000-0000-4000-8000-000000000001', tenant_id: T, resident_id: 'K001', resident_name: '架空 花子', occurred_on: '2026-02-12', report_kind: 'first', report_no: null,
      submit_date: '2026-02-16', prev_id: null, rev: 1, created_at: '2026-02-16T10:00:00+09:00', updated_at: '2026-02-16T10:00:00+09:00', cancelled_at: null,
      data: { severity: ['admit'], offices: ['施設'], serviceKinds: ['in'], gender: 'f', careLevel: '要介護4', dementia: 'IIIa', addressKind: 'office',
        corpName: '見本福祉会', officeAddress: '見本県見本市見本町1-2-3', insurer: '見本市', name: '架空 花子', age: '87', serviceStart: '2023-04-01',
        occurDate: '2026-02-12', occurHour: '6', occurMin: '30', place: ['room1'], kind: ['fall'], consult: ['ambulance'],
        hospName: '見本総合病院', hospTel: '000-000-0000', diagName: '右大腿骨頸部骨折', diag: ['fracture'], familyRel: ['child'], familyDate: '2026-02-12',
        detail: '見本の文。朝の巡回の時に居室のベッドの横で座り込んでいるのを見つけた。\n右の脚の付け根の痛みを訴えた。',
        response: '見本の文。看護職員が状態を確かめ、救急車を呼んだ。', status: '見本の文。入院して手術の予定。', cause: '見本の文。', prevention: '見本の文。',
        officeNames: ['有料老人ホーム 見本ホーム', '訪問介護 見本ヘルパー', 'デイサービス 見本の里'] } },
    { id: 'a0000000-0000-4000-8000-000000000002', tenant_id: T, resident_id: 'K002', resident_name: '見本 太郎', occurred_on: '2026-03-02', report_kind: 'final', report_no: null,
      submit_date: '2026-03-20', prev_id: null, rev: 1, created_at: '2026-03-20T10:00:00+09:00', updated_at: '2026-03-20T10:00:00+09:00', cancelled_at: null,
      /* 括弧の中の欄に 6〜30 字の中身（長い時は縮め、最小でも入らなければ別紙）・事業所の正式名は全角30字×3（2行に折る・別紙） */
      data: { severity: ['outpatient', 'admit', 'death', 'other'], severityOther: '見本のその他の程度の長い説明文で三十字ほどの中身です', deathDate: '2026-03-05',
        offices: ['施設', '通所'], serviceKinds: ['in', 'day'], gender: 'm', careLevel: '要支援2',
        officeNames: ['見本の長い正式名の有料老人ホーム見本ホーム見本の第一号館です', '見本の長い正式名の訪問介護事業所見本ヘルパー見本の本店でした', '見本の長い正式名のデイサービスセンター見本の里見本の本館です'],
        addressKind: 'other', addressOther: '見本県見本市見本町九丁目九番九号見本の家', name: '見本 太郎', age: '85', occurDate: '2026-03-02', occurHour: '14', occurMin: '5',
        place: ['dining', 'other'], placeOther: '見本の中庭の小さな池の横の通路', kind: ['med', 'other'], kindOther: '見本の種別の説明', consult: ['doctor', 'other'], consultOther: '見本の方法（電話で相談）',
        diag: ['bruise', 'fracture', 'other'], fracturePart: '右の大腿骨の付け根', diagOther: '見本の内容の説明で長めに書いた二十字程度', familyRel: ['spouse', 'other'], familyOther: '見本の遠い親戚の方',
        agencies: ['city', 'police', 'other'],
        agencyCity: '見本町の高齢者支援の担当課', agencyPolice: '見本警察署の生活安全課', agencyOther: '見本の地域包括支援センター',
        detail: LONG(40, '長い見本の文。発生時の様子をできるだけ具体的に書いた行'), cause: LONG(30, '長い見本の文。原因の分析の行'),
        prevention: LONG(80, '長い見本の文。再発防止策の行で、とても長く書いた場合'), note: '見本の文。',
        /* 再発防止策の実施の記録（2026-12-07・紙には出ない・集計の紙の「策の実施率」と一覧の画面の期限切れ・見直しの行の材料） */
        measures: [{ text: '見本の策。夜の巡回を1回増やす', owner: '見本 職員', due: '2026-03-10', doneOn: '2026-03-09', reviewedOn: '2026-04-09', review: '見本の結果。続ける' },
          { text: '見本の策。ベッドの高さを直す', owner: '見本 職員', due: '2026-03-25' },
          { text: '見本の策。靴を替える', due: '2026-03-31', doneOn: '2026-04-02' }] } },
  ];
}

/* 架空のヒヤリハット（2026-12-08・共通 DB 0187 の hy_out の形）。mine はログインしている架空のアカウントが書いた分。
   月ごとの集計の紙（2026年3月）の比と重なりの材料（食堂の12〜14時台に事故とヒヤリが重なる） */
function hyToday() { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); }
export function hySeed() {
  return [
    { id: 'h0000000-0000-4000-8000-000000000001', k: 'hy-fx1', d: '2026-03-04', h: 13, place: ['dining'], kind: ['fall'], what: '見本の文。立ち上がる時にふらついた', act: '見本の文。支えて座ってもらった', status: 'checked', rev: 2, mine: true, who: '見本の書き手' },
    { id: 'h0000000-0000-4000-8000-000000000002', k: 'hy-fx2', d: '2026-03-11', h: 14, place: ['dining'], kind: ['choke'], what: '見本の文。むせ込みそうになった', act: null, status: 'checked', rev: 2, mine: false, who: '見本の書き手二' },
    { id: 'h0000000-0000-4000-8000-000000000003', k: 'hy-fx3', d: '2026-03-20', h: 2, place: ['room1'], kind: ['fall'], what: '見本の文。夜にベッドから足を下ろしていた', act: null, status: 'checked', rev: 2, mine: false, who: '見本の書き手三' },
    { id: 'h0000000-0000-4000-8000-000000000004', k: 'hy-fx4', d: '2026-03-25', h: null, place: ['hall'], kind: ['fall'], what: '見本の文。廊下でつまずきそうになった', act: null, status: 'open', rev: 1, mine: false, who: '見本の書き手二' },
    /* 事務所の「確かめた分（この62日）」に出る1件（今日の日付・ほかの人が書いた・確かめ済み）。集計の材料の 2026年3月には入らない */
    { id: 'h0000000-0000-4000-8000-000000000005', k: 'hy-fx5', d: hyToday(), h: 9, place: ['bath'], kind: ['drop'], what: '見本の文。手から物が落ちそうになった', act: null, status: 'checked', rev: 2, mine: false, who: '見本の書き手三' },
  ];
}
const EDIT_KEYS = ['id', 'resident_id', 'resident_name', 'occurred_on', 'report_kind', 'report_no', 'submit_date', 'prev_id', 'data'];
/* 架空の提出の期限（出典の URL は架空の example.jp） */
export const DEADLINES = { firstDays: 5, firstNote: '見本の注記', finalDays: 30, sourceUrl: 'https://example.jp/accident', checkedOn: '2026-12-06' };
/* 様式の版（accidentReport.form・2026-12-13）も見本の施設情報に書かないので、架空の値を足す（市への報告の下書きの欄を撮るため） */
export const FORM = { version: '2020-04-01', versionNote: '見本の様式ファイルの更新日', sourceUrl: 'https://example.jp/accident-form', checkedOn: '2026-12-13' };
const SAMPLE_PROFILE = new globalThis.URL('../../facility-profile.sample.json', import.meta.url);
const PROFILE_ROUTE = {
  match: '**/facility-profile.json',
  async handle(route) {
    const fs = await import('node:fs');
    /* 提出の期限（accidentReport.deadlines・2026-12-06）は見本の施設情報に書かないので、ここで架空の値を足して返す（期限の欄と集計の紙を撮るため） */
    const prof = JSON.parse(fs.readFileSync(SAMPLE_PROFILE, 'utf8'));
    prof.accidentReport = Object.assign({}, prof.accidentReport, { deadlines: DEADLINES, form: FORM });
    return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(prof) });
  },
};
const FLAGS_ROUTE = { match: '**/su-backend.json*', handle: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: { master_live: true } }) }) };

/* routes を作る。opt.log に配列を渡すと、横取りした RPC の名前と本文を覚える（通しの試しで送った中身を確かめる） */
export function routesFor(opt = {}) {
  /* opt.extra: 試験ごとに足す架空の報告（2026-12-18・策の効き目の通し試験が使う・ほかの試験の材料は変えない） */
  const db = seed().concat(Array.isArray(opt.extra) ? opt.extra : []);
  const role = opt.role === 'field' ? 'field' : 'office';
  const hy = hySeed();
  const log = opt.log || null;
  let n = 0;
  const now = () => new Date().toISOString();
  const light = (r) => ({ id: r.id, resident_id: r.resident_id, resident_name: r.resident_name, occurred_on: r.occurred_on, report_kind: r.report_kind, report_no: r.report_no, submit_date: r.submit_date, updated_at: r.updated_at });
  const live = () => db.filter((r) => !r.cancelled_at);
  const order = (a, b) => (String(b.occurred_on || '') > String(a.occurred_on || '') ? 1 : String(b.occurred_on || '') < String(a.occurred_on || '') ? -1 : (String(b.updated_at) > String(a.updated_at) ? 1 : -1));
  const hospitals = () => {
    const out = [], seen = {};
    live().slice().sort((a, b) => (String(b.updated_at) > String(a.updated_at) ? 1 : -1)).forEach((r) => {
      const nm = String((r.data && r.data.hospName) || '').trim(); const tel = String((r.data && r.data.hospTel) || '');
      if (nm && !seen[nm + '|' + tel]) { seen[nm + '|' + tel] = 1; out.push({ name: nm, tel }); }
    });
    return out.slice(0, 100);
  };
  function list(p) {
    if (p.p_resident == null) return { ok: true, reports: live().sort(order).slice(0, 500).map(light), hospitals: hospitals() };
    return { ok: true, reports: live().filter((r) => r.resident_id === p.p_resident).sort(order), hospitals: hospitals() };
  }
  function save(p) {
    const row = p.p_row;
    if (!row || typeof row !== 'object' || Array.isArray(row)) return { ok: false, error: 'badshape' };
    if (Object.keys(row).some((k) => EDIT_KEYS.indexOf(k) < 0)) return { ok: false, error: 'badkey' };
    if (row.data !== undefined && (typeof row.data !== 'object' || row.data === null || Array.isArray(row.data) || JSON.stringify(row.data).length > 60000)) return { ok: false, error: 'badshape' };
    if (row.report_kind !== undefined && ['first', 'nth', 'final'].indexOf(row.report_kind) < 0) return { ok: false, error: 'badshape' };
    if (row.report_no != null && !(Number.isInteger(row.report_no) && row.report_no >= 2 && row.report_no <= 99)) return { ok: false, error: 'badshape' };
    if (row.prev_id && !db.some((r) => r.id === row.prev_id)) return { ok: false, error: 'noprev' };
    for (const k of ['occurred_on', 'submit_date']) if (row[k] === '') row[k] = null;
    if (!row.id) {
      if (p.p_rev != null) return { ok: false, error: 'badshape' };
      if (String(row.resident_id || '') === '') return { ok: false, error: 'noresident' };
      if (!/^[0-9A-Za-z_-]{1,32}$/.test(String(row.resident_id))) return { ok: false, error: 'badshape' };
      const next = Object.assign({ tenant_id: T, report_no: null, submit_date: null, prev_id: null, occurred_on: null, data: {}, cancelled_at: null }, row,
        { id: 'a0000000-0000-4000-8000-1' + String(++n).padStart(11, '0'), rev: 1, created_at: now(), updated_at: now() });
      db.push(next);
      return { ok: true, row: next };
    }
    const cur = db.find((x) => x.id === row.id);
    if (!cur) return { ok: false, error: 'notfound' };
    if (cur.cancelled_at) return { ok: false, error: 'cancelled' };
    if (row.resident_id !== undefined && row.resident_id !== cur.resident_id) return { ok: false, error: 'resident_change' };
    if (cur.rev !== p.p_rev) return { ok: false, conflict: true, row: cur };
    const next = Object.assign({}, cur, row, { rev: cur.rev + 1, updated_at: now() });
    db[db.indexOf(cur)] = next;
    return { ok: true, row: next };
  }
  function cancel(p) {
    const cur = db.find((x) => x.id === p.p_id);
    if (!cur) return { ok: false, error: 'notfound' };
    if (cur.cancelled_at) return { ok: false, error: 'cancelled' };
    if (cur.rev !== p.p_rev) return { ok: false, conflict: true, row: cur };
    const next = Object.assign({}, cur, { cancelled_at: now(), cancelled_by: '00000000-0000-4000-8000-0000000c4eck', rev: cur.rev + 1, updated_at: now() });
    db[db.indexOf(cur)] = next;
    return { ok: true, row: next };
  }
  /* ヒヤリの偽の受け口（0187 と同じ決まり: 現場には自分の分だけ・事務所は p_all の時だけ全員・取り消しは行を残して印・確かめは事務所だけ） */
  const hyOut = (r) => { const o = { id: r.id, k: r.k, d: r.d, h: r.h, place: r.place, kind: r.kind, what: r.what, act: r.act, status: r.status, rev: r.rev, at: '2026-03-01T00:00:00Z', mine: r.mine };
    if (role !== 'field') { o.who = r.who; o.checked_who = r.status === 'checked' ? '見本の事務' : null; } return o; };
  function hyCall(name, p) {
    if (name === 'hy_add') {
      const x = p.p || {};
      const dup = hy.find((r) => r.k === x.k); if (dup) return dup.mine ? { ok: true, row: hyOut(dup) } : { ok: false, error: 'dup' };
      const r = { id: 'h0000000-0000-4000-8000-1' + String(++n).padStart(11, '0'), k: x.k, d: x.d, h: x.h == null ? null : x.h, place: x.place, kind: x.kind, what: x.what, act: x.act || null, status: 'open', rev: 1, mine: true, who: '見本の書き手' };
      hy.push(r); return { ok: true, row: hyOut(r) };
    }
    if (name === 'hy_list') {
      const all = role !== 'field' && p.p_all === true;
      return { ok: true, v: 1, can_check: role !== 'field', all, rows: hy.filter((r) => !r.cancelled && (all || r.mine)).sort((a, b) => (a.d < b.d ? 1 : -1)).map(hyOut) };
    }
    const cur = hy.find((r) => r.id === p.p_id);
    if (name === 'hy_check') {
      if (role === 'field') return { __err: { code: '42501', message: 'permission denied' } };
      if (!cur || cur.cancelled) return { ok: false, error: 'notfound' };
      if (cur.rev !== p.p_rev) return { ok: false, conflict: true, row: hyOut(cur) };
      cur.status = 'checked'; cur.rev++; return { ok: true, row: hyOut(cur) };
    }
    if (name === 'hy_cancel') {
      if (!cur || cur.cancelled) return { ok: false, error: 'notfound' };
      if (role === 'field' && !cur.mine) return { __err: { code: '42501', message: 'permission denied' } };
      if (role === 'field' && cur.status === 'checked') return { ok: false, error: 'checked' };
      if (cur.rev !== p.p_rev) return { ok: false, conflict: true, row: hyOut(cur) };
      cur.cancelled = true; cur.rev++; return { ok: true };
    }
    return null;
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
      if (/\/rest\/v1\/rpc\/my_account/.test(u)) return json({ role, mfa: false });
      if (/\/rest\/v1\/allowed_accounts/.test(u)) return json({ role, label: '' });
      if (/\/rest\/v1\/rpc\/app_access_mine/.test(u)) return json({ ok: true, role, rules: opt.rules || null, mine: null, updatedAt: null });
      /* 現場のアカウントは 0231（2026-12-18）から事故報告書の表も関数も読める。opt.fieldAccDenied の時だけ前の守り（0141）の形で断る（届いたら試験で数える） */
      if (role === 'field' && opt.fieldAccDenied && (/\/rest\/v1\/acc_reports\b/.test(u) || /\/rest\/v1\/rpc\/acc_/.test(u))) { if (log) log.push({ name: 'DENIED', body: u }); return json({ code: '42501', message: 'permission denied' }, 403); }
      /* 期限の見張りと月ごとの集計の読み取り（表 acc_reports を直接・data は決まった鍵だけ（2026-12-07 に measures・2026-12-16 に sentOn を足した）・取り消した行も cancelled_at つき・offset と limit で頁に分ける） */
      if (/\/rest\/v1\/acc_reports\b/.test(u) && req.method() === 'GET') {
        if (log) log.push({ name: 'acc_reports', body: u.slice(u.indexOf('?')) });
        const q = new globalThis.URL(u).searchParams, off = Number(q.get('offset')) || 0, lim = q.get('limit') == null ? Infinity : Number(q.get('limit'));
        const rows = db.slice().sort((a, b) => (a.occurred_on == null ? (b.occurred_on == null ? String(a.id).localeCompare(String(b.id)) : 1) : b.occurred_on == null ? -1
          : (String(b.occurred_on).localeCompare(String(a.occurred_on)) || String(a.id).localeCompare(String(b.id)))))
          .map((r) => ({ id: r.id, resident_id: r.resident_id, resident_name: r.resident_name, occurred_on: r.occurred_on, report_kind: r.report_kind, report_no: r.report_no, submit_date: r.submit_date,
            prev_id: r.prev_id, updated_at: r.updated_at, cancelled_at: r.cancelled_at || null, kind: (r.data && r.data.kind) || null, place: (r.data && r.data.place) || null,
            careLevel: (r.data && r.data.careLevel) || null, occurHour: (r.data && r.data.occurHour) || null, sent: r.data && 'sent' in r.data ? r.data.sent : null,
            measures: (r.data && r.data.measures) || null,
            sentOn: (r.data && r.data.sentOn) || null,   /* 市へ出した日（2026-12-16・本物の select と同じ鍵） */
            /* 市への報告が要るかを決める4つ（2026-12-13・本物の select と同じ鍵） */
            severity: (r.data && r.data.severity) || null, consult: (r.data && r.data.consult) || null, diag: (r.data && r.data.diag) || null, deathDate: (r.data && r.data.deathDate) || null }));
        return json(rows.slice(off, off + lim));
      }
      const m = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(u);
      if (!m) return missing();
      let p = {};
      try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
      const name = m[1];
      if (log) log.push({ name, body: p });
      if (name === 'res_mode_get') return json({ mode: 'live', stateRev: 1, srev: 0 });
      if (name === 'res_roster') return json({ ok: true, rows: RESIDENTS.map((r) => ({ id: r.id, name: r.name, kana: r.kana, room: r.room, gender: r.gender, careLevel: r.careLevel, active: r.active })) });
      if (name === 'res_get') return json({ ok: true, rows: RESIDENTS.filter((r) => (p.p_ids || []).indexOf(r.id) >= 0) });
      if (/^hy_/.test(name)) { const r = hyCall(name, p); if (r && r.__err) return json(r.__err, 403); if (r) return json(r); return missing(); }
      if (name === 'acc_list') return json(list(p));
      if (name === 'acc_save') return json(save(p));
      if (name === 'acc_cancel') return json(cancel(p));
      return missing();
    },
  }, PROFILE_ROUTE, FLAGS_ROUTE];
}
export const routes = routesFor();

/* 紙（A4 縦）。ページの中で動く。報告を開き、押した時と同じ道（print_）で紙を組む（印刷のダイアログは開かない） */
function sheetPrep(arg) {
  return (async (a) => {
    const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
    if (!(await wait(() => typeof pickResident_ === 'function' && window.SUPrint && typeof view !== 'undefined' && view === 'app' && typeof dbState !== 'undefined' && dbState === 'ok'))) return false;
    window.print = function () {};
    pickResident_(a.rid, a.aid);
    if (!(await wait(() => typeof draft !== 'undefined' && draft && String(draft.id) === a.aid && !loading))) return false;
    print_();
    return !!(await wait(() => document.body.classList.contains('su-printing')));
  })(arg);
}
/* 月ごとの集計の紙（A4 縦・SUPrint の 'accstats'）。集計の画面を開き、2026年3月を選んで押した時と同じ道（statsPrint_）で組む */
function statsPrep(arg) {
  return (async (a) => {
    const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
    if (!(await wait(() => typeof showStats_ === 'function' && window.SUPrint && view === 'app' && chainState === 'ok'))) return false;
    window.print = function () {};
    showStats_(); statsYm = a.ym; paintStats_();
    statsPrint_();
    return !!(await wait(() => document.body.classList.contains('su-printing')));
  })(arg);
}
/* 期間のまとめの紙（A4 縦・SUPrint の 'accstats'・2026-12-09）。集計の画面で「期間を選ぶ」にし、2026年1〜3月を選んで押した時と同じ道で組む。
   前の期間（2025年10〜12月）はヒヤリを読んでいない月なので、ヒヤリの欄は「—」になる */
function periodPrep(arg) {
  return (async (a) => {
    const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
    if (!(await wait(() => typeof showStats_ === 'function' && window.SUPrint && view === 'app' && chainState === 'ok' && window.AccHy && window.AccHy.officeData().state !== 'loading'))) return false;
    window.print = function () {};
    showStats_(); setStatsMode_('period'); perFrom = a.from; perTo = a.to; paintStats_();
    statsPrint_();
    return !!(await wait(() => document.body.classList.contains('su-printing')));
  })(arg);
}
export const sheets = [
  { key: 'report', arg: { rid: 'K001', aid: 'a0000000-0000-4000-8000-000000000001' }, ready: '#a-print .ar-page', prepare: sheetPrep },
  { key: 'long', arg: { rid: 'K002', aid: 'a0000000-0000-4000-8000-000000000002' }, ready: '#a-print .ar-sheet2', prepare: sheetPrep },
  { key: 'stats', arg: { ym: '2026-03' }, ready: '#a-stats-print .as-root', prepare: statsPrep },
  { key: 'period', arg: { from: '2026-01', to: '2026-03' }, ready: '#a-stats-print .ap-root', prepare: periodPrep },
];

/* snap.mjs の形に合わせた応答（match に当たる要求＝acc_list に一覧を返す。routes の方が先に答えるので、通常は使われない） */
export function respond() { return { ok: true, reports: seed().map((r) => ({ id: r.id, resident_id: r.resident_id, resident_name: r.resident_name, occurred_on: r.occurred_on, report_kind: r.report_kind, report_no: r.report_no, submit_date: r.submit_date, updated_at: r.updated_at })), hospitals: [] }; }
