/*
 * su-cs-health-auto.js — 事務所の端末で、その日最初にメニューを開いた時に、接続設定の「接続を確かめる」を自動で1回回す（2026-12-13 本人指示）
 * ════════════════════════════════════════════════════════════════
 * ★確かめそのものは接続設定（connection-settings.html）の中の1つだけを使う。この部品は、接続設定を画面に出さない隠したフレーム
 *   （connection-settings.html?auto=health）で開き、終わった知らせ（{suCsHealth:'done'|'skip'}・中身なし）を待ってフレームを外すだけ。
 *   合言葉・URL・受け口の答えには触れない。通信もしない（通信するのは接続設定の画面で、送るのは「接続を確かめる」と同じ読むだけの確かめだけ）。
 * ★開くのは、事務所の端末で、メニューが事務所・管理者のログインを確かめた後（SUMenu.startSync の onDone が 'ok'）だけ。
 *   現場の端末・ログインしていない・現場のアカウント・役割がまだ分からない時は開かない。
 * ★「今日の分」は接続設定が確かめ終えた時にだけ控え（cs_health_log）に書く。ここは控えを読むだけで、書かない。
 *   回し始めた時刻（cs_health_try・数字と印1字だけ）は接続設定が書き、ここは読むだけ。回し始めてから30分の間は、今日の分が無くても開かない
 *   （確かめの途中でメニューを離れても、開くたびに回り直さない）。今日の分に「つながらない」があり、回し始めてから60分を過ぎていれば
 *   その日にもう1回だけ開く（一時の時間切れをその日いっぱい残さない・回し直しは印 r で1日1回まで）。接続設定のゲートが断った
 *   （その人・役割では開けない）時は接続設定が印 x を書き、その日はもう開かない。判定は need の1つだけで、接続設定もこの部品を読んで同じ判定を使う。
 *   この部品はページを開いている間、開いている最中か・最後に開いた時刻を覚え、同じページで30分の間は2回開かない
 *   （日をまたいで開いたまま・「戻る」で戻った時は、メニューがログインを確かめ直して呼べば次の判定で開く）。
 * ★読み込めなくてもメニューは動く。例外を外に出さない。
 *   使い方（index.html）: SUCsHealthAuto.maybe(role, onDone) … 開いた時 true。onDone は終わった時（知らせ・時間切れ）に1回呼ぶ
 *                        SUCsHealthAuto.need(rawLog, today, rawTry, nowMs) … 回すべきなら true（純関数・接続設定も使う）
 */
(function () {
  'use strict';
  if (window.SUCsHealthAuto) return;

  var KEY = 'cs_health_log', TRY_KEY = 'cs_health_try';
  var LIMIT_MS = 120000;          // 確かめ（各系統の最長30秒・ログインの最長10秒）を待つ上限。過ぎたらフレームを外す
  var QUIET_MS = 30 * 60000;      // 回し始めてから、今日の分が無くても開かない間
  var RETRY_MS = 60 * 60000;      // 今日の分に「つながらない」がある時、回し直すまでの間
  var SRC = 'connection-settings.html?auto=health';
  var busy = false, lastAt = 0;

  function todayYmd() {
    var t = new Date();
    return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
  }
  function ymdOf(ms) {
    var t = new Date(ms);
    return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
  }
  /* 回し始めた時刻を読む。形は「数字」か、後ろに印1字（r＝その日の回し直し・x＝接続設定のゲートが断った）。形が違えば無いとみなす */
  function tryOf(rawTry) {
    var m = /^(\d{1,15})([rx]?)$/.exec(rawTry == null ? '' : String(rawTry));
    return m ? { t: Number(m[1]), f: m[2] } : { t: 0, f: '' };
  }
  /* 回すべきか（純関数）。
     接続設定のゲートが今日断った（印 x）時は、その日はもう回さない（開けない人・役割で、メニューを開くたびに読み込み直さない）。
     今日の分が無い（控えが無い・壊れている・いちばん新しい日が今日でない）時は、回し始めてから30分の間でなければ true。
     今日の分がある時は、その中に「つながらない」（reach）があり、回し始めてから60分を過ぎていて（記録が無い時も）、
     今日まだ回し直していない（印 r が今日でない）時だけ true（回し直しは1日1回まで） */
  function need(rawLog, today, rawTry, nowMs) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today))) return false;
    var now = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : 0;
    var tr = tryOf(rawTry), t = tr.t, age = t && now >= t ? now - t : Infinity;
    var sameDay = age !== Infinity && ymdOf(t) === today;
    if (tr.f === 'x' && sameDay) return false;
    var d = null;
    if (rawLog != null && rawLog !== '') { try { d = JSON.parse(rawLog); } catch (e) { d = null; } }
    var has = !!(d && typeof d === 'object' && d.v === 1 && d.csh === true && d.at === today);
    if (!has) return age >= QUIET_MS;
    var row = Array.isArray(d.days) ? d.days[0] : null, reach = false;
    if (row && row.d === today && row.r && typeof row.r === 'object') {
      for (var k in row.r) {
        if (Object.prototype.hasOwnProperty.call(row.r, k) && Array.isArray(row.r[k]) && row.r[k].indexOf('reach') >= 0) { reach = true; break; }
      }
    }
    return reach && age >= RETRY_MS && !(tr.f === 'r' && sameDay);
  }
  function fieldDevice() {
    try {
      if (document.documentElement.classList.contains('is-field')) return true;
      return localStorage.getItem('su_device_role') === 'field';
    } catch (e) { return true; }
  }
  function maybe(role, onDone) {
    try {
      if (busy || typeof Promise === 'undefined') return false;
      if (role !== 'admin' && role !== 'office') return false;
      if (fieldDevice()) return false;
      var now = Date.now();
      if (lastAt && now >= lastAt && now - lastAt < QUIET_MS) return false;
      if (!need(localStorage.getItem(KEY), todayYmd(), localStorage.getItem(TRY_KEY), now)) return false;
      busy = true;
      lastAt = now;
      var f = document.createElement('iframe'), ended = false, timer = null;
      f.hidden = true;
      f.setAttribute('aria-hidden', 'true');
      f.setAttribute('tabindex', '-1');
      f.title = '接続の確かめ（画面には出ません）';
      function end() {
        if (ended) return;
        ended = true;
        busy = false;
        try { window.removeEventListener('message', onMsg); } catch (e) { /* 外せなくても動く */ }
        try { if (timer) clearTimeout(timer); } catch (e) { /* 何もしない */ }
        try { if (f.parentNode) f.parentNode.removeChild(f); } catch (e) { /* 外せなくても隠れたまま */ }
        try { if (typeof onDone === 'function') onDone(); } catch (e) { /* 描き直せなくても動く */ }
      }
      function onMsg(e) {
        try {
          if (!e || e.origin !== location.origin || e.source !== f.contentWindow) return;
          var d = e.data;
          if (!d || typeof d !== 'object' || (d.suCsHealth !== 'done' && d.suCsHealth !== 'skip')) return;
          end();
        } catch (x) { /* 知らせを読めなければ時間切れで外す */ }
      }
      window.addEventListener('message', onMsg);
      timer = setTimeout(end, LIMIT_MS);
      f.src = SRC;
      document.body.appendChild(f);
      return true;
    } catch (e) { return false; }
  }

  window.SUCsHealthAuto = { maybe: maybe, need: need };
})();
