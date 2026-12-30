/* kintai-self-punch.js — 自分の勤怠（kintai-self.html）のメニューの一番上に出す「出勤」「退勤」の打刻（本人指示 2026-12-30・care-backend 統合 0279）
 *   施設の外へ直行直帰して打刻のタブレットに寄れない職員が、自分のスマホで打刻する。
 *   ・使えるのは、事務所が勤怠管理の「職員と番号」で「スマホで打刻」をオンにした職員だけ（データベースが on で返す。ほかの人には箱を出さず、送っても断られる）
 *   ・時刻はデータベースの時計で決める（端末の時計を信じない）。休憩の打刻・位置の情報・圏外の控えは無い（仮置き）
 *   ・送り直しの印（client_id）は種類ごとに持ち、記録できたと分かるまで同じ印で送る（二度押し・通信の切れでも1件）
 *   ・中身はメモリだけで、閉じる・2分さわらない・登録を外す時に kintai-self.js の lock から reset で捨てる。端末に何も残さない
 *   ・画面に入れる文は全部 textContent（HTML の代入を使わない）。console を使わない
 *   ・古い受け口（op を知らず形の違いで断る）の時は箱を出さない
 *   通しの試験は check/kintai_self_punch_e2e.mjs。文と位置は仮置き
 */
