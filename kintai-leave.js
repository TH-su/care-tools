/* kintai-leave.js — 勤怠管理の有給（年次有給休暇）の純関数（2026-11-20 新設・凍結した仕様書 ~/Claude/Work/勤怠管理アプリ/ROOT-v4-master-leave.md の L1〜L9）
 * ════════════════════════════════════════════════════════════════
 * ・画面（kintai.js の「有給」のタブ）とは通信も DOM も持たない。試験は check/unit/kintai_leave_test.js
 * ・日付は全部 'YYYY-MM-DD' の文字で扱い、足し引きは Date.UTC だけで行う（端末の時刻帯で日がずれない）
 * ・付与（L1・L2）: 入職日の6か月後の同じ日（その月に無い日は月末）に10日、以後1年ごと 11・12・14・16・18・20日。
 *   付与日は毎回「入職日から 6＋12×n か月」で出す（月末に丸めた日を次の起点にしない）
 *   比例付与は「週の所定日数」(4日以下) と「週の所定時間」(30時間未満) がそろった時だけ（労基則24条の3の表）
 * ・出勤率8割の判定はしない（L3）。付与しない年は profile.skip_grants に付与日を入れる
 * ・期限は付与日から2年（2年後の前日まで。その日が無い時はその月の末日・民法143条2項・L4）。使う時は、その使用の日に使える付与のうち古いものから減らす（FIFO）
 * ・移行（L6）: profile.opening_date より前の自動の付与は数えない（今の残りは手で入れた付与 kind='opening' で持つ）
 * ・使用（L5）: シフトの有休の日と手で入れた使用を合わせる。同じ人・同じ日に両方ある時は手入力を正にし、二重に数えない
 * ・時間単位の有休（v5 段4・2026-11-20）: 休暇の種類の行（kintai_absences の kind 'hourly_paid'）を、1日＝所定の時間（分）で日数に直して残りから引く（src 'hourly'）。
 *   時間単位の使用がある時だけ、残りの数えを半日きざみでなく細かい端数で数える（無い時は今の道を1字も変えない）。年5日の取得義務には数えない（労基則24条の6・時間単位は除く）。
 *   年の上限（5日分）は付与日（基準日）からの1年ごとに数える（hourlyYear・画面が足す前に確かめる・仮置き）
 * ・残りの直し（統合 0257・2026-12-24 代表者の指示）: 付与の記録は書き換えず、「どの付与の残りを何日増やす・減らすか」を直した日から数える（直した日までの使用を引いた後に当てる）。
 *   当たる付与が無い直しは数えず adjMiss に、残りより多く減らす直しは残り 0 で止めて adjShort に出す。付与した日数・年5日の取得義務は変えない
 * ・氏名・日数などの業務データを端末に残さない（このファイルは計算だけ）。試験も架空の職員だけ
 */
