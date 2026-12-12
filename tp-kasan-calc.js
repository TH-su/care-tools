/* tp-kasan-calc.js — 個別機能訓練計画書（training-plan.html）の「加算の要件」の月ごとの判定の純関数（2026-12-12 新設・本人指示）
 *
 * 画面（個別機能訓練計画書の「加算の要件」）・施設情報を貼る前の確かめ（check/facility-secret-check.mjs）・
 * 試験（check/unit/tp_kasan_calc_test.js）が同じこのファイルを使う（同じ決まりを2か所に書かない）。
 * 通信・端末への保存・画面の部品には触らない（localStorage も document も読まない）。
 *
 * 約束:
 *   1. 要件の中身（要件の名前・要件の文・出典・URL・確かめた日）は施設情報の trainingKasan にだけ置く。
 *      コードが持つのは4つの要件の鍵（plan・review・consent・record）と判定のしかただけ。
 *      出典・URL・確かめた日のどれかが無い・崩れている要件は「未確認」と出し、○も×も付けない。
 *   2. ×（満たしていない）と、未確認・確かめられない（この画面に材料が無い）・記録待ち・一覧の作り直し待ち・先の月を分ける。
 *      メニューの札の人数に数えるのは×だけ。
 *   3. 判定の材料は一覧の情報（training_plan:index）の各行に足した、期ごとの日付だけの要約 kp
 *      （[作成日, 次回の期限, 居宅訪問日, 説明日, 家族の署名を受け取ったか(1/0)] の並び）。氏名・中身は入れない。
 *      kp の無い行（前の版が書いた行）は「一覧の作り直し待ち」にして×にしない。
 *   4. 判定は保存されている値で見る（印刷の写しだけに入る説明日の補いは見ない＝画面の「説明日が空欄です」の注意と同じ）。
 */
