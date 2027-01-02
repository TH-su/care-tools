/* 週間計画の単位・限度額の計算の純関数（cs-units-calc.js）の試験（2026-12-12 新設・本人指示）
   実行: node check/unit/cs_units_calc_test.js
   何を守るか:
     1. 介護度が月の中で1つなら、旧い画面の計算（care-schedule.html から check/cs-units-legacy-build.mjs で切り出したもの）と1人ずつ・1コマずつ同じ（架空の利用者を乱数で多数作って照合）
     2. 月の途中で介護度が変わる月は、重い方の限度額・介護度の日数で按分した月の単位（代表者の決定 2026-12-12）
     3. 期間の外・期間の無い日・どれにも入らない日の知らせ
     4. 崩れた入力で例外を外へ出さない
     5. 照合の道具は違いがあれば止まる（甘くしていないことの確かめ）
   氏名は使わない（利用者は番号だけ・架空）。
   ★旧い計算の置き場（2026-12-12 代表者の指示で画面から計算を消した時に変えた）:
     1 と 5 の「旧い計算」は、画面から切り出すのをやめ、消す前の画面（切り出しの指紋が LEGACY_SHA＝f22aeec と同じ）で数えて
     check/fixtures/cs-units-pairs.json に固定した答えを使う（画面に式が無くなり切り出せないため）。材料・期待値・回数は変えていない。
     6 は「固定の答えを作った時の切り出しの指紋が LEGACY_SHA と同じ」と「固定の答えの数と指紋」を確かめる形に置き換えた。
     材料を変えると固定の答えに無い材料になり、照合が「旧い答えなし」で落ちる（作り直しは cs_units_parity.mjs の頭の手順）。 */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'cs-units-calc.js'));

/* 固定の答え（check/fixtures/cs-units-pairs.json）の数と、答え全体の sha256。作り直した時だけ書き換える */
const PAIRS_PIN = [504, 'd487478f790bc906d1f24ee1c783d077d0b6d2d6d32ae734349850ae1ac0ee13'];

let pass = 0, fail = 0;
function ok(name, cond) { if (cond) pass++; else { fail++; console.log('  ✗ ' + name); } }
function eq(name, a, b) { ok(name + '（' + JSON.stringify(a) + ' / ' + JSON.stringify(b) + '）', JSON.stringify(a) === JSON.stringify(b)); }

/* 乱数（種つき・毎回同じ） */
let seed = 20261212;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function pick(a) { return a[Math.floor(rnd() * a.length)]; }
function hhmm(m) { return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }

const LEVELS = ['', '要支援1', '要支援2', '要介護1', '要介護2', '要介護3', '要介護4', '要介護5', '事業対象者', '自立'];
const CATS = ['身体０１', '身体１', '身体２', '身体１生活１', '身体１生活２', '生活２', '生活３', 'A21121', 'A21221', 'A2111', 'A21211', '不明な区分', ''];
function fakeEvents(n) {
  const evs = [];
  for (let i = 0; i < n; i++) {
    const dc = rnd() < 0.3;
    const st = Math.floor(rnd() * 23) * 60 + pick([0, 15, 30, 45]);
    const dur = dc ? pick([180, 240, 270, 300, 330, 360, 420, 480, 540]) : pick([15, 20, 30, 45, 60, 90]);
    evs.push({ id: 'e' + i, serviceType: dc ? 'daycare' : 'visit', category: dc ? undefined : pick(CATS), dayOfWeek: Math.floor(rnd() * 7),
      startTime: hhmm(st), endTime: hhmm(Math.min(24 * 60, st + dur)), bathing: rnd() < 0.5, detail: '架空', notes: '' });
  }
  return evs;
}
function fakeOffice() {
  return { unitPrice: pick([undefined, 10, 10.27, 11.4]),
    visitAddons: { tokuteijigyo: pick([0, 3, 5, 10, 20]), svcStrength: pick([0, 1, 3, 6]), chiikiKasan: pick([0, 10, 15]),
      nursingKasan: pick([0, 13.7, 22.4, 24.5]), douitsuGensan: pick([0, 10, 12, 15]) },
    daycareAddons: { bathingType: pick([0, 40, 55]), heavyCare: pick([0, 45]), dementia: pick([0, 60]), indvTraining: pick([0, 20, 56, 76]),
      svcStrength: pick([0, 6, 18, 22]), nursingKasan: pick([0, 5.9, 8.1, 9.2]), douitsuGensan: pick([0, 47, 94]) } };
}
function fakeRates() {
  const m = JSON.parse(JSON.stringify(C.DEFAULT_RATES));
  m.facilityType = pick(['jutaku', 'jutaku', 'tokutei', 'sakoju', 'ふめい']);
  if (rnd() < 0.3) m.careLimits['要介護3'] = pick([27048, 0, 'x', 30000]);
  if (rnd() < 0.2) m.visitBase['身体１'] = pick([250, 'x', -1]);
  if (rnd() < 0.2) delete m.daycareBase;
  if (rnd() < 0.2) m.timeZones = [{ startH: 0, endH: 7, label: '深夜加算', pct: 50 }];
  if (rnd() < 0.1) return null;
  return m;
}
function monthSpan(ym, lv) { return [{ from: ym + '-01', to: ym + '-' + String(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()).padStart(2, '0'), level: lv, src: 'cert' }]; }

