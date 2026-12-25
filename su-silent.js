/*
 * su-silent.js — 空だった catch の記録（種類「空のcatch」）の回数を、日・画面・場所の名前ごとに端末で足し、
 *                ログインしている時に共通 DB へまとめて送る（統合 0161・2026-12-05 本人指示「共通DBへ送る道を作る」）
 * ════════════════════════════════════════════════════════════════
 * ★数えるのは、画面が1回ごとに呼ぶ SUSilent.hit(場所) だけ（ワークスケジュールの wsCatchNote_ が su-errors.js の note の間引き（同じ場所は30秒に1回）より
 *   前に呼ぶ＝起きた回数そのもの・反証レビュー指摘1）。場所の名前が「画面:c.<関数の名前>.<番号>」の形の時だけ数える。
 *   回数はメモリで足し、5秒ごと（と画面を閉じる・隠す時）にまとめて端末へ書く（1回ごとに端末へ書かない）。
 * ★端末に控えるのは {"日|画面|場所の名前": 回数} だけ（su_silent_q・300組まで・超えた新しい組は数えない）。
 *   氏名・中身・例外の文・端末の印は控えない・送らない。日は日本時間の YYYY-MM-DD。
 * ★送るのは、この画面がもうログインの部品（SUAuth）を読み込んでいてログインしている時だけ（この部品はログインの部品を読み込まない）。
 *   ログインしていない端末は控えたまま、次にログインした時に送る（9日より前の日の分はデータベースが受けないので捨てる）。
 *   読み込みの15秒後と、その後10分ごとに試す。同じ端末の別のタブと同時に送らないよう、答えを待つ間は印（su_silent_lock・タブの乱数と時刻だけ）を
 *   20秒ごとに立て直し（別のタブは30秒より新しい印があれば送らない）、自分の印だけを外す。答えが遅れても成功なら控えから引き、
 *   5分待っても答えが無い時だけ諦めて次の便へ回す。データベースが捨てた行があれば種類「su-silent」で記録する。
 *   送れた分（送った回数）だけを控えから引く（送っている間に増えた分は残る）。
 * ★読み込むだけで効く・読み込めなくても画面は動く・例外を外に出さない・画面の動き・保存・通信には一切触れない。
 *   自分の失敗は種類「su-silent」で記録する（「空のcatch」にしない＝自分の記録を数えて回り続けない）。
 */
