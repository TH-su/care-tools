/* kintai-self-ext.js — 自分の勤怠（kintai-self.html）の「予定と打刻（外の支援）」（本人指示 2026-12-31・care-backend 統合 0289）
 *   外（在宅・ほかの施設）へ支援に行く職員が、週間計画から出る自分の担当の予定を、時間の盤面（カレンダー）で見て、押して打刻する。
 *   ・使えるのは、事務所が勤怠管理の「外の支援の担当」で担当の利用者を決めた職員だけ（データベースが on で返す。ほかの人にはメニューに出さない）
 *   ・「打刻」を押すと、その支援の開始の時刻が出勤・終了の時刻が退勤として入る。時刻はデータベースが持つ予定の値で、端末の時計は送らない
 *   ・枠を押すと内容（区分と支援内容）が開く。長押しで枠を動かす（日時の変更）・下の端で長さを変える。動かした後は必ず確かめの窓を通す
 *   ・変えるのはその日のその予定だけ（週間計画の元の計画は変えない）。変更は事務所の勤怠管理に前後と理由つきで届く
 *   ・利用者の名前は姓だけ（担当の中に同じ姓の方がいる時は名の1文字目まで）。データベースがその形で返す
 *   ・中身はメモリだけで、閉じる・2分さわらない・登録を外す時に kintai-self.js の lock から reset で捨てる。端末に何も残さない
 *   ・画面に入れる文は全部 textContent（HTML の代入を使わない）。位置は CSSOM（style の属性は書かない＝CSP）。console を使わない
 *   ・古い受け口（op を知らず形の違いで断る）の時はメニューに出さない
 *   通しの試験は check/kintai_ext_e2e.mjs。文と位置は仮置き
 */
