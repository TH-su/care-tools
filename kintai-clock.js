/* kintai-clock.js — タブレットの出勤・退勤の打刻（2026-11-18 新設・凍結仕様 ~/Claude/Work/勤怠管理アプリ/ROOT.md v1）
 * ════════════════════════════════════════════════════════════════
 * ・番号（4〜6桁）を入れる → 名前と「出勤」「退勤」→ 押すと4秒だけ結果を出して最初へ（押せばすぐ次へ）。30秒触らなければ最初へ
 * ・v2（2026-11-19・ROOT-v2-polish.md の D）: 最後の打刻が今日でない時は日付つきで出す／強調と逆（出勤中に出勤・
 *   退勤済みに退勤）は画面の中で1回だけ確かめる／完了は枠全体を色で塗り短い音を鳴らす／画面を消さない（Wake Lock）／
 *   番号の止め（busy）の時も控える／「消す」は画面に出した控えだけ／暗い表示。今日の予定は lookup が返さないので出さない
 * ・v3（2026-11-19・ROOT-v3-clock-flow.md）: 最初の画面（待受）は特大の「出勤」「退勤」→ 氏名を選ぶ → パスコード（＝打刻の番号）→ 完了。
 *   照合は kintai_clock_check（選んだ人と番号が合うか）。合えば v2 と同じ逆押しの確かめ・送信・控え・完了画面を通る。
 *   名簿（kintai_clock_roster）が読めない時は、待受のボタンから v2 の番号の流れ（番号→名前→出勤/退勤）へ。番号の流れはそのまま残す
 * ・氏名の並び（2026-12-23 本人指示）: いつもは入職順（左から右・上から下）。「五十音順」を押すと、あ行・か行…に分けて出す。
 *   待受へ戻るたびに入職順に戻す（共有のタブレットなので、次の人に前の人の選び方を残さない・端末にも残さない）。
 *   順番は名簿（統合 0251 の hire_order・kana_order・kana_row）が数字で返す（番号・入職日・ふりがなは受け取らない）。
 *   順番の無い名簿（0251 の前）は今までの名前順で出し、並びのボタンを出さない
 * ・パスコードは英数字4〜6文字。はじめは誕生日の月日4桁（職員マスタに誕生日が無い人は今までの番号）で、本人が「自分の勤怠」で決めた人はその物だけ（2026-12-24 代表者の指示・統合 0255・0256）。
 *   どれを使う人かは画面に出さず、欄はいつも「4〜6桁の番号」・誕生日の案内は出さない（本人指示 2026-12-24）。合うかを決めるのはデータベースだけ（画面では形だけを見る）。
 *   英字は「英字も入れる」を押した時だけボタンを出す（大文字と小文字は同じ物として扱う・押した状態は次の人に残さない）
 *   同じパスコードの人がいるので、名前を選んだ打刻は「選んだ人」も一緒に送る（sendPunch）。番号だけの打刻は、同じ番号の人が2人以上いると many で断られる
 * ・5分触らなければ画面を消す（2026-12-25 本人指示）: 待受を真っ黒の覆いにし、「画面を消さない」（Wake Lock）を放す。放すと iPad の「自動ロック」が効き、本体の画面も消える
 *   （ウェブの画面から本体の画面を直接消すことはできない）。どこかを押すと待受へ戻る（その1回は打刻のボタンに当てない）。本体が点いて画面が戻った時は、押さなくても待受を出す。
 *   送信待ちの打刻がある間は、覆いだけ出して本体は眠らせない（眠ると送り直しが止まるため）。送り終えたら放す
 * ・打刻を捨てない（2026-12-25 本人指示「データが確実に残る状態に」）: 送る時・確かめる時の失敗は、通信のほか、サーバーの不調・ログイン切れ・番号の止めでも必ず端末に控えて送り直す。
 *   控えは1件ずつ送り、1件が失敗しても次を送る。後で断られた控え（パスコード違い・古すぎるなど）は、データベースにも残り（統合 0263）、事務所の勤怠管理に知らせが出る
 * ・新しい版が公開されたら、待受で1分以上だれも触らず、送信待ちが無い時に自分で読み込み直す。起動の時に通信できず開けなかった時も、自分で試し直す
 * ・時刻はデータベースの時計（端末の時計を信じない）。通信できない時は端末に控え、つながったら端末の時刻の印つきで送る
 * ・端末に残すのは「番号・出勤か退勤か・控えの番号・端末の時刻」と、名前を選んだ打刻の「選んだ人の職員ID」だけ（名前・名簿は残さない＝CLAUDE.md §2-5・§3）。
 *   番号（パスコード）を残すのは送るまで。送れなかった打刻へ移す時、職員ID のある控えの番号は 0000 に替える（番号だけで打刻した控えは、誰の分か分かるように番号を残す）
 *   ほかに残すのは、氏名の画面で選んだ事業所（UI の状態・kintai_clock_office）だけ。名簿・選んだ人・パスコードはメモリだけ
 *   端末の印（su_device_key・メニューと同じ作り方の、ただの乱数）は、無ければここで作る（どの端末の打刻か・番号の間違いの上限を端末ごとに数えるため）
 * ・現場の端末でも開く（打刻のための画面）。ログインの役割は su-app-gate.js で確かめる（APPS の kintai-clock）
 * ・データベースが現場に許すのは kintai_clock_lookup（番号→名前）・kintai_clock_roster（名簿）・kintai_clock_check（氏名と番号の照合）・
 *   kintai_clock_punch（打刻）の4つと、本人の直後の取り消し（kintai_clock_undo・統合 0277）だけ
 * ・本人の取り消し（2026-12-30）: 記録できた打刻は、完了の画面と、その後1分の待受で、本人がパスコードを入れ直して取り消せる。
 *   覚えるのはメモリだけ（端末に残さない）。打刻の行は消さず、取り消しの印と履歴が残り、事務所の画面に「本人が取り消した」と出る
 * ・画面は HTML の文字列を組まず、部品を1つずつ作って入れる（el・btn・put・2026-12-30）
 * ・v6（2026-11-24・ROOT-v6-break-nudge-leave.md の 1）: 名簿の答えの break_punch が true の時だけ、待受に「休憩に入る」「休憩から戻る」を足す
 *   （出勤・退勤と違う色・音。名前を選ぶ→パスコードの流れは同じ）。break_punch はメモリだけに持ち、端末に残さない。名簿が読めない時は前に読めた値のまま
 *   （一度も読めていなければ出さない）。false か無い時は画面も動きも今と同じ。控えは4種類を受ける（設定が切でも、控えた休憩を捨てない）
 */
