/* rm-moshimo.js — 入居者マスタ「💴 収支の見通し（管理者機能）」の中の「改定のもしも」の節（2027-01-02 新設・本人指示 2027-01-02）
 *
 * 令和9年度の介護報酬の改定（令和9年6月等）で、項目ごとに人がその場で入れた仮の増減（％）を、収支の見通しと同じ見込みに掛けて、6月から後の月の見込みと今との差を出す。
 * 数え方は kaitei-moshimo-calc.js（純関数）に1つだけ置く。4〜5月（今の減算のまま）は仮の値を掛けず、12%になった時の差（samebld-diff-calc.js）を並べる。
 * ★告示の前の値・推測の値をここに書かない。仮の値は人が入れた物だけで、この画面のメモリの中だけに持つ（保存しない・報酬マスタに入れない・端末・住所・記録（console・su-errors）に残さない・外部の AI へ送らない）。revPurge_ が捨てる。
 * ★告示の値がアプリに入った後（rate-versions.js の国の行が1行でもある）は、仮の値を入れる欄を出さない。
 * ★管理者（2段階認証まで済ませたログイン）だけ。門は収支の見通しと同じ revOk_()。「もしもを入れる」を押すまで、この部品も計算の部品も読まない。
 * ★見込みは、収支の見通しと同じ RevenueCalc.compute（利用した月・lagMonths:0）が分けた訪問・通所の分をそのまま使う。別の式を作らない。
 * ★読むだけ。週間計画の設定・報酬マスタ・請求の中身を変えない。新しく通信もしない。印刷しない（収支の見通しは紙に出ない）。出すのは合計だけで、氏名は出さない。
 *
 * 入居者マスタの画面の部品の名前（REV・revOk_・revToday_・revLimits_・revShareOf_・csDouitsu_・bkOf・bkRows・bkErr・roster・devGen・rmNote_・esc・$・_ymd・curView・RmLazy）を使う。
 */
