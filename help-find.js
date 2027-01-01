/*
 * help-find.js — 使い方の頁（help.html）の先頭の「困っていることから探す」（2026-12-06 本人指示・文と位置は仮置き）
 * ════════════════════════════════════════════════════════════════
 * ★探す相手は、この頁の各節の「よくある困りごと」（dl.hs-faq の dt・dd）と「くわしい使い方・ほかの困りごと」（details の dl.sup）と、
 *   「どの画面でも出る断り」の節。読み込んだ時に頁から索引を作り、各見出し（dt）に f-<画面>-<番号> の id を付ける。
 *   当てる規則と言葉のまとまりは help-find-calc.js（純関数）。結果は文字（textContent）だけで出す。
 * ★回数は中身なしで数える: 探すボタン・Enter・言葉の札・結果を押した時・入力欄を離れた時に、1つの言葉につき1回だけ、
 *   「当たった（まとまりの印）／見つからなかった（印 -）」をこの端末の控え su_help_q に足す。打った文字は控えにも住所にも残さない。
 *   見つからなかった言葉が決まった語の一覧（help-vocab.js）の語を含む時だけ、その語の印（v-…）も別の控え su_help_w に足す（2026-12-08 本人の決定 1）。
 *   控えはメニュー（su-help-send.js）がログインしている時に共通 DB（統合 0166・語の印は統合 0184）へ送る。この部品は通信しない。
 *   節の言い換え（help-alias.js）も当てる。
 * ★各画面の断りの文から help.html?t=<印>&why=<理由>&from=<画面> で来た時は、言葉を入れて探し、理由があればその理由の「どの画面でも出る断り」の見出しへ、
 *   無ければ来た画面の対処（見出しに当たったものだけ・無ければ共通の節）へ移る。
 *   この時は数えない（職員が打った言葉ではないため）。
 * ★読み込めなくても頁はそのまま読める（calc が読めない時は探す入口に「読み込めませんでした」と出る・help-find.js が読めない時は入口は隠れたまま）。例外を外に出さない。
 */
