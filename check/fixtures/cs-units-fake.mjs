/* check/fixtures/cs-units-fake.mjs — 週間計画の単位の受け口 cs-units（共通 DB の Edge Function）の偽物（2026-12-12 新設）
 *
 * 週間計画の画面は、介護報酬の単位・区分支給限度額を受け口 cs-units の答えから出すだけになった（代表者の指示 2026-12-12）。
 * 撮影（snap.mjs）・業務の流れの試験（flow_e2e.mjs）・計画の版の試験（care_plan_e2e.mjs）で、画面が
 *   POST https://<プロジェクト>.supabase.co/functions/v1/cs-units
 * を呼んだ時に、この偽物が答える。答えは本物と同じ部品 cs-units-calc.js の compute で数える（画面と同じ答え）。
 * 介護度の決め方は本物の受け口（care-backend の supabase/functions/cs-units/handler.ts）と同じ順:
 *   levelOverride（予約の編集）→ 入居者マスタの日ごとの介護度（masterId のある方）→ 送った介護度（careLevel）
 * 入居者マスタの日ごとの介護度は、試験が levels(masterId, ym) で渡す（[{from, to, level, src}] か null）。
 * 渡さない時は「マスタの介護度＝送った介護度」として月の全部の日に入れる（画面は介護度をマスタにそろえているため・src は cert）。
 * levels が null を返した方は、本物と同じく送った介護度で数えて知らせ nomaster を付ける。
 * ★ネットへは出ない。架空データだけ。氏名・予定の中身は受け取っても使わない・残さない（呼ばれた本文は calls に残し、試験が中身を確かめる）。
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CsUnitsCalc = require(path.join(repoDir, 'cs-units-calc.js'));

export const MATCH = '**/functions/v1/cs-units';

function monthEnd(ym) {
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
  return ym + '-' + String(d).padStart(2, '0');
}
function fullMonth(ym, level, src) { return [{ from: ym + '-01', to: monthEnd(ym), level: typeof level === 'string' ? level : '', src }]; }
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/* 本文から答え（{status, body}）を作る。opts.levels(masterId, ym) … 入居者マスタの日ごとの介護度。
   opts.calc … 数える部品（渡さない時は今の cs-units-calc.js）。自分で単位を数える古い画面と、同じ単位の決まりで比べる試験だけが渡す（2027-01-02） */
export function answer(body, opts = {}) {
  if (!isObj(body)) return { status: 400, body: { ok: false, error: 'json' } };
  const ym = body.ym;
  if (typeof ym !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return { status: 400, body: { ok: false, error: 'ym' } };
  if (!Array.isArray(body.residents)) return { status: 400, body: { ok: false, error: 'residents' } };
  const nomaster = [];
  const residents = body.residents.filter(isObj).filter((r) => typeof r.id === 'string' && r.id !== '').map((r) => {
    const mid = (typeof r.masterId === 'number' && Number.isFinite(r.masterId)) ? String(r.masterId) : (typeof r.masterId === 'string' ? r.masterId : '');
    let sp;
    if (typeof r.levelOverride === 'string') sp = fullMonth(ym, r.levelOverride, 'plan');
    else if (mid) {
      const got = opts.levels ? opts.levels(mid, ym) : fullMonth(ym, r.careLevel, 'cert');
      if (Array.isArray(got)) sp = got;
      else { nomaster.push(r.id); sp = fullMonth(ym, r.careLevel, 'nomaster'); }
    } else sp = fullMonth(ym, r.careLevel, 'plan');
    return { id: r.id, spans: sp, events: r.events, welfareEquipUnits: r.welfareEquipUnits, copayRate: r.copayRate };
  });
  const out = (opts.calc || CsUnitsCalc).compute({ ym, asOf: body.asOf, rateMaster: body.rateMaster, office: body.office, baseUnitPrice: body.baseUnitPrice, residents });
  if (!out || out.ok !== true) return { status: 400, body: { ok: false, error: String((out && out.error) || 'calc') } };
  for (const id of nomaster) { const x = out.residents[id]; if (x && Array.isArray(x.notices)) x.notices.push({ kind: 'nomaster' }); }
  return { status: 200, body: JSON.parse(JSON.stringify(out)) };
}

/* playwright の route の受け手。state.csUnits に呼ばれた本文を積む（試験が「何を送ったか」を見る）。
   opts.fail … 真なら 502 で断る（数えられない時の確かめ用） */
export function handler(state, opts = {}) {
  return (route) => {
    const req = route.request();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    let b = null; try { b = JSON.parse(req.postData() || 'null'); } catch (e) { b = null; }
    if (state) (state.csUnits || (state.csUnits = [])).push(b);
    const r = (opts.fail && (typeof opts.fail !== 'function' || opts.fail(b))) ? { status: 502, body: { ok: false, error: 'levels' } } : answer(b, opts);
    return route.fulfill({ status: r.status, contentType: 'application/json', headers: cors, body: JSON.stringify(r.body) });
  };
}