(function (root) {
  'use strict';
  var C = root.KintaiExtCalc;
  var $ = function (id) { return document.getElementById(id); };
  var WAIT = 20000, AGAIN = 1500, HOUR_PX = 88, PRESS_MS = 450, SLOP = 10, BACK = 7, SPAN = 21;
  var callFn = null, authFn = null, doneFn = null, gen = 0, data = null, loadedAt = 0, busy = false;
  var cool = 0;   /* 打刻できた直後に、同じ場所へ続けて当たった指で別の予定を打刻しないための間（ミリ秒の時計） */
  var viewStart = null, viewDays = 1, moved = false, sheet = null, drag = null, press = null, addCid = null, loadSeq = 0, tick = null, skipClick = false, firstPaint = true;
  var mode = 'list';   /* 上の切り替え: list＝今日の予定の一覧 / cal＝カレンダー（端末には残さない・開くたびに一覧から） */

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
  function btn(cls, text, fn) { var b = el('button', cls, text); b.type = 'button'; if (fn) b.addEventListener('click', fn); return b; }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function box() { return $('ext-box'); }
  function menuBtn() { return $('t-ext'); }
  function uuid() {
    try { if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID(); } catch (e) { /* 古い端末は下で作る */ }
    var b = new Uint8Array(16); root.crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function jstToday() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); }
  function clock() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }
  /* 読んだ時の「今」から、過ぎた分だけ進めた今の分（日をまたいだら 1440 で止め、次の読み直しに任せる） */
  function nowMin() { return data ? Math.min(1440, data.now_min + Math.floor((clock() - loadedAt) / 60000)) : 0; }

  var refocus = null;
  function closeSheet() {
    var s = $('ext-sheet'); if (s && s.parentNode) s.parentNode.removeChild(s);
    document.documentElement.classList.remove('xs-open');
    var back = sheet && sheet.from; sheet = null;
    /* 窓を閉じた後に盤面を描き直すと、開いた元の枠は作り直される。描き直しの後に同じ枠（無ければ「足す」のボタン）へ焦点を戻すための控え */
    refocus = back ? { key: back.getAttribute && back.getAttribute('data-key') } : null;
    /* 控えはすぐ後の描き直しの分だけ（後の描き直しで、ほかの所を押した人の焦点を動かさない） */
    if (refocus) root.setTimeout(function () { refocus = null; }, 0);
    if (back && back.isConnected) { try { back.focus(); } catch (e) { /* 戻せない時はそのまま */ } }
  }
  function endDrag() {
    unbind();
    if (press && press.timer) clearTimeout(press.timer);
    press = null;
    if (drag && drag.raf) root.cancelAnimationFrame(drag.raf);
    drag = null;
  }
  function reset() {
    gen++; callFn = null; authFn = null; doneFn = null; data = null; busy = false; cool = 0; viewStart = null; viewDays = 1; moved = false; addCid = null; firstPaint = true; mode = 'list';
    endDrag(); closeSheet();
    if (tick) { clearInterval(tick); tick = null; }
    var b = box(); if (b) clear(b);
    var m = menuBtn(); if (m) m.hidden = true;
  }
  /* 20秒で待つのをやめる（返事が無いまま押せなくなるのを防ぐ） */
  function ask(op, payload) {
    var tm = null;
    return Promise.race([callFn(op, payload), new Promise(function (res) { tm = setTimeout(function () { res({ ok: false, error: 'net' }); }, WAIT); })])
      .then(function (r) { clearTimeout(tm); return r; });
  }
  function wait(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  /* 送り直しても二重にならない操作は、応答だけ落ちた時のために同じ中身でもう1回だけ送る */
  async function ask2(op, payload, my) {
    var r = await ask(op, payload);
    if (my !== gen) return null;
    if (r && r.ok !== true && (r.error === 'net' || r.error === 'server')) {
      await wait(AGAIN); if (my !== gen) return null;
      r = await ask(op, payload); if (my !== gen) return null;
    }
    return r;
  }
  function good(r) {
    return !!r && r.ok === true && r.on === true && C.okDate(r.today) && typeof r.now_min === 'number' && Array.isArray(r.res) && Array.isArray(r.slots);
  }
  function take(r) {
    data = { today: r.today, now_min: r.now_min, from: r.from, to: r.to, slots: C.clean(r.slots),
      res: r.res.filter(function (x) { return x && typeof x.id === 'string' && typeof x.name === 'string'; }) };
    loadedAt = clock();
  }
  function fetchCal(from) { return ask('ext_cal', { from: C.addDays(from, -BACK), days: SPAN }); }

  /* 開いた時に呼ばれる: 使える人かを聞き、使える人にだけメニューのボタンを出す。onDone は打刻が変わった後に呼ぶ（タイムカードの控えを捨てる） */
  async function start(call, auth, onDone) {
    reset();
    if (!C) return;
    callFn = call; authFn = auth; doneFn = onDone;
    var my = gen, guess = jstToday(), r = await fetchCal(guess);
    if (my !== gen) return;
    if (r && r.ok !== true && r.error === 'net') { await wait(AGAIN); if (my !== gen) return; r = await fetchCal(guess); if (my !== gen) return; }
    if (!good(r)) return;
    take(r); viewStart = r.today;
    var m = menuBtn(); if (m) m.hidden = false;
  }
  function say(text, kind) { var m = $('ext-msg'); if (!m) return; m.textContent = text || ''; m.hidden = !text; m.className = 'msg ' + (kind || 'ng'); }
  function sheetSay(text, kind) { var m = $('ext-smsg'); if (!m) { say(text, kind); return; } m.textContent = text || ''; m.hidden = !text; m.className = 'msg ' + (kind || 'ng'); }
  function inRange() { return !!data && C.addDays(viewStart, 0) >= data.from && C.addDays(viewStart, viewDays - 1) <= data.to; }

  /* 画面を開いた時・日を移った時に読む。keep が真の時は、今の絵を残したまま読み直す */
  async function load(keep) {
    var b = box(); if (!b || !callFn) return;
    if (!viewStart) viewStart = data ? data.today : jstToday();
    var my = gen;
    if (!tick) tick = setInterval(function () { if (data && !sheet && !drag && !busy && b.offsetParent !== null) paint(); }, 60000);
    if (data && inRange()) paint();
    else if (!keep) { clear(b); b.appendChild(el('p', 'help', '読んでいます…')); }
    var seq = ++loadSeq, r = await fetchCal(viewStart);
    if (my !== gen || seq !== loadSeq) return;   /* 後から出した読み込みがある時は、古い答えを捨てる（続けて日を移った時・打刻の前に出た答え） */
    if (r && r.ok === true && r.on === false) { gone('担当の利用者がいなくなったため、予定と打刻は使えなくなりました。事務所へお尋ねください。'); return; }
    if (!good(r)) {
      if (authFn && authFn(r)) return;
      if (data && inRange()) { paint(); say(C.errText(r && r.error === 'net' ? 'net' : r && r.error)); return; }
      clear(b); b.appendChild(el('p', 'msg ng', '予定を読めませんでした。電波の良い所で、もう一度お試しください。'));
      b.appendChild(btn('btn wide', '読み直す', function () { load(); }));
      return;
    }
    take(r);
    if (!moved && viewStart !== r.today && firstPaint) viewStart = r.today;
    if (!sheet && !drag) paint();
  }

  /* 使えなくなった時: 中身を捨ててメニューのボタンを隠し、箱に理由を1行残す（白い画面にしない） */
  function gone(text) {
    reset();
    var b = box(); if (b) b.appendChild(el('p', 'msg ng', text));
  }
  /* 終わりの欄: 24:00 は時刻の欄に入らないので 0:00 で出し、0:00 と入れた終わりは 24:00 と読む */
  function endVal(m) { return m >= 1440 ? '00:00' : C.hm2(m); }
  function endOf(v) { var z = C.parseHm(v); return z === 0 ? 1440 : z; }
  function nameOf(id) { var i, a = data ? data.res : []; for (i = 0; i < a.length; i++) if (a[i].id === id) return a[i].name; return '（担当の利用者）'; }
  function find(key) { var i, a = data ? data.slots : []; for (i = 0; i < a.length; i++) if (C.keyOf(a[i]) === key) return a[i]; return null; }
  /* 受け口が返した1行で、手元の一覧を置き換える（同じ行・同じ元の予定の古い行を外してから足す） */
  function put(row) {
    if (!data || !C.okSlot(row)) return;
    data.slots = data.slots.filter(function (x) {
      return !(row.id && x.id === row.id) && !(row.ev && x.res === row.res && x.ev === row.ev && x.pd === row.pd);
    });
    data.slots.push(row);
  }
  function fail(r, inSheet) {
    if (authFn && authFn(r)) return;
    var e = r && r.ok !== true ? r.error : 'server';
    (inSheet ? sheetSay : say)(C.errText(e));
    if (e === 'notfound' || e === 'conflict') { if (r && r.row) put(r.row); closeSheet(); load(true).then(function () { say(C.errText(e)); }); }
    /* 日付・時刻で断られた時は、画面が古い（0時をまたいだ等）ので読み直す */
    if (e === 'pastday' || e === 'notyet' || e === 'future') { closeSheet(); load(true).then(function () { say(C.errText(e)); }); }
    if (e === 'noperm') gone(C.errText(e));
  }
  function lockBtns(on) {
    busy = on;
    var b = box(), s = $('ext-sheet');
    [b, s].forEach(function (n) { if (n) Array.prototype.forEach.call(n.querySelectorAll('button, input, select'), function (x) { x.disabled = on; }); });
  }

  /* ── 打刻（1回押すだけ）── */
  async function punch(x, inSheet) {
    if (busy || !callFn || !data) return;
    if (!inSheet && clock() < cool) return;
    var why = C.canDone(x, data.today, nowMin());
    if (why) { (inSheet ? sheetSay : say)(C.errText(why)); return; }
    lockBtns(true); say(''); (inSheet ? sheetSay : say)('送っています…', 'warn');
    var my = gen, r = await ask2('ext_done', C.refOf(x), my);
    if (my !== gen) return;
    lockBtns(false);
    if (!r || r.ok !== true || !C.okSlot(r.row)) { fail(r, inSheet); return; }
    cool = clock() + 900;
    put(r.row); closeSheet(); paint(); say(nameOf(r.row.res) + ' ' + C.doneText(r.row, r.dup === true), 'ok');
    if (doneFn) doneFn();
    load(true);
  }
  /* ── 変える・足す・中止・戻す・直す・取り消す ── */
  async function send(op, payload, okText, punched) {
    if (busy || !callFn || !data) return;
    lockBtns(true); say(''); sheetSay('送っています…', 'warn');
    /* 取り消す・元へ戻す・版つきの変更は、届いていた時の送り直しが断り（まだ打刻していません 等）になるので自動では送り直さない */
    var once = op === 'ext_undo' || op === 'ext_reset' || (op === 'ext_move' && payload && payload.rev != null);
    var my = gen, r = once ? await ask(op, payload) : await ask2(op, payload, my);
    if (my !== gen) return;
    lockBtns(false);
    if (!r || r.ok !== true) {
      if (op === 'ext_add' && r && (r.error === 'clientid' || r.error === 'conflict')) addCid = null;
      if (once && r && (r.error === 'net' || r.error === 'server')) {
        closeSheet();
        load(true).then(function () { if (my === gen) say('できたか確かめられませんでした。予定を読み直しました。今の表示を確かめてから、必要な時はもう一度行ってください。', 'warn'); });
        return;
      }
      fail(r, true); return;
    }
    if (op === 'ext_add') addCid = null;
    if (r.row) put(r.row);
    closeSheet(); paint(); say(okText, 'ok');
    if (punched && doneFn) doneFn();
    load(true);
  }

  /* ── 窓（下から出る1枚）── */
  function openSheet(title, from) {
    closeSheet();
    var back = el('div', 'xs-back'); back.id = 'ext-sheet';
    var s = el('div', 'xs'); s.setAttribute('role', 'dialog'); s.setAttribute('aria-modal', 'true'); s.setAttribute('aria-labelledby', 'ext-st');
    var h = el('h2', 'xs-t', title); h.id = 'ext-st'; h.tabIndex = -1;
    s.appendChild(h);
    back.appendChild(s);
    back.addEventListener('click', function (e) { if (e.target === back && !busy) closeSheet(); });
    back.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !busy) { e.preventDefault(); closeSheet(); return; }
      if (e.key !== 'Tab') return;
      var f = s.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="-1"]');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    document.body.appendChild(back);
    document.documentElement.classList.add('xs-open');
    sheet = { from: from || null };
    return s;
  }
  function sheetEnd(s, focusEl) {
    var m = el('div', 'msg'); m.id = 'ext-smsg'; m.setAttribute('role', 'alert'); m.hidden = true; s.appendChild(m);
    s.appendChild(btn('btn sub wide', '閉じる', function () { if (!busy) closeSheet(); }));
    try { (focusEl || $('ext-st')).focus(); } catch (e) { /* 当てられない端末はそのまま */ }
  }
  function row2(s, k, v, cls) { var d = el('div', 'xs-row'); d.appendChild(el('span', 'xs-k', k)); d.appendChild(el('span', 'xs-v' + (cls ? ' ' + cls : ''), v)); s.appendChild(d); return d; }
  function field(s, label, input, id) {
    var f = el('div', 'fld'), l = el('label', null, label); l.setAttribute('for', id); input.id = id;
    f.appendChild(l); f.appendChild(input); s.appendChild(f); return input;
  }
  function inp(type, value, max) { var i = el('input'); i.type = type; if (value != null) i.value = value; if (max) i.maxLength = max; i.autocomplete = 'off'; return i; }
  function catSel(cur) {
    var s = el('select'), list = [''].concat(C.CATS);
    if (cur && list.indexOf(cur) < 0) list.push(cur);
    list.forEach(function (c) { var o = el('option', null, c || '（区分なし）'); o.value = c; s.appendChild(o); });
    s.value = cur || '';
    return s;
  }

  /* 枠を押した時: 内容（区分と支援内容）と、できる操作 */
  function openView(x, from) {
    var s = openSheet(nameOf(x.res) + ' 様', from), why = C.canDone(x, data.today, nowMin());
    row2(s, '日時', C.dayLabel(x.d) + ' ' + C.range(x.s, x.e) + '（' + C.dur(x.e - x.s) + '）');
    row2(s, '内容', C.what(x), 'xs-what');
    row2(s, '状態', C.stateText(x) + (x.st === 'done' ? '（出勤 ' + C.hm(x.s) + '・退勤 ' + C.hm(x.e) + '）' : ''));
    var pt = C.planText(x); if (pt) s.appendChild(el('p', 'help', pt));
    if (x.why) row2(s, '理由', x.why);
    if (x.lk) s.appendChild(el('p', 'msg warn', C.errText('locked')));
    else if (x.st === 'plan') {
      var b = btn('btn pri wide vs-big', 'この予定どおりに打刻する', function () { punch(x, true); });
      b.id = 'ext-do'; s.appendChild(b);
      if (why) { b.disabled = true; b.setAttribute('aria-describedby', 'ext-why'); var p = el('p', 'help', C.errText(why)); p.id = 'ext-why'; s.appendChild(p); }
      else s.appendChild(el('p', 'help', '押すと、出勤 ' + C.hm(x.s) + '・退勤 ' + C.hm(x.e) + ' が入ります。'));
      s.appendChild(btn('btn sub wide', '日時・内容を変える', function () { openEdit(x, null, from); }));
      s.appendChild(btn('btn sub wide', 'この日の支援を中止にする', function () { openSkip(x, from); }));
      if (x.id && (x.mv || !x.ev)) s.appendChild(btn('btn link wide', x.ev ? '元の予定へ戻す' : '足した支援を消す', function () { doReset(x); }));
    } else if (x.st === 'skip') {
      s.appendChild(btn('btn sub wide', '元の予定へ戻す（中止をやめる）', function () { doReset(x); }));
    } else {
      s.appendChild(btn('btn sub wide', '打刻の時間を直す', function () { openFix(x, from); }));
      s.appendChild(btn('btn link wide', '打刻を取り消す', function () {
        if (!root.confirm('この支援の打刻（出勤 ' + C.hm(x.s) + '・退勤 ' + C.hm(x.e) + '）を取り消しますか？' + (x.d < data.today ? '\n前の日の予定は、取り消すと、ここからは打刻し直せません。' : ''))) return;
        send('ext_undo', { id: x.id }, '打刻を取り消しました。', true);
      }));
    }
    sheetEnd(s);
  }
  function doReset(x) {
    if (!root.confirm(x.ev ? 'この日の変更をやめて、元の予定へ戻しますか？' : '足した支援を消しますか？')) return;
    send('ext_reset', { id: x.id }, x.ev ? '元の予定へ戻しました。' : '足した支援を消しました。', false);
  }
  /* 日時・内容を変える。to があれば、枠を動かした先の日時を入れて開く */
  function openEdit(x, to, from) {
    var s = openSheet(nameOf(x.res) + ' 様の予定を変える', from);
    s.appendChild(el('p', 'help', to ? '動かした先の日時を入れてあります。よければ「この内容で変える」を押してください。' : 'この日のこの予定だけを変えます（毎週の予定は変わりません）。'));
    var fd = field(s, '日付', inp('date', to ? to.d : x.d), 'ext-f-d');
    var fs = field(s, '始まり', inp('time', C.hm2(to ? to.s : x.s)), 'ext-f-s'); fs.step = 300;
    var fe = field(s, '終わり', inp('time', endVal(to ? to.e : x.e)), 'ext-f-e'); fe.step = 300;
    var fc = field(s, '区分', catSel(x.cat), 'ext-f-c');
    var ft = field(s, '支援の内容', inp('text', x.detail || '', 200), 'ext-f-t');
    var fr = field(s, '変える理由（事務所に伝わります）', inp('text', '', 200), 'ext-f-r');
    s.appendChild(el('p', 'help', '内容と理由には、氏名・病名を書かないでください。'));
    s.appendChild(btn('btn pri wide', 'この内容で変える', function () {
      var a = C.parseHm(fs.value), z = endOf(fe.value), bad = C.checkEdit(fd.value, a, z, data.today);
      if (bad) { sheetSay(C.errText(bad)); return; }
      var p = C.refOf(x); p.date = fd.value; p.start_min = a; p.end_min = z; p.cat = fc.value || null; p.detail = ft.value.trim() || null; p.reason = fr.value.trim() || null;
      if (x.id) p.rev = x.rev;
      send('ext_move', p, '予定を変えました（事務所に伝わります）。', false);
    }));
    sheetEnd(s, to ? null : fd);
  }
  function openSkip(x, from) {
    var s = openSheet(nameOf(x.res) + ' 様の支援を中止にする', from);
    s.appendChild(el('p', 'help', C.dayLabel(x.d) + ' ' + C.range(x.s, x.e) + ' の支援を、この日だけ中止にします（毎週の予定は変わりません）。'));
    var fr = field(s, '中止の理由（事務所に伝わります）', inp('text', '', 200), 'ext-f-r');
    s.appendChild(el('p', 'help', '理由には、氏名・病名を書かないでください。'));
    s.appendChild(btn('btn pri wide', '中止にする', function () {
      var p = C.refOf(x); p.reason = fr.value.trim() || null;
      send('ext_skip', p, '中止にしました（事務所に伝わります）。', false);
    }));
    sheetEnd(s, fr);
  }
  function openFix(x, from) {
    var s = openSheet(nameOf(x.res) + ' 様の打刻の時間を直す', from);
    s.appendChild(el('p', 'help', C.dayLabel(x.d) + ' の打刻（出勤 ' + C.hm(x.s) + '・退勤 ' + C.hm(x.e) + '）を、実際の時間に直します。前の打刻は取り消しの印が付き、記録に残ります。'));
    var fs = field(s, '始まり（出勤）', inp('time', C.hm2(x.s)), 'ext-f-s'); fs.step = 300;
    var fe = field(s, '終わり（退勤）', inp('time', endVal(x.e)), 'ext-f-e'); fe.step = 300;
    var fr = field(s, '直す理由（事務所に伝わります）', inp('text', '', 200), 'ext-f-r');
    s.appendChild(btn('btn pri wide', 'この時間に直す', function () {
      var a = C.parseHm(fs.value), z = endOf(fe.value), bad = C.checkEdit(x.d, a, z, null);
      if (bad) { sheetSay(C.errText(bad)); return; }
      send('ext_fix', { id: x.id, start_min: a, end_min: z, reason: fr.value.trim() || null }, '出勤 ' + C.hm(a) + '・退勤 ' + C.hm(z) + ' に直しました。', true);
    }));
    sheetEnd(s, fs);
  }
  function openAdd(from) {
    var on = data.res.filter(function (x) { return x.on === true; });
    var s = openSheet('予定に無い支援を足す', from);
    if (!on.length) { s.appendChild(el('p', 'msg warn', '担当の利用者がいません。事務所に確かめてください。')); sheetEnd(s); return; }
    var sel = el('select'); on.forEach(function (r) { var o = el('option', null, r.name + ' 様'); o.value = r.id; sel.appendChild(o); });
    field(s, '利用者', sel, 'ext-f-res');
    var st = Math.min(1380, Math.ceil(nowMin() / 60) * 60);
    var fd = field(s, '日付', inp('date', mode === 'list' ? data.today : viewStart), 'ext-f-d');
    var fs = field(s, '始まり', inp('time', C.hm2(st)), 'ext-f-s'); fs.step = 300;
    var fe = field(s, '終わり', inp('time', endVal(st + 60)), 'ext-f-e'); fe.step = 300;
    var fc = field(s, '区分', catSel(''), 'ext-f-c');
    var ft = field(s, '支援の内容', inp('text', '', 200), 'ext-f-t');
    var fr = field(s, '足す理由（事務所に伝わります）', inp('text', '', 200), 'ext-f-r');
    s.appendChild(el('p', 'help', '内容と理由には、氏名・病名を書かないでください。'));
    addCid = uuid();   /* 窓を開くたびに新しい印（同じ窓の送り直しだけが同じ印＝別の支援に前の印を使い回さない） */
    s.appendChild(btn('btn pri wide', 'この支援を足す', function () {
      var a = C.parseHm(fs.value), z = endOf(fe.value), bad = C.checkEdit(fd.value, a, z, data.today);
      if (bad) { sheetSay(C.errText(bad)); return; }
      if (!addCid) addCid = uuid();
      send('ext_add', { res: sel.value, date: fd.value, start_min: a, end_min: z, cat: fc.value || null, detail: ft.value.trim() || null,
        reason: fr.value.trim() || null, client_id: addCid }, '支援を足しました（事務所に伝わります）。', false);
    }));
    sheetEnd(s, sel);
  }

  /* ── 盤面 ── */
  /* 一覧とカレンダーの切り替え。一覧は今日の予定を出すので、今日を読んでいない時（遠くの日を見ていた時）は今日へ戻して読み直す */
  function setMode(m) {
    if (busy || drag || sheet || !data || mode === m) return;
    mode = m; firstPaint = true; refocus = { vid: 'ext-v-' + m };
    /* 手元の予定が今日を含まない時（遠くの日を見ていた・日を移した読み込みの途中）は、今日へ戻して読み直す */
    if (m === 'list' && (data.today < data.from || data.today > data.to || !inRange())) { viewStart = data.today; moved = false; load(); return; }
    paint();
  }
  function go(n) { viewStart = n === 0 ? data.today : C.addDays(viewStart, n); moved = n !== 0; firstPaint = true; load(); }
  function pxOf(min, h) { return (min - h.from * 60) * HOUR_PX / 60; }
  function slotEl(it, h, wide) {
    var x = it.slot, b = el('button', 'xg-s st-' + x.st + (x.mv && x.st === 'plan' ? ' mv' : '') + (wide ? '' : ' nar'));
    b.type = 'button'; b.dataset.key = C.keyOf(x);
    b.style.top = pxOf(it.top, h) + 'px'; b.style.height = (it.len * HOUR_PX / 60) + 'px';
    b.style.left = (it.col * 100 / it.cols) + '%'; b.style.width = (100 / it.cols) + '%';
    var who = nameOf(x.res);
    b.appendChild(el('span', 'xg-l1', wide ? C.range(x.s, x.e) + '　' + who : C.hm(x.s) + ' ' + who));
    var tagged = x.st !== 'plan' || x.mv;
    /* 幅の狭い列の短い枠は2行しか入らないので、状態の札がある時は区分を出さず札を見せる（区分と内容は押すと窓に出る） */
    if (wide || !tagged || it.len > 45) b.appendChild(el('span', 'xg-l2', wide ? C.what(x) : (x.cat || '')));
    if (tagged) b.appendChild(el('span', 'xg-tag', C.stateText(x)));
    b.setAttribute('aria-label', C.dayLabel(x.d) + ' ' + C.range(x.s, x.e) + ' ' + who + ' 様 ' + C.what(x) + ' ' + C.stateText(x));
    b.addEventListener('click', function () { if (skipClick) { skipClick = false; return; } if (!busy) openView(x, b); });
    if (x.st === 'plan' && !x.lk) {
      b.addEventListener('pointerdown', function (e) { pressStart(e, x, b, 'move'); });
      b.addEventListener('contextmenu', function (e) { e.preventDefault(); });
      if (x.e - x.s >= 45 && wide) {
        var g = el('span', 'xg-grip'); g.setAttribute('aria-hidden', 'true');
        g.addEventListener('pointerdown', function (e) { e.stopPropagation(); pressStart(e, x, b, 'size'); });
        b.appendChild(g);
      }
    }
    return b;
  }
  function paint() {
    var b = box(); if (!b || !data) return;
    var keepMsg = $('ext-msg'), kt = keepMsg && !keepMsg.hidden ? [keepMsg.textContent, keepMsg.className] : null;
    /* 描き直す前に焦点があった枠（読み直しの描き直しでも焦点を失わないため） */
    var ae0 = document.activeElement, held = ae0 && b.contains(ae0) ? { key: ae0.getAttribute('data-key'), add: ae0.id === 'ext-add', vid: /^ext-v-/.test(ae0.id) ? ae0.id : null } : null;
    if (held && !held.key && !held.add && !held.vid) held = null;
    clear(b);
    var dates = C.days(viewStart, viewDays), nm = nowMin();
    var m = el('div', 'msg'); m.id = 'ext-msg'; m.setAttribute('role', 'status'); m.hidden = true; b.appendChild(m);
    if (kt) { m.textContent = kt[0]; m.className = kt[1]; m.hidden = false; }

    /* 上の切り替え: 一覧（今日の予定と打刻）とカレンダー（時間の盤面）のどちらかだけを出す（本人指示 2026-12-31） */
    var vs = el('div', 'seg xv-seg'); vs.setAttribute('role', 'group'); vs.setAttribute('aria-label', '表示の切り替え');
    [['list', '一覧'], ['cal', 'カレンダー']].forEach(function (v) {
      var vb = btn('btn', v[1], function () { setMode(v[0]); });
      vb.id = 'ext-v-' + v[0]; vb.setAttribute('aria-pressed', String(mode === v[0])); vs.appendChild(vb);
    });
    b.appendChild(vs);

    /* 一覧: 今日の予定を始まりの順に。打刻できるのは、今日の、終わりの時刻を過ぎた予定だけ（当日だけ・本人指示 2026-12-31） */
    var tl = C.todayList(data.slots, data.today), rd = C.ready(data.slots, data.today, nm), sec = el('section', 'xr');
    sec.id = 'ext-list'; sec.hidden = mode !== 'list';
    var bar = el('h2', 'bar', '今日　' + C.dayLabel(data.today) + 'の予定 ' + tl.length + '件');
    sec.appendChild(bar);
    sec.appendChild(el('p', 'xr-n', '打刻できる予定 ' + rd.length + '件'));
    if (!tl.length) sec.appendChild(el('p', 'help xr-none', '今日の予定はありません。'));
    tl.forEach(function (x) {
      var r = el('div', 'xr-row'), t = el('button', 'xr-txt'), wt = C.waitText(x, data.today, nm);
      t.type = 'button'; t.setAttribute('data-key', C.keyOf(x));
      t.appendChild(el('span', 'xr-when', C.range(x.s, x.e) + '　' + nameOf(x.res) + ' 様'));
      t.setAttribute('aria-label', '今日 ' + C.range(x.s, x.e) + ' ' + nameOf(x.res) + ' 様 ' + C.what(x) + ' ' + C.stateText(x));
      t.appendChild(el('span', 'xr-what', C.what(x)));
      t.addEventListener('click', function () { if (!busy) openView(x, t); });
      r.appendChild(t);
      if (wt === null) {
        var p = btn('btn pri xr-do', '打刻', function () { punch(x, false); });
        p.setAttribute('aria-label', '今日 ' + C.range(x.s, x.e) + ' ' + nameOf(x.res) + ' 様を打刻');
        r.appendChild(p);
      } else r.appendChild(el('span', 'xr-st' + (x.st === 'done' ? ' done' : ''), wt));
      sec.appendChild(r);
    });
    sec.appendChild(el('p', 'help', '予定の打刻は、その支援の当日だけです（支援の終わりの時刻を過ぎると「打刻」が出ます）。押し忘れた時は、事務所に伝えてください。'));
    b.appendChild(sec);

    var cal = el('div', 'xc'); cal.id = 'ext-cal'; cal.hidden = mode !== 'cal';
    b.appendChild(cal);
    var b0 = b; b = cal;
    /* 日の移動と、見る日数 */
    var nav = el('div', 'xn');
    var pv = btn('btn sub xn-b', '＜', function () { go(-viewDays); }); pv.setAttribute('aria-label', '前へ');
    var nx = btn('btn sub xn-b', '＞', function () { go(viewDays); }); nx.setAttribute('aria-label', '次へ');
    var td = btn('btn sub', '今日', function () { go(0); });
    var lab = el('p', 'xn-l', viewDays === 1 ? C.dayLabel(viewStart) + (viewStart === data.today ? '・今日' : '') : C.dayLabel(dates[0]) + '〜' + C.dayLabel(dates[dates.length - 1]));
    lab.setAttribute('aria-live', 'polite');
    nav.appendChild(pv); nav.appendChild(td); nav.appendChild(nx); nav.appendChild(lab);
    b.appendChild(nav);
    var seg = el('div', 'seg xn-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', '見る日数');
    [1, 3, 7].forEach(function (n) {
      var s = btn('btn sm', n + '日', function () { viewDays = n; firstPaint = true; load(); });
      s.setAttribute('aria-pressed', String(viewDays === n)); seg.appendChild(s);
    });
    b.appendChild(seg);

    /* 時間の盤面 */
    var h = C.hours(data.slots, dates), grid = el('div', 'xg d' + viewDays); grid.id = 'ext-grid';
    if (viewDays > 1) {
      var head = el('div', 'xg-h'); head.appendChild(el('span', 'xg-gut'));
      dates.forEach(function (d) { head.appendChild(el('span', 'xg-dh' + (d === data.today ? ' today' : ''), Number(d.slice(8, 10)) + '（' + '日月火水木金土'.charAt(C.wd(d)) + '）')); });
      grid.appendChild(head);
    }
    var body = el('div', 'xg-b'); body.style.height = ((h.to - h.from) * HOUR_PX) + 'px';
    var gut = el('div', 'xg-gut'), i;
    for (i = h.from; i < h.to; i++) { var hl = el('span', 'xg-hr', i + ':00'); hl.style.top = ((i - h.from) * HOUR_PX) + 'px'; gut.appendChild(hl); }
    body.appendChild(gut);
    var first = null;
    dates.forEach(function (d) {
      var col = el('div', 'xg-c' + (d === data.today ? ' today' : '')); col.dataset.date = d;
      for (i = h.from + 1; i < h.to; i++) { var ln = el('span', 'xg-ln'); ln.style.top = ((i - h.from) * HOUR_PX) + 'px'; col.appendChild(ln); }
      C.layout(data.slots, d).forEach(function (it) { var s = slotEl(it, h, viewDays === 1); col.appendChild(s); if (!first) first = s; });
      if (d === data.today && nm >= h.from * 60 && nm <= h.to * 60) {
        var now = el('span', 'xg-now'); now.style.top = pxOf(nm, h) + 'px'; now.setAttribute('aria-hidden', 'true'); col.appendChild(now);
      }
      body.appendChild(col);
    });
    grid.appendChild(body); b.appendChild(grid);
    b.appendChild(el('p', 'help', '枠を押すと、内容（区分と支援の内容）が開きます。枠を長押しして動かすと日時を変えられ、枠の下の端を引くと長さを変えられます。変えた内容は事務所に伝わります。'));
    grid.addEventListener('touchmove', function (e) { if (drag) e.preventDefault(); }, { passive: false });
    if (!dates.some(function (d) { return C.layout(data.slots, d).length > 0; })) b.insertBefore(el('p', 'help xg-none', 'この' + (viewDays === 1 ? '日' : '期間') + 'の予定はありません。'), grid);

    var addBtn = btn('btn sub wide', '予定に無い支援を足す', function (e) { if (!busy) openAdd(e.currentTarget); });
    b = b0;
    addBtn.id = 'ext-add'; b.appendChild(addBtn);
    b.appendChild(el('p', 'help', '「打刻」を押すと、その支援の始まりの時刻が出勤、終わりの時刻が退勤として入ります。実際の時間が違った時は、枠を押して「打刻の時間を直す」で直せます。'));
    /* カレンダーを開いた初めの1回、最初の枠が画面の下に隠れている時だけ、見える所まで送る（上の切り替えは見せたままにする） */
    if (firstPaint && mode === 'cal' && first && first.scrollIntoView && first.getBoundingClientRect().top > (root.innerHeight || 0) - 120) { try { first.scrollIntoView({ block: 'nearest' }); } catch (e) { /* 古い端末はそのまま */ } }
    firstPaint = false;
    /* 窓を閉じた直後・読み直しの描き直しで焦点が消えた時だけ戻す（窓が開いている間・ほかの所に焦点がある時は動かさない） */
    var want = refocus || held; refocus = null;
    if (want && !sheet) {
      var ae = document.activeElement;
      if (!ae || ae === document.body || !ae.isConnected) {
        var to = want.key ? Array.prototype.filter.call(b.querySelectorAll(mode === 'list' ? '#ext-list [data-key]' : '#ext-cal [data-key]'), function (n) { return n.getAttribute('data-key') === want.key; })[0] : null;
        if (!to && want.vid) to = $(want.vid);
        try { (to || addBtn).focus({ preventScroll: !to || !!want.vid }); } catch (e) { /* 戻せない時はそのまま */ }
      }
    }
  }

  /* ── 長押しで動かす・下の端で長さを変える ── */
  function pressStart(e, x, node, mode) {
    if (busy || drag || sheet || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (press && press.timer) clearTimeout(press.timer);
    if (e.pointerId == null) return;
    press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, timer: null };
    var begin = function () {
      if (!press) return;
      press.timer = null;
      drag = { id: e.pointerId, slot: x, node: node, mode: mode, y0: press.y0, s: x.s, e: x.e, d: x.d, lastY: press.y0, lastX: press.x0, raf: null, scroll0: root.pageYOffset };
      node.classList.add('drag');
      try { if (root.navigator && root.navigator.vibrate) root.navigator.vibrate(15); } catch (err2) { /* 震えない端末はそのまま */ }
      showDrag();
    };
    if (mode === 'size') begin(); else press.timer = setTimeout(begin, PRESS_MS);
    /* 枠をほかの日の列へ移すと枠が指をつかめなくなるので、動きは文書の全体で聞く */
    unbind();
    document.addEventListener('pointermove', onMove, true);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onCancel, true);
  }
  function unbind() { document.removeEventListener('pointermove', onMove, true); document.removeEventListener('pointerup', onUp, true); document.removeEventListener('pointercancel', onCancel, true); }
  function showDrag() {
    var l1 = drag.node.querySelector('.xg-l1');
    if (l1) l1.textContent = C.range(drag.s, drag.e) + (drag.d !== drag.slot.d ? '　' + C.dayLabel(drag.d) : '');
  }
  function onMove(e) {
    if (press && press.timer && (Math.abs(e.clientX - press.x0) > SLOP || Math.abs(e.clientY - press.y0) > SLOP)) { clearTimeout(press.timer); press = null; unbind(); return; }
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    drag.lastY = e.clientY; drag.lastX = e.clientX;
    applyDrag();
    if (!drag.raf) drag.raf = root.requestAnimationFrame(edgeScroll);
  }
  function applyDrag() {
    var x = drag.slot, dy = (drag.lastY - drag.y0) + (root.pageYOffset - drag.scroll0), dm = dy * 60 / HOUR_PX, r;
    if (drag.mode === 'size') { r = C.resized(x, x.e + dm); drag.e = r.e; drag.node.style.height = (Math.max(r.e - r.s, C.MIN_SHOW) * HOUR_PX / 60) + 'px'; }
    else {
      r = C.moved(x, x.s + dm); drag.s = r.s; drag.e = r.e;
      var cols = document.querySelectorAll('#ext-grid .xg-c'), i, rc, col = null;
      for (i = 0; i < cols.length; i++) { rc = cols[i].getBoundingClientRect(); if (drag.lastX >= rc.left && drag.lastX < rc.right) col = cols[i]; }
      if (col && col.dataset.date !== drag.d) { drag.d = col.dataset.date; col.appendChild(drag.node); drag.node.style.left = '0'; drag.node.style.width = '100%'; }
      var h = C.hours(data.slots, C.days(viewStart, viewDays));
      drag.node.style.top = pxOf(r.s, h) + 'px';
    }
    showDrag();
  }
  /* 画面の上下の端に寄せたら、盤面を送る */
  function edgeScroll() {
    if (!drag) return;
    drag.raf = null;
    var vh = root.innerHeight, y = drag.lastY, step = y < 90 ? -10 : y > vh - 70 ? 10 : 0;
    if (step) { root.scrollBy(0, step); applyDrag(); drag.raf = root.requestAnimationFrame(edgeScroll); }
  }
  function onUp(e) {
    unbind();
    if (press && press.timer) { clearTimeout(press.timer); press = null; return; }   /* 短く押しただけ: click が内容を開く */
    press = null;
    if (!drag) return;
    var d = drag; endDrag(); skipClick = true; setTimeout(function () { skipClick = false; }, 400);
    if (d.s === d.slot.s && d.e === d.slot.e && d.d === d.slot.d) { paint(); return; }
    paint();
    openEdit(d.slot, { d: d.d, s: d.s, e: d.e }, document.querySelector('#ext-grid .xg-s[data-key="' + C.keyOf(d.slot).replace(/["\\]/g, '\\$&') + '"]'));
    if (C.overlaps(data.slots, d.d, d.s, d.e, C.keyOf(d.slot))) sheetSay('動かした先は、ほかの予定と時間が重なっています。よければそのまま変えられます。', 'warn');
  }
  function onCancel() { unbind(); var had = !!drag; endDrag(); if (had) paint(); }

  root.KintaiSelfExt = { start: start, reset: reset, load: load };
})(typeof window !== 'undefined' ? window : this);
