/* kintai-calc.js — 勤怠管理の純関数（2026-11-18 新設・凍結仕様 ~/Claude/Work/勤怠管理アプリ/ROOT.md v1）
 * ════════════════════════════════════════════════════════════════
 * ・シフト（勤務表の記号）→ 予定の行、打刻の組み、予定との突き合わせ、丸め、集計、給与向け CSV を作る
 * ・画面（kintai.html）とは通信も DOM も持たない。試験は check/unit/kintai_calc_test.js
 * ・時刻は全部「1970年からのミリ秒」で扱い、日付・深夜の判定は日本時間（+09:00 固定・夏時間なし）
 * ・生の打刻は変えない。丸めは「数えた時刻」として別に出す（画面は生の打刻と並べて見せる）
 * ・丸めの決まり（代表者の依頼 2026-11-18）:
 *     予定より早い出勤 → 予定の開始から数える（早出を認めた日は打刻どおり）
 *     予定より遅い退勤 → 予定の終わりまで数える（残業を認めた日は打刻どおり）
 *     遅刻・早退・予定の無い勤務は打刻どおり（1日単位の切り捨てはしない・基発150号）
 *     境目（既定30分）以上ずれた打刻は「要確認」に出し、事務所が早出・残業を認めるかを決める
 *     ＝終業後・始業前に実際に働いた時間を黙って切り捨てないための口（厚労省ガイドライン）
 * ・氏名・番号などの個人情報をこのファイルに書かない（試験も架空の職員だけ）
 */
