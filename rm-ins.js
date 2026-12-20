/* rm-ins.js — 入居者マスタ：証の期限（介護保険の被保険者証・負担割合証・医療保険証／資格確認書）と負担割合証の毎年7月の確かめ（本人依頼 2026-12-20・文と位置は仮置き）
 *
 * 1. 「期限の近い順」: 在籍の方の3つの証（認定＝入居者マスタの認定期間・負担割合証・医療保険証／資格確認書）を1行ずつ、
 *    切れ→30日→60日→それより先→未登録→対象外の順に並べる（区分は色だけでなく文字でも出す・決まりは res-ins-calc.js）。
 *    氏名を押すとその方の3つの証を直す欄と、証の写しの欄が開く。保存は証ごと（共通 DB 統合 0236 の res_ins_put）。
 *    認定の期限は読むだけ（正本は入居者マスタの認定期間）。負担割合の請求の正本は入居者マスタの負担割合で、自動では書き換えない。
 * 2. 「負担割合証の確かめ（◯年8月から）」: 在籍の全員の一覧（前の割合・今回の割合・確かめた日・状態）と、請求の担当へ知らせる1行（画面の中で組むだけ・
 *    ［写す］はクリップボードへ写すだけ）。6月・7月は窓を開いた時にこちらを先に出す。
 * 3. 証の写し: 添付の口の種類 res（su-doc-live.js・最初から新しい保存先だけ・Google ドライブへは写し返さない）。口がまだ無い時は
 *    「証の写しは、準備ができてから付けられます。」と出して写しの欄だけ使えなくする（期限の記録は使える）。ファイル名は「証の種類_日付」に置き換えて送る。
 * ★氏名は画面の中（DOM）だけ。名簿（roster）から番号で引き、localStorage・sessionStorage・URL・console・共通 DB へ出さない。端末に何も残さない
 *   （窓の切り替えの状態も残さない）。外部の AI へ送らない。現場の端末では読まない・出さない。印刷しない。
 * ★保存できなかった時は「保存しました」と出さず、欄の値を残して理由を出す。ほかの人が先に直した（conflict）時はその証だけ読み直す
 *   （ほかの証の保存していない入力は残す）。保存していない入力がある時は、閉じる・別の方を開く・戻る・頁を離れる前に確かめる。
 * ★端末の用途が変わった時（devGen）と、遅れて届いた答えは捨てる。purge（resident-master-boot.js の applyDeviceGuard）は確かめなしで全部捨てる。
 * 入口のボタンと件数は rm-lazy.js が最初から持ち、この部品はボタンを押した時に rm-lazy.js が読む。
 * 入居者マスタの画面の部品の名前（devGen・getDeviceRole・msAuthLoad_・navEnter・navLeave・toast・roster）を使う。試験は check/unit/rm_ins_test.js
 */
