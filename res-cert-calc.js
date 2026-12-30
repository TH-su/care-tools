/*
 * res-cert-calc.js — 入居者マスタの「認定の申請」の決まり（純関数・本人指示 2026-12-30・文と区切りは仮置き）
 * ════════════════════════════════════════════════════════════════
 * 認定の有効期限の60日前になった方（更新）と、区分変更を申請した方について、
 * 申請した日・申請した人・認定調査の日・主治医意見書を頼んだ日・結果が届いた日・新しい介護度と期間を、順に記録するための道具。
 * ★「申請がまだ」（終わりまで60日以内で申請の記録が無い）と「30日たっても結果が無い」の決まりは、共通 DB（統合 0278 の
 *   private.rca_todo・private.rca_late）の1か所だけ。ここでは数え直さず、答えの印（todo・late・inHist）を読んで並べる
 * ★今日は必ず答えの today を渡す（この部品は時計を読まない）。日付の道具は res-ins-calc.js（先に読む）。
 * ★氏名はこの部品に持たない（番号と日付と決まった語だけ）。外部の AI へは送らない。
 *   使う所: 入居者マスタの「認定の申請」の窓（rm-cert.js）・入口の文（rm-lazy.js）・メニューの札（su-cert-badge.js）
 * 試験: check/unit/res_cert_calc_test.js
 */
