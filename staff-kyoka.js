/* staff-kyoka.js — 職員マスタの「介護福祉士の割合（通所）」の窓と A4 1枚の紙（2026-12-31 新設・本人指示）
 * 数え方は svc-kyoka-calc.js（純関数）。ここは、窓を開いた時の1回の読み取り・表・紙・メニューの札の控えだけを持つ。
 * ・読むのは共通 DB の kintai_actuals_get（統合 0182・締めた月の新しい方から12か月分）だけ。書く・送る物は無い
 * ・答えはメモリだけに置き、窓を閉じたら捨てる。遅れて届いた答えは世代（K.gen）で捨てる
 * ・端末に残すのはメニューの札の控え stf_menu_due（数と数えた日だけ・事務所の端末だけ）
 *   読めたのに直近の続いた3か月がそろわない時は、古い札を残さないために控えを消す
 *   と、人が手で入れた月の控え stf_kyoka_hand_v1（月ごとの2つの数字と決まった出どころの語だけ・事務所の端末だけ・氏名なし・2027-01-01）
 * ・手で入れた月は年度の表と紙にだけ使い、メニューの札（直近3か月の見張り）には使わない
 * ・氏名は画面の中だけ（取得日が入っていない方・数えた方・兼ねる方・数えなかった方）。紙は人数だけ
 * ・紙は押した時だけ #kyoka-print に組み、印刷の後に空にする。施設情報を最大3秒待ち、読めなければ刷らない
 * 使い方（staff-master.js）: StaffKyoka.init(材料と道具)。ボタン #kyokaBtn を押すと開く
 * 試験: check/unit/staff_kyoka_page_test.js・check/staff_kyoka_e2e.mjs（架空の職員だけ） */
