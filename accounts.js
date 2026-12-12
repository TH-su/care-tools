/*
 * accounts.js — 使える人の管理（accounts.html）の動き。
 * 読み書きの可否はデータベース（許可リストの RLS・最後の管理者の保護）が決める。
 * この画面は「管理者でなければ何も出さない」「自分の行は触らせない」を重ねて見せ方を整えるだけ。
 */
/* 画面の中の窓（su-dialog.js）が読めなかった時の受け口（2026-11-13）。ブラウザの窓に落とし、呼ぶ側と同じ約束（Promise）で答える。
   この画面は CSP で直書きのスクリプトを置かないため、職員マスタと同じ中身をここに置く。書き出し・端末登録の QR の欄は
   この部品（start → show）が開くので、受け口はここ1か所で足りる */
if (!window.SUDialog) window.SUDialog = {
  alert: function (m) { try { window.alert(m); } catch (_) { /* 何もしない */ } return Promise.resolve(); },
  confirm: function (m) { var r = false; try { r = !!window.confirm(m); } catch (_) { /* 何もしない */ } return Promise.resolve(r); },
  busy: function () { return false; },
  idle: function () { return Promise.resolve(); }
};
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ROLE = SUAuth.ROLE_LABEL;
  // Google のアカウントが無い現場の職員（代わりの住所・accounts-noemail.js・2026-12-12 本人指示）。部品が無い時は今までどおり
  var NE = window.SUNoEmail || { is: function () { return false; }, show: function (e) { return e == null ? '' : String(e); }, make: function () { return null; } };
  var me = null;          // SUAuth.check() の結果
  var tenantId = null;    // 追加する行の事業者（自分の行から取る）

  function msg(text, kind) {
    var m = $('msg');
    m.className = 'msg ' + (kind || 'ng');
    m.textContent = text || '';
    if (text) m.scrollIntoView({ block: 'nearest' });
  }
  function view(name) {
    $('v-loading').hidden = name !== 'loading';
    $('v-gate').hidden = name !== 'gate';
    $('v-admin').hidden = name !== 'admin';
  }

  // データベースの断り文句を、画面で意味の通る言葉へ
  function friendly(err) {
    var code = err && err.code;
    var m = String(err && err.message || err || '');
    if (code === '23505') return 'このメールアドレスはすでに登録されています。';
    if (code === '23514' && /最後の管理者/.test(m)) return m;
    if (code === '23514') return 'この内容では登録できません（メールアドレスの形や役割を確かめてください）。';
    if (code === '42501' || /row-level security|permission denied/i.test(m)) {
      return 'この操作をする権限がありません。管理者として2段階認証まで済んでいるか確かめてください。';
    }
    if (/failed to fetch|network|load failed/i.test(m)) return '通信できませんでした。電波・Wi-Fi を確かめてから、もう一度試してください。';
    return m || 'うまくいきませんでした。';
  }

  async function load() {
    var r = await SUAuth.client().from('allowed_accounts')
      .select('email,role,is_active,allow_password,label,tenant_id')
      .order('is_active', { ascending: false })
      .order('role', { ascending: true })
      .order('email', { ascending: true });
    if (r.error) throw r.error;
    return r.data || [];
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function row(a) {
    var li = el('li', a.is_active ? '' : 'off');
    var isMe = a.email === me.email;
    var left = el('div');
    left.appendChild(el('div', 'nm', a.label || '（名前なし）'));
    var noMail = NE.is(a.email);
    left.appendChild(el('div', 'em', NE.show(a.email)));
    var tags = el('div', 'tags');
    tags.appendChild(el('span', 'pill ' + a.role, ROLE[a.role] || a.role));
    if (a.allow_password) tags.appendChild(el('span', 'tag shared', '施設共有・パスワード可'));
    if (isMe) tags.appendChild(el('span', 'tag me', '自分'));
    left.appendChild(tags);
    li.appendChild(left);

    var ops = el('div', 'ops');
    if (isMe) {
      ops.appendChild(el('span', 'muted', '自分の行はここでは変えられません'));
    } else if (a.is_active) {
      var sel = el('select', 'sel');
      sel.setAttribute('aria-label', (a.label || NE.show(a.email)) + ' の役割');
      ['field', 'office', 'admin'].forEach(function (k) {
        var o = el('option', null, ROLE[k]);
        o.value = k;
        if (k === a.role) o.selected = true;
        sel.appendChild(o);
      });
      // パスワード可の行（施設共有）は管理者にできない（データベースの約束）
      if (a.allow_password) sel.querySelector('option[value=admin]').disabled = true;
      // Google なしの行は現場だけ（事務所・管理者は Google で入るため、変えると誰も入れなくなる）
      if (noMail) {
        sel.querySelector('option[value=office]').disabled = true;
        sel.querySelector('option[value=admin]').disabled = true;
      }
      sel.addEventListener('change', function () { changeRole(a, sel); });
      ops.appendChild(sel);
      var stop = el('button', 'btn sm ng', '停止');
      stop.type = 'button';
      stop.addEventListener('click', function () { setActive(a, false, stop); });
      ops.appendChild(stop);
    } else {
      var resume = el('button', 'btn sm', '再開');
      resume.type = 'button';
      resume.addEventListener('click', function () { setActive(a, true, resume); });
      ops.appendChild(resume);
    }
    li.appendChild(ops);
    return li;
  }

  var lastList = [];
  function render(list) {
    lastList = list || [];
    var on = list.filter(function (a) { return a.is_active; });
    var off = list.filter(function (a) { return !a.is_active; });
    $('list-on').replaceChildren.apply($('list-on'), on.map(row));
    $('list-off').replaceChildren.apply($('list-off'), off.map(row));
    $('count-on').textContent = on.length + '人';
    $('count-off').textContent = off.length + '人';
    $('sec-off').hidden = off.length === 0;
  }

  async function reload() {
    render(await load());
  }

  async function changeRole(a, sel) {
    var to = sel.value;
    var name = a.label || NE.show(a.email);
    if (NE.is(a.email) && to !== 'field') {
      sel.value = a.role;
      msg(name + ' は Google のアカウントが無いので「現場」のままです。事務所・管理者にする時は、その人の Google のメールアドレスで追加し直してください。');
      return;
    }
    var extra = to === 'admin' ? '\n\n管理者は、次のログインで2段階認証の登録が必要になります。' : '';
    if (!(await window.SUDialog.confirm(name + ' の役割を「' + ROLE[a.role] + '」から「' + ROLE[to] + '」に変えますか？' + extra))) {
      sel.value = a.role;
      return;
    }
    msg('');
    sel.disabled = true;
    var r = await SUAuth.client().from('allowed_accounts').update({ role: to }).eq('email', a.email).select('email');
    sel.disabled = false;
    if (r.error || !r.data || !r.data.length) {
      sel.value = a.role;
      msg(r.error ? friendly(r.error) : '変更できませんでした（権限が無いか、すでに消えています）。');
      return;
    }
    msg(name + ' の役割を「' + ROLE[to] + '」にしました。', 'ok');
    await reload();
  }

  async function setActive(a, on, btn) {
    var name = a.label || NE.show(a.email);
    var q = on ? name + ' を再開しますか？（また使えるようになります）' + (NE.is(a.email) ? '\n\nGoogle のアカウントが無い人は、止めた時に端末の登録が取り消されています。再開した後、下の「端末登録の QR」で招待の QR を出し直してください。' : '')
               : name + ' を停止しますか？\n\n停止すると、その人はその場で何も見られなくなります（あとで再開できます）。';
    if (!(await window.SUDialog.confirm(q))) return;
    msg('');
    btn.disabled = true;
    var r = await SUAuth.client().from('allowed_accounts').update({ is_active: on }).eq('email', a.email).select('email');
    btn.disabled = false;
    if (r.error || !r.data || !r.data.length) {
      msg(r.error ? friendly(r.error) : '変更できませんでした（権限が無いか、すでに消えています）。');
      return;
    }
    msg(name + (on ? ' を再開しました。' : ' を停止しました。'), 'ok');
    await reload();
  }

  var EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

  // 「Google のアカウントが無い」の印: 付けるとメールの欄を隠し、役割を現場に決める（2026-12-12 本人指示）
  function noMailUi() {
    var on = !!($('f-noemail') && $('f-noemail').checked);
    if ($('f-email-box')) $('f-email-box').hidden = on;
    if ($('f-noemail-hint')) $('f-noemail-hint').hidden = !on;
    if (on) { $('f-email').value = ''; $('f-role').value = 'field'; }
    $('f-role').disabled = on;
  }
  if ($('f-noemail')) {
    if (!window.SUNoEmail) { $('f-noemail').checked = false; $('f-noemail').disabled = true; }   // 部品が読めない時は選ばせない
    $('f-noemail').addEventListener('change', noMailUi);
    noMailUi();   // ブラウザが印の状態だけを戻した時も、見た目と送る中身をそろえる
  }

  $('b-add').addEventListener('click', async function () {
    var noMail = !!($('f-noemail') && $('f-noemail').checked && window.SUNoEmail);
    var email = noMail ? NE.make() : $('f-email').value.trim().toLowerCase();
    var label = $('f-label').value.trim();
    var role = noMail ? 'field' : $('f-role').value;
    if (noMail && !email) { msg('この端末では追加できません（乱数を作れません）。別のパソコンで試してください。'); return; }
    if (!noMail && NE.is(email)) { msg('この形のメールアドレスは使えません。Google のアカウントが無い人は、上の印を付けて追加してください。'); $('f-email').focus(); return; }
    if (!noMail && !EMAIL_RE.test(email)) { msg('メールアドレスの形を確かめてください。'); $('f-email').focus(); return; }
    if (!label) { msg('名前（メモ）を入れてください。一覧で見分けるために使います。'); $('f-label').focus(); return; }
    var q = noMail ? label + ' を「現場」（Google のアカウントなし）として追加しますか？'
                   : email + '（' + label + '）を「' + ROLE[role] + '」として追加しますか？';
    // Google なしは押すたびに別の住所になるので、同じ名前（メモ）の Google なしの行があれば先に知らせる（二重に足さない）
    if (noMail && lastList.some(function (a) { return NE.is(a.email) && a.label === label; })) {
      q += '\n\n同じ名前（メモ）の「Google なし」の人がすでにいます。同じ人を2回足していないか確かめてください（別の人なら、名前（メモ）を見分けられるように変えてください）。';
    }
    if (role === 'admin') q += '\n\n管理者はこの画面も使えるようになります。初めてのログインで2段階認証の登録が必要です。';
    if (!(await window.SUDialog.confirm(q))) return;
    msg('');
    var btn = this;
    btn.disabled = true;
    var r;
    // 代わりの住所が重なった時（ほぼ起きない）だけ作り直す。3回まで
    for (var tries = 0; tries < 3; tries++) {
      r = await SUAuth.client().from('allowed_accounts')
        .insert({ email: email, label: label, role: role, tenant_id: tenantId })
        .select('email');
      if (!(noMail && r.error && r.error.code === '23505')) break;
      email = NE.make();
    }
    btn.disabled = false;
    if (r.error) { msg(noMail && r.error.code === '23505' ? '追加できませんでした。もう一度「追加する」を押してください。' : friendly(r.error)); return; }
    $('f-email').value = '';
    $('f-label').value = '';
    $('f-role').value = 'field';
    if ($('f-noemail')) $('f-noemail').checked = false;
    noMailUi();
    // 0163: 現場の人は Google を使わずに、本人のスマホだけで初めてのログインができる（下の「端末登録の QR」の招待）
    msg(noMail
      ? label + ' を追加しました（Google のアカウントなし）。下の「端末登録の QR」でこの人を選ぶと、招待の QR と8文字の番号が出ます。本人のスマホのカメラで読んでもらうと、初めてのログインと端末の登録が済みます。'
      : role === 'field'
      ? email + ' を追加しました。下の「端末登録の QR」でこの人を選ぶと、招待の QR と8文字の番号を出せます（本人のスマホだけで初めてのログインと端末の登録ができます）。Google で入ることもできます。'
      : email + ' を追加しました。本人に「ログイン」の画面（login.html）から Google で入るよう伝えてください。', 'ok');
    await reload();
    if (role === 'field' && window.SUAccountsEnroll && window.SUAccountsEnroll.refresh) {
      var added = email;
      Promise.resolve(window.SUAccountsEnroll.refresh()).then(function () {
        // 足した人を QR の欄で選んでおく（候補にある時だけ・選ぶだけで QR は出さない）
        var s = $('en-acct');
        if ($('en-qr') && !$('en-qr').hidden) return;   // 別の人の QR を出している間は選択を変えない（選択と QR が別の人を指さないように）
        if (s && s.querySelector && s.querySelector('option[value="' + added.replace(/[^a-z0-9@._+-]/g, '') + '"]')) {
          s.value = added;
          try { s.dispatchEvent(new Event('change')); } catch (_) { /* 古い端末では選ぶだけ */ }
        }
      });
    }
  });

  // 自分の2段階認証の手段（予備の認証アプリの登録・なくした手段を外す）。ここに来るのは2段階認証を済ませた管理者だけ（my_account が判定）
  function mfaSelf() {
    var sec = $('sec-mfa-self');
    if (!sec || !window.SUMfaSelf) return;
    try {
      window.SUMfaSelf.mount($('mfa-self-box'), SUAuth.client()).reload();
      sec.hidden = false;
    } catch (e) {
      sec.hidden = true;
      if (window.SUErrors) window.SUErrors.note('2段階認証の手段', String(e && e.message || e), 'accounts.js mfaSelf');
    }
  }

  async function start() {
    view('loading');
    try {
      me = await SUAuth.check();
    } catch (e) {
      me = { status: 'error', message: String(e && e.message || e) };
    }
    if (me.status !== SUAuth.STATUS.OK || me.role !== 'admin') {
      if (me.status === SUAuth.STATUS.MFA_VERIFY || me.status === SUAuth.STATUS.MFA_ENROLL) {
        $('gate-why').textContent = '管理者として使うには、ログインの画面で2段階認証（認証アプリの6桁）を済ませてください。';
      } else if (me.status === SUAuth.STATUS.SIGNED_OUT) {
        $('gate-why').textContent = 'ログインしていません。管理者のアカウントでログインしてください。';
      } else if (me.status === SUAuth.STATUS.ERROR) {
        $('gate-why').textContent = me.message || '確かめられませんでした。';
      }
      view('gate');
      return;
    }
    try {
      var list = await load();
      var mine = list.filter(function (a) { return a.email === me.email; })[0];
      tenantId = mine && mine.tenant_id;
      if (!tenantId) throw new Error('自分の行が見つかりません。');
      render(list);
      view('admin');
      if (window.SUAccountsExport) window.SUAccountsExport.show();   // 全データの書き出し（2026-10-26・accounts-export.js）
      if (window.SUAccountsEnroll) window.SUAccountsEnroll.show();   // 端末登録の QR（2026-11-08・accounts-enroll.js）
      if (window.SUAccountsMfa) window.SUAccountsMfa.show();         // 2段階認証を外す（2026-12-05・accounts-mfa.js）
      if (window.SUAccountsHistory) window.SUAccountsHistory.show(); // 取り消し・2段階認証を外した記録（2026-12-06・accounts-history.js）
      mfaSelf();                                                     // 自分の2段階認証の手段・予備の認証アプリ（2026-12-08・su-mfa-self.js）
    } catch (e) {
      $('gate-why').textContent = friendly(e);
      view('gate');
    }
  }
  start();
})();
