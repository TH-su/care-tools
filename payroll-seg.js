/* 給与：期間の途中の改定（適用開始日）で勤怠を区切りに分ける純関数（2026-12-21 事務職員の要望・推奨案で仮置き）
   画面（payroll.js）が、設定の mid_change が入の時だけ使う。計算（payroll-calc.js の input.segments）へ渡す区切りを作る。
   ・bounds: 期間と、期間の途中に始まる版（共通 DB 統合 0242 の payroll_profile_mid）から、区切り [{from, to, profile}] を作る
   ・tailRows: 勤怠の生の記録（kintai_month_get）を、区切りの開始日から末日までの期間で数え直す（kintai-calc.js の computeMonth・締めた時の設定のまま）
   ・split: 月の勤怠（締めた控えを attFromKintai で読んだ形）を区切りに分ける。後ろの区切りは「その開始日から末日までの数え」の差で決め、
     最初の区切りは「月の控え−2つ目の開始日からの数え」。日・週・月の30分丸めの合計が月の控えと同じになる。
     60時間超の上乗せは時の順で付け直す（前の区切りから法定外を積み、60時間を超えた所から）。
     freee から取り込んだ人は日ごとの記録が無いので、予定（シフト）の所定日数の比で分け、estimated の印を付ける。
   金額は数えない（勤怠の分・日だけ）。端末に何も残さない・通信しない。 */