(function () {
  'use strict';
  var Q_KEY = 'kintai_clock_queue', F_KEY = 'kintai_clock_failed', O_KEY = 'kintai_clock_office';
  var IDLE_MS = 30000, DONE_MS = 4000, FLUSH_MS = 30000, MAX_LEN = 6, TAP_GUARD_MS = 400;
  var REST_MS = 5 * 60000;   /* この時間 触らなければ画面を消す（本人指示 2026-12-25「たとえば5分」） */
  var SHIFT_MS = 16 * 3600000;   /* 出勤からこの時間までは勤務中とみなす（夜勤明けの退勤。超えたら退勤の押し忘れとして扱う） */
  var ROSTER_MS = 5 * 60000, ROSTER_STALE_MS = 60000, PASS_TRIES = 3, ROSTER_TIMEOUT_MS = 12000;   /* 名簿の読み込みも打ち切る（返事が来ないまま番号の流れにも入れない、を防ぐ） */
  var gen = 0, view = 'boot', code = '', who = null, idleT = null, doneT = null, flushing = false, busyPunch = false;
  var doneAt = 0, askAt = 0, shownFail = [];
  /* v3: 名前の流れの状態（すべてメモリだけ）。pick＝選んだ種類と人、paintAt＝画面が入れ替わった時刻（直後の重ね押しを無視する） */
  var roster = null, rosterTry = 0, rosterP = null, pickKind = null, pickSt = null, passFails = 0, paintAt = 0;
  var OFFICES = [['all', '全部'], ['facility', '施設'], ['visit', '訪問介護'], ['day', '通所介護']];
  var office = 'all';
  /* 氏名の並び。hire＝入職順（いつも）・kana＝五十音順（メモリだけ・待受へ戻ると入職順）。ordered＝名簿に順番が付いている */
  var SORTS = [['hire', '入職順'], ['kana', '五十音順']], ROWS = ['あ行', 'か行', 'さ行', 'た行', 'な行', 'は行', 'ま行', 'や行', 'ら行', 'わ行'];
  var sortBy = 'hire', ordered = false;
  var abc = false;   /* 英字のボタンを出しているか（メモリだけ・次の人に残さない） */
  /* v6: 打刻の種類ごとの言葉と色の印（cls＝ボタン・問い・完了の塗り・履歴の色のクラスの後ろ）。出勤・退勤の言葉は今のまま */
  var KINDS = {
    'in': { label: '出勤', noun: '出勤', big: '出勤', cls: 'in' },
    'out': { label: '退勤', noun: '退勤', big: '退勤', cls: 'out' },
    'break_start': { label: '休憩に入る', noun: '休憩に入る打刻', big: '休憩', cls: 'brk' },
    'break_end': { label: '休憩から戻る', noun: '休憩から戻る打刻', big: '戻り', cls: 'ret' }
  };
  var brkOn = false;   /* 名簿の答えの break_punch（メモリだけ） */
  function isKind(k) { return k === 'in' || k === 'out' || k === 'break_start' || k === 'break_end'; }
  function isBrk(k) { return k === 'break_start' || k === 'break_end'; }
  /* 待受・名前の流れで選べる種類（休憩は設定が入の時だけ） */
  function canPick(k) { return k === 'in' || k === 'out' || (brkOn && isBrk(k)); }
  function kq(k) { return k === 'in' || k === 'out' ? KINDS[k].label + 'する人を選んでください' : KINDS[k].label + '人を選んでください'; }
  var $ = function (id) { return document.getElementById(id); };

  function note(where, e) { try { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('出勤・退勤の打刻', e, 'clock:' + where); } catch (_) {} }
  function say(t) { try { $('k-sr').textContent = t; } catch (_) {} }
  /* 部品の組み立て（2026-12-30・本人指示）: 画面は HTML の文字列を組まず、部品を1つずつ作って入れる。
     文字は textContent、属性は setAttribute だけ（名前・番号などの外から来た値が、部品や属性として読まれる道を無くす） */
  function el(tag, at, kids) {
    var n = document.createElement(tag), k;
    for (k in (at || {})) {
      if (at[k] == null || at[k] === false || at[k] === '') continue;
      if (k === 'text') n.textContent = at[k]; else if (k === 'cls') n.className = at[k]; else n.setAttribute(k, at[k] === true ? '' : at[k]);
    }
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function btn(cls, text, at) { var a = { type: 'button', cls: cls, text: text }, k; for (k in (at || {})) a[k] = at[k]; return el('button', a); }
  function put(box, kids) { box.textContent = ''; (kids || []).forEach(function (c) { if (c) box.appendChild(c); }); }
  /* 知らせの1行（warn＝注意・ng＝断り）。文が無ければ何も作らない */
  function msgP(m, cls) { return m ? el('p', { cls: 'msg ' + (cls || 'ng'), role: 'alert', text: m }) : null; }
  function lblOnly(t) { put($('k-panel'), [el('p', { cls: 'lbl', text: t })]); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function hm(ms) { return KintaiCalc.jstHM(ms); }
  function uuid() {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (_) {}
    var b = new Uint8Array(16); crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  /* 日本時間の日付の差（0＝今日・1＝きのう）と、その日付の言い方 */
  function jstDayNo(ms) { return Math.floor((ms + 9 * 3600000) / 86400000); }
  function dayWord(ms) {
    var n = jstDayNo(Date.now()) - jstDayNo(ms);
    if (n === 0) return 'きょう';
    if (n === 1) return 'きのう';
    var d = new Date(ms + 9 * 3600000);
    return (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日';
  }

  /* ── 完了の音（Web Audio・外部ファイルなし・鳴らなくても何もしない）。
     iPad は押した瞬間に作らないと鳴らないため、出勤・退勤を押した時に armAudio で用意し、結果を出す時に鳴らす ── */
  var actx = null;
  function armAudio() {
    try {
      var A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      if (!actx) actx = new A();
      if (actx.state !== 'running') {   /* iPad は中断の後 'interrupted' になる */
        var r = actx.resume(); if (r && r['catch']) r['catch'](function () {}); }
    } catch (_) { actx = null; }
  }
  function chime(kind) {
    try {
      if (!actx || actx.state !== 'running') return;
      var f = kind === 'in' ? [660, 880] : kind === 'brk' ? [523, 523] : kind === 'ret' ? [523, 784] : [660, 440], t0 = actx.currentTime + 0.02;   /* 出勤＝上がる2音・退勤＝下がる2音・休憩に入る＝低い同じ2音・休憩から戻る＝低い所から大きく上がる2音 */
      f.forEach(function (hz, i) {
        var o = actx.createOscillator(), g = actx.createGain(), s = t0 + i * 0.16;
        o.type = 'sine'; o.frequency.value = hz;
        g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.25, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.14);
        o.connect(g); g.connect(actx.destination); o.start(s); o.stop(s + 0.15);
      });
    } catch (_) {}
  }

  /* ── 画面を消さない（Wake Lock API・使えない端末では何もしない・画面が戻ったら取り直す） ── */
  var wake = null, wakeP = false, resting = false, restT = null, backAt = 0, hidAt = 0;
  /* 本体の画面を点けたままにするか: ふだんは点けたまま。画面を消している間は、送信待ちの打刻がある時だけ（本体が眠ると送り直しが止まるため） */
  function wantAwake() { return !resting || readList(Q_KEY).length > 0; }
  function keepAwake() {
    try {
      if (!wantAwake()) { letSleep(); return; }
      if (wake || wakeP || !navigator.wakeLock || document.visibilityState !== 'visible') return;
      wakeP = true;
      navigator.wakeLock.request('screen').then(function (l) {
        wakeP = false; wake = l;
        try { l.addEventListener('release', function () { if (wake === l) wake = null; }); } catch (_) {}
        if (!wantAwake()) letSleep();   /* 頼んでいる間に画面を消す時間になった */
      }, function () { wakeP = false; });
    } catch (_) { wakeP = false; }
  }
  function letSleep() {
    var l = wake; wake = null;
    try { if (l) { var r = l.release(); if (r && r['catch']) r['catch'](function () {}); } } catch (_) {}
  }

  /* ── 5分触らなければ画面を消す（待受の時だけ。ほかの画面は30秒で待受へ戻るので、待受になってから消す） ── */
  var touchAt = 0;   /* 最後に触った・画面が戻った時刻（新しい版への読み込み直しを、だれも触っていない時だけにする） */
  function armRest(ms) { if (!ms) touchAt = Date.now(); clearTimeout(restT); restT = setTimeout(rest, ms || REST_MS); }
  function rest() {
    if (resting) return;
    if (view !== 'home' || document.querySelector('dialog[open]')) { armRest(5000); return; }   /* 送信中・完了などの途中や、不具合の報告の窓が開いている間は、終わるのを待って消す */
    resting = true; clearTimeout(restT);
    $('k-rest').hidden = false;
    try { $('k-rest').focus(); } catch (_) {}   /* キーボードでも戻れるように・後ろのボタンに焦点を残さない */
    keepAwake();
  }
  /* 画面を戻す。戻した指がそのまま出勤・退勤に当たらないよう、直後の重ね押しは画面のどこでも無視する（backAt・← メニューなども） */
  function unrest() {
    armRest();
    if (!resting) return;
    resting = false; backAt = Date.now();
    $('k-rest').hidden = true;
    refresh();
  }
  /* 本体が眠っている間は定期の送り直しと読み直しが止まるので、画面が戻ったらすぐ行う（控えに残った打刻を次の30秒を待たずに送る） */
  function refresh() {
    tick(); keepAwake(); flush(); loadRecent();
    if (Date.now() - rosterTry >= ROSTER_STALE_MS) loadRoster();
  }

  /* 端末の印。メニューを通らずにこの画面だけを開く端末では作られないので、無ければ同じ作り方（乱数16バイト）で作る。作れない時は無しで動く */
  function ensureDeviceKey() {
    try {
      if (deviceKey()) return;
      var b = new Uint8Array(16); crypto.getRandomValues(b);
      localStorage.setItem('su_device_key', Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join(''));
    } catch (_) {}
  }
  function deviceKey() { try { var k = localStorage.getItem('su_device_key'); return /^[0-9a-f]{8,64}$/.test(k || '') ? k : null; } catch (_) { return null; } }

  /* ── 端末の控え（読み書きの失敗でも画面は動かす・壊れた控えは捨てずに読み飛ばす） ── */
  function readList(key) {
    try { var v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v.filter(okItem) : []; } catch (_) { return []; }
  }
  /* 送れなかった打刻のうち、選んだ人（職員ID）が分かる控えの番号の代わり。パスコードを端末に残さない。0000 は誕生日にも職員No の番号にもならない（本人が 0000 に決めた時も、この一覧からは送らないので混ざらない）。
     番号の無い形にはしない（前の版の画面が読み飛ばして、次の書き込みで一覧から消してしまうため・反証レビュー 2026-12-24） */
  var NO_CODE = '0000';
  function scrubFailed() {
    var f = readList(F_KEY);
    if (f.some(function (x) { return x.sid && x.code !== NO_CODE; })) writeList(F_KEY, f.map(function (x) { return x.sid ? Object.assign({}, x, { code: NO_CODE }) : x; }));
  }
  function okItem(x) { return x && isPass(x.code) && isKind(x.kind) && typeof x.id === 'string' && typeof x.at === 'number' && (x.sid == null || isSid(x.sid)); }
  /* パスコードの形（英数字4〜6文字）。合うかはデータベースが決める */
  function isPass(v) { return typeof v === 'string' && /^[0-9A-Za-z]{4,6}$/.test(v); }
  /* 番号だけで打刻した控えの見せ方: 頭の2文字だけ（本人なら自分の分と分かり、共用の画面に使えるパスコードをそのまま出さない・2026-12-24・仮置き） */
  function maskCode(v) { return String(v).slice(0, 2) + '●'.repeat(Math.max(0, String(v).length - 2)); }
  function isSid(v) { return typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v); }
  function writeList(key, list) { try { localStorage.setItem(key, JSON.stringify(list)); return true; } catch (e) { note('控えの保存', e); return false; } }
  function enqueue(item) {
    var q = readList(Q_KEY);
    if (q.some(function (x) { return x.id === item.id; })) return true;   /* 同じ控えの番号はもう控えてある（送る前に控えた打刻・二重に控えない） */
    q.push(item);
    return writeList(Q_KEY, q);
  }
  function dequeue(id) {
    var q = readList(Q_KEY), rest = q.filter(function (x) { return x.id !== id; });
    if (rest.length !== q.length) writeList(Q_KEY, rest);
  }
  /* 今この画面が送っている最中の控え（メモリだけ）。裏の送り直し（flush）はこれを飛ばす（同じ控えを「控えから」の印で先に送らないため） */
  var inflight = {};
  /* 氏名の画面で選んだ事業所（UI の状態だけ・読み戻しは決まった4つのどれかの時だけ。ほかは「全部」） */
  function isOffice(v) { return OFFICES.some(function (o) { return o[0] === v; }); }
  function readOffice() { try { var v = localStorage.getItem(O_KEY); return isOffice(v) ? v : 'all'; } catch (_) { return 'all'; } }
  function saveOffice(v) { if (!isOffice(v)) return; try { localStorage.setItem(O_KEY, v); } catch (_) {} }

  /* ── データベースの窓口 ── */
  /* 端末の印は見出し x-su-device でも送る（DB 0128: 番号の打ち間違いの上限を端末ごとに数える。印が無い・送れない時は今までどおり） */
  function rpc(name, args) {
    return Promise.resolve().then(function () {
      var q = window.SUAuth.client().rpc(name, args), k = deviceKey();
      if (k && q && typeof q.setHeader === 'function') q = q.setHeader('x-su-device', k);
      return q;
    }).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  /* 打刻を送る（統合 0255）。名前を選んだ打刻（sid あり）は選んだ人も渡し、データベースが「その人の番号か」を確かめて記録する（同じ番号の人と混ざらない）。
     その形の口がまだ無い時（0255 の前・消した後）だけ、今までどおり照合してから番号で送る。返すのは打刻の口の返事（合わない時は mismatch） */
  function sendPunch(it, offline) {
    var a = { p_code: it.code, p_kind: it.kind, p_client_id: it.id, p_client_at: new Date(it.at).toISOString(), p_offline: offline, p_device: deviceKey() };
    if (!it.sid) return rpc('kintai_clock_punch', a);
    var b = { p_staff_id: it.sid }; for (var k in a) b[k] = a[k];
    return rpc('kintai_clock_punch', b)['catch'](function (e) {
      if (!e || (e.code !== 'PGRST202' && e.code !== '42883')) throw e;
      return rpc('kintai_clock_check', { p_staff_id: it.sid, p_code: it.code }).then(function (c) {
        if (c && c.error === 'busy') return { ok: false, error: 'busy' };
        return c && c.ok === true && c.staff ? rpc('kintai_clock_punch', a) : { ok: false, error: 'mismatch' };
      });
    });
  }
  /* 打刻の送信の打ち切り（電波の弱い所でタブレットが「記録しています…」のまま止まらないように・審査の指摘1）。
     打ち切ったら通信の失敗と同じく控える（client_id があるので、遅れて届いても二重にはならない） */
  var PUNCH_TIMEOUT_MS = 12000;
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (_, ng) { setTimeout(function () { ng(new Error('timeout')); }, ms); })]);
  }
  function isNet(e) {
    var m = String((e && e.message) || e || '');
    return !navigator.onLine || /failed to fetch|network|load failed|timeout|fetch/i.test(m);
  }
  /* 控える訳: net＝通信・deny＝このログインでは記録できない（ログイン切れも）・err＝サーバーの不調など。どれでも打刻は控える */
  function whyOf(e) { return e && e.code === '42501' ? 'deny' : isNet(e) ? 'net' : 'err'; }
  var LATER = { net: 'つながったら自動で送ります。', busy: '止めが解けたら自動で送ります。', err: 'サーバーの調子が戻ったら自動で送ります。', deny: 'この端末のログインでは今は送れません。事務所に知らせてください（打刻は残っています）。' };

  /* ── 時計（端末の時計・表示だけ） ── */
  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  function tick() {
    var now = Date.now(), d = new Date(now + 9 * 3600000);
    $('k-date').textContent = d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日（' + WD[d.getUTCDay()] + '）';
    $('k-time').textContent = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
  }

  /* ── 画面 ── */
  /* 30秒触らなければ待受へ（待受そのものでは何もしない） */
  function armIdle() { if (view === 'qr') return;   /* 登録の QR は決めた時間で閉じる（触っても延ばさない） */ clearTimeout(idleT); if (view !== 'home') idleT = setTimeout(reset, IDLE_MS); }
  function reset() {
    if (view === 'sending') return;   /* 送信中は戻さない（打刻を落とさない・反証レビュー指摘1） */
    gen++; clearTimeout(doneT); clearTimeout(idleT); code = ''; who = null; busyPunch = false; pickKind = null; pickSt = null; passFails = 0; sortBy = 'hire'; abc = false; undoIt = null; undoFails = 0; enr = null;
    paintHome('');
    if (Date.now() - rosterTry >= ROSTER_STALE_MS) loadRoster();   /* 待受へ戻った時、最後に読みに行ってから1分以上なら名簿を読み直す */
  }
  /* 知らせを出して待受へ（パスコード違い3回・止め・名前の流れで送れなかった時） */
  function homeWith(m) { reset(); if (view === 'home') paintHome(m); }
  /* 番号の流れの最初（番号のテンキー）へ。待受の「番号で打刻」・名簿が読めない時・「番号を入れ直す」 */
  function toCode(msg, cls) {
    if (view === 'sending') return;
    gen++; clearTimeout(doneT); clearTimeout(idleT); code = ''; who = null; busyPunch = false; pickKind = null; pickSt = null; passFails = 0; abc = false; undoIt = null; undoFails = 0; enr = null;
    paintCode(msg, cls);
  }
  /* 枠の塗り（完了の時だけ出勤＝緑・退勤＝橙などで枠全体を塗る）。待受・氏名は幅を広く使う */
  function panelTone(t) { $('k-panel').className = 'panel' + (t ? ' tone-' + t : '') + (view === 'home' ? ' wide bare' : view === 'pick' ? ' wide' : view === 'pass' || view === 'code' || view === 'undo' || view === 'enr' ? ' pad' : ''); }
  /* 画面の種類を main の印にする（氏名の画面では時計を隠し、パスコードの画面では時計を小さくする） */
  function mark() { if ($('k-main').getAttribute('data-v') !== view) paintAt = Date.now(); $('k-main').setAttribute('data-v', view); paintKinds(); }
  /* v3.1: 出勤（青・左）・退勤（赤・右）のボタン。待受は同じ大きさ、氏名・パスコードの間は押した方を大きく（押された印）、
     もう片方は小さく残す。番号の流れ・確かめ・送信・完了の間は隠す。中身は HTML に固定（クラスと aria-pressed だけ替える） */
  function paintKinds() {
    var box = $('k-kinds'); if (!box) return;
    var sel = !!pickKind && (view === 'pick' || view === 'pass' || view === 'wait');
    /* v6: 休憩を選んだ間は休憩の2つ（#k-brk）だけ、出勤・退勤を選んだ間は出勤・退勤の2つだけを出す。休憩の2つは設定が入の時だけ */
    var bsel = sel && isBrk(pickKind), isel = sel && !bsel, bbox = $('k-brk');
    box.hidden = !(view === 'home' || isel);
    box.classList.toggle('sel', isel);
    if (bbox) { bbox.hidden = !(brkOn && (view === 'home' || bsel)); bbox.classList.toggle('sel', bsel); }
    $('k-main').classList.toggle('sel', sel);   /* 氏名・パスコードの間は上の時計の帯と出勤/退勤を低くする（Safari の見える高さに氏名を収める） */
    var busy = busyView();
    ['in', 'out', 'break_start', 'break_end'].forEach(function (k) {
      var b = (isBrk(k) ? bbox : box) && (isBrk(k) ? bbox : box).querySelector('[data-g="' + k + '"]'), on = sel && pickKind === k;
      if (!b) return;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.disabled = busy; b.setAttribute('aria-disabled', busy ? 'true' : 'false');   /* 照合中・送信中は押せない見た目に（審査の指摘3） */
    });
    var fb = document.querySelector('#k-foot [data-k="failed"]');
    if (fb) { fb.disabled = busy; fb.setAttribute('aria-disabled', busy ? 'true' : 'false'); }   /* 送れなかった打刻の入口も同じ（指摘4） */
  }
  /* 照合中（wait）・送信中（sending）は、出勤/退勤と「送れなかった打刻」を押せなくする */
  function busyView() { return view === 'wait' || view === 'sending'; }
  /* 氏名・パスコードの間に出勤/退勤を押した時: 同じ方なら待受へ、もう片方なら切り替える（選んだ人と入れかけた番号はそのまま） */
  function switchKind(g) {
    if (g === pickKind) { reset(); return; }
    pickKind = g; paintKinds();
    if (view === 'pick') paintPick(); else if (view === 'pass') paintPass();
  }
  /* 画面が入れ替わった直後の重ね押し（待受→氏名→パスコードは同じ位置にボタンが来る）を無視する */
  function tooSoon() { return Date.now() - paintAt < TAP_GUARD_MS; }

  /* ── v3: 待受（特大の「出勤」「退勤」） ── */
  function paintHome(msg) {
    view = 'home'; mark();
    $('k-panel').hidden = false; panelTone('');
    homeMsg = msg || ''; homeBody();
    if (msg) say(msg);
    paintFoot();
    armIdle();
    if (msg) idleT = setTimeout(reset, IDLE_MS);   /* 知らせは30秒で消す（次の人に前の人の知らせを見せ続けない） */
  }
  /* 待受の中身（知らせ・直後の打刻の取り消し・番号で打刻）。取り消しの期限が来た時は、ここだけを描き直す */
  var homeMsg = '';
  function homeBody() { put($('k-panel'), [msgP(homeMsg, 'warn'), undoBar(), btn('h-code', '名前が出ない時は 番号で打刻', { 'data-k': 'bycode' })]); }
  /* 待受の「出勤」「退勤」→ 名簿が使えれば氏名の画面、まだ読んでいる途中なら読み終わるまで待つ、読めなければ番号の流れへ */
  function startPick(kind) {
    if (!canPick(kind)) return;
    if (roster && roster.length) { pickKind = kind; passFails = 0; paintPick(); return; }
    if (rosterP) {
      var my = ++gen;
      pickKind = kind; view = 'wait'; mark(); panelTone('');
      lblOnly('名簿を読んでいます…');
      armIdle();
      rosterP.then(function () { if (my === gen) startPick2(kind); });
      return;
    }
    startPick2(kind);
  }
  function startPick2(kind) {
    if (roster && roster.length) { pickKind = kind; passFails = 0; paintPick(); return; }
    var m = '名簿を読めません。番号で打刻してください。';
    toCode(m, 'warn'); say(m);
  }

  /* ── v3: 名簿（画面を開いた時・5分ごと・待受へ戻った時に読む。読めない時は前に読めた名簿をそのまま使う） ── */
  function rank(v) { return typeof v === 'number' && v > 0 && v % 1 === 0 ? v : 0; }   /* 順番は 1 以上の整数だけ（ほかは 0＝無い） */
  function loadRoster() {
    if (rosterP) return rosterP;
    rosterTry = Date.now();
    rosterP = withTimeout(rpc('kintai_clock_roster', {}), ROSTER_TIMEOUT_MS).then(function (r) {
      if (!r || r.ok !== true || !Array.isArray(r.staff)) return;
      var list = r.staff.filter(function (s) { return s && typeof s.id === 'string' && s.id && typeof s.name === 'string' && s.name; })
        .map(function (s) {
          return { id: s.id, name: s.name, office: isOffice(s.office) && s.office !== 'all' ? s.office : null,
            hire: rank(s.hire_order), kana: rank(s.kana_order), row: s.kana_row === 0 || (rank(s.kana_row) && s.kana_row < ROWS.length) ? s.kana_row : -1 };
        });
      var has = list.length > 0 && list.every(function (s) { return s.hire && s.kana; });
      list.sort(function (a, b) { return (has ? a.hire - b.hire : 0) || a.name.localeCompare(b.name, 'ja'); });
      roster = list; ordered = has;
      brkOn = r.break_punch === true;   /* v6: 休憩の打刻を使うか（メモリだけ・端末に残さない） */
      if (view === 'home') paintKinds();
    })['catch'](function (e) {
      /* 関数がまだ無い（0100 の前）・通信できない は、番号の流れで打刻できるので記録しない */
      var c = e && e.code;
      if (!isNet(e) && c !== 'PGRST202' && c !== '42883') note('名簿', e);
    }).then(function () { rosterP = null; });
    return rosterP;
  }

  /* ── v3: 氏名を選ぶ ── */
  function nmBtn(s) { return btn('nm', s.name, { 'data-sid': s.id }); }
  /* 五十音順: 行ごとに見出しを付けて分ける（いない行は出さない・ふりがなの分からない人は最後の「その他」） */
  function kanaBox(list) {
    var by = list.slice().sort(function (a, b) { return a.kana - b.kana; });
    return el('div', { cls: 'kana', role: 'group', 'aria-labelledby': 'k-pkq' }, ROWS.concat(['その他']).map(function (label, i) {
      var row = i < ROWS.length ? i : -1, g = by.filter(function (s) { return s.row === row; });
      return g.length ? el('div', { cls: 'kr', role: 'group', 'aria-labelledby': 'k-kr' + i }, [el('p', { cls: 'kr-h', id: 'k-kr' + i, text: label }), el('div', { cls: 'names' }, g.map(nmBtn))]) : null;
    }));
  }
  /* 切り替えのボタンの並び（事業所・名前の並び）。押してある方に on と aria-pressed を付ける */
  function tabs(cls, label, list, now, key, bcls) {
    return el('div', { cls: cls, role: 'group', 'aria-label': label }, list.map(function (o) {
      var a = { 'aria-pressed': o[0] === now ? 'true' : 'false' }; a[key] = o[0];
      return btn(bcls + (o[0] === now ? ' on' : ''), o[1], a);
    }));
  }
  function paintPick() {
    view = 'pick'; mark(); panelTone('');
    var kd = KINDS[pickKind] || KINDS['in'], q = kq(KINDS[pickKind] ? pickKind : 'in');
    var list = (roster || []).filter(function (s) { return office === 'all' || s.office === office; });
    var offs = tabs('offs', '事業所', OFFICES, office, 'data-o', 'off');
    put($('k-panel'), [
      el('div', { cls: 'pk-top' }, [el('p', { cls: 'pk-q q-' + kd.cls, id: 'k-pkq', text: q }), btn('pk-no', 'やめる', { 'data-k': 'home' })]),
      ordered ? el('div', { cls: 'pk-bar' }, [offs, tabs('srt', '名前の並び', SORTS, sortBy, 'data-s', 'so')]) : offs,
      list.length ? (ordered && sortBy === 'kana' ? kanaBox(list) : el('div', { cls: 'names', role: 'group', 'aria-labelledby': 'k-pkq' }, list.map(nmBtn)))
        : el('p', { cls: 'state', text: 'この事業所の人は名簿にいません。「全部」を押してください。' })
    ]);
    say(q);
    armIdle();
  }
  function pickStaff(id) {
    var st = (roster || []).filter(function (s) { return s.id === id; })[0];
    if (!st) { paintPick(); return; }   /* 読み直しで名簿から消えた人は選べない（描き直す） */
    pickSt = st; code = ''; passFails = 0; abc = false;
    paintPass();
  }

  /* パスコードの案内（本人指示 2026-12-24: 欄は「4〜6桁の番号」・誕生日の案内は出さない） */
  var CODE_HINT = '4〜6桁の番号', MANY_MSG = '同じ番号の人が2人以上います。最初の画面へ戻り、名前を選んで打刻してください。名前が出ない時は事務所へ知らせてください。';
  /* 入力のボタン。いつもは数字だけ。「英字も入れる」を押すと、数字と A〜Z を並べる（位置と文は仮置き） */
  function abcBtn() { return btn('k-abc', abc ? '数字だけにする' : '英字も入れる', { 'data-k': 'abc', 'aria-pressed': abc ? 'true' : 'false' }); }
  function keyBtn(n) { return btn('', n, { 'data-k': n }); }
  function keysBox() {
    var clr = btn('k-clr', '消す', { 'data-k': 'clr' }), ok = btn('k-ok', '決定', { 'data-k': 'ok', disabled: !isPass(code) });
    return abc
      ? el('div', { cls: 'keys abc', role: 'group', 'aria-label': '番号と英字のボタン' }, '1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(keyBtn).concat([clr, ok]))
      : el('div', { cls: 'keys', role: 'group', 'aria-label': '番号のボタン' }, '123456789'.split('').map(keyBtn).concat([clr, keyBtn('0'), ok]));
  }
  /* 入れた番号の見せ方: 番号の流れは最後の1桁だけ見せ、パスコード（名前の流れ・取り消し）は全部●で隠す */
  function shownCode() { return !code ? CODE_HINT : view === 'code' ? code.replace(/./g, '●').slice(0, -1) + code.slice(-1) : code.replace(/./g, '●'); }
  function codeBox() { return el('div', { cls: 'code' + (code ? '' : ' ph'), id: 'k-code', 'aria-labelledby': 'k-lbl', text: shownCode() }); }
  /* テンキーのある画面を描き直す（英字の切り替え・部品が見つからない時） */
  function repaintKeys() { if (view === 'pass') paintPass(); else if (view === 'undo') paintUndo(); else if (view === 'enr') paintEnr(); else paintCode(); }

  /* ── v3: パスコード（●で隠す） ── */
  function paintPass(msg) {
    view = 'pass'; mark(); panelTone('');
    var kd = KINDS[pickKind] || KINDS['in'];
    put($('k-panel'), [
      el('p', { cls: 'who' }, [el('span', { cls: 'q-' + kd.cls, text: kd.label }), document.createTextNode(' ' + pickSt.name + ' さん')]),
      el('p', { cls: 'lbl', id: 'k-lbl', text: 'パスコードを入れてください' }), msgP(msg),
      codeBox(), abcBtn(), keysBox(), btn('back', 'やめる', { 'data-k': 'home' })
    ]);
    armIdle();
  }

  /* 照合: 選んだ人と番号が合えば、v2 と同じ形の who を作って、逆押しの確かめ → 送信 へ */
  function check() {
    var my = ++gen, c = code, kind = pickKind, st = pickSt, t0 = Date.now();
    /* 確かめられない時は控える（照合は送る時にデータベースが選んだ人と番号で行う）。名前は選んだ名前を出すだけ。時刻は「決定」を押した時（照合の途中で本体が眠っても、点いた時刻にしない） */
    var hold = function (why) { who = { code: c, name: null, label: st.name, sid: st.id, state: null, why: why, flow: 'name', at: t0 }; view = 'who'; punch(kind); };
    view = 'wait'; mark(); panelTone('');
    lblOnly('確かめています…');
    /* 照合も打ち切る（返事が来ない時は通信の失敗として、下の catch で控える・審査の指摘2） */
    withTimeout(rpc('kintai_clock_check', { p_staff_id: st.id, p_code: c }), PUNCH_TIMEOUT_MS).then(function (r) {
      if (my !== gen) return;
      /* 止め（busy）の時も控える。合うかは送る時にデータベースが確かめ、合わなければ事務所の画面に知らせが出る（統合 0263・2026-12-25。前は控えずに断っていて、打刻が残らなかった） */
      if (r && r.error === 'busy') { hold('busy'); return; }
      if (r && r.ok === true && r.staff && typeof r.staff.name === 'string') {
        who = whoOf(c, r.staff); who.flow = 'name'; who.sid = st.id;
        view = 'who';
        if (needAsk(kind)) paintAsk(kind); else punch(kind);
        return;
      }
      passFails++; code = '';
      if (passFails >= PASS_TRIES) { homeWith('パスコードが' + PASS_TRIES + '回違いました。もう一度、名前から選んでください。'); return; }
      var m = 'パスコードが違います。もう一度入れてください（あと ' + (PASS_TRIES - passFails) + ' 回）。';
      paintPass(m); say(m);
    })['catch'](function (e) {
      if (my !== gen) return;
      var w = whyOf(e);
      if (w !== 'net') note('氏名と番号の確かめ', e);
      hold(w);
    });
  }
  /* lookup・check の返り値（staff）から画面の状態を作る（v2 の lookup と同じ決め方） */
  function whoOf(c, s) {
    var lastMs = s.last_at ? Date.parse(s.last_at) : NaN;
    var w = { code: c, name: s.name, state: s.state, last: s.last_at,
      today: !isNaN(lastMs) && jstDayNo(lastMs) === jstDayNo(Date.now()) };
    /* 勤務中: 今日の出勤、または日付が変わっても出勤から16時間以内（夜勤明け） */
    w.onShift = w.state === 'in' && (w.today || Date.now() - lastMs <= SHIFT_MS);
    w.onBreak = s.on_break === true && w.onShift;   /* v6: 休憩中（state は出勤・退勤だけで決まる。勤務中の時だけ数える） */
    return w;
  }

  function paintCode(msg, cls) {
    view = 'code'; mark();
    var p = $('k-panel'); p.hidden = false; panelTone('');
    put(p, [el('p', { cls: 'lbl', id: 'k-lbl', text: '打刻の番号を入れてください' }), msgP(msg, cls),
      codeBox(), abcBtn(), keysBox(), btn('back', '最初の画面へ戻る', { 'data-k': 'home' })]);
    paintFoot();
    armIdle();
  }
  function press(k) {
    if (view !== 'code' && view !== 'pass' && view !== 'undo' && view !== 'enr') return;
    if (k === 'clr') code = code.slice(0, -1);
    else if (k === 'abc') {
      abc = !abc; repaintKeys();
      say(abc ? '英字のボタンを出しました' : '数字だけのボタンに戻しました');
      try { $('k-panel').querySelector('.k-abc').focus(); } catch (_) {}   /* 描き直しで焦点を失わない */
      return;
    }
    else if (k === 'ok') { if (isPass(code)) { if (view === 'pass') { armAudio(); check(); } else if (view === 'undo') undoSend(); else if (view === 'enr') enrOk(); else lookup(); } return; }
    else if (/^[0-9A-Z]$/.test(k) && code.length < MAX_LEN) code += k;
    updCode();
  }
  /* 数字・消すを押した時は、●の欄と「決定」の押せる/押せないだけを書き換える（テンキーごと描き直すと、
     速い連打で押した瞬間にボタンが入れ替わり1回分が数えられない）。番号の流れは最後の1桁だけ見せ、パスコードは全部●で隠す */
  function updCode() {
    var box = $('k-code'), ok = $('k-panel').querySelector('.k-ok');
    if (!box || !ok) { repaintKeys(); return; }
    box.className = 'code' + (code ? '' : ' ph');
    box.textContent = shownCode();
    ok.disabled = !isPass(code);
    armIdle();
  }

  function lookup() {
    var my = ++gen, c = code;
    view = 'wait'; mark();
    lblOnly('確かめています…');
    withTimeout(rpc('kintai_clock_lookup', { p_code: c }), PUNCH_TIMEOUT_MS).then(function (r) {
      if (my !== gen) return;
      /* 番号の止め（busy）の時も打刻は控えて、止めが解けたら送る（名前は出せない＝通信できない時と同じ画面） */
      if (r && r.error === 'busy') { who = { code: c, name: null, state: null, why: 'busy' }; paintWho(true); return; }
      if (!r || r.ok !== true) {
        var m = r && r.error === 'many' ? MANY_MSG : 'その番号は見つかりませんでした。番号を確かめて入れ直してください。';
        code = ''; paintCode(m); say(m); return;
      }
      who = whoOf(c, r.staff);
      paintWho(false);
    })['catch'](function (e) {
      if (my !== gen) return;
      var w = whyOf(e);
      if (w !== 'net') note('番号の確かめ', e);
      who = { code: c, name: null, state: null, why: w }; paintWho(true);
    });
  }

  function paintWho(offline) {
    view = 'who'; mark();
    panelTone('');
    /* 強調: 勤務中（今日の出勤・出勤から16時間以内）なら退勤、それ以外（未打刻・退勤済み・16時間を超えた出勤）は出勤 */
    var sug = who.onShift ? 'out' : 'in';
    if (brkOn && who.onBreak) sug = 'break_end';   /* v6: 休憩中は「休憩から戻る」を強調 */
    var lastT = who.last ? hm(Date.parse(who.last)) : '', stTxt = '', stCls = 'state';
    if (!offline && who.state) {
      if (who.onBreak) stTxt = '休憩中です（' + (who.today ? '' : dayWord(Date.parse(who.last)) + ' ') + lastT + ' に出勤）';
      else if (who.today) stTxt = who.state === 'in' ? '出勤中です（' + lastT + ' に出勤）' : '退勤済みです（' + lastT + ' に退勤）';
      else if (who.onShift) stTxt = dayWord(Date.parse(who.last)) + ' ' + lastT + ' に出勤（いま勤務中）';   /* 夜勤明け: 注意の色にしない */
      else {
        stTxt = dayWord(Date.parse(who.last)) + ' ' + lastT + ' に' + (who.state === 'in' ? '出勤（退勤が押されていません）' : '退勤');
        if (who.state === 'in') stCls = 'state warn';
      }
    }
    var offMsg = who.why === 'busy'
      ? '番号の間違いが続いたため、少しの間 番号の確かめを止めています。打刻を端末に控え、あとで自動で送ります。'
      : who.why === 'net' ? '通信できません。打刻を端末に控え、つながったら送ります。'
      : who.why === 'deny' ? 'この端末のログインでは番号を確かめられません。事務所に知らせてください。打刻は端末に控えます。'
      : 'サーバーの調子が悪く、番号を確かめられません。打刻を端末に控え、あとで自動で送ります。';
    offMsg += '同じ番号の人がほかにいる時は記録されません。名前が出る人は、最初の画面へ戻って名前を選んでください。';
    var pb = function (k) { return btn('b-' + KINDS[k].cls + (sug === k ? ' sug' : ''), KINDS[k].label, { 'data-p': k }); };
    put($('k-panel'), (offline ? [msgP(offMsg, 'warn')] : [el('p', { cls: 'who', text: who.name + ' さん' }), el('p', { cls: stCls, text: stTxt || 'どちらかを押してください' })]).concat([
      el('div', { cls: 'acts' }, [pb('in'), pb('out')]),
      brkOn ? el('div', { cls: 'acts brk' }, [pb('break_start'), pb('break_end')]) : null,
      btn('back', '番号を入れ直す', { 'data-k': 'back' })
    ]));
    say(offline ? (who.why === 'busy' ? '少しの間 番号の確かめを止めています。' : who.why === 'net' ? '通信できません。' : '番号を確かめられません。') + '出勤か退勤を押すと控えます' : who.name + 'さん。' + (stTxt ? stTxt + '。' : '') + '出勤か退勤を押してください');
    armIdle();
    try { $('k-panel').querySelector('.b-' + KINDS[sug].cls).focus(); } catch (_) {}
  }

  /* 強調と逆を押した時（勤務中に出勤／今日すでに退勤済みに退勤）は、画面の中で1回だけ確かめる。
     16時間を超えた出勤のあと・前の日の退勤のあと・名前が出ていない時（通信なし・busy）は確かめない */
  function needAsk(kind) { return !!askText(kind); }
  /* 確かめの問い（確かめない時は ''）。v6: 休憩中に出勤・退勤を押した時・休憩中に休憩に入る・休憩に入っていないのに戻る・出勤していないのに休憩、も1回だけ確かめる
     （休憩中＝答えの on_break。設定が切の施設は on_break が来ないので、出勤・退勤の問いは今のまま） */
  function askText(kind) {
    if (!who || !who.name) return '';
    if (who.onBreak && kind === 'in') return '休憩中です。戻る時は「休憩から戻る」を押してください。出勤をもう一度記録しますか？';
    if (who.onBreak && kind === 'out') return '休憩から戻る打刻がまだです。このまま退勤を記録しますか？';
    if (kind === 'in' || kind === 'out') {
      if (!(who.state === kind && (kind === 'in' ? who.onShift : who.today))) return '';
      var label = KINDS[kind].label, lastT = (who.today ? '' : dayWord(Date.parse(who.last)) + ' ') + hm(Date.parse(who.last));
      return 'もう' + label + 'しています（' + lastT + ' に' + label + '）。もう一度' + label + 'を記録しますか？';
    }
    if (!isBrk(kind)) return '';
    if (!who.onShift) return '出勤の打刻がありません。' + KINDS[kind].label + 'を記録しますか？';
    if (kind === 'break_start' && who.onBreak) return 'もう休憩に入っています（休憩から戻る打刻がまだです）。もう一度、休憩に入るを記録しますか？';
    if (kind === 'break_end' && !who.onBreak) return '休憩に入る打刻がありません。休憩から戻るを記録しますか？';
    return '';
  }
  function paintAsk(kind) {
    view = 'confirm'; mark(); panelTone('');
    var q = askText(kind);
    put($('k-panel'), [el('p', { cls: 'who', text: who.name + ' さん' }), el('p', { cls: 'msg warn ask', role: 'alert', text: q }),
      el('div', { cls: 'acts' }, [btn('b-' + KINDS[kind].cls, 'はい', { 'data-p': kind, 'data-sure': '1' }), btn('b-no', 'やめる', { 'data-k': 'no' })])]);
    say(q);
    askAt = Date.now();
    armIdle();
    try { $('k-panel').querySelector('.b-no').focus(); } catch (_) {}
  }

  function punch(kind, sure) {
    if (!isKind(kind)) return; // 種類は出勤・退勤・休憩に入る・休憩から戻るだけ（画面に書く値を決まった4つに限る。休憩のボタンは設定が入の時だけ出る）
    if ((view !== 'who' && view !== 'confirm') || busyPunch || !who) return;
    if (!sure && needAsk(kind)) { paintAsk(kind); return; }
    busyPunch = true;
    var my = ++gen, item = { code: who.code, kind: kind, id: uuid(), at: who.at || Date.now() }, name = who.name, why = who.why;
    /* 名前の流れでは、選んだ人の staff_id を控えに足して一緒に送る（同じ番号の人と混ざらないように・名前は控えに入れない・統合 0255） */
    if (who.flow === 'name' && isSid(who.sid)) item.sid = who.sid;
    var label = KINDS[kind].noun, byName = who.flow === 'name', shown = who.label || who.name;
    /* 送れなかった時の戻り先: 名前の流れは待受へ（知らせを出す）、番号の流れは v2 と同じく番号の画面へ */
    var back = function (m) { busyPunch = false; code = ''; if (byName) homeWith(m); else paintCode(m); };
    var save = function (because) {
      var okQ = enqueue(item);   /* 控えは画面の世代に関わらず必ず書く（client_id で二重にはならない） */
      if (view === 'sending') view = 'who';
      if (my !== gen) return;
      var later = LATER[because || why] || LATER.net;
      if (!okQ) { showDone({ tone: 'ng', big: '控えられませんでした', sub: 'この端末に控えを残せませんでした。事務所に知らせてください。' }); return; }
      /* 名前の流れで照合ができなかった時（名前は確かめていない）: 名前を確定のように出さず、小さく「選んだ名前」と添えるだけ（審査の指摘1）。
         控えには選んだ人の staff_id（sid）を足し、送る時にその人と番号が合うかをデータベースが確かめる（合わなければ記録せずに「送れなかった打刻」へ・総点検 2026-11-20） */
      if (byName && !name) {
        showDone({ tone: 'save', kind: kind, big: label + 'を控えました（端末の時刻 ' + hm(item.at) + '）',
          sub: ((because || why) === 'deny' ? LATER.deny : (because || why) === 'net' ? '名前とパスコードは、通信が戻ってから確かめます。' : '名前とパスコードは、あとで確かめます。') + '合わない時は記録されず、事務所の画面に知らせが出ます。', small: shown ? '選んだ名前: ' + shown : '' });
        return;
      }
      /* 名前の流れはパスコードを画面に出さない（●で隠して入れたため）。照合が合った後に送れなかった時は、確かめた名前を出す */
      showDone({ tone: 'save', kind: kind, name: byName && shown ? shown + ' さん' : '', big: label + 'を控えました', time: hm(item.at), sub: (byName ? '' : '番号 ' + maskCode(item.code) + '・') + '端末の時刻。' + later });
    };
    if (!name) { save(); return; }
    /* 名前が分かった打刻も、送る前に端末に控える（送っている間に読み込み直す・タブを閉じても消えないように。届いた後に消す。
       控えに入れるのは番号・出勤か退勤か・控えの番号・端末の時刻と、名前を選んだ時の職員ID だけ。同じ控えの番号の送り直しはデータベースが1件にまとめる） */
    enqueue(item); inflight[item.id] = 1;
    var settle = function (keep) { delete inflight[item.id]; if (!keep) dequeue(item.id); };
    view = 'sending'; mark(); clearTimeout(idleT);
    lblOnly('記録しています…');
    withTimeout(sendPunch(item, false), PUNCH_TIMEOUT_MS).then(function (r) {
      if (r && r.error === 'busy') { settle(true); save('busy'); return; }   /* 番号の止めの間も控えて後で送る（D-5） */
      settle(false);   /* 届いた（記録した・断られた）ので控えから消す。断られた時は画面で知らせて押し直してもらう */
      if (view === 'sending') view = 'who';
      if (my !== gen) return;
      if (r && r.ok === true) {
        /* いま記録できた打刻だけ、本人が直後に取り消せるように覚える（メモリだけ・少し前の同じ打刻をそのままにした時は出さない） */
        var un = !r.dup && addUndo({ cid: item.id, kind: kind, name: r.name || name, at: Date.parse(r.at), until: Date.now() + DONE_MS + UNDO_MS });
        showDone({ tone: KINDS[kind].cls, kind: kind, name: (r.name || name) + ' さん', big: KINDS[kind].big, time: hm(Date.parse(r.at)), undo: un ? item.id : '',
          enr: !r.dup && enrOn && !isBrk(kind) && !readList(Q_KEY).length ? item.id : '',   /* 送信待ちの打刻がある間は出さない（控えたパスコードのまま送る打刻が、変えた後に合わなくなるため） */
          sub: r.dup ? '少し前に同じ打刻があったので、その時刻のままにしました。' : (kind === 'in' ? 'おはようございます。今日もよろしくお願いします。' : kind === 'break_start' ? 'ゆっくり休んでください。' : kind === 'break_end' ? 'おかえりなさい。' : 'おつかれさまでした。') });
        return;
      }
      var er = r && r.error;
      back(er === 'notfound' ? 'その番号は見つかりませんでした。' : er === 'many' ? MANY_MSG : er === 'badkind' ? '休憩の打刻は使えません（設定が変わりました）。事務所に知らせてください。' : er === 'mismatch' ? 'パスコードが違います。もう一度、名前から選んでください。' : 'うまくいきませんでした。もう一度押してください。');
    })['catch'](function (e) {
      /* どんな失敗でも控えに残して送り直す（サーバーの不調・ログイン切れで打刻を捨てない・2026-12-25）。記録された後に返事だけ届かなかった時も、同じ控えの番号なので1件のまま */
      var w = whyOf(e);
      if (w !== 'net') note('打刻', e);
      settle(true); save(w);
    });
  }

  /* 完了: 枠全体を塗り、名前・種類・時刻を特大で出す。4秒で最初へ（押せばすぐ次へ）。残りの秒は細い帯で見せる */
  function showDone(o) {
    view = 'done'; mark();
    clearTimeout(idleT); clearTimeout(doneT);
    panelTone(o.tone);
    put($('k-panel'), [el('div', { cls: 'done', role: 'alert' }, [
      o.name ? el('p', { cls: 'd-name', text: o.name }) : null,
      el('p', { cls: 'd-kind', text: o.big }), o.time ? el('p', { cls: 'd-time', text: o.time }) : null,
      el('p', { cls: 'd-sub', text: o.sub }), o.small ? el('p', { cls: 'd-small', text: o.small }) : null,
      el('p', { cls: 'd-tap', text: '画面を押すと、すぐ次の人へ' }),
      o.undo ? btn('d-undo', 'いまの打刻を取り消す', { 'data-k': 'undo', 'data-u': o.undo }) : null,
      o.enr ? btn('d-undo d-enr', 'スマホに登録', { 'data-k': 'enr', 'data-u': o.enr }) : null,
      el('div', { cls: 'd-bar', 'aria-hidden': 'true' }, [el('i')])
    ])]);
    say([o.name, o.big, o.time, o.sub, o.small].filter(Boolean).join('。'));
    if (o.tone === 'in' || o.tone === 'out' || o.tone === 'brk' || o.tone === 'ret') { chime(o.tone); loadRecent(); }   /* 打刻が終わったら履歴を読み直す */
    paintFoot();
    doneAt = Date.now();
    doneT = setTimeout(reset, DONE_MS);
  }

  /* ── 本人の取り消し（2026-12-30・本人指示・統合 0277）。いま記録できた打刻を、完了の画面と、その後1分の待受で、本人がパスコードを入れ直して取り消す。
     覚えるのはメモリだけ（控えの番号・種類・名前・時刻・期限）。端末には残さず、新しい順に3つまで。控えただけ（まだ届いていない）の打刻には出さない。
     本人かどうか・間に合うか（記録から3分）・締めた月かは、データベースが決める。打刻の行は消さず、取り消しの印と履歴が残り、事務所の画面に「本人が取り消した」と出る。
     口がまだ無い時（0277 の前）は、押して送った時に分かるので、その時に事務所へ案内し、読み込み直すまでボタンを出さない（データベースを先に流してから画面を公開する） ── */
  var UNDO_MS = 60000, UNDO_KEEP = 3, undoList = [], undoOn = true, undoIt = null, undoFails = 0, undoT = null, bandAt = 0;
  var UNDO_ASK = '取り消しは事務所に頼んでください。';
  function liveUndos() {
    var now = Date.now();
    undoList = undoList.filter(function (u) { return u.until > now; });
    return undoOn ? undoList : [];
  }
  function armUndoT() {
    clearTimeout(undoT);
    var l = liveUndos(); if (!l.length) return;
    var next = Math.min.apply(null, l.map(function (u) { return u.until; }));
    /* 期限が来て帯が消えると、枠の中の下のボタン（残りの取り消し・番号で打刻）が上へ詰まるので、描き直した直後は枠の中の押しだけを重ね押しとして無視する。
       枠の上の「出勤」「退勤」は動かないので止めない（反証レビュー 2026-12-30） */
    undoT = setTimeout(function () {
      liveUndos();
      if (view === 'home') {
        /* 下へ送ってある時に帯が消えると、送りの位置が詰まって枠の上の「出勤」「退勤」・休憩のボタンもずれる。
           描き直しの前後で送りの位置が変わった時だけ、全部の押しを重ね押しとして無視する（本人指示 2026-12-31） */
        var before = scrollPos();
        homeBody(); bandAt = Date.now();
        if (scrollPos() !== before) paintAt = bandAt;
      }
      armUndoT();
    }, Math.max(50, next - Date.now() + 50));
  }
  /* 左の区画（900px 以上は区画の中で送る）と頁全体の、いまの送りの位置。読めない時は '' */
  function scrollPos() {
    try {
      var l = document.querySelector('.k-left'), d = document.scrollingElement || document.documentElement;
      return (l ? l.scrollTop : 0) + '/' + (d ? d.scrollTop : 0);
    } catch (e) { return ''; }
  }
  function bandSoon() { return Date.now() - bandAt < TAP_GUARD_MS; }
  function addUndo(u) {
    if (!undoOn || !u || typeof u.cid !== 'string' || !KINDS[u.kind] || isNaN(u.at)) return false;
    undoList = [u].concat(undoList.filter(function (x) { return x.cid !== u.cid; })).slice(0, UNDO_KEEP);
    armUndoT();
    return true;
  }
  function dropUndo(cid) { undoList = undoList.filter(function (x) { return x.cid !== cid; }); }
  /* 待受に出す「いまの打刻を取り消す」（だれの・どの打刻かを添える。出すのは打刻した本人の名前だけ） */
  function undoBar() {
    var l = liveUndos(); if (!l.length) return null;
    return el('div', { cls: 'undos', role: 'group', 'aria-label': 'いまの打刻の取り消し' }, l.map(function (u) {
      return btn('undo', 'いまの打刻を取り消す（' + u.name + ' さん・' + KINDS[u.kind].label + ' ' + hm(u.at) + '）', { 'data-k': 'undo', 'data-u': u.cid });
    }));
  }
  function startUndo(cid) {
    if (busyView() || (view !== 'done' && view !== 'home')) return;
    var u = liveUndos().filter(function (x) { return x.cid === cid; })[0];
    if (!u) { homeWith('時間が過ぎたため、ここでは取り消せません。' + UNDO_ASK); return; }
    gen++; clearTimeout(doneT); clearTimeout(idleT); code = ''; abc = false; who = null; busyPunch = false; undoIt = u; undoFails = u.fails || 0;   /* 違えた回数は打刻ごとに持つ（やめて開き直しても数え直さない・メモリだけ） */
    paintUndo(undoFails ? 'パスコードを入れてください（あと ' + (PASS_TRIES - undoFails) + ' 回）。' : undefined);
  }
  function paintUndo(msg) {
    if (!undoIt) { reset(); return; }
    view = 'undo'; mark(); panelTone('');
    var u = undoIt, kd = KINDS[u.kind], q = u.name + ' さんの ' + hm(u.at) + ' の' + kd.label + 'を取り消します。本人のパスコードを入れてください';
    put($('k-panel'), [
      el('p', { cls: 'who' }, [el('span', { cls: 'q-' + kd.cls, text: kd.label + ' ' + hm(u.at) }), document.createTextNode(' ' + u.name + ' さん')]),
      el('p', { cls: 'lbl', id: 'k-lbl', text: 'この打刻を取り消します。本人のパスコードを入れてください' }), msgP(msg),
      codeBox(), abcBtn(), keysBox(), btn('back', 'やめる（取り消さない）', { 'data-k': 'home' })
    ]);
    if (!msg) say(q);
    armIdle();
  }
  function undoSend() {
    var my = ++gen, u = undoIt, c = code;
    if (!u) { reset(); return; }
    clearTimeout(idleT);   /* 送っている間に30秒の戻りで結果を出しそこねない */
    view = 'wait'; mark(); panelTone('');
    lblOnly('取り消しています…');
    withTimeout(rpc('kintai_clock_undo', { p_client_id: u.cid, p_code: c, p_device: deviceKey() }), PUNCH_TIMEOUT_MS).then(function (r) {
      if (r && r.ok === true) dropUndo(u.cid);   /* 取り消せた打刻は、画面が先へ進んでいても一覧から外す */
      /* 違えた回数も、画面が先へ進んでいても数える（答えを待つ間に戻って数え直せないように・反証レビュー 2026-12-30） */
      var late = my !== gen;
      if (late && r && r.error === 'mismatch') { u.fails = (u.fails || 0) + 1; if (u.fails >= PASS_TRIES) { dropUndo(u.cid); if (view === 'home') homeBody(); } }
      if (late) return;
      if (r && r.ok === true) {
        undoIt = null;
        showDone({ tone: 'undo', name: u.name + ' さん', big: kLabel(u.kind) + 'を取り消しました', sub: hm(u.at) + ' の打刻です。事務所の画面に「本人が取り消した」と残ります。押し直す時は、もう一度打刻してください。' });
        loadRecent();
        return;
      }
      var er = r && r.error;
      if (er === 'mismatch') {
        undoFails++; u.fails = undoFails; code = '';
        if (undoFails >= PASS_TRIES) { dropUndo(u.cid); homeWith('パスコードが' + PASS_TRIES + '回違いました。' + UNDO_ASK); return; }
        var m = 'パスコードが違います。もう一度入れてください（あと ' + (PASS_TRIES - undoFails) + ' 回）。';
        view = 'undo'; paintUndo(m); say(m); return;
      }
      if (er === 'wait') { keepUndo(u); homeWith('事務所が締めの作業をしているため、いまは取り消せません。少し待ってから、もう一度押してください。'); return; }
      if (er !== 'busy') dropUndo(u.cid);
      homeWith(er === 'busy' ? '番号の間違いが続いたため、少しの間 確かめを止めています。' + UNDO_ASK
        : er === 'late' ? '時間が過ぎたため、ここでは取り消せません。' + UNDO_ASK
        : er === 'already' ? 'この打刻は、もう取り消されています。'
        : er === 'locked' ? 'この月は締めてあるため、ここでは取り消せません。事務所に知らせてください。'
        : er === 'notfound' ? 'この打刻は見つかりませんでした。事務所に知らせてください。'
        : 'うまくいきませんでした。' + UNDO_ASK);
    })['catch'](function (e) {
      var cd = e && e.code, gone = cd === 'PGRST202' || cd === '42883';
      if (gone) { undoOn = false; undoList = []; }   /* 口がまだ無い: 以後はボタンを出さない */
      if (my !== gen) return;
      if (gone) { homeWith('この端末では、まだ取り消しを使えません。' + UNDO_ASK); return; }
      /* 取り消しは控えない（後から自動で取り消すと、押し直した打刻と取り違える）。つながってから本人がもう一度押す */
      /* 打ち切り・通信切れでは、届いて取り消せていることがある。もう一度押せば同じ答え（取り消し済み）が返るので、ボタンを1分残して確かめてもらう */
      if (isNet(e)) { keepUndo(u); homeWith('通信できないため、取り消せたか確かめられませんでした。もう一度「いまの打刻を取り消す」を押して確かめるか、事務所に頼んでください。'); return; }
      note('打刻の取り消し', e);
      homeWith('うまくいきませんでした。' + UNDO_ASK);
    });
  }
  /* 結果が分からなかった・待たされた取り消しは、ボタンをもう1分残す（データベースの3分を過ぎれば、そこで断られる） */
  function keepUndo(u) { u.until = Date.now() + UNDO_MS; armUndoT(); }
  function kLabel(k) { return KINDS[k] ? KINDS[k].label : ''; }

  /* ── スマホに登録（代表者の決定 2026-12-31・統合 0293・文と位置は仮置き）。打刻の完了の画面から、いま打刻した本人だけが「自分の勤怠」の登録の QR を出す。
     覚えるのはメモリだけ（控えの番号と入れたパスコード・待受へ戻ると捨てる）。氏名は出さない。端末・住所には何も残さない。
     本人か・間に合うか（記録から3分）・はじめのパスコードのままかは、データベースが決める。はじめのままの人は、ここで新しいパスコードを決めてから QR を出す。
     QR の部品（su-qr.js）は押した時に初めて読む（打刻の画面の立ち上がりを遅くしない） ── */
  var QR_SRC = 'su-qr.js?v=2026-11-08', QR_MS = 120000, enrOn = true, enr = null, qrP = null;
  var ENR_ASK = '登録は、次の打刻の後にもう一度できます。';
  function loadQr() {
    if (window.SUQr && window.SUQr.svg) return Promise.resolve();
    if (qrP) return qrP;
    qrP = withTimeout(new Promise(function (ok, ng) {
      var x = document.createElement('script');
      x.src = QR_SRC; x.onload = function () { if (window.SUQr && window.SUQr.svg) ok(); else ng(new Error('qr')); }; x.onerror = function () { ng(new Error('fetch qr')); };
      document.head.appendChild(x);
    }), PUNCH_TIMEOUT_MS);
    qrP['catch'](function () { qrP = null; });
    return qrP;
  }
  function startEnr(cid) {
    if (view !== 'done' || !cid) return;
    gen++; clearTimeout(doneT); clearTimeout(idleT); code = ''; abc = false; who = null; busyPunch = false;
    enr = { cid: cid, step: 'cur', cur: '', nw: '', fails: 0 };
    loadQr()['catch'](function () {});   /* 先に読み始める。読めない時は送る前に知らせる */
    paintEnr();
  }
  var ENR_LBL = {
    cur: '自分のスマホを登録します。いまのパスコードを入れてください',
    nw: 'はじめのパスコードのままです。先に、自分だけのパスコードに変えます。新しいパスコード（数字か英字で4〜6文字）を入れてください',
    nw2: '確かめのため、新しいパスコードをもう一度入れてください'
  };
  function paintEnr(msg) {
    if (!enr) { reset(); return; }
    view = 'enr'; mark(); panelTone('');
    var l = ENR_LBL[enr.step];
    put($('k-panel'), [
      el('p', { cls: 'lbl', id: 'k-lbl', text: l }), msgP(msg),
      enr.step === 'cur' ? null : el('p', { cls: 'state', text: '次の打刻から、新しいパスコードを使います。' }),
      codeBox(), abcBtn(), keysBox(), btn('back', 'やめる（登録しない）', { 'data-k': 'home' })
    ]);
    say(msg || l);
    armIdle();
  }
  function enrOk() {
    if (!enr) { reset(); return; }
    var c = code; code = '';
    if (enr.step === 'cur') { enr.cur = c; enrSend(null); return; }
    paintAt = Date.now();   /* 続けて同じ形の画面が出るので、重ね押しを次の画面に当てない */
    if (enr.step === 'nw') { enr.nw = c; enr.step = 'nw2'; abc = false; paintEnr(); return; }
    if (c.toLowerCase() !== enr.nw.toLowerCase()) { enr.nw = ''; enr.step = 'nw'; paintEnr('2回の入力が違いました。新しいパスコードを、はじめから入れてください。'); return; }
    enrSend(enr.nw);
  }
  function enrSend(nw) {
    var my = ++gen, e0 = enr;
    clearTimeout(idleT);
    view = 'wait'; mark(); panelTone('');
    lblOnly('確かめています…');
    loadQr().then(function () {
      if (my !== gen) return null;
      return withTimeout(rpc('kintai_clock_enroll', { p_client_id: e0.cid, p_code: e0.cur, p_new: nw, p_device: deviceKey() }), PUNCH_TIMEOUT_MS);
    }).then(function (r) {
      if (my !== gen) return;
      if (r && r.ok === true && typeof r.code === 'string' && /^[0-9a-f]{40}$/.test(r.code)) { paintQr(r.code, r.changed === true); return; }
      var er = r && r.error;
      if (er === 'initial') { enr.step = 'nw'; paintEnr(); return; }
      if (er === 'badpass' || er === 'samefirst' || er === 'samepin') {
        enr.nw = ''; enr.step = 'nw';
        paintEnr(er === 'samefirst' ? 'はじめのパスコードと同じ物は使えません。別の物にしてください。' : er === 'samepin' ? 'スマホで「自分の勤怠」を開く時の暗証番号と同じ物は使えません。別の物にしてください。' : 'パスコードは、数字か英字で4〜6文字にしてください。');
        return;
      }
      if (er === 'mismatch') {
        enr.fails++; enr.cur = ''; enr.step = 'cur';
        if (enr.fails >= PASS_TRIES) { homeWith('パスコードが' + PASS_TRIES + '回違いました。' + ENR_ASK); return; }
        paintEnr('パスコードが違います。もう一度入れてください（あと ' + (PASS_TRIES - enr.fails) + ' 回）。');
        return;
      }
      homeWith(er === 'late' ? '打刻から時間がたったため、ここでは登録できません。' + ENR_ASK
        : er === 'toomany' ? 'もう2台登録してあります（1人2台まで）。スマホを替えた時は、事務所で前のスマホの登録を取り消してもらってください。'
        : er === 'busy' ? 'いまは登録の QR を出せません（番号の間違いか、出した回数が多いため）。少し待ってください。' + ENR_ASK
        : 'うまくいきませんでした。' + ENR_ASK);
    })['catch'](function (e) {
      var cd = e && e.code, gone = cd === 'PGRST202' || cd === '42883';
      if (gone) enrOn = false;   /* 口がまだ無い: 以後はボタンを出さない */
      if (my !== gen) return;
      if (gone) { homeWith('この端末では、まだスマホの登録を使えません。'); return; }
      if (!isNet(e)) note('スマホの登録の QR', e);
      homeWith((isNet(e) ? '通信できないため、登録の QR を出せませんでした（打刻は記録できています）。' : 'うまくいきませんでした（打刻は記録できています）。') +
        (nw ? '新しいパスコードに変わっていることがあります。次の打刻で新しい方が違うと出た時は、はじめのパスコードを入れてください。' : '') + ENR_ASK);
    });
  }
  function paintQr(c, changed) {
    var u = new URL('kintai-self.html', location.href), svg = null; u.search = ''; u.hash = 'c=' + c;
    try { svg = window.SUQr.svg(u.href, { px: 300, label: 'スマホの登録の QR（自分のスマホのカメラで読んでください）' }); } catch (e) { note('スマホの登録の QR', e); }
    u = null; enr = null; code = '';
    if (!svg) { homeWith('QR を描けませんでした。' + (changed ? 'パスコードは変わりました。次の打刻から、新しいパスコードを使います。' : '') + ENR_ASK); return; }
    view = 'qr'; mark(); panelTone('');
    var l = '自分のスマホのカメラで、この QR を読んでください';
    put($('k-panel'), [
      el('p', { cls: 'lbl', text: l }),
      changed ? el('p', { cls: 'msg warn', text: 'パスコードを変えました。次の打刻から、新しいパスコードを使います。' }) : null,
      el('div', { cls: 'qr' }, [svg]),
      el('p', { cls: 'qr-t', text: 'スマホに「自分の勤怠」が開きます。スマホで4桁の暗証番号を決めると、登録できます。' }),
      el('p', { cls: 'qr-t', text: 'この QR は1回だけ・10分だけ使えます。この画面は2分で閉じます。給与明細は、事務所が本人に確かめた後に見られます。' }),
      btn('back', 'スマホで開けたら閉じる（次の人へ）', { 'data-k': 'home' })
    ]);
    say(l);
    clearTimeout(idleT); idleT = setTimeout(reset, QR_MS);
  }

  /* ── v3.1: 今日の打刻（右の履歴）。開いた時・30秒ごと・打刻が終わった時に読む。メモリにも持たず画面に出すだけ。
     読めない時は「履歴を読めません」と出し、前に出した一覧は残す（打刻はできる） ── */
  var RECENT_MS = 30000, recentP = null;
  function loadRecent() {
    if (recentP) return recentP;
    recentP = withTimeout(rpc('kintai_clock_recent', {}), ROSTER_TIMEOUT_MS).then(function (r) {
      if (!r || r.ok !== true || !Array.isArray(r.items)) throw new Error('bad recent');
      paintRecent(r.items.filter(function (x) { return x && (x.kind === 'in' || x.kind === 'out' || (brkOn && isBrk(x.kind))) && typeof x.name === 'string' && !isNaN(Date.parse(x.at)); }).slice(0, 50));   /* 休憩の行は設定が入の時だけ出す */
    })['catch'](function (e) {
      var c = e && e.code;
      if (!isNet(e) && c !== 'PGRST202' && c !== '42883' && !(e && e.message === 'bad recent')) note('今日の打刻', e);
      $('k-hist-msg').className = 'h-msg ng'; $('k-hist-msg').textContent = '履歴を読めません（打刻はできます）'; $('k-hist-msg').hidden = false;
    }).then(function () { recentP = null; });
    return recentP;
  }
  function paintRecent(items) {
    $('k-hist-msg').className = 'h-msg'; $('k-hist-msg').textContent = items.length ? '' : 'まだ打刻はありません';
    $('k-hist-msg').hidden = items.length > 0;
    put($('k-hist'), items.map(function (x) {
      var k = x.kind === 'in' ? 'in' : 'out';
      if (isBrk(x.kind)) k = x.kind;   /* v6: 休憩の行（「休憩」「戻り」） */
      var ms0 = Date.parse(x.at), d0 = new Date(ms0 + 9 * 3600000);
      var day = jstDayNo(ms0) === jstDayNo(Date.now()) ? '' : (d0.getUTCMonth() + 1) + '/' + d0.getUTCDate() + ' ';   /* 今日でない打刻は日付を添える（総点検 2026-11-20） */
      return el('li', { cls: 'h-' + KINDS[k].cls }, [el('span', { cls: 't', text: day + hm(ms0) }), el('span', { cls: 'k', text: k === 'in' ? '出勤' : k === 'out' ? '退勤' : KINDS[k].big }), el('span', { cls: 'n', text: x.name })]);
    }));
  }

  /* ── 控えの件数と、送れなかった控え ── */
  var LATE_MS = 60 * 60000;
  function paintFoot() {
    var q = readList(Q_KEY).filter(function (x) { return !inflight[x.id]; }).length, f = readList(F_KEY).length;   /* 今送っている最中の打刻は数えない */
    var late = readList(Q_KEY).some(function (x) { return Date.now() - x.at >= LATE_MS; });   /* 長く送れていない控えは、色を替えて事務所へ知らせてもらう */
    put($('k-foot'), [
      q ? el('span', { cls: 'chip' + (late ? ' ng' : ''), role: 'status', text: '送信待ちの打刻 ' + q + ' 件' + (late ? '（1時間以上 送れていません。事務所へ知らせてください）' : '（自動で送ります）') }) : null,
      f ? btn('chip ng', '送れなかった打刻 ' + f + ' 件（事務所へ）', { 'data-k': 'failed', disabled: busyView(), 'aria-disabled': busyView() ? 'true' : null }) : null
    ]);
  }
  function paintFailed() {
    clearTimeout(doneT);
    view = 'failed'; mark();
    panelTone('');
    var f = readList(F_KEY);
    shownFail = f.map(function (x) { return x.id; });   /* 「消す」で消すのは、ここに出した控えだけ（出した後に増えた分は残す） */
    var td = function (t) { return el('td', { text: t }); };
    put($('k-panel'), [el('p', { cls: 'lbl', text: '送れなかった打刻' }), el('p', { cls: 'msg warn', text: '事務所の勤怠管理にも同じ知らせが出ます。事務所で打刻を足したら「消す」を押します。' }),
      el('table', { cls: 'qlist' }, [el('tbody', null, f.map(function (x) {
        var d = new Date(x.at + 9 * 3600000);
        /* 名前で選んだ控え（sid あり）は、●で隠して入れたパスコードを出さず、選んだ名前（名簿から引く・控えには名前を入れない）を出す */
        var st = x.sid ? (roster || []).filter(function (s) { return s.id === x.sid; })[0] : null;
        var who1 = x.sid ? (st ? '選んだ名前 ' + st.name : '名前で選んだ打刻（今の名簿にいない人・職員ID ' + x.sid + '）') : '番号 ' + maskCode(x.code);   /* 名簿に居ない人（休止など）は誰の分か分かるように職員ID を出す（番号は出さない） */
        return el('tr', null, [td(who1), td(KINDS[x.kind] ? KINDS[x.kind].label : ''), td((d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + hm(x.at)), td(x.why || '')]);
      }))]),
      btn('back', '事務所へ伝えたので消す', { 'data-k': 'clearfail' }), btn('back', '戻る', { 'data-k': 'back' })]);
    armIdle();
  }

  /* 名前で選んだ控えの送信が打ち切られた回数（メモリだけ・控えの id ごと）。3回で10分休み、また3回まで送る
     （打ち切られてもサーバーは照合を終えて、合わない時は失敗を数えるため。共有のアカウントの止め（10分に20回）に届かせない・反証レビュー 2026-11-20・
     名前を選んだ打刻は全部この道を通るので、画面を開いたままでも必ずまた送る・2026-12-24） */
  var chkTO = {}, CHK_MAX = 3, CHK_REST_MS = 10 * 60000;
  function chkRest(id) {
    var c = chkTO[id];
    if (c && c.n >= CHK_MAX && Date.now() - c.at >= CHK_REST_MS) { delete chkTO[id]; c = null; }
    return !!c && c.n >= CHK_MAX;
  }
  function flush() {
    if (flushing || !navigator.onLine) return Promise.resolve();
    var q = readList(Q_KEY);
    if (!q.length) return Promise.resolve();
    flushing = true;
    var i = 0, sent = 0, bad = 0, SKIP = {};
    var step = function () {
      if (i >= q.length) return null;
      var it = q[i];
      if (inflight[it.id]) { i++; return step(); }   /* 画面が今送っている控えは飛ばす（送り終えれば消える・届かなければ次の回に送る） */
      if (it.sid && chkRest(it.id)) { i++; return step(); }   /* 送信が3回打ち切られた控えは、10分のあいだ飛ばす（送信待ちには残す） */
      /* 名前を選んだ控え（sid あり）は選んだ人も送る。番号が合わない時は記録されない
         （番号だけで送ると、打ち間違いや同じ番号がほかの人に当たった時にその人の打刻になるため・総点検 2026-11-20・統合 0255） */
      return withTimeout(sendPunch(it, true), PUNCH_TIMEOUT_MS)['catch'](function (e) {
        if (it.sid && e && e.message === 'timeout') chkTO[it.id] = { n: ((chkTO[it.id] || {}).n || 0) + 1, at: Date.now() };
        if (isNet(e) || ++bad >= 3) throw e;   /* 通信の失敗・続けて3件の失敗は、次の回にまとめて送り直す */
        note('控えの送信', e);
        return SKIP;   /* この控えだけの失敗: 送信待ちに残し、次の控えへ進む（1件のために後ろの打刻を待たせない） */
      }).then(function (r) {
        if (r === SKIP) { i++; return step(); }
        bad = 0;
        if (r && r.error === 'busy') return null;   /* 一時的な断り（番号の総当たりの止め）。送信待ちに残し、次の回に送り直す（指摘7） */
        var rest = readList(Q_KEY).filter(function (x) { return x.id !== it.id; });
        if (!(r && r.ok === true)) {
          var why = r && r.error === 'mismatch' ? 'パスコードが選んだ名前と合わない' : r && r.error === 'stale' ? '時刻が古すぎる' : (r && r.error === 'notfound' ? '番号が見つからない' : r && r.error === 'many' ? '同じ番号の人が2人以上いる' : r && r.error === 'badkind' ? '休憩の打刻を使っていない' : '受け付けられない');
          var fi = { code: it.sid ? NO_CODE : it.code, kind: it.kind, id: it.id, at: it.at, why: why };   /* 選んだ人が分かる控えには番号（パスコード）を残さない */
          if (it.sid) fi.sid = it.sid;
          var f = readList(F_KEY); f.push(fi);
          if (!writeList(F_KEY, f)) return null;   /* 送れなかった控えに書けない時は送信待ちから消さない（両方から消えないように・指摘10） */
        }
        writeList(Q_KEY, rest);
        i++; sent++;
        return step();
      });
    };
    return Promise.resolve().then(step)['catch'](function (e) { if (!isNet(e)) note('控えの送信', e); })
      .then(function () { flushing = false; paintFoot(); if (sent) loadRecent(); if (resting) keepAwake(); });   /* 画面を消している間に送り終えたら、本体も眠れるようにする */
  }

  /* ── 操作 ── */
  function bind() {
    /* 画面を消している間: どこを触っても戻すだけ（touchend で止めて、後から来るクリックを下のボタンに当てない）。キーも戻すだけで、番号や決定に使わない */
    $('k-rest').addEventListener('touchend', function (e) { e.preventDefault(); unrest(); }, { passive: false });
    $('k-rest').addEventListener('click', function (e) { e.stopPropagation(); unrest(); });
    document.addEventListener('keydown', function (e) { if (resting) { e.preventDefault(); e.stopImmediatePropagation(); } unrest(); }, true);
    ['pointerdown', 'touchstart', 'wheel'].forEach(function (n) { document.addEventListener(n, function () { if (!resting) armRest(); }, { capture: true, passive: true }); });
    document.addEventListener('click', function (e) { if (Date.now() - backAt < TAP_GUARD_MS) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    document.addEventListener('click', function (e) {
      keepAwake();
      var b = e.target.closest ? e.target.closest('button') : null;
      /* 完了の画面は枠のどこを押しても次の人へ（出した直後の重ね押しは無視する） */
      /* 「いまの打刻を取り消す」（完了の画面・待受）。出した直後の重ね押しでは開かない */
      if (b && b.getAttribute('data-k') === 'undo') { if (view === 'done' ? Date.now() - doneAt >= TAP_GUARD_MS : !tooSoon() && !bandSoon()) startUndo(b.getAttribute('data-u')); return; }
      if (b && b.getAttribute('data-k') === 'enr') { if (view === 'done' && Date.now() - doneAt >= TAP_GUARD_MS) startEnr(b.getAttribute('data-u')); return; }
      if (view === 'done' && e.target.closest && e.target.closest('#k-panel')) { if (Date.now() - doneAt >= TAP_GUARD_MS) reset(); return; }
      if (!b) return;
      armIdle();
      if (b.getAttribute('data-p')) {
        var sure = b.getAttribute('data-sure') === '1';
        if (sure && Date.now() - askAt < TAP_GUARD_MS) return;   /* 確かめを出した直後の重ね押しで「はい」にしない */
        armAudio(); punch(b.getAttribute('data-p'), sure); return;
      }
      /* v3: 待受の「出勤」「退勤」・事業所の切り替え・氏名 */
      var g = b.getAttribute('data-g'), o = b.getAttribute('data-o'), sid = b.getAttribute('data-sid');
      if (g) {
        if (tooSoon()) return;
        if (view === 'home') { armAudio(); startPick(g); } else if (view === 'pick' || view === 'pass') { armAudio(); switchKind(g); }
        return;
      }
      if (o) { if (view === 'pick' && isOffice(o)) { office = o; saveOffice(o); paintPick(); } return; }
      var so = b.getAttribute('data-s');
      if (so) {
        if (view === 'pick' && !tooSoon() && (so === 'hire' || so === 'kana')) {
          sortBy = so; paintPick(); say(so === 'kana' ? '五十音順に並べました' : '入職順に並べました');
          try { $('k-panel').querySelector('[data-s="' + so + '"]').focus(); } catch (_) {}   /* 描き直しで焦点を失わない */
        }
        return;
      }
      if (sid) { if (view === 'pick' && !tooSoon()) pickStaff(sid); return; }
      var k = b.getAttribute('data-k');
      if (!k) return;
      if (k === 'home') { if (view !== 'qr' || !tooSoon()) reset(); return; }   /* 「決定」の重ね押しで、出たばかりの QR を閉じない */
      if (k === 'bycode') { if (!tooSoon() && !bandSoon()) toCode(); return; }
      if (k === 'back') { if (view === 'who') toCode(); else reset(); return; }   /* 「番号を入れ直す」は番号の画面へ・送れなかった打刻の「戻る」は待受へ */
      if (k === 'no') { if (view === 'confirm' && who) { if (who.flow === 'name') reset(); else paintWho(false); } return; }
      if (k === 'failed') { if (!busyView() && !bandSoon()) paintFailed(); return; }   /* 照合中・送信中は開かない（審査の指摘4） */
      if (k === 'clearfail') {
        var ids = shownFail.slice();
        if (ids.length && confirm('ここに出ている送れなかった打刻 ' + ids.length + ' 件を消します。事務所の管理画面で足し終えましたか？')) {
          if (writeList(F_KEY, readList(F_KEY).filter(function (x) { return ids.indexOf(x.id) < 0; }))) { shownFail = []; reset(); }
        }
        return;
      }
      if ((view === 'pass' || view === 'undo' || view === 'enr') && tooSoon()) return;   /* 氏名・取り消しを押した指がそのままテンキーに当たらないように */
      press(k);
    });
    document.addEventListener('keydown', function (e) {
      if (view === 'done' && (e.key === 'Enter' || e.key === ' ')) {
        if (e.target && e.target.getAttribute && /^(undo|enr)$/.test(e.target.getAttribute('data-k') || '')) return;   /* 取り消す・スマホに登録のボタンに焦点がある時は、そのボタンを押す */
        if (Date.now() - doneAt >= TAP_GUARD_MS) reset(); e.preventDefault(); return;
      }
      if (view === 'code' || view === 'pass' || view === 'undo' || view === 'enr') {
        if (e.metaKey || e.ctrlKey || e.altKey) return;   /* 読み込み直しなどの近道のキーは横取りしない */
        if (/^[0-9A-Za-z]$/.test(e.key)) { press(e.key.toUpperCase()); e.preventDefault(); }
        else if (e.key === 'Backspace') { press('clr'); e.preventDefault(); }
        else if (e.key === 'Enter') { press('ok'); e.preventDefault(); }
        else if (e.key === 'Escape') reset();
      } else if (e.key === 'Escape' && view !== 'boot' && view !== 'gate' && !(view === 'wait' && enr)) reset();   /* 登録の答えを待つ間は閉じない（パスコードが変わったかを知らせるため） */
    });
    window.addEventListener('online', function () { flush(); });
    /* 本体が点いて戻った時は、押さなくても待受を出し、控えの打刻をすぐ送る */
    var back = function () {
      if (document.visibilityState !== 'visible') { hidAt = Date.now(); return; }
      /* 本体が眠っている間は30秒のタイマーも止まる。30秒以上消えていたら、前の人の名前・番号の画面を次の人に見せない（照合中・送信中は打刻を落とさないよう、そのまま終わらせる） */
      if (hidAt && Date.now() - hidAt >= IDLE_MS && view !== 'home' && !busyView()) reset();
      hidAt = 0;
      if (resting) unrest(); else { armRest(); refresh(); }
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', function (e) { if (e.persisted) back(); });
  }

  /* ── 新しい版の自動の読み込み（2026-12-25）。打刻の端末は開いたままなので、直した版が公開されても届かない。
     30分ごとに画面の HTML を読み、部品の版（?v=）が替わっていて、新しい部品が全部取れた時だけ、待受・送信待ちなし・1分以上だれも触っていない時に読み込み直す。
     読み込み直しても替わらない時に繰り返さないよう、試した版をこのタブの間だけ覚え、6時間は同じ版で試さない ── */
  var UPD_MS = 30 * 60000, UPD_IDLE_MS = 60000, UPD_AGAIN_MS = 6 * 3600000, U_KEY = 'kintai_clock_upd', updAt = 0, updP = false;
  function canReload() {
    return view === 'home' && navigator.onLine && !flushing && !readList(Q_KEY).length && Date.now() - touchAt >= UPD_IDLE_MS && !document.querySelector('dialog[open]');
  }
  function checkUpdate() {
    if (updP || Date.now() - updAt < UPD_MS || !canReload()) return Promise.resolve();
    updP = true; updAt = Date.now();
    var sig = '';
    return withTimeout(fetch(location.pathname, { cache: 'reload' }), PUNCH_TIMEOUT_MS).then(function (r) {
      if (!r.ok) throw new Error('fetch');
      return r.text();
    }).then(function (h) {
      var re = /<script[^>]* src="([a-z0-9-]+\.js\?v=[0-9.-]+)"/g, m, next = [], now = {};
      while ((m = re.exec(h))) next.push(m[1]);
      Array.prototype.forEach.call(document.querySelectorAll('script[src]'), function (x) { now[x.getAttribute('src')] = 1; });
      var diff = next.filter(function (x) { return !now[x]; });
      if (!diff.length || !next.some(function (x) { return x.indexOf('kintai-clock.js?') === 0; })) return false;   /* 替わっていない・この画面の HTML ではない（途中の案内の画面など） */
      sig = diff.join('|');
      var was = {}; try { was = JSON.parse(sessionStorage.getItem(U_KEY) || '{}') || {}; } catch (_) {}
      if (was.sig === sig && Date.now() - was.at < UPD_AGAIN_MS) return false;
      return withTimeout(Promise.all(diff.map(function (x) { return fetch(x).then(function (r) { if (!r.ok) throw new Error('fetch'); return r.text(); }); })), PUNCH_TIMEOUT_MS).then(function () { return true; });
    }).then(function (go) {
      if (!go || !canReload()) { if (go) updAt = 0; return; }   /* 確かめている間に触られた: 次に空いた時にもう一度 */
      try { sessionStorage.setItem(U_KEY, JSON.stringify({ sig: sig, at: Date.now() })); } catch (_) { return; }   /* 覚えられない時は、繰り返しを防げないので読み込み直さない */
      location.reload();
    })['catch'](function (e) { if (!isNet(e)) note('新しい版の確かめ', e); }).then(function () { updP = false; });
  }

  /* 起動。通信できず開けなかった時（門番の error）は、20秒ごとと、つながった時に自分で試し直す（朝に電波が無かっただけで、だれかが押すまで打刻できない、を防ぐ） */
  var started = false, gateT = null, gateWait = false;
  function start() {
    clearTimeout(gateT); gateWait = false;
    window.SUAppGate.run('kintai-clock', {
      dirty: function () { return view === 'who' || view === 'confirm' || view === 'wait' || view === 'sending' || view === 'undo' || view === 'enr' || view === 'qr'; },
      onDeny: function (d) { if (d && d.why === 'error' && !started) { gateWait = true; gateT = setTimeout(start, 20000); } return false; }
    }).then(function (ok) {
      if (!ok) { if (!started) view = 'gate'; return; }
      if (started) return;
      started = true; clearTimeout(gateT);
      ensureDeviceKey();
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist()['catch'](function () {}); } catch (_) {}   /* 控えを端末の片付けで消されにくくする（断られても動く） */
      bind();
      $('k-body').hidden = false;
      office = readOffice();
      reset();   /* 待受を出し、名簿を読みに行く */
      scrubFailed();   /* 前の版の画面が、選んだ人と番号を一緒に残した分 */
      flush();
      setInterval(function () { flush(); keepAwake(); }, FLUSH_MS);   /* 「画面を消さない」を断られた・外された時も、ここで取り直す */
      setInterval(loadRoster, ROSTER_MS);
      loadRecent();
      setInterval(loadRecent, RECENT_MS);
      updAt = Date.now(); setInterval(checkUpdate, 60000);
      keepAwake(); armRest();
      try { if (window.SUPerf) window.SUPerf.ready(); } catch (_) {}
    })['catch'](function (e) { note('起動', e); });
  }
  function boot() {
    tick(); setInterval(tick, 1000);
    if (!window.SUAppGate || !window.KintaiCalc) {
      $('k-gate').hidden = false; $('k-gate').textContent = '画面の部品を読み込めませんでした。つながったら自動で開き直します。';
      /* 部品が届かなかった時: 30秒ごとに、ページが読めるようになったかを見て読み込み直す */
      setInterval(function () { if (navigator.onLine) fetch(location.pathname, { cache: 'no-store' }).then(function (r) { if (r.ok) location.reload(); })['catch'](function () {}); }, 30000);
      return;
    }
    window.addEventListener('online', function () { if (gateWait) start(); });
    start();
  }
  boot();
})();
