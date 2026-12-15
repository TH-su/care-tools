/* med-watch-calc.js — 薬の見守り（2026-12-15 本人指示）の純関数（表は med-watch-table.js・2026-12-16 に分けた）
 *
 * 定期薬の変更（追加・中止・量の変更）を確定した日から3日目と7日目に、現場の端末の帯へ「見守り」の札を出し、
 * 現場が「変わりなし／気になる」を1押しで残す。見守りの行は共通 DB（統合 0222）が入居者マスタの変更履歴から作り、
 * 薬の種類から見る点を決めるのは表（med-watch-table.js・事務所の画面＝入居者マスタ・受診連絡が開いた時に付ける）。
 * 表のファイルを先に読む。読めない時は MedWatch を作らない（どの画面も部品が無い時と同じ・今と同じ見た目）。
 * 外へ見せる名前（MedWatch.VERSION・POINTS・GROUPS・ALL_WHEN_UNKNOWN）は表から写す（使う側は今のまま）。
 *   - 下の REVIEW は空のまま置き、DB が使えない時の古い道としてだけ読む（確かめた記録の正本は共通 DB）
 *   - 薬の名前の見分けは名前だけ（行の頭の名前の所に、まとまりの名前のどれかを含むか）。注意の表（hv-med-alert.js）の nameOf と同じ切り出し方
 * 見る点は知らせの目安。見る点に無い変化も、気づいたら「気になる」を押してよい（帯の文に書く）。
 * 通信・端末への保存・画面の部品には触らない。氏名は引数で受け取って文に入れるだけ（どこにも残さない）。
 */
