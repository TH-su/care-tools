/*
 * haken-calc.js — 派遣の枠（派遣で埋めている勤務の回数・時間）の数え方と、直接雇用で置き換える求人の条件の案・費用の差・求人の下書きの文の純関数（本人指示 2026-12-31）
 * ════════════════════════════════════════════════════════════════
 * 使う所: シフト分析の「派遣の枠」（haken-slot.js）・採用管理の「求人の下書き」（haken-job.js）
 * 受け取る物: 共通 DB（統合 0297 の haken_slots_get）の答え。氏名・職員の番号は初めから入っていない（日付・事業所・時刻だけ）
 * ★金額・時給・施設名をここに書かない（公開リポジトリ。値は管理者が画面で入れ、共通 DB に置く）。外部の AI へは送らない。画面・端末・通信に触れない
 *
 * 数え方（仮置き）:
 *   ・1回 = 1人の1日。同じ日に2つの行（訪問 7-16 と通所の応援 9-12 など）があっても1回で、時間は重なりを1度だけ数える
 *   ・時間 = 重なりをまとめた長さ − いちばん長い休憩。重なる所は応援（後の行）の事業所の時間にし、休憩はいちばん長い事業所から引く（シフト作成の数え方と同じ考え）
 *   ・時間帯: 夜勤 = 日をまたぐか21時以降に始まる／早番 = 7:30までに始まる／遅番 = 20時以降に終わる／日勤 = それ以外（シフト作成の rangeCat と同じ境）
 * 求人の条件の案（仮置き）:
 *   ・もとにする月の枠を、時間帯ごと・曜日ごとに数え、その曜日の「いちばん多い時刻」だけを1つの勤務にする
 *   ・同じ時間帯の多い順に、週4日・3日・2日の案を作る（週40時間まで）
 *   ・★人の配置を減らさない: 案の勤務の始まり〜終わりが、置き換える枠を全部おおう時だけ「埋まる枠」に数える。1人で埋まるのは1日1枠まで。
 *     おおえない枠は派遣のまま残す枠として数を出す。訪問の枠がある案は、初任者研修以上の資格を条件に必ず入れる
 *   ・看護師・准看護師・サービス提供責任者が入った枠と、資格の分からない枠は、介護職員で置き換えると人員配置の基準を割るおそれがあるので案に使わない（数だけ出す）。
 *     介護福祉士が入った枠は案に使うが、介護福祉士の割合（加算）が下がるおそれを数で知らせる
 *   ・新しい人の勤務は、枠の無い週のその曜日も勤務に数える（毎週の勤務として雇うため）。だから派遣の無い週が多いと差は小さくなる
 */
