/* su-report.js — 現場から不具合を1タップで報告するための共有部品（2026-09-06 新設・2026-10-04 全画面＋自動報告）
 *
 * なぜ必要か: 稼働中ツールの不具合は「職員 → 代表 → Claude」の口伝でしか届かず、
 *   届く頃には「印刷が崩れる」まで圧縮されて端末・ブラウザ・状態が失われている。
 *   そのため再現に往復が増える。押した瞬間の状況を機械が添える。
 *
 * 個人情報の扱い（設計の中心）:
 *   ・集めるのは下の allowlist だけ。localStorage の【値】は一切読まない。
 *     接続設定は「設定あり/なし」の真偽だけを見る（宛先も合言葉も読まない・書かない）。
 *   ・入居者名・記録・処方は自動収集しない。自由記述に書くかどうかは職員の判断。
 *     報告は直す担当が見る場所（非公開の GitHub の Issue）に載るため、画面にその旨と「氏名・居室番号・病名は書かない」を出す。
 *   ・送る前に【全文を画面に出す】。本人が見ていない文字は外に出ない。
 *   ・エラーの文（メッセージ）は送らない。V8 のエラー文はデータの中身（氏名など）を含むことがあるため、
 *     送るのは「エラーの種類（TypeError 等）とファイル名:行番号」だけ。
 *
 * 動作:
 *   既定は「本文をコピー」— LINE等に貼って送る。サーバーは要らない。
 *   送信先（接続設定の「不具合の報告先」＝ localStorage su_report_endpoint と合言葉 su_report_token）が
 *   両方あれば「そのまま送信」も出る。送る先は <endpoint>?k=<合言葉>。
 *
 * ★2026-10-04（代表者の決定）: 全画面に置く。画面で起きたエラー（su-errors.js が拾ったもの）は、
 *   送信先が設定されている端末からだけ【自動で】送る。同じエラーは30分に1回に間引く。
 *   送信先が無い端末では何もしない＝今までどおり。
 * ★ボタンの置き場所: 右上の丸（su-appnav.js）がある画面では、どの幅でもボタンを浮かべず、丸の窓の一番下の行から開く（下の navLook）。
 *   丸の無い画面（メニュー・自分の勤怠）と、丸の部品が使えない時だけ、次のとおり浮かべる。右下が基本。右下に別の固定要素（週間計画の「＋」等）が重なるなら左下へ、
 *   下端のバー（.bnav 等）があればその上へ、自分で測って置く。印刷には出さない。
 *   重なり順は画面のモーダルより下（z-index 30）＝モーダルの「保存」を覆わない。モーダルの中では報告できない（閉じてから押す）。
 *   他の画面の中に枠（iframe）として埋め込まれている時はボタンを出さない（自動報告は効く）。
 *
 * ★2026-10-04（代表者の決定・提案3）: 画面の指摘（注釈モード）。管理者（Google＋2段階認証でログイン中）にだけ、
 *   報告の枠に「画面の場所を指して報告」を出す。押すと su-annot.js を読み込み、画面の部品を指して一言ずつ書ける。
 *   送るのは「【画面の指摘】」で始まる本文（指摘ごとの一言・部品の場所・大きさ）と、文字を塗りつぶした配置図（数値だけ）。
 *   管理者かどうかは、この端末にログインの記録がある時だけ su-auth.js に聞く（現場端末では聞かない）。
 *   これは「ボタンを出すかどうか」だけの判定で、受け付けるかどうかは今までどおり受け口の合言葉が決める。
 *
 * ★2026-10-14（代表者の依頼）: ログインしている端末は、Supabase の受け口（Edge Function su-report）へ送る。
 *   受け口が送った人のログイン（JWT）を確かめ、報告者（auth.uid()）を残し、名簿（入居者・職員・許可リスト）で伏せてから
 *   非公開のリポジトリに Issue を作る（care-backend の 0015・supabase/functions/su-report）。合言葉は要らない。
 *   ログインしていない端末・新しい受け口に届かない・断られた時だけ、移行の間は今までの合言葉の受け口へ送る（代表者の選択）。
 *
 * 使い方: 各ツールの </body> の直前で（?v= は今の版の日付・全画面で同じ値にそろえる）
 *   <script defer src="su-report.js?v=YYYY-MM-DD" data-tool="週間計画"></script>
 *   defer を付けて後読みにする（画面を描くのを待たせない・2026-12-30）。エラーの自動報告を行わない画面は data-auto="off" を足す。
 *   決まりの全文は .claude/rules/shared-parts.md
 */
