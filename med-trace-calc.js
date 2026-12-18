/* med-trace-calc.js — 服薬情報提供書（トレーシングレポート）の純関数（2026-12-19 本人指示）
 *
 * 薬の見守り（med-watch-calc.js）で「気になる」が付いた変更ごとに、主治医・かかりつけ薬局へ渡す服薬情報提供書の下書きを作り、
 * 薬剤師か看護職が直して PDF で書き出す。出した日と相手の種類は共通 DB（統合 0233 の med_trace_*）に残す。
 * 画面（hv-trace.js・受診連絡の窓）から使う。通信・端末への保存・DOM には触れない（試験は check/unit/med_trace_calc_test.js）。
 *   listRows(ans)            med_trace_list の答えを確かめて、「気になる」の付いた変更の並びにする（形が1つでも違えば null）
 *   changeLines(changes)     変えた薬の行（「追加：…」「中止：…」「変更：… → …」）
 *   draftOf(item, med, opt)  下書きの中身。見えた変化（決まった6語）は何も選ばず、施設の見立て・提案は空のまま
 *   check(doc)               PDF にする前の確かめ（足りない所の文の並び・無ければ []）
 *   layout(doc, measure)     A4 縦（150dpi）に描く指示の並び（ページごと）。measure は外から渡す＝端末の書体で測る
 *   fileName(doc)            PDF のファイル名（氏名・番号は入れない）
 *   monthRows(ans)           med_trace_month の答えを月ごとの表の行にする（形が違えば null）
 * 決まり（本人指示 2026-12-19・文と位置は仮置き）:
 *   ・見守りの印は「変わりなし／気になる」だけで、何が見えたかは記録に無い。見る点（points）は「見るよう伝えた点」であり「見えた変化」ではないので、
 *     見えた変化の6語は下書きで選ばずに出し、書く人（薬剤師・看護職）が選ぶ。見る点は別の行に「見守りで見た点」として出す
 *   ・施設の見立て・提案の欄は空のまま出す（自動で文を足さない）。空のまま PDF にすると手で書ける罫の欄を刷る
 *   ・処方を決めるのは医師（文書の末尾に1文・回答欄は○を付けるだけで返せる形）
 *   ・外部の AI へは何も送らない。氏名は書類と画面の中だけ（ファイル名・共通 DB の記録に入れない）
 */
