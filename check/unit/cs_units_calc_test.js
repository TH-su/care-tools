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
     材料を変えると固定の答えに無い材料になり、照合が「旧い答えなし」で落ちる（作り直しは cs_units_parity.mjs の頭の手順）。
   ★2027-01-02 率を掛けるたびに四捨五入（代表者の指示）: 旧い画面は切り捨てなので、1〜6 の照合は「切り捨てに戻した計算」
     （cs_units_parity.mjs の TRUNC_BACK）で比べる。四捨五入の答えは 7 が手計算で、戻す一覧と7の場面の効き目は 8 が確かめる。 */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'cs-units-calc.js'));

/* 固定の答え（check/fixtures/cs-units-pairs.json）の数と、答え全体の sha256。作り直した時だけ書き換える */
const PAIRS_PIN = [504, 'd487478f790bc906d1f24ee1c783d077d0b6d2d6d32ae734349850ae1ac0ee13'];

/* 切り捨てへ戻す一覧（cs_units_parity.mjs の TRUNC_BACK）の数と中身の sha256。一覧を変えた時だけ、変えた理由を確かめてから書き換える
   （一覧に行を足すと、その式の変更は旧い答えとの照合に出なくなるため・反証レビュー 2027-01-02） */
const TRUNC_PIN = [5, 'dcb514a4e2bfc01768195bb6a0e576815f64aa49abb04887ce005c183bcfa50a'];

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

/* ── 7章の場面（2027-01-02 代表者の指示・老企第36号 第二の1(1)「割合を乗ずる計算を行う度に四捨五入」） ──
   calc（計算の部品）を受け取り、[組, 名前, 出た値, 期待値] を並べて返す。8章がわざと変えた部品にも同じ場面を通す。
   期待値は決まりから手で計算した物（計算の過程を各行に書く）。率・基本の単位は架空の組み合わせ。 */
