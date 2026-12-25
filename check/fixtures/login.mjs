/* check/fixtures/login.mjs — ログインの画面の「新しい職員への招待の案内」の紙を撮るための材料（2026-12-05 新設）
 *
 * snap.mjs の材料の形（URL・match・storage・routes・sheets・respond）。
 *   sheets … 管理者の時に出す「新しい職員への招待の案内を印刷」（login-invite.js）で組む A4 縦の紙を、押した時と同じ道で撮る
 *            （ログインの確かめは通さず、ページの中で欄を出して押す。印刷のダイアログは開かない）
 * ★架空データだけ（CLAUDE.md §2-1）。紙には氏名・メールを入れない（手で書く欄だけ）。施設情報は見本（facility-profile.sample.json）。
 * ★本物の Supabase へは出ない（Supabase への要求は全部ここで空の答えを返す）。
 */
export const URL = 'https://jhbernqawjrzqwrmqrih.supabase.co';
export const match = URL + '/rest/v1/rpc/none';
export const storage = {};

const SAMPLE_PROFILE = new globalThis.URL('../../facility-profile.sample.json', import.meta.url);
export const routes = [
  {
    match: '**/facility-profile.json',
    async handle(route) {
      const fs = await import('node:fs');
      return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: fs.readFileSync(SAMPLE_PROFILE, 'utf8') });
    },
  },
  {
    match: URL + '/**',
    handle(route) { return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' }); },
  },
];

/* 招待の案内の紙（A4 縦）。欄を出して押し、印刷の印（su-inv-print）が付くのを待つ */
export const sheets = [
  { key: 'invite', arg: null, ready: 'html.su-inv-print #invite-sheet .inv-qr svg',
    prepare: async () => {
      const wait = async (fn) => { for (let i = 0; i < 150; i++) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 100)); } return null; };
      if (!(await wait(() => window.SULoginInvite && document.getElementById('b-invite')))) return false;
      window.print = function () {};
      /* 紙の QR と住所は location から作る。試験のサーバーは撮るたびに番号（ポート）が変わり、直す前と後で QR の絵が必ず違ったので、
         この撮影の中だけ住所の頭を決まった値に置き換える（login-invite.js は変えない・2026-12-05） */
      const RealURL = window.URL, here = location.origin;
      window.URL = class extends RealURL {
        constructor(u, b) {
          const fix = (s) => (typeof s === 'string' && s.indexOf(here) === 0 ? 'http://care-tools.test' + s.slice(here.length) : s);
          super(fix(u), fix(b));
        }
      };
      window.SULoginInvite.toggle(true);
      document.getElementById('b-invite').click();
      return !!(await wait(() => document.documentElement.classList.contains('su-inv-print')));
    } },
];

export function respond() { return {}; }
