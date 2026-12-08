/* kintai-allow.js — 勤怠の「手当の自動の数え」の純関数（2026-12-08 新設・本人指示「カスタム項目で手当を付与」）
 *
 * ・DOM に触れない・通信しない。勤怠の計算（kintai-calc.js）の数え方は変えない（computeMonth の日の行と塊を読むだけ）
 * ・手当は7つ（code は固定）。単価・使うかは設定（kintai_settings.config）の鍵 allowItems、早出・遅出の境目は allowEarly・allowLate、
 *   人ごとの扱い（対象外・夜勤専従・日曜の数え方・通勤の距離）は allowStaff に置く（管理者だけが設定のタブで直す）
 *     night     夜勤手当        1回 × 単価   … 働いた夜勤の塊（kintai-calc の nightShiftCount と同じ数え方）。夜勤専従・対象外の人は数えない
 *     hayaoso   早遅手当        1回 × 単価   … 夜勤でない働いた塊のうち、開始が早出の境目（既定 7:00）以前のもの・終わりが遅出の境目（既定 21:00）以後のものを1回ずつ。
 *                                               1つの塊が両方に当たれば2回（7時〜21時の勤務は早出と遅出の両方の2時間がある）。
 *                                               その日に「早遅手当なし」の印（補助項目 hayaoso_off）がある日は数えない（入職直後の同行など）
 *     commute   通勤手当        出勤日数 × 距離（km・1日分）× 単価（円/km）… 出勤日数は実際に働いた日（有給だけの日は数えない）。距離が無い人は回数だけ
 *     newyear   年末年始出勤    1日 × 単価   … 12/31・1/1・1/2・1/3 に働いた日
 *     sunday    日曜出勤        1日 × 単価   … 日曜日に働いた日（日曜の数え方が「日数」の人＝既定は社員）
 *     sunday_h  日曜出勤（時間） 時間 × 単価 … 日曜日の実働の分（日曜の数え方が「時間」の人＝既定はパート・臨時）。円未満は月の合計で切り上げ
 *     dist      移動距離        km × 単価    … 補助項目 dist（移動距離・km）の月の合計。円未満は切り上げ
 *   日付は勤務の日（塊の work_date＝夜勤は入りの日）で数える。
 * ・締める時は人ごとの結果（allow）と、その時の入力（早遅手当なしの日・移動距離の合計）と設定を控え（snapshot）に固める。
 *   給与は控えの額を払い、確かめでは数え直した額と比べる（固めた入力で数え直す＝補助項目を読み直さない）
 * ・freee から月の集計を取り込んだ人は日の打刻が無いので数えない（imported の印と知らせ）
 * ★職員の名前は持たない（staff_id だけ）。金額は円の整数。仮置き: 境目・数え方の細部（反証レビューと freee との突き合わせで確かめる）
 */