(function () {
  'use strict';
  if (window.RmLazy && window.RmLazy.has && window.RmLazy.has('ins')) return;   // 2回目に動いた時は何もしない
  var C = window.ResInsCalc;
  if (!C) return;
  var st = null, gen = 0, opener = null;
  var MAX_BYTES = 10 * 1024 * 1024;
  var CARD_KIND = { kaigo: '介護保険の被保険者証', futan: '負担割合証', iryo: '医療保険証・資格確認書' };
  var EXT = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };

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
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('証の期限: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }
  function md(s) { var o = C.ymd(s); return o ? o.y + '/' + o.m + '/' + o.d : ''; }
  /* 名簿（メモリ）から氏名と居室を番号で引く。名簿に居ない方は番号だけ */
  function who(rid) {
    var list = typeof roster !== 'undefined' && Array.isArray(roster) ? roster : [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r && r.id != null && String(r.id) === rid) return { name: String(r.name || ''), room: String(r.room == null ? '' : r.room) };
    }
    return { name: '', room: '' };
  }
  function nameHtml(rid) { var w = who(rid); return w.name ? h(w.name) : '（名簿に無い方・No.' + h(rid) + '）'; }
  function confirmAsk(msg) {
    try { if (window.SUDialog && typeof window.SUDialog.confirm === 'function') return Promise.resolve(window.SUDialog.confirm(msg)); } catch (e) { note('確かめの窓', e); }
    return Promise.resolve(window.confirm(msg));
  }

  /* ── 窓 ── */
  function isOpen() { var m = el('mIns'); return !!(m && m.classList.contains('on')); }
  function purge() { gen++; st = null; }
  function open() {
    if (!live()) return;
    var m = el('mIns'); if (!m) return;
    if (isOpen()) return;
    opener = document.activeElement;
    st = { loading: true, msg: '', today: '', people: [], rows: [], tab: '', who: '', forms: {}, dirty: {}, busy: {}, fmsg: {},
      july: {}, jbusy: {}, jmsg: {}, docs: null };
    m.classList.add('on');
    try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ }
    try { el('mInsH').focus(); } catch (e) { /* そのまま */ }
    load();
  }
  function dirtyAny(S) {
    if (!S) return false;
    var k;
    for (k in S.dirty) if (S.dirty[k]) return true;
    for (k in S.july) if (S.july[k] && S.july[k].dirty) return true;
    return !!(S.docs && S.docs.file);
  }
  function shut(fromPop) {
    var m = el('mIns'); if (!m) return true;
    gen++; st = null; m.classList.remove('on');
    var b = el('insBody'); if (b) b.innerHTML = '';
    try { if (!fromPop && el('sc-list') && el('sc-list').classList.contains('on') && typeof navLeave === 'function') navLeave(); } catch (e) { /* そのまま */ }
    try { if (opener && opener.focus && document.contains(opener)) opener.focus(); } catch (e) { /* そのまま */ }
    try { if (window.RmIns && typeof window.RmIns.gate === 'function') window.RmIns.gate(); } catch (e) { note('件数', e); }   // 入口の件数を読み直す
    return true;
  }
  /* 閉じる。保存していない入力がある時は確かめる（やめたら開いたまま＝false） */
  function close(fromPop) {
    if (!isOpen()) return true;
    var S = st;
    if (!dirtyAny(S)) return shut(fromPop);
    return confirmAsk('保存していない入力があります。閉じると消えます。閉じますか？').then(function (ok) {
      if (st !== S) return true;
      if (!ok) { if (fromPop) { try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ } } return false; }
      return shut(fromPop);
    });
  }

  /* 一覧を読む。開いている方の欄は、保存していない証だけ読み直した値で作り直す */
  function load() {
    var S = st, my = ++gen, dg = dgNow();
    if (!S) return;
    S.loading = true; paint();
    rpc('res_ins_list').then(function (d) {
      if (my !== gen || dg !== dgNow() || st !== S || !live()) return;
      if (!d || d.ok !== true || !C.isYmd(d.today) || !Array.isArray(d.people) || !Array.isArray(d.rows)) throw new Error('bad');
      S.today = d.today; S.people = C.normPeople(d.people); S.rows = C.normRows(d.rows); S.msg = '';
      if (!S.tab) { var mo = C.ymd(d.today).m; S.tab = (mo === 6 || mo === 7) ? 'july' : 'due'; }
      if (S.who) fillForms(S, false);
      Object.keys(S.july).forEach(function (rid) { if (S.july[rid] && !S.july[rid].dirty) delete S.july[rid]; });
    }).catch(function (e) {
      if (my !== gen || dg !== dgNow() || st !== S) return;
      S.msg = noFn(e) ? 'まだ使えません（共通のデータベースの更新が要ります）。管理者に知らせてください。' : '読めませんでした。「読み直す」を押してください。';
      if (!noFn(e)) note('一覧', e);
    }).then(function () { if (st === S) { S.loading = false; paint(); } });
  }

  /* ── 1人分の欄 ── */
  function rowOf(S, rid, kind, validTo) {
    for (var i = 0; i < S.rows.length; i++) {
      var r = S.rows[i];
      if (r.rid === rid && r.kind === kind && (kind !== 'futan' || r.validTo === validTo)) return r;
    }
    return null;
  }
  function formFrom(S, kind, futanEnd) {
    var rid = S.who;
    if (kind === 'futan') {
      var end = futanEnd || C.termEnd(S.today), r = rowOf(S, rid, 'futan', end);
      return { validTo: end, rate: r && r.rate ? String(r.rate) : '', checkedOn: r ? r.checkedOn : '', na: !!(r && r.na), rev: r ? r.rev : null };
    }
    var x = rowOf(S, rid, kind);
    if (kind === 'kaigo') return { checkedOn: x ? x.checkedOn : '', na: !!(x && x.na), rev: x ? x.rev : null };
    return { sub: x ? x.sub : '', validTo: x ? x.validTo : '', checkedOn: x ? x.checkedOn : '', na: !!(x && x.na), rev: x ? x.rev : null };
  }
  /* 欄を作り直す。all が偽なら保存していない証の欄は残す */
  function fillForms(S, all) {
    ['kaigo', 'futan', 'iryo'].forEach(function (k) {
      if (!all && S.dirty[k]) return;
      S.forms[k] = formFrom(S, k, k === 'futan' && S.forms.futan ? S.forms.futan.validTo : '');
      S.dirty[k] = false;
    });
  }
  function openWho(rid) {
    var S = st; if (!S || S.loading) return;
    var go = function () {
      if (st !== S) return;
      S.who = rid; S.forms = {}; S.dirty = {}; S.fmsg = {}; S.busy = {}; S.docs = null;
      fillForms(S, true); paint(); loadDocs();
      try { var x = el('insWhoH'); if (x) x.focus(); } catch (e) { /* そのまま */ }
    };
    if (S.who && (S.dirty.kaigo || S.dirty.futan || S.dirty.iryo || (S.docs && S.docs.file))) {
      confirmAsk('保存していない入力があります。別の方を開くと消えます。開きますか？').then(function (ok) { if (ok) go(); });
      return;
    }
    go();
  }
  function backToList() {
    var S = st; if (!S) return;
    var go = function () { if (st !== S) return; S.who = ''; S.forms = {}; S.dirty = {}; S.fmsg = {}; S.docs = null; paint(); };
    if (S.dirty.kaigo || S.dirty.futan || S.dirty.iryo || (S.docs && S.docs.file)) {
      confirmAsk('保存していない入力があります。一覧へ戻ると消えます。戻りますか？').then(function (ok) { if (ok) go(); });
      return;
    }
    go();
  }
  /* 保存する前に確かめる（共通 DB も同じ決まりで断る）。→ 断りの文 / '' */
  function checkForm(S, kind, f) {
    if (f.checkedOn && !C.isYmd(f.checkedOn)) return '確かめた日を正しく入れてください。';
    if (f.checkedOn && f.checkedOn > S.today) return '確かめた日は今日までの日を入れてください。';
    if (kind === 'futan' && !f.na && !C.rateOf(f.rate)) return '負担の割合（1割・2割・3割）を選ぶか、「対象外」に✔を入れてください。';
    if (kind === 'iryo' && f.validTo) {
      if (!C.isYmd(f.validTo)) return '期限を正しく入れてください。';
      if (f.validTo < '2000-01-01' || f.validTo > C.addDays(S.today, 4018)) return '期限は 2000年から、今日の11年後までの日を入れてください。';
    }
    return '';
  }
  var REFUSE = {
    badkind: '保存できませんでした。画面を読み込み直してから、もう一度入れてください。',
    badrow: '入れた値の組み合わせが正しくありません。割合・期限・対象外を確かめてください。',
    baddate: '日付が正しくありません（確かめた日は今日まで、期限は 2000年から今日の11年後まで）。',
    notfound: 'この方は入居者マスタに見つかりません。「読み直す」を押してください。',
    denied: 'このアカウントでは保存できません。管理者に知らせてください。'
  };
  function argsOf(S, kind, f, rid) {
    return { p_resident: rid, p_kind: kind,
      p_valid_to: kind === 'kaigo' ? null : (f.validTo || null),
      p_checked: f.checkedOn || null,
      p_rate: kind === 'futan' && !f.na ? C.rateOf(f.rate) : null,
      p_sub: kind === 'iryo' && f.sub ? f.sub : null,
      p_na: !!f.na, p_rev: f.rev == null ? null : f.rev };
  }
  /* 1つの証を保存する。done(ok, msg, conflict) */
  function put(S, kind, f, rid, done) {
    var dg = dgNow(), my = gen;
    rpc('res_ins_put', argsOf(S, kind, f, rid)).then(function (d) {
      if (st !== S || dg !== dgNow() || !live()) return;
      /* 直すものが無い保存は written:false（統合 0236）。保存はできているので「変わっていません」と出す */
      if (d && d.ok === true && d.written === true) return done(true, '保存しました。', false);
      if (d && d.ok === true && d.written === false) return done(true, '前と同じ内容なので、変わっていません。', false);
      var c = d && typeof d.error === 'string' ? d.error : '';
      if (c === 'conflict') return done(false, 'ほかの人が先に直しました。読み直します。', true);
      if (!REFUSE[c]) note('保存', { message: 'ok:false ' + c });
      done(false, REFUSE[c] || '保存できませんでした。もう一度押してください。', false);
    }).catch(function (e) {
      if (st !== S || dg !== dgNow()) return;
      if (e && e.code === '42501') return done(false, REFUSE.denied, false);
      if (noFn(e)) return done(false, 'まだ使えません（共通のデータベースの更新が要ります）。管理者に知らせてください。', false);
      note('保存', e);
      done(false, '保存できたか確かめられませんでした。通信を確かめて、「読み直す」を押してから確かめてください。', false);
    });
    return my;
  }
  function saveCard(kind) {
    var S = st; if (!S || !S.who || S.busy[kind]) return;
    var f = S.forms[kind], rid = S.who;
    var why = checkForm(S, kind, f);
    if (why) { S.fmsg[kind] = { err: true, text: why }; paint(); return; }
    S.busy[kind] = true; S.fmsg[kind] = { err: false, text: '保存しています…' }; paint();
    put(S, kind, f, rid, function (ok, text, conflict) {
      if (st !== S) return;
      S.busy[kind] = false;
      if (ok || conflict) {
        if (S.who === rid) { S.dirty[kind] = false; }   // 保存できた証と、先に直された証だけ読み直した値にする（ほかの証の入力は残す）
        S.fmsg[kind] = { err: !ok, text: conflict ? text + '内容を確かめて、もう一度入れてください。' : text };
        load();
        return;
      }
      S.fmsg[kind] = { err: true, text: text };   // 欄の値は残す
      paint();
    });
  }

  /* ── 負担割合証の確かめ（7月）── */
  function julyDraft(S, x) {
    var j = S.july[x.rid];
    if (j) return j;
    return { rate: x.na ? 'na' : (x.now ? String(x.now) : ''), checkedOn: x.checkedOn || S.today, dirty: false };
  }
  function saveJuly(rid) {
    var S = st; if (!S || S.jbusy[rid]) return;
    var end = C.listTermEnd(S.today);
    var x = C.julyList(S.people, S.rows, S.today).filter(function (y) { return y.rid === rid; })[0];
    if (!x) return;
    var j = julyDraft(S, x);
    var f = { validTo: end, rate: j.rate === 'na' ? '' : j.rate, na: j.rate === 'na', checkedOn: j.checkedOn, rev: x.row ? x.row.rev : null };
    var why = !j.rate ? '今回の割合を選んでください（証が無い方は「対象外」）。' : (!j.checkedOn ? '確かめた日を入れてください。' : checkForm(S, 'futan', f));
    if (why) { S.jmsg[rid] = { err: true, text: why }; paint(); return; }
    S.july[rid] = j; S.jbusy[rid] = true; S.jmsg[rid] = { err: false, text: '保存しています…' }; paint();
    put(S, 'futan', f, rid, function (ok, text, conflict) {
      if (st !== S) return;
      S.jbusy[rid] = false;
      if (ok || conflict) {
        delete S.july[rid];
        S.jmsg[rid] = { err: !ok, text: conflict ? text + '内容を確かめて、もう一度入れてください。' : text };
        load();
        return;
      }
      S.jmsg[rid] = { err: true, text: text };
      paint();
    });
  }
  function noticeText(S) {
    var L = C.julyList(S.people, S.rows, S.today);
    return C.noticeLine(L, function (rid) { return who(rid).name; }, C.termStart(C.listTermEnd(S.today)));
  }
  function copyNotice() {
    var ta = el('insNotice'); if (!ta) return;
    function sel(msg) { try { ta.focus(); ta.select(); } catch (e) { /* そのまま */ } if (typeof toast === 'function') toast(msg); }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(ta.value).then(function () { sel('写しました。請求の担当へ渡してください。'); }, function () { sel('文字を選びました。「コピー」を押して、請求の担当へ渡してください。'); });
        return;
      }
    } catch (e) { /* 下で選ぶ */ }
    sel('文字を選びました。「コピー」を押して、請求の担当へ渡してください。');
  }

  /* ── 証の写し（su-doc-live.js の種類 res）── */
  function D() { return window.SUDocLive && typeof window.SUDocLive.res === 'function' ? window.SUDocLive : null; }
  function loadDocs() {
    var S = st; if (!S || !S.who) return;
    var rid = S.who, dg = dgNow();
    var keep = S.docs && S.docs.rid === rid ? S.docs : null;
    S.docs = { rid: rid, loading: true, files: [], msg: '', off: false, busy: false, kind: keep ? keep.kind : 'kaigo', file: keep ? keep.file : null, fmsg: keep ? keep.fmsg : null };
    var L = D();
    if (!L) { S.docs.loading = false; S.docs.off = true; S.docs.msg = '証の写しの部品を読み込めませんでした。期限の記録は使えます。'; paint(); return; }
    if (typeof L.ownerOk === 'function' && !L.ownerOk(rid)) { S.docs.loading = false; S.docs.off = true; S.docs.msg = 'この方は写しを付けられません（番号の形）。'; paint(); return; }
    paint();
    Promise.resolve(L.res({ action: 'filesGet', owner: rid }, null, { liveOnly: true })).then(function (r) {
      if (st !== S || !S.docs || S.docs.rid !== rid || dg !== dgNow()) return;
      S.docs.loading = false;
      if (r && r.ok === true && Array.isArray(r.files)) { S.docs.files = r.files; S.docs.msg = ''; }
      else { S.docs.off = !!(r && (r.notyet || r.badowner)); S.docs.msg = String(r && r.error || '証の写しの一覧を読めませんでした。'); }
      paint();
    }, function (e) {
      if (st !== S || !S.docs || S.docs.rid !== rid) return;
      note('写しの一覧', e); S.docs.loading = false; S.docs.msg = '証の写しの一覧を読めませんでした。'; paint();
    });
  }
  function readB64(file) {
    return new Promise(function (ok, ng) {
      var fr = new FileReader();
      fr.onerror = function () { ng(new Error('read')); };
      fr.onload = function () { var s = String(fr.result || ''), i = s.indexOf(','); if (s.slice(0, 5) === 'data:' && i > 0) ok(s.slice(i + 1)); else ng(new Error('read')); };
      fr.readAsDataURL(file);
    });
  }
  function upload() {
    var S = st, L = D(); if (!S || !S.docs || !L || S.docs.busy || S.docs.off) return;
    var dd = S.docs, rid = dd.rid, f = dd.file, dg = dgNow();
    if (!f) { dd.fmsg = { err: true, text: '付けるファイルを選んでください。' }; paint(); return; }
    var mime = String(f.type || '').toLowerCase();
    if (!EXT[mime]) { dd.fmsg = { err: true, text: '付けられるのは PDF・JPEG・PNG だけです。' }; paint(); return; }
    if (f.size > MAX_BYTES) { dd.fmsg = { err: true, text: 'ファイルが大きすぎます（1つ 10MB まで）。' }; paint(); return; }
    var kind = CARD_KIND[dd.kind] ? dd.kind : 'kaigo';
    dd.busy = true; dd.fmsg = { err: false, text: '付けています…' }; paint();
    readB64(f).then(function (b64) {
      if (st !== S || S.docs !== dd || dg !== dgNow()) return null;
      /* ファイル名は「証の種類_日付」に置き換える（元のファイル名に氏名が入っていても共通 DB へ送らない） */
      return L.res({ action: 'uploadFile', owner: rid, name: CARD_KIND[kind] + '_' + S.today + EXT[mime], mime: mime, kind: kind, title: CARD_KIND[kind], dataB64: b64 }, null, { liveOnly: true });
    }, function () { return { ok: false, error: 'ファイルを読めませんでした。選び直してください。' }; }).then(function (r) {
      if (r === null || st !== S || S.docs !== dd) return;
      dd.busy = false;
      if (r && r.ok === true) { dd.file = null; dd.fmsg = { err: false, text: '付けました。' }; loadDocs(); return; }
      dd.fmsg = { err: true, text: String(r && r.error || '付けられませんでした。もう一度押してください。') }; paint();
    }, function (e) {
      if (st !== S || S.docs !== dd) return;
      note('写しを付ける', e); dd.busy = false; dd.fmsg = { err: true, text: '付けられたか確かめられませんでした。一覧を確かめてください。' }; loadDocs();
    });
  }
  function openDoc(fid) {
    var S = st, L = D(); if (!S || !S.docs || !L) return;
    var rid = S.docs.rid, w = null;
    try { w = window.open('', '_blank'); } catch (e) { w = null; }
    Promise.resolve(L.open('res', rid, fid)).then(function (r) {
      if (!r || !r.ok || !r.blob) {
        try { if (w) w.close(); } catch (e) { /* そのまま */ }
        if (st === S && S.docs) { S.docs.fmsg = { err: true, text: String(r && r.error || '開けませんでした。もう一度押してください。') }; paint(); }
        return;
      }
      var url = URL.createObjectURL(r.blob);
      if (w) w.location.href = url;
      else if (st === S && S.docs) { S.docs.fmsg = { err: true, text: '新しいタブを開けませんでした。ブラウザのポップアップの許可を確かめてください。' }; paint(); }
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* そのまま */ } }, 300000);
    }, function (e) { note('写しを開く', e); try { if (w) w.close(); } catch (x) { /* そのまま */ } });
  }
  function removeDoc(fid) {
    var S = st, L = D(); if (!S || !S.docs || !L || S.docs.busy) return;
    var dd = S.docs, rid = dd.rid;
    confirmAsk('この写しを消します。消した写しは画面から元に戻せません。消しますか？').then(function (ok) {
      if (!ok || st !== S || S.docs !== dd) return null;
      dd.busy = true; dd.fmsg = { err: false, text: '消しています…' }; paint();
      return L.res({ action: 'removeFile', owner: rid, fid: fid }, null, { liveOnly: true });
    }).then(function (r) {
      if (r === null || r === undefined || st !== S || S.docs !== dd) return;
      dd.busy = false;
      if (r && r.ok === true) { dd.fmsg = { err: false, text: '消しました。' }; loadDocs(); return; }
      dd.fmsg = { err: true, text: String(r && r.error || '消せませんでした。もう一度押してください。') }; paint();
    }, function (e) { note('写しを消す', e); if (st === S && S.docs === dd) { dd.busy = false; dd.fmsg = { err: true, text: '消せたか確かめられませんでした。一覧を確かめてください。' }; loadDocs(); } });
  }

  /* ── 描く ── */
  function msgHtml(m) { return m && m.text ? '<p class="ins-msg' + (m.err ? ' err' : '') + '" role="' + (m.err ? 'alert' : 'status') + '">' + h(m.text) + '</p>' : ''; }
  function tag(b) { return C.BUCKET_LABEL[b] ? '<span class="ins-tag ins-' + h(b) + '">' + h(C.BUCKET_LABEL[b]) + '</span>' : ''; }
  function lineKind(x) {
    if (x.kind === 'iryo') return C.KIND_LABEL.iryo + (x.sub ? '（' + C.SUB_LABEL[x.sub] + '）' : '');
    return C.KIND_LABEL[x.kind];
  }
  function dueHtml(S) {
    var L = C.lines(C.items(S.people, S.rows, S.today));
    var c = C.counts(S.people, S.rows, S.today);
    var o = '<p class="ins-sub">期限切れ ' + c.over + '・30日以内 ' + c.d30 + '・60日以内 ' + c.d60 + '（認定の期限は入居者マスタの認定期間）。氏名を押すと、その方の証を直せます。</p>';
    o += '<div class="ins-tblw"><table class="ins-tbl"><thead><tr><th scope="col">氏名</th><th scope="col">居室</th><th scope="col">証</th><th scope="col">期限</th><th scope="col">あと／超過</th><th scope="col">確かめた日</th></tr></thead><tbody>';
    o += L.map(function (x) {
      var w = who(x.rid);
      return '<tr class="ins-r ins-r-' + h(x.bucket) + '"><td><button type="button" class="ins-who" data-ins-who="' + h(x.rid) + '">' + nameHtml(x.rid) + '</button></td>' +
        '<td>' + h(w.room) + '</td><td>' + h(lineKind(x)) + (x.mismatch ? '<br><span class="ins-warn">⚠ 入居者マスタの負担割合と違います</span>' : '') + '</td>' +
        '<td>' + (x.end ? h(md(x.end)) : '—') + '</td><td>' + tag(x.bucket) + (x.days != null && x.bucket !== 'na' ? ' ' + h(C.daysText(x.days)) : '') + '</td>' +
        '<td>' + (x.checkedOn ? h(md(x.checkedOn)) : '—') + '</td></tr>';
    }).join('');
    return o + '</tbody></table></div>';
  }
  function checkRow(id, label, f, k, extra) {
    return '<label class="ins-f" for="' + id + '"><span>' + label + '</span><input type="date" id="' + id + '" data-ins-f="' + k + '" value="' + h(f[extra || 'checkedOn'] || '') + '" max="' + h(st.today) + '"></label>';
  }
  function naRow(id, f, k) {
    return '<label class="ins-chk" for="' + id + '"><input type="checkbox" id="' + id + '" data-ins-f="' + k + '.na"' + (f.na ? ' checked' : '') + '> 対象外（この証が無い方）</label>';
  }
  function saveBtn(S, k) {
    return '<div class="ins-act"><button type="button" class="btn btn-pri" data-ins-save="' + k + '"' + (S.busy[k] ? ' disabled' : '') + '>' + h(CARD_KIND[k]) + 'を保存</button>' +
      (S.dirty[k] ? '<span class="ins-dirty">保存していない入力があります</span>' : '') + '</div>' + msgHtml(S.fmsg[k]);
  }
  function whoHtml(S) {
    var rid = S.who, it = C.items(S.people, S.rows, S.today).filter(function (x) { return x.rid === rid; })[0];
    var w = who(rid);
    var o = '<div class="ins-whohead"><h3 id="insWhoH" tabindex="-1" class="ins-h">' + nameHtml(rid) + (w.room ? '<span class="ins-room">居室 ' + h(w.room) + '</span>' : '') + '</h3>' +
      '<button type="button" class="btn btn-gray" id="insBack">← 一覧へ戻る</button></div>';
    if (!it) return o + '<p class="ins-msg err" role="alert">この方は在籍の一覧にいません。「読み直す」を押してください。</p>';
    var fk = S.forms.kaigo, ff = S.forms.futan, fi = S.forms.iryo;
    /* 介護保険の被保険者証（認定の期限は読むだけ） */
    o += '<section class="ins-card" aria-labelledby="insKH"><h4 id="insKH">介護保険の被保険者証</h4>' +
      '<p class="ins-sub">認定の期限: ' + (it.cert.end ? h(md(it.cert.end)) + ' ' + tag(it.cert.bucket) + ' ' + h(C.daysText(it.cert.days)) : '未登録') +
      '（入居者マスタの認定期間で直します）</p>' +
      '<div class="ins-grid">' + checkRow('insKC', '確かめた日', fk, 'kaigo.checkedOn') + naRow('insKN', fk, 'kaigo') + '</div>' + saveBtn(S, 'kaigo') + '</section>';
    /* 負担割合証（期を選ぶ・割合・確かめた日・対象外） */
    var ends = [C.termEnd(S.today), C.listTermEnd(S.today)];
    S.rows.forEach(function (r) { if (r.rid === rid && r.kind === 'futan' && ends.indexOf(r.validTo) < 0) ends.push(r.validTo); });
    ends.sort().reverse();
    o += '<section class="ins-card" aria-labelledby="insFH"><h4 id="insFH">負担割合証</h4>' +
      (it.futan.mismatch ? '<p class="ins-warn" role="status">⚠ 今の期の割合（' + h(it.futan.cur.rate) + '割）が入居者マスタの負担割合（' + h(it.copay) + '割）と違います。入居者マスタの編集画面で直してください（自動では直しません）。</p>' : '') +
      '<div class="ins-grid"><label class="ins-f" for="insFT"><span>期（いつまで）</span><select id="insFT" data-ins-f="futan.validTo">' +
      ends.map(function (e) { var y = C.ymd(e).y; return '<option value="' + h(e) + '"' + (ff.validTo === e ? ' selected' : '') + '>' + (y - 1) + '年8月〜' + y + '年7月31日まで</option>'; }).join('') + '</select></label>' +
      '<label class="ins-f" for="insFR"><span>負担の割合</span><select id="insFR" data-ins-f="futan.rate"><option value="">（選ぶ）</option>' +
      ['1', '2', '3'].map(function (v) { return '<option value="' + v + '"' + (ff.rate === v ? ' selected' : '') + '>' + v + '割</option>'; }).join('') + '</select></label>' +
      checkRow('insFC', '確かめた日', ff, 'futan.checkedOn') + naRow('insFN', ff, 'futan') + '</div>' + saveBtn(S, 'futan') + '</section>';
    /* 医療保険証・資格確認書 */
    o += '<section class="ins-card" aria-labelledby="insIH"><h4 id="insIH">医療保険証・資格確認書</h4><div class="ins-grid">' +
      '<label class="ins-f" for="insIS"><span>種類</span><select id="insIS" data-ins-f="iryo.sub"><option value="">（選ぶ）</option>' +
      C.SUBS.map(function (v) { return '<option value="' + v + '"' + (fi.sub === v ? ' selected' : '') + '>' + h(C.SUB_LABEL[v]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="ins-f" for="insIV"><span>期限（無ければ空）</span><input type="date" id="insIV" data-ins-f="iryo.validTo" value="' + h(fi.validTo || '') + '"></label>' +
      checkRow('insIC', '確かめた日', fi, 'iryo.checkedOn') + naRow('insIN', fi, 'iryo') + '</div>' + saveBtn(S, 'iryo') + '</section>';
    o += docsHtml(S);
    return o;
  }
  function docsHtml(S) {
    var dd = S.docs;
    var o = '<section class="ins-card" aria-labelledby="insDH"><h4 id="insDH">証の写し（PDF・JPEG・PNG）</h4>';
    if (!dd || dd.loading) return o + '<p class="ins-sub" role="status">読み込んでいます…</p></section>';
    if (dd.msg) o += '<p class="ins-msg' + (dd.off ? '' : ' err') + '" role="status">' + h(dd.msg) + '</p>';
    if (dd.off) return o + '</section>';
    o += dd.files.length ? '<ul class="ins-files">' + dd.files.map(function (f) {
      var k = CARD_KIND[f.kind] || '証';
      return '<li><span class="ins-fname">' + h(k) + '<span class="ins-room">' + h(md(String(f.addedAt || '').slice(0, 10))) + '</span></span>' +
        '<span class="ins-fbtn"><button type="button" class="btn btn-gray" data-ins-dopen="' + h(f.fid) + '">開く</button> ' +
        '<button type="button" class="btn btn-gray" data-ins-ddel="' + h(f.fid) + '"' + (dd.busy ? ' disabled' : '') + '>消す</button></span></li>';
    }).join('') + '</ul>' : '<p class="ins-sub">まだ写しはありません。</p>';
    o += '<div class="ins-grid"><label class="ins-f" for="insDK"><span>証の種類</span><select id="insDK" data-ins-dkind="1">' +
      Object.keys(CARD_KIND).map(function (k) { return '<option value="' + k + '"' + (dd.kind === k ? ' selected' : '') + '>' + h(CARD_KIND[k]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="ins-f" for="insDF"><span>ファイル</span><input type="file" id="insDF" data-ins-dfile="1" accept="application/pdf,image/jpeg,image/png"></label></div>' +
      '<div class="ins-act"><button type="button" class="btn btn-pri" id="insDUp"' + (dd.busy ? ' disabled' : '') + '>写しを付ける</button>' +
      (dd.file ? '<span class="ins-dirty">選んだファイルをまだ付けていません</span>' : '') + '</div>' + msgHtml(dd.fmsg);
    return o + '</section>';
  }
  function julyHtml(S) {
    var L = C.julyList(S.people, S.rows, S.today), sm = C.julySummary(L);
    var end = C.listTermEnd(S.today), y = C.ymd(end).y - 1;
    var o = '<p class="ins-sub"><strong>確かめ済み ' + sm.done + '／全 ' + sm.all + '</strong>（' + y + '年8月1日から ' + (y + 1) + '年7月31日までの負担割合証）。届いた証を見て、今回の割合と確かめた日を入れて保存します。</p>';
    L = L.slice().sort(function (a, b) { var ra = who(a.rid).room, rb = who(b.rid).room; return ra < rb ? -1 : ra > rb ? 1 : a.rid < b.rid ? -1 : a.rid > b.rid ? 1 : 0; });
    o += '<div class="ins-tblw"><table class="ins-tbl"><thead><tr><th scope="col">氏名</th><th scope="col">居室</th><th scope="col">前の割合</th><th scope="col">今回の割合</th><th scope="col">確かめた日</th><th scope="col">状態</th><th scope="col"><span class="ins-sr">保存</span></th></tr></thead><tbody>';
    o += L.map(function (x, i) {
      var j = julyDraft(S, x), w = who(x.rid), rid = h(x.rid), idr = 'insJR' + i, idc = 'insJC' + i;
      var state = x.done ? (x.na ? '確かめ済み（対象外）' : x.changed ? '⚠ 割合が変わった' : '確かめ済み') : 'まだ';
      return '<tr' + (x.changed ? ' class="ins-r-chg"' : '') + '><td>' + nameHtml(x.rid) + '</td><td>' + h(w.room) + '</td>' +
        '<td>' + (x.prev ? h(x.prev) + '割' + (x.prevFrom === 'master' ? '<span class="ins-room">（入居者マスタ）</span>' : '') : '—') + '</td>' +
        '<td><label class="ins-sr" for="' + idr + '">今回の割合</label><select id="' + idr + '" data-ins-jrate="' + rid + '"><option value="">（選ぶ）</option>' +
        ['1', '2', '3'].map(function (v) { return '<option value="' + v + '"' + (j.rate === v ? ' selected' : '') + '>' + v + '割</option>'; }).join('') +
        '<option value="na"' + (j.rate === 'na' ? ' selected' : '') + '>対象外</option></select></td>' +
        '<td><label class="ins-sr" for="' + idc + '">確かめた日</label><input type="date" id="' + idc + '" data-ins-jdate="' + rid + '" value="' + h(j.checkedOn) + '" max="' + h(S.today) + '"></td>' +
        '<td>' + h(state) + (j.dirty ? '<br><span class="ins-dirty">保存していません</span>' : '') + msgHtml(S.jmsg[x.rid]) + '</td>' +
        '<td><button type="button" class="btn btn-pri" data-ins-jsave="' + rid + '"' + (S.jbusy[x.rid] ? ' disabled' : '') + '>保存</button></td></tr>';
    }).join('');
    o += '</tbody></table></div>';
    o += '<div class="ins-notice"><label for="insNotice">請求の担当へ知らせる1行（写して渡してください）</label>' +
      '<textarea id="insNotice" readonly rows="4">' + h(noticeText(S)) + '</textarea>' +
      '<button type="button" class="btn btn-gray" id="insCopy">写す</button></div>';
    return o;
  }
  function paint() {
    var b = el('insBody'); if (!b || !st) return;
    var S = st, o = '';
    if (S.loading && !S.today) o += '<p class="ins-sub" role="status">読み込んでいます…</p>';
    if (S.msg) o += '<p class="ins-msg err" role="alert">' + h(S.msg) + '</p>';
    if (S.today && !S.msg) {
      var y = C.ymd(C.listTermEnd(S.today)).y - 1;
      o += '<div class="ins-tabs" role="tablist" aria-label="表示">' +
        '<button type="button" role="tab" class="ins-tab' + (S.tab === 'due' ? ' on' : '') + '" aria-selected="' + (S.tab === 'due') + '" data-ins-tab="due">期限の近い順</button>' +
        '<button type="button" role="tab" class="ins-tab' + (S.tab === 'july' ? ' on' : '') + '" aria-selected="' + (S.tab === 'july') + '" data-ins-tab="july">負担割合証の確かめ（' + y + '年8月から）</button></div>';
      if (S.loading) o += '<p class="ins-sub" role="status">読み直しています…</p>';
      if (!S.people.length) o += '<p class="ins-sub">在籍の方がいません。</p>';
      else if (S.tab === 'july') o += julyHtml(S);
      else if (S.who) o += whoHtml(S);
      else o += dueHtml(S);
    }
    b.innerHTML = o;
  }

  /* ── つなぐ ── */
  function setForm(key, v) {
    var S = st; if (!S) return;
    var p = key.split('.'), k = p[0], f = S.forms[k];
    if (!f || !p[1]) return;
    if (k === 'futan' && p[1] === 'validTo') {   // 期を変えたら、その期の行の値を読む（入力があれば確かめてから）
      var swap = function () { if (st !== S) return; S.forms.futan = formFrom(S, 'futan', v); S.dirty.futan = false; S.fmsg.futan = null; paint(); };
      if (S.dirty.futan) { confirmAsk('負担割合証の保存していない入力が消えます。期を変えますか？').then(function (ok) { if (ok) swap(); else paint(); }); return; }
      return swap();
    }
    f[p[1]] = v; S.dirty[k] = true;
  }
  function onInput(ev) {
    var t = ev.target; if (!t || !st || !t.getAttribute) return;
    var m = el('mIns'); if (!m || !m.contains(t)) return;
    var S = st, a;
    if ((a = t.getAttribute('data-ins-f'))) {
      var was = S.dirty[a.split('.')[0]];
      setForm(a, t.type === 'checkbox' ? !!t.checked : String(t.value || ''));
      if (ev.type === 'change' && !was && S.dirty[a.split('.')[0]]) paint();   // 「保存していない入力」の印を出す
      return;
    }
    if ((a = t.getAttribute('data-ins-jrate')) || (a = t.getAttribute('data-ins-jdate'))) {
      var x = C.julyList(S.people, S.rows, S.today).filter(function (y) { return y.rid === a; })[0];
      if (!x) return;
      var j = S.july[a] = julyDraft(S, x);
      if (t.hasAttribute('data-ins-jrate')) j.rate = String(t.value || ''); else j.checkedOn = String(t.value || '');
      var first = !j.dirty; j.dirty = true;
      if (ev.type === 'change' && first) paint();
      return;
    }
    if (t.hasAttribute('data-ins-dkind') && S.docs) { S.docs.kind = String(t.value || 'kaigo'); return; }
    if (t.hasAttribute('data-ins-dfile') && S.docs && ev.type === 'change') { S.docs.file = t.files && t.files[0] ? t.files[0] : null; S.docs.fmsg = null; paint(); }
  }
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#insClose,#insReload,#insBack,#insCopy,#insDUp,[data-ins-tab],[data-ins-who],[data-ins-save],[data-ins-jsave],[data-ins-dopen],[data-ins-ddel]') : null;
    if (!t || !st) return;
    if (t.id === 'insClose') return close(false);
    if (t.id === 'insReload') return load();
    if (t.id === 'insBack') return backToList();
    if (t.id === 'insCopy') return copyNotice();
    if (t.id === 'insDUp') return upload();
    if (t.hasAttribute('data-ins-tab')) { var v = t.getAttribute('data-ins-tab'); if (v === 'due' || v === 'july') { st.tab = v; paint(); } return; }
    if (t.hasAttribute('data-ins-who')) return openWho(t.getAttribute('data-ins-who'));
    if (t.hasAttribute('data-ins-save')) { var k = t.getAttribute('data-ins-save'); if (CARD_KIND[k]) saveCard(k); return; }
    if (t.hasAttribute('data-ins-jsave')) return saveJuly(t.getAttribute('data-ins-jsave'));
    if (t.hasAttribute('data-ins-dopen')) return openDoc(t.getAttribute('data-ins-dopen'));
    if (t.hasAttribute('data-ins-ddel')) return removeDoc(t.getAttribute('data-ins-ddel'));
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    var m = el('mIns'); if (!m || !m.classList.contains('on') || !ev.target || !m.contains(ev.target)) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(false);
  });
  /* 「戻る」: 画面の戻るの受け口は一覧の上の窓を閉じないので、この窓は自分で閉じる（入力がある時は確かめ、やめたら段を積み直す） */
  window.addEventListener('popstate', function () {
    if (!isOpen()) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(true);
  });
  /* 頁を離れる時: 保存していない入力があればブラウザの確かめを出す */
  window.addEventListener('beforeunload', function (ev) {
    if (!isOpen() || !dirtyAny(st)) return;
    try { ev.preventDefault(); ev.returnValue = ''; } catch (e) { /* そのまま */ }
  });

  if (window.RmLazy) window.RmLazy.mount('ins', { open: open, close: close, purge: purge });
})();
