/* check/fixtures/admission-flow.mjs — 入居申込・調整の「段階ごとの集計（経路別）」の紙（A4 縦）を、架空の案件で撮るための材料（2026-12-12 新設）
 *
 * snap.mjs の材料の形（URL・match・storage・routes・sheets・respond）。
 *   storage … 事務所PCとして開き、架空の事務所のアカウントでログインしている端末にする。台帳は端末の控え admf_cache に架空の案件を入れる
 *             （入居申込・調整の接続先は入れない＝端末の控えだけで開く）
 *   routes  … 切り替えスイッチ（su-backend.json）は全部「切」。Supabase への通信を全部横取りし、ログインの確かめ・アプリの使える人に架空の応答を返す
 *   sheets  … 集計の画面の期間を「直近6か月」にし、印刷のボタンと同じ組み立て（画面の buildPrintKpi_ を指す window.afKpiPaper_）で紙を組む。印刷のダイアログは開かない
 *
 * ★架空データだけ（CLAUDE.md §2-1）。氏名は見本の語（紙に出ないことは check/unit/admission_kpi_calc_test.js で確かめる）。
 * ★撮影の時計は lib.FIXED_TIME（2026-01-14）。期間は 2025-08-01〜2026-01-14。7日以上止まっている案件と、止まっていない案件を混ぜる。
 * ★鍵・メールアドレスは架空（example.invalid）。本物の Supabase へは出ない（SB の要求は全部ここで答える）。
 */
export const URL = 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/exec';
export const match = 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/**';
const SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const FAKE_JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: '00000000-0000-4000-8000-0000000adm01', email: 'check-office@example.invalid', role: 'authenticated', aal: 'aal1', exp: 4102444800 }) + '.check';
const FAKE_SESSION = JSON.stringify({
  access_token: FAKE_JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh',
  user: { id: '00000000-0000-4000-8000-0000000adm01', email: 'check-office@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } },
});

/* 架空の案件。経路ごとに段階の進み方を変える（見学を飛ばす・見送り・入居済・止まっている） */
let n = 0;
function cand(source, stage, dates, extra) {
  n++;
  return Object.assign({
    id: 'fx' + String(n).padStart(3, '0'), name: '見本 案件' + n, kana: 'みほん あんけん', source, sourceDetail: '見本の紹介元',
    stage, stageDates: dates, family: [], contacts: [], tasks: [], log: [], nudges: [], assess: {}, updatedAt: '2026-01-10T00:00:00.000Z',
  }, extra || {});
}
const candidates = [
  cand('ケアマネ紹介', 'movedin', { inquiry: '2025-08-04', tour: '2025-08-08', applied: '2025-08-15', screening: '2025-08-20', decided: '2025-08-25', contracted: '2025-09-01', movedin: '2025-09-10' }),
  cand('ケアマネ紹介', 'contracted', { inquiry: '2025-10-02', tour: '2025-10-06', applied: '2025-10-14', decided: '2025-11-01', contracted: '2026-01-10' }),
  cand('ケアマネ紹介', 'lost', { inquiry: '2025-11-05', tour: '2025-11-12', lost: '2025-11-20' }, { lostReason: '見本の理由' }),
  cand('ケアマネ紹介', 'tour', { inquiry: '2025-12-01', tour: '2025-12-20' }),
  cand('病院・連携室', 'movedin', { inquiry: '2025-09-03', applied: '2025-09-05', screening: '2025-09-08', decided: '2025-09-12', contracted: '2025-09-18', movedin: '2025-09-25' }),
  cand('病院・連携室', 'applied', { inquiry: '2026-01-05', tour: '2026-01-08', applied: '2026-01-12' }),
  cand('地域包括', 'inquiry', { inquiry: '2025-12-10' }),
  cand('地域包括', 'tour', { inquiry: '2025-11-20', tour: '2025-11-28' }),
  cand('Web', 'inquiry', { inquiry: '2026-01-09' }),
  cand('Web', 'lost', { inquiry: '2025-10-20', lost: '2025-10-25' }, { lostReason: '見本の理由' }),
  cand('', 'screening', { inquiry: '2025-09-15', tour: '2025-09-20', applied: '2025-10-01', screening: '2025-10-10' }),
  /* 期間の外（直近6か月より前）。止まっている数には入る */
  cand('電話', 'applied', { inquiry: '2025-05-01', applied: '2025-05-20' }),
];

export const storage = {
  su_device_role: 'office',
  'sb-jhbernqawjrzqwrmqrih-auth-token': FAKE_SESSION,
  admf_view: 'kpi',
  admf_kpi_period: 'm6',
  admf_cache: JSON.stringify({ at: '2026-01-10T00:00:00.000Z', rev: 0, dirty: false, db: { v: 2, updatedAt: '2026-01-10T00:00:00.000Z', candidates } }),
};

const SAMPLE_PROFILE = new globalThis.URL('../../facility-profile.sample.json', import.meta.url);
export const routes = [
  { match: '**/su-backend.json*', handle: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: {} }) }) },
  { match: '**/facility-profile.json', async handle(route) {
    const fs = await import('node:fs');
    return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: fs.readFileSync(SAMPLE_PROFILE, 'utf8') });
  } },
  { match: SB + '/**', handle(route) {
    const req = route.request(), u = req.url();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (v, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
    if (/\/rest\/v1\/rpc\/my_account/.test(u)) return json({ role: 'office', mfa: false });
    if (/\/rest\/v1\/allowed_accounts/.test(u)) return json({ role: 'office', label: '' });
    if (/\/rest\/v1\/rpc\/app_access_mine/.test(u)) return json({ ok: true, role: 'office', rules: null, mine: null, updatedAt: null });
    return json({ code: 'PGRST202', message: 'check fixture: not served', details: null, hint: null }, 404);
  } },
];

export const sheets = [
  { key: 'kpi', ready: '#printKpi.on .akp-tbl',
    /* ページの中で動く。集計の画面を開き、印刷のボタンと同じ組み立てで紙を組む */
    prepare: async () => {
      const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
      if (!(await wait(() => typeof window.afKpiPaper_ === 'function' && /・\d+件$/.test(document.getElementById('akpPer').textContent) && window.SUFacility && SUFacility.ready()))) return false;
      window.print = function () {};
      const sel = document.getElementById('akpPeriod');
      sel.value = 'm6';
      sel.dispatchEvent(new Event('change'));
      return window.afKpiPaper_();
    } },
];

export function respond() { return { ok: true }; }
