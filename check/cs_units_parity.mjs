// 週間計画の単位・限度額: 旧い計算（画面の中にある式・check/cs-units-legacy-build.mjs が care-schedule.html から切り出す）と
// 新しい計算（cs-units-calc.js・受け口 cs-units と同じファイル）が、1人ずつ・1コマずつ同じ答えになるかの照合（2026-12-12・本人指示）。
// 1つでも違えば exit 1 で止まる（試験を甘くして通さない）。出すのは利用者の番号・項目名・件数だけ（氏名・予定の中身は出さない）。
//
// 使い方:
//   node check/cs_units_parity.mjs <材料.json>
// 材料の形: { ym:'2026-11', asOf:'2026-11-30', baseUnitPrice, office, rateMaster,
//            residents:[{id, careLevel, welfareEquipUnits, copayRate, events:[{id, serviceType, category, dayOfWeek, startTime, endTime, bathing}]}],
//            spans:{ <利用者の番号>: [{from, to, level, src}] } }
//   residents[].careLevel は旧い計算が使う「その時に週間計画に入っていた介護度」、spans は新しい計算が使う日ごとの介護度
//   （本番の照合では共通 DB の cs_care_levels の答え・架空の照合では careLevel から作る）。
// 試験の中から使う時は runParity(材料) を呼ぶ（{ok, people, events, diffs:[{id, field}]} を返す）。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildLegacy } from './cs-units-legacy-build.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
let NEW = require(path.join(ROOT, 'cs-units-calc.js'));
/* 試験から、わざと式を変えた新しい計算を差し込むための口（照合が違いを見逃さないことの確かめに使う） */
export function useNewCalc(mod) { NEW = mod || require(path.join(ROOT, 'cs-units-calc.js')); }
const LEGACY_SRC = buildLegacy().body;

function legacyBox(input) {
  const box = { JSON, Math, Number, String, Array, Object, Set, Map, isFinite, parseInt, isNaN, console };
  vm.createContext(box);
  box.__base = input.baseUnitPrice;
  vm.runInContext('function csProfileUnitPrice_(){ var n = __base; return (typeof n === "number" && isFinite(n) && n >= 1 && n <= 100) ? n : 0; }\n'
    + 'function csProfileMunicipality_(){ return ""; }\n'
    + 'function rmBaseUnitPrice_(){ return csProfileUnitPrice_() || RATE_MASTER_DEFAULT.unitPrice; }\n'
    + 'var DB = { residents: [], office: null, rateMaster: null };\n' + LEGACY_SRC, box);
  box.__office = input.office === undefined ? null : JSON.parse(JSON.stringify(input.office));
  box.__rm = input.rateMaster === undefined ? null : JSON.parse(JSON.stringify(input.rateMaster));
  /* 起動の ensureRateMaster_ と同じ順（正規化してから表へ広げる） */
  vm.runInContext('DB.office = __office; DB.rateMaster = normalizeRateMaster_(__rm).master; applyRateMaster_(DB.rateMaster);', box);
  return box;
}

function legacyOne(box, res) {
  box.__res = JSON.parse(JSON.stringify(res));
  return vm.runInContext(`(function () {
    var res = __res, s = computeResidentSummary(res);
    /* 自己負担額は画面では renderSummaryBar（表示の関数のため切り出さない）の中の式。ここはその式の手写し（指紋の対象外）。 */
    var unitPrice = Number((DB.office && DB.office.unitPrice)) || rmDefaultUnitPrice_();
    var copayAmt = (s.limit || s.totalUnits > 0) ? Math.round(s.totalUnits * unitPrice * s.copayRate / 10) : null;
    var evs = {};
    (res.events || []).forEach(function (ev) {
      var o = {};
      try { o.units = (ev.serviceType === 'visit' ? calcVisitUnits(ev.category, res, ev.startTime) : calcDaycareUnits(ev.startTime, ev.endTime, ev.bathing, res)) || 0; } catch (e) { o.units = null; }
      try { var b = getUnitBreakdown(ev, res); o.breakdown = b; o.display = sumDisplayUnits(b); o.limitUnits = sumLimitUnits(b); } catch (e) { o.breakdown = null; o.display = null; o.limitUnits = null; }
      evs[ev.id] = o;
    });
    var cov = null, covMap;
    try { covMap = getEventCoverage(res.events || [], res); } catch (e) { covMap = undefined; }
    if (covMap) { cov = {}; covMap.forEach(function (v, k) { cov[k] = v; }); }
    return JSON.stringify({ level: s.careLevel, limit: s.limit, weekUnits: kaigoWeekUnits_(res.events, res), monthUnits: s.monthUnits,
      welfareUnits: s.welfareUnits, totalUnits: s.totalUnits, pct: s.pct, copayRate: s.copayRate, copayAmt: copayAmt,
      fee: s.fee, expectedUnits: s.expectedUnits, feeExpected: s.feeExpected, events: evs, coverage: covMap === undefined ? 'throw' : cov });
  })()`, box);
}

