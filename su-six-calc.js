/*
 * su-six-calc.js — メニューの上の「今日の数字」6つの数え方（純関数・2026-12-25・6つの中身と文と順は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 画面に触らない・通信しない・端末に書かない。描くのと読むのは su-six.js。
 * ・控え（端末に件数と日付だけを残した物）は、形が1つでも違えば null（出さない側）にする。
 * ・勤務表の記号の読み方は、ケアログの src/lib/shiftDuty.ts（＝シフト作成アプリの parseCell）と同じにする。
 *   実績にその人・その日の欄が1つでもあれば実績、無ければ予定。勤務か夜勤入りを含めば出勤。夜勤明けだけの人は数えない。
 */
(function () {
  'use strict';
  var DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  function num(n) { return typeof n === 'number' && isFinite(n) && n >= 0 && n <= 9999 && Math.floor(n) === n; }
  function md(at) { return Number(at.slice(5, 7)) + '/' + Number(at.slice(8, 10)); }
  function days(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
  function parse(raw) { try { var o = JSON.parse(raw); return o && typeof o === 'object' && o.v === 1 && DAY.test(o.at) && num(o.n) ? o : null; } catch (e) { return null; } }

  /* 要注意の方（ケアログの「今日の要注意」が数えた今日の数だけ） */
  function alerts(raw, today) {
    var o = parse(raw);
    if (!o || o.at !== today || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(o.hm)) return null;
    return { n: o.n, sub: (num(o.d) && o.d > 0 ? '危険 ' + o.d + '・' : '') + o.hm };
  }
  /* 在庫が少ない品（消耗品管理が数えた数・30日前まで） */
  function stock(raw, today) {
    var o = parse(raw);
    if (!o || days(o.at, today) < 0 || days(o.at, today) > 30) return null;
    return { n: o.n, sub: o.at === today ? '今日の時点' : md(o.at) + ' 時点' };
  }
  /* 今月の体重がまだの方（体重管理が数えた今月の数だけ） */
  function weight(raw, today) {
    var o = parse(raw);
    if (!o || o.ym !== today.slice(0, 7) || o.at.slice(0, 7) !== o.ym || o.at > today) return null;
    return { n: o.n, sub: o.at === today ? '今日の時点' : md(o.at) + ' 時点' };
  }
  /* 今日のデイの利用（共通 DB の daycare_plan の答え）。入院中の方は数えない。0行は「予定を読めない」、番号の無い1行だけは「予定が無い」 */
  function daycare(rows) {
    if (!Array.isArray(rows) || !rows.length) return null;
    var seen = {}, n = 0, hosp = 0;
    rows.forEach(function (r) {
      if (!r || !r.sched_id) return;
      var k = r.resident_id != null ? 'r' + r.resident_id : 's' + r.sched_id;
      if (Object.prototype.hasOwnProperty.call(seen, k)) return;
      seen[k] = 1;
      if (r.hospitalized === true) hosp++; else n++;
    });
    return { n: n, sub: hosp ? '入院 ' + hosp + ' を除く' : '予定' };
  }

  /* ── 勤務表 ── */
  var DEF = [['早', 'work'], ['日1', 'work'], ['日2', 'work'], ['日3', 'work'], ['遅', 'work'], ['(21', 'nightIn'], ['(22', 'nightIn'], ['7)', 'nightOut'], ['8)', 'nightOut'],
    ['休', 'off'], ['希', 'off'], ['公', 'publicOff'], ['有', 'paidOff'], ['明', 'off']].map(function (x) { return { code: x[0], type: x[1] }; });
  var ALIAS = { '希休': '希', '有休': '有', '公休': '公', '希望休': '希', '有給': '有' };
  function norm(raw) {
    if (raw == null) return '';
    return String(raw).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/（/g, '(').replace(/）/g, ')').replace(/：/g, ':').replace(/[～〜−ー－―]/g, '-').replace(/[　 \t]/g, '');
  }
  function toMin(t) {
    var m = /^(\d{1,2})(?::(\d{2}))?$/.exec(t);
    if (!m) return null;
    var h = +m[1], mm = m[2] ? +m[2] : 0;
    return h > 30 || mm > 59 ? null : h * 60 + mm;
  }
  function find(syms, code) { for (var i = 0; i < syms.length; i++) if (syms[i] && !syms[i].disabled && norm(syms[i].code) === code) return syms[i]; return null; }
  /* 1つの欄が出勤（勤務か夜勤入りを含む）か */
  function onDuty(raw, syms) {
    var s = raw == null ? '' : String(raw).replace(/[/／][\s　]*同[\s　]*$/, '');
    var toks = s.split(/[\s　\t]+/).filter(Boolean);
    if (toks.length >= 2) return toks.some(function (t) { return onDuty(t, syms); });
    var c = norm(s);
    if (!c) return false;
    if (ALIAS[c]) c = ALIAS[c];
    var y = find(syms, c);
    if (y) return y.type === 'work' || y.type === 'nightIn';
    var m = /^(\d{1,2}(?::\d{2})?)-(\d{1,2}(?::\d{2})?)$/.exec(c);
    if (m) { var a = toMin(m[1]), b = toMin(m[2]); return a !== null && b !== null && b > a && b <= 1440; }
    var rest = c.replace(/^(\d{1,2}(?::\d{2})?)?\)/, '');
    return /^\(.*\((\d{1,2}(?::\d{2})?)$|^\((\d{1,2}(?::\d{2})?)$/.test(rest);
  }
  function visible(st, ym) {
    if (!st || typeof st.id !== 'string' || !st.id || st.active === false) return false;
    if (st.status === '休職' || st.status === '非表示' || st.status === '退職') return false;
    return !(st.retireMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(st.retireMonth) && ym > st.retireMonth);
  }
  function cellsOf(mon, id, d) {
    var out = [];
    if (!mon || typeof mon !== 'object') return out;
    function put(row) {
      if (!row || typeof row !== 'object') return;
      var v = row[String(d)]; if (v == null) v = row[(d < 10 ? '0' : '') + d];
      if (norm(v)) out.push(v);
    }
    put(mon.cells && mon.cells[id]);
    var sub = mon.subCells && mon.subCells[id];
    if (sub && typeof sub === 'object') Object.keys(sub).forEach(function (k) { put(sub[k]); });
    return out;
  }
  /* 今日の出勤（共通 DB の carelog_shift_duty の答え）。氏名は使わない。勤務表に今日の欄が1つも無い時は null */
  function duty(data, today) {
    if (!data || data.mode !== 'live' || !Array.isArray(data.staff) || !data.months) return null;
    var ym = today.slice(0, 7), d = Number(today.slice(8, 10)), mon = data.months[ym];
    if (!mon) return null;
    var syms = Array.isArray(data.symbols) && data.symbols.length ? data.symbols : DEF, n = 0, any = false;
    data.staff.forEach(function (st) {
      if (!visible(st, ym)) return;
      var c = cellsOf(mon.actual, st.id, d);
      if (!c.length) c = cellsOf(mon.plan, st.id, d);
      if (c.length) any = true;
      if (c.some(function (v) { return onDuty(v, syms); })) n++;
    });
    return any ? { n: n, sub: '夜勤を含む' } : null;
  }

  var api = { alerts: alerts, stock: stock, weight: weight, daycare: daycare, duty: duty, onDuty: onDuty, DEF: DEF };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.SUSixCalc = api;
})();
