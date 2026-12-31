/* voice-note.js — 「話して残す」の画面（voice-note.html・2026-12-23 本人指示・文と位置は仮置き）。
   現場の端末・現場のアカウントでも使う。話した録音をメモリの中で作り、共通 DB の非公開の置き場（統合 0250 の vn_send）へ送るだけ。
   録音・文字・氏名は端末に残さない（送れなかった録音も、画面を開いている間だけメモリに持つ）。外部の AI へは送らない。
   入居者の名簿は読まない（下書きが届いている時だけ、共通 DB が「どなたのこと」を選ぶための名前＝現場は姓だけを一緒に返す）。 */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  var C = window.VoiceCalc, V = window.SUVoice;
  var st = { mode: 'idle', rec: null, stream: null, parts: [], t0: 0, tick: null, clip: null, lastId: '', gen: 0, off: false, me: '', why: '', lock: null, ear: null, dev: '', devName: '', sentAt: 0, sent: [] };
  var list = null, timer = null;

  function note(where, e) { try { if (window.SUErrors && SUErrors.note) SUErrors.note('話して残す: ' + where, e); } catch (x) { /* 記録できなくても止めない */ } }
  function gateText(t) { $('v-gate').hidden = false; $('v-gate').textContent = t; }
  function say(t, bad) { $('v-msg').textContent = bad ? t : ''; $('v-say').textContent = bad ? '' : t; }
  function policy() { var s = null; try { s = window.SUFacility && SUFacility.section ? SUFacility.section('voiceNote') : null; } catch (e) { note('日数', e); } return C.policyOf(s); }

  function paint() {
    var m = st.mode;
    $('v-start').hidden = m !== 'idle' && m !== 'toss'; $('v-ask').hidden = m !== 'ask'; $('v-start').disabled = st.off || m === 'toss';
    $('v-rec').hidden = m !== 'rec'; $('v-wait').hidden = m !== 'send'; $('v-left').hidden = m !== 'left';
    $('v-undo').hidden = !(m === 'idle' && st.lastId);
    $('v-how').hidden = m === 'rec'; $('v-dev').hidden = !(m === 'idle' && st.dev); $('v-dev-t').textContent = '次も「' + st.devName + '」で録ります。';
    livePaint();
  }
  function free() {
    if (st.tick) { clearInterval(st.tick); st.tick = null; }
    if (st.stream) { st.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* 止まっていればよい */ } }); st.stream = null; }
    if (st.lock) { try { st.lock.release().catch(function () { /* もう外れていればよい */ }); } catch (e) { /* もう外れていればよい */ } st.lock = null; }
    if (st.ear) { try { st.ear.ctx.close().catch(function () { /* もう閉じていればよい */ }); } catch (e) { /* もう閉じていればよい */ } st.ear = null; }
    st.rec = null; $('v-quiet').hidden = true;
  }
  /* マイクに音が来ているかを、録音の間だけ見る（音の大きさだけ・中身は見ない・残さない・2026-12-24）。
     マイクの選び違いや消音だと、録音は「無音のまま」進み、文字にする時まで気づけなかった。
     音の仕組みが動かない・途中で止まった時は、測れた時間（secs）が実際の時間に追いつかない。その時は無音と言わず、棒も出さず、今までどおり送る */
  var QUIET = 0.001, QUIET_SECS = 3, LAG = 1.5;   // 静かな部屋の音（約0.004）より小さい＝マイクから何も来ていない
  function ear() {                     // 押した操作の中で作る（iPhone は、後から作ると動かないことがある）
    try {
      var c = new (window.AudioContext || window.webkitAudioContext)();
      if (c.state !== 'running') c.resume().catch(function () { /* 動かなければ測らない */ });
      return { ctx: c, node: null, buf: null, top: 0, secs: 0, last: 0, t0: 0 };
    } catch (e) { return null; }
  }
  function hear(s) {
    var e = st.ear; if (!e) return;
    try {
      var n = e.ctx.createAnalyser(), z = e.ctx.createGain(); n.fftSize = 16384; z.gain.value = 0;
      e.ctx.createMediaStreamSource(s).connect(n); n.connect(z); z.connect(e.ctx.destination);   // 音量0で出口までつなぐ（つながないと測らないブラウザがある）
      e.buf = new Uint8Array(n.fftSize); if (n.getFloatTimeDomainData) e.buf = new Float32Array(n.fftSize);
      e.node = n; e.last = e.ctx.currentTime; e.t0 = performance.now();
    } catch (x) { note('音の大きさ', x); e.node = null; }
  }
  function level() {
    var e = st.ear, pk = 0, i, f;
    if (e && e.node && e.ctx.state === 'running') {
      f = e.buf instanceof Float32Array;
      if (f) e.node.getFloatTimeDomainData(e.buf); else e.node.getByteTimeDomainData(e.buf);
      for (i = 0; i < e.buf.length; i++) pk = Math.max(pk, Math.abs(f ? e.buf[i] : (e.buf[i] - 128) / 128));
      e.secs += e.ctx.currentTime - e.last; e.last = e.ctx.currentTime; if (pk > e.top) e.top = pk;
      $('v-lv').style.width = Math.round(100 * Math.min(1, Math.max(0, 1 + Math.log(pk || 1e-6) / Math.LN10 / 2.5))) + '%';
    }
    $('v-meter').style.visibility = measured() ? 'visible' : 'hidden';
    var q = silent(QUIET_SECS), box = $('v-quiet');
    if (!q) box.hidden = true;
    else if (box.hidden) { box.hidden = false; mics(); if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' }); }
  }
  /* 始めから今まで、とぎれずに測れているか */
  function measured() { var e = st.ear; return !!(e && e.node && e.ctx.state === 'running' && e.secs > 0 && (performance.now() - e.t0) / 1000 - e.secs < LAG); }
  function silent(min) { return measured() && st.ear.secs >= min && st.ear.top < QUIET; }
  /* ほかのマイクを並べる。押すと、今の無音の録音（まだどこにも送っていない）を捨てて、そのマイクで録り直す */
  function mics() {
    var box = $('v-mics'), my = st.gen, tr = st.stream && st.stream.getAudioTracks()[0], cur = tr && tr.getSettings ? tr.getSettings() : {}, def = !cur.deviceId || cur.deviceId === 'default' || cur.deviceId === 'communications', nm = (tr && tr.label) || '';
    box.textContent = ''; $('v-mics-t').hidden = true;
    if (!navigator.mediaDevices.enumerateDevices) return;
    navigator.mediaDevices.enumerateDevices().then(function (a) {
      if (my !== st.gen) return;
      a.filter(function (d) { return d.kind === 'audioinput' && d.label && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && d.deviceId !== cur.deviceId && !(def && nm.slice(-d.label.length) === d.label); }).slice(0, 4).forEach(function (d) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'su-vn-btn'; b.textContent = d.label;
        b.onclick = function () { if (st.mode !== 'rec') return; st.gen++; try { st.rec.stop(); } catch (e) { /* 止まっていればよい */ } free(); st.parts = []; st.mode = 'idle'; st.dev = d.deviceId; st.devName = d.label; start(); };
        box.appendChild(b); $('v-mics-t').hidden = false;
      });
    }).catch(function (e) { note('マイクの一覧', e); });
  }
  /* 録音中だけ、画面が自動で消えないようにする（対応している端末だけ・できなくても録音は続ける） */
  function awake(my) {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request('screen').then(function (l) { if (my === st.gen && st.rec) st.lock = l; else l.release(); }).catch(function () { /* 対応していない・電池が少ない時は、今までどおり */ });
    } catch (e) { /* 対応していない端末 */ }
  }
  function micNg(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'マイクを使う許可がありません。端末の設定でこの画面のマイクを「許可」にしてから、もう一度押してください。';
    if (n === 'NotFoundError') return 'マイクが見つかりません。マイクのある端末で開いてください。';
    return 'マイクを使えませんでした。ほかのアプリがマイクを使っていないか確かめて、もう一度押してください。';
  }
  function start() {
    if (st.mode !== 'idle' || st.off) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof window.MediaRecorder !== 'function') { say('この端末では録音できません。新しい端末かブラウザで開いてください。', true); return; }
    var mime = C.pickMime(function (m) { return MediaRecorder.isTypeSupported(m); });
    if (!mime) { say('この端末では録音できません。新しい端末かブラウザで開いてください。', true); return; }
    st.mode = 'ask'; st.lastId = ''; st.why = ''; st.me = V.me(); st.ear = ear(); say('マイクを使う許可を聞かれたら「許可」を押してください。'); paint();
    var my = ++st.gen;
    navigator.mediaDevices.getUserMedia({ audio: Object.assign({ echoCancellation: true, noiseSuppression: true, channelCount: 1 }, st.dev ? { deviceId: { exact: st.dev } } : {}) }).then(function (s) {
      if (my !== st.gen || document.hidden) { if (my === st.gen) quit('画面が隠れたため、録音を始めませんでした。もう一度「話し始める」を押してください。'); s.getTracks().forEach(function (t) { t.stop(); }); return; }
      st.stream = s; st.parts = []; hear(s);
      var tr = s.getAudioTracks()[0]; $('v-mic').textContent = tr && tr.label ? '使っているマイク：' + tr.label : ''; $('v-lv').style.width = '0';
      var r = new MediaRecorder(s, { mimeType: mime, audioBitsPerSecond: 32000 }), at = Date.now(), t0 = performance.now();
      st.rec = r;
      r.ondataavailable = function (e) { if (my === st.gen && e.data && e.data.size) st.parts.push(e.data); };
      r.onerror = function (e) { note('録音', e && e.error); };
      r.onstop = function () { if (my === st.gen) stopped(mime, at, (performance.now() - t0) / 1000); };
      r.start(1000);
      st.mode = 'rec'; say(''); awake(my); paint(); $('v-end').focus();
      var show = function () {
        var sec = (performance.now() - t0) / 1000;
        $('v-clock').textContent = C.clock(sec) + ' ／ ' + C.clock(C.MAX_SECS);
        level();
        if (sec >= C.MAX_SECS) finish('full');
      };
      show(); st.tick = setInterval(show, 250);
    }).catch(function (e) { if (my !== st.gen) return; var picked = st.dev && e && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError'); free(); st.mode = 'idle'; if (picked) st.dev = ''; paint();
      if (picked) { say('選んだマイクが見つかりません。もう一度「話し始める」を押すと、いつものマイクで録ります。', true); return; }
      if (!e || (e.name !== 'NotAllowedError' && e.name !== 'NotFoundError')) note('マイク', e); say(micNg(e), true); });
  }
  /* 許可を待っている間にやめる */
  function quit(t) { st.gen++; free(); st.mode = 'idle'; paint(); say(t, !!t); if (!document.hidden) $('v-start').focus(); }
  /* why: send＝話し終わった／full＝長さいっぱい／hide＝画面が隠れた（送らずに人に聞く） */
  function finish(why) { if (st.mode !== 'rec' || !st.rec || st.rec.state === 'inactive') return; st.why = why; if (st.tick) { clearInterval(st.tick); st.tick = null; } st.rec.stop(); }
  var NOVOICE = 'マイクに声が入っていなかったようです。「この録音を消す」を押し、マイクを確かめて話し直してください。録音中に「声の大きさ」の棒が動いていた時は「この録音を送る」を押してください。';
  function stopped(mime, at, sec) {
    var parts = st.parts, why = st.why || 'mic', q = silent(.8); st.parts = []; st.why = ''; free();
    if (sec < 1) { st.mode = 'idle'; paint(); say('短すぎて録音できませんでした。もう一度「話し始める」を押してください。', true); return; }
    st.clip = { req: newKey(), blob: new Blob(parts, { type: C.baseMime(mime) }), mime: C.baseMime(mime), at: new Date(at).toISOString(), secs: Math.min(300, Math.max(1, Math.round(sec))), sent: false, me: st.me };
    if (why === 'hide' || why === 'mic') { st.mode = 'left'; paint(); say((why === 'hide' ? '画面が隠れたため' : 'マイクが止まったため') + '、録音を止めました。' + (q ? NOVOICE : 'ここまでの分を送るか、消すかを選んでください。'), true); return; }
    if (q) { st.mode = 'left'; paint(); say('まだ送っていません。' + NOVOICE, true); return; }
    send(why === 'full' ? '3分たったので、ここまでを送ります。続きはもう一度話してください。' : '');
  }
  function newKey() { var a = new Uint8Array(16); window.crypto.getRandomValues(a); return 'vn-' + Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function b64(blob) {
    return new Promise(function (ok, ng) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1] || ''); }; r.onerror = function () { ng(r.error); }; r.readAsDataURL(blob); });
  }
  /* 送る。sent は「1度でも送ろうとした」印（答えが届かなくても、置き場に入っているかもしれない） */
  function post(c) {
    var p = policy();
    return b64(c.blob).then(function (a) {
      c.sent = true;
      return V.rpc('vn_send', { p_req: c.req, p_kind: 'handover', p_spoken_at: c.at, p_secs: c.secs, p_mime: c.mime, p_audio: a, p_audio_days: p.audioDays, p_draft_days: p.draftDays });
    });
  }
  var OTHER = 'ログインしている人が変わったため、前の人の録音は送れません。「この録音を消す」を押してください。';
  function send(pre) {
    var c = st.clip; if (!c || st.mode === 'send') return;
    if (c.me !== V.me()) { st.mode = 'left'; paint(); say(OTHER, true); return; }
    st.mode = 'send'; paint(); say(pre || '');
    post(c).then(function (d) {
      if (d && d.ok === true) { st.clip = null; st.sentAt = Date.now(); st.lastId = String(d.id || ''); if (st.lastId) st.sent.push(st.lastId); st.mode = 'idle'; paint(); say((pre ? pre + ' ' : '') + '送りました。文字になると下に届きます（ふつうは1分以内）。届くまで、この画面を開いておいてください。'); look(); return; }
      var code = d && d.error; st.mode = 'left'; c.sent = false;   // 断られた＝置き場に入っていない
      if (code === 'badaudio' || code === 'toobig' || code === 'badreq') { st.clip = null; st.mode = 'idle'; }
      paint(); say(C.ngText(code), true);
    }).catch(function (e) { if (!V.noFn(e) && !V.refused(e)) note('送る', e); st.mode = 'left'; paint(); say('送れたか確かめられません。' + V.friendly(e), true); });
  }
  function gone(t) { st.clip = null; st.parts = []; st.why = ''; st.mode = 'idle'; paint(); say(t); $('v-start').focus(); }
  /* 消す。1度でも送ろうとした録音は、同じ印で送り直して番号をもらい、置き場からも消す。確かめられない間は「消した」と言わない */
  function toss() {
    var c = st.clip;
    if (!c || !c.sent) { st.gen++; if (st.rec) { try { st.rec.stop(); } catch (e) { /* 止まっていればよい */ } } free(); gone('録音を消しました。どこにも残っていません。'); return; }
    if (c.me !== V.me()) { gone('この端末の録音は消しました。前の人が送った分が置き場に残っているかもしれません。事務所の人に、届いた下書きから消してもらってください。'); return; }
    st.mode = 'send'; paint(); say('置き場に届いた分も消しています…');
    post(c).then(function (d) {
      if (d && d.ok === true) return V.clear(String(d.id || ''), 'othervoice');
      return { gone: true, text: '録音を消しました。' };   // 断られた＝置き場に入っていない
    }).then(function (a) { if (a.gone) { gone('録音を消しました。置き場にも残っていません。'); look(); } else throw a; })
      .catch(function (e) { st.mode = 'left'; paint(); say('消せたか確かめられません。電波を確かめて、もう一度「この録音を消す」を押してください。', true); if (e && e.name) note('消す', e); });
  }
  function undo() {
    var id = st.lastId; if (!id || st.mode !== 'idle') return; st.mode = 'toss'; paint(); $('v-undo').hidden = false; $('v-undo-b').disabled = true;
    V.clear(id, 'othervoice').then(function (a) { if (a.gone) { st.lastId = ''; st.sent = st.sent.filter(function (x) { return x !== id; }); } st.mode = 'idle'; $('v-undo-b').disabled = false; paint(); say(a.text, !a.gone); look(); });
  }
  /* ── 話しながら字が出る欄（2026-12-31 本人指示）──
     端末に付いている音声入力（キーボードのマイク）で打つ、ただの文の欄。この画面は音に触れない。文はメモリの中だけに持ち、端末に残さない。
     下書きにする時は、同じ印（p_req）で送り直して二重に入れない。確定は今までどおり下の一覧で1件ずつ */
  var live = { req: '', at: '', me: '', body: '', said: '', busy: false, unsure: false, last: '', doneAt: 0 };
  /* 録音の間は使わせない（音声入力を始めると、録音のマイクが止まることがある）。届いたか分からない間は文を直させない（直すと2件になる） */
  function livePaint() {
    var rec = st.mode === 'ask' || st.mode === 'rec' || st.mode === 'send', off = rec || live.busy;
    $('v-live-open').disabled = $('v-live-t').disabled = rec; $('v-live-t').readOnly = live.busy || live.unsure; $('v-live-b').disabled = $('v-live-x').disabled = off;
    $('v-live-b').textContent = live.unsure ? 'もう一度送る' : 'この文を下書きにする';
  }
  function liveSay(t, bad) { $('v-live-msg').textContent = bad ? t : ''; $('v-live-say').textContent = bad ? '' : t; }
  function liveOpen() { $('v-live').hidden = false; $('v-live-open').hidden = true; liveSay(''); $('v-live-t').focus(); }
  function liveClear(t) { live.req = live.at = live.me = live.body = live.said = ''; live.busy = live.unsure = false; $('v-live-t').value = ''; livePaint(); liveSay(t || ''); }
  function liveClose() { liveClear(''); $('v-live').hidden = true; $('v-live-open').hidden = false; $('v-live-open').focus(); }
  /* 欄から離れて音声入力を終わらせ、最後の言葉が入って字が止まってから進む（長くても2秒） */
  function settle(go) {
    var t = $('v-live-t'), was = t.value, n = 0, same = 0; t.blur();
    var id = setInterval(function () { same = t.value === was ? same + 1 : 0; was = t.value; if (same >= 3 || ++n >= 16) { clearInterval(id); go(); } }, 125);
  }
  var LIVE_OTHER = 'ログインしている人が変わったため、前の人の文は消しました。', LIVE_LEFT = '前の人が送った分が届いているかもしれません。事務所の人に、届いた下書きを確かめてもらってください。';
  function liveOther() { var u = live.unsure; liveClear(''); liveSay(LIVE_OTHER + (u ? LIVE_LEFT : ''), true); }
  function liveWrite() { return V.rpc('vn_write', { p_req: live.req, p_kind: 'handover', p_spoken_at: live.at || new Date().toISOString(), p_body: live.body, p_said: live.said, p_draft_days: policy().draftDays }); }
  function liveSend() {
    if (live.busy || $('v-live-b').disabled) return;
    if (live.unsure) { liveGo(); return; }
    live.busy = true; livePaint(); $('v-live-t').readOnly = false;   // 音声入力の最後の言葉を受ける
    settle(function () {
      var said = $('v-live-t').value.trim(), body = C.tidy(said);
      live.busy = false; livePaint();
      if (!body) { liveSay('まだ字が入っていません。キーボードのマイクの印を押してから話してください。', true); $('v-live-t').focus(); return; }
      if (body.length > 2000) { liveSay('長すぎます。2000字までに分けてください。', true); return; }
      live.req = newKey(); live.body = body; live.said = said; if (!live.me) live.me = V.me();
      liveGo();
    });
  }
  function liveGo() {
    if (live.me !== V.me()) { liveOther(); return; }
    live.busy = true; livePaint(); liveSay('下書きにしています…');
    var my = live.req;
    liveWrite().then(function (d) {
      if (my !== live.req) return;
      if (d && d.ok === true) { live.last = live.said; live.doneAt = Date.now(); liveClear('下書きにしました。下で確かめて確定してください。'); look(); return; }
      liveBack(d && d.error === 'full' ? '確かめ待ちの下書きがいっぱいです。下の下書きを確定するか消してから、もう一度押してください。' : C.ngText(d && d.error), false);
    }).catch(function (e) {
      if (my !== live.req) return;
      if (V.noFn(e)) { liveBack('この欄はまだ使えません（データベースの準備待ち）。「話し始める」から録音してください。', false); return; }
      if (V.refused(e)) { liveBack(V.friendly(e), false); return; }
      note('話しながらの下書き', e); liveBack('届いたか確かめられません。' + V.friendly(e) + '「もう一度送る」を押しても、二重には入りません。', true);
    });
  }
  function liveBack(t, unsure) { live.busy = false; live.unsure = unsure; livePaint(); liveSay(t, true); }
  /* やめる。届いたか分からない文は、同じ印で送り直して番号をもらい、置き場からも消す。確かめられない間は「消した」と言わない */
  function liveStop() {
    if (!$('v-live-t').value.trim()) { liveClose(); return; }
    SUDialog.confirm('書いた文を消して閉じますか？').then(function (ok) {
      if (!ok || live.busy) return;
      if (!live.unsure) { liveClose(); return; }
      if (live.me !== V.me()) { liveOther(); return; }
      var my = live.req; live.busy = true; livePaint(); liveSay('届いた分も消しています…');
      liveWrite().then(function (d) { return d && d.ok === true ? V.clear(String(d.id || ''), 'wrong') : { gone: true }; }).then(function (a) {
        if (my !== live.req) return;
        if (!a.gone) throw a;
        liveClose(); look();
      }).catch(function (e) { if (my !== live.req) return; if (e && e.name) note('文を消す', e); liveBack('消せたか確かめられません。電波を確かめて、もう一度「やめる」を押してください。', true); });
    });
  }
  function liveInit() {
    var ua = navigator.userAgent; if (!C.canDictate(ua)) return;
    $('v-live-w').hidden = false;
    $('v-live-how').textContent = C.isMac(ua, navigator.maxTouchPoints || 0) ? '下の欄を押し、キーボードのマイクの印のキー（F5）を押してから話してください。話しながら字が出ます。'
      : '下の欄を押し、キーボードのマイクの印を押してから話してください。話しながら字が出ます。';
    $('v-live-open').onclick = liveOpen; $('v-live-b').onclick = liveSend;
    $('v-live-x').onclick = liveStop;
    $('v-live-t').addEventListener('input', function () {
      var t = $('v-live-t');
      if (live.last && Date.now() - live.doneAt < 3000 && t.value.trim() === live.last) t.value = '';   // 送り終えた文を、音声入力が書き戻した時
      if (!live.busy) liveSay('');
      if (!t.value) live.at = live.me = ''; else if (!live.at) { live.at = new Date().toISOString(); live.me = V.me(); }
    });
  }

  function office() { try { return localStorage.getItem('su_device_role') !== 'field'; } catch (e) { return false; } }
  /* この画面で送った録音が文字にならずに終わったら、話した人へその場で知らせる（2026-12-31 本人指示）。話している間は待ち、終わってから出す */
  function tell(d) {
    if (st.mode !== 'idle') return;
    var bad = st.sent.filter(function (id) { return d.failed.some(function (f) { return f.clip === id; }); });
    if (bad.length) {
      var last = bad.indexOf(st.lastId) >= 0;
      st.sent = st.sent.filter(function (id) { return bad.indexOf(id) < 0; });
      if (last) st.lastId = '';
      paint(); say((last ? 'いま送った録音は、' : '先に送った録音は、') + C.CLIP_FAIL, true);
    }
    if (!d.waiting) st.sent = [];   // 残りは文字になったか、消された
  }
  /* 送った後だけ、届いたかを見る（始めは3秒ごと・長く待つ時は間を空ける・待っている録音が無くなったらやめる・画面が隠れている間は休む） */
  function look() {
    if (timer) { clearTimeout(timer); timer = null; }
    return list.refresh().then(function (fresh) {
      if (list.state.code === 'nofn' && list.state.err) { st.off = true; paint(); }
      var d = list.state.data, ng = !!list.state.err;
      if (d && !ng && fresh === true) tell(d);   // 追い越された古い答えでは決めない
      /* 待っている録音がある間・この画面で送った分の結果がまだの間・通信できなかった時は、続けて見る。事務所の端末は、開いたままでも知らせが出るよう1分ごとに見る */
      if (ng && list.state.code !== 'net') return;
      var ms = ng || d && d.waiting || st.sent.length ? C.lookMs(waited(d ? d.oldest : '')) : office() ? 60000 : 0;
      if (timer) clearTimeout(timer);
      timer = null; if (ms) timer = setTimeout(function () { if (document.hidden) { timer = null; return; } look(); }, ms);
    });
  }
  /* 待っている時間。置き場の時計が端末より進んでいて測れない時は、この画面で送った時から数える（送っていなければ長く待っている扱い） */
  function waited(oldest) { var n = Date.now(), o = Date.parse(oldest) || 0; if (o > n) o = 0; return n - Math.max(o, st.sentAt); }
  function dirty() { return st.mode === 'rec' || st.mode === 'send' || !!st.clip || !!$('v-live-t').value.trim() || (list ? list.dirty() : false); }

  function open() {
    $('v-gate').hidden = true; $('v-app').hidden = false;
    var p = policy();
    $('v-days').textContent = '録音は当社の非公開の置き場へ送り、事務所の Mac の中だけで文字にします（外部の AI へは送りません）。文字にした後、'
      + (p.audioDays ? p.audioDays + '日で録音を消します' : '1時間以内に録音を消します') + '。確定していない下書きは' + p.draftDays + '日で消えます。';
    $('v-start').onclick = start; $('v-end').onclick = function () { finish('send'); }; $('v-stop').onclick = toss;
    $('v-again').onclick = function () { send(''); }; $('v-toss').onclick = toss; $('v-undo-b').onclick = undo; $('v-dev-b').onclick = function () { st.dev = ''; paint(); $('v-start').focus(); };
    list = V.list($('v-list'), { onEmpty: function () { $('v-start').focus(); }, onRetry: function (clip) { st.sent.push(clip); st.sentAt = Date.now(); look(); }, onUser: function () { st.lastId = ''; st.sent = []; if (live.me && live.me !== V.me()) liveOther(); paint(); if (st.mode === 'left') say(OTHER, true); } });
    $('v-ask-b').onclick = function () { quit(''); };
    document.addEventListener('visibilitychange', function () { if (document.hidden) { if (st.mode === 'ask') quit('画面が隠れたため、録音を始めませんでした。もう一度「話し始める」を押してください。'); else finish('hide'); } else look(); });
    /* 画面を離れたら録音を捨てる。「戻る」で同じ画面に戻った時は、残っていないことを伝える */
    var cut = false;
    window.addEventListener('pagehide', function () { if (st.rec) { st.gen++; free(); st.parts = []; st.mode = 'idle'; cut = true; paint(); } });
    window.addEventListener('pageshow', function (e) { V.leaving = false; if (e.persisted) { if (cut) say('画面を離れたため、話していた録音は残っていません。もう一度話してください。', true); cut = false; look(); } });
    V.leaveGuard(dirty);
    /* iPhone の Safari では beforeunload を当てにできないので、見出しのリンクは押した時に確かめる */
    document.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('header a[href]') : null;
      if (!a || !dirty()) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      SUDialog.confirm('送っていない録音か文、または確定していない直しがあります。捨てて移りますか？').then(function (ok) { if (ok) { V.leaving = true; location.href = a.href; } });
    }, true);
    liveInit(); paint(); look();
    try { if (window.SUPerf) SUPerf.ready(); } catch (e) { note('速さの記録', e); }
  }
  function boot() {
    if (!window.SUAppGate || !C || !V || !window.SUDialog) { gateText('画面の部品を読み込めませんでした。ページを読み込み直してください。'); return; }
    SUAppGate.run('voice-note', { dirty: dirty }).then(function (ok) { if (ok) open(); }).catch(function (e) { note('起動', e); gateText('「話して残す」を開けませんでした。ページを読み込み直してください。'); });
  }
  if (window.SUFacility && typeof SUFacility.onReady === 'function') SUFacility.onReady(boot); else boot();
})();
