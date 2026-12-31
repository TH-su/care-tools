/* check/fixtures/annual-plan.mjs — 「委員会・研修・訓練」を、架空の職員・架空の記録で開くための材料（2026-12-26 新設）
 *
 * snap.mjs の材料の形（URL・match・storage・routes・sheets・respond）。時計は snap.mjs の固定の時刻（2026-01-14＝2025年度）に合わせて材料を置く。
 *   sheets … 年度の一覧（A4 横）・研修の回の記録（A4 縦）・研修の受講の一覧（A4 横）・年度の実施状況の一覧（A4 縦）の4枚
 *   routes … Supabase への通信を全部横取りし、ログインの確かめ・アプリの使える人・この画面の口（anp_list・anp_put・anp_staff・anp_file_add・anp_file_remove・anp_badge）・
 *            委員会の会議の口（cmt_meet_list・cmt_meet_put）・事故報告書の表の読み取り・添付の置き場に、共通 DB の契約どおりの架空の応答を返す。
 *            保存は横取りの間だけメモリに覚える。opt.log に配列を渡すと、口の名前と送った中身を覚える（氏名を送っていないことの確かめに使う）
 *
 * ★架空データだけ（CLAUDE.md §2-1）。氏名は記号的な架空の名前。施設情報は見本（facility-profile.sample.json）。
 * ★鍵・メールアドレスは架空（example.invalid）。本物の Supabase へは出ない。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const URL = 'https://jhbernqawjrzqwrmqrih.supabase.co';
export const match = URL + '/rest/v1/rpc/anp_list';
const SB = URL;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE_PROFILE = path.join(HERE, '..', '..', 'facility-profile.sample.json');
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const FAKE_JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: '00000000-0000-4000-8000-0000000c4eck', email: 'check-office@example.invalid', role: 'authenticated', aal: 'aal1', exp: 4102444800 }) + '.check';
const FAKE_SESSION = JSON.stringify({
  access_token: FAKE_JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh',
  user: { id: '00000000-0000-4000-8000-0000000c4eck', email: 'check-office@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } },
});
export const storage = { su_device_role: 'office', 'sb-jhbernqawjrzqwrmqrih-auth-token': FAKE_SESSION };

/* 架空の職員（anp_staff の答えの形。資格と委員会は JSON の文字列のまま） */
export const staffRow = (id, name, kana, hire, sites, quals, cmts, extra) => Object.assign({ id, name, kana, hireDate: hire, retireDate: '', onLeave: false, employmentType: 'fulltime', jobTitle: '介護職員', position: '',
  siteFacility: sites.includes('f'), siteVisit: sites.includes('v'), siteDay: sites.includes('d'), siteCm: false, primarySite: 'facility',
  qualsJson: JSON.stringify(quals.map((code) => ({ code }))), committeesJson: JSON.stringify(cmts.map(([code, role]) => ({ code, role }))) }, extra || {});
