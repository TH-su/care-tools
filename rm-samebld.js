/* rm-samebld.js — 入居者マスタ「💴 収支の見通し（管理者機能）」の中の「同一建物減算（訪問介護）が12%になった時の差の見込み」の節（2026-12-31 新設・本人指示 2026-12-31）
 *
 * 週間計画の設定に今入っている率と、次の適用期間の6か月に、12%になった時の介護報酬の差を月ごとに出す。差の数え方は samebld-diff-calc.js（純関数）に1つだけ置く。
 * ★管理者（2段階認証まで済ませたログイン）だけ。門は収支の見通しと同じ revOk_()。「差の見込みを出す」を押すまで、この部品も計算の部品も読まない。
 * ★訪問介護の見込みは、収支の見通しと同じ RevenueCalc.compute（利用した月・lagMonths:0）が分けた訪問の分をそのまま足す。別の式を作らない。
 * ★読むだけ。週間計画の設定・請求の中身を変えない。新しく通信もしない（収支の見通しが読んだ週間計画と名簿を使う）。印刷しない。
 * ★出すのは合計だけで、氏名は出さない。金額はこの画面のメモリの中だけに持ち、端末・住所・記録（console・su-errors）に残さない。外部の AI へ送らない。revPurge_ が捨てる。
 *
 * 入居者マスタの画面の部品の名前（REV・revOk_・revToday_・revLimits_・revShareOf_・csDouitsu_・bkOf・bkRows・bkErr・roster・devGen・rmNote_・esc・$・_ymd・curView・RmLazy）を使う。
 */
