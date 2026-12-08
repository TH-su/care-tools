/*
 * help-find-calc.js — 使い方の頁（help.html）の「困っていることから探す」の純関数（2026-12-06 本人指示）
 * ════════════════════════════════════════════════════════════════
 * ★探す相手は help.html の各節の「よくある困りごと」（dt と dd）そのもの。困りごとの文を二重に持たない。
 *   ここに持つのは、言葉のまとまり（TOPICS: 印・見出し・言い換え）だけ。「保存できない」と打っても、画面の文は「保存されていません」
 *   「保存できたか確認できませんでした」なので、まとまりの言い換え（保存・保存され・保存でき など）で当てる。
 * ★回数は「中身なし」で数える。当たった時は、まとまりの印（英小文字の決まった値。どれにも入らない言葉で当たった時は word）だけ、
 *   見つからなかった時は印 '-' と回数だけ。打った文字そのものは控えにも送る行にも入れない（入力欄には氏名が打たれうるため）。
 *   控え（su_help_q）は {"日|hit|印": 回数, "日|miss|-": 回数} だけ（日は日本時間の YYYY-MM-DD・150組まで）。
 * ★各画面の断りの文から飛ぶ時は help.html?t=<印>&from=<画面> で開く（印は TOPICS にある値だけ・画面は英小文字と - だけ。それ以外は何もしない）。
 * ★見つからなかった言葉は、決まった語の一覧（help-vocab.js・公開している画面のボタン・見出しなどの語だけ）の語を含む時だけ、
 *   その語の印（v- と語から決まる7字までの英数字・vocabId）を別の控え su_help_w に {"日|印": 回数} で足す（2026-12-08 本人の決定 1）。
 *   一覧に無い言葉は今までどおり印 '-' の回数だけ。打った文字・一覧に無い語は控えにも送る行にも入らない。
 * ★節の言い換え（help-alias.js・毎週の定期タスク check/routine/weekly-help-alias.md が足す）: 打った言葉が言い換えの語を含む時は、
 *   その節の困りごとを全部当てる。言い換えだけで当たった時の数える印は alias。
 * 画面の動き・保存・通信には触れない。試験は check/unit/help_find_test.js・check/unit/help_alias_test.js。
 */