export const STAFF = [
  staffRow('S0001', '架空 甲', 'カクウ コウ', '2019-04-01', 'f', ['cw'], [['restraint', 'chair'], ['abuse', 'chair'], ['accident', 'member']], { jobTitle: '施設長' }),
  staffRow('S0002', '見本 乙', 'ミホン オツ', '2020-06-01', 'fv', ['jitsumu'], [['restraint', 'member'], ['infection', 'chair'], ['accident', 'chair']]),
  staffRow('S0003', '試験 丙', 'シケン ヘイ', '2021-10-01', 'f', ['nurse'], [['restraint', 'member'], ['infection', 'member'], ['abuse', 'member']], { jobTitle: '看護職員' }),
  staffRow('S0004', '検証 丁', 'ケンショウ テイ', '2022-04-01', 'fd', ['shonin'], [['accident', 'member'], ['abuse', 'member']]),
  staffRow('S0005', '例示 戊', 'レイジ ボ', '2023-02-01', 'd', ['cw'], [['infection', 'member']], { jobTitle: '生活相談員' }),
  staffRow('S0006', '仮名 己', 'カメイ キ', '2024-08-01', 'v', ['helper2'], []),
  staffRow('S0007', '模擬 庚', 'モギ コウ', '2025-05-12', 'f', [], []),
  staffRow('S0008', '練習 辛', 'レンシュウ シン', '2025-12-01', 'fd', [], []),
  staffRow('S0009', '退職 壬', 'タイショク ジン', '2018-04-01', 'f', ['cw'], [], { retireDate: '2025-08-31' }),
];
const QUIZ = [['虐待に気づいた時は、まず自分だけで解決しようとする。', 0], ['不適切なケアを見た時は、決まった窓口に相談する。', 1], ['虐待の通報をした職員は、そのことで不利益な扱いを受けない。', 1]];
/* 架空の記録（研修・訓練）。2025年度（2025-04〜2026-03）の中に置く */
export function seed() {
  return [
    { id: 'cfg0main', kind: 'cfg', item: 'cfg', date: null, rev: 1, body: { watchFrom: '2025-04-01' } },
    { id: 'rec0abuse00001', kind: 'held', item: 't_abuse', date: '2025-06-18', rev: 2, body: { sites: ['facility', 'visit', 'day'], time: '14:00〜14:40', place: '食堂', lead: '架空 甲',
      content: '1. 虐待の5つの種類\n2. 当事業所の指針の読み合わせ\n3. 相談・通報の窓口', mat: '見本の資料の文。虐待の種類と、気づいた時の相談の流れを読みます。', quiz: QUIZ,
      tg: ['S0001', 'S0002', 'S0003', 'S0004', 'S0005', 'S0006', 'S0007'], att: ['S0001', 'S0002', 'S0003', 'S0005'], late: [{ id: 'S0004', on: '2025-07-02', ok: 1 }],
      discuss: '見本の意見。言葉づかいの気になる場面を出し合った。', decide: '見本の決めた事。気になる場面は申し送りで伝える。', writer: '見本 乙' } },
    { id: 'rec0fire000001', kind: 'held', item: 'd_fire', date: '2025-05-20', rev: 1, body: { sites: ['facility'], time: '10:00〜10:30', place: '1階', content: '1. 通報\n2. 初期消火\n3. 避難の誘導',
      tg: ['S0001', 'S0002', 'S0003', 'S0004', 'S0007'], att: ['S0001', 'S0002', 'S0003', 'S0004'], discuss: '見本の気づき。夜間を想定した人数で行った。', decide: '見本の決めた事。', writer: '架空 甲' } },
    { id: 'rec0infect0001', kind: 'plan', item: 't_infection', date: '2026-02-10', rev: 1, body: { sites: ['facility'], time: '14:00〜', place: '食堂', content: '1. 手洗いと手指の消毒\n2. おう吐物の処理' } },
    { id: 'rec0bcp0000001', kind: 'past', item: 't_bcp', date: '2025-09-12', rev: 1, body: { sites: ['facility'], note: '紙の記録は事務所の棚' } },
  ];
}
export function meetSeed() {
  const att = [{ id: 'S0001', name: '架空 甲', role: 'chair' }, { id: 'S0002', name: '見本 乙', role: 'member' }];
  return [
    { id: 'meet0restr0001', code: 'restraint', status: 'held', date: '2025-06-10', rev: 1, body: { attendees: att, absent: '試験 丙', agenda: '1. この期間の身体拘束の有無の確かめ', discuss: '見本の話し合い。', decide: '見本の決まった事。', carry: '見本の持ち越し。', writer: '見本 乙' } },
    { id: 'meet0restr0002', code: 'restraint', status: 'held', date: '2025-09-09', rev: 1, body: { attendees: att, agenda: '1. 指針の読み合わせ', discuss: '見本の話し合い2。', decide: '見本の決まった事2。', writer: '見本 乙' } },
    { id: 'meet0accid0001', code: 'accident', status: 'plan', date: '2026-01-27', rev: 1, body: { attendees: att, agenda: '1. この期間の事故とヒヤリハットの件数' } },
    { id: 'meet0abuse0001', code: 'abuse', status: 'held', date: '2025-08-05', rev: 1, body: { attendees: att, agenda: '1. 指針の読み合わせ', discuss: '見本の話し合い3。', decide: '見本の決まった事3。', writer: '架空 甲' } },
  ];
}
const FILES = [{ id: 'f0000000-0000-4000-8000-000000000001', ref: 'doc_c_restraint', name: '見本の指針.pdf', mime: 'application/pdf', size: 1200, path: 't/doc_c_restraint/f1.pdf', at: '2025-04-10T00:00:00Z' }];
/* 架空の事故報告書（数だけを読む。氏名は答えに入れない） */
const ACC = [
  { id: 'a0000000-0000-4000-8000-000000000001', resident_id: 'K001', occurred_on: '2025-11-08', report_kind: 'first', kind: 'fall', place: 'room', occurHour: '02' },
  { id: 'a0000000-0000-4000-8000-000000000002', resident_id: 'K002', occurred_on: '2025-12-19', report_kind: 'first', kind: 'fall', place: 'toilet', occurHour: '15' },
];

const PROFILE_ROUTE = {
  match: '**/facility-profile.json',
  async handle(route) {
    const fs = await import('node:fs');
    const prof = JSON.parse(fs.readFileSync(SAMPLE_PROFILE, 'utf8'));
    return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(prof) });
  },
};
const FLAGS_ROUTE = { match: '**/su-backend.json*', handle: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: {} }) }) };

