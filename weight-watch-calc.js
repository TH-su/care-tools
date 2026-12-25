/*
 * weight-watch-calc.js — 体重管理の「見張り」（体重の減りと BMI の目安に当たった方）の判定・摂取低下の日数・渡す文の純関数
 *   （2026-12-18 本人指示・目安の既定・文・摂取低下を数える日数は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 判定: 直近1か月・3か月・6か月の体重の減り（％）か BMI のどれかが目安に当たった方を「見張り」にする。
 *   目安の既定は 1か月5%・3か月7.5%・6か月10%の減り・BMI 18.5 未満（厚労省の低栄養リスクの「高」の区切りと同じ数）。
 *   施設情報の weightWatch（{loss1, loss3, loss6, bmi, mealDays}）で直せる。崩れた欄だけ既定に戻す（thresholdsOf）。
 *   減りの％は体重管理の画面の analyze（暦の月で比べる・3か月は3→2か月前・6か月は6→5→4か月前）の値を使い、ここでは数え直さない。
 * 摂取低下: 申送ビューア（moushiokuri-viewer.html）の vmMealDayLow と同じ規則（1食の主食＋副食（0〜20）が10以下の食事が1日に2食以上）。
 *   ★規則の本文は申送ビューアと一字一句同じ動きにする（check/unit/weight_watch_calc_test.js が両方を切り出して同じ答えかを確かめる）。
 *   食事の行は氏名で寄せる（申送ビューアと同じ normName）。体重管理の名簿に同じ名前の方が2人以上いる時は寄せない（「—」）。
 * 渡す物（担当者会議の議題の候補・受診連絡の手紙の下書き）: 番号・判定した月・数字だけ（氏名・居室・文は渡さない）。
 *   受け取る画面は payloadOf で確かめ直し、文はこの部品で組み直す（agendaLine・letterText）。外部の AI へは送らない。
 * メニューの札: 体重管理が事務所の端末で事務所・管理者のログインを確かめた時に、人数と日付だけを控え wr_watch_due に書き、
 *   メニューは badgeText で読むだけ。
 * 手当てと経過（2026-12-22 本人指示・語は本人指示・経過の区切りと見る月は仮置き）:
 *   手当ては決まった6つの語（ACTS）と日付だけ（自由な文は持たない）。保存は共通 DB（統合 0244 の ww_act_put）で、送るのは入居者の番号・語・日付だけ。
 *   経過は、手当ての月の体重（無ければ前月）をもとに、1か月後・3か月後の月の体重の変化（％）を outcomeOf で出す。
 *   もとの体重から outcome ％（既定 2・施設情報の weightWatch.outcome で直せる）以上増えた＝戻った・同じだけ減った＝減り続けている・その間＝変わらない。
 *   3か月後の記録があればそれで、無ければ1か月後で決める。どちらも無ければ「まだ分かりません」。
 *   その方の今の経過はいちばん新しい日の手当てで見る（personState）。減り続けている方はメニューの札と担当者会議の議題の候補に上げる。
 * 例外を外に出さない（崩れた値は空・null・既定）。
 */
