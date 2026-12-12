/*
 * help-start.js — 使い方の頁（help.html）の「最初の30分で覚える5つ」を、役割ごとに1つずつ送って見せる部品（2026-12-09 本人指示・文と絵は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 1. 役割は4つ（介護職 care・看護職 nurse・事務所 office・管理者 admin）。手順の文と絵は help.html の中にあり（id="first-<役割>" の箱に
 *    5つの li）、この部品は二重に持たない。部品が読めない時は、4つの役割の5つの手順が全部そのまま読める。
 * 2. 住所の ?start=<役割> で、その役割の手順を開いて見出しへ移る（招待の紙の QR から1押しで来る）。受ける値は ROLES の4つだけ
 *    （決まっていない値では何もしない・値を画面に書かない）。
 * 3. 再読み込みで今いる役割と手順の番号に戻す（端末に残すのは鍵 su_help_start の「役割:番号」だけ・決まった値だけ受ける・
 *    住所の ?start= の役割が先で、控えが同じ役割の時だけ番号を戻す）。
 * 4. 「最後まで見た」は、この頁を開いてから、その役割の1〜5を全部見て、次へで5へ進んだ時（戻した位置・住所で開いた位置からは数えない）。
 *    1つの頁で役割ごとに1回だけ、使い方で探した回数と同じ控え su_help_q に印 s30-<役割> の回数だけを足す（日と印と回数だけ・中身なし）。
 *    控えはメニュー（su-help-send.js）がログインしている時に共通 DB（統合 0166 の help_note）へ送り、管理者は写しの見比べで見る（help-stats.js）。
 * 5. 「ここで分からなかった」（2026-12-09 本人指示・文と位置は仮置き）: 各手順の前へ・次への段に1つ。押すと、今の役割・手順の番号・端末の種類
 *    （phone・tablet・pc の3つ・画面の短い辺の幅と触れる画面かだけで決める）を、同じ控え su_help_q に印 s30q-<役割>-<番号>-<端末> の hit として1回足す
 *    （氏名・端末の印・押した時刻は持たない・同じ頁で同じ手順は1回だけ・控えに入らなかった時は「受け取りました」と出さない）。管理者は写しの見比べで手順ごとの数を見て（help-stats.js）、
 *    毎月1日の定期タスク（check/routine/monthly-help-stuck.md）が前の月の多い手順の上位3つ（stuckTop）の書き直しの下書き PR を作る（check/help-rewrite.mjs・2026-12-12）。
 * ★文字は textContent だけ。例外を外に出さない。画面の動き・保存・通信には触れない（数えるのは端末の控えに足すだけ）。
 */
