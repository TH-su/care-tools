/* sup-dun-calc.js — 消耗品管理：入金の予定日を過ぎた請求書の、ご家族へのお支払いのご連絡の下書き・使った日の記録・回収率の純関数（2026-12-15 本人指示）
 *
 * 画面（supplies.html）から使う。通信・端末への保存・DOM には触れない（試験は check/unit/sup_dun_calc_test.js）。
 *   normList(d)                 共通 DB（統合 0223 sup_dun_list）の答えを確かめて揃える。形の違う行は捨てる。答えが崩れていれば null
 *   byInvoice(rows)             月×番号ごとの使った日の記録（使った日の古い順）と、いちばん早い使った日（first）
 *   rates(payL, dunRows, from, to, today)
 *                               月ごとの「期日内の入金」と「連絡の後の入金」の割合の材料（{n 入金, d 数える通数}）と合計。
 *                               dunRows が null（使った日を読めない）の時は連絡の後の入金を null にする（画面は「—」）
 *   rateText(x)                 「3/4（75%）」。数える通数が0か null なら「—」（0% と言わない）
 *   draft(kind, o)              1回目（やわらかい）・2回目の下書きの文。o = {name, ym, amount, due, facility, tel, staff, bank, firstOn}
 *   checkUse(o, today)          使った日の記録の形の確かめ（DB と同じ規則）。良ければ ''、違えば理由の語
 * 決まり（数え方は仮置き・2026-12-15）:
 *   ・数えるのは通数（金額ではない）。請求額は渡した控え（0195）の「渡した時の額」
 *   ・期日内の入金: 予定日があり、予定日を過ぎたか全額の入金を確かめた請求書を数え（予定日なし・まだ予定日の来ていない未入金と一部の入金は数えない）、
 *     そのうち予定日までに全額の入金を確かめた通数。予定日を過ぎた額の足りない入金は数えるが入金には入れない
 *   ・連絡の後の入金: 取り消されていない使った日の記録が1つでもある請求書を数え、そのうち最初に使った日以後に全額の入金を確かめた通数
 *   ・下書きの文・氏名・金額は画面の中だけ。この部品は保存も送信もしない（DB に残すのは番号・何回目・使った日だけ）
 *   ・催促でも期限は切らない（ご都合の良い際に）。行き違いの一文を必ず入れる（文は仮置き）
 */
