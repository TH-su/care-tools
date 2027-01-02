/* kintai-fix-calc.js — 勤怠管理の「要確認の案」と「直しの件数」の純関数（本人指示 2027-01-02・文と線引きは仮置き）
 * ════════════════════════════════════════════════════════════════
 * ・propose: 要確認の勤務1つに、決まりから決まる案を1つだけ作る。作るだけで、保存はしない（人が1件ずつ押した時だけ、画面が今ある保存の口で保存する）
 *     1. 本人の申請（承認待ち）がその日にある時 … 申請を承認する（残業・早出の時刻／打刻の直し）
 *     2. 申請も指示も無い早出・残業 … 認めない（予定の時刻まで数える）。120分以上は案を出さない（打刻漏れ・急な対応のことがあるため）
 *     3. 出勤か退勤の片方だけの打刻 … 予定の時刻で足りない方を足す（打刻はそのまま・足した印が残る）
 *   決まりから決まらない物（予定があって打刻が無い・打刻があって予定が無い・控えの打刻・印が重なる日）には案を出さない
 *   指示のあった残業・早出は、先に「この時刻まで／から認める」を日の行に入れておけば要確認に出ない（案も要らない）
 * ・stats: 直しの履歴（kintai_edits_get）を、月分の日付で種類ごとに数える。案のとおりの1押しと申請の承認は「直し」と分けて数える
 * ・closing: 締めと解除の記録から、締め日から締めまでの日数を数える
 * ・DOM にも通信にも触れない。氏名は読まない・返さない。勤怠の数え方（kintai-calc.js）は変えない
 * ・試験は check/unit/kintai_fix_calc_test.js。個人情報をこのファイルに書かない
 */
