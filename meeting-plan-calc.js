/* meeting-plan-calc.js — 担当者会議の「結論」（決まったこと）から、週間計画の「次の計画の候補」を取り出す純関数（2026-12-08 本人指示）
 *
 * 担当者会議のページ（取り出す）と週間計画（受け取った候補を確かめ直し、予約の編集の砂場の予定へ当てる）と試験
 * （check/unit/meeting_plan_calc_test.js）が使う。DOM・localStorage・sessionStorage・通信には触れない。外部の AI へは送らない。
 * 引数は書き換えない。
 *
 * 決まった書き方（1行に1つのサービス）:
 *   ・通所介護（入浴あり）を 月・水・金 9:00〜16:00 で追加（週3回）12月1日から
 *   ・訪問介護（身体１）を 火・木 10:00〜10:30 に変更 2027/1/4から
 *   ・訪問介護（生活２）の 土 14:00〜14:45 を中止 12月1日から
 *   サービスの語: 通所介護・デイサービス・デイ・通所（通所リハ・デイケアは対象外）／訪問介護・ヘルパー
 *   動き: 追加・開始・増やす（add）／変更・変える（change）／中止・終了・やめる（stop）。無くても曜日と時間があれば追加
 *   曜日: 月〜日（「月・水・金」「月水金」「月曜と木曜」「月〜金」「毎日」「平日」）
 *   時間: 9:00〜16:00・9時〜16時・10時30分〜11時（1行に1つ）
 *   回数: 週3回（曜日の数と合わない時は知らせる。回数だけで曜日が無い時は入れない＝人が決める）
 *   開始日: 2027/1/4・2027-01-04・2027年1月4日・12月1日・12/1・来月（年の無い日付は会議の年。会議より60日以上前なら翌年）
 *   訪問介護の区分: 身体０１・身体１・身体２・身体１生活１・身体１生活２・生活２・生活３（追加・変更では要る）
 *   「継続」「変更なし」「現状維持」の行は変更として読まない
 *
 * 曜日の番号は週間計画の予定（dayOfWeek）と同じ 0=月 … 6=日。
 * 変更（change）は「今の計画の同じ種類（区分が書いてあれば同じ区分）の予定を外し、書いた曜日・時間で入れる」と読む（仮置き）。
 * 中止（stop）は「同じ種類（区分・曜日・時間が書いてあればそれも）の予定を外す」。外す予定は週間計画の確かめの窓で全部見せる。
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-08';
  var MAX_CANDS = 30;
  var LINE_MAX = 300;
  var DAYS = ['月', '火', '水', '木', '金', '土', '日'];
  /* 訪問介護の区分（週間計画の選択肢の値・全角数字のまま） */
  var CATS = ['身体０１', '身体１', '身体２', '身体１生活１', '身体１生活２', '生活２', '生活３'];

  function str(x) { return x === undefined || x === null ? '' : String(x); }
  function nfkc(s) { s = str(s); return s.normalize ? s.normalize('NFKC') : s; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isYmd(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
    if (m < 1 || m > 12 || d < 1) return false;
    var dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function ymdOf(y, m, d) { var s = y + '-' + pad(m) + '-' + pad(d); return isYmd(s) ? s : ''; }
  function dayNum(ymd) { return Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 86400000; }
  function isHm(s) { return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s); }
  function mins(hm) { return +hm.slice(0, 2) * 60 + +hm.slice(3, 5); }

  /* 区分: NFKC した形 → 選択肢の値（長い方から当てる） */
  var CAT_N = CATS.map(function (c) { return { n: nfkc(c), v: c }; }).sort(function (a, b) { return b.n.length - a.n.length; });

  /* ── 1行の読み取り ── */
  var RE_SKIP = /継続|変更なし|変更は?ない|現状維持|これまで通り|今まで通り|従来通り/;
  var RE_NOT_OURS = /デイケア|通所リハ|訪問看護|訪問リハ|訪問診療|訪問歯科|訪問入浴/;
  var RE_DAY = /通所介護|デイサービス|デイ|通所/;
  var RE_VISIT = /訪問介護|ヘルパー|ホームヘルプ/;
  var RE_STOP = /中止|終了|やめる|やめ|止める|なくす|無くす|廃止|休止/;
  /* 動きの語に見えて動きではない語（「終了時刻を延長」「開始日」） */
  var RE_OP_NOISE = /(?:開始|終了)\s*(?:時刻|時間|日|予定日|の日)/g;
  var RE_CHANGE = /変更|変える|変わる|移す|ずらす|切り替え/;
  var RE_ADD = /追加|開始|始める|増やす|新たに|新規|利用する|導入/;
  /* 時刻: 9:00 / 9時 / 9時30分 / 9時半 */
  var T = '(\\d{1,2})(?::(\\d{2})|時(?:(\\d{1,2})分|(半))?)';
  var RE_RANGE = new RegExp(T + '\\s*(?:〜|~|-|ー|―|‐|から|より)\\s*' + T, 'g');
  var WD_AFTER = '(?:\\s*[(（]\\s*[月火水木金土日](?:曜日?)?\\s*[)）])?';
  var RE_DATE_FULL = new RegExp('(\\d{4})\\s*[年\\/\\-.]\\s*(\\d{1,2})\\s*[月\\/\\-.]\\s*(\\d{1,2})\\s*日?' + WD_AFTER, 'g');
  var RE_DATE_MD = new RegExp('(\\d{1,2})\\s*[月\\/]\\s*(\\d{1,2})\\s*日?' + WD_AFTER, 'g');
  var RE_NEXT_MONTH = /来月|翌月/;

  function hmOf(h, m, m2, han) {
    var hh = +h, mm = m != null && m !== '' ? +m : (m2 != null && m2 !== '' ? +m2 : (han ? 30 : 0));
    if (!(hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59)) return '';
    return pad(hh) + ':' + pad(mm);
  }

  /* 開始日（年の無い日付は会議の年・会議の60日以上前なら翌年） */
  function fromOf(text, held) {
    var out = [], m, rest = text;
    RE_DATE_FULL.lastIndex = 0;
    while ((m = RE_DATE_FULL.exec(text))) { var v = ymdOf(+m[1], +m[2], +m[3]); out.push(v || '?'); }
    rest = text.replace(RE_DATE_FULL, ' ');
    RE_DATE_MD.lastIndex = 0;
    while ((m = RE_DATE_MD.exec(rest))) {
      var mo = +m[1], d = +m[2];
      if (!isYmd(held)) { out.push('?'); continue; }
      var y = +held.slice(0, 4), s = ymdOf(y, mo, d);
      if (s && dayNum(held) - dayNum(s) >= 60) s = ymdOf(y + 1, mo, d);
      out.push(s || '?');
    }
    rest = rest.replace(RE_DATE_MD, ' ');
    if (RE_NEXT_MONTH.test(rest)) {
      if (isYmd(held)) { var hy = +held.slice(0, 4), hm = +held.slice(5, 7); out.push(hm === 12 ? ymdOf(hy + 1, 1, 1) : ymdOf(hy, hm + 1, 1)); }
      else out.push('?');
      rest = rest.replace(RE_NEXT_MONTH, ' ');
    }
    return { list: out, rest: rest };
  }

  /* 曜日（日付・時刻を除いた後の文から読む） */
  function daysOf(text) {
    var set = {}, add = function (i) { set[i] = true; };
    var t = text;
    if (/毎日/.test(t)) { for (var a = 0; a < 7; a++) add(a); t = t.replace(/毎日/g, ' '); }
    if (/平日/.test(t)) { for (var b = 0; b < 5; b++) add(b); t = t.replace(/平日/g, ' '); }
    /* 範囲「月〜金」「月曜から金曜」 */
    t = t.replace(/([月火水木金土日])(?:曜日?)?\s*(?:〜|~|-|から)\s*([月火水木金土日])(?:曜日?)?/g, function (all, x, y) {
      var i = DAYS.indexOf(x), j = DAYS.indexOf(y);
      if (i < 0 || j < 0 || j < i) return all;
      for (var k = i; k <= j; k++) add(k);
      return ' ';
    });
    /* 「月曜」「日曜日」は曜日の1文字と空白にしておく（「曜日」の「日」を日曜と読まない） */
    t = t.replace(/([月火水木金土日])曜日?/g, '$1 ');
    /* 1文字ずつ: 前が区切り・行頭・別の曜日・「毎週」、後ろが区切り・別の曜日・行末の時だけ曜日とみる（「日中」「水分」を外す） */
    var SEP = /[\s・、,，\/と及や（）()「」:：にをはの祝]/;
    for (var i = 0; i < t.length; i++) {
      var c = t.charAt(i), di = DAYS.indexOf(c);
      if (di < 0) continue;
      var prev = i === 0 ? '' : t.charAt(i - 1), next = i + 1 < t.length ? t.charAt(i + 1) : '';
      var okPrev = prev === '' || SEP.test(prev) || DAYS.indexOf(prev) >= 0 || /毎週$/.test(t.slice(0, i)) || prev === '週';
      var okNext = next === '' || SEP.test(next) || DAYS.indexOf(next) >= 0;
      if (okPrev && okNext) add(di);
    }
    var out = [];
    for (var n = 0; n < 7; n++) if (set[n]) out.push(n);
    return out;
  }

  function stripLine(line) {
    /* 記号と「1.」「2)」「(3)」の番号だけ削る（「2028/4/1から」「12月15日から」の数字は残す） */
    var t = nfkc(line), prev;
    do {
      prev = t;
      t = t.replace(/^[\s・\-*●○◆◇■□▶▷→>＞]+/, '').replace(/^(?:\d{1,2}[.)）](?![\d\/])|[(（]\d{1,2}[)）])\s*/, '');
    } while (t !== prev);
    return t.trim();
  }

  function parseLine(raw, held) {
    var line = stripLine(raw);
    if (!line) return null;
    var skipWord = RE_SKIP.test(line);
    var scan = line.replace(RE_NOT_OURS, ' ');
    var isDay = RE_DAY.test(scan), isVisit = RE_VISIT.test(scan);
    if (!isDay && !isVisit) return skipWord ? { kind: 'skip' } : null;
    var c = { op: '', serviceType: isDay ? 'daycare' : 'visit', category: '', bathing: null, days: [], start: '', end: '', count: 0, from: '',
              ok: true, why: '', warn: [], line: Array.from(str(raw).trim()).slice(0, LINE_MAX).join('') };
    var bad = function (w) { c.ok = false; if (!c.why) c.why = w; };
    if (isDay && isVisit) bad('1行に2つのサービスが書かれています。1行に1つのサービスで書いてください');
    /* 動き（中止と変更・追加が1行にある時は読み分けない） */
    var opText = line.replace(RE_OP_NOISE, ' ');
    var hasStop = RE_STOP.test(opText), hasChange = RE_CHANGE.test(opText), hasAdd = RE_ADD.test(opText);
    if (hasStop && (hasChange || hasAdd)) bad('中止と追加・変更が1行に書かれています。1行に1つの動きで書いてください');
    if (hasStop) c.op = 'stop';
    else if (hasChange) c.op = 'change';
    else if (hasAdd) c.op = 'add';
    /* 区分 */
    var catHits = [];
    var tcat = line;
    CAT_N.forEach(function (k) { if (tcat.indexOf(k.n) >= 0) { catHits.push(k.v); tcat = tcat.split(k.n).join(' '); } });
    if (catHits.length > 1) bad('区分が2つ以上書かれています。1行に1つの区分で書いてください');
    else if (catHits.length === 1) c.category = catHits[0];
    if (c.serviceType === 'daycare' && catHits.length) c.category = '';
    /* 入浴 */
    if (/入浴\s*(?:なし|無し|しない)/.test(line)) c.bathing = false;
    else if (/入浴/.test(line)) c.bathing = true;
    /* 開始日 */
    var f = fromOf(tcat, held);
    if (f.list.length > 1) bad('日付が2つ以上書かれています。開始日は1つにしてください');
    else if (f.list.length === 1) { if (f.list[0] === '?') bad('開始日が日付として読めません'); else c.from = f.list[0]; }
    /* 午前・午後（午後の12時より前は12時間足す） */
    var t = f.rest.replace(/午後\s*(\d{1,2})/g, function (a, h) { return String(+h < 12 ? +h + 12 : +h); }).replace(/午前\s*/g, '');
    /* 時間 */
    var ranges = [], m;
    RE_RANGE.lastIndex = 0;
    while ((m = RE_RANGE.exec(t))) ranges.push(m);
    if (ranges.length > 1) bad('時間が2つ以上書かれています。1行に1つの時間で書いてください');
    else if (ranges.length === 1) {
      var r = ranges[0], s = hmOf(r[1], r[2], r[3], !!r[4]), e = hmOf(r[5], r[6], r[7], !!r[8]);
      /* 「午後2時〜2時半」: 午後は始めにだけ書く人が多い。終わりが始めより前で、12時間足すと後になる時だけ足す */
      if (s && e && mins(e) <= mins(s) && /午後/.test(f.rest) && +e.slice(0, 2) < 12 && mins(e) + 720 > mins(s)) e = pad(+e.slice(0, 2) + 12) + e.slice(2);
      if (!s || !e || mins(e) <= mins(s)) bad('時間が読めません（例 9:00〜16:00）');
      else { c.start = s; c.end = e; }
    }
    t = t.replace(RE_RANGE, ' ');
    /* 回数 */
    var cm = /週\s*(\d{1,2})\s*回/.exec(t);
    if (cm) { c.count = +cm[1]; t = t.replace(cm[0], ' '); }
    /* 曜日 */
    c.days = daysOf(t);
    /* 継続・変更なしの語: 曜日・時間・動きの無い行は読まない。ある行は読み分けずに理由を出す */
    if (skipWord) {
      if (!c.days.length && !c.start && !c.op) return { kind: 'skip', service: true };
      bad('「継続」「変更なし」と変更が1行に書かれています。変える分だけを別の行に書いてください');
    }
    /* 入浴だけの中止は、通所介護そのものの中止と読み分けられない */
    if (c.op === 'stop' && c.serviceType === 'daycare' && /入浴/.test(line)) bad('入浴だけの中止か、通所介護の中止かを読み分けられません。入浴は週間計画で直し、通所介護の中止は「入浴」を書かずに書いてください');
    /* 「月の予定を火に変更」: 元の曜日と先の曜日を読み分けない */
    if (c.op === 'change') {
      var wo = t.indexOf('を');
      if (wo > 0 && daysOf(t.slice(0, wo)).length && daysOf(t.slice(wo + 1)).length) bad('元の曜日と変える先の曜日を読み分けられません。外す予定は「中止」、足す予定は「追加」の行に分けて書いてください');
    }
    /* 動きが無ければ、曜日と時間がそろう時だけ追加とみる */
    if (!c.op) {
      if (c.days.length && c.start) c.op = 'add';
      else bad('追加・変更・中止のどれかが読めません（例「〜を追加」「〜に変更」「〜を中止」）');
    }
    if (c.op === 'add' || c.op === 'change') {
      if (!c.days.length) bad(c.count ? '週' + c.count + '回とありますが、曜日が書かれていません。曜日は週間計画で人が決めてください' : '曜日が書かれていません');
      else if (!c.start) bad('時間が書かれていません（例 9:00〜16:00）');
      else if (c.serviceType === 'visit' && !c.category) bad('訪問介護の区分（身体１・生活２ など）が書かれていません');
      if (c.count && c.days.length && c.count !== c.days.length) c.warn.push('週' + c.count + '回とありますが、曜日は' + c.days.length + 'つです');
    }
    if (!c.from) c.warn.push('開始日が書かれていません');
    return { kind: 'cand', cand: c };
  }

  /* 結論の文から候補を取り出す。戻り値 { cands:[…], rest:[読まなかった行の原文], kept:[継続・変更なしとして読まなかったサービスの行] }。
     cands の ok:false は理由（why）つきで返す（捨てない）。行は改行と「。」で分ける */
  function extract(text, heldDate) {
    var held = isYmd(heldDate) ? heldDate : '';
    var lines = str(text).split(/\r\n|\r|\n|。/);
    var cands = [], rest = [], kept = [];
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      if (!raw.trim()) continue;
      var p = parseLine(raw, held);
      if (p && p.kind === 'cand') { if (cands.length < MAX_CANDS) cands.push(p.cand); else rest.push(raw.trim()); }
      else { rest.push(raw.trim()); if (p && p.kind === 'skip' && p.service) kept.push(Array.from(raw.trim()).slice(0, LINE_MAX).join('')); }
    }
    return { cands: cands, rest: rest, kept: kept };
  }

  /* ── 渡す形・受け取った形の確かめ（週間計画が受け取った物を信じない） ── */
  function normCand(x) {
    if (!isObj(x)) return null;
    var op = x.op === 'add' || x.op === 'change' || x.op === 'stop' ? x.op : '';
    var st = x.serviceType === 'visit' || x.serviceType === 'daycare' ? x.serviceType : '';
    if (!op || !st) return null;
    var cat = st === 'visit' && CATS.indexOf(x.category) >= 0 ? x.category : '';
    var days = [];
    if (Array.isArray(x.days)) x.days.forEach(function (d) { if (typeof d === 'number' && d >= 0 && d <= 6 && Math.floor(d) === d && days.indexOf(d) < 0) days.push(d); });
    days.sort(function (a, b) { return a - b; });
    var s = isHm(x.start) ? x.start : '', e = isHm(x.end) ? x.end : '';
    if (s && e && mins(e) <= mins(s)) { s = ''; e = ''; }
    if ((s && !e) || (!s && e)) { s = ''; e = ''; }
    var c = { op: op, serviceType: st, category: cat, bathing: x.bathing === true ? true : (x.bathing === false ? false : null), days: days, start: s, end: e,
              count: typeof x.count === 'number' && x.count > 0 && x.count <= 14 && Math.floor(x.count) === x.count ? x.count : 0,
              from: isYmd(x.from) ? x.from : '' };
    if (op !== 'stop') {
      if (!days.length || !s) return null;
      if (st === 'visit' && !cat) return null;
    }
    return c;
  }
  /* 担当者会議のページが渡す本文（入居者の番号・開催日・使える候補だけ。原文・氏名は入れない） */
  function payload(mid, heldDate, cands) {
    var list = [];
    (Array.isArray(cands) ? cands : []).forEach(function (c) { if (c && c.ok !== false) { var n = normCand(c); if (n && list.length < MAX_CANDS) list.push(n); } });
    return { v: 1, mid: str(mid), held: isYmd(heldDate) ? heldDate : '', cands: list };
  }
  function normPayload(x) {
    if (!isObj(x) || x.v !== 1 || typeof x.mid !== 'string' || !/^[0-9A-Za-z_-]{1,32}$/.test(x.mid) || !Array.isArray(x.cands)) return null;
    var list = [];
    x.cands.forEach(function (c) { var n = normCand(c); if (n && list.length < MAX_CANDS) list.push(n); });
    if (!list.length) return null;
    return { v: 1, mid: x.mid, held: isYmd(x.held) ? x.held : '', cands: list };
  }

  /* ── 週間計画の予定へ当てる ── */
  function evMatches(ev, c) {
    if (!isObj(ev)) return false;
    var st = ev.serviceType === 'daycare' ? 'daycare' : 'visit';
    if (st !== c.serviceType) return false;
    if (c.category && str(ev.category) !== c.category) return false;
    if (c.op === 'stop') {
      if (c.days.length && c.days.indexOf(ev.dayOfWeek) < 0) return false;
      if (c.start && (str(ev.startTime) !== c.start || str(ev.endTime) !== c.end)) return false;
    }
    return true;
  }
  /* 候補が外す今の予定（stop・change）。add は空 */
  function matchEvents(events, cand) {
    var c = normCand(cand);
    if (!c || c.op === 'add') return [];
    return (Array.isArray(events) ? events : []).filter(function (ev) { return evMatches(ev, c); });
  }
  /* 予定に候補を当てた新しい写しを返す。mkId は新しい予定の id を作る関数。
     外す予定は元の予定に対してだけ決め、全部外してから足す（先の行が足した予定を後の行が外さない）。
     変更で足す予定は、同じ曜日に外した予定の支援内容・メモと、行に書いていない時は入浴を引き継ぐ。
     戻り値 { events, added, removed, skipped }（skipped は形が崩れて当てなかった候補の数） */
  function applyCands(events, cands, mkId) {
    var orig = (Array.isArray(events) ? events : []).map(function (ev) { return isObj(ev) ? JSON.parse(JSON.stringify(ev)) : ev; });
    var gone = orig.map(function () { return false; });
    var adds = [], skipped = 0;
    (Array.isArray(cands) ? cands : []).forEach(function (raw) {
      var c = normCand(raw);
      if (!c) { skipped++; return; }
      var mine = [];
      if (c.op === 'stop' || c.op === 'change') orig.forEach(function (ev, i) { if (evMatches(ev, c)) { gone[i] = true; mine.push(ev); } });
      if (c.op === 'add' || c.op === 'change') adds.push({ c: c, from: mine });
    });
    var list = orig.filter(function (ev, i) { return !gone[i]; });
    var removed = orig.length - list.length, added = 0;
    adds.forEach(function (a) {
      var c = a.c;
      c.days.forEach(function (d) {
        var src = null;
        for (var k = 0; k < a.from.length; k++) if (a.from[k] && a.from[k].dayOfWeek === d) { src = a.from[k]; break; }
        var bath = c.serviceType !== 'daycare' ? false : (c.bathing !== null ? c.bathing : !!(src && src.bathing === true));
        list.push({ id: typeof mkId === 'function' ? str(mkId()) : '', dayOfWeek: d, serviceType: c.serviceType,
                    category: c.serviceType === 'visit' ? c.category : '', startTime: c.start, endTime: c.end,
                    detail: src ? str(src.detail) : '', notes: src ? str(src.notes) : '', bathing: bath });
        added++;
      });
    });
    return { events: list, added: added, removed: removed, skipped: skipped };
  }

  /* 1行の要約（画面が使う。氏名は持たない） */
  function summary(cand) {
    var c = isObj(cand) ? cand : {};
    var op = c.op === 'add' ? '追加' : c.op === 'change' ? '変更' : c.op === 'stop' ? '中止' : '？';
    var sv = c.serviceType === 'daycare' ? '通所介護' + (c.bathing === true ? '（入浴あり）' : c.bathing === false ? '（入浴なし）' : '')
           : '訪問介護' + (c.category ? '（' + c.category + '）' : '');
    var parts = [op + '：' + sv];
    if (Array.isArray(c.days) && c.days.length) parts.push(c.days.map(function (d) { return DAYS[d] || ''; }).join('・'));
    if (c.start && c.end) parts.push(c.start + '〜' + c.end);
    if (c.count) parts.push('週' + c.count + '回');
    if (c.from) parts.push(+c.from.slice(5, 7) + '月' + (+c.from.slice(8, 10)) + '日から');
    return parts.join('　');
  }

  var api = { VERSION: VERSION, DAYS: DAYS, CATS: CATS, MAX_CANDS: MAX_CANDS,
    extract: extract, normCand: normCand, payload: payload, normPayload: normPayload,
    matchEvents: matchEvents, applyCands: applyCands, summary: summary };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MeetingPlanCalc = api;
})(typeof window !== 'undefined' ? window : this);
