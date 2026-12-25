/* rm-medwatch.js — 入居者マスタ：薬の見守り（2026-12-15 本人指示・文と位置は仮置き）
 *
 * 1. 見る点を付ける: 事務所の端末で事務所・管理者としてログインしている時、一覧を読んだ後（loadData）と、定期薬を保存・反映した後に、
 *    su-medwatch-sweep.js で med_watch_list(21) → MedWatch.needClassify → med_watch_classify（最大20件）を1回走らせる。失敗しても画面は止めない。
 *    一覧の口は返した方を開いた記録に残すので、読むのは一覧を読んだ後・保存の後・窓を開いた時・窓の「読み直す」だけ（続けて呼ばない）。
 *    保存・反映の後は、保存の口（apiPost・apiPostRaw）の答えを見て1か所で走らせる（保存の道が6か所以上あるため・本文と送り方は1バイトも変えない）。
 *    走らせるのは定期薬を書く送り（saveResident・savePartial（一括編集）・medCand の apply（薬の変更候補・薬情の取り込み・受診の結果の薬の反映））の
 *    答えが ok:true の時だけ。読み取り（medCand の yjLog・yjAudit・yjReview・ping・decide など）では走らせない（一覧の口が開いた記録を増やすため）。
 *    ボタンは一覧を読めた時点ですぐ描く（見る点を付け終えるのを待たない）。隠すのは現場の端末・権限が無い・口が無い時だけで、
 *    一覧を読めなかった時は前のボタンのまま残す。見る点を付ける処理が走っている間の呼び出しは、終わった後に1回だけ走り直す（su-medwatch-sweep.js）。
 * 2. 「👀 薬の見守り（気になる n）」のボタン（受診の結果の薬のボタンの隣）と窓: 直近21日の見守りを、確定した日の新しい順に
 *    氏名・居室・確定した日・変わった行・見る点・3日目/7日目の印（まだ・変わりなし・気になる・確かめた）で並べる。
 *    「気になる」で確かめていない印には、確かめられる方（can_decide＝管理者と「薬の見直し」を許された方）だけに［確かめた］（med_watch_ack）と、
 *    全員に申し送りの候補の文と［写す］を出す。行が無い・口が無い時はボタンを出さない。
 * ★窓は画面だけ（印刷しない）・読んだ行は窓のメモリだけで端末に残さない・外部の AI へ送らない。現場の端末では読まない・出さない。
 *   端末の用途が変わった時（devGen）は捨てる（resident-master-boot.js の applyDeviceGuard が purge を呼ぶ）。
 * 入居者マスタの画面の部品（resident-master-*.js）の名前（$・esc・toast・devGen・getDeviceRole・mcHasLogin_・msAuthLoad_・navEnter・navLeave・
 * apiPost・apiPostRaw）を使う。画面の部品と rm-lazy.js の後に読む。試験は check/unit/rm_medwatch_test.js
 */
