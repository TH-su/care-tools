/*
 * haken-job.js — 採用管理の「求人の下書き」: 派遣の枠から組んだ条件の案を選び、決まった型で求人票の下書きの文を作る（本人指示 2026-12-31）
 * ════════════════════════════════════════════════════════════════
 * 使い方（ats.html）: SUHakenJob.mount(入れ物, { rpc: 口を呼ぶ関数 })。採用管理の画面が、管理者＋2段階認証を確かめた後に、タブを開いた時だけ読む。
 * ★文は画面の中の決まった型（haken-calc.js の jobText）で組むだけ。外部の AI へ送らない・求人サイトへ送らない。出すのは人（［写す］はクリップボードへ写すだけ）。
 *   下書き・時給・枠はメモリだけで、端末・共通 DB に残さない。URL から読むのは案の記号（haken）と、もとにする期間（ym）だけ。
 * 試験は check/unit/haken_page_test.js・check/haken_e2e.mjs
 */
(function () {
  'use strict';
  if (window.SUHakenJob) return;
  var st = null;   /* 開いている間の状態 { el, rpc, data, base, id, f, text, edited, msg } */

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function note(where, e) { try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('保存・同期の失敗', e, 'hakenjob:' + where); } catch (x) { /* 記録できなくても止めない */ } }
  function todayYm() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7); }
  function C() { return window.HakenCalc; }
  function $(id) { return document.getElementById(id); }
  function fac(kind, key) { try { var o = window.SUFacility && window.SUFacility.office(kind); return String((o && o[key]) || ''); } catch (e) { return ''; } }
  function fromUrl() {
    var q = new URLSearchParams(location.search), h = q.get('haken') || '', ym = q.get('ym') || '';
    return { id: /^[ABC]$/.test(h) ? h : '', base: /^(20\d\d-(0[1-9]|1[0-2])|r3|r6)$/.test(ym) ? ym : '' };
  }

  function mount(el, o) {
    if (st && st.el === el && el.firstChild) return;   /* タブを行き来しても、直した下書きを捨てない */
    var u = fromUrl();
    st = { el: el, rpc: o.rpc, data: null, base: u.base, id: u.id, f: { title: '介護職員（パート）', place: '', lo: '', hi: '', note: '' }, text: '', edited: false, msg: null };
    if (!el.getAttribute('data-hkj')) {
      el.setAttribute('data-hkj', '1');
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('input', onInput);
    }
    load();
  }
  function head(body) { st.el.innerHTML = '<h2>求人の下書き</h2><div class="hks">' + body + '</div>'; }
  function load() {
    var my = st, ym = todayYm(), K = C(), from = K.addYm(ym, -5);
    if (/^20/.test(my.base) && my.base < from && my.base >= K.addYm(ym, -10)) from = my.base;   /* 前の月から選んだ時は、その月まで読む */
    head('<p role="status">派遣の枠を読んでいます…</p>');
    my.rpc('haken_slots_get', { p_from: from, p_to: K.addYm(ym, 1) }).then(function (r) {
      if (my !== st) return;
      var d = K.read(r);
      if (!d) throw new Error('shape');
      my.data = d;
      var list = K.bases(d, ym);
      if (!list.some(function (b) { return b.id === my.base; })) { my.base = K.baseDefault(list, ym); my.id = ''; }
      pick(my.id); paint();
    }).then(null, function (e) {
      if (my !== st) return;
      var c = String((e && e.code) || '');
      if (c !== 'PGRST202' && c !== '42883') note('読み込み', e);
      head('<p class="hks-msg hks-ng" role="alert">' + (c === 'PGRST202' || c === '42883' ? '求人の下書きはまだ使えません（データベースの更新が必要です）。' : '派遣の枠を読み込めませんでした。通信を確かめて、もう一度お試しください。') + '</p><p><button type="button" class="hks-btn" data-hkj="reload">読み直す</button></p>');
    });
  }
  function baseNow() { return C().bases(st.data, todayYm()).filter(function (b) { return b.id === st.base; })[0] || null; }
  function plans() { var b = baseNow(); return b ? C().plans(st.data, b.yms) : []; }
  /* 案を選んだら、時給と勤務地を初めの値に入れる（時給は今の求人、無ければ近隣の下と上） */
  function pick(id) {
    var l = plans(), p = l.filter(function (x) { return x.id === id; })[0] || l[0] || null;
    st.id = p ? p.id : '';
    st.text = ''; st.edited = false;
    if (!p) return;
    st.f.lo = p.wage.job != null ? p.wage.job : (p.wage.lo == null ? '' : p.wage.lo);
    st.f.hi = p.wage.job != null ? '' : (p.wage.hi == null ? '' : p.wage.hi);
    var kind = p.offices.indexOf('facility') >= 0 ? '施設' : p.offices.indexOf('visit') >= 0 ? '訪問' : '通所';
    st.f.place = fac(kind, 'address');
    st.f.title = p.needQual ? '介護職員・訪問介護員（パート）' : '介護職員（パート）';
  }
  function planNow() { return plans().filter(function (p) { return p.id === st.id; })[0] || null; }
  function labels() { return { facility: fac('施設', 'name'), visit: fac('訪問', 'name'), day: fac('通所', 'name') }; }
  function wageOf(s) { s = String(s).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/[,，\s円]/g, ''); return /^\d{1,5}$/.test(s) && +s > 0 && +s <= 20000 ? +s : null; }

  function paint() {
    var K = C(), l = K.bases(st.data, todayYm()), ps = plans(), p = planNow();
    var h = '<p>派遣で埋めている枠から組んだ条件を選び、求人票の下書きを作ります。求人サイトへは送りません。中身を確かめて、出すのは人が行います。</p>';
    h += '<div class="hks-bar">' + (l.length ? '<label class="hks-f">もとにする期間<select id="hkj-base">' + l.map(function (b) { return '<option value="' + esc(b.id) + '"' + (b.id === st.base ? ' selected' : '') + '>' + esc(b.label) + '（派遣 ' + esc(b.n) + '回）</option>'; }).join('') + '</select></label>' : '') +
      '<a class="hks-btn" href="shift-analyzer.html#hakenSlots">派遣の枠の表と費用の差を見る</a></div>';
    if (!p) { head(h + '<p class="hks-msg">この期間には、2日以上まとまって置き換えられる派遣の枠がありません。期間を変えてください。</p>'); return; }
    h += '<div class="hks-jobs"><div class="hks-left"><div role="radiogroup" aria-label="求人の条件の案" class="hks-left">' + ps.map(function (x) {
      return '<label class="hks-pick"><input type="radio" name="hkj-plan" value="' + esc(x.id) + '"' + (x.id === p.id ? ' checked' : '') + '><span><b>案' + esc(x.id) + '：週' + x.days.length + '日・' + esc(x.offices.map(function (o) { return K.OFFICE_LABEL[o]; }).join('・')) + '</b><br>' + esc(K.daysText(x.days)) + '<br>' + (x.needQual ? '初任者研修以上' : '資格は問わない') + '</span></label>';
    }).join('') + '</div>' +
      '<label class="hks-f">募集職種<input type="text" id="hkj-title" maxlength="60" value="' + esc(st.f.title) + '"></label>' +
      '<div class="hks-bar"><label class="hks-f">時給の下（円）<input type="text" inputmode="numeric" class="hks-num" id="hkj-lo" value="' + esc(st.f.lo) + '"></label><label class="hks-f">時給の上（円・空でもよい）<input type="text" inputmode="numeric" class="hks-num" id="hkj-hi" value="' + esc(st.f.hi) + '"></label></div>' +
      '<label class="hks-f">勤務地<input type="text" id="hkj-place" maxlength="120" value="' + esc(st.f.place) + '"></label>' +
      '<label class="hks-f">ひとこと（空でもよい）<input type="text" id="hkj-note" maxlength="200" value="' + esc(st.f.note) + '"></label>' +
      '<p><button type="button" class="hks-btn hks-pri" data-hkj="make">この条件で求人の下書きを作る</button></p></div>' +
      '<div><label class="hks-f" for="hkj-text">下書き（ここで直せます）</label><textarea id="hkj-text" spellcheck="false" placeholder="左の条件を確かめて「この条件で求人の下書きを作る」を押すと、ここに文が出ます。">' + esc(st.text) + '</textarea>' +
      '<div id="hkj-chk">' + checkHtml() + '</div><p><button type="button" class="hks-btn" data-hkj="copy"' + (st.text ? '' : ' disabled') + '>下書きを写す</button></p><p class="hks-msg' + (st.msg ? (st.msg.ok ? ' hks-ok' : ' hks-ng') : '') + '" id="hkj-msg" role="status">' + esc(st.msg ? st.msg.text : '') + '</p>' +
      '<p class="hks-sub">下書きはこの画面を閉じると消えます。残す時は写して、求人の管理画面などに貼ってください。</p></div></div>';
    head(h);
  }
  function checkHtml() {
    if (!st.text) return '';
    return C().jobCheck(st.text, [wageOf(st.f.lo)], st.data.set.min).map(function (t) { return '<p class="hks-msg">' + esc(t) + '</p>'; }).join('');
  }
  function say(ok, text) { st.msg = text ? { ok: ok, text: text } : null; var m = $('hkj-msg'); if (m) { m.className = 'hks-msg' + (text ? (ok ? ' hks-ok' : ' hks-ng') : ''); m.textContent = text; } }
  /* 手で直した下書きがある時は、作り直す・別の案にする前に確かめる */
  function ask(go, back) {
    if (!st.edited) return go();
    var text = '下書きに手で直した所があります。捨てて作り直しますか？', my = st;
    var p = window.SUDialog && typeof window.SUDialog.confirm === 'function' ? window.SUDialog.confirm(text) : Promise.resolve(window.confirm(text));
    Promise.resolve(p).then(function (ok) { if (my !== st) return; if (ok) { st.edited = false; go(); } else if (back) back(); });
  }
  function make() {
    var p = planNow(), lo = wageOf(st.f.lo), hi = wageOf(st.f.hi);
    if (!p) return;
    if (String(st.f.lo).trim() && lo == null || String(st.f.hi).trim() && hi == null || (lo != null && hi != null && hi < lo)) { say(false, '時給は1〜20000の数で、上は下より高く入れてください。'); $('hkj-lo').focus(); return; }
    st.text = C().jobText(p, { title: st.f.title.trim(), place: st.f.place.trim(), wage: [lo, hi], note: st.f.note.trim() }, labels());
    st.edited = false; st.msg = { ok: true, text: '下書きを作りました。［　］の所を埋め、中身を確かめてから使ってください。' };
    paint(); $('hkj-text').focus();
  }
  function onClick(e) {
    var b = e.target && e.target.closest ? e.target.closest('[data-hkj]') : null, k = b && b.getAttribute('data-hkj');
    if (!st || !k) return;
    if (k === 'reload') load();
    else if (k === 'make') ask(make);
    else if (k === 'copy') {
      var t = $('hkj-text');
      var ng = function (err) { note('写す', err); t.focus(); t.select(); say(false, '写せませんでした。文を選んであるので、⌘C（Windows は Ctrl＋C）で写してください。'); };
      try { navigator.clipboard.writeText(t.value).then(function () { say(true, '下書きを写しました。'); }, ng); } catch (err) { ng(err); }
    }
  }
  function onChange(e) {
    var t = e.target;
    if (!st || !t) return;
    if (t.id === 'hkj-base') ask(function () { st.base = t.value; st.msg = null; pick(''); paint(); }, function () { t.value = st.base; });
    else if (t.name === 'hkj-plan') ask(function () { st.msg = null; pick(t.value); paint(); var r = st.el.querySelector('[name="hkj-plan"]:checked'); if (r) r.focus(); }, function () { var r = st.el.querySelector('[name="hkj-plan"][value="' + st.id + '"]'); if (r) r.checked = true; });
  }
  function onInput(e) {
    var t = e.target, m = t && /^hkj-(title|lo|hi|place|note|text)$/.exec(t.id || '');
    if (!st || !m) return;
    if (m[1] === 'text') { st.text = t.value; st.edited = true; $('hkj-chk').innerHTML = checkHtml(); var c = st.el.querySelector('[data-hkj="copy"]'); if (c) c.disabled = !t.value; }
    else st.f[m[1]] = t.value;
  }
  window.SUHakenJob = { mount: mount, dirty: function () { return !!(st && st.edited); }, drop: function () { if (st) { st.el.innerHTML = ''; st = null; } } };
})();
