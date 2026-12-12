/* sup-invoice-calc.js — 消耗品管理：締めた月のご家族向けの請求書（PDF）と、渡した控えの純関数（2026-12-12 本人指示）
 *
 * 画面（supplies.html）から使う。通信・端末への保存・DOM には触れない（試験は check/unit/sup_invoice_calc_test.js）。
 *   group(rows)               明細の行（supplies-calc.js の billRows・絞り込みなし）を入居者ごとにまとめる。共用（提供先なし）は入れない
 *   problems(g)               その方の請求書を作れない理由（氏名が引けない・金額の無い行がある）。無ければ []
 *   invoiceNo(ym, rid)        請求書の番号（月と入居者の番号から決まる。同じ月・同じ方なら何度作っても同じ）
 *   fileName(ym, rid)         PDF のファイル名（氏名は入れない）
 *   wrap(text, maxW, size, measure)   1行に収まるように文字で折り返す（measure は外から渡す＝端末の書体で測る）
 *   layout(inv, measure)      A4 縦（150dpi・1240×1754 の点）に描く指示の並びをページごとに返す。改ページは表の行の単位
 *   handover(rows)            共通 DB（統合 0195 sup_handover_list）の行から、入居者ごとの今の控え（取り消されていない最後の「渡した」）と履歴を作る
 *   checkHandover(o, today)   渡したを記録する前の形の確かめ（渡し方・日・額）。DB と同じ規則
 *   METHODS                   渡し方の名前（hand 手渡し・mail 郵送・email メール）
 * 決まり:
 *   ・PDF は端末の中で作るだけで、どこにも送らない・置かない。この部品は PDF を作らない（描く指示を作るだけ）
 *   ・数字（合計・税率ごとの内訳）は画面が supplies-calc.js で出した値をそのまま受け取る。ここで計算し直さない
 *   ・税率ごとの内訳と切り捨ては1通に1回（ページごとにしない）
 */
