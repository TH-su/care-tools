/* tp-eval-calc.js — 個別機能訓練計画書（training-plan.html）の「評価の下書き」の純関数（2026-12-17 新設・本人指示）
 *
 * 3か月ごとの評価の日が近い方について、その期間のデイの機能訓練の実施の記録（回数・内容の決まった語）と本人の様子
 * （連絡帳の「機能訓練のようす」）を計画の目標と並べ、見立て（近づいた・変わらない・遠のいた）の欄を空けた評価の下書きを作る。
 * 画面（training-plan.html）と試験（check/unit/tp_eval_calc_test.js）が同じこのファイルを使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も document も読まない）。外部の AI へは送らない（文は決まった規則で組む）。
 *
 * 約束:
 *   1. 見立ては空けて出す。記録から自動で決めない（担当が選ぶ）。
 *   2. 「内容の決まった語」はケアログの機能訓練の画面の選ぶ語（TERMS）と、結果（完了・一部・中止）・中止の理由の語だけを数える。
 *      TERMS はケアログ（care-log の src/lib/daycareTraining.ts の TRAINING_PROGRAM_CHIPS）の意図した写し。向こうを変えたらここもそろえる。
 *      決まった語を含まない内容は「そのほか」として回数だけ数え、文は写さない。
 *   3. 本人の様子（自由な文）は画面に並べるだけで、Ⅲの下書きの文へは写さない（担当が読んで書く）。
 *   4. 下書きに使った記録の期間と件数は必ず出す（footOf）。記録を読めなかった時は「読めませんでした」と出し、0件と取り違えない。
 *   5. 確定してⅢ（実施による変化）へ入れる文は 200 字まで（報告書の欄の目安・印刷で切れないように）。
 */