(function (root) {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KIND = { 'in': '出勤', out: '退勤', break_start: '休憩', break_end: '戻り' };
  var WAIT = 20000, AGAIN = 1500;
  var callFn = null, authFn = null, doneFn = null, gen = 0, data = null, busy = false, cids = {}, reqOn = false;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function box() { return $('punch-box'); }
  function uuid() {
    try { if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID(); } catch (e) { /* 古い端末は下で作る */ }
    var b = new Uint8Array(16); root.crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function hide() { var b = box(); if (b) { clear(b); b.hidden = true; } }
  function reset() { gen++; callFn = null; authFn = null; doneFn = null; data = null; busy = false; cids = {}; reqOn = false; hide(); }
  /* 20秒で待つのをやめる（返事が無いまま押せなくなるのを防ぐ） */
  function ask(op, payload) {
    var tm = null;
    return Promise.race([callFn(op, payload), new Promise(function (res) { tm = setTimeout(function () { res({ ok: false, error: 'net' }); }, WAIT); })])
      .then(function (r) { clearTimeout(tm); return r; });
  }
  function wait(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  /* 日本時間の表示 */
  function jst(at) { var m = Date.parse(at); return isNaN(m) ? null : new Date(m + 9 * 3600e3); }
  function hm(at) { var d = jst(at); return d ? d.getUTCHours() + ':' + ('0' + d.getUTCMinutes()).slice(-2) : ''; }
  function when(at) {
    var d = jst(at); if (!d) return '';
    var t = new Date(Date.now() + 9 * 3600e3);
    return (d.toISOString().slice(0, 10) === t.toISOString().slice(0, 10) ? '' : (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ') + hm(at);
  }
  function good(r) { return !!r && r.ok === true && r.on === true && Array.isArray(r.today); }
  /* 開いた時に呼ばれる: 使えるかを聞き、使える人にだけ箱を出す。onDone は打刻が記録できた後に呼ぶ（タイムカードの控えを捨てる） */
  async function start(call, auth, onDone, canReq) {
    reset(); callFn = call; authFn = auth; doneFn = onDone; reqOn = canReq === true;
    var my = gen, r = await ask('punch_state', {});
    if (my === gen && r && r.ok !== true && r.error === 'net') { await wait(AGAIN); if (my !== gen) return; r = await ask('punch_state', {}); }
    if (my !== gen) return;
    if (good(r)) { data = r; paint(); }
  }
  function say(text, kind) { var m = $('punch-msg'); if (!m) return; m.textContent = text || ''; m.hidden = !text; m.className = 'msg ' + (kind || 'ng'); }
  function errText(e) {
    if (e === 'noperm') return 'このスマホでの打刻は、今は使えません。事務所に確かめてください。';
    if (e === 'net' || e === 'server') return '打刻が記録できたか確かめられませんでした。電波の良い所で、もう一度同じボタンを押してください（二重にはなりません）。';
    return '打刻できませんでした。画面を閉じて開き直してから、もう一度押してください。';
  }
  async function punch(kind) {
    if (busy || !callFn || !data) return;
    if (kind === 'in' && data.state === 'in' && !root.confirm('もう出勤しています（' + when(data.last_at) + '）。もう一度「出勤」を打刻しますか？')) return;
    if (kind === 'out' && data.state !== 'in' && !root.confirm('出勤の打刻がありません。このまま「退勤」を打刻しますか？')) return;
    busy = true;
    Array.prototype.forEach.call(box().querySelectorAll('button'), function (x) { x.disabled = true; });
    say('送っています…', 'warn');
    if (!cids[kind]) cids[kind] = uuid();
    var my = gen, p = { kind: kind, client_id: cids[kind] }, r = await ask('punch', p);
    if (my !== gen) return;
    if (r && r.ok !== true && (r.error === 'net' || r.error === 'server')) {   /* 応答だけ落ちた時のために、同じ印でもう1回だけ送る */
      await wait(AGAIN); if (my !== gen) return;
      r = await ask('punch', p); if (my !== gen) return;
    }
    if (!r || r.ok !== true || typeof r.at !== 'string') {
      if (authFn && authFn(r)) return;
      busy = false;
      var e = r && r.ok !== true ? r.error : 'server';
      if (e === 'clientid') cids[kind] = null;   /* 印が使えない時だけ作り直す */
      if (e === 'noperm') data = null;
      if (data) paint(); else { var b = box(); clear(b); var m = el('div', 'msg'); m.id = 'punch-msg'; m.setAttribute('role', 'alert'); b.appendChild(m); }
      say(errText(e)); return;
    }
    cids[kind] = null;
    /* 押した結果をまず画面に出し、そのあと今日の打刻を読み直す（読めなくても、記録できた事は変わらない） */
    var same = data.today.some(function (x) { return x.kind === r.kind && x.at === r.at; });
    data = { ok: true, on: true, state: r.kind, last_at: r.at, today: same ? data.today : data.today.concat([{ kind: r.kind, at: r.at }]) };
    var text = r.dup === true ? 'もう記録されています（' + KIND[kind] + ' ' + hm(r.at) + '）。' : KIND[kind] + ' ' + hm(r.at) + ' で記録しました。';
    paint(); say(text, 'ok');
    if (doneFn) doneFn();
    var s = await ask('punch_state', {});
    if (my !== gen) return;
    busy = false;
    if (good(s)) data = s;
    paint(); say(text, 'ok');
  }
  function paint() {
    var b = box(); if (!b || !data) return;
    clear(b); b.hidden = false;
    var on = data.state === 'in';
    b.className = 'vs-now pn-box' + (on ? ' on' : '');
    b.appendChild(el('h2', null, '打刻'));
    b.appendChild(el('p', 'vs-state', on ? '出勤しています（' + when(data.last_at) + ' から）' : data.state === 'out' ? '退勤しています（' + when(data.last_at) + '）' : 'まだ出勤していません'));
    var row = el('div', 'pn-row');
    ['in', 'out'].forEach(function (k) {
      var x = el('button', 'btn vs-big' + ((k === 'out') === on ? ' pri' : ' sub'), KIND[k]);
      x.type = 'button'; x.id = 'pn-' + k; x.disabled = busy;
      x.addEventListener('click', function () { punch(k); });
      row.appendChild(x);
    });
    b.appendChild(row);
    var m = el('div', 'msg'); m.id = 'punch-msg'; m.setAttribute('role', 'status'); m.hidden = true; b.appendChild(m);
    if (data.today.length) b.appendChild(el('p', 'pn-today', '今日の打刻: ' + data.today.map(function (x) { return (KIND[x.kind] || '') + ' ' + hm(x.at); }).join('・')));
    b.appendChild(el('p', 'help', reqOn ? '押し忘れ・押し間違いは、下の「各種申請」の「打刻申請」で直せます。' : '押し忘れ・押し間違いは、事務所に伝えてください。'));
  }
  root.KintaiSelfPunch = { start: start, reset: reset };
})(typeof window !== 'undefined' ? window : this);