(function (root) {
  'use strict';

  /* 言葉のまとまり（仮置き 2026-12-06）。id は英小文字（共通 DB 統合 0166 の印の形 ^[a-z][a-z0-9-]{0,23}$）。
     words は正規化した後の形（ひらがな・カタカナ・英字は小文字）で書く。短すぎて何にでも当たる語（ない・できない など）は入れない */
  var TOPICS = [
    { id: 'save', label: '保存できない', words: ['保存', '書き込め', '上書き', '保存されて', '保存でき', '確認できませんでした', '変更を保存'] },
    { id: 'print', label: '印刷が崩れる', words: ['印刷', '刷れ', '刷る', '紙', 'はみ出', '崩れ', '1枚', 'ページ', 'a3', 'a4', '用紙', 'pdf'] },
    { id: 'login', label: 'ログインできない', words: ['ログイン', '2段階', '6桁', '認証', 'パスワード', 'サインイン', 'google', 'アカウント', 'ろぐいん'] },
    { id: 'unsent', label: '送信待ちが消えない', words: ['送信待ち', '未送信', '送信', '送れ', '同期', '写し返し', '今すぐ送信'] },
    { id: 'open', label: '画面が開けない', words: ['開けな', '開けません', '開かな', '現場用', '使える人', '開く必要', '入れな'] },
    { id: 'offline', label: 'つながらない', words: ['インターネット', '電波', 'wi-fi', 'wifi', '通信', 'つなが', 'オフライン', '確かめられませんでした'] },
    { id: 'conflict', label: 'ほかの端末と食い違う', words: ['ほかの端末', '他の端末', '別の端末', '先に保存', '食い違', '競合', '最新', '古い画面', '古いため'] },
    { id: 'missing', label: '出ない・見つからない', words: ['出ない', '出ません', '見つから', '見当たら', '消えた', '表示されな', '無い', 'いない'] },
    { id: 'slow', label: '遅い・動かない', words: ['遅い', '読み込', '固ま', '動かな', '止ま', '真っ白', '待っても'] },
    { id: 'photo', label: '写真が貼れない', words: ['写真', '画像', 'heic', 'jpeg', 'png', '顔写真'] },
    { id: 'device', label: '端末の登録', words: ['端末の登録', 'qr', '端末登録', '登録できませんでした', '現場の端末', '事務所pc'] },
    { id: 'import', label: '取り込めない', words: ['取り込', '読み込めな', 'csv', 'ファイル', '薬情', '貼り付け'] },
    { id: 'undo', label: '間違えた・戻したい', words: ['間違', '取り消', '取消', '消したい', '戻したい', '戻す', '削除', '消してしま'] }
  ];
  var OLD_NAMES = [['入居調整', '入居申込調整']];
  var TOPIC_RE = /^[a-z][a-z0-9-]{0,23}$/;
  var MAX_Q = 40, MAX_KEYS = 150, MAX_N = 10000, KEEP_DAYS = 8;
  /* 語の終わりの言い回し（取って本体の語でも探す）。長い方から */
  var TAILS = ['できませんでした', 'できません', 'できない', '出来ない', 'されません', 'されない', 'られません', 'られない', 'れません', 'れない',
    'しません', 'しない', 'ません', 'ない', 'が', 'を', 'は', 'に', 'の', 'で', 'も'];

  function topicById(id) {
    for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i].id === id) return TOPICS[i];
    return null;
  }
  /* 正規化: 全角半角をそろえ（NFKC）、英字は小文字、空白・句読点・括弧・記号を除く。40字まで */
  function norm(s) {
    var t = String(s == null ? '' : s);
    try { t = t.normalize('NFKC'); } catch (e) { /* 古い端末はそのまま */ }
    t = t.toLowerCase().replace(/[\s　「」『』（）()［］[\]【】、。・，．,.!?！？:：;；"'“”‘’〜~…⚠️]/g, '');
    return t.slice(0, MAX_Q);
  }
  /* 終わりの言い回しを取った語（2字以上残る時だけ） */
  function stem(q) {
    var s = q, changed = true, guard = 0;
    while (changed && guard++ < 4) {
      changed = false;
      for (var i = 0; i < TAILS.length; i++) {
        var tl = TAILS[i];
        if (s.length - tl.length >= 2 && s.slice(-tl.length) === tl) { s = s.slice(0, -tl.length); changed = true; break; }
      }
    }
    return s;
  }
  /* 打った言葉が入る言葉のまとまり（id の並び・TOPICS の順） */
  function topicsOf(q) {
    var n = norm(q);
    if (n.length < 2) return [];
    /* 当たりの強さ: 札の言葉そのもの 4・打った言葉に言い換えが入る 3（長い言い換えほど強い）・言い換えに打った言葉が入る 1。
       言い換えの中に打った言葉を探すのは、漢字・片仮名・英字を含む時だけ（「できない」だけで「保存できない」に当てない・反証レビュー） */
    var st = stem(n), rev = /[^\u3041-\u309f]/.test(st), out = [];
    TOPICS.forEach(function (tp, order) {
      var best = norm(tp.label) === n ? 400 : 0;
      tp.words.forEach(function (w) {
        if (n.indexOf(w) >= 0) best = Math.max(best, 300 + w.length);
        else if (rev && st.length >= 2 && (w.indexOf(st) >= 0 || w.indexOf(n) >= 0)) best = Math.max(best, 100);
      });
      if (best) out.push({ id: tp.id, s: best, o: order });
    });
    out.sort(function (a, b) { return b.s - a.s || a.o - b.o; });
    return out.map(function (x) { return x.id; });
  }
  /* 探す語: 打った言葉・言い回しを取った語・当たったまとまりの言い換え（重ならないように） */
  function termsOf(q) {
    var n = norm(q);
    if (n.length < 2) return [];
    var seen = {}, out = [];
    function add(w, own) { if (w && w.length >= (own ? 2 : 1) && !seen[w]) { seen[w] = 1; out.push({ w: w, own: !!own }); } }
    add(n, true);
    add(stem(n), true);
    /* 画面の旧い名前で打っても今の名前で当てる（入居調整→入居申込・調整・本人指示 2026-12-07）。正規化で「・」は消えている */
    OLD_NAMES.forEach(function (p) { if (n.indexOf(p[0]) >= 0) { add(n.split(p[0]).join(p[1]), true); add(stem(n).split(p[0]).join(p[1]), true); } });
    topicsOf(q).forEach(function (id) { topicById(id).words.forEach(function (w) { add(w, false); }); });
    return out;
  }
  /* 索引の1件: {sec: 画面の印, screen: 画面の名前, title: 困りごとの見出し, text: 見出しと対処}（正規化した写しを足して返す） */
  function prep(entries) {
    return (entries || []).map(function (e, i) {
      return { i: i, sec: String(e.sec || ''), screen: String(e.screen || ''), title: String(e.title || ''), nt: norm2(e.title), nx: norm2(String(e.title || '') + ' ' + String(e.text || '')) };
    });
  }
  /* 本文の正規化（40字で切らない） */
  function norm2(s) {
    var t = String(s == null ? '' : s);
    try { t = t.normalize('NFKC'); } catch (e) { /* そのまま */ }
    return t.toLowerCase().replace(/[\s　「」『』（）()［］[\]【】、。・，．,.!?！？:：;；"'“”‘’〜~…⚠️]/g, '');
  }
  /* 探す: 当たった索引の件を、来た画面の分 → 点の高い順 → 頁の順に並べる。{ list: [{i, sec, screen, title, score}], topics, terms } */
  /* 打った言葉が含む節の言い換え（[[語, 節], …]）→ { 節: 1 } */
  function aliasSecs(q, alias) {
    var n = norm(q), out = {}, hit = false;
    if (n.length < 2 || !Array.isArray(alias)) return null;
    alias.forEach(function (p) {
      if (!Array.isArray(p) || typeof p[0] !== 'string' || typeof p[1] !== 'string') return;
      var w = norm(p[0]);
      if (w.length >= 2 && n.indexOf(w) >= 0) { out[p[1]] = 1; hit = true; }
    });
    return hit ? out : null;
  }
  /* alias は節の言い換え（help-alias.js の HelpAlias・省いてよい） */
  function search(index, q, from, alias) {
    var terms = termsOf(q), topics = topicsOf(q), as = aliasSecs(q, alias);
    if (!terms.length) return { list: [], topics: topics, terms: [], alias: false };
    var list = [], byAlias = false, byWord = false;
    (index || []).forEach(function (e) {
      var sc = 0, th = false;
      terms.forEach(function (t) {
        if (e.nt.indexOf(t.w) >= 0) { sc += t.own ? 5 : 3; th = true; }
        else if (e.nx.indexOf(t.w) >= 0) sc += t.own ? 2 : 1;
      });
      if (sc > 0) byWord = true;
      if (as && as[e.sec]) { sc += 2; byAlias = true; }
      if (sc > 0) list.push({ i: e.i, sec: e.sec, screen: e.screen, title: e.title, score: sc, title_hit: th });
    });
    list.sort(function (a, b) {
      var fa = from && a.sec === from ? 1 : 0, fb = from && b.sec === from ? 1 : 0;
      if (fa !== fb) return fb - fa;
      var ca = a.sec === 'common' ? 1 : 0, cb = b.sec === 'common' ? 1 : 0;
      if (from && ca !== cb) return cb - ca;
      if (a.score !== b.score) return b.score - a.score;
      return a.i - b.i;
    });
    return { list: list, topics: topics, terms: terms.map(function (t) { return t.w; }), alias: byAlias && !byWord };
  }
  /* 数える印: 当たった時は {k:'hit', t: まとまりの印 か 'word'}、見つからなかった時は {k:'miss', t:'-'}。2字未満は数えない（null） */
  function countKey(q, res) {
    if (norm(q).length < 2) return null;
    if (!res || !res.list || !res.list.length) return { k: 'miss', t: '-' };
    var t = res.topics && res.topics.length ? res.topics[0] : res.alias ? 'alias' : 'word';
    return { k: 'hit', t: TOPIC_RE.test(t) ? t : 'word' };
  }

  /* ── 決まった語の一覧（help-vocab.js）の語の印 ──
     印は語だけから決まる（一覧を作り直しても同じ語は同じ印・並びの番号は使わない）: 'v-' ＋ 正規化した語の FNV-1a 32bit を36進 */
  var VID_RE = /^v-[0-9a-z]{1,7}$/;
  function vocabId(w) {
    var s = norm2(w), h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return 'v-' + (h >>> 0).toString(36);
  }
  /* 氏名・病名に当たりうる語（一覧にも言い換えにも入れない・判定できない時は入れない側）。
     敬称・病名の終わり・病名に多い字・薬の剤形の語・数字の多い語 */
  var DENY_RE = /(様|さん|殿|ちゃん|くん|病|症|炎|癌|がん|腫|疾患|梗塞|骨折|麻痺|まひ|認知|糖尿|血圧|障害|感染|ウイルス|陽性|陰性|錠|カプセル|散|顆粒|シロップ|軟膏|貼付|点眼|注射|mg|ml|μg)/i;
  function denyWord(w) {
    var s = norm2(w);
    if (s.length < 2 || s.length > 12) return true;
    if (DENY_RE.test(s)) return true;
    if (/[0-9]{2,}/.test(s)) return true;
    if (!/[^\x00-\x7f]/.test(s) && !/^[a-z][a-z0-9]{1,5}$/.test(s)) return true;   // 英字だけは短い決まった語（pdf・csv など）だけ
    return false;
  }
  /* 見つからなかった言葉が含む一覧の語の印（いちばん長い語・同じ長さは一覧の先）。含まなければ ''。
     vocab は [[語, 節の並び], …]（help-vocab.js の HelpVocab） */
  function missWord(q, vocab) {
    var n = norm(q), best = '', bw = '';
    if (n.length < 2 || !Array.isArray(vocab)) return '';
    vocab.forEach(function (p) {
      var w = Array.isArray(p) ? norm2(p[0]) : '';
      if (w.length >= 2 && w.length > bw.length && n.indexOf(w) >= 0 && !denyWord(w)) { bw = w; best = vocabId(w); }
    });
    return VID_RE.test(best) ? best : '';
  }
  /* 語の控え（su_help_w）: {"日|v-印": 回数}。形の合う組だけ・日の範囲と数の決まりは su_help_q と同じ */
  function okKeyW(k) {
    var p = String(k).split('|');
    return p.length === 2 && /^\d{4}-\d{2}-\d{2}$/.test(p[0]) && VID_RE.test(p[1]) ? p : null;
  }
  function cleanW(q, now) {
    var out = {}, n = 0, today = jstDay(now), oldest = jstDay(now - KEEP_DAYS * 86400000);
    if (!q || typeof q !== 'object' || Array.isArray(q)) return out;
    Object.keys(q).forEach(function (k) {
      if (n >= MAX_KEYS) return;
      var p = okKeyW(k), v = q[k];
      if (!p || p[0] > today || p[0] < oldest) return;
      if (typeof v !== 'number' || !isFinite(v) || v < 1 || Math.floor(v) !== v) return;
      out[k] = Math.min(v, MAX_N); n++;
    });
    return out;
  }
  function bumpW(q, vid, now) {
    var k = jstDay(now) + '|' + vid;
    if (!okKeyW(k)) return q;
    var out = {}, n = 0;
    Object.keys(q || {}).forEach(function (x) { out[x] = q[x]; n++; });
    if (out[k] == null && n >= MAX_KEYS) return out;
    out[k] = Math.min((out[k] || 0) + 1, MAX_N);
    return out;
  }
  /* 送る行（50行まで）: [{d, v, n}] */
  function itemsW(q) {
    return Object.keys(q || {}).sort().slice(0, 50).map(function (k) { var p = k.split('|'); return { d: p[0], v: p[1], n: q[k] }; });
  }
  function subtractW(q, sent) {
    var out = {};
    Object.keys(q || {}).forEach(function (k) { out[k] = q[k]; });
    (sent || []).forEach(function (e) {
      var k = e.d + '|' + e.v;
      if (out[k] == null) return;
      var left = out[k] - e.n;
      if (left > 0) out[k] = left; else delete out[k];
    });
    return out;
  }

  /* ── 端末の控え（su_help_q）──
     日本時間の日 */
  function jstDay(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 10); }
  function okKey(k) {
    var p = String(k).split('|');
    if (p.length !== 3 || !/^\d{4}-\d{2}-\d{2}$/.test(p[0])) return null;
    if (p[1] === 'hit' && TOPIC_RE.test(p[2])) return p;
    if (p[1] === 'miss' && p[2] === '-') return p;
    return null;
  }
  /* 読み直し: 形の合う組だけ・回数は1〜MAX_N の整数・今日より先の日と KEEP_DAYS より前の日は捨てる */
  function clean(q, now) {
    var out = {}, n = 0, today = jstDay(now), oldest = jstDay(now - KEEP_DAYS * 86400000);
    if (!q || typeof q !== 'object' || Array.isArray(q)) return out;
    Object.keys(q).forEach(function (k) {
      if (n >= MAX_KEYS) return;
      var p = okKey(k), v = q[k];
      if (!p || p[0] > today || p[0] < oldest) return;
      if (typeof v !== 'number' || !isFinite(v) || v < 1 || Math.floor(v) !== v) return;
      out[k] = Math.min(v, MAX_N); n++;
    });
    return out;
  }
  /* 1回分を足した新しい控え（組が多すぎる時は新しい組を足さない）。key は countKey の答え */
  function bump(q, key, now) {
    if (!key || (key.k !== 'hit' && key.k !== 'miss')) return q;
    var k = jstDay(now) + '|' + key.k + '|' + key.t;
    if (!okKey(k)) return q;
    var out = {}, n = 0;
    Object.keys(q || {}).forEach(function (x) { out[x] = q[x]; n++; });
    if (out[k] == null && n >= MAX_KEYS) return out;
    out[k] = Math.min((out[k] || 0) + 1, MAX_N);
    return out;
  }
  /* 送る行（50行まで）: [{k, t, d, n}] */
  function items(q) {
    return Object.keys(q || {}).sort().slice(0, 50).map(function (k) {
      var p = k.split('|');
      return { k: p[1], t: p[2], d: p[0], n: q[k] };
    });
  }
  /* 送れた分を引いた新しい控え（送っている間に増えた分は残る） */
  function subtract(q, sent) {
    var out = {};
    Object.keys(q || {}).forEach(function (k) { out[k] = q[k]; });
    (sent || []).forEach(function (e) {
      var k = e.d + '|' + e.k + '|' + e.t;
      if (out[k] == null) return;
      var left = out[k] - e.n;
      if (left > 0) out[k] = left; else delete out[k];
    });
    return out;
  }

  /* ── 断りの文から飛ぶ住所 ── */
  /* 住所の ?t=<印>&why=<覆いの理由>&from=<画面> を読む。印は TOPICS にある値だけ・理由は GATE_DT にある値だけ・画面は英小文字・数字・- の40字まで。
     印が合わなければ null（理由・画面が合わない時はその分だけ捨てる） */
  function parseLink(search) {
    var s = String(search || '');
    var mt = /[?&]t=([a-z][a-z0-9-]{0,23})(?:&|$)/.exec(s);
    if (!mt || !topicById(mt[1])) return null;
    var mf = /[?&]from=([a-z0-9][a-z0-9-]{0,39})(?:&|$)/.exec(s);
    var mw = /[?&]why=([a-z]{1,12})(?:&|$)/.exec(s);
    return { t: mt[1], from: mf ? mf[1] : '', why: mw && whyDt(mw[1]) ? mw[1] : '' };
  }
  /* 断りの文から飛ぶ住所を作る（画面のファイル名から .html を除いた値を from に） */
  function linkFor(topic, page) {
    if (!topicById(topic)) return 'help.html';
    var m = /([a-z0-9][a-z0-9-]{0,39})\.html$/.exec(String(page || ''));
    return 'help.html?t=' + topic + (m ? '&from=' + m[1] : '');
  }
  /* 事務所向けのアプリを開く前の覆い（su-app-gate.js）の理由 → まとまりの印 */
  var GATE_TOPIC = { field: 'open', role: 'open', denied: 'open', unknown: 'open', signedout: 'login', mfa: 'login', error: 'offline' };
  /* 覆いの理由 → 「どの画面でも出る断り」の見出しの id（help.html の sec-common の dt と同じ値） */
  var GATE_DT = { field: 'f-common-open', role: 'f-common-open', denied: 'f-common-denied', unknown: 'f-common-unknown',
    signedout: 'f-common-signedout', mfa: 'f-common-mfa', error: 'f-common-error' };
  /* 覆いでない帯の理由 → 見出しの id（ログインしていない端末の帯 su-login-band.js） */
  var BAND_DT = { loginband: 'f-common-loginband' };
  function whyDt(why) {
    if (Object.prototype.hasOwnProperty.call(GATE_DT, why)) return GATE_DT[why];
    if (Object.prototype.hasOwnProperty.call(BAND_DT, why)) return BAND_DT[why];
    return '';
  }

  var api = {
    TOPICS: TOPICS, GATE_TOPIC: GATE_TOPIC, GATE_DT: GATE_DT, BAND_DT: BAND_DT, whyDt: whyDt, topicById: topicById, norm: norm, stem: stem, topicsOf: topicsOf, termsOf: termsOf,
    prep: prep, search: search, aliasSecs: aliasSecs, countKey: countKey,
    vocabId: vocabId, denyWord: denyWord, missWord: missWord, cleanW: cleanW, bumpW: bumpW, itemsW: itemsW, subtractW: subtractW, jstDay: jstDay, clean: clean, bump: bump, items: items, subtract: subtract,
    parseLink: parseLink, linkFor: linkFor
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (root && !root.HelpFindCalc) root.HelpFindCalc = api;
})(typeof window !== 'undefined' ? window : this);
