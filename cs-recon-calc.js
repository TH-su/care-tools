/* cs-recon-calc.js — 週間計画の「請求の照合」の純関数（2026-12-18 新設・本人指示）
 *
 * 国保連へ出した請求の CSV（介護給付費の明細・提供月ごと）と、受け口 cs-units が週間計画の予定から数えた単位を、
 * 利用者ごと・サービス（訪問・通所・総合事業）ごとに突き合わせ、違いを「介護度・回数・加算・減算・日割り」の5つに分ける。
 *
 * 約束:
 *   1. DOM・通信・時計・端末の控えに触れない。引数を書き換えない。形の崩れた入力で例外を外へ出さない
 *   2. CSV の行の読み方（実際の請求の CSV で確かめた列・仮置き）:
 *        7131（介護）・71R1（総合事業）の明細の行で、4列目が 01＝基本（17列目が介護度の符号）・02＝明細・10＝集計
 *        5列目＝提供年月（YYYYMM）・7列目＝保険者番号・8列目＝被保険者番号
 *        02 の行: 9列目＝サービスの種類（11 訪問・15 通所・A2/A6 総合事業）・10列目＝サービスの項目の符号（4桁）・
 *                 12列目＝日数・回数・16列目＝サービスの単位数（合計）
 *   3. 予定の側は、受け口の答えの1コマごとの内訳（breakdown）に、その月のその曜日の日数を掛ける（週の単位 × 4.3 は使わない）
 *   4. 項目の符号の分け方（実際の請求の CSV にあった符号で確かめた・仮置き）:
 *        処遇改善 6183・6184・6107・6275 ／ 同一建物減算 4114・5611（と単位が負の行）／
 *        訪問: 4xxx は加算・そのほかは基本 ／ 通所: 1xxx・2xxx は基本・5xxx・6xxx は加算 ／ 総合事業: 1xxx は基本（月の定額）・4xxx は加算
 *        どれにも当たらない符号は「分けられない」と数え、5つの種類には入れない
 *   5. 端数の違い（同一建物減算は月の合計に率を掛けるので、1コマごとに切り捨てた予定と少しずれる）は、
 *      その月の回数の数（最低2）までは違いにしない。処遇改善は付いているかどうかだけを比べる（仮置き）
 *   6. 返すのは数と種類と過誤申立の1行だけ。被保険者番号は照らし合わせの鍵にだけ使い、答えには入れない
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-18';
  var KINDS = ['level', 'count', 'kasan', 'gensan', 'hiwari'];
  var KIND_LABEL = { level: '介護度', count: '回数', kasan: '加算', gensan: '減算', hiwari: '日割り' };
  var SVC_OF = { '11': 'visit', '15': 'day', 'A2': 'sogo', 'A6': 'sogo' };
  var SVC_LABEL = { visit: '訪問', day: '通所', sogo: '総合事業' };
  var LEVEL_OF = { '21': '要介護1', '22': '要介護2', '23': '要介護3', '24': '要介護4', '25': '要介護5',
    '12': '要支援1', '13': '要支援2', '06': '事業対象者' };
  var SHOGU = { '6183': 1, '6184': 1, '6107': 1, '6275': 1 };
  var DOKATSU = { '4114': 1, '5611': 1 };

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function int(v) { var s = String(v == null ? '' : v).replace(/"/g, '').trim(); if (!/^-?\d+$/.test(s)) return 0; return parseInt(s, 10); }
  function cell(r, i) { return r && r.length > i ? String(r[i] == null ? '' : r[i]).replace(/^"|"$/g, '').trim() : ''; }
  function isYm(s) { return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ── CSV の1行を区切る（"…" の中のカンマ・"" を扱う） ── */
  function splitCsv(text) {
    var rows = [], row = [], f = '', q = false, i, c, s = String(text == null ? '' : text);
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    for (i = 0; i < s.length; i++) {
      c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(f); f = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = [];
      } else f += c;
    }
    row.push(f); if (row.length > 1 || row[0] !== '') rows.push(row);
    return rows;
  }

  /* 項目の符号を種類に分ける: base・kasan・gensan・shogu・unknown */
  function codeKind(svc, code, total) {
    if (SHOGU[code]) return 'shogu';
    if (DOKATSU[code] || total < 0) return 'gensan';
    if (!/^\d{4}$/.test(code)) return 'unknown';
    var d = code.charAt(0);
    if (svc === 'visit') return d === '4' ? 'kasan' : 'base';
    if (svc === 'day') return (d === '1' || d === '2') ? 'base' : ((d === '5' || d === '6') ? 'kasan' : 'unknown');
    if (svc === 'sogo') return d === '1' ? 'base' : (d === '4' ? 'kasan' : 'unknown');
    return 'unknown';
  }
  function emptySvc() { return { baseCount: 0, baseUnits: 0, kasan: 0, gensan: 0, shogu: 0, unknown: 0, codes: [] }; }

  /* 請求の CSV（文字に直した物）を読む。答え: {ok, months:[YYYY-MM], people:{鍵: {insuredNo, level, svcs:{visit|day|sogo: …}}}, rows, error}
     鍵は 提供年月|保険者番号|被保険者番号。ym を渡すとその提供月だけ */
  function parseCsv(text, ym) {
    var rows;
    try { rows = splitCsv(text); } catch (e) { return { ok: false, error: 'csv' }; }
    var months = Object.create(null), people = Object.create(null), seen = 0;
    rows.forEach(function (r) {
      var rt = cell(r, 2);
      if (rt !== '7131' && rt !== '71R1') return;
      var t = cell(r, 4);
      if (!/^\d{6}$/.test(t)) return;
      var m = t.slice(0, 4) + '-' + t.slice(4, 6);
      if (!isYm(m)) return;
      seen++;
      months[m] = 1;
      if (ym && m !== ym) return;
      var ins = cell(r, 7);
      if (!/^[0-9A-Za-z]{1,10}$/.test(ins)) return;
      var key = m + '|' + cell(r, 6) + '|' + ins;
      var p = people[key];
      if (!p) p = people[key] = { ym: m, insuredNo: ins, level: '', svcs: {} };
      var sub = cell(r, 3);
      if (sub === '01') {
        var lv = cell(r, 16);
        if (lv) p.level = own(LEVEL_OF, lv) ? LEVEL_OF[lv] : '（符号' + lv + '）';
      } else if (sub === '02') {
        var svc = SVC_OF[cell(r, 8)];
        if (!svc) return;
        var code = cell(r, 9), count = int(cell(r, 11)), total = int(cell(r, 15));
        var s = p.svcs[svc] || (p.svcs[svc] = emptySvc());
        var k = codeKind(svc, code, total);
        s.codes.push({ code: code, kind: k, count: count, units: total });
        if (k === 'base') { s.baseCount += count; s.baseUnits += total; }
        else s[k] += total;
      }
    });
    if (!seen) return { ok: false, error: 'notbilling' };
    return { ok: true, months: Object.keys(months).sort(), people: people };
  }

  /* その月の曜日ごとの日数（0=月 … 6=日・週間計画の dayOfWeek と同じ） */
  function weekdayCounts(ym) {
    var out = [0, 0, 0, 0, 0, 0, 0];
    if (!isYm(ym)) return out;
    var y = +ym.slice(0, 4), mo = +ym.slice(5, 7);
    var dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    for (var d = 1; d <= dim; d++) { var w = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); out[(w + 6) % 7]++; }
    return out;
  }
  function monthEnd(ym) {
    if (!isYm(ym)) return '';
    return ym + '-' + pad2(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate());
  }

  /* 予定の側: 受け口の1人分の答え（answer）と予定（events）から、サービスごとの見込みを作る。
     答え: {ok, levels:[名前], svcs:{visit|day|sogo: {baseCount, baseUnits, kasan, gensan, shogu, occ}}} */
  function expectOf(ym, events, answer) {
    if (!isObj(answer) || answer.ok !== true || !isObj(answer.events)) return { ok: false };
    var wd = weekdayCounts(ym), svcs = {}, sogoSeen = {};
    (Array.isArray(events) ? events : []).forEach(function (ev) {
      if (!isObj(ev) || (typeof ev.id !== 'string' && typeof ev.id !== 'number')) return;
      var a = answer.events[ev.id];
      if (!isObj(a) || !Array.isArray(a.breakdown) || !a.breakdown.length) return;
      var dow = Number(ev.dayOfWeek);
      var occ = (dow >= 0 && dow <= 6 && Math.floor(dow) === dow) ? wd[dow] : 0;
      var rows = a.breakdown.filter(isObj);
      var first = rows[0] || {};
      if (ev.serviceType !== 'visit' && ev.serviceType !== 'daycare') return;   /* 単位の付く種類は訪問と通所だけ */
      var isSogo = ev.serviceType === 'visit' && rows.length === 1 && /^【A/.test(String(first.label || ''));
      var svc = isSogo ? 'sogo' : (ev.serviceType === 'visit' ? 'visit' : 'day');
      var s = svcs[svc] || (svcs[svc] = { baseCount: 0, baseUnits: 0, kasan: 0, gensan: 0, shogu: 0, occ: 0 });
      if (isSogo) {
        var lb = String(first.label || '');
        if (sogoSeen[lb]) return;   /* 総合事業は月の定額（同じ区分は月に1回） */
        sogoSeen[lb] = 1;
        s.baseCount += 1; s.baseUnits += Number(first.units) || 0; s.occ += 1;
        return;
      }
      if (!occ) return;
      s.occ += occ;
      rows.forEach(function (row, i) {
        var u = Number(row.units) || 0, lb = String(row.label || '');
        if (i === 0) { s.baseCount += occ; s.baseUnits += u * occ; }
        else if (lb.indexOf('処遇改善') >= 0) s.shogu += u * occ;
        else if (lb.indexOf('減算') >= 0 || u < 0) s.gensan += u * occ;
        else if (lb === '算定対象外') return;
        else s.kasan += u * occ;
      });
    });
    var levels = Array.isArray(answer.levels) ? answer.levels.map(function (x) { return isObj(x) ? String(x.level || '') : ''; }).filter(Boolean) : [];
    if (!levels.length && typeof answer.level === 'string' && answer.level) levels = [answer.level];
    return { ok: true, levels: levels, svcs: svcs };
  }

  /* 1人分を比べる。bill: parseCsv の1人分（無ければ null＝請求に無い）。exp: expectOf の答え。
     答え: {kinds:[種類], items:[{svc, kind, bill, plan}], unknownCodes} */
  function compareOne(bill, exp) {
    var kinds = {}, items = [], unknown = 0;
    function add(svc, kind, b, p) { kinds[kind] = 1; items.push({ svc: svc, kind: kind, bill: b, plan: p }); }
    var bs = bill && isObj(bill.svcs) ? bill.svcs : {};
    var ps = exp && isObj(exp.svcs) ? exp.svcs : {};
    if (bill && bill.level && exp && exp.levels && exp.levels.length && exp.levels.indexOf(bill.level) < 0) {
      add('', 'level', bill.level, exp.levels.join('→'));
    }
    var names = {};
    Object.keys(bs).forEach(function (k) { names[k] = 1; });
    Object.keys(ps).forEach(function (k) { names[k] = 1; });
    Object.keys(names).sort().forEach(function (svc) {
      var b = bs[svc] || emptySvc(), p = ps[svc] || { baseCount: 0, baseUnits: 0, kasan: 0, gensan: 0, shogu: 0, occ: 0 };
      unknown += (b.codes || []).filter(function (c) { return c.kind === 'unknown'; }).length;
      var tol = Math.max(2, p.occ || 0, b.baseCount || 0);
      if (svc === 'sogo') {
        if (b.baseCount && !p.baseCount || !b.baseCount && p.baseCount) add(svc, 'count', b.baseCount, p.baseCount);
        else if (b.baseUnits !== p.baseUnits) add(svc, 'hiwari', b.baseUnits, p.baseUnits);
      } else if (b.baseCount !== p.baseCount) add(svc, 'count', b.baseCount, p.baseCount);
      else if (b.baseUnits !== p.baseUnits) {
        /* 回数は同じで単位が違う: 通所は介護度で単位が変わる。介護度の違いが出ていれば介護度に、無ければ時間帯・区分の加算の違い */
        add(svc, (kinds.level && svc === 'day') ? 'level' : 'kasan', b.baseUnits, p.baseUnits);
      }
      /* 回数が違う時は、1回あたりの加算・減算で比べる（回数の違いの分だけずれた加算・減算を別の違いに数えない）。
         予定の側を請求の回数に直して比べ、表には直す前の予定の数を出す */
      var sc = (svc !== 'sogo' && b.baseCount > 0 && p.baseCount > 0 && b.baseCount !== p.baseCount) ? b.baseCount / p.baseCount : 1;
      var pk = Math.round(p.kasan * sc), pg = Math.round(p.gensan * sc);
      if (b.kasan !== pk) add(svc, 'kasan', b.kasan, p.kasan);
      /* 処遇改善は付いているかどうかだけを比べる（請求は減算の後の月の合計に率を掛け、週間計画は1コマごと・減算の前に掛けるので、
         額は全員ずれる・仮置き） */
      if ((b.shogu > 0) !== (p.shogu > 0)) add(svc, 'kasan', b.shogu, p.shogu);
      if ((b.gensan === 0) !== (p.gensan === 0) || Math.abs(b.gensan - pg) > tol) add(svc, 'gensan', b.gensan, p.gensan);
    });
    return { kinds: KINDS.filter(function (k) { return kinds[k]; }), items: items, unknownCodes: unknown };
  }

  /* 過誤申立に当たるかの1行（仮置き）。kinds: compareOne の種類。ym: 提供月。missing: 請求に無い方 */
  function kagoLine(kinds, ym, missing) {
    var ks = Array.isArray(kinds) ? kinds : [];
    var nx = '';
    if (isYm(ym)) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) + 1; if (m > 12) { m = 1; y++; } nx = m + '月'; }
    var when = '（' + (nx ? nx + '請求の' : '') + '審査の決定の知らせが届いた後に、保険者（市区町村）へ明細書の取り下げを頼み、正しい内容で出し直す）';
    if (missing) return '過誤申立には当たらない見込み：請求に入っていません。実績があれば月遅れで請求します（取り下げは要りません）';
    if (!ks.length) return '';
    if (ks.indexOf('level') >= 0) return '過誤申立に当たる見込み：請求の介護度が入居者マスタの認定と違います。認定を確かめ、請求が誤りなら申し立てます' + when;
    var bill = ks.filter(function (k) { return k !== 'count'; });
    if (bill.length) {
      return '過誤申立に当たる見込み：' + bill.map(function (k) { return KIND_LABEL[k]; }).join('・') +
        'の付け方が違います。提供の記録と届け出た体制を確かめ、請求が誤りなら申し立てます' + when;
    }
    return '過誤申立には当たらない見込み：回数の違いは休み・入院・臨時の利用など実績の違いのことが多いです。提供の記録と請求の回数が合っていれば申し立ては要りません';
  }

  /* 全体の照合。
     in: {ym, bill: parseCsv の答え, residents:[{id, name, insuredNo, events, planFrom}], answers:{id: 受け口の1人分}}
     答え: {ok, ym, people:[{id, name, kinds, items, kago, missing}], counts:{種類: 人数}, compared, nomatch, cannot, unknownCodes, same} */
  function reconcile(input) {
    var q = isObj(input) ? input : {};
    var ym = q.ym;
    if (!isYm(ym)) return { ok: false, error: 'ym' };
    var bill = isObj(q.bill) && q.bill.ok === true ? q.bill : null;
    if (!bill) return { ok: false, error: 'bill' };
    var answers = isObj(q.answers) ? q.answers : {};
    var first = ym + '-01', last = monthEnd(ym);
    var byIns = Object.create(null);
    Object.keys(bill.people).forEach(function (k) { var p = bill.people[k]; if (p.ym === ym) byIns[normIns(p.insuredNo)] = { key: k, p: p, used: false }; });
    var out = [], counts = {}, compared = 0, cannot = 0, same = 0, unknown = 0;
    KINDS.forEach(function (k) { counts[k] = 0; });
    var dupIns = {};
    (Array.isArray(q.residents) ? q.residents : []).forEach(function (r) {
      if (!isObj(r) || r.id == null) return;
      var ins = normIns(r.insuredNo);
      if (ins && dupIns[ins]) return;   /* 同じ被保険者番号の方が2人いれば、後の方は照らさない（取り違えないため） */
      if (ins) dupIns[ins] = 1;
      var b = ins && byIns[ins] ? byIns[ins] : null;
      var ans = answers[String(r.id)];
      var pf = typeof r.planFrom === 'string' ? r.planFrom : '';
      if (pf && pf > first) {   /* 今の計画がこの月の途中から後に始まった方は、この月の計画と比べられない */
        if (b) b.used = true;
        if (b || (isObj(ans) && Number(ans.monthUnits) > 0)) cannot++;
        return;
      }
      if (!isObj(ans) || ans.ok !== true) { if (b) { b.used = true; cannot++; } return; }
      var exp = expectOf(ym, r.events, ans);
      if (!exp.ok) { if (b) { b.used = true; cannot++; } return; }
      var planned = Object.keys(exp.svcs).some(function (s) { return exp.svcs[s].baseCount > 0; });
      if (!b) {
        if (!planned || !ins) return;   /* 予定の無い方・被保険者番号の分からない方は照らさない */
        compared++;
        counts.count++;
        out.push({ id: String(r.id), name: String(r.name || ''), kinds: ['count'], missing: true,
          items: [{ svc: '', kind: 'count', bill: 0, plan: Object.keys(exp.svcs).reduce(function (t, s) { return t + exp.svcs[s].baseCount; }, 0) }],
          kago: kagoLine(['count'], ym, true) });
        return;
      }
      b.used = true;
      compared++;
      var c = compareOne(b.p, exp);
      unknown += c.unknownCodes;
      if (!c.kinds.length) { same++; return; }
      c.kinds.forEach(function (k) { counts[k]++; });
      out.push({ id: String(r.id), name: String(r.name || ''), kinds: c.kinds, items: c.items, missing: false, kago: kagoLine(c.kinds, ym, false) });
    });
    var nomatch = 0;
    Object.keys(byIns).forEach(function (k) { if (!byIns[k].used) nomatch++; });
    return { ok: true, ym: ym, people: out, counts: counts, compared: compared, same: same, nomatch: nomatch, cannot: cannot,
      unknownCodes: unknown, asOf: last };
  }
  function normIns(v) { var s = String(v == null ? '' : v).replace(/[\s\u3000-]/g, '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); return /^[0-9A-Za-z]{1,10}$/.test(s) ? s : ''; }

  /* 端末に残す控え（月・件数・種類だけ。氏名・番号・単位は入れない） */
  function summaryOf(res, today) {
    if (!isObj(res) || res.ok !== true) return null;
    var k = {};
    KINDS.forEach(function (x) { k[x] = Number(res.counts && res.counts[x]) || 0; });
    return { v: 1, ym: res.ym, on: typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : '',
      compared: res.compared | 0, diff: (res.people || []).length, kinds: k, nomatch: res.nomatch | 0, cannot: res.cannot | 0 };
  }
  /* 控えを読み直す（形が違えば null） */
  function readSummary(raw) {
    var o = null;
    try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
    if (!isObj(o) || o.v !== 1 || !isYm(o.ym) || !isObj(o.kinds)) return null;
    var keys = Object.keys(o).sort().join(',');
    if (keys !== 'cannot,compared,diff,kinds,nomatch,on,v,ym') return null;
    var ok = KINDS.every(function (x) { return typeof o.kinds[x] === 'number' && o.kinds[x] >= 0; }) && Object.keys(o.kinds).length === KINDS.length;
    if (!ok) return null;
    if (!['compared', 'diff', 'nomatch', 'cannot'].every(function (x) { return typeof o[x] === 'number' && o[x] >= 0; })) return null;
    return o;
  }

  var api = { VERSION: VERSION, KINDS: KINDS, KIND_LABEL: KIND_LABEL, SVC_LABEL: SVC_LABEL, splitCsv: splitCsv, codeKind: codeKind,
    parseCsv: parseCsv, weekdayCounts: weekdayCounts, monthEnd: monthEnd, expectOf: expectOf, compareOne: compareOne,
    kagoLine: kagoLine, reconcile: reconcile, summaryOf: summaryOf, readSummary: readSummary, normIns: normIns };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.CsReconCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