(function (root) {
  'use strict';
  var DOW = ['日', '月', '火', '水', '木', '金', '土'];
  var DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];
  var OFFICES = ['facility', 'visit', 'day'];
  var OFFICE_LABEL = { facility: '施設', visit: '訪問', day: '通所', '': '区分なし' };
  var BANDS = ['early', 'mid', 'late', 'night'];
  var BAND_LABEL = { early: '早番', mid: '日勤', late: '遅番', night: '夜勤' };
  var WEEK_MAX_MIN = 40 * 60;

  function isYm(s) { return typeof s === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(s); }
  function isInt(v, a, b) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= a && v <= b; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function addYm(ym, n) { var y = +ym.slice(0, 4), m = +ym.slice(5) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + pad(m + 1); }
  function daysIn(ym) { return new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5), 0)).getUTCDate(); }
  function dowOf(ymd) { return new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8))).getUTCDay(); }
  function isYmd(s) { return typeof s === 'string' && /^20\d\d-\d\d-\d\d$/.test(s) && isYm(s.slice(0, 7)) && +s.slice(8) >= 1 && +s.slice(8) <= daysIn(s.slice(0, 7)); }
  function hm(min) { var x = min >= 1440 ? min - 1440 : min; return (min >= 1440 ? '翌' : '') + Math.floor(x / 60) + ':' + pad(x % 60); }
  function h1(min) { return (Math.round(min / 6) / 10).toFixed(1); }
  function yen(v) { var s = String(Math.abs(Math.round(v))).replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (v < 0 && s !== '0' ? '−' : '') + s; }

  function bandOf(st, en) {
    if (en > 1440 || st >= 1260) return 'night';
    if (st <= 450) return 'early';
    return en >= 1200 ? 'late' : 'mid';
  }

  /* 1つの枠（1人の1日）を、始まり・終わり・時間・事業所ごとの分に直す。形が違えば null */
  function slotOf(s) {
    if (!s || !isYmd(s.d) || !Array.isArray(s.g) || !s.g.length) return null;
    var g = [], i, br = 0;
    for (i = 0; i < s.g.length; i++) {
      var x = s.g[i];
      if (!Array.isArray(x) || !isInt(x[1], 0, 2880) || !isInt(x[2], 1, 2880) || x[2] <= x[1] || !isInt(x[3], 0, 1440)) return null;
      g.push({ o: OFFICES.indexOf(x[0]) >= 0 ? x[0] : '', s: x[1], e: x[2] });
      br = Math.max(br, x[3]);
    }
    var pts = {}, min = {}, tot = 0, st = g[0].s, en = g[0].e;
    g.forEach(function (x) { pts[x.s] = 1; pts[x.e] = 1; st = Math.min(st, x.s); en = Math.max(en, x.e); });
    var p = Object.keys(pts).map(Number).sort(function (a, b) { return a - b; });
    for (i = 0; i + 1 < p.length; i++) {
      var own = null;
      for (var j = 0; j < g.length; j++) if (g[j].s <= p[i] && g[j].e >= p[i + 1]) own = g[j];   /* 後の行（応援）が勝つ */
      if (!own) continue;
      min[own.o] = (min[own.o] || 0) + p[i + 1] - p[i]; tot += p[i + 1] - p[i];
    }
    var big = Object.keys(min).sort(function (a, b) { return min[b] - min[a]; })[0];
    /* 勤怠の数え方（つながる勤務は拘束が6時間を超えたら60分引く）にそろえる。区分をまたぐ日は1行ごとの休憩が0分で届くため。
       つながらない所がある日は「中抜け」＝始まりから終わりまで続けて働いた事にしない */
    var gap = false, to = 0, from = 0, rows = 0, ck = function () { if (rows > 1 && en <= 1440 && to - from > 360) br = Math.max(br, 60); };
    g.slice().sort(function (a, b) { return a.s - b.s; }).forEach(function (x) {
      if (rows && x.s <= to) { rows++; to = Math.max(to, x.e); return; }
      if (rows) { gap = true; ck(); }
      from = x.s; to = x.e; rows = 1;
    });
    ck();
    br = Math.min(br, min[big]);
    min[big] -= br; tot -= br;
    return { d: s.d, ym: s.d.slice(0, 7), dow: dowOf(s.d), st: st, en: en, min: tot, br: br, gap: gap, q: s.q === 'n' || s.q === 'c' || s.q === 'o' ? s.q : 'u', off: min, main: big, band: bandOf(st, en) };
  }

  /* 共通 DB の答えの形を確かめて読む。違えば null（画面は「読めませんでした」を出す） */
  function read(d) {
    if (!d || d.ok !== true || !Array.isArray(d.months) || !Array.isArray(d.slots)) return null;
    var months = [], bad = 0, slots = [];
    for (var i = 0; i < d.months.length; i++) {
      var m = d.months[i];
      if (!m || !isYm(m.ym)) return null;
      months.push({ ym: m.ym, sched: m.sched === true, hold: isInt(m.hold, 0, 100000) ? m.hold : 0 });
    }
    d.slots.forEach(function (s) { var x = slotOf(s); if (x) slots.push(x); else bad++; });
    return { months: months, slots: slots, bad: bad, set: normSet(d.set), rev: isInt(d.rev, 0, 1e9) ? d.rev : 0 };
  }
  function money(v) { return isInt(v, 1, 20000) ? v : null; }
  function normSet(s) {
    s = s && typeof s === 'object' ? s : {};
    var b = typeof s.burden === 'number' && s.burden >= 0 && s.burden <= 50 ? Math.round(s.burden * 10) / 10 : null, w = {};
    OFFICES.forEach(function (o) {
      var x = (s.wages && s.wages[o]) || {};
      w[o] = { job: money(x.job), lo: money(x.lo), hi: money(x.hi) };
    });
    return { rate: money(s.rate), min: money(s.min), burden: b, wages: w };
  }

  function costOf(min, rate) { return rate == null ? null : Math.round(min / 60 * rate); }

  /* 月ごと: 回数・時間・費用の見込み・前の月との差（予定の記録の無い月は sched:false で、0回とは言わない） */
  function byMonth(data) {
    var prev = null;
    return data.months.map(function (m) {
      var x = { ym: m.ym, sched: m.sched, hold: m.hold, n: 0, min: 0 };
      data.slots.forEach(function (s) { if (s.ym === m.ym) { x.n++; x.min += s.min; } });
      x.cost = m.sched ? costOf(x.min, data.set.rate) : null;
      x.diff = prev && prev.sched && m.sched ? x.n - prev.n : null;
      prev = x;
      return x;
    });
  }
  function inMonths(slots, yms) { return slots.filter(function (s) { return yms.indexOf(s.ym) >= 0; }); }

  /* 事業所×曜日×時間帯。回数は時間のいちばん長い事業所に1回、時間は事業所ごとの分（応援の時間は応援先へ） */
  function byOffice(slots) {
    var m = {};
    function cell(o, b, w) { var k = o + '|' + b + '|' + w; return m[k] || (m[k] = { office: o, band: b, dow: w, n: 0, min: 0 }); }
    slots.forEach(function (s) {
      cell(s.main, s.band, s.dow).n++;
      Object.keys(s.off).forEach(function (o) { if (s.off[o] > 0) cell(o, s.band, s.dow).min += s.off[o]; });
    });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) {
      return OFFICES.indexOf(a.office) - OFFICES.indexOf(b.office) || BANDS.indexOf(a.band) - BANDS.indexOf(b.band) || DOW_ORDER.indexOf(a.dow) - DOW_ORDER.indexOf(b.dow);
    });
  }
  /* 多い順の曜日×時間帯（回数・同じなら時間・同じなら月曜から） */
  function ranking(slots) {
    var m = {};
    slots.forEach(function (s) {
      var k = s.dow + '|' + s.band, x = m[k] || (m[k] = { dow: s.dow, band: s.band, n: 0, min: 0, times: {} }), t = s.st + '-' + s.en;
      x.n++; x.min += s.min; x.times[t] = (x.times[t] || 0) + 1;
    });
    return Object.keys(m).map(function (k) {
      var x = m[k];
      x.time = Object.keys(x.times).sort(function (a, b) { return x.times[b] - x.times[a] || (+a.split('-')[0]) - (+b.split('-')[0]) || (+b.split('-')[1]) - (+a.split('-')[1]); })[0].split('-').map(Number);
      delete x.times;
      return x;
    }).sort(function (a, b) { return b.n - a.n || b.min - a.min || DOW_ORDER.indexOf(a.dow) - DOW_ORDER.indexOf(b.dow) || BANDS.indexOf(a.band) - BANDS.indexOf(b.band); });
  }

  function dowCount(yms, w) {
    var n = 0;
    yms.forEach(function (ym) { for (var d = 1; d <= daysIn(ym); d++) if (dowOf(ym + '-' + pad(d)) === w) n++; });
    return n;
  }

  /* 時給: 案が受け持つ事業所のうち、いちばん高い目安（1つでも入っていなければ、低い方で良く見せないよう出さず、足りない事業所を miss に入れる）。最低賃金より低い値は最低賃金まで上げる（割れる求人を出さないため） */
  function wageOf(set, offs) {
    var up = function (v) { return v == null ? null : Math.max(v, set.min || 0); };
    var miss = {}, pick = function (k) {
      var r = null;
      for (var i = 0; i < offs.length; i++) { var w = set.wages[offs[i]], v = up(w ? w[k] : null); if (v == null) { miss[k] = (miss[k] || []).concat(offs[i]); continue; } r = r == null ? v : Math.max(r, v); }
      if (r == null) delete miss[k];   /* どこにも入っていない目安は、足りないと言わない */
      return miss[k] ? null : r;
    };
    var raised = !!set.min && offs.some(function (o) { var w = set.wages[o]; return !!w && ['job', 'lo', 'hi'].some(function (k) { return w[k] != null && w[k] < set.min; }); });
    return { job: pick('job'), lo: pick('lo'), hi: pick('hi'), raised: raised, miss: miss };
  }

  var QUAL = {
    visit: '介護職員初任者研修以上（介護福祉士・実務者研修・旧ヘルパー2級など）。訪問の仕事を受け持つため必ず要ります',
    day: '資格は問いません（資格の無い方は、入職から1年以内に認知症介護基礎研修を受けます）'
  };

  /* 賃金の割増が付く分（深夜22〜5時と、1日8時間を超えた分）。25%増しで費用に入れる（休憩がどこに入るか分からないので深夜は引かずに多めに見る） */
  function extraMin(x) {
    var ov = function (a, b) { return Math.max(0, Math.min(x.en, b) - Math.max(x.st, a)); };
    return Math.min(x.min, ov(0, 300) + ov(1320, 1740)) + Math.max(0, x.min - 480);
  }

  function planOf(slots, all, yms, set, band, days) {
    var kaifuku = 0, cov = 0, covMin = 0, offs = {}, dmin = 0, pay = 0, week = 0, best = {};
    /* 1人で埋まるのは1日に1枠。2人いる日は、案と始まり・終わりが同じ枠を先に、無ければ長い枠を埋めた事にする */
    slots.forEach(function (s) {
      var d = null;
      days.forEach(function (x) { if (x.dow === s.dow) d = x; });
      if (!d || d.st > s.st || d.en < s.en) return;
      var sc = (d.st === s.st && d.en === s.en ? 10000 : 0) + s.min + (s.off.visit ? 0.5 : 0), b = best[s.d];
      if (!b || sc > b.sc) best[s.d] = { s: s, sc: sc };
    });
    Object.keys(best).forEach(function (k) {
      var s = best[k].s;
      cov++; covMin += s.min; if (s.q === 'c') kaifuku++;
      Object.keys(s.off).forEach(function (o) { if (s.off[o] > 0) offs[o] = 1; });
    });
    days.forEach(function (x) { week += x.min; var c = dowCount(yms, x.dow); dmin += x.min * c; pay += (x.min + extraMin(x) * 0.25) * c; });
    var o = OFFICES.filter(function (k) { return offs[k]; }), n = yms.length;
    var w = wageOf(set, o), bur = 1 + (set.burden || 0) / 100;
    var haken = set.rate == null ? null : covMin / 60 * set.rate / n;
    var one = function (v) { return v == null || set.burden == null ? null : pay / 60 * v * bur / n; };
    var diff = function (v) { var c = one(v); return haken == null || c == null ? null : { cost: Math.round(c), month: Math.round(haken - c), year: Math.round((haken - c) * 12) }; };
    var even = function (v) { var c = one(v); return c == null || !covMin ? null : Math.ceil(c / (covMin / 60 / n)); };
    return { band: band, days: days.slice().sort(function (a, b) { return DOW_ORDER.indexOf(a.dow) - DOW_ORDER.indexOf(b.dow); }), week: week, offices: o, needQual: !!offs.visit,
      qual: offs.visit ? QUAL.visit : QUAL.day, slots: cov / n, slotMin: covMin / n, workMin: dmin / n, extra: pay > dmin, rest: (all - cov) / n, kaifuku: kaifuku / n, wage: w,
      haken: haken == null ? null : Math.round(haken), lo: diff(w.lo), hi: diff(w.hi), job: diff(w.job), evenLo: even(w.lo), evenHi: even(w.hi), evenJob: even(w.job) };
  }

  /* 介護職員で置き換えてよい枠か（基準で決まった職の枠・資格の分からない枠は外す） */
  function canReplace(s) { return !s.gap && (s.q === 'c' || s.q === 'o'); }
  function skipped(data, yms) {
    var x = { n: 0, u: 0, gap: 0 };
    inMonths(data.slots, yms).forEach(function (s) { if (s.q === 'n') x.n++; else if (s.q === 'u') x.u++; else if (s.gap) x.gap++; });
    return x;
  }

  /* 同じ時刻の枠の中で、いちばん多い休憩の枠（同じ数なら休憩の短い方＝費用を安く見せない） */
  function usual(l) {
    var c = {};
    l.forEach(function (s) { c[s.br] = (c[s.br] || 0) + 1; });
    return l.slice().sort(function (a, b) { return c[b.br] - c[a.br] || a.br - b.br; })[0];
  }

  /* 求人の条件の案（2〜3つまで）。もとにする月に枠が無ければ空 */
  function plans(data, yms) {
    var ss = inMonths(data.slots, yms).filter(canReplace), out = [], seen = {};
    if (!ss.length || !yms.length) return out;
    var bands = {};
    ranking(ss).forEach(function (r) { (bands[r.band] = bands[r.band] || []).push(r); });
    var order = Object.keys(bands).map(function (b) { return { b: b, n: bands[b].reduce(function (a, r) { return a + r.n; }, 0) }; })
      .sort(function (a, b) { return b.n - a.n || BANDS.indexOf(a.b) - BANDS.indexOf(b.b); });
    function push(band, rows, k) {
      var days = [], week = 0;
      for (var i = 0; i < rows.length && days.length < k; i++) {
        var r = rows[i], st = r.time[0], en = r.time[1], hit = usual(ss.filter(function (s) { return s.dow === r.dow && s.st === st && s.en === en; }));
        if (week + hit.min > WEEK_MAX_MIN) continue;
        week += hit.min; days.push({ dow: r.dow, st: st, en: en, min: hit.min, br: hit.br });
      }
      if (days.length < 2) return;
      var key = days.map(function (d) { return d.dow + ':' + d.st + '-' + d.en; }).sort().join();
      if (seen[key]) return;
      seen[key] = 1;
      var p = planOf(ss, inMonths(data.slots, yms).length, yms, data.set, band, days);
      if (p.slots > 0 && p.offices.length) out.push(p);
    }
    /* その曜日の枠が、いちばん多い曜日の半分に届く分だけを「集中している所」とする（たまの1回のために毎週雇わない） */
    function dense(rows) { return rows.filter(function (r) { return r.n * 2 >= rows[0].n; }); }
    /* いちばん多い時間帯で週4・3・2日。日勤の分だけ短い曜日は日ごとの時刻で組むので、早番と日勤は同じ人が受け持てるものとして1つにまとめる */
    var dayRows = ranking(ss.filter(function (s) { return s.band === 'early' || s.band === 'mid'; })), byDow = {};
    dayRows = dayRows.filter(function (r) { if (byDow[r.dow]) return false; byDow[r.dow] = 1; return true; });
    order.forEach(function (o) {
      var rows = o.b === 'early' || o.b === 'mid' ? dayRows : bands[o.b];
      rows = dense(rows);
      [4, 3, 2].forEach(function (k) { if (out.length < 3) push(o.b === 'early' || o.b === 'mid' ? 'day' : o.b, rows, k); });
    });
    out = out.slice(0, 3);
    out.forEach(function (p, i) { p.id = 'ABC'.charAt(i); });
    return out;
  }
  var PLAN_BAND = { day: '早番・日勤', late: '遅番', night: '夜勤' };

  /* 「月・土・日 7:00〜16:00／金 9:00〜16:00」。同じ時刻の曜日をまとめる */
  function daysText(days) {
    var g = {}, k = [];
    days.forEach(function (d) { var t = hm(d.st) + '〜' + hm(d.en); if (!g[t]) { g[t] = []; k.push(t); } g[t].push(DOW[d.dow]); });
    return k.map(function (t) { return g[t].join('・') + ' ' + t; }).join('／');
  }

  /* 求人の下書きの文（決まった型だけ・出すのは人）。f: {title, place, wage:[下,上], note}。空の所は［　］で残し、埋まっていないと分かるようにする */
  function jobText(p, f, labels) {
    f = f || {}; labels = labels || {};
    var lab = function (o) { return labels[o] || OFFICE_LABEL[o]; };
    var w = f.wage || [], wt = isInt(w[0], 1, 20000) ? (isInt(w[1], 1, 20000) && w[1] > w[0] ? yen(w[0]) + '円〜' + yen(w[1]) + '円' : yen(w[0]) + '円') : '［　　］円';
    var brs = [], work = [];
    p.days.forEach(function (d) { var t = d.br ? d.br + '分' : 'なし'; if (brs.indexOf(t) < 0) brs.push(t); });
    if (p.offices.indexOf('visit') >= 0) work.push('・' + lab('visit') + '：ご利用者の居室での身体介護（食事・入浴・排せつなどの介助）と生活援助（掃除・洗濯など）');
    if (p.offices.indexOf('day') >= 0) work.push('・' + lab('day') + '：入浴・食事の介助、レクリエーションの手伝い、見守り');
    if (p.offices.indexOf('facility') >= 0) work.push('・' + lab('facility') + '：入居者の生活の見守り、食事の準備と片づけ、記録');
    return [
      '【募集職種】' + (f.title || '介護職員（パート）'),
      '【雇用形態】パート・アルバイト（当社の直接雇用）',
      '【勤務の曜日と時間】' + daysText(p.days),
      '　休憩：' + brs.join('・') + (brs.length > 1 ? '（勤務の長さによります）' : ''),
      '【週の日数】週' + p.days.length + '日（週' + h1(p.week).replace(/\.0$/, '') + '時間）',
      '【時給】' + wt,
      '【必要な資格】' + p.qual,
      '【仕事の内容】'
    ].concat(work, [
      '【勤務地】' + (f.place || '［　　　　］'),
      '【契約の期間】［期間の定めなし／あり（　か月・更新の有無と基準）］',
      '【試用期間】［あり（　か月）／なし］',
      '【仕事の内容・勤務地の変更の範囲】［　　　　］',
      '【加入する保険】［週の時間に合わせて：労災・雇用・健康・厚生年金］',
      '【受動喫煙の対策】［　　　　］'
    ], f.note ? ['【ひとこと】' + f.note] : []).join('\n');
  }
  /* 下書きのまま出すと困る所（空の［　］の数・最低賃金を割る時給） */
  function jobCheck(text, wage, min) {
    var out = [], n = (String(text).match(/［[^］]*］/g) || []).length;
    if (n) out.push('［　］の所が ' + n + ' か所残っています。出す前に埋めてください。');
    if (isInt(min, 1, 20000) && wage && isInt(wage[0], 1, 20000) && wage[0] < min) out.push('時給の下が、設定の最低賃金（' + yen(min) + '円）より低くなっています。');
    return out;
  }

  /* 案のもとにする期間の選択肢。月は新しい順（来月の予定まで）、まとめは今月までの3か月・6か月の平均 */
  function bases(data, todayYm) {
    var out = [], known = data.months.filter(function (m) { return m.sched; }).map(function (m) { return m.ym; });
    known.slice().reverse().forEach(function (ym) { out.push({ id: ym, yms: [ym], n: inMonths(data.slots, [ym]).length, label: (+ym.slice(0, 4)) + '年' + (+ym.slice(5)) + '月' + (ym > todayYm ? '（予定）' : '') }); });
    [3, 6].forEach(function (k) {
      var l = [];
      for (var i = 0; i < k; i++) { var ym = addYm(todayYm, -i); if (known.indexOf(ym) >= 0) l.push(ym); }
      if (l.length === k) out.push({ id: 'r' + k, yms: l, n: inMonths(data.slots, l).length, label: '今月までの' + k + 'か月の平均' });
    });
    return out;
  }
  /* 初めに選ぶ期間: 今月に枠があれば今月、無ければ枠のあるいちばん新しい月 */
  function baseDefault(list, todayYm) {
    var hit = list.filter(function (b) { return b.id === todayYm && b.n > 0; })[0] || list.filter(function (b) { return b.yms.length === 1 && b.n > 0; })[0] || list[0];
    return hit ? hit.id : '';
  }

  /* 札の文。形が違う・増えていない時は ''（出さない） */
  function badgeText(d) {
    if (!d || d.ok !== true || d.show !== true || !isYm(d.ym) || !isInt(d.count, 1, 100000) || !isInt(d.prev, 0, 100000) || d.count <= d.prev) return '';
    return '派遣の枠 ' + (+d.ym.slice(5)) + '月 ' + d.count + '回（前の月 ' + d.prev + '回）';
  }

  var api = { DOW: DOW, DOW_ORDER: DOW_ORDER, OFFICES: OFFICES, OFFICE_LABEL: OFFICE_LABEL, BANDS: BANDS, BAND_LABEL: BAND_LABEL, PLAN_BAND: PLAN_BAND, isYm: isYm, addYm: addYm, hm: hm, h1: h1, yen: yen,
    bandOf: bandOf, slotOf: slotOf, read: read, normSet: normSet, byMonth: byMonth, inMonths: inMonths, byOffice: byOffice, ranking: ranking, plans: plans, skipped: skipped, bases: bases, baseDefault: baseDefault, daysText: daysText, jobText: jobText, jobCheck: jobCheck, badgeText: badgeText };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.HakenCalc = api;
})(typeof window !== 'undefined' ? window : null);
