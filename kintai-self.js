/*
 * kintai-self.js — 自分の勤怠（職員本人のスマホの画面・kintai-self.html）の動き（2026-11-20 新設・契約 ROOT-v5-freee.md「段5」・care-backend 統合 0114）
 * 1. 住所の # の後ろの番号（c=40字の16進＝QR か 8文字）を読んだらすぐ住所から消す。番号はメモリだけに持つ
 * 2. 登録: 受け口 kintai-self へ {op:'redeem', code, pin} を送り、返った鍵だけを端末に置く（localStorage の kintai_self_key）。続けて同じ暗証番号で開く
 * 3. 開くたびに暗証番号 → 受け口が返した「開いている印」はメモリだけ。2分さわらない・「閉じる」で印・表示名・勤怠・有給・申請を捨て、画面からも消す
 * 4. 勤怠は kintai-calc.js の computeMonth、有給は kintai-leave.js で数える（管理画面と同じ部品）。申請は受け口へ出し、一覧を読み直す
 * 5. v6（統合 0125）: 開いた時に事務所からの打刻漏れの知らせ（op notices）を1回読み、上に帯を出す（決まった文だけ・その日の打刻がそろったら出さない・帯から打刻の直しを開ける）。
 *    申請に「休暇」（有休の1日・半日・時間単位・特別休暇・代休・振替）を足した。有給の残りは時間単位で取った分も引く（受け口が absences を返す時）
 * ★端末に置くのは鍵とタブの印（kintai_self_tab）だけ。表示はすべて textContent と createElement（HTML の代入は使わない）。console は使わない。
 */
