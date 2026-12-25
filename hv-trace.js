/* hv-trace.js — 受診連絡の「服薬情報提供書」の窓（2026-12-19 本人指示・文と位置は仮置き）
 *
 * 薬の見守りで「気になる」が付いた変更ごとに、主治医・かかりつけ薬局へ渡す服薬情報提供書（トレーシングレポート）の下書きを作り、
 * 薬剤師か看護職（共通 DB の hv_med_can_decide の人）が直して PDF で書き出す。出した日と相手の種類は共通 DB（統合 0233 の med_trace_put・void）に残し、
 * 月ごとの「気になる」の数と情報提供の数（med_trace_month）を表にする。中身の組み立てと紙の割り付けは med-trace-calc.js（純関数）。
 * 決まり:
 *   ・口（0233）がまだ無い・読めない時は、見出しの近くの［服薬情報提供書］のボタンを出さない（今と同じ見た目）。例外を外に出さない
 *   ・下書き・書いた文・氏名・薬の行は画面の中（メモリ）だけ。localStorage・sessionStorage・URL・共通 DB・console に出さない。
 *     PDF は端末の中で canvas に描いて同梱の jsPDF に貼り、ダウンロードするだけ（どこにも送らない・blob の URL はすぐ戻す）。ファイル名に氏名を入れない
 *   ・下書きを作る・直す・PDF・記録は can_decide の人だけ（押せるかは共通 DB が最後に決める）。一覧と月の表は事務所・管理者が見られる
 *   ・外部の AI へは何も送らない。施設の見立て・提案の欄は空のまま出す（自動で文を足さない）
 *   ・窓を開いている間は住所に view=trace を残す（読み直しても窓を開き直す・閉じたら外す）
 * 受診連絡の画面（hospital-visit.html）の rpc_・openDlg_・closeDlg_・setMsg・esc・note_・confirm_・toast・noDb_・friendly_・resRead_ を使う。
 */
