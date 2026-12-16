/*
 * su-sb-link.js — 仕上げ番（事務所の Mac の中の道具）から届いた件数の帯と、受け取りの窓のやり取り
 * （仕上げ番 段3「届く帯」・代表者の決定 2026-12-12）
 * ════════════════════════════════════════════════════════════════
 * 使う画面: 入居申込・調整（kind=admission）・採用管理（kind=ats）。CSP の印 su-csp-connect の local-shiageban のある画面だけ。
 *
 * 決まり:
 *   ・読み込んだ時点で（端末の用途の止め・ゲートより前に）、住所の ?sb=on|off を読み、この端末の印 su_sb_link（'1' だけ）を付け外しし、
 *     住所から sb だけを消す（ほかの検索の値と # は残す）。印は「この端末は仕上げ番とつないだ」の印で秘密ではない（担当者会議の cm_rec_local と同じ扱い）
 *   ・件数を聞くのは、印があり・事務所の端末（su_device_role が field でない）で・画面がゲートを通った後（画面が start を呼んだ後）だけ。
 *     聞くのは GET http://127.0.0.1:8971/link/count の件数だけ（氏名などの中身は読まない）。3秒で打ち切り、失敗したら8秒後に1回だけ聞き直す。
 *     答えが届いた時に、聞いた時の番号（世代）と端末の用途と画面の生き死に（alive）を確かめ直し、違えば捨てる
 *   ・帯: 画面が用意した入れ物に「仕上げ番から n件の◯◯が届いています」［選んで受け取る］。0件なら出さない（画素は変わらない）。
 *     印のある端末で件数を聞けなかった時だけ、小さく「仕上げ番につながりません…」。印の無い端末では何も出さない
 *   ・印を付けたその場だけ「仕上げ番とつなぎました。…［許可］を押してください」を出す
 *   ・中身（氏名を含む）は、代表が仕上げ番の窓で［渡す］を押した時だけ、window.open で開いた窓から postMessage で届く。
 *     origin（http://127.0.0.1:8971 と完全一致）・source（開いた窓）・t・v・nonce を確かめ、違えば何も返さずに捨てる。同じ nonce の2回目は捨てる。
 *     それらが合って kind・件数と長さ・形（cleanItems）が違う時は、画面へ渡さず空の返事 {t:'sb-ack', v:1, nonce, done:[], why:'bad'} を1回送り、
 *     待ちを外す（返事済みにする・窓が閉じていれば送らない・2026-12-16）
 *     中身はメモリだけ（端末に残さない・console に出さない・外部の AI へ送らない）。画面は保存まで終わった後に ack(nonce, done) で番号を1回だけ返す
 *   ・確かめて画面へ渡せた直後に、窓へ受け取りの知らせ {t:'sb-got', v:1, nonce, n:渡した件数} を1回だけ送る（中身は件数だけ・2026-12-16）。
 *     画面が受け取りの中で同期に返事や手放しをした時は、返事（sb-ack）の後に届く
 *   ・前に受け取った分の返事がまだの間は、新しい窓を開かない（返事を取りこぼさない）。ただし仕上げ番の窓が閉じていれば待ちを外す（返事を届けられないため）
 *   ・画面が返事をせずに終える時（返す物が無い等）は drop(nonce) で手放す。受け取った後で窓が開いていれば、空の返事 {t:'sb-ack', v:1, nonce, done:[]} を1回送る
 *     （仕上げ番の窓が「何も記録していません」と出して閉じる。送らないと窓が30分待って閉じなかった・2026-12-16）
 *   ・受け取った後、返事の前に頁を離れる時（読み込み直す・閉じる・別の頁へ移る＝pagehide）は、窓が開いていれば同じ空の返事を1回送る（2026-12-16）。
 *     beforeunload では送らない（保存前の確かめで離れるのを取り消されると、空の返事だけが先に届くため）
 *   ・窓を開いた後、中身を受け取る前に頁を離れる時（pagehide）は、窓が開いていれば {t:'sb-gone', v:1, nonce} を1回送る（中身は nonce だけ・2026-12-16）
 *   ・帯は文字を textContent で入れる（innerHTML を使わない）。見た目は同じサイトの su-sb-link.css を <link> で読む（<style> を差し込まない）。
 *     CSS の名前は部品の接頭辞 su-sb- のつく物だけ。印刷しない
 *
 * ★共通部品の決まり: 読み込むだけで効く・読み込めなくても画面は今までどおり（帯が出ないだけ）・例外を外に出さない。
 */