(function (root) {
  'use strict';
  var X = null, K = { gen: 0, months: null, fy: null, picked: false, draft: {} }, opener = null, printing = false;
  var DUE_KEY = 'stf_menu_due', HAND_KEY = 'stf_kyoka_hand_v1', WAIT_MS = 20000, FAC_MS = 3000;
  function $(id) { return document.getElementById(id); }
  function calc() { return root.SvcKyokaCalc || null; }
  function txt(v) { return v === null || v === undefined ? '' : String(v); }

  function init(x) {
    X = x;
    $('kyokaBtn').addEventListener('click', function () { open($('kyokaBtn')); });
    $('kykClose').addEventListener('click', close);
    $('kykPrint').addEventListener('click', print);
    $('kykPrev').addEventListener('change', function () { pick(0); });
    $('kykThis').addEventListener('change', function () { pick(1); });
    $('kyokaDlg').addEventListener('close', closed);
    /* 通所の事業所が無い施設では区画を出さない（関数が無い・読めない時は出す） */
    var F = root.SUFacility;
    function office() { try { $('kyokaBox').hidden = typeof F.has === 'function' && F.has('通所') === false; } catch (e) { X.note('通所の事業所の確かめ', e); } }
    if (F) { office(); if (typeof F.onReady === 'function') F.onReady(office); }
  }
  function pick(add) {
    if (!calc()) return;
    K.fy = calc().fyDefault(X.today()) + add; K.picked = true;
    draw(); hands();
  }

  function open(btn) {
    var dlg = $('kyokaDlg');
    if (dlg.open) return;
    opener = btn || null;
    clear();
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    if (!calc() || !X.actual()) { fail('part'); return; }
    K.fy = calc().fyDefault(X.today());
    $('kykPrevTx').textContent = '前年度：' + calc().fyLabel(K.fy);
    $('kykThisTx').textContent = '今年度：' + calc().fyLabel(K.fy + 1);
    $('kykPrev').checked = true; K.picked = false;
    if (!X.loaded()) { X.setState('kykState', 'warn', '数える職員がいません', '先に「一覧」で職員データを読み込んでから、もう一度開いてください。'); return; }
    load();
  }
  function close() {
    var dlg = $('kyokaDlg');
    if (typeof dlg.close === 'function') dlg.close(); else { dlg.removeAttribute('open'); closed(); }
  }
  function closed() {
    K.gen++; clear();
    var b = opener; opener = null;
    if (b && typeof b.focus === 'function') b.focus();
  }
  function clear() {
    K.months = null;
    ['kykTable', 'kykLines', 'kykNames', 'kykWho', 'kykNotes', 'kykHand'].forEach(function (id) { X.clearNode($(id)); });
    $('kykBody').hidden = true; $('kykPrint').disabled = true;
    X.setState('kykState', '', '', '');
  }
  function fail(why) { X.setState('kykState', 'err', X.whyText(why), ''); }

  function load() {
    var gen = ++K.gen, C = calc(), tm = null;
    function done(why, data) {
      clearTimeout(tm);
      if (gen !== K.gen) return;                       /* 閉じた・開き直した＝捨てる */
      if (why) { fail(why); return; }
      var norm = X.actual().normalize(data), months = norm ? C.fromActuals(norm, X.rows(), { actual: X.actual() }) : null;
      if (!months) { X.note('介護福祉士の割合', 'shape'); fail('err'); return; }
      K.months = months;
      saveDue();
      if (!K.picked) {                                 /* 数えられた月が多い年度を先に出す（読んでいる間に人が選んだ時は変えない） */
        var prev = K.fy;
        K.fy = C.fyPick(months, X.today(), handGet());
        $(K.fy === prev ? 'kykPrev' : 'kykThis').checked = true;
      }
      if (months.length) X.setState('kykState', '', '', '');
      else X.setState('kykState', 'warn', '勤怠の締めた月がありません', '勤怠管理で月を締めると、ここで数えられます。締めた月が無くても、下の「アプリの外の月を手で入れる」は使えます。');
      draw(); hands();
    }
    if (!X.hasLogin()) { done('login'); return; }
    X.setState('kykState', '', '勤怠の締めた月を読んでいます…', '');
    var timer = new Promise(function (ok) { tm = setTimeout(function () { ok({ timeout: true }); }, WAIT_MS); });
    Promise.race([X.rpc('kintai_actuals_get', { p_n: C.DEF.readMonths }), timer]).then(function (r) {
      if (r && r.timeout) { done('err'); return; }
      var e = r && r.error;
      if (!e) { done('', r ? r.data : null); return; }
      var code = txt(e.code);
      if (code === '42501') { done('denied'); return; }
      if (code === 'PGRST202' || code === '42883' || /could not find the function/i.test(txt(e.message))) { done('old'); return; }
      X.note('介護福祉士の割合', code || 'rpc'); done('err');
    })['catch'](function (e) {
      if (e && e.why) { done(e.why); return; }
      X.note('介護福祉士の割合', e); done('err');
    });
  }

  function sheet() {
    var C = calc(), fis = C.fiscal(K.months, K.fy, handGet());
    return { fis: fis, items: C.sheetRows(fis, C.monitor(K.months, X.today())) };
  }
  /* 表は画面も紙も同じ組み方（文字は textContent で入る） */
  function table(items) {
    var h = X.h, body = [], head = null;
    items.forEach(function (it) {
      if (!it.cells) return;
      var top = it.kind === 'head';
      var tr = h('tr', { cls: 'kyk-' + (it.missing ? 'none' : it.hand ? 'hand' : it.kind) }, it.cells.map(function (c, i) {
        return h(top || i === 0 ? 'th' : 'td', { scope: top ? 'col' : (i === 0 ? 'row' : null), cls: i > 0 && i < 7 ? 'n' : null, text: c });
      }));
      if (top) head = tr; else body.push(tr);
    });
    return h('table', { cls: 'kyk-tbl' }, [h('thead', null, head), h('tbody', null, body)]);
  }
  function lis(items, kinds) {
    return items.filter(function (it) { return kinds.indexOf(it.kind) >= 0; })
      .map(function (it) { return X.h('li', { cls: 'kyk-' + it.kind, text: it.text }); });
  }

  function draw() {
    if (!K.months) return;
    var s = sheet();
    function put(id, kids) { X.clearNode($(id)); kids.forEach(function (k) { $(id).appendChild(k); }); }
    put('kykTable', [table(s.items)]);
    put('kykLines', lis(s.items, ['copy', 'warn', 'line']));
    put('kykNotes', lis(s.items, ['note']));
    put('kykNames', names(s.fis));
    put('kykWho', who(s.fis));
    $('kykBody').hidden = false; $('kykPrint').disabled = !s.fis.n;
  }
  function gather(fis, key) {   /* 出ている年度の月をまとめた職員の番号（1人1回） */
    var ids = [];
    fis.slots.forEach(function (m) { (m[key] || []).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); }); });
    return ids;
  }
  function label(id) { return X.nameOf(id) || '（氏名未入力）'; }
  /* 誰を数えたかの確かめ（畳んだ欄）。氏名は画面だけ */
  function who(fis) {
    var h = X.h, out = [];
    [['数えた方', 'ids', false], ['職種を兼ねる方', 'multiIds', true], ['数えなかった方（介護職員でない職種）', 'skippedIds', true]].forEach(function (g) {
      var ids = gather(fis, g[1]);
      out.push(h('dt', { text: g[0] + '（' + ids.length + '人）' }));
      out.push(h('dd', { text: ids.length ? ids.map(function (id) { return label(id) + (g[2] ? '（' + (X.jobOf(id) || '職種なし') + '）' : ''); }).join('、') : 'いません' }));
    });
    return [h('dl', null, out)];
  }
  /* 取得日が入っていない方（出ている年度の月に1回でも通所で働いた方）。氏名は画面だけ */
  function names(fis) {
    var h = X.h, ids = gather(fis, 'unknownIds');
    if (!ids.length) return [];
    return [h('h3', { cls: 'sub', text: '取得日が入っていない介護福祉士の方（' + ids.length + '人）' }),
      h('p', { text: '取得日を入れると数に入ります。氏名を押すと、その方の詳細が開きます。' }),
      h('div', { cls: 'row' }, ids.map(function (id) {
        return h('button', { type: 'button', cls: 'btn', text: label(id), onclick: function () { opener = null; close(); X.openDetail(id); } });
      }))];
  }

  /* ── アプリの外の月を手で入れる（2027-01-01 本人指示・文と置き方は仮置き）── */
  function isField() { try { return root.localStorage.getItem('su_device_role') === 'field'; } catch (e) { X.note('端末の用途の読み込み', e); return true; } }
  function handGet() {
    if (isField()) return {};
    try { return calc().handNorm(JSON.parse(root.localStorage.getItem(HAND_KEY) || '{}')); } catch (e) { X.note('手で入れた月の読み込み', e); return {}; }
  }
  /* v が null ならその月を消す。残せたら true */
  function handSet(ym, v) {
    if (isField()) return false;
    var o = handGet();
    if (v) o[ym] = v; else delete o[ym];
    try { root.localStorage.setItem(HAND_KEY, JSON.stringify(o)); return true; } catch (e) { X.note('手で入れた月の保存', e); return false; }
  }
  function hands() {
    var h = X.h, C = calc(), box = $('kykHand'), man = handGet();
    X.clearNode(box);
    var yms = isField() ? [] : C.handSlots(C.fiscal(K.months, K.fy, man), X.today());
    if (!yms.length) { box.appendChild(h('p', { text: 'この年度に、手で入れる月はありません（終わった月で、勤怠の締めた月が無い月だけを出します）。' })); return; }
    box.appendChild(h('table', { cls: 'kyk-tbl' }, [
      h('thead', null, h('tr', null, ['月', '介護職員（常勤換算）', 'うち介護福祉士（常勤換算）', '出どころ', ''].map(function (t) { return h('th', { scope: 'col', text: t }); }))),
      h('tbody', null, yms.reduce(function (a, ym) { return a.concat(handRow(ym, man[ym])); }, []))]));
  }
  function handRow(ym, v) {
    var h = X.h, C = calc(), ja = ym.slice(0, 4) + '年' + (+ym.slice(5, 7)) + '月', msgId = 'kykHandMsg_' + ym;
    function field(key, name) {
      return h('input', { type: 'number', min: '0', step: '0.1', inputmode: 'decimal', cls: 'inp', id: 'kykHand_' + key + '_' + ym, 'aria-label': ja + 'の' + name, 'aria-describedby': msgId, onchange: save });
    }
    var a = field('den', '介護職員の常勤換算'), b = field('num', '介護福祉士の常勤換算');
    var c = h('select', { cls: 'inp', id: 'kykHand_src_' + ym, 'aria-label': ja + 'の出どころ', onchange: save },
      [h('option', { value: '', text: '選んでください' })].concat(C.HAND_SRC.map(function (x) { return h('option', { value: x.code, text: x.name }); })));
    var del = h('button', { type: 'button', cls: 'btn', text: '消す', 'aria-label': ja + 'の手で入れた数字を消す', onclick: drop });
    var msg = h('td', { colspan: '5', id: msgId, role: 'status' }), tr2 = h('tr', { cls: 'kyk-msg' }, [msg]);
    /* 残す前の入れかけは、年度を替えても窓を閉じても、このページを開いている間は戻す（数字だけ・端末には書かない） */
    var d = K.draft[ym];
    a.value = d ? d.a : v ? v.den.toFixed(1) : ''; b.value = d ? d.b : v ? v.num.toFixed(1) : ''; c.value = d ? d.c : v ? v.src : '';
    del.disabled = !v; tr2.hidden = true;
    function say(text, ng) {
      msg.textContent = text; tr2.hidden = !text; tr2.className = 'kyk-msg' + (ng ? ' ng' : '');
      a.setAttribute('aria-invalid', ng ? 'true' : 'false'); b.setAttribute('aria-invalid', ng ? 'true' : 'false');
    }
    function drop() {
      if (!handSet(ym, null)) { say('この端末から消せませんでした', true); return; }
      delete K.draft[ym]; a.value = ''; b.value = ''; c.value = ''; del.disabled = true;
      say('消しました'); draw();
    }
    function save() {
      var old = handGet()[ym], bad = !!((a.validity && a.validity.badInput) || (b.validity && b.validity.badInput));
      var r = C.handCheck(a.value, b.value, c.value, bad);
      var keep = old ? '。前に残した数字（' + old.den.toFixed(1) + '・' + old.num.toFixed(1) + '）を使っています' : '';
      if (r.v || r.empty) delete K.draft[ym]; else K.draft[ym] = { a: a.value, b: b.value, c: c.value };
      if (r.empty) { if (old) drop(); else say(''); return; }
      if (r.err) { say(r.err + '（残していません）' + keep, true); return; }
      if (r.wait) { say(r.wait + keep); return; }
      if (!handSet(ym, r.v)) { say('この端末に残せませんでした' + keep, true); return; }
      del.disabled = false;
      say('残しました。この月は手で入れた数字を使います'); draw();
    }
    if (d) save();
    return [h('tr', null, [h('th', { scope: 'row', text: ja }), h('td', null, a), h('td', null, b), h('td', null, c), h('td', null, del)]), tr2];
  }

  /* メニューの札の控え。直近の続いた3か月を数えられた時だけ書き、そろわない時は前の控えを消す・現場の端末では触らない・同じ値なら書かない */
  function saveDue() {
    try {
      if (root.localStorage.getItem('su_device_role') === 'field') return;
      var C = calc(), d = C.menuDue(C.monitor(K.months, X.today()), X.today());
      if (!d) { root.localStorage.removeItem(DUE_KEY); return; }
      var v = JSON.stringify(d);
      if (root.localStorage.getItem(DUE_KEY) !== v) root.localStorage.setItem(DUE_KEY, v);
    } catch (e) { X.note('メニューの札の控えの保存', e); }
  }

  /* ── 紙（A4 縦・1枚） ── */
  function facReady() {
    return new Promise(function (ok) {
      var F = root.SUFacility, over = false;
      if (!F || typeof F.ready !== 'function') { ok(false); return; }
      if (F.ready()) { ok(true); return; }
      function end() { if (over) return; over = true; ok(!!F.ready()); }
      setTimeout(end, FAC_MS);
      if (typeof F.onReady === 'function') F.onReady(end);
    });
  }
  function print() {
    if (!K.months || printing) return;
    var gen = K.gen;
    printing = true;
    facReady().then(function (r) {
      try {
        if (gen !== K.gen || !K.months) return;        /* 待っている間に閉じた＝刷らない */
        var name = r ? txt(X.facilityName()) : '';
        if (!name) { X.setState('kykState', 'warn', '施設情報が読めません。印刷を中止しました', '通信を確かめて画面を読み込み直してから、もう一度押してください。'); return; }
        X.setState('kykState', '', '', '');
        printNow(name);
      } finally { printing = false; }
    })['catch'](function (e) { printing = false; X.note('介護福祉士の割合の印刷', e); X.setState('kykState', 'err', '印刷を開けませんでした', ''); });
  }
  function paper(name) {
    var h = X.h, s = sheet(), d = X.today().split('-');
    return [
      h('p', { cls: 'kyk-top', text: name + '　印刷日：' + (+d[0]) + '年' + (+d[1]) + '月' + (+d[2]) + '日' }),
      h('h1', { text: 'サービス提供体制強化加算（通所介護）介護福祉士の割合の根拠' }),
      h('p', { cls: 'kyk-fy', text: calc().fyLabel(s.fis.fy) }),
      table(s.items),
      h('ul', { cls: 'kyk-lines' }, lis(s.items, ['copy', 'warn', 'line'])),
      h('h2', { text: '数え方と材料' }),
      h('ul', { cls: 'kyk-notes' }, lis(s.items, ['note'])),
      h('p', { cls: 'kyk-form', text: 'この紙は様式ではありません。値を熊本市の最新の様式（別紙14-3・参考様式5）へ写してください。' })
    ];
  }
  function printNow(name) {
    var box = $('kyoka-print'), over = false, tm = null;
    X.clearNode(box);
    paper(name).forEach(function (n) { box.appendChild(n); });
    document.body.classList.add('kyoka-print');
    function done() {
      if (over) return;
      over = true;
      document.body.classList.remove('kyoka-print'); X.clearNode(box);
      root.removeEventListener('afterprint', done); clearTimeout(tm);
    }
    tm = setTimeout(done, 60000);                      /* afterprint の来ない端末のための片付け */
    root.addEventListener('afterprint', done);
    try { root.print(); } catch (e) { done(); X.setState('kykState', 'err', '印刷を開けませんでした', ''); }
  }

  root.StaffKyoka = { init: init };
})(window);