(function (root) {
  'use strict';
  var DAY = 86400000;
  /* L1 通常の付与（6か月・1年6か月・…・6年6か月以降） */
  var NORMAL = [10, 11, 12, 14, 16, 18, 20];
  /* L2 比例付与（週の所定日数 4・3・2・1 日）。労基則24条の3の表 */
  var PROP = { 4: [7, 8, 9, 10, 12, 13, 15], 3: [5, 6, 6, 8, 9, 10, 11], 2: [3, 4, 4, 5, 6, 6, 7], 1: [1, 2, 2, 2, 3, 3, 3] };
  var MAX_GRANTS = 80;   /* 自動の付与を数える回数の上限（入職日が壊れていても回り続けない） */

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
    return m >= 1 && m <= 12 && d >= 1 && d <= dim(y, m);
  }
  function dim(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function fmt(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function ms(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
  function addDays(s, n) { return fmt(ms(s) + n * DAY); }
  /* n か月後の同じ日（その月に無い日は月末） */
  function addMonths(s, n) {
    var y = +s.slice(0, 4), m = +s.slice(5, 7) - 1 + n, d = +s.slice(8, 10);
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12 + 1;
    return y + '-' + pad(m) + '-' + pad(Math.min(d, dim(y, m)));
  }
  function diffDays(a, b) { return Math.round((ms(b) - ms(a)) / DAY); }
  /* 期限（使える最後の日）＝付与日の2年後の前日 */
  /* n か月の期間の終わり（民法143条: 応当日の前日。応当日が無い月はその月の末日＝2/29 の付与の2年後は 2/28 で満了） */
  function periodEnd(start, months) {
    var y = +start.slice(0, 4), m = +start.slice(5, 7) - 1 + months, d = +start.slice(8, 10);
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12 + 1;
    if (d > dim(y, m)) return y + '-' + pad(m) + '-' + pad(dim(y, m));
    return addDays(y + '-' + pad(m) + '-' + pad(d), -1);
  }
  /* 期限（使える最後の日）＝付与日から2年の終わり */
  function expiresOf(grantDate) { return periodEnd(grantDate, 24); }
  function num(v) { return v == null || v === '' ? null : (isFinite(+v) ? +v : null); }
  function half(v) { return Math.round(v * 2) / 2; }
  /* 残りの数え（日数の小数の誤差だけを落とす）。2026-12-24 から残りはいつもこちらで数える（半日きざみに丸めると、8.4日のような移行の残りが 8.5日に化けるため。半日きざみの値だけの人の数字は同じ） */
  function fine(v) { return Math.round(v * 1e6) / 1e6; }

  /* 入職日: 有給の設定の上書き（profile.hire_date）があればそちら、無ければ職員マスタの入職日 */
  function hireOf(masterHire, profile) {
    if (profile && isDate(profile.hire_date)) return profile.hire_date;
    return isDate(masterHire) ? masterHire : null;
  }
  /* 比例付与の表の行（週の所定日数・時間がそろい、4日以下・30時間未満の時だけ）。null は通常の付与 */
  function propRow(profile) {
    var wd = num(profile && profile.weekly_days), wh = num(profile && profile.weekly_hours);
    if (wd == null || wh == null) return null;
    if (!(wd > 0 && wd <= 4 && wh < 30)) return null;
    /* 週4.5日などの端は通常の付与（4日を超える）。週1日未満（0.5日）は表の1日の行で数える（多く付ける側・仮置き） */
    return PROP[Math.min(4, Math.max(1, Math.ceil(wd)))];
  }
  /* 自動の付与の一覧（untilDate までの付与日）。status: 'ok' 数える／'skip' 付与しない日に選んだ／'opening' 移行日より前で数えない */
  function autoGrants(hireDate, profile, untilDate) {
    var p = profile || {}, hire = hireOf(hireDate, p), out = [];
    if (!hire || !isDate(untilDate)) return out;
    var row = propRow(p) || NORMAL, skip = {}, open = isDate(p.opening_date) ? p.opening_date : null;
    (Array.isArray(p.skip_grants) ? p.skip_grants : []).forEach(function (d) { if (isDate(d)) skip[d] = 1; });
    for (var n = 0; n < MAX_GRANTS; n++) {
      var gd = addMonths(hire, 6 + 12 * n);
      if (gd > untilDate) break;
      var st = open && gd < open ? 'opening' : (skip[gd] ? 'skip' : 'ok');
      out.push({ grant_date: gd, days: row[Math.min(n, row.length - 1)], kind: 'auto', expires: expiresOf(gd), n: n, status: st, proportional: row !== NORMAL });
    }
    return out;
  }
  /* 次の自動の付与（asOf より後の最初の付与日）。無ければ null */
  function nextGrant(hireDate, profile, asOf) {
    if (!isDate(asOf)) return null;
    var list = autoGrants(hireDate, profile, addMonths(asOf, 13));
    for (var i = 0; i < list.length; i++) if (list[i].grant_date > asOf) return list[i];
    return null;
  }
  var KIND_ORDER = { opening: 0, manual: 1, auto: 2 };
  /* 数える付与（自動の 'ok' と、取り消していない手入力の付与）を付与日の順に並べる */
  function lotsOf(auto, dbGrants, untilDate) {
    var out = [];
    (auto || []).forEach(function (g) { if (g && g.status === 'ok') out.push({ grant_date: g.grant_date, days: g.days, kind: 'auto', expires: g.expires, id: null }); });
    (dbGrants || []).forEach(function (g) {
      if (!g || g.voided_at || !isDate(g.grant_date)) return;
      var d = num(g.days); if (d == null || d <= 0) return;
      if (isDate(untilDate) && g.grant_date > untilDate) return;
      out.push({ grant_date: g.grant_date, days: d, kind: g.kind === 'opening' ? 'opening' : 'manual', expires: expiresOf(g.grant_date), id: g.id || null, note: g.note || '' });
    });
    out.sort(function (a, b) { return a.grant_date < b.grant_date ? -1 : a.grant_date > b.grant_date ? 1 : (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]); });
    return out;
  }
  function cleanUses(uses) {
    var out = [];
    (uses || []).forEach(function (u) {
      if (!u || u.voided_at || !isDate(u.use_date)) return;
      var d = num(u.days); if (d == null || d <= 0) return;
      var o = { use_date: u.use_date, days: d, src: u.src || 'manual', id: u.id || null };
      if (o.src === 'hourly') o.minutes = num(u.minutes);
      out.push(o);
    });
    out.sort(function (a, b) { return a.use_date < b.use_date ? -1 : a.use_date > b.use_date ? 1 : 0; });
    return out;
  }
  /* 残り（L4）: asOf までの使用を、使用の日に使える付与（付与日〜期限）の古い方から減らす。
     返す: { remain 今使える残り, lots[{…, used, remain, state:'valid'|'expired'|'future'}], soon 期限のいちばん近い残り {days, expires} か null,
             used asOf までに使った日数, planned asOf より後の使用, over 使える付与が無かった使用の日数,
             adjMiss 当たる付与が無くて数えていない直しの id, adjShort 残りが足りず引けなかった直しの日数 }
     opts.adjusts: 残りの直し（0257）。lots の adj に、その付与へ当てた増減の合計が入る（remain ＝ days ＋ adj − used） */
  function lotKey(kind, date, id) { return kind + '|' + date + '|' + (id || ''); }
  function cleanAdjusts(adjusts) {
    return (Array.isArray(adjusts) ? adjusts : []).filter(function (a) { return a && !a.voided_at && isDate(a.grant_date) && isDate(a.adj_date) && num(a.days); })
      .slice().sort(function (a, b) { return a.adj_date < b.adj_date ? -1 : a.adj_date > b.adj_date ? 1 : (String(a.created_at || '') < String(b.created_at || '') ? -1 : 1); });
  }
  /* 直した時に数えていた使用（{ 日付: 日数 }）。直しの行に控え、後から記録された使用（ここに無い分）は、日付が前でも直しの後に引く */
  function baseUses(uses, from, to) {
    var o = {};
    cleanUses(uses).forEach(function (u) { if (u.use_date >= from && u.use_date <= to) o[u.use_date] = fine((o[u.use_date] || 0) + u.days); });
    return o;
  }
  function balance(grants, uses, asOf, opts) {
    var open = opts && isDate(opts.openingDate) ? opts.openingDate : null;
    var lots = (grants || []).filter(function (g) { return g && !g.voided_at && (g.status == null || g.status === 'ok') && isDate(g.grant_date) && num(g.days) > 0; })
      .map(function (g) { return { grant_date: g.grant_date, days: +g.days, kind: g.kind || 'manual', expires: g.expires || expiresOf(g.grant_date), id: g.id || null, note: g.note || '', used: 0, adj: 0, log: [] }; });
    lots.sort(function (a, b) { return a.grant_date < b.grant_date ? -1 : a.grant_date > b.grant_date ? 1 : (a.expires < b.expires ? -1 : a.expires > b.expires ? 1 : (KIND_ORDER[a.kind] || 0) - (KIND_ORDER[b.kind] || 0)); });
    var used = 0, planned = 0, over = 0, queue = [], done = {}, late0 = false, TINY = 5e-4;   /* TINY: 1分より小さい端数（時間を日数に直した時の丸めの積み重ね）は 0 とみなす */
    var R = fine, adjs = cleanAdjusts(opts && opts.adjusts), adjMiss = [], adjShort = 0;
    cleanUses(uses).forEach(function (u) {
      /* L6: 移行の残り（opening）は移行日の時点の残りなので、移行日より前の使用はもう引いてある＝数えない（二重に減らさない） */
      if (open && u.use_date < open) return;
      if (u.use_date > asOf) { planned += u.days; return; }
      used += u.days; queue.push({ date: u.use_date, days: u.days });
    });
    var takeUse = function (date, days) {
      var need = days;
      for (var i = 0; i < lots.length && need > 0; i++) {
        var l = lots[i];
        if (l.grant_date > date || date > l.expires) continue;
        var have = R(l.days + l.adj - l.used), take = Math.min(need, have);
        if (!(take > 0)) continue;
        if (have - take < TINY) take = have;
        l.used = R(l.used + take); l.log.push({ date: date, days: take }); need = R(need - take);
        if (need < TINY) need = 0;
      }
      /* 直しの後に、前の日付の使用が後から記録されて引ききれない時だけ、後の日付の使用を新しい付与へ回して空ける（直しが無い人の数え方は変えない） */
      if (need > 0 && late0) lots.forEach(function (l) {
        if (l.grant_date > date || date > l.expires) return;
        l.log.forEach(function (g) {
          lots.forEach(function (m) {
            if (m === l || !(need > 0) || m.grant_date > g.date || g.date > m.expires) return;
            var mv = Math.min(need, g.days, R(m.days + m.adj - m.used));
            if (!(mv >= TINY)) return;
            m.used = R(m.used + mv); m.log.push({ date: g.date, days: mv }); g.days = R(g.days - mv);
            l.log.push({ date: date, days: mv }); need = R(need - mv); if (need < TINY) need = 0;
          });
        });
      });
      if (need > 0) over = R(over + need);
    };
    /* limit の日までの使用を引く。known（直した時に数えていた使用）がある時は、そこに無い分を後に回す（from＝直した付与の日より前の使用は回さない） */
    var runUses = function (limit, known, from) {
      var rest = [];
      queue.forEach(function (u) {
        if (u.date > limit) { rest.push(u); return; }
        var now = known && u.date >= from ? Math.min(u.days, Math.max(0, R((num(known[u.date]) || 0) - (done[u.date] || 0)))) : u.days, late = R(u.days - now);
        if (late < TINY) { now = u.days; late = 0; }
        if (now > 0) { takeUse(u.date, now); done[u.date] = R((done[u.date] || 0) + now); }
        if (late > 0) rest.push({ date: u.date, days: late });
      });
      queue = rest;
    };
    /* 直しは「直した日までの、その時に数えていた使用を引いた後」に当てる（古い付与を増やしても、前の使用が付け替わらない） */
    adjs.forEach(function (a) {
      if (a.adj_date > asOf) return;
      var key = lotKey(a.grant_kind, a.grant_date, a.grant_id), hit = null;
      for (var j = 0; j < lots.length && !hit; j++) if (lotKey(lots[j].kind, lots[j].grant_date, lots[j].id) === key) hit = lots[j];
      if (!hit) { adjMiss.push(a.id || null); return; }
      runUses(a.adj_date, a.base_uses && typeof a.base_uses === 'object' ? a.base_uses : null, a.grant_date);
      late0 = true; hit.adj = R(hit.adj + num(a.days));
      var lack = R(hit.used - hit.days - hit.adj);
      if (lack > 0) { hit.adj = R(hit.adj + lack); if (lack >= TINY) adjShort = R(adjShort + lack); }
    });
    runUses(asOf, null, null);
    var remain = 0, soon = null;
    lots.forEach(function (l) {
      l.remain = R(l.days + l.adj - l.used);
      delete l.log;
      l.state = l.grant_date > asOf ? 'future' : (asOf > l.expires ? 'expired' : 'valid');
      if (l.state !== 'valid') return;
      remain = R(remain + l.remain);
      if (l.remain > 0 && (!soon || l.expires < soon.expires)) soon = { days: l.remain, expires: l.expires };
      else if (l.remain > 0 && soon && l.expires === soon.expires) soon.days = R(soon.days + l.remain);
    });
    return { asOf: asOf, remain: remain, lots: lots, soon: soon, used: R(used), planned: R(planned), over: over, adjMiss: adjMiss, adjShort: adjShort };
  }
  /* 年5日の取得義務（L7）: 10日以上を付与した日（移行の残りは除く）のうち asOf までで最も新しい日から1年の間の使用。
     state: 'ok' 5日に届いた／'red' 届かず期限まで60日以内（または期間が終わった）／'yellow' 届いていない／'none' 対象の付与が無い */
  function obligation5(grants, uses, asOf) {
    var cand = (grants || []).filter(function (g) { return g && !g.voided_at && (g.status == null || g.status === 'ok') && g.kind !== 'opening' && num(g.days) >= 10 && isDate(g.grant_date) && g.grant_date <= asOf; });
    if (!cand.length) return { state: 'none', used: 0, planned: 0, need: 5 };
    cand.sort(function (a, b) { return a.grant_date < b.grant_date ? -1 : a.grant_date > b.grant_date ? 1 : 0; });
    var gd = cand[cand.length - 1].grant_date, end = periodEnd(gd, 12);
    var used = 0, planned = 0;
    cleanUses(uses).forEach(function (u) {
      if (u.src === 'hourly') return;   /* v5 段4: 時間単位の有休は年5日に数えない */
      if (u.use_date < gd || u.use_date > end) return;
      if (u.use_date <= asOf) used += u.days; else planned += u.days;
    });
    used = half(used); planned = half(planned);
    var left = diffDays(asOf, end), ended = asOf > end;
    var state = used >= 5 ? 'ok' : (ended || left <= 60 ? 'red' : 'yellow');
    return { state: state, grant_date: gd, end: end, used: used, planned: planned, need: Math.max(0, half(5 - used)), daysLeft: left, ended: ended };
  }
  /* 使用の合成（L5）: 月の計算（KintaiCalc.computeMonth の結果・1つか配列）のシフトの有休の日と、手で入れた使用を合わせる。
     シフトの日＝期間の中で paidDays が 0 より大きく、手入力の印（leaveUse）の無い日（半日の判定は computeMonth と同じ 0.5/1）。
     同じ人・同じ日に手入力があれば手入力を正にし（alsoShift の印を付ける）、シフトの方は数えない。取り消した手入力は入れない。
     返す: [{ staff_id, use_date, days, src:'shift'|'manual', id, note, alsoShift }]（職員・日付の順） */
  function usesFromMonth(months, manualUses) {
    var list = Array.isArray(months) ? months : (months ? [months] : []), by = {}, k;
    list.forEach(function (m) {
      if (!m || !Array.isArray(m.people)) return;
      var from = m.period && m.period.from, to = m.period && m.period.to;
      m.people.forEach(function (p) {
        var sid = p && p.staff && p.staff.staff_id;
        if (!sid) return;
        (p.days || []).forEach(function (d) {
          if (!d || !(d.paidDays > 0) || d.leaveUse || !isDate(d.date)) return;
          if (from && (d.date < from || d.date > to)) return;
          by[sid + '|' + d.date] = { staff_id: sid, use_date: d.date, days: d.paidDays, src: 'shift', id: null, note: '' };
        });
      });
    });
    (manualUses || []).forEach(function (u) {
      if (!u || u.voided_at || !u.staff_id || !isDate(u.use_date)) return;
      var d = num(u.days); if (d !== 0.5 && d !== 1) return;
      k = u.staff_id + '|' + u.use_date;
      by[k] = { staff_id: u.staff_id, use_date: u.use_date, days: d, src: 'manual', id: u.id || null, note: u.note || '', alsoShift: !!(by[k] && (by[k].src === 'shift' || by[k].alsoShift)) };
    });
    var out = [];
    for (k in by) out.push(by[k]);
    out.sort(function (a, b) { return a.staff_id < b.staff_id ? -1 : a.staff_id > b.staff_id ? 1 : (a.use_date < b.use_date ? -1 : a.use_date > b.use_date ? 1 : 0); });
    return out;
  }
  /* 数える移行日: 設定の移行日。空で、取り消していない移行の残り（opening）の付与がある時は、その付与日のうち最も遅い日の翌日を移行日とみなす（仮置き）。
     移行の残りは前年分・今年分を本当の付与日で入れるので、最も早い日にすると今年分と同じ日の自動の付与を二重に数えるため。
     返す: { date, missing（設定が空で付与日からみなした） } */
  function openingOf(profile, grants) {
    if (profile && isDate(profile.opening_date)) return { date: profile.opening_date, missing: false };
    var ds = (grants || []).filter(function (g) { return g && !g.voided_at && g.kind === 'opening' && isDate(g.grant_date); }).map(function (g) { return g.grant_date; }).sort();
    return ds.length ? { date: addDays(ds[ds.length - 1], 1), missing: true } : { date: null, missing: false };
  }
  /* 使用を数え始める日: 移行日（数える移行日・openingOf）があればその日、無ければ入職日といちばん早い手入力の付与日の早い方。どちらも無ければ null。
     古い付与から順に減らすので、この日から今日までの使用が1日でも欠けると、後の使用が期限の切れた付与に付け替わって残りが増える（2026-12-24）。
     「期限の残る付与の1つ前」まででは足りない（その年の使用が、読んでいない前の年に使い切った付与に付け替わる） */
  function countFrom(masterHire, profile, grants) {
    var op = openingOf(profile, grants).date;
    if (op) return op;
    var ds = (grants || []).filter(function (g) { return g && !g.voided_at && isDate(g.grant_date); }).map(function (g) { return g.grant_date; }), h = hireOf(masterHire, profile);
    if (h) ds.push(h);
    return ds.sort()[0] || null;
  }
  /* 1人分のまとめ（画面の1行と開いた窓に使う）。uses はその人の合成済みの使用（usesFromMonth の結果をその人で絞ったもの）・adjusts はその人の残りの直し（0257） */
  function summary(o) {
    var asOf = o.asOf, profile0 = o.profile || {}, op = openingOf(profile0, o.grants), profile = profile0, k;
    if (op.missing) { profile = {}; for (k in profile0) profile[k] = profile0[k]; profile.opening_date = op.date; }
    var hire = hireOf(o.hireDate, profile);
    var auto = hire ? autoGrants(hire, profile, asOf) : [];
    var lots = lotsOf(auto, o.grants, null);
    var bal = balance(lots, o.uses, asOf, { openingDate: op.date, adjusts: o.adjusts });
    /* 年5日の基準日は、移行日より前の自動の付与も使う（残りには数えないが、付与した日は本当にあった。付与しない日は除く・仮置き）。
       移行日より前の使用は記録に無いので、その時は beforeOpening の印を付ける */
    var obLots = lots.concat(auto.filter(function (g) { return g.status === 'opening'; }).map(function (g) { return { grant_date: g.grant_date, days: g.days, kind: 'auto', expires: g.expires }; }));
    var ob = obligation5(obLots, o.uses, asOf), open = isDate(profile.opening_date) ? profile.opening_date : null;
    if (ob.state !== 'none' && open && ob.grant_date < open) ob.beforeOpening = open;
    return { hire: hire, auto: auto, lots: lots, balance: bal, obligation: ob, next: hire ? nextGrant(hire, profile, asOf) : null, proportional: !!propRow(profile), opening: op.date, openingMissing: op.missing };
  }
  /* v5 段4: 休暇の種類の行（kintai_absences・月の読み出しの absences）から、時間単位の有休の使用を作る。
     dayMin＝1日の所定の時間（分）。日数＝分÷dayMin（例 8時間の所定で2時間は 0.25 日）。取り消した行・形の違う行は入れない。同じ id は1つ
     返す: [{ staff_id, use_date, days, minutes, src:'hourly', id, note }]（職員・日付の順） */
  function hourlyUses(absences, dayMin) {
    /* dayMin は数か、職員ごとの1日の分を返す関数（反証レビュー 2026-11-20: 1日の時間は人ごと） */
    var dmOf = typeof dayMin === 'function' ? function (sid) { return num(dayMin(sid)); } : function () { return num(dayMin); }, out = [], seen = {};
    (Array.isArray(absences) ? absences : []).forEach(function (a) {
      if (!a || a.voided_at || a.kind !== 'hourly_paid' || typeof a.staff_id !== 'string' || !isDate(a.date)) return;
      var mn = num(a.minutes); if (!(mn > 0 && mn % 60 === 0)) return;
      var dm = dmOf(a.staff_id); if (!(dm > 0)) return;
      var key = a.id ? 'i:' + a.id : 'k:' + a.staff_id + '|' + a.date;
      if (seen[key]) return; seen[key] = 1;
      out.push({ staff_id: a.staff_id, use_date: a.date, days: mn / dm, minutes: mn, src: 'hourly', id: a.id || null, note: a.note || '' });
    });
    out.sort(function (a, b) { return a.staff_id < b.staff_id ? -1 : a.staff_id > b.staff_id ? 1 : (a.use_date < b.use_date ? -1 : a.use_date > b.use_date ? 1 : 0); });
    return out;
  }
  /* v5 段4: 時間単位の有休の年の上限（5日分）の確かめ。date を含む1年（その日以前でいちばん新しい付与日から1年・付与が無ければその年の1月1日から・仮置き）の
     時間単位の使用（分）を数える（起点は自動の付与日・無ければ移行の残りの付与日）。lots は今日までの付与なので、先の日付で1年を過ぎる時は、その付与日から1年ずつ進めた年で数える（次の付与日の見込み・仮置き）。
     返す: { from, to, usedMin, capMin }（capMin＝5×1日の所定の時間） */
  function hourlyYear(lots, uses, date, dayMin) {
    /* 反証レビュー（2026-11-20）: 1年の起点は自動の付与日（基準日）だけ。手で足した付与（manual）では始まり直さない。
       その日以前に自動の付与が無い人は、移行の残り（opening）の付与日を起点にする（仮置き）。uses の分は1人分・dayMin はその人の1日の分 */
    var latest = function (kind) { var x = null; (lots || []).forEach(function (g) { if (g && !g.voided_at && g.kind === kind && isDate(g.grant_date) && g.grant_date <= date && (!x || g.grant_date > x)) x = g.grant_date; }); return x; };
    var base = latest('auto') || latest('opening');
    var from = base || (isDate(date) ? date.slice(0, 4) + '-01-01' : null), to = from ? periodEnd(from, 12) : null, usedMin = 0;
    for (var k = 1; from && to < date && k <= 10; k++) { var b0 = base || from; from = addMonths(b0, 12 * k); to = periodEnd(b0, 12 * (k + 1)); }
    (uses || []).forEach(function (u) { if (u && u.src === 'hourly' && !u.voided_at && from && u.use_date >= from && u.use_date <= to) usedMin += num(u.minutes) || 0; });
    return { from: from, to: to, usedMin: usedMin, capMin: 5 * (num(dayMin) || 480) };
  }
  /* 反証レビュー（2026-11-20）: 1日の時間は人ごと。有給の設定に週の所定時間と週の所定日数がそろう人は「週の所定時間÷週の所定日数」（時間に切り上げ・1〜24・仮置き）、
     無い人は設定の1日の所定の時間（dayHours）。返すのは分。DB の判定（private.kintai_day_min）と同じ決まり */
  function dayMinOf(profile, dayHours) {
    var wd = num(profile && profile.weekly_days), wh = num(profile && profile.weekly_hours), dh = num(dayHours);
    if (wd > 0 && wh > 0) { var h = Math.ceil(Math.round(wh / wd * 1e6) / 1e6); if (h >= 1 && h <= 24) return h * 60; }
    return (dh >= 1 && dh <= 24 ? Math.ceil(dh) : 8) * 60;
  }
  /* v5 段4: 日数（小数を含む）を「9 日 7 時間」の形にする（dayMin＝1日の分）。半日きざみの値は今までどおり「9.5 日」 */
  function daysHm(v, dayMin) {
    var n = num(v); if (n == null) return '';
    if (n * 2 === Math.round(n * 2)) return String(n) + ' 日';
    var dm = num(dayMin) || 480, neg = n < 0, t = Math.round(Math.abs(n) * dm), d = Math.floor(t / dm), m = t - d * dm;
    var h = Math.floor(m / 60), r = m % 60;
    return (neg ? '-' : '') + d + ' 日 ' + h + ' 時間' + (r ? ' ' + r + ' 分' : '');
  }
  /* 残りの直しの増減（0257）: 直した後の残り（日・時間）と今の残りの差。時間は1日の時間で日数に直す。差が無い・形が違う時は null */
  function adjustDays(remain, days, hours, dayMin) {
    var d = num(days == null || days === '' ? 0 : days), h = num(hours == null || hours === '' ? 0 : hours), r = num(remain), dm = num(dayMin);
    if (d == null || h == null || r == null || d < 0 || h < 0 || !(dm > 0) || h * 60 >= dm) return null;
    var x = fine(d + h * 60 / dm - r);
    return Math.abs(x) * dm < 0.5 ? null : x;   /* 30秒より小さい差は、欄の時間を小数2けたに丸めた分なので差が無いとみなす */
  }
  /* 残りを「日」と「時間」の欄に分ける（0.1日きざみの値は日の欄だけ・それ以外は時間に直す。時間は小数2けたまで） */
  function splitDays(v, dayMin) {
    var n = num(v) || 0, dm = num(dayMin) || 480;
    if (Math.abs(n * 10 - Math.round(n * 10)) < 1e-6) return { days: Math.round(n * 10) / 10, hours: 0 };
    var d = Math.floor(n), h = Math.round((n - d) * dm / 60 * 100) / 100;
    if (h * 60 >= dm) { d++; h = 0; }
    return { days: d, hours: h };
  }
  /* L2 の注意: 雇用形態がパート・臨時なのに週の所定日数が入っていない */
  function needsWeekly(employmentType, profile) {
    var t = String(employmentType || '').toLowerCase();
    if (!/^(part|temp)/.test(t) && !/パート|アルバイト|臨時/.test(t)) return false;
    return num(profile && profile.weekly_days) == null;
  }

  var api = {
    NORMAL: NORMAL, PROP: PROP, isDate: isDate, addDays: addDays, addMonths: addMonths, diffDays: diffDays, expiresOf: expiresOf,
    hireOf: hireOf, openingOf: openingOf, countFrom: countFrom, periodEnd: periodEnd, autoGrants: autoGrants, nextGrant: nextGrant, lotsOf: lotsOf, balance: balance, obligation5: obligation5,
    usesFromMonth: usesFromMonth, summary: summary, needsWeekly: needsWeekly, hourlyUses: hourlyUses, hourlyYear: hourlyYear, daysHm: daysHm, dayMinOf: dayMinOf, lotKey: lotKey, baseUses: baseUses, adjustDays: adjustDays, splitDays: splitDays, fine: fine
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.KintaiLeave = api;
})(typeof window !== 'undefined' ? window : this);
