/* rm-cert.js — 入居者マスタの「認定の申請」の窓（本人指示 2026-12-30・文と位置は仮置き）
 *
 * 何をする: 認定の有効期限の60日前になった方（更新）と、区分変更を申請した方について、
 *   申請した日・申請した人（ケアマネ・ご家族・施設）・認定調査の日・主治医意見書を頼んだ日・結果が届いた日・新しい介護度と期間 を順に記録する。
 *   結果を保存した後は［認定期間の履歴へ入れる］で、その方の編集画面の「介護度の変更履歴」に1行を入れて見せる（保存は人が押す・自動では書き換えない）。
 * だれに: 事務所PCで、事務所か管理者がログインしている時だけ。現場のアカウントと現場の端末にはボタンも中身も出さず、口も呼ばない（入口と条件は rm-lazy.js の RmCert）。
 * 保存先: 共通 DB（統合 0278）の res_cert_app_list・res_cert_app_put だけ。送るのは入居者の番号・種類・日付・決まった語だけ（氏名は送らない）。
 *   「申請がまだ」「30日たっても結果が無い」の決まりは共通 DB の1か所だけ（ここでは数え直さない）。
 * 端末に残さない: 氏名・日付はメモリだけ（localStorage・sessionStorage・URL・console に出さない）。外部の AI へ送らない。印刷しない。
 * 断られた時に「保存しました」と出さない。確かめられない時はそう書く。
 * 決まりは res-cert-calc.js（先に読む）。画面の部品の名前（getDeviceRole・devGen・msAuthLoad_・roster・navEnter・navLeave・toast・
 *   openResident・curResident・openEdit・editing・collectCareHist・renderCareHistRows・rmWho_）を使う。
 * 試験は check/unit/rm_cert_test.js・check/res_cert_e2e.mjs。 */
