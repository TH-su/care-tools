/* staff-actual-calc.js — 職員マスタの「勤怠の実績」の純関数（2026-12-08 本人指示）
 *
 * 職員マスタの兼務比率・常勤換算の横に、勤怠の締めた月の実績（事業所ごとの実働）から数えた値を並べ、
 * 手で入れた兼務比率との差が幅を超える方に印を付けるための計算だけを持つ。DOM に触れない・通信しない・時計を持たない。
 *
 * ・材料は共通 DB の kintai_actuals_get（統合 0182）の答え: { ok, months:[{ym,from,to}], rows:[{ym,master_id,office,workMin,paidMin,byOffice,imported}] }
 * ・事業所ごとの実働の分け方は勤怠の事業所別（kintai-yearly.js の siteTable）の1人分と同じ:
 *     割合の分（byOffice）の和が実働を超える時はその人の分だけ縮め、分けきれない残りは主の事業所へ入れる。
 *     主の事業所が無い人の残りは「どこか分からない分」として持ち、比べない側に倒す。
 * ・実績の比率は、勤怠の3つの事業所（施設・訪問・通所）の分の割合を整数の%にし、合計がちょうど100になるよう端数の大きい順に1ずつ配る。
 * ・常勤換算は標準様式1 の数え方（shift-parse.js の fteStdByDivision と同じ考え）:
 *     常勤・専従は主の事業所で1人（主の事業所が勤怠の3つに無い時は時間で換算）、ほかの事業所の勤務は時間で換算。
 *     常勤・兼務は事業所ごとに時間で換算。非常勤は時間で換算し、1人あたり常勤の時間（月分ごと）が上限。勤務形態が無い方は上限なしで時間で換算。
 *     常勤の時間は週40時間（仮置き）×その月分の日数÷7。換算した人数は小数第2位以下を切り捨てる。
 *     職員マスタに手で入れた常勤換算の欄は無いので、常勤換算は実績を出すだけで比べない（仮置き）。
 * ・印は兼務比率だけで付ける。比べられない方（区分が勤怠に無い・比率が空で所属が2つ以上・どこか分からない分がある）には付けない。
 * ★氏名は持たない（職員マスタの id だけ）。
 */
