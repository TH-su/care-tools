/* payroll-calc.js — 給与の計算の純関数（2026-11-19 新設・給与 v1 の契約 CONTRACT-payroll-v1.md §2〜§3）
 * ════════════════════════════════════════════════════════════════
 * ・PayrollCalc.computeItem(input) が1人・1か月分の明細（支給・控除・差引・会社負担・警告・区分別の合計）を返す
 * ・画面（payroll.html）とは通信も DOM も持たない。試験は check/unit/payroll_calc_test.js
 * ・金額は全部「有理数（BigInt の分子と分母）」で数え、丸めはこのファイルの中だけで行う
 *   （浮動小数で率を掛けると 50銭ちょうどの境目が狂うため）
 * ・端数の既定（契約 §0・freee で確かめた値）:
 *     社保の本人分: 50銭以下切捨て・50銭超切上げ（健保・介護・支援金・厚年を別々に丸める）
 *     雇保の本人分: 50銭以下切捨て・50銭1厘以上切上げ
 *     月給の時間単価: 円未満切上げ → 割増＝単価×率×時間を円未満切上げ
 *     時給の時間外: 時給×率×時間 を円未満切上げ（単価を先に丸めない）／時給の基本給: 円未満切上げ
 *     欠勤・遅刻早退の控除: 単価＝(基本給＋勤怠控除の基礎)÷平均所定労働時間 を円未満切捨て →
 *       欠勤＝単価×1日の所定時間×日数・遅刻早退＝単価×時間 を切捨て（マイナスの支給の行）
 *     日割り: 切捨て
 * ・年齢の到達は誕生日の前日（年齢計算ニ関スル法律）。社保は保険料の対象月で判定する（翌月徴収なら月分の前月）
 * ・氏名・口座などの個人情報をこのファイルに書かない（試験も架空の職員だけ）
 */
