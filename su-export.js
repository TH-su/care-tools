/*
 * su-export.js — 全データの書き出しの「中身を作る」部品（2026-10-26 新設・使える人の管理の「全データの書き出し」）
 * ════════════════════════════════════════════════════════════════
 * ここは通信も画面も触らない純関数だけ（試験は check/unit/export_zip_test.js）。
 *   zip(files)          … 圧縮しない ZIP（stored）を作る。外部の部品に頼らない。名前は UTF-8 の印（bit 11）付き
 *                         （Word の .docx も同じ ZIP。決まった3つの名前 OOXML_NAMES だけは名前の規則の外でも入れる・2026-12-13）
 *   csv(rows, cols)     … 表計算用の CSV（UTF-8・BOM 付き・改行は CRLF）。
 *                         ★先頭が = + - @ タブ 改行 の値は、頭に ' を付ける（表計算ソフトが式として動かさないように）。
 *                           そのため CSV は「見る用」。元の値のとおりに戻すのは JSON の方（説明書きにも書く）
 *   tableOf(value)      … GAS の応答を、CSV にできる「行の並び」に寄せる（できない形なら null）
 *   readme(meta)        … ZIP の最初に入れる説明書き（何がどこに・何件・入っていないもの・扱いの注意）
 *   counts(data)        … {表: 行の配列} から {表: 件数}
 * ★値の中身はどこにも送らない・端末に残さない（呼ぶ側も Blob を保存させるだけ）。
 */