(function (root) {
  'use strict';
  var MIN = 60000, DAY = 86400000, JST = 9 * 3600000;
  var LONG_MIN = 120;            /* この分以上の早出・残業には案を出さない（仮置き） */
  var PLAN = '案のとおり', UNDO = '案で決めた分を元に戻した', NG_WHY = '指示・申請が無い';
  var PAIR_MS = 12 * 3600000;    /* 取り消しと足しを「時刻の直し」の組にする、打刻の時刻の差の上限 */

  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function msOf(v) { if (v == null || v === '') return null; var n = typeof v === 'number' ? v : Date.parse(v); return isFinite(n) ? n : null; }
  function jstDate(ms) { return new Date(ms + JST).toISOString().slice(0, 10); }
  function iso(ms) { return new Date(ms + JST).toISOString().slice(0, 16) + ':00+09:00'; }
  function has(a, x) { return Array.isArray(a) && a.indexOf(x) >= 0; }
  function edge(b, kind) {
    var r = null;
    (b.punches || []).forEach(function (p) { if (p.kind === kind && (r == null || (kind === 'in' ? p.at < r : p.at > r))) r = p.at; });
    return r;
  }

  /* b＝要確認の塊（computeMonth の blocks の1つ）・dn＝その日の行（無ければ null）・reqs＝その人・その日の承認待ちの申請・review＝要確認にする印の表（KintaiCalc.REVIEW）
     返す: null か { type:'req', id, rev, req } か { type:'day', early, ot, patch, undo } か { type:'punch', kind, at } */
  function propose(b, dn, reqs, review) {
    if (!b || !b.sched || b.checked || b.absent) return null;
    var fl = (b.flags || []).filter(function (f) { return review[f]; });
    if (!fl.length) return null;
    var e = has(fl, 'early'), o = has(fl, 'overtime'), onlyOt = fl.every(function (f) { return f === 'early' || f === 'overtime'; });
    var mIn = fl.length === 1 && fl[0] === 'missing_in', mOut = fl.length === 1 && fl[0] === 'missing_out', i, r, bd;
    if (!onlyOt && !mIn && !mOut) return null;
    var pend = (reqs || []).filter(function (x) { return x && x.status === 'pending' && x.body && typeof x.body === 'object'; });
    for (i = 0; i < pend.length; i++) {
      r = pend[i]; bd = r.body;
      if (r.kind === 'overtime' && ((e && msOf(bd.early_from) != null) || (o && msOf(bd.ot_until) != null))) return { type: 'req', id: String(r.id), rev: +r.rev, req: r };
      if (r.kind === 'punch' && ((mIn && bd.kind === 'in') || (mOut && bd.kind === 'out')) && msOf(bd.at) != null) return { type: 'req', id: String(r.id), rev: +r.rev, req: r };
    }
    if (onlyOt) {
      if (dn && (dn.hol_out === true || dn.ot_sep === true)) return null;   /* 事務所が別の印を付けた日は、窓で決める */
      /* 指示の時刻がもう入っている（全部認めた・この時刻まで／から認めた）のに要確認に出た分は「指示が無い」と言えないので、窓で決める */
      if (dn && ((o && (dn.overtime_ok === true || dn.ot_until)) || (e && (dn.early_ok === true || dn.early_from)))) return null;
      /* その日に残業・早出の申請が残っている時は「指示・申請が無い」と言えないので、窓で決める */
      if (pend.some(function (x) { return x.kind === 'overtime'; })) return null;
      var em = e ? Math.round((b.schedStart - edge(b, 'in')) / MIN) : 0, om = o ? Math.round((edge(b, 'out') - b.schedEnd) / MIN) : 0;
      if (!(em < LONG_MIN) || !(om < LONG_MIN)) return null;
      var patch = {}, undo = {};
      if (e) { patch.early_ng = NG_WHY; undo.early_ng = null; }
      if (o) { patch.ot_ng = NG_WHY; undo.ot_ng = null; }
      return { type: 'day', early: e ? em : 0, ot: o ? om : 0, patch: patch, undo: undo };
    }
    if (pend.some(function (x) { return x.kind === 'punch'; })) return null;
    /* 片方だけ: もう片方の打刻が予定の中にある時だけ（予定の外の打刻は、別の勤務か押し間違いのことがある） */
    var ps = b.punches || [];
    if (ps.length !== 1) return null;
    if (mOut && ps[0].kind === 'in' && ps[0].at < b.schedEnd) return { type: 'punch', kind: 'out', at: iso(b.schedEnd) };
    if (mIn && ps[0].kind === 'out' && ps[0].at > b.schedStart) return { type: 'punch', kind: 'in', at: iso(b.schedStart) };
    return null;
  }

  /* 指示のあった残業・早出を先に入れる: 予定の塊（その日の最初と最後）と入れた時刻から、日の行へ送る中身を作る。
     返す: { patch } か { err: 'nosched'|'none'|'early'|'ot'|'all_e'|'all_o' } */
  function instruct(first, last, dn, earlyHm, otHm) {
    var at = function (base, hm) { return msOf(jstDate(base) + 'T' + hm + ':00+09:00'); }, d = dn || {}, patch = {}, v;
    if (!first || !last || first.schedStart == null || last.schedEnd == null) return { err: 'nosched' };
    if (!earlyHm && !otHm) return { err: 'none' };
    if (earlyHm) {
      if (d.early_ok) return { err: 'all_e' };
      v = at(first.schedStart, earlyHm);
      if (v >= first.schedStart) v -= DAY;
      if (first.schedStart - v > DAY / 2) return { err: 'early' };
      patch.early_from = iso(v); if (d.early_ng) patch.early_ng = null;
    }
    if (otHm) {
      if (d.overtime_ok) return { err: 'all_o' };
      v = at(last.schedEnd, otHm);
      if (v <= last.schedEnd) v += DAY;
      if (v - last.schedEnd > DAY / 2) return { err: 'ot' };
      patch.ot_until = iso(v); if (d.ot_ng) patch.ot_ng = null;
    }
    return { patch: patch };
  }

  var KINDS = ['ot', 'early', 'sched', 'mark', 'leave', 'add', 'fix', 'brk', 'void', 'other'];
  var LABEL = { ot: '残業の判断', early: '早出の判断', sched: '予定の直し', mark: '日の印（確認済み・欠勤など）', leave: '有休・休暇・補助項目', add: '打刻の後入れ', fix: '時刻の直し', brk: '休憩の直し', 'void': '打刻の取り消し', other: 'メモなど' };
  var ACT = { sched_set: 'sched', sched_off: 'sched', sched_clear: 'sched', fixed_put: 'sched', fixed_void: 'sched', absence_add: 'leave', absence_void: 'leave', leave_use_add: 'leave', leave_use_void: 'leave',
    extra_put: 'leave', extra_void: 'leave', punch_add: 'add', punch_void: 'void', punch_void_self: 'void' };
  function diff(a, b, ks) { return ks.some(function (k) { var x = a[k], y = b[k]; if (x == null || x === false) x = null; if (y == null || y === false) y = null; return x !== y; }); }
  /* 日の行の直し1件の種類。1件に2つ以上の直しがある時は、上にある物に数える */
  function dayKind(e) {
    var b = e.before || {}, a = e.after || {};
    if (diff(b, a, ['overtime_ok', 'ot_until', 'ot_ng', 'ot_sep'])) return 'ot';
    if (diff(b, a, ['early_ok', 'early_from', 'early_ng'])) return 'early';
    if (diff(b, a, ['break_min'])) return 'brk';
    if (diff(b, a, ['day_mark', 'hol_out'])) return 'mark';
    return 'other';
  }
  function zero() { var o = {}; KINDS.forEach(function (k) { o[k] = 0; }); return o; }
  /* edits＝直しの履歴の行・from/to＝月分の期間。勤怠の日付が期間に入る直しだけを数える（名簿・設定・取り込みは数えない）
     返す: { hand:{種類:件数}, plan:{種類:件数}, handTotal, planTotal } */
  function stats(edits, from, to) {
    var hand = zero(), plan = zero(), ht = 0, pt = 0, rows = [];
    (edits || []).forEach(function (e) {
      if (!e || !isDate(e.work_date) || e.work_date < from || e.work_date > to) return;
      var k = e.action === 'day_put' ? dayKind(e) : Object.prototype.hasOwnProperty.call(ACT, e.action) ? ACT[e.action] : null, rs = String(e.reason || '');
      if (!k || rs === UNDO) return;
      rows.push({ e: e, k: k, plan: rs.indexOf(PLAN) === 0 || rs.indexOf('申請から') === 0 });
    });
    /* 同じ人・同じ日・同じ種類の打刻の取り消しと足しは「時刻の直し」（2件のまま数える） */
    rows.forEach(function (v) {
      if (v.k !== 'void' || v.e.action !== 'punch_void') return;
      var vp = v.e.before || v.e.after || {}, best = null, bd = PAIR_MS;
      rows.forEach(function (a) {
        if (a.k !== 'add' || a.e.staff_id !== v.e.staff_id || a.e.work_date !== v.e.work_date) return;
        var ap = a.e.after || {}, g = Math.abs(msOf(ap.at) - msOf(vp.at));
        if (ap.kind === vp.kind && g <= bd) { best = a; bd = g; }
      });
      if (best) { v.k = 'fix'; best.k = 'fix'; }
    });
    rows.forEach(function (r) { if (r.plan) { plan[r.k]++; pt++; } else { hand[r.k]++; ht++; } });
    return { hand: hand, plan: plan, handTotal: ht, planTotal: pt };
  }

  /* 締めと解除の記録（data.month.history）・期間の末日・今日 → { first, last, unlocks, locked, wait }
     first＝締め日から最初の締めまでの日数・last＝最後の締めまで・wait＝まだ締めていない時の、締め日からの日数（締め日の前は null） */
  function closing(hist, to, today) {
    var l = [], un = 0, lk = false, days = function (d) { return Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(to + 'T00:00:00Z')) / DAY); };
    (hist || []).forEach(function (h) {
      var t = h && msOf(h.at);
      if (t == null) return;
      if (h.action === 'lock') { l.push(days(jstDate(t))); lk = true; } else if (h.action === 'unlock') { un++; lk = false; }
    });
    var w = isDate(today) ? days(today) : 0;
    return { first: l.length ? l[0] : null, last: l.length ? l[l.length - 1] : null, unlocks: un, locked: lk, wait: !lk && w > 0 ? w : null };
  }

  var api = { propose: propose, instruct: instruct, stats: stats, closing: closing, KINDS: KINDS, LABEL: LABEL, PLAN: PLAN, UNDO: UNDO, NG_WHY: NG_WHY, LONG_MIN: LONG_MIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.KintaiFix = api;
})(typeof window !== 'undefined' ? window : this);