(function (root) {
  'use strict';
  var ROLES = ['care', 'nurse', 'office', 'admin'];
  var STEPS = 5, QKEY = 'su_help_q', VKEY = 'su_help_start';

  /* ── 純関数（試験 check/unit/help_start30_test.js） ── */
  function roleOk(r) { return typeof r === 'string' && ROLES.indexOf(r) >= 0; }
  /* 住所の ?start=<役割>（決まった4つだけ） */
  function fromQuery(search) {
    var m = /[?&]start=([a-z]{1,10})(?:&|$)/.exec(String(search || ''));
    return m && roleOk(m[1]) ? m[1] : null;
  }
  /* 控えの「役割:番号」→ {r, s}（形の合わない値は null） */
  function parseView(v) {
    var m = /^([a-z]{1,10}):([1-5])$/.exec(String(v || ''));
    return m && roleOk(m[1]) ? { r: m[1], s: Number(m[2]) } : null;
  }
  /* 数える印（help_note の印の形 ^[a-z][a-z0-9-]{0,23}$ に収まる） */
  function topicOf(r) { return roleOk(r) ? 's30-' + r : null; }
  /* 最後まで見たか: 1〜STEPS を全部見て、次へで最後へ進んだ時だけ */
  function isDone(seen, step, byNext) {
    if (!byNext || step !== STEPS || !seen) return false;
    for (var i = 1; i <= STEPS; i++) if (!seen[i]) return false;
    return true;
  }
  /* 端末の種類（w は画面（screen）の短い辺の CSS の幅＝縦横の向きと表示の拡大に左右されない・touch は触れる画面か）:
     触れる画面で短い辺が 600 未満は phone、触れる画面で 1100 未満は tablet、ほか（触れない画面・大きな画面）は pc */
  var DEVS = ['phone', 'tablet', 'pc'];
  function devOf(w, touch) {
    w = Number(w) || 0;
    if (!touch || w <= 0) return 'pc';
    if (w < 600) return 'phone';
    if (w < 1100) return 'tablet';
    return 'pc';
  }
  /* 「ここで分からなかった」の印（help_note の印の形に収まる・最長 s30q-office-5-tablet の20字） */
  function stuckTopic(r, s, dev) {
    if (!roleOk(r) || !(s >= 1 && s <= STEPS && Math.floor(s) === s) || DEVS.indexOf(dev) < 0) return null;
    return 's30q-' + r + '-' + s + '-' + dev;
  }
  function parseStuck(t) {
    var m = /^s30q-([a-z]{1,10})-([1-5])-([a-z]{1,10})$/.exec(String(t || ''));
    return m && roleOk(m[1]) && DEVS.indexOf(m[3]) >= 0 ? { r: m[1], s: Number(m[2]), dev: m[3] } : null;
  }
  var ROLE_LABEL = { care: '介護職', nurse: '看護職', office: '事務所', admin: '管理者' };
  var DEV_LABEL = { phone: 'スマートフォン', tablet: 'タブレット', pc: 'PC' };
  /* 回数の行（help_counts_get の rows [{kind, topic, n}]）→ 手順ごとの数（役割×番号・端末の内訳）。知らない印は捨てる */
  function stuckTable(rows) {
    var map = {};
    (Array.isArray(rows) ? rows : []).forEach(function (x) {
      if (!x || x.kind !== 'hit') return;
      var p = parseStuck(x.topic), n = Math.max(0, Math.floor(Number(x.n) || 0));
      if (!p || !n) return;
      var k = p.r + '-' + p.s;
      if (!map[k]) map[k] = { r: p.r, s: p.s, role: ROLE_LABEL[p.r], n: 0, dev: { phone: 0, tablet: 0, pc: 0 } };
      map[k].n += n; map[k].dev[p.dev] += n;
    });
    var out = Object.keys(map).map(function (k) { return map[k]; });
    out.sort(function (a, b) { return b.n - a.n || ROLES.indexOf(a.r) - ROLES.indexOf(b.r) || a.s - b.s; });
    return out;
  }
  /* 上位 n（既定3）。並びが同じ数の時は役割の順・番号の順。title は手順の見出しの対応（{ 'care-1': '…' }・無ければ番号だけ） */
  function stuckTop(rows, n, title) {
    var list = stuckTable(rows).slice(0, n == null ? 3 : n);
    return list.map(function (x, i) {
      var t = title && typeof title[x.r + '-' + x.s] === 'string' ? '「' + title[x.r + '-' + x.s] + '」' : '';
      var d = DEVS.filter(function (k) { return x.dev[k]; }).map(function (k) { return DEV_LABEL[k] + ' ' + x.dev[k]; }).join('・');
      return { rank: i + 1, r: x.r, s: x.s, n: x.n, dev: x.dev, text: (i + 1) + '. ' + x.role + 'の' + x.s + '番目' + t + ' … ' + x.n + '回（' + d + '）' };
    });
  }
  var api = { DEVS: DEVS, devOf: devOf, stuckTopic: stuckTopic, parseStuck: parseStuck, stuckTable: stuckTable, stuckTop: stuckTop, ROLES: ROLES, STEPS: STEPS, roleOk: roleOk, fromQuery: fromQuery, parseView: parseView, topicOf: topicOf, isDone: isDone };
  root.HelpStart = api;
  if (typeof document === 'undefined') return;

  function note(e) { try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('help-start', e); } catch (x) { /* 何もしない */ } }
  function $(id) { return document.getElementById(id); }

  var cur = null, step = 1, seen = {}, counted = {}, stuck = {};

  function saveView() { try { root.localStorage.setItem(VKEY, cur + ':' + step); } catch (e) { /* 残せなくても動く */ } }
  function count(r) {
    try {
      if (counted[r]) return;
      counted[r] = true;
      addHit(topicOf(r));
    } catch (e) { note(e); }
  }
  function addHit(t) {
    var C = root.HelpFindCalc;
    if (!C || typeof C.bump !== 'function' || !t) return false;
    var raw = null;
    try { raw = JSON.parse(root.localStorage.getItem(QKEY) || '{}'); } catch (e) { raw = {}; }   // 壊れた控えは空から数え直す
    var now = Date.now(), q = C.clean(raw, now), q2 = C.bump(q, { k: 'hit', t: t }, now);
    /* 控えの組が多すぎて足せなかった時は入っていない（「受け取りました」と出さない） */
    var k = Object.keys(q2).filter(function (x) { return x.slice(-(t.length + 5)) === '|hit|' + t; })[0];
    if (!k || (q2[k] || 0) <= (q[k] || 0)) return false;
    root.localStorage.setItem(QKEY, JSON.stringify(q2));
    return true;
  }
  function devNow() {
    try {
      var sc = root.screen || {}, w = Math.min(Number(sc.width) || 0, Number(sc.height) || 0) || root.innerWidth || 0;
      var touch = !!(root.matchMedia && root.matchMedia('(pointer: coarse)').matches) || ((root.navigator && root.navigator.maxTouchPoints) || 0) > 0;
      return devOf(w, touch);
    } catch (e) { return 'pc'; }
  }
  /* 「ここで分からなかった」を今の手順に合わせる（押した手順は、同じ頁では押せない形にして受け取った文を出す） */
  /* 押せなくしても焦点を外さないよう disabled ではなく aria-disabled で止める */
  function syncStuck(r, failed) {
    var b = $('fs-q-' + r), m = $('fs-qm-' + r), done = !!stuck[r + '-' + step];
    if (b) { b.hidden = false; b.setAttribute('aria-disabled', done ? 'true' : 'false'); b.setAttribute('aria-pressed', done ? 'true' : 'false'); }
    if (m) m.textContent = done ? 'この手順で分からなかったことを受け取りました。手順の見直しに使います。今すぐ困っている時は、近くの職員か管理者に聞いてください。'
      : failed ? 'この端末では受け取れませんでした。今すぐ困っている時は、近くの職員か管理者に聞いてください。' : '';
  }
  function pressStuck(r) {
    try {
      if (r !== cur || stuck[r + '-' + step]) return;
      var t = stuckTopic(r, step, devNow());
      if (!t) return;
      if (addHit(t)) stuck[r + '-' + step] = true;   // 控えに入った時だけ「受け取りました」
      else { syncStuck(r, true); return; }
    } catch (e) { note(e); syncStuck(r, true); return; }
    syncStuck(r);
  }
  function show(r, s, byNext) {
    if (!roleOk(r)) return;
    if (r !== cur) seen = {};
    cur = r; step = Math.min(Math.max(1, s | 0), STEPS);
    seen[step] = true;
    ROLES.forEach(function (x) {
      var b = $('fs-b-' + x), box = $('first-' + x);
      if (b) b.setAttribute('aria-pressed', x === r ? 'true' : 'false');
      if (box) box.hidden = x !== r;
    });
    var box = $('first-' + r);
    var items = box ? box.querySelectorAll('ol.fs-steps > li') : [];
    for (var i = 0; i < items.length; i++) items[i].hidden = (i + 1) !== step;
    /* 前へ・次へは今の手順の文のすぐ下へ移す（PC では絵の横・スマートフォンでは絵の上＝読み終えた所で押せる） */
    var nav = $('fs-nav-' + r), txt = items[step - 1] ? items[step - 1].querySelector('.fs-txt') : null;
    if (nav && txt && nav.parentNode !== txt) txt.appendChild(nav);
    var qp = $('fs-qp-' + r);
    if (qp && txt && qp.parentNode !== txt) txt.appendChild(qp);
    var endp = $('fs-end-' + r);
    if (endp && txt && endp.parentNode !== txt) txt.appendChild(endp);
    var pos = $('fs-pos-' + r);
    if (pos) pos.textContent = step + ' / ' + STEPS;
    var prev = $('fs-prev-' + r), next = $('fs-next-' + r), end = $('fs-end-' + r);
    if (prev) prev.disabled = step === 1;
    if (next) next.hidden = step === STEPS;
    if (end) end.hidden = step !== STEPS;
    saveView();
    syncStuck(r);
    if (isDone(seen, step, byNext)) count(r);
  }
  function focusStep() {
    try { var h = document.querySelector('#first-' + cur + ' ol.fs-steps > li:not([hidden]) .fs-h'); if (h) h.focus({ preventScroll: false }); } catch (e) { /* 何もしない */ }
  }
  /* 開き方が再読み込みか戻る・進むか（新しく開いた時は控えへ戻さない。共有の現場スマホで前の人の続きから始めないため） */
  function isReturn() {
    try {
      var pf = root.performance;
      var n = pf && pf.getEntriesByType ? pf.getEntriesByType('navigation')[0] : null;
      if (n) return n.type === 'reload' || n.type === 'back_forward';
      return !!(pf && pf.navigation && (pf.navigation.type === 1 || pf.navigation.type === 2));
    } catch (e) { return false; }
  }
  /* 手順の箱を縮めると、その下で先に節へ移っていた所（?sec=・?t=・# で開いた時）が上へずれる。
     焦点のある要素（無ければ画面の上の要素）の画面上の位置を縮める前後で比べ、ずれた分だけ戻す（ブラウザの自動の補正に頼らない） */
  function keepPlace(wrap, fn) {
    var a = null, t0 = null;
    try {
      if ((root.scrollY || root.pageYOffset || 0) > 0) {
        a = document.activeElement;
        if (!a || a === document.body || a === document.documentElement) a = document.elementFromPoint ? document.elementFromPoint(8, 8) : null;
        if (a && wrap.contains(a)) a = null;
        if (a && a.getBoundingClientRect) t0 = a.getBoundingClientRect().top;
      }
    } catch (e) { a = null; }
    fn();
    try {
      if (a && t0 !== null && document.documentElement.contains(a)) {
        var d = a.getBoundingClientRect().top - t0;
        if (Math.abs(d) > 1 && root.scrollBy) root.scrollBy(0, d);
      }
    } catch (e) { note(e); }
  }
  function boot() {
    try {
      var wrap = $('fs-box');
      if (!wrap) return;
      /* ?start= の時は自分で「最初の30分」の見出しへ移るので位置は戻さない */
      if (fromQuery(root.location && root.location.search)) setup(wrap);
      else keepPlace(wrap, function () { setup(wrap); });
    } catch (e) { note(e); }
  }
  function setup(wrap) {
    try {
      wrap.classList.add('fs-on');   // 部品が動く時だけ、1つずつ送る形にする（動かない時は全部の手順が読める）
      ROLES.forEach(function (r) {
        var b = $('fs-b-' + r);
        if (b) { b.hidden = false; b.addEventListener('click', function () { show(r, 1, false); focusStep(); }); }
        var prev = $('fs-prev-' + r), next = $('fs-next-' + r);
        if (prev) prev.addEventListener('click', function () { show(r, step - 1, false); focusStep(); });
        if (next) next.addEventListener('click', function () { show(r, step + 1, true); focusStep(); });
        var qb = $('fs-q-' + r);
        if (qb) qb.addEventListener('click', function () { pressStuck(r); });
      });
      var q = fromQuery(root.location && root.location.search);
      var v = null;
      try { v = parseView(root.localStorage.getItem(VKEY)); } catch (e) { v = null; }
      if (q) {
        /* 住所の役割が先。再読み込み・戻るで同じ役割を見ていた時だけ、その番号に戻す（新しく開いた時は1から） */
        show(q, v && v.r === q && isReturn() ? v.s : 1, false);
        var h = $('h-first');
        if (h) { if (h.scrollIntoView) h.scrollIntoView({ block: 'start' }); if (h.focus) h.focus({ preventScroll: true }); }
        return;
      }
      if (v && isReturn()) show(v.r, v.s, false);
      else {   // 新しく開いた時・役割をまだ選んでいない時は、手順を出さずに役割のボタンだけを並べる
        ROLES.forEach(function (r) { var box = $('first-' + r); if (box) box.hidden = true; });
      }
    } catch (e) { note(e); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : this);
