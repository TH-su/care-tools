/*
 * su-help-send.js — 使い方の「困っていることから探す」で数えた回数（端末の控え su_help_q）を、メニューが開いた時に共通 DB へまとめて送る
 *                   （統合 0166 の help_note・2026-12-06 本人指示）
 * ════════════════════════════════════════════════════════════════
 * ★送るのは {日, 当たったか（hit／miss）, 言葉のまとまりの印（miss は '-'）, 回数} だけ。打った文字は控えにも無い（help-find.js が控えない）。
 *   形の合わない組は help-find-calc.js と同じ規則（clean）で捨ててから送る。
 * ★メニュー（index.html）が、ログインの部品（SUAuth）を読み込んだ後（su-menu.js がログインの記録のある端末だけ読む）に、
 *   ログインしている時だけ送る。この部品はログインの部品を自分では読み込まない。読み込みの後に最大90秒待ち、その後は10分ごとに試す。
 *   ログインしていない端末は控えたまま、次にログインした時に送る（9日より前の日の分はデータベースが受けないので捨てる）。
 *   送れた分だけを控えから引く（送っている間に増えた分は残る）。同じ端末の別のタブと同時に送らないよう、送る間は印（su_help_lock・タブの乱数と時刻だけ）を立てる。
 *   関数がまだ無い（データベースの準備前）時は黙って控えたまま残す。
 * ★見つからなかった言葉の語の印の控え（su_help_w・{"日|v-印": 回数}・2026-12-08 本人の決定 1）は、続けて統合 0184 の help_miss_note へ送る。
 *   送るのは {日, 語の印, 回数} だけ。関数が無い時は控えたまま。su_help_q の送りとは別に引く（片方が送れなくても、もう片方は送る）。
 * ★読み込むだけで効く・読み込めなくても画面は動く・例外を外に出さない・画面の動き・保存・通信には一切触れない。
 */
(function (root) {
  'use strict';
  if (root.SUHelpSend) return;
  var C = root.HelpFindCalc;
  root.SUHelpSend = { flush: function () {} };
  if (!C) return;
  var QKEY = 'su_help_q', WKEY = 'su_help_w', LKEY = 'su_help_lock', LOCK_MS = 60000, EVERY_MS = 600000, WAIT_MS = 90000;
  var me = String(Math.random()).slice(2, 12), sending = false;
  function note(e) { try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('su-help-send', e); } catch (x) { /* 何もしない */ } }
  function readQ() { try { return C.clean(JSON.parse(root.localStorage.getItem(QKEY) || '{}'), Date.now()); } catch (e) { return {}; } }
  function writeQ(q) {
    try {
      if (Object.keys(q).length) root.localStorage.setItem(QKEY, JSON.stringify(q));
      else root.localStorage.removeItem(QKEY);
    } catch (e) { /* 書けなくても画面は動く */ }
  }
  var hasW = typeof C.cleanW === 'function';
  function readW() { try { return hasW ? C.cleanW(JSON.parse(root.localStorage.getItem(WKEY) || '{}'), Date.now()) : {}; } catch (e) { return {}; } }
  function writeW(q) {
    try {
      if (Object.keys(q).length) root.localStorage.setItem(WKEY, JSON.stringify(q));
      else root.localStorage.removeItem(WKEY);
    } catch (e) { /* 書けなくても画面は動く */ }
  }
  function lockOf() {
    var v = String(root.localStorage.getItem(LKEY) || ''), i = v.indexOf(':');
    return i > 0 ? { who: v.slice(0, i), at: Number(v.slice(i + 1)) } : null;
  }
  function unlock() { try { var l = lockOf(); if (l && l.who === me) root.localStorage.removeItem(LKEY); } catch (e) { /* 何もしない */ } }
  function flush() {
    try {
      if (sending) return;
      var A = root.SUAuth;
      if (!A || typeof A.client !== 'function') return;
      var hq = !!root.localStorage.getItem(QKEY), hw = hasW && !!root.localStorage.getItem(WKEY);
      if (!hq && !hw) return;
      var q = hq ? readQ() : {}, w = hw ? readW() : {};
      if (hq) writeQ(q);   // 古い日・崩れた組を落とした形に書き直す
      if (hw) writeW(w);
      var batch = C.items(q), wbatch = hasW ? C.itemsW(w) : [];
      if (!batch.length && !wbatch.length) return;
      var lk = lockOf(), now = Date.now();
      if (lk && lk.who !== me && now - lk.at >= 0 && now - lk.at < LOCK_MS) return;
      root.localStorage.setItem(LKEY, me + ':' + now);
      sending = true;
      var c = A.client();
      var bad = function (r) { return r.error ? (/PGRST202|42883/.test(String(r.error.code || '')) ? 'missing' : 'error') : (!r.data || r.data.ok !== true ? 'ng' : ''); };
      Promise.resolve(c.auth.getSession()).then(function (s) {
        if (!(s && s.data && s.data.session)) return false;   // ログインしていない＝控えたまま
        var p1 = !batch.length ? Promise.resolve() : Promise.resolve(c.rpc('help_note', { p_items: batch })).then(function (r) {
          var b = bad(r || {});
          if (b === 'error') note(new Error('help_note ' + String(r.error.code || '').slice(0, 20)));
          if (!b) writeQ(C.subtract(readQ(), batch));   // 受けた行も捨てた行も、送った分は引く（捨てた行を何度も送らない）
        }).catch(note);
        return p1.then(function () {
          if (!wbatch.length) return;
          return Promise.resolve(c.rpc('help_miss_note', { p_items: wbatch })).then(function (r) {
            var b = bad(r || {});
            if (b === 'error') note(new Error('help_miss_note ' + String(r.error.code || '').slice(0, 20)));
            if (!b) writeW(C.subtractW(readW(), wbatch));
          }).catch(note);
        });
      }).catch(note).then(function () { sending = false; unlock(); });
    } catch (e) { sending = false; unlock(); note(e); }
  }
  root.SUHelpSend.flush = flush;
  /* ログインの部品が読み込まれるのを待つ（3秒ごと・最大90秒） */
  try {
    var t0 = Date.now();
    var wait = function () {
      try {
        if (root.SUAuth) { flush(); return; }
        if (Date.now() - t0 < WAIT_MS) setTimeout(wait, 3000);
      } catch (e) { /* 何もしない */ }
    };
    setTimeout(wait, 3000);
    setInterval(flush, EVERY_MS);
  } catch (e) { /* 何もしない */ }
})(typeof window !== 'undefined' ? window : this);
