/*
 * su-medwatch-band.js — メニューの「見守り」の帯（2026-12-15 本人指示・文と位置は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 定期薬の変更（追加・中止・量の変更）を確定した日から3日目と7日目に、現場の端末のメニューの先頭（今日やることの帯の下）へ
 * 見守りの行を出し、現場が「変わりなし／気になる」を1押しで残す。行は共通 DB（統合 0222 の med_watch_due）が決める
 * （窓: 3日目は確定した日＋2〜＋5日、7日目は＋6〜＋9日・入院中・退去の方は出さない）。
 * ★出すのは現場の端末（su_device_role が field）で、ログインの役割を現場・事務所・管理者と確かめられた時だけ。
 * ★現場の端末なので氏名は姓だけ（PatchDue.labeler(names, true)・同じ姓は (1)(2)）。薬の名前は答えにも無く、出さない。
 * ★氏名・番号・答えは画面の中（メモリ）だけ。localStorage・sessionStorage には何も書かない。送れなかった時も送信待ちを作らない
 *   （「もう一度押してください」と出すだけ・新しい種類の未送信は作らない）。
 * ★「気になる」は戻せない（共通 DB が kept で断る・看護職が確かめる）。押した後と、もう「気になる」の行は、行の下に申し送りの候補の文
 *   （MedWatch.handoffText）を読むだけの欄で出し、［写す］で写して申送（ケアログ）に貼ってもらう。申送そのものには書かない。
 * ★遅れた答えは世代で捨てる: 読み直しを出した後に印を送ったら、その読み直しの答えは当てない。送っている間は読み直さない。
 *   端末の用途・ログインが変わったら帯の中身（氏名を含む）をその場で空にしてから読み直す。
 * ★帯を空にする（clear）のは、現場の端末でない・ログインしていない・権限が無い・口が無い（0222 の前）時だけ。一時の通信の失敗・応答なし・
 *   形の違う答えでは今の帯のまま次の読み直しを待つ。行の指紋（id・日・印・見る点・種類・名前・居室・確定した日）が前と同じなら描き直さない
 *   （「記録済み」「ほか n件」の開け閉めは side に持つ）。メニューがログインを確かめて 'out'（ログアウト）だった時と、「戻る」で戻った時（pageshow の persisted）は、
 *   すぐ帯を空にしてログインを確かめ直し、確かめられるまで出さない（out()）。未記録の行は3件まで出し、残りは「ほか n件」にまとめる。
 *   例外を外に出さない。印刷しない（index.html の @media print）。
 *   使い方（index.html）: 読み込むだけで動く（#mwBand を埋める）。試験は check/unit/med_watch_band_test.js
 */
