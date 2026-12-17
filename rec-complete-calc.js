/*
 * rec-complete-calc.js — 入居者マスタの「記録の完成度」の決まり（純関数・2026-12-17 本人指示・項目の中身と札の文は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 入居者ごとに、決まった項目（認定期間・主治医・服薬の一覧・家族の連絡の順番・顔写真の同意・重要事項の説明の日 など）の
 * 埋まった割合を数え、項目ごとの欠けの数と、欠けのある方の数を出す。
 * ★1つの項目の答えは4つ: 'ok'（埋まっている）・'miss'（欠け）・'na'（その方には当たらない＝自立の方の認定期間）・'unk'（確かめられない）。
 *   割合の分母に入れるのは ok と miss だけ。読めない項目（古い受け口が返さない欄＝undefined・同意の記録を読めない時）を欠けと数えない
 *   （数えると全員が欠けになり、札が在籍の人数になってしまう）。
 * ★項目は施設情報の recordComplete（SUFacility.section）で足し引きできる:
 *     { "items": ["cert","doctor","meds","famOrder","photoConsent","disclosure"],   … 使う決まった項目（並びもこの順）。書いていない・配列でない時は既定
 *       "extra": [{ "field": "bloodType", "label": "血液型" }] }                      … 一覧の読み取り（getBulk）の欄から足す項目（欄は FIELDS の名前だけ・名前は20字まで）
 *   知らない項目・崩れた値は飛ばす（崩れていても画面は止めない）。項目が1つも無い時は数えない（札も出さない）。
 * ★氏名・番号はこの部品の答え（badge）に入れない。メニューの札へ残すのは人数と日付だけ（dueRecord）。
 * 試験: check/unit/rec_complete_calc_test.js
 */
