/* resident-list-calc.js — 「入居者一覧表」（resident-list.html）の3つの紙の組み立ての純関数（2026-12-28 新設・本人指示）
 * ・部屋順の並べ方（1階から居室番号の順・同じ居室の方は1人1行・居室の無い方は最後）と、紙の表の形（列の幅・行の高さ・文字・罫線）を作るだけ
 * ・紙の形は、事務所が使ってきた Excel の3つの表の列の幅・行の高さ・文字の大きさ・罫線・余白をそのまま写した（決まりは .claude/rules/resident-list.md）
 * ・通信しない・端末に残さない・外部の AI へ送らない。HTML の文字は作らない（画面が文字の部品で組む）
 * ・試験: check/unit/resident_list_calc_test.js（架空の方だけ） */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.ResListCalc = make();
})(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  /* Excel の画面の幅1文字＝6pt・高さ1pt を、Excel が印刷する時の縮みに合わせる割合（横0.92・縦0.93）。文字の大きさは縮まない。
     この割合で、3つの表とも Excel と同じく A4 縦1枚に収まる */
  var CH = 5.52, V = 0.93;
  var PAGE_W = 595.28, PAGE_H = 841.89, IN = 72;
  var MIN_ROW = 15;                     /* 1行がこれより低くなる人数の時は、次の紙へ分ける */
  var CHECK_SCALE = 1.1;                /* チェック一覧表は Excel の拡大 110% */
  var MAX_COLS = 8, DEF_COLS = 7;

  function str(v) { return v === null || v === undefined ? '' : String(v); }
  function han(s) { return str(s).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); }
  function zen(n) { return str(n).replace(/[0-9]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0xFEE0); }); }
  function roomKey(v) { return han(v).replace(/\s+/g, '').replace(/号室?$/, ''); }
  function cleanName(v) { return str(v).trim().replace(/[\s　]+/g, '　'); }

  /* 居室の順: 数字の小さい順（101…116・201…）。数字で始まらない居室は後ろ・居室の無い方は最後 */
  function cmpRoom(a, b) {
    if (a === b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    var na = parseInt(a, 10), nb = parseInt(b, 10), fa = isFinite(na), fb = isFinite(nb);
    if (fa !== fb) return fa ? -1 : 1;
    if (fa && na !== nb) return na - nb;
    return a < b ? -1 : 1;
  }
  /* 名簿（入居者マスタの getRoster の roster）→ 在籍の方だけを部屋順に。退居の方は除く・入院中の方は入れる */
  function people(roster) {
    var seen = {}, out = [];
    (Array.isArray(roster) ? roster : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || r.active === false) return;
      var id = str(r.id).trim(), name = cleanName(r.name);
      if (!id || !name || seen['_' + id]) return;
      seen['_' + id] = true;
      out.push({ id: id, name: name, room: roomKey(r.room), kana: str(r.kana) });
    });
    return out.sort(function (a, b) { return cmpRoom(a.room, b.room) || (a.kana < b.kana ? -1 : a.kana > b.kana ? 1 : 0) || (a.id < b.id ? -1 : 1); });
  }
  /* 施設情報の間取り図（SUFacility.roomPlan()）→ 居室の番号。無ければ空 */
  function roomsOf(plan) {
    var seen = {}, out = [];
    if (plan && typeof plan === 'object') Object.keys(plan).forEach(function (k) {
      ((plan[k] && Array.isArray(plan[k].cells)) ? plan[k].cells : []).forEach(function (c) {
        var r = c ? roomKey(c.room) : '';
        if (/^[0-9]/.test(r) && !seen[r]) { seen[r] = true; out.push(r); }
      });
    });
    return out.sort(cmpRoom);
  }
  /* 表の行。rooms を渡すと、空いている居室も氏名の無い行で入れる */
  function rowsOf(ppl, rooms) {
    var used = {}, out = ppl.map(function (p) { used['_' + p.room] = true; return { id: p.id, room: p.room, name: p.name }; });
    (rooms || []).forEach(function (r) { if (!used['_' + r]) out.push({ id: '', room: r, name: '' }); });
    return out.map(function (x, i) { return [x, i]; }).sort(function (a, b) { return cmpRoom(a[0].room, b[0].room) || a[1] - b[1]; }).map(function (x) { return x[0]; });
  }

  /* 今日（YYYY-MM-DD）→ 日付の欄に入れておく令和の年。12月は翌年の分を作るので翌年 */
  function defaultYear(today) {
    var m = /^(\d{4})-(\d{2})/.exec(str(today));
    if (!m) return '';
    return str(+m[1] - 2018 + (m[2] === '12' ? 1 : 0));
  }
  function dateLine(year) {
    var y = han(year).replace(/[^0-9]/g, '').slice(0, 2);
    return '令和' + (y ? ' ' + zen(y) + ' ' : '　　　') + '年　　　月　　　日（　　　）';
  }

  /* 文字の幅（全角1・半角0.5） */
  function em(s) { var n = 0, i, c; for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); n += (c < 0x7F || (c >= 0xFF61 && c <= 0xFF9F)) ? 0.5 : 1; } return n; }
  /* 1行の文字が欄に入らない時だけ小さくする */
  function fit(s, w, size) { var n = em(str(s)); return round(n && n * size > w - 3 ? Math.max(5, (w - 3) / n) : size); }
  /* 折り返す欄（見出し）: 高さに入る大きさまで下げる */
  function fitWrap(s, w, hgt, size) {
    var n = em(str(s)), f = size;
    while (f > 5 && Math.ceil(n / Math.max(1, Math.floor((w - 3) / f))) * f * 1.2 > hgt - 1) f -= 0.25;
    return round(f);
  }
  function round(n) { return Math.round(n * 100) / 100; }
  function cell(t, cls, o) { var c = { t: str(t), c: cls || '' }; if (o) Object.keys(o).forEach(function (k) { c[k] = o[k]; }); return c; }
  function chunk(a, n) { var out = [], i; for (i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out.length ? out : [[]]; }
  function page(key, m, cols, rows, center) {
    return { key: key, w: PAGE_W, h: PAGE_H, m: m.map(round), cols: cols.map(function (c) { return round(c * CH); }), rows: rows, center: center,
      tw: round(cols.reduce(function (a, c) { return a + c; }, 0) * CH), th: round(rows.reduce(function (a, r) { return a + r.h; }, 0)) };
  }

  /* 罫線の印: 位置（t 上・b 下・l 左・r 右）＋ 太さ（m 中太・t 細い・h 点・d 二重） */
  var HEAD = ['居室', '名　前', '処置内容 ／ 次回予定'];
  function headRow(hgt) {
    return { h: hgt, cells: [cell('', ''), cell(HEAD[0], 'hd tm bd lm rt'), cell(HEAD[1], 'hd tm bd lt rt'), cell(HEAD[2], 'hd tm bd lt rm')] };
  }

  /* ◎ 全員の歯科の一覧表（1人1行）。左上に歯科の名前・右上に日付の欄 */
  function clinicAll(o) {
    var rows = o.rows || [], cols = [1.5, 7.125, 19.5, 66.125], m = [0, 0.4331 * IN, 0.1575 * IN, 0.4331 * IN];
    /* 表の高さは、Excel の表（35行）の高さまで。上下の余白を Excel より狭くしない（プリンターの刷れない幅で題と日付の上が欠けないように） */
    var top = (26.25 + 7.5 + 26.25) * V, avail = Math.min(PAGE_H - m[0] - m[2] - 4, top + 35 * 23.25 * V);
    return chunk(rows, Math.floor((avail - top) / MIN_ROW)).map(function (part) {
      var rh = round(Math.min(23.25 * V, (avail - top) / Math.max(1, part.length)));
      var out = [
        { h: 26.25 * V, cells: [cell('', ''), cell(o.name, 'ti', { cs: 2, fs: fit(o.name, 26.625 * CH, 16) }), cell(dateLine(''), 'dt ar')] },
        { h: 7.5 * V, cells: [cell('', '', { cs: 4 })] },
        headRow(26.25 * V)];
      part.forEach(function (r, i) {
        var b = (i ? 'th ' : 'td ') + (i === part.length - 1 ? 'bm' : 'bh');
        out.push({ h: rh, cells: [cell('', ''), cell(r.room, b + ' lm rt'), cell(r.name, b + ' lt rt', { fs: fit(r.name, cols[2] * CH, 11) }), cell('', b + ' lt rm')] });
      });
      return page('all', m, cols, out, true);
    });
  }

  /* ◎ 受ける方だけの歯科の一覧表（1人2行）。日付の欄と表を、1枚に入る回数（4回まで）くり返す。枠は3人分（増えればその人数） */
  function clinicFew(o) {
    var rows = o.rows || [], cols = [1.5, 7.125, 19.5, 66.125], m = [0.3543 * IN, 0.4331 * IN, 0.1575 * IN, 0.4331 * IN];
    var avail = PAGE_H - m[0] - m[2] - 4, top = 33.75 * V, GAP = 13.5 * V, fixed = (21 + 7.5 + 26.25) * V;
    return chunk(rows, Math.floor((avail - top - fixed) / (MIN_ROW * 2))).map(function (part) {
      var slots = Math.max(3, part.length), per = fixed + 45 * V * slots;
      var times = Math.max(1, Math.min(4, Math.floor((avail - top) / (per + GAP))));
      var rh = round(Math.min(22.5 * V, ((avail - top) / times - GAP - fixed) / (slots * 2)));
      if (times === 1) rh = round(Math.min(22.5 * V, (avail - top - fixed) / (slots * 2)));
      var out = [{ h: top, cells: [cell('', ''), cell(o.name, 'ti', { cs: 2, fs: fit(o.name, 26.625 * CH, 16) }), cell('', '')] }], n, i;
      for (n = 0; n < times; n++) {
        out.push({ h: 21 * V, cells: [cell('', ''), cell(dateLine(o.year), 'dt', { cs: 3 })] }, { h: 7.5 * V, cells: [cell('', '', { cs: 4 })] }, headRow(26.25 * V));
        for (i = 0; i < slots; i++) {
          var p = part[i] || { room: '', name: '' }, t = i ? 'tm' : 'td';
          out.push({ h: rh, cells: [cell('', ''), cell(p.room, t + ' bm lm rt', { rs: 2 }), cell(p.name, t + ' bm lt rt', { rs: 2, fs: fit(p.name, cols[2] * CH, 11) }), cell('', t + ' bh lt rm')] },
            { h: rh, cells: [cell('', ''), cell('', 'th bm lt rm')] });
        }
        if (times > 1) out.push({ h: GAP, cells: [cell('', '', { cs: 4 })] });
      }
      var pg = page('few', m, cols, out, true);
      pg.times = times; pg.slots = slots;
      return pg;
    });
  }

  /* ◎ 入居者チェック一覧表。左上に題・居室・氏名・自由に使う列（1〜8）。1行おきに灰色 */
  function normCols(n) { n = Math.round(Number(n)); return isFinite(n) && n >= 1 ? Math.min(MAX_COLS, n) : DEF_COLS; }
  function checkList(o) {
    var rows = o.rows || [], n = normCols(o.cols), heads = o.heads || [], S = CHECK_SCALE, cols = [5.5 * S, 15.375 * S], i;
    for (i = 0; i < n; i++) cols.push(65.625 * S / n);
    var m = [0.1575 * IN, 0.1969 * IN, 0, 0.315 * IN];
    var avail = PAGE_H - m[0] - m[2] - 12, top = (20.25 + 12 + 27) * V * S, hh = 27 * V * S, cw = cols[2] * CH;
    return chunk(rows, Math.floor((avail - top) / MIN_ROW)).map(function (part) {
      var rh = round(Math.min(18.75 * V * S, (avail - top) / Math.max(1, part.length)));
      var out = [
        { h: 20.25 * V * S, cells: [cell('', ''), cell(o.title, 'ct al', { cs: n + 1, fs: fit(o.title, (15.375 + 65.625) * S * CH, 12 * S) })] },
        { h: 12 * V * S, cells: [cell('', '', { cs: n + 2 })] },
        { h: hh, cells: [cell('', 'tt bt lt rt'), cell('', 'tt bt lt rt')] }];
      for (i = 0; i < n; i++) out[2].cells.push(cell(heads[i], 'tt bt lt rt wr', { fs: fitWrap(heads[i], cw, hh, 9 * S) }));
      part.forEach(function (r, k) {
        var b = 'tt bt lt rt' + (k % 2 ? ' gy' : '');
        var c = [cell(r.room, b + ' ar', { fs: round(11 * S) }), cell(r.name, b + ' al', { fs: fit(r.name, cols[1] * CH, 11 * S) })];
        for (i = 0; i < n; i++) c.push(cell('', b));
        out.push({ h: rh, cells: c });
      });
      return page('chk', m, cols, out, false);
    });
  }

  /* 共通 DB の設定（res_list_cfg_get の答え）→ 画面の形。形の違う値は空にする */
  function normCfg(d) {
    var ids = [], seen = {};
    (d && Array.isArray(d.ids) ? d.ids : []).forEach(function (i) { i = str(i); if (i && !seen['_' + i]) { seen['_' + i] = true; ids.push(i); } });
    return { rev: d && Number(d.rev) > 0 ? Number(d.rev) : 0, a: d ? str(d.a) : '', b: d ? str(d.b) : '', ids: ids };
  }
  /* 登録の食い違い: 読んだ時（base）から自分が変えた所だけを、先に登録された内容（theirs）に当てる */
  function mergeCfg(base, mine, theirs) {
    var has = function (l, x) { return l.indexOf(x) >= 0; };
    var ids = theirs.ids.filter(function (x) { return !(has(base.ids, x) && !has(mine.ids, x)); });
    mine.ids.forEach(function (x) { if (!has(base.ids, x) && !has(ids, x)) ids.push(x); });
    var pick = function (k) { return mine[k].trim() !== base[k].trim() ? mine[k] : theirs[k]; };
    return { rev: theirs.rev, a: pick('a'), b: pick('b'), ids: ids };
  }
  function sameCfg(x, y) { return x.a.trim() === y.a.trim() && x.b.trim() === y.b.trim() && x.ids.slice().sort().join('\n') === y.ids.slice().sort().join('\n'); }

  return { MAX_COLS: MAX_COLS, DEF_COLS: DEF_COLS, people: people, roomsOf: roomsOf, rowsOf: rowsOf, cmpRoom: cmpRoom, roomKey: roomKey, defaultYear: defaultYear, dateLine: dateLine,
    clinicAll: clinicAll, clinicFew: clinicFew, checkList: checkList, normCols: normCols, normCfg: normCfg, sameCfg: sameCfg, mergeCfg: mergeCfg, fit: fit, fitWrap: fitWrap };
});