(function () {
  'use strict';
  if (window.__suReportLoaded) return;
  window.__suReportLoaded = true;

  var TOOL = (document.currentScript && document.currentScript.dataset.tool) || document.title || location.pathname;
  var FILE = (location.pathname.split('/').pop() || location.pathname).split('?')[0];
  /* 全支援俯瞰の「訪問だけ」（?view=visit・頭の印 data-ov-mode）は、統合の前の訪問 週間俯瞰の名前で報告し、自動報告の間引きも分ける（2026-12-06） */
  try { if (FILE === 'support-overview.html' && document.documentElement.getAttribute('data-ov-mode') === 'visit') FILE = 'visit-overview.html'; } catch (e) {}
  /* 「左右比較」（?view=compare）は統合の前の左右比較の名前で報告する（2026-12-06） */
  try { if (FILE === 'support-overview.html' && document.documentElement.getAttribute('data-ov-mode') === 'compare') FILE = 'overview-compare.html'; } catch (e) {}
  var T0 = Date.now();
  var ERRORS = [];   // 直近のJSエラー（種類と場所だけ・最大5件）
  var NOTES = [];    // 画面に出さない記録（su-errors.js の note）の控え（種類と場所だけ・最大3件）。ERRORS と分ける＝本物のエラーを押し出さない
  var AUTO_LS = 'su_report_auto_v1';          // 自動報告の間引き（{署名: 送った時刻}）
  var AUTO_GAP_MS = 30 * 60 * 1000;           // 同じエラーは30分に1回
  var AUTO_MAX_PER_LOAD = 10;                 // 1回の画面表示で自動送信する上限（暴走しても止まる）
  var autoSent = 0;
  /* su-errors.js の note（画面に出さない記録・2026-10-08 監査10月版 #8）から来たものは、1回の画面表示で1件だけ送る。
     容量いっぱいの端末では間引きの控えも書けず、別々の場所の失敗が一度に来るため、上限の10件を使い切って
     後から起きた本物のスクリプトエラーが送られなくなる（2026-10-08 審査の指摘）。 */
  var NOTE_KIND = '保存・同期の失敗';
  var autoNoteSent = 0;
  /* ★note は「場所（where）ごとに1件・1回の画面表示で合計3件まで」（2026-10-10・監査10月版 第2版 13）。
     以前は合計1件だけで、最初の軽い失敗が、後から別の場所で起きた本物の失敗の報告を塞いでいた。 */
  var AUTO_NOTE_MAX = 3;
  var autoNoteWhere = {};
  /* 空だった catch を機械で記録つきにした分（種類「空のcatch」・2026-12-05・本人指示）は、速さの記録（su-perf.js）が
     端末の中で場所ごとに数えるだけにし、ここでは自動で送らず、報告に付ける控えにも載せない。
     数百か所あり、ふだんから起きてよい失敗（端末の保存領域・読めない控えなど）も含むため、送ると報告の Issue が溢れ、
     本物のエラーの控え（直近5件）も押し出すため。数える場所の多い順は perf-report.html の「黙って失敗した回数」で見る。 */
  var QUIET_KIND = '空のcatch';

  /* エラー文からは「種類」だけを取り出す（文の中身は送らない）。where は ファイル名:行 だけ（クエリは落とす） */
  function errType(msg) {
    var s = String(msg || '');
    var m = s.match(/\b([A-Z][A-Za-z]*Error)\b/);
    return m ? m[1] : 'エラー';
  }
  function cleanWhere(where) {
    /* note の場所は「画面:何の書き込み」の決まった言葉（例 care:未送信の印・weight:未送信の控え）。データは入らないのでそのまま残す */
    var n = String(where || '').match(/^[a-z]{2,12}:[^\s:/?#<>"'&]{1,40}$/);
    if (n) return n[0];
    var w = String(where || '').replace(/[?#][^:]*/, '');
    var m = w.match(/([A-Za-z0-9_.-]+\.(?:html|js)):?(\d+)?/);
    return m ? (m[1] + (m[2] ? ':' + m[2] : '')) : '';
  }
  function pushErr(s, list, max) {
    list = list || ERRORS; max = max || 5;
    s = String(s || '').replace(/\s+/g, ' ').slice(0, 120);
    if (!s) return;
    if (list.indexOf(s) === -1) list.push(s);
    if (list.length > max) list.shift();
  }
  window.addEventListener('error', function (e) {
    if (!e || (!e.message && !e.error)) return;
    pushErr(errType(e.message || (e.error && e.error.message)) + (e.filename ? ' @' + cleanWhere(String(e.filename).split('/').pop() + ':' + (e.lineno || 0)) : ''));
  });
  window.addEventListener('unhandledrejection', function (e) {
    pushErr('未処理のPromise: ' + errType(e && e.reason && (e.reason.message || e.reason)));
  });

  // ── 収集する事実の allowlist。ここに無いものは集めない ──
  function device() {
    var ua = navigator.userAgent;
    var os = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
      : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android'
        : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'その他';
    var br = /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Edg\//.test(ua) ? 'Edge'
      : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'その他';
    return os + ' / ' + br;
  }
  function role() {
    try { return localStorage.getItem('su_device_role') === 'field' ? '現場端末' : '事務所端末'; }
    catch (e) { return '不明'; }
  }
  function connected() {
    // 【真偽だけ】を見る。宛先も合言葉も読まない
    try {
      var keys = ['su_sync_common', 'ws_settings', 'rmaster_cfg'];
      for (var i = 0; i < keys.length; i++) if (localStorage.getItem(keys[i])) return '設定あり';
      return '設定なし（未接続）';
    } catch (e) { return '不明'; }
  }
  /* 版（2026-11-21・代表者の決定「案1」）: 画面に build/version の印があればそれ、無ければ画面の公開時刻
     （document.lastModified＝GitHub Pages が返す最終更新の時刻）。印も時刻も無い・読めない時は「記載なし」。
     最終更新の印が無いと、ブラウザは読むたびに「今」を返すので、読んだ時刻から2秒以内の値は使わない（反証レビュー: 開いた時刻と比べると、後で起きたエラーで送る時刻が公開時刻に見えた） */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function build() {
    var m = document.querySelector('meta[name="build"], meta[name="version"]');
    if (m && m.content) return m.content;
    try {
      var d = new Date(document.lastModified);
      if (isNaN(d.getTime()) || Math.abs(Date.now() - d.getTime()) < 2000) return '記載なし';
      return '画面の公開 ' + d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    } catch (e) { return '記載なし'; }
  }
  /* 手がかり（su-errors.js の hintOf が作る {cls, status, code}）を、送ってよい形だけにして1行にする（2026-11-21・代表者の決定「案1」）。
     ★送ってよい値の allowlist: 区分は下の8つの言葉・HTTP は 100〜599 の整数・符号は5文字の英大文字と数字か PGRST と3桁。
       形の違う値は捨てる（su-errors.js の古い版・ほかの部品から何が来ても、文の中身が報告に入らない）。区分が無ければ行を出さない */
  var HINT_CLS = ['通信の失敗', '時間切れ', '断り', 'サーバーの失敗', 'コードの例外', '端末の保存領域', 'ブラウザが伏せた例外', '不明'];
  function hintLine(h) {
    if (!h || typeof h !== 'object' || HINT_CLS.indexOf(h.cls) < 0) return '';
    var L = ['区分 ' + h.cls];
    var st = Number(h.status);
    if (st >= 100 && st <= 599 && Math.floor(st) === st) L.push('HTTP ' + st);
    if (typeof h.code === 'string' && /^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/.test(h.code)) L.push('符号 ' + h.code);
    return L.join(' ／ ');
  }
  function facts() {
    var mins = Math.round((Date.now() - T0) / 60000);
    var L = [];
    L.push('端末: ' + device() + ' / 画面 ' + window.innerWidth + '×' + window.innerHeight + '（倍率' + (window.devicePixelRatio || 1) + '）');
    L.push('役割: ' + role() + ' ／ 接続: ' + connected());
    L.push('版: ' + build() + ' ／ この画面を開いてから ' + mins + '分');
    return L;
  }

  function oneLine(s) { return String(s || '').replace(/\r?\n/g, ' ／ '); }
  function compose(symptom) {
    var L = [], ann = annot && annot.marks.length ? annot : null;
    L.push((ann ? '【画面の指摘】' : '【不具合報告】') + new Date().toLocaleString('ja-JP'));
    L.push('ツール: ' + TOOL + '（' + FILE + '）');
    L.push('症状: ' + (symptom ? oneLine(symptom) : '（未記入）'));   // 症状は1行にする（行頭の見出しと紛れないように）
    if (ann) {
      for (var j = 0; j < ann.marks.length; j++) {
        var m = ann.marks[j];
        L.push('指摘 ' + m.n + ': ' + oneLine(m.note) + ' ／ 部品: ' + m.sel + (m.desc ? ' ／ ' + m.desc : ''));
      }
    }
    L.push('──── ここから下は自動で付いた情報です ────');
    L = L.concat(facts());
    L.push('画面のエラー: ' + (ERRORS.length ? ERRORS.length + '件（種類と場所だけ）' : 'なし'));
    for (var i = 0; i < ERRORS.length; i++) L.push('  ' + (i + 1) + ') ' + ERRORS[i]);
    if (NOTES.length) {
      L.push('保存・同期の記録（画面には出していない）: ' + NOTES.length + '件（種類と場所だけ）');
      for (var k = 0; k < NOTES.length; k++) L.push('  ' + (k + 1) + ') ' + NOTES[k]);
    }
    if (ann) L.push('配置図: ' + (ann.layout ? '添付（部品の四角 ' + ann.layout.r.length + '個・文字は含まない）' : '作れなかった'));
    return L.join('\n');
  }
  /* 送る本文。配置図は最後の1行に数値だけで付ける（コピーには付けない＝LINE などに貼るには長すぎるため） */
  function payload(symptom) {
    var t = compose(symptom);
    if (annot && annot.marks.length && annot.layout) t += '\nSU-LAYOUT-V1 ' + JSON.stringify(annot.layout);
    return t;
  }
  // 自動報告の本文。職員が書く欄は無い＝エラーの種類・場所と端末の事実だけ
  function composeAuto(type, where, hint) {
    var L = [];
    L.push('【自動報告】' + new Date().toLocaleString('ja-JP'));
    L.push('ツール: ' + TOOL + '（' + FILE + '）');
    L.push('エラー: ' + type + (where ? '（' + where + '）' : ''));
    var hl = hintLine(hint);
    if (hl) L.push('手がかり: ' + hl);   // 「エラー:」の行は変えない（受け口が題名と束ね方をこの行から作る）
    L.push('──── 自動で付いた情報 ────');
    L = L.concat(facts());
    return L.join('\n');
  }

  // 送信先は【端末の localStorage】から読む（他ツールの接続先と同じ流儀＝配信物に URL や合言葉を載せない）。
  // 設定する所: 接続設定の「不具合の報告先」（URL と合言葉）。両方そろって初めて送れる。
  /* ★合言葉は URL に付けず、本文の1行目「SU-KEY-V1 <合言葉>」で送る（2026-10-10・監査10月版 第2版 8）。
     URL の ?k= は Apps Script の実行ログや途中の機器のログに残りうるため。受け口（gas/su-report-api.gs）は
     1行目を照合したら外し、シートには残さない。画面に出す本文・コピーには入らない（送る時だけ付ける）。 */
  /* ★9/06 の初期設定は送り先 URL の中に合言葉（?k=）を入れる手順だった。その形で保存した端末でも URL に載せないよう、
     URL から k= を外し、合言葉の欄が空ならその値を合言葉として使う（端末の保存値は書き換えない）。 */
  var KEY_IN_URL = /([?&])k=([^&#]*)&?/;
  function urlKey_(url) {
    var m = KEY_IN_URL.exec(url);
    if (!m) return { url: url, k: '' };
    var k = '';
    try { k = decodeURIComponent(m[2]); } catch (e) { k = ''; }
    return { url: url.replace(KEY_IN_URL, '$1').replace(/[?&]$/, ''), k: k };
  }
  function reportToken() {
    try {
      var tok = String(localStorage.getItem('su_report_token') || '').trim();
      if (!tok) tok = urlKey_(String(localStorage.getItem('su_report_endpoint') || '').trim()).k.trim();
      return (/[\r\n]/.test(tok) || tok.length > 200) ? '' : tok;   // 改行・長すぎる合言葉は使わない（黙って切り詰めない）
    } catch (e) { return ''; }
  }
  function endpoint() {
    try {
      var url = urlKey_(String(localStorage.getItem('su_report_endpoint') || '').trim()).url;
      if (!/^https:\/\//i.test(url) || !reportToken()) return '';     // https:// 以外（http:・javascript: 等）へは送らない
      if (KEY_IN_URL.test(url)) return '';   // k= が2つ以上ある崩れた URL へは送らない
      return url;
    } catch (e) { return ''; }
  }
  /* 受け口の応答（JSON の ok）まで見る。HTTP が 200 でも合言葉違い・形式違いは ok:false で返る */
  function post(url, body) {
    var tok = reportToken();
    if (!tok) return Promise.resolve({ ok: false, why: '合言葉が無い' });
    body = 'SU-KEY-V1 ' + tok + '\n' + body;
    return fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: body, keepalive: body.length < 20000   // keepalive は 64KB までしか送れない。配置図つきの大きい報告は普通に送る
    }).then(function (r) {
      if (!r.ok) return { ok: false, why: 'HTTP ' + r.status };
      return r.text().then(function (t) {
        try { var j = JSON.parse(t); return { ok: j && j.ok === true, why: j && j.error }; }
        catch (e) { return { ok: false, why: '応答が読めない' }; }
      });
    });
  }

  // ── 画面の指摘（管理者だけ）──
  var annot = null;   // { marks: [{ n, note, sel, desc, el }], layout }
  var ANNOT_SRC = 'su-annot.js?v=2027-01-01';
  // 管理者かどうかを聞くための部品。各画面が読む時と同じ版を書く（su-auth.js を直して ?v= を上げたら、ここも上げる）
  var AUTH_SRC = ['supabase-js-2.112.4.js', 'su-auth.js?v=2026-11-21'];
  var loading = {};
  /* 画面がすでに同じ部品の札（<script src>）を入れている時は、2本目を入れずに読み終わるのを待つ（su-auth.js を二重に動かさない） */
  function waitFor(test, ms) {
    return new Promise(function (ok, ng) {
      var t0 = Date.now();
      (function poll() { if (test()) ok(); else if (Date.now() - t0 > ms) ng(new Error('待ちきれない')); else setTimeout(poll, 100); })();
    });
  }
  function hasTag(name) {
    var ss = document.getElementsByTagName('script');
    for (var i = 0; i < ss.length; i++) if (String(ss[i].getAttribute('src') || '').split('?')[0].split('/').pop() === name) return true;
    return false;
  }
  function loadAuth() {
    if (window.SUAuth) return Promise.resolve();
    if (hasTag('su-auth.js')) return waitFor(function () { return !!window.SUAuth; }, 8000);
    var lib = window.supabase ? Promise.resolve()
      : (hasTag(AUTH_SRC[0]) ? waitFor(function () { return !!window.supabase; }, 8000) : loadScript(AUTH_SRC[0]));
    return lib.then(function () {
      if (window.SUAuth) return null;
      if (hasTag('su-auth.js')) return waitFor(function () { return !!window.SUAuth; }, 8000);   // 待っている間にほかの部品が入れた（2026-10-16）
      return loadScript(AUTH_SRC[1]);
    });
  }
  function loadScript(src) {
    if (loading[src]) return loading[src];
    loading[src] = new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = src; s.async = false;
      s.onload = function () { ok(); };
      s.onerror = function () { delete loading[src]; try { s.remove(); } catch (e) { /* 何もしない */ } ng(new Error('読み込めない: ' + src)); };   // 失敗した札は残さない（他の部品が「読み込み中」と思って待たないように）
      document.head.appendChild(s);
    });
    return loading[src];
  }
  /* この端末にログインの記録があるか（キーの名前だけを見る。中身は読まない） */
  function hasLogin() {
    try {
      for (var i = 0; i < localStorage.length; i++) if (/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i) || '')) return true;
    } catch (e) { /* 読めなければ無いものとする */ }
    return false;
  }
  var adminP = null;
  function isAdmin() {
    if (adminP) return adminP;
    if (role() === '現場端末' || !hasLogin() || typeof Promise === 'undefined') return Promise.resolve(false);
    adminP = new Promise(function (done) {
      var t = setTimeout(function () { done(false); }, 10000);
      loadAuth().then(function () { return window.SUAuth.check(); }).then(function (r) {
        clearTimeout(t);
        done(!!(r && r.status === window.SUAuth.STATUS.OK && r.role === 'admin'));
      }).catch(function () { clearTimeout(t); done(false); });
    }).then(function (ok) { if (!ok) adminP = null; return ok; });   // 管理者でなかった・聞けなかった時は、次に枠を開いた時にもう一度聞く
    return adminP;
  }

  // ── 送る（ログインの受け口が先・合言葉の受け口は移行の間だけ）──
  var FN_NAME = 'su-report';
  /* ログインしている端末だけ。届いて ok が返った時だけ { ok: true }。それ以外（ログインが切れている・受け口が無い・断られた）は null
     ＝呼ぶ側が合言葉の受け口へ回す。送る本文に合言葉は付けない（ログインが本人の証明） */
  function viaLogin(body) {
    if (!hasLogin() || typeof Promise === 'undefined') return Promise.resolve(null);
    return loadAuth().then(function () { return window.SUAuth.check(); }).then(function (st) {
      if (!st || st.status !== window.SUAuth.STATUS.OK) return null;
      return window.SUAuth.client().functions.invoke(FN_NAME, { body: body }).then(function (r) {
        return (r && !r.error && r.data && r.data.ok === true) ? { ok: true, via: 'login' } : null;
      });
    }).then(null, function () { return null; });
  }
  /* 送れる見込みがあるか（ログインの記録がある・合言葉の受け口が設定されている）。ボタンを出す・自動で送るかの判定 */
  function canSend() { return hasLogin() || !!endpoint(); }
  function send(body) {
    return viaLogin(body).then(function (r) {
      if (r) return r;
      var url = endpoint();
      if (!url) return { ok: false, why: 'ログインの受け口に届かない' };
      return post(url, body);
    });
  }

  // ── 自動報告（su-errors.js の通知を受ける）──
  /* ★容量がいっぱいで localStorage に控えを書けない端末では sessionStorage に控える（2026-10-10・第2版 13）。
     書けないまま送ると、再読み込みのたびに同じ報告を送ってしまう。読む時は両方を合わせて見る。 */
  function autoThrottled(sig) {
    var now = Date.now(), map = null, ss = null;
    try { map = JSON.parse(localStorage.getItem(AUTO_LS) || 'null'); } catch (e) { map = null; }
    if (!map || typeof map !== 'object') map = {};
    try { ss = JSON.parse(sessionStorage.getItem(AUTO_LS) || 'null'); } catch (e) { ss = null; }
    if (ss && typeof ss === 'object') for (var s in ss) if (Object.prototype.hasOwnProperty.call(ss, s) && !(map[s] >= ss[s])) map[s] = ss[s];
    var last = map[sig] || 0;
    if (now - last < AUTO_GAP_MS) return true;
    var keep = {};   // 古い記録は捨てる（増え続けないように）。保存できなくてもメモリの上限で止まる
    for (var k in map) if (Object.prototype.hasOwnProperty.call(map, k) && now - map[k] < AUTO_GAP_MS) keep[k] = map[k];
    keep[sig] = now;
    var json = JSON.stringify(keep);
    try { localStorage.setItem(AUTO_LS, json); }
    catch (e) { try { sessionStorage.setItem(AUTO_LS, json); } catch (e2) { /* どちらも書けなくても送る（1回の表示の上限で止まる） */ } }
    return false;
  }
  function autoSend(kind, brief, where, hint) {
    if (!canSend()) return;                                // ログインも送信先も無い端末では何もしない
    if (autoSent >= AUTO_MAX_PER_LOAD) return;
    var type = String(kind || 'エラー') + '：' + errType(brief);   // 例「スクリプトエラー：TypeError」。文の中身は送らない
    var w = cleanWhere(where);
    var isNote = String(kind) === NOTE_KIND;
    if (isNote && (autoNoteSent >= AUTO_NOTE_MAX || autoNoteWhere[w])) return;
    var sig = FILE + '|' + type + '|' + w;
    if (autoThrottled(sig)) return;
    autoSent++;
    if (isNote) { autoNoteSent++; autoNoteWhere[w] = 1; }
    send(composeAuto(type, w, hint)).then(null, function () { /* 送れなくても画面には何も出さない */ });
  }
  /* 読み込みの行に data-auto="off" がある画面では、自動報告だけを行わない（2026-12-30・自分の勤怠）。共通ログインに乗らず、CSP でつなぐ先が受け口1つだけの画面は
     自動報告が届くことが無く、ログインの控えがある端末でエラーが起きると、共通ログインの部品を読み込み、端末に間引きの控えを書くだけになるため。
     エラーの行を手の報告に添えること・ボタン・報告の枠は今までどおり。印の無い画面の動きは変えない */
  var AUTO_OFF = false;
  try { AUTO_OFF = !!(document.currentScript && document.currentScript.getAttribute('data-auto') === 'off'); } catch (e) { AUTO_OFF = false; }
  try {
    if (window.SUErrors && typeof window.SUErrors.onReport === 'function') {
      window.SUErrors.onReport(function (kind, brief, where, from, hint) {
        if (String(kind) === QUIET_KIND && from === 'note') return;
        try {
          var line = String(kind || 'エラー') + '：' + errType(brief) + (cleanWhere(where) ? ' @' + cleanWhere(where) : '');
          if (String(kind) === NOTE_KIND) pushErr(line, NOTES, 3); else pushErr(line);
        } catch (e) { /* 何もしない */ }
        if (AUTO_OFF) return;
        try { autoSend(kind, brief, where, hint); } catch (e) { /* 何もしない */ }
      });
    }
  } catch (e) { /* su-errors.js が無い画面では自動報告は無い */ }

  // ── UI ──
  // 他の画面の中に枠（iframe）として埋め込まれている時はボタンを出さない（左右比較は外側の画面に1つあれば足りる）。
  var inFrame = false;
  try { inFrame = window.top !== window.self; } catch (e) { inFrame = true; }
  if (inFrame) return;

  /* 見た目は同じサイトの su-report.css から読む（2026-10-27 代表者の決定「共通部品を直す」）。
     以前は <style> を差し込んでいたが、CSP で直書きの style を禁じる画面（メニューの設定）では止まり、
     ボタンがページの途中に素のボタンで出ていた。<link> の外部 CSS は style-src 'self' で効く。中身は差し込んでいた文字列と同じ。
     ボタンは CSS が届いてから置く（届く前に置くと一瞬ページの途中に出る）。届かない・遅い時も CSS_WAIT_MS で置く＝素のボタンでも報告はできる */
  var CSS_HREF = 'su-report.css?v=2027-01-01';
  var CSS_WAIT_MS = 3000;
  var cssReady = false, cssWaiters = [];
  function cssDone() {
    if (cssReady) return;
    cssReady = true;
    var w = cssWaiters; cssWaiters = [];
    for (var i = 0; i < w.length; i++) { try { w[i](); } catch (e) { /* 何もしない */ } }
  }
  function whenCss(fn) { if (cssReady) fn(); else cssWaiters.push(fn); }
  try {
    var css = document.createElement('link');
    css.rel = 'stylesheet';
    css.onload = function () { cssDone(); try { fitInnerSoon(); } catch (e) { /* 何もしない */ } };   // 待ちきれずに置いた後に届いた時も、中の枠の余白を見直す
    css.onerror = cssDone;   // 読めなくてもボタンは出す
    css.href = CSS_HREF;
    document.head.appendChild(css);
  } catch (e) { cssDone(); }
  setTimeout(cssDone, CSS_WAIT_MS);

  var fab = document.createElement('button');
  fab.className = 'sur-fab';
  fab.type = 'button';
  fab.textContent = '不具合を報告';
  fab.setAttribute('aria-haspopup', 'dialog');

  var dlg = document.createElement('dialog');
  dlg.className = 'sur-dlg';
  dlg.setAttribute('aria-label', '不具合の報告');
  var canModal = typeof dlg.showModal === 'function';
  if (!canModal) dlg.className += ' sur-fallback';   // <dialog> が無い古いブラウザでは、普通の枠として出す
  /* su-report.css が読めない時の守り（2026-10-27 反証レビュー）: 置き場所（右下の固定）だけは要素に直接付ける。
     要素への直接の指定（CSSOM）は CSP の style-src 'self' でも効く。値は su-report.css と同じ＝CSS が効いている時の見た目は変わらない。
     付けないと、素のボタンがページの並びに割り込む（body が flex の画面では並びが崩れる）。印刷では隠す（CSS の @media print の代わり） */
  try {
    fab.style.position = 'fixed'; fab.style.right = '14px'; fab.style.bottom = '14px'; fab.style.zIndex = '30';
    dlg.style.position = 'fixed';
    window.addEventListener('beforeprint', function () { fab.style.display = 'none'; dlg.style.display = 'none'; });
    window.addEventListener('afterprint', function () { fab.style.display = ''; dlg.style.display = ''; });
  } catch (e) { /* 付けられなくても CSS の指定で出る */ }
  dlg.innerHTML =
    '<div class="sur-in">' +
    '<h2>不具合を報告する</h2>' +
    '<p>何が起きたかを書いてください。端末やエラーの情報は自動で付きます。</p>' +
    '<p class="sur-warn">この報告は、直す担当が見る場所に載ります。入居者・職員の氏名、居室番号、病名は書かないでください。</p>' +
    '<label for="sur-sym">何が起きましたか</label>' +
    '<textarea id="sur-sym" placeholder="例：印刷すると右端が切れる／保存を押しても戻ってしまう"></textarea>' +
    '<div class="sur-ann" id="sur-ann" hidden>' +
    '<button class="sur-btn" id="sur-pick" type="button">画面の場所を指して報告</button>' +
    '<div id="sur-ann-box" hidden>' +
    '<label>画面の指摘</label><ol id="sur-ann-list"></ol>' +
    '<canvas id="sur-ann-cv" role="img" aria-label="一緒に送る配置図（文字は塗りつぶし）"></canvas>' +
    '<div class="sur-note">この絵（配置図）も一緒に送ります。部品の四角と、文字がある所の帯だけです。文字・入力の値・写真は入っていません。</div>' +
    '<div class="sur-row"><button class="sur-btn" id="sur-repick" type="button">指し直す</button>' +
    '<button class="sur-btn" id="sur-unpick" type="button">指摘を消す</button></div>' +
    '</div></div>' +
    '<label>送る内容（これがそのまま渡ります）</label>' +
    '<div class="sur-pre" id="sur-prev"></div>' +
    '<div class="sur-row">' +
    '<button class="sur-btn pri" id="sur-copy" type="button">この内容をコピー</button>' +
    '<button class="sur-btn" id="sur-send" type="button" hidden>そのまま送信</button>' +
    '<button class="sur-btn" id="sur-close" type="button">とじる</button>' +
    '</div><div class="sur-ok" id="sur-msg" hidden></div>' +
    '<div class="sur-note" id="sur-note" hidden>この端末はログインしているか送信先が設定されているため、画面でエラーが起きた時は、エラーの種類・ファイル名・行番号・端末の種類だけが自動で送られます（エラーの文の中身、氏名、記録、合言葉は送りません。ログインしている時は、送った人のアカウントが記録に残ります）。</div>' +
    '</div>';

  function openDlg() { if (canModal) dlg.showModal(); else dlg.classList.add('sur-open'); }
  function closeDlg() { if (canModal) dlg.close(); else dlg.classList.remove('sur-open'); }
  function refresh() {
    dlg.querySelector('#sur-prev').textContent = compose(dlg.querySelector('#sur-sym').value.trim());
  }
  var navBack = null;   // 右上の丸の窓から開いた時、閉じた後に焦点を丸へ戻す物（su-appnav.js から受け取る）
  function openReport(back) {
    navBack = typeof back === 'function' ? back : null;
    refresh();
    dlg.querySelector('#sur-msg').hidden = true;
    var has = canSend();
    dlg.querySelector('#sur-send').hidden = !has;
    dlg.querySelector('#sur-note').hidden = !has;
    openDlg();
    dlg.querySelector('#sur-sym').focus();
    isAdmin().then(function (ok) { if (ok) dlg.querySelector('#sur-ann').hidden = false; }, function () { /* 出さない */ });
  }
  function endReport() { var b = navBack; navBack = null; closeDlg(); if (b) { try { b(); } catch (e) { /* 戻せなくても閉じる */ } } }
  fab.addEventListener('click', function () { openReport(null); });
  function renderAnnot() {
    var box = dlg.querySelector('#sur-ann-box'), list = dlg.querySelector('#sur-ann-list');
    var has = !!(annot && annot.marks.length);
    box.hidden = !has;
    dlg.querySelector('#sur-pick').hidden = has;
    list.innerHTML = '';
    if (!has) return;
    annot.marks.forEach(function (m) {
      var li = document.createElement('li');
      li.textContent = m.note;
      list.appendChild(li);
    });
    var cv = dlg.querySelector('#sur-ann-cv');
    var drawn = false;
    try { drawn = !!(annot.layout && window.SUAnnot && window.SUAnnot.draw(cv, annot.layout, 1)); } catch (e) { drawn = false; }
    cv.hidden = !drawn;
  }
  function startPick() {
    var msg = dlg.querySelector('#sur-msg');
    closeDlg();
    fab.classList.add('sur-hide');
    function back() { fab.classList.remove('sur-hide'); renderAnnot(); refresh(); msg.hidden = true; openDlg(); }
    loadScript(ANNOT_SRC).then(function () {
      var ok = window.SUAnnot.start({
        marks: annot ? annot.marks : null,
        onDone: function (res) { annot = res && res.marks && res.marks.length ? res : null; back(); },
        onCancel: back,
        /* 見た目（su-report.css）を効かせられず、指摘を始めなかった時（裏の画面に押下を通さないため） */
        onUnavailable: function () {
          back();
          msg.hidden = false;
          msg.textContent = '画面の指摘は今は使えません（画面の部品を読み込めませんでした）。電波を確かめてから、もう一度押してください。';
        }
      });
      if (!ok) back();
    }).catch(function () {
      back();
      msg.hidden = false;
      msg.textContent = '画面の指摘の部品を読み込めませんでした。電波を確かめてから、もう一度押してください。';
    });
  }

  /* ボタンの置き場所を自分で測る（画面ごとの CSS に手を入れない）。
     ・下端に接する幅広の固定要素（下のナビバー等）があれば、その上へ上げる
     ・右下の候補の場所に、別の固定要素（週間計画の「＋」等）が重なるなら左下へ寄る。左下も重なるなら、重なる要素の上へ
     ・自分・報告ダイアログ・接続先の案内の帯（#su-cfg-hint）・エラーの帯（[data-su-err]）は見ない
       （帯の方がこのボタンを避けて上に乗る＝su-cfg-hint.js の liftAboveReportButton）
     ・見るのは body の子と孫、それに名前に fab / bnav / float を含む要素（画面全体を毎回なめない） */
  function fixedRects() {
    var out = [], seen = [], els = [], i, j;
    try {
      var kids = document.body.children;
      for (i = 0; i < kids.length; i++) {
        els.push(kids[i]);
        var g = kids[i].children;
        for (j = 0; j < g.length && j < 40; j++) els.push(g[j]);
      }
      var named = document.querySelectorAll('[class*="fab"],[class*="bnav"],[class*="float"],nav,footer');
      for (i = 0; i < named.length && i < 60; i++) els.push(named[i]);
    } catch (e) { return out; }
    var H = window.innerHeight;
    for (i = 0; i < els.length; i++) {
      var el = els[i];
      if (!el || seen.indexOf(el) !== -1) continue;
      seen.push(el);
      if (el === fab || el === dlg || el.id === 'su-cfg-hint' || el.hasAttribute('data-su-err')) continue;
      var cs = window.getComputedStyle(el);
      if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      var r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.height > 200) continue;       // 画面全体に広がる枠（盤面・暗幕・パネル）は見ない
      if (r.bottom < H - 120) continue;                                   // 下の方に無いものは関係ない
      out.push(r);
    }
    return out;
  }
  function overlaps(a, b, gap) {
    return !(a.right + gap <= b.left || b.right + gap <= a.left || a.bottom + gap <= b.top || b.bottom + gap <= a.top);
  }
  /* どの幅でも、浮いたボタンの代わりに、右上の丸の窓の一番下の行から報告する（代表者の決定 2026-12-28 案C はスマホの幅だけ・
     2027-01-01 の本人指示で PC を含む全部の幅へ）。一覧の行やボタンを隠さないため。報告の道が無くなる画面を作らない:
     ・行へ移すのは、su-appnav.js の SUAppNav.report が「行へ行ける」（'on'）と答えた時だけ。丸の無い画面（メニュー・自分の勤怠）・
       部品が読めない時・古い su-appnav.js の時は、今までどおりボタンを浮かべる
     ・丸が一時的に隠れている時（'hide'）は、ボタンの場所も窓や覆いの下なら移したまま。上に何も無ければボタンを浮かべる
     ・隠すのは visibility だけ（大きさと場所は残す）。接続先の案内の帯（su-cfg-hint）がこのボタンの上へ出る測り方を変えないため。
       要素に直接付けるので、古い su-report.css が残っていても両方は出ない
     ・丸が隠れてから戻るまで（窓を閉じた直後など）は NAV_HOLD_MS だけ移したまま待つ。戻らなければボタンを浮かべる
     ・body の印 sur-in-nav は、ボタンのために取っていた空きを画面ごとに詰めるため（su-report.css の説明） */
  var NAV_WAIT_MS = 1000, NAV_HOLD_MS = 600, inNav = false, navWait = 0, navHold = 0;
  function navNow() { return window.performance.now(); }   // 端末の時計を直しても、待ちが終わらない・飛ぶ事が無い時計
  function navSet(on) {
    if (inNav !== on) {
      inNav = on;
      fab.style.visibility = on ? 'hidden' : '';
      if (!on) gapSet(0);
      fitPad(); fitInnerSoon();
    }
    if (document.body.classList.contains('sur-in-nav') !== on) document.body.classList.toggle('sur-in-nav', on);
  }
  /* ボタンの場所の一番上が、窓（モーダル）や、ボタンより上に重なる固定の覆いか */
  function fabCovered() {
    var r = fab.getBoundingClientRect(), e = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    for (; e && e.nodeType === 1; e = e.parentElement) {
      if (e.tagName === 'DIALOG') return true;
      var cs = window.getComputedStyle(e);
      if (cs.position === 'fixed' && (parseInt(cs.zIndex, 10) || 0) > 30) return true;
    }
    return !!document.querySelector('dialog[open]:modal');
  }
  function navLook() {
    var N = window.SUAppNav, can = !!N && typeof N.report === 'function';
    try {
      if (!can) return navSet(false);
      /* 画面の止めの覆い（su-app-gate など）が本文の部品を全部消している間は、決めない（丸もボタンも出ない・今までと同じ） */
      if (window.getComputedStyle(fab).display === 'none') {
        if (navWait === 0) navSet(true);   // まだ一度も決めていない: 覆いが外れた瞬間にボタンが見えないよう隠しておく（外れてから下で決め、丸が無ければ出す）
        return;
      }
      var st = N.report(openReport), covered = false;
      if (st === 'hide') { try { covered = fabCovered(); } catch (e) { covered = false; } }
      if (st === 'on' || (st === 'hide' && covered)) { navWait = -1; navHold = 0; return navSet(true); }
      /* 窓を閉じた直後は、丸が戻る（su-appnav.js の見直し・0.2秒ほど）より先にここへ来る。ボタンが一瞬だけ出て消えないよう、
         移したまま少しだけ待つ。待っても丸が戻らなければボタンを出す */
      if (st === 'hide' && inNav && navWait === -1) {
        if (!navHold) { navHold = navNow(); setTimeout(place, NAV_HOLD_MS + 20); }
        if (navNow() - navHold < NAV_HOLD_MS) return;
      }
      /* 丸は見た目（su-appnav.css）が届いてから出る。読み込みの途中にボタンが一瞬だけ出て消えないよう、初めの1秒だけ待つ */
      if (navWait === 0) { navWait = navNow(); setTimeout(place, NAV_WAIT_MS + 20); }
      if (navWait > 0 && navNow() - navWait < NAV_WAIT_MS) return navSet(true);
      navWait = -1;
      N.report(null);
      navSet(false);
    } catch (e) {
      try { if (can) N.report(null); } catch (e2) { /* 行を外せなくても、ボタンは出す */ }
      navSet(false);
    }
  }
  /* 行へ移した画面では、ボタンのための空き（72px）を付けない。ただし字を大きくした端末では下の固定の帯が高くなり、画面が自分で
     取っている空きでは足りずに、最後の行が帯の下に入る（字200% で実測）。最後まで送っても帯に隠れる分だけ、本文の下を空ける
     （body の印 sur-nav-gap と --sur-gap・su-report.css・印刷では効かない）。隠れる物が無ければ 0＝ふつうの字の画面は変わらない */
  var GAP_CLS = 'sur-nav-gap', GAP_AIR = 12, gapPx = 0, gapAdded = 0, gapUseless = false;
  function gapSet(px) {
    if (px === gapPx) return;
    var b = document.body;
    gapPx = px;
    if (px) { b.style.setProperty('--sur-gap', px + 'px'); b.classList.add(GAP_CLS); }
    else { b.classList.remove(GAP_CLS); b.style.removeProperty('--sur-gap'); gapAdded = 0; }
  }
  /* 本文の字・入力の部品の一番下（文書の上から測る）。floor より下にある物だけを見る（無ければ floor）。lim＝切り取る枠の下端 */
  function lastInk(el, floor, lim) {
    for (var n = el.lastChild; n; n = n.previousSibling) {
      var r, y = window.scrollY;
      if (n.nodeType === 3) {
        if (!/\S/.test(n.data)) continue;
        var g = document.createRange(); g.selectNodeContents(n); r = g.getBoundingClientRect();
        if (r.width > 1 && r.height > 1) floor = Math.max(floor, Math.min(lim, r.bottom + y));
        continue;
      }
      if (n.nodeType !== 1 || n === fab || n === dlg) continue;
      r = n.getBoundingClientRect();
      if (r.width && r.bottom + y <= floor) continue;
      var cs = window.getComputedStyle(n);
      if (cs.display === 'none' || cs.position === 'fixed' || cs.opacity === '0' || (r.width && r.height <= 1)) continue;
      if (/^(BUTTON|INPUT|SELECT|TEXTAREA|IMG|CANVAS|IFRAME|svg)$/.test(n.tagName)) {
        if (cs.visibility !== 'hidden' && r.width > 1) floor = Math.max(floor, Math.min(lim, r.bottom + y));
        continue;
      }
      if (cs.visibility === 'hidden') continue;
      floor = lastInk(n, floor, cs.overflowY === 'visible' || cs.display === 'contents' ? lim : Math.min(lim, r.bottom + y));
    }
    return floor;
  }
  function fitGap() {
    var de = document.documentElement, b = document.body, H = window.innerHeight, W = window.innerWidth, top = H, i;
    if (!inNav || gapUseless || b.classList.contains('su-printing') || b.classList.contains('printing')) return;
    /* 下の帯。字が大きいと 200px を超えるので、fixedRects（低い部品だけ）とは別に、画面の半分の高さまで見る */
    var bars = document.querySelectorAll('nav,footer,[class*="bnav"],body > *');
    for (i = 0; i < bars.length; i++) {
      var r = bars[i].getBoundingClientRect();
      if (r.width < W * 0.6 || r.height < 1 || r.height > H * 0.5 || r.bottom < H - 2 || r.top >= top) continue;
      var cs = window.getComputedStyle(bars[i]);
      if (cs.position === 'fixed' && cs.visibility !== 'hidden' && cs.opacity !== '0' && bars[i].tagName !== 'DIALOG' && bars[i].id !== 'su-cfg-hint' && !bars[i].hasAttribute('data-su-err')) top = r.top;
    }
    var full = de.scrollHeight - gapAdded;                                 // この空きを除いた文書の高さ
    if (top >= H || full <= H + 1) return gapSet(0);                       // 帯が無い・画面に収まる
    var floor = full - (H - top), need = Math.ceil(lastInk(b, floor, full) - floor);
    if (need <= 1) return gapSet(0);
    var had = gapPx ? gapPx - gapAdded : (parseFloat(window.getComputedStyle(b).marginBottom) || 0);   // もともとの本文の外の余白（置き換わるので足す）
    if (need + GAP_AIR + had === gapPx) return;
    gapSet(need + GAP_AIR + had);
    gapAdded = de.scrollHeight - full;
    if (gapAdded <= 0) { gapSet(0); gapUseless = true; }                   // 高さの決まった画面では効かない＝大きさが変わるまで付けない
  }
  function place() {
    try {
      if (!fab.isConnected || document.hidden) return;
      navLook();
      fitGap();
      var H = window.innerHeight, W = window.innerWidth;
      var rects = fixedRects(), lift = 0, i;
      for (i = 0; i < rects.length; i++) {
        if (rects[i].width >= W * 0.6 && rects[i].bottom >= H - 2) lift = Math.max(lift, Math.round(H - rects[i].top));   // 下端のバー
      }
      var fw = fab.offsetWidth || 120, fh = fab.offsetHeight || 44;
      var bottom = 14 + lift;
      var right = { left: W - 14 - fw, right: W - 14, top: H - bottom - fh, bottom: H - bottom };
      var left = { left: 14, right: 14 + fw, top: right.top, bottom: right.bottom };
      function busy(box) {
        for (var k = 0; k < rects.length; k++) {
          var r = rects[k];
          if (r.width >= W * 0.6) continue;             // バーは lift で避けた
          if (overlaps(box, r, 8)) return r;
        }
        return null;
      }
      var side = 'right', hit = busy(right);
      if (hit) { side = 'left'; var hit2 = busy(left); if (hit2) { side = 'right'; bottom = Math.round(H - Math.min(hit.top, hit2.top)) + 8; } }
      fab.style.bottom = bottom + 'px';
      if (side === 'left') { fab.style.right = 'auto'; fab.style.left = '14px'; }
      else { fab.style.left = 'auto'; fab.style.right = '14px'; }
    } catch (e) { /* 測れなくても右下に出す */ }
    fitInnerSoon();   // 中の枠の余白は間引いて別に見直す（place の中では書かない）
  }

  /* ボタンを置いた画面のうち、ページ全体が縦に送られる画面だけ、本文の下にボタンぶんの余白を取る印を付ける
     （su-report.css の body.sur-has-fab・印刷では効かない）。最後の行のボタンが右下のこのボタンの下に入って押せなくなるのを防ぐ（2026-11-23）。
     ・中身が画面に収まる画面（打刻の画面など）に付けると、余白のぶんだけ要らない縦の送りが出るので付けない（2026-11-23 反証レビュー）
     ・判定は「印で足した分を引いた中身の高さ」が画面の高さを超えるか。足した分は付けた直後に実測する（余白が隣の余白と重なって
       72px より少なく増える画面もあるため）。足した分を引くので、付けた・外したで判定が往復しない
     ・データの読み込みで後から高さが変わるので、body の大きさの変化（ResizeObserver）と resize で見直す（間引く）
     ・測れない・例外の時は今の状態のまま（例外は外に出さない）。付けられなくてもボタンは出す */
  var PAD_CLS = 'sur-has-fab', padAdded = 0, padUseless = false, padTimer = 0;
  function fitPad() {
    try {
      var b = document.body, de = document.documentElement;
      if (!b || !fab.isConnected) return;
      if (inNav) {   // ボタンを浮かべていない＝下の空きは要らない
        if (b.classList.contains(PAD_CLS)) b.classList.remove(PAD_CLS);
        padAdded = 0; padUseless = false;
        return;
      }
      var ih = window.innerHeight;
      if (!b.classList.contains(PAD_CLS)) {
        var sh0 = de.scrollHeight;
        if (padUseless || sh0 <= ih + 1) return;                          // 中身が画面に収まる＝付けない
        b.classList.add(PAD_CLS);
        padAdded = de.scrollHeight - sh0;                                 // 印で実際に増えた高さ（同じ処理の中で測る＝描かれる前）
        /* 高さの決まった画面（html,body{height:100%} など）では余白が効かず送れる所も増えない。付けたままにすると
           判定が往復するので、すぐ外して、画面の大きさが変わるまで付けない */
        if (padAdded <= 0) { b.classList.remove(PAD_CLS); padAdded = 0; padUseless = true; }
      } else if (de.scrollHeight - padAdded <= ih + 1) {                 // 印で足した分を引くと収まる＝外す
        b.classList.remove(PAD_CLS); padAdded = 0;
      }
    } catch (e) { /* 測れなくても今の状態のまま */ }
  }
  function fitPadSoon() {
    if (padTimer) return;
    padTimer = setTimeout(function () { padTimer = 0; fitPad(); }, 150);
  }

  /* ページ全体は送られず、中の枠が縦に送られる画面（html,body{height:100%} の週間計画・ワークスケジュール・俯瞰・デイ利用表・
     家族構成図など）では body の余白が効かない。そこで、このボタンの真下にある「縦に送られる枠」に印 sur-pad-in を付け、
     枠の下の内側の余白をボタンの高さ＋余白（72px）＋ iPhone の下の安全領域ぶんまで広げる（su-report.css・印刷では効かない）。
     最後まで送った時に、枠の最後の行・ボタンがこのボタンの下に入らない（2026-11-23）。
     ・探すのはボタンの真下（左端・中央・右端の3点）の要素から上へたどった枠だけ（画面全体はなめない）。左右比較の枠（iframe・同じサイト）は
       中の画面へ入って探し、ボタンと同じ高さの段に並ぶ枠（左の画面）にも同じ量を足す（左右の送りの幅をそろえる）
     ・付けるのは、印で足した分を引いても中身が枠より高い（＝もともと送られる）枠だけ。中身が収まる枠（打刻の画面など）に要らない送りを出さない
     ・枠がもともと取っている下の余白は CSS の変数 --sur-pb に写し、広げるのは足りない時だけ（max）。付けた直後に送れる高さが増えたかを測り、
       増えない枠（中身が絶対配置など）はすぐ外して、画面の大きさが変わるまで付けない
     ・ページ全体が送られる画面（body の印の方）・ボタンが隠れている・モーダルの下にある時は何もしない（今の状態のまま）
     ・変わる時だけ書く（付け外しは class と style を見張る MutationObserver を起こすので、変化が無ければ一切書かない＝往復しない）
     ・例外は外に出さない */
  var IN_CLS = 'sur-pad-in', inMarks = [], inUseless = [], inTimer = 0;
  var CSS_ABS = '';
  try { CSS_ABS = new URL(CSS_HREF, document.baseURI).href; } catch (e) { /* iframe の中へは CSS を入れられない＝印も付けない */ }
  function inFindMark(el) {
    for (var i = 0; i < inMarks.length; i++) if (inMarks[i].el === el) return i;
    return -1;
  }
  function inUnmark(i) {
    var m = inMarks[i];
    try { m.el.classList.remove(IN_CLS); m.el.style.removeProperty('--sur-pb'); } catch (e) { /* 何もしない */ }
    inMarks.splice(i, 1);
  }
  /* 枠の中の画面（iframe）に su-report.css が届いているか。無ければ入れて、届いたら見直す */
  function inCssReady(doc) {
    /* 待ちきれず（3秒）に cssReady になっていても、実際に読めていなければ（link.sheet が無い）まだ判定しない。
       読めていないまま「効かない枠」と覚えると、画面の大きさが変わるまで戻らないため（2026-11-24 反証レビュー） */
    if (doc === document) { try { return cssReady && !!(css && css.sheet); } catch (e) { return false; } }
    if (!CSS_ABS || !doc.head) return false;
    var l = doc.querySelector('link[data-sur-css]');
    if (!l) {
      l = doc.createElement('link');
      l.rel = 'stylesheet';
      l.setAttribute('data-sur-css', '');
      l.onload = function () { l.setAttribute('data-sur-css', 'ok'); fitInnerSoon(); };
      l.onerror = function () { l.setAttribute('data-sur-css', 'ng'); };
      l.href = CSS_ABS;
      doc.head.appendChild(l);
      return false;
    }
    return l.getAttribute('data-sur-css') === 'ok';
  }
  /* (x, y) の真下の要素から上へたどり、縦に送られる枠を out に足す。
     見るのはこのボタンより下に重なっている要素だけ（ボタンより上のモーダル・暗幕は見ない）。浮いている部品（下のバー・モーダル＝
     position:fixed で重ねの順が 40 以上）の中の枠は付けない。画面いっぱいの固定の入れ物（週間計画の .cal-wrap・重ねの順なし）は対象 */
  function inCollect(doc, x, y, out) {
    var win = doc.defaultView, st = doc.elementsFromPoint(x, y), el = null, i = 0;
    if (doc === document) { i = st.indexOf(fab) + 1; if (i <= 0) return null; }
    for (; i < st.length; i++) {
      if (win.getComputedStyle(st[i]).position === 'fixed') continue;
      el = st[i]; break;
    }
    if (!el || el.closest('dialog,[role="dialog"],[aria-modal="true"]')) return el;
    var found = [];
    for (var a = el; a && a !== doc.body && a !== doc.documentElement; a = a.parentElement) {
      var cs = win.getComputedStyle(a);
      if (cs.position === 'fixed' && (parseInt(cs.zIndex, 10) || 0) >= 40) return el;   // モーダル・下のバー（重ねの順 40 以上）の中＝付けない
      if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && out.indexOf(a) === -1) found.push(a);
    }
    for (i = 0; i < found.length; i++) out.push(found[i]);
    return el;
  }
  function inTargets(fr) {
    var out = [], cy = (fr.top + fr.bottom) / 2, xs = [fr.left + 4, (fr.left + fr.right) / 2, fr.right - 4], frames = [], i;
    for (i = 0; i < xs.length; i++) {
      var st = document.elementsFromPoint(xs[i], cy);
      if (st[0] !== fab) return null;                                     // ボタンが一番上に無い（モーダル・暗幕の下など）＝見直さない
      var el = inCollect(document, xs[i], cy, out);
      if (el && el.tagName === 'IFRAME' && frames.indexOf(el) === -1) frames.push(el);
    }
    /* ボタンの下の枠の画面と同じ高さの段に並ぶ枠の画面（左右比較の左）も、同じ量をそろえて足す */
    if (frames.length) {
      var all = document.querySelectorAll('iframe');
      for (i = 0; i < all.length; i++) {
        var r = all[i].getBoundingClientRect();
        if (frames.indexOf(all[i]) === -1 && r.width > 0 && r.top < fr.top && r.bottom > fr.top) frames.push(all[i]);
      }
    }
    for (i = 0; i < frames.length; i++) {
      try {
        var f = frames[i], fd = f.contentDocument, fr2 = f.getBoundingClientRect();
        if (!fd || !fd.body || !inCssReady(fd)) continue;
        var lx = Math.min(fr.left + (fr.right - fr.left) / 2, fr2.right - 30) - fr2.left - f.clientLeft, ly = cy - fr2.top - f.clientTop;
        inCollect(fd, lx, ly, out);
      } catch (e) { /* 別のサイトの枠は見ない */ }
    }
    return out;
  }
  function fitInner(reset) {
    try {
      if (!fab.isConnected || !inCssReady(document)) return;
      if (document.body.classList.contains('su-printing') || document.body.classList.contains('printing')) return;   // 紙を組んでいる間は触らない（余白は CSS で止めてある）
      /* body の印の見直しが待っていれば先に済ませる（「ページ全体が送られるか」の覚え padUseless を最新にしてから読む。
         古い覚えのまま読むと、高さの決まった画面で印を一度外して次の回に付け直していた＝家族構成図で resize の時に1回往復した） */
      if (padTimer) { clearTimeout(padTimer); padTimer = 0; fitPad(); }
      if (inNav) { for (var q = inMarks.length - 1; q >= 0; q--) inUnmark(q); return; }   // 中の枠の空きも要らない
      var i, b = document.body, de = document.documentElement;
      for (i = inMarks.length - 1; i >= 0; i--) if (!inMarks[i].el.isConnected) inMarks.splice(i, 1);
      /* 画面の大きさが変わった時: 付けている枠の元の余白を読み直す。外す→読む→付け直すを同じ処理の中で行い（描かれない）、
         外した間に送りの位置が切り詰められても元の位置へ戻す（最後まで送った状態の最後の行を、またボタンの下に入れない） */
      if (reset) {
        inUseless = [];
        for (i = inMarks.length - 1; i >= 0; i--) {
          var m = inMarks[i], e = m.el, top = e.scrollTop, ed = e.ownerDocument.documentElement;
          e.classList.remove(IN_CLS);
          var sh1 = e.scrollHeight, oh1 = e.offsetHeight, dsh1 = de.scrollHeight, wdsh1 = ed.scrollHeight;
          e.style.setProperty('--sur-pb', e.ownerDocument.defaultView.getComputedStyle(e).paddingBottom || '0px');
          e.classList.add(IN_CLS);
          m.added = e.scrollHeight - sh1;
          if (e.scrollTop !== top) e.scrollTop = top;
          /* 新しい大きさでは効かない・枠そのものが伸びる・文書の高さが変わる＝外して、次に大きさが変わるまで付けない（初めて付ける時と同じ守り） */
          if (m.added <= 0 || e.offsetHeight !== oh1 || de.scrollHeight !== dsh1 || ed.scrollHeight !== wdsh1) { inUnmark(i); inUseless.push(e); }
        }
      }
      /* ページ全体が送られる画面は body の余白（fitPad）の受け持ち。中の枠には付けない */
      var docScrolls = b.classList.contains(PAD_CLS) || (!padUseless && de.scrollHeight > window.innerHeight + 1);
      var want = [];
      if (!docScrolls) {
        var cs = window.getComputedStyle(fab);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;   // ボタンが見えていない＝今の状態のまま
        var fr = fab.getBoundingClientRect();
        if (!fr.width || !fr.height) return;
        var t = inTargets(fr);
        if (!t) return;
        for (i = 0; i < t.length; i++) {
          var el = t[i], k = inFindMark(el), added = k === -1 ? 0 : inMarks[k].added;
          if (inUseless.indexOf(el) !== -1 || el.clientHeight < 24) continue;
          /* 入力の部品（高さを指定した textarea など）は枠ではない。中に余白を入れない（2026-11-24 反証レビュー） */
          if (/^(TEXTAREA|SELECT|INPUT)$/.test(el.tagName) || el.isContentEditable) continue;
          if (el.scrollHeight - added > el.clientHeight + 1) want.push(el);   // 印で足した分を引いても送られる
        }
      }
      for (i = inMarks.length - 1; i >= 0; i--) if (want.indexOf(inMarks[i].el) === -1) inUnmark(i);
      for (i = 0; i < want.length; i++) {
        var w = want[i];
        if (inFindMark(w) !== -1) continue;
        if (!inCssReady(w.ownerDocument)) continue;
        var pb = w.ownerDocument.defaultView.getComputedStyle(w).paddingBottom || '0px';
        var sh0 = w.scrollHeight, oh0 = w.offsetHeight, dsh0 = de.scrollHeight, wdsh0 = w.ownerDocument.documentElement.scrollHeight;
        w.style.setProperty('--sur-pb', pb);
        w.classList.add(IN_CLS);
        var add = w.scrollHeight - sh0;                                     // 同じ処理の中で測る＝描かれる前
        /* 効かない枠（もともと余白が足りている・中身が絶対配置）と、余白で枠そのものが伸びる枠（高さが中身で決まる枠）は付けない。
           枠が伸びると画面全体に要らない送りが出る（家族構成図の iPhone の右の欄で 35px 出た・2026-11-23 実測） */
        if (add <= 0 || w.offsetHeight !== oh0 || de.scrollHeight !== dsh0 || w.ownerDocument.documentElement.scrollHeight !== wdsh0) {
          w.classList.remove(IN_CLS); w.style.removeProperty('--sur-pb'); inUseless.push(w);
        } else inMarks.push({ el: w, added: add });
      }
    } catch (e) { /* 測れなくても今の状態のまま */ }
  }
  var inReset = false;
  function fitInnerSoon(reset) {
    if (reset) inReset = true;                                            // 画面の大きさが変わった＝元の余白を読み直す
    if (inTimer) return;
    inTimer = setTimeout(function () { var r = inReset; inTimer = 0; inReset = false; fitInner(r); }, 150);
  }

  document.addEventListener('DOMContentLoaded', function () {
    try {
      /* 画面の大きさ・body の大きさが変わったら「余白が効かない」の覚えも見直す（印の付け外しでは body の大きさは変わらない＝往復しない） */
      var again = function () { padUseless = false; gapUseless = false; fitPadSoon(); };
      window.addEventListener('resize', again);
      window.addEventListener('resize', function () { fitInnerSoon(true); });
      if (typeof ResizeObserver === 'function') new ResizeObserver(again).observe(document.body);
    } catch (e) { /* 見直せなくても置いた時の判定のまま */ }
    setTimeout(fitPad, 1000);
    setTimeout(fitPad, 3000);
    whenCss(function () {   // 見た目（su-report.css）が届いてから置く
      document.body.appendChild(fab);
      document.body.appendChild(dlg);
      place();   // 先に、浮かべるか右上の丸の窓へ移すかを決める
      fitPad();
      fitInnerSoon();
    });
    setTimeout(place, 1000);
    setTimeout(place, 3000);
    window.addEventListener('resize', place);
    setInterval(place, 2000);   // 後から現れるバー・ボタン（入居者を開いた時など）にも追従する。隠れたタブでは何もしない
    /* 画面が変わった直後（利用者を選んで「＋」が出た時など）にもすぐ置き直す。2秒待つ間に重なったままにしない */
    try {
      var pend = 0;
      new MutationObserver(function () {
        if (pend) return;
        pend = setTimeout(function () { pend = 0; place(); }, 120);
      }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'data-hide'] });   // data-hide＝右上の丸が隠れた・戻った
    } catch (e) { /* 監視できなければ 2秒ごとの置き直しだけ */ }
    /* 報告の枠の中のキー操作（Esc など）を、裏の画面に伝えない（裏のモーダルまで閉じて入力が消えないように） */
    dlg.addEventListener('keydown', function (e) { e.stopPropagation(); });
    dlg.addEventListener('cancel', function (e) { e.preventDefault(); endReport(); });
    dlg.querySelector('#sur-sym').addEventListener('input', refresh);
    dlg.querySelector('#sur-close').addEventListener('click', endReport);
    dlg.querySelector('#sur-pick').addEventListener('click', startPick);
    dlg.querySelector('#sur-repick').addEventListener('click', startPick);
    dlg.querySelector('#sur-unpick').addEventListener('click', function () { annot = null; renderAnnot(); refresh(); });
    dlg.querySelector('#sur-copy').addEventListener('click', function () {
      var txt = compose(dlg.querySelector('#sur-sym').value.trim());
      var msg = dlg.querySelector('#sur-msg');
      function done(ok) {
        msg.hidden = false;
        msg.textContent = ok ? 'コピーしました。LINEなどに貼って送ってください。' + (annot && annot.marks.length ? '（配置図の絵はコピーに入りません）' : '')
          : 'コピーできませんでした。上の枠の文字を選んでコピーしてください。';
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () { done(true); }, function () { done(false); });
      } else { done(false); }
    });
    dlg.querySelector('#sur-send').addEventListener('click', function () {
      var msg = dlg.querySelector('#sur-msg');
      if (!canSend()) {
        msg.hidden = false;
        msg.textContent = '送信先が正しく設定されていません。コピーして送ってください。';
        return;
      }
      var btn = dlg.querySelector('#sur-send');
      btn.disabled = true;
      send(payload(dlg.querySelector('#sur-sym').value.trim())).then(function (r) {
        msg.hidden = false;
        if (r.ok && annot) { annot = null; renderAnnot(); refresh(); }   // 送った指摘は消す（次の報告で同じものをもう一度送らない）
        msg.textContent = r.ok ? '送信しました。ありがとうございます。'
          : '受け付けられませんでした（ログインが切れている・合言葉の違いなど）。コピーして送ってください。';
      }).catch(function () {
        msg.hidden = false;
        msg.textContent = '送信できませんでした。コピーして送ってください。';
      }).then(function () { btn.disabled = false; });
    });
  });
})();