(function () {
  'use strict';
  if (window.RmMedWatch) return;
  var gen = 0, ggen = 0, st = null, opener = null, soonT = 0;   // gen: 窓の読み直しの世代・ggen: 見る点を付ける処理の世代

  function el(id) { return document.getElementById(id); }
  function h(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function dgNow() { return typeof devGen !== 'undefined' ? devGen : 0; }
  function rpc(name, args) {
    return msAuthLoad_().then(function () { return window.SUAuth.client().rpc(name, args || {}); }).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883' || c === 'PGRST205' || c === '42P01'; }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('薬の見守り: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }
  function md(iso) { var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? (+m[1]) + '/' + (+m[2]) : ''; }
  function isYmd(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  /* 確かめていない「気になる」の数（印ごと） */
  function concernOf(rows) {
    var n = 0;
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      if (r.d3 === 'concern' && !r.d3Ack) n++;
      if (r.d7 === 'concern' && !r.d7Ack) n++;
    });
    return n;
  }
  /* 行の形（med_watch_list の rows の1行）。形の違う行は窓に出さない */
  function okRow(r) {
    return !!(r && typeof r === 'object' && typeof r.id === 'number' && isFinite(r.id) && isYmd(r.on) && r.changes && typeof r.changes === 'object');
  }

  /* ── ボタン ── */
  function btn() { return el('mwOpen'); }
  function isOpen() { var m = el('mMedWatch'); return !!(m && m.classList.contains('on')); }
  function hideBtn() { var b = btn(); if (b) b.hidden = true; }
  function paintBtn(rows) {
    var b = btn(); if (!b) return;
    var n = concernOf(rows);
    b.textContent = '👀 薬の見守り' + (n ? '（気になる ' + n + '）' : '');
    b.hidden = !(Array.isArray(rows) && rows.length) && !isOpen();
  }
  /* 見る点を付け、ボタンを描き直す（一覧を読んだ後・保存の後）。
     ggen は捨てた（purge）回数だけ進める（後の gate で先の回を止めない＝先の回の見る点付けは最後まで走る・走り直しは部品が1回にまとめる） */
  function gate() {
    if (!live() || typeof mcHasLogin_ !== 'function' || !mcHasLogin_()) { hideBtn(); return; }
    if (typeof Promise === 'undefined' || !window.SUMedWatchSweep || !window.MedWatch) return;
    var dg = dgNow(), my = ggen;
    var alive = function () { return dg === dgNow() && my === ggen && live(); };
    var A = window.SUAuth;
    msAuthLoad_().then(function () { return window.SUAuth.check(); }).then(function (s) {
      if (!alive()) return;
      A = window.SUAuth;
      if (!s || s.status === (A.STATUS && A.STATUS.ERROR)) return;   // 確かめられない時は今のボタンのまま
      if (!(s.status === A.STATUS.OK && (s.role === 'admin' || s.role === 'office'))) { hideBtn(); return; }
      /* ボタンは一覧を読めた時点ですぐ描く（読み直さない＝一覧は開いた記録を残すため・ボタンの数は見る点に寄らない） */
      return window.SUMedWatchSweep.run(rpc, alive, function (d) { if (alive()) paintBtn(d.rows.filter(okRow)); }).then(function (v) {
        if (!alive() || !v) return;
        if (v.none) hideBtn();   // 口が無い。読めなかった時は前のボタンのまま
      });
    }).catch(function (e) { if (!noFn(e)) note('確かめ', e); });
  }
  /* 保存・反映の後に1回だけ（続けて保存しても重ねない） */
  function soon() {
    try { clearTimeout(soonT); soonT = setTimeout(function () { soonT = 0; if (!isOpen()) gate(); }, 3000); } catch (e) { /* そのまま */ }
  }
  /* 定期薬を書く送りだけ（許可の一覧）。読み取り（yjLog・yjAudit・yjReview・ping・decide ほか）は入れない */
  function medWrite(body) {
    if (!body || typeof body !== 'object') return false;
    var a = body.action;
    return a === 'saveResident' || a === 'savePartial' || (a === 'medCand' && body.op === 'apply');
  }
  /* 保存の口の答えを見るだけ（本文・送り方・答えは変えない。同じ約束をそのまま返す） */
  function hook(name) {
    try {
      var f = window[name];
      if (typeof f !== 'function' || f.__mw) return;
      var g = function (body) {
        var p = f.apply(this, arguments);
        try { if (medWrite(body) && p && typeof p.then === 'function') p.then(function (d) { if (d && d.ok === true) soon(); }, function () { /* 失敗した保存の後は走らせない */ }); } catch (e) { /* 見るだけ */ }
        return p;
      };
      g.__mw = true;
      window[name] = g;
    } catch (e) { note('保存の口', e); }
  }

  /* ── 窓 ── */
  function purge() {
    gen++; ggen++; st = null;
    try { clearTimeout(soonT); } catch (e) { /* そのまま */ }
    try { var m = el('mMedWatch'); if (m) m.classList.remove('on'); var b = el('mwBody'); if (b) b.innerHTML = ''; hideBtn(); } catch (e) { /* そのまま */ }
  }
  function open() {
    if (!live()) return;
    var m = el('mMedWatch'); if (!m) return;
    opener = document.activeElement;
    st = { rows: [], can: false, msg: '', loading: true, busy: {}, rowMsg: {} };
    m.classList.add('on');
    try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ }
    try { el('mMedWatchH').focus(); } catch (e) { /* そのまま */ }
    load();
  }
  function close(fromPop) {
    var m = el('mMedWatch'); if (!m || !m.classList.contains('on')) return true;
    var last = st && !st.loading && !st.msg ? st.rows : null;
    gen++; st = null; m.classList.remove('on'); el('mwBody').innerHTML = '';
    try { if (!fromPop && el('sc-list') && el('sc-list').classList.contains('on') && typeof navLeave === 'function') navLeave(); } catch (e) { /* そのまま */ }
    try { if (opener && opener.focus && document.contains(opener)) opener.focus(); } catch (e) { /* そのまま */ }
    /* 窓で読んだ一覧でボタンを描き直す（一覧の口は開いた記録を残すので、閉じただけでは読み直さない） */
    if (last) paintBtn(last);
    return true;
  }
  function load() {
    var S = st, my = ++gen, dg = dgNow();
    if (!S) return;
    S.loading = true; paint();
    rpc('med_watch_list', { p_days: 21 }).then(function (d) {
      if (my !== gen || dg !== dgNow() || st !== S) return;
      if (!d || d.ok !== true || !Array.isArray(d.rows)) throw new Error('bad');
      S.rows = d.rows.filter(okRow); S.can = d.can_decide === true; S.msg = '';
      paintBtn(S.rows);
    }).catch(function (e) {
      if (my !== gen || dg !== dgNow() || st !== S) return;
      S.msg = noFn(e) ? 'まだ使えません（共通のデータベースの更新が要ります）。管理者に知らせてください。' : '一覧を読めませんでした。「読み直す」を押してください。';
      if (!noFn(e)) note('一覧', e);
    }).then(function () { if (st === S) { S.loading = false; paint(); } });
  }
  function changesHtml(c) {
    var out = [];
    var K = window.MedWatch.kindText;   // 種類の語は帯・申し送りの候補と同じ（MedWatch.kindText）
    (Array.isArray(c.add) ? c.add : []).forEach(function (l) { if (typeof l === 'string') out.push('<li><span class="mwk-k">' + h(K(['add'])) + '</span> ' + h(l) + '</li>'); });
    (Array.isArray(c.del) ? c.del : []).forEach(function (l) { if (typeof l === 'string') out.push('<li><span class="mwk-k">' + h(K(['del'])) + '</span> ' + h(l) + '</li>'); });
    (Array.isArray(c.chg) ? c.chg : []).forEach(function (x) {
      if (x && typeof x.from === 'string' && typeof x.to === 'string') out.push('<li><span class="mwk-k">' + h(K(['chg'])) + '</span> ' + h(x.from) + ' → ' + h(x.to) + '</li>');
    });
    return out.length ? '<ul class="mwk-chg">' + out.join('') + '</ul>' : '<p class="mwk-sub">（変わった行を読めませんでした）</p>';
  }
  /* 見る点の語は帯・申し送りの候補と同じ（MedWatch.pointsText）。付く前の行は6つ全部（帯と同じ） */
  function ptsOf(r) {
    var P = window.MedWatch.POINTS;
    var pts = Array.isArray(r.points) ? P.filter(function (p) { return r.points.indexOf(p) >= 0; }) : [];
    return pts.length ? { points: pts, all: false } : { points: P.slice(), all: true };
  }
  function pointsLine(r) { return window.MedWatch.pointsText(ptsOf(r)); }
  function markHtml(r, day) {
    var res = r['d' + day], ack = r['d' + day + 'Ack'], k = r.id + '|' + day;
    var txt = res === 'ok' ? '変わりなし' : res === 'concern' ? (ack ? '気になる（確かめた）' : '⚠ 気になる（確かめていない）') : 'まだ';
    var o = '<div class="mwk-mark' + (res === 'concern' && !ack ? ' due' : '') + '"><span class="mwk-day">' + day + '日目</span> ' + h(txt);
    if (res === 'concern' && !ack) {
      if (st.can) o += ' <button type="button" class="btn btn-gray" data-mwk-ack="' + h(k) + '"' + (st.busy[k] ? ' disabled' : '') + '>確かめた</button>';
      var M = window.MedWatch, pp = ptsOf(r);
      var text = M.handoffText(r.name || '', { room: typeof r.room === 'string' ? r.room : '', kinds: Array.isArray(r.kinds) ? r.kinds : [], on: r.on, day: day, all: pp.all, points: pp.points });
      var id = 'mwk-ho-' + r.id + '-' + day;
      o += '<div class="mwk-ho"><label for="' + h(id) + '">申し送りの候補（写して申送に貼ってください）</label>' +
        '<textarea id="' + h(id) + '" readonly rows="5">' + h(text) + '</textarea>' +
        '<button type="button" class="btn btn-gray" data-mwk-copy="' + h(id) + '">写す</button></div>';
    }
    if (st.rowMsg[k]) o += '<p class="mwk-msg" role="status">' + h(st.rowMsg[k]) + '</p>';
    return o + '</div>';
  }
  function paint() {
    var b = el('mwBody'); if (!b || !st) return;
    var o = '<p class="mwk-sub">定期薬を変えた日から3日目と7日目に、現場が「変わりなし／気になる」を残します（直近21日と、確かめていない「気になる」のある方・確定した日の新しい順）。見る点は薬の種類から決めた目安です。</p>';
    if (st.loading) o += '<p class="mwk-sub" role="status">読み込んでいます…</p>';
    if (st.msg) o += '<p class="mwk-msg" role="alert">' + h(st.msg) + '</p>';
    if (!st.loading && !st.msg && !st.rows.length) o += '<p class="mwk-sub">直近21日の見守りはありません。</p>';
    var rows = st.rows.slice().sort(function (a, c) { return a.on < c.on ? 1 : a.on > c.on ? -1 : 0; });
    o += rows.map(function (r) {
      return '<section class="mwk-row"><h3 class="mwk-h">' + h(r.name || '（氏名なし）') + (r.room ? '<span class="mwk-room">居室 ' + h(r.room) + '</span>' : '') +
        (r.active === false ? '<span class="mwk-room">（退去）</span>' : '') + '</h3>' +
        '<p class="mwk-sub">確定した日 ' + h(md(r.on)) + '・' + h(window.MedWatch.kindText(Array.isArray(r.kinds) ? r.kinds : [])) + '</p>' +
        changesHtml(r.changes) + '<p class="mwk-pts">' + h(pointsLine(r)) + '</p>' + markHtml(r, 3) + markHtml(r, 7) + '</section>';
    }).join('');
    if (st.rows.length && !st.can && concernOf(st.rows)) o += '<p class="mwk-sub">「確かめた」を押せるのは、管理者と、「アプリの使える人」の「薬の見直し」を許された方だけです。</p>';
    b.innerHTML = o;
  }
  function ack(k) {
    var S = st; if (!S || S.busy[k]) return;
    var m = /^(\d+)\|([37])$/.exec(k); if (!m) return;
    var dg = dgNow();
    S.busy[k] = true; S.rowMsg[k] = '送っています…'; paint();
    rpc('med_watch_ack', { p_id: Number(m[1]), p_day: Number(m[2]) }).then(function (d) {
      if (st !== S || dg !== dgNow()) return;
      if (d && d.ok === true) { S.rowMsg[k] = ''; delete S.busy[k]; load(); return; }
      var c = d && typeof d.error === 'string' ? d.error : '';
      S.rowMsg[k] = c === 'denied' ? '「確かめた」を押せるのは、管理者と、「アプリの使える人」の「薬の見直し」を許された方だけです。' :
        (c === 'notconcern' || c === 'notfound') ? 'この印は変わっています。「読み直す」を押してください。' : '残せませんでした。もう一度押してください。';
      if (c !== 'denied' && c !== 'notconcern' && c !== 'notfound') note('確かめた', { message: 'ok:false ' + c });
    }).catch(function (e) {
      if (st !== S || dg !== dgNow()) return;
      S.rowMsg[k] = '残せませんでした。通信を確かめてもう一度押してください。'; note('確かめた', e);
    }).then(function () { if (st === S) { delete S.busy[k]; paint(); } });
  }
  function copy(id) {
    var ta = el(id); if (!ta) return;
    function sel(msg) { try { ta.focus(); ta.select(); } catch (e) { /* そのまま */ } if (typeof toast === 'function') toast(msg); }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(ta.value).then(function () { sel('写しました。申送に貼ってください。'); }, function () { sel('文字を選びました。「コピー」を押して、申送に貼ってください。'); });
        return;
      }
    } catch (e) { /* 下で選ぶ */ }
    sel('文字を選びました。「コピー」を押して、申送に貼ってください。');
  }

  /* ── つなぐ ── */
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#mwOpen,#mwClose,#mwReload,[data-mwk-ack],[data-mwk-copy]') : null;
    if (!t) return;
    if (t.id === 'mwOpen') return open();
    if (t.id === 'mwClose') return close(false);
    if (t.id === 'mwReload') return load();
    if (t.hasAttribute('data-mwk-ack')) return ack(t.getAttribute('data-mwk-ack'));
    if (t.hasAttribute('data-mwk-copy')) return copy(t.getAttribute('data-mwk-copy'));
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    var m = el('mMedWatch'); if (!m || !m.classList.contains('on') || !ev.target || !m.contains(ev.target)) return;
    close(false);
  });
  hook('apiPost'); hook('apiPostRaw');

  window.RmMedWatch = { gate: gate, purge: purge, isOpen: isOpen, close: close, concernOf: concernOf, medWrite: medWrite };
})();
