/* fs-emg-calc.js — フェイスシートの「病院・救急隊用」の紙（A4 1枚）の純関数（本人指示 2026-12-21・紙の並びと文は仮置き）
 *
 * 画面（facesheet.html の部品 fs-emg.js）・メニューの札（su-fsemg-badge.js）・試験（check/unit/fs_emg_calc_test.js）が使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も読まない・書かない）。外部の AI へは送らない。
 *
 * 約束:
 *   1. 共通 DB（統合 0245 の fs_emg_get）の答えを確かめ直し、紙に載せる形（sheet）にそろえる。形の違う答えは null（紙を作らない）。
 *      文字は長さを切り、数は範囲を確かめ、知らない項目は捨てる（答えに余分な項目が付いていても紙に出さない）
 *   2. 紙の節は決まった8つ（SECTIONS の順）: 今の定期薬と頓服／アレルギーと禁忌／既往／ADL と認知の状態／
 *      直近7日のバイタルと食事／ご家族の連絡の順番／DNAR などの意向／かかりつけ医
 *   3. 書いていない項目は空のまま「記載なし」と出す（推測で埋めない）。欠けている項目の名前（miss）は共通 DB が決めた物をそのまま使う
 *   4. 失敗の種類は nofunc（口がまだ無い）・denied（権限が無い）・line（届かない）・fail（そのほか）に分ける（fs-aud-calc.js と同じ考え方）
 *   5. 札の文（badgeText）は人数だけ（氏名・番号は答えにも無い）
 */