(function (root) {
  'use strict';
  var isNode = typeof require !== 'undefined' && typeof window === 'undefined';
  var Rates = isNode ? require('./payroll-rates.js') : root.PayrollRates;
  var CALC_VER = 'payroll-calc-13';   /* 2026-12-26: 勤怠を使う人で、期間に勤務も有休（有給の特別休暇を含む）も無い月は、月給・定額の手当・月額の通勤手当を払わないようにした（本人指示）。 2026-12-23: 残業の分け方（1.0倍で数える時間・改定日の後の時間）と、改定の月の月額の「半分ずつ」、入社・退職の月の残業の単価から固定残業の手当を外す（本人指示）。 2026-12-22: 勤怠の手当にオンコール手当（kt_oncall・回数×単価・freee から取り込んだ月分でも払う）を足した（本人指示）。 2026-12-21: 入社・退職の月（hourly8）の固定残業代に含む時間の日割りを、平日の数でなく出勤した日数（有休の日を含む）で数えるようにした（代表者の決定）。 2026-12-21: 給与の設定に「入社・退職の月の数え方」（prorate_mode: 'hourly8'＝(月給＋毎月の定額の手当)÷月平均所定労働時間を切り上げた時給×働いた時間・残業も同じ時給・固定残業代の含む時間は日割り・入職日と退職日は職員マスタを先に・代表者の決定 2026-12-21「入職月の時給」）と「期間の途中の改定」（mid_change・改定日で期間を分けて数える）を足した（どちらも既定は切＝今までと同じ額）。 2026-12-17: freee の月の集計を取り込んだ月分の「出勤日数×単価」（通勤手当など）の日数から、freee の労働日数に入っている有休の日を除くようにした。 2026-12-09: 勤怠の手当の反証レビューの直し（手当の設定を保存しないで締めた月分・手当の無い控え・同じ名前の手当の知らせ）。 2026-12-08: 勤怠の手当（定義の code が kt_ で始まる回数の手当）を勤怠の締めの控えの額で払うようにした。 2026-12-05: 控除の定義の印「賃金から外す」（wage_out）を足した（選択制の掛金を支給のマイナスにする）。 2026-11-28: 回数・日数・時間の手当の月の上限（cap・統合 0146）を足した。 2026-11-23: 電算機特例に令和9年分の式を足した。 2026-11-21: 時給・日給の有休、日給の法定休日の差、乙欄、通勤手当の非課税限度を直した（確定した明細の指紋で前の版と区別する） */

  var DEFAULTS = {
    si_month: 'next', tax_method: 'table', prefecture: '43', emp_ins_kind: 'general',
    avg_month_hours_default: 172, avg_month_days_default: 21.75,
    ot_rates: { in: 1.0, out: 1.25, over60: 0.25, night: 0.25, holiday: 1.35 },
    /* hourly_base・hourly_unit は契約 §4 に無い任意のキー（無くても既定で動く） */
    round: { hour_unit: 'ceil', premium: 'ceil', prorate: 'floor', deduct_unit: 'floor', deduct: 'floor', hourly_base: 'ceil', hourly_unit: 'none' },
    absence_deduct: true, late_deduct: true, night_premium: 'included', holidays: []
  };
  var ROUND_MODES = { ceil: 1, floor: 1, round: 1, none: 1 };

  /* ── 1. 有理数 ── */
  function B(x) { return BigInt(x); }
  function Q(n, d) {
    n = B(n); d = d === undefined ? 1n : B(d);
    if (d < 0n) { n = -n; d = -d; }
    return { n: n, d: d };
  }
  function qAdd(a, b) { return Q(a.n * b.d + b.n * a.d, a.d * b.d); }
  function qSub(a, b) { return Q(a.n * b.d - b.n * a.d, a.d * b.d); }
  function qMul(a, b) { return Q(a.n * b.n, a.d * b.d); }
  function qDiv(a, b) { return Q(a.n * b.d, a.d * b.n); }
  function qCmp(a, b) { var x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : (x > 0n ? 1 : 0); }
  function floorDiv(n, d) { var q = n / d; if ((n % d !== 0n) && ((n < 0n) !== (d < 0n))) q -= 1n; return q; }
  function qFloor(a) { return floorDiv(a.n, a.d); }
  function qCeil(a) { return -floorDiv(-a.n, a.d); }
  /* 率（0.1008 など）→ 百万分率の有理数 */
  /* 有限でない値（'abc'・Infinity・NaN）は0にして印を立てる（computeItem が警告に出す・例外を外に出さない）。
     空（undefined・null・''）は「値なし」で印を立てない */
  var badNum = 0;
  function fin(x) {
    if (x === undefined || x === null || x === '') return 0;
    var n = Number(x);
    if (!isFinite(n)) { badNum++; return 0; }
    return n;
  }
  function int(x) { return Math.round(fin(x)); }
  function rateQ(x) { return Q(Math.round(fin(x) * 1e6), 1000000); }
  /* 小数（172・21.75・7.5 など）→ 百分の一の有理数 */
  function decQ(x) { return Q(Math.round(fin(x) * 100), 100); }
  function intQ(x) { return Q(int(x)); }
  /* mode で円に丸める（none は丸めず有理数のまま返す） */
  function roundQ(a, mode) {
    if (mode === 'none') return a;
    if (mode === 'ceil') return Q(qCeil(a));
    if (mode === 'round') {   /* 0.5 は遠い方へ（四捨五入） */
      var neg = a.n < 0n, p = neg ? Q(-a.n, a.d) : a, r = floorDiv(p.n * 2n + p.d, p.d * 2n);
      return Q(neg ? -r : r);
    }
    return Q(qFloor(a));
  }
  function yen(a, mode) { return Number(qFloor(roundQ(a, mode || 'floor'))); }
  /* 50銭以下切捨て・50銭超切上げ（社保・雇保の本人分）。負は0 */
  function round50(a) {
    if (a.n <= 0n) return 0;
    var f = floorDiv(a.n, a.d), rem = a.n - f * a.d;
    return Number(rem * 2n > a.d ? f + 1n : f);
  }
  function qNum(a) { return Number(a.n * 10000n / a.d) / 10000; }

  /* ── 2. 日付 ── */
  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')); }
  function isYm(s) { return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s); }
  function iso(t) { return new Date(t).toISOString().slice(0, 10); }
  function addDays(d, n) { return iso(Date.parse(d + 'T00:00:00Z') + n * 86400000); }
  function ymAdd(ym, n) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + (m < 9 ? '0' : '') + (m + 1); }
  function ymOf(d) { return d.slice(0, 7); }
  /* 誕生日 birth の age 歳の誕生日（2/29 生まれで平年は 3/1） */
  function birthdayAt(birth, age) {
    var y = +birth.slice(0, 4) + age, m = +birth.slice(5, 7) - 1, d = +birth.slice(8, 10);
    return iso(Date.UTC(y, m, d));
  }
  /* age 歳に到達する日（誕生日の前日） */
  function reachDate(birth, age) { return addDays(birthdayAt(birth, age), -1); }
  function reachYm(birth, age) { return ymOf(reachDate(birth, age)); }

  /* ── 3. 設定 ── */
  function num(v, lo, hi, def) {
    var n = Number(v), given = typeof v === 'number' || (typeof v === 'string' && v !== '');
    if (given && !isFinite(n)) badNum++;
    return given && isFinite(n) && n >= lo && n <= hi ? n : def;
  }
  function fillSettings(s) {
    s = s && typeof s === 'object' ? s : {};
    var o = {}, k;
    o.si_month = s.si_month === 'current' ? 'current' : 'next';
    o.tax_method = s.tax_method === 'computer' ? 'computer' : 'table';
    o.prefecture = typeof s.prefecture === 'string' && s.prefecture ? s.prefecture : DEFAULTS.prefecture;
    o.emp_ins_kind = typeof s.emp_ins_kind === 'string' && s.emp_ins_kind ? s.emp_ins_kind : DEFAULTS.emp_ins_kind;
    o.avg_month_hours_default = num(s.avg_month_hours_default, 1, 300, DEFAULTS.avg_month_hours_default);
    o.avg_month_days_default = num(s.avg_month_days_default, 1, 31, DEFAULTS.avg_month_days_default);
    o.ot_rates = {};
    var or = s.ot_rates && typeof s.ot_rates === 'object' ? s.ot_rates : {};
    for (k in DEFAULTS.ot_rates) o.ot_rates[k] = num(or[k], 0, 3, DEFAULTS.ot_rates[k]);
    o.round = {};
    var rr = s.round && typeof s.round === 'object' ? s.round : {};
    for (k in DEFAULTS.round) o.round[k] = ROUND_MODES[rr[k]] ? rr[k] : DEFAULTS.round[k];
    o.absence_deduct = s.absence_deduct !== false;
    o.late_deduct = s.late_deduct !== false;
    o.night_premium = s.night_premium === 'pay' ? 'pay' : 'included';
    o.holidays = Array.isArray(s.holidays) ? s.holidays.filter(isDate) : [];
    /* 2026-12-21（既定は切）: 期間の途中の改定を使うか・入社と退職の月の日割りの数え方 */
    o.mid_change = s.mid_change === true;
    o.prorate_mode = s.prorate_mode === 'hourly8' ? 'hourly8' : 'days';
    /* 2026-12-23: 期間の途中の改定の月の、月額の手当・月給の分け方（days＝所定労働日数の比・half＝改定が1回の月は半分ずつ） */
    o.mid_fixed = s.mid_fixed === 'half' ? 'half' : 'days';
    return o;
  }

  /* 手当の定義の属性（無い時の既定） */
  function attrsOf(def) {
    var a = def && def.attrs && typeof def.attrs === 'object' ? def.attrs : {};
    var fixed = !def || !def.calc || def.calc === 'fixed';
    function b(v, d) { return typeof v === 'boolean' ? v : d; }
    return {
      income_tax: b(a.income_tax, true), social_ins: b(a.social_ins, true), labor_ins: b(a.labor_ins, true),
      overtime_base: b(a.overtime_base, true), attendance_base: b(a.attendance_base, false), fixed_wage: b(a.fixed_wage, fixed),
      min_wage: b(a.min_wage, fixed), prorate: b(a.prorate, false), includes_night_premium: b(a.includes_night_premium, false),
      wage_out: b(a.wage_out, false)
    };
  }

  /* 勤怠の手当の定義（code が 'kt_' ＋勤怠の手当の code・数え方が回数）なら勤怠の手当の code を返す（2026-12-08・kintai-allow.js の ITEMS と同じ8つ） */
  var KT_CODES = ['night', 'hayaoso', 'commute', 'newyear', 'sunday', 'sunday_h', 'dist', 'oncall'];
  /* 勤怠の手当を締めの控えに固める画面の配信の時刻（これより前に締めた月分に手当が無いのは正しい・2026-12-09） */
  var ALLOW_SINCE = Date.parse('2026-12-09T00:00:00+09:00');
  function ktCodeOf(def) {
    if (!def || def.calc !== 'count' || typeof def.code !== 'string' || def.code.slice(0, 3) !== 'kt_' || (def.sec && def.sec !== 'pay')) return null;
    var c = def.code.slice(3);
    return KT_CODES.indexOf(c) >= 0 ? c : null;
  }

  /* 在籍の所定労働日数（勤怠が無い時は 平日−祝日 で数える・仮置き） */
  function weekdaysBetween(from, to, holidays) {
    var n = 0, d = from;
    for (var i = 0; i < 40 && d <= to; i++) {
      var w = new Date(d + 'T00:00:00Z').getUTCDay();
      if (w !== 0 && w !== 6 && holidays.indexOf(d) < 0) n++;
      d = addDays(d, 1);
    }
    return n;
  }

  /* 保険の資格がある対象月か（取得月〜喪失月の前月・同月得喪は1か月） */
  function insCovered(ins, profile, target) {
    var from = ins && isDate(ins.from) ? ins.from : (isDate(profile.entry_date) ? profile.entry_date : null);
    var loss = ins && isDate(ins.to) ? ins.to : (isDate(profile.retire_date) ? addDays(profile.retire_date, 1) : null);
    var acq = from ? ymOf(from) : null, lossYm = loss ? ymOf(loss) : null;
    if (acq && target < acq) return false;
    if (lossYm) {
      if (acq && acq === lossYm) return target === acq;
      if (target >= lossYm) return false;
    }
    return true;
  }

  /* 雇用保険の資格（期間の日付で見る・取得日〜喪失日の前日と期間が重なれば数える） */
  function empCovered(ins, profile, period) {
    var from = ins && isDate(ins.from) ? ins.from : (isDate(profile.entry_date) ? profile.entry_date : null);
    var loss = ins && isDate(ins.to) ? ins.to : (isDate(profile.retire_date) ? addDays(profile.retire_date, 1) : null);
    if (from && from > period.to) return false;
    if (loss && loss <= period.from) return false;
    return true;
  }

  /* 割増の基礎に入る手当を時間あたりの額にする（1つにまとめた関数・freee の検算で確かめる所）
     時間の手当は時間あたりの額をそのまま足し、ほか（定額・回数・日・夜勤）はその月の額を月平均所定労働時間で割る */
  function otBaseAdd(list, avgH) {
    var sum = Q(0);
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      sum = qAdd(sum, x.calc === 'hour' ? intQ(x.perHour) : qDiv(intQ(x.month), avgH));
    }
    return sum;
  }

  /* ── 4. 源泉 ── */
  function taxTable(T, A, dep, col) {
    var d = Math.max(0, Math.floor(Number(dep) || 0)), A_ = Math.max(0, Math.floor(A));
    var kou, otsu, i;
    if (A_ < T.first.max) {
      kou = 0;
      otsu = yen(qMul(intQ(A_), rateQ(T.first.otsuRate / 100)), 'floor');
    } else if (A_ < T.rows[T.rows.length - 1][1]) {
      var row = null;
      for (i = 0; i < T.rows.length; i++) if (A_ >= T.rows[i][0] && A_ < T.rows[i][1]) { row = T.rows[i]; break; }
      kou = row[2][Math.min(d, 7)]; otsu = row[3];
    } else {
      var up = null;
      for (i = 0; i < T.upper.length; i++) if (A_ >= T.upper[i].min && (T.upper[i].max === null || A_ < T.upper[i].max)) { up = T.upper[i]; break; }
      kou = T.upper[i].kouBase[Math.min(d, 7)] + yen(qMul(intQ(A_ - up.min), rateQ(up.rate / 100)), 'floor');
      otsu = up.otsuBase + yen(qMul(intQ(A_ - up.otsuOver), rateQ(up.otsuRate / 100)), 'floor');
    }
    if (col === 'otsu') return Math.max(0, otsu - 1610 * d);
    if (d > 7) kou = Math.max(0, kou - 1610 * (d - 7));
    return kou;
  }
  /* 甲欄の電算機特例（財務省告示の式・年ごと）。出典: 国税庁「月額表の甲欄を適用する給与等に対する税額の電算機計算の特例について」
     令和8年分 https://www.nta.go.jp/publication/pamph/gensen/zeigakuhyo2026/data/denshi_01.pdf
     令和9年分 https://www.nta.go.jp/publication/pamph/gensen/zeigakuhyo2027/data/denshi_01.pdf （令和8年4月30日財務省告示第128号・2026-11-23 に確かめた）
     令和9年分で変わったのは、給与所得控除の最低の区分（169,444円以下は57,500円）と基礎控除の最初の区分（2,120,833円以下は51,667円）だけ。
     表の無い年は null（呼ぶ側が税額表で数えて警告する・別の年の式で代えない） */
  var COMPUTER = {
    2026: { kMinMax: 158333, kMin: 54167, basicFirst: 48334 },
    2027: { kMinMax: 169444, kMin: 57500, basicFirst: 51667 }
  };
  function taxComputer(A, dep, year) {
    var Y = COMPUTER[year];
    if (!Y) return null;
    A = Math.max(0, Math.floor(A)); var n = Math.max(0, Math.floor(Number(dep) || 0)), K;
    if (A <= Y.kMinMax) K = Y.kMin;
    else if (A <= 299999) K = Number(qCeil(Q(B(A) * 3n + 66670n, 10)));
    else if (A <= 549999) K = Number(qCeil(Q(B(A) * 2n + 366670n, 10)));
    else if (A <= 708330) K = Number(qCeil(Q(B(A) + 916670n, 10)));
    else K = 162500;
    var basic = A <= 2120833 ? Y.basicFirst : A <= 2162499 ? 40000 : A <= 2204166 ? 26667 : A <= 2245833 ? 13334 : 0;
    var b = Math.max(0, A - K - 31667 * n - basic);
    var steps = [[162500, 0.05105, 0], [275000, 0.1021, 8296], [579166, 0.2042, 36374], [750000, 0.23483, 54113],
      [1500000, 0.33693, 130688], [3333333, 0.4084, 237893], [Infinity, 0.45945, 408061]];
    for (var i = 0; i < steps.length; i++) {
      if (b <= steps[i][0]) {
        var t = qSub(qMul(intQ(b), rateQ(steps[i][1])), intQ(steps[i][2]));
        if (t.n <= 0n) return 0;
        return Number(roundQ(qDiv(t, Q(10)), 'round').n) * 10;   /* 10円未満四捨五入 */
      }
    }
    return 0;
  }
  /* 令和8年分の式（前からの呼び名を残す） */
  function taxComputerR8(A, dep) { return taxComputer(A, dep, 2026); }

  /* ── 5. 計算の本体 ── */
  /* 改定日で分けた区切りの支給の行を、同じ区分・同じ code どうし1つにまとめる（明細の行の形は今のまま＝DB の確かめに合う）。
     額・数量は足し、単価は最後の区切りの値、根拠は「区切り：その区切りの根拠＝額」を ／ でつなぐ（300字を超える時は短い形） */
  function mdOf(d) { return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)); }
  function mergeSegLines(out, segLines, SEG) {
    var byKey = {}, list = [];
    segLines.forEach(function (arr, i) {
      arr.forEach(function (l) {
        var k = l.sec + '\u0001' + l.code, ex = byKey[k];
        if (!ex) { ex = byKey[k] = { line: { sec: l.sec, code: l.code, name: l.name, qty: l.qty, unit: l.unit, amount: 0, basis: '' }, parts: [] }; list.push(ex); ex.line.qty = null; ex.qtyOk = true; ex.qtySum = 0; }
        ex.line.amount += l.amount;
        if (typeof l.qty === 'number' && isFinite(l.qty)) ex.qtySum += l.qty; else ex.qtyOk = false;
        if (l.unit != null) ex.line.unit = l.unit;
        ex.parts.push({ rg: mdOf(SEG[i].from) + '〜' + mdOf(SEG[i].to), l: l });
      });
    });
    list.forEach(function (ex) {
      var L0 = ex.line;
      L0.qty = ex.qtyOk ? Math.round(ex.qtySum * 100) / 100 : null;
      /* 区切りごとの単価が見えるよう「時給×…」の頭に単価を入れる（2026-12-21・区切りの行だけ＝設定が切の月の明細は変わらない） */
      var long = ex.parts.map(function (p) { var b = p.l.basis ? String(p.l.basis) : ''; if (p.l.unit != null && /^(時給|日給|月給)×/.test(b)) b = b.replace(/^(時給|日給|月給)×/, '$1' + p.l.unit + '円×'); return p.rg + '：' + (b ? b + '＝' : '') + p.l.amount + '円'; }).join(' ／ ');
      if (long.length > 300) long = ex.parts.map(function (p) { return p.rg + '：' + (p.l.unit != null && p.l.qty != null ? '単価' + p.l.unit + '×' + p.l.qty + '＝' : '') + p.l.amount + '円'; }).join(' ／ ');
      if (long.length > 300) long = ex.parts.map(function (p) { return p.rg + '：' + p.l.amount + '円'; }).join(' ／ ');
      L0.basis = long.length > 300 ? long.slice(0, 299) + '…' : long;
      out.push(L0);
    });
  }
  function computeItem(input) {
    badNum = 0;
    try { return computeItem_(input); } catch (e) {
      return { lines: [], gross: 0, taxable: 0, si_total: 0, emp_ins_base: 0, tax_base: 0, deduct: 0, net: 0,
        buckets: { taxable: 0, nontax: 0, emp_ins_base: 0, labor_ins_base: 0, fixed_wage: 0, si_by_kind: { health: 0, care: 0, support: 0, pension: 0, emp: 0 } },
        warnings: [{ code: 'calc_error', msg: '計算できませんでした（入力の形を確かめてください）' }], fingerprint_inputs: { profile_rev: null, settings_rev: null, rates_ver: null, calc_ver: CALC_VER } };
    }
  }
  function computeItem_(input) {
    input = input || {};
    var R = input.rates || Rates;
    var S = fillSettings(input.settings);
    var P = input.profile && typeof input.profile === 'object' ? input.profile : {};
    var att = input.att && typeof input.att === 'object' ? input.att : null;
    var ym = input.ym, period = input.period || {}, payDate = input.payDate;
    var lines = [], warnings = [];
    function warn(code, msg) { for (var i = 0; i < warnings.length; i++) if (warnings[i].code === code) return; warnings.push({ code: code, msg: msg }); }
    /* 改定日で期間を分けて数える時（mid_change・2026-12-21）は、期間ごとの支給の行を一度べつの入れ物（curLines）に集め、後で同じ行どうしを1つにまとめる。分けない時は lines のまま */
    var curLines = lines;
    function line(sec, code, name, qty, unit, amount, basis) { curLines.push({ sec: sec, code: code, name: name, qty: qty, unit: unit, amount: amount, basis: basis || '' }); }
    var item = {
      lines: lines, gross: 0, taxable: 0, si_total: 0, emp_ins_base: 0, tax_base: 0, deduct: 0, net: 0,
      buckets: { taxable: 0, nontax: 0, emp_ins_base: 0, labor_ins_base: 0, fixed_wage: 0, si_by_kind: { health: 0, care: 0, support: 0, pension: 0, emp: 0 } },
      warnings: warnings,
      fingerprint_inputs: { profile_rev: input.profile_rev == null ? null : input.profile_rev, settings_rev: input.settings_rev == null ? null : input.settings_rev, rates_ver: R.VERSION || null, calc_ver: CALC_VER }
    };
    if (!isYm(ym) || !isDate(period.from) || !isDate(period.to) || !isDate(payDate)) { warn('badinput', '月分・期間・支給日の形が違います'); return item; }
    if (P.exclude) { warn('excluded', '計算から外す人です'); return item; }
    /* 入社日・退職日（2026-12-21 依頼の要望1・仮置き）: 入社・退職の月を時給で数える設定（settings.prorate_mode が 'hourly8'）の時だけ、
       画面が渡す職員マスタの入職日・退職日（input.master）を先に使い、無い時は給与の設定の日を使う。既定（'days'）は今までどおり給与の設定の日だけ */
    var ENT = P.entry_date, RET = P.retire_date, MS = input.master && typeof input.master === 'object' ? input.master : null;
    if (S.prorate_mode === 'hourly8' && MS) {
      if (isDate(MS.entry_date)) { if (isDate(P.entry_date) && P.entry_date !== MS.entry_date) warn('entry_differs', '入社日が職員マスタ（' + MS.entry_date + '）と給与の設定（' + P.entry_date + '）で違います（職員マスタの日で数えました）'); ENT = MS.entry_date; }
      if (isDate(MS.retire_date)) { if (isDate(P.retire_date) && P.retire_date !== MS.retire_date) warn('retire_differs', '退職日が職員マスタ（' + MS.retire_date + '）と給与の設定（' + P.retire_date + '）で違います（職員マスタの日で数えました）'); RET = MS.retire_date; }
    }
    if ((isDate(RET) && RET < period.from) || (isDate(ENT) && ENT > period.to)) {
      warn('out_of_period', '期間の外に退職・入社している人です（計算から外すか確かめてください）');
    }

    var type = P.pay_type, board = type === 'board';
    if (['monthly', 'hourly', 'daily', 'board'].indexOf(type) < 0) { warn('pay_type', '給与形態が決まっていません'); return item; }
    var defs = {}, order = [];
    (Array.isArray(input.allowanceDefs) ? input.allowanceDefs : []).forEach(function (d) { if (d && d.code) { defs[d.code] = d; order.push(d); } });
    order.sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); });

    /* ── 改定日で期間を分ける（2026-12-21 依頼の要望2・仮置き）──
       input.segments = [{ from, to, profile, att }]: 期間を改定日で切った区切り（画面が作る・先頭は期間の初日の版・続けて隙間なく・最後は期間の末日）。
       settings.mid_change が true で区切りが2つ以上の時だけ使う。区切りごとに支給の行をその区切りの版と勤怠で数え、同じ行は1つにまとめて根拠に区切りごとの内訳を書く。
       控除（社会保険・税・住民税・定額の控除）は期間の初日の版のまま。月額の基本給・定額の手当・役員報酬・通勤手当は区切りの所定労働日数の比で按分する */
    /* 残業の分け方（その月だけの調整の kind 'ot_split'・本人指示 2026-12-23）: { flat, after, flat_after, work_after }（分・どれも任意）。
       flat＝払う残業のうち 1.0倍（法定内残業の倍率）で数える分（改定で分けた月は改定日の前の分）・after＝時間外のうち改定日の後の分・flat_after＝その後の分のうち 1.0倍の分・
       work_after＝所定内のうち改定日の後の分（時給の人）。金額（amount）は持たない（0）。2件目からは使わない */
    var OS = null;
    (Array.isArray(input.adjustments) ? input.adjustments : []).forEach(function (x) {
      if (!x || x.kind !== 'ot_split') return;
      if (OS) { warn('ot_split_twice', '残業の分け方が2件あります（1件目だけを使いました）'); return; }
      var g = function (k) { return x[k] == null ? null : Math.max(0, int(x[k])); };
      OS = { name: x.name, flat: g('flat') || 0, after: g('after'), flat_after: g('flat_after') || 0, work_after: g('work_after') };
    });
    var SEG = null, segIn = Array.isArray(input.segments) ? input.segments : null;
    if (segIn && segIn.length > 1) {
      if (!S.mid_change) warn('mid_ignored', '期間の途中から効く給与の設定の版があります（途中の改定を使う設定が切なので、期間の初日の版で数えました）');
      else {
        var sgOk = segIn.length <= 12;
        for (var si0 = 0; sgOk && si0 < segIn.length; si0++) {
          var s0 = segIn[si0];
          sgOk = !!(s0 && isDate(s0.from) && isDate(s0.to) && s0.from <= s0.to && s0.profile && typeof s0.profile === 'object' && !Array.isArray(s0.profile) &&
            (s0.att == null || typeof s0.att === 'object') && (si0 === 0 ? s0.from === period.from : s0.from === addDays(segIn[si0 - 1].to, 1)));
        }
        if (!sgOk || segIn[segIn.length - 1].to !== period.to) { warn('seg_bad', '改定日で分けた期間の形が違います（計算していません）'); return item; }
        SEG = segIn.map(function (s1, i1) {
          var D = s1.att && s1.att.schedDays != null && isFinite(Number(s1.att.schedDays)) ? Math.max(0, Math.round(Number(s1.att.schedDays))) : weekdaysBetween(s1.from, s1.to, S.holidays);
          return { idx: i1, first: i1 === 0, last: i1 === segIn.length - 1, from: s1.from, to: s1.to, profile: s1.profile, att: s1.att || null, D: D, estimated: !!(s1.att && s1.att.estimated === true) };
        });
        var Dtot0 = SEG.reduce(function (x, s2) { return x + s2.D; }, 0);
        if (Dtot0 === 0) { SEG.forEach(function (s3) { s3.D = Math.round((Date.parse(s3.to) - Date.parse(s3.from)) / 86400000) + 1; }); }
        var KEEP = ['ins', 'tax', 'resident_tax', 'deductions', 'birth_date', 'exclude', 'no_attendance'];
        if (SEG.some(function (s4) { return KEEP.some(function (k4) { return JSON.stringify(s4.profile[k4] === undefined ? null : s4.profile[k4]) !== JSON.stringify(P[k4] === undefined ? null : P[k4]); }); })) {
          warn('mid_deduct_next', '期間の途中の版で変えた社会保険・税・住民税・控除の設定は、この月分では使っていません（期間の初日の版で数えました）');
        }
        /* 残業の分け方で、改定日の後の時間を入れた時は、その時間で分ける（改定が1回の月だけ・勤怠の合計は変えない） */
        var osWas = false;
        if (OS && (OS.after != null || OS.work_after != null)) {
          if (SEG.length !== 2 || !att) warn('ot_split_many', '残業の分け方の「改定日の後」の時間は、改定が1回の月だけ使えます（使っていません）');
          else {
            var osA = SEG[0].att = Object.assign({}, SEG[0].att), osB = SEG[1].att = Object.assign({}, SEG[1].att);
            var osN = function (k) { return Math.max(0, int(att[k])); };
            var osCut = function (k, v) { var all = osN(k), b = Math.min(v, all); if (v > all) warn('ot_split_over', '残業の分け方の「改定日の後」の時間が、その月の時間より長いので、ある分だけを使いました'); osB[k] = b; osA[k] = all - b; };
            var osI = function (o, k) { return Math.max(0, int(o[k])); }, osB0 = osI(osB, 'schedInMin') + osI(osB, 'legalOverMin'), osSB = osI(osB, 'sepOverMin');
            if (OS.work_after != null) osCut('schedInMin', OS.work_after);
            if (OS.after != null) {
              osCut('legalOverMin', OS.after);
              /* 手当と別に支給する残業は、日ごとの記録で後ろの区切りにあった分を後ろに残す（前へ移すと前の単価で払う・反証レビュー 2026-12-23）。入り切らない分だけ反対側へ */
              var osS = Math.min(osN('sepOverMin'), osN('legalOverMin'));
              osA.sepOverMin = Math.min(osS - Math.min(osSB, osS, osB.legalOverMin), osA.legalOverMin); osB.sepOverMin = osS - osA.sepOverMin;
              osA.over60Min = Math.min(osN('over60Min'), Math.max(0, osA.legalOverMin - 3600)); osB.over60Min = osN('over60Min') - osA.over60Min;
            }
            /* 労働時間×単価の手当（workMin）も、動かした時間の分だけ前と後ろを動かす（合計は変えない・反証レビュー 2026-12-23） */
            var osW = osN('workMin');
            osB.workMin = Math.max(0, Math.min(osW, osI(osB, 'workMin') + osI(osB, 'schedInMin') + osI(osB, 'legalOverMin') - osB0)); osA.workMin = osW - osB.workMin;
            /* 入れた時の改定日（名前に書いてある）と今の改定日が違えば知らせる（額は入れた時間のまま・反証レビュー 2026-12-23） */
            var osM = /改定日 (\d{1,2}\/\d{1,2})/.exec(String(OS.name || '')), osD = (+SEG[1].from.slice(5, 7)) + '/' + (+SEG[1].from.slice(8));
            if (osM && osM[1] !== osD) warn('ot_split_day', '残業の分け方の「改定日の後」の時間は、改定日が ' + osM[1] + ' の時に入れた物です（今の改定日は ' + osD + '）。入れ直してください');
            osWas = true;
          }
        }
        if (SEG.some(function (s5) { return s5.estimated; })) warn('seg_estimated', '改定日の前と後の時間・日数を日ごとに分けられなかったので（freee から取り込んだ月分・変形労働の総枠など）、予定（シフト）の所定日数の比で分けました（予定が無い時は暦の日数の比）。内訳を確かめてください' +
          (osWas ? '（残業の分け方に入れた時間は、その時間で分けました）' : ''));
      }
    }
    var Dtot = SEG ? SEG.reduce(function (x, s6) { return x + s6.D; }, 0) : 0;
    /* 月額の分け方が「半分ずつ」（mid_fixed）で改定が1回の月は、どちらの区切りも同じ重さにする（改定が2回以上の月は所定労働日数の比のまま） */
    /* 入社・退職の月は、在籍の日数で決まる額が「半分」で頭打ちになって払い不足になるので、半分ずつにしない（所定労働日数の比・反証レビュー 2026-12-23） */
    var inOut = (isDate(ENT) && ENT > period.from && ENT <= period.to) || (isDate(RET) && RET >= period.from && RET < period.to);
    /* 月給と時給が入れ替わる月も日数の比。欠勤・無給の休暇・代休の控除がある月（月給の人）も日数の比（休んだ日が片方の区切りに寄ると、半分にした月給と日数で引く控除が釣り合わず、引き過ぎ・引き不足になるため・反証レビュー 2026-12-23・仮置き） */
    var HALF = !!(SEG && S.mid_fixed === 'half' && SEG.length === 2 && !inOut && SEG[0].profile.pay_type === SEG[1].profile.pay_type);
    if (HALF && P.pay_type === 'monthly' && S.absence_deduct && [att].concat(SEG.map(function (s7) { return s7.att; })).some(function (a7) {
      return !!a7 && ['absentDays', 'absentPartMin', 'specialUnpaidDays', 'compDays'].some(function (k7) { return Number(a7[k7]) > 0; });
    })) { HALF = false; warn('mid_half_absence', '欠勤・無給の休暇・代休の控除がある月なので、月給と月額の手当は「半分ずつ」にせず、所定労働日数の比で分けました'); }
    var Wtot = HALF ? 2 : Dtot;
    /* 残業の分け方: 60時間超の上乗せから引ききれなかった 1.0倍の分は後ろの区切りから引く（flatCarry）。改定が2回以上の月の 1.0倍の分は前の区切りから順に当てる（flatLeft） */
    var flatCarry = 0, flatLeft = OS ? OS.flat : 0, flatMany = !!(SEG && SEG.length > 2);
    function wOf(sg) { return HALF ? 1 : sg.D; }
    function shTxt(sg) { return HALF ? '半分' : '所定' + sg.D + '日÷' + Dtot + '日'; }
    var curSeg = null, shareAcc = {}, otCovUsed = 0, ntUsed = 0, mwChecks = [], paAll = [];
    /* 月額の按分: 区切りの所定労働日数の比（mid_fixed が half で改定が1回の月は半分ずつ）。同じ鍵の額を前の区切りから積み上げて切り捨て、差を払う（額が変わらない人は合計が月額ちょうど）。分けない時は額のまま */
    function share(key, amount) {
      if (!curSeg) return amount;
      var a0 = shareAcc[key] || (shareAcc[key] = { n: Q(0), paid: 0 });
      a0.n = qAdd(a0.n, qMul(intQ(amount), intQ(wOf(curSeg))));
      var tot = yen(qDiv(a0.n, intQ(Wtot)), 'floor'), v0 = tot - a0.paid;
      a0.paid = tot; return v0;
    }
    var attFull = att;
    /* 勤務も有休も無い月（本人指示 2026-12-26「特別な指示がない限りは給与が発生しない」）: 勤怠を使う人（役員・「勤怠を使わない」の人を除く）で、期間の全体に
       働いた時間・出勤日数・有休・有給の特別休暇が1つも無い時は、勤怠と関係なく決まる支給（月給・定額の手当・手入力の回数の手当・月額の通勤手当）を払わない。
       勤怠の集計が無い人も同じ。払う時の指示は、勤怠に有休を入れる・「勤怠を使わない」を付ける・「その月だけの調整」に入れる、のどれか。
       改定で分けた月は区切りごとでなく期間の全体で見る。控除（社会保険・住民税など）は今までどおり数える */
    var NO_WORK = !P.no_attendance && !['workMin', 'workDays', 'schedInMin', 'legalInOverMin', 'legalOverMin', 'holidayMin', 'paidDays', 'paidMin', 'hourlyPaidMin', 'specialPaidDays', 'specialPaidMin'].some(function (k) {
      return !!attFull && Number(attFull[k]) > 0;
    });
    var NO_WORK_TXT = '勤務も有休も無い月のため払いません', noWorkCut = 0;
    /* 支給の集め（行ごとに属性を持つ） */
    var pays = [];   /* {amount:int, tax:bool, labor:bool, fixed:bool, nontax:int} */
    function pay(code, name, qty, unit, amount, basis, at) {
      line('pay', code, name, qty, unit, amount, basis);
      pays.push({ amount: amount, tax: at.tax !== false, labor: at.labor !== false, fixed: !!at.fixed, si: at.si !== false, nontax: at.nontax || 0 });
    }
    /* 支給の部（区切りごと・分けない時は1回）。false を返したら計算をやめる */
    function payPart(P, att, sg) {
    var type = P.pay_type, board = type === 'board', noWork = NO_WORK && !board && P.no_attendance !== true;   /* 途中の改定から「勤怠を使わない」にした区切りは、その区切りの分を払う */
    if (['monthly', 'hourly', 'daily', 'board'].indexOf(type) < 0) { warn('pay_type', '給与形態が決まっていません'); return false; }
    var avgH = decQ(num(P.avg_month_hours, 1, 300, S.avg_month_hours_default));
    var avgD = decQ(num(P.avg_month_days, 1, 31, S.avg_month_days_default));
    var base = int(P.base);
    /* 1日の所定時間: 無い時は 月平均所定労働時間÷月平均所定労働日数（どちらかを明示した時）、それも無ければ8時間。どちらも警告 */
    var dayH;
    if (num(P.day_hours, 0.5, 24, null) !== null) dayH = decQ(P.day_hours);
    else {
      var setIn = input.settings && typeof input.settings === 'object' ? input.settings : {};
      var hGiven = num(P.avg_month_hours, 1, 300, null) !== null || num(setIn.avg_month_hours_default, 1, 300, null) !== null;
      var dGiven = num(P.avg_month_days, 1, 31, null) !== null || num(setIn.avg_month_days_default, 1, 31, null) !== null;
      dayH = hGiven && dGiven ? qDiv(avgH, avgD) : Q(8);
      dayH.missing = true;
    }
    function needDayH() { if (dayH.missing) warn('day_hours_missing', '1日の所定時間が空です（' + qNum(dayH) + '時間として数えました）'); return dayH; }
    if (!sg || sg.first) {
      if (!attFull && !P.no_attendance && !board) warn('no_att', '勤怠の集計がありません');
      if (attFull && attFull.locked === false) warn('kintai_unlocked', '勤怠の月がまだ締まっていません');
      if (attFull && Number(attFull.reviewCount) > 0) warn('review_left', '勤怠に要確認が残っています');
    }
    var A = att || {};
    function m(k) { return Math.max(0, int(A[k])); }
    /* 勤怠 v5 段4: 休暇の種類の日数は半日きざみのまま（丸めると半日が1日になる）。有理数で返す */
    function mHalf(k) { return Q(Math.max(0, Math.round(fin(A[k]) * 2)), 2); }
    function halfNum(k) { return Math.max(0, Math.round(fin(A[k]) * 2)) / 2; }
    /* freee の月の集計を取り込んだ月分の時間単位の有休（勤怠の hourlyPaidMin・統合 0241・代表者の決定 2026-12-21）: 取り込みの月分は paidMin・hourlyPaidEffMin・hourlyPaidOffMin が 0 で、
       時給・日給の人は時間単位の有休を払う材料が無い。黙って払わないことの無いよう、給与形態の無い人と同じ「計算できない」形で止める（行を作らず警告だけ・文は仮置き）。
       月給の人は今の計算のまま（時間単位の有休で額は変わらない）。取り込みでない月分は今までどおり */
    if (A.imported === true && m('hourlyPaidMin') > 0 && (type === 'hourly' || type === 'daily')) { warn('imported_hourly_paid', 'freee から取り込んだ月分の時間単位の有休は、月給の人だけ計算できます'); return false; }

    /* 日割り（入社・退社の月） */
    var prorate = null;
    var inEntry = isDate(ENT) && ENT > period.from && ENT <= period.to;
    var inRetire = isDate(RET) && RET >= period.from && RET < period.to;
    if ((inEntry || inRetire) && (type === 'monthly')) {
      var f = inEntry ? ENT : period.from, t = inRetire ? RET : period.to;
      if (sg) { if (f < sg.from) f = sg.from; if (t > sg.to) t = sg.to; }
      if (S.prorate_mode === 'hourly8') {
        /* 入社・退職の月（代表者の決定 2026-12-21「入職月の時給」）: 時給＝(基本給＋裁量手当を含む毎月の定額の手当)÷月平均所定労働時間を円に切り上げ、
           基本給＝時給×働いた時間（所定内の実働＋有休＋有給の特別休暇）。定額の手当は時給に含めて払う（手当の行は 0）。残業の単価は固定残業の手当を外した額から出す（下の hu8o）。
           固定残業代に含む時間は「出勤した日数（有休・有給の特別休暇の日を含む）÷期間の平日の数」で日割りし、超えた分だけを払う（代表者の決定 2026-12-21）。通勤手当は今のまま */
        var fs8 = 0;
        (Array.isArray(P.allowances) ? P.allowances : []).forEach(function (a) { var d = a && defs[a.code]; if (d && d.sec === 'pay' && (d.calc || 'fixed') === 'fixed' && !a.kt) fs8 += Math.max(0, int(a.amount)); });
        var hu8 = roundQ(qDiv(intQ(base + fs8), avgH), 'ceil');
        /* freee から取り込んだ月分は有休の時間（paidMin）が無く日数だけなので、有休の日数×1日の所定時間で足す（反証レビュー 2026-12-21） */
        var hm8 = m('schedInMin') + m('specialPaidMin') + (A.imported === true ? (halfNum('paidDays') > 0 ? yen(qMul(qMul(needDayH(), Q(60)), mHalf('paidDays')), 'floor') : 0) : m('paidMin'));
        /* 日数は月全体の勤怠で数える（含む時間は改定日の区切りをまたいで頭から使うため、区切りごとの比にしない）。
           freee の労働日数には有休の日が入っている。勤怠に出勤した日が無い時は、在籍の間の平日の数で数える。期間の平日の数を超えない */
        var F8 = attFull || {}, half8 = function (k) { return Math.max(0, Math.round(fin(F8[k]) * 2)) / 2; };
        var dAll8 = weekdaysBetween(period.from, period.to, S.holidays);
        var dIn8 = Math.max(0, int(F8.workDays)) + (F8.imported === true ? 0 : half8(F8.paidOffDays != null ? 'paidOffDays' : 'paidDays') + half8('specialPaidOffDays'));
        /* 時間単位の有休だけで休んだ日（基本給でこの時間も払う）は、1日の所定時間で割って半日きざみ（切り捨て）で足す（反証レビュー 2026-12-21） */
        var hOff8 = F8.imported === true ? 0 : Math.max(0, int(F8.hourlyPaidOffMin));
        if (hOff8 > 0) dIn8 += yen(qDiv(intQ(hOff8 * 2), qMul(needDayH(), Q(60))), 'floor') / 2;
        if (!(int(F8.workDays) > 0)) dIn8 = weekdaysBetween(inEntry ? ENT : period.from, inRetire ? RET : period.to, S.holidays);
        /* 残業の単価は、固定残業の手当（裁量手当）を外した額÷月平均所定労働時間の切り上げ（本人指示 2026-12-23「時間単価は裁量手当を差し引いた額から算出する」）。基本給の時給 hu8 は今までどおり裁量手当を含む */
        var fo8 = P.fixed_ot && typeof P.fixed_ot === 'object' ? P.fixed_ot.allowance_code : null, fx8 = 0;
        if (fo8 && defs[fo8]) (Array.isArray(P.allowances) ? P.allowances : []).forEach(function (a) { if (a && a.code === fo8 && defs[fo8].sec === 'pay' && (defs[fo8].calc || 'fixed') === 'fixed' && !a.kt) fx8 += Math.max(0, int(a.amount)); });
        var hu8o = fx8 > 0 ? roundQ(qDiv(intQ(base + fs8 - fx8), avgH), 'ceil') : hu8;
        prorate = { mode: 'hourly8', from: f, to: t, unit: hu8, otUnit: hu8o, min: hm8, fsum: fs8, dIn: Math.min(dIn8, dAll8), dAll: dAll8 };
      } else {
        var days = sg && f > t ? 0 : (att && att.schedDays != null ? m('schedDays') : weekdaysBetween(f, t, S.holidays));
        prorate = { days: days, from: f, to: t };
      }
    }
    function prorated(amount, key) {
      /* 入社・退職の月の時給（hourly8）の基本給は働いた時間で決まるので、月給で頭打ちにしない（手当を時給に含めるため月給を超えることがある） */
      if (prorate && prorate.mode === 'hourly8' && key === 'basic') return yen(qDiv(qMul(prorate.unit, intQ(prorate.min)), Q(60)), S.round.prorate);
      var full = share(key, amount);
      if (!prorate) return full;
      var v = prorate.mode === 'hourly8' ? (key === 'basic' ? yen(qDiv(qMul(prorate.unit, intQ(prorate.min)), Q(60)), S.round.prorate) : 0)
        : yen(qDiv(qMul(intQ(amount), intQ(prorate.days)), avgD), S.round.prorate);
      return Math.min(full, v);
    }

    /* 基本給 */
    var basePaid = 0;
    if (type === 'monthly' && noWork) {
      noWorkCut += base;
      pay('basic', '基本給', null, base, 0, NO_WORK_TXT, { fixed: true });
    } else if (type === 'monthly') {
      basePaid = prorated(base, 'basic');
      pay('basic', '基本給', prorate ? (prorate.mode === 'hourly8' ? prorate.min : prorate.days) : null, base, basePaid, prorate ? (prorate.mode === 'hourly8' ? '入職・退職の月 時給' + qNum(prorate.unit) + '（(月給' + base + (prorate.fsum ? '＋毎月の手当' + prorate.fsum : '') + ')÷月平均所定労働時間' + qNum(avgH) + '・切り上げ）×働いた時間（所定内＋有休）' + prorate.min + '分÷60' :
        '日割り ' + base + '÷平均所定労働日数×' + prorate.days + '日') : (sg ? '月給' + base + '×' + shTxt(sg) : '月給'), { fixed: true });
      /* 給与の額の直し（代表者の決定 2026-11-20）: 予定も前提も無い勤務は全部が法定内残業に入り、基本給も満額のまま。数え方は変えず、確かめを促す警告を出す（勤怠の「確認済み」では消えない） */
      if (m('noSchedWorkMin') > 0) warn('no_sched_monthly', '予定の無い勤務が' + m('noSchedWorkMin') + '分あり、全部を残業として数えています。勤怠の「職員と番号」で固定時間の前提を入れてください');
    } else if (type === 'hourly') {
      var hMin = m('schedInMin') + m('paidMin');
      /* 給与の額の直し（代表者の決定 2026-11-20・反証レビュー 2026-11-21）: 予定の無い日の有休（シフトの「有」の日・手入力で予定の無い日）は、勤怠が1日を8時間などで数えるので、
         1日の所定時間が入っている時は「予定の無い日の有休の日数×1日の所定時間」で払う。予定のある日の有休は今までどおりその日の予定の実働（paidMin のまま）。
         1日の所定時間が空の時は今の値のまま払い、警告を出す。鍵（paidNoSchedDays・paidNoSchedMin）の無い古い控えは今までどおり paidMin で払う */
      var nsD = A.paidNoSchedDays != null && A.paidNoSchedMin != null ? halfNum('paidNoSchedDays') : 0, nsM = nsD > 0 ? Math.min(m('paidNoSchedMin'), m('paidMin')) : 0;
      if (nsD > 0 && nsM > 0 && !dayH.missing) {
        var nsQ = qMul(qMul(mHalf('paidNoSchedDays'), dayH), Q(60)), keepMin = m('paidMin') - nsM, hsQ = qAdd(intQ(m('schedInMin') + keepMin), nsQ);
        basePaid = yen(qDiv(qMul(intQ(base), hsQ), Q(60)), S.round.hourly_base);
        hMin = Math.round(qNum(hsQ));
        pay('basic', '基本給', hMin, base, basePaid, '時給×(所定内' + m('schedInMin') + '分＋有休（予定のある日・時間単位）' + keepMin + '分＋予定の無い日の有休' + nsD + '日×1日の所定時間' + qNum(dayH) + '時間×60)÷60', { fixed: true });
      } else {
        if (nsD > 0 && nsM > 0) needDayH();
        basePaid = yen(qDiv(qMul(intQ(base), intQ(hMin)), Q(60)), S.round.hourly_base);
        pay('basic', '基本給', hMin, base, basePaid, '時給×(所定内＋有休)' + hMin + '分÷60', { fixed: true });
      }
      /* 勤怠 v5 段4（仮置き）: 時間単位の有休は効く分（その日の所定の時間のうち働かなかった分まで）が paidMin に入っているので上の基本給で払う。有給の特別休暇は時給×その分。無給の特別休暇・代休は払わない */
      if (m('specialPaidMin') > 0) {
        var spH = yen(qDiv(qMul(intQ(base), intQ(m('specialPaidMin'))), Q(60)), S.round.hourly_base);
        pay('special_paid', '特別休暇（有給）', m('specialPaidMin'), base, spH, '時給×特別休暇' + m('specialPaidMin') + '分÷60', { fixed: true });
      }
    } else if (type === 'daily') {
      /* 法定休日に働いた日は法定休日労働（×1.35 の全額）で払うので、基本給の日数から除く */
      var wd = m('workDays');
      /* freee の月の集計を取り込んだ月分は、freee の労働日数に有休の日が入っていて、取り込みの paidOffDays は 0（下の有休の行は出ない）。
         有休の日を基本給の日数に入れたまま払う（日数から除くと有休が払われなくなる・反証レビュー 2026-12-17） */
      if (A.holidayWorkDays != null) wd = Math.max(0, wd - m('holidayWorkDays'));
      else if (m('holidayMin') > 0) warn('holiday_days_unknown', '法定休日に働いた日数が分かりません（基本給の日数から除いていません）');
      basePaid = base * wd;
      pay('basic', '基本給', wd, base, basePaid, '日給×出勤日数（法定休日を除く）', { fixed: true });
      /* 有休は半日きざみのまま（日給×0.5日・2026-11-21。前は日数を整数に丸めて半日も1日分を払っていた）。整数の日は今と同じ額。
         反証レビュー（2026-11-21）: 働いた日はその日の日給をもう満額払っているので、働いた日の半日有休は上乗せしない（働いていない日の有休 paidOffDays だけ払う・時間単位の有休・特別休暇と同じ）。
         鍵の無い古い控えは今までどおり有休の日数で払う */
      var plK = A.paidOffDays != null ? 'paidOffDays' : 'paidDays';
      if (halfNum(plK) > 0) pay('paid_leave', '有休（日給）', halfNum(plK), base, yen(qMul(intQ(base), mHalf(plK)), S.round.hourly_base), plK === 'paidOffDays' ? '日給×働いていない日の有休の日数' : '日給×有休の日数', { fixed: true });
      /* 勤怠 v5 段4（仮置き・反証レビュー 2026-11-20）: 働いた日はその日の日給をもう満額払っているので上乗せしない。働いていない日だけ、
         時間単位の有休は「効く分÷1日の所定時間×日給」（hourlyPaidOffMin）、有給の特別休暇は「日給×日数」（specialPaidOffDays）。無給の特別休暇・代休は払わない */
      if (m('hourlyPaidOffMin') > 0) {
        var dhH = needDayH(), hpD = yen(qDiv(qMul(intQ(base), intQ(m('hourlyPaidOffMin'))), qMul(dhH, Q(60))), S.round.hourly_base);
        pay('paid_leave_hour', '有休（時間単位）', m('hourlyPaidOffMin'), base, hpD, '日給×働いていない日の時間単位の有休' + m('hourlyPaidOffMin') + '分÷60÷1日の所定時間' + qNum(dhH), { fixed: true });
      }
      if (halfNum('specialPaidOffDays') > 0) {
        var spD = yen(qMul(intQ(base), mHalf('specialPaidOffDays')), S.round.hourly_base);
        pay('special_paid', '特別休暇（有給）', halfNum('specialPaidOffDays'), base, spD, '日給×働いていない日の特別休暇の日数', { fixed: true });
      }
    }
    if (board || Number(P.board_pay) > 0) {
      var bp = int(P.board_pay), bpv = share('board', bp);
      pay('board', '役員報酬', null, bp, bpv, sg ? '役員報酬' + bp + '×' + shTxt(sg) : '役員報酬', { fixed: true, labor: false });
    }

    /* 手当（定義の並び） */
    var pa = Array.isArray(P.allowances) ? P.allowances : [];
    paAll = paAll.concat(pa);
    var otBaseAdds = [], attBaseFixed = 0, minWageFixed = 0, nightIncluded = 0, nightAllowCount = 0, ktMade = 0;
    /* 勤怠の手当（2026-12-08・仮置き）: code が 'kt_' ＋勤怠の手当の code で数え方が回数の定義は、勤怠の締めの控え（att.allow・kintai-allow.js の readRow の形）の額をそのまま払う。
       単価と額は勤怠の設定で決まり、払うかどうか（対象外・夜勤専従など）も勤怠の側で決める＝職員の給与設定に行が無くても払う。給与設定の行は月の上限（cap）だけを使い、額は使わない */
    var ktDefs = order.filter(function (def) { return ktCodeOf(def) && def.hidden !== true; });
    /* 勤怠の手当は月の額のまま最初の区切りで1回だけ払う（版で単価が変わらないため） */
    var AL = (!sg || sg.first) && attFull && attFull.allow && typeof attFull.allow === 'object' ? attFull.allow : null;
    if ((!sg || sg.first) && ktDefs.length && att && att.locked !== false) {
      if (attFull.allowBad) warn('allow_bad', '勤怠の手当の控えの形が違います（勤怠の手当は払っていません）');
      else if (!AL) {
        /* 控えに手当が無い（反証レビュー 2026-12-09・文は仮置き）: この機能の配信（ALLOW_SINCE）より後に締めた月分は、手当を数えない画面で締めたので画面で止める（allow_missing は payroll.js の UI_BLOCK_WARN）。
           配信より前に締めた月分は今までどおり知らせだけ（allow_missing_old）。締めた日時（att.lockedAt）が分からない時は止める側 */
        var lkt = attFull.lockedAt ? Date.parse(attFull.lockedAt) : NaN;
        if (isFinite(lkt) && lkt < ALLOW_SINCE) warn('allow_missing_old', 'この機能より前に締めた月分です。勤怠の手当は払っていません');
        else warn('allow_missing', '勤怠の手当が締めの控えにありません（手当を数えない画面で締めた月分です）。勤怠で締め直すと数えます。勤怠の手当は払っていません');
      }
      else if (AL.imported) warn('allow_imported', AL.items && AL.items.oncall ? 'freee から月の集計を取り込んだ月分のため、勤怠の手当はオンコール手当だけを数えています' : 'freee から月の集計を取り込んだ月分のため、勤怠の手当は数えていません');
    }
    if ((!sg || sg.first) && int(input.oncallNoAtt) > 0) warn('oncall_noatt', '「勤怠を使わない」人のため、勤怠で入れたオンコール手当（' + int(input.oncallNoAtt) + '円）は払っていません。払う時は「その月だけの調整」に入れてください');
    /* 勤怠でオンコールの回数を入れたのに、給与に払うための定義が無い・隠してある（黙って払わないのを防ぐ・画面で止める・文は仮置き 2026-12-22） */
    if (AL && att && att.locked !== false && AL.items && AL.items.oncall && int(AL.items.oncall.amt) > 0 && !ktDefs.some(function (d) { return ktCodeOf(d) === 'oncall'; }))
      warn('oncall_def_missing', 'オンコール手当（' + int(AL.items.oncall.amt) + '円）を払うための手当の定義がありません。設定の「手当・控除の定義」で「オンコール手当の定義を作る」を管理者が押してください（隠してある時は「隠す」を外します）');
    if (AL && att && att.locked !== false && int(AL.oncall) > 0 && !(AL.items && AL.items.oncall))
      warn('oncall_unpaid', '勤怠にオンコールの回数（' + int(AL.oncall) + '回）がありますが、手当の対象外の人か、オンコール手当を使わない設定のため払っていません。払う時は勤怠管理の設定を直して締め直してください');
    order.forEach(function (def) {
      if (def.sec && def.sec !== 'pay') return;
      var ktc = ktCodeOf(def), ktList = null;
      if (ktc) {
        /* 勤怠の手当は1つの定義に1行だけ（給与設定に同じ code が2行あっても2回払わない） */
        var kx = def.hidden !== true && AL && (!AL.imported || ktc === 'oncall') && AL.items && typeof AL.items === 'object' ? AL.items[ktc] : null;   /* 取り込んだ月分は手で入れたオンコール手当だけ */
        if (!kx || !(int(kx.amt) > 0)) return;   /* 項目が無い・0円（通勤の距離が未設定の人など）は行を作らない（仮置き） */
        var ent = null; for (var e0 = 0; e0 < pa.length; e0++) if (pa[e0] && pa[e0].code === def.code) { ent = pa[e0]; break; }
        ktList = [{ code: def.code, cap: ent ? ent.cap : null, kt: kx }];
      }
      var src0 = ktList || pa, nth = 0;
      for (var i = 0; i < src0.length; i++) {
        var a = src0[i];
        if (!a || a.code !== def.code) continue;
        nth++;
        var at = attrsOf(def), amt = a.kt ? (typeof a.kt.unit === 'number' && isFinite(a.kt.unit) ? a.kt.unit : null) : int(a.amount), calc = def.calc || 'fixed', qty = null, v, basis, capped = false;
        if (calc === 'fixed' && prorate && prorate.mode === 'hourly8' && def.sec === 'pay') {
          v = 0; basis = '入職・退職の月は時給に含めて基本給で払いました';
          if (at.min_wage) minWageFixed += amt;
        } else if (calc === 'fixed' && noWork) {
          v = 0; basis = NO_WORK_TXT; noWorkCut += amt;
          if (at.min_wage) minWageFixed += amt;
        } else if (calc === 'fixed') {
          v = at.prorate ? prorated(amt, 'f' + def.code + '#' + nth) : share('f' + def.code + '#' + nth, amt);
          basis = at.prorate && prorate ? '日割り' : (sg ? '定額' + amt + '×' + shTxt(sg) : '定額');
          if (at.attendance_base) attBaseFixed += v;
          if (at.min_wage) minWageFixed += amt;
        } else if (a.kt) {
          /* 額は勤怠の締めの控えの額（円の整数）。丸めは勤怠の側（kintai-allow.js）で済んでいる */
          qty = Math.max(0, fin(a.kt.qty)); v = Math.max(0, int(a.kt.amt));
          var ut = amt == null ? '' : amt;
          basis = ktc === 'sunday_h' ? '勤怠の手当（日曜の' + qty + '分・単価' + ut + '円/時間）' : ktc === 'dist' ? '勤怠の手当（' + qty + 'km・単価' + ut + '円/km）' :
            ktc === 'commute' ? '勤怠の手当（' + qty + '日・1日' + ut + '円）' : '勤怠の手当（単価' + ut + '円）';
          if (a.cap != null && a.cap !== '' && isFinite(Number(a.cap)) && Number(a.cap) >= 0 && v > int(a.cap)) { v = int(a.cap); basis += '（月の上限 ' + v + '円）'; capped = true; }
        } else {
          if (calc === 'count') {
            var src = a.count_source;
            /* 手入力の回数は月の回数なので、分けた時は最後の区切りの版の回数×単価だけを払う（仮置き） */
            if (sg && !sg.last && !(src && src !== 'manual')) continue;
            qty = src && src !== 'manual' ? Math.max(0, Number((A.counts || {})[src]) || 0) : Math.max(0, Number(a.count) || 0);
            basis = '回数×単価';
            /* 記号の回数・夜勤の回数は予定（シフト）から数えるので、勤務の無い月は回数があっても払わない */
            if (noWork && qty > 0) { noWorkCut += amt; qty = 0; basis = NO_WORK_TXT; }
          } else if (calc === 'night_shift') { qty = m('nightShiftCount'); basis = '夜勤回数×単価'; if (noWork && qty > 0) { noWorkCut += amt; qty = 0; basis = NO_WORK_TXT; } }
          else if (calc === 'day') {
            /* freee の月の集計を取り込んだ月分（A.imported）は、freee の労働日数に有休の日が入っているので、1日まるごとの有休の日数を除く。
               半日の有休の日は働いた日なので除かない（freee の明細と同じ・2026-12-17 本人指示） */
            if (A.imported === true && halfNum('paidDays') > 0) { qty = Math.max(0, m('workDays') - Math.floor(halfNum('paidDays'))); basis = '出勤日数（freee の労働日数から有休の日を除く）×単価'; }
            else { qty = m('workDays'); basis = '出勤日数×単価'; }
          }
          else if (calc === 'hour') { qty = m('workMin'); basis = '労働時間×単価'; }
          else continue;
          var rmode = ROUND_MODES[def.round] && def.round !== 'none' ? def.round : 'ceil';
          v = calc === 'hour' ? yen(qDiv(qMul(intQ(amt), intQ(qty)), Q(60)), rmode) : yen(qMul(intQ(amt), decQ(qty)), rmode);
          /* 月の上限（a.cap・0以上の整数の円・空は上限なし。freee の通勤手当（日額・月の上限）を写す・統合 0146・2026-11-28） */
          if (a.cap != null && a.cap !== '' && isFinite(Number(a.cap)) && Number(a.cap) >= 0 && v > int(a.cap)) { v = int(a.cap); basis += '（月の上限 ' + v + '円）'; capped = true; }
        }
        /* 上限で止めた時間の手当は、払った月の額を月平均所定時間で割って足す（時間あたりの単価のまま足すと、基礎が払った額より高くなる・反証レビュー 2026-11-28） */
        if (at.overtime_base && !board) otBaseAdds.push({ calc: capped ? 'capped' : calc, month: calc === 'fixed' ? amt : v, perHour: amt });
        if (at.includes_night_premium) { nightIncluded += v; nightAllowCount++; }   /* 勤怠の手当の行（a.kt）も同じ道（kt_night の既定は深夜の割増を含む・2026-12-09） */
        if (a.kt) ktMade++;
        pay('f' + def.code, def.name || def.code, qty, amt, v, basis, { tax: at.income_tax, labor: at.labor_ins, fixed: at.fixed_wage, si: at.social_ins });
      }
    });

    /* 手当の単価と対象を保存しないまま締めた月分（控えの allowCfg.unsaved・反証レビュー 2026-12-09・文は仮置き）: 勤怠の手当の行を1つ以上作った人だけ。画面で止める（payroll.js の UI_BLOCK_WARN） */
    if (ktMade > 0 && attFull && attFull.allowUnsaved === true) warn('allow_unsaved', '勤怠の手当の単価と対象を保存しないまま締めた月分です。勤怠管理の設定の『手当の単価と対象』を保存してから締め直してください');

    /* 固定残業代（profile.fixed_ot: { allowance_code, covered_min, checked }・無ければ今の動き） */
    var fixedOt = null;
    if (P.fixed_ot && typeof P.fixed_ot === 'object' && !board) {
      var cov = Math.max(0, int(P.fixed_ot.covered_min));
      var fcode = P.fixed_ot.allowance_code;
      var hasAllow = fcode && defs[fcode] && pa.some(function (a) { return a && a.code === fcode; });
      if (!hasAllow) warn('fixed_ot_allowance', '固定残業代の手当が設定にありません（含む時間を引かずに数えました）');
      else {
        var covTxt = '';
        if (prorate && prorate.mode === 'hourly8') {
          covTxt = '月' + cov + '分×出勤' + prorate.dIn + '日÷平日' + prorate.dAll + '日';
          cov = prorate.dAll > 0 ? Math.floor(cov * prorate.dIn / prorate.dAll) : 0;
          covTxt = sg ? '（月全体の ' + cov + '分＝' + covTxt + ' のうち）' : '（' + covTxt + '）';
        }
        fixedOt = { code: fcode, covered: cov, txt: covTxt };
      }
      /* 含む時間を確かめたか（checked が true でなければ知らせる・数え方は変えない・代表者の決定 2026-11-19・文は仮置き） */
      if (P.fixed_ot.checked !== true) warn('fixed_ot_unchecked', '固定残業代の含む時間を freee の画面か雇用契約書で確かめてください');
    }

    /* 割増の単価 */
    var R_ = S.ot_rates, unit = null;
    if (!board) {
      var addH = otBaseAdd(otBaseAdds, avgH);
      if (type === 'monthly' && prorate && prorate.mode === 'hourly8') unit = prorate.otUnit;
      else if (type === 'monthly') unit = roundQ(qAdd(qDiv(intQ(base), avgH), addH), S.round.hour_unit);
      else if (type === 'hourly') unit = roundQ(qAdd(intQ(base), addH), S.round.hourly_unit);
      else if (type === 'daily') unit = roundQ(qAdd(qDiv(intQ(base), needDayH()), addH), S.round.hourly_unit);
    }
    if (unit) {
      var unitTxt = qNum(unit);
      /* 残業の分け方（1.0倍で数える分）: 払う時間外（固定残業代の人は含む分を引いた後）から先に取り分け、法定内残業の行（倍率 in）へ移す。
         移した分は法定の時間外ではないので、60時間超の上乗せの分からも引く（本人指示 2026-12-23） */
      var flatWant = OS ? (flatMany ? flatLeft : sg && !sg.first ? OS.flat_after : OS.flat) : 0, flatUse = 0, outPay = m('legalOverMin'), outFx = '';
      if (fixedOt) {
        /* 手当と別に支給する残業（勤怠の sepOverMin・日の印 ot_sep・統合 0240・代表者の決定 2026-12-21）: 別の業務を頼んだ時・人員不足の時の残業は、
           含む分から引かずに全部払う。払う分＝別に支給する分＋（残りの時間外−含む分 の 0 以上）。固定残業代の無い人は sepOverMin を読まない（今と同じ） */
        var sepM = Math.min(m('sepOverMin'), outPay);
        /* 含む分は期間の頭の区切りから順に使う（分けない時は今までと同じ数え: 別に支給する分＋max(0, 残り−含む分)） */
        var restM = outPay - sepM, useM = Math.min(restM, Math.max(0, fixedOt.covered - otCovUsed));
        otCovUsed += useM;
        outPay = sepM + restM - useM;
        outFx = '（固定残業代に含む ' + (sg ? useM : fixedOt.covered) + '分' + fixedOt.txt + 'を引いた後' + (sepM > 0 ? '・手当と別に支給する残業 ' + sepM + '分を含む' : '') + '）';
      }
      if (flatWant > 0) {
        flatUse = Math.min(flatWant, outPay);
        if (flatMany) flatLeft -= flatUse;
        if (flatMany ? sg.last && flatLeft > 0 : flatWant > outPay) warn('ot_flat_over', flatMany ? '残業の分け方の「1.0倍で数える残業」（' + OS.flat + '分）が、その月の払う残業（' + (OS.flat - flatLeft) + '分）より長いので、ある分だけを使いました' :
          '残業の分け方の「1.0倍で数える残業」（' + (sg ? '改定日の' + (sg.first ? '前' : '後') + 'の分 ' : '') + flatWant + '分）が、払う残業（' + outPay + '分）より長いので、ある分だけを使いました');
        outPay -= flatUse;
      }
      [['in', 'legalInOverMin', 'ot_in', '法定内残業'], ['out', 'legalOverMin', 'ot_out', '時間外労働'], ['over60', 'over60Min', 'ot_over60', '60時間超の上乗せ'],
        ['night', 'nightMin', 'ot_night', '深夜の上乗せ'], ['holiday', 'holidayMin', 'ot_holiday', '法定休日労働']].forEach(function (x) {
        var mins = m(x[1]), name = x[3], fx = '';
        /* 固定残業代: 含む分（covered_min）は時間外の分から先に引き、超えた分だけを「残業代」として払う（上の outPay）。
           法定内残業・60時間超・深夜の上乗せは今のまま。固定残業の手当そのものは手当の行で満額 */
        if (x[0] === 'out') { mins = outPay; fx = outFx; if (fixedOt) name = '残業代'; if (flatUse > 0) fx += '（' + R_['in'] + '倍で数える ' + flatUse + '分を除く）'; }
        if (x[0] === 'in' && flatUse > 0) { fx = '（時間外のうち ' + R_['in'] + '倍で数える ' + flatUse + '分を含む）'; mins += flatUse; }
        if (x[0] === 'over60' && flatUse + flatCarry > 0) { var fcut = Math.min(mins, flatUse + flatCarry); flatCarry += flatUse - fcut; mins -= fcut; }
        if (x[0] === 'night') {
          var need = mins ? yen(qDiv(qMul(qMul(unit, rateQ(R_.night)), intQ(mins)), Q(60)), S.round.premium) : 0;
          /* 含む手当がその月に無い・0円の人は、含めようがないので上乗せを払う */
          if (S.night_premium === 'included' && nightAllowCount > 0 && nightIncluded > 0) {
            if (need > nightIncluded) warn('night_shortfall', '深夜の割増（' + need + '円）が夜勤手当（' + nightIncluded + '円）を超えています');
            return;
          }
        }
        if (!mins) return;
        var v = yen(qDiv(qMul(qMul(unit, rateQ(R_[x[0]])), intQ(mins)), Q(60)), S.round.premium);
        pay(x[2], name, mins, unitTxt, v, '単価' + unitTxt + '×' + R_[x[0]] + '×' + mins + '分÷60' + fx, {});
      });
      /* 反証レビュー（2026-11-21・仮置き）: 日給の人が全部を法定休日に働いた日（基本給の日数から除いた日）は、その日の休日労働の額が日給より少なければ差を足す（多い方を払う）。
         日ごとの実働は勤怠の holidayDaysMin（無い古い控えは足さない） */
      if (type === 'daily' && Array.isArray(A.holidayDaysMin) && A.holidayDaysMin.length) {
        var gap = 0, gapN = 0;
        A.holidayDaysMin.forEach(function (hm) {
          hm = Math.max(0, int(hm));
          var pd = yen(qDiv(qMul(qMul(unit, rateQ(R_.holiday)), intQ(hm)), Q(60)), S.round.premium);
          if (pd < base) { gap += base - pd; gapN++; }
        });
        if (gap > 0) pay('holiday_gap', '休日の日給との差', gapN, base, gap, '全部を法定休日に働いた日のうち、その日の休日労働の額が日給' + base + '円より少ない' + gapN + '日の差', {});
      }
    }

    /* 欠勤・遅刻早退の控除（月給だけ・マイナスの支給） */
    if (type === 'monthly' && att && !noWork) {
      var dBase = base + attBaseFixed, capLeft = basePaid + attBaseFixed;
      var hu = roundQ(qDiv(intQ(dBase), avgH), S.round.deduct_unit);
      /* 欠勤の日数（半日きざみ・欠勤の印の日に半日の休暇があると 0.5 日）×日額＋欠勤の分（欠勤の印の日の休暇で埋まらない残り）×時間単価（再確認の反証 2026-11-20・仮置き）。
         欠勤の分が無い月は今までと同じ式・同じ根拠の文 */
      var abD = halfNum('absentDays'), abP = m('absentPartMin');
      /* 入社・退職の月を時給×働いた時間で数えた月は、働かなかった時間をもう払っていないので、欠勤・無給の休暇・遅刻早退の控除はしない */
      var noAbs = !!(prorate && prorate.mode === 'hourly8');
      if (S.absence_deduct && !noAbs && (abD > 0 || abP > 0)) {
        var dhA = needDayH();
        var abQ = qMul(qMul(hu, dhA), mHalf('absentDays'));
        if (abP > 0) abQ = qAdd(abQ, qDiv(qMul(hu, intQ(abP)), Q(60)));
        var ab = Math.min(capLeft, yen(abQ, S.round.deduct));
        capLeft -= ab;
        pay('absence', '欠勤控除', abD, qNum(hu), -ab, '時間単価' + qNum(hu) + '×1日の所定時間' + qNum(dhA) + '×日数' + (abP > 0 ? '＋時間単価×欠勤の時間' + abP + '分÷60' : ''), { fixed: false });
      }
      /* 勤怠 v5 段4（仮置き）: 無給の特別休暇と代休は、欠勤と同じに日数で控除する（有給の特別休暇・時間単位の有休は控除しない。時間単位の有休の時間は勤怠の計算が遅刻・早退から除いてある） */
      var ulD = halfNum('specialUnpaidDays') + halfNum('compDays');
      if (S.absence_deduct && !noAbs && ulD > 0) {
        var dhU = needDayH(), ulQ = qAdd(mHalf('specialUnpaidDays'), mHalf('compDays'));
        var ul = Math.min(capLeft, yen(qMul(qMul(hu, dhU), ulQ), S.round.deduct));
        capLeft -= ul;
        pay('leave_unpaid', '特別休暇（無給）・代休の控除', ulD, qNum(hu), -ul, '時間単価' + qNum(hu) + '×1日の所定時間' + qNum(dhU) + '×日数', { fixed: false });
      }
      var lm = m('lateMin') + m('earlyLeaveMin');
      /* 遅刻・早退の控除は職員ごとに決められる（職員の給与設定の late_deduct・統合 0235・代表者の決定 2026-12-19）:
         'on' は引く・'off' は引かない・それ以外（鍵なし・ほかの値）は給与の設定の late_deduct のとおり。行・式・端数は変えない */
      var lateOn = noAbs ? false : P.late_deduct === 'on' ? true : P.late_deduct === 'off' ? false : !!S.late_deduct;
      if (lateOn && lm > 0) {
        var la = Math.min(capLeft, yen(qDiv(qMul(hu, intQ(lm)), Q(60)), S.round.deduct));
        pay('late', '遅刻早退控除', lm, qNum(hu), -la, '時間単価' + qNum(hu) + '×' + lm + '分÷60', { fixed: false });
      }
    }

    /* 通勤（非課税は限度まで） */
    var cm0 = P.commute && typeof P.commute === 'object' ? int(P.commute.monthly) : 0, cm = cm0 > 0 && !noWork ? share('commute', cm0) : 0;
    if (noWork) noWorkCut += cm0;
    if (cm > 0) {
      var lim = R.commuteLimit ? R.commuteLimit(payDate, P.commute.means, P.commute.distance_km == null || P.commute.distance_km === '' ? NaN : Number(P.commute.distance_km), P.commute.parking_monthly) : null;
      var nt = cm;
      /* 非課税限度の表は国税庁の表（payroll-rates.js の COMMUTE・支給日で選ぶ）。手段か距離が分からない人・併用の人は今の扱いのまま（全額を非課税）で知らせる（仮置き 2026-11-21） */
      /* 手段が空・車（自転車も）で片道の距離が空は入力で直せるので commute_input_missing に分ける（画面だけの止め・payroll.js の UI_BLOCK_WARN・代表者の決定 2026-12-04）。
         併用・率表に無いは今までどおり commute_limit_unknown（止めない・仮置き）。金額の数え方は変えない */
      if (lim == null) {
        var cmMeans = P.commute.means, cmKm = P.commute.distance_km;
        if (!cmMeans) warn('commute_input_missing', '通勤の手段が空なので、通勤手当の非課税限度を決められません（全額を非課税として数えました）');
        else if (cmMeans === 'car' && (cmKm == null || cmKm === '' || !isFinite(Number(cmKm)))) warn('commute_input_missing', '通勤の片道の距離が空なので、通勤手当の非課税限度を決められません（全額を非課税として数えました）');
        else warn('commute_limit_unknown', cmMeans === 'mixed' ? '併用の通勤手当は非課税限度を数えていません（全額を非課税として数えました・分け方を確かめてください）' :
          '通勤手当の非課税限度が率表にありません（全額を非課税として数えました）');
      }
      else { nt = Math.min(cm, Math.max(0, lim - ntUsed)); ntUsed += nt; }
      pay('commute', '通勤手当', null, cm0, cm, (sg ? '月額' + cm0 + '×' + shTxt(sg) + '・' : '') + (nt < cm ? '非課税 ' + nt + '円・課税 ' + (cm - nt) + '円' : '非課税'), { fixed: true, nontax: nt, si: true });
    }
    /* 最低賃金の判定は区切りごとの版で、警告の並びを今までと同じにするため最後に呼ぶ */
    mwChecks.push(function () {
      if (!board && unit !== null) {
        var mw = R.minWage ? R.minWage(S.prefecture, sg ? sg.to : period.to) : null;
        if (mw == null) warn('min_wage_unknown', '最低賃金が率表にありません（判定していません）');
        else {
          var eq;
          if (type === 'monthly') eq = qDiv(intQ(base + minWageFixed), avgH);
          else if (type === 'hourly') eq = qAdd(intQ(base), qDiv(intQ(minWageFixed), avgH));
          else eq = qAdd(qDiv(intQ(base), needDayH()), qDiv(intQ(minWageFixed), avgH));
          if (qCmp(eq, intQ(mw)) < 0) warn('min_wage', '時間あたり ' + qNum(eq) + '円が最低賃金 ' + mw + '円を下回っています');
        }
      }
    });
    return true;
    }   /* payPart のおわり */

    var A = att || {};
    function m(k) { return Math.max(0, int(A[k])); }
    function halfNum(k) { return Math.max(0, Math.round(fin(A[k]) * 2)) / 2; }
    if (!SEG) { if (!payPart(P, att, null)) return item; }
    else {
      var segLines = [];
      for (var sgi = 0; sgi < SEG.length; sgi++) {
        curSeg = SEG[sgi]; curLines = segLines[sgi] = [];
        if (!payPart(SEG[sgi].profile, SEG[sgi].att, SEG[sgi])) { curLines = lines; curSeg = null; return item; }
      }
      curLines = lines; curSeg = null;
      mergeSegLines(lines, segLines, SEG);
      if (SEG.some(function (s7) { return s7.profile.pay_type !== P.pay_type; })) warn('mid_paytype', '給与形態が期間の途中で変わっています（区切りごとの形態で数えました）');
    }

    if (noWorkCut > 0) warn('no_work_no_pay', (attFull ? '勤務も有休も無い月のため、基本給・定額の手当・月額の通勤手当は払いません（0円）。' : '勤怠の集計が無いため、基本給・定額の手当・月額の通勤手当は 0円です。勤怠を締める前の時は、締めてから計算し直してください。') +
      '払う時は、' + (attFull && attFull.imported === true ? '勤怠の取り込みの有休の日数を直すか' : '有休の日を勤怠に入れるか') + '、職員の給与設定の「勤怠を使わない」を付けるか、「その月だけの調整」に入れてください');

    /* 勤怠の手当と給与の設定の手当の二重の知らせ（止めない・2026-12-08・文は仮置き）。調整の行は見ない */
    function payAmt(code) { for (var j = 0; j < lines.length; j++) if (lines[j].sec === 'pay' && lines[j].code === code) return lines[j].amount; return 0; }
    if (payAmt('fkt_commute') > 0 && lines.some(function (l) { return l.sec === 'pay' && l.code !== 'fkt_commute' && !/^adj/.test(String(l.code)) && /通勤/.test(String(l.name || '')) && l.amount > 0; })) {
      warn('dup_commute', '通勤手当が2つあります（勤怠の距離と給与の設定の両方）。どちらかにしてください');
    }
    if (payAmt('fkt_night') > 0 && order.some(function (def) {
      /* 定額で深夜の割増を含む夜勤手当と、数え方が夜勤の回数×単価（night_shift）の手当（2026-12-08 リードの依頼で広げた） */
      if ((def.sec && def.sec !== 'pay') || ktCodeOf(def)) return false;
      if (def.calc !== 'night_shift' && ((def.calc && def.calc !== 'fixed') || !attrsOf(def).includes_night_premium)) return false;
      return payAmt('f' + def.code) > 0;
    })) {
      warn('dup_night', '定額の夜勤手当と回数の夜勤手当の両方があります（夜勤専従の人は勤怠の設定で「夜勤専従」にしてください）');
    }
    /* 勤怠の手当の行（fkt_）と同じ名前の支給の行（fkt_ 以外）の両方（止めない・反証レビュー 2026-12-09・文は仮置き）。名前は空白を除いて比べる。調整の行は見ない（dup_commute と同じ・仮置き） */
    var nmSq = function (x) { return String(x == null ? '' : x).replace(/[\s\u3000]/g, ''); }, ktNm = {}, dupNm = [];
    lines.forEach(function (l) { if (l.sec === 'pay' && /^fkt_/.test(String(l.code)) && l.amount !== 0 && nmSq(l.name)) ktNm[nmSq(l.name)] = 1; });
    lines.forEach(function (l) {
      if (l.sec !== 'pay' || /^fkt_/.test(String(l.code)) || /^adj/.test(String(l.code)) || l.amount === 0) return;
      var k = nmSq(l.name); if (k && ktNm[k] && dupNm.indexOf(l.name) < 0) dupNm.push(l.name);
    });
    if (dupNm.length) warn('dup_allow', '同じ名前の手当が2つあります: ' + dupNm.join('、'));

    /* 調整（支給） */
    var adj = Array.isArray(input.adjustments) ? input.adjustments : [];
    var adjDeduct = [], adjSi = 0, adjTax = 0;
    adj.forEach(function (x, i) {
      if (!x) return;
      var v = int(x.amount), nm = x.name || '調整';
      if (x.kind === 'pay') pay('adj:' + i, nm, null, null, v, x.reason || '', {});
      else if (x.kind === 'pay_nontax') pay('adj_nontax:' + i, nm, null, null, v, x.reason || '', { tax: false, labor: false, nontax: v, si: false });
      /* 非課税だが雇用保険・社保の報酬には入る支給（通勤手当・交通費と同じ扱い）。毎月額の違う交通費・通勤手当の差に使う（本人指示 2026-12-23・保存は統合 0254 から） */
      else if (x.kind === 'pay_commute') pay('adj_commute:' + i, nm, null, null, v, x.reason || '', { tax: false, nontax: v });
      else if (x.kind === 'deduct') adjDeduct.push({ code: 'adj:' + i, name: nm, amount: v, si: false, basis: x.reason || '' });
      else if (x.kind === 'deduct_si') { adjDeduct.push({ code: 'adj:' + i, name: nm, amount: v, si: true, basis: x.reason || '' }); adjSi += v; }
      else if (x.kind === 'tax_adjust') adjTax += v;
    });
    /* 残業の分け方の知らせ（本人指示 2026-12-23・文は仮置き・止めない） */
    if (OS && board) warn('ot_split_board', '役員には残業を払わないので、残業の分け方は使っていません');
    /* 交通費の調整は全部を非課税で数える（本人指示）。通勤の手段と距離から限度が分かる人は、通勤手当と合わせて限度を超えたら知らせる（額は変えない・反証レビュー 2026-12-23・文は仮置き） */
    var cmAdj = adj.reduce(function (t0, x) { return t0 + (x && x.kind === 'pay_commute' ? int(x.amount) : 0); }, 0);
    if (cmAdj !== 0 && P.commute && typeof P.commute === 'object' && R.commuteLimit) {
      var cmLim = R.commuteLimit(payDate, P.commute.means, P.commute.distance_km == null || P.commute.distance_km === '' ? NaN : Number(P.commute.distance_km), P.commute.parking_monthly);
      /* 月額のほかに手当として払う通勤手当（勤怠の手当・出勤日数×日額など。非課税で、名前に「通勤」か「交通費」が付く物）も、非課税の分に数える。移動距離手当は通勤の分ではないので数えない */
      var cmNt = lines.reduce(function (t1, l) {
        var dC = l.sec === 'pay' && /^f/.test(String(l.code)) ? defs[String(l.code).slice(1)] : null;
        return t1 + (dC && attrsOf(dC).income_tax === false && /通勤|交通費/.test(String(dC.name || '')) ? l.amount : 0);
      }, ntUsed);
      var cmTx = lines.reduce(function (t2, l) { return t2 + (l.sec === 'pay' && l.code === 'commute' ? l.amount : 0); }, 0) - ntUsed;
      if (cmLim != null && cmAdj < 0 && cmTx > 0) warn('commute_adj_minus', '交通費の調整がマイナスですが、通勤手当に課税の分（' + cmTx + '円）があります。課税の分から減らす時は「支給（課税）」のマイナスで入れてください');
      if (cmLim != null && cmAdj > 0 && cmNt + cmAdj > cmLim) warn('commute_adj_over', '交通費の調整 ' + cmAdj + '円を全部非課税で数えています。通勤手当の非課税 ' + cmNt + '円と合わせると、非課税の限度 ' + cmLim + '円を超えます。通勤の分なら、超えた分は「支給（課税）」で入れてください');
    }
    if (OS && !board && !SEG && (OS.after != null || OS.flat_after > 0 || OS.work_after != null)) warn('ot_split_noseg', '残業の分け方の「改定日の後」の時間は、期間の途中の改定が無い月なので使っていません');
    /* 取り込みの月にも打刻で数えた月にも出す（代表者の決定 2026-12-24・それまでは取り込みの月だけ）。1日・半日の有休では出さない（1.0倍が要る月の目印にならず、空振りだけが増えるため） */
    if (!OS && attFull && int(attFull.hourlyPaidMin) > 0 && lines.some(function (l) { return l.sec === 'pay' && l.code === 'ot_out'; }))
      warn('ot_flat_hint', '時間単位の有休が' + int(attFull.hourlyPaidMin) + '分あり、残業もあります。1.0倍で数える残業がある時は「残業の分け方」に入れてください');
    /* 期間の途中の改定で分けた月に「その月だけの調整」の支給もある時は、昇給分を二重に払っていないかを知らせる（額は変えない・止めない・2026-12-22・文は仮置き） */
    if (SEG && adj.some(function (x) { return x && (x.kind === 'pay' || x.kind === 'pay_nontax' || x.kind === 'pay_commute') && int(x.amount) > 0; }))
      warn('mid_adjust', 'この月は期間の途中の改定で時給・手当を分けて数えています。「その月だけの調整」でも昇給分を払っていないか確かめてください（二重払いになります）');

    /* 控除の定義で「賃金から外す」（wage_out）の印があるもの（選択制の確定拠出年金の掛金など）は、控除でなく支給のマイナスの行にする。
       総支給・課税の支給・社会保険と労働保険の賃金から外れ、社会保険料等には入れない（年末調整・源泉徴収票の収入にも入らない）。
       freee は本人選択の 401k をこの形で払っていた（2026-12-05 に11月の明細で確かめた）。印は既定で外し、iDeCo などには付けない */
    order.forEach(function (def) {
      if (def.sec !== 'deduct' || !(def.attrs && def.attrs.wage_out === true)) return;
      (Array.isArray(P.deductions) ? P.deductions : []).forEach(function (x) {
        if (!x || x.code !== def.code) return;
        var v = int(x.amount);
        if (v) pay('d:' + def.code, def.name || def.code, null, null, -v, '選択制の掛金（支給から外す）', { fixed: false });
      });
    });

    /* 支給の合計と区分 */
    var gross = 0, nontax = 0, labor = 0, fixedW = 0;
    pays.forEach(function (p) {
      gross += p.amount;
      if (!p.tax) nontax += p.amount; else if (p.nontax) nontax += p.nontax;
      if (p.labor) labor += p.amount;
      if (p.fixed) fixedW += p.amount;
    });
    var taxable = gross - nontax;
    if (board) labor = 0;
    var empOn = !!(!board && P.ins && P.ins.emp && P.ins.emp.on && empCovered(P.ins.emp, P, period));
    var empBase = empOn ? Math.max(0, labor) : 0;

    /* 社保（保険料の対象月） */
    var target = S.si_month === 'current' ? ym : ymAdd(ym, -1);
    var ins = P.ins && typeof P.ins === 'object' ? P.ins : {};
    var si = { health: 0, care: 0, support: 0, pension: 0, emp: 0 }, er = [];
    var birth = isDate(P.birth_date) ? P.birth_date : null;
    var hOn = ins.health && ins.health.on, pOn = ins.pension && ins.pension.on;
    /* 加入の印（on）が真偽で入っていない保険は、加入していないとして数え、黙らずに知らせる（取り込みで作った設定など・2026-11-19）。役員は雇用保険を見ない */
    var unset = ['health', 'pension'].concat(board ? [] : ['emp']).filter(function (k) { return !(ins[k] && typeof ins[k] === 'object' && typeof ins[k].on === 'boolean'); });
    if (unset.length) warn('ins_unset', '加入が決まっていない保険があります（' + unset.map(function (k) { return { health: '健康保険', pension: '厚生年金', emp: '雇用保険' }[k]; }).join('・') + '・加入していないとして数えました）');
    if ((hOn || pOn) && !birth) warn('birth_missing', '生年月日が空です（介護・年齢の判定ができません）');
    /* 産休・育休の免除（対象月が免除の期間なら健保・介護・支援金・厚年は0・雇保は賃金で数える） */
    var exempt = (Array.isArray(ins.exempt) ? ins.exempt : []).some(function (x) { return x && isYm(x.from_ym) && x.from_ym <= target && (!isYm(x.to_ym) || target <= x.to_ym); });
    if (exempt) { hOn = false; pOn = false; }
    /* 当月徴収: 資格を取った月が前の期間に入らず、この期間に入った時、その月の分を取りこぼす */
    if (S.si_month === 'current' && (hOn || pOn)) {
      var acqD = [ins.health, ins.pension].map(function (x) { return x && isDate(x.from) ? x.from : (isDate(P.entry_date) ? P.entry_date : null); }).filter(Boolean)[0];
      if (acqD && ymOf(acqD) < target && acqD >= period.from) warn('si_first_month_missed', '資格を取った月（' + ymOf(acqD) + '）の社会保険料をどの明細でも引いていない見込みです（調整で引いてください）');
    }
    var rt = (hOn || pOn) ? R.health(S.prefecture, target) : null;
    if ((hOn || pOn) && !rt) warn('rate_missing', target + ' 分の社会保険料率が率表にありません');
    if (rt && hOn && insCovered(ins.health, P, target) && !(birth && target >= ymOf(birthdayAt(birth, 75)))) {
      var hs = int(ins.health.std);
      if (!hs) warn('std_missing', '健康保険の標準報酬月額が空です');
      else {
        if (R.isStd && !R.isStd('health', hs)) warn('std_bad', '健康保険の標準報酬月額が等級表にありません');
        var std = intQ(hs);
        var careOn = birth && !ins.care_exempt && target >= reachYm(birth, 40) && target < reachYm(birth, 65);
        [['health', '健康保険料', rt.health], ['care', '介護保険料', careOn ? rt.care : 0], ['support', '子ども・子育て支援金', rt.support]].forEach(function (k) {
          if (!k[2]) return;
          var full = qMul(std, rateQ(k[2])), mine = round50(qDiv(full, Q(2)));
          si[k[0]] = mine;
          er.push({ code: 'er_' + k[0], name: k[1] + '（会社）', amount: qNum(qSub(full, intQ(mine))), basis: '標準報酬' + hs + '×' + k[2] + '−本人分' });
        });
      }
    }
    if (rt && pOn && insCovered(ins.pension, P, target) && !(birth && target >= reachYm(birth, 70))) {
      var ps = int(ins.pension.std);
      if (!ps) warn('std_missing', '厚生年金の標準報酬月額が空です');
      else {
        if (R.isStd && !R.isStd('pension', ps, target)) warn('std_bad', '厚生年金の標準報酬月額が等級表にありません');   /* 2026-11-26: 対象月で上限を引く（令和9年9月分から 68万円・payroll-rates.js の PENSION_TOP） */
        var pfull = qMul(intQ(ps), rateQ(rt.pension)), pm = round50(qDiv(pfull, Q(2)));
        si.pension = pm;
        er.push({ code: 'er_pension', name: '厚生年金保険料（会社）', amount: qNum(qSub(pfull, intQ(pm))), basis: '標準報酬' + ps + '×' + rt.pension + '−本人分' });
        er.push({ code: 'er_child', name: '子ども・子育て拠出金', amount: qNum(qMul(intQ(ps), rateQ(rt.childcare_contrib))), basis: '標準報酬' + ps + '×' + rt.childcare_contrib });
      }
    }
    if (empOn) {
      var re = R.employment(period.to, S.emp_ins_kind);
      if (!re) warn('emp_rate_missing', '締め日 ' + period.to + ' の雇用保険料率が率表にありません');
      else {
        si.emp = round50(qMul(intQ(empBase), rateQ(re.worker)));
        er.push({ code: 'er_emp', name: '雇用保険料（会社）', amount: qNum(qMul(intQ(empBase), rateQ(re.employer))), basis: '賃金' + empBase + '×' + re.employer });
      }
    }
    /* 定額の控除（定義の並び）。定義で social_ins が true のものは「社会保険料として扱う」＝税の基礎から引く */
    var pd = Array.isArray(P.deductions) ? P.deductions : [], fixedDed = [], fixedSi = 0;
    order.forEach(function (def) {
      if (def.sec !== 'deduct' || (def.attrs && def.attrs.wage_out === true)) return;   /* 賃金から外す印の控除は上で支給のマイナスにした */
      pd.forEach(function (x) {
        if (!x || x.code !== def.code) return;
        var v = int(x.amount), asSi = !!(def.attrs && def.attrs.social_ins === true);
        if (asSi) fixedSi += v;
        fixedDed.push({ code: 'd:' + def.code, name: def.name || def.code, amount: v, basis: asSi ? '定額（社会保険料として扱う）' : '定額' });
      });
    });
    /* 定義の無い code は黙って落とさず知らせる */
    paAll.concat(pd).forEach(function (x) {
      if (x && x.code && !defs[x.code]) warn('def_missing', '手当・控除の定義が無い項目があります（' + x.code + '）・計算に入れていません');
    });
    var siTotal = si.health + si.care + si.support + si.pension + si.emp + adjSi + fixedSi;

    /* 源泉 */
    var taxBase = taxable - siTotal, tax = 0, col = P.tax && P.tax.col, dep = P.tax ? P.tax.dependents : 0;
    /* 甲乙・扶養の数を確かめたか（dependents_checked が true でない源泉の対象の人に知らせる・代表者の決定 2026-11-19） */
    if ((col === 'kou' || col === 'otsu') && !(P.tax && P.tax.dependents_checked === true)) warn('dependents_unchecked', '扶養の数が未確認です');
    /* 乙欄では扶養の数を引かない（甲から乙へ変えた人の数が残るため・従たる給与の申告書の分は数えない・仮置き 2026-11-21） */
    if (col === 'otsu') {
      if (Math.floor(Number(dep) || 0) >= 1) warn('otsu_dependents', '乙欄では扶養の数を数えていません（従たる給与の申告書を出した方は代表者へ）');
      dep = 0;
    }
    if (col === 'kou' || col === 'otsu') {
      var useComputer = S.tax_method === 'computer' && col === 'kou';
      var ct = useComputer ? taxComputer(taxBase, dep, Number(payDate.slice(0, 4))) : null;
      if (ct !== null) tax = ct;
      else {
        if (useComputer) warn('tax_computer_unavailable', '支給日の年の電算機特例の式がありません（税額表で数えました）');
        var T = R.taxTable(payDate);
        if (!T) warn('tax_table_missing', '支給日の年の税額表がありません（所得税を0円にしています）');
        else tax = taxTable(T, taxBase, dep, col);
      }
    } else if (col !== 'none') warn('tax_col', '源泉の区分（甲・乙）が決まっていません');
    tax = Math.max(0, tax);
    var resident = P.resident_tax && typeof P.resident_tax === 'object' ? Math.max(0, int(P.resident_tax[payDate.slice(0, 7)])) : 0;

    /* 控除の行 */
    var dsum = 0;
    function ded(code, name, amount, basis) { line('deduct', code, name, null, null, amount, basis); dsum += amount; }
    if (si.health) ded('health', '健康保険料', si.health, '対象月 ' + target);
    if (si.care) ded('care', '介護保険料', si.care, '対象月 ' + target);
    if (si.support) ded('support', '子ども・子育て支援金', si.support, '対象月 ' + target);
    if (si.pension) ded('pension', '厚生年金保険料', si.pension, '対象月 ' + target);
    if (empOn) ded('emp', '雇用保険料', si.emp, '賃金 ' + empBase);
    if (col === 'kou' || col === 'otsu') ded('income_tax', '所得税', tax, (col === 'otsu' ? '乙欄' : '甲欄') + ' 課税対象 ' + taxBase);
    /* 税の精算（年調の過不足など）は所得税と別の行。負（還付）もそのまま通す */
    if (adjTax) ded('tax_adjust', '所得税の精算', adjTax, '調整');
    if (resident) ded('resident_tax', '住民税', resident, payDate.slice(0, 7));
    fixedDed.forEach(function (x) { ded(x.code, x.name, x.amount, x.basis); });
    adjDeduct.forEach(function (x) { ded(x.code, x.name, x.amount, x.basis); });
    er.forEach(function (x) { line('employer', x.code, x.name, null, null, x.amount, x.basis); });

    /* 勤怠の行（表示用） */
    if (att) {
      [['workDays', '出勤日数'], ['paidDays', '有休日数'], ['absentDays', '欠勤日数'], ['workMin', '総労働（分）'], ['schedInMin', '所定内（分）'],
        ['legalInOverMin', '法定内残業（分）'], ['legalOverMin', '時間外（分）'], ['over60Min', '60時間超（分）'], ['nightMin', '深夜（分）'],
        ['holidayMin', '法定休日（分）'], ['lateMin', '遅刻（分）'], ['earlyLeaveMin', '早退（分）'], ['nightShiftCount', '夜勤回数']].forEach(function (k) {
        line('att', k[0], k[1], k[0] === 'absentDays' || k[0] === 'paidDays' ? halfNum(k[0]) : m(k[0]), null, 0, '');   /* 欠勤日数は半日きざみ（整数の日は今までと同じ） */
      });
      /* 勤怠 v5 段4: 休暇の種類（ある時だけ出す＝使わない月の行は今のまま・文は仮置き） */
      [['absentPartMin', '欠勤（分・休暇で埋まらない残り）'], ['hourlyPaidMin', '時間単位の有休（分）'], ['specialPaidDays', '特別休暇（有給）日数'], ['specialUnpaidDays', '特別休暇（無給）日数'], ['compDays', '代休日数']].forEach(function (k) {
        var v = /Days$/.test(k[0]) ? halfNum(k[0]) : m(k[0]);
        if (v > 0) line('att', k[0], k[1], v, null, 0, '');
      });
    }

    item.gross = gross; item.taxable = taxable; item.si_total = siTotal; item.emp_ins_base = empBase; item.tax_base = taxBase;
    item.deduct = dsum; item.net = gross - dsum;
    item.buckets = { taxable: taxable, nontax: nontax, emp_ins_base: empBase, labor_ins_base: board ? 0 : Math.max(0, labor), fixed_wage: fixedW, si_by_kind: si };

    /* 警告 */
    if (item.net < 0) warn('net_negative', '差引支給額がマイナスです');
    if (input.prevItem && Number(input.prevItem.gross) > 0) {
      var pg = Number(input.prevItem.gross);
      if (Math.abs(gross - pg) * 5 >= pg) warn('prev_change', '前月の総支給から20%以上変わっています');
    }
    mwChecks.forEach(function (fn) { fn(); });
    if (badNum) warn('bad_number', '数でない値がありました（0として数えました）');
    return item;
  }

  /* ── 画面向けの口（2026-11-19 結びの段・計算の決まりは変えない） ──
     支給日: 月分 ym の pay_day 日（月の日数を超えれば月末）。土日と settings.holidays の日は
     pay_day_shift で寄せる（'before' 前の営業日・既定／'after' 後の営業日／'none' 寄せない）。国民の祝日は settings.holidays に入れた分だけ（仮置き） */
  function payDate(ym, settings) {
    if (!isYm(ym)) return null;
    var s = settings && typeof settings === 'object' ? settings : {};
    var day = Number(s.pay_day);
    day = isFinite(day) && day >= 1 && day <= 31 ? Math.floor(day) : 27;
    var last = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
    var d = ym + '-' + (Math.min(day, last) < 10 ? '0' : '') + Math.min(day, last);
    var step = s.pay_day_shift === 'after' ? 1 : (s.pay_day_shift === 'none' ? 0 : -1);
    var hol = Array.isArray(s.holidays) ? s.holidays : [];
    for (var i = 0; step && i < 31; i++) {
      var w = new Date(d + 'T00:00:00Z').getUTCDay();
      if (w !== 0 && w !== 6 && hol.indexOf(d) < 0) break;
      d = addDays(d, step);
    }
    return d;
  }

  /* ── 6. 賞与（2026-11-23 足した・賞与の計算 v1 §2・CALC_VER とは別の版 BONUS_VER） ──
     computeBonus(input) が1人・1回分の賞与（社保・雇保・源泉）を返す。computeItem（月の給与）とは別の道で、月の給与の数え方は変えない。
     入力（形は報告と試験 check/unit/payroll_bonus_test.js に合わせる）:
       bonus: { pay_date:'YYYY-MM-DD', lines:[{code, amount}] }  code 'bonus' は定義が無くても「賞与」（課税・社保・労保の対象）。ほかは allowanceDefs の定義に従う
       settings（月の給与と同じ給与の設定・prefecture・emp_ins_kind・bonus_period_months（算定期間の月数・既定6・仮置き））
       profile（支給日に有効な給与の設定・月の給与と同じ形）
       allowanceDefs（手当・控除の定義・月の給与と同じ形）
       prev: { kind:'db'|'ytd'|'manual'|'none'|'unconfirmed'|'missing', P（前月の社会保険料等控除後の給与・円）, manualP（任意・手入力の P・食い違いの知らせに使う）, period_months（任意） }
       fyStdSum（同じ年度のほかの回の健保の標準賞与額の和）・fyPriorStd（この年度に他（freee など）で払った健保の標準賞与額・手入力。null は 0 として知らせる）
       monthStdSum（同じ月のほかの回の厚年の標準賞与額の和）・count12（過去12か月のほかの回の数）・count12Other（過去12か月の他での回の数・手入力）
       rates（率表・試験で差し替える時だけ）
     ・保険料の率は支給日の月の率（月の給与の「徴収の月」のずらしを通さない）。雇用保険は支給日の率
     ・源泉は算出率の表（前月の給与 P で率を引く）。前月が無い・P≦0・T が P の10倍を超える時は月額表の方法（国税庁 No.2523）。
       月額表の方法は月額表（taxTable）だけで数え、電算機特例（taxComputer）は使わない */
  var BONUS_VER = 'payroll-bonus-1';
  /* 止めの警告（確定できない）。画面と DB はこの code で見分ける */
  var BONUS_BLOCK = { badinput: 1, calc_error: 1, prev_unconfirmed: 1, prev_missing: 1, rate_missing: 1, tax_table_missing: 1, emp_rate_missing: 1, std_missing: 1, leave_check: 1, tax_col: 1 };   /* 2026-11-23 反証レビュー: leave_check（免除に当たるか分からない）・tax_col（源泉の区分が無い）も止めに足した */
  var BONUS_HEALTH_FY_CAP = 5730000, BONUS_PENSION_MONTH_CAP = 1500000;
  function computeBonus(input) {
    badNum = 0;
    try { return computeBonus_(input); }
    catch (e) {
      return { ver: BONUS_VER, gross: 0, taxable: 0, social: 0, deduct: 0, net: 0, T: 0, tax: 0, taxMethod: null, rate: null, P: null,
        std: { raw: 0, health: 0, pension: 0 }, ins: { health: 0, care: 0, support: 0, pension: 0, emp: 0 },
        employer: { health: 0, care: 0, support: 0, pension: 0, childcare: 0, emp: 0 }, lines: [],
        warns: [{ code: 'calc_error', msg: '計算できませんでした（入力の形を確かめてください）', stop: true }] };
    }
  }
  /* 賞与の資格: 取得は月で見る（取得月より前の月は対象外）。喪失月に払った分は 0（喪失日の前日までに払った分は lost の印）。
     取得と喪失が同じ月なら、取得日〜喪失日の前日に払った分は対象 */
  function bonusCovered(ins, profile, payDate) {
    var from = ins && isDate(ins.from) ? ins.from : (isDate(profile.entry_date) ? profile.entry_date : null);
    var loss = ins && isDate(ins.to) ? ins.to : (isDate(profile.retire_date) ? addDays(profile.retire_date, 1) : null);
    var ym = ymOf(payDate), acq = from ? ymOf(from) : null, lossYm = loss ? ymOf(loss) : null;
    if (acq && ym < acq) return { on: false, lost: false };
    if (lossYm) {
      if (acq && acq === lossYm) return { on: ym === acq && from <= payDate && payDate < loss, lost: false };
      if (ym > lossYm) return { on: false, lost: false };
      if (ym === lossYm) return { on: false, lost: payDate < loss };
    }
    return { on: true, lost: false };
  }
  function computeBonus_(input) {
    input = input || {};
    var R = input.rates || Rates;
    var TT = R && typeof R.bonusRate === 'function' ? R : (isNode ? require('./payroll-tax-table.js') : root.PayrollTaxTable);
    var setIn = input.settings && typeof input.settings === 'object' ? input.settings : {};
    var S = fillSettings(setIn);
    var P = input.profile && typeof input.profile === 'object' ? input.profile : null;
    var bonus = input.bonus && typeof input.bonus === 'object' ? input.bonus : {};
    var payDate = bonus.pay_date, warns = [], lines = [];
    function warn(code, msg) { for (var i = 0; i < warns.length; i++) if (warns[i].code === code) return; warns.push({ code: code, msg: msg, stop: !!BONUS_BLOCK[code] }); }
    function line(sec, code, name, amount, basis) { lines.push({ sec: sec, code: code, name: name, amount: amount, basis: basis || '' }); }
    var out = { ver: BONUS_VER, gross: 0, taxable: 0, social: 0, deduct: 0, net: 0, T: 0, tax: 0, taxMethod: null, rate: null, P: null,
      std: { raw: 0, health: 0, pension: 0 }, ins: { health: 0, care: 0, support: 0, pension: 0, emp: 0 },
      employer: { health: 0, care: 0, support: 0, pension: 0, childcare: 0, emp: 0 }, lines: lines, warns: warns };
    if (!isDate(payDate)) { warn('badinput', '支給日の形が違います'); return out; }
    /* 給与の設定が無い人は標準賞与額の対象も税の欄も決められない（止め・仮置き） */
    if (!P || !Object.keys(P).length) { warn('std_missing', '給与の設定がありません'); return out; }
    var ym = ymOf(payDate), board = P.pay_type === 'board';
    var defs = {};
    (Array.isArray(input.allowanceDefs) ? input.allowanceDefs : []).forEach(function (d) { if (d && d.code) defs[d.code] = d; });

    /* 1. 支給と控除の行 */
    var gross = 0, taxable = 0, siBase = 0, laborBase = 0, dedLines = [], dedSi = 0;
    (Array.isArray(bonus.lines) ? bonus.lines : []).forEach(function (x) {
      if (!x || !x.code) return;
      var def = defs[x.code], amt = int(x.amount);
      if (!def && x.code !== 'bonus') { warn('def_missing', '手当・控除の定義が無い項目があります（' + x.code + '）・計算に入れていません'); return; }
      if (def && def.sec === 'deduct' && def.attrs && def.attrs.wage_out === true) {   /* 賃金から外す印の控除は支給のマイナス（月の給与と同じ・2026-12-05） */
        gross -= amt; taxable -= amt; siBase -= amt; laborBase -= amt;
        line('pay', 'd:' + def.code, def.name || def.code, -amt, '選択制の掛金（支給から外す）');
        return;
      }
      if (def && def.sec === 'deduct') {
        var asSi = !!(def.attrs && def.attrs.social_ins === true);
        if (asSi) dedSi += amt;
        dedLines.push({ code: 'd:' + def.code, name: def.name || def.code, amount: amt, basis: asSi ? '定額（社会保険料として扱う）' : '定額' });
        return;
      }
      var at = attrsOf(def || null), name = def ? (def.name || def.code) : '賞与';
      if (x.code === 'commute' || (def && /通勤/.test(String(def.name || '')))) warn('commute_in_bonus', '賞与に通勤手当があります（月の給与で払うものか確かめてください）');
      gross += amt;
      if (at.income_tax) taxable += amt;
      if (at.social_ins) siBase += amt;
      if (at.labor_ins) laborBase += amt;
      line('pay', def ? 'f' + def.code : 'bonus', name, amt, '');
    });

    /* 2. 標準賞与額（千円未満切捨て）と上限 */
    var raw = Math.max(0, Math.floor(siBase / 1000) * 1000);
    var fyPrior = input.fyPriorStd;
    if (fyPrior === undefined || fyPrior === null || fyPrior === '') { fyPrior = 0; warn('fy_prior_manual', 'この年度に他（freee など）で払った賞与の標準賞与額が入っていません（0として数えました）'); }
    var fySum = Math.max(0, int(input.fyStdSum)) + Math.max(0, int(fyPrior));
    var stdH = Math.min(raw, Math.max(0, BONUS_HEALTH_FY_CAP - fySum));
    var stdP = Math.min(raw, Math.max(0, BONUS_PENSION_MONTH_CAP - Math.max(0, int(input.monthStdSum))));
    out.std.raw = raw;

    /* 3〜5. 社保（支給日の月の率） */
    var ins = P.ins && typeof P.ins === 'object' ? P.ins : {};
    var birth = isDate(P.birth_date) ? P.birth_date : null;
    var hOn = !!(ins.health && ins.health.on), pOn = !!(ins.pension && ins.pension.on);
    var unset = ['health', 'pension'].concat(board ? [] : ['emp']).filter(function (k) { return !(ins[k] && typeof ins[k] === 'object' && typeof ins[k].on === 'boolean'); });
    if (unset.length) warn('ins_unset', '加入が決まっていない保険があります（' + unset.map(function (k) { return { health: '健康保険', pension: '厚生年金', emp: '雇用保険' }[k]; }).join('・') + '・加入していないとして数えました）');
    if ((hOn || pOn) && !birth) warn('birth_missing', '生年月日が空です（介護・年齢の判定ができません）');
    /* 年度の途中で資格を取った人は、前の会社で受けた賞与を年度の累計に数えられない（知らせだけ・仮置き） */
    var fyStart = (+ym.slice(5, 7) >= 4 ? ym.slice(0, 4) : String(+ym.slice(0, 4) - 1)) + '-04-01';
    var acqH = ins.health && isDate(ins.health.from) ? ins.health.from : (isDate(P.entry_date) ? P.entry_date : null);
    if (hOn && acqH && acqH > fyStart && acqH <= payDate) warn('fy_prior_unknown', '年度の途中で資格を取った方です（前の勤め先の賞与は年度の累計に入っていません）');
    /* 産休・育休の免除の記録（月の範囲）が支給月に掛かる時は、自動で免除せず知らせる（仮置き） */
    /* 免除の記録（月の範囲）が支給月に掛かる時（反証レビュー 2026-11-23・仮置き）:
       期間が2か月以上（from_ym＜to_ym、終わりが空なら始まりが支給月より前）なら「1か月を超える休み」として社保を本人・会社とも0（標準賞与額は届のため残す）。
       支給月の1か月だけの記録は、1か月を超えるか分からないので止める */
    var leaveEx = false, leaveOne = false;
    (Array.isArray(ins.exempt) ? ins.exempt : []).forEach(function (x) {
      if (!(x && isYm(x.from_ym) && x.from_ym <= ym && (!isYm(x.to_ym) || ym <= x.to_ym))) return;
      if (isYm(x.to_ym) ? x.from_ym < x.to_ym : x.from_ym < ym) leaveEx = true; else leaveOne = true;
    });
    if (leaveEx) warn('leave_exempt', '産休・育休の免除の期間に払う賞与です（社会保険料を0にしました・賞与支払届は出します）');
    else if (leaveOne) warn('leave_check', '産休・育休の免除の記録が支給月の1か月だけです（1か月を超える休みか確かめてから記録を直してください）');
    var covH = bonusCovered(ins.health, P, payDate), covP = bonusCovered(ins.pension, P, payDate);
    /* 年齢で資格を失う日（健保は75歳の誕生日・厚年は70歳に達する日＝誕生日の前日）。失う月に失う日より前に払った分は退職と同じく lost */
    function ageCov(lossDate) { if (!lossDate || ym < ymOf(lossDate)) return 'on'; return ym === ymOf(lossDate) && payDate < lossDate ? 'lost' : 'off'; }
    var hAgeC = ageCov(birth ? birthdayAt(birth, 75) : null), pAgeC = ageCov(birth ? reachDate(birth, 70) : null);
    var hTarget = hOn && hAgeC !== 'off' && (covH.on || covH.lost), pTarget = pOn && pAgeC !== 'off' && (covP.on || covP.lost);
    var hPay = hTarget && covH.on && hAgeC === 'on' && !leaveEx, pPay = pTarget && covP.on && pAgeC === 'on' && !leaveEx;
    out.std.health = hTarget ? stdH : 0;
    out.std.pension = pTarget ? stdP : 0;
    if ((hTarget && !(covH.on && hAgeC === 'on')) || (pTarget && !(covP.on && pAgeC === 'on'))) warn('lost_month', '資格を失う月に払う賞与です（保険料は0・賞与支払届は出します）');
    var rt = (hOn || pOn) ? R.health(S.prefecture, ym) : null;
    if ((hOn || pOn) && !rt) warn('rate_missing', ym + ' の社会保険料率が率表にありません');
    var si = out.ins, er = out.employer;
    if (rt && hPay && stdH > 0) {
      var careOn = birth && !ins.care_exempt && ym >= reachYm(birth, 40) && ym < reachYm(birth, 65);
      [['health', rt.health], ['care', careOn ? rt.care : 0], ['support', rt.support]].forEach(function (k) {
        if (!k[1]) return;
        var full = qMul(intQ(stdH), rateQ(k[1])), mine = round50(qDiv(full, Q(2)));
        si[k[0]] = mine; er[k[0]] = qNum(qSub(full, intQ(mine)));
      });
    }
    if (rt && pPay && stdP > 0) {
      var pfull = qMul(intQ(stdP), rateQ(rt.pension)), pm = round50(qDiv(pfull, Q(2)));
      si.pension = pm; er.pension = qNum(qSub(pfull, intQ(pm)));
      er.childcare = qNum(qMul(intQ(stdP), rateQ(rt.childcare_contrib)));
    }

    /* 7. 雇用保険（支給日の率） */
    var empOn = !!(!board && ins.emp && ins.emp.on && empCovered(ins.emp, P, { from: payDate, to: payDate }));
    /* 退職の後に払う賞与でも、賞与の算定期間に雇用保険の資格があった人にはかける（反証レビュー 2026-11-23・仮置き）。社保は0のまま */
    if (!empOn && !board && ins.emp && ins.emp.on) {
      var empLoss = isDate(ins.emp.to) ? ins.emp.to : (isDate(P.retire_date) ? addDays(P.retire_date, 1) : null);
      var bpm = Number(setIn.bonus_period_months) > 6 ? 12 : 6;
      if (empLoss && empLoss <= payDate && empCovered(ins.emp, P, { from: ymAdd(ym, -bpm) + '-01', to: payDate })) {
        empOn = true;
        warn('emp_after_retire', '退職の後に払う賞与です（算定期間に雇用保険の資格があったので雇用保険料をかけました）');
      }
    }
    if (empOn) {
      var re = R.employment(payDate, S.emp_ins_kind);
      if (!re) warn('emp_rate_missing', '支給日 ' + payDate + ' の雇用保険料率が率表にありません');
      else {
        var eb = Math.max(0, laborBase);
        si.emp = round50(qMul(intQ(eb), rateQ(re.worker)));
        er.emp = qNum(qMul(intQ(eb), rateQ(re.employer)));
      }
    }
    var social = si.health + si.care + si.support + si.pension + si.emp;

    /* 8. 源泉 */
    var T = Math.max(0, taxable - social - dedSi), tax = 0;
    var col = P.tax && P.tax.col, dep = P.tax ? Math.max(0, Math.floor(Number(P.tax.dependents) || 0)) : 0;
    if ((col === 'kou' || col === 'otsu') && !(P.tax && P.tax.dependents_checked === true)) warn('dependents_unchecked', '扶養の数が未確認です');
    if (col === 'otsu') {
      if (dep >= 1) warn('otsu_dependents', '乙欄では扶養の数を数えていません（従たる給与の申告書を出した方は代表者へ）');
      dep = 0;
    }
    var prev = input.prev && typeof input.prev === 'object' ? input.prev : {};
    /* 前月の給与の確かめは源泉の対象（甲・乙）の人だけ（区分 none の人を前月の給与で止めない・仮置き） */
    var taxed = col === 'kou' || col === 'otsu';
    var kind = prev.kind, pv = null;
    if (kind === 'none') pv = 0;
    else if (kind === 'db' || kind === 'ytd' || kind === 'manual') {
      /* P を 0 に丸めない（欠けた P で黙って「前月なし」に落とさない） */
      var pn = typeof prev.P === 'number' ? prev.P : (typeof prev.P === 'string' && prev.P !== '' ? Number(prev.P) : NaN);
      if (isFinite(pn)) pv = Math.floor(pn);
      else if (taxed) warn('prev_missing', '前月の給与（社会保険料等を引いた後）が入っていません');
    } else if (kind === 'unconfirmed') { if (taxed) warn('prev_unconfirmed', '前月の給与がまだ確定していません'); }
    else if (taxed) warn('prev_missing', '前月の給与（社会保険料等を引いた後）が入っていません');
    if ((kind === 'db' || kind === 'ytd') && pv !== null && prev.manualP != null && prev.manualP !== '' && isFinite(Number(prev.manualP)) && Math.floor(Number(prev.manualP)) !== pv) {
      warn('prev_mismatch', '前月の給与が手入力の値と違います（記録の値で数えました）');
    }
    if (Number(prev.period_months) > 1) warn('prev_period', '前月の給与の支給期が1か月ではありません（この計算の対象外です・代表者へ）');
    out.P = pv;
    if (col === 'kou' || col === 'otsu') {
      var year = Number(payDate.slice(0, 4));
      var hasRate = TT && TT.bonusRate(year, col, dep, 0) !== null;
      if (!hasRate) warn('tax_table_missing', '支給日の年の賞与の算出率の表がありません（所得税を0円にしています）');
      else if (pv !== null && T > 0) {
        var monthly = pv <= 0 || T > pv * 10;
        if (!monthly) {
          var rate = TT.bonusRate(year, col, dep, pv);
          out.rate = rate; out.taxMethod = 'rate';
          tax = yen(qMul(intQ(T), rateQ(rate / 100)), 'floor');
        } else {
          var MT = R.taxTable(payDate);
          var div = Number(setIn.bonus_period_months) > 6 ? 12 : 6;
          if (!MT) warn('tax_table_missing', '支給日の年の月額表がありません（所得税を0円にしています）');
          else {
            if (col === 'otsu') warn('otsu_monthly', '乙欄の方を月額表の方法で数えました（確かめてください）');
            var a = Math.floor(T / div);
            if (pv <= 0) { out.taxMethod = 'monthly_none'; tax = taxTable(MT, a, dep, col) * div; }
            else { out.taxMethod = 'monthly_10x'; tax = (taxTable(MT, a + pv, dep, col) - taxTable(MT, pv, dep, col)) * div; }
          }
        }
      }
    } else if (col !== 'none') warn('tax_col', '源泉の区分（甲・乙）が決まっていません');
    tax = Math.max(0, tax);

    /* 9. 控除の行 */
    var dsum = 0;
    function ded(code, name, amount, basis) { line('deduct', code, name, amount, basis); dsum += amount; }
    if (si.health) ded('health', '健康保険料', si.health, '標準賞与額 ' + stdH);
    if (si.care) ded('care', '介護保険料', si.care, '標準賞与額 ' + stdH);
    if (si.support) ded('support', '子ども・子育て支援金', si.support, '標準賞与額 ' + stdH);
    if (si.pension) ded('pension', '厚生年金保険料', si.pension, '標準賞与額 ' + stdP);
    if (empOn) ded('emp', '雇用保険料', si.emp, '賃金 ' + Math.max(0, laborBase));
    if (col === 'kou' || col === 'otsu') ded('income_tax', '所得税', tax, (col === 'otsu' ? '乙欄' : '甲欄') + ' 課税対象 ' + T + (out.rate !== null ? ' × ' + out.rate + '%' : ''));
    dedLines.forEach(function (x) { ded(x.code, x.name, x.amount, x.basis); });

    /* 10. 回数（過去12か月に4回以上は報酬の扱いの恐れ） */
    if (Math.max(0, int(input.count12)) + Math.max(0, int(input.count12Other)) + 1 >= 4) warn('four_times', '過去12か月に4回以上の賞与です（賞与ではなく報酬として扱う恐れがあります）');

    out.gross = gross; out.taxable = taxable; out.social = social; out.T = T; out.tax = tax;
    out.deduct = dsum; out.net = gross - dsum;
    if (out.net < 0) warn('net_negative', '差引支給額がマイナスです');
    if (badNum) warn('bad_number', '数でない値がありました（0として数えました）');
    return out;
  }

  var api = {
    VERSION: CALC_VER, payDate: payDate,
    CALC_VER: CALC_VER, DEFAULTS: DEFAULTS, computeItem: computeItem, fillSettings: fillSettings, attrsOf: attrsOf, ktCodeOf: ktCodeOf, KT_CODES: KT_CODES,
    reachDate: reachDate, reachYm: reachYm, birthdayAt: birthdayAt, insCovered: insCovered, ymAdd: ymAdd, addDays: addDays,
    empCovered: empCovered, otBaseAdd: otBaseAdd, taxTable: taxTable, taxComputer: taxComputer, taxComputerR8: taxComputerR8, COMPUTER_YEARS: Object.keys(COMPUTER).map(Number), round50: round50, weekdaysBetween: weekdaysBetween,
    _q: { Q: Q, rateQ: rateQ, roundQ: roundQ, yen: yen }
  };
  /* 賞与（2026-11-23 足した） */
  api.computeBonus = computeBonus; api.BONUS_VER = BONUS_VER; api.BONUS_BLOCK = BONUS_BLOCK;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PayrollCalc = api;
})(typeof window !== 'undefined' ? window : this);
