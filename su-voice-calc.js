/* su-voice-calc.js — 「話して残す」の純関数（2026-12-23 本人指示・文と日数の既定は仮置き）。
   保管の日数の読み方・勤務帯の既定・直した字の数・直した率・共通 DB の答えの形の確かめ。画面・通信・端末の控えには触れない。
   試験は check/unit/su_voice_calc_test.js */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else if (!root.VoiceCalc) root.VoiceCalc = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var DEF = { audioDays: 7, draftDays: 14 };
  var LIM = { audioDays: [0, 30], draftDays: [1, 60] };
  var MAX_SECS = 180;                 // 1回に話せる長さ（共通 DB の上限は300秒）
  var LATE_MS = 30 * 60000;           // これより長く文字にならない録音があれば、Mac の側が止まっているかもしれないと知らせる
  var SHIFTS = [['day', '日勤'], ['night', '夜勤'], ['daycare', 'デイ']];

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function okDay(k, v) { return typeof v === 'number' && Math.floor(v) === v && v >= LIM[k][0] && v <= LIM[k][1]; }

  /* 施設情報の voiceNote {audioDays, draftDays} の崩れた所の名前（公開の前の確かめと同じ物を使う）。無い（null）は崩れではない */
  function checkSection(sec) {
    if (sec == null) return [];
    if (!isObj(sec)) return ['voiceNote'];
    var bad = [];
    Object.keys(sec).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(DEF, k) || !okDay(k, sec[k])) bad.push(k); });
    return bad;
  }
  /* 使う日数。崩れた欄だけ既定に戻す */
  function policyOf(sec) {
    var out = { audioDays: DEF.audioDays, draftDays: DEF.draftDays };
    if (isObj(sec)) Object.keys(DEF).forEach(function (k) { if (okDay(k, sec[k])) out[k] = sec[k]; });
    return out;
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function jst(ms) { return new Date(ms + 9 * 3600000); }
  function ymd(d) { return d.getUTCFullYear() + '-' + two(d.getUTCMonth() + 1) + '-' + two(d.getUTCDate()); }
  /* 話した時刻 → 申し送りの日・勤務帯・16時以降の既定（窓で選び直せる）。
     8〜16時は日勤・16〜18時は日勤の16時以降・18時〜翌8時は夜勤（0〜8時は前の日の夜勤）。日は話した日か前の日だけ */
  function slot(at) {
    var ms = Date.parse(at);
    if (!isFinite(ms)) return null;
    var d = jst(ms), h = d.getUTCHours(), said = ymd(d), prev = ymd(new Date(d.getTime() - 86400000));
    return { days: [said, prev], date: h < 8 ? prev : said, shift: h >= 8 && h < 18 ? 'day' : 'night', after16: h >= 16 && h < 18,
      time: d.getUTCHours() + ':' + two(d.getUTCMinutes()) };
  }
  function dayText(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return '';
    return Number(m[2]) + '月' + Number(m[3]) + '日（' + '日月火水木金土'.charAt(new Date(Date.UTC(+m[1], m[2] - 1, +m[3])).getUTCDay()) + '）';
  }

  /* 直した字の数（足す・消す・替えるを1ずつ）。前と後ろの同じ所は先に外す */
  function dist(a, b) {
    a = Array.from(String(a == null ? '' : a)); b = Array.from(String(b == null ? '' : b));
    var s = 0, e = 0;
    while (s < a.length && s < b.length && a[s] === b[s]) s++;
    while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
    a = a.slice(s, a.length - e); b = b.slice(s, b.length - e);
    var p = [], q, i, j;
    for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) {
      q = [i];
      for (j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = q;
    }
    return p[b.length];
  }

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function str(v) { return typeof v === 'string' ? v : ''; }
  /* 共通 DB の vn_list の答え → 画面の形。形が違う時は null */
  function normList(d) {
    if (!isObj(d) || d.ok !== true || !Array.isArray(d.items) || !Array.isArray(d.people) || !Array.isArray(d.failed)) return null;
    return {
      waiting: num(d.waiting) || 0, oldest: str(d.oldest), late: num(d.late), macSeen: d.macSeen === undefined ? null : str(d.macSeen),   // null は共通 DB の統合 0295 の前
      failed: d.failed.filter(function (f) { return isObj(f) && str(f.clip); }).map(function (f) { return { clip: f.clip, at: str(f.at), secs: num(f.secs) || 0, err: str(f.err), again: typeof f.again === 'boolean' ? f.again : f.err !== 'empty' }; }),
      items: d.items.filter(function (x) { return isObj(x) && num(x.id) !== null && num(x.rev) !== null && str(x.body); }).map(function (x) {
        return { id: x.id, rev: x.rev, clip: str(x.clip), at: str(x.at), body: x.body, transcript: str(x.transcript), resident: num(x.resident),
          cands: Array.isArray(x.cands) ? x.cands.filter(function (c) { return num(c) !== null; }) : [], audio: x.audio === true, typed: x.typed === true, mine: x.mine === true };
      }),
      people: d.people.filter(function (p) { return isObj(p) && num(p.id) !== null && str(p.name); }).map(function (p) { return { id: p.id, name: p.name, room: str(p.room) }; })
    };
  }
  /* 「誰」の選ぶ欄。決まっていない時は空（選ばないと確定できない）。候補を先に並べる */
  function whoOptions(item, people) {
    var byId = {}, first = [], rest = [];
    people.forEach(function (p) { byId[p.id] = p; });
    (item.resident !== null ? [item.resident] : []).concat(item.cands).forEach(function (i) { if (byId[i] && first.indexOf(byId[i]) < 0) first.push(byId[i]); });
    people.forEach(function (p) { if (first.indexOf(p) < 0) rest.push(p); });
    var tw = twins(people);
    return { twins: tw, blocked: first.some(function (p) { return tw[p.id]; }), value: item.resident !== null && byId[item.resident] && !tw[item.resident] ? String(item.resident) : '', first: first, rest: rest };
  }
  /* 出す文字が同じ方（同じ姓・同じ居室・氏名に区切りが無い方など）は、画面では見分けられないので選べなくする（別の方の記録にしないため） */
  function twins(people) {
    var n = {}, out = {};
    people.forEach(function (p) { var t = personText(p); n[t] = (n[t] || 0) + 1; });
    people.forEach(function (p) { if (n[personText(p)] > 1) out[p.id] = true; });
    return out;
  }
  function personText(p) { return p.name + (p.room ? '（' + p.room + '）' : ''); }

  /* 直した率。確定した下書きのうち、文も方もそのままだった割合・直した割合。1件も無ければ null */
  function rates(s) {
    if (!isObj(s) || !num(s.confirmed)) return null;
    var pct = function (n, d) { return d > 0 ? Math.round(n * 1000 / d) / 10 : 0; };
    var c = s.confirmed, asis = num(s.asis) || 0;
    return { confirmed: c, asis: asis, fixed: c - asis, fixedPct: pct(c - asis, c), bodyFixed: num(s.bodyFixed) || 0, whoFixed: num(s.whoFixed) || 0,
      charPct: pct(num(s.charsFixed) || 0, num(s.chars) || 0), rejected: num(s.rejected) || 0, expired: num(s.expired) || 0, failed: num(s.failedClips) || 0 };
  }
  function ratesText(s) {
    var r = rates(s);
    if (!r) return '直した率: まだ確定した下書きがありません。';
    return '直した率（この30日）: 確定 ' + r.confirmed + '件のうち、直した ' + r.fixed + '件（' + r.fixedPct + '％）・そのまま ' + r.asis + '件。文を直した ' + r.bodyFixed
      + '件（字の ' + r.charPct + '％）・方を直した ' + r.whoFixed + '件・使わなかった ' + r.rejected + '件・期限で消えた ' + r.expired + '件・文字にできなかった録音 ' + r.failed + '本。';
  }

  /* 録音の形。端末が作れる物のうち、共通 DB が受ける形だけ */
  function pickMime(can) {
    var c = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
    for (var i = 0; i < c.length; i++) { try { if (can(c[i])) return c[i]; } catch (e) { /* 次を試す */ } }
    return '';
  }
  function baseMime(m) { return String(m || '').split(';')[0].trim().toLowerCase(); }
  function clock(sec) { sec = Math.max(0, Math.floor(sec)); return Math.floor(sec / 60) + ':' + two(sec % 60); }

  /* 話しながら字が出る欄（端末の音声入力・2026-12-31 本人指示）を出す端末か。音声入力が端末の中で動く Apple の端末だけ。
     Windows・Android の音声入力は音を外の会社へ送る物があるので出さない（iPad は Mac と名乗ることがある） */
  function canDictate(ua) { return /iPhone|iPad|Macintosh/.test(String(ua || '')); }
  function isMac(ua, touch) { return /Macintosh/.test(String(ua || '')) && !(touch > 1); }
  /* 音声入力の文の決まった直し。申し送りではほぼこの意味でしか出ない書き違いだけ（増やす時は、ほかの意味で使わない語だけ・仕上げ番の voice.py の SAME と同じ考え方） */
  var SAME = [['歩行機', '歩行器'], ['義士', '義歯'], ['仙骨部位', '仙骨部'], ['先骨部', '仙骨部'], ['表皮薄利', '表皮剥離'], ['表皮はくり', '表皮剥離'], ['内出欠', '内出血'],
    ['むせ混み', 'むせ込み'], ['咽せ込み', 'むせ込み'], ['夜勤隊', '夜勤帯'], ['日勤隊', '日勤帯'], ['体位返還', '体位変換'], ['口腔ケアー', '口腔ケア']];
  function tidy(s) {
    s = String(s == null ? '' : s).replace(/\r\n?/g, '\n');
    s = s.replace(/(^|[、。\s])(?:えーっと|えーと|えっと|ええと|あのー+|(?:えー+|うーん)(?![とんー]))[、 ]*(?=[^、。\s])/g, '$1');
    s = s.replace(/((?:体温|検温|熱|KT)[^。\n\d]{0,10})(3[3-9]|4[0-2])\.(\d)分/gi, '$1$2.$3度');   // 体温と分かる時だけ（座位38.5分などは触らない）
    s = s.replace(/(^|[^ァ-ヶー])シップ/g, '$1湿布');   // スキンシップなどは触らない
    SAME.forEach(function (p) { s = s.split(p[0]).join(p[1]); });
    return s.replace(/[ 　]+/g, ' ').replace(/、{2,}/g, '、').trim();
  }
  /* 次に届いたかを見るまでの間。送った直後は短く、長く待つ時は間を空ける */
  function lookMs(waited) { return waited < 60000 ? 3000 : waited < 300000 ? 10000 : 30000; }

  var NG = {
    badreq: '送る印がぶつかりました。もう一度話してください。', badkind: 'この種類はまだ使えません。', notyet: 'この種類はまだ使えません。',
    badaudio: '録音がうまくできていませんでした。もう一度話してください。', toobig: '録音が長すぎます。短く分けて話してください。',
    full: '文字にする順番を待っている録音がいっぱいです。しばらくしてから送ってください。', gone: 'この下書きはもうありません（ほかの端末で確定したか、消されました）。',
    conflict: 'ほかの端末で先に確定・取り消しがありました。', badbody: '本文を確かめてください（2000字まで・空では確定できません）。',
    badreporter: '記入者を入れてください（20字まで）。', badshift: '勤務帯を選んでください。', baddate: '日付を選び直してください。',
    badresident: 'この方は名簿にいません。選び直してください。', locked: 'この日の申し送りは締めたため、現場のアカウントでは確定できません。事務所の人に、申送ビューアから確定してもらってください。',
    badreason: 'うまくいきませんでした。ページを読み込み直してください。'
  };
  function ngText(code) { return NG[code] || 'うまくいきませんでした。もう一度試してください。'; }
  /* 文字にできなかった録音の知らせ（2026-12-31 本人指示の文）。分かる時だけ訳を足す */
  var CLIP_NG = { silent: '声が入っていませんでした', empty: '声を聞き取れませんでした', decode: '録音を開けませんでした' };
  var CLIP_FAIL = '文字にできませんでした。もう一度話してください。';
  function clipNg(code) { return CLIP_FAIL + (CLIP_NG[code] ? '（' + CLIP_NG[code] + '）' : ''); }
  /* 30分を超えて文字になっていない録音の数。共通 DB が数えない間は、いちばん古い録音の時刻で見る */
  function lateOf(d, now) { return d.late !== null ? d.late : d.waiting && now - Date.parse(d.oldest) > LATE_MS ? 1 : 0; }
  /* 事務所の画面の「文字にする Mac が最後に見に来た時刻」（2026-12-31 本人指示）。ふつうは2〜3秒ごとに来て、記録は1分に1回 */
  var SEEN_MS = 5 * 60000;
  function seenText(iso, now) {
    if (iso === null || iso === undefined) return '';
    var s = slot(iso), ago = now - Date.parse(iso);
    if (!s) return '文字にする Mac が最後に見に来た時刻: まだ記録がありません。';
    return '文字にする Mac が最後に見に来た時刻: ' + dayText(s.days[0]) + ' ' + s.time + (ago > SEEN_MS ? '。5分より長く来ていません。事務所の Mac の電源が入っているか（眠っていないか）確かめてください。' : '');
  }
  /* 30分を超えた録音の後ろに付ける文。Mac が来ている間は、間を置いてやり直しているだけなので電源の話をしない */
  function lateText(d, late, now, field) {
    var s = 'そのうち ' + late + '本は、30分を超えても文字になっていません。';
    if (d.macSeen && now - Date.parse(d.macSeen) <= SEEN_MS) return s + '間を置いてやり直しています。';
    return s + (field ? '事務所の人に伝えてください。急ぐ時は手で書いてください。' : '事務所の Mac の電源が入っているか確かめてください。');
  }
  /* 帯（事務所の画面）の文。無ければ '' */
  function bandText(n, failed, late) {
    var o = [];
    if (n) o.push('仕上げ番から ' + n + '件の申し送りが届いています');
    if (late) o.push('30分を超えても文字になっていない録音が ' + late + '本あります');
    if (failed) o.push('文字にできなかった録音が ' + failed + '本あります');
    return o.join('。');
  }

  return { DEF: DEF, MAX_SECS: MAX_SECS, LATE_MS: LATE_MS, SHIFTS: SHIFTS, checkSection: checkSection, policyOf: policyOf, slot: slot, dayText: dayText, dist: dist,
    normList: normList, whoOptions: whoOptions, personText: personText, rates: rates, ratesText: ratesText, pickMime: pickMime, baseMime: baseMime, clock: clock,
    ngText: ngText, clipNg: clipNg, CLIP_FAIL: CLIP_FAIL, lateOf: lateOf, seenText: seenText, lateText: lateText, bandText: bandText, canDictate: canDictate, isMac: isMac, tidy: tidy, lookMs: lookMs };
});
