/* su-voice.js — 「話して残す」の共通部品（2026-12-23 本人指示・文と位置は仮置き）。先に su-voice-calc.js を読む。
   現場の職員が話した録音を、事務所の Mac の仕上げ番が Mac の中だけで文字にし、共通 DB（統合 0250 の vn_*）へ下書きとして戻す。
   この部品は、届いた下書きを見比べて1件ずつ確定する口（帯と窓・一覧）と、共通 DB との行き来を受け持つ。録音は voice-note.html が行う。
   ・使い方:  SUVoice.band(置き場)   … 「仕上げ番から n件の申し送りが届いています」の帯と、押すと開く窓（事務所の画面）
              SUVoice.list(置き場)   … 一覧をそのまま画面に出す（話して残すの画面・現場は自分のアカウントで話した分だけ）
   ・確定は必ず人が1件ずつ押す。まとめて確定・自動の確定は作らない。
   ・外部の AI へは送らない。録音・文字・氏名は端末に残さない（メモリだけ）。URL にも置かない。画面だけで印刷しない。
   ・帯の画面では、読めない・ログインしていない・共通 DB にまだ関数が無い時は何も出さない（画面の動きを変えない）。例外を外に出さない。 */
(function () {
  'use strict';
  if (window.SUVoice || !window.VoiceCalc) return;
  var C = window.VoiceCalc, WAIT_MS = 30000, KIND = 'handover';
  var V_AUTH = 'su-auth.js?v=2026-11-21', V_SB = 'supabase-js-2.112.4.js';

  function note(where, e) { try { if (window.SUErrors && typeof SUErrors.note === 'function') SUErrors.note('話して残す: ' + where, e); } catch (x) { /* 記録できなくても止めない */ } }
  function named(m) { var e = new Error(m); e.name = 'VoiceError'; return e; }
  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883'; }
  function refused(e) { return !!e && (e.code === '42501' || e.status === 401 || e.status === 403); }

  /* ── 共通 DB ── */
  function hasTag(re) { return Array.prototype.some.call(document.scripts, function (s) { return re.test(s.getAttribute('src') || ''); }); }
  function load(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = function () { ok(); }; s.onerror = function () { ng(named('load')); };
      document.head.appendChild(s);
    });
  }
  function wait(ready) {
    return new Promise(function (ok, ng) { var n = 0; (function tick() { if (ready()) return ok(); if (++n > 100) return ng(named('timeout')); setTimeout(tick, 100); })(); });
  }
  function auth() {
    if (window.SUAuth) return Promise.resolve(window.SUAuth);
    var p = window.supabase ? Promise.resolve() : (hasTag(/^supabase-js-/) ? wait(function () { return !!window.supabase; }) : load(V_SB));
    return p.then(function () { return window.SUAuth ? null : (hasTag(/^su-auth\.js/) ? wait(function () { return !!window.SUAuth; }) : load(V_AUTH)); })
      .then(function () { return window.SUAuth; });
  }
  function hasSession() {
    try { for (var i = 0; i < localStorage.length; i++) if (/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i) || '')) return true; } catch (e) { /* 読めない端末はログインなし */ }
    return false;
  }
  function rpc(name, args) {
    var late = new Promise(function (_, ng) { setTimeout(function () { ng(named('timeout')); }, WAIT_MS); });
    return Promise.race([auth().then(function (A) { return A.client().rpc(name, args || {}); }), late]).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  function friendly(e) {
    if (noFn(e)) return '「話して残す」はまだ使えません（データベースの準備待ち）。管理者に伝えてください。';
    if (refused(e)) return 'ログインが切れたか、このアカウントでは使えません。ログインし直してください。';
    return '通信できませんでした。電波を確かめて、もう一度押してください。';
  }

  /* ── 部品を組む（文字は textContent だけ） ── */
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function btn(text, main) { var b = el('button', 'su-vn-btn' + (main ? ' su-vn-main' : ''), text); b.type = 'button'; return b; }
  /* 今ログインしている人の印（同じ端末のログインの記録を読むだけ・端末に書かない）。変わったら、前の人の下書き・録音を画面に残さない */
  function me() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^sb-.+-auth-token$/.test(k)) { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v && v.user && v.user.id ? String(v.user.id) : ''; }
      }
    } catch (e) { note('ログインの記録', e); }
    return '';
  }
  var seq = 0;

  /* 1件の下書き。done(文) は一覧から外す時に呼ぶ */
  function card(item, people, done) {
    var slot = C.slot(item.at) || { days: [], date: '', shift: 'day', after16: false, time: '' };
    var id = 'su-vn-' + (++seq), box = el('article', 'su-vn-card'), url = '', busy = false, dead = false, unsure = false;
    var h = el('h3', '', C.dayText(slot.days[0]) + ' ' + slot.time + ' に話した申し送り'); h.id = id; box.setAttribute('aria-labelledby', id);
    box.appendChild(h);

    var who = C.whoOptions(item, people), wl = el('label', 'su-vn-f', 'どなたのこと'), ws = el('select', 'su-vn-in');
    function opt(v, t, into) { var o = el('option', '', t); o.value = v; into.appendChild(o); }
    opt('', '選んでください', ws); opt('none', '全体への連絡（どなたでもない）', ws);
    function group(label, ps) { if (!ps.length) return; var g = el('optgroup'); g.label = label; ps.forEach(function (p) { opt(String(p.id), C.personText(p) + (who.twins[p.id] ? ' … 見分けられません' : ''), g); g.lastChild.disabled = !!who.twins[p.id]; }); ws.appendChild(g); }
    group(who.value ? '話した中に出た方' : '候補（読みが近い方）', who.first); group('入居者', who.rest);
    ws.value = who.value; wl.appendChild(ws); box.appendChild(wl);
    if (who.blocked) box.appendChild(el('p', 'su-vn-note', '同じ名字・同じ居室の方がいて、この画面では見分けられません。事務所の人に、申送ビューアから確定してもらってください。'));

    var bl = el('label', 'su-vn-f', item.typed ? '本文（読み直して、違う所を直してください）' : '本文（録音と見比べて直してください）'), bt = el('textarea', 'su-vn-in');
    bt.value = item.body; bt.maxLength = 2000; bl.appendChild(bt); box.appendChild(bl);

    var more = el('details', 'su-vn-more'); more.appendChild(el('summary', '', item.typed ? '直す前の文を見る' : '文字にした元の文を見る')); more.appendChild(el('p', '', item.transcript)); more.hidden = !item.transcript;
    var ar = el('div', 'su-vn-row'), ab = btn('録音を聞く'); ab.hidden = !item.audio; ar.appendChild(ab);
    if (!item.audio && !item.typed) ar.appendChild(el('p', 'su-vn-note', '録音は保管の日数を過ぎたため、もう聞けません。'));
    box.appendChild(ar); box.appendChild(more);

    var fs = el('fieldset', 'su-vn-rads'); fs.appendChild(el('legend', '', '勤務帯'));
    C.SHIFTS.forEach(function (s) {
      var l = el('label', 'su-vn-rad'), r = el('input'); r.type = 'radio'; r.name = id + '-s'; r.value = s[0]; r.checked = s[0] === slot.shift;
      l.appendChild(r); l.appendChild(document.createTextNode(s[1])); fs.appendChild(l);
    });
    var al = el('label', 'su-vn-rad'), a16 = el('input'); a16.type = 'checkbox'; a16.checked = slot.after16; al.appendChild(a16); al.appendChild(document.createTextNode('16時以降'));
    fs.appendChild(al); box.appendChild(fs);
    function shift() { var r = fs.querySelector('input[type=radio]:checked'); return r ? r.value : ''; }
    function sync16() { al.hidden = shift() !== 'day'; } fs.addEventListener('change', sync16); sync16();

    var row = el('div', 'su-vn-row'), dl = el('label', 'su-vn-f su-vn-half', '申し送りの日'), ds = el('select', 'su-vn-in');
    slot.days.forEach(function (d) { opt(d, C.dayText(d), ds); }); ds.value = slot.date; dl.appendChild(ds); row.appendChild(dl);
    var rl = el('label', 'su-vn-f su-vn-half', '記入者'), ri = el('input', 'su-vn-in'); ri.type = 'text'; ri.maxLength = 20; ri.autocomplete = 'off';
    rl.appendChild(ri); row.appendChild(rl); box.appendChild(row);

    var act = el('div', 'su-vn-row su-vn-act'), ok = btn('この内容で確定する', true), no = btn('使わない'), ov = btn(item.typed ? 'すぐに消す' : 'ほかの方の声が入っている');
    act.appendChild(ok); act.appendChild(no); act.appendChild(ov); box.appendChild(act);
    var ask = el('div', 'su-vn-ask'); ask.hidden = true; box.appendChild(ask);
    var msg = el('p', 'su-vn-msg'); msg.setAttribute('role', 'alert'); box.appendChild(msg);

    var edits = [ws, bt, a16, ds, ri].concat(Array.prototype.slice.call(fs.querySelectorAll('input[type=radio]')));
    function lock(on) { busy = on; [ok, no, ov, ab].concat(edits).forEach(function (b) { b.disabled = on; }); Array.prototype.forEach.call(ask.querySelectorAll('button'), function (b) { b.disabled = on; }); }
    function close() { dead = true; if (url) { try { URL.revokeObjectURL(url); } catch (e) { /* 消えていればよい */ } url = ''; } }
    /* 送った後の答えを1か所で受ける。届いたか分からない時は、もう一度押してよい（二重に入らないよう共通 DB が版で断る） */
    function send(name, args, okText) {
      if (busy || dead) return; lock(true); msg.textContent = '';
      rpc(name, args).then(function (d) {
        if (d && d.ok === true) { close(); done(okText, item, args.p_reason === 'othervoice'); return; }
        var c = d && typeof d.error === 'string' ? d.error : '';
        if (c === 'gone' || c === 'conflict') { close(); done(unsure ? '先ほど押した分が届いていた可能性があります。申し送りに入っているか確かめてください（足りない時だけ、もう一度話すか手で書いてください）。' : C.ngText(c), item); return; }
        if (!c) note('答えの形', named('no-error'));
        lock(false); msg.textContent = C.ngText(c);
      }).catch(function (e) { if (!noFn(e) && !refused(e)) note('送る', e); unsure = unsure || !(noFn(e) || refused(e)); lock(false); msg.textContent = friendly(e); if (refused(e)) done('', null); });
    }
    function confirmBox(text, yes, go) {
      ask.textContent = ''; ask.appendChild(el('p', '', text));
      var r = el('div', 'su-vn-row'), y = btn(yes, true), n = btn('やめる'); r.appendChild(y); r.appendChild(n); ask.appendChild(r); ask.hidden = false;
      y.onclick = go; n.onclick = function () { ask.hidden = true; ok.focus(); }; n.focus();
    }
    ok.onclick = function () {
      if (!ws.value) { msg.textContent = '「どなたのこと」を選んでください。'; ws.focus(); return; }
      if (!bt.value.trim()) { msg.textContent = C.ngText('badbody'); bt.focus(); return; }
      if (!ri.value.trim()) { msg.textContent = C.ngText('badreporter'); ri.focus(); return; }
      send('vn_confirm', { p_id: item.id, p_rev: item.rev, p_resident: ws.value === 'none' ? null : Number(ws.value), p_body: bt.value, p_date: ds.value, p_shift: shift(),
        p_after16: shift() === 'day' && a16.checked, p_reporter: ri.value.trim(), p_dist: C.dist(item.body.trim(), bt.value.trim()) }, '確定しました。申し送りに入りました。');
    };
    no.onclick = function () {
      confirmBox('この下書きを使わないことにします。申し送りには入りません。', '使わない', function () { send('vn_reject', { p_id: item.id, p_rev: item.rev, p_reason: 'wrong' }, 'この下書きは使わないことにしました。'); });
    };
    ov.onclick = function () {
      confirmBox(item.typed ? 'この下書きの文をすぐに消します。元に戻せません。' : 'この録音と、録音から作った下書き（同じ録音のほかの分も）をすぐに消します。元に戻せません。', item.typed ? '消す' : '録音ごと消す',
        function () { send('vn_reject', { p_id: item.id, p_rev: item.rev, p_reason: 'othervoice' }, item.typed ? '下書きを消しました。' : '録音と下書きを消しました。'); });
    };
    ab.onclick = function () {
      if (busy || dead) return; lock(true); msg.textContent = '';
      rpc('vn_audio', { p_id: item.id }).then(function (d) {
        if (dead) return; lock(false);
        if (!d || d.ok !== true || typeof d.audio !== 'string') { ab.hidden = true; msg.textContent = d && d.error === 'gone' ? 'この録音はもうありません（保管の日数を過ぎたか、消されました）。' : C.ngText(''); return; }
        var bin = atob(d.audio), u8 = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        url = URL.createObjectURL(new Blob([u8], { type: d.mime }));
        var au = el('audio', 'su-vn-aud'); au.controls = true; au.src = url; au.setAttribute('aria-label', '話した録音'); ar.parentNode.insertBefore(au, ar); ar.hidden = true;
        au.onerror = function () { if (!dead) msg.textContent = 'この端末では、この録音を再生できません。ほかの端末か事務所のパソコンで聞いてください。'; }; au.focus();
        var p = au.play(); if (p && p.catch) p.catch(function () { /* 端末が自動の再生を止めた時は、人が再生を押す */ });
      }).catch(function (e) { note('録音を聞く', e); lock(false); msg.textContent = friendly(e); });
    };
    var first = [ws.value, bt.value, shift(), a16.checked, ds.value].join('\u0001');
    return { node: box, item: item, close: close, focus: function () { ws.focus(); },
      dirty: function () { return !dead && [ws.value, bt.value, shift(), a16.checked, ds.value].join('\u0001') !== first; } };
  }

  /* 一覧。読み直しても、書きかけの下書きは作り直さない */
  function board(host, opts) {
    opts = opts || {};
    var cards = {}, state = { data: null, err: '', gen: 0, me: me() };
    var info = el('p', 'su-vn-note'), live = el('p', 'su-vn-note'), fails = el('div', 'su-vn-list'), box = el('div', 'su-vn-list'), rate = el('p', 'su-vn-note'), seen = el('p', 'su-vn-note'), failSig = '';
    live.setAttribute('role', 'status'); rate.hidden = seen.hidden = true;
    /* 文字にできなかった録音は、下書きより先に見せる（2026-12-31 本人指示） */
    [live, info, fails, box, rate, seen].forEach(function (n) { host.appendChild(n); });

    function changed() { if (opts.onChange) try { opts.onChange(state.data, state.err); } catch (e) { note('帯', e); } }
    function count() { return Object.keys(cards).length; }
    function paint() {
      var d = state.data;
      seen.textContent = d && !state.err && !field() ? C.seenText(d.macSeen, Date.now()) : ''; seen.hidden = !seen.textContent;   // 事務所の画面だけ
      if (state.err) { info.textContent = state.err; changed(); return; }
      if (!d) { info.textContent = '読み込んでいます…'; return; }
      var late = C.lateOf(d, Date.now());
      info.textContent = (count() ? '確かめ待ちの下書きが ' + count() + '件あります。1件ずつ見比べて確定してください。' : '確かめ待ちの下書きはありません。')
        + (d.waiting ? ' 文字にしている途中の録音が ' + d.waiting + '本あります。' + (late ? C.lateText(d, late, Date.now(), field()) : 'ふつうは1分以内に届きます。') : '');
      changed();
    }
    function take(d) {
      var keep = {};
      d.items.forEach(function (it) {
        keep[it.id] = 1;
        if (cards[it.id]) return;
        var c = card(it, d.people, function (text, item, all) {
          if (!item) { wipe(); refresh(); return; }   // ログインが切れた
          /* 録音ごと消した時は、同じ録音のほかの下書きも、書きかけでも画面から外す */
          if (all) Object.keys(cards).forEach(function (k) { if (cards[k].item.clip === item.clip) drop(k); });
          drop(item.id); live.textContent = text; paint(); focusNext(); refresh();
        });
        cards[it.id] = c; box.appendChild(c.node);
      });
      Object.keys(cards).forEach(function (k) {
        if (keep[k]) return;
        if (cards[k].dirty()) live.textContent = 'ほかの端末で確定か取り消しがあった下書きが残っています。確定を押すと一覧から外れます。';
        else drop(k);
      });
      /* 中身が同じなら作り直さない（見回りのたびに、押そうとしたボタンが消えないように） */
      var sig = JSON.stringify(d.failed); if (sig === failSig) return;
      failSig = sig; fails.textContent = '';
      d.failed.forEach(function (f) {
        var s = C.slot(f.at), r = el('div', 'su-vn-card su-vn-row'), b = btn('この録音を消す');
        r.appendChild(el('p', 'su-vn-text', (s ? C.dayText(s.days[0]) + ' ' + s.time : '') + ' の録音（' + f.secs + '秒）は、' + C.clipNg(f.err) + '話し直したら「この録音を消す」を押してください。'));
        var again = btn('もう一度文字にする'), acts = el('div', 'su-vn-row'); again.hidden = !f.again; acts.appendChild(again); acts.appendChild(b);
        again.onclick = function () {
          again.disabled = b.disabled = true;
          rpc('vn_retry', { p_clip: f.clip }).then(function (x) { live.textContent = x && x.ok === true ? 'もう一度、文字にする順番に入れました。' : 'この録音はもうありません。'; refresh().then(function () { if (opts.onRetry) opts.onRetry(f.clip); }); })
            .catch(function (e) { again.disabled = b.disabled = false; note('もう一度文字にする', e); live.textContent = friendly(e); });
        };
        b.onclick = function () { b.disabled = true; clear(f.clip, 'wrong').then(function (a) { b.disabled = false; live.textContent = a.text; refresh(); }); };
        r.appendChild(acts); fails.appendChild(r);
      });
    }
    function drop(k) { if (!cards[k]) return; cards[k].close(); cards[k].node.remove(); delete cards[k]; }
    /* ログインが切れた・別の人に変わった時は、書きかけでも全部外す（前の人の下書きを次の人に見せない） */
    function wipe() { Object.keys(cards).forEach(drop); fails.textContent = ''; failSig = ''; state.data = null; rate.hidden = seen.hidden = true; live.textContent = ''; }
    function focusNext() { var k = Object.keys(cards)[0]; if (k) cards[k].focus(); else if (opts.onEmpty) opts.onEmpty(); }
    function refresh() {
      var my = ++state.gen, now = me();
      if (now !== state.me) { wipe(); state.me = now; if (opts.onUser) opts.onUser(); }
      return rpc('vn_list', { p_kind: KIND }).then(function (raw) {
        if (my !== state.gen) return;
        var d = C.normList(raw);
        if (!d) throw named('shape');
        state.data = d; state.err = ''; take(d); paint(); return true;   // この答えを画面に出した
      }).catch(function (e) {
        if (my !== state.gen) return;
        if (!noFn(e) && !refused(e)) note('一覧', e);
        if (refused(e)) wipe();
        state.err = friendly(e); state.code = noFn(e) ? 'nofn' : refused(e) ? 'refused' : 'net'; paint();
      });
    }
    function stats() {
      return rpc('vn_stats', { p_kind: KIND, p_days: 30 }).then(function (s) { rate.textContent = C.ratesText(s); rate.hidden = false; })
        .catch(function (e) { rate.hidden = true; if (!noFn(e) && !refused(e)) note('直した率', e); });
    }
    paint();
    return { wipe: wipe, refresh: refresh, stats: stats, count: count, state: state, say: function (t) { live.textContent = t; }, focusFirst: focusNext,
      dirty: function () { return Object.keys(cards).some(function (k) { return cards[k].dirty(); }); } };
  }
  /* 録音ごと消す → { gone: もう無いと確かめられた, text: 画面に出す文 } */
  function clear(clip, reason) {
    return rpc('vn_drop', { p_clip: clip, p_reason: reason }).then(function (d) {
      return d && d.ok === true ? { gone: true, text: '録音を消しました。' } : d && d.error === 'gone' ? { gone: true, text: 'この録音はもうありません。' } : { gone: false, text: C.ngText('') };
    }).catch(function (e) { note('録音を消す', e); return { gone: false, text: 'まだ消せていません。' + friendly(e) }; });
  }
  function leaveGuard(dirty) {
    window.addEventListener('beforeunload', function (e) { if (!window.SUVoice.leaving && dirty()) { e.preventDefault(); e.returnValue = ''; } });
  }

  function field() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }
  /* 帯（事務所の画面）。事務所・管理者としてログインしている時だけ。0件・使えない時は何も出さない */
  function band(host) {
    try {
      if (!host || !hasSession() || field()) return;
      var b = el('div', 'su-vn-band'), t = el('p', 'su-vn-text'), go = btn('見比べて確定する', true);
      b.hidden = true; b.setAttribute('role', 'status'); b.appendChild(t); b.appendChild(go); host.appendChild(b);
      var win = el('dialog', 'su-vn-win'), head = el('div', 'su-vn-win-h'), h = el('h2', '', '届いた申し送りの下書き'), x = btn('閉じる'), body = el('div', 'su-vn-win-b');
      h.id = 'su-vn-win-t'; win.setAttribute('aria-labelledby', h.id);
      head.appendChild(h); head.appendChild(x); win.appendChild(head); win.appendChild(body); document.body.appendChild(win);
      var at = 0, list = board(body, { onChange: function (d, err) {
        if (err || !d) { b.hidden = true; return; }
        var n = list ? list.count() : 0;
        t.textContent = C.bandText(n, d.failed.length, C.lateOf(d, Date.now())); b.hidden = !t.textContent;
        go.textContent = n ? '見比べて確定する' : '開いて確かめる';
      }, onEmpty: function () { x.focus(); } });
      /* 役割は毎回確かめる（部品の短い控えを使う）。現場の端末・現場のアカウント・ログインなしでは通信も帯も無し */
      var again = function () {
        at = Date.now();
        if (field() || !hasSession()) { hide(); return Promise.resolve(); }
        return auth().then(function (A) { return A.check(); }).then(function (r) {
          if (r && r.status === 'ok' && (r.role === 'admin' || r.role === 'office')) return list.refresh();
          hide();
        }).catch(function (e) { note('役割', e); });
      };
      var hide = function () { list.wipe(); b.hidden = true; if (win.open) win.close(); };
      go.onclick = function () { win.showModal(); list.say(''); list.stats(); list.focusFirst(); };
      x.onclick = function () { win.close(); };
      win.addEventListener('close', function () { if (!b.hidden) go.focus(); });
      document.addEventListener('visibilitychange', function () { if (!document.hidden && Date.now() - at > 120000) again(); });
      /* 開いたままの画面でも知らせが出るよう、見えている間は2分ごとに見る。窓で待っている録音がある間は10秒ごと（2026-12-31） */
      setInterval(function () { if (!document.hidden && Date.now() - at >= (win.open && list.state.data && list.state.data.waiting ? 10000 : 120000)) again(); }, 5000);
      leaveGuard(list.dirty);
      again();
    } catch (e) { note('帯を出す', e); }
  }

  window.SUVoice = { band: band, list: board, rpc: rpc, clear: clear, me: me, friendly: friendly, leaveGuard: leaveGuard, noFn: noFn, refused: refused };
})();
