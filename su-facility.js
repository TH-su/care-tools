/* 介護ツール共通 ── 施設情報（法人・施設・事業所）の読み口（2026-09-24 新設）
 *
 * なぜ要るか:
 *   施設名・事業所名・事業所番号・住所・電話が各画面のコードに直接書かれていて、他の施設で使えなかった。
 *   値は同じ場所の facility-profile.json に1つだけ置き、画面はここから読む。外販の時は配る先ごとに
 *   facility-profile.json だけを差し替える（画面のコードは変えない）。
 *
 * 読み方:
 *   SUFacility.ready()            … 設定を読めているか（端末の控え・ファイルのどちらかから）
 *   SUFacility.onReady(fn)        … 読めたら（または読めないと分かったら）fn() を呼ぶ。読めた後なら直ちに呼ぶ
 *   SUFacility.office('通所')     … {kind, name, formalName, type, officeNo, address, tel, aliases[]}（無ければ空の器）
 *   SUFacility.has('通所')        … その事業所がこの施設にあるか（施設情報の offices に書いていない訪問・通所だけ false・読めていない時は true）（2026-12-13）
 *   SUFacility.officeName('通所') … 事業所の呼び名（未設定なら「通所介護」などの一般名）
 *   SUFacility.aliases()          … {呼び名: '施設'|'訪問'|'通所'}（名前・正式名・別名）
 *   SUFacility.get()              … 設定全体の写し（書き換えても元は変わらない）
 *   SUFacility.fill(text)         … 文中の {{施設}} {{訪問}} {{通所}} を事業所の呼び名に、{{施設名}} を施設名に差し替える（2026-09-24.2・施設名は .3）
 *   SUFacility.nameOf(kind)       … 事業所の名前そのもの（未設定なら空＝一般名で埋めない）。kind に '施設名' を渡すと施設名
 *   SUFacility.floors()           … [{no, label}]（未設定なら １階・２階 の2階建て＝これまでの並び）
 *   SUFacility.floorOf(room)      … 居室番号の先頭の数字が floors の no ならその階・それ以外は 0（全角数字も読む）
 *   SUFacility.floorLabel(no)     … 階の見出し（１階 など）
 *   SUFacility.roomPlan()         … 入居者マスタの間取り図（無ければ null）
 *   SUFacility.municipality()     … 施設のある市区町村（未設定なら空）（2026-10-08・監査10月版 #10）
 *   SUFacility.apps()             … この施設で使うアプリの id の配列（facility-profile.json の apps）。書いていなければ null＝全部使う（2026-10-12・監査10月版 v2）
 *   SUFacility.visitingClinics()  … 訪問診療の医療機関 [{name, aliases[]}]（facility-profile.json の visitingClinics）。書いていなければ空の配列（2026-10-14）
 *   SUFacility.clinicOf(text)     … かかりつけ欄の文字が当たる医療機関の name（name か aliases のどれかを含む）。当たらなければ空
 *   SUFacility.corpSettings()     … 法人設定 {homeGuidelineName, homeGuidelineUrl}（未設定なら空文字。URL は https:// だけ）（2026-10-11・#10）
 *   SUFacility.support()          … 困った時の問い合わせ先 {contactName, contactTel, hours, emergency, replyTarget}（文字列だけ・未設定なら空文字）（2026-10-26 本人指示）
 *   SUFacility.section(name)      … 画面ごとの設定の塊の写し（name は SECTIONS の名前だけ）。書いていなければ null。中身の形は読む画面が確かめる（2026-11-02）
 *   SUFacility.invoiceNo()        … 適格請求書発行事業者の登録番号（T と13桁の数字・facility-profile.json の invoiceNo）。書いていない・形が違えば空（2026-11-13 第6段 SP-03）
 *   SUFacility.bankTransfer()     … 振込先 {bankName, branchName, accountType, accountNo, holder}（facility-profile.json の bankTransfer）。5つそろって形が合う時だけ、無ければ null（2026-12-08 本人指示）
 *
 * 端末の控え:
 *   読めた設定を localStorage（su_facility_json_v1）に控え、次の起動ではまず控えを使う（通信できなくても表示が崩れない）。
 *   控えるのは施設の公開情報だけで、利用者・職員の情報は扱わない。
 *   事業所の種類のキー（施設/訪問/通所）は既存データとの互換のため固定（シフト作成の su_facility_profile_v1 と同じ）。
 */
