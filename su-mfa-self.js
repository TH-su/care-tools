/*
 * su-mfa-self.js — 管理者が自分の2段階認証に「予備の認証アプリ」を足し、1つをなくした時に自分で外して戻すための部品
 *                   （2026-12-08 本人指示・ログインの画面 login.html と 使える人の管理 accounts.html で使う）
 * ════════════════════════════════════════════════════════════════
 * 1. 今の手段の一覧（確かめ済みの登録だけ）を出す。1つだけの時は「予備がありません」と知らせる
 * 2. 「予備の認証アプリを登録する」: QR と手で入れる文字を出し、6桁で確かめる（Supabase の mfa.enroll → challengeAndVerify）
 *    名前は「認証アプリ 年-月-日 時:分」で、ほかの登録と重ならないよう末尾に (2) などを足す（同じ名前は Supabase が断るため）
 * 3. 「なくしたので外す」: 認証アプリが2つ以上ある時だけ出す。外す前に手元にある方の6桁で確かめ直し（今のログインを手元の方へ結び直す）、
 *    それから外す。最後の1つは外させない（外すのは使える人の管理の「2段階認証を外す」の道）。外す・足すの最中はほかのボタンを止める
 * 4. 6桁を入れる画面で、どの認証アプリの6桁かを選ばせる（fillPick・2つ以上ある時だけ選ぶ欄を出す）
 * ★出すのは2段階認証を済ませた（aal2）管理者だけ。外す・足すの最終判定は Supabase（aal2 でないと断る）がする。
 * ★パスキー（端末の指紋・顔）は、Supabase の JS 向けの資料に2段階認証の手段として載っておらず（実験中）、本番の設定も入っていないため入れていない。
 *   パスキーで登録された手段が見つかった時は一覧に「パスキー」と出すだけで、外すボタンは出さず、外せるかの数にも入れない（ログインの6桁は認証アプリだけのため）。
 * ★QR・手で入れる文字・6桁は画面のメモリにだけ持ち、確かめ終えたら・やめたら消す。端末には何も残さない。表示はすべて textContent。
 * ★読み込めなくても、ログインの画面と使える人の管理のほかの欄は今までどおり動く（呼ぶ側が window.SUMfaSelf の有無を見る）。
 */
