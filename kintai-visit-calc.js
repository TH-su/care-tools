/* kintai-visit-calc.js — 勤怠の「支援の時間」（施設の外へ支援に行く職員の開始と終了・1日に何回でも）の純関数（本人指示 2026-12-10・care-backend 統合 0193）
 *
 * ・DOM に触れない・通信しない。自分の勤怠（kintai-self-visit.js）と勤怠管理（kintai-visits.js）の両方が読む
 * ・行の形はデータベースの返す形: { id, work_date:'YYYY-MM-DD', start_min:0〜1439, end_min:1〜1440 か null（支援中）, src, voided_at? ... }
 * ・数えるのは取り消していない・終わった行だけ（支援中の行は合計に入れない）。数えた時間は月の集計・手当・給与へは足さない（記録と確かめだけ）
 * ★氏名は持たない（事務所の一覧の name は画面がそのまま出すだけ）。
 */
(function (root) {
  'use strict';
  function isDate(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v); }
  function isMin(v, lo, hi) { return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi; }
  /* 分 → 「H:MM」（1440 は 24:00） */
  function hm(m) { if (!isMin(m, 0, 1440)) return '—'; return Math.floor(m / 60) + ':' + ('0' + (m % 60)).slice(-2); }
  /* 長さ → 「n時間m分」（0 は「0分」） */
  function dur(m) {
    if (typeof m !== 'number' || !isFinite(m) || m < 0) return '—';
    m = Math.round(m); var h = Math.floor(m / 60), r = m % 60;
    return h ? h + '時間' + (r ? r + '分' : '') : r + '分';
  }
  /* 「HH:MM」（time の入力）→ 分。24:00 は 1440。形が違えば null */
  function parseHm(s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(typeof s === 'string' ? s.trim() : '');
    if (!m) return null;
    var h = +m[1], n = +m[2];
    if (n > 59 || h > 24 || (h === 24 && n !== 0)) return null;
    return h * 60 + n;
  }
  function live(r) { return r && typeof r === 'object' && isDate(r.work_date) && isMin(r.start_min, 0, 1439) && !r.voided_at; }
  function done(r) { return live(r) && isMin(r.end_min, 1, 1440) && r.end_min > r.start_min; }
  function len(r) { return done(r) ? r.end_min - r.start_min : 0; }
  /* 手で入れる前の確かめ（データベースも同じ決まりで断る）。返す: null（よい）か理由の語 */
  function checkAdd(date, s, e, today, nowMin) {
    if (!isDate(date) || (isDate(today) && date > today)) return 'baddate';
    if (s === null || e === null || !isMin(s, 0, 1439) || !isMin(e, 1, 1440) || e <= s) return 'badvalue';
    if (date === today && typeof nowMin === 'number' && e > nowMin) return 'future';
    return null;
  }
  /* 日ごとにまとめる: [{ date, rows:[開始の順], total, open:支援中の行があるか }]（日の古い順） */
  function byDay(rows) {
    var map = {}, out = [];
    (Array.isArray(rows) ? rows : []).filter(live).forEach(function (r) {
      var d = map[r.work_date] || (map[r.work_date] = { date: r.work_date, rows: [], total: 0, count: 0, open: false });
      d.rows.push(r); d.total += len(r);
      if (done(r)) d.count++; else d.open = true;
    });
    Object.keys(map).sort().forEach(function (k) {
      map[k].rows.sort(function (a, b) { return a.start_min - b.start_min || String(a.id).localeCompare(String(b.id)); });
      out.push(map[k]);
    });
    return out;
  }
  /* 月分の合計: { total, count, days, open } */
  function monthTotal(rows) {
    var ds = byDay(rows), t = { total: 0, count: 0, days: 0, open: 0 };
    ds.forEach(function (d) { t.total += d.total; t.count += d.count; if (d.count) t.days++; if (d.open) t.open++; });
    return t;
  }
  /* 事務所の一覧: 職員ごとにまとめる [{ staff_id, name, total, count, days, open, voided, list:byDay }]（名前の順） */
  function byStaff(rows) {
    var map = {}, out = [];
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r.staff_id !== 'string') return;
      var s = map[r.staff_id] || (map[r.staff_id] = { staff_id: r.staff_id, name: typeof r.name === 'string' && r.name ? r.name : r.staff_id, rows: [], voided: [] });
      if (r.voided_at) s.voided.push(r); else s.rows.push(r);
    });
    Object.keys(map).forEach(function (k) {
      var s = map[k], t = monthTotal(s.rows);
      out.push({ staff_id: s.staff_id, name: s.name, total: t.total, count: t.count, days: t.days, open: t.open, voided: s.voided, list: byDay(s.rows) });
    });
    return out.sort(function (a, b) { return a.name.localeCompare(b.name, 'ja') || a.staff_id.localeCompare(b.staff_id); });
  }
  /* CSV（UTF-8・BOM 付き・Excel で開く）: 職員ID,氏名,日付,開始,終了,時間（分）,入れ方,取り消し */
  function toCsv(rows) {
    function q(v) { v = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    var lines = ['職員ID,氏名,日付,開始,終了,時間（分）,入れ方,取り消し'];
    (Array.isArray(rows) ? rows : []).filter(function (r) { return r && isDate(r.work_date) && isMin(r.start_min, 0, 1439); })
      .slice().sort(function (a, b) { return a.work_date < b.work_date ? -1 : a.work_date > b.work_date ? 1 : String(a.staff_id).localeCompare(String(b.staff_id)) || a.start_min - b.start_min; })
      .forEach(function (r) {
        var fin = isMin(r.end_min, 1, 1440);
        lines.push([q(r.staff_id), q(r.name), r.work_date, hm(r.start_min), fin ? hm(r.end_min) : '支援中', fin && !r.voided_at ? r.end_min - r.start_min : '',
                    r.src === 'tap' ? '押して記録' : '手で入力', r.voided_at ? '取り消し' : ''].join(','));
      });
    return '﻿' + lines.join('\r\n') + '\r\n';
  }
  var ERR = {
    noperm: 'この画面は、事務所が許可した職員だけが使えます。',
    running: 'すでに支援中です。先に「支援を終える」を押してください。',
    done: 'この支援はもう終わっています。',
    overnight: '日をまたいだため、押して終えられません。この行を取り消してから、「手で入れる」で入れ直してください。',
    overlap: 'ほかの支援の時間と重なっています。時刻を確かめてください。',
    future: '今より先の時刻は入れられません。',
    baddate: '日付が正しくありません（今日から31日前までです）。',
    badvalue: '時刻が正しくありません（終わりは開始より後にしてください）。',
    locked: 'この日は事務所が締めたため、直せません。事務所に知らせてください。',
    toomany: '1日に入れられるのは30件までです。',
    notfound: 'この行が見つかりません。画面を開き直してください。',
    already: 'この行はもう取り消しています。',
    format: '支援の時間はまだ使えません（事務所の準備中です）。',
    conflict: '前の押しと食い違いました。画面を読み直して、今の状態を確かめてください。',
    net: 'つながりません。電波の良い所でもう一度押してください。',
    server: 'うまく送れませんでした。もう一度押してください。直らない時は事務所に知らせてください。'
  };
  function errText(code) { return ERR[code] || ERR.server; }

  var api = { hm: hm, dur: dur, parseHm: parseHm, checkAdd: checkAdd, byDay: byDay, monthTotal: monthTotal, byStaff: byStaff, toCsv: toCsv, errText: errText, len: len };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KintaiVisitCalc = api;
})(typeof window !== 'undefined' ? window : this);
