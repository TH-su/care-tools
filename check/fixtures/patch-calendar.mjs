/* check/fixtures/patch-calendar.mjs — 貼り薬カレンダーの紙（1か月分）を、架空の方1名・開始日と貼る場所を入れた状態で撮るための材料（2026-11-03 案A）
 *
 * 使い方は check/fixtures/resident-master.mjs と同じ形（snap.mjs が読む）。
 *   storage … 開く前に端末へ入れる設定（事務所PC）。接続先は入れない＝端末の控えだけで開く（通信は起きない）
 *   match   … 撮影の間だけ横取りする通信の住所（この撮影では外へ出ないが、形をそろえて置く）
 *   routes  … 切り替えスイッチ（su-backend.json）は全部「切」で答える（本番のスイッチの値に撮影が左右されない）
 *   sheets  … 画面の入力欄に、職員と同じ順で氏名・開始日・貼る場所を入れてから紙を撮る（prepare）。印刷のダイアログは開かない
 *
 * ★架空データだけ（CLAUDE.md §2-1）。氏名は架空の見本の語。
 * ★月は撮影の固定時刻（lib.FIXED_TIME＝2026-01-14）の月。開始日はその月の中に決め打ち（撮るたびに変わらない）。
 * ★施設情報は撮影の道具が配る見本のまま（1枚目 month は kinds を書かない施設の紙として、直す前と画素で比べ続ける・差分の審査 2026-11-17）。
 * ★設定の欄はログインしている端末でしか使えない（2026-12-08 本人指示）。prepare の最初に架空のログイン（ページの中だけ・通信しない・prepare は文字としてページへ送られるので各 prepare の中に書く）を入れ、
 *   欄が使えるようになってから入れる。紙の中身は今までと同じ。
 *   2枚目（kind2）は別の種類（6か所）を選んだ方の紙。ページの中で施設情報の部品の section に kinds（架空の薬の名前）を足し、
 *   印刷のボタン（印刷の窓は開かない）で画面に施設情報を読み直させてから、種類を選ぶ（2026-11-17 PC-02）。
 */
export const URL = 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/exec';
export const match = 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/**';
export const KINDS = [{ no: 2, drug: '架空テープ', sites: ['左の肩', '右の肩', '左の胸', '右の胸', '左の腰', '右の腰'].map((name) => ({ name, short: name.replace('の', '') })) }];
export const routes = [
  { match: '**/su-backend.json*', handle: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: {} }) }) },
];
export const storage = { su_device_role: 'office' };

export const sheets = [
  { key: 'month', arg: { name: '架空 一郎', start: '2026-01-05', no: '3' }, ready: '#weeks .cell',
    /* ページの中で動く。氏名を入れ、開始日と貼る場所を選ぶ（画面の change の動きで紙が組み直る） */
    prepare: async (a) => {
      if (!(await (async () => {   /* 架空のログイン（アカウント staff01・ページの中だけ・通信しない）を入れ、ログインの確かめをやり直させ、設定の欄が使えるまで待つ */
        try { localStorage.setItem('sb-check-auth-token', '{}'); } catch (e) { return false; }
        window.SUAuth = { check: () => Promise.resolve({ status: 'ok', email: 'staff01@example.com', label: '職員甲', role: 'office' }) };
        window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' }));
        for (let i = 0; i < 50; i++) { const n = document.getElementById('no'); if (n && !n.disabled) return true; await new Promise((r) => setTimeout(r, 100)); }
        return false;
      })())) return false;
      const nm = document.getElementById('nm'), st = document.getElementById('st'), no = document.getElementById('no');
      if (!nm || !st || !no) return false;
      nm.value = a.name; nm.dispatchEvent(new Event('input', { bubbles: true }));
      st.value = a.start; st.dispatchEvent(new Event('change', { bubbles: true }));
      if (Array.prototype.some.call(no.options, (o) => o.value === a.no)) { no.value = a.no; no.dispatchEvent(new Event('change', { bubbles: true })); }
      await new Promise((r) => setTimeout(r, 300));
      const pnm = document.getElementById('p-nm');
      return !!(pnm && pnm.textContent.indexOf(a.name) >= 0 && document.querySelector('#weeks .cell'));
    } },
  /* 別の種類（6か所の架空テープ）を選んだ方の紙。種類を選ぶ欄は施設情報が届いてから作られるので、出るまで待つ */
  { key: 'kind2', arg: { name: '架空 二郎', kind: '2', start: '2026-01-05', no: '4', kinds: KINDS }, ready: '#weeks .cell',
    prepare: async (a) => {
      /* 施設情報が届くのを待ってから、その方の施設情報に kinds だけを足す（見本そのものは変えない） */
      if (!(await (async () => {   /* 架空のログイン（アカウント staff01・ページの中だけ・通信しない）を入れ、ログインの確かめをやり直させ、設定の欄が使えるまで待つ */
        try { localStorage.setItem('sb-check-auth-token', '{}'); } catch (e) { return false; }
        window.SUAuth = { check: () => Promise.resolve({ status: 'ok', email: 'staff01@example.com', label: '職員甲', role: 'office' }) };
        window.dispatchEvent(new StorageEvent('storage', { key: 'sb-check-auth-token' }));
        for (let i = 0; i < 50; i++) { const n = document.getElementById('no'); if (n && !n.disabled) return true; await new Promise((r) => setTimeout(r, 100)); }
        return false;
      })())) return false;
      for (let i = 0; i < 50 && !(window.SUFacility && window.SUFacility.ready()); i++) await new Promise((r) => setTimeout(r, 100));
      if (!window.SUFacility || !window.SUFacility.ready()) return false;
      const F = window.SUFacility, orig = F.section.bind(F);
      F.section = (n) => (n === 'patchCalendar' ? Object.assign({}, orig(n) || {}, { kinds: a.kinds }) : orig(n));
      window.print = function () {}; window.confirm = function () { return false; };   /* 印刷のボタンで読み直させるだけ（刷らない） */
      document.getElementById('print').click();
      let ks = null;
      for (let i = 0; i < 50 && !(ks = document.getElementById('pcKind')); i++) await new Promise((r) => setTimeout(r, 100));
      const nm = document.getElementById('nm'), st = document.getElementById('st'), no = document.getElementById('no');
      if (!ks || !nm || !st || !no) return false;
      ks.value = a.kind; ks.dispatchEvent(new Event('change', { bubbles: true }));
      nm.value = a.name; nm.dispatchEvent(new Event('input', { bubbles: true }));
      st.value = a.start; st.dispatchEvent(new Event('change', { bubbles: true }));
      if (Array.prototype.some.call(no.options, (o) => o.value === a.no)) { no.value = a.no; no.dispatchEvent(new Event('change', { bubbles: true })); }
      await new Promise((r) => setTimeout(r, 300));
      const pnm = document.getElementById('p-nm'), drug = document.getElementById('pcDrug');
      return !!(pnm && pnm.textContent.indexOf(a.name) >= 0 && drug && drug.textContent.indexOf('架空テープ') === 0 && no.options.length === 6 && document.querySelector('#weeks .cell'));
    } },
];

export function respond() { return { ok: true }; }