(function () {
  'use strict';
  if (window.RmLazy && window.RmLazy.has && window.RmLazy.has('cert')) return;   // 2回目に動いた時は何もしない
  var C = window.ResCertCalc, D = window.ResInsCalc;
  if (!C || !D) return;
  var st = null, gen = 0, opener = null;
  var TAG = ['申請がまだ', '30日結果なし', '結果待ち', '履歴へまだ', '済み'];

  function el(id) { return document.getElementById(id); }
  function h(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function dgNow() { return typeof devGen !== 'undefined' ? devGen : 0; }
  function say(m) { if (typeof toast === 'function') toast(m); }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('認定の申請: ' + where, e && (e.code || e.name) || 'error'); } catch (x) { /* 記録できなくても止めない */ }
  }
  /* 1回の通信に時計を付ける（返らない時に「保存しています…」のまま止まらないように・rm-paper.js と同じ） */
  var CALL_MS = 20000;
  function rpc(name, args) {
    var tm = null;
    var timer = new Promise(function (ok, ng) { tm = setTimeout(function () { var e = new Error('時間切れ'); e.name = 'AbortError'; ng(e); }, CALL_MS); });
    var p = msAuthLoad_().then(function () { return window.SUAuth.client().rpc(name, args || {}); });
    return Promise.race([p, timer]).then(function (r) { clearTimeout(tm); if (r && r.error) throw r.error; return r ? r.data : null; }, function (e) { clearTimeout(tm); throw e; });
  }
  function denied(e) { var c = e && e.code; return c === '42501' || c === 'PGRST301' || (e && (e.status === 401 || e.status === 403)); }
  function who(rid) {
    var list = typeof roster !== 'undefined' && Array.isArray(roster) ? roster : [];
    for (var i = 0; i < list.length; i++) { var r = list[i]; if (r && r.id != null && String(r.id) === rid) return { name: String(r.name || ''), room: String(r.room == null ? '' : r.room) }; }
    return { name: '', room: '' };
  }
  function nameOf(rid) { return who(rid).name || '（名簿に無い方・No.' + rid + '）'; }
  function confirmAsk(msg) {
    try { if (window.SUDialog && typeof window.SUDialog.confirm === 'function') return Promise.resolve(window.SUDialog.confirm(msg)); } catch (e) { note('確かめの窓', e); }
    return Promise.resolve(window.confirm(msg));
  }

  /* ── 窓 ── */
  function isOpen() { var m = el('mCert'); return !!(m && m.classList.contains('on')); }
  function purge() { gen++; st = null; }
  function open() {
    if (!live() || isOpen()) return;
    var m = el('mCert'); if (!m) return;
    opener = document.activeElement;
    /* V: 読んだ一覧・list: 並べた行・tab: now 進行中／done 済んだ申請・key: 開いている行・f: 入力・base: 開いた時の行（無ければ新しい記録）・busy: 保存中・fmsg: 入力の下の知らせ */
    st = { loading: true, msg: '', V: null, list: [], tab: 'now', key: '', f: null, base: null, busy: false, fmsg: null, pick: '', noName: false };
    m.classList.add('on');
    try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ }
    try { el('mCertH').focus(); } catch (e) { /* そのまま */ }
    load(false);
  }
  function shut(fromPop) {
    var m = el('mCert'); if (!m) return true;
    gen++; st = null; m.classList.remove('on');
    var b = el('caBody'); if (b) b.innerHTML = '';
    try { if (!fromPop && el('sc-list') && el('sc-list').classList.contains('on') && typeof navLeave === 'function') navLeave(); } catch (e) { /* そのまま */ }
    try { var fb = (opener && opener.focus && document.contains(opener)) ? opener : el('certOpen'); if (fb && fb.focus) fb.focus(); } catch (e) { /* そのまま */ }
    try { if (window.RmCert && typeof window.RmCert.refresh === 'function') window.RmCert.refresh(); } catch (e) { note('件数', e); }
    return true;
  }
  function reEnter() { try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ } }
  function dirty(S) { return !!(S && S.f && (S.half || !C.same(S.f, C.formOf(S.base)))); }
  var CLOSE_ASK = '保存していない入力があります。閉じると消えます。閉じますか？';
  function close(fromPop) {
    if (!isOpen()) return true;
    var S = st;
    if (S && S.busy) { say('保存しています。終わるまでお待ちください。'); if (fromPop) reEnter(); return false; }
    if (!dirty(S)) return shut(fromPop);
    if (fromPop) { if (window.confirm(CLOSE_ASK)) return shut(true); reEnter(); return false; }   // 「戻る」はブラウザの窓で聞く（rm-paper.js と同じ）
    confirmAsk(CLOSE_ASK).then(function (ok) { if (ok && st === S && !S.busy) shut(false); });
    return false;
  }

  /* ── 読む ── keep: 保存の後の読み直し（開いている行と知らせを残す） */
  function load(keep) {
    var S = st; if (!S) return Promise.resolve(false);
    var my = ++gen, dg = dgNow();
    if (!keep) { S.loading = true; S.msg = ''; S.key = ''; S.f = null; S.base = null; S.fmsg = null; S.half = false; paint(); }
    return rpc('res_cert_app_list').then(function (d) {
      if (st !== S || my !== gen || dg !== dgNow() || !live()) return false;
      var V = C.norm(d);
      if (!V) throw new Error('形');
      S.V = V; S.list = C.items(V); S.loading = false;
      if (keep && S.key) {
        var it = itemOf(S, S.key);
        if (it) { S.base = it.row; S.f = C.formOf(it.row); S.half = false; S.tab = it.rank === 4 ? 'done' : 'now'; }
        else if (S.key.indexOf('new:change:') !== 0) { S.key = ''; S.f = null; S.base = null; }
      }
      paint();
      return true;
    }).catch(function (e) {
      if (st !== S || my !== gen) return false;
      note('読み込み', e);
      S.loading = false;
      if (keep) S.fmsg = { err: true, t: ((S.fmsg && S.fmsg.t) || '') + '一覧を新しくできませんでした。「読み直す」を押してください。' };
      else S.msg = denied(e) ? '事務所か管理者のログインを確かめられませんでした。ログインし直してから、もう一度開いてください。' : '読み込めませんでした。通信を確かめて「読み直す」を押してください。';
      paint();
      return false;
    });
  }
  function reload() {
    var S = st; if (!S || S.busy || S.loading) return;
    if (!dirty(S)) return load(false);
    confirmAsk('保存していない入力があります。読み直すと消えます。読み直しますか？').then(function (ok) { if (ok && st === S && !S.busy) load(false); });
  }
  function itemOf(S, key) { for (var i = 0; i < S.list.length; i++) if (S.list[i].key === key) return S.list[i]; return null; }
  /* 開いている行の方と種類（一覧に無い「区分変更を新しく記録」も含む） */
  function target(S) {
    if (!S.key) return null;
    var it = itemOf(S, S.key);
    if (it) return { rid: it.rid, kind: it.kind };
    var m = /^new:(renew|change):(.+)$/.exec(S.key);
    return m ? { rid: m[2], kind: m[1] } : null;
  }

  /* ── 開く・閉じる（1つだけ） ── */
  function pick(S, key) {
    function go() {
      if (S.key === key) { S.key = ''; S.f = null; S.base = null; }
      else { var it = itemOf(S, key); S.key = key; S.base = it ? it.row : null; S.f = C.formOf(S.base); if (!S.base) S.f.by = ''; }
      S.fmsg = null; S.half = false; paint(S.key ? 'caF_applied' : null);
    }
    if (S.busy) return;
    if (!dirty(S)) return go();
    confirmAsk('保存していない入力があります。ほかの記録を開くと消えます。開きますか？').then(function (ok) { if (ok && st === S && !S.busy) go(); });
  }

  /* ── 保存・取り消し ── */
  var ERR = {
    conflict: 'ほかの方が先に直していました。今の内容を出したので、確かめて入れ直してください。',
    dup: 'この方には、同じ申請の記録がもうあります。一覧を新しくしたので、その記録を開いてください。',
    nobase: '入居者マスタに認定期間の終わりが入っていないため、更新の申請を記録できません。先に入居者マスタの認定期間を入れてください。',
    notfound: 'この記録は、もうありません。一覧を新しくしました。',
    badrow: '入力を確かめてください。保存していません。',
    baddate: '日付を確かめてください。保存していません。'
  };
  function sendFail(e) {
    note('保存', e);
    return denied(e) ? '事務所か管理者のログインを確かめられず、保存していません。' : '保存できたか確かめられませんでした。通信を確かめて、もう一度押してください。';
  }
  function put(S, row, okText) {
    var dg = dgNow();
    S.busy = true; S.fmsg = { t: '保存しています…' }; paint();
    return rpc('res_cert_app_put', { p_row: row }).then(function (d) {
      if (st !== S || dg !== dgNow()) return;
      /* 読み直しが終わるまで入力を止めたままにする（読み直しの答えで、続けて打った入力を黙って消さないため・反証レビュー 2026-12-30） */
      function after() { return load(true).then(function () { if (st === S) { S.busy = false; if (!S.f && S.fmsg && S.fmsg.t) say(S.fmsg.t); paint(S.f ? 'caSave' : null); } }); }
      if (d && d.ok === true) {
        var r = d.deleted ? null : C.normRow(d.row);
        if (!d.deleted && !r) throw new Error('形');
        S.fmsg = { t: d.deleted ? 'この申請の記録を取り消しました。' : d.written === false ? 'この内容は、もう保存されています。' : okText };
        if (r) { S.key = 'id:' + r.id; S.base = r; S.f = C.formOf(r); } else { S.key = ''; S.base = null; S.f = null; }
        S.half = false;
        paint();
        return after();
      }
      var code = d && typeof d.error === 'string' ? d.error : '';
      note('保存', { code: code || '形' });
      S.fmsg = { err: true, t: ERR[code] || '保存できませんでした。もう一度押してください。' };
      if (code === 'conflict' || code === 'dup' || code === 'notfound') {
        var cur = code !== 'notfound' ? C.normRow(d.row) : null;
        if (cur) { S.key = 'id:' + cur.id; S.base = cur; S.f = C.formOf(cur); } else { S.key = ''; S.base = null; S.f = null; }
        S.half = false;
        paint();
        return after();
      }
      S.busy = false;
      paint('caSave');
    }).catch(function (e) {
      if (st !== S) return;
      S.busy = false; S.fmsg = { err: true, t: sendFail(e) }; paint('caSave');
    });
  }
  function save() {
    var S = st; if (!S || !S.V || S.busy || !S.f) return;
    var t = target(S); if (!t) return;
    if (S.half) { S.fmsg = { err: true, t: '日付が途中までの欄があります。入れ直してください。' }; paint('caSave'); return; }
    var bad = C.check(S.f, S.V.today);
    if (bad) { S.fmsg = { err: true, t: bad + '。' }; paint('caSave'); return; }
    if (S.base && C.same(S.f, C.formOf(S.base))) { S.fmsg = { t: '前と同じ内容なので、変わっていません。' }; paint('caSave'); return; }
    put(S, C.toSend(t.rid, t.kind, S.f, S.base), '保存しました。');
  }
  function drop() {
    var S = st; if (!S || !S.V || S.busy || !S.base) return;
    var base = S.base;
    confirmAsk('この申請の記録を取り消します。入れた日付も消えます。よろしいですか？').then(function (ok) {
      if (ok && st === S && !S.busy && S.base && S.base.id === base.id && S.base.rev === base.rev) put(S, { id: base.id, rev: base.rev, del: true }, '');
    });
  }

  /* ── 結果を、その方の編集画面の「介護度の変更履歴」へ入れる（保存は人が押す） ── */
  function toHist() {
    var S = st; if (!S || S.busy || !S.base || dirty(S)) return;
    var row = S.base, rid = row.rid, dg = dgNow();
    if (!C.histRow(row, S.V.today, '')) return;
    if (typeof editDirty_ === 'function' && editDirty_()) { say('編集画面に保存していない入力があります。先に保存するか閉じてから、もう一度押してください。'); return; }
    if (typeof openResident !== 'function' || typeof openEdit !== 'function') { say('この画面からは開けませんでした。その方の編集画面で、介護度の変更履歴に入れてください。'); return; }
    var today = S.V.today;
    /* 窓を閉じると履歴を1つ戻す。その「戻る」は少し遅れて届くので、届いてからその方を開く（rm-paper.js と同じ） */
    var started = false, tm = null;
    function start() {
      if (started) return; started = true; window.removeEventListener('popstate', later); clearTimeout(tm);
      if (!live() || dg !== dgNow()) return;
      if (document.querySelector('.modal.on') || (typeof editDirty_ === 'function' && editDirty_())) { say('ほかの窓か編集画面が開いているため、履歴へ入れませんでした。閉じてから、もう一度押してください。'); return; }
      var seq, n = 0;
      try { openResident(rid); seq = openResident.seq; } catch (e) { note('詳細を開く', e); return; }
      /* 1人分が届くまで待つ（別の方を開いた・端末の用途が変わった・20秒たった時はやめる） */
      (function wait() {
        if (!live() || dg !== dgNow() || openResident.seq !== seq) return;
        var cur = typeof curResident !== 'undefined' ? curResident : null;
        if (!cur || String(cur.id) !== rid) { if (++n > 100) { say('その方を読み込めませんでした。編集画面で、介護度の変更履歴に入れてください。'); return; } setTimeout(wait, 200); return; }
        var eb = el('editBtn'); if (!eb || eb.disabled) { say('編集画面を開けませんでした。編集画面で、介護度の変更履歴に入れてください。'); return; }
        try {
          openEdit(cur);
          if (typeof collectCareHist === 'function') collectCareHist();
          var hist = editing.careLevelHistory;
          if (C.inHistory(hist, row) || String(cur.careCertStart || '').slice(0, 10) === row.start) { say('この期間は、もう入っています。'); return; }
          hist.unshift(C.histRow(row, today, typeof rmWho_ === 'function' ? rmWho_() : ''));
          renderCareHistRows();
          var box = el('careHistList'); if (box && box.scrollIntoView) box.scrollIntoView({ block: 'center' });
          say('介護度の変更履歴に、新しい介護度と期間を入れました。確かめて「保存」を押してください。');
        } catch (e2) { note('履歴へ入れる', e2); say('履歴へ入れられませんでした。編集画面で、介護度の変更履歴に入れてください。'); }
      })();
    }
    function later() { setTimeout(start, 0); }
    tm = setTimeout(start, 600);
    window.addEventListener('popstate', later);
    shut(false);
  }

  /* ── 描く ── */
  function dayIn(id, k, v, dis, label) {
    return '<label class="ca-f"><span>' + h(label) + '</span><input type="date" id="' + id + '" data-ca-k="' + k + '" value="' + h(v) + '" min="2000-01-01" max="2200-12-31"' + (dis ? ' disabled' : '') + '></label>';
  }
  function formHtml(S) {
    var f = S.f, t = target(S), noRes = !f.result, noTerm = noRes || f.lv === '自立', b = S.busy ? ' disabled' : '';
    var canHist = !!(S.base && !dirty(S) && !S.base.inHist && C.histRow(S.base, S.V.today, ''));
    var o = '<div class="ca-form" id="caForm"><h3 class="ca-fh" id="caFH" tabindex="-1">' + h(nameOf(t.rid)) + '　' + h(C.KIND_LABEL[t.kind]) + 'の申請</h3><ol class="ca-steps">' +
      '<li>' + dayIn('caF_applied', 'applied', f.applied, S.busy, '申請した日') +
        '<label class="ca-f"><span>申請した人</span><select id="caF_by" data-ca-k="by"' + b + '><option value="">（選ぶ）</option>' +
        C.BY.map(function (x) { return '<option value="' + x[0] + '"' + (f.by === x[0] ? ' selected' : '') + '>' + h(x[1]) + '</option>'; }).join('') + '</select></label></li>' +
      '<li>' + dayIn('caF_survey', 'survey', f.survey, S.busy, '認定調査の日') + '</li>' +
      '<li>' + dayIn('caF_doctor', 'doctor', f.doctor, S.busy, '主治医意見書を頼んだ日') + '</li>' +
      '<li>' + dayIn('caF_result', 'result', f.result, S.busy, '結果が届いた日') + '</li>' +
      '<li><label class="ca-f"><span>新しい介護度</span><select id="caF_lv" data-ca-k="lv"' + (S.busy || noRes ? ' disabled' : '') + '><option value="">（選ぶ）</option>' +
        C.LEVELS.map(function (x) { return '<option value="' + h(x) + '"' + (f.lv === x ? ' selected' : '') + '>' + h(x === '自立' ? '自立（非該当）' : x) + '</option>'; }).join('') + '</select></label>' +
        dayIn('caF_start', 'start', f.start, S.busy || noTerm, '新しい認定期間の始まり') + dayIn('caF_end', 'end', f.end, S.busy || noTerm, '終わり') + '</li></ol>' +
      '<p class="ca-sub">上から順に、分かった日から入れて保存します。新しい介護度と期間は、結果が届いた日と一緒に入れます。</p>' +
      '<div class="ca-foot"><button type="button" class="btn btn-pri" id="caSave"' + b + '>保存</button>' +
      (canHist ? '<button type="button" class="btn btn-sec" id="caHist"' + b + '>認定期間の履歴へ入れる</button>' : '') +
      (S.base ? '<button type="button" class="btn btn-gray" id="caDrop"' + b + '>この記録を取り消す</button>' : '') +
      '<span class="ca-msg' + (S.fmsg && S.fmsg.err ? ' err' : '') + '" id="caMsg" role="status">' + h(S.fmsg ? S.fmsg.t : '') + '</span>' +
      '<span class="ca-dirty" id="caDirty"' + (dirty(S) ? '' : ' hidden') + '>保存していない入力があります</span></div>' +
      (canHist ? '<p class="ca-sub">「認定期間の履歴へ入れる」を押すと、この方の編集画面を開いて、介護度の変更履歴に新しい介護度と期間を入れます。入居者マスタは、編集画面で「保存」を押すまで変わりません。</p>' : '') +
      '</div>';
    return o;
  }
  function rowHtml(S, it, i) {
    var w = who(it.rid), on = S.key === it.key;
    var end = it.end ? C.md(it.end) + (it.rank < 3 && it.left !== null ? '（' + D.daysText(it.left) + '）' : '') : '－';
    return '<tr class="ca-r ca-k' + it.rank + '"><th scope="row" class="ca-c-nm"><span class="ca-name">' + h(nameOf(it.rid)) + '</span>' + (w.room ? ' <span class="ca-room">' + h(w.room) + '</span>' : '') + '</th>' +
      '<td class="ca-c-kd">' + h(C.KIND_LABEL[it.kind]) + '</td><td class="ca-c-end"><span class="ca-lbl">認定の終わり </span>' + h(end) + '</td>' +
      '<td class="ca-c-st"><span class="ca-tag">' + TAG[it.rank] + '</span>' + h(it.row ? C.stateText(it, S.V.today) : '終わりまで60日以内で、申請の記録がありません') + '</td>' +
      '<td class="ca-c-ac"><button type="button" class="btn btn-gray" id="caO_' + i + '" data-ca-open="' + h(it.key) + '" aria-expanded="' + on + '"' + (S.busy ? ' disabled' : '') + '>' + (on ? '閉じる' : it.row ? '開く' : '申請を記録する') + '</button></td></tr>' +
      (on ? '<tr class="ca-d"><td colspan="5">' + formHtml(S) + '</td></tr>' : '');
  }
  function paint(back) {
    var b = el('caBody'), S = st; if (!b || !S) return;
    var o;
    if (S.loading) o = '<div class="loading">読み込み中…</div>';
    else if (S.msg) o = '<p class="ca-msg err" role="alert">' + h(S.msg) + '</p>';
    else if (S.V) {
      var now = C.active(S.list), old = C.closed(S.list), list = S.tab === 'done' ? old : now;
      var todo = now.filter(function (x) { return x.rank === 0; }).length, late = now.filter(function (x) { return x.rank === 1; }).length;
      var can = C.canChange(S.V), isNew = /^new:change:/.test(S.key) && !itemOf(S, S.key);
      o = '<div class="ca-tabs" role="group" aria-label="表示">' +
        [['now', '進行中 ' + now.length], ['done', '済んだ申請 ' + old.length]].map(function (t) { return '<button type="button" class="ca-tab" id="caTab_' + t[0] + '" data-ca-tab="' + t[0] + '" aria-pressed="' + (S.tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>';
      if (S.tab !== 'done') {
        o += '<p class="ca-line"><span>申請がまだ <b>' + todo + '</b>人</span><span>申請から30日たっても結果なし <b>' + late + '</b>件</span></p>' +
          '<p class="ca-sub">認定の終わりまで60日以内になった方が「申請がまだ」に並びます。申請した日を入れると、ここから外れます。</p>';
      }
      o += list.length ? '<table class="ca-tbl"><thead><tr><th scope="col">氏名・居室</th><th scope="col">種類</th><th scope="col">認定の終わり</th><th scope="col">状態</th><th scope="col"><span class="ca-sr">操作</span></th></tr></thead><tbody>' +
          list.map(function (it, i) { return rowHtml(S, it, i); }).join('') + '</tbody></table>'
        : '<p class="ca-sub ca-none">' + (S.tab === 'done' ? '済んだ申請は、まだありません。' : '今、進めている申請と、申請がまだの方はいません。') + '</p>';
      if (S.tab !== 'done') {
        o += '<h3 class="ca-h">区分変更の申請を記録する</h3>' +
          (isNew ? formHtml(S) : can.length ? '<div class="ca-new"><label class="ca-f"><span>申請した方</span><select id="caNewRid"' + (S.busy ? ' disabled' : '') + '><option value="">（選ぶ）</option>' +
            can.map(function (rid) { var w = who(rid); return '<option value="' + h(rid) + '"' + (S.pick === rid ? ' selected' : '') + '>' + h((w.room ? w.room + '　' : '') + nameOf(rid)) + '</option>'; }).join('') +
            '</select></label><button type="button" class="btn btn-sec" id="caNew"' + (S.busy ? ' disabled' : '') + '>この方の申請を記録する</button></div>' : '<p class="ca-sub">記録できる方がいません。</p>');
      }
    } else o = '';
    b.innerHTML = o;
    S.noName = !!S.V && S.V.people.some(function (p) { return !who(p.rid).name; });
    if (back && el(back)) try { el(back).focus({ preventScroll: true }); } catch (e) { /* そのまま */ }
  }

  /* ── つなぐ ── */
  function onInput(ev) {
    var t = ev.target, S = st, m = el('mCert');
    if (!t || !S || !S.V || !t.getAttribute || !m || !m.contains(t)) return;
    if (t.id === 'caNewRid') { S.pick = String(t.value || ''); return; }
    var k = t.getAttribute('data-ca-k');
    if (!k || !S.f || S.busy) return;
    var half = !!(t.type === 'date' && t.validity && t.validity.badInput);
    if (!half) S.f[k] = String(t.value || '');
    S.half = Array.prototype.some.call(m.querySelectorAll('input[type=date][data-ca-k]'), function (e) { return e.validity && e.validity.badInput; });
    /* 入力中の欄と焦点を落とさないよう、使える・使えない欄と知らせだけを直す */
    var noRes = !S.f.result && !(k === 'result' && half), noTerm = noRes || S.f.lv === '自立';
    var lv = el('caF_lv'); if (lv && lv !== t) { lv.disabled = noRes; if (noRes) { lv.value = ''; S.f.lv = ''; } }
    ['start', 'end'].forEach(function (x) { var e = el('caF_' + x); if (!e || e === t) return; e.disabled = noTerm; if (noTerm) { e.value = ''; S.f[x] = ''; } });
    S.fmsg = null;
    var msg = el('caMsg'); if (msg) { msg.textContent = ''; msg.classList.remove('err'); }
    var d = el('caDirty'); if (d) d.hidden = !dirty(S);
    var hb = el('caHist'); if (hb) hb.hidden = dirty(S);
  }
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#caClose,#caReload,#mCert [data-ca-tab],#mCert [data-ca-open],#caSave,#caDrop,#caHist,#caNew') : null, S = st;
    if (!t || !S) return;
    if (t.id === 'caClose') { close(false); return; }
    if (t.id === 'caReload') return reload();
    if (!S.V) return;
    if (t.id === 'caSave') return save();
    if (t.id === 'caDrop') return drop();
    if (t.id === 'caHist') return toHist();
    if (t.id === 'caNew') {
      if (!S.pick) { say('申請した方を選んでください。'); return; }
      return pick(S, 'new:change:' + S.pick);
    }
    var tab = t.getAttribute('data-ca-tab');
    if (tab) {
      if (S.busy || S.tab === tab) return;
      var go = function () { S.tab = tab; S.key = ''; S.f = null; S.base = null; S.fmsg = null; S.half = false; paint('caTab_' + tab); };
      if (!dirty(S)) return go();
      confirmAsk('保存していない入力があります。表示を切り替えると消えます。切り替えますか？').then(function (ok) { if (ok && st === S && !S.busy) go(); });
      return;
    }
    var key = t.getAttribute('data-ca-open');
    if (key) pick(S, key);
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || !isOpen() || !ev.target || !el('mCert').contains(ev.target)) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(false);
  });
  window.addEventListener('popstate', function () {
    if (!isOpen()) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(true);
  });
  /* 名簿が後から届いた時（窓を先に開いた・控えの無い端末）は、氏名を直す（入力の途中では描き直さない） */
  window.addEventListener('rm-roster', function () {
    var S = st; if (!isOpen() || !S || !S.V || S.busy || !S.noName || S.f) return;
    paint();
  });
  window.addEventListener('beforeunload', function (ev) {
    if (!isOpen() || !st || !(st.busy || dirty(st))) return;
    try { ev.preventDefault(); ev.returnValue = ''; } catch (e) { /* そのまま */ }
  });

  if (window.RmLazy) window.RmLazy.mount('cert', { open: open, close: close, purge: purge });
})();
