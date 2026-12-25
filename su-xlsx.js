/* su-xlsx.js — 表を Excel のファイル（.xlsx）にする小さい共通部品（2026-12-25 新設）
 * ・外の部品を使わず、画面の中だけで作る（圧縮しない ZIP）。通信・保存・画面には触れない純関数
 * ・SUXlsx.build([{ name: シートの名前, cols: [列の幅（文字数）], rows: [[セル…]…] }]) → Uint8Array
 *   セル: 文字・数・null（空）・{ v: 文字か数, s: 'h' 見出し（太字・灰）|'b' 枠つき|'t' 題（太字・大きい） }
 * ・文字は必ず文字のセル（inlineStr）で入れるので、= で始まる値も式にならない。シートの名前は Excel の決まり（31字・使えない記号・重なり）に直す
 * ・試験: check/unit/su_xlsx_test.js */
(function (root) {
  'use strict';
  var TABLE = null;
  function crc(b) {
    var i, k, c;
    if (!TABLE) { TABLE = []; for (i = 0; i < 256; i++) { c = i; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TABLE[i] = c >>> 0; } }
    for (c = 0xFFFFFFFF, i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function x(s) { return String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '$1').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function col(i) { var s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; }
  function sheetNames(list) {
    var used = {};
    return list.map(function (s, i) {
      var n = String(s.name || '').replace(/[\\\/?*\[\]:]/g, ' ').replace(/^'+|'+$/g, '').trim() || 'シート' + (i + 1), b = n.slice(0, 31), k = 2;
      n = b; while (used[n.toLowerCase()]) { n = b.slice(0, 27) + '(' + k++ + ')'; }
      used[n.toLowerCase()] = 1; return n;
    });
  }
  var ST = { h: 1, b: 2, t: 3 };
  function sheetXml(s) {
    var h = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">';
    if (s.cols && s.cols.length) h += '<cols>' + s.cols.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (+w || 10) + '" customWidth="1"/>'; }).join('') + '</cols>';
    return h + '<sheetData>' + (s.rows || []).map(function (r, ri) {
      return '<row r="' + (ri + 1) + '">' + (r || []).map(function (c, ci) {
        var o = c && typeof c === 'object' ? c : { v: c }, v = o.v, a = ' r="' + col(ci) + (ri + 1) + '"' + (ST[o.s] ? ' s="' + ST[o.s] + '"' : '');
        if (v == null || v === '' || (typeof v === 'number' && !isFinite(v))) return ST[o.s] ? '<c' + a + '/>' : '';
        return typeof v === 'number' ? '<c' + a + '><v>' + v + '</v></c>' : '<c' + a + ' t="inlineStr"><is><t xml:space="preserve">' + x(v) + '</t></is></c>';
      }).join('') + '</row>';
    }).join('') + '</sheetData></worksheet>';
  }
  function files(sheets) {
    var nm = sheetNames(sheets), H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', P = 'http://schemas.openxmlformats.org/', OR = P + 'officeDocument/2006/relationships', M = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    var bd = '<border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border>';
    return [
      ['[Content_Types].xml', H + '<Types xmlns="' + P + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + M + 'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="' + M + 'styles+xml"/>' + nm.map(function (n, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="' + M + 'worksheet+xml"/>'; }).join('') + '</Types>'],
      ['_rels/.rels', H + '<Relationships xmlns="' + P + 'package/2006/relationships"><Relationship Id="rId1" Type="' + OR + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', H + '<workbook xmlns="' + P + 'spreadsheetml/2006/main" xmlns:r="' + OR + '"><sheets>' + nm.map(function (n, i) { return '<sheet name="' + x(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', H + '<Relationships xmlns="' + P + 'package/2006/relationships">' + nm.map(function (n, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + OR + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') + '<Relationship Id="rId' + (nm.length + 1) + '" Type="' + OR + '/styles" Target="styles.xml"/></Relationships>'],
      ['xl/styles.xml', H + '<styleSheet xmlns="' + P + 'spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="游ゴシック"/></font><font><b/><sz val="11"/><name val="游ゴシック"/></font><font><b/><sz val="14"/><name val="游ゴシック"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEEEEE"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' + bd + '</borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/><xf fontId="1" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf borderId="1" applyBorder="1"/><xf fontId="2" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>']
    ].concat(sheets.map(function (s, i) { return ['xl/worksheets/sheet' + (i + 1) + '.xml', sheetXml(s)]; }));
  }
  function build(sheets) {
    var enc = new TextEncoder(), parts = [], cen = [], off = 0;
    function le(a) { var o = []; a.forEach(function (p) { for (var i = 0; i < p[1]; i++) o.push((p[0] >>> (8 * i)) & 255); }); return o; }
    files(sheets && sheets.length ? sheets : [{ name: '', rows: [] }]).forEach(function (f) {
      var n = enc.encode(f[0]), d = enc.encode(f[1]), c = crc(d), h = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [c, 4], [d.length, 4], [d.length, 4], [n.length, 2], [0, 2]];
      var loc = le([[0x04034b50, 4]].concat(h));
      parts.push(loc, n, d); cen.push(le([[0x02014b50, 4], [20, 2]].concat(h, [[0, 2], [0, 2], [0, 2], [0, 4], [off, 4]])), n);
      off += loc.length + n.length + d.length;
    });
    var cl = cen.reduce(function (a, b) { return a + b.length; }, 0), k = cen.length / 2, all = parts.concat(cen, [le([[0x06054b50, 4], [0, 2], [0, 2], [k, 2], [k, 2], [cl, 4], [off, 4], [0, 2]])]);
    var out = new Uint8Array(all.reduce(function (a, b) { return a + b.length; }, 0)), p = 0;
    all.forEach(function (b) { out.set(b, p); p += b.length; });
    return out;
  }
  var api = { build: build, MIME: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') root.SUXlsx = api;
})(typeof window !== 'undefined' ? window : this);