(function (root) {
  'use strict';
  var OFFICES = ['facility', 'visit', 'day'];
  var DEF = { gapPt: 10, weekHours: 40, months: 3, shortTolMin: 480 };   /* 差の幅（ポイント）・常勤の週の時間・読む月分の数・
                                                                          常勤の時間に届かない時の許し（1か月に8時間＝1日分。月の日数で枠が端数になるため）（どれも仮置き） */
  var YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function daysOf(from, to) {
    if (!DATE_RE.test(String(from || '')) || !DATE_RE.test(String(to || ''))) return 0;
    var a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
    var b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
    var d = Math.round((b - a) / 86400000) + 1;
    return d > 0 && d <= 62 ? d : 0;
  }
  function floor1(x) { return Math.floor(x * 10 + 1e-9) / 10; }

  /* 答えを確かめて読みやすい形にする。形が違えば null（＝確かめられない） */
  function normalize(resp) {
    if (!isObj(resp) || resp.ok !== true || !Array.isArray(resp.months) || !Array.isArray(resp.rows)) return null;
    var months = [], seen = {};
    resp.months.forEach(function (m) {
      if (!isObj(m) || !YM_RE.test(String(m.ym)) || seen[m.ym]) return;
      var d = daysOf(m.from, m.to);
      if (!d) return;
      seen[m.ym] = { ym: m.ym, from: m.from, to: m.to, days: d };
      months.push(seen[m.ym]);
    });
    months.sort(function (a, b) { return a.ym < b.ym ? 1 : a.ym > b.ym ? -1 : 0; });
    var by = {};
    resp.rows.forEach(function (r) {
      if (!isObj(r) || typeof r.master_id !== 'string' || !r.master_id || !seen[r.ym]) return;
      var bo = {};
      if (isObj(r.byOffice)) OFFICES.forEach(function (o) { var v = num(r.byOffice[o]); if (v > 0) bo[o] = v; });
      (by[r.master_id] = by[r.master_id] || []).push({
        ym: r.ym, days: seen[r.ym].days, office: OFFICES.indexOf(r.office) >= 0 ? r.office : '',
        workMin: Math.max(0, num(r.workMin)), paidMin: Math.max(0, num(r.paidMin)), byOffice: bo, imported: r.imported === true
      });
    });
    return { months: months, byMaster: by };
  }

  /* 1人の1月分を事業所に分ける（kintai-yearly.js の siteTable の1人分と同じ規則）。返す { facility, visit, day, '' } の分 */
  function splitMonth(r) {
    var w = num(r.workMin), by = r.byOffice || {}, out = { facility: 0, visit: 0, day: 0, '': 0 };
    var raw = 0; OFFICES.forEach(function (o) { var v = num(by[o]); if (v > 0) raw += v; });
    var scale = raw > w && raw > 0 ? w / raw : 1, put = 0;
    OFFICES.forEach(function (o) { var v = num(by[o]) * scale; if (v > 0) { out[o] += v; put += v; } });
    var rest = w - put;
    if (rest > 1e-6) out[OFFICES.indexOf(r.office) >= 0 ? r.office : ''] += rest;
    return out;
  }

  /* 分の割合を整数の%にする。合計がちょうど100（分が全部0なら空） */
  function toPct(parts) {
    var tot = 0; OFFICES.forEach(function (o) { tot += num(parts[o]); });
    if (!(tot > 0)) return {};
    var base = {}, rem = [], sum = 0;
    OFFICES.forEach(function (o) {
      var x = num(parts[o]) / tot * 100, f = Math.floor(x + 1e-9);
      base[o] = f; sum += f; rem.push({ o: o, r: x - f, v: num(parts[o]) });
    });
    rem.sort(function (a, b) { return b.r - a.r || b.v - a.v || OFFICES.indexOf(a.o) - OFFICES.indexOf(b.o); });
    for (var i = 0; sum < 100 && i < rem.length; i++) { if (rem[i].v > 0) { base[rem[i].o]++; sum++; } }
    var out = {}; OFFICES.forEach(function (o) { if (base[o] > 0 || num(parts[o]) > 0) out[o] = base[o]; });
    return out;
  }

  /* 1人の実績。rows はその方の月分の行（normalize の byMaster[id]）。workStyle・primarySite は職員マスタの値
     返す { months, workMin, paidMin, siteMin, unknownMin, pct, fte:{facility,visit,day,total}|null, fullShort, imported } */
  function actualOf(rows, opt) {
    var o = opt || {}, weekH = num(o.weekHours) > 0 ? num(o.weekHours) : DEF.weekHours;
    var ws = String(o.workStyle || ''), prim = String(o.primarySite || '');
    var siteMin = { facility: 0, visit: 0, day: 0 }, unknown = 0, work = 0, paid = 0, frame = 0, imported = false, short = false;
    var conv = { facility: 0, visit: 0, day: 0 };   /* 時間で換算する分（月分ごとの上限を当てた後の分） */
    var ones = { facility: 0, visit: 0, day: 0 };   /* 常勤・専従で「1人」と数えた月分の枠（分） */
    var full = ws === 'full_ded' || ws === 'full_con';
    var list = Array.isArray(rows) ? rows : [];
    list.forEach(function (r) {
      var sp = splitMonth(r), fm = weekH * 60 * r.days / 7;
      frame += fm; work += num(r.workMin); paid += num(r.paidMin); if (r.imported) imported = true;
      OFFICES.forEach(function (k) { siteMin[k] += sp[k]; });
      unknown += sp[''];
      /* 常勤の方が、その月分の常勤の時間（有休を勤務とみなす）に届いていない（許しの分を引いて月分ごとに見る） */
      if (full && num(r.workMin) + num(r.paidMin) < fm - DEF.shortTolMin) short = true;
      /* 換算の分: 常勤・専従は主の事業所に勤務がある月分だけ主の事業所を「1人」とし、ほかの事業所は時間で換算する
         （シフト作成の数え方と同じく、主の事業所に勤務の無い月分は1人と数えない）。
         常勤・兼務と非常勤は、月分ごとに常勤の時間を上限にして割合で縮める（1人が1か月で1.0を超えない） */
      var c = { facility: sp.facility, visit: sp.visit, day: sp.day };
      if (ws === 'full_ded' && OFFICES.indexOf(prim) >= 0 && sp[prim] > 0) { c[prim] = 0; ones[prim] += fm; }
      else if (ws === 'full_con' || ws === 'part_ded' || ws === 'part_con') {
        var s = c.facility + c.visit + c.day;
        if (s > fm && s > 0) { var k2 = fm / s; OFFICES.forEach(function (k) { c[k] *= k2; }); }
      }
      OFFICES.forEach(function (k) { conv[k] += c[k]; });
    });
    var fte = null;
    if (list.length && frame > 0) {
      fte = {};
      var raw = 0;
      OFFICES.forEach(function (k) { var x = (conv[k] + ones[k]) / frame; fte[k] = floor1(x); raw += x; });
      fte.total = floor1(raw);
    }
    return {
      months: list.length, workMin: Math.round(work), paidMin: Math.round(paid),
      siteMin: { facility: Math.round(siteMin.facility), visit: Math.round(siteMin.visit), day: Math.round(siteMin.day) },
      unknownMin: Math.round(unknown), pct: toPct(siteMin), fte: fte,
      /* 常勤の方が、常勤の時間に届いていない月分がある（知らせだけ） */
      fullShort: short,
      /* freee から取り込んだ月分を含む（取り込みの月分は実働を全部主の事業所に入れているので、事業所ごとの内訳にならない） */
      imported: imported
    };
  }

  /* 手で入れた兼務比率。比率があればそれ（%の数）。比率が空で所属が1つだけならその所属を100とみなす。ほかは null
     ratios: {code: 数}（職員マスタの siteRatios）・sites: 所属の区分のコードの配列 */
  function handRatios(ratios, sites) {
    var r = isObj(ratios) ? ratios : {}, out = {}, any = false;
    Object.keys(r).forEach(function (k) { var v = r[k]; if (typeof v === 'number' && isFinite(v)) { out[k] = v; any = true; } });
    if (any) return out;
    var s = Array.isArray(sites) ? sites.filter(function (c, i, a) { return typeof c === 'string' && c && a.indexOf(c) === i; }) : [];
    if (s.length === 1) { out[s[0]] = 100; return out; }
    return null;
  }

  /* 見比べ。返す { state, diffs:{code: 手−実績}, maxGap, gap }
     state: nodata（締めた月が無い）・nolink（この方の行が無い＝勤怠と結んでいない）・nowork（実働0）・
            imported（freee から取り込んだ月分を含む＝事業所ごとの内訳が無い）・unknown（主の事業所が分からない勤務がある）・
            kitchen（厨房の方＝比率は法人設定から出した値で、手で入れた値ではない）・
            nohand（手で入れた比率が無い）・other（勤怠に無い区分に比率がある）・ok・gap
     opt: { gapPt, kitchen } */
  function compare(norm, id, hand, act, opt) {
    var gapPt = opt && num(opt.gapPt) > 0 ? num(opt.gapPt) : DEF.gapPt;
    var res = { state: 'ok', diffs: {}, maxGap: 0, gap: false };
    if (!norm || !norm.months.length) { res.state = 'nodata'; return res; }
    if (!norm.byMaster[id] || !norm.byMaster[id].length) { res.state = 'nolink'; return res; }
    if (!act || !(act.workMin > 0)) { res.state = 'nowork'; return res; }
    if (act.imported) { res.state = 'imported'; return res; }
    if (act.unknownMin >= 1) { res.state = 'unknown'; return res; }
    if (opt && opt.kitchen) { res.state = 'kitchen'; return res; }
    if (!hand) { res.state = 'nohand'; return res; }
    var other = Object.keys(hand).some(function (k) { return OFFICES.indexOf(k) < 0 && hand[k] > 0; });
    if (other) { res.state = 'other'; return res; }
    OFFICES.forEach(function (k) {
      var h = num(hand[k]), a = num(act.pct[k]);
      if (h === 0 && a === 0) return;
      var d = h - a;
      res.diffs[k] = d;
      if (Math.abs(d) > res.maxGap) res.maxGap = Math.abs(d);
    });
    res.gap = res.maxGap > gapPt;
    res.state = res.gap ? 'gap' : 'ok';
    return res;
  }

  /* 「実績の比率を入れる」で欄へ入れる値。実績の比率のある事業所はその値、手で入れていて実績の無い事業所は 0。
     ほかの区分（居宅・足した区分）は触らない（返さない） */
  function fillValues(act, hand) {
    var out = {};
    if (!act || !isObj(act.pct)) return out;
    OFFICES.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(act.pct, k)) out[k] = act.pct[k];
      else if (hand && Object.prototype.hasOwnProperty.call(hand, k)) out[k] = 0;
    });
    return out;
  }

  /* 月分の見出し（例「2026年9月分〜11月分（締めた3か月）」）。新しい順の months を受ける */
  function monthsLabel(months) {
    if (!Array.isArray(months) || !months.length) return '';
    function ja(ym) { return ym.slice(0, 4) + '年' + (+ym.slice(5, 7)) + '月分'; }
    var a = months[months.length - 1].ym, b = months[0].ym;
    if (a === b) return ja(a) + '（締めた月）';
    var bLab = a.slice(0, 4) === b.slice(0, 4) ? (+b.slice(5, 7)) + '月分' : ja(b);
    return ja(a) + '〜' + bLab + '（締めた' + months.length + 'か月）';
  }

  var api = { OFFICES: OFFICES, DEF: DEF, normalize: normalize, splitMonth: splitMonth, toPct: toPct, actualOf: actualOf,
    handRatios: handRatios, compare: compare, fillValues: fillValues, monthsLabel: monthsLabel, daysOf: daysOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.StaffActualCalc = api;
})(typeof window !== 'undefined' ? window : this);
