/* シフト作成の部品の並びの確かめ（2026-12-07）。build.sh が shift-app-sync.js・shift-app-print.js・shift-app-grid.js の先頭に入れる
 * （「['symbols','sync']」を、その部品より前に読み終えているはずの部品の名前の並びに置き換える）。
 * 画面のスクリプトは機能ごとの部品（記号・同期・印刷・勤務表）に分かれ、1本ずつ別に動く。前の部品が読めなかった・途中で止まったまま
 * 次の部品が動くと、保存・同期の守り（editlock・synccore）抜きで画面が動きうるので、前の部品が最後まで動いた印がそろわない時は
 * 画面の上に職員向けの1文を出し、ここで止める（保存・同期は始めない）。印は組み立ての印（build.sh の BUILD_ID・"22e8f4cce12a" を置き換える）で、
 * 違う組み立ての部品（古い控えとの混ざり）もそろっていないとみなす。そろっていれば何もしない。
 * そろわない時は1回だけ自動で読み込み直す（下の説明）。 */
(function () {
  var need = ['symbols','sync'];
  var have = window.ShiftAppParts || {};
  for (var i = 0; i < need.length; i++) {
    if (have[need[i]] === '22e8f4cce12a') continue;
    var MSG = '画面の部品を読み込めませんでした。通信状況を確かめてから、ページを読み込み直してください。';
    try {
      if (!document.getElementById('shiftParseMissing') && !document.getElementById('shiftPartsMissing')) {
        var box = document.createElement('div');
        box.id = 'shiftPartsMissing';
        box.setAttribute('role', 'alert');
        box.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#c0392b;color:#fff;padding:12px 16px;font-size:16px;line-height:1.5';
        box.textContent = MSG;
        (document.body || document.documentElement).appendChild(box);
      }
    } catch (e) { /* 出せなくても下で止める */ }
    /* 1回だけ自動で読み込み直す（2026-12-16・TH-su/care-tools-reports#22）。開いたままのタブや戻したタブが前の配信の画面を
     * 端末の控えから出し、控えに無い部品だけを公開中の新しい版で読むと、組み立ての印が食い違ってここで止まる。読み込み直せば
     * 画面と部品が同じ版にそろうので、職員の手を待たずに1回だけ読み込み直す（同じタブで5分に1回まで・タブの控え sessionStorage に
     * 時刻だけを置く・控えが使えない端末では今までどおり知らせるだけ）。止める（throw）のは今までどおり＝混ざった部品のまま画面を動かさない。
     * この止めは今までどおり不具合の報告にも残る（Chrome は先に付けたエラーの見張りから順に呼ぶので、ここから報告を止められないため）。 */
    var err = new Error(MSG), again = false;
    try {
      var RK = 'shift_parts_reload_at', now = Date.now(), last = Number(sessionStorage.getItem(RK)) || 0;
      if (!(last && now >= last && now - last < 300000)) {
        sessionStorage.setItem(RK, String(now));
        again = sessionStorage.getItem(RK) === String(now);
      }
    } catch (e) { again = false; }
    if (again) {
      try { setTimeout(function () { location.reload(); }, 0); } catch (e) { /* 読み込み直せなくても下で止める */ }
    }
    throw err;
  }
})();
/* ===== src/logic/printfit.js ===== */
/* printfit.js — 印刷倍率の実寸検算（純粋関数・DOM非依存）
 *
 * 背景（2026-07-24）: applyPrintFit は「表の高さ × 倍率」という【計算値】で用紙に収まるか判断していた。
 * ところが CSS zoom は行高や文字metricsを行ごとに丸めるため、実際の描画高は計算値と一致しない。
 * 実測（31名＝93区分行）では実描画が計算値より 46px 大きくなり、A3横の印字域を 35px 超過して
 * 最終行が2枚目へ送られた（10〜25名では ±26px 以内に収まり顕在化しない）。
 * 対策として「計算で決め打たず、実際に測って収まるまで縮める」閉ループをここへ純粋関数として置く。
 * DOM を触る部分（zoom を当てて測る）は呼び出し側が measureAt として渡す。
 */
