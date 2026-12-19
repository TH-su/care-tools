/* payroll-freee-archive.js — 給与の画面（payroll.html）の「過去の明細（freee）」のタブ（2026-12-19 新設・設計 v2）
 * ════════════════════════════════════════════════════════════════
 * ・freee 人事労務で払った過去の給与明細・賞与明細の写しを、読むだけで見せる。画面の計算・下書き・確定・年の累計（payroll_ytd）にはつながない
 * ・payroll.js はタブの登録と呼び口だけ。描く物は html(ctx) が文字で返し（HTML を入れるのは payroll.js の put）、出来事は onClick / onChange / onInput で受ける
 * ・データベースの口は care-backend の統合（payroll_freee_slips_put・_months・_get・_person）だけ。関数の無い DB では
 *   「過去の明細はまだ使えません（データベースの準備中）」と出して何もしない
 * ・回の明細（_get）は監査の行が残るので、タブを開いただけでは読まず、回を押した時だけ読む（仮置き）
 * ・取り込み（_put）はアカウントの管理者だけ（ctx.isAcctAdmin）。ファイルは画面の中だけで読み、形を確かめ、p_dry で回ごとの
 *   「新しく入る・すでにある・中身が違う」を出してから「送る」で50件ずつ送る。途中で断られたら止めて件数を出す（選び直せば続きから・二重に入らない）
 * ・個人情報: 読んだ明細・取り込むファイルはこのファイルのメモリの中だけ。端末に残さない・console に出さない・ファイルを保存しない。
 *   10分で金額を隠す・鍵の画面・覆いの時は payroll.js が reset() を呼び、世代を上げてここで持つ物を全部捨てる。遅れて届いた答えは世代で捨てる
 * ★試験・見本は架空の職員と架空の金額だけ
 */
