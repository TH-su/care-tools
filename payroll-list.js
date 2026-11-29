/* payroll-list.js — 給与の「今月の給与」の一覧を、人事労務ソフトの「給与明細一覧」の並びにそろえる部品（2026-11-28 本人指示）
 *
 * ・見せ方だけを受け持つ。計算・保存・確定・書き出しの動きは payroll.js のまま（ここのボタンは payroll.js の今ある操作（data-act・data-tab）を押すだけ）。
 * ・この部品が読み込めない時は、payroll.js は今の一覧のまま描く（window.PayrollList が無ければ何もしない）。
 * ・絞り込み・探す文字・件数・ページ・合計金額の開け閉めは、この画面のメモリだけに持つ（端末に残さない・月分を変えたら戻す）。
 * ・金額・氏名は描くだけで、端末に残さない・console に出さない。10分で金額を捨てるのは payroll.js の覆い（masked）がこの一覧ごと隠す。
 * ★純関数（filterRows・pageOf・dueDate・diffText・taxSums・lineDiffs・ytdDiffs・pickPrevYtd）は check/unit/office_list_test.js で確かめる。
 * ・前月比更新レポートの項目ごとの差（2026-11-29）: 前月の確定した明細の行は payroll.js がレポートを開いた時に1回だけ読み、メモリだけに持つ（c.prevLines）。
 *   前月の確定した回が無い時は、年の累計（freee から取り込んだ行）の前月の支給日の行と、累計の粒（総支給・非課税・課税・社保の5つとその他・源泉所得税・住民税）で比べる。
 *   ここは比べて描くだけ（読みに行かない・端末に残さない）。人の行の開け閉めは st.open（メモリだけ・月分を変えたら戻す）。
 */
