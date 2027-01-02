/* cs-units-calc.js — 週間計画の介護報酬の単位・区分支給限度額の計算の純関数（2026-12-12 新設・本人指示）
 *
 * 置き場は2つで、中身は1バイトも変えない:
 *   - care-tools 直下（この写しが正本。試験 check/unit/cs_units_calc_test.js と 11月の照合 check/cs_units_parity.mjs が読む）
 *   - care-backend の supabase/functions/cs-units/vendor/cs-units-calc.js（受け口 cs-units が読む・MANIFEST.json に sha256）
 * 画面（週間計画）はこのファイルを読まない。受け口 cs-units が返した数を出すだけ（本人指示「画面は結果を読むだけ」）。
 *
 * 約束:
 *   1. 計算の式は 2026-12-12 時点の週間計画（care-schedule.html f22aeec）の getVisitCodeUnits・calcVisitUnits・calcDaycareUnits・
 *      getUnitBreakdown・sumDisplayUnits・sogoMonthlyUnits_・kaigoWeekUnits_・getEventCoverage・computeResidentSummary・
 *      renderSummaryBar の自己負担の式を、名前の対応が分かる形で写したもの。端数の切り捨て・四捨五入の位置を変えない
 *      ★旧い画面と違う所の1つ目（2027-01-02 本人指示）: 通所の処遇改善加算は、同一建物減算を引いた後の単位に掛ける
 *        （旧い画面は引く前に掛けていた。一次資料の決まりは「処遇改善加算を除く加減算後の単位数に率を掛ける」）。
 *        変わるのは通所の1コマの単位と内訳の処遇改善加算の行だけで、週・月の単位・限度額・自己負担は変わらない
 *      ★2つ目（2027-01-02 代表者の指示）: 率を掛けるたびに小数点以下を四捨五入する（老企第36号 第二の1(1)。旧い画面は切り捨て）。
 *        訪問は「基本 → 時間帯 → 四捨五入 → 特定事業所加算 → 四捨五入」の順（pctOf・pctUp の2つだけで丸める）。
 *        表に「区分＋段」の値があり、基本×特定事業所加算の率とそろっていない時（片方だけ直した時）の時間帯つきは、昼と同じく表の段の値 → 時間帯 → 四捨五入。
 *        請求では同一建物減算（訪問）と処遇改善加算は月の合計に率を掛けるので、1コマの減算後・処遇改善込みの単位は目安。
 *        週・月の単位と限度額との比べが変わりうるのは、訪問の単位表に値の無い型（時間帯つき・特定事業所加算つき）と特別地域加算だけ
 *        （減算と処遇改善の丸めは display の外）
 *   2. 介護度はここでは決めない。日ごとの介護度（spans）は呼び出し側（受け口が共通 DB の cs_care_levels から）が渡す
 *   3. 月の中で介護度が1つなら、答えは上の★2つのほかは旧い画面の計算と同じ（11月の照合で確かめる）
 *   4. 月の途中で介護度が変わる月（代表者の決定 2026-12-12「重い方の限度額」）:
 *        限度額＝その月の日に出てくる介護度の限度額のうち大きい方
 *        月の単位＝介護度ごとに「週の単位 × 4.3 × その介護度の日数 ÷ 月の日数」を足して四捨五入（仮置き）
 *        盤面の1コマの内訳・週の単位・限度額の色の判定に使う介護度は、基準の日（asOf・月の中に丸める）の介護度（仮置き）
 *   5. 形の崩れた入力で例外を外へ出さない（1人分が崩れていればその人だけ ok:false）
 *   6. DOM・通信・時計・端末の控えに触れない。引数を書き換えない
 */