const FIELDS = ['level', 'limit', 'weekUnits', 'monthUnits', 'welfareUnits', 'totalUnits', 'pct', 'copayRate', 'copayAmt', 'fee', 'expectedUnits', 'feeExpected'];

export function runParity(input) {
  const box = legacyBox(input);
  const spans = input.spans || {};
  const residents = (input.residents || []).filter((r) => r && typeof r.id === 'string');
  const got = NEW.compute({ ym: input.ym, asOf: input.asOf, rateMaster: input.rateMaster, office: input.office, baseUnitPrice: input.baseUnitPrice,
    residents: residents.map((r) => ({ id: r.id, spans: spans[r.id] || [], events: r.events, welfareEquipUnits: r.welfareEquipUnits, copayRate: r.copayRate })) });
  const diffs = [];
  let events = 0;
  if (!got.ok) return { ok: false, people: 0, events: 0, diffs: [{ id: '-', field: 'compute:' + got.error }] };
  for (const r of residents) {
    let old;
    try { old = JSON.parse(legacyOne(box, r)); } catch (e) { diffs.push({ id: r.id, field: 'legacy:throw' }); continue; }
    const nu = got.residents[r.id];
    if (!nu || !nu.ok) { diffs.push({ id: r.id, field: 'new:' + (nu ? nu.error : 'missing') }); continue; }
    for (const f of FIELDS) if (JSON.stringify(old[f]) !== JSON.stringify(nu[f])) diffs.push({ id: r.id, field: f });
    if (old.coverage === 'throw') { if (nu.coverage !== null) diffs.push({ id: r.id, field: 'coverage(throw)' }); }
    else if (JSON.stringify(old.coverage) !== JSON.stringify(nu.coverage)) {
      /* Map の並びは違ってよい。キーごとに比べる */
      const a = old.coverage || {}, b = nu.coverage || {};
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      if ((old.coverage === null) !== (nu.coverage === null) || [...keys].some((k) => a[k] !== b[k])) diffs.push({ id: r.id, field: 'coverage' });
    }
    for (const evId of Object.keys(old.events)) {
      events++;
      const o = old.events[evId], n = nu.events[evId];
      if (!n) { diffs.push({ id: r.id, field: 'event-missing' }); continue; }
      for (const f of ['units', 'display', 'limitUnits', 'breakdown']) if (JSON.stringify(o[f]) !== JSON.stringify(n[f])) diffs.push({ id: r.id, field: 'event.' + f });
    }
  }
  return { ok: diffs.length === 0, people: residents.length, events, diffs };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2];
  if (!file) { console.error('使い方: node check/cs_units_parity.mjs <材料.json>'); process.exit(2); }
  const input = JSON.parse(fs.readFileSync(file, 'utf8'));
  const r = runParity(input);
  console.log(`照合 ${input.ym}: ${r.people}名・${r.events}コマ → ${r.ok ? '全員一致' : '違い ' + r.diffs.length + '件'}`);
  if (!r.ok) {
    const byField = {};
    r.diffs.forEach((d) => { byField[d.field] = (byField[d.field] || 0) + 1; });
    console.log('違いの項目: ' + Object.entries(byField).map(([k, v]) => k + '=' + v).join(' / '));
    console.log('違いのある利用者の番号: ' + [...new Set(r.diffs.map((d) => d.id))].join(', '));
    process.exit(1);
  }
}
