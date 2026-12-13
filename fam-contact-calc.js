/* fam-contact-calc.js — 家族ごとの連絡の順番（1〜3）・つながりやすい時間帯・連絡の方法の純関数（2026-12-13 本人指示）
 *
 * 入居者マスタの家族の欄（family の1人ずつ）に contactOrder（'1'〜'3' か空）・contactTime（40字まで）・contactMethod（20字まで）を持つ。
 * 使うのは入居者マスタの編集画面・家族構成図の「入居者マスタの家族」の窓・事故報告書と受診連絡の「家族への連絡」の候補
 * （fam-contact-pick.js）。試験は check/unit/fam_contact_test.js。
 *
 * 約束:
 *  - 電話番号は候補（cands の phone）にだけ入れる。保存する文（pickText）・事故報告書の続柄（relKind）には入れない。
 *  - 順番の決まっていない方（undecided）＝家族の欄に1人以上いて「1番」が誰にも無い方（共通 DB の res_fam_order_count と同じ数え方）。
 *  - 形の違う値は空として扱う（推測で埋めない）。
 */
(function (root) {
  'use strict';
  var ORDERS = ['1', '2', '3'];
  /* 連絡の方法の選択肢（仮置き）。これ以外の値（前に手で入れた値）は消さずにそのまま出す */
  var METHODS = ['電話', '携帯電話', 'ショートメール', 'メール', 'LINE', 'FAX'];
  var MAX = { contactTime: 40, contactMethod: 20 };

  function txt(v) { return String(v == null ? '' : v).trim(); }
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function orderOf(f) { var s = txt(f && f.contactOrder); return ORDERS.indexOf(s) >= 0 ? s : ''; }
  /* 家族の欄の行として数える人（氏名・電話・住所のどれかがある・入居者マスタの保存と同じ規則） */
  function isMember(f) { return !!f && typeof f === 'object' && !!(txt(f.name) || txt(f.phone) || txt(f.address)); }
  function members(fam) { return Array.isArray(fam) ? fam.filter(isMember) : []; }

  /* 1人分の連絡の3つを決まった形にそろえる（入居者マスタの GAS の _famNorm と同じ読み方） */
  function norm(f) {
    return { contactOrder: orderOf(f), contactTime: txt(f && f.contactTime).slice(0, MAX.contactTime),
             contactMethod: txt(f && f.contactMethod).slice(0, MAX.contactMethod) };
  }

  /* 候補の一覧: 順番のある人を 1→2→3（同じ順番は並びの順）、その後に順番の無い人。電話は候補の中だけに持つ */
  function cands(fam) {
    var out = members(fam).map(function (f, i) {
      var n = norm(f);
      return { i: i, order: n.contactOrder, name: txt(f.name), relation: txt(f.relation), time: n.contactTime,
               method: n.contactMethod, phone: txt(f.phone), kp: f.kp === true || f.kp === 'true', emergency: f.emergency === true || f.emergency === 'true' };
    });
    out.sort(function (a, b) {
      var x = a.order ? +a.order : 9, y = b.order ? +b.order : 9;
      return x !== y ? x - y : a.i - b.i;
    });
    return out;
  }

  /* 順番が決まっていない方か（家族が1人以上いて「1番」が無い）。家族の欄が空の方は false（別に nofam で数える） */
  function undecided(fam) {
    var m = members(fam);
    return m.length > 0 && !m.some(function (f) { return orderOf(f) === '1'; });
  }

  /* 入居者マスタの編集画面の保存前の確かめ。同じ順番が2人にある・氏名の無い人に順番がある時の文を返す（無ければ空の配列） */
  function check(fam) {
    var errs = [], seen = {};
    members(fam).forEach(function (f) {
      var o = orderOf(f);
      if (!o) return;
      if (!txt(f.name)) { errs.push('連絡の順番 ' + o + ' の方の氏名が空です。'); return; }
      if (seen[o]) errs.push('連絡の順番 ' + o + ' が「' + seen[o] + '」さんと「' + txt(f.name) + '」さんの2人にあります。1人にしてください。');
      else seen[o] = txt(f.name);
    });
    if (Array.isArray(fam)) fam.forEach(function (f) {
      if (!f || typeof f !== 'object') return;
      var s = txt(f.contactOrder);
      if (s && ORDERS.indexOf(s) < 0) errs.push('連絡の順番は 1・2・3 のどれかにしてください。');
      if (txt(f.contactTime).length > MAX.contactTime) errs.push('つながりやすい時間帯は' + MAX.contactTime + '字までです。');
      if (txt(f.contactMethod).length > MAX.contactMethod) errs.push('連絡の方法は' + MAX.contactMethod + '字までです。');
    });
    return errs;
  }

  /* 候補を1行の文にする（保存する文。電話番号は入れない） */
  function pickText(c) {
    if (!c) return '';
    var head = (c.order ? c.order + '番 ' : '') + [c.relation, c.name].filter(Boolean).join(' ');
    var tail = [c.method, c.time].filter(Boolean).join('・');
    return (head + (tail ? '（' + tail + '）' : '')).trim();
  }

  /* 事故報告書の「報告した家族等の続柄」の選択肢へ当てる（spouse・child・childSpouse・other）。
     「長男の妻」「嫁」「婿」は子の配偶者、「妻」「夫」「配偶者」は配偶者、「長男」「長女」「息子」「娘」「子」は子。ほかは other */
  function relKind(rel) {
    var r = txt(rel).replace(/[\s　]+/g, '');
    if (!r) return 'other';
    if (/^(嫁|婿|(長|次|三|四|五|末)?(男|女)の(妻|夫)|息子の(妻|嫁)|娘の(夫|婿)|子の配偶者)$/.test(r)) return 'childSpouse';
    if (/^(妻|夫|配偶者|主人|ご主人|奥様|奥さん)$/.test(r)) return 'spouse';
    if (/^(長|次|三|四|五|末)?(男|女)$|^(息子|娘|子|実子|長子)$/.test(r)) return 'child';
    return 'other';
  }

  /* メニューの管理者の札（共通 DB 統合 0215 の res_fam_order_count の答え・人数と日付だけ）。
     none = 在籍で家族の欄に1人以上いて「1番」が誰にも無い方、nofam = 在籍で家族の欄が空の方（仮置き） */
  var YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
  function cnt(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v; }
  function normCount(r) {
    if (!r || typeof r !== 'object' || r.ok !== true || r.ver !== 1 || !YMD.test(String(r.today || ''))
      || !cnt(r.total) || !cnt(r.none) || !cnt(r.nofam) || r.none + r.nofam > r.total) return null;
    return { today: r.today, total: r.total, none: r.none, nofam: r.nofam };
  }
  function badgeText(c) {
    if (!c || !cnt(c.none) || !cnt(c.nofam) || (c.none < 1 && c.nofam < 1)) return '';
    var m = YMD.exec(String(c.today || '')); if (!m) return '';
    var parts = [];
    if (c.none > 0) parts.push('連絡の順番なし' + c.none + '人');
    if (c.nofam > 0) parts.push('家族の欄が空' + c.nofam + '人');
    return parts.join('・') + '（' + (+m[2]) + '/' + (+m[3]) + '時点）';
  }

  var api = { ORDERS: ORDERS, METHODS: METHODS, MAX: MAX, norm: norm, orderOf: orderOf, members: members, cands: cands,
              undecided: undecided, check: check, pickText: pickText, relKind: relKind, own: own,
              normCount: normCount, badgeText: badgeText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FamContactCalc = api;
})(typeof window !== 'undefined' ? window : this);