(function (root) {
  'use strict';
  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')); }
  function addDays(d, n) { var t = new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000); return t.toISOString().slice(0, 10); }
  function fin(n) { n = Number(n); return isFinite(n) ? n : 0; }
  var OVER60 = 3600;
  /* 区切りに付けない（最初の区切りだけに置く）鍵。計算は勤怠の手当・要確認・締めの印を最初の区切りで月の勤怠から読む */
  var FIRST_ONLY = { reviewCount: 1, missing: 1, allow: 1, allowBad: 1, allowUnsaved: 1, lockedAt: 1, locked: 1 };
  var COPY_ALL = { imported: 1 };

  /* 期間 period と、その人の期間の途中に始まる版 mids（[{effective_from, data}]）・初日の版 first から区切りを作る。途中の版が無ければ null */
  function bounds(period, first, mids) {
    if (!period || !isDate(period.from) || !isDate(period.to) || !first || typeof first !== 'object') return null;
    var ms = arr(mids).filter(function (v) { return v && isDate(v.effective_from) && v.effective_from > period.from && v.effective_from <= period.to && v.data && typeof v.data === 'object'; })
      .slice().sort(function (a, b) { return a.effective_from < b.effective_from ? -1 : a.effective_from > b.effective_from ? 1 : 0; });
    var uniq = []; ms.forEach(function (v) { if (!uniq.length || uniq[uniq.length - 1].effective_from !== v.effective_from) uniq.push(v); });
    if (!uniq.length) return null;
    if (uniq.length > 11) return null;   /* 計算は区切り12まで */
    var out = [{ from: period.from, to: addDays(uniq[0].effective_from, -1), profile: first }];
    uniq.forEach(function (v, i) { out.push({ from: v.effective_from, to: i + 1 < uniq.length ? addDays(uniq[i + 1].effective_from, -1) : period.to, profile: v.data, rev: v.rev }); });
    return out;
  }

  /* 区切りの開始日 cut から期間の末日までを数え直し、職員ごとの控えの行を返す { staff_id: row } */
  function tailRows(K, raw, ym, cut, period, config, lockedAt, now) {
    raw = obj(raw);
    var m = K.computeMonth({ ym: ym, period: { from: cut, to: period.to }, staff: arr(raw.staff), schedule: arr(raw.schedule), punches: arr(raw.punches), days: arr(raw.days),
      leave_uses: arr(raw.leave_uses), config: obj(config), absences: arr(raw.absences), schedEdits: arr(raw.sched_edits), lockedAt: lockedAt || null, now: now == null ? Date.now() : now });
    var out = {};
    arr(K.snapshotOf(m).rows).forEach(function (r) { if (r && typeof r.staff_id === 'string') out[r.staff_id] = r; });
    return out;
  }

  function isHalfKey(k) { return /Days$/.test(k) && k !== 'holidayWorkDays'; }
  function diffVal(k, a, b) {
    var v = fin(a) - fin(b);
    if (isHalfKey(k)) v = Math.round(v * 2) / 2; else v = Math.round(v);
    return v < 0 ? 0 : v;
  }
  /* 数の並び（holidayDaysMin）の差: a から b の要素を1つずつ取り除く */
  function listDiff(a, b) {
    var rest = arr(a).slice();
    arr(b).forEach(function (x) { var i = rest.indexOf(x); if (i >= 0) rest.splice(i, 1); });
    return rest;
  }

  /* full: 月の勤怠（attFromKintai の形）。tails: 区切り2つ目以降の開始日からの数え（同じ形）を区切りの順に。区切りごとの勤怠の配列を返す */
  function split(full, tails, n) {
    full = obj(full);
    var segs = [], i, k, nums = [];
    Object.keys(full).forEach(function (key) { if (typeof full[key] === 'number') nums.push(key); });
    /* 区切り i の勤怠＝ tail_i − tail_{i+1}（tail_0＝月の控え・tail_n＝空） */
    var T = [full].concat(arr(tails).map(obj));
    for (i = 0; i < n; i++) {
      var a = T[i] || {}, b = i + 1 < n ? (T[i + 1] || {}) : null, s = {};
      nums.forEach(function (key) {
        if (key === 'over60Min' || FIRST_ONLY[key]) return;
        s[key] = b ? diffVal(key, a[key], b[key]) : (isHalfKey(key) ? Math.max(0, Math.round(fin(a[key]) * 2) / 2) : Math.max(0, Math.round(fin(a[key]))));
      });
      var ca = obj(a.counts), cb = b ? obj(b.counts) : {}, c = {};
      Object.keys(ca).forEach(function (ck) { var v = Math.round(fin(ca[ck]) - fin(cb[ck])); if (v > 0) c[ck] = v; });
      s.counts = c;
      if (Array.isArray(full.holidayDaysMin)) s.holidayDaysMin = b ? listDiff(a.holidayDaysMin, b.holidayDaysMin) : arr(a.holidayDaysMin).slice();
      for (k in COPY_ALL) if (full[k] !== undefined) s[k] = full[k];
      if (i === 0) for (k in FIRST_ONLY) if (full[k] !== undefined) s[k] = full[k];
      segs.push(s);
    }
    /* 区切りの和が月の控えと合わない時（1か月単位の変形労働で後ろの区切りだけの総枠が狭く、後ろの法定外が月より多く出る等・反証レビュー 2026-12-21）は
       分けた値を使わず null を返す（画面が予定の比で分け直す）。払い過ぎにしない */
    for (var ki = 0; ki < nums.length; ki++) {
      var nk = nums[ki];
      if (nk === 'over60Min' || FIRST_ONLY[nk]) continue;
      var sum = 0; segs.forEach(function (s) { sum += fin(s[nk]); });
      var want = isHalfKey(nk) ? Math.max(0, Math.round(fin(full[nk]) * 2) / 2) : Math.max(0, Math.round(fin(full[nk])));
      if (Math.abs(sum - want) > 1e-9) return null;
    }
    /* 内数の整え: 区切りごとの法定外の内数（別に支給する残業）を法定外まで */
    segs.forEach(function (s) { if (s.sepOverMin != null && s.legalOverMin != null && s.sepOverMin > s.legalOverMin) s.sepOverMin = s.legalOverMin; });
    over60(full, segs);
    return segs;
  }
  /* 60時間超の上乗せを時の順で付け直す（月の合計は月の控えの over60Min） */
  function over60(full, segs) {
    if (typeof full.over60Min !== 'number') return;
    var total = Math.max(0, Math.round(full.over60Min)), cum = 0, given = 0;
    segs.forEach(function (s, i) {
      var lo = fin(s.legalOverMin), before = Math.max(0, cum - OVER60);
      cum += lo;
      var v = Math.max(0, cum - OVER60) - before;
      if (given + v > total) v = total - given;
      if (i === segs.length - 1) v = total - given;
      if (v < 0) v = 0;
      s.over60Min = v; given += v;
    });
  }

  /* freee から取り込んだ人（日ごとの記録が無い）: 予定の所定日数の比 w（区切りごと）で分ける。日の鍵は月の値が半日の時だけ半日きざみ（整数の日は1日きざみ）、ほかは分の整数。最後の区切りが端数を持つ */
  function splitByRatio(full, w) {
    full = obj(full);
    var n = w.length, tot = w.reduce(function (x, y) { return x + Math.max(0, fin(y)); }, 0);
    if (tot <= 0) { w = w.map(function () { return 1; }); tot = n; }
    var segs = [], i;
    for (i = 0; i < n; i++) segs.push({});
    Object.keys(full).forEach(function (key) {
      var v = full[key];
      if (FIRST_ONLY[key]) { segs[0][key] = v; return; }
      if (typeof v === 'number') {
        /* 日の鍵は、月の値が半日きざみの時だけ半日で分ける（整数の日を半日ずつに分けると、計算が出勤日数を区切りごとに丸めて通勤手当が1日分多くなる・2026-12-23） */
        var unit = isHalfKey(key) && Math.round(fin(v) * 2) % 2 !== 0 ? 2 : 1, all = Math.round(fin(v) * unit), acc = 0, given = 0;
        for (i = 0; i < n; i++) {
          acc += Math.max(0, fin(w[i]));
          var upto = i === n - 1 ? all : Math.floor(all * acc / tot);
          segs[i][key] = (upto - given) / unit; given = upto;
        }
      } else if (key === 'counts') {
        for (i = 0; i < n; i++) segs[i].counts = {};
        Object.keys(obj(v)).forEach(function (ck) {
          var all2 = Math.round(fin(v[ck])), acc2 = 0, g2 = 0;
          for (i = 0; i < n; i++) { acc2 += Math.max(0, fin(w[i])); var u2 = i === n - 1 ? all2 : Math.floor(all2 * acc2 / tot); if (u2 - g2 > 0) segs[i].counts[ck] = u2 - g2; g2 = u2; }
        });
      } else if (COPY_ALL[key]) { for (i = 0; i < n; i++) segs[i][key] = v; }
    });
    segs.forEach(function (s) { s.estimated = true; });
    return segs;
  }

  var api = { bounds: bounds, tailRows: tailRows, split: split, splitByRatio: splitByRatio, addDays: addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PayrollSeg = api;
})(typeof window !== 'undefined' ? window : this);
