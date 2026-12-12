/* patch-due-calc.js — 貼り薬カレンダーの「貼った印」の数え方の読み取り（純関数・通信しない・端末に何も残さない）
 * ════════════════════════════════════════════════════════════════
 * 本人指示 2026-12-12（代表者「推奨どおり」: 印は画面に新設・数えるのは前日以前・札は現場の端末にも人数だけ。文と位置は仮置き）:
 *   貼り替えの予定日（前日以前）を過ぎても印の無い方の数を、貼り薬カレンダーの帯とメニューの札に出す（氏名は帯の中だけ）。
 *   その日の終わりに、今日まだの方と予定日を過ぎた方の一覧を印刷できる。
 * 数えるのは共通 DB（統合 0205 の patch_due_list・patch_due_count）。ここは答えの形を確かめ、画面に出す文を組むだけ。
 *   normList(答え)   → { today, rows:[{ id, tracked, miss:[YYYY-MM-DD…], today:'due'|'done'|'stop'|'notyet', stopDay:YYYY-MM-DD|null }] } か null（形が1つでも違えば null）
 *                      notyet＝開始日が先の方（今日まだに数えない）・stopDay＝今日を「やめた」にしている印の日（7日前まで。窓より前・やめていない時は null）
 *   normCount(答え)  → { today, late, todo } か null
 *   badgeText(c)     → メニューの札の文（late が0・形違いは ''）。人数と日付だけ（氏名は入れない）
 *   md(iso)          → 'm/d'
 *   labeler(names, field) → 氏名を画面の表記にする関数。現場の端末は姓だけ（切れ目は空白だけ・推測しない。空白が無い氏名は先頭1〜2文字と「…」）。
 *                      同じ表記が2人以上の時は「(1)」「(2)」を付けて見分ける（名は出さない）
 *   plan(list, roster, field) → 帯・印の欄・印刷の材料
 *     { late:[{ id, label, room, miss, today, tracked, stopDay }], todo:[…], done:[…], stop:[…], later:[…], untracked:[…], lateUnknown: n, todoUnknown: n }
 *     later＝開始日が先の方（数えない・印は付けられる）
 *     roster は [{ id, name, room }]（画面がメモリだけで持つ名簿）。名簿に無い方はここに氏名を出さず、人数（lateUnknown・todoUnknown）だけにする。
 *     並びは名簿の並び（居室順）のまま。数え始めていない方（tracked でない）は untracked に入れ、late・todo には入れない
 */
