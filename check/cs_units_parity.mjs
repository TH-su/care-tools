// 週間計画の単位・限度額: 旧い計算（2026-12-12 まで画面の中にあった式）と新しい計算（cs-units-calc.js・受け口 cs-units と同じファイル）が、
// 1人ずつ・1コマずつ同じ答えになるかの照合（2026-12-12・本人指示）。1つでも違えば違いとして数える（試験を甘くして通さない）。
// 出すのは利用者の番号・項目名・件数だけ（氏名・予定の中身は出さない）。
//
// ★旧い答えの置き場（2026-12-12 代表者の指示「画面は受け口の結果を読むだけ」で画面から計算を消した）:
//   画面から計算を消したので、画面の HTML からは旧い式を切り出せない。そこで、消す前の画面（f22aeec と同じ切り出しの指紋）の計算で
//   試験の材料の旧い答えを数えて check/fixtures/cs-units-pairs.json に固定した（材料の指紋 → 1人ずつの旧い答え）。
//   照合はこの固定の答えと新しい計算を比べる。固定の答えを作った時の切り出しの指紋（legacySha）が LEGACY_SHA と同じことも試験で確かめる。
//   材料が固定の中に無い時は「旧い答えなし」として違いに数える（黙って一致にしない）。
//   作り直す時（材料を足した時）だけ、消す前の画面を渡して記録する:
//     CS_UNITS_RECORD=<消す前の care-schedule.html> node check/unit/cs_units_calc_test.js
//   （例: git show 97dbe13:care-schedule.html > /tmp/x.html。記録の時は切り出しの指紋が LEGACY_SHA と同じでなければ止まる）
//
// ★比べる「新しい計算」は、切り捨てに戻した計算（2027-01-02 代表者の指示「率を掛けるたびに四捨五入」）:
//   旧い画面は切り捨てなので、今の cs-units-calc.js に下の TRUNC_BACK（今の行 → 前の切り捨ての行）を当てて「切り捨てに戻した計算」を組み立て、
//   固定の答えと比べる。これで、四捨五入で変えたのが一覧の行だけで、ほかの式は旧い画面のままだと確かめられる。
//   一覧の行は今の計算にちょうど1か所ずつ当たること（当たらなければ止まる）。四捨五入の答えそのものは cs_units_calc_test.js の7章が手計算で確かめる。
//
// 使い方（材料を渡す照合は、材料の旧い答えが固定の中にある時だけ使える）:
//   node check/cs_units_parity.mjs <材料.json>
// 材料の形: { ym:'2026-11', asOf:'2026-11-30', baseUnitPrice, office, rateMaster,
//            residents:[{id, careLevel, welfareEquipUnits, copayRate, events:[{id, serviceType, category, dayOfWeek, startTime, endTime, bathing}]}],
//            spans:{ <利用者の番号>: [{from, to, level, src}] } }
//   residents[].careLevel は旧い計算が使う「その時に週間計画に入っていた介護度」、spans は新しい計算が使う日ごとの介護度。
// 試験の中から使う時は runParity(材料) を呼ぶ（{ok, people, events, diffs:[{id, field}]} を返す）。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { buildLegacy, LEGACY_SHA } from './cs-units-legacy-build.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/* 今の行 → 2027-01-02 の四捨五入の前（切り捨て）の行。戻した行は前の式の字のまま（浮動小数の端まで旧い画面と同じにするため） */
export const TRUNC_BACK = [
  ['単位×率の分',
    'function pctOf(units, pct) { return Math.floor((units * Math.round(pct * 1000) + 50000) / 100000); }',
    'function pctOf(units, pct) { return Math.floor(units * pct / 100); }'],
  ['単位×（1＋率）',
    'function pctUp(units, pct) { return pctOf(units, 100 + pct); }',
    'function pctUp(units, pct) { return Math.floor(units * (1 + pct / 100)); }'],
  ['訪問の時間帯（段の表の値がある時は、いつもその値に足す）',
    'if (zone && tierUnits !== undefined && tierUnits !== pctUp(base, tokuteijigyoPct)) return { label: codeKey, units: pctUp(tierUnits, zone.pct), base: base };',
    'if (zone && tierUnits !== undefined) return { label: codeKey, units: tierUnits + Math.floor(tierUnits * zone.pct / 100), base: base };'],
  ['訪問の時間帯（段の表の値が無い時は、基本に足す）',
    'if (zone) units = pctUp(units, zone.pct);',
    'if (zone) units += Math.floor(base * zone.pct / 100);'],
  ['訪問の特定事業所加算（基本に足す）',
    'if (tokuteijigyoPct > 0) units = pctUp(units, tokuteijigyoPct);',
    'if (tokuteijigyoPct > 0) units += Math.floor(base * tokuteijigyoPct / 100);'],
];
/* 一覧の数と中身の指紋。試験が固定の値と比べる（行を足すだけで関係の無い式の変更が照合を通るのを防ぐ） */
export function truncInfo(list = TRUNC_BACK) {
  return [list.length, crypto.createHash('sha256').update(JSON.stringify(list)).digest('hex')];
}
export function truncSource(src) {
  return TRUNC_BACK.reduce((s, [name, now, before]) => {
    const hit = s.split(now).length - 1;
    if (hit !== 1) throw new Error('切り捨てに戻す行が1か所に当たりません（' + hit + 'か所）: ' + name);
    return s.replace(now, () => before);
  }, src);
}
/* 文字列の計算を、ほかの写しに触れずに読み込む */
export function loadCalc(src) {
  const m = { exports: {} };
  new Function('module', 'globalThis', src)(m, {});
  return m.exports;
}
const truncCalc = () => loadCalc(truncSource(fs.readFileSync(path.join(ROOT, 'cs-units-calc.js'), 'utf8')));
let NEW = truncCalc();
/* 試験から、わざと式を変えた新しい計算を差し込むための口（照合が違いを見逃さないことの確かめに使う）。null で切り捨てに戻した計算へ */
export function useNewCalc(mod) { NEW = mod || truncCalc(); }
const PAIRS_FILE = path.join(ROOT, 'check', 'fixtures', 'cs-units-pairs.json');
const RECORD = process.env.CS_UNITS_RECORD || '';
let LEGACY_SRC = null, PAIRS = null;
if (RECORD) {
  const b = buildLegacy(fs.readFileSync(RECORD, 'utf8'));
  if (b.sha !== LEGACY_SHA) throw new Error('記録に渡した画面の切り出しの指紋が LEGACY_SHA と違います（消す前の画面を渡してください）');
  LEGACY_SRC = b.body;
  PAIRS = { legacySha: LEGACY_SHA, answers: {} };
} else {
  try { PAIRS = JSON.parse(fs.readFileSync(PAIRS_FILE, 'utf8')); } catch (e) { PAIRS = { legacySha: '', answers: {} }; }
}
/* 固定の答えの中身（作った時の切り出しの指紋と、答えの数・答え全体の指紋）。試験が確かめる */
export function pairsInfo() {
  const a = (PAIRS && PAIRS.answers) || {};
  return { legacySha: PAIRS && PAIRS.legacySha, count: Object.keys(a).length,
    sha: crypto.createHash('sha256').update(JSON.stringify(a)).digest('hex') };
}
/* 記録の時だけ: 集めた旧い答えをファイルへ書く */
export function savePairs() {
  if (!RECORD) return false;
  fs.writeFileSync(PAIRS_FILE, JSON.stringify(PAIRS) + '\n');
  return true;
}
function inputKey(input, r) {
  /* 旧い計算に効くのは、事業所・報酬マスタ・施設の単価とその方（介護度・福祉用具・負担割合・予定） */
  return crypto.createHash('sha256').update(JSON.stringify([input.baseUnitPrice === undefined ? null : input.baseUnitPrice,
    input.office === undefined ? null : input.office, input.rateMaster === undefined ? null : input.rateMaster, r])).digest('hex').slice(0, 32);
}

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

