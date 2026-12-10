/* kintai-self-visit.js — 自分の勤怠（kintai-self.html）の「支援の時間」の画面（本人指示 2026-12-10・care-backend 統合 0193）
 *   施設の外へ支援に行く職員が、支援の度に「支援を始める」「支援を終える」を押して開始と終了の時刻を残す（1日に何回でも）。
 *   押し忘れ・押し間違いは「手で入れる」と「取り消す」で直す。時刻はデータベースの時計で決める（端末の時計を信じない）。
 *   ・使えるのは事務所が「移動距離の申請」に✔︎を付けた職員だけ（データベースが on で返す・ほかの人にはメニューのボタンを出さない）
 *   ・行の中身はメモリだけで、閉じる・2分さわらない・登録を外す時に kintai-self.js の lock から reset で捨てる。端末に何も残さない
 *   ・画面に入れる文は全部 textContent（HTML の代入を使わない）。console を使わない
 *   ・古い受け口（op を知らず形の違いで断る）の時はボタンを出さない
 *   純関数は kintai-visit-calc.js（試験は check/unit/kintai_visit_test.js）。文と位置は仮置き
 */
(function (root) {
  'use strict';
  var V = root.KintaiVisitCalc;
  var $ = function (id) { return document.getElementById(id); };
  var callFn = null, authFn = null, gen = 0, data = null, busy = false, startCid = null, addCid = null;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function box() { return $('visit-box'); }
  function menuBtn() { return $('t-visit'); }
  function uuid() {
    try { if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID(); } catch (e) { /* 古い端末は下で作る */ }
    var b = new Uint8Array(16); root.crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function reset() { gen++; callFn = null; authFn = null; data = null; busy = false; startCid = null; addCid = null; clear(box()); var m = menuBtn(); if (m) m.hidden = true; }
  /* 開いた時に呼ばれる: 使えるかだけを聞き、使える人にだけメニューのボタンを出す */
  async function start(call, auth) {
    reset(); callFn = call; authFn = auth;
    var my = gen, r = await callFn('visits', {});
    if (my !== gen) return;
    if (r && r.ok === true && r.on === true) { data = r; var m = menuBtn(); if (m) m.hidden = false; }
  }
  function say(text, kind) { var m = $('visit-msg'); if (!m) return; m.textContent = text || ''; m.hidden = !text; m.className = 'msg ' + (kind || 'ng'); }
  function fail(r) {
    if (authFn && authFn(r)) return true;
    say(V.errText(r && r.error)); return false;
  }
  async function load() {
    var b = box(); if (!b || !callFn) return;
    var my = gen;
    if (!data) { clear(b); b.appendChild(el('p', 'help', '読んでいます…')); }
    var r = await callFn('visits', {});
    if (my !== gen) return;
    if (r && r.ok === true && r.on === true && typeof r.ym === 'string' && /^\d{4}-\d{2}$/.test(r.ym)) {
      /* 手で入れられる31日前が前の月分に掛かる時の分も読む（入れた行が一覧に出ないのを防ぐ・反証レビュー 2026-12-10） */
      /* 31日前が2つ前の月分に入る時（月末締めの月初め）もあるので、31日前の日が入る月分まで最大3つさかのぼる（再審査 2026-12-10） */
      var cut = cutoffOf(), cutYm = cut.slice(0, 7), py = r.ym, prev = [];
      for (var i = 0; i < 3; i++) {
        py = prevYm(py);
        var pv = await callFn('visits', { ym: py });
        if (my !== gen) return;
        if (pv && pv.ok === true && Array.isArray(pv.rows)) prev = pv.rows.concat(prev);
        if (py <= cutYm) break;
      }
      r.prev = prev.filter(function (x) { return x && typeof x.work_date === 'string' && x.work_date >= cut; });
    }
    if (!r || r.ok !== true) {
      clear(b); b.appendChild(el('p', 'msg ng', V.errText(r && r.error)));
      var br = el('button', 'btn wide', '読み直す'); br.type = 'button'; br.addEventListener('click', function () { load(); });   /* 押す所を残す（再審査 2026-12-10） */
      b.appendChild(br);
      if (authFn) authFn(r); return;
    }
    if (r.on !== true) { data = null; clear(b); b.appendChild(el('p', 'msg ng', V.errText('noperm'))); var m = menuBtn(); if (m) m.hidden = true; return; }
    /* 読めた今の状態が正。前の押しの印は捨てる（通信が切れた後の印を次の押しに使い回さない・反証レビュー 2026-12-10） */
    startCid = null; addCid = null;
    data = r; paint();
  }
  function prevYm(ym) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1; if (m < 1) { m = 12; y--; } return y + '-' + ('0' + m).slice(-2); }
  function cutoffOf() { var d = new Date(Date.now() + 9 * 3600e3 - 31 * 864e5); return d.toISOString().slice(0, 10); }
  function todayOf() {   /* 日本時間の今日（入力の既定と先の日の止めだけに使う・決めるのはデータベース） */
    var d = new Date(Date.now() + 9 * 3600e3); return d.toISOString().slice(0, 10);
  }
  function nowMinJst() { var d = new Date(Date.now() + 9 * 3600e3); return d.getUTCHours() * 60 + d.getUTCMinutes(); }
  function md(d) { return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)); }

  async function send(op, payload, okText) {
    if (busy || !callFn) return null;
    busy = true; say('');
    Array.prototype.forEach.call(box().querySelectorAll('button'), function (x) { x.disabled = true; });
    var my = gen, r = await callFn(op, payload);
    if (my !== gen) return null;
    busy = false;
    if (!r || r.ok !== true) {
      if (!fail(r)) {
        var before = data && data.open ? data.open.id : null;
        await load();
        var after = data && data.open ? data.open.id : null;
        /* 応答だけ落ちて記録はされていた時に「もう一度押して」と言わない（逆の押しを誘うため・再審査 2026-12-10） */
        if (data && (op === 'visit_start' || op === 'visit_end') && before !== after) say('記録されていました。いまの表示が今の状態です。', 'ok');
        else say(V.errText(r && r.error));
      }
      return null;
    }
    await load(); if (okText) say(okText, 'ok');
    return r;
  }
  async function doStart() {
    if (!startCid) startCid = uuid();   /* 送り直しは同じ印（二度押し・通信の切れでも1件） */
    var r = await send('visit_start', { client_id: startCid }, '支援を始めました。終わったら「支援を終える」を押してください。');
    if (r) startCid = null;
  }
  async function doEnd(id) { await send('visit_end', { id: id }, '支援を終えました。'); }
  async function doVoid(row) {
    if (!root.confirm(md(row.work_date) + ' ' + V.hm(row.start_min) + '〜' + (row.end_min == null ? '支援中' : V.hm(row.end_min)) + ' を取り消しますか？')) return;
    await send('visit_void', { id: row.id }, '取り消しました。');
  }
  async function doAdd() {
    var d = $('vs-date').value, s = V.parseHm($('vs-start').value), e = V.parseHm($('vs-end').value);
    var why = V.checkAdd(d, s, e, todayOf(), nowMinJst());
    if (why) { say(V.errText(why)); return; }
    if (!addCid) addCid = uuid();
    var r = await send('visit_add', { work_date: d, start_min: s, end_min: e, client_id: addCid }, '入れました。');
    if (r) { addCid = null; }
  }

  function paint() {
    var b = box(); clear(b);
    var open = data.open && typeof data.open === 'object' ? data.open : null, today = todayOf();
    b.appendChild(el('h2', null, '支援の時間'));
    b.appendChild(el('p', 'help', '支援を始める時と終える時に押してください。時刻はサーバーの時計で記録します。1日に何回でも使えます。'));
    var msgEl = el('div', 'msg', ''); msgEl.id = 'visit-msg'; msgEl.setAttribute('role', 'status'); msgEl.hidden = true; b.appendChild(msgEl);

    var now = el('div', 'vs-now' + (open ? ' on' : ''));
    if (open) {
      now.appendChild(el('p', 'vs-state', '支援中（' + (open.work_date === today ? '' : md(open.work_date) + ' ') + V.hm(open.start_min) + ' から）'));
      var be = el('button', 'btn pri wide vs-big', '支援を終える'); be.type = 'button';
      be.addEventListener('click', function () { doEnd(open.id); });
      now.appendChild(be);
      if (open.work_date !== today) {   /* 日をまたいだ支援中は終えられないので、ここで取り消せるようにする */
        now.appendChild(el('p', 'help', '日をまたいだため押して終えられません。この行を取り消してから、手で入れ直してください。'));
        var bo = el('button', 'btn wide', 'この支援中の行を取り消す'); bo.type = 'button';
        bo.addEventListener('click', function () { doVoid(open); });
        now.appendChild(bo);
      }
    } else {
      now.appendChild(el('p', 'vs-state', '支援していません'));
      var bs = el('button', 'btn pri wide vs-big', '支援を始める'); bs.type = 'button';
      bs.addEventListener('click', doStart);
      now.appendChild(bs);
    }
    b.appendChild(now);

    var days = V.byDay(data.rows), tot = V.monthTotal(data.rows), todayD = null;
    days.forEach(function (d) { if (d.date === today) todayD = d; });
    var sum = el('dl', 'vs-sum');
    [['今日の合計', todayD ? V.dur(todayD.total) + '（' + todayD.count + '件）' : '0分'],
     ['今月分の合計', V.dur(tot.total) + '（' + tot.count + '件・' + tot.days + '日）']].forEach(function (x) { sum.appendChild(el('dt', null, x[0])); sum.appendChild(el('dd', null, x[1])); });
    b.appendChild(sum);

    /* 手で入れる（押し忘れ・押し間違いの直し） */
    var det = el('details', 'vs-add'), smy = el('summary', null, '押し忘れた時は、手で入れる');
    det.appendChild(smy);
    function fld(id, label, type, val) {
      var f = el('div', 'fld'), l = el('label', null, label), i = el('input');
      l.htmlFor = id; i.id = id; i.type = type; if (val) i.value = val;
      if (type === 'time') i.step = 60;
      f.appendChild(l); f.appendChild(i); return f;
    }
    var dateF = fld('vs-date', '日付', 'date', today); dateF.querySelector('input').max = today;
    det.appendChild(dateF); det.appendChild(fld('vs-start', '開始', 'time', '')); det.appendChild(fld('vs-end', '終了', 'time', ''));
    var ba = el('button', 'btn wide', '入れる'); ba.type = 'button'; ba.addEventListener('click', doAdd);
    det.appendChild(ba);
    det.appendChild(el('p', 'help', '日をまたぐ支援は、日ごとに分けて入れてください。'));
    b.appendChild(det);

    /* 今月分の一覧（新しい日から） */
    b.appendChild(el('h3', null, '今月分の記録'));
    if (!days.length) b.appendChild(el('p', 'empty', 'まだ記録はありません。'));
    dayList(b, days);
    var pdays = V.byDay(data.prev || []);
    if (pdays.length) { b.appendChild(el('h3', null, '前の月分の記録（31日前まで）')); dayList(b, pdays); }
  }
  function dayList(b, days) {
    days.slice().reverse().forEach(function (d) {
      var sec = el('section', 'vs-day');
      var hd = el('p', 'vs-dh'); hd.appendChild(el('b', null, md(d.date))); hd.appendChild(el('span', null, ' 合計 ' + V.dur(d.total)));
      sec.appendChild(hd);
      var ul = el('ul', 'vs-list');
      d.rows.forEach(function (r) {
        var li = el('li'), fin = r.end_min != null;
        li.appendChild(el('span', 'vs-t', V.hm(r.start_min) + '〜' + (fin ? V.hm(r.end_min) : '支援中')));
        li.appendChild(el('span', 'vs-l', fin ? V.dur(V.len(r)) : ''));
        if (r.src === 'manual') li.appendChild(el('span', 'tag', '手入力'));
        var bv = el('button', 'btn sm sub', '取り消す'); bv.type = 'button';
        bv.setAttribute('aria-label', md(d.date) + ' ' + V.hm(r.start_min) + ' からの支援を取り消す');
        bv.addEventListener('click', function () { doVoid(r); });
        li.appendChild(bv); ul.appendChild(li);
      });
      sec.appendChild(ul); b.appendChild(sec);
    });
  }
  root.KintaiSelfVisit = { start: start, reset: reset, load: load };
})(typeof window !== 'undefined' ? window : this);
