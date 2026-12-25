/*
 * accounts-enroll.js — 使える人の管理（accounts.html）の「端末登録の QR」（2026-11-08 新設・代表者の決定 段4・care-backend 統合 0082）
 * ════════════════════════════════════════════════════════════════
 * 1. 管理者が現場のアカウント（同じ施設の有効な現場だけ。事務所・管理者は選べない）と、必要なら端末の用途・呼び名を選んで「QR を出す」
 * 2. データベースの device_enroll_issue が1回限り・10分の番号を作り（データベースに置くのはハッシュだけ）、番号を1回だけ返す
 * 3. 画面は「このサイトの enroll.html#c=番号」を QR の絵（su-qr.js・同じサイトの部品）にして出す。端末のカメラで読むと受け取りページが開く
 * 4. 出している間は数秒ごとに一覧を読み直し、使われたら QR を消して「登録できました」と出す。期限が来たら QR を消す
 * 5. 一覧の取り消していない行は「取り消す」（登録した端末はログインそのものが消える）。「このアカウントの端末を全部取り消す」もある
 * 6. QR の下に8文字の「登録の番号」（ABCD-EFGH の形・2026-11-16 代表者の決定 案A・care-backend 統合 0095）を出す。iPhone のホーム画面に置いた
 *    アプリは Safari と保存場所が別で、カメラで読んだ QR のログインが届かないため、そのアプリのログインの画面でこの8文字を打って登録する。
 *    QR と同じ1回限り・10分（どちらで使っても、もう片方も使えなくなる）。データベースが short を返さない時（0095 の前）は QR だけを出す
 * ★できる人の判定はデータベース（管理者＋2段階認証＝aal2 でなければ 42501）。この画面は見せ方を整えるだけ。
 * ★番号はメモリにだけ持つ（localStorage・sessionStorage・記録・送信のどれにも入れない）。QR を消したら変数も手放す。画面だけで印刷しない。
 *   登録の番号も同じ（画面の文字にだけ出し、QR を消す時に画面の文字も消す）。番号は口で伝えるか画面を見せて伝え、チャット・メールでは送らない
 *   （画面の説明の1行に書いてある・仮置き）。短い番号は合わない番号が多いとデータベースが止め、その間は QR だけになる（統合 0095）。
 * ★QR に入れるのは受け取りページの住所と番号だけ（合言葉・メール・鍵は入れない）。番号は URL の # の後ろ＝サーバーへは送られない。
 * ★データベースの関数がまだ無い時は「まだ使えません」と出すだけ（ほかの欄は今までどおり動く）。表示はすべて textContent。
 * 7. 「登録した端末」（2026-12-05 本人指示・care-backend 統合 0160）: 同じ一覧の読み直しから、結んでいて取り消していない端末だけを
 *    別の欄に1台1行で出す（呼び名・アカウント・用途・登録した日・最後に使った日・切れるまでの日数）。取り消しは上の 5 と同じ口と確かめ。
 *    用途は QR を出した時に選んだ値（端末の用途の割り当て＝アプリの使える人とは別）。最後に使った日はデータベースが 0160 の後だけ返す
 *    （0160 の前は「分かりません」と出し、ほかは今までどおり）。
 * 8. 新しい職員の招待（2026-12-06 本人指示・代表者の決定「画面か口で渡す」「招待の時だけ門番を開ける」・care-backend 統合 0163）:
 *    まだ一度もログインしていない現場のアカウントも選べるようにし（データベースが候補に invite を返す時だけ。返さない古いデータベースでは今までどおり選べない）、
 *    選んだ時は端末の用途を「現場の端末」に決めて変えさせない（データベースも招待の用途は現場に決める）。出したものは今までと同じ QR と8文字の番号で、
 *    職員が自分のスマホのカメラで読むか、スマホのログインの画面の「登録の番号」に8文字を打つと、そのスマホだけで初めてのログインと端末の登録が済む。
 *    渡し方は今までどおり画面を見せるか口で伝える（チャット・メールでは送らない）。1回だけ・10分も今までどおり。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ROLE = { field: '現場', office: '事務所' };
  var DEV = { field: '現場の端末', office: '事務所PC' };
  var STATE = { open: '使われるのを待っています', expired: '期限切れ', active: '登録した端末', lapsed: '180日使っていない端末', failed: '登録できませんでした', revoked: '取り消した端末', canceled: '取り消した QR' };
  var POLL_MS = 4000;
  var SHORT_RE = /^[2-9A-HJKMNP-Z]{8}$/;   // 登録の番号（0095）: 0・O・1・I・L を使わない31字の8字
  var invites = {};   // 招待になる人（メール → true）。候補を読み直すたびに作り直す（端末には残さない）
  var INVITE_SUFFIX = ' … まだログインしていない（招待になります）';
  var live = null;   // 出している QR { id, expiresAt, timer } ※番号そのものは持ち続けない

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function note(text, kind) {
    var m = $('en-msg');
    m.className = 'msg ' + (kind || 'ng');
    m.textContent = text || '';
  }
  function missing(err) {
    var c = err && err.code, m = String(err && err.message || '');
    return c === 'PGRST202' || c === '42883' || /could not find the function|does not exist/i.test(m);
  }
  function friendly(err) {
    var code = err && err.code;
    var m = String(err && err.message || err || '');
    if (code === '42501' || /permission denied/i.test(m)) return 'この操作をする権限がありません。管理者として2段階認証まで済んでいるか確かめてください。';
    if (/failed to fetch|network|load failed/i.test(m)) return '通信できませんでした。電波・Wi-Fi を確かめてから、もう一度試してください。';
    return 'うまくいきませんでした。少し待ってからもう一度試してください。';
  }
  var REFUSE = {
    badaccount: 'このアカウントは選べません（選べるのは同じ施設の止めていない現場のアカウントだけです）。',
    toomany: 'まだ使われていない QR が5つあります。使うか、下の一覧で取り消してから出してください。',
    badrole: '端末の用途を選び直してください。',
    badlabel: '端末の呼び名は20字までにしてください。'
  };
  var IDLE_DAYS = 180;   // 最後に使ってから180日で切れる（統合 0085）
  function day(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d)) return '';
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
  }
  function daysSince(iso, now) {
    var d = new Date(iso);
    if (!iso || isNaN(d)) return null;
    return Math.max(0, Math.floor(((now || Date.now()) - d.getTime()) / 86400000));
  }
  /* 暦の日で何日前か（その日の0時どうしの差）。経過の時間で数えると、前の日の夜に使った端末が「今日」と出るため（反証レビュー 2026-12-05） */
  function calDaysAgo(iso, now) {
    var d = new Date(iso);
    if (!iso || isNaN(d)) return null;
    var n = new Date(now || Date.now());
    var a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    var b = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
    return Math.max(0, Math.round((b - a) / 86400000));
  }
  function fmt(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  async function rpc(name, args) {
    var r = await SUAuth.client().rpc(name, args || {});
    if (r.error) throw r.error;
    return r.data;
  }

  // Google のアカウントが無い人の代わりの住所は画面に出さず札にする（accounts-noemail.js・2026-12-12 本人指示）
  function mail(e) { return window.SUNoEmail ? window.SUNoEmail.show(e) : (e == null ? '' : String(e)); }

  function fillAccounts(rows) {
    var sel = $('en-acct');
    var keep = sel.value;
    var opts = [el('option', null, '選んでください')];
    invites = {};
    opts[0].value = '';
    rows.forEach(function (a) {
      // 0163: データベースが invite を返す時は、まだログインしていない人も「招待」として選べる。返さない古いデータベースでは今までどおり選べない
      // 招待の途中で止まった人（利用者はあるが、まだ端末を登録していない）も、データベースが invite と返せば招待（反証レビュー 2026-12-06）
      var inv = a.invite === true;
      var o = el('option', null, (a.label || '（名前なし）') + '（' + (ROLE[a.role] || a.role) + '）' + (inv ? INVITE_SUFFIX : a.ready ? '' : ' … まだログインしていない'));
      o.value = a.email;
      if (inv) invites[a.email] = true;
      if (!a.ready && !inv) o.disabled = true;
      opts.push(o);
    });
    sel.replaceChildren.apply(sel, opts);
    if (keep) sel.value = keep;
    if (sel.selectedIndex < 0 || (sel.selectedOptions[0] && sel.selectedOptions[0].disabled)) sel.value = '';
    syncInvite();
  }
  /* 選んだ人が招待（まだログインしていない人）かどうかで、用途の選択とボタンの文を合わせる */
  function isInvite() {
    var v = $('en-acct').value;
    return !!(v && Object.prototype.hasOwnProperty.call(invites, v));
  }
  var prevRole = '';
  function syncInvite() {
    var inv = isInvite();
    var role = $('en-role');
    /* 招待で「現場の端末」に決めた後に招待でない人へ戻った時は、招待の前の用途へ戻す（黙って現場のまま送らない） */
    if (inv) {
      if (!role.disabled) prevRole = role.value;
      role.value = 'field'; role.disabled = true;
    } else if (role.disabled) { role.value = prevRole; role.disabled = false; }
    $('b-enroll').textContent = inv ? '招待の QR を出す' : 'QR を出す';
    var h = $('en-invite-hint'); if (h) h.hidden = !inv;
  }

  function renderList(rows) {
    renderDevices(rows);
    var ul = $('en-list');
    if (!rows.length) { ul.replaceChildren(el('li', 'muted', 'まだありません。')); return; }
    ul.replaceChildren.apply(ul, rows.map(function (r) {
      var li = el('li');
      var left = el('div');
      left.appendChild(el('div', 'nm', (r.deviceLabel ? r.deviceLabel + ' … ' : '') + (r.label || mail(r.email))));
      left.appendChild(el('div', 'em', mail(r.email)));
      var tags = el('div', 'tags');
      tags.appendChild(el('span', 'tag st-' + r.state, STATE[r.state] || r.state));
      if (r.deviceRole) tags.appendChild(el('span', 'tag', DEV[r.deviceRole] || r.deviceRole));
      tags.appendChild(el('span', 'tag', '出した ' + fmt(r.createdAt)));
      if (r.boundAt) tags.appendChild(el('span', 'tag', '登録 ' + fmt(r.boundAt)));
      left.appendChild(tags);
      li.appendChild(left);
      var ops = el('div', 'ops');
      if (r.state === 'open' || r.state === 'active' || r.state === 'lapsed' || r.state === 'failed') {
        var dev = r.state === 'active' || r.state === 'lapsed';
        var b = el('button', 'btn sm ng', dev ? 'この端末を取り消す' : 'この QR を取り消す');
        b.type = 'button';
        b.addEventListener('click', function () { revoke(r, b); });
        ops.appendChild(b);
      }
      li.appendChild(ops);
      return li;
    }));
  }

  /* 登録した端末（結んでいて取り消していない端末だけ・最後に使った日の新しい順） */
  function renderDevices(rows) {
    var ul = $('dv-list');
    if (!ul) return;
    var devs = rows.filter(function (r) { return isLogin(r.state); });
    devs.sort(function (a, b) { return String(b.lastUsedAt || b.boundAt || '').localeCompare(String(a.lastUsedAt || a.boundAt || '')); });
    $('dv-count').textContent = devs.length ? devs.length + '台' : '';
    if (!devs.length) { ul.replaceChildren(el('li', 'muted', '登録した端末はありません。')); return; }
    var now = Date.now();
    ul.replaceChildren.apply(ul, devs.map(function (r) {
      var li = el('li');
      var left = el('div');
      left.appendChild(el('div', 'nm', r.deviceLabel || '（呼び名なし）'));
      left.appendChild(el('div', 'em', (r.label || '（名前なし）') + ' ・ ' + mail(r.email)));
      var tags = el('div', 'tags');
      tags.appendChild(el('span', 'tag', r.deviceRole ? '用途: ' + (DEV[r.deviceRole] || r.deviceRole) : '用途: 決めていない'));
      if (r.boundAt) tags.appendChild(el('span', 'tag', '登録 ' + day(r.boundAt)));
      var hasLast = Object.prototype.hasOwnProperty.call(r, 'lastUsedAt');
      var idle = hasLast ? daysSince(r.lastUsedAt, now) : null;
      if (idle == null) tags.appendChild(el('span', 'tag', '最後に使った日: 分かりません'));
      else {
        var ago = calDaysAgo(r.lastUsedAt, now);
        tags.appendChild(el('span', 'tag', '最後に使った日 ' + day(r.lastUsedAt) + (ago === 0 ? '（今日）' : '（' + ago + '日前）')));
      }
      if (idle != null && IDLE_DAYS - idle <= 30) {
        var left30 = Math.max(0, IDLE_DAYS - idle);
        tags.appendChild(el('span', 'tag st-lapsed', left30 ? 'あと' + left30 + '日使わないと切れます' : 'まもなく切れます'));
      }
      left.appendChild(tags);
      li.appendChild(left);
      var ops = el('div', 'ops');
      var b = el('button', 'btn sm ng', 'この端末を取り消す');
      b.type = 'button';
      b.setAttribute('aria-label', (r.deviceLabel || '呼び名なし') + ' の端末を取り消す');
      b.addEventListener('click', function () { revoke(r, b); });
      ops.appendChild(b);
      li.appendChild(ops);
      return li;
    }));
  }

  async function reload() {
    var c = await rpc('device_enroll_candidates');
    fillAccounts((c && c.rows) || []);
    var l = await rpc('device_enroll_list');
    var rows = (l && l.rows) || [];
    renderList(rows);
    return rows;
  }

  function hideQr() {
    if (live && live.timer) clearInterval(live.timer);
    live = null;
    $('en-qr-img').replaceChildren();
    $('en-qr-short').textContent = '';   // 登録の番号も画面から消す
    $('en-qr-short-box').hidden = true;
    var noneEl0 = $('en-qr-short-none'); if (noneEl0) noneEl0.hidden = true;
    $('en-qr').hidden = true;
    var ih0 = $('en-qr-invite'); if (ih0) ih0.hidden = true;
    $('b-enroll').disabled = false;
  }

  function isLogin(st) { return st === 'active' || st === 'lapsed'; }
  async function revoke(r, btn, again) {
    var name = (r.deviceLabel ? r.deviceLabel + '（' : '') + (r.label || mail(r.email)) + (r.deviceLabel ? '）' : '');
    var q = isLogin(r.state)
      ? name + ' の端末のログインを取り消しますか？\n\nその端末はその場で何も見られなくなります。' + (window.SUNoEmail && window.SUNoEmail.is(r.email)
          ? '使い続けるには、もう一度 QR を出して読んでもらいます（Google のアカウントが無い人なので、Google では入れません）。'
          : '使い続けるには、もう一度 QR を読むか Google でログインします。')
      : name + ' 用に出した QR を取り消しますか？';
    if (!(await window.SUDialog.confirm(q))) return;
    /* 画面の中の窓は答えを待つ間も画面が動く。窓の間にその QR が端末で読まれると、聞いた文（QR を取り消す）と効き目（端末のログインを取り消す）がずれる。
       答えの後に今の一覧で確かめ直し、ログインかどうかが変わっていれば今の状態の文で聞き直す（1回だけ）。行が無くなっていれば何も送らない（2026-11-13 反証レビューの指摘・仮置き） */
    if (!again) {
      var now = null;
      try { var rows = await reload(); for (var i = 0; i < rows.length; i++) if (rows[i].id === r.id) now = rows[i]; } catch (e) { now = r; }
      if (!now) return;
      if (isLogin(now.state) !== isLogin(r.state)) return revoke(now, btn, true);
    }
    btn.disabled = true;
    try {
      await rpc('device_enroll_revoke', { p_id: r.id });
      if (live && live.id === r.id) hideQr();
      note('取り消しました。', 'ok');
      dvNote(isLogin(r.state) ? '端末を取り消しました。' : '', 'ok');
      await reload();
    } catch (e) {
      btn.disabled = false;
      note(friendly(e));
      dvNote(isLogin(r.state) ? friendly(e) : '', 'ng');
    }
  }
  function dvNote(text, kind) {
    var m = $('dv-msg');
    if (!m) return;
    m.className = 'msg ' + (text ? kind || 'ng' : '');
    m.textContent = text || '';
  }

  async function issue() {
    var email = $('en-acct').value;
    var inv = isInvite();
    var role = inv ? 'field' : ($('en-role').value || null);   // 招待はいつも現場の端末（データベースも同じに決める）
    var label = $('en-label').value.trim();
    if (!email) { note('ログインさせるアカウントを選んでください。'); $('en-acct').focus(); return; }
    if (label.length > 20) { note(REFUSE.badlabel); $('en-label').focus(); return; }
    note('');
    hideQr();
    $('b-enroll').disabled = true;
    var res;
    try {
      res = await rpc('device_enroll_issue', { p_email: email, p_device_role: role, p_label: label });
    } catch (e) {
      $('b-enroll').disabled = false;
      note(friendly(e));
      return;
    }
    if (!res || res.ok !== true || typeof res.code !== 'string' || !/^[0-9a-f]{40}$/.test(res.code)) {
      $('b-enroll').disabled = false;
      note(REFUSE[res && res.error] || 'QR を出せませんでした。');
      return;
    }
    var url = new URL('enroll.html', location.href);
    url.search = '';
    url.hash = 'c=' + res.code;
    var svg;
    var invited = res.invite === true;
    try { svg = SUQr.svg(url.href, { px: 280, label: invited ? '招待の QR（職員のスマホのカメラで読んでください）' : '端末登録の QR（端末のカメラで読んでください）' }); } catch (e) { svg = null; }
    res.code = '';   // 番号は絵にしたら手放す
    url = null;
    var shortCapable = Object.prototype.hasOwnProperty.call(res, 'short');   // 0095 の後（上限の間は short が null で届く）
    var short = typeof res.short === 'string' && SHORT_RE.test(res.short) ? res.short.slice(0, 4) + '-' + res.short.slice(4) : '';
    res.short = '';   // 登録の番号も画面の文字にしたら手放す
    if (!svg) { $('b-enroll').disabled = false; note('QR を描けませんでした。'); return; }
    $('en-qr-img').replaceChildren(svg);
    $('en-qr-short').textContent = short;
    $('en-qr-short-box').hidden = !short;
    var noneEl = $('en-qr-short-none'); if (noneEl) noneEl.hidden = !!short || !shortCapable;
    short = '';
    var opt = $('en-acct').selectedOptions[0];
    var dr = res.deviceRole === 'field' || res.deviceRole === 'office' ? res.deviceRole : role;
    $('en-qr-for').textContent = (invited ? '招待：' : '') + (opt ? opt.textContent.replace(INVITE_SUFFIX, '').replace(/ … まだログインしていない$/, '') : email) + (dr ? ' ・ ' + DEV[dr] : '');
    var ih = $('en-qr-invite'); if (ih) ih.hidden = !invited;
    $('en-qr').hidden = false;
    live = { id: res.id, expiresAt: new Date(res.expiresAt).getTime(), timer: null, last: 0 };
    tick();
    live.timer = setInterval(tick, 1000);
    reload().catch(function () {});
  }

  async function tick() {
    if (!live) return;
    var left = Math.max(0, Math.round((live.expiresAt - Date.now()) / 1000));
    if (left <= 0) { hideQr(); note('QR の期限（10分）が過ぎたので消しました。必要ならもう一度出してください。', 'warn'); reload().catch(function () {}); return; }
    $('en-qr-exp').textContent = 'あと ' + Math.floor(left / 60) + '分' + (left % 60 < 10 ? '0' : '') + (left % 60) + '秒 使えます（1回だけ）';
    if (Date.now() - live.last < POLL_MS || document.hidden) return;
    live.last = Date.now();
    var id = live.id;
    try {
      var l = await rpc('device_enroll_list');
      var rows = (l && l.rows) || [];
      var me = rows.filter(function (r) { return r.id === id; })[0];
      if (!live || live.id !== id) return;
      if (me && me.state !== 'open') {
        hideQr();
        if (me.state === 'active') note('端末の登録ができました。その端末はメニューへ移ります。', 'ok');
        else note('QR は使われましたが、登録できませんでした。もう一度出してください。');
      }
      renderList(rows);
    } catch (e) { /* 読み直せない時は次の回にもう一度 */ }
  }

  async function show() {
    var sec = $('sec-enroll');
    if (!sec || !window.SUQr) return;
    sec.hidden = false;
    var dv = $('sec-devices');
    if (dv) dv.hidden = false;
    try {
      await reload();
      $('en-form').hidden = false;
    } catch (e) {
      $('en-form').hidden = true;
      note(missing(e) ? 'まだ使えません（データベースの準備が済んでいません）。' : friendly(e), 'warn');
      var dm = $('dv-msg');
      if (dm) { dm.className = 'msg warn'; dm.textContent = missing(e) ? 'まだ使えません（データベースの準備が済んでいません）。' : friendly(e); }
    }
  }

  async function revokeAll() {
    var email = $('en-acct').value;
    if (!email) { note('取り消すアカウントを選んでください。'); $('en-acct').focus(); return; }
    var opt = $('en-acct').selectedOptions[0];
    var name = opt ? opt.textContent.replace(INVITE_SUFFIX, '').replace(/ … まだログインしていない$/, '') : email;
    if (!(await window.SUDialog.confirm(name + ' で登録した端末と、まだ使われていない QR を全部取り消しますか？\n\nその端末はその場で何も見られなくなります。'))) return;
    var btn = $('b-enroll-revoke-all');
    btn.disabled = true;
    try {
      var res = await rpc('device_enroll_revoke_account', { p_email: email });
      hideQr();
      var n = res && typeof res.revoked === 'number' ? res.revoked : 0;
      note(n ? n + '件を取り消しました。' : '取り消すものはありませんでした。', 'ok');
      await reload();
    } catch (e) {
      note(friendly(e));
    }
    btn.disabled = false;
  }

  $('b-enroll').addEventListener('click', issue);
  $('en-acct').addEventListener('change', syncInvite);
  $('b-enroll-revoke-all').addEventListener('click', revokeAll);
  $('b-enroll-close').addEventListener('click', function () { hideQr(); note(''); });
  // 画面を離れる時は QR を消す（戻るボタンの控えに残さない）
  window.addEventListener('pagehide', hideQr);

  window.SUAccountsEnroll = { show: show, refresh: function () { return reload().catch(function () {}); }, _renderDevices: renderDevices };
})();
