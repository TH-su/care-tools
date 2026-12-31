/* kintai-shift-check.js — シフト作成の予定が勤怠に漏れなく入ったかを、読み込みのたびに突き合わせる純関数（2026-12-25 新設・代表者の指示「確実に漏れがないことを確認」）
 * ════════════════════════════════════════════════════════════════
 * ・知らせだけ。予定・打刻・数えた時間・給与は変えない
 * ・DOM・通信・console・時計を持たない。予定の作り方は kintai-calc.js（buildSchedule・staffVisible）を呼ぶだけで、ここに持たない
 * ・試験は check/unit/kintai_shift_check_test.js
 * ・氏名・番号などの個人情報をこのファイルに書かない
 */
(function (root) {
  'use strict';
  var C = (typeof require !== 'undefined' && typeof window === 'undefined') ? require('./kintai-calc.js') : root.KintaiCalc;
  var S = (typeof require !== 'undefined' && typeof window === 'undefined') ? require('./shift-symbols.js') : root.ShiftSymbols;

  function ms(v) { return v ? Date.parse(v) : 0; }   /* DB と画面で時刻の書き方（Z・+00:00）が違うので、値で比べる */
  function keyOf(r) { return [r.staff_id, r.work_date, r.kind, ms(r.start_at), ms(r.end_at)].join('|'); }
  function dayKey(r) { return r.staff_id + '|' + r.work_date; }

  /* opts: {
   *   months:   [{ ym, plan, nextPlan, rows }]（rows は取り込みで作った予定の行）
   *   staff:    シフトの職員の一覧・symbols・settings（シフトの設定）
   *   schedule: 取り込んだ後に勤怠から読んだ予定の行（kintai_month_get の schedule）
   *   edits:    予定の手直し（kintai_month_get の sched_edits）。手直しのある日はシフトと違ってよいので比べない
   *   known:    勤怠の職員 [{ staff_id, name, active }]
   *   period:   { from, to }（この月分の日だけを見る）
   * }
   * 返す: [{ staff_id, name, why, dates:[…], alert }]（1人・理由ごとに1行）
   *   missing … シフトにあるのに、同じ時刻の予定が勤怠に無い
   *   gone    … シフトの職員の一覧に居ない人に、勤務のマスが残っている（職員の削除など）
   *   hidden  … 休職・非表示・退職の月の後の人に、勤務のマスが残っている（反映しないのが決まり）
   *   alert は帯で知らせるか（missing と、勤怠で休止にしていない gone だけ） */
  function leaks(opts) {
    var o = opts || {}, p = o.period || {}, out = [], by = {}, have = {}, edited = {}, known = {}, inList = {};
    (o.schedule || []).forEach(function (r) { have[keyOf(r)] = 1; });
    (o.edits || []).forEach(function (e) { if (e && !e.voided_at) edited[dayKey(e)] = 1; });
    (o.known || []).forEach(function (s) { known[s.staff_id] = s; });
    (o.staff || []).forEach(function (s) { if (s && typeof s.id === 'string') inList[s.id] = s; });
    function inPer(d) { return (!p.from || d >= p.from) && (!p.to || d <= p.to); }
    function add(sid, why, date, alert) {
      var k = sid + '|' + why, st = inList[sid], kn = known[sid];
      if (!by[k]) { by[k] = { staff_id: sid, name: String((kn && kn.name) || (st && st.name) || sid), why: why, dates: [], alert: alert }; out.push(by[k]); }
      if (by[k].dates.indexOf(date) < 0) by[k].dates.push(date);
    }
    (o.months || []).forEach(function (m) {
      (m.rows || []).forEach(function (r) {
        if (inPer(r.work_date) && !edited[dayKey(r)] && !have[keyOf(r)]) add(r.staff_id, 'missing', r.work_date, true);
        /* 夜勤専従の有休（期間の初日の「有)」）は前の日＝締めた月分の末日に入る。締めた後に書き足すと、どちらの日にも入らないので知らせる（2026-12-31） */
        else if (p.from && r.kind === 'paid' && /\)$/.test(r.symbol || '') && r.work_date === C.addDays(p.from, -1) && !edited[dayKey(r)] && !have[keyOf(r)] &&
          !(o.schedule || []).some(function (x) { return x.staff_id === r.staff_id && x.kind === 'paid' && x.work_date === p.from; })) add(r.staff_id, 'missing', r.work_date, true);
      });
      /* 取り込みで飛ばした人のマス: 仮に在籍として同じ読み方で予定にし、勤務・有休が残っている人だけを拾う */
      var ids = {}, plan = m.plan || {}, k;
      for (k in plan.cells || {}) ids[k] = 1;
      for (k in plan.subCells || {}) ids[k] = 1;
      var ghost = Object.keys(ids).filter(function (id) { return !C.staffVisible(inList[id], m.ym); }).map(function (id) {
        var st = inList[id];
        return { id: id, name: String((st && st.name) || (known[id] && known[id].name) || id), mainDivision: st && st.mainDivision };
      });
      if (!ghost.length) return;
      C.buildSchedule({ ym: m.ym, plan: plan, nextPlan: m.nextPlan || {}, staff: ghost, symbols: o.symbols || [], settings: o.settings || {} }).rows.forEach(function (r) {
        if (!inPer(r.work_date)) return;
        var kn = known[r.staff_id];
        if (inList[r.staff_id]) add(r.staff_id, 'hidden', r.work_date, false);
        else add(r.staff_id, 'gone', r.work_date, !(kn && kn.active === false));
      });
    });
    out.forEach(function (x) { x.dates.sort(); });
    return out;
  }

  /* 休みの日の表示（事務の要望・本人指示 2026-12-28「公休の日は予定に「公休」と入れる」）。
     勤怠の予定の行は勤務・夜勤・有休だけなので、休みの記号はシフトの確定版のマスから読む。表示だけで、数え方・勤怠の予定の行には入れない。
     勤務・夜勤の入り・有休・読めない記号が1つでもある日と、何も書いていない日は出さない（空欄＝シフトに何も入っていない、または取り込めていない）。
     夜勤専従の人の明けだけの日は「夜勤明け」でなく「公休」（夜勤を有給で休んだ明けの「有)」の日も。有休は入りの日に出る・本人指示 2026-12-31）。日勤の人が夜勤に入った時の明けは「夜勤明け」のまま。
     opts: { months: [{ ym, plan }], staff, symbols }　返す: { '職員ID|日付': '公休'・'夜勤明け' など } */
  var OFF_JA = { '休': '公休', '公': '公休', '希': '公休', '明': '夜勤明け' };   /* 希望休はシフトの freee 出力と同じく公休・夜勤明けは仮置き */
  function offDays(opts) {
    var o = opts || {}, syms = o.symbols && o.symbols.length ? o.symbols : S.DEFAULT_SYMBOLS, out = {};
    function offName(p) {
      if (OFF_JA[p.code]) return OFF_JA[p.code];
      var m = syms.filter(function (x) { return x && x.code === p.code; })[0];
      return String((m && m.label) || p.code || '休み');
    }
    (o.months || []).forEach(function (m) {
      var plan = m.plan || {}, nd = +C.addDays(C.nextYm(m.ym) + '-01', -1).slice(8);
      (o.staff || []).forEach(function (st) {
        /* 後から休職・非表示にした人も、勤務していた月の休みは出す（今の印では外さない）。外すのは退職の月の後だけ */
        if (!st || !st.id || !C.staffVisible({ id: st.id, retireMonth: st.retireMonth }, m.ym)) return;
        var night = C.isNightStaff(st), subs = (plan.subCells || {})[st.id] || {}, rows = [(plan.cells || {})[st.id]];
        for (var dv in subs) rows.push(subs[dv]);
        for (var d = 1; d <= nd; d++) {
          var dd = (d < 10 ? '0' : '') + d, off = '', after = false, other = false;
          rows.forEach(function (c) {
            var raw = c ? (c[String(d)] != null ? c[String(d)] : c[dd]) : null;
            if (raw == null || String(raw) === '') return;
            var p = S.parseCell(String(raw), syms);
            if (p.error || p.paidNightStart) other = true;
            p.parts.forEach(function (x, k) {
              if (x.kind === 'nightOut' || (night && C.paidHead(p, k))) after = true;
              else if (x.kind === 'off' || x.kind === 'publicOff') { var n = offName(x); if (n === OFF_JA['明']) after = true; else if (off !== '公休') off = n; }
              else other = true;
            });
          });
          if (!other && (off || after)) out[st.id + '|' + m.ym + '-' + dd] = off || (night ? '公休' : OFF_JA['明']);
        }
      });
    });
    return out;
  }

  /* 前提の時間（曜日ごとの決まった勤務）で入れている人の休みの日か（土日祝の人の「公休」・本人指示 2026-12-31）。表示だけ。
     versions: その人の前提の版（kintai_month_get の fixed）・holiday(date): 国の祝日か。
     版の選び方と、祝日・年末年始（12/31〜1/2）の休みは DB の private.kintai_sched_eff と同じ */
  function fixedOff(versions, date, holiday) {
    var v = null;
    (versions || []).forEach(function (f) { if (f && !f.voided_at && f.valid_from <= date && (!v || f.valid_from > v.valid_from)) v = f; });
    if (!v || !v.week) return false;
    var x = v.week[String(new Date(date + 'T00:00:00Z').getUTCDay())];
    if (!x || !x.start) return true;
    return !!(v.week.hol && v.week.hol.off === true) && (['12-31', '01-01', '01-02'].indexOf(date.slice(5)) >= 0 || !!holiday(date));
  }

  var WHY = {
    missing: 'シフトにある予定が勤怠に入っていません。「シフトを取り込み直す」を押しても残る時は、締めてある月分の日か、不具合です',
    gone: 'シフトの職員の一覧に居ないため反映していません。勤務する人なら、シフト作成で職員を登録し直してください。勤務しない人なら、このままで構いません',
    hidden: 'シフトで休職・非表示・退職の月の後になっているため反映していません。勤務する人なら、シフト作成の職員の設定を直してください'
  };

  var api = { leaks: leaks, offDays: offDays, fixedOff: fixedOff, WHY: WHY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.KintaiShiftCheck = api;
})(typeof window !== 'undefined' ? window : this);