(function (g) {
  'use strict';
  var VERSION = '2026-12-22';
  var DEF = { loss1: 5, loss3: 7.5, loss6: 10, bmi: 18.5, mealDays: 14, outcome: 2 };
  /* 手当ての決まった語（本人指示 2026-12-22・並びもこの順）。key は共通 DB（統合 0244）の語と同じ */
  var ACTS = [
    { key: 'mealform', label: '食形態の変更' }, { key: 'supplement', label: '栄養補助食品' }, { key: 'snack', label: '間食' },
    { key: 'visit', label: '受診' }, { key: 'doctor', label: '主治医へ相談' }, { key: 'watch', label: '様子を見る' }
  ];
  var OUT_LABEL = { up: '戻った', same: '変わらない', down: '減り続けている', wait: 'まだ分かりません', nobase: 'もとの体重の記録がありません', nodata: '1か月後・3か月後の体重の記録がありません' };
  var MEAL_HALF = { max: 10, minMeals: 2 };   /* 申送ビューアの VM_MEAL_HALF と同じ値（試験で確かめる） */
  var ID_RE = /^[0-9A-Za-z_-]{1,32}$/;
  var YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

  function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
  function ymdOk(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)));
    return d.getUTCFullYear() === +s.slice(0, 4) && d.getUTCMonth() === +s.slice(5, 7) - 1 && d.getUTCDate() === +s.slice(8, 10);
  }
  function addDays(ymd, k) {
    var d = new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10) + k));
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }
  function f1(v) { return (Math.round(v * 10) / 10).toFixed(1); }

  /* 施設情報の weightWatch → 目安。欄ごとに確かめ、崩れた欄だけ既定（返す .bad に崩れた欄の名前） */
  function thresholdsOf(sec) {
    var out = { loss1: DEF.loss1, loss3: DEF.loss3, loss6: DEF.loss6, bmi: DEF.bmi, mealDays: DEF.mealDays, outcome: DEF.outcome, bad: [] };
    if (sec == null) return out;
    if (typeof sec !== 'object' || Array.isArray(sec)) { out.bad = ['weightWatch']; return out; }
    ['loss1', 'loss3', 'loss6'].forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(sec, k)) return;
      var v = num(sec[k]);
      if (v !== null && v > 0 && v <= 50) out[k] = v; else out.bad.push(k);
    });
    if (Object.prototype.hasOwnProperty.call(sec, 'bmi')) {
      var b = num(sec.bmi);
      if (b !== null && b >= 10 && b <= 30) out.bmi = b; else out.bad.push('bmi');
    }
    if (Object.prototype.hasOwnProperty.call(sec, 'mealDays')) {
      var m = num(sec.mealDays);
      if (m !== null && Math.floor(m) === m && m >= 7 && m <= 60) out.mealDays = m; else out.bad.push('mealDays');
    }
    if (Object.prototype.hasOwnProperty.call(sec, 'outcome')) {
      var oc = num(sec.outcome);
      if (oc !== null && oc >= 0.5 && oc <= 5) out.outcome = oc; else out.bad.push('outcome');
    }
    return out;
  }
  /* 貼る前の確かめ（check/facility-secret-check.mjs）用。崩れた欄の名前の並び（無ければ空） */
  function checkSection(sec) {
    var t = thresholdsOf(sec), bad = t.bad.slice();
    if (sec && typeof sec === 'object' && !Array.isArray(sec)) {
      Object.keys(sec).forEach(function (k) { if (['loss1', 'loss3', 'loss6', 'bmi', 'mealDays', 'outcome'].indexOf(k) < 0) bad.push(k); });
    }
    return bad;
  }

  /* 判定。w = { loss1, loss3, loss6（減りを正にした％・無ければ null）, bmi } */
  function judge(w, th) {
    th = th || thresholdsOf(null);
    var hits = [];
    if (!w || typeof w !== 'object') return { hit: false, hits: hits };
    var l1 = num(w.loss1), l3 = num(w.loss3), l6 = num(w.loss6), bmi = num(w.bmi);
    if (l1 !== null && l1 >= th.loss1) hits.push('loss1');
    if (l3 !== null && l3 >= th.loss3) hits.push('loss3');
    if (l6 !== null && l6 >= th.loss6) hits.push('loss6');
    if (bmi !== null && bmi > 0 && bmi < th.bmi) hits.push('bmi');
    return { hit: hits.length > 0, hits: hits };
  }

  /* ── 摂取低下（申送ビューアと同じ規則）── */
  function vmNum(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
  /* 1日の食事（日ごとに寄せた行）が摂取低下か。主・副のどちらかが数ならその和、両方無い食事は数えない（vmMealDayLow と同じ） */
  function mealDayLow(row) {
    var counted = 0, half = 0;
    if (row) {
      ['b', 'l', 'd'].forEach(function (x) {
        var a = vmNum(row[x + 'Main']), b = vmNum(row[x + 'Side']);
        if (a === null && b === null) return;
        counted++;
        if ((a || 0) + (b || 0) <= MEAL_HALF.max) half++;
      });
    }
    return { counted: counted, half: half, low: half >= MEAL_HALF.minMeals };
  }
  /* 申送ビューアの normName と同じ（空白を除き、末尾の 様・さん・殿 を外す） */
  function normName(s) {
    var t = String(s == null ? '' : s).replace(/[\s　]/g, '');
    return t.replace(/(様|さん|殿)$/, '');
  }
  var MEAL_KEYS = ['bMain', 'bSide', 'lMain', 'lSide', 'dMain', 'dSide'];
  /* 1人分の食事の行（日付ごとに複数あってよい）を、申送ビューアの mergeBy と同じく日ごとに1行へ寄せる（先に入った値が勝つ・空だけ埋める） */
  function mergeDays(rows) {
    var by = Object.create(null);
    (rows || []).forEach(function (r) {
      if (!r || !ymdOk(r.date)) return;
      var cur = by[r.date];
      if (!cur) { cur = by[r.date] = {}; MEAL_KEYS.forEach(function (k) { cur[k] = (r[k] === undefined ? null : r[k]); }); return; }
      MEAL_KEYS.forEach(function (k) { if ((cur[k] === null || cur[k] === undefined) && r[k] !== null && r[k] !== undefined) cur[k] = r[k]; });
    });
    return by;
  }
  /* 期間 [from, to] の摂取低下の日数。食事の記録のある日（1食でも数えた日）が無ければ null（「記録なし」） */
  function mealLowOf(rows, from, to) {
    if (!ymdOk(from) || !ymdOk(to) || from > to) return null;
    var by = mergeDays(rows), low = 0, rec = 0;
    Object.keys(by).forEach(function (d) {
      if (d < from || d > to) return;
      var j = mealDayLow(by[d]);
      if (!j.counted) return;
      rec++;
      if (j.low) low++;
    });
    return rec ? { low: low, rec: rec } : null;
  }
  /* 食事の行（申送ビューアの measures の meals・{date, name, bMain…}）を、体重管理の名簿の方ごとに寄せる。
     people = [{ key, name }]。返す: { key: {state:'ok', low, rec} | {state:'none'} | {state:'dup'} }
     ★同じ名前（normName）の方が名簿に2人以上いる時は寄せない（dup）。名前が空の方も寄せない（none） */
  function mealByPerson(meals, people, from, to) {
    var out = {}, cnt = Object.create(null), rowsBy = Object.create(null);
    (people || []).forEach(function (p) { var n = normName(p && p.name); if (n) cnt[n] = (cnt[n] || 0) + 1; });
    (meals || []).forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      var n = normName(m.name); if (!n || !cnt[n]) return;
      (rowsBy[n] = rowsBy[n] || []).push(m);
    });
    (people || []).forEach(function (p) {
      if (!p) return;
      var n = normName(p.name);
      if (!n) { out[p.key] = { state: 'none' }; return; }
      if (cnt[n] > 1) { out[p.key] = { state: 'dup' }; return; }
      var r = mealLowOf(rowsBy[n] || [], from, to);
      out[p.key] = r ? { state: 'ok', low: r.low, rec: r.rec } : { state: 'none' };
    });
    return out;
  }
  /* 数える期間（今日を含む直近 days 日） */
  function mealRange(today, days) {
    if (!ymdOk(today)) return null;
    var n = (typeof days === 'number' && days >= 1) ? Math.floor(days) : DEF.mealDays;
    return { from: addDays(today, -(n - 1)), to: today };
  }

  /* ── 渡す物 ── */
  function lossTxt(v) { return v >= 0 ? f1(v) + '%減' : f1(-v) + '%増'; }
  function round1(v) { var n = num(v); return n === null ? null : Math.round(n * 10) / 10; }
  /* 画面が渡す物を作る（番号・判定した月・数字だけ）。番号の形が違う・数字が1つも無ければ null */
  function payload(o) {
    if (!o || !ID_RE.test(String(o.id == null ? '' : o.id)) || !YM_RE.test(String(o.ym || ''))) return null;
    var p = { v: 1, id: String(o.id), ym: String(o.ym), loss1: round1(o.loss1), loss3: round1(o.loss3), loss6: round1(o.loss6),
      bmi: round1(o.bmi), kg: round1(o.kg), meal: null, mealDays: null, th: null, act: null };
    if (o.act) p.act = o.act;
    if (o.meal && o.meal.state === 'ok') p.meal = { low: o.meal.low, rec: o.meal.rec };
    if (typeof o.mealDays === 'number') p.mealDays = o.mealDays;
    if (o.th) p.th = { loss1: o.th.loss1, loss3: o.th.loss3, loss6: o.th.loss6, bmi: o.th.bmi };
    return payloadOf(p);
  }
  function inRange(v, lo, hi) { return v === null || (typeof v === 'number' && isFinite(v) && v >= lo && v <= hi); }
  function intIn(v, lo, hi) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= lo && v <= hi; }
  /* 受け取った物を確かめ直す（知らない項目は捨てる・形が違えば null）。氏名・文は受け取らない */
  function payloadOf(b) {
    try {
      if (!b || typeof b !== 'object' || b.v !== 1) return null;
      var id = String(b.id == null ? '' : b.id), ym = String(b.ym || '');
      if (!ID_RE.test(id) || !YM_RE.test(ym)) return null;
      var o = { v: 1, id: id, ym: ym, loss1: null, loss3: null, loss6: null, bmi: null, kg: null, meal: null, mealDays: null, th: null, act: null };
      var ks = ['loss1', 'loss3', 'loss6'];
      for (var i = 0; i < ks.length; i++) { var v = b[ks[i]] == null ? null : b[ks[i]]; if (!inRange(v, -100, 100)) return null; o[ks[i]] = v; }
      var bm = b.bmi == null ? null : b.bmi; if (!inRange(bm, 5, 60)) return null; o.bmi = bm;
      var kg = b.kg == null ? null : b.kg; if (!inRange(kg, 10, 300)) return null; o.kg = kg;
      if (b.meal != null) {
        if (typeof b.meal !== 'object' || !intIn(b.meal.rec, 1, 60) || !intIn(b.meal.low, 0, b.meal.rec)) return null;
        o.meal = { low: b.meal.low, rec: b.meal.rec };
      }
      if (b.mealDays != null) { if (!intIn(b.mealDays, 7, 60)) return null; o.mealDays = b.mealDays; }
      if (o.meal && o.mealDays === null) return null;
      if (b.th != null) {
        var t = thresholdsOf({ loss1: b.th.loss1, loss3: b.th.loss3, loss6: b.th.loss6, bmi: b.th.bmi });
        if (t.bad.length) return null;
        o.th = { loss1: t.loss1, loss3: t.loss3, loss6: t.loss6, bmi: t.bmi };
      }
      if (b.act != null) {   /* 手当ての後も減り続けている方だけに付く（語・日付・何か月後・変化の％。自由な文は無い） */
        var a = b.act;
        if (typeof a !== 'object' || !ymdOk(a.date) || !Array.isArray(a.acts) || a.acts.length < 1 || a.acts.length > ACTS.length) return null;
        var seen = {}, ks2 = [];
        for (var j = 0; j < a.acts.length; j++) { var k = a.acts[j]; if (typeof k !== 'string' || !actLabel(k) || seen[k]) return null; seen[k] = 1; ks2.push(k); }
        if ((a.at !== 1 && a.at !== 3) || typeof a.pct !== 'number' || !isFinite(a.pct) || a.pct > 0 || a.pct < -100) return null;
        o.act = { date: a.date, acts: ks2, at: a.at, pct: Math.round(a.pct * 10) / 10 };
      }
      if (o.loss1 === null && o.loss3 === null && o.loss6 === null && o.bmi === null && o.act === null) return null;
      return o;
    } catch (e) { return null; }
  }
  function ymLabel(ym) { return ym.slice(0, 4) + '年' + (+ym.slice(5, 7)) + '月'; }
  function lossParts(p) {
    var a = [];
    if (p.loss1 !== null) a.push('1か月で' + lossTxt(p.loss1));
    if (p.loss3 !== null) a.push('3か月で' + lossTxt(p.loss3));
    if (p.loss6 !== null) a.push('6か月で' + lossTxt(p.loss6));
    return a;
  }
  /* 担当者会議の議題の候補（1行・氏名は入れない）。形が違えば '' */
  function agendaLine(raw) {
    var p = payloadOf(raw); if (!p) return '';
    var a = lossParts(p);
    if (p.bmi !== null) a.push('BMI ' + f1(p.bmi));
    if (p.meal) a.push('摂取低下 ' + p.meal.low + '日（直近' + p.mealDays + '日）');
    if (p.act) {
      a.push('手当て（' + mdLabel(p.act.date) + ' ' + p.act.acts.map(actLabel).join('、') + '）から' + p.act.at + 'か月後も' + f1(-p.act.pct) + '%減');
      return '体重の見張り（' + ymLabel(p.ym) + '）：' + a.join('・') + '。手当ての見直しと受診の要否を話し合う';
    }
    return '体重の見張り（' + ymLabel(p.ym) + '）：' + a.join('・') + '。食事の形・量と受診の要否を話し合う';
  }
  /* 受診連絡の手紙の本文に入れる下書き（観察は「確認されております」・数字はそのまま・お願いは依頼の形）。形が違えば '' */
  function letterText(raw) {
    var p = payloadOf(raw); if (!p) return '';
    var s = [];
    var head = '体重管理の記録では、' + (p.kg !== null ? ymLabel(p.ym) + 'の体重は' + f1(p.kg) + 'kgで、' : ymLabel(p.ym) + 'の記録で、');
    var a = lossParts(p);
    s.push(head + (a.length ? a.join('、') + 'が確認されております。' : '体重の増減を比べる記録はございません。'));
    if (p.bmi !== null) s.push('BMI は ' + f1(p.bmi) + ' です。');
    if (p.meal) s.push('申し送りの食事摂取の記録では、直近' + p.mealDays + '日のうち、1日に2食以上が主食と副食を合わせて半分以下だった日が' + p.meal.low + '日（記録のある日' + p.meal.rec + '日）見られております。');
    if (p.th) s.push('当施設の目安（1か月' + p.th.loss1 + '%・3か月' + p.th.loss3 + '%・6か月' + p.th.loss6 + '%の減少、BMI ' + p.th.bmi + ' 未満）に当たりましたので、ご確認いただけますと幸いです。');
    return s.join('');
  }

  /* ── メニューの札の控え（人数と日付だけ）── */
  /* d（任意）＝手当ての後も減り続けている方の人数。手当ての記録を読めた時だけ渡す（読めていない時は項目を作らない） */
  function dueRecord(n, today, d) {
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n > 9999 || Math.floor(n) !== n || !ymdOk(today)) return null;
    var o = { v: 1, ww: true, n: n, at: today };
    if (d !== undefined && d !== null) { if (!intIn(d, 0, 9999)) return null; o.d = d; }
    return o;
  }
  function badgeText(raw, today) {
    var d;
    try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return ''; }
    if (!d || typeof d !== 'object' || d.v !== 1 || d.ww !== true || !ymdOk(d.at) || !ymdOk(today)) return '';
    var n = d.n;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n > 9999 || Math.floor(n) !== n) return '';
    var dn = intIn(d.d, 1, 9999) ? d.d : 0;   /* 手当ての後も減り続けている方（崩れた値は数えない） */
    if (n < 1 && dn < 1) return '';
    if (d.at > today) return '';
    var a = Date.UTC(+d.at.slice(0, 4), +d.at.slice(5, 7) - 1, +d.at.slice(8, 10));
    var t = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
    if ((t - a) / 86400000 > 30) return '';
    var when = (d.at.slice(0, 4) !== today.slice(0, 4) ? d.at.slice(0, 4) + '/' : '') + (+d.at.slice(5, 7)) + '/' + (+d.at.slice(8, 10));
    if (n < 1) return '手当ての後も体重の減り' + dn + '人（' + when + '時点）';
    return '体重の見張り' + n + '人' + (dn ? '・手当ての後も減り' + dn + '人' : '') + '（' + when + '時点）';
  }

  /* ── 手当てと経過 ── */
  function actLabel(key) { for (var i = 0; i < ACTS.length; i++) if (ACTS[i].key === key) return ACTS[i].label; return ''; }
  function actOrder(key) { for (var i = 0; i < ACTS.length; i++) if (ACTS[i].key === key) return i; return -1; }
  function outcomeLabel(st) { return OUT_LABEL[st] || ''; }
  function mdLabel(ymd) { return (+ymd.slice(5, 7)) + '/' + (+ymd.slice(8, 10)); }
  function ymAdd(ym, k) {
    var d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + k, 1));
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2);
  }
  /* 共通 DB の答え（ww_act_list の rows）を確かめ直す。形の違う行は捨て、同じ方・日・語は1つにする。返す: [{id, act, date}] */
  function actRowsOf(rows) {
    var out = [], seen = Object.create(null);
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var id = String(r.id == null ? '' : r.id), act = String(r.act || ''), date = String(r.date || '');
      if (!ID_RE.test(id) || !actLabel(act) || !ymdOk(date)) return;
      var k = id + '|' + date + '|' + act;
      if (seen[k]) return; seen[k] = 1;
      out.push({ id: id, act: act, date: date });
    });
    return out;
  }
  /* 1つの手当て（日付）の経過。weights = { 'YYYY-MM': kg }（その月の体重・無い月は項目なし）。pct = 区切りの％。
     返す: { m0, baseYm, base, a1, a3, st, at }。a1・a3 = { ym, kg, pct（もとの体重からの変化・増えた時が正）, st } か null。
     st = up（戻った）・same（変わらない）・down（減り続けている）・wait（1か月後の記録がまだ）・nobase（もとの体重が無い）・
          nodata（today を渡した時だけ: 3か月後の月を過ぎても1か月後・3か月後の記録が無い）。at = 決めた月（3・1・0）
     ★判定は画面に出す数（小数1桁に丸めた％）で行う（「−2.0%」と出して「変わらない」にしない） */
  function outcomeOf(date, weights, pct, today) {
    if (!ymdOk(date)) return null;
    var p = (num(pct) !== null && pct > 0) ? pct : DEF.outcome, w = (weights && typeof weights === 'object') ? weights : {};
    function kgOf(ym) { var v = num(w[ym]); return (v !== null && v > 0) ? v : null; }
    var m0 = date.slice(0, 7), baseYm = m0, base = kgOf(m0);
    if (base === null) { baseYm = ymAdd(m0, -1); base = kgOf(baseYm); }
    var out = { m0: m0, baseYm: base === null ? null : baseYm, base: base, a1: null, a3: null, st: 'wait', at: 0 };
    if (base === null) { out.st = 'nobase'; return out; }
    [1, 3].forEach(function (k) {
      var ym = ymAdd(m0, k), v = kgOf(ym);
      if (v === null) return;
      var pc = Math.round((v - base) / base * 1000) / 10;
      out['a' + k] = { ym: ym, kg: v, pct: pc, st: pc >= p ? 'up' : (pc <= -p ? 'down' : 'same') };
    });
    var last = out.a3 || out.a1;
    if (last) { out.st = last.st; out.at = out.a3 ? 3 : 1; }
    else if (ymdOk(today) && today.slice(0, 7) > ymAdd(m0, 3)) out.st = 'nodata';
    return out;
  }
  /* 1人分の手当て（[{act, date}]）を日ごとにまとめる（新しい日が先・語は ACTS の順）。today より後の日は入れない */
  function actGroups(acts, today) {
    var by = Object.create(null), days = [];
    (acts || []).forEach(function (a) {
      if (!a || !ymdOk(a.date) || !actLabel(a.act) || (ymdOk(today) && a.date > today)) return;
      if (!by[a.date]) { by[a.date] = []; days.push(a.date); }
      if (by[a.date].indexOf(a.act) < 0) by[a.date].push(a.act);
    });
    days.sort().reverse();
    return days.map(function (d) { return { date: d, acts: by[d].sort(function (x, y) { return actOrder(x) - actOrder(y); }) }; });
  }
  /* その方の今の経過。経過が決まっている（戻った・変わらない・減り続けている）いちばん新しい日の手当てで見る。
     新しい手当ての経過がまだ出ていない間は、その前の手当ての経過を残す（「様子を見る」を記録しただけで知らせを消さない）。
     返す: { date, acts, o, down, follow, newer } か null（手当てが無い）
     date・acts・o = 見ている手当て（決まった物が1つも無ければいちばん新しい手当て）
     down   = 減り続けている（その手当ての月から12か月を過ぎたら上げない＝古い記録で札を出し続けない）
     follow = いちばん新しい手当ての月から3か月後の月までか、down の間
     newer  = 見ている手当てより新しい手当てがあり、その経過を待っている（wait）時の、その日付 */
  function personState(acts, weights, pct, today) {
    var g = actGroups(acts, today);
    if (!g.length || !ymdOk(today)) return null;
    var ymT = today.slice(0, 7), pick = -1, os = [];
    for (var i = 0; i < g.length; i++) {
      os[i] = outcomeOf(g[i].date, weights, pct, today);
      if (os[i] && (os[i].st === 'up' || os[i].st === 'same' || os[i].st === 'down')) { pick = i; break; }
    }
    var k = pick < 0 ? 0 : pick, o = os[k];
    var down = pick >= 0 && o.st === 'down' && ymT <= ymAdd(o.m0, 12);
    return { date: g[k].date, acts: g[k].acts, o: o, down: down, newer: (k > 0 && os[0] && os[0].st === 'wait') ? g[0].date : null,   /* 待っていると言えるのは、まだ記録が来ていない時だけ */
      follow: down || ymT <= ymAdd(g[0].date.slice(0, 7), 3) };
  }
  /* 渡す物に付ける手当て（減り続けている時だけ）。無ければ null */
  function actPayload(state) {
    if (!state || !state.down || !state.o) return null;
    var last = state.o.a3 || state.o.a1; if (!last) return null;
    return { date: state.date, acts: state.acts.slice(), at: state.o.at, pct: last.pct };
  }
  /* 月ごとの表。months = ['YYYY-MM'…]・hitN = { ym: 見張りの人数 }・people = [{ acts:[{act,date}], weights:{ym:kg} }]。
     その月に手当てを記録した方を、その月のいちばん新しい日の手当ての経過で数える（1人は1つの月に1回）。
     返す: [{ ym, hit, acted, up, same, down, wait }]（wait にはもとの体重が無い方も入れる） */
  function monthTable(months, hitN, people, pct, today) {
    return (months || []).filter(function (ym) { return YM_RE.test(String(ym)); }).map(function (ym) {
      var row = { ym: ym, hit: (hitN && intIn(hitN[ym], 0, 9999)) ? hitN[ym] : 0, acted: 0, up: 0, same: 0, down: 0, wait: 0 };
      (people || []).forEach(function (p) {
        if (!p) return;
        var g = actGroups((p.acts || []).filter(function (a) { return a && String(a.date || '').slice(0, 7) === ym; }), today);
        if (!g.length) return;
        var o = outcomeOf(g[0].date, p.weights, pct, today);
        row.acted++;
        if (o && (o.st === 'up' || o.st === 'same' || o.st === 'down')) row[o.st]++; else row.wait++;
      });
      return row;
    });
  }

  var api = { VERSION: VERSION, DEF: DEF, MEAL_HALF: MEAL_HALF, thresholdsOf: thresholdsOf, checkSection: checkSection, judge: judge,
    mealDayLow: mealDayLow, normName: normName, mergeDays: mergeDays, mealLowOf: mealLowOf, mealByPerson: mealByPerson, mealRange: mealRange,
    payload: payload, payloadOf: payloadOf, agendaLine: agendaLine, letterText: letterText, dueRecord: dueRecord, badgeText: badgeText, ymdOk: ymdOk,
    ACTS: ACTS, actLabel: actLabel, outcomeLabel: outcomeLabel, actRowsOf: actRowsOf, outcomeOf: outcomeOf, actGroups: actGroups, personState: personState,
    actPayload: actPayload, monthTable: monthTable, ymAdd: ymAdd, mdLabel: mdLabel, addDays: addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.WeightWatchCalc = api;
})(typeof window !== 'undefined' ? window : this);