(function () {
  'use strict';
  var C = window.HelpFindCalc;
  var QKEY = 'su_help_q', WKEY = 'su_help_w', SHOW = 20;
  var $ = function (id) { return document.getElementById(id); };
  function note(e) { try { if (window.SUErrors && typeof SUErrors.note === 'function') SUErrors.note('使い方で探す', e); } catch (x) { /* 記録できなくても止めない */ } }

  var index = [], dts = [];
  /* 頁から索引を作る（見出しに id と焦点を当てられる印を付ける） */
  function build() {
    var secs = document.querySelectorAll('section.hs[id^="sec-"], section[id="sec-common"]');
    Array.prototype.forEach.call(secs, function (sec) {
      var key = sec.id.slice(4);
      var h = sec.querySelector('h2');
      var screen = h ? h.textContent.trim() : '';
      var n = 0;
      Array.prototype.forEach.call(sec.querySelectorAll('dl.hs-faq > dt, details dl.sup > dt'), function (dt) {
        n++;
        if (!dt.id) dt.id = 'f-' + key + '-' + n;
        dt.setAttribute('tabindex', '-1');
        var dd = dt.nextElementSibling;
        dts.push(dt);
        index.push({ sec: key, screen: screen, title: dt.textContent.trim(), text: dd && dd.tagName === 'DD' ? dd.textContent : '' });
      });
    });
    index = C.prep(index);
  }

  /* 見出しへ移る: 閉じた「くわしい使い方」の中なら開き、スクロールして焦点を当て、しばらく色を付ける */
  var lit = null, litTm = null;
  function jump(dt) {
    if (!dt) return;
    var p = dt.parentNode;
    while (p && p !== document.body) { if (p.tagName === 'DETAILS' && !p.open) p.open = true; p = p.parentNode; }
    try { dt.scrollIntoView({ block: 'center' }); } catch (e) { dt.scrollIntoView(); }
    try { dt.focus({ preventScroll: true }); } catch (e) { /* 何もしない */ }
    if (lit) lit.classList.remove('hf-lit');
    lit = dt; dt.classList.add('hf-lit');
    clearTimeout(litTm); litTm = setTimeout(function () { if (lit) lit.classList.remove('hf-lit'); }, 4000);
  }

  /* 数える（1つの言葉につき1回。打った文字は残さない） */
  var counted = Object.create(null);   // この頁を開いている間に数えた言葉（A→B→A と戻っても A は1回・メモリだけ）
  function count(q, res) {
    try {
      var n = C.norm(q);
      if (!n || counted[n]) return;
      var key = C.countKey(q, res);
      if (!key) return;
      counted[n] = 1;
      var cur = {};
      try { cur = C.clean(JSON.parse(localStorage.getItem(QKEY) || '{}'), Date.now()); } catch (e) { cur = {}; }
      localStorage.setItem(QKEY, JSON.stringify(C.bump(cur, key, Date.now())));
      if (key.k === 'miss' && typeof C.missWord === 'function') {
        var vid = C.missWord(q, window.HelpVocab);
        if (vid) {
          var cw = {};
          try { cw = C.cleanW(JSON.parse(localStorage.getItem(WKEY) || '{}'), Date.now()); } catch (e) { cw = {}; }
          localStorage.setItem(WKEY, JSON.stringify(C.bumpW(cw, vid, Date.now())));
        }
      }
    } catch (e) { /* 数えられなくても探すのは止めない */ }
  }

  var last = null, lastQ = '';
  function render(q, from) {
    var st = $('hf-st'), ol = $('hf-res'), more = $('hf-more');
    ol.textContent = ''; more.hidden = true;
    var n = C.norm(q);
    if (n.length < 2) { st.textContent = n.length ? '2文字以上で探します。' : ''; last = null; lastQ = ''; return null; }
    var res = C.search(index, q, from, window.HelpAlias);
    last = res; lastQ = q;
    if (!res.list.length) {
      st.textContent = '「' + q.slice(0, 40) + '」に合う困りごとは見つかりませんでした。下の札から近いものを選ぶか、右上の丸（三本線）の中の「不具合を報告」から知らせてください。';
      return res;
    }
    st.textContent = res.list.length + '件の困りごとが見つかりました' + (res.list.length > SHOW ? '（多い順に' + SHOW + '件を出しています）' : '') + '。押すと対処へ移ります。';
    res.list.slice(0, SHOW).forEach(function (r) {
      var li = document.createElement('li');
      var a = document.createElement('a');
      var dt = dts[r.i];
      a.href = '#' + dt.id;
      var s1 = document.createElement('span'); s1.className = 'hf-scr'; s1.textContent = r.screen;
      var s2 = document.createElement('span'); s2.className = 'hf-t'; s2.textContent = r.title;
      a.appendChild(s1); a.appendChild(s2);
      a.addEventListener('click', function (ev) { ev.preventDefault(); count(lastQ, last); jump(dt); });
      li.appendChild(a); ol.appendChild(li);
    });
    if (res.list.length > SHOW) { more.hidden = false; more.textContent = 'ほかに' + (res.list.length - SHOW) + '件あります。言葉を足すと絞れます（例: 「印刷」→「印刷 1枚」）。'; }
    return res;
  }

  function start() {
    var box = $('hf-box');
    if (!box) return;
    if (!C) { box.hidden = false; $('hf-st').textContent = '探す部品を読み込めませんでした。下の「画面ごとの使い方」から探してください。'; return; }
    build();
    var form = $('hf-form'), inp = $('hf-q'), chips = $('hf-chips');
    C.TOPICS.forEach(function (tp) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'hf-chip'; b.textContent = tp.label;
      b.addEventListener('click', function () { inp.value = tp.label; var r = render(tp.label, ''); count(tp.label, r); });
      chips.appendChild(b);
    });
    var tm = null;
    inp.addEventListener('input', function () { clearTimeout(tm); tm = setTimeout(function () { render(inp.value, ''); }, 250); });
    inp.addEventListener('blur', function () { if (lastQ && C.norm(inp.value) === C.norm(lastQ)) count(lastQ, last); });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      clearTimeout(tm);
      var r = render(inp.value, '');
      if (r) count(inp.value, r);
      var first = $('hf-res').querySelector('a');
      if (first) first.focus();
    });
    window.addEventListener('pagehide', function () { if (lastQ && C.norm(inp.value) === C.norm(lastQ)) count(lastQ, last); });
    box.hidden = false;

    /* 断りの文から来た時（?t=<印>&from=<画面>）。?sec= の時は help-sec.js に任せる */
    if (/[?&]sec=/.test(String(location.search || ''))) return;
    var lk = C.parseLink(location.search);
    if (!lk) return;
    var tp = C.topicById(lk.t);
    var from = lk.from && $('sec-' + lk.from) ? lk.from : '';
    inp.value = tp.label;
    var r = render(tp.label, from);
    counted[C.norm(tp.label)] = 1;   // 職員が打った言葉ではないので数えない
    /* 覆いの理由が分かる時は、理由ごとに決めた「どの画面でも出る断り」の見出しへ直接移る（言葉の当たりで選ばない・反証レビュー） */
    var fixed = lk.why && C.whyDt(lk.why) ? $(C.whyDt(lk.why)) : null;
    if (fixed) { jump(fixed); return; }
    if (!r || !r.list.length) { try { box.scrollIntoView(); } catch (e) { /* 何もしない */ } return; }
    /* 来た画面の困りごとは、見出しに言葉が当たった時だけ先に選ぶ（本文の言い換えだけの弱い当たりで関係の無い対処へ行かない） */
    var pick = r.list.filter(function (x) { return from && x.sec === from && x.title_hit; })[0] || r.list.filter(function (x) { return x.sec === 'common'; })[0];
    if (pick) jump(dts[pick.i]);
    else { try { box.scrollIntoView(); } catch (e) { /* 何もしない */ } }
  }
  function go() { try { start(); } catch (e) { note(e); } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
})();