(function () {
  'use strict';
  var MAX = 10;   // Supabase の登録の上限（1人10件・資料「users can enroll multiple factors, with an upper limit of 10」）

  /* ── 純関数（試験で直接呼ぶ） ── */
  function verifiedOf(data) {
    var all = (data && data.all) || [];
    return all.filter(function (f) { return f && f.status === 'verified' && (f.factor_type === 'totp' || f.factor_type === 'webauthn'); });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function nameFor(now, all) {
    var base = '認証アプリ ' + ymd(now) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    var used = {};
    (all || []).forEach(function (f) { if (f && f.friendly_name) used[f.friendly_name] = true; });
    if (!used[base]) return base;
    for (var i = 2; i < 100; i++) if (!used[base + ' (' + i + ')']) return base + ' (' + i + ')';
    return base + ' (' + Date.now() + ')';
  }
  function kindOf(f) { return f && f.factor_type === 'webauthn' ? 'パスキー' : '認証アプリ'; }
  function labelOf(f) {
    var n = String((f && f.friendly_name) || '').trim();
    if (n && /^care-tools \d{4}-\d{2}-\d{2}$/.test(n)) n = '認証アプリ（' + n.slice(11) + ' に登録）';   // 前からの名前（su-auth.js の enrollTotp）
    if (!n) {
      var d = new Date(f && f.created_at);
      n = kindOf(f) + (isNaN(d) ? '' : '（' + ymd(d) + ' に登録）');
    }
    return n;
  }
  /* 一覧の決まり: 外せるのは認証アプリが2つ以上ある時の認証アプリだけ（ログインの6桁は認証アプリでしか入れないので、パスキーは数えない・外さない）・
     足せるのは上限まで（未確認の登録も Supabase は数える）・認証アプリが1つだけなら予備を勧める */
  function plan(data) {
    var v = verifiedOf(data);
    var totp = v.filter(function (f) { return f.factor_type === 'totp'; });
    var count = ((data && data.all) || []).length;
    return { verified: v, totp: totp, canRemove: totp.length >= 2, needBackup: totp.length === 1, canAdd: v.length >= 1 && count < MAX };
  }
  function removable(p, f) { return !!(p && p.canRemove && f && f.factor_type === 'totp' && p.totp.some(function (x) { return x.id === f.id; })); }

  function friendly(err) {
    var m = String((err && err.message) || err || '');
    var c = err && err.code;
    if (c === 'insufficient_aal' || /AAL2 required|aal2/i.test(m)) return '2段階認証を済ませたログインの時だけできます。ログインの画面で6桁を入れてから、もう一度試してください。';
    if (c === 'mfa_verification_failed' || /invalid totp|invalid code|verification failed/i.test(m)) return '6桁が合いません。認証アプリに今出ている6桁を入れてください（30秒ごとに変わります）。';
    if (c === 'too_many_enrolled_mfa_factors' || /too many/i.test(m)) return '登録できる数（10件）に達しています。使っていない手段を外してから登録してください。';
    if (/failed to fetch|network|load failed/i.test(m)) return '通信できませんでした。電波・Wi-Fi を確かめてから、もう一度試してください。';
    return 'うまくいきませんでした。少し待ってからもう一度試してください。';
  }
  function logErr(where, e) {
    try { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('2段階認証の手段', String((e && e.message) || e || ''), 'su-mfa-self.js ' + where); } catch (x) { /* 記録の部品の失敗は画面に出さない */ }
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function btn(text, cls, id) {
    var b = el('button', 'btn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    if (id) b.id = id;
    return b;
  }

  /* ── 6桁を入れる画面の「どの認証アプリの6桁か」 ── */
  var pickGen = 0;
  async function fillPick(wrap, select, client, preferId) {
    var my = ++pickGen;   // 重なって呼ばれた時は、いちばん新しい呼び出しの答えだけを使う（候補が二重にならない）
    wrap.hidden = true;
    select.replaceChildren();
    var f;
    try { f = await client.auth.mfa.listFactors(); } catch (e) { logErr('選ぶ欄の一覧', e); return null; }
    if (my !== pickGen) return null;
    if (!f || f.error || !f.data) return null;
    var v = (f.data.totp || []).filter(function (x) { return x.status === 'verified'; });
    if (v.length < 2) return v.length ? v[0].id : null;
    v.forEach(function (x) {
      var o = el('option', '', labelOf(x));
      o.value = x.id;
      select.appendChild(o);
    });
    select.value = preferId && v.some(function (x) { return x.id === preferId; }) ? preferId : v[0].id;
    wrap.hidden = false;
    return select.value;
  }

  /* ── 自分の手段の一覧と、予備の登録・なくした手段を外す ── */
  function mount(box, client, opt) {
    opt = opt || {};
    var gen = 0;
    var pending = null;   // 登録の途中の登録 id（やめた時に片付ける）
    box.replaceChildren();
    box.appendChild(el('h3', '', '2段階認証の手段（予備の認証アプリ）'));
    box.appendChild(el('p', 'muted', '認証アプリを2つ（たとえば、ご自分のスマートフォンと、予備のスマートフォンや事務所のタブレット）に登録しておくと、1つをなくしても、もう1つの6桁でログインして、なくした方をここで外せます（ほかの管理者の承認は要りません）。'));
    var warn = el('p', 'msg warn');
    warn.hidden = true;
    warn.textContent = '予備がありません。この1つをなくすと、ほかの管理者2人に外してもらうまで管理者として使えません。予備の認証アプリを登録しておいてください。';
    box.appendChild(warn);
    var list = el('ul', 'acct');
    box.appendChild(list);
    var msg = el('div', 'msg');
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');
    box.appendChild(msg);
    var acts = el('div', 'acts');
    var bAdd = btn('予備の認証アプリを登録する', '', 'b-mfa-add');
    acts.appendChild(bAdd);
    box.appendChild(acts);

    var form = el('div', 'mfa-add');
    form.hidden = true;
    var steps = el('ol', 'steps');
    steps.appendChild(el('li', '', '予備のスマートフォン（または別の認証アプリ）で、下の QR コードを読み取る'));
    steps.appendChild(el('li', '', 'そのアプリに出た6桁を下の欄に入れて「確認」'));
    form.appendChild(steps);
    var qrBox = el('div', 'qr');
    var img = el('img');
    img.setAttribute('alt', '予備の認証アプリで読み取る QR コード');
    qrBox.appendChild(img);
    form.appendChild(qrBox);
    var det = el('details', 'secret');
    det.appendChild(el('summary', '', '読み取れない時（手で入れる文字）'));
    var code = el('code');
    det.appendChild(code);
    form.appendChild(det);
    form.appendChild(el('p', 'msg warn', 'この QR コードと文字は、撮影・送信・印刷をしないでください（持っている人が管理者になりすませます）。確認が済むと、このアカウントで6桁を入れずに開いているほかの端末のログインは切れます（その端末ではログインし直してください）。'));
    var lab = el('label', 'muted', '予備の認証アプリの6桁');
    lab.setAttribute('for', 'code-mfa-add');
    form.appendChild(lab);
    var inp = el('input', 'code');
    inp.id = 'code-mfa-add';
    inp.setAttribute('inputmode', 'numeric');
    inp.setAttribute('autocomplete', 'one-time-code');
    inp.setAttribute('maxlength', '6');
    inp.setAttribute('pattern', '[0-9]*');
    form.appendChild(inp);
    var fa = el('div', 'acts');
    var bOk = btn('確認', 'pri', 'b-mfa-add-verify');
    var bStop = btn('やめる', '', 'b-mfa-add-stop');
    fa.appendChild(bOk);
    fa.appendChild(bStop);
    form.appendChild(fa);
    box.appendChild(form);

    function note(text, kind) { msg.className = 'msg ' + (text ? (kind || 'ng') : ''); msg.textContent = text || ''; }
    function clearForm() {
      img.removeAttribute('src');
      code.textContent = '';
      inp.value = '';
      form.hidden = true;
      bAdd.hidden = false;
    }

    // 外す前に、手元にある認証アプリの6桁で確かめ直す欄（手元にあることの確かめと、今のログインを手元の方へ結び直すのを一度に行う。
    // なくした方で入ったログインのまま外すと、Supabase はそのログインを2段階認証なしに落とすため）
    var rm = el('div', 'mfa-rm');
    rm.hidden = true;
    var rmHead = el('p', '');
    rmHead.setAttribute('tabindex', '-1');
    rm.appendChild(rmHead);
    var rmKeepWrap = el('div', '');
    var rmKeepLab = el('label', 'muted', '手元にある認証アプリ');
    rmKeepLab.setAttribute('for', 'mfa-rm-keep');
    rmKeepWrap.appendChild(rmKeepLab);
    var rmKeep = el('select', 'sel');
    rmKeep.id = 'mfa-rm-keep';
    rmKeepWrap.appendChild(rmKeep);
    rm.appendChild(rmKeepWrap);
    var rmLab = el('label', 'muted', '手元にある認証アプリの6桁');
    rmLab.setAttribute('for', 'code-mfa-rm');
    rm.appendChild(rmLab);
    var rmCode = el('input', 'code');
    rmCode.id = 'code-mfa-rm';
    rmCode.setAttribute('inputmode', 'numeric');
    rmCode.setAttribute('autocomplete', 'one-time-code');
    rmCode.setAttribute('maxlength', '6');
    rmCode.setAttribute('pattern', '[0-9]*');
    rm.appendChild(rmCode);
    var rma = el('div', 'acts');
    var bRmOk = btn('6桁を確かめて外す', 'ng', 'b-mfa-rm-ok');
    var bRmStop = btn('やめる', '', 'b-mfa-rm-stop');
    rma.appendChild(bRmOk);
    rma.appendChild(bRmStop);
    rm.appendChild(rma);
    box.insertBefore ? box.insertBefore(rm, acts) : box.appendChild(rm);
    var target = null;    // 外そうとしている登録
    var busy = false;     // 外す・足すの最中は、ほかのボタンを押させない（続けて押して0件になるのを防ぐ）
    var last = null;      // いちばん新しい一覧の判定

    function setBusy(on) {
      busy = on;
      all().forEach(function (b) { b.disabled = on; });
    }
    var rowBtns = [];     // 一覧の「なくしたので外す」（一覧を作り直すたびに入れ替える）
    function all() { return [bAdd, bOk, bStop, bRmOk, bRmStop].concat(rowBtns); }
    function closeRm() { target = null; rmCode.value = ''; rmKeep.replaceChildren(); rm.hidden = true; }
    function focusMsg() { msg.setAttribute('tabindex', '-1'); if (msg.focus) msg.focus(); }

    async function load() {
      var my = ++gen;
      var f;
      try { f = await client.auth.mfa.listFactors(); } catch (e) { f = { error: e }; logErr('一覧', e); }
      if (my !== gen) return null;
      if (!f || f.error || !f.data) { last = null; list.replaceChildren(); rowBtns = []; warn.hidden = true; bAdd.hidden = true; closeRm(); note('2段階認証の手段を読めませんでした。少し待ってから開き直してください。'); return null; }
      var p = plan(f.data);
      last = p;
      list.replaceChildren();
      rowBtns = [];
      p.verified.forEach(function (x) {
        var li = el('li');
        var main = el('div');
        main.appendChild(el('strong', '', labelOf(x)));
        main.appendChild(el('div', 'muted', kindOf(x)));
        li.appendChild(main);
        var ops = el('div', 'ops');
        if (removable(p, x)) {
          var b = btn('なくしたので外す', 'ng');
          b.setAttribute('aria-label', '「' + labelOf(x) + '」をなくしたので外す');
          b.disabled = busy;
          b.addEventListener('click', function () { openRm(x); });
          rowBtns.push(b);
          ops.appendChild(b);
        }
        li.appendChild(ops);
        list.appendChild(li);
      });
      warn.hidden = !p.needBackup;
      bAdd.hidden = !p.canAdd || !form.hidden || !rm.hidden;
      if (target && !removable(p, target)) closeRm();
      if (!p.verified.length) note('2段階認証がまだ登録されていません。ログインの画面で登録してください。', 'warn');
      return p;
    }

    function openRm(f) {
      if (busy || !last || !removable(last, f)) return;
      var keep = last.totp.filter(function (x) { return x.id !== f.id; });
      if (!keep.length) return;
      target = f;
      note('');
      rmHead.textContent = '「' + labelOf(f) + '」を外します。外す前に、手元にある（なくしていない）認証アプリの6桁を入れてください。';
      rmKeep.replaceChildren();
      keep.forEach(function (x) { var o = el('option', '', labelOf(x)); o.value = x.id; rmKeep.appendChild(o); });
      rmKeep.value = keep[0].id;
      rmKeepWrap.hidden = keep.length < 2;
      rmLab.textContent = keep.length < 2 ? '「' + labelOf(keep[0]) + '」の6桁' : '手元にある認証アプリの6桁';
      rmCode.value = '';
      rm.hidden = false;
      bAdd.hidden = true;
      if (rmHead.focus) rmHead.focus();
    }

    bRmStop.addEventListener('click', function () {
      if (busy) return;
      closeRm();
      note('');
      load().then(function () { if (bAdd.focus && !bAdd.hidden) bAdd.focus(); });
    });

    bRmOk.addEventListener('click', async function () {
      if (busy || !target) return;
      var c = String(rmCode.value || '').replace(/\D/g, '');
      if (c.length !== 6) { note('手元にある認証アプリの6桁を入れてください。'); rmCode.focus(); return; }
      var f = target, keepId = rmKeep.value, name = labelOf(f);
      setBusy(true);
      note('');
      var done = false;
      try {
        // 欄を開いてから送るまでの間に、ほかの画面で外されていないかを読み直し、まだ外せる時だけ進む
        var again = await client.auth.mfa.listFactors();
        if (again && again.error) throw again.error;
        var p = plan(again && again.data);
        if (!removable(p, f) || keepId === f.id || !p.totp.some(function (x) { return x.id === keepId; })) {
          note('最後の1つは外せません（または、もう外されています）。一覧を読み直しました。');
        } else {
          // 手元の方の6桁で確かめ直す（今のログインが手元の方に結び直され、なくした方を外しても2段階認証のまま残る）
          var v = await client.auth.mfa.challengeAndVerify({ factorId: keepId, code: c });
          if (v && v.error) throw v.error;
          var r = await client.auth.mfa.unenroll({ factorId: f.id });
          if (r && r.error) throw r.error;
          try { await client.auth.refreshSession(); } catch (e) { logErr('外した後の読み直し', e); }
          done = true;
          note('「' + name + '」を外しました。これからは、残りの認証アプリの6桁でログインします。', 'ok');
          if (opt.onChange) opt.onChange();
        }
      } catch (e) { note(friendly(e)); }
      setBusy(false);
      if (done) closeRm(); else rmCode.value = '';
      await load();
      if (done) focusMsg(); else if (!rm.hidden && rmCode.focus) rmCode.focus(); else focusMsg();
    });
    rmCode.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') bRmOk.click(); });

    bAdd.addEventListener('click', async function () {
      if (busy) return;
      note('');
      setBusy(true);
      try {
        var f = await client.auth.mfa.listFactors();
        if (f.error) throw f.error;
        // 途中でやめた「未確認の登録」は先に片付ける（残っていると数に入り、名前も重なる）
        var stale = (f.data.all || []).filter(function (x) { return x.factor_type === 'totp' && x.status !== 'verified'; });
        for (var i = 0; i < stale.length; i++) await client.auth.mfa.unenroll({ factorId: stale[i].id });
        var keep = (f.data.all || []).filter(function (x) { return stale.indexOf(x) < 0; });
        var r = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: nameFor(new Date(), keep) });
        if (r.error) throw r.error;
        pending = r.data.id;
        img.src = r.data.totp.qr_code;
        code.textContent = r.data.totp.secret;
        form.hidden = false;
        bAdd.hidden = true;
      } catch (e) { note(friendly(e)); }
      setBusy(false);
      if (!form.hidden) inp.focus();
    });

    bOk.addEventListener('click', async function () {
      var c = String(inp.value || '').replace(/\D/g, '');
      if (c.length !== 6) { note('6桁の数字を入れてください。'); inp.focus(); return; }
      if (!pending || busy) return;
      setBusy(true);
      note('');
      var ok = false;
      try {
        var r = await client.auth.mfa.challengeAndVerify({ factorId: pending, code: c });
        if (r && r.error) throw r.error;
        pending = null;
        clearForm();
        ok = true;
        note('予備の認証アプリを登録しました。これからは、どちらの6桁でもログインできます。', 'ok');
        if (opt.onChange) opt.onChange();
      } catch (e) { note(friendly(e)); if (inp.select) inp.select(); }
      setBusy(false);
      if (ok) { await load(); focusMsg(); }
    });
    inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') bOk.click(); });

    bStop.addEventListener('click', async function () {
      if (busy) return;
      var id = pending;
      pending = null;
      clearForm();
      note('');
      if (id) { try { await client.auth.mfa.unenroll({ factorId: id }); } catch (e) { logErr('やめた登録の片付け', e); } }
      await load();
      if (bAdd.focus && !bAdd.hidden) bAdd.focus();
    });

    return { reload: load, stop: function () { gen++; pending = null; clearForm(); closeRm(); } };
  }

  window.SUMfaSelf = { mount: mount, fillPick: fillPick, plan: plan, removable: removable, nameFor: nameFor, labelOf: labelOf, verifiedOf: verifiedOf };
})();