(function (g) {
  'use strict';

  var VERSION = '2026-12-17';

  /* 決まった項目（既定の並び）。label は画面の表と札の見出しに出す文（仮置き） */
  var CATALOG = {
    cert:         { label: '認定期間' },
    doctor:       { label: '主治医' },
    meds:         { label: '服薬の一覧' },
    famOrder:     { label: '家族の連絡の順番' },
    photoConsent: { label: '顔写真の同意' },
    disclosure:   { label: '重要事項の説明の日' }
  };
  var DEFAULT_KEYS = ['cert', 'doctor', 'meds', 'famOrder', 'photoConsent', 'disclosure'];

  /* extra で足してよい欄（一覧の読み取り getBulk が返す文字の欄だけ。氏名・ふりがな・居室・介護度は名簿の欄なので入れない） */
  var FIELDS = ['gender', 'birthDate', 'admissionDate', 'height', 'adl', 'dementia',
    'careCertStart', 'careCertEnd', 'certDate', 'copayRate', 'welfare', 'insuredNo', 'insurer',
    'medicalInsurance', 'disabilityCert', 'guardianship', 'phone',
    'careOffice', 'careManager', 'careOfficeTel', 'careOfficeFax',
    'welfareEquip', 'welfareEquipStaff', 'welfareEquipTel', 'serviceManager',
    'hospital', 'doctor', 'hospitalTel', 'hospitalFax', 'emergencyHospital', 'emergencyHospitalTel',
    'visitDay', 'pharmacy', 'pharmacyTel', 'pharmacyFax', 'bloodType',
    'medsRegular', 'medsPrn', 'medsNotes', 'highRiskMeds', 'formAdjust', 'medRefusal', 'disclosureDate'];
  var LABEL_MAX = 20, EXTRA_MAX = 10;

  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function txt(v) { return String(v == null ? '' : v).trim(); }
  /* YYYY-MM-DD（1900〜2100年・その月にある日）の時だけ true */
  function ymdOk(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(txt(s));
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1) return false;
    return d <= new Date(Date.UTC(y, mo, 0)).getUTCDate();
  }

  /* 施設情報の recordComplete を読んで、使う項目の並びを返す。[{key,label,field?}] */
  function itemsOf(sec) {
    var keys = DEFAULT_KEYS, out = [], seen = {};
    if (sec && typeof sec === 'object' && !Array.isArray(sec) && Array.isArray(sec.items)) keys = sec.items;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (typeof k !== 'string' || !has(CATALOG, k) || seen[k]) continue;
      seen[k] = 1;
      out.push({ key: k, label: CATALOG[k].label });
    }
    var ex = (sec && typeof sec === 'object' && !Array.isArray(sec) && Array.isArray(sec.extra)) ? sec.extra : [];
    for (var j = 0, n = 0; j < ex.length && n < EXTRA_MAX; j++) {
      var e = ex[j];
      if (!e || typeof e !== 'object' || typeof e.field !== 'string' || typeof e.label !== 'string') continue;
      var lb = e.label.trim();
      if (FIELDS.indexOf(e.field) < 0 || !lb || lb.length > LABEL_MAX) continue;
      var key = 'x:' + e.field;
      if (seen[key]) continue;
      seen[key] = 1; n++;
      out.push({ key: key, label: lb, field: e.field });
    }
    return out;
  }

  /* 施設情報の塊の崩れ（貼る前の確かめ check/facility-secret-check.mjs が使う）。[{where, why}]。値そのものは出さない。
     画面（itemsOf）は崩れた所を飛ばして動くが、貼る前には止めて直してもらう */
  function checkSection(sec) {
    var bad = [];
    if (!sec || typeof sec !== 'object' || Array.isArray(sec)) return [{ where: 'recordComplete', why: '{ } の形ではありません' }];
    if (has(sec, 'items')) {
      if (!Array.isArray(sec.items)) bad.push({ where: 'recordComplete.items', why: '一覧（[ ]）ではありません' });
      else {
        var seen = {};
        sec.items.forEach(function (k, i) {
          if (typeof k !== 'string' || !has(CATALOG, k)) bad.push({ where: 'recordComplete.items[' + i + ']', why: '決まった項目の名前（' + DEFAULT_KEYS.join('・') + '）ではありません' });
          else if (seen[k]) bad.push({ where: 'recordComplete.items[' + i + ']', why: '同じ項目を2回書いています' });
          seen[k] = 1;
        });
      }
    }
    if (has(sec, 'extra')) {
      if (!Array.isArray(sec.extra)) bad.push({ where: 'recordComplete.extra', why: '一覧（[ ]）ではありません' });
      else {
        if (sec.extra.length > EXTRA_MAX) bad.push({ where: 'recordComplete.extra', why: EXTRA_MAX + '件より多く書いています' });
        var fs = {};
        sec.extra.forEach(function (e, i) {
          var w = 'recordComplete.extra[' + i + ']';
          if (!e || typeof e !== 'object' || Array.isArray(e)) { bad.push({ where: w, why: '{ } の形ではありません' }); return; }
          if (typeof e.field !== 'string' || FIELDS.indexOf(e.field) < 0) bad.push({ where: w + '.field', why: '使える欄の名前ではありません' });
          else if (fs[e.field]) bad.push({ where: w + '.field', why: '同じ欄を2回書いています' });
          else fs[e.field] = 1;
          var lb = typeof e.label === 'string' ? e.label.trim() : '';
          if (!lb || lb.length > LABEL_MAX) bad.push({ where: w + '.label', why: '1〜' + LABEL_MAX + '字の名前が入っていません' });
        });
      }
    }
    return bad;
  }

  /* 1つの項目を判定する。r は名簿の1件に getBulk の欄を重ねた写し・ctx.consent は同意の記録（{番号:{agreed…}}）か null（読めない） */
  function judge(item, r, ctx) {
    if (!r || typeof r !== 'object') return 'unk';
    if (r.broken === true) return 'unk';   /* 保存データが壊れた方（受け口が全部の欄を空で返す）は欠けにしない */
    var k = item.key;
    if (item.field) {
      if (!has(r, item.field) || r[item.field] === undefined) return 'unk';
      return txt(r[item.field]) ? 'ok' : 'miss';
    }
    if (k === 'cert') {
      if (txt(r.careLevel) === '自立') return 'na';
      if (r.careCertStart === undefined || r.careCertEnd === undefined) return 'unk';
      return (txt(r.careCertStart) && txt(r.careCertEnd)) ? 'ok' : 'miss';
    }
    if (k === 'doctor') {
      if (r.hospital === undefined && r.doctor === undefined) return 'unk';
      return (txt(r.hospital) || txt(r.doctor)) ? 'ok' : 'miss';
    }
    if (k === 'meds') {
      if (r.medsRegular === undefined) return 'unk';
      return txt(r.medsRegular) ? 'ok' : 'miss';
    }
    if (k === 'famOrder') {
      if (!Array.isArray(r.family) || r.familyBad === true) return 'unk';
      return r.family.some(function (f) { return f && txt(f.contactOrder) === '1' && txt(f.name); }) ? 'ok' : 'miss';
    }
    if (k === 'photoConsent') {
      var cs = ctx && ctx.consent;
      if (!cs || typeof cs !== 'object') return 'unk';
      var id = String(r.id);
      /* 問い合わせた方だけが鍵を持つ（記録の無い方は null）。鍵の無い方＝まだ問い合わせていない方は確かめられない */
      if (!Object.prototype.hasOwnProperty.call(cs, id)) return 'unk';
      var c = cs[id];
      /* 同意の記録がある（あり・なしのどちらでも）＝確かめ済み。記録の無い方が欠け */
      return (c && typeof c === 'object' && typeof c.agreed === 'boolean') ? 'ok' : 'miss';
    }
    if (k === 'disclosure') {
      if (r.disclosureDate === undefined) return 'unk';
      return ymdOk(r.disclosureDate) ? 'ok' : 'miss';
    }
    return 'unk';
  }

  /* 1人分。{done, total, pct（0〜100の整数・total が0なら null）, miss:[label], unk:[label], marks:{key:答え}} */
  function ofResident(items, r, ctx) {
    var done = 0, total = 0, miss = [], unk = [], marks = {};
    for (var i = 0; i < items.length; i++) {
      var a = judge(items[i], r, ctx);
      marks[items[i].key] = a;
      if (a === 'ok') { done++; total++; }
      else if (a === 'miss') { total++; miss.push(items[i].label); }
      else if (a === 'unk') unk.push(items[i].label);
    }
    return { done: done, total: total, pct: total ? Math.floor(done * 100 / total) : null, miss: miss, unk: unk, marks: marks };
  }

  /* 全員分。rows は在籍の方の写し。{people:[{r, res}], perItem:[{key,label,miss,unk,na}], lacking:欠けのある方の数, judged:全部の項目を判定できた方の数, n:人数} */
  function summarize(items, rows, ctx) {
    var people = [], per = items.map(function (it) { return { key: it.key, label: it.label, miss: 0, unk: 0, na: 0 }; });
    var lacking = 0, judged = 0;
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      var res = ofResident(items, r, ctx);
      people.push({ r: r, res: res });
      if (!res.unk.length) judged++;   /* 全部の項目を判定できた方だけ（1つでも確かめられない項目があれば、札の控えを作らない） */
      if (res.miss.length) lacking++;
      items.forEach(function (it, i) {
        var a = res.marks[it.key];
        if (a === 'miss') per[i].miss++;
        else if (a === 'unk') per[i].unk++;
        else if (a === 'na') per[i].na++;
      });
    });
    return { people: people, perItem: per, lacking: lacking, judged: judged, n: people.length };
  }

  /* メニューの札の控え（人数と日付だけ）。全員を全部の項目で判定できた時だけ作る（読めない項目・方があれば作らない＝少なく数えた札を出さない） */
  function dueRecord(sum, today) {
    if (!sum || !ymdOk(today) || !sum.n || sum.judged !== sum.n) return null;
    var n = sum.lacking;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n > 9999 || Math.floor(n) !== n) return null;
    return { v: 1, at: today, rc: true, n: n };
  }
  /* メニューの札の文。控えが崩れている・今日より後・30日より前・0人の時は ''（仮置き） */
  function badgeText(raw, today) {
    var d;
    try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return ''; }
    if (!d || typeof d !== 'object' || d.v !== 1 || d.rc !== true || !ymdOk(d.at) || !ymdOk(today)) return '';
    var n = d.n;
    if (typeof n !== 'number' || !isFinite(n) || n < 1 || n > 9999 || Math.floor(n) !== n) return '';
    if (d.at > today) return '';
    var a = Date.UTC(+d.at.slice(0, 4), +d.at.slice(5, 7) - 1, +d.at.slice(8, 10));
    var t = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
    if ((t - a) / 86400000 > 30) return '';
    var when = (d.at.slice(0, 4) !== today.slice(0, 4) ? d.at.slice(0, 4) + '/' : '') + (+d.at.slice(5, 7)) + '/' + (+d.at.slice(8, 10));
    return '記録の欠け' + n + '人（' + when + '時点）';
  }

  var api = { VERSION: VERSION, CATALOG: CATALOG, DEFAULT_KEYS: DEFAULT_KEYS, FIELDS: FIELDS, itemsOf: itemsOf, checkSection: checkSection, judge: judge,
    ofResident: ofResident, summarize: summarize, dueRecord: dueRecord, badgeText: badgeText, ymdOk: ymdOk };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.RecCompleteCalc = api;
})(typeof window !== 'undefined' ? window : this);