(function (root) {
  'use strict';
  var Sym = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./shift-symbols.js') : root.ShiftSymbols;

  var MIN = 60000, HOUR = 3600000, DAY = 86400000, JST = 9 * HOUR, DUP_MS = 10 * MIN, FIT_MS = 4 * HOUR;
  /* v2: 予定の開始からこの分を過ぎて打刻が無ければ「まだ出勤していません」（設定にしない固定値）。
     予定の無い勤務は出勤からこの時間までを「勤務中」とみなす */
  var NOT_IN_GRACE_MIN = 15, WORKING_NO_SCHED_MS = 16 * HOUR, SPLIT_NEAR_MS = 30 * MIN;
  /* 数えられる組（出勤と退勤がそろった組・分割の予定を1組で通した日の片方＝予定の境目で閉じる組） */
  function fullPair(pp) { return (pp.in || pp.splitStart != null) && (pp.out || pp.splitEnd != null); }

  var LH_WEEK = 'week';   /* 法定休日の週の決まり（代表者の決定 2026-11-25） */
  var DEFAULTS = {
    breakThresholdH: 6, breakH: 1, nightBreakH: 2,
    earlyAlertMin: 30, overtimeAlertMin: 30,
    noScheduleUnit: 1,
    variableMonth: true,
    monthRound30: false,
    overtimeMonthWarnH: 45,
    weekStartDow: 0,        // 週40時間を数える週の始まり（0=日曜・就業規則に定めが無ければ日曜）
    csvTime: 'hmm',
    legal_holiday: null,    // 法定休日の曜日（null＝決めない／0=日曜〜6=土曜・v2 2026-11-19。キーは凍結仕様どおりの名前）／'week'＝週の決まり（月曜〜日曜の週に休みが1日も無い時だけ、その週の最後の勤務日・代表者の決定 2026-11-25）
    close_day: 0,           // 締め日（0＝月末・1〜28・0101）。期間そのものは DB が決める（計算は渡された期間を使う）。設定の保存でこの値を落とさないために持つ
    /* v5 段4（2026-11-20）: どれも既定は今の動きと同じ（丸めなし・時間単位の有休を使わない） */
    roundUnitMin: 1,        // 丸めの単位（1・5・10・15・30分）。働いた人に有利な向きだけに効かせる（遅刻の出勤は切り捨て・早退の退勤と認めた残業の終わりは切り上げ）
    hourlyPaidLeave: false, // 時間単位の有休を使うか（年5日分まで・労基法39条4項の労使協定がある時だけ）
    dayHours: 8             // 1日の所定の時間（時間単位の有休の1日の換算・特別休暇の1日の時間。1時間に満たない端数は切り上げて持つ）
  };
  /* noScheduleUnit は 1 に固定（15分などで丸めると1日ごとの切り捨てになり基発150号に反する・反証レビュー指摘10） */
  var NUM_KEYS = { breakThresholdH: [0, 24], breakH: [0, 8], nightBreakH: [0, 8], earlyAlertMin: [0, 600],
    overtimeAlertMin: [0, 600], overtimeMonthWarnH: [0, 200], weekStartDow: [0, 6], dayHours: [1, 24] };
  var ROUND_UNITS = [1, 5, 10, 15, 30];
  /* 認めた残業の日ごとの切り捨ての単位（設定の鍵 otFloorMin・0＝切り捨てない＝既定。代表者の決定 2026-12-18「freee に合わせる」）。
     予定の終わりの後に認めた残業（打刻どおり・この時刻まで）を、1日ごとにこの単位で切り捨てる（freee 勤怠管理Plus と同じ）。
     切り捨てた分は払わない数え方になる（基発150号の「日ごとに切り捨てない」と違う・代表者が決めた）。鍵の無い時は今と1バイトも変えない */
  var OT_FLOOR_UNITS = [0, 15, 30];
  /* v5 段4: 休暇の種類（DB の kintai_absences.kind）と、特別休暇の種類の初めの一覧（設定の leaveTypes が無い時・仮置き） */
  var ABS_KINDS = ['hourly_paid', 'special', 'comp', 'swap'];
  var LEAVE_TYPES_DEFAULT = [{ code: 'keicho', name: '慶弔', paid: true }, { code: 'summer', name: '夏季', paid: true }, { code: 'other', name: 'その他', paid: false }];
  var LEAVE_TYPES_MAX = 20;
  /* 特別休暇の種類の一覧の確かめ: code（英数字・_・- の1〜20字・重ならない）・name（1〜20字）・paid（真偽）の行だけを残す（最大20種類）。配列でなければ null */
  function cleanLeaveTypes(v) {
    if (!Array.isArray(v)) return null;
    var out = [], seen = {};
    for (var i = 0; i < v.length && out.length < LEAVE_TYPES_MAX; i++) {
      var x = v[i];
      if (!x || typeof x !== 'object' || typeof x.code !== 'string' || !/^[A-Za-z0-9_-]{1,20}$/.test(x.code) || seen[x.code]) continue;
      var nm = typeof x.name === 'string' ? x.name.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
      if (!nm || nm.length > 20 || typeof x.paid !== 'boolean') continue;
      seen[x.code] = 1;
      out.push({ code: x.code, name: nm, paid: x.paid });
    }
    return out;
  }
  /* 今の設定で使う特別休暇の種類（設定に無い時は初めの一覧） */
  function leaveTypesOf(cfg) { var l = cfg && cleanLeaveTypes(cfg.leaveTypes); return l || LEAVE_TYPES_DEFAULT.map(function (x) { return { code: x.code, name: x.name, paid: x.paid }; }); }

  /* 設定を既定で埋める（壊れた値・範囲外は既定へ戻す＝起動不能にしない） */
  function fillConfig(c) {
    var out = {}, k;
    for (k in DEFAULTS) out[k] = DEFAULTS[k];
    if (!c || typeof c !== 'object') return out;
    for (k in NUM_KEYS) {
      var v = c[k];
      if (typeof v === 'number' && isFinite(v) && v >= NUM_KEYS[k][0] && v <= NUM_KEYS[k][1]) out[k] = v;
    }
    out.weekStartDow = Math.round(out.weekStartDow);
    if (typeof c.variableMonth === 'boolean') out.variableMonth = c.variableMonth;
    if (typeof c.monthRound30 === 'boolean') out.monthRound30 = c.monthRound30;
    if (c.frameSched === true) out.frameSched = true;   /* 2026-12-19: 変形の総枠を、予定の実働の合計と法定の総枠の多い方にする（真偽の true の時だけ鍵を作る） */
    if (c.csvTime === 'hmm' || c.csvTime === 'dec') out.csvTime = c.csvTime;
    var lh = checkLegalHoliday(c.legal_holiday);
    if (lh.ok) out.legal_holiday = lh.value;
    if (typeof c.close_day === 'number' && c.close_day >= 0 && c.close_day <= 28 && Math.floor(c.close_day) === c.close_day) out.close_day = c.close_day;
    /* v5 段3: 36協定の設定（中身は kintai-36.js の fillAgreement が確かめる）。ここでは落とさずに写すだけ。無い時は鍵を作らない（今の出力と1バイトも変えない） */
    if (c.agreement36 && typeof c.agreement36 === 'object' && !Array.isArray(c.agreement36)) { var a36 = {}; for (k in c.agreement36) a36[k] = c.agreement36[k]; out.agreement36 = a36; }
    /* v5 段4: 丸めの単位・時間単位の有休・1日の所定の時間（整数の時間に切り上げる）。特別休暇の種類の一覧は、配列の時だけ確かめた行を写す（無い時は鍵を作らない） */
    if (ROUND_UNITS.indexOf(c.roundUnitMin) >= 0) out.roundUnitMin = c.roundUnitMin;
    if (c.otFloorMin === 15 || c.otFloorMin === 30) out.otFloorMin = c.otFloorMin;   /* 切り捨てる時だけ鍵を作る（0・無い時は作らない） */
    var ofs = cleanOtFloorStaff(c.otFloorStaff);   /* 人ごとの切り捨て（全体の設定より先・0＝その人は切り捨てない） */
    if (ofs) out.otFloorStaff = ofs;
    if (typeof c.hourlyPaidLeave === 'boolean') out.hourlyPaidLeave = c.hourlyPaidLeave;
    out.dayHours = Math.ceil(out.dayHours);
    var lt = cleanLeaveTypes(c.leaveTypes);
    if (lt) out.leaveTypes = lt;
    /* 人ごとの休憩（2026-12-09 本人指示「休憩が2時間の場合は本人希望のため7時間」・仮置き）: 本人の希望で休憩を長く取る職員の、
       夜勤でない勤務の休憩の分（{ 職員ID: 0〜480 の整数 }）。予定の休憩・シフトの休憩の決まりの代わりに使い、6時間を超える時だけ引くのは同じ。
       無い時は鍵を作らない（今の出力と1バイトも変えない） */
    var sb = cleanStaffBreak(c.staffBreak);
    if (sb) out.staffBreak = sb;
    /* 予定を使わず打刻どおりに数える人（2026-12-20・訪問ごとに打刻する時給の人・仮置き）: { 職員ID: true }。無い時は鍵を作らない（今の出力と1バイトも変えない） */
    var fs0 = cleanFreeStaff(c.freeStaff);
    if (fs0) out.freeStaff = fs0;
    /* v6（2026-11-24）: 休憩を打刻で数える（真偽・無い時は false と同じ）。true の時だけ鍵を作る（無い・false の施設は今の出力と1バイトも変えない＝締めの控えの config も同じ） */
    if (c.breakPunch === true) out.breakPunch = true;
    return out;
  }
  /* 予定を使わず打刻どおりに数える人の確かめ: 職員ID（人ごとの休憩と同じ形）で値が true の鍵だけを残す（最大100人）。1人もいなければ null */
  function cleanFreeStaff(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    var out = {}, n = 0;
    for (var k in v) {
      if (!Object.prototype.hasOwnProperty.call(v, k) || n >= STAFF_BREAK_N) continue;
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(k) || v[k] !== true) continue;
      out[k] = true; n++;
    }
    return n ? out : null;
  }
  var STAFF_BREAK_MAX = 480, STAFF_BREAK_N = 100;
  /* 人ごとの休憩の確かめ: 職員ID（英数字・_・- の1〜40字）と 0〜480 の整数の分だけを残す（最大100人）。1人もいなければ null */
  /* 人ごとの認めた残業の切り捨て { 職員ID: 0|15|30 }（freee では雇用区分ごとに違うため・代表者の決定 2026-12-18）。形の違う値は捨てる */
  function cleanOtFloorStaff(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    var out = {}, n = 0;
    for (var k in v) {
      if (!Object.prototype.hasOwnProperty.call(v, k) || n >= STAFF_BREAK_N) continue;
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(k) || OT_FLOOR_UNITS.indexOf(v[k]) < 0) continue;
      out[k] = v[k]; n++;
    }
    return n ? out : null;
  }
  function cleanStaffBreak(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    var out = {}, n = 0;
    for (var k in v) {
      if (!Object.prototype.hasOwnProperty.call(v, k) || n >= STAFF_BREAK_N) continue;
      var m = v[k];
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(k) || typeof m !== 'number' || !isFinite(m) || Math.floor(m) !== m || m < 0 || m > STAFF_BREAK_MAX) continue;
      out[k] = m; n++;
    }
    return n ? out : null;
  }
  /* 法定休日の設定の確かめ（v2）: null・undefined・'' は「決めない」、0〜6 の整数（または '0'〜'6'）は曜日、'week' は週の決まり（2026-11-25）。
   * 返す: { ok, value:null|0〜6|'week' } （ok=false の時 value は null＝決めないに戻す） */
  function checkLegalHoliday(v) {
    if (v == null || v === '') return { ok: true, value: null };
    if (v === LH_WEEK) return { ok: true, value: LH_WEEK };
    if (typeof v === 'string' && /^[0-6]$/.test(v)) return { ok: true, value: +v };
    if (typeof v === 'number' && v >= 0 && v <= 6 && Math.floor(v) === v) return { ok: true, value: v };
    return { ok: false, value: null };
  }

  /* ── 日付と時刻 ── */
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  /* 従業員コード: シフトアプリの freee の欄の「A001」の形は、A を抜いた4桁（0001）にして送る（2026-11-20 代表者の指示・統合 0108 の kintai_emp_norm と同じ決まり。
     DB でも同じ形にそろえるが、送る前にそろえないと取り込みのたびに全員の行を書き直す）。ほかの形は変えない */
  function empNorm(c) { return /^A[0-9]{1,4}$/.test(c) ? ('0000' + c.slice(1)).slice(-4) : c; }
  function isYm(ym) { return typeof ym === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym); }
  function daysIn(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
  function nextYm(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) + 1; if (m > 12) { m = 1; y++; } return y + '-' + pad(m); }
  function prevYm(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1; if (m < 1) { m = 12; y--; } return y + '-' + pad(m); }
  function dateOf(ym, d) { return ym + '-' + pad(d); }
  /* その日（日本時間）の 0:00 から min 分後のミリ秒 */
  function jstMs(date, min) { return Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - JST + (min || 0) * MIN; }
  function jstDate(ms) { var d = new Date(ms + JST); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function jstHM(ms) { if (ms == null) return ''; var d = new Date(ms + JST); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()); }
  function addDays(date, n) { return jstDate(jstMs(date, 0) + n * DAY + HOUR); }
  function iso(ms) { var d = new Date(ms + JST); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':00+09:00'; }
  function toMs(v) { if (v == null || v === '') return null; if (typeof v === 'number') return v; var t = Date.parse(v); return isNaN(t) ? null : t; }
  function fmtMin(m, mode) {
    m = Math.round(m || 0);
    if (mode === 'dec') return (m / 60).toFixed(2);
    var neg = m < 0; m = Math.abs(m);
    return (neg ? '-' : '') + Math.floor(m / 60) + ':' + pad(m % 60);
  }
  function overlap(a0, a1, b0, b1) { var s = Math.max(a0, b0), e = Math.min(a1, b1); return e > s ? e - s : 0; }
  /* 22:00〜翌5:00 と [s,e) の重なり（分） */
  function nightMinutes(s, e) {
    if (s == null || e == null || e <= s) return 0;
    var total = 0, d = addDays(jstDate(s), -1), last = jstDate(e);
    for (var i = 0; i < 4; i++) {
      total += overlap(s, e, jstMs(d, 22 * 60), jstMs(d, 29 * 60));
      if (d === last) break;
      d = addDays(d, 1);
    }
    return Math.round(total / MIN);
  }

  var DIV_OFFICE = { '施設': 'facility', '訪問': 'visit', '通所': 'day' };
  var OFFICE_DIV = { facility: '施設', visit: '訪問', day: '通所' };

  /* シフトの職員を勤怠の名簿に出すか（勤務表・ワークスケジュールと同じ条件） */
  function staffVisible(st, ym) {
    if (!st || typeof st.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(st.id)) return false;
    if (st.active === false) return false;
    if (st.status === '休職' || st.status === '非表示') return false;
    if (st.retireMonth && isYm(st.retireMonth) && ym > st.retireMonth) return false;
    return true;
  }

  function cellOf(cells, d) {
    if (!cells) return '';
    var v = cells[String(d)];
    if (v == null) v = cells[pad(d)];
    return v == null ? '' : String(v);
  }

  /* 夜勤専従の職員か（シフト作成の職員の区分） */
  function isNightStaff(st) { return !!st && st.group === 'night'; }
  /* 夜勤専従の人の、夜勤を有給で休んだ明けの日の「有)」を、入りの日の有休に置き直す表（本人指示 2026-12-31・シフトの書き方は変えない）。
     返す: { 日: 1 }（その日の「有)」を前の日の有休にする。nd+1 は翌月の1日＝この月の末日の有休になる）
     ・前の日に勤務・夜勤の入り・別の有休がある時（同じ夜を二重に書いた時）は動かさない（同じ日に重なると有休が半日や1回に減るため）
     ・月の1日の「有)」は、前の月の末日の有休として前の月の取り込みが作る（夜勤の上がりと同じく翌月の予定 nextPlan を読む）。動かすかは、前の月の予定 prevPlan も読んで両方の月で同じに決める
     prevNd: 前の月の日数（前の月の予定が無い＝0・この月の1日の「有)」はその日のまま／分からない＝null・必ず動かす） */
  function nightPaidMoves(sources, nd, symbols, prevNd) {
    function dayOf(d) {
      var o = { busy: false, head: false };
      sources.forEach(function (src) {
        var raw = d < 1 ? cellOf(src.prevCells, d + prevNd) : d <= nd ? cellOf(src.cells, d) : cellOf(src.nextCells, 1);
        if (!raw) return;
        var p = Sym.parseCell(raw, symbols);
        p.parts.forEach(function (x, k) {
          if (paidHead(p, k)) o.head = true;
          else if (x.kind === 'work' || x.kind === 'nightIn' || x.kind === 'paidOff') o.busy = true;
        });
      });
      return o;
    }
    var mv = {}, prev = null, d0 = 1 - (prevNd || 0);
    for (var d = d0; d <= nd + 1; d++) {
      var c = dayOf(d);
      if (c.head && (d === d0 ? prevNd !== 0 : (!prev.busy && (!prev.head || mv[d - 1])))) mv[d] = 1;
      prev = c;
    }
    return mv;
  }
  /* マスの k 番目が、頭の「有)」（夜勤を有給で休んだ明けの印）か */
  function paidHead(p, k) { return k === 0 && !!p.offBeforeClose && p.parts[0].kind === 'paidOff'; }

  /* ── 1. シフト → 予定の行 ──
   * opts: { ym, plan, nextPlan, prevPlan（前の月の予定・無い月は null・分からない時は省く＝夜勤専従の有休の月またぎだけに使う）, staff:[シフトの職員], symbols, settings:シフトの settings }
   * 返す: { rows:[kintai_schedule の行], staff:[kintai_staff_sync の行], warnings:[{staff_id,date,msg}] } */
  function buildSchedule(opts) {
    var ym = opts.ym;
    if (!isYm(ym)) throw new Error('月の形が違います');
    var plan = opts.plan || {}, next = opts.nextPlan || {};
    var symbols = (opts.symbols && opts.symbols.length) ? opts.symbols : Sym.DEFAULT_SYMBOLS;
    var ss = opts.settings || {};
    var th = typeof ss.breakThresholdH === 'number' ? ss.breakThresholdH : DEFAULTS.breakThresholdH;
    var bh = typeof ss.breakH === 'number' ? ss.breakH : DEFAULTS.breakH;
    var nbh = typeof ss.nightBreakH === 'number' ? ss.nightBreakH : DEFAULTS.nightBreakH;
    var nd = daysIn(ym), rows = [], staffOut = [], warnings = [];
    var list = opts.staff || [];
    for (var i = 0; i < list.length; i++) {
      var st = list[i];
      if (!staffVisible(st, ym)) continue;
      var mainDiv = DIV_OFFICE[st.mainDivision] ? st.mainDivision : '施設';
      var so = { staff_id: st.id, name: String(st.name || '').slice(0, 60) || st.id, office: DIV_OFFICE[mainDiv],
        employment: st.employment ? String(st.employment).slice(0, 20) : null, active: true };
      /* シフトに従業員コードの無い人は欄を送らない（DB の今の値のまま＝統合 0109 で職員No から埋めた値を取り込みのたびに消して書き直さない・2026-11-20） */
      if (st.empCode) so.emp_code = empNorm(String(st.empCode).slice(0, 20));
      staffOut.push(so);
      var sources = [{ div: mainDiv, cells: (plan.cells || {})[st.id], nextCells: (next.cells || {})[st.id] }];
      var subs = (plan.subCells || {})[st.id] || {}, nsubs = (next.subCells || {})[st.id] || {};
      for (var dv in subs) if (DIV_OFFICE[dv]) sources.push({ div: dv, cells: subs[dv], nextCells: nsubs[dv] });
      /* 夜勤専従: 翌月の1日の「有)」だけが別の区分の行にある時も落とさない */
      var npm = null;
      if (isNightStaff(st)) {
        for (var ndv in nsubs) if (DIV_OFFICE[ndv] && !(ndv in subs)) sources.push({ div: ndv, cells: null, nextCells: nsubs[ndv] });
        var pp = opts.prevPlan, psubs = pp && (pp.subCells || {})[st.id] || {}, look = sources.slice();
        sources[0].prevCells = pp && (pp.cells || {})[st.id];
        for (var ls = 1; ls < sources.length; ls++) sources[ls].prevCells = psubs[sources[ls].div];
        for (var pdv in psubs) if (DIV_OFFICE[pdv] && !(pdv in subs) && !(pdv in nsubs)) look.push({ div: pdv, prevCells: psubs[pdv] });
        npm = nightPaidMoves(look, nd, symbols, pp ? daysIn(prevYm(ym)) : pp === null ? 0 : null);
      }
      var seqOf = {};
      /* 夜勤の有給「(」「有)」の前後の日の確かめ（シフトアプリと同じ文・区分の行をまとめて日ごとに見る。月の1日の前日・末日の翌日は分からないので確かめない・2026-12-01） */
      if (Sym.paidNightCheck && Sym.mergeParsed) {
        var mgd = {};
        for (var md = 1; md <= nd; md++) {
          var ml = [];
          for (var ms = 0; ms < sources.length; ms++) { var mr = cellOf(sources[ms].cells, md); ml.push(mr ? Sym.parseCell(mr, symbols) : null); }
          mgd[md] = Sym.mergeParsed(ml);
        }
        for (var cd = 1; cd <= nd; cd++) {
          var pnw = Sym.paidNightCheck(cd > 1 ? mgd[cd - 1] : undefined, mgd[cd], cd < nd ? mgd[cd + 1] : undefined);
          for (var pw = 0; pw < pnw.length; pw++) warnings.push({ staff_id: st.id, date: dateOf(ym, cd), msg: pnw[pw] });
        }
      }
      for (var d = 1; d <= nd; d++) {
        var date = dateOf(ym, d);
        for (var si = 0; si < sources.length; si++) {
          var src = sources[si], raw = cellOf(src.cells, d);
          if (!raw) continue;
          /* シフトのタイミー枠（氏名に「タイミー」を含む行）のマスの数字だけの値はデイの人数で、勤務の記号ではない。予定を作らず、記号の警告にも出さない（シフト作成 2026-12-04 本人指示） */
          /* 数えるのは通所の行だけ（シフト作成の timeeCountsRow と同じ）。ほかの行の数字は今までどおり警告 */
          if (src.div === '通所' && /タイミー/.test(String(st.name || '')) && /^[\s　]*[0-9０-９]+[\s　]*$/.test(raw)) continue;
          var p = Sym.parseCell(raw, symbols);
          if (p.error) warnings.push({ staff_id: st.id, date: date, msg: p.error });
          for (var k = 0; k < p.parts.length; k++) {
            var part = p.parts[k], row = null;
            if (part.kind === 'work' && part.startMin != null && part.endMin != null && part.endMin > part.startMin) {
              var bound = part.endMin - part.startMin;
              row = { kind: 'work', start_at: iso(jstMs(date, part.startMin)), end_at: iso(jstMs(date, part.endMin)),
                break_min: bound > th * 60 ? Math.round(bh * 60) : 0, paid_min: 0 };   /* 休憩は拘束が6時間を「超える」時だけ（実績の数え方と同じ・ちょうど6時間は引かない・本人指示 2026-12-10） */
            } else if (part.kind === 'nightIn' && part.startMin != null) {
              var nraw = d < nd ? cellOf(src.cells, d + 1) : cellOf(src.nextCells, 1);
              var endMin = null;
              if (nraw) {
                var np = Sym.parseCell(nraw, symbols);
                for (var j = 0; j < np.parts.length; j++) if (np.parts[j].kind === 'nightOut' && np.parts[j].endMin != null) { endMin = np.parts[j].endMin; break; }
              }
              if (endMin == null) {
                endMin = part.pairEndMin;
                warnings.push({ staff_id: st.id, date: date, msg: '翌日の夜勤上がりが見つからないため定時の上がりで仮に置きました' });
              }
              if (endMin == null) { warnings.push({ staff_id: st.id, date: date, msg: '夜勤の上がりの時刻が分かりません' }); continue; }
              /* 夜勤の所定は定時の上がりまで（休憩2時間で実質8時間・本人指示 2026-12-10）。定時より遅い上がりの分は予定に入れず、打刻の「数えなかった時間」として残業の確認に回す */
              if (part.pairEndMin != null && endMin > part.pairEndMin) {
                warnings.push({ staff_id: st.id, date: date, msg: '夜勤の上がりが定時より遅いため、予定は定時の上がりまでにしました（遅い分は残業として「直す」で認めてください）' });
                endMin = part.pairEndMin;
              }
              row = { kind: 'night', start_at: iso(jstMs(date, part.startMin)), end_at: iso(jstMs(date, 1440 + endMin)),
                break_min: Math.round(nbh * 60), paid_min: 0 };
            } else if (part.kind === 'paidOff') {
              if (npm && npm[d] && paidHead(p, k)) continue;   /* 夜勤専従: 入りの日（前の日）の有休にする */
              row = { kind: 'paid', start_at: null, end_at: null, break_min: 0, paid_min: Math.round((part.fixedWork || 8) * 60) };
            }
            if (!row) continue;
            seqOf[date] = (seqOf[date] || 0) + 1;
            row.staff_id = st.id; row.work_date = date; row.seq = seqOf[date];
            row.office = DIV_OFFICE[src.div]; row.symbol = String(p.norm || raw).slice(0, 40);
            rows.push(row);
          }
        }
        /* 夜勤専従: 翌日の「有)」をこの日（入りの日）の有休にする */
        if (npm && npm[d + 1]) for (var mi = 0; mi < sources.length; mi++) {
          var mraw = d < nd ? cellOf(sources[mi].cells, d + 1) : cellOf(sources[mi].nextCells, 1);
          if (!mraw) continue;
          var mp = Sym.parseCell(mraw, symbols);
          if (!mp.parts.length || !paidHead(mp, 0)) continue;
          seqOf[date] = (seqOf[date] || 0) + 1;
          rows.push({ kind: 'paid', start_at: null, end_at: null, break_min: 0, paid_min: Math.round((mp.parts[0].fixedWork || 8) * 60),
            staff_id: st.id, work_date: date, seq: seqOf[date], office: DIV_OFFICE[sources[mi].div], symbol: String((mp.offBeforeCloseCode || '有') + ')').slice(0, 40) });
        }
      }
    }
    return { rows: rows, staff: staffOut, warnings: warnings };
  }

  /* ── 2. 予定の行 → 勤務の塊（同じ人・同じ日で重なる・接する勤務を1つに） ── */
  /* edited（省略可）: 予定の手直しで休憩を入れた日 { '職員ID|日付': true }（computeMonth の opts.schedEdits から作る） */
  function blocksOf(schedRows, cfg, edited) {
    cfg = cfg || DEFAULTS;
    var by = {}, out = [], i, k;
    for (i = 0; i < schedRows.length; i++) {
      var r = schedRows[i];
      if (r.kind !== 'work' && r.kind !== 'night') continue;
      var s = toMs(r.start_at), e = toMs(r.end_at);
      if (s == null || e == null || e <= s) continue;
      var key = r.staff_id + '|' + r.work_date;
      (by[key] = by[key] || []).push({ s: s, e: e, br: Math.max(0, r.break_min || 0), office: r.office || null, night: r.kind === 'night', symbol: r.symbol || '', seq: r.seq || 0 });
    }
    for (k in by) {
      var parts = by[k].sort(function (a, b) { return a.s - b.s || a.seq - b.seq; });
      var cur = null, sid = k.split('|')[0], wd = k.split('|')[1];
      for (i = 0; i < parts.length; i++) {
        var p = parts[i];
        if (cur && p.s <= cur.end) {
          cur.end = Math.max(cur.end, p.e); cur.breakMin = Math.max(cur.breakMin, p.br); cur.night = cur.night || p.night;
          cur.members.push(p);
        } else {
          cur = { staff_id: sid, work_date: wd, start: p.s, end: p.e, breakMin: p.br, night: p.night, members: [p] };
          out.push(cur);
        }
      }
    }
    for (i = 0; i < out.length; i++) {
      var b = out[i], share = {}, sum = 0, syms = [];
      for (k = 0; k < b.members.length; k++) {
        var m = b.members[k], w = Math.max(0, (m.e - m.s) / MIN - m.br);
        if (m.office) { share[m.office] = (share[m.office] || 0) + w; sum += w; }
        if (m.symbol && syms.indexOf(m.symbol) < 0) syms.push(m.symbol);
      }
      /* 2つ以上の行をまとめた塊は、まとめた拘束で休憩を決め直す（5h＋5h が休憩0のまま・6h＋6h が120分になるのを防ぐ・指摘8） */
      if (b.members.length > 1 && !b.night && (b.end - b.start) / MIN > cfg.breakThresholdH * 60) b.breakMin = Math.max(b.breakMin, Math.round(cfg.breakH * 60));
      /* 本人の希望で休憩を長く取る人（2026-12-09 本人指示）: 予定のある夜勤でない勤務の休憩をその分にする（所定もそれに合わせて短くなる・予定の無い勤務と夜勤は変えない） */
      /* 予定の手直しで休憩を入れた日（2026-12-20）は、手直しの休憩（予定の行の break_min）を先にし、人ごとの休憩に置き換えない */
      if (!b.night && cfg.staffBreak && Object.prototype.hasOwnProperty.call(cfg.staffBreak, b.staff_id) && !(edited && edited[b.staff_id + '|' + b.work_date])) b.breakMin = (b.end - b.start) / MIN > cfg.breakThresholdH * 60 ? cfg.staffBreak[b.staff_id] : 0;
      b.schedWork = Math.max(0, Math.round((b.end - b.start) / MIN) - b.breakMin);
      b.office = b.members[0].office;
      b.officeShare = {};
      for (var o in share) b.officeShare[o] = sum > 0 ? share[o] / sum : 0;
      b.symbol = syms.join(' ');
      delete b.members;
    }
    out.sort(function (a, b) { return a.staff_id < b.staff_id ? -1 : a.staff_id > b.staff_id ? 1 : a.start - b.start; });
    return out;
  }

  /* ── 3. 打刻の組み ──
   * 取り消していない打刻を時刻順に: in で開く／開いているのに in → 前の組は退勤漏れ／開いていないのに out → 出勤漏れ
   * 開いた組から24時間を超える out は前の組に結ばない（前の組は退勤漏れ・この out は出勤漏れ） */
  function pairsOf(punches) {
    var list = [], i;
    for (i = 0; i < punches.length; i++) {
      var p = punches[i];
      if (p.voided_at) continue;
      var at = toMs(p.at);
      if (at == null || (p.kind !== 'in' && p.kind !== 'out')) continue;
      at = Math.floor(at / MIN) * MIN;   /* 秒は数えない（7:00:30 の出勤を遅刻1分にしない・指摘7） */
      list.push({ id: p.id, kind: p.kind, at: at, source: p.source || 'tablet' });
    }
    list.sort(function (a, b) { return a.at - b.at; });
    var pairs = [], open = null;
    for (i = 0; i < list.length; i++) {
      /* 出勤が開いている時に同じ分の出勤と退勤が並んだら、退勤を先にする（訪問の続けての支援で「10:30 退勤・10:30 出勤」を出勤から並べると、前の組が閉じずに2つの組が消えていた・開いていない時は今までの順のまま・2026-12-15） */
      if (open && list[i].kind === 'in') {
        for (var j = i + 1; j < list.length && list[j].at === list[i].at; j++) {
          if (list[j].kind === 'out') { var sw = list[j]; list.splice(j, 1); list.splice(i, 0, sw); break; }
        }
      }
      var q = list[i];
      var lastP = pairs.length ? pairs[pairs.length - 1] : null;
      if (q.kind === 'in') {
        if (open && q.at - open.at <= DUP_MS) continue;          /* 10分以内の二度押しの出勤は前の方だけ（指摘6） */
        if (open) pairs.push({ in: open, out: null });
        open = q;
      } else if (open && q.at - open.at <= 24 * HOUR) {
        pairs.push({ in: open, out: q }); open = null;
      } else if (!open && lastP && lastP.out && q.at - lastP.out.at <= DUP_MS) {
        lastP.out = q;                                              /* 10分以内の二度押しの退勤は後の方 */
      } else {
        if (open) { pairs.push({ in: open, out: null }); open = null; }
        pairs.push({ in: null, out: q });
      }
    }
    if (open) pairs.push({ in: open, out: null, open: true });   /* 最後に開いたままの組＝まだ勤務中かもしれない（v2） */
    return pairs;
  }

  /* 組 → いちばん合う塊（[開始-3h, 終了+3h] に入るもののうち重なり最大・片方だけの組は近い方） */
  function matchPairs(pairs, blocks) {
    var free = [], i, work = [];
    for (i = 0; i < pairs.length; i++) {
      var pp = pairs[i];
      if (pp.in && pp.out && blocks.length) {
        var fits = false;
        for (var jj = 0; jj < blocks.length; jj++) {
          var bb = blocks[jj];
          if (pp.in.at >= bb.start - FIT_MS && pp.in.at <= bb.end + FIT_MS && pp.out.at >= bb.start - FIT_MS && pp.out.at <= bb.end + FIT_MS) { fits = true; break; }
        }
        /* どの塊にも両端が入らないのに、どちらかの端は塊に近い＝退勤漏れの次の日の出勤漏れ（指摘5）。分けて合わせる。
           ただし、出勤と退勤が別の塊に入るのではなく片方の端だけが塊に入り、組の長さ（出勤から退勤まで）が16時間（予定の無い勤務を勤務中とみなす長さ）以下の時は、
           その塊の早出・残業として1組のまま（予定の終わりから4時間を超えて残った日・始まりの4時間より前に来た日を2つの組に割って実働0にしない・反証A5 2026-11-20。
           数えるのは予定までで、早出・残業の確認に出る）。16時間を超える組は今までどおり割る（退勤漏れと翌日の予定の無い勤務の出勤漏れを1勤務にしない・反証レビュー 2026-11-20・仮置き） */
        var near = false, inFit = false, outFit = false;
        for (jj = 0; jj < blocks.length && !fits; jj++) {
          var bc = blocks[jj];
          if ((pp.in.at >= bc.start - 3 * HOUR && pp.in.at <= bc.end + 3 * HOUR) || (pp.out.at >= bc.start - 3 * HOUR && pp.out.at <= bc.end + 3 * HOUR)) near = true;
          if (pp.in.at >= bc.start - FIT_MS && pp.in.at <= bc.end + FIT_MS) inFit = true;
          if (pp.out.at >= bc.start - FIT_MS && pp.out.at <= bc.end + FIT_MS) outFit = true;
        }
        /* 同じ日の分割の予定（例 7-9 と 17-21）を1組の打刻（6:31 出勤・21:10 退勤）で通した日は、
           出勤を前の塊・退勤を後ろの塊に置き、前の塊は予定の終わりまで・後ろの塊は予定の始まりから数える（間は休憩＝数えない）。
           組を割って実働0にしない（freee の打刻で検証 2026-11-25・仮置き）。間に別の塊がある時・16時間を超える組・夜勤の塊・
           出勤が前の塊の始まりから30分より後か退勤が後ろの塊の終わりの30分より前の組（塊の途中の打刻＝漏れの疑い）は今までどおり割る（反証レビュー 2026-11-25） */
        if (!fits && inFit && outFit && pp.out.at - pp.in.at <= WORKING_NO_SCHED_MS) {
          var bi = null, bo = null;
          for (jj = 0; jj < blocks.length; jj++) {
            var bd = blocks[jj];
            if (bd.night) continue;
            if (pp.in.at >= bd.start - FIT_MS && pp.in.at <= bd.start + SPLIT_NEAR_MS && (!bi || Math.abs(pp.in.at - bd.start) < Math.abs(pp.in.at - bi.start))) bi = bd;
            if (pp.out.at >= bd.end - SPLIT_NEAR_MS && pp.out.at <= bd.end + FIT_MS && (!bo || Math.abs(pp.out.at - bd.end) < Math.abs(pp.out.at - bo.end))) bo = bd;
          }
          var between = false;
          if (bi && bo) for (jj = 0; jj < blocks.length; jj++) if (blocks[jj] !== bi && blocks[jj] !== bo && blocks[jj].start >= bi.end && blocks[jj].end <= bo.start) between = true;
          if (bi && bo && bi !== bo && bi.work_date === bo.work_date && bi.end <= bo.start && !between) {
            work.push({ in: pp.in, out: null, splitEnd: bi.end, to: bi });
            work.push({ in: null, out: pp.out, splitStart: bo.start, to: bo });
            continue;
          }
        }
        if (!fits && ((inFit && outFit) || (near && pp.out.at - pp.in.at > WORKING_NO_SCHED_MS))) { work.push({ in: pp.in, out: null }); work.push({ in: null, out: pp.out }); continue; }
      }
      work.push(pp);
    }
    pairs = work;
    for (i = 0; i < pairs.length; i++) {
      var pr = pairs[i], best = null, bestScore = -Infinity;
      if (pr.to) { pr.to.pairs.push(pr); delete pr.to; continue; }
      var a = pr.in ? pr.in.at : null, z = pr.out ? pr.out.at : null;
      for (var j = 0; j < blocks.length; j++) {
        var b = blocks[j], w0 = b.start - 3 * HOUR, w1 = b.end + 3 * HOUR, score;
        var inWin = (a != null && a >= w0 && a <= w1) || (z != null && z >= w0 && z <= w1);
        if (!inWin) continue;
        if (a != null && z != null) score = overlap(a, z, b.start, b.end) - Math.abs(a - b.start) / 1000;
        else if (a != null) score = -Math.abs(a - b.start);
        else score = -Math.abs(z - b.end);
        if (score > bestScore) { bestScore = score; best = b; }
      }
      if (best) best.pairs.push(pr); else free.push(pr);
    }
    return free;
  }

  var FLAG_LABEL = {
    early: '始業前の打刻（早出の確認）', overtime: '終業後の打刻（残業の確認）',
    missing_out: '退勤の打刻がありません', missing_in: '出勤の打刻がありません',
    no_punch: '打刻がありません（欠勤か打刻漏れ）', no_schedule: '予定の無い勤務',
    offline: '通信できない時の打刻（端末の時刻）', office: '事務所が足した打刻',
    late: '遅刻', early_leave: '早退', after_lock: '締めた後の打刻',
    working: '勤務中', not_in_yet: 'まだ出勤していません', checked: '確認済み', absent: '欠勤',
    early_ng: '早出を認めなかった', ot_ng: '残業を認めなかった',   /* 0120: 認めないと決めた早出・残業（要確認ではない） */
    breakopen: '休憩から戻る打刻がありません'   /* v6: 休憩に入る打刻のあと、戻る打刻が無いまま退勤した（設定 breakPunch の時だけ出る） */
  };
  var REVIEW = { early: 1, overtime: 1, missing_out: 1, missing_in: 1, no_punch: 1, no_schedule: 1, offline: 1, after_lock: 1, breakopen: 1 };

  /* ── v6（2026-11-24）: 休憩の打刻（設定 breakPunch が true の時だけ読む）──
   * 打刻の種類 break_start（休憩に入る）・break_end（休憩から戻る）。出勤・退勤の組み（pairsOf）には入れない（今どおり読み飛ばす）。
   * 休憩の組は、出勤と退勤のそろった組（打刻のまま）の中だけで作る（戻り忘れの休憩が翌日の戻りと結ばれて何時間もの休憩にならないように）。
   *   入る → 入る（10分以内）は後の方（休憩を短く＝働いた人に有利な向き）。10分を超えたら前の入るは終わりの無い休憩（breakopen）。
   *   始まりの無い戻るは読み飛ばす（仮置き）。組の中で終わりの無い入るがあれば open */
  var BREAK_KINDS = { break_start: 1, break_end: 1 };
  function breakPunchesOf(punches) {
    var out = [];
    for (var i = 0; i < (punches || []).length; i++) {
      var p = punches[i];
      if (!p || p.voided_at || !BREAK_KINDS[p.kind]) continue;
      var at = toMs(p.at);
      if (at == null) continue;
      out.push({ id: p.id, kind: p.kind, at: Math.floor(at / MIN) * MIN, source: p.source || 'tablet' });
    }
    out.sort(function (a, b) { return a.at - b.at || (a.kind === b.kind ? 0 : a.kind === 'break_start' ? -1 : 1); });
    return out;
  }
  /* 塊の休憩の打刻を数える。full＝そろった組 [出勤, 退勤]（打刻のまま）、segs＝数えた区間、list＝その人の休憩の打刻（breakPunchesOf）、
   * work＝勤務中の開いた組の出勤（表示だけに使う・null 可）。
   * 返す: { any（数えた区間に掛かる組が1つ以上・0分の組も数える）, open（終わりの無い入る）, min（数えた区間で切った休憩の分）,
   *         night（そのうちの深夜の分）, hol（そのうちの法定休日の分・dow が null なら 0）, punches（表示に出す休憩の打刻） } */
  function breaksOf(full, segs, list, work, dow, hov) {
    var r = { any: false, open: false, min: 0, night: 0, hol: 0, punches: [] }, i, j;
    for (i = 0; i < full.length; i++) {
      var a = full[i][0], z = full[i][1], open = null;
      for (j = 0; j < list.length; j++) {
        var q = list[j];
        if (q.at < a || q.at > z) continue;
        r.punches.push(q);
        /* 反証レビュー（2026-11-24・medium）: 出勤と同じ分（以下）の入る・退勤と同じ分（以上）の戻るは組に使わない
           （退勤の後の戻るが秒を切って退勤の分に並び、休憩が勤務の残り全部になるのを防ぐ。戻るを使わないので入るは開いたまま＝breakopen） */
        if (q.kind === 'break_start' ? q.at <= a : q.at >= z) continue;
        if (q.kind === 'break_start') {
          if (open && q.at - open.at <= DUP_MS) { open = q; continue; }
          if (open) r.open = true;
          open = q;
        } else if (open) {
          var bs = open.at, be = q.at;
          open = null;
          for (var k = 0; k < segs.length; k++) {
            if (bs >= segs[k][1] || be <= segs[k][0]) continue;   /* 端を含まない（区間の外に接するだけの休憩は組なし・反証レビュー 2026-11-24） */
            r.any = true;
            var s0 = Math.max(bs, segs[k][0]), e0 = Math.min(be, segs[k][1]);
            if (e0 > s0) {
              r.min += (e0 - s0) / MIN; r.night += nightMinutes(s0, e0);
              if (dow != null) r.hol += holidayMinutes(s0, e0, dow, hov);
            }
          }
        }
      }
      if (open) r.open = true;
    }
    if (work != null) for (j = 0; j < list.length; j++) if (list[j].at >= work) r.punches.push(list[j]);
    r.min = Math.round(r.min); r.hol = Math.round(r.hol);
    return r;
  }


  /* 塊1つを数える
   * day: kintai_days の行（早出・残業の承認・休憩の直し・v2 の day_mark / early_from / ot_until）
   * v2 で足したキー: working・checked・absent（真偽）、uncountedMin（打刻のうち数えなかった分）、holidayMin（法定休日の暦日に入る実働）
   * v2 で足した印（flags）: working・not_in_yet・checked・absent（どれも要確認ではない）
   * hov（v5 段4・省略可）: 振替休日で法定休日を動かした日 { 'YYYY-MM-DD': true（法定休日にする）| false（法定休日にしない） } */
  function countBlock(b, day, cfg, nowMs, hov) {
    var ofCut = 0;   /* 認めた残業の切り捨てで外した分（休憩の判定だけに使う） */
    var r = { staff_id: b.staff_id, work_date: b.work_date, sched: b.start != null,
      schedStart: b.start, schedEnd: b.end, schedBreak: b.breakMin || 0, schedWork: b.schedWork || 0,
      symbol: b.symbol || '', office: b.office || null, officeShare: b.officeShare || {}, night: !!b.night,
      punches: [], countStart: null, countEnd: null, breakMin: 0, workMin: 0, nightMin: 0,
      overtimeMin: 0, lateMin: 0, earlyLeaveMin: 0, flags: [],
      working: false, checked: false, absent: false, uncountedMin: 0, holidayMin: 0 };
    var pairs = (b.pairs || []).slice().sort(function (x, y) { return ((x.in || x.out).at) - ((y.in || y.out).at); });
    var lastPair = pairs.length ? pairs[pairs.length - 1] : null;
    /* 勤務中: 最後の組が開いたまま（そのあとに打刻が無い）で、予定の終わり＋猶予（overtimeAlertMin）が今より後。
       予定が無い時は出勤から16時間より前。退勤漏れにせず、要確認にも数えない（v2-1） */
    if (lastPair && lastPair.open && lastPair.in && nowMs != null) {
      var until = r.sched ? b.end + cfg.overtimeAlertMin * MIN : lastPair.in.at + WORKING_NO_SCHED_MS;
      if (until > nowMs) r.working = true;
    }
    for (var i = 0; i < pairs.length; i++) {
      if (pairs[i].in) r.punches.push(pairs[i].in);
      if (pairs[i].out) r.punches.push(pairs[i].out);
      if (!pairs[i].in && pairs[i].splitStart == null) r.flags.push('missing_in');
      if (!pairs[i].out && pairs[i].splitEnd == null && !(r.working && pairs[i] === lastPair)) r.flags.push('missing_out');
    }
    if (r.working) r.flags.push('working');
    for (i = 0; i < r.punches.length; i++) {
      if (r.punches[i].source === 'offline' && r.flags.indexOf('offline') < 0) r.flags.push('offline');
      if (r.punches[i].source === 'office' && r.flags.indexOf('office') < 0) r.flags.push('office');
    }
    if (!pairs.length) {
      if (r.sched && b.end < nowMs) r.flags.push('no_punch');
      else if (r.sched && b.start + NOT_IN_GRACE_MIN * MIN < nowMs) r.flags.push('not_in_yet');   /* 予定の開始＋15分を過ぎて終わりはまだ（v2-2） */
      return markDay(r, day);
    }
    var full = [];
    for (i = 0; i < pairs.length; i++) {
      var pin = pairs[i].in ? pairs[i].in.at : pairs[i].splitStart, pout = pairs[i].out ? pairs[i].out.at : pairs[i].splitEnd;
      if (pin != null && pout != null) full.push([pin, pout]);   /* 分割の予定を1組で通した日は、予定の境目までを1組として数える */
    }
    if (!full.length) {
      /* v6: 勤務中（まだ退勤していない）の休憩の打刻は、表示にだけ出す（数えるのは退勤の後） */
      if (cfg.breakPunch && b.breaks && b.breaks.length && r.working && lastPair.in) r.breakPunches = breaksOf([], [], b.breaks, lastPair.in.at, null, null).punches;
      return markDay(r, day);
    }
    var first = full[0], last = full[full.length - 1];
    var cs = first[0], ce = last[1];
    var earlyFrom = day ? toMs(day.early_from) : null, otUntil = day ? toMs(day.ot_until) : null;
    /* v5 段4: 丸めの単位（1分なら丸めない＝今と同じ道）。働いた人に有利な向きだけ: 遅刻の出勤は単位で切り捨て（予定の開始より前にはしない）・
       早退の退勤は単位で切り上げ（予定の終わりより後にはしない）・認めた残業の終わりは単位で切り上げ（時刻を区切って認めた時は、その時刻まで）。
       予定の無い勤務・間の組・認めていない早出と残業は丸めない（日ごとに働いた時間を短くする向きの丸めは入れない・基発150号） */
    var U = cfg.roundUnitMin > 1 ? cfg.roundUnitMin * MIN : 0;
    /* 反証レビュー（2026-11-20・high）: 丸めで数える区間が延びて休憩を引く線（拘束6時間超）を越え、実働が短くなる日があった。
       丸める時は、まず丸めない時を数え（base0）、休憩を引くかと休憩の分は丸める前の区間の値を使う。
       それでも丸めた実働・深夜・休日労働のどれかが丸めない時より短い日は丸めない（どの日も「丸めた値 ≧ 丸めない値」） */
    var base0 = null;
    if (U) { var cfg1 = {}; for (var ck in cfg) cfg1[ck] = cfg[ck]; cfg1.roundUnitMin = 1; base0 = countBlock(b, day, cfg1, nowMs, hov); }
    if (r.sched) {
      if (cs < b.start) {
        if (day && day.early_ok) { /* 早出を全部認めた日は打刻どおり */ }
        else if (earlyFrom != null) cs = Math.max(cs, Math.min(earlyFrom, b.start));   /* この時刻から認める（予定の開始より後にはしない・v2-4） */
        else {
          if ((b.start - cs) / MIN >= cfg.earlyAlertMin) r.flags.push('early');
          cs = b.start;
        }
      } else if (cs > b.start) {
        if (U) cs = Math.max(b.start, Math.floor(cs / U) * U);
        if (cs > b.start) { r.lateMin = Math.round((cs - b.start) / MIN); r.flags.push('late'); }
      }
      if (ce > b.end) {
        if (day && day.overtime_ok) { /* 残業を全部認めた日は打刻どおり */ if (U) ce = Math.ceil(ce / U) * U; }
        else if (otUntil != null) ce = Math.max(b.end, Math.min(U ? Math.ceil(ce / U) * U : ce, otUntil));   /* この時刻まで認める（予定の終わりより前にはしない・v2-4） */
        else {
          if ((ce - b.end) / MIN >= cfg.overtimeAlertMin) r.flags.push('overtime');
          ce = b.end;
        }
        /* 認めた残業の日ごとの切り捨て（人ごとの otFloorStaff が先・無ければ otFloorMin・既定は切り捨てない）: 予定の終わりからの長さを単位で切り捨てる。
           切り捨てた分は休憩を引くかの判定（拘束の長さ）には入れる（切り捨てで休憩が引かれなくなり実働が増えないように・反証レビュー 2026-12-18） */
        var ofm = cfg.otFloorStaff && Object.prototype.hasOwnProperty.call(cfg.otFloorStaff, b.staff_id) ? cfg.otFloorStaff[b.staff_id] : cfg.otFloorMin;
        var OF = ofm > 0 ? ofm * MIN : 0;
        if (OF && ce > b.end) { var ceOf = ce; ce = b.end + Math.floor((ce - b.end) / OF) * OF; ofCut = (ceOf - ce) / MIN; }
      } else if (ce < b.end && !r.working) {   /* 勤務中の途中の退勤は早退にしない */
        if (U) ce = Math.min(b.end, Math.ceil(ce / U) * U);
        if (ce < b.end) { r.earlyLeaveMin = Math.round((b.end - ce) / MIN); r.flags.push('early_leave'); }
      }
    } else {
      r.flags.push('no_schedule');
    }
    /* 認めた範囲（2026-12-20 代表者「残業・早出は指示がある時だけ」）: 打刻が2組以上の日も、どの組も [下限, 上限] の外を数えない。
       下限＝早出を全部認めた日は無し／この時刻から認める時はその時刻と予定の開始の早い方／ほかは予定の開始。
       上限＝最後の組の退勤が予定の終わりより後の時は、上で決めた数えた終わり（認めた残業・丸め・切り捨ての後）。ほかは
       残業を全部認めた日は無し／この時刻まで認める時はその時刻と予定の終わりの遅い方／ほかは予定の終わり。
       1組の日・全部の組が予定の中にある日は、今までと同じ区間になる */
    var lo = -Infinity, hi = Infinity;
    if (r.sched) {
      lo = day && day.early_ok ? -Infinity : earlyFrom != null ? Math.min(earlyFrom, b.start) : b.start;
      hi = last[1] > b.end ? ce : day && day.overtime_ok ? Infinity : otUntil != null ? Math.max(b.end, otUntil) : b.end;
    }
    /* 数えた区間（最初の組の頭と最後の組の尻だけを丸める・間の組は打刻どおり・認めた範囲の外は切る） */
    var segs = [];
    for (i = 0; i < full.length; i++) {
      var s = i === 0 ? cs : full[i][0], e = i === full.length - 1 ? ce : full[i][1];
      if (full.length === 1) { s = cs; e = ce; }
      if (s < lo) s = lo;
      if (e > hi) e = hi;
      if (e > s) segs.push([s, e]);
    }
    var bound = 0, night = 0, gap = 0, raw = 0, hol = 0;
    for (i = 0; i < full.length; i++) raw += (full[i][1] - full[i][0]) / MIN;
    for (i = 0; i < segs.length; i++) {
      bound += (segs[i][1] - segs[i][0]) / MIN; night += nightMinutes(segs[i][0], segs[i][1]);
      if (i > 0) gap += (segs[i][0] - segs[i - 1][1]) / MIN;
      if (cfg.legal_holiday != null) hol += holidayMinutes(segs[i][0], segs[i][1], cfg.legal_holiday, hov);
    }
    bound = Math.round(bound); gap = Math.round(gap);
    /* 予定の時刻の外（開始より前・終わりより後）で数えた区間の長さ（中抜けは入れない）。半日有休の日の残業の上限にだけ使う（2026-12-14）。
       結果の形（JSON）を変えないよう、数えない印（列挙しない）で持つ */
    if (r.sched && b.start != null && b.end != null) {
      var outM = 0;
      for (i = 0; i < segs.length; i++) {
        if (segs[i][0] < b.start) outM += (Math.min(segs[i][1], b.start) - segs[i][0]) / MIN;
        if (segs[i][1] > b.end) outM += (segs[i][1] - Math.max(segs[i][0], b.end)) / MIN;
      }
      Object.defineProperty(r, 'outMin', { value: Math.round(outM), enumerable: false, writable: true, configurable: true });
    }
    var span = bound + gap + ofCut, br;   /* span＝最初の出勤から最後の退勤まで（打刻した昼休みを含む） */
    /* v6: 休憩の打刻（設定 breakPunch の時だけ・b.breaks は computeMonth が付ける）。数えた区間に組が1つ以上あれば、休憩＝組の合計（数えた区間で切る）。
       予定の休憩・6時間の線・打刻の間（gap）の引き算は使わない（gap は数えた区間の外なので二重にならない）。組が無い日・終わりの無い入るがある日は今の決まり。
       事務所が休憩を直した日（day.break_min）は直した休憩の方を使う（仮置き） */
    var bk = cfg.breakPunch && b.breaks && b.breaks.length ? breaksOf(full, segs, b.breaks, r.working && lastPair && lastPair.in ? lastPair.in.at : null, cfg.legal_holiday, hov) : null, useBk = false;
    if (bk) { r.breakPunches = bk.punches; if (bk.open) r.flags.push('breakopen'); }
    /* 休憩は「6時間を超える時」だけ（労基法34条・ちょうど6時間は引かない・夜勤を途中で帰った日も同じ・指摘2・14）。
       昼休みを打刻した日は、打刻の間の時間がもう休憩なので、予定の休憩からその分を引く（二重に引かない・指摘1） */
    if (day && typeof day.break_min === 'number') br = Math.max(0, day.break_min - gap);
    else if (bk && bk.any && !bk.open) { br = bk.min; useBk = true; }
    else if (r.sched) br = span > cfg.breakThresholdH * 60 ? Math.max(0, r.schedBreak - gap) : 0;
    else br = span > cfg.breakThresholdH * 60 ? Math.max(0, Math.round(cfg.breakH * 60) - gap) : 0;
    if (base0 && base0.countStart != null) br = base0.breakMin;   /* 丸める前の区間で決めた休憩 */
    br = Math.min(br, bound);
    r.countStart = segs.length ? segs[0][0] : null;
    r.countEnd = segs.length ? segs[segs.length - 1][1] : null;
    r.breakMin = br;
    r.workMin = Math.max(0, bound - br);
    /* 打刻した休憩の日は、休憩の時刻が分かるので深夜の分から休憩の深夜の分だけを引く（夜勤の塊でも日勤の塊でも同じ） */
    r.nightMin = useBk ? Math.max(0, night - bk.night) : b.night ? Math.max(0, night - br) : night;
    r.overtimeMin = r.sched ? Math.max(0, r.workMin - r.schedWork) : r.workMin;
    /* 丸めで数えなかった分＝打刻の出勤〜退勤（組ごと）のうち数えた区間の外（休憩は数えた区間の内なので入れない・v2-5） */
    r.uncountedMin = Math.max(0, Math.round(raw) - bound);
    /* 法定休日は暦日（その曜日の 0:00〜24:00）。休憩は区間の長さの割合で按分（仮置き・v2-9） */
    r.holidayMin = bound > 0 ? Math.round(r.workMin * Math.round(hol) / bound) : 0;
    if (useBk) r.holidayMin = Math.min(r.workMin, Math.max(0, Math.round(hol) - bk.hol));   /* 打刻した休憩の日は、休憩の時刻のうち法定休日の分を引く（按分しない） */
    if (base0 && (r.workMin < base0.workMin || r.nightMin < base0.nightMin || r.holidayMin < base0.holidayMin)) return base0;
    return markDay(r, day);
  }
  /* day_mark を当てる（v2-3）: checked＝印は残して要確認に数えない／absent＝打刻なし・未出勤を欠勤に変える
   * 0120（本人指示 2026-11-21）: 日の行に早出・残業を認めない理由（early_ng・ot_ng）がある時は、早出・残業の印を「認めなかった」の印に替える
   * （要確認から外す・数える時間は変えない＝予定の時刻で切るのは今の数え方のまま）。理由は塊の ngEarly・ngOt に写す（CSV の理由の列） */
  function markDay(r, day) {
    if (day && day.early_ng) { var ie = r.flags.indexOf('early'); if (ie >= 0) { r.flags.splice(ie, 1, 'early_ng'); r.ngEarly = String(day.early_ng); } }
    if (day && day.ot_ng) { var io = r.flags.indexOf('overtime'); if (io >= 0) { r.flags.splice(io, 1, 'ot_ng'); r.ngOt = String(day.ot_ng); } }
    var mk = day && day.day_mark;
    if (mk === 'checked') { r.checked = true; r.flags.push('checked'); }
    else if (mk === 'absent') {
      var ix = r.flags.indexOf('no_punch');
      if (ix < 0) ix = r.flags.indexOf('not_in_yet');
      if (ix >= 0) { r.flags.splice(ix, 1, 'absent'); r.absent = true; }
    }
    return r;
  }
  /* その曜日（日本時間の暦日）と [s,e) の重なり（分）。hov（v5 段4・省略可）は振替休日で法定休日を動かした日（true＝法定休日にする・false＝しない） */
  function holidayMinutes(s, e, dow, hov) {
    if (s == null || e == null || e <= s) return 0;
    var total = 0, d = jstDate(s), last = jstDate(e - 1);
    for (var i = 0; i < 4; i++) {
      var isHol = hov && hov[d] != null ? hov[d] : new Date(jstMs(d, 12 * 60)).getUTCDay() === dow;
      if (isHol) total += overlap(s, e, jstMs(d, 0), jstMs(d, 1440));
      if (d === last) break;
      d = addDays(d, 1);
    }
    return total / MIN;
  }
  /* 1日の実働を時刻の順の並びにする（0101・反証レビュー）: 塊ごとに 早出（予定の開始より前・法定内残業の候補 li）→ 予定の中（si）→ 後ろの残業（li）、
   * 予定の無い塊は全部 li。法定休日の分は li の後ろから（足りなければ si の後ろから）除き、日の法定外（8時間・予定の長い方を超えた分）は時刻の後ろから除く。
   * 返す: 残った並び [[種類, 分], …]（週40時間の超過も、この並びの後ろから当てる） */
  function daySeq(bl, dhol, legal) {
    var seq = [], bs = bl.slice().sort(function (x, y) { return (x.countStart || x.schedStart || 0) - (y.countStart || y.schedStart || 0); });
    for (var i = 0; i < bs.length; i++) {
      var c = bs[i];
      if (!(c.workMin > 0)) continue;
      if (c.sched) {
        var ot = Math.max(0, c.overtimeMin || 0), ea = 0;
        if (c.countStart != null && c.schedStart != null && c.countStart < c.schedStart) ea = Math.min(ot, Math.round((c.schedStart - c.countStart) / MIN));
        seq.push(['li', ea], ['si', c.workMin - ot], ['li', ot - ea]);
      } else if (c.freeCount) seq.push(['si', c.workMin]);   /* 予定を使わず打刻どおりに数える人の、予定を無視した日の勤務（法定内残業の候補にしない・2026-12-20） */
      else seq.push(['li', c.workMin]);
    }
    var cut = function (n, kind) {
      for (var k = seq.length - 1; k >= 0 && n > 0; k--) {
        if (kind && seq[k][0] !== kind) continue;
        var m = Math.min(n, seq[k][1]); seq[k][1] -= m; n -= m;
      }
      return n;
    };
    cut(cut(dhol || 0, 'li'), 'si');
    /* 日の法定外は、予定の外の時間（早出・残業＝li）から先に引き、足りない分だけ予定の中（si）から引く（2026-12-17 本人指示の突き合わせで判明）。
       後ろから種類を問わず引いていた時は、早出の日に早出の分が法定内残業に残り、予定の中の終わりの分が法定外になって、
       月給の人は1時間の早出に法定内残業と時間外労働の両方が付いた。時給の人は予定の中の時間が所定内に戻り、その分は時給で払う
       （法定内残業の単価に足していた割増の基礎の手当の分だけ、直す前より少なくなる） */
    cut(cut(legal || 0, 'li'), 'si');
    return seq;
  }
  function seqLi(seq) { var n = 0; for (var i = 0; i < seq.length; i++) if (seq[i][0] === 'li') n += seq[i][1]; return n; }
  /* 並びの後ろから n 分を取った時、そのうちの li の分 */
  function tailLi(seq, n) {
    var li = 0;
    for (var k = seq.length - 1; k >= 0 && n > 0; k--) { var m = Math.min(n, seq[k][1]); if (seq[k][0] === 'li') li += m; n -= m; }
    return li;
  }

  /* 要確認か（要確認の印があって、確認済みでない） */
  function needsReview(c) {
    if (c.checked) return false;
    for (var i = 0; i < c.flags.length; i++) if (REVIEW[c.flags[i]]) return true;
    return false;
  }

  /* 月分の期間（0101・締め日で切る）: { from, to }（どちらも 'YYYY-MM-DD'・from ≦ to・長さ 1〜62日）。
   * 形が違う・省いた時はその月の1日〜末日（＝締め日が月末の時と同じ）。期間は DB（kintai_month_get の period）が決めた値を渡す
   * （切り替えの月の短い期間は DB しか知らない）。 */
  function isDate(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && jstDate(jstMs(v, 12 * 60)) === v; }
  function periodOf(ym, period) {
    if (period && isDate(period.from) && isDate(period.to) && period.from <= period.to && (jstMs(period.to, 0) - jstMs(period.from, 0)) / DAY < 62) return { from: period.from, to: period.to };
    return { from: dateOf(ym, 1), to: dateOf(ym, daysIn(ym)) };
  }
  function periodDays(p) { return Math.round((jstMs(p.to, 0) - jstMs(p.from, 0)) / DAY) + 1; }
  function mdOf(date) { return (+date.slice(5, 7)) + '/' + (+date.slice(8, 10)); }
  /* 表示の名前「2026年12月分（11/16〜12/15）」 */
  function periodLabel(ym, period) {
    var p = periodOf(ym, period);
    return ym.slice(0, 4) + '年' + (+ym.slice(5, 7)) + '月分（' + mdOf(p.from) + '〜' + mdOf(p.to) + '）';
  }

  /* ── 4. 月の計算 ──
   * opts: { ym, period:{from,to}（月分の期間・省略はその月の1日〜末日）, staff:[kintai_staff], schedule:[kintai_schedule], punches:[kintai_punches], days:[kintai_days],
   *         config, now(ミリ秒・省略は今), lockedAt(締めた時刻・省略可),
   *         leave_uses(手で入れた有休の使用 [{id, staff_id, use_date, days:0.5|1}]・省略可・v4 2026-11-20 の L8),
   *         absences(休暇の種類の行 [{id, staff_id, date, kind, minutes, paid, type_code, link_date}]・省略可・v5 段4 2026-11-20 の DB 0113) }
   *   期間の初日の前の6日分の打刻・予定・日の行も渡すと、週40時間の週を期間をまたいで数える（前の6日分は日の一覧・合計・要確認に入れない）
   * 返す: { ym, period, config, people:[{ staff, days:[{date, blocks, paidMin, workMin, legalOverMin, flags}], sum }], totals }
   * sum の時間の区分（0101・給与の契約 CONTRACT-payroll-v1.md §2）:
   *   重ならない4つ（和が workMin）: schedInMin 所定内の実働（有休を含まない）／legalInOverMin 所定を超え法定内／
   *     legalOverMin 法定外（60時間超を含み・法定休日を含まない）／holidayMin 法定休日の実働
   *   重なる2つ: over60Min（legalOverMin のうち月60時間を超えた分）／nightMin（深夜）
   *   ほかに overtimeMin（予定を超えた実働・今までどおり）・nightShiftCount（実際に働いた夜勤の塊の数）・schedDays（所定日数）・counts（シフトの記号ごとの回数）
   * v5 段4 の休暇の種類（absences。期間の中の日だけに効く・無い時は今の値のまま）:
   *   hourly_paid 時間単位の有休 … 分を paidMin に足す（給与へ今の鍵で渡る）。paidDays には足さない（時間単位は日数に数えない）。別に hourlyPaidMin
   *   special     特別休暇       … 有給は specialPaidMin・specialPaidDays、無給は specialUnpaidDays（paidMin・paidDays とは別）。1日の分はその日の予定の実働（無ければ dayHours）
   *   comp        代休           … compDays（無給）
   *   swap        振替休日       … date の日を休日にする（その日の勤務の予定を数えない＝欠勤・打刻なしに出さない）。link_date の日は働く日（法定休日の曜日なら法定休日にしない）。
   *                                 法定休日の曜日の日と入れ替えた時は、休む日（date）を法定休日として数える
   *   1日の特別休暇・代休の日は、打刻の無い予定の塊を打刻なし・まだ出勤していないにしない（要確認に数えない）。日の行に absences の印を付ける（無い日の形は今までどおり） */
  /* ── freee の月の集計の取り込み（2026-11-23・凍結仕様 ROOT-freee-month-import.md・DB 統合 0123） ──
   * staff の行の month_import＝{ id, ym, period:{from,to}, vals, source, created_at }。取り込んだ時の期間が今の期間（per）と違えば使わない
   *   （締め日を変えた後に別の期間へ効かせない・反証レビュー 2026-11-23。DB の kintai_month_get も同じ期間の取り込みだけを返す）。vals の鍵・範囲・4つの和は kintai-freee-import.js の valsWhy と DB と同じ決まり。
   * 返す: null（取り込みが無い・別の月分）／{ ok:true, mi }／{ ok:false }（形が違う） */
  var IMPORT_KEYS = ['workDays', 'workMin', 'schedInMin', 'legalInOverMin', 'legalOverMin', 'holidayMin', 'nightMin', 'over60Min', 'absentDays', 'lateMin', 'paidDays'];
  var IMPORT_DAY = { workDays: 1, absentDays: 1, paidDays: 1 }, IMPORT_SRC = ['freee_csv', 'freee_api', 'none'];
  var IMPORT_OPT_KEYS = ['sepOverMin', 'hourlyPaidMin'];   /* 任意の鍵（2026-12-21・DB 統合 0241） */
  function importOf(st, ym, per) {
    var mi = st && st.month_import;
    if (mi == null) return null;
    if (typeof mi !== 'object' || Array.isArray(mi)) return { ok: false };
    if (mi.ym != null && mi.ym !== ym) return null;
    if (!mi.period || typeof mi.period !== 'object' || !per || mi.period.from !== per.from || mi.period.to !== per.to) return { ok: false };
    var v = mi.vals;
    if (!v || typeof v !== 'object' || IMPORT_SRC.indexOf(mi.source) < 0) return { ok: false };
    for (var i = 0; i < IMPORT_KEYS.length; i++) {
      var k = IMPORT_KEYS[i], n = v[k];
      if (typeof n !== 'number' || !isFinite(n) || n < 0) return { ok: false };
      if (IMPORT_DAY[k] ? (n > 31 || Math.round(n * 2) !== n * 2) : (n > 31 * 1440 || Math.round(n) !== n)) return { ok: false };
    }
    if (v.schedInMin + v.legalInOverMin + v.legalOverMin + v.holidayMin !== v.workMin || v.over60Min !== Math.max(0, v.legalOverMin - 3600)) return { ok: false };
    if (Math.round(v.workDays) !== v.workDays) return { ok: false };   /* 勤務日数は整数だけ（給与が整数に丸めるため・DB の 0123 も同じ） */
    if (mi.source === 'none' && IMPORT_KEYS.some(function (k0) { return v[k0] !== 0; })) return { ok: false };
    /* 任意の鍵（無い時は 0 と同じ・2026-12-21 代表者の決定・kintai-freee-import.js の valsWhy と DB の 0241 と同じ決まり）:
       sepOverMin（裁量手当とは別に支給する残業・legalOverMin 以下）・hourlyPaidMin（時間単位の有休の分）。ある時は整数・0 以上・分の上限まで・勤怠なしは 0 だけ */
    for (var oi = 0; oi < IMPORT_OPT_KEYS.length; oi++) {
      var ok0 = IMPORT_OPT_KEYS[oi];
      if (!(ok0 in v)) continue;
      var on0 = v[ok0];
      if (typeof on0 !== 'number' || !isFinite(on0) || on0 < 0 || on0 > 31 * 1440 || Math.round(on0) !== on0) return { ok: false };
      if (mi.source === 'none' && on0 !== 0) return { ok: false };
    }
    if ((v.sepOverMin || 0) > v.legalOverMin) return { ok: false };
    return { ok: true, mi: mi };
  }
  /* 取り込んだ人の合計: 数え直した合計と同じ鍵のゼロのひな形から作る（打刻・休暇の記録・手入力の有休から数えた分を残さない＝freee の値に上乗せしない）。
   *   表の鍵（IMPORT_KEYS）は取り込みの値・遅刻早退の分は lateMin に入れて earlyLeaveMin は 0（給与は2つの和で控除する）。
   *   予定から数える鍵: schedDays は今の数え方（予定の働く日か有休のある日）・counts は予定の働く日の記号を「予定どおり働いた」として数え、
   *   nightShiftCount は予定の夜勤の塊の数。勤怠なし（source 'none'）は働いていないので、counts は有休の記号だけ・夜勤の回数は 0（仮置き）。
   *   仮置き: overtimeMin＝法定内残業＋法定外・byOffice＝主事業所に総労働の全部・legalOverRawMin と holidayRawMin（36協定の判定）は取り込みの値のまま（月の30分丸めは当てない） */
  function importSum(mi, sum0, st, cfg, sc) {
    var v = mi.vals, z = {}, k;
    for (k in sum0) {
      var x = sum0[k];
      z[k] = Array.isArray(x) ? [] : (x && typeof x === 'object') ? {} : typeof x === 'number' ? 0 : x;
    }
    for (var i = 0; i < IMPORT_KEYS.length; i++) z[IMPORT_KEYS[i]] = v[IMPORT_KEYS[i]];
    z.earlyLeaveMin = 0; z.reviewCount = 0;
    /* 2026-12-21: 取り込みの任意の鍵。sepOverMin は取り込みの値だけ（日の印 ot_sep から数えた分は足さない）。
       hourlyPaidMin は見せる・給与へ渡すだけで、paidMin など払いに効く鍵へは足さない（hourlyPaidEffMin・hourlyPaidOffMin は 0 のまま） */
    z.sepOverMin = v.sepOverMin || 0;
    z.hourlyPaidMin = v.hourlyPaidMin || 0;
    z.overtimeMin = v.legalInOverMin + v.legalOverMin;
    z.legalOverRawMin = v.legalOverMin; z.holidayRawMin = v.holidayMin;
    z.schedDays = sum0.schedDays;
    var none = mi.source === 'none', cnt = none ? sc.paidCnt : sc.schedCnt;
    for (k in cnt) z.counts[k] = cnt[k];
    z.nightShiftCount = none ? 0 : sc.schedNight;
    if (st.office && v.workMin > 0) z.byOffice[st.office] = v.workMin;
    z.warnings = [];
    if (z.legalOverMin >= cfg.overtimeMonthWarnH * 60 && cfg.overtimeMonthWarnH > 0) z.warnings.push('法定外の時間が月' + cfg.overtimeMonthWarnH + '時間以上です（36協定の確認）');
    if (none) {
      if (sc.schedWorkDays > 0) z.warnings.push('この月は勤怠なし（0）として取り込みました。予定の働く日が ' + sc.schedWorkDays + ' 日あります');
    } else {
      if (sc.schedWorkDays !== v.workDays) z.warnings.push('予定の働く日（' + sc.schedWorkDays + '日）と、freee から取り込んだ勤務日数（' + v.workDays + '日）が違います');
      if (v.holidayMin > 0) z.warnings.push('法定休日の労働がありますが、法定休日に働いた日の数は freee の集計から分からないため 0 にしています（日給の人は確かめてください）');
    }
    z.imported = { source: mi.source, id: mi.id || null };
    return z;
  }
  function computeMonth(opts) {
    var ym = opts.ym;
    if (!isYm(ym)) throw new Error('月の形が違います');
    var cfg = fillConfig(opts.config);
    var nowMs = typeof opts.now === 'number' ? opts.now : Date.now();
    var lockedMs = toMs(opts.lockedAt);
    var per = periodOf(ym, opts.period);
    var first = per.from, lastD = per.to, leadFirst = addDays(first, -6);
    var staff = opts.staff || [], i, j;
    var schedBy = {}, punchBy = {}, dayBy = {}, paidBy = {}, paidSym = {}, workSym = {};
    /* v5 段4: 休暇の種類（期間の中の日だけ・取り消していない行・形の違う行は数えない） */
    var absBy = {}, absStaff = {}, swapOff = {}, holOv = {}, markBy = {}, dayMinCfg = cfg.dayHours * 60;
    var addMark = function (k, m) { (markBy[k] = markBy[k] || []).push(m); };
    (Array.isArray(opts.absences) ? opts.absences : []).forEach(function (a) {
      if (!a || a.voided_at || typeof a.staff_id !== 'string' || !isDate(a.date) || ABS_KINDS.indexOf(a.kind) < 0) return;
      var inP = function (d) { return d >= first && d <= lastD; };
      if (a.kind === 'swap') {
        if (!isDate(a.link_date) || a.link_date === a.date) return;
        if (inP(a.date)) { swapOff[a.staff_id + '|' + a.date] = a; addMark(a.staff_id + '|' + a.date, { kind: 'swap', role: 'off', id: a.id || null, link_date: a.link_date }); absStaff[a.staff_id] = 1; }
        if (inP(a.link_date)) { addMark(a.staff_id + '|' + a.link_date, { kind: 'swap', role: 'work', id: a.id || null, date: a.date }); absStaff[a.staff_id] = 1; }
        /* 法定休日の曜日の日を働く日にした時は、その日を法定休日にせず、休む日を法定休日にする（期間の中の日だけ） */
        if (cfg.legal_holiday != null && new Date(jstMs(a.link_date, 12 * 60)).getUTCDay() === cfg.legal_holiday) {
          var ov = holOv[a.staff_id] = holOv[a.staff_id] || {};
          if (inP(a.link_date)) ov[a.link_date] = false;
          if (inP(a.date)) ov[a.date] = true;
        }
        return;
      }
      if (!inP(a.date)) return;
      var mn = a.minutes == null ? null : +a.minutes;
      if (a.kind === 'hourly_paid' && !(mn > 0 && mn % 60 === 0)) return;
      if (a.kind !== 'hourly_paid' && mn != null && !(mn > 0)) return;
      var k0 = a.staff_id + '|' + a.date, list0 = absBy[k0] = absBy[k0] || [];
      if (list0.some(function (x) { return x.kind === a.kind; })) return;   /* 同じ人・同じ日・同じ種類は最初の1行（DB も1行だけ） */
      list0.push({ id: a.id || null, kind: a.kind, minutes: mn, paid: a.kind === 'hourly_paid' ? true : a.kind === 'special' ? a.paid === true : false, type_code: a.type_code || null, link_date: a.link_date || null });
      absStaff[a.staff_id] = 1;
    });
    (opts.schedule || []).forEach(function (r) {
      /* v5 段4: 振替で休日にした日（期間の中）の勤務の予定は数えない（有休の行はそのまま） */
      if ((r.kind === 'work' || r.kind === 'night') && swapOff[r.staff_id + '|' + r.work_date]) return;
      (schedBy[r.staff_id] = schedBy[r.staff_id] || []).push(r);
      if ((r.kind === 'work' || r.kind === 'night') && r.symbol && r.work_date >= first && r.work_date <= lastD) {
        var kw = r.staff_id + '|' + r.work_date, ws0 = workSym[kw] = workSym[kw] || [];
        if (ws0.indexOf(String(r.symbol)) < 0) ws0.push(String(r.symbol));   /* 1つのマスの記号は1日に1回（分割勤務の2行を2回にしない） */
      }
      if (r.kind === 'paid' && r.work_date >= first && r.work_date <= lastD) {
        var k = r.staff_id + '|' + r.work_date; paidBy[k] = (paidBy[k] || 0) + (r.paid_min || 0);
        if (r.symbol) (paidSym[k] = paidSym[k] || []).push(String(r.symbol));
      }
    });
    (opts.punches || []).forEach(function (p) { (punchBy[p.staff_id] = punchBy[p.staff_id] || []).push(p); });
    /* 予定の手直し（data.sched_edits・統合 0111）のうち、休みでなく休憩の分が数の日（2026-12-20）。無い・空なら今までどおり */
    var editBr = {};
    (Array.isArray(opts.schedEdits) ? opts.schedEdits : []).forEach(function (e) {
      if (e && e.off !== true && typeof e.staff_id === 'string' && typeof e.work_date === 'string' && typeof e.break_min === 'number' && isFinite(e.break_min)) editBr[e.staff_id + '|' + e.work_date] = true;
    });
    /* 給与段4 の反証レビュー（2026-11-20・6）: 夜勤（日をまたぐ勤務）の早退に時間単位の有休を使った時、有休の日付に勤務の予定が無く、
       前の日に始まりその日に終わる予定がある時は、その前の日の勤務の日として数える（効く分・遅刻早退の差し引き）。前の日が期間の外なら動かさない */
    Object.keys(absBy).forEach(function (k0) {
      var hl = absBy[k0].filter(function (a) { return a.kind === 'hourly_paid'; });
      if (!hl.length) return;
      var sid0 = k0.split('|')[0], d0 = k0.split('|')[1], pv = addDays(d0, -1), rows0 = schedBy[sid0] || [];
      if (pv < first) return;
      if (rows0.some(function (r) { return (r.kind === 'work' || r.kind === 'night') && r.work_date === d0; })) return;
      if (!rows0.some(function (r) { return (r.kind === 'work' || r.kind === 'night') && r.work_date === pv && r.end_at && jstDate(toMs(r.end_at) - 1) === d0; })) return;
      absBy[k0] = absBy[k0].filter(function (a) { return a.kind !== 'hourly_paid'; });
      if (!absBy[k0].length) delete absBy[k0];
      var kp = sid0 + '|' + pv;
      absBy[kp] = (absBy[kp] || []).concat(hl.map(function (a) { var c0 = {}; for (var q in a) c0[q] = a[q]; c0.movedFrom = d0; return c0; }));
    });
    (opts.days || []).forEach(function (d) { dayBy[d.staff_id + '|' + d.work_date] = d; });
    /* v4（L8）: 手で入れた有休の使用（期間の中・取り消していない・0.5 か 1 日）。同じ人・同じ日は最初の1行（DB も1行だけ） */
    var leaveBy = {}, leaveStaff = {};
    (Array.isArray(opts.leave_uses) ? opts.leave_uses : []).forEach(function (u) {
      if (!u || u.voided_at || typeof u.staff_id !== 'string' || !isDate(u.use_date) || u.use_date < first || u.use_date > lastD) return;
      if (+u.days !== 0.5 && +u.days !== 1) return;
      var lk0 = u.staff_id + '|' + u.use_date;
      if (!leaveBy[lk0]) { leaveBy[lk0] = u; leaveStaff[u.staff_id] = 1; }
    });
    /* 予定を使わず打刻どおりに数える人（cfg.freeStaff・2026-12-20 案C）: 有休・休暇の無い日の勤務の予定（work・night の行）を数えない（期間の前の6日分も同じ）。
       その人のその日に有休（シフトの有休の行・手入力の有休・時間単位の有休）か休暇（absences の date の日）がある日と、夜勤の予定（night の行）のある日は、
       予定を今までどおり使う（有休の分数・夜勤の休憩・深夜・夜勤の回数と夜勤手当を変えない・反証レビュー 2026-12-20）。
       時間単位の有休を前の日の夜勤へ動かした後の日で決める。振替の働く日（link_date）は休暇の日に入れない（仮置き）。働いた日の記号ごとの回数にも、数えない予定の記号を入れない */
    var freeKeep = null;
    if (cfg.freeStaff) {
      freeKeep = {};
      (opts.schedule || []).forEach(function (r) { if (r && (r.kind === 'paid' || r.kind === 'night') && cfg.freeStaff[r.staff_id] === true) freeKeep[r.staff_id + '|' + r.work_date] = 1; });
      (Array.isArray(opts.leave_uses) ? opts.leave_uses : []).forEach(function (u) { if (u && !u.voided_at && typeof u.staff_id === 'string' && isDate(u.use_date) && (+u.days === 0.5 || +u.days === 1)) freeKeep[u.staff_id + '|' + u.use_date] = 1; });
      (Array.isArray(opts.absences) ? opts.absences : []).forEach(function (a) { if (a && !a.voided_at && typeof a.staff_id === 'string' && isDate(a.date) && ABS_KINDS.indexOf(a.kind) >= 0) freeKeep[a.staff_id + '|' + a.date] = 1; });
      for (var fk in absBy) freeKeep[fk] = 1;   /* 時間単位の有休を前の日の夜勤へ動かした日も入れる（期間の中だけ） */
      for (var fs1 in schedBy) {
        if (cfg.freeStaff[fs1] !== true) continue;
        schedBy[fs1] = schedBy[fs1].filter(function (r) { return !((r.kind === 'work' || r.kind === 'night') && !freeKeep[r.staff_id + '|' + r.work_date]); });
        for (var ws1 in workSym) if (ws1.indexOf(fs1 + '|') === 0 && !freeKeep[ws1]) delete workSym[ws1];
      }
    }
    var people = [];
    var known = {};
    for (i = 0; i < staff.length; i++) known[staff[i].staff_id] = 1;
    /* 名簿に無いのに打刻・予定がある人も落とさない（名簿から外れた人の打刻を黙って消さない） */
    var extra = [];
    /* v6 反証レビュー（2026-11-24・low）: 足すのは出勤・退勤の打刻がある人だけ（休憩の打刻だけの人は足さない＝鍵が false の時に人が増えない） */
    for (var sid in punchBy) if (!known[sid] && punchBy[sid].some(function (p) { return p && (p.kind === 'in' || p.kind === 'out'); })) { known[sid] = 1; extra.push({ staff_id: sid, name: sid, office: null, emp_code: null, active: false, missingStaff: true }); }
    for (sid in schedBy) if (!known[sid]) { known[sid] = 1; extra.push({ staff_id: sid, name: sid, office: null, emp_code: null, active: false, missingStaff: true }); }
    for (sid in leaveStaff) if (!known[sid]) { known[sid] = 1; extra.push({ staff_id: sid, name: sid, office: null, emp_code: null, active: false, missingStaff: true }); }
    for (sid in absStaff) if (!known[sid]) { known[sid] = 1; extra.push({ staff_id: sid, name: sid, office: null, emp_code: null, active: false, missingStaff: true }); }
    var all = staff.concat(extra);
    for (i = 0; i < all.length; i++) {
      var st = all[i];
      var blocks = blocksOf(schedBy[st.staff_id] || [], cfg, editBr);
      /* 塊の事業所は主区分（名簿の主事業所）の行があればそれ（開始の早い副区分の行にしない・指摘9） */
      for (j = 0; j < blocks.length; j++) if (st.office && blocks[j].officeShare[st.office] != null) blocks[j].office = st.office;
      for (j = 0; j < blocks.length; j++) blocks[j].pairs = [];
      var free = matchPairs(pairsOf(punchBy[st.staff_id] || []), blocks);
      for (j = 0; j < free.length; j++) {
        var f = free[j], at = (f.in || f.out).at;
        blocks.push({ staff_id: st.staff_id, work_date: jstDate(at), start: null, end: null, breakMin: 0, schedWork: 0, office: st.office || null, officeShare: {}, night: false, symbol: '', pairs: [f] });
      }
      /* v6: 休憩の打刻（設定 breakPunch の時だけ・その人に休憩の打刻がある時だけ塊に付ける＝無い時は塊の形も今のまま） */
      var brkList = cfg.breakPunch ? breakPunchesOf(punchBy[st.staff_id]) : null;
      if (brkList && brkList.length) for (j = 0; j < blocks.length; j++) blocks[j].breaks = brkList;
      var byDate = {}, rawBy = {};
      for (j = 0; j < blocks.length; j++) {
        if (blocks[j].work_date < leadFirst || blocks[j].work_date > lastD) continue;
        (rawBy[blocks[j].work_date] = rawBy[blocks[j].work_date] || []).push(blocks[j]);
      }
      /* 休憩を直した日に塊が2つ以上ある時は、打刻のある最初の塊にだけ直した休憩を当てる（ほかは予定どおり・指摘13） */
      var target = {}, firstOf = {}, lastOf = {};
      var startOf = function (x) { return x.start || ((x.pairs[0].in || x.pairs[0].out).at); };
      for (var rd in rawBy) {
        /* early_from・ot_until は1つの塊にだけ当てる（分割勤務の別の塊へ漏らさない・仮置き v2-4）。
           候補は出勤と退勤のそろった打刻のある予定の塊（休憩の target と同じ選び方）。early_from は予定の開始が、
           ot_until は予定の終わりがその時刻に最も近い塊（同じ近さなら早い方） */
        var ord = rawBy[rd].slice().sort(function (x, y) { return startOf(x) - startOf(y); });
        var dnA = dayBy[st.staff_id + '|' + rd];
        var cands = ord.filter(function (x) { return x.start != null && x.pairs.some(fullPair); });
        var nearest = function (v, key) {
          var best = null, bd = Infinity;
          for (var ni = 0; ni < cands.length; ni++) { var dd0 = Math.abs(cands[ni][key] - v); if (dd0 < bd) { bd = dd0; best = cands[ni]; } }
          return best;
        };
        var efMs = dnA ? toMs(dnA.early_from) : null, otMs = dnA ? toMs(dnA.ot_until) : null;
        firstOf[rd] = efMs != null ? nearest(efMs, 'start') : null;
        lastOf[rd] = otMs != null ? nearest(otMs, 'end') : null;
        var dn0 = dnA;
        if (!dn0 || typeof dn0.break_min !== 'number') continue;
        var cand = rawBy[rd].slice().sort(function (x, y) { return (x.start || ((x.pairs[0].in || x.pairs[0].out).at)) - (y.start || ((y.pairs[0].in || y.pairs[0].out).at)); });
        target[rd] = cand[0];
        for (var ci = 0; ci < cand.length; ci++) if (cand[ci].pairs.some(fullPair)) { target[rd] = cand[ci]; break; }
      }
      /* 塊に当てる日の行（休憩の直しは target の塊だけ・early_from／ot_until は firstOf／lastOf の塊だけ） */
      var dnFor = function (b) {
        var dnB = dayBy[st.staff_id + '|' + b.work_date];
        if (dnB && typeof dnB.break_min === 'number' && target[b.work_date] !== b) dnB = { early_ok: dnB.early_ok, overtime_ok: dnB.overtime_ok, day_mark: dnB.day_mark, early_from: dnB.early_from, ot_until: dnB.ot_until, early_ng: dnB.early_ng, ot_ng: dnB.ot_ng };
        if (dnB && ((dnB.early_from != null && firstOf[b.work_date] !== b) || (dnB.ot_until != null && lastOf[b.work_date] !== b))) {
          var cp = {}; for (var dk in dnB) cp[dk] = dnB[dk];
          if (firstOf[b.work_date] !== b) cp.early_from = null;
          if (lastOf[b.work_date] !== b) cp.ot_until = null;
          dnB = cp;
        }
        return dnB;
      };
      /* 法定休日の週の決まり（代表者の決定 2026-11-25）: 月曜〜日曜の週の7日すべてに数えた勤務がかかる時だけ、その週の最後の勤務日（＝日曜）を法定休日にする。
         勤務がかかるかは暦の日ごと（夜勤は 0:00 で分ける・holidayMinutes と同じ軸）。まず法定休日なしで数え、働いた暦の日を集めてから法定休日の日を決めて数え直す。
         期間の初めの週は前の期間の日も見る（DB は打刻と予定を期間の7日前から返すので、7日前に始まる夜勤の明けも拾う）。曜日で決める時・決めない時はこの道を通らない */
      var weekWarn = null;
      if (cfg.legal_holiday === LH_WEEK) {
        var touched = {}, wFrom = addDays(first, -7);
        for (j = 0; j < blocks.length; j++) {
          var bw = blocks[j];
          if (bw.work_date < wFrom || bw.work_date > lastD) continue;
          var cw = countBlock(bw, dnFor(bw), cfg, nowMs, null);
          if (!(cw.workMin > 0) || cw.countStart == null || cw.countEnd == null || cw.countEnd <= cw.countStart) continue;
          for (var td = jstDate(cw.countStart), tl = jstDate(cw.countEnd - 1), tg = 0; tg < 4; tg++) { touched[td] = 1; if (td === tl) break; td = addDays(td, 1); }
        }
        /* 決める日曜は、期間の初日の前日から末日の翌日まで（反証レビュー 2026-11-26）。末日の翌日の日曜は、末日（土曜）の夜勤のうち日曜にかかる部分のため
           （次の期間ではその塊は前の6日の日なので合計に入らない）。末日の翌日に始まる勤務はこの期間の打刻に無いが、その分は次の期間で数える */
        var wov = {}, wEnd = addDays(lastD, 1);
        for (var sd = addDays(first, -1); sd <= wEnd; sd = addDays(sd, 1)) {
          if (new Date(jstMs(sd, 12 * 60)).getUTCDay() !== 0) continue;   /* 週の終わり（日曜） */
          var allW = true;
          for (var wd0 = 6; wd0 >= 0 && allW; wd0--) if (!touched[addDays(sd, -wd0)]) allW = false;
          if (allW) wov[sd] = true;
        }
        holOv[st.staff_id] = wov;
        /* 前の6日に入る日曜（初日の前日より前）は、その週の月曜が DB の返す7日前より前にあり、前の月分で法定休日にしたかを確かめられない。
           変形なし（週40時間を前の6日から積む）の時だけ、確かめられる日に全部勤務がかかる日曜を知らせる（法定休日にせず週40時間に積む＝多く数える側・反証レビュー 2026-11-26） */
        if (!cfg.variableMonth) for (var ls = leadFirst; ls < addDays(first, -1); ls = addDays(ls, 1)) {
          if (new Date(jstMs(ls, 12 * 60)).getUTCDay() !== 0) continue;
          var seen = true;
          for (var lw = 6; lw >= 0 && seen; lw--) { var ld0 = addDays(ls, -lw); if (ld0 >= wFrom && !touched[ld0]) seen = false; }
          if (seen) weekWarn = '法定休日（週の決まり）: 期間の前の日曜（' + mdOf(ls) + '）が前の月分で法定休日だったかを確かめられないため、週40時間の数えに入れています（法定外を多く数えている場合があります）';
        }
      }
      for (j = 0; j < blocks.length; j++) {
        var b = blocks[j];
        if (b.work_date < leadFirst || b.work_date > lastD) continue;
        var dnB = dnFor(b);
        var cb = countBlock(b, dnB, cfg, nowMs, holOv[st.staff_id]);
        /* 予定を使わず打刻どおりに数える人の、予定を無視した日の勤務: 予定の無い勤務の印を付けない・法定内残業に入れない（所定内に入る）・予定の無い勤務の実働に足さない */
        if (freeKeep && cfg.freeStaff[st.staff_id] === true && b.start == null && !freeKeep[st.staff_id + '|' + b.work_date]) {
          cb.flags = cb.flags.filter(function (f) { return f !== 'no_schedule'; });
          cb.overtimeMin = 0;
          Object.defineProperty(cb, 'freeCount', { value: true, enumerable: false, writable: true, configurable: true });
        }
        /* v5 段4: 1日の特別休暇・代休の日は、打刻の無い予定の塊を打刻なし・まだ出勤していないにしない（休みの日として扱う） */
        if (!cb.punches.length && (absBy[st.staff_id + '|' + b.work_date] || []).some(function (x) { return (x.kind === 'special' || x.kind === 'comp') && x.minutes == null; })) {
          cb.flags = cb.flags.filter(function (f) { return f !== 'no_punch' && f !== 'not_in_yet'; });
        }
        if (!b.start && cb.office === null) cb.office = st.office || null;
        if (!b.start && cb.office) { cb.officeShare = {}; cb.officeShare[cb.office] = 1; }
        /* v6 反証レビュー（2026-11-24・low）: 締めた後の打刻の印には、その塊の休憩の打刻（breakPunches）も入れる */
        var lkList = cb.breakPunches && cb.breakPunches.length ? cb.punches.concat(cb.breakPunches) : cb.punches;
        if (lockedMs != null) for (var q = 0; q < lkList.length; q++) {
          var src = (punchBy[st.staff_id] || []).filter(function (p) { return p.id === lkList[q].id; })[0];
          if (src && toMs(src.created_at) > lockedMs && cb.flags.indexOf('after_lock') < 0) cb.flags.push('after_lock');
        }
        (byDate[b.work_date] = byDate[b.work_date] || []).push(cb);
      }
      for (var pk in paidBy) if (pk.indexOf(st.staff_id + '|') === 0) { var pd = pk.split('|')[1]; byDate[pd] = byDate[pd] || []; }
      for (var lk1 in leaveBy) if (lk1.indexOf(st.staff_id + '|') === 0) { var ld = lk1.split('|')[1]; byDate[ld] = byDate[ld] || []; }
      for (var ak in absBy) if (ak.indexOf(st.staff_id + '|') === 0) { var ad0 = ak.split('|')[1]; byDate[ad0] = byDate[ad0] || []; }
      for (var mk0 in markBy) if (mk0.indexOf(st.staff_id + '|') === 0) { var md0 = mk0.split('|')[1]; byDate[md0] = byDate[md0] || []; }
      var dates = Object.keys(byDate).sort(), days = [];
      var sbDiff = cfg.staffBreak && Object.prototype.hasOwnProperty.call(cfg.staffBreak, st.staff_id) ? Math.max(0, cfg.staffBreak[st.staff_id] - Math.round(cfg.breakH * 60)) : 0;   /* 人ごとの休憩がシフトの休憩を超える分（有給の1日を短くする） */
      var sum = { workDays: 0, paidDays: 0, paidMin: 0, workMin: 0, schedInMin: 0, overtimeMin: 0, legalOverMin: 0, nightMin: 0,
        lateCount: 0, lateMin: 0, earlyLeaveCount: 0, earlyLeaveMin: 0, noPunchDays: 0, reviewCount: 0, byOffice: {}, warnings: [],
        absentDays: 0, uncountedMin: 0, holidayMin: 0,
        legalInOverMin: 0, over60Min: 0, nightShiftCount: 0, schedDays: 0, counts: {}, weekOverMin: 0, frameOverMin: 0,
        hourlyPaidMin: 0, specialPaidMin: 0, specialPaidDays: 0, specialUnpaidDays: 0, compDays: 0,   /* v5 段4: 休暇の種類（無い時は 0） */
        hourlyPaidEffMin: 0, hourlyPaidOffMin: 0, specialPaidOffDays: 0, absentPartMin: 0,
        noSchedWorkMin: 0, holidayWorkDays: 0,
        legalFrameMin: 0, weeks: {},   /* 2026-12-02: 見せるだけ（個人の月のタイムカード）。期間の法定の総枠と、週ごとの「週40時間を当てる前の法定内／当てて法定外になった分／その週の上限／前の月分の日の分」。数える値は変えない・締めの控えには入れない */
        paidNoSchedDays: 0, paidNoSchedMin: 0, paidOffDays: 0, holidayDaysMin: [] };   /* 反証レビュー（2026-11-21）: 予定の無い日の有休の日数と分（時給の有休を1日の所定時間で払う分）・働いていない日の有休の日数（日給の有休）・全部が法定休日の日ごとの実働（日給の休日の差） */   /* 給与の額の直し（代表者の決定 2026-11-20）: 予定の無い勤務の実働の分（月給の警告に使う）・法定休日に働いた日の数（日給の基本給の日数から除く） */   /* absentPartMin: 欠勤の印の日の休暇で埋まらない残り（半日ちょうどは absentDays に 0.5 日） */   /* 給与段4 の反証レビュー: 時間単位の有休の効く分・働いていない日の効く分・働いていない日の有給の特別休暇 */
      var leadDays = [], liDay = 0, seqOf = {}, schedDone = 0;
      /* 手当と別に支給する残業の印（kintai_days.ot_sep・care-backend 統合 0240・代表者の決定 2026-12-21）: 印の日の時間外（法定外）の分を sepOverMin に数える。
         sepDay＝日の法定外のうち予定の外（早出・残業・予定の無い勤務）から出た分（法定外休日の勤務の日は日の法定外の全部）、sepWeek＝変形なしの週40時間の超過がその日の予定の外に当たった分、
         sepLi＝印の日に法定内残業の候補として残った分（変形ありの週・総枠の超過は日に割り付けないので、この分から先に法定外になったとみなす＝払い過ぎ側・仮置き）。印の無い月は 0 */
      var sepDates = {}, sepDay = 0, sepWeek = 0, sepLi = 0;
      /* freee の月の集計を取り込んだ人の「予定から数える鍵」（2026-11-23・下の importSum だけが使う。取り込みの無い人の数には効かない） */
      var schedCnt = {}, paidCnt = {}, schedNight = 0, schedWorkDays = 0;
      for (j = 0; j < dates.length; j++) {
        var date = dates[j], bl = byDate[date].sort(function (x, y) { return (x.schedStart || x.countStart || 0) - (y.schedStart || y.countStart || 0); });
        var dw = 0, dsw = 0, dflags = [], noPunchAll = bl.length > 0, dnote = dayBy[st.staff_id + '|' + date];
        var dhol = 0, dunc = 0, dabs = false, dot = 0, dLate = 0, dEarly = 0, dLateN = 0, dEarlyN = 0, dIn = 0;
        if (date < first) {
          /* 前の6日分（前の月分の日）は週40時間の積み上げにだけ使う（日の一覧・合計・要確認に入れない） */
          for (var lx = 0; lx < bl.length; lx++) { dw += bl[lx].workMin; dsw += bl[lx].schedWork; dhol += bl[lx].holidayMin; dot += bl[lx].overtimeMin; }
          var lLegal = dnote && dnote.hol_out === true ? Math.max(0, dw - dhol) : Math.max(0, dw - dhol - (cfg.variableMonth ? Math.max(480, dsw) : 480));
          seqOf[date] = daySeq(bl, dhol, lLegal);
          leadDays.push({ date: date, workMin: dw, holidayMin: dhol, legalOverMin: lLegal, lead: true });
          continue;
        }
        for (var x = 0; x < bl.length; x++) {
          var c = bl[x];
          dw += c.workMin; dsw += c.schedWork; dot += c.overtimeMin;
          if (c.night && c.workMin > 0) sum.nightShiftCount++;
          if (c.night && c.schedWork > 0) schedNight++;   /* 予定の夜勤の塊（取り込んだ人だけが使う） */
          if (c.flags.indexOf('no_punch') < 0) noPunchAll = false;
          sum.nightMin += c.nightMin; sum.overtimeMin += c.overtimeMin;
          if (c.lateMin > 0 && !(dnote && dnote.hol_out === true)) { sum.lateCount++; sum.lateMin += c.lateMin; dLate += c.lateMin; dLateN++; }
          if (c.earlyLeaveMin > 0 && !(dnote && dnote.hol_out === true)) { sum.earlyLeaveCount++; sum.earlyLeaveMin += c.earlyLeaveMin; dEarly += c.earlyLeaveMin; dEarlyN++; }
          for (var fl = 0; fl < c.flags.length; fl++) if (dflags.indexOf(c.flags[fl]) < 0) dflags.push(c.flags[fl]);
          if (needsReview(c)) sum.reviewCount++;   /* 要確認は勤務（塊）ごとに1件（印の数で数えない・指摘15）。確認済みの塊は数えない（v2-3） */
          dhol += c.holidayMin; dunc += c.uncountedMin;
          if (c.absent) dabs = true;
          if (c.sched) dIn += Math.min(c.workMin, c.schedWork);   /* 予定の中で働いた分（時間単位の有休の効く分に使う） */
          else if (!c.freeCount && !(dnote && dnote.hol_out === true)) sum.noSchedWorkMin += c.workMin;   /* 予定の無い勤務の実働（全部が法定内残業に入る分・給与が月給の人に警告を出す） */
          for (var of in c.officeShare) sum.byOffice[of] = (sum.byOffice[of] || 0) + c.workMin * c.officeShare[of];
        }
        var paidMin = paidBy[st.staff_id + '|' + date] || 0;
        /* 本人の希望で休憩を長く取る人は、有給の1日もその分短く数える（休憩2時間の人は7時間・本人の答え 2026-12-09）。
           シフトの有休の行の1日（6時間以上）と予定の無い日の手入力の有休の既定（480分）から、シフトの休憩を超えた分を引く */
        if (sbDiff && paidMin >= 360) paidMin = Math.max(0, paidMin - sbDiff);
        var shiftPaid = paidMin;
        /* 夜勤を有給で休んだ明けの日に夜勤入りもあるマス「有)(21」（代表者の決定 2026-12-01: 夜勤1回分の有給は明けの日に1日）。
           同じマスから出た夜勤入りの予定はその夜からの勤務で、有給の日の所定ではない。有休の日数の比の式では、同じ記号の夜勤の予定を所定に入れない（入れると 0.5日に落ちる） */
        /* 対象は「有)」の形の記号だけ（「日1 有」「有 (21」など前からの書き方の数え方は変えない・反証レビュー2）。夜勤の塊は区分の行の記号を空白でつなぐので、語に分けて照らす */
        /* 記号の部品（shift-symbols.js）を読まない画面（給与）でも同じに数えるため、文字の形だけで見る（有休の行の記号で、頭が「休みの記号＋)」） */
        var pSymD = (paidSym[st.staff_id + '|' + date] || []).filter(function (sy) { return /^[^()0-9:\-（）０-９：\s]+[)）]/.test(String(sy)); });
        var dswP = dsw, dwP = dw;
        for (var xp = 0; xp < bl.length; xp++) {
          if (!bl[xp].night || !bl[xp].symbol) continue;
          var bt = String(bl[xp].symbol).split(' '), hit = false;
          for (var bi = 0; bi < bt.length; bi++) if (pSymD.indexOf(bt[bi]) >= 0) { hit = true; break; }
          if (hit) { dswP -= bl[xp].schedWork; dwP -= bl[xp].workMin; }
        }
        if (dswP < 0) dswP = 0;
        if (dwP < 0) dwP = 0;
        /* v4（L8）: 手で入れた有休の日は、手入力の日数（0.5 か 1）で数える。有休時間＝その日の予定の実働（無ければ480分）× 日数（半日は半分）。
           v5（反証A6 2026-11-20）: シフトの有休の行もある日も、日数は手入力を正にする（有給の台帳・画面の文「手入力の方を数える」とそろえる。前はシフトの日数を数えていた）。
           シフトの行もある日の有休時間は、シフトの有休の時間のまま（下の比の式で決まるシフトの日数より手入力の日数が少ない時だけ、その割合で減らす。
           増やす向きには変えない＝1日の時間の基準は代表者の判断待ち（A7）のため広げない）。シフトと手入力の日数が同じ日は今までと同じ値。
           シフトの行もある日は leaveUse の印を付けない（有給の台帳がシフトの日として拾ってから手入力で置き換え、「シフトの有休もある日」と出すため） */
        var lu = leaveBy[st.staff_id + '|' + date], luDays = 0;
        if (lu) {
          luDays = +lu.days === 0.5 ? 0.5 : 1;
          if (shiftPaid > 0) { var pdShift = shiftPaid / (dswP > 0 ? dswP + shiftPaid : 480) <= 0.5 ? 0.5 : 1; if (luDays < pdShift) paidMin = Math.round(shiftPaid * luDays / pdShift); }
          else paidMin = Math.round((dsw > 0 ? dsw : 480 - sbDiff) * luDays);
        }
        /* 半日有休の日の予定の外の勤務（本人指示 2026-12-14「計算を直して」）: 勤務の塊の残業は「実働 − 予定の実働」で、その日の手入力の有休を入れていない。
           午前を有休にして午後から出て予定の終わりの後まで働いた日は、予定の中の有休＋実働が予定を超えても残業 0分になり、超えた分がどこにも払われなかった
           （遅刻の差し引きの方は有休を入れて数えるので 0分）。予定のある日の手入力の有休（シフトの有休の行の無い日）だけ、
           予定の時刻の外（開始より前・終わりより後）で数えた時間を上限に、有休＋予定のある塊の実働が予定の実働を超えた分を、
           残業に足りない分だけ後ろの予定のある塊から残業に足す（時刻の後ろ＝法定内残業の候補・日の法定外は実働だけで数えるので変えない）。
           予定の時刻の中だけで働いた日（午前を有休にして 13〜18時の予定どおり）は、有休の時間と休憩の置き場の差で超えて見えても足さない。
           時間単位の有休・半日の特別休暇・代休の日はまだ足さない（仮置き） */
        if (luDays && !shiftPaid && dsw > 0 && paidMin > 0) {
          /* 上限は塊ごとの「予定の時刻の外で数えた区間の長さ（中抜けを入れない・outMin）」。足す先も、その外の時間がある塊（足りない分だけ・後ろから）にする
             （分割勤務で前の塊の早出を、予定の中だけで働いた後ろの塊に付けない・反証レビュー 2026-12-14） */
          var luSw = 0, luOt = 0, luOut = 0, lxb, lb;
          for (lxb = 0; lxb < bl.length; lxb++) {
            lb = bl[lxb];
            if (!lb.sched) continue;
            luSw += lb.workMin; luOt += Math.max(0, lb.overtimeMin || 0);
            luOut += Math.max(0, (lb.outMin || 0) - Math.max(0, lb.overtimeMin || 0));
          }
          var luAdd = Math.min(luOut, Math.max(0, Math.max(0, luSw + paidMin - dsw) - luOt));
          for (lxb = bl.length - 1; lxb >= 0 && luAdd > 0; lxb--) {
            var lc = bl[lxb];
            if (!lc.sched) continue;
            var lroom = Math.min(Math.max(0, (lc.outMin || 0) - Math.max(0, lc.overtimeMin || 0)), Math.max(0, lc.workMin - Math.max(0, lc.overtimeMin || 0))), lm = Math.min(luAdd, lroom);
            if (lm > 0) { lc.overtimeMin = Math.max(0, lc.overtimeMin || 0) + lm; sum.overtimeMin += lm; luAdd -= lm; }
          }
        }
        (paidSym[st.staff_id + '|' + date] || []).forEach(function (sy) { sum.counts[sy] = (sum.counts[sy] || 0) + 1; });
        /* 法定外休日の勤務の印（kintai_days.hol_out・代表者の決定 2026-12-15「印を作って freee と同じに」）: 事務所が付けた日は、
           その日に数えた実働を全部日の法定外（時間外）にし、週40時間・変形の総枠・所定日数に入れない（勤怠管理Plus の「法定外休日」と同じ払い方・仮置き）。
           法定休日に当たる分は法定休日が先。所定の日でないので遅刻・早退・欠勤・予定の無い勤務の警告にも数えない（反証レビュー 2026-12-15）。印の無い日の数え方は変えない */
        var holOut = !!(dnote && dnote.hol_out === true);
        if ((dsw > 0 && !holOut) || paidMin > 0) sum.schedDays++;   /* 所定日数＝働く予定か有休のある日（仮置き）。法定外休日の勤務の日は数えない */
        if (dw > 0) (workSym[st.staff_id + '|' + date] || []).forEach(function (sy) { if (pSymD.indexOf(sy) < 0) sum.counts[sy] = (sum.counts[sy] || 0) + 1; });   /* 「有)(21」は有休の側で1回数えた（同じマスを2回にしない・2026-12-01） */   /* 働いた日の予定の記号ごと */
        /* 取り込んだ人だけが使う: 予定の働く日の記号を「予定どおり働いた」として数える（有休の記号は上と同じ） */
        (paidSym[st.staff_id + '|' + date] || []).forEach(function (sy) { paidCnt[sy] = (paidCnt[sy] || 0) + 1; schedCnt[sy] = (schedCnt[sy] || 0) + 1; });
        if (dsw > 0) { schedWorkDays++; (workSym[st.staff_id + '|' + date] || []).forEach(function (sy) { if (pSymD.indexOf(sy) < 0) schedCnt[sy] = (schedCnt[sy] || 0) + 1; }); }
        /* 法定休日の労働は法定外残業に重ねない（v2-9）。legal_holiday が null なら dhol は 0 で従来どおり */
        var legal = holOut ? Math.max(0, dw - dhol) : Math.max(0, dw - dhol - (cfg.variableMonth ? Math.max(480, dsw) : 480));
        sum.legalOverMin += legal; sum.workMin += dw;
        /* 日の法定内残業＝予定を超えた実働（早出・後ろの残業・予定の無い勤務。法定休日でない分）のうち、日の法定外（時刻の後ろ）に入らない分
           （週・総枠の超過は月の合計の後で引く） */
        seqOf[date] = daySeq(bl, dhol, legal);
        var dLi = seqLi(seqOf[date]); liDay += dLi;
        if (dnote && dnote.ot_sep === true && dw > 0) {
          sepDates[date] = 1;
          sepDay += holOut ? legal : Math.min(legal, seqLi(daySeq(bl, dhol, 0)));
          sepLi += dLi;
        }
        if (!holOut) schedDone += Math.max(0, Math.min(dsw, dw - dhol - legal - dLi));   /* frameSched 用: 予定の中で実際に働いた分（法定休日・日の法定外・予定を超えた分を除く） */
        if (dw > 0) sum.workDays++;
        /* 有休日数は 0.5 刻み: 有休分 ÷ その日の所定（働く予定もある日は 予定の実働＋有休分・無ければ 480）が 0.5 以下なら 0.5、超えれば 1（仮置き v2-6） */
        var pdays = 0;
        if (luDays) { pdays = luDays; sum.paidDays += pdays; sum.paidMin += paidMin; }
        else if (paidMin > 0) { pdays = paidMin / (dswP > 0 ? dswP + paidMin : 480) <= 0.5 ? 0.5 : 1; sum.paidDays += pdays; sum.paidMin += paidMin; }
        if (pdays > 0 && dswP === 0) { sum.paidNoSchedDays += pdays; sum.paidNoSchedMin += paidMin; }   /* 「有)(21」は夜の勤務を除いて「有)」だけの日と同じに払う（2026-12-01） */   /* 予定の無い日の有休（シフトの「有」の日・手入力で予定の無い日） */
        if (pdays > 0 && dwP === 0) sum.paidOffDays += pdays;   /* 「有)(21」の夜の実働はその夜からの勤務（日給の有休を落とさない・反証レビュー2） */   /* 働いていない日の有休（日給は働いた日の有休を上乗せしない） */
        if (noPunchAll && bl.length && paidMin === 0) sum.noPunchDays++;
        /* 給与段4 の反証レビュー（2026-11-20・1）: 欠勤の印がある日でも、その日に休暇（特別休暇・代休・時間単位の有休）があれば欠勤に数えず、休暇として1回だけ数える */
        var ablA = absBy[st.staff_id + '|' + date];
        var absentDay = dabs && !holOut && dw === 0 && paidMin === 0 && !(ablA && ablA.length), absPart = 0;
        if (absentDay) sum.absentDays++;
        else if (dabs && !holOut && dw === 0 && paidMin === 0) {
          /* 再確認の反証（2026-11-20）: 欠勤の印の日に休暇が半日・数時間分だけの時は、休暇で埋まらない残り（1日の時間−休暇の分）を欠勤に数える。
             1日の時間はその日の予定の実働（無ければ設定の1日の所定の時間）。残りが半日ちょうどなら欠勤 0.5日、それ以外は分（absentPartMin）で持つ（仮置き） */
          var dRef = dsw > 0 ? dsw : dayMinCfg, lvA = 0;
          ablA.forEach(function (a) {
            if (a.kind === 'hourly_paid') lvA += Math.min(a.minutes, dRef);
            else if (a.kind === 'special' || a.kind === 'comp') lvA += a.minutes == null ? dRef : a.minutes;
          });
          absPart = Math.max(0, dRef - lvA);
          if (absPart > 0 && absPart * 2 === dRef) sum.absentDays += 0.5;
          else if (absPart > 0) sum.absentPartMin += absPart;
        }
        sum.holidayMin += dhol; sum.uncountedMin += dunc;
        /* 法定休日に働いた日＝その日の実働が全部法定休日に入る日だけ（日給の基本給の日数から除く）。一部だけかかる日（土曜22時〜日曜7時の夜勤など）は数えず、
           基本給の日数に残して、休日労働はかかった分だけ払う（多く払う側・仮置き 2026-11-21） */
        if (dw > 0 && dhol === dw) { sum.holidayWorkDays++; sum.holidayDaysMin.push(dhol); }
        var dayRow = { date: date, blocks: bl, paidMin: paidMin, workMin: dw, schedWorkMin: dsw, legalOverMin: legal, flags: dflags, note: dnote || null,
          paidDays: pdays, holidayMin: dhol, uncountedMin: dunc, absent: absentDay, mark: (dnote && dnote.day_mark) || null };
        if (holOut) dayRow.holOut = true;   /* 法定外休日の勤務の印のある日だけ（無い日の形は今までどおり） */
        if (sepDates[date]) dayRow.otSep = true;   /* 手当と別に支給する残業の印のある日だけ（0240・無い日の形は今までどおり） */
        if (absPart > 0) dayRow.absentPartMin = absPart;   /* 欠勤の印の日の、休暇で埋まらない残り（分・ある日だけ） */
        if (luDays && !shiftPaid) dayRow.leaveUse = { id: lu.id || null, days: luDays };   /* 手入力の有休を数えた日だけの印（無い日の形は今までどおり） */
        /* v5 段4: 休暇の種類。時間単位の有休は月の paidMin に足す（日の paidMin・paidDays・所定日数・打刻なしの日の判定は今のまま＝上で決めた値）。
           特別休暇・代休の1日の分はその日の予定の実働（無ければ1日の所定の時間）・半日は入れた分 */
        var abl = absBy[st.staff_id + '|' + date], mks = markBy[st.staff_id + '|' + date], eff = 0, halfLv = 0;
        if (abl || mks) {
          var hourly = 0;
          (abl || []).forEach(function (a) {
            if (a.kind === 'hourly_paid') { hourly += a.minutes; return; }
            var dn = a.minutes == null ? 1 : 0.5, mm = a.minutes == null ? (dsw > 0 ? dsw : dayMinCfg) : a.minutes;
            if (a.minutes != null) halfLv += a.minutes;   /* 半日の特別休暇・代休の分（下で遅刻・早退から差し引く） */
            if (a.kind === 'special' && a.paid && dw === 0) sum.specialPaidOffDays += dn;   /* 働いていない日の有給の特別休暇（日給はこの日数だけ払う） */
            if (a.kind === 'special') { if (a.paid) { sum.specialPaidMin += mm; sum.specialPaidDays += dn; } else sum.specialUnpaidDays += dn; }
            else if (a.kind === 'comp') sum.compDays += dn;
          });
          /* 時間単位の有休が効く分（給与段4 の反証レビュー 2026-11-20・4・7）＝その日の所定の時間のうち働かなかった分まで:
             予定のある日は min(入れた分, 予定の実働−予定の中で働いた分)・予定の無い日は働いていない時だけ1日の所定の時間まで。
             効く分を paidMin（時給の基本給）に足し、hourlyPaidEffMin に持つ。働いていない日の効く分は hourlyPaidOffMin（日給はこれだけ払う）。hourlyPaidMin は入れた分のまま */
          if (hourly) {
            eff = dsw > 0 ? Math.min(hourly, Math.max(0, dsw - dIn)) : (dw === 0 ? Math.min(hourly, dayMinCfg) : 0);
            sum.hourlyPaidMin += hourly; sum.hourlyPaidEffMin += eff; sum.paidMin += eff; dayRow.hourlyPaidMin = hourly;
            if (dw === 0) sum.hourlyPaidOffMin += eff;
            if (eff !== hourly) dayRow.hourlyPaidEffMin = eff;
          }
          dayRow.absences = (abl || []).concat(mks || []);
        }
        /* 遅刻・早退の月の合計（月給の遅刻早退の控除）は「足りない実働」までにする（給与の額の直し・代表者の決定 2026-11-20）。
           遅刻・早退は時計の時間（予定の休憩の時間を含む）で数えるので、その日の遅刻＋早退を
           max(0, 予定の実働 − 予定の中で働いた分 − 手入力の有休 − 時間単位の有休の効く分 − 半日の特別休暇・代休の分) で切る。
           シフトの有休の行のある日は有休の分を引かない（仮置き）: シフトのマスの「有 13-18」は有休の行（1日分）と働く分（13〜18時）だけの勤務の行になり、
           遅刻・早退はもう働く分の予定で数えているため（引くと 13時より遅れた本当の遅刻まで消える）。手入力の有休はその日の予定の実働の半分・全部として数える
           例: 9〜18時（休憩60分）の日に 13時に帰ると早退は時計で300分・足りない実働は240分。30分遅れて残業を認めて所定どおり働いた日は0分。
           切るのは遅刻の分から先。切って0になった日は回数からも外す。日の塊の遅刻・早退の印と分はそのまま（画面に出す）。
           休暇のある日だけ、日の行に差し引いた分（hourlyOffsetMin）を書く（休暇の無い日の日の行の形は今までどおり） */
        if (dsw > 0 && dLate + dEarly > 0) {
          var luIn = luDays && !shiftPaid ? paidMin : 0;   /* 予定の中の有休（手入力の有休だけ・シフトの有休の行のある日は 0） */
          var short0 = Math.max(0, dsw - dIn - luIn - eff - halfLv), off0 = Math.max(0, dLate + dEarly - short0);
          if (off0 > 0) {
            var cutL = Math.min(off0, dLate), cutE = Math.min(off0 - cutL, dEarly);
            if (cutL) { sum.lateMin -= cutL; if (cutL === dLate) sum.lateCount -= dLateN; }
            if (cutE) { sum.earlyLeaveMin -= cutE; if (cutE === dEarly) sum.earlyLeaveCount -= dEarlyN; }
            if ((cutL || cutE) && (luIn + eff + halfLv > 0)) dayRow.hourlyOffsetMin = cutL + cutE;
          }
        }
        days.push(dayRow);
      }
      /* 週・期間の枠を超えた分も法定外（労基法32条・指摘11）。日の法定外として数えた分は二重に数えない。
         変形なし: 週（weekStartDow 始まり）の頭から日ごとに（実働−日の法定外−法定休日）を積み上げ、40時間を超えた分をその日の属する月分に付ける。
           期間の初日をまたぐ週は前の6日分も積み上げる（0101・期間をまたいで正しく数える。前の月分の日に付く分はこの月分に入れない）
         変形あり（1か月単位・起算日＝期間の初日・0101）: 日 → 週 → 総枠の順に、前の段の分を除いて数える
           週: 期間で切った週（weekStartDow 始まり）の（実働−日の法定外−法定休日）が、その週の予定の実働と40時間の長い方を超えた分。
               期間の端の7日に満たない週の40時間は 40時間×その週の期間の日数÷7（切り捨て・仮置き。40時間のままより法定外が多くなる＝多く払う側。
               端の週の扱いは社労士に確かめる・2026-11-19 反証レビューの指摘5）
           総枠: 期間の（実働−日−週の法定外−法定休日）が 40時間×期間の日数÷7（切り捨て）を超えた分 */
      var frameCut = 0;
      var dailyLegal = sum.legalOverMin, weekLegal = 0, weekFromLi = 0, wi, wk, dd, dow, wkey;
      var weekOf = function (date) { var dw0 = new Date(jstMs(date, 12 * 60)).getUTCDay(); return addDays(date, -((dw0 - cfg.weekStartDow + 7) % 7)); };
      if (!cfg.variableMonth) {
        var acc = {}, all2 = leadDays.concat(days);
        for (wi = 0; wi < all2.length; wi++) {
          dd = all2[wi]; wkey = weekOf(dd.date);
          var before = acc[wkey] || 0, after = before + dd.workMin - dd.legalOverMin - dd.holidayMin;
          acc[wkey] = after;
          /* その日に40時間を超えた分は、その日の時刻の後ろから当たる（後ろの残業 → 予定の中 → 早出の順。分割勤務は後ろの塊から）。
             当たった所が法定内残業の候補なら法定内残業から、予定の中なら所定内から減る（週の予定が40時間を超える週・反証レビューの指摘2） */
          var inc = Math.max(0, after - 2400) - Math.max(0, before - 2400);
          var wr = sum.weeks[wkey] || (sum.weeks[wkey] = { inMin: 0, overMin: 0, capMin: 2400, leadMin: 0 });
          if (!dd.lead && sepDates[dd.date] && inc > 0) sepWeek += tailLi(seqOf[dd.date] || [], inc);   /* 0240: 印の日に当たった週の超過のうち予定の外の分 */
          if (!dd.lead) { weekLegal += inc; weekFromLi += tailLi(seqOf[dd.date] || [], inc); wr.inMin += dd.workMin - dd.legalOverMin - dd.holidayMin; wr.overMin += inc; }
          else wr.leadMin += dd.workMin - dd.legalOverMin - dd.holidayMin;   /* 見せるだけ: 期間の初日をまたぐ週の、前の月分の日の法定内（週40時間の積み上げに入る） */
        }
      } else {
        var wsum = {}, wsch = {};
        for (wi = 0; wi < days.length; wi++) {
          dd = days[wi]; wkey = weekOf(dd.date);
          wsum[wkey] = (wsum[wkey] || 0) + dd.workMin - dd.legalOverMin - dd.holidayMin;
          wsch[wkey] = (wsch[wkey] || 0) + (dd.holOut ? 0 : (dd.schedWorkMin || 0));   /* 法定外休日の勤務の日の予定は週の上限に入れない */
        }
        for (wk in wsum) {
          var ws = wk < first ? first : wk, we = addDays(wk, 6); if (we > lastD) we = lastD;
          var nd0 = periodDays({ from: ws, to: we });
          var cap = nd0 >= 7 ? 2400 : Math.floor(2400 * nd0 / 7);
          var wov = Math.max(0, wsum[wk] - Math.max(cap, wsch[wk]));
          weekLegal += wov; sum.weeks[wk] = { inMin: wsum[wk], overMin: wov, capMin: Math.max(cap, wsch[wk]), leadMin: 0 };   /* 見せるだけ: 週の上限＝予定の実働と40時間（端の週は日割り）の多い方 */
        }
        weekFromLi = weekLegal;   /* 変形ありの週の超過は予定の週の実働を超えた所から出る＝法定内残業から引く */
        var frame = Math.floor(2400 * periodDays(per) / 7);
        /* 2026-12-19 代表者の決定「freee に合わせる」: frameSched の時は、総枠を法定の総枠と「予定の中で実際に働いた分」の多い方にする
           （予定どおりの勤務は総枠を超えても法定外にしない）。欠勤・有休の日の予定と法定休日の予定は入れない（予定を超えた勤務が漏れないように・反証レビュー 2026-12-19）。
           36協定の判定には法定の総枠で数えた値を残す（frameCut＝この設定で法定外から外した分）。鍵の無い時は今までどおり */
        var frameOverLaw = Math.max(0, sum.workMin - dailyLegal - weekLegal - sum.holidayMin - frame);
        if (cfg.frameSched === true && schedDone > frame) frame = schedDone;
        sum.frameOverMin = Math.max(0, sum.workMin - dailyLegal - weekLegal - sum.holidayMin - frame);
        frameCut = frameOverLaw - sum.frameOverMin;
      }
      sum.weekOverMin = weekLegal;
      sum.legalFrameMin = Math.floor(2400 * periodDays(per) / 7);   /* 見せるだけ: 期間の法定の総枠（40時間×日数÷7・分の端数は切り捨て）。変形を使わない時は参考の値 */
      sum.legalOverMin += weekLegal + sum.frameOverMin;
      for (var ko in sum.byOffice) sum.byOffice[ko] = Math.round(sum.byOffice[ko]);
      /* v5 段3: 月の30分丸めの前の法定外と休日労働（36協定の判定に使う・反証レビュー 2026-11-20 の指摘4）。後ろの上限（総労働−休日労働）も同じに当てる。
         丸めない時は legalOverMin と同じ値。休日労働は今も丸めないので holidayMin と同じ値 */
      var legalRaw = Math.min(sum.legalOverMin + frameCut, Math.max(0, sum.workMin - sum.holidayMin));
      var legalPre = sum.legalOverMin;   /* 0240: 月の30分丸めの前の法定外（印の日の分が全部に当たる月の判定だけに使う） */
      if (cfg.monthRound30) { sum.overtimeMin = round30(sum.overtimeMin); sum.legalOverMin = round30(sum.legalOverMin); sum.nightMin = round30(sum.nightMin); }
      /* 重ならない4つに分ける（0101・給与の契約 §2）: 法定休日 → 法定外 → 法定内残業 → 所定内。和は workMin。
         法定内残業＝日ごとの（予定を超えた実働のうち日の法定外でない分）の合計から、週・総枠の超過を引いた分（週・総枠の超過が予定の中の時間から出た分は所定内から減る）。
         所定内＝残り（予定の中で法定外になった分は法定外に入る） */
      sum.legalOverMin = Math.min(sum.legalOverMin, Math.max(0, sum.workMin - sum.holidayMin));
      sum.legalInOverMin = Math.max(0, Math.min(liDay - weekFromLi - sum.frameOverMin, sum.overtimeMin, sum.workMin - sum.holidayMin - sum.legalOverMin));
      sum.schedInMin = sum.workMin - sum.holidayMin - sum.legalOverMin - sum.legalInOverMin;
      sum.over60Min = Math.max(0, sum.legalOverMin - 3600);
      /* 0240: 手当と別に支給する残業の分。変形ありは週・総枠の超過を印の日の法定内残業の候補から先に当てる。月の30分丸め・人ごとの切り捨ての後の法定外を超えない */
      var sepRaw = sepDay + (cfg.variableMonth ? Math.min(sepLi, weekLegal + sum.frameOverMin) : sepWeek);
      /* 印の日の分が丸める前の法定外の全部に当たる月は、丸めで切り上がった分も別に支給する（含む分へ吸われないように・反証レビュー 2026-12-21）。印が一部の月は丸めた後の法定外で切るだけ */
      sum.sepOverMin = legalPre > 0 && sepRaw >= legalPre ? sum.legalOverMin : Math.max(0, Math.min(sepRaw, sum.legalOverMin));
      sum.legalOverRawMin = legalRaw; sum.holidayRawMin = sum.holidayMin;
      if (sum.legalOverMin >= cfg.overtimeMonthWarnH * 60 && cfg.overtimeMonthWarnH > 0) sum.warnings.push('法定外の時間が月' + cfg.overtimeMonthWarnH + '時間以上です（36協定の確認）');
      if (st.missingStaff) sum.warnings.push('職員の名簿に無い番号の記録です（シフトから外れた職員）');
      if (weekWarn) sum.warnings.push(weekWarn);
      /* 2026-11-23: freee の月の集計を取り込んだ人（DB の kintai_month_get が staff の行に month_import を付ける＝その月分の効いている取り込みだけ）は、
         合計を取り込みの値で作り直し、塊を要確認から外す（打刻は作らない・日の一覧はそのまま）。形の違う取り込みは使わない（要確認が残る＝締めない側） */
      var imp = importOf(st, ym, per);
      if (imp && imp.ok) {
        sum = importSum(imp.mi, sum, st, cfg, { schedCnt: schedCnt, paidCnt: paidCnt, schedNight: schedNight, schedWorkDays: schedWorkDays });
        for (j = 0; j < days.length; j++) {
          days[j].flags = days[j].flags.filter(function (f) { return f !== 'working' && f !== 'not_in_yet'; });
          for (var ib = 0; ib < days[j].blocks.length; ib++) {
            var ibk = days[j].blocks[ib];
            ibk.checked = true; ibk.working = false; ibk.imported = true;
            ibk.flags = ibk.flags.filter(function (f) { return f !== 'working' && f !== 'not_in_yet'; });
          }
        }
      } else if (imp) sum.warnings.push('freee から取り込んだ値の形か期間が違うため使っていません（締め日を変えた時は取り込み直してください。直らない時は管理者に知らせてください）');
      people.push({ staff: st, days: days, sum: sum });
    }
    /* 月全体の合計（v2-10・画面のまとめと CSV の事業所別の列に使う） */
    var totals = { workMin: 0, reviewCount: 0, absentDays: 0, paidMin: 0, uncountedMin: 0, holidayMin: 0, byOffice: {} };
    for (i = 0; i < people.length; i++) {
      var ps = people[i].sum;
      totals.workMin += ps.workMin; totals.reviewCount += ps.reviewCount; totals.absentDays += ps.absentDays;
      totals.paidMin += ps.paidMin; totals.uncountedMin += ps.uncountedMin; totals.holidayMin += ps.holidayMin;
      for (var tb in ps.byOffice) totals.byOffice[tb] = (totals.byOffice[tb] || 0) + ps.byOffice[tb];
    }
    return { ym: ym, period: per, config: cfg, people: people, totals: totals };
  }
  /* 要確認の一覧（v2-11）: 月の結果 → [{ staffId, date, marks:[要確認の印], blockIndex }] を日付順（同じ日は名簿順・塊の順）。
   * blockIndex は people[].days[].blocks の添字。確認済みの塊は入れない */
  function reviewList(month) {
    var out = [], n = 0;
    var people = (month && month.people) || [];
    for (var i = 0; i < people.length; i++) {
      var days = people[i].days || [];
      for (var j = 0; j < days.length; j++) {
        var bl = days[j].blocks || [];
        for (var k = 0; k < bl.length; k++) {
          if (!needsReview(bl[k])) continue;
          out.push({ staffId: people[i].staff.staff_id, date: days[j].date, marks: bl[k].flags.filter(function (f) { return REVIEW[f]; }), blockIndex: k, _n: n++ });
        }
      }
    }
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a._n - b._n; });
    for (i = 0; i < out.length; i++) delete out[i]._n;
    return out;
  }

  /* 1か月の合計の1時間未満を 30分未満は切り捨て・30分以上は切り上げ（基発150号の範囲） */
  function round30(m) { var r = m % 60; return r >= 30 ? m - r + 60 : m - r; }

  /* ── 5. CSV ── */
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   /* 表計算ソフトで式として読まれないように */
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function csvLine(arr) { return arr.map(csvCell).join(','); }
  function officeLabel(code, nameOf) { if (!code) return ''; var d = OFFICE_DIV[code] || code; return nameOf ? (nameOf(d) || d) : d; }

  var SUMMARY_HEAD = ['従業員コード', '氏名', '主事業所', '出勤日数', '有休日数', '総労働時間', '所定内', '残業', '法定外', '深夜', '遅刻回数', '遅刻時間', '早退回数', '早退時間', '打刻なし日数', '要確認件数'];
  var DAILY_HEAD = ['従業員コード', '勤務日', '出勤時刻', '退勤時刻', '休憩分', '実働', '深夜', '事業所', 'シフト記号', '備考'];
  /* v2-8: 末尾に足す列（buildCsv の opts.extraCols が true の時だけ出す＝既定の出力は v1 と同じ）。
     集計はこのあとに「実働_<事業所名>」を事業所ごと（施設・訪問・通所・その他の順）に足す */
  var SUMMARY_EXTRA_HEAD = ['欠勤日数', '有休時間', '数えなかった時間', '休日労働'];
  var DAILY_EXTRA_HEAD = ['氏名', '予定の開始', '予定の終わり', '打刻の出勤（生）', '打刻の退勤（生）', '残業', '休日労働', '有休時間', '印', '数えなかった時間', '数えなかった理由'];   /* 0120: 末尾の2列（数えなかった時間＝打刻のうち数えた区間の外の分・理由＝認めないと決めた早出・残業の理由） */
  var OFFICE_ORDER = ['facility', 'visit', 'day'];
  /* 0120: 日の塊の「数えなかった時間」（uncountedMin の合計）と、認めないと決めた理由（早出・残業の順・同じ文は1回） */
  function ngOf(blocks) {
    var min = 0, why = [];
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i]; min += b.uncountedMin || 0;
      if (b.ngEarly && why.indexOf('早出：' + b.ngEarly) < 0) why.push('早出：' + b.ngEarly);
      if (b.ngOt && why.indexOf('残業：' + b.ngOt) < 0) why.push('残業：' + b.ngOt);
    }
    return { min: min, why: why.join(' ／ ') };
  }

  /* opts: { month: computeMonth の結果, nameOf: 区分→事業所名（省略可）, extraCols: true で v2 の列を末尾に足す（省略は v1 の列だけ） }
   * 返す: { summary, daily, warnings:[文] } （どちらも CRLF・先頭に見出し）
   * 日ごとは 1人1日1行（同じ日の塊をまとめる: 出勤は最初・退勤は最後・休憩と実働と各内訳は合計・v2-7） */
  function buildCsv(month, opts) {
    opts = opts || {};
    var mode = month.config.csvTime, nameOf = opts.nameOf, warnings = [], ex = opts.extraCols === true;
    var i, j, k, offs = [];
    if (ex) {
      var seen = {};
      for (i = 0; i < month.people.length; i++) for (var oc in month.people[i].sum.byOffice) seen[oc] = 1;
      for (i = 0; i < OFFICE_ORDER.length; i++) if (seen[OFFICE_ORDER[i]]) { offs.push(OFFICE_ORDER[i]); delete seen[OFFICE_ORDER[i]]; }
      offs = offs.concat(Object.keys(seen).sort());
    }
    var sh = SUMMARY_HEAD.slice(), dh = DAILY_HEAD.slice();
    if (ex) {
      sh = sh.concat(SUMMARY_EXTRA_HEAD, offs.map(function (o) { return '実働_' + officeLabel(o, nameOf); }));
      dh = dh.concat(DAILY_EXTRA_HEAD);
    }
    var S = [csvLine(sh)], D = [csvLine(dh)];
    var uniq = function (arr) { var o = []; for (var u = 0; u < arr.length; u++) if (arr[u] !== '' && arr[u] != null && o.indexOf(arr[u]) < 0) o.push(arr[u]); return o; };
    for (i = 0; i < month.people.length; i++) {
      var p = month.people[i], st = p.staff, s = p.sum;
      var has = s.workMin > 0 || s.paidMin > 0 || s.noPunchDays > 0 || s.reviewCount > 0 || s.absentDays > 0;   /* 欠けた打刻だけ・欠勤だけの人も落とさない（指摘4） */
      if (!st.emp_code) { if (has) warnings.push((st.name || st.staff_id) + ' さんは従業員コードが無いので出していません'); continue; }
      if (!has) continue;
      var sr = [st.emp_code, st.name, officeLabel(st.office, nameOf), s.workDays, s.paidDays, fmtMin(s.workMin, mode), fmtMin(Math.max(0, s.workMin - s.overtimeMin), mode),
        fmtMin(s.overtimeMin, mode), fmtMin(s.legalOverMin, mode), fmtMin(s.nightMin, mode), s.lateCount, fmtMin(s.lateMin, mode),
        s.earlyLeaveCount, fmtMin(s.earlyLeaveMin, mode), s.noPunchDays, s.reviewCount];
      if (ex) {
        sr.push(s.absentDays || 0, fmtMin(s.paidMin, mode), fmtMin(s.uncountedMin, mode), fmtMin(s.holidayMin, mode));
        for (k = 0; k < offs.length; k++) sr.push(fmtMin(s.byOffice[offs[k]] || 0, mode));
      }
      S.push(csvLine(sr));
      for (j = 0; j < p.days.length; j++) {
        var d = p.days[j];
        if (d.paidMin > 0 && !d.blocks.some(function (b) { return b.workMin > 0; })) {
          var pr = [st.emp_code, d.date, '', '', 0, fmtMin(0, mode), fmtMin(0, mode), '', '有', '有休 ' + fmtMin(d.paidMin, 'hmm')];
          if (ex) { var pu = ngOf(d.blocks); pr.push(st.name, '', '', '', '', fmtMin(0, mode), fmtMin(0, mode), fmtMin(d.paidMin, mode), '', fmtMin(pu.min, mode), pu.why); }
          D.push(csvLine(pr));
          continue;
        }
        /* 打刻の欠けた日・欠勤の日も行に出す（指摘3）。勤務中・まだ出勤していない塊は出さない */
        var use = d.blocks.filter(function (b) { return b.countStart != null || b.absent || b.ngEarly || b.ngOt || b.flags.some(function (fx) { return REVIEW[fx]; }); });   /* 0120: 認めないと決めた塊は、前に要確認として出ていた行のまま落とさない（理由の無い月の行は前と同じ・反証レビュー 2026-11-21） */
        if (!use.length) continue;
        var cs = null, ce = null, br = 0, wm = 0, nm = 0, ot = 0, so = null, se = null, ri = null, ro = null, notes = [], marks = [], ofs = [], syms = [];
        for (k = 0; k < use.length; k++) {
          var b = use[k];
          if (b.countStart != null && cs == null) cs = b.countStart;
          if (b.countEnd != null) ce = b.countEnd;
          if (b.schedStart != null && so == null) so = b.schedStart;
          if (b.schedEnd != null) se = b.schedEnd;
          br += b.breakMin; wm += b.workMin; nm += b.nightMin; ot += b.overtimeMin;
          for (var q = 0; q < b.punches.length; q++) {
            var pq = b.punches[q];
            if (pq.kind === 'in' && (ri == null || pq.at < ri)) ri = pq.at;
            if (pq.kind === 'out' && (ro == null || pq.at > ro)) ro = pq.at;
          }
          for (var f = 0; f < b.flags.length; f++) (REVIEW[b.flags[f]] ? notes : marks).push(FLAG_LABEL[b.flags[f]] || b.flags[f]);
          ofs.push(officeLabel(b.office, nameOf)); syms.push(b.symbol);
        }
        var dr = [st.emp_code, d.date, jstHM(cs), jstHM(ce), br, fmtMin(wm, mode), fmtMin(nm, mode), uniq(ofs).join('・'), uniq(syms).join(' '), uniq(notes).join('・')];
        if (ex) dr.push(st.name, jstHM(so), jstHM(se), jstHM(ri), jstHM(ro), fmtMin(ot, mode), fmtMin(d.holidayMin || 0, mode), fmtMin(d.paidMin + (d.hourlyPaidEffMin != null ? d.hourlyPaidEffMin : (d.hourlyPaidMin || 0)), mode), uniq(marks).join('・'));   /* v5 段4: 有休時間に時間単位の有休の効く分を含める（月の集計の有休時間と同じ） */
        if (ex) { var nu = ngOf(use); dr.push(fmtMin(nu.min, mode), nu.why); }
        D.push(csvLine(dr));
      }
    }
    return { summary: S.join('\r\n') + '\r\n', daily: D.join('\r\n') + '\r\n', warnings: warnings };
  }

  /* ── 6. Shift_JIS（cp932）へ ──
   * 表を埋め込まず、TextDecoder('shift_jis') の逆引きをその場で作る（全部の漢字に対応）。
   * 表に無い文字は '?' にして unknown に返す（画面で知らせる） */
  var sjisMap = null;
  function sjisTable(Dec) {
    if (sjisMap) return sjisMap;
    var D = Dec || (typeof TextDecoder !== 'undefined' ? TextDecoder : null);
    if (!D) throw new Error('この端末では Shift_JIS に変えられません');
    var dec = new D('shift_jis'), map = {}, b = new Uint8Array(2), one = new Uint8Array(1);
    for (var c = 0xA1; c <= 0xDF; c++) { one[0] = c; var h = dec.decode(one); if (h.length === 1 && h !== '�' && !(h in map)) map[h] = [c]; }
    var leads = [];
    for (c = 0x81; c <= 0x9F; c++) leads.push(c);
    for (c = 0xE0; c <= 0xFC; c++) leads.push(c);
    for (var i = 0; i < leads.length; i++) {
      for (var t = 0x40; t <= 0xFC; t++) {
        if (t === 0x7F) continue;
        b[0] = leads[i]; b[1] = t;
        var ch = dec.decode(b);
        if (ch.length === 1 && ch !== '�' && !(ch in map)) map[ch] = [leads[i], t];
      }
    }
    sjisMap = map;
    return map;
  }
  function encodeSjis(str, Dec) {
    var map = sjisTable(Dec), out = [], unknown = [];
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i), code = str.charCodeAt(i);
      if (code < 0x80) { out.push(code); continue; }
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < str.length) { ch = str.slice(i, i + 2); i++; }   /* 絵文字など2つで1文字 */
      var m = map[ch];
      if (m) { for (var k = 0; k < m.length; k++) out.push(m[k]); }
      else { out.push(0x3F); if (unknown.indexOf(ch) < 0) unknown.push(ch); }
    }
    return { bytes: new Uint8Array(out), unknown: unknown };
  }

  /* ── 7. 打刻番号（画面の入力の確かめ・DB も同じ形で断る） ── */
  function isCode(s) { return typeof s === 'string' && /^[0-9]{4,6}$/.test(s); }

  /* 月の締めの snapshot（集計だけ・氏名は入れない） */
  function snapshotOf(month) {
    var rows = [];
    for (var i = 0; i < month.people.length; i++) {
      var p = month.people[i], s = p.sum;
      var row = { staff_id: p.staff.staff_id, emp_code: p.staff.emp_code || null, workDays: s.workDays, paidDays: s.paidDays,
        workMin: s.workMin, schedInMin: s.schedInMin, overtimeMin: s.overtimeMin, legalOverMin: s.legalOverMin, nightMin: s.nightMin,
        lateCount: s.lateCount, lateMin: s.lateMin, earlyLeaveCount: s.earlyLeaveCount, earlyLeaveMin: s.earlyLeaveMin,
        noPunchDays: s.noPunchDays, reviewCount: s.reviewCount, byOffice: s.byOffice,
        holidayMin: s.holidayMin || 0, absentDays: s.absentDays || 0, paidMin: s.paidMin || 0, uncountedMin: s.uncountedMin || 0,   /* v2: 控えから締めた月の CSV を作れるように */
        legalInOverMin: s.legalInOverMin || 0, over60Min: s.over60Min || 0, nightShiftCount: s.nightShiftCount || 0, schedDays: s.schedDays || 0, counts: s.counts || {},   /* 0101: 給与の入力 */
        legalOverRawMin: s.legalOverRawMin || 0, holidayRawMin: s.holidayRawMin || 0,   /* v5 段3: 月の30分丸めの前の値（36協定の判定だけに使う・給与の比べには入れない） */
        hourlyPaidMin: s.hourlyPaidMin || 0, specialPaidMin: s.specialPaidMin || 0, specialPaidDays: s.specialPaidDays || 0, specialUnpaidDays: s.specialUnpaidDays || 0, compDays: s.compDays || 0,
        hourlyPaidEffMin: s.hourlyPaidEffMin || 0, hourlyPaidOffMin: s.hourlyPaidOffMin || 0, specialPaidOffDays: s.specialPaidOffDays || 0, absentPartMin: s.absentPartMin || 0,   /* v5 段4: 休暇の種類（hourlyPaidMin は paidMin の内数） */
        noSchedWorkMin: s.noSchedWorkMin || 0, holidayWorkDays: s.holidayWorkDays || 0,
        paidNoSchedDays: s.paidNoSchedDays || 0, paidNoSchedMin: s.paidNoSchedMin || 0, paidOffDays: s.paidOffDays || 0, holidayDaysMin: (s.holidayDaysMin || []).slice(),
        sepOverMin: s.sepOverMin || 0 };   /* 0240: 手当と別に支給する残業（legalOverMin の内数・この版より前の控えには無い＝給与は 0 として読む） */   /* 反証レビュー（2026-11-21）: この版より前の控えには無い＝給与は今までどおりに払う */   /* 給与の額の直し（2026-11-20）: 予定の無い勤務の実働・法定休日に働いた日の数（この版より前の控えには無い＝給与は今までどおりに扱う） */
      /* 2026-11-23: freee の月の集計を取り込んだ人だけ、取り込みの印（どこから・どの行か）を足す（給与の attSame は数の鍵だけを比べる＝この鍵は比べない） */
      if (s.imported) row.imported = { source: s.imported.source, id: s.imported.id };
      rows.push(row);
    }
    return { v: 1, ym: month.ym, period: month.period, config: month.config, rows: rows };
  }

  var api = {
    BREAK_KINDS: BREAK_KINDS, DEFAULTS: DEFAULTS, ROUND_UNITS: ROUND_UNITS, OT_FLOOR_UNITS: OT_FLOOR_UNITS, ABS_KINDS: ABS_KINDS, LEAVE_TYPES_DEFAULT: LEAVE_TYPES_DEFAULT, LEAVE_TYPES_MAX: LEAVE_TYPES_MAX, cleanLeaveTypes: cleanLeaveTypes, cleanStaffBreak: cleanStaffBreak, cleanOtFloorStaff: cleanOtFloorStaff, cleanFreeStaff: cleanFreeStaff, leaveTypesOf: leaveTypesOf, FLAG_LABEL: FLAG_LABEL, REVIEW: REVIEW, DIV_OFFICE: DIV_OFFICE, OFFICE_DIV: OFFICE_DIV,
    SUMMARY_HEAD: SUMMARY_HEAD, DAILY_HEAD: DAILY_HEAD, SUMMARY_EXTRA_HEAD: SUMMARY_EXTRA_HEAD, DAILY_EXTRA_HEAD: DAILY_EXTRA_HEAD,
    NOT_IN_GRACE_MIN: NOT_IN_GRACE_MIN, checkLegalHoliday: checkLegalHoliday, reviewList: reviewList, needsReview: needsReview,
    fillConfig: fillConfig, isYm: isYm, daysIn: daysIn, nextYm: nextYm, prevYm: prevYm, jstMs: jstMs, jstDate: jstDate, jstHM: jstHM,
    addDays: addDays, iso: iso, fmtMin: fmtMin, nightMinutes: nightMinutes, staffVisible: staffVisible,
    buildSchedule: buildSchedule, isNightStaff: isNightStaff, paidHead: paidHead, periodOf: periodOf, periodLabel: periodLabel, periodDays: periodDays, isDate: isDate, blocksOf: blocksOf, pairsOf: pairsOf, computeMonth: computeMonth, round30: round30,
    buildCsv: buildCsv, csvCell: csvCell, encodeSjis: encodeSjis, isCode: isCode, snapshotOf: snapshotOf
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.KintaiCalc = api;
})(typeof window !== 'undefined' ? window : this);