(function (g) {
  'use strict';
  /* 日付の道具は使う時に取る（読み込みの順が入れ替わった・1本だけ読み直した時も使えるように） */
  function D_() { return g && g.ResInsCalc || (typeof require === 'function' ? require('./res-ins-calc.js') : null); }

  var KINDS = ['renew', 'change'];
  var KIND_LABEL = { renew: '更新', change: '区分変更' };
  var BY = [['cm', 'ケアマネ'], ['family', 'ご家族'], ['facility', '施設']];
  var LEVELS = ['要支援1', '要支援2', '要介護1', '要介護2', '要介護3', '要介護4', '要介護5', '自立'];
  /* 順に記録する4つの日（この順に並べて出す）。新しい介護度と期間は「結果が届いた日」と一緒に入れる */
  var STEPS = [['applied', '申請した日'], ['survey', '認定調査の日'], ['doctor', '主治医意見書を頼んだ日'], ['result', '結果が届いた日']];
  function byText(s) { for (var i = 0; i < BY.length; i++) if (BY[i][0] === s) return BY[i][1]; return ''; }
  function day_(v) { return typeof v === 'string' && D_().isYmd(v) ? v : ''; }
  function md(s) { var o = D_().ymd(s); return o ? o.y + '/' + o.m + '/' + o.d : ''; }
  function int_(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v; }

  /* ── 答え（res_cert_app_list）の形を確かめる。形の違う物は捨てる ── */
  function normRow(r) {
    if (!r || typeof r !== 'object' || !int_(r.id) || typeof r.rid !== 'string' || !r.rid || KINDS.indexOf(r.kind) < 0 || !int_(r.rev)) return null;
    if (!byText(r.by) || !day_(r.applied)) return null;
    var res = day_(r.result), lv = res && LEVELS.indexOf(r.lv) >= 0 ? r.lv : '';
    if (res && !lv) return null;
    var st = res ? day_(r.start) : '', en = res ? day_(r.end) : '';
    if (res && lv !== '自立' && (!st || !en)) return null;
    return { id: r.id, rid: r.rid, kind: r.kind, base: day_(r.base), by: r.by, applied: r.applied, survey: day_(r.survey), doctor: day_(r.doctor),
      result: res, lv: lv, start: lv === '自立' ? '' : st, end: lv === '自立' ? '' : en, late: r.late === true && !res, inHist: r.inHist === true, rev: r.rev };
  }
  /* 読める答えなら {today, people:[{rid, lv, start, end, todo}], rows:[行]}。読めなければ null */
  function norm(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1 || !D_().isYmd(d.today) || !Array.isArray(d.people) || !Array.isArray(d.rows)) return null;
    var seen = Object.create(null), people = [], rows = [];
    d.people.forEach(function (p) {
      if (!p || typeof p.rid !== 'string' || !p.rid || seen[p.rid]) return;
      seen[p.rid] = 1;
      people.push({ rid: p.rid, lv: typeof p.lv === 'string' ? p.lv.slice(0, 20) : '', start: day_(p.start), end: day_(p.end), todo: p.todo === true });
    });
    d.rows.forEach(function (r) { var x = normRow(r); if (x && seen[x.rid]) rows.push(x); });
    return { today: d.today, people: people, rows: rows };
  }

  /* ── 並べる ──
     進行中 = 「申請がまだ」の方（行なし）＋ 結果待ちの申請 ＋ 結果は届いたが認定期間の履歴にまだ入っていない申請
     済んだ申請 = 結果が届いて履歴に入った申請と、結果が自立（非該当・履歴に入れる期間が無い）の申請 */
  function done(r) { return !!r.result && (r.inHist || r.lv === '自立'); }
  function person(V, rid) { for (var i = 0; i < V.people.length; i++) if (V.people[i].rid === rid) return V.people[i]; return null; }
  /* 状態の番号（並べる順）: 0 申請がまだ／1 30日たっても結果が無い／2 結果待ち／3 結果が届いた（履歴へまだ）／4 済み */
  function rank(it) { return !it.row ? 0 : it.row.late ? 1 : !it.row.result ? 2 : done(it.row) ? 4 : 3; }
  function items(V) {
    var out = [];
    V.people.forEach(function (p) { if (p.todo) out.push({ key: 'new:renew:' + p.rid, rid: p.rid, kind: 'renew', row: null, end: p.end, left: D_().days(p.end, V.today) }); });
    V.rows.forEach(function (r) {
      var p = person(V, r.rid); if (!p) return;
      out.push({ key: 'id:' + r.id, rid: r.rid, kind: r.kind, row: r, end: r.kind === 'renew' && r.base ? r.base : p.end, left: null });
    });
    out.forEach(function (it) { if (it.left === null) it.left = it.end ? D_().days(it.end, V.today) : null; it.rank = rank(it); });
    out.sort(function (a, b) {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (!a.row && !b.row) return (a.end < b.end ? -1 : a.end > b.end ? 1 : 0) || (a.rid < b.rid ? -1 : a.rid > b.rid ? 1 : 0);
      var x = a.row ? a.row.applied : '', y = b.row ? b.row.applied : '';
      if (a.rank === 4) return x > y ? -1 : x < y ? 1 : a.row.id - b.row.id;   // 済んだ申請は新しい順
      return x < y ? -1 : x > y ? 1 : a.row.id - b.row.id;
    });
    return out;
  }
  function active(list) { return list.filter(function (it) { return it.rank < 4; }); }
  function closed(list) { return list.filter(function (it) { return it.rank === 4; }); }
  /* 区分変更の申請を新しく記録できる方（結果待ちの区分変更が無い在籍の方） */
  function canChange(V) {
    var open = Object.create(null);
    V.rows.forEach(function (r) { if (r.kind === 'change' && !r.result) open[r.rid] = 1; });
    return V.people.filter(function (p) { return !open[p.rid]; }).map(function (p) { return p.rid; });
  }

  /* 状態の文（一覧の1行） */
  function stateText(it, today) {
    var r = it.row;
    if (!r) return '申請がまだ';
    if (r.result) return '結果が届いた（' + md(r.result) + '・' + r.lv + '）' + (r.lv === '自立' ? '' : r.inHist ? '・履歴に入れた' : '・認定期間の履歴へまだ');
    var n = D_().days(today, r.applied);
    var next = !r.survey ? '認定調査の日がまだ' : !r.doctor ? '主治医意見書を頼んだ日がまだ' : '結果待ち';
    return (r.late ? '30日たっても結果なし' : '申請済み') + '（申請 ' + md(r.applied) + (n !== null && n >= 0 ? '・' + n + '日目' : '') + '）・' + next;
  }
  /* どこまで進んだか（4つの日のうち入っている数・0〜4） */
  function progress(r) { return r ? STEPS.filter(function (s) { return !!r[s[0]]; }).length : 0; }

  /* ── 入力 ── */
  function formOf(r) {
    return r ? { by: r.by, applied: r.applied, survey: r.survey, doctor: r.doctor, result: r.result, lv: r.lv, start: r.start, end: r.end }
      : { by: '', applied: '', survey: '', doctor: '', result: '', lv: '', start: '', end: '' };
  }
  var F = ['by', 'applied', 'survey', 'doctor', 'result', 'lv', 'start', 'end'];
  function clean(f) {
    var o = {};
    F.forEach(function (k) { o[k] = typeof f[k] === 'string' ? f[k] : ''; });
    if (!o.result) { o.lv = ''; o.start = ''; o.end = ''; }
    if (o.lv === '自立') { o.start = ''; o.end = ''; }
    return o;
  }
  function same(a, b) { var x = clean(a), y = clean(b); return F.every(function (k) { return x[k] === y[k]; }); }
  function blank(f) { var x = clean(f); return F.every(function (k) { return !x[k]; }); }
  /* 直す所の文（無ければ ''）。順に記録するので、申請した日と申請した人が先に要る */
  function check(f, today) {
    var x = clean(f), D = D_();
    function bad(v) { return !!v && (!D.isInputYmd(v) || v < '2000-01-01'); }
    if (!x.applied) return '申請した日を入れてください';
    if (bad(x.applied)) return '申請した日を確かめてください';
    if (x.applied > today) return '申請した日が先の日になっています';
    if (!byText(x.by)) return '申請した人を選んでください';
    if (bad(x.survey) || D.days(x.survey, today) > 365) return '認定調査の日を確かめてください';
    if (bad(x.doctor) || D.days(x.doctor, today) > 365) return '主治医意見書を頼んだ日を確かめてください';
    if (!x.result) return (f.lv || f.start || f.end) ? '新しい介護度と期間は、結果が届いた日と一緒に入れてください' : '';
    if (bad(x.result)) return '結果が届いた日を確かめてください';
    if (x.result > today) return '結果が届いた日が先の日になっています';
    if (x.result < x.applied) return '結果が届いた日が、申請した日より前になっています';
    if (LEVELS.indexOf(x.lv) < 0) return '新しい介護度を選んでください';
    if (x.lv === '自立') return '';
    if (!x.start || !x.end) return '新しい認定期間の始まりと終わりを入れてください';
    if (bad(x.start) || bad(x.end) || D.days(x.end, today) > 2190) return '新しい認定期間を確かめてください';
    if (x.start > x.end) return '新しい認定期間の終わりが、始まりより前になっています';
    return '';
  }
  /* 送る1件。row があれば直す（id と版）・無ければ足す（番号と種類） */
  function toSend(rid, kind, f, row) {
    var x = clean(f), o = row ? { id: row.id, rev: row.rev } : { rid: rid, kind: kind };
    F.forEach(function (k) { o[k] = x[k]; });
    return o;
  }

  /* ── 結果を、入居者マスタの「介護度の変更履歴」へ入れる時の1行（保存は編集画面で人が押す） ──
     変更日は結果が届いた日（無ければ today）。備考は「更新認定」「区分変更」の語を含める（担当者会議の候補日がこの語を読む） */
  function histRow(r, today, who) {
    if (!r || !r.result || r.lv === '自立' || !r.start || !r.end || LEVELS.indexOf(r.lv) < 0) return null;
    return { value: r.lv, certStart: r.start, certEnd: r.end, certDate: '', changedAt: r.result || today, changedBy: typeof who === 'string' ? who : '',
      note: (r.kind === 'change' ? '区分変更' : '更新認定') + '（認定の申請の記録から）' };
  }
  /* 履歴に同じ始まりの行がもうあるか（2回入れない） */
  function inHistory(hist, r) {
    return Array.isArray(hist) && !!r && hist.some(function (h) { return h && typeof h === 'object' && String(h.certStart || '').slice(0, 10) === r.start; });
  }

  /* ── メニューの札・入口の文（res_cert_app_count の答え）。形が違えば null・全部0なら '' ── */
  function countText(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || !int_(d.todo) || !int_(d.late)) return null;
    return [d.todo ? 'まだ' + d.todo : '', d.late ? '30日結果なし' + d.late : ''].filter(Boolean).join('・');
  }
  function badgeText(d) { var t = countText(d); return t ? '認定の申請 ' + t : ''; }
  function entryText(d) { var t = countText(d); return t === null ? null : '認定の申請' + (t ? '（' + t + '）' : ''); }

  var api = { KINDS: KINDS, KIND_LABEL: KIND_LABEL, BY: BY, LEVELS: LEVELS, STEPS: STEPS, byText: byText, md: md, norm: norm, normRow: normRow,
    items: items, active: active, closed: closed, canChange: canChange, stateText: stateText, progress: progress,
    formOf: formOf, same: same, blank: blank, check: check, toSend: toSend, histRow: histRow, inHistory: inHistory,
    countText: countText, badgeText: badgeText, entryText: entryText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (g) g.ResCertCalc = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
