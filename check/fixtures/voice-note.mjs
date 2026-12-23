/* 「話して残す」の架空データ（2026-12-23）。氏名は架空の語だけ。通信は全部ここで答える（ネットへは出ない） */
export const URL_SB = 'https://jhbernqawjrzqwrmqrih.supabase.co';
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const UID = ['00000000', '0000', '4000', '8000', '000000000vn1'].join('-');
const JWT = b64u({ alg: 'none', typ: 'JWT' }) + '.' + b64u({ sub: UID, email: 'check-vn@example.invalid', role: 'authenticated', aal: 'aal2', exp: 4102444800 }) + '.check';
const SESSION = JSON.stringify({ access_token: JWT, token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, refresh_token: 'check-refresh',
  user: { id: UID, email: 'check-vn@example.invalid', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'google' } } });
export const storage = { su_device_role: 'field', 'sb-jhbernqawjrzqwrmqrih-auth-token': SESSION };

export const PEOPLE = [{ id: 1, name: '青空', room: '101' }, { id: 2, name: '海辺', room: '102' }, { id: 5, name: '見本', room: '105' }, { id: 6, name: '見本', room: '106' }];
/* 話した時刻は、固定の時計（撮影）でも今の時計（通しの試験）でも形が合うよう、試験の側が at を渡せる */
export function listOf(at) {
  return { ok: true, waiting: 0, oldest: null, failed: [], people: PEOPLE, items: [
    { id: 11, rev: 1, clip: 'c1', at, body: '昼食は主食半分、副食は善良です。水分は200飲まれました。', transcript: '青空さん、昼食は主食半分、副食は善良です。水分は200飲まれました。', resident: 1, cands: [], audio: true, mine: true, until: at },
    { id: 12, rev: 1, clip: 'c2', at, body: '見本さん、入浴しました。皮膚の異常はありません。', transcript: '見本さん、入浴しました。皮膚の異常はありません。', resident: null, cands: [5, 6], audio: false, mine: true, until: at },
  ] };
}
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
/* st = { role, list, answers:{関数名: 値か関数}, log } */
export function routesFor(st) {
  return [{ match: URL_SB + '/**', handle: (route) => {
    const req = route.request(), u = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (v, code) => route.fulfill({ status: code || 200, contentType: 'application/json', headers: cors, body: JSON.stringify(v) });
    const m = /\/rest\/v1\/rpc\/([a-z0-9_]+)$/.exec(u.pathname);
    if (m) {
      let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
      if (st.log) st.log.push({ name: m[1], body: b });
      const a = st.answers && st.answers[m[1]];
      if (a !== undefined) { const v = typeof a === 'function' ? a(b) : a; return v === 'ABORT' ? route.abort() : v && v.__code ? json(v.body, v.__code) : json(v); }
      if (m[1] === 'my_account') return json({ role: st.role, mfa: true });
      if (m[1] === 'app_access_mine') return json({ ok: true, role: st.role, rules: null, mine: null, updatedAt: null });
      if (m[1] === 'vn_list') return json(st.list);
      return json({ code: 'PGRST202', message: 'none' }, 404);
    }
    if (st.log) st.log.push({ name: u.pathname, body: null });
    if (/allowed_accounts/.test(u.pathname)) return json(/vnd\.pgrst\.object/.test(req.headers().accept || '') ? { role: st.role, label: '' } : [{ role: st.role, label: '' }]);
    if (/\/auth\/v1\/user/.test(u.pathname)) return json(JSON.parse(SESSION).user);
    return json([]);
  } }];
}
/* 撮影（check/run.mjs・help-shots.mjs）の材料: 下書きが2件届いた画面 */
export const routes = routesFor({ role: 'field', list: listOf('2026-03-10T04:20:00Z') });
export const match = 'https://script.google.com/**';
export const respond = () => ({ ok: false });
export const sheets = [];
