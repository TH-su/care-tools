/*
 * accounts-mfa.js — 使える人の管理（accounts.html）の「2段階認証を外す（認証アプリをなくした人）」（2026-12-05 本人指示・care-backend 統合 0160）
 * ════════════════════════════════════════════════════════════════
 * 1. 管理者が、認証アプリをなくした管理者・事務所の人を選んで「外す依頼を出す」（mfa_reset_request・依頼は24時間で切れる）
 * 2. 依頼した人とも外される人とも別の管理者が、この画面の一覧で「承認して外す」（mfa_reset_approve）。その時だけ外れ、外された人の今のログインも切れる
 * 3. 待っている依頼は、どの管理者も「取り下げる」（mfa_reset_cancel）
 * ★3人が別人か・同じ施設か・期限・待ちは1人1件は、すべてデータベースが決める（代表者の決定 2026-12-05「承認は別人の管理者2人」）。
 *   この画面は、データベースが返す canApprove・canCancel・approvers で押せるボタンを決めるだけ。
 * ★承認の窓の答えを待つ間に、ほかの管理者が承認・取り下げをしているかもしれない。答えの後に読み直し、まだ承認できる時だけ送る。
 * ★データベースの関数がまだ無い時は「まだ使えません」と出すだけ（ほかの欄は今までどおり動く）。表示はすべて textContent。端末には何も残さない。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ROLE = { admin: '管理者', office: '事務所' };
  var STATE = { pending: '承認を待っています', approved: '外しました', canceled: '取り下げました', expired: '期限切れ' };
  var REFUSE = {
    self: '自分の2段階認証は外せません。別の管理者に依頼してもらってください。',
    badaccount: 'この人は選べません（同じ施設の、止めていない管理者・事務所の人だけ選べます）。',
    nofactor: 'この人は2段階認証を登録していません（外すものがありません）。',
    noapprover: '承認できる管理者がいません。依頼した人・外される人とは別の管理者が必要です。',
    pending: 'この人には、承認を待っている依頼がもうあります。下の一覧で承認するか取り下げてください。',
    samerequester: '自分で出した依頼は承認できません。別の管理者に承認してもらってください。',
    notpending: 'この依頼は、もう承認か取り下げが済んでいます。',
    expired: 'この依頼は期限（24時間）が過ぎました。もう一度依頼を出してください。',
    notfound: 'この依頼は見つかりません。読み直してください。',
    newapprover: '承認できるのは、依頼の7日より前から管理者で、依頼より前に2段階認証を登録していた管理者だけです。ほかの管理者に承認してもらってください。',
    badrequester: '依頼した管理者が止められたか、管理者でなくなりました。この依頼は承認できません。取り下げて、もう一度依頼を出してください。',
    nouser: 'この人のログインの記録が見つからないため外せません。代表者に Supabase の管理画面で確かめてもらってください。'
  };
  /* 外した後の登録し直し方（管理者は登録の画面が自動で出る・事務所の人は自分で「2段階認証を登録する」を押す） */
  function again(role) { return role === 'admin' ? '管理者は、次に Google でログインした時に出る登録の画面で登録し直します。' : '事務所の人は、ログインした後の画面で「2段階認証を登録する」を押して登録し直します。'; }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function note(text, kind) {
    var m = $('mf-msg');
    m.className = 'msg ' + (text ? kind || 'ng' : '');
    m.textContent = text || '';
  }
  function missing(err) {
    var c = err && err.code, m = String(err && err.message || '');
    return c === 'PGRST202' || c === '42883' || /could not find the function|does not exist/i.test(m);
  }
  function friendly(err) {
    var code = err && err.code;
    var m = String(err && err.message || err || '');
    if (code === '42501' || /permission denied|not allowed/i.test(m)) return 'この操作をする権限がありません。管理者として2段階認証まで済んでいるか確かめてください。';
    if (/failed to fetch|network|load failed/i.test(m)) return '通信できませんでした。電波・Wi-Fi を確かめてから、もう一度試してください。';
    return 'うまくいきませんでした。少し待ってからもう一度試してください。';
  }
  function fmt(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d)) return '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function who(label, email) { return (label || '（名前なし）') + '（' + email + '）'; }
  async function rpc(name, args) {
    var r = await SUAuth.client().rpc(name, args || {});
    if (r.error) throw r.error;
    return r.data;
  }

  function renderTargets(st) {
    var sel = $('mf-target');
    var keep = sel.value;
    var head = el('option', null, '選んでください');
    head.value = '';
    var opts = [head];
    (st.targets || []).forEach(function (a) {
      var why = !a.hasFactor ? ' … 2段階認証なし' : (a.approvers > 0 ? '' : ' … 承認できる管理者がいない');
      var o = el('option', null, who(a.label, a.email) + '・' + (ROLE[a.role] || a.role) + why);
      o.value = a.email;
      if (why) o.disabled = true;
      opts.push(o);
    });
    sel.replaceChildren.apply(sel, opts);
    if (keep) sel.value = keep;
    var few = $('mf-few');
    var admins = typeof st.admins === 'number' ? st.admins : 0;
    // 承認できるのは、7日より前から管理者で、2段階認証を登録している人（古いデータベースは seasoned を返さないので admins で数える）
    var ready = typeof st.seasoned === 'number' ? st.seasoned : admins;
    // 依頼・承認・外される人が別人＝管理者を外すには管理者3人・事務所の人を外すには管理者2人が要る
    if (ready < 3) {
      few.hidden = false;
      few.textContent = '今いる管理者は' + admins + '人で、そのうち承認できる管理者（7日より前から管理者で、2段階認証を登録している人）は' + ready + '人です。依頼した人・外される人とは別の管理者が承認するため、管理者の2段階認証を外すには承認できる管理者が3人、事務所の人の2段階認証を外すには2人いる必要があります。足りない間は、代表者が Supabase の管理画面で外します。';
    } else {
      few.hidden = true;
      few.textContent = '';
    }
  }

  function renderRequests(st) {
    var ul = $('mf-list');
    var rows = st.requests || [];
    if (!rows.length) { ul.replaceChildren(el('li', 'muted', 'ありません。')); return; }
    ul.replaceChildren.apply(ul, rows.map(function (r) {
      var li = el('li');
      var left = el('div');
      left.appendChild(el('div', 'nm', (r.targetLabel || '（名前なし）') + '（' + (ROLE[r.targetRole] || r.targetRole) + '）'));
      left.appendChild(el('div', 'em', r.targetEmail));
      var tags = el('div', 'tags');
      var stCls = r.state === 'pending' ? 'st-open' : r.state === 'approved' ? 'st-active' : 'st-canceled';
      tags.appendChild(el('span', 'tag ' + stCls, STATE[r.state] || r.state));
      tags.appendChild(el('span', 'tag', '依頼 ' + fmt(r.requestedAt) + ' ' + (r.requestedByLabel || r.requestedBy)));
      if (r.state === 'pending') tags.appendChild(el('span', 'tag', fmt(r.expiresAt) + ' まで'));
      if (r.state === 'approved') tags.appendChild(el('span', 'tag', '承認 ' + fmt(r.approvedAt) + ' ' + (r.approvedByLabel || r.approvedBy || '')));
      left.appendChild(tags);
      if (r.state === 'pending' && !r.canApprove) {
        left.appendChild(el('div', 'em', '依頼した人・外される人は承認できません。別の管理者がこの画面を開いて承認します。'));
      }
      li.appendChild(left);
      var ops = el('div', 'ops');
      if (r.canApprove) {
        var a = el('button', 'btn sm ng', '承認して外す');
        a.type = 'button';
        a.setAttribute('aria-label', (r.targetLabel || r.targetEmail) + ' の2段階認証を承認して外す');
        a.addEventListener('click', function () { approve(r, a); });
        ops.appendChild(a);
      }
      if (r.canCancel) {
        var c = el('button', 'btn sm', '取り下げる');
        c.type = 'button';
        c.setAttribute('aria-label', (r.targetLabel || r.targetEmail) + ' の依頼を取り下げる');
        c.addEventListener('click', function () { cancel(r, c); });
        ops.appendChild(c);
      }
      li.appendChild(ops);
      return li;
    }));
  }

  async function reload() {
    var st = await rpc('mfa_reset_state');
    if (!st || st.ok !== true) throw new Error('bad state');
    renderTargets(st);
    renderRequests(st);
    return st;
  }
  function find(st, id) {
    var rows = (st && st.requests) || [];
    for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
    return null;
  }

  async function request() {
    var email = $('mf-target').value;
    if (!email) { note('2段階認証を外す人を選んでください。'); $('mf-target').focus(); return; }
    var opt = $('mf-target').selectedOptions[0];
    var name = opt ? opt.textContent : email;
    if (!(await window.SUDialog.confirm(name + ' の2段階認証を外す依頼を出しますか？\n\n本人から頼まれたことを確かめてから出してください。別の管理者が承認するまでは外れません（24時間で切れます）。'))) return;
    var btn = $('b-mf-request');
    btn.disabled = true;
    note('');
    try {
      var res = await rpc('mfa_reset_request', { p_email: email });
      if (!res || res.ok !== true) { note(REFUSE[res && res.error] || '依頼を出せませんでした。'); }
      else {
        $('mf-target').value = '';
        note('依頼を出しました。別の管理者に、この画面を開いて「承認して外す」を押してもらってください（' + fmt(res.expiresAt) + ' まで）。', 'ok');
      }
      await reload();
    } catch (e) {
      note(friendly(e));
    }
    btn.disabled = false;
  }

  async function approve(r, btn) {
    var name = who(r.targetLabel, r.targetEmail);
    if (!(await window.SUDialog.confirm(name + ' の2段階認証を外しますか？\n\n外すと、その人のログインも切れます（今開いている画面は、長くても1時間ほどで使えなくなります）。' + again(r.targetRole) + '\n本人から頼まれたことを確かめてから承認してください。'))) return;
    /* 窓の答えを待つ間に、ほかの管理者が承認・取り下げをしたかもしれない。今の状態で確かめ直し、まだ承認できる時だけ送る */
    var now;
    try { now = find(await reload(), r.id); } catch (e) { note(friendly(e)); return; }
    if (!now || !now.canApprove) { note(REFUSE.notpending); return; }
    btn.disabled = true;
    try {
      var res = await rpc('mfa_reset_approve', { p_id: r.id });
      if (!res || res.ok !== true) note(REFUSE[res && res.error] || '外せませんでした。');
      else if (res.factorsRemoved === 0) note(name + ' の2段階認証は、もう外れていました（外したものはありません）。依頼は承認済みにしました。', 'ok');
      else note(name + ' の2段階認証を外しました。' + again(r.targetRole), 'ok');
      await reload();
    } catch (e) {
      btn.disabled = false;
      note(friendly(e));
    }
  }

  async function cancel(r, btn) {
    if (!(await window.SUDialog.confirm(who(r.targetLabel, r.targetEmail) + ' の2段階認証を外す依頼を取り下げますか？'))) return;
    btn.disabled = true;
    try {
      var res = await rpc('mfa_reset_cancel', { p_id: r.id });
      if (!res || res.ok !== true) note(REFUSE[res && res.error] || '取り下げられませんでした。');
      else note('依頼を取り下げました。', 'ok');
      await reload();
    } catch (e) {
      btn.disabled = false;
      note(friendly(e));
    }
  }

  async function show() {
    var sec = $('sec-mfa');
    if (!sec) return;
    sec.hidden = false;
    try {
      await reload();
      $('mf-form').hidden = false;
    } catch (e) {
      $('mf-form').hidden = true;
      note(missing(e) ? 'まだ使えません（データベースの準備が済んでいません）。' : friendly(e), 'warn');
    }
  }

  $('b-mf-request').addEventListener('click', request);
  $('b-mf-reload').addEventListener('click', function () {
    note('');
    reload().catch(function (e) { note(missing(e) ? 'まだ使えません（データベースの準備が済んでいません）。' : friendly(e), 'warn'); });
  });
  window.SUAccountsMfa = { show: show };
})();