(function (root) {
  'use strict';

  var KIND = '空のcatch';
  /* PURE_BEGIN 純関数（check/unit/su_silent_test.js） */
  var WHERE_RE = /^([a-z]{2,12}):(c\.[A-Za-z0-9_$]{1,34}\.[0-9]{1,4})$/;
  var MAX_KEYS = 300, MAX_N = 10000, KEEP_DAYS = 8;
  /* 日本時間の日（YYYY-MM-DD） */
  function jstDay(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 10); }
  /* 記録の場所（where）から [画面, 場所の名前]。形が違えば null */
  function parseWhere(w) {
    var m = typeof w === 'string' ? WHERE_RE.exec(w) : null;
    return m ? [m[1], m[2]] : null;
  }
  /* 控えの読み直し: 形の合う組だけ・回数は1〜MAX_N の整数・今日より先の日と KEEP_DAYS より前の日は捨てる */
  function clean(q, now) {
    var out = {}, n = 0, today = jstDay(now), oldest = jstDay(now - KEEP_DAYS * 86400000);
    if (!q || typeof q !== 'object' || Array.isArray(q)) return out;
    Object.keys(q).forEach(function (k) {
      if (n >= MAX_KEYS) return;
      var p = k.split('|'), v = q[k];
      if (p.length !== 3 || !/^\d{4}-\d{2}-\d{2}$/.test(p[0]) || p[0] > today || p[0] < oldest) return;
      if (!parseWhere(p[1] + ':' + p[2])) return;
      if (typeof v !== 'number' || !isFinite(v) || v < 1 || Math.floor(v) !== v) return;
      out[k] = Math.min(v, MAX_N); n++;
    });
    return out;
  }
  /* 1回分を足した新しい控え（組が多すぎる時は新しい組を足さない） */
  function bump(q, where, now, times) {
    var pw = parseWhere(where);
    if (!pw) return q;
    var add = (typeof times === 'number' && isFinite(times) && times >= 1) ? Math.floor(times) : 1;
    var k = jstDay(now) + '|' + pw[0] + '|' + pw[1], out = {}, n = 0;
    Object.keys(q).forEach(function (x) { out[x] = q[x]; n++; });
    if (out[k] == null && n >= MAX_KEYS) return out;
    out[k] = Math.min((out[k] || 0) + add, MAX_N);
    return out;
  }
  /* メモリの足し込み（{日|画面|場所: 回数}）を控えへ足した新しい控え */
  function merge(q, pend) {
    var out = q;
    Object.keys(pend).forEach(function (k) {
      var p = k.split('|');
      if (p.length !== 3) return;
      out = bumpKey(out, k, pend[k]);
    });
    return out;
  }
  function bumpKey(q, k, times) {
    var out = {}, n = 0;
    Object.keys(q).forEach(function (x) { out[x] = q[x]; n++; });
    if (out[k] == null && n >= MAX_KEYS) return out;
    out[k] = Math.min((out[k] || 0) + times, MAX_N);
    return out;
  }
  /* 送る行（100行まで）: [{k:'catch', a:画面, w:場所の名前, d:日, n:回数}] */
  function items(q) {
    return Object.keys(q).sort().slice(0, 100).map(function (k) {
      var p = k.split('|');
      return { k: 'catch', a: p[1], w: p[2], d: p[0], n: q[k] };
    });
  }
  /* 送れた分を引いた新しい控え（送った回数だけ引く・送っている間に増えた分は残る） */
  function subtract(q, sent) {
    var out = {};
    Object.keys(q).forEach(function (k) { out[k] = q[k]; });
    sent.forEach(function (e) {
      var k = e.d + '|' + e.a + '|' + e.w;
      if (out[k] == null) return;
      var left = out[k] - e.n;
      if (left > 0) out[k] = left; else delete out[k];
    });
    return out;
  }
  /* PURE_END */

  var api = { KIND: KIND, jstDay: jstDay, parseWhere: parseWhere, clean: clean, bump: bump, merge: merge, items: items, subtract: subtract, hit: function () {}, flush: function () {} };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  if (root.SUSilent) return;
  root.SUSilent = api;

  var QKEY = 'su_silent_q', LKEY = 'su_silent_lock', LOCK_MS = 30000, EVERY_MS = 600000;
  function readQ() {
    try { return clean(JSON.parse(root.localStorage.getItem(QKEY) || '{}'), Date.now()); } catch (e) { return {}; }
  }
  function writeQ(q) {
    try {
      if (Object.keys(q).length) root.localStorage.setItem(QKEY, JSON.stringify(q));
      else root.localStorage.removeItem(QKEY);
    } catch (e) { /* 控えられなくても画面は動く（数えない） */ }
  }
  function note(e) { try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('su-silent', e); } catch (x) { /* 何もしない */ } }

  /* メモリの足し込み（日|画面|場所 → 回数）。5秒ごと・画面を閉じる/隠す時・送る前に端末の控えへ書く */
  var pend = {}, pendKeys = 0, saveTimer = null, SAVE_MS = 5000;
  function save() {
    try {
      saveTimer = null;
      if (!pendKeys) return;
      var p = pend; pend = {}; pendKeys = 0;
      writeQ(merge(readQ(), p));
    } catch (e) { /* 書けなくても画面は動く（数えない） */ }
  }
  api.hit = function (where) {
    try {
      var pw = parseWhere(where);
      if (!pw) return;
      var k = jstDay(Date.now()) + '|' + pw[0] + '|' + pw[1];
      if (pend[k] == null) { if (pendKeys >= MAX_KEYS) return; pend[k] = 0; pendKeys++; }
      if (pend[k] < MAX_N) pend[k]++;
      if (!saveTimer) saveTimer = setTimeout(save, SAVE_MS);
    } catch (e) { /* 数えられなくても何もしない */ }
  };

  /* 送っている間の印は「持ち主の印:時刻」。自分の印の時だけ外す（別のタブの印を外さない・反証レビュー指摘2）。
     答えを待つ間は20秒ごとに印を立て直し（別のタブが30秒で同じ分を送り直さない）、答えが遅れて届いても成功なら控えから引く
     （時間切れで捨てて同じ回数を送り直さない・反証レビュー2回目の指摘1）。5分（立て直し15回）待っても答えが無い時だけ諦めて、
     印を外し次の便に回す（その後に遅れて成功が届いた時だけ二重に数えうる＝仮置き） */
  var sending = false, me = String(Math.random()).slice(2, 12), KEEP_MS = 20000, KEEP_MAX = 15;
  function lockOf() {
    var v = String(root.localStorage.getItem(LKEY) || ''), i = v.indexOf(':');
    return i > 0 ? { who: v.slice(0, i), at: Number(v.slice(i + 1)) } : null;
  }
  function flush() {
    try {
      if (sending) return;
      save();
      var A = root.SUAuth;
      if (!A || typeof A.client !== 'function') return;
      var q = readQ();
      writeQ(q);   /* 古い日・崩れた組を落とした形に書き直す */
      var batch = items(q);
      if (!batch.length) return;
      var lk = lockOf(), now = Date.now();
      if (lk && lk.who !== me && now - lk.at >= 0 && now - lk.at < LOCK_MS) return;
      root.localStorage.setItem(LKEY, me + ':' + now);
      sending = true;
      var c = A.client(), done = false, tm = null, kept = 0;
      var finish = function () {
        if (done) return; done = true;
        try { clearTimeout(tm); } catch (e) { /* 何もしない */ }
        sending = false;
        try { var l = lockOf(); if (l && l.who === me) root.localStorage.removeItem(LKEY); } catch (e) { /* 何もしない */ }
      };
      var keep = function () {
        try {
          if (done) return;
          if (++kept >= KEEP_MAX) { finish(); return; }
          var l = lockOf();
          if (!l || l.who === me) root.localStorage.setItem(LKEY, me + ':' + Date.now());
          tm = setTimeout(keep, KEEP_MS);
        } catch (e) { finish(); }
      };
      tm = setTimeout(keep, KEEP_MS);
      Promise.resolve(c.auth.getSession()).then(function (s) {
        if (!(s && s.data && s.data.session)) return null;   // ログインしていない＝控えたまま
        return Promise.resolve(c.rpc('silent_note', { p_items: batch }));
      }).then(function (r) {
        if (!r) return;
        if (r.error) { if (!/PGRST202|42883/.test(String(r.error.code || ''))) note(new Error('silent_note ' + String(r.error.code || '').slice(0, 20))); return; }
        if (!r.data || r.data.ok !== true) return;
        /* 受けた行も捨てた行（古い日・形の違い）も、送った分は控えから引く（捨てた行を何度も送らない）。捨てた行があったことは記録に残す（指摘3） */
        writeQ(subtract(readQ(), batch));
        if (typeof r.data.dropped === 'number' && r.data.dropped > 0) note(new Error('silent_note dropped ' + Math.floor(r.data.dropped)));
      }).catch(note).then(finish);
    } catch (e) { sending = false; note(e); }
  }
  api.flush = flush;

  try {
    root.addEventListener('pagehide', save);
    root.document.addEventListener('visibilitychange', function () { if (root.document.visibilityState === 'hidden') save(); });
  } catch (e) { /* 何もしない */ }
  try {
    setTimeout(flush, 15000);
    setInterval(flush, EVERY_MS);
  } catch (e) { /* 何もしない */ }
})(typeof window !== 'undefined' ? window : this);
