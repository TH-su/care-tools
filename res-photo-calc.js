/* res-photo-calc.js — 入居者の顔写真（入居者マスタの詳細画面と「🖼️ 写真つき一覧」）の純関数（2026-12-02 新設・本人指示 2026-12-02）
 *
 * 写真の部品（su-res-photo.js）・画面（resident-photo.js）と試験（check/unit/res_photo_calc_test.js）が使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も読まない・書かない）。
 *
 * 約束（共通 DB 0147 の res_photo_get / res_photo_put / res_photo_del の形に合わせる）:
 *   1. 入居者の番号は ^[A-Za-z0-9_.:-]{1,80}$ だけ（idOk）
 *   2. 写真は JPEG の data URL（頭が data:image/jpeg;base64,）で 400,000 字以内だけ（photoOk）
 *   3. 縮める寸法は長い辺 600px 以内・縦横の比は保つ・拡大はしない（fitSize）
 *   4. 一度に読むのは 20 人まで（chunk・1回の応答の大きさを抑える）
 *   5. 答えは「頼んだ番号の行」で、写真の形が正しい行だけを受け取る（getRows）。ほかは捨てる
 *   6. 失敗の種類は nofunc（関数がまだ無い）・denied（権限が無い）・line（届かない）・fail（そのほか）に分ける（rpcKind）
 *   7. 年齢は「今日」を引数で受けて満年齢を数える（ageOn）。画面の時計に頼らない
 */