(function (root) {
  'use strict';
  var MIN = 60000, DAY = 86400000, JST = 9 * 3600000;
  var ITEMS = [
    { code: 'night', name: '夜勤手当', unit: '回', rate: 5000, per: '1回' },
    { code: 'hayaoso', name: '早遅手当', unit: '回', rate: 300, per: '1回' },
    { code: 'commute', name: '通勤手当', unit: '日', rate: 10, per: '1km' },
    { code: 'newyear', name: '年末年始出勤', unit: '日', rate: 2000, per: '1日' },
    { code: 'sunday', name: '日曜出勤', unit: '日', rate: 300, per: '1日' },
    { code: 'sunday_h', name: '日曜出勤（時間）', unit: '分', rate: 40, per: '1時間' },
    { code: 'dist', name: '移動距離', unit: 'km', rate: 10, per: '1km' }
  ];
  var CODES = ITEMS.map(function (x) { return x.code; });
  var OFF_CODE = 'hayaoso_off', DIST_CODE = 'dist';
  /* 早遅手当なしの印を入れる補助項目（設定 extraItems に足す・DB 統合 0127 が code を確かめるため） */
  var OFF_ITEM = { code: OFF_CODE, name: '早遅手当なし', kind: 'count', unit: '', decimals: 0, active: true };
  var RATE_MAX = 100000, KM_MAX = 999.9, STAFF_MAX = 300;
  var EARLY_DEF = 7 * 60, LATE_DEF = 21 * 60;
  var NEWYEAR = ['12-31', '01-01', '01-02', '01-03'];
  var SUNDAY_MODES = ['day', 'hour', 'off'];

  function dict() { return Object.create(null); }
  var own = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }
  function hm(s) { var m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s == null ? '' : s)); return m ? +m[1] * 60 + +m[2] : null; }
  function hmText(n) { return Math.floor(n / 60) + ':' + ('0' + (n % 60)).slice(-2); }
  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function dowOf(date) { return new Date(Date.parse(date + 'T12:00:00Z')).getUTCDay(); }
  function minOfDay(ms) { return Math.floor((((ms + JST) % DAY) + DAY) % DAY / MIN); }
  function dayNo(ms) { return Math.floor((ms + JST) / DAY); }

  /* 設定の掃除（壊れた値は既定に戻す・知らない code は捨てる）。返す: { items:[{code,name,rate,active}], early, late, staff:{ sid:{none,nightOnly,sunday,km} } } */
  function cleanConfig(config) {
    var c = isObj(config) ? config : {};
    var raw = Array.isArray(c.allowItems) ? c.allowItems : [], by = dict();
    raw.forEach(function (x) { if (isObj(x) && typeof x.code === 'string' && CODES.indexOf(x.code) >= 0 && !by[x.code]) by[x.code] = x; });
    var items = ITEMS.map(function (d) {
      var x = by[d.code] || {}, rate = isInt(x.rate) && x.rate >= 0 && x.rate <= RATE_MAX ? x.rate : d.rate;
      return { code: d.code, name: d.name, rate: rate, active: x.active !== false };
    });
    var early = hm(c.allowEarly), late = hm(c.allowLate);
    var staff = dict(), st = isObj(c.allowStaff) ? c.allowStaff : {}, n = 0;
    Object.keys(st).forEach(function (sid) {
      if (n >= STAFF_MAX || !/^[A-Za-z0-9_:.-]{1,60}$/.test(sid) || !isObj(st[sid])) return;
      var s = st[sid], o = {};
      if (s.none === true) o.none = true;
      if (s.nightOnly === true) o.nightOnly = true;
      if (SUNDAY_MODES.indexOf(s.sunday) >= 0) o.sunday = s.sunday;
      if (typeof s.km === 'number' && isFinite(s.km) && s.km > 0 && s.km <= KM_MAX && Math.round(s.km * 10) === s.km * 10) o.km = s.km;
      if (Object.keys(o).length) { staff[sid] = o; n++; }
    });
    return { items: items, early: early == null ? EARLY_DEF : early, late: late == null ? LATE_DEF : late, staff: staff };
  }
  /* 設定へ書き戻す形（今の設定の他の鍵は呼ぶ側が残す）。cfg は cleanConfig の形 */
  function toConfig(cfg) {
    var staff = {};
    Object.keys(cfg.staff || {}).sort().forEach(function (sid) { staff[sid] = cfg.staff[sid]; });
    return { allowItems: cfg.items.map(function (x) { return { code: x.code, rate: x.rate, active: x.active }; }),
      allowEarly: hmText(cfg.early), allowLate: hmText(cfg.late), allowStaff: staff };
  }
  function itemOf(code) { for (var i = 0; i < ITEMS.length; i++) if (ITEMS[i].code === code) return ITEMS[i]; return null; }
  /* 日曜の数え方（人ごとの設定 → 無ければ雇用区分: パート・臨時は時間、ほかは日数） */
  function sundayMode(staff, s) {
    if (s && s.sunday) return s.sunday;
    var e = staff && staff.employment;
    return e === 'part' || e === 'temp' ? 'hour' : 'day';
  }
  /* 塊の時刻（予定があれば予定・無ければ数えた時刻） */
  function spanOf(b) {
    var s = b.sched && b.schedStart != null ? b.schedStart : b.countStart, e = b.sched && b.schedEnd != null ? b.schedEnd : b.countEnd;
    return s != null && e != null && e > s ? { s: s, e: e } : null;
  }
  /* 塊の早出・遅出（0〜2）: 夜勤でない・働いた塊だけ */
  function hayaosoOf(b, cfg) {
    if (!b || b.night || !(b.workMin > 0)) return { early: 0, late: 0 };
    var sp = spanOf(b); if (!sp) return { early: 0, late: 0 };
    var early = minOfDay(sp.s) <= cfg.early ? 1 : 0;
    var late = dayNo(sp.e) > dayNo(sp.s) || minOfDay(sp.e) >= cfg.late ? 1 : 0;
    return { early: early, late: late };
  }

  /* 1人分を数える。person は computeMonth の people[i]（staff・days・sum）。inputs は { offDates:[日付], distKm:数 }（締めた控えから数え直す時もこの形）。
     返す: { imported, items:{ code:{ qty, unit, amt } }（数が0の項目は持たない）, total, offDates, distKm, notes:[], days:{ 日付:{ hayaoso, sunday, newyear, sundayMin, off } } } */
  function personAllow(person, cfgRaw, inputs) {
    var cfg = isObj(cfgRaw) && Array.isArray(cfgRaw.items) ? cfgRaw : cleanConfig(cfgRaw);
    var staff = (person && person.staff) || {}, sid = staff.staff_id, s = (sid && own(cfg.staff, sid)) ? cfg.staff[sid] : {};
    var off = dict(); (inputs && Array.isArray(inputs.offDates) ? inputs.offDates : []).forEach(function (d) { if (isDate(d)) off[d] = 1; });
    var distKm = inputs && typeof inputs.distKm === 'number' && isFinite(inputs.distKm) && inputs.distKm > 0 ? Math.round(inputs.distKm * 100) / 100 : 0;
    var out = { imported: false, items: {}, total: 0, offDates: Object.keys(off).sort(), distKm: distKm, notes: [], days: {} };
    if (person && person.sum && person.sum.imported) { out.imported = true; out.notes.push('freee から月の集計を取り込んだ人は、手当を自動で数えません'); return out; }
    if (s.none) { out.notes.push('手当の対象外の人です'); return out; }
    var act = dict(), rate = dict();
    cfg.items.forEach(function (x) { act[x.code] = x.active; rate[x.code] = x.rate; });
    var q = { night: 0, hayaoso: 0, commute: 0, newyear: 0, sunday: 0, sunday_h: 0 }, smode = sundayMode(staff, s);
    var days = (person && Array.isArray(person.days)) ? person.days : [];
    for (var i = 0; i < days.length; i++) {
      var d = days[i]; if (!d || !isDate(d.date)) continue;
      var bl = Array.isArray(d.blocks) ? d.blocks : [], worked = d.workMin > 0, dm = { hayaoso: 0, sunday: 0, newyear: 0, sundayMin: 0, off: !!off[d.date] };
      for (var j = 0; j < bl.length; j++) {
        var b = bl[j];
        if (b && b.night && b.workMin > 0) q.night++;
        var ho = hayaosoOf(b, cfg); dm.hayaoso += ho.early + ho.late;
      }
      if (dm.off) dm.hayaoso = 0;
      q.hayaoso += dm.hayaoso;
      if (worked) {
        q.commute++;
        if (NEWYEAR.indexOf(d.date.slice(5)) >= 0) { dm.newyear = 1; q.newyear++; }
        if (dowOf(d.date) === 0) {
          if (smode === 'day') { dm.sunday = 1; q.sunday++; }
          else if (smode === 'hour') { dm.sundayMin = d.workMin; q.sunday_h += d.workMin; }
        }
      }
      if (dm.hayaoso || dm.sunday || dm.newyear || dm.sundayMin || dm.off) out.days[d.date] = dm;
    }
    if (s.nightOnly) q.night = 0;
    function put(code, qty, unit, amt) { if (!act[code] || !(qty > 0)) return; out.items[code] = { qty: qty, unit: unit, amt: amt }; out.total += amt; }
    put('night', q.night, rate.night, q.night * rate.night);
    put('hayaoso', q.hayaoso, rate.hayaoso, q.hayaoso * rate.hayaoso);
    /* 通勤: 1日の額＝距離×単価（円未満は四捨五入・1日ごと）× 出勤日数。距離が無い人は回数だけ出し、額は 0（給与の今の通勤手当を使う人） */
    if (act.commute && q.commute > 0) {
      var perDay = s.km ? Math.round(s.km * rate.commute) : 0;
      out.items.commute = { qty: q.commute, unit: perDay, amt: perDay * q.commute, km: s.km || null };
      out.total += perDay * q.commute;
      if (!s.km) out.notes.push('通勤の距離が未設定のため、通勤手当は回数だけです');
    }
    put('newyear', q.newyear, rate.newyear, q.newyear * rate.newyear);
    put('sunday', q.sunday, rate.sunday, q.sunday * rate.sunday);
    put('sunday_h', q.sunday_h, rate.sunday_h, Math.ceil(q.sunday_h * rate.sunday_h / 60));
    put('dist', distKm, rate.dist, Math.ceil(Math.round(distKm * rate.dist * 100) / 100));
    if (s.nightOnly) out.notes.push('夜勤専従の人なので、夜勤手当は数えません');
    return out;
  }
  /* 補助項目の行（kintai_extras_get の rows）から人ごとの入力を作る: { sid:{ offDates, distKm } }。取り消した行・形の違う行は数えない */
  function inputsFromExtras(rows, period) {
    var by = dict();
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || r.voided_at || typeof r.staff_id !== 'string' || !isDate(r.date)) return;
      if (period && (r.date < period.from || r.date > period.to)) return;
      var o = by[r.staff_id] || (by[r.staff_id] = { offDates: [], distKm: 0 }), n = Number(r.qty);
      if (r.code === OFF_CODE && isFinite(n) && n > 0 && o.offDates.indexOf(r.date) < 0) o.offDates.push(r.date);
      if (r.code === DIST_CODE && isFinite(n) && n > 0) o.distKm = Math.round((o.distKm + n) * 100) / 100;
    });
    Object.keys(by).forEach(function (k) { by[k].offDates.sort(); });
    return by;
  }
  /* 月の全員分。返す: { cfg, people:{ sid: personAllow の結果 } } */
  function monthAllow(month, config, extrasRows) {
    var cfg = cleanConfig(config), inp = inputsFromExtras(extrasRows, month && month.period), people = dict();
    ((month && month.people) || []).forEach(function (p) {
      var sid = p && p.staff && p.staff.staff_id; if (typeof sid !== 'string') return;
      people[sid] = personAllow(p, cfg, own(inp, sid) ? inp[sid] : null);
    });
    return { cfg: cfg, people: people };
  }
  /* 締めの控えに固める: snapshot（kintai-calc の snapshotOf の結果）の rows に allow を足し、上に allowCfg を足す（元の鍵は変えない） */
  function stamp(snapshot, res) {
    if (!snapshot || !Array.isArray(snapshot.rows) || !res) return snapshot;
    snapshot.allowCfg = toConfig(res.cfg);
    snapshot.rows.forEach(function (r) {
      var a = r && res.people[r.staff_id]; if (!a) return;
      r.allow = { imported: a.imported, items: a.items, total: a.total, offDates: a.offDates, distKm: a.distKm };
    });
    return snapshot;
  }
  /* 控えの1行の allow（給与が読む）を確かめて写す。形が違えば null（＝給与は手当を払わず知らせる） */
  function readRow(row) {
    var a = row && row.allow; if (!isObj(a) || !isObj(a.items)) return null;
    var items = {}, total = 0;
    for (var k in a.items) {
      if (!own(a.items, k) || CODES.indexOf(k) < 0) continue;
      var x = a.items[k]; if (!isObj(x)) return null;
      if (!(typeof x.qty === 'number' && isFinite(x.qty) && x.qty >= 0) || !isInt(x.amt) || x.amt < 0) return null;
      items[k] = { qty: x.qty, unit: typeof x.unit === 'number' ? x.unit : null, amt: x.amt };
      total += x.amt;
    }
    return { imported: a.imported === true, items: items, total: total };
  }
  /* 控えの行と、数え直した人（computeMonth の people[i]）を比べる。控えの入力（早遅手当なしの日・移動距離）と設定で数え直す。返す: true＝同じ */
  function sameAsSnapshot(row, person, snapCfg) {
    var a = row && row.allow; if (!isObj(a)) return true;   /* この版より前の控え（手当なし）は比べない */
    var re = personAllow(person, cleanConfig(snapCfg), { offDates: a.offDates, distKm: a.distKm });
    var x = readRow(row); if (!x) return false;
    if (x.imported !== re.imported) return false;
    var ka = Object.keys(x.items).sort(), kb = Object.keys(re.items).sort();
    if (ka.join(',') !== kb.join(',')) return false;
    for (var i = 0; i < ka.length; i++) if (x.items[ka[i]].qty !== re.items[ka[i]].qty || x.items[ka[i]].amt !== re.items[ka[i]].amt) return false;
    return true;
  }
  /* 補助項目の定義（extraItems）に「早遅手当なし」を足した形（無ければ今の一覧か初期の一覧に足す）。既にあれば null（足さなくてよい） */
  function withOffItem(extraItems, defaults) {
    var list = Array.isArray(extraItems) ? extraItems.slice() : (Array.isArray(defaults) ? defaults.slice() : []);
    for (var i = 0; i < list.length; i++) {
      if (!list[i] || list[i].code !== OFF_CODE) continue;
      if (list[i].active !== false && list[i].kind === 'count') return null;
      list[i] = Object.assign({}, OFF_ITEM);   /* 止めてある・形が違う時は使える形に戻す（DB が印を受けないため） */
      return list;
    }
    list.push(Object.assign({}, OFF_ITEM));
    return list;
  }

  var api = { ITEMS: ITEMS, CODES: CODES, OFF_CODE: OFF_CODE, OFF_ITEM: OFF_ITEM, DIST_CODE: DIST_CODE, EARLY_DEF: EARLY_DEF, LATE_DEF: LATE_DEF,
    SUNDAY_MODES: SUNDAY_MODES, RATE_MAX: RATE_MAX, KM_MAX: KM_MAX,
    cleanConfig: cleanConfig, toConfig: toConfig, itemOf: itemOf, sundayMode: sundayMode, hayaosoOf: hayaosoOf, hm: hm, hmText: hmText,
    personAllow: personAllow, inputsFromExtras: inputsFromExtras, monthAllow: monthAllow, stamp: stamp, readRow: readRow, sameAsSnapshot: sameAsSnapshot, withOffItem: withOffItem };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.KintaiAllow = api;
})(typeof window !== 'undefined' ? window : null);