function roundCases(calc) {
  const out = [];
  const add = (group, name, got, want) => out.push([group, name, got, want]);
  /* 訪問1コマ。base を渡すと、単位表に値の無い架空の区分「試験」の基本にする */
  const visit = (o) => {
    const rm = {};
    if (o.base !== undefined) rm.visitBase = { '試験': o.base };
    if (o.zonePct !== undefined) rm.timeZones = [{ startH: 18, endH: 22, label: '夜間加算', pct: o.zonePct }];
    const ev = (id, day) => ({ id, serviceType: 'visit', category: o.cat || '試験', dayOfWeek: day, startTime: o.at || '10:00', endTime: '23:50' });
    const r = calc.compute({ ym: '2026-11', asOf: '2026-11-15', baseUnitPrice: 10, rateMaster: rm, office: { visitAddons: o.a || {} },
      residents: [{ id: 'k', spans: monthSpan('2026-11', '要介護3'), events: [ev('v1', 1), ev('v2', 2)] }] }).residents.k;
    return Object.assign({ week: r.weekUnits, month: r.monthUnits }, r.events.v1);
  };
  const day = (o) => calc.compute({ ym: '2026-11', asOf: '2026-11-15', baseUnitPrice: 10,
    rateMaster: o.base === undefined ? {} : { daycareBase: { '要介護3': { '7h': o.base } } }, office: { daycareAddons: o.a || {} },
    residents: [{ id: 'k', spans: monthSpan('2026-11', '要介護3'),
      events: [{ id: 'd', serviceType: 'daycare', dayOfWeek: 1, startTime: '09:00', endTime: '16:10', bathing: !!o.bath }] }] }).residents.k.events.d;
  const sum = (b) => b.reduce((t, r) => t + r.units, 0);

  /* (a) サービスコード表（令和6年4月版）の実例。時間帯 → 特定事業所加算の順に、掛けるたびに四捨五入 */
  for (const [cat, at, pct, want, how] of [
    ['身体２', '19:00', 20, 581, '387×1.25＝483.75→484、484×1.2＝580.8→581'],
    ['身体２', '23:00', 20, 697, '387×1.5＝580.5→581、581×1.2＝697.2→697'],
    ['身体２', '19:00', 10, 532, '484×1.1＝532.4→532'],
    ['身体０１', '23:00', 10, 270, '163×1.5＝244.5→245、245×1.1＝269.5→270'],
    ['身体１', '23:00', 20, 439, '244×1.5＝366、366×1.2＝439.2→439'],
  ]) {
    const v = visit({ cat, at, a: { tokuteijigyo: pct } });
    /* 週は同じコマが2つ。月は 週×4.3 の四捨五入（丸めの位置は前のまま） */
    add('コード表', cat + '・' + at + '・' + pct + '%（' + how + '）', [v.units, v.display, v.limitUnits, v.week], [want, want, want, want * 2]);
  }
  /* 581×2＝1162、1162×4.3＝4996.6→4997 */
  add('コード表', '月の単位にも入る', visit({ cat: '身体２', at: '19:00', a: { tokuteijigyo: 20 } }).month, 4997);
  add('コード表', '名前は前と同じ', visit({ cat: '身体２', at: '23:00', a: { tokuteijigyo: 20 } }).breakdown, [{ label: '身体２深Ⅰ', units: 697 }]);
  /* 時間帯の加算が無くても、特定事業所加算の率を掛けたら四捨五入: 387×1.1＝425.7→426 */
  add('特定事業所加算', '身体２・昼・10%', visit({ cat: '身体２', a: { tokuteijigyo: 10 } }).units, 426);

  /* (b) 境目。x.5 ちょうどは切り上げ、その下は切り捨て、その上は切り上げ */
  for (const [base, at, pct, want, how] of [
    [390, '19:00', 25, 488, '487.5'], [245, '19:00', 25, 306, '306.25'], [387, '19:00', 25, 484, '483.75'],
    [163, '23:00', undefined, 245, '深夜50%: 244.5'],
    [249, '19:00', 1, 251, '架空の1%: 251.49'], [251, '19:00', 1, 254, '架空の1%: 253.51'],
    [170, '19:00', 15, 196, '架空の15%: 195.5（浮動小数では 195.49999…）'],
  ]) add('時間帯', base + '→' + how, visit({ base, at, zonePct: pct }).units, want);
  for (const [base, pct, want, how] of [
    [155, 10, 171, '170.5'], [183, 3, 188, '188.49'], [217, 3, 224, '223.51'], [170, 15, 196, '195.5（浮動小数では 195.49999…）'],
  ]) add('特定事業所加算', base + '×' + pct + '%→' + how, visit({ base, a: { tokuteijigyo: pct } }).units, want);
  for (const [base, pct, want, how] of [   /* 基本に「率を掛けた分」を足す */
    [170, 15, 196, '分 25.5→26'], [149, 1, 150, '分 1.49→1'], [151, 1, 153, '分 1.51→2'],
  ]) add('特別地域加算', base + '×' + pct + '%→' + how, [visit({ base, a: { chiikiKasan: pct } }).units, visit({ base, a: { chiikiKasan: pct } }).display], [want, want]);
  for (const [base, pct, want, how] of [
    [150, 15, 128, '127.5'], [241, 11, 214, '214.49'], [159, 11, 142, '141.51'], [250, 7, 233, '232.5（浮動小数では 232.49999…）'],
  ]) add('同一建物減算', base + '−' + pct + '%→' + how, visit({ base, a: { douitsuGensan: pct } }).units, want);
  for (const [base, pct, want, how] of [
    [500, 13.7, 569, '568.5'], [208, 13.7, 236, '236.496'], [157, 13.7, 179, '178.509'], [170, 15, 196, '195.5（浮動小数では 195.49999…）'],
  ]) add('処遇改善（訪問）', base + '×' + pct + '%→' + how, visit({ base, a: { nursingKasan: pct } }).units, want);
  for (const [base, pct, g, want, how] of [
    [500, 5.9, 0, 530, '529.5'], [547, 5.9, 47, 530, '減算の後 500→529.5'], [449, 5.9, 0, 475, '475.491'], [517, 5.9, 0, 548, '547.503'],
    [170, 15, 0, 196, '195.5（浮動小数では 195.49999…）'],
  ]) add('処遇改善（通所）', base + '−' + g + '×' + pct + '%→' + how, day({ base, a: { nursingKasan: pct, douitsuGensan: g } }).units, want);

  /* (c) 減算で丸め、処遇改善でもう一度丸める。
     150×0.85＝127.5→128、128×1.224＝156.672→157（まとめて掛けると 150×0.85×1.224＝156.06→156） */
  add('2段の丸め', '150・減算15%・処遇改善22.4%', visit({ base: 150, a: { douitsuGensan: 15, nursingKasan: 22.4 } }).units, 157);
  /* 154×0.88＝135.52→136、136×1.137＝154.632→155（まとめて掛けると 154.086…→154） */
  add('2段の丸め', '154・減算12%・処遇改善13.7%', visit({ base: 154, a: { douitsuGensan: 12, nursingKasan: 13.7 } }).units, 155);

  /* (d) 1回の単位＝内訳の合計。
     484×1.1＝532.4→532、387×0.15＝58.05→58、計590。590×0.88＝519.2→519（−71）、＋3＝522、522×1.224＝638.928→639（＋117） */
  const full = visit({ cat: '身体２', at: '19:00', a: { tokuteijigyo: 10, chiikiKasan: 15, douitsuGensan: 12, svcStrength: 3, nursingKasan: 22.4 } });
  add('内訳', '訪問・全部の加算と減算', [full.units, full.display, full.limitUnits, full.breakdown], [639, 593, 522, [
    { label: '身体２夜Ⅱ', units: 532 }, { label: '特別地域加算（+15%）', units: 58 }, { label: '同一建物減算（-12%）', units: -71, hideInDisplay: true },
    { label: 'サービス提供体制強化加算', units: 3 }, { label: '処遇改善加算', units: 117, outsideLimit: true }]]);
  /* 887＋45＋60＋20＋55＝1067、−47＝1020、1020×1.081＝1102.62→1103（＋83） */
  const dfull = day({ bath: true, a: { heavyCare: 45, dementia: 60, indvTraining: 20, bathingType: 55, douitsuGensan: 47, nursingKasan: 8.1 } });
  add('内訳', '通所・加算と減算', [dfull.units, dfull.display, dfull.limitUnits, dfull.breakdown.slice(-2)], [1103, 1067, 1020,
    [{ label: '処遇改善加算', units: 83, outsideLimit: true }, { label: '同一建物減算', units: -47, hideInDisplay: true }]]);
  for (const cat of ['身体０１', '身体１', '身体２', '生活３']) for (const at of ['10:00', '19:00', '23:00']) for (const a of [
    { tokuteijigyo: 3, nursingKasan: 24.5 }, { tokuteijigyo: 5, chiikiKasan: 15, douitsuGensan: 15 }, { chiikiKasan: 10, douitsuGensan: 12, svcStrength: 6, nursingKasan: 13.7 }]) {
    const v = visit({ cat, at, a });
    add('内訳の合計', '訪問 ' + cat + ' ' + at + ' ' + JSON.stringify(a), v.units, sum(v.breakdown));
  }
  for (const a of [{ nursingKasan: 9.2 }, { nursingKasan: 5.9, douitsuGensan: 47, svcStrength: 22 }, { douitsuGensan: 94, heavyCare: 45 }]) {
    const d = day({ a, bath: true });
    add('内訳の合計', '通所 ' + JSON.stringify(a), d.units, sum(d.breakdown));
  }
  return out;
}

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
    /* 端数は四捨五入: 887 → 減算の後 793 → ×1.118＝886.57… → 887（2027-01-02 に決まりが切り捨てから変わったので、期待値を 886 から直した） */
    const kf = one({ nursingKasan: 11.8, douitsuGensan: 94 }, dEvs);
    eq('7時間以上・入浴なし: 端数は四捨五入', kf.events.d.units, 887);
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
  const { TRUNC_BACK, truncInfo, truncSource, loadCalc } = await import(pathToFileURL(path.join(ROOT, 'check', 'cs_units_parity.mjs')).href);
  const srcNow = fs.readFileSync(path.join(ROOT, 'cs-units-calc.js'), 'utf8');
  const srcNew = truncSource(srcNow);   /* 照合が比べるのは切り捨てに戻した計算なので、わざと変えるのもその文字列（2027-01-02） */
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
    /* 丸めを小関数に寄せて行の文字が変わったので書き直した（変える中身は前と同じ・2027-01-02） */
    const a2 = 'var units = pctUp(Math.max(0, base + flat - okuriGensan), nursingKasan);';
    const b2 = 'var units = Math.max(0, pctUp(base + flat, nursingKasan) - okuriGensan);';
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

  console.log('7. 率を掛けるたびに小数点以下を四捨五入する（2027-01-02 代表者の指示・老企第36号 第二の1(1)）');
  for (const [group, name, got, want] of roundCases(C)) eq(group + ': ' + name, got, want);
  {
    const v1 = (cat, at, a) => C.compute({ ym: '2026-11', rateMaster: null, office: { visitAddons: a },
      residents: [{ id: 'k', spans: monthSpan('2026-11', '要介護3'), events: [{ id: 'v', serviceType: 'visit', category: cat, dayOfWeek: 1, startTime: at, endTime: '23:50' }] }] }).residents.k.events.v;
    /* 単位表に値がある型・総合事業は、表の値のまま */
    eq('表に値がある型は表の値（身体０１・夜・10%）', v1('身体０１', '19:00', { tokuteijigyo: 10 }).units, 224);
    eq('表に値がある型は表の値（身体２・昼・20%）', v1('身体２', '10:00', { tokuteijigyo: 20 }).units, 464);
    eq('総合事業は率を掛けない', v1('A2111', '23:00', { tokuteijigyo: 10, douitsuGensan: 12, nursingKasan: 13.7 }).units, 1176);
    eq('率が全部 0 なら基本のまま', v1('身体２', '10:00', { tokuteijigyo: 0, chiikiKasan: 0, douitsuGensan: 0, nursingKasan: 0 }).units, 387);
    eq('減算が100%を超える・処遇改善が負でも 1回の単位を負にしない', [v1('身体２', '10:00', { douitsuGensan: 150 }).units,
      v1('身体２', '10:00', { douitsuGensan: 150, nursingKasan: 13.7 }).units, v1('身体２', '10:00', { tokuteijigyo: -10, nursingKasan: -150 }).units], [0, 0, 387]);
  }

  console.log('7b. 報酬マスタの基本と段の表がそろっていない時は、時間帯つきも表の段の値から数える（昼と夜で値が混ざらない・反証レビュー 2027-01-02）');
  {
    /* 身体２・特定20%（段 Ⅰ）を 昼・夜（25%）・深夜（50%）で数えた display。既定は 基本387・段の表464（387×1.2＝464.4→464 でそろっている） */
    const three = (rm) => ['10:00', '19:00', '23:00'].map((at) => C.compute({ ym: '2026-11', rateMaster: rm, office: { visitAddons: { tokuteijigyo: 20 } },
      residents: [{ id: 'k', spans: monthSpan('2026-11', '要介護3'), events: [{ id: 'v', serviceType: 'visit', category: '身体２', dayOfWeek: 1, startTime: at, endTime: '23:50' }] }] }).residents.k.events.v.display);
    eq('そろっている既定の表: 基本から（484×1.2＝580.8→581・581×1.2＝697.2→697）', three({}), [464, 581, 697]);
    eq('基本だけ 420 に直した: 表の段 464 から（464×1.25＝580・464×1.5＝696）', three({ visitBase: { '身体２': 420 } }), [464, 580, 696]);
    eq('表の段だけ 500 に直した: 500 から（500×1.25＝625・500×1.5＝750）', three({ visitCodeTable: { '身体２Ⅰ': 500 } }), [500, 625, 750]);
    eq('基本が 0 で表の段だけある: 夜も 0 にしない', three({ visitBase: { '身体２': 0 } }), [464, 580, 696]);
    eq('基本の行が無く表の段だけある: 夜も 0 にしない', three({ visitBase: { '身体１': 244 } }), [464, 580, 696]);
    eq('表の段から数える時も四捨五入（470×1.25＝587.5→588・470×1.5＝705）', three({ visitCodeTable: { '身体２Ⅰ': 470 } }), [470, 588, 705]);
    /* 両方を直してそろえた: 420×1.2＝504。420×1.25＝525、525×1.2＝630。420×1.5＝630、630×1.2＝756 */
    eq('基本 420・段 504 とそろえて直した', three({ visitBase: { '身体２': 420 }, visitCodeTable: { '身体２Ⅰ': 504 } }), [504, 630, 756]);
  }

  console.log('8. 切り捨てへ戻す一覧と、7章の場面の効き目');
  eq('一覧の数と中身が固定の値と同じ', truncInfo(), TRUNC_PIN);
  {
    const same = (list) => JSON.stringify(truncInfo(list)) === JSON.stringify(TRUNC_PIN);
    ok('一覧に1行足すと固定の値と合わない', !same([...TRUNC_BACK, ['月の単位の丸め', 'Math.round(weekUnits', 'Math.floor(weekUnits']]));
    ok('行の中身だけ変えても固定の値と合わない', !same(TRUNC_BACK.map((r, i) => (i ? r : [r[0], r[1], r[2] + ' ']))));
  }
  for (const [name, now] of TRUNC_BACK) ok('今の計算にちょうど1か所ある: ' + name, srcNow.split(now).length - 1 === 1);
  {
    let stopped = false;
    try { truncSource(srcNow.replace(TRUNC_BACK[1][1], '')); } catch (e) { stopped = true; }
    ok('一覧の行が当たらなければ止まる', stopped);
  }
  {
    /* 丸めをわざと変えた計算を7章の場面に通し、どの組が違いを見つけたかを見る */
    const missed = (src) => new Set(roundCases(loadCalc(src)).filter(([, , got, want]) => JSON.stringify(got) !== JSON.stringify(want)).map(([group]) => group));
    const PCT = ['時間帯', '特定事業所加算', '同一建物減算', '処遇改善（訪問）', '処遇改善（通所）'];
    const change = (name, a, b, groups) => {
      ok('変える所が1か所ある: ' + name, srcNow.split(a).length - 1 === 1);
      const got = missed(srcNow.replace(a, () => b));
      for (const g of groups) ok(name + ' → 「' + g + '」の場面が見つける', got.has(g));
    };
    eq('変える前は全部合う', [...missed(srcNow)], []);
    change('四捨五入を切り捨てに戻す', '+ 50000) / 100000)', ') / 100000)', ['コード表', ...PCT, '特別地域加算', '2段の丸め', '内訳']);
    change('四捨五入を切り上げにする', '+ 50000) / 100000)', '+ 99999) / 100000)', ['コード表', ...PCT, '特別地域加算']);
    change('浮動小数のまま掛けて丸める', TRUNC_BACK[1][1], 'function pctUp(units, pct) { return Math.round(units * (1 + pct / 100)); }', PCT);
    change('特定事業所加算を基本に足す（時間帯の後に掛けない）', TRUNC_BACK[4][1], 'if (tokuteijigyoPct > 0) units += pctOf(base, tokuteijigyoPct);', ['コード表']);
  }

  console.log(`\ncs_units_calc_test: ${pass} 件合格 / ${fail} 件失敗`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