(function (global) {
  'use strict';

  /* ── UTF-8 ── */
  function utf8(s) { return new TextEncoder().encode(String(s)); }

  /* ── CRC-32（ZIP の決まり。表を1回だけ作る）── */
  var CRC_T = null;
  function crc32(bytes) {
    if (!CRC_T) {
      CRC_T = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_T[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) crc = CRC_T[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  /* ZIP の日時（DOS 形式・端末の時刻） */
  function dosTime(d) {
    return {
      time: ((d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2)) & 0xFFFF,
      date: (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF
    };
  }

  /* files: [{name:'db/kv_entries.json', data: 文字列 か Uint8Array}] → Uint8Array（ZIP 1つ）
     ★名前は英数字と / . _ - だけを受ける（よその階層へ展開させない・どの解凍ソフトでも同じ名前にする）。
       名前が重なった時・4GB を超えた時・65535 個を超えた時は作らずに例外（途中まで作った物を渡さない）。 */
  var NAME_RE = /^[A-Za-z0-9_\-]+(\/[A-Za-z0-9_\-]+)*\.[A-Za-z0-9]+$/;
  /* Word（.docx）の決まった名前（2026-12-13・事故報告書の下書きの書き出し）。この3つだけは上の規則の外でも入れる（よその階層へは出ない名前） */
  var OOXML_NAMES = { '[Content_Types].xml': 1, '_rels/.rels': 1, 'word/_rels/document.xml.rels': 1 };
  function zipParts(files, when) {
    var d = dosTime(when || new Date());
    var seen = {}, parts = [], central = [], offset = 0;
    if (files.length > 65535) throw new Error('ファイルが多すぎます');
    files.forEach(function (f) {
      if (!(NAME_RE.test(f.name) || OOXML_NAMES[f.name] === 1) || f.name.length > 200) throw new Error('ZIP に入れられない名前です: ' + f.name);
      if (seen[f.name]) throw new Error('同じ名前が2つあります: ' + f.name);
      seen[f.name] = true;
      var name = utf8(f.name);
      var data = (f.data instanceof Uint8Array) ? f.data : utf8(f.data);
      var crc = crc32(data);
      if (offset + 30 + name.length + data.length > 0xFFFFFFFF) throw new Error('大きすぎて ZIP にできません');
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);   // ローカルヘッダの印
      lh.setUint16(4, 20, true);           // 展開に要る版（2.0）
      lh.setUint16(6, 0x0800, true);       // 名前は UTF-8
      lh.setUint16(8, 0, true);            // 圧縮しない（stored）
      lh.setUint16(10, d.time, true);
      lh.setUint16(12, d.date, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true);
      lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true);
      lh.setUint16(28, 0, true);
      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);   // 中央ディレクトリの印
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true);
      ch.setUint16(12, d.time, true);
      ch.setUint16(14, d.date, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true);
      ch.setUint32(24, data.length, true);
      ch.setUint16(28, name.length, true);
      ch.setUint16(30, 0, true);
      ch.setUint16(32, 0, true);
      ch.setUint16(34, 0, true);
      ch.setUint16(36, 0, true);
      ch.setUint32(38, 0, true);
      ch.setUint32(42, offset, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var csize = central.reduce(function (s, p) { return s + p.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, csize, true);
    end.setUint32(16, offset, true);
    return parts.concat(central, [new Uint8Array(end.buffer)]);
  }
  /* 1つの配列にした ZIP（試験・小さい物用。画面は zipParts を Blob にする） */
  function zip(files, when) {
    var all = zipParts(files, when);
    var out = new Uint8Array(all.reduce(function (s, a) { return s + a.length; }, 0)), p = 0;
    all.forEach(function (a) { out.set(a, p); p += a.length; });
    return out;
  }

  /* ── CSV ── */
  var RISKY = /^[=+\-@\t\r]/;
  var CELL_MAX = 32000;
  function cell(v) {
    var s;
    if (v === null || v === undefined) s = '';
    else if (typeof v === 'object') s = JSON.stringify(v);
    else s = String(v);
    /* Excel の1つのセルの上限（32,767 字）を越える値は、切れた値を見せずに JSON を見るよう書く */
    if (s.length > CELL_MAX) s = '（長すぎるため JSON の方を見てください：' + s.length + ' 字）';
    if (RISKY.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  /* rows: 行（オブジェクト）の配列。cols を省くと、全部の行に出てくる項目名を、出てきた順に並べる */
  function columnsOf(rows) {
    var cols = [], seen = {};
    rows.forEach(function (r) {
      Object.keys(r || {}).forEach(function (k) { if (!seen.hasOwnProperty(k)) { seen[k] = true; cols.push(k); } });
    });
    return cols;
  }
  function csv(rows, cols) {
    cols = cols && cols.length ? cols : columnsOf(rows);
    var lines = [cols.map(cell).join(',')];
    rows.forEach(function (r) {
      lines.push(cols.map(function (c) { return cell(r == null ? null : r[c]); }).join(','));
    });
    return '﻿' + lines.join('\r\n') + '\r\n';
  }

  /* GAS の応答の一部を、CSV にできる行の並びへ寄せる。
     ・オブジェクトの配列 → そのまま
     ・値の配列 → {値} の1列
     ・オブジェクト（キー→中身）→ {キー, 中身} の行（中身は CSV で JSON の文字になる）
     ・それ以外 → null（CSV を作らない。JSON の方にはそのまま入る） */
  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function tableOf(v) {
    if (Array.isArray(v)) {
      if (v.every(isObj)) return v;
      return v.map(function (x) { return { '値': x }; });
    }
    if (isObj(v)) {
      return Object.keys(v).map(function (k) {
        var x = v[k];
        return isObj(x) ? Object.assign({ 'キー': k }, flatOne(x)) : { 'キー': k, '中身': x };
      });
    }
    return null;
  }
  /* 1段だけ開く（入れ子の中身は JSON の文字のまま列に入る） */
  function flatOne(o) {
    var r = {};
    Object.keys(o).forEach(function (k) { r[k === 'キー' ? 'キー(元)' : k] = o[k]; });
    return r;
  }

  function counts(data) {
    var c = {};
    Object.keys(data).forEach(function (k) { c[k] = Array.isArray(data[k]) ? data[k].length : 0; });
    return c;
  }

  /* データベースの分で、書き出しに入らないもの（2026-12-26・代表者の決定）。
     入らない表・箱の正本は、戻せるかの試験（check/import_e2e.mjs の OUT_TABLES・OUT_SCHEMAS・PLATFORM）の理由つきの一覧。
     そこへ足した時は、ここにも足すか、書かない理由を試験（check/unit/export_zip_test.js の 7）に書く（説明の無い表・箱があると試験が落ちる。
     一覧に無い物を「入らない」と書いても落ちる。試験が見分けるのは箱・表の型の単位まで）。
       what … 何が入らないか（領域・表の名前つき）／note … 取り違えやすい「入る物」などの断り（無ければ書かない）
     画面（accounts.html の「入らないもの」）と使い方（help.html）も、同じ物を職員に分かる言葉で書く */
  var NOT_IN_DB = [
    { what: 'ログインの仕組みの中身（Supabase が管理する領域 auth の、パスワード・2段階認証の登録など）',
      note: '使える人の一覧（メールアドレス・役割）と、アプリの使える人・メニューの設定は入っています' },
    { what: '添付したファイル（ファイル置き場 Storage にある、職員マスタ・入居申込・調整・採用管理の書類、証の写し、設備・修繕の記録の写真や書類）',
      note: '入居者の顔写真と家族構成図の絵は、表の中にあるので入っています' },
    { what: '仕組みの内部の領域（private）にある物（設定と合言葉の類・回数の控え、端末の登録と取り消し・2段階認証を外した記録、勤怠の「記録されていない打刻」の控え、体重の記録を取り消した・完全に消した時の印）' },
    { what: '給与（月の給与・賞与・年末調整・口座など、名前が payroll_ で始まる表の全部）',
      note: '給与の画面の「振込と書き出し」で、確定した月の仕訳・賃金台帳・明細一覧を書き出せます（賞与・年末調整は、それぞれのタブから）。それでも給与の全部の控えにはなりません' },
    { what: '厨房アプリの記録（別の領域 kitchen・kitchen_private）' },
    { what: '「話して残す」の録音と下書き（別の領域 voice）',
      note: '決めた日数で消えます。確定した申し送りは、ケアログの記録として入っています' }
  ];
  function notInDbLine(x) { return x.what + (x.note ? '。' + x.note : ''); }

  /* ── 説明書き ── */
  var SCOPE = { tenant: 'この事業者の行だけ', self: 'この事業者の1行だけ', shared: 'ケアログの表（テナントの印なし・全行）' };
  function pad(s, n) { s = String(s); return s + new Array(Math.max(0, n - s.length) + 1).join(' '); }
  function readme(m) {
    var L = [];
    L.push('全データの書き出し — 説明書き');
    L.push('════════════════════════════════════════');
    L.push('事業者: ' + (m.tenantName || '') + '（' + (m.tenantId || '') + '）');
    L.push('書き出した日時: ' + m.startedAt);
    L.push('書き出した人: ' + m.actorEmail);
    L.push('書き出しの番号: ' + m.runId + '（データベースの export_runs に、日時・人・件数が残っています）');
    L.push('');
    L.push('■ 扱いの注意');
    L.push('・入居者・ご家族・職員の個人情報がそのまま入っています。鍵はかかっていません。');
    L.push('・共有フォルダ・メール・チャットに置かないでください。使い終わったら消してください。');
    L.push('');
    L.push('■ 中身の場所');
    L.push('・README.txt     … この説明書き');
    L.push('・manifest.json  … 機械が読む目録（表・系統ごとの件数・列の一覧）');
    L.push('・db/<表>.json   … データベース（Supabase）の表。元の値のとおり（日時・数・配列・JSON もそのまま）');
    L.push('・db/<表>.csv    … 同じ表を表計算ソフト用にしたもの（UTF-8・BOM 付き）');
    L.push('・gas/<系統>.json … Google（GAS）から読んだもの。応答のまま');
    L.push('・gas/<系統>__<部分>.csv … その中で表の形にできた部分');
    L.push('');
    L.push('■ CSV について');
    L.push('・先頭が = + - @ の値は、表計算ソフトで式として動かないよう、頭に \' を付けています。');
    L.push('・JSON の値（同期データの中身など）は、1つのセルに JSON の文字で入っています。');
    L.push('・32,000 字を越える値は、表計算ソフトのセルに入らないため「JSON の方を見てください」と書いてあります。');
    L.push('・元の値に戻す・ほかの仕組みへ移す時は、CSV ではなく JSON を使ってください。');
    L.push('');
    L.push('■ データベース（Supabase）の表  合計 ' + m.dbTotal + ' 行');
    m.tables.forEach(function (t) {
      L.push('');
      L.push('【' + t.name + '】 ' + t.count + ' 行（' + (SCOPE[t.scope] || t.scope) + '）');
      L.push('  ' + (t.comment || '（説明なし）'));
      if (t.hidden && t.hidden.length) L.push('  書き出していない列（合言葉・鍵の類）: ' + t.hidden.join('、'));
      L.push('  列: ' + (t.columns || []).map(function (c) {
        return c.name + '（' + c.type + (c.comment ? '・' + c.comment : '') + '）';
      }).join('、'));
    });
    L.push('');
    L.push('■ Google（GAS）');
    m.gas.forEach(function (g) {
      var st = g.ok ? (g.count + ' 件') : ('入っていません: ' + (g.note || ''));
      L.push('・' + pad(g.title, 16) + ' ' + st + (g.ok && g.note ? '（' + g.note + '）' : ''));
    });
    L.push('');
    L.push('■ 入っていないもの');
    L.push('この書き出しだけでは、全部の控えになりません。');
    L.push('');
    L.push('〔データベース（Supabase）の側で入らないもの〕');
    NOT_IN_DB.forEach(function (x) { L.push('・' + notInDbLine(x)); });
    L.push('・合言葉・鍵の類の列（名前に token・secret・password・api_key・pin・private_key を含む文字の列。表ごとに上に書いてあります）。勤怠の打刻のはじめのパスコードのもと（職員マスタの誕生日・今までの番号）は、この名前に当たらないので入っています。本人が決めた打刻のパスコードは入っていません');
    if (m.notIncluded && m.notIncluded.length) {
      L.push('');
      L.push('〔Google（GAS）の側で読んでいないもの〕');
      L.push('新しい保存先（データベース）へ切り替えた種類と、データベースへ写している種類は、その分が上のデータベースの表に入っています（添付したファイルを除く）。');
      m.notIncluded.forEach(function (s) { L.push('・' + s); });
    }
    L.push('');
    return '﻿' + L.join('\r\n');
  }

  global.SUExport = { zip: zip, zipParts: zipParts, crc32: crc32, csv: csv, columnsOf: columnsOf, tableOf: tableOf, readme: readme, counts: counts, NAME_RE: NAME_RE, NOT_IN_DB: NOT_IN_DB.map(function (x) { return { what: x.what, note: x.note || '', line: notInDbLine(x) }; }) };
})(typeof window !== 'undefined' ? window : globalThis);