(function (root) {
  'use strict';

  var TERMS = ['立ち上がり', '歩行', '筋力', 'バランス', '関節の運動', '手指の運動'];
  var RES_LABEL = { done: '完了', partial: '一部', cancelled: '中止' };
  var WHY_LABEL = { condition: '体調不良', refused: '本人の希望', time: '時間が取れなかった', other: 'その他' };
  var LOOKS = ['近づいた', '変わらない', '遠のいた'];
  var GOALS = [
    { k: 'shortGoalFunction', label: '短期目標（機能）', g: 'short', p: '機能' },
    { k: 'shortGoalActivity', label: '短期目標（活動）', g: 'short', p: '活動' },
    { k: 'shortGoalParticipation', label: '短期目標（参加）', g: 'short', p: '参加' },
    { k: 'longGoalFunction', label: '長期目標（機能）', g: 'long', p: '機能' },
    { k: 'longGoalActivity', label: '長期目標（活動）', g: 'long', p: '活動' },
    { k: 'longGoalParticipation', label: '長期目標（参加）', g: 'long', p: '参加' }
  ];
  var TEXT_MAX = 200;      /* Ⅲ 実施による変化（報告書の欄の目安） */
  var SPAN_MAX = 200;      /* 共通 DB の読む口 tp_eval_src が受ける日数の上限 */
  var NEAR_DAYS = 14;      /* 評価の日の何日前から「近い」とするか（担当の札の14日前と同じ） */
  var YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  function str(v) { return v == null ? '' : String(v); }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function isObj(v) { return !!v && typeof v === 'object' && !isArr(v); }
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
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  }
  function md(ymd) { var m = YMD_RE.exec(str(ymd)); return m ? (+m[2]) + '/' + (+m[3]) : ''; }
  function ymdText(ymd) { var m = YMD_RE.exec(str(ymd)); return m ? m[1] + '/' + (+m[2]) + '/' + (+m[3]) : ''; }

  /* 評価の日が近いか（今日から NEAR_DAYS 日以内か、過ぎている）。evalBy は TPKasan.duesOf の評価の日 */
  function nearOf(evalBy, today) {
    var a = dayOf(evalBy), t = dayOf(today);
    if (a === null || t === null) return null;
    var n = a - t;
    return { days: n, near: n <= NEAR_DAYS, over: n < 0 };
  }

  /* 下書きに使う評価の日（2026-12-17 反証レビュー）: 一覧の情報の kp の最新の期が、開いている期（planDate）と同じ作成日の時だけ、
     その期の次回の期限（kp の2つ目・手で上書きした次回期限 nextDue が早い時はそちら）を返す。
     TPKasan.duesOf は居宅訪問日が無い期の評価の日を作成日にする（加算の×の印）が、それでは下書きの期間が1日になるので使わない。
     作成日と違う期（新しい期を足したばかりで一覧がまだ前の期）・期限が作成日より後でない時は ''。planDate を渡さない時は作成日を比べない */
  function evalDateOf(kp, nextDue, planDate) {
    if (!Array.isArray(kp) || !kp.length) return '';
    var q = kp[kp.length - 1];
    if (!Array.isArray(q) || !isYmd(q[0])) return '';
    if (planDate !== undefined && str(planDate) !== q[0]) return '';
    var ev = isYmd(q[1]) ? q[1] : '';
    if (isYmd(nextDue) && (!ev || str(nextDue) < ev)) ev = str(nextDue);
    return (ev && ev > q[0]) ? ev : '';
  }

  /* 下書きに使う記録の期間: その期の作成日から、評価の日と今日の早い方まで。
     200日を超える時は終わりから200日に縮める（clipped）。作れない時は null */
  function periodOf(planDate, evalBy, today) {
    var f = dayOf(planDate), t = dayOf(today), e = dayOf(evalBy);
    if (f === null || t === null) return null;
    var to = (e !== null && e < t) ? e : t;
    if (to < f) return null;
    var clipped = false;
    if (to - f > SPAN_MAX) { f = to - SPAN_MAX; clipped = true; }
    return { from: ymdOfDay(f), to: ymdOfDay(to), days: to - f + 1, clipped: clipped };
  }

  /* 共通 DB の答えを確かめて整える（形の違う行は捨て、捨てた数を bad に数える）。答え全体の形が違えば null */
  function normSrc(d, period) {
    if (!isObj(d) || d.ok !== true || !isArr(d.sessions) || !isArr(d.notes) || !isObj(d.att)) return null;
    var lo = period ? period.from : '', hi = period ? period.to : '', bad = 0, seen = {};
    function inRange(x) { return isYmd(x) && (!lo || x >= lo) && (!hi || x <= hi); }
    var ses = [];
    for (var i = 0; i < d.sessions.length; i++) {
      var s = d.sessions[i];
      if (!isObj(s) || !inRange(s.d) || !RES_LABEL.hasOwnProperty(str(s.res)) || seen[s.d]) { bad++; continue; }
      var min = s.min == null ? null : Number(s.min);
      if (min !== null && !(min >= 1 && min <= 240 && Math.floor(min) === min)) { bad++; continue; }
      var why = str(s.why);
      if (why && !WHY_LABEL.hasOwnProperty(why)) why = '';
      seen[s.d] = 1;
      ses.push({ d: str(s.d), min: min, res: str(s.res), why: s.res === 'cancelled' ? why : '', prog: str(s.prog).slice(0, 100) });
    }
    var notes = [], seenN = {};
    for (var j = 0; j < d.notes.length; j++) {
      var n = d.notes[j];
      if (!isObj(n) || !inRange(n.d) || typeof n.t !== 'string' || !n.t.replace(/[\s　]+/g, '') || seenN[n.d]) { bad++; continue; }
      seenN[n.d] = 1;
      notes.push({ d: n.d, t: n.t.slice(0, 200) });
    }
    function cnt(v) { var x = Number(v); return (x >= 0 && Math.floor(x) === x && x <= 400) ? x : null; }
    var ain = cnt(d.att['in']), aab = cnt(d.att.absent);
    if (ain === null || aab === null) return null;
    ses.sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    notes.sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    return { sessions: ses, notes: notes, att: { 'in': ain, absent: aab }, bad: bad };
  }

  /* 回数・内容の決まった語・中止の理由を数える */
  function summarize(src) {
    var s = { n: 0, done: 0, partial: 0, cancelled: 0, minutes: 0, why: {}, terms: {}, other: 0, notes: 0, attIn: 0, attAbsent: 0, first: '', last: '' };
    var k;
    for (k in WHY_LABEL) if (WHY_LABEL.hasOwnProperty(k)) s.why[k] = 0;
    for (var t = 0; t < TERMS.length; t++) s.terms[TERMS[t]] = 0;
    if (!src) return s;
    var ses = src.sessions || [];
    for (var i = 0; i < ses.length; i++) {
      var r = ses[i];
      s.n++;
      s[r.res]++;
      if (!s.first || r.d < s.first) s.first = r.d;
      if (!s.last || r.d > s.last) s.last = r.d;
      if (r.res === 'cancelled') { if (r.why) s.why[r.why]++; continue; }
      if (r.min) s.minutes += r.min;
      var hit = false;
      for (var j = 0; j < TERMS.length; j++) if (r.prog.indexOf(TERMS[j]) >= 0) { s.terms[TERMS[j]]++; hit = true; }
      if (!hit) s.other++;
    }
    s.notes = (src.notes || []).length;
    s.attIn = src.att ? src.att['in'] : 0;
    s.attAbsent = src.att ? src.att.absent : 0;
    return s;
  }

  /* 決まった語の回数を多い順に「歩行8回・立ち上がり5回」の形で（0回は出さない・同じ回数は TERMS の順） */
  function termsText(sum, withOther) {
    var a = [];
    for (var i = 0; i < TERMS.length; i++) if (sum.terms[TERMS[i]] > 0) a.push({ w: TERMS[i], n: sum.terms[TERMS[i]], i: i });
    a.sort(function (x, y) { return y.n - x.n || x.i - y.i; });
    var out = a.map(function (x) { return x.w + x.n + '回'; });
    if (withOther && sum.other > 0) out.push('そのほか' + sum.other + '回');
    return out.join('・');
  }
  function whyText(sum) {
    var a = [];
    for (var k in WHY_LABEL) if (WHY_LABEL.hasOwnProperty(k) && sum.why[k] > 0) a.push(WHY_LABEL[k] + sum.why[k]);
    return a.join('・');
  }
  /* 回数の1行（画面）: 「実施の記録 12件（完了9・一部2・中止1）」 */
  function countText(sum) {
    return '実施の記録 ' + sum.n + '件（完了' + sum.done + '・一部' + sum.partial + '・中止' + sum.cancelled + '）';
  }

  /* 計画の目標（空でない欄だけ） */
  function goalsOf(plan) {
    var out = [];
    if (!isObj(plan)) return out;
    for (var i = 0; i < GOALS.length; i++) {
      var g = GOALS[i], t = str(plan[g.k]).replace(/^[\s　]+|[\s　]+$/g, '');
      if (t) out.push({ k: g.k, label: g.label, g: g.g, p: g.p, text: t, look: '' });
    }
    return out;
  }

  /* Ⅲ（実施による変化）へ入れる下書きの文。見立てが空の目標は「□」のまま出す（担当が選ぶまで決めない）。
     src が無い（記録を読めなかった）時は記録の部分を書かない */
  function textOf(goals, sum, period, readOk) {
    var head = '';
    if (period) {
      head = '評価（' + md(period.from) + '〜' + md(period.to);
      if (readOk) head += '・機能訓練' + (sum.done + sum.partial) + '回' + (sum.cancelled ? '・中止' + sum.cancelled + '回' : '');
      head += '）';
    }
    var parts = [], groups = [['short', '短期'], ['long', '長期']];
    for (var g = 0; g < groups.length; g++) {
      var a = [];
      for (var i = 0; i < goals.length; i++) if (goals[i].g === groups[g][0]) a.push(goals[i].p + '：' + (goals[i].look || '□'));
      if (a.length) parts.push(groups[g][1] + '目標の' + a.join('、'));
    }
    var body = parts.join('。');
    var tt = readOk ? termsText(sum, false) : '';
    return (head ? head + '。' : '') + (body ? body + '。' : '') + (tt ? '主な内容は' + tt + '。' : '');
  }

  /* 下書きに使った記録の期間と件数（窓のいちばん下に出す1行） */
  function footOf(period, sum, readOk, why) {
    if (!period) return '下書きに使った記録：期間を決められません（この期の作成日が入っていないか、今日より先です）';
    var p = ymdText(period.from) + '〜' + ymdText(period.to) + '（' + period.days + '日間' + (period.clipped ? '・終わりから200日に縮めています' : '') + '）';
    if (!readOk) return '下書きに使った記録：' + p + '・記録を読めませんでした（' + (why || '理由不明') + '）。件数は数えていません';
    return '下書きに使った記録：' + p + '・' + countText(sum) + '・機能訓練のようす ' + sum.notes + '件・出欠 来た' + sum.attIn + '日・休み' + sum.attAbsent + '日';
  }

  /* 確定してよいか。返す: 理由の並び（空なら確定してよい） */
  function confirmProblems(goals, text) {
    var out = [];
    if (!goals.length) out.push('計画の目標が1つも入っていません');
    var miss = goals.filter(function (g) { return LOOKS.indexOf(g.look) < 0; }).map(function (g) { return g.label; });
    if (miss.length) out.push('見立てを選んでいない目標があります（' + miss.join('・') + '）');
    var t = str(text).replace(/^[\s　]+|[\s　]+$/g, '');
    if (!t) out.push('Ⅲ（実施による変化）へ入れる文が空です');
    else if (t.length > TEXT_MAX) out.push('Ⅲ（実施による変化）へ入れる文が ' + t.length + '字です（' + TEXT_MAX + '字までにしてください・印刷で切れるため）');
    if (/□/.test(t)) out.push('文の中に見立ての空欄（□）が残っています');
    return out;
  }

  var api = {
    TERMS: TERMS, RES_LABEL: RES_LABEL, WHY_LABEL: WHY_LABEL, LOOKS: LOOKS, GOALS: GOALS, TEXT_MAX: TEXT_MAX, SPAN_MAX: SPAN_MAX, NEAR_DAYS: NEAR_DAYS,
    nearOf: nearOf, evalDateOf: evalDateOf, periodOf: periodOf, normSrc: normSrc, summarize: summarize, termsText: termsText, whyText: whyText, countText: countText,
    goalsOf: goalsOf, textOf: textOf, footOf: footOf, confirmProblems: confirmProblems, md: md, ymdText: ymdText
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TPEval = api;
})(typeof window !== 'undefined' ? window : this);
