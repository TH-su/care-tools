/* kintai-preview-calc.js — 勤怠管理の「締めの前の下見」の純関数（本人指示 2027-01-01・数え方は仮置き）
 * ════════════════════════════════════════════════════════════════
 * ・勤怠の計算（kintai-calc.js の computeMonth の結果）と、月の読み口の打刻（取り消した分も入る）を読むだけ。数え方は変えない
 * ・日ごと・人ごとに、締めの前に直す5つを数える:
 *     in_only  出勤だけの打刻（退勤が無い）       out_only 退勤だけの打刻（出勤が無い）
 *     no_punch 予定があるのに打刻が無い日         no_sched 打刻があるのに予定が無い日
 *     void     取り消した後に押し直していない打刻  offline  通信が切れた間の打刻（送信待ちから届いた分）
 *   「確認済み」「欠勤」の印を付けた勤務は数えない（残りの数＝まだ人が見ていない分）。先の日・終わっていない予定・勤務中の人は数えない
 * ・年末年始手当の確かめ（12/31・1/1〜1/3 に予定があって打刻が無い人）と、1回も自分で押していない人も、同じ材料から出す
 * ・DOM にも通信にも触れない。氏名は読まない・返さない（返すのは職員の ID と日付と種類だけ。名前は画面が付ける）
 * ・試験は check/unit/kintai_preview_calc_test.js。個人情報をこのファイルに書かない
 */