(function (root) {
  'use strict';
  var YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
  var ID = /^[A-Za-z0-9_.-]{1,80}$/;
  function ymdOk(s) {
    var m = YMD.exec(String(s == null ? '' : s));
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    var t = new Date(Date.UTC(y, mo - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
  }
  function cnt(n) { return typeof n === 'number' && isFinite(n) && n >= 0 && n <= 9999 && Math.floor(n) === n; }

  function days7(v, today) {
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > 7) return null;
    for (var k = 0; k < v.length; k++) if (!ymdOk(v[k]) || !(v[k] < today) || (k && !(v[k - 1] < v[k]))) return null;
    return v.slice();
  }
  function normList(r) {
    if (!r || typeof r !== 'object' || r.ok !== true || r.ver !== 1 || !ymdOk(r.today) || !Array.isArray(r.rows) || r.rows.length > 2000) return null;
    var rows = [], seen = {};
    for (var i = 0; i < r.rows.length; i++) {
      var x = r.rows[i];
      if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !ID.test(x.id) || seen[x.id]) return null;
      if (typeof x.tracked !== 'boolean' || ['due', 'done', 'stop', 'notyet'].indexOf(x.today) < 0 || !Array.isArray(x.miss) || x.miss.length > 7) return null;
      var sd = x.stopDay === undefined ? null : x.stopDay;
      if (sd !== null && !(ymdOk(sd) && sd <= r.today)) return null;
      for (var j = 0; j < x.miss.length; j++) if (!ymdOk(x.miss[j]) || !(x.miss[j] < r.today)) return null;
      /* 前の日の貼った日（統合 0207・後から取り消すボタンに使う）。無い時（0207 の前の口）は空。形が違えば全体を捨てる */
      /*   取り消した貼った日（undoneDays・付け直すボタンに使う）も同じ形 */
      var dd = days7(x.doneDays, r.today), ud = days7(x.undoneDays, r.today);
      if (!dd || !ud) return null;
      seen[x.id] = true;
      rows.push({ id: x.id, tracked: x.tracked, miss: x.miss.slice(), today: x.today, stopDay: sd, doneDays: dd, undoneDays: ud });
    }
    return { today: r.today, rows: rows };
  }
  function normCount(r) {
    if (!r || typeof r !== 'object' || r.ok !== true || r.ver !== 1 || !ymdOk(r.today) || !cnt(r.late) || !cnt(r.todo)) return null;
    return { today: r.today, late: r.late, todo: r.todo };
  }
  function md(iso) { var m = YMD.exec(String(iso || '')); return m ? (+m[2]) + '/' + (+m[3]) : ''; }
  function badgeText(c) {
    if (!c || !cnt(c.late) || !ymdOk(c.today) || c.late < 1) return '';
    return '予定日を過ぎて印なし' + c.late + '人（' + md(c.today) + '時点）';
  }

  function bare(n) {
    return String(n == null ? '' : n).trim()
      .replace(/[\s　]*[（(][^（）()]*[)）]$/, '')
      .replace(/[\s　]*(様|さま|さん|氏|殿)$/, '').trim();
  }
  function surOf(n) {
    var toks = bare(n).split(/[\s　]+/).filter(Boolean);
    if (toks.length >= 2) return toks[0];
    var b = toks.join('');
    if (b.length <= 1) return b;
    return b.slice(0, b.length >= 4 ? 2 : 1) + '…';
  }
  function labeler(names, field) {
    if (!field) return function (n) { return String(n == null ? '' : n); };
    var by = {}, label = {};
    (names || []).forEach(function (n) {
      var k = bare(n).replace(/[\s　]+/g, '');
      if (!k || label[k] !== undefined) return;
      label[k] = '';
      var s = surOf(n);
      (by[s] = by[s] || []).push(k);
    });
    Object.keys(by).forEach(function (s) {
      var g = by[s].sort();
      g.forEach(function (k, i) { label[k] = g.length === 1 ? s : s + '(' + (i + 1) + ')'; });
    });
    return function (n) {
      var k = bare(n).replace(/[\s　]+/g, '');
      return label[k] ? label[k] : surOf(n);
    };
  }

  function plan(list, roster, field) {
    var out = { late: [], todo: [], done: [], stop: [], later: [], untracked: [], lateUnknown: 0, todoUnknown: 0 };
    if (!list || !Array.isArray(list.rows)) return out;
    var byId = {};
    list.rows.forEach(function (x) { byId[x.id] = x; });
    var rs = Array.isArray(roster) ? roster.filter(function (r) { return r && typeof r.id === 'string' && r.id && typeof r.name === 'string' && r.name; }) : [];
    var lab = labeler(rs.map(function (r) { return r.name; }), field);
    var named = {};
    rs.forEach(function (r) {
      var x = byId[r.id];
      if (!x || named[r.id]) return;
      named[r.id] = true;
      var it = { id: r.id, label: lab(r.name), room: typeof r.room === 'string' ? r.room : '', miss: x.miss.slice(), today: x.today, tracked: x.tracked, stopDay: x.stopDay || null, doneDays: Array.isArray(x.doneDays) ? x.doneDays.slice() : [], undoneDays: Array.isArray(x.undoneDays) ? x.undoneDays.slice() : [] };
      if (x.today === 'notyet') { out.later.push(it); return; }
      if (!x.tracked) { out.untracked.push(it); return; }
      if (x.miss.length) out.late.push(it);
      if (x.today === 'done') out.done.push(it);
      else if (x.today === 'stop') out.stop.push(it);
      else out.todo.push(it);
    });
    list.rows.forEach(function (x) {
      if (named[x.id] || !x.tracked || x.today === 'notyet') return;
      if (x.miss.length) out.lateUnknown++;
      if (x.today === 'due') out.todoUnknown++;
    });
    return out;
  }

  var api = { normList: normList, normCount: normCount, badgeText: badgeText, md: md, labeler: labeler, plan: plan };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PatchDue = api;
})(typeof window !== 'undefined' ? window : this);