(async () => {
  const { runParity } = await import(path.join(ROOT, 'check', 'cs_units_parity.mjs'));

  console.log('1. 介護度が月の中で1つなら旧い計算と同じ（架空・乱数 60 回 × 6〜10名）');
  let people = 0, events = 0, diffs = 0, fixInput = null;
  const { fixedCount } = await import(pathToFileURL(path.join(ROOT, 'check', 'cs_units_parity.mjs')).href);
  for (let round = 0; round < 60; round++) {
    const ym = pick(['2026-11', '2026-02', '2027-01']);
    const residents = [], spans = {};
    const n = 6 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      const id = 'r' + round + '_' + i, lv = pick(LEVELS);
      residents.push({ id, careLevel: lv, welfareEquipUnits: pick([0, 0, 500, 1200, 'x']), copayRate: pick([1, 2, 3, undefined]), events: fakeEvents(Math.floor(rnd() * 14)) });
      spans[id] = monthSpan(ym, lv);
    }
    const inp = { ym, asOf: ym + '-15', baseUnitPrice: pick([undefined, 10.27, 10.84]), office: pick([fakeOffice(), fakeOffice(), null]), rateMaster: fakeRates(), residents, spans };
    const f0 = fixedCount();
    const r = runParity(inp);
    if (!fixInput && fixedCount() - f0 >= 5) fixInput = inp;
    people += r.people; events += r.events; diffs += r.diffs.length;
    if (!r.ok) console.log('    違い: ' + JSON.stringify(r.diffs.slice(0, 5)));
  }
  ok(`全員一致（${people}名・${events}コマ）`, diffs === 0 && people > 300 && events > 1000);
  /* 通所の処遇改善の数え方を直した所（2027-01-02）: 旧い答えから作った期待値と比べたコマが実際にある */
  ok(`直した式で比べた通所のコマがある（${fixedCount()}コマ）`, fixedCount() > 50 && fixedCount() < events / 2);

  console.log('1b. 通所の処遇改善加算は、同一建物減算を引いた後の単位に掛ける（2027-01-02 本人指示）');
  {
    const one = (addons, evs2) => C.compute({ ym: '2026-11', asOf: '2026-11-15', rateMaster: null, baseUnitPrice: 10, office: { daycareAddons: addons },
      residents: [{ id: 'k', spans: monthSpan('2026-11', '要介護3'), events: evs2 }] }).residents.k;
    const dEvs = [{ id: 'd', serviceType: 'daycare', dayOfWeek: 1, startTime: '09:00', endTime: '16:10', bathing: true },
                  { id: 'z', serviceType: 'daycare', dayOfWeek: 2, startTime: '09:00', endTime: '12:10', bathing: false }];
    const k = one({ bathingType: 40, nursingKasan: 11.8, douitsuGensan: 94 }, dEvs);
    /* 887＋40＝927 → 減算の後 833 → ×1.118＝931.29… → 931（前の数え方は 927×1.118＝1036 → −94＝942） */
    eq('7時間以上・入浴あり: 1回の単位', k.events.d.units, 931);
    eq('7時間以上・入浴あり: 内訳', k.events.d.breakdown, [{ label: '通所介護', units: 887 }, { label: '入浴介助加算', units: 40 },
      { label: '処遇改善加算', units: 98, outsideLimit: true }, { label: '同一建物減算', units: -94, hideInDisplay: true }]);
    /* 479 → 減算の後 385 → ×1.118＝430.43 → 430 */
    eq('3時間以上・入浴なし: 1回の単位', k.events.z.units, 430);
    eq('1回の単位＝内訳の合計（減算と処遇改善を含む）', k.events.d.units, k.events.d.breakdown.reduce((t, r) => t + r.units, 0));
    eq('限度額に数える単位は減算の後（処遇改善は入れない）', k.events.d.limitUnits, 833);
    /* 端数が .5 以上でも切り捨て: 887 → 減算の後 793 → ×1.118＝886.57… → 886 */
    const kf = one({ nursingKasan: 11.8, douitsuGensan: 94 }, dEvs);
    eq('7時間以上・入浴なし: 端数は切り捨て', kf.events.d.units, 886);
    const kn = one({ nursingKasan: -150, douitsuGensan: 0 }, dEvs);
    eq('率が崩れて負でも、1回の単位を負にしない', kn.events.d.units, 0);
    const k0 = one({ bathingType: 40, nursingKasan: 0, douitsuGensan: 94 }, dEvs);
    eq('率が 0 なら減算を引くだけ', k0.events.d.units, 833);
    const k1 = one({ bathingType: 40, nursingKasan: 11.8, douitsuGensan: 0 }, dEvs);
    eq('減算が 0 なら今までと同じ（927×1.118 → 1036）', k1.events.d.units, 1036);
    eq('週・月の単位は処遇改善の数え方で変わらない', [k.weekUnits, k.monthUnits], [k1.weekUnits, k1.monthUnits]);
    const k2 = one({ nursingKasan: 11.8, douitsuGensan: 5000 }, dEvs);
    eq('減算の方が大きい時は 0（負にしない・処遇改善の行も出さない）', [k2.events.d.units, k2.events.d.breakdown.some((r) => r.label === '処遇改善加算')], [0, false]);
  }

  console.log('2. 月の途中で介護度が変わる月');
  const evs = [{ id: 'd1', serviceType: 'daycare', dayOfWeek: 1, startTime: '09:00', endTime: '16:00', bathing: true },
               { id: 'v1', serviceType: 'visit', category: '身体１', dayOfWeek: 2, startTime: '10:00', endTime: '10:29' }];
  const mixed = C.compute({ ym: '2026-11', asOf: '2026-11-20', office: null, rateMaster: null, residents: [{ id: 'm1', events: evs,
    spans: [{ from: '2026-11-01', to: '2026-11-14', level: '要介護1', src: 'hist' }, { from: '2026-11-15', to: '2026-11-30', level: '要介護3', src: 'cert' }] }] });
  const m = mixed.residents.m1;
  eq('限度額は重い方（要介護3）', m.limit, 27048);
  eq('基準の日の介護度', m.level, '要介護3');
  eq('介護度ごとの日数', m.levels, [{ level: '要介護1', days: 14 }, { level: '要介護3', days: 16 }]);
  const w1 = 649 + 244, w3 = 887 + 244;   /* 通所 9:00-16:00＝7時間で7h区分＋身体１（加算なし） */
  eq('月の単位は日数で按分して四捨五入', m.monthUnits, Math.round(w1 * 4.3 * 14 / 30 + w3 * 4.3 * 16 / 30));
  eq('週の単位は基準の日の介護度', m.weekUnits, w3);
  ok('知らせに介護度の変わり目がある', m.notices.some((x) => x.kind === 'change'));

  console.log('3. 期間の外・期間の無い日の知らせ');
  const o = C.compute({ ym: '2026-11', asOf: '2026-11-01', residents: [{ id: 'o1', events: [],
    spans: [{ from: '2026-11-01', to: '2026-11-10', level: '要介護2', src: 'cert' }, { from: '2026-11-11', to: '2026-11-30', level: '要介護2', src: 'outside' }] }] }).residents.o1;
  eq('期間の外の日数', o.notices.find((x) => x.kind === 'outside'), { kind: 'outside', days: 20 });
  ok('同じ介護度なら変わり目の知らせは出さない', !o.notices.some((x) => x.kind === 'change'));
  const none = C.compute({ ym: '2026-11', residents: [{ id: 'n1', events: [], spans: [] }] }).residents.n1;
  eq('どれにも入らない日は介護度なし・限度額なし', [none.level, none.limit, none.notices[0]], ['', null, { kind: 'none', days: 30 }]);
  /* 期間に穴がある月（反証レビュー 2026-12-12 の指摘）: 穴の日は近い日の介護度で埋め、変わり目とは数えず、旧い計算と同じ答え */
  const holeEvs = [{ id: 'h1', serviceType: 'daycare', dayOfWeek: 1, startTime: '09:00', endTime: '16:00', bathing: false },
    { id: 'h2', serviceType: 'visit', category: '身体１', dayOfWeek: 2, startTime: '10:00', endTime: '10:30' }];
  for (const asOf of ['2026-11-05', '2026-11-20']) {
    const hp = runParity({ ym: '2026-11', asOf, residents: [{ id: 'h', careLevel: '要介護2', events: holeEvs }],
      spans: { h: [{ from: '2026-11-16', to: '2026-11-30', level: '要介護2', src: 'cert' }] } });
    ok('前半が穴の月も旧い計算と同じ（基準日 ' + asOf + '）' + JSON.stringify(hp.diffs), hp.ok);
  }
  const hn = C.compute({ ym: '2026-11', residents: [{ id: 'h', events: holeEvs, spans: [{ from: '2026-11-16', to: '2026-11-30', level: '要介護2', src: 'cert' }] }] }).residents.h;
  eq('穴の日数は知らせに出し、変わり目は出さない', hn.notices, [{ kind: 'none', days: 15 }]);

  console.log('4. 崩れた入力');
  let threw = false, res;
  try {
    res = C.compute({ ym: '2026-11', residents: [null, { id: 'b1', events: 'x', spans: 'x' }, { id: 'b2', events: [null, { id: 'e', serviceType: 'daycare' }], spans: [{ from: 1 }] }, { id: '' }] });
  } catch (e) { threw = true; }
  ok('例外を外へ出さない', !threw && res.ok && res.residents.b1.ok);
  ok('介護度の無い日の時刻の無い通所は0単位（旧い計算と同じ）', res.residents.b2.events.e.units === 0);
  eq('月が読めない時は断る', C.compute({ ym: '2026-13' }), { ok: false, error: 'ym' });
  ok('引数を書き換えない', (() => { const q = { ym: '2026-11', rateMaster: { careLimits: {} }, residents: [{ id: 'x', events: [], spans: [] }] }; const s = JSON.stringify(q); C.compute(q); return JSON.stringify(q) === s; })());

  console.log('4b. 名前が特別な語でも黙って消えない');
  const pr = C.compute({ ym: '2026-11', residents: [{ id: '__proto__', events: [{ id: '__proto__', serviceType: 'visit', category: '身体１', dayOfWeek: 1, startTime: '10:00', endTime: '10:30' }],
    spans: monthSpan('2026-11', '__proto__') }] });
  const prr = JSON.parse(JSON.stringify(pr)).residents;
  ok('番号 __proto__ の方が答えに残る', !!prr && Object.prototype.hasOwnProperty.call(prr, '__proto__'));
  const p1 = prr && prr['__proto__'];
  ok('介護度 __proto__ でも月の単位が数になり、予定も残る', !!p1 && typeof p1.monthUnits === 'number' && p1.levels.length === 1 && Object.prototype.hasOwnProperty.call(p1.events, '__proto__'));
  /* 施設の既定の単価が数でない時は、画面と同じく使わない */
  const bs = runParity({ ym: '2026-11', baseUnitPrice: '10.84', residents: [{ id: 's1', careLevel: '要介護1', events: holeEvs }], spans: { s1: monthSpan('2026-11', '要介護1') } });
  const bsn = C.compute({ ym: '2026-11', baseUnitPrice: '10.84', residents: [] });
  ok('文字の単価は使わない（' + bsn.unitPrice + '）', bs.ok && bsn.unitPrice === C.DEFAULT_RATES.unitPrice);

  console.log('5. 照合の道具は違いがあれば止まる');
  const bad = runParity({ ym: '2026-11', residents: [{ id: 'p1', careLevel: '要介護2', events: evs }], spans: { p1: monthSpan('2026-11', '要介護3') } });
  ok('介護度が違えば違いとして数える', !bad.ok && bad.diffs.some((d) => d.field === 'limit') && bad.diffs.some((d) => d.field === 'monthUnits'));

  /* わざと式を変えた新しい計算を照合に通し、違いが出ることを確かめる（3通り） */
  const { useNewCalc } = await import(pathToFileURL(path.join(ROOT, 'check', 'cs_units_parity.mjs')).href);
  const srcNew = fs.readFileSync(path.join(ROOT, 'cs-units-calc.js'), 'utf8');
  const MUT = [
    ['月の週数を変える', 'var WEEKS_PER_MONTH = 4.3;', 'var WEEKS_PER_MONTH = 4.4;'],
    ['月の単位の丸めを切り捨てにする', 'monthUnits = Math.round(weekUnits * WEEKS_PER_MONTH) + sogo;', 'monthUnits = Math.floor(weekUnits * WEEKS_PER_MONTH) + sogo;'],
    ['限度額を超えた分の上限を外す', 'var cappedUnits = limit ? Math.min(limit, totalUnits) : totalUnits;', 'var cappedUnits = totalUnits;'],
  ];
  const mutInput = { ym: '2026-11', residents: [], spans: {} };
  for (let i = 0; i < 12; i++) {
    const id = 'm' + i, lv = ['要支援2', '要介護1', '要介護3', '要介護5'][i % 4];
    mutInput.residents.push({ id, careLevel: lv, events: fakeEvents(6 + (i % 4) * 8) });
    mutInput.spans[id] = monthSpan('2026-11', lv);
  }
  ok('式を変える前は一致する', runParity(mutInput).ok);
  /* 通所の処遇改善を前の数え方（減算を引く前に掛ける）へ戻すと、照合が違いを見つける */
  {
    const a2 = 'var units = Math.floor(Math.max(0, base + flat - okuriGensan) * (1 + nursingKasan / 100));';
    const b2 = 'var units = Math.max(0, Math.floor((base + flat) * (1 + nursingKasan / 100)) - okuriGensan);';
    ok('変える所が1か所ある: 通所の処遇改善を前の数え方へ戻す', srcNew.split(a2).length - 1 === 1);
    ok('直した式に当たる材料がある', !!fixInput && runParity(fixInput).ok);
    const m2 = { exports: {} };
    new Function('module', 'globalThis', srcNew.replace(a2, b2))(m2, {});
    useNewCalc(m2.exports);
    try { ok('照合が違いを見つける: 通所の処遇改善を前の数え方へ戻す', !!fixInput && !runParity(fixInput).ok); } finally { useNewCalc(null); }
  }
  for (const [name, a, b] of MUT) {
    const hit = srcNew.split(a).length - 1;
    ok('変える所が1か所ある: ' + name, hit === 1);
    const m = { exports: {} };
    new Function('module', 'globalThis', srcNew.replace(a, b))(m, {});
    useNewCalc(m.exports);
    try { ok('照合が違いを見つける: ' + name, !runParity(mutInput).ok); } finally { useNewCalc(null); }
  }

  console.log('6. 照合に使う旧い答えは、f22aeec の画面の計算（切り出しの指紋 LEGACY_SHA）で数えて固定したもの');
  const { LEGACY_SHA } = await import(pathToFileURL(path.join(ROOT, 'check', 'cs-units-legacy-build.mjs')).href);
  const { pairsInfo, savePairs } = await import(pathToFileURL(path.join(ROOT, 'check', 'cs_units_parity.mjs')).href);
  if (process.env.CS_UNITS_RECORD) { savePairs(); console.log('  （記録: 固定の答えを書き直しました ' + pairsInfo().count + '件・' + pairsInfo().sha.slice(0, 12) + '）'); }
  const pi = pairsInfo();
  eq('固定の答えを作った時の切り出しの指紋が f22aeec の時と同じ', pi.legacySha, LEGACY_SHA);
  eq('固定の答えの数と指紋が記録の時と同じ', [pi.count, pi.sha], PAIRS_PIN);
  const miss = runParity({ ym: '2026-11', residents: [{ id: 'q1', careLevel: '要介護2', events: [{ id: 'x', serviceType: 'visit', category: '身体１', dayOfWeek: 6, startTime: '23:10', endTime: '23:40' }] }],
    spans: { q1: monthSpan('2026-11', '要介護2') } });
  if (!process.env.CS_UNITS_RECORD) ok('固定の答えに無い材料は一致にしない', !miss.ok && miss.diffs.some((d) => d.field === 'legacy:missing'));

  console.log(`\ncs_units_calc_test: ${pass} 件合格 / ${fail} 件失敗`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
