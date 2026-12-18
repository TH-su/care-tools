/* accident-hy.js — 事故報告書の画面の「ヒヤリハット」（2026-12-08 本人指示・項目・文・位置は仮置き）
   現場の端末からも、いつ・どこで・種類・どうなりそうだったか・その場の対応を短く書く。保存先は共通 DB（統合 0187 の hy_*）だけ。
   ★2つの使い方:
     書く画面（field）… 現場の端末と accident-report.html?view=hiyari。ヒヤリを書く様式と「自分が書いたヒヤリ」だけを出す。
                        事故報告書・入居者の名簿・施設の期限の材料は1つも読まない（本体の画面は書く画面の時に事故報告書の部品を動かさない）。
                        一覧は hy_list の p_all を偽で呼ぶ（共通 DB も現場の役割には自分の分しか返さない＝二重）。
     確かめの欄（office）… 事務所PCの事故報告書の一覧の画面。全員のヒヤリ（今日から前の12か月の月初め〜今日）を読み、確かめ待ちを並べて
                        「確かめた」「取り消す」を押せる。確かめた分は月ごとの集計に事故と並べて出す（本体が AccHy.officeData() を calc に渡す）。
   ★端末に残すのは何も無い（書きかけ・一覧はメモリだけ・送れなかった時は画面に残して正直に断る・送信待ちの控えは作らない）。
   ★入居者の番号・氏名は扱わない。誰が書いたかは共通 DB がログインのアカウントで決める（画面は名乗りを送らない）。
   ★本体（accident-report.html）は window.AccHyHost に入口（db・today・toast・note・friendly・confirm・changed）を渡す。 */
