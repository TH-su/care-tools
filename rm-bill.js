/* rm-bill.js — 入居者マスタ「💴 収支の見通し（管理者機能）」の中の「月の請求の下書き」の節（2026-12-26 新設・本人指示「提案書の残り（未着手）から進めて」2026-12-26）
 *
 * 施設の利用料・自費サービス・トロミ代・消耗品を、入居者ごとに1枚の下書きにまとめ、前の月の請求と比べて消えた・新しい項目と、消耗品の入金の遅れを出す。
 * 数え方は month-bill-calc.js（純関数）に1つだけ置く。
 * ★管理者（2段階認証まで済ませたログイン）だけ。門は収支の見通しと同じ revOk_()。「下書きを作る」を押すまで、この部品も記録も読まない。
 * ★読むだけ。どこにも書かない・確定しない・送らない・印刷しない。Google には取りに行かない（消耗品は共通 DB の受け口の読み取りだけ）。
 * ★氏名と金額は、この画面のメモリの中だけに持つ。端末・住所・記録（console・su-errors）に残さない。外部の AI へ送らない。revPurge_ が捨てる。
 *   ［表を写す］は、押した時にクリップボードへ写すだけ。
 *
 * 入居者マスタの画面の部品の名前（REV・revOk_・revToday_・revFees_・revStop_・revWelfare_・bkErr・revLoadStates_・bkOf・bulkTruthy・roster・devGen・
 * msAuthLoad_・esc・$・_ymd・curView・toast・RmLazy・RmVacancy）を使う。
 */
