/* vacancy-calc.js — 入居者マスタの「収支の見通し（管理者機能）」の「空室と案件」の純関数（2026-12-25 新設・本人指示「ゴール：」2026-12-25）
 *
 * 空いている部屋・入院で減っている収入・入居調整の案件を、同じ円のものさしで並べる。
 * 画面（rm-vacancy.js）と試験（check/unit/vacancy_calc_test.js）が使う。通信・端末への保存・画面の部品には触らない。
 * ★出すのは見込みの数字。請求の中身には使わない。
 * ★収入の数え方はここに書かず、収支の見通しの計算（revenue-calc.js の compute）をそのまま呼ぶ（lagMonths:0＝利用した月の額）。
 * ★止まっている案件の数え方は入居申込・調整の集計（admission-kpi-calc.js）と同じ。
 * ★出来事（退去・ご逝去・入院・退院）の読み方は res-event-calc.js と同じ。
 *
 * 数え方（仮置き・画面の「数え方」と同じ）:
 *   1. 空室 = 間取り（施設情報の roomPlan）の居室のうち、その日に居る方がいない部屋。入院中・外泊の方の部屋は空室にしない。
 *      用途の決まった居室（間取りの note が付いた倉庫・応接室など）は、住んでいる方がいる時だけ居室に数える（外した数を返す）。
 *      退去日までは居る（翌日から空室）。名簿に居ても入居日が先の方は、入居日から居る。
 *   2. 空いた日数 = その部屋の最後の退去日の翌日から今日まで（今日を含む）。退去日の記録が無ければ出さない。
 *   3. 1か月の額 = その介護度で1か月まるごと居た月の発生額（施設の利用料＋介護報酬）。1日の額 = それ ÷ 今月の日数。
 *      平均は、今居る方のうち介護度が分かり、利用料の表に額がある方だけで取る（外した人数を返す）。
 *   4. 入院で減っている額 = 介護報酬の1日分 ＋ 入院中に止まる食費・光熱費の1日分（家賃と管理費は残る・本人指示 2026-12-25）。食費・光熱費の額が無い時は介護報酬だけ。
 *   5. 案件 = 進行中（入居済・見送り・削除を除く）。介護度が決まっていない・利用料の表に額が無い案件は金額を出さず、件数だけ数える。確度は掛けない。
 *   6. 1週間早く決まると = 1日の額 × 7。介護度が決まっていない案件は今の入居者の平均で出し、そのことを返す。
 *   7. 出来事は、入居者マスタの届け先がまだ決まっていない分だけを名簿に重ねる（見送った分と要らなくなった分は使わない）。
 *      名簿の方が後で変わっている時（出来事の後の再入居・出来事の後に付け外しした入院の印）は名簿を使い、使わなかった数を返す。
 *      確定した入院・退院は、印を付けた日ではなく出来事の日で数える。
 *   8. 下の「収支の見通し」の本体へは forecast が、出来事と、入居決定・契約済の案件（入居の予定日が今日から先で、介護度が分かる分）を自動で重ねて渡す（本人指示 2026-12-25）。
 *   9. 生活保護の方と、入居申込・調整で生活保護が「有」の案件は、生活保護の月額で数える。自費サービスは、今居る方の平均と入院の減りにだけ入れる
 *      （案件は使う自費サービスが分からないので入れない）。どちらも額は revenue-calc.js の数え方（本人指示 2026-12-26・仮置き）。
 */
