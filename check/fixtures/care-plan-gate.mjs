/* check/fixtures/care-plan-gate.mjs — 共通 DB の週間計画の保存（kv_put）の門の偽物（2026-11-27・試験だけで使う）
 *
 * 共通 DB（care-backend 0136）と同じ決まりを JS で持つ。中身の確かめ（planstale）も 0136 の private.cs_plan_reject_stale と同じ決まり・同じ理由の印（gen・from・gone）:
 *   1. 版の印の門: 保存済みか送ってきた data に予約（nextPlans が空でない）か planGen 1 以上の利用者がいる時、最上位の csAppVer（2026112701 以上）が無い保存は
 *      { ok:false, error:'oldapp', rev }（強制保存でも・競合より先）
 *   2. 中身の確かめ: 保存済みの利用者と比べて (a) planGen が下がる (b) planGen が同じ（1以上）で planFrom が違う (c) 保存済みの planGone にある id の予約が
 *      nextPlans にある、のどれかなら { ok:false, error:'planstale', rev, rid, reason }（強制保存でも・印つきでも）
 *   3. 版の食い違いは { ok:false, conflict:true, rev }（強制保存なら通す）
 *   4. 保存の前に最上位の csAppVer を取り除く
 * データはすべて架空。画面のコードは変えない。 */
import { createRequire } from 'module';
export const MIN_APP_VER = 2026112701;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const genOf = (r) => { const g = isObj(r) ? r.planGen : 0; return typeof g === 'number' && isFinite(g) && g >= 0 && Math.floor(g) === g ? g : 0; };
export function planInUse(d) {
  return !!(isObj(d) && Array.isArray(d.residents) && d.residents.some((r) => isObj(r) && ((typeof r.planGen === 'number' && r.planGen >= 1) || (Array.isArray(r.nextPlans) && r.nextPlans.length > 0))));
}
export function verOk(d) { return isObj(d) && /^[0-9]{1,15}$/.test(String(d.csAppVer)) && Number(d.csAppVer) >= MIN_APP_VER; }
/* 0136 の private.cs_plan_reject_stale と同じ読み方（2026-11-27 反証 C）:
 *   ・planFrom は文字の時だけその値、それ以外（無い・null・数など）は ''
 *   ・利用者の id・planGone・nextPlans の id は「空でない文字」の時だけ比べる
 *   ・古い側は同じ id の先の1人。新しい側は同じ id が何人いても全員をその1人と比べる
 *   ・新しい側にいて古い側にいない利用者は比べない（サーバーは記録の表を使う別の確かめ cs_plan_reject_readd も持つが、偽の門では持たない） */
const idOk = (x) => typeof x === 'string' && x !== '';
const fromOf = (r) => (typeof r.planFrom === 'string' ? r.planFrom : '');
export function staleOf(cur, next) {
  if (!isObj(cur) || !Array.isArray(cur.residents) || !isObj(next) || !Array.isArray(next.residents)) return null;
  const byId = {};
  cur.residents.forEach((r) => { if (isObj(r) && idOk(r.id) && !Object.prototype.hasOwnProperty.call(byId, r.id)) byId[r.id] = r; });
  for (const n of next.residents) {
    if (!isObj(n) || !idOk(n.id) || !Object.prototype.hasOwnProperty.call(byId, n.id)) continue;
    const c = byId[n.id], cg = genOf(c), ng = genOf(n);
    if (ng < cg) return { rid: n.id, reason: 'gen' };
    if (ng === cg && cg >= 1 && fromOf(c) !== fromOf(n)) return { rid: n.id, reason: 'from' };
    if (!Array.isArray(c.planGone) || !Array.isArray(n.nextPlans)) continue;
    const gone = new Set(c.planGone.filter((g) => isObj(g) && idOk(g.id)).map((g) => g.id));
    if (n.nextPlans.some((p) => isObj(p) && idOk(p.id) && gone.has(p.id))) return { rid: n.id, reason: 'gone' };
  }
  return null;
}
/* 0138（care-backend PR 234・下書き・本番には未適用）の写し: 今の3つに planlost（予約が planGone にも載らずに消える）・planold（同じ予約の updatedAt が前より前）を足す。
 * 決まりの正本は care-plan-calc.js の staleReason（0138 の試験 98cp-13 を写した試験 check/unit/care_plan_calc_test.js の 11 で確かめる）。
 * 使う時: kvPut の opts.v0138 か state.v0138 を true、または環境変数 CARE_GATE_0138=1（ほかの通し試験も 0138 を流した後の門で通せる・2026-12-05） */
const CALC_ = createRequire(import.meta.url)('../../care-plan-calc.js');
export function staleOf0138(cur, next) { return CALC_.staleReason(cur, next); }
const ENV_0138 = typeof process !== 'undefined' && process.env && process.env.CARE_GATE_0138 === '1';
/* 0136 の public.cs_plan_gate の偽物（ログインしていれば役割を問わず答える）。0136 より前の本番を真似る試験では、この口を偽の rpc に入れない */
export function csPlanGate() { return { ok: true, minAppVer: MIN_APP_VER }; }
/* 0136 より前の本番の kv_put の偽物: 門（oldapp・planstale）が無く、最上位の csAppVer も取り除かずにそのまま保存する（版の食い違いだけ見る） */
export function kvPutPre0136(state, b) {
  if (b.p_key !== 'care_schedule_v2') return { ok: true, rev: 1 };
  const d = b.p_data;
  const entry = { ver: isObj(d) ? (d.csAppVer === undefined ? null : d.csAppVer) : null, force: !!b.p_force, result: '' };
  (state.log = state.log || []).push(entry);
  if (!b.p_force && Number(b.p_rev) !== state.rev) { entry.result = 'conflict'; return { ok: false, conflict: true, rev: state.rev }; }
  state.data = JSON.parse(JSON.stringify(d)); state.rev++;
  entry.result = 'ok';
  return { ok: true, rev: state.rev };
}
/* state = { data, rev, log:[] }。b は kv_put の本文（p_key・p_rev・p_data・p_force）。opts.forceOld … いつも oldapp を返す */
export function kvPut(state, b, opts = {}) {
  const use0138 = !!(opts.v0138 || state.v0138 || ENV_0138);
  if (b.p_key !== 'care_schedule_v2') return { ok: true, rev: 1 };
  const d = b.p_data;
  const entry = { ver: isObj(d) ? (d.csAppVer === undefined ? null : d.csAppVer) : null, force: !!b.p_force, result: '' };
  (state.log = state.log || []).push(entry);
  if (opts.forceOld || ((planInUse(state.data) || planInUse(d)) && !verOk(d))) { entry.result = 'oldapp'; return { ok: false, error: 'oldapp', rev: state.rev }; }
  const st = use0138 ? staleOf0138(state.data, d) : staleOf(state.data, d);
  if (st) { entry.result = 'planstale:' + st.reason; return { ok: false, error: 'planstale', rev: state.rev, rid: st.rid, reason: st.reason }; }
  if (!b.p_force && Number(b.p_rev) !== state.rev) { entry.result = 'conflict'; return { ok: false, conflict: true, rev: state.rev }; }
  const stored = Object.assign({}, d); delete stored.csAppVer;
  state.data = stored; state.rev++;
  entry.result = 'ok';
  return { ok: true, rev: state.rev };
}