(function () {
  'use strict';
  var PAY_TYPE = { monthly: '月給', hourly: '時給', daily: '日給', board: '役員報酬' };
  var SIZES = [50, 100, 0];   /* 0 = 全件 */
  var st = { q: '', f: false, pt: '', of: '', size: 50, page: 0, sum: false, rep: false, repN: 0, ym: null, open: {} }, bq = '', bqKey = null;
  /* 899px 以下（iPhone・iPad 縦）は今の並び: ページ送りをしない（全件） */
  function narrow() { try { return !!(window.matchMedia && window.matchMedia('(max-width:899px)').matches); } catch (_) { return false; } }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function yen(v) { return Math.round(num(v)).toLocaleString('ja-JP'); }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function isDate(d) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d); }
  function jd(d) { return isDate(d) ? d.slice(0, 4) + '年' + (+d.slice(5, 7)) + '月' + (+d.slice(8)) + '日' : ''; }

  /* 前月比の文字: 0 は「±0」、増えた時は「+」、前月が無い時は空 */
  function diffText(d) { if (d == null || !isFinite(d)) return ''; d = Math.round(d); return d === 0 ? '±0' : (d > 0 ? '+' : '-') + Math.abs(d).toLocaleString('ja-JP'); }
  /* 明細の行の項目ごとの差（前月比更新レポート・2026-11-29）: 同じ区分（sec）・同じ code の行どうしで比べ、片方にしか無い行は 0 と比べる。
     支給・控除は金額（amount）、勤怠は数量（qty）。同じ code の行が2つ以上ある時は足してから比べる。名前は今月の行、無ければ前月の行。
     調整の行（code が adj: か adj_nontax: と並びの番号）は月ごとに番号が振り直されるので、調整の種類（adj・adj_nontax）と名前で組む（違う調整どうしを1行で比べない）。
     返すのは変わった行だけ: { secs: [{ sec, label, rows: [{ sec, code, name, prev, cur, d }] }], n: 変わった行の数 } */
  var DIFF_SECS = [['pay', '支給'], ['deduct', '控除'], ['att', '勤怠']];
  function lineDiffs(prevLines, curLines) {
    var out = { secs: [], n: 0 };
    DIFF_SECS.forEach(function (s) {
      var m = {}, ord = [];
      function add(l, side) {
        if (!l || typeof l !== 'object' || l.sec !== s[0]) return;
        var nm = String(l.name == null ? '' : l.name), cd = l.code == null ? '' : String(l.code), am = /^(adj(?:_nontax)?):/.exec(cd), key = cd !== '' && !am ? 'c:' + cd : 'n:' + (am ? am[1] + ':' : '') + nm;
        var o = m[key];
        if (!o) { o = m[key] = { sec: s[0], code: String(l.code == null ? '' : l.code), name: '', pname: '', prev: 0, cur: 0 }; ord.push(key); }
        var v = num(s[0] === 'att' ? l.qty : l.amount);
        if (side === 'cur') { o.cur += v; if (!o.name && nm) o.name = nm; } else { o.prev += v; if (!o.pname && nm) o.pname = nm; }
      }
      arr(curLines).forEach(function (l) { add(l, 'cur'); });
      arr(prevLines).forEach(function (l) { add(l, 'prev'); });
      var rows = [];
      ord.forEach(function (k) {
        var o = m[k], d = o.cur - o.prev;
        if (Math.abs(d) < 1e-9) return;
        rows.push({ sec: o.sec, code: o.code, name: o.name || o.pname, prev: o.prev, cur: o.cur, d: d });
      });
      if (rows.length) { out.secs.push({ sec: s[0], label: s[1], rows: rows }); out.n += rows.length; }
    });
    return out;
  }
  /* 前月の確定した回が無い時の相手（2026-11-29 追加）: 年の累計（payroll_ytd_get の rows）の kind 'salary'・source 'freee' の行のうち、前月（py）の支給日の行。
     支給日は pd（前月の回の支給日）。分からない時と、その日の行が1行も無い時は、前月の中で最も新しい支給日。
     source が freee でない行（年末調整の画面で手で足した manual・自社の app）は拾わない（見出しが「freee の前月の明細」のため・仮置き）。
     返すのは { date, by: { staff_id: data } }（data は累計の鍵の数だけ・無い鍵は 0） */
  var YTD_ITEMS = [['pay', '支給', [['gross', '総支給'], ['nontax', '非課税'], ['taxable', '課税']]],
    ['deduct', '控除', [['si_health', '健康保険'], ['si_care', '介護保険'], ['si_pension', '厚生年金'], ['si_support', '子育て支援金'], ['si_emp', '雇用保険'], ['si_other', 'その他の社保'], ['income_tax', '源泉所得税'], ['resident_tax', '住民税']]]];
  function pickPrevYtd(rows, py, pd) {
    var out = { date: null, by: {} };
    var ok = arr(rows).filter(function (r) { return r && typeof r === 'object' && r.kind === 'salary' && r.source === 'freee' && typeof r.staff_id === 'string' && isDate(r.pay_date) && r.pay_date.slice(0, 7) === py && r.data && typeof r.data === 'object' && !Array.isArray(r.data); });
    var date = isDate(pd) && pd.slice(0, 7) === py && ok.some(function (r) { return r.pay_date === pd; }) ? pd : ok.reduce(function (m, r) { return !m || r.pay_date > m ? r.pay_date : m; }, null);
    if (!date) return out;
    out.date = date;
    ok.forEach(function (r) {
      if (r.pay_date !== date) return;
      var d = {};
      YTD_ITEMS.forEach(function (g) { g[2].forEach(function (k) { d[k[0]] = num(r.data[k[0]]); }); });
      out.by[r.staff_id] = d;
    });
    return out;
  }
  /* 累計の粒で比べる: prev は累計の data、cur は今月の明細を同じ粒に寄せた物（payroll-freee-slips.js の itemToYtd）。返す形は lineDiffs と同じ */
  function ytdDiffs(prev, cur) {
    var out = { secs: [], n: 0 };
    prev = prev && typeof prev === 'object' ? prev : {}; cur = cur && typeof cur === 'object' ? cur : {};
    YTD_ITEMS.forEach(function (g) {
      var rows = [];
      g[2].forEach(function (k) {
        var a = num(prev[k[0]]), b = num(cur[k[0]]), d = b - a;
        if (Math.abs(d) >= 1e-9) rows.push({ sec: g[0], code: k[0], name: k[1], prev: a, cur: b, d: d });
      });
      if (rows.length) { out.secs.push({ sec: g[0], label: g[1], rows: rows }); out.n += rows.length; }
    });
    return out;
  }
  /* 納める期限: 支給日の翌月10日（納期の特例は見ない・仮置き） */
  function dueDate(pay) {
    if (!isDate(pay)) return null;
    var y = +pay.slice(0, 4), m = +pay.slice(5, 7) + 1; if (m > 12) { m = 1; y++; }
    return y + '-' + (m < 10 ? '0' : '') + m + '-10';
  }
  /* 住民税・所得税の合計（控除の行の code で数える）。所得税は精算の行も足す */
  /* cityOf(staff_id) → {name, code} か null（給与の設定の住民税の納め先・統合 0143）。byCity は納め先ごとの人数と税額（未設定は鍵 ''） */
  function taxSums(list, cityOf) {
    var o = { resident: 0, residentN: 0, income: 0, incomeN: 0, gross: 0, n: 0, byCity: {} };
    arr(list).forEach(function (it) {
      var r = 0, t = 0;
      arr(it && it.lines).forEach(function (l) {
        if (!l || l.sec !== 'deduct') return;
        if (l.code === 'resident_tax') r += num(l.amount);
        else if (l.code === 'income_tax' || l.code === 'tax_adjust') t += num(l.amount);
      });
      o.resident += r; if (r) o.residentN++;
      if (r) {
        var cy = typeof cityOf === 'function' ? cityOf(it.staff_id) : null, key = cy && cy.name ? String(cy.name) + '\u0000' + String(cy.code || '') : '';
        var b = o.byCity[key] || (o.byCity[key] = { name: cy && cy.name ? String(cy.name) : '', code: cy && cy.code ? String(cy.code) : '', n: 0, amount: 0 });
        b.n++; b.amount += r;
      }
      o.income += t; if (t) o.incomeN++;
      o.gross += num(it && it.gross); o.n++;
    });
    return o;
  }
  /* 絞り込み: 探す文字は氏名・従業員番号の一部（空白は無視）、給与形態・事業所・警告だけ */
  function filterRows(rows, f) {
    f = f || {};
    var q = String(f.q || '').replace(/[\s　]+/g, '').toLowerCase();
    return arr(rows).filter(function (r) {
      if (f.warnOnly && !r.warn) return false;
      if (f.pt && r.pt !== f.pt) return false;
      if (f.of && r.of !== f.of) return false;
      if (q) { var s = (String(r.name || '') + String(r.code || '')).replace(/[\s　]+/g, '').toLowerCase(); if (s.indexOf(q) < 0) return false; }
      return true;
    });
  }
  /* ページ: size 0 は全件。page は範囲に収める。from・to は 1 から数えた番号（件数0なら 0） */
  function pageOf(n, size, page) {
    n = Math.max(0, n | 0);
    var pages = size > 0 ? Math.max(1, Math.ceil(n / size)) : 1;
    var p = Math.min(Math.max(0, page | 0), pages - 1);
    var from = n ? (size > 0 ? p * size : 0) : 0, to = size > 0 ? Math.min(n, from + size) : n;
    return { page: p, pages: pages, start: from, end: to, label: (n ? from + 1 : 0) + ' - ' + to + ' / ' + n };
  }

  /* ── 描く ── */
  function rowsOf(c) {
    return arr(c.list).map(function (it) {
      var s = c.staffOf(it.staff_id) || {}, p = c.profOf(it.staff_id), pv = c.prevOf(it.staff_id);
      var pt = p && p.data ? String(p.data.pay_type || '') : '';
      return { it: it, sid: it.staff_id, name: it.name, code: s.emp_code || '', of: s.office || '', ofName: s.office ? (c.officeName(s.office) || s.office) : '',
        pt: PAY_TYPE[pt] ? pt : '', ptName: PAY_TYPE[pt] || '', warn: arr(it.warnings).length,
        dNet: pv ? num(it.net) - pv.net : null, dGross: pv ? num(it.gross) - pv.gross : null, dDed: pv ? num(it.deduct) - (pv.gross - pv.net) : null,
        adj: arr(it.adjustments).length };
    });
  }
  function dspan(d) {
    var t = diffText(d);
    return t ? ' <span class="pl-d' + (d < 0 ? ' neg' : '') + '">(' + esc(t) + ')</span>' : '';
  }
  function headHtml(c) {
    var pay = c.payDate(), per = c.period(), h = '<h2 class="pl-ph-only">' + esc(c.periodText()) + '</h2><div class="pl-ttl pl-hd pl-pc"><h2>' + esc(isDate(pay) ? (+pay.slice(5, 7)) + '月' + (+pay.slice(8)) + '日支払い分の給与明細' : c.periodText()) + '</h2>';
    h += '<p class="pl-meta"><span>' + esc(c.periodText()) + '</span>' + (per ? '<span><small>賃金計算期間</small> ' + esc(jd(per.from) + '〜' + jd(per.to)) + '</span>' : '') + '<span><small>計算開始</small> 手動</span></p></div>';
    return h;
  }
  /* 確定の後だけ: 書き出しの案内と「確定後の手続き」 */
  function afterHtml(c) {
    if (!c.frozen) return '';
    var x = c.canExport, ts = taxSums(c.list, function (sid) { var p = c.profOf(sid); return p && p.data && p.data.resident_city && typeof p.data.resident_city === 'object' ? p.data.resident_city : null; }), due = dueDate(c.payDate());
    var cities = Object.keys(ts.byCity).sort(function (a, b) { return a === '' ? 1 : b === '' ? -1 : a < b ? -1 : 1; }).map(function (k) { return ts.byCity[k]; });
    var h = '<div class="pl-pc"><div class="pl-info" role="note"><span class="pl-i" aria-hidden="true">i</span><span>賃金台帳（<button type="button" class="pl-lk" data-act="exp" data-k="ledger"' + (x ? '' : ' disabled') + '>CSV</button>）と給与明細一覧表（<button type="button" class="pl-lk" data-act="exp" data-k="list"' + (x ? '' : ' disabled') + '>CSV</button>）がダウンロードできます。全員分の明細の印刷は「<button type="button" class="pl-lk" data-tab="slip">給与明細</button>」からできます。</span></div>';
    h += '<h3 class="pl-sub">確定後の手続き</h3><div class="pl-proc">';
    h += '<button type="button" class="pl-card" data-tab="export"><span class="pl-ci" aria-hidden="true">🏛</span><b>給与の振込</b><span class="pl-cd">振込データ・総額の照合・仕訳の CSV を書き出します。</span><span class="pl-go" aria-hidden="true">›</span></button>';
    h += '<details class="pl-card" data-plo="res"' + (st.open.res ? ' open' : '') + '><summary><span class="pl-ci" aria-hidden="true">▣</span><b>住民税の振込</b><span class="pl-cd">従業員から徴収した住民税額を確かめます。</span>' + (due ? '<span class="pl-due">' + esc((+due.slice(5, 7)) + '月' + (+due.slice(8)) + '日まで') + '</span>' : '') + '<span class="pl-go" aria-hidden="true">›</span></summary>' +
      '<div class="pl-cb"><table><thead><tr><th>納め先の市町村</th><th>団体コード</th><th class="num">人数</th><th class="num">税額</th></tr></thead><tbody>' +
      cities.map(function (b) { return '<tr><td>' + (b.name ? esc(b.name) : '<span class="tag warn">納め先が未設定</span>') + '</td><td>' + esc(b.code || '—') + '</td><td class="num">' + esc(b.n) + ' 人</td><td class="num">' + esc(yen(b.amount)) + ' 円</td></tr>'; }).join('') +
      '<tr><th>合計</th><td></td><td class="num">' + esc(ts.residentN) + ' 人</td><td class="num"><b>' + esc(yen(ts.resident)) + ' 円</b></td></tr></tbody></table>' +
      (ts.byCity[''] ? '<p class="help">納め先が未設定の人は、「職員の給与設定」の「税」の欄で住民税の納め先（市町村の名前）を入れてください。</p>' : '') +
      '<p class="help">市町村へ納める時の振込の依頼のファイル（地方税の共通納税）は、この画面にはまだありません。</p></div></details>';
    h += '<details class="pl-card" data-plo="tax"' + (st.open.tax ? ' open' : '') + '><summary><span class="pl-ci" aria-hidden="true">▤</span><b>所得税徴収高計算書</b><span class="pl-cd">従業員から徴収した所得税額を確かめて納付します。</span>' + (due ? '<span class="pl-due">' + esc((+due.slice(5, 7)) + '月' + (+due.slice(8)) + '日まで') + '</span>' : '') + '<span class="pl-go" aria-hidden="true">›</span></summary>' +
      '<div class="pl-cb"><table><tbody><tr><th>支給年月日</th><td>' + esc(jd(c.payDate())) + '</td></tr><tr><th>人員</th><td class="num">' + esc(ts.n) + ' 人</td></tr><tr><th>支給額（総支給の合計）</th><td class="num">' + esc(yen(ts.gross)) + ' 円</td></tr><tr><th>税額（所得税と精算）</th><td class="num">' + esc(yen(ts.income)) + ' 円</td></tr></tbody></table>' +
      '<p class="help">納付の期限は支給日の翌月10日で見ています（納期の特例の時は違います）。</p></div></details>';
    return h + '</div></div>';
  }
  function toolHtml(c, rows, pg) {
    var ofs = {}, pts = {};
    rows.forEach(function (r) { if (r.of) ofs[r.of] = r.ofName; if (r.pt) pts[r.pt] = r.ptName; });
    var opt = function (o, cur, all) { return '<option value="">' + all + '</option>' + Object.keys(o).sort().map(function (k) { return '<option value="' + esc(k) + '"' + (k === cur ? ' selected' : '') + '>' + esc(o[k]) + '</option>'; }).join(''); };
    var nf = (st.pt ? 1 : 0) + (st.of ? 1 : 0);
    var h = '<div class="pl-tool"><button type="button" class="btn pl-pc" data-act="pl-f" aria-expanded="' + (st.f ? 'true' : 'false') + '"><span aria-hidden="true">☰</span> フィルタ' + (nf ? '（' + nf + '）' : '') + '</button>' +
      '<input type="search" id="pl-q" class="pl-q pl-pc" placeholder="氏名など" aria-label="氏名・従業員番号で探す" value="' + esc(st.q) + '" autocomplete="off">' +
      '<label class="pl-sz pl-pc"><span class="sr-only">表示する件数</span><select id="pl-size">' + SIZES.map(function (s) { return '<option value="' + s + '"' + (s === st.size ? ' selected' : '') + '>' + (s ? s + '件' : '全件') + '</option>'; }).join('') + '</select></label>' +
      '<span class="pl-cnt pl-pc">' + esc(pg.label) + '</span>' + (pg.pages > 1 ? '<button type="button" class="btn sm pl-pc" data-act="pl-pv"' + (pg.page ? '' : ' disabled') + ' aria-label="前のページ">‹</button><button type="button" class="btn sm pl-pc" data-act="pl-nx"' + (pg.page < pg.pages - 1 ? '' : ' disabled') + ' aria-label="次のページ">›</button>' : '') +
      c.warnFilterHtml +
      '<span class="pl-sp pl-pc"></span>' +
      '<button type="button" class="btn pl-tx pl-pc" data-act="pl-rep" aria-expanded="' + (st.rep ? 'true' : 'false') + '">前月比更新レポート ›</button>' +
      '<button type="button" class="btn pl-pc" data-act="exp" data-k="list"' + (c.frozen && c.canExport ? '' : ' disabled title="確定した月だけ書き出せます"') + '>給与明細一覧表の出力</button>' +
      '<button type="button" class="btn pl-pc" data-tab="slip"><span aria-hidden="true">🖨</span> 印刷用ダウンロード</button></div>';
    if (st.f) h += '<div class="pl-fp pl-pc"><label>給与形態 <select id="pl-pt">' + opt(pts, st.pt, 'すべて') + '</select></label><label>事業所 <select id="pl-of">' + opt(ofs, st.of, 'すべて') + '</select></label>' + (nf ? '<button type="button" class="btn sm" data-act="pl-fx">絞り込みを外す</button>' : '') + '</div>';
    return h;
  }
  /* 前月比更新レポート。項目ごとの差は前月の回が確定（確定・書き出し済み）している時だけ（c.prevLines の state が 'ok'）。
     それ以外（読んでいる・未確定・前月の回が無い・読めない）は、今の3項目の差の表に一言を添える（文は仮置き 2026-11-29） */
  var PREV_NOTE = {
    loading: '前月の明細を読んでいます…',
    unconfirmed: '前月の給与がまだ確定していないので、項目ごとの差は出せません。',
    none: '前月の給与の記録が無いので、項目ごとの差は出せません。',
    err: '前月の明細を読めなかったので、項目ごとの差は出せません。前月比更新レポートを閉じて開き直すと、もう一度読みます。'
  };
  function signed(d, fmt) { if (d == null || !isFinite(d)) return ''; return Math.abs(d) < 1e-9 ? '±0' : (d > 0 ? '+' : '-') + fmt(Math.abs(d)); }
  function repHtml(c, rows) {
    var pl = c.prevLines ? c.prevLines() : null, ps = pl ? pl.state : '';
    var h = '<div class="pl-rep" role="region" aria-label="前月比更新レポート"><h3 class="pl-sub">前月比更新レポート（前月' + (ps === 'ok' ? '' : 'の確定した明細') + 'と比べて変わった人）</h3>';
    if (ps === 'ok') return h + '<p class="pl-rpw">比べる相手: ' + (pl.mode === 'ytd' ? 'freee の前月の明細（取り込んだ累計）' + (isDate(pl.date) ? '<span class="pl-rpdt">' + esc(jd(pl.date)) + '支給の分</span>' : '') : '前月の確定した給与') + '</p>' + repItemsHtml(c, rows, pl) + '</div>';
    if (PREV_NOTE[ps]) h += '<p class="help pl-rpn"' + (ps === 'loading' ? ' role="status"' : '') + '>' + esc(PREV_NOTE[ps]) + '</p>';
    var ch = rows.filter(function (r) { return r.dNet != null && (r.dNet || r.dGross || r.dDed); });
    var nw = rows.filter(function (r) { return r.dNet == null; });
    if (!ch.length && !nw.length) return h + '<p class="help">前月と同じ金額です。</p></div>';
    if (ch.length) h += '<div class="tw"><table><thead><tr><th>氏名</th><th class="num">差引支給額</th><th class="num">総支給額</th><th class="num">総控除額</th></tr></thead><tbody>' +
      ch.map(function (r) { return '<tr><td>' + esc(r.name) + '</td><td class="num">' + esc(diffText(r.dNet)) + '</td><td class="num">' + esc(diffText(r.dGross)) + '</td><td class="num">' + esc(diffText(r.dDed)) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    if (nw.length) h += '<p class="help">前月の確定した明細が無い人: ' + esc(nw.map(function (r) { return r.name; }).join('、')) + '</p>';
    return h + '</div>';
  }
  /* 項目ごとの差: 変わった人ごとに閉じた行（押すと開く）。開くと変わった項目だけを「項目／前月／今月／差」で区分ごとに出す */
  function repItemsHtml(c, rows, pl) {
    var qty = typeof c.qtyText === 'function' ? c.qtyText : function (l) { return String(num(l.qty)); };
    var lname = typeof c.lineName === 'function' ? c.lineName : function (l) { return String(l.name || ''); };
    var ch = [], nw = [], ytd = pl.mode === 'ytd';
    rows.forEach(function (r) {
      var pv = pl.of(r.sid);
      if (!pv) { nw.push(r); return; }
      var sl = ytd && typeof c.slipOf === 'function' ? c.slipOf(r.it) : null;
      if (ytd && !sl) { nw.push(r); return; }
      var df = ytd ? ytdDiffs(pv, sl.data) : lineDiffs(pv, r.it && r.it.lines);
      df.settle = ytd ? num(sl.settle) : 0;
      if (df.n || df.settle || (!ytd && r.dNet != null && (r.dNet || r.dGross || r.dDed))) ch.push({ r: r, df: df });
    });
    var h = '';
    if (!ch.length && !nw.length) h += '<p class="help">前月と同じ金額です。</p>';
    else if (ch.length) {
      h += '<p class="help">変わった人 ' + esc(ch.length) + ' 人。名前を押すと、変わった項目の前月・今月・差が開きます。</p><div class="pl-rpl">';
      ch.forEach(function (x) {
        var r = x.r, k = 'rp:' + r.sid, df = x.df;
        var tot = !ytd && r.dNet != null ? '<span class="pl-rpt">差引 ' + esc(diffText(r.dNet)) + '・総支給 ' + esc(diffText(r.dGross)) + '・総控除 ' + esc(diffText(r.dDed)) + '</span>' : '';
        h += '<details class="pl-rp" data-plo="' + esc(k) + '"' + (st.open[k] ? ' open' : '') + '><summary><span class="pl-rpm">' + esc(r.name) + '</span><span class="pl-rpc">変わった項目 ' + esc(df.n) + '</span>' + tot + '</summary><div class="pl-rpb">';
        if (!df.n) h += '<p class="help">項目ごとの差はありません。</p>';
        else {
          h += '<div class="tw"><table class="pl-rpd"><thead><tr><th>項目</th><th class="num">前月</th><th class="num">今月</th><th class="num">差</th></tr></thead><tbody>';
          df.secs.forEach(function (s) {
            h += '<tr class="pl-rps"><th colspan="4" scope="colgroup">' + esc(s.label) + '</th></tr>';
            s.rows.forEach(function (l) {
              var att = l.sec === 'att', f = att ? function (v) { return qty({ sec: 'att', code: l.code, qty: v }); } : yen;
              var nm = att ? lname({ sec: 'att', code: l.code, name: l.name }) : l.name;
              h += '<tr><td>' + esc(nm || l.code) + '</td><td class="num">' + esc(f(l.prev)) + '</td><td class="num">' + esc(f(l.cur)) + '</td><td class="num' + (l.d < 0 ? ' neg' : '') + '">' + esc(att ? signed(l.d, f) : diffText(l.d)) + '</td></tr>';
            });
          });
          h += '</tbody></table></div>';
        }
        if (df.settle) h += '<p class="help">このほかに、今月は所得税の精算（年末調整） ' + esc(diffText(df.settle)) + ' 円があります（前月とは比べていません）。</p>';
        h += '</div></details>';
      });
      h += '</div>';
    }
    if (nw.length) h += '<p class="help">' + (ytd ? '前月の明細がありません: ' : '前月の確定した明細が無い人: ') + esc(nw.map(function (r) { return r.name; }).join('、')) + '</p>';
    return h;
  }
  function stTag(c, r) {
    var t = c.frozen ? '<span class="tag pl-st ok">確定済み</span>' : c.status === 'draft' && !c.dirty ? '<span class="tag pl-st">保存済み</span>' : '<span class="tag pl-st">計算完了</span>';
    if (r.adj) t += '<span class="tag pl-st warn">調整あり</span>';
    return t;
  }
  /* 一覧: payroll.js の details.it の形（開くと内訳と調整）を保ち、列を足す。足した列は PC だけ（899px 以下は今の並び） */
  function listHtml(c) {
    if (st.ym !== c.ym) { st = { q: '', f: false, pt: '', of: '', size: 50, page: 0, sum: false, rep: false, repN: st.repN, ym: c.ym, open: {} }; }
    var all = rowsOf(c);
    if (st.rep && typeof c.wantPrev === 'function') c.wantPrev(st.repN);   /* 前月の確定した明細の行を読む（読んだ月分は読み直さない・読めなかった時は開き直した時だけ読み直す・payroll.js） */
    var ph = narrow(), rows = filterRows(all, ph ? { warnOnly: c.warnOnly } : { q: st.q, pt: st.pt, of: st.of, warnOnly: c.warnOnly });
    var pg = pageOf(rows.length, ph ? 0 : st.size, st.page); st.page = pg.page;
    var calcAt = c.frozen ? c.at(c.run && c.run.confirmed_at) : (c.status === 'draft' && !c.dirty ? c.at(c.run && c.run.saved_at) : '');
    var h = '<details class="pl-sum pl-pc"' + (st.sum ? ' open' : '') + '><summary>合計金額</summary>' + c.sumHtml + '</details>';
    h += '<div class="cd pl-list"><div class="pl-ph-only">' + c.sumHtml + '</div>' + toolHtml(c, all, pg) + (st.rep ? repHtml(c, all) : '');
    h += '<div class="ihd pl-g" aria-hidden="true"><span>氏名</span><span class="pl-pc">従業員番号</span><span class="pl-pc">事業所</span><span class="pl-pc">給与形態</span><span><span class="pl-pc">総支給額（前月比）</span><span class="pl-ph-only">総支給</span></span><span><span class="pl-pc">総控除額（前月比）</span><span class="pl-ph-only">控除</span></span><span><span class="pl-pc">差引支給額（前月比）</span><span class="pl-ph-only">差引</span></span><span>前月差</span><span class="pl-pc">最終計算日時</span><span><span class="pl-pc">ステータス</span><span class="pl-ph-only">警告</span></span></div>';
    if (!rows.length) h += '<p class="empty">該当する職員はいません。</p>';
    rows.slice(pg.start, pg.end).forEach(function (r) {
      var it = r.it, w = r.warn;
      h += '<details class="it pl-g" data-sid="' + esc(r.sid) + '"' + (c.openSid === r.sid ? ' open' : '') + '><summary><span class="nm">' + esc(it.name) + '</span>' +
        '<span class="pl-pc pl-code">' + esc(r.code || '—') + '</span><span class="pl-pc pl-of">' + esc(r.ofName || '—') + '</span><span class="pl-pc pl-pt">' + esc(r.ptName || '—') + '</span>' +
        '<span class="num" aria-label="総支給" data-l="総支給">' + esc(yen(it.gross)) + '<span class="pl-pc">' + dspan(r.dGross) + '</span></span>' +
        '<span class="num" aria-label="控除" data-l="控除">' + esc(yen(it.deduct)) + '<span class="pl-pc">' + dspan(r.dDed) + '</span></span>' +
        '<span class="num" aria-label="差引" data-l="差引"><b>' + esc(yen(it.net)) + '</b><span class="pl-pc">' + dspan(r.dNet) + '</span></span>' +
        '<span class="num pl-ph" aria-label="前月差" data-l="前月差">' + esc(r.dNet == null ? '—' : (r.dNet > 0 ? '+' : '') + yen(r.dNet)) + '</span>' +
        '<span class="pl-pc pl-at">' + esc(calcAt || '未保存') + '</span>' +
        (w ? '<span class="tag warn">⚠ 警告 ' + esc(w) + '</span>' : '<span class="tag ok">✓</span>') + '<span class="pl-pc pl-stw">' + stTag(c, r) + '</span></summary>';
      if (c.openSid === r.sid) h += c.itemBody(it);
      h += '</details>';
    });
    return h + '</div>';
  }

  /* 操作の受け口（1回だけ付ける）。repaint は payroll.js の paint（今月の給与のタブの時だけ描き直す） */
  var bound = false;
  function bind(repaint) {
    if (bound || typeof repaint !== 'function') return;
    bound = true;
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-act^="pl-"]') : null;
      if (!b || b.disabled) return;
      var a = b.getAttribute('data-act');
      if (a === 'pl-f') st.f = !st.f;
      else if (a === 'pl-fx') { st.pt = ''; st.of = ''; st.page = 0; }
      else if (a === 'pl-rep') { st.rep = !st.rep; if (st.rep) st.repN++; }
      else if (a === 'pl-pv') st.page--;
      else if (a === 'pl-nx') st.page++;
      else return;
      repaint();
      var nb = document.querySelector('button[data-act="' + a + '"]:not([disabled])') || document.querySelector('button[data-act="pl-pv"],button[data-act="pl-nx"]');
      if (nb) nb.focus();
    });
    document.addEventListener('toggle', function (e) { var d = e.target; if (d && d.classList && d.classList.contains('pl-sum')) st.sum = !!d.open; }, true);
    /* 探す欄: かな漢字の変換の間は描き直さない・打つたびでなく少し待ってから描き直す・描き直した後もカーソルの位置を戻す（反証レビュー 2026-11-28） */
    var tq = null;
    function onQ(el) {
      var v = String(el.value || '').slice(0, 40), id = el.id;
      if (id === 'pl-bq') bq = v; else { st.q = v; st.page = 0; }
      clearTimeout(tq);
      tq = setTimeout(function () {
        var cur = document.getElementById(id); if (!cur || cur.value !== v) return;
        var ss = cur.selectionStart, se = cur.selectionEnd;
        repaint();
        var q = document.getElementById(id); if (q) { q.focus(); try { q.setSelectionRange(ss, se); } catch (_) {} }
      }, 250);
    }
    document.addEventListener('input', function (e) { var el = e.target; if (!el || (el.id !== 'pl-q' && el.id !== 'pl-bq') || e.isComposing) return; onQ(el); });
    document.addEventListener('compositionend', function (e) { var el = e.target; if (el && (el.id === 'pl-q' || el.id === 'pl-bq')) onQ(el); });
    document.addEventListener('toggle', function (e) { var d = e.target; if (d && d.getAttribute && d.getAttribute('data-plo')) st.open[d.getAttribute('data-plo')] = !!d.open; }, true);
    document.addEventListener('change', function (e) {
      var el = e.target; if (!el || !el.id) return;
      if (el.id === 'pl-pt') st.pt = el.value;
      else if (el.id === 'pl-of') st.of = el.value;
      else if (el.id === 'pl-size') st.size = SIZES.indexOf(+el.value) >= 0 ? +el.value : 50;
      else return;
      st.page = 0; repaint();
    });
  }

  /* 賞与の入れる表の上の段: 探す欄と件数（画面のメモリだけ） */
  function bonusTool(all, shown, key) {
    if (key !== bqKey) { bqKey = key; bq = ''; }
    return '<div class="pl-tool"><input type="search" id="pl-bq" class="pl-q" placeholder="氏名など" aria-label="氏名・従業員番号で探す" value="' + esc(bq) + '" autocomplete="off"><span class="pl-cnt">' + esc((shown ? 1 : 0) + ' - ' + shown + ' / ' + all) + '</span></div>' + (all && !shown ? '<p class="empty">該当する職員はいません。</p>' : '');
  }
  function bonusQuery(key) { if (key !== bqKey) { bqKey = key; bq = ''; } return bq; }

  window.PayrollList = { bonusTool: bonusTool, bonusQuery: bonusQuery, listHtml: listHtml, headHtml: headHtml, afterHtml: afterHtml, bind: bind,
    filterRows: filterRows, pageOf: pageOf, dueDate: dueDate, diffText: diffText, taxSums: taxSums, lineDiffs: lineDiffs, ytdDiffs: ytdDiffs, pickPrevYtd: pickPrevYtd };
})();
