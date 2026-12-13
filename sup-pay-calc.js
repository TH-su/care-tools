/* sup-pay-calc.js — 消耗品管理：渡した請求書の入金の記録・月ごとの表・freee の入金の CSV の当ての純関数（2026-12-13 本人指示）
 *
 * 画面（supplies.html）から使う。通信・端末への保存・DOM には触れない（試験は check/unit/sup_pay_calc_test.js）。
 *   normList(d)                共通 DB（統合 0216 sup_payment_list）の答えを確かめて揃える。形の違う行は捨てる。答えが崩れていれば null
 *   status(inv, today)         1通の入金の状態: paid（確かめ済み・額が足りる）・part（確かめ済み・額が足りない）・over（予定日を過ぎてまだ）・
 *                              wait（予定日がまだ先）・nodue（予定日なし）
 *   months(list, from, to, today)   月ごとの「渡した数・請求額・入金額・未入金・予定日を過ぎた数」と合計
 *   overdue(list, today)       予定日を過ぎても入金を確かめていない請求書（予定日の古い順）
 *   menuDue(due, today)        メニューの札の控え（sup_menu_due）の中身。予定日の日付と数えた日だけ（氏名・番号・額は入れない）。形が違えば null
 *   checkPay(o, today)         入金の記録の形の確かめ（DB と同じ規則）。良ければ ''、違えば理由の語
 *   decode(bytes, decoder)     CSV の文字コード（UTF-8 で読めなければ Shift_JIS・care-meeting-calc.js の impDecode と同じ決まり）
 *   parseCsv(text)             CSV を行の配列に（引用符・引用符の中の改行・CRLF・BOM）
 *   guessCols(header)          見出しから日付・金額・入金額・出金額・入出金の区分・摘要の列の候補（見つからない欄は -1）
 *   csvRows(table, cols)       入金の行だけを {i, date, amount, memo} にする（出金・0円・読めない行は数えて捨てる）
 *   match(rows, list, today)   CSV の1行ごとに、金額が同じで日付の合う「入金を確かめていない」請求書の候補（近い順）。自動では決めない
 *   checkPicks(picks)          取り込む組の確かめ（1行は1件にだけ・1件は1行からだけ）
 *   METHODS                    方法の名前（transfer 振込・debit 口座振替・cash 現金）
 * 決まり:
 *   ・CSV の中身（摘要＝振込人の名前を含む）は画面のメモリにだけ置く。この部品は保存も送信もしない
 *   ・当ては金額と日付だけ。同じ額の方が何人いても全部を候補に出し、選ぶのは事務所（初めは✔︎を外す）
 *   ・請求額は渡した控え（0195）の「渡した時の額」。明細の合計を計算し直さない
 */
