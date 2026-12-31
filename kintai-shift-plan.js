/* kintai-shift-plan.js — シフト作成の予定（確定版 sched:<月>:plan）から、勤怠の職員の行と月ごとの予定の行を作る純関数
 * （2026-12-04 新設・凍結仕様 ~/Claude/Work/勤怠管理アプリ/ROOT-v8-shift-sync.md）
 * ════════════════════════════════════════════════════════════════
 * ・勤怠の管理画面の取り込み（kintai.js の importShift の計算の部分と staffRows）を写したもの。
 *   サーバーの受け口（care-backend の kintai-shift-sync）が同じ結果を作るために使う（写しは care-backend の vendor/）。
 *   画面は今までどおり kintai.js が自分で取り込む（このファイルを読まない）
 * ・DOM・通信・console・時計（Date.now）を持たない。「今月」は引数 todayYm で受ける（受け口は UTC で動くため）
 * ・数え方は kintai-calc.js（buildSchedule・staffVisible・nextYm）を呼ぶだけで、ここに持たない
 * ・試験は check/unit/kintai_shift_plan_test.js（kintai.js の本文の staffRows・importShift と同じ材料で比べる）
 * ・氏名・番号などの個人情報をこのファイルに書かない
 */
(function (root) {
  'use strict';
  var C = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./kintai-calc.js') : root.KintaiCalc;

  /* kintai.js の staffRows の写し（中身は同じ・今月と勤怠の名簿を引数で受ける）。
     active（休止か）は「今月（日本時間）の表示の状態」で決め、activeOk が偽の時は送らない（DB の今の値のまま）。
     取り込む月で表示外の人は、勤怠の名簿にいて今月の状態と違う時だけ送る（名簿に無い人は送らない） */
  function staffRowsOf(shiftStaff, built, activeOk, cur, knownStaff) {
    var byId = {}, vis = {}, known = {}, out = [];
    (shiftStaff || []).forEach(function (st) { if (st && typeof st.id === 'string') byId[st.id] = st; });
    (knownStaff || []).forEach(function (s) { known[s.staff_id] = s; });
    built.staff.forEach(function (r) {
      vis[r.staff_id] = 1;
      var row = {}, k;
      for (k in r) if (k !== 'active') row[k] = r[k];
      if (activeOk) row.active = C.staffVisible(byId[r.staff_id], cur);
      out.push(row);
    });
    if (!activeOk) return out;
    (shiftStaff || []).forEach(function (st) {
      var kn = st && known[st.id];
      if (!kn || vis[st.id]) return;
      var act = C.staffVisible(st, cur);
      if ((kn.active !== false) === act) return;
      out.push({ staff_id: st.id, name: String(kn.name || st.name || st.id).slice(0, 60), active: act });
    });
    return out;
  }

  /* opts: {
   *   entries:    シフトの鍵の読み出し（shift_pull の entries と同じ形 { 鍵: { data } }）
   *   knownStaff: 勤怠の職員 [{ staff_id, name, active }]
   *   todayYm:    今月（日本時間・'YYYY-MM'）
   *   months:     取り込むカレンダー月 ['YYYY-MM', …]（画面は期間にかかる1〜2か月・受け口は前の月以降の予定のある月）
   * }
   * 返す: { staffRows, months:[{ ym, rows }], warnings, confirmed, missing }
   *   ・予定のある月が1つも無い時は、職員も月も返さない（画面の「この月のシフトがまだありません」と同じ＝職員の同期もしない）
   *   ・confirmed は取り込んだ月の予定が全部確定（meta.confirmedAt か、シフト作成の月のロック meta.locked）か。未確定でも取り込む（画面と同じ・知らせるだけ）
   *   ・missing は months のうち予定の無い月 */
  function planImport(opts) {
    var o = opts || {}, E = o.entries || {}, cms = Array.isArray(o.months) ? o.months : [], cur = o.todayYm;
    if (!C.isYm(cur)) throw new Error('今月の形が違います');
    var ent = function (k) { return E[k] && E[k].data; };
    var have = cms.filter(function (cm) { return !!ent('sched:' + cm + ':plan'); });
    var miss = cms.filter(function (cm) { return have.indexOf(cm) < 0; });
    if (!have.length) return { staffRows: [], months: [], warnings: [], confirmed: false, missing: miss };
    var ss = ent('settings') || {}, months = [], warnings = [], confirmed = true, staffU = [], seen = {};
    have.forEach(function (cm) {
      var plan = ent('sched:' + cm + ':plan');
      var b = C.buildSchedule({ ym: cm, plan: plan, nextPlan: ent('sched:' + C.nextYm(cm) + ':plan') || {}, prevPlan: ent('sched:' + C.prevYm(cm) + ':plan') || undefined, staff: ent('staff') || [], symbols: ent('symbols') || [], settings: ss });
      months.push({ ym: cm, rows: b.rows });
      warnings = warnings.concat(b.warnings);
      if (!(plan.meta && (plan.meta.confirmedAt || plan.meta.locked))) confirmed = false;   /* シフト作成で月をロックした時も確定とみなす（本人指示 2026-12-10） */
      b.staff.forEach(function (x) { if (!seen[x.staff_id]) { seen[x.staff_id] = 1; staffU.push(x); } });
    });
    var sl = ent('staff'), cp = ent('sched:' + cur + ':plan');
    var activeOk = Array.isArray(sl) && sl.length > 0 && !!(cp && cp.cells && Object.keys(cp.cells).length);
    return { staffRows: staffRowsOf(sl, { staff: staffU }, activeOk, cur, o.knownStaff), months: months, warnings: warnings, confirmed: confirmed, missing: miss };
  }

  var api = { planImport: planImport, staffRowsOf: staffRowsOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.KintaiShiftPlan = api;
})(typeof window !== 'undefined' ? window : this);