(function () {
  'use strict';
  if (window.SUMedWatchBand) return;

  var TIMEOUT_MS = 15000;
  var EVERY_MS = 5 * 60 * 1000;   // 画面が見えている間、5分ごとに読み直す
  var AGAIN_MS = 30000;           // 画面に戻った時は、前に聞いてから30秒の間は聞き直さない
  var NOTE = '見る点に無い変化でも、気になったら『気になる』を押してください';
  var MSG_FAIL = '残せませんでした。通信を確かめてもう一度押してください。';
  var MSG_LOST = '届いたか確かめられませんでした。もう一度押してください（同じ印は二重になりません）。';
  var MSG_NG = 'この見守りは今は残せません。読み直します。';
  var SHOW = 3;                   // 帯に出す未記録の行の数（残りは「ほか n件」）
  var MSG_KEPT = 'ほかの端末で『気になる』が付いています（看護職が確かめます）。';
  var MSG_CLOSED = 'この日の見守りの時間を過ぎました。';
  var RES_JA = { ok: '変わりなし', concern: '気になる' };

  var gen = 0;        // 読み直しの世代（印を送る時・中身を捨てる時にも進める）
  var epoch = 0;      // 中身を捨てた回数（送っている間に用途・ログインが変わった答えを捨てる）
  var busy = 0;       // 送っている印の数（送っている間は読み直さない）
  var lastAt = 0;
  var st = null;      // { rows:[行], label:関数 }（メモリだけ）
  var side = {};      // 行ごとの画面の状態 { 'id|day': { sending, msg, open, closed, copyMsg } } と、折りたたみの開け閉め { _done, _more }（メモリだけ）
  var fp = '';        // 描いた行の指紋（同じなら描き直さない）

  function band() { return document.getElementById('mwBand'); }
  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return false; } }
  function keyOf(r) { return r.id + '|' + r.day; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = String(text);
    return e;
  }
  function empty(b) { while (b.firstChild) b.removeChild(b.firstChild); }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('見守りの帯: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }

  /* 帯の中身を捨てる（氏名を含む DOM もその場で空にする） */
  function clear() {
    gen++; epoch++; st = null; side = {}; fp = '';
    try { var b = band(); if (b) { empty(b); b.hidden = true; } } catch (e) { /* そのまま */ }
  }

  /* ── 描く（textContent だけ・innerHTML を使わない）── */
  function handoff(li, r, s) {
    var box = el('div', 'mw-ho');
    var id = 'mwho-' + r.id + '-' + r.day;
    var lb = el('label', 'mw-ho-l', '申し送りの候補（写して申送に貼ってください）');
    lb.setAttribute('for', id);
    var ta = el('textarea', 'mw-ho-t');
    ta.id = id; ta.readOnly = true; ta.rows = 5;
    ta.value = window.MedWatch.handoffText(st.label(r.name), r);
    var bt = el('button', 'mw-btn mw-copy', '写す');
    bt.type = 'button';
    bt.addEventListener('click', function () { copy(r, ta); });
    box.appendChild(lb); box.appendChild(ta); box.appendChild(bt);
    if (s.copyMsg) box.appendChild(el('p', 'mw-msg', s.copyMsg));
    li.appendChild(box);
  }
  function rowEl(r) {
    var M = window.MedWatch, k = keyOf(r), s = side[k] || (side[k] = {});
    var li = el('li', 'mw-row');
    var h = el('p', 'mw-h', M.headText(st.label(r.name), r));
    if (r.room) h.appendChild(el('span', 'mw-room', '居室 ' + r.room));
    li.appendChild(h);
    li.appendChild(el('p', 'mw-p', M.pointsText(r)));
    if (!r.result && !s.closed) {
      var bx = el('div', 'mw-btns');
      [['ok', '変わりなし'], ['concern', '気になる']].forEach(function (p) {
        var b = el('button', 'mw-btn', p[1]);
        b.type = 'button';
        b.setAttribute('data-mw', p[0]);
        b.disabled = !!s.sending;
        b.addEventListener('click', function () { mark(r, p[0]); });
        bx.appendChild(b);
      });
      li.appendChild(bx);
    } else if (r.result) {
      li.appendChild(el('p', 'mw-res', '記録済み：' + RES_JA[r.result]));
    }
    if (s.msg) { var m = el('p', 'mw-msg', s.msg); m.setAttribute('role', 'status'); li.appendChild(m); }
    if (r.result === 'concern') handoff(li, r, s);
    return li;
  }
  function paint() {
    try {
      var b = band();
      if (!b) return;
      empty(b);
      if (!st || !st.rows.length) { b.hidden = true; return; }
      var now = [], more = [], done = [], n = 0;
      st.rows.forEach(function (r) {
        var s = side[keyOf(r)] || {};
        if (r.result && !s.open) done.push(r);
        else if (r.result || s.open) now.push(r);          // 押したばかりの行は開いたまま
        else if (n < SHOW) { n++; now.push(r); } else more.push(r);
      });
      var fold = function (cls, key, title, list) {
        var d = el('details', cls);
        d.open = !!side[key];
        d.addEventListener('toggle', function () { side[key] = d.open; });
        d.appendChild(el('summary', null, title));
        var u = el('ul', 'mw-list');
        list.forEach(function (r) { u.appendChild(rowEl(r)); });
        d.appendChild(u);
        b.appendChild(d);
      };
      var hd = el('h2', null, '見守り（薬が変わった方）');
      hd.id = 'mwH';
      b.appendChild(hd);
      b.appendChild(el('p', 'mw-note', NOTE));
      if (now.length) {
        var ul = el('ul', 'mw-list');
        now.forEach(function (r) { ul.appendChild(rowEl(r)); });
        b.appendChild(ul);
      }
      if (more.length) fold('mw-done mw-more', '_more', 'ほか ' + more.length + '件', more);
      if (done.length) fold('mw-done', '_done', '記録済み ' + done.length + '件', done);
      b.hidden = false;
    } catch (e) { note('描く', e); }
  }

  /* ── 写す（使えない時は文字を選んだ状態にする）── */
  function copy(r, ta) {
    var s = side[keyOf(r)] || (side[keyOf(r)] = {});
    function sel(msg) {
      try { ta.focus(); ta.select(); } catch (e) { /* 選べなくてもそのまま */ }
      s.copyMsg = msg;
      var box = ta.parentNode, p = box && box.querySelector ? box.querySelector('.mw-msg') : null;
      if (p) p.textContent = msg; else if (box) box.appendChild(el('p', 'mw-msg', msg));
    }
    var text = ta.value;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(function () { sel('写しました。申送に貼ってください。'); },
          function () { sel('文字を選びました。「コピー」を押して、申送に貼ってください。'); });
        return;
      }
    } catch (e) { /* 下で選ぶ */ }
    sel('文字を選びました。「コピー」を押して、申送に貼ってください。');
  }

  /* ── 1押しの印 ── */
  function mark(r, result) {
    var k = keyOf(r), s = side[k] || (side[k] = {});
    if (s.sending || r.result || !st) return;
    var A = window.SUAuth;
    if (!A || typeof A.client !== 'function') { s.msg = MSG_FAIL; paint(); return; }
    var my = epoch, S = st;
    gen++;   // この前に出した読み直しの答えは当てない（押した印を古い答えで戻さない）
    busy++; s.sending = true; s.msg = '送っています…'; paint();
    var t = new Promise(function (ok) { setTimeout(function () { ok({ timeout: true }); }, TIMEOUT_MS); });
    var p;
    try { p = Promise.resolve(A.client().rpc('med_watch_mark', { p_id: r.id, p_day: r.day, p_result: result })); } catch (e) { p = Promise.reject(e); }
    Promise.race([p, t]).then(function (res) {
      if (my !== epoch || S !== st) return;
      var d = res && !res.error && !res.timeout ? res.data : null;
      var code = res && res.error && typeof res.error.code === 'string' ? res.error.code : '';
      if (/^08|^PGRST00\d$/.test(code)) code = '';   // つながらない（接続の失敗）は通信の失敗として扱う
      if (res && res.timeout) {
        s.msg = MSG_LOST;
      } else if (code) {
        /* 通信でない断り（42501・口が無い など）: 読み直して合わせる */
        s.msg = MSG_NG; s.again = true; note('印', res.error);
      } else if (d && d.ok === true) {
        r.result = (d.result === 'ok' || d.result === 'concern') ? d.result : result;
        s.open = true; s.msg = '';
      } else if (d && d.ok === false && d.error === 'kept') {
        r.result = 'concern'; s.open = true; s.msg = MSG_KEPT;
      } else if (d && d.ok === false && d.error === 'closed') {
        s.closed = true; s.msg = MSG_CLOSED;
      } else if (d && d.ok === false) {
        /* notfound・badday・badresult ほか: この行は今は残せない（読み直して合わせる） */
        s.msg = MSG_NG; s.again = true; note('印', { message: 'ok:false ' + String(d.error || '') });
      } else {
        s.msg = MSG_FAIL;   // 通信の失敗は記録に流さない（圏外の現場の端末で自動の不具合報告を増やさない）
      }
    }, function (e) {
      if (my !== epoch || S !== st) return;
      s.msg = MSG_FAIL;
    }).then(function () {
      busy = Math.max(0, busy - 1);
      if (my !== epoch || S !== st) { if (busy === 0) run(); return; }
      s.sending = false; paint();
      /* 送り終えたら1回読み直して合わせる（送っている間は読み直さないため） */
      if (busy === 0) run();
    });
  }

  /* ── 読む ── */
  /* 答え: 行（{today, rows}）／ null＝帯を空にする（現場でない・権限が無い・口が無い）／ undefined＝今の帯のまま（一時の失敗） */
  var DROP = { '42501': 1, 'PGRST202': 1, '42883': 1, 'PGRST205': 1, '42P01': 1 };
  function fetchRows(my) {
    return window.SUMenu.loadAuth().then(function () {
      if (my !== gen) return undefined;
      if (!window.SUAuth || !window.MedWatch || !window.PatchDue || !isField()) return null;
      var A = window.SUAuth;
      return A.check().then(function (s) {
        if (my !== gen) return undefined;
        if (!isField()) return null;
        if (!s || s.status === (A.STATUS && A.STATUS.ERROR)) return undefined;   // 確かめられない（通信）
        if (!(s.status === (A.STATUS && A.STATUS.OK) && ['field', 'office', 'admin'].indexOf(s.role) >= 0)) return null;
        return A.client().rpc('med_watch_due').then(function (res) {
          if (my !== gen) return undefined;
          if (!isField()) return null;
          if (!res) return undefined;
          /* 一時の失敗は記録に流さない（圏外の現場の端末で自動の不具合報告を増やさない） */
          if (res.error) { var c = res.error && res.error.code; return DROP[c] === 1 ? null : undefined; }
          var d = window.MedWatch.dueRows(res.data);
          if (!d) return res.data && res.data.ok === false ? null : undefined;
          return d;
        });
      });
    });
  }
  function print(rows) {
    return JSON.stringify(rows.map(function (r) { return [r.id, r.day, r.result, r.points, r.all, r.kinds, r.name, r.room, r.on]; }));
  }
  function run() {
    lastAt = Date.now();
    try {
      if (busy > 0) return;   // 送っている間は読み直さない（送り終えた後の読み直しで合わせる）
      var M = window.SUMenu;
      if (typeof Promise === 'undefined' || !isField() || !M || typeof M.hasLogin !== 'function' || typeof M.loadAuth !== 'function' || !M.hasLogin()) { clear(); return; }
      var my = ++gen;
      var t = new Promise(function (ok) { setTimeout(function () { ok(undefined); }, TIMEOUT_MS); });
      Promise.race([fetchRows(my), t]).catch(function (e) { note('読む', e); return undefined; }).then(function (d) {
        if (my !== gen || d === undefined) return;   // 一時の失敗・時間切れは今の帯のまま（次の読み直しで合わせる）
        if (!d) { clear(); return; }
        var f = print(d.rows);
        var again = false;
        Object.keys(side).forEach(function (k) { if (side[k] && side[k].again) { again = true; side[k].again = false; } });
        if (st && f === fp && !again) return;   // 前と同じなら描き直さない（開け閉め・選んだ文字・焦点を崩さない）
        var names = d.rows.map(function (r) { return r.name; });
        st = { rows: d.rows, label: window.PatchDue.labeler(names, true) };
        var keep = { _done: side._done, _more: side._more };
        d.rows.forEach(function (r) { var k = keyOf(r); if (side[k]) keep[k] = side[k]; });
        side = keep; fp = f;
        paint();
      });
    } catch (e) { note('読む', e); clear(); }
  }

  function start() {
    try {
      if (document.readyState === 'complete') run();
      else window.addEventListener('load', run);
      var soon = function () { if (Date.now() - lastAt >= AGAIN_MS) run(); };
      /* 「戻る」で戻った時は、ログアウトした後かもしれないので、すぐ空にしてログインを確かめ直す */
      window.addEventListener('pageshow', function (e) { if (e && e.persisted) out(); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden) soon(); });
      setInterval(function () { if (!document.hidden) run(); }, EVERY_MS);
      /* 端末の用途・ログインが変わったら、氏名の入った帯をその場で空にしてから読み直す */
      window.addEventListener('storage', function (e) {
        if (!e || e.key === null || e.key === 'su_device_role' || /^sb-[a-z0-9]+-auth-token$/.test(String(e.key))) { clear(); busy = 0; run(); }
      });
    } catch (e) { /* 何もしない */ }
  }

  /* ログアウト（メニューの 'out'）・「戻る」で戻った時: すぐ世代を進めて帯を空にし、ログインを確かめ直す（確かめられるまで出さない） */
  function out() { try { clear(); busy = 0; run(); } catch (e) { /* そのまま */ } }

  window.SUMedWatchBand = { start: start, run: run, clear: clear, out: out, MSG_LOST: MSG_LOST, MSG_NG: MSG_NG, SHOW: SHOW, NOTE: NOTE, MSG_FAIL: MSG_FAIL, MSG_KEPT: MSG_KEPT, MSG_CLOSED: MSG_CLOSED };
  start();
})();