(function (root) {
  'use strict';

  var T = (typeof module === 'object' && module.exports) ? require('./med-watch-table.js') : root.MedWatchTable;
  if (!T || !T.GROUPS || !T.POINTS) return;
  var VERSION = T.VERSION, POINTS = T.POINTS, FAC = T.FAC, GROUPS = T.GROUPS, ALL_WHEN_UNKNOWN = T.ALL_WHEN_UNKNOWN;
  var REVIEW = { version: VERSION, checked: '', by: '' };
  var REVIEW_DAYS = 180;

  function str(v) { return v == null ? '' : String(v); }
  function nfkc(s) { var t = str(s); try { return t.normalize('NFKC'); } catch (e) { return t; } }
  function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(str(s)); }
  /* 行の名前の所（注意の表 hv-med-alert.js の nameOf と同じ切り出し方。試験で同じ答えになることを確かめる） */
  function nameOf(l) {
    var t = nfkc(l).trim();
    if (/^[※*＊]/.test(t)) return '';
    t = t.replace(/^【[^】]*】/, '').trim().replace(/^(?:[0-9]{1,2}[.)．）]|[・･●○◆-])\s*/, '');
    return t.split(/[\s：:（(「※]/)[0] || '';
  }
  function order(list) {
    var on = {};
    (list || []).forEach(function (p) { on[p] = 1; });
    return POINTS.filter(function (p) { return on[p] === 1; });
  }
  /* 1行の当たるまとまり（id の並び・表の並びのまま） */
  function groupsOf(line) {
    var nm = nfkc(nameOf(line));
    if (!nm) return [];
    return Object.keys(GROUPS).filter(function (id) {
      return GROUPS[id].names.some(function (n) { return nm.indexOf(nfkc(n)) >= 0; });
    });
  }
  /* 変わった行（追加・中止・量の変更の先と元）から見る点を決める。
     changes は {add:[行], del:[行], chg:[{from,to}]}（共通 DB の med_watches.changes と同じ形）。
     返す形 { points:[見る点（決まった順）], groups:[まとまりの id], unknown:[当たらなかった行], all: 6つ全部にしたか } */
  function classify(changes) {
    var c = changes && typeof changes === 'object' ? changes : {};
    var lines = [];
    function strs(a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && x.trim() !== ''; }) : []; }
    strs(c.add).forEach(function (l) { lines.push(l); });
    strs(c.del).forEach(function (l) { lines.push(l); });
    (Array.isArray(c.chg) ? c.chg : []).forEach(function (x) {
      if (x && typeof x.to === 'string' && x.to.trim()) lines.push(x.to);
      if (x && typeof x.from === 'string' && x.from.trim()) lines.push(x.from);
    });
    var g = {}, pts = {}, unknown = [];
    lines.forEach(function (l) {
      var ids = groupsOf(l);
      if (!ids.length) { if (nameOf(l)) unknown.push(l); return; }
      ids.forEach(function (id) { g[id] = 1; GROUPS[id].points.forEach(function (p) { pts[p] = 1; }); });
    });
    var points = order(Object.keys(pts)), all = false;
    if (ALL_WHEN_UNKNOWN && (!points.length || unknown.length)) { points = POINTS.slice(); all = true; }
    return { points: points, groups: Object.keys(GROUPS).filter(function (id) { return g[id] === 1; }), unknown: unknown, all: all };
  }
  /* 事務所の一覧（med_watch_list の rows）から、見る点を付ける（付け直す）べき行を選ぶ。
     見る点がまだ・前の版で付けた・今の表で決めた点と違う行だけ。返す形 [{ id, points, version }]
     today（YYYY-MM-DD・一覧の答えの today）を渡すと、確定した日が今日−9日以降の行だけ（帯に出るのは7日目の窓の＋9日まで。
     確かめていない「気になる」の古い行は一覧に残るが、付け直しても帯には出ないので選ばない）。today が無い・崩れている時は日で切らない */
  function addDays(ymd, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(ymd)); if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
    return d.toISOString().slice(0, 10);
  }
  function needClassify(rows, today) {
    var out = [], from = isYmd(today) ? addDays(today, -9) : '';
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || typeof r.id !== 'number' || !r.changes || typeof r.changes !== 'object') return;
      if (from && !(isYmd(r.on) && r.on >= from)) return;
      var want = classify(r.changes).points;
      var have = Array.isArray(r.points) ? r.points : null;
      if (have && r.version === VERSION && have.join('・') === want.join('・')) return;
      out.push({ id: r.id, points: want, version: VERSION });
    });
    return out;
  }

  /* ── 帯（現場の端末）──
     ans は共通 DB の med_watch_due の答え {ok, ver:1, today, rows:[{id, rid, name, room, day, on, kinds, points, result}]}。
     形が1つでも違えば null（帯を出さない）。points が null の行は6つ全部（all:true） */
  var KIND_JA = { add: '追加', del: '中止', chg: '量・飲み方の変更' };
  function dueRows(ans) {
    if (!ans || typeof ans !== 'object' || ans.ok !== true || ans.ver !== 1 || !isYmd(ans.today) || !Array.isArray(ans.rows)) return null;
    if (ans.rows.length > 500) return null;
    var out = [];
    for (var i = 0; i < ans.rows.length; i++) {
      var r = ans.rows[i];
      if (!r || typeof r !== 'object' || typeof r.id !== 'number' || !isFinite(r.id) || (r.day !== 3 && r.day !== 7) || !isYmd(r.on)) return null;
      if (typeof r.rid !== 'string' || typeof r.name !== 'string' || typeof r.room !== 'string') return null;
      if (r.result != null && r.result !== 'ok' && r.result !== 'concern') return null;
      var kinds = Array.isArray(r.kinds) ? r.kinds.filter(function (k) { return KIND_JA[k]; }) : [];
      var pts = Array.isArray(r.points) ? order(r.points.filter(function (p) { return POINTS.indexOf(p) >= 0; })) : null;
      out.push({ id: r.id, rid: r.rid, name: r.name, room: r.room, day: r.day, on: r.on, kinds: kinds,
                 points: pts && pts.length ? pts : POINTS.slice(), all: !(pts && pts.length), result: r.result || null });
    }
    return { today: ans.today, rows: out };
  }
  function md(ymd) { var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(str(ymd)); return m ? (+m[1]) + '/' + (+m[2]) : ''; }
  function kindText(kinds) { return (kinds || []).map(function (k) { return KIND_JA[k]; }).filter(Boolean).join('・') || '変更'; }
  /* 帯の1行の見出し（氏名は label で受ける・現場は姓だけ） */
  function headText(label, row) {
    return str(label) + '　薬の' + kindText(row.kinds) + '（' + md(row.on) + '）から' + row.day + '日目';
  }
  /* 見る点の文（結果だけを言う・6つ全部の時は後ろに「（6つ全部）」） */
  function pointsText(row) {
    var p = row && Array.isArray(row.points) ? row.points : [];
    return '見る点：' + p.join('・') + ((row && row.all) || p.length === POINTS.length ? '（6つ全部）' : '');
  }
  /* 申し送りの候補の文（「気になる」を押した後に出す・写して申送に貼る）。氏名は画面の中だけ（この文も端末に残さない）。
     同じ姓の方の取り違えを防ぐため居室を頭に入れる（居室が空なら入れない）。帯の同じ姓の番号（(1)(2)）は入れない */
  function handoffText(label, row) {
    var room = str(row && row.room).trim(), nm = str(label).replace(/[(（]\d+[)）]$/, '');
    return (room ? room + ' ' : '') + nm + 'さん：薬の' + kindText(row.kinds) + '（' + md(row.on) + '）から' + row.day + '日目の見守りで、気になることがありました。' +
      pointsText(row) + '。様子：';
  }
  /* 看護職の札（med_watch_count の答え）。形が違う・0件は ''（出さない） */
  function countText(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1 || !isYmd(d.today)) return '';
    var n = d.concern;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n > 9999 || Math.floor(n) !== n) return '';
    return n > 0 ? '見守りで気になる' + n + '件' : '';
  }

  /* ── 表の確かめ（注意の表 hv-med-alert.js と同じ読み方）── */
  var BY_OK = { '薬剤師': 1, '管理薬剤師': 1 };
  function dbRec(rec) {
    return !!(rec && typeof rec === 'object' && isYmd(rec.checked) && typeof rec.by === 'string' && BY_OK[rec.by] === 1 && typeof rec.version === 'string');
  }
  function reviewOf(rec) {
    if (dbRec(rec) && rec.version === VERSION) return { checked: rec.checked, by: rec.by, from: 'db' };
    if (isYmd(REVIEW.checked) && str(REVIEW.by).trim()) return { checked: REVIEW.checked, by: str(REVIEW.by), from: 'code', stale: dbRec(rec) };
    return dbRec(rec) ? { stale: true } : null;
  }
  function reviewBase(rec) {
    var v = reviewOf(rec);
    if (!v || !v.checked) return '';
    if (v.from === 'db') return v.checked;
    var d = v.checked, ids = Object.keys(GROUPS);
    for (var i = 0; i < ids.length; i++) {
      var c = GROUPS[ids[i]].src && GROUPS[ids[i]].src.checked;
      if (!isYmd(c)) return '';
      if (c < d) d = c;
    }
    return d;
  }
  function reviewLine(rec) {
    var v = reviewOf(rec), base = reviewBase(rec);
    var head = '見る点の表：版 ' + str(VERSION) + '・';
    if (!base) return head + (v && v.stale ? '表が新しくなりました。薬剤師の確かめはまだです' : '薬剤師の確かめはまだです');
    return head + '確かめた日 ' + v.checked + '・確かめた人 ' + v.by;
  }
  function srcLine(src) {
    if (!src) return '';
    var k = src.kind === 'pmda' ? '添付文書（PMDA）' : '施設の表';
    return '元：' + k + '・' + str(src.ref) + '・確かめた日 ' + str(src.checked);
  }
  /* 表の全体を1行ずつ（受診連絡の「注意の表」の窓に並べる）。[{what, points, names, src}] */
  function tableRows() {
    var out = Object.keys(GROUPS).map(function (id) {
      var g = GROUPS[id];
      return { what: g.label, points: g.points.join('・'), names: g.names.join('、'), src: srcLine(g.src) };
    });
    if (ALL_WHEN_UNKNOWN) out.push({ what: '表のどれにも当たらない薬', points: POINTS.join('・'), names: '（変わった行に、上のどれにも当たらない行が1つでもある時）', src: srcLine(FAC) });
    return out;
  }

  var api = { VERSION: VERSION, REVIEW: REVIEW, REVIEW_DAYS: REVIEW_DAYS, POINTS: POINTS, GROUPS: GROUPS, ALL_WHEN_UNKNOWN: ALL_WHEN_UNKNOWN,
              nameOf: nameOf, groupsOf: groupsOf, classify: classify, needClassify: needClassify,
              dueRows: dueRows, headText: headText, pointsText: pointsText, kindText: kindText, handoffText: handoffText, countText: countText,
              reviewOf: reviewOf, reviewBase: reviewBase, reviewLine: reviewLine, srcLine: srcLine, tableRows: tableRows };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MedWatch = api;
})(typeof window !== 'undefined' ? window : this);
