/*
 * rate-versions.js — 介護報酬の値の「何月分から」の行の型と、数える月の1組（報酬マスタ・事業所情報）を選ぶ読み口（純関数・本人指示 2026-12-31・文は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 国の値の行（NATIONAL）は告示の後に、出典（告示の名前・住所・確かめた日）つきで1行ずつ足す。
 * ★PREREQ（国の行を足す前に要る物）が全部済むまで NATIONAL は0行（試験が見張る・行だけが足されても resolve は使わない）。告示の前の値・推測の値を入れない。
 * ★使う行が無い時は、渡された報酬マスタと事業所情報を同じ参照のまま返す（null は null のまま・作り直さない）。
 * ★施設の確定（saved.rateVersions の「何月分から」ごとの塊）がそろわない行は使わず、前の1組と pending（使えない理由）を返す。
 * ★時計を読まない（数える月は呼ぶ側が渡す）。通信しない・端末に何も残さない・引数を書き換えない・例外を外に出さない。
 *   国の行の形: { from:'YYYY-MM', rev:正の整数（中身を直したら増やす）, label, calcRev:数え方の番号, covers:[改定の予定の項目の id・その月に効いている物を全部],
 *     src:{ name, url, checked:'YYYY-MM-DD' }, master:{ NATIONAL_KEYS の全部 } }
 *   施設の確定の形: rateVersions[from] = { rowRev:確かめた行の rev, confirmedAt:日付, office:事業所情報の1組, sogo:'same'|'changed', masterPatch:{ FACILITY_PATCH_KEYS のうち変わる物 } }
 * 試験: check/unit/rate_versions_test.js
 */