(function (root) {
  'use strict';
  var VERSION = '2026-12-21';
  var KIND = 'emg';
  var LABEL = '病院・救急隊用';
  var NONE = '記載なし';
  var SECTIONS = ['meds', 'alg', 'hist', 'adl', 'week', 'fam', 'wish', 'doc'];
  var SEC_LABEL = { meds: '今の定期薬と頓服', alg: 'アレルギーと禁忌', hist: '既往', adl: 'ADL と認知の状態',
                    week: '直近7日のバイタルと食事（申し送りの目印）', fam: 'ご家族の連絡の順番', wish: 'DNAR などの意向', doc: 'かかりつけ医' };
  /* 欠けている項目の名前（共通 DB の private.fs_emg_miss と同じ6つ） */
  var MISS = ['meds', 'allergy', 'history', 'family', 'dnar', 'doctor'];
  var MISS_LABEL = { meds: '定期薬', allergy: 'アレルギー', history: '既往', family: 'ご家族の連絡先（1番）', dnar: 'DNAR', doctor: 'かかりつけ医' };
  var ROLE_LABEL = { field: '現場', office: '事務所', admin: '管理者' };
  var SLOTS = ['breakfast', 'lunch', 'dinner'];
  var SLOT_LABEL = { breakfast: '朝', lunch: '昼', dinner: '夕' };
  /* アレルゲン・禁食の符号 → 名前（facesheet.html・resident-master.html の ALG-TAGS の表と同じ名前。知らない符号は出さない） */
  var ALLERGEN = { ebi: 'えび', kani: 'かに', kurumi: 'くるみ', komugi: '小麦', soba: 'そば', tamago: '卵', nyu: '乳', rakkasei: '落花生' };
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var AT_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
  var ID_RE = /^[A-Za-z0-9_.:-]{1,40}$/;
  var MAX = { line: 120, text: 400, long: 1200, name: 60, medLines: 60, hist: 12, vit: 40, meals: 21, flags: 6 };

  function str(v, n) {
    if (v == null) return '';
    if (typeof v !== 'string' && typeof v !== 'number') return '';
    var s = String(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    s = s.replace(/^\s+|\s+$/g, '');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function one(v, n) { return str(v, n).replace(/\s*\n\s*/g, ' '); }
  function num(v, lo, hi) {
    if (v == null || v === '') return null;
    var x = typeof v === 'number' ? v : (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN);
    return (isFinite(x) && x >= lo && x <= hi) ? x : null;
  }
  function obj(v) { return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function dateOk(s) {
    var m = DATE_RE.exec(typeof s === 'string' ? s : '');
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }
  function atOk(s) {
    var m = AT_RE.exec(typeof s === 'string' ? s : '');
    return !!m && dateOk(m[1] + '-' + m[2] + '-' + m[3]) && +m[4] < 24 && +m[5] < 60;
  }
  function idOk(v) { return typeof v === 'string' && ID_RE.test(v); }
  /* 目印（配列か、読点・空白で区切った文字）を短い語の並びにする */
  function flags(v) {
    var a = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[\s,、・\/]+/) : []);
    var out = [];
    a.forEach(function (x) { var s = one(x, 20); if (s && out.indexOf(s) < 0 && out.length < MAX.flags) out.push(s); });
    return out;
  }
  /* 1行1剤の自由文 → 行の並び（空の行は捨てる。保存の形は変えない＝読むだけ） */
  function lines(v, n) {
    var out = [];
    str(v, 4000).split('\n').forEach(function (l) { var s = l.replace(/^\s+|\s+$/g, ''); if (s && out.length < n) out.push(s.length > MAX.line ? s.slice(0, MAX.line) + '…' : s); });
    return out;
  }
  function tagNames(v) {
    var out = [];
    arr(v).forEach(function (c) { if (typeof c === 'string' && Object.prototype.hasOwnProperty.call(ALLERGEN, c) && out.indexOf(ALLERGEN[c]) < 0) out.push(ALLERGEN[c]); });
    return out;
  }
  function mdOf(d) { var m = DATE_RE.exec(d); return m ? (+m[2]) + '/' + (+m[3]) : ''; }

  /* rpc の答え {data, error} を分ける */
  function rpcKind(r) {
    var e = r && r.error;
    if (e) {
      var c = String(e.code == null ? '' : e.code);
      if (c === 'PGRST202' || c === '42883' || /Could not find the function/.test(String(e.message || ''))) return { kind: 'nofunc' };
      if (c === 'PGRST301') return { kind: 'relogin' };   /* ログインの期限切れ */
      if (c === '42501' || c === 'PGRST302') return { kind: 'denied' };
      if (c === 'PGRST303') return { kind: 'fail', code: 'retry' };   /* 券を新しくした直後の1本だけ起きる（もう一度押せば通る） */
      if (!c) return { kind: 'line' };
      return { kind: 'fail', code: c.slice(0, 20) };
    }
    var d = r ? r.data : null;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { kind: 'fail', code: 'shape' };
    if (d.ok !== true) return { kind: 'fail', code: typeof d.error === 'string' ? d.error.slice(0, 20) : 'shape' };
    return { kind: 'ok', data: d };
  }

  /* fs_emg_get の答え（rpcKind の ok の data）を、頼んだ方の番号と照らして紙に載せる形にする。形が違えば null */
  function sheet(d, wantId) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1) return null;
    if (!atOk(d.at) || !dateOk(d.today)) return null;
    var r = obj(d.r);
    if (!idOk(r.id) || (wantId != null && String(wantId) !== r.id)) return null;
    var name = one(r.name, MAX.name);
    if (!name) return null;
    var meds = obj(d.meds), alg = obj(d.alg), hist = obj(d.hist), adl = obj(d.adl), cog = obj(d.cog), wish = obj(d.wish), doc = obj(d.doc);
    var out = { at: d.at, today: d.today, id: r.id };
    out.who = { name: name, kana: one(r.kana, MAX.name), room: one(r.room, 12), gender: one(r.gender, 6), birthDate: dateOk(r.birthDate) ? r.birthDate : '',
                careLevel: one(r.careLevel, 12), height: one(r.height, 8), weight: one(r.weight, 8), bloodType: one(r.bloodType, 12),
                hospitalized: r.hospitalized === true };
    out.meds = { regular: lines(meds.regular, MAX.medLines), prn: lines(meds.prn, 20), notes: str(meds.notes, MAX.text), highRisk: str(meds.highRisk, MAX.text),
                 sideEffects: str(meds.sideEffects, MAX.text), sleep: one(meds.sleep, MAX.line) };
    out.alg = { allergy: str(alg.allergy, MAX.text), allergens: tagNames(alg.allergenTags), forbidden: arr(alg.forbiddenTags).length,
                infections: str(alg.infections, MAX.text), medicalCare: str(alg.medicalCare, MAX.text) };
    var dis = [];
    arr(hist.diseases).forEach(function (x) {
      x = obj(x);
      var n = one(x.name, 80);
      if (n && dis.length < MAX.hist) dis.push({ name: n, onset: one(x.onset, 20), hospital: one(x.hospital, 40) });
    });
    out.hist = { diseases: dis, more: Math.max(0, arr(hist.diseases).filter(function (x) { return one(obj(x).name, 80); }).length - dis.length),
                 current: str(hist.current, MAX.long), past: str(hist.past, MAX.long), psych: str(hist.psych, MAX.text) };
    out.adl = { adl: one(adl.adl, 20), bedriddenRank: one(adl.bedriddenRank, 20), mobility: one(adl.mobility, 60), moveAid: one(adl.moveAid, 60),
                swallow: one(adl.swallow, 60), mealForm: one(adl.mealForm, 60), thickener: one(adl.thickener, 40), denture: one(adl.denture, 40),
                excreteWay: one(adl.excreteWay, 60), vision: one(adl.vision, 40), hearing: one(adl.hearing, 40) };
    out.cog = { dementia: one(cog.dementia, 20), exists: one(cog.exists, 20), type: one(cog.type, 60), score: one(cog.score, 40),
                commLevel: one(cog.commLevel, 60), communicate: one(cog.communicate, 60), decision: one(cog.decision, 60) };
    var fam = [];
    arr(d.fam).forEach(function (x) {
      x = obj(x);
      var o = (x.order === '1' || x.order === '2' || x.order === '3') ? x.order : '';
      var p = { order: o, relation: one(x.relation, 40), name: one(x.name, MAX.name), phone: one(x.phone, 40), time: one(x.time, 40), method: one(x.method, 20) };
      if ((p.name || p.phone) && fam.length < 3) fam.push(p);
    });
    out.fam = fam;
    out.wish = { dnar: str(wish.dnar, MAX.text), acp: str(wish.acp, MAX.long) };
    out.doc = { doctor: one(doc.doctor, 60), hospital: one(doc.hospital, 80), hospitalTel: one(doc.hospitalTel, 40),
                emergencyHospital: one(doc.emergencyHospital, 80), emergencyHospitalTel: one(doc.emergencyHospitalTel, 40),
                pharmacy: one(doc.pharmacy, 80), pharmacyTel: one(doc.pharmacyTel, 40) };
    var lo = addDays(d.today, -6);
    var vit = [];
    arr(d.vit).forEach(function (x) {
      x = obj(x);
      if (!dateOk(x.d) || x.d < lo || x.d > d.today || vit.length >= MAX.vit) return;
      vit.push({ d: x.d, t: /^\d{2}:\d{2}$/.test(String(x.t || '')) ? x.t : '', temp: num(x.temp, 30, 45), sys: num(x.sys, 30, 300), dia: num(x.dia, 20, 250),
                 pulse: num(x.pulse, 10, 300), spo2: num(x.spo2, 30, 100), flags: flags(x.flags) });
    });
    out.vit = vit;
    var meals = [];
    arr(d.meals).forEach(function (x) {
      x = obj(x);
      if (!dateOk(x.d) || x.d < lo || x.d > d.today || SLOTS.indexOf(x.slot) < 0 || meals.length >= MAX.meals) return;
      meals.push({ d: x.d, slot: x.slot, main: num(x.main, 0, 10), side: num(x.side, 0, 10), status: x.status === 'hospital' ? 'hospital' : '', flags: flags(x.flags) });
    });
    out.meals = meals;
    out.miss = arr(d.miss).filter(function (k, i, a) { return MISS.indexOf(k) >= 0 && a.indexOf(k) === i; });
    return out;
  }
  function addDays(ymd, n) {
    var m = DATE_RE.exec(ymd), dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    return dt.getUTCFullYear() + '-' + p(dt.getUTCMonth() + 1) + '-' + p(dt.getUTCDate());
  }
  /* 年齢（刷った日の時点・誕生日が読めない時は ''） */
  function ageOn(birth, today) {
    if (!dateOk(birth) || !dateOk(today) || birth > today) return '';
    var a = +today.slice(0, 4) - +birth.slice(0, 4);
    if (today.slice(5) < birth.slice(5)) a--;
    return (a >= 0 && a < 130) ? String(a) : '';
  }
  /* 直近7日の表の行（新しい日が上・その日の測定を時刻の順に・食事は朝昼夕の「主/副」）。記録の無い日も行を出す */
  function weekRows(s) {
    var rows = [];
    for (var i = 0; i < 7; i++) {
      var d = addDays(s.today, -i);
      var v = s.vit.filter(function (x) { return x.d === d; }).sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : 0; });
      var fl = [];
      var meal = SLOTS.map(function (sl) {
        var m = s.meals.filter(function (x) { return x.d === d && x.slot === sl; })[0];
        if (!m) return '';
        m.flags.forEach(function (f) { if (fl.indexOf(f) < 0) fl.push(f); });
        if (m.status === 'hospital') return SLOT_LABEL[sl] + ' 入院';
        return SLOT_LABEL[sl] + ' ' + (m.main == null ? '-' : m.main) + '/' + (m.side == null ? '-' : m.side);
      }).filter(Boolean);
      var vt = v.map(function (x) {
        x.flags.forEach(function (f) { if (fl.indexOf(f) < 0) fl.push(f); });
        var p = [];
        if (x.temp != null) p.push(x.temp.toFixed(1) + '℃');
        if (x.sys != null || x.dia != null) p.push((x.sys == null ? '-' : x.sys) + '/' + (x.dia == null ? '-' : x.dia));
        if (x.pulse != null) p.push('P' + x.pulse);
        if (x.spo2 != null) p.push('SpO2 ' + x.spo2 + '%');
        return p.length ? (x.t ? x.t + ' ' : '') + p.join(' ') : '';
      }).filter(Boolean);
      rows.push({ d: d, md: mdOf(d), vitals: vt, meals: meal, flags: fl.slice(0, MAX.flags) });
    }
    return rows;
  }
  /* ご家族の1行（「1番 長女 架空 一番　000-0000-0000（電話・昼）」） */
  function famLine(p) {
    var head = (p.order ? p.order + '番' : '順番なし') + (p.relation ? ' ' + p.relation : '') + (p.name ? ' ' + p.name : '');
    var tail = [p.method, p.time].filter(Boolean).join('・');
    return { head: head, phone: p.phone || NONE, tail: tail };
  }
  function missLabels(miss) { return arr(miss).filter(function (k) { return MISS.indexOf(k) >= 0; }).map(function (k) { return MISS_LABEL[k]; }); }
  /* 紙の題の下の1行（刷った日時と相手の種類） */
  function stampText(s) {
    var m = AT_RE.exec(s.at);
    return LABEL + '　' + m[1] + '年' + (+m[2]) + '月' + (+m[3]) + '日 ' + m[4] + ':' + m[5] + ' 印刷';
  }
  /* 確かめの窓の文（氏名は画面の中だけ） */
  function confirmText(name, logLines) {
    var t = '「' + LABEL + '」の紙（A4 1枚）を刷りますか？\n' + (name ? name + ' 様\n' : '') +
            '薬・既往・ご家族の電話番号を載せた紙です。刷った日時が控えに残ります。';
    if (logLines && logLines.length) t += '\n\n前に刷った控え: ' + logLines.join('、');
    return t;
  }
  /* fs_emg_log の答え → 表示の行（「12/22 02:13 現場」）。形の崩れた行は捨てる */
  function logLines(d) {
    var out = [];
    if (!d || typeof d !== 'object' || d.ok !== true) return out;
    var ty = dateOk(d.today) ? d.today.slice(0, 4) : null;
    arr(d.rows).forEach(function (w) {
      w = obj(w);
      var m = AT_RE.exec(typeof w.at === 'string' ? w.at : '');
      if (!m || w.to !== KIND || out.length >= 3) return;
      out.push((ty === m[1] ? '' : m[1] + '/') + (+m[2]) + '/' + (+m[3]) + ' ' + m[4] + ':' + m[5] + (ROLE_LABEL[w.role] ? ' ' + ROLE_LABEL[w.role] : ''));
    });
    return out;
  }
  /* 読めなかった時の職員向けの文 */
  function failText(k) {
    var kind = k && k.kind, code = k && k.code;
    if (kind === 'nofunc') return '「' + LABEL + '」の紙は、まだ使えません（準備中です）。施設の管理者に伝えてください。';
    if (kind === 'relogin') return 'ログインの期限が切れています。メニューの「ログイン」からログインし直して、もう一度押してください。';
    if (kind === 'denied') return 'このログインでは「' + LABEL + '」の紙を刷れません。施設の管理者に伝えてください。';
    if (kind === 'line') return '通信できないため、「' + LABEL + '」の紙を刷れませんでした。電波を確かめて、もう一度押してください。';
    if (code === 'limited') return '続けて刷った回数が多いため、今は刷れません。1時間ほど空けるか、事務所に伝えてください。';
    if (code === 'notfound') return 'この方の記録が見つかりませんでした。一覧を読み込み直してから、もう一度押してください。';
    return '「' + LABEL + '」の紙を作れませんでした。もう一度押して、同じなら施設の管理者に伝えてください。';
  }
  var LOGIN_MSG = '「' + LABEL + '」の紙は、ログインすると刷れます。メニューの「ログイン」からログインして、もう一度押してください。';
  /* メニューの札の文（fs_emg_miss_count の答え）。0人・形が違う時は ''（出さない） */
  function badgeText(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1) return '';
    var n = d.n, t = d.total;
    if (typeof n !== 'number' || typeof t !== 'number' || n !== Math.floor(n) || t !== Math.floor(t) || n < 1 || n > t || t > 5000) return '';
    return '救急の紙の項目なし' + n + '人';
  }

  var api = { VERSION: VERSION, KIND: KIND, LABEL: LABEL, NONE: NONE, SECTIONS: SECTIONS.slice(), SEC_LABEL: SEC_LABEL, MISS: MISS.slice(), MISS_LABEL: MISS_LABEL,
              LOGIN_MSG: LOGIN_MSG, idOk: idOk, dateOk: dateOk, rpcKind: rpcKind, sheet: sheet, ageOn: ageOn, weekRows: weekRows, famLine: famLine,
              missLabels: missLabels, stampText: stampText, confirmText: confirmText, logLines: logLines, failText: failText, badgeText: badgeText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FsEmgCalc = api;
})(typeof window !== 'undefined' ? window : this);
