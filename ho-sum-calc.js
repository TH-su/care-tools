/* ho-sum-calc.js — 申送ビューアの「AI要約（1人ずつ）」の純関数（2026-12-07 本人指示）
 *
 * 前の AI 要約（GAS が夜にまとめて作る ledger）は、要約の文に他の入居者の内容が混ざることがあったので止めてある
 * （2026-10-09）。ここでは作り直した要約の「送る材料」と「返った答えの確かめ」だけを持つ。通信はしない。
 *
 * 約束:
 *   1. 1回の呼び出しの材料は、1人の入居者の行だけで作る。buildRequest は「その1人の行の配列」しか受け取らず、
 *      行の中に別の方（氏名の正規化キーが違う）・氏名の無い行・施設全体の連絡が1つでもあれば作らない（mixed）。
 *      ほかの方の氏名は伏せ字の辞書（文字列の一覧）としてだけ受け取り、その方々の記録は受け取らない
 *   2. 氏名は伏せて送る。本人は〔本人〕、ほかの方は〔他の方〕に置き換える（姓名・空白あり／なし・姓だけ・名だけ（2字以上）・
 *      ヨミのひらがな／カタカナ）。記入者・居室・入居者の番号は送らない。記録の番号は 1,2,3… の連番だけ
 *   3. AI には「文ごとに、元にした記録の番号（refs）」を必ず付けさせる（JSON の形を指定）。番号を元の行の日時へ戻す
 *   4. 返った文に、refs の指す記録に無い日付・時刻・数値・薬名らしい語（カタカナ3字以上・英字2字以上・漢方の名前）が
 *      1つでもあれば、要約を丸ごと出さない（verify が ok:false）。名簿の氏名が出た時も出さない
 *   5. 黙って切らない。材料が大きすぎる時は送らずに断る（too_long）
 *   6. 個人情報を保存しない・console に出さない（この部品は計算だけ）
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-07';
  var PURPOSE = 'ho_summary';            // AI の中継（su-ai）の用途の札（care-backend の ai.ts・ai_reserve と同じ）
  var MODEL = 'claude-sonnet-5';         // su-ai の許可の一覧にあるモデル
  var MAX_TOKENS = 4000;
  var MAX_ROWS = 300;                    // 1回に送る記録の上限（超える時は期間を短くしてもらう）
  var MAX_CHARS = 60000;                 // 送る文の上限（su-ai の 200KB より十分小さく）
  var MAX_ITEMS = 30;
  var MAX_ITEM_LEN = 400;
  var SELF = '〔本人〕';
  var OTHER = '〔他の方〕';

  /* 申送ビューアの normName と同じ規則（空白除去＋敬称除去・NFKC はかけない） */
  function normName(s) {
    var t = String(s == null ? '' : s).replace(/[\s　]/g, '');
    return t.replace(/(様|さん|殿)$/, '');
  }
  function nfkc(s) { s = String(s == null ? '' : s); try { return s.normalize('NFKC'); } catch (e) { return s; } }
  function hira(s) { return String(s).replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); }); }
  function kata(s) { return String(s).replace(/[ぁ-ゖ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); }); }

  /* 1つの氏名（とヨミ）から、伏せる語の一覧を作る。姓・名は空白で分かれている時だけ（推測で切らない）、2字以上の時だけ */
  function nameVariants(name, kana) {
    var out = [];
    function add(w) { w = nfkc(w).trim(); if (w.length >= 2 && out.indexOf(w) < 0) out.push(w); }
    function addAll(s) {
      s = nfkc(s).replace(/(様|さん|殿)$/, '').trim();
      if (!s) return;
      add(s);
      add(s.replace(/\s+/g, ''));
      add(s.replace(/\s+/g, ' '));
      var parts = s.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) parts.forEach(add);
    }
    addAll(name);
    if (kana) { addAll(hira(nfkc(kana))); addAll(kata(nfkc(kana))); }
    return out;
  }

  /* 伏せ字の辞書。self は本人 {name, kana}、others はほかの方の {name, kana} の一覧（文字列だけ・記録は持たない）。
     長い語から先に置き換える。本人とほかの方で同じ語（同じ姓など）は本人を優先しない＝〔他の方〕にもしない（あいまいなので本人側に寄せる） */
  function maskDict(self, others) {
    var dict = [];
    var seen = {};
    function push(w, tag) { if (seen[w]) return; seen[w] = tag; dict.push({ w: w, tag: tag }); }
    nameVariants(self && self.name, self && self.kana).forEach(function (w) { push(w, SELF); });
    (others || []).forEach(function (o) {
      if (!o) return;
      if (normName(o.name) === normName(self && self.name)) return;
      nameVariants(o.name, o.kana).forEach(function (w) { push(w, OTHER); });
    });
    dict.sort(function (a, b) { return b.w.length - a.w.length; });
    return dict;
  }
  function maskText(s, dict) {
    var t = nfkc(s);
    for (var i = 0; i < dict.length; i++) t = t.split(dict[i].w).join(dict[i].tag);
    return t;
  }

  function okYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)); }
  function okHm(s) { return /^\d{2}:\d{2}$/.test(String(s)); }
  var SHIFT = { day: '日勤', night: '夜勤', daycare: 'デイ' };

  var SYSTEM = [
    'あなたは介護施設の申し送り記録を、事務所の職員が読み返すための短い要約にまとめる係です。',
    '渡す記録はすべて同じ1人の入居者（〔本人〕）のものです。',
    '守ること:',
    '1. 記録に書かれていない事実・推測・助言を書かない。',
    '2. 日付・時刻・数値・薬の名前・カタカナ語・英字の略語は、元の記録にある表記のまま書く。記録に無いものは書かない。',
    '3. 1つの文には、その文の元にした記録の番号（refs）を必ず1つ以上付ける。番号は渡した【記録n】の n だけを使う。',
    '4. 氏名は書かない。本人は「〔本人〕」、ほかの方は「〔他の方〕」のまま書く。',
    '5. 体調の変化・事故・受診・服薬の変更・食事や排泄の変化など、引き継ぎに要る出来事を優先し、1文は短くする。',
    '6. 答えは指定した JSON の形だけで返す。'
  ].join('\n');

  var SCHEMA = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            refs: { type: 'array', items: { type: 'integer' } }
          },
          required: ['text', 'refs'],
          additionalProperties: false
        }
      }
    },
    required: ['items'],
    additionalProperties: false
  };

  /* 1人分の送る材料を作る。
     person = { key: 氏名の正規化キー, name, kana }
     rows   = その方の行だけの配列 [{kind:'resident', name, date:'YYYY-MM-DD', time, shift, body}]
     others = ほかの方の {name, kana} の一覧（伏せ字の辞書にだけ使う）
     → { ok:true, body, refs:[{n, row, date, time}] } か { ok:false, error } */
  function buildRequest(person, rows, others) {
    if (!person || typeof person.key !== 'string' || !person.key) return { ok: false, error: 'no_person' };
    if (!Array.isArray(rows) || !rows.length) return { ok: false, error: 'empty' };
    if (normName(person.name) !== person.key) return { ok: false, error: 'mixed' };
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || r.kind !== 'resident' || !r.name || normName(r.name) !== person.key) return { ok: false, error: 'mixed' };
    }
    if (rows.length > MAX_ROWS) return { ok: false, error: 'too_long' };
    var dict = maskDict(person, others);
    var sorted = rows.slice().sort(function (a, b) {
      var x = String(a.date || '') + ' ' + String(a.time || ''), y = String(b.date || '') + ' ' + String(b.time || '');
      return x < y ? -1 : x > y ? 1 : 0;
    });
    var refs = [];
    var lines = [];
    sorted.forEach(function (r, idx) {
      var n = idx + 1;
      var date = okYmd(r.date) ? r.date : '';
      var time = okHm(r.time) ? r.time : '';
      var text = maskText(String(r.body == null ? '' : r.body), dict).replace(/\r\n?/g, '\n').trim();
      refs.push({ n: n, row: r, date: date, time: time, text: text });
      lines.push('【記録' + n + '】' + (date || '日付不明') + (time ? ' ' + time : '') + (SHIFT[r.shift] ? ' ' + SHIFT[r.shift] : '') + '\n' + text);
    });
    var content = '次の記録を要約してください。\n\n' + lines.join('\n\n');
    if (content.length > MAX_CHARS) return { ok: false, error: 'too_long' };
    /* 送る直前の守り: 伏せた後の文に、辞書の語（氏名）が残っていれば送らない */
    var nk = nfkc(content);
    for (var j = 0; j < dict.length; j++) if (nk.indexOf(dict[j].w) >= 0) return { ok: false, error: 'name_left' };
    var body = {
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM,
      messages: [{ role: 'user', content: content }],
      output_config: { format: { type: 'json_schema', schema: SCHEMA } }
    };
    return { ok: true, body: body, refs: refs, dict: dict };
  }

  /* su-ai の答え（{ok:true, status, data}）から items を取り出す。形が違えば null */
  function parseReply(res) {
    if (!res || res.ok !== true || !res.data || typeof res.data !== 'object') return null;
    var c = res.data.content;
    if (!Array.isArray(c)) return null;
    var txt = '';
    c.forEach(function (b) { if (b && b.type === 'text' && typeof b.text === 'string') txt += b.text; });
    if (!txt) return null;
    var o = null;
    try { o = JSON.parse(txt); } catch (e) { return null; }
    if (!o || !Array.isArray(o.items)) return null;
    return o.items;
  }

  /* ── 確かめ ─────────────────────────────────── */
  var KNUM = { '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  /* 漢数字（十まで組み合わせ・九十九まで）を算用数字へ。「一回」「三日」の見落としを防ぐ */
  function kanjiNum(s) {
    return String(s).replace(/[〇零一二三四五六七八九十]+/g, function (m) {
      if (!/^([一二三四五六七八九]?十)?[〇零一二三四五六七八九]?$/.test(m) || m === '') return m;
      var v = 0, i = m.indexOf('十');
      if (i >= 0) { v += (i === 0 ? 1 : KNUM[m.charAt(0)]) * 10; m = m.slice(i + 1); }
      if (m) v += KNUM[m];
      return String(v);
    });
  }
  /* 比べる前の正規化（全角→半角・漢数字→数字・小文字） */
  function prep(s) { return kanjiNum(nfkc(s)).toLowerCase(); }
  function z2(n) { return ('0' + n).slice(-2); }

  /* 文から日付（月/日）を抜く。戻り値は 'M-D' の一覧と、抜いた後の文 */
  function takeDates(s) {
    var out = [];
    s = s.replace(/(\d{4})\s*[-\/年.]\s*(\d{1,2})\s*[-\/月.]\s*(\d{1,2})\s*日?/g, function (m, y, mo, d) { out.push(Number(mo) + '-' + Number(d)); return ' '; });
    s = s.replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/g, function (m, mo, d) { out.push(Number(mo) + '-' + Number(d)); return ' '; });
    s = s.replace(/(\d{1,2})\/(\d{1,2})(?![\d\/])/g, function (m, mo, d) { out.push(Number(mo) + '-' + Number(d)); return ' '; });
    return { list: out, rest: s };
  }
  /* 文から時刻を抜く。'HH:MM' か 'HH:'（時だけ） */
  function takeTimes(s) {
    var out = [];
    s = s.replace(/(\d{1,2})\s*[:]\s*(\d{2})(?!\d)/g, function (m, h, mi) { out.push(z2(Number(h)) + ':' + mi); return ' '; });
    s = s.replace(/(\d{1,2})\s*時\s*(\d{1,2})\s*分/g, function (m, h, mi) { out.push(z2(Number(h)) + ':' + z2(Number(mi))); return ' '; });
    s = s.replace(/(\d{1,2})\s*時(?!間)/g, function (m, h) { out.push(z2(Number(h)) + ':'); return ' '; });
    return { list: out, rest: s };
  }
  function takeNums(s) {
    var out = [];
    String(s).replace(/\d+(?:\.\d+)?/g, function (m) { out.push(String(Number(m))); return m; });
    return out;
  }
  /* 薬名らしい語・元の表記のまま書かせる語: カタカナ3字以上・英字2字以上・漢方らしい名前（漢字2字以上＋湯・散・丸・錠） */
  function takeWords(s) {
    var out = [];
    var t = String(s).replace(/〔本人〕|〔他の方〕/g, ' ');
    (t.match(/[ァ-ヶー]{3,}/g) || []).forEach(function (w) { if (!/^ー+$/.test(w)) out.push(w); });
    (t.match(/[a-z][a-z0-9]*[a-z0-9]/g) || []).forEach(function (w) { if (w.length >= 2) out.push(w); });
    (t.match(/[一-龥]{2,}(?:湯|散|丸|錠)/g) || []).forEach(function (w) { out.push(w); });
    return out;
  }

  /* refs の指す記録から、照らし合わせる材料を作る */
  function sourceOf(refList) {
    var hay = '', dates = {}, times = {}, hours = {}, nums = {};
    refList.forEach(function (r) {
      var p = prep(r.text);
      hay += '\n' + p;
      if (okYmd(r.date)) {
        var d = r.date.split('-');
        dates[Number(d[1]) + '-' + Number(d[2])] = 1;   // ★日付・時刻の数は数値の照らし合わせに入れない（「3回」が3日の記録で通らないように）
      }
      if (okHm(r.time)) { times[r.time] = 1; hours[r.time.slice(0, 3)] = 1; }
      var td = takeDates(p);
      td.list.forEach(function (k) { dates[k] = 1; });
      var tt = takeTimes(td.rest);
      tt.list.forEach(function (k) { if (k.length === 5) { times[k] = 1; } hours[k.slice(0, 3)] = 1; });
      takeNums(p).forEach(function (k) { nums[k] = 1; });
    });
    return { hay: hay, dates: dates, times: times, hours: hours, nums: nums };
  }

  /* 返った items を確かめる。refs は buildRequest の refs、dict は伏せ字の辞書。
     → { ok:true, items:[{text, refs:[{n,date,time,row}]}] } か { ok:false, reason, at }（reason は種類だけ・中身は持たない） */
  function verify(items, refs, dict) {
    if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) return { ok: false, reason: 'shape', at: -1 };
    var byN = {};
    (refs || []).forEach(function (r) { byN[r.n] = r; });
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it.text !== 'string' || !Array.isArray(it.refs)) return { ok: false, reason: 'shape', at: i };
      var text = it.text.trim();
      if (!text || text.length > MAX_ITEM_LEN) return { ok: false, reason: 'shape', at: i };
      if (!it.refs.length) return { ok: false, reason: 'ref', at: i };
      var rl = [], seen = {};
      for (var k = 0; k < it.refs.length; k++) {
        var n = it.refs[k];
        if (typeof n !== 'number' || Math.floor(n) !== n || !byN[n]) return { ok: false, reason: 'ref', at: i };
        if (!seen[n]) { seen[n] = 1; rl.push(byN[n]); }
      }
      /* 氏名（伏せ字の辞書の語）が出ていれば出さない */
      var tn = nfkc(text);
      for (var d = 0; d < (dict || []).length; d++) if (tn.indexOf(dict[d].w) >= 0) return { ok: false, reason: 'name', at: i };
      var src = sourceOf(rl);
      var p = prep(text);
      var td = takeDates(p);
      for (var a = 0; a < td.list.length; a++) if (!src.dates[td.list[a]]) return { ok: false, reason: 'date', at: i };
      var tt = takeTimes(td.rest);
      for (var b = 0; b < tt.list.length; b++) {
        var tk = tt.list[b];
        if (tk.length === 5 ? !src.times[tk] : !src.hours[tk]) return { ok: false, reason: 'time', at: i };
      }
      var ns = takeNums(tt.rest);
      for (var c = 0; c < ns.length; c++) if (!src.nums[ns[c]]) return { ok: false, reason: 'num', at: i };
      var ws = takeWords(p);
      for (var e = 0; e < ws.length; e++) if (src.hay.indexOf(ws[e]) < 0) return { ok: false, reason: 'word', at: i };
      rl.sort(function (x, y) { return x.n - y.n; });
      out.push({ text: text, refs: rl.map(function (r) { return { n: r.n, date: r.date, time: r.time, row: r.row }; }) });
    }
    return { ok: true, items: out };
  }

  /* 職員向けの断りの文（コード・技術用語を出さない） */
  var REASON_MSG = {
    shape: 'AI の答えの形が正しくなかったため、要約を出しませんでした。',
    ref: 'AI の要約に、元の記録へ戻れない文があったため、要約を出しませんでした。',
    name: 'AI の要約に氏名が含まれていたため、要約を出しませんでした。',
    date: 'AI の要約に、元の記録に無い日付があったため、要約を出しませんでした。',
    time: 'AI の要約に、元の記録に無い時刻があったため、要約を出しませんでした。',
    num: 'AI の要約に、元の記録に無い数値があったため、要約を出しませんでした。',
    word: 'AI の要約に、元の記録に無い語（薬の名前など）があったため、要約を出しませんでした。'
  };
  var BUILD_MSG = {
    no_person: '入居者を選んでから押してください。',
    empty: 'この期間にこの方の記録がありません。',
    mixed: 'この方の記録だけを取り出せなかったため、AI へ送りませんでした。',
    too_long: '記録が多すぎるため送りませんでした。期間を短くしてからもう一度押してください。',
    name_left: '氏名を伏せきれなかったため、AI へ送りませんでした。'
  };

  var api = {
    VERSION: VERSION, PURPOSE: PURPOSE, MODEL: MODEL, MAX_ROWS: MAX_ROWS, MAX_CHARS: MAX_CHARS, SELF: SELF, OTHER: OTHER,
    SYSTEM: SYSTEM, SCHEMA: SCHEMA, REASON_MSG: REASON_MSG, BUILD_MSG: BUILD_MSG,
    normName: normName, nameVariants: nameVariants, maskDict: maskDict, maskText: maskText,
    buildRequest: buildRequest, parseReply: parseReply, verify: verify, kanjiNum: kanjiNum
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HoSumCalc = api;
})(typeof window !== 'undefined' ? window : this);