(function () {
  'use strict';
  // 印 data-su-idle の画面（全支援 週間俯瞰の左右比較の盤面＝左右の枠を並べるだけの窓）では何もしない（読み込まなかったのと同じ・2026-12-06 本人指示）
  try { if (document.documentElement.hasAttribute('data-su-idle')) return; } catch (e) { /* 確かめられない時は今までどおり動く */ }
  if (window.SUFacility) return;

  var URL_JSON = 'facility-profile.json';
  var CACHE_KEY = 'su_facility_json_v1';
  var KINDS = ['施設', '訪問', '通所'];
  var GENERIC = { '施設': '施設', '訪問': '訪問介護', '通所': '通所介護' };
  var FIELDS = ['name', 'formalName', 'type', 'officeNo', 'address', 'tel'];
  /* 画面ごとの設定の塊（2026-11-02）。名前 → facility-profile.json の中の場所。ここでは「JSON の塊であること」と大きさだけを見て丸ごと持ち、
     中身の形（色の書き方・委員会の項目）は読む画面が確かめて、崩れていれば画面の既定に戻す */
  var SECTIONS = {
    scheduleColors: function (p) { return p.scheduleColors; },                                         /* 週間計画の A3 週間予定表の色 */
    committeeDefaults: function (p) { return p.corpSettings && p.corpSettings.committeeDefaults; },     /* 職員マスタの委員会の出荷時の既定（法人設定） */
    siteLabels: function (p) { return p.corpSettings && p.corpSettings.siteLabels; },                   /* 職員マスタの事業所の区分の名前（法人設定・2026-11-14 第6段 SM-02） */
    mealTimes: function (p) { return p.mealTimes; },                                                   /* 入居者マスタ・フェイスシートの食事の時刻の施設の既定 */
    mealForms: function (p) { return p.mealForms; },                                                   /* 体重管理の食事形態の表示名 */
    daycareNotes: function (p) { return p.daycareNotes; },                                             /* デイ利用表の昼食場所・備考の文（2026-11-02 便10） */
    daycareOutside: function (p) { return p.daycareOutside; },                                         /* デイ利用表の外部の利用者の区画（併設でないデイ・2026-11-17 D-02） */
    daycareTransport: function (p) { return p.daycareTransport; },                                     /* デイ利用表の送迎表を使うか（{ use: false } で送迎なし・2026-12-08） */
    residenceFees: function (p) { return p.residenceFees; },                                           /* 入居者マスタの収支の見通しの施設の利用料（介護度ごとの月額・2026-11-07） */
    patchCalendar: function (p) { return p.patchCalendar; },                                           /* 貼り薬カレンダーの薬の名前と貼る場所（2026-11-13） */
    rateDefaults: function (p) { return p.rateDefaults; },                                             /* 週間計画の単位単価の既定（地域区分の単価・端末に保存の無い時だけ・2026-11-13） */
    accidentReport: function (p) { return p.accidentReport; },                                         /* 事故報告書の紙だけの事業所名・所在地の書き方（2026-11-28） */
    trainingKasan: function (p) { return p.trainingKasan; },                                           /* 個別機能訓練計画書の「加算の要件」の要件の中身と出典（読み方は tp-kasan-calc.js の reqsOf・2026-12-12 本人指示） */
    equipSubsidies: function (p) { return p.equipSubsidies; },                                         /* 設備の更新の予算案の補助金の候補（名前・締め切り・対象の設備の種類・読み方は equip-calc.js の subsidiesOf・2026-12-15 本人指示） */
    recordComplete: function (p) { return p.recordComplete; },
    weightWatch: function (p) { return p.weightWatch; },                                               /* 体重管理の見張りの目安（loss1・loss3・loss6・bmi・mealDays・読み方は weight-watch-calc.js の thresholdsOf・2026-12-18 本人指示） */                                         /* 入居者マスタの記録の完成度で数える項目（items・extra・読み方は rec-complete-calc.js の itemsOf・2026-12-17 本人指示） */
    voiceNote: function (p) { return p.voiceNote; },                                                   /* 「話して残す」の録音と下書きの保管の日数（audioDays・draftDays・読み方は su-voice-calc.js の policyOf・2026-12-23 本人指示） */
    kintaiClock: function (p) { return p.kintaiClock; },                                               /* 打刻のタブレットを置いた日（placedOn・読み方は su-kclock-badge.js の placedOf・2026-12-30 本人指示） */
    annualPlan: function (p) { return p.annualPlan; },                                                 /* 「委員会・研修・訓練」の研修・訓練の回数と期限の日数（items・lateDays・hireDays・読み方は anp-calc.js の sectionOf・2026-12-26） */
    daycareDays: function (p) {                                                                        /* デイ利用表の曜日の列（通所の事業所の営業曜日 days・2026-11-14 第6段 K5） */
      for (var i = 0; i < p.offices.length; i++) if (p.offices[i] && p.offices[i].kind === '通所') return p.offices[i].days;
      return null;
    }
  };
  var SECTION_MAX = 50000;   /* 職員マスタの委員会を上限いっぱいに書いても収まる大きさ（9件×各欄の上限で約3万字） */

  var data = null, settled = false, waiters = [];

  function str(v) { return (typeof v === 'string') ? v : ''; }

  /* 振込先（2026-12-08 本人指示）。消耗品管理の明細の「お振込先」に出す。銀行名・支店名（各40字まで）・種類（普通・当座・貯蓄）・
     口座番号（空白・ハイフンを除き、全角の数字を半角に直して7桁）・名義（60字まで）の5つがそろって形が合う時だけ持ち、それ以外は null（書き損じを紙に出さない）。
     ★貼る前の確かめ（check/facility-secret-check.mjs の bankTransfer）と同じ読み方。片方を変えたら両方を同じにする */
  function bankOf(b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    var bank = str(b.bankName).trim(), branch = str(b.branchName).trim(), type = str(b.accountType).trim(), holder = str(b.holder).trim();
    var no = str(b.accountNo).replace(/[\s\-‐－−]/g, '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    if (!bank || bank.length > 40 || !branch || branch.length > 40) return null;
    if (type !== '普通' && type !== '当座' && type !== '貯蓄') return null;
    if (!/^[0-9]{7}$/.test(no) || !holder || holder.length > 60) return null;
    return { bankName: bank, branchName: branch, accountType: type, accountNo: no, holder: holder };
  }

  /* 受け取った設定を信じない（形の崩れた値は捨て、足りない所は空で埋める） */
  function norm(p) {
    if (!p || typeof p !== 'object' || !Array.isArray(p.offices)) return null;
    var out = { version: 1, corpName: str(p.corpName), facilityName: str(p.facilityName), municipality: str(p.municipality), invoiceNo: '', bankTransfer: null, offices: [], floors: [], roomPlan: null,
                corpSettings: { homeGuidelineName: '', homeGuidelineUrl: '' }, apps: null, visitingClinics: [],
                support: { contactName: '', contactTel: '', hours: '', emergency: '', replyTarget: '' }, sections: {}, secKeys: [], secUnknown: {}, absent: [] };
    /* 端末の控え（norm 済みの形）が前の版で作られ、その後に足した塊の名前を知らない時は、その塊を「まだ分からない」とする
       （控えには生の値が無いので、読めないのを「書いていない」と取り違えない。新しく読めた設定で消える・2026-12-08 反証レビュー） */
    var fromCache = !!(p.sections && typeof p.sections === 'object');
    var knewKeys = fromCache && Array.isArray(p.secKeys) ? p.secKeys : null;
    for (var sn in SECTIONS) {
      if (!Object.prototype.hasOwnProperty.call(SECTIONS, sn)) continue;
      var sv = null;
      /* 端末の控え（norm 済みの形）から読む時は sections の中にある */
      try { sv = (p.sections && typeof p.sections === 'object' && Object.prototype.hasOwnProperty.call(p.sections, sn)) ? p.sections[sn] : SECTIONS[sn](p); } catch (e) { sv = null; }
      if (fromCache && !Object.prototype.hasOwnProperty.call(p.sections, sn) && !(knewKeys && knewKeys.indexOf(sn) >= 0)) out.secUnknown[sn] = true;
      else out.secKeys.push(sn);
      if (!sv || typeof sv !== 'object') continue;
      var sj = '';
      try { sj = JSON.stringify(sv); } catch (e) { sj = ''; }
      if (sj && sj.length <= SECTION_MAX) out.sections[sn] = JSON.parse(sj);
    }
    /* 適格請求書発行事業者の登録番号（2026-11-13 第6段 SP-03）。明細・料金表の発行者の欄に出す。
       空白・ハイフンを除き、全角の英数字を半角に直して「T と13桁の数字」の形だけを持ち、それ以外は空（書き損じを紙に出さない）。
       ★貼る前の確かめ（check/facility-secret-check.mjs の invoiceNo）と同じ読み方。片方を変えたら両方を同じにする */
    var inv = str(p.invoiceNo).replace(/[\s\-‐－−]/g, '').replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    out.invoiceNo = /^T[0-9]{13}$/.test(inv) ? inv : '';
    out.bankTransfer = bankOf(p.bankTransfer);
    /* 訪問診療の医療機関（2026-10-14）。name は1〜40字、aliases は1〜40字の文字列だけ（空の名前・空の別名は捨てる＝空文字は何にでも当たるため） */
    if (Array.isArray(p.visitingClinics)) {
      for (var vc = 0; vc < p.visitingClinics.length && out.visitingClinics.length < 20; vc++) {
        var C = p.visitingClinics[vc], cn = C && str(C.name).trim();
        if (!cn || cn.length > 40) continue;
        var al = Array.isArray(C.aliases) ? C.aliases.filter(function (x) { return typeof x === 'string' && x.trim() && x.trim().length <= 40; }).map(function (x) { return x.trim(); }).slice(0, 10) : [];
        out.visitingClinics.push({ name: cn, aliases: al });
      }
    }
    /* 使うアプリ（2026-10-12）。英小文字の id だけを持つ。書いていない・空の配列は null＝全部使う
       （空の配列を「何も使わない」と読むと、書き損じ1つで接続設定の欄が全部消えるため） */
    if (Array.isArray(p.apps)) {
      var ap = p.apps.filter(function (x) { return typeof x === 'string' && /^[a-z]{2,16}$/.test(x); }).slice(0, 40);
      out.apps = ap.length ? ap : null;
    }
    /* 法人設定（2026-10-11）。名前は文字列だけ、URL は https:// で始まる形だけ持つ（紙と画面のリンクに出すため） */
    if (p.corpSettings && typeof p.corpSettings === 'object') {
      out.corpSettings.homeGuidelineName = str(p.corpSettings.homeGuidelineName).trim().slice(0, 80);
      var gu = str(p.corpSettings.homeGuidelineUrl).trim();
      out.corpSettings.homeGuidelineUrl = /^https:\/\/[^\s"<>]+$/.test(gu) ? gu.slice(0, 300) : '';
    }
    /* 困った時の問い合わせ先（2026-10-26 本人指示）。使い方・困った時とメニューに文字として出す。文字列だけを持ち、
       文字列でない値は空にする（数や配列を文字にして出さない）。公開サイトで誰でも読めるので、電話は公表済みの事業所の番号だけを書く決まり */
    if (p.support && typeof p.support === 'object' && !Array.isArray(p.support)) {
      out.support.contactName = str(p.support.contactName).trim().slice(0, 60);
      out.support.contactTel = str(p.support.contactTel).trim().slice(0, 30);
      out.support.hours = str(p.support.hours).trim().slice(0, 80);
      out.support.emergency = str(p.support.emergency).trim().slice(0, 120);
      out.support.replyTarget = str(p.support.replyTarget).trim().slice(0, 80);
    }
    if (Array.isArray(p.floors)) {
      for (var fl = 0; fl < p.floors.length; fl++) {
        var F = p.floors[fl];
        if (F && typeof F.no === 'number' && F.no >= 1 && F.no <= 9 && Math.floor(F.no) === F.no) out.floors.push({ no: F.no, label: str(F.label) || (F.no + '階') });
      }
    }
    /* 間取り図は形だけ確かめて丸ごと持つ（各階に cells の配列があること） */
    if (p.roomPlan && typeof p.roomPlan === 'object') {
      var okPlan = true, anyFloor = false;
      for (var pk in p.roomPlan) {
        if (!Object.prototype.hasOwnProperty.call(p.roomPlan, pk)) continue;
        anyFloor = true;
        if (!p.roomPlan[pk] || !Array.isArray(p.roomPlan[pk].cells)) { okPlan = false; break; }
      }
      if (okPlan && anyFloor) out.roomPlan = JSON.parse(JSON.stringify(p.roomPlan));
    }
    /* 施設に無い事業所（訪問・通所だけ・2026-12-13 代表者の決定「通所・訪問の無い施設も導入できるようにする」）。
       offices の器は今までどおり3つとも作り（無い事業所は空の器）、無いことは absent に持つ。
       端末の控え（norm 済みの形）は3つとも器があるので、控えの absent をそのまま読む。前の版の控え（absent が無い）は「全部ある」＝今までの動き */
    if (fromCache) {
      if (Array.isArray(p.absent)) for (var ab = 0; ab < p.absent.length; ab++) { if ((p.absent[ab] === '訪問' || p.absent[ab] === '通所') && out.absent.indexOf(p.absent[ab]) < 0) out.absent.push(p.absent[ab]); }
    } else {
      ['訪問', '通所'].forEach(function (kd) {
        var found = false;
        for (var i = 0; i < p.offices.length; i++) if (p.offices[i] && p.offices[i].kind === kd) found = true;
        if (!found) out.absent.push(kd);
      });
    }
    for (var k = 0; k < KINDS.length; k++) {
      var src = null;
      for (var i = 0; i < p.offices.length; i++) {
        if (p.offices[i] && p.offices[i].kind === KINDS[k]) { src = p.offices[i]; break; }
      }
      var o = { kind: KINDS[k], aliases: [] };
      for (var f = 0; f < FIELDS.length; f++) o[FIELDS[f]] = src ? str(src[FIELDS[f]]) : '';
      if (src && Array.isArray(src.aliases)) {
        for (var a = 0; a < src.aliases.length; a++) if (str(src.aliases[a])) o.aliases.push(src.aliases[a]);
      }
      out.offices.push(o);
    }
    return out;
  }

  function settle() {
    if (settled) return;
    settled = true;
    var list = waiters; waiters = [];
    for (var i = 0; i < list.length; i++) { try { list[i](); } catch (e) {} }
  }

  try {
    var cached = localStorage.getItem(CACHE_KEY);
    if (cached) data = norm(JSON.parse(cached));
  } catch (e) { data = null; }

  function refresh() {
    if (typeof fetch !== 'function') { settle(); return; }
    fetch(URL_JSON, { cache: 'no-cache' }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (j) {
      var n = norm(j);
      if (n) {
        data = n;
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(n)); } catch (e) {}
      }
      settle();
    }).catch(function () { settle(); });
  }
  refresh();

  function office(kind) {
    if (data) {
      for (var i = 0; i < data.offices.length; i++) if (data.offices[i].kind === kind) return JSON.parse(JSON.stringify(data.offices[i]));
    }
    var empty = { kind: kind, aliases: [] };
    for (var f = 0; f < FIELDS.length; f++) empty[FIELDS[f]] = '';
    return empty;
  }

  window.SUFacility = {
    ready: function () { return !!data; },
    /* 塊がこの版の決まりで読めているか（前の版の端末の控えだけで、その塊を知らない時は false・読めた設定が届けば true） */
    sectionKnown: function (name) { var n = String(name == null ? '' : name); return !!data && Object.prototype.hasOwnProperty.call(SECTIONS, n) && !(data.secUnknown && data.secUnknown[n]); },
    onReady: function (fn) {
      if (typeof fn !== 'function') return;
      if (settled) { try { fn(); } catch (e) {} } else waiters.push(fn);
    },
    get: function () { return data ? JSON.parse(JSON.stringify(data)) : null; },
    office: office,
    /* その事業所がこの施設にあるか（2026-12-13）。施設情報に書いていない訪問・通所だけ false。読めていない時・前の版の控えの時は true（今までどおり出す） */
    has: function (kind) { return !(data && data.absent && data.absent.indexOf(kind) >= 0); },
    officeName: function (kind) { return office(kind).name || GENERIC[kind] || ''; },
    fill: function (text) {
      return String(text == null ? '' : text).replace(/\{\{(施設名|施設|訪問|通所)\}\}/g, function (a, k) {
        if (k === '施設名') return (data && data.facilityName) || window.SUFacility.officeName('施設');
        return window.SUFacility.officeName(k);
      });
    },
    nameOf: function (kind) {
      if (kind === '施設名') return (data && data.facilityName) || office('施設').name;
      return office(kind).name;
    },
    floors: function () {
      return (data && data.floors.length) ? JSON.parse(JSON.stringify(data.floors)) : [{ no: 1, label: '１階' }, { no: 2, label: '２階' }];
    },
    floorOf: function (room) {
      var s = String(room == null ? '' : room).trim()
        .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
      var m = s.match(/^([1-9])/);
      if (!m) return 0;
      var n = parseInt(m[1], 10), fs = window.SUFacility.floors();
      for (var i = 0; i < fs.length; i++) if (fs[i].no === n) return n;
      return 0;
    },
    floorLabel: function (no) {
      var fs = window.SUFacility.floors();
      for (var i = 0; i < fs.length; i++) if (fs[i].no === no) return fs[i].label;
      return no + '階';
    },
    roomPlan: function () { return (data && data.roomPlan) ? JSON.parse(JSON.stringify(data.roomPlan)) : null; },
    municipality: function () { return (data && data.municipality) || ''; },
    invoiceNo: function () { return (data && data.invoiceNo) || ''; },
    bankTransfer: function () { var b = data && data.bankTransfer; return b ? { bankName: b.bankName, branchName: b.branchName, accountType: b.accountType, accountNo: b.accountNo, holder: b.holder } : null; },
    apps: function () { return (data && data.apps) ? data.apps.slice() : null; },
    visitingClinics: function () {
      return (data && data.visitingClinics) ? data.visitingClinics.map(function (c) { return { name: c.name, aliases: c.aliases.slice() }; }) : [];
    },
    clinicOf: function (text) {
      var t = String(text == null ? '' : text), list = (data && data.visitingClinics) || [];
      if (!t) return '';
      for (var i = 0; i < list.length; i++) {
        var keys = [list[i].name].concat(list[i].aliases);
        for (var j = 0; j < keys.length; j++) if (keys[j] && t.indexOf(keys[j]) >= 0) return list[i].name;
      }
      return '';
    },
    corpSettings: function () {
      var c = data && data.corpSettings;
      return { homeGuidelineName: (c && c.homeGuidelineName) || '', homeGuidelineUrl: (c && c.homeGuidelineUrl) || '' };
    },
    section: function (name) {
      var n = String(name == null ? '' : name);
      if (!Object.prototype.hasOwnProperty.call(SECTIONS, n)) return null;
      var v = data && data.sections && Object.prototype.hasOwnProperty.call(data.sections, n) ? data.sections[n] : null;
      return v ? JSON.parse(JSON.stringify(v)) : null;
    },
    support: function () {
      var c = (data && data.support) || {};
      return { contactName: c.contactName || '', contactTel: c.contactTel || '', hours: c.hours || '', emergency: c.emergency || '', replyTarget: c.replyTarget || '' };
    },
    aliases: function () {
      var map = {};
      if (!data) return map;
      for (var i = 0; i < data.offices.length; i++) {
        var o = data.offices[i];
        [o.name, o.formalName].concat(o.aliases).forEach(function (n) { if (n) map[n] = o.kind; });
      }
      return map;
    }
  };
})();
