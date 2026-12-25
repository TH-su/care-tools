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
 * ★担当と月の記録（2026-12-18 本人指示・担当の既定・入居の時の項目の既定・札と表の文は仮置き）:
 *   項目ごとに担当の役割（office 事務所・nurse 看護職・admin 管理者）を施設情報の recordComplete で決める:
 *     "owners": { "cert": "office", "x:bloodType": "nurse" }   … 決まった項目は名前、足した項目は x:欄名（extra の owner でも書ける）
 *     "admission": ["cert", "famOrder"]                        … 入居の時に埋める項目（決まった項目だけ）。入居申込・調整の標準タスクにも出す
 *   書いていない項目は CATALOG の既定の担当・既定の入居の時の印を使う。
 *   共通 DB（統合 0232 の rc_month_put）へ送るのは（方の番号・項目・担当・埋まっている／欠け）の組と、平均・欠け0の割合・人数だけ（pairsOf・statsOf）。
 *   氏名は送らない。全員を全部の項目で判定できた時だけ作る（読めない項目があれば送らない＝少なく数えない）。
 * 試験: check/unit/rec_complete_calc_test.js
 */
(function (g) {
  'use strict';

  var VERSION = '2026-12-18';

  /* 決まった項目（既定の並び）。label は画面の表と札の見出しに出す文・owner は既定の担当・admit は既定で入居の時に埋めるか（どれも仮置き） */
  var CATALOG = {
    cert:         { label: '認定期間', owner: 'office', admit: true },
    doctor:       { label: '主治医', owner: 'nurse', admit: true },
    meds:         { label: '服薬の一覧', owner: 'nurse', admit: true },
    famOrder:     { label: '家族の連絡の順番', owner: 'office', admit: true },
    photoConsent: { label: '顔写真の同意', owner: 'office', admit: true },
    disclosure:   { label: '重要事項の説明の日', owner: 'admin', admit: true }
  };
  /* 担当の役割（並びは表・札の順） */
  var ROLES = [['office', '事務所'], ['nurse', '看護職'], ['admin', '管理者']];
  var EXTRA_OWNER = 'office';
  function roleOk(r) { return r === 'office' || r === 'nurse' || r === 'admin'; }
  function roleLabel(r) { for (var i = 0; i < ROLES.length; i++) if (ROLES[i][0] === r) return ROLES[i][1]; return ''; }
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
    var obj = !!(sec && typeof sec === 'object' && !Array.isArray(sec));
    var owners = (obj && sec.owners && typeof sec.owners === 'object' && !Array.isArray(sec.owners)) ? sec.owners : {};
    var admit = (obj && Array.isArray(sec.admission)) ? sec.admission : null;
    function ownerOf(key, dflt, extraOwner) {
      if (has(owners, key) && roleOk(owners[key])) return owners[key];
      if (roleOk(extraOwner)) return extraOwner;
      return dflt;
    }
    if (obj && Array.isArray(sec.items)) keys = sec.items;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (typeof k !== 'string' || !has(CATALOG, k) || seen[k]) continue;
      seen[k] = 1;
      out.push({ key: k, label: CATALOG[k].label, owner: ownerOf(k, CATALOG[k].owner),
        admit: admit ? admit.indexOf(k) >= 0 : CATALOG[k].admit });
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
      out.push({ key: key, label: lb, field: e.field, owner: ownerOf(key, EXTRA_OWNER, e.owner), admit: false });   /* 足した項目は入居の時のタスクに出さない（仮置き） */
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
          if (has(e, 'owner') && !roleOk(e.owner)) bad.push({ where: w + '.owner', why: '担当（office・nurse・admin）ではありません' });
        });
      }
    }
    if (has(sec, 'owners')) {
      var ow = sec.owners;
      if (!ow || typeof ow !== 'object' || Array.isArray(ow)) bad.push({ where: 'recordComplete.owners', why: '{ } の形ではありません' });
      else Object.keys(ow).forEach(function (k) {
        var m = /^x:(.+)$/.exec(k);
        if (!(has(CATALOG, k) || (m && FIELDS.indexOf(m[1]) >= 0))) bad.push({ where: 'recordComplete.owners', why: '決まった項目か x:欄名 ではない名前があります' });
        else if (!roleOk(ow[k])) bad.push({ where: 'recordComplete.owners.' + k, why: '担当（office・nurse・admin）ではありません' });
      });
    }
    if (has(sec, 'admission')) {
      if (!Array.isArray(sec.admission)) bad.push({ where: 'recordComplete.admission', why: '一覧（[ ]）ではありません' });
      else {
        var sa = {};
        sec.admission.forEach(function (k, i) {
          if (typeof k !== 'string' || !has(CATALOG, k)) bad.push({ where: 'recordComplete.admission[' + i + ']', why: '決まった項目の名前（' + DEFAULT_KEYS.join('・') + '）ではありません' });
          else if (sa[k]) bad.push({ where: 'recordComplete.admission[' + i + ']', why: '同じ項目を2回書いています' });
          sa[k] = 1;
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
    var people = [], per = items.map(function (it) { return { key: it.key, label: it.label, owner: it.owner || '', miss: 0, unk: 0, na: 0 }; });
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

  var ID_RE = /^[0-9A-Za-z_-]{1,40}$/, KEY_RE = /^(x:)?[A-Za-z]{2,32}$/, YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
  function allJudged(sum) { return !!(sum && sum.n && sum.judged === sum.n && Array.isArray(sum.people)); }
  function r1(x) { return Math.round(x * 10) / 10; }

  /* 共通 DB へ送る組。[{id, k, r, s:'ok'|'miss'}]。全員を全部の項目で判定できた時だけ・番号の形が合わない方がいれば作らない（null） */
  function pairsOf(items, sum) {
    if (!allJudged(sum) || !Array.isArray(items) || !items.length) return null;
    var out = [];
    for (var i = 0; i < sum.people.length; i++) {
      var p = sum.people[i], id = String(p && p.r && p.r.id);
      if (!ID_RE.test(id)) return null;
      for (var j = 0; j < items.length; j++) {
        var it = items[j], a = p.res && p.res.marks ? p.res.marks[it.key] : null;
        if (a !== 'ok' && a !== 'miss') continue;
        if (!KEY_RE.test(it.key) || !roleOk(it.owner)) return null;
        out.push({ id: id, k: it.key, r: it.owner, s: a });
      }
    }
    return out.length ? out : null;
  }
  /* 平均と欠け0の割合（%・小数1桁）。割合に入る項目がある方だけで数える。数えられない時は null */
  function statsOf(sum) {
    if (!allJudged(sum)) return null;
    var c = 0, tot = 0, zero = 0;
    sum.people.forEach(function (p) {
      var x = p && p.res;
      if (!x || !x.total) return;
      c++; tot += x.done * 100 / x.total;
      if (!x.miss.length) zero++;
    });
    if (!c) return null;
    return { avg: r1(tot / c), zero: r1(zero * 100 / c), n: c };
  }
  function cnt(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= 99999 && Math.floor(v) === v; }
  /* 共通 DB の担当ごとの数 {office:{t,f},…} を確かめる。崩れていれば null */
  function rolesOk(x) {
    if (!x || typeof x !== 'object') return null;
    var o = {};
    for (var i = 0; i < ROLES.length; i++) {
      var v = x[ROLES[i][0]];
      if (!v || typeof v !== 'object' || !cnt(v.t) || !cnt(v.f) || v.f > v.t) return null;
      o[ROLES[i][0]] = { t: v.t, f: v.f };
    }
    return o;
  }
  function prevYm(ym) {
    var m = YM_RE.exec(ym); if (!m) return '';
    var y = +m[1], mo = +m[2] - 1;
    if (mo < 1) { y--; mo = 12; }
    return y + '-' + ('0' + mo).slice(-2);
  }
  function pctOk(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= 100; }
  /* rc_month_get の答えを表の行にする。[{ym, label, avg, zero, n, roles, dAvg, dZero, cur}]（新しい月が先）。崩れた行は飛ばす・答えが崩れていれば null */
  function monthView(data) {
    if (!data || typeof data !== 'object' || data.ok !== true || !Array.isArray(data.months)) return null;
    var cur = YM_RE.test(data.ym) ? data.ym : '', rows = [], by = {};
    data.months.forEach(function (m) {
      if (!m || typeof m !== 'object' || !YM_RE.test(m.ym) || by[m.ym]) return;
      var avg = Number(m.avg), zero = Number(m.zero), n = Number(m.n), roles = rolesOk(m.roles);
      if (!pctOk(avg) || !pctOk(zero) || !cnt(n) || !roles) return;
      var row = { ym: m.ym, label: (+m.ym.slice(0, 4)) + '年' + (+m.ym.slice(5, 7)) + '月', avg: avg, zero: zero, n: n, roles: roles, cur: m.ym === cur, dAvg: null, dZero: null };
      by[m.ym] = row; rows.push(row);
    });
    rows.sort(function (a, b) { return a.ym < b.ym ? 1 : a.ym > b.ym ? -1 : 0; });
    rows.forEach(function (r) {
      var p = by[prevYm(r.ym)];
      if (p) { r.dAvg = r1(r.avg - p.avg); r.dZero = r1(r.zero - p.zero); }
    });
    return rows;
  }
  /* 前の月との差の文（+1.5・-2・±0）。比べる月が無い時は '—' */
  function diffText(d) {
    if (typeof d !== 'number' || !isFinite(d)) return '—';
    return d > 0 ? '+' + d : d < 0 ? String(d) : '±0';
  }

  /* メニューの札の控え（人数と日付と、今月の担当ごとの数だけ）。全員を全部の項目で判定できた時だけ作る（読めない項目・方があれば作らない＝少なく数えた札を出さない）。
     roles（rc_month_put の答えの担当ごとの数）と ym がある時は、同じ v:1 の形に ym・roles を足す
     （v を変えないのは、公開の前から開いている前の版のメニューも人数の札を読めるように・反証レビュー 2026-12-18） */
  function dueRecord(sum, today, roles, ym) {
    if (!sum || !ymdOk(today) || !sum.n || sum.judged !== sum.n) return null;
    var n = sum.lacking;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n > 9999 || Math.floor(n) !== n) return null;
    var d = { v: 1, at: today, rc: true, n: n };
    var ro = rolesOk(roles);
    if (ro && typeof ym === 'string' && YM_RE.test(ym)) {
      d.ym = ym; d.roles = {};
      ROLES.forEach(function (r) { d.roles[r[0]] = [ro[r[0]].t, ro[r[0]].f]; });
    }
    return d;
  }
  /* 控えの今月の担当の数の文（「今月埋めた 事務所2/5・看護職1/3」）。今日と同じ月で、埋める数のある担当だけ。崩れていれば '' */
  function rolesText(d, today) {
    if (!d.roles || typeof d.roles !== 'object' || d.ym !== today.slice(0, 7) || d.at.slice(0, 7) !== d.ym) return '';
    var parts = [];
    for (var i = 0; i < ROLES.length; i++) {
      var v = d.roles[ROLES[i][0]];
      if (!Array.isArray(v) || v.length !== 2 || !cnt(v[0]) || !cnt(v[1]) || v[1] > v[0]) return '';   /* 崩れた担当の数は出さない */
      if (v[0] > 0) parts.push(ROLES[i][1] + v[1] + '/' + v[0]);
    }
    return parts.length ? '今月埋めた ' + parts.join('・') : '';
  }
  /* メニューの札の文。控えが崩れている・今日より後・30日より前は ''。0人で今月の担当の数も無い時も ''（仮置き）。
     今日と同じ月の控えは、埋める数のある担当の「埋めた/埋める」を後ろに足す（全部埋め終えた0人の月も出す） */
  function badgeText(raw, today) {
    var d;
    try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return ''; }
    if (!d || typeof d !== 'object' || d.v !== 1 || d.rc !== true || !ymdOk(d.at) || !ymdOk(today)) return '';
    var n = d.n;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n > 9999 || Math.floor(n) !== n) return '';
    if (d.at > today) return '';
    var a = Date.UTC(+d.at.slice(0, 4), +d.at.slice(5, 7) - 1, +d.at.slice(8, 10));
    var t = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
    if ((t - a) / 86400000 > 30) return '';
    var rt = rolesText(d, today);
    if (n < 1 && !rt) return '';
    var when = (d.at.slice(0, 4) !== today.slice(0, 4) ? d.at.slice(0, 4) + '/' : '') + (+d.at.slice(5, 7)) + '/' + (+d.at.slice(8, 10));
    return '記録の欠け' + n + '人（' + when + '時点）' + (rt ? '・' + rt : '');
  }

  /* 入居申込・調整の標準タスクに出す項目（決まった項目で、入居の時に埋めるもの）。[{key,label,owner,ownerLabel}] */
  function admissionItems(sec) {
    return itemsOf(sec).filter(function (it) { return !it.field && it.admit; })
      .map(function (it) { return { key: it.key, label: it.label, owner: it.owner, ownerLabel: roleLabel(it.owner) }; });
  }

  var api = { VERSION: VERSION, CATALOG: CATALOG, DEFAULT_KEYS: DEFAULT_KEYS, FIELDS: FIELDS, ROLES: ROLES, roleLabel: roleLabel, itemsOf: itemsOf, checkSection: checkSection, judge: judge,
    ofResident: ofResident, summarize: summarize, pairsOf: pairsOf, statsOf: statsOf, monthView: monthView, diffText: diffText, prevYm: prevYm,
    dueRecord: dueRecord, badgeText: badgeText, admissionItems: admissionItems, ymdOk: ymdOk };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.RecCompleteCalc = api;
})(typeof window !== 'undefined' ? window : this);
