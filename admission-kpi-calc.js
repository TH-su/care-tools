/* admission-kpi-calc.js — 入居申込・調整の「段階ごとの集計（経路別）」の純関数（2026-12-12 本人指示）
 *
 * 期間を選び、問い合わせ→見学→申込→契約→入居 の段階ごとに、経路（ケアマネ紹介・病院・地域包括・Web など）別の
 *   件数・通過率・平均の日数と、今7日以上止まっている案件の数を数える。
 * ★氏名・ふりがな・電話・紹介元（sourceDetail）は読まない・出さない。数と経路の名前だけを返す。
 * ★画面（admission-flow.html）と試験（check/unit/admission_kpi_calc_test.js）が同じこのファイルを読む。
 *
 * 数え方（仮置き・画面と紙の注記と同じ）:
 *   - 画面の7段階のうち、問い合わせ（inquiry）・見学（tour）・申込（applied）・契約（contracted＝契約済）・入居（movedin＝入居済）の5つを使う。
 *     入居審査・入居決定は「申込」の後・「契約」の前として扱う（申込を通った数に入り、契約にはまだ入らない）。
 *   - 期間に入る案件 = 問い合わせの日が期間の中（両端を含む）の案件。問い合わせの日が無い時は、いちばん早い段階の日を使う。
 *     どの段階の日も無い案件は数えず「日付なし n件」として別に返す。削除した案件は数えない。
 *   - その段階まで進んだ = 今の段階がそれ以降（見学を飛ばして申込へ進んだ案件も見学を通った数に入る）。
 *     今の段階より後ろの段階の日付（段階を戻した時に残った日付・入居の予定日を先に入れた日付）は数えない。
 *     見送りの案件は、見送る前に日付が付いた段階（今日より先の日付は除く）までを進んだ数に入れる。
 *   - 通過率 = 次の段階へ進んだ数 ÷ その段階の数。その段階が0件の時は出さない（—）。
 *   - 平均の日数 = 隣り合う2段階の両方に日付があり、後の日が前の日より前でない案件だけで平均する（件数を添える）。
 *     進んだ段階までの日付で、今日より先の日付は使わない。
 *   - 今7日以上止まっている = 期間に関係なく、今まだ進行中（見送り・入居済・削除を除く）の案件のうち、
 *     今の段階までのいちばん新しい段階の日（今日より先の日付は除く）から今日まで7日以上たった案件。
 *     その日が1つも無い進行中の案件は「日付なし」として別に数える。
 */
