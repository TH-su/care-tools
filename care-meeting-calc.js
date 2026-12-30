/* care-meeting-calc.js — サービス担当者会議の記録（担当者会議）の純関数（2026-10-23 新設・代表者の決定）
 *
 * NotebookLM が「◆欄名：」の印つきで出した議事録を、様式（サービス担当者会議の要点）の各欄へ振り分ける。
 * AI は呼ばない（決まった規則だけ）。画面（担当者会議のページ）と試験（check/unit/care_meeting_calc_test.js）が使う。
 *
 * 約束:
 *   1. 欄の区切りは、行の先頭の「◆」（◇ も可・前に Markdown の飾り # - * > があってもよい）と、知っている欄名だけ。
 *      本文の中の【CM】【施設】などの小見出しは区切りにしない
 *   2. 黙って捨てない。知らない欄名・もう出た欄名の印は、今の欄の本文のまま残して知らせる。最初の印より前の文章も知らせる
 *   3. 日付・時刻・回数・開催の理由は形を確かめ、読めない時は空にして知らせる（推測で埋めない）
 *   4. 利用者名は、開いている入居者と照らし合わせる。合わない・同じ名前の方が名簿に2人以上いる時は確定させない
 *   5. 上限を超える欄・出席者は切り詰めない（知らせて、保存の前に直してもらう）
 *   6. 個人情報を外へ送らない・保存しない（この部品は計算だけ）
 *   7. 印が1つも無い議事録は、よくある見出しから欄の候補を出すだけ（guess）。欄へ入れるのは人が選んだ候補だけ（guessApply）。
 *      候補にならなかった文も捨てずに返す（2026-11-13 代表者の指示）
 *   8. ほかの形の表（CSV・貼った表）からの取り込みは、読む・列の候補・1行の記録の形・行ごとの判定まで（imp*）。
 *      列の当ては人が決める。名簿の1名にだけ一致・開催日が読めて先の日付でない・上限に収まる・表の中で重ならない行だけを送る候補にする
 *      （2026-11-17 代表者の決定・細部は仮置き）
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-20';
  /* 様式の欄（並びは様式どおり）。max は1欄の上限の文字数（GAS の meeting.gs と同じ値）。optional は無くても知らせない欄 */
  var FIELDS = [
    { key: 'sourceName', label: '利用者名', max: 40 },
    { key: 'kind', label: '開催の理由', type: 'kind', optional: true },
    { key: 'author', label: '作成担当者', max: 40 },
    { key: 'createdDate', label: '作成年月日', max: 10, type: 'date' },
    { key: 'heldDate', label: '開催日', max: 10, type: 'date' },
    { key: 'place', label: '開催場所', max: 100 },
    { key: 'timeText', label: '開催時間', max: 40, type: 'time' },
    { key: 'count', label: '開催回数', max: 20, type: 'count' },
    { key: 'attendees', label: '出席者', type: 'attendees' },
    { key: 'items', label: '検討した項目', max: 2000 },
    { key: 'content', label: '検討内容', max: 5000 },
    { key: 'conclusion', label: '結論', max: 3000 },
    { key: 'issues', label: '残された課題', max: 2000 },
    { key: 'nextText', label: '次回の開催時期', max: 200 }
  ];
  /* 同じ欄の別の呼び方（NotebookLM の出力の揺れ・今の様式の見出し）。
     ★「場所」「時間」「次回」のような一語の呼び方は入れない（本文の中の「◆場所：…」を欄の区切りと取り違えるため） */
  var ALIASES = {
    '会議出席者': 'attendees', '出席者一覧': 'attendees',
    '作成日': 'createdDate', '開催年月日': 'heldDate', '会議日': 'heldDate',
    '検討項目': 'items',
    '開催理由': 'kind',
    '次回開催時期': 'nextText', '次回の開催予定': 'nextText', '次回開催予定': 'nextText'
  };
  /* 開催の理由（GAS の MEETING_KINDS と同じ・シートにもこの文字で残る） */
  var KINDS = ['新規', '認定の更新', '区分変更', '退院・退所', '状態の変化', 'その他'];
  /* ★「更新」だけでは認定の更新にしない（ケアプランの更新・目標の期間の更新と取り違えるため。「認定」の語を求める）。
     「要介護状態区分の変更」は区分変更と状態の変化の両方に当たる＝決めずに選んでもらう */
  var KIND_RULES = [
    ['区分変更', /区分変更|区変|区分の変更|介護度の変更/],
    ['退院・退所', /退院|退所/],
    ['認定の更新', /認定.{0,4}更新|更新認定/],
    ['新規', /新規|初回|入居時|利用開始|サービス開始/],
    ['状態の変化', /状態|変化|悪化|低下/],
    ['その他', /その他/]
  ];
  var ATTENDEE_MAX = 20;      // 保存できる人数（GAS と同じ）
  var ATTENDEE_LEN = 40;      // 所属（職種）・氏名の上限の文字数（GAS と同じ）
  var ATTENDEE_PRINT = 9;     // 様式の表に入る人数（3列×3段）。これより多い時は2段組みの表（左右2組×最大10段）にして、保存できる人数（20名）まで刷る
  var INPUT_MAX = 30000;      // 貼り付けを振り分ける上限の文字数（議事録の実測の最大より十分に大きい）

  function nfkc(s) { s = String(s == null ? '' : s); return s.normalize ? s.normalize('NFKC') : s; }
  function labelKey(s) { return nfkc(s).replace(/[\s（）()「」【】*_]/g, ''); }
  var BY_LABEL = {};
  FIELDS.forEach(function (f) { BY_LABEL[labelKey(f.label)] = f.key; });
  Object.keys(ALIASES).forEach(function (a) { BY_LABEL[labelKey(a)] = ALIASES[a]; });
  function fieldOf(key) { for (var i = 0; i < FIELDS.length; i++) if (FIELDS[i].key === key) return FIELDS[i]; return null; }

  /* ── 日付 ── 2026/10/23・2026-10-23・2026年10月23日・令和8年10月23日・R8.10.23（曜日のかっこは無視）→ 'YYYY-MM-DD'／読めなければ '' */
  function normDate(s) {
    var t = nfkc(s).replace(/[（(][^）)]*[）)]/g, '').replace(/\s+/g, '');
    if (!t) return '';
    var y, m, d, mm;
    if ((mm = /^(\d{4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/.exec(t))) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
    else if ((mm = /^(?:令和|R)(\d{1,2}|元)[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/i.exec(t))) { y = 2018 + (mm[1] === '元' ? 1 : +mm[1]); m = +mm[2]; d = +mm[3]; }
    else return '';
    if (m < 1 || m > 12 || d < 1 || d > 31) return '';
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
    return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  function ymdOk(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && normDate(s) === s; }
  /* ── 時刻 ── 14:00〜15:00・14時〜15時30分・14:00-15:00 → {start:'14:00', end:'15:00', text:'14:00〜15:00'}／読めなければ null */
  function hm(s) {
    var mm = /^(\d{1,2})(?:[:：時](\d{1,2})?分?)?$/.exec(s);
    if (!mm) return '';
    var h = +mm[1], mi = mm[2] === undefined || mm[2] === '' ? 0 : +mm[2];
    if (h > 23 || mi > 59) return '';
    return ('0' + h).slice(-2) + ':' + ('0' + mi).slice(-2);
  }
  function normTime(s) {
    var t = nfkc(s).replace(/\s+/g, '');
    if (!t) return null;
    var parts = t.split(/[〜~\-－ー～]|から/).filter(function (x) { return x !== ''; });
    if (parts.length < 1 || parts.length > 2) return null;
    var a = hm(parts[0]), b = parts.length === 2 ? hm(parts[1]) : '';
    if (!a || (parts.length === 2 && !b)) return null;
    if (b && b <= a) return null;
    return { start: a, end: b, text: b ? a + '〜' + b : a };
  }
  /* ── 回数 ── 3回目・第3回・3 → '3'／読めなければ '' */
  function normCount(s) {
    var t = nfkc(s).replace(/\s+/g, '');
    var mm = /^(?:第)?(\d{1,3})(?:回目?|回)?$/.exec(t);
    return mm && +mm[1] > 0 ? String(+mm[1]) : '';
  }
  /* ── 開催の理由 ── 決まりの6つの名前ならそのまま。ほかは言葉から1つに決まる時だけ当てはめる
     戻り値 {kind:'決まりの名前'|'', hits:[当てはまった名前]}（2つ以上に当てはまる時は決めずに '' を返す） */
  function normKind(s) {
    var t = nfkc(s).replace(/\s+/g, '').replace(/[／\/]/g, '・');
    if (!t) return { kind: '', hits: [] };
    for (var i = 0; i < KINDS.length; i++) if (t === KINDS[i]) return { kind: KINDS[i], hits: [KINDS[i]] };
    var hits = KIND_RULES.filter(function (r) { return r[1].test(t); }).map(function (r) { return r[0]; });
    return { kind: hits.length === 1 ? hits[0] : '', hits: hits };
  }
  /* ── 出席者 ── 1行に1人「所属（職種）／氏名」→ [{role, name}]。長い・多い時は切り詰めずに知らせる */
  function parseAttendees(text) {
    var out = [], warns = [];
    String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n').forEach(function (line) {
      var l = line.replace(/^\s*(?:[・\-\*●○◯]|\d{1,2}[.．)）])\s*/, '').trim();
      if (!l) return;
      var mm = /^(.*?)\s*[／\/｜|\t：:]\s*(.*)$/.exec(l), role = '', name = '';
      if (mm) { role = mm[1].trim(); name = mm[2].trim(); }
      else name = l;
      if (!name) { warns.push('出席者の行に氏名がありません（' + l.slice(0, 20) + '）'); return; }
      if (!role) warns.push('出席者「' + name.slice(0, 20) + '」の所属（職種）がありません');
      if (role.length > ATTENDEE_LEN || name.length > ATTENDEE_LEN)
        warns.push('出席者「' + name.slice(0, 20) + '」の所属（職種）か氏名が ' + ATTENDEE_LEN + ' 字を超えています。保存の前に短くしてください');
      out.push({ role: role, name: name });
    });
    if (out.length > ATTENDEE_MAX) warns.push('出席者が ' + out.length + ' 名あります。保存できるのは ' + ATTENDEE_MAX + ' 名までです。保存の前に減らしてください');
    return { list: out, warns: warns };
  }

  /* ── 印の行か ── 行の先頭の飾り（# > - + * __ と空白）を外して「◆」「◇」で始まれば、その後ろを返す。違えば null
     ★正規表現1本で飾りを繰り返して読むと、* が長く続く行で時間がかかるため、1つずつ外す */
  function markBody(line) {
    var s = String(line).replace(/^\s+/, ''), prev;
    for (var i = 0; i < 20 && s; i++) {
      prev = s; s = s.replace(/^(?:#{1,6}|>|[-+]|\*+|_{2,})\s*/, '');
      if (s === prev) break;
    }
    return s.charAt(0) === '◆' || s.charAt(0) === '◇' ? s.slice(1) : null;
  }
  /* ── 振り分け ── 印つきの文章 → {fields, attendees, warns, found, missing, unknown, preamble, raw, tooLong} */
  function parse(text) {
    var src = String(text == null ? '' : text);
    if (src.length > INPUT_MAX) {
      return { fields: {}, attendees: [], found: [], unknown: [], preamble: '', raw: {}, tooLong: true,
        missing: FIELDS.filter(function (f) { return !f.optional; }).map(function (f) { return f.key; }),
        warns: ['貼り付けた文章が ' + INPUT_MAX + ' 字を超えています（' + src.length + ' 字）。振り分けていません。1回の会議の分だけを貼ってください'] };
    }
    var lines = src.replace(/\r\n?/g, '\n').split('\n');
    var sections = [], cur = null, seen = {}, pre = [], unknown = [], warns = [];
    lines.forEach(function (line) {
      var body = markBody(line);
      if (body !== null) {
        var colon = body.search(/[：:]/), label = colon >= 0 ? body.slice(0, colon) : body, rest = colon >= 0 ? body.slice(colon + 1) : '';
        rest = rest.replace(/^\s*(?:\*\*|__)\s*/, '').trim();
        var key = BY_LABEL[labelKey(label)], name = labelKey(label).slice(0, 20);
        if (key && !seen[key]) { seen[key] = 1; cur = { key: key, lines: rest ? [rest] : [] }; sections.push(cur); return; }
        /* 知らない欄名・もう出た欄名の印は、区切りにせず今の欄の本文のまま残す（本文の「◆」の箇条書きを欄と取り違えない） */
        if (cur) {
          unknown.push({ label: name, in: cur.key });
          warns.push('「' + fieldOf(cur.key).label + '」の中に' + (key ? 'もう一度「' + fieldOf(key).label + '」' : '知らない印「' + name + '」') + 'の行があります（本文のまま残しました。確かめてください）');
        } else unknown.push({ label: name, in: '' });
      }
      if (cur) cur.lines.push(line); else pre.push(line);
    });
    var fields = {}, found = [];
    sections.forEach(function (s) {
      fields[s.key] = s.lines.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '');
      found.push(s.key);
    });
    var preamble = pre.join('\n').trim();
    if (preamble) warns.push('最初の「◆」より前に文章があります（どの欄にも入れていません）');
    if (!sections.length) warns.push('「◆欄名：」の印が見つかりません。NotebookLM の出力の形を確かめるか、手で欄に入れてください');

    /* 形を確かめる（読めない時は空にして知らせる・元の文字は raw に残す） */
    var raw = {};
    ['createdDate', 'heldDate'].forEach(function (k) {
      if (fields[k] === undefined) return;
      raw[k] = fields[k]; var d = normDate(fields[k]);
      if (!d && fields[k].trim()) warns.push('「' + fieldOf(k).label + '」の日付を読めません（' + fields[k].slice(0, 20) + '）');
      fields[k] = d;
    });
    if (fields.timeText !== undefined) {
      raw.timeText = fields.timeText; var tm = normTime(fields.timeText);
      if (!tm && fields.timeText.trim()) warns.push('「開催時間」を読めません（' + fields.timeText.slice(0, 20) + '）');
      fields.timeText = tm ? tm.text : '';
    }
    if (fields.count !== undefined) {
      raw.count = fields.count; var c = normCount(fields.count);
      if (!c && fields.count.trim()) warns.push('「開催回数」を読めません（' + fields.count.slice(0, 20) + '）');
      fields.count = c;
    }
    if (fields.kind !== undefined) {
      raw.kind = fields.kind; var kd = normKind(fields.kind);
      if (!kd.kind && fields.kind.trim())
        warns.push(kd.hits.length > 1 ? '「開催の理由」が2つ以上に当てはまります（' + kd.hits.join('・') + '）。画面で1つ選んでください'
          : '「開催の理由」を決まりの6つ（' + KINDS.join('・') + '）に当てはめられません（' + fields.kind.slice(0, 20) + '）。画面で選んでください');
      fields.kind = kd.kind;
    }
    var att = { list: [], warns: [] };
    if (fields.attendees !== undefined) { att = parseAttendees(fields.attendees); warns = warns.concat(att.warns); delete fields.attendees; }
    FIELDS.forEach(function (f) {
      if (f.max && typeof fields[f.key] === 'string' && fields[f.key].length > f.max)
        warns.push('「' + f.label + '」が ' + f.max + ' 字を超えています（' + fields[f.key].length + ' 字）。保存の前に短くしてください');
    });
    /* 入っていない欄＝印が無い・印はあるが中身が空（読めずに空にした欄も含む） */
    var missing = FIELDS.filter(function (f) {
      if (f.optional) return false;
      if (f.key === 'attendees') return !att.list.length;
      return !String(fields[f.key] == null ? '' : fields[f.key]).trim();
    }).map(function (f) { return f.key; });
    return { fields: fields, attendees: att.list, warns: warns, found: found, missing: missing, unknown: unknown, preamble: preamble, raw: raw, tooLong: false };
  }

  /* ── 利用者名の照らし合わせ ── 空白・全角半角・末尾の「様」「さん」「殿」を除いて比べる。
     roster（名簿の [{name}]）を渡すと、同じ名前の方が2人以上いる時は一致にしない（どちらの方か分からないため） */
  function nameKey(s) { return nfkc(s).replace(/[\s]/g, '').replace(/(様|さん|殿)$/, ''); }
  function residentMatch(textName, resident, roster) {
    var a = nameKey(textName), b = nameKey(resident && resident.name);
    if (!a) return { ok: false, reason: 'empty', dupes: 0 };
    if (!b) return { ok: false, reason: 'noResident', dupes: 0 };
    if (a !== b) return { ok: false, reason: 'mismatch', dupes: 0 };
    var dupes = Array.isArray(roster) ? roster.filter(function (r) { return r && nameKey(r.name) === a; }).length : 0;
    return dupes > 1 ? { ok: false, reason: 'dupe', dupes: dupes } : { ok: true, reason: '', dupes: dupes };
  }

  /* ── 保存できるか ── 下書きでも止める形の誤り（GAS も同じ条件で断る）。戻り値 {stop:'理由'|''} */
  function checkSave(rec) {
    rec = rec || {};
    for (var i = 0; i < FIELDS.length; i++) {
      var f = FIELDS[i], v = rec[f.key];
      if (f.max && typeof v === 'string' && v.length > f.max) return { stop: '「' + f.label + '」が ' + f.max + ' 字を超えています（' + v.length + ' 字）' };
    }
    if (rec.heldDate && !ymdOk(rec.heldDate)) return { stop: '開催日の形が違います（YYYY-MM-DD）' };
    if (rec.createdDate && !ymdOk(rec.createdDate)) return { stop: '作成年月日の形が違います（YYYY-MM-DD）' };
    if (rec.kind && KINDS.indexOf(rec.kind) < 0) return { stop: '開催の理由を選んでください' };
    var att = rec.attendees == null ? [] : rec.attendees;
    if (!Array.isArray(att)) return { stop: '出席者の形が違います' };
    if (att.length > ATTENDEE_MAX) return { stop: '出席者は ' + ATTENDEE_MAX + ' 名までです（' + att.length + ' 名）' };
    for (var j = 0; j < att.length; j++) {
      var a = att[j];
      if (!a || typeof a !== 'object' || Array.isArray(a)) return { stop: '出席者の形が違います' };
      if (String(a.role || '').trim().length > ATTENDEE_LEN || String(a.name || '').trim().length > ATTENDEE_LEN)
        return { stop: '出席者の所属（職種）・氏名は ' + ATTENDEE_LEN + ' 字までです' };
    }
    return { stop: '' };
  }
  /* ── 確定できるか ── rec: {heldDate, attendees[], items, content, conclusion, issues, ...}／ctx: {today, residentOk}
     ctx.residentOk は画面が residentMatch(rec.sourceName, 開いている方, 名簿).ok か「原本で確かめた」印（rec.nameChecked）で決める
     戻り値 {stop:'理由（あれば確定できない）', warns:[]} */
  function checkFinal(rec, ctx) {
    rec = rec || {}; ctx = ctx || {};
    var warns = [], stop = '', sv = checkSave(rec).stop;
    var att = Array.isArray(rec.attendees) ? rec.attendees.filter(function (a) { return a && String(a.name || '').trim(); }) : [];
    if (ctx.residentOk !== true) stop = '利用者名が、開いている方と一致しません。原本で確かめてください';
    else if (!ymdOk(rec.heldDate)) stop = '開催日を入れてください（YYYY-MM-DD）';
    else if (!ymdOk(ctx.today)) stop = '今日の日付が読めません（画面を開き直してください）';
    else if (String(rec.heldDate) > String(ctx.today)) stop = '開催日が今日より後です';
    else if (!att.length) stop = '出席者を1名以上入れてください';
    else if (!inqSplit(rec.items).rest.trim()) stop = '「検討した項目」が空です';   // 照会の回答の行（【照会】）だけの時は、紙の「検討した項目」が空になるので空と数える（2026-12-20）
    else if (!String(rec.content || '').trim()) stop = '「検討内容」が空です';
    else if (!String(rec.conclusion || '').trim()) stop = '「結論」が空です';
    else if (sv) stop = sv;
    if (!String(rec.issues || '').trim()) warns.push('「残された課題」が空です（無ければ「なし」と書いてください）');
    if (!String(rec.place || '').trim()) warns.push('「開催場所」が空です');
    if (!rec.kind) warns.push('「開催の理由」が選ばれていません');
    if (rec.createdDate && rec.heldDate && String(rec.createdDate) < String(rec.heldDate)) warns.push('作成年月日が開催日より前です');
    return { stop: stop, warns: warns };
  }

  /* ── 日付の計算 ── */
  function ymd(d) { return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2); }
  function parseYmd(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').slice(0, 10)); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; }
  function addDays(s, n) { var d = parseYmd(s); return d ? ymd(new Date(d.getTime() + n * 86400000)) : ''; }
  function addMonths(s, n) {
    var d = parseYmd(s); if (!d) return '';
    var y = d.getUTCFullYear(), m = d.getUTCMonth() + n, day = d.getUTCDate();
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return ymd(new Date(Date.UTC(y, m, Math.min(day, last))));
  }
  function daysBetween(a, b) { var x = parseYmd(a), y = parseYmd(b); return x && y ? Math.round((y - x) / 86400000) : null; }
  /* 今日（日本時間）の YYYY-MM-DD。now（ミリ秒）を渡すとその時点で数える（試験用） */
  function todayJST(now) { var t = typeof now === 'number' ? now : Date.now(); return ymd(new Date(t + 9 * 3600000)); }
  /* 時刻（ISO の文字）→ 日本時間の日付。読めなければ '' */
  function jstDate(ts) { var t = Date.parse(String(ts || '')); return isNaN(t) ? '' : todayJST(t); }

  function heldList(meetings) {
    return (meetings || []).filter(function (m) { return m && !m.deleted && m.status === 'final' && parseYmd(m.heldDate); })
      .map(function (m) { return String(m.heldDate).slice(0, 10); }).sort();
  }
  function lastHeld(meetings) { var h = heldList(meetings); return h.length ? h[h.length - 1] : ''; }
  /* 入院の記録（stateLog）から、今の入院の状態・入院した日・退院した日を読む（新しい順に限らず ts で並べ直す） */
  function hospitalState(stateLog) {
    var log = (Array.isArray(stateLog) ? stateLog : []).filter(function (e) { return e && e.field === 'hospitalized' && jstDate(e.ts) && typeof e.val === 'boolean'; })
      .slice().sort(function (a, b) { return Date.parse(b.ts) - Date.parse(a.ts); });
    if (!log.length) return { known: false, inHospital: false, admitted: '', discharged: '' };
    if (log[0].val === true) return { known: true, inHospital: true, admitted: jstDate(log[0].ts), discharged: '' };
    var adm = '';
    for (var i = 1; i < log.length; i++) if (log[i].val === true) { adm = jstDate(log[i].ts); break; }
    return { known: true, inHospital: false, admitted: adm, discharged: jstDate(log[0].ts) };
  }
  /* 介護度の履歴（careLevelHistory）から、いちばん新しい区分変更を記録した日 */
  function lastCareChange(hist) {
    var out = '';
    (Array.isArray(hist) ? hist : []).forEach(function (h) {
      if (!h || !/区分変更/.test(String(h.note || ''))) return;
      var d = parseYmd(h.changedAt) ? String(h.changedAt).slice(0, 10) : '';
      if (d > out) out = d;
    });
    return out;
  }

  /* ── 期限の知らせ ── 入居者1人ぶん
     in: {today, meetings:[{heldDate, status, deleted}], careCertStart, careCertEnd, stateLog, hospitalized, careLevelHistory,
          cfg:{certSoonDays, certLeadDays, intervalMonths, intervalSoonDays}}
     数えるのは確定した会議だけ（下書き・取り消しは数えない）。どの理由の会議でも数える（臨時の会議でも6か月の数え直しになる）
     戻り値 [{kind, level:'high'|'mid'|'info', text, reason}]（high・mid・info の順）。reason は「臨時の会議を記録」で選ぶ開催の理由 */
  function dueAlerts(input) {
    input = input || {};
    var cfg = input.cfg || {}, soon = cfg.certSoonDays > 0 ? cfg.certSoonDays : 60, lead = cfg.certLeadDays > 0 ? cfg.certLeadDays : 30,
        months = cfg.intervalMonths > 0 ? cfg.intervalMonths : 6, isoon = cfg.intervalSoonDays > 0 ? cfg.intervalSoonDays : 30;
    var today = String(input.today || ''), out = [];
    if (!ymdOk(today)) return out;
    var held = heldList(input.meetings), last = held.length ? held[held.length - 1] : '';
    var after = function (d) { return held.some(function (h) { return h >= d; }); };
    var start = parseYmd(input.careCertStart) ? String(input.careCertStart).slice(0, 10) : '';
    var end = parseYmd(input.careCertEnd) ? String(input.careCertEnd).slice(0, 10) : '';
    var hs = hospitalState(input.stateLog);
    var inHospital = typeof input.hospitalized === 'boolean' ? input.hospitalized : hs.inHospital;
    if (!last) out.push({ kind: 'none', level: 'mid', text: '担当者会議の記録がありません', reason: '' });
    /* 認定の始まり: 始まりの lead 日前から数えて、会議が無ければ知らせる（始まる前は「間もなく」） */
    if (start) {
      var from = addDays(start, -lead);
      if (today >= from && !after(from)) {
        out.push(start <= today
          ? { kind: 'certStart', level: 'high', reason: '認定の更新', text: '今の認定期間（' + start + ' から）の担当者会議の記録がありません（始まりの ' + lead + ' 日前から数えています）' }
          : { kind: 'certStart', level: 'mid', reason: '認定の更新', text: '認定期間が ' + start + ' から始まります。担当者会議の時期です（' + from + ' から数えています）' });
      }
    }
    if (end) {
      /* 知らせは終わりの soon 日前から出すが、更新の会議として数えるのは次の認定の始まり（終わりの翌日）の lead 日前から（始まり側と同じ範囲） */
      var left = daysBetween(today, end), efrom = addDays(end, 1 - lead);
      if (left < 0) out.push({ kind: 'certEnded', level: 'high', reason: '', text: '認定期間が ' + end + ' で終わっています（認定の記録が新しくなっているか確かめてください）' });
      else if (left <= soon && !after(efrom))
        out.push({ kind: 'certEnd', level: left <= 30 ? 'high' : 'mid', reason: '認定の更新', text: '認定期間の終わり（' + end + '・あと ' + left + ' 日）が近づいています。更新の担当者会議の時期です' });
    }
    /* 区分変更: 記録した日の lead 日前から後に会議が無ければ知らせる（変更の前に開くこともあるため） */
    var cc = lastCareChange(input.careLevelHistory);
    if (cc && cc <= today && !after(addDays(cc, -lead)))
      out.push({ kind: 'careChange', level: 'high', reason: '区分変更', text: '区分変更（' + cc + ' に記録）の前後に、担当者会議の記録がありません' });
    /* 入院中は6か月の知らせを止めて、退院したら会議を、と出す。退院した後は、入院した日から後に会議が無ければ知らせる */
    if (inHospital) out.push({ kind: 'inHospital', level: 'info', reason: '', text: '入院中です（退院したら担当者会議を開いてください）' });
    /* 入院した日が分からない（記録が退院だけ）時は出さない（入院の記録の前の押し直しなどで、会議の要らない退院を知らせない） */
    else if (hs.discharged && hs.admitted && hs.discharged <= today && !after(hs.admitted))
      out.push({ kind: 'discharge', level: 'high', reason: '退院・退所', text: '退院（' + hs.discharged + '）の後の担当者会議の記録がありません' });
    if (last && !inHospital) {
      var due = addMonths(last, months), dleft = daysBetween(today, due);
      if (dleft < 0) out.push({ kind: 'interval', level: 'high', reason: '', text: '前回（' + last + '）から ' + months + ' か月を過ぎています（目安 ' + due + '）' });
      else if (dleft === 0) out.push({ kind: 'interval', level: 'high', reason: '', text: '前回（' + last + '）から今日で ' + months + ' か月です' });
      else if (dleft <= isoon) out.push({ kind: 'interval', level: 'mid', reason: '', text: '前回（' + last + '）から、間もなく ' + months + ' か月です（目安 ' + due + '・あと ' + dleft + ' 日）' });
    }
    var rank = { high: 0, mid: 1, info: 2 };
    return out.map(function (a, i) { a._i = i; return a; })
      .sort(function (a, b) { return rank[a.level] - rank[b.level] || a._i - b._i; })
      .map(function (a) { delete a._i; return a; });
  }

  /* ── メニューの札の件数（2026-11-13 代表者の決定・台帳 CM-02・仮置き） ──
     入居者を選ぶ画面の材料（共有名簿＋最終開催日の要約）だけで数える。数えるのは「前回から6か月」の知らせ（dueAlerts の interval）だけで、
     認定の更新・区分変更・退院の後・記録なしは数えない（1人ずつの記録を読まないため）。
     in: residents [{masterId, active, hospitalized}]（在籍している方だけ数える）・summary {masterId:{lastHeld}}・today 'YYYY-MM-DD'
     戻り値 {v:1, at:today, cm:true, overdue:n, soon:n}（overdue＝過ぎた・今日で6か月、soon＝30日以内）。件数と日付だけで、氏名・番号は入れない。
     today が日付でない・名簿や要約の形が違う時は null（書かない） */
  /* 2026-12-09 本人指示: certs（{masterId:{careCertStart, careCertEnd}}・入居者マスタの一覧から認定期間だけを取ったもの）を渡した時は、
     次回の候補日（nextCandidates の next・認定の更新と前回から6か月。退院の予定は1人ずつの画面でしか分からないので数えない）が
     過ぎた人数 cOver と、今日から30日以内の人数 cSoon と印 cand:true を足す（入院中の方は認定の更新だけ）。certs が無い・形が違う時は今までどおり */
  /* 2026-12-09 本人指示: certs の1人分に careChange（区分変更を記録したいちばん新しい日・新しい保存先の認定期間の口だけが返す）がある時は、
     区分変更の候補日も数える（nextCandidates に介護度の履歴の形で渡す）。日付の形でない・無い時は今までどおり */
  /* 日付の確かめは開いた画面の lastCareChange と同じ parseYmd（形だけ）にそろえる（実在しない日でも選ぶ画面と開いた画面で候補日を同じにする・反証レビュー 2026-12-09） */
  function cnt(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v && v < 10000; }
  function changeHist(d) {
    return typeof d === 'string' && d.length === 10 && parseYmd(d) ? [{ note: '区分変更', changedAt: d }] : undefined;
  }
  /* 2026-12-12 本人指示: late（lateSummary の {n, reasoned}・期限を過ぎて確定した記録の無い方の数とそのうち理由を記録した方の数）を渡した時は、
     late と lateR を足す（メニューの赤の札）。形が違う・渡さない時は足さない（前の控えと同じ） */
  /* 2026-12-15 本人指示: refl（reflectSummary の {n, reasoned}・反映されていないサービスの変更の数と理由を残した数）を渡した時は、
     refl と reflR を足す（メニューの担当者会議の札）。形が違う・渡さない時は足さない（前の控えと同じ） */
  /* 2026-12-20 本人指示: inq（inqSummary の {n}・回答の期限を過ぎても届いていない照会の数）を渡した時は inq を足す（メニューの管理者の札）。
     形が違う・渡さない時は足さない（前の控えと同じ） */
  function menuDueSummary(residents, summary, today, certs, late, refl, inq) {
    if (!ymdOk(today) || !Array.isArray(residents) || !summary || typeof summary !== 'object') return null;
    var overdue = 0, soon = 0, useC = !!(certs && typeof certs === 'object' && !Array.isArray(certs)), cOver = 0, cSoon = 0;
    residents.forEach(function (r) {
      if (!r || r.active === false || r.masterId == null) return;
      var id = String(r.masterId), s = Object.prototype.hasOwnProperty.call(summary, id) ? summary[id] : null;
      var last = s && ymdOk(String(s.lastHeld || '').slice(0, 10)) ? String(s.lastHeld).slice(0, 10) : '';
      if (useC) {
        var c = Object.prototype.hasOwnProperty.call(certs, id) && certs[id] && typeof certs[id] === 'object' ? certs[id] : {};
        var nx = nextCandidates({ today: today, lastHeld: last, careCertStart: c.careCertStart, careCertEnd: c.careCertEnd,
          careLevelHistory: changeHist(c.careChange), hospitalized: r.hospitalized === true, certApps: c.apps, certTodo: c.todo }).next;
        if (nx && nx.left != null) { if (nx.left < 0) cOver++; else if (nx.left <= 30) cSoon++; }
      }
      if (!last) return;
      dueAlerts({ today: today, meetings: [{ heldDate: last, status: 'final' }], hospitalized: r.hospitalized === true })
        .forEach(function (a) {
          if (a.kind !== 'interval') return;
          if (a.level === 'high') overdue++;
          else if (a.level === 'mid') soon++;
        });
    });
    var o = { v: 1, at: today, cm: true, overdue: overdue, soon: soon };
    if (useC) { o.cand = true; o.cOver = cOver; o.cSoon = cSoon; }
    if (late && typeof late === 'object' && cnt(late.n) && cnt(late.reasoned) && late.reasoned <= late.n) { o.late = late.n; o.lateR = late.reasoned; }
    if (refl && typeof refl === 'object' && cnt(refl.n) && cnt(refl.reasoned)) { o.refl = refl.n; o.reflR = refl.reasoned; }
    if (inq && typeof inq === 'object' && cnt(inq.n)) o.inq = inq.n;
    return o;
  }

  /* ── 次回の担当者会議の候補日（2026-12-09 本人指示・候補日の決め方は仮置き） ──
     in: {today, lastHeld 'YYYY-MM-DD'（または meetings）, careCertStart, careCertEnd, hospitalized, stateLog, careLevelHistory, dischargePlan 'YYYY-MM-DD', cfg}
     出すのは3つの理由ごとに1つまで（dueAlerts と同じ cfg の値・同じ「その日から後に確定した会議があれば済み」の数え方）:
       cert      認定の更新。新しい認定期間の始まり R（careCertStart が今日より後ならそれ、無ければ careCertEnd の翌日）の前日を候補日にする。
                 R の lead 日前から後に確定した会議があれば出さない。今の認定期間（careCertStart が今日以前）にまだ会議が無い時は、その始まりの前日（過ぎた日）を出す
       interval  前回の開催日から months か月（入院中は出さない）
       discharge 退院。入院中で退院の予定日が入っている時はその日、入院中で予定日が無い時は日付なし（date ''）で知らせだけ。
                 退院した後（stateLog）で、入院した日から後に会議が無い時は退院した日（過ぎた日）
     戻り値 {list:[{kind, reason（開催の理由・KINDS の値）, label, date, left（今日からの日数・date が無い時は null）}], next（日付のある候補のいちばん早い1つ・無ければ null）}
     list は日付の早い順（日付なしは最後）。today が日付でない時は {list:[], next:null}
     2026-12-30 本人指示: 認定の申請の記録（入居者マスタの「認定の申請」・共通 DB 統合 0278 の res_cert_app_meet → certAppsMap の1人分）を渡した時だけ、次を足す。
       certApps [{kind 'renew'|'change', applied, result, start, inHist}]・certTodo（更新の申請がまだ）。渡さない・形が違う時は前と同じ結果
       ・区分変更の結果が届き、まだ認定期間の履歴に入っていない時は、結果が届いた日を区分変更の日として候補に出す（履歴に入った後は履歴の記録を読む）
       ・区分変更を申請中（結果がまだ）の時は、日付なしの知らせを出す
       ・認定の更新の候補（次の認定期間）の注記に「結果が届いています」「更新を申請中」「更新の申請がまだ」を足す（日付は変えない） */
  var CAND_LABEL = { cert: '認定の更新', change: '区分変更', interval: '前回から6か月', discharge: '退院' };
  /* 認定の申請の記録（1人分）の形を確かめる。形の違う行は捨てる（番号と日付と決まった語だけ・氏名は持たない） */
  function certAppsOf(list) {
    return (Array.isArray(list) ? list : []).filter(function (a) {
      return !!a && typeof a === 'object' && (a.kind === 'renew' || a.kind === 'change') && ymdOk(String(a.applied || '')) && (!a.result || ymdOk(String(a.result)));
    }).map(function (a) { return { kind: a.kind, applied: String(a.applied), result: a.result ? String(a.result) : '', inHist: a.inHist === true }; });
  }
  /* 共通 DB の答え（統合 0278 の res_cert_app_meet）→ 番号ごとの {apps, todo}。読めない・形が違う時は null */
  function certAppsMap(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1 || !Array.isArray(d.rows) || !Array.isArray(d.todo)) return null;
    var m = {};
    function at(id) { if (!Object.prototype.hasOwnProperty.call(m, id)) m[id] = { apps: [], todo: false }; return m[id]; }
    d.rows.forEach(function (r) {
      if (!r || typeof r !== 'object' || typeof r.rid !== 'string' || !r.rid) return;
      var one = certAppsOf([r]);
      if (one.length) at(r.rid).apps.push(one[0]);
    });
    d.todo.forEach(function (id) { if (typeof id === 'string' && id) at(id).todo = true; });
    return m;
  }
  function nextCandidates(input) {
    input = input || {};
    var empty = { list: [], next: null };
    var cfg = input.cfg || {}, lead = cfg.certLeadDays > 0 ? cfg.certLeadDays : 30, months = cfg.intervalMonths > 0 ? cfg.intervalMonths : 6;
    var today = String(input.today || '');
    if (!ymdOk(today)) return empty;
    var held = Array.isArray(input.meetings) ? heldList(input.meetings) : (ymdOk(String(input.lastHeld || '').slice(0, 10)) ? [String(input.lastHeld).slice(0, 10)] : []);
    var last = held.length ? held[held.length - 1] : '';
    var after = function (d) { return held.some(function (h) { return h >= d; }); };
    var start = ymdOk(String(input.careCertStart || '').slice(0, 10)) ? String(input.careCertStart).slice(0, 10) : '';
    var end = ymdOk(String(input.careCertEnd || '').slice(0, 10)) ? String(input.careCertEnd).slice(0, 10) : '';
    var hs = hospitalState(input.stateLog);
    var inHospital = typeof input.hospitalized === 'boolean' ? input.hospitalized : hs.inHospital;
    var out = [];
    /* 区分変更: 画面の期限の知らせ（dueAlerts の careChange）と同じ条件の時は、今の認定期間の始まりを「認定の更新」と呼ばず「区分変更」として出す（反証レビュー 2026-12-09） */
    var cc = lastCareChange(input.careLevelHistory), ccApp = false;
    var apps = certAppsOf(input.certApps), chOpen = false, rnOpen = false, rnRes = false;
    apps.forEach(function (a) {
      if (a.kind === 'change') {
        if (!a.result) chOpen = true;
        else if (!a.inHist && a.result <= today && a.result > cc) { cc = a.result; ccApp = true; }
      } else if (!a.result) rnOpen = true;
      else if (!a.inHist) rnRes = true;
    });
    var ccDue = !!(cc && cc <= today && !after(addDays(cc, -lead)));
    var add = function (kind, reason, date, note) {
      out.push({ kind: kind, reason: reason, label: CAND_LABEL[kind] + (note ? '（' + note + '）' : ''), date: date, left: date ? daysBetween(today, date) : null });
    };
    /* 認定の更新: 今の認定期間にまだ会議が無い（始まりの lead 日前から後に無い）時はその始まりの前日、
       そうでなければ次の認定期間の始まりの前日（終わりの日） */
    var rs = [];
    if (start) rs.push(start);
    if (end && (!start || addDays(end, 1) > start)) rs.push(addDays(end, 1));
    if (ccDue) add('change', '区分変更', cc, cc + (ccApp ? ' に結果が届いた' : ' に記録'));
    else if (chOpen) add('change', '区分変更', '', '申請中・結果が届くと候補日を出します');
    for (var i = 0; i < rs.length; i++) {
      var R = rs[i];
      if (ccDue && !ccApp && R === start) continue;
      if (after(addDays(R, -lead))) continue;
      /* 今の認定期間の始まり（今日以前）で、次の認定期間がある時は、次の方を先に見ない（過ぎた方を出す） */
      var nextTerm = !!end && R === addDays(end, 1);
      add('cert', '認定の更新', addDays(R, -1), R + ' から' + (!nextTerm ? '' : rnRes ? '・結果が届いています' : rnOpen ? '・更新を申請中' : input.certTodo === true ? '・更新の申請がまだ' : ''));
      break;
    }
    if (last && !inHospital) add('interval', '', addMonths(last, months), '前回 ' + last);
    if (inHospital) {
      var dp = ymdOk(String(input.dischargePlan || '')) ? String(input.dischargePlan) : '';
      add('discharge', '退院・退所', dp, dp ? '予定日' : '予定日を入れると候補日を出します');
    } else if (hs.discharged && hs.admitted && hs.discharged <= today && !after(hs.admitted)) {
      add('discharge', '退院・退所', hs.discharged, '退院した日');
    }
    out.sort(function (a, b) {
      if (!a.date || !b.date) return a.date ? -1 : b.date ? 1 : 0;
      return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    });
    var next = null;
    for (var j = 0; j < out.length; j++) if (out[j].date) { next = out[j]; break; }
    return { list: out, next: next };
  }

  /* ── 期限を過ぎた会議と月ごとの「期限内に開いた割合」（2026-12-12 本人指示・理由の語・数え方の細部は仮置き） ──
     材料の1人分（共通 DB 統合 0203 の cm_due_list の1行・氏名は持たない）:
       {id, active, hospitalized, careCertStart, careCertEnd, careChange, certStarts:[日付], stateLog:[{field,ts,val}], held:[確定した開催日]}
     遅れの記録（cm_late_list の1行）: {id, kind, due, reason, alt, altDate}。鍵は「番号|根拠|期限の日」
     ★氏名・本文は扱わない（数と日付と決まった語だけ）。外部の AI へは送らない */
  var LATE_REASONS = [
    { code: 'hospital', label: '入院中' },
    { code: 'family', label: 'ご家族の都合' },
    { code: 'inquiry', label: '照会で代えた' },
    { code: 'health', label: 'ご本人の体調' },
    { code: 'schedule', label: '関係者の日程が合わない' },
    { code: 'other', label: 'その他' }
  ];
  var LATE_KINDS = ['cert', 'change', 'interval', 'discharge'];
  function lateReasonLabel(code) { for (var i = 0; i < LATE_REASONS.length; i++) if (LATE_REASONS[i].code === code) return LATE_REASONS[i].label; return ''; }
  function lateKey(id, kind, due) { return String(id) + '|' + String(kind) + '|' + String(due); }
  /* 遅れの記録の一覧（cm_late_list の rows）を鍵の表にする。形の違う行は捨てる */
  function lateMap(rows) {
    var m = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || (typeof r.id !== 'string' && typeof r.id !== 'number')) return;
      if (LATE_KINDS.indexOf(r.kind) < 0 || !ymdOk(String(r.due || '')) || !lateReasonLabel(r.reason)) return;
      var alt = r.alt === 'inquiry' && ymdOk(String(r.altDate || '')) ? 'inquiry' : '';
      if (r.reason === 'inquiry' && !alt) return;
      m[lateKey(r.id, r.kind, r.due)] = { reason: r.reason, alt: alt, altDate: alt ? String(r.altDate) : '' };
    });
    return m;
  }
  function dueRowOk(r) { return !!(r && typeof r === 'object' && (typeof r.id === 'string' || typeof r.id === 'number')); }
  function dueHeld(r) {
    var seen = {};
    return (Array.isArray(r.held) ? r.held : []).filter(function (d) {
      if (typeof d !== 'string' || !ymdOk(d) || seen[d]) return false; seen[d] = true; return true;
    }).sort();
  }
  /* 1人分の期限を過ぎた根拠（次回の候補日 nextCandidates と同じ数え方・日付があり今日より前の候補だけ） */
  function overdueOf(r, today, cfg) {
    if (!dueRowOk(r) || !ymdOk(today)) return [];
    var nx = nextCandidates({ today: today, meetings: dueHeld(r).map(function (d) { return { heldDate: d, status: 'final' }; }),
      careCertStart: r.careCertStart, careCertEnd: r.careCertEnd, careLevelHistory: changeHist(r.careChange),
      stateLog: r.stateLog, hospitalized: typeof r.hospitalized === 'boolean' ? r.hospitalized : undefined, cfg: cfg });
    var chStart = changeStarts(r);
    /* 区分変更の行の始まりは認定の更新に数えない（月ごとの表 dueEvents とそろえる・反証レビュー 2026-12-12） */
    return nx.list.filter(function (c) { return c.date && c.left != null && c.left < 0 && !(c.kind === 'cert' && chStart[addDays(c.date, 1)]); })
      .map(function (c) { return { kind: c.kind, label: c.label, date: c.date, left: c.left }; });
  }
  /* 区分変更の行の期間の始まり（cm_due_list の changes の start）の集まり */
  function changeStarts(r) {
    var m = {};
    (r && Array.isArray(r.changes) ? r.changes : []).forEach(function (c) {
      if (c && typeof c.at === 'string' && ymdOk(c.at) && typeof c.start === 'string' && ymdOk(c.start)) m[c.start] = true;
    });
    return m;
  }
  /* 札と一覧の数: 在籍している方のうち、期限を過ぎた根拠が1つでもある方の数 n。
     そのうち過ぎた根拠の全部に理由を記録した方 reasoned・照会で代えた（照会の日あり）根拠がある方 inquiry。
     list は方ごとの {id, items:[{kind, label, date, left, rec}]}（期限の古い順）。rows の形が違う時は null */
  function lateSummary(rows, lateRows, today, cfg) {
    if (!Array.isArray(rows) || !ymdOk(today)) return null;
    var lm = lateMap(lateRows), list = [], reasoned = 0, inquiry = 0;
    rows.forEach(function (r) {
      if (!dueRowOk(r) || r.active === false) return;
      var items = overdueOf(r, today, cfg);
      if (!items.length) return;
      items.forEach(function (it) { it.rec = lm[lateKey(r.id, it.kind, it.date)] || null; });
      items.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      if (items.every(function (it) { return !!it.rec; })) reasoned++;
      if (items.some(function (it) { return it.rec && it.rec.alt === 'inquiry'; })) inquiry++;
      list.push({ id: String(r.id), items: items });
    });
    list.sort(function (a, b) { return a.items[0].date < b.items[0].date ? -1 : a.items[0].date > b.items[0].date ? 1 : 0; });
    return { n: list.length, reasoned: reasoned, inquiry: inquiry, list: list };
  }
  /* 入院の期間（stateLog の入院 true→退院 false の組・終わりの無い入院は今日まで）。
     読み方は hospitalState とそろえる: 入院の印が続いた時はいちばん新しい入院の日、退院の印が続いた時はいちばん新しい退院の日（押し直しで期限の日が分かれないように・反証レビュー 2026-12-12） */
  function hospPeriods(stateLog, today) {
    var log = (Array.isArray(stateLog) ? stateLog : []).filter(function (e) { return e && e.field === 'hospitalized' && jstDate(e.ts) && typeof e.val === 'boolean'; })
      .slice().sort(function (a, b) { return Date.parse(a.ts) - Date.parse(b.ts); });
    var out = [], open = '', last = null;
    log.forEach(function (e) {
      var d = jstDate(e.ts);
      if (e.val === true) open = d;
      else if (open) { last = { from: open, to: d }; out.push(last); open = ''; }
      else if (last) last.to = d;
    });
    if (open) out.push({ from: open, to: today, open: true });
    return out;
  }
  /* 1人分の過去の期限（期限の日が今日まで）と、期限内に開いたか。
     interval  確定した会議ごとに、その日から months か月。次の確定した会議が期限までにあれば ontime・後なら late・まだ無ければ open
               （入院の期間の中に来た期限も数える。期限を過ぎた方の一覧＝nextCandidates が退院の後に過ぎた期限として出すのとそろえる）
     cert      認定期間の始まり R（今の始まり・今の終わりの翌日・介護度の履歴に書いた区分変更でない始まり）の前日が期限。R の lead 日前から後の
               いちばん早い確定した会議で判定。区分変更の行の始まりは数えない。今の始まりは、nextCandidates が区分変更として出す時
               （区分変更を記録した日の lead 日前から後に会議が無い）と、区分変更を記録した日が今の始まりの lead 日前から後にある時は区分変更として数える
     change    区分変更の行ごとに、記録した日が期限（記録した日の lead 日前から後のいちばん早い会議で判定）
     discharge 入院から退院の組ごとに、退院した日が期限（入院した日から後のいちばん早い会議で判定）
     ★その方の最初の確定した会議より前の期限は数えない（入居より前の認定・入院の分を数えないため・仮置き）
     ★退去した方は、退去した日（leftDate）より後の期限を数えない。日付の無い退去した方（active が false）は最後の確定した会議より後の期限を数えない
     ★記録に残っている分だけ（認定期間は介護度の履歴に書いた分・入院の記録は残っている分）
     戻り値 [{kind, due, status:'ontime'|'late'|'open', held}] */
  function dueEvents(r, today, cfg) {
    if (!dueRowOk(r) || !ymdOk(today)) return [];
    cfg = cfg || {};
    var lead = cfg.certLeadDays > 0 ? cfg.certLeadDays : 30, months = cfg.intervalMonths > 0 ? cfg.intervalMonths : 6;
    var held = dueHeld(r), first = held[0] || '', out = [];
    if (!first) return out;
    /* 退去した日は退去した方（active が false）の時だけ使う（在籍のまま残った古い退去日では止めない・名簿の読み方とそろえる） */
    var leftD = r.active === false && typeof r.leftDate === 'string' && ymdOk(r.leftDate) ? r.leftDate : '';
    var stop = leftD || (r.active === false ? held[held.length - 1] : '');
    var firstFrom = function (d) { for (var i = 0; i < held.length; i++) if (held[i] >= d) return held[i]; return ''; };
    var push = function (kind, due, from) {
      if (!due || due > today || due < first || (stop && due > stop)) return;
      var x = firstFrom(from);
      out.push({ kind: kind, due: due, status: x && x <= due ? 'ontime' : x ? 'late' : 'open', held: x });
    };
    var hp = hospPeriods(r.stateLog, today);
    var inHosp = typeof r.hospitalized === 'boolean' ? r.hospitalized : hospitalState(r.stateLog).inHospital;
    held.forEach(function (h, i) {
      var due = addMonths(h, months);
      if (!due || due > today || (stop && due > stop)) return;
      var nx = held[i + 1] || '';
      if (!nx && inHosp) return;   // 今も入院中の方の、まだ開いていない6か月は数えない（一覧＝nextCandidates が入院中は6か月を出さないのとそろえる）
      out.push({ kind: 'interval', due: due, status: nx && nx <= due ? 'ontime' : nx ? 'late' : 'open', held: nx });
    });
    var start = ymdOk(String(r.careCertStart || '').slice(0, 10)) ? String(r.careCertStart).slice(0, 10) : '';
    var end = ymdOk(String(r.careCertEnd || '').slice(0, 10)) ? String(r.careCertEnd).slice(0, 10) : '';
    var cc = typeof r.careChange === 'string' && ymdOk(r.careChange) ? r.careChange : '';
    var chs = {}, chStart = changeStarts(r), newForm = Array.isArray(r.changes);
    (newForm ? r.changes : []).forEach(function (c) {
      if (c && typeof c.at === 'string' && ymdOk(c.at)) chs[c.at] = true;
    });
    if (cc) chs[cc] = true;
    var ccDue = !!(cc && cc <= today && !held.some(function (h) { return h >= addDays(cc, -lead); }));
    var rs = {};
    (Array.isArray(r.certStarts) ? r.certStarts : []).forEach(function (d) { if (typeof d === 'string' && ymdOk(d)) rs[d] = true; });
    if (start) rs[start] = true;
    if (end) rs[addDays(end, 1)] = true;
    Object.keys(rs).sort().forEach(function (R) {
      if (chStart[R]) return;
      /* 今の始まりは、一覧が区分変更として出す時（ccDue）は区分変更として数える。changes の無い古い形の答えだけ、記録した日が始まりの lead 日前から後かでも見る */
      if (cc && R === start && (ccDue || (!newForm && cc >= addDays(R, -lead)))) return;
      push('cert', addDays(R, -1), addDays(R, -lead));
    });
    Object.keys(chs).sort().forEach(function (c) { push('change', c, addDays(c, -lead)); });
    hp.forEach(function (p) { if (!p.open) push('discharge', p.to, p.from); });
    return out.sort(function (a, b) { return a.due < b.due ? -1 : a.due > b.due ? 1 : 0; });
  }
  /* 月ごとの「期限内に開いた割合」。期限の日の月で数える（退去した方も、退去した日までの期限は数える・dueEvents）。
     今月を含めて months か月（既定 12）を新しい順に返す: [{ym:'YYYY-MM', total, ontime, late, open, inquiry, rate}]
     rate は ontime/total の百分率（小数を切り捨て・total が0なら null）。inquiry は期限内に開けなかった期限のうち、照会で代えた（照会の日あり）と記録した数（ontime には足さない） */
  function monthlyOnTime(rows, lateRows, today, months, cfg) {
    if (!Array.isArray(rows) || !ymdOk(today)) return null;
    var n = months > 0 ? Math.min(Math.floor(months), 36) : 12, lm = lateMap(lateRows), by = {}, keys = [];
    var y = +today.slice(0, 4), m = +today.slice(5, 7);
    for (var i = 0; i < n; i++) {
      var ym = y + '-' + ('0' + m).slice(-2);
      keys.push(ym); by[ym] = { ym: ym, total: 0, ontime: 0, late: 0, open: 0, inquiry: 0, rate: null };
      if (--m < 1) { m = 12; y--; }
    }
    rows.forEach(function (r) {
      dueEvents(r, today, cfg).forEach(function (e) {
        var b = by[e.due.slice(0, 7)];
        if (!b) return;
        b.total++; b[e.status]++;
        if (e.status !== 'ontime') { var rec = lm[lateKey(r.id, e.kind, e.due)]; if (rec && rec.alt === 'inquiry') b.inquiry++; }
      });
    });
    return keys.map(function (k) { var b = by[k]; if (b.total) b.rate = Math.floor(b.ontime * 100 / b.total); return b; });
  }

  /* 期限内に開いた割合の一覧（A4 縦の紙・2026-12-12 本人指示・期間は直近6か月か1年・語と並びは仮置き）。
     月ごとの表（monthlyOnTime）と同じ期限（dueEvents）を、期間（今月を含めて months か月・期限の日の月で数える）の分だけ方ごとに並べる。
     戻り値 {months, from:'YYYY-MM-01', to:今日, total, ontime, late, open, inquiry, rate, byMonth:[古い月から], people:[{id, active, items:[{kind, label, due, held, status, statusLabel, reason, altDate}]}]}
     ★氏名・居室は持たない（番号だけ。氏名は画面が名簿から入れる・居室は紙に出さない）。外部の AI へは送らない */
  var OT_STATUS = { ontime: '期限内', late: '遅れて開いた', open: 'まだ開いていない' };
  function dueKindLabel(kind, months) {
    return kind === 'cert' ? '認定の更新' : kind === 'change' ? '区分変更' : kind === 'discharge' ? '退院' : kind === 'interval' ? '前回から' + (months > 0 ? months : 6) + 'か月' : '';
  }
  function onTimeReport(rows, lateRows, today, months, cfg) {
    if (!Array.isArray(rows) || !ymdOk(today)) return null;
    var n = months === 12 ? 12 : 6, lm = lateMap(lateRows);
    var ms = monthlyOnTime(rows, lateRows, today, n, cfg);
    if (!ms) return null;
    var byMonth = ms.slice().reverse(), from = byMonth[0].ym + '-01';
    var iv = cfg && cfg.intervalMonths > 0 ? cfg.intervalMonths : 6;
    var out = { months: n, from: from, to: today, total: 0, ontime: 0, late: 0, open: 0, inquiry: 0, rate: null, byMonth: byMonth, people: [] };
    rows.forEach(function (r) {
      if (!dueRowOk(r)) return;
      var items = dueEvents(r, today, cfg).filter(function (e) { return e.due >= from; }).map(function (e) {
        var rec = lm[lateKey(r.id, e.kind, e.due)] || null;
        out.total++; out[e.status]++;
        if (e.status !== 'ontime' && rec && rec.alt === 'inquiry') out.inquiry++;
        return { kind: e.kind, label: dueKindLabel(e.kind, iv), due: e.due, held: e.held || '', status: e.status, statusLabel: OT_STATUS[e.status],
          reason: rec && e.status !== 'ontime' ? lateReasonLabel(rec.reason) : '', altDate: rec && e.status !== 'ontime' && rec.alt === 'inquiry' ? rec.altDate : '' };
      });
      if (items.length) out.people.push({ id: String(r.id), active: r.active !== false, items: items });
    });
    if (out.total) out.rate = Math.floor(out.ontime * 100 / out.total);
    return out;
  }

  /* ── 招集の文（2026-12-09 本人指示・文は仮置き） ──
     in: {facility 施設名, resident 方の氏名, date 'YYYY-MM-DD', timeText, place, agenda（1行に1つ）, invitees:[{role, name}], sender 担当者, reason 開催の理由, interval（前回から6か月の候補から作った時だけ true）, issued 作った日}
     戻り値 {ok:true, title, titleAt（lines の中の表題の行）, issuedAt（作った日の行・無ければ -1）, lines:[…]}（lines を改行でつなげばそのまま写せる文）。日付の形が違う・氏名が無い・出席をお願いする方が0人の時は {ok:false, why}
     ★外部の AI へは送らない（この関数は文字を組むだけ）。宛先は「関係者各位」1枚（ケアマネ・ご家族・事業所の並びで書く） */
  var WEEK = ['日', '月', '火', '水', '木', '金', '土'];
  function jaDate(s) {
    var d = parseYmd(s); if (!d) return '';
    return d.getUTCFullYear() + '年' + (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日（' + WEEK[d.getUTCDay()] + '）';
  }
  var AGENDA = {
    '認定の更新': ['要介護認定の更新に伴うケアプランの見直し', '今のサービスの利用の様子と、これからの目標'],
    '退院・退所': ['入院中の経過と、退院後の医療の情報の共有', '退院後の生活とサービスの調整'],
    '区分変更': ['要介護度の変更に伴うケアプランの見直し', '今のサービスの利用の様子と、これからの目標'],
    '新規': ['ケアプランの原案の説明と、サービスの調整', 'ご本人・ご家族の意向と、これからの目標'],
    '状態の変化': ['心身の状態の変化の共有と、ケアプランの見直し', '今のサービスの利用の様子と、これからの目標'],
    interval: ['ケアプランの評価と見直し（前回の会議から6か月）', '今のサービスの利用の様子と、これからの目標'],
    '': ['ケアプランの評価と見直し', '今のサービスの利用の様子と、これからの目標']
  };
  /* interval が true の時は「前回から6か月」の議題（開催の理由の無い会議＝ reason '' とは分ける・反証レビュー 2026-12-09） */
  function agendaDraft(reason, prevIssues, interval) {
    var a = ((interval ? AGENDA.interval : Object.prototype.hasOwnProperty.call(AGENDA, String(reason || '')) ? AGENDA[String(reason || '')] : null) || AGENDA['']).slice();
    if (String(prevIssues || '').trim() && !/^(なし|特になし|無し)$/.test(String(prevIssues).trim())) a.push('前回の残された課題の確かめ');
    return a.join('\n');
  }
  function inviteText(o) {
    o = o || {};
    var name = String(o.resident || '').trim();
    if (!name) return { ok: false, why: '開いている方の氏名がありません' };
    if (!ymdOk(String(o.date || ''))) return { ok: false, why: '日付を入れてください（YYYY-MM-DD）' };
    var inv = (Array.isArray(o.invitees) ? o.invitees : []).map(function (a) {
      return { role: String(a && a.role || '').trim(), name: String(a && a.name || '').trim() };
    }).filter(function (a) { return a.role || a.name; });
    if (!inv.length) return { ok: false, why: '出席をお願いする方を1人以上選んでください' };
    var fac = String(o.facility || '').trim(), sender = String(o.sender || '').trim();
    var time = String(o.timeText || '').trim(), place = String(o.place || '').trim();
    var agenda = String(o.agenda || '').split(/\r?\n/).map(function (x) { return x.replace(/^[・\-\s]+/, '').trim(); }).filter(Boolean);
    var why = o.reason === '認定の更新' ? '要介護認定の更新に合わせて開くものです。'
      : o.reason === '退院・退所' ? '退院に合わせて開くものです。'
      : o.reason === '区分変更' ? '要介護度の変更に合わせて開くものです。'
      : o.interval === true ? '前回の会議から6か月になるのに合わせて開くものです。' : '';
    var title = 'サービス担当者会議の開催のご案内';
    var L = [];
    if (ymdOk(String(o.issued || ''))) L.push(jaDate(o.issued).replace(/（.）$/, ''));
    L.push('関係者各位', '');
    if (fac) L.push(fac);
    if (sender) L.push('担当　' + sender);
    if (fac || sender) L.push('');
    var at = L.length;
    L.push(title, '');
    L.push('お世話になっております。');
    L.push(name + '様のサービス担当者会議を、下記のとおり開きます。' + why);
    L.push('お忙しいところ恐れ入りますが、ご出席くださいますよう、どうぞ宜しくお願いいたします。');
    L.push('ご都合が合わない時は、お手数ですが担当までお知らせください。');
    L.push('', '記', '');
    L.push('日時　' + jaDate(o.date) + (time ? '　' + time : ''));
    L.push('場所　' + (place || '（決まり次第お知らせします）'));
    L.push('議題（案）');
    (agenda.length ? agenda : ['（決まり次第お知らせします）']).forEach(function (x) { L.push('　・' + x); });
    L.push('出席をお願いする方');
    inv.forEach(function (a) { L.push('　・' + (a.role ? a.role + '　' : '') + (a.name ? a.name + '様' : '')); });
    L.push('', '以上');
    return { ok: true, title: title, titleAt: at, issuedAt: ymdOk(String(o.issued || '')) ? 0 : -1, lines: L };
  }

  /* 出席者の✔︎の候補（2026-10-25 代表者の決定「この方の前回までの出席者」）。
     この方の記録の一覧（取り消し済み・開いている記録を除く）を開催日の新しい順に見て、出席者を「所属と氏名の組」で
     重ねずに並べる（新しい会議に出た人ほど前）。所属・氏名の比べ方は互換の文字をそろえ、空白を除く。max 名まで（既定 30） */
  function attKey(a) {
    var n = function (s) { s = String(s == null ? '' : s); if (s.normalize) s = s.normalize('NFKC'); return s.replace(/\s+/g, ''); };
    return n(a && a.role) + '|' + n(a && a.name);
  }
  function attendeeCandidates(list, excludeId, max) {
    var out = [], seen = {}, lim = max > 0 ? max : 30;
    var ms = (Array.isArray(list) ? list : []).filter(function (m) {
      return m && !m.deleted && !(excludeId != null && excludeId !== '' && String(m.meetingId) === String(excludeId));
    }).map(function (m, i) { return { m: m, i: i }; });
    ms.sort(function (a, b) {
      var x = String(a.m.heldDate || ''), y = String(b.m.heldDate || '');
      return x !== y ? (x < y ? 1 : -1) : a.i - b.i;
    });
    ms.forEach(function (o) {
      (Array.isArray(o.m.attendees) ? o.m.attendees : []).forEach(function (a) {
        if (out.length >= lim || !a) return;
        var role = String(a.role == null ? '' : a.role).trim(), name = String(a.name == null ? '' : a.name).trim();
        if (!role && !name) return;
        var k = attKey({ role: role, name: name });
        if (seen[k]) return;
        seen[k] = 1; out.push({ role: role, name: name });
      });
    });
    return out;
  }

  /* ── 印の無い議事録の見出しから欄の候補を出す（2026-11-13 代表者の指示） ──
     「◆欄名：」の印が1つも無い時（parse の found が空の時）だけ使う。決まった表の語に一致する見出しの行を候補にし、
     どの欄へ入れるかは人が選ぶ（この関数は欄へ入れない）。
     ★この表は parse の区切りに使わない（ALIASES に入れると「◆課題：」などが欄の区切りになり、印のある議事録の振り分けが変わるため）
     見出しと認める形は2つだけ: (1) 飾り（【】■●・# 番号など）を外した残り全体が表の語 (2)「語：本文」の語が表の語。
     本文の中の【CM】【施設】・「結論としては…」のような文は見出しにしない
     2026-11-14 代表者の決定: 一般の会議の言い方（議題・話し合い・今後の方針・決まったこと・次回まで・宿題 など）まで広げた。
     入れる欄は今の表の並びにそろえる（話し合い＝検討内容、方針＝結論、次回まで・宿題・持ち帰り＝残された課題、次回の会議・日程＝次回の開催時期）。
     ★「日時」は入れない（日付と時刻の1行は開催日の形で読めず、欄が空になるため） */
  var GUESS_WORDS = {
    sourceName: ['利用者名', '利用者', '利用者氏名', '対象者'],
    kind: ['開催の理由', '開催理由', '開催目的', '会議の目的'],
    author: ['作成担当者', '作成者', '記録者'],
    createdDate: ['作成年月日', '作成日'],
    heldDate: ['開催日', '開催年月日', '会議日', '実施日'],
    place: ['開催場所', '場所', '会場', '実施場所'],
    timeText: ['開催時間', '時間'],
    count: ['開催回数', '回数'],
    attendees: ['出席者', '参加者', '会議出席者', '出席者一覧', '参加者一覧', '出席', '参加', 'メンバー', '出席メンバー', '参加メンバー'],
    items: ['検討した項目', '検討項目', '検討事項', '議題', '協議事項', '本日の議題', '議事', '話し合う項目', '話し合うこと'],
    content: ['検討内容', '検討の内容', '協議内容', '話し合いの内容', '主な意見', '話し合い', '話し合ったこと', '話し合いの要点', '各職種の意見', '意見', '報告事項'],
    conclusion: ['結論', '決定事項', '決まったこと', 'まとめ', '今後の方針', '方針', '支援の方針', '対応の方針', '決めたこと', '合意事項'],
    issues: ['残された課題', '今後の課題', '残った課題', '課題', '次回まで', '次回までに', '次回までの課題', '次回までにすること', '宿題', '持ち帰り', '持ち帰り事項', '検討課題', '懸案事項'],
    nextText: ['次回の開催時期', '次回開催時期', '次回の開催予定', '次回開催予定', '次回の予定', '次回', '次回の会議', '次回会議', '次回の日程', '次回日程']
  };
  var GUESS_BY = {};
  Object.keys(GUESS_WORDS).forEach(function (k) { GUESS_WORDS[k].forEach(function (w) { GUESS_BY[labelKey(w)] = k; }); });
  var GUESS_HEAD_MAX = 20;    // 見出しの語の長さの上限（これより長い「〜：」は文として扱う）
  /* 行の先頭の飾りを1つずつ外す（★正規表現1本で繰り返すと、飾りの長く続く行で時間がかかるため markBody と同じく1つずつ） */
  function stripDecor(line) {
    var s = String(line).replace(/^\s+/, ''), prev;
    for (var i = 0; i < 20 && s; i++) {
      prev = s;
      s = s.replace(/^(?:#{1,6}|>|[-+]|\*+|_{2,}|[・■□●○◎◯▼▽▶►▷◆◇★☆※]|\d{1,2}[.．)）]|[(（]\d{1,2}[)）]|[一二三四五六七八九十]{1,2}[、.．])\s*/, '');
      if (s === prev) break;
    }
    return s;
  }
  /* 見出しの行なら {head, key, rest} を返す。違えば null */
  function guessHead(line) {
    var s = stripDecor(line), mm, word, rest;
    if (!s) return null;
    if ((mm = /^[【［\[〔《]([^】］\]〕》]{1,20})[】］\]〕》]\s*(?:[：:]\s*)?([\s\S]*)$/.exec(s))) { word = mm[1]; rest = mm[2]; }
    else {
      var colon = s.search(/[：:]/);
      if (colon > 0 && colon <= GUESS_HEAD_MAX) { word = s.slice(0, colon); rest = s.slice(colon + 1); }
      else if (colon < 0 && s.length <= GUESS_HEAD_MAX) { word = s; rest = ''; }
      else return null;
    }
    var key = GUESS_BY[labelKey(word)];
    if (!key) return null;
    rest = rest.replace(/^\s*(?:\*\*|__)\s*/, '').trim();
    /* 同じ行の後ろが「◆」の印の形の時は見出しにしない（組み直した文の中で別の欄の印として読まれ、選んでいない欄に入るため） */
    if (rest && markBody(rest) !== null) return null;
    return { head: word.trim(), key: key, rest: rest };
  }
  /* 印の無い文章 → {cands:[{head, key, line, body, lines, src}], rest, tooLong, marked}
     cands は見出しの順。body は見出しの行の後ろの文（同じ行の「：」の後ろを含む）から次の見出しの前まで。
     src は見出しの行からの元の文のまま（選ばなかった時に返す）。rest は最初の見出しより前の文（どの候補にも入らない文）。空でない行はすべて、どれか1つの候補か rest に入る（捨てない）
     印のある文章（parse で欄が1つでも見つかる）・長すぎる文章では候補を出さない（marked・tooLong） */
  function guess(text) {
    var src = String(text == null ? '' : text);
    if (src.length > INPUT_MAX) return { cands: [], rest: '', tooLong: true, marked: false };
    if (parse(src).found.length) return { cands: [], rest: '', tooLong: false, marked: true };
    var cands = [], pre = [], cur = null;
    src.replace(/\r\n?/g, '\n').split('\n').forEach(function (line) {
      var h = guessHead(line);
      if (h) { cur = { head: h.head, key: h.key, line: line.trim(), body: [], src: [line] }; if (h.rest) cur.body.push(h.rest); cands.push(cur); return; }
      if (cur) { cur.body.push(line); cur.src.push(line); } else pre.push(line);
    });
    cands.forEach(function (c) {
      c.body = c.body.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '');
      c.lines = c.body ? c.body.split('\n').length : 0;
      c.src = c.src.join('\n').replace(/\s+$/, '');
    });
    return { cands: cands, rest: pre.join('\n').trim(), tooLong: false, marked: false };
  }
  /* 人が選んだ候補だけを欄へ入れる形にする。choices は候補と同じ並びで、欄の key（入れない時は '' か null）。
     選んだ分を「◆欄名：」の形に組み直して parse に通す（日付・時刻・回数・出席者の形の確かめは parse と同じ）。
     同じ欄に2つ以上選んだ時は、見出しの順につないで1つにして知らせる。選ばなかった候補は見出しの行ごと rest に足す。
     戻り値 parse と同じ形 ＋ {rest, chosen}。1つも選んでいない時は chosen が 0 で fields は空 */
  var ONE_LINE = { createdDate: 1, heldDate: 1, timeText: 1, count: 1, kind: 1 };   // parse が形を確かめる1行の欄
  function guessApply(g, choices) {
    var cands = (g && Array.isArray(g.cands)) ? g.cands : [], ch = Array.isArray(choices) ? choices : [];
    var by = {}, left = [], dupWarn = [];
    if (g && g.rest) left.push(String(g.rest));
    cands.forEach(function (c, i) {
      var k = ch[i];
      if (k && fieldOf(k)) {
        var body = String(c.body || '');
        /* 形を確かめる1行の欄は、最初の文の行（見出しの行の後ろ、無ければ次の行）だけを入れ、続く行は振り分けられなかった文へ回す
           （続く行まで入れると形を読めずに空になり、どこにも残らなかった・反証レビューの指摘 2026-11-13） */
        if (ONE_LINE[k]) {
          var bl = body.split('\n'), j = 0;
          while (j < bl.length && !bl[j].trim()) j++;
          var more = bl.slice(j + 1).join('\n').trim();
          body = j < bl.length ? bl[j].trim() : '';
          if (more) left.push(more);
        }
        (by[k] = by[k] || []).push(body);
        return;
      }
      left.push(String(c.src || c.line || ''));
    });
    var parts = [], chosen = 0;
    FIELDS.forEach(function (f) {
      if (!by[f.key]) return;
      chosen += by[f.key].length;
      if (by[f.key].length > 1) dupWarn.push('「' + f.label + '」の欄に ' + by[f.key].length + ' つの見出しの文をつないで入れました（確かめてください）');
      parts.push('◆' + f.label + '：\n' + by[f.key].join('\n'));
    });
    var res = chosen ? parse(parts.join('\n')) : { fields: {}, attendees: [], warns: [], found: [], unknown: [], preamble: '', raw: {}, tooLong: false,
      missing: FIELDS.filter(function (f) { return !f.optional; }).map(function (f) { return f.key; }) };
    res.warns = dupWarn.concat(res.warns);
    /* 形を読めずに空にした欄の元の文も、振り分けられなかった文へ足す（黙って捨てない） */
    Object.keys(ONE_LINE).forEach(function (k) {
      var raw = res.raw && res.raw[k] !== undefined ? String(res.raw[k]).trim() : '';
      if (raw && !String(res.fields[k] == null ? '' : res.fields[k]).trim()) left.push(raw);
    });
    res.rest = left.join('\n\n').trim();
    res.chosen = chosen;
    return res;
  }

  /* ═══ ほかの形の表（CSV・Excel などから貼った表）から過去の会議を取り込む（2026-11-17 代表者の決定・細部は仮置き） ═══
     1行が1会議の表だけを読む。AI は呼ばない・通信しない（読む → 列の当て → 1行ずつ記録の形 → 行ごとの判定 まで）。
     ★ALIASES・GUESS_WORDS には足さない（parse・guess の区切りが変わるため）。見出しの語はこの節の表だけで引く
     ★開催の理由は当てない・入れない（空欄で入れる。E表別紙からの取り込みと同じ）
     ★表と判定はメモリだけで使う（この部品は保存しない） */
  var IMP_ROWS_MAX = 2000;                // 見出しを除いた行の数の上限（仮置き）
  var IMP_BYTES_MAX = 2 * 1024 * 1024;    // 表の大きさの上限（UTF-8 のバイト数・仮置き）
  var IMP_ID_RE = /^[0-9A-Za-z_-]{1,32}$/; // 利用者No（担当者会議のページの ID_RE と同じ形）
  function utf8Len(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c < 0x80) n += 1; else if (c < 0x800) n += 2;
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xFC00) === 0xDC00) { n += 4; i++; }
      else n += 3;
    }
    return n;
  }
  /* ── 表を読む ── text → {ok:true, sep:'\t'|',', header:[…], rows:[[…]], ragged:列の数が見出しと違う行の数}／{ok:false, reason, message}
     区切りは1行目にタブがあればタブ（Excel などから貼った表）、無ければカンマ（CSV）。
     引用符（"）で始まるセルは、閉じる引用符まで改行・区切りもセルの中身とし、"" は " 1字にする。先頭の BOM を落とす。改行は CRLF・LF・CR。
     中身が空の行は飛ばす。引用符が閉じないまま終わった時・上限を超えた時は読まない（例外を出さない）。
     ★1文字ずつ読む（正規表現1本で読むと、引用符の多い表で時間がかかるため） */
  function impSepOf(src) {
    var inQ = false, start = true, any = false, tab = false;
    for (var j = 0; j < src.length; j++) {
      var ch = src.charAt(j);
      if (inQ) { if (ch === '"') { if (src.charAt(j + 1) === '"') j++; else inQ = false; } continue; }
      if (ch === '"' && start) { inQ = true; start = false; any = true; continue; }
      if (ch === '\r' || ch === '\n') { if (any) break; start = true; continue; }
      if (ch === '\t') { tab = true; start = true; continue; }
      if (ch === ',') { start = true; continue; }
      if (!/\s/.test(ch)) any = true;
      start = false;
    }
    return tab ? '\t' : ',';
  }
  function impTable(text, limits) {
    limits = limits || {};
    var maxRows = typeof limits.rows === 'number' ? limits.rows : IMP_ROWS_MAX;
    var maxBytes = typeof limits.bytes === 'number' ? limits.bytes : IMP_BYTES_MAX;
    var src = String(text == null ? '' : text);
    if (src.charCodeAt(0) === 0xFEFF) src = src.slice(1);
    if (utf8Len(src) > maxBytes) return { ok: false, reason: 'tooBig', message: '表が大きすぎます（' + Math.round(maxBytes / 1024 / 1024) + 'MB まで）。年ごとなどに分けて読んでください' };
    /* 区切りは、中身のある最初の1件（見出しになる行）で決める。引用符の中のタブ・改行は数えない
       （見出しのセルの中に改行がある貼り付け・引用符の中にタブがある CSV で見誤らないため・審査 2026-11-17 低2） */
    var sep = impSepOf(src);
    var out = [], row = [], cell = '', inQ = false, quoted = false, i = 0, len = src.length, header = null, ragged = 0, over = false;
    function endRow() {
      row.push(cell); cell = ''; quoted = false;
      var any = false;
      for (var k = 0; k < row.length; k++) if (String(row[k]).trim()) { any = true; break; }
      if (any) {
        if (!header) header = row;
        else {
          if (out.length >= maxRows) { over = true; }
          else { if (row.length !== header.length) ragged++; out.push(row); }
        }
      }
      row = [];
    }
    while (i < len && !over) {
      var ch = src.charAt(i);
      if (inQ) {
        if (ch === '"') {
          if (src.charAt(i + 1) === '"') { cell += '"'; i += 2; continue; }
          inQ = false; i++; continue;
        }
        if (ch === '\r') { cell += '\n'; i += src.charAt(i + 1) === '\n' ? 2 : 1; continue; }
        cell += ch; i++; continue;
      }
      if (ch === '"' && cell === '' && !quoted) { inQ = true; quoted = true; i++; continue; }
      if (ch === sep) { row.push(cell); cell = ''; quoted = false; i++; continue; }
      if (ch === '\r' || ch === '\n') { endRow(); i += (ch === '\r' && src.charAt(i + 1) === '\n') ? 2 : 1; continue; }
      cell += ch; i++;
    }
    if (over) return { ok: false, reason: 'tooMany', message: '行が ' + maxRows + ' 行を超えています。年ごとなどに分けて読んでください' };
    if (inQ) return { ok: false, reason: 'quote', message: '引用符（"）が閉じていないセルがあります。表を書き出し直してください' };
    if (cell !== '' || row.length) endRow();
    if (over) return { ok: false, reason: 'tooMany', message: '行が ' + maxRows + ' 行を超えています。年ごとなどに分けて読んでください' };
    if (!header) return { ok: false, reason: 'empty', message: '表が空です' };
    return { ok: true, sep: sep, header: header, rows: out, ragged: ragged };
  }
  /* ── 文字コード ── 採用管理の decodeCsv（ats-calc.js）と同じ決まり: UTF-8 で読んで置き換え文字（U+FFFD）が出たら Shift_JIS で読み直す。
     decoder(label) は TextDecoder を作る関数。戻り値 {text, enc:'UTF-8'|'Shift_JIS'} */
  function impDecode(bytes, decoder) {
    var u = '';
    try { u = decoder('utf-8').decode(bytes); } catch (e) { u = ''; }
    if (u && u.indexOf('�') < 0) return { text: u, enc: 'UTF-8' };
    try { return { text: decoder('shift_jis').decode(bytes), enc: 'Shift_JIS' }; } catch (e) { return { text: u, enc: 'UTF-8' }; }
  }
  /* ── 見出しから欄の候補 ── 一般の語だけ（特定のソフトの名前・列名は書かない）。様式の欄の名前と ALIASES も引く（開催の理由は除く） */
  var IMP_WORDS = {
    sourceName: ['氏名', '利用者', '利用者氏名', '利用者名', '対象者', '名前', 'お名前', '入居者名', '入居者氏名'],
    author: ['作成者', '記録者'],
    createdDate: ['作成日'],
    heldDate: ['開催日', '開催年月日', '会議日', '実施日', '開催日時', '会議開催日'],
    place: ['場所', '会場', '実施場所'],
    timeText: ['時間', '会議時間'],
    count: ['回数'],
    attendees: ['参加者', '出席者', '参加者一覧', '出席者氏名', '参加者氏名'],
    items: ['検討事項', '議題'],
    content: ['内容', '協議内容', '会議内容', '話し合いの内容'],
    conclusion: ['決定事項', 'まとめ', '今後の方針'],
    issues: ['課題', '今後の課題'],
    nextText: ['次回', '次回の予定', '次回開催']
  };
  var IMP_KIND_WORDS = ['開催の理由', '開催理由', '開催目的', '会議の目的'];
  var IMP_BY = Object.create(null), IMP_KIND = Object.create(null);
  FIELDS.forEach(function (f) { if (f.key !== 'kind') IMP_BY[labelKey(f.label)] = f.key; });
  Object.keys(ALIASES).forEach(function (a) { if (ALIASES[a] !== 'kind') IMP_BY[labelKey(a)] = ALIASES[a]; });
  Object.keys(IMP_WORDS).forEach(function (k) { IMP_WORDS[k].forEach(function (w) { IMP_BY[labelKey(w)] = k; }); });
  IMP_KIND_WORDS.forEach(function (w) { IMP_KIND[labelKey(w)] = 1; });
  /* header → {map:[欄の key か ''（入れない）], cols:[{i, head, key, why:''|'none'|'dup'|'kind'|'empty'}], warns}
     同じ欄に2列以上が当たった時は、その列をどれも「入れない」にして知らせる（どちらかは人が選ぶ）。候補は出すだけで、決めるのは人 */
  function impGuessCols(header) {
    var hs = Array.isArray(header) ? header : [], cols = [], warns = [], by = Object.create(null);
    hs.forEach(function (h, i) {
      var head = String(h == null ? '' : h).trim(), k = labelKey(head), key = '', why = '';
      if (!k) why = 'empty';
      else if (IMP_KIND[k]) why = 'kind';
      else if (Object.prototype.hasOwnProperty.call(IMP_BY, k)) key = IMP_BY[k];
      else why = 'none';
      cols.push({ i: i, head: head, key: key, why: why });
      if (key) (by[key] = by[key] || []).push(i);
    });
    Object.keys(by).forEach(function (key) {
      if (by[key].length < 2) return;
      by[key].forEach(function (i) { cols[i].key = ''; cols[i].why = 'dup'; });
      warns.push('「' + fieldOf(key).label + '」に当たる列が ' + by[key].length + ' つあります（' + by[key].map(function (i) { return cols[i].head.slice(0, 20); }).join('・') + '）。どの列を入れるか選んでください');
    });
    cols.forEach(function (c) {
      if (c.why === 'kind') warns.push('列「' + c.head.slice(0, 20) + '」は開催の理由です。開催の理由は取り込みません（空欄で入ります）');
      else if (c.why === 'none') warns.push('列「' + c.head.slice(0, 20) + '」はどの欄にも当てていません（入れる時は欄を選んでください）');
    });
    return { map: cols.map(function (c) { return c.key; }), cols: cols, warns: warns };
  }
  /* ── 取り込みの日付 ── normDate の形に加えて 平成・H、後ろの時刻（2024/4/1 0:00・秒つき・T 区切り）、8桁の数字（20240401）を読む。
     Excel の通し番号（45383 など）・月日の順が分からない形（1/2/2024）・「4月」だけ・空は読まない（''）。normDate は変えない */
  var HEISEI_FROM = '1989-01-08', HEISEI_TO = '2019-04-30';
  function impDate(s) {
    var t = nfkc(s).replace(/[（(][^）)]*[）)]/g, '').trim(), d;
    if (!t) return '';
    /* 空白を消す前に後ろの時刻を外す（先に消すと「2024/4/1 0:00」が「2024/4/10:00」になる） */
    t = t.replace(/(?:\s+|T)\d{1,2}[:：]\d{2}(?:[:：]\d{2})?$/, '');
    /* 数字と数字の間に空白が残る形（「2024/4/1 2」など）は読まない（空白を消すと 4月12日 と読み違えるため） */
    if (/\d\s+\d/.test(t)) return '';
    t = t.replace(/\s+/g, '');
    if (!t) return '';
    d = normDate(t);
    if (d) return d;
    var mm;
    if ((mm = /^(?:平成|H)(\d{1,2}|元)[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})日?$/i.exec(t))) {
      var n = mm[1] === '元' ? 1 : +mm[1];
      if (n < 1 || n > 31) return '';
      d = normDate((1988 + n) + '-' + mm[2] + '-' + mm[3]);
      return d && d >= HEISEI_FROM && d <= HEISEI_TO ? d : '';
    }
    if ((mm = /^(\d{4})(\d{2})(\d{2})$/.exec(t))) {
      if (+mm[1] < 1900) return '';
      return normDate(mm[1] + '-' + mm[2] + '-' + mm[3]);
    }
    return '';
  }
  /* ── 1行を記録の形に ── cells（1行のセル）と map（列ごとの欄の key か ''）→ {rec, warns, raw}
     rec は今の保存の欄の名前（FIELDS の key）。開催の理由は入れない（いつも ''）。同じ欄に当てた複数の列は改行でつなぐ。
     日付・時間・回数は読めなければ空にして知らせる（元の文字は raw）。出席者は1セルを改行・「、」・「;」で分けて parseAttendees へ。
     長すぎる欄は切り詰めない（impPlan が checkSave で止める） */
  function impRow(cells, map) {
    var cs = Array.isArray(cells) ? cells : [], mp = Array.isArray(map) ? map : [], vals = Object.create(null), warns = [], raw = {};
    for (var i = 0; i < mp.length; i++) {
      var key = mp[i];
      if (!key || key === 'kind' || !fieldOf(key)) continue;
      var v = String(cs[i] == null ? '' : cs[i]).replace(/\r\n?/g, '\n').trim();
      if (v) (vals[key] = vals[key] || []).push(v);
    }
    var rec = {};
    FIELDS.forEach(function (f) { rec[f.key] = f.key === 'attendees' ? [] : ''; });
    FIELDS.forEach(function (f) {
      var k = f.key;
      if (k === 'kind' || !vals[k]) return;
      var v = vals[k].join('\n');
      if (k === 'attendees') {
        var lines = [];
        vals[k].forEach(function (c) { c.split(/\n|、|;|；|,|，/).forEach(function (x) { if (x.trim()) lines.push(x.trim()); }); });
        var att = parseAttendees(lines.join('\n'));
        rec.attendees = att.list; warns = warns.concat(att.warns);
      } else if (f.type === 'date') {
        raw[k] = v; rec[k] = impDate(v);
        if (!rec[k]) warns.push('「' + f.label + '」の日付を読めません（' + v.slice(0, 20) + '）');
      } else if (f.type === 'time') {
        raw[k] = v; var tm = normTime(v); rec[k] = tm ? tm.text : '';
        if (!tm) warns.push('「開催時間」を読めません（' + v.slice(0, 20) + '）');
      } else if (f.type === 'count') {
        raw[k] = v; rec[k] = normCount(v);
        if (!rec[k]) warns.push('「開催回数」を読めません（' + v.slice(0, 20) + '）');
      } else rec[k] = v;
    });
    /* 開催日の列に時刻があり、開催時間が空の時は知らせる（時刻は黙って捨てない・審査 2026-11-17 低3） */
    if (raw.heldDate && rec.heldDate && !rec.timeText && /\d{1,2}[:：]\d{2}/.test(nfkc(raw.heldDate))) {
      warns.push('「開催日」の列の時刻は入れていません。開催時間の列があれば選んでください');
    }
    return { rec: rec, warns: warns, raw: raw };
  }
  /* ── 送信の印 ── 'impc-<利用者No>-<YYYYMMDD>'。番号・開催日の形が違えば '' */
  function impKey(id, heldDate) {
    var s = String(id == null ? '' : id);
    if (!IMP_ID_RE.test(s) || !ymdOk(heldDate)) return '';
    return 'impc-' + s + '-' + String(heldDate).replace(/-/g, '');
  }
  /* ── 行ごとの判定 ── rows（impRow の戻り値か rec）・roster（名簿 [{masterId, name, active}]・退去した方も含めて渡す）・today（'YYYY-MM-DD'）
     → {items:[{i, status, id, name, active, heldDate, key, stop, warns, rec}], counts:{状態: 件数}}／形が違えば null
     status（決まる順）: unmatched 名簿の0名 → ambiguous 2名以上（退去した方も数える）→ baddate 開催日が読めない → future 先の日付
       → toolong 上限超え（checkSave・切り詰めない）→ infile 同じ表に同じ方・同じ開催日がほかにもある（その行はどれも入れない）→ new 送る候補
     infile は名簿の1名に一致して開催日が読めた行どうしで数える（先の日付・上限超えの行も数に入れる）＝行の順を変えても答えは同じ */
  var IMP_STATUSES = ['new', 'unmatched', 'ambiguous', 'baddate', 'future', 'toolong', 'infile'];
  function impPlan(rows, roster, today) {
    if (!Array.isArray(rows) || !Array.isArray(roster) || !ymdOk(today)) return null;
    var people = roster.filter(function (r) { return r && nameKey(r.name); });
    var items = rows.map(function (row, i) {
      var rec = (row && row.rec && typeof row.rec === 'object') ? row.rec : (row || {});
      var warns = (row && Array.isArray(row.warns)) ? row.warns.slice() : [];
      var nk = nameKey(rec.sourceName), hits = [], seenId = Object.create(null);
      /* 同じ番号の方が名簿に2回あれば1名に数える（在籍と退去を別に読んでつないだ名簿で、入る行が同名2名扱いにならないように・審査 2026-11-17 低4） */
      if (nk) people.forEach(function (r) {
        if (nameKey(r.name) !== nk) return;
        var rid = String(r.masterId != null ? r.masterId : (r.id != null ? r.id : ''));
        if (rid && seenId[rid]) return;
        if (rid) seenId[rid] = 1;
        hits.push(r);
      });
      var it = { i: i, status: '', id: '', name: '', active: false, heldDate: ymdOk(rec.heldDate) ? rec.heldDate : '', key: '', stop: '', warns: warns, rec: rec };
      if (hits.length === 1) {
        var id = String(hits[0].masterId != null ? hits[0].masterId : (hits[0].id != null ? hits[0].id : ''));
        if (IMP_ID_RE.test(id)) { it.id = id; it.name = String(hits[0].name); it.active = hits[0].active !== false; }
      }
      if (!hits.length || (hits.length === 1 && !it.id)) it.status = 'unmatched';
      else if (hits.length > 1) it.status = 'ambiguous';
      else if (!it.heldDate) it.status = 'baddate';
      else if (it.heldDate > today) it.status = 'future';
      else if ((it.stop = checkSave(rec).stop)) it.status = 'toolong';
      return it;
    });
    var group = Object.create(null);
    items.forEach(function (it) { if (it.id && it.heldDate) { var g = it.id + '|' + it.heldDate; group[g] = (group[g] || 0) + 1; } });
    items.forEach(function (it) {
      if (it.status) return;
      if (group[it.id + '|' + it.heldDate] > 1) { it.status = 'infile'; return; }
      it.status = 'new'; it.key = impKey(it.id, it.heldDate);
    });
    var counts = {};
    IMP_STATUSES.forEach(function (s) { counts[s] = 0; });
    items.forEach(function (it) { counts[it.status]++; });
    return { items: items, counts: counts };
  }

  /* ── 確定に足りない欄（2026-12-06 本人指示「足りない欄の印」） ──
     checkFinal は最初の1つだけを返すので、止まる所をすべて欄ごとに並べる。
     戻り値 {need:[{key,label,why}], warn:[{key,label,why}]}。key は FIELDS の key（今日の日付が読めない時だけ ''）。
     ★need が空 ⇔ checkFinal(rec, ctx).stop が空（試験で確かめる）。同じ欄は need に1回だけ */
  function finalGaps(rec, ctx) {
    rec = rec || {}; ctx = ctx || {};
    var need = [], warn = [], seen = Object.create(null);
    var lab = function (k) { var f = fieldOf(k); return f ? f.label : '今日の日付'; };
    var add = function (list, k, why) { if (list === need) { if (seen[k]) return; seen[k] = true; } list.push({ key: k, label: lab(k), why: why }); };
    if (ctx.residentOk !== true) add(need, 'sourceName', '利用者名が開いている方と一致しません（原本で確かめてください）');
    if (!ymdOk(rec.heldDate)) add(need, 'heldDate', rec.heldDate ? '形が違います（YYYY-MM-DD）' : '入っていません');
    else if (ymdOk(ctx.today) && String(rec.heldDate) > String(ctx.today)) add(need, 'heldDate', '今日より後の日付です');
    if (!ymdOk(ctx.today)) add(need, '', '今日の日付が読めません（画面を開き直してください）');
    var att = Array.isArray(rec.attendees) ? rec.attendees.filter(function (a) { return a && String(a.name || '').trim(); }) : [];
    if (!att.length) add(need, 'attendees', '1名以上入れてください');
    ['items', 'content', 'conclusion'].forEach(function (k) { if (!(k === 'items' ? inqSplit(rec.items).rest : String(rec[k] || '')).trim()) add(need, k, '空です'); });   // items は照会の回答の行を除いて見る（checkFinal と同じ・2026-12-20）
    /* 保存の形の誤り（字数・日付の形・開催の理由・出席者の人数と字数） */
    FIELDS.forEach(function (f) {
      var v = rec[f.key];
      if (f.max && typeof v === 'string' && v.length > f.max) add(need, f.key, f.max + ' 字を超えています（' + v.length + ' 字）');
    });
    if (rec.createdDate && !ymdOk(rec.createdDate)) add(need, 'createdDate', '形が違います（YYYY-MM-DD）');
    if (rec.kind && KINDS.indexOf(rec.kind) < 0) add(need, 'kind', '決まりにない値です（選び直してください）');
    var sv = checkSave(rec).stop;
    if (sv && /出席者/.test(sv)) add(need, 'attendees', sv);
    else if (sv && !need.length) add(need, '', sv);
    if (!String(rec.issues || '').trim()) warn.push({ key: 'issues', label: lab('issues'), why: '空です（無ければ「なし」と書いてください）' });
    if (!String(rec.place || '').trim()) warn.push({ key: 'place', label: lab('place'), why: '空です' });
    if (!rec.kind) warn.push({ key: 'kind', label: lab('kind'), why: '選ばれていません' });
    if (rec.createdDate && rec.heldDate && String(rec.createdDate) < String(rec.heldDate)) warn.push({ key: 'createdDate', label: lab('createdDate'), why: '開催日より前です' });
    return { need: need, warn: warn };
  }
  /* ── 1画面の手順（1 開く・振り分ける → 2 足りない欄を埋める → 3 確定）の状態 ──
     input: {opened:議事録を振り分けた（または本文の欄に文が入っている）か, need:足りない欄の数, final:確定済みか}
     戻り値 [{n, state:'done'|'now'|'todo'}] の3つ。最初のまだの手順が 'now' */
  function flowSteps(input) {
    input = input || {};
    var fin = input.final === true, done = [fin || input.opened === true, fin || (input.opened === true && !(Number(input.need) > 0)), fin];
    var nowSet = false;
    return done.map(function (d, i) {
      var st = d ? 'done' : (nowSet ? 'todo' : 'now');
      if (!d) nowSet = true;
      return { n: i + 1, state: st };
    });
  }
  /* ── 紙の出席者の表の並び ── 9名までは様式の3組×3段（今の紙）。10〜20名は2段組み（左右2組・上から下へ、左の段を先に埋める）
     戻り値 {mode:'3x3'|'2col', rows:[[a|null, ...], ...]}。人数が上限を超える分は紙に出さない（保存できない人数のため） */
  function printAttRows(att) {
    var a = (Array.isArray(att) ? att : []).slice(0, ATTENDEE_MAX), rows = [], i;
    if (a.length <= ATTENDEE_PRINT) {
      for (i = 0; i < 3; i++) rows.push([a[i * 3] || null, a[i * 3 + 1] || null, a[i * 3 + 2] || null]);
      return { mode: '3x3', rows: rows };
    }
    var h = Math.ceil(a.length / 2);
    for (i = 0; i < h; i++) rows.push([a[i] || null, a[h + i] || null]);
    return { mode: '2col', rows: rows };
  }
  /* ── 確定した記録のまとめての取り消し（2026-12-06 本人指示）──
     list: その方の記録の一覧・ids: 選んだ meetingId。確定（status が draft でない）で取り消されていない記録だけを、開催日の新しい順に返す。
     同じ番号は1回だけ。下書き・取り消し済み・一覧に無い番号は落とす */
  function bulkRemoveTargets(list, ids) {
    var want = Object.create(null);
    (Array.isArray(ids) ? ids : []).forEach(function (x) { if (x != null && String(x) !== '') want[String(x)] = true; });
    var seen = Object.create(null);
    return (Array.isArray(list) ? list : []).filter(function (m) {
      if (!m || m.deleted || m.status === 'draft' || !m.meetingId) return false;
      var k = String(m.meetingId);
      if (!want[k] || seen[k]) return false;
      seen[k] = true; return true;
    }).sort(function (x, y) { return String(x.heldDate || '') < String(y.heldDate || '') ? 1 : String(x.heldDate || '') > String(y.heldDate || '') ? -1 : 0; });
  }

  /* ── サービスの変更の反映（2026-12-15 本人指示・照らす期間・理由の語・判定の細部は仮置き）──
     確定した記録の「結論」から取り出したサービスの変更（meeting-plan-calc.js の extract・mp に渡す）ごとに、開始日（無ければ開催日）の
     1か月後（確かめる日）の週間計画（予定と、受け口 cs-units が数えたその予定の単位）と、開始日から確かめる日までの実施の記録
     （ケアログのデイの出欠・デイ利用表のその日の名簿）に反映されたかを照らす。材料は共通 DB（統合 0221）の cm_reflect_src、
     人が残す記録は cm_reflect_list の行 {id, mid, key, state:'ok'|'reason', reason, date}。
     ★氏名は扱わない（番号・日付・決まった語だけ）。外部の AI へは送らない。訪問介護は実施の記録の表が無いので週間計画だけで照らす */
  var REFLECT_REASONS = [
    { code: 'family', label: 'ご家族の希望' },
    { code: 'self', label: 'ご本人の希望' },
    { code: 'health', label: 'ご本人の体調' },
    { code: 'hospital', label: '入院中' },
    { code: 'plan', label: '計画を見直した' },
    { code: 'other', label: 'その他' }
  ];
  var REFLECT_DAYS_BACK = 365;   // 照らす会議の開催日の古さ（今日から1年まで・仮置き）
  function reflectReasonLabel(code) { for (var i = 0; i < REFLECT_REASONS.length; i++) if (REFLECT_REASONS[i].code === code) return REFLECT_REASONS[i].label; return ''; }
  /* 照らす会議の開催日の期間（cm_reflect_src に渡す） */
  function reflectRange(today) { return ymdOk(today) ? { from: addDays(today, -REFLECT_DAYS_BACK), to: today } : null; }
  /* 変更の印（cm_reflect_log の cand_key・英小文字と数字 16字）。中身（動き・種類・区分・入浴・曜日・時間・開始日）から作る。原文は入れない */
  function fnv(s, seed) { var h = seed >>> 0; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); }
  function reflectKey(c) {
    if (!c || typeof c !== 'object') return '';
    var s = [c.op, c.serviceType, c.category || '', c.bathing === true ? 'b1' : c.bathing === false ? 'b0' : '', (c.days || []).join(','), c.start || '', c.end || '', c.from || ''].join('|');
    return fnv(s, 2166136261) + fnv(s, 3141592653);
  }
  function reflectRecKey(id, mid, key) { return String(id) + '|' + String(mid) + '|' + String(key); }
  /* 人の記録の一覧を鍵の表にする。形の違う行は捨てる */
  function reflectRecMap(rows) {
    var m = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || (typeof r.id !== 'string' && typeof r.id !== 'number') || typeof r.mid !== 'string' || typeof r.key !== 'string') return;
      if (!ymdOk(String(r.date || ''))) return;
      if (r.state === 'ok') m[reflectRecKey(r.id, r.mid, r.key)] = { state: 'ok', reason: '', date: String(r.date) };
      else if (r.state === 'reason' && reflectReasonLabel(r.reason)) m[reflectRecKey(r.id, r.mid, r.key)] = { state: 'reason', reason: r.reason, date: String(r.date) };
    });
    return m;
  }
  /* 曜日の番号（週間計画と同じ 0=月 … 6=日） */
  function dowOf(s) { var d = parseYmd(s); return d ? (d.getUTCDay() + 6) % 7 : -1; }
  /* 確かめる日に効いている週間計画の予定: 予約のうち開始日が確かめる日以前のいちばん新しい物、無ければ今の計画 */
  function planEventsAt(pr, day) {
    if (!pr || typeof pr !== 'object') return null;
    var best = null;
    (Array.isArray(pr.next) ? pr.next : []).forEach(function (n) {
      if (n && ymdOk(String(n.from || '')) && n.from <= day && Array.isArray(n.events) && (!best || n.from > best.from)) best = n;
    });
    /* 効く予約が無く、今の計画の開始日が確かめる日より後なら、確かめる日の時点の計画は残っていない（'stale'・反証レビュー 2026-12-15） */
    if (!best && ymdOk(String(pr.planFrom || '')) && pr.planFrom > day) return 'stale';
    var evs = best ? best.events : pr.events;
    return (Array.isArray(evs) ? evs : []).filter(function (e) { return e && typeof e === 'object'; });
  }
  function sameEv(ev, c, d) {
    var st = ev.serviceType === 'daycare' ? 'daycare' : 'visit';
    if (st !== c.serviceType || ev.dayOfWeek !== d) return false;
    if (st === 'visit' && String(ev.category || '') !== c.category) return false;
    if (String(ev.startTime || '') !== c.start || String(ev.endTime || '') !== c.end) return false;
    if (st === 'daycare' && c.bathing !== null && c.bathing !== undefined && (ev.bathing === true) !== c.bathing) return false;
    return true;
  }
  /* 週間計画の照らし。evs は予定の並び・null（週間計画にこの方がいない）・'stale'（確かめる日の時点の計画が残っていない）、
     known は週間計画の材料そのものがあるか（無い＝新しい保存先へ切り替える前）。units は {予定の id: 単位}（受け口 cs-units の答え）か null（数えられない）。
     add・change: 書いた曜日ごとに、種類・区分・時間・入浴の同じ予定があり、その単位が 0 より大きい（単位が 0・無い時は「確かめられない」＝要支援の
     通所など受け口が数えない介護度で「反映されていない」と言わないため）。change はさらに、同じ種類（訪問は区分も）の書いた曜日でない予定が
     残っていれば反映されていない（変更は今の予定を外して入れるため）。stop: 外す条件に合う予定が無い */
  function planJudge(c, evs, units, mp, known) {
    if (evs === 'stale') return { state: 'unknown', why: '確かめる日より後に週間計画を直したため、その時点の計画を確かめられません' };
    if (!evs) {
      if (known && c.op !== 'stop') return { state: 'ng', why: '週間計画にこの方の予定がありません' };
      return known ? { state: 'ok', why: '' } : { state: 'none', why: '週間計画を読めません' };
    }
    if (c.op === 'stop') {
      var left = mp.matchEvents(evs, c);
      return left.length ? { state: 'ng', why: '中止した予定が週間計画に残っています（' + left.length + '件）' } : { state: 'ok', why: '' };
    }
    var dn = function (a) { return a.map(function (d) { return '月火水木金土日'.charAt(d); }).join('・'); };
    var miss = [], nounit = [];
    c.days.forEach(function (d) {
      var hit = evs.filter(function (e) { return sameEv(e, c, d); });
      if (!hit.length) { miss.push(d); return; }
      if (!units || !hit.some(function (e) { var u = units[String(e.id)]; return typeof u === 'number' && u > 0; })) nounit.push(d);
    });
    if (miss.length) return { state: 'ng', why: dn(miss) + 'の予定が週間計画にありません' };
    if (c.op === 'change') {
      var old = evs.filter(function (e) {
        var st = e.serviceType === 'daycare' ? 'daycare' : 'visit';
        if (st !== c.serviceType || (st === 'visit' && c.category && String(e.category || '') !== c.category)) return false;
        return !c.days.some(function (d) { return sameEv(e, c, d); });
      });
      if (old.length) return { state: 'ng', why: '変更の前の予定が週間計画に残っています（' + old.length + '件）' };
    }
    if (nounit.length) return { state: 'unknown', why: units ? dn(nounit) + 'の予定の単位を数えられませんでした' : '単位を数えられませんでした' };
    return { state: 'ok', why: '' };
  }
  /* 実施の記録の照らし（通所介護だけ）。rows はデイの名簿と出欠 [{d, s, e, b, roster, att}]。
     来た日は出欠が「来た」の日だけで数える（デイ利用表の名簿はその日の週間計画の写しなので、来た証にしない・反証レビュー 2026-12-15）。
     期間に出欠の記録（来た・休み）が1つも無い時は照らさない */
  function execJudge(c, rows, from, to) {
    if (c.serviceType !== 'daycare') return { state: 'none', why: '訪問介護は実施の記録がありません' };
    var inWin = (Array.isArray(rows) ? rows : []).filter(function (r) { return r && ymdOk(String(r.d || '')) && r.d >= from && r.d < to && (r.att === 'in' || r.att === 'absent'); });
    if (!inWin.length) return { state: 'none', why: 'この期間のデイの出欠の記録がありません' };
    var came = function (r) { return r.att === 'in'; };
    if (c.op === 'stop') {
      var hit = inWin.filter(function (r) { return came(r) && (!c.days.length || c.days.indexOf(dowOf(r.d)) >= 0); });
      return hit.length ? { state: 'ng', why: '中止の後もデイに来た日があります（' + hit.length + '日）' } : { state: 'ok', why: '' };
    }
    var miss = c.days.filter(function (d) { return !inWin.some(function (r) { return came(r) && dowOf(r.d) === d; }); });
    if (miss.length) return { state: 'ng', why: miss.map(function (d) { return '月火水木金土日'.charAt(d); }).join('・') + 'にデイへ来た記録がありません' };
    return { state: 'ok', why: '' };
  }
  /* 照らす変更の一覧を作る。src は cm_reflect_src の答え、mp は MeetingPlanCalc、unitsBy は {item.ukey: {予定の id: 単位}}（無い時は数え中）。
     戻り値 [{id, mid, held, cand, key, start, check, status, plan, exec, ukey}]。status:
       wait 確かめる日がまだ・replaced 後の会議で同じサービスを決め直した・ok 反映された・ng 反映されていない・unknown 確かめられない */
  function reflectItems(src, mp, today, unitsBy) {
    if (!src || typeof src !== 'object' || !Array.isArray(src.meetings) || !mp || !ymdOk(today)) return null;
    var planBy = {};
    if (src.plan && Array.isArray(src.plan.residents)) src.plan.residents.forEach(function (p) { if (p && typeof p.mid === 'string' && !planBy[p.mid]) planBy[p.mid] = p; });
    var day = src.day && typeof src.day === 'object' ? src.day : {};
    var all = [];
    src.meetings.forEach(function (m) {
      if (!m || typeof m.mid !== 'string' || (typeof m.id !== 'string' && typeof m.id !== 'number') || !ymdOk(String(m.held || ''))) return;
      var ex;
      try { ex = mp.extract(String(m.conclusion || ''), m.held); } catch (e) { return; }
      (ex && Array.isArray(ex.cands) ? ex.cands : []).forEach(function (raw) {
        if (!raw || raw.ok === false) return;
        var c = mp.normCand(raw);
        if (!c) return;
        var start = c.from || m.held;
        all.push({ id: String(m.id), mid: m.mid, held: m.held, cand: c, key: reflectKey(c), start: start, check: addMonths(start, 1) });
      });
    });
    /* 後の会議が決め直した＝同じ種類（訪問は区分も）で、後の会議の変更が「変更」（今の予定を外して入れ直す）か、曜日が重なる（曜日を書かない中止は全部）。
       別の曜日を足しただけの後の追加では、前の変更を外さない（反証レビュー 2026-12-15） */
    var same = function (a, b) {
      if (a.serviceType !== b.serviceType || (a.serviceType === 'visit' && a.category && b.category && a.category !== b.category)) return false;
      if (a.op === 'change' || (a.op === 'stop' && !a.days.length)) return true;
      return a.days.some(function (d) { return b.days.indexOf(d) >= 0; });
    };
    all.forEach(function (it) {
      it.ukey = it.id + '@' + it.check;
      if (all.some(function (o) { return o !== it && o.id === it.id && o.held > it.held && same(o.cand, it.cand); })) { it.status = 'replaced'; return; }
      if (it.check > today) { it.status = 'wait'; return; }
      var pr = planBy[it.id];
      it.events = planEventsAt(pr, it.check);
      it.plan = planJudge(it.cand, pr ? it.events : null, unitsBy && unitsBy[it.ukey] ? unitsBy[it.ukey] : null, mp, !!(src.plan && Array.isArray(src.plan.residents)));
      it.exec = execJudge(it.cand, day[it.id], it.start, it.check);
      it.status = it.plan.state === 'ng' || it.exec.state === 'ng' ? 'ng'
        : it.plan.state === 'ok' ? 'ok' : 'unknown';
    });
    all.sort(function (a, b) { return a.check < b.check ? -1 : a.check > b.check ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    return all;
  }
  /* 受け口 cs-units へ送る本文（確かめる日の月ごと・方×確かめる日ごとに1人分）。番号・介護度・負担割合・福祉用具と予定の7項目だけ。
     戻り値 [{ym, body}]。residents の id は item.ukey（答えの鍵にする） */
  function reflectUnitsReq(items, src) {
    if (!Array.isArray(items) || !src || !src.plan || !Array.isArray(src.plan.residents)) return [];
    var planBy = {};
    src.plan.residents.forEach(function (p) { if (p && typeof p.mid === 'string' && !planBy[p.mid]) planBy[p.mid] = p; });
    var byYm = {}, seen = {};
    items.forEach(function (it) {
      if (!it || it.status === 'wait' || it.status === 'replaced' || it.cand.op === 'stop' || seen[it.ukey]) return;
      var pr = planBy[it.id];
      if (!pr || !Array.isArray(it.events) || it.plan && it.plan.state === 'ng') return;   // 予定が無い・前の予定が残る変更は数えるまでもなく反映されていない
      seen[it.ukey] = true;
      var ym = it.check.slice(0, 7);
      if (!byYm[ym]) byYm[ym] = { ym: ym, body: { ym: ym, asOf: it.check, rateMaster: src.plan.rateMaster || undefined, office: src.plan.office || undefined, residents: [] } };
      byYm[ym].body.residents.push({ id: it.ukey, masterId: it.id, careLevel: pr.careLevel || '', copayRate: pr.copayRate, welfareEquipUnits: pr.welfareEquipUnits,
        events: it.events.map(function (e) { return { id: e.id, dayOfWeek: e.dayOfWeek, serviceType: e.serviceType, category: e.category, startTime: e.startTime, endTime: e.endTime, bathing: e.bathing === true }; }) });
    });
    return Object.keys(byYm).sort().map(function (k) { return byYm[k]; });
  }
  /* 受け口の答えから {ukey: {予定の id: 単位}} を作る。形の違う答えは捨てる */
  function reflectUnitsOf(ans) {
    var out = {};
    if (!ans || ans.ok !== true || !ans.residents || typeof ans.residents !== 'object') return out;
    Object.keys(ans.residents).forEach(function (k) {
      var r = ans.residents[k];
      if (!r || r.ok !== true || !r.events || typeof r.events !== 'object') return;
      var m = {};
      Object.keys(r.events).forEach(function (eid) { var u = r.events[eid] && r.events[eid].units; if (typeof u === 'number' && isFinite(u)) m[eid] = u; });
      out[k] = m;
    });
    return out;
  }
  /* 札と一覧の数: ng（反映されていない）のうち人の記録の無い数 n（札）・理由を残した数 reasoned・反映を確かめた数 checked。
     ok・unknown・wait・replaced の数も返す。rec は items に付ける */
  /* carryRows（任意・cm_carry_list の行）がある時は、会議で決めたこと（続ける・やめる・形を変える）を it.carry に付け、
     人の記録の無い反映されていない変更のうち会議で決めた物は n に入れず decided に数える（2026-12-16・仮置き） */
  function reflectSummary(items, recRows, carryRows) {
    if (!Array.isArray(items)) return null;
    var rm = reflectRecMap(recRows), cm = carryRecMap(carryRows), s = { n: 0, reasoned: 0, checked: 0, decided: 0, ok: 0, unknown: 0, wait: 0, replaced: 0, list: [] };
    items.forEach(function (it) {
      it.rec = rm[reflectRecKey(it.id, it.mid, it.key)] || null;
      it.carry = cm[reflectRecKey(it.id, it.mid, it.key)] || null;
      if (it.status === 'wait') { s.wait++; return; }
      if (it.status === 'replaced') { s.replaced++; return; }
      if (it.rec && it.rec.state === 'ok') s.checked++;
      else if (it.rec && it.rec.state === 'reason') s.reasoned++;
      else if (it.status === 'ng' && it.carry) s.decided++;
      else if (it.status === 'ng') s.n++;
      else if (it.status === 'ok') s.ok++;
      else s.unknown++;
      s.list.push(it);
    });
    return s;
  }

  /* ── 前回決めて反映されていない変更と、次の会議で決めたこと（2026-12-16 本人指示・語・数え方の細部は仮置き）──
     反映の照らし（reflectItems・reflectSummary）で「反映されていない」（ng）になった変更のうち、反映しなかった理由が「その他」か
     人の記録の無い物を、その方の次回の会議の候補日の窓に並べる。次の会議で決めたこと（続ける・やめる・形を変える）は
     共通 DB（統合 0225）の cm_carry_log に残す（cm_carry_list の行 {id, mid, key, decision, date}）。
     ★氏名は扱わない（番号・日付・決まった語だけ）。外部の AI へは送らない */
  var CARRY_DECISIONS = [
    { code: 'keep', label: '続ける' },
    { code: 'stop', label: 'やめる' },
    { code: 'change', label: '形を変える' }
  ];
  function carryDecisionLabel(code) { for (var i = 0; i < CARRY_DECISIONS.length; i++) if (CARRY_DECISIONS[i].code === code) return CARRY_DECISIONS[i].label; return ''; }
  /* 会議で決めたことの一覧を鍵の表にする。形の違う行は捨てる */
  function carryRecMap(rows) {
    var m = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || (typeof r.id !== 'string' && typeof r.id !== 'number') || typeof r.mid !== 'string' || typeof r.key !== 'string') return;
      if (!ymdOk(String(r.date || '')) || !carryDecisionLabel(r.decision)) return;
      m[reflectRecKey(r.id, r.mid, r.key)] = { decision: r.decision, date: String(r.date) };
    });
    return m;
  }
  /* 並べる変更: reflectSummary を通した items のうち、id の方の、反映されていない（ng）変更で、人の記録が無いか理由が「その他」の物。
     会議で決めた物も含める（it.carry で見分ける）。前回の会議の開催日の古い順・確かめる日の順 */
  function carryItems(items, id) {
    if (!Array.isArray(items)) return [];
    var k = String(id == null ? '' : id);
    return items.filter(function (it) {
      return it && it.id === k && it.status === 'ng' && (!it.rec || (it.rec.state === 'reason' && it.rec.reason === 'other'));
    }).sort(function (a, b) { return a.held < b.held ? -1 : a.held > b.held ? 1 : a.check < b.check ? -1 : a.check > b.check ? 1 : 0; });
  }
  /* 招集の文・下書きの議題に載せる1行（氏名は入れない）。mp は MeetingPlanCalc（summary を使う） */
  function carryAgendaLine(it, mp) {
    if (!it || !it.cand || !ymdOk(String(it.held || ''))) return '';
    var d = (+it.held.slice(5, 7)) + '月' + (+it.held.slice(8, 10)) + '日';
    var what = mp && typeof mp.summary === 'function' ? mp.summary(it.cand) : '';
    return '前回（' + d + '）決めて反映されていない変更：' + what + '（続ける・やめる・形を変えるを決める）';
  }
  /* 月ごとの反映率（確かめる日の月で数える・今月を含めて months か月・既定 12）。
     数えるのは照らせた変更だけ: 反映された＝照らしが ok か「反映を確かめた」の記録がある・反映されていない＝照らしが ng で「反映を確かめた」の記録が無い。
     確かめる日がまだ（wait）・後の会議で決め直した（replaced）・確かめられない（unknown で記録の無い物）は数えない。
     rate は 反映された÷（反映された＋反映されていない）の整数の百分率（数えた変更が無い月は null）。
     会議で決めたこと（keep・stop・change）は割合に入れず、決めた日の月で件数を並べる。戻り値は新しい月から */
  function reflectRate(items, recRows, carryRows, today, months) {
    if (!Array.isArray(items) || !ymdOk(today)) return null;
    var n = months > 0 ? Math.min(Math.floor(months), 36) : 12, rm = reflectRecMap(recRows), by = {}, keys = [];
    var y = +today.slice(0, 4), m = +today.slice(5, 7);
    for (var i = 0; i < n; i++) {
      var ym = y + '-' + ('0' + m).slice(-2);
      keys.push(ym); by[ym] = { ym: ym, total: 0, ok: 0, ng: 0, rate: null, keep: 0, stop: 0, change: 0 };
      if (--m < 1) { m = 12; y--; }
    }
    items.forEach(function (it) {
      if (!it || it.status === 'wait' || it.status === 'replaced' || !ymdOk(String(it.check || ''))) return;
      var b = by[it.check.slice(0, 7)];
      if (!b) return;
      var rec = rm[reflectRecKey(it.id, it.mid, it.key)];
      if (it.status === 'ok' || (rec && rec.state === 'ok')) { b.total++; b.ok++; }
      else if (it.status === 'ng') { b.total++; b.ng++; }
    });
    var cm = carryRecMap(carryRows);
    Object.keys(cm).forEach(function (k) { var c = cm[k], b = by[c.date.slice(0, 7)]; if (b) b[c.decision]++; });
    return keys.map(function (k) { var b = by[k]; if (b.total) b.rate = Math.floor(b.ok * 100 / b.total); return b; });
  }

  /* ── 出席できない方への照会（2026-12-20 本人指示・文と位置は仮置き） ──
     次回の担当者会議の候補日の窓から、出席できない事業所・主治医ごとに照会の文（会議の目的・検討する項目・回答の期限・回答の欄）を組む。
     届いた回答は、記録の「検討した項目」に決まった印の行（【照会】YYYY-MM-DD 相手：要点）として入れ、紙ではその行だけを
     「会議に出席できない場合の照会」の欄に分けて刷る（記録に欄を足さない）。
     出した照会の台帳（共通 DB）に持つのは 利用者No・会議の日・相手の印（氏名から作る意味のない印）・相手の種類・出した日・回答の期限・回答の日 だけ。
     ★氏名・要点・照会の文は台帳に送らない・端末と URL に残さない。外部の AI へは送らない（この部品は文字を組むだけ） */
  var INQ_KINDS = [{ code: 'office', label: '事業所' }, { code: 'doctor', label: '主治医' }];
  function inqKindLabel(code) { for (var i = 0; i < INQ_KINDS.length; i++) if (INQ_KINDS[i].code === code) return INQ_KINDS[i].label; return ''; }
  var INQ_DOCTOR_RE = /医師|主治医|医院|クリニック|病院|診療所|(^|[^A-Za-z])D[rR](?![A-Za-z])/;   // Dr・DR は大文字の D で始まる語の時だけ（Andrew・children・Drive は事業所・2026-12-20 反証レビュー）
  function inqKindGuess(role, name) { return INQ_DOCTOR_RE.test(nfkc(role) + '|' + nfkc(name)) ? 'doctor' : 'office'; }
  /* 相手の印: attKey と同じ整え方の「所属|氏名」を、reflectKey と同じ fnv で 16 文字（0-9a-f）にする。所属も氏名も空なら '' */
  function inqKey(role, name) {
    var n = function (s) { return nfkc(s).replace(/\s+/g, ''); };
    var r = n(role), m = n(name);
    if (!r && !m) return '';
    var s = r + '|' + m;
    return fnv(s, 2166136261) + fnv(s, 3141592653);
  }
  var INQ_PURPOSE = {
    '認定の更新': '要介護認定の更新に合わせて、ケアプランを見直すため',
    '区分変更': '要介護度の変更に合わせて、ケアプランを見直すため',
    '退院・退所': '退院に合わせて、ケアプランを見直すため',
    '新規': 'ケアプランの原案について、ご意見を伺うため',
    '状態の変化': '心身の状態の変化に合わせて、ケアプランを見直すため'
  };
  function inqPurpose(reason, interval) {
    var k = String(reason == null ? '' : reason);
    if (Object.prototype.hasOwnProperty.call(INQ_PURPOSE, k)) return INQ_PURPOSE[k];
    if (interval === true) return '前回の会議から6か月になるのに合わせて、ケアプランを評価し見直すため';
    return 'ケアプランについて、担当の皆様のご意見を伺うため';
  }
  /* 回答の期限の既定: 会議の3日前。それが今日より前なら今日。会議の日が今日より前・形が違う時は今日の7日後（today が日付でない時は ''） */
  function inqDueDefault(meetDate, today) {
    if (!ymdOk(String(today || ''))) return '';
    if (!ymdOk(String(meetDate || '')) || String(meetDate) < String(today)) return addDays(today, 7);
    var d = addDays(meetDate, -3);
    return d < today ? today : d;
  }
  function inqLines_(s) { return String(s == null ? '' : s).split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function inqTo_(to) {
    to = to || {};
    var role = String(to.role == null ? '' : to.role).trim(), name = String(to.name == null ? '' : to.name).trim();
    var kind = inqKindLabel(to.kind) ? to.kind : inqKindGuess(role, name);
    return { role: role, name: name, kind: kind };
  }
  function inqAddress_(t) {
    if (t.kind === 'doctor') return t.role && t.name ? t.role + '　' + t.name + '先生' : t.role ? t.role + '　主治医の先生' : t.name + '先生';
    return t.role && t.name ? t.role + '　' + t.name + '様' : t.role ? t.role + '　ご担当者様' : t.name + '様';
  }
  var INQ_TITLE = 'サービス担当者会議に係る照会（依頼）';
  var INQ_ANSWER = { title: '回答の欄', rows: ['回答日　　　　年　　　月　　　日', '所属（職種）・氏名', 'ご意見・サービスを行ううえで留意すること'] };
  /* 照会の文（1通）。o = {facility, sender, resident, to:{role,name,kind}, date, timeText, place, purpose, agenda, ask, due, issued}
     戻り値 {ok:true, title, titleAt, issuedAt, toAt, lines, answer} か {ok:false, why}。回答の欄は lines に入れず answer で返す（紙と PDF が罫線の枠を描く） */
  function inquiryText(o) {
    o = o || {};
    var name = String(o.resident || '').trim();
    if (!name) return { ok: false, why: '開いている方の氏名がありません' };
    if (!ymdOk(String(o.date || ''))) return { ok: false, why: '日付を入れてください（YYYY-MM-DD）' };
    var to = inqTo_(o.to);
    if (!to.role && !to.name) return { ok: false, why: '照会する相手を選んでください' };
    var due = String(o.due || ''), issued = String(o.issued || ''), hasIss = ymdOk(issued);
    if (!ymdOk(due)) return { ok: false, why: '回答の期限を入れてください' };
    if (hasIss && due < issued) return { ok: false, why: '回答の期限が、出す日より前です' };
    var fac = String(o.facility || '').trim(), sender = String(o.sender || '').trim();
    var time = String(o.timeText || '').trim(), place = String(o.place || '').trim(), purpose = String(o.purpose || '').trim();
    var agenda = String(o.agenda || '').split(/\r?\n/).map(function (x) { return x.replace(/^[・\-\s]+/, '').trim(); }).filter(Boolean);
    var ask = inqLines_(o.ask);
    var L = [];
    if (hasIss) L.push(jaDate(issued).replace(/（.）$/, ''));
    var toAt = L.length;
    L.push(inqAddress_(to), '');
    if (fac) L.push(fac);
    if (sender) L.push('担当　' + sender);
    if (fac || sender) L.push('');
    var at = L.length;
    L.push(INQ_TITLE, '');
    L.push('お世話になっております。');
    L.push(name + '様のサービス担当者会議を、下記のとおり開きます。');
    L.push('ご出席が難しいと伺っておりますので、書面でご意見をいただけますと幸いです。');
    L.push('お忙しいところ恐れ入りますが、' + jaDate(due) + 'までに、下の回答の欄にご記入のうえお返しくださいますよう、どうぞ宜しくお願いいたします。');
    L.push('', '記', '');
    L.push('会議の日時　' + jaDate(o.date) + (time ? '　' + time : ''));
    L.push('場所　' + (place || '（決まり次第お知らせします）'));
    L.push('会議の目的　' + (purpose || inqPurpose('', false)));
    L.push('検討する項目');
    (agenda.length ? agenda : ['（決まり次第お知らせします）']).forEach(function (x) { L.push('　・' + x); });
    if (ask.length) { L.push('特に伺いたいこと'); ask.forEach(function (x) { L.push('　' + x); }); }
    L.push('回答の期限　' + jaDate(due));
    L.push('', '以上');
    return { ok: true, title: INQ_TITLE, titleAt: at, issuedAt: hasIss ? 0 : -1, toAt: toAt, lines: L,
      answer: { title: INQ_ANSWER.title, rows: INQ_ANSWER.rows.slice() } };
  }
  /* PDF のファイル名（氏名・相手の名前を入れない） */
  function inqFileName(date) {
    var d = String(date || '');
    return '担当者会議の照会_' + (ymdOk(d) ? d.replace(/-/g, '') : 'nodate') + '.pdf';
  }
  /* ── PDF に描く指示（A4 縦・150dpi・med-trace-calc.js の layout と同じ op の形）──
     docs: inquiryText の答え（ok:true の物）の並び。1通ごとにページを改める。measure(text, size, bold) は外から渡す（端末の書体で測る）。
     題は中央・太字、日付と「以上」は右寄せ、「記」は中央。回答の欄は題・3行と、紙の下までの枠（最低でも紙の高さの 1/4）。
     長い議題で1枚に入らない時は次のページへ続ける（頭に「（続き）」）。戻り値 {w, h, pages:[[op…]]} */
  var IQ = { W: 1240, H: 1754, ML: 130, MR: 130, MT: 100, MB: 100, title: 34, body: 23, small: 20, LH: 37 };
  function iqWrap_(text, maxW, size, measure, bold) {
    var out = [], cur = '', chars = Array.from ? Array.from(String(text)) : String(text).split('');
    if (!chars.length) return [''];
    for (var i = 0; i < chars.length; i++) {
      var nx = cur + chars[i];
      if (cur && measure(nx, size, !!bold) > maxW) { out.push(cur); cur = chars[i]; } else cur = nx;
    }
    out.push(cur);
    return out;
  }
  function inquiryLayout(docs, measure) {
    var W = IQ.W, H = IQ.H, ML = IQ.ML, RIGHT = W - IQ.MR, CW = RIGHT - ML, BOTTOM = H - IQ.MB, LH = IQ.LH;
    var pages = [], ops = null, y = 0;
    function T(x, yy, s, text, al, b) { ops.push({ t: 'text', x: x, y: yy, s: s, b: !!b, al: al || 'l', text: String(text) }); }
    function L(x1, y1, x2, y2, w) { ops.push({ t: 'line', x1: x1, y1: y1, x2: x2, y2: y2, w: w || 1 }); }
    function page(cont) {
      ops = []; pages.push(ops); y = IQ.MT + LH;
      if (cont) { T(ML, IQ.MT, IQ.small, INQ_TITLE + '（続き）'); L(ML, IQ.MT + 14, RIGHT, IQ.MT + 14, 1); y = IQ.MT + 70; }
    }
    function need(h) { if (y + h > BOTTOM) page(true); }
    (Array.isArray(docs) ? docs : []).forEach(function (d) {
      if (!d || d.ok !== true || !Array.isArray(d.lines)) return;
      page(false);
      d.lines.forEach(function (ln, i) {
        ln = String(ln);
        if (i === d.titleAt) { need(LH * 2); y += 14; T(W / 2, y, IQ.title, ln, 'c', true); y += LH + 14; return; }
        if (ln === '') { y += Math.round(LH * 0.5); return; }
        if (i === d.issuedAt || ln === '以上') { need(LH); T(RIGHT, y, IQ.body, ln, 'r'); y += LH; return; }
        if (ln === '記') { need(LH); T(W / 2, y, IQ.body, ln, 'c'); y += LH; return; }
        var m = /^(　・|　)/.exec(ln), pre = m ? m[1] : '', pw = pre ? measure(pre, IQ.body, false) : 0;
        iqWrap_(ln.slice(pre.length), CW - pw, IQ.body, measure, false).forEach(function (part, k) {
          need(LH);
          T(ML + (k === 0 ? 0 : pw), y, IQ.body, k === 0 ? pre + part : part, 'l', i === d.toAt);
          y += LH;
        });
      });
      /* 回答の欄（紙の下まで・最低 H/4。入らなければ次のページへ） */
      var a = d.answer && Array.isArray(d.answer.rows) ? d.answer : INQ_ANSWER;
      y += Math.round(LH * 0.4);
      if (BOTTOM - y < Math.ceil(H / 4)) page(true);
      T(ML, y, IQ.body, a.title || INQ_ANSWER.title, 'l', true);
      var top = y + 16, rowH = LH + 22, ry = top;
      L(ML, top, RIGHT, top, 2); L(ML, BOTTOM, RIGHT, BOTTOM, 2); L(ML, top, ML, BOTTOM, 2); L(RIGHT, top, RIGHT, BOTTOM, 2);
      a.rows.forEach(function (r, k) {
        T(ML + 16, ry + LH, IQ.small + 2, String(r));
        ry += rowH;
        if (k < a.rows.length - 1) L(ML, ry, RIGHT, ry, 1);
      });
      y = BOTTOM;
    });
    return { w: W, h: H, pages: pages };
  }
  /* ── 記録の中の照会の回答の行 ── */
  var INQ_MARK = '【照会】';
  var INQ_WHO_MAX = 80, INQ_GIST_MAX = 300;
  function inqLine(o) {
    o = o || {};
    var date = String(o.date || '');
    if (!ymdOk(date)) return { ok: false, why: '回答の日を入れてください' };
    var who = String(o.who == null ? '' : o.who).trim().replace(/[\r\n]+/g, ' ').replace(/：/g, ':');
    if (!who) return { ok: false, why: '相手を入れてください' };
    if (who.length > INQ_WHO_MAX) return { ok: false, why: '相手は80字までです' };
    var gist = String(o.gist == null ? '' : o.gist).replace(/[\r\n]+/g, ' ').trim();
    if (!gist) return { ok: false, why: '要点を入れてください' };
    if (gist.length > INQ_GIST_MAX) return { ok: false, why: '要点は300字までです' };
    return { ok: true, line: INQ_MARK + date + ' ' + who + '：' + gist };
  }
  var INQ_HEAD_RE = /^\s*【照会】/, INQ_LINE_RE = /^\s*【照会】(\d{4}-\d{2}-\d{2}) ([^：]+)：([\s\S]*)$/;
  function inqSplit(items) {
    var rest = [], list = [];
    String(items == null ? '' : items).split(/\r?\n/).forEach(function (l) {
      if (!INQ_HEAD_RE.test(l)) { rest.push(l); return; }
      var m = INQ_LINE_RE.exec(l);
      if (m && ymdOk(m[1]) && m[2].trim()) list.push({ date: m[1], who: m[2].trim(), gist: m[3].trim(), raw: l });
      else list.push({ date: '', who: '', gist: l.replace(INQ_HEAD_RE, '').trim(), raw: l });
    });
    while (rest.length && !rest[0].trim()) rest.shift();
    while (rest.length && !rest[rest.length - 1].trim()) rest.pop();
    return { rest: rest.join('\n'), list: list };
  }
  var INQ_ITEMS_MAX = 2000;
  function inqAppend(items, line, max) {
    var base = String(items == null ? '' : items), ln = String(line == null ? '' : line), lim = max > 0 ? max : INQ_ITEMS_MAX;
    var sp = function (s) { return s.replace(/\s+/g, ' ').trim(); }, key = sp(ln);
    if (!key) return { ok: false, why: '入れる行がありません' };
    if (base.split(/\r?\n/).some(function (l) { return sp(l) === key; })) return { ok: true, items: base, dup: true };
    var next = base + (base && !/\n$/.test(base) ? '\n' : '') + ln;
    if (next.length > lim) return { ok: false, why: '「検討した項目」が上限の文字数を超えるため、入れられません（今の文を短くしてください）' };
    return { ok: true, items: next, dup: false };
  }
  function inqRemove(items, raw) {
    var ls = String(items == null ? '' : items).split(/\r?\n/), i = ls.indexOf(String(raw));
    if (i < 0) return String(items == null ? '' : items);
    ls.splice(i, 1);
    return ls.join('\n');
  }
  /* ── 出した照会の台帳（共通 DB の cm_inq_list の行） ── */
  var INQ_ID_RE = /^[0-9A-Za-z_-]{1,40}$/, INQ_KEY_RE = /^[0-9a-z]{4,40}$/;
  function inqRows(ans) {
    if (!ans || typeof ans !== 'object' || ans.ok !== true || !Array.isArray(ans.rows)) return null;
    var out = [];
    ans.rows.forEach(function (r) {
      if (!r || typeof r !== 'object' || (typeof r.id !== 'string' && typeof r.id !== 'number') || !INQ_ID_RE.test(String(r.id))) return;
      if (!ymdOk(String(r.date || '')) || typeof r.key !== 'string' || !INQ_KEY_RE.test(r.key) || !inqKindLabel(r.kind)) return;
      if ((r.state !== 'sent' && r.state !== 'answered') || !ymdOk(String(r.sent || '')) || !ymdOk(String(r.due || ''))) return;
      var an = r.state === 'answered' ? String(r.ans || '') : '';
      if (r.state === 'answered' && !ymdOk(an)) return;
      out.push({ id: String(r.id), date: String(r.date), key: r.key, kind: r.kind, state: r.state, sent: String(r.sent), due: String(r.due), ans: an });
    });
    return out;
  }
  function inqOver_(r, today) { return r.state === 'sent' && r.due < today ? daysBetween(r.due, today) : 0; }
  /* その方の行: 回答待ちを先・会議の日の新しい順。回答ありは会議の日が今日の90日前より新しい分だけ。各行に over（期限を過ぎた日数） */
  function inqOf(rows, id, today) {
    if (!Array.isArray(rows) || !ymdOk(String(today || ''))) return [];
    var k = String(id == null ? '' : id), from = addDays(today, -90);
    return rows.filter(function (r) { return r && r.id === k && (r.state === 'sent' || (r.state === 'answered' && r.date > from)); })
      .map(function (r) { return { id: r.id, date: r.date, key: r.key, kind: r.kind, state: r.state, sent: r.sent, due: r.due, ans: r.ans, over: inqOver_(r, today) }; })
      .sort(function (a, b) {
        if (a.state !== b.state) return a.state === 'sent' ? -1 : 1;
        return a.date !== b.date ? (a.date < b.date ? 1 : -1) : (a.due < b.due ? -1 : a.due > b.due ? 1 : 0);
      });
  }
  /* 在籍の方（active!==false）の、回答待ちで期限が今日より前の通数（期限の当日は数えない）。list は過ぎた日数の多い順 */
  function inqSummary(rows, residents, today) {
    if (!Array.isArray(rows) || !ymdOk(String(today || ''))) return null;
    var act = {};
    (Array.isArray(residents) ? residents : []).forEach(function (r) { if (r && r.active !== false && r.masterId != null) act[String(r.masterId)] = true; });
    var list = rows.filter(function (r) { return r && r.state === 'sent' && act[r.id] === true && r.due < today; })
      .map(function (r) { return { id: r.id, date: r.date, key: r.key, kind: r.kind, sent: r.sent, due: r.due, over: inqOver_(r, today) }; })
      .sort(function (a, b) { return b.over - a.over || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0); });
    return { n: list.length, list: list };
  }

  var api = { VERSION: VERSION, FIELDS: FIELDS, KINDS: KINDS, ATTENDEE_MAX: ATTENDEE_MAX, ATTENDEE_LEN: ATTENDEE_LEN, ATTENDEE_PRINT: ATTENDEE_PRINT, INPUT_MAX: INPUT_MAX,
    parse: parse, guess: guess, guessApply: guessApply, guessHead: guessHead, normDate: normDate, normTime: normTime, normCount: normCount, normKind: normKind, parseAttendees: parseAttendees,
    residentMatch: residentMatch, checkSave: checkSave, checkFinal: checkFinal, finalGaps: finalGaps, flowSteps: flowSteps, printAttRows: printAttRows, bulkRemoveTargets: bulkRemoveTargets, dueAlerts: dueAlerts, lastHeld: lastHeld, menuDueSummary: menuDueSummary, changeHist: changeHist, nextCandidates: nextCandidates, certAppsMap: certAppsMap, inviteText: inviteText, agendaDraft: agendaDraft, jaDate: jaDate,
    addMonths: addMonths, todayJST: todayJST, hospitalState: hospitalState, lastCareChange: lastCareChange,
    attKey: attKey, attendeeCandidates: attendeeCandidates,
    LATE_REASONS: LATE_REASONS, LATE_KINDS: LATE_KINDS, lateReasonLabel: lateReasonLabel, lateKey: lateKey, lateMap: lateMap, overdueOf: overdueOf, lateSummary: lateSummary, dueEvents: dueEvents, monthlyOnTime: monthlyOnTime, onTimeReport: onTimeReport, dueKindLabel: dueKindLabel,
    IMP_ROWS_MAX: IMP_ROWS_MAX, IMP_BYTES_MAX: IMP_BYTES_MAX, IMP_STATUSES: IMP_STATUSES,
    impTable: impTable, impDecode: impDecode, impGuessCols: impGuessCols, impDate: impDate, impRow: impRow, impPlan: impPlan, impKey: impKey,
    REFLECT_REASONS: REFLECT_REASONS, reflectReasonLabel: reflectReasonLabel, reflectRange: reflectRange, reflectKey: reflectKey, reflectRecKey: reflectRecKey, reflectRecMap: reflectRecMap,
    reflectItems: reflectItems, reflectUnitsReq: reflectUnitsReq, reflectUnitsOf: reflectUnitsOf, reflectSummary: reflectSummary,
    CARRY_DECISIONS: CARRY_DECISIONS, carryDecisionLabel: carryDecisionLabel, carryRecMap: carryRecMap, carryItems: carryItems, carryAgendaLine: carryAgendaLine, reflectRate: reflectRate,
    INQ_KINDS: INQ_KINDS, INQ_MARK: INQ_MARK, inqKindLabel: inqKindLabel, inqKindGuess: inqKindGuess, inqKey: inqKey, inqPurpose: inqPurpose, inqDueDefault: inqDueDefault,
    inquiryText: inquiryText, inqFileName: inqFileName, inquiryLayout: inquiryLayout, inqLine: inqLine, inqSplit: inqSplit, inqAppend: inqAppend, inqRemove: inqRemove,
    inqRows: inqRows, inqOf: inqOf, inqSummary: inqSummary };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CareMeetingCalc = api;
})(typeof window !== 'undefined' ? window : this);