(function (root) {
  'use strict';

  var KINDS = ['in_only', 'out_only', 'no_punch', 'no_sched', 'void', 'offline'];
  var LABEL = {
    in_only: '出勤だけの打刻', out_only: '退勤だけの打刻', no_punch: '予定があるのに打刻が無い日',
    no_sched: '打刻があるのに予定が無い日', 'void': '取り消した後に押し直していない打刻', offline: '通信が切れた間の打刻'
  };
  var NEWYEAR = ['12-31', '01-01', '01-02', '01-03'];
  var VOID_WIN_MS = 3 * 3600000;   /* 取り消した打刻の前後3時間に、取り消していない出勤・退勤があれば「押し直した」（仮置き） */
  var JST = 9 * 3600000;

  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function jstDate(ms) { return new Date(ms + JST).toISOString().slice(0, 10); }
  function has(a, x) { return !!a && a.indexOf(x) >= 0; }

  /* その日が1日の休み（有休1日・1日の特別休暇・代休・振替）か */
  function dayOff(dd) {
    if (!dd) return false;
    if (dd.absent) return true;
    if (dd.leaveUse && +dd.leaveUse.days >= 1) return true;
    return (dd.absences || []).some(function (x) { return x && x.minutes == null; });
  }

  /* 下見の行を作る。
     month＝computeMonth の結果・punches＝月の読み口の打刻（取り消した分も）・o＝{ from, to, today, nowMs, days（日の行）, free(職員ID,日付), isFree(職員ID) }
     返す: { rows:[{ sid, date, kind }], total, byKind:{…}, byDay:{日付:数}, byStaff:{職員ID:数} }（日付→職員の並び→種類の順） */
  function scan(month, punches, o) {
    o = o || {};
    var from = isDate(o.from) ? o.from : '', to = isDate(o.to) ? o.to : '', today = isDate(o.today) ? o.today : '';
    var nowMs = typeof o.nowMs === 'number' && isFinite(o.nowMs) ? o.nowMs : 0;
    var free = typeof o.free === 'function' ? o.free : null, isFree = typeof o.isFree === 'function' ? o.isFree : function () { return false; };
    var seen = {}, rows = [], order = {}, wins = {}, people = (month && month.people) || [];
    var inRange = function (d) { return isDate(d) && (!from || d >= from) && (!to || d <= to) && (!today || d <= today); };
    var add = function (sid, date, kind) {
      var k = sid + '|' + date + '|' + kind;
      if (seen[k] || !inRange(date)) return;
      seen[k] = 1; rows.push({ sid: sid, date: date, kind: kind });
    };
    var done = {};   /* '職員ID|日付' → その日の勤務が全部「確認済み」か「欠勤」（取り消しの行を出さない） */
    /* 日の印（確認済み・欠勤）: 勤務の塊が無い日（打刻どおりに数える人の打刻の無い日）は計算の結果に印が残らないので、日の行（o.days）からも読む */
    ((o && o.days) || []).forEach(function (x) { if (x && (x.day_mark === 'checked' || x.day_mark === 'absent')) done[x.staff_id + '|' + x.work_date] = 1; });
    people.forEach(function (p, i) {
      if (!p) return;
      var st = p.staff || {}, sid = String(st.staff_id == null ? '' : st.staff_id), fr = isFree(sid);
      if (!sid || st.active === false) return;   /* 休止にした人は数えない（札の数え方と同じ） */
      order[sid] = i; wins[sid] = [];
      var byDate = {};
      (p.days || []).forEach(function (dd) {
        if (!dd || !isDate(dd.date)) return;
        byDate[dd.date] = dd;
        var bl = dd.blocks || [];
        if (bl.length && bl.every(function (b) { return b.checked || b.absent; })) done[sid + '|' + dd.date] = 1;
        if (dd.absent) done[sid + '|' + dd.date] = 1;
        var off1 = !!dd.leaveUse && +dd.leaveUse.days >= 1;   /* 1日の有休の日は「打刻が無い」に数えない */
        bl.forEach(function (b) {
          if (!b) return;
          /* 取り消した打刻を当てるための、勤務ごとの時間の幅（予定か打刻の早い方〜遅い方）と、済んだ勤務か（確認済み・欠勤・出勤と退勤がそろっている） */
          var ts = (b.punches || []).map(function (x) { return Date.parse(x && x.at); }).filter(isFinite);
          if (typeof b.schedStart === 'number') ts.push(b.schedStart);
          if (typeof b.schedEnd === 'number') ts.push(b.schedEnd);
          if (ts.length) wins[sid].push({ s: Math.min.apply(null, ts), e: Math.max.apply(null, ts), date: dd.date,
            ok: !!(b.checked || b.absent) || ((b.punches || []).length >= 2 && !has(b.flags, 'missing_in') && !has(b.flags, 'missing_out')) });
          if (b.checked || b.absent) return;
          var n = (b.punches || []).length, fl = b.flags || [];
          if (has(fl, 'missing_out')) add(sid, dd.date, 'in_only');
          if (has(fl, 'missing_in')) add(sid, dd.date, 'out_only');
          if (b.sched && !n && !off1 && has(fl, 'no_punch')) add(sid, dd.date, 'no_punch');
          /* 予定を使わず打刻どおりに数える人は、予定が無いのが普通なので数えない（計算も「予定の無い勤務」の印を付けない） */
          if (!b.sched && n && !fr) add(sid, dd.date, 'no_sched');
          if (has(fl, 'offline') || (b.punches || []).some(function (x) { return x && x.source === 'offline'; })) add(sid, dd.date, 'offline');
        });
      });
      /* 打刻どおりに数える人の「予定があるのに打刻が無い日」: 計算は予定を捨てるので、表示だけの予定から数える */
      if (fr && free && from && to) {
        for (var d = from; d <= to && (!today || d <= today); d = jstDate(Date.parse(d + 'T12:00:00+09:00') + 86400000)) {
          var dd = byDate[d], fs = free(sid, d) || [];
          if (!fs.length || done[sid + '|' + d] || dayOff(dd) || (dd && dd.leaveUse) || (dd && (dd.absences || []).length)) continue;
          if (dd && (dd.blocks || []).some(function (b) { return b.checked || b.absent || (b.punches || []).length; })) continue;
          if (fs.some(function (x) { return typeof x.schedEnd === 'number' && x.schedEnd <= nowMs; })) add(sid, d, 'no_punch');
        }
      }
    });
    /* 取り消した後に押し直していない打刻（反証レビュー 2027-01-01）:
       ・取り消した打刻の前後3時間に、取り消していない出勤か退勤（種類は問わない＝押し間違えて正しい方を押し直した）があれば「押し直した」
       ・取り消した打刻がその人の勤務の幅（前後3時間）に当たる時は、その勤務の日に数える（夜勤の明けの取り消しは入りの日）。
         その勤務が確認済み・欠勤・出勤と退勤がそろっている時は出さない（事務所が離れた時刻で足し直した日）
       ・どの勤務にも当たらない時だけ、打刻の暦の日に数える */
    var live = {};
    (punches || []).forEach(function (x) {
      if (!x || x.voided_at || (x.kind !== 'in' && x.kind !== 'out')) return;
      var t = Date.parse(x.at);
      if (isFinite(t)) (live[x.staff_id] = live[x.staff_id] || []).push(t);
    });
    (punches || []).forEach(function (x) {
      if (!x || !x.voided_at || (x.kind !== 'in' && x.kind !== 'out')) return;
      var sid = String(x.staff_id), t = Date.parse(x.at);
      if (!isFinite(t) || !(sid in order)) return;
      if ((live[sid] || []).some(function (u) { return Math.abs(u - t) <= VOID_WIN_MS; })) return;
      var w = (wins[sid] || []).filter(function (q) { return t >= q.s - VOID_WIN_MS && t <= q.e + VOID_WIN_MS; })[0] || null;
      var d = w ? w.date : jstDate(t);
      if ((w && w.ok) || done[sid + '|' + d]) return;
      add(sid, d, 'void');
    });
    rows.sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : (order[a.sid] - order[b.sid]) || (KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
    });
    var byKind = {}, byDay = {}, byStaff = {};
    KINDS.forEach(function (k) { byKind[k] = 0; });
    rows.forEach(function (r) { byKind[r.kind]++; byDay[r.date] = (byDay[r.date] || 0) + 1; byStaff[r.sid] = (byStaff[r.sid] || 0) + 1; });
    return { rows: rows, total: rows.length, byKind: byKind, byDay: byDay, byStaff: byStaff };
  }

  /* 年末年始手当の確かめ: 下見の行のうち、12/31・1/1〜1/3 の「予定があるのに打刻が無い日」で、今日より前の日。
     返す: { rows:[{ sid, date }], count（人数） } */
  function newYear(rows, today) {
    var out = [], ids = {};
    (rows || []).forEach(function (r) {
      if (!r || r.kind !== 'no_punch' || !isDate(r.date) || NEWYEAR.indexOf(r.date.slice(5)) < 0) return;
      if (isDate(today) && !(r.date < today)) return;
      out.push({ sid: r.sid, date: r.date }); ids[r.sid] = 1;
    });
    return { rows: out, count: Object.keys(ids).length };
  }
  /* 期間に年末年始の4日のどれかが入るか（入る月分だけ、画面に確かめの箱を出す） */
  function hasNewYear(from, to) {
    if (!isDate(from) || !isDate(to)) return false;
    for (var d = from; d <= to; d = jstDate(Date.parse(d + 'T12:00:00+09:00') + 86400000)) if (NEWYEAR.indexOf(d.slice(5)) >= 0) return true;
    return false;
  }
  /* 夜勤をどちらの日に数えるかの1行（決まりは kintai-allow.js＝勤務の日・夜勤は入りの日。代表者の決定 2026-12-25） */
  var NIGHT_LINE = '12/31 に入って 1/1 に明ける夜勤は、12/31 の1日分として数えます（夜勤は入りの日で数える決まりです。1/1 の分にはなりません）。';

  /* 1回も自分で押していない人: 打刻の画面に名前が出る人（休止でない・画面に出す）のうち、読み込んだ打刻の中に、
     取り消していない・事務所が足したのでない打刻が1つも無い人。skip(職員) が true の人（後から入職など）は出さない。
     返す: [職員ID]（staff の並びのまま） */
  function neverPunched(staff, punches, skip) {
    var own = {};
    (punches || []).forEach(function (x) { if (x && !x.voided_at && x.source !== 'office') own[String(x.staff_id)] = 1; });
    return (staff || []).filter(function (s) {
      return s && s.active !== false && s.clock_visible !== false && !own[String(s.staff_id)] && !(typeof skip === 'function' && skip(s));
    }).map(function (s) { return String(s.staff_id); });
  }

  /* データベースへ控える数（種類ごとの数だけ） */
  function kindsOf(res) {
    var o = {};
    KINDS.forEach(function (k) { var n = res && res.byKind ? res.byKind[k] : 0; if (n > 0) o[k === 'void' ? 'voided' : k] = n; });
    return o;
  }

  var api = { KINDS: KINDS, LABEL: LABEL, NEWYEAR: NEWYEAR, VOID_WIN_MS: VOID_WIN_MS, NIGHT_LINE: NIGHT_LINE,
    scan: scan, newYear: newYear, hasNewYear: hasNewYear, neverPunched: neverPunched, kindsOf: kindsOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KintaiPreview = api;
})(typeof window !== 'undefined' ? window : globalThis);
