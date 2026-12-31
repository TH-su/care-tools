/* check/fixtures/resident-list.mjs — 「入居者一覧表」を、架空の入居者で開くための材料（2026-12-28 新設）
 *
 * snap.mjs の材料の形（URL・match・storage・routes・sheets・respond）。
 *   sheets … 歯科（全員・A4 1枚）・歯科（受ける方だけ・4回分・A4 1枚）・入居者チェック一覧表（全室・7列・A4 1枚）の3枚
 *   routes … 切り替えスイッチは master_live だけ入。Supabase への通信を全部横取りし、ログインの確かめ・アプリの使える人・名簿の読み取り・
 *            設定の口（res_list_cfg_get・res_list_cfg_put＝統合 0271 の契約どおり）・型の口（統合 0292 の契約どおり）に架空の応答を返す。保存は横取りの間だけメモリに覚える
 * ★架空データだけ（CLAUDE.md §2-1）。氏名は記号的な架空の名前・歯科も架空。間取りは見本の施設情報に架空の37室（101〜118・201〜219）を足して使う。
 * ★鍵・メールアドレスは架空（example.invalid）。本物の Supabase へは出ない。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const URL = 'https://jhbernqawjrzqwrmqrih.supabase.co';
export const match = URL + '/rest/v1/rpc/res_list_cfg_get';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const FAKE_JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: '00000000-0000-4000-8000-0000000c4eck', email: 'check-office@example.invalid', role: 'authenticated', aal: 'aal1', exp: 4102444800 }) + '.check';
const FAKE_SESSION = JSON.stringify({
  access_token: FAKE_JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh',
  user: { id: '00000000-0000-4000-8000-0000000c4eck', email: 'check-office@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } },
});
export const storage = { su_device_role: 'office', 'sb-jhbernqawjrzqwrmqrih-auth-token': FAKE_SESSION };

export const ROOMS = [...Array.from({ length: 18 }, (_, i) => String(101 + i)), ...Array.from({ length: 19 }, (_, i) => String(201 + i))];
export const VACANT = ['112', '217'];
const SEI = ['架空', '見本', '試験', '検証', '例示', '仮名', '模擬', '練習'], MEI = ['花子', '太郎', '一', '二郎', '三枝', '四季子', '五月'];
/* 名簿は部屋順でない並びで返す（画面が並べ直すことを見る）。退居の方1人・氏名の空白は半角と全角を混ぜる */
export const RESIDENTS = ROOMS.filter((r) => VACANT.indexOf(r) < 0).map((room, i) => ({ id: 'K' + String(i + 1).padStart(3, '0'), name: SEI[i % 8] + (i % 2 ? ' ' : '　') + MEI[i % 7],
  kana: 'かくう' + String(i).padStart(2, '0'), room, gender: i % 3 ? '女' : '男', careLevel: '要介護' + (1 + i % 5), hospital: '見本病院', active: true })).reverse()
  .concat([{ id: 'K900', name: '退居 済', kana: 'たいきょ', room: '112', gender: '女', careLevel: '要介護1', active: false }]);
export const CFG = { ok: true, ver: 1, rev: 1, a: '見本第一歯科', b: '架空歯科', ids: ['K024', 'K021'] };

/* 型（統合 0292）の見本と、列に自動で入れる項目の架空の値。K003 だけ、とても長い薬局の名前 */
export const TYPES = [
  { id: '00000000-0000-4000-8000-0000000000a1', rev: 1, name: '連絡の確認', title: '連絡の確認', cols: [{ h: '連絡方法 LINE/TEL', f: '' }, { h: '備考', f: '' }], vac: true },
  { id: '00000000-0000-4000-8000-0000000000a2', rev: 3, name: '薬局と食事', title: '薬局と食事の確かめ', cols: [{ h: '階', f: 'floor' }, { h: '介護度', f: 'careLevel' }, { h: '食形態', f: 'mealForm' }, { h: 'かかりつけ薬局', f: 'pharmacy' }, { h: '確認', f: '' }], vac: true },
];
export const VALS = (r, i) => ({ id: r.id, mealForm: ['常食', '軟菜', 'きざみ'][i % 3], mealStaple: 'ごはん', mealSide: '一口大', thickener: i % 4 ? '' : '薄い', pharmacy: r.id === 'K003' ? 'とても長い名前の架空の見本調剤薬局の中央の駅前の東の通りの店' : '見本薬局', careOffice: '見本居宅' });