(function () {
  'use strict';

  /* 収まるまで倍率を下げる。
   *   zoom      : 計算で求めた初期倍率
   *   measureAt : function(z) → その倍率での【実描画高】を返す（呼び出し側がDOMで実測する）
   *   availH    : 用紙の印字可能高（px）
   *   maxIter   : 反復上限（既定8）。到達しても必ず停止する＝印刷が固まらない
   *   minZoom   : この倍率より下へは絶対に縮めない床（任意）。省略時は床なし＝従来動作
   * 返り値 { zoom, iterations, fits, floored }
   *
   * 収束の考え方: 超過している時は「余地÷実測高」を掛けて一度で必要な倍率まで落とす（比例補正）。
   * 丸めで再超過しうるので 0.995 を掛けて安全側に置く。比例補正が効かない（縮まない/不正値）場合は
   * 必ず縮む固定刻み(0.99倍)へ退避する＝どんな measureAt でも有限回で必ず終わる。
   *
   * ★床(minZoom)の意味（2026-08-13 追加）: このループは「zoom後の丸め誤差（実測で数%）」を
   * 吸収するためのもので、倍率を何十分の一にするための仕組みではない。ところが measureAt が
   * 倍率に反応しないブラウザ（getBoundingClientRect が zoom を反映しない旧仕様の実装）では
   * 毎回「まだ超過している」と判定され、上限8回ぶん縮み続けて倍率が約1/60まで潰れた
   * （Windows Chrome・A3横が用紙左上の小さな塊になる事故）。床を渡せば、測り方が壊れていても
   * 被害は「床までの縮小」で頭打ちになる。 */
  function shrinkZoomToFit(zoom, measureAt, availH, maxIter, minZoom) {
    var lim = (typeof maxIter === 'number' && maxIter > 0) ? maxIter : 8;
    var z = (typeof zoom === 'number' && isFinite(zoom) && zoom > 0) ? zoom : 1;
    var floor = (typeof minZoom === 'number' && isFinite(minZoom) && minZoom > 0 && minZoom < z) ? minZoom : 0;
    var n = 0;
    var floored = false;
    var h = measureAt(z);
    while (typeof h === 'number' && isFinite(h) && h > availH && n < lim) {
      var next = z * (availH / h) * 0.995;
      /* 比例補正が縮まない・不正値になる場合は固定刻みへ（無限ループと発散の両方を封じる） */
      if (!(next > 0) || !(next < z)) next = z * 0.99;
      if (next < floor) { next = floor; floored = true; }
      if (!(next < z)) break;          /* 床に到達＝これ以上は縮めない（同値で回り続けない） */
      z = next;
      n++;
      h = measureAt(z);
    }
    return {
      zoom: z, iterations: n,
      fits: !(typeof h === 'number' && isFinite(h) && h > availH),
      floored: floored
    };
  }

  var api = { shrinkZoomToFit: shrinkZoomToFit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftPrintFit = api;
})();
/* ===== src/ui/official.js ===== */
/* official.js — 行政提出ビュー（様式1転記用・CSV出力・行政保管用指標） */
(function () {
  'use strict';
  var TC = window.ShiftTimecalc;
  var AG = window.ShiftAggregate;
  var Store = window.ShiftStore;

  /* 氏名が「派遣」だけの仮の行（grid.js の isPlaceholderStaff）は、行政提出の表（様式1）と特定事業所加算の数に出さない・数えない
   * （実在しない人の時間を行政へ出す書類に載せない・代表者の決定 2026-12-21「外す」） */
  function isPlaceholder(st) {
    var G = window.ShiftGrid;
    return !!(G && G.isPlaceholderStaff && G.isPlaceholderStaff(st));
  }

  var Official = {
    app: null,
    init: function (app) {
      this.app = app;
      var self = this;
      document.getElementById('offLayer').addEventListener('change', function () { self.render(); });
      document.getElementById('offDivision').addEventListener('change', function () { self.render(); });
      /* 日のマス（記号／時間）と期間（4週／暦月）は端末ごとに覚える（UI の状態だけ・既知の値だけを戻す） */
      [['offCellMode', 'offCellMode', { symbol: 1, hours: 1 }], ['offPeriod', 'offPeriod', { weeks4: 1, month: 1 }]].forEach(function (c) {
        var el = document.getElementById(c[0]);
        if (!el) return;
        try { var saved = Store.getLocal(c[1], null); if (typeof saved === 'string' && c[2][saved]) el.value = saved; } catch (e) {}
        el.addEventListener('change', function () { try { Store.setLocal(c[1], el.value); } catch (e) {} self.render(); });
      });
      document.getElementById('offCSV').addEventListener('click', function () { self.downloadCSV(); });
      document.getElementById('offPrint').addEventListener('click', function () { self.app.print(); });
      document.getElementById('offFromActual').addEventListener('click', function () { self.seedFromActual(); });
      var tk = document.getElementById('offTokutei');
      if (tk) tk.addEventListener('click', function () { self.tokuteiCheck(); });
    },

    /* ── 特定事業所加算（Ⅰ）の人の要件（訪問介護・2026-10-16 本人選択）──
     * 押した時だけ、前年度の4月から表示中の月までの勤務表を読んで数える（AG.tokuteiMonth / tokuteiPeriod）。
     * 読むだけ: サーバーの応答は端末に保存せず、版の印（rev）も進めない（Store.api を直接呼ぶ・pullAll は通らない）。
     * 起動時に取る窓（前月・当月・翌月）の月は端末の内容（未送信の編集を含む）を使う。
     * 版は「実績があれば実績、無ければ予定」（本人選択）。名簿はその月の確定した名簿、無ければ今のマスタ（monthRoster と同じ決まり）。
     * 画面だけに出す（氏名を含むため印刷しない）。 */
    _tkGen: 0,
    tokuteiCheck: function () {
      var app = this.app, self = this;
      var out = document.getElementById('offTokuteiOut');
      var btn = document.getElementById('offTokutei');
      if (!out) return;
      var gen = ++this._tkGen, ym = app.ym;
      if (app.fieldGuard && app.fieldGuard('tokutei')) return;   /* 現場端末では過去の月をまとめて読まない */
      var W = AG.tokuteiWindows(ym);
      var months = W.months;
      var need = [];
      months.forEach(function (m) { if (!app.inSyncWindow_(m)) need.push('sched:' + m + ':plan', 'sched:' + m + ':actual'); });
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (btn) btn.disabled = true;
      out.innerHTML = '<div class="panel"><p class="muted">勤務表を読んでいます（' + months.length + 'か月分）…</p></div>';
      var got = (need.length && cfg && cfg.url)
        ? Store.api({ action: 'pull', keys: need }).then(function (res) { return { entries: (res && res.entries) || {} }; },
                                                        function (e) { return { failed: String(e && e.message ? e.message : e) }; })
        : Promise.resolve({ entries: null, nosync: !(cfg && cfg.url) });
      got.then(function (r) {
        if (gen !== self._tkGen || ym !== app.ym) return;   /* 待つ間に月を変えた・押し直した＝古い結果は捨てる */
        if (btn) btn.disabled = false;
        try { out.innerHTML = self.tokuteiHtml_(ym, W, months, r); }
        catch (e) {
          /* 中の例外の文（英語のことがある）は画面に出さず記録に残し、職員向けの1文だけを出す（2026-12-05 本人指示） */
          try { if (window.SUErrors) window.SUErrors.note('特定事業所加算の人の要件', String(e && e.message || e), 'tokuteiHtml_'); } catch (eN) { /* 記録できなくても下の文は出す */ }
          out.innerHTML = '<div class="panel"><p class="muted">数えられませんでした。ページを読み込み直してから、もう一度押してください。</p></div>';
        }
      });
    },
    tokuteiSched_: function (m, layer, r) {
      var key = 'sched:' + m + ':' + layer, src = '', v = null;
      if (this.app.inSyncWindow_(m)) { v = Store.get(key, null); src = '端末'; }
      else if (r.entries && r.entries[key] && r.entries[key].data) { v = r.entries[key].data; src = 'サーバー'; }
      else if (!r.entries) { v = Store.get(key, null); src = v ? '端末（参考）' : ''; }   /* 読めなかった時は端末に残る分だけ */
      if (!v || typeof v !== 'object') return null;
      var cells = v.cells || {}, n = 0;
      for (var sid in cells) { for (var d in cells[sid]) { if (cells[sid][d]) { n++; break; } } if (n) break; }
      var subs = v.subCells || {};
      if (!n) { for (var s2 in subs) { for (var dv in subs[s2]) { for (var d2 in subs[s2][dv]) { if (subs[s2][dv][d2]) { n++; break; } } } if (n) break; } }
      return { sched: { cells: cells, subCells: subs, meta: v.meta || {} }, has: n > 0, src: src };
    },
    tokuteiMonth_: function (m, r) {
      var app = this.app;
      var plan = this.tokuteiSched_(m, 'plan', r), act = this.tokuteiSched_(m, 'actual', r);
      var use = (act && act.has) ? act : ((plan && plan.has) ? plan : null);
      if (!use) return null;
      var snap = plan && plan.sched.meta && plan.sched.meta.staffSnap;
      var roster = (snap && snap.length) ? snap : app.staff;
      var y = +m.slice(0, 4), mo = +m.slice(5, 7), days = new Date(y, mo, 0).getDate();
      var list = [], results = {};
      for (var i = 0; i < roster.length; i++) {
        var st = roster[i];
        if (!app.isVisibleInMonth(st, m)) continue;
        if (isPlaceholder(st)) continue;   /* 仮の行は割合の分母にも入れない */
        list.push(st);
        results[st.id] = app.computeFor(st, use.sched, days);
      }
      /* 起算日は昔からの事実＝確定した名簿に無くても今のマスタの値を使う */
      var tm = AG.tokuteiMonth(list, results, app.settings, m, function (st) {
        var ms = app.masterStaffById_(st.id);
        return (ms && ms.careExpSince) || st.careExpSince || '';
      });
      tm.layer = (use === act) ? '実績' : '予定';
      tm.src = use.src;
      tm.nameOf = {};
      for (var j = 0; j < list.length; j++) tm.nameOf[list[j].id] = { name: list[j].name, quals: (list[j].qualifications || []).join('・'), exp: (app.masterStaffById_(list[j].id) || {}).careExpSince || list[j].careExpSince || '' };
      return tm;
    },
    tokuteiHtml_: function (ym, W, months, r) {
      var self = this, byM = {};
      months.forEach(function (m) { byM[m] = self.tokuteiMonth_(m, r); });
      var label = function (m) { return +m.slice(0, 4) + '年' + (+m.slice(5, 7)) + '月'; };
      var pick = function (list) { return list.map(function (m) { return byM[m]; }).filter(Boolean); };
      var pctTd = function (p, base) {
        if (p === null) return '<td>—</td>';
        return '<td' + (p < base ? ' style="color:#b00020;font-weight:bold"' : '') + '>' + p + '%</td>';
      };
      var h = '<div class="panel"><h2>特定事業所加算（Ⅰ）の人の要件（訪問介護・' + label(ym) + ' 時点）</h2>';
      if (r.failed) h += '<p style="color:#b00020">サーバーから過去の月を読めませんでした（' + ShiftEsc.esc(r.failed === 'login' ? 'ログインが切れています。ログインし直してから、もう一度押してください' : (Store.staffNetMsgOnce_ ? Store.staffNetMsgOnce_(r.failed) : r.failed)) + '）。この端末に残っている月だけで数えています（参考）。</p>';
      else if (r.nosync) h += '<p class="muted">同期が設定されていないため、この端末に残っている月だけで数えています（参考）。</p>';
      /* 期間の表 */
      var periods = [
        ['前年度（' + label(W.prevFy[0]) + '〜' + label(W.prevFy[W.prevFy.length - 1]) + '）', W.prevFy],
        ['今年度（' + label(W.curFy[0] || ym) + '〜' + label(ym) + '・3月を除く）', W.curFy],
        ['直近3月（' + label(W.last3[0]) + '〜' + label(W.last3[2]) + '）', W.last3]
      ];
      h += '<h3>(5) 介護福祉士等の割合（常勤換算・1月あたりの平均）</h3>';
      h += '<table class="plain" style="max-width:980px"><tr><th>期間</th><th>勤務表のある月</th><th>訪問介護員等</th><th>介護福祉士</th><th>割合（30%以上）</th>' +
        '<th>介護福祉士・実務者研修・看護師</th><th>割合（50%以上）</th><th>参考: 准看護師も含めた割合</th><th>判定</th></tr>';
      periods.forEach(function (pr) {
        var ms = pick(pr[1]), P = AG.tokuteiPeriod(ms);
        var judge = !P.n ? '勤務表なし' : (P.ok5 ? '満たす' : '<b style="color:#b00020">届いていません</b>');
        /* 期間の月が欠けている・サーバーを読めなかった時は、判定を参考に落とす（欠けた月のある数字で言い切らない） */
        if (P.n && (P.n < pr[1].length || r.failed || r.nosync)) judge += '（参考: ' + P.n + '/' + pr[1].length + 'か月' + (r.failed || r.nosync ? '・端末の分だけ' : '') + '）';
        h += '<tr><th>' + ShiftEsc.esc(pr[0]) + '</th><td>' + P.n + ' / ' + pr[1].length + 'か月</td><td>' + (P.n ? P.den : '—') + '</td><td>' + (P.n ? P.kf : '—') + '</td>' +
          pctTd(P.kfPct, 30) + '<td>' + (P.n ? P.g50 : '—') + '</td>' + pctTd(P.g50Pct, 50) + '<td>' + (P.g50jPct === null ? '—' : P.g50jPct + '%') + '</td><td>' + judge + '</td></tr>';
      });
      h += '</table>';
      var prevN = pick(W.prevFy).length;
      if (prevN < 6) h += '<p class="muted">前年度の勤務表がこのアプリに ' + prevN + 'か月分しかありません。前年度の実績が6月に満たない時は前年度の実績では届出できず、届出の月の前3月の平均で確かめ、その後も直近3月の割合を毎月記録して維持します。</p>';
      /* 月ごとの表 */
      h += '<details><summary>月ごとの数字</summary><table class="plain" style="max-width:980px"><tr><th>月</th><th>数えた版</th><th>読んだ先</th><th>人数</th><th>訪問介護員等</th><th>介護福祉士</th><th>割合</th><th>介福・実務者・看護師</th><th>割合</th><th>サービス提供責任者 要件を満たす人</th></tr>';
      months.forEach(function (m) {
        var t = byM[m];
        if (!t) { h += '<tr><th>' + label(m) + '</th><td colspan="9" class="muted">勤務表なし</td></tr>'; return; }
        h += '<tr><th>' + label(m) + '</th><td>' + t.layer + '</td><td>' + ShiftEsc.esc(t.src) + '</td><td>' + t.persons + '人</td><td>' + t.den.fte + '</td><td>' + t.kf.fte + '</td>' +
          pctTd(AG.tokuteiPeriod([t]).kfPct, 30) + '<td>' + t.g50.fte + '</td>' + pctTd(AG.tokuteiPeriod([t]).g50Pct, 50) +
          '<td>' + (t.svc.length ? t.svcOk + ' / ' + t.svc.length + '人' : '登録なし') + '</td></tr>';
      });
      h += '</table></details>';
      /* (6) サービス提供責任者（表示中の月） */
      var cur = byM[ym];
      h += '<h3>(6) サービス提供責任者（' + label(ym) + '・' + (cur ? ShiftEsc.esc(cur.asOf) : '') + ' 時点の実務経験）</h3>';
      if (!cur) h += '<p class="muted">この月の勤務表がありません。</p>';
      else if (!cur.svc.length) h += '<p style="color:#b00020">この月に訪問の勤務があるサービス提供責任者がいません（職員マスタの「サービス提供責任者」の印を確かめてください）。</p>';
      else {
        h += '<table class="plain" style="max-width:980px"><tr><th>氏名</th><th>資格</th><th>実務経験の起算日</th><th>満年数</th><th>必要な年数</th><th>常勤（A・B）</th><th>判定</th></tr>';
        cur.svc.forEach(function (c) {
          var nm = cur.nameOf[c.sid] || { name: c.sid, quals: '', exp: '' };
          h += '<tr><td>' + ShiftEsc.esc(nm.name) + '</td><td>' + ShiftEsc.esc(nm.quals) + '</td><td>' + ShiftEsc.esc(nm.exp || '未入力') + '</td><td>' + (c.years >= 0 ? c.years + '年' : '—') + '</td><td>' + (c.need ? c.need + '年' : '—') + '</td>' +
            '<td>' + (c.fullTime ? 'はい' : 'いいえ') + '</td><td>' + (c.ok ? '満たす' : '<b style="color:#b00020">' + ShiftEsc.esc(c.reason) + '</b>') + (c.noWork ? '<br><span class="muted">この月は訪問の勤務がありません</span>' : '') + '</td></tr>';
        });
        h += '</table>';
        h += '<p class="muted">常勤のサービス提供責任者は ' + cur.svcFull + '人です。利用者の数（前3月の平均）が40人を超えてサービス提供責任者を2人以上置く事業所は、常勤のサービス提供責任者が2人以上必要です。利用者の数はこの画面では数えていません。</p>';
      }
      h += '<p class="muted">※数え方: 訪問の勤務（1〜28日）を常勤の時間（4週 ' + ShiftEsc.esc(this.app.settings.fteBaseHours) + 'h）で割った常勤換算（勤務形態 A で主区分が訪問の職員は1人、ほかは1人あたり常勤の時間が上限）。資格者の換算は小数点第2位以下切り捨て、総数は割合を甘く見せないよう切り捨てません（県の様式は両方を切り捨てるため、境目では様式の値と少し違うことがあります）。' +
        '常勤（A・B）の休暇は勤務とみなし、非常勤の休暇は含めません。分母はサービス提供責任者を含む訪問介護員等の全員。看護師は1級課程修了者として50%の側に数えます。准看護師は県の計算様式の注記だけが根拠のため参考の列に分けました。' +
        '資格は今の職員マスタ（確定した月はその時点の名簿）で数えています（決まりは各月の前月の末日時点）。勤務形態が未設定の職員は非常勤として数えています。介護職員基礎研修・1級課程は資格の選択肢に無いため数えていません（少なく出ます）。今の職員マスタで休職中の職員は、確定した名簿の無い月では数えていません。表示中の月も今年度の平均に入ります。重度者等の割合（要件の(7)）はこの画面では数えていません。</p>';
      h += '</div>';
      return h;
    },

    /* 実績レイヤを行政提出用レイヤに複製（行政提出は実績に紐づく） */
    seedFromActual: function () {
      var app = this.app, self = this;
      if (app.leaseGuard()) return;
      if (app.lockGuard()) return;   /* ロック中の月は行政提出用を書き換えない */
      var actual = app.getSched('actual');
      var n = 0;
      for (var sid in actual.cells) {
        var c = actual.cells[sid];
        for (var k in c) { if (c[k] !== '') { n++; break; } }
      }
      if (n === 0) {
        app.confirmInfo('実績から取込', '実績レイヤが未入力です。先にシフト表（実績）で実際の勤務を記録してください。');
        return;
      }
      app.confirm('実績から取込',
        '実績レイヤ（' + n + '名分）を行政提出用レイヤに複製します。\n行政提出用レイヤの現在の内容は上書きされます。よろしいですか？',
        function () {
          var copy = JSON.parse(JSON.stringify(actual));
          copy.meta = { basedOn: 'actual', copiedAt: new Date().toISOString() };
          app.saveSched('official', copy);
          document.getElementById('offLayer').value = 'official';
          self.render();
          app.confirmInfo('実績から取込', '行政提出用レイヤに実績を複製しました。必要に応じてシフト表（行政提出用レイヤ）で微調整できます。');
        });
    },

    /* 表示の切り替え（2026-10-16 本人選択）。端末ごとに覚える（UI の状態だけ・既知の値だけ） */
    cellMode: function () { var v = document.getElementById('offCellMode'); return (v && v.value === 'hours') ? 'hours' : 'symbol'; },
    periodMode: function () { var v = document.getElementById('offPeriod'); return (v && v.value === 'month') ? 'month' : 'weeks4'; },

    buildData: function () {
      var app = this.app;
      var layer = document.getElementById('offLayer').value;
      var division = document.getElementById('offDivision').value;
      var cellMode = this.cellMode(), period = this.periodMode();
      var sched = app.getSched(layer);
      var days = app.days;
      var weekStart = app.settings.weekStartDow;
      var firstDow = new Date(app.year, app.month - 1, 1).getDay();
      var offset = (firstDow - weekStart + 7) % 7;
      var rows = [];
      var resultsMap = {};
      var phDays = 0;   /* 表に入れなかった仮の行（派遣）の、この区分の勤務の日数 */
      var staff = app.sortBy('officialOrder', app.monthRoster());  /* 月(plan)基準の名簿を officialOrder 順で（行政提出は予定/実績/行政のみ＝編集用タブ非考慮） */
      var symVals = [];
      for (var i = 0; i < staff.length; i++) {
        var st = staff[i];
        if (!app.isVisibleInMonth(st, app.ym)) continue;
        if (isPlaceholder(st)) {
          /* 仮の行は行にも、常勤換算・資格の割合（resultsMap を読む集計）にも出さない。この区分の勤務が入っていた日数だけ数えて、画面で知らせる（黙って外さない・反証レビュー） */
          var phRes = app.computeFor(st, sched);
          for (var pd = 1; pd <= days; pd++) { if (phRes.perDay[pd] && (phRes.perDay[pd].divMin[division] || 0) > 0) phDays++; }
          continue;
        }
        var res = app.computeFor(st, sched);
        resultsMap[st.id] = res;
        var divMinTotal = res.totals.divMin[division] || 0;
        if (divMinTotal === 0 && (st.mainDivision || '施設') !== division) continue;
        /* 週別実働(対象区分のみ) */
        var weekMin = {};
        for (var d = 1; d <= days; d++) {
          var wk = Math.floor((d - 1 + offset) / 7) + 1;
          var dm = res.perDay[d].divMin[division] || 0;
          weekMin[wk] = (weekMin[wk] || 0) + dm;
        }
        var cells = [], hourCells = [];
        var isMainDiv = (st.mainDivision || '施設') === division;
        for (var d2 = 1; d2 <= days; d2++) {
          /* 様式1転記用: 選択事業所での勤務のみ表示（主区分外の職員は応援行の値） */
          var cv = isMainDiv ? ((sched.cells[st.id] || {})[String(d2)] || '') : subVal(sched, st.id, division, d2);
          /* タイミー枠の人数の数字は勤務の記号ではない＝様式1 の勤務の欄・記号の表に出さない（反証レビュー 2026-12-04・仮置き） */
          if (cv && AG.isTimeeStaff && AG.timeeCountsRow && AG.isTimeeStaff(st) && AG.timeeCountsRow(st, division, isMainDiv) && AG.timeeCount(cv) !== null) cv = '';
          cells.push(cv);
          if (cv) symVals.push(cv);
        }
        /* 合計・週平均・時間のマス・ほかの区分（様式1 の (8)〜(11)・AG.form1Row） */
        var fr = AG.form1Row(res, division, period, days);
        var hourCells = fr.hourCells, totalMin = fr.totalMin, weekAvgH = fr.weekAvgH;
        /* 職種・兼務状況の書き足しは、確定した名簿に項目があればその値、無ければ今のマスタの値
         * （この項目ができる前に確定した月でも出るように・反証レビュー指摘。名簿にある値は過去の月の値として残す） */
        var mst = app.masterStaffById_ ? app.masterStaffById_(st.id) : null;
        var pickF = function (k) { return Object.prototype.hasOwnProperty.call(st, k) ? st[k] : (mst ? mst[k] : undefined); };
        var stF = { jobTitle: pickF('jobTitle'), kenmuNote: pickF('kenmuNote'), serviceManager: st.serviceManager, shortTime: st.shortTime };
        var kenmu = AG.form1Kenmu(fr.otherDivs.map(officeName), stF);
        var job = AG.form1Job(stF, division);
        rows.push({
          sid: st.id,
          name: st.name,
          svcMgr: !!st.serviceManager,
          job: job,
          quals: (st.qualifications || []).join('・'),
          /* 勤務形態は職員マスタの A〜D（様式1）を優先。未設定の職員は今までの表示のまま（2026-10-16） */
          employment: AG.workFormOf(st) || st.employment || (st.rules && st.rules.monthlyTarget ? '非常勤' : '常勤'),
          form: AG.workFormOf(st),
          cells: cells,
          hourCells: hourCells,
          weekMin: weekMin,
          min28: res.totals.divMin28[division] || 0,
          totalMin: totalMin,
          weekAvgH: weekAvgH,
          kenmu: kenmu,
          fte: 0
        });
      }
      /* 常勤換算は標準様式1 の数え方（AG.fteStdByDivision・2026-10-16）。A は実人数で1人、ほかは時間で換算（行の値は参考の2桁）。
       * 計算の基準は週（様式は計算欄の基準を別に選ぶ形＝4週・暦月の切り替えでは変えない） */
      var std = AG.fteStdByDivision(app.monthRoster(), resultsMap, app.settings)[division] || { full: 0, convMin: 0, weekAvgH: 0, conv: 0, total: 0, rows: {}, warns: [] };
      var baseH = app.settings.fteBaseHours > 0 ? app.settings.fteBaseHours : 0;
      for (var ri = 0; ri < rows.length; ri++) {
        var sr = std.rows[rows[ri].sid];
        rows[ri].fte = !sr ? 0 : (sr.kind === 'full' ? 1 : (baseH ? Math.round(sr.convMin / 60 / baseH * 100) / 100 : 0));
      }
      /* 様式1 の (13) 人員基準の確認: 勤務形態 A〜D（と未設定）ごとの人数・勤務時間の合計・週平均・常勤換算の対象時間・常勤（実人数） */
      var formSum = {}, FORM_KEYS = ['A', 'B', 'C', 'D', ''];
      FORM_KEYS.forEach(function (k) { formSum[k] = { n: 0, totalMin: 0, convMin: 0, full: 0 }; });
      for (var fi = 0; fi < rows.length; fi++) {
        var fsr = std.rows[rows[fi].sid], fk = rows[fi].form || '';
        formSum[fk].n++; formSum[fk].totalMin += rows[fi].totalMin;
        if (fsr) { if (fsr.kind === 'full') formSum[fk].full++; else formSum[fk].convMin += fsr.convMin; }
      }
      /* 行政保管用の指標（選択区分の実働ベース） */
      var kaifukuPct = AG.qualPctByDivision(app.monthRoster(), resultsMap, division, ['介護福祉士']);
      var kaifukuJitsumuPct = AG.qualPctByDivision(app.monthRoster(), resultsMap, division, ['介護福祉士', '実務者研修']);
      var nameOf = {};
      for (var ni = 0; ni < rows.length; ni++) nameOf[rows[ni].sid] = rows[ni].name;
      /* 確定（ロック）した月は、その時点の名簿で数える（過去の月はマスタの変更に追従しない）。
       * マスタの勤務形態・短時間勤務制度がこの月の名簿と違う職員の数を知らせる（反証レビュー指摘・2026-10-16） */
      var snapDiff = 0;
      for (var mi = 0; mi < rows.length; mi++) {
        var ms = app.findStaff ? app.findStaff(rows[mi].sid) : null, rs = staff.filter(function (x) { return x.id === rows[mi].sid; })[0];
        if (ms && rs && ms !== rs && (((ms.workForm || '') !== (rs.workForm || '')) || (!!ms.shortTime !== !!rs.shortTime))) snapDiff++;
      }
      var warns = [];
      for (var wi = 0; wi < std.warns.length; wi++) if (nameOf[std.warns[wi].sid] !== undefined) warns.push(nameOf[std.warns[wi].sid] + '：' + std.warns[wi].msg);
      var symTable = AG.symbolTable(symVals, app.symbols, app.settings);
      /* 様式1 の (12) サービス提供責任者の配置基準（訪問だけ）。前3か月の利用者数は設定（settings.svcUsers[月]）に手で入れる。
       * 勤務表の控え（plan.meta）に置くと、編集用の確定・元に戻す・同期の空判定で消えるため（反証レビュー指摘） */
      var svcUsers = null;
      if (division === '訪問') {
        var all = app.settings && app.settings.svcUsers, pm = all && typeof all === 'object' ? all[app.ym] : null;
        svcUsers = (pm && typeof pm === 'object') ? pm : {};
      }
      var svcCount = 0, svcFull = 0;
      for (var si = 0; si < rows.length; si++) if (rows[si].svcMgr) { svcCount++; if (rows[si].form === 'A' || rows[si].form === 'B') svcFull++; }
      return { rows: rows, days: days, division: division, layer: layer, cellMode: cellMode, period: period,
        kaifukuPct: kaifukuPct, kaifukuJitsumuPct: kaifukuJitsumuPct, std: std, warns: warns, snapDiff: snapDiff,
        formSum: formSum, symTable: symTable, svcUsers: svcUsers, svcCount: svcCount, svcFull: svcFull, phDays: phDays };
    },

    /* 前3か月（表示中の月の前の3か月）の 'YYYY-MM' */
    prev3_: function () { return AG.prev3(this.app.ym); },

    /* 利用者数の保存（様式1 の (12)）。設定の settings.svcUsers['YYYY-MM'] にだけ書く＝勤務表には触れない。
     * ロック中の月でも保存できる（運営指導で前々月を出す時に、確定した月へ書き足せるように）。現場端末では止める */
    saveSvcUsers: function () {
      var app = this.app;
      if (app.fieldGuard && app.fieldGuard('svcUsers')) return;
      if (app.leaseGuard()) return;
      var read = function (id) { var e = document.getElementById(id); if (!e) return ''; var v = String(e.value).replace(/^\s+|\s+$/g, ''); return (v === '' || !isFinite(Number(v)) || Number(v) < 0) ? '' : Number(v); };
      var val = { months: this.prev3_(), kaigo: [], shien: [], tsuin: [] };
      for (var m = 0; m < 3; m++) { val.kaigo.push(read('suK' + m)); val.shien.push(read('suS' + m)); val.tsuin.push(read('suT' + m)); }
      if (!app.settings.svcUsers || typeof app.settings.svcUsers !== 'object') app.settings.svcUsers = {};
      app.settings.svcUsers[app.ym] = val;
      app.saveSettings();
      this._svcDirty = false;
      this.render();
      app.toast('利用者数を保存しました');
    },

    render: function () {
      var app = this.app;
      var tkOut = document.getElementById('offTokuteiOut');
      if (tkOut && this._tkYm !== app.ym) { tkOut.innerHTML = ''; this._tkGen++; var tkb = document.getElementById('offTokutei'); if (tkb) tkb.disabled = false; }
      this._tkYm = app.ym;
      var data = this.buildData();
      var showHours = data.cellMode === 'hours', isMonth = data.period === 'month';
      var weekBase = Math.round(app.settings.fteBaseHours / 4 * 100) / 100;
      var h = '<div class="panel"><h2>' + app.year + '年' + app.month + '月 勤務形態一覧（' + ShiftEsc.esc(data.division) + '）</h2>';
      /* 欄外（様式1 の見出し・(1)〜(3)） */
      h += '<div class="offhead">（標準様式1）従業者の勤務の体制及び勤務形態一覧表　' +
        'サービス種別: ' + ShiftEsc.esc(serviceTypeOf(data.division)) + '　事業所名: ' + ShiftEsc.esc(officeLabel(data.division)) +
        '　(1) ' + (isMonth ? '暦月' : '4週') + '　(2) ' + ({ plan: '予定', actual: '実績', official: '実績' })[data.layer] +
        '　(3) 常勤の従業者が勤務すべき時間数: ' + ShiftEsc.esc(weekBase) + '時間/週（4週 ' + ShiftEsc.esc(app.settings.fteBaseHours) + '時間）' +
        '　当月の日数: ' + data.days + '日</div>';
      var nWeekCols = 4;
      var colW = 28 + 96 + 64 + 130 + 90 + data.days * 46 + nWeekCols * 44 + 52 + 52 + 56 + 150;
      h += '<table class="plain eqcols" style="font-size:10.5px;table-layout:fixed;width:' + colW + 'px"><colgroup>' +
        '<col style="width:28px"><col style="width:96px"><col style="width:64px"><col style="width:130px"><col style="width:90px">';
      for (var cg = 0; cg < data.days; cg++) h += '<col style="width:46px">';
      for (var wc = 0; wc < nWeekCols; wc++) h += '<col style="width:44px">';
      h += '<col style="width:52px"><col style="width:52px"><col style="width:56px"><col style="width:150px">';
      h += '</colgroup><tr><th>No</th><th>職種</th><th>勤務形態</th><th>資格</th><th>氏名</th>';
      for (var d = 1; d <= data.days; d++) h += '<th' + (!isMonth && d > 28 ? ' class="muted"' : '') + '>' + d + '</th>';
      h += '<th>1週</th><th>2週</th><th>3週</th><th>4週</th><th>' + (isMonth ? '1か月計h' : '4週計h') + '</th><th>週平均h</th><th>常勤換算</th><th>兼務状況</th></tr>';
      for (var i = 0; i < data.rows.length; i++) {
        var r = data.rows[i];
        h += '<tr data-sid="' + ShiftEsc.esc(r.sid) + '" draggable="true"><td>' + (i + 1) + '</td>' +
          '<td title="' + ShiftEsc.esc(r.job) + '">' + ShiftEsc.esc(r.job) + '</td>' +
          '<td title="' + ShiftEsc.esc(r.employment) + '">' + ShiftEsc.esc(r.employment) + '</td>' +
          '<td title="' + ShiftEsc.esc(r.quals) + '">' + ShiftEsc.esc(r.quals) + '</td>' +
          '<td style="cursor:grab" title="' + ShiftEsc.esc(r.name) + '／ドラッグで並べ替え（行政提出専用）">' + ShiftEsc.esc(r.name) + '</td>';
        var src = showHours ? r.hourCells : r.cells;
        for (var c = 0; c < src.length; c++) {
          var dl = dispLen(src[c]);
          h += '<td style="text-align:center"' + (dl >= 9 ? ' class="long2"' : dl >= 7 ? ' class="long1"' : '') + '>' + ShiftEsc.esc(src[c]) + '</td>';
        }
        for (var w = 1; w <= 4; w++) h += '<td>' + fmtH(r.weekMin[w] || 0) + '</td>';
        h += '<td><b>' + fmtH(r.totalMin) + '</b></td><td>' + r.weekAvgH + '</td><td><b>' + r.fte + '</b></td>' +
          '<td title="' + ShiftEsc.esc(r.kenmu) + '" style="text-align:left">' + ShiftEsc.esc(r.kenmu) + '</td></tr>';
      }
      var totalAll = 0;
      for (var j = 0; j < data.rows.length; j++) totalAll += data.rows[j].totalMin;
      h += '<tr><td colspan="' + (data.days + 5) + '" style="text-align:right"><b>合計</b></td>' +
        '<td colspan="4"></td><td><b>' + fmtH(totalAll) + '</b></td><td></td><td><b>' + data.std.total + '</b></td><td></td></tr>';
      h += '</table>';
      if (!isMonth && data.days > 28) h += '<p class="muted">29日以降は表に出していますが、4週の合計・週平均には入れていません（4週＝1〜28日）。</p>';
      /* 行政保管用 指標（印刷に含まれる） */
      h += '<div class="offstats"><b>行政保管用 指標（' + app.year + '年' + app.month + '月・' + ShiftEsc.esc(data.division) + '・' + ({plan:'予定',actual:'実績',official:'行政提出用'})[data.layer] + 'レイヤ）</b><table class="plain" style="max-width:520px;margin-top:6px">';
      h += '<tr><th>介護福祉士 割合（実働）</th><td><b>' + data.kaifukuPct + '%</b></td></tr>';
      h += '<tr><th>介護福祉士＋実務者研修 割合（実働）</th><td><b>' + data.kaifukuJitsumuPct + '%</b></td></tr>';
      h += '<tr><th>常勤（A・実人数）</th><td><b>' + data.std.full + '人</b></td></tr>';
      h += '<tr><th>常勤換算の対象時間数（週平均）</th><td><b>' + data.std.weekAvgH + 'h</b> ÷ 常勤が週に勤務すべき時間数 ' + ShiftEsc.esc(weekBase) + 'h ＝ <b>' + data.std.conv + '</b>（小数点第2位以下切り捨て）</td></tr>';
      h += '<tr><th>常勤換算 合計（常勤＋換算）</th><td><b>' + data.std.total + '</b>' + (isMonth ? '（常勤換算は週の基準・1〜28日で数えています）' : '') + '</td></tr>';
      h += '</table>';
      /* (13) 人員基準の確認（勤務形態ごと） */
      h += '<div style="margin-top:8px"><b>人員基準の確認（勤務形態ごと）</b><table class="plain" style="max-width:760px;margin-top:4px"><tr><th>勤務形態</th><th>人数</th><th>勤務時間数 合計（' + (isMonth ? '当月' : '4週') + '）</th><th>週平均</th><th>常勤換算の対象時間数（4週）</th><th>常勤換算方法の対象外の常勤（人）</th></tr>';
      var FORM_LABEL = { A: 'A 常勤で専従', B: 'B 常勤で兼務', C: 'C 非常勤で専従', D: 'D 非常勤で兼務', '': '未設定' };
      ['A', 'B', 'C', 'D', ''].forEach(function (k) {
        var f = data.formSum[k];
        if (k === '' && !f.n) return;
        h += '<tr><th>' + FORM_LABEL[k] + '</th><td>' + f.n + '</td><td>' + fmtH(f.totalMin) + 'h</td><td>' + (isMonth ? Math.round(f.totalMin / 60 / (data.days / 7) * 100) / 100 : Math.round(f.totalMin / 60 / 4 * 100) / 100) + 'h</td><td>' + fmtH(f.convMin) + 'h</td><td>' + f.full + '</td></tr>';
      });
      h += '</table></div>';
      /* (12) サービス提供責任者の配置基準（訪問だけ） */
      if (data.svcUsers) {
        var months = this.prev3_(), su = data.svcUsers;
        var sameMonths = su.months && su.months.join() === months.join();
        var val = function (k, m) { var a = sameMonths ? (su[k] || []) : []; return (a[m] === undefined || a[m] === null) ? '' : a[m]; };
        var need = AG.svcMgrNeed(sameMonths ? su : {});
        h += '<div style="margin-top:8px"><b>サービス提供責任者の配置基準（前3か月の利用者数）</b><table class="plain" style="max-width:760px;margin-top:4px"><tr><th></th>';
        months.forEach(function (m) { h += '<th>' + (+m.slice(5, 7)) + '月</th>'; });
        h += '<th>合計</th></tr>';
        [['kaigo', '要介護者', 'suK'], ['shien', '要支援者等', 'suS'], ['tsuin', '通院等乗降介助のみ（人数を入れる・0.1人と数える）', 'suT']].forEach(function (rw) {
          h += '<tr><th>' + rw[1] + '</th>';
          var sum = 0;
          for (var m = 0; m < 3; m++) {
            var v = val(rw[0], m);
            if (v !== '') sum += rw[0] === 'tsuin' ? Number(v) * 0.1 : Number(v);
            /* 画面は入力欄、印刷は保存した値（入れただけで保存していない値を紙に出さない・反証レビュー指摘） */
            h += '<td><input type="number" min="0" step="1" inputmode="numeric" class="noprint svcUsersIn" id="' + rw[2] + m + '" value="' + ShiftEsc.esc(v) + '" aria-label="' + ShiftEsc.esc(rw[1] + ' ' + (+months[m].slice(5, 7)) + '月') + '" style="width:5em"><span class="printonly">' + ShiftEsc.esc(v) + '</span></td>';
          }
          h += '<td>' + (Math.round(sum * 10) / 10) + '</td></tr>';
        });
        h += '</table>';
        h += '<div style="margin-top:4px">' + (need.complete
          ? '平均利用者数 ' + need.total + ' ÷ 3 ＝ <b>' + need.avg + '人</b>　→　' + need.avg + ' ÷ 40 ＝ ' + (Math.round(need.avg / 40 * 100) / 100) + '　⇒　サービス提供責任者 <b>' + need.need + '人以上</b>'
          : '<span class="muted">要介護者・要支援者等の3か月分を入れると、平均利用者数と必要な人数が出ます。</span>') +
          '　（配置: ' + data.svcCount + '人、うち常勤（A・B） ' + data.svcFull + '人）</div>';
        if (need.complete && need.need > data.svcCount) h += '<div style="color:#b00020"><b>サービス提供責任者が ' + (need.need - data.svcCount) + '人足りません。</b></div>';
        if (need.complete && need.need >= 2 && data.svcFull < 2) h += '<div class="muted">サービス提供責任者を2人以上置く事業所で特定事業所加算を取る時は、常勤のサービス提供責任者が2人以上必要です。</div>';
        h += '<div class="noprint" style="margin-top:4px"><button type="button" id="offSvcUsersSave" class="act">利用者数を保存</button> <span class="muted">設定に月ごとに保存します（勤務表には触れません）。印刷とCSVには保存した値が出ます。</span> <b id="offSvcUsersDirty" style="color:#b00020;display:none">保存していない変更があります</b></div>';
        h += '</div>';
      }
      /* 知らせは画面だけ（氏名を含むので行政保管用の印刷に出さない・反証レビュー指摘） */
      if (data.warns.length) {
        h += '<div class="muted noprint" style="margin-top:6px"><b>確かめてください（' + data.warns.length + '件）</b><br>' + data.warns.map(ShiftEsc.esc).join('<br>') + '</div>';
      }
      if (data.snapDiff) {
        h += '<div class="muted noprint" style="margin-top:6px">この月は確定した時点の名簿で数えています。職員マスタの勤務形態・短時間勤務制度（' + data.snapDiff + '名）は、この月には入っていません（過去の月はマスタの変更に追従しません）。</div>';
      }
      if (data.phDays > 0) {
        h += '<div class="muted noprint" style="margin-top:6px">氏名が「派遣」だけの行の勤務（' + data.phDays + '日分）は、この表に入れていません。実際に勤務した方は、氏名の行に入れてください。</div>';
      }
      h += '</div>';
      h += '<p class="muted">※「従業者の勤務体制及び勤務形態一覧表（様式1）」への転記用。割合は当該事業所区分の実働時間に占める資格保有者の実働時間。' +
        '常勤換算は様式1の数え方（常勤＝職員マスタの勤務形態 A は実人数、ほかは時間で換算・1人あたり常勤の時間が上限・勤務形態が未設定の職員は今までどおり時間で換算）。' +
        '日ごとのマスの「時間」は、その区分の実働時間（休憩を除く）。</p>';
      /* シフト記号表（勤務時間帯）。印刷では次のページ */
      h += '<div class="offsym"><b>シフト記号表（勤務時間帯）</b><table class="plain" style="max-width:760px;margin-top:4px"><tr><th>No</th><th>記号</th><th>始業時刻</th><th>終業時刻</th><th>うち休憩時間</th><th>勤務時間</th><th>備考</th></tr>';
      if (!data.symTable.length) h += '<tr><td colspan="7" class="muted">この月の表に記号がありません</td></tr>';
      for (var sy = 0; sy < data.symTable.length; sy++) {
        var t = data.symTable[sy];
        h += '<tr><td>' + (sy + 1) + '</td><td>' + ShiftEsc.esc(t.code) + '</td><td>' + ShiftEsc.esc(t.start) + '</td><td>' + ShiftEsc.esc(t.end) + '</td><td>' + ShiftEsc.esc(t.breakH) + '</td><td>' + ShiftEsc.esc(t.hours === '' ? '' : t.hours + '時間') + '</td><td style="text-align:left">' + ShiftEsc.esc(t.note) + '</td></tr>';
      }
      h += '</table></div></div>';
      document.getElementById('officialTable').innerHTML = h;
      var self = this;
      var svBtn = document.getElementById('offSvcUsersSave');
      if (svBtn) svBtn.addEventListener('click', function () { self.saveSvcUsers(); });
      var svIns = document.querySelectorAll('#officialTable .svcUsersIn');
      for (var sv = 0; sv < svIns.length; sv++) svIns[sv].addEventListener('input', function () { var dz = document.getElementById('offSvcUsersDirty'); if (dz) dz.style.display = ''; });
      /* 行のドラッグ&ドロップ（行政提出専用の並び順 officialOrder） */
      var tbl = document.querySelector('#officialTable table');
      var dragSid = null;
      tbl.addEventListener('dragstart', function (e) {
        var tr = e.target;
        while (tr && tr.tagName !== 'TR') tr = tr.parentNode;
        if (tr) dragSid = tr.getAttribute('data-sid');
      });
      tbl.addEventListener('dragover', function (e) { e.preventDefault(); });
      tbl.addEventListener('drop', function (e) {
        e.preventDefault();
        var tr = e.target;
        while (tr && tr.tagName !== 'TR') tr = tr.parentNode;
        if (tr && dragSid && tr.getAttribute('data-sid') && tr.getAttribute('data-sid') !== dragSid) {
          app.reorderOfficial(dragSid, tr.getAttribute('data-sid'));
          self.render();
        }
        dragSid = null;
      });
    },

    downloadCSV: function () {
      var app = this.app;
      var data = this.buildData();
      var isMonth = data.period === 'month', showHours = data.cellMode === 'hours';
      var lines = [];
      var weekBase = Math.round(app.settings.fteBaseHours / 4 * 100) / 100;
      lines.push([csv('（標準様式1）従業者の勤務の体制及び勤務形態一覧表'), csv('サービス種別: ' + serviceTypeOf(data.division)), csv('事業所名: ' + officeLabel(data.division)),
        csv(app.year + '年' + app.month + '月'), csv(isMonth ? '暦月' : '4週'), csv(({ plan: '予定', actual: '実績', official: '実績' })[data.layer]),
        csv('常勤の従業者が勤務すべき時間数 ' + weekBase + '時間/週'), csv('当月の日数 ' + data.days + '日')].join(','));
      var head = ['No', '職種', '勤務形態', '資格', '氏名'];
      for (var d = 1; d <= data.days; d++) head.push(d + '日');
      head = head.concat(['1週h', '2週h', '3週h', '4週h', isMonth ? '1か月計h' : '4週計h', '週平均h', '常勤換算', '兼務状況']);
      lines.push(head.join(','));
      for (var i = 0; i < data.rows.length; i++) {
        var r = data.rows[i];
        var row = [i + 1, csv(r.job), csv(r.employment), csv(r.quals), csv(r.name)];
        var src = showHours ? r.hourCells : r.cells;
        for (var c = 0; c < src.length; c++) row.push(csv(src[c]));
        for (var w = 1; w <= 4; w++) row.push(fmtH(r.weekMin[w] || 0));
        row.push(fmtH(r.totalMin), r.weekAvgH, r.fte, csv(r.kenmu));
        lines.push(row.join(','));
      }
      /* 合計の行（様式1の数え方・画面の合計と同じ値）。行の常勤換算は参考の値で、足しても合計とは一致しないことがある（切り捨ての前のため） */
      var pad = function (label, val) { var a = [csv(label)]; for (var q = 1; q < head.length - 2; q++) a.push(''); a.push(val); a.push(''); return a.join(','); };
      lines.push(pad('常勤（A・実人数）', data.std.full));
      lines.push(pad('常勤換算の対象時間数（週平均・h）', data.std.weekAvgH));
      lines.push(pad('常勤換算後の人数（小数点第2位以下切り捨て）', data.std.conv));
      lines.push(pad('常勤換算 合計（常勤＋換算）', data.std.total));
      lines.push('');
      lines.push([csv('人員基準の確認（勤務形態ごと）'), csv('人数'), csv('勤務時間数 合計h（' + (isMonth ? '当月' : '4週') + '）'), csv('週平均h'), csv('常勤換算の対象時間数h（4週）'), csv('常勤換算方法の対象外の常勤（人）')].join(','));
      var FORM_LABEL = { A: 'A 常勤で専従', B: 'B 常勤で兼務', C: 'C 非常勤で専従', D: 'D 非常勤で兼務', '': '未設定' };
      ['A', 'B', 'C', 'D', ''].forEach(function (k) {
        var f = data.formSum[k];
        if (k === '' && !f.n) return;
        lines.push([csv(FORM_LABEL[k]), f.n, fmtH(f.totalMin), isMonth ? Math.round(f.totalMin / 60 / (data.days / 7) * 100) / 100 : Math.round(f.totalMin / 60 / 4 * 100) / 100, fmtH(f.convMin), f.full].join(','));
      });
      if (data.svcUsers) {
        var months = this.prev3_(), su = data.svcUsers, same = su.months && su.months.join() === months.join();
        var need = AG.svcMgrNeed(same ? su : {});
        lines.push('');
        lines.push([csv('サービス提供責任者の配置基準（前3か月の利用者数）')].concat(months.map(function (m) { return csv((+m.slice(5, 7)) + '月'); })).join(','));
        [['kaigo', '要介護者'], ['shien', '要支援者等'], ['tsuin', '通院等乗降介助のみ（人数）']].forEach(function (rw) {
          var a = same ? (su[rw[0]] || []) : [];
          lines.push([csv(rw[1])].concat([0, 1, 2].map(function (m) { return (a[m] === undefined || a[m] === null) ? '' : a[m]; })).join(','));
        });
        lines.push([csv('平均利用者数'), need.complete ? need.avg : ''].join(','));
        lines.push([csv('サービス提供責任者の必要数（人以上）'), need.complete ? need.need : ''].join(','));
      }
      lines.push('');
      lines.push(['No', '記号', '始業時刻', '終業時刻', 'うち休憩時間', '勤務時間', '備考'].map(csv).join(','));
      for (var sy = 0; sy < data.symTable.length; sy++) {
        var t = data.symTable[sy];
        lines.push([sy + 1, csv(t.code), csv(t.start), csv(t.end), csv(t.breakH), t.hours, csv(t.note)].join(','));
      }
      var bom = '\uFEFF';
      var blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '勤務形態一覧_' + data.division + '_' + app.year + '-' + pad2(app.month) + '_' + data.layer + '.csv';
      a.click();
    }
  };

  /* 事業所名・サービス種別（表示名は ShiftFacility.officeLabel・無ければ区分の名前） */
  function officeLabel(division) {
    try { if (window.ShiftFacility && ShiftFacility.officeLabel) return ShiftFacility.officeLabel(division) || division; } catch (e) {}
    return division;
  }
  function officeName(division) {
    var l = officeLabel(division);
    return l === division ? division : division + '（' + l + '）';
  }
  function serviceTypeOf(division) { return ({ '訪問': '訪問介護', '通所': '通所介護' })[division] || division; }
  function subVal(sched, sid, division, day) {
    return ((sched.subCells[sid] || {})[division] || {})[String(day)] || '';
  }
  function fmtH(min) { return Math.round(min / 60 * 100) / 100; }
  function dispLen(s) {
    var n = 0;
    for (var i = 0; i < String(s).length; i++) n += String(s).charCodeAt(i) > 255 ? 2 : 1;
    return n;
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function csv(s) {
    s = String(s === undefined || s === null ? '' : s);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  window.ShiftOfficial = Official;
})();
/* この部品が最後まで動いた印（次の部品と画面の確かめが見る） */
(window.ShiftAppParts = window.ShiftAppParts || {}).print = '22e8f4cce12a';