(function (root) {
  'use strict';

  var STAGES7 = ['inquiry', 'tour', 'applied', 'screening', 'decided', 'contracted', 'movedin'];
  var FUNNEL = [
    ['inquiry', '問い合わせ'],
    ['tour', '見学'],
    ['applied', '申込'],
    ['contracted', '契約'],
    ['movedin', '入居']
  ];
  /* 経路の並び（画面の SOURCES と同じ順）。ここに無い経路は後ろへ、未記入は最後 */
  var SOURCE_ORDER = ['ケアマネ紹介', '病院・連携室', '地域包括', '家族・本人', 'Web', '電話', '受入れ案内', 'その他'];
  /* 全支援 週間俯瞰の「受入れ案内」を渡した相手から来た問い合わせの経路（2026-12-17 本人指示・名前は仮置き） */
  var ACCEPT_SOURCE = '受入れ案内';
  var NO_SOURCE = '（未記入）';
  var STUCK_DAYS = 7;
  var PRESETS = { m0: '今月', m1: '先月', m3: '直近3か月', m6: '直近6か月', fy: '今年度', custom: '期間を指定' };
  function isPreset(v) { return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PRESETS, v); }

  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function idx7(k) { return STAGES7.indexOf(k); }
  /* 'YYYY-MM-DD'（後ろに時刻が付いていてもよい）を確かめて返す。暦に無い日・形の崩れた値は '' */
  function ymd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s == null ? '' : s));
    if (!m) return '';
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1) return '';
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
    return m[1] + '-' + m[2] + '-' + m[3];
  }
  function dayNum(s) { var v = ymd(s); if (!v) return NaN; return Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)) / 86400000; }
  function daysBetween(a, b) { var x = dayNum(a), y = dayNum(b); return (isFinite(x) && isFinite(y)) ? Math.round(y - x) : NaN; }
  function pad2(n) { return ('0' + n).slice(-2); }
  function fromUtc(n) { var d = new Date(n * 86400000); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function monthStart(y, m0) { var d = new Date(Date.UTC(y, m0, 1)); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-01'; }
  function monthEnd(y, m0) { var d = new Date(Date.UTC(y, m0 + 1, 0)); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }

  /* 期間の決まった選び方 → { from, to, label, ok }。today は 'YYYY-MM-DD'。custom は from・to をそのまま確かめる */
  function periodRange(preset, today, from, to) {
    var t = ymd(today);
    if (!t) return { from: '', to: '', label: '', ok: false };
    var y = +t.slice(0, 4), m0 = +t.slice(5, 7) - 1, r;
    if (preset === 'm0') r = { from: monthStart(y, m0), to: t };
    else if (preset === 'm1') r = { from: monthStart(y, m0 - 1), to: monthEnd(y, m0 - 1) };
    else if (preset === 'm3') r = { from: monthStart(y, m0 - 2), to: t };
    else if (preset === 'fy') r = { from: (m0 >= 3 ? y : y - 1) + '-04-01', to: t };
    else if (preset === 'custom') {
      var f = ymd(from), e = ymd(to);
      if (!f || !e || f > e) return { from: f, to: e, label: '', ok: false };
      r = { from: f, to: e };
    } else { preset = 'm6'; r = { from: monthStart(y, m0 - 5), to: t }; }
    r.label = r.from.replace(/-/g, '/') + '〜' + r.to.replace(/-/g, '/');
    r.ok = true;
    r.preset = preset;
    return r;
  }

  function stageDatesOf(c) { return isObj(c && c.stageDates) ? c.stageDates : {}; }
  /* 使える段階の日付: 今日より先でない（today が無い時は確かめない） */
  function usable(v, today) { var d = ymd(v); return d && (!today || d <= today) ? d : ''; }
  /* 問い合わせの日（無ければいちばん早い段階の日・見送りの日は使わない） */
  function inquiryDate(c) {
    var sd = stageDatesOf(c), v = ymd(sd.inquiry);
    if (v) return v;
    var best = '';
    STAGES7.forEach(function (k) { var d = ymd(sd[k]); if (d && (!best || d < best)) best = d; });
    return best;
  }
  /* 進んだいちばん後ろの段階（7段階の番号・-1 は無し）。
     見送りでない案件は今の段階（後ろに残った日付・先の日付は見ない）。見送りの案件は今日までに日付が付いた段階 */
  function reachedIdx(c, today) {
    if (c && c.stage !== 'lost' && idx7(c.stage) >= 0) return idx7(c.stage);
    var sd = stageDatesOf(c), mx = -1;
    STAGES7.forEach(function (k, i) { if (usable(sd[k], today)) mx = Math.max(mx, i); });
    return mx;
  }
  /* 進んだ段階までの、使える日付（段階の鍵 → 日付） */
  function reachedDates(c, today) {
    var sd = stageDatesOf(c), mx = reachedIdx(c, today), out = {};
    STAGES7.forEach(function (k, i) { if (i <= mx) { var d = usable(sd[k], today); if (d) out[k] = d; } });
    return out;
  }
  /* 今の段階までのいちばん新しい段階の日（見送りの日・今日より先の日・後ろに残った日付は使わない） */
  function lastStageDate(c, today) {
    var ds = reachedDates(c, today), best = '';
    Object.keys(ds).forEach(function (k) { if (ds[k] > best) best = ds[k]; });
    return best;
  }
  function isOpen(c) { return !!c && !c.deleted && c.stage !== 'lost' && c.stage !== 'movedin'; }
  function sourceKey(c) {
    var s = String(c && c.source != null ? c.source : '').trim();
    return s || NO_SOURCE;
  }
  function newRow(key) {
    return { key: key, n: FUNNEL.map(function () { return 0; }), gaps: FUNNEL.map(function () { return { sum: 0, n: 0 }; }), stuck: 0, stuckNoDate: 0 };
  }
  /* gaps[i]（i=0..3）は FUNNEL[i]→FUNNEL[i+1]、gaps[4] は問い合わせ→入居 */
  function addCase(row, c, today) {
    var mx = reachedIdx(c, today), sd = reachedDates(c, today);
    FUNNEL.forEach(function (s, i) { if (mx >= idx7(s[0])) row.n[i]++; });
    function gap(a, b, slot) {
      var x = ymd(a), y = ymd(b);
      if (!x || !y || y < x) return;
      row.gaps[slot].sum += daysBetween(x, y);
      row.gaps[slot].n++;
    }
    for (var i = 0; i < FUNNEL.length - 1; i++) gap(sd[FUNNEL[i][0]], sd[FUNNEL[i + 1][0]], i);
    gap(sd.inquiry, sd.movedin, 4);   /* 問い合わせの日が無い案件は入れない（早い段階の日で代わりにすると日数が縮む・反証レビュー 2026-12-12） */
  }

  /* 集計の本体。opts = { from, to, today } → { rows, total, noDate, period, stuckDays } */
  function summarize(cands, opts) {
    opts = opts || {};
    var from = ymd(opts.from), to = ymd(opts.to), today = ymd(opts.today);
    var by = Object.create(null), total = newRow('合計'), noDate = 0, stuckNoDateAll = 0;   /* 経路の名前が constructor などでも壊れないよう、元の無い箱にする */
    function rowOf(k) { if (!by[k]) by[k] = newRow(k); return by[k]; }
    (Array.isArray(cands) ? cands : []).forEach(function (c) {
      if (!isObj(c) || c.deleted) return;
      var k = sourceKey(c);
      /* 期間に入る案件の段階の数と日数 */
      var iq = inquiryDate(c);
      if (!iq) noDate++;
      else if (from && to && iq >= from && iq <= to) { addCase(rowOf(k), c, today); addCase(total, c, today); }
      /* 今止まっている案件（期間に関係なく） */
      if (isOpen(c) && today) {
        var last = lastStageDate(c, today);
        if (!last) { rowOf(k).stuckNoDate++; total.stuckNoDate++; stuckNoDateAll++; }
        else {
          var dd = daysBetween(last, today);
          if (isFinite(dd) && dd >= STUCK_DAYS) { rowOf(k).stuck++; total.stuck++; }
        }
      }
    });
    var keys = Object.keys(by).sort(function (a, b) {
      function rank(x) { var i = SOURCE_ORDER.indexOf(x); return x === NO_SOURCE ? 1000 : (i >= 0 ? i : 500); }
      return rank(a) - rank(b) || String(a).localeCompare(String(b), 'ja');
    });
    return { rows: keys.map(function (k) { return by[k]; }), total: total, noDate: noDate, stuckNoDate: stuckNoDateAll,
      period: { from: from, to: to }, stuckDays: STUCK_DAYS };
  }

  function rate(a, b) { return a > 0 ? Math.round(b / a * 100) : null; }
  function avg(g) { return g && g.n > 0 ? Math.round(g.sum / g.n * 10) / 10 : null; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  /* 表の HTML（画面と紙で同じもの）。数も esc を通す。氏名・紹介元は入っていない（summarize が持たない） */
  function renderTables(sum) {
    var rows = sum.rows.concat([sum.total]);
    var h = '';
    /* 1. 段階ごとの件数と通過率 */
    h += '<div class="akp-wrap"><table class="kpi-tbl akp-tbl"><caption>段階ごとの件数（下の段は前の段階からの通過率）</caption><thead><tr><th scope="col">経路</th>';
    FUNNEL.forEach(function (s) { h += '<th scope="col">' + esc(s[1]) + '</th>'; });
    h += '<th scope="col">問い合わせ→入居</th><th scope="col">今' + esc(sum.stuckDays) + '日以上止まっている</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var isTot = r === sum.total;
      h += '<tr' + (isTot ? ' class="akp-tot"' : '') + '><th scope="row" class="l">' + esc(r.key) + '</th>';
      r.n.forEach(function (v, i) {
        var pr = i > 0 ? rate(r.n[i - 1], v) : null;
        h += '<td><span class="akp-n">' + esc(v) + '</span>' + (i > 0 ? '<span class="akp-r">' + (pr == null ? '—' : esc(pr) + '%') + '</span>' : '') + '</td>';
      });
      var all = rate(r.n[0], r.n[4]);
      h += '<td>' + (all == null ? '—' : esc(all) + '%') + '</td>';
      h += '<td>' + esc(r.stuck) + (r.stuckNoDate ? '<span class="akp-r">日付なし ' + esc(r.stuckNoDate) + '</span>' : '') + '</td></tr>';
    });
    h += '</tbody></table></div>';
    /* 2. 平均の日数 */
    h += '<div class="akp-wrap"><table class="kpi-tbl akp-tbl"><caption>段階の間の平均の日数（かっこは数えた件数）</caption><thead><tr><th scope="col">経路</th>';
    for (var i = 0; i < FUNNEL.length - 1; i++) h += '<th scope="col">' + esc(FUNNEL[i][1]) + '→' + esc(FUNNEL[i + 1][1]) + '</th>';
    h += '<th scope="col">問い合わせ→入居</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var isTot = r === sum.total;
      h += '<tr' + (isTot ? ' class="akp-tot"' : '') + '><th scope="row" class="l">' + esc(r.key) + '</th>';
      r.gaps.forEach(function (g) {
        var a = avg(g);
        h += '<td>' + (a == null ? '—' : esc(a) + '日<span class="akp-c">（' + esc(g.n) + '）</span>') + '</td>';
      });
      h += '</tr>';
    });
    h += '</tbody></table></div>';
    return h;
  }

  /* 注記（画面と紙で同じ文） */
  function notes(sum) {
    var out = [
      '問い合わせの日が期間に入る案件を数えています（集計の画面の「月次ファネル」は、その月に段階へ進んだ件数なので数え方が違います）。',
      '入居審査・入居決定は申込の中に数えます。段階を飛ばした案件は、飛ばした段階も通ったものとして数えます。今の段階より後ろの日付（段階を戻した時に残った日付・入居の予定日）と今日より先の日付は数えません。見送りの案件は見送る前に進んだ段階までを、見送りから戻した案件は戻した段階（入居審査）までを数えます。問い合わせ→入居の日数は、問い合わせの日がある案件だけで数えます。',
      '「今' + sum.stuckDays + '日以上止まっている」は期間に関係なく、今進行中の案件のうち、今の段階までのいちばん新しい段階の日から' + sum.stuckDays + '日以上たった件数です。'
    ];
    if (sum.noDate) out.push('段階の日付が1つも無い案件 ' + sum.noDate + '件は数えていません（編集画面の段階の日付を入れると数えます）。');
    return out;
  }

  /* 受入れ相談の案内の箱の数（2026-12-17 本人指示）: 経路が「受入れ案内」の案件だけを、今月・直近3か月で
     問い合わせ→見学→申込→契約の数にする（数え方は summarize と同じ・氏名・紹介元は返さない）。
     → { m0: { label, n:[4] }, m3: { label, n:[4] } }。today が読めない時は null */
  function acceptFunnel(cands, today) {
    var t = ymd(today);
    if (!t) return null;
    var list = (Array.isArray(cands) ? cands : []).filter(function (c) { return isObj(c) && !c.deleted && sourceKey(c) === ACCEPT_SOURCE; });
    var out = {};
    ['m0', 'm3'].forEach(function (p) {
      var r = periodRange(p, t);
      var s = summarize(list, { from: r.from, to: r.to, today: t });
      out[p] = { label: r.label, from: r.from, to: r.to, n: s.total.n.slice(0, 4) };
    });
    return out;
  }

  var api = {
    FUNNEL: FUNNEL, STAGES7: STAGES7, SOURCE_ORDER: SOURCE_ORDER, ACCEPT_SOURCE: ACCEPT_SOURCE, acceptFunnel: acceptFunnel, NO_SOURCE: NO_SOURCE, STUCK_DAYS: STUCK_DAYS, PRESETS: PRESETS, isPreset: isPreset,
    ymd: ymd, daysBetween: daysBetween, periodRange: periodRange, inquiryDate: inquiryDate, lastStageDate: lastStageDate,
    reachedIdx: reachedIdx, reachedDates: reachedDates, summarize: summarize, rate: rate, avg: avg, renderTables: renderTables, notes: notes, esc: esc
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AdmKpiCalc = api;
})(typeof window !== 'undefined' ? window : this);