const PROFILE_ROUTE = {
  match: '**/facility-profile.json',
  async handle(route) {
    const fs = await import('node:fs');
    const prof = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', 'facility-profile.sample.json'), 'utf8'));
    Object.keys(prof.roomPlan).forEach((k) => { const n = k.slice(1); prof.roomPlan[k].cells = ROOMS.filter((r) => r[0] === n).map((room, i) => ({ r: 1 + Math.floor(i / 4), rs: 1, c: 1 + i % 4, room })); });
    return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(prof) });
  },
};
const FLAGS_ROUTE = { match: '**/su-backend.json*', handle: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: { master_live: true } }) }) };

/* opt: { role: 'office'|'admin'|'field', log: [], noDb: 設定の口が無い（統合 0271 の前）, rosterNg: 名簿を読めない, cfg: 初めの設定, residents: 名簿,
         noTypes: 型の口が無い（統合 0292 の前）, types: 初めの型, valsNg: 自動で入れる項目を読めない } */
export function routesFor(opt = {}) {
  const role = opt.role || 'office', log = opt.log || null;
  let cfg = Object.assign({}, opt.cfg || CFG);
  let types = JSON.parse(JSON.stringify(opt.types || [])), seq = 0;
  function typePut(p) {
    const w = p.p_row || {}, cur = types.find((x) => x.id === p.p_id), oth = types.find((x) => x.name === w.name && x.id !== p.p_id);
    if (!w.name || w.name.length > 20 || Object.keys(w).sort().join() !== 'cols,name,title,vac' || /[<>{}]/.test(w.name + w.title + w.cols.map((c) => c.h).join(''))) return { ok: false, error: 'badrow' };
    if (p.p_id && !cur) return { ok: false, error: 'gone' };
    if (cur && cur.rev !== p.p_rev) return { ok: false, error: 'conflict' };
    if (oth) return { ok: false, error: 'dup' };
    if (!cur && types.length >= 10) return { ok: false, error: 'full' };
    const row = Object.assign({ id: cur ? cur.id : '00000000-0000-4000-8000-0000000000b' + (seq++), rev: cur ? cur.rev + 1 : 1 }, w);
    types = cur ? types.map((x) => (x === cur ? row : x)) : types.concat([row]);
    return { ok: true, written: true, id: row.id, rev: row.rev };
  }
  function typeDel(p) {
    const cur = types.find((x) => x.id === p.p_id);
    if (cur && cur.rev !== p.p_rev) return { ok: false, error: 'conflict' };
    types = types.filter((x) => x !== cur);
    return { ok: true, written: !!cur };
  }
  function vals(p) {
    if (!p.p_keys.length || p.p_keys.some((k) => ['mealForm', 'mealStaple', 'mealSide', 'thickener', 'pharmacy', 'careOffice'].indexOf(k) < 0)) return { ok: false, error: 'badrow' };
    return { ok: true, rows: (opt.residents || RESIDENTS).filter((r) => r.active !== false).map((r, i) => { const v = VALS(r, i), o = { id: r.id }; p.p_keys.forEach((k) => { o[k] = v[k]; }); return o; }) };
  }
  function put(p) {
    const ids = p.p_ids || [], a = String(p.p_a || '').trim(), b = String(p.p_b || '').trim();
    if (p.p_rev == null || a.length > 30 || b.length > 30 || ids.length > 40 || new Set(ids).size !== ids.length) return { ok: false, error: 'badrow' };
    if (cfg.rev !== p.p_rev) return Object.assign({}, cfg, { ok: false, error: 'conflict' });
    cfg = { ok: true, ver: 1, rev: cfg.rev + 1, a, b, ids };
    return { ok: true, written: true, rev: cfg.rev };
  }
  return [{
    match: URL + '/**',
    handle(route) {
      const req = route.request(), u = req.url();
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const json = (v, status) => route.fulfill({ status: status || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
      const missing = () => json({ code: 'PGRST202', message: 'check fixture: not served', details: null, hint: null }, 404);
      if (/\/rest\/v1\/rpc\/my_account/.test(u)) return json({ role, mfa: role === 'admin' });
      if (/\/rest\/v1\/allowed_accounts/.test(u)) return json({ role, label: '' });
      if (/\/rest\/v1\/rpc\/app_access_mine/.test(u)) return json({ ok: true, role, rules: null, mine: null, updatedAt: null });
      const m = /\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(u);
      if (!m) return missing();
      let p = {};
      try { p = JSON.parse(req.postData() || '{}'); } catch (e) { p = {}; }
      if (log) log.push({ name: m[1], body: p });
      if (m[1] === 'res_mode_get') return json({ mode: 'live', stateRev: 1, srev: 0 });
      if (m[1] === 'res_roster') return opt.rosterNg ? json({ code: '57014', message: 'check' }, 500) : json({ ok: true, rows: opt.residents || RESIDENTS });
      if (m[1] === 'res_get') return json({ ok: true, rows: (opt.residents || RESIDENTS).filter((r) => (p.p_ids || []).indexOf(r.id) >= 0) });
      if (m[1] === 'res_list_cfg_get') return opt.noDb ? missing() : json(cfg);
      if (m[1] === 'res_list_cfg_put') return opt.noDb ? missing() : json(put(p));
      if (/^res_list_(types_get|type_put|type_del|vals_get)$/.test(m[1])) {
        if (opt.noTypes) return missing();
        if (m[1] === 'res_list_types_get') return json({ ok: true, ver: 1, rows: types });
        if (m[1] === 'res_list_type_put') return json(typePut(p));
        if (m[1] === 'res_list_type_del') return json(typeDel(p));
        return opt.valsNg && opt.valsNg() ? json({ code: '57014', message: 'check' }, 500) : json(vals(p));
      }
      return missing();
    },
  }, PROFILE_ROUTE, FLAGS_ROUTE];
}
export const routes = routesFor();

/* 紙（A4 縦）。ページの中で動く。タブを選ぶと、画面に見えている紙がそのまま印刷される紙になる */
function prep(arg) {
  return new Promise((ok, ng) => {
    let n = 0;   // 撮影の道具は時計を止めるので、時刻ではなく回数で打ち切る
    (function wait() {
      const work = document.getElementById('rl-work');
      if (!work || work.hidden) { if (++n > 100) return ng(new Error('一覧表が開きません')); return setTimeout(wait, 50); }
      document.querySelector('#rl-tabs [data-tab="' + arg.tab + '"]').click();
      if (arg.title) { const e = document.getElementById('rl-title'); e.value = arg.title; e.dispatchEvent(new Event('input', { bubbles: true })); }
      (arg.heads || []).forEach((v, i) => { const e = document.getElementById('rl-h' + i); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); });
      if (arg.year) { const e = document.getElementById('rl-year'); e.value = arg.year; e.dispatchEvent(new Event('input', { bubbles: true })); }
      ok(true);
    })();
  });
}
export const sheets = [
  { key: 'all', arg: { tab: 'all' }, ready: '#rl-sheets .rls-all', prepare: prep },
  { key: 'few', arg: { tab: 'few', year: '9' }, ready: '#rl-sheets .rls-few', prepare: prep },
  { key: 'check', arg: { tab: 'chk', title: '見本の連絡のチェック（１月）', heads: ['連絡方法 LINE/TEL', '申込確認', '業者発注', '完了'] }, ready: '#rl-sheets .rls-chk', prepare: prep },
];
export function respond() { return CFG; }
