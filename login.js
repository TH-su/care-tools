/*
 * login.js — ログイン画面（login.html）の動き。部品は su-auth.js。
 * 画面に直書きのスクリプトを置かない（CSP で script-src 'self' に絞るため）ので、ここに分けている。
 */
(function () {
  'use strict';
  var S = SUAuth.STATUS;
  var VIEWS = ['loading', 'signedout', 'denied', 'enroll', 'verify', 'ok', 'error'];
  var $ = function (id) { return document.getElementById(id); };

  // 戻り先: このサイト内の「英数字.html」だけ受け付ける（よそのサイトへ飛ばす罠リンクに使わせない）
  var NEXT_KEY = 'su_auth_next';
  (function () {
    var n = new URLSearchParams(location.search).get('next');
    try {
      if (n && /^[a-z0-9][a-z0-9-]*\.html$/.test(n)) sessionStorage.setItem(NEXT_KEY, n);
    } catch (e) { /* sessionStorage が使えない端末では戻り先を覚えない */ }
  })();
  // 別アプリへの戻り先（?return=care-log・?return=polaris）。決め打ちの一覧にあるものだけ受け付ける。
  // care-log は supabase.ts が凍結で Google から戻る受け口を持てないため、ここでログインしてから戻す
  // （同じ持ち主の住所（https://持ち主.github.io）の兄弟のアプリなので、ログイン状態はそのまま care-log にも効く。
  //   戻り先は相対の住所で書き、施設ごとの GitHub の組織から配っても同じ組織の care-log へ戻す）
  var RETURN_KEY = 'su_auth_return';
  // polaris は1人用の行動管理アプリ（2026-12-28。中身の口は管理者だけ＝統合 0272）。こちらもログインの受け口を持たない
  var RETURNS = { 'care-log': '../care-log/', 'polaris': '../polaris/' };
  (function () {
    var r = new URLSearchParams(location.search).get('return');
    try {
      if (r && Object.prototype.hasOwnProperty.call(RETURNS, r)) sessionStorage.setItem(RETURN_KEY, r);
    } catch (e) { /* sessionStorage が使えない端末では戻り先を覚えない */ }
  })();
  function returnTarget() {
    try {
      var r = sessionStorage.getItem(RETURN_KEY);
      return r && Object.prototype.hasOwnProperty.call(RETURNS, r) ? RETURNS[r] : '';
    } catch (e) { return ''; }
  }

  function nextPage() {
    try {
      var n = sessionStorage.getItem(NEXT_KEY);
      return n && /^[a-z0-9][a-z0-9-]*\.html$/.test(n) ? n : '';
    } catch (e) { return ''; }
  }

  function msg(text, kind) {
    var m = $('msg');
    m.className = 'msg ' + (kind || 'ng');
    m.textContent = text || '';
  }
  // Google のアカウントが無い現場の職員の代わりの住所（accounts-noemail.js と同じ形・この画面は部品を読まない・2026-12-12）
  function noMail(e) { return typeof e === 'string' && /^f-[a-z0-9]{12}@noemail\.invalid$/.test(e.trim().toLowerCase()); }
  function fill(view, st) {
    var nm = $('denied-noemail');
    if (nm && view === 'denied') nm.hidden = !noMail(st.email);
    var root = $('v-' + view);
    root.querySelectorAll('[data-f]').forEach(function (el) {
      var k = el.getAttribute('data-f');
      if (k === 'email') el.textContent = noMail(st.email) ? 'Google なし（招待の QR で入った人）' : (st.email || '');
      if (k === 'message') el.textContent = st.message || '';
      if (k === 'role') { el.textContent = st.roleLabel || ''; el.className = 'pill ' + (st.role || ''); }
      if (k === 'how') el.textContent = howText(st);
    });
  }
  function howText(st) {
    var m = st.methods || [];
    var parts = [];
    if (m.indexOf('oauth') >= 0) parts.push('Google');
    if (m.indexOf('password') >= 0) parts.push('ID とパスワード');
    if (m.indexOf('magiclink') >= 0 || m.indexOf('otp') >= 0) parts.push('端末登録の QR');   // 2026-11-08 統合 0082
    if (m.indexOf('totp') >= 0 || st.aal === 'aal2') parts.push('2段階認証');
    return parts.join(' ＋ ') || '—';
  }
  function show(view, st) {
    VIEWS.forEach(function (v) { $('v-' + v).hidden = v !== view; });
    $('v-signout').hidden = !(st && st.email);
    // 登録の番号の欄は、ログインしていない・使えない・確かめられない時だけ出す（2026-11-16 統合 0095・仮置き）
    $('v-short').hidden = !(view === 'signedout' || view === 'denied' || view === 'error');
    if (st) fill(view, st);
    var h = $('v-' + view).querySelector('h2');
    if (h && view !== 'loading') { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }

  var current = null;
  // 2段階認証の欄の文を、管理者向け（今まで）と事務所のアカウント向け（2026-11-19 本人指示）で切り替える
  function mfaFor(office) {
    $('enroll-admin-note').hidden = office;
    $('enroll-office-note').hidden = !office;
    $('enroll-skip-note').hidden = office;
    $('verify-skip-note').hidden = office;
    $('enroll-skip').textContent = office ? 'あとで登録する' : 'あとで登録する（事務所として進む）';
    $('verify-skip').textContent = office ? 'あとで入れる' : '事務所として進む';
    $('enroll-warn-admin').hidden = office;
    $('enroll-warn-office').hidden = !office;
    $('enroll-qr-skip').hidden = !office;      // 管理者の QR の段は今までどおり「あとで」を出さない
  }
  // 「あとで」で戻る先。事務所のアカウントが2段階認証の欄から来た時（確かめの答えが OK）はそのまま、
  // 管理者が6桁を入れずに進む時は今までどおり「事務所（2段階認証なし）」として出す
  function skipTo(st) {
    if (st.status === S.OK) return st;
    return Object.assign({}, st, { role: 'office', roleLabel: SUAuth.ROLE_LABEL.office + '（2段階認証なし）' });
  }
  // 事務所のアカウントの「2段階認証」の欄。確かめている間に画面が変わった時の答えは捨てる
  var okGen = 0;
  async function officeMfa(st) {
    var gen = ++okGen;
    var box = $('ok-mfa');
    box.hidden = true;
    if (!st || st.role !== 'office' || st.aal === 'aal2') return;
    var id = null;
    try {
      var f = await SUAuth.client().auth.mfa.listFactors();
      if (f.error) return;                       // 確かめられない時は欄を出さない（今までと同じ）
      var v = (f.data.totp || []).filter(function (x) { return x.status === 'verified'; });
      id = v.length ? v[0].id : null;
    } catch (e) { return; }
    if (gen !== okGen || current !== st) return;
    box.dataset.factor = id || '';
    $('b-ok-mfa').textContent = id ? '認証アプリの6桁を入れる' : '2段階認証を登録する';
    box.hidden = false;
  }
  // 6桁を入れる画面: 予備の認証アプリを登録している人には、どの認証アプリの6桁かを選ばせる（2026-12-08 本人指示・su-mfa-self.js）。
  // 選ぶ欄は2つ以上ある時だけ出す。読めない・部品が無い時は今までどおり st.factorId（最初の1つ）で確かめる。答えの前に画面が変わったら捨てる
  var pickGen = 0;
  async function pickFactor(st) {
    var gen = ++pickGen;
    var wrap = $('verify-pick');
    wrap.hidden = true;
    if (!window.SUMfaSelf) return;
    var id = null;
    try { id = await window.SUMfaSelf.fillPick(wrap, $('verify-factor'), SUAuth.client(), st.factorId); } catch (e) { id = null; if (window.SUErrors) window.SUErrors.note('2段階認証の手段', String(e && e.message || e), 'login.js pickFactor'); }
    if (gen !== pickGen || current !== st) { wrap.hidden = true; return; }
    if (id && wrap.hidden) st.factorId = id;
  }
  function pickedFactor() {
    var w = $('verify-pick');
    if (w && !w.hidden && $('verify-factor').value) return $('verify-factor').value;
    return current && current.factorId;
  }
  // 管理者が2段階認証を済ませた時だけ、「2段階認証の手段」（予備の登録・なくした手段を外す）を出す
  var mfaSelf = null;
  function selfMfa(st) {
    var box = $('ok-mfa-self');
    if (mfaSelf) { mfaSelf.stop(); mfaSelf = null; }
    box.hidden = true;
    if (!st || st.role !== 'admin' || st.aal !== 'aal2' || !window.SUMfaSelf) return;
    try {
      mfaSelf = window.SUMfaSelf.mount(box, SUAuth.client());
      box.hidden = false;
      mfaSelf.reload();
    } catch (e) { box.hidden = true; mfaSelf = null; if (window.SUErrors) window.SUErrors.note('2段階認証の手段', String(e && e.message || e), 'login.js selfMfa'); }
  }
  async function refresh() {
    okGen++;
    pickGen++;
    show('loading');
    var st;
    // ログイン画面の確かめ直しは、同じタブの控え（su-auth.js）を使わず必ずデータベースに確かめる（2026-10-24 代表者の決定5）
    try { st = await SUAuth.check({ fresh: true }); }
    catch (e) { st = { status: S.ERROR, message: String(e && e.message || e) }; }
    current = st;
    switch (st.status) {
      case S.SIGNED_OUT: show('signedout', st); if (st.message) msg(st.message); break;
      case S.DENIED: show('denied', st); break;
      case S.MFA_ENROLL:
        mfaFor(false);
        $('enroll-start').hidden = false; $('enroll-qr').hidden = true;
        show('enroll', st); break;
      case S.MFA_VERIFY: mfaFor(false); show('verify', st); $('code-verify').value = ''; $('code-verify').focus(); pickFactor(st); break;
      case S.OK: showOk(st); break;
      default: show('error', st);
    }
  }
  function showOk(st) {
    var back = returnTarget();
    if (back) {
      // 使える状態になったら、そのまま元のアプリへ戻る（現場で1タップ減らす）
      try { sessionStorage.removeItem(RETURN_KEY); } catch (e) { /* 何もしない */ }
      msg('ログインしました。' + (back === RETURNS.polaris ? ' Polaris ' : '記録アプリ') + 'へ戻ります…', 'ok');
      location.replace(back);
      return;
    }
    show('ok', st);
    $('b-accounts').hidden = st.role !== 'admin';
    $('b-menu').hidden = st.role !== 'admin';
    $('b-access').hidden = st.role !== 'admin';
    $('b-shadow').hidden = st.role !== 'admin' && st.role !== 'office';
    if (window.SULoginInvite) window.SULoginInvite.toggle(st.role === 'admin');   // 招待の案内の印刷（管理者だけ・2026-12-05・login-invite.js）
    officeMfa(st);
    selfMfa(st);
    var n = nextPage();
    var b = $('b-next');
    if (n) {
      b.textContent = '元の画面へ戻る';
      b.setAttribute('href', n);
      try { sessionStorage.removeItem(NEXT_KEY); } catch (e) { /* 何もしない */ }
    }
  }

  function busy(btn, on) {
    if (!btn) return;
    btn.disabled = on;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = '確かめています…'; }
    else if (btn.dataset.label) btn.textContent = btn.dataset.label;
  }

  // メニューの控え（su-menu.js の su_menu_v1＝前にログインした人の役割と並び）を消す。
  // ログアウト・別の人でのログインの後に、前の人の並び・非表示がメニューに残らないようにする（2026-10-23 反証レビュー）
  function forgetMenu() { try { localStorage.removeItem('su_menu_v1'); } catch (e) { /* 消せなくてもメニューは読み直す */ } }

  $('b-google').addEventListener('click', async function () {
    msg('');
    forgetMenu();
    busy(this, true);
    try { await SUAuth.signInGoogle(); }   // 成功すると Google の画面へ移る
    catch (e) { busy(this, false); msg(e.message); }
  });

  document.addEventListener('click', async function (ev) {
    var a = ev.target.closest('[data-act]');
    if (!a) return;
    var act = a.getAttribute('data-act');
    if (act === 'signout' || act === 'switch') {
      msg('');
      busy(a, true);
      forgetMenu();
      try { await SUAuth.signOut(); } catch (e) { /* 通信できなくても端末の記録は消える */ }
      busy(a, false);
      await refresh();
      if (act === 'signout') msg('この端末からログアウトしました。', 'ok');
    }
    if (act === 'skip' && current) {
      msg('');
      showOk(skipTo(current));
    }
  });

  $('b-ok-mfa').addEventListener('click', function () {
    if (!current || current.status !== S.OK || current.role !== 'office') return;
    msg('');
    okGen++;
    mfaFor(true);
    var id = $('ok-mfa').dataset.factor || '';
    if (id) {
      current.factorId = id;
      show('verify', current); $('code-verify').value = ''; $('code-verify').focus();
      pickFactor(current);
    } else {
      $('enroll-start').hidden = false; $('enroll-qr').hidden = true;
      show('enroll', current);
    }
  });

  $('b-enroll').addEventListener('click', async function () {
    msg('');
    busy(this, true);
    try {
      var r = await SUAuth.enrollTotp();
      $('qr').src = r.qr;
      $('secret').textContent = r.secret;
      $('enroll-qr').dataset.factor = r.factorId;
      $('enroll-start').hidden = true;
      $('enroll-qr').hidden = false;
      $('code-enroll').focus();
    } catch (e) { msg(e.message); }
    busy(this, false);
  });

  async function verify(btn, input, factorId) {
    var code = input.value.replace(/\D/g, '');
    if (code.length !== 6) { msg('6桁の数字を入れてください。'); input.focus(); return; }
    msg('');
    busy(btn, true);
    try {
      await SUAuth.verifyTotp(factorId, code);
      // QR と手入力用の文字は、確認が済んだら画面から消す
      $('qr').removeAttribute('src');
      $('secret').textContent = '';
      await refresh();
      msg('2段階認証を確認しました。', 'ok');
    } catch (e) {
      msg(e.message);
      input.select();
    }
    busy(btn, false);
  }
  $('b-enroll-verify').addEventListener('click', function () {
    verify(this, $('code-enroll'), $('enroll-qr').dataset.factor);
  });
  $('b-verify').addEventListener('click', function () {
    verify(this, $('code-verify'), pickedFactor());
  });
  // 6桁が揃ったら Enter でも確認できる
  [['code-enroll', 'b-enroll-verify'], ['code-verify', 'b-verify']].forEach(function (p) {
    $(p[0]).addEventListener('keydown', function (ev) { if (ev.key === 'Enter') $(p[1]).click(); });
  });
  $('b-retry').addEventListener('click', refresh);

  // 登録の番号（8文字）のそろえ方。enroll.js の shortOf と一字一句同じ（check/unit/device_enroll_page_test.js が確かめる）
  // SHORTOF-BEGIN
  function shortOf(v) {
    var s = String(v == null ? '' : v);
    if (s.length > 32) return '';
    try { s = s.normalize('NFKC'); } catch (e) { /* 古い端末はそのまま */ }
    s = s.toUpperCase().replace(/[\s\-\u2010-\u2015\u2212\u30fc\uff70]/g, '');
    return /^[2-9A-HJKMNP-Z]{8}$/.test(s) ? s : '';
  }
  // SHORTOF-END
  // 登録の番号で登録: そろえてから端末の登録（enroll.html）へ # の後ろに入れて移る（同じ道で受け口へ送る）。
  // 移る前に欄を空にする（戻るボタンの控えに残さない）。location.replace なので、この画面の履歴に番号の住所は残らない
  function submitShort() {
    var inp = $('short-code');
    var c = shortOf(inp.value);
    if (!c) {
      msg('登録の番号は、QR の下に出ている8文字です（数字の0・1と、英字のO・I・Lは使っていません）。確かめてもう一度入れてください。');
      inp.focus();
      return;
    }
    msg('');
    inp.value = '';
    forgetMenu();
    location.replace('enroll.html#c=' + c);
  }
  $('b-short').addEventListener('click', submitShort);
  $('short-code').addEventListener('keydown', function (ev) { if (ev.key === 'Enter') submitShort(); });

  refresh();
})();