(function (g) {
  'use strict';

  /* 中の塊まで凍らせる（画面のほかの所・後から読む部品が、表に書き足せないようにする） */
  function freeze(o) {
    if (o && typeof o === 'object') { Object.keys(o).forEach(function (k) { freeze(o[k]); }); Object.freeze(o); }
    return o;
  }

  var NATIONAL = freeze([]);

  /* 国が決める鍵＝計算（cs-units-calc.js の normRates・makeCtx）が報酬マスタから読む表のうち、告示で決まる物の全部 */
  var NATIONAL_KEYS = freeze(['visitBase', 'visitCodeTable', 'daycareBase', 'careLimits', 'timeZones', 'tokuteiTierMap', 'timeZoneShort']);
  /* 施設・市町村が決める鍵＝施設の上書き（masterPatch）で置き換えてよい物。単位の単価は事業所情報だけで持つので入れない */
  var FACILITY_PATCH_KEYS = freeze(['sogoVisit', 'municipality', 'facilityType', 'feePerUnit']);
  /* 計算が事業所情報から読む項目の全部 */
  var OFFICE_KEYS = freeze({
    unitPrice: true,
    visitAddons: ['tokuteijigyo', 'svcStrength', 'chiikiKasan', 'nursingKasan', 'douitsuGensan'],
    daycareAddons: ['bathingType', 'heavyCare', 'dementia', 'indvTraining', 'svcStrength', 'nursingKasan', 'douitsuGensan']
  });
  /* そのうち、計算が割合として掛ける項目（残りは単位の足し引き）。通所の同一建物減算は単位なので入れない */
  var OFFICE_PERCENT = freeze({ visitAddons: ['tokuteijigyo', 'chiikiKasan', 'nursingKasan', 'douitsuGensan'], daycareAddons: ['nursingKasan'] });
  /* 今ある数え方の番号（1＝今の cs-units-calc.js の式） */
  var CALC_REVS = freeze([1]);
  var PREREQ = freeze([
    { id: 'confirm-store', what: '施設の確定と上書きの窓・保存先（古い版の画面・ワークスケジュール・デイ利用表の保存で消えない確かめ・端末の間は行ごとに合わせる）と、施設だけの版の月', done: false },
    { id: 'calc-rev', what: '数え方の番号（受け口が使った番号を答えに返し、画面が照らす。式・画面が送る中身・受け口の写しを同じ日に替える）', done: false },
    { id: 'screen-tables', what: '画面の表（限度額・単価の文・時間帯・総合事業の単位・区分の有無の判定）を、選んだ版から展開する', done: false },
    { id: 'edit-windows', what: '報酬マスタの窓・事業所情報の窓が、どの版を直しているかを出し、選ばれている版へ書く・報酬マスタの窓で手で入れた改定の値と国の行のどちらを使うかの決まり', done: false },
    { id: 'saved-units', what: '保存済みの予定の単位を、版が替わる月でどうするか（外す・月の印）', done: false },
    { id: 'month-switch', what: '月の切り替え（前の単位／新しい単位）と、予約を開始日の月の版で数える直し', done: false },
    { id: 'other-screens', what: '収支の見通し・空室・計画書の加算の額・月の請求の下書きを、数える月で選ぶ直し', done: false },
    { id: 'copay-from', what: '利用者の負担割合の「何月分から」', done: false },
    { id: 'meeting-src', what: '担当者会議の材料の口が版を返す直し', done: false },
    { id: 'ws-dict', what: 'ワークスケジュールへ渡す辞書の版数が、版で中身だけ変わっても食い違わない形', done: false },
    { id: 'pending-everywhere', what: '改定後の単位が入っていない知らせ（帯の文）を、一覧・総合計・印刷の注記・管理者の札にも出す。部品を読めない端末でも帯を出す。国の行を採った後（次の段がまだの月・施設の確定を待つ月）は、文を数え方に合わせて出し分ける。幅の狭い画面でほかの知らせと並ぶ時も全部読めるようにする', done: false },
    { id: 'addon-options', what: '新しい加算の率の選択肢・やめる加算の扱い', done: false },
    { id: 'row-complete', what: '国の行の表に、前の表にある行（介護度・時間の区分・コード）が全部あるかの確かめ（抜けた行を0や限度額なしで数えない）', done: false },
    { id: 'prereq-proof', what: '要る物を済みにする時は、それを確かめる試験のファイル名を項目に書かせる見張り', done: false }
  ]);
  var PENDING_TEXT = '改定後の単位は、まだアプリに入っていません（報酬マスタに入っている単位で数えています）';

  /* 値の範囲（下限・上限・報酬の値ではない）。
     報酬マスタの鍵（国の鍵と、施設の上書きの総合事業の単位・単位あたりの額）: cs-units-calc.js の normRates が「外なら黙って既定へ戻す・行を捨てる」境目の写し（ずれは試験が見つける）。
     事業所情報（price・addon・rate）: 計算の側に範囲の確かめは無く、外の値もそのまま使う。ここだけの守り */
  var RANGE = { unit: [0, 99999], limit: [1, 99999], hour: [0, 24], pct: [0, 500], fee: [0.01, 1000], price: [1, 100], addon: [0, 99999], rate: [0, 100] };
  var UNSAFE = { '__proto__': 1, 'prototype': 1, 'constructor': 1 };

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function text(v) { return typeof v === 'string' && v !== ''; }
  function within(v, r) { return typeof v === 'number' && isFinite(v) && v >= r[0] && v <= r[1]; }
  /* 空でない表で、鍵が使えて、全部の値が条件を満たす */
  function table(o, test) {
    if (!isObj(o)) return false;
    var ks = Object.keys(o);
    return ks.length > 0 && ks.every(function (k) { return k !== '' && !own(UNSAFE, k) && test(o[k]); });
  }
  function isUnit(v) { return within(v, RANGE.unit); }
  function realDay(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }
  /* 'YYYY-MM' か 'YYYY-MM-DD' の頭の年月。形が違えば '' */
  function month(s) { return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.test(s) ? s.slice(0, 7) : ''; }

  /* 国の鍵の形。ここを通る値は、計算が既定へ戻したり行を捨てたりしない */
  var SHAPE = {
    visitBase: function (o) { return table(o, isUnit); },
    visitCodeTable: function (o) { return table(o, isUnit); },
    careLimits: function (o) { return table(o, function (v) { return within(v, RANGE.limit); }); },
    daycareBase: function (o) { return table(o, function (row) { return table(row, isUnit); }); },
    timeZones: function (a) {
      return Array.isArray(a) && a.length > 0 && a.every(function (z) {
        return isObj(z) && within(z.startH, RANGE.hour) && within(z.endH, RANGE.hour) && z.endH > z.startH && within(z.pct, RANGE.pct) && text(z.label);
      });
    },
    tokuteiTierMap: function (o) { return table(o, text); },
    timeZoneShort: function (o) { return table(o, text); }
  };
  var PATCH_SHAPE = {
    sogoVisit: function (o) { return table(o, function (s) { return isObj(s) && text(s.name) && text(s.label) && isUnit(s.units); }); },
    municipality: text,
    facilityType: function (v) { return v === 'jutaku' || v === 'tokutei' || v === 'sakoju'; },
    feePerUnit: function (v) { return within(v, RANGE.fee); }
  };

  function officeOk(o) {
    if (!isObj(o)) return false;
    return Object.keys(OFFICE_KEYS).every(function (k) {
      if (OFFICE_KEYS[k] === true) return within(o[k], RANGE.price);
      return isObj(o[k]) && OFFICE_KEYS[k].every(function (f) { return own(o[k], f) && within(o[k][f], OFFICE_PERCENT[k].indexOf(f) >= 0 ? RANGE.rate : RANGE.addon); });
    });
  }
  /* 施設の確定がこの行に対してそろっているか */
  function facilityOk(row, versions) {
    var from = month(row.from), v = isObj(versions) && own(versions, from) ? versions[from] : null;
    if (!isObj(v) || v.rowRev !== row.rev || typeof v.confirmedAt !== 'string') return null;
    if (!realDay(v.confirmedAt.slice(0, 10)) || !/^(T.*)?$/.test(v.confirmedAt.slice(10)) || !officeOk(v.office)) return null;
    var patch = v.masterPatch === undefined || v.masterPatch === null ? {} : v.masterPatch;
    if (!isObj(patch)) return null;
    if (!Object.keys(patch).every(function (k) { return FACILITY_PATCH_KEYS.indexOf(k) >= 0 && PATCH_SHAPE[k](patch[k]); })) return null;
    /* 総合事業の単位は「変わらない」「変わった（新しい表つき）」のどちらかを人が言い切った時だけ通す */
    if (v.sogo === 'changed' ? !own(patch, 'sogoVisit') : (v.sogo !== 'same' || own(patch, 'sogoVisit'))) return null;
    return { office: v.office, patch: patch };
  }
  /* 行そのものの決まり（出典・値の形・数え方の番号）。だめな時は理由、よい時は '' */
  function rowWhy(row) {
    var s = row.src;
    if (!isObj(s) || !text(s.name) || !/^https:\/\/\S+$/.test(typeof s.url === 'string' ? s.url : '') || !realDay(s.checked)
      || typeof row.rev !== 'number' || row.rev < 1 || Math.floor(row.rev) !== row.rev || !isFinite(row.rev)
      || !Array.isArray(row.covers) || !row.covers.length || !row.covers.every(text)) return 'source';
    if (!isObj(row.master) || !NATIONAL_KEYS.every(function (k) { return own(row.master, k) && SHAPE[k](row.master[k]); })) return 'shape';
    if (CALC_REVS.indexOf(row.calcRev) < 0) return 'calc';
    return '';
  }

  /* 「何月分から」の読める行を新しい順に（同じ月は rev の大きい方が先） */
  function sorted(national) {
    return (Array.isArray(national) ? national : []).filter(function (r) { return isObj(r) && month(r.from); }).slice().sort(function (a, b) {
      var x = month(a.from), y = month(b.from);
      return x === y ? (Number(b.rev) || 0) - (Number(a.rev) || 0) : (x < y ? 1 : -1);
    });
  }
  function nationalOf(opt) { return isObj(opt) && opt.national !== undefined ? opt.national : NATIONAL; }
  /* 国の行を足す前に要る物の並び（opt.prereq で差し替えて試せる）と、済んだ物か */
  function prereqOf(opt) { return isObj(opt) && opt.prereq !== undefined ? opt.prereq : PREREQ; }
  function isDone(p) { return isObj(p) && p.done === true; }
  /* 出荷の国の行は、要る物が1つでも残る間は使わない。渡された行（opt.national）には、opt.prereq も渡された時だけ掛ける */
  function held(opt) {
    if (isObj(opt) && opt.national !== undefined && opt.prereq === undefined) return false;
    var p = prereqOf(opt);
    return !Array.isArray(p) || !p.every(isDone);
  }
  function planOf(opt) {
    if (isObj(opt) && opt.plan !== undefined) return opt.plan;
    try {
      if (g && g.KaiteiPlan) return g.KaiteiPlan.ITEMS;
      if (typeof module !== 'undefined' && module.exports) return require('./kaitei-plan.js').ITEMS;
    } catch (e) { /* 予定の表が読めない時は、下で「予定の月を過ぎたか」の判定だけを飛ばす */ }
    return null;
  }
  /* 予定の月が来ているのに、採った行が覆っていない単位の項目のうち、いちばん古い月（無ければ ''） */
  function uncovered(ym, plan, covers) {
    var first = '';
    (Array.isArray(plan) ? plan : []).forEach(function (it) {
      var m = isObj(it) && it.rate === true ? month(it.from) : '';
      if (m && m <= ym && covers.indexOf(it.id) < 0 && (!first || m < first)) first = m;
    });
    return first;
  }

  /* 数える月 ym の1組を選ぶ。saved = { rateMaster, office, rateVersions }・opt = { national, plan, prereq }（省くと出荷の表） */
  function resolve(ym, saved, opt) {
    var s = isObj(saved) ? saved : {};
    var out = { rateMaster: s.rateMaster, office: s.office, from: null, label: '', calcRev: CALC_REVS[0], pending: null };
    if (month(ym) !== ym || ym === '') return out;
    var rows = sorted(nationalOf(opt)).filter(function (r) { return month(r.from) <= ym; });
    if (rows.length && held(opt)) { out.pending = { from: month(rows[0].from), why: 'prereq' }; return out; }
    if (rows.length && !isObj(s.rateMaster)) { out.pending = { from: month(rows[0].from), why: 'shape' }; return out; }
    var covers = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], why = rowWhy(row), fac = why ? null : facilityOk(row, s.rateVersions);
      if (!why && !fac) why = 'facility';
      if (why) { if (!out.pending) out.pending = { from: month(row.from), why: why }; continue; }
      var m = Object.assign({}, s.rateMaster);
      NATIONAL_KEYS.forEach(function (k) { m[k] = clone(row.master[k]); });
      Object.keys(fac.patch).forEach(function (k) { m[k] = clone(fac.patch[k]); });
      out.rateMaster = m; out.office = fac.office; out.from = month(row.from);
      out.label = text(row.label) ? row.label : ''; out.calcRev = row.calcRev;
      covers = row.covers;
      break;
    }
    if (!out.pending) {
      var late = uncovered(ym, planOf(opt), covers);
      if (late) out.pending = { from: late, why: 'none' };
    }
    return out;
  }

  /* 帯の文。出す物が無い時は '' */
  function pendingText(p) { return p ? PENDING_TEXT : ''; }

  /* 版の一覧（今の1組が先頭・続けて国の行を「何月分から」の古い順）。why は使えない理由（使える時は ''）。今はどの画面も呼ばない（次の PR で、設定の窓が使う） */
  function list(saved, opt) {
    var s = isObj(saved) ? saved : {}, hold = held(opt);
    var rows = sorted(nationalOf(opt)).reverse().map(function (row) {
      var why = hold ? 'prereq' : rowWhy(row) || (!isObj(s.rateMaster) ? 'shape' : (facilityOk(row, s.rateVersions) ? '' : 'facility'));
      return { from: month(row.from), label: text(row.label) ? row.label : '', usable: !why, why: why };
    });
    var now = isObj(s.rateMaster) && text(s.rateMaster.revisionLabel) ? s.rateMaster.revisionLabel : '';
    return [{ from: null, label: now, usable: true, why: '' }].concat(rows);
  }

  /* 出荷の表の決まりの確かめ（試験用）。opt = { national, plan, prereq }。守れていない事を文の並びで返す（全部よければ空） */
  function check(opt) {
    var national = nationalOf(opt), plan = planOf(opt), prereq = prereqOf(opt);
    if (!Array.isArray(national) || !Array.isArray(plan) || !Array.isArray(prereq)) return ['表が読めない'];
    var bad = [], seen = {}, covered = {};   /* covered: 項目の id → 初めて覆う行の月 */
    var rate = plan.filter(function (it) { return isObj(it) && it.rate === true; });
    var left = prereq.filter(function (p) { return !isDone(p); });
    if (national.length && left.length) bad.push('行を足す前に要る物が' + left.length + '件残っているのに国の行がある');
    national.forEach(function (row, i) {
      var name = '国の行' + (i + 1), from = isObj(row) ? month(row.from) : '';
      if (!from || row.from !== from) { bad.push(name + ': 何月分からの形が違う'); return; }
      if (seen[from]) bad.push(name + ': 同じ月の行が重なる');
      seen[from] = true;
      var why = rowWhy(row);
      if (why) { bad.push(name + ': ' + why); return; }
      Object.keys(row.master).forEach(function (k) {
        if (NATIONAL_KEYS.indexOf(k) < 0) bad.push(name + ': 国が決める鍵でない物がある（' + k + '）');
      });
      row.covers.forEach(function (id) {
        if (!own(covered, id) || from < covered[id]) covered[id] = from;
        if (!rate.some(function (it) { return it.id === id; })) bad.push(name + ': 改定の予定の単位の項目に無い id（' + id + '）');
      });
      /* 覆う項目は、その月までに変わる単位の項目の全部（足りない・先の月の物まで覆う、のどちらも知らせが正しく出なくなる） */
      rate.forEach(function (it) {
        var m = month(it.from), due = !!m && m <= from, has = row.covers.indexOf(it.id) >= 0;
        if (due && !has) bad.push(name + ': 覆っていない項目がある（' + it.id + '）');
        if (!due && has) bad.push(name + ': まだ先の月の項目を覆っている（' + it.id + '）');
      });
    });
    rate.forEach(function (it) {
      if ((it.done === true) !== own(covered, it.id)) bad.push('改定の予定の「' + it.id + '」の done と、覆う国の行の有無が合わない');
      if (own(covered, it.id) && covered[it.id] !== month(it.from)) bad.push('改定の予定の「' + it.id + '」の月と、初めて覆う国の行の月が合わない');
    });
    return bad;
  }

  var api = { NATIONAL: NATIONAL, NATIONAL_KEYS: NATIONAL_KEYS, FACILITY_PATCH_KEYS: FACILITY_PATCH_KEYS, OFFICE_KEYS: OFFICE_KEYS,
    CALC_REVS: CALC_REVS, PREREQ: PREREQ, resolve: resolve, pendingText: pendingText, list: list, check: check };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (g) g.SURateVersions = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