(function (root) {
  'use strict';

  var IDS = ['plan', 'review', 'consent', 'record'];
  /* 画面の列の見出しの既定（施設情報の label が無い時だけ使う） */
  var DEF_LABEL = { plan: '訓練計画の作成', review: '3か月ごとの評価と見直し', consent: '説明と同意', record: '訓練の記録' };
  var SECTION = 'trainingKasan';
  var KP_MAX = 200;        /* 1人の期の数の上限（3か月ごとで50年分） */
  var VISIT_DAYS = 92;   /* 居宅訪問は作成日の前3か月（92日）以内（仮置き） */
  var PEND_DAYS = 14;      /* 作成日から14日の間は、説明日・署名が空でも×にせず「記録待ち」にする（仮置き） */
  var YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var YM_RE = /^(\d{4})-(\d{2})$/;
  var URL_RE = /^https:\/\/[^\s<>"'`\\]{1,300}$/;
  /* 状態: ok ○ / ng × / pend 記録待ち / unk 未確認 / na 確かめられない / wait 一覧の作り直し待ち / future 先の月 */
  var MARK = { ok: '○', ng: '×', pend: '△', unk: '未確認', na: '—', wait: '？', future: '' };
  var STATE_TEXT = { ok: '満たす', ng: '満たしていない', pend: '記録待ち', unk: '未確認', na: 'この画面では確かめられない', wait: '一覧の作り直し待ち', future: '先の月' };

  function str(v) { return v == null ? '' : String(v); }
  function isArr(a) { return Object.prototype.toString.call(a) === '[object Array]'; }
  function isObj(o) { return !!o && typeof o === 'object' && !isArr(o); }
  function dayOf(s) {
    var m = YMD_RE.exec(str(s));
    if (!m) return null;
    var t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])), d = new Date(t);
    if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return null;
    return Math.round(t / 86400000);
  }
  function isYmd(s) { return dayOf(s) !== null; }
  function ymdOfDay(n) {
    var d = new Date(n * 86400000);
    var y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, dd = d.getUTCDate();
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (dd < 10 ? '0' : '') + dd;
  }
  function isYm(s) {
    var m = YM_RE.exec(str(s));
    return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[1]) >= 2000 && Number(m[1]) <= 2100;
  }
  function ymOf(ymd) { return isYmd(ymd) ? str(ymd).slice(0, 7) : ''; }
  function addMonthsYm(ym, n) {
    if (!isYm(ym)) return '';
    var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + '-' + (m + 1 < 10 ? '0' : '') + (m + 1);
  }
  function monthRange(ym) {
    var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
    var s = Math.round(Date.UTC(y, m - 1, 1) / 86400000), e = Math.round(Date.UTC(y, m, 1) / 86400000) - 1;
    return { s: s, e: e };
  }
  function md(n) { var t = ymdOfDay(n); return Number(t.slice(5, 7)) + '/' + Number(t.slice(8, 10)); }
  function clip(s, n) { s = str(s).replace(/^[\s　]+|[\s　]+$/g, ''); return s.length > n ? '' : s; }

  /* ═══ 施設情報の trainingKasan を読む ═══
     形: { name: '個別機能訓練加算（1）イ', items: { plan: {label, rule, source, url, checkedOn}, review: …, consent: …, record: … } }
     返す: { name, items: [{id, label, rule, source, url, checkedOn, verified}], bad: [{where, why}] }。
     sec が無い（null・undefined）時は全要件を未確認で返す（bad は空）。today を渡すと、確かめた日が今日より先の要件を崩れとみなす。 */
  function reqsOf(sec, today) {
    var out = { name: '', items: [], bad: [] };
    var tdn = isYmd(today) ? dayOf(today) : null;
    function bad(where, why) { out.bad.push({ where: SECTION + (where ? '.' + where : ''), why: why }); }
    var items = {};
    if (sec != null) {
      if (!isObj(sec)) bad('', '{ } のかたまりではありません（書かない時は trainingKasan ごと消してください）');
      else {
        for (var k in sec) {
          if (!Object.prototype.hasOwnProperty.call(sec, k)) continue;
          if (k !== 'name' && k !== 'items' && k.charAt(0) !== '_') bad(k, '知らない項目です（name・items だけを書けます。注記は _ で始めてください）');
        }
        if (sec.name != null) {
          var nm = clip(sec.name, 40);
          if (!nm || /[<>\n]/.test(nm)) bad('name', '加算の名前は1〜40字（< > と改行は使えない）で書いてください');
          else out.name = nm;
        }
        if (sec.items != null && !isObj(sec.items)) bad('items', '{ } のかたまりではありません');
        else if (isObj(sec.items)) {
          for (var ik in sec.items) {
            if (!Object.prototype.hasOwnProperty.call(sec.items, ik)) continue;
            if (IDS.indexOf(ik) < 0 && ik.charAt(0) !== '_') bad('items.' + ik, '知らない要件です（plan・review・consent・record だけを書けます）');
          }
          items = sec.items;
        }
      }
    }
    for (var i = 0; i < IDS.length; i++) {
      var id = IDS[i], it = items[id], row = { id: id, label: DEF_LABEL[id], rule: '', source: '', url: '', checkedOn: '', verified: false };
      if (it != null) {
        var why = [];
        if (!isObj(it)) why.push('{ } のかたまりではありません');
        else {
          for (var ek in it) {
            if (!Object.prototype.hasOwnProperty.call(it, ek)) continue;
            if (['label', 'rule', 'source', 'url', 'checkedOn'].indexOf(ek) < 0 && ek.charAt(0) !== '_') why.push('知らない項目 ' + ek + ' があります');
          }
          var lab = it.label == null ? DEF_LABEL[id] : clip(it.label, 30);
          var rule = clip(it.rule, 400), src = clip(it.source, 200), url = str(it.url), chk = str(it.checkedOn);
          if (!lab || /[<>\n]/.test(lab)) why.push('label は1〜30字（< > と改行は使えない）');
          if (!rule) why.push('rule（要件の文）は1〜400字');
          if (!src) why.push('source（出典の名前と箇所）は1〜200字');
          if (!URL_RE.test(url)) why.push('url は https:// で始まる住所（空白・< > " \' は使えない・300字まで）');
          if (!isYmd(chk)) why.push('checkedOn（確かめた日）は YYYY-MM-DD');
          else if (tdn !== null && dayOf(chk) > tdn) why.push('checkedOn（確かめた日）が今日より先です');
          if (!why.length) { row.label = lab; row.rule = rule; row.source = src; row.url = url; row.checkedOn = chk; row.verified = true; }
          else if (lab && !/[<>\n]/.test(lab)) row.label = lab;
        }
        if (why.length) bad('items.' + id, why.join('・') + '（崩れている要件は「未確認」と出します）');
      }
      out.items.push(row);
    }
    return out;
  }

  /* ═══ 一覧の情報の行に足す要約 kp ═══
     plans: 計画の期の並び（normalizePlan 済み）。dueOf(plan) は次回の期限（YYYY-MM-DD・計画の nextDue か期限の数え方で出した日）を返す */
  function kpOf(plans, dueOf) {
    var src = isArr(plans) ? plans : [], out = [];
    for (var i = 0; i < src.length; i++) {
      var p = src[i];
      if (!p || !isYmd(p.planDate)) continue;
      var due = '';
      try { due = str(dueOf(p)); } catch (e) { due = ''; }
      var ex = (p.explained && isYmd(p.explained.date)) ? p.explained.date : '';
      var signed = (p.status === 'signed' || (p.signature && isYmd(p.signature.receivedOn))) ? 1 : 0;
      /* 後から作った計画（作成日から7日を過ぎて作った印 audit.retro）は、実際に作った日を6つ目に持つ（それより前の日は計画が無いとみなす・2026-12-12 反証レビュー） */
      var made = '';
      if (p.audit && p.audit.retro === true) { var mm = /^(\d{4}-\d{2}-\d{2})/.exec(str(p.audit.createdAt)); if (mm && isYmd(mm[1])) made = mm[1]; }
      out.push([str(p.planDate), isYmd(due) ? due : '', isYmd(p.visitDate) ? str(p.visitDate) : '', ex, signed, made]);
    }
    out.sort(function (a, b) { return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0); });
    /* 同じ作成日の期が2つ以上ある時は1つにまとめ、どちらかが満たしていれば満たすとみなす（並びの順で結果が変わらないように・2026-12-12 構造の点検） */
    var merged = [];
    for (var m = 0; m < out.length; m++) {
      var last = merged.length ? merged[merged.length - 1] : null;
      if (last && last[0] === out[m][0]) {
        var o = out[m];
        if (o[1] && (!last[1] || o[1] > last[1])) last[1] = o[1];
        if (!last[2] && o[2]) last[2] = o[2];
        if (!last[3] && o[3]) last[3] = o[3];
        if (o[4] === 1) last[4] = 1;
        if (!o[5] || !last[5]) last[5] = ''; else if (o[5] < last[5]) last[5] = o[5];   /* どちらかが期日どおりなら期日どおり */
      } else merged.push(out[m].slice());
    }
    out = merged;
    return out.length > KP_MAX ? out.slice(out.length - KP_MAX) : out;
  }
  /* 受け取った kp を信じない。形が1つでも違えば false（その方は「一覧の作り直し待ち」） */
  function kpOk(kp) {
    if (!isArr(kp) || kp.length > KP_MAX) return false;
    for (var i = 0; i < kp.length; i++) {
      var e = kp[i];
      if (!isArr(e) || (e.length !== 5 && e.length !== 6) || !isYmd(e[0])) return false;
      for (var j = 1; j <= 3; j++) if (!(e[j] === '' || isYmd(e[j]))) return false;
      if (e.length === 6 && !(e[5] === '' || isYmd(e[5]))) return false;
      if (e[4] !== 0 && e[4] !== 1) return false;
    }
    return true;
  }

  /* ═══ 1人・1か月の判定 ═══
     kp: 上の要約（null・undefined は「一覧の作り直し待ち」）。ym: 'YYYY-MM'。today: 'YYYY-MM-DD'。reqs: reqsOf の結果。
     見る日は月の初日〜月末（今月は今日まで）。返す: { plan:{st, why}, review:…, consent:…, record:… } */
  function judge(kp, ym, today, reqs) {
    var res = {}, i, id;
    var tdn = dayOf(today);
    var vmap = {};
    var ritems = (reqs && isArr(reqs.items)) ? reqs.items : [];
    for (i = 0; i < ritems.length; i++) if (ritems[i] && ritems[i].verified) vmap[ritems[i].id] = true;
    function all(st, why) { for (var a = 0; a < IDS.length; a++) res[IDS[a]] = { st: st, why: why }; return res; }
    if (!isYm(ym) || tdn === null) return all('na', '月か今日の日付が読めません');
    var r = monthRange(ym);
    if (r.s > tdn) return all('future', '先の月です');
    if (!kpOk(kp)) {
      all('wait', '一覧の情報が古いため確かめられません（設定の「一覧を作り直す」で出ます）');
      for (i = 0; i < IDS.length; i++) if (!vmap[IDS[i]]) res[IDS[i]] = { st: 'unk', why: '要件の出典を施設情報で確かめていません' };
      res.record = vmap.record ? { st: 'na', why: '記録の綴りで確かめてください' } : res.record;
      return res;
    }
    var end = Math.min(r.e, tdn);
    var plans = [];
    for (i = 0; i < kp.length; i++) if (dayOf(kp[i][0]) <= end) plans.push(kp[i]);
    /* 計画が効く日＝作成日（後から作った計画は実際に作った日） */
    function effOf(q) { var a = dayOf(q[0]), b = (q.length > 5 && isYmd(q[5])) ? dayOf(q[5]) : null; return (b !== null && b > a) ? b : a; }
    /* 期ごとに「その期が受け持つ日」= 作成日〜次の期の作成日の前日（最後の期は見る日の終わりまで） */
    var spans = [];
    for (i = 0; i < plans.length; i++) {
      var from = dayOf(plans[i][0]);
      var to = (i + 1 < plans.length) ? dayOf(plans[i + 1][0]) - 1 : end;
      if (to < from) continue;                       /* 同じ作成日の期が重なった時は後の期が受け持つ */
      var s = Math.max(from, r.s), e = Math.min(to, end);
      if (s > e) continue;                           /* この月の日を受け持たない期 */
      spans.push({ p: plans[i], s: s, e: e });
    }

    /* 最初の計画より前の過ぎた月は、その月に利用していたかがこの画面では分からないので○×を付けない（今月は付ける・2026-12-12 構造の点検・仮置き） */
    if (!plans.length && r.e < tdn) {
      all('na', kp.length ? '最初の計画（' + kp[0][0] + '）より前の月です。この月に利用していた方は計画の作成が必要でした'
        : 'まだ計画が1つも無い方の過ぎた月です。この月に利用していた方は計画の作成が必要でした');
      for (i = 0; i < IDS.length; i++) if (!vmap[IDS[i]]) res[IDS[i]] = { st: 'unk', why: '要件の出典を施設情報で確かめていません' };
      return res;
    }

    /* 1. 訓練計画の作成 */
    var effOk = false, retroWhy = '';
    for (i = 0; i < plans.length; i++) {
      if (effOf(plans[i]) <= end) effOk = true;
      else retroWhy = plans[i][0] + ' の期は後から作った計画です（作った日 ' + plans[i][5] + '）';
    }
    res.plan = effOk ? { st: 'ok', why: '' } : { st: 'ng', why: retroWhy || 'この月までに作った計画がありません' };

    /* 2. 3か月ごとの評価と見直し（期限を過ぎた日が無いこと・その期の居宅訪問日があること） */
    if (!spans.length) res.review = { st: 'na', why: '計画が無いため見られません' };
    else {
      var rv = [];
      for (i = 0; i < spans.length; i++) {
        var sp = spans[i], due = dayOf(sp.p[1]);
        if (due === null) rv.push(sp.p[0] + ' の期の次回の期限が読めません');
        else if (sp.e > due) rv.push('見直しの期限（' + md(due) + '）を過ぎています');
        if (!isYmd(sp.p[2])) rv.push(sp.p[0] + ' の期の居宅訪問日が入っていません');
        else if (dayOf(sp.p[2]) > dayOf(sp.p[0])) rv.push(sp.p[0] + ' の期の居宅訪問日（' + sp.p[2] + '）が作成日より後です');
        else if (dayOf(sp.p[0]) - dayOf(sp.p[2]) > VISIT_DAYS) rv.push(sp.p[0] + ' の期の居宅訪問日（' + sp.p[2] + '）が作成日の3か月より前です');
      }
      res.review = rv.length ? { st: 'ng', why: rv.join('・') } : { st: 'ok', why: '' };
    }

    /* 3. 利用者または家族への説明と同意（説明日と、家族の署名の受け取り） */
    if (!spans.length) res.consent = { st: 'na', why: '計画が無いため見られません' };
    else {
      var cv = [], pend = false;
      for (i = 0; i < spans.length; i++) {
        var q = spans[i].p, miss = [];
        if (!isYmd(q[3]) || dayOf(q[3]) > spans[i].e) miss.push('説明日');
        if (q[4] !== 1) miss.push('家族の署名の受け取り');
        if (!miss.length) continue;
        if (tdn - dayOf(q[0]) < PEND_DAYS) { pend = true; continue; }
        cv.push(q[0] + ' の期の' + miss.join('と') + 'が入っていません');
      }
      res.consent = cv.length ? { st: 'ng', why: cv.join('・') } :
        (pend ? { st: 'pend', why: '作成から' + PEND_DAYS + '日の間です（説明日・署名がまだ入っていません）' } : { st: 'ok', why: '' });
    }

    /* 4. 訓練の記録（この画面には実施の記録が無い） */
    res.record = { st: 'na', why: '記録の綴りで確かめてください' };

    /* 出典を確かめていない要件は、材料があっても「未確認」 */
    for (i = 0; i < IDS.length; i++) {
      id = IDS[i];
      if (!vmap[id]) res[id] = { st: 'unk', why: '要件の出典を施設情報で確かめていません' };
    }
    return res;
  }

  /* ═══ 一覧（月ごと） ═══
     rows: [{masterId, name, kana, kp}]（在籍デイ利用者）。返す: { ym, rows:[{masterId,name,kana,cells,ng,wait}], ng, wait, n } */
  function monthTable(rows, ym, today, reqs) {
    var src = isArr(rows) ? rows : [], list = [], ng = 0, wait = 0;
    for (var i = 0; i < src.length; i++) {
      var r = src[i] || {};
      var cells = judge(r.kp, ym, today, reqs), isNg = false, isWait = false;
      for (var j = 0; j < IDS.length; j++) {
        if (cells[IDS[j]].st === 'ng') isNg = true;
        if (cells[IDS[j]].st === 'wait') isWait = true;
      }
      if (isNg) ng++;
      if (isWait) wait++;
      list.push({ masterId: str(r.masterId), name: str(r.name), kana: str(r.kana), cells: cells, ng: isNg, wait: isWait });
    }
    list.sort(function (a, b) {
      var ra = a.ng ? 0 : (a.wait ? 1 : 2), rb = b.ng ? 0 : (b.wait ? 1 : 2);
      if (ra !== rb) return ra - rb;
      var ka = a.kana || a.name, kb = b.kana || b.name;
      return ka < kb ? -1 : (ka > kb ? 1 : 0);
    });
    return { ym: str(ym), rows: list, ng: ng, wait: wait, n: list.length };
  }

  /* メニューの札に足す「今月の×のある人数」。数えられない時は null（札の鍵を書かない＝0 とも書かない）:
     今日が読めない・要件が1つも確かめられていない・一覧の作り直し待ちの方が1人でもいる時 */
  function menuCount(rows, today, reqs) {
    if (!isYmd(today)) return null;
    var any = false, it = (reqs && isArr(reqs.items)) ? reqs.items : [];
    for (var i = 0; i < it.length; i++) if (it[i] && it[i].verified) any = true;
    if (!any) return null;
    var t = monthTable(rows, ymOf(today), today, reqs);
    if (t.wait) return null;
    return t.ng;
  }

  /* 画面で選べる月（今月から24か月前まで）。tp_kasanYm の復元にも使う（既知の値だけ） */
  function monthChoices(today, n) {
    var cur = ymOf(today), out = [];
    if (!cur) return out;
    n = Number(n) || 24;
    for (var i = 0; i < n; i++) out.push(addMonthsYm(cur, -i));
    return out;
  }
  function ymText(ym) { return isYm(ym) ? Number(ym.slice(0, 4)) + '年' + Number(ym.slice(5, 7)) + '月' : ''; }

  var api = {
    IDS: IDS, DEF_LABEL: DEF_LABEL, SECTION: SECTION, KP_MAX: KP_MAX, PEND_DAYS: PEND_DAYS, MARK: MARK, STATE_TEXT: STATE_TEXT,
    reqsOf: reqsOf, kpOf: kpOf, kpOk: kpOk, judge: judge, monthTable: monthTable, menuCount: menuCount,
    monthChoices: monthChoices, ymText: ymText, ymOf: ymOf, isYm: isYm, isYmd: isYmd
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TPKasan = api;
})(typeof window !== 'undefined' ? window : this);