(function () {
  'use strict';
  if (window.RmSameBld) return;

  var LIB = 'samebld-diff-calc.js?v=2026-12-31', TO = 12;
  var S = fresh(), gen = 0, lastHtml = '';
  function fresh() { return { on: false, lib: '', first: false }; }

  function note(where, e) { rmNote_('同一建物減算の差の見込み（' + where + '）', { code: e && (e.code || e.name), message: '出せませんでした' }); }   /* 渡すのは失敗の種類だけ */
  function lib() {
    if (S.lib === 'ok' || S.lib === 'wait') return;
    S.lib = 'wait';
    var g = gen, dg = devGen;
    function live() { return g === gen && dg === devGen && revOk_(); }
    window.RmLazy.loadFile(LIB).then(function () { if (live()) { S.lib = 'ok'; paint(); } }, function (e) { if (live()) { note('部品', e); S.lib = 'err'; paint(); } });
  }

  /* ── 数える ── */
  /* 今在籍の方だけ（これから入居する方・自動の見込み・「予定を足す」の仮の予定は入れない）。
     まだ戻っていない入院は、適用期間が必ず先の月なので、戻っているとみなす（収支の見通しで「戻らない」を選んでいる時は、そのまま） */
  function residents() {
    var today = revToday_(), back = REV.ui.openHosp === 'open' ? '' : window.RevenueCalc.addDays(today, 1);
    return (roster || []).filter(function (r) { return r && r.active !== false && !(_ymd(bkOf(r).admissionDate) > today); }).map(function (r) {
      var b = bkOf(r), id = String(r.id), s = REV.st && REV.st[id];
      return { key: id, careLevel: r.careLevel || b.careLevel || '', admit: _ymd(b.admissionDate), leave: _ymd(b.dischargeDate), visitShare: revShareOf_(r),
        absences: s ? s.ab.map(function (a) { return { from: a.from, to: a.to || back }; }) : [] };
    });
  }
  /* 要支援の方の訪問は総合事業で、12%の対象（訪問介護）ではないので足さない（2026-12-31 の決定）。compute は月ごとの介護度を持たないので、今の介護度で分ける */
  function sogo(r) { return r.level.indexOf('要支援') === 0; }
  function calc(P, now) {
    var L = revLimits_(), noShare = {}, noLevel = {}, support = {};
    var o = window.RevenueCalc.compute({ residents: residents(), start: P.apply.fromYm, months: P.apply.months.length, lagMonths: 0,
      limits: L.limits, feePerUnit: L.feePerUnit, deductUnits: REV.params.deduct, cutoffDay: REV.params.cutoff });
    if (!o.ok) return null;
    o.months.forEach(function (M) { M.rows.forEach(function (r) { if (sogo(r)) { if (r.careVisitAccrual > 0 || r.careOtherAccrual > 0) support[r.key] = 1; return; } if (r.careOtherAccrual > 0) noShare[r.key] = 1; if (!r.level) noLevel[r.key] = 1; }); });
    var d = window.SameBldDiffCalc.diff({ months: o.months.map(function (M) { return { ym: M.ym, visitYen: M.rows.reduce(function (a, r) { return a + (sogo(r) ? 0 : r.careVisitAccrual); }, 0) }; }), nowPct: now, toPct: TO });
    return d && { d: d, noShare: Object.keys(noShare).length, noLevel: Object.keys(noLevel).length, support: Object.keys(support).length, limits: L.fromSchedule };
  }

  /* ── 描く ── */
  function n0(v) { return window.RevenueCalc.yen(v); }
  function p(t) { return '<p class="rev-note">' + esc(t) + '</p>'; }
  function ymd(v) { return v.slice(0, 4) + '/' + (+v.slice(5, 7)) + '/' + (+v.slice(8, 10)); }
  function rateText(v) { return v === 0 ? 'なし（対象外）' : '−' + v + '%' + (v === 15 ? '（月50人以上）' : ''); }
  function tr(h, a, b) { return '<tr><th scope="row">' + esc(h) + '</th><td>' + esc(n0(a)) + '</td><td class="tot">' + esc(n0(-b)) + '</td></tr>'; }

  function body() {
    if (S.lib === 'err') return p('差の見込みの部品を読めませんでした。電波・Wi-Fi を確かめてから「最新に取り直す」を押してください。');
    if (S.lib !== 'ok') return p('読み込み中…');
    if (!csDouitsu_ && !REV.csMsg) return p('週間計画を読んでいます…');
    var now = csDouitsu_ ? csDouitsu_.pct : null, h = '<p>週間計画の単位の計算に今入っている率：<b>' + esc(now == null ? '読めませんでした' : rateText(now)) + '</b></p>';
    if (now == null) return h + p('今の率が分からないため、差は出していません。「最新に取り直す」を押してください。');
    if (REV.csMsg) h += p('週間計画を読み直せなかったため、前に読んだ率と予定で数えています。');
    if (now >= TO) return h + p(now === TO ? '今の設定は −12% です（もう12%なので、差はありません）' : '今の設定は −' + now + '% です（12%の対象になりません）');
    if (!roster || !roster.length) return h + p('入居者の名簿をまだ読めていません。読めると、ここに出ます。');
    if (!bkRows && !bkErr) return h + p('入居日・退去日を読んでいます…');
    var R = window.RevenueCalc, P = window.SameBldDiffCalc.applyPeriod(revToday_()), c = P && calc(P, now);
    if (!c) return h + p('差の見込みを出せませんでした。「最新に取り直す」を押してください。');
    var d = c.d, sum = d.rows.reduce(function (a, x) { return a + x.visitYen; }, 0);
    h += p('適用期間 ' + R.ymLabel(P.apply.fromYm) + '〜' + R.ymLabel(P.apply.toYm) + '（' + P.judge.label + 'の判定期間 ' + ymd(P.judge.from) + '〜' + ymd(P.judge.to) + '・計算書の期限 ' + ymd(P.due) + '）');
    h += p('書類を作る期限の日までは、終わった判定期間の分を出します');
    h += '<div class="rev-tw"><table class="rev-tbl vac-tbl"><caption>単位は円。差のマイナスは、介護報酬が減る額です</caption><thead><tr><th scope="col">月</th><th scope="col">入居者の<br>訪問介護の見込み</th><th scope="col">12%に<br>なった時の差</th></tr></thead><tbody>'
      + d.rows.map(function (x) { return tr(R.ymLabel(x.ym), x.visitYen, x.diffYen); }).join('') + '</tbody><tfoot>'
      + tr('6か月の合計', sum, d.totalDiff) + tr('1か月の平均', sum / d.rows.length, d.monthlyAvg) + '</tfoot></table></div>';
    if (now === 0) h += p('週間計画の設定は『なし』です。請求で減算が入っているかを確かめてください');
    if (c.support) h += p('要支援の方（総合事業）' + c.support + '名は入れていません（今の介護度で分けています）');
    if (c.noShare) h += p('訪問・通所に分けられない方 ' + c.noShare + '名は入れていません');
    if (c.noLevel) h += p('介護度の分からない方 ' + c.noLevel + '名は0円で数えています');
    if (!bkRows) h += p('入居日・退去日を読めなかったため、退去の予定を数えていません');
    if (!c.limits) h += p('週間計画の限度額を読めなかったため、全国の既定の限度額で数えています');
    h += p('今在籍の方だけで数えています（これから入居する方と、見通しに自動で入れた予定・足した予定は入れていません）。' + (REV.ui.openHosp === 'open' ? '入院中の方は、戻らないとみなしています' : '入院中の方は、適用期間には戻っているとみなしています'));
    h += p('収支の見通しと同じ数え方の概算です（限度額−差し引く単位×1単位の円のうち訪問の分）。処遇改善加算の減りは入っていません');
    h += p('12%になるのは、判定期間の割合が90%以上で、正当な理由が無い時だけです。割合はワークスケジュールの設定の『同一建物減算の割合』で数えます');
    return h + p('この画面は請求の中身も週間計画の設定も変えません');
  }

  function paint() {
    if (curView !== 'rev') return;
    var box = $('revSb'); if (!box) return;
    if (!revOk_()) { box.textContent = ''; lastHtml = ''; return; }
    if (!S.on) return;
    if (REV.ptrDown) { REV.mainPending = true; return; }   /* 押している間は差し替えない（離した後に revRedrawMain_ が呼ぶ） */
    var h = '<h2 id="revSbH" tabindex="-1">同一建物減算（訪問介護）が12%になった時の差の見込み</h2>';
    try { h += body(); } catch (e) { note('描く', e); h += p('差の見込みを出せませんでした。「最新に取り直す」を押してください。'); }
    if (h === lastHtml && box.querySelector('#revSbH')) return;
    var a = document.activeElement, id = a && box.contains(a) ? a.id : '';
    /* 最初に出した時は見出しへ移す（押したボタンは、読み込み中に押せなくした時に焦点を失い、差し替えで消える）。待つ間にほかの所へ移っていれば動かさない */
    if (S.first && (id || !a || a === document.body)) id = 'revSbH';
    S.first = false;
    box.innerHTML = h; lastHtml = h;
    if (id && $(id)) $(id).focus();
  }
  function purge() { gen++; S = fresh(); lastHtml = ''; var b = $('revSb'); if (b) b.textContent = ''; }

  window.RmSameBld = {
    /* 「差の見込みを出す」を押した時 */
    open: function () { if (!revOk_()) return; S.on = true; S.first = true; if (S.lib === 'err') S.lib = ''; lib(); paint(); },
    /* 収支の見通しを描き直した時（force＝「最新に取り直す」） */
    show: function (force) { if (!S.on || !revOk_()) return; if (force && S.lib === 'err') { S.lib = ''; lib(); } paint(); },
    purge: purge
  };
})();