(function (root) {
  'use strict';

  var W = 1240, H = 1754;               /* A4 縦を 150dpi で（210mm×297mm） */
  var ML = 118, MR = 118, MT = 106, MB = 110;
  var RIGHT = W - MR;
  var SZ = { title: 50, amount: 46, name: 34, body: 25, small: 21 };
  var ROW = 44;                          /* 表の1行の高さ（折り返しの1行ごと） */
  var COL = { date: ML, item: ML + 210, qtyR: RIGHT - 190, amtR: RIGHT };
  var QTY_W = 220;                       /* 数量の欄の幅。長い数量（月額の計算の式・長い単位名）はこの中で折り返し、品目の欄に重ねない */
  var FOOT = H - 70;                     /* ページ番号の行 */
  var BOTTOM = H - MB;                   /* 本文をここより下に描かない */

  var METHODS = { hand: '手渡し', mail: '郵送', email: 'メール' };
  var YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var RID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

  function str(v) { return (v === null || v === undefined) ? '' : String(v); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function ymText(ym) {
    var m = YM_RE.exec(str(ym));
    return m ? (m[1] + '年' + Number(m[2]) + '月分') : '';
  }
  function yen(n) { return isNum(n) ? String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '円' : '—'; }

  /* ── 入居者ごとにまとめる ── */
  function group(rows) {
    var list = Array.isArray(rows) ? rows : [];
    var out = [], idx = {};
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || typeof r !== 'object') continue;
      var rid = str(r.residentId).trim();
      if (!rid) continue;                              /* 共用（提供先なし）はご家族への請求に入れない */
      if (idx[rid] === undefined) { idx[rid] = out.length; out.push({ rid: rid, name: str(r.name).trim(), rows: [], total: 0, noAmount: 0 }); }
      var g = out[idx[rid]];
      if (!g.name && str(r.name).trim()) g.name = str(r.name).trim();
      g.rows.push(r);
      if (isNum(r.amount)) g.total += r.amount; else g.noAmount += 1;
    }
    return out;
  }
  function problems(g) {
    var p = [];
    if (!g || !str(g.name)) p.push('noname');
    if (g && g.noAmount > 0) p.push('noamount');
    if (g && !RID_RE.test(str(g.rid))) p.push('badid');
    return p;
  }
  function invoiceNo(ym, rid) {
    var m = YM_RE.exec(str(ym));
    return m ? ('S' + m[1] + m[2] + '-' + str(rid)) : '';
  }
  function fileName(ym, rid) {
    var m = YM_RE.exec(str(ym));
    var safe = str(rid).replace(/[^A-Za-z0-9_.-]/g, '_');
    return m ? ('消耗品ご請求書_' + m[1] + '年' + Number(m[2]) + '月分_' + safe + '.pdf') : '';
  }

  /* ── 折り返し（文字の単位。英数字の語の途中でも切る＝欄からはみ出さないことを先にする） ── */
  function wrap(text, maxW, size, measure, bold) {
    var s = str(text).replace(/[\r\n\t]+/g, ' ');
    if (!s) return [''];
    var lines = [], cur = '';
    var chars = Array.from ? Array.from(s) : s.split('');
    for (var i = 0; i < chars.length; i++) {
      var next = cur + chars[i];
      if (cur && measure(next, size, !!bold) > maxW) {
        lines.push(cur);
        cur = chars[i] === ' ' ? '' : chars[i];
      } else cur = next;
    }
    if (cur || !lines.length) lines.push(cur);
    return lines;
  }

  /* ── 描く指示 ──
   * inv = { ym, rid, name, issueDate:'YYYY/MM/DD', issuer:[行], bank:'', rows:[{date,item,qty,amt}], total, tax:[{label, amt, note}], taxNote:'', contact:'' }
   * 返す: { w, h, pages:[ [op…] … ] }  op = {t:'text', x, y, s, b, al:'l'|'r'|'c', text} | {t:'line', x1, y1, x2, y2, w} | {t:'rect', x, y, w, h, fill}
   */
  function layout(inv, measure) {
    inv = inv || {};
    var pages = [], ops = null, y = 0;
    var name = str(inv.name), subject = ymText(inv.ym) + '　消耗品のご利用代金';
    var no = invoiceNo(inv.ym, inv.rid);
    function T(x, yy, s, text, al, b) { ops.push({ t: 'text', x: x, y: yy, s: s, b: !!b, al: al || 'l', text: str(text) }); }
    function L(x1, y1, x2, y2, w) { ops.push({ t: 'line', x1: x1, y1: y1, x2: x2, y2: y2, w: w || 1 }); }
    function R(x, yy, w, h, fill) { ops.push({ t: 'rect', x: x, y: yy, w: w, h: h, fill: fill }); }
    function tableHead() {
      R(ML, y - 34, RIGHT - ML, 48, 'head');
      T(COL.date + 8, y, SZ.small, '日付', 'l', true);
      T(COL.item + 8, y, SZ.small, '品目', 'l', true);
      T(COL.qtyR - 8, y, SZ.small, '数量', 'r', true);
      T(COL.amtR - 8, y, SZ.small, '金額（税込）', 'r', true);
      y += 14; L(ML, y, RIGHT, y, 2);
      y += ROW - 6;
    }
    function newPage(first) {
      ops = []; pages.push(ops);
      if (first) {
        T(W / 2, MT + 44, SZ.title, 'ご請求書', 'c', true);
        T(RIGHT, MT, SZ.small, '発行日　' + str(inv.issueDate), 'r');
        T(RIGHT, MT + 30, SZ.small, '請求書番号　' + no, 'r');
        /* 宛名（左）と発行者（右）を同じ高さから */
        var top = MT + 130;
        T(ML, top + 34, SZ.name, (name || '') + '　様', 'l', true);
        L(ML, top + 50, ML + 560, top + 50, 2);
        T(ML, top + 100, SZ.body, subject);
        T(ML, top + 140, SZ.body, '下記のとおりご請求申し上げます。');
        var iy = top + 4, ix = ML + 640, iw = RIGHT - ix;
        (Array.isArray(inv.issuer) ? inv.issuer : []).forEach(function (line, k) {
          wrap(line, iw, SZ.small, measure, k === 0).forEach(function (part) { iy += 30; T(ix, iy, SZ.small, part, 'l', k === 0); });
        });
        y = Math.max(top + 190, iy + 30);
        /* いちばん大事な1点: ご請求金額 */
        R(ML, y, RIGHT - ML, 96, 'band');
        L(ML, y, RIGHT, y, 2); L(ML, y + 96, RIGHT, y + 96, 2);
        T(ML + 24, y + 60, SZ.body, 'ご請求金額（税込）', 'l', true);
        T(RIGHT - 24, y + 64, SZ.amount, yen(inv.total), 'r', true);
        y += 96 + 80;
      } else {
        T(ML, MT + 10, SZ.small, 'ご請求書（続き）　' + name + '　様　' + subject);
        T(RIGHT, MT + 10, SZ.small, '請求書番号　' + no, 'r');
        L(ML, MT + 26, RIGHT, MT + 26, 1);
        y = MT + 100;
      }
      tableHead();
    }
    newPage(true);

    var rows = Array.isArray(inv.rows) ? inv.rows : [];
    var itemW = (COL.qtyR - 8 - QTY_W - 16) - (COL.item + 8);
    rows.forEach(function (r) {
      var lines = wrap(r && r.item, itemW, SZ.body, measure);
      var qlines = wrap(r && r.qty, QTY_W, SZ.body, measure);
      var hgt = Math.max(lines.length, qlines.length) * ROW;
      if (y + hgt - ROW + 16 > BOTTOM) newPage(false);
      T(COL.date + 8, y, SZ.body, r && r.date);
      lines.forEach(function (ln, k) { T(COL.item + 8, y + k * ROW, SZ.body, ln); });
      qlines.forEach(function (ln, k) { T(COL.qtyR - 8, y + k * ROW, SZ.body, ln, 'r'); });
      T(COL.amtR - 8, y, SZ.body, r && r.amt, 'r');
      y += hgt;
      L(ML, y - ROW + 14, RIGHT, y - ROW + 14, 1);
    });

    /* 表の下のまとめ（合計・税率ごとの内訳・振込先・お問い合わせ）。収まらなければ次の紙へまとめて送る（内訳を2枚に割らない） */
    var tail = [];
    tail.push({ kind: 'total' });
    (Array.isArray(inv.tax) ? inv.tax : []).forEach(function (g) { tail.push({ kind: 'tax', g: g }); });
    if (str(inv.taxNote)) tail.push({ kind: 'note', text: inv.taxNote });
    if (str(inv.bank)) wrap(inv.bank, RIGHT - ML, SZ.body, measure).forEach(function (t, k) { tail.push({ kind: 'bank', text: t, first: k === 0 }); });
    if (str(inv.contact)) tail.push({ kind: 'contact', text: inv.contact });
    var need = 30 + tail.length * 40 + 30;
    if (y + need > BOTTOM) newPage(false);
    y += 6;
    tail.forEach(function (x) {
      if (x.kind === 'total') {
        L(ML, y - 30, RIGHT, y - 30, 2);
        T(COL.qtyR - 8, y + 6, SZ.body, '合計（' + rows.length + '行）', 'r', true);
        T(COL.amtR - 8, y + 6, SZ.body, yen(inv.total), 'r', true);
        y += 60;
      } else if (x.kind === 'tax') {
        T(COL.qtyR - 8, y, SZ.small, str(x.g.label), 'r');
        T(COL.amtR - 8, y, SZ.small, str(x.g.amt), 'r');
        if (str(x.g.note)) { y += 30; T(COL.amtR - 8, y, SZ.small, x.g.note, 'r'); }
        y += 36;
      } else if (x.kind === 'note') {
        T(RIGHT - 8, y, SZ.small, x.text, 'r'); y += 44;
      } else if (x.kind === 'bank') {
        if (x.first) { y += 10; L(ML, y - 30, RIGHT, y - 30, 1); }
        T(ML, y, SZ.body, x.text, 'l', x.first); y += 38;
      } else if (x.kind === 'contact') {
        y += 6; T(ML, y, SZ.small, x.text); y += 36;
      }
    });

    var n = pages.length;
    pages.forEach(function (p, k) { p.push({ t: 'text', x: W / 2, y: FOOT, s: SZ.small, b: false, al: 'c', text: (k + 1) + ' / ' + n }); });
    return { w: W, h: H, pages: pages };
  }

  /* ── 渡した控え ── */
  function handover(rows) {
    var list = Array.isArray(rows) ? rows : [];
    var voided = {}, by = {}, i, r;
    for (i = 0; i < list.length; i++) {
      r = list[i];
      if (r && r.action === 'void' && isNum(Number(r.voidOf)) && r.voidOf !== null) voided[String(r.voidOf)] = true;
    }
    for (i = 0; i < list.length; i++) {
      r = list[i];
      if (!r || r.action !== 'give') continue;
      var rid = str(r.resident);
      if (!RID_RE.test(rid) || !METHODS[r.method] || !DATE_RE.test(str(r.on))) continue;
      var e = { id: Number(r.id), method: r.method, methodName: METHODS[r.method], on: str(r.on),
        amount: isNum(r.amount) ? r.amount : null, by: str(r.by), at: str(r.at), voided: !!voided[String(r.id)] };
      by[rid] = by[rid] || { cur: null, history: [] };
      by[rid].history.push(e);
      if (!e.voided && (!by[rid].cur || e.id > by[rid].cur.id)) by[rid].cur = e;
    }
    return by;
  }
  function checkHandover(o, today) {
    o = o || {};
    if (!YM_RE.test(str(o.ym))) return 'badym';
    if (!RID_RE.test(str(o.rid))) return 'badresident';
    if (!METHODS[o.method]) return 'badmethod';
    var d = str(o.on);
    if (!DATE_RE.test(d) || d < '2020-01-01') return 'baddate';
    if (DATE_RE.test(str(today))) {
      var t = new Date(str(today) + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + 1);
      if (d > t.toISOString().slice(0, 10)) return 'baddate';
    }
    if (!isNum(o.amount) || o.amount < 0 || o.amount > 99999999 || Math.round(o.amount) !== o.amount) return 'badamount';
    return '';
  }

  var api = { VERSION: '2026-12-12', METHODS: METHODS, SIZE: { w: W, h: H },
    group: group, problems: problems, invoiceNo: invoiceNo, fileName: fileName, ymText: ymText,
    wrap: wrap, layout: layout, handover: handover, checkHandover: checkHandover };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SupInvoiceCalc = api;
})(typeof window !== 'undefined' ? window : this);