(function () {
  'use strict';
  var ENDPOINT = 'https://jhbernqawjrzqwrmqrih.supabase.co/functions/v1/kintai-self';
  var PUBLISHABLE = 'sb_publishable_D8mWQenb7E8q7q6On45HaQ_GKxAE_zI';   // su-auth.js と同じ公開用の鍵（これだけでは何も読めない）
  var KEY_LS = 'kintai_self_key', TAB_LS = 'kintai_self_tab';
  var TABS = ['days', 'leave', 'req', 'slip', 'ext', 'visit', 'pass', 'mypin'];   /* 'ext' は予定と打刻（kintai-self-ext.js・統合 0289・2026-12-31・担当のある人だけメニューに出る） */   /* 'pass' は打刻のパスコード（統合 0256・2026-12-24） */   /* 'visit' は支援の時間（kintai-self-visit.js・統合 0193・2026-12-10・許可のある人だけボタンが出る） */   /* 'slip' は給与明細（kintai-self-slip.js・統合 0145・2026-11-28） */
  /* 2026-12-09 本人指示（freee勤怠管理Plus の従業員画面（スマホ）の型）: 開くとメニュー（全幅の青いボタンの縦並び）→ 各画面 →「メニューへ」。
     4つの画面（TABS）とメニューを合わせた並び。端末に残すタブの印もこの中の値だけ（それ以外はメニュー） */
  var PANES = ['menu'].concat(TABS);
  var TITLE = { menu: 'メニュー', days: 'タイムカード', leave: '休暇残数', req: '申請種別選択', slip: '給与明細', ext: '予定と打刻', visit: '支援の時間', pass: '打刻のパスコード', mypin: '暗証番号・スマホの登録' };
  var RQ_TITLE = { punch: '打刻申請', overtime: '時間外勤務申請', leave: '休暇申請', month: '勤怠確認', xr: '補助項目申請', list: '申請確認' };
  var S = window.KintaiSelfCalc, C = window.KintaiCalc, L = window.KintaiLeave;
  var $ = function (id) { return document.getElementById(id); };

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* 消せない端末は次の登録で上書き */ } }

  var VIEWS = ['loading', 'broken', 'enroll', 'pin', 'app'];
  var VIEW_TITLE = { loading: '自分の勤怠', broken: '自分の勤怠', enroll: 'このスマホの登録', pin: '暗証番号' };
  function show(name) {
    VIEWS.forEach(function (v) { $('v-' + v).hidden = v !== name; }); headBtns(name === 'app'); $('who').hidden = name !== 'app';
    if (VIEW_TITLE[name]) scr(VIEW_TITLE[name]);
  }
  /* 見出しのボタン（2026-12-30 本人指示）: 開いている間、メニューの画面では「閉じる」、ほかの画面では「メニュー」だけを出す */
  function headBtns(on) { $('b-close').hidden = !on || tab !== 'menu'; $('b-top-menu').hidden = !on || tab === 'menu'; }
  /* 見出しの下の「今の画面の名前」（2026-12-09） */
  function scr(t) { var s = $('scr'); if (s && s.textContent !== t) s.textContent = t; }
  function msg(id, text, kind) { var el = $(id); el.textContent = text || ''; el.hidden = !text; if (kind) el.className = 'msg ' + kind; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  if (!S || !C || !L) { show('broken'); return; }

  // ① 番号を読んで、すぐ住所から消す
  var code = S.codeFromHash(location.hash);
  if (location.hash) { try { history.replaceState(null, '', location.pathname); } catch (e) { /* 古い端末では消せないこともある（番号は1回限り） */ } }

  // 状態（メモリだけ）
  var key = lsGet(KEY_LS);
  if (key && !/^[0-9a-f]{64}$/.test(key)) { lsDel(KEY_LS); key = null; }
  var open = null, months = {}, curYm = null, viewYm = null, leaveData = null, reqRows = null, gen = 0, busy = false;
  var notices = null;   /* v6: 知らせ（受け口の行・メモリだけ） */
  var tab = PANES.indexOf(lsGet(TAB_LS)) >= 0 ? lsGet(TAB_LS) : 'menu';
  var reqOn = false;   /* 各種申請を出してよい人か（事務所が勤怠管理で職員ごとに決める・統合 0281・受け口が開く時の答えで返す・初めは出さない） */
  var viewOn = false;   /* 事務所が「メニューとタイムカード」を表示にした人か（統合 0294・受け口の punch_state の view・メモリだけ・初めは出さない） */
  function menuOn() { return S.MENU_OPEN === true || viewOn; }
  var rqv = 'menu';   /* 各種申請の中の画面（menu＝申請種別選択・form・xr・list）。画面の中だけ（端末に残さない） */
  var lastReq = null;   // 送り直しの印（同じ中身の送り直しは同じ client_id）

  /* つながっていないと端末が知らせている時だけ true（su-net.js の SUNet・部品が無い・分からない時は false＝今までどおり送る） */
  var offJson = null;   /* つながっていないので止めた時の申請の中身（メモリだけ・同じ中身の2回目を通すため） */
  /* つながったら、出したままの「つながっていません」の文だけを消す（ほかの文は消さない） */
  window.addEventListener('online', function () {
    ['rq-msg', 'xr-msg', 'xr-msg2'].forEach(function (id) { var m = $(id); if (m && m.textContent === S.errorText('offline')) { m.textContent = ''; m.hidden = true; } });
  });
  function offlineNow() { try { return !!(window.SUNet && window.SUNet.isOffline()); } catch (e) { return false; } }

  async function call(op, payload) {
    var body = { op: op }, k;
    for (k in payload) body[k] = payload[k];
    var res, j = null;
    try {
      res = await fetch(ENDPOINT, { method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json', apikey: PUBLISHABLE }, body: JSON.stringify(body) });
    } catch (e) { return { ok: false, error: 'net' }; }
    try { j = await res.json(); } catch (e) { j = null; }
    if (!j || typeof j !== 'object') return { ok: false, error: res.ok ? 'server' : 'net' };
    if (j.ok !== true && typeof j.error !== 'string') j.error = 'server';
    return j;
  }
  // 鍵が使えない・閉じた時は、どの画面からでも同じ所へ戻す
  function handleAuth(r) {
    if (r && r.error === 'nokey') { forgetLocal(); lock(''); msg('enroll-msg', S.errorText('nokey'), 'ng'); return true; }   // 先に中身を捨ててから知らせる
    if (r && r.error === 'closed') { lock(S.errorText('closed')); return true; }
    if (r && r.error === 'inactive') { lock(S.errorText('inactive')); return true; }   // 鍵は消さず、中身を捨てて暗証番号の画面のまま止める
    return false;
  }

  // ── 閉じる（印と中身をメモリと画面から捨てる）──
  var idleTimer = null;
  function lock(text) {
    gen++;
    open = null; months = {}; curYm = null; viewYm = null; leaveData = null; reqRows = null; lastReq = null; notices = null; monthWait = {}; boxLeave = null; boxWait = null;
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    ['days-head', 'days-list', 'leave-box', 'req-list', 'nt-box'].forEach(function (id) { clear($(id)); });
    rqView('menu'); setCount(0); msg('rq-lmsg', '');   /* 各種申請は申請種別選択へ戻し、承認待ちの数も捨てる（2026-12-09） */
    clear($('need-box')); $('need-box').hidden = true;   /* 確かめが要る日の帯も捨てる（2026-11-27） */
    $('nt-box').hidden = true; $('rq-lv-remain').textContent = '';
    $('who').textContent = '';
    $('f-req').reset(); kindChanged(); msg('rq-msg', ''); msg('app-msg', '');
    $('in-pin').value = ''; clearPass(); clearMyPin(); setReqOn(false); viewOn = false;
    if (window.KintaiSelfBoard) window.KintaiSelfBoard.reset();
    if (window.KintaiSelfSlip) window.KintaiSelfSlip.reset();
    if (window.KintaiSelfPunch) window.KintaiSelfPunch.reset();   /* 打刻の箱も隠して捨てる（2026-12-30） */
    if (window.KintaiSelfExt) window.KintaiSelfExt.reset();   /* 予定と打刻の中身も捨てる（2026-12-31） */
    if (window.KintaiSelfVisit) window.KintaiSelfVisit.reset();   /* 支援の時間の中身も捨てる（2026-12-10） */   /* 給与明細の中身も捨てる（2026-11-28） */   /* 段B（統合 0130）: お知らせと補助項目の申請の中身も捨てる */
    msg('pin-msg', text || '', text ? 'warn' : null);
    if (key) show('pin'); else showEnroll();
  }
  function touch() {
    if (!open) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(function () { lock('2分間さわらなかったため閉じました。暗証番号を入れ直してください。'); }, S.IDLE_MS);
  }
  ['pointerdown', 'keydown', 'input', 'scroll', 'touchstart'].forEach(function (ev) { document.addEventListener(ev, touch, { passive: true, capture: true }); });
  // 隠れている間に2分を過ぎていたら、戻った時に閉じる（タイマーが止まる端末がある）
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (open && hiddenAt && Date.now() - hiddenAt >= S.IDLE_MS) lock('しばらく開いていなかったため閉じました。暗証番号を入れ直してください。');
    hiddenAt = 0;
  });
  function forgetLocal() { key = null; lsDel(KEY_LS); open = null; }

  // ── 登録 ──
  function showEnroll() {
    $('fld-code').hidden = !!code && /^[0-9a-f]{40}$/.test(code);
    $('code-from-qr').hidden = !(code && /^[0-9a-f]{40}$/.test(code));
    if (code && !/^[0-9a-f]{40}$/.test(code)) $('in-code').value = code;
    show('enroll');
  }
  $('f-enroll').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (busy) return;
    var c = code && /^[0-9a-f]{40}$/.test(code) ? code : S.shortOf($('in-code').value);
    if (!c) { msg('enroll-msg', '登録の番号（8文字）を確かめてください。', 'ng'); return; }
    var p1 = $('in-pin1').value, p2 = $('in-pin2').value, bad = S.pinProblem(p1, p2);
    if (bad) { msg('enroll-msg', bad, 'ng'); return; }
    busy = true; $('b-enroll').disabled = true; msg('enroll-msg', '');
    var r = await call('redeem', { code: c, pin: p1 });
    busy = false; $('b-enroll').disabled = false;
    if (r.ok !== true || typeof r.key !== 'string' || !/^[0-9a-f]{64}$/.test(r.key)) {
      if (r.error === 'invalid' || r.error === 'limited') { code = ''; $('fld-code').hidden = false; $('code-from-qr').hidden = true; }
      msg('enroll-msg', S.errorText(r.ok === true ? 'server' : r.error), 'ng'); return;
    }
    code = '';
    var old = key;
    key = r.key;
    // 前の登録（このスマホで前に使っていた鍵）は外す（同じスマホを2台に数えない）
    if (old && old !== key) call('forget', { key: old });
    if (!lsSet(KEY_LS, key)) msg('enroll-msg', 'このスマホに登録を残せませんでした（プライベートブラウズでは残りません）。開いている間だけ使えます。', 'warn');
    $('in-pin1').value = ''; $('in-pin2').value = ''; $('in-code').value = '';
    await unlock(p1);
  });

  // ── 暗証番号 ──
  async function unlock(pin) {
    var my = gen, ps = null;
    busy = true; $('b-pin').disabled = true; $('b-enroll').disabled = true;
    ['pin-msg', 'enroll-msg'].forEach(function (id) { if ($(id).hidden) msg(id, '開いています…', 'warn'); });   /* 電波が遅い時に、押せていないように見えない（登録を残せない知らせが出ている時は、それを残す） */
    var r = await call('pin', { key: key, pin: pin });
    $('in-pin').value = '';
    /* メニューを出す人か（view）を、画面を出す前に聞く（統合 0294・聞けない時は出さない）。答えは下の打刻の部品へ渡し、同じ物を2回読まない */
    if (r.ok === true && typeof r.open === 'string' && /^[0-9a-f]{64}$/.test(r.open)) ps = await firstState({ key: key, open: r.open });
    busy = false; $('b-pin').disabled = false; $('b-enroll').disabled = false;
    if ($('enroll-msg').textContent === '開いています…') msg('enroll-msg', '');
    if (my !== gen) return;   /* 聞いている間に閉じた・登録を外した時は開かない */
    if (r.ok !== true) {
      if (r.error === 'nokey') { handleAuth(r); return; }
      var t = S.errorText(r.error);
      if (r.error === 'wrong' && typeof r.left === 'number') t += 'あと ' + r.left + ' 回間違えると、しばらく開けなくなります。';
      if (r.error === 'locked' && r.until) { var u = Date.parse(r.until); if (!isNaN(u)) t += '（' + S.hm(u) + ' ごろから入れられます）'; }
      msg('pin-msg', t, 'ng'); show('pin'); return;
    }
    if (typeof r.open !== 'string' || !/^[0-9a-f]{64}$/.test(r.open)) { msg('pin-msg', S.errorText('server'), 'ng'); show('pin'); return; }
    open = r.open; setReqOn(r.req === true); viewOn = !!ps && ps.ok === true && ps.view === true;
    var nm = typeof r.name === 'string' ? r.name : '';
    $('who').textContent = nm ? nm + (/(さん|様)$/.test(nm) ? '' : ' さん') + 'の勤怠' : '';
    msg('pin-msg', '');
    show('app');
    touch();
    setTab(tab);
    /* 準備中（2026-12-31 本人指示）: 中身は1つも読みに行かない。「スマホで打刻」をオンにした人の出勤・退勤だけを出す */
    function punchCall(op, p) {
      if (op === 'punch_state' && ps) { var x = ps; ps = null; return Promise.resolve(x); }
      var b = { key: key, open: open }, k; for (k in p) b[k] = p[k];
      return op !== 'punch_state' ? call(op, b) : call(op, b).then(function (y) {
        /* 開いた時に聞けず、後から「出す人」と分かった時は、その場でメニューを出す（電波が遅い時に準備中のまま残さない） */
        if (my === gen && open && !viewOn && y.ok === true && y.view === true) { var was = menuOn(); viewOn = true; setTab(tab); if (!was) { ps = y; startParts(); } }
        return y;
      });
    }
    if (!menuOn()) {
      if (window.KintaiSelfPunch) window.KintaiSelfPunch.start(punchCall, handleAuth, null, false);
      return;
    }
    startParts();
    function startParts() {
    loadNotices();
    /* 段B（統合 0130・kintai-self-board.js）: お知らせと補助項目の申請。鍵と開いている印はここで足して渡す（部品には持たせない） */
    if (window.KintaiSelfBoard) window.KintaiSelfBoard.start(function (op, p) { var b = { key: key, open: open }, k; for (k in p) b[k] = p[k]; return call(op, b); }, handleAuth);
    if (window.KintaiSelfSlip) window.KintaiSelfSlip.start(function (op, p) { var b = { key: key, open: open }, k; for (k in p) b[k] = p[k]; return call(op, b); }, handleAuth);
    if (window.KintaiSelfSlip && tab === 'slip') window.KintaiSelfSlip.load();
    /* 打刻（統合 0279・許可した人だけ）: 記録できたら、読んであった月分の控えを捨て、打刻漏れの知らせを読み直す */
    if (window.KintaiSelfPunch) window.KintaiSelfPunch.start(punchCall, handleAuth, function () { months = {}; monthWait = {}; curYm = null; monthGen++; loadNotices(); }, reqOn);
    /* 予定と打刻（統合 0289・担当のある人だけ）: 打刻が変わったら、読んであった月分の控えを捨て、打刻の箱と打刻漏れの知らせを読み直す */
    if (window.KintaiSelfExt) window.KintaiSelfExt.start(function (op, p) { var b = { key: key, open: open }, k; for (k in p) b[k] = p[k]; return call(op, b); }, handleAuth, function () { months = {}; monthWait = {}; curYm = null; monthGen++; loadNotices(); }).then(function () { if (tab === 'ext') { if ($('t-ext').hidden) setTab('menu'); else window.KintaiSelfExt.load(); } });
    if (window.KintaiSelfVisit) window.KintaiSelfVisit.start(function (op, p) { var b = { key: key, open: open }, k; for (k in p) b[k] = p[k]; return call(op, b); }, handleAuth).then(function () { if (tab === 'visit') window.KintaiSelfVisit.load(); });   /* 前に給与明細のタブで閉じていた時は、開いた後にここで読む（start の前の setTab では読めないため・反証レビュー 2026-11-28） */
    }
  }
  /* 開いた直後の1回（5秒で待つのをやめる・電波で落ちた時は1回だけ聞き直す） */
  async function firstState(b) {
    for (var i = 0; i < 2; i++) {
      var r = await Promise.race([call('punch_state', b), new Promise(function (res) { setTimeout(function () { res(null); }, 5000); })]);
      if (!r || r.ok === true || r.error !== 'net') return r;
      await new Promise(function (res) { setTimeout(res, 1000); });
    }
    return r;
  }
  $('f-pin').addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    var p = $('in-pin').value;
    if (!/^[0-9]{4}$/.test(p)) { msg('pin-msg', S.errorText('badpin'), 'ng'); return; }
    unlock(p);
  });
  $('b-close').addEventListener('click', function () { lock(''); });

  // ── 登録を外す ──
  async function forget() {
    if (!window.confirm('このスマホの登録を外しますか？外すと、もう一度使う時は管理者に登録の番号を出してもらいます。')) return;
    var k = key;
    forgetLocal();
    lock('');
    if (k) await call('forget', { key: k });
    msg('enroll-msg', 'このスマホの登録を外しました。', 'ok');
    showEnroll();
  }
  $('b-forget').addEventListener('click', forget);
  $('b-forget-pin').addEventListener('click', forget);

  // ── 打刻のパスコード（統合 0256・2026-12-24 本人指示。入れた文字は送るまでの間だけ・値は受け口からも返らない）──
  var passBusy = false;
  function clearPass() { $('f-pass').reset(); msg('pass-msg', ''); msg('pass-now', ''); msg('pass-hint', ''); $('b-pass-back').hidden = true; }
  async function loadPass(done) {
    var my = gen;
    msg('pass-now', done || '');
    var r = await call('pass_get', { key: key, open: open });
    if (my !== gen || tab !== 'pass') return;
    if (r.ok !== true) { if (!handleAuth(r)) { msg('pass-msg', S.errorText(r.error, 'pass'), 'ng'); } return; }
    msg('pass-hint', S.passHint(r.kind));   /* はじめのパスコードの案内は、まだ変えていない人の「今のパスコード」の欄の下だけに出す（2026-12-30 本人指示） */
    $('b-pass-back').hidden = r.kind !== 'own';
  }
  /* 断りの文: 変わっていない事を先に言う。残りの回数・また入れられる時刻を添える（統合 0281） */
  function changeErr(r, where) {
    var t = S.errorText(r.error, where);
    if ((r.error === 'wrongcur' || r.error === 'wrong') && typeof r.left === 'number') t += 'あと ' + r.left + ' 回間違えると、しばらく変えられなくなります。';
    if (r.error === 'locked' && r.until) { var u = Date.parse(r.until); if (!isNaN(u)) t += '（' + S.hm(u) + ' ごろから入れられます）'; }
    return 'まだ変わっていません。' + t;
  }
  async function savePass(v) {
    if (passBusy || !open) return;
    var cur = $('in-pass0').value;
    if (!/^[0-9A-Za-z]{4,6}$/.test(cur)) { msg('pass-msg', '今のパスコードを入れてください（数字か英字で4〜6文字）。', 'ng'); return; }
    var my = gen; passBusy = true; $('b-pass').disabled = true; $('b-pass-back').disabled = true;
    msg('pass-msg', '送っています…', 'warn');
    var r = await call('pass_set', { key: key, open: open, cur: cur, pass: v });
    passBusy = false; $('b-pass').disabled = false; $('b-pass-back').disabled = false;
    if (my !== gen) return;
    if (r.ok !== true) {
      if (handleAuth(r)) return;
      msg('pass-msg', r.error === 'net' ? '通信が途中で切れました。変わったかどうか分からないので、もう一度送ってください（「今のパスコードが違います」と出たら、もう変わっています）。' : changeErr(r, 'pass'), 'ng'); return;
    }
    if (tab !== 'pass') return;
    clearPass();
    loadPass(v === null ? '戻しました。' : '変えました。次の打刻から、新しいパスコードを入れてください。');
  }
  $('f-pass').addEventListener('submit', function (e) {
    e.preventDefault();
    var a = $('in-pass1').value, why = $('in-pass0').value ? S.passProblem(a, $('in-pass2').value) : '今のパスコードを入れてください。';
    if (why) { msg('pass-msg', why, 'ng'); return; }
    savePass(a);
  });
  $('b-pass-back').addEventListener('click', function () {
    if (!$('in-pass0').value) { msg('pass-msg', '今のパスコードを入れてから押してください。', 'ng'); return; }
    if (window.confirm('打刻のパスコードを、はじめのパスコードに戻しますか？')) savePass(null);
  });

  // ── 暗証番号（統合 0281・2026-12-30 本人指示。このスマホの分だけ・入れた番号は送るまでの間だけ）──
  function clearMyPin() { $('f-mypin').reset(); msg('mypin-msg', ''); msg('mypin-now', ''); }
  $('f-mypin').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (passBusy || !open) return;
    var c0 = $('in-mypin0').value, p1 = $('in-mypin1').value;
    var why = !/^[0-9]{4}$/.test(c0) ? '今の暗証番号を4桁の数字で入れてください。' : S.pinProblem(p1, $('in-mypin2').value) || (p1 === c0 ? '今と同じ番号です。別の4桁にしてください。' : '');
    if (why) { msg('mypin-msg', why, 'ng'); return; }
    var my = gen; passBusy = true; $('b-mypin').disabled = true; $('b-to-pass').disabled = true;
    msg('mypin-now', ''); msg('mypin-msg', '送っています…', 'warn');
    var r = await call('pin_set', { key: key, open: open, cur: c0, pin: p1 });
    passBusy = false; $('b-mypin').disabled = false; $('b-to-pass').disabled = false;
    if (my !== gen) return;
    if (r.ok !== true) {
      if (handleAuth(r)) return;
      msg('mypin-msg', r.error === 'net' ? '通信が途中で切れました。変わったかどうか分からないので、もう一度送ってください（「暗証番号が違います」と出たら、もう変わっています）。' : changeErr(r, 'mypin'), 'ng'); return;
    }
    if (tab !== 'mypin') return;
    clearMyPin();
    msg('mypin-now', '変えました。次に開く時から、新しい暗証番号を入れてください。打刻のパスコードは変わっていません。', 'ok');
  });

  $('b-to-pass').addEventListener('click', function () { setTab('pass'); });   /* 打刻のパスコードと取り違えた人の近道（2026-12-31 本人の依頼） */

  // ── 各種申請を出すか（統合 0281・2026-12-30 本人指示・初めは全員出さない。出してよい人かは受け口も確かめる）──
  function setReqOn(on) { reqOn = on; $('t-req').hidden = !on; $('tc-req').hidden = !on; }

  // ── 画面の切り替え（メニュー・タイムカード・休暇残数・各種申請・給与明細・打刻のパスコード）──
  function setTab(t) {
    if (PANES.indexOf(t) < 0 || (t === 'req' && !reqOn) || (t === 'days' && !viewOn) || (t === 'leave' && S.LEAVE_OPEN !== true) || !menuOn()) t = 'menu';
    $('t-days').hidden = !viewOn; $('t-leave').hidden = S.LEAVE_OPEN !== true;   /* タイムカードは決めた人だけ・有給の残りは確かめが済むまで誰にも出さない（本人指示 2026-12-31） */
    tab = t; lsSet(TAB_LS, t);
    var nav = $('menu-nav') || document.querySelector('#p-menu .menu'), prep = $('prep-box');   /* 前の版の画面が端末に残っていても、止まらずにメニューを隠す */
    if (nav) nav.hidden = !menuOn(); if (prep) prep.hidden = menuOn();   /* 準備中の間はメニューのボタンを出さない（2026-12-31） */
    $('p-menu').hidden = t !== 'menu';
    TABS.forEach(function (x) {
      var b = $('t-' + x);
      if (x === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      $('p-' + x).hidden = x !== t;
    });
    headBtns(!!open);
    msg('app-msg', ''); clearPass(); clearMyPin();   /* 入れかけのパスコードは、画面を移ったら捨てる */
    scr(menuOn() ? TITLE[t] : '準備中');
    try { window.scrollTo(0, 0); } catch (e) { /* 古い端末はそのまま */ }
    if (t === 'menu' || t === 'mypin') return;   /* メニューは何も読まない */
    if (t === 'days') loadDays(viewYm);
    else if (t === 'pass') loadPass();
    else if (t === 'leave') loadLeave();
    else if (t === 'slip') { if (window.KintaiSelfSlip) window.KintaiSelfSlip.load(); }
    else if (t === 'ext') { if (window.KintaiSelfExt && !$('t-ext').hidden) window.KintaiSelfExt.load(); else if (!window.KintaiSelfExt) setTab('menu'); }
    else if (t === 'visit') { if (window.KintaiSelfVisit) window.KintaiSelfVisit.load(); else setTab('menu'); }
    else { rqView('menu'); loadReqs(); }
  }
  TABS.forEach(function (x) { $('t-' + x).addEventListener('click', function () { setTab(x); }); });
  Array.prototype.forEach.call(document.querySelectorAll('.b-menu'), function (b) { b.addEventListener('click', function () { setTab('menu'); }); });

  // ── 勤怠 ──
  var monthGen = 0;   /* 打刻で月分の控えを捨てた回数（2026-12-30） */
  var monthWait = {};   /* 読んでいる最中の月分（勤怠のタブと知らせが同じ月分を2回読まない・閉じた時に捨てる） */
  async function getMonth(ym, my) {
    if (months[ym]) return months[ym];
    if (!monthWait[ym]) { var w = monthWait[ym] = call('month', { key: key, open: open, ym: ym }); w.then(function () { if (monthWait[ym] === w) delete monthWait[ym]; }); }
    var mg = monthGen, r = await monthWait[ym];
    if (mg !== monthGen && my === gen) return getMonth(ym, my);   /* 読んでいる間に打刻した時は、打刻の前の中身を使わず読み直す（2026-12-30） */
    if (my !== gen) return null;
    if (r.ok !== true) { if (!handleAuth(r)) msg('app-msg', S.errorText(r.error), 'ng'); return null; }
    months[ym] = r;
    return r;
  }
  /* 今月分（締め日で決める）を決めて読む。読めない・閉じた時は false */
  async function ensureCur(my, today) {
    if (curYm) return true;
    var y0 = S.ymOf(today), d0 = await getMonth(y0, my);
    if (!d0 || my !== gen) return false;
    var c = S.currentYm(today, y0, d0.period);
    if (c !== y0 && !(await getMonth(c, my))) return false;
    if (my !== gen) return false;
    curYm = c;
    return true;
  }
  async function loadDays(ym) {
    var my = gen, today = S.todayOf(Date.now());
    var head = $('days-head');
    if (!$('days-list').firstChild && !head.firstChild) head.appendChild(el('p', 'muted loading', '勤怠を読んでいます…'));   /* 読んでいる間の1行（描く時・読めない時に消す） */
    if (!(await ensureCur(my, today))) { if (my === gen) dropLoading(head); return; }
    var want = ym || curYm;   /* 問い合わせを出した時の月分（答えが遅れて届いた時に、別の月分の見出しで描かない・反証レビュー 2026-11-28） */
    viewYm = want;
    $('b-cur').setAttribute('aria-pressed', viewYm === curYm ? 'true' : 'false');
    $('b-prev').setAttribute('aria-pressed', viewYm !== curYm ? 'true' : 'false');
    var d = await getMonth(want, my);
    if (!d && my === gen) dropLoading(head);
    if (!d || my !== gen || viewYm !== want) return;   /* 待つ間に別の月分へ切り替えた時は捨てる */
    paintDays(d, want, today);
  }
  /* 確かめが要る日（2026-11-27）: 日の札（S.dayRows の flags）のうち、計算の部品の要確認（C.REVIEW）の札がある日。確認済みの札がある日は数えない。
     札の名前は計算の部品の FLAG_LABEL をそのまま使う（判定を2つに分けない）。返す: [{ date, label }] */
  function needDays(rows) {
    var rv = (C && C.REVIEW) || {}, fl = (C && C.FLAG_LABEL) || {}, labels = {};
    Object.keys(rv).forEach(function (k) { if (fl[k]) labels[fl[k]] = 1; });
    var chk = fl.checked;
    return rows.filter(function (r) { return !r.future && r.flags.some(function (f) { return labels[f]; }) && r.flags.indexOf(chk) < 0; });
  }
  /* 上に貼り付く見出しの高さを CSS の --hdr-h に写す（送った先の日の箱が見出しの下に隠れないように・見出しが2段に折れても追従・審査役の指摘 2026-11-27） */
  function syncHdr() { var h = document.querySelector('.hdr'); if (h) document.documentElement.style.setProperty('--hdr-h', Math.ceil(h.getBoundingClientRect().height) + 'px'); }
  try { if (window.ResizeObserver) new ResizeObserver(syncHdr).observe(document.querySelector('.hdr')); else window.addEventListener('resize', syncHdr); } catch (e) { /* 測れない端末は CSS の既定の値 */ }
  function dropLoading(box) { Array.prototype.forEach.call(box.querySelectorAll('.loading'), function (x) { x.parentNode.removeChild(x); }); }
  function md(date) { return (+date.slice(5, 7)) + '/' + (+date.slice(8, 10)); }
  function paintNeed(need) {
    var box = $('need-box');
    clear(box);
    box.hidden = !need.length;
    if (!need.length) return;
    var shown = need.slice(0, 3).map(function (r) { return md(r.date); }).join('・') + (need.length > 3 ? ' ほか ' + (need.length - 3) + ' 日' : '');
    var b = el('button', 'need', '確かめが要る日が ' + need.length + ' 日あります（' + shown + '）');
    b.type = 'button';
    b.addEventListener('click', function () { var t = document.querySelector('#days-list .day[data-date="' + need[0].date + '"]'); if (t) { syncHdr(); t.scrollIntoView({ block: 'start', behavior: 'smooth' }); try { t.focus({ preventScroll: true }); } catch (e) { /* 焦点を移せない時は送るだけ */ } } });
    box.appendChild(b);
  }
  /* 画面の読み上げだけに出す文（表の列の名前を、狭い幅では見える文にする・CSS の sr） */
  function srText(t) { return el('span', 'sr', t); }
  function paintDays(d, ym, today) {
    var head = $('days-head'), list = $('days-list');
    clear(head); clear(list); paintNeed([]);
    var m;
    try { m = S.computeOf(d, ym, C, Date.now()); } catch (e) { msg('app-msg', '勤怠を数えられませんでした。ページを読み込み直してください。', 'ng'); return; }
    var h = S.monthHead(d, C, ym), tot = S.monthTotals(m);
    head.appendChild(el('h2', 'bar', h.label));
    if (h.locked) head.appendChild(el('p', 'msg ok', 'この月分は締めてあります。直しが要る時は事務所に伝えてください。'));
    var rows = S.dayRows(m, C, today);
    if (!rows.length) { head.appendChild(el('p', 'muted empty', 'この月分の予定と打刻はまだありません。')); return; }   /* 予定も打刻も無い月は、0 の並ぶ合計を出さずに空の箱だけ（2026-11-27） */
    if (S.draftNote(h)) head.appendChild(el('p', 'help draft-note', S.draftNote(h)));   /* 締めていない月分の数字は目安（反証レビュー 2026-11-21）。目立たせない注記にした（2026-11-27） */
    var need = needDays(rows), needSet = {};
    need.forEach(function (r) { needSet[r.date] = 1; });
    paintNeed(need);
    /* 月の集計（2026-12-09）: 表を先に見せ、集計はボタンで開く（開いた・閉じたは画面の中だけ） */
    var tw = el('div', 'tot-w'), t = el('div', 'tot'); tw.id = 'days-tot'; tw.hidden = true; tw.appendChild(t);   /* 集計と、その注意（有給の時間単位）を一緒に開け閉めする */
    var tb = el('button', 'barbtn', '月の集計を見る'); tb.type = 'button'; tb.setAttribute('aria-expanded', 'false'); tb.setAttribute('aria-controls', 'days-tot');
    tb.addEventListener('click', function () { var o = tw.hidden; tw.hidden = !o; tb.setAttribute('aria-expanded', o ? 'true' : 'false'); tb.textContent = o ? '月の集計を閉じる' : '月の集計を見る'; });
    [['実働の合計', S.minText(tot.workMin)], ['出勤の日数', tot.workDays + ' 日'], ['夜勤の回数', tot.nightCount + ' 回'], ['有休', tot.paidDays + ' 日'], ['予定を超えた時間', S.minText(tot.overtimeMin)]].forEach(function (x) {
      var row = el('div'); row.appendChild(el('span', null, x[0])); row.appendChild(el('b', null, x[1])); t.appendChild(row);
    });
    head.appendChild(tb);
    head.appendChild(tw);
    if (ym === curYm && S.LEAVE_OPEN === true) paintLeaveRemain(t, head);   /* 有給の残り（今日の時点）は今月分の箱だけに出す（仮置き・2026-11-27） */
    head.appendChild(el('p', 'help', '「数えた時刻」は勤怠として数える時刻です（早出・残業は事務所が認めた分だけ数えます）。' + (h.locked ? '' : reqOn ? '違っていたら「詳」から打刻の申請を出してください。' : '違っていたら事務所に伝えてください。')));
    rows.forEach(function (r, i) {
      var err = !!needSet[r.date];
      var c = el('div', 'day' + (r.dow === 6 ? ' sat' : r.dow === 0 ? ' sun' : '') + (err ? ' err' : '')), top = el('div', 'd');
      c.setAttribute('data-date', r.date); c.tabIndex = -1;   /* 確かめが要る日の帯から送る先（画面の中だけの印） */
      var cd = el('span', 'c-date'), lb = el('span', 'dl0', r.label);
      (r.kinds || []).forEach(function (k) { lb.appendChild(el('span', 'kd kd-' + k.k, k.t)); });   /* 日の種類の札（夜勤・明け・有給など・普段の勤務には付けない・2026-11-27） */
      cd.appendChild(lb);
      if (err) cd.appendChild(srText('（確かめが要る日）'));   /* 桃色の地と「！」に加えて、読み上げにも出す（色だけで伝えない） */
      top.appendChild(cd);
      var ci = el('span', 'c-in'); ci.appendChild(srText('出勤 ')); ci.appendChild(document.createTextNode(r.future ? '' : r.inAt)); top.appendChild(ci);
      var co = el('span', 'c-out'); co.appendChild(srText('退勤 ')); co.appendChild(document.createTextNode(r.future ? '' : r.outAt)); top.appendChild(co);
      var w = el('span', 'w'); if (r.work) { w.appendChild(srText('実働 ')); w.appendChild(document.createTextNode(r.work)); } top.appendChild(w);
      var cx = el('span', 'c-det'), db = el('button', 'det', '詳'), dtl = el('div', 'dtl'), did = 'dtl-' + i;
      db.type = 'button'; db.setAttribute('aria-expanded', 'false'); db.setAttribute('aria-controls', did); db.setAttribute('aria-label', md(r.date) + ' の詳しい中身');
      dtl.id = did; dtl.hidden = true;
      db.addEventListener('click', function () { var o = dtl.hidden; dtl.hidden = !o; db.setAttribute('aria-expanded', o ? 'true' : 'false'); });
      cx.appendChild(db); top.appendChild(cx);
      c.appendChild(top);
      var dl = el('dl');
      [['予定', r.sched || 'なし'], ['打刻', r.punches || 'なし'], ['数えた時刻', r.counted || '—'], ['実働', r.work || '—']].forEach(function (x) { dl.appendChild(el('dt', null, x[0])); dl.appendChild(el('dd', null, x[1])); });
      dtl.appendChild(dl);
      r.absences.forEach(function (x) { dtl.appendChild(el('span', 'tag', x)); });   /* 休暇の種類の印（管理画面と同じ言い方） */
      if (!r.future) r.flags.forEach(function (f) { dtl.appendChild(el('span', 'flag', f)); });
      if (reqOn && !r.future && !h.locked) {   /* この日の打刻の申請（押し忘れ・押し間違い）。締めた月分は事務所に伝える */
        var pb = el('button', 'btn sm wide', 'この日の打刻申請を出す'); pb.type = 'button';
        var night = (r.kinds || []).some(function (k) { return k.k === 'night'; });   /* 夜勤の入りの日の退勤は次の日の時刻（印を初めから入れる） */
        pb.addEventListener('click', function () { var pk = r.inAt && !r.outAt ? 'out' : 'in'; openPunchFix(r.date, pk, pk === 'out' && night); });
        var pa = el('div', 'acts'); pa.appendChild(pb); dtl.appendChild(pa);
      }
      c.appendChild(dtl);
      list.appendChild(c);
    });
  }
  $('b-cur').addEventListener('click', function () { if (curYm) loadDays(curYm); });
  $('b-prev').addEventListener('click', function () { if (curYm) loadDays(S.prevYm(curYm)); });

  // ── 有給 ──
  /* 日数の文字（半日きざみは「9.5 日」・時間単位の端数は「9 日 6 時間」・管理画面の dTxt と同じ L.daysHm） */
  function dTxt(n) { return L.daysHm ? L.daysHm(n, S.dayMinOfLeave(leaveData, C, L)) : n + ' 日'; }
  /* 今月の箱の有給の残りの文字（dTxt と同じ式・1日の時間は箱が読んだ有給の答えから・2026-11-27） */
  function dTxtOf(n, lv) { return L.daysHm ? L.daysHm(n, S.dayMinOfLeave(lv, C, L)) : n + ' 日'; }
  async function getLeave(my) {
    if (leaveData) return leaveData;
    var r = await call('leave', { key: key, open: open });
    if (my !== gen) return null;
    if (r.ok !== true) { if (!handleAuth(r)) msg('app-msg', S.errorText(r.error), 'ng'); return null; }
    leaveData = r;
    return r;
  }
  /* 有給のタブと同じ数え方・同じ出し方（S.leaveOf → S.leaveView・dTxt）。数えられない時は null */
  function leaveViewNow(lv) {
    try { return S.leaveView(S.leaveOf(lv || leaveData, C, L, S.todayOf(Date.now()))); } catch (e) { return null; }
  }
  /* 今月の箱の有給の答え（2026-11-27）。有給のタブの控え（leaveData）があればそれを使い、無ければ箱のためだけに読む（読んでいる最中は1本にまとめる）。
     有給のタブの控えには入れない（有給のタブは今までどおり押した時に読む＝鍵の取り消しにそのタブの通信で気付く）。閉じた時に捨てる。
     読めない時は断りの文を出さない（行を出さないだけ・鍵の断りは今までどおり） */
  var boxLeave = null, boxWait = null;
  async function getBoxLeave(my) {
    if (leaveData) return leaveData;
    if (boxLeave) return boxLeave;
    if (!boxWait) { var w = boxWait = call('leave', { key: key, open: open }); w.then(function () { if (boxWait === w) boxWait = null; }); }
    var r = await boxWait;
    if (my !== gen) return null;
    if (r.ok !== true) { handleAuth(r); return null; }
    boxLeave = r;
    return r;
  }
  /* 今月の箱に「有給の残り」の行を足す（2026-11-27）。月の描画は待たせず、届いた時に閉じていない・同じ月分を見ている時だけ入れる。
     読めない・数えられない時は行を出さない。時間単位の分が残りに入っていない間は、有給のタブと同じ注意を添える */
  async function paintLeaveRemain(t, head) {
    var my = gen, ym0 = viewYm, lv = await getBoxLeave(my);
    if (!lv || my !== gen || viewYm !== ym0 || !t.isConnected) return;
    var v = leaveViewNow(lv);
    if (!v) return;
    var row = el('div'); row.appendChild(el('span', null, '有給の残り')); row.appendChild(el('b', null, dTxtOf(v.remain, lv)));
    var after = t.children[4] || null;   /* 「有休」（今月使った日数）の次・「予定を超えた時間」の前に置く */
    t.insertBefore(row, after);
    if (S.hourlyNoteOn(lv)) t.parentNode.insertBefore(el('p', 'help', S.HOURLY_NOTE), t.nextSibling);
  }
  async function loadLeave() {
    var my = gen, box = $('leave-box');
    if (!leaveData) {
      clear(box); box.appendChild(el('p', 'muted', '有給の記録を読んでいます…'));
      if (!(await getLeave(my))) { if (my === gen) clear(box); return; }
    }
    var v = leaveViewNow();
    clear(box);
    if (!v) { box.appendChild(el('p', 'msg ng', '有給を数えられませんでした。ページを読み込み直してください。')); return; }
    box.appendChild(el('h2', null, '有給の残り'));
    box.appendChild(el('p', 'big', dTxt(v.remain)));
    /* 時間単位の有休を使う施設で、受け口がまだ休暇の行（absences）を返さない間だけ（反証レビュー 2026-11-21・v6 で返す後は残りから引いてあるので出さない） */
    if (S.hourlyNoteOn(leaveData)) box.appendChild(el('p', 'msg warn', S.HOURLY_NOTE));   /* 大きく出ている残りが時間単位で使った分だけ多く見える知らせなので、黄の箱に戻す（審査役の指摘 2026-11-27） */
    if (v.soon) box.appendChild(el('p', 'msg warn', 'いちばん早く消える残り: ' + dTxt(v.soon.days) + '（' + v.soon.expires + ' まで）'));
    if (v.ob5) box.appendChild(el('p', v.ob5Warn ? 'help em' : 'muted', v.ob5));
    if (v.lots.length) {
      box.appendChild(el('h2', 'sh', '付与ごとの残りと期限'));
      var ul = el('ul', 'rows');
      /* 1行目に付与日（左）と残り（右）、2行目に期限（日付は折らない・2026-11-27） */
      v.lots.forEach(function (l) { var li = el('li', 'lot'); li.appendChild(el('span', 'lot-g', l.granted + ' の付与（' + l.days + ' 日）')); li.appendChild(el('b', 'lot-r', '残り ' + dTxt(l.remain))); var e = el('span', 'lot-e', '期限 '); e.appendChild(el('span', 'nw', l.expires)); e.appendChild(document.createTextNode(' まで')); li.appendChild(e); ul.appendChild(li); });
      box.appendChild(ul);
    }
    if (v.next) box.appendChild(el('p', 'muted', '次の付与: ' + v.next.date + '（' + v.next.days + ' 日）'));
    if (v.hireUnknown) box.appendChild(el('p', 'help', '入職日が分からないため、自動の付与を数えていません。事務所に確かめてください。'));
    box.appendChild(el('p', 'help', '数え方は事務所の勤怠の画面と同じです。違っていると思う時は事務所に伝えてください。'));
  }

  // ── 申請 ──
  /* 各種申請の中の画面（2026-12-09）: menu＝申請種別選択・form＝入力（打刻・時間外・休暇・勤怠確認）・xr＝補助項目（kintai-self-board.js が中身を作る）・list＝申請確認 */
  function rqView(v) {
    rqv = v;
    $('rq-menu').hidden = v !== 'menu'; $('rq-form-view').hidden = v !== 'form'; $('rq-xr-view').hidden = v !== 'xr'; $('rq-list-view').hidden = v !== 'list';
    if (tab === 'req' && open) scr(v === 'menu' ? TITLE.req : v === 'form' ? RQ_TITLE[$('rq-kind').value] || '申請' : RQ_TITLE[v]);
  }
  /* 入力の画面をその種類で開く（申請種別選択のボタン・知らせの帯・タイムカードの「詳」から同じ道を通る） */
  function openForm(kind, keep) {
    if ($('rq-kind').value !== kind) { $('rq-kind').value = kind; kindChanged(); }
    /* 申請種別選択から開く時は、前に入れた日付・出勤か退勤か・次の日の印を今日・出勤・なしに戻す（前の申請の日付が黙って残らないように・構造の検品 2026-12-09）。
       知らせの帯と「詳」から開く時（keep）は、呼んだ側がその日で入れる */
    if (!keep) { $('rq-date').value = S.todayOf(Date.now()); $('rq-pk').value = 'in'; $('rq-next').checked = false; }
    msg('rq-msg', '');
    rqView('form');
    try { window.scrollTo(0, 0); } catch (e) { /* 古い端末はそのまま */ }
  }
  Array.prototype.forEach.call(document.querySelectorAll('#rq-menu [data-kind]'), function (b) { b.addEventListener('click', function () { openForm(b.getAttribute('data-kind'), false); }); });
  $('rk-xr').addEventListener('click', function () { rqView('xr'); try { window.scrollTo(0, 0); } catch (e) { /* そのまま */ } });
  $('rk-list').addEventListener('click', function () { msg('rq-lmsg', ''); if (!reqRows) loadReqs(); rqView('list'); try { window.scrollTo(0, 0); } catch (e) { /* そのまま */ } });
  Array.prototype.forEach.call(document.querySelectorAll('.b-rq-back'), function (b) { b.addEventListener('click', function () { rqView('menu'); try { window.scrollTo(0, 0); } catch (e) { /* そのまま */ } }); });
  /* 補助項目の申請のボタンは、部品（kintai-self-board.js）が中身を出した時だけ出す（事務所の設定が入の時だけ・部品は #xr-sec の hidden で知らせる） */
  function syncXr() { var x = $('xr-sec'); $('rk-xr').hidden = !x || x.hidden; if ($('rk-xr').hidden && rqv === 'xr') rqView('menu'); }
  try { if (window.MutationObserver) new MutationObserver(syncXr).observe($('xr-sec'), { attributes: true, attributeFilter: ['hidden'] }); } catch (e) { /* 見張れない端末はボタンを出さない */ }
  /* 申請確認のボタンに承認待ちの数を添える（読み上げにも出す） */
  function setCount(n) {
    var b = $('rk-list'), c = b.querySelector('.mcount');
    if (c) b.removeChild(c);
    if (n > 0) b.appendChild(el('span', 'mcount', '承認待ち ' + n));
  }
  function kindChanged() {
    var k = $('rq-kind').value;
    if (rqv === 'form' && tab === 'req' && open) scr(RQ_TITLE[k] || '申請');
    $('g-date').hidden = k === 'month'; $('g-punch').hidden = k !== 'punch'; $('g-ot').hidden = k !== 'overtime';
    $('g-ym').hidden = k !== 'month'; $('g-reason').hidden = k === 'month';
    $('g-lvtype').hidden = k !== 'leave'; $('g-leave').hidden = k !== 'leave';
    $('rq-date-l').textContent = k === 'leave' ? '休む日' : '勤務の日';
    $('rq-reason-l').textContent = k === 'leave' ? '理由（任意・194字まで）' : '理由（194字まで）';   /* 休暇の理由は無くてよい */
    if (k === 'leave') leaveTypeChanged();
  }
  $('rq-kind').addEventListener('change', kindChanged);
  /* v6: 休暇の種類ごとに出す欄（時間＝時間単位・特別休暇の種類＝特別休暇・半日＝特別休暇と代休・結ぶ日＝代休と振替） */
  function leaveTypeChanged() {
    var t = $('rq-lt').value;
    $('g-lv-hours').hidden = t !== 'hourly'; $('g-lv-code').hidden = t !== 'special';
    $('g-lv-half').hidden = !(t === 'special' || t === 'comp'); $('g-lv-link').hidden = !(t === 'comp' || t === 'swap');
    $('rq-ll-l').textContent = t === 'swap' ? '入れ替えて働く日' : '休日に働いた日';
  }
  $('rq-lt').addEventListener('change', leaveTypeChanged);
  function lvCfg() { return S.leaveCfgOf(leaveData); }
  function lvTypes() { try { return C.leaveTypesOf(lvCfg()); } catch (e) { return []; } }
  function hourlyOn() { return !!leaveData && lvCfg().hourlyPaidLeave === true; }
  function fillSel(sel, opts) {
    var cur = sel.value; clear(sel);
    opts.forEach(function (o) { var x = el('option', null, o[1]); x.value = o[0]; sel.appendChild(x); });
    if (opts.some(function (o) { return o[0] === cur; })) sel.value = cur;
  }
  /* 休暇の欄の選び肢（設定で決まる）と有休の残り。有給の記録が読めない時は時間単位を出さず、特別休暇は既定の種類 */
  function fillLeave() {
    fillSel($('rq-lt'), S.leaveTypeOptions(hourlyOn()));
    var hmax = Math.max(1, Math.round(S.dayMinOfLeave(leaveData, C, L) / 60) - 1), hs = [];
    for (var h = 1; h <= hmax; h++) hs.push([String(h), h + ' 時間']);
    fillSel($('rq-lh'), hs);
    fillSel($('rq-lc'), lvTypes().map(function (x) { return [x.code, x.name + (x.paid ? '' : '（無給）')]; }));
    var v = null;
    if (leaveData) { try { v = S.leaveView(S.leaveOf(leaveData, C, L, S.todayOf(Date.now()))); } catch (e) { v = null; } }
    $('rq-lv-remain').textContent = v && S.LEAVE_OPEN === true ? '有休の残り: ' + dTxt(v.remain) + '（承認待ちの申請の分は、まだ引いていません）' : '';
    leaveTypeChanged();
  }
  function fillYm() {
    var sel = $('rq-ym'); clear(sel);
    var cy = curYm || S.ymOf(S.todayOf(Date.now()));
    [cy, S.prevYm(cy)].forEach(function (y) { var o = el('option', null, S.ymJa(y)); o.value = y; sel.appendChild(o); });
  }
  var reqSeq = 0;   /* 申請の一覧の読み込みの番号（最後に出した分の答えだけを描く・構造の検品 2026-12-09） */
  async function loadReqs() {
    var my = gen, seq = ++reqSeq;
    /* メニューから直に入ると今月分（締め日で切った月分）がまだ決まっていないので、勤怠確認の月分の選び肢の前に決める（反証レビュー 2026-12-09） */
    if (!curYm) { await ensureCur(my, S.todayOf(Date.now())); if (my !== gen || seq !== reqSeq) return; }
    fillYm(); fillLeave(); kindChanged();
    if (!$('rq-date').value) $('rq-date').value = S.todayOf(Date.now());
    if (!reqRows) { clear($('req-list')); $('req-list').appendChild(el('p', 'muted loading', '申請を読んでいます…')); }
    var r = await call('requests', { key: key, open: open });
    if (my !== gen || seq !== reqSeq) return;
    if (r.ok !== true) {
      if (!handleAuth(r)) {
        msg('app-msg', S.errorText(r.error), 'ng');
        if (!reqRows) {   /* 初めて読めなかった時は、申請確認の箱の中にも断りと読み直しを出す */
          var box = $('req-list'); clear(box);
          var p0 = el('p', 'msg ng', '申請を読めませんでした。'), rb = el('button', 'btn sm sub', 'もう一度読む'); rb.type = 'button';
          rb.addEventListener('click', function () { msg('app-msg', ''); loadReqs(); });
          p0.appendChild(document.createTextNode(' ')); p0.appendChild(rb); box.appendChild(p0);
        } else dropLoading($('req-list'));
      }
      return;
    }
    reqRows = Array.isArray(r.rows) ? r.rows : [];
    paintReqs();
    /* v6: 休暇の欄（時間単位・特別休暇の種類）と有休の残りは有給の記録で決める。まだ読んでいなければ一覧の後に読む */
    if (!leaveData && (await getLeave(my)) && my === gen && seq === reqSeq) { fillLeave(); paintReqs(); }
  }
  function paintReqs() {
    var list = $('req-list'); clear(list);
    setCount(reqRows ? reqRows.filter(function (x) { return x && x.status === 'pending'; }).length : 0);
    if (!reqRows || !reqRows.length) { list.appendChild(el('p', 'muted empty', 'まだ申請はありません。')); return; }
    reqRows.forEach(function (raw) {
      /* 1行: 対象日・内容（種類と中身）・状態の升（承認＝緑・承認待ち＝白・差し戻し＝赤・取り下げ＝灰。升には必ず文字を書く） */
      var r = S.requestRow(raw, lvTypes()), c = el('div', 'day rq-row'), top = el('div', 'd');
      top.appendChild(el('span', 'rq-when', r.when));
      var wt = el('span', 'rq-what'); wt.appendChild(el('b', null, r.kind)); if (r.what) { wt.appendChild(el('br')); wt.appendChild(document.createTextNode(r.what)); } top.appendChild(wt);
      top.appendChild(el('span', 'pill st-' + r.statusKey, r.status));
      c.appendChild(top);
      var more = el('div', 'rq-more');
      if (r.reason) more.appendChild(el('p', 'muted', '理由: ' + r.reason));
      if (r.note) more.appendChild(el('p', r.statusKey === 'rejected' ? 'msg ng' : 'muted', (r.statusKey === 'rejected' ? '差し戻しの理由: ' : '事務所から: ') + r.note));
      if (r.canWithdraw) {
        var b = el('button', 'btn sm sub', '取り下げる'); b.type = 'button';
        b.addEventListener('click', function () { withdraw(r.id, r.rev, b); });
        var a = el('div', 'acts'); a.appendChild(b); more.appendChild(a);
      }
      if (more.firstChild) c.appendChild(more);
      list.appendChild(c);
    });
  }
  async function withdraw(id, rev, btn) {
    if (!window.confirm('この申請を取り下げますか？')) return;
    btn.disabled = true;
    var my = gen, r = await call('withdraw', { key: key, open: open, id: id, rev: rev });
    if (my !== gen) return;
    if (r.ok !== true && handleAuth(r)) return;
    msg('rq-lmsg', r.ok === true ? '取り下げました。' : S.errorText(r.error), r.ok === true ? 'ok' : 'ng');
    loadReqs();
  }
  function newId() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* 古い端末は下で作る */ }
    var b = new Uint8Array(16); crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  $('f-req').addEventListener('submit', async function (e) {
    e.preventDefault();
    if (busy) return;
    var b = S.buildRequest({ kind: $('rq-kind').value, date: $('rq-date').value, punchKind: $('rq-pk').value, time: $('rq-time').value, nextDay: $('rq-next').checked,
      earlyFrom: $('rq-ef').value, otUntil: $('rq-ou').value, otNextDay: $('rq-ou-next').checked, ym: $('rq-ym').value, reason: $('rq-reason').value,
      leaveType: $('rq-lt').value, half: $('rq-lhalf').checked, hours: $('rq-lh').value, typeCode: $('rq-lc').value, linkDate: $('rq-ll').value, hourlyOn: hourlyOn(), types: lvTypes() });
    if (!b.ok) { msg('rq-msg', b.msg, 'ng'); return; }
    var j = JSON.stringify(b.req);
    if (!lastReq || lastReq.json !== j) lastReq = { json: j, cid: newId() };
    /* つながっていない時は送らない（2026-12-30）。入れた中身は欄に残したまま知らせ、つながってから同じ「送る」で送り直す（同じ中身なら同じ印＝二重にならない）。
       通信切れの部品（su-net.js）が読めない端末は、今までどおり送って答えで知らせる */
    /* 同じ中身で続けて押した2回目は送ってみる（端末が誤って「つながっていない」と知らせ続ける時に、申請が出せなくならないように。本当に圏外なら今までどおり通信の断りが出て欄は残る・印は同じ） */
    if (offlineNow() && offJson !== j) { offJson = j; msg('rq-msg', S.errorText('offline'), 'ng'); return; }
    offJson = null;
    busy = true; $('b-req').disabled = true; msg('rq-msg', '送っています…', 'warn');
    var navs = document.querySelectorAll('#rq-form-view .nav .btn, #b-top-menu');   /* 送っている間は、この画面の「戻る」「メニューへ」も止める（入れかけの別の申請を答えで消さないように） */
    Array.prototype.forEach.call(navs, function (x) { x.disabled = true; });
    var my = gen, q = b.req;
    var r = await call('request_add', { key: key, open: open, kind: q.kind, work_date: q.work_date, ym: q.ym, body: q.body, reason: q.reason, client_id: lastReq.cid });
    busy = false; $('b-req').disabled = false;
    Array.prototype.forEach.call(navs, function (x) { x.disabled = false; });
    if (my !== gen) return;
    var here = tab === 'req' && rqv === 'form' && $('rq-kind').value === q.kind;   /* 答えの時もまだこの入力の画面にいるか（知らせの帯から別の日を開いた時など） */
    if (r.ok !== true) {
      if (handleAuth(r)) return;
      if (!here) { msg('app-msg', S.errorText(r.error, q.kind === 'leave' ? 'leave' : 'request', q.body && q.body.type), 'ng'); if (r.error !== 'net' && r.error !== 'server') lastReq = null; return; }
      msg('rq-msg', S.errorText(r.error, q.kind === 'leave' ? 'leave' : 'request', q.body && q.body.type), 'ng');
      if (r.error !== 'net' && r.error !== 'server') lastReq = null;
      return;
    }
    lastReq = null;
    if (!here) { msg('rq-msg', ''); msg('app-msg', q.kind === 'month' ? '確かめたことを伝えました。' : '申請しました。「申請確認」で状態を見られます。', 'ok'); loadReqs(); return; }
    $('rq-date').value = S.todayOf(Date.now()); $('rq-pk').value = 'in';
    $('rq-reason').value = ''; $('rq-time').value = ''; $('rq-ef').value = ''; $('rq-ou').value = ''; $('rq-next').checked = false; $('rq-ou-next').checked = false;
    $('rq-lhalf').checked = false; $('rq-ll').value = '';
    msg('rq-msg', '');
    /* 出せたら申請確認の画面へ移り、出した申請を一覧の上で見せる（2026-12-09） */
    msg('rq-lmsg', q.kind === 'month' ? '確かめたことを伝えました。' : '申請しました。事務所が承認するまで「承認待ち」と出ます。', 'ok');
    rqView('list');
    try { window.scrollTo(0, 0); } catch (e) { /* 古い端末はそのまま */ }
    loadReqs();
  });

  // ── v6: 事務所からの打刻漏れの知らせ（統合 0125）──
  /* 開いた時に1回だけ読む（読むと事務所に「見た」が付く）。読めない時（古い受け口＝format など）は帯を出さないだけ（勤怠・申請は今のまま使える）。
     その日の打刻は月の答えを数えた結果で見る（出勤と退勤がそろった・まだ出勤していないの知らせは出勤があれば出さない） */
  async function loadNotices() {
    var my = gen;
    var r = await call('notices', { key: key, open: open });
    if (my !== gen) return;
    if (r.ok !== true) { handleAuth(r); return; }
    var rows = S.noticeRows(r.rows);
    if (!rows.length) { notices = []; paintNotices([]); return; }
    var today = S.todayOf(Date.now()), out = [];
    if (!(await ensureCur(my, today))) return;
    for (var i = 0; i < rows.length; i++) {
      var n = rows[i], ymx = curYm, d = months[curYm];
      /* 今月分の期間より前の日は前の月分を読む（知らせは14日以内なので2つの月分で足りる） */
      if (d && d.period && S.isDate(d.period.from) && n.work_date < d.period.from) { ymx = S.prevYm(curYm); d = await getMonth(ymx, my); if (my !== gen) return; }
      var pu = null, night = false;
      if (d) {
        try {
          var mx = S.computeOf(d, ymx, C, Date.now());
          pu = S.punchesOn(mx, n.work_date);
          /* 夜勤の入りの日の退勤は次の日の時刻（「詳」の道と同じ見分け・反証レビュー 2026-12-09） */
          night = S.dayRows(mx, C, today).some(function (r) { return r.date === n.work_date && (r.kinds || []).some(function (k) { return k.k === 'night'; }); });
        } catch (e) { pu = null; night = false; }
      }
      var tx = S.noticeText(n, pu);
      var pk = n.kind === 'missing' && pu && pu.hasIn && !pu.hasOut ? 'out' : 'in';
      if (tx) out.push({ n: n, text: tx, pk: pk, next: pk === 'out' && night });
    }
    notices = out;
    paintNotices(out);
  }
  function paintNotices(list) {
    var box = $('nt-box'); clear(box);
    box.hidden = !list.length;
    if (!list.length) return;
    box.appendChild(el('h2', null, '事務所からの知らせ'));
    list.forEach(function (x) {
      box.appendChild(el('p', 'nt', reqOn ? x.text : x.text.replace(S.NOTICE_TAIL, '事務所に伝えてください。')));
      if (!reqOn) return;   /* 各種申請を出していない人には、申請のボタンを出さない（2026-12-30） */
      var b = el('button', 'btn sm', '打刻の直しを出す（' + S.dayLabel(x.n.work_date) + '）'); b.type = 'button';
      b.addEventListener('click', function () { openPunchFix(x.n.work_date, x.pk, x.next); });
      var a = el('div', 'acts'); a.appendChild(b); box.appendChild(a);
    });
  }
  /* 帯・タイムカードの「詳」から: 各種申請を開き、打刻申請をその日付で出せる形にする */
  function openPunchFix(date, pk, nextDay) {
    if (!open || !reqOn) return;
    setTab('req');
    openForm('punch', true);
    $('rq-date').value = date; $('rq-pk').value = pk === 'out' ? 'out' : 'in'; $('rq-next').checked = !!nextDay;
    try { $('rq-time').focus(); } catch (e) { /* 何もしない */ }
  }

  // ── 始め ──
  if (code) showEnroll();       // 番号を持って開いた時は登録の画面（前の鍵は、登録できた時に外す）
  else if (key) { show('pin'); $('in-pin').focus(); }
  else showEnroll();
})();