(function (root) {
  'use strict';

  var W = 1240, H = 1754;               /* A4 縦を 150dpi で（210mm×297mm） */
  var ML = 110, MR = 110, MT = 100, MB = 100;
  var RIGHT = W - MR, CW = W - ML - MR;
  var SZ = { title: 40, head: 27, body: 24, small: 20 };
  var LH = 38;                           /* 本文の1行の高さ */
  var BOTTOM = H - MB;

  var WORDS = ['ふらつき', '眠気', '食欲', '便通', '血圧', '転倒'];   /* 見守りの決まった6語（med-watch-table.js の POINTS と同じ並び・試験で確かめる） */
  var KINDS = { doctor: '主治医', pharmacy: 'かかりつけ薬局' };
  var BY = ['薬剤師', '看護職'];
  var KIND_JA = { add: '追加', del: '中止', chg: '量・飲み方の変更' };
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/, YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  var MAX = { toName: 80, name: 40, changes: 1200, note: 800, view: 1200, proposal: 1200 };

  function str(v) { return v === null || v === undefined ? '' : String(v); }
  function trim(v) { return str(v).replace(/^[\s\u3000]+|[\s\u3000]+$/g, ''); }
  function isYmd(s) { return DATE_RE.test(str(s)); }
  function jpDate(ymd) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(ymd)); return m ? m[1] + '年' + (+m[2]) + '月' + (+m[3]) + '日' : ''; }
  function md(ymd) { var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(str(ymd)); return m ? (+m[1]) + '/' + (+m[2]) : ''; }
  function addDays(ymd, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(ymd)); if (!m) return '';
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)).toISOString().slice(0, 10);
  }
  /* 共通 DB の時刻（timestamptz の文字）を日本時間の日付にする。読めない時は '' */
  function jstDate(ts) {
    if (typeof ts !== 'string' || !ts) return '';
    var t = Date.parse(ts); if (!isFinite(t)) return '';
    return new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }
  function strs(a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && trim(x) !== ''; }) : []; }

  /* ── 一覧 ── */
  function reportsOf(a) {
    if (!Array.isArray(a)) return null;
    var out = [];
    for (var i = 0; i < a.length; i++) {
      var r = a[i];
      if (!r || typeof r !== 'object' || typeof r.id !== 'number' || !KINDS[r.to] || !isYmd(r.sent) || BY.indexOf(r.by) < 0) return null;
      out.push({ id: r.id, to: r.to, sent: r.sent, by: r.by });
    }
    return out;
  }
  function listRows(ans) {
    if (!ans || typeof ans !== 'object' || ans.ok !== true || ans.ver !== 1 || !isYmd(ans.today) || !Array.isArray(ans.rows) || ans.rows.length > 2000) return null;
    var out = [];
    for (var i = 0; i < ans.rows.length; i++) {
      var r = ans.rows[i];
      if (!r || typeof r !== 'object' || typeof r.id !== 'number' || !isFinite(r.id) || typeof r.rid !== 'string' || !isYmd(r.on)) return null;
      if (typeof r.name !== 'string' || typeof r.room !== 'string' || !r.changes || typeof r.changes !== 'object') return null;
      var reps = reportsOf(r.reports); if (!reps) return null;
      var marks = [];
      [3, 7].forEach(function (d) {
        if (r['d' + d] === 'concern') marks.push({ day: d, at: jstDate(r['d' + d + 'At']), ack: !!r['d' + d + 'Ack'] });
      });
      if (!marks.length) continue;                         /* 「気になる」の無い行は出さない（共通 DB も返さない） */
      var pts = Array.isArray(r.points) ? WORDS.filter(function (w) { return r.points.indexOf(w) >= 0; }) : [];
      out.push({ id: r.id, rid: r.rid, name: r.name, room: r.room, active: r.active !== false, on: r.on, changes: r.changes,
                 kinds: Array.isArray(r.kinds) ? r.kinds.filter(function (k) { return KIND_JA[k]; }) : [],
                 points: pts, marks: marks, reports: reps });
    }
    return { today: ans.today, canDecide: ans.can_decide === true, rows: out };
  }
  function changeLines(changes) {
    var c = changes && typeof changes === 'object' ? changes : {}, out = [];
    strs(c.add).forEach(function (l) { out.push('追加：' + trim(l)); });
    strs(c.del).forEach(function (l) { out.push('中止：' + trim(l)); });
    (Array.isArray(c.chg) ? c.chg : []).forEach(function (x) {
      if (x && typeof x.from === 'string' && typeof x.to === 'string' && (trim(x.from) || trim(x.to))) out.push('変更：' + trim(x.from) + ' → ' + trim(x.to));
    });
    return out;
  }
  /* 見守りの日の1行（「3日目（12/17）に気になる」） */
  function marksText(item) {
    return (item && Array.isArray(item.marks) ? item.marks : []).map(function (m) {
      return m.day + '日目' + (m.at ? '（' + md(m.at) + '）' : '') + 'に「気になる」';
    }).join('・');
  }
  function reportsText(item) {
    return (item && Array.isArray(item.reports) ? item.reports : []).map(function (r) { return KINDS[r.to] + ' ' + md(r.sent); }).join('・');
  }
  /* 相手の名前の候補（入居者マスタの医療の欄から・無ければ空） */
  function toNameOf(kind, med) {
    var m = med && typeof med === 'object' ? med : {};
    if (kind === 'pharmacy') return trim(m.pharmacy).slice(0, MAX.toName);
    var h = trim(m.hospital), d = trim(m.doctor);
    return (h + (d ? (h ? '　' : '') + d + (/先生$/.test(d) ? '' : '先生') : '')).slice(0, MAX.toName);
  }

  /* ── 下書き ── opt = { today, fac:{name, tel}, to } */
  function draftOf(item, med, opt) {
    var o = opt || {}, kind = KINDS[o.to] ? o.to : 'doctor';
    return {
      watchId: item.id, to: kind, toName: toNameOf(kind, med),
      name: trim(item.name).slice(0, MAX.name), room: trim(item.room),
      on: item.on, marks: marksText(item), points: (item.points || []).slice(),
      changes: changeLines(item.changes).join('\n').slice(0, MAX.changes),
      words: [], note: '', view: '', proposal: '', by: '',
      made: isYmd(o.today) ? o.today : '',
      fac: { name: trim(o.fac && o.fac.name), tel: trim(o.fac && o.fac.tel) }
    };
  }
  function check(doc) {
    var d = doc || {}, out = [];
    if (!KINDS[d.to]) out.push('渡す相手（主治医・かかりつけ薬局）を選んでください。');
    if (!trim(d.toName)) out.push('渡す相手の名前（医療機関と先生・薬局）を書いてください。');
    if (!trim(d.name)) out.push('入居者の氏名を書いてください。');
    if (!trim(d.changes)) out.push('変えた薬を書いてください。');
    if (!(Array.isArray(d.words) && d.words.some(function (w) { return WORDS.indexOf(w) >= 0; })) && !trim(d.note)) out.push('見えた変化（6つの語）を選ぶか、様子を書いてください。');
    if (BY.indexOf(d.by) < 0) out.push('書いた人の職種（薬剤師・看護職）を選んでください。');
    if (!isYmd(d.made)) out.push('作った日を入れてください。');
    Object.keys(MAX).forEach(function (k) {
      if (str(d[k]).length > MAX[k]) out.push('「' + ({ toName: '渡す相手', name: '氏名', changes: '変えた薬', note: '様子', view: '施設の見立て', proposal: '提案' })[k] + '」が長すぎます（' + MAX[k] + '字まで）。');
    });
    return out;
  }
  function fileName(doc) {
    var d = str(doc && doc.made).replace(/-/g, '');
    return 'tracing-report_' + (/^\d{8}$/.test(d) ? d : 'nodate') + '_' + (KINDS[doc && doc.to] ? doc.to : 'doctor') + '.pdf';
  }

  /* ── 折り返し（文字の単位・改行はそのまま行を分ける） ── */
  function wrap(text, maxW, size, measure, bold) {
    var lines = [];
    str(text).replace(/\r/g, '').split('\n').forEach(function (para) {
      var s = para.replace(/\t/g, ' '), cur = '';
      var chars = Array.from ? Array.from(s) : s.split('');
      if (!chars.length) { lines.push(''); return; }
      for (var i = 0; i < chars.length; i++) {
        var next = cur + chars[i];
        if (cur && measure(next, size, !!bold) > maxW) { lines.push(cur); cur = chars[i]; } else cur = next;
      }
      lines.push(cur);
    });
    return lines.length ? lines : [''];
  }

  /* ── 描く指示 ──
   * 返す: { w, h, pages:[ [op…] … ] }  op = {t:'text', x, y, s, b, al, text} | {t:'line', x1, y1, x2, y2, w} | {t:'rect', x, y, w, h, fill}
   * 節: 宛先と作った日 → 表題 → 入居者 → 1 報告の理由 → 2 変えた薬 → 3 見守りで気づいた変化 → 4 施設の見立て → 5 提案 → ご回答欄 → 書いた人
   * 空の欄（様子・見立て・提案）は手で書ける罫を刷る。見出しは中身の2行と一緒に置き、長い欄は1行ずつ次の紙へ続ける（紙の下からはみ出さない）
   */
  function layout(doc, measure) {
    var d = doc || {}, pages = [], ops = null, y = 0;
    function T(x, yy, s, text, al, b) { ops.push({ t: 'text', x: x, y: yy, s: s, b: !!b, al: al || 'l', text: str(text) }); }
    function L(x1, y1, x2, y2, w) { ops.push({ t: 'line', x1: x1, y1: y1, x2: x2, y2: y2, w: w || 1 }); }
    function R(x, yy, w, h, fill) { ops.push({ t: 'rect', x: x, y: yy, w: w, h: h, fill: fill }); }
    function page() {
      ops = []; pages.push(ops);
      if (pages.length > 1) {
        T(ML, MT, SZ.small, '服薬情報提供書（続き）　' + trim(d.name) + '　様');
        L(ML, MT + 14, RIGHT, MT + 14, 1);
        y = MT + 70;
      }
    }
    function need(h) { if (y + h > BOTTOM) page(); }
    function head(text) { R(ML, y - 30, CW, 44, 'band'); T(ML + 14, y, SZ.head, text, 'l', true); y += 50; }
    /* 本文の塊（中身が空なら罫を n 行） */
    function block(text, blankLines) {
      var lines = trim(text) ? wrap(text, CW - 28, SZ.body, measure) : null;
      if (lines) {
        need(Math.min(lines.length, 2) * LH + 10);
        lines.forEach(function (ln) { need(LH); T(ML + 14, y, SZ.body, ln); y += LH; });
      } else {
        need(blankLines * (LH + 2) + 10);
        for (var i = 0; i < blankLines; i++) { L(ML + 14, y + 8, RIGHT - 14, y + 8, 1); y += LH + 2; }
      }
      y += 10;
    }
    function section(title, minBody) { need(50 + Math.max(minBody || LH * 2, 3 * (LH + 2)) + 10); head(title); }

    page();
    /* 宛先（左）と作った日（右） */
    T(RIGHT, MT, SZ.small, '作成日　' + jpDate(d.made), 'r');
    /* 書いた人と施設（右上・1枚に収めるため終わりから移した） */
    var foot = [trim(d.fac && d.fac.name), (trim(d.fac && d.fac.tel) ? 'TEL ' + trim(d.fac.tel) : ''), '記入者の職種：' + (BY.indexOf(d.by) >= 0 ? d.by : '　　') + '　氏名：']
      .filter(Boolean);
    var fy = MT + 40, footW = 0;
    foot.forEach(function (ln) { T(RIGHT, fy, SZ.small, ln, 'r'); fy += 34; footW = Math.max(footW, measure(ln, SZ.small, false)); });
    var toW = Math.max(360, Math.min(640, RIGHT - footW - 40 - ML));
    var to = wrap(trim(d.toName) + (d.to === 'pharmacy' ? '　御中' : '　御侍史'), toW, SZ.head, measure, true);
    var ty = MT + 50;
    T(ML, ty - 40, SZ.small, '（' + (KINDS[d.to] || '') + '）');
    to.forEach(function (ln) { T(ML, ty, SZ.head, ln, 'l', true); ty += 40; });
    L(ML, ty - 26, ML + toW, ty - 26, 2);
    y = Math.max(ty, fy) + 40;
    T(W / 2, y, SZ.title, '服薬情報提供書（トレーシングレポート）', 'c', true);
    y += 64;
    T(ML, y, SZ.body, '入居者　' + trim(d.name) + '　様' + (trim(d.room) ? '（居室 ' + trim(d.room) + '）' : ''), 'l', true);
    y += LH + 14;
    block('定期薬の変更の後の見守りで、気になる様子がありましたので、ご報告いたします。', 0);

    section('1. 報告の理由', LH);
    block('定期薬を変えた日（' + jpDate(d.on) + '）を1日目として、3日目と7日目に介護職員が様子を見ています。' +
      (trim(d.marks) ? 'その見守りで、' + trim(d.marks) + 'の印が付きました。' : ''), 0);

    section('2. 変えた薬（' + jpDate(d.on) + '）', LH * 2);
    block(d.changes, 2);

    section('3. 見守りで気づいた変化', LH * 3);
    var picked = Array.isArray(d.words) ? d.words : [];
    var wl = WORDS.map(function (w) { return (picked.indexOf(w) >= 0 ? '■' : '□') + ' ' + w; }).join('　');
    need(LH * 2);
    T(ML + 14, y, SZ.body, wl); y += LH;
    if (Array.isArray(d.points) && d.points.length) { T(ML + 14, y, SZ.small, '（見守りで見た点：' + d.points.join('・') + '）'); y += LH; }
    y += 6;
    need(LH + 3 * (LH + 2) + 10);              /* 様子の札は中身（罫3行か文の2行）と同じ紙に置く */
    T(ML + 14, y, SZ.small, '様子', 'l', true); y += LH;
    block(d.note, 3);

    section('4. 施設の見立て', LH * 3);
    block(d.view, 3);
    section('5. 提案', LH * 3);
    block(d.proposal, 3);

    /* ご回答欄（○を付けるだけで返せる形） */
    var ansH = 50 + (LH + 6) + (LH + 2) * 2 + LH;
    need(ansH);
    head('ご回答欄（お手数ですが、ご記入のうえお返しください）');
    T(ML + 14, y, SZ.body, '□ 確認しました　□ 処方を見直します　□ このまま経過を見てください　□ その他'); y += LH + 6;
    for (var i = 0; i < 2; i++) { L(ML + 14, y + 8, RIGHT - 14, y + 8, 1); y += LH + 2; }
    T(ML + 14, y, SZ.small, '医療機関・薬局名　　　　　　　　　　　　　ご署名　　　　　　　　　　　　回答日　　年　　月　　日'); y += LH + 10;

    need(LH);
    wrap('本書は、施設で見た様子と見立てをお伝えするものです。処方のご判断は先生にお願いいたします。', CW, SZ.small, measure).forEach(function (ln) { T(ML, y, SZ.small, ln); y += LH - 6; });

    /* ページ番号 */
    pages.forEach(function (p, k) { p.push({ t: 'text', x: W / 2, y: H - 50, s: SZ.small, b: false, al: 'c', text: (k + 1) + ' / ' + pages.length }); });
    return { w: W, h: H, pages: pages };
  }

  /* ── 月ごとの表 ── */
  function monthRows(ans) {
    if (!ans || typeof ans !== 'object' || ans.ok !== true || ans.ver !== 1 || !isYmd(ans.today) || !Array.isArray(ans.months) || ans.months.length > 36) return null;
    var out = [];
    function n(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v; }
    for (var i = 0; i < ans.months.length; i++) {
      var m = ans.months[i];
      if (!m || typeof m !== 'object' || !YM_RE.test(str(m.ym)) || !n(m.concern) || !n(m.sent) || !n(m.doctor) || !n(m.pharmacy) || !n(m.covered)) return null;
      var y = m.ym.slice(0, 4), mo = +m.ym.slice(5, 7);
      out.push({ ym: m.ym, label: y + '年' + mo + '月', concern: m.concern, sent: m.sent, doctor: m.doctor, pharmacy: m.pharmacy, covered: m.covered,
                 rate: m.concern > 0 ? m.covered + '/' + m.concern + '（' + Math.round(m.covered * 100 / m.concern) + '%）' : '—' });
    }
    return out;
  }

  var api = { WORDS: WORDS, KINDS: KINDS, BY: BY, MAX: MAX, SIZE: { w: W, h: H },
              jstDate: jstDate, addDays: addDays, listRows: listRows, changeLines: changeLines, marksText: marksText, reportsText: reportsText,
              toNameOf: toNameOf, draftOf: draftOf, check: check, fileName: fileName, wrap: wrap, layout: layout, monthRows: monthRows };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MedTrace = api;
})(typeof window !== 'undefined' ? window : this);