(function () {
  'use strict';
  if (window.AccHy) return;
  var C = window.AccidentReportCalc;
  var H = function () { return window.AccHyHost || null; };
  var WAIT_MS = 20000;

  var st = {
    mode: '',            // 'field'（書く画面）か 'office'（確かめの欄）
    form: null,          // 書きかけ（メモリだけ）
    key: '',             // 送り直しにも同じものを使う印（入力を変えたら作り直す）
    busy: false,
    mine: null,          // 書く画面の「自分が書いたヒヤリ」（normHy の形）。null＝まだ読んでいない
    mineErr: '',
    office: { state: 'loading', rows: [], from: '' },   // 確かめの欄の材料（'loading'・'ok'・'ng'・'none'）
    mgen: 0,             // 自分の一覧の読み直しの番号（送るとは別・構造の検品 2026-12-08）
    ogen: 0,             // 確かめの欄の読み直しの番号
    acting: false,
    unsure: '',          // 届いたか分からないまま断った送信の印（直して送り直す前に、一覧で届いていないかを確かめる）
    off: false,          // 共通 DB にまだヒヤリの関数が無い（0187 を流す前）。様式の上に断りを出し「送る」を止める
    day: ''              // 様式の既定値を作った日（日をまたいだら作り直す）
  };

  function $(id) { return document.getElementById(id); }
  function esc(v) { return C.esc(v); }
  function note(where, e) { var h = H(); try { if (h && h.note) h.note('ヒヤリ:' + where, e); } catch (x) { /* 記録できなくても続ける */ } }
  function toast(m) { var h = H(); try { if (h && h.toast) h.toast(m); } catch (e) { note('知らせ', e); } }
  function today() { var h = H(); try { return h.today(); } catch (e) { return C.todayJST(); } }
  function friendly(e) {
    var h = H();
    if (noFn(e)) return 'ヒヤリハットはまだ使えません（データベースの準備待ち）。管理者に知らせてください。';
    // 書く画面（現場の人も使う）では、本体の「事務所・管理者のアカウントで…」の断りを出さない
    if (st.mode === 'field' && e && (e.code === '42501' || e.status === 401 || e.status === 403)) return 'ログインが切れたか、このアカウントでは書けません。ログインし直してください。';
    try { return h && h.friendly ? h.friendly(e) : 'うまくいきませんでした。もう一度試してください。'; } catch (x) { return 'うまくいきませんでした。もう一度試してください。'; }
  }
  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883' || c === 'PGRST205'; }
  function rpc(name, args) {
    var h = H();
    return Promise.resolve().then(function () { return h.db(); }).then(function (sb) {
      var late = new Promise(function (_, ng) { setTimeout(function () { ng({ message: 'timeout' }); }, WAIT_MS); });
      return Promise.race([Promise.resolve(sb.rpc(name, args)), late]);
    }).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  function newKey() {
    var a = new Uint8Array(8);
    try { window.crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 8; i++) a[i] = Math.floor(Math.random() * 256); }
    return 'hy-' + Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  var NG = { baddate: '日付は今日から' + C.HY_BACK + '日前までの間で入れてください。', badhour: '時刻は 0〜23 時から選んでください。',
    badplace: 'どこで（場所）を選び直してください。', badkind: '種類を選び直してください。', badwhat: 'どうなりそうだったかを確かめてください（400字まで）。',
    badact: 'その場の対応を確かめてください（400字まで）。', badinput: '送る形が今の仕組みと合いません。ページを読み込み直してください。',
    dup: '送る印がぶつかりました。もう一度「送る」を押してください。', notfound: 'このヒヤリは見つかりませんでした。読み直してください。',
    cancelled: 'このヒヤリはもう取り消されています。', checked: '事務所が確かめた後は取り消せません。事務所に伝えてください。' };
  function ngText(where, d) {
    if (d && d.conflict) return 'ほかの端末で変わっていました。読み直してから、もう一度押してください。';
    var c = d && typeof d.error === 'string' ? d.error : '';
    note(where, { message: 'ok:false ' + (c || 'no-error') });
    return NG[c] || 'うまくいきませんでした。もう一度試してください。';
  }

  /* ═══════════ 書く画面（現場の端末・?view=hiyari） ═══════════ */
  function hourNow() { try { return String(new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Tokyo' })).getHours()); } catch (e) { return ''; } }
  function chips(g) {
    return '<div class="chips" role="group" aria-label="' + esc(g === 'place' ? 'どこで' : '種類') + '">' + C.OPTS[g].opts.map(function (o) {
      var on = st.form[g].indexOf(o.id) >= 0;
      return '<button type="button" class="chip" data-hy-g="' + esc(g) + '" data-id="' + esc(o.id) + '" aria-pressed="' + on + '">' + esc(String(o.chip || o.label).replace(/\n/g, '')) + '</button>';
    }).join('') + '</div>';
  }
  function hourOpts() {
    var h = '<option value=""' + (st.form.h === '' ? ' selected' : '') + '>分からない</option>';
    for (var i = 0; i < 24; i++) h += '<option value="' + i + '"' + (st.form.h === String(i) ? ' selected' : '') + '>' + i + '時台</option>';
    return h;
  }
  function paintForm() {
    var box = $('a-hy-form'); if (!box) return;
    var t = today();
    box.innerHTML =
      '<div class="hy-row"><div class="hy-f"><label class="lb" for="a-hy-d">いつ（日付）</label><input type="date" id="a-hy-d" value="' + esc(st.form.d) + '" min="' + esc(C.addDays(t, -C.HY_BACK)) + '" max="' + esc(t) + '"></div>' +
      '<div class="hy-f"><label class="lb" for="a-hy-h">何時ごろ</label><select id="a-hy-h">' + hourOpts() + '</select></div></div>' +
      '<div class="hy-f"><span class="lb" id="a-hy-pl">どこで（いくつでも）</span>' + chips('place') + '</div>' +
      '<div class="hy-f"><span class="lb" id="a-hy-kl">種類（事故になっていたら何だったか・いくつでも）</span>' + chips('kind') + '</div>' +
      '<div class="hy-f"><label class="lb" for="a-hy-what">どうなりそうだったか</label><textarea id="a-hy-what" maxlength="' + C.HY_TEXT + '" rows="3" placeholder="例：立ち上がる時にふらついて、転びそうになった"></textarea></div>' +
      '<div class="hy-f"><label class="lb" for="a-hy-act">その場の対応</label><textarea id="a-hy-act" maxlength="' + C.HY_TEXT + '" rows="3" placeholder="例：支えて座ってもらい、けががないことを確かめた"></textarea></div>' +
      '<p class="sub hy-note">氏名・居室の番号は書かないでください（集計には場所・時間帯・種類の数だけを使います）。</p>' +
      (st.off ? '<p class="due-ng">ヒヤリハットはまだ使えません（データベースの準備待ち）。管理者に知らせてください。</p>' : '') +
      '<p class="msg" id="a-hy-msg" role="alert"></p>' +
      '<div class="hy-send"><button type="button" class="btn pri" data-hy-act="send" id="a-hy-send"' + (st.off ? ' disabled' : '') + '>送る</button><span class="state" id="a-hy-state" role="status" aria-live="polite"></span></div>';
    $('a-hy-what').value = st.form.what; $('a-hy-act').value = st.form.act;
    st.day = t;
  }
  /* 日をまたいで開いたままの端末: 書きかけが無ければ既定値（今日・今の時）を作り直し、あれば日付の選べる範囲だけを今日に合わせる */
  function refreshDay() {
    if (st.mode !== 'field' || !st.form || st.busy) return;
    var t = today(); if (!st.day || st.day === t) return;
    if (!dirty()) { st.form = C.blankHy(t, hourNow()); st.key = ''; paintForm(); return; }
    var d = $('a-hy-d'); if (d) { d.min = C.addDays(t, -C.HY_BACK); d.max = t; }
    st.day = t;
  }
  function lockForm(on) {
    var box = $('a-hy-form'); if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('input,select,textarea,button[data-hy-g]'), function (el) { el.disabled = on; });
  }
  function setMsg(t) { var m = $('a-hy-msg'); if (m) m.textContent = t || ''; }
  function touched() { st.key = ''; }
  function dirty() {
    if (st.mode !== 'field' || !st.form) return false;
    return !!(C.hyText(st.form.what) || C.hyText(st.form.act) || st.form.place.length || st.form.kind.length);
  }
  function send() {
    if (st.busy || st.acting || st.off || !st.form) return;
    refreshDay();
    var errs = C.checkHy(st.form, today());
    if (errs.length) { setMsg(errs.join(' ')); return; }
    /* 前の送信が届いたか分からないまま文を直した時は、新しい印で送る前に一覧を読み、先の分が届いていれば止めて知らせる（2件にしない・反証レビュー 2026-12-08） */
    if (st.unsure && st.unsure !== st.key) {
      var prevKey = st.unsure;
      st.busy = true; lockForm(true);
      return loadMine().then(function () {
        st.busy = false; lockForm(false);
        if ((st.mine || []).some(function (r) { return r.k === prevKey; })) {
          st.unsure = '';
          setMsg('先に送った分は届いていました（下の「自分が書いたヒヤリ」にあります）。同じヒヤリなら、この書きかけは送らずに、直す所は事務所に伝えてください。別のヒヤリなら、もう一度「送る」を押してください。');
          return;
        }
        st.unsure = '';
        return send();
      });
    }
    if (!st.key) st.key = newKey();
    st.busy = true; setMsg('');
    lockForm(true);   // 送っている間は欄も止める（送った後に白紙へ戻す時、送る間に直した分を黙って消さない・反証レビュー 2026-12-08）
    var b = $('a-hy-send'); if (b) b.disabled = true;
    var s = $('a-hy-state'); if (s) s.textContent = '送っています…';
    // 送った結果は一覧の読み直しの番号で捨てない（反証レビュー 2026-12-08）
    var key = st.key;
    var sent = function () {
      st.form = C.blankHy(today(), hourNow()); st.key = '';
      paintForm();
      toast('送りました。事務所が確かめます');
      return loadMine();
    };
    return rpc('hy_add', { p: C.hyPayload(st.form, key) }).then(function (d) {
      if (!d || d.ok !== true) { setMsg(ngText('送る', d)); if (d && d.error === 'dup') st.key = ''; return; }
      return sent();
    }, function (e) {
      note('送る', e);
      if (noFn(e)) { st.off = true; paintForm(); return; }
      // 時間切れ・通信切れでも届いていることがある。自分の一覧に同じ印があれば送れたとみなす（二重に書かせない・構造の検品 2026-12-08）
      return loadMine().then(function () {
        if (key && (st.mine || []).some(function (r) { return r.k === key; })) { st.unsure = ''; return sent(); }
        st.unsure = key;
        setMsg(friendly(e) + '（書いた文は消えていません）');
      });
    }).then(function () {
      st.busy = false; lockForm(false);
      var b2 = $('a-hy-send'); if (b2) b2.disabled = !!st.off;
      var s2 = $('a-hy-state'); if (s2) s2.textContent = '';
    });
  }
  function loadMine() {
    var my = ++st.mgen, t = today();
    st.mineErr = ''; if (st.mine === null) paintMine();
    return rpc('hy_list', { p_from: C.addDays(t, -C.HY_BACK), p_to: t, p_all: false }).then(function (d) {
      if (my !== st.mgen) return;
      if (!d || d.ok !== true) throw { message: 'ok:false' };
      st.mine = C.hyRows(d.rows);
      if (st.off) { st.off = false; paintForm(); }
    }, function (e) { throw e; }).catch(function (e) {
      if (my !== st.mgen) return;
      note('自分の一覧', e); st.mineErr = friendly(e); if (st.mine === null) st.mine = [];
      if (noFn(e) && !st.off) { st.off = true; paintForm(); }
    }).then(function () { if (my === st.mgen) paintMine(); });
  }
  function rowHtml(r, office) {
    var tag = r.status === 'checked' ? '<span class="tag final">確かめ済み</span>' : '<span class="tag">確かめ待ち</span>';
    var btns = '';
    if (office) {
      if (r.status === 'open') btns += '<button type="button" class="btn sm" data-hy-act="check" data-id="' + esc(r.id) + '">確かめた</button>';
      btns += '<button type="button" class="btn sm quiet warn" data-hy-act="cancel" data-id="' + esc(r.id) + '">取り消す</button>';
    } else if (r.status === 'open') btns += '<button type="button" class="btn sm quiet warn" data-hy-act="cancel" data-id="' + esc(r.id) + '">取り消す</button>';
    return '<li class="hy-item"><div class="hy-hd"><span class="dt">' + esc(C.mdw(r.d) + '・' + C.hyHourText(r.h)) + '</span>' + tag +
      (office && r.who ? '<span class="hy-who">' + esc('書いた人 ' + r.who) + '</span>' : '') + '</div>' +
      '<p class="hy-meta">' + esc('どこで：' + (C.hyLabels(r.place, 'place') || '—') + '　種類：' + (C.hyLabels(r.kind, 'kind') || '—')) + '</p>' +
      '<p class="hy-txt">' + esc('どうなりそうだったか：' + r.what) + '</p>' +
      (r.act ? '<p class="hy-txt">' + esc('その場の対応：' + r.act) + '</p>' : '') +
      (btns ? '<div class="hy-btns">' + btns + '</div>' : '') + '</li>';
  }
  function paintMine() {
    var box = $('a-hy-mine'); if (!box) return;
    if (st.mine === null) { box.innerHTML = '<p class="empty">読み込んでいます…</p>'; return; }
    var h = st.mineErr ? '<div class="due-ngrow"><p class="due-ng">' + esc(st.mineErr) + '</p><button type="button" class="btn sm" data-hy-act="reload-mine">読み直す</button></div>' : '';
    h += st.mine.length ? '<ul class="hy-list">' + st.mine.map(function (r) { return rowHtml(r, false); }).join('') + '</ul>'
      : (st.mineErr ? '' : '<p class="empty">この' + C.HY_BACK + '日の間に、あなたが書いたヒヤリはありません。</p>');
    box.innerHTML = h;
  }
  function startField() {
    st.mode = 'field';
    st.form = C.blankHy(today(), hourNow());
    var sec = $('a-hy'); if (sec) sec.hidden = false;
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') refreshDay(); });
    paintForm(); paintMine(); loadMine();
  }

  /* ═══════════ 確かめの欄（事務所PCの一覧の画面） ═══════════ */
  function loadOffice() {
    var my = ++st.ogen, t = today(), from = C.hyFrom(t);
    st.mode = 'office';
    if (st.office.state !== 'ok') { st.office = { state: 'loading', rows: [], from: from }; paintOffice(); }
    return rpc('hy_list', { p_from: from, p_to: t, p_all: true }).then(function (d) {
      if (my !== st.ogen) return;
      if (!d || d.ok !== true) throw { message: 'ok:false' };
      // 現場のログインで事故報告書を開いた時（0231・2026-12-18 から現場も開ける）は、確かめの一覧を出さない（確かめは事務所の仕事のまま）
      if (d.can_check !== true || d.all !== true) { st.office = { state: 'field', rows: [], from: from }; return; }
      st.office = { state: 'ok', rows: C.hyRows(d.rows), from: from };
    }).catch(function (e) {
      if (my !== st.ogen) return;
      note('確かめの一覧', e);
      // 前に読めていた分は残す（読み直しに失敗しただけで集計から消さない・構造の検品 2026-12-08）
      if (st.office.state === 'ok' && !noFn(e)) { st.office = { state: 'ok', rows: st.office.rows, from: st.office.from, err: friendly(e) }; return; }
      st.office = { state: noFn(e) ? 'none' : 'ng', rows: [], from: from, msg: friendly(e) };
    }).then(function () { if (my === st.ogen) { paintOffice(); var h = H(); try { if (h && h.changed) h.changed(); } catch (e) { note('描き直し', e); } } });
  }
  function paintOffice() {
    var box = $('a-hy-office'); if (!box) return;
    var O = st.office, h = '';
    var sec = box.closest ? box.closest('section') : null;
    if (sec) sec.hidden = O.state === 'field';
    if (O.state === 'field') { box.textContent = ''; return; }
    if (O.state === 'loading') h = '<p class="empty">読み込んでいます…</p>';
    else if (O.state === 'none') h = '<p class="due-none">' + esc(O.msg || 'ヒヤリハットはまだ使えません（データベースの準備待ち）。') + '</p>';
    else if (O.state !== 'ok') h = '<div class="due-ngrow"><p class="due-ng">' + esc('ヒヤリハットを読めませんでした。' + (O.msg ? O.msg : '')) + '</p><button type="button" class="btn sm" data-hy-act="reload-office">読み直す</button></div>';
    else {
      var open = O.rows.filter(function (r) { return r.status === 'open'; });
      var since = C.addDays(today(), -C.HY_BACK);
      var done = O.rows.filter(function (r) { return r.status === 'checked' && r.d >= since; });
      if (O.err) h += '<div class="due-ngrow"><p class="due-ng">' + esc('読み直せませんでした（前に読んだ分を出しています）。' + O.err) + '</p><button type="button" class="btn sm" data-hy-act="reload-office">読み直す</button></div>';
      h += open.length ? '<p class="sub">' + esc('確かめ待ち ' + open.length + '件（確かめた分を月ごとの集計に数えます）') + '</p><ul class="hy-list">' + open.map(function (r) { return rowHtml(r, true); }).join('') + '</ul>'
        : '<p class="due-none">確かめ待ちのヒヤリはありません。</p>';
      // 間違えて確かめた分・氏名が書かれていた分を引っ込められるように、確かめた分も畳んで並べる（構造の検品 2026-12-08）
      if (done.length) h += '<details class="hy-done"><summary>' + esc('確かめた分（この' + C.HY_BACK + '日・' + done.length + '件）') + '</summary><ul class="hy-list">' + done.map(function (r) { return rowHtml(r, true); }).join('') + '</ul></details>';
    }
    box.innerHTML = h;
  }
  function findRow(id) {
    var list = st.mode === 'office' ? st.office.rows : (st.mine || []), x = null;
    list.forEach(function (r) { if (r.id === id) x = r; });
    return x;
  }
  function act(kind, id) {
    var r = findRow(id); if (!r || st.acting || st.busy) return;
    var h = H();
    var lock = function (on) { Array.prototype.forEach.call(document.querySelectorAll('button[data-hy-act="check"],button[data-hy-act="cancel"]'), function (b) { b.disabled = on; }); };
    var ask = kind === 'check' ? Promise.resolve(true)
      : h.confirm(st.mode === 'office' ? 'このヒヤリを取り消しますか？（集計に数えなくなります。記録は消さずに残ります）' : 'このヒヤリを取り消しますか？（事務所が確かめる前だけ取り消せます）');
    ask.then(function (ok) {
      if (!ok || st.acting || st.busy) return;   // 窓が重なった時の2回目は送らない
      st.acting = true; lock(true);
      var call = kind === 'check' ? rpc('hy_check', { p_id: r.id, p_rev: r.rev, p: {} }) : rpc('hy_cancel', { p_id: r.id, p_rev: r.rev });
      return call.then(function (d) {
        if (!d || d.ok !== true) { toast(ngText(kind === 'check' ? '確かめ' : '取り消し', d)); return; }
        toast(kind === 'check' ? '確かめました（集計に数えます）' : '取り消しました');
      }, function (e) { note(kind, e); toast(friendly(e)); }).then(function () {
        st.acting = false; lock(false);
        return st.mode === 'office' ? loadOffice() : loadMine();
      });
    });
  }

  /* ═══════════ 押す・書く ═══════════ */
  document.addEventListener('click', function (ev) {
    if (!st.mode) return;
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-hy-g],[data-hy-act]') : null; if (!t) return;
    var g = t.getAttribute('data-hy-g');
    if (g && st.mode === 'field' && st.form) {
      ev.preventDefault();
      var id = t.getAttribute('data-id'), arr = st.form[g], i = arr.indexOf(id);
      if (i >= 0) arr.splice(i, 1); else arr.push(id);
      t.setAttribute('aria-pressed', String(i < 0)); touched();
      return;
    }
    var a = t.getAttribute('data-hy-act');
    if (a === 'send') return send();
    if (a === 'reload-mine') return loadMine();
    if (a === 'reload-office') return loadOffice();
    if (a === 'check' || a === 'cancel') return act(a, t.getAttribute('data-id'));
  });
  function onInput(ev) {
    if (st.mode !== 'field' || !st.form) return;
    var t = ev.target; if (!t || !t.id) return;
    if (t.id === 'a-hy-d') { st.form.d = t.value; touched(); }
    else if (t.id === 'a-hy-h') { st.form.h = t.value; touched(); }
    else if (t.id === 'a-hy-what') { st.form.what = t.value; touched(); }
    else if (t.id === 'a-hy-act') { st.form.act = t.value; touched(); }
  }
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);

  window.AccHy = {
    startField: startField,
    loadOffice: loadOffice,
    dirty: dirty,
    /* 書きかけを捨てる（見出しのリンクで「捨てて移る」を選んだ時だけ。移る前の beforeunload で二度聞かない） */
    discard: function () { if (st.mode === 'field' && st.form) { st.form = C.blankHy(today(), hourNow()); st.key = ''; } },
    /* 集計へ渡す材料（calc の monthStats の opts.hy）。読めていない時は state だけ */
    officeData: function () { var O = st.office; return O.state === 'ok' ? { state: 'ok', rows: O.rows.slice(), from: O.from } : { state: O.state }; }
  };
})();