/* routes を作る。opt: { role: 'office'|'admin'|'field', log: [], noDb: 口が無い（準備中）, staffNotLive: 職員マスタが切り替え前, today: 'YYYY-MM-DD'（未来の日付を断る基準） } */
export function routesFor(opt = {}) {
  const role = opt.role || 'office', log = opt.log || null, today = opt.today || '2026-01-14';
  const db = new Map(seed().map((r) => [r.id, r])), meets = new Map(meetSeed().map((r) => [r.id, r])), files = FILES.map((f) => Object.assign({}, f));
  let n = 0;
  function put(p) {
    if (!/^[a-z0-9]{8,24}$/.test(String(p.p_id || ''))) return { ok: false, error: 'badid' };
    if (['cfg', 'plan', 'held', 'past', 'watch'].indexOf(p.p_kind) < 0) return { ok: false, error: 'badkind' };
    if (!/^[A-Za-z0-9_]{1,32}$/.test(String(p.p_item || ''))) return { ok: false, error: 'baditem' };
    const raw = p.p_kind === 'cfg' || p.p_kind === 'watch', date = p.p_date || null;
    if (!raw && !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return { ok: false, error: 'baddate' };
    if ((p.p_kind === 'held' || p.p_kind === 'past') && date > today) return { ok: false, error: 'baddate' };
    if (!p.p_body || typeof p.p_body !== 'object' || Array.isArray(p.p_body) || JSON.stringify(p.p_body).length > 60000) return { ok: false, error: 'badbody' };
    const cur = db.get(p.p_id);
    if ((cur ? cur.rev : 0) !== (p.p_rev || 0)) return { ok: false, error: 'conflict', rev: cur ? cur.rev : 0 };
    if (cur && cur.item !== p.p_item) return { ok: false, error: 'baditem' };
    const next = { id: p.p_id, kind: p.p_kind, item: p.p_item, date: raw ? null : date, body: p.p_body, rev: (p.p_rev || 0) + 1, void: !!p.p_void };
    db.set(p.p_id, next);
    return { ok: true, rev: next.rev, at: '2026-01-14T00:00:00Z' };
  }
  function badge() {
    const w = db.get('watch0main'), b = (w && !w.void && w.body) || {};
    const over = (Array.isArray(b.ses) ? b.ses : []).filter((d) => d < today).length;
    const staff = Object.keys(b.stf || {}).filter((d) => d < today).reduce((a, d) => a + (Number(b.stf[d]) || 0), 0);
    return { ok: true, over, staff, asOf: b.asOf || null };
  }
  return [{
    match: SB + '/**',
    handle(route) {
      const req = route.request(), u = req.url();
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (v, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
      const missing = () => json({ code: 'PGRST202', message: 'check fixture: not served', details: null, hint: null }, 404);
      if (/\/rest\/v1\/rpc\/my_account/.test(u)) return json({ role, mfa: role === 'admin' });
      if (/\/rest\/v1\/allowed_accounts/.test(u)) return json({ role, label: '' });
      if (/\/rest\/v1\/rpc\/app_access_mine/.test(u)) return json({ ok: true, role, rules: opt.rules || null, mine: null, updatedAt: null });
      if (/\/storage\/v1\/object\/sign\//.test(u)) { if (log) log.push({ name: 'sign', body: u }); return json({ signedURL: '/object/sign/anp-files/x?token=check' }); }
      if (/\/storage\/v1\/object\//.test(u)) { if (log) log.push({ name: 'storage:' + req.method(), body: u }); return json(req.method() === 'DELETE' ? [] : { Key: 'anp-files/x', Id: 'x' }); }
      if (/\/rest\/v1\/acc_reports\b/.test(u) && req.method() === 'GET') {
        if (log) log.push({ name: 'acc_reports', body: u.slice(u.indexOf('?')) });
        const q = new globalThis.URL(u).searchParams, off = Number(q.get('offset')) || 0;
        return json(off ? [] : ACC.map((r) => Object.assign({ report_no: null, submit_date: null, prev_id: null, updated_at: '2025-12-20T00:00:00Z', cancelled_at: null, careLevel: null, sent: null, sentOn: null, measures: null, severity: null, consult: null, diag: null, deathDate: null }, r)));
      }
      const m = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(u);
      if (!m) return missing();
      let p = {};
      try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
      const name = m[1];
      if (log) log.push({ name, body: p });
      if (/^anp_/.test(name) && opt.noDb) return missing();
      if (/^(anp_|cmt_meet_)/.test(name) && role === 'field') return json({ code: '42501', message: '事務所・管理者だけが使えます' }, 403);
      if (name === 'anp_list') return json({ ok: true, rows: [...db.values()].filter((r) => !r.void).map((r) => ({ id: r.id, kind: r.kind, item: r.item, date: r.date, body: r.body, rev: r.rev, at: '2026-01-14T00:00:00Z' })), files });
      if (name === 'anp_put') return json(put(p));
      if (name === 'anp_staff') return json(opt.staffNotLive ? { ok: false, error: 'notlive' } : Object.assign({ ok: true, rows: STAFF.concat(opt.staffAdd || []), committees: [], externals: {} }, opt.qualOpts === undefined ? {} : { qualOpts: opt.qualOpts }));
      if (name === 'anp_badge') return json(badge());
      if (name === 'anp_file_add') {
        if (!/^[A-Za-z0-9_]{4,40}$/.test(String(p.p_ref || ''))) return json({ ok: false, error: 'badref' });
        const id = 'f0000000-0000-4000-8000-1' + String(++n).padStart(11, '0'), f = { id, ref: p.p_ref, name: p.p_name, mime: p.p_mime, size: p.p_size, path: 't/' + p.p_ref + '/' + id, at: '2026-01-14T00:00:00Z' };
        files.push(f);
        return json({ ok: true, id, path: f.path });
      }
      if (name === 'anp_file_remove') { const i = files.findIndex((f) => f.id === p.p_id); if (i >= 0) files.splice(i, 1); return json({ ok: true }); }
      if (name === 'cmt_meet_list') return json({ ok: true, rows: [...meets.values()].filter((r) => !r.void) });
      if (name === 'cmt_meet_put') {
        const cur = meets.get(p.p_id);
        if ((cur ? cur.rev : 0) !== (p.p_rev || 0)) return json({ ok: false, error: 'conflict', rev: cur ? cur.rev : 0 });
        if (p.p_status === 'held' && p.p_date > today) return json({ ok: false, error: 'baddate' });
        meets.set(p.p_id, { id: p.p_id, code: p.p_code, status: p.p_status, date: p.p_date, body: p.p_body, rev: (p.p_rev || 0) + 1, void: !!p.p_void });
        return json({ ok: true, rev: (p.p_rev || 0) + 1, at: '2026-01-14T00:00:00Z' });
      }
      return missing();
    },
  }, PROFILE_ROUTE, FLAGS_ROUTE];
}
export const routes = routesFor();

/* 紙。ページの中で動く。押した時と同じ道で紙を組む（印刷のダイアログは開かない） */
function prep(arg) {
  return (async (a) => {
    const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
    if (!(await wait(() => window.Anp && window.Anp.S.state === 'ok' && window.Anp.S.staff.length))) return false;
    window.print = function () {};
    const X = window.Anp, click = (sel, text) => { const b = [...document.querySelectorAll(sel)].find((x) => x.textContent.indexOf(text) >= 0); if (b) b.click(); return !!b; };
    if (a.kind === 'year') { if (!click('#anp-sum button', '年度の一覧を刷る')) return false; }
    if (a.kind === 'status') { if (!click('#anp-sum button', '実施状況の一覧を刷る')) return false; }
    if (a.kind === 'staff') {
      document.querySelector('#anp-tabs [data-tab="staff"]').click();
      if (!(await wait(() => document.getElementById('anp-staff')))) return false;
      if (!click('#anp-sum button', '受講の一覧を刷る')) return false;
    }
    if (a.kind === 'rec') {
      const row = X.rowsFor('facility').find((r) => r.it.code === 't_abuse');
      X.openSlot(row, row.slots[0], row.slots[0].held[0]);
      if (!(await wait(() => document.getElementById('anp-win-h')))) return false;
      if (!click('.crumb button', '刷る')) return false;
    }
    return !!(await wait(() => document.body.classList.contains('anp-printing') && document.querySelector('#anp-print .anps')));
  })(arg);
}
export const sheets = [
  { key: 'year', arg: { kind: 'year' }, ready: '#anp-print .anps-year', prepare: prep },
  { key: 'rec', arg: { kind: 'rec' }, ready: '#anp-print .anps-rec', prepare: prep },
  { key: 'staff', arg: { kind: 'staff' }, ready: '#anp-print .anps-staff', prepare: prep },
  { key: 'status', arg: { kind: 'status' }, ready: '#anp-print .anps-st', prepare: prep },
];
export function respond() { return { ok: true, rows: seed().map((r) => ({ id: r.id, kind: r.kind, item: r.item, date: r.date, body: r.body, rev: r.rev, at: '2026-01-14T00:00:00Z' })), files: [] }; }