(function () {
  'use strict';
  if (window.RmMoshimo) return;

  var LIBS = ['kaitei-moshimo-calc.js?v=2027-01-02', 'samebld-diff-calc.js?v=2026-12-31', 'rate-versions.js?v=2026-12-31'];
  var S = fresh(), gen = 0, lastHtml = '', bound = false;
  function fresh() { return { on: false, lib: '', first: false, raw: {} }; }   /* raw: 入力欄の文字（項目の鍵 → 文字）。メモリだけ */

  function note(where, e) { rmNote_('改定のもしも（' + where + '）', { code: e && (e.code || e.name), message: '出せませんでした' }); }   /* 渡すのは失敗の種類だけ（仮の値・金額は渡さない） */
  function lib() {
    if (S.lib === 'ok' || S.lib === 'wait') return;
    S.lib = 'wait';
    var g = gen, dg = devGen;
    function live() { return g === gen && dg === devGen && revOk_(); }
    LIBS.reduce(function (p, f) { return p.then(function () { return window.RmLazy.loadFile(f); }); }, Promise.resolve())
      .then(function () { if (live()) { S.lib = 'ok'; paint(); } }, function (e) { if (live()) { note('部品', e); S.lib = 'err'; paint(); } });
  }

  /* ── 数える ── */
  /* 今在籍の方だけ。まだ戻っていない入院は、先の月には戻っているとみなす（収支の見通しで「戻らない」を選んでいる時は、そのまま）。同一建物減算の差の見込みと同じ */
  function residents() {
    var today = revToday_(), back = REV.ui.openHosp === 'open' ? '' : window.RevenueCalc.addDays(today, 1);
    return (roster || []).filter(function (r) { return r && r.active !== false && !(_ymd(bkOf(r).admissionDate) > today); }).map(function (r) {
      var b = bkOf(r), id = String(r.id), s = REV.st && REV.st[id];
      return { key: id, careLevel: r.careLevel || b.careLevel || '', admit: _ymd(b.admissionDate), leave: _ymd(b.dischargeDate), visitShare: revShareOf_(r),
        absences: s ? s.ab.map(function (a) { return { from: a.from, to: a.to || back }; }) : [] };
    });
  }
  function sogo(r) { return r.level.indexOf('要支援') === 0; }
  function base(yms) {
    var L = revLimits_(), noLevel = {};
    var o = window.RevenueCalc.compute({ residents: residents(), start: yms[0], months: yms.length, lagMonths: 0,
      limits: L.limits, feePerUnit: L.feePerUnit, deductUnits: REV.params.deduct, cutoffDay: REV.params.cutoff });
    if (!o.ok) return null;
    var months = o.months.map(function (M) {
      var m = { ym: M.ym, visit: 0, day: 0, sogo: 0, other: 0 };
      M.rows.forEach(function (r) {
        if (!r.level) noLevel[r.key] = 1;
        if (sogo(r)) { m.sogo += r.careVisitAccrual + r.careDayAccrual + r.careOtherAccrual; return; }
        m.visit += r.careVisitAccrual; m.day += r.careDayAccrual; m.other += r.careOtherAccrual;
      });
      return m;
    });
    return { months: months, noLevel: Object.keys(noLevel).length, limits: L.fromSchedule };
  }
  function national() { var v = window.SURateVersions; return !!(v && v.NATIONAL && v.NATIONAL.length); }

  /* ── 描く ── */
  function n0(v) { return window.RevenueCalc.yen(v); }
  function sg(v) { return v === 0 ? '0' : (v > 0 ? '+' : '') + n0(v); }   /* 差は符号つき（RevenueCalc.yen は負を − で出す） */
  function p(t, cls) { return '<p class="' + (cls || 'rev-note') + '">' + esc(t) + '</p>'; }
  function td(v) { return '<td>' + esc(v) + '</td>'; }

  /* 入力欄は1回だけ作り、後は欄をそのままにして値と知らせだけを合わせる（描き直すと、Tab の移り先・打っている途中の文字・カーソルの位置が消えるため） */
  function form(C) {
    var h = '<div class="kmo-form" id="msForm" role="group" aria-label="仮の増減（％）">';
    C.ITEMS.forEach(function (it) {
      h += '<label class="kmo-row"><span class="kmo-lab">' + esc(it.label) + '</span><input type="text" inputmode="text" class="kmo-in" id="msIn_' + esc(it.key) + '" data-ms="in" data-key="' + esc(it.key) + '" value="' + esc(S.raw[it.key] == null ? '' : S.raw[it.key]) + '" placeholder="0" maxlength="6" autocomplete="off"><span class="kmo-unit">％</span>'
        + '<span class="kmo-bad" id="msBad_' + esc(it.key) + '" role="alert"></span></label>';
    });
    h += '<div class="kmo-pre">訪問介護（同じ建物の方）の見本：' + C.PRESETS.map(function (v) { return '<button type="button" class="rev-btn" data-ms="pre" data-val="' + esc(v) + '" id="msPre' + esc(-v) + '">' + esc((v < 0 ? '−' : '+') + Math.abs(v) + '%') + '</button>'; }).join('')
      + '<button type="button" class="rev-btn" data-ms="clear" id="msClear">全部0に戻す</button></div>';
    return h + '</div>';
  }
  function sync(C, P) {
    var act = document.activeElement;
    C.ITEMS.forEach(function (it) {
      var el = $('msIn_' + it.key), bad = $('msBad_' + it.key), raw = S.raw[it.key] == null ? '' : S.raw[it.key];
      if (el) { if (el !== act && el.value !== raw) el.value = raw; if (P[it.key] == null) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); }
      if (bad) { var m = P[it.key] == null ? '−' + C.MAX + '〜+' + C.MAX + ' の数で入れてください（小数は1けたまで）' : ''; if (bad.textContent !== m) bad.textContent = m; }
    });
  }
  function head(C) {
    return p(C.LABEL, 'kmo-big') + p('下の増減は、人がこの場で入れた仮の値です。告示・通知の値ではありません。保存されず、画面を閉じると消えます。報酬マスタ・週間計画・請求の中身は変わりません。')
      + p('令和9年度の改定（令和9年6月等）の新しい単位は、まだ出ていません。同じ建物の方の訪問介護・通所介護は「今の減算をやめ、基本報酬を分けて、割合に応じて下げていく区分にする」方向だけが出ています（上がるか下がるかは決まっていません）。')
      + form(C) + '<div id="msOut"></div>';
  }
  /* 部品を読めない・読んでいる・告示の値が入った時の文（欄を出さない）。ふつうの時は '' */
  function stop() {
    if (S.lib === 'err') return p('改定のもしもの部品を読めませんでした。電波・Wi-Fi を確かめてから「最新に取り直す」を押してください。');
    if (S.lib !== 'ok') return p('読み込み中…');
    if (national()) return p('告示の値がアプリに入りました。仮の値を入れる欄は止めています（仮の値では数えません・告示の値で数えます）。');
    return '';
  }

  function out(C, P) {
    var R = window.RevenueCalc, h = '';
    if (!roster || !roster.length) return p('入居者の名簿をまだ読めていません。読めると、ここに出ます。');
    if (!bkRows && !bkErr) return p('入居日・退去日を読んでいます…');
    if (C.ITEMS.some(function (it) { return P[it.key] == null; })) return p('読めない値があるため、見込みは出していません。');
    var today = revToday_(), yms = C.monthsFor(today.slice(0, 7));
    if (yms && !yms.length) return p('令和9年6月から後の12か月を過ぎたため、この節では数えません。');
    var b = yms ? base(yms) : null, c = b && C.compute({ months: b.months, pct: P, national: false });
    if (!c || !c.ok) return p('見込みを出せませんでした。「最新に取り直す」を押してください。');
    var now = csDouitsu_ ? csDouitsu_.pct : null, pre = c.rows.filter(function (x) { return !x.on; }), post = c.rows.filter(function (x) { return x.on; });
    /* 12%になった時の差を並べるのは、上の節と同じ適用期間（計算書の期限の前）に入っている月だけ。期限を過ぎた後は、もう決まっているので出さない */
    var P12 = window.SameBldDiffCalc.applyPeriod(today), inP = !!P12 && pre.length > 0 && pre.every(function (x) { return P12.apply.months.indexOf(x.ym) >= 0; });
    var sb = (inP && now != null && now < 12) ? window.SameBldDiffCalc.diff({ months: pre.map(function (x) { return { ym: x.ym, visitYen: x.by.visit.now }; }), nowPct: now, toPct: 12 }) : null;
    var preLab = pre.length ? R.ymLabel(pre[0].ym) + (pre.length > 1 ? '〜' + R.ymLabel(pre[pre.length - 1].ym) : '') : '';
    h += '<div class="rev-tw"><table class="rev-tbl vac-tbl kmo-tbl"><caption>単位は円。差のマイナスは、介護報酬が減る額です</caption><thead><tr><th scope="col">月</th><th scope="col">今の数え方の<br>見込み</th><th scope="col">差</th><th scope="col">差を入れた<br>見込み</th></tr></thead>';
    if (pre.length) {
      h += '<tbody><tr class="kmo-grp"><th scope="rowgroup" colspan="4">' + esc(preLab + '（今の減算のまま・仮の値は掛けません）') + '</th></tr>'
        + pre.map(function (x, i) { return '<tr><th scope="row">' + esc(R.ymLabel(x.ym)) + '</th>' + td(n0(x.now)) + td(sb ? '12%になった時 ' + sg(-sb.rows[i].diffYen) : '—') + td('—') + '</tr>'; }).join('') + '</tbody>';
    }
    if (post.length) {
      var aNow = Math.round(c.total.now / c.months);   /* 平均は、今と差を別々に丸め、見込みはその和（行の中で合うように） */
      h += '<tbody><tr class="kmo-grp"><th scope="rowgroup" colspan="4">' + esc(R.ymLabel(post[0].ym) + 'から後（新しい区分・' + C.LABEL + '）') + '</th></tr>'
        + post.map(function (x) { return '<tr><th scope="row">' + esc(R.ymLabel(x.ym)) + '</th>' + td(n0(x.now)) + '<td class="tot">' + esc(sg(x.diff)) + '</td>' + td(n0(x.after)) + '</tr>'; }).join('') + '</tbody>'
        + '<tfoot><tr><th scope="row">' + esc(c.months + 'か月の合計（' + C.LABEL + '）') + '</th>' + td(n0(c.total.now)) + '<td class="tot">' + esc(sg(c.total.diff)) + '</td>' + td(n0(c.total.after)) + '</tr>'
        + '<tr><th scope="row">1か月の平均</th>' + td(n0(aNow)) + '<td class="tot">' + esc(sg(c.monthlyAvg)) + '</td>' + td(n0(aNow + c.monthlyAvg)) + '</tr></tfoot>';
    }
    h += '</table></div>';
    if (post.length) {
      h += '<div class="rev-tw"><table class="rev-tbl vac-tbl kmo-tbl"><caption>' + esc('項目ごと（' + R.ymLabel(post[0].ym) + 'から後の' + c.months + 'か月・' + C.LABEL + '）') + '</caption><thead><tr><th scope="col">項目</th><th scope="col">仮の増減</th><th scope="col">今の数え方の<br>見込み</th><th scope="col">差</th></tr></thead><tbody>'
        + C.ITEMS.map(function (it) { var t = c.total.by[it.key]; return '<tr><th scope="row">' + esc(it.label) + '</th>' + td((c.pct[it.key] > 0 ? '+' : c.pct[it.key] < 0 ? '−' : '') + Math.abs(c.pct[it.key]) + '%') + td(n0(t.now)) + '<td class="tot">' + esc(sg(t.diff)) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }
    if (!c.any) h += p('増減がまだ入っていないので、差は0です。上の欄に ％ を入れるか、見本のボタンを押してください。');
    if (pre.length) h += p(sb ? preLab + 'の「12%になった時」は、同一建物減算（訪問介護）が今の ' + (now === 0 ? '「なし」' : '−' + now + '%') + ' から −12% になった時の差です。なるかどうかは、上の節とワークスケジュールの「同一建物減算の割合」で確かめます。' : preLab + 'は今の減算のままです。12%になった時の差は、上の「同一建物減算（訪問介護）が12%になった時の差の見込み」の節で見られます。');
    h += p('入っていない物：' + C.NOT_IN.join('・') + '（収支の見通しが数えていないため）');
    if (b.noLevel) h += p('介護度の分からない方 ' + b.noLevel + '名は0円で数えています');
    if (!bkRows) h += p('入居日・退去日を読めなかったため、退去の予定を数えていません');
    if (!b.limits) h += p('週間計画の限度額を読めなかったため、全国の既定の限度額で数えています');
    if (REV.csMsg) h += p('週間計画を読み直せなかったため、前に読んだ予定で数えています。');
    h += p('今在籍の方だけで数えています（これから入居する方と、見通しに自動で入れた予定・足した予定は入れていません）。' + (REV.ui.openHosp === 'open' ? '入院中の方は、戻らないとみなしています' : '入院中の方は、先の月には戻っているとみなしています'));
    h += p('収支の見通しと同じ数え方の概算です（限度額−差し引く単位×1単位の円を、訪問と通所に分けた額）。改定の月は、一次資料の「令和9年6月等」を6月として数えています。');
    return h + p('告示が出て、告示の値がアプリに入った後は、仮の値を入れる欄は出なくなります。');
  }

  var busy = false, again = false;
  function paint() {
    if (curView !== 'rev') return;
    var box = $('revMs'); if (!box) return;
    if (!revOk_()) { box.textContent = ''; lastHtml = ''; return; }
    if (!S.on) return;
    if (REV.ptrDown) { REV.mainPending = true; return; }   /* 押している間は差し替えない */
    if (busy) { again = true; return; }   /* 欄を作り直す途中に、消える欄の確定が届いた時（値は act が持った）。済んだ後でもう一度合わせる */
    busy = true;
    try {
      var H2 = '<h2 id="revMsH" tabindex="-1">改定のもしも（令和9年6月から後の介護報酬の見込み）</h2>', st = stop(), C = window.KaiteiMoshimoCalc;
      if (st) { if (lastHtml !== st || !box.querySelector('#revMsH')) { box.innerHTML = H2 + st; lastHtml = st; } }
      else {
        if (!box.querySelector('#msOut')) { box.innerHTML = H2 + head(C); lastHtml = ''; }
        var P = {}, o;
        C.ITEMS.forEach(function (it) { P[it.key] = C.normPct(S.raw[it.key]); });
        sync(C, P);
        try { o = out(C, P); } catch (e) { note('描く', e); o = p('見込みを出せませんでした。「最新に取り直す」を押してください。'); }
        var ob = $('msOut');
        if (ob && o !== lastHtml) { ob.innerHTML = o; lastHtml = o; }
      }
      if (S.first) { S.first = false; var a = document.activeElement; if ((!a || a === document.body || box.contains(a)) && $('revMsH')) $('revMsH').focus(); }
    } catch (e) { note('描く', e); }
    busy = false;
    if (again) { again = false; paint(); }
  }
  function purge() { gen++; S = fresh(); lastHtml = ''; var b = $('revMs'); if (b) b.textContent = ''; }

  /* 入力と見本のボタン（1回だけ付ける・CSP のため直書きの onchange は使わない）。値はメモリに置くだけ */
  function act(kind, t) {
    if (!S.on || !revOk_() || curView !== 'rev') return;
    var C = window.KaiteiMoshimoCalc; if (!C) return;
    if (kind === 'in') { var k = t.getAttribute('data-key'); if (C.ITEMS.some(function (it) { return it.key === k; })) S.raw[k] = String(t.value == null ? '' : t.value).slice(0, 6); }
    else if (kind === 'pre') { var v = Number(t.getAttribute('data-val')); if (C.PRESETS.indexOf(v) >= 0) S.raw.visit = String(v); }
    else if (kind === 'clear') S.raw = {};
    else return;
    paint();
  }
  function bind() {
    if (bound) return;
    var box = $('rosterBox'); if (!box || !box.addEventListener) return;
    bound = true;
    function pick(e) { var t = e.target; while (t && t !== box) { if (t.getAttribute && t.getAttribute('data-ms')) return t; t = t.parentNode; } return null; }
    box.addEventListener('change', function (e) { var t = pick(e); if (t && t.getAttribute('data-ms') === 'in') act('in', t); });
    box.addEventListener('click', function (e) { var t = pick(e), k = t && t.getAttribute('data-ms'); if (k === 'pre' || k === 'clear') act(k, t); });
  }

  window.RmMoshimo = {
    /* 「もしもを入れる」を押した時 */
    open: function () { if (!revOk_()) return; S.on = true; S.first = true; if (S.lib === 'err') S.lib = ''; bind(); lib(); paint(); },
    /* 収支の見通しを描き直した時（force＝「最新に取り直す」） */
    show: function (force) { if (!S.on || !revOk_()) return; if (force && S.lib === 'err') { S.lib = ''; lib(); } paint(); },
    purge: purge,
    act: act   /* 試験用の入口（入力・見本・戻す）。門は中で確かめる */
  };
})();
