/* デイ利用表「送迎表」の純関数（2026-12-08 本人指示）。
   その日の通所の方と送迎の時刻（承認した当日の変更 dcrDay を含む）から、迎え・送りの便ごとの並び（車・運転手・乗る方の順）を組み立てる。
   ここは画面・通信・端末の控えに触れない（決まりと並びの組み立てだけ）。試験は check/unit/dcr_tr_calc_test.js。
   ★住所はここに来ない（印刷の直前に画面の部品が共通 DB から読み、印刷の箱にだけ入れる）。
   ★保存の形（共通 DB の dcr_tr_plans の trips）: [{ car: 車の id か ''、driver: 運転手の名前か ''、ids: [週間計画の利用者の id…] }]
     便は MAX_TRIPS まで・1便 MAX_IN_TRIP 人まで・同じ id は1回だけ。氏名は持たない。 */
(function (root) {
  'use strict';

  var LEGS = ['pick', 'drop'];
  var LEG_LABEL = { pick: '迎え', drop: '送り' };
  var MAX_TRIPS = 10, MAX_IN_TRIP = 20, MAX_CARS = 10, MAX_DRIVERS = 30, NAME_MAX = 12, ADDR_MAX = 80, PLACE_MAX = 30;
  var ID_RE = /^[^\u0000-\u001f\u007f]{1,100}$/;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function dayCalc(o) { return (o && o.dayCalc) || (typeof root !== 'undefined' && root.DcrDayCalc) || null; }
  function planCalc(o) { return (o && o.planCalc) || (typeof root !== 'undefined' && root.CarePlanCalc) || null; }

  /* 施設情報の daycareTransport（{ use: false } の時だけ送迎なし）。書いていない・形が崩れている時は「送迎あり」 */
  function enabledOf(sec) {
    if (!isObj(sec)) return true;
    var keys = Object.keys(sec);
    if (keys.length !== 1 || keys[0] !== 'use' || typeof sec.use !== 'boolean') return true;
    return sec.use;
  }

  /* 名前の形（車・運転手）: 前後の空白を除いて1〜12字・制御文字と < > { } なし */
  function cleanName(s) {
    var t = String(s == null ? '' : s).replace(/^[\s　]+|[\s　]+$/g, '');
    if (!t || Array.from(t).length > NAME_MAX || /[\u0000-\u001f\u007f<>{}]/.test(t)) return null;
    return t;
  }
  /* 共通 DB の設定（車・運転手）を画面の形にそろえる（崩れた所は捨てる） */
  function normSettings(x) {
    var cars = [], drivers = [], seenC = {}, seenD = {};
    (isObj(x) && Array.isArray(x.cars) ? x.cars : []).forEach(function (c) {
      if (!isObj(c) || typeof c.id !== 'string' || !/^[0-9a-z-]{1,40}$/.test(c.id) || seenC[c.id]) return;
      var n = cleanName(c.name); if (!n) return;
      seenC[c.id] = 1; cars.push({ id: c.id, name: n });
    });
    (isObj(x) && Array.isArray(x.drivers) ? x.drivers : []).forEach(function (d) {
      var n = typeof d === 'string' ? cleanName(d) : null; if (!n || seenD[n]) return;
      seenD[n] = 1; drivers.push(n);
    });
    return { cars: cars.slice(0, MAX_CARS), drivers: drivers.slice(0, MAX_DRIVERS),
             rev: isObj(x) && typeof x.rev === 'number' && isFinite(x.rev) ? x.rev : 0 };
  }
  /* 設定の窓の入力を確かめて送る形にする。{ok, p} か {ok:false, msg} */
  function buildSettings(cars, drivers) {
    var out = { cars: [], drivers: [] }, seenC = {}, seenN = {}, seenD = {};
    var cl = Array.isArray(cars) ? cars : [], dl = Array.isArray(drivers) ? drivers : [];
    if (cl.length > MAX_CARS) return { ok: false, msg: '車は' + MAX_CARS + '台までです' };
    if (dl.length > MAX_DRIVERS) return { ok: false, msg: '運転手は' + MAX_DRIVERS + '人までです' };
    for (var i = 0; i < cl.length; i++) {
      var c = cl[i] || {}, n = cleanName(c.name);
      if (!n) return { ok: false, msg: '車の名前は1〜' + NAME_MAX + '字で入れてください（< > { } は使えません）' };
      if (seenN[n]) return { ok: false, msg: '同じ名前の車が2つあります（' + n + '）' };
      if (typeof c.id !== 'string' || !/^[0-9a-z-]{1,40}$/.test(c.id) || seenC[c.id]) return { ok: false, msg: '画面を読み込み直してください' };
      seenC[c.id] = 1; seenN[n] = 1; out.cars.push({ id: c.id, name: n });
    }
    for (var j = 0; j < dl.length; j++) {
      var d = cleanName(dl[j]);
      if (!d) return { ok: false, msg: '運転手の名前は1〜' + NAME_MAX + '字で入れてください（< > { } は使えません）' };
      if (seenD[d]) return { ok: false, msg: '同じ名前の運転手が2人あります（' + d + '）' };
      seenD[d] = 1; out.drivers.push(d);
    }
    return { ok: true, p: out };
  }

  /* 1人の送迎の設定（迎え・送りがあるか）。共通 DB に行が無い方は、外部の利用者（external）だけ迎え・送りあり（仮置き） */
  function rideOf(res, person) {
    if (isObj(person) && typeof person.pick === 'boolean' && typeof person.drop === 'boolean') return { pick: person.pick, drop: person.drop, set: true };
    var ext = isObj(res) && res.external === true;
    return { pick: ext, drop: ext, set: false };
  }
  /* 住所・乗る場所のメモの入力を確かめる。{ok, addr, place} か {ok:false, msg} */
  function checkPerson(f) {
    f = f || {};
    var a = String(f.addr == null ? '' : f.addr).replace(/^[\s　]+|[\s　]+$/g, '');
    var pl = String(f.place == null ? '' : f.place).replace(/^[\s　]+|[\s　]+$/g, '');
    if (Array.from(a).length > ADDR_MAX) return { ok: false, msg: '住所は' + ADDR_MAX + '字までにしてください' };
    if (Array.from(pl).length > PLACE_MAX) return { ok: false, msg: '乗る場所のメモは' + PLACE_MAX + '字までにしてください' };
    if (/[\u0000-\u001f\u007f<>{}]/.test(a + pl)) return { ok: false, msg: '使えない文字（< > { } など）があります' };
    return { ok: true, addr: a, place: pl, pick: f.pick === true, drop: f.drop === true };
  }

  /* その日に予約の計画（nextPlans）へ切り替わっている方は、その日の計画の曜日の型（events）に差し替えた写しにする（元は書き換えない・承認した当日の変更は残す） */
  function onDay(res, day, o) {
    var P = planCalc(o), D = dayCalc(o);
    if (!P || typeof P.eventsFor !== 'function' || !D || !D.planSwitchBy(res, day)) return res;
    var ev = P.eventsFor(res, day);
    var c = {}; for (var k in res) if (Object.prototype.hasOwnProperty.call(res, k)) c[k] = res[k];
    c.events = Array.isArray(ev) ? ev : [];
    /* 承認した当日の変更（dcrDay）はそのまま当てる。承認の後に予約を作った時も、その日に決めた休み・時間・追加を黙って外さない（当日の変更のタブと同じ答え・反証レビュー 2026-12-08） */
    return c;
  }

  /* その日の乗る方。opts.people（res_id → {pick, drop, hasAddr}）・opts.hosp（入院中の res_id → true）。
     返す: { pick: [rider], drop: [rider], hosp: n, noRide: n }  rider = { id, name, kana, t: 'HH:MM', chg: 種類か '', hasAddr }
     ★dcrHidden（非表示）・入居前・退去・入院中・休みの方は乗らない。同じ id が2人いる方は取り違えを避けて出さない */
  function riders(residents, day, opts) {
    var o = opts || {}, D = dayCalc(o);
    var out = { pick: [], drop: [], hosp: 0, noRide: 0, noRideList: [], dup: 0 };
    if (!D) return out;
    var list = (Array.isArray(residents) ? residents : []).filter(function (r) { return isObj(r) && r.id != null && r.id !== '' && !r.dcrHidden; });
    var seen = {}, dup = {};
    list.forEach(function (r) { var k = String(r.id); if (seen[k]) dup[k] = true; seen[k] = true; });
    var byId = {};
    list.forEach(function (r) { byId[String(r.id)] = r; });
    var view = D.dayView(list.filter(function (r) { return !dup[String(r.id)]; }).map(function (r) { return onDay(r, day, o); }), day);
    out.dup = Object.keys(dup).length;
    var people = isObj(o.people) ? o.people : {}, hosp = isObj(o.hosp) ? o.hosp : {};
    view.forEach(function (v) {
      if (!v.eff) return;                                  // 休み
      if (hosp[v.id]) { out.hosp++; return; }
      var r = byId[v.id], ride = rideOf(r, people[v.id]);
      if (!ride.pick && !ride.drop) { out.noRide++; out.noRideList.push({ id: v.id, name: v.name, kana: v.kana }); return; }   // 一覧は［送迎の設定］で乗る側へ戻す入口に使う（住所は持たない）
      var hasAddr = isObj(people[v.id]) && people[v.id].hasAddr === true;
      var chg = v.chg ? v.chg.k : '';
      if (ride.pick) out.pick.push({ id: v.id, name: v.name, kana: v.kana, t: v.eff.s, chg: chg, hasAddr: hasAddr });
      if (ride.drop) out.drop.push({ id: v.id, name: v.name, kana: v.kana, t: v.eff.e, chg: chg, hasAddr: hasAddr });
    });
    out.noRideList.sort(function (a, b) { return (a.kana || a.name || '').localeCompare(b.kana || b.name || '', 'ja'); });
    return out;
  }

  function cmpRider(a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : (a.kana || a.name).localeCompare(b.kana || b.name, 'ja'); }

  /* 共通 DB の便の並び（trips）を確かめて画面の形にそろえる。崩れていれば null */
  function normTrips(x) {
    if (!Array.isArray(x) || x.length > MAX_TRIPS) return null;
    var seen = {}, out = [];
    for (var i = 0; i < x.length; i++) {
      var tr = x[i];
      if (!isObj(tr) || !Array.isArray(tr.ids) || tr.ids.length > MAX_IN_TRIP) return null;
      var ids = [];
      for (var j = 0; j < tr.ids.length; j++) {
        var id = tr.ids[j];
        if (typeof id !== 'string' || !ID_RE.test(id) || seen[id]) return null;
        seen[id] = 1; ids.push(id);
      }
      out.push({ car: typeof tr.car === 'string' && /^[0-9a-z-]{0,40}$/.test(tr.car) ? tr.car : '',
                 driver: typeof tr.driver === 'string' ? (cleanName(tr.driver) || '') : '', ids: ids });
    }
    return out;
  }

  /* 保存の並び（saved）か同じ曜日の前の並び（seed）と、その日の乗る方（list）を合わせる。
     返す: { trips: [{car, driver, ids}], unplaced: [id…], from: 'saved'|'seed'|'auto', dropped: n }
     ・保存の並びにあってその日乗らない方は外す（dropped に数える）
     ・乗るのに並びに無い方は unplaced（黙って便へ入れない）。ただし保存も seed も無い日は、時刻ごとに1便を作って全員入れる */
  function merge(saved, seed, list) {
    var want = {}, order = (Array.isArray(list) ? list.slice() : []).sort(cmpRider);
    order.forEach(function (r) { want[r.id] = r; });
    var base = normTrips(saved), from = 'saved';
    if (!base) { base = normTrips(seed); from = 'seed'; }
    if (!base) {
      var trips = [], byT = {};
      order.forEach(function (r) {
        var t = byT[r.t];
        if (!t || t.ids.length >= MAX_IN_TRIP) {
          if (trips.length >= MAX_TRIPS) return;
          t = { car: '', driver: '', ids: [] }; byT[r.t] = t; trips.push(t);
        }
        t.ids.push(r.id);
      });
      var placed = {}; trips.forEach(function (t) { t.ids.forEach(function (id) { placed[id] = 1; }); });
      return { trips: trips, unplaced: order.filter(function (r) { return !placed[r.id]; }).map(function (r) { return r.id; }), from: 'auto', dropped: 0 };
    }
    var dropped = 0, inPlan = {};
    var tr2 = base.map(function (t) {
      return { car: t.car, driver: t.driver, ids: t.ids.filter(function (id) {
        if (!want[id]) { dropped++; return false; }
        inPlan[id] = 1; return true;
      }) };
    });
    if (from === 'seed') { tr2 = tr2.filter(function (t) { return t.ids.length > 0; }); dropped = 0; }
    return { trips: tr2, unplaced: order.filter(function (r) { return !inPlan[r.id]; }).map(function (r) { return r.id; }), from: from, dropped: dropped };
  }

  /* ── 並べ替え（元の配列は書き換えず新しい形を返す）── */
  function clone(st) {
    return { trips: st.trips.map(function (t) { return { car: t.car, driver: t.driver, ids: t.ids.slice() }; }), unplaced: st.unplaced.slice() };
  }
  /* どこにいるか: {trip: 便の番号（unplaced は -1）, idx} か null */
  function where(st, id) {
    for (var i = 0; i < st.trips.length; i++) { var k = st.trips[i].ids.indexOf(id); if (k >= 0) return { trip: i, idx: k }; }
    var u = st.unplaced.indexOf(id);
    return u >= 0 ? { trip: -1, idx: u } : null;
  }
  /* 同じ便の中で1つ上へ（dir=-1）・下へ（dir=1） */
  function step(st, id, dir) {
    var w = where(st, id); if (!w || w.trip < 0) return st;
    var n = clone(st), ids = n.trips[w.trip].ids, j = w.idx + dir;
    if (j < 0 || j >= ids.length) return st;
    ids[w.idx] = ids[j]; ids[j] = id;
    return n;
  }
  /* 別の便へ移す（to=-1 は「まだ便に入れていない方」）。移した先の最後に入れる。満員なら null */
  function move(st, id, to) {
    var w = where(st, id); if (!w || w.trip === to) return st;
    if (to >= 0 && (!st.trips[to] || st.trips[to].ids.length >= MAX_IN_TRIP)) return null;
    var n = clone(st);
    if (w.trip < 0) n.unplaced.splice(w.idx, 1); else n.trips[w.trip].ids.splice(w.idx, 1);
    if (to < 0) n.unplaced.push(id); else n.trips[to].ids.push(id);
    return n;
  }
  function addTrip(st) {
    if (st.trips.length >= MAX_TRIPS) return null;
    var n = clone(st); n.trips.push({ car: '', driver: '', ids: [] }); return n;
  }
  /* 空の便だけ消せる */
  function removeTrip(st, i) {
    if (!st.trips[i] || st.trips[i].ids.length) return null;
    var n = clone(st); n.trips.splice(i, 1); return n;
  }
  function setTrip(st, i, k, v) {
    if (!st.trips[i] || (k !== 'car' && k !== 'driver')) return st;
    var n = clone(st); n.trips[i][k] = typeof v === 'string' ? v : ''; return n;
  }

  /* 保存の形にする（便の中身を確かめる）。{ok, trips} か {ok:false, msg} */
  function buildPlan(st) {
    if (!st || !Array.isArray(st.trips)) return { ok: false, msg: '画面を読み込み直してください' };
    var t = normTrips(st.trips);
    if (!t) return { ok: false, msg: '便は' + MAX_TRIPS + 'つまで・1便' + MAX_IN_TRIP + '人までです' };
    return { ok: true, trips: t };
  }
  /* 2つの並びが同じか（保存していない変更があるかを見る） */
  function sameTrips(a, b) { return JSON.stringify(normTrips(a) || null) === JSON.stringify(normTrips(b) || null); }

  /* 便の時刻の幅（乗る方の時刻の早い方〜遅い方）。乗る方がいなければ '' */
  function tripTimes(ids, byId) {
    var ts = ids.map(function (id) { return byId[id] ? byId[id].t : ''; }).filter(Boolean).sort();
    if (!ts.length) return '';
    return ts[0] === ts[ts.length - 1] ? ts[0] : ts[0] + '〜' + ts[ts.length - 1];
  }

  /* 印刷の行（住所は addr（res_id → {addr, place}）から。読めなかった時は addrOk=false）。
     返す: [{ leg, label, trips: [{ no, car, driver, times, rows: [{ n, t, name, chg, addr, place }] }], unplaced: [...] }] */
  function printModel(legs, byLeg, cars, addr, addrOk) {
    var carName = {}; (Array.isArray(cars) ? cars : []).forEach(function (c) { carName[c.id] = c.name; });
    return LEGS.filter(function (l) { return legs[l]; }).map(function (l) {
      var st = legs[l], by = byLeg[l] || {};
      function row(id, n) {
        var r = by[id] || { name: '（週間計画に見つからない方）', t: '', chg: '' };
        var a = addrOk === true && isObj(addr) && isObj(addr[id]) ? addr[id] : null;
        /* addrOk: true＝読めた／false＝読もうとして読めなかった／'unread'＝読んでいない（空欄） */
        var at = addrOk === true ? (a && a.addr ? a.addr : '（住所なし）') : addrOk === 'unread' ? '' : '（住所を読めませんでした）';
        return { n: n, t: r.t, name: r.name, chg: r.chg, addr: at, place: a && a.place ? a.place : '' };
      }
      return { leg: l, label: LEG_LABEL[l],
        trips: st.trips.map(function (t, i) {
          return { no: i + 1, car: carName[t.car] || (t.car ? '（設定から消した車）' : '未定'), driver: t.driver || '未定', times: tripTimes(t.ids, by),
                   rows: t.ids.map(function (id, k) { return row(id, k + 1); }) };
        }).filter(function (t) { return t.rows.length > 0; }),
        unplaced: st.unplaced.map(function (id, k) { return row(id, k + 1); }) };
    });
  }

  /* 共通 DB の断りを職員向けの文に */
  function errText(code) {
    switch (code) {
      case 'conflict': return 'ほかの端末でこの日の送迎表が変わりました。読み直してから並べ直してください';
      case 'baddate': return '日付は今日から14日先までで選んでください';
      case 'badinput': return '送る中身の形が合いませんでした。画面を読み込み直してください';
      case 'toomany': return '便は' + MAX_TRIPS + 'つまで・1便' + MAX_IN_TRIP + '人まで・車は' + MAX_CARS + '台まで・運転手は' + MAX_DRIVERS + '人までです';
      case 'badname': return '名前は1〜' + NAME_MAX + '字で入れてください（< > { } は使えません）';
      case 'nocar': return '設定から消した車を選んでいる便があります。車を選び直してから保存してください';
      case 'badaddr': return '住所は' + ADDR_MAX + '字まで・乗る場所のメモは' + PLACE_MAX + '字まで・< > { } は使えません';
      default: return 'サーバーから思わぬ返事がありました';
    }
  }

  var api = { LEGS: LEGS, LEG_LABEL: LEG_LABEL, MAX_TRIPS: MAX_TRIPS, MAX_IN_TRIP: MAX_IN_TRIP, MAX_CARS: MAX_CARS, MAX_DRIVERS: MAX_DRIVERS,
              NAME_MAX: NAME_MAX, ADDR_MAX: ADDR_MAX, PLACE_MAX: PLACE_MAX,
              enabledOf: enabledOf, cleanName: cleanName, normSettings: normSettings, buildSettings: buildSettings,
              rideOf: rideOf, checkPerson: checkPerson, onDay: onDay, riders: riders, normTrips: normTrips, merge: merge,
              where: where, step: step, move: move, addTrip: addTrip, removeTrip: removeTrip, setTrip: setTrip,
              buildPlan: buildPlan, sameTrips: sameTrips, tripTimes: tripTimes, printModel: printModel, errText: errText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DcrTrCalc = api;
})(typeof window !== 'undefined' ? window : this);