(function (root) {
  'use strict';

  var METHODS = { transfer: '振込', debit: '口座振替', cash: '現金' };
  var YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var RID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
  var MAX_AMT = 99999999;
  var CSV_MAX_ROWS = 5000;
  var MATCH_BEFORE = 7;       /* 渡した日の何日前からの入金を候補にするか（口座振替の引き落としが渡すより少し早い時のため） */
  var MATCH_AFTER = 180;      /* 渡した日の何日後までの入金を候補にするか */

  function str(v) { return (v === null || v === undefined) ? '' : String(v); }
  function isInt(v) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v; }
  function isAmt(v) { return isInt(v) && v >= 0 && v <= MAX_AMT; }
  function dayNum(s) {
    var m = DATE_RE.exec(str(s));
    if (!m) return null;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    var d = new Date(t);
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
    return Math.round(t / 86400000);
  }
  function isDate(s) { return dayNum(s) !== null; }
  function ymNum(ym) { var m = YM_RE.exec(str(ym)); return m ? (+m[1]) * 12 + (+m[2] - 1) : null; }
  function ymOf(n) { var y = Math.floor(n / 12), m = n % 12 + 1; return y + '-' + (m < 10 ? '0' : '') + m; }

  /* ── DB の答えを揃える ── */
  function normPay(p) {
    if (p === null || p === undefined) return null;
    if (typeof p !== 'object') return undefined;
    var due = p.due == null ? '' : str(p.due), paid = p.paid == null ? '' : str(p.paid);
    if ((due && !isDate(due)) || (paid && !isDate(paid))) return undefined;
    var method = p.method == null ? '' : str(p.method);
    if (method && !METHODS[method]) return undefined;
    var amount = p.amount == null ? null : p.amount;
    if (amount !== null && !isAmt(amount)) return undefined;
    if (paid && (!method || amount === null)) return undefined;
    return { due: due, paid: paid, method: method, amount: amount, src: str(p.src) === 'csv' ? 'csv' : 'hand', by: str(p.by).slice(0, 60) };
  }
  function normList(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || !Array.isArray(d.invoices)) return null;
    var out = { invoices: [], orphans: [], due: [], bad: 0 }, seen = Object.create(null);
    d.invoices.forEach(function (r) {
      if (!r || typeof r !== 'object' || !YM_RE.test(str(r.ym)) || !RID_RE.test(str(r.resident)) || !isAmt(r.billed)) { out.bad++; return; }
      var pay = normPay(r.pay);
      if (pay === undefined) { out.bad++; return; }
      var k = r.ym + '|' + r.resident;
      if (seen[k]) { out.bad++; return; }
      seen[k] = 1;
      out.invoices.push({ ym: str(r.ym), rid: str(r.resident), billed: r.billed,
        handedOn: isDate(r.handedOn) ? str(r.handedOn) : '', pay: pay });
    });
    (Array.isArray(d.orphans) ? d.orphans : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || !YM_RE.test(str(r.ym)) || !RID_RE.test(str(r.resident))) { out.bad++; return; }
      var pay = normPay(r.pay);
      if (!pay) { out.bad++; return; }
      out.orphans.push({ ym: str(r.ym), rid: str(r.resident), pay: pay });
    });
    if (Array.isArray(d.due)) {
      var okDue = d.due.length <= 500 && d.due.every(function (x) { return typeof x === 'string' && isDate(x); });
      out.due = okDue ? d.due.slice() : null;
    } else out.due = null;
    return out;
  }

  /* ── 1通の状態 ── */
  function status(inv, today) {
    var p = inv && inv.pay;
    if (p && p.paid) return (p.amount !== null && p.amount >= inv.billed) ? 'paid' : 'part';
    if (!p || !p.due) return 'nodue';
    var td = dayNum(today), dd = dayNum(p.due);
    if (td === null || dd === null) return 'nodue';
    return dd < td ? 'over' : 'wait';
  }
  function received(inv) { var p = inv && inv.pay; return (p && p.paid && p.amount !== null) ? p.amount : 0; }

  /* ── 月ごとの表 ── */
  function months(list, from, to, today) {
    var a = ymNum(from), b = ymNum(to);
    if (a === null || b === null || b < a) return null;
    var rows = [], idx = Object.create(null);
    for (var n = a; n <= b; n++) { idx[ymOf(n)] = rows.length; rows.push({ ym: ymOf(n), n: 0, billed: 0, received: 0, unpaid: 0, over: 0, orphan: 0 }); }
    var L = list || { invoices: [], orphans: [] };
    (L.invoices || []).forEach(function (inv) {
      var i = idx[inv.ym];
      if (i === undefined) return;
      var r = rows[i], got = received(inv);
      r.n += 1; r.billed += inv.billed; r.received += got;
      r.unpaid += Math.max(inv.billed - got, 0);
      if (status(inv, today) === 'over') r.over += 1;
    });
    (L.orphans || []).forEach(function (o) {
      var i = idx[o.ym];
      if (i === undefined || !o.pay || !o.pay.paid || o.pay.amount === null) return;
      rows[i].received += o.pay.amount; rows[i].orphan += 1;
    });
    var total = { ym: '', n: 0, billed: 0, received: 0, unpaid: 0, over: 0, orphan: 0 };
    rows.forEach(function (r) { ['n', 'billed', 'received', 'unpaid', 'over', 'orphan'].forEach(function (k) { total[k] += r[k]; }); });
    return { rows: rows.reverse(), total: total };    /* 新しい月を上に */
  }
  function overdue(list, today) {
    return ((list && list.invoices) || []).filter(function (inv) { return status(inv, today) === 'over'; })
      .sort(function (x, y) { return x.pay.due < y.pay.due ? -1 : x.pay.due > y.pay.due ? 1 : (x.ym < y.ym ? -1 : x.ym > y.ym ? 1 : (x.rid < y.rid ? -1 : 1)); });
  }

  /* ── メニューの札の控え（index.html の dueText の sup と同じ形）── */
  function menuDue(due, today) {
    if (!isDate(today) || !Array.isArray(due) || due.length > 500) return null;
    for (var i = 0; i < due.length; i++) if (typeof due[i] !== 'string' || !isDate(due[i])) return null;
    return { v: 1, at: str(today), sup: true, due: due.slice().sort() };
  }

  /* ── 記録の前の確かめ（0216 の sup_payment_put と同じ規則）── */
  function checkPay(o, today) {
    if (!o || typeof o !== 'object') return 'bad';
    if (!YM_RE.test(str(o.ym))) return 'badym';
    if (!RID_RE.test(str(o.rid))) return 'badresident';
    var td = dayNum(today);
    if (td === null) return 'bad';
    var lo = dayNum('2020-01-01');
    if (o.due) { var dd = dayNum(o.due); if (dd === null || dd < lo || dd > td + 400) return 'baddue'; }
    if (o.paid) { var pd = dayNum(o.paid); if (pd === null || pd < lo || pd > td + 1) return 'badpaid'; }
    if ((o.method && !METHODS[o.method]) || (o.paid && !o.method)) return 'badmethod';
    if ((o.amount !== null && o.amount !== undefined && o.amount !== '' && !isAmt(o.amount)) ||
        (o.paid && !isAmt(o.amount))) return 'badamount';
    if (o.src !== 'hand' && o.src !== 'csv') return 'badsrc';
    return '';
  }

  /* ── CSV ── */
  function decode(bytes, decoder) {
    var u = '';
    try { u = decoder('utf-8').decode(bytes); } catch (e) { u = ''; }
    if (u && u.indexOf('�') < 0) return { text: u.replace(/^﻿/, ''), enc: 'UTF-8' };
    try { return { text: decoder('shift_jis').decode(bytes), enc: 'Shift_JIS' }; } catch (e) { return { text: u, enc: 'UTF-8' }; }
  }
  function parseCsv(text) {
    var rows = [], row = [], f = '', q = false, i, ch, s = str(text).replace(/^﻿/, '');
    for (i = 0; i < s.length; i++) {
      ch = s[i];
      if (q) { if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && s[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
        if (rows.length > CSV_MAX_ROWS + 1) return null;
      } else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    if (q) return null;
    return rows.filter(function (r) { return r.some(function (c) { return str(c).trim() !== ''; }); });
  }
  function nfkc(s) { s = str(s); try { s = s.normalize('NFKC'); } catch (e) { /* 古い端末はそのまま */ } return s.replace(/[\s　]+/g, '').trim(); }
  /* 見出しの語（一般の語だけ。どの語が freee の書き出しに出るかは実物で確かめていない＝見つからなければ画面で列を選ぶ） */
  var WORDS = {
    date: ['決済日', '入金日', '取引日', '日付', '年月日', '発生日', '振込日', '入出金日'],
    inAmt: ['入金額', '入金', '入金金額', '預入金額', 'お預り金額', '預り金額', '収入金額'],
    outAmt: ['出金額', '出金', '出金金額', '支払金額', 'お支払金額', '引出金額', '支出金額'],
    amount: ['金額', '取引金額', '決済金額', '税込金額'],
    dir: ['収支区分', '入出金', '入出金区分', '区分', '収支'],
    memo: ['摘要', '取引先', '内容', '取引内容', '備考', '振込依頼人', '振込依頼人名', '依頼人名', 'お取引内容', '明細']
  };
  function guessCols(header) {
    var hs = Array.isArray(header) ? header.map(nfkc) : [];
    var out = {};
    Object.keys(WORDS).forEach(function (k) {
      out[k] = -1;
      for (var w = 0; w < WORDS[k].length && out[k] < 0; w++) {
        for (var i = 0; i < hs.length; i++) if (hs[i] === WORDS[k][w]) { out[k] = i; break; }
      }
    });
    /* 同じ列を2つの欄に当てない（入金・出金の列があれば「金額」は使わない） */
    if (out.inAmt >= 0 && out.amount === out.inAmt) out.amount = -1;
    return out;
  }
  function dateOf(v) {
    var s = nfkc(v);
    var m = /^(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})日?$/.exec(s);
    if (!m) return '';
    var d = m[1] + '-' + (+m[2] < 10 ? '0' : '') + (+m[2]) + '-' + (+m[3] < 10 ? '0' : '') + (+m[3]);
    return isDate(d) ? d : '';
  }
  function amtOf(v) {
    var s = nfkc(v).replace(/[,円¥\\]/g, '');
    if (s === '' || s === '-') return 0;
    if (!/^[-+]?\d+(\.0+)?$/.test(s)) return null;
    var n = Math.round(Number(s));
    return isFinite(n) ? n : null;
  }
  var DIR_IN = /^(収入|入金|入|預入|お預り)$/, DIR_OUT = /^(支出|出金|出|支払|お支払|引出)$/;
  /* cols: {date, amount, inAmt, outAmt, dir, memo}（-1 は無い）。見出しは table[0]。
     戻り値 {ok, rows:[{i, date, amount, memo}], skip:{out, zero, bad}, reason} */
  function csvRows(table, cols) {
    if (!Array.isArray(table) || table.length < 2) return { ok: false, reason: 'empty', rows: [], skip: { out: 0, zero: 0, bad: 0 } };
    var c = cols || {};
    if (!(c.date >= 0) || !(c.inAmt >= 0 || c.amount >= 0)) return { ok: false, reason: 'nocol', rows: [], skip: { out: 0, zero: 0, bad: 0 } };
    var rows = [], skip = { out: 0, zero: 0, bad: 0 };
    for (var i = 1; i < table.length; i++) {
      var r = table[i] || [];
      var date = dateOf(r[c.date]);
      var amt;
      if (c.inAmt >= 0) {
        amt = amtOf(r[c.inAmt]);
        if (amt === 0 && c.outAmt >= 0 && amtOf(r[c.outAmt])) { skip.out++; continue; }
      } else {
        amt = amtOf(r[c.amount]);
        if (c.dir >= 0) {
          var dv = nfkc(r[c.dir]);
          if (DIR_OUT.test(dv)) { skip.out++; continue; }
          if (!DIR_IN.test(dv)) { skip.bad++; continue; }
        }
      }
      if (amt === null || !date) { skip.bad++; continue; }
      if (amt < 0) { skip.out++; continue; }
      if (amt === 0) { skip.zero++; continue; }
      if (amt > MAX_AMT) { skip.bad++; continue; }
      rows.push({ i: i, date: date, amount: amt, memo: c.memo >= 0 ? str(r[c.memo]).replace(/[\r\n]+/g, ' ').trim().slice(0, 80) : '' });
    }
    return { ok: true, rows: rows, skip: skip };
  }
  /* CSV の1行ごとの候補: 入金を確かめていない請求書のうち、請求額が同じで、入金の日が渡した日の7日前〜180日後に入るもの。
     近い順（予定日があれば予定日、無ければ渡した日からの日数）。候補が無い行も返す（画面で「当てられる請求書がありません」と出す） */
  function match(rows, list, today) {
    var open = ((list && list.invoices) || []).filter(function (inv) { var s = status(inv, today); return s !== 'paid' && s !== 'part'; });
    return (Array.isArray(rows) ? rows : []).map(function (r) {
      var rd = dayNum(r.date), cands = [];
      open.forEach(function (inv) {
        if (inv.billed !== r.amount || rd === null) return;
        var hd = dayNum(inv.handedOn);
        if (hd !== null && (rd < hd - MATCH_BEFORE || rd > hd + MATCH_AFTER)) return;
        var base = (inv.pay && inv.pay.due) ? dayNum(inv.pay.due) : hd;
        cands.push({ ym: inv.ym, rid: inv.rid, billed: inv.billed, gap: base === null ? 9999 : Math.abs(rd - base) });
      });
      cands.sort(function (a, b) { return a.gap - b.gap || (a.ym < b.ym ? -1 : a.ym > b.ym ? 1 : (a.rid < b.rid ? -1 : 1)); });
      return { row: r, cands: cands };
    });
  }
  /* picks: [{i（CSV の行）, ym, rid}]。同じ CSV の行を2件に、同じ請求書を2つの行に当てていれば止める */
  function checkPicks(picks) {
    var byRow = Object.create(null), byInv = Object.create(null), bad = [];
    (Array.isArray(picks) ? picks : []).forEach(function (p) {
      var k = p.ym + '|' + p.rid;
      if (byRow[p.i]) bad.push({ why: 'row', i: p.i });
      if (byInv[k]) bad.push({ why: 'inv', ym: p.ym, rid: p.rid });
      byRow[p.i] = 1; byInv[k] = 1;
    });
    return bad;
  }

  var api = { VERSION: '2026-12-13', METHODS: METHODS, normList: normList, status: status, months: months, overdue: overdue,
    menuDue: menuDue, checkPay: checkPay, decode: decode, parseCsv: parseCsv, guessCols: guessCols, csvRows: csvRows,
    match: match, checkPicks: checkPicks, dateOf: dateOf, amtOf: amtOf, ymNum: ymNum, ymOf: ymOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SupPayCalc = api;
})(typeof window !== 'undefined' ? window : this);