(function (root) {
  'use strict';
  var VERSION = 'freee-archive-2026-12-19';
  var MAX_FILE = 5 * 1024 * 1024, MAX_ROWS = 5000, CHUNK = 50, MAX_DATA = 16 * 1024;
  var LIST_MAX = 80, NAME_MAX = 60, EMPNUM_MAX = 20, ITEM_NAME_MAX = 40, CALC_MAX = 20, REMARK_MAX = 500;
  var NODB = '過去の明細はまだ使えません（データベースの準備中）。';
  var S = fresh();
  function fresh() {
    return { gen: (S && S.gen) || 0, vgen: (S && S.vgen) || 0, months: null, mErr: null, mLoading: false, nodb: false, year: null, sel: null, rows: null, rErr: null, rLoading: false,
      open: {}, q: '', person: null, imp: null };
  }

  /* ── 形の確かめ（受け取った値は信じない・原則10） ── */
  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  function int(v) { var n = Number(v); return isFinite(n) ? Math.round(n) : 0; }
  function isDate(v) {
    if (typeof v !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v)) return false;
    var t = new Date(v + 'T00:00:00Z'); return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v;
  }
  function isKind(v) { return v === 'salary' || v === 'bonus'; }
  function isEmpId(v) { return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 9007199254740991; }
  function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
  function numOrNull(v) { return typeof v === 'number' && isFinite(v) ? v : null; }

  /* 月の一覧（payroll_freee_slips_months の months）。形の違う行は捨て、支給日の昇順にする */
  function normMonths(r) {
    return arr(r && r.months).filter(function (m) { return m && isKind(m.kind) && isDate(m.pay_date); }).map(function (m) {
      return { kind: m.kind, pay_date: m.pay_date, n: Math.max(0, int(m.n)), gross: int(m.gross), unfixed: Math.max(0, int(m.unfixed)) };
    }).sort(function (a, b) { return a.pay_date < b.pay_date ? -1 : a.pay_date > b.pay_date ? 1 : a.kind < b.kind ? 1 : a.kind > b.kind ? -1 : 0; });
  }
  function lines(v, withTime, withCode) {
    return arr(v).slice(0, LIST_MAX).filter(function (x) { return x && typeof x === 'object'; }).map(function (x) {
      var o = { name: str(x.name, ITEM_NAME_MAX), amount: numOrNull(x.amount) };
      if (withTime) o.time = numOrNull(x.time);
      if (withCode) o.code = typeof x.code === 'string' ? x.code.slice(0, ITEM_NAME_MAX) : '';
      return o;
    });
  }
  /* 1人の明細（data）を画面で使う形にする */
  function normSlip(emp_id, d) {
    d = obj(d);
    return { emp_id: emp_id, name: str(d.name, NAME_MAX), emp_num: str(d.emp_num, EMPNUM_MAX), fixed: d.fixed !== false,
      start_date: isDate(d.start_date) ? d.start_date : null, closing_date: isDate(d.closing_date) ? d.closing_date : null,
      gross: int(d.gross), taxable: int(d.taxable), deduct: int(d.deduct), net: int(d.net), transfer: int(d.transfer),
      payments: lines(d.payments), deductions: lines(d.deductions), employer: lines(d.employer), attendances: lines(d.attendances, true), overtime: lines(d.overtime, true, true),
      remark: typeof d.remark === 'string' ? d.remark.slice(0, REMARK_MAX) : '' };
  }
  /* 回の明細（payroll_freee_slips_get の rows）。従業員番号の順（無い人は後ろ・同じなら id の順） */
  function normRows(r) {
    var seen = {};
    return arr(r && r.rows).filter(function (x) { if (!x || !isEmpId(x.emp_id) || seen[x.emp_id]) return false; seen[x.emp_id] = 1; return true; })
      .map(function (x) { return normSlip(x.emp_id, x.data); }).sort(byNum);
  }
  function byNum(a, b) {
    var x = a.emp_num, y = b.emp_num;
    if (x && !y) return -1; if (!x && y) return 1;
    if (x !== y) return x < y ? -1 : 1;
    return a.emp_id - b.emp_id;
  }
  /* 人で見る（payroll_freee_slips_person の rows）。支給日の昇順 */
  function normPerson(r) {
    return arr(r && r.rows).filter(function (x) { return x && isKind(x.kind) && isDate(x.pay_date); }).map(function (x) {
      return { kind: x.kind, pay_date: x.pay_date, name: str(x.name, NAME_MAX), emp_num: str(x.emp_num, EMPNUM_MAX), fixed: x.fixed !== false, gross: int(x.gross), deduct: int(x.deduct), net: int(x.net) };
    }).sort(function (a, b) { return a.pay_date < b.pay_date ? -1 : a.pay_date > b.pay_date ? 1 : 0; });
  }
  function totalsOf(rows) {
    var t = { n: 0, gross: 0, deduct: 0, net: 0, unfixed: 0 };
    arr(rows).forEach(function (r) { t.n++; t.gross += int(r.gross); t.deduct += int(r.deduct); t.net += int(r.net); if (r.fixed === false) t.unfixed++; });
    return t;
  }
  /* 探す: 氏名・従業員番号の一部（空白は無視・大文字小文字を区別しない）。打った文字はメモリだけ */
  function normQ(q) { return String(q == null ? '' : q).replace(/[\s　]+/g, '').toLowerCase(); }
  function hitQ(r, q) { q = normQ(q); if (!q) return true; return normQ(String(r.name || '') + ' ' + String(r.emp_num || '')).indexOf(q) >= 0; }
  function filterRows(rows, q) { return arr(rows).filter(function (r) { return hitQ(r, q); }); }

  /* ── 回の名前 ── */
  function yearsOf(months) { var y = {}; arr(months).forEach(function (m) { y[m.pay_date.slice(0, 4)] = 1; }); return Object.keys(y).map(Number).sort(function (a, b) { return b - a; }); }
  function md(d) { return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)); }
  function jdate(d) { return isDate(d) ? d.slice(0, 4) + '年' + (+d.slice(5, 7)) + '月' + (+d.slice(8, 10)) + '日' : ''; }
  /* その年の回のボタンの名前: 給与は支給月（同じ月に給与の回が2つある時だけ M/D）・賞与は「賞与 M/D」 */
  function roundsOfYear(months, year) {
    var list = arr(months).filter(function (m) { return +m.pay_date.slice(0, 4) === year; }), perMonth = {};
    list.forEach(function (m) { if (m.kind === 'salary') { var k = m.pay_date.slice(0, 7); perMonth[k] = (perMonth[k] || 0) + 1; } });
    return list.map(function (m) {
      var label = m.kind === 'bonus' ? '賞与 ' + md(m.pay_date) : perMonth[m.pay_date.slice(0, 7)] > 1 ? md(m.pay_date) + ' 支給' : (+m.pay_date.slice(5, 7)) + '月';
      return { kind: m.kind, pay_date: m.pay_date, label: label, n: m.n, gross: m.gross, unfixed: m.unfixed };
    });
  }
  function roundTitle(kind, pd) { return kind === 'bonus' ? pd.slice(0, 4) + '年 賞与（支給日 ' + jdate(pd) + '）' : pd.slice(0, 4) + '年' + (+pd.slice(5, 7)) + '月支給の給与（支給日 ' + jdate(pd) + '）'; }
  function roundShort(kind, pd) { return kind === 'bonus' ? pd.slice(0, 4) + '年 賞与 ' + md(pd) : pd.slice(0, 4) + '年' + (+pd.slice(5, 7)) + '月 給与'; }
  function key(kind, pd, emp_id) { return kind + '|' + pd + '|' + emp_id; }

  /* ── 取り込むファイルの形（{"v":1,"made_at":"…","rows":[{kind,pay_date,emp_id,data}]}）。DB の白い一覧と同じ鍵だけを通す ── */
  var DATA_KEYS = ['name', 'emp_num', 'fixed', 'start_date', 'closing_date', 'pay_calc_type', 'gross', 'taxable', 'deduct', 'net', 'transfer',
    'payments', 'deductions', 'employer', 'attendances', 'overtime', 'remark'];
  var LIST_KEYS = { payments: ['name', 'amount'], deductions: ['name', 'amount'], employer: ['name', 'amount'], attendances: ['name', 'amount', 'time'], overtime: ['name', 'amount', 'time', 'code'] };
  var YEN_KEYS = ['gross', 'taxable', 'deduct', 'net', 'transfer'];
  /* 画面で確かめる必須の鍵（仮置き・最後に決めるのは DB の形の確かめ） */
  var NEED_KEYS = ['name', 'fixed', 'gross', 'deduct', 'net'];
  function utf8Len(s) { var n = 0; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else if (c >= 0xD800 && c <= 0xDBFF) { n += 4; i++; } else n += 3; } return n; }
  /* jsonb の文字の形（"鍵": 値, …）の大きさの目安。DB の数え方（data::text）と鍵の並びは違うが長さは同じになる */
  function pgText(v) {
    if (Array.isArray(v)) return '[' + v.map(pgText).join(', ') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).map(function (k) { return JSON.stringify(k) + ': ' + pgText(v[k]); }).join(', ') + '}';
    return JSON.stringify(v);
  }
  function dataErr(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return '明細の中身がありません';
    var ks = Object.keys(d);
    for (var i = 0; i < ks.length; i++) if (DATA_KEYS.indexOf(ks[i]) < 0) return '知らない項目があります（' + ks[i].slice(0, 20) + '）';
    for (i = 0; i < NEED_KEYS.length; i++) if (!(NEED_KEYS[i] in d)) return '必要な項目がありません（' + NEED_KEYS[i] + '）';
    if (typeof d.name !== 'string' || d.name.length > NAME_MAX) return '氏名の形が違います';
    if ('emp_num' in d && !(typeof d.emp_num === 'string' && d.emp_num.length <= EMPNUM_MAX)) return '従業員番号の形が違います';
    if (typeof d.fixed !== 'boolean') return '確定の印の形が違います';
    if ('start_date' in d && !(d.start_date === null || isDate(d.start_date))) return '期間の初日の形が違います';
    if ('closing_date' in d && !(d.closing_date === null || isDate(d.closing_date))) return '締め日の形が違います';
    if ('pay_calc_type' in d && !(d.pay_calc_type === null || (typeof d.pay_calc_type === 'string' && d.pay_calc_type.length <= CALC_MAX))) return '給与の形態の形が違います';
    for (i = 0; i < YEN_KEYS.length; i++) { var k = YEN_KEYS[i]; if (k in d && !(typeof d[k] === 'number' && Number.isInteger(d[k]) && Math.abs(d[k]) <= 9999999999)) return '金額の形が違います（' + k + '）'; }
    for (var lk in LIST_KEYS) {
      if (!(lk in d)) continue;
      var l = d[lk];
      if (!Array.isArray(l) || l.length > LIST_MAX) return '行の一覧の形が違います（' + lk + '）';
      for (var j = 0; j < l.length; j++) {
        var x = l[j];
        if (!x || typeof x !== 'object' || Array.isArray(x)) return '行の形が違います（' + lk + '）';
        var xk = Object.keys(x);
        for (var m = 0; m < xk.length; m++) if (LIST_KEYS[lk].indexOf(xk[m]) < 0) return '行に知らない項目があります（' + lk + '）';
        if (typeof x.name !== 'string' || x.name.length > ITEM_NAME_MAX) return '行の名前の形が違います（' + lk + '）';
        if ('amount' in x && !(x.amount === null || (typeof x.amount === 'number' && isFinite(x.amount)))) return '行の金額の形が違います（' + lk + '）';
        if ('time' in x && !(x.time === null || (typeof x.time === 'number' && isFinite(x.time)))) return '行の時間の形が違います（' + lk + '）';
        if ('code' in x && !(x.code === null || (typeof x.code === 'string' && x.code.length <= ITEM_NAME_MAX))) return '行の印の形が違います（' + lk + '）';
      }
    }
    if ('remark' in d && !(d.remark === null || (typeof d.remark === 'string' && d.remark.length <= REMARK_MAX))) return '備考の形が違います';
    if (utf8Len(pgText(d)) > MAX_DATA) return '1件の明細が大きすぎます（16KB まで）';
    return '';
  }
  function rowErr(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return '行の形が違います';
    var ks = Object.keys(r);
    for (var i = 0; i < ks.length; i++) if (['kind', 'pay_date', 'emp_id', 'data'].indexOf(ks[i]) < 0) return '行に知らない項目があります（' + ks[i].slice(0, 20) + '）';
    if (!isKind(r.kind)) return '種類（給与・賞与）の形が違います';
    if (!isDate(r.pay_date)) return '支給日の形が違います';
    if (!isEmpId(r.emp_id)) return '従業員の番号（freee の内部の番号）の形が違います';
    return dataErr(r.data);
  }
  /* ファイルの文字を読んで確かめる。大きさ（5MB）はファイルを読む前に sizeOk で断る */
  function sizeOk(size) { return typeof size === 'number' && size >= 0 && size <= MAX_FILE; }
  function parseFile(text) {
    var o;
    try { o = JSON.parse(String(text == null ? '' : text).replace(/^﻿/, '')); } catch (_) { return { ok: false, err: 'ファイルを読めませんでした（JSON の形ではありません）。freee の明細を直したファイル（.json）か確かめてください。' }; }
    if (!o || typeof o !== 'object' || Array.isArray(o) || o.v !== 1) return { ok: false, err: 'ファイルの版が違います（この画面が読めるのは版 1 のファイルだけです）。' };
    if (!Array.isArray(o.rows)) return { ok: false, err: 'ファイルに明細の一覧がありません。' };
    if (!o.rows.length) return { ok: false, err: 'ファイルに明細が1件もありません。' };
    if (o.rows.length > MAX_ROWS) return { ok: false, err: '明細が多すぎます（' + MAX_ROWS + '件まで）。ファイルを分けてください。' };
    var bad = [], dup = [], seen = {}, rows = [];
    o.rows.forEach(function (r, i) {
      var e = rowErr(r);
      if (e) { bad.push({ at: i + 1, why: e }); return; }
      var k = key(r.kind, r.pay_date, r.emp_id);
      if (seen[k]) { dup.push({ at: i + 1, first: seen[k], kind: r.kind, pay_date: r.pay_date }); return; }
      seen[k] = i + 1;
      rows.push({ kind: r.kind, pay_date: r.pay_date, emp_id: r.emp_id, data: r.data });
    });
    if (bad.length || dup.length) return { ok: false, err: '形の違う明細があるため、読みませんでした（1件も送っていません）。', bad: bad.slice(0, 20), badN: bad.length, dup: dup.slice(0, 20), dupN: dup.length };
    return { ok: true, rows: rows, madeAt: typeof o.made_at === 'string' ? o.made_at.slice(0, 40) : '' };
  }
  /* 束に分ける（1回 50件まで） */
  function chunks(rows, n) { n = n || CHUNK; var out = []; for (var i = 0; i < arr(rows).length; i += n) out.push(rows.slice(i, i + n)); return out; }
  /* 回ごとの件数・総支給の合計（ファイルの中の値）。支給日の昇順 */
  function groupRounds(rows) {
    var by = {}, out = [];
    arr(rows).forEach(function (r) {
      var k = r.kind + '|' + r.pay_date;
      if (!by[k]) { by[k] = { kind: r.kind, pay_date: r.pay_date, n: 0, gross: 0, unfixed: 0, st: { 'new': 0, same: 0, diff: 0 } }; out.push(by[k]); }
      by[k].n++; by[k].gross += int(r.data && r.data.gross); if (r.data && r.data.fixed === false) by[k].unfixed++;
    });
    return out.sort(function (a, b) { return a.pay_date < b.pay_date ? -1 : a.pay_date > b.pay_date ? 1 : a.kind < b.kind ? 1 : -1; });
  }
  /* put の答えの rows（{kind,pay_date,emp_id,st}）を鍵ごとの状態にする（形の違う行は数えない） */
  function stOf(r) {
    var m = {};
    arr(r && r.rows).forEach(function (x) { if (x && isKind(x.kind) && isDate(x.pay_date) && isEmpId(x.emp_id) && (x.st === 'new' || x.st === 'same' || x.st === 'diff')) m[key(x.kind, x.pay_date, x.emp_id)] = x.st; });
    return m;
  }
  /* 回ごとに「新しく入る・すでにある・中身が違う」を数える（答えに無かった行は数えない＝確かめられなかった数として残す） */
  function tally(rows, stMap) {
    var g = groupRounds(rows), by = {}, t = { 'new': 0, same: 0, diff: 0, none: 0 }, diffs = [];
    g.forEach(function (x) { by[x.kind + '|' + x.pay_date] = x; });
    arr(rows).forEach(function (r) {
      var s = stMap[key(r.kind, r.pay_date, r.emp_id)], gx = by[r.kind + '|' + r.pay_date];
      if (!s) { t.none++; return; }
      t[s]++; gx.st[s]++;
      if (s === 'diff') diffs.push({ kind: r.kind, pay_date: r.pay_date, emp_id: r.emp_id, name: str(r.data && r.data.name, NAME_MAX), emp_num: str(r.data && r.data.emp_num, EMPNUM_MAX) });
    });
    return { rounds: g, total: t, diffs: diffs };
  }
  var PUT_NG = {
    notadmin: '取り込みはアカウントの管理者だけができます。',
    badshape: '送った明細の形が違うと断られました。ファイルを作り直してください。',
    dupkey: '同じ人・同じ回の明細が2つ入っていると断られました。ファイルを作り直してください。',
    toobig: '送る量が大きすぎると断られました。'
  };
  function putMsg(r) { var e = r && r.error; return PUT_NG[e] || 'うまくいきませんでした（' + String(e || 'ng').slice(0, 20) + '）。'; }
  /* 関数・表の無い DB: PostgREST の「関数が見つからない」（PGRST202）・Postgres の 42883、表の無い DB（42P01・PGRST205） */
  function noDb(e) { var c = e && e.code; return c === '42883' || c === 'PGRST202' || c === '42P01' || c === 'PGRST205'; }
  function isAuthErr(e) { return !!e && (e.code === '42501' || e.payroll === 'aal2' || /aal2|mfa/i.test(String(e.message || ''))); }
  function call(ctx, name, args) { return Promise.resolve().then(function () { return ctx.rpc(name, args); }); }

  /* ── 捨てる（10分で隠す・鍵の画面・覆い）。遅れて届いた答えは gen で捨てる ── */
  function reset() { var g = S.gen + 1, v = S.vgen + 1; S = fresh(); S.gen = g; S.vgen = v; }
  /* 読み直す（取り込みの結果は残さない・送っている途中は読み直さない） */
  function reload(ctx) {
    if (S.imp && S.imp.sending) return;
    var y = S.year, sel = S.sel;
    reset(); S.year = y;
    loadMonths(ctx);
    if (sel) pick(ctx, sel.kind, sel.pay_date);
    ctx.paint();
  }
  function live(ctx) { return typeof ctx.live === 'function' ? !!ctx.live() : true; }
  /* 失敗の受け: 権限（42501）と二段階のログインは給与の画面の fail に渡す（鍵・覆いに倒れる）。関数の無い DB は準備中の文 */
  function failTo(ctx, e, where) {
    if (noDb(e)) { S.nodb = true; ctx.paint(); return 'nodb'; }
    if (isAuthErr(e)) { if (ctx.fail) ctx.fail(e, where); return 'auth'; }
    if (ctx.note) ctx.note(where, e);
    return 'ng';
  }
  function netMsg(e) { return /failed to fetch|network|load failed|timeout/i.test(String((e && e.message) || e || '')) ? '通信できませんでした。電波・Wi-Fi を確かめてから「読み直す」を押してください。' : '読めませんでした。少し待ってから「読み直す」を押してください。'; }

  function loadMonths(ctx) {
    if (S.mLoading || S.nodb) return;
    var my = S.gen; S.mLoading = true; S.mErr = null;
    call(ctx, 'payroll_freee_slips_months', {}).then(function (r) {
      if (my !== S.gen) return;
      S.mLoading = false;
      if (!r || r.ok !== true) { S.months = null; S.mErr = '読めませんでした（' + String((r && r.error) || 'ng').slice(0, 20) + '）。「読み直す」を押してください。'; ctx.paint(); return; }
      S.months = normMonths(r);
      var ys = yearsOf(S.months);
      if (!ys.length) S.year = null; else if (S.year === null || ys.indexOf(S.year) < 0) S.year = ys[0];
      ctx.paint();
    }, function (e) {
      if (my !== S.gen) return;
      S.mLoading = false;
      var k = failTo(ctx, e, '過去の明細の一覧の読み込み');
      if (k === 'ng') { S.mErr = netMsg(e); ctx.paint(); }
    });
  }
  /* 回を選ぶ（その回の全員の明細を読む・監査の行が残る） */
  function pick(ctx, kind, pd) {
    if (!isKind(kind) || !isDate(pd)) return;
    var my = S.gen, v = ++S.vgen;
    S.sel = { kind: kind, pay_date: pd }; S.rows = null; S.rErr = null; S.rLoading = true; S.open = {}; S.person = null;
    ctx.paint();
    call(ctx, 'payroll_freee_slips_get', { p_kind: kind, p_pay_date: pd }).then(function (r) {
      if (my !== S.gen || v !== S.vgen) return;
      S.rLoading = false;
      if (!r || r.ok !== true) { S.rErr = '読めませんでした（' + String((r && r.error) || 'ng').slice(0, 20) + '）。'; ctx.paint(); return; }
      S.rows = normRows(r);
      ctx.paint();
    }, function (e) {
      if (my !== S.gen || v !== S.vgen) return;
      S.rLoading = false;
      var k = failTo(ctx, e, '過去の明細の回の読み込み');
      if (k === 'ng') { S.rErr = netMsg(e); ctx.paint(); }
    });
  }
  /* 人で見る（その人の全部の回の合計だけ・明細の行は読まない） */
  function person(ctx, emp_id) {
    if (!isEmpId(emp_id)) return;
    var r0 = arr(S.rows).filter(function (r) { return r.emp_id === emp_id; })[0];
    var my = S.gen, v = ++S.vgen;
    S.person = { emp_id: emp_id, name: r0 ? r0.name : '', emp_num: r0 ? r0.emp_num : '', rows: null, err: null, loading: true };
    ctx.paint();
    call(ctx, 'payroll_freee_slips_person', { p_emp_id: emp_id }).then(function (r) {
      if (my !== S.gen || v !== S.vgen || !S.person || S.person.emp_id !== emp_id) return;
      S.person.loading = false;
      if (!r || r.ok !== true) { S.person.err = '読めませんでした（' + String((r && r.error) || 'ng').slice(0, 20) + '）。'; ctx.paint(); return; }
      S.person.rows = normPerson(r);
      var last = S.person.rows[S.person.rows.length - 1];
      if (last && !S.person.name) { S.person.name = last.name; S.person.emp_num = last.emp_num; }
      ctx.paint();
    }, function (e) {
      if (my !== S.gen || v !== S.vgen || !S.person || S.person.emp_id !== emp_id) return;
      S.person.loading = false;
      var k = failTo(ctx, e, '過去の明細の人の読み込み');
      if (k === 'ng') { S.person.err = netMsg(e); ctx.paint(); }
    });
  }

  /* ── 取り込み（アカウントの管理者だけ） ── */
  function onFile(ctx, f) {
    if (!f || !ctx.isAcctAdmin || !ctx.isAcctAdmin()) return;
    if (S.imp && S.imp.sending) return;
    var name = String(f.name || '').slice(0, 80);
    if (!sizeOk(f.size)) { S.imp = { name: name, err: 'ファイルが大きすぎます（5MB まで）。読まずに断りました。' }; ctx.paint(); return; }
    var my = S.gen;
    S.imp = { name: name, reading: true }; ctx.paint();
    Promise.resolve().then(function () { return f.text(); }).then(function (text) {
      if (my !== S.gen) return;
      var p = parseFile(text);
      if (!p.ok) { S.imp = { name: name, err: p.err, bad: p.bad, badN: p.badN, dup: p.dup, dupN: p.dupN }; ctx.paint(); return; }
      S.imp = { name: name, rows: p.rows, madeAt: p.madeAt, dry: null, checking: true, sent: null };
      ctx.paint();
      return dryRun(ctx, my);
    }, function (e) {
      if (my !== S.gen) return;
      if (ctx.note) ctx.note('過去の明細のファイルを読む', e);
      S.imp = { name: name, err: 'ファイルを読めませんでした。もう一度選んでください。' }; ctx.paint();
    });
  }
  /* 書かずに確かめる（p_dry）。束ごとに送り、全部の答えがそろったら回ごとに数える */
  function dryRun(ctx, my) {
    var im = S.imp, list = chunks(im.rows), stMap = {}, i = 0;
    function next() {
      if (my !== S.gen || S.imp !== im) return null;
      if (i >= list.length) { im.checking = false; im.dry = tally(im.rows, stMap); ctx.paint(); return null; }
      var c = list[i++];
      return call(ctx, 'payroll_freee_slips_put', { p_rows: c, p_dry: true }).then(function (r) {
        if (my !== S.gen || S.imp !== im) return null;
        if (!r || r.ok !== true) { im.checking = false; im.dryErr = putMsg(r); ctx.paint(); return null; }
        var m = stOf(r); for (var k in m) stMap[k] = m[k];
        return next();
      }, function (e) {
        if (my !== S.gen || S.imp !== im) return null;
        im.checking = false;
        var k = failTo(ctx, e, '過去の明細の確かめ');
        if (k === 'nodb') { S.imp = null; return null; }
        if (k === 'ng') { im.dryErr = netMsg(e).replace('「読み直す」を押してください', 'もう一度ファイルを選んでください'); ctx.paint(); }
        return null;
      });
    }
    return next();
  }
  /* 送る（50件ずつ・足すだけ）。途中で断られたら止めて、何件まで送ったかを出す */
  function send(ctx, btn) {
    var im = S.imp;
    if (!im || !im.rows || !im.dry || im.sending || im.sent || !ctx.isAcctAdmin || !ctx.isAcctAdmin()) return;
    var my = S.gen, list = chunks(im.rows), i = 0, done = 0, got = { 'new': 0, same: 0, diff: 0 };
    im.sending = { done: 0, total: im.rows.length }; im.sendErr = null;
    ctx.paint();
    function stop(msg) { im.sending = null; im.sendErr = { msg: msg, done: done, total: im.rows.length, got: got }; ctx.paint(); }
    function next() {
      if (my !== S.gen || S.imp !== im) return null;
      if (i >= list.length) {
        im.sending = null; im.sent = { total: im.rows.length, got: got };
        S.months = null; S.mErr = null; loadMonths(ctx);
        if (S.sel) pick(ctx, S.sel.kind, S.sel.pay_date);
        ctx.paint(); return null;
      }
      var c = list[i++];
      return call(ctx, 'payroll_freee_slips_put', { p_rows: c, p_dry: false }).then(function (r) {
        if (my !== S.gen || S.imp !== im) return null;
        if (!r || r.ok !== true) { stop(putMsg(r)); return null; }
        got['new'] += Math.max(0, int(r.n_new)); got.same += Math.max(0, int(r.n_same)); got.diff += Math.max(0, int(r.n_diff));
        done += c.length; im.sending = { done: done, total: im.rows.length }; ctx.paint();
        return next();
      }, function (e) {
        if (my !== S.gen || S.imp !== im) return null;
        var k = failTo(ctx, e, '過去の明細の取り込み');
        if (k === 'nodb') { S.imp = null; return null; }
        stop(k === 'auth' ? 'ログインか権限を確かめられませんでした。' : /failed to fetch|network|load failed|timeout/i.test(String((e && e.message) || '')) ? '通信できませんでした。' : 'うまくいきませんでした。');
        return null;
      });
    }
    return next();
  }

  /* ── 描く（値は全部 esc を通してから組む） ── */
  function html(ctx) {
    var esc = ctx.esc;
    var h = '<div class="cd"><h2>過去の明細（freee）</h2><p class="help">freee 人事労務で払った明細の写しです（読むだけ）。この画面の計算・確定とは別の記録です。</p>';
    if (S.nodb) return h + '<div class="band warn" role="status">' + esc(NODB) + '</div></div>';
    if (!S.months && !S.mErr && !S.mLoading && live(ctx)) Promise.resolve().then(function () { if (!S.months && !S.mLoading && !S.mErr && live(ctx)) loadMonths(ctx); });
    if (S.mErr) return h + '<div class="band ng" role="alert">' + esc(S.mErr) + '</div><button type="button" class="btn" data-act="fz-reload">もう一度読む</button></div>' + importHtml(ctx);
    if (!S.months) return h + '<div aria-busy="true"><span class="skel w8"></span><span class="skel w6"></span><span class="skel w4"></span></div></div>';
    if (!S.months.length) return h + '<p class="empty">過去の明細はまだありません。</p></div>' + importHtml(ctx);
    h += pickerHtml(ctx) + '</div>';
    h += S.person ? personHtml(ctx) : roundHtml(ctx);
    return h + importHtml(ctx);
  }
  function pickerHtml(ctx) {
    var esc = ctx.esc, ys = yearsOf(S.months), year = S.year;
    var h = '<div class="row"><label for="fz-year">年</label><select id="fz-year">' + ys.map(function (y) { return '<option value="' + esc(y) + '"' + (y === year ? ' selected' : '') + '>' + esc(y) + '年</option>'; }).join('') + '</select></div>';   /* 読み直すは画面の頭の「読み直す」（payroll.js が reload を呼ぶ）。カードに二重に置かない */
    var rs = roundsOfYear(S.months, year);
    h += '<div class="row" role="group" aria-label="' + esc(year + '年の回') + '">' + rs.map(function (r) {
      var on = !!(S.sel && S.sel.kind === r.kind && S.sel.pay_date === r.pay_date);
      return '<button type="button" class="btn' + (on ? ' pri' : '') + '" data-act="fz-pick" data-kind="' + esc(r.kind) + '" data-pd="' + esc(r.pay_date) + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(r.label) + '</button>';
    }).join('') + '</div>';
    if (!S.sel) h += '<p class="help">見たい回を押してください（給与は支給した月・賞与は支給日）。</p>';
    return h;
  }
  function sumHtml(ctx, t) {
    var esc = ctx.esc, yen = ctx.yen;
    return '<div class="sumbar"><div>人数<b>' + esc(t.n) + ' 人</b></div><div>総支給<b>' + esc(yen(t.gross)) + ' 円</b></div><div>控除<b>' + esc(yen(t.deduct)) + ' 円</b></div><div>差引支給<b>' + esc(yen(t.net)) + ' 円</b></div></div>';
  }
  var UNFIXED = '<span class="tag warn">freee で未確定</span>';
  function roundHtml(ctx) {
    var esc = ctx.esc, yen = ctx.yen;
    if (!S.sel) return '';
    var h = '<div class="cd"><h2>' + esc(roundTitle(S.sel.kind, S.sel.pay_date)) + '</h2>';
    if (S.rLoading) return h + '<div aria-busy="true"><span class="skel w8"></span><span class="skel w6"></span></div></div>';
    if (S.rErr) return h + '<div class="band ng" role="alert">' + esc(S.rErr) + '</div><button type="button" class="btn" data-act="fz-repick">もう一度読む</button></div>';
    var rows = arr(S.rows);
    if (!rows.length) return h + '<p class="empty">この回の明細はありません。</p></div>';
    var t = totalsOf(rows), shown = filterRows(rows, S.q).length;
    h += sumHtml(ctx, t);
    if (t.unfixed) h += '<p class="help">' + UNFIXED + ' の明細は freee で確定の操作をしていないだけで、実際に払った記録です（' + esc(t.unfixed) + ' 人）。</p>';
    h += '<div class="row"><label for="fz-q">探す</label><input type="search" id="fz-q" placeholder="氏名・従業員番号" autocomplete="off" value="' + esc(S.q) + '">' +
      '<span class="help" id="fz-cnt" aria-live="polite">' + esc(shown + ' / ' + rows.length + ' 人') + '</span></div>';
    h += '<p class="empty" id="fz-none"' + (shown ? ' hidden' : '') + '>該当する人はいません。</p>';
    h += '<div class="tw"><table><thead><tr><th>従業員番号</th><th>氏名</th><th class="num">総支給（円）</th><th class="num">控除（円）</th><th class="num">差引支給（円）</th><th>内訳</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var hide = !hitQ(r, S.q), open = !!S.open[r.emp_id], hid = hide ? ' hidden' : '';
      h += '<tr data-fz-row="' + esc(r.emp_id) + '"' + hid + '><td class="nm">' + esc(r.emp_num || '—') + '</td>' +
        '<td class="nm"><button type="button" class="btn" data-act="fz-person" data-emp="' + esc(r.emp_id) + '" aria-label="' + esc((r.name || '名前なし') + ' を人で見る') + '">' + esc(r.name || '（名前なし）') + '</button>' + (r.fixed ? '' : ' ' + UNFIXED) + '</td>' +
        '<td class="num">' + esc(yen(r.gross)) + '</td><td class="num">' + esc(yen(r.deduct)) + '</td><td class="num">' + esc(yen(r.net)) + '</td>' +
        '<td class="nm"><button type="button" class="btn" data-act="fz-open" data-emp="' + esc(r.emp_id) + '" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="fz-d-' + esc(r.emp_id) + '">' + (open ? '閉じる' : '開く') + '</button></td></tr>';
      if (open) h += '<tr id="fz-d-' + esc(r.emp_id) + '" data-fz-det="' + esc(r.emp_id) + '"' + hid + '><td colspan="6">' + detailHtml(ctx, r) + '</td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }
  function amt(ctx, v, unit) { return v === null || v === undefined ? '—' : ctx.esc((unit ? ctx.yen(v) : Number(v).toLocaleString('ja-JP', { maximumFractionDigits: 2 }))); }
  /* mode: 'yen'（項目・金額）／'att'（勤怠: 項目・数・時間）／'ot'（残業: 項目・時間・金額。freee の残業の行の amount は円＝仮置き） */
  function linesHtml(ctx, title, list, mode) {
    var esc = ctx.esc;
    var h = '<div><h3 class="help">' + esc(title) + '</h3>';
    if (!list.length) return h + '<p class="help">なし</p></div>';
    var head = mode === 'att' ? '<th class="num">数</th><th class="num">時間</th>' : mode === 'ot' ? '<th class="num">時間</th><th class="num">金額（円）</th>' : '<th class="num">金額（円）</th>';
    h += '<table><thead><tr><th>項目</th>' + head + '</tr></thead><tbody>';
    list.forEach(function (x) {
      var cells = mode === 'att' ? '<td class="num">' + amt(ctx, x.amount) + '</td><td class="num">' + amt(ctx, x.time) + '</td>'
        : mode === 'ot' ? '<td class="num">' + amt(ctx, x.time) + '</td><td class="num">' + amt(ctx, x.amount, true) + '</td>' : '<td class="num">' + amt(ctx, x.amount, true) + '</td>';
      h += '<tr><td>' + esc(x.name) + '</td>' + cells + '</tr>';
    });
    return h + '</tbody></table></div>';
  }
  function detailHtml(ctx, r) {
    var esc = ctx.esc, yen = ctx.yen;
    var meta = [];
    if (r.start_date || r.closing_date) meta.push('期間 ' + (r.start_date ? jdate(r.start_date) : '') + '〜' + (r.closing_date ? jdate(r.closing_date) : ''));
    meta.push('課税の支給 ' + yen(r.taxable) + ' 円'); meta.push('振込 ' + yen(r.transfer) + ' 円');
    var h = '<p class="help">' + esc(meta.join('・')) + '</p><div class="split">' + linesHtml(ctx, '支給', r.payments) + linesHtml(ctx, '控除', r.deductions) + '</div>' +
      '<div class="split">' + linesHtml(ctx, '勤怠', r.attendances, 'att') + linesHtml(ctx, '残業', r.overtime, 'ot') + '</div>' +
      '<div class="split">' + linesHtml(ctx, '会社負担', r.employer) + '</div>';
    if (r.remark) h += '<p class="help">備考: ' + esc(r.remark) + '</p>';
    return h;
  }
  function personHtml(ctx) {
    var esc = ctx.esc, yen = ctx.yen, p = S.person;
    var h = '<div class="cd"><div class="row"><button type="button" class="btn" data-act="fz-back">← 回の一覧へ戻る</button></div><h2>' + esc((p.name || '（名前なし）') + (p.emp_num ? '（' + p.emp_num + '）' : '') + ' の過去の明細') + '</h2>';
    if (p.loading) return h + '<div aria-busy="true"><span class="skel w8"></span><span class="skel w6"></span></div></div>';
    if (p.err) return h + '<div class="band ng" role="alert">' + esc(p.err) + '</div><button type="button" class="btn" data-act="fz-reperson">もう一度読む</button></div>';
    var rows = arr(p.rows);
    if (!rows.length) return h + '<p class="empty">この人の明細はありません。</p></div>';
    h += '<p class="help">' + esc(rows.length + ' 回分（支給日の順）') + '</p><div class="tw"><table><thead><tr><th>回</th><th>支給日</th><th class="num">総支給（円）</th><th class="num">控除（円）</th><th class="num">差引支給（円）</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr><td class="nm">' + esc(roundShort(r.kind, r.pay_date)) + (r.fixed ? '' : ' ' + UNFIXED) + '</td><td class="nm">' + esc(jdate(r.pay_date)) + '</td><td class="num">' + esc(yen(r.gross)) + '</td><td class="num">' + esc(yen(r.deduct)) + '</td><td class="num">' + esc(yen(r.net)) + '</td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }
  function fileSlot(ctx, id) {
    if (typeof ctx.fileSlot === 'function') return ctx.fileSlot(id, false, true, '.json,application/json');
    return '<input type="file" id="' + ctx.esc(id) + '" accept=".json,application/json" style="max-width:100%">';
  }
  function kindText(k) { return k === 'bonus' ? '賞与' : '給与'; }
  function importHtml(ctx) {
    if (!ctx.isAcctAdmin || !ctx.isAcctAdmin()) return '';
    var esc = ctx.esc, yen = ctx.yen, im = S.imp;
    var h = '<div class="cd"><h2>freee の明細のファイルを取り込む（アカウントの管理者だけ）</h2>' +
      '<p class="help">freee の明細を直したファイル（.json・5MB まで）を選びます。画面の中だけで読み、回ごとに「新しく入る・すでにある・中身が違う」を確かめてから「送る」を押すと入ります。すでにある明細は書き換えず、中身が違う明細は入れません。ファイルはどこにも保存しません。</p>' +
      '<div class="row"><label for="fz-file">ファイル</label>' + fileSlot(ctx, 'fz-file') + '</div>';
    if (!im) return h + '</div>';
    if (im.reading) return h + '<p class="help" role="status">' + esc(im.name) + ' を読んでいます…</p></div>';
    if (im.err) {
      h += '<div class="band ng" role="alert"><b>' + esc(im.name) + '：' + esc(im.err) + '</b>';
      if (arr(im.bad).length) h += '<ul>' + im.bad.map(function (b) { return '<li>' + esc(b.at + ' 件目：' + b.why) + '</li>'; }).join('') + '</ul>' + (im.badN > im.bad.length ? '<p>' + esc('ほか ' + (im.badN - im.bad.length) + ' 件') + '</p>' : '');
      if (arr(im.dup).length) h += '<p>同じ人・同じ回の明細が2つあります。</p><ul>' + im.dup.map(function (d) { return '<li>' + esc(d.at + ' 件目（' + d.first + ' 件目と同じ・' + kindText(d.kind) + ' ' + d.pay_date + '）') + '</li>'; }).join('') + '</ul>' + (im.dupN > im.dup.length ? '<p>' + esc('ほか ' + (im.dupN - im.dup.length) + ' 件') + '</p>' : '');
      return h + '</div></div>';
    }
    h += '<p class="help">' + esc(im.name + '・' + im.rows.length + ' 件' + (im.madeAt ? '（作った日時 ' + im.madeAt + '）' : '')) + '</p>';
    if (im.checking) return h + '<p class="help" role="status">データベースにある明細と比べています…</p></div>';
    if (im.dryErr) return h + '<div class="band ng" role="alert">' + esc('確かめられませんでした：' + im.dryErr) + '</div><button type="button" class="btn" data-act="fz-imp-cancel">やめる</button></div>';
    var d = im.dry; if (!d) return h + '</div>';
    h += '<div class="tw"><table><thead><tr><th>回</th><th class="num">件数</th><th class="num">総支給の合計（円）</th><th class="num">新しく入る</th><th class="num">すでにある</th><th class="num">中身が違う</th></tr></thead><tbody>';
    d.rounds.forEach(function (g) {
      h += '<tr><td class="nm">' + esc(roundShort(g.kind, g.pay_date)) + (g.unfixed ? ' <span class="tag warn">' + esc('freee で未確定 ' + g.unfixed) + '</span>' : '') + '</td><td class="num">' + esc(g.n) + '</td><td class="num">' + esc(yen(g.gross)) + '</td>' +
        '<td class="num">' + esc(g.st['new']) + '</td><td class="num">' + esc(g.st.same) + '</td><td class="num">' + (g.st.diff ? '<b>' + esc(g.st.diff) + '</b>' : '0') + '</td></tr>';
    });
    h += '</tbody></table></div>';
    var t = d.total;
    h += '<p>' + esc('合計 ' + im.rows.length + ' 件：新しく入る ' + t['new'] + ' 件・すでにある ' + t.same + ' 件・中身が違う ' + t.diff + ' 件' + (t.none ? '・確かめられなかった ' + t.none + ' 件' : '')) + '</p>';
    if (d.diffs.length) h += '<div class="band warn" role="status"><b>中身が違う明細（入れません・書き換えません）</b><ul>' + d.diffs.slice(0, 50).map(function (x) { return '<li>' + esc(roundShort(x.kind, x.pay_date) + '・' + (x.emp_num || '番号なし') + '・' + (x.name || '名前なし')) + '</li>'; }).join('') + '</ul>' + (d.diffs.length > 50 ? esc('ほか ' + (d.diffs.length - 50) + ' 件') : '') + '</div>';
    if (im.sent) {
      var g = im.sent.got;
      return h + '<div class="band ok" role="status">' + esc('送りました。新しく入った ' + g['new'] + ' 件・すでにあった ' + g.same + ' 件・中身が違うため入れなかった ' + g.diff + ' 件。') + '</div><button type="button" class="btn" data-act="fz-imp-cancel">閉じる</button></div>';
    }
    if (im.sendErr) {
      var se = im.sendErr;
      h += '<div class="band ng" role="alert"><b>' + esc('途中で止めました：' + se.msg) + '</b><p>' + esc('送り終えたのは ' + se.total + ' 件のうち ' + se.done + ' 件まで（新しく入った ' + se.got['new'] + ' 件）。残り ' + (se.total - se.done) + ' 件は送っていません。') + '</p>もう一度同じファイルを選ぶと、入っていない分から続けます（入った分は二重に入りません）。</div>';
      return h + '<button type="button" class="btn" data-act="fz-imp-cancel">閉じる</button></div>';
    }
    if (im.sending) return h + '<p class="help" role="status">' + esc('送っています… ' + im.sending.done + ' / ' + im.sending.total + ' 件') + '</p></div>';
    var can = t['new'] > 0;
    return h + '<div class="row"><button type="button" class="btn pri" data-act="fz-imp-go"' + (can ? '' : ' disabled') + '>' + esc(can ? '送る（新しく入る ' + t['new'] + ' 件）' : '新しく入る明細はありません') + '</button><button type="button" class="btn" data-act="fz-imp-cancel">やめる</button></div></div>';
  }

  /* ── 出来事 ── */
  function onClick(ctx, act, b) {
    if (act === 'fz-reload') reload(ctx);
    else if (act === 'fz-pick') pick(ctx, b.getAttribute('data-kind'), b.getAttribute('data-pd'));
    else if (act === 'fz-repick') { if (S.sel) pick(ctx, S.sel.kind, S.sel.pay_date); }
    else if (act === 'fz-open') { var id = +b.getAttribute('data-emp'); if (isEmpId(id)) { if (S.open[id]) delete S.open[id]; else S.open[id] = true; ctx.paint(); var nb = typeof document !== 'undefined' && document.querySelector('[data-act="fz-open"][data-emp="' + id + '"]'); if (nb) nb.focus(); } }
    else if (act === 'fz-person') person(ctx, +b.getAttribute('data-emp'));
    else if (act === 'fz-reperson') { if (S.person) person(ctx, S.person.emp_id); }
    else if (act === 'fz-back') { S.vgen++; S.person = null; ctx.paint(); }
    else if (act === 'fz-imp-go') send(ctx, b);
    else if (act === 'fz-imp-cancel') { if (!(S.imp && S.imp.sending)) { S.imp = null; ctx.paint(); } }
    else return false;
    return true;
  }
  function onChange(ctx, t) {
    var id = t && t.id;
    if (id === 'fz-year') { var y = +t.value; if (y >= 2000 && y <= 2100 && y !== S.year) { S.vgen++; S.year = y; S.sel = null; S.rows = null; S.rErr = null; S.rLoading = false; S.open = {}; S.person = null; S.q = ''; ctx.paint(); } }
    else if (id === 'fz-file') { var f = t.files && t.files[0]; t.value = ''; onFile(ctx, f); }
    else return false;
    return true;
  }
  /* 探す欄: 描き直さず、行の hidden だけを替える（打っている欄の手元とかな漢字の変換を崩さない） */
  function onInput(ctx, t) {
    if (!t || t.id !== 'fz-q') return false;
    S.q = String(t.value || '').slice(0, 60);
    if (typeof document === 'undefined') return true;
    var rows = arr(S.rows), shown = 0;
    rows.forEach(function (r) {
      var hit = hitQ(r, S.q); if (hit) shown++;
      var tr = document.querySelector('tr[data-fz-row="' + r.emp_id + '"]'); if (tr) tr.hidden = !hit;
      var td = document.querySelector('tr[data-fz-det="' + r.emp_id + '"]'); if (td) td.hidden = !hit;
    });
    var c = document.getElementById('fz-cnt'); if (c) c.textContent = shown + ' / ' + rows.length + ' 人';
    var n = document.getElementById('fz-none'); if (n) n.hidden = shown > 0;
    return true;
  }
  function busy() { return !!(S.imp && S.imp.sending); }

  var api = { VERSION: VERSION, html: html, onClick: onClick, onChange: onChange, onInput: onInput, reset: reset, reload: reload, busy: busy, NODB: NODB,
    _test: { state: function () { return S; }, normMonths: normMonths, normRows: normRows, normSlip: normSlip, normPerson: normPerson, totalsOf: totalsOf, filterRows: filterRows, hitQ: hitQ,
      yearsOf: yearsOf, roundsOfYear: roundsOfYear, roundTitle: roundTitle, parseFile: parseFile, sizeOk: sizeOk, rowErr: rowErr, dataErr: dataErr, chunks: chunks, groupRounds: groupRounds,
      stOf: stOf, tally: tally, noDb: noDb, pgText: pgText, utf8Len: utf8Len, CHUNK: CHUNK, MAX_FILE: MAX_FILE, MAX_ROWS: MAX_ROWS } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PayrollFreeeArchive = api;
})(typeof window !== 'undefined' ? window : null);