(function () {
  'use strict';
  if (window.RmBill) return;

  var CALL_MS = 25000;
  var LIBS = ['res-svc-calc.js?v=2026-12-26', 'supplies-calc.js?v=2026-12-08', 'sup-pay-calc.js?v=2026-12-13', 'su-sup.js?v=2026-11-16', 'month-bill-calc.js?v=2026-12-26'];
  var S = fresh(), gen = 0, lastHtml = '';
  function fresh() { return { on: false, lib: '', off: 0, sup: null, supSt: '', supKey: '', pay: null, paySt: '', payKey: '', open: {}, last: null }; }

  function note(where, e) {
    /* 渡すのは失敗の種類だけ（中身・名前は渡さない） */
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('月の請求の下書き: ' + where, e && (e.code || e.name) || 'error'); } catch (x) { /* 記録できなくても止めない */ }
  }
  function live(g, dg) { return g === gen && dg === devGen && revOk_(); }
  function bad(code) { var e = new Error(code); e.code = code; return e; }
  function withTime(p) {
    var tm;
    return Promise.race([Promise.resolve(p), new Promise(function (ok, ng) { tm = setTimeout(function () { ng(bad('timeout')); }, CALL_MS); })])
      .then(function (r) { clearTimeout(tm); return r; }, function (e) { clearTimeout(tm); throw e; });
  }
  function rpc(name, args) {
    return withTime(msAuthLoad_().then(function () { return window.SUAuth.client().rpc(name, args || {}); })).then(function (r) {
      if (r && r.error) throw r.error;
      if (!r || !r.data || r.data.ok !== true) throw bad('shape');
      return r.data;
    });
  }
  function ym() { return window.RevenueCalc.addMonths(revToday_().slice(0, 7), S.off); }

  /* ── 読む ── */
  function libs() {
    if (S.lib === 'ok' || S.lib === 'wait') return;
    S.lib = 'wait';
    var g = gen, dg = devGen;
    Promise.all(LIBS.map(function (x) { return window.RmLazy.loadFile(x); })).then(function () { if (!live(g, dg)) return; S.lib = 'ok'; load(false); paint(); },
      function (e) { note('部品', e); if (live(g, dg)) { S.lib = 'err'; paint(); } });
  }
  /* 自費サービスは、収支の見通しが読んだ物をそのまま使う（同じ物を2度読まない・「💴 自費サービス」の窓で直すと一緒に入れ替わる） */
  function svc() {
    if (REV.svc.st !== 'ok') return null;
    return { rates: REV.svc.rates, rows: Object.keys(REV.svc.by).reduce(function (a, k) { return a.concat(REV.svc.by[k]); }, []) };
  }
  function svcErr() { return !!REV.svc.st && REV.svc.st !== 'ok' && REV.svc.st !== 'wait'; }
  function supCall(action, args) {
    return withTime(window.SUSup.send(Object.assign({ action: action }, args || {}), function () { return Promise.reject(bad('not_live')); }, { screen: 'resident-master-rev', timeoutMs: CALL_MS })
      .then(function (r) { return r.text(); })).then(function (s) { var d = JSON.parse(s); if (!d || d.ok !== true) throw bad(d && d.error || 'shape'); return d; });
  }
  /* 消耗品は、この月と前の月の請求に要る2か月分だけを読む */
  function readSup() {
    var m = window.MonthBillCalc.monthsOf(ym(), window.RevenueCalc), key = m.prevUse, P = window.SuppliesCalc, g = gen, dg = devGen;
    S.supKey = key; S.sup = null; S.supSt = 'wait';
    msAuthLoad_().then(function () { return Promise.all([supCall('list'), supCall('listMoves', { from: P.monthRange(m.prevUse).from, to: P.monthRange(m.use).to })]); }).then(function (a) {
      if (!live(g, dg) || S.supKey !== key) return;
      if (!Array.isArray(a[0].items) || !Array.isArray(a[1].moves)) throw bad('shape');
      S.sup = { items: a[0].items, prices: a[0].prices || {}, closed: (Array.isArray(a[0].closedMonths) ? a[0].closedMonths : []).map(String), moves: a[1].moves };
      S.supSt = 'ok'; paint();
    }).then(null, function (e) { note('消耗品', e); if (live(g, dg) && S.supKey === key) { S.supSt = 'err'; paint(); } });
  }
  function readPay() {
    var R = window.RevenueCalc, m = window.MonthBillCalc.monthsOf(ym(), R), key = m.use, g = gen, dg = devGen;
    S.payKey = key; S.pay = null; S.paySt = 'wait';
    rpc('sup_payment_list', { p_from: R.addMonths(m.prevUse, -35), p_to: m.prevUse }).then(function (d) {
      if (!live(g, dg) || S.payKey !== key) return;
      var l = window.SupPayCalc.normList(d); if (!l) throw bad('shape');
      S.pay = l; S.paySt = 'ok'; paint();
    }).then(null, function (e) { note('入金の記録', e); if (live(g, dg) && S.payKey === key) { S.paySt = 'err'; paint(); } });
  }
  function load(force) {
    if (!S.on || !revOk_() || S.lib !== 'ok') return;
    var m = window.MonthBillCalc.monthsOf(ym(), window.RevenueCalc);
    if (S.supKey !== m.prevUse || (force && S.supSt !== 'wait')) readSup();
    if (S.payKey !== m.use || (force && S.paySt !== 'wait')) readPay();
  }

  /* ── 数える ── */
  /* 入居者と入退居・入院。空室と案件の節が読めていれば、まだ確定していない出来事と、入居決定の案件も重ねる（本体の「予定を足す」の仮の予定は入れない） */
  function residents() {
    var today = revToday_(), tomorrow = window.RevenueCalc.addDays(today, 1), wf = {}, f = null, from = window.MonthBillCalc.monthsOf(ym(), window.RevenueCalc).prevUse + '-01';
    function out(r) { var b = bkOf(r); return _ymd(b.dischargeDate) || _ymd(r.dischargeDate); }
    /* 対象: 在籍の方と、前の月の請求に関わる月から後に退去した方（収支の見通しの「表示の始まり」では変えない） */
    S.noLeave = (roster || []).filter(function (r) { return r && r.active === false && !out(r); }).map(function (r) { return { key: String(r.id), name: r.name || '' }; });
    S.noState = 0;
    var list = (roster || []).filter(function (r) { return r && (r.active !== false || out(r) >= from); }).map(function (r) {
      var b = bkOf(r), id = String(r.id), s = REV.st && REV.st[id];
      if (!s) S.noState++;
      wf[id] = bulkTruthy(b.welfare);
      return { key: id, name: r.name || '', careLevel: r.careLevel || b.careLevel || '', admit: _ymd(b.admissionDate), leave: _ymd(b.dischargeDate) || (r.active === false ? _ymd(r.dischargeDate) : ''),
        active: r.active !== false, hz: !!(s ? s.hz : r.hospitalized), absences: s ? s.ab.map(function (a) { return { from: a.from, to: a.to, open: !a.to }; }) : [] };
    });
    if (window.RmVacancy && window.RmVacancy.forecast) f = window.RmVacancy.forecast(list);
    if (f) list = f.list;
    list.forEach(function (x) {
      x.welfare = !!wf[x.key];
      /* まだ戻っていない入院は、今日までの日数で数える */
      x.absences = (x.absences || []).map(function (a) { return { from: a.from, to: a.to || (a.back && a.back < tomorrow ? a.back : tomorrow) }; });
    });
    return list;
  }
  function calc() {
    var names = {};
    (roster || []).forEach(function (r) { if (r) names[String(r.id)] = r.name || ''; });
    return window.MonthBillCalc.build({ ym: ym(), today: revToday_(), residents: residents(), noLeave: S.noLeave, names: names, fees: revFees_().fees, stop: revStop_().stop, welfareFee: revWelfare_(), svc: svc(), sup: S.sup, pay: S.pay },
      { R: window.RevenueCalc, V: window.ResSvcCalc, P: window.SuppliesCalc, Y: window.SupPayCalc });
  }

  /* ── 描く ── */
  function n0(v) { return window.RevenueCalc.yen(v); }
  function yen(v) { return v == null ? '—' : n0(v) + '円'; }
  function cell(v) { return v ? n0(v) : '—'; }
  function diff(v) { return v > 0 ? '＋' + n0(v) : v < 0 ? n0(v) : '±0'; }
  function mon(m) { return (+m.slice(5, 7)) + '月'; }
  function who(r) { return r.name || '（番号 ' + r.key + '）'; }
  function tile(k, v, unit, s) { return '<div class="rev-tile"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '<small>' + esc(unit) + '</small></div><div class="s">' + esc(s) + '</div></div>'; }
  function msgs(a) { return a.length ? '<div class="rev-warn" role="note"><b>⚠ 確かめてください</b><ul>' + a.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : ''; }
  function td(h, v, c) { return '<td data-h="' + esc(h) + '"' + (c || v === '—' ? ' class="' + (c || 'nil') + '"' : '') + '>' + esc(v) + '</td>'; }

  /* 1人分の1枚（請求の行と、前の月との違い） */
  function sheet(r, m) {
    var KIND = { gone: '消えた', 'new': '新しい', up: '増えた', down: '減った' };
    var h = '<div class="bill-one"><div><table class="rev-tbl"><caption>' + esc(mon(m.ym)) + 'の請求の下書き</caption><tbody>'
      + (r.lines.length ? r.lines.map(function (l) { return '<tr><th scope="row">' + esc(l.label) + '<small>' + esc(l.detail) + '</small></th><td>' + esc(yen(l.yen)) + '</td></tr>'; }).join('') : '<tr><th scope="row">この月の請求はありません</th><td>—</td></tr>')
      + '</tbody><tfoot><tr><th scope="row">合計</th><td>' + esc(yen(r.total)) + '</td></tr></tfoot></table></div><div>';
    if (r.diffs.length) h += '<table class="rev-tbl"><caption>前の月の請求との違い</caption><thead><tr><th scope="col">項目</th><th scope="col">前の月</th><th scope="col">この月</th></tr></thead><tbody>'
      + r.diffs.map(function (z) { return '<tr><th scope="row"><b class="bill-k ' + z.kind + '">' + KIND[z.kind] + '</b> ' + esc(z.label) + '</th><td>' + esc(yen(z.prev)) + '</td><td>' + esc(yen(z.cur)) + '</td></tr>'; }).join('') + '</tbody></table>';
    else h += '<p class="rev-note">前の月の請求と同じ額です。</p>';
    return h + '</div></div>';
  }

  function body() {
    if (S.lib === 'err') return '<p class="rev-note">月の請求の部品を読めませんでした。電波・Wi-Fi を確かめてから「最新に取り直す」を押してください。</p>';
    if (S.lib !== 'ok') return '<p class="rev-note">読み込み中…</p>';
    if (!roster || !roster.length) return '<p class="rev-note">入居者の名簿をまだ読めていません。読めると、ここに出ます。</p>';
    if (!bkRows && !bkErr) return '<p class="rev-note">入居日・退去日を読んでいます…</p>';
    var R = window.RevenueCalc, C = window.MonthBillCalc, b = calc(), w = [], m, h = '', st = revStop_(), svcOn = REV.svc.st === 'ok', vs = window.RmVacancy ? window.RmVacancy.state() : 'err';
    if (!b) return '<p class="rev-note">請求の月を読めませんでした。</p>';
    S.last = b; m = b.months;
    var wait = [!REV.svc.st || REV.svc.st === 'wait' ? '自費サービス' : '', S.supSt === 'wait' ? '消耗品' : '', S.paySt === 'wait' ? '入金の記録' : '', REV.stLoading ? '入院の記録' : '', REV.stopDb.st === 'wait' ? '入院中に止まる額' : '', REV.welDb.st === 'wait' ? '生活保護の方の利用料' : '', vs === 'wait' ? '退去・入院の出来事' : ''].filter(Boolean);

    h += '<div class="rev-ctl"><label class="rev-lb">請求する月 <select id="billYm" data-bill="ym">' + [-1, 0, 1].map(function (k) { var y = R.addMonths(revToday_().slice(0, 7), k); return '<option value="' + k + '"' + (k === S.off ? ' selected' : '') + '>' + esc(R.ymLabel(y) + (k ? '' : '（今月）')) + '</option>'; }).join('') + '</select></label>'
      + '<span class="rev-note">利用料は' + esc(mon(m.next)) + '分、自費サービスと消耗品は' + esc(mon(m.use)) + 'に使った分です。</span></div>';
    if (wait.length) h += '<p class="rev-note" role="status">' + esc(wait.join('・')) + 'を読んでいます。読み終わると額が変わります。</p>';

    if (!wait.length || svcErr() || S.supSt === 'err') b.missing.forEach(function (x) { if (x === '消耗品' ? S.supSt === 'err' : svcErr()) w.push(x + 'を読めなかったため、下書きに入っていません。「最新に取り直す」を押してください'); });
    if (REV.svc.stale) w.push('自費サービスを読み直せなかったため、前に読んだ内容で数えています');
    if (b.open) w.push(mon(m.use) + 'の消耗品はまだ締めていません。締めるまで額が変わります');
    if (b.noAmount) w.push('消耗品に、金額の分からない記録が' + b.noAmount + '回あります（合計に入っていません）');
    if (b.noRate) w.push('自費サービスの単価が登録されていないため、使っている方の額を出せません');
    if (S.paySt === 'err') w.push('消耗品の入金の記録を読めなかったため、前の月の分が残っている方を出せません');
    else if (S.paySt === 'ok' && S.supSt === 'ok' && !b.notHandedKnown) w.push(mon(m.prevUse) + '分の消耗品の請求書を渡した記録が1件も無いため、渡し忘れは確かめられません');
    if (S.paySt === 'ok' && !b.payUsed) w.push('消耗品の入金の記録が使われていないため、入金の遅れは確かめられません');
    if (!bkRows) w.push('入居日・退去日を読めなかったため、日割りになっていません');
    if (vs === 'err') w.push('退去・入院の出来事か入居調整の案件を読めなかったため、名簿に入っている分だけで数えています');
    if (S.noState && !REV.stLoading) w.push('入院の記録を読めなかった方が' + S.noState + '名います（食費・光熱費の差し引きが抜けていることがあります）');
    if (REV.stopDb.st === 'err') w.push('入院中に止まる食費・光熱費の登録した額を読めませんでした。入院の差し引きが違うことがあります');
    else if (REV.stopDb.st !== 'wait' && (!st.stop || st.stop.missing.length)) w.push('入院中に止まる食費・光熱費の額が入っていないため、入院の差し引きが足りません');
    if (b.welfareN && REV.welDb.st !== 'wait') {
      var wl = revWelfare_();
      if (!wl) w.push('生活保護の方が' + b.welfareN + '名いますが、生活保護の方の利用料を' + (REV.welDb.st === 'err' ? '読めなかった' : '登録していない') + 'ため、ほかの方と同じ利用料で数えています');
      else if (wl.missing.length) w.push('生活保護の方の' + wl.missing.join('・') + 'の額が入っていないため、入院の差し引きが足りません');
    }
    if (st.base != null && revFees_().fees['要介護1'] != null && revFees_().fees['要介護1'] !== st.base) w.push('施設の利用料の表と、入院中に止まる額の元の料金表が違います。税の扱いか改定を確かめてください');
    h += msgs(w);

    h += '<div class="rev-kpi">'
      + tile(mon(m.ym) + 'の請求の合計（下書き）', n0(b.total), '円', '利用料 ' + n0(b.sums.fac + b.sums.off) + '・自費 ' + (svcOn ? n0(b.sums.svc) : '—') + '・消耗品 ' + (S.sup ? n0(b.sums.sup) : '—'))
      + tile('前の月の請求との差', diff(b.total - b.prevTotal), '円', '前の月 ' + n0(b.prevTotal) + '円（今の記録から同じ数え方で出した額）')
      + tile('前の月から消えた項目', wait.length ? '—' : String(b.gone), '件', wait.length ? '読み込み中' : b.gonePeople + '名。請求漏れでないかを確かめます')
      + tile('確かめる方', wait.length ? '—' : String(b.check), '名', b.rows.length + '名のうち') + '</div>';

    var chk = b.rows.filter(function (r) { return r.check; }).sort(function (x, y) { return (y.gone.length ? 1 : 0) - (x.gone.length ? 1 : 0); });
    h += '<h3>確かめる方（' + chk.length + '名）</h3>';
    h += chk.length ? '<ul class="bill-chk">' + chk.map(function (r) { return '<li><b>' + esc(who(r)) + '</b><span>' + C.words(r).map(esc).join('<br>') + '</span></li>'; }).join('') + '</ul>' : '<p class="rev-note">確かめる方はいません。</p>';

    var H = ['施設の利用料', '入院の差し引き', '自費サービス', '消耗品', '合計', '前の月との差'];
    h += '<h3>入居者ごとの下書き（' + b.rows.length + '名）</h3><div class="rev-tw"><table class="rev-tbl vac-tbl vac-stack bill-tbl"><caption>単位は円。名前を押すと、その方の1枚と前の月との違いが出ます</caption><thead><tr><th scope="col">氏名</th>' + H.map(function (x) { return '<th scope="col">' + x + '</th>'; }).join('') + '</tr></thead><tbody>'
      + b.rows.map(function (r, i) {
        var on = !!S.open[r.key];
        return '<tr' + (on ? ' class="on"' : '') + '><th scope="row"><button type="button" class="bill-nm" id="billN' + i + '" data-bill="one" data-i="' + i + '" aria-expanded="' + on + '">' + esc(who(r)) + '</button>' + (r.planned ? '<small>入居の予定</small>' : '') + '</th>'
          + td(H[0], cell(r.fac)) + td(H[1], cell(r.off)) + td(H[2], svcOn ? cell(r.svc) : '未読') + td(H[3], S.sup ? cell(r.sup) : '未読') + td(H[4], r.lines.length ? n0(r.total) : '—', 'tot') + td(H[5], r.status === 'new' ? '新しい' : diff(r.total - r.prevTotal)) + '</tr>'
          + (on ? '<tr class="bill-more"><td colspan="7">' + sheet(r, m) + '</td></tr>' : '');
      }).join('') + '</tbody><tfoot><tr><th scope="row">合計</th>' + td(H[0], cell(b.sums.fac)) + td(H[1], cell(b.sums.off)) + td(H[2], svcOn ? cell(b.sums.svc) : '未読') + td(H[3], S.sup ? cell(b.sums.sup) : '未読') + td(H[4], n0(b.total), 'tot') + td(H[5], diff(b.total - b.prevTotal)) + '</tr></tfoot></table></div>';
    h += '<div class="rev-ctl"><button type="button" class="rev-btn" id="billCopy" data-bill="copy"' + (wait.length ? ' disabled' : '') + '>表を写す</button><button type="button" class="rev-btn" id="billClose" data-bill="close">下書きを閉じる</button></div>';
    if (b.shared) h += '<p class="rev-note">入居者の決まっていない（共用の）消耗品 ' + b.shared + '回分は、どなたの下書きにも入れていません。</p>';
    h += '<p class="rev-note">介護保険の自己負担・医療費・立て替えたお金は入っていません。自費サービスは、収支の見通しと同じ数え方です（パックは1日でも居れば1か月分、自費支援とトロミ代は居ない日と入院の日を引きます）。</p>';
    return h;
  }

  function paint() {
    if (curView !== 'rev') return;
    var box = $('revBill'); if (!box) return;
    if (!revOk_()) { box.textContent = ''; lastHtml = ''; return; }
    if (!S.on) return;
    if (REV.ptrDown) { REV.mainPending = true; return; }   /* 押している間は差し替えない（離した後に revRedrawMain_ が呼ぶ） */
    var h, head = '<h2 id="revBillH">🧾 月の請求の下書き</h2><p class="rev-note"><b>下書きです。請求の確定も送付もしません。</b>実際に出す請求書と見比べて、漏れを見つけるために使います。</p>';
    try { h = head + body(); } catch (e) { note('描く', e); h = head + '<p class="rev-note">下書きを作れませんでした。「最新に取り直す」を押してください。</p>'; }
    if (h === lastHtml && box.querySelector('#revBillH')) return;
    var a = document.activeElement, id = a && box.contains(a) ? a.id : '';
    box.innerHTML = h; lastHtml = h;
    box.onclick = click; box.onchange = change;
    if (id && $(id)) $(id).focus();
  }

  function click(e) {
    var t = e.target.closest ? e.target.closest('[data-bill]') : null, a = t && t.getAttribute('data-bill');
    if (!a || !revOk_()) return;
    if (a === 'one') { var r = S.last && S.last.rows[+t.getAttribute('data-i')]; if (r) { if (S.open[r.key]) delete S.open[r.key]; else S.open[r.key] = 1; paint(); } }
    else if (a === 'close') { purge(); revRedraw_(); var o = $('billOpen'); if (o) o.focus(); }
    else if (a === 'copy' && S.last) {
      var s = window.MonthBillCalc.tsv(S.last);
      Promise.resolve().then(function () { return navigator.clipboard.writeText(s); }).then(function () { toast('表を写しました。表計算に貼り付けられます'); }, function () { toast('写せませんでした。もう一度押してください'); });
    }
  }
  function change(e) {
    if (e.target.getAttribute('data-bill') !== 'ym' || !revOk_()) return;
    var k = +e.target.value; if ([-1, 0, 1].indexOf(k) < 0) return;
    S.off = k; load(false); paint();
  }
  function purge() { gen++; S = fresh(); lastHtml = ''; var b = $('revBill'); if (b) { b.textContent = ''; b.onclick = b.onchange = null; } }

  window.RmBill = {
    /* 「下書きを作る」を押した時 */
    open: function () { if (!revOk_()) return; S.on = true; if (S.lib === 'err') S.lib = ''; libs(); load(false); revLoadStates_(); paint(); var h = $('revBillH'); if (h && h.scrollIntoView) h.scrollIntoView({ block: 'nearest' }); },
    /* 収支の見通しを描き直した時（force＝「最新に取り直す」） */
    show: function (force) { if (!S.on || !revOk_()) return; if (force) { if (S.lib === 'err') { S.lib = ''; libs(); } load(true); } else load(false); paint(); },
    purge: purge
  };
})();