(function () {
  'use strict';
  var JSPDF_SRC = 'jspdf-2.5.1.umd.js';
  var FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","YuGothic","Meiryo",sans-serif';
  var DAYS = 180, MONTHS = 12;
  var st = { probe: '', list: null, months: null, listSt: '', monSt: '', doc: null, item: null, seq: 0, busy: false, toTouched: false, med: null, pdfOk: false };
  var jsPdfLoading = null;

  function M() { return window.MedTrace; }
  function $(id) { return document.getElementById(id); }
  function g(name) { return window[name]; }
  function esc(v) { return g('esc')(v == null ? '' : String(v)); }
  function note(where, e) { try { g('note_')('服薬情報提供書：' + where, e); } catch (_) { /* 記録の部品が無くても止めない */ } }
  function onPage() { return g('view') === 'app'; }
  function open() { return g('dlgOpen') === 'trace'; }
  function btn() { return $('h-tr-btn'); }
  function url(on) {
    try {
      var u = new URL(location.href);
      if (on) u.searchParams.set('view', 'trace'); else if (u.searchParams.get('view') === 'trace') u.searchParams.delete('view');
      if (u.href !== location.href) history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    } catch (e) { /* 住所を書き換えられなくても窓は使える */ }
  }

  /* ── 口があるかを数だけの口で確かめる（開いた記録を残さない）── */
  function probe() {
    if (!M() || typeof g('rpc_') !== 'function') return Promise.resolve();
    return g('rpc_')('med_trace_month', { p_months: MONTHS }).then(function (d) {
      var rows = M().monthRows(d);
      if (!rows) { st.probe = 'ng'; note('月の数', { message: 'shape' }); return; }
      st.probe = 'ok'; st.months = rows; st.monSt = 'ok';
      var b = btn(); if (b) b.hidden = false;
    }).catch(function (e) {
      if (g('noDb_')(e)) st.probe = 'none'; else { st.probe = 'ng'; note('月の数', e); }
    });
  }

  /* ── 一覧と月の表 ── */
  function load() {
    var seq = ++st.seq;
    st.listSt = ''; st.monSt = st.months ? 'ok' : '';
    paintList();
    var pL = g('rpc_')('med_trace_list', { p_days: DAYS }).then(function (d) {
      if (seq !== st.seq) return;
      var L = M().listRows(d);
      if (!L) { st.listSt = 'ng'; note('一覧', { message: 'shape' }); return; }
      st.list = L; st.listSt = 'ok';
    }).catch(function (e) { if (seq !== st.seq) return; st.listSt = g('noDb_')(e) ? 'none' : 'ng'; st.listErr = e; note('一覧', e); });
    var pM = g('rpc_')('med_trace_month', { p_months: MONTHS }).then(function (d) {
      if (seq !== st.seq) return;
      var R = M().monthRows(d);
      if (!R) { st.monSt = 'ng'; return; }
      st.months = R; st.monSt = 'ok';
    }).catch(function (e) { if (seq !== st.seq) return; st.monSt = 'ng'; note('月の数', e); });
    return Promise.all([pL, pM]).then(function () { if (seq === st.seq && open() && !st.doc) paintList(); });
  }
  function monthHtml() {
    var h = '<section class="tr-sec" aria-labelledby="tr-mon-h"><h3 id="tr-mon-h">月ごとの「気になる」と情報提供の数</h3>';
    if (st.monSt === 'ng') return h + '<p class="msg">月ごとの数を読めませんでした。少し待ってから「読み直す」を押してください。</p></section>';
    if (!st.months) return h + '<p class="sub">読み込んでいます…</p></section>';
    h += '<div class="tr-tblwrap"><table class="htbl tr-mon"><caption class="sr">月ごとの「気になる」が付いた変更の数と、服薬情報提供書を出した数</caption><thead><tr>' +
      '<th scope="col">月</th><th scope="col" class="num">「気になる」が付いた変更</th><th scope="col" class="num">情報提供（通）</th>' +
      '<th scope="col" class="num">うち主治医</th><th scope="col" class="num">うち薬局</th><th scope="col" class="num">情報提供した変更</th></tr></thead><tbody>' +
      st.months.map(function (r) {
        return '<tr><th scope="row">' + esc(r.label) + '</th><td class="num">' + esc(r.concern) + '</td><td class="num">' + esc(r.sent) + '</td><td class="num">' +
          esc(r.doctor) + '</td><td class="num">' + esc(r.pharmacy) + '</td><td class="num">' + esc(r.rate) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="sub">「気になる」は、3日目・7日目の両方に付いても1つと数え、最初に押した日の月に入れます。情報提供は出した日の月に、取り消した記録を除いて数えます。</p></section>';
    return h;
  }
  function itemHtml(it, can) {
    var C = M();
    var kinds = it.kinds.map(function (k) { return ({ add: '追加', del: '中止', chg: '量・飲み方の変更' })[k]; }).join('・') || '変更';
    var reps = it.reports.length ? it.reports.map(function (r) {
      return '<li>' + esc(C.KINDS[r.to]) + '　' + esc(r.sent) + '（' + esc(r.by) + '）' +
        (can ? ' <button type="button" class="btn sm quiet" data-act="tr-void" data-id="' + esc(r.id) + '">この記録を取り消す</button>' : '') + '</li>';
    }).join('') : '<li class="tr-none">まだ出していません</li>';
    return '<li class="tr-item"><div class="tr-head"><b>' + esc(it.room ? it.room + '　' : '') + esc(it.name) + ' 様</b>' + (it.active ? '' : '<span class="tr-off">（退去・不明）</span>') +
      '<span>薬の' + esc(kinds) + '（' + esc(it.on) + '）</span><span>' + esc(C.marksText(it)) + '</span></div>' +
      '<div class="tr-reps"><span class="lb">出した記録</span><ul>' + reps + '</ul></div>' +
      (can ? '<div class="btns tr-go"><button type="button" class="btn orange" data-act="tr-draft" data-id="' + esc(it.id) + '">下書きを作る</button></div>' : '') + '</li>';
  }
  function paintList() {
    if (!open() && g('dlgOpen')) return;
    var h = '<h2 id="h-dlg-h">服薬情報提供書（トレーシングレポート）</h2>' +
      '<p class="sub">薬の見守りで「気になる」が付いた変更ごとに、主治医・かかりつけ薬局へ渡す下書きを作ります。薬剤師か看護職が直して PDF で書き出し、渡したら「出した記録を残す」を押してください。書類と下書きはこの端末にも残しません。</p>' +
      '<p class="msg" id="tr-msg" role="alert"></p>';
    if (st.listSt === '') h += '<p class="sub" role="status">読み込んでいます…</p>';
    else if (st.listSt === 'none') h += '<p class="msg">共通のデータベースに服薬情報提供書の仕組みがまだありません。管理者に知らせてください。</p>';
    else if (st.listSt === 'ng') h += '<p class="msg">' + esc(g('friendly_')(st.listErr || {})) + '</p>';
    else {
      var L = st.list, can = L.canDecide;
      if (!can) h += '<p class="sub">下書きを作る・記録を残すのは、管理者と、「アプリの使える人」の「薬の見直し」を許された方（薬剤師・看護職）だけです。</p>';
      h += L.rows.length ? '<ul class="tr-list" aria-label="「気になる」が付いた変更（' + L.rows.length + '件）">' + L.rows.map(function (it) { return itemHtml(it, can); }).join('') + '</ul>'
        : '<p class="sub">直近' + DAYS + '日に「気になる」が付いた変更はありません。</p>';
    }
    h += monthHtml() +
      '<div class="btns"><button type="button" class="btn" data-act="tr-reload">読み直す</button><button type="button" class="btn" data-act="dlg-close">閉じる</button></div>';
    if (open()) { $('h-dlg-box').innerHTML = h; window.dlgDirty = false; }
    else g('openDlg_')('trace', h);
  }

  /* ── 下書き ── */
  function radios(name, list, labels, val) {
    return list.map(function (v) {
      return '<label><input type="radio" name="' + name + '" value="' + esc(v) + '"' + (v === val ? ' checked' : '') + '>' + esc(labels ? labels[v] : v) + '</label>';
    }).join('');
  }
  function editHtml() {
    var C = M(), d = st.doc, max = C.MAX;
    function ta(id, label, val, n, hint) {
      return '<div class="fi tr-fi"><label for="' + id + '">' + esc(label) + '</label>' + (hint ? '<span class="sub" id="' + id + '-h">' + esc(hint) + '</span>' : '') +
        '<textarea id="' + id + '" rows="' + n + '" maxlength="' + max[id.slice(3)] + '"' + (hint ? ' aria-describedby="' + id + '-h"' : '') + '>' + esc(val) + '</textarea></div>';
    }
    return '<h2 id="h-dlg-h">服薬情報提供書の下書き</h2>' +
      '<p class="sub">' + esc(d.room ? d.room + '　' : '') + esc(d.name) + ' 様・薬を変えた日 ' + esc(d.on) + '・' + esc(d.marks) + '</p>' +
      '<fieldset class="al-by"><legend>渡す相手</legend>' + radios('tr-to', ['doctor', 'pharmacy'], C.KINDS, d.to) + '</fieldset>' +
      '<div class="fi tr-fi"><label for="tr-toName">渡す相手の名前（医療機関と先生・薬局）</label><input type="text" id="tr-toName" maxlength="' + max.toName + '" value="' + esc(d.toName) + '"></div>' +
      '<div class="tr-g2"><div class="fi tr-fi"><label for="tr-name">入居者の氏名</label><input type="text" id="tr-name" maxlength="' + max.name + '" value="' + esc(d.name) + '"></div>' +
      '<div class="fi tr-fi"><label for="tr-made">作った日</label><input type="date" id="tr-made" value="' + esc(d.made) + '"></div></div>' +
      ta('tr-changes', '変えた薬（1行に1つ）', d.changes, 4) +
      '<fieldset class="al-by tr-words"><legend>見守りで気づいた変化（当てはまる物を選ぶ）</legend>' +
      C.WORDS.map(function (w) { return '<label><input type="checkbox" name="tr-word" value="' + esc(w) + '"' + (d.words.indexOf(w) >= 0 ? ' checked' : '') + '>' + esc(w) + '</label>'; }).join('') +
      (d.points.length ? '<p class="sub">見守りで見た点：' + esc(d.points.join('・')) + '（現場の印は「気になる」だけです。何が見えたかは現場に確かめて選んでください）</p>' : '') + '</fieldset>' +
      ta('tr-note', '様子（いつ・どんな様子か）', d.note, 3) +
      ta('tr-view', '施設の見立て', d.view, 4, '空のまま書き出すと、手で書ける罫の欄になります。') +
      ta('tr-proposal', '提案', d.proposal, 4, '空のまま書き出すと、手で書ける罫の欄になります。') +
      '<fieldset class="al-by"><legend>書いた人の職種（本人の申告）</legend>' + radios('tr-by', M().BY, null, d.by) + '</fieldset>' +
      '<p class="msg" id="tr-msg" role="alert"></p>' +
      '<div class="btns"><button type="button" class="btn" data-act="tr-back">一覧へ戻る</button>' +
      '<button type="button" class="btn go" data-act="tr-pdf"' + (st.busy ? ' disabled' : '') + '>PDF を書き出す</button></div>' +
      '<section class="tr-sec" aria-labelledby="tr-rec-h"><h3 id="tr-rec-h">渡した後に：出した記録を残す</h3>' +
      '<p class="sub">残すのは、出した日・相手の種類（' + esc(C.KINDS[d.to]) + '）・書いた人の職種だけです。氏名と書類の文は残しません。</p>' +
      '<div class="tr-g2"><div class="fi tr-fi"><label for="tr-sent">出した日</label><input type="date" id="tr-sent" value="' + esc(st.sent || d.made) + '" min="' + esc(d.on) + '" max="' + esc(st.list ? st.list.today : '') + '"></div></div>' +
      '<p class="msg" id="tr-rmsg" role="alert"></p>' +
      '<div class="btns"><button type="button" class="btn orange" data-act="tr-put"' + (st.busy ? ' disabled' : '') + '>出した記録を残す</button></div></section>';
  }
  function readForm() {
    var d = st.doc; if (!d || !open()) return d;
    var v = function (id) { var e = $(id); return e ? e.value : ''; };
    var to = document.querySelector('#h-dlg-box input[name="tr-to"]:checked'); if (to) d.to = to.value;
    var by = document.querySelector('#h-dlg-box input[name="tr-by"]:checked'); d.by = by ? by.value : '';
    d.toName = v('tr-toName'); d.name = v('tr-name'); d.made = v('tr-made'); d.changes = v('tr-changes');
    d.note = v('tr-note'); d.view = v('tr-view'); d.proposal = v('tr-proposal');
    d.words = Array.prototype.map.call(document.querySelectorAll('#h-dlg-box input[name="tr-word"]:checked'), function (x) { return x.value; });
    st.sent = v('tr-sent');
    return d;
  }
  function draft(id) {
    var L = st.list; if (!L || !L.canDecide) return;
    var it = null; L.rows.forEach(function (r) { if (String(r.id) === String(id)) it = r; });
    if (!it) return;
    st.pdfOk = false;
    var fac = {};
    try { var o = window.SUFacility && window.SUFacility.office('施設'); fac = { name: (o && o.name) || (window.SUFacility ? window.SUFacility.officeName('施設') : ''), tel: (o && o.tel) || '' }; } catch (e) { note('施設情報', e); }
    st.item = it; st.med = null; st.sent = ''; st.toTouched = false;
    st.doc = M().draftOf(it, null, { today: L.today, fac: fac, to: 'doctor' });
    $('h-dlg-box').innerHTML = editHtml(); window.dlgDirty = false;
    var f = $('tr-toName'); if (f) try { f.focus(); } catch (_) { /* 窓の中に入れなくても使える */ }
    /* 相手の名前の候補を入居者マスタの医療の欄から（読めなくても下書きは使える・別の方の答えは捨てる） */
    var seq = ++st.seq, rid = it.rid;
    if (typeof g('resRead_') !== 'function') return;
    g('resRead_')({ action: 'getSection', id: rid, section: 'medical' }).then(function (d) {
      var s = d && d.section;
      if (seq !== st.seq || !st.doc || st.doc.watchId !== it.id || !s || String(s.id) !== rid) return;
      st.med = { hospital: String(s.hospital || ''), doctor: String(s.doctor || ''), pharmacy: String(s.pharmacy || '') };
      var e = $('tr-toName');
      if (e && !st.toTouched && !e.value) { e.value = M().toNameOf(st.doc.to, st.med); st.doc.toName = e.value; }
    }).catch(function (e) { note('医療の欄', e); });
  }
  function onKind() {
    var d = st.doc; if (!d) return;
    var e = $('tr-toName'), old = d.to;
    readForm();
    if (e && st.med && (!st.toTouched || e.value === M().toNameOf(old, st.med))) { e.value = M().toNameOf(d.to, st.med); d.toName = e.value; st.toTouched = false; }
    var p = document.querySelector('#tr-rec-h + .sub'); if (p) p.textContent = '残すのは、出した日・相手の種類（' + M().KINDS[d.to] + '）・書いた人の職種だけです。氏名と書類の文は残しません。';
  }

  /* ── PDF（端末の中で作ってダウンロードするだけ）── */
  function loadJsPdf() {
    if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve();
    if (jsPdfLoading) return jsPdfLoading;
    jsPdfLoading = new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = JSPDF_SRC;
      function fail() { jsPdfLoading = null; try { s.remove(); } catch (e) { note('PDF の部品', e); } ng(new Error('jspdf')); }
      s.onload = function () { if (window.jspdf && window.jspdf.jsPDF) ok(); else fail(); };
      s.onerror = fail;
      document.head.appendChild(s);
    });
    return jsPdfLoading;
  }
  function pdfBlob(doc) {
    var C = M(), cv = document.createElement('canvas'), S = C.SIZE;
    cv.width = S.w; cv.height = S.h;
    var cx = cv.getContext('2d');
    function font(s, b) { return (b ? 'bold ' : '') + s + 'px ' + FONT; }
    function measure(t, s, b) { cx.font = font(s, b); return cx.measureText(String(t)).width; }
    var lay = C.layout(doc, measure);
    var pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    lay.pages.forEach(function (ops, k) {
      cx.setTransform(1, 0, 0, 1, 0, 0);
      cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, S.w, S.h);
      ops.forEach(function (o) {
        if (o.t === 'rect') { cx.fillStyle = '#efeae4'; cx.fillRect(o.x, o.y, o.w, o.h); }
        else if (o.t === 'line') { cx.strokeStyle = '#4a4a4a'; cx.lineWidth = o.w; cx.beginPath(); cx.moveTo(o.x1, o.y1); cx.lineTo(o.x2, o.y2); cx.stroke(); }
        else if (o.t === 'text') {
          cx.fillStyle = '#1a1a1a'; cx.font = font(o.s, o.b);
          cx.textAlign = o.al === 'r' ? 'right' : (o.al === 'c' ? 'center' : 'left');
          cx.textBaseline = 'alphabetic';
          cx.fillText(o.text, o.x, o.y);
        }
      });
      if (k > 0) pdf.addPage('a4', 'portrait');
      pdf.addImage(cv.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');
    });
    cv.width = 1; cv.height = 1;                 /* 描いた紙をメモリに残さない */
    return pdf.output('blob');
  }
  function download(blob, name) {
    var u = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = u; a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
  }
  function makePdf() {
    var d = readForm(); if (!d || st.busy) return;
    var errs = M().check(d);
    if (errs.length) { g('setMsg')('tr-msg', errs.join(' ')); return; }
    st.busy = true; setBusy(true); g('setMsg')('tr-msg', 'PDF を作っています…', true);
    var my = d;
    loadJsPdf().then(function () {
      if (st.doc !== my || !open()) return;
      download(pdfBlob(my), M().fileName(my));
      st.pdfOk = true;                         /* 書き出した後に下書きの欄を直したら false に戻す（記録の確かめの文を変える） */
      g('setMsg')('tr-msg', 'PDF を書き出しました（ダウンロードのフォルダ）。渡したら、下の「出した記録を残す」を押してください。', true);
    }).catch(function (e) {
      note('PDF', e);
      if (open()) g('setMsg')('tr-msg', e && e.message === 'jspdf' ? 'PDF を作る部品を読み込めませんでした。通信を確かめ、ページを読み込み直してからもう一度お試しください。'
        : 'PDF を作れませんでした。ページを読み込み直してから、もう一度お試しください。');
    }).then(function () { st.busy = false; setBusy(false); });
  }
  function setBusy(on) {
    Array.prototype.forEach.call(document.querySelectorAll('#h-dlg-box [data-act="tr-pdf"],#h-dlg-box [data-act="tr-put"]'), function (b) { b.disabled = !!on; });
  }

  /* ── 出した記録 ── */
  var NG = { denied: '記録を残せるのは、管理者と、「アプリの使える人」の「薬の見直し」を許された方だけです。',
    notconcern: 'この変更には「気になる」の印がありません。読み直してください。', notfound: 'この見守りは見つかりませんでした。読み直してください。',
    badday: '出した日は、薬を変えた日から今日までの日を入れてください。', badto: '渡す相手を選んでください。', badby: '書いた人の職種（薬剤師・看護職）を選んでください。' };
  function put() {
    var d = readForm(); if (!d || st.busy) return;
    var C = M();
    if (!C.KINDS[d.to]) { g('setMsg')('tr-rmsg', NG.badto); return; }
    if (C.BY.indexOf(d.by) < 0) { g('setMsg')('tr-rmsg', NG.badby); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(st.sent || '')) { g('setMsg')('tr-rmsg', '出した日を入れてください。'); return; }
    var my = d, sent = st.sent;
    g('confirm_')(C.KINDS[d.to] + 'へ ' + sent + ' に出した記録を残します（書いた人：' + d.by + '）。' +
      (st.pdfOk ? '記録すると、この下書きは閉じます（端末にも残りません）。' : 'まだ今の下書きを PDF に書き出していません。記録すると、この下書きは閉じて残りません（先に「PDF を書き出す」を押してください）。') +
      'よろしいですか？').then(function (ok) {
      if (!ok || st.doc !== my || !open()) return;
      st.busy = true; setBusy(true);
      return g('rpc_')('med_trace_put', { p_watch: my.watchId, p_to: my.to, p_sent: sent, p_by: my.by }).then(function (r) {
        if (r && r.ok === true) {
          g('toast')(r.already ? '同じ記録が既にあります' : '出した記録を残しました');
          st.doc = null; st.item = null; window.dlgDirty = false;
          if (open()) load();
          return;
        }
        var c = r && typeof r.error === 'string' ? r.error : '';
        note('記録', { message: 'ok:false ' + (c || 'no-error') });
        if (open() && st.doc === my) g('setMsg')('tr-rmsg', NG[c] || '記録を残せませんでした。もう一度試してください。');
      }).catch(function (e) { note('記録', e); if (open() && st.doc === my) g('setMsg')('tr-rmsg', g('friendly_')(e)); });
    }).then(function () { st.busy = false; setBusy(false); });
  }
  function voidRec(id) {
    if (st.busy || !st.list || !st.list.canDecide) return;
    g('confirm_')('この出した記録を取り消します（取り消したことも記録に残ります）。よろしいですか？').then(function (ok) {
      if (!ok || !open() || st.doc) return;
      st.busy = true;
      return g('rpc_')('med_trace_void', { p_id: Number(id) }).then(function (r) {
        if (r && r.ok === true) { g('toast')('記録を取り消しました'); if (open()) return load(); return; }
        var c = r && typeof r.error === 'string' ? r.error : '';
        note('取り消し', { message: 'ok:false ' + (c || 'no-error') });
        if (open()) g('setMsg')('tr-msg', NG[c] || '取り消せませんでした。もう一度試してください。');
      }).catch(function (e) { note('取り消し', e); if (open()) g('setMsg')('tr-msg', g('friendly_')(e)); });
    }).then(function () { st.busy = false; });
  }

  function openDlg() {
    if (!onPage() || !M()) return;
    if (g('dlgOpen') && !open()) return;             /* ほかの窓が開いている間は開かない（住所だけ view=trace にしない） */
    st.doc = null; st.item = null;
    url(true);
    paintList();
    load();
  }
  function back() {
    var go = function () { st.doc = null; st.item = null; ++st.seq; paintList(); load(); };
    if (window.dlgDirty) return g('confirm_')('書いた下書きは残りません（この端末にも保存しません）。一覧へ戻りますか？').then(function (ok) { if (ok) go(); });
    go();
  }

  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('[data-act^="tr-"]') : null;
    if (!t || !onPage() || !M()) return;
    var a = t.getAttribute('data-act');
    if (a === 'tr-open') return openDlg();
    if (!open()) return;
    if (a === 'tr-reload') return load();
    if (a === 'tr-draft') return draft(t.getAttribute('data-id'));
    if (a === 'tr-back') return back();
    if (a === 'tr-pdf') return makePdf();
    if (a === 'tr-put') return put();
    if (a === 'tr-void') return voidRec(t.getAttribute('data-id'));
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || !open()) return;
    if (t.name === 'tr-to') onKind();
    if (t.id !== 'tr-sent') st.pdfOk = false;
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target; if (!t || !open()) return;
    if (t.id === 'tr-toName') st.toTouched = true;
    if (t.id !== 'tr-sent') st.pdfOk = false;
  });

  window.HvTrace = { probe: probe, open: openDlg, closed: function () { ++st.seq; st.doc = null; st.item = null; st.list = null; url(false); },
    _st: st };
})();