(function (root) {
  'use strict';
  var VERSION = '2026-12-02';
  var ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
  var PHOTO_HEAD = 'data:image/jpeg;base64,';
  var PHOTO_MAX = 400000;      /* 共通 DB と同じ上限（字数） */
  var SIDE_MAX = 600;          /* 長い辺の上限（px） */
  var BATCH = 20;              /* 一度に読む人数の上限（写真1枚は縮めて約6〜12万字。1回の応答を約 2.4MB 以内にする・データベースの上限は 300 人・反証レビュー 2026-12-02） */
  var QUALITIES = [0.82, 0.72, 0.62, 0.5, 0.4];   /* 上限を超えた時に順に下げる JPEG の品質 */
  var B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

  /* 職員に出す文（コード・技術用語を出さない） */
  var MSG = {
    nofunc: 'この機能はまだ使えません（データベースの準備待ち）',
    badfmt: 'この形式の写真は読めません。JPEG か PNG で選んでください',
    toobig: '写真が大きすぎて縮められませんでした。別の写真を選んでください',
    denied: '写真を保存できませんでした（事務所・管理者としてログインしてください）',
    line: '写真を保存できませんでした（インターネットにつながっているか確かめてください）',
    fail: '写真を保存できませんでした',
    conflict: 'ほかの端末で写真が変わっていました。今の写真を出し直しました。貼り直す時は、もう一度選んでください',
    readfail: '写真を読めませんでした',
    nofile: '写真のファイルを選んでください'
  };

  function idOk(id) { return typeof id === 'string' && ID_RE.test(id); }

  function photoOk(s) {
    if (typeof s !== 'string' || s.length > PHOTO_MAX || s.indexOf(PHOTO_HEAD) !== 0) return false;
    var b = s.slice(PHOTO_HEAD.length);
    return b.length >= 4 && B64_RE.test(b);
  }

  /* 長い辺を max 以内へ縮めた寸法（整数・1以上）。小さい絵は拡大しない。読めない寸法は null */
  function fitSize(w, h, max) {
    w = +w; h = +h; max = +(max || SIDE_MAX);
    if (!(w > 0) || !(h > 0) || !isFinite(w) || !isFinite(h) || !(max > 0)) return null;
    var k = Math.min(1, max / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }

  function chunk(a, n) {
    n = n > 0 ? Math.floor(n) : BATCH;
    var out = [];
    for (var i = 0; i < (a || []).length; i += n) out.push(a.slice(i, i + n));
    return out;
  }

  /* 番号の並びを確かめ、重なりを除く（形の違う番号は捨てる） */
  function cleanIds(ids) {
    var seen = Object.create(null), out = [];
    (Array.isArray(ids) ? ids : []).forEach(function (x) {
      var k = x == null ? '' : String(x);
      if (idOk(k) && !seen[k]) { seen[k] = 1; out.push(k); }
    });
    return out;
  }

  /* supabase-js の rpc の答え {data, error} を分ける。
     error: 関数が無い（PGRST202・42883・404）＝nofunc／権限が無い（42501・PGRST301〜303）＝denied／番号の無い失敗＝line／ほか＝fail
     data.ok===false: conflict（rev を添える）・error の文字（badid など）＝bad */
  function rpcKind(r) {
    var e = r && r.error;
    if (e) {
      var c = String(e.code == null ? '' : e.code);
      var st = +(r.status || e.status || 0);
      if (c === 'PGRST202' || c === '42883' || st === 404 || /Could not find the function/.test(String(e.message || ''))) return { kind: 'nofunc' };
      if (c === '42501' || /^PGRST30[123]$/.test(c) || st === 401 || st === 403) return { kind: 'denied' };
      if (!c) return { kind: 'line' };
      return { kind: 'fail', code: c.slice(0, 20) };
    }
    var d = r ? r.data : null;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { kind: 'fail', code: 'shape' };
    if (d.ok === true) return { kind: 'ok', data: d };
    if (d.conflict === true) return { kind: 'conflict', rev: revOk(d.rev) ? d.rev : null };
    if (typeof d.error === 'string') return { kind: 'bad', code: d.error.slice(0, 20) };
    return { kind: 'fail', code: 'shape' };
  }

  function revOk(v) { return (typeof v === 'number' && isFinite(v)) || (typeof v === 'string' && v.length > 0 && v.length <= 64); }

  /* res_photo_get の rows から、頼んだ番号で形の正しい行だけを {番号: {photo, rev, at}} にする（同じ番号は先の行） */
  function getRows(data, wantIds) {
    var want = Object.create(null), out = Object.create(null);
    cleanIds(wantIds).forEach(function (k) { want[k] = 1; });
    var rows = data && Array.isArray(data.rows) ? data.rows : [];
    rows.forEach(function (w) {
      if (!w || typeof w !== 'object') return;
      var id = w.id == null ? '' : String(w.id);
      if (!want[id] || out[id] || !photoOk(w.photo)) return;
      out[id] = { photo: w.photo, rev: revOk(w.rev) ? w.rev : null, at: typeof w.at === 'string' ? w.at : '' };
    });
    return out;
  }

  /* res_photo_put / res_photo_del の ok の答え */
  function saveResult(data) {
    if (!data || data.ok !== true) return null;
    return { rev: revOk(data.rev) ? data.rev : null, at: typeof data.at === 'string' ? data.at : '',
             unchanged: data.unchanged === true, deleted: data.deleted === true };
  }

  function parseYmd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s == null ? '' : s).trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return { y: y, m: mo, d: d };
  }

  /* today（YYYY-MM-DD）時点の満年齢。読めない・未来の生年月日・140歳以上は null */
  function ageOn(birth, today) {
    var b = parseYmd(birth), t = parseYmd(today);
    if (!b || !t) return null;
    var a = t.y - b.y;
    if (t.m < b.m || (t.m === b.m && t.d < b.d)) a--;
    return (a >= 0 && a < 140) ? a : null;
  }

  /* 一覧に出す方の番号（mode: 'all' は全員・'pick' は選んだ方だけ。並びは base のまま） */
  function normMode(v) { return v === 'pick' ? 'pick' : 'all'; }
  function pickIds(mode, baseIds, picked) {
    var ids = cleanIdsKeep(baseIds);
    if (normMode(mode) !== 'pick') return ids;
    return ids.filter(function (k) { return !!(picked && Object.prototype.hasOwnProperty.call(picked, k) && picked[k]); });
  }
  /* 番号の形は確かめず、文字にして重なりだけ除く（名簿の番号は画面の名簿が正） */
  function cleanIdsKeep(ids) {
    var seen = Object.create(null), out = [];
    (Array.isArray(ids) ? ids : []).forEach(function (x) {
      var k = x == null ? '' : String(x);
      if (k && !seen[k]) { seen[k] = 1; out.push(k); }
    });
    return out;
  }

  /* 複数行の文を行に割る（空の行は除く） */
  function lines(s) {
    return String(s == null ? '' : s).split(/\r?\n/).map(function (x) { return x.trim(); }).filter(String);
  }

  var api = { VERSION: VERSION, PHOTO_HEAD: PHOTO_HEAD, PHOTO_MAX: PHOTO_MAX, SIDE_MAX: SIDE_MAX, BATCH: BATCH,
              QUALITIES: QUALITIES, MSG: MSG, idOk: idOk, photoOk: photoOk, fitSize: fitSize, chunk: chunk,
              cleanIds: cleanIds, rpcKind: rpcKind, getRows: getRows, saveResult: saveResult, ageOn: ageOn,
              normMode: normMode, pickIds: pickIds, lines: lines };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ResPhotoCalc = api;
})(typeof window !== 'undefined' ? window : this);