(function (root) {
  'use strict';
  if (!root || root.SUSbLink) return;

  var BASE = 'http://127.0.0.1:8971';
  var CSS_HREF = 'su-sb-link.css?v=2026-12-12';
  var FLAG = 'su_sb_link';
  var KINDS = { admission: '入居相談', ats: '応募' };
  var TIMEOUT = 3000, RETRY = 8000;
  var MAX_ITEMS = 300, MAX_CAND = 200000, MAX_CELL = 20000;
  var ATS_COLS = ['受付日', '経路', '氏名', '職種', '面接日', '備考'];
  var SBID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
  var NONCE_RE = /^[0-9a-f]{32}$/;
  var TXT = {
    band: function (n, kind) { return '仕上げ番から ' + n + '件の' + KINDS[kind] + 'が届いています'; },
    btn: '選んで受け取る',
    off: '仕上げ番につながりません（仕上げ番が動いているか確かめてください）',
    linked: '仕上げ番とつなぎました。このあと Chrome が『ローカルネットワーク』の使用を聞いたら［許可］を押してください',
    popup: '仕上げ番の窓が開けませんでした。アドレス欄の右のポップアップの印から、このサイトのポップアップを許可してください',
    wait: '前に受け取った分の保存が終わるまでお待ちください（終わると仕上げ番の窓が閉じます）'
  };

  function note(where, e) {
    try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('仕上げ番の帯', e, 'sb:' + where); } catch (_) {}
  }
  function ls() { try { return root.localStorage || null; } catch (e) { return null; } }
  function flag() { var s = ls(); try { return !!s && s.getItem(FLAG) === '1'; } catch (e) { return false; } }
  function isField() { var s = ls(); try { return !!s && s.getItem('su_device_role') === 'field'; } catch (e) { return false; } }

  /* ── 純な部分（試験 check/unit/su_sb_link_test.js が確かめる）── */
  /* 住所の検索の部分から sb だけを外す。{sb: 値, has: sb があったか, search: 残りの検索（? つき・無ければ空）} */
  function stripSb(search) {
    var s = String(search || ''), sb = '', has = false;
    if (s.charAt(0) === '?') s = s.slice(1);
    if (!s) return { sb: '', has: false, search: '' };
    var keep = s.split('&').filter(function (p) {
      var i = p.indexOf('='), k = i < 0 ? p : p.slice(0, i), v = i < 0 ? '' : p.slice(i + 1);
      try { k = decodeURIComponent(k.replace(/\+/g, ' ')); } catch (e) { return true; }
      if (k !== 'sb') return true;
      has = true;
      try { sb = decodeURIComponent(v.replace(/\+/g, ' ')); } catch (e) { sb = ''; }
      return false;
    });
    return { sb: sb, has: has, search: keep.length ? '?' + keep.join('&') : '' };
  }
  function nfkc(s) { var t = String(s == null ? '' : s); return t.normalize ? t.normalize('NFKC') : t; }
  /* 氏名の敬称と前後の空白を外し、空白で姓と名に分ける（録音の呼び方「〇〇さん」と正式の氏名を見比べるため） */
  var HONOR_RE = /(さん|さま|様|くん|君|ちゃん|殿|氏)$/;
  function nameParts(s) {
    var t = nfkc(s).replace(/^[\s　]+|[\s　]+$/g, '');
    for (var i = 0; i < 2 && HONOR_RE.test(t); i++) t = t.replace(HONOR_RE, '').replace(/[\s　]+$/, '');
    var parts = t.split(/[\s　]+/).filter(Boolean);
    return { parts: parts, full: parts.join('') };
  }
  /* 似ている氏名か: 敬称と空白を外して同じ・姓か名が同じ・片方が姓（名）だけで、もう片方の頭か終わりと同じ（2字以上） */
  function similarName(a, b) {
    var x = nameParts(a), y = nameParts(b);
    if (!x.full || !y.full) return false;
    if (x.full === y.full) return true;
    var i, j;
    if (x.parts.length > 1 && y.parts.length > 1) {
      for (i = 0; i < x.parts.length; i++) for (j = 0; j < y.parts.length; j++) if (x.parts[i] === y.parts[j]) return true;
      return false;
    }
    var one = x.parts.length === 1 ? x : y, other = one === x ? y : x, w = one.full;
    for (j = 0; j < other.parts.length; j++) if (other.parts[j] === w) return true;
    if (w.length >= 2 && w.length < other.full.length && (other.full.indexOf(w) === 0 || other.full.slice(-w.length) === w)) return true;
    return false;
  }
  function plainObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o) && Object.prototype.toString.call(o) === '[object Object]'; }
  /* 届いた items の形を確かめて写す。1件でも形が違えば全部を捨てる（null）。
     admission: [{sbid, cand:{id:文字…}}]・ats: [{sbid, row:{受付日,経路,氏名,職種,面接日,備考}}]（決まった6列だけ・文字か数） */
  function cleanItems(kind, items) {
    if (!KINDS[kind] || !Array.isArray(items) || !items.length || items.length > MAX_ITEMS) return null;
    var out = [], seen = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!plainObj(it) || typeof it.sbid !== 'string' || !SBID_RE.test(it.sbid) || seen[it.sbid]) return null;
      seen[it.sbid] = 1;
      if (kind === 'admission') {
        /* 番号の無い案件は受け取らない（番号を付け直すと、渡すたびに同じ方の案件が増えるため） */
        if (!plainObj(it.cand) || typeof it.cand.id !== 'string' || !SBID_RE.test(it.cand.id)) return null;
        var js;
        try { js = JSON.stringify(it.cand); } catch (e) { return null; }
        if (!js || js.length > MAX_CAND) return null;
        out.push({ sbid: it.sbid, cand: JSON.parse(js) });
      } else {
        if (!plainObj(it.row)) return null;
        var row = {}, ks = Object.keys(it.row);
        for (var k = 0; k < ks.length; k++) if (ATS_COLS.indexOf(ks[k]) < 0) return null;
        for (var c = 0; c < ATS_COLS.length; c++) {
          var v = it.row[ATS_COLS[c]];
          if (v == null) v = '';
          if (typeof v !== 'string' && typeof v !== 'number') return null;
          v = String(v);
          if (v.length > MAX_CELL) return null;
          row[ATS_COLS[c]] = v;
        }
        out.push({ sbid: it.sbid, row: row });
      }
    }
    return out;
  }
  function makeNonce() {
    var a = new Uint8Array(16), s = '', i;
    try { (root.crypto || root.msCrypto).getRandomValues(a); }
    catch (e) { for (i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256); }
    for (i = 0; i < 16; i++) s += (a[i] < 16 ? '0' : '') + a[i].toString(16);
    return s;
  }

  var justLinked = false;
  function readUrl() {
    try {
      var loc = root.location; if (!loc) return;
      var r = stripSb(loc.search);
      if (!r.has) return;
      var s = ls();
      if (s && r.sb === 'on') { s.setItem(FLAG, '1'); justLinked = true; }
      else if (s && r.sb === 'off') s.removeItem(FLAG);
      if (root.history && typeof root.history.replaceState === 'function') root.history.replaceState(root.history.state, '', loc.pathname + r.search + (loc.hash || ''));
    } catch (e) { note('住所の印', e); }
  }

  var cssDone = false;
  function ensureCss() {
    try {
      var d = root.document;
      if (cssDone || !d) return;
      cssDone = true;
      var l = d.createElement('link');
      l.rel = 'stylesheet';
      l.href = CSS_HREF;
      (d.head || d.documentElement).appendChild(l);
    } catch (e) { note('見た目', e); }
  }

  var bands = {};
  var seq = 0;
  function alive(b) { try { return !isField() && flag() && (!b.opt.alive || !!b.opt.alive()); } catch (e) { return false; } }
  function paint(b) {
    try {
      var d = root.document, el = d && d.getElementById(b.opt.el);
      if (!el) return;
      while (el.firstChild) el.removeChild(el.firstChild);
      var show = alive(b) && (b.n > 0 || b.err || !!b.msg || justLinked);
      el.hidden = !show;
      if (!show) { el.className = ''; el.removeAttribute('role'); return; }
      el.className = 'su-sb-band' + (b.opt.pc ? ' su-sb-pc' : '') + (b.n > 0 ? '' : ' su-sb-quiet');
      el.setAttribute('role', 'status');
      if (b.n > 0) {
        var t = d.createElement('span'); t.className = 'su-sb-text'; t.textContent = TXT.band(b.n, b.opt.kind); el.appendChild(t);
        var btn = d.createElement('button'); btn.type = 'button'; btn.className = 'su-sb-btn'; btn.textContent = TXT.btn;
        btn.addEventListener('click', function () { press(b); });
        el.appendChild(btn);
      }
      var lines = [];
      if (b.err && !(b.n > 0)) lines.push(TXT.off);
      if (b.msg) lines.push(b.msg);
      if (justLinked) lines.push(TXT.linked);
      lines.forEach(function (x) { var p = d.createElement('span'); p.className = 'su-sb-note'; p.textContent = x; el.appendChild(p); });
    } catch (e) { note('帯を描く', e); }
  }
  function press(b) {
    try {
      b.msg = ''; paint(b);
      if (!alive(b)) return;
      if (typeof b.opt.onPress === 'function') b.opt.onPress();
    } catch (e) { note('帯のボタン', e); }
  }
  /* 件数を1回聞く。{n} か {err:true, why} か null（遅れて届いた・用途が変わった・画面が閉じた＝捨てた） */
  function count(kind, isAlive) {
    if (!KINDS[kind] || !flag() || isField() || typeof root.fetch !== 'function') return Promise.resolve(null);
    var my = ++seq;
    var ac = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    var tm = setTimeout(function () { try { if (ac) ac.abort(); } catch (e) { /* 止められなくても下の打ち切りで終わる */ } }, TIMEOUT);
    var stale = function () { try { return my !== seq || isField() || !flag() || (isAlive && !isAlive()); } catch (e) { return true; } };
    var tmr = 0;
    var race = new Promise(function (ok) { tmr = setTimeout(function () { ok({ err: true, why: 'timeout' }); }, TIMEOUT + 50); });
    var get = Promise.resolve().then(function () {
      return root.fetch(BASE + '/link/count', { method: 'GET', cache: 'no-store', credentials: 'omit', signal: ac ? ac.signal : undefined });
    }).then(function (r) {
      if (!r || !r.ok) return { err: true, why: 'http' };
      return r.json().then(function (d) {
        var n = plainObj(d) ? d[kind] : undefined;
        if (typeof n !== 'number' || !(n >= 0) || n > 100000 || Math.floor(n) !== n) return { err: true, why: 'shape' };
        return { n: n };
      });
    }).then(null, function () { return { err: true, why: 'net' }; });
    return Promise.race([get, race]).then(function (v) { clearTimeout(tm); clearTimeout(tmr); return stale() ? null : v; });
  }
  function ask(b, again) {
    if (b.timer) { clearTimeout(b.timer); b.timer = 0; }
    return count(b.opt.kind, function () { return alive(b); }).then(function (v) {
      if (!v) return null;
      if (v.err) {
        if (!again) { b.timer = setTimeout(function () { b.timer = 0; ask(b, true); }, RETRY); return v; }
        b.err = true; b.n = 0;
      } else { b.err = false; b.n = v.n; }
      paint(b);
      return v;
    }).then(null, function (e) { note('件数', e); return null; });
  }
  /* 画面がゲートを通った後に呼ぶ。opt: {kind, el（入れ物の id）, pc（幅700px以下で出さない）, alive（今も聞いてよいか）, onPress（［選んで受け取る］）}。
     同じ種類で2回目に呼んだ時は聞き直すだけ（画面の読み直しのたびに呼んでよい） */
  function start(opt) {
    try {
      if (!opt || !KINDS[opt.kind] || !opt.el) return false;
      if (!flag() || isField()) return false;
      if (bands[opt.kind]) { bands[opt.kind].opt = opt; ask(bands[opt.kind], false); return true; }
      ensureCss();
      var b = bands[opt.kind] = { opt: opt, n: 0, err: false, msg: '', timer: 0 };
      paint(b);
      ask(b, false);
      return true;
    } catch (e) { note('始める', e); return false; }
  }
  function refresh(kind) { var b = bands[kind]; if (b) ask(b, false); }
  function say(kind, msg) { var b = bands[kind]; if (!b) return; b.msg = String(msg || ''); paint(b); }

  var cur = null;
  function pendingAny() {
    if (!(cur && cur.got && !cur.acked)) return false;
    var closed = false;
    try { closed = !cur.win || cur.win.closed === true; } catch (e) { closed = false; }
    if (closed) { cur = null; return false; }   /* 窓が閉じた後は返事を届けられない＝待ちを外す */
    return true;
  }
  /* ［選んで受け取る］から呼ぶ。仕上げ番の窓を開き、届いた中身を確かめてから onItems(items, nonce) に渡す */
  function open(kind, onItems) {
    try {
      if (!KINDS[kind] || !flag() || isField() || typeof onItems !== 'function') return false;
      if (pendingAny()) { say(kind, TXT.wait); return false; }
      var nonce = makeNonce(), w = null;
      try { w = root.open(BASE + '/handoff?kind=' + kind + '&n=' + nonce, 'sbhandoff', 'width=560,height=680'); } catch (e) { w = null; }
      if (!w) { say(kind, TXT.popup); return false; }
      cur = { kind: kind, nonce: nonce, win: w, got: false, acked: false, sbids: {}, onItems: onItems };
      return true;
    } catch (e) { note('窓を開く', e); return false; }
  }
  function onMsg(ev) {
    try {
      if (!cur || !ev || ev.origin !== BASE || !cur.win || ev.source !== cur.win) return;
      var d = ev.data;
      if (!plainObj(d) || d.v !== 1 || typeof d.nonce !== 'string' || !NONCE_RE.test(d.nonce) || d.nonce !== cur.nonce) return;
      if (d.t === 'sb-handoff') {
        if (cur.got || cur.acked || isField() || !flag()) return;
        var items = d.kind === cur.kind ? cleanItems(cur.kind, d.items) : null;
        /* 形の確かめで落ちた（種類が違う・cleanItems が通らない）時は、画面へ渡さず、空の返事に why:'bad' を付けて1回だけ返し、待ちを外す
           （送らないと仕上げ番の窓が30分待った・origin・source・t・v・nonce が合った時だけ＝なりすましには返さない・2026-12-16） */
        if (!items) { badAck(); return; }
        cur.got = true;
        items.forEach(function (x) { cur.sbids[x.sbid] = 1; });
        var c = cur;
        try { c.onItems(items, c.nonce); } catch (e) { note('受け取った後', e); }
        gotNote(c, items.length);
      } else if (d.t === 'sb-recorded') {
        if (!cur.acked) return;
        var k = cur.kind;
        cur = null;
        refresh(k);
      }
    } catch (e) { note('窓からの知らせ', e); }
  }
  /* 窓が閉じているか（closed が読めない時は閉じていないとみなす＝今までどおり） */
  function winClosed(c) {
    var closed = false;
    try { closed = !c.win || c.win.closed === true; } catch (e) { closed = false; }
    return closed;
  }
  /* 受け取りの知らせ（sb-got）を窓へ1回だけ送る。中身は件数だけ。受け取りの中で cur が変わっていても、控えた c の窓へ送る */
  function gotNote(c, n) {
    try {
      if (!c || c.gotSent || winClosed(c)) return;
      c.gotSent = true;
      c.win.postMessage({ t: 'sb-got', v: 1, nonce: c.nonce, n: n }, BASE);
    } catch (e) { note('受け取りの知らせ', e); }
  }
  /* 空の返事を送る（drop と頁を離れる時）。受け取った後・未返事・窓が開いている時だけ。送れば cur.acked を真にして真 */
  function emptyAck() {
    if (!cur || !cur.got || cur.acked || winClosed(cur)) return false;
    cur.acked = true;
    cur.win.postMessage({ t: 'sb-ack', v: 1, nonce: cur.nonce, done: [] }, BASE);
    return true;
  }
  /* 届いた中身の形が悪かった時の空の返事（why:'bad'）。返事済みとして残し、画面へは渡さない。窓が閉じていれば送らずに待ちを外す */
  function badAck() {
    var c = cur;
    c.got = true; c.acked = true;
    if (winClosed(c)) { cur = null; return; }
    try { c.win.postMessage({ t: 'sb-ack', v: 1, nonce: c.nonce, done: [], why: 'bad' }, BASE); } catch (e) { note('形の悪い中身への返事', e); }
  }
  /* 窓を開いた後、中身を受け取る前に頁を離れた時の知らせ（sb-gone・中身は nonce だけ）。窓が開いている時だけ1回送り、cur を外す */
  function goneNote() {
    var c = cur;
    cur = null;
    if (winClosed(c)) return;
    c.win.postMessage({ t: 'sb-gone', v: 1, nonce: c.nonce }, BASE);
  }
  /* 画面の処理が終わった時に1回だけ呼ぶ。done は受け取った番号のうち、サーバーに載った物と「もうある」「取り込まない」を選んだ物（取り消しは []） */
  function ack(nonce, done) {
    try {
      if (!cur || cur.nonce !== nonce || !cur.got || cur.acked) return false;
      /* 仕上げ番の窓が閉じていれば返事を届けられない＝待ちを外して偽（画面は「知らせました」と出さない） */
      var closed = false;
      try { closed = !cur.win || cur.win.closed === true; } catch (e) { closed = false; }
      if (closed) { cur = null; return false; }
      var list = (Array.isArray(done) ? done : []).filter(function (x, i, a) { return typeof x === 'string' && cur.sbids[x] === 1 && a.indexOf(x) === i; });
      cur.acked = true;
      cur.win.postMessage({ t: 'sb-ack', v: 1, nonce: nonce, done: list }, BASE);
      return true;
    } catch (e) { note('返事', e); return false; }
  }
  /* 番号を返さずに手放す（返す物が無い・待つのをやめた時に画面が呼ぶ）。nonce が合い未返事なら待ちを外して真。
     受け取った後で窓が開いていれば、空の返事を1回送る（cur は返事済みとして残し、記録の知らせ sb-recorded で件数を聞き直す）。
     まだ受け取っていない・窓が閉じている時は送らずに cur を外す（2026-12-16） */
  function drop(nonce) {
    try {
      if (!cur || cur.nonce !== nonce || cur.acked) return false;
      var sent = false;
      try { sent = emptyAck(); } catch (e) { note('空の返事', e); sent = false; }
      if (!sent) cur = null;
      return true;
    } catch (e) { note('手放す', e); return false; }
  }
  /* 受け取った後、返事の前に頁を離れる時は空の返事を送る（窓が「返事がありませんでした」で30分待たないように・2026-12-16）。
     窓を開いた後、受け取る前に離れる時は sb-gone を送る（2026-12-16） */
  function onLeave() {
    try {
      if (cur && cur.got && !cur.acked) emptyAck();
      else if (cur && !cur.got && !cur.acked) goneNote();
    } catch (e) { note('頁を離れる', e); }
  }
  function pending(nonce) { return !!(cur && cur.nonce === nonce && cur.got && !cur.acked); }

  readUrl();
  try { if (root.addEventListener) root.addEventListener('message', onMsg); } catch (e) { note('知らせの受け口', e); }
  try { if (root.addEventListener) root.addEventListener('pagehide', onLeave); } catch (e) { note('頁を離れる時の受け口', e); }

  root.SUSbLink = {
    BASE: BASE, KINDS: KINDS,
    flag: flag, start: start, refresh: refresh, say: say, open: open, ack: ack, drop: drop, pending: pending,
    similarName: similarName, nameParts: nameParts,
    _t: { stripSb: stripSb, cleanItems: cleanItems, makeNonce: makeNonce, onMsg: onMsg, onLeave: onLeave, count: count, TXT: TXT, ATS_COLS: ATS_COLS }
  };
})(typeof window !== 'undefined' ? window : this);
