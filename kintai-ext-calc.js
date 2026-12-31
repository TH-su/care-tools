/* kintai-ext-calc.js — 勤怠の「予定と打刻（外の支援）」の純関数（本人指示 2026-12-31・care-backend 統合 0289）
 *   自分の勤怠（kintai-self-ext.js）と勤怠管理（kintai-ext.js）の両方が読む。DOM・通信・端末の控えに触れない。
 *   ・予定の時刻は 0〜1440 の分（日本時間）。盤面は5分きざみ
 *   ・「押して打刻できるか」は画面の案内のためだけに数える（決めるのはデータベース）
 *   試験は check/unit/kintai_ext_calc_test.js。文は仮置き
 */
(function (root) {
  'use strict';
  var STEP = 5, MIN_SHOW = 30;   /* 盤面のきざみ（分）・枠の見た目の最小の長さ（分） */
  var CATS = ['身体０１', '身体１', '身体２', '身体１生活１', '身体１生活２', '生活２', '生活３'];
  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  var DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

  function isMin(v, lo, hi) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= lo && v <= hi; }
  function hm(m) { return isMin(m, 0, 1440) ? Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2) : '—'; }
  function hm2(m) { return isMin(m, 0, 1440) ? ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2) : ''; }   /* 入力欄（time）の値 */
  function parseHm(s) {
    var x = /^([0-9]{1,2}):([0-9]{2})$/.exec(String(s == null ? '' : s).trim());
    if (!x) return null;
    var h = Number(x[1]), n = Number(x[2]);
    if (n > 59 || h > 24 || (h === 24 && n > 0)) return null;
    return h * 60 + n;
  }
  function range(s, e) { return hm(s) + '〜' + hm(e); }
  function dur(n) {
    if (!isMin(n, 0, 1440)) return '—';
    var h = Math.floor(n / 60), m = n % 60;
    return h && m ? h + '時間' + m + '分' : h ? h + '時間' : m + '分';
  }
  function snap(m) { return Math.round(m / STEP) * STEP; }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  /* 日付（YYYY-MM-DD）の足し算・曜日・表示。時差の影響を受けないよう UTC で数える */
  function okDate(d) { return typeof d === 'string' && DATE_RE.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d; }
  function addDays(d, n) { if (!okDate(d)) return null; return new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  function diffDays(a, b) { if (!okDate(a) || !okDate(b)) return null; return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 864e5); }
  function wd(d) { return okDate(d) ? new Date(d + 'T00:00:00Z').getUTCDay() : null; }
  function dayLabel(d) { if (!okDate(d)) return ''; return Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)) + '（' + WD[wd(d)] + '）'; }
  function days(from, n) { var a = [], i; for (i = 0; i < n; i++) a.push(addDays(from, i)); return okDate(from) ? a : []; }

  /* 受け口の答えの1行が、盤面に置ける形か（形の違う行は捨てる） */
  function okSlot(x) {
    return !!x && typeof x === 'object' && okDate(x.d) && isMin(x.s, 0, 1439) && isMin(x.e, 1, 1440) && x.e > x.s &&
      typeof x.res === 'string' && x.res !== '' && (x.st === 'plan' || x.st === 'done' || x.st === 'skip') &&
      (typeof x.id === 'string' || (x.id == null && typeof x.ev === 'string' && okDate(x.pd)));
  }
  function clean(list) { return Array.isArray(list) ? list.filter(okSlot) : []; }
  /* 予定を指す鍵（行の番号があれば番号・無ければ元の予定） */
  function keyOf(x) { return x.id ? 'i:' + x.id : 'p:' + x.res + '|' + x.ev + '|' + x.pd; }
  function refOf(x) { return x.id ? { id: x.id } : { res: x.res, ev: x.ev, pd: x.pd }; }

  /* 区分と支援内容の1行（例「生活３　調理・買い物」）。どちらも無ければ「（内容の記入なし）」 */
  function what(x) {
    var c = x && typeof x.cat === 'string' ? x.cat.trim() : '', d = x && typeof x.detail === 'string' ? x.detail.trim() : '';
    return c && d ? c + '　' + d : c || d || '（内容の記入なし）';
  }
  function stateText(x) { return x.st === 'done' ? '打刻済み' : x.st === 'skip' ? '中止' : x.mv ? '変更あり' : '予定'; }

  /* 押して打刻できるか（案内だけ）。today・nowMin は受け口が答えた日本時間 */
  function canDone(x, today, nowMin) {
    if (!okSlot(x)) return 'bad';
    if (x.st === 'done') return 'done';
    if (x.st === 'skip') return 'skipped';
    if (x.lk === true) return 'locked';
    if (!okDate(today)) return 'bad';
    if (x.d > today) return 'future';
    /* 予定の打刻は、その支援の当日だけ（本人指示 2026-12-31）。前の日の押し忘れは事務所へ */
    if (x.d < today) return 'pastday';
    if (isMin(nowMin, 0, 1440) && x.e > nowMin) return 'notyet';
    return null;
  }
  function ready(list, today, nowMin) {
    return clean(list).filter(function (x) { return canDone(x, today, nowMin) === null; })
      .sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : a.s - b.s; });
  }

  /* 今日の予定の一覧（始まりの順）。打刻できるかは canDone で1件ずつ決める */
  function todayList(list, today) {
    return clean(list).filter(function (x) { return x.d === today; })
      .sort(function (a, b) { return a.s - b.s || a.e - b.e || (keyOf(a) < keyOf(b) ? -1 : 1); });
  }
  /* 一覧の行の右に出す、押せない時の短い語（押せる時は null） */
  function waitText(x, today, nowMin) {
    var why = canDone(x, today, nowMin);
    return why === null ? null : why === 'done' ? '打刻済み' : why === 'skipped' ? '中止' : why === 'locked' ? '締め済み' : why === 'notyet' ? hm(x.e) + ' から' : '—';
  }

  /* 1日分の枠の置き方: 重なる枠は横に並べる。答えは [{slot, top, len, col, cols}]（top・len は分・len は見た目の最小の長さ以上） */
  function layout(list, date) {
    var items = clean(list).filter(function (x) { return x.d === date; })
      .sort(function (a, b) { return a.s - b.s || a.e - b.e || (keyOf(a) < keyOf(b) ? -1 : 1); })
      .map(function (x) { return { slot: x, top: x.s, len: Math.max(x.e - x.s, MIN_SHOW), col: 0, cols: 1 }; });
    var group = [], groupEnd = -1;
    function flush() {
      var n = group.reduce(function (m, it) { return Math.max(m, it.col + 1); }, 1);
      group.forEach(function (it) { it.cols = n; }); group = [];
    }
    items.forEach(function (it) {
      if (group.length && it.top >= groupEnd) flush();
      var used = {}, c = 0;
      group.forEach(function (g) { if (g.top + g.len > it.top) used[g.col] = true; });
      while (used[c]) c++;
      it.col = c; group.push(it); groupEnd = Math.max(groupEnd, it.top + it.len);
    });
    if (group.length) flush();
    return items;
  }
  /* 盤面に出す時間の幅（時）。既定は 7〜20時で、予定がはみ出す分だけ広げる */
  function hours(list, dates) {
    var lo = 7, hi = 20;
    clean(list).forEach(function (x) {
      if (dates.indexOf(x.d) < 0) return;
      lo = Math.min(lo, Math.floor(x.s / 60)); hi = Math.max(hi, Math.ceil(Math.max(x.e, x.s + MIN_SHOW) / 60));
    });
    return { from: clamp(lo, 0, 23), to: clamp(hi, 1, 24) };
  }
  /* 枠を動かした時の新しい時刻（長さは保つ・5分きざみ・0:00〜24:00 に収める） */
  function moved(x, startMin) {
    var len = x.e - x.s, s = clamp(snap(startMin), 0, 1440 - len);
    return { s: s, e: s + len };
  }
  function resized(x, endMin) { return { s: x.s, e: clamp(snap(endMin), x.s + STEP, 1440) }; }

  /* 変える・足す前の確かめ（画面の案内。決めるのはデータベース）。today は受け口が答えた今日 */
  function checkEdit(date, s, e, today) {
    if (!okDate(date)) return 'baddate';
    if (!isMin(s, 0, 1439) || !isMin(e, 1, 1440) || e <= s) return 'badvalue';
    if (okDate(today)) { var n = diffDays(date, today); if (n > 62 || n < -31) return 'baddate'; }
    return null;
  }
  function overlaps(list, date, s, e, skipKey) {
    return clean(list).some(function (x) { return x.d === date && x.st !== 'skip' && keyOf(x) !== skipKey && x.s < e && s < x.e; });
  }

  /* 元の予定からの変わり方（「元の予定: 4/5（月）10:00〜11:00　生活３」）。変わっていなければ空 */
  function planText(x) {
    if (!x || !x.mv || !x.ev || !okDate(x.pd) || !isMin(x.ps, 0, 1439) || !isMin(x.pe, 1, 1440)) return '';
    return '元の予定: ' + dayLabel(x.pd) + ' ' + range(x.ps, x.pe) + '　' + what({ cat: x.pcat, detail: x.pdt });
  }

  var ERR = {
    noperm: 'この画面は、今は使えません。事務所に確かめてください。',
    notfound: 'この予定は見つかりませんでした。予定が変わったかもしれません。読み直します。',
    future: '先の日の予定は、まだ打刻できません。その日の支援が終わってから押してください。',
    notyet: 'この支援の終わりの時刻を過ぎてから押せます。早く終わった時は、先に「日時・内容を変える」で時間を直してください。',
    old: '31日より前の予定は、ここからは打刻できません。事務所に伝えてください。',
    pastday: '予定の打刻は、その支援の当日だけです。前の日の予定は、ここからは打刻できません。押し忘れた時は、事務所に伝えてください。',
    locked: 'この月分は締め済みのため、変えられません。事務所に伝えてください。',
    overlap: 'ほかの打刻済みの支援と時間が重なっています。時間を直してから、もう一度押してください。',
    done: 'この予定は打刻済みです。時間を直す時は「打刻の時間を直す」を使ってください。',
    notdone: 'この予定は、まだ打刻していません。',
    skipped: 'この予定は中止にしてあります。行う時は「元の予定へ戻す」を押してから打刻してください。',
    conflict: 'ほかの画面で先に変えられていました。読み直した内容を確かめてください。',
    baddate: '日付を確かめてください（31日前から62日先までの日を選べます）。',
    badvalue: '時刻と内容を確かめてください（終わりは始まりより後・区分は20文字まで・内容と理由は200文字まで）。',
    toomany: '1日に入れられる予定は30件までです。',
    clientid: '送り直しの印が使えませんでした。もう一度押してください。',
    net: '記録できたか確かめられませんでした。電波の良い所で、もう一度同じボタンを押してください（二重にはなりません）。',
    server: '記録できたか確かめられませんでした。電波の良い所で、もう一度同じボタンを押してください（二重にはなりません）。'
  };
  function errText(code) { return Object.prototype.hasOwnProperty.call(ERR, code) ? ERR[code] : 'うまくいきませんでした。画面を閉じて開き直してから、もう一度お試しください。'; }
  function doneText(x, dup) { return (dup ? 'もう記録されています（' : '') + dayLabel(x.d) + ' 出勤 ' + hm(x.s) + '・退勤 ' + hm(x.e) + (dup ? '）。' : ' で記録しました。'); }

  /* 事務所の「予定の変更」の1行の言い方（kintai-ext.js） */
  function changeText(r) {
    if (!r) return '';
    var now = dayLabel(r.d) + ' ' + range(r.s, r.e) + '　' + what(r);
    if (r.st === 'skip') return '中止: ' + (r.ev && okDate(r.pd) ? dayLabel(r.pd) + ' ' + range(r.ps, r.pe) + '　' + what({ cat: r.pcat, detail: r.pdt }) : now);
    if (!r.ev) return '予定に無い支援を足した: ' + now;
    return '変更: ' + dayLabel(r.pd) + ' ' + range(r.ps, r.pe) + '　' + what({ cat: r.pcat, detail: r.pdt }) + ' → ' + now;
  }

  var api = { STEP: STEP, MIN_SHOW: MIN_SHOW, CATS: CATS, hm: hm, hm2: hm2, parseHm: parseHm, range: range, dur: dur, snap: snap,
    okDate: okDate, addDays: addDays, diffDays: diffDays, wd: wd, dayLabel: dayLabel, days: days, okSlot: okSlot, clean: clean,
    keyOf: keyOf, refOf: refOf, what: what, stateText: stateText, canDone: canDone, ready: ready, todayList: todayList, waitText: waitText, layout: layout, hours: hours,
    moved: moved, resized: resized, checkEdit: checkEdit, overlaps: overlaps, planText: planText, errText: errText, doneText: doneText,
    changeText: changeText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KintaiExtCalc = api;
})(typeof window !== 'undefined' ? window : this);