/* ★旧い計算と違ってよい所（2027-01-02 本人指示「通所の処遇改善の数え方を直して」）:
     通所の1コマで、事業所情報の処遇改善の率と同一建物減算の両方が 0 より大きい時だけ、
     旧い計算は「減算を引く前の単位に率を掛けてから減算を引く」、新しい計算は「減算を引いた後の単位に率を掛ける」。
     違ってよいのは、その1コマの単位（units）と内訳の「処遇改善加算」の行だけ。旧い答えから新しい式の期待値を作って比べる
     （週・月の単位・限度額・自己負担・display・limitUnits は旧い答えと同じでなければ違いに数える）。 */
let FIXED = 0;
export function fixedCount() { return FIXED; }
function daycareFix(input, ev, o) {
  const a = (input.office && typeof input.office === 'object' && !Array.isArray(input.office) && input.office.daycareAddons) || {};
  const n = Number(a.nursingKasan) || 0, g = Number(a.douitsuGensan) || 0;
  if (!ev || ev.serviceType === 'visit' || !(n > 0) || !(g > 0) || !Array.isArray(o.breakdown) || typeof o.display !== 'number') return o;
  if (!o.breakdown.some((r) => r.label === '同一建物減算')) return o;   /* 算定対象外（介護度に表が無い）などは旧い答えのまま */
  const after = Math.max(0, o.display - g);
  const units = Math.floor(after * (1 + n / 100));
  const nu = units - after;
  const breakdown = [];
  o.breakdown.forEach((r) => {
    if (r.label === '処遇改善加算') return;
    if (r.label === '同一建物減算' && nu > 0) breakdown.push({ label: '処遇改善加算', units: nu, outsideLimit: true });
    breakdown.push(r);
  });
  FIXED++;
  return { units, display: o.display, limitUnits: o.limitUnits, breakdown };
}

export function runParity(input) {
  const box = RECORD ? legacyBox(input) : null;
  const spans = input.spans || {};
  const residents = (input.residents || []).filter((r) => r && typeof r.id === 'string');
  const got = NEW.compute({ ym: input.ym, asOf: input.asOf, rateMaster: input.rateMaster, office: input.office, baseUnitPrice: input.baseUnitPrice,
    residents: residents.map((r) => ({ id: r.id, spans: spans[r.id] || [], events: r.events, welfareEquipUnits: r.welfareEquipUnits, copayRate: r.copayRate })) });
  const diffs = [];
  let events = 0;
  if (!got.ok) return { ok: false, people: 0, events: 0, diffs: [{ id: '-', field: 'compute:' + got.error }] };
  for (const r of residents) {
    let old;
    const key = inputKey(input, r);
    if (RECORD) {
      try { PAIRS.answers[key] = JSON.parse(legacyOne(box, r)); } catch (e) { PAIRS.answers[key] = 'throw'; }
    }
    old = PAIRS.answers[key];
    if (old === undefined) { diffs.push({ id: r.id, field: 'legacy:missing' }); continue; }
    if (old === 'throw') { diffs.push({ id: r.id, field: 'legacy:throw' }); continue; }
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
      const n = nu.events[evId];
      const o = daycareFix(input, (r.events || []).find((e) => e && String(e.id) === evId), old.events[evId]);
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
