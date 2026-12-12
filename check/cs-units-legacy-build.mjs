// 週間計画の「旧い計算」（画面の中にある単位・限度額の計算）を、画面の HTML から一字一句そのまま切り出す道具（2026-12-12・本人指示
// 「11月分の計算結果と新しい計算が全員一致することを確かめる」）。照合（check/cs_units_parity.mjs）の「旧い答え」はこの切り出しが正。
// 切り出した写しはリポジトリに置かない（画面の中の加算の名前の一部が入居者の姓の指紋に当たり、
// 実名の見張りが止めるため・見張りは弱めない）。照合のたびに care-schedule.html から切り出し、本文の指紋が f22aeec の時と同じかを試験で確かめる。
// 画面の計算を変える時（画面を部品へつなぐ段）は、この指紋が変わって試験が落ちる。その段で旧い式の置き場を決め直す。
// 使い方: import { buildLegacy, LEGACY_SHA } from './cs-units-legacy-build.mjs'
//         node check/cs-units-legacy-build.mjs [care-schedule.html の場所]  … 指紋を出すだけ（書き出さない）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LEGACY_PIN = 'f22aeec';
export const LEGACY_SHA = '20f22e0397898247a630e6d1df2e49b69e2d728a8db645e2d0dca9b453a98ed2';
let SRC = '';

function scanBlock(src, from, open, close) {
  let depth = 0, seen = false, q = null;
  for (let i = from; i < src.length; i++) {
    const c = src[i], n = src[i + 1], p = src[i - 1];
    if (q) { if (c === q && p !== '\\') q = null; continue; }
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); if (e < 0) return -1; i = e; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === open) { depth++; seen = true; }
    else if (c === close) { depth--; if (seen && depth === 0) return i; }
  }
  return -1;
}
function grabFn(name) {
  const start = SRC.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('関数が見つかりません: ' + name);
  const end = scanBlock(SRC, start, '{', '}');
  if (end < 0) throw new Error('関数の終わりが見つかりません: ' + name);
  return SRC.slice(start + 1, end + 1);
}
function grabDecl(name) {
  const m = new RegExp('^(?:var|const|let)\\s+' + name + '\\s*=\\s*', 'm').exec(SRC);
  if (!m) throw new Error('宣言が見つかりません: ' + name);
  const vpos = m.index + m[0].length;
  const open = SRC[vpos];
  let end;
  if (open === '{' || open === '[') end = scanBlock(SRC, vpos, open, open === '{' ? '}' : ']') + 1;
  else end = SRC.indexOf(';', vpos);
  return SRC.slice(m.index, end) + ';';
}

const DECLS = ['RATE_MASTER_SCHEMA_V', 'RATE_MASTER_DEFAULT', 'RM_UNSAFE_KEYS'];
const LETS = ['CAT_INFO', 'VISIT_BASE_UNITS', 'SOGO_VISIT_CODES', 'VISIT_CODE_TABLE', 'DAYCARE_BASE_UNITS', 'CARE_LIMITS',
  'TIME_SURCHARGE_ZONES', 'TOKUTEI_TIER_MAP', 'TIME_ZONE_SHORT', 'FEE_PER_UNIT'];
const FNS = ['applyRateMaster_', 'rmClone_', 'rmNum_', 'rmIsFilledObj_', 'rmSafeKey_', 'rmNormUnitsTable_', 'normalizeRateMaster_',
  'rmDefaultUnitPrice_', 'getTimeSurchargeZone', 'getDaycareTimeKey', 'getVisitCodeUnits', 'calcVisitUnits', 'getDaycareLevelMap',
  'calcDaycareUnits', 'getUnitBreakdown', 'sumLimitUnits', 'sumDisplayUnits', 'sogoMonthlyUnits_', 'kaigoWeekUnits_',
  'getEventCoverage', 'facilityType_', 'isTokuteiFacility_', 'effectiveCareLimit_', 'computeResidentSummary',
  'timeToMins', 'timeDiffMins'];

export function buildLegacy(src) {
  SRC = src != null ? src : fs.readFileSync(path.join(ROOT, 'care-schedule.html'), 'utf8');
  const body = [
    ...DECLS.map(grabDecl),
    ...LETS.map(grabDecl).map((s) => s.replace(/^let /, 'var ')),
    ...FNS.map(grabFn),
  ].join('\n\n');
  return { body, sha: crypto.createHash('sha256').update(body).digest('hex'), fns: FNS.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = buildLegacy(process.argv[2] ? fs.readFileSync(process.argv[2], 'utf8') : null);
  console.log('切り出しました: ' + r.fns + ' 関数・sha256 ' + r.sha.slice(0, 12) + (r.sha === LEGACY_SHA ? '（' + LEGACY_PIN + ' と同じ）' : '（' + LEGACY_PIN + ' と違う）'));
}
