/* tp-pack-calc.js — 個別機能訓練計画書（training-plan.html）の「書類一式」の純関数（2026-12-30 新設・本人指示）
 *
 * 利用者と期間を選んで、個別機能訓練加算の書類（計画書・3か月ごとの評価・説明と同意の日・居宅訪問の記録・
 * 訓練の実施の記録の月ごとの回数）を、運営指導で出す順にまとめて刷る。その並びと、1枚目の目次に出す「あり／無し」を決める。
 * 画面（training-plan.html）と試験（check/unit/tp_pack_calc_test.js）が同じこのファイルを使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も document も読まない）。外部の AI へは送らない。
 *
 * 約束:
 *   1. 欠けている書類は必ず「無し」と出す（空欄・省略にしない）。期限どおりなら有るはずの期（計画書が無い期）も1行にして「無し」。
 *   2. 読めなかった記録を「無し」「0回」と取り違えない（訓練の実施の記録は「読めませんでした」）。
 *   3. 判定は保存されている値で見る（印刷の写しだけに入る説明日の補いは見ない・加算の表と同じ）。
 *   4. 氏名はこのファイルでは扱わない（紙と画面に出すのは画面の側）。
 */
(function (root) {
  'use strict';

  var RANGES = [
    { k: 'y1', label: '直近1年', months: 12 },
    { k: 'm6', label: '直近6か月', months: 6 },
    { k: 'y2', label: '直近2年', months: 24 }
  ];
  var CHUNK_DAYS = 180;    /* 訓練の記録を読む口（tp_eval_src）は1回200日までなので、180日ずつに分けて読む */
  var EVAL_KEYS = ['shortAchievement', 'longAchievement', 'changes', 'issues'];
  var NONE = '無し', HAS = 'あり', UNREAD = '読めませんでした';
  var YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  function str(v) { return v == null ? '' : String(v); }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function isObj(v) { return !!v && typeof v === 'object' && !isArr(v); }
  function trim(v) { return str(v).replace(/^[\s　]+|[\s　]+$/g, ''); }
  function p2(x) { return (x < 10 ? '0' : '') + x; }
  function dayOf(ymd) {
    var m = YMD_RE.exec(str(ymd));
    if (!m) return null;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    var d = new Date(t);
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
    return Math.round(t / 86400000);
  }
  function isYmd(v) { return dayOf(v) !== null; }
  function ymdOfDay(n) {
    var d = new Date(n * 86400000);
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
  }
  function ymdText(ymd) { var m = YMD_RE.exec(str(ymd)); return m ? m[1] + '/' + (+m[2]) + '/' + (+m[3]) : ''; }
  function ymText(ym) { var m = /^(\d{4})-(\d{2})$/.exec(str(ym)); return m ? m[1] + '年' + (+m[2]) + '月' : ''; }
  function monthLast(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }   /* m は 1〜12 */

  /* 期間（今日まで）。直近1年＝1年前の月の初めの日から今日まで（月ごとの回数の表の端の月が1日だけになって「無し」と出ないよう、月の初めに寄せる）。
     知らない鍵・今日が日付でない時は null */
  function rangeOf(k, today) {
    var def = null;
    for (var i = 0; i < RANGES.length; i++) if (RANGES[i].k === k) def = RANGES[i];
    var m = YMD_RE.exec(str(today));
    if (!def || !m || !isYmd(today)) return null;
    var total = (+m[1]) * 12 + (+m[2] - 1) - def.months;
    var y = Math.floor(total / 12), mo = total % 12 + 1;
    var from = y + '-' + p2(mo) + '-01';
    return { k: def.k, label: def.label, from: from, to: str(today) };
  }

  /* 訓練の記録を読む時の区切り（古い順・すき間も重なりも無い） */
  function chunksOf(range) {
    var out = [];
    if (!range) return out;
    var f = dayOf(range.from), t = dayOf(range.to);
    if (f === null || t === null || t < f) return out;
    for (var a = f; a <= t; a += CHUNK_DAYS) out.push({ from: ymdOfDay(a), to: ymdOfDay(Math.min(t, a + CHUNK_DAYS - 1)) });
    return out;
  }

  /* 3か月ごとの評価が入っているか（達成度2つ・実施による変化・課題のどれかに字がある） */
  function hasEval(plan) {
    if (!isObj(plan)) return false;
    for (var i = 0; i < EVAL_KEYS.length; i++) if (trim(plan[EVAL_KEYS[i]])) return true;
    return false;
  }

  /* 期間に掛かる期の並び（古い順）。
       plans    … その方の計画（保存されている形）
       timeline … 期の年表（TP.expectedPeriods の答え＝{kind:'plan',date,planId} と {kind:'missing',date} の古い順）
       range    … {from,to}
       today    … 今日
       dueOf    … 作成日から次回の期限を返す関数（設定の期限の数え方）
       stopEnd  … 計画の作成を止めた方の、最後に受け持つ日（TP.stopLimitYmd の答え・止めていなければ ''）
     1つの期が受け持つ日は、その作成日（未作成の期は予定日）から次の期の前の日まで。最後の期は終わりを決めない（止めた方は止める前の日まで）。
     返す: { rows:[…], undated:n（作成日の入っていない計画の数・並べられないので入れない） } */
  function entriesOf(plans, timeline, range, today, dueOf, stopEnd) {
    var out = { rows: [], undated: 0 };
    var ps = isArr(plans) ? plans : [], tl = isArr(timeline) ? timeline : [];
    var i;
    for (i = 0; i < ps.length; i++) if (!isObj(ps[i]) || !isYmd(ps[i].planDate)) out.undated++;
    if (!range || !isYmd(range.from) || !isYmd(range.to)) return out;
    var used = {};
    function planOf(item) {
      var k, id = str(item.planId);
      if (id) for (k = 0; k < ps.length; k++) if (!used[k] && isObj(ps[k]) && str(ps[k].planId) === id && str(ps[k].planDate) === str(item.date)) { used[k] = 1; return ps[k]; }
      for (k = 0; k < ps.length; k++) if (!used[k] && isObj(ps[k]) && str(ps[k].planDate) === str(item.date)) { used[k] = 1; return ps[k]; }
      return null;
    }
    var items = [];
    for (i = 0; i < tl.length; i++) if (isObj(tl[i]) && isYmd(tl[i].date) && (tl[i].kind === 'plan' || tl[i].kind === 'missing')) items.push(tl[i]);
    for (i = 0; i < items.length; i++) {
      var it = items[i], start = str(it.date);
      var plan = it.kind === 'plan' ? planOf(it) : null;
      /* 同じ作成日の期が続く時も、どれも落とさない（受け持つ日はその日1日とみなす） */
      var end = '';
      if (i + 1 < items.length) { var nx = dayOf(items[i + 1].date) - 1; end = ymdOfDay(Math.max(nx, dayOf(start))); }
      else if (isYmd(stopEnd)) end = str(stopEnd) < start ? start : str(stopEnd);
      if (start > range.to) continue;
      if (end && end < range.from) continue;
      if (it.kind === 'plan' && !plan) continue;   /* 年表にあって計画が見つからない行は作らない（作っていない物を「あり」にしない） */
      var row = { kind: it.kind, date: start, end: end, plan: plan };
      if (it.kind === 'missing') {
        row.docs = { plan: false, eval: false, evalWait: false, explained: '', explainer: '', signed: '', signedBy: '', signedNoDate: false, visit: '' };
      } else {
        var due = (typeof dueOf === 'function') ? str(dueOf(start)) : '';
        var ev = hasEval(plan);
        var sig = isObj(plan.signature) ? plan.signature : {}, ex = isObj(plan.explained) ? plan.explained : {};
        var sOn = isYmd(sig.receivedOn) ? str(sig.receivedOn) : '';
        row.docs = {
          plan: true,
          eval: ev,
          /* 次回の期限がまだ来ていない＝評価の時期の前（「無し」と出した上で、そう添える。先の日付の計画が後ろにあっても同じ） */
          evalWait: !ev && isYmd(due) && isYmd(today) && due > str(today),
          explained: isYmd(ex.date) ? str(ex.date) : '',
          explainer: trim(ex.explainer),
          signed: sOn,
          signedBy: trim(sig.by),
          signedNoDate: !sOn && str(plan.status) === 'signed',
          visit: isYmd(plan.visitDate) ? str(plan.visitDate) : ''
        };
      }
      out.rows.push(row);
    }
    return out;
  }

  /* 目次と一覧の1行の字（fmt は日付を紙の書き方にする関数・無ければ 2026/3/1 の形） */
  function cellsOf(row, fmt) {
    var f = (typeof fmt === 'function') ? function (x) { return str(fmt(x)) || ymdText(x); } : ymdText;
    var d = row.docs;
    return {
      period: row.kind === 'missing' ? ('計画書が無い期（予定日 ' + f(row.date) + '）') : (f(row.date) + ' 作成'),
      plan: d.plan ? HAS : NONE,
      eval: d.eval ? HAS : (d.evalWait ? NONE + '（評価の時期の前）' : NONE),
      explained: d.explained ? f(d.explained) : NONE,
      explainer: d.explainer || (d.plan ? NONE : ''),
      signed: d.signed ? f(d.signed) : (d.signedNoDate ? '受領済（日付の記録は' + NONE + '）' : NONE),
      signedBy: d.signedBy,
      visit: d.visit ? f(d.visit) : NONE
    };
  }

  /* 訓練の実施の記録の月ごとの回数。
       range  … {from,to}
       chunks … 読んだ区切りごとの答え [{from,to,ok,sessions:[{d,res}]}]（ok が false＝読めなかった）
     月が期間に全部入っていない時は part に入っている日の範囲を持つ。
     state: 'has' 実施か中止の記録がある／'none' 記録が1件も無い／'unread' その月に掛かる区切りを読めなかった／
            'pre' 最初の計画書より前の月で記録も無い／'post' 計画の作成を止めた後の月で記録も無い（どちらも欠けに数えない）
       opt … { first: いちばん古い計画の作成日, stopEnd: 止めた方の最後に受け持つ日 }（無ければ見ない） */
  function monthTable(range, chunks, opt) {
    var o2 = isObj(opt) ? opt : {};
    var first0 = isYmd(o2.first) ? str(o2.first) : '', stop0 = isYmd(o2.stopEnd) ? str(o2.stopEnd) : '';
    var out = [];
    if (!range || !isYmd(range.from) || !isYmd(range.to) || range.to < range.from) return out;
    var cs = isArr(chunks) ? chunks : [];
    var y = +range.from.slice(0, 4), m = +range.from.slice(5, 7);
    var ey = +range.to.slice(0, 4), em = +range.to.slice(5, 7);
    var guard = 0;
    while ((y < ey || (y === ey && m <= em)) && guard++ < 60) {
      var ym = y + '-' + p2(m), first = ym + '-01', last = ym + '-' + p2(monthLast(y, m));
      var lo = first < range.from ? range.from : first, hi = last > range.to ? range.to : last;
      var row = { ym: ym, from: lo, to: hi, part: (lo !== first || hi !== last), done: 0, partial: 0, cancelled: 0, n: 0, state: 'none' };
      var covered = dayOf(lo), bad = false, seen = {};
      /* 区切りを古い順に当て、その月の日が全部読めた区切りで覆われているかを確かめる */
      var sorted = cs.filter(function (c) { return isObj(c) && isYmd(c.from) && isYmd(c.to); }).slice().sort(function (a, b) { return a.from < b.from ? -1 : (a.from > b.from ? 1 : 0); });
      for (var i = 0; i < sorted.length; i++) {
        var c = sorted[i];
        if (c.to < lo || c.from > hi) continue;
        if (c.ok !== true || !isArr(c.sessions)) { bad = true; continue; }
        if (dayOf(c.from) <= covered) covered = Math.max(covered, dayOf(c.to) + 1);
        for (var j = 0; j < c.sessions.length; j++) {
          var s = c.sessions[j];
          if (!isObj(s) || !isYmd(s.d) || s.d < lo || s.d > hi || s.d < c.from || s.d > c.to || seen[s.d]) continue;
          if (s.res === 'done') row.done++;
          else if (s.res === 'partial') row.partial++;
          else if (s.res === 'cancelled') row.cancelled++;
          else continue;
          seen[s.d] = 1;
        }
      }
      if (bad || covered <= dayOf(hi)) { row.state = 'unread'; row.done = row.partial = row.cancelled = 0; }
      else { row.n = row.done + row.partial; row.state = (row.n + row.cancelled) > 0 ? 'has' : 'none'; }
      if (row.state === 'none' && first0 && hi < first0) row.state = 'pre';
      else if (row.state === 'none' && stop0 && lo > stop0) row.state = 'post';
      out.push(row);
      m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  }
  /* 月の見出し。head に紙の書き方の月（和暦など）を渡すとそれを使う */
  function monthLabel(row, head) {
    return (str(head) || ymText(row.ym)) + (row.part ? '（' + (+row.from.slice(5, 7)) + '/' + (+row.from.slice(8, 10)) + '〜' + (+row.to.slice(5, 7)) + '/' + (+row.to.slice(8, 10)) + '）' : '');
  }
  /* 月の行の字: 回数（実施＝完了＋一部）。記録の無い月は「無し」、読めなかった月は「読めませんでした」 */
  function monthText(row) {
    if (row.state === 'unread') return UNREAD;
    if (row.state === 'none') return NONE;
    if (row.state === 'pre') return '—（最初の計画書の前）';
    if (row.state === 'post') return '—（計画の作成を止めた後）';
    return row.n + '回' + (row.cancelled ? '（ほかに中止 ' + row.cancelled + '回）' : '');
  }

  /* 綴じる順（運営指導で出す順）: 目次 → 期の古い順に 計画書・その期の評価 → 説明と同意の日・居宅訪問の記録 → 訓練の実施の記録の月ごとの回数。
     紙にするのは有る書類だけ（無い書類は目次と一覧に「無し」と出る）。返す: [{t:'toc'}|{t:'plan',i}|{t:'eval',i}|{t:'dates'}|{t:'months'}] */
  function orderOf(rows) {
    var out = [{ t: 'toc' }];
    var rs = isArr(rows) ? rows : [];
    for (var i = 0; i < rs.length; i++) {
      if (rs[i].docs.plan) out.push({ t: 'plan', i: i });
      if (rs[i].docs.eval) out.push({ t: 'eval', i: i });
    }
    out.push({ t: 'dates' });
    out.push({ t: 'months' });
    return out;
  }

  /* 欠けている書類の数（画面の知らせと目次の下の1行に使う）。評価の時期の前の「無し」は wait に分けて数える */
  function lackOf(rows, months) {
    var o = { plan: 0, eval: 0, wait: 0, explained: 0, signed: 0, visit: 0, month: 0, unread: 0, periods: 0, total: 0 };
    var rs = isArr(rows) ? rows : [], ms = isArr(months) ? months : [];
    o.periods = rs.length;
    for (var i = 0; i < rs.length; i++) {
      var d = rs[i].docs;
      if (!d.plan) o.plan++;
      if (!d.eval) { if (d.evalWait) o.wait++; else o.eval++; }
      if (!d.explained) o.explained++;
      if (!d.signed && !d.signedNoDate) o.signed++;
      if (!d.visit) o.visit++;
    }
    /* 今月など、まだ終わっていない月（part）の「無し」は欠けに数えない（表には「無し」と出る） */
    for (var j = 0; j < ms.length; j++) { if (ms[j].state === 'none') { if (!ms[j].part) o.month++; } else if (ms[j].state === 'unread') o.unread++; }
    o.total = o.plan + o.eval + o.explained + o.signed + o.visit + o.month;
    return o;
  }
  /* 目次の下と画面に出す1行 */
  function lackText(l, undated) {
    var a = [];
    if (!l.periods) a.push('この期間に掛かる計画書は' + NONE);
    if (l.plan) a.push('計画書 ' + l.plan + '期');
    if (l.eval) a.push('3か月ごとの評価 ' + l.eval + '期');
    if (l.explained) a.push('説明の日 ' + l.explained + '期');
    if (l.signed) a.push('同意（家族の署名） ' + l.signed + '期');
    if (l.visit) a.push('居宅訪問の記録 ' + l.visit + '期');
    if (l.month) a.push('訓練の実施の記録 ' + l.month + 'か月');
    var t = a.length ? '「' + NONE + '」の書類：' + a.join('・') : '「' + NONE + '」の書類はありません';
    if (l.wait) t += '。評価の時期の前の期 ' + l.wait + '期';
    if (l.unread) t += '。訓練の実施の記録を読めなかった月 ' + l.unread + 'か月（' + NONE + 'とは数えていません）';
    if (undated) t += '。作成日の入っていない計画 ' + undated + '件は入れていません';
    return t;
  }

  var api = {
    RANGES: RANGES, CHUNK_DAYS: CHUNK_DAYS, NONE: NONE, HAS: HAS, UNREAD: UNREAD,
    rangeOf: rangeOf, chunksOf: chunksOf, hasEval: hasEval, entriesOf: entriesOf, cellsOf: cellsOf,
    monthTable: monthTable, monthLabel: monthLabel, monthText: monthText, orderOf: orderOf, lackOf: lackOf, lackText: lackText,
    ymdText: ymdText, isYmd: isYmd
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TPPack = api;
})(typeof window !== 'undefined' ? window : this);