(function (root) {
  'use strict';

  var STAGES = [['inquiry', '問い合わせ'], ['tour', '見学'], ['applied', '申込'], ['screening', '入居審査'], ['decided', '入居決定'], ['contracted', '契約済']];
  var OLD_STAGE = { trial: 'applied', coordinating: 'screening' };   /* 入居申込・調整の画面の読み替え（STAGE_MIGRATE）と同じ */
  var SURE = { decided: 1, contracted: 1 };                          /* 空室の見通しに入れる段階（それより前は入れない） */
  var WEEK = 7;

  function str(v) { return String(v == null ? '' : v).trim(); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  /* 居室の名前をそろえる（全角の数字・後ろの「号室」） */
  function roomKey(v) {
    return str(v).replace(/[\s　]/g, '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/号室?$/, '');
  }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  /* 間取り（roomPlan）→ 居室の並び（重ねない）。noted＝用途の決まった居室だけを返す。間取りが無ければ null */
  function roomsOf(plan, noted) {
    if (!plan || typeof plan !== 'object') return null;
    var out = [], seen = Object.create(null);
    Object.keys(plan).forEach(function (f) {
      ((plan[f] && Array.isArray(plan[f].cells)) ? plan[f].cells : []).forEach(function (c) {
        var k = roomKey(c && c.room);
        if (k && !!str(c.note) === !!noted && !seen[k]) { seen[k] = 1; out.push(k); }
      });
    });
    return out.length ? out.sort(function (a, b) { return a.localeCompare(b, 'ja', { numeric: true }); }) : null;
  }

  /* 介護度ごとの、1か月まるごと居た月の額（lostDay＝入院の1日で減る額）。p: { limits, fees, absentStop, welfareFee, svc, feePerUnit, deductUnits, cutoffDay } */
  function pricer(R, p, today) {
    var ym = today.slice(0, 7), md = R.daysIn(ym), memo = Object.create(null);
    function run(residents, start) {
      return R.compute({ residents: residents, start: start || ym, months: 1, limits: p.limits, fees: p.fees, feePerUnit: p.feePerUnit,
        absentStop: p.absentStop, welfareFee: p.welfareFee, svc: p.svc, deductUnits: p.deductUnits, cutoffDay: p.cutoffDay, lagMonths: 0 }).months[0];
    }
    function of(level, welfare) {
      var lv = R.normLevel(level), wf = welfare ? R.normWelfare(p.welfareFee) : null, k = lv + (wf ? '|w' : '');
      if (memo[k]) return memo[k];
      if (!lv) return (memo[k] = { level: '', why: 'level' });
      if ((!wf && !own(p.fees || {}, lv)) || !own(p.limits || {}, lv)) return (memo[k] = { level: lv, why: 'fee', lostDay: own(p.limits || {}, lv) ? run([{ key: 'x', careLevel: lv, admit: '2000-01-01' }]).careAccrual / md : null });
      var stop = wf ? wf.stop : (R.normStop(p.absentStop) || { total: 0 }).total, M = run([{ key: 'x', careLevel: lv, admit: '2000-01-01', welfare: !!wf }]);
      return (memo[k] = { level: lv, why: '', facility: M.facilityAccrual, care: M.careAccrual, month: M.totalAccrual, day: M.totalAccrual / md, lostDay: (M.careAccrual + Math.min(stop, M.facilityAccrual)) / md });
    }
    /* 入居日が決まっている時の、入居した月の額（日割り） */
    function first(level, ymd, welfare) {
      if (of(level, welfare).why || !R.isYmd(ymd)) return null;
      return run([{ key: 'x', careLevel: of(level, welfare).level, admit: ymd, welfare: !!welfare }], ymd.slice(0, 7)).totalAccrual;
    }
    /* その方の自費サービス: month＝1か月まるごと居た月の額・lostDay＝入院の1日で減る額（パックは減らない） */
    function self(r) {
      if (!p.svc || !(r.svc || []).length) return { month: 0, lostDay: 0 };
      var z = p.svc.calc.monthTotal(p.svc.calc.at(r.svc, ym), p.svc.calc.at(p.svc.rates, ym));
      return z ? { month: z.total, lostDay: (z.mi + z.to) / md } : { month: 0, lostDay: 0 };
    }
    return { of: of, self: self, first: first, run: run, md: md, ym: ym };
  }

  /* まだ名簿に入っていない出来事を、入居者の並びに重ねる。返すのは写し（元は変えない） */
  function overlay(residents, events, E, today, R) {
    var by = Object.create(null), unused = 0;
    var list = residents.map(function (r) {
      var c = {}; for (var k in r) if (own(r, k)) c[k] = r[k];
      c.absences = (r.absences || []).map(function (a) { return { from: a.from, to: a.to || '', back: '' }; });
      c.next = [];
      /* 戻って来た方に前の退去日が残っている時は使わない（収支の見通しの計算と同じ） */
      if (c.active !== false && c.admit && c.leave && c.leave < c.admit) c.leave = '';
      by[String(c.key)] = c; return c;
    });
    if (!events || !E) return { list: list, unused: 0 };
    /* 確定した入院・退院: 名簿の記録は印を付けた日なので、出来事の日へ直す */
    events.rows.forEach(function (ev) {
      var r = by[String(ev.rid)], m = ev.marks && ev.marks.master, on = m && m.s === 'done' && R ? R.jstDate(m.at) : '';
      if (!r || !on || ev.day > on) return;
      if (ev.kind === 'in') r.absences.forEach(function (a) { if (a.from === on && !r.absences.some(function (b) { return b !== a && b.from < on && (!b.to || b.to > ev.day); })) a.from = ev.day; });
      if (ev.kind === 'out') r.absences.forEach(function (a) { if (a.to === on) a.to = ev.day > a.from ? ev.day : a.from; });
    });
    /* 入院の印を先に押し、後から出来事を入れた時: まだ戻っていない入院が、その出来事の日から始まったとみなす（間に戻っていれば別の入院なので直さない） */
    events.rows.forEach(function (ev) {
      var r = by[String(ev.rid)], m = ev.marks && ev.marks.master;
      if (!r || ev.kind !== 'in' || ev.sup || ev.day > today || (m && m.s !== 'done')) return;
      r.absences.forEach(function (a) {
        if (a.to || a.from <= ev.day) return;
        if (r.absences.some(function (b) { return b !== a && b.to > ev.day; })) return;
        if (events.rows.some(function (x) { return x.rid === ev.rid && x !== ev && !x.sup && (x.kind === 'out' || x.kind === 'in') && x.day > ev.day && x.day <= a.from; })) return;
        a.from = ev.day;
      });
    });
    events.rows.slice().sort(function (a, b) { return a.day !== b.day ? (a.day < b.day ? -1 : 1) : a.id - b.id; }).forEach(function (ev) {
      var r = by[String(ev.rid)];
      if (!r || !E.isOpen(ev, 'master', today)) return;
      if (E.isGone(ev.kind)) {
        /* もう退去になっている方は、名簿の退去日を使う */
        if (r.active === false) return;
        if (r.admit && ev.day < r.admit) { unused++; return; }   /* この出来事の後に再入居している */
        r.leave = ev.day; r.leaveKind = ev.kind; r.fromEvent = true;
      } else if (ev.kind === 'in') {
        if (ev.day > today) r.next.push({ kind: 'in', day: ev.day, back: ev.back || '' });
        else if (!r.hospitalized && r.absences.some(function (a) { return a.from >= ev.day || a.to > ev.day; })) unused++;   /* この後に印を付けて外している */
        else if (!r.hospitalized) { r.hospitalized = true; r.absences.push({ from: ev.day, to: '' }); }
      } else if (ev.kind === 'out') {
        if (ev.day > today) r.next.push({ kind: 'out', day: ev.day });
        else if (r.hospitalized && r.absences.some(function (a) { return !a.to && a.from > ev.day; })) unused++;   /* この後に入院し直している */
        else if (r.hospitalized) { r.hospitalized = false; r.absences.forEach(function (a) { if (!a.to) a.to = ev.day > a.from ? ev.day : a.from; }); }
      }
    });
    /* 入院の出来事に「戻る予定の日」があれば、まだ戻っていない入院に添える（過ぎた日は使わない） */
    events.rows.forEach(function (ev) {
      var r = by[String(ev.rid)];
      if (!r || ev.kind !== 'in' || !ev.back || ev.back <= today || ev.sup || (ev.marks && ev.marks.master && ev.marks.master.s !== 'done')) return;
      r.absences.forEach(function (a) { if (!a.to && a.from === ev.day) a.back = ev.back; });
    });
    return { list: list, unused: unused };
  }

  /* その日に居るか。退去日までは居る。在籍でないのに退去日が無い方は居ない */
  function hereOn(r, day) {
    if (r.admit && r.admit > day) return false;
    if (r.leave) return r.leave >= day;
    return r.active !== false;
  }

  function normCase(c) {
    var sd = {}, src = c.stageDates && typeof c.stageDates === 'object' ? c.stageDates : {}, o = {};
    for (var k in c) if (own(c, k)) o[k] = c[k];
    for (var s in src) if (own(src, s)) sd[s] = src[s];
    Object.keys(OLD_STAGE).forEach(function (k2) { if (sd[k2] && !sd[OLD_STAGE[k2]]) sd[OLD_STAGE[k2]] = sd[k2]; });
    if (own(OLD_STAGE, str(o.stage))) o.stage = OLD_STAGE[str(o.stage)];
    o.stageDates = sd;
    return o;
  }

  /* 全部をまとめて数える。
     i: { today, rooms（roomsOf）, noted（roomsOf の用途の決まった居室）, residents:[{key,name,room,level,admit,leave,active,hospitalized,absences}], cases（台帳の candidates・読めていなければ null）,
          events（ResEventCalc.normList・読めていなければ null）, price }
     lib: { R: RevenueCalc, A: AdmKpiCalc, E: ResEventCalc } */
  function build(i, lib) {
    var today = i.today, R = lib.R, A = lib.A, P = pricer(R, i.price, today);
    var lay = overlay(i.residents || [], i.events, lib.E, today, R), res = lay.list;
    var here = res.filter(function (r) { return hereOn(r, today); });
    var out = { today: today, md: P.md, unused: lay.unused };

    /* 1日の額（今居る方の平均・介護度ごと） */
    var sum = 0, own1 = 0, n = 0;
    here.forEach(function (r) { var q = P.of(r.level, r.welfare); if (!q.why) { sum += q.month; own1 += P.self(r).month; n++; } });
    /* month・day＝自費サービスを含む今の平均・base＝含まない1日の額（案件の「平均で」に使う） */
    out.avg = n ? { month: (sum + own1) / n, day: (sum + own1) / n / P.md, base: sum / n / P.md, n: n, skipped: here.length - n } : { month: null, day: null, base: null, n: 0, skipped: here.length };
    out.welfare = here.filter(function (r) { return r.welfare; }).length;
    out.levels = R.LEVELS.map(function (lv) { var q = P.of(lv); return q.why ? null : { level: lv, month: q.month, day: q.day, now: here.filter(function (r) { return R.normLevel(r.level) === lv; }).length }; }).filter(Boolean);

    /* 入院で減っている額（介護報酬＋入院中に止まる食費・光熱費） */
    var hosp = here.filter(function (r) { return r.hospitalized; }), hDay = 0, hSkip = 0;
    hosp.forEach(function (r) { var q = P.of(r.level, r.welfare); hDay += P.self(r).lostDay; if (q.lostDay == null) hSkip++; else hDay += q.lostDay; });
    var tomorrow = addDays(today, 1);
    var sf = P.run(res.filter(function (r) { return r.active !== false || r.leave; }).map(function (r) {
      return { key: r.key, careLevel: r.level, welfare: r.welfare, svc: r.svc, admit: r.admit, leave: r.leave, absences: r.absences.map(function (a) { return { from: a.from, to: a.to && a.to < tomorrow ? a.to : tomorrow }; }).filter(function (a) { return a.from < a.to; }) };
    })), soFar = sf.lostAbsentAccrual;
    out.oddLeave = res.filter(function (r) { return r.active !== false && !r.fromEvent && r.leave && r.leave < today; }).length;
    out.hosp = { n: hosp.length, day: hDay, skipped: hSkip, soFar: soFar, unread: here.filter(function (r) { return r.known === false; }).length };

    /* 空いている部屋 */
    var rooms = i.rooms, inPlan = Object.create(null), noted = i.noted || [];
    if (rooms || noted.length) {
      var lived = noted.filter(function (k) { return here.some(function (r) { return roomKey(r.room) === k; }); });
      rooms = (rooms || []).concat(lived);
      noted = noted.filter(function (k) { return lived.indexOf(k) < 0; });
    }
    (rooms || []).forEach(function (k) { inPlan[k] = 1; });
    function emptyOn(day) {
      var used = Object.create(null);
      res.forEach(function (r) { if (hereOn(r, day)) used[roomKey(r.room)] = 1; });
      return rooms.filter(function (k) { return !used[k]; });
    }
    out.rooms = null;
    if (rooms) {
      out.rooms = { total: rooms.length, noted: noted.length, empty: emptyOn(today).map(function (k) {
        var last = '', undated = false, next = '';
        res.forEach(function (r) {
          if (roomKey(r.room) !== k) return;
          if (r.admit && r.admit > today && hereOn(r, r.admit)) { if (!next || r.admit < next) next = r.admit; return; }
          if (!r.leave) { undated = true; return; }
          if (r.leave > last) last = r.leave;
        });
        return { room: k, left: last, days: last ? A.daysBetween(last, today) : null, undated: undated, next: next };
      }).sort(function (a, b) { return (b.days == null ? -1 : b.days) - (a.days == null ? -1 : a.days) || a.room.localeCompare(b.room, 'ja', { numeric: true }); }),
        noRoom: here.filter(function (r) { return !roomKey(r.room); }).length,
        outside: here.filter(function (r) { var k = roomKey(r.room); return k && !inPlan[k]; }).length };
    }
    var emptyBy = Object.create(null);
    if (out.rooms) out.rooms.empty.forEach(function (e) { emptyBy[e.room] = e; });

    /* 案件 */
    out.cases = null; out.stages = []; out.stuck = []; out.stuckNoDate = 0;
    var inMaster = Object.create(null);
    res.forEach(function (r) { if (r.active !== false) inMaster[String(r.key)] = 1; });
    if (i.cases) {
      out.cases = i.cases.filter(function (c) { return c && typeof c === 'object'; }).map(normCase)
        .filter(function (c) { return !c.deleted && c.stage !== 'lost' && c.stage !== 'movedin'; })
        .map(function (c) {
          var st = STAGES.some(function (s) { return s[0] === c.stage; }) ? c.stage : 'inquiry';
          var q = P.of(c.careLevel, c.welfare), day = A.ymd(c.stageDates.movedin) || A.ymd(c.desiredDate), last = A.lastStageDate(c, today), rk = roomKey(c.room);
          return { id: str(c.id), name: str(c.name), stage: st, level: q.level, rawLevel: str(c.careLevel), welfare: !!c.welfare, why: q.why, month: q.why ? null : q.month,
            day: day, late: !!day && day < today, first: day ? P.first(c.careLevel, day, c.welfare) : null, room: rk, roomEmpty: rk && emptyBy[rk] ? emptyBy[rk] : null,
            stop: last ? A.daysBetween(last, today) : null, inMaster: !!(c.masterId && inMaster[String(c.masterId)]),
            week: q.why ? (out.avg.base == null ? null : out.avg.base * WEEK) : q.day * WEEK, weekByAvg: !!q.why };
        });
      out.stages = STAGES.map(function (s) {
        var cs = out.cases.filter(function (c) { return c.stage === s[0]; }), ok = cs.filter(function (c) { return !c.why; });
        return { key: s[0], label: s[1], n: cs.length, priced: ok.length, month: ok.reduce(function (t, c) { return t + c.month; }, 0) };
      });
      out.stuck = out.cases.filter(function (c) { return c.stop != null && c.stop >= A.STUCK_DAYS; }).sort(function (a, b) { return b.stop - a.stop; });
      out.inMaster = out.cases.filter(function (c) { return c.inMaster; }).length;
      out.stuckNoDate = out.cases.filter(function (c) { return c.stop == null; }).length;
    }
    out.total = out.stages.reduce(function (t, s) { return { n: t.n + s.n, priced: t.priced + s.priced, month: t.month + s.month }; }, { n: 0, priced: 0, month: 0 });

    /* これからの出入り（今日から後）と、その日の空室の数 */
    var plan = [];
    res.forEach(function (r) {
      /* もう過ぎた入居・退去は今の数に入っている */
      if (r.leave && r.leave >= today) plan.push({ type: r.leaveKind === 'death' ? 'death' : 'leave', day: r.leave, eff: addDays(r.leave, 1), name: r.name, room: roomKey(r.room), fromEvent: !!r.fromEvent });
      if (r.admit && r.admit > today && hereOn(r, r.admit)) plan.push({ type: 'admit', day: r.admit, eff: r.admit, name: r.name, room: roomKey(r.room) });
      r.next.forEach(function (x) { if (!r.leave || x.day <= r.leave) plan.push({ type: x.kind, day: x.day, eff: x.day, name: r.name, room: roomKey(r.room), fromEvent: true, lost: P.of(r.level, r.welfare).lostDay == null ? null : P.of(r.level, r.welfare).lostDay + P.self(r).lostDay }); });
    });
    var sure = (out.cases || []).filter(function (c) { return SURE[c.stage] && !c.inMaster; });
    sure.forEach(function (c) { if (c.day && c.day >= today) plan.push({ type: 'case', day: c.day, eff: c.day, name: c.name, room: c.room }); });
    plan.sort(function (a, b) { return a.eff !== b.eff ? (a.eff < b.eff ? -1 : 1) : (a.room || '').localeCompare(b.room || '', 'ja', { numeric: true }); });
    if (rooms) plan.forEach(function (x) {
      if (x.type === 'in' || x.type === 'out') return;   /* 入院・退院では空室の数は変わらない */
      var e = emptyOn(x.eff).length, take = sure.filter(function (c) { return c.day && c.day >= today && c.day <= x.eff; }).length;
      x.empty = Math.max(0, e - take); x.over = take > e;
    });
    out.plan = plan;
    out.sureNoDate = sure.filter(function (c) { return !c.day; }).length;
    out.sureLate = sure.filter(function (c) { return c.late; }).length;
    return out;
  }

  /* 収支の見通しの本体へ渡す入居者の並びに、出来事と決まった案件を自動で重ねる（元は変えない）。
     list: [{key, name, careLevel, admit, leave, active, hz, absences:[{from,to}]}]・i: { today, events, cases }
     返すのは list（absences の open＝戻る日が分からない・back＝出来事にある戻る予定の日）と、自動で入れた分の一覧 auto・入れなかった案件の数 */
  function forecast(list, i, lib) {
    var today = i.today, R = lib.R, A = lib.A, auto = [], late = 0, noDate = 0, noLevel = 0, inMaster = Object.create(null);
    var lay = overlay(list.map(function (r) { var c = {}; for (var k in r) if (own(r, k)) c[k] = r[k]; c.hospitalized = !!r.hz; return c; }), i.events, lib.E, today, R);
    var out = lay.list.map(function (r, n) {
      var src = list[n], was = (src.absences || []).length;
      if (r.fromEvent) auto.push({ type: r.leaveKind === 'death' ? 'death' : 'leave', day: r.leave, name: r.name });
      r.absences.slice(was).forEach(function (a) { auto.push({ type: 'in', day: a.from, name: r.name }); });
      (src.absences || []).forEach(function (a, k) { if (!a.to && r.absences[k].to) auto.push({ type: 'out', day: r.absences[k].to, name: r.name }); });
      r.next.forEach(function (x) {
        if (r.leave && x.day > r.leave) return;
        if (x.kind === 'in') { if (r.absences.some(function (a) { return !a.to; })) return; r.absences.push({ from: x.day, to: '', back: x.back }); auto.push({ type: 'in', day: x.day, name: r.name }); return; }
        var o = r.absences.filter(function (a) { return !a.to && a.from < x.day; }).pop();
        if (o) { o.to = x.day; auto.push({ type: 'out', day: x.day, name: r.name }); }
      });
      r.absences.forEach(function (a) { a.open = !a.to; if (a.open && a.back) auto.push({ type: 'back', day: a.back, name: r.name }); });
      if (src.leave && !r.leave) r.leave = src.leave;   /* 入居日より前の退去日は、今までどおり本体の計算が知らせて捨てる */
      delete r.next;
      if (r.active !== false) inMaster[String(r.key)] = 1;
      return r;
    });
    (Array.isArray(i.cases) ? i.cases : []).filter(function (c) { return c && typeof c === 'object'; }).map(normCase).forEach(function (c) {
      if (c.deleted || !SURE[c.stage] || (c.masterId && inMaster[String(c.masterId)])) return;
      var day = A.ymd(c.stageDates.movedin) || A.ymd(c.desiredDate), lv = R.normLevel(c.careLevel);
      if (!day) { noDate++; return; }
      if (day < today) { late++; return; }
      if (!lv) { noLevel++; return; }
      out.push({ key: 'case-' + str(c.id), name: str(c.name) || '（名前なし）', careLevel: lv, admit: day, planned: true, auto: true, welfare: !!c.welfare, absences: [] });
      auto.push({ type: 'case', day: day, name: str(c.name), level: lv });
    });
    auto.sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; });
    return { list: out, auto: auto, late: late, noDate: noDate, noLevel: noLevel, unused: lay.unused };
  }

  var api = { STAGES: STAGES, SURE: SURE, roomKey: roomKey, roomsOf: roomsOf, pricer: pricer, overlay: overlay, hereOn: hereOn, build: build, forecast: forecast };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.VacancyCalc = api;
})(typeof window !== 'undefined' ? window : this);