(function (root) {
  'use strict';

  var YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var RID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

  function str(v) { return (v === null || v === undefined) ? '' : String(v); }
  function dayNum(s) {
    var m = DATE_RE.exec(str(s));
    if (!m) return null;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    var d = new Date(t);
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
    return Math.round(t / 86400000);
  }
  function isDate(s) { return dayNum(s) !== null; }
  function ymNum(ym) { var m = YM_RE.exec(str(ym)); return m ? (+m[1]) * 12 + (+m[2] - 1) : null; }
  function ymOf(n) { var y = Math.floor(n / 12), m = n % 12 + 1; return y + '-' + (m < 10 ? '0' : '') + m; }
  function fmtInt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* ── DB の答えを揃える ── */
  function normList(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || !Array.isArray(d.rows)) return null;
    var out = [];
    d.rows.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var id = r.id;
      if (typeof id !== 'number' || !isFinite(id) || Math.floor(id) !== id || id <= 0) return;
      if (!YM_RE.test(str(r.ym)) || !RID_RE.test(str(r.resident)) || (r.kind !== 1 && r.kind !== 2) || !isDate(r.on)) return;
      out.push({ id: id, ym: str(r.ym), rid: str(r.resident), kind: r.kind, on: str(r.on), by: str(r.by).slice(0, 60) });
    });
    return out;
  }
  function byInvoice(rows) {
    var m = Object.create(null);
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      var k = r.ym + '|' + r.rid;
      (m[k] = m[k] || { list: [], first: '' }).list.push(r);
    });
    Object.keys(m).forEach(function (k) {
      var g = m[k];
      g.list.sort(function (a, b) { return a.on < b.on ? -1 : a.on > b.on ? 1 : (a.kind - b.kind || a.id - b.id); });
      g.first = g.list[0].on;
    });
    return m;
  }

  /* ── 割合 ── */
  function fullPaid(inv) { var p = inv && inv.pay; return !!(p && p.paid && p.amount !== null && p.amount !== undefined && p.amount >= inv.billed); }
  function rates(payL, dunRows, from, to, today) {
    var a = ymNum(from), b = ymNum(to), td = dayNum(today);
    if (a === null || b === null || b < a || td === null) return null;
    var rows = [], idx = Object.create(null), hasDun = Array.isArray(dunRows);
    for (var n = a; n <= b; n++) { idx[ymOf(n)] = rows.length; rows.push({ ym: ymOf(n), ontime: { n: 0, d: 0 }, after: hasDun ? { n: 0, d: 0 } : null }); }
    var D = hasDun ? byInvoice(dunRows) : null;
    ((payL && payL.invoices) || []).forEach(function (inv) {
      var i = idx[inv.ym];
      if (i === undefined) return;
      var r = rows[i], p = inv.pay || {}, dd = dayNum(p.due), pd = dayNum(p.paid);
      if (dd !== null && (dd < td || fullPaid(inv))) {     /* 一部の入金だけで予定日がまだ先の請求書は、予定日を過ぎるまで数えない（反証レビュー指摘4） */
        r.ontime.d += 1;
        if (fullPaid(inv) && pd !== null && pd <= dd) r.ontime.n += 1;
      }
      if (D) {
        var g = D[inv.ym + '|' + inv.rid];
        if (g) {
          r.after.d += 1;
          if (fullPaid(inv) && pd !== null && pd >= dayNum(g.first)) r.after.n += 1;
        }
      }
    });
    var total = { ym: '', ontime: { n: 0, d: 0 }, after: hasDun ? { n: 0, d: 0 } : null };
    rows.forEach(function (r) {
      total.ontime.n += r.ontime.n; total.ontime.d += r.ontime.d;
      if (hasDun) { total.after.n += r.after.n; total.after.d += r.after.d; }
    });
    return { rows: rows.reverse(), total: total };       /* 新しい月を上に（sup-pay-calc.js の months と同じ並び） */
  }
  function rateText(x) {
    if (!x || !x.d) return '—';
    return x.n + '/' + x.d + '（' + Math.round(x.n * 100 / x.d) + '%）';
  }

  /* ── 下書きの文（文は仮置き・2026-12-15）── */
  function ymText(ym) { var m = YM_RE.exec(str(ym)); return m ? m[1] + '年' + (+m[2]) + '月' : ''; }
  function mdText(d) { var m = DATE_RE.exec(str(d)); return m ? (+m[2]) + '月' + (+m[3]) + '日' : ''; }
  function draft(kind, o) {
    o = o || {};
    var fac = str(o.facility).trim(), name = str(o.name).trim();
    var who = name ? name + '様' : 'ご入居者様';
    var amt = (typeof o.amount === 'number' && isFinite(o.amount)) ? fmtInt(o.amount) + '円' : '';
    var bill = who + 'の' + ymText(o.ym) + '分の消耗品のご請求' + (amt ? '（' + amt + '）' : '');
    var L = ['いつもお世話になっております。' + (fac ? fac + 'です。' : '')];
    if (kind === 1) {
      L.push(bill + 'につきまして、お支払いのご予定日' + (o.due ? '（' + mdText(o.due) + '）' : '') + 'を過ぎておりますが、本日時点で当方にてご入金を確認できておりません。');
      L.push('行き違いでお手続きいただいておりましたら、申し訳ございません。');
      L.push('お手数をおかけしますが、ご都合の良い際にご確認いただけますと幸いです。');
    } else if (kind === 2) {
      L.push((o.firstOn && isDate(o.firstOn) ? mdText(o.firstOn) + 'にも' : '前回も') + 'ご連絡さしあげました、' + bill + 'につきまして、本日時点でまだご入金を確認できておりません。');
      L.push('行き違いでお手続きいただいておりましたら、申し訳ございません。');
      L.push('お支払いの時期や方法についてご事情がおありの場合は、ご相談させていただきますので、ご都合の良い際に事業所へお電話いただけますと幸いです。');
    } else return '';
    if (str(o.bank).trim()) L.push(str(o.bank).trim());
    var tel = str(o.tel).trim(), staff = str(o.staff).trim();
    if (fac || tel) L.push('ご不明な点がございましたら、' + (fac || '当事業所') + (tel ? '（TEL ' + tel + (staff ? '・担当：' + staff : '') + '）' : '') + 'までご連絡ください。');
    L.push('どうぞ宜しくお願いいたします。');
    return L.join('\n');
  }

  /* ── 記録の前の確かめ（0223 の sup_dun_put と同じ規則）── */
  function checkUse(o, today) {
    if (!o || typeof o !== 'object') return 'bad';
    if (!YM_RE.test(str(o.ym))) return 'badym';
    if (!RID_RE.test(str(o.rid))) return 'badresident';
    if (o.kind !== 1 && o.kind !== 2) return 'badkind';
    var td = dayNum(today), od = dayNum(o.on);
    if (td === null || od === null || od < dayNum('2020-01-01') || od > td + 1) return 'badon';
    return '';
  }

  var api = { VERSION: '2026-12-15', normList: normList, byInvoice: byInvoice, rates: rates, rateText: rateText,
    draft: draft, checkUse: checkUse, ymText: ymText, mdText: mdText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SupDunCalc = api;
})(typeof window !== 'undefined' ? window : this);