(function (root) {
  'use strict';

  var VERSION = '2027-01-02b';
  var WEEKS_PER_MONTH = 4.3;

  /* ── 報酬マスタの既定（care-schedule.html の RATE_MASTER_DEFAULT の計算に使う部分の写し） ── */
  var DEFAULT_RATES = {
    facilityType: 'jutaku',
    feePerUnit: 10,
    unitPrice: 10.27,
    visitBase: { '身体０１': 163, '身体１': 244, '身体２': 387, '身体１生活１': 309, '身体１生活２': 449, '生活２': 179, '生活３': 220 },
    visitCodeTable: {
      '身体０１Ⅰ': 196, '身体１Ⅰ': 293, '身体２Ⅰ': 464, '身体１生活１Ⅰ': 371, '身体１生活２Ⅰ': 539, '生活２Ⅰ': 215, '生活３Ⅰ': 264,
      '身体０１Ⅱ': 179, '身体０１夜Ⅱ': 224, '生活２Ⅱ': 197, '生活３Ⅱ': 242
    },
    sogoVisit: {
      'A21121': { name: '訪問型独自サービス/211', label: '【A11】', units: 1000, mins: 45, step: 5 },
      'A21221': { name: '訪問型独自サービス/212', label: '【A12】', units: 1997, mins: 60, step: 5 },
      'A2111': { name: '訪問型独自サービス11', label: '【A21】', units: 1176, mins: 45, step: 5 },
      'A21211': { name: '訪問型独自サービス12', label: '【A22】', units: 2349, mins: 60, step: 5 }
    },
    daycareBase: {
      '要介護1': { '3h': 370, '4h': 388, '5h': 430, '6h': 551, '7h': 649, '8h': 672 },
      '要介護2': { '3h': 423, '4h': 444, '5h': 494, '6h': 634, '7h': 766, '8h': 794 },
      '要介護3': { '3h': 479, '4h': 502, '5h': 560, '6h': 717, '7h': 887, '8h': 919 },
      '要介護4': { '3h': 533, '4h': 560, '5h': 622, '6h': 800, '7h': 1009, '8h': 1044 },
      '要介護5': { '3h': 588, '4h': 617, '5h': 687, '6h': 882, '7h': 1130, '8h': 1170 }
    },
    careLimits: { '要支援1': 5032, '要支援2': 10531, '要介護1': 16765, '要介護2': 19705, '要介護3': 27048, '要介護4': 30938, '要介護5': 36217 },
    timeZones: [
      { startH: 0, endH: 6, label: '深夜加算', pct: 50 },
      { startH: 6, endH: 8, label: '早朝加算', pct: 25 },
      { startH: 18, endH: 22, label: '夜間加算', pct: 25 },
      { startH: 22, endH: 24, label: '深夜加算', pct: 50 }
    ],
    tokuteiTierMap: { 3: 'Ⅳ', 5: 'Ⅲ', 10: 'Ⅱ', 20: 'Ⅰ' },
    timeZoneShort: { '早朝加算': '夜', '夜間加算': '夜', '深夜加算': '深' }
  };

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function num(v, min, max) { var n = Number(v); if (!isFinite(n) || n < min || n > max) return null; return n; }
  function filled(o) { return !!(o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length); }
  var UNSAFE = { '__proto__': 1, 'prototype': 1, 'constructor': 1 };
  function safeKey(k) { return typeof k === 'string' && k !== '' && !UNSAFE[k]; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* rmNormUnitsTable_ の写し（filled の文は持たない） */
  function normTable(raw, def, min) {
    var lo = (typeof min === 'number') ? min : 0;
    if (!filled(raw)) return clone(def);
    var out = {};
    for (var k in raw) {
      if (!own(raw, k) || !safeKey(k)) continue;
      var n = num(raw[k], lo, 99999);
      if (n === null) { if (own(def, k)) out[k] = def[k]; continue; }
      out[k] = n;
    }
    if (!Object.keys(out).length) return clone(def);
    return out;
  }

  /* normalizeRateMaster_ のうち計算に使う項目だけの写し。baseUnitPrice は施設情報の既定（rmBaseUnitPrice_）。 */
  function normRates(raw, baseUnitPrice) {
    var d = DEFAULT_RATES;
    var bup = (typeof baseUnitPrice === 'number' ? num(baseUnitPrice, 1, 100) : null) || d.unitPrice;
    if (!isObj(raw)) { var m0 = clone(d); m0.unitPrice = bup; return m0; }
    var src = raw, m = {};
    m.facilityType = (src.facilityType === 'tokutei' || src.facilityType === 'sakoju' || src.facilityType === 'jutaku') ? src.facilityType : 'jutaku';
    m.feePerUnit = num(src.feePerUnit, 0.01, 1000) || d.feePerUnit;
    m.unitPrice = num(src.unitPrice, 1, 100) || bup;
    var zones = Array.isArray(src.timeZones) ? src.timeZones : null;
    if (!zones || !zones.length) m.timeZones = clone(d.timeZones);
    else {
      m.timeZones = [];
      zones.forEach(function (z) {
        var sh = num(z && z.startH, 0, 24), eh = num(z && z.endH, 0, 24), p = num(z && z.pct, 0, 500);
        if (sh === null || eh === null || p === null || eh <= sh) return;
        m.timeZones.push({ startH: sh, endH: eh, pct: p, label: typeof z.label === 'string' && z.label ? z.label : '時間帯加算' });
      });
      if (!m.timeZones.length) m.timeZones = clone(d.timeZones);
    }
    m.tokuteiTierMap = filled(src.tokuteiTierMap) ? Object.assign({}, src.tokuteiTierMap) : clone(d.tokuteiTierMap);
    m.timeZoneShort = filled(src.timeZoneShort) ? Object.assign({}, src.timeZoneShort) : clone(d.timeZoneShort);
    m.visitBase = normTable(src.visitBase, d.visitBase);
    m.visitCodeTable = normTable(src.visitCodeTable, d.visitCodeTable);
    m.careLimits = normTable(src.careLimits, d.careLimits, 1);
    if (!filled(src.sogoVisit)) m.sogoVisit = clone(d.sogoVisit);
    else {
      m.sogoVisit = {};
      for (var code in src.sogoVisit) {
        if (!own(src.sogoVisit, code) || !safeKey(code)) continue;
        var s = src.sogoVisit[code] || {};
        var u = num(s.units, 0, 99999);
        if (u === null) continue;
        m.sogoVisit[code] = { name: typeof s.name === 'string' && s.name ? s.name : code,
          label: typeof s.label === 'string' && s.label ? s.label : ('【' + code + '】'), units: u };
      }
      if (!Object.keys(m.sogoVisit).length) m.sogoVisit = clone(d.sogoVisit);
    }
    if (!filled(src.daycareBase)) m.daycareBase = clone(d.daycareBase);
    else {
      m.daycareBase = {};
      for (var lv in src.daycareBase) {
        if (!own(src.daycareBase, lv) || !safeKey(lv)) continue;
        var row = src.daycareBase[lv];
        if (!filled(row)) continue;
        var o = {};
        for (var tk in row) {
          if (!own(row, tk) || !safeKey(tk)) continue;
          var n = num(row[tk], 0, 99999);
          if (n === null) continue;
          o[tk] = n;
        }
        if (Object.keys(o).length) m.daycareBase[lv] = o;
      }
      if (!Object.keys(m.daycareBase).length) m.daycareBase = clone(d.daycareBase);
    }
    return m;
  }

  /* applyRateMaster_ ＋ DB.office の写し。計算の関数はこの ctx だけを見る */
  function makeCtx(rates, office) {
    var r = rates, T = {};
    T.VISIT_BASE_UNITS = Object.assign({}, r.visitBase);
    T.VISIT_CODE_TABLE = Object.assign({}, r.visitCodeTable);
    T.CARE_LIMITS = Object.assign({}, r.careLimits);
    T.TOKUTEI_TIER_MAP = Object.assign({}, r.tokuteiTierMap);
    T.TIME_ZONE_SHORT = Object.assign({}, r.timeZoneShort);
    T.TIME_SURCHARGE_ZONES = (r.timeZones || []).map(function (z) { return Object.assign({}, z); });
    T.DAYCARE_BASE_UNITS = {};
    for (var lv in (r.daycareBase || {})) T.DAYCARE_BASE_UNITS[lv] = Object.assign({}, r.daycareBase[lv]);
    T.SOGO_VISIT_CODES = {};
    for (var code in (r.sogoVisit || {})) {
      var s = r.sogoVisit[code];
      T.SOGO_VISIT_CODES[code] = { name: s.name, label: s.label, units: Number(s.units) || 0 };
    }
    T.FEE_PER_UNIT = Number(r.feePerUnit) || 10;
    T.facilityType = r.facilityType;
    T.rateUnitPrice = r.unitPrice;
    T.office = isObj(office) ? office : null;
    return T;
  }

  /* ── ここから下は画面の関数の写し（T は上の ctx） ── */
  function timeToMins(hhmm) { var p = hhmm.split(':').map(Number); return p[0] * 60 + p[1]; }
  function timeDiffMins(s, e) { return timeToMins(e) - timeToMins(s); }

  /* 率（%・小数3桁まで）を掛けて小数点以下を四捨五入（0.5 は切り上げ）。率を整数にしてから掛ける（170×1.15＝195.5 が浮動小数で 195.49… になり落ちるのを防ぐ） */
  function pctOf(units, pct) { return Math.floor((units * Math.round(pct * 1000) + 50000) / 100000); }   /* 単位 × 率 */
  function pctUp(units, pct) { return pctOf(units, 100 + pct); }   /* 単位 ×（1＋率）。減算は率を負で渡す */

  function getTimeSurchargeZone(T, startTime) {
    var h = parseInt((startTime || '').split(':')[0], 10);
    if (isNaN(h)) return null;
    for (var i = 0; i < T.TIME_SURCHARGE_ZONES.length; i++) {
      var z = T.TIME_SURCHARGE_ZONES[i];
      if (h >= z.startH && h < z.endH) return z;
    }
    return null;
  }

  function getDaycareTimeKey(startTime, endTime) {
    var mins = timeDiffMins(startTime, endTime);
    if (mins <= 4 * 60) return '3h';
    if (mins < 5 * 60) return '4h';
    if (mins < 6 * 60) return '5h';
    if (mins < 7 * 60) return '6h';
    if (mins < 8 * 60) return '7h';
    return '8h';
  }

  function getVisitCodeUnits(T, category, tokuteijigyoPct, startTime) {
    if (T.SOGO_VISIT_CODES[category]) {
      var s = T.SOGO_VISIT_CODES[category];
      return { label: s.label, units: s.units, base: s.units };
    }
    var base = T.VISIT_BASE_UNITS[category] || 0;
    var tier = T.TOKUTEI_TIER_MAP[tokuteijigyoPct] || '';
    var zone = startTime ? getTimeSurchargeZone(T, startTime) : null;
    var tShort = zone ? (T.TIME_ZONE_SHORT[zone.label] || '') : '';
    var codeKey = category + tShort + tier;
    if (T.VISIT_CODE_TABLE[codeKey] !== undefined) return { label: codeKey, units: T.VISIT_CODE_TABLE[codeKey], base: base };
    /* 表の段の値が基本とそろっていない時は、時間帯つきも表の段の値から数える（昼は表・夜は基本からと、値が混ざるのを防ぐ） */
    var tierUnits = tier ? T.VISIT_CODE_TABLE[category + tier] : undefined;
    if (zone && tierUnits !== undefined && tierUnits !== pctUp(base, tokuteijigyoPct)) return { label: codeKey, units: pctUp(tierUnits, zone.pct), base: base };
    var units = base;
    if (zone) units = pctUp(units, zone.pct);
    if (tokuteijigyoPct > 0) units = pctUp(units, tokuteijigyoPct);
    return { label: codeKey || category, units: units, base: base };
  }

  function calcVisitUnits(T, category, startTime) {
    if (T.SOGO_VISIT_CODES[category]) return T.SOGO_VISIT_CODES[category].units;
    var base = T.VISIT_BASE_UNITS[category];
    if (!base) return 0;
    var a = (T.office && T.office.visitAddons) || {};
    var tokuteijigyo = Number(a.tokuteijigyo) || 0;
    var chiikiKasan = Number(a.chiikiKasan) || 0;
    var units = getVisitCodeUnits(T, category, tokuteijigyo, startTime).units;
    if (chiikiKasan > 0) units += pctOf(base, chiikiKasan);
    var gensan = Number(a.douitsuGensan) || 0;
    if (gensan > 0) units = pctUp(units, -gensan);
    units += Number(a.svcStrength) || 0;
    var nursingKasan = Number(a.nursingKasan) || 0;
    if (nursingKasan > 0) units = pctUp(units, nursingKasan);
    return Math.max(0, units);
  }

  function calcDaycareUnits(T, startTime, endTime, bathing, careLevel) {
    var levelMap = T.DAYCARE_BASE_UNITS[careLevel || ''] || null;
    if (!levelMap) return 0;
    var base = levelMap[getDaycareTimeKey(startTime, endTime)] || 0;
    var a = (T.office && T.office.daycareAddons) || {};
    var flat = (Number(a.heavyCare) || 0) + (Number(a.dementia) || 0) + (Number(a.indvTraining) || 0)
             + (Number(a.svcStrength) || 0) + (bathing ? (Number(a.bathingType) || 0) : 0);
    var nursingKasan = Number(a.nursingKasan) || 0;
    /* 処遇改善加算は、減算を引いた後の単位に掛ける（2027-01-02・前は減算を引く前に掛けていて多めに出ていた） */
    var okuriGensan = Number(a.douitsuGensan) || 0;
    var units = pctUp(Math.max(0, base + flat - okuriGensan), nursingKasan);
    return Math.max(0, units);
  }

  function getUnitBreakdown(T, ev, careLevel) {
    var rows = [], a, base, nursing, gensan;
    if (ev.serviceType === 'visit') {
      var cat = ev.category || '訪問介護';
      if (T.SOGO_VISIT_CODES[cat]) { var s = T.SOGO_VISIT_CODES[cat]; return [{ label: s.label, units: s.units }]; }
      base = T.VISIT_BASE_UNITS[cat] || 0;
      a = (T.office && T.office.visitAddons) || {};
      var tokuteijigyo = Number(a.tokuteijigyo) || 0;
      var chiikiKasan = Number(a.chiikiKasan) || 0;
      var code = getVisitCodeUnits(T, cat, tokuteijigyo, ev.startTime);
      rows.push({ label: code.label, units: code.units });
      if (chiikiKasan > 0) {
        var cUnits = pctOf(base, chiikiKasan);
        if (cUnits > 0) rows.push({ label: '特別地域加算（+' + chiikiKasan + '%）', units: cUnits });
      }
      var subtotal = rows.reduce(function (t, r) { return t + r.units; }, 0);
      gensan = Number(a.douitsuGensan) || 0;
      if (gensan > 0) {
        var afterGensan = pctUp(subtotal, -gensan);
        rows.push({ label: '同一建物減算（-' + gensan + '%）', units: afterGensan - subtotal, hideInDisplay: true });
        subtotal = afterGensan;
      }
      var svc = Number(a.svcStrength) || 0;
      if (svc > 0) { rows.push({ label: 'サービス提供体制強化加算', units: svc }); subtotal += svc; }
      nursing = Number(a.nursingKasan) || 0;
      if (nursing > 0) {
        var nu = pctUp(subtotal, nursing) - subtotal;
        if (nu > 0) rows.push({ label: '処遇改善加算', units: nu, outsideLimit: true });
      }
    } else {
      var levelMap = T.DAYCARE_BASE_UNITS[careLevel || ''] || null;
      if (!levelMap) { rows.push({ label: '通所介護', units: 0 }); rows.push({ label: '算定対象外', units: 0 }); return rows; }
      base = levelMap[getDaycareTimeKey(ev.startTime, ev.endTime)] || 0;
      rows.push({ label: '通所介護', units: base });
      a = (T.office && T.office.daycareAddons) || {};
      var bat = ev.bathing;
      if (Number(a.heavyCare) > 0) rows.push({ label: '中重度者ケア体制加算', units: Number(a.heavyCare) });
      if (Number(a.dementia) > 0) rows.push({ label: '認知症加算', units: Number(a.dementia) });
      if (Number(a.indvTraining) > 0) rows.push({ label: '個別機能訓練加算', units: Number(a.indvTraining) });
      if (Number(a.svcStrength) > 0) rows.push({ label: 'サービス提供体制強化加算', units: Number(a.svcStrength) });
      if (bat && Number(a.bathingType) > 0) rows.push({ label: '入浴介助加算', units: Number(a.bathingType) });
      var flatTotal = rows.reduce(function (t, r) { return t + r.units; }, 0);
      nursing = Number(a.nursingKasan) || 0;
      gensan = Number(a.douitsuGensan) || 0;
      if (nursing > 0) {
        /* 減算を引いた後の単位に掛ける（calcDaycareUnits と同じ・2027-01-02） */
        var afterDc = Math.max(0, flatTotal - gensan);
        var nu2 = pctUp(afterDc, nursing) - afterDc;
        if (nu2 > 0) rows.push({ label: '処遇改善加算', units: nu2, outsideLimit: true });
      }
      if (gensan > 0) rows.push({ label: '同一建物減算', units: -gensan, hideInDisplay: true });
    }
    return rows;
  }
  function sumLimitUnits(b) { return Math.max(0, b.reduce(function (t, r) { return t + (r.outsideLimit ? 0 : r.units); }, 0)); }
  function sumDisplayUnits(b) { return Math.max(0, b.reduce(function (t, r) { return (r.outsideLimit || r.hideInDisplay) ? t : t + r.units; }, 0)); }

  function sogoMonthlyUnits(T, events) {
    var seen = {}, sum = 0;
    (events || []).forEach(function (ev) {
      if (ev && ev.serviceType === 'visit' && T.SOGO_VISIT_CODES[ev.category] && !seen[ev.category]) {
        seen[ev.category] = 1; sum += T.SOGO_VISIT_CODES[ev.category].units;
      }
    });
    return sum;
  }
  function kaigoWeekUnits(T, events, careLevel) {
    return (events || []).reduce(function (t, ev) {
      if (ev && T.SOGO_VISIT_CODES[ev.category]) return t;
      try { return t + sumDisplayUnits(getUnitBreakdown(T, ev, careLevel)); } catch (e) { return t; }
    }, 0);
  }
  function effectiveCareLimit(T, careLevel) {
    if (T.facilityType === 'tokutei') return 0;
    return T.CARE_LIMITS[careLevel] || 0;
  }

  /* getEventCoverage の写し（限度額 limit を外から渡す形にした。返すのは {evId: 単位} か null） */
  function eventCoverage(T, events, careLevel, limit, welfareEquipUnits) {
    if (!limit) return null;
    var welfareUnits = Math.max(0, Number(welfareEquipUnits) || 0);
    var monthlyFixedUnits = welfareUnits + sogoMonthlyUnits(T, events);
    var weeklyLimit = Math.max(0, limit - monthlyFixedUnits) / WEEKS_PER_MONTH;
    var sorted = (events || []).slice().sort(function (a, b) {
      return a.dayOfWeek !== b.dayOfWeek ? a.dayOfWeek - b.dayOfWeek : a.startTime.localeCompare(b.startTime);
    });
    var coverage = Object.create(null), accumulated = 0;
    sorted.forEach(function (ev) {
      if (T.SOGO_VISIT_CODES[ev.category]) { coverage[ev.id] = sumDisplayUnits(getUnitBreakdown(T, ev, careLevel)); return; }
      var total = sumDisplayUnits(getUnitBreakdown(T, ev, careLevel));
      var remaining = weeklyLimit - accumulated;
      if (remaining <= 0) coverage[ev.id] = 0;
      else if (total <= remaining) coverage[ev.id] = total;
      else coverage[ev.id] = Math.round(remaining);
      accumulated += total;
    });
    return coverage;
  }

  /* ── 日ごとの介護度（spans）を月の日数へ ── */
  function isYmd(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function isYm(s) { return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s); }
  function daysIn(ym) { return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate(); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* spans: [{from, to, level, src}]（日付は両端を含む）。月の各日の介護度（重なった時は配列の後ろの物）。どれにも入らない日は下の埋め方 */
  function dayLevels(ym, spans) {
    var dim = daysIn(ym), out = [];
    for (var d = 1; d <= dim; d++) {
      var day = ym + '-' + pad2(d), lv = '', src = 'none';
      (Array.isArray(spans) ? spans : []).forEach(function (s) {
        if (!isObj(s) || !isYmd(s.from) || !isYmd(s.to)) return;
        if (s.from <= day && day <= s.to) { lv = typeof s.level === 'string' ? s.level : ''; src = typeof s.src === 'string' ? s.src : ''; }
      });
      out.push({ day: day, level: lv, src: src });
    }
    /* どれにも入らない日（穴）は、前の日の介護度（無ければ後の日の介護度）で埋める。src は 'none' のまま（知らせに出す）。
       全部の日が穴の時は '' のまま（介護度の無い方として数える） */
    var known = '', i;
    for (i = 0; i < out.length; i++) { if (out[i].src !== 'none') { known = out[i].level; break; } }
    for (i = 0; i < out.length; i++) { if (out[i].src === 'none') out[i].level = known; else known = out[i].level; }
    return out;
  }

  /* 1人の1か月。input: {ym, asOf, spans, events, welfareEquipUnits, copayRate} */
  function residentMonth(T, input) {
    var ym = input.ym;
    var events = Array.isArray(input.events) ? input.events.filter(isObj) : [];
    var days = dayLevels(ym, input.spans);
    var asOf = isYmd(input.asOf) && input.asOf.slice(0, 7) === ym ? input.asOf
      : (isYmd(input.asOf) && input.asOf.slice(0, 7) > ym ? days[days.length - 1].day : days[0].day);
    var asOfLevel = '', counts = Object.create(null), order = [], srcs = Object.create(null);
    days.forEach(function (x) {
      if (x.day === asOf) asOfLevel = x.level;
      if (!own(counts, x.level)) { counts[x.level] = 0; order.push(x.level); }
      counts[x.level]++;
      srcs[x.src] = (srcs[x.src] || 0) + 1;
    });
    var dim = days.length;
    var limit = 0;
    order.forEach(function (lv) { var l = effectiveCareLimit(T, lv); if (l > limit) limit = l; });
    limit = limit || null;
    var weekUnits = kaigoWeekUnits(T, events, asOfLevel);
    var sogo = sogoMonthlyUnits(T, events);
    var monthUnits;
    if (order.length <= 1) monthUnits = Math.round(weekUnits * WEEKS_PER_MONTH) + sogo;
    else {
      var acc = 0;
      order.forEach(function (lv) { acc += kaigoWeekUnits(T, events, lv) * WEEKS_PER_MONTH * counts[lv] / dim; });
      monthUnits = Math.round(acc) + sogo;
    }
    var copayRate = Number(input.copayRate) || 1;
    var welfareUnits = Math.max(0, Number(input.welfareEquipUnits) || 0);
    var totalUnits = monthUnits + welfareUnits;
    var pct = (limit && totalUnits > 0) ? Math.round(totalUnits / limit * 1000) / 10 : null;
    var fee = monthUnits * T.FEE_PER_UNIT;
    var cappedUnits = limit ? Math.min(limit, totalUnits) : totalUnits;
    var expectedUnits = Math.max(0, cappedUnits - welfareUnits);
    var feeExpected = expectedUnits * T.FEE_PER_UNIT;
    var unitPrice = Number(T.office && T.office.unitPrice) || Number(T.rateUnitPrice) || DEFAULT_RATES.unitPrice;
    var copayAmt = (limit || totalUnits > 0) ? Math.round(totalUnits * unitPrice * copayRate / 10) : null;
    var evOut = Object.create(null);
    events.forEach(function (ev) {
      if (typeof ev.id !== 'string' && typeof ev.id !== 'number') return;
      var o = { units: 0, display: 0, limitUnits: 0, breakdown: [] };
      try {
        o.units = ((ev.serviceType === 'visit') ? calcVisitUnits(T, ev.category, ev.startTime)
          : calcDaycareUnits(T, ev.startTime, ev.endTime, ev.bathing, asOfLevel)) || 0;
      } catch (e) { o.units = null; }
      try { o.breakdown = getUnitBreakdown(T, ev, asOfLevel); o.display = sumDisplayUnits(o.breakdown); o.limitUnits = sumLimitUnits(o.breakdown); }
      catch (e) { o.breakdown = null; o.display = null; o.limitUnits = null; }
      evOut[ev.id] = o;
    });
    var coverage = null;
    try { coverage = eventCoverage(T, events, asOfLevel, limit, welfareUnits); } catch (e) { coverage = null; }
    var levels = order.map(function (lv) { return { level: lv, days: counts[lv] }; });
    var notices = [];
    if (srcs.outside) notices.push({ kind: 'outside', days: srcs.outside });
    if (srcs.nocert) notices.push({ kind: 'nocert', days: srcs.nocert });
    if (srcs.none) notices.push({ kind: 'none', days: srcs.none });
    if (order.length > 1) notices.push({ kind: 'change', levels: levels });
    return { ok: true, ym: ym, asOf: asOf, level: asOfLevel, levels: levels, limit: limit, weekUnits: weekUnits, monthUnits: monthUnits,
      sogoUnits: sogo, welfareUnits: welfareUnits, totalUnits: totalUnits, pct: pct, copayRate: copayRate, copayAmt: copayAmt,
      fee: fee, expectedUnits: expectedUnits, feeExpected: feeExpected, events: evOut, coverage: coverage, notices: notices };
  }

  /* 入口。req: {ym, asOf, rateMaster, office, baseUnitPrice, residents:[{id, spans, events, welfareEquipUnits, copayRate}]} */
  function compute(req) {
    var q = isObj(req) ? req : {};
    if (!isYm(q.ym)) return { ok: false, error: 'ym' };
    var rates = normRates(q.rateMaster, q.baseUnitPrice);
    var T = makeCtx(rates, q.office);
    var out = Object.create(null);
    (Array.isArray(q.residents) ? q.residents : []).forEach(function (r) {
      if (!isObj(r) || typeof r.id !== 'string' || !r.id) return;
      try {
        out[r.id] = residentMonth(T, { ym: q.ym, asOf: q.asOf, spans: r.spans, events: r.events,
          welfareEquipUnits: r.welfareEquipUnits, copayRate: r.copayRate });
      } catch (e) { out[r.id] = { ok: false, error: 'calc' }; }
    });
    return { ok: true, version: VERSION, ym: q.ym, facilityType: rates.facilityType, feePerUnit: T.FEE_PER_UNIT,
      unitPrice: Number(T.office && T.office.unitPrice) || rates.unitPrice, residents: out };
  }

  var api = { VERSION: VERSION, WEEKS_PER_MONTH: WEEKS_PER_MONTH, DEFAULT_RATES: DEFAULT_RATES, normRates: normRates,
    dayLevels: dayLevels, compute: compute };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.CsUnitsCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
