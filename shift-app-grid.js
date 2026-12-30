/* シフト作成の部品の並びの確かめ（2026-12-07）。build.sh が shift-app-sync.js・shift-app-print.js・shift-app-grid.js の先頭に入れる
 * （「['symbols','sync','print']」を、その部品より前に読み終えているはずの部品の名前の並びに置き換える）。
 * 画面のスクリプトは機能ごとの部品（記号・同期・印刷・勤務表）に分かれ、1本ずつ別に動く。前の部品が読めなかった・途中で止まったまま
 * 次の部品が動くと、保存・同期の守り（editlock・synccore）抜きで画面が動きうるので、前の部品が最後まで動いた印がそろわない時は
 * 画面の上に職員向けの1文を出し、ここで止める（保存・同期は始めない）。印は組み立ての印（build.sh の BUILD_ID・"83002e48ff03" を置き換える）で、
 * 違う組み立ての部品（古い控えとの混ざり）もそろっていないとみなす。そろっていれば何もしない。
 * そろわない時は1回だけ自動で読み込み直す（下の説明）。 */
(function () {
  var need = ['symbols','sync','print'];
  var have = window.ShiftAppParts || {};
  for (var i = 0; i < need.length; i++) {
    if (have[need[i]] === '83002e48ff03') continue;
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
/* ===== src/ui/grid.js ===== */
/* grid.js — シフト表グリッド（描画・選択・パレット・コピペ・並べ替え） */
(function () {
  'use strict';
  var Sym = window.ShiftSymbols;

  var GROUPS = [
    { key: 'night', label: '夜勤専従' },
    { key: 'visit', label: '施設訪問職員' },
    { key: 'day',   label: 'デイサービス' }
  ];
  var DIVISIONS = ['施設', '訪問', '通所'];
  var DOW = ['日', '月', '火', '水', '木', '金', '土'];

  var Grid = {
    ctx: null,
    sel: [],          /* [{sid, div, day}] */
    anchor: null,
    visibleRows: [],  /* [{sid, div, isMain}] 表示順 */
    dragging: false,
    recentSyms: {},   /* 職員別の最近使用: { sid: [値,...] }（全員漏れ防止・入力した職員のパレットにのみ出す） */

    render: function (ctx, printMode, dayColW) {
      this.ctx = ctx;
      this.visibleRows = [];
      var pm = printMode || false;
      var dcw = (pm && dayColW) ? dayColW : 52;
      var wrap = document.getElementById('gridWrap');
      wrap.innerHTML = this.buildSheet(ctx, pm, dcw, null, '');
      this.bind(wrap);
      this.applySelClass();
      this.renderMetrics();
    },

    /* 印刷専用: A3縦・前半後半分割。1枚目=氏名+1〜15日 / 2枚目=氏名+16〜末日 の2テーブルを各ページに。
     * bind/metrics は呼ばない＝画面操作は afterprint の rerender() で通常DOMへ復帰。visibleRows は
     * buildSheet 側で範囲指定時は構築しない（汚染防止）。 */
    renderSplit: function (ctx, dcw) {
      this.ctx = ctx;
      this.visibleRows = [];
      var wrap = document.getElementById('gridWrap');
      var last = ctx.days;
      wrap.innerHTML =
        '<div class="psplit-page psplit-a">' + this.buildSheet(ctx, true, dcw, [1, 15], 'sheet-a') + '</div>' +
        '<div class="psplit-page psplit-b">' + this.buildSheet(ctx, true, dcw, [16, last], 'sheet-b') + '</div>';
    },

    /* テーブルHTML文字列を組む共通生成器。dayRange=[from,to](1始まり両端含む)で日付列を範囲限定。
     * dayRange=null は従来どおり全日（画面/A3横）＝出力は現行 render と完全一致。sheetCls=識別クラス。
     * printMode=true: 印刷用に「可視列(氏名+区分+日付)のみ」を生成（集計/注記列の col・セル・colspan を省く）。 */
    buildSheet: function (ctx, printMode, dcw, dayRange, sheetCls) {
      var pm = printMode || false;
      dcw = (pm && dcw) ? dcw : 52;
      this._fitW = Math.max(20, dcw - (pm ? 7 : 6));   /* マスの字の大きさを決める幅（日付の列の幅から左右の余白・罫線・余りを引く。印刷は広げた列の幅で測り、大きい字の太字の分の余りを足す） */
      this._fitCap = pm ? FIT_CAP_PRINT_PX : FIT_CAP_PX;   /* 字の上限。印刷だけ大きくする（2026-12-03 本人指示「印刷時の文字が少し小さく見える」） */
      var days = ctx.days;
      var from = dayRange ? dayRange[0] : 1;
      var to = dayRange ? dayRange[1] : days;
      var ndays = to - from + 1;
      var collectRows = !dayRange;   /* 範囲なし(画面/A3横)のみ visibleRows を構築＝分割描画で汚染しない */
      var weekStart = ctx.settings.weekStartDow;
      var firstDow = new Date(ctx.year, ctx.month - 1, 1).getDay();
      var offset = (firstDow - weekStart + 7) % 7;

      /* table-layout:fixed はテーブル幅が明示されている場合のみ有効 */
      var totalW = pm ? (100 + 56 + ndays * dcw)
                      : (100 + 56 + days * 52 + 44 + 44 + 56 + 48 + 48 + 48 + 48 + 200 + 150);   /* 実働h/残業の間に事業所別3列(訪問/施設/通所×48px)を追加 */
      var clsAttr = 'sheet' + (sheetCls ? ' ' + sheetCls : '');
      var h = '<table class="' + clsAttr + '" style="width:' + totalW + 'px"><colgroup>';
      h += '<col style="width:100px"><col style="width:56px">';
      for (var c = 0; c < days; c++) {
        var cd = c + 1;
        if (dayRange && (cd < from || cd > to)) continue;
        h += '<col style="width:' + dcw + 'px">';
      }
      if (!pm) {
        h += '<col class="pcol" style="width:44px"><col class="pcol" style="width:44px"><col class="pcol" style="width:56px"><col class="pcol" style="width:48px"><col class="pcol" style="width:48px"><col class="pcol" style="width:48px"><col class="pcol" style="width:48px">';
        h += '<col class="noprint" style="width:200px"><col class="noprint" style="width:150px">';
      }
      h += '</colgroup><thead>';
      /* 分割印刷の各ページ自己識別見出し（前半/後半・日付範囲）。範囲なし(画面/A3横)では出さない＝現行不変 */
      if (dayRange) {
        var base = ctx.printTitle ? ctx.printTitle : (ctx.year + '年' + ctx.month + '月 勤務表');
        var half = (to <= 15) ? '前半' : '後半';
        var ttl = base + '　' + half + '（' + ctx.month + '/' + from + '〜' + ctx.month + '/' + to + '）';
        /* 題の右に記号の時間の1行を小さく出す（2026-12-04 本人指示）。行を足さず、題の行の中に並べる。
         * 入りきらない時は1行の方を右で切り、題の行の高さを変えない（折り返さない） */
        h += '<tr class="splittitle"><th colspan="' + (ndays + 2) + '"><div class="splithead"><span class="splitttl">' + ShiftEsc.esc(ttl) + '</span>' +
          '<span class="symtimes-split">' + ShiftEsc.esc(SYM_TIMES_LINE) + '</span></div></th></tr>';
      }
      /* 週行 */
      h += '<tr><th class="sticky1" style="left:0">週</th><th class="sticky2" style="left:100px"></th>';
      var d, runStart = from;
      for (d = 1; d <= days; d++) {
        if (dayRange && (d < from || d > to)) continue;
        var wk = Math.floor((d - 1 + offset) / 7) + 1;
        var wkNext = d < to ? Math.floor((d + offset) / 7) + 1 : -1;
        if (wkNext !== wk || d === to) {
          h += '<th colspan="' + (d - runStart + 1) + '"' + (d === to ? ' class="lastday"' : '') + '>第' + wk + '週目</th>';
          runStart = d + 1;
        }
      }
      if (!pm) h += '<th colspan="7" class="pcol"></th><th colspan="2" class="noprint"></th>';
      h += '</tr>';
      /* 日付行＋曜日行（共通生成。デイサービス帯の直前にも再掲する） */
      h += this.dateHeaderRows(ctx, days, false, pm, dayRange);
      h += '</thead><tbody>';

      var renderedGroups = 0;
      var summaryEmitted = false;
      for (var g = 0; g < GROUPS.length; g++) {
        var members = [];
        for (var i = 0; i < ctx.staff.length; i++) {
          var st = ctx.staff[i];
          if (ctx.isVisible ? !ctx.isVisible(st) : st.active === false) continue;
          if (pm && staffNoPrint(st)) continue;   /* 印刷に出さない職員（タイミーなど・2026-12-02 本人指示）。印刷の見積もりも同じ道なので、外した分だけ大きく刷れる */
          if ((st.group || 'visit') === GROUPS[g].key) members.push(st);
        }
        if (members.length === 0) continue;
        members.sort(function (a, b) {
          var av = typeof a.shiftOrder === 'number' ? a.shiftOrder : (a.order || 0);
          var bv = typeof b.shiftOrder === 'number' ? b.shiftOrder : (b.order || 0);
          return av - bv;
        });
        /* 集計5行(休み数①＋早遅 必要数/残②=4行)は、デイサービス帯の再ヘッダー(氏名 区分 6/1…)の
         * 直上＝施設訪問職員の直下に出す(要件4)。印刷は出さない。デイ群が無い場合は末尾にフォールバック。 */
        if (GROUPS[g].key === 'day' && !pm && !summaryEmitted) {
          h += this.summaryRow(days) + this.footRows(days);
          summaryEmitted = true;
        }
        /* デイサービスは最下段で上部の日付行から遠いため、帯の直前に日付・曜日を再掲 */
        if (GROUPS[g].key === 'day' && renderedGroups > 0) h += this.dateHeaderRows(ctx, days, true, pm, dayRange);
        var gc = (ctx.settings.groupColors || {})[GROUPS[g].key] || { bg: '#1a4a80', text: '#ffffff' };
        /* 訪問グループは単一「施設訪問職員」帯で管理(デイ以外＝施設/訪問を分割しない・要件1) */
        /* 画面のときだけ、デイサービスの帯に目印 data-grp="day" を付ける（デイ固定 applyDayPin が固定する区画の始まりを探す・
         * 2026-12-02 本人指示）。印刷用（pm）の出力は1字も変えない */
        h += '<tr class="grouphead"' + (!pm && GROUPS[g].key === 'day' ? ' data-grp="day"' : '') + '><td colspan="' + (pm ? (ndays + 2) : (days + 11)) + '" style="background:' + ShiftEsc.esc(gc.bg) + ';color:' + ShiftEsc.esc(gc.text) + '">' + ShiftEsc.esc(GROUPS[g].label) + '</td></tr>';
        for (var m = 0; m < members.length; m++) h += this.staffRows(members[m], days, pm, dayRange, collectRows);
        /* デイサービス欄の最下部に職種別 出勤者数(介護士/看護師/合計)＝人数確認欄を表示。
         * 画面(!pm)は従来どおり常時。印刷は【A3縦2分割のときだけ】出す＝dayRange 非null が分割の目印
         * (renderSplit だけが範囲を渡す)。A3横・行政提出は pm かつ dayRange=null なので従来どおり出ない。 */
        if (GROUPS[g].key === 'day' && (!pm || dayRange)) h += this.daySummaryRows(days, pm, dayRange);
        renderedGroups++;
      }
      /* デイ群が無い等で未出力なら集計を末尾に出す(要件4のフォールバック) */
      if (!pm && !summaryEmitted) h += this.summaryRow(days) + this.footRows(days);
      h += '</tbody><tfoot></tfoot></table>';
      return h;
    },

    /* 日付行＋曜日行を生成（thead用と、デイサービス帯の前に再掲する用の共通処理）。
       repeat=true のとき tr に rephead クラスを付け、tbody 内でもヘッダー色で表示する。 */
    dateHeaderRows: function (ctx, days, repeat, printMode, dayRange) {
      var pm = printMode || false;
      var from = dayRange ? dayRange[0] : 1;
      var to = dayRange ? dayRange[1] : days;
      var d, h = '';
      var rc = repeat ? ' rephead' : '';
      /* 日付の字は、その月の日付のうちいちばん小さく収まる大きさに全部そろえる（2026-12-04 本人指示「1〜9日だけ大きいので、小さい方に合わせて統一」）。
       * 1つでも測れない・字詰めが要る時は全部の日付を今のまま（箱なし）にする。曜日は1字ずつ今のまま */
      var datePx = null;
      for (d = 1; d <= days; d++) {   /* 分割印刷の前半・後半も同じ大きさにするため、月の全部の日付で測る */
        var df = cellFitPx_(String(ctx.month + '/' + d), this._fitW || 46, this._fitCap || FIT_CAP_PX, true);
        if (!df || df.tight) { datePx = null; break; }
        datePx = datePx === null ? df.px : Math.min(datePx, df.px);
      }
      /* 日付行 */
      h += '<tr class="rowdate' + rc + '"><th class="sticky1" style="left:0">氏名</th><th class="sticky2" style="left:100px">区分</th>';
      for (d = 1; d <= days; d++) {
        if (dayRange && (d < from || d > to)) continue;
        var dow = new Date(ctx.year, ctx.month - 1, d).getDay();
        var hcls = ctx.holidays && ctx.holidays[d] ? 'hol' : dowCls(dow);
        var htip = ctx.holidays && ctx.holidays[d] ? ' title="' + ShiftEsc.esc(ctx.holidays[d]) + '"' : '';
        h += headFitTh_(hcls + (d === to ? ' lastday' : ''), htip, ctx.month + '/' + d, this._fitW, this._fitCap, datePx === null ? -1 : datePx);
      }
      if (!pm) h += '<th class="pcol">出勤</th><th class="pcol">休日</th><th class="pcol">実働h</th><th class="pcol" title="訪問での実働(兼務は重複帯を按分)">訪問h</th><th class="pcol" title="施設での実働">施設h</th><th class="pcol" title="通所での実働">通所h</th><th class="pcol">残業</th><th class="noprint">勤務形態の特徴</th><th class="noprint">連絡</th>';
      h += '</tr>';
      /* 曜日行 */
      h += '<tr class="rowdow' + rc + '"><th class="sticky1" style="left:0"></th><th class="sticky2" style="left:100px"></th>';
      for (d = 1; d <= days; d++) {
        if (dayRange && (d < from || d > to)) continue;
        var dw = new Date(ctx.year, ctx.month - 1, d).getDay();
        var hcls2 = ctx.holidays && ctx.holidays[d] ? 'hol' : dowCls(dw);
        h += headFitTh_(hcls2 + (d === to ? ' lastday' : ''), '', DOW[dw], this._fitW, this._fitCap);
      }
      if (!pm) h += '<th colspan="7" class="pcol"></th><th colspan="2" class="noprint"></th>';
      h += '</tr>';
      return h;
    },

    staffRows: function (st, days, printMode, dayRange, collectRows) {
      var pm = printMode || false;
      var ctx = this.ctx;
      var res = ctx.results[st.id];
      var sched = ctx.sched;
      var mainDiv = st.mainDivision || '施設';
      var hidden = st.hiddenDivisions || [];
      /* 表示する区分行（メイン→他区分の順）。非表示行は「非表示行を表示」時のみ淡色で出す */
      var divs = [mainDiv];
      for (var i = 0; i < DIVISIONS.length; i++) {
        if (DIVISIONS[i] !== mainDiv) divs.push(DIVISIONS[i]);
      }
      /* 夜勤者は「上=訪問 / 下=施設」の表示順にする（データは不変・表示順のみ並べ替え） */
      if (st.group === 'night') {
        var nOrder = { '訪問': 0, '施設': 1, '通所': 2 };
        divs.sort(function (a, b) {
          return (nOrder[a] === undefined ? 9 : nOrder[a]) - (nOrder[b] === undefined ? 9 : nOrder[b]);
        });
      }
      var lines = [];
      for (var j = 0; j < divs.length; j++) {
        var isHidden = hidden.indexOf(divs[j]) >= 0;
        /* 非表示行は revealHidden OFF のとき行ごと描画しない（rowspanは可視行数で算出＝完全に消える）。
         * 復元は「非表示行を表示」ON→各行の「表示」ボタン、という既存導線で行える。 */
        if (isHidden && !ctx.revealHidden) continue;
        lines.push({ div: divs[j], hidden: isHidden });
      }
      if (lines.length === 0) return '';
      var rowSpan = lines.length;
      var note = (st.rules && st.rules.note) || '';
      var mnote = (sched.notes && sched.notes[st.id]) || '';
      var h = '';
      for (var L = 0; L < lines.length; L++) {
        var ln = lines[L];
        var isMain = ln.div === mainDiv;
        var trCls = (L > 0 ? 'subrow' : 'staffline')
          + (ln.hidden ? ' hiddenrow' : '');
        h += '<tr data-sid="' + ShiftEsc.esc(st.id) + '"' + (trCls.trim() ? ' class="' + trCls.trim() + '"' : '') + '>';
        if (L === 0) {
          h += '<td class="namecell sticky1" style="left:0" rowspan="' + rowSpan + '" draggable="true" data-sid="' + ShiftEsc.esc(st.id) + '" title="ドラッグで並べ替え／ダブルクリックで編集">' + ShiftEsc.esc(st.name) + '</td>';
        }
        h += '<td class="divcell sticky2" style="left:100px">' + ShiftEsc.esc(ln.div) +
          (ln.hidden
            ? ' <span class="showbtn" data-sid="' + ShiftEsc.esc(st.id) + '" data-div="' + ShiftEsc.esc(ln.div) + '" title="この行を再表示">表示</span>'
            : ' <span class="hidebtn" data-sid="' + ShiftEsc.esc(st.id) + '" data-div="' + ShiftEsc.esc(ln.div) + '" title="この行を非表示（月をまたいで維持）">×</span>') +
          '</td>';
        h += this.dayCells(st, ln.div, isMain, days, dayRange);
        if (L === 0 && !pm) {
          var t = res ? res.totals : null;
          h += '<td class="sumcell pcol" rowspan="' + rowSpan + '">' + (t ? t.attendDays : '') + '</td>';
          h += '<td class="sumcell pcol" rowspan="' + rowSpan + '">' + (t ? t.offDays : '') + '</td>';
          h += '<td class="sumcell pcol" rowspan="' + rowSpan + '" title="' + divTitle(t) + '">' + (t ? fmtH(t.workMin) : '') + '</td>';
          h += '<td class="sumcell pcol" rowspan="' + rowSpan + '">' + (t && (t.divMin['訪問'] || 0) > 0 ? fmtH(t.divMin['訪問']) : '') + '</td>';
          h += '<td class="sumcell pcol" rowspan="' + rowSpan + '">' + (t && (t.divMin['施設'] || 0) > 0 ? fmtH(t.divMin['施設']) : '') + '</td>';
          h += '<td class="sumcell pcol" rowspan="' + rowSpan + '">' + (t && (t.divMin['通所'] || 0) > 0 ? fmtH(t.divMin['通所']) : '') + '</td>';
          h += '<td class="sumcell pcol" rowspan="' + rowSpan + '">' + (t && t.overtimeCount ? t.overtimeCount + '回' : '') + '</td>';
          h += '<td class="notecell noprint" rowspan="' + rowSpan + '" title="' + ShiftEsc.esc(note) + '">' + ShiftEsc.esc(note) + '</td>';
          h += '<td class="notecell monthnote noprint" rowspan="' + rowSpan + '" data-sid="' + ShiftEsc.esc(st.id) + '" title="クリックで今月の連絡事項を編集">' + ShiftEsc.esc(mnote) + '</td>';
        }
        h += '</tr>';
        /* 範囲指定(分割印刷)では visibleRows を構築しない＝画面の選択/コピペ/矢印移動の行集合を汚さない */
        if (collectRows) this.visibleRows.push({ sid: st.id, div: ln.div, isMain: isMain });
      }
      return h;
    },

    dayCells: function (st, division, isMain, days, dayRange) {
      var ctx = this.ctx;
      var rFrom = dayRange ? dayRange[0] : 1;
      var rTo = dayRange ? dayRange[1] : days;
      var h = '';
      var cells = isMain
        ? (ctx.sched.cells[st.id] || {})
        : ((ctx.sched.subCells[st.id] || {})[division] || {});
      var res = ctx.results[st.id];
      /* 氏名が「派遣」だけの仮の行には、希望休の薄い表示・衝突の印を出さない（氏名のある方は今までどおり・本人指示 2026-12-21） */
      var reqs = isPlaceholderStaff(st) ? {} : (ctx.requests[normName(st.name)] || {});
      /* 夜勤者の「休」は施設行ではなく訪問行に表示する。
       * データは主セル(cells)に一本化したまま、訪問行に表示し編集対象も主セルへ向ける（重複登録防止）。 */
      var isNight = st.group === 'night';
      var nmain = isNight ? (ctx.sched.cells[st.id] || {}) : null;
      for (var d = 1; d <= days; d++) {
        if (dayRange && (d < rFrom || d > rTo)) continue;   /* 分割印刷の範囲外日はセルを出さない */
        var v = cells[String(d)] || '';
        var cMain = isMain, cDiv = division;   /* このセルの編集対象（既定はこの行自身） */
        var toMain = false;   /* 訪問の行に寄せて出している施設の休み（2026-12-02） */
        if (isNight) {
          /* 休み（休・希・公・明・欠だけ）を訪問行へ寄せる（isNightShiftedOff）。夜勤＋休の複合(例 7)(有・8)(有)は
           * 夜勤(訪問)勤務なので寄せない＝入力した行(訪問)にそのまま保存し、施設へ誤反映しない(要件2)。
           * 有給「有」と括弧の付く書き方（「有)」「(有」など）は寄せず、入れた行に出す（2026-12-02 本人の報告:
           * 施設の行に「有)」「有」を入れても訪問の行に出て、施設の行に入れられなかった。6/17 の約束は「休」を訪問行へ） */
          /* 寄せるのは訪問の行が空の日だけ。訪問の行に何か入っている日は施設の行にそのまま出す＝見えない休みを作らない
           * （反証レビュー 2026-12-02: 訪問の行に「有」がある日の主セルの「休」が見えず、freee に公休が出ていた）。主セルの行だけ */
          var sh = nightShifts(st, ctx.sched, d, ctx.symbols, ctx.revealHidden);   /* 寄せるかは1か所で決める */
          if (division === '施設' && isMain && sh) {
            v = '';                            /* 施設行では純粋休系を表示しない（訪問行へ寄せる） */
          } else if (division === '訪問' && v === '') {
            var mv = nmain[String(d)] || '';
            if (sh) {
              v = mv;                          /* 訪問行に純粋休系を表示 */
              /* 編集は主セルへ＝二重登録を防ぐ。マスの番地（data-div）は訪問の行のままにする（2026-12-02 本人の報告）:
               * 番地を施設にすると同じ日の施設の行のマスと同じ番地になり、施設の行を押しても訪問の行が選ばれていた。
               * 書き込み先は app.js の nightTarget_ が決める（休みは主セル・勤務は訪問の行） */
              cMain = true; toMain = true;
            }
          }
        }
        var cls = 'daycell';
        var dow = new Date(ctx.year, ctx.month - 1, d).getDay();
        if (dow === 0) cls += ' sun'; else if (dow === 6) cls += ' sat';
        var style = '';
        var tip = '';
        var tCount = v !== '' ? timeeCountOf_(st, v, division, isMain) : null;   /* タイミー枠の人数の数字（2026-12-04） */
        if (v !== '') {
          if (isMultiDuty(v)) {
            /* 分割勤務(複数レンジ)は単一レンジ前提のparseCellではエラーになるが正当なのでエラー表示しない */
          } else if (tCount !== null) {
            tip = 'タイミー ' + tCount + '人';   /* 人数の数字は記号ではないので赤いエラーにしない（見た目はほかは今のまま） */
          } else {
            var p = Sym.parseCell(v, ctx.symbols);
            if (p.error) { cls += ' err'; tip = p.error; }
            else {
              var sym = matchSymbol(ctx.symbols, v);
              /* 色は「その記号に設定された区分」の行にだけ出す（colorDiv 未設定＝全区分＝従来どおり）。
               * 例: 9-12 に通所を設定すると、施設行・訪問行の 9-12 は無色のまま（値・実働は不変）。 */
              if (sym && sym.color && Sym.colorAppliesTo(sym, division)) style = 'background:' + sym.color + ';';
              if (sym && sym.textColor) style += 'color:' + sym.textColor + ';';
              if (sym && sym.bold) style += 'font-weight:700;';
            }
          }
        }
        /* 個別セル色は記号色より優先 */
        var ckey = st.id + '|' + division + '|' + d;
        var custom = (ctx.sched.colors || {})[ckey];
        if (custom) style += 'background:' + custom + ';';
        if ((ctx.sched.bold || {})[ckey]) style += 'font-weight:700;';
        if (isMain && res && res.perDay[d]) {
          if (res.perDay[d].overtimeMin > 0) { cls += ' ot'; tip = '残業 ' + (res.perDay[d].overtimeMin / 60) + 'h'; }
          if (res.perDay[d].consViol) { cls += ' consviol'; tip = '連勤上限超過'; }
        }
        /* 希望休に出勤を入れている場合の警告 */
        if (isMain && reqs[d] && v !== '' && !isOffValue(v, ctx.symbols)) {
          cls += ' reqviol'; tip = '希望休（' + reqs[d] + '）と衝突';
        }
        /* 空セルには本人の希望休を薄く表示（全レイヤ共通＝予定・編集用・各ドラフト）。
           セルの実データは空のまま（編集・コピーには影響しない＝ヒント表示のみ） */
        var disp = v;
        if (isMain && v === '' && reqs[d] && !(isNight && division === '施設' && nightShifts(st, ctx.sched, d, ctx.symbols, ctx.revealHidden))) {
          disp = reqs[d];
          cls += ' reqhint';
          if (!tip) tip = '希望休（未割当）';
        }
        if (d === rTo) cls += ' lastday';
        var dl = dispLen(disp);
        if (dl >= 9) cls += ' long2'; else if (dl >= 7) cls += ' long1';
        /* 画面の字を「9-12」の大きさにそろえ、長い記号はマスの幅（52px）に収まる大きさにする（2026-12-02 本人指示）。CSS は画面だけに当てる（印刷・印刷の見積もり・全体表示・分割勤務の2段は今のまま） */
        var fit = (disp !== '' && !isMultiDuty(disp)) ? cellFitPx_(disp, this._fitW || 46, this._fitCap) : null;
        if (fit) { cls += ' fsfit' + (fit.tight ? ' fstight' : ''); style = style + (style && style.slice(-1) !== ';' ? ';' : '') + '--fs:' + fit.px + 'px;'; }
        var dispHtml = ShiftEsc.esc(disp);
        /* 複数勤務（時刻レンジを空白区切りで2つ以上）は1セル内で2段表示にする（分割勤務セル等） */
        if (isMultiDuty(disp)) { cls += ' multiduty'; dispHtml = ShiftEsc.esc(disp).replace(/[\s　]+/g, '<br>'); }
        else {
          /* 夜勤上がりが定時から延長＝残業なら、先頭の上がり(例「8)」)のみ赤太字でハイライト（要件2）。
           * インラインspanのみ＝セル寸法・印刷レイアウトは不変。前日入りで定時上がりを判定。 */
          var otLen = Sym.leadingNightOutOvertime(cells[String(d - 1)] || '', disp, ctx.symbols);
          if (otLen > 0) dispHtml = '<span class="ot-hl">' + ShiftEsc.esc(disp.slice(0, otLen)) + '</span>' + ShiftEsc.esc(disp.slice(otLen));
        }
        /* 大きくした字は内側の箱（fsv）にだけ当てる。マスそのものの字の大きさ・行の高さは今のまま（行の高さを変えないため・2026-12-02 本人指示） */
        if (fit && cls.indexOf(' multiduty') < 0) dispHtml = '<span class="fsv">' + dispHtml + '</span>';
        h += '<td class="' + cls + '" data-sid="' + ShiftEsc.esc(st.id) + '" data-div="' + ShiftEsc.esc(cDiv) +
          '" data-day="' + d + '" data-main="' + (cMain ? 1 : 0) + '"' + (toMain ? ' data-tomain="1"' : '') +
          (style ? ' style="' + ShiftEsc.esc(style) + '"' : '') + (tip ? ' title="' + ShiftEsc.esc(tip) + '"' : '') + '>' + dispHtml + '</td>';
      }
      return h;
    },

    /* デイサービス帯の直上に出す「訪問介護員の休み数」集計行（画面確認用・@media print で非表示）。
     * group='visit'（夜勤・デイ除外）の主セルが休系(休/公/希/有/欠＝有休・希望休も算入)の人数を日別に表示。 */
    summaryRow: function (days) {
      var ctx = this.ctx;
      var Agg = (typeof window !== 'undefined' && window.ShiftAggregate) ? window.ShiftAggregate : null;
      var isOff = function (v) { return isOffValue(v, ctx.symbols) || isKetsu_(v); };
      var isVis = ctx.isVisible || function (st) { return st.active !== false; };
      var counts = Agg
        ? Agg.countVisitOffDays(ctx.staff, ctx.sched.cells, days, isOff, isVis)
        : (function () { var c = []; for (var d = 1; d <= days; d++) c[d] = 0; return c; })();
      var h = '<tr class="summaryrow noprint">';
      h += '<td class="namecell sticky1" style="left:0">訪問 休み数</td>';
      h += '<td class="divcell sticky2" style="left:100px">休系</td>';
      for (var d = 1; d <= days; d++) {
        var dow = new Date(ctx.year, ctx.month - 1, d).getDay();
        var cc = 'sumdaycell' + (dow === 0 ? ' sun' : (dow === 6 ? ' sat' : '')) + (d === days ? ' lastday' : '');
        h += '<td class="' + cc + '">' + counts[d] + '</td>';
      }
      h += '<td class="pcol"></td><td class="pcol"></td><td class="pcol"></td><td class="pcol"></td><td class="pcol"></td><td class="pcol"></td><td class="pcol"></td>';
      h += '<td class="notecell noprint"></td><td class="notecell noprint"></td>';
      h += '</tr>';
      return h;
    },

    footRows: function (days) {
      var ctx = this.ctx;
      var h = '';
      var cats = [{ k: 'early', label: '早番' }, { k: 'late', label: '遅番' }];
      for (var c = 0; c < cats.length; c++) {
        var cat = cats[c];
        var mn = (ctx.sched.monthNeeds || {})[cat.k];
        h += '<tr class="needsrow"><td class="sticky1" style="left:0">' + cat.label + ' 必要数</td>' +
          '<td class="sticky2" style="left:100px" title="前提数: ひと月一括の必要数（日別はその右で個別変更可）">' +
          '<input class="need monthneed" type="number" min="0" max="9" data-cat="' + cat.k + '" value="' + (typeof mn === 'number' ? mn : '') + '" placeholder="前提"></td>';
        for (var d = 1; d <= days; d++) {
          var need = needOf(ctx, d, cat.k);
          var dn = ctx.sched.dailyNeeds || {};
          var isOvr = dn[d] && typeof dn[d][cat.k] === 'number';
          h += '<td><input class="need' + (isOvr ? ' ovr' : '') + '" type="number" min="0" max="9" data-day="' + d + '" data-cat="' + cat.k + '" value="' + need + '" title="' + (isOvr ? '個別設定（前提数より優先）' : '前提数から反映') + '"></td>';
        }
        h += '<td colspan="9"></td></tr>';
        h += '<tr class="remainrow"><td class="sticky1" style="left:0">' + cat.label + ' 残</td><td class="sticky2" style="left:100px"></td>';
        for (var d2 = 1; d2 <= days; d2++) {
          var need2 = needOf(ctx, d2, cat.k);
          var asg = ctx.counts[d2] ? ctx.counts[d2][cat.k] : 0;
          var rem = need2 - asg;
          var cls = rem > 0 ? 'remain-ok' : (rem === 0 ? 'remain-zero' : 'remain-minus');
          h += '<td class="' + cls + '" title="割当 ' + asg + '/' + need2 + '">' + rem + '</td>';
        }
        h += '<td colspan="9"></td></tr>';
      }
      return h;
    },

    /* デイサービス欄の最下部に出す「職種別 出勤者数」集計3行（介護士数/看護師数/合計数）＝現場が言う「人数確認欄」。
     * デイ所属の主セル＋他部署(施設/訪問)の通所応援(subCells['通所'])を職種別に合算する。
     *
     * 出力先（2026-08-03 に分割印刷へ追加）:
     *   画面        … 従来どおり常時。noprint を付けて @media print / printsim では隠す
     *   A3縦2分割   … dayRange 非null で呼ばれる。noprint を付けず、そのページの日付範囲だけを出す
     *   A3横・行政  … 呼び出し側(buildSheet)がそもそも呼ばない＝生成結果は従来と1文字も変わらない
     * printMode=true では集計列(pcol)・連絡列(notecell)を出さない。出すと列数が他行とずれて
     * table-layout:fixed の列幅が破綻する（印刷用DOMは氏名+区分+日付のみで構成されているため）。 */
    daySummaryRows: function (days, printMode, dayRange) {
      var ctx = this.ctx;
      var pm = printMode || false;
      var from = dayRange ? dayRange[0] : 1;
      var to = dayRange ? dayRange[1] : days;
      var Agg = (typeof window !== 'undefined' && window.ShiftAggregate) ? window.ShiftAggregate : null;
      if (!Agg || !Agg.countDaycareByProfession) return '';
      var isNurse = function (st) {
        var q = (st && st.qualifications) || [];
        return q.indexOf('看護師') >= 0 || q.indexOf('准看護師') >= 0;
      };
      var isWork = function (v) {
        if (v === '' || v === null || v === undefined) return false;
        if (isMultiDuty(v)) return true;   /* 分割勤務(複数レンジ)は出勤 */
        var p = Sym.parseCell(v, ctx.symbols);
        for (var i = 0; i < p.parts.length; i++) { if (p.parts[i].kind === 'work') return true; }
        return false;
      };
      var isVis0 = ctx.isVisible || function (st) { return st.active !== false; };
      /* 氏名が「派遣」だけの仮の行はデイの人数に数えない（2026-12-21 本人指示「実際に勤務する方は氏名を入れる。派遣と入っている人は数えない」） */
      var isVis = function (st) { return !isPlaceholderStaff(st) && isVis0(st); };
      var counts = Agg.countDaycareByProfession(ctx.staff, ctx.sched.cells, ctx.sched.subCells, days, isNurse, isWork, isVis);
      var rows = [
        { key: 'care', helpKey: 'careHelp', label: '介護士数', cls: 'care' },
        { key: 'nurse', helpKey: 'nurseHelp', label: '看護師数', cls: 'nurse' },
        { key: 'total', helpKey: 'totalHelp', label: '合計数', cls: 'total' }
      ];
      var h = '';
      for (var r = 0; r < rows.length; r++) {
        var row = rows[r];
        h += '<tr class="daysumrow' + (pm ? '' : ' noprint') + ' ds-' + row.cls + '">';
        h += '<td class="namecell sticky1" style="left:0">' + row.label + '</td>';
        h += '<td class="divcell sticky2" style="left:100px">デイ</td>';
        for (var d = 1; d <= days; d++) {
          if (dayRange && (d < from || d > to)) continue;   /* 分割印刷の範囲外日はセルを出さない */
          var dow = new Date(ctx.year, ctx.month - 1, d).getDay();
          var cc = 'sumdaycell' + (dow === 0 ? ' sun' : (dow === 6 ? ' sat' : '')) + (d === to ? ' lastday' : '');
          /* 表示は「デイ所属＋ヘルプ」形式（例 3+1）。ヘルプ（施設/訪問メインの通所応援）が居る日だけ
           * 「+n」を付け、居ない日は従来どおり単独数字（2026-08-14・本人指示）。
           * counts[].care 等は合算のため、デイ所属ぶんは help を引いて求める。 */
          var cnt = counts[d] ? counts[d][row.key] : 0;
          var hlp = (counts[d] && counts[d][row.helpKey]) || 0;
          h += '<td class="' + cc + '">' + (hlp > 0 ? ((cnt - hlp) + '+' + hlp) : cnt) + '</td>';
        }
        if (!pm) {
          h += '<td class="pcol"></td><td class="pcol"></td><td class="pcol"></td><td class="pcol"></td><td class="pcol"></td><td class="pcol"></td><td class="pcol"></td>';
          h += '<td class="notecell noprint"></td><td class="notecell noprint"></td>';
        }
        h += '</tr>';
      }
      return h;
    },

    renderMetrics: function () {
      var ctx = this.ctx;
      var m = ctx.metrics;
      var bar = document.getElementById('metricsBar');
      var h = '';
      /* 行政報告用 訪問資格別 実働時間（①訪問総／②うち介福／③うち介福＋実務者）を、割合%のすぐ上に時間で表示（画面のみ・#metricsBarは印刷非表示） */
      h += '<div class="sumbox hl"><div class="k">(1) 訪問 総実働（行政報告）</div><div class="v">' + fmtH(m.visitTotalMin) + '<small>h</small></div></div>';
      h += '<div class="sumbox hl"><div class="k">(2) 介護福祉士（訪問・実働）</div><div class="v">' + fmtH(m.visitKaifukuMin) + '<small>h</small></div><div class="v"><small>割合 </small>' + m.kaifukuPctVisit + '<small>%</small></div></div>';
      h += '<div class="sumbox hl"><div class="k">(3) 介福＋実務者（訪問・実働）</div><div class="v">' + fmtH(m.visitKaifukuJitsumuMin) + '<small>h</small></div><div class="v"><small>割合 </small>' + m.kaifukuJitsumuPctVisit + '<small>%</small></div></div>';
      var divs = ['施設', '訪問', '通所'];
      for (var i = 0; i < divs.length; i++) {
        var v = m.fteByDivision[divs[i]];
        /* 様式1の数え方（2026-10-16）: 常勤（勤務形態 A）は実人数、ほかは1〜28日の時間で換算 */
        var fs = (m.fteStd && m.fteStd[divs[i]]) || null;
        h += '<div class="sumbox"><div class="k">常勤換算 ' + divs[i] + '（様式1・1〜28日）</div><div class="v">' + (v === undefined ? '0' : v) + '</div>' +
          (fs && fs.full ? '<div class="v"><small>常勤 ' + fs.full + '人＋換算 ' + fs.conv + '</small></div>' : '') + '</div>';
      }
      var shortage = 0;
      for (var d = 1; d <= ctx.days; d++) {
        if (needOf(ctx, d, 'early') - (ctx.counts[d] ? ctx.counts[d].early : 0) > 0) shortage++;
        if (needOf(ctx, d, 'late') - (ctx.counts[d] ? ctx.counts[d].late : 0) > 0) shortage++;
      }
      h += '<div class="sumbox' + (shortage ? ' warn' : '') + '"><div class="k">早遅 不足コマ</div><div class="v">' + shortage + '</div></div>';
      h += '<div class="sumbox' + (ctx.warnCount ? ' warn' : '') + '"><div class="k">警告</div><div class="v">' + ctx.warnCount + '</div></div>';
      bar.innerHTML = h;
    },

    /* ── イベント ── */
    bind: function (wrap) {
      var self = this;
      var table = wrap.querySelector('table');

      table.addEventListener('mousedown', function (e) {
        if (e.target.classList && (e.target.classList.contains('hidebtn') || e.target.classList.contains('showbtn'))) {
          e.preventDefault();
          var hide = e.target.classList.contains('hidebtn');
          self.ctx.onToggleDivision(e.target.getAttribute('data-sid'), e.target.getAttribute('data-div'), hide);
          return;
        }
        var td = closest(e.target, 'td');
        if (!td || !td.classList.contains('daycell')) return;
        e.preventDefault();
        hidePalette();
        var cell = cellOf(td);
        if (e.shiftKey && self.anchor && !pinHidesBetween(rowElOfCell(self.anchor), closest(td, 'tr'))) {
          self.sel = self.rangeFrom(self.anchor, cell);
        } else if (e.metaKey || e.ctrlKey) {
          self.sel.push(cell);
        } else {
          self.sel = [cell];
          self.anchor = cell;
        }
        self.dragging = true;
        self.applySelClass();
      });
      table.addEventListener('mouseover', function (e) {
        if (!self.dragging) return;
        var td = closest(e.target, 'td');
        if (!td || !td.classList.contains('daycell')) return;
        /* デイ固定の間、固定した区画をまたいでなぞると、固定の裏で見えない行まで選ばれるため広げない（反証レビュー 2026-12-02） */
        if (pinHidesBetween(rowElOfCell(self.anchor), closest(td, 'tr'))) return;
        self.sel = self.rangeFrom(self.anchor, cellOf(td));
        self.applySelClass();
      });
      /* document への mouseup は描画ごとに増殖しないよう一度だけ束縛（Gridは単一オブジェクト＝
       * self は常に同一・ハンドラは Grid 状態のみ参照するため再束縛不要）。リーク防止。 */
      if (!this._mouseupBound) {
        this._mouseupBound = true;
        document.addEventListener('mouseup', function () {
          if (!self.dragging) return;
          self.dragging = false;
          if (self.sel.length >= 1) self.showPalette();
        });
      }
      /* 入力パレットのウィンドウ外クリック/タップで閉じる。document へ一度だけ束縛（描画毎の増殖＝リーク防止）。
       * 厳密制御(要件): パレットが開いている間に「パレット外」を押下したら、その押下を消費して閉じるだけにする。
       *  - capture フェーズで table の mousedown より先に走り、stopPropagation で **セル選択(sel/dragging)を起こさない**
       *    ＝続く mouseup の再表示も発火しない＝「閉じた直後に意図せず別ウィンドウが開く」を根絶。
       *  - preventDefault でタッチの合成 mouse/click を抑止（iPad で下セルが反応しない）。
       *  - 次に明示的にセルをクリックした時に初めて開く（パレット閉時はこのハンドラは即 return＝通常動作）。
       * mousedown(iOSは非clickable領域で非合成)に加え touchstart も束縛＝iPad対応。
       * パレット内(pal.contains)は消費しない＝記号/色/入力/閉じる/Esc は不変。CLAUDE.md §0 の hidebtn/showbtn は
       * パレット閉時は通常動作（パレット開時の最初の押下は閉じるだけ＝意図どおり）。 */
      if (!this._outsideCloseBound) {
        this._outsideCloseBound = true;
        var outsideClose = function (e) {
          var pal = document.getElementById('palette');
          if (!pal || pal.style.display !== 'block') return;   /* 閉じている時は通常動作（介入しない） */
          if (pal.contains(e.target)) return;                  /* パレット内(記号/色/入力/ボタン)は閉じない */
          /* §0永久保護: 非表示/再表示トグル(hidebtn/showbtn)は常時動作。伝播・既定動作を止めず
           * （stopPropagation/preventDefault しない）、パレットだけ閉じて table の mousedown に
           * トグルを実行させる＝同一押下で「閉じる＋トグル」が成立（デスクトップ/合成タッチ両対応）。 */
          if (e.target && e.target.classList &&
              (e.target.classList.contains('hidebtn') || e.target.classList.contains('showbtn'))) {
            hidePalette();
            return;
          }
          if (e.stopPropagation) e.stopPropagation();          /* table mousedown へ伝播させない＝セル選択/再表示を阻止 */
          if (e.preventDefault) e.preventDefault();            /* タッチの合成 mouse/click 抑止 */
          hidePalette();                                       /* 外側押下を消費して閉じるだけ */
        };
        document.addEventListener('mousedown', outsideClose, true);
        document.addEventListener('touchstart', outsideClose, { capture: true, passive: false });
      }

      /* 必要数入力 */
      table.addEventListener('change', function (e) {
        var inp = e.target;
        if (!inp.classList || !inp.classList.contains('need')) return;
        if (inp.classList.contains('monthneed')) {
          self.ctx.onMonthNeedChange(inp.getAttribute('data-cat'),
            inp.value === '' ? null : parseInt(inp.value, 10));
        } else {
          self.ctx.onNeedChange(parseInt(inp.getAttribute('data-day'), 10),
            inp.getAttribute('data-cat'), parseInt(inp.value || '0', 10));
        }
      });

      /* 月次メモ・職員編集 */
      table.addEventListener('click', function (e) {
        var td = closest(e.target, 'td');
        if (!td) return;
        if (td.classList.contains('monthnote')) {
          self.ctx.onMonthNote(td.getAttribute('data-sid'));
        }
      });
      table.addEventListener('dblclick', function (e) {
        var td = closest(e.target, 'td');
        if (td && td.classList.contains('namecell')) {
          self.ctx.onStaffEdit(td.getAttribute('data-sid'));
        }
      });

      /* 並べ替えドラッグ */
      table.addEventListener('dragstart', function (e) {
        var td = closest(e.target, 'td');
        self._dragSrcTr = td ? closest(td, 'tr') : null;
        if (td && td.classList.contains('namecell')) {
          e.dataTransfer.setData('text/plain', td.getAttribute('data-sid'));
          e.dataTransfer.effectAllowed = 'move';
        }
      });
      table.addEventListener('dragover', function (e) {
        var tr = closest(e.target, 'tr');
        /* デイ固定の間、固定した区画をまたいで落とすと、見えない行ではなく固定したデイの行に落ちて群が変わるため落とさせない（反証レビュー 2026-12-02） */
        if (tr && tr.getAttribute('data-sid') && pinHidesBetween(self._dragSrcTr, tr)) { markDragRow(null); return; }
        if (tr && tr.getAttribute('data-sid')) { e.preventDefault(); markDragRow(tr); }
      });
      table.addEventListener('drop', function (e) {
        var tr = closest(e.target, 'tr');
        markDragRow(null);
        if (!tr || !tr.getAttribute('data-sid')) return;
        if (pinHidesBetween(self._dragSrcTr, tr)) return;
        e.preventDefault();
        var sid = e.dataTransfer.getData('text/plain');
        var before = tr.getAttribute('data-sid');
        if (sid && before && sid !== before) self.ctx.onReorder(sid, before);
      });
    },

    rangeFrom: function (a, b) {
      var rows = this.visibleRows;
      var ri1 = rowIndexOf(rows, a), ri2 = rowIndexOf(rows, b);
      if (ri1 < 0 || ri2 < 0) return [b];
      var r1 = Math.min(ri1, ri2), r2 = Math.max(ri1, ri2);
      var d1 = Math.min(a.day, b.day), d2 = Math.max(a.day, b.day);
      var out = [];
      for (var r = r1; r <= r2; r++) {
        for (var d = d1; d <= d2; d++) {
          out.push({ sid: rows[r].sid, div: rows[r].div, day: d, isMain: rows[r].isMain });
        }
      }
      return out;
    },

    applySelClass: function () {
      var tds = document.querySelectorAll('#gridWrap td.daycell.sel');
      for (var i = 0; i < tds.length; i++) tds[i].classList.remove('sel');
      for (var j = 0; j < this.sel.length; j++) {
        var c = this.sel[j];
        var td = document.querySelector('#gridWrap td.daycell[data-sid="' + ShiftIds.cssAttr(c.sid) + '"][data-div="' + ShiftIds.cssAttr(c.div) + '"][data-day="' + ShiftIds.cssAttr(c.day) + '"]');
        if (td) td.classList.add('sel');
      }
    },

    /* ── パレット ── */
    showPalette: function () {
      var ctx = this.ctx;
      var self = this;
      if (ctx.isLocked) { if (ctx.onLockedEdit) ctx.onLockedEdit(); return; }  /* ロック中は入力パレットを開かない */
      if (this.sel.length === 0) return;
      var last = this.sel[this.sel.length - 1];
      var td = document.querySelector('#gridWrap td.daycell[data-sid="' + ShiftIds.cssAttr(last.sid) + '"][data-div="' + ShiftIds.cssAttr(last.div) + '"][data-day="' + ShiftIds.cssAttr(last.day) + '"]');
      if (!td) return;
      var staff = findStaff(ctx.staff, last.sid);
      /* 許可パターンは入力補助＝月凍結スナップショットの古い設定でなく、マスタ(masterStaff)の現在値で解決する。
       * マスタ不在(退職等)はスナップショットの職員へフォールバック。非スナップショット月は同一配列でno-op。 */
      var allowSrc = (ctx.masterStaff && findStaff(ctx.masterStaff, last.sid)) || staff;
      var allowed = allowedSymbols(allowSrc, ctx.symbols);
      var pal = document.getElementById('palette');
      var h = '';
      if (this.sel.length > 1) h += '<div class="pal-section">' + this.sel.length + 'セルに一括入力</div>';
      /* コピー・貼り付け（2026-12-02 本人指示）: 選んだマスを写し、別のマスを選んで貼る。キーボードの Cmd/Ctrl＋C・V と同じ控えを使う */
      var cl = this.clip;
      h += '<div class="pal-actions pal-clip"><button data-act="copy">📋 コピー</button>' +
        '<button data-act="paste"' + (cl ? '' : ' disabled') + ' title="' + (cl ? ShiftEsc.esc('控え: ' + cl.rows + '行×' + cl.cols + '日') : '先にコピーしてください') + '">📥 貼り付け' +
        (cl ? '（' + (cl.rows * cl.cols === 1 ? '1マス' : cl.rows + '行×' + cl.cols + '日') + '）' : '') + '</button></div>';
      var recentForStaff = this.recentSyms[last.sid] || [];   /* 職員別の最近使用（他職員には出さない） */
      if (recentForStaff.length) {
        h += '<div class="pal-section">最近使用</div>';
        for (var r = 0; r < recentForStaff.length; r++) {
          h += '<span class="symbtn" data-v="' + ShiftEsc.esc(recentForStaff[r]) + '">' + ShiftEsc.esc(recentForStaff[r]) + '</span>';
        }
      }
      h += '<div class="pal-section">勤務</div>';
      for (var i = 0; i < allowed.length; i++) {
        var s = allowed[i];
        if (s.type === 'off' || s.type === 'paidOff' || s.type === 'publicOff') continue;
        h += '<span class="symbtn" data-v="' + ShiftEsc.esc(s.code) + '" title="' + ShiftEsc.esc(s.label || '') + '"' +
          (s.color ? ' style="background:' + ShiftEsc.esc(s.color) + '"' : '') + '>' + ShiftEsc.esc(s.code) + '</span>';
      }
      h += '<div class="pal-section">休み</div>';
      for (var j = 0; j < allowed.length; j++) {
        var s2 = allowed[j];
        if (s2.type !== 'off' && s2.type !== 'paidOff' && s2.type !== 'publicOff') continue;
        h += '<span class="symbtn" data-v="' + ShiftEsc.esc(s2.code) + '" title="' + ShiftEsc.esc(s2.label || '') + '">' + ShiftEsc.esc(s2.code) + '</span>';
      }
      h += '<input type="text" id="palFree" placeholder="直接入力（例 9-12, 8)(22）— Enterで確定">';
      h += '<div class="pal-section">セルの色（使った色は下に残ります）</div><div class="palcolors">';
      var recents = ctx.recentColors || [];
      for (var rc = 0; rc < recents.length; rc++) {
        h += '<span class="colorsw" data-c="' + ShiftEsc.esc(recents[rc]) + '" style="background:' + ShiftEsc.esc(recents[rc]) + '" title="' + ShiftEsc.esc(recents[rc]) + '"></span>';
      }
      h += '<input type="color" id="palColor" value="' + ShiftEsc.esc(recents[0] || '#fff3a0') + '" title="新しい色を選ぶ">';
      h += '<button class="palcolbtn" data-act="paint">塗る</button><button class="palcolbtn" data-act="uncolor">色なし</button></div>';
      h += '<div class="pal-actions"><button data-act="bold"><b>太字</b> 切替</button><button data-act="clear">記号クリア</button><button data-act="close">閉じる</button></div>';
      pal.innerHTML = h;
      pal.style.display = 'block';
      var rect = td.getBoundingClientRect();
      var px = rect.left + window.pageXOffset;
      var py = rect.bottom + window.pageYOffset + 2;
      if (px + 300 > document.documentElement.clientWidth) px = document.documentElement.clientWidth - 310;
      pal.style.left = px + 'px';
      pal.style.top = py + 'px';

      pal.onclick = function (e) {
        var b = closest(e.target, '.symbtn');
        if (b) { self.applyValue(b.getAttribute('data-v')); return; }
        var sw = closest(e.target, '.colorsw');
        if (sw) { self.applyColor(sw.getAttribute('data-c')); return; }
        var act = closest(e.target, 'button');
        if (act) {
          var a = act.getAttribute('data-act');
          if (a === 'clear') { self.applyValue(''); return; }
          if (a === 'copy') { hidePalette(); self.copySel_(); return; }
          if (a === 'paste') { hidePalette(); self.pasteClip_(); return; }
          if (a === 'paint') { self.applyColor(pal.querySelector('#palColor').value); return; }
          if (a === 'uncolor') { self.applyColor(null); return; }
          if (a === 'bold') { hidePalette(); self.ctx.onCellsBold(self.sel.slice()); return; }
          hidePalette();
        }
      };
      var free = pal.querySelector('#palFree');
      free.onkeydown = function (e) {
        if (e.key === 'Enter') {
          /* 直接入力した勤務パターンを、その職員の許可パターンへ自動追加（未登録範囲は記号登録＋制限職員のみallowedに追加）。
           * ＝制限職員は入力した本人のパレット/マスタにのみ出る（他の制限職員には出ない）。全て許可職員は据置＝全記号どおり出る。 */
          try { if (self.ctx.onDirectPattern) self.ctx.onDirectPattern(self.selSids(), free.value); } catch (eDP) {}
          self.applyValue(free.value);
        }
        if (e.key === 'Escape') hidePalette();
      };
    },

    applyColor: function (c) {
      hidePalette();
      this.ctx.onCellsColor(this.sel.slice(), c);
    },

    /* 選択セルの職員id（重複除去） */
    selSids: function () {
      var out = [], seen = {}, k;
      for (k = 0; k < this.sel.length; k++) {
        var sid = this.sel[k].sid;
        if (sid && !seen[sid]) { seen[sid] = 1; out.push(sid); }
      }
      return out;
    },
    /* 職員別の最近使用へ追加（先頭・重複除去・最大6） */
    pushRecent_: function (sid, v) {
      if (!sid || v === '') return;
      var list = this.recentSyms[sid] || (this.recentSyms[sid] = []);
      var idx = list.indexOf(v);
      if (idx >= 0) list.splice(idx, 1);
      list.unshift(v);
      if (list.length > 6) list.pop();
    },
    applyValue: function (v) {
      hidePalette();
      if (v !== '') {
        var sids = this.selSids();
        for (var k = 0; k < sids.length; k++) this.pushRecent_(sids[k], v);   /* 職員別に記録（全員漏れ防止） */
      }
      this.ctx.onCellsChange(this.sel.slice(), v);
    },

    /* ── キーボード・コピペ ── */
    initGlobal: function () {
      var self = this;
      if (this._globalBound) return; /* 二重束縛防止（document/keydown/copy/paste の重複登録を予防） */
      this._globalBound = true;
      document.addEventListener('keydown', function (e) {
        if (document.getElementById('view-grid').classList.contains('on') === false) return;
        /* 窓（dialog）が開いている間は表のキー操作を止める（窓の後ろで選んでいたマスが Delete で消えていた・反証レビュー 2026-12-02） */
        if (document.querySelector('dialog[open]')) return;
        var tag = (e.target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (!self.anchor) return;
        var rows = self.visibleRows;
        var ri = rowIndexOf(rows, self.anchor);
        var moved = false;
        if (e.key === 'ArrowLeft') { self.anchor.day = Math.max(1, self.anchor.day - 1); moved = true; }
        else if (e.key === 'ArrowRight') { self.anchor.day = Math.min(self.ctx.days, self.anchor.day + 1); moved = true; }
        /* 上下で移る時は行の「主セルか」も持つ（落とすと主の区分の副セルへ書き、画面に出ないのに集計に入っていた・反証レビュー 2026-12-02） */
        else if (e.key === 'ArrowUp' && ri > 0) { self.anchor = { sid: rows[ri - 1].sid, div: rows[ri - 1].div, day: self.anchor.day, isMain: rows[ri - 1].isMain }; moved = true; }
        else if (e.key === 'ArrowDown' && ri >= 0 && ri < rows.length - 1) { self.anchor = { sid: rows[ri + 1].sid, div: rows[ri + 1].div, day: self.anchor.day, isMain: rows[ri + 1].isMain }; moved = true; }
        else if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault(); self.ctx.onCellsChange(self.sel.slice(), ''); return;
        } else if (e.key === 'Enter') {
          e.preventDefault(); self.showPalette(); return;
        } else if (e.key === 'Escape') { hidePalette(); return; }
        if (moved) {
          e.preventDefault();
          hidePalette();
          self.sel = [self.anchor];
          self.applySelClass();
        }
      });

      document.addEventListener('copy', function (e) {
        if (!gridActive() || self.sel.length === 0) return;
        e.preventDefault();
        var tsv = self.selectionTSV();
        e.clipboardData.setData('text/plain', tsv);
        self.setClip_(tsv);   /* 記号の一覧の「貼り付け」でも使えるように同じ控えを持つ */
      });
      document.addEventListener('paste', function (e) {
        if (!gridActive() || !self.anchor) return;
        var tag = (e.target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea') return;
        e.preventDefault();
        var text = e.clipboardData.getData('text/plain');
        self.pasteTSV(text);
      });
    },

    selectionTSV: function () {
      var rows = this.visibleRows;
      var byRow = {};
      var minD = 99, maxD = 0, minR = 1e9, maxR = -1;
      for (var i = 0; i < this.sel.length; i++) {
        var c = this.sel[i];
        var ri = rowIndexOf(rows, c);
        if (ri < 0) continue;
        if (!byRow[ri]) byRow[ri] = {};
        byRow[ri][c.day] = true;
        if (c.day < minD) minD = c.day; if (c.day > maxD) maxD = c.day;
        if (ri < minR) minR = ri; if (ri > maxR) maxR = ri;
      }
      var out = [];
      for (var r = minR; r <= maxR; r++) {
        var line = [];
        for (var d = minD; d <= maxD; d++) {
          line.push(this.cellValue(rows[r], d));
        }
        out.push(line.join('\t'));
      }
      return out.join('\n');
    },

    cellValue: function (row, day) {
      var sched = this.ctx.sched;
      /* 夜勤者の施設の休みは訪問の行に寄せて出す（dayCells）。写す時も見えているとおりにする＝
       * 訪問の行はその休みを返し、施設の行は空を返す（両方に同じ休みを写すと、貼った先で2つ入り有給・実働が倍に数えられる・反証レビュー 2026-12-02） */
      var mv = (sched.cells[row.sid] || {})[String(day)] || '';
      var subV = sched.subCells[row.sid] || {};
      var stN = findStaff(this.ctx.staff || [], row.sid);
      var shifted = nightShifts(stN, sched, day, this.ctx.symbols, this.ctx.revealHidden);
      if (row.isMain) return shifted ? '' : mv;
      var sv = (subV[row.div] || {})[String(day)] || '';
      if (shifted && row.div === '訪問') return mv;
      return sv;
    },

    /* アプリの中のコピーの控え（2026-12-02 本人指示）。画面を開いている間だけメモリに持つ（端末に残さない） */
    clip: null,
    setClip_: function (tsv) {
      var lines = String(tsv).split('\n');
      this.clip = { text: String(tsv), rows: lines.length, cols: lines[0].split('\t').length };
    },
    copySel_: function () {
      if (!this.sel.length) return false;
      var tsv = this.selectionTSV();
      this.setClip_(tsv);
      /* 端末のクリップボードにも写す（Excel などへ貼れる）。使えない時は控えだけ */
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(tsv).catch(function () {}); } catch (e) {}
      var c = this.clip;
      if (this.ctx.onNotice) this.ctx.onNotice((c.rows * c.cols === 1 ? '1マス' : c.rows + '行×' + c.cols + '日') + 'をコピーしました。貼り付け先のマスを選んで「📥 貼り付け」（または Cmd/Ctrl＋V）');
      return true;
    },
    /* 控えを貼る。1マスの控えを複数のマスへ貼る時は、選んだマス全部に同じ値を入れる。
     * それ以外は選んだ範囲の左上から、写した形のまま貼る（キーボードの貼り付けと同じ書き込みの道） */
    pasteClip_: function () {
      var c = this.clip;
      if (!c) { if (this.ctx.onNotice) this.ctx.onNotice('先にマスを選んで「📋 コピー」を押してください'); return false; }
      if (!this.sel.length) return false;
      if (c.rows === 1 && c.cols === 1 && this.sel.length > 1) {
        this.ctx.onCellsChange(this.sel.slice(), c.text);
        return true;
      }
      var rows = this.visibleRows, best = null, bri = 1e9, k;
      for (k = 0; k < this.sel.length; k++) {
        var ri = rowIndexOf(rows, this.sel[k]);
        if (ri < 0) continue;
        if (ri < bri || (ri === bri && this.sel[k].day < best.day)) { bri = ri; best = this.sel[k]; }
      }
      var minDay = best ? best.day : 0;
      for (k = 0; k < this.sel.length; k++) { if (rowIndexOf(rows, this.sel[k]) >= 0 && this.sel[k].day < minDay) minDay = this.sel[k].day; }
      if (!best) return false;
      this.pasteTSV(c.text, { sid: best.sid, div: best.div, day: minDay }, true);
      return true;
    },

    pasteTSV: function (text, at, exact) {
      var rows = this.visibleRows;
      var start = at || this.anchor;
      var ri = rowIndexOf(rows, start);
      if (ri < 0) return;
      var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
      /* デイ固定の裏に隠れて見えない行をまたいで貼らない（見えない行まで書いてしまう・反証レビュー 2026-12-02） */
      var lastRi = Math.min(rows.length - 1, ri + lines.length - 1 - (!exact && lines[lines.length - 1] === '' ? 1 : 0));
      if (lastRi > ri && pinHidesBetween(rowElOfCell(rows[ri]), rowElOfCell(rows[lastRi]))) {
        if (this.ctx.onNotice) this.ctx.onNotice('デイ固定の裏に隠れた行にかかるため貼りませんでした。表をいちばん下まで送るか、デイ固定を外してから貼ってください');
        return;
      }
      var changes = [];
      for (var l = 0; l < lines.length; l++) {
        if (ri + l >= rows.length) break;
        if (!exact && lines[l] === '' && l === lines.length - 1) break;   /* 外から貼った文の末尾の改行（アプリの控えは最後の空の行も貼る） */
        var vals = lines[l].split('\t');
        for (var c = 0; c < vals.length; c++) {
          var day = start.day + c;
          if (day > this.ctx.days) break;
          changes.push({ cell: { sid: rows[ri + l].sid, div: rows[ri + l].div, day: day, isMain: rows[ri + l].isMain }, value: vals[c] });
        }
      }
      this.ctx.onPaste(changes);
    }
  };

  /* ── ヘルパ ── */
  function dowCls(dow) { return dow === 0 ? 'sun' : (dow === 6 ? 'sat' : ''); }
  /* 表示幅の概算（全角=2・半角=1） */
  /* マスの字の大きさ（px）。「9-12」の大きさ（マスの幅に収まる大きさ）を上限にそろえ、それより長い記号は
   * マスの幅に収まるまで小さくする（2026-12-02 本人指示「9-12 の文字サイズくらいで統一」「8:30-17:30 のはみ出しも直す」）。
   * 字の幅は画面の書体で一度だけ測って控える（記号の種類は少ない）。測れない所（試験など）では 0＝今のまま */
  var FIT_MIN_PX = 7, FIT_CAP_PX = 16.5, fitCache_ = {}, fitCtx_ = null, fitFam_ = 'sans-serif';   /* 上限 16.5px＝1つ前の版で「9-12」が出ていた大きさ */
  var FIT_CAP_PRINT_PX = 21;   /* 印刷だけの上限（行の高さ 26px の中に収まる大きさ。行の高さは line-height:0 で変わらない・2026-12-03 本人指示） */
  var FIT_TIGHT_BELOW_PX = 10, FIT_TIGHT_EM = 0.1;   /* 10px より小さくなる長い記号（8:30-17:30 など）は字の間を 0.1 字ぶん詰めて大きくする（2026-12-02 本人指示） */
  function fitRaw_(s, bold) {
    if (!fitCtx_ && typeof document !== 'undefined' && document.createElement) {
      var cv = document.createElement('canvas');
      fitCtx_ = cv && cv.getContext ? cv.getContext('2d') : null;
      if (fitCtx_) fitFam_ = (typeof getComputedStyle === 'function' && document.body) ? getComputedStyle(document.body).fontFamily : 'sans-serif';
    }
    if (!fitCtx_) return 0;
    /* 普通の太さで測り、幅に 3px の余りを残す（残業の赤太字は頭の数字だけなので収まる）。日付・曜日の見出しは太字なので太字で測る */
    fitCtx_.font = (bold ? '700 ' : '') + '100px ' + fitFam_;
    return fitCtx_.measureText(s).width;
  }
  /* 日付・曜日の見出しのマス（2026-12-04 本人指示「各人シフトのマスの中と同じ程度の大きさに」）。マスと同じ幅・上限で太字を測り、
   * 中の箱（.hfv）の字だけを大きくする。箱の行の高さは 0 にして、見出しの行の高さ・列の幅・用紙への収め方は今のまま。測れない時は今のまま */
  /* fixedPx: 日付は表の中でそろえた大きさを渡す（-1＝そろえられないので今のまま）。曜日は渡さず1字ずつ測る */
  function headFitTh_(cls, attr, text, fitW, fitCap, fixedPx) {
    var px = fixedPx;
    if (px === undefined) {
      var fit = cellFitPx_(String(text), fitW || 46, fitCap || FIT_CAP_PX, true);   /* 上限もマスと同じ（画面 16.5px・印刷 21px）。見出しの行はマスより低いが、箱の行の高さは 0 なので行は伸びない */
      px = (!fit || fit.tight) ? -1 : fit.px;   /* 字の間を詰めないと入らない時は今のまま */
    }
    if (!(px > 0)) return '<th class="' + cls + '"' + attr + '>' + ShiftEsc.esc(String(text)) + '</th>';
    return '<th class="' + cls + ' hfit"' + attr + ' style="--fs:' + px + 'px"><span class="hfv">' + ShiftEsc.esc(String(text)) + '</span></th>';
  }
  /* { px: 字の大きさ, tight: 字の間を詰めるか }。測れない時は null＝今のまま */
  function cellFitPx_(s, FIT_W_PX, CAP_PX, bold) {
    var cap = CAP_PX || FIT_CAP_PX;
    var ck = FIT_W_PX + '|' + cap + '|' + (bold ? 'b|' : '') + s;
    if (Object.prototype.hasOwnProperty.call(fitCache_, ck)) return fitCache_[ck];
    var r = null;
    try {
      var w = fitRaw_(s, bold);
      if (w > 0) {
        var raw = FIT_W_PX * 100 / w, tight = false;
        if (raw < FIT_TIGHT_BELOW_PX) {
          var wt = w - FIT_TIGHT_EM * 100 * s.length;   /* 字の間を詰めた時の幅（字ごとに 0.1 字ぶん狭まる） */
          if (wt > 0) { raw = FIT_W_PX * 100 / wt; tight = true; }
        }
        r = { px: Math.max(FIT_MIN_PX, Math.floor(Math.min(cap, raw) * 2) / 2), tight: tight };
      }
    } catch (e) { r = null; }
    fitCache_[ck] = r;
    return r;
  }
  /* 勤務表の印刷に出さない職員か。マスタの「印刷に出す」（noPrint）が決まっていればそれ、
   * 決まっていない時は氏名に「タイミー」を含む人を出さない（2026-12-02 本人指示「タイミーの行は印刷しない」・ロックした月の名簿の写しにも効く） */
  function staffNoPrint(st) {
    if (st && typeof st.noPrint === 'boolean') return st.noPrint;
    return timeeRe_().test(String((st && st.name) || ''));
  }
  /* タイミー枠の氏名の判定（aggregate.js の TIMEE_NAME_RE を共用・2026-12-04）。部品が読めない時だけ同じ式で代わりに判定する */
  function timeeRe_() {
    var A = (typeof window !== 'undefined') ? window.ShiftAggregate : null;
    return (A && A.TIMEE_NAME_RE) || /タイミー/;
  }
  /* タイミー枠のマスの人数（数字でなければ null）。タイミー枠でない職員・部品が読めない時は null＝今までどおり */
  function timeeCountOf_(st, v, division, isMain) {
    var A = (typeof window !== 'undefined') ? window.ShiftAggregate : null;
    if (!A || !A.isTimeeStaff || !A.timeeCount || !A.timeeCountsRow || !A.isTimeeStaff(st)) return null;
    if (!A.timeeCountsRow(st, division, isMain)) return null;   /* 数えない行の数字は今までどおり赤くする */
    return A.timeeCount(v);
  }
  /* 記号の時間の1行（2026-12-04 本人指示「シフト表の右上・枠の直上に小さく1行」）。記号マスタから組み立てず、この文のまま出す */
  var SYM_TIMES_LINE = '早⇒7:00〜16:00　遅⇒12:00〜21:00　日1⇒8:00〜17:00　日2⇒8:30〜17:30　日3⇒9:00〜18:00';
  function dispLen(s) {
    var n = 0;
    for (var i = 0; i < s.length; i++) n += s.charCodeAt(i) > 255 ? 2 : 1;
    return n;
  }
  function hasAny(obj) { for (var k in obj) { if (obj[k] !== '') return true; } return false; }
  function fmtH(min) { return Math.round(min / 60 * 100) / 100; }
  function divTitle(t) {
    if (!t) return '';
    var parts = [];
    for (var dv in t.divMin) parts.push(dv + ' ' + fmtH(t.divMin[dv]) + 'h');
    return ShiftEsc.esc(parts.join(' / '));
  }
  function needOf(ctx, day, cat) {
    var dn = ctx.sched.dailyNeeds || {};
    if (dn[day] && typeof dn[day][cat] === 'number') return dn[day][cat];
    var mn = ctx.sched.monthNeeds || {};
    if (typeof mn[cat] === 'number') return mn[cat];
    var dow = new Date(ctx.year, ctx.month - 1, day).getDay();
    var wd = ctx.settings.weekdayNeeds || {};
    return wd[dow] && typeof wd[dow][cat] === 'number' ? wd[dow][cat] : 0;
  }
  function closest(el, selOrCls) {
    while (el && el !== document) {
      if (selOrCls.charAt(0) === '.') {
        if (el.classList && el.classList.contains(selOrCls.slice(1))) return el;
      } else if (el.tagName && el.tagName.toLowerCase() === selOrCls) return el;
      el = el.parentNode;
    }
    return null;
  }
  function cellOf(td) {
    return {
      sid: td.getAttribute('data-sid'), div: td.getAttribute('data-div'),
      day: parseInt(td.getAttribute('data-day'), 10),
      isMain: td.getAttribute('data-main') === '1'
    };
  }
  function rowIndexOf(rows, c) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].sid === c.sid && rows[i].div === c.div) return i;
    }
    return -1;
  }
  function findStaff(list, sid) {
    for (var i = 0; i < list.length; i++) { if (list[i].id === sid) return list[i]; }
    return null;
  }
  function allowedSymbols(staff, symbols) {
    var out = [];
    var allow = staff && staff.allowedSymbols && staff.allowedSymbols.length ? staff.allowedSymbols : null;
    for (var i = 0; i < symbols.length; i++) {
      if (symbols[i].disabled) continue;
      if (allow && allow.indexOf(symbols[i].code) < 0) continue;
      out.push(symbols[i]);
    }
    /* 休み記号は常に入力可能にする */
    if (allow) {
      for (var j = 0; j < symbols.length; j++) {
        var t = symbols[j].type;
        if ((t === 'off' || t === 'paidOff' || t === 'publicOff') && out.indexOf(symbols[j]) < 0 && !symbols[j].disabled) out.push(symbols[j]);
      }
    }
    return out;
  }
  function matchSymbol(symbols, v) {
    var norm = Sym.normalizeCell(v);
    if (Sym.ALIASES[norm]) norm = Sym.ALIASES[norm];
    for (var i = 0; i < symbols.length; i++) {
      if (symbols[i].disabled) continue;   /* 無効化した記号はセル色/太字/文字色を適用しない（無効化を反映） */
      if (Sym.normalizeCell(symbols[i].code) === norm) return symbols[i];
    }
    return null;
  }
  function isOffValue(v, symbols) {
    var p = Sym.parseCell(v, symbols);
    for (var i = 0; i < p.parts.length; i++) {
      var k = p.parts[i].kind;
      if (k === 'off' || k === 'paidOff' || k === 'publicOff') return true;
    }
    return false;
  }
  /* 「純粋な休系」判定: 全パートが休系(off/paidOff/publicOff)＝勤務系(work/nightIn/nightOut)を1つも含まない。
   * 夜勤者の休系を訪問行へ寄せる判定に使う(要件2)。「7)(有」(夜勤明け＋有)は勤務系を含むため false＝寄せない。
   * 「欠」は既定記号に無くパース不能のため isKetsu_ で別途休系扱い。 */
  function isPureOffValue(v, symbols) {
    if (isKetsu_(v)) return true;
    var p = Sym.parseCell(v, symbols);
    if (p.parts.length === 0) return false;
    for (var i = 0; i < p.parts.length; i++) {
      var k = p.parts[i].kind;
      if (k !== 'off' && k !== 'paidOff' && k !== 'publicOff') return false;
    }
    return true;
  }
  /* 夜勤者の施設の行から訪問の行へ寄せて出す休み（2026-12-02 本人の報告で絞った）:
   * 休み・公休・希望休・明け・欠勤だけでできた値（isPureOffValue）で、有給（paidOff）を含まず、括弧（夜勤の入り・明けの印）を含まないもの。
   * 有給「有」・「有)」「(有」「有)(」などは入れた行に出す（施設の行に入れた有給が訪問の行へ移って見えていた） */
  function isNightShiftedOff(v, symbols) {
    if (!v || !isPureOffValue(v, symbols)) return false;
    if (/[()（）]/.test(String(v))) return false;
    if (isKetsu_(v)) return true;
    var p = Sym.parseCell(v, symbols);
    for (var i = 0; i < p.parts.length; i++) { if (p.parts[i].kind === 'paidOff') return false; }
    return true;
  }
  /* その日の主セル（施設）の休みを訪問の行へ寄せて出すか（表示・写す値・書き込み先が同じ答えを使う・反証レビュー 2026-12-02）:
   * 夜勤者で主区分が施設・訪問の行が画面に出ている（非表示でない、または「非表示行を表示」中）・訪問の行がその日空・主セルが寄せる休み。
   * 主区分が通所・訪問の夜勤者、訪問の行を隠した夜勤者は寄せない（入れた行にそのまま出す＝見えない値を作らない） */
  function nightShifts(st, sched, day, symbols, reveal) {
    if (!st || st.group !== 'night' || (st.mainDivision || '施設') !== '施設') return false;
    if ((st.hiddenDivisions || []).indexOf('訪問') >= 0 && !reveal) return false;
    var dk = String(day);
    if ((((sched && sched.subCells) || {})[st.id] || {})['訪問'] && sched.subCells[st.id]['訪問'][dk]) return false;
    var mv = (((sched && sched.cells) || {})[st.id] || {})[dk] || '';
    return mv !== '' && isNightShiftedOff(mv, symbols);
  }
  /* 「欠」(欠勤)は既定記号に無くparseCellで休系判定されないため明示的に休系へ含める */
  function isKetsu_(v) {
    var n = Sym.normalizeCell(v);
    if (Sym.ALIASES[n]) n = Sym.ALIASES[n];
    return n === '欠';
  }
  /* 分割勤務セル判定: 時刻レンジ(例 7-9)が空白区切りで2つ以上＝1日複数勤務。2段表示の対象。
   * すべての非空トークンがレンジの場合のみ対象（「休 有」等の混在は対象外）。 */
  function isMultiDuty(v) {
    if (!v) return false;
    var parts = String(v).split(/[\s　]+/);
    var ranges = 0;
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] === '') continue;
      if (/^\d{1,2}(:\d{2})?-\d{1,2}(:\d{2})?$/.test(parts[i])) ranges++;
      else return false;
    }
    return ranges >= 2;
  }
  function normName(n) { return String(n).replace(/[\s　]+/g, ''); }
  function hidePalette() {
    var pal = document.getElementById('palette');
    if (pal) pal.style.display = 'none';
  }
  function gridActive() {
    return document.getElementById('view-grid').classList.contains('on');
  }
  /* デイ固定（2026-12-02）: 2つの行の片方だけが固定した区画（tr.dpin）にあり、固定の裏に隠れて見えない行が
   * その間にある時 true。固定した区画のすぐ上の行（固定しない最後の行）が固定の上端より下まで来ていれば、隠れた行がある。
   * 表をいちばん下まで送っていれば隠れた行は無く false＝今までどおり区画をまたいで操作できる。測れない時は false（今までどおり） */
  function pinHidesBetween(trA, trB) {
    try {
      if (!trA || !trB || !trA.classList || !trB.classList) return false;
      if (trA.classList.contains('dpin') === trB.classList.contains('dpin')) return false;
      var bc = document.body.classList;
      if (!bc.contains('daypin') || bc.contains('fitscreen') || bc.contains('printsim')) return false;
      var first = document.querySelector('#gridWrap tr.dpin');
      var above = first ? first.previousElementSibling : null;
      if (!above || !first.firstElementChild) return false;
      var pinTop = first.firstElementChild.getBoundingClientRect().top;
      return above.getBoundingClientRect().bottom > pinTop + 1;
    } catch (e) { return false; }
  }
  /* 選んだマス {sid, div, day} の行（tr）。見つからない時は null */
  function rowElOfCell(c) {
    if (!c) return null;
    try {
      var td = document.querySelector('#gridWrap td.daycell[data-sid="' + ShiftIds.cssAttr(c.sid) + '"][data-div="' + ShiftIds.cssAttr(c.div) + '"]');
      return td ? closest(td, 'tr') : null;
    } catch (e) { return null; }
  }
  function markDragRow(tr) {
    var prev = document.querySelector('#gridWrap tr.dragover');
    if (prev) prev.classList.remove('dragover');
    if (tr) tr.classList.add('dragover');
  }

  /* 氏名が「派遣」だけの仮の行（かっこ・空白は無視。「（派遣）」「派遣」）。実際に勤務する方は氏名で登録するので、この行はデイの人数・タイミーの数の計算に入れない（2026-12-21 本人指示） */
  function isPlaceholderStaff(st) {
    return String((st && st.name) || '').replace(/[\s\u3000（）()]/g, '') === '派遣';
  }
  /* デイ固定×非表示行を表示（2026-12-21 本人指示）: デイの区画が固定できる高さ（room）に入りきらない時、
   * デイの職員の行を固定した中の縦に送れる箱へ入れる。その箱の高さと、日付の再掲・帯も一緒に止めるかを決める。
   * 入力は表の中の長さ（px）: room＝止められる高さ・headH＝日付の再掲2行と帯・staffH＝職員の行の合計・sumH＝人数の3行・
   * minRowH＝箱に最低限見せる高さ（職員の行1行分）。
   * 戻り値: null＝箱を使わない（全部入る・箱に1行も入らない＝今までの止め方のまま）／{ heads: 再掲と帯も止めるか, boxH: 箱の高さ } */
  function dayPinBoxPlan(p) {
    if (!p) return null;
    var room = +p.room, headH = +p.headH || 0, staffH = +p.staffH || 0, sumH = +p.sumH || 0, minRowH = +p.minRowH || 0;
    if (!(room > 0) || !(staffH > 0) || !(minRowH > 0)) return null;
    if (headH + staffH + sumH <= room) return null;               /* 全部入る＝今までどおり全部を止める */
    var withHead = Math.floor(room - headH - sumH);
    if (withHead >= minRowH) return { heads: true, boxH: Math.min(withHead, Math.ceil(staffH)) };
    var noHead = Math.floor(room - sumH);
    if (noHead >= minRowH) return { heads: false, boxH: Math.min(noHead, Math.ceil(staffH)) };
    return null;                                                  /* 人数の3行と職員1行も入らない＝今までの止め方に任せる */
  }
  Grid.dayPinBoxPlan = dayPinBoxPlan;

  Grid.isPureOffValue = isPureOffValue;
  Grid.isNightShiftedOff = isNightShiftedOff;
  /* デイの人数の欄（daySummaryRows）と同じ「勤務か」「看護師か」の判定（タイミー介・看の自動の数が同じ数え方をするため・2026-12-10） */
  Grid.isDayWork = function (v, symbols) {
    if (v === '' || v === null || v === undefined) return false;
    if (isMultiDuty(v)) return true;
    var p = Sym.parseCell(v, symbols);
    for (var i = 0; i < p.parts.length; i++) { if (p.parts[i].kind === 'work') return true; }
    return false;
  };
  Grid.isPlaceholderStaff = isPlaceholderStaff;
  Grid.isDayNurse = function (st) {
    var q = (st && st.qualifications) || [];
    return q.indexOf('看護師') >= 0 || q.indexOf('准看護師') >= 0;
  };
  Grid.nightShifts = nightShifts;   /* 寄せる休みの物差し（dayCells・cellValue・app.js の putCell_ で同じものを使う） */   /* app.js の夜勤の書き込み先の判定が同じ物差しを使う（2026-12-02） */
  Grid.staffNoPrint = staffNoPrint;
  Grid.SYM_TIMES_LINE = SYM_TIMES_LINE;   /* 画面の1行・A3横の題の右（app.js）・A3縦2分割の題の行の中（buildSheet）が同じ文を使う */
  window.ShiftGrid = Grid;
})();
/* ===== src/ui/master.js ===== */
/* master.js — マスタ画面（職員・記号・職員一括取込・設定・同期設定・バックアップ） */
(function () {
  'use strict';
  var IM = window.ShiftImporters;

  var GROUPS = [
    { key: 'night', label: '夜勤専従' },
    { key: 'visit', label: '訪問介護・施設' },
    { key: 'day', label: 'デイサービス' }
  ];

  var Master = {
    app: null,

    init: function (app) {
      this.app = app;
      var self = this;
      /* タブ切替 */
      var tabs = document.querySelectorAll('#masterTabs button');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].addEventListener('click', function (e) {
          var key = e.target.getAttribute('data-mtab');
          var all = document.querySelectorAll('#masterTabs button');
          for (var j = 0; j < all.length; j++) all[j].classList.remove('on');
          e.target.classList.add('on');
          var views = ['staff', 'symbols', 'import', 'settings'];
          for (var k = 0; k < views.length; k++) {
            document.getElementById('mtab-' + views[k]).classList.toggle('on', views[k] === key);
          }
        });
      }
      document.getElementById('staffAdd').addEventListener('click', function () { if (self.app.leaseGuard()) return; self.editStaff(null); });
      document.getElementById('staffSyncAllowed').addEventListener('click', function () { if (self.app.leaseGuard()) return; self.syncAllowedFromShift(); });
      document.getElementById('symAdd').addEventListener('click', function () { if (self.app.leaseGuard()) return; self.addSymbolRow(); });
      document.getElementById('staffParse').addEventListener('click', function () { self.parseStaffPaste(); });   /* 解析（プレビュー）は閲覧でも可・取込ボタンで遮断する */
      this.initSettings();
      this.initSync();
      this.initBackup();
    },

    render: function () {
      this.renderStaff();
      this.renderSymbols();
      this.renderSettings();
      this.renderRescueList();
      this.syncBackupImportUI();
    },

    /* バックアップ取込は同期対象キーを全面上書きするため閲覧モードでは押させない（理由を title に出す）。 */
    syncBackupImportUI: function () {
      var lab = document.getElementById('backupImportLabel');
      var inp = document.getElementById('backupImport');
      var view = !(window.ShiftStore && window.ShiftStore.editMode);
      if (inp) inp.disabled = view;
      if (lab) {
        lab.style.opacity = view ? '.55' : '';
        lab.title = view ? '閲覧モードでは取り込めません（右上の「✎ 編集」をオンにしてください）'
                         : '控えのファイルを取り込みます（勤務表は取込前に1世代退避されます）';
      }
    },

    /* 退避データ一覧（同期の競合解決・バックアップ取込で置き換えられる前の内容）。
     * 控えのファイルに書き出すは local:* を含まないため、退避を取り出せる導線はここだけ。
     * 書き戻しボタンは置かない＝現在のデータへ誤って上書きする事故を作らない（中身はダウンロードで確認する）。 */
    renderRescueList: function () {
      var el = document.getElementById('rescueList');
      if (!el) return;
      var Store = window.ShiftStore;
      var rows = [], i, k, m, name, v, cut;
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i);
        m = k ? k.match(/local:(conflictRescue|importRescue):(.+)$/) : null;
        if (!m) continue;
        name = m[1] + ':' + m[2];
        v = Store.getLocal(name, null);   /* 圧縮保存されている場合も Store 側が復号する */
        if (!v || typeof v.savedAt !== 'number') continue;
        /* 末尾の :タイムスタンプ を落とした部分が元のキー（元キー自身が : を含むため lastIndexOf） */
        cut = m[2].lastIndexOf(':');
        rows.push({ local: name, kind: (m[1] === 'importRescue') ? '取込前' : '競合解決前',
                    srcKey: (cut > 0 ? m[2].slice(0, cut) : m[2]), savedAt: v.savedAt, hint: rescueHint_(v.data) });
      }
      if (!rows.length) { el.innerHTML = '<p class="muted">退避データはありません。</p>'; return; }
      rows.sort(function (a, b) { return b.savedAt - a.savedAt; });
      var app = this.app;
      var h = '<table class="plain"><tr><th>退避日時</th><th>種別</th><th>対象</th><th>内容の目安</th><th></th></tr>';
      for (i = 0; i < rows.length; i++) {
        var label = (app && app.keyLabel_) ? app.keyLabel_(rows[i].srcKey) : rows[i].srcKey;
        h += '<tr><td>' + ShiftEsc.esc(fmtRescueTime_(rows[i].savedAt)) + '</td><td>' + ShiftEsc.esc(rows[i].kind) + '</td>' +
          '<td>' + ShiftEsc.esc(label) + '</td><td>' + ShiftEsc.esc(rows[i].hint) + '</td>' +
          '<td><button class="act ghost rescueDl" data-k="' + ShiftEsc.esc(rows[i].local) + '">ファイルに保存</button></td></tr>';
      }
      el.innerHTML = h + '</table>';
      var self = this;
      el.onclick = function (e) {
        if (!e.target || !e.target.classList || !e.target.classList.contains('rescueDl')) return;
        self.downloadRescue_(e.target.getAttribute('data-k'));
      };
    },
    downloadRescue_: function (localName) {
      var Store = window.ShiftStore;
      var msgEl = document.getElementById('backupMsg');
      var v = Store.getLocal(localName, null);
      if (!v) { if (msgEl) msgEl.textContent = '✗ 退避データを読めませんでした'; return; }
      try {
        var blob = new Blob([JSON.stringify(v, null, 1)], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'shiftapp-rescue-' + String(localName).replace(/[^0-9A-Za-z-]+/g, '_') + '.json';
        a.click();
        if (msgEl) msgEl.textContent = '✓ 退避データをダウンロードしました';
      } catch (e) {
        if (msgEl) msgEl.textContent = '✗ ダウンロードできませんでした';
      }
    },

    /* ── 職員一覧 ── */
    renderStaff: function () {
      var app = this.app, self = this;
      var staff = app.masterSorted();
      var h = '<table class="plain"><tr><th></th><th>氏名</th><th>グループ</th><th>主区分</th><th>資格</th><th>freeeコード</th><th>許可パターン</th><th>勤務条件メモ</th><th>頭数</th><th>ステータス</th></tr>';
      for (var i = 0; i < staff.length; i++) {
        var st = staff[i];
        var stStatus = st.status || (st.active === false ? '退職' : '在籍');
        var statusLabel = ShiftEsc.esc(stStatus) + (stStatus === '退職' && st.retireMonth ? '（' + ShiftEsc.esc(st.retireMonth) + '〜非表示）' : '');
        var dim = (st.active === false || stStatus === '退職');
        h += '<tr data-sid="' + ShiftEsc.esc(st.id) + '" draggable="true" style="cursor:pointer' + (dim ? ';opacity:.45' : '') + '">' +
          '<td title="ドラッグで並べ替え">↕</td>' +
          '<td><b>' + ShiftEsc.esc(st.name) + '</b></td>' +
          '<td>' + ShiftEsc.esc(groupLabel(st.group)) + '</td>' +
          '<td>' + ShiftEsc.esc(st.mainDivision || '施設') + '</td>' +
          '<td>' + ShiftEsc.esc((st.qualifications || []).join('・')) + '</td>' +
          '<td' + (st.empCode ? '' : ' class="muted"') + '>' + (st.empCode ? ShiftEsc.esc(st.empCode) : '—') + '</td>' +
          '<td>' + ShiftEsc.esc(st.allowedSymbols && st.allowedSymbols.length ? st.allowedSymbols.join(' ') : '全て') + '</td>' +
          '<td class="muted">' + ShiftEsc.esc((st.rules && st.rules.note) || '') + '</td>' +
          '<td>' + (st.countInHeadcount === false ? '除外' : '○') + '</td>' +
          '<td>' + statusLabel + '</td></tr>';
      }
      h += '</table>';
      var el = document.getElementById('staffTable');
      el.innerHTML = h;
      el.onclick = function (e) {
        var tr = closestTag(e.target, 'tr');
        if (tr && tr.getAttribute('data-sid')) self.editStaff(tr.getAttribute('data-sid'));
      };
      /* 並べ替え */
      var dragSid = null;
      el.addEventListener('dragstart', function (e) {
        var tr = closestTag(e.target, 'tr');
        if (tr) dragSid = tr.getAttribute('data-sid');
      });
      el.addEventListener('dragover', function (e) { e.preventDefault(); });
      el.addEventListener('drop', function (e) {
        e.preventDefault();
        var tr = closestTag(e.target, 'tr');
        if (tr && dragSid && tr.getAttribute('data-sid') && tr.getAttribute('data-sid') !== dragSid) {
          self.app.reorderMaster(dragSid, tr.getAttribute('data-sid'));
        }
      });
    },

    /* ── 職員編集ドロワー ── */
    editStaff: function (sid) {
      var app = this.app, self = this;
      var st = sid ? app.findStaff(sid) : null;
      var isNew = !st;
      if (!st) {
        st = { id: newId(), name: '', group: 'visit', mainDivision: '訪問',
          qualifications: [], allowedSymbols: null, rules: { note: '' }, countInHeadcount: true, active: true };
      }
      var r = st.rules || {};
      var h = '<h2>' + (isNew ? '職員を追加' : '職員を編集') + '</h2><div class="formgrid">';
      h += '<label>氏名</label><input type="text" id="edName" value="' + ShiftEsc.esc(st.name) + '">';
      h += '<label>グループ</label><select id="edGroup">';
      for (var g = 0; g < GROUPS.length; g++) {
        h += '<option value="' + GROUPS[g].key + '"' + ((st.group || 'visit') === GROUPS[g].key ? ' selected' : '') + '>' + GROUPS[g].label + '</option>';
      }
      h += '</select>';
      h += '<label>主区分</label><select id="edDiv">';
      var dvs = ['施設', '訪問', '通所'];
      for (var d = 0; d < dvs.length; d++) {
        h += '<option' + ((st.mainDivision || '施設') === dvs[d] ? ' selected' : '') + '>' + dvs[d] + '</option>';
      }
      h += '</select>';
      h += '<label>資格</label><div class="qualchk" id="edQuals">';
      for (var q = 0; q < IM.QUAL_NAMES.length; q++) {
        var qn = IM.QUAL_NAMES[q];
        h += '<label><input type="checkbox" value="' + qn + '"' + ((st.qualifications || []).indexOf(qn) >= 0 ? ' checked' : '') + '> ' + qn + '</label>';
      }
      h += '</div>';
      var edInitChecked = {};
      if (st.allowedSymbols) { for (var ac = 0; ac < st.allowedSymbols.length; ac++) edInitChecked[st.allowedSymbols[ac]] = 1; }
      h += '<label>許可パターン</label><div class="symchk" id="edSyms"><label><input type="checkbox" id="edSymAll"' + (!st.allowedSymbols || !st.allowedSymbols.length ? ' checked' : '') + '> <b>全て許可</b></label><br>';
      h += '<span id="edSymsList">' + self.symCheckboxHtml(edInitChecked) + '</span>';
      h += '<div class="muted">※休み記号はチェックに関わらず常に入力できます</div>';
      h += '<div style="margin-top:6px"><button type="button" id="edSymFromShift" class="act" title="この職員がシフトで実際に使っている勤務パターンを検出し、未登録は記号マスタに追加してチェックします">🔎 シフトの使用パターンを取込</button></div></div>';
      h += '<label>サービス提供責任者</label><label><input type="checkbox" id="edSvcMgr"' + (st.serviceManager ? ' checked' : '') + '> 行政提出の職務欄に「サービス提供責任者」と表示</label>';
      /* 特定事業所加算のサービス提供責任者の要件（実務経験3年／5年）に使う（2026-10-16 本人選択「起算日を手で入れる」）。
       * 空欄で保存すると項目を消す（未入力＝要件は「起算日が未入力」と出す） */
      /* 勤務形態一覧表（標準様式1）の職種と兼務状況（2026-10-16 本人選択「自動＋職員マスタで書き足す」）。空欄なら自動 */
      h += '<label for="edJobTitle">職種（様式1）</label><div><input type="text" id="edJobTitle" maxlength="40" value="' + ShiftEsc.esc(typeof st.jobTitle === 'string' ? st.jobTitle : '') + '" placeholder="空欄なら自動（サービス提供責任者／訪問介護員）">' +
        '<div class="muted">行政提出の一覧表の職種の欄に出します。例: 管理者、生活相談員、看護職員</div></div>';
      h += '<label for="edKenmuNote">兼務状況・特記（様式1）</label><div><input type="text" id="edKenmuNote" maxlength="80" value="' + ShiftEsc.esc(typeof st.kenmuNote === 'string' ? st.kenmuNote : '') + '" placeholder="例: 管理者と兼務">' +
        '<div class="muted">ほかの区分での勤務と短時間勤務制度の利用は自動で出ます。ここには兼務する職務の内容などを書き足します。</div></div>';
      var ceVal = (typeof st.careExpSince === 'string') ? st.careExpSince : '';
      h += '<label for="edCareExpSince">介護の実務経験の起算日</label><div><input type="date" id="edCareExpSince" value="' + ShiftEsc.esc(ceVal) + '">' +
        '<div class="muted">施設・在宅を問わず、介護の仕事を始めた日（ほかの事業所や資格を取る前の期間も含む）。特定事業所加算のサービス提供責任者の要件（介護福祉士は3年・実務者研修等は5年）の確かめに使います。</div></div>';
      h += '<label>雇用形態</label><select id="edEmploy">';
      var emps = ['役員', '正社員', '契約社員', 'パート', '派遣'];
      /* 一覧に無い既存値(旧形態等)は option として先頭に足し selected＝保存で「役員」へ黙って書き換わる事故を防ぐ(元値温存) */
      var curEmp = st.employment || '契約社員';
      if (emps.indexOf(curEmp) < 0) h += '<option selected>' + ShiftEsc.esc(curEmp) + '</option>';
      for (var em = 0; em < emps.length; em++) {
        h += '<option' + (curEmp === emps[em] ? ' selected' : '') + '>' + emps[em] + '</option>';
      }
      h += '</select>';
      /* 勤務形態（標準様式1 の A〜D・2026-10-16 本人選択「職員マスタで手で入れる」）。常勤換算の数え方に使う。未設定は今までの数え方のまま */
      var wfCur = (typeof st.workForm === 'string') ? st.workForm : '';
      var wfOpts = [['', '未設定（今までの数え方：時間で換算）'], ['A', 'A 常勤で専従（1人と数える）'], ['B', 'B 常勤で兼務（その区分の時間で換算）'],
                    ['C', 'C 非常勤で専従（時間で換算）'], ['D', 'D 非常勤で兼務（時間で換算）']];
      h += '<label>勤務形態（様式1）</label><div><select id="edWorkForm">';
      var wfKnown = false;
      for (var wf = 0; wf < wfOpts.length; wf++) { if (wfOpts[wf][0] === wfCur) wfKnown = true; h += '<option value="' + wfOpts[wf][0] + '"' + (wfOpts[wf][0] === wfCur ? ' selected' : '') + '>' + wfOpts[wf][1] + '</option>'; }
      if (!wfKnown) h += '<option value="' + ShiftEsc.esc(wfCur) + '" selected>' + ShiftEsc.esc(wfCur) + '</option>';   /* 一覧に無い値は残す（保存で黙って消さない） */
      h += '</select><div class="muted">常勤・非常勤は雇用の形態ではなく、この事業所での勤務時間が常勤の時間（4週 ' + ShiftEsc.esc(app.settings.fteBaseHours) + 'h）に達しているかで決まります（様式1の注）。</div>' +
        '<label><input type="checkbox" id="edShortTime"' + (st.shortTime ? ' checked' : '') + '> 短時間勤務制度（育児・介護休業法）を利用（週30時間以上なら常勤の時間に届いたものとする）</label></div>';
      h += '<label>freee従業員コード</label><div><input type="text" id="edEmpCode" value="' + ShiftEsc.esc(st.empCode || '') + '" placeholder="A000" style="width:130px" autocomplete="off">' +
        '<div class="muted">freee勤怠CSVの突合キー（freeeの従業員番号）。1人ずつ個別に設定。空欄の職員はfreee出力の対象外になります。</div></div>';
      h += '<label>区分行の表示</label><div id="edRowVis">';
      var allDivs = ['施設', '訪問', '通所'];
      for (var rv = 0; rv < allDivs.length; rv++) {
        var hiddenList = st.hiddenDivisions || [];
        h += '<label><input type="checkbox" value="' + allDivs[rv] + '"' + (hiddenList.indexOf(allDivs[rv]) < 0 ? ' checked' : '') + '> ' + allDivs[rv] + '</label>';
      }
      h += '<div class="muted">チェックを外した行はシフト表に表示されません（月をまたいで維持）</div></div>';
      h += '<label>夜勤折半</label><label><input type="checkbox" id="edNightSplit"' + (st.nightSplit ? ' checked' : '') + '> 夜勤実働を施設/訪問に50%ずつ計上</label>';
      /* 連勤上限: 空欄＝既定(4)＝画面に連勤オレンジ枠を出す。値を入れるとその人は「本人事情を承知で組む」
       * 扱いになりオレンジを出さない（自動作成の上限としては入力値がそのまま効く）。
       * 既定値(4)は「未設定」と同義のため空欄で表示する＝保存し直すと自然に null へ揃う。 */
      var mcVal = (typeof r.maxConsecutive === 'number' && r.maxConsecutive > 0 && r.maxConsecutive !== 4) ? r.maxConsecutive : '';
      h += '<label>連勤上限</label><input type="number" id="edMaxCons" min="1" max="10" value="' + mcVal + '" style="width:70px" placeholder="既定4">';
      h += '<div class="muted">空欄＝既定4連勤を超えたら画面にオレンジ枠。値を入れるとその職員はオレンジを出しません（自動作成の上限には反映されます）。オレンジ枠は印刷されません。</div>';
      h += '<label>月間出勤目標</label><input type="number" id="edTarget" min="0" max="31" value="' + ShiftEsc.esc(r.monthlyTarget || '') + '" style="width:70px" placeholder="なし">';
      h += '<label>遅番回数上限</label><input type="number" id="edLateMax" min="0" max="31" value="' + ShiftEsc.esc(r.lateMax || '') + '" style="width:70px" placeholder="なし">';
      h += '<label>固定休曜日</label><div id="edFixedOff">';
      var dows = ['日', '月', '火', '水', '木', '金', '土'];
      for (var w = 0; w < 7; w++) {
        h += '<label><input type="checkbox" value="' + w + '"' + ((r.fixedOffWeekdays || []).indexOf(w) >= 0 ? ' checked' : '') + '> ' + dows[w] + '</label>';
      }
      h += '</div>';
      h += '<label>早遅の順序</label><select id="edOrder">' +
        '<option value=""' + (!r.orderRule ? ' selected' : '') + '>制約なし</option>' +
        '<option value="earlyToLate"' + (r.orderRule === 'earlyToLate' ? ' selected' : '') + '>早⇒遅のみ（遅⇒早は不可）</option>' +
        '</select>';
      /* 早番に数える開始（2026-09-28・rules.earlyStartMax・分）。既定は記号の分類どおり（開始7:30まで＝早番）。
       * 「7:00まで」にした職員は 7:30 開始などを日勤として数える（早番の人数・不足判定・自動作成の数え方だけ）。
       * 一覧に無い既存値は option を足して selected＝保存で黙って既定へ戻さない（元値温存）。 */
      var esmCur = (typeof r.earlyStartMax === 'number' && isFinite(r.earlyStartMax)) ? r.earlyStartMax : null;
      var esmOpts = '<option value=""' + (esmCur === null ? ' selected' : '') + '>既定（記号の分類どおり・7:30開始まで早番）</option>' +
        '<option value="420"' + (esmCur === 420 ? ' selected' : '') + '>7:00開始のみ早番（7:30開始などは日勤として数える）</option>';
      if (esmCur !== null && esmCur !== 420) {
        esmOpts += '<option value="' + esmCur + '" selected>' + Math.floor(esmCur / 60) + ':' + ('0' + (esmCur % 60)).slice(-2) + '開始まで早番</option>';
      }
      h += '<label>早番に数える開始</label><div><select id="edEarlyStartMax">' + esmOpts + '</select>' +
        '<div class="muted">早番の人数・不足の判定・自動作成の数え方だけに使います。勤務時間・freee出力は変わりません。</div></div>';
      h += '<label>勤務条件メモ</label><textarea id="edNote" style="height:64px">' + ShiftEsc.esc(r.note || '') + '</textarea>';
      var noPrintNow = (typeof st.noPrint === 'boolean') ? st.noPrint : /タイミー/.test(String(st.name || ''));
      h += '<label>印刷に出す</label><label><input type="checkbox" id="edPrint"' + (noPrintNow ? '' : ' checked') + '> 勤務表の印刷に出す（タイミーなど、紙に要らない方は外す）</label>';
      h += '<label>頭数に入れる</label><label><input type="checkbox" id="edCount"' + (st.countInHeadcount !== false ? ' checked' : '') + '> シフト計算・指標に含める（役員は外す）</label>';
      var curStatus = st.status || (st.active === false ? '退職' : '在籍');
      h += '<label>ステータス</label><div><select id="edStatus">';
      var stats = ['在籍', '休職', '非表示', '退職'];
      for (var si = 0; si < stats.length; si++) {
        h += '<option' + (curStatus === stats[si] ? ' selected' : '') + '>' + stats[si] + '</option>';
      }
      h += '</select><div class="muted">休職・非表示は全ての月で即時に非表示になります（常勤換算・資格割合の計算からも除外）</div></div>';
      h += '<label id="edRetireLbl" style="' + (curStatus === '退職' ? '' : 'display:none') + '">退職月</label>' +
        '<div id="edRetireWrap" style="' + (curStatus === '退職' ? '' : 'display:none') + '">' +
        '<input type="month" id="edRetireMonth" value="' + ShiftEsc.esc(st.retireMonth || '') + '" placeholder="2026-07" style="width:140px">' +
        '<div class="muted">この月までは表示・集計に残り、<b>翌月以降だけ自動で非表示</b>になります（過去の確定シフト・様式1は維持）。空欄なら現在表示中の月（' + ShiftEsc.esc(app.ym) + '）を退職月とします。</div></div>';
      h += '</div><div class="flexrow" style="margin-top:14px">';
      h += '<button class="act" id="edSave">保存</button>';
      h += '<button class="act ghost" id="edCancel">キャンセル</button>';
      if (!isNew) h += '<button class="act danger" id="edDelete" style="margin-left:auto">削除</button>';
      h += '</div>';
      openDrawer(h);
      document.getElementById('edCancel').onclick = closeDrawer;
      /* この職員のシフト使用パターンを取込＝未登録rangeを記号登録し、使用中を許可にチェック（保存前・追加のみ） */
      document.getElementById('edSymFromShift').onclick = function () {
        var Sy = window.ShiftSymbols;
        var col = self.collectAllCellsBySid();
        var vals = col.perSid[st.id] || [], viaName = false;
        /* マスタIDでセルが引けない職員（ID振り直しでセルが孤児化）は氏名で救う。
         * 対象は孤児 sid のみ・同名重複は放棄＝現職どうしの取り違えは起きない。 */
        if (!vals.length) {
          var byName = col.perName[normName(st.name || '')] || [];
          if (byName.length) { vals = byName; viaName = true; }
        }
        var news = Sy.registerRangeSymbols(app.symbols, Sy.collectUsedWorkTokens(app.symbols, vals).ranges), n;
        if (news.length) { for (n = 0; n < news.length; n++) app.symbols.push(news[n]); app.saveSymbols(); }
        /* 登録後に再走査＝range も code 化。既存チェックは維持し使用中を追加チェック。全て許可は外す */
        var used = Sy.collectUsedWorkTokens(app.symbols, vals), checkedSet = {}, c;
        var nowChecked = document.querySelectorAll('#edSyms input.edSymOne:checked');
        for (c = 0; c < nowChecked.length; c++) checkedSet[nowChecked[c].value] = 1;
        for (c = 0; c < used.codes.length; c++) checkedSet[used.codes[c]] = 1;
        document.getElementById('edSymAll').checked = false;
        document.getElementById('edSymsList').innerHTML = self.symCheckboxHtml(checkedSet);
        if (used.codes.length) {
          app.toast('使用中 ' + used.codes.length + ' パターンにチェック（未登録 ' + news.length + ' 件を記号に追加）' +
            (viaName ? '／氏名で照合しました' : '') + '。確認して保存してください');
        } else {
          /* 0件のまま無言だと「押しても無反応」に見える＝何を調べて何が無かったかを示す */
          var why = (col.months === 0) ? 'この端末に月データがありません（対象月を一度開いてから再実行してください）'
            : (!vals.length) ? ('この職員のシフト入力が見つかりません' +
              (col.dupName[normName(st.name || '')] ? '（同姓同名の方が複数いるため、氏名での照合は行いません）'
                : col.snapMonths ? '（氏名でも照合しましたが該当なし）'
                  : '（氏名で照合する手がかり＝確定済みの月がこの端末にありません）'))
              : '見つかったのは休み記号のみでした（休みは常に入力できるため追加は不要です）';
          app.toast('追加できる勤務パターンはありません: ' + why + '（走査 ' + col.months + ' か月／セル ' + vals.length + ' 件）');
        }
      };
      document.getElementById('edStatus').onchange = function () {
        var show = this.value === '退職' ? '' : 'none';
        document.getElementById('edRetireLbl').style.display = show;
        document.getElementById('edRetireWrap').style.display = show;
      };
      document.getElementById('edSave').onclick = function () {
        if (app.leaseGuard()) return;
        var name = document.getElementById('edName').value.trim();
        if (!name) { window.ShiftStore.alertBox('氏名を入力してください'); return; }
        /* 直す前の氏名・在籍の状態（編集用タブ・予定の名簿の写しへ届ける時の照合に使う・2026-12-02） */
        var before = { name: st.name, status: st.status, retireMonth: st.retireMonth, active: st.active };
        st.name = name;
        st.group = document.getElementById('edGroup').value;
        st.mainDivision = document.getElementById('edDiv').value;
        st.employment = document.getElementById('edEmploy').value;
        var wfVal = document.getElementById('edWorkForm').value;
        if (wfVal) st.workForm = wfVal; else delete st.workForm;
        if (document.getElementById('edShortTime').checked) st.shortTime = true; else delete st.shortTime;
        st.empCode = document.getElementById('edEmpCode').value.trim();
        st.serviceManager = document.getElementById('edSvcMgr').checked;
        var ceIn = document.getElementById('edCareExpSince').value;
        if (ceIn) st.careExpSince = ceIn; else delete st.careExpSince;
        var jtIn = document.getElementById('edJobTitle').value.replace(/^\s+|\s+$/g, '');
        if (jtIn) st.jobTitle = jtIn; else delete st.jobTitle;
        var knIn = document.getElementById('edKenmuNote').value.replace(/^\s+|\s+$/g, '');
        if (knIn) st.kenmuNote = knIn; else delete st.kenmuNote;
        st.qualifications = checkedValues('#edQuals input:checked');
        if (document.getElementById('edSymAll').checked) {
          st.allowedSymbols = null;
        } else {
          st.allowedSymbols = checkedValues('#edSyms input.edSymOne:checked');
        }
        st.nightSplit = document.getElementById('edNightSplit').checked ? { '施設': 0.5, '訪問': 0.5 } : null;
        var visChecked = checkedValues('#edRowVis input:checked');
        st.hiddenDivisions = ['施設', '訪問', '通所'].filter(function (dv) { return visChecked.indexOf(dv) < 0; });
        st.rules = st.rules || {};
        /* 空欄・0以下・既定値(4)はすべて「未設定」＝null で保存する（null は autoassign 側の `|| 4` で既定に落ちる） */
        var mcIn = parseInt(document.getElementById('edMaxCons').value, 10);
        st.rules.maxConsecutive = (isNaN(mcIn) || mcIn <= 0 || mcIn === 4) ? null : mcIn;
        st.rules.monthlyTarget = parseInt(document.getElementById('edTarget').value, 10) || null;
        st.rules.lateMax = parseInt(document.getElementById('edLateMax').value, 10) || null;
        st.rules.fixedOffWeekdays = checkedValues('#edFixedOff input:checked').map(function (v) { return parseInt(v, 10); });
        st.rules.orderRule = document.getElementById('edOrder').value || null;
        var esmIn = parseInt(document.getElementById('edEarlyStartMax').value, 10);
        st.rules.earlyStartMax = (isNaN(esmIn) || esmIn < 0 || esmIn >= 1440) ? null : esmIn;
        st.rules.note = document.getElementById('edNote').value;
        st.countInHeadcount = document.getElementById('edCount').checked;
        st.noPrint = !document.getElementById('edPrint').checked;   /* 勤務表の印刷に出さない（2026-12-02 本人指示） */
        st.status = document.getElementById('edStatus').value;
        if (st.status === '退職') {
          var rm = document.getElementById('edRetireMonth').value;
          st.retireMonth = rm || app.ym; /* 未入力なら表示中の月を退職月とする */
          st.active = true;              /* 退職は月単位で判定するため active は維持（退職月以前は表示） */
        } else {
          st.retireMonth = '';
          st.active = (st.status === '在籍');
        }
        /* 退職・休職・非表示から在籍へ戻す時、行（施設・訪問・通所）が全部隠れたままだと表に出ない＝主区分の行を出す（2026-12-02 本人の報告）。
         * 在籍のまま行を全部隠している人は触らない（わざと隠している運用を戻さない・反証レビュー） */
        if (!isNew && before.status !== '在籍' && st.status === '在籍' &&
            (st.hiddenDivisions || []).length >= 3 && ['施設', '訪問', '通所'].every(function (dv) { return st.hiddenDivisions.indexOf(dv) >= 0; })) {
          st.hiddenDivisions = st.hiddenDivisions.filter(function (dv) { return dv !== (st.mainDivision || '施設'); });
          app.toast(st.name + ' の行が全部非表示だったため、主区分（' + (st.mainDivision || '施設') + '）の行を表示に戻しました');
        }
        if (isNew) app.addStaff(st); else app.saveStaff();
        if (!isNew && app.syncStaffEditToSnaps_) { try { app.syncStaffEditToSnaps_(st, before); } catch (e) {} }
        closeDrawer();
        self.renderStaff();
      };
      var del = document.getElementById('edDelete');
      if (del) del.onclick = function () {
        if (app.leaseGuard()) return;
        if (app.fieldGuard('staffDelete')) return;   /* 確かめの画面を出す前に止める（2026-10-14） */
        app.confirm('職員の削除', st.name + ' を削除しますか？\n（過去のシフトデータは残りますが表示されなくなります。\n退職の場合は削除せず、ステータスを「退職」にして退職月を入力する方を推奨します。退職月以前のシフト・様式1はそのまま残ります）', function () {
          app.removeStaff(st.id);
          closeDrawer();
          self.renderStaff();
        });
      };
    },

    /* ── 記号マスタ ── */
    renderSymbols: function () {
      var app = this.app, self = this;
      var h = '<table class="plain"><tr><th>記号</th><th>名称</th><th>種別</th><th>開始</th><th>終了</th><th>分類</th><th>セル色</th><th>文字色</th><th>太字</th><th title="この区分の行に書いた時だけセル色を出す（全区分＝どの行でも出す）">色を出す区分</th><th>実働(プレビュー)</th><th></th></tr>';
      for (var i = 0; i < app.symbols.length; i++) {
        var s = app.symbols[i];
        h += '<tr data-idx="' + i + '"' + (s.disabled ? ' style="opacity:.4"' : '') + '>' +
          '<td><input type="text" data-f="code" value="' + ShiftEsc.esc(s.code) + '" style="width:52px"></td>' +
          '<td><input type="text" data-f="label" value="' + ShiftEsc.esc(s.label || '') + '"></td>' +
          '<td>' + typeSelect(s.type) + '</td>' +
          '<td><input type="text" data-f="start" value="' + ShiftEsc.esc(s.start || '') + '" style="width:52px"></td>' +
          '<td><input type="text" data-f="end" value="' + ShiftEsc.esc(s.end || s.pairEnd || '') + '" style="width:52px"></td>' +
          '<td>' + catSelect(s.cat) + '</td>' +
          '<td><input type="color" data-f="color" value="' + ShiftEsc.esc(s.color || '#ffffff') + '"></td>' +
          '<td><input type="color" data-f="textColor" value="' + ShiftEsc.esc(s.textColor || '#2b3138') + '"></td>' +
          '<td><input type="checkbox" data-f="bold"' + (s.bold ? ' checked' : '') + '></td>' +
          '<td>' + colorDivSelect(s.colorDiv) + '</td>' +
          '<td class="muted">' + preview(s, app) + '</td>' +
          '<td><button class="act ghost" data-act="toggle">' + (s.disabled ? '有効化' : '無効化') + '</button>' +
          '<button class="act danger" data-act="delete" style="margin-left:4px" title="この記号を削除">削除</button></td></tr>';
      }
      h += '</table><p class="muted">種別: 勤務=開始・終了から実働を計算 ／ 夜勤入り=「終了」欄に標準ペアの上がり時刻 ／ 有給=実働8h扱い</p>';
      var el = document.getElementById('symTable');
      el.innerHTML = h;
      el.onchange = function (e) {
        /* 記号表の値編集（コード/時刻/色/太字）は同期対象。閲覧モードでは受け付けず表示を元へ戻す
         * （画面上だけ変わって保存されない＝「直したつもり」を作らない。色は端末内バックアップにも
         *  書き込むため、ここを素通しすると後日の編集モード起動時に自動再適用でサーバへ流れる）。 */
        if (app.leaseGuard()) { self.renderSymbols(); return; }
        var tr = closestTag(e.target, 'tr');
        if (!tr) return;
        var idx = parseInt(tr.getAttribute('data-idx'), 10);
        var f = e.target.getAttribute('data-f');
        if (f === null) return;
        var s = app.symbols[idx];
        var v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
        if (f === 'end' && s.type === 'nightIn') s.pairEnd = v;
        else s[f] = v;
        /* 色・太字・色を出す区分の編集はユーザー設定として端末内バックアップへ＝同期での上書きから保護 */
        if (f === 'color' || f === 'textColor' || f === 'bold' || f === 'colorDiv') {
          s.userColored = true;
          app.saveSymbols();
          if (typeof app.saveSymColors === 'function') app.saveSymColors();
        } else {
          app.saveSymbols();
        }
        self.renderSymbols();
      };
      el.onclick = function (e) {
        if (!e.target.getAttribute) return;
        var act = e.target.getAttribute('data-act');
        if (act !== 'toggle' && act !== 'delete') return;
        if (app.leaseGuard()) return;
        if (act === 'delete' && app.fieldGuard('symbolDelete')) return;   /* 現場端末は記号を消さない（2026-10-14） */
        var tr = closestTag(e.target, 'tr');
        if (!tr) return;
        var idx = parseInt(tr.getAttribute('data-idx'), 10);
        if (act === 'toggle') {
          app.symbols[idx].disabled = !app.symbols[idx].disabled;
          app.saveSymbols();
          self.renderSymbols();
        } else {   /* delete: 配列から削除（入力済みセルの文字は残る＝データ非破壊・色のみ外れる） */
          var sym = app.symbols[idx];
          var used = self.countSymbolUsage(sym.code);
          var warn = used > 0
            ? '\n\n⚠ この記号は当月シフトの ' + used + ' セルで使用中です。削除しても入力文字は残りますが、色・太字は外れます。'
            : '';
          app.confirm('記号の削除',
            '記号「' + (sym.code || '(空)') + '」を削除しますか？' + warn,
            function () {
              app.symbols.splice(idx, 1);
              app.saveSymbols();
              self.renderSymbols();
            });
        }
      };
      /* 種別・分類セレクト */
      var sels = el.querySelectorAll('select');
      for (var j = 0; j < sels.length; j++) {
        sels[j].addEventListener('change', function (e) {
          if (app.leaseGuard()) { self.renderSymbols(); return; }   /* 閲覧モードでは保存しない（表示を元へ戻す） */
          var tr = closestTag(e.target, 'tr');
          var idx = parseInt(tr.getAttribute('data-idx'), 10);
          app.symbols[idx][e.target.getAttribute('data-f')] = e.target.value;
          app.saveSymbols();
          self.renderSymbols();
        });
      }
    },

    addSymbolRow: function () {
      this.app.symbols.push({ code: '', label: '', type: 'work', start: '9:00', end: '17:00', cat: 'mid', color: '#ffffff' });
      this.app.saveSymbols();
      this.renderSymbols();
    },

    /* 当月の現レイヤで、この記号コードを含むセル数を数える（削除前の使用中警告用・複合セルも部分一致で拾う）。 */
    countSymbolUsage: function (code) {
      var c = String(code === undefined || code === null ? '' : code);
      if (!c) return 0;
      var app = this.app, n = 0, sid, day, div;
      var cells = (app.sched && app.sched.cells) || {};
      for (sid in cells) {
        var row = cells[sid] || {};
        for (day in row) { if (String(row[day]).indexOf(c) >= 0) n++; }
      }
      var sub = (app.sched && app.sched.subCells) || {};
      for (sid in sub) {
        var divs = sub[sid] || {};
        for (div in divs) {
          var drow = divs[div] || {};
          for (day in drow) { if (String(drow[day]).indexOf(c) >= 0) n++; }
        }
      }
      return n;
    },

    /* ── 許可パターン: 実シフトから使用中パターンを検出→未登録記号を登録→各職員の許可へ反映 ── */

    /* 全月(plan/actual)のセル/副区分を走査する（読むだけ・改変しない）。職員ID別の使用セル値配列を返す。
     * 併せて「マスタに存在しない sid（＝ID振り直し等で孤児化したセル）」だけを氏名別に束ねた perName も返す。
     * マスタに居る sid の値は id 突合で正しく引けるため perName へは入れない＝現職どうしの取り違えを構造的に排除。
     * 氏名の正規化と「同名が複数居る氏名は突合を放棄」は synccore.mergeStaffPreserve と同じ安全弁。 */
    collectAllCellsBySid: function () {
      var app = this.app;
      var PREFIX = 'shiftapp:v1:';   // Store と同一プレフィクス（月キー列挙用のローカル定数）
      var monthKeys = {}, i, k;
      for (i = 0; i < localStorage.length; i++) {
        k = localStorage.key(i);
        if (!k || k.indexOf(PREFIX + 'sched:') !== 0) continue;
        var rest = k.slice(PREFIX.length);      // 'sched:YYYY-MM:plan' 等
        var seg = rest.split(':');
        if (seg.length < 3) continue;
        if (seg[2] !== 'plan' && seg[2] !== 'actual') continue;   // plan/actual のみ（draft/official は派生）
        monthKeys[rest] = 1;
      }
      var perSid = {}, nameBySid = {}, snapMonths = 0;
      function add(sched) {
        if (!sched) return;
        /* その月の staffSnap が sid→氏名の対応を持つ＝孤児 sid の氏名はここからしか引けない。
         * staffSnap は月をロック/確定した時にだけ作られるため、snapMonths=0 なら氏名照合の手がかりが無い。 */
        var snap = (sched.meta && sched.meta.staffSnap) || null, sp, snm;
        if (snap && snap.length) {
          snapMonths++;
          for (sp = 0; sp < snap.length; sp++) {
            if (!snap[sp] || snap[sp].id === undefined || snap[sp].id === null) continue;
            snm = normName(snap[sp].name || '');
            if (snm && !nameBySid[String(snap[sp].id)]) nameBySid[String(snap[sp].id)] = snm;
          }
        }
        var cells = sched.cells || {}, sub = sched.subCells || {}, sid, day, div, row, dvs, drow;
        for (sid in cells) { row = cells[sid] || {}; for (day in row) { if (row[day]) { (perSid[sid] = perSid[sid] || []).push(row[day]); } } }
        for (sid in sub) { dvs = sub[sid] || {}; for (div in dvs) { drow = dvs[div] || {}; for (day in drow) { if (drow[day]) { (perSid[sid] = perSid[sid] || []).push(drow[day]); } } } }
      }
      var key, ST = window.ShiftStore, months = 0, sc;
      for (key in monthKeys) { sc = ST.get(key, null); if (sc) months++; add(sc); }
      /* マスタの id 集合＋同名重複の検出 */
      var masterId = {}, nameCnt = {}, nm;
      for (i = 0; i < app.staff.length; i++) {
        if (!app.staff[i]) continue;
        if (app.staff[i].id !== undefined && app.staff[i].id !== null) masterId[String(app.staff[i].id)] = 1;
        nm = normName(app.staff[i].name || '');
        if (nm) nameCnt[nm] = (nameCnt[nm] || 0) + 1;
      }
      /* マスタ内で同名が複数の氏名＝氏名突合を放棄する対象（0件時の理由表示にも使う） */
      var dupName = {};
      for (nm in nameCnt) { if (nameCnt[nm] > 1) dupName[nm] = 1; }
      /* 孤児 sid の値のみ氏名別に束ねる（氏名不明・マスタに同名が複数/不在 は対象外） */
      var perName = {}, sid2, nm2, vv, q;
      for (sid2 in perSid) {
        if (masterId[sid2]) continue;                  /* 現職の sid は id 突合が正 */
        nm2 = nameBySid[sid2];
        if (!nm2 || nameCnt[nm2] !== 1) continue;      /* 同名重複・該当者不在は放棄＝誤マージなし */
        vv = perSid[sid2];
        if (!perName[nm2]) perName[nm2] = [];
        for (q = 0; q < vv.length; q++) perName[nm2].push(vv[q]);
      }
      return { perSid: perSid, perName: perName, dupName: dupName, months: months, snapMonths: snapMonths };
    },

    /* 許可パターンのチェックボックスHTML（記号マスタ×checkedSet）。初期描画と取込後の再描画で共有。 */
    symCheckboxHtml: function (checkedSet) {
      var app = this.app, h = '';
      for (var s = 0; s < app.symbols.length; s++) {
        var sym = app.symbols[s];
        if (sym.disabled) continue;
        h += '<label><input type="checkbox" class="edSymOne" value="' + ShiftEsc.esc(sym.code) + '"' +
          (checkedSet[sym.code] ? ' checked' : '') + '> ' + ShiftEsc.esc(sym.code) + '</label>';
      }
      return h;
    },

    /* 全職員一括: 実シフトの使用パターンを記号登録し、制限リスト職員の許可へ和集合追加（全許可職員は変更しない）。 */
    syncAllowedFromShift: function () {
      var app = this.app, Sy = window.ShiftSymbols;
      var col = this.collectAllCellsBySid();
      var perSid = col.perSid;
      /* 1) 全職員の未登録range を集約 → 記号を1回で登録 */
      var allRanges = [], seen = {}, sid, r;
      for (sid in perSid) {
        var u = Sy.collectUsedWorkTokens(app.symbols, perSid[sid]);
        for (r = 0; r < u.ranges.length; r++) { if (!seen[u.ranges[r].norm]) { seen[u.ranges[r].norm] = 1; allRanges.push(u.ranges[r]); } }
      }
      var news = Sy.registerRangeSymbols(app.symbols, allRanges), addedSym = news.length, n;
      if (addedSym) { for (n = 0; n < news.length; n++) app.symbols.push(news[n]); app.saveSymbols(); }
      /* 2) 制限リスト職員のみ、使用中code（登録後に再走査＝range も code 化）を和集合で追加。全許可職員は不変。 */
      var updated = 0, skippedAll = 0, viaName = 0;
      for (var i = 0; i < app.staff.length; i++) {
        var st = app.staff[i];
        if (!st.allowedSymbols || !st.allowedSymbols.length) { skippedAll++; continue; }
        var vals2 = perSid[st.id] || [];
        /* マスタIDで引けない職員は孤児セルを氏名で救う（①編集ダイアログと同一規則） */
        if (!vals2.length) {
          var byName2 = col.perName[normName(st.name || '')] || [];
          if (byName2.length) { vals2 = byName2; viaName++; }
        }
        var used = Sy.collectUsedWorkTokens(app.symbols, vals2);
        var set = {}, a, before = st.allowedSymbols.length;
        for (a = 0; a < st.allowedSymbols.length; a++) set[st.allowedSymbols[a]] = 1;
        for (a = 0; a < used.codes.length; a++) { if (!set[used.codes[a]]) { set[used.codes[a]] = 1; st.allowedSymbols.push(used.codes[a]); } }
        if (st.allowedSymbols.length !== before) updated++;
      }
      if (updated) app.saveStaff();
      this.render();
      app.toast('記号 ' + addedSym + ' 件を追加／許可を補完 ' + updated + ' 名' +
        (viaName ? '（うち氏名で照合 ' + viaName + ' 名）' : '') + '（全て許可 ' + skippedAll + ' 名は変更なし）');
    },

    /* ── 職員一括取込 ── */
    parseStaffPaste: function () {
      var app = this.app, self = this;
      var text = document.getElementById('staffPaste').value;
      var msg = document.getElementById('staffParseMsg');
      if (!text.trim()) { msg.textContent = 'データを貼り付けてください'; return; }
      var r = IM.parseStaffTSV(text);
      if (r.errors.length) { msg.textContent = r.errors.join(' / '); return; }
      msg.textContent = '';
      var existing = {};
      for (var i = 0; i < app.staff.length; i++) existing[normName(app.staff[i].name)] = app.staff[i];
      var h = '<h3>取込プレビュー（' + r.staff.length + '名）</h3><table class="plain"><tr><th>判定</th><th>氏名</th><th>区分</th><th>資格</th><th>メモ</th></tr>';
      for (var j = 0; j < r.staff.length; j++) {
        var p = r.staff[j];
        var ex = existing[p.normName];
        h += '<tr><td>' + (ex ? '<span class="badge upd">更新</span>' : '<span class="badge new">新規</span>') + '</td>' +
          '<td>' + ShiftEsc.esc(p.name) + '</td><td>' + ShiftEsc.esc(p.mainDivision) + '</td>' +
          '<td>' + ShiftEsc.esc(p.qualifications.join('・')) + '</td><td class="muted">' + ShiftEsc.esc(p.note) + '</td></tr>';
      }
      for (var k = 0; k < r.excluded.length; k++) {
        h += '<tr><td><span class="badge ex">除外</span></td><td>' + ShiftEsc.esc(r.excluded[k]) + '</td><td colspan="3" class="muted">設定の「取込で除外する姓」に一致</td></tr>';
      }
      var skipped = r.skipped || [];
      for (var k2 = 0; k2 < skipped.length; k2++) {
        h += '<tr><td><span class="badge ex">形式外</span></td><td>' + ShiftEsc.esc(skipped[k2]) + '</td><td colspan="3" class="muted">氏名として認識できず取込対象外（要確認・手動登録可）</td></tr>';
      }
      h += '</table><div class="flexrow" style="margin-top:8px"><button class="act" id="staffImportGo">この内容で取り込む</button></div>';
      document.getElementById('staffImportPreview').innerHTML = h;
      document.getElementById('staffImportGo').onclick = function () {
        if (app.leaseGuard()) return;
        var added = 0, updated = 0;
        for (var x = 0; x < r.staff.length; x++) {
          var p2 = r.staff[x];
          var ex2 = existing[p2.normName];
          if (ex2) {
            ex2.mainDivision = p2.mainDivision;
            if (p2.qualifications.length) ex2.qualifications = p2.qualifications;
            ex2.rules = ex2.rules || {};
            if (p2.note) ex2.rules.note = p2.note;
            updated++;
          } else {
            var ns = {
              id: newId(), name: p2.name, group: guessGroup(p2),
              mainDivision: p2.mainDivision, qualifications: p2.qualifications,
              allowedSymbols: null, rules: { note: p2.note, maxConsecutive: 4 },
              countInHeadcount: p2.note.indexOf('頭数に入れない') < 0,
              active: true, order: app.staff.length + added
            };
            if (p2.note.indexOf('夜勤専従') >= 0) ns.nightSplit = { '施設': 0.5, '訪問': 0.5 };
            app.staff.push(ns);
            added++;
          }
        }
        app.saveStaff();
        document.getElementById('staffImportPreview').innerHTML =
          '<p>✓ 取込完了: 新規 ' + added + '名 / 更新 ' + updated + '名 / 除外 ' + r.excluded.length + '名' +
          ((r.skipped && r.skipped.length) ? ' / 形式外 ' + r.skipped.length + '名（未取込・一覧を確認してください）' : '') + '</p>';
        self.renderStaff();
        app.rerender();
      };
    },

    /* ── 設定 ── */
    initSettings: function () {
      /* 施設情報の設定（ウィザード再起動） */
      var btnFac = document.getElementById('setFacility');
      if (btnFac) btnFac.addEventListener('click', function () {
        if (window.ShiftFacility) window.ShiftFacility.openWizard();
      });
      /* freee勤務パターンマスタの簡易エディタ */
      var F = window.ShiftFreee;
      var ta = document.getElementById('setFreeePatterns');
      if (ta && F) ta.value = F.serializePatterns(F.getPatterns());
      var btnSave = document.getElementById('setFreeePatSave');
      if (btnSave && F && ta) btnSave.addEventListener('click', function () {
        var n = F.savePatternsText(ta.value);
        var restored = !ta.value.replace(/^\s+|\s+$/g, '');
        ta.value = F.serializePatterns(F.getPatterns());
        var msg = document.getElementById('setFreeePatMsg');
        if (msg) msg.textContent = '✓ 保存しました（' + n + '件' + (restored ? '・初期パターンに復帰' : '') + '）';
        /* 記号→パターンの自動候補を再描画して即反映 */
        if (window.ShiftFreeeUI && window.ShiftFreeeUI.app) window.ShiftFreeeUI.render();
      });
    },
    renderSettings: function () {
      var app = this.app, self = this;
      var s = app.settings;
      var dows = ['日', '月', '火', '水', '木', '金', '土'];
      var h = '<div class="formgrid">';
      h += '<label>休憩控除の閾値</label><select id="setThresh">' +
        '<option value="6"' + (s.breakThresholdH === 6 ? ' selected' : '') + '>拘束6時間以上で1h控除</option>' +
        '<option value="7"' + (s.breakThresholdH === 7 ? ' selected' : '') + '>拘束7時間以上で1h控除</option></select>';
      h += '<label>夜勤の休憩</label><input type="number" id="setNightBreak" step="0.5" value="' + ShiftEsc.esc(s.nightBreakH) + '" style="width:70px"> ';
      h += '<label>有給の扱い</label><label><input type="checkbox" id="setPaid"' + (s.paidLeaveCountsAsWork ? ' checked' : '') + '> 実働8hとして算入する</label>';
      h += '<label>常勤換算の分母</label><input type="number" id="setFte" value="' + ShiftEsc.esc(s.fteBaseHours) + '" style="width:70px"> h（4週）';
      h += '<label for="setExclude">取込で除外する姓</label><div><input type="text" id="setExclude" value="' +
        ShiftEsc.esc((s.excludeSurnames || []).join('、')) + '" style="width:220px" placeholder="例）見本、サンプル">' +
        '<div class="muted">希望休フォーム・職員マスタの貼り付け取込で、この姓で始まる氏名を自動除外します（テスト用のダミー回答を弾く用途）。' +
        '複数は「、」か「,」で区切ってください。空欄なら除外しません。' +
        '入力した内容は他の設定と同じく同期先（Drive）に保存され他の端末にも反映されます。公開されるアプリ本体には含まれません</div></div>';
      h += '<label>週の起点曜日</label><select id="setWeekStart">';
      for (var w = 0; w < 7; w++) h += '<option value="' + w + '"' + (s.weekStartDow === w ? ' selected' : '') + '>' + dows[w] + '</option>';
      h += '</select>';
      h += '<label>印刷用紙</label><select id="setPrint">' +
        '<option value="A3 landscape"' + (s.printSize === 'A3 landscape' ? ' selected' : '') + '>A3 横（既定）</option>' +
        '<option value="A4 landscape"' + (s.printSize === 'A4 landscape' ? ' selected' : '') + '>A4 横</option></select>';
      h += '</div><p class="muted">※早番・遅番の必要数は、<b>シフト表の下部</b>で設定します（「前提」欄＝その月の既定、各日のマスへ入力＝その日だけ変更）。</p>';
      h += '<h3>グループ見出し行の色（印刷にも反映）</h3><table class="plain" style="max-width:420px"><tr><th>行</th><th>セル色</th><th>文字色</th></tr>';
      var gdefs = [['night', '夜勤専従'], ['visit', '訪問介護・施設'], ['day', 'デイサービス']];
      var gcs = s.groupColors || {};
      for (var gi = 0; gi < gdefs.length; gi++) {
        var gc = gcs[gdefs[gi][0]] || { bg: '#1a4a80', text: '#ffffff' };
        h += '<tr><td>' + gdefs[gi][1] + '</td>' +
          '<td><input type="color" class="setGc" data-g="' + gdefs[gi][0] + '" data-k="bg" value="' + ShiftEsc.esc(gc.bg) + '"></td>' +
          '<td><input type="color" class="setGc" data-g="' + gdefs[gi][0] + '" data-k="text" value="' + ShiftEsc.esc(gc.text) + '"></td></tr>';
      }
      h += '</table><div style="margin-top:10px"><button class="act" id="setSave">設定を保存</button> <span class="muted" id="setMsg"></span></div>';
      document.getElementById('settingsForm').innerHTML = h;
      document.getElementById('setSave').onclick = function () {
        if (app.leaseGuard()) return;
        s.breakThresholdH = parseInt(document.getElementById('setThresh').value, 10);
        s.nightBreakH = parseFloat(document.getElementById('setNightBreak').value) || 2;
        s.paidLeaveCountsAsWork = document.getElementById('setPaid').checked;
        s.fteBaseHours = parseInt(document.getElementById('setFte').value, 10) || 160;
        /* 除外する姓（「、」「,」区切り）。空要素は捨てる＝空文字が入って全件除外になるのを防ぐ */
        var exRaw = String(document.getElementById('setExclude').value || '').split(/[、,]/), exList = [], ex1;
        for (var ei = 0; ei < exRaw.length; ei++) { ex1 = exRaw[ei].replace(/[\s　]+/g, ''); if (ex1) exList.push(ex1); }
        s.excludeSurnames = exList;
        s.weekStartDow = parseInt(document.getElementById('setWeekStart').value, 10);
        s.printSize = document.getElementById('setPrint').value;
        if (!s.groupColors) s.groupColors = {};
        var gcs2 = document.querySelectorAll('.setGc');
        for (var g2 = 0; g2 < gcs2.length; g2++) {
          var gk = gcs2[g2].getAttribute('data-g');
          if (!s.groupColors[gk]) s.groupColors[gk] = { bg: '#1a4a80', text: '#ffffff' };
          s.groupColors[gk][gcs2[g2].getAttribute('data-k')] = gcs2[g2].value;
        }
        app.saveSettings();
        document.getElementById('setMsg').textContent = '✓ 保存しました';
        app.rerender();
      };
    },

    /* ── 同期設定 ── */
    initSync: function () {
      var app = this.app;
      var Store = window.ShiftStore;
      var cfg = Store.getSyncConfig() || {};
      /* GAS 同期URLの形式検証（care-schedule / work-schedule と同一規則）。
       * 手入力の誤URLが su_sync_common 経由で他アプリへ伝播するのを防ぐ（2026-07-10 追加）。
       * 空欄は「同期オフ」として従来どおり許可＝非空の値にのみ適用する。 */
      var GAS_ENDPOINT_RE = /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/;
      function badSyncUrl_(u) { return !!u && !GAS_ENDPOINT_RE.test(u); }
      var URL_ERR = '✗ URL は https://script.google.com/macros/s/.../exec の形式である必要があります';
      document.getElementById('syncUrl').value = cfg.url || '';
      document.getElementById('syncToken').value = cfg.token || '';
      /* ★確かめてから保存（2026-09-25）。接続先か合言葉を変えた保存は、その組で ping して
       * 【統合同期GASだと確認できた時だけ】保存する。確認できなければ何も保存しない（いまの同期先を残す）。
       * 空欄（同期オフ）・変更の無い保存は従来どおり確かめずに保存する。 */
      var syncBusy_ = false;
      function syncEdited_(u, t) {
        var cur = Store.getSyncConfig() || {};
        return u !== String(cur.url || '').trim() || t !== String(cur.token || '').trim();
      }
      document.getElementById('syncSave').onclick = function () {
        if (app.fieldGuard('sync')) return;   /* 現場端末は同期先を変えない（2026-10-14） */
        var msg = document.getElementById('syncMsg');
        var u = document.getElementById('syncUrl').value.trim();
        var t = document.getElementById('syncToken').value.trim();
        if (badSyncUrl_(u)) { msg.textContent = URL_ERR; return; }
        if (!u) {                                   /* 空欄＝同期オフ（共通キーには触れない・従来どおり） */
          Store.setSyncConfig({ url: u, token: t });
          msg.textContent = '✓ 保存しました';
          return;
        }
        /* 接続先を変えない保存では何も書かない（2026-09-25・レビュー指摘 中-2）。以前はここで setSyncConfig を呼び、
         * 共通キーが無く後方互換キーだけで動く端末では、確かめていない旧キーのURLを3アプリ共通の接続先へ書いていた */
        if (!syncEdited_(u, t)) {
          msg.textContent = '✓ 保存しました（接続先は変更なし）';
          return;
        }
        if (syncBusy_) return;
        syncBusy_ = true;
        msg.textContent = '同期先を確かめています…（最長30秒）';
        Store.verifySyncTarget(u, t).then(function (v) {
          syncBusy_ = false;
          if (v !== 'ok') {
            msg.textContent = '✗ 保存していません：' + Store.syncTargetMessage(v) + '（いまの同期先のままです）';
            return;
          }
          Store.setSyncConfig({ url: u, token: t });
          msg.textContent = '✓ 同期先を確認して保存しました';
        });
      };
      /* 接続テストは、入力中の組を【保存せずに】確かめる（以前は保存してから確かめ、
       * 入居者マスタのGASにも「✓ 接続OK」と出していた）。 */
      document.getElementById('syncTest').onclick = function () {
        var msg = document.getElementById('syncMsg');
        var u = document.getElementById('syncUrl').value.trim();
        var t = document.getElementById('syncToken').value.trim();
        if (badSyncUrl_(u)) { msg.textContent = URL_ERR; return; }
        if (!u) { msg.textContent = '✗ URL が空です'; return; }
        msg.textContent = '接続中…';
        var edited = syncEdited_(u, t);
        Store.verifySyncTarget(u, t).then(function (v) {
          msg.textContent = (v === 'ok' ? '✓ ' : '✗ ') + Store.syncTargetMessage(v)
            + (edited ? '（まだ保存していません。［保存］で反映します）' : '');
        });
      };
      document.getElementById('syncNow').onclick = function () {
        var msg = document.getElementById('syncMsg');
        msg.textContent = '同期中…';
        /* 表示月の窓に絞った keyed pull（2026-09-23・全量pull は他アプリのファイルまで取り込むため）。
         * 取得できた時の画面反映は manualSync_ が行う＝失敗時だけ従来どおりここで読み直す。 */
        app.manualSync_().then(function (r) {
          msg.textContent = r === 'ok' ? '✓ 同期完了' : '✗ ' + Store.statusDetail;
          if (r !== 'ok') app.reloadFromStore();
        });
      };
      /* 端末名（他端末に「◯◯が編集中」と出る表示名）。初回は編集モードON時の入力欄で聞くが、
       * あとから直せる場所が無かった（2026-08-18 追加）。
       * この端末だけの設定（local: 接頭辞＝同期対象外）なので閲覧モードでも変更できる＝leaseGuard は通さない。
       * 空欄は保存しない（未設定に戻すと編集モードONのたびに入力を求められるため）。 */
      var dnIn = document.getElementById('deviceNameInput');
      var dnMsg = document.getElementById('deviceNameMsg');
      var dnBtn = document.getElementById('deviceNameSave');
      if (dnIn) dnIn.value = Store.getLocal('deviceName', '') || '';
      if (dnBtn) {
        dnBtn.onclick = function () {
          /* GAS 側の clampStr_(name, LOCK_NAME_MAX=40) と同値でクランプ＝送信時に黙って切られない */
          var v = String(dnIn ? dnIn.value : '').trim().slice(0, 40);
          if (!v) {
            if (dnMsg) dnMsg.textContent = '✗ 端末の名前を入力してください（例: 事務所PC）';
            return;
          }
          Store.setLocal('deviceName', v);
          if (dnIn) dnIn.value = v;
          if (dnMsg) dnMsg.textContent = '✓ 保存しました（他の端末には次に編集モードをオンにしたときから反映されます）';
        };
      }
    },

    /* ── バックアップ ── */
    initBackup: function () {
      var app = this.app;
      var Store = window.ShiftStore;
      document.getElementById('backupExport').onclick = function () {
        if (app.fieldGuard('backupExport')) return;   /* 現場端末は職員の個人情報を丸ごと書き出さない（2026-10-17） */
        var data = JSON.stringify(Store.exportAll(), null, 1);
        var blob = new Blob([data], { type: 'application/json' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'shiftapp-backup-' + new Date().toISOString().slice(0, 10) + '.json';
        a.click();
        document.getElementById('backupMsg').textContent = '✓ ダウンロードしました';
      };
      document.getElementById('backupImport').addEventListener('change', function (e) {
        var file = e.target.files[0];
        if (!file) return;
        /* 取込は同期対象キーを全面上書きする＝閲覧モードでは受け付けない（無音で0件になるのを防ぐ） */
        if (app.leaseGuard()) { e.target.value = ''; return; }
        var reader = new FileReader();
        reader.onload = function () {
          var msgEl = document.getElementById('backupMsg');
          var obj;
          /* 先頭の見えない印（BOM）は外して読む（Windows のメモ帳などで開いて保存し直すと付く・2026-11-13） */
          try { obj = JSON.parse(String(reader.result).replace(/^\uFEFF/, '')); }
          catch (err) { msgEl.textContent = '✗ ファイルを読めませんでした（壊れているか、バックアップのファイルではありません）'; e.target.value = ''; return; }
          /* 「📤 月を書き出す」で作ったファイルをここで選んだ時は、「📥 月を取り込む」と同じ処理へ回す
           * （全データのバックアップとは形が違うため、以前は「バックアップ形式が不正です」で止まっていた・2026-11-13 代表者の報告） */
          if (obj && obj.app === 'shiftapp-month') {
            e.target.value = '';
            msgEl.textContent = '月の受け渡し用のファイルです。「📥 月を取り込む」と同じ処理で取り込みます。';
            app.importMonth(obj);
            return;
          }
          if (!obj || obj.app !== 'shiftapp' || !obj.data) {
            e.target.value = '';
            msgEl.textContent = '✗ シフト作成アプリのバックアップではありません（' +
              (obj && obj.app ? '種類: ' + String(obj.app).slice(0, 40) : '形が違います') +
              '）。勤務表の［マスタ］→［設定］の「控えのファイルに書き出す」で作ったファイル（shiftapp-backup-日付.json）を選んでください。';
            return;
          }
          /* 取込は現在のデータを上書きするため、中身（書き出し日時・キー数）を示して明示確認を取る。
           * 確認前にファイル選択を解除する＝キャンセル時は何も書き換わらず、同じファイルを選び直せる。 */
          var keys = 0;
          if (obj && obj.data) {
            for (var k in obj.data) { if (Object.prototype.hasOwnProperty.call(obj.data, k)) keys++; }
          }
          var when = (obj && obj.exportedAt) ? String(obj.exportedAt) : '不明';
          e.target.value = '';
          app.confirm('バックアップの取り込み',
            '書き出し日時: ' + when + '\n含まれるキー数: ' + keys +
            '\n\nこの内容を現在のデータへ取り込みます（勤務表は上書き前に端末内へ1世代退避します）。実行しますか？',
            function () {
              try {
                var res = Store.importAll(obj);
                var msg = '✓ ' + res.count + 'キーを取り込みました';
                if (res.staffReport) {
                  msg += '（職員: フィールド温存' + res.staffReport.preserved + '名・追加' + res.staffReport.added +
                         '名・既存のみ' + res.staffReport.keptLocalOnly + '名を保持）';
                }
                msgEl.textContent = msg;
                app.reloadFromStore();
              } catch (err) {
                msgEl.textContent = '✗ ' + err.message;
              }
            });
        };
        reader.readAsText(file);
      });
    }
  };

  /* helpers */
  /* 退避データの「内容の目安」。中身を開かずに、どれを取り出すか選べる程度の情報だけ出す
   * （氏名・勤務内容は一覧に並べない＝肩越しの覗き見を想定）。 */
  function rescueHint_(data) {
    if (data === null || data === undefined) return '（空）';
    if (Object.prototype.toString.call(data) === '[object Array]') return data.length + '件';
    if (typeof data === 'object') {
      if (data.cells) {
        var n = 0, sid, day;
        for (sid in data.cells) {
          if (!Object.prototype.hasOwnProperty.call(data.cells, sid)) continue;
          for (day in data.cells[sid]) {
            if (Object.prototype.hasOwnProperty.call(data.cells[sid], day) && data.cells[sid][day]) n++;
          }
        }
        return '勤務 ' + n + 'セル';
      }
      var c = 0, key;
      for (key in data) { if (Object.prototype.hasOwnProperty.call(data, key)) c++; }
      return c + '項目';
    }
    return '—';
  }
  function fmtRescueTime_(ms) {
    try {
      var d = new Date(ms);
      var p = function (n) { return n < 10 ? '0' + n : '' + n; };
      return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    } catch (e) { return String(ms); }
  }
  function closestTag(el, tag) {
    while (el && el !== document) {
      if (el.tagName && el.tagName.toLowerCase() === tag) return el;
      el = el.parentNode;
    }
    return null;
  }
  function groupIdx(g) { return g === 'night' ? 0 : (g === 'day' ? 2 : 1); }
  function groupLabel(g) {
    for (var i = 0; i < GROUPS.length; i++) { if (GROUPS[i].key === g) return GROUPS[i].label; }
    return '訪問介護・施設';
  }
  function newId() { return ShiftIds.newStaffId(); }   /* 職員 ID の作り方は src/logic/ids.js の1か所（2026-10-11） */
  function normName(n) { return String(n).replace(/[\s　]+/g, ''); }
  function guessGroup(p) {
    if (p.note && p.note.indexOf('夜勤専従') >= 0) return 'night';
    if (p.mainDivision === '通所') return 'day';
    return 'visit';
  }
  function checkedValues(sel) {
    var els = document.querySelectorAll(sel);
    var out = [];
    for (var i = 0; i < els.length; i++) out.push(els[i].value);
    return out;
  }
  function typeSelect(t) {
    var opts = [['work', '勤務'], ['nightIn', '夜勤入り'], ['nightOut', '夜勤上がり'], ['off', '休み'], ['paidOff', '有給'], ['publicOff', '公休']];
    var h = '<select data-f="type">';
    for (var i = 0; i < opts.length; i++) {
      h += '<option value="' + opts[i][0] + '"' + (t === opts[i][0] ? ' selected' : '') + '>' + opts[i][1] + '</option>';
    }
    return h + '</select>';
  }
  function catSelect(c) {
    var opts = [['early', '早番'], ['mid', '日勤'], ['late', '遅番'], ['night', '夜勤'], ['off', '休み']];
    var h = '<select data-f="cat">';
    for (var i = 0; i < opts.length; i++) {
      h += '<option value="' + opts[i][0] + '"' + (c === opts[i][0] ? ' selected' : '') + '>' + opts[i][1] + '</option>';
    }
    return h + '</select>';
  }
  /* セル色を出す区分（2026-07-24 追加）。空＝全区分＝従来どおり。
   * 例: 9-12 に「通所」を選ぶと、施設行・訪問行の 9-12 には色が付かなくなる。 */
  function colorDivSelect(cd) {
    var opts = [['', '全区分'], ['施設', '施設'], ['訪問', '訪問'], ['通所', '通所']];
    var h = '<select data-f="colorDiv">';
    for (var i = 0; i < opts.length; i++) {
      h += '<option value="' + opts[i][0] + '"' + ((cd || '') === opts[i][0] ? ' selected' : '') + '>' + opts[i][1] + '</option>';
    }
    return h + '</select>';
  }
  function preview(s, app) {
    if (s.type === 'work' && s.start && s.end) {
      var TC = window.ShiftTimecalc, Sy = window.ShiftSymbols;
      var bound = Sy.timeToMin(s.end) - Sy.timeToMin(s.start);
      if (bound > 0) return (TC.workMinutes(bound, TC.fillSettings(app.settings)) / 60) + 'h';
    }
    if (s.type === 'nightIn' && s.start && s.pairEnd) {
      var Sy2 = window.ShiftSymbols;
      var b = (1440 - Sy2.timeToMin(s.start)) + Sy2.timeToMin(s.pairEnd);
      return (b - app.settings.nightBreakH * 60) / 60 + 'h';
    }
    if (s.type === 'paidOff') return '8h';
    return '0h';
  }
  function openDrawer(html) {
    document.getElementById('drawer').innerHTML = html;
    document.getElementById('drawer').classList.add('open');
    document.getElementById('overlay').classList.add('on');
    document.getElementById('overlay').onclick = closeDrawer;
  }
  function closeDrawer() {
    document.getElementById('drawer').classList.remove('open');
    document.getElementById('overlay').classList.remove('on');
  }

  window.ShiftMaster = Master;
})();
/* ===== src/ui/requests.js ===== */
/* requests.js — 希望休画面（フォーム回答取込・編集・シフトへ反映） */
(function () {
  'use strict';
  var IM = window.ShiftImporters;

  var Requests = {
    app: null,
    parsed: null,

    init: function (app) {
      this.app = app;
      var self = this;
      document.getElementById('reqParse').addEventListener('click', function () { self.parse(); });
      document.getElementById('reqApply').addEventListener('click', function () { self.applyToPlan(); });
    },

    render: function () {
      var app = this.app;
      var reqs = app.requests;
      var days = app.days;
      var w = 110 + days * 28;
      var h = '<div class="hint" style="margin:2px 0 6px;color:#666;font-size:0.6875rem">セルをクリックすると <b>希 → 有 → 消去</b>（削除）と切り替わります。読み込んだ希望休・有給も、ここでクリック消去できます。</div>';
      h += '<table class="plain eqcols" style="font-size:0.6875rem;table-layout:fixed;width:' + w + 'px"><colgroup><col style="width:110px">';
      for (var c = 0; c < days; c++) h += '<col style="width:28px">';
      h += '</colgroup>';
      /* 日付ヘッダー行を変数化し、最上部・中盤・最下部の3か所へ複製（縦長でも日付が分かるように） */
      var hdr = '<tr class="reqhdr"><th>氏名</th>';
      for (var d = 1; d <= days; d++) hdr += '<th style="text-align:center">' + d + '</th>';
      hdr += '</tr>';
      /* 当月の表示対象の職員だけを先に抽出し、日付の見出しを挟む行を決める。
       * 休職・非表示に加え、退職月より後の月は退職した職員を出さない（シフト表と同じ判定 isStaffVisible・本人指示 2026-11-13） */
      var staff = visibleStaff(app, app.requestsSorted());
      var mid = staff.length >= 6 ? Math.floor(staff.length / 2) : -1;  /* 行数が少なければ中盤行は出さない */
      h += hdr;  /* 最上部 */
      for (var i = 0; i < staff.length; i++) {
        if (i === mid) h += hdr;  /* 中盤 */
        var st = staff[i];
        var nm = IM.normalizeName(st.name);
        var row = reqs[nm] || {};
        h += '<tr data-sid="' + ShiftEsc.esc(st.id) + '" draggable="true"><td style="cursor:grab" title="ドラッグで並べ替え（希望休画面専用の並び順）">' + ShiftEsc.esc(st.name) + '</td>';
        for (var d2 = 1; d2 <= days; d2++) {
          var v = row[d2] || row[String(d2)] || '';
          h += '<td style="text-align:center;cursor:pointer" data-nm="' + ShiftEsc.esc(nm) + '" data-day="' + d2 + '">' +
            (v === '希' ? '<span style="color:#c0392b">希</span>' : v === '有' ? '<span style="color:#b7950b">有</span>' : '') + '</td>';
        }
        h += '</tr>';
      }
      if (staff.length) h += hdr;  /* 最下部 */
      h += '</table>';
      var el = document.getElementById('reqGrid');
      el.innerHTML = h;
      var self = this;
      /* 行のドラッグ&ドロップ（希望休専用の並び順 requestOrder） */
      var dragSid = null;
      el.addEventListener('dragstart', function (e) {
        var tr = e.target;
        while (tr && tr.tagName !== 'TR') tr = tr.parentNode;
        if (tr) dragSid = tr.getAttribute('data-sid');
      });
      el.addEventListener('dragover', function (e) { e.preventDefault(); });
      el.addEventListener('drop', function (e) {
        e.preventDefault();
        var tr = e.target;
        while (tr && tr.tagName !== 'TR') tr = tr.parentNode;
        if (tr && dragSid && tr.getAttribute('data-sid') && tr.getAttribute('data-sid') !== dragSid) {
          self.app.reorderRequests(dragSid, tr.getAttribute('data-sid'));
          self.render();
        }
        dragSid = null;
      });
      el.onclick = function (e) {
        if (self.app.leaseGuard()) return;   /* 閲覧モードでは希望休を書き換えない */
        var td = e.target;
        while (td && td !== el && !(td.getAttribute && td.getAttribute('data-nm'))) td = td.parentNode;
        if (!td || td === el) return;
        var nm = td.getAttribute('data-nm');
        var day = td.getAttribute('data-day');
        var reqs2 = self.app.requests;
        if (!reqs2[nm]) reqs2[nm] = {};
        var cur = reqs2[nm][day] || '';
        var next = cur === '' ? '希' : (cur === '希' ? '有' : '');
        if (next === '') delete reqs2[nm][day]; else reqs2[nm][day] = next;
        self.app.saveRequests();
        self.render();
      };
    },

    parse: function () {
      var app = this.app, self = this;
      var text = document.getElementById('reqPaste').value;
      var msg = document.getElementById('reqParseMsg');
      if (!text.trim()) { msg.textContent = 'データを貼り付けてください'; return; }
      var r = IM.parseRequestTSV(text, visibleStaff(app, app.staff));   /* 退職月より後の職員は名簿に入れない＝「不一致」に出る */
      this.parsed = r;
      msg.textContent = '';
      var names = [];
      for (var nm in r.entries) names.push(nm);
      var h = '<h3>解析結果</h3><p>' +
        '<span class="badge new">一致 ' + r.matched.length + '名</span>' +
        (r.unmatched.length ? '<span class="badge ex">不一致 ' + r.unmatched.length + '名: ' + ShiftEsc.esc(r.unmatched.join('、')) + '</span>' : '') +
        (r.excluded.length ? '<span class="badge ex">除外 ' + r.excluded.length + '名</span>' : '') + '</p>';
      h += '<table class="plain"><tr><th>氏名</th><th>希望休・有休</th></tr>';
      for (var i = 0; i < names.length; i++) {
        var e = r.entries[names[i]];
        var ds = [];
        for (var d in e) ds.push(d + '日:' + e[d]);
        h += '<tr><td>' + ShiftEsc.esc(names[i]) + '</td><td>' + ShiftEsc.esc(ds.join(' ')) + '</td></tr>';
      }
      h += '</table><div class="flexrow" style="margin-top:8px"><button class="act" id="reqImportGo">この内容で登録する（既存の希望休と統合）</button></div>';
      document.getElementById('reqPreview').innerHTML = h;
      document.getElementById('reqImportGo').onclick = function () {
        if (app.leaseGuard()) return;        /* 取込の登録も編集モードだけ（解析・プレビューは閲覧でも可） */
        var reqs = app.requests;
        var n = 0, hiddenN = 0;
        /* この月に出ない職員（退職月より後・休職・非表示）の名前の行は登録しない（2026-11-13）。
         * 名簿に無い名前（表記ゆれ等）はこれまでどおり登録する */
        var hidden = {};
        for (var hi = 0; hi < (app.staff || []).length; hi++) {
          var hs = app.staff[hi];
          if (hs && visibleStaff(app, [hs]).length === 0) hidden[IM.normalizeName(hs.name)] = true;
        }
        for (var nm2 in r.entries) {
          if (hidden[nm2]) { hiddenN++; continue; }
          reqs[nm2] = r.entries[nm2];
          n++;
        }
        app.saveRequests();
        document.getElementById('reqPreview').innerHTML = '<p>✓ ' + n + '名分を登録しました' +
          (hiddenN ? '（この月に表示しない職員（退職・休職・非表示） ' + hiddenN + '名分は登録していません）' : '') + '</p>';
        self.render();
        app.rerender();
      };
    },

    applyToPlan: function () {
      var app = this.app;
      if (app.leaseGuard()) return;
      if (app.lockGuard()) return;   /* ロック中の月は予定（確定版）へ反映しない */
      var sched = app.getSched('plan');
      var n = 0, skipped = 0;
      /* タイミー介・看の自動の数（2026-12-10）: 予定を表示している時だけ、デイの人数が変わった日を計算し直す */
      var tOn = app.layer === 'plan' && typeof app.timeeDayCounts_ === 'function';
      var tBefore = tOn ? app.timeeDayCounts_(sched) : null;
      var staffList = visibleStaff(app, app.staff);   /* 退職月より後・休職・非表示の職員の行へは書かない */
      for (var i = 0; i < staffList.length; i++) {
        var st = staffList[i];
        /* 氏名が「派遣」だけの仮の行（人を決める前の行）へは書かない（grid.js の isPlaceholderStaff と同じ判定・代表者の決定 2026-12-21「外す」） */
        if (String(st.name || '').replace(/[\s\u3000（）()]/g, '') === '派遣') continue;
        var row = app.requests[IM.normalizeName(st.name)];
        if (!row) continue;
        if (!sched.cells[st.id]) sched.cells[st.id] = {};
        for (var d in row) {
          var day = String(parseInt(d, 10));
          if (sched.cells[st.id][day]) { skipped++; continue; }
          /* 夜勤者は訪問の行に夜勤・有給を入れる。訪問の行に入っている日は主セルへ書かない（見えない二重の休みを作らない・2026-12-02） */
          if (st.group === 'night' && (st.mainDivision || '施設') === '施設' &&
              (((sched.subCells || {})[st.id] || {})['訪問'] || {})[day]) { skipped++; continue; }
          sched.cells[st.id][day] = row[d];
          n++;
        }
      }
      if (tOn && tBefore) { app.sched = sched; app.applyTimeeAutoChanged_(tBefore); }   /* 保存（saveSched）でも同じ物を表示に使う */
      app.saveSched('plan', sched);
      app.confirmInfo('反映完了', n + 'セルに書き込みました' + (skipped ? '（入力済み ' + skipped + 'セルはスキップ）' : ''));
      app.rerender();
    }
  };

  /* 表示中の月に出る職員だけを返す（判定は app.isStaffVisible＝休職・非表示・退職月より後を除く） */
  function visibleStaff(app, list) {
    var out = [];
    for (var i = 0; i < (list || []).length; i++) {
      var st = list[i];
      if (!st) continue;
      if (typeof app.isStaffVisible === 'function' ? app.isStaffVisible(st) : st.active !== false) out.push(st);
    }
    return out;
  }


  window.ShiftRequests = Requests;
})();
/* ===== src/ui/freee_ui.js ===== */
/* freee_ui.js — freee勤怠CSVパネル（従業員コード取込・対応表・CSV出力）
 * データ: staff[].empCode（職員マスタと同期）/ Store 'freee' = {patternMap, offNames}
 * 旧Safari互換のため ?. / ?? / replaceAll は使用しない */
(function () {
  'use strict';
  var F = window.ShiftFreee;
  var Sym = window.ShiftSymbols;
  var Store = window.ShiftStore;


  var FreeeUI = {
    app: null,

    init: function (app) {
      this.app = app;
      var self = this;
      document.getElementById('frPasteApply').addEventListener('click', function () { self.applyPaste(); });
      document.getElementById('frCSV').addEventListener('click', function () {
        self.exportCsv(document.getElementById('frLayer').value,
          document.getElementById('frDivision').value, document.getElementById('frWarn'));
      });
      document.getElementById('frDivision').addEventListener('change', function () { self.render(); });
      document.getElementById('frLayer').addEventListener('change', function () { self.render(); });
      /* シフト表ツールバーから開くダイアログ */
      document.getElementById('frdClose').addEventListener('click', function () {
        document.getElementById('dlgFreee').close();
      });
      document.getElementById('frdLayer').addEventListener('change', function () { self.updateDialogInfo(); });
      document.getElementById('frdDivision').addEventListener('change', function () { self.updateDialogInfo(); });
      document.getElementById('frdCSV').addEventListener('click', function () {
        self.exportCsv(document.getElementById('frdLayer').value,
          document.getElementById('frdDivision').value, document.getElementById('frdWarn'));
      });
      /* 行政提出ビューが表示されるたびに描画（appのビュー切替に乗る） */
      var view = document.getElementById('view-official');
      var mo = new MutationObserver(function () {
        if (view.classList.contains('on')) self.render();
      });
      mo.observe(view, { attributes: true, attributeFilter: ['class'] });
      this.render();
    },

    /* CSV出力に使う名簿。凍結済みの月は当時の名簿(monthRoster)が正＝マスタの後日変更を過去月へ波及させない。
     * ただし従業員コード(empCode)は運用属性なのでマスタ現在値を優先マージする（resolveConsRule と同じ整理）。
     * 対象人数の表示もこの名簿で数え、表示件数とCSV出力件数の食い違いを防ぐ。 */
    exportRoster: function () {
      var app = this.app;
      var roster = (typeof app.monthRoster === 'function') ? app.monthRoster() : (app.staff || []);
      var out = [];
      for (var i = 0; i < roster.length; i++) {
        var st = roster[i];
        if (!st) continue;
        var m = (typeof app.masterStaffById_ === 'function') ? app.masterStaffById_(st.id) : null;
        /* マスタ側にコードが無い場合は凍結名簿の値を残す（コードを失わない） */
        if (!m || !m.empCode || m.empCode === st.empCode) { out.push(st); continue; }
        var merged = {};
        for (var k in st) { if (Object.prototype.hasOwnProperty.call(st, k)) merged[k] = st[k]; }
        merged.empCode = m.empCode;
        out.push(merged);
      }
      return out;
    },

    /* 対象職員数（指定事業所・従業員コード設定済み・在籍） */
    countTargets: function (division) {
      var n = 0;
      var staff = this.exportRoster();
      for (var i = 0; i < staff.length; i++) {
        var st = staff[i];
        if (st.active === false || !st.empCode) continue;
        if (typeof this.app.isVisibleInMonth === 'function' && !this.app.isVisibleInMonth(st, this.app.ym)) continue;   /* CSV と同じ数え方（退職月より後は数えない） */
        if (division && division !== '全' && (st.mainDivision || '施設') !== division) continue;
        n++;
      }
      return n;
    },

    /* ツールバーの「freee出力」ダイアログを開く（現在のレイヤを初期選択） */
    openDialog: function () {
      var dl = document.getElementById('frdLayer');
      dl.value = (this.app.layer === 'actual') ? 'actual' : 'plan';
      document.getElementById('frdDivision').value = '全';
      document.getElementById('frdWarn').textContent = '';
      this.updateDialogInfo();
      document.getElementById('dlgFreee').showModal();
    },
    updateDialogInfo: function () {
      var div = document.getElementById('frdDivision').value;
      var lay = document.getElementById('frdLayer').value;
      var n = this.countTargets(div);
      document.getElementById('frdInfo').textContent =
        '出力対象: コード設定済み ' + n + '名（' + this.app.ym + '・' +
        (lay === 'actual' ? '実績' : '予定') + '・' + (div === '全' ? '全事業所' : div) + '）' +
        (n === 0 ? ' ← 先に「行政提出」画面のfreeeパネルで従業員コードを設定してください' : '');
    },

    cfg: function () {
      var c = Store.get('freee', null) || {};
      if (!c.patternMap) c.patternMap = {};
      if (!c.offNames) {
        c.offNames = {};
        for (var k in F.DEFAULT_OFF_NAMES) {
          if (Object.prototype.hasOwnProperty.call(F.DEFAULT_OFF_NAMES, k)) {
            c.offNames[k] = F.DEFAULT_OFF_NAMES[k];
          }
        }
      }
      /* 希望休(希)は公休として出力する。保存設定で空/未設定なら公休で補完（要件2）。
       * ユーザーが別値を明示設定している場合は尊重する。 */
      if (!c.offNames['希']) c.offNames['希'] = '公休';
      return c;
    },
    saveCfg: function (c) { Store.set('freee', c); },

    render: function () {
      this.renderEmpList();
      this.renderMapList();
      var div = document.getElementById('frDivision');
      var divVal = div ? div.value : '全';
      var n = this.countTargets(divVal);
      document.getElementById('frInfo').textContent =
        'コード設定済み ' + n + '名が出力対象（月: ' + this.app.ym +
        '・' + (divVal === '全' ? '全事業所' : divVal) + '）' +
        (n === 0 ? ' ← 下の「従業員コードの取込・編集」で設定してください' : '');
      /* いま効いている勤務パターン表を明示する（2026-08-22）。配信や端末保存で表が入れ替わっても
       * 画面から気づけるようにする＝取り違えたコードを黙って出し続けない。 */
      var pinfo = document.getElementById('frPatternInfo');
      if (pinfo && F.patternsStatus) {
        var ps = F.patternsStatus();
        pinfo.textContent = (ps.source === 'default')
          ? '勤務パターン表: 既定 ' + ps.total + '件を使用中（この端末での編集はありません）'
          : '勤務パターン表: この端末で編集した ' + ps.stored + '件を使用中'
            + (ps.addedFromDefault ? '（既定にしか無い ' + ps.addedFromDefault + '件を自動追記・計 ' + ps.total + '件）'
                                   : '（計 ' + ps.total + '件）');
      }
      /* コード未設定なら入力欄を自動で開く（折りたたみに隠れて気づかない問題を解消） */
      var det = document.getElementById('frEmpDetails');
      if (det && n === 0) det.open = true;
    },

    renderEmpList: function () {
      var el = document.getElementById('frEmpList');
      var staff = this.app.staff || [];
      var h = '<table class="plain"><tr><th>職員</th><th>従業員コード</th></tr>';
      for (var i = 0; i < staff.length; i++) {
        var st = staff[i];
        if (st.active === false) continue;
        h += '<tr><td>' + ShiftEsc.esc(st.name) + '</td>' +
          '<td><input data-sid="' + ShiftEsc.esc(st.id) + '" class="fr-emp" style="width:90px" ' +
          'value="' + ShiftEsc.esc(st.empCode || '') + '" placeholder="A000"></td></tr>';
      }
      h += '</table>';
      el.innerHTML = h;
      var self = this;
      var inputs = el.querySelectorAll('.fr-emp');
      for (var j = 0; j < inputs.length; j++) {
        inputs[j].addEventListener('change', function () {
          if (self.app.leaseGuard()) { self.render(); return; }   /* 閲覧モードでは保存しない（表示を元へ戻す） */
          var sid = this.getAttribute('data-sid');
          for (var k = 0; k < self.app.staff.length; k++) {
            if (self.app.staff[k].id === sid) self.app.staff[k].empCode = this.value.trim();
          }
          /* saveStaff 経由で端末バックアップにも反映＝同期でコードが消えない */
          if (typeof self.app.saveStaff === 'function') self.app.saveStaff();
          else Store.set('staff', self.app.staff);
          self.render();
        });
      }
    },

    applyPaste: function () {
      if (this.app.leaseGuard()) return;
      var text = document.getElementById('frPaste').value;
      var parsed = F.parseEmployeePaste(text);
      var out = document.getElementById('frPasteResult');
      if (!parsed.length) { out.textContent = 'コードと氏名の組を検出できませんでした'; return; }
      var m = F.matchEmployees(this.app.staff || [], parsed);
      var n = 0;
      for (var sid in m.assigned) {
        if (!Object.prototype.hasOwnProperty.call(m.assigned, sid)) continue;
        for (var i = 0; i < this.app.staff.length; i++) {
          if (this.app.staff[i].id === sid) { this.app.staff[i].empCode = m.assigned[sid]; n++; }
        }
      }
      /* saveStaff 経由で端末バックアップにも反映＝同期でコードが消えない */
      if (typeof this.app.saveStaff === 'function') this.app.saveStaff();
      else Store.set('staff', this.app.staff);
      var msg = n + '名に従業員コードを設定しました';
      if (m.ambiguous.length) msg += '／同姓のため保留 ' + m.ambiguous.length + '名（手入力してください）';
      if (m.unmatched.length) msg += '／職員に不在 ' + m.unmatched.length + '名';
      out.textContent = msg;
      document.getElementById('frPaste').value = '';
      this.render();
    },

    renderMapList: function () {
      var el = document.getElementById('frMapList');
      var cfg = this.cfg();
      var symbols = this.app.symbols || [];
      var h = '<table class="plain"><tr><th>記号</th><th>種別</th><th>自動候補</th>' +
        '<th>パターンコード</th><th>休暇名（空=出力しない）</th></tr>';
      for (var i = 0; i < symbols.length; i++) {
        var sd = symbols[i];
        if (sd.disabled) continue;
        var norm = Sym.normalizeCell(sd.code);
        var isWork = sd.type === 'work' || sd.type === 'nightIn';
        var isOff = sd.type === 'off' || sd.type === 'publicOff' || sd.type === 'paidOff';
        if (sd.type === 'nightOut') {
          h += '<tr><td>' + ShiftEsc.esc(sd.code) + '</td><td>夜勤上がり</td>' +
            '<td colspan="3" class="muted">前日の夜勤入りとペアで判定（明けのみの日は公休を出力）</td></tr>';
          continue;
        }
        var sug = isWork ? F.suggestForSymbol(symbols, sd.code) : null;
        h += '<tr><td>' + ShiftEsc.esc(sd.code) + '</td><td>' + ShiftEsc.esc(sd.label || '') + '</td>' +
          '<td>' + (sug ? ShiftEsc.esc(sug.code + ' ' + sug.name) : '<span class="muted">—</span>') + '</td>' +
          '<td>' + (isWork
            ? '<input class="fr-pat" data-sym="' + ShiftEsc.esc(norm) + '" style="width:70px" value="' +
              ShiftEsc.esc(cfg.patternMap[norm] || '') + '" placeholder="' + (sug ? ShiftEsc.esc(sug.code) : '') + '">'
            : '') + '</td>' +
          '<td>' + (isOff
            ? '<input class="fr-off" data-sym="' + ShiftEsc.esc(norm) + '" style="width:110px" value="' +
              ShiftEsc.esc(Object.prototype.hasOwnProperty.call(cfg.offNames, norm)
                ? cfg.offNames[norm]
                : (sd.type === 'paidOff' ? '有給休暇' : '公休')) + '">'
            : '') + '</td></tr>';
      }
      h += '</table><div class="muted">空欄のパターンコードは自動候補（出退勤時刻の一致）を使用します。</div>';
      el.innerHTML = h;
      var self = this;
      var pats = el.querySelectorAll('.fr-pat');
      for (var p = 0; p < pats.length; p++) {
        pats[p].addEventListener('change', function () {
          if (self.app.leaseGuard()) { self.renderMapList(); return; }
          var c = self.cfg();
          var v = this.value.trim();
          if (v) c.patternMap[this.getAttribute('data-sym')] = v;
          else delete c.patternMap[this.getAttribute('data-sym')];
          self.saveCfg(c);
        });
      }
      var offs = el.querySelectorAll('.fr-off');
      for (var o = 0; o < offs.length; o++) {
        offs[o].addEventListener('change', function () {
          if (self.app.leaseGuard()) { self.renderMapList(); return; }
          var c = self.cfg();
          c.offNames[this.getAttribute('data-sym')] = this.value.trim();
          self.saveCfg(c);
        });
      }
    },

    /* レイヤ・事業所を指定してCSV生成・ダウンロード（パネル/ダイアログ共通） */
    exportCsv: function (layer, division, warnEl) {
      var app = this.app;
      if (app.fieldGuard && app.fieldGuard('freeeCsv')) return;   /* 現場端末は職員の氏名つきの CSV を出さない（2026-10-17）。画面の2つのボタンともここを通る */
      var cfg = this.cfg();
      var sched = app.getSched(layer) || { cells: {} };
      var res = F.buildCsv({
        ym: app.ym,
        staff: this.exportRoster(),
        isVisible: (typeof app.isVisibleInMonth === 'function') ? function (st) { return app.isVisibleInMonth(st, app.ym); } : null,
        cells: sched.cells || {},
        subCells: sched.subCells || {},
        symbols: app.symbols || [],
        patternMap: cfg.patternMap,
        offNames: cfg.offNames,
        division: division
      });
      var divLabel = (!division || division === '全') ? '全事業所' : division;
      var msgs = [];
      if (!res.staffCount) {
        var detail = (res.noCode && res.noCode.length)
          ? 'シフト入力済みだがコード未設定: ' + res.noCode.slice(0, 10).join('、') +
            (res.noCode.length > 10 ? ' …' : '')
          : 'この月・事業所にシフト入力済みの職員がいません';
        if (warnEl) warnEl.textContent =
          '従業員コードが未設定のため出力できませんでした（' + divLabel + '）。\n' +
          '「行政提出」画面のfreeeパネルで各職員に従業員コードを設定してください' +
          '（freeeの従業員一覧を貼り付けると一括設定できます）。\n' + detail;
        return;
      }
      if (res.noCode && res.noCode.length) {
        msgs.push('⚠ コード未設定で出力できなかった職員 ' + res.noCode.length + '名: ' +
          res.noCode.slice(0, 8).join('、') + (res.noCode.length > 8 ? ' …' : ''));
      }
      if (res.warnings.length) {
        var w = res.warnings.slice(0, 8).map(function (x) {
          return x.name + ' ' + x.day + '日「' + x.raw + '」';
        }).join('、');
        msgs.push('⚠ パターン未対応 ' + res.warnings.length + '件（出力から除外）: ' + w +
          (res.warnings.length > 8 ? ' …' : ''));
      }
      var enc = F.encodeSjis(res.csv);
      if (enc.unknown.length) {
        msgs.push('⚠ Shift-JIS変換できない文字を「?」にしました: ' + enc.unknown.join(' '));
      }
      msgs.push('出力: ' + res.staffCount + '名・' + res.rows + '行（' + app.ym + '・' +
        (layer === 'plan' ? '予定' : '実績') + '・' + divLabel + '）');
      if (warnEl) warnEl.textContent = msgs.join('\n');
      var blob = new Blob([enc.bytes], { type: 'text/csv' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      var divSuffix = (!division || division === '全') ? '全事業所' : division;
      a.download = 'freee勤怠_' + app.ym + '_' + divSuffix + '.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 4000);
    }
  };

  window.ShiftFreeeUI = FreeeUI;
})();
/* ===== src/ui/facility.js ===== */
/* facility.js — 共通施設プロファイル（work-schedule と共有）＋初期設定ウィザード
 * localStorageキー su_facility_profile_v1（平文JSON・同一オリジンのアプリ間で共有）。
 * 事業所キー（施設/訪問/通所）は既存データ互換のため固定し、表示名だけを設定で差し替える。
 * 旧Safari互換のため ?. / ?? / replaceAll は使用しない。 */
(function () {
  'use strict';
  var PROFILE_KEY = 'su_facility_profile_v1';
  var OFFICE_KEYS = ['施設', '訪問', '通所'];
  var DOW = ['日', '月', '火', '水', '木', '金', '土'];
  var SELECT_IDS = ['offDivision', 'frDivision', 'frdDivision'];

  var app = null;   /* App参照（職員一括登録・再描画のため） */
  var dlg = null;   /* ウィザード用 dialog */
  var wiz = null;   /* 作業中プロファイル */
  var wizStep = 1;


  function defaultProfile() {
    return {
      version: 1, facilityName: '', setupDone: false, offices: [
        { key: '施設', label: '', enabled: true, closedWeekdays: [] },
        { key: '訪問', label: '', enabled: true, closedWeekdays: [] },
        { key: '通所', label: '', enabled: true, closedWeekdays: [0] }
      ]
    };
  }

  /* 保存/読込時に3事業所（固定キー）が必ず揃うよう整形。未知フィールドは捨てる。 */
  function normalizeProfile(p) {
    var d = defaultProfile();
    if (!p || typeof p !== 'object') return d;
    var byKey = {};
    if (p.offices && p.offices.length) {
      for (var i = 0; i < p.offices.length; i++) {
        var o = p.offices[i];
        if (o && o.key) byKey[o.key] = o;
      }
    }
    var out = {
      version: 1,
      facilityName: (typeof p.facilityName === 'string') ? p.facilityName : '',
      setupDone: p.setupDone === true,
      offices: []
    };
    for (var k = 0; k < OFFICE_KEYS.length; k++) {
      var key = OFFICE_KEYS[k];
      var src = byKey[key] || {};
      var dflt = d.offices[k];
      out.offices.push({
        key: key,
        label: (typeof src.label === 'string') ? src.label : '',
        enabled: src.enabled === false ? false : true,
        closedWeekdays: (src.closedWeekdays && typeof src.closedWeekdays.length === 'number')
          ? src.closedWeekdays.slice() : dflt.closedWeekdays.slice()
      });
    }
    return out;
  }

  /* 本体が壊れている/消えている時に退避(_bak)から拾い直す。
     既定値で開き直すと、設定済みの事業所表示名・定休日が失われたまま上書き保存されるため。 */
  function restoreFromBackup() {
    try {
      if (typeof localStorage === 'undefined') return null;
      var bak = localStorage.getItem(PROFILE_KEY + '_bak');
      if (!bak) return null;
      var p = normalizeProfile(JSON.parse(bak));
      if ((p.setupDone === true) || (p.facilityName !== '')) return p;   /* 設定済みの退避のみ採用 */
    } catch (e) {}
    return null;
  }

  function loadFacilityProfile() {
    try {
      if (typeof localStorage === 'undefined') return defaultProfile();
      var raw = localStorage.getItem(PROFILE_KEY);
      if (!raw) return restoreFromBackup() || defaultProfile();
      return normalizeProfile(JSON.parse(raw));
    } catch (e) { return restoreFromBackup() || defaultProfile(); }
  }

  /* ★戻り値は「保存に成功した」を意味しない。空上書きを拒否した場合は既存値を返す。
     呼び出し元を増やす時は、成功トーストを無条件に出さないこと。 */
  function saveFacilityProfile(p) {
    var np = normalizeProfile(p);
    /* ★work-schedule と共有するキー（2書き手）。設定が飛ぶと両アプリの事業所表示名・定休日が
       既定へ戻る。①上書き前に1世代退避 ②設定済みの内容を「空同然」の内容で潰さない、の2段で守る。
       ウィザードの完了・スキップはいずれも setupDone=true を立てるため、②が正常系を妨げることはない。 */
    try {
      if (typeof localStorage !== 'undefined') {
        var prevRaw = localStorage.getItem(PROFILE_KEY);
        if (prevRaw) {
          /* ★退避は JSON.parse より前に行う。壊れた値ほど手で救える情報が残っているのに、
             parse の例外で退避を飛ばすと、その唯一の材料を既定値で消してしまう。 */
          localStorage.setItem(PROFILE_KEY + '_bak', prevRaw);
          var prev = normalizeProfile(JSON.parse(prevRaw));
          var prevConfigured = (prev.setupDone === true) || (prev.facilityName !== '');
          var nextBlank = (np.setupDone !== true) && (np.facilityName === '');
          if (prevConfigured && nextBlank) return prev;   /* 空上書きを拒否し既存を温存 */
        }
      }
    } catch (e) { /* 退避・判定に失敗しても保存自体は続行する */ }
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(PROFILE_KEY, JSON.stringify(np));
    } catch (e) {}
    return np;
  }

  function officeByKey(key, profile) {
    var p = profile || loadFacilityProfile();
    for (var i = 0; i < p.offices.length; i++) if (p.offices[i].key === key) return p.offices[i];
    return null;
  }

  /* 施設情報の名前（無ければ空）。表示だけに使い端末の設定へ混ぜない（SA-03） */
  function facNameOf_(kind) {
    try {
      var F = window.SUFacility, n = (F && F.ready && F.ready() && F.nameOf) ? F.nameOf(kind) : '';
      return (typeof n === 'string') ? n.replace(/^\s+|\s+$/g, '') : '';
    } catch (e) { return ''; }
  }
  function officeLabel(key, profile) {
    var o = officeByKey(key, profile);
    return facNameOf_(key) || ((o && o.label) ? o.label : '');
  }

  /* labelが空ならkeyのみ、あれば「key（label）」形式 */
  function officeDisplay(key, profile) {
    var o = officeByKey(key, profile);
    if (!o) return key;
    var lb = officeLabel(key, profile);
    return lb ? (key + '（' + lb + '）') : key;
  }

  /* 3セットのプルダウン（施設/訪問/通所のoption）の表示名を書き換え、
   * 未使用事業所は隠す（現在選択中の値は壊さない）。valueは不変。 */
  function applyOfficeLabels() {
    var p = loadFacilityProfile();
    for (var s = 0; s < SELECT_IDS.length; s++) {
      var sel = document.getElementById(SELECT_IDS[s]);
      if (!sel) continue;
      var opts = sel.options;
      for (var i = 0; i < opts.length; i++) {
        var opt = opts[i];
        var o = officeByKey(opt.value, p);
        if (!o) continue;                 /* 「全」等は対象外 */
        opt.textContent = officeDisplay(opt.value, p);
        opt.hidden = (!o.enabled && sel.value !== opt.value);
      }
    }
  }

  /* ── 初期設定ウィザード ── */
  function ensureDialog() {
    dlg = document.getElementById('dlgFacility');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlgFacility';
      document.body.appendChild(dlg);
    }
    return dlg;
  }

  /* 初期設定の1段目で欄を出さずに見せた施設情報の施設名（無ければ空） */
  var wizFacShown = '';
  function openWizard() {
    ensureDialog();
    wizFacShown = '';
    wiz = loadFacilityProfile();   /* 既存値を初期表示 */
    wiz._names = '';               /* 職員一括入力の一時保持（保存時に破棄） */
    wizStep = 1;
    renderWizard();
    if (typeof dlg.showModal === 'function') { try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', 'open'); } }
    else dlg.setAttribute('open', 'open');
  }

  function closeWizard() {
    if (!dlg) return;
    if (typeof dlg.close === 'function') { try { dlg.close(); } catch (e) { dlg.removeAttribute('open'); } }
    else dlg.removeAttribute('open');
  }

  function captureStep() {
    if (wizStep === 1) {
      var f = document.getElementById('wizFacName');
      if (f) wiz.facilityName = f.value.replace(/^\s+|\s+$/g, '');
    } else if (wizStep === 2) {
      for (var i = 0; i < wiz.offices.length; i++) {
        var o = wiz.offices[i];
        var en = document.getElementById('wizEn_' + i);
        var lb = document.getElementById('wizLb_' + i);
        if (en) o.enabled = en.checked;
        if (lb) o.label = lb.value.replace(/^\s+|\s+$/g, '');
        var cw = [];
        for (var d = 0; d < 7; d++) {
          var c = document.getElementById('wizCw_' + i + '_' + d);
          if (c && c.checked) cw.push(d);
        }
        o.closedWeekdays = cw;
      }
    } else if (wizStep === 3) {
      var t = document.getElementById('wizNames');
      if (t) wiz._names = t.value;
    }
  }

  function renderWizard() {
    var h = '<h2>初期設定（' + wizStep + '/3）</h2>';
    if (wizStep === 1) {
      /* 施設情報（facility-profile.json）に施設名がある時は聞かずにその名前を出す。端末の設定には書かない（SA-03）。
       * 読めない・書いていない時だけ今までの欄を使う */
      var facN = facNameOf_('施設名');
      wizFacShown = facN;
      if (facN) {
        h += '<p class="muted">施設名は施設情報に書いてある名前を使います（ここで入れる必要はありません）。</p>';
        h += '<div class="formgrid"><label>施設名</label><span id="wizFacNameFixed">' + ShiftEsc.esc(facN) + '</span></div>';
      } else {
        h += '<p class="muted">施設名を設定します。ワークスケジュールアプリと共通の設定です（同じ端末なら一度の設定で両アプリに反映されます）。</p>';
        h += '<div class="formgrid"><label>施設名</label>' +
          '<input type="text" id="wizFacName" value="' + ShiftEsc.esc(wiz.facilityName) + '" placeholder="例: ○○ホーム"></div>';
      }
    } else if (wizStep === 2) {
      h += '<p class="muted">使用する事業所と、その表示名・定休日を設定します（表示名は空欄可＝区分名のみ表示）。</p>';
      if (facNameOf_('施設') || facNameOf_('訪問') || facNameOf_('通所')) {
        h += '<p class="muted">施設情報に名前が書いてある事業所は、その名前を表示に使います（ここの表示名は、施設情報を読めない時に使います）。</p>';
      }
      h += '<table class="plain"><tr><th>使用</th><th>区分</th><th>表示名</th><th>定休日</th></tr>';
      for (var i = 0; i < wiz.offices.length; i++) {
        var o = wiz.offices[i];
        h += '<tr><td style="text-align:center"><input type="checkbox" id="wizEn_' + i + '"' + (o.enabled ? ' checked' : '') + '></td>' +
          '<td>' + ShiftEsc.esc(o.key) + '</td>' +
          '<td><input type="text" id="wizLb_' + i + '" value="' + ShiftEsc.esc(o.label) + '" style="width:120px"></td><td>';
        for (var d = 0; d < 7; d++) {
          h += '<label style="margin-right:5px"><input type="checkbox" id="wizCw_' + i + '_' + d + '"' +
            (o.closedWeekdays.indexOf(d) >= 0 ? ' checked' : '') + '>' + DOW[d] + '</label>';
        }
        h += '</td></tr>';
      }
      h += '</table>';
    } else {
      h += '<p class="muted">職員名を改行区切りで入力すると、職員マスタへ一括登録します（グループ等は後から編集できます）。空欄でも構いません。</p>';
      h += '<textarea id="wizNames" rows="8" style="width:100%" placeholder="見本 甲&#10;見本 乙">' + ShiftEsc.esc(wiz._names || '') + '</textarea>';
    }
    h += '<div class="flexrow" style="justify-content:space-between;margin-top:12px">';
    h += '<button id="wizSkip" class="act ghost">あとで設定する</button><span>';
    if (wizStep > 1) h += '<button id="wizBack" class="act ghost">戻る</button> ';
    if (wizStep < 3) h += '<button id="wizNext" class="act">次へ</button>';
    else h += '<button id="wizDone" class="act">完了</button>';
    h += '</span></div>';
    dlg.innerHTML = h;
    bindWizard();
  }

  function bindWizard() {
    var skip = document.getElementById('wizSkip');
    if (skip) skip.addEventListener('click', function () {
      var p = loadFacilityProfile();   /* 既存設定は温存し setupDone だけ立てる */
      p.setupDone = true;
      saveFacilityProfile(p);
      closeWizard();
    });
    var back = document.getElementById('wizBack');
    if (back) back.addEventListener('click', function () { captureStep(); wizStep--; renderWizard(); });
    var next = document.getElementById('wizNext');
    if (next) next.addEventListener('click', function () { captureStep(); wizStep++; renderWizard(); });
    var done = document.getElementById('wizDone');
    if (done) done.addEventListener('click', function () { captureStep(); finishWizard(); });
  }

  function normName(n) { return String(n == null ? '' : n).replace(/[\s　]/g, ''); }
  function genId() { return ShiftIds.newStaffId(); }   /* 職員 ID の作り方は src/logic/ids.js の1か所（2026-10-11） */

  function finishWizard() {
    wiz.setupDone = true;
    /* 欄を出さなかった時も、端末の設定に施設名が無ければ見せた施設名を残す。ワークスケジュールは同じ鍵の施設名だけを見るため
     * （空のままだと24時間配置表が開けない・反証レビュー 2026-11-14・仮置き）。前から入っている名前は変えない */
    if (wizFacShown && !wiz.facilityName) wiz.facilityName = wizFacShown;
    saveFacilityProfile(wiz);
    /* 職員一括登録（既存マスタへ投入・氏名重複はスキップ）。
     * 施設情報そのものは端末ローカル（work-schedule と共有）なので閲覧モードでも保存できるが、
     * 職員マスタは同期対象データなので編集モードでのみ書き込む（閲覧中は案内だけ出してスキップ）。 */
    if (app && app.staff && wiz._names && !(app.leaseGuard && app.leaseGuard())) {
      var lines = String(wiz._names).split(/\r?\n/);
      var existing = {};
      for (var e = 0; e < app.staff.length; e++) existing[normName(app.staff[e].name)] = 1;
      var added = 0;
      for (var i = 0; i < lines.length; i++) {
        var nm = lines[i].replace(/^\s+|\s+$/g, '');
        if (!nm || existing[normName(nm)]) continue;
        app.staff.push({
          id: genId(), name: nm, group: 'visit', mainDivision: '訪問',
          qualifications: [], allowedSymbols: null, rules: { note: '' },
          countInHeadcount: true, active: true, order: app.staff.length
        });
        existing[normName(nm)] = 1;
        added++;
      }
      if (added && typeof app.saveStaff === 'function') app.saveStaff();
    }
    closeWizard();
    applyOfficeLabels();
    if (window.ShiftMaster && typeof window.ShiftMaster.render === 'function') window.ShiftMaster.render();
    if (app && typeof app.rerender === 'function') app.rerender();
  }

  /* 施設情報が後から届き表示名が変わる時だけ描き直す */
  function labelSig_() { return OFFICE_KEYS.map(function (k) { return officeLabel(k); }).join('|'); }
  var lateHooked = false;
  function hookLateFacility_() {
    var F = window.SUFacility;
    if (lateHooked || !F || typeof F.onReady !== 'function') return;
    lateHooked = true;
    var sig0 = labelSig_();
    try {
      F.onReady(function () {
        var sig1 = labelSig_();
        if (sig1 === sig0) return;
        sig0 = sig1;
        applyOfficeLabels();
        if (app && app.rerender) { try { app.rerender(); } catch (e) {} }
      });
    } catch (e) {}
  }

  function init(a) {
    app = a;
    applyOfficeLabels();
    hookLateFacility_();
    var p = loadFacilityProfile();
    /* 初回ウィザードの自動起動は編集モードのみ。閲覧端末（他端末が編集中・共有ロック待ち）で
     * 毎回モーダルが開くのを防ぐ。手動では［マスタ→設定→施設情報の設定］から開ける。 */
    /* サーバの職員名簿を確認できていない端末では自動起動しない（名簿が空に見える端末で
     * 初回セットアップが走り、サーバの現役名簿を潰す経路になるため）。旧 store とは従来動作へ倒す。 */
    var seenStaff = !(window.ShiftStore && typeof window.ShiftStore.hasServerSeen === 'function') ||
                    window.ShiftStore.hasServerSeen('staff');
    if (!p.setupDone && window.ShiftStore && window.ShiftStore.editMode && seenStaff) openWizard();   /* 未存在含め setupDone:false なら初回ウィザード */
  }

  window.ShiftFacility = {
    loadFacilityProfile: loadFacilityProfile,
    saveFacilityProfile: saveFacilityProfile,
    officeDisplay: officeDisplay,
    officeLabel: officeLabel,
    applyOfficeLabels: applyOfficeLabels,
    openWizard: openWizard,
    init: init
  };
})();
/* ===== src/ui/app.js ===== */
/* app.js — アプリ統括（状態・描画調停・イベント・同期UI） */
(function () {
  'use strict';
  /* 知らせの文が指す書き出しの場所（SA-02） */
  var BACKUP_HINT_ = '［マスタ→設定→バックアップ→控えのファイルに書き出す］';
  var Store = window.ShiftStore;
  var Sym = window.ShiftSymbols;
  var TC = window.ShiftTimecalc;
  var AG = window.ShiftAggregate;
  var AA = window.ShiftAutoAssign;
  var Grid = window.ShiftGrid;
  var Hol = window.ShiftHolidays;
  var PF = window.ShiftPrintFit;

  var LAYER_NAMES = { plan: '予定', actual: '実績', official: '行政提出用' };
  /* 月別pullに失敗した後、同じ月へ再発行するまでの間隔。即時の無限再試行は避けつつ、
   * 通信が戻れば月を開き直す・バッジを押す等で自然に再取得される長さにする。 */
  var PULL_RETRY_MS = 30000;

  /* 特例: 出勤日ごとに休憩2時間とする職員（実働＝拘束−2h）。判定は氏名でなく非公開 roster の
   * rules.break2h フラグで行う。ワースケ側の固定休憩枠(14:00-16:00)と整合。 */
  function isBreak2hStaff_(st) {
    return !!(st && st.rules && st.rules.break2h);
  }

  /* 入力の窓は、画面の中の窓（care-tools の su-dialog.js の SUDialog.prompt）で出す。文はそのまま（監査の台帳 SA-04）。
   * 部品が読めない・prompt の無い古い部品の時はブラウザの窓に落とし、答えを同じ流れで渡す（OK＝入れた文字・キャンセル＝null）。
   * 画面の中の窓は同期を止めないので、呼ぶ側は答えの後で守り（編集権・ロック）と対象を取り直す */
  function suPrompt_(msg, def, cb) {
    var D = null;
    try { D = window.SUDialog || null; } catch (e) { D = null; }
    if (D && typeof D.prompt === 'function') {
      var p = null;
      try { p = D.prompt(msg, def); } catch (e) { p = null; }
      if (p && typeof p.then === 'function') {
        p.then(function (v) { cb(v == null ? null : String(v)); }, function () { cb(null); });
        return;
      }
    }
    var r = null;
    try { r = prompt(msg, def); } catch (e) { r = null; }
    cb(r);
  }

  var App = {
    ym: '', year: 0, month: 0, days: 0,
    layer: 'plan',
    view: 'grid',
    staff: [], symbols: [], settings: null, requests: {},
    sched: null,
    results: {}, counts: {}, metrics: {}, warnCount: 0,
    revealHidden: false,
    holidays: {},
    _undo: [], _redo: [],

    /* ── 起動 ── */
    boot: function () {
      this.applyDeviceRole();          /* 現場端末なら確定・まとめて消す・同期先の変更を隠す（2026-10-14） */
      var selfDev = this;
      try {
        window.addEventListener('storage', function (e) {
          if (!e || e.key === null || (typeof ShiftDevice !== 'undefined' && e.key === ShiftDevice.DEVICE_KEY)) selfDev.applyDeviceRole();
        });
      } catch (e) {}
      Store.init();
      Store.ensureDeviceId();          /* 編集権の保持者判定に使う端末ID（乱数・個人情報なし） */
      this._tabId = this.tabId_();     /* 同一端末2タブの二重編集ゲート用 */
      this.loadAll();
      /* 起動時の並び順補完は「自動書き込み」＝閲覧モードでは保存せずメモリ上の値だけで描画する。
       * サーバの名簿を確認できていない時も保存・送信しない（未取得の古い並びで上書きしない）。 */
      if (this.ensureOrders() && this.serverSeen_('staff')) Store.set('staff', this.staff, { auto: true });
      /* boot窓pull完了前は on-demand 月取得を発行しない（setYM→loadMonth が先に走るため当月が二重pullになる） */
      this._bootPullPending = true;
      /* 直前に表示していた月を復元（無ければ現在月）。リロードで現在月に戻る不具合の修正。 */
      var now = new Date();
      var savedYM = Store.getLocal('viewYM', null);
      var pm = (typeof savedYM === 'string') ? savedYM.match(/^(\d{4})-(\d{2})$/) : null;
      if (pm) this.layer = this.savedLayer_(savedYM);
      if (pm) { this.setYM(parseInt(pm[1], 10), parseInt(pm[2], 10)); }
      else { this.setYM(now.getFullYear(), now.getMonth() + 1); }
      this.bindToolbar();
      this.bindDialogs();
      Grid.initGlobal();
      window.ShiftMaster.init(this);
      window.ShiftRequests.init(this);
      window.ShiftOfficial.init(this);
      window.ShiftFreeeUI.init(this);
      window.ShiftFacility.init(this);   /* 事業所プルダウンのラベル反映＋初回ウィザード */
      window.ShiftMaster.render();
      this.bindSync();
      this.bindEditLock();       /* 編集モードのトグル・通知・バッジ（既定は閲覧モード） */
      this.rerender();
      try { if (window.SUPerf) SUPerf.ready(); } catch (e) {}
      var self = this;
      this.notifyStaffRestore();
      /* どの入口（ボタン/Cmd+P/Ctrl+P）から印刷しても一枚化が効くようにする */
      window.addEventListener('beforeprint', function () { self._printing = true; self.applyPrintFit(); });
      /* 印刷(またはキャンセル)後に、印刷用の切り詰めDOMから通常表示へ復帰する */
      window.addEventListener('afterprint', function () {
        self._printing = false;
        self.rerender();
        /* 印刷中に届いた更新をここで反映（印刷物と画面の食い違いを残さない） */
        if (self._pendingReload) { self._pendingReload = false; self.reloadFromStore(); }
      });
      /* 起動時プル: keyed窓（端末共通キー＋前月/当月/翌月ぶんの月別キー）だけ取得＝全量転送の回避。
       * 窓はboot時点でスナップショットし、以後のrecoverNow（online/タブ復帰）でも同じ窓で取得する。 */
      this._syncWindowMonths = this.windowMonths_();
      var scope = this.recentSyncKeys_();
      Store._scopeKeys = scope;
      /* サーバの編集リース対応を1回だけ確認（起動時プルと並行・専用catchで接続先の自動切替は起こさない）。
       * 判定後に編集トグル／モードバッジ／閲覧ポーラーを初期化し、リースが生きていれば編集モードを復元する。 */
      this.probeLock_().then(function () {
        self.restoreEditMode_();
        self.startLeaseTimers_();
      });
      /* ★2026-09-08 起動の高速化(第2弾): 窓pullを【当月ぶん】と【前月・翌月ぶん】へ分け、並行に取る。
       *
       * 理由: serverSeen はメモリのみ（リロードで毎回リセット）なので、窓pullが終わるまで
       * monthReady_ が false ＝「まだ読み込めていません。編集できません」の帯が出続ける。
       * 実測で19キーの窓pullに13秒かかっており、その間ずっと編集できなかった。
       * 当月ぶん（共通4＋当月5＝9キー）だけ先に確定させれば、その半分ほどで編集を開始できる。
       *
       * ★キーは重複させない（同じキーを2本のpullで同時に取り込むと、取り込み順で競合判定が揺れる）。
       * ★取りに行くキーの集合は分割前と完全に同一＝取得内容・保存内容は変わらない。
       * ★閲覧モードでは pushQueued が即returnするため、pullが2本になっても送信は増えない。 */
      var grp_ = this.bootPullGroups_(scope);
      var curKeys = grp_.cur, restKeys = grp_.rest, restMonths = grp_.restMonths, wi_;
      if (restKeys.length) {
        if (!this._pullingYM) this._pullingYM = {};
        /* 背景取得中の月に切り替えられても maybePullMonth_ が二重に出さないよう印を立てる */
        for (wi_ = 0; wi_ < restMonths.length; wi_++) this._pullingYM[restMonths[wi_]] = true;
        var clearRest_ = function () {
          for (var k_ = 0; k_ < restMonths.length; k_++) self._pullingYM[restMonths[k_]] = false;
        };
        Store.pullAll(restKeys).then(function (r) {
          clearRest_();
          if (r === 'ok') { self.reloadFromStore(); self.updateMonthReadyUI_(); }
        }, clearRest_);
      }
      /* 起動時プルの結果は保持する（編集モードの復元がこの結果を条件にする＝同じ窓を二重に取りに行かない） */
      this._bootPull = Store.pullAll(curKeys).then(function (r) {
        self._bootPullPending = false;
        if (r === 'ok') {
          self.reloadFromStore();
          /* ★2026-09-08 起動の高速化: 以前はここで【窓内3か月ぶんの編集用ドラフト本体を全部】
           * 先読みしていた（pullWindowDrafts_）。実測で 12件・307KB・15.4秒かかり、
           * 起動全体（約27秒）の半分以上をこれ1つが占めていた。
           * ドラフト本体は「そのドラフトを開いた時」だけ必要で、未取得なら maybePullDraftBody_ が
           * 1キーだけ取り直す仕組みが既にある（monthReady_ も開いているレイヤしか見ない）。
           * よって先読みをやめ、表示中のレイヤがドラフトの時だけ1件取る。取得内容・保存内容は不変。 */
          self.maybePullDraftBody_();
        }
        /* 窓pullで当月が得られなかった場合（オフライン起動・クラウド空等）のみ on-demand 側が拾う（窓内で取得済みなら即return） */
        self.maybePullMonth_(self.ym);
        self.updateMonthReadyUI_();   /* 取得できなかった月は「読み込めていません」の帯を出す */
        /* 旧版で溜まった未送信が残っていれば移行バナーで扱いを選ばせる（プル完了後＝保留判定が済んでから） */
        self.updatePendingBanner_();
        return r;
      });
    },

    /* 再読み込みで現在地を失わない（dev-principles 原則11）。
     * 保存するのはタブidだけ（UI状態・個人情報を含まない）。
     * 未知の値・保存なしのときは既定の「シフト表」のまま何もしない。 */
    VIEWS: ['grid', 'requests', 'official', 'master'],
    restoreView: function () {
      var v = Store.getLocal('view', 'grid');
      if (this.VIEWS.indexOf(v) < 0 || v === this.view) return;
      this.view = v;
      var tabs = document.querySelectorAll('#viewTabs button');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].classList.toggle('on', tabs[i].getAttribute('data-view') === v);
      }
      for (var k = 0; k < this.VIEWS.length; k++) {
        var el = document.getElementById('view-' + this.VIEWS[k]);
        if (el) el.classList.toggle('on', this.VIEWS[k] === v);
      }
      var bar = document.getElementById('layerBar');
      if (bar) bar.style.display = (v === 'grid') ? '' : 'none';
    },

    /* マスタ→設定タブへ移動し、同期/バックアップ欄へスクロール */
    gotoMasterSettings: function (focus) {
      this.view = 'master';
      Store.setLocal('view', 'master');
      var tabs = document.querySelectorAll('#viewTabs button');
      for (var i = 0; i < tabs.length; i++) tabs[i].classList.toggle('on', tabs[i].getAttribute('data-view') === 'master');
      var views = ['grid', 'requests', 'official', 'master'];
      for (var k = 0; k < views.length; k++) document.getElementById('view-' + views[k]).classList.toggle('on', views[k] === 'master');
      document.getElementById('layerBar').style.display = 'none';
      var mtabs = document.querySelectorAll('#masterTabs button');
      for (var m = 0; m < mtabs.length; m++) mtabs[m].classList.toggle('on', mtabs[m].getAttribute('data-mtab') === 'settings');
      var mviews = ['staff', 'symbols', 'import', 'settings'];
      for (var v = 0; v < mviews.length; v++) document.getElementById('mtab-' + mviews[v]).classList.toggle('on', mviews[v] === 'settings');
      this.rerender();
      var id = focus === 'sync' ? 'syncUrl' : 'backupExport';
      var target = document.getElementById(id);
      if (target && target.scrollIntoView) target.scrollIntoView({ block: 'center' });
    },

    notifyStaffRestore: function () {
      if (this._staffRestored) {
        var n = this._staffRestored;
        this._staffRestored = 0;
        /* 閲覧モードでは端末にもサーバにも書いていない（表示用のメモリ復元だけ）ので、そう伝える。 */
        if (!Store.editMode) {
          this.confirmInfo('職員名簿を表示用に復元しました',
            '同期で職員データが空になっていたため、この端末のバックアップから ' + n + ' 名を表示用に復元しました（この端末からは送信されません）。\n' +
            'この復元内容がサーバへ送られることはありません。サーバ側の名簿が正しいかは、通信できる端末で［✎ 編集］をオンにして確認してください。');
          return;
        }
        this.confirmInfo('職員名簿を自動復元しました',
          '同期で職員データが空になっていたため、この端末のバックアップから ' + n + ' 名を自動復元しました。\n念のため' + BACKUP_HINT_ + 'で保全することをおすすめします。');
      }
    },

    loadAll: function () {
      this.staff = Store.get('staff', []);
      this.protectStaff();
      this.checkStaffIds_();
      this.symbols = Store.get('symbols', null);
      if (!this.symbols || !this.symbols.length) {
        this.symbols = JSON.parse(JSON.stringify(Sym.DEFAULT_SYMBOLS));
        /* origin:'defaults'＝「手元が空だったので工場出荷の既定値を作った」書き込みの印。
         * サーバに現役の記号があるのにこれで上書きするのは巻き戻りなので、サーバ側が拒否できるようにする。 */
        if (this.serverSeen_('symbols')) Store.set('symbols', this.symbols, { auto: true, origin: 'defaults' });
      }
      this.settings = Store.get('settings', null);
      if (!this.settings) {
        this.settings = {
          breakThresholdH: 6, nightBreakH: 2, paidLeaveCountsAsWork: true,
          fteBaseHours: 160, weekStartDow: 6, printSize: 'A3 landscape',
          weekdayNeeds: { 0: { early: 4, late: 4 }, 1: { early: 4, late: 4 }, 2: { early: 4, late: 4 }, 3: { early: 4, late: 4 }, 4: { early: 4, late: 4 }, 5: { early: 4, late: 4 }, 6: { early: 4, late: 4 } }
        };
        if (this.serverSeen_('settings')) Store.set('settings', this.settings, { auto: true, origin: 'defaults' });
      }
      if (!this.settings.groupColors) {
        this.settings.groupColors = {
          night: { bg: '#1a4a80', text: '#ffffff' },
          visit: { bg: '#1a4a80', text: '#ffffff' },
          day: { bg: '#1a4a80', text: '#ffffff' }
        };
      }
      /* 取込の除外姓は設定に置く（公開コードに氏名を持たせないため）＝取込が走る前に必ず注入する */
      if (window.ShiftImporters) window.ShiftImporters.setExcludeSurnames(this.settings.excludeSurnames || []);
      /* 記号色がリセット/旧既定（文字色未設定）なら、おすすめ配色を一度だけ自動適用。
       * 以後はフラグで再適用しない＝ユーザーが変更した色は完全に保持され翌月以降も反映される。 */
      if (!this.settings.recommendedColorsApplied) {
        var hasTextColor = false;
        for (var si = 0; si < this.symbols.length; si++) {
          if (this.symbols[si].textColor) { hasTextColor = true; break; }
        }
        if (!hasTextColor) {
          this.symbols = Sym.applyRecommendedColors(this.symbols);
          /* 既存の記号を加工して書き戻す処理＝出荷時リセットではないので origin は付けない
           * （付けるとサーバに常に非空の記号があるため恒久的に拒否され、配色移行が壊れる）。 */
          if (this.serverSeen_('symbols')) Store.set('symbols', this.symbols, { auto: true });
        }
        this.settings.recommendedColorsApplied = true;
        if (this.serverSeen_('settings')) Store.set('settings', this.settings, { auto: true });
      }
      /* 参考シート(希望シフト回答)準拠の配色へ一度だけ全記号を移行する。
       * 既存記号の旧色・旧バックアップ(userColored)もリセットし、全記号がシート色に揃う。
       * 以後の個別編集は userColored＋symColorsバックアップで保護される（下のブロック）。 */
      var COLOR_PALETTE_VER = 2;
      if ((this.settings.colorPaletteVer || 0) < COLOR_PALETTE_VER) {
        this.symbols = Sym.applyRecommendedColors(this.symbols);
        for (var pvi = 0; pvi < this.symbols.length; pvi++) this.symbols[pvi].userColored = false;
        if (this.serverSeen_('symbols')) Store.set('symbols', this.symbols, { auto: true });
        /* 旧バックアップの破棄は「移行を確定できる端末」＝編集モードだけで行う。
         * 閲覧モードでも消すと、記号色の唯一の復旧材料（端末内バックアップ）を、
         * 移行を保存できないまま失う。 */
        /* サーバの記号を確認できていない時も消さない（移行を確定できないまま唯一の復旧材料を捨てない） */
        if (Store.editMode && this.serverSeen_('symbols')) Store.setLocal('symColors', {});
        this.settings.colorPaletteVer = COLOR_PALETTE_VER;
        this.settings.recommendedColorsApplied = true;
        if (this.serverSeen_('settings')) Store.set('settings', this.settings, { auto: true });
      }
      /* ユーザーが設定した記号色を端末内バックアップから再適用する。
       * バックアップ(symColors)は同期対象外(local:)のため、クラウド同期で symbols が
       * 古い色（色なし）で上書きされても、この再適用で確実に復元される。
       * 復元で差分が出た場合は symbols を保存し直し＝サーバ側の色も修復(再送)する。 */
      var symColors = Store.getLocal('symColors', null);
      if (symColors) {
        var changed = false;
        for (var ck = 0; ck < this.symbols.length; ck++) {
          var sm = this.symbols[ck];
          var sc = symColors[sm.code];
          if (!sc) continue;
          if (sc.color !== undefined && sm.color !== sc.color) { sm.color = sc.color; changed = true; }
          if (sc.textColor !== undefined && sm.textColor !== sc.textColor) { sm.textColor = sc.textColor; changed = true; }
          if (sc.bold !== undefined && !!sm.bold !== !!sc.bold) { sm.bold = !!sc.bold; changed = true; }
          if (sc.colorDiv !== undefined && (sm.colorDiv || '') !== sc.colorDiv) { sm.colorDiv = sc.colorDiv; changed = true; }
          if (!sm.userColored) { sm.userColored = true; changed = true; }
        }
        if (changed && this.serverSeen_('symbols')) Store.set('symbols', this.symbols, { auto: true });
      }
    },

    /* ユーザー設定済み(userColored)の記号色を端末内バックアップへ保存（同期対象外＝色の消失防止） */
    saveSymColors: function () {
      var map = {};
      for (var i = 0; i < this.symbols.length; i++) {
        var s = this.symbols[i];
        if (s.userColored) map[s.code] = { color: s.color, textColor: s.textColor, bold: !!s.bold, colorDiv: s.colorDiv || '' };
      }
      Store.setLocal('symColors', map);
    },

    reloadFromStore: function () {
      this.loadAll();
      if (this.ensureOrders() && this.serverSeen_('staff')) Store.set('staff', this.staff, { auto: true });
      this.sched = null;
      this.loadMonth();
      window.ShiftMaster.render();
      this.rerender();
      this.notifyStaffRestore();
    },

    /* ── 月・レイヤ ── */
    setYM: function (y, m) {
      if (m < 1) { y--; m = 12; }
      if (m > 12) { y++; m = 1; }
      /* 月を移る前の後始末（2026-10-19 本人指示「前月を確認すると入力が消える」）。
       * 1 まだ送っていない変更があれば、今すぐ送る（［保存］を押したのと同じ。端末にはすでに保存済み）
       * 2 開いていたタブを月ごとに覚え、戻った時に同じ編集用タブを開く。編集用は月ごとのタブなので、
       *   従来は別の月へ移ると予定（確定版）に戻り、戻っても予定のまま＝入力が消えたように見えていた
       * 3 編集用タブのまま別の月へ移る時は、入力が残っていることと戻り方を知らせる */
      var prevYm = this.ym, prevLayer = this.layer, prevDraft = null;
      if (prevYm) {
        try { if (Store.editMode && Store.unsentCount(true) > 0) Store.pushQueued(); } catch (eF) {}
        if (!this._layerByYM) this._layerByYM = {};
        this._layerByYM[prevYm] = prevLayer;
        if (typeof prevLayer === 'string' && prevLayer.indexOf('draft:') === 0) prevDraft = this.findDraft(prevLayer.slice(6));
      }
      this.year = y; this.month = m;
      this.ym = y + '-' + (m < 10 ? '0' + m : m);
      var want = (this._layerByYM && prevYm !== this.ym) ? this._layerByYM[this.ym] : null;
      if (typeof want === 'string' && want.indexOf('draft:') === 0 && this.findDraft(want.slice(6))) this.layer = want;
      if (prevDraft && prevYm !== this.ym && !this.findDraft(prevLayer.slice(6))) {
        this.toast('編集用「' + (prevDraft.label || '') + '」の入力は保存されています。' +
                   parseInt(prevYm.slice(5), 10) + '月に戻ると、このタブを開きます');
      }
      /* 表示中の月を端末ローカルに保存（リロードで現在月へ戻らないように・非同期＝端末別） */
      try { Store.setLocal('viewYM', this.ym); } catch (e) {}
      this.days = new Date(y, m, 0).getDate();
      this.holidays = Hol ? Hol.holidaysOf(y, m) : {};
      document.getElementById('ymLabel').textContent = this.ym;
      this.loadMonth();
    },

    schedKey: function (layer) { return 'sched:' + this.ym + ':' + (layer || this.layer); },
    reqKey: function () { return 'req:' + this.ym; },

    emptySched: function () { return { cells: {}, subCells: {}, dailyNeeds: {}, notes: {}, meta: {} }; },

    getSched: function (layer) {
      var s = Store.get(this.schedKey(layer), null);
      if (!s) s = this.emptySched();
      if (!s.cells) s.cells = {};
      if (!s.subCells) s.subCells = {};
      if (!s.dailyNeeds) s.dailyNeeds = {};
      if (!s.notes) s.notes = {};
      if (!s.colors) s.colors = {};
      if (!s.monthNeeds) s.monthNeeds = {};
      return s;
    },
    saveSched: function (layer, sched, auto) {   /* auto … 開いた時の自動の調整（人の直しではない） */
      /* 二重の砦: この月のサーバ状態を確認できていないなら書かない（leaseGuard を通らない入口が増えても守る）。
       * 黙って捨てると「確認ダイアログでOKを押したのに何も起きない」無反応になるので必ず理由を出す。 */
      if (!this.monthReady_(this.ym, layer || this.layer)) { this.notReadyToast_(); return false; }
      if ((layer || this.layer) === 'plan') this.noteDirect_(sched, auto);
      var ok = Store.set(this.schedKey(layer), sched);
      if ((layer || this.layer) === this.layer) this.sched = sched;
      this._followMemo = null;
      return ok === true;   /* 端末へ保存できたか（確定前の控えの確かめに使う・2026-10-20） */
    },

    /* 読み込み直す前に開いていたタブ（予定・編集用など）。同じ月・知っている名前の時だけ（2026-12-24）。予定に戻っていたため、
     * 編集用のつもりで確定版を直していた。無くなった編集用は loadMonth が予定へ戻す */
    savedLayer_: function (ym) {
      var v = Store.getLocal('viewLayer', null);
      return (v && v.ym === ym && /^(plan|actual|official|draft:[0-9A-Za-z_-]+)$/.test(String(v.layer))) ? v.layer : 'plan';
    },
    /* ── 確定した後に確定版で直した分を、次の確定で黙って消さない（2026-12-24 本人指示「シフトが30分前に巻き戻る」）──
     * 確定すると画面は確定版へ移る。その後の直しは確定版だけに入り、編集用は確定した時のまま残るので、
     * もう一度確定すると直しが消えていた。見比べは directedits.js（純関数）。
     * 編集用タブは編集の履歴でもあるので、確定版の直しを編集用へ自動では入れない（2026-12-30 本人指示。2026-12-24 の「編集用を開いた時に
     * 入れる」を置き換えた）。編集用には「入れていないマスの数」を知らせるだけにし、編集用へ入れるのは、確定を押した時の窓で
     * 人が「確定版の直しを入れる」を選んだ時だけ（askDirectClash_）。タブを開く・読み直す・「元に戻す」では、確定版の直しを編集用へ書かない
     * （見た印も書かない。編集用を開いた時に、その編集用の人数でタイミーの数を合わせる 2026-12-21 の調整は別の仕組みで、今までどおり）。 */
    noteDirect_: function (sched, auto) {
      var D = window.ShiftDirect, prev = Store.get(this.schedKey('plan'), null);
      if (!D || (prev && !(D.at(prev) || D.at(sched) || this.getDrafts().length))) return;   /* 確定したことも編集用も無い月は記録しない */
      D.record(prev, sched, auto);
    },
    /* 編集用へ入っていない、確定版の直し。old … この仕組みが入る前の直しも、保存の履歴から見つける（読めていれば・確定を押した時だけ）。
     * take（編集用では触っていないマス）も clash（編集用でも別の値にしたマス）も、勝手には入れない: 確定の時に並べて聞く */
    directPending_: function (id, old) {
      var D = window.ShiftDirect;
      if (!D) return null;
      var plan = this.getSched('plan'), layer = 'draft:' + id, draft = layer === this.layer && this.sched ? this.sched : this.getSched(layer);
      var r = D.recOf(plan), h = (this._directHist || {})[this.ym];
      if (!old || (r && !r.part) || !h || h.at !== D.at(plan) || h.id !== id || !h.draftAt) return D.pending(plan, draft, id, r);
      r = D.pending(plan, draft, id, D.fromHistory(plan, h.draftAt));
      return r && { take: [], clash: r.take.concat(r.clash), seen: r.seen };
    },
    /* その日のタイミーの自動の数 { マスの鍵: 数 }（計算できない時は空） */
    timeeAutoOf_: function (sched, d) {
      var A = window.ShiftAggregate, G = window.ShiftGrid, self = this, out = {};
      if (!A || !A.timeeAutoCells || !G || !G.isDayWork) return out;
      A.timeeAutoCells(this.monthStaff() || [], sched.cells, sched.subCells, d, G.isDayNurse, function (v) { return G.isDayWork(v, self.symbols); }, this.timeeVis_())
        .forEach(function (t) { out[self.timeeKey_(t, d)] = t.value; });
      return out;
    },
    timeeKey_: function (t, d) { return t.main ? ['c', t.sid, d].join('\t') : ['s', t.sid, t.division, d].join('\t'); },
    /* 確定版のタイミーのマスのうち、人が入れた数でなく、その日の人数から決まった数の物。職員の直しと同じには扱わない（下の settleWithTimee_）。
     * draft を渡した時は、編集用の側でもそのマスが「編集用の人数から決まった数」のままの時だけ（空のマス・人が入れた数のマスは、
     * 確定で確定版の数が消える・置き換わるので、人に聞く側へ回す。2026-12-30） */
    directTimee_: function (plan, keys, draft) {
      var self = this, A = window.ShiftAggregate, D = window.ShiftDirect, p = D.flat(plan), d = draft ? D.flat(draft) : null, memo = {};
      function autoOf(sched, tag, day) { var m = tag + day; return memo[m] || (memo[m] = self.timeeAutoOf_(sched, day)); }
      return keys.filter(function (k) {
        var st = A && A.isTimeeStaff && self.findMonthStaff_(k.split('\t')[1]), day = parseInt(k.split('\t').pop(), 10);
        if (!(st && A.isTimeeStaff(st)) || autoOf(plan, 'p', day)[k] !== String(p[k])) return false;
        return !d || (d[k] !== undefined && autoOf(draft, 'd', day)[k] === String(d[k]));
      });
    },
    /* 職員のマス（own）を編集用へ入れ（put）、タイミーの数を合わせる: 編集用の人数が確定版と同じになった日は確定版の数、違う日（編集用だけの直しがある日）は
     * 確定版の数を持って来ずに、人数が変わった分だけ計算し直す。編集用で人が入れた数・記号・消したマスと、いま入れた確定版の人の数には触らない。
     * same … auto のうち、編集用では触っていないマス（確定した時のまま）の一覧 */
    settleWithTimee_: function (plan, sched, keys, auto, put, same) {
      var D = window.ShiftDirect, A = window.ShiftAggregate, self = this, before = this.timeeDayCounts_(sched, true), want = this.timeeDayCounts_(plan, true), after, redo = [], d;
      var was = D.flat(sched), calc = {}, own = keys.filter(function (k) { return auto.indexOf(k) < 0; });
      for (d = 1; d <= this.days; d++) calc[d] = this.timeeAutoOf_(sched, d);
      function free(k) {
        if (own.indexOf(k) >= 0) return false;
        if (same && same.indexOf(k) >= 0 && auto.indexOf(k) >= 0) return true;
        var c = calc[k.split('\t').pop()][k];
        return c !== undefined && A.timeeCount(was[k]) === parseInt(c, 10);
      }
      function eq(x, y, day) { var a = (x || {})[day] || {}, b = (y || {})[day] || {}; return (a.care || 0) === (b.care || 0) && (a.nurse || 0) === (b.nurse || 0); }
      D.settle(plan, sched, own, put);
      after = this.timeeDayCounts_(sched, true);
      auto.forEach(function (k) { D.settle(plan, sched, [k], put && free(k) && eq(after, want, parseInt(k.split('\t').pop(), 10))); });
      for (d = 1; d <= this.days; d++) {
        if (eq(before, after, d)) continue;
        if (eq(after, want, d)) D.settle(plan, sched, Object.keys(self.timeeAutoOf_(plan, d)).filter(free), true); else redo.push(d);
      }
      if (sched === this.sched && this.timeeAutoLayerOk_(this.layer)) this.applyTimeeAutoDays_(redo, free);
    },
    /* keys のうち、人に聞かないタイミーの数（確定版でその日の人数から決まった数と同じ値のマス）:
     *   編集用の側でも「編集用の人数から決まった数」のままのマス … 編集用が自分の人数で決める
     *   編集用では空・人が入れた数でも、同じ日に職員のマスの直しが並び、その日のデイの職員の人数が確定版と編集用で違うマス
     *     … その日の職員の直しを入れれば数も付いて来る（settleWithTimee_）
     * どちらでもないマス（人数は同じなのに数だけが違う）は、人が入れた数かもしれないので聞く */
    directAutoKeys_: function (plan, keys, draft) {
      var mine = this.directTimee_(plan, keys, draft), any = this.directTimee_(plan, keys), days = {}, cp = null, cd = null, self = this;
      function dayOf(k) { return /^[cs]\t/.test(k) ? k.split('\t').pop() : ''; }
      function differ(day) {
        if (!cp) { cp = self.timeeDayCounts_(plan, true) || {}; cd = self.timeeDayCounts_(draft, true) || {}; }
        var a = cp[day] || {}, b = cd[day] || {};
        return (a.care || 0) !== (b.care || 0) || (a.nurse || 0) !== (b.nurse || 0);
      }
      if (any.length > mine.length) keys.forEach(function (k) { var d = dayOf(k); if (d && any.indexOf(k) < 0 && days[d] === undefined) days[d] = differ(d); });
      return any.filter(function (k) { return mine.indexOf(k) >= 0 || days[dayOf(k)] === true; });
    },
    /* 編集用へ入れていない、確定版の直しのうち、人に聞くマス（確定の窓に並べる・編集用の説明に数を出す）。
     * 人が入れた数でないタイミーの数（その日の人数から決まった数）は数えない: 聞かずに、選んだ方の人数に合わせる。読むだけで何も書かない */
    directAsk_: function (id, old) {
      var r = this.directPending_(id, old);
      if (!r) return null;
      var layer = 'draft:' + id, draft = layer === this.layer && this.sched ? this.sched : this.getSched(layer);
      var all = r.take.concat(r.clash), auto = all.length ? this.directAutoKeys_(this.getSched('plan'), all, draft) : [];
      return { all: all, take: r.take, seen: r.seen, auto: auto, list: all.filter(function (k) { return auto.indexOf(k) < 0; }) };
    },
    /* 確定を押した時: 記録が無い月（この仕組みが入る前に確定した月）の元の値を、保存の履歴から1回だけ読む。読めない時は今までどおり
     * （確定の確かめに、置き換わるマスの数が出る） */
    loadDirectHist_: function (id, cb) {
      var D = window.ShiftDirect, plan = this.getSched('plan'), ym = this.ym, self = this;
      if (!D) { cb(); return; }
      var at = D.at(plan), rec = D.recOf(plan);
      if (!this._directHist) this._directHist = {};
      var h = this._directHist[ym];
      if (!at || plan.meta.confirmedDraftId !== id || (rec && !rec.part) || (h && h.at === at)) { cb(); return; }
      var sb = null;
      try { sb = window.SUAuth && window.SUAuth.client ? window.SUAuth.client() : null; } catch (e) { sb = null; }
      if (!sb || !Store.getSyncConfig || !(Store.getSyncConfig() || {}).url) { cb(); return; }
      h = this._directHist[ym] = { at: at, id: id };
      var over = false;
      function done(ok) {   /* 1回だけ。読めない・返事が来ない時は、次に押した時に読み直す */
        if (over) return;
        over = true; clearTimeout(timer);
        if (!ok && self._directHist[ym] === h) delete self._directHist[ym];
        cb();
      }
      var timer = setTimeout(function () { done(false); }, this._directHistMs || 8000);
      var key = this.schedKey('draft:' + id), t0 = Date.parse(at);
      function rpc(fn, args) { return Promise.resolve(sb.rpc(fn, args)).then(function (r) { if (r.error || !r.data || !r.data.ok) throw new Error('history'); return r.data; }); }
      /* 確定した時の編集用＝確定の時刻の後に置き換えられた版のうち、いちばん古い物（savedAt は「次の版に置き換えられた時刻」）。履歴に無ければ今の版。
       * 履歴は間引かれるので、1つ前の版が確定の前の物として残っていて、間が抜けていないと分かる時だけ使う（違う版を元にすると、編集用だけの直しを巻き戻す）。
       * 確定の直後（2分以内）に置き換えられた版は、確定の直前の直しが遅れて届いただけかもしれない（確定した中身ではない）ので使わない */
      Promise.resolve().then(function () { return rpc('kv_history_list', { p_key: key }); }).then(function (list) {
        var old = null, gens = list.generations || [];
        gens.forEach(function (g) { if (Date.parse(g.savedAt) > t0 && (!old || g.rev < old.rev)) old = g; });
        if (old ? Date.parse(old.savedAt) - t0 < 120000 || !(old.rev === 1 || gens.some(function (g) { return g.rev === old.rev - 1; })) : (Store.meta.dirty || {})[key]) throw new Error('history');
        return old ? rpc('kv_history_get', { p_key: key, p_rev: old.rev }).then(function (r) { return r.data; }) : self.getSched('draft:' + id);
      }).then(function (d) { if (!over) h.draftAt = d; done(!!d); }, function () { done(false); });
    },
    /* 確定の前に、確定した後に確定版で直したマス（編集用では触っていないマスも、両方で別の値にしたマスも）を一覧で見せて、
     * どちらを残すか選んでもらう。編集用へ書くのは、ここで人が選んだ時だけ（2026-12-30 本人指示） */
    askDirectClash_: function (id, next) {
      var D = window.ShiftDirect, r = D ? this.directAsk_(id, true) : null, self = this, ym0 = this.ym, layer = 'draft:' + id;
      this._directAsked = null;
      if (!r || !r.list.length) { next(); return; }
      var plan = this.getSched('plan'), shown = this.layer === layer ? this.sched : this.getSched(layer), p = D.flat(plan), d = D.flat(shown), auto = r.auto;
      var list = r.list, at0 = D.at(plan);   /* 人が触っていないタイミーの数は聞かず、選んだ方の人数に合わせる */
      var lines = list.slice(0, 15).map(function (k) { return '・' + self.directLabel_(k) + '：確定版「' + self.directValue_(p[k]) + '」／編集用「' + self.directValue_(d[k]) + '」'; });
      if (list.length > 15) lines.push('ほか ' + (list.length - 15) + 'マス');
      function answer(put) {
        if (self.ym !== ym0 || self.leaseGuard() || self.lockGuard()) return;
        if (!put) {
          /* 編集用のまま: 編集用へは何も書かない（見た印も書かない）。続く確定の確かめに同じマスを二度並べないための、この1回だけのメモ。
           * 確定をやめた時は、次に確定を押した時にもう一度聞く。聞いた後に確定版でまた直したマスは、確かめの文に出す */
          /* 比べる元（p・at0）は窓を出した時の確定版: 窓が出ている間に同期で確定版が変わったマスも、確かめの文に出す */
          self._directAsked = { ym: ym0, id: id, at: at0, keys: r.all.slice(),
            same: function (k) { var now = D.flat(self.getSched('plan')); return JSON.stringify(now[k]) === JSON.stringify(p[k]); } };
          next();
          return;
        }
        var sched = self.layer === layer ? self.sched : self.getSched(layer);
        D.settle(self.getSched('plan'), sched, r.seen, false);   /* もう同じ値のマスは「見た」の印だけ */
        self.settleWithTimee_(self.getSched('plan'), sched, r.all, auto, true, r.take);
        if (self.saveSched(layer, sched) !== true) {
          if (self.layer === layer) self.sched = self.getSched(layer);   /* 保存できていない中身を画面の中に残さない（次の入力と一緒に保存されないように） */
          self.confirmInfo('確定を中止しました', '編集用を保存できなかったため、確定を中止しました。予定は変わっていません。');
          return;
        }
        if (self.layer === layer) { self.rerender(); self.renderLayerBar(); }   /* 説明の「入れていないマスの数」も今の数に（続く確定をやめた時に古い数を残さない） */
        next();
      }
      this.confirm('確定した後に、確定版でも直したマスがあります',
        'このまま確定すると、確定版で直した ' + list.length + 'マスが、編集用の内容に置き換わります。どちらを残しますか？\n' + lines.join('\n'),
        function () { answer(true); }, function () { answer(false); },
        { yesLabel: '確定版の直しを入れる', noLabel: '編集用のままにする' });
    },
    /* 確定の確かめに足す文: 確定版で直したのに、まだどちらを残すか選んでもらっていないマス（別の編集用を確定する時・前からの月で履歴から確かめられない時） */
    directLostMsg_: function (id, draft) {
      var D = window.ShiftDirect, plan = this.getSched('plan'), self = this, h = (this._directHist || {})[this.ym];
      if (!D) return '';
      var r = D.recOf(plan), known = !!(r && !r.part);
      if (!known && h && h.draftAt && h.id === id && h.at === D.at(plan)) return '';   /* 履歴で確かめて、選んでもらった */
      var keys = D.lost(plan, draft, id, known), p = D.flat(plan), d = D.flat(draft);
      if (known && keys.length) { var autoL = this.directAutoKeys_(plan, keys, draft); keys = keys.filter(function (k) { return autoL.indexOf(k) < 0; }); }   /* 人数から決まったタイミーの数は並べない */
      var asked = this._directAsked;   /* 直前の窓で「編集用のままにする」と選んだマスは、もう一度は並べない */
      if (asked && asked.ym === this.ym && asked.id === id && asked.at === D.at(plan)) keys = keys.filter(function (k) { return asked.keys.indexOf(k) < 0 || !asked.same(k); });
      if (!keys.length) return '';
      return '\n\n' + (known ? '確定版で直したマスのうち、次の ' + keys.length + 'マスは、この編集用に入っていません。'
        : '確定版とこの編集用で違うマスが ' + keys.length + 'あります（どちらで直したかは確かめられませんでした）。')
        + '確定版の方を残したいマスがある時は、確定をやめて、先に編集用を直してください。\n'
        + keys.slice(0, 15).map(function (k) { return '・' + self.directLabel_(k) + '：確定版「' + self.directValue_(p[k]) + '」／編集用「' + self.directValue_(d[k]) + '」'; }).join('\n')
        + (keys.length > 15 ? '\nほか ' + (keys.length - 15) + 'マス' : '');
    },
    directLabel_: function (key) {
      var a = key.split('\t'), self = this;
      function who(sid) { var st = (self.monthStaff() || []).concat(self.staff || []).filter(function (s) { return s && s.id === sid; })[0]; return st ? st.name : '（名簿にいない職員）'; }
      function day(d) { return self.month + '/' + d; }
      if (a[0] === 'k' || a[0] === 'b') { var c = String(a[1]).split('|'); return who(c[0]) + ' ' + day(c[2]) + (a[0] === 'k' ? ' の色' : ' の太字'); }
      if (a[0] === 'n') return who(a[1]) + ' の連絡事項';
      if (a[0] === 'd') return day(a[1]) + ' の必要数（' + a[2] + '）';
      if (a[0] === 'm') return '月の必要数（' + a[1] + '）';
      return who(a[1]) + ' ' + day(a[a.length - 1]) + (a[0] === 's' ? '（' + a[2] + '）' : '');
    },
    directValue_: function (v) { return v === undefined || v === '' || v === null ? '空' : (v === true ? 'あり' : String(v)); },

    /* ── 起動時プルの keyed 窓（前月・当月・翌月＝表示中の月を基準） ──
     * ★重要: 新しいキー種（新レイヤや新しい月別データ）を追加したら、必ず monthSyncKeys_/recentSyncKeys_ にも追記すること。★
     * 追記漏れは「そのキーが起動時に取得されない＝他端末の変更が起動時に届かない」不具合になる。 */
    monthSyncKeys_: function (ym) {
      return ['sched:' + ym + ':plan', 'sched:' + ym + ':actual', 'sched:' + ym + ':official',
              'req:' + ym, 'drafts:' + ym];
    },
    /* 起動時にプルする月の集合（表示中の月の 前月・当月・翌月）。1月/12月跨ぎは pad2 で正しく算出。 */
    windowMonths_: function () {
      var y = this.year, m = this.month;
      if (!y || !m) { var n = new Date(); y = n.getFullYear(); m = n.getMonth() + 1; }
      var out = [], seen = {}, d, mm;
      for (d = -1; d <= 1; d++) {
        mm = ymShift_(y, m, d);
        if (!seen[mm]) { seen[mm] = 1; out.push(mm); }
      }
      return out;
    },
    inSyncWindow_: function (ym) {
      var w = this._syncWindowMonths || this.windowMonths_();
      for (var i = 0; i < w.length; i++) { if (w[i] === ym) return true; }
      return false;
    },
    /* そのキーについてサーバの状態を確認できたか（第2層のゲート）。
     * hasServerSeen を持たない旧 store・テストのモック Store と組み合わせても従来動作へ倒す。 */
    serverSeen_: function (key) {
      if (!Store || typeof Store.hasServerSeen !== 'function') return true;
      return Store.hasServerSeen(key);
    },
    /* その月を編集してよいか＝サーバの状態を確認できているか。
     * 同期未設定（単独運用）は常に true＝改修前と挙動が変わらない。
     * 月別キーは常に一括で pull するため plan 1本を代表にする。 */
    monthReady_: function (ym, optLayer) {
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (!cfg || !cfg.url) return true;
      var m = ym || this.ym;
      if (!this.serverSeen_('sched:' + m + ':plan')) return false;
      /* 編集用ドラフト本体は2段目の pull でしか来ない＝月別キーが揃っていても未取得でありうる。
       * 開いている（書き込む）レイヤがそのドラフトなら、本体まで確認できて初めて編集してよい。
       * この端末で作った新規ドラフトは noteLocallyCreated_ が確認済みに数える
       * （サーバに存在しないキーは pull に永久に現れない＝縛ると新規作成が壊れる）。 */
      if (typeof optLayer === 'string' && optLayer.indexOf('draft:') === 0) {
        return this.serverSeen_('sched:' + m + ':' + optLayer);
      }
      return true;
    },
    /* 未取得の月・未取得のドラフトで書き込みを止めた時の案内（leaseGuard と同じ文言に一本化）。 */
    notReadyToast_: function () {
      this.toast('この月はまだ読み込めていません（右上の同期ボタンで再取得できます）');
    },
    /* 起動時プルの全キー: 端末共通(全月共有) staff/symbols/settings/freee ＋ 窓内各月の月別キー。 */
    /* 起動時プルの2分割（2026-09-08）。cur=画面に必要な当月ぶん、rest=前月・翌月ぶん。
     * ★不変条件: cur ∪ rest ＝ 窓キー全体（取りこぼし無し）、cur ∩ rest ＝ 空（重複無し）。
     *   同じキーを2本のpullで同時に取り込むと取り込み順で競合判定が揺れるため、重複は作らない。
     * 回帰テスト: tests/keyed_pull.test.js ⑦ */
    bootPullGroups_: function (scope) {
      var all = scope || this.recentSyncKeys_();
      var cur = ['staff', 'symbols', 'settings', 'freee'].concat(this.monthSyncKeys_(this.ym));
      var rest = [], restMonths = [], i;
      for (i = 0; i < all.length; i++) if (cur.indexOf(all[i]) < 0) rest.push(all[i]);   /* 差集合 */
      var months = this._syncWindowMonths || this.windowMonths_();
      for (i = 0; i < months.length; i++) if (months[i] !== this.ym) restMonths.push(months[i]);
      return { cur: cur, rest: rest, restMonths: restMonths };
    },
    recentSyncKeys_: function () {
      var keys = ['staff', 'symbols', 'settings', 'freee'];
      var months = this.windowMonths_();
      var i, j, mk;
      for (i = 0; i < months.length; i++) {
        mk = this.monthSyncKeys_(months[i]);
        for (j = 0; j < mk.length; j++) keys.push(mk[j]);
      }
      return keys;
    },
    /* 指定月群の drafts:YM から編集用ドラフト本体キー(sched:YM:draft:<id>)を列挙。 */
    openDraftKeys_: function () { return String(this.layer).indexOf('draft:') === 0 ? [this.schedKey(this.layer)] : []; },
    draftBodyKeys_: function (months) {
      var keys = [], i, j, list;
      for (i = 0; i < months.length; i++) {
        list = Store.get('drafts:' + months[i], []);
        if (Object.prototype.toString.call(list) !== '[object Array]') continue;
        for (j = 0; j < list.length; j++) {
          if (list[j] && list[j].id) keys.push('sched:' + months[i] + ':draft:' + list[j].id);
        }
      }
      return keys;
    },
    /* 手動同期（同期バッジ・マスタの［今すぐ同期］）で取得するキー（2026-09-23）。
     * 以前は keyless 全量pull で、共有フォルダにある他アプリのファイル（ワースケの日次ファイル約140件・11MB 等）まで
     * 端末へ取り込み、保存容量を使い切って本物のシフト編集が保存できなくなった。
     * 起動時と同じ窓（端末共通4キー＋表示月の前月・当月・翌月）＋表示月の編集用ドラフト本体に絞る。
     * 窓の外の月は、その月を開いた時に maybePullMonth_ が取りに行く。重複は除き、順序は保つ。 */
    manualSyncKeys_: function () {
      var src = this.recentSyncKeys_().concat(this.draftBodyKeys_([this.ym]));
      var out = [], seen = {}, i;
      for (i = 0; i < src.length; i++) {
        if (seen[src[i]] === 1) continue;
        seen[src[i]] = 1;
        out.push(src[i]);
      }
      return out;
    },
    /* 手動同期の本体。戻り値は pullAll の結果文字列（'ok' / 'offline' 等）を返す Promise。
     * 取得できたら画面へ反映し、開いている編集用ドラフトの本体が今回の要求に入っていなかった時だけ
     * 1キーを取り直す（通常は manualSyncKeys_ に入っている＝二重に取りに行かない）。 */
    manualSync_: function () {
      var self = this;
      var keys = this.manualSyncKeys_();
      return Store.pullAll(keys).then(function (r) {
        if (r === 'ok') {
          self.reloadFromStore();
          if (keys.indexOf(self.schedKey(self.layer)) < 0) self.maybePullDraftBody_(true);
          self.updateMonthReadyUI_();
        }
        return r;
      });
    },
    /* 窓内の各 drafts:YM を読み、編集用ドラフト本体(sched:YM:draft:<id>)を keyed pull（起動時プルの第2弾）。 */
    /* ★2026-09-08 以降、どこからも呼んでいない（起動が15秒遅くなるため先読みを廃止した）。
     * 窓内の全ドラフト本体を一括取得したくなった時のために形だけ残す。復活させる前に
     * 「起動時に12件・307KB・15.4秒かかった」実測を思い出すこと。 */
    pullWindowDrafts_: function () {
      var self = this;
      var months = this._syncWindowMonths || this.windowMonths_();
      var dkeys = this.draftBodyKeys_(months);
      if (!dkeys.length) return;
      Store.pullAll(dkeys).then(function (r) {
        if (r === 'ok') self.reloadFromStore();
      });
    },
    /* on-demand プル: 表示月がローカル未取得、または起動時の窓の外なら、その月の月別キーを1回だけ keyed pull。
     * 同期未設定なら沈黙。_pulledYM で月ごとの再入を防止（loadMonth からの再呼び出しでも二重発行しない）。
     * 窓外でもローカルに在れば発行するのは、他端末の編集を追従取得するため（decideOnPull の dirty 保護で安全）。 */
    maybePullMonth_: function (ym) {
      var self = this;
      if (!ym) return;
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (!cfg || !cfg.url) return;                 /* 同期未設定＝沈黙（従来どおり空表示のまま） */
      if (this._bootPullPending) return;            /* boot窓pull完了前は発行しない（当月二重pull防止・完了後にbootが再呼出） */
      if (!this._pulledYM) this._pulledYM = {};
      if (!this._pullingYM) this._pullingYM = {};
      if (!this._pullFailedAt) this._pullFailedAt = {};
      if (this._pulledYM[ym]) return;               /* 当該ymは取得済＝再発行しない（再入ガード） */
      if (this._pullingYM[ym]) return;              /* 発行中＝同一tickでの二重発行を防ぐ（同期的な印） */
      var planAbsent = (Store.get('sched:' + ym + ':plan', null) === null);
      /* 窓内かつローカル有りでも、サーバの状態を確認できていなければ取り直す
       * （起動時の窓pullが失敗した当月が、二度と再取得されないまま編集不可で固着するのを防ぐ）。 */
      if (!planAbsent && this.inSyncWindow_(ym) && this.monthReady_(ym)) return;
      /* 失敗直後の即時再発行だけ抑える。時間が経てば月を開き直す・バッジを押す等で再試行される。 */
      if (this._pullFailedAt[ym] && (Date.now() - this._pullFailedAt[ym]) < PULL_RETRY_MS) return;
      this._pullingYM[ym] = true;
      Store.pullAll(this.monthSyncKeys_(ym)).then(function (r) {
        self._pullingYM[ym] = false;
        if (r !== 'ok') {
          /* 失敗を恒久化しない: 印を立てず、次の再試行までの間隔だけ記録する */
          self._pullFailedAt[ym] = Date.now();
          self.updateMonthReadyUI_();
          self.scheduleMonthRetry_(ym);   /* 人が［再取得］を押さなくても 30→60→120秒で取り直す（2026-09-28） */
          return;
        }
        self._pulledYM[ym] = true;
        delete self._pullFailedAt[ym];
        if (self._monthRetryN) delete self._monthRetryN[ym];
        self.updateMonthReadyUI_();
        /* 第2弾: この月の編集用ドラフト本体 */
        var dkeys = self.draftBodyKeys_([ym]);
        if (dkeys.length) {
          Store.pullAll(dkeys).then(function (r2) {
            if (r2 === 'ok' && self.ym === ym) { self.loadMonth(); self.rerender(); }
          });
        }
        /* 表示月が変わっていなければ取り込み結果を反映（別月へ移動済みなら何もしない） */
        if (self.ym === ym) { self.loadMonth(); self.rerender(); }
      });
    },
    /* 月の取得に失敗したら自動で取り直す（2026-09-28）。
     * 背景: Google の受付側が数分止まると月の取得が失敗し、従来は人が［再取得］を押す・月を開き直すまで
     *   「データをまだ読み込めていません。編集できません」のまま固着していた（2026-09-28 19:45〜 実測）。
     * 間隔は NP.monthRetryDelayMs（30→60→120秒で頭打ち）。表示中の月が変わった・取得済みになったら何もしない。
     * タブが隠れている間は撃たずに次へ回す（見えない端末で通信を増やさない）。同じ月の待ちは1本だけ。 */
    scheduleMonthRetry_: function (ym) {
      var self = this;
      var np = window.ShiftNetPolicy;
      if (!np || !np.monthRetryDelayMs) return;
      if (!this._monthRetryN) this._monthRetryN = {};
      if (!this._monthRetryT) this._monthRetryT = {};
      if (this._monthRetryT[ym]) return;
      var n = (this._monthRetryN[ym] || 0) + 1;
      this._monthRetryN[ym] = n;
      this._monthRetryT[ym] = setTimeout(function () {
        self._monthRetryT[ym] = null;
        if (self.ym !== ym) return;                                   /* 別の月へ移った＝その月を開いた時に取りに行く */
        if (self._pulledYM && self._pulledYM[ym]) return;             /* 既に取得できた */
        /* 隠れている・起動時の取得がまだ終わっていない・［再取得］などで同じ月を取得中の時は撃たずに次へ回す
           （ここで止めると自動の取り直しが途切れる・レビュー指摘） */
        if ((typeof document !== 'undefined' && document.hidden) || self._bootPullPending ||
            (self._pullingYM && self._pullingYM[ym])) {
          self._monthRetryN[ym] = Math.max(0, (self._monthRetryN[ym] || 1) - 1);   /* 見送りでは間隔を伸ばさない */
          self.scheduleMonthRetry_(ym);
          return;
        }
        /* この予約そのものが「次の再試行」＝失敗直後の抑止（PULL_RETRY_MS）に当たって空振りしないよう印を外す
           （時計のずれ・タイマーの早い発火で抑止に当たると、次の予約もされず取り直しが止まる・レビュー指摘） */
        if (self._pullFailedAt) delete self._pullFailedAt[ym];
        self.maybePullMonth_(ym);
      }, np.monthRetryDelayMs(n));
    },
    /* 表示中の編集用ドラフト本体（sched:YM:draft:<id>）が未取得なら、その1キーだけ取り直す。
     * 起動時プル/月別プルの第2弾が失敗した端末で、ドラフトが未取得のまま帯が出続けるのを解く。 */
    maybePullDraftBody_: function (force) {
      var self = this;
      if (typeof this.layer !== 'string' || this.layer.indexOf('draft:') !== 0) return;
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (!cfg || !cfg.url) return;
      if (this._bootPullPending) return;
      if (!this.monthReady_(this.ym)) return;       /* 月そのものが未取得＝先に月を取る */
      var key = this.schedKey(this.layer);
      /* force=true: 取得済みでも取り直す。閲覧中のドラフトを他端末が更新した時に使う
         （ドラフト本体キーは head の照会対象に入っていないため、一覧の変化を合図にする）。 */
      if (!force && this.serverSeen_(key)) return;
      if (!this._pullingYM) this._pullingYM = {};
      if (!this._pullFailedAt) this._pullFailedAt = {};
      if (this._pullingYM[key]) return;
      if (this._pullFailedAt[key] && (Date.now() - this._pullFailedAt[key]) < PULL_RETRY_MS) return;
      this._pullingYM[key] = true;
      Store.pullAll([key]).then(function (r) {
        self._pullingYM[key] = false;
        /* 応答があっても中身を取り込めなかった（端末への保存失敗・サーバ側破損）ときは確認済みにならない。
         * 無条件に成功扱いにすると loadMonth→再pull→loadMonth の無限ループになるため、
         * 「確認済みになったか」で判定して次の再試行まで間隔を空ける。 */
        if (r !== 'ok' || !self.serverSeen_(key)) {
          self._pullFailedAt[key] = Date.now();
          self.updateMonthReadyUI_();
          return;
        }
        delete self._pullFailedAt[key];
        if (self.schedKey(self.layer) === key) { self.loadMonth(); self.rerender(); }
        self.updateMonthReadyUI_();
      });
    },
    loadMonth: function () {
      /* 編集用ドラフトは月ごと。別月に切替えて当該ドラフトが無ければ予定へ戻す */
      if (this.layer.indexOf('draft:') === 0 && !this.findDraft(this.layer.slice(6))) {
        this.layer = 'plan';
      }
      try { Store.setLocal('viewLayer', { ym: this.ym, layer: this.layer }); } catch (eV) {}   /* 読み込み直しても同じタブを開く（端末ごと） */
      this.sched = this.getSched(this.layer);
      this.requests = Store.get(this.reqKey(), {});
      this.refreshMonthMeta();   /* 当月のロック/職員スナップショット状態を取得 */
      this.renderLayerBar();
      this.updateLayerHint();
      this.syncLockUI();
      /* 表示月がローカル未取得/窓外なら on-demand で keyed pull（月ごと1回・再入ガード付き） */
      this.maybePullMonth_(this.ym);
      this.maybePullDraftBody_();
      /* 取り込みのたびに画面を作り直す（reloadFromStore）ので、ここも版が変わった時・月を変えた時だけ聞く（2026-12-05） */
      this.refreshLastUpdateOnSync_(false);
    },

    /* ── 「最終更新：誰・いつ」（2026-10-27 本人指示・代表者の決定）──
     * 今見ている月の勤務表のキー（monthSyncKeys_）のうち、いちばん新しい保存の時刻と保存した人の表示名を
     * ツールバーの #lastUpdate に出す。保存先が Supabase（スイッチ shift 入り）でログイン中の時だけ値が来る
     * （SUKv.shiftLastUpdate）。null・空の時は何も出さない（Google のまま・未ログイン・関数がまだ無い時）。
     * 表示は textContent だけ。印刷には出さない（noprint・ツールバーごと印刷で消える）。
     * 月を切り替えた後に遅れて届いた応答は捨てる（出した時の月と世代が違えば書かない）。
     * 同じ月の問い合わせが走っている間に頼まれた分は1回にまとめ、答えが届いた後に1回だけ読み直す（2026-12-05・開いた直後は
     * 同期が続けて終わるので4回聞いていた）。同じ月の読み直しでは先に消さない（出ている表示をちらつかせない）。
     * 出してから 8秒（ログインの確かめを相乗りさせる長さと同じ）を過ぎた問い合わせは、答えが来ないものとみなして新しく聞く
     * （答えが返らないまま、同じ月の読み直しが全部止まらないように・反証レビュー 2026-12-05） */
    refreshLastUpdate_: function () {
      var el = document.getElementById('lastUpdate');
      if (!el) return;
      var self = this, ym = this.ym;
      var now = Date.now();
      if (this._luBusy && this._luBusyYm === ym && now - this._luBusyAt >= 0 && now - this._luBusyAt < 8000) { this._luAgain = true; return; }
      var gen = (this._luGen = (this._luGen || 0) + 1);
      this._luBusy = true; this._luBusyYm = ym; this._luBusyAt = now; this._luAgain = false;
      this._luFp = this.lastUpdateFp_(ym); this._luFpYm = ym;   /* 聞いた時の版の並び（同期の後の読み直しを省く目印） */
      if (this._luShownYm !== ym) this.showLastUpdate_(el, '');   /* 先に消す（月を切り替えた直後に前の月の「最終更新」を残さない） */
      this._luShownYm = ym;
      var keys = this.monthSyncKeys_(ym);
      var p = null;
      try { p = (window.SUKv && typeof SUKv.shiftLastUpdate === 'function') ? SUKv.shiftLastUpdate(keys) : null; } catch (e) { p = null; }
      if (!p || typeof p.then !== 'function') { this._luBusy = false; this._luFp = null; this.showLastUpdate_(el, ''); return; }
      var fin = function () {
        if (gen !== self._luGen) return;   /* 後から出した問い合わせが受け持つ */
        self._luBusy = false;
        if (self._luAgain && ym === self.ym) { self._luAgain = false; self.refreshLastUpdate_(); }
      };
      p.then(function (items) {
        /* 読めなかった時も null で返る（su-kv.js の shiftLastUpdate は断られても失敗にしない）＝次の同期で聞き直す */
        if (gen === self._luGen && (!items || typeof items !== 'object')) self._luFp = null;
        if (gen === self._luGen && ym === self.ym) self.showLastUpdate_(el, self.lastUpdateText_(items, keys));
        fin();
      }, function () {
        if (gen === self._luGen) { self._luFp = null; self.showLastUpdate_(el, ''); }   /* 失敗した時は次の同期で聞き直す */
        fin();
      });
    },
    /* 今の月の勤務表のキーごとの版を並べた目印。この端末が見た版（Store.meta.revs）が前に聞いた時と同じなら、
     * 保存も取り込みも起きていない＝「最終更新」も変わらない。読めない時は null（省かずに聞く）（2026-12-05） */
    lastUpdateFp_: function (ym) {
      try {
        var revs = (typeof Store !== 'undefined' && Store && Store.meta && Store.meta.revs) ? Store.meta.revs : null;
        if (!revs) return null;
        var keys = this.monthSyncKeys_(ym), out = [];
        for (var i = 0; i < keys.length; i++) out.push(keys[i] + '=' + (Number(revs[keys[i]]) || 0));
        return out.join('|');
      } catch (e) { return null; }
    },
    /* 同期が終わった時の読み直し。版が前に聞いた時と同じ・同じ月・保存の応答待ちの後でない時は聞かない
     * （取り込みのたびに同じ答えを聞き直していた・2026-12-05） */
    refreshLastUpdateOnSync_: function (pushWaited) {
      var fp = this.lastUpdateFp_(this.ym);
      var age = Date.now() - (this._luBusyAt || 0);
      var stale = !!this._luBusy && (age < 0 || age >= 8000);   /* 答えが返らないまま8秒を過ぎた問い合わせは当てにしない */
      if (!pushWaited && !stale && fp !== null && this._luFp === fp && this._luFpYm === this.ym) return;
      this.refreshLastUpdate_();
    },
    /* 「最終更新」を読み直す時か（純関数）: 同期済みになった時に、前が同期中か、保存の応答待ちの知らせの後だった時 */
    lastUpdateDue_: function (status, prevStatus, pushWaited) {
      return status === 'synced' && (prevStatus === 'syncing' || !!pushWaited);
    },
    showLastUpdate_: function (el, text) {
      el.textContent = text || '';
      el.hidden = !text;
    },
    /* 表示の文字を作る（純関数・this を使わない）。items={key:{at,by}}／keys=見るキー。
     * いちばん新しい at を選び「最終更新：表示名・M/D HH:mm」（日本時間）。表示名が空なら「名前なし」。
     * 読めない時刻・空・null は ''（何も出さない）。 */
    lastUpdateText_: function (items, keys) {
      if (!items || typeof items !== 'object') return '';
      var best = null, bestMs = -Infinity, i, it, ms;
      for (i = 0; i < (keys || []).length; i++) {
        it = Object.prototype.hasOwnProperty.call(items, keys[i]) ? items[keys[i]] : null;
        if (!it || typeof it.at !== 'string') continue;
        ms = Date.parse(it.at.replace(/(\.\d{3})\d+/, '$1'));   /* データベースの時刻は小数6桁＝古い Safari でも読めるよう3桁に切る */
        if (!isFinite(ms)) continue;
        if (ms > bestMs) { bestMs = ms; best = it; }
      }
      if (!best) return '';
      var d = new Date(bestMs + 9 * 60 * 60 * 1000);   /* 日本時間（端末の時間帯に頼らない） */
      var hh = d.getUTCHours(), mm = d.getUTCMinutes();
      var by = (typeof best.by === 'string' && best.by.replace(/\s+/g, '') !== '') ? best.by : '名前なし';
      return '最終更新：' + by + '・' + (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' +
             (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    },

    /* ── 月別ロック＆職員スナップショット（過去データ保護） ──
     * plan レイヤの meta に {locked, staffSnap} を持ち、実績/行政提出も含め当月の名簿を共有する。
     * staffSnap がある月は描画/集計の名簿をマスタでなくスナップショットから引く＝マスタ変更が波及しない。
     * locked は画面編集の可否のみを制御（名簿ソースは snapshot の有無で決まる＝一度ロックすれば解除後も凍結）。 */
    planSched: function () { return (this.layer === 'plan') ? this.sched : this.getSched('plan'); },
    refreshMonthMeta: function () {
      var p = this.planSched();
      this._monthMeta = (p && p.meta) ? p.meta : {};
    },
    monthMeta: function () { return this._monthMeta || {}; },
    /* アクティブが編集用タブで、かつそのタブ自身の職員スナップショットを持つか
     * （新規作成時に最新マスタを取り込んで凍結したもの＝既存タブの自動反映防止と両立）。 */
    draftSnap: function () {
      if (this.layer.indexOf('draft:') === 0 && this.sched && this.sched.meta) {
        var s = this.sched.meta.staffSnap;
        if (s && s.length) return s;
      }
      return null;
    },
    /* 月(plan)基準の名簿（編集用タブ非考慮）＝official等の月単位消費者用。スナップショット有→凍結名簿/無→マスタ。 */
    monthRoster: function () { var s = this.monthMeta().staffSnap; return (s && s.length) ? s : this.staff; },
    usingSnapshot: function () { return !!this.draftSnap() || !!(this.monthMeta().staffSnap && this.monthMeta().staffSnap.length); },
    isLockedNow: function () { return !!this.monthMeta().locked; },
    /* アクティブ表示用の名簿: 編集用タブは自身のスナップショット（新規=最新マスタ取込）を優先、それ以外は月(plan)基準。
     * ただし予定が職員の登録に追従している月の編集用タブは、確定版と同じ名簿（登録）に、タブで変えた並び・帯・行の表示だけを重ねて見せる
     * （2026-12-16 本人指示「編集用タブで調整した内容を確定で確定版に反映できる作り」。ShiftMonthPkg.draftRoster） */
    monthStaff: function () {
      if (this.followsMasterDraft_()) return this.followRoster_();
      return this.draftSnap() || this.monthRoster();
    },
    /* 予定が職員の登録に追従している月（予定が名簿の写しを持たない＝一度もロックしていない）の編集用タブで、
     * 登録を読み込めている時だけ true。ロックしたことのある月・登録を読めていない時は今までどおり写しを読む */
    followsMasterDraft_: function () {
      try {
        if (!window.ShiftMonthPkg || typeof window.ShiftMonthPkg.draftRoster !== 'function') return false;
        if (!this.draftSnap()) return false;
        if (!Array.isArray(this.sched.meta.layoutBase)) return false;   /* 作った時の並びの控えが無い古いタブは今までどおり写しを読む（タブで変えた分を見分けられない） */
        if (!this.staff || !this.staff.length || !this.serverSeen_('staff')) return false;
        if (!this.monthReady_(this.ym, this.layer)) return false;      /* この月の予定（ロックの有無）を確かめられるまでは写しを読む */
        var ps = this.monthMeta().staffSnap;                           /* 予定の meta の控え（monthRoster・usingSnapshot と同じ読み方・端末の保存を毎回読まない） */
        return !(ps && ps.length);
      } catch (e) { return false; }
    },
    /* 組み立てた名簿は同じ処理の中でだけ使い回す（描き直し・保存・次の出来事で捨てる）。返す配列は組み立てた写し＝書き換えても保存されない */
    followRoster_: function () {
      var m = this.sched && this.sched.meta, k = this._followMemo;
      if (k && k.sched === this.sched && k.staff === this.staff && k.snap === m.staffSnap && k.base === m.layoutBase) return k.list;
      var list = window.ShiftMonthPkg.draftRoster(this.staff, m.staffSnap, m.layoutBase);
      this._followMemo = { sched: this.sched, staff: this.staff, snap: m.staffSnap, base: m.layoutBase, list: list };
      var self = this;
      setTimeout(function () { self._followMemo = null; }, 0);
      return list;
    },
    /* 編集用タブの写し（sched）を、今見えている名簿にそろえる。書き換えるのは並び・所属の帯・行の表示の3つだけで、
     * 写しの氏名・隠す前の行（hiddenRowsBefore）などはそのまま残す（ロックした後・登録を読めない時は写しを読むため）。
     * 写しに居ない人（タブを作った後に登録へ足した人）は登録の写しを足す。基準（layoutBase）は登録の並びから作り直す
     * ＝以後の基準との差は「タブで変えた分」だけになる。保存は呼ぶ側が行う */
    rebaseSnapOf_: function (sched, full) {
      var MP = window.ShiftMonthPkg, m = sched && sched.meta;
      if (!MP || !m || !Array.isArray(m.staffSnap) || !Array.isArray(m.layoutBase)) return false;
      var view = MP.draftRoster(this.staff, m.staffSnap, m.layoutBase), byId = {}, have = {};
      view.forEach(function (st) { byId[st.id] = st; });
      if (full) {
        /* ロックの時: 見えていたとおりの名簿で固める。登録から消した人（見えていなかった人）は外し、
         * 各人は見えていた値に置き換える（登録で消した項目を写しに残さない）。隠す前の行の控えだけは写しの値を残す */
        var prevById = {};
        m.staffSnap.forEach(function (st) { if (st && st.id) prevById[st.id] = st; });
        m.staffSnap = view.map(function (v) {
          var o = JSON.parse(JSON.stringify(v)), p0 = prevById[v.id];
          if (p0 && Array.isArray(p0.hiddenRowsBefore) && !Array.isArray(o.hiddenRowsBefore)) o.hiddenRowsBefore = p0.hiddenRowsBefore.slice();
          return o;
        });
        m.layoutBase = MP.layoutBaseOf(this.staff);
        this._followMemo = null;
        return true;
      }
      m.staffSnap.forEach(function (st) {
        if (!st || !st.id || !byId[st.id]) return;
        have[st.id] = 1;
        var v = byId[st.id];
        st.group = v.group;
        if (typeof v.shiftOrder === 'number') st.shiftOrder = v.shiftOrder;
        if (Array.isArray(v.hiddenDivisions)) st.hiddenDivisions = v.hiddenDivisions.slice(); else delete st.hiddenDivisions;
      });
      view.forEach(function (v) { if (!have[v.id]) m.staffSnap.push(JSON.parse(JSON.stringify(v))); });
      m.layoutBase = MP.layoutBaseOf(this.staff);
      this._followMemo = null;
      return true;
    },
    /* ロックしたことのある月の確定で予定の写しへ重ねる並び: 控え（layoutBase）とタブの写しの差。控えの無い古いタブは取り込んだ並び */
    lockedTabLayout_: function (draftSched) {
      var MP = window.ShiftMonthPkg, m = draftSched && draftSched.meta;
      if (!MP || !m) return null;
      if (!Array.isArray(m.layoutBase) || !Array.isArray(m.staffSnap)) return m.layoutImported || null;
      var inB = {}, ids = [];
      m.layoutBase.forEach(function (b) { if (b && b.id) inB[b.id] = 1; });
      m.staffSnap.forEach(function (st) { if (st && st.id && inB[st.id]) ids.push(st.id); });
      return MP.layoutDiff(m.layoutBase, m.staffSnap, ids);
    },
    /* ロックしたことのある月の確定で予定の写しへ重ねる並び（lockedTabLayout_）から、新しく隠す行のうち、
     * この月の実績・行政提出用に入力がある（まだ確かめられない）行を外す（実績も予定の写しを読むため・2026-12-16 反証レビュー）。
     * 戻り値 {lay, kept}: kept は確定の窓に出す {id, keptRows} */
    lockedLayoutGuarded_: function (draftSched, planSnap, ym) {
      var lay = this.lockedTabLayout_(draftSched), kept = [];
      if (!lay || !lay.hidden) return { lay: lay, kept: kept };
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null, synced = !!(cfg && cfg.url), self = this, unknown = false;
      var scheds = ['actual', 'official'].map(function (l) {
        var k = 'sched:' + ym + ':' + l;
        if (synced && !self.serverSeen_(k)) { unknown = true; return null; }
        return Store.get(k, null);
      });
      var byId = {};
      (planSnap || []).forEach(function (p) { if (p && p.id) byId[p.id] = p; });
      var hid = {};
      Object.keys(lay.hidden).forEach(function (sid) {
        var nh = (lay.hidden[sid] || []).slice(), cur = byId[sid];
        var oh = (cur && Array.isArray(cur.hiddenDivisions)) ? cur.hiddenDivisions : [];
        var added = nh.filter(function (dv) { return oh.indexOf(dv) < 0; });
        var k2 = added.length ? (unknown ? added.slice() : self.rowsWithData_(cur || { id: sid }, added, scheds, [])) : [];
        if (k2.length) { kept.push({ id: sid, keptRows: k2 }); nh = nh.filter(function (dv) { return k2.indexOf(dv) < 0; }); }
        hid[sid] = nh;
      });
      var out = { order: lay.order || {}, group: lay.group || {}, hidden: hid };
      return { lay: out, kept: kept };
    },
    /* 戻り値: そろえたタブの数。追従しているタブがあるのに職員の登録を取れていない時は -1（ロックを止める） */
    freezeFollowDrafts_: function () {
      var drafts = this.getDrafts() || [], n = 0;
      var ready = !!(this.staff && this.staff.length && this.serverSeen_('staff'));
      for (var i = 0; i < drafts.length; i++) {
        if (!drafts[i] || !drafts[i].id || drafts[i].auto) continue;
        var layer = 'draft:' + drafts[i].id;
        /* タブの本体をまだ受け取っていない時は、そのタブがどの名簿で見えていたかを固められない＝ロックを止める（2026-12-16 反証レビュー） */
        if (layer !== this.layer && !this.monthReady_(this.ym, layer)) return -1;
        var sched = (layer === this.layer) ? this.sched : this.getSched(layer);
        var m = sched && sched.meta;
        if (!m || !Array.isArray(m.staffSnap) || !m.staffSnap.length || !Array.isArray(m.layoutBase)) continue;
        if (!ready) return -1;
        if (!this.rebaseSnapOf_(sched, true) || this.saveSched(layer, sched) !== true) return -1;   /* 保存できなければロックしない */
        n++;
      }
      return n;
    },
    /* 写しへ書く前に、開いている編集用タブを見えている名簿にそろえる（後から足した人の行もタブで変えられる） */
    rebaseFollowSnap_: function () {
      if (!this.followsMasterDraft_()) return false;
      return this.rebaseSnapOf_(this.sched);
    },
    /* 確定で職員の登録へ写す並び・帯・行の表示: 確定の時点でこのタブに見えている値（draftRoster）を、その月に出る人の分だけ。
     * 登録と違う人だけを返す＝確定した後の確定版の表＝確定前のこのタブの表（並びも同じ） */
    confirmLayout_: function (draftSched, ym, exceptLayer) {
      var MP = window.ShiftMonthPkg, m = draftSched && draftSched.meta, out = [];
      if (!MP || typeof MP.draftRoster !== 'function' || !m || !Array.isArray(m.staffSnap) || !Array.isArray(m.layoutBase) || !this.staff || !this.staff.length) return out;
      var view = MP.draftRoster(this.staff, m.staffSnap, m.layoutBase), byId = {}, snapById = {}, ids = this.monthStaffIds_(this.staff, ym);
      view.forEach(function (st) { byId[st.id] = st; });
      m.staffSnap.forEach(function (st) { if (st && st.id) snapById[st.id] = st; });
      var hk = function (a) { return Array.isArray(a) ? a.slice().sort().join('|') : ''; };
      for (var i = 0; i < this.staff.length; i++) {
        var o = this.staff[i], v = o && byId[o.id];
        if (!v) continue;
        var ch = {}, inMonth = ids.indexOf(o.id) >= 0;
        /* 並びの番号は、その月に出ない人（同じ帯の退職者など）の分も見えている名簿の番号で書く（番号が2人で重ならない・反証レビュー 2026-12-16） */
        if (typeof v.shiftOrder === 'number' && v.shiftOrder !== o.shiftOrder) ch.shiftOrder = v.shiftOrder;
        if (inMonth) {
          if (v.group !== o.group) ch.group = v.group;
          if (hk(v.hiddenDivisions) !== hk(o.hiddenDivisions)) {
            var nh = Array.isArray(v.hiddenDivisions) ? v.hiddenDivisions.slice() : [], oh = Array.isArray(o.hiddenDivisions) ? o.hiddenDivisions : [];
            /* 登録の行の表示はロックしていないほかの月にも効く。新しく隠す行に、ほかの月の予定・実績で勤務の入力がある
             * （または、まだ確かめられない）時は、その行を登録では隠さない（隠すとその月の表から勤務ごと消える・2026-12-16 本人の1月の予定で確かめた） */
            var added = nh.filter(function (d) { return oh.indexOf(d) < 0; }), kept = [];
            if (added.length) {
              kept = this.rowsUsedElsewhere_(o, added, ym, exceptLayer);
              if (kept.length) nh = nh.filter(function (d) { return kept.indexOf(d) < 0; });
            }
            if (kept.length) ch.keptRows = kept;
            if (hk(nh) !== hk(oh)) {
              ch.hiddenDivisions = nh;
              /* タブで「表に出さない」にした人は、隠す前の行の控えも渡す（確定版で「表に出す」と元の行に戻る） */
              var se = snapById[o.id];
              if (se && Array.isArray(se.hiddenRowsBefore) && nh.length >= 3) ch.hiddenRowsBefore = se.hiddenRowsBefore.slice();
            }
          }
        }
        if (Object.keys(ch).length) { ch.id = o.id; out.push(ch); }
      }
      return out;
    },
    /* 確定で登録の行を隠す前の確かめ（2026-12-16 本人の1月の予定で確かめた・反証レビュー）: 登録の行の表示は、ロックしていない月の
     * 予定・実績・行政提出用と、登録に追従する編集用タブのすべてに効く。新しく隠す行に、表示中の前後の月（ロックしたことのない月）の
     * 予定・実績・行政提出用・編集用タブと、確定する月の実績・行政提出用・ほかの編集用タブのどれかで入力がある行を返す。
     * まだ確かめられない物（受け取っていない月・タブの本体）がある時は、行をすべて返す（隠さない側に倒す）。
     * 前後の月より外の月は見ない（ふだんはロックした過去の月か、まだ予定の無い先の月・仮置き） */
    rowsUsedElsewhere_: function (st, divs, ym, exceptLayer) {
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null, synced = !!(cfg && cfg.url), self = this;
      var y = +String(ym).slice(0, 4), mo = +String(ym).slice(5, 7), out = [], unknown = false;
      var get = function (k) { if (synced && !self.serverSeen_(k)) { unknown = true; return null; } return Store.get(k, null); };
      for (var d = -1; d <= 1 && !unknown; d++) {
        var M = ymShift_(y, mo, d), layers = [];
        if (d) {
          var plan = get('sched:' + M + ':plan');
          if (plan && plan.meta && Array.isArray(plan.meta.staffSnap) && plan.meta.staffSnap.length) continue;   /* 写しを持つ月は登録の行の表示に関係しない */
          layers.push(plan);
        }
        layers.push(get('sched:' + M + ':actual'), get('sched:' + M + ':official'));
        var list = get('drafts:' + M);
        if (Object.prototype.toString.call(list) === '[object Array]') {
          list.forEach(function (it) {
            if (!it || !it.id || it.auto || (d === 0 && 'draft:' + it.id === exceptLayer)) return;
            var body = get('sched:' + M + ':draft:' + it.id);
            if (body && body.meta && Array.isArray(body.meta.layoutBase)) layers.push(body);   /* 登録に追従するタブだけ（写しだけを読む古いタブには効かない） */
          });
        }
        this.rowsWithData_(st, divs, layers, out);
      }
      return unknown ? divs.slice() : out;
    },
    /* 予定・実績などの中で、その人のその行に入力がある行を out へ足す（主の行は cells、ほかの行は subCells） */
    rowsWithData_: function (st, divs, scheds, out) {
      var main = st.mainDivision || '施設';
      scheds.forEach(function (sc) {
        if (!sc) return;
        divs.forEach(function (dv) {
          if (out.indexOf(dv) >= 0) return;
          var row = (dv === main) ? ((sc.cells || {})[st.id]) : (((sc.subCells || {})[st.id] || {})[dv]);
          if (row && hasAny(row)) out.push(dv);
        });
      });
      return out;
    },
    /* 確定の窓に出す、登録へ写す人と中身（最大8名） */
    confirmLayoutLines_: function (chs) {
      var self = this, lines = [], ord = 0;
      chs.forEach(function (c) {
        var m = self.masterStaffById_(c.id), parts = [];
        if (!m) return;
        if (c.hiddenDivisions) {
          var shown = ['施設', '訪問', '通所'].filter(function (d) { return c.hiddenDivisions.indexOf(d) < 0; });
          parts.push('表に出す行「' + (shown.length ? shown.join('・') : 'なし') + '」');
        }
        if (c.group) parts.push('グループ「' + groupLabel_(c.group) + '」');
        if (c.keptRows) parts.push('「' + c.keptRows.join('・') + '」の行は、ほかの表（実績・前後の月・ほかの編集用）に勤務の入力がある（または確かめられない）ため隠しません');
        if (!parts.length) { ord++; return; }
        if (lines.length < 8) lines.push('・' + (m.name || '') + '：' + parts.join('、'));
      });
      var more = chs.length - ord - lines.length;
      var out = lines.join('\n');
      if (more > 0) out += '\n（ほか ' + more + ' 名）';
      if (ord) out += (out ? '\n' : '') + '・並び順を変える人 ' + ord + ' 名';
      return out;
    },
    /* マスタ現在値の職員を id で引く（居なければ null）。
     * 凍結名簿(staffSnap)を使う確定月でも「運用ルール」だけはマスタ現在値で解決するために使う。
     * スケジュールデータ（セル・並び順）には使わないこと＝過去月の凍結を壊さない。 */
    masterStaffById_: function (id) {
      for (var i = 0; i < this.staff.length; i++) {
        if (this.staff[i] && this.staff[i].id === id) return this.staff[i];
      }
      return null;
    },
    /* スナップショット保持元（手動上書きの書き込み先）: 編集用タブは自身、それ以外は月(plan) */
    snapHost: function () {
      if (this.draftSnap()) return { sched: this.sched, layer: this.layer };
      return { sched: this.planSched(), layer: 'plan' };
    },
    lockGuard: function () {
      if (this.isLockedNow()) { try { if (this.openBarForHint_) this.openBarForHint_(); } catch (eB) {} this.toast('🔒 ロック中です。編集するにはロックを外してください'); return true; }
      return false;
    },
    /* ★職員 ID の形の点検（2026-10-11・監査10月版 第2版 シフト作成 第1手）。同期・バックアップ・名簿の取り込みで
     * 決まった形（英数字・_・-）でない ID が来ても、データは消さずに残し（本人裁定）、件数を画面と記録で知らせるだけ。
     * 部品探しは ShiftIds.cssAttr で包んであるので、残しても壊れない。ID そのものは記録に残さない（名前が入りうる）。
     * 同じ件数では、1回の表示につき1回だけ知らせる */
    checkStaffIds_: function () {
      if (typeof ShiftIds === 'undefined') return;
      var n = ShiftIds.countInvalidStaffIds(this.staff);
      if (!n) { this._badStaffIdN = 0; return; }     /* 直って0件になったら、次に出た時はまた知らせる */
      if (this._badStaffIdN === n) return;
      this._badStaffIdN = n;
      /* 読み込みの直後は「編集モードになりました」等の知らせが同じ枠に続けて出て上書きされるので、少し遅らせて出す */
      var self = this;
      setTimeout(function () { self.toast('⚠ 形の違う職員IDが ' + n + ' 件あります（データはそのまま残しています）'); }, 3000);
      try { if (window.SUErrors) window.SUErrors.note('職員IDの形', '形の違う職員ID ' + n + ' 件', 'loadAll'); } catch (e) { /* 記録できなくても動きは止めない */ }
    },

    reorderGuard: function () {
      if (this.isLockedNow()) { try { if (this.openBarForHint_) this.openBarForHint_(); } catch (eB) {} this.toast('🔒 ロック中です。編集するにはロックを外してください'); return true; }
      if (this.usingSnapshot()) { this.toast('この月は確定済みのため並べ替えは固定です'); return true; }
      return false;
    },
    /* ── 端末ガード（2026-10-14 代表者の依頼・src/logic/devicerole.js）──
     * 週間計画と同じ共有キー su_device_role を読むだけ（書かない）。'field' の時だけ現場端末。
     * 現場端末では確定（月のロック・編集用の確定）・まとめて消す操作（複数マスの消去・編集用の削除・職員/記号の削除）・
     * 同期先の変更を、画面から隠し（html.su-field・styles.css）、関数の入口でも止める（隠した部品を別の道から呼ばれても効く）。
     * 毎回読み直す＝別のタブで役割を変えても次の操作から効く。 */
    deviceRole: function () {
      if (typeof ShiftDevice === 'undefined') return 'office';
      var ls = null;
      try { ls = (typeof localStorage !== 'undefined') ? localStorage : null; } catch (e) { ls = null; }
      return ShiftDevice.readRole(ls);
    },
    fieldGuard: function (action, n) {
      if (typeof ShiftDevice === 'undefined' || !ShiftDevice.blocks(this.deviceRole(), action, n)) return false;
      this.toast('📱 ' + ShiftDevice.message(action));
      return true;
    },
    applyDeviceRole: function () {
      try { document.documentElement.classList.toggle('su-field', this.deviceRole() === 'field'); } catch (e) {}
    },
    toast: function (msg) {
      var el = document.getElementById('appToast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'appToast'; el.className = 'noprint';
        el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:9999;' +
          'background:rgba(33,33,33,.92);color:#fff;padding:9px 16px;border-radius:8px;font-size:0.8125rem;' +
          'box-shadow:0 4px 16px rgba(0,0,0,.25);pointer-events:none;opacity:0;transition:opacity .15s;max-width:90vw';
        document.body.appendChild(el);
      }
      el.textContent = msg; el.style.opacity = '1';
      if (this._toastT) clearTimeout(this._toastT);
      this._toastT = setTimeout(function () { el.style.opacity = '0'; }, 2200);
    },
    /* ロック切替: チェック=確定（現在のマスタを当月スナップショットに凍結）/解除=編集可（snapshotは保持） */
    toggleLock: function (on) {
      /* 閲覧モードでは月ロックを触らせない（チェック状態は実データへ戻す） */
      if (this.leaseGuard()) { this.syncLockUI(); return; }
      if (this.fieldGuard('lock')) { this.syncLockUI(); return; }   /* 現場端末は確定を変えない（2026-10-14） */
      var p = this.planSched();
      if (!p.meta) p.meta = {};
      if (on) {
        /* スナップショットは「初回ロック時のみ」凍結。再ロックでは再取得しない
         * ＝解除→編集→再ロックで凍結名簿・月別上書き・削除済み職員を失わない（マスタへ巻き戻さない）。 */
        if (!(p.meta.staffSnap && p.meta.staffSnap.length)) {
          /* 初めてロックすると、この月の編集用タブは登録に追従する形から写しを読む形へ戻る。見えていた表のまま凍結するよう、
           * 先にこの月の編集用タブの写しを、今見えている名簿（登録＋タブで変えた分）にそろえて保存する（2026-12-16） */
          if (this.freezeFollowDrafts_() < 0) {
            this.toast('職員の登録か編集用の内容をまだ読み込めていない（または保存できなかった）ため、ロックしませんでした（少し待ってから、もう一度押してください）');
            this.syncLockUI();
            return;
          }
          p.meta.staffSnap = JSON.parse(JSON.stringify(this.staff)); /* 全件ディープコピー＝当時の名簿を凍結 */
          p.meta.lockedAt = new Date().toISOString();
        }
        p.meta.locked = true;
        /* ロック確定前のUndo/Redo履歴を破棄＝ロック後にundoで確定前状態がロック予定へ復元されるのを防ぐ */
        this._undo = []; this._redo = []; this.updateHistButtons();
      } else {
        p.meta.locked = false; /* staffSnap は残す＝凍結名簿を維持（マスタ非波及のまま編集可） */
      }
      this.saveSched('plan', p);   /* plan を保存（this.sched は plan 表示時のみ同期） */
      this.refreshMonthMeta();
      this.syncLockUI();
      this.rerender();
    },
    /* マスタの職員をアクティブのスナップショット（編集用タブ自身 or 月plan）へ取り込む
     * （id基準で不足分を追加のみ＝既存の月別上書きを保全）。編集用タブ上ならそのタブだけに作用。 */
    mergeMasterIntoMonth: function () {
      if (!this.usingSnapshot()) return;
      if (this.leaseGuard()) return;
      if (this.lockGuard()) return;
      var h = this.snapHost();
      var snap = h.sched.meta.staffSnap, have = {}, added = 0, i, j;
      for (i = 0; i < snap.length; i++) have[snap[i].id] = snap[i];
      /* 写しに居る人で、氏名・状態・退職月・在籍の印がマスタと違う人（2026-12-02 本人指示: マスタの直しを編集用タブへ）。
       * 写しの側で別に直した氏名もあり得るため、黙って変えず、一覧を見せて選んでもらう */
      var F = ['name', 'status', 'retireMonth', 'active'], LB = { name: '氏名', status: '状態', retireMonth: '退職月', active: '在籍の印' };
      var norm = function (v, f) {
        if (f === 'active') return v === false ? 'false' : 'true';   /* 印が無い＝在籍（isVisibleInMonth と同じ読み方） */
        return (v === undefined || v === null) ? '' : String(v);
      };
      var diffs = [], lines = [];
      for (j = 0; j < this.staff.length; j++) {
        var m = this.staff[j], e = have[m.id];
        if (!e) continue;
        var fs = [];
        for (i = 0; i < F.length; i++) { if (norm(e[F[i]], F[i]) !== norm(m[F[i]], F[i])) fs.push(F[i]); }
        /* この月に出る人なのに、写しの側で行（施設・訪問・通所）が全部隠れている／グループが表に無い＝表に1行も出ない
         * （2026-12-02 本人の報告: 退職から在籍に戻した職員が、氏名・状態を合わせても表に出なかった） */
        if (this.isVisibleInMonth(m, this.ym)) {
          if (allRowsHidden_(e) && !allRowsHidden_(m)) fs.push('rows');
          if (!validGroup_(e.group) && validGroup_(m.group)) fs.push('group');
        }
        if (!fs.length) continue;
        diffs.push({ id: m.id, fields: fs });
        if (lines.length < 12) {
          var shown = fs.filter(function (f) { return f !== 'active'; });
          if (!shown.length) shown = ['active'];
          lines.push('・' + (e.name || m.name) + '：' + shown.map(function (f) {
            if (f === 'active') return '休職・非表示の状態「' + (e.active === false ? '休職・非表示' : '在籍') + '」→「' + (m.active === false ? '休職・非表示' : '在籍') + '」';
            if (f === 'rows') return '行「すべて非表示」→「マスタのとおり表示」';
            if (f === 'group') return 'グループ「' + (norm(e.group) || '空') + '」→「' + groupLabel_(m.group) + '」';
            return LB[f] + '「' + (norm(e[f]) || '空') + '」→「' + (norm(m[f]) || '空') + '」';
          }).join('、'));
        }
      }
      var self = this, ym0 = this.ym, layer0 = h.layer;
      var apply = function (withDiffs) {
        if (self.leaseGuard() || self.lockGuard()) return;
        if (self.ym !== ym0) return;
        var h2 = self.snapHost();
        if (h2.layer !== layer0) return;
        var snap2 = h2.sched.meta && h2.sched.meta.staffSnap;
        if (!snap2) return;
        var have2 = {}, k, n = 0, u = 0;
        for (k = 0; k < snap2.length; k++) have2[snap2[k].id] = snap2[k];
        for (k = 0; k < self.staff.length; k++) {
          if (!have2[self.staff[k].id]) { snap2.push(JSON.parse(JSON.stringify(self.staff[k]))); n++; }
        }
        if (withDiffs) {
          for (k = 0; k < diffs.length; k++) {
            var ent = have2[diffs[k].id], ms = self.masterStaffById_(diffs[k].id);
            if (!ent || !ms) continue;
            for (var q = 0; q < diffs[k].fields.length; q++) {
              var fq = diffs[k].fields[q];
              if (fq === 'rows') {
                ent.hiddenDivisions = (ms.hiddenDivisions || []).slice();
                /* 登録から合わせた行の表示は「タブで変えた分」と数えない（基準も同じ値にそろえる・2026-12-16） */
                var lb2 = h2.sched.meta.layoutBase;
                if (Array.isArray(lb2)) for (var r2 = 0; r2 < lb2.length; r2++) { if (lb2[r2] && lb2[r2].id === ent.id) { lb2[r2].hiddenDivisions = ent.hiddenDivisions.slice().sort(); break; } }
              }
              else ent[fq] = ms[fq];
            }
            u++;
          }
        }
        if (n || u) { self.saveSched(h2.layer, h2.sched); self.refreshMonthMeta(); self.rerender(); }
        var msg = [];
        if (n) msg.push(n + '名を取り込みました');
        if (u) msg.push(u + '名の氏名・在籍・行の表示をマスタに合わせました');
        self.toast(msg.length ? msg.join('／') : '取り込む新規職員はいません');
      };
      if (!diffs.length) { apply(false); return; }
      var done = false;
      this.confirm('マスタと違う職員がいます',
        'この表の名簿で、マスタと氏名・在籍の状態が違う人、または表に1行も出ていない人が ' + diffs.length + ' 名います。\n' + lines.join('\n') +
        (diffs.length > lines.length ? '\n（ほか ' + (diffs.length - lines.length) + ' 名）' : '') +
        '\n\nOK＝マスタに合わせる（この表だけ直した氏名もマスタの氏名になります）\nキャンセル＝合わせない（居ない人の取り込みだけ行います）',
        function () { done = true; apply(true); }, function () { done = true; apply(false); });
      /* Esc で閉じた時は何もしない（取り込みもしない）ことを知らせる（反証レビュー 2026-12-02） */
      try {
        var dlg = document.getElementById('dlgConfirm');
        if (dlg) dlg.addEventListener('close', function () {
          setTimeout(function () { if (!done) self.toast('取り込みをやめました（何も変えていません）'); }, 0);
        }, { once: true });
      } catch (e2) {}
    },
    /* 職員の登録で直した氏名・在籍の状態を、表示中の月の名簿の写しへ届ける（2026-12-02 本人指示）。
     * 編集用タブ（「勤務変更・職員追加」など）は作った時の名簿を写して持つため、あとで登録の氏名を直したり
     * 退職から在籍へ戻したりしても、そのタブの表に出なかった。
     * - 届け先: 表示中の月の編集用タブすべて。ただし予定が名簿の写しを持つ月（一度ロックした月）は届けない（凍結した月・ほかの月は変えない）
     * - 項目: 氏名・状態・退職月・在籍の印の4つだけ。写しの値が直す前の登録の値と同じ項目だけを書き換える
     *   （そのタブだけの氏名など、写しの側で別に直した値は残す）
     * - 写しに居ない人は、直して初めてこの月に出るようになった時（退職から在籍へ戻した時など）だけ足す
     * - セル・並び・ほかの項目は変えない。ほかの月は変えない */
    syncStaffEditToSnaps_: function (st, before) {
      if (!st || !st.id || !before) return 0;
      if (this.serverSeen_ && !this.serverSeen_('staff')) return 0;   /* 登録の保存が止まった時（saveStaff の砦）は写しも変えない */
      if (!this.monthReady_(this.ym)) return 0;
      var F = ['name', 'status', 'retireMonth', 'active'];
      var norm = function (v) { return (v === undefined || v === null) ? '' : v; };
      var ym = this.ym;
      var wasVis = this.isVisibleInMonth(before, ym), nowVis = this.isVisibleInMonth(st, ym);
      /* 予定が名簿の写しを持つ月（一度ロックした月）は、名簿を凍結した月なので届けない（反証レビュー 2026-12-02:
       * 過去の月の表・様式1が変わる／確定すると予定の古い名簿に戻り、編集用タブと食い違う）。
       * 届けるのは、予定がマスタに追従している月の編集用タブだけ＝確定しても同じ名簿のまま */
      var planS = (this.layer === 'plan') ? this.sched : this.getSched('plan');
      if (planS && planS.meta && planS.meta.staffSnap && planS.meta.staffSnap.length) return 0;
      var hosts = [], i;
      var drafts = this.getDrafts() || [];
      for (i = 0; i < drafts.length; i++) if (drafts[i] && drafts[i].id) hosts.push('draft:' + drafts[i].id);
      var touched = 0;
      for (i = 0; i < hosts.length; i++) {
        var layer = hosts[i];
        var sched = (layer === this.layer) ? this.sched : this.getSched(layer);
        var snap = sched && sched.meta && sched.meta.staffSnap;
        if (!snap || !snap.length) continue;
        var ent = null, j;
        for (j = 0; j < snap.length; j++) { if (snap[j] && snap[j].id === st.id) { ent = snap[j]; break; } }
        var changed = false;
        if (ent) {
          for (j = 0; j < F.length; j++) {
            var f = F[j];
            if (norm(ent[f]) === norm(before[f]) && norm(ent[f]) !== norm(st[f])) { ent[f] = st[f]; changed = true; }
          }
          /* 表に出るようになった人（退職→在籍など）の行が写しで全部隠れていれば、マスタの行の表示に合わせる（2026-12-02） */
          if (!wasVis && nowVis && allRowsHidden_(ent) && !allRowsHidden_(st)) {
            ent.hiddenDivisions = (st.hiddenDivisions || []).slice(); changed = true;
            /* 登録から届けた行の表示は「タブで変えた分」と数えない（基準も同じ値にそろえる・2026-12-16） */
            var lb = sched.meta.layoutBase;
            if (Array.isArray(lb)) for (var q = 0; q < lb.length; q++) { if (lb[q] && lb[q].id === st.id) { lb[q].hiddenDivisions = ent.hiddenDivisions.slice().sort(); break; } }
          }
        } else if (!wasVis && nowVis) {
          snap.push(JSON.parse(JSON.stringify(st)));
          changed = true;
        }
        if (changed && this.saveSched(layer, sched) === true) touched++;
      }
      if (touched) {
        this.refreshMonthMeta();
        this.rerender();
        this.toast('この月の表（' + touched + 'か所）にも反映しました');
      }
      return touched;
    },
    /* スナップショットの氏名をその場（編集用タブ自身 or 月plan）だけ上書き（マスタ・他月/他タブに非波及） */
    editSnapName: function (sid) {
      if (this.leaseGuard()) return;
      var self = this;
      var h = this.snapHost();
      var snap = h.sched.meta && h.sched.meta.staffSnap;
      if (!snap) return;
      var cur = '', i, ym0 = this.ym, layer0 = h.layer;
      for (i = 0; i < snap.length; i++) { if (snap[i].id === sid) { cur = snap[i].name; break; } }
      suPrompt_('この月（このタブ）だけの氏名（マスタ・他には影響しません）', cur, function (v) {
        if (v === null) return;
        v = (v || '').trim();
        if (!v) return;
        /* 窓の間に編集権・表示中の月が変わっていることがある＝答えの後で取り直す */
        if (self.leaseGuard()) return;
        if (self.lockGuard()) return;
        if (self.ym !== ym0) return;
        var h2 = self.snapHost();
        if (h2.layer !== layer0) return;
        var snap2 = h2.sched.meta && h2.sched.meta.staffSnap;
        if (!snap2) return;
        for (var j = 0; j < snap2.length; j++) { if (snap2[j].id === sid) { snap2[j].name = v; break; } }
        self.saveSched(h2.layer, h2.sched);
        self.refreshMonthMeta();
        self.rerender();
      });
    },
    syncLockUI: function () {
      var locked = this.isLockedNow();
      var cb = document.getElementById('chkLock');
      if (cb) cb.checked = locked;
      var mb = document.getElementById('btnMergeStaff');
      /* 登録に追従する編集用タブは名簿がいつも登録どおりなので、取り込みのボタンは要らない（2026-12-16） */
      if (mb) mb.style.display = (this.usingSnapshot() && !locked && !this.followsMasterDraft_()) ? '' : 'none';
      var banner = document.getElementById('lockBanner');
      if (banner) banner.style.display = locked ? '' : 'none';
      document.body.classList.toggle('month-locked', locked);
      this.updateMonthReadyUI_();   /* 月別UIの唯一のファネル＝月切替・レイヤ切替に自動追従する */
    },

    /* 「この月をまだ読み込めていない」帯の出し入れ（#lockBanner と同型・印刷には出さない）。 */
    updateMonthReadyUI_: function () {
      if (typeof document === 'undefined' || !document.getElementById) return;
      var el = document.getElementById('staleBanner');
      if (!el) return;
      var ready = this.monthReady_(this.ym, this.layer);
      el.style.display = ready ? 'none' : '';
      if (document.body && document.body.classList) document.body.classList.toggle('month-stale', !ready);
      if (ready) return;
      var t = document.getElementById('staleText');
      if (t) t.textContent = '⚠ ' + this.ym + ' のデータをまだ読み込めていません。編集できません。';
    },

    /* ［再取得］ボタン: 表示中の月をもう一度取りに行く（本人の明示操作なので待ち時間は飛ばす）。 */
    retryMonthPull_: function () {
      var self = this, ym = this.ym;
      if (typeof document === 'undefined' || !document.getElementById) return;
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (!cfg || !cfg.url) return;
      if (!this._pullingYM) this._pullingYM = {};
      if (this._pullingYM[ym]) return;              /* 二度押しで二重発行しない */
      if (this._pullFailedAt) delete this._pullFailedAt[ym];
      var b = document.getElementById('staleRetry');
      if (b) { b.disabled = true; b.textContent = '取得中…'; }
      this._pullingYM[ym] = true;
      /* monthOk＝月別キーが取れたか / draftOk＝編集用ドラフト本体まで取れたか。
       * 月だけ取れた場合も画面には必ず反映する（取れた内容を捨てない）。 */
      function done_(monthOk, draftOk) {
        self._pullingYM[ym] = false;
        if (b) { b.disabled = false; b.textContent = '再取得'; }
        if (monthOk) {
          if (!self._pulledYM) self._pulledYM = {};
          self._pulledYM[ym] = true;
          self.reloadFromStore();                   /* 表示中のタブ・月は変わらない */
        }
        if (!self._pullFailedAt) self._pullFailedAt = {};
        if (monthOk && draftOk) {
          delete self._pullFailedAt[ym];
          self.toast('この月を読み込みました');
        } else {
          self._pullFailedAt[ym] = Date.now();
          self.toast('まだ取得できません（通信状況を確認してください）');
          if (!monthOk) self.scheduleMonthRetry_(ym);   /* 押した取得が失敗しても自動の取り直しを続ける（2026-09-28） */
        }
        self.updateMonthReadyUI_();
      }
      Store.pullAll(this.monthSyncKeys_(ym)).then(function (r) {
        if (r !== 'ok') { done_(false, false); return; }
        /* 第2弾: 編集用ドラフト本体まで取り直す。帯はドラフト本体の未取得でも出るため、
         * 月別キーだけ取り直すと「押しても帯が消えないボタン」になる。 */
        var dkeys = self.draftBodyKeys_([ym]);
        if (!dkeys.length) { done_(true, true); return; }
        Store.pullAll(dkeys).then(function (r2) { done_(true, r2 === 'ok'); });
      });
    },

    /* レイヤ表示名（draft:* は編集用ラベル） */
    layerLabel: function (layer) {
      layer = layer || this.layer;
      if (layer.indexOf('draft:') === 0) {
        var d = this.findDraft(layer.slice(6));
        return d ? ('編集用「' + d.label + '」') : '編集用';
      }
      return LAYER_NAMES[layer] || layer;
    },

    updateLayerHint: function () {
      var hint = document.getElementById('layerHint');
      var n = 0;
      for (var sid in this.sched.cells) { if (hasAny(this.sched.cells[sid])) { n++; } }
      hint.textContent = this.layerLabel(this.layer) + ': ' + (n ? n + '名分入力あり' : '未入力') +
        '（' + this.ym + '）';
    },

    /* ── 編集用ドラフト ── */
    draftsKey: function () { return 'drafts:' + this.ym; },
    getDrafts: function () { return Store.get(this.draftsKey(), []); },
    saveDrafts: function (list) {
      /* 二重の砦（未取得の月は書かない）。止めたことを必ず見せる＝無反応にしない。 */
      if (!this.monthReady_(this.ym)) { this.notReadyToast_(); return; }
      Store.set(this.draftsKey(), list);
    },
    findDraft: function (id) {
      var l = this.getDrafts();
      for (var i = 0; i < l.length; i++) { if (l[i].id === id) return l[i]; }
      return null;
    },

    renderLayerBar: function () {
      var self = this;
      /* 基本タブのactive */
      var baseBtns = document.querySelectorAll('#layerBar button[data-layer]');
      for (var b = 0; b < baseBtns.length; b++) {
        baseBtns[b].classList.toggle('on', baseBtns[b].getAttribute('data-layer') === this.layer);
      }
      /* ドラフトタブ */
      var wrap = document.getElementById('draftTabs');
      if (wrap) {
        var drafts = this.getDrafts();
        var h = '';
        for (var i = 0; i < drafts.length; i++) {
          var d = drafts[i];
          var lay = 'draft:' + d.id;
          var on = (this.layer === lay) ? ' on' : '';
          var auto = d.auto ? ' autopt' : '';
          h += '<span class="drafttab' + on + auto + '" data-layer="' + ShiftEsc.esc(lay) + '" title="' +
            ShiftEsc.esc(d.label) + (d.auto ? '（自動退避・確定前の予定）' : '／クリックで開く・ダブルクリックで名称変更') + '">' +
            '<span class="dlabel">' + ShiftEsc.esc(d.label) + '</span>' +
            '<span class="dx" data-del="' + ShiftEsc.esc(d.id) + '" title="この編集用を削除">×</span></span>';
        }
        wrap.innerHTML = h;
      }
      /* 確定ボタン: ドラフト表示中のみ */
      var isDraft = this.layer.indexOf('draft:') === 0;
      var cbtn = document.getElementById('btnConfirmDraft');
      if (cbtn) cbtn.style.display = isDraft ? '' : 'none';
      /* 確定スタンプ表示 */
      var stamp = document.getElementById('confirmStamp');
      if (stamp) {
        if (isDraft) {
          var dp = null;
          try { dp = this.directAsk_(this.layer.slice(6)); } catch (eD) { dp = null; }
          var nd = dp ? dp.list.length : 0;
          stamp.textContent = '未確定の編集用です。完成したら［✓ この編集用を確定］で予定へ反映' +
            (nd ? '（確定した後に確定版で直した ' + nd + 'マスは、この編集用には入れていません。確定を押した時に、どちらを残すか選べます）' : '');
        } else if (this.layer === 'plan') {
          var plan = this.getSched('plan');
          var m = plan.meta || {};
          stamp.textContent = m.confirmedFrom
            ? '最終確定: 「' + m.confirmedFrom + '」 ' + fmtDateTime(m.confirmedAt)
            : '';
        } else {
          stamp.textContent = '';
        }
      }
    },

    createDraft: function () {
      if (this.leaseGuard()) return;
      var self = this;
      var n = this.getDrafts().filter(function (d) { return !d.auto; }).length + 1;
      var ym0 = this.ym;
      suPrompt_('編集用シフトの内容を入力（例: 職員追加、夜勤調整、希望休反映）', '編集用' + n, function (label) {
        if (label === null) return;
        /* 窓の間に編集権・表示中の月が変わっていることがある＝答えの後で確かめ直す */
        if (self.leaseGuard()) return;
        if (self.ym !== ym0) return;
        self.createDraftAs_((label || '').trim() || ('編集用' + n));
      });
    },
    createDraftAs_: function (label) {
      var id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      /* 現在の予定をコピーして開始（崩して別案を作るための土台） */
      var plan = this.getSched('plan');
      var copy = JSON.parse(JSON.stringify(plan));
      /* 新規作成時のみ「最新のマスタ」を職員スナップショットとして取り込み凍結する（Create）。
       * これにより、ロック/確定済み月で新タブを作っても古いplanスナップショットでなく現在の名簿
       * （新入職員を含む）で開始できる。以後この編集用タブは自動反映されない（既存タブと同じ凍結特性）。 */
      copy.meta = { seededFrom: 'plan', createdAt: new Date().toISOString(),
        staffSnap: JSON.parse(JSON.stringify(this.staff)) };
      /* 月の受け渡しで「このタブで変えた並び」だけを運ぶための、作った時の並びの控え（氏名なし・2026-11-08） */
      if (window.ShiftMonthPkg) copy.meta.layoutBase = window.ShiftMonthPkg.layoutBaseOf(copy.meta.staffSnap);
      if (window.ShiftDirect) window.ShiftDirect.seeAll(plan, copy);   /* この後に確定版で直した分を見分けるための印（2026-12-24） */
      /* この端末で作った新規キー＝サーバに存在しないことが手元で確定している。
       * 印を立てないと monthReady_ が永久に false になり、作った直後のタブを編集できない。 */
      if (Store.noteLocallyCreated_) Store.noteLocallyCreated_(this.schedKey('draft:' + id));
      this.saveSched('draft:' + id, copy);
      var list = this.getDrafts();
      list.push({ id: id, label: label, createdAt: new Date().toISOString() });
      this.saveDrafts(list);
      this.gotoLayer('draft:' + id);
    },

    /* ── 月の受け渡し（2026-11-05 代表者の依頼）──
     * 書き出し: 表示中の月・表示中の版（予定・編集用など）を、職員の番号つきのファイルにする（氏名は入れない）。
     * 取り込み: ファイルの月を開き、予定の写しを土台に「編集用」を新しく作って重ねる＝予定（確定版）は書き換えない。
     *   職員は番号で突き合わせる（行の並び・非表示に左右されない）。確定はいつもの［✓ この編集用を確定］で行う。 */
    monthStaffIds_: function (list, ym) {
      var self = this, out = [];
      (list || []).forEach(function (st) { if (st && st.id && self.isVisibleInMonth(st, ym)) out.push(st.id); });
      return out;
    },
    exportMonth: function () {
      if (this.fieldGuard('monthExport')) return null;
      var MP = window.ShiftMonthPkg;
      var from = this.layerLabel(this.layer);
      if (this.layer.indexOf('draft:') === 0) { var dd = this.findDraft(this.layer.slice(6)); if (dd && dd.label) from = dd.label; }
      /* 希望休は月ごとに1つ（版に関係なく同じ）。名前で持つので、書き出す時に職員の番号へ置き換える（2026-11-08） */
      var reqIds = MP.requestsToIds(Store.get(this.reqKey(), {}), this.staff, this.ym);
      /* その月だけの並び・所属の帯・行の非表示は、表示中の版の名簿の写しと職員の登録の違い（＝この月で変えた分）だけ運ぶ（2026-11-08） */
      var ids = this.monthStaffIds_(this.monthStaff(), this.ym);
      var curSched = this.getSched(this.layer), base = curSched.meta && curSched.meta.layoutBase;
      /* 並びを運ぶのは、作った時の並びの控えを持つ編集用タブだけ（予定の版などは運ばない） */
      var lay = (this.layer.indexOf('draft:') === 0 && Array.isArray(base))
        ? (this.followsMasterDraft_() ? MP.layoutDiff(MP.layoutBaseOf(this.staff), this.monthStaff(), ids)   /* 見えている名簿と今の登録の差＝タブで変えた分（後から足した人も見えている位置で運ぶ） */
                                      : MP.layoutDiff(base, this.monthStaff(), ids)) : {};
      var pkg = MP.build(curSched, this.ym, ids, from, null, reqIds, lay);
      var blob = new Blob([JSON.stringify(pkg, null, 1)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'shift-month-' + this.ym + '.json';
      a.click();
      return pkg;
    },
    importMonth: function (obj, done) {
      var self = this, MP = window.ShiftMonthPkg;
      if (this.fieldGuard('monthImport')) return;
      if (this.leaseGuard()) return;
      if (this._monthImporting) { this.toast('取り込みの途中です。終わるまでお待ちください'); return; }
      var pkg;
      try { pkg = MP.parse(obj); } catch (e) { this.confirmInfo('取り込めません', String(e && e.message || e)); return; }
      var y = +pkg.ym.slice(0, 4), m = +pkg.ym.slice(5, 7);
      var at = new Date(pkg.exportedAt), pad = function (n) { return (n < 10 ? '0' : '') + n; };
      var when = isNaN(at.getTime()) ? '' : (at.getMonth() + 1) + '/' + at.getDate() + ' ' + pad(at.getHours()) + ':' + pad(at.getMinutes());
      var label = '取込 ' + String(pkg.from || '').slice(0, 30) + (when ? '（' + when + '）' : '');
      /* 名簿の突き合わせを先に数える（2026-11-13 代表者の報告: 名簿を入れていない作業用ファイルで取り込むと、
       * 全員が「名簿にいない」になり、空の編集用タブだけができていた）。0人なら作らずに止め、名簿の入れ方を示す */
      var preRoster = this.monthStaffIds_(this.staff, pkg.ym), preSet = {}, preHit = 0;
      preRoster.forEach(function (sid) { preSet[sid] = 1; });
      pkg.staffIds.forEach(function (sid) { if (preSet[sid]) preHit++; });
      if (preHit === 0) {
        this.confirmInfo('取り込めません（この画面に職員の名簿がありません）',
          'このファイルの職員 ' + pkg.staffIds.length + '人が、この画面の名簿に1人もいません。\n' +
          (this.staff.length ? 'この画面の名簿は別の施設・別の時点のもののようです。\n' : 'この画面にはまだ職員の名簿が入っていません（名簿は、開いたパソコンの Chrome ごとに別々に入ります）。\n') +
          '\n先に名簿を入れてください:\n' +
          '1. 本番の勤務表で［マスタ］→［設定］→ バックアップの「控えのファイルに書き出す」を押す（shiftapp-backup-日付.json ができます）\n' +
          '2. この画面で［マスタ］→［設定］→「控えのファイルから読み込む」でそのファイルを選び、OK を押す\n' +
          '3. もう一度「📥 月を取り込む」を押す\n\n何も作っていません。');
        return;
      }
      var preWarn = (preHit < pkg.staffIds.length)
        ? '\n\n※ ファイルの職員 ' + pkg.staffIds.length + '人のうち、この画面の名簿にいるのは ' + preHit + '人です。いない人の分は入りません。'
        : '';
      this.confirm('この月を取り込みます',
        y + '年' + m + '月の「編集用」を新しく作り、ファイルの内容を入れます。\n' +
        '予定（確定版）は書き換えません。中身を確かめてから［✓ この編集用を確定］を押してください。\n' +
        'ファイルの希望休は、この勤務表の希望休に足します（入っている希望休は消しません）。' + preWarn + '\n実行しますか？',
        function () {
          if (self.ym !== pkg.ym) self.setYM(y, m);
          var tries = 0;
          self._monthImporting = true;
          var stop = function (title, msg) { self._monthImporting = false; if (title) self.confirmInfo(title, msg); };
          (function go() {
            if (self.ym !== pkg.ym) { stop('取り込みをやめました', '待っている間に別の月へ移ったため、取り込みませんでした。もう一度お試しください。'); return; }
            if (!self.monthReady_(pkg.ym)) {
              if (++tries > 60) { stop('取り込めませんでした', y + '年' + m + '月をサーバーから読み込めませんでした。通信を確かめて、もう一度お試しください。'); return; }
              setTimeout(go, 500); return;
            }
            /* 待つ間に編集モードが外れた（無操作の自動解除・他の端末への引継）時は書かない（2026-11-05 反証レビュー） */
            if (self.leaseGuard()) { stop(); return; }
            var roster = self.monthStaffIds_(self.staff, pkg.ym);
            var plan = self.getSched('plan');
            var r = MP.apply(plan, pkg, roster);
            var copy = r.sched;
            copy.meta = { seededFrom: 'monthImport', createdAt: new Date().toISOString(),
              staffSnap: JSON.parse(JSON.stringify(self.staff)) };
            /* その月だけの並び・非表示を、この編集用タブの名簿の写しにだけ重ねる（マスタ・ほかの月には及ばない） */
            copy.meta.layoutBase = MP.layoutBaseOf(copy.meta.staffSnap);   /* 取り込む前の並び＝この先この写しで変えた分の基準 */
            if (window.ShiftDirect) window.ShiftDirect.seeAll(plan, copy);
            var nLayout = MP.applyLayout(copy.meta.staffSnap, pkg.data.layout, roster);
            /* 確定の時に、この並びを予定（または職員の登録）へ反映するため、運んできた並びそのものを持っておく（confirmDraftAsk_） */
            if (MP.hasLayout(pkg.data.layout)) copy.meta.layoutImported = JSON.parse(JSON.stringify(pkg.data.layout));
            var id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
            if (Store.noteLocallyCreated_) Store.noteLocallyCreated_(self.schedKey('draft:' + id));
            if (self.saveSched('draft:' + id, copy) !== true) {
              stop('取り込めませんでした', '編集用を保存できませんでした（編集モード・端末の保存容量を確かめて、もう一度お試しください）。予定は変わっていません。');
              return;
            }
            var list = self.getDrafts();
            list.push({ id: id, label: label.replace(/\s+/g, ' ').trim(), createdAt: new Date().toISOString() });
            self.saveDrafts(list);
            self.gotoLayer('draft:' + id);
            /* 希望休: 月に1つの共有の表（予定と同じく全員に見える）へ、無い日だけ足す（2026-11-08） */
            var reqMsg = '';
            /* 足すのは勤務を入れたのと同じ人だけ（休職・非表示・退職後の人には足さない・2026-11-08 反証レビュー） */
            var reqStaff = self.staff.filter(function (st) { return st && roster.indexOf(st.id) >= 0; });
            var rq = MP.mergeRequests(Store.get(self.reqKey(), {}), pkg.data.requests, reqStaff, pkg.ym);
            if (rq.added > 0) {
              if (Store.set(self.reqKey(), rq.requests) === true) {
                self.requests = rq.requests;
                self.rerender();   /* 勤務表の希望休との食い違いの印を、足した希望休で描き直す */
                reqMsg = '\n希望休を ' + rq.added + '件足しました（希望休の画面で確かめられます）。';
              }
              else reqMsg = '\n希望休は保存できませんでした（勤務は入っています）。希望休の画面で入れてください。';
            }
            if (rq.kept > 0) reqMsg += '\nこの勤務表に先に入っていた希望休 ' + rq.kept + '件は、そのままにしました（ファイルと違う日です）。';
            self._monthImporting = false;
            var msg = r.report.matched + '人分を入れました。' + (nLayout ? '\n作業用ファイルで変えた並び順・行の表示／非表示（' + nLayout + '人分）も入れました。確定の時に反映します（反映先は確定の確認画面に出ます）。' : '') + reqMsg;
            if (r.report.needs) msg += '\n必要人数もファイルの内容にしました。';
            if (r.report.unknown.length) msg += '\nこの月の名簿にいない職員（休職・非表示・退職後を含む） ' + r.report.unknown.length + '人分は入れていません（職員の番号: ' + r.report.unknown.join(', ') + '）。';
            if (r.report.missing.length) msg += '\nファイルに無い職員 ' + r.report.missing.length + '人は、予定のままです。';
            self.confirmInfo('取り込みました', msg);
            if (done) done(r.report, id);
          })();
        });
    },

    /* タブのダブルクリックでインライン名称変更（Enter=保存 / Esc=取消 / blur=保存）。
     * prompt()ダイアログを廃止。renderLayerBarが#draftTabsを作り直すため、最新DOMから対象を再取得する。 */
    renameDraft: function (id) {
      if (this.leaseGuard()) return;
      var self = this;
      var d = this.findDraft(id);
      if (!d || d.auto) return;
      var tab = document.querySelector('#draftTabs .drafttab[data-layer="draft:' + ShiftIds.cssAttr(id) + '"]');
      if (!tab) return;
      var label = tab.querySelector('.dlabel');
      if (!label || label.getAttribute('data-editing') === '1') return;
      label.setAttribute('data-editing', '1');
      var input = document.createElement('input');
      input.type = 'text';
      input.className = 'dlabel-edit';
      input.value = d.label;
      label.textContent = '';
      label.appendChild(input);
      input.focus();
      input.select();
      var done = false;
      function commit(save) {
        if (done) return;
        done = true;
        var v = (input.value || '').trim();
        if (save && v && v !== d.label) {
          var list = self.getDrafts();
          for (var i = 0; i < list.length; i++) { if (list[i].id === id) list[i].label = v; }
          self.saveDrafts(list);
          self.renderLayerBar();
          self.rerender();
        } else {
          self.renderLayerBar();
        }
      }
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); commit(true); }
        else if (e.key === 'Escape' || e.keyCode === 27) { e.preventDefault(); commit(false); }
      });
      input.addEventListener('blur', function () { commit(true); });
      /* タブのクリック委譲(switchLayer)・削除へ伝播させない（編集中の再描画破壊を防止） */
      input.addEventListener('click', function (e) { e.stopPropagation(); });
      input.addEventListener('mousedown', function (e) { e.stopPropagation(); });
      input.addEventListener('dblclick', function (e) { e.stopPropagation(); });
    },

    deleteDraft: function (id) {
      if (this.fieldGuard('draftDelete')) return;   /* 現場端末は編集用を消さない（2026-10-14） */
      if (this.leaseGuard()) return;
      var self = this;
      var d = this.findDraft(id);
      if (!d) return;
      this.confirm('編集用の削除', '編集用「' + d.label + '」を削除しますか？（予定・実績には影響しません）', function () {
        var list = self.getDrafts().filter(function (x) { return x.id !== id; });
        self.saveDrafts(list);
        /* キーごと実削除＝ゴミを残さない（空書き換えではなく除去）。未取得の月では消さない（二重の砦）。 */
        if (self.monthReady_(self.ym)) Store.remove(self.schedKey('draft:' + id));
        else self.notReadyToast_();
        if (self.layer === 'draft:' + id) { self.gotoLayer('plan'); }
        else { self.renderLayerBar(); }
      });
    },

    /* 確定前の予定を1件だけ自動退避（直前の確定を取り消せるように） */
    saveRestorePoint: function (planSched) {
      var list = this.getDrafts();
      var rp = null;
      for (var i = 0; i < list.length; i++) { if (list[i].auto) { rp = list[i]; break; } }
      var copy = JSON.parse(JSON.stringify(planSched));
      copy.meta = { restorePoint: true, savedAt: new Date().toISOString() };
      if (!rp) {
        rp = { id: 'auto', label: '確定前（自動退避）', auto: true, createdAt: new Date().toISOString() };
        list.push(rp);
        /* 新規に作る自動退避タブも「この端末で作った＝サーバに無い」印を立てる（createDraft と同じ理由）。 */
        if (Store.noteLocallyCreated_) Store.noteLocallyCreated_(this.schedKey('draft:' + rp.id));
        this.saveDrafts(list);
      }
      return this.saveSched('draft:' + rp.id, copy);
    },

    /* 確定の前に「確定前（自動退避）」の中身を読み込んでおく（2026-10-20）。
     * 背景（実測 2026-10-19）: 控えの中身をまだ読み込んでいない端末で確定すると、控えの保存（saveSched）が
     *   「この月はまだ読み込めていません」で黙って止まり、確定だけが進んで予定を上書きしていた。
     *   11月の予定は 17:29 と 22:41 に上書きされたが、控えは 10/15 のままで、上書き前の入力は戻せなかった。
     * cb(true)＝控えを保存できる状態／cb(false)＝読み込めなかった（確定しない）。 */
    prepareRestorePoint_: function (cb) {
      var self = this;
      var list = this.getDrafts(), rp = null, i;
      for (i = 0; i < list.length; i++) { if (list[i].auto) { rp = list[i]; break; } }
      if (!rp) { cb(true); return; }                       /* 控えのタブがまだ無い＝新しく作る（この端末で作った印が立つ） */
      var key = this.schedKey('draft:' + rp.id);
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (!cfg || !cfg.url || this.serverSeen_(key)) { cb(true); return; }
      Store.pullAll([key]).then(function (r) { cb(r === 'ok' && self.serverSeen_(key)); },
                                function () { cb(false); });
    },

    /* 確定で予定から消える・変わるマスの数（2026-10-20）。cells と subCells（区分行）の両方を数える。
     * onlyPlan＝予定にだけ入力がある／differ＝両方に入力があり中身が違う。 */
    countPlanOverwrite_: function (plan, draft) {
      var out = { onlyPlan: 0, differ: 0 };
      function cmp(p, d) {
        var day, pv, dv;
        for (day in (p || {})) {
          if (!Object.prototype.hasOwnProperty.call(p, day)) continue;
          pv = p[day] || ''; dv = (d && d[day]) || '';
          if (pv === '' || pv === dv) continue;
          if (dv === '') out.onlyPlan++; else out.differ++;
        }
      }
      var pc = (plan && plan.cells) || {}, dc = (draft && draft.cells) || {}, sid, div;
      for (sid in pc) { if (Object.prototype.hasOwnProperty.call(pc, sid)) cmp(pc[sid], dc[sid]); }
      var ps = (plan && plan.subCells) || {}, ds = (draft && draft.subCells) || {};
      for (sid in ps) {
        if (!Object.prototype.hasOwnProperty.call(ps, sid)) continue;
        for (div in (ps[sid] || {})) {
          if (Object.prototype.hasOwnProperty.call(ps[sid], div)) cmp(ps[sid][div], (ds[sid] || {})[div]);
        }
      }
      return out;
    },

    confirmDraft: function (id) {
      var self = this;
      if (this.fieldGuard('confirm')) return;   /* 現場端末は確定しない（2026-10-14） */
      if (this.leaseGuard()) return;
      if (this.lockGuard()) return;   /* ロック中の確定は予定（確定版）を書き換えるため不可 */
      var draft = this.findDraft(id);
      if (!draft) return;
      /* 確定する編集用の中身を読み込めていない時は確定しない（空や古い内容で予定を上書きしない・2026-10-20） */
      if (!this.monthReady_(this.ym, 'draft:' + id)) {
        this.confirmInfo('確定できません', '編集用「' + draft.label + '」の中身をまだ読み込めていません。少し待ってから、もう一度押してください。');
        return;
      }
      /* 控えを読み込む間は確定を受け付けない（2回押すと確認が2回出て、2回目の OK で控えが確定後の内容に
         上書きされるため・レビュー指摘）。押した時の月を覚え、読み込み中に月が変わったら確定しない
         （別の月の予定を、その月に無い編集用＝空で上書きしないため・レビュー指摘）。 */
      if (this._confirmBusy) { this.toast('確定の準備中です。少しお待ちください'); return; }
      this._confirmBusy = true;
      var ym0 = this.ym;
      this.prepareRestorePoint_(function (ready) {
        self._confirmBusy = false;
        if (self.ym !== ym0) { self.toast('月を移ったため、確定を取りやめました（予定は変わっていません）'); return; }
        if (!ready) {
          self.confirmInfo('確定を中止しました',
            '確定前の予定の控え（確定前（自動退避））を読み込めなかったため、確定を中止しました。予定は変わっていません。\n通信の状態を確かめてから、もう一度押してください。');
          return;
        }
        var dlg = document.getElementById('dlgConfirm');
        if (dlg && dlg.open) { self.toast('ほかの確認画面が開いています。閉じてから、もう一度「確定」を押してください'); return; }
        /* 確定版で直した分は、編集用へ自動では入れない。どちらを残すかを聞いてから確定する（2026-12-30 本人指示）。
         * 履歴を読む間に月を移った・編集権が無くなった時は確定しない */
        self._confirmBusy = true;
        self.loadDirectHist_(id, function () {
          self._confirmBusy = false;
          if (self.ym !== ym0) { self.toast('月を移ったため、確定を取りやめました（予定は変わっていません）'); return; }
          if (self.leaseGuard() || self.lockGuard()) return;
          if (dlg && dlg.open) { self.toast('ほかの確認画面が開いています。閉じてから、もう一度「確定」を押してください'); return; }   /* 履歴を読む間に開いた窓を差し替えない */
          self.askDirectClash_(id, function () { self.confirmDraftAsk_(id, draft); });
        });
      });
    },

    confirmDraftAsk_: function (id, draft) {
      var self = this;
      var draftYm = this.ym;
      var draftSched = this.getSched('draft:' + id);
      var ow = this.countPlanOverwrite_(this.getSched('plan'), draftSched);
      var MP_ = window.ShiftMonthPkg;
      var planHasSnap = !!(this.getSched('plan').meta && this.getSched('plan').meta.staffSnap);   /* 確定処理の分岐（prevMeta.staffSnap）と同じ判定 */
      /* 予定が職員の登録に追従している月は、このタブで変えた並び・行の表示（月の取り込みで入れた分を含む）を確定で登録へ渡す
       * ＝確定した後の確定版が、確定する前のこのタブと同じ並び・行になる（2026-12-16 本人指示） */
      var lk = null;
      var tabCh = planHasSnap ? [] : this.confirmLayout_(draftSched, draftYm, 'draft:' + id);
      var layAsk = tabCh.length
        ? '\n\nこの編集用で変えた並び順・行の表示／非表示を、職員の登録に反映します（ロックしていないほかの月の表示も同じになります）。\n' + this.confirmLayoutLines_(tabCh)
        : (planHasSnap && MP_ && (lk = this.lockedLayoutGuarded_(draftSched, this.getSched('plan').meta.staffSnap, draftYm)) && MP_.hasLayout(lk.lay))
        ? '\n\nこの編集用で変えた並び順・行の表示／非表示（取り込んだ分を含む）を、この月の予定・実績の表に反映します（職員の登録・ほかの月は変えません）。'
          + (lk.kept.length ? '\n' + this.confirmLayoutLines_(lk.kept) : '')
        : '';
      var owMsg = (ow.onlyPlan + ow.differ > 0)
        ? '\n\n予定にだけある入力 ' + ow.onlyPlan + 'マス・内容が違う入力 ' + ow.differ + 'マスは、確定すると編集用の内容に置き換わります。'
        : '';
      owMsg += this.directLostMsg_(id, draftSched);
      this.confirm('編集用を確定',
        '編集用「' + draft.label + '」を予定（確定版）に反映します。\n' +
        '現在の予定は上書きされます（直前の予定は「確定前（自動退避）」に保存され、復元できます）。' + owMsg + layAsk + '\nよろしいですか？',
        function () {
          var plan = self.getSched('plan');
          var prevMeta = plan.meta || {};   /* 既存のロック/職員スナップショットを保全（確定で凍結名簿を消さない） */
          if (self.ym !== draftYm) return;   /* 確認を出している間に月が変わった＝別の月の予定を触らない */
          /* 取り込んだ並びを職員の登録へ反映する確定は、職員の登録を読み込めていない時は何も書かずに止める（2026-11-08 反証レビュー） */
          /* ロックしたことのある月は今までどおり取り込んだ並びだけを予定の写しへ。登録に追従する月は、このタブで変えた分を登録へ */
          /* ロックしたことのある月: このタブで変えた並び・行の表示（取り込んだ並びを含む）を予定の写しへ重ねる（2026-12-16 反証レビュー）。
           * 作った時の控えが無い古いタブは今までどおり取り込んだ並びだけ */
          var lay = prevMeta.staffSnap ? self.lockedLayoutGuarded_(draftSched, prevMeta.staffSnap, draftYm).lay : null;
          var layOn = !!(prevMeta.staffSnap && lay && MP_ && MP_.hasLayout(lay));
          /* 登録に追従する月: 確定の時点でこのタブに見えている並び・帯・行の表示（窓を出している間に登録が同期で変わっても、今の登録に対して取り直す） */
          var tabCh2 = (prevMeta.staffSnap ? [] : self.confirmLayout_(draftSched, draftYm, 'draft:' + id)).filter(function (c) {
            return c.group || typeof c.shiftOrder === 'number' || c.hiddenDivisions;   /* 隠さない行の知らせだけの人は書かない */
          });
          if (tabCh2.length && !self.masterReady_('staff')) {
            self.confirmInfo('確定を中止しました', '職員の登録をまだ読み込めていないため、取り込んだ並び順を反映できません。予定は変わっていません。少し待ってから、もう一度押してください。');
            return;
          }
          /* 控えを作るのは予定に何か入っている時。区分行・メモ・必要数だけの予定も守る（2026-10-20 レビュー指摘：
             従来は通常のセルしか見ず、区分行だけの予定は控え無しで上書きしていた） */
          var hasPlan = false;
          for (var s in plan.cells) { if (hasAny(plan.cells[s])) { hasPlan = true; break; } }
          if (!hasPlan) {
            for (var s2 in (plan.subCells || {})) {
              for (var dv in (plan.subCells[s2] || {})) { if (hasAny(plan.subCells[s2][dv])) { hasPlan = true; break; } }
              if (hasPlan) break;
            }
          }
          if (!hasPlan) hasPlan = hasAny(plan.notes) || hasAny(plan.dailyNeeds) || hasAny(plan.monthNeeds);
          /* 控えを保存できなかったら予定を上書きしない（2026-10-20・控えが無いまま消える経路を閉じる） */
          if (hasPlan && !self.saveRestorePoint(plan)) {
            self.confirmInfo('確定を中止しました',
              '確定前の予定の控えを保存できなかったため、確定を中止しました。予定は変わっていません。');
            return;
          }
          var copy = JSON.parse(JSON.stringify(draftSched));
          copy.meta = { confirmedFrom: draft.label, confirmedAt: new Date().toISOString(), confirmedDraftId: id, directEdits: { v: 1, base: {} } };   /* ここから先の確定版の直しを記録する */
          if ((draftSched.meta && draftSched.meta.timeePastDone) || prevMeta.timeePastDone) copy.meta.timeePastDone = true;   /* 過ぎた日を合わせ済みの印は確定で消さない（2026-12-21） */
          if (prevMeta.staffSnap) {
            /* 予定が既にスナップショットを持つ(ロック経験済み)＝確定後も維持。ただし編集用タブで
             * 入力した新規職員(draft自身のstaffSnapにのみ居るid)を取り込み、確定後に行/時間/集計が
             * 消えてオーファン化するのを防ぐ（id和集合・予定の既存entry/上書きは優先保持）。 */
            var merged = prevMeta.staffSnap.slice();
            var ds = draftSched.meta && draftSched.meta.staffSnap;
            if (ds && ds.length) {
              var have = {}, mi, di;
              for (mi = 0; mi < merged.length; mi++) have[merged[mi].id] = true;
              for (di = 0; di < ds.length; di++) { if (!have[ds[di].id]) merged.push(JSON.parse(JSON.stringify(ds[di]))); }
            }
            copy.meta.staffSnap = merged;
          }
          /* 予定がスナップショットを持たない(未ロック)場合は付与しない＝予定はマスタ追従のまま
           * （draftで入れた新規職員もマスタに居るため予定で可視＝消失しない）。 */
          /* 「月を取り込む」で運んできた並び（2026-11-08）: ロックしたことのある月は予定の名簿の写しへ重ねる。
           * ロックしていない月は予定がマスタに追従するため、勤務表で並べ替えた時と同じく職員の登録へ反映する
           * （月を切り離さない＝あとの氏名・資格・退職の変更もこの月に効く）。 */
          if (layOn) {
            if (copy.meta.staffSnap) MP_.applyLayout(copy.meta.staffSnap, lay, self.monthStaffIds_(copy.meta.staffSnap, draftYm));
          }
          if (prevMeta.locked) copy.meta.locked = prevMeta.locked;
          if (prevMeta.lockedAt) copy.meta.lockedAt = prevMeta.lockedAt;
          var savedPlan = self.saveSched('plan', copy);
          if (!savedPlan) {
            self.confirmInfo('確定できませんでした', '予定を保存できませんでした（通信・編集モードを確かめてください）。予定は変わっていません。');
            return;
          }
          var layMsg = '';
          if (tabCh2.length) {
            if (self.masterReady_('staff')) {
              /* 同じ職員の物をその場で書き換える（ほかの画面が持つ参照を切らない）。書くのは並び・帯・行の表示の3つだけ */
              tabCh2.forEach(function (c) {
                for (var q = 0; q < self.staff.length; q++) {
                  var o2 = self.staff[q];
                  if (!o2 || o2.id !== c.id) continue;
                  if (c.group) o2.group = c.group;
                  if (typeof c.shiftOrder === 'number') o2.shiftOrder = c.shiftOrder;
                  if (c.hiddenDivisions) o2.hiddenDivisions = c.hiddenDivisions.slice();
                  if (c.hiddenRowsBefore) o2.hiddenRowsBefore = c.hiddenRowsBefore.slice();
                  break;
                }
              });
              self.saveStaff();
              layMsg = '\nこの編集用で変えた並び順・行の表示／非表示を、職員の登録に反映しました（ロックしていないほかの月の表示も同じになります）。';
              /* 確定した後のこのタブは、基準を今の登録にそろえる（同じタブをあとでもう一度確定しても、登録で動かした並びを書き戻さない） */
              var ds2 = self.getSched('draft:' + id);
              if (ds2 && self.rebaseSnapOf_(ds2)) self.saveSched('draft:' + id, ds2);
            } else {
              layMsg = '\n並び順・行の表示／非表示は、職員の登録を読み込めなかったため反映していません（勤務表で並べ替えてください）。';
            }
          }
          self.gotoLayer('plan');
          self.confirmInfo('確定しました',
            '予定（確定版）を「' + draft.label + '」の内容で更新しました。\n確定日時: ' + fmtDateTime(copy.meta.confirmedAt) + layMsg);
        });
    },

    /* ── 計算 ── */
    recompute: function () {
      this.results = {};
      var warn = 0;
      var roster = this.monthStaff();   /* 当月名簿（凍結ありならスナップショット）で集計＝過去はマスタ変更に非追従 */
      for (var i = 0; i < roster.length; i++) {
        var st = roster[i];
        if (!this.isVisibleInMonth(st, this.ym)) continue;
        var res = this.computeFor(st, this.sched);
        /* 連勤違反マーク（判定ルールは AG.resolveConsRule が正＝マスタ現在値優先＋個人設定ありは非表示） */
        var consRule = AG.resolveConsRule(this.masterStaffById_(st.id), st);
        if (!consRule.suppress) {
          var run = 0;
          for (var d = 1; d <= this.days; d++) {
            var v = (this.sched.cells[st.id] || {})[String(d)] || '';
            if (this.isWorkForCons(v)) {
              run++;
              if (run > consRule.maxC) { res.perDay[d].consViol = true; warn++; }
            } else run = 0;
          }
        }
        warn += res.warnings.length;
        this.results[st.id] = res;
      }
      /* 早番・遅番・夜勤の人数（残の行・不足コマ）と、上の指標の帯（常勤換算（様式1）・行政報告の割合）は、
       * 氏名が「派遣」だけの仮の行を数えない（自動作成・行政提出の表と同じ数え方・代表者の決定 2026-12-21・反証レビュー） */
      var GP = window.ShiftGrid;
      var metricRoster = (GP && GP.isPlaceholderStaff) ? roster.filter(function (s) { return !GP.isPlaceholderStaff(s); }) : roster;
      this.counts = AG.countCats(metricRoster, this.results, this.days);
      this.metrics = AG.computeMetrics(metricRoster, this.results, this.settings);
      this.warnCount = warn;
    },

    /* optDays: 表示中でない月を数える時のその月の日数（特定事業所加算の人の要件・2026-10-16）。省略時は表示中の月 */
    computeFor: function (st, sched, optDays) {
      /* タイミー枠の人数の数字（2026-12-04 本人指示）は勤務の記号ではない＝勤務時間0。空のマスとして渡し、
       * 「解釈できない記号」の警告を出さない（写しを作って渡す・sched は書き換えない。timecalc は変えない） */
      var tOn = !!(AG && AG.isTimeeStaff && AG.timeeCount && AG.timeeCountsRow && AG.isTimeeStaff(st));
      var tMask = function (c, division, isMain) {
        if (!tOn || !AG.timeeCountsRow(st, division, isMain)) return c;   /* 人数として数える行だけ（ほかの行の数字は今までどおり警告） */
        var o = {};
        for (var k in c) { if (AG.timeeCount(c[k]) === null) o[k] = c[k]; }
        return o;
      };
      var rows = [{ division: st.mainDivision || '施設', cells: tMask(sched.cells[st.id] || {}, st.mainDivision || '施設', true), isMain: true }];
      var subs = sched.subCells[st.id] || {};
      var mainDv = st.mainDivision || '施設';
      var phRow = !!(window.ShiftGrid && window.ShiftGrid.isPlaceholderStaff && window.ShiftGrid.isPlaceholderStaff(st));
      for (var dv in subs) {
        /* 氏名が「派遣」だけの仮の行: 主区分と同じ名前の応援の行は画面に出ない（主区分を変える前に入れた値が残った物）＝日数・時間に数えない。
         * 画面では空なのに出勤日数・時間が出ていた（2026-12-21 本人指摘）。氏名のある方の同じ形の値は、実際の勤務のことがあるので今までどおり数える（反証レビュー） */
        if (phRow && dv === mainDv) continue;
        rows.push({ division: dv, cells: tMask(subs[dv], dv, false), isMain: false });
      }
      var isNight = st.group === 'night' || (st.rules && st.rules.nightDedicated);
      /* 特例休憩2h職員(rules.break2h)は出勤日ごと2時間休憩 → 通常休憩を2hに上書きした設定で計算。
       * 夜勤休憩(nightBreakH)は不変。settingsは複製して他職員に波及させない。 */
      var settings = this.settings;
      if (isBreak2hStaff_(st)) {
        settings = {};
        for (var sk in this.settings) settings[sk] = this.settings[sk];
        settings.breakH = 2;
      }
      /* 早番に数える開始時刻の上限は運用ルール＝マスタ現在値を優先（確定月の凍結名簿でも直せば反映・resolveConsRule と同じ考え方） */
      var ruleSrc = this.masterStaffById_(st.id) || st;
      return TC.computeStaffMonth({
        days: optDays || this.days, rows: rows, symbols: this.symbols,
        settings: settings, nightSplit: st.nightSplit || null,
        offDayMultiplier: isNight ? 2 : 1,
        earlyStartMax: Sym.earlyStartMaxOf(ruleSrc)
      });
    },

    /* 記号の時間の1行（2026-12-04 本人指示）: 画面の #symTimes（シフト表のビューの中・表の箱の直上）と、A3横の印刷の題の右の
     * #printSymTimes に同じ文（grid.js の SYM_TIMES_LINE）を入れる。印刷の方はシフト表のビューの時だけ出す（行政提出・希望休では出さない）。
     * A3縦2分割は表の題の行の中に grid.js が出す */
    syncSymTimes_: function () {
      var line = (Grid && Grid.SYM_TIMES_LINE) || '';
      var a = document.getElementById('symTimes');
      if (a && a.textContent !== line) a.textContent = line;
      var b = document.getElementById('printSymTimes');
      if (b) {
        if (b.textContent !== line) b.textContent = line;
        b.hidden = this.view !== 'grid';
      }
    },

    isWorkForCons: function (v) {
      if (!v) return false;
      var p = Sym.parseCell(v, this.symbols);
      for (var x = 0; x < p.parts.length; x++) {
        if (p.parts[x].kind === 'work' || p.parts[x].kind === 'nightIn') return true;
      }
      return false;
    },

    rerender: function () {
      this._followMemo = null;   /* 編集用タブの名簿は描き直すたびに組み立て直す（写し・登録の書き換えを拾う） */
      try { this.syncTimeeAuto_(); } catch (e) {}   /* タイミー介・看の数を今の人員に合わせる（2026-12-10 本人指示） */
      this.recompute();
      if (this.view === 'grid') {
        Grid.render(this.gridCtx());
      } else if (this.view === 'requests') {
        window.ShiftRequests.render();
      } else if (this.view === 'official') {
        window.ShiftOfficial.render();
      }
      this.updateLayerHint();
      this.updateEmptyGuide();
      document.getElementById('printTitle').textContent =
        this.year + '年' + this.month + '月 勤務表（' + this.layerLabel(this.layer) + '）';
      try { this.syncSymTimes_(); } catch (e) {}   /* 表の箱の高さを測る前に入れる（1行の分を箱の上端に含めて測る） */
      try { this.updateHiddenStaffBtn_(); } catch (e) {}
      try { this.applyFitScreen(); } catch (e) {}
      try { this.fitGridBox(); } catch (e) {}
      try { this.applyDayPin(); } catch (e) {}
    },

    /* 非表示職員（2026-12-02 本人指示）: マスタでこの月に出る人（状態で判断）を、表示中の表に出ているかと理由つきで並べる。
     * 出ない理由: 行（施設・訪問・通所）がすべて非表示・この表では退職/休職のまま・グループが不明・この表の名簿に居ない（編集用タブの時だけ） */
    staffShownList_: function () {
      var out = [], roster = this.monthStaff() || [], byId = {}, i;
      var isMasterRoster = roster === this.staff, inDraft = !!this.draftSnap();
      for (i = 0; i < roster.length; i++) if (roster[i] && roster[i].id) byId[roster[i].id] = roster[i];
      for (i = 0; i < this.staff.length; i++) {
        var m = this.staff[i];
        if (!m || !m.id || !this.isVisibleInMonth(m, this.ym) || !validGroup_(m.group)) continue;
        var e = byId[m.id], why = '';
        if (!e) { if (isMasterRoster || !inDraft) continue; why = 'この表の名簿に居ない'; }
        else if (!this.isVisibleInMonth(e, this.ym)) why = 'この表では退職・休職のまま';
        else if (!validGroup_(e.group)) why = 'この表のグループが不明';
        else if (allRowsHidden_(e)) why = '行がすべて非表示';
        out.push({ id: m.id, name: (e && e.name) || m.name, group: (e && validGroup_(e.group)) ? e.group : m.group, shown: !why, why: why });
      }
      return out;
    },
    /* 今までの呼び名（試験・ほかの呼び出し用）: 出ていない人だけ */
    absentStaff_: function () {
      return this.staffShownList_().filter(function (a) { return !a.shown; });
    },
    /* 窓で変えてよい月か: 今月以降でロックしていない月だけ（過去の月はマスタを書くとほかの月にも効く・凍結した名簿を変えない・反証レビュー 2026-12-02） */
    hiddenStaffEditable_: function () {
      var now = new Date(), curYm = now.getFullYear() + '-' + (now.getMonth() < 9 ? '0' : '') + (now.getMonth() + 1);
      return !!this.ym && this.ym >= curYm && !this.isLockedNow();
    },
    updateHiddenStaffBtn_: function () {
      var b = document.getElementById('btnHiddenStaff');
      if (!b) return;
      /* 赤くして人数を出すのは、今月以降でロックしていない月だけ（過去・確定した月で鳴り続けない） */
      var n = (this.view === 'grid' && this.hiddenStaffEditable_()) ? this.absentStaff_().length : 0;
      b.classList.toggle('has', n > 0);
      b.textContent = n > 0 ? '👤 非表示職員 ' + n : '👤 非表示職員';
      b.setAttribute('aria-label', n > 0 ? '非表示職員 ' + n + '名（押すと表示・非表示を変えます）' : '非表示職員（いません）');
      var dlg = document.getElementById('dlgHiddenStaff');
      if (dlg && dlg.open) this.renderHiddenStaff_();
    },
    openHiddenStaff_: function () {
      var dlg = document.getElementById('dlgHiddenStaff');
      if (!dlg) return;
      this.renderHiddenStaff_();
      try { if (!dlg.open) dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
    },
    renderHiddenStaff_: function (focusSid) {
      var list = this.staffShownList_(), note = document.getElementById('hsNote'), box = document.getElementById('hsList');
      if (!box) return;
      var locked = this.isLockedNow(), past = !locked && !this.hiddenStaffEditable_();
      var canEdit = !!Store.editMode && !locked && !past && this.monthReady_(this.ym, this.layer);
      var hidden = list.filter(function (a) { return !a.shown; }), shown = list.filter(function (a) { return a.shown; });
      if (note) note.textContent = this.layerLabel(this.layer) + '（' + this.ym + '）の表で、チェックを入れた人を表に出します。' +
        (locked ? 'ロック中は変えられません（ロックを外すと変えられます）。' : past ? '過去の月は変えられません（見るだけです）。' : !Store.editMode ? '閲覧モードでは変えられません（編集モードで変えられます）。' : '外すとその人の行をすべて非表示にします（シフトの中身は消えません）。');
      var GL = { night: '夜勤専従', visit: '施設訪問職員', day: 'デイサービス' };
      var row = function (a) {
        return '<div class="hsrow' + (a.shown ? '' : ' off') + '"><span class="hsname">' + ShiftEsc.esc(a.name) +
          ' <span class="muted" style="font-weight:400;font-size:0.8125rem">' + ShiftEsc.esc(GL[a.group] || '') + '</span>' +
          (a.why ? '<br><span class="hswhy">' + ShiftEsc.esc(a.why) + '</span>' : '') + '</span>' +
          '<label class="hstog"><input type="checkbox" data-sid="' + ShiftEsc.esc(a.id) + '"' + (a.shown ? ' checked' : '') + (canEdit ? '' : ' disabled') + '> 表に出す</label></div>';
      };
      var h = '<div class="hssec">表に出ていない職員（' + hidden.length + '名）</div>';
      h += hidden.length ? hidden.map(row).join('') : '<div class="hsrow"><span class="muted">いません</span></div>';
      h += '<div class="hssec">表に出ている職員（' + shown.length + '名）</div>' + shown.map(row).join('');
      box.innerHTML = h;
      /* 描き直した後も、押したチェックに焦点を戻す（焦点が外れると、窓の後ろの表のキー操作が効いてしまう） */
      var fe = focusSid ? box.querySelector('input[data-sid="' + ShiftIds.cssAttr(focusSid) + '"]') : null;
      if (!fe) fe = document.getElementById('hsClose');
      try { if (fe) fe.focus(); } catch (e) {}
    },
    /* 1人の表示・非表示を変える。書くのはこの表の名簿（編集用タブ・ロックしたことのある月は写し、それ以外はマスタ）だけ。
     * 出す: 名簿に居なければマスタから足す／退職・休職のままなら状態をマスタに合わせる／行がすべて非表示なら主区分の行を出す
     * 隠す: 行（施設・訪問・通所）をすべて非表示にする（セルは消さない） */
    setStaffShown_: function (sid, on) {
      if (this.leaseGuard() || this.lockGuard()) return false;
      if (!this.hiddenStaffEditable_()) { this.toast('過去の月は変えられません'); return false; }
      if (!this.monthReady_(this.ym, this.layer)) { this.notReadyToast_(); return false; }
      var m = this.masterStaffById_(sid);
      if (!m) return false;
      var ALL = ['施設', '訪問', '通所'];
      /* 隠す前の行の表示を控え、出す時に戻す（隠す→出すで、出していた通所などの行が消えたままにならない・反証レビュー 2026-12-02） */
      var showRows = function (ent) {
        if (!allRowsHidden_(ent)) return;
        var prev = Array.isArray(ent.hiddenRowsBefore) ? ent.hiddenRowsBefore.filter(function (dv) { return ALL.indexOf(dv) >= 0; }) : null;
        delete ent.hiddenRowsBefore;
        if (prev && prev.length < 3) { ent.hiddenDivisions = prev; return; }
        var emd = ent.mainDivision || m.mainDivision || '施設';
        ent.hiddenDivisions = (ent.hiddenDivisions || []).filter(function (dv) { return dv !== emd; });
      };
      var hideRows = function (ent) {
        if (allRowsHidden_(ent)) return;
        ent.hiddenRowsBefore = (ent.hiddenDivisions || []).slice();
        ent.hiddenDivisions = ALL.slice();
      };
      if (this.usingSnapshot()) {
        /* 保存できなかった時に元へ戻す（写しと基準の両方を、そろえる前の組で控える） */
        var h0 = this.snapHost(), m0 = h0.sched.meta || {};
        var keep = JSON.stringify(m0.staffSnap || null), keepBase = JSON.stringify(m0.layoutBase || null);
        this.rebaseFollowSnap_();
        var h = this.snapHost(), snap = h.sched.meta && h.sched.meta.staffSnap;
        if (!snap) return false;
        var e = null, i;
        for (i = 0; i < snap.length; i++) if (snap[i] && snap[i].id === sid) { e = snap[i]; break; }
        if (on) {
          if (!e) { e = JSON.parse(JSON.stringify(m)); snap.push(e); }
          if (!this.isVisibleInMonth(e, this.ym)) { e.status = m.status; e.retireMonth = m.retireMonth; e.active = m.active; }
          if (!validGroup_(e.group)) e.group = m.group;
          showRows(e);
        } else {
          if (!e) return false;
          hideRows(e);
        }
        if (this.saveSched(h.layer, h.sched) !== true) {
          h.sched.meta.staffSnap = JSON.parse(keep);
          var kb = JSON.parse(keepBase); if (kb) h.sched.meta.layoutBase = kb; else delete h.sched.meta.layoutBase;
          this.refreshMonthMeta(); this.rerender();
          return false;
        }
        this.refreshMonthMeta();
      } else {
        if (!this.masterReady_('staff')) return false;   /* 保存できない時は書き換えない（端末に未保存の値を残さない） */
        if (on) showRows(m); else hideRows(m);
        this.saveStaff();
      }
      this.rerender();
      return true;
    },
    /* 表の箱を画面の中に収め、見出しの行の止まる位置を実際の行の高さにそろえる（2026-11-30 本人指示）。
     * 箱の高さ＝画面の高さ − 箱の上端（ページの先頭から・上のバーが2段・3段に折り返しても測り直す）− 下の余白 8px。
     * 狭すぎる画面でも 240px は残す。全体表示・印刷の見積もりの間は触らない（そちらは max-height を外している）。
     * 書くのは CSS の変数だけ＝保存・通信・印刷は変えない。 */
    fitGridBox: function () {
      var wrap = document.getElementById('gridWrap');
      if (!wrap) return;
      var bc = document.body.classList;
      var table = wrap.querySelector('table.sheet');
      if (table && !bc.contains('fitscreen')) {
        var rows = table.querySelectorAll(':scope > thead > tr');
        if (rows.length >= 3) {
          var zr = this.gridZoomFactors_(wrap).r;   /* 表の倍率（2026-12-02）: 測った高さを表の中の長さへ直す */
          var h1 = rows[0].getBoundingClientRect().height / zr, h2 = rows[1].getBoundingClientRect().height / zr;
          if (h1 > 0 && h2 > 0) {
            table.style.setProperty('--hrow2', h1 + 'px');
            table.style.setProperty('--hrow3', (h1 + h2) + 'px');
          }
        }
      }
      if (bc.contains('fitscreen') || bc.contains('printsim') || wrap.offsetParent === null) return;
      var top = wrap.getBoundingClientRect().top + (window.pageYOffset || 0);
      var vh = window.innerHeight, zf = this.gridZoomFactors_(wrap).z;
      /* 触れる画面でページを指で拡大している間は、拡大で変わらない画面の高さ（clientHeight）で測る（2026-12-16・iPhone の Safari は innerHeight が見えている範囲だけになるため）。パソコンは今までどおり */
      if (this._touchZoom) {
        try { var vs = window.visualViewport && window.visualViewport.scale; var ch = document.documentElement.clientHeight; if (vs > 1.01 && ch > 0) vh = ch; } catch (e) {}
      }
      var avail = Math.floor((vh - top - 8) / zf);   /* 箱の高さは箱の倍率で伸び縮みする */
      if (!(avail > 0) || !isFinite(avail)) return;
      /* 下限 240px は画面の上の長さ。触れる画面で大きく広げた時に、箱が画面より高くならないよう倍率で割る（パソコンは今までどおり） */
      var floor = this._touchZoom ? Math.ceil(240 / Math.max(1, zf)) : 240;
      document.documentElement.style.setProperty('--grid-max-h', Math.max(avail, floor) + 'px');
    },
    /* 上の帯を畳む・開く（2026-12-16 本人指示）。ボタンが出るのは指で触る端末（iPhone・iPad＝pointer: coarse）だけで、
     * 畳んだ時の見た目は styles.css の body.barmin だけが決める（帯の部品の位置・結線・表示の切り替えには触れない）。
     * 端末に残すのは真偽だけ（Store.setLocal('barMin')・画面の状態）。残していない時は、指で触る端末なら畳んで始める。
     * 読んだ値は true/false の時だけ使い、ほかの値は無かったものとして扱う（再読み込みで畳んだ・開いたが戻らないようにする） */
    bindBarMin_: function () {
      var self = this, btn = document.getElementById('btnBarMin');
      if (!btn) return;
      function coarse() {
        try { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch (e) { return false; }
      }
      function apply(on) {
        document.body.classList.toggle('barmin', on);
        btn.textContent = on ? '▼ 操作' : '▲ 畳む';
        btn.setAttribute('aria-expanded', on ? 'false' : 'true');
        btn.setAttribute('aria-label', on ? '上の帯の操作を開く' : '上の帯を畳む');
        btn.title = on ? '畳んだ上の帯を開いて、すべての操作を出す' : '上の帯を畳んで、シフト表を広く見る';
        if (document.body.classList.contains('fitscreen')) { try { self.applyFitScreen(); } catch (e) {} }
      }
      /* 畳んでいる間に「✎ 編集」「🔒 ロック」を案内する知らせを出す時は、先に帯を開いて案内した部品を見せる（端末には残さない＝次に開いた時は畳んだまま） */
      self.openBarForHint_ = function () { if (document.body.classList.contains('barmin') && coarse()) apply(false); };
      var saved = null;
      try { saved = Store.getLocal('barMin', null); } catch (e) { saved = null; }
      apply((saved === true || saved === false) ? saved : coarse());
      btn.addEventListener('click', function () {
        var on = !document.body.classList.contains('barmin');
        apply(on);
        try { Store.setLocal('barMin', on); } catch (e) {}
      });
    },
    /* 上のバー・知らせの帯の高さが変わった時（折り返し・帯の出入り）と画面の大きさが変わった時に測り直す。1コマに1回だけ */
    watchGridBox_: function () {
      var self = this, pending = false;
      function later() {
        if (pending) return; pending = true;
        var raf = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
        raf(function () {
          pending = false;
          try { self.fitGridBox(); } catch (e) {}
          try { self.applyDayPin(); } catch (e) {}   /* 全画面の出入り・窓の大きさ・上のバーの折り返しで測り直す（デイ固定） */
        });
      }
      window.addEventListener('resize', later);
      /* 字の読み込みが遅れて行の高さが変わった時も測り直す（デイ固定の止める位置） */
      try { if (document.fonts && document.fonts.ready) document.fonts.ready.then(later, function () {}); } catch (e) {}
      /* シフト表の画面でのホイールの扱い（反証レビュー 2026-11-30 の指摘3件を反映）。
       * 画面全体が動くと表の箱ごと上のバーの裏へ潜り、日付・曜日の帯が隠れていたため、向きごとに順番を決める。
       * - 下向き: 表の箱の上端が見えていて、表にまだ送る余地がある間は、表より上（上のバー・ロック中や知らせの帯・
       *   予定/実績のタブの帯）で回しても表を送る。表を送り切ったら今までどおり画面全体が動き、下の集計へ行ける
       * - 上向き: 箱の上端が上のバーの裏に潜っている時は、先に画面全体を戻す（箱と帯を見える所へ戻してから、表を上へ送る）
       * Ctrl・Cmd（拡大）・Shift（横）・横向き・全体表示・シフト表以外の画面・上に重なる窓の中では何もしない。 */
      var SCOPE = '#toolbar, #lockBanner, #staleBanner, #lockBanner2, #layerBar, #view-grid';
      var SKIP = '#palette, #overlay, #drawer, dialog';
      document.addEventListener('wheel', function (e) {
        try {
          if (e.ctrlKey || e.metaKey || e.shiftKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
          if (self.view !== 'grid' || document.body.classList.contains('fitscreen')) return;
          var t = e.target;
          if (!t || !t.closest || t.closest(SKIP) || !t.closest(SCOPE)) return;
          var wrap = document.getElementById('gridWrap');
          if (!wrap) return;
          var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
          var dy = e.deltaY * unit;
          /* 箱の上端が上のバーの裏に潜っているか（画面全体の位置そのものではなく、見え方で決める。
           * 帯の出入りでブラウザが画面全体を数 px ずらすことがあるため） */
          var tb = document.getElementById('toolbar');
          var barBottom = tb ? tb.getBoundingClientRect().bottom : 0;
          var hidden = wrap.getBoundingClientRect().top < barBottom - 1;
          if (dy < 0) {
            if (hidden && (window.pageYOffset || 0) > 0) { window.scrollBy(0, dy); e.preventDefault(); }
            return;
          }
          if (hidden) return;
          if (wrap.scrollHeight - wrap.clientHeight - wrap.scrollTop < 1) return;
          if (wrap.contains(t)) return;   /* 表の中はブラウザがそのまま表を送る */
          wrap.scrollTop += dy / self.gridZoomFactors_(wrap).z;   /* 表の倍率を変えていても、見た目で同じ量だけ送る（2026-12-02） */
          e.preventDefault();
        } catch (err) {}
      }, { passive: false });
      if (typeof ResizeObserver === 'function') {
        try {
          var ro = new ResizeObserver(later);
          ['toolbar', 'lockBanner', 'staleBanner', 'lockBanner2', 'layerBar', 'printTitle', 'emptyGuide', 'symTimes'].forEach(function (id) {
            var el = document.getElementById(id); if (el) ro.observe(el);
          });
        } catch (e) {}
      }
      later();
    },

    /* 全体表示（1画面に収める）: シフト表をビューポートに収まる縮小率で transform。
     * 俯瞰用のためsticky列/ヘッダはCSSで解除。OFF時はtransformを外す。 */
    applyFitScreen: function () {
      var table = document.querySelector('#gridWrap table.sheet');
      if (!table) return;
      if (!document.body.classList.contains('fitscreen')) { table.style.transform = ''; return; }
      var wrap = document.getElementById('gridWrap');
      this.undoDayPinBox_(table);   /* デイ固定の送れる箱（2026-12-21）に移した行を戻してから測る（箱のままだと表が低く測れ、縮み方が変わる） */
      table.style.transform = 'scale(1)';                 /* 実寸測定のため一旦リセット */
      var tableW = table.scrollWidth, tableH = table.scrollHeight;
      var rect = wrap.getBoundingClientRect();
      var availW = window.innerWidth - rect.left - 8;
      var availH = window.innerHeight - rect.top - 8;
      if (tableW <= 0 || tableH <= 0 || availW <= 0 || availH <= 0) return;
      var scale = Math.min(availW / tableW, availH / tableH, 1);
      if (!(scale > 0)) scale = 1;
      table.style.transform = 'scale(' + scale + ')';
      wrap.style.height = (tableH * scale + 2) + 'px';     /* 縮小後の高さに合わせて余白を詰める */
    },
    setFitScreen: function (on) {
      document.body.classList.toggle('fitscreen', on);
      var btn = document.getElementById('btnFit');
      if (btn) { btn.classList.toggle('on', on); btn.textContent = on ? '🔍 通常表示' : '🔍 全体表示'; }
      if (!on) { var w = document.getElementById('gridWrap'); if (w) w.style.height = ''; }
      try { Store.setLocal('fitscreen', on); } catch (e) {}
      this.applyFitScreen();
      try { this.fitGridBox(); } catch (e) {}
      try { this.applyDayPin(); } catch (e) {}
      try { this.updateZoomUI_(); } catch (e) {}
    },

    /* デイ固定（2026-12-02 本人指示）: デイサービスの区画（日付・曜日の再掲2行・デイの帯・デイの職員・人数の3行）を
     * 表の箱の下に止め、上の施設・訪問の行だけを送る。入り切りはこの端末に真偽だけを残す（画面の状態だけ）。 */
    setDayPin: function (on) {
      on = on === true;
      document.body.classList.toggle('daypin', on);
      try { Store.setLocal('daypin', on); } catch (e) {}
      try { this.applyDayPin(); } catch (e) {}
    },
    /* 表の拡大・縮小（2026-12-02 本人指示）: シフト表の箱（#gridWrap）にだけ倍率を当てる。上のバー・ほかの画面・印刷は変えない。
     * MacBook の2本指のつまみ（Chrome は Ctrl つきのホイール・Safari は gesture の出来事）と、上のバーの －・％・＋ で変える。
     * 倍率はこの端末に数だけを残す（gridZoom・画面の状態）。全体表示・印刷の見積もりの間は CSS が倍率を外す。 */
    /* 下限は 20%（2026-12-16 本人指示「つまみでさらに縮小できるように」。40% では1か月の表全体を1画面で見渡せなかった） */
    GRID_ZOOM_MIN: 0.2,
    GRID_ZOOM_MAX: 1.6,
    /* z＝箱の倍率（画面の長さ÷箱の中の長さ）。r＝getBoundingClientRect が返す長さの倍率
     * （Chrome 128 以降は倍率を掛けた見た目の長さ＝z、倍率を掛けないブラウザでは 1）。測って決める */
    gridZoomFactors_: function (wrap) {
      var z = 1, r = 1;
      try {
        wrap = wrap || document.getElementById('gridWrap');
        if (wrap) {
          z = parseFloat(getComputedStyle(wrap).zoom) || 1;
          var ow = wrap.offsetWidth, rw = wrap.getBoundingClientRect().width;
          if (ow > 0 && rw > 0) r = rw / ow;
        }
      } catch (e) {}
      if (!(z > 0) || !isFinite(z)) z = 1;
      if (!(r > 0) || !isFinite(r)) r = 1;
      return { z: z, r: r };
    },
    gridZoom_: function () { var z = this._gridZoom; return (typeof z === 'number' && z > 0) ? z : 1; },
    /* 倍率を z にする。ax・ay（画面の位置）を渡すと、その下に見えている所が動かないように表を送る */
    setGridZoom: function (z, ax, ay) {
      z = +z;
      if (!isFinite(z) || !(z > 0)) z = 1;
      z = Math.round(Math.min(this.GRID_ZOOM_MAX, Math.max(this.GRID_ZOOM_MIN, z)) * 100) / 100;
      var wrap = document.getElementById('gridWrap');
      var old = this.gridZoomFactors_(wrap).z, anchor = null;
      if (wrap && typeof ax === 'number' && typeof ay === 'number') {
        var rc = wrap.getBoundingClientRect();
        var ox = Math.max(0, ax - rc.left), oy = Math.max(0, ay - rc.top);
        anchor = { ox: ox, oy: oy, x: wrap.scrollLeft + ox / old, y: wrap.scrollTop + oy / old };
      }
      this._gridZoom = z;
      document.documentElement.style.setProperty('--grid-zoom', String(z));
      this.updateZoomUI_();
      try { this.fitGridBox(); } catch (e) {}
      if (wrap && anchor) {
        var nz = this.gridZoomFactors_(wrap).z;
        wrap.scrollLeft = Math.max(0, anchor.x - anchor.ox / nz);
        wrap.scrollTop = Math.max(0, anchor.y - anchor.oy / nz);
      }
      try { this.applyDayPin(); } catch (e) {}
      var self = this;
      clearTimeout(this._gridZoomSaveT);
      this._gridZoomSaveT = setTimeout(function () { try { Store.setLocal('gridZoom', self.gridZoom_()); } catch (e) {} }, 400);
    },
    updateZoomUI_: function () {
      var fit = document.body.classList.contains('fitscreen');
      var z = this.gridZoom_();
      var r = document.getElementById('btnZoomReset'), o = document.getElementById('btnZoomOut'), n = document.getElementById('btnZoomIn');
      if (r) {
        r.textContent = Math.round(z * 100) + '%';
        r.title = fit ? '全体表示の間は表の大きさを変えません（通常表示に戻すと使えます）' : '表の大きさを100%に戻す';
        r.disabled = fit;
      }
      if (o) o.disabled = fit || z <= this.GRID_ZOOM_MIN;
      if (n) n.disabled = fit || z >= this.GRID_ZOOM_MAX;
    },
    /* つまむ操作を表の倍率に使う所か（シフト表の画面・全体表示でない・上に重なる窓の中でない） */
    zoomTarget_: function (t) {
      if (this.view !== 'grid') return false;
      var bc = document.body.classList;
      if (bc.contains('fitscreen') || bc.contains('printsim')) return false;
      if (!t || !t.closest) return false;
      if (t.closest('#palette, #overlay, #drawer, dialog')) return false;
      return true;
    },
    bindGridZoom_: function () {
      var self = this;
      var touch = navigator.maxTouchPoints > 0 || ('ontouchstart' in window);
      /* 触れる画面では表の上のつまみがページの拡大の代わりになるため、広げる上限を 300% にする（パソコンは 160% のまま） */
      if (touch) { this.GRID_ZOOM_MAX = 3; this._touchZoom = true; }
      var bOut = document.getElementById('btnZoomOut'), bIn = document.getElementById('btnZoomIn'), bR = document.getElementById('btnZoomReset');
      if (bOut) bOut.addEventListener('click', function () { self.setGridZoom(self.gridZoom_() / 1.1); });
      if (bIn) bIn.addEventListener('click', function () { self.setGridZoom(self.gridZoom_() * 1.1); });
      if (bR) bR.addEventListener('click', function () { self.setGridZoom(1); });
      var gz = 1;
      try { gz = Store.getLocal('gridZoom', 1); } catch (e) {}
      if (!(typeof gz === 'number' && isFinite(gz) && gz >= this.GRID_ZOOM_MIN && gz <= this.GRID_ZOOM_MAX)) gz = 1;   /* 知らない値は 100% */
      if (gz < 1) gz = 1;   /* 縮めた倍率は開き直した時に持ち越さない（トラックパッドのつまみで気づかず縮み、マスの字が小さいまま残った・2026-12-02 本人の報告）。大きくした倍率だけ残す */
      this._gridZoom = Math.round(gz * 100) / 100;
      document.documentElement.style.setProperty('--grid-zoom', String(this._gridZoom));
      this.updateZoomUI_();
      /* 触れる画面（iPhone・iPad など）: 表の箱の中を2本指でつまむと表の倍率を変える（2026-12-16 本人指示「iPhone でさらに縮小できるように」。
       * ブラウザのページの拡大に任せると、ページは画面の幅より小さくならず、縮小がそこで止まっていた）。
       * 1本指の送り・表の箱の外のつまみ（ページの拡大）は今までどおり */
      if (touch) this.bindTouchZoom_();
      /* つまむ操作のうちトラックパッド（Ctrl つきのホイール・gesture の出来事）は Mac（触れる画面の無い端末）だけ表の倍率にする。Windows の Ctrl＋ホイールは今までどおりブラウザに任せる */
      var mac = /Mac/i.test(navigator.platform || navigator.userAgent || '') && !(navigator.maxTouchPoints > 0);
      if (!mac) return;
      document.addEventListener('wheel', function (e) {
        try {
          if (!e.ctrlKey || e.metaKey || !self.zoomTarget_(e.target)) return;
          e.preventDefault();
          var unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
          var dy = Math.max(-60, Math.min(60, e.deltaY * unit));
          self.setGridZoom(self.gridZoom_() * Math.exp(-dy * 0.01), e.clientX, e.clientY);
        } catch (er) {}
      }, { passive: false });
      var g0 = null;
      document.addEventListener('gesturestart', function (e) {
        g0 = null;
        try { if (!self.zoomTarget_(e.target)) return; e.preventDefault(); g0 = self.gridZoom_(); } catch (er) {}
      }, { passive: false });
      document.addEventListener('gesturechange', function (e) {
        if (g0 === null) return;
        try { e.preventDefault(); if (e.scale > 0) self.setGridZoom(g0 * e.scale, e.clientX, e.clientY); } catch (er) {}
      }, { passive: false });
      document.addEventListener('gestureend', function (e) {
        if (g0 === null) return;
        try { e.preventDefault(); } catch (er) {}
        g0 = null;
      }, { passive: false });
    },

    /* 2本指のつまみ（触れる画面）: 指の間の長さの比で倍率を変え、2本の指の真ん中の下に見えている所を動かさない。
     * 描き直しは画面の描く間合い（requestAnimationFrame）に1回へまとめる。2本で触れている間だけページの拡大を止める（preventDefault） */
    bindTouchZoom_: function () {
      var self = this, p0 = null, raf = 0, want = null;
      var dist = function (t) { var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY; return Math.sqrt(dx * dx + dy * dy); };
      var inGrid = function (t) { return !!(t && t.closest && t.closest('#gridWrap')); };
      /* ページを指で拡大している間（入力欄に触れた時の自動の拡大を含む）は、表の上のつまみもページの拡大・縮小に任せる＝表の上でつまんでページを戻せる。
       * 印 html.su-pagezoom が付いている間は CSS の touch-action も外す */
      var pageZoomed = function () { try { var v = window.visualViewport; return !!(v && v.scale > 1.01); } catch (er) { return false; } };
      var markPZ = function () { try { document.documentElement.classList.toggle('su-pagezoom', pageZoomed()); } catch (er) {} };
      try { if (window.visualViewport) window.visualViewport.addEventListener('resize', markPZ); } catch (er) {}
      markPZ();
      var flush = function () {
        raf = 0;
        if (!want) return;
        var w = want; want = null;
        try { self.setGridZoom(w.z, w.x, w.y); } catch (er) {}
      };
      document.addEventListener('touchstart', function (e) {
        try {
          if (!e.touches || e.touches.length !== 2) { if (e.touches && e.touches.length > 2) p0 = null; return; }
          var a = e.touches[0].target, b = e.touches[1].target;
          var t = inGrid(a) ? a : (inGrid(b) ? b : null);   /* どちらかの指が表の上なら表の倍率（縮めた小さな表を広げる時に、もう1本が表の外に出やすい） */
          if (!t || !self.zoomTarget_(t) || pageZoomed() || e.cancelable === false) { p0 = null; return; }   /* 送っている最中など取り消せない時は取らない */
          var d = dist(e.touches);
          if (!(d > 0)) return;
          p0 = { d: d, z: self.gridZoom_() };
          e.preventDefault();
        } catch (er) { p0 = null; }
      }, { passive: false });
      document.addEventListener('touchmove', function (e) {
        if (!p0) return;
        try {
          if (!e.touches || e.touches.length !== 2) return;
          if (e.cancelable === false) return;
          e.preventDefault();
          var d = dist(e.touches);
          if (!(d > 0)) return;
          want = { z: p0.z * d / p0.d, x: (e.touches[0].clientX + e.touches[1].clientX) / 2, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 };
          if (!raf) { raf = -1; var id = (window.requestAnimationFrame || function (f) { return setTimeout(f, 16); })(flush); if (raf === -1) raf = id; }
        } catch (er) {}
      }, { passive: false });
      var end = function (e) {
        if (!p0) return;
        if (e.touches && e.touches.length >= 2) return;
        p0 = null;
        if (raf > 0) { try { (window.cancelAnimationFrame || clearTimeout)(raf); } catch (er) {} }
        raf = 0;
        flush();
      };
      document.addEventListener('touchend', end, { passive: true });
      document.addEventListener('touchcancel', end, { passive: true });
      /* iOS の Safari はつまみで gesture の出来事も出す。表の中のつまみではページの拡大を止める（倍率は touch の側で変える） */
      document.addEventListener('gesturestart', function (e) { try { if (p0) e.preventDefault(); } catch (er) {} }, { passive: false });
      document.addEventListener('gesturechange', function (e) { try { if (p0) e.preventDefault(); } catch (er) {} }, { passive: false });
    },
    /* 止める行と位置を、実際の行の高さから測って入れる（行の高さは分割勤務・字の大きさで変わるため決め打ちしない）。
     * - 止める位置 --dpb＝その行の下端から表の最後の行の下端までの高さ。名前のマス（rowspan）は、またがる最後の行の値
     * - 表の箱に、見出しの下で上の区画を送る場所（最低 DAYPIN_MIN_TOP px）が残る分だけを止める。入りきらない時は
     *   下の行から、職員ごとの切れ目で数え、入る分だけを止める。人数の欄も入らない時は止めない（ボタンの説明に理由を出す）
     * - 全体表示・印刷の見積もり・シフト表以外の画面・デイの職員がいない月は何もしない（印を外すだけ）
     * 書くのは行の class と CSS の変数だけ＝保存・通信・印刷は変えない。 */
    applyDayPin: function () {
      var DAYPIN_MIN_TOP = 104;   /* 上の区画を送る場所の下限＝職員の行およそ4行分（仮置き） */
      var bc = document.body.classList;
      var on = bc.contains('daypin');
      var btn = document.getElementById('btnDayPin');
      var wrap = document.getElementById('gridWrap');
      var table = wrap ? wrap.querySelector(':scope > table.sheet') : null;
      var TITLE = 'デイサービスの行と人数の欄を表の下に固定し、上の施設・訪問の行だけを送る／固定を外す';
      function setBtn(note) {
        if (!btn) return;
        btn.classList.toggle('on', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        btn.textContent = on ? '📌 デイ固定を外す' : '📌 デイ固定';
        btn.title = note ? (TITLE + '（' + note + '）') : TITLE;
      }
      if (table) {
        this.undoDayPinBox_(table);   /* 送れる箱（非表示行を表示の時だけ）に移した職員の行を元の場所へ戻す */
        var old = table.querySelectorAll('tr.dpin, td.dpinspan');
        for (var o = 0; o < old.length; o++) {
          old[o].classList.remove('dpin', 'dpinspan', 'dpin-cut');
          old[o].style.removeProperty('--dpb');
        }
      }
      if (!on) { setBtn(''); return; }
      if (bc.contains('fitscreen')) { setBtn('全体表示の間は固定しません。通常表示に戻すと固定します'); return; }
      if (bc.contains('printsim') || this.view !== 'grid' || !table || !wrap || wrap.offsetParent === null) { setBtn(''); return; }
      var head = table.querySelector(':scope > tbody > tr.grouphead[data-grp="day"]');
      if (!head) { setBtn('この月はデイサービスの職員がいないため、固定するものがありません'); return; }
      var start = head;
      while (start.previousElementSibling && start.previousElementSibling.classList.contains('rephead')) start = start.previousElementSibling;
      var rows = [];
      for (var r = start; r; r = r.nextElementSibling) rows.push(r);
      var zr = this.gridZoomFactors_(wrap).r;   /* 表の倍率（2026-12-02）: 測った位置を表の中の長さへ直す */
      var rects = rows.map(function (tr) { var b = tr.getBoundingClientRect(); return { top: b.top / zr, bottom: b.bottom / zr }; });
      var endB = rects[rects.length - 1].bottom;
      /* 職員ごとの切れ目: ほかの行の名前のマス（rowspan）にまたがられていない行だけを、止める区画の先頭にしてよい */
      var coveredTo = -1, canStart = [];
      for (var i = 0; i < rows.length; i++) {
        canStart.push(i > coveredTo);
        var cells = rows[i].children;
        for (var c = 0; c < cells.length; c++) {
          var span = cells[c].rowSpan || 1;
          if (span > 1) coveredTo = Math.max(coveredTo, i + span - 1);
        }
      }
      var thead = table.querySelector(':scope > thead');
      var headH = thead ? thead.getBoundingClientRect().height / zr : 0;
      var room = wrap.clientHeight - headH - DAYPIN_MIN_TOP;
      /* 表が箱に収まっていて送れない時は、どの行も元の位置のまま見える＝全部に印を付けてよい（説明も出さない） */
      if (wrap.scrollHeight - wrap.clientHeight < 1) room = Infinity;
      /* 非表示行を表示の時（2026-12-21 本人指示）: デイの区画が入りきらない時は、デイの職員の行を、固定した中の
       * 縦に送れる箱へ移して全員を見られるようにする。移した後の行で、下の今までの数え方をもう一度通す
       * （箱は高さの決まった1行になるので、今の止め方がそのまま使える）。非表示行を表示しない時は通らない＝今と同じ */
      var boxed = false;
      if (this.revealHidden === true && room !== Infinity && endB - rects[0].top > room) {
        boxed = this.makeDayPinBox_(table, head, rows, rects, room);
        if (boxed) {
          rows = [];
          for (var r2 = start; r2; r2 = r2.nextElementSibling) rows.push(r2);
          rects = rows.map(function (tr) { var b = tr.getBoundingClientRect(); return { top: b.top / zr, bottom: b.bottom / zr }; });
          endB = rects[rects.length - 1].bottom;
          coveredTo = -1; canStart = [];
          for (var i2 = 0; i2 < rows.length; i2++) {
            canStart.push(i2 > coveredTo);
            var cells2 = rows[i2].children;
            for (var c2 = 0; c2 < cells2.length; c2++) {
              var span2 = cells2[c2].rowSpan || 1;
              if (span2 > 1) coveredTo = Math.max(coveredTo, i2 + span2 - 1);
            }
          }
          if (wrap.scrollHeight - wrap.clientHeight < 1) room = Infinity;
        }
      }
      var k = -1;
      for (var j = 0; j < rows.length; j++) {
        if (canStart[j] && endB - rects[j].top <= room) { k = j; break; }
      }
      /* 人数の欄（デイの最後の行）すら入らない、または止める行が無い時は止めない */
      if (k < 0 || !(room > 0)) {
        if (boxed) this.undoDayPinBox_(table);
        setBtn('画面の高さが足りないため固定していません。窓を大きくするか全画面にすると固定します'); return;
      }
      for (var q = k; q < rows.length; q++) {
        rows[q].classList.add('dpin');
        if (q === k && k > 0) rows[q].classList.add('dpin-cut');
        rows[q].style.setProperty('--dpb', Math.max(0, endB - rects[q].bottom) + 'px');
        var cs = rows[q].children;
        for (var x = 0; x < cs.length; x++) {
          var sp = cs[x].rowSpan || 1;
          if (sp > 1) {
            var last = Math.min(q + sp - 1, rows.length - 1);
            cs[x].classList.add('dpinspan');
            cs[x].style.setProperty('--dpb', Math.max(0, endB - rects[last].bottom) + 'px');
          }
        }
      }
      if (boxed) {
        this.syncDayPinBoxX_();
        setBtn('デイの職員の行は、固定した中を上下に送ると全員を見られます');   /* 文は仮置き（2026-12-21） */
        return;
      }
      setBtn(k > 0 ? '画面の高さが足りないため、デイの下の ' + (rows.length - k) + ' 行だけを固定しています' : '');
    },
    /* デイ固定×非表示行を表示（2026-12-21 本人指示）: デイの職員の行（帯の次の行から人数の欄の手前まで）を、
     * 同じ表の中の1行（tr.dpin-host）の中の縦に送れる箱（.dpin-box）へ移す。行は写さずに移す
     * （表の操作は外の表に付けてあり、箱の中の出来事もそこへ届く＝クリック・なぞり・貼り付け・並べ替えはそのまま）。
     * 箱の高さは Grid.dayPinBoxPlan が決める。日付の再掲と帯まで入らない時は、それらを止めずに箱と人数の欄だけを止める。
     * 箱に職員1行も入らない時は何もしない（false）＝今までの止め方のまま。書くのは画面の DOM だけ＝保存・通信・印刷は変えない */
    makeDayPinBox_: function (table, head, rows, rects, room) {
      var hi = rows.indexOf(head);
      if (hi < 0) return false;
      var staffRows = [], sumRows = [], i;
      for (i = hi + 1; i < rows.length; i++) {
        if (rows[i].classList.contains('daysumrow')) break;
        staffRows.push(rows[i]);
      }
      for (; i < rows.length; i++) sumRows.push(rows[i]);
      if (!staffRows.length) return false;
      var first = hi + 1, last = hi + staffRows.length;
      var minRowH = Infinity;
      for (i = first; i <= last; i++) minRowH = Math.min(minRowH, rects[i].bottom - rects[i].top);
      var plan = Grid && Grid.dayPinBoxPlan ? Grid.dayPinBoxPlan({
        room: room,
        headH: rects[hi].bottom - rects[0].top,
        staffH: rects[last].bottom - rects[first].top,
        sumH: sumRows.length ? rects[rows.length - 1].bottom - rects[last].bottom : 0,
        minRowH: minRowH
      }) : null;
      if (!plan) return false;
      var colgroup = table.querySelector(':scope > colgroup');
      var ncol = colgroup ? colgroup.children.length : 0;
      if (!ncol) return false;
      var host = document.createElement('tr');
      host.className = 'dpin-host';
      var td = document.createElement('td');
      td.className = 'dpin-hostcell';
      td.colSpan = ncol;
      var box = document.createElement('div');
      box.className = 'dpin-box';
      box.style.height = plan.boxH + 'px';
      var inner = document.createElement('table');
      inner.className = 'dpin-inner';
      inner.style.width = table.style.width;
      inner.appendChild(colgroup.cloneNode(true));
      var tb = document.createElement('tbody');
      inner.appendChild(tb);
      box.appendChild(inner);
      td.appendChild(box);
      host.appendChild(td);
      staffRows[0].parentNode.insertBefore(host, staffRows[0]);
      for (i = 0; i < staffRows.length; i++) {
        staffRows[i].classList.add('dpin');   /* 固定した区画の中の行（区画をまたぐ選び方の守り pinHidesBetween が同じ区画と見る） */
        tb.appendChild(staffRows[i]);
      }
      var self = this;
      var top = this._dayPinBoxTop || 0;   /* 描き直し・測り直しの前に送っていた位置へ戻す（入力のたびに先頭へ戻さない） */
      if (top > 0) box.scrollTop = top;
      box.addEventListener('scroll', function () { self._dayPinBoxTop = box.scrollTop; }, { passive: true });
      var wrap = document.getElementById('gridWrap');
      if (wrap && !wrap._dpinXBound) {
        wrap._dpinXBound = true;
        wrap.addEventListener('scroll', function () { try { self.syncDayPinBoxX_(); } catch (e) {} }, { passive: true });
      }
      return true;
    },
    /* 箱は縦に送るため、氏名・区分の2列の横の止め（sticky）が箱に対して効き、表を横に送ると流れてしまう。
     * 表の横の送り量だけ2列をずらして、外の行の氏名と同じ位置に止めて見せる */
    syncDayPinBoxX_: function () {
      var wrap = document.getElementById('gridWrap');
      var box = wrap ? wrap.querySelector('.dpin-box') : null;
      if (box) box.style.setProperty('--dpsl', (wrap.scrollLeft || 0) + 'px');
    },
    /* 箱に移した行を元の場所（箱の行の位置）へ戻し、箱の行を外す。箱が無ければ何もしない */
    undoDayPinBox_: function (table) {
      var host = table ? table.querySelector('tr.dpin-host') : null;
      if (!host) return;
      var box = host.querySelector('.dpin-box');
      if (box) this._dayPinBoxTop = box.scrollTop;
      var tb = host.querySelector('table.dpin-inner > tbody');
      if (tb) { while (tb.firstElementChild) host.parentNode.insertBefore(tb.firstElementChild, host); }
      host.parentNode.removeChild(host);
    },

    /* 職員が空のときに開始ガイドを表示（空白画面で運用が止まらないように） */
    updateEmptyGuide: function () {
      var el = document.getElementById('emptyGuide');
      if (!el) return;
      var empty = !this.staff || this.staff.length === 0;
      el.style.display = (empty && this.view === 'grid') ? '' : 'none';
    },

    gridCtx: function () {
      var self = this;
      return {
        ym: this.ym, year: this.year, month: this.month, days: this.days,
        staff: this.monthStaff(), masterStaff: this.staff, symbols: this.symbols, settings: this.settings,
        sched: this.sched, requests: this.requests, holidays: this.holidays,
        results: this.results, counts: this.counts, metrics: this.metrics,
        warnCount: this.warnCount, revealHidden: this.revealHidden,
        /* ロック中・閲覧モードはグリッドの編集UI（パレット）を開かない（grid.js は無改変） */
        isLocked: this.isLockedNow() || !Store.editMode || !this.monthReady_(this.ym, this.layer),
        onLockedEdit: function () {
          if (!Store.editMode) { self.leaseGuard(); return; }
          /* 未取得の月は「ロック中」ではない。ロックを外せと案内しても外す操作が存在せず行き止まりになる。
           * 案内は leaseGuard の1本に寄せる＝以後この文言を直しても分岐しない。 */
          if (!self.monthReady_(self.ym, self.layer)) { self.leaseGuard(); return; }
          self.toast('🔒 ロック中です。編集するにはロックを外してください');
        },
        printTitle: this.year + '年' + this.month + '月 勤務表（' + this.layerLabel(this.layer) + '）',  /* 分割印刷の各ページ見出しに流用 */
        recentColors: Store.getLocal('recentColors', []),
        isVisible: function (st) { return self.isVisibleInMonth(st, self.ym); },
        onToggleDivision: function (sid, div, hide) { if (self.leaseGuard()) return; self.toggleHiddenDivision(sid, div, hide); },
        onCellsColor: function (cells, color) { if (self.leaseGuard()) return; self.colorCells(cells, color); },
        onCellsBold: function (cells) { if (self.leaseGuard()) return; self.boldCells(cells); },
        onCellsChange: function (cells, value) {
          if (self.leaseGuard()) return;
          /* 現場端末は複数のマスをまとめて消さない（1マスずつは消せる・2026-10-14） */
          if (value === '' && cells && self.fieldGuard('cells', cells.length)) return;
          self.changeCells(cells, value);
        },
        onDirectPattern: function (sids, value) { if (self.leaseGuard()) return; self.applyDirectPattern(sids, value); },
        onNotice: function (msg) { self.toast(msg); },
        onPaste: function (changes) {
          if (self.leaseGuard()) return;
          /* 貼り付けで空のマスを2つ以上作る＝まとめて消す。現場端末では止める（2026-10-14） */
          var blanks = 0;
          for (var bi = 0; bi < (changes || []).length; bi++) if (String(changes[bi] && changes[bi].value == null ? '' : changes[bi].value).trim() === '') blanks++;
          if (self.fieldGuard('cells', blanks)) return;
          self.pasteCells(changes);
        },
        onNeedChange: function (day, cat, val) {
          if (self.leaseGuard()) return;
          if (self.lockGuard()) return;
          self.capture('必要数変更 ' + day + '日');
          if (!self.sched.dailyNeeds[day]) self.sched.dailyNeeds[day] = {};
          self.sched.dailyNeeds[day][cat] = val;
          self.saveSched(self.layer, self.sched);
          self.rerender();
        },
        onMonthNeedChange: function (cat, val) {
          if (self.leaseGuard()) return;
          if (self.lockGuard()) return;
          self.capture('前提数変更（' + (cat === 'early' ? '早番' : '遅番') + '）');
          if (!self.sched.monthNeeds) self.sched.monthNeeds = {};
          if (val === null) delete self.sched.monthNeeds[cat];
          else self.sched.monthNeeds[cat] = val;
          /* 前提数の変更は日別の個別設定をリセットして全日に反映 */
          for (var d = 1; d <= self.days; d++) {
            if (self.sched.dailyNeeds[d]) delete self.sched.dailyNeeds[d][cat];
          }
          self.saveSched(self.layer, self.sched);
          self.rerender();
        },
        onReorder: function (sid, beforeSid) { if (self.leaseGuard()) return; self.reorderShift(sid, beforeSid); },
        onMonthNote: function (sid) {
          if (self.leaseGuard()) return;
          if (self.lockGuard()) return;
          var st = self.findStaff(sid);
          var cur = self.sched.notes[sid] || '';
          var ym0 = self.ym, layer0 = self.layer;
          suPrompt_((st ? st.name : '') + ' の今月の連絡事項', cur, function (v) {
            if (v === null) return;
            /* 窓の間に編集権・ロック・表示中の月が変わっていることがある＝答えの後で確かめ直し、今の月の表へ書く */
            if (self.leaseGuard()) return;
            if (self.lockGuard()) return;
            if (self.ym !== ym0 || self.layer !== layer0) return;
            self.capture('連絡事項 ' + (st ? st.name : ''));
            if (!self.sched.notes) self.sched.notes = {};
            self.sched.notes[sid] = v;
            self.saveSched(self.layer, self.sched);
            self.rerender();
          });
        },
        onStaffEdit: function (sid) {
          if (self.leaseGuard()) return;
          if (self.isLockedNow()) { self.toast('🔒 ロック中です。編集するにはロックを外してください'); return; }
          /* 登録に追従する編集用タブは確定版と同じく登録の編集を開く（タブだけの氏名は確定版へ渡らないため・2026-12-16） */
          if (self.usingSnapshot() && !self.followsMasterDraft_()) { self.editSnapName(sid); return; }  /* 凍結月＝その月だけ氏名上書き（マスタ非波及） */
          window.ShiftMaster.editStaff(sid);
        }
      };
    },

    /* ── 履歴（Undo/Redo・シフト編集のみ対象・この画面を開いている間有効） ── */
    capture: function (label) {
      this._undo.push({
        ym: this.ym, layer: this.layer, label: label, at: new Date().toLocaleTimeString(),
        sched: JSON.parse(JSON.stringify(this.sched))
      });
      if (this._undo.length > 100) this._undo.shift();
      this._redo = [];
      this.updateHistButtons();
    },
    snapshotNow: function (label) {
      return { ym: this.ym, layer: this.layer, label: label || '(現在)', at: new Date().toLocaleTimeString(),
        sched: JSON.parse(JSON.stringify(this.sched)) };
    },
    /* 戻り値: true=復元した / false=中止した（呼び出し側で履歴スタックを元へ戻すこと） */
    applySnap: function (snap) {
      var self = this;
      var prevYM = this.ym, prevLayer = this.layer;
      function gotoYM(ym) { var p = ym.split('-'); self.setYM(parseInt(p[0], 10), parseInt(p[1], 10)); }
      function gotoLayer(layer) {
        self.layer = layer;
        var lbs = document.querySelectorAll('#layerBar button');
        for (var i = 0; i < lbs.length; i++) lbs[i].classList.toggle('on', lbs[i].getAttribute('data-layer') === layer);
        self.loadMonth();
      }
      if (snap.ym !== this.ym) gotoYM(snap.ym);
      if (snap.layer !== this.layer) gotoLayer(snap.layer);
      /* 復元先のレイヤに戻れなかった場合は中止（削除済みドラフトの undo 対策）。
       * loadMonth は存在しない draft: を 'plan' へ落とすため、そのまま続けると
       * ドラフトの旧内容を予定（確定版）へ無確認で書き込み、同期で全端末へ広がる。
       * 中止時は移動した月・レイヤも元へ戻す＝undo前の画面のまま何も変わらない。 */
      if (this.layer !== snap.layer) {
        if (this.ym !== prevYM) gotoYM(prevYM);
        if (this.layer !== prevLayer) gotoLayer(prevLayer);
        this.toast('対象の編集用シフトは削除済みのため元に戻せません');
        this.rerender();
        this.updateHistButtons();
        return false;
      }
      this.sched = JSON.parse(JSON.stringify(snap.sched));
      this.refreshMonthMeta();   /* 復元した this.sched.meta にロック/スナップショットのキャッシュを必ず追従（同一レイヤundoでも） */
      this.saveSched(this.layer, this.sched);
      this.rerender();
      if (String(this.layer).indexOf('draft:') === 0) this.renderLayerBar();   /* 編集用の説明の「入れていないマスの数」を、戻した中身の数に */
      this.updateHistButtons();
      return true;
    },
    undo: function () {
      if (this.leaseGuard()) return;
      if (this.isLockedNow()) { try { if (this.openBarForHint_) this.openBarForHint_(); } catch (eB) {} this.toast('🔒 ロック中です。編集するにはロックを外してください'); return; }
      if (!this._undo.length) return;
      var snap = this._undo.pop();
      this._redo.push(this.snapshotNow(snap.label));
      /* 中止＝何も復元していないので pop/push を取り消す（redo に実行されていない項目を残さない） */
      if (this.applySnap(snap) === false) {
        this._redo.pop();
        this._undo.push(snap);
        this.updateHistButtons();
      }
    },
    redo: function () {
      if (this.leaseGuard()) return;
      if (this.isLockedNow()) { try { if (this.openBarForHint_) this.openBarForHint_(); } catch (eB) {} this.toast('🔒 ロック中です。編集するにはロックを外してください'); return; }
      if (!this._redo.length) return;
      var snap = this._redo.pop();
      this._undo.push(this.snapshotNow(snap.label));
      if (this.applySnap(snap) === false) {
        this._undo.pop();
        this._redo.push(snap);
        this.updateHistButtons();
      }
    },
    jumpTo: function (idx) {
      if (this.leaseGuard()) return;
      /* undo が進まない場合（ロック中・復元先のレイヤ無しで中止）は打ち切る＝無限ループにしない */
      var n = this._undo.length;
      while (this._undo.length > idx) {
        this.undo();
        if (this._undo.length >= n) break;
        n = this._undo.length;
      }
    },
    updateHistButtons: function () {
      var u = document.getElementById('btnUndo'), r = document.getElementById('btnRedo');
      if (u) u.style.opacity = this._undo.length ? '1' : '.35';
      if (r) r.style.opacity = this._redo.length ? '1' : '.35';
    },
    showHistory: function () {
      var self = this;
      var h = '<h2>変更履歴（この画面を開いている間のシフト編集）</h2>';
      if (!this._undo.length) h += '<p class="muted">履歴はまだありません</p>';
      h += '<table class="plain">';
      for (var i = this._undo.length - 1; i >= 0; i--) {
        var e = this._undo[i];
        h += '<tr><td>' + ShiftEsc.esc(e.at) + '</td><td>' + ShiftEsc.esc(e.ym) + '/' + ShiftEsc.esc(e.layer) + '</td><td>' + ShiftEsc.esc(e.label) + '</td>' +
          '<td><button class="act ghost histjump" data-i="' + i + '">この直前へ戻す</button></td></tr>';
      }
      h += '</table><p class="muted">※職員マスタ・記号・設定の変更は履歴の対象外です。アプリを閉じると履歴は消えます。</p>';
      var dr = document.getElementById('drawer');
      dr.innerHTML = h;
      dr.classList.add('open');
      document.getElementById('overlay').classList.add('on');
      document.getElementById('overlay').onclick = function () {
        dr.classList.remove('open');
        document.getElementById('overlay').classList.remove('on');
      };
      dr.onclick = function (e) {
        var b = e.target;
        if (b.classList && b.classList.contains('histjump')) {
          self.jumpTo(parseInt(b.getAttribute('data-i'), 10));
          dr.classList.remove('open');
          document.getElementById('overlay').classList.remove('on');
        }
      };
    },

    /* ── セル編集 ── */
    changeCells: function (cells, value) {
      if (this.lockGuard()) return;
      /* 早遅必要数の超過は確認ダイアログを出さず、そのまま入力する。
       * 過不足は下部の「早残/遅残」行（超過は赤字）と指標バーで視覚的に確認できる。 */
      this.writeCells(cells, value);
    },

    /* 直接入力した勤務パターンを「その職員の許可パターン」へ自動追加（永続・per-staff）。
     * 未登録の範囲パターンは記号マスタへ安全登録（registerRangeSymbols＝計算不変レシピ）し、
     * その勤務codeを対象職員の allowedSymbols へ和集合追加する。ただし「全て許可(null)」の職員は
     * 据置＝勝手に制限化しない（登録のみ）。off/夜勤既存code等は codes に含まれれば制限職員へ追加され
     * 表示されるだけ（計算非依存）。失敗しても try/catch で安全側（セル保存は別途 applyValue が担う）。 */
    applyDirectPattern: function (sids, value) {
      if (this.lockGuard()) return;
      if (!value || !sids || !sids.length) return;
      var Sy = window.ShiftSymbols;
      if (!Sy || !Sy.collectUsedWorkTokens || !Sy.registerRangeSymbols) return;
      try {
        var vals = [value];
        var news = Sy.registerRangeSymbols(this.symbols, Sy.collectUsedWorkTokens(this.symbols, vals).ranges), n;
        if (news.length) { for (n = 0; n < news.length; n++) this.symbols.push(news[n]); this.saveSymbols(); }
        var codes = Sy.collectUsedWorkTokens(this.symbols, vals).codes;   /* 登録後に再走査＝範囲もcode化 */
        if (!codes.length) return;   /* off/解釈不能のみ＝許可追加なし */
        var changed = false, i, a;
        for (i = 0; i < sids.length; i++) {
          var st = this.findStaff(sids[i]);   /* マスタの職員（凍結スナップショットでなくマスタ現在値） */
          if (!st || !st.allowedSymbols || !st.allowedSymbols.length) continue;   /* 全て許可(null/空)は据置＝制限化しない */
          var set = {};
          for (a = 0; a < st.allowedSymbols.length; a++) set[st.allowedSymbols[a]] = 1;
          for (a = 0; a < codes.length; a++) { if (!set[codes[a]]) { set[codes[a]] = 1; st.allowedSymbols.push(codes[a]); changed = true; } }
        }
        if (changed) this.saveStaff();
      } catch (e) {}
    },

    catOfValue: function (v) {
      var p = Sym.parseCell(v, this.symbols);
      for (var x = 0; x < p.parts.length; x++) {
        if (p.parts[x].kind === 'work') return p.parts[x].cat || 'mid';
      }
      return null;
    },

    needOf: function (day, cat) {
      var dn = this.sched.dailyNeeds || {};
      if (dn[day] && typeof dn[day][cat] === 'number') return dn[day][cat];
      var mn = this.sched.monthNeeds || {};
      if (typeof mn[cat] === 'number') return mn[cat];
      var dow = new Date(this.year, this.month - 1, day).getDay();
      var wd = this.settings.weekdayNeeds || {};
      return wd[dow] && typeof wd[dow][cat] === 'number' ? wd[dow][cat] : 0;
    },

    writeCells: function (cells, value) {
      this.capture(value === '' ? 'セルをクリア' : '入力「' + value + '」');
      this.writeBatch_(cells.map(function (c) { return { cell: c, value: value }; }));
      this.applyTimeeAuto_(cells);
      this.saveSched(this.layer, this.sched);
      this.rerender();
    },

    /* 1マスを書く。夜勤者（主の区分が訪問でない人）の訪問の行は、施設の休みを寄せて出している日がある（grid.js の dayCells）。
     * その日のマスは見えているとおりに書く（2026-12-02 本人の報告「訪問の行に入れた勤務が施設の行へずれる」）:
     * - 消す・休みを入れる → 主セル（施設）の休みを書き換える（休みは主セルに1つ＝今までどおり）
     * - 勤務を入れる → 訪問の行に書き、寄せて出していた主セルの休みは消す（今までは主セルに入り、施設の行に出ていた）
     * 寄せて出していない日の訪問の行は、今までどおり訪問の行に書く。ほかの職員・ほかの行は今までと同じ。 */
    putCell_: function (c, value, preShifted) {
      var day = String(c.day), self = this;
      var st = this.findMonthStaff_(c.sid);
      var setMain = function (v) {
        if (!self.sched.cells[c.sid]) self.sched.cells[c.sid] = {};
        if (v === '') delete self.sched.cells[c.sid][day];
        else self.sched.cells[c.sid][day] = v;
      };
      var setSub = function (dv, v) {
        if (!self.sched.subCells[c.sid]) self.sched.subCells[c.sid] = {};
        if (!self.sched.subCells[c.sid][dv]) self.sched.subCells[c.sid][dv] = {};
        if (v === '') delete self.sched.subCells[c.sid][dv][day];
        else self.sched.subCells[c.sid][dv][day] = v;
      };
      var G = window.ShiftGrid;
      /* 寄せる決まりの対象（夜勤者・主区分が施設）だけ。判定は grid.js の nightShifts と同じ物差し */
      if (st && st.group === 'night' && (st.mainDivision || '施設') === '施設' && G && G.nightShifts && G.isNightShiftedOff) {
        var shifted = G.nightShifts(st, this.sched, c.day, this.symbols, this.revealHidden);
        var shiftOff = value !== '' && G.isNightShiftedOff(value, this.symbols);
        var offV = value !== '' && G.isPureOffValue(value, this.symbols);   /* 休み・有給（1日に1つだけにする） */
        var sv = ((this.sched.subCells[c.sid] || {})['訪問'] || {})[day] || '';
        var mv = (this.sched.cells[c.sid] || {})[day] || '';
        var mvOff = mv !== '' && G.isPureOffValue(mv, this.symbols), svOff = sv !== '' && G.isPureOffValue(sv, this.symbols);
        if (c.div === '訪問') {
          if (shifted) {   /* 訪問の行に主セルの休みを出している日 */
            if (value === '' || shiftOff) { setMain(value); return; }
            setSub('訪問', value); setMain(''); return;   /* 勤務・有給は訪問の行に入れ、寄せた休みは消す */
          }
          /* 休み（寄せる物）は主セルに1つ（訪問の行に寄せて出る）。施設の行の休み・有給は置き換える */
          if (shiftOff && sv === '' && (mv === '' || mvOff)) { setMain(value); return; }
          /* 有給などを訪問の行に入れる時、施設の行の休み・有給は置き換える（1日に2つ数えない・反証レビュー 2026-12-02） */
          setSub('訪問', value);
          if (offV && mvOff) setMain('');
          return;
        }
        /* 施設の行の見えている空を書くだけ＝訪問の行に出ている休みを消さない。まとめて書く時は書き始める前の見え方で決める
         * （先に訪問の行を消すと寄せる日に変わり、選んだ施設の行の「休」が消えずに訪問の行へ移っていた・反証レビュー 2026-12-02） */
        if (c.isMain && value === '' && (typeof preShifted === 'boolean' ? preShifted : shifted)) return;
        if (c.isMain && offV && svOff) setSub('訪問', '');   /* 施設の行に休み・有給を入れる時、訪問の行の休み・有給は置き換える */
      }
      if (c.isMain) setMain(value);
      else setSub(c.div, value);
    },
    findMonthStaff_: function (sid) {
      var ms = this.monthStaff() || [];
      for (var i = 0; i < ms.length; i++) { if (ms[i] && ms[i].id === sid) return ms[i]; }
      return null;
    },
    /* まとめて書く時（範囲・貼り付け）: 夜勤者の訪問の行と施設の行の同じ日に同じ休み・有給を入れる時は、施設の行（主セル）に1つだけ入れ、
     * 訪問の行は空にする（両方に入ると有給・実働を2回数える・反証レビュー 2026-12-02） */
    writeBatch_: function (list) {
      var G = window.ShiftGrid, pure = G && G.isPureOffValue, mainVal = {}, pre = {}, visitOff = {}, i, c, v;
      for (i = 0; i < list.length; i++) {
        c = list[i].cell; v = list[i].value;
        /* 訪問の行へ「寄せる休み」を入れる日（主セルに入る）。同じ日の施設の行の「空」で消さない（写した形のまま貼る・2026-12-02） */
        if (c && c.div === '訪問' && v !== '' && G && G.isNightShiftedOff && G.isNightShiftedOff(v, this.symbols)) {
          /* 主セルに入る時だけ（putCell_ と同じ判定: 寄せている日、または訪問の行が空で主セルが空か休み・有給）。
           * 主セルに勤務がある日は休みは訪問の行に入るので、施設の行の空は今までどおり書く（反証レビュー 2026-12-02） */
          var dk = String(c.day), svv = ((this.sched.subCells[c.sid] || {})['訪問'] || {})[dk] || '', mvv = (this.sched.cells[c.sid] || {})[dk] || '';
          var stx = this.findMonthStaff_(c.sid);
          var lands = G.nightShifts && G.nightShifts(stx, this.sched, c.day, this.symbols, this.revealHidden);
          if (!lands && svv === '' && (mvv === '' || (pure && pure(mvv, this.symbols)))) lands = true;
          if (lands) visitOff[c.sid + '|' + c.day] = true;
        }
        if (c && c.isMain && c.div !== '訪問') {
          mainVal[c.sid + '|' + c.day] = v;
          if (G && G.nightShifts) pre[c.sid + '|' + c.day] = !!G.nightShifts(this.findMonthStaff_(c.sid), this.sched, c.day, this.symbols, this.revealHidden);
        }
      }
      for (i = 0; i < list.length; i++) {
        c = list[i].cell; v = list[i].value;
        if (pure && c && c.div === '訪問' && v !== '' && pure(v, this.symbols) && mainVal[c.sid + '|' + c.day] === v) {
          var st = this.findMonthStaff_(c.sid);
          if (st && st.group === 'night' && (st.mainDivision || '施設') === '施設') {
            var row = (this.sched.subCells[c.sid] || {})['訪問'];
            if (row) delete row[String(c.day)];
            continue;
          }
        }
        if (c && c.isMain && c.div !== '訪問' && v === '' && visitOff[c.sid + '|' + c.day]) {
          var stv = this.findMonthStaff_(c.sid);
          if (stv && stv.group === 'night' && (stv.mainDivision || '施設') === '施設') continue;
        }
        this.putCell_(c, v, (c && c.isMain && c.div !== '訪問') ? pre[c.sid + '|' + c.day] : undefined);
      }
    },
    /* タイミー介・タイミー看の自動の数（2026-12-10 本人指示・本人の選択「自動の数で保存」）:
     * デイの人数が変わる行（主区分が通所の職員の主セル・ほかの職員の通所の行）を書いた日だけ、タイミー枠の数字のマスを不足の数に書き換える
     * （計算は aggregate.js の timeeAutoCells・合計7・看護師2）。人が入れたタイミーの数も、その日のデイの職員を変えた時は計算の数に置き換わる。
     * 予定（plan）と下書きの層だけ（実績・行政提出用は書き換えない）。タイミー枠のマスを人が書いた入力・通所の定休日・記号（休など）のマスは触らない。
     * 先に全部の日を計算し、途中で失敗した時は1マスも書かない。保存は呼び出し元の saveSched がまとめて行う */
    /* デイの人数に数える職員か: その月に見える職員で、氏名が「派遣」だけの仮の行でない（grid.js の isPlaceholderStaff・デイの人数の欄と同じ） */
    timeeVis_: function () {
      var self = this, G = window.ShiftGrid;
      return function (s2) { return !(G && G.isPlaceholderStaff && G.isPlaceholderStaff(s2)) && self.isVisibleInMonth(s2, self.ym); };
    },
    timeeAutoLayerOk_: function (layer) { return layer === 'plan' || String(layer || '').indexOf('draft:') === 0; },
    timeeTouchesDay_: function (c) {
      if (!c || !c.day) return false;
      var st = this.findMonthStaff_(c.sid);
      if (!st) return false;
      var G = window.ShiftGrid;
      if (G && G.isPlaceholderStaff && G.isPlaceholderStaff(st)) return false;   /* 数えない仮の行のマスを書いても、デイの人数は変わらない */
      return c.isMain ? st.mainDivision === '通所' : c.div === '通所';
    },
    applyTimeeAuto_: function (cells) {
      /* 人が入力した月は、そのあと開いた時の自動の調整（syncTimeeAuto_）を動かさない（入れた数を次の描き直しで減らさない・反証レビュー） */
      try { if (!this._timeeSynced) this._timeeSynced = {}; this._timeeSynced[this.ym + '|' + this.layer] = true; } catch (e) {}
      if (!this.timeeAutoLayerOk_(this.layer) || !cells || !cells.length) return;
      var A = window.ShiftAggregate, days = [], manual = {}, seen = {}, i, c, st;
      if (!A || !A.isTimeeStaff) return;
      for (i = 0; i < cells.length; i++) {
        c = cells[i]; if (!c || !c.day) continue;
        st = this.findMonthStaff_(c.sid);
        if (st && A.isTimeeStaff(st)) {
          manual[c.day] = true;
          /* 人がタイミーの数を入れた月は、この画面を開いている間、ほかの層（そのあと作った編集用のタブ）でも開いた時の調整を動かさない（反証レビュー 2026-12-21） */
          try { if (!this._timeeManual) this._timeeManual = {}; this._timeeManual[this.ym] = true; } catch (e) {}
          continue;
        }
        if (this.timeeTouchesDay_(c) && !seen[c.day]) { seen[c.day] = true; days.push(c.day); }
      }
      this.applyTimeeAutoDays_(days.filter(function (d) { return !manual[d]; }));
    },
    /* 自動作成・希望の反映のように多くのマスを一度に書く時: デイの人数（介護士・看護師）が変わった日だけ計算し直す */
    timeeDayCounts_: function (sched, own) {   /* own … タイミーの数を除いた、職員だけの人数 */
      var A = window.ShiftAggregate, G = window.ShiftGrid, self = this;
      if (!A || !A.countDaycareByProfession || !G || !G.isDayWork) return null;
      try {
        return A.countDaycareByProfession((this.monthStaff() || []).filter(function (st) { return !own || !A.isTimeeStaff(st); }), sched.cells, sched.subCells, this.days, G.isDayNurse,
          function (v) { return G.isDayWork(v, self.symbols); }, this.timeeVis_());
      } catch (e) { return null; }
    },
    applyTimeeAutoChanged_: function (before) {
      if (!before || !this.timeeAutoLayerOk_(this.layer)) return;
      var after = this.timeeDayCounts_(this.sched), days = [];
      if (!after) return;
      for (var d = 1; d <= this.days; d++) {
        var b = before[d] || {}, a = after[d] || {};
        if ((b.care || 0) !== (a.care || 0) || (b.nurse || 0) !== (a.nurse || 0)) days.push(d);
      }
      this.applyTimeeAutoDays_(days);
    },
    applyTimeeAutoDays_: function (days, can) {   /* can … 書いてよいマスだけに絞る時（確定版の直しを編集用へ入れる時） */
      var A = window.ShiftAggregate, G = window.ShiftGrid, AA = window.ShiftAutoAssign, self = this;
      if (!days || !days.length || !A || !A.timeeAutoCells || !G || !G.isDayWork) return;
      var writes = [];
      try {
        var closed = (AA && AA.closedWeekdays) ? AA.closedWeekdays('通所') : [0];
        var staff = this.monthStaff() || [];
        var isWork = function (v) { return G.isDayWork(v, self.symbols); };
        var isVis = this.timeeVis_();
        for (var k = 0; k < days.length; k++) {
          var d = days[k];
          if (closed.indexOf(new Date(this.year, this.month - 1, d).getDay()) >= 0) continue;
          var list = A.timeeAutoCells(staff, this.sched.cells, this.sched.subCells, d, G.isDayNurse, isWork, isVis);
          for (var i = 0; i < list.length; i++) {
            var t = list[i];
            if (A.timeeCount(t.cur) === parseInt(t.value, 10)) continue;   /* 同じ数（全角・空白の違いだけ）は書き換えない */
            if (can && !can(this.timeeKey_(t, d))) continue;
            writes.push({ sid: t.sid, div: t.main ? null : t.division, day: d, isMain: t.main, value: t.value });
          }
        }
      } catch (e) {
        try { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('タイミーの自動の数', '計算に失敗', 'applyTimeeAutoDays_'); } catch (e2) {}
        return;   /* 1マスも書かない */
      }
      for (var w = 0; w < writes.length; w++) this.putCell_(writes[w], writes[w].value);
      return writes.length;
    },
    /* 月を開いた時に1回だけ（2026-12-10 本人指示「7+1 の合計8名がすでにいる日はタイミー介1名で問題ない・その調整と表示を自動で」）:
     * 予定（plan）の層で、今日から先の日（来月以降は全部の日）のうち、デイの合計数（タイミーを含む）が7を超える日だけ、
     * タイミー介・タイミー看を計算の数まで減らして保存する。増やす向きの直しはしない（人が入れた数・まだ作っていない月・年末などの休みを増やさない）。
     * 編集モードで、この月をサーバから取れていて、ロックしていない・現場端末でない時だけ。同じ月・同じ層では開き直すまで2回目は動かない
     * （開いた後に人が入れた数を描き直しのたびに戻さない） */
    /* 2026-12-21 本人指示「デイ看護師1名＋施設からヘルプの看護師がいる日は看護師2名＝タイミー看は不要。この考え方で表示」:
     * (1) 合計が7以下の日でも、看護師（デイの看護師＋通所の行に入った施設・訪問の看護師）で足りている分のタイミー看は外し、
     *     外した人数までを上限に、足りないタイミー介へ回す（その日のタイミーの合計は増やさない＝足りない日・休みの日を増やさない決まりはそのまま）。
     * (2) 編集用のタブ（下書きの層）でも動かす。確定は編集用の中身で予定を丸ごと置き換えるので、予定だけ直しても次の確定で古い数に戻っていた
     *     （本番の12月・1月で、予定と編集用の食い違う日が同じだったのを 2026-12-21 に実測）。確定前の自動の控え（draft:auto）は触らない。 */
    timeeSyncLayerOk_: function (layer) {
      if (layer === 'plan') return true;
      layer = String(layer || '');
      return layer.indexOf('draft:') === 0 && layer !== 'draft:auto';
    },
    syncTimeeAuto_: function () {
      if (this.view !== 'grid' || !Store.editMode || !this.timeeSyncLayerOk_(this.layer)) return;
      if (!this.monthReady_(this.ym, this.layer)) return;
      var key = this.ym + '|' + this.layer;
      if (!this._timeeSynced) this._timeeSynced = {};
      if (this._timeeSynced[key]) return;
      if (this._timeeManual && this._timeeManual[this.ym]) return;
      this._timeeSynced[key] = true;   /* この画面を開いている間、同じ月では2回目は動かない（ほかの月へ移って戻る・元に戻す・ロックを外した時も） */
      if (this.isLockedNow()) return;
      if (this.deviceRole && this.deviceRole() === 'field') return;
      var A = window.ShiftAggregate, G = window.ShiftGrid, AA = window.ShiftAutoAssign, self = this;
      if (!A || !A.timeeAutoCells || !G || !G.isDayWork) return;
      var now = new Date(), cy = now.getFullYear(), cm = now.getMonth() + 1, from;
      if (this.year > cy || (this.year === cy && this.month > cm)) from = 1;
      /* 2026年12月だけは過ぎた日も合わせる（2026-12-21 本人指示「今回だけ直す」・月が替われば過ぎた月として動かなくなる） */
      else if (this.year === cy && this.month === cm) from = now.getDate();
      else return;
      /* 過ぎた日を合わせるのは、その層で1回だけ（済んだ印を月のデータに残す。次に開いた時は今日から先だけ＝そのあと人が過ぎた日に入れた数を戻さない・反証レビュー） */
      var pastOnce = this.ym === '2026-12' && this.year === cy && this.month === cm && !(this.sched && this.sched.meta && this.sched.meta.timeePastDone);
      if (pastOnce) from = 1;
      var writes = [];
      try {
        var counts = this.timeeDayCounts_(this.sched);
        if (!counts) return;
        var closed = (AA && AA.closedWeekdays) ? AA.closedWeekdays('通所') : [0];
        var staff = this.monthStaff() || [];
        var isWork = function (v) { return G.isDayWork(v, self.symbols); };
        var isVis = this.timeeVis_();
        for (var d = from; d <= this.days; d++) {
          if (closed.indexOf(new Date(this.year, this.month - 1, d).getDay()) >= 0) continue;
          var c = counts[d] || {};
          var total = (c.care || 0) + (c.nurse || 0);   /* タイミーの数字を含むデイの合計 */
          var list = A.timeeAutoCells(staff, this.sched.cells, this.sched.subCells, d, G.isDayNurse, isWork, isVis);
          var nu = null, ca = null;
          for (var i = 0; i < list.length; i++) { if (list[i].kind === 'nurse') nu = list[i]; else ca = list[i]; }
          var curN = nu ? A.timeeCount(nu.cur) : null, curC = ca ? A.timeeCount(ca.cur) : null;   /* 空のマスは null＝触らない */
          var newN = curN, newC = curC, freed = 0;
          /* 看護師が足りている分のタイミー看を外す（合計が7以下の日でも・2026-12-21） */
          if (curN !== null) {
            var needN = parseInt(nu.value, 10);
            if (curN > needN) {
              freed = curN - needN;
              /* 回す先のタイミー介が数字のマスでない日（枠が無い・空・休などの記号・勤務の記号）は、合計が7を超えた分までしか外さない
               * ＝外したせいで合計が7を割らない（反証レビュー 2026-12-21） */
              if (curC === null) freed = Math.min(freed, Math.max(0, total - A.DAY_TOTAL_NEED));
              newN = curN - freed; total -= freed;
            }
          }
          if (curC !== null) {
            var needC = parseInt(ca.value, 10);
            /* 合計が7を超える分だけ減らす。減らしても合計が7を割らない（看護師が足りない日に介護士を減らしすぎない・反証レビュー） */
            if (total > A.DAY_TOTAL_NEED && curC > needC) newC = Math.max(needC, curC - (total - A.DAY_TOTAL_NEED));
            /* 外したタイミー看の人数までを上限に、足りない介護士へ回す（その日のタイミーの合計は増やさない） */
            else if (total < A.DAY_TOTAL_NEED && freed > 0 && curC < needC) newC = Math.min(needC, curC + Math.min(freed, A.DAY_TOTAL_NEED - total));
          }
          if (nu && newN !== curN) writes.push({ sid: nu.sid, div: nu.main ? null : nu.division, day: d, isMain: nu.main, value: String(newN) });
          if (ca && newC !== curC) writes.push({ sid: ca.sid, div: ca.main ? null : ca.division, day: d, isMain: ca.main, value: String(newC) });
        }
      } catch (e) {
        try { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('タイミーの自動の数', '開いた時の計算に失敗', 'syncTimeeAuto_'); } catch (e2) {}
        return;
      }
      if (pastOnce) { if (!this.sched.meta) this.sched.meta = {}; this.sched.meta.timeePastDone = true; }
      if (!writes.length) { if (pastOnce) this.saveSched(this.layer, this.sched, true); return 0; }   /* 書く日が無くても、済んだ印だけは残す */
      try { this.capture('タイミーの数の自動調整'); } catch (e) {}   /* 「元に戻す」で戻せるように */
      for (var w = 0; w < writes.length; w++) this.putCell_(writes[w], writes[w].value);
      var days = writes.map(function (x) { return x.day + '日'; }).filter(function (x, k, a) { return a.indexOf(x) === k; });
      if (this.saveSched(this.layer, this.sched, true) === true) this.toast('タイミーの数を今の人員に合わせました（' + days.join('・') + '）');
      return writes.length;
    },
    pasteCells: function (changes) {
      if (this.lockGuard()) return;
      this.capture('貼り付け（' + changes.length + 'セル）');
      var okCh = changes.filter(function (ch) { return ch && ch.cell; });
      this.writeBatch_(okCh);
      this.applyTimeeAuto_(okCh.map(function (ch) { return ch.cell; }));
      this.saveSched(this.layer, this.sched);
      this.rerender();
    },
    writeCellsSilent: function (cells, value) {
      for (var i = 0; i < cells.length; i++) {
        this.putCell_(cells[i], value);
      }
    },

    /* ── 職員 ── */
    /* 月単位の表示判定: 休職・非表示は全月で非表示／退職は退職月より後の月のみ非表示
     * （退職処理をしても、退職月以前の確定シフト・様式1・集計は維持される） */
    isVisibleInMonth: function (st, ym) {
      if (!st) return false;
      if (st.active === false) return false; /* 休職・非表示（即時・全月）＝集計・自動作成・freee と同じ読み方 */
      /* 退職月は、状態が「退職」（または状態の無い古い名簿）の時だけ見る（2026-12-02 本人の報告: 取り込み・同期で
       * 退職月だけが古いまま残り、一覧では在籍なのに表に出ない人がいた） */
      if (st.status === '在籍') return true;
      if (st.retireMonth && ym && ym > st.retireMonth) return false; /* 退職月より後のみ非表示 */
      return true;
    },
    isStaffVisible: function (st) { return this.isVisibleInMonth(st, this.ym); },
    findStaff: function (sid) {
      for (var i = 0; i < this.staff.length; i++) { if (this.staff[i].id === sid) return this.staff[i]; }
      return null;
    },
    /* 各画面の並び順が未設定の職員に、現在の表示順で番号を振る（以後マスタと完全独立） */
    ensureOrders: function () {
      var eff = this.sortBy(null);
      var fields = ['shiftOrder', 'officialOrder', 'requestOrder'];
      var changed = false;
      for (var i = 0; i < eff.length; i++) {
        for (var f = 0; f < fields.length; f++) {
          if (typeof eff[i][fields[f]] !== 'number') { eff[i][fields[f]] = i; changed = true; }
        }
      }
      return changed;
    },
    sortedStaff: function () { /* シフト表用 */
      return this.sortBy('shiftOrder');
    },
    masterSorted: function () { /* マスタ用: 入職順（order）のみ・グループでまとめない */
      var out = this.staff.slice();
      out.sort(function (a, b) { return (a.order || 0) - (b.order || 0); });
      return out;
    },
    officialSorted: function () { return this.sortBy('officialOrder'); },
    requestsSorted: function () { return this.sortBy('requestOrder'); },
    sortBy: function (field, src) {
      var out = (src || this.staff).slice();
      var gi = function (g) { return g === 'night' ? 0 : (g === 'day' ? 2 : 1); };
      out.sort(function (a, b) {
        var av = field && typeof a[field] === 'number' ? a[field] : gi(a.group) * 1000 + (a.order || 0);
        var bv = field && typeof b[field] === 'number' ? b[field] : gi(b.group) * 1000 + (b.order || 0);
        if (field) return av - bv;
        var g = gi(a.group) - gi(b.group);
        return g !== 0 ? g : (a.order || 0) - (b.order || 0);
      });
      return out;
    },
    addStaff: function (st) {
      st.order = this.staff.length;
      this.staff.push(st);
      this.saveStaff();
    },
    /* マスタ（名簿・記号）保存前の砦: そのキーのサーバ状態を確認できていないなら保存しない。
     * 第1層（編集モードに入る条件）と揃える＝編集モードに入った後に取得できなくなった端末が、
     * 起動時にメモリへ載せた既定値・古いバックアップをそのままサーバへ送るのを防ぐ。 */
    masterReady_: function (key) {
      if (this.serverSeen_(key)) return true;
      this.toast('最新を取得できていないため保存しませんでした（右上の同期ボタンで再取得してください）');
      return false;
    },
    saveStaff: function () {
      if (!this.masterReady_('staff')) return;
      this.ensureOrders(); /* 新規職員にも各画面の並び順を付与 */
      this._followMemo = null;
      Store.set('staff', this.staff);
      this.protectStaff(); /* 端末ローカルに名簿バックアップを更新 */
      this.rerender();
    },

    /* 職員名簿の端末ローカル自動バックアップ＆自動復元（同期で消えても端末側から復旧） */
    protectStaff: function () {
      if (this.staff && this.staff.length) {
        /* 正常: 端末ローカル（非同期）に最新名簿を退避 */
        Store.setLocal('staffBackup', { at: new Date().toISOString(), staff: this.staff });
        return;
      }
      /* 職員が空: 端末ローカルのバックアップから自動復元し、サーバ/ローカルへ書き戻す */
      var bk = Store.getLocal('staffBackup', null);
      if (bk && bk.staff && bk.staff.length) {
        this.staff = bk.staff;
        /* 復元＝サーバ修復のため再送。閲覧モードでは保存せず表示用のメモリ復元だけ（{auto:true}）。
         * サーバの名簿を確認できていない時も送らない（取得できていないだけの端末が、
         * 数か月前のバックアップで現役の名簿を置き換える経路を塞ぐ）。
         * origin:'backup'＝端末内バックアップからの復元という印（サーバ側が現役データの上書きを拒否できる）。 */
        if (this.serverSeen_('staff')) Store.set('staff', this.staff, { auto: true, origin: 'backup' });
        this._staffRestored = bk.staff.length;
      }
    },
    removeStaff: function (sid) {
      if (this.fieldGuard('staffDelete')) return;   /* 現場端末は職員を消さない（2026-10-14） */
      for (var i = 0; i < this.staff.length; i++) {
        if (this.staff[i].id === sid) { this.staff.splice(i, 1); break; }
      }
      this.saveStaff();
    },
    /* セルの個別色付け（スケジュールに保存→印刷にも反映・同期対象） */
    colorCells: function (cells, color) {
      if (this.lockGuard()) return;
      this.capture(color ? '色付け ' + color : '色解除');
      if (!this.sched.colors) this.sched.colors = {};
      for (var i = 0; i < cells.length; i++) {
        var key = cells[i].sid + '|' + cells[i].div + '|' + cells[i].day;
        if (color) this.sched.colors[key] = color;
        else delete this.sched.colors[key];
      }
      if (color) {
        var rec = Store.getLocal('recentColors', []);
        var idx = rec.indexOf(color);
        if (idx >= 0) rec.splice(idx, 1);
        rec.unshift(color);
        if (rec.length > 12) rec.pop();
        Store.setLocal('recentColors', rec);
      }
      this.saveSched(this.layer, this.sched);
      this.rerender();
    },

    /* セルの太字切替 */
    boldCells: function (cells) {
      if (this.lockGuard()) return;
      this.capture('太字切替');
      if (!this.sched.bold) this.sched.bold = {};
      /* 1つでも非太字があれば全て太字に、全て太字なら解除 */
      var allBold = true;
      var i, key;
      for (i = 0; i < cells.length; i++) {
        key = cells[i].sid + '|' + cells[i].div + '|' + cells[i].day;
        if (!this.sched.bold[key]) { allBold = false; break; }
      }
      for (i = 0; i < cells.length; i++) {
        key = cells[i].sid + '|' + cells[i].div + '|' + cells[i].day;
        if (allBold) delete this.sched.bold[key];
        else this.sched.bold[key] = true;
      }
      this.saveSched(this.layer, this.sched);
      this.rerender();
    },

    /* 区分行の表示/非表示（職員マスタに保存→月をまたいで維持・同期対象） */
    toggleHiddenDivision: function (sid, div, hide) {
      if (this.lockGuard()) return;
      /* 凍結月（スナップショット使用）はグリッドが snapshot を読むため、hiddenDivisions も snapshot 側を更新
       * （マスタを書いても表示に反映されない＝§0保護の表示/非表示が効かない不具合の解消・マスタ非波及）。 */
      if (this.usingSnapshot()) {
        this.rebaseFollowSnap_();   /* 登録に追従する編集用タブ: 後から足した人にも書けるよう、写しを見えている名簿にそろえる */
        var h = this.snapHost();
        var snap = h.sched.meta && h.sched.meta.staffSnap;
        if (!snap) return;
        for (var i = 0; i < snap.length; i++) {
          if (snap[i].id === sid) {
            if (!snap[i].hiddenDivisions) snap[i].hiddenDivisions = [];
            var ix = snap[i].hiddenDivisions.indexOf(div);
            if (hide && ix < 0) snap[i].hiddenDivisions.push(div);
            if (!hide && ix >= 0) snap[i].hiddenDivisions.splice(ix, 1);
            break;
          }
        }
        this.saveSched(h.layer, h.sched);
        this.refreshMonthMeta();
        this.rerender();
        return;
      }
      var st = this.findStaff(sid);
      if (!st) return;
      if (!st.hiddenDivisions) st.hiddenDivisions = [];
      var idx = st.hiddenDivisions.indexOf(div);
      if (hide && idx < 0) st.hiddenDivisions.push(div);
      if (!hide && idx >= 0) st.hiddenDivisions.splice(idx, 1);
      this.saveStaff();
    },

    /* 共通の並べ替え: field=null はマスタ順(order) */
    reorderBy: function (field, listFn, sid, beforeSid, syncGroup) {
      var moving = this.findStaff(sid), before = this.findStaff(beforeSid);
      if (!moving || !before) return;
      if (syncGroup) moving.group = before.group;
      var list = listFn.call(this);
      var key = field || 'order';
      var order = 0;
      for (var i = 0; i < list.length; i++) {
        if (list[i].id === sid) continue;
        if (list[i].id === beforeSid) { moving[key] = order++; }
        list[i][key] = order++;
      }
      this.saveStaff();
      window.ShiftMaster.renderStaff();
    },
    /* 確定済み月(staffSnap有)の並び替え: マスタ this.staff ではなく「その月のスナップショット」の
     * 職員エントリの order フィールドを再付番する（cells は職員IDキー＝データ非依存で安全・他月/マスタ非波及）。
     * 表示(grid.js)は st.shiftOrder(無ければ order)でソートするため、配列順spliceではなく必ず再付番する。 */
    reorderInSnap: function (field, sid, beforeSid, syncGroup) {
      this.rebaseFollowSnap_();   /* 登録に追従する編集用タブ: 見えている並び（登録＋タブで変えた分）から並べ替える */
      var h = this.snapHost();
      var snap = (h && h.sched && h.sched.meta) ? h.sched.meta.staffSnap : null;
      if (!snap || !snap.length) return;
      var moving = null, before = null, i;
      for (i = 0; i < snap.length; i++) {
        if (snap[i].id === sid) moving = snap[i];
        if (snap[i].id === beforeSid) before = snap[i];
      }
      if (!moving || !before) return;
      if (syncGroup) moving.group = before.group;
      var key = field || 'order';
      var sorted = snap.slice().sort(function (a, b) {
        var av = typeof a[key] === 'number' ? a[key] : (a.order || 0);
        var bv = typeof b[key] === 'number' ? b[key] : (b.order || 0);
        return av - bv;
      });
      var order = 0;
      for (i = 0; i < sorted.length; i++) {
        if (sorted[i].id === sid) continue;
        if (sorted[i].id === beforeSid) { moving[key] = order++; }
        sorted[i][key] = order++;
      }
      this.saveSched(h.layer, h.sched);
      this.refreshMonthMeta();
      this.rerender();
    },
    reorderShift: function (sid, beforeSid) {
      if (this.leaseGuard()) return;
      if (this.isLockedNow()) { try { if (this.openBarForHint_) this.openBarForHint_(); } catch (eB) {} this.toast('🔒 ロック中です。編集するにはロックを外してください'); return; }   /* ロックは従来どおり要解除 */
      if (this.usingSnapshot()) { this.reorderInSnap('shiftOrder', sid, beforeSid, true); return; }            /* 確定月=その月のスナップショット順を更新(データ安全) */
      this.reorderBy('shiftOrder', this.sortedStaff, sid, beforeSid, true);                                     /* 非確定月=従来どおりマスタ順 */
    },
    reorderMaster: function (sid, beforeSid) { if (this.leaseGuard()) return; this.reorderBy(null, this.masterSorted, sid, beforeSid, false); }, /* 入職順管理: グループは変えない（マスタ画面＝月ロック非対象） */
    reorderOfficial: function (sid, beforeSid) { if (this.leaseGuard()) return; if (this.reorderGuard()) return; this.reorderBy('officialOrder', this.officialSorted, sid, beforeSid, false); },
    reorderRequests: function (sid, beforeSid) { if (this.leaseGuard()) return; this.reorderBy('requestOrder', this.requestsSorted, sid, beforeSid, false); },

    saveSymbols: function () {
      if (!this.masterReady_('symbols')) return;
      Store.set('symbols', this.symbols);
      this.rerender();
    },
    saveSettings: function () {
      Store.set('settings', this.settings);
      /* 除外姓を変更したら次の取込から効くよう即時反映 */
      if (window.ShiftImporters) window.ShiftImporters.setExcludeSurnames(this.settings.excludeSurnames || []);
    },
    saveRequests: function () {
      /* 二重の砦（未取得の月は書かない）。止めたことを必ず見せる＝無反応にしない。 */
      if (!this.monthReady_(this.ym)) { this.notReadyToast_(); return; }
      Store.set(this.reqKey(), this.requests);
    },

    /* ── ツールバー ── */
    bindToolbar: function () {
      var self = this;
      if (this._toolbarBound) return; /* 二重束縛防止（document/keydown・window/resize 等の重複登録を予防） */
      this._toolbarBound = true;
      /* ページを閉じる・再読み込みする時、まだ送っていない変更がある時だけブラウザの確認を出す（2026-10-19 本人指示）。
       * 文言はブラウザ既定（独自の文言は今のブラウザでは表示されない）。端末には保存済みなので、閉じても次に開いた時に送られる。 */
      window.addEventListener('beforeunload', function (e) {
        try {
          if (!Store.editMode || Store.unsentCount(false) === 0) return;
        } catch (eQ) { return; }
        e.preventDefault();
        e.returnValue = '';
        return '';
      });
      document.getElementById('ymPrev').addEventListener('click', function () {
        self.setYM(self.year, self.month - 1); self.rerender();
      });
      document.getElementById('ymNext').addEventListener('click', function () {
        self.setYM(self.year, self.month + 1); self.rerender();
      });
      var tabs = document.querySelectorAll('#viewTabs button');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].addEventListener('click', function (e) {
          var v = e.target.getAttribute('data-view');
          self.view = v;
          Store.setLocal('view', v);   /* 再読み込み後も同じタブを開く（dev-principles 原則11） */
          var all = document.querySelectorAll('#viewTabs button');
          for (var j = 0; j < all.length; j++) all[j].classList.remove('on');
          e.target.classList.add('on');
          var views = ['grid', 'requests', 'official', 'master'];
          for (var k = 0; k < views.length; k++) {
            document.getElementById('view-' + views[k]).classList.toggle('on', views[k] === v);
          }
          document.getElementById('layerBar').style.display = (v === 'grid') ? '' : 'none';
          /* シフト表へ戻る時は画面全体を先頭へ（長い画面で送った位置のまま戻ると、表の箱と日付・曜日の帯が上のバーの裏に潜るため・2026-11-30） */
          if (v === 'grid') { try { window.scrollTo(0, 0); } catch (eS) {} }
          self.rerender();
        });
      }
      this.restoreView();   /* 前回開いていたタブへ戻す（トップへ戻さない） */
      /* レイヤ/ドラフトはイベント委譲（ドラフトタブは動的生成のため）。
       * ドラフトタブの名称編集は、switchLayer→renderLayerBar が #draftTabs を innerHTML 再生成して
       * ノードが差し替わり、2クリック目が別ノードに当たってネイティブ dblclick が発火しないため、
       * ここで手動ダブルクリック検出する（data-layer 文字列でキー＝ノード差し替えに非依存）。 */
      document.getElementById('layerBar').addEventListener('click', function (e) {
        var t = e.target;
        var del = t.getAttribute && t.getAttribute('data-del');
        if (del) { e.stopPropagation(); self.deleteDraft(del); return; }
        var tab = t;
        while (tab && tab !== this && !(tab.getAttribute && tab.getAttribute('data-layer'))) tab = tab.parentNode;
        if (!(tab && tab.getAttribute && tab.getAttribute('data-layer'))) return;
        var lay = tab.getAttribute('data-layer');
        var isDraftTab = lay.indexOf('draft:') === 0 &&
          tab.classList && tab.classList.contains('drafttab') && !tab.classList.contains('autopt');
        if (isDraftTab) {
          var now = Date.now();
          var prev = self._lastDraftClick;
          if (prev && prev.lay === lay && (now - prev.t) < 350) {
            self._lastDraftClick = null;        /* 2クリック目＝名称編集（switchLayer はスキップ） */
            self.renameDraft(lay.slice(6));
            return;
          }
          self._lastDraftClick = { lay: lay, t: now };   /* 1クリック目＝従来どおりレイヤ切替 */
          self.switchLayer(lay);
          return;
        }
        self._lastDraftClick = null;            /* 非ドラフトタブ（予定/実績/行政提出用）は即切替 */
        self.switchLayer(lay);
      });
      var egSync = document.getElementById('egSync');
      if (egSync) egSync.addEventListener('click', function () { self.gotoMasterSettings('sync'); });
      var egImport = document.getElementById('egImport');
      if (egImport) egImport.addEventListener('click', function () { self.gotoMasterSettings('backup'); });
      /* ほかのアプリを別のタブで開く（2026-10-15・CSP の導入で onclick をやめた）。開く先は data-open-tab に書いた同じサイトの画面だけ */
      Array.prototype.forEach.call(document.querySelectorAll('[data-open-tab]'), function (b) {
        b.addEventListener('click', function () {
          var page = b.getAttribute('data-open-tab');
          if (/^[a-z0-9-]+\.html$/.test(page)) window.open(page, '_blank');
        });
      });
      document.getElementById('btnAddDraft').addEventListener('click', function () { self.createDraft(); });
      /* 月の受け渡し（2026-11-05） */
      var mx = document.getElementById('btnMonthExport');
      if (mx) mx.addEventListener('click', function () {
        var pkg = self.exportMonth();
        if (pkg) self.toast('📤 ' + self.year + '年' + self.month + '月（' + self.layerLabel(self.layer) + '）を書き出しました');
      });
      var mi = document.getElementById('monthImportFile');
      var ml = document.getElementById('btnMonthImportLabel');
      if (ml && mi) ml.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mi.click(); } });
      if (mi) mi.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) { self.confirmInfo('取り込めません', 'ファイルが大きすぎます（月の受け渡し用のファイルではないようです）'); return; }
        var rd = new FileReader();
        rd.onload = function () {
          var obj;
          try { obj = JSON.parse(String(rd.result).replace(/^\uFEFF/, '')); } catch (err) { self.confirmInfo('取り込めません', 'ファイルを読めませんでした（' + err.message + '）'); return; }
          self.importMonth(obj);
        };
        rd.readAsText(file);
      });
      document.getElementById('btnConfirmDraft').addEventListener('click', function () {
        if (self.layer.indexOf('draft:') === 0) self.confirmDraft(self.layer.slice(6));
      });
      document.getElementById('btnAuto').addEventListener('click', function () { self.runAuto(); });
      /* 月別ロック（確定）: チェック=この月を確定し名簿を凍結（編集不可）／外す=編集可。実績・行政提出もこの月の名簿に従う。 */
      var chkLock = document.getElementById('chkLock');
      if (chkLock) chkLock.addEventListener('change', function (e) { self.toggleLock(e.target.checked); });
      var btnMerge = document.getElementById('btnMergeStaff');
      if (btnMerge) btnMerge.addEventListener('click', function () { self.mergeMasterIntoMonth(); });
      document.getElementById('btnActual').addEventListener('click', function () { self.gotoLayer('actual'); });
      document.getElementById('btnFreee').addEventListener('click', function () { window.ShiftFreeeUI.openDialog(); });
      document.getElementById('btnPrint').addEventListener('click', function () { self.print(); });
      /* 印刷レイアウト切替（A3横＝従来1枚／A3縦2分割＝1〜15日・16〜末日の2枚）。端末ごとに保存。
       * 既定 'landscape'。値は applyPrintFit が読み split 印刷へ分岐する（settings.printSize は不変）。 */
      var printLayoutEl = document.getElementById('printLayout');
      if (printLayoutEl) {
        var savedPL = Store.getLocal('printLayout', 'landscape');
        var plBtns = printLayoutEl.querySelectorAll('button');
        for (var pli = 0; pli < plBtns.length; pli++) {
          (function (btn) {
            var v = btn.getAttribute('data-pl');
            if (v === savedPL) btn.classList.add('on'); else btn.classList.remove('on');
            btn.addEventListener('click', function () {
              Store.setLocal('printLayout', v);
              for (var k = 0; k < plBtns.length; k++) plBtns[k].classList.remove('on');
              btn.classList.add('on');
            });
          })(plBtns[pli]);
        }
      }
      document.getElementById('btnFit').addEventListener('click', function () {
        self.setFitScreen(!document.body.classList.contains('fitscreen'));
      });
      /* デイ固定（2026-12-02 本人指示）。起動時は、この端末に残した入り切りを戻す（真偽の true の時だけ入・ほかは切） */
      var bDayPin = document.getElementById('btnDayPin');
      if (bDayPin) {
        bDayPin.addEventListener('click', function () {
          self.setDayPin(!document.body.classList.contains('daypin'));
        });
        var dpSaved = false;
        try { dpSaved = Store.getLocal('daypin', false) === true; } catch (e) {}
        if (dpSaved) document.body.classList.add('daypin');
        try { self.applyDayPin(); } catch (e) {}
      }
      var bHs = document.getElementById('btnHiddenStaff');
      if (bHs) bHs.addEventListener('click', function () { self.openHiddenStaff_(); });
      var hsClose = document.getElementById('hsClose');
      if (hsClose) hsClose.addEventListener('click', function () { var d = document.getElementById('dlgHiddenStaff'); if (d && d.open) d.close(); });
      var hsList = document.getElementById('hsList');
      if (hsList) hsList.addEventListener('change', function (e) {
        var t = e.target;
        if (!t || t.type !== 'checkbox' || !t.getAttribute('data-sid')) return;
        var ok = false;
        var fsid = t.getAttribute('data-sid');
        try { ok = self.setStaffShown_(fsid, t.checked); } catch (er) { ok = false; }
        self.renderHiddenStaff_(fsid);   /* 保存できなかった時はチェックを元へ戻す（描き直しで今の状態を出す・止めた理由は各守りが知らせる） */
        void ok;
      });
      /* 表の拡大・縮小（2026-12-02 本人指示）。起動時はこの端末に残した倍率を戻す */
      try { self.bindGridZoom_(); } catch (e) {}
      /* 起動時に全体表示状態を復元 */
      if (Store.getLocal('fitscreen', false)) {
        document.body.classList.add('fitscreen');
        var fb = document.getElementById('btnFit');
        if (fb) { fb.classList.add('on'); fb.textContent = '🔍 通常表示'; }
      }
      window.addEventListener('resize', function () {
        if (document.body.classList.contains('fitscreen')) self.applyFitScreen();
      });
      /* 上の帯を畳む（2026-12-16 本人指示）。表の箱の高さは下の見張りが帯の高さの変化で測り直す */
      try { self.bindBarMin_(); } catch (e) {}
      this.watchGridBox_();
      document.getElementById('btnUndo').addEventListener('click', function () { self.undo(); });
      document.getElementById('btnRedo').addEventListener('click', function () { self.redo(); });
      document.getElementById('btnHistory').addEventListener('click', function () { self.showHistory(); });
      var bSave = document.getElementById('btnSave');
      if (bSave) bSave.addEventListener('click', function () { self.manualSave(); });
      this.updateHistButtons();
      document.addEventListener('keydown', function (e) {
        var mod = e.ctrlKey || e.metaKey;
        var k = (e.key || '').toLowerCase();
        /* Ctrl/Cmd+S は入力欄でも「今すぐ保存」にする（ブラウザの保存ダイアログを抑止） */
        if (mod && k === 's') { e.preventDefault(); self.manualSave(); return; }
        var tag = (e.target.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (!mod) return;
        if (k === 'z' && !e.shiftKey) { e.preventDefault(); self.undo(); }
        else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); self.redo(); }
      });
      /* ════════════════════════════════════════════════════════════════
         DO NOT DELETE: 非表示列(行)表示機能（重要機能・運用要件で永久保護）
         チェックボックスはツールバー(body.html #togHidden)に静的設置済。ここでは結線のみ。
         revealHidden は grid.js の行描画 (if(isHidden && !ctx.revealHidden) continue) と連動。
         リファクタ・整理時も絶対に削除・無効化しないこと（過去に複数回消失）。CLAUDE.md §0 参照。
         ════════════════════════════════════════════════════════════════ */
      var togHidden = document.getElementById('togHidden');
      if (togHidden) {
        togHidden.checked = !!this.revealHidden;
        togHidden.addEventListener('change', function (e) {
          self.revealHidden = e.target.checked;
          self.rerender();
        });
      }
      /* /DO NOT DELETE: 非表示列(行)表示機能 */
    },

    /* シフト表ビューに移動して指定レイヤへ切替（ツールバーの「実績」用） */
    gotoLayer: function (layer) {
      this.view = 'grid';
      Store.setLocal('view', 'grid');
      var tabs = document.querySelectorAll('#viewTabs button');
      for (var i = 0; i < tabs.length; i++) {
        tabs[i].classList.toggle('on', tabs[i].getAttribute('data-view') === 'grid');
      }
      var views = ['grid', 'requests', 'official', 'master'];
      for (var k = 0; k < views.length; k++) {
        document.getElementById('view-' + views[k]).classList.toggle('on', views[k] === 'grid');
      }
      document.getElementById('layerBar').style.display = '';
      this.switchLayer(layer); /* active表示は renderLayerBar(loadMonth内)が更新 */
    },

    switchLayer: function (layer) {
      var self = this;
      this.layer = layer;
      this.loadMonth();
      /* 編集用ドラフトは作成時に予定をコピー済みのため、ここでの自動シードは実績/行政提出のみ */
      var n = 0;
      for (var sid in this.sched.cells) { if (hasAny(this.sched.cells[sid])) n++; }
      if (n === 0 && (layer === 'actual' || layer === 'official')) {
        var srcLayer = layer === 'actual' ? 'plan' : 'actual';
        var src = this.getSched(srcLayer);
        var sn = 0;
        for (var s2 in src.cells) { if (hasAny(src.cells[s2])) sn++; }
        if (sn === 0 && layer === 'official') { srcLayer = 'plan'; src = this.getSched('plan'); }
        var sn2 = 0;
        for (var s3 in src.cells) { if (hasAny(src.cells[s3])) sn2++; }
        if (sn2 > 0 && !Store.editMode) {
          /* 閲覧モードでは自動シード（コピー作成）をしない＝アップロードも保存もしない */
          this.toast('👁 ' + LAYER_NAMES[layer] + 'は未入力です。編集モードにするとコピーを作成できます');
        } else if (sn2 > 0) {
          /* 自動シードは「書き込み」なので他の編集入口と同じ砦を通す。
           * 確認ダイアログを出す前に判定する＝［はい］を押してから無反応になるのを防ぐ。 */
          if (this.leaseGuard()) { this.rerender(); return; }
          this.confirm(LAYER_NAMES[layer] + 'レイヤは未入力です',
            LAYER_NAMES[srcLayer] + 'レイヤ（' + sn2 + '名分）をコピーして開始しますか？', function () {
              if (self.lockGuard()) return;   /* ロック中の月は実績/行政提出へ自動コピーしない */
              self.capture(LAYER_NAMES[srcLayer] + 'からコピー');
              var copy = JSON.parse(JSON.stringify(src));
              copy.meta = { basedOn: srcLayer, copiedAt: new Date().toISOString() };
              self.saveSched(layer, copy);
              self.loadMonth();
              self.rerender();
            });
        }
      }
      this.rerender();
    },

    /* ── 自動作成 ── */
    runAuto: function () {
      var self = this;
      if (this.leaseGuard()) return;
      if (this.lockGuard()) return;   /* ロック中の月は自動作成しない */
      var isDraft = this.layer.indexOf('draft:') === 0;
      if (this.layer !== 'plan' && !isDraft) {
        this.confirmInfo('自動作成', '自動作成は「予定」または「編集用」で実行してください。');
        return;
      }
      this.confirm('シフト自動作成',
        '空セルを自動提案で埋めます（既存の入力・希望休はそのまま保持されます）。\n対象: ' + this.layerLabel(this.layer) + '\nよろしいですか？',
        function () {
          var prevYm = self.month === 1 ? (self.year - 1) + '-12' : self.year + '-' + pad2(self.month - 1);
          var prevSched = Store.get('sched:' + prevYm + ':plan', null) || { cells: {} };
          var prevDays = new Date(self.month === 1 ? self.year - 1 : self.year, self.month === 1 ? 12 : self.month - 1, 0).getDate();
          /* 夜勤者は訪問の行（subCells['訪問']）に夜勤・有給などを入れる。自動作成は主セルしか見ないため、
           * 主セルが空で訪問の行に値がある日はその値を「入力済み」として渡し、作った後で主セルを元（空）に戻す
           * （反証レビュー 2026-12-02: 訪問の行の有給の日に夜勤や休みを重ねて入れていた） */
          var exist = {}, borrowed = [];
          for (var es in self.sched.cells) exist[es] = Object.assign({}, self.sched.cells[es]);
          var msList = self.monthStaff() || [];
          for (var ei = 0; ei < msList.length; ei++) {
            var est = msList[ei];
            if (!est || est.group !== 'night' || (est.mainDivision || '施設') !== '施設') continue;   /* 寄せる決まりと同じ対象（主区分が施設の夜勤者） */
            var vrow = ((self.sched.subCells || {})[est.id] || {})['訪問'] || {};
            for (var vd in vrow) {
              if (!vrow[vd]) continue;
              if (!exist[est.id]) exist[est.id] = {};
              if (exist[est.id][vd]) continue;
              exist[est.id][vd] = vrow[vd];
              borrowed.push([est.id, vd]);
            }
          }
          var r = window.ShiftAutoAssign.autoAssign({
            year: self.year, month: self.month, days: self.days,
            staff: self.staff, symbols: self.symbols, settings: self.settings,
            isVisible: function (st) { return self.isStaffVisible(st); },   /* 退職月より後の職員は自動作成の対象にしない */
            requests: self.requests, dailyNeeds: self.sched.dailyNeeds,
            monthNeeds: self.sched.monthNeeds,
            existingCells: exist,
            prevCells: prevSched.cells, prevDays: prevDays
          });
          for (var bi = 0; bi < borrowed.length; bi++) {
            var bc = r.cells[borrowed[bi][0]];
            if (bc) delete bc[borrowed[bi][1]];   /* 借りた値は主セルに残さない（訪問の行のまま） */
          }
          self.capture('自動作成');
          var tBefore = self.timeeDayCounts_(self.sched);
          self.sched.cells = r.cells;
          self.applyTimeeAutoChanged_(tBefore);   /* デイの人数が変わった日だけタイミー介・看を計算し直す（2026-12-10） */
          self.saveSched(self.layer, self.sched);
          self.rerender();
          var msg = r.report.length === 0 ? 'すべての条件を満たす提案を作成しました。'
            : '提案を作成しました。以下を確認してください:\n・' + reportMsgs(r.report).join('\n・');
          self.confirmInfo('自動作成 完了', msg);
        });
    },

    /* ── 印刷（用紙1枚に自動縮小・シフト表/行政提出の両ビュー対応） ── */
    print: function () {
      this.applyPrintFit();
      window.print();
    },
    /* 印刷直前のフィット計算。print()からもbeforeprint(Cmd/Ctrl+P)からも呼ぶ */
    /* 印刷タイトル(#printTitle)の実占有高(px)を印刷時の書式で実測する。
     * 画面既定は display:none（かつ 13px）で測れないため、計測の間だけ printsim を当てる。
     * 取得できない場合は実測相当の 30 を返す＝安全側（従来の 24 より用紙を超えにくい）。 */
    printTitleH_: function () {
      var pt = document.getElementById('printTitle');
      if (!pt) return 30;
      var hadSim = document.body.classList.contains('printsim');
      if (!hadSim) document.body.classList.add('printsim');
      var h = pt.offsetHeight + (parseFloat(getComputedStyle(pt).marginBottom) || 0);
      if (!hadSim) document.body.classList.remove('printsim');
      return (isFinite(h) && h > 0) ? h : 30;
    },

    /* ★倍率の実寸検算は「測り方」がブラウザで割れる（2026-08-13 事故の原因）。
     * zoom を当てた要素の getBoundingClientRect が何を返すかは実装で異なる:
     *   ・Chrome 128+ の標準化仕様 … 視覚寸法（zoom 0.5 なら高さも半分になる）
     *   ・旧仕様（同機能が無効な端末・WebKit系）… 実寸のまま。しかも罫線が1px未満に潰せないぶん
     *     倍率を下げるほど【増える】
     * 旧仕様の増加を「まだはみ出している」と読むと、縮小ループが上限回数ぶん空振りで縮み続け、
     * 倍率が約1/60まで潰れて表が用紙の左上の小さな塊になる（Windows Chrome で発生）。
     * 推測せず、実際に 0.5 を当てて確かめる。返り値 true=そのまま使える／false=倍率を掛けて直す。 */
    zoomRectIsVisual_: function (table) {
      try {
        var keep = table.style.zoom;
        /* 基準は必ず等倍で取る。呼び出し時点で既に倍率が乗っていること（分割印刷の幅検算など）が
         * あり、その値を基準にすると比が狂って判定を誤る。 */
        table.style.zoom = '1';
        var h0 = table.getBoundingClientRect().height;
        table.style.zoom = '0.5';
        var h1 = table.getBoundingClientRect().height;
        table.style.zoom = keep;
        if (!(h0 > 0) || !(h1 > 0)) return true;   /* 測れない＝縮小ループ側が不正値で止まる（従来動作） */
        return h1 < h0 * 0.75;                     /* 半分側へ動いていれば視覚寸法 */
      } catch (e) { return true; }
    },
    /* 倍率 zz を当てた時に【紙に出る寸法】を返す測定器を作る（dim='height'|'width'）。
     * 上の判定で実装差を吸収するため、どのブラウザでも同じ意味の値が返る。
     * ※呼び出し側が printsim を当てた状態で使うこと（印刷と同一寸法で測るため）。 */
    visualProbe_: function (table, dim) {
      var visual = this.zoomRectIsVisual_(table);
      return function (zz) {
        table.style.zoom = zz.toFixed(3);
        var r = table.getBoundingClientRect();
        var v = (dim === 'width') ? r.width : r.height;
        return visual ? v : v * zz;
      };
    },
    /* 縮小ループに許す下限。ループの役目は zoom 後の丸め誤差（実測で数%）の吸収であって、
     * 倍率を何分の一にもすることではない。測り方が壊れても被害をここで頭打ちにする。 */
    shrinkFloor_: function (zoom) { return zoom * 0.85; },
    PRINT_ROW_ROUND_PX: 0.75,   /* 紙の割り付けで1行あたり伸びうる高さ（切り上げの最大1px） */

    applyPrintFit: function () {
      /* A3縦2分割モード(グリッドビューのみ)。専用経路へ分岐し、A3横の既存ロジックには一切触れない。
       * printsplit クラスで split 時のみ #printTitle を隠す（各ページは表内 splittitle で識別）。 */
      var split = (Store.getLocal('printLayout', 'landscape') === 'split' && this.view === 'grid');
      document.body.classList.toggle('printsplit', split);
      try { this.syncSymTimes_(); } catch (e) {}   /* 記号の時間の1行をビューに合わせる（Cmd/Ctrl+P の道も通る） */
      if (split) { this.applyPrintFitSplit(); return; }
      var size = this.settings.printSize || 'A3 landscape';
      var style = document.getElementById('pageStyle');
      if (!style) {
        style = document.createElement('style');
        style.id = 'pageStyle';
        document.head.appendChild(style);
      }
      style.textContent = '@page { size: ' + size + '; margin: 5mm; }';   /* 余白を詰めて用紙いっぱいに最大化 */
      var fit = document.getElementById('fitStyle');
      if (!fit) {
        fit = document.createElement('style');
        fit.id = 'fitStyle';
        document.head.appendChild(fit);
      }
      /* 印刷対象テーブルをビューに応じて選ぶ */
      var sel, table, useSim;
      if (this.view === 'official') {
        sel = '#officialTable'; table = document.querySelector('#officialTable table'); useSim = false;
      } else {
        sel = '#gridWrap'; table = document.querySelector('#gridWrap table.sheet'); useSim = true;
      }
      var isA3 = size.indexOf('A3') >= 0;
      var pxW = ((isA3 ? 420 : 297) - 10) * 96 / 25.4;   /* 余白5mm×2＝印字域(横) */
      var pxH = ((isA3 ? 297 : 210) - 10) * 96 / 25.4;   /* 印字域(縦) */
      /* グリッドビューは印刷用に「可視列のみ」のDOMへ再レンダ（grouphead等を days+2 に＝実@media
       * printでも月末で収束）。さらに、表の行高から「A3横を縦横とも埋める日付列幅」を逆算して
       * 列を広げる＝等方zoomで歪まず用紙いっぱいに最大化（文字は伸ばさない）。afterprintで復帰。 */
      /* 印刷タイトル(#printTitle)の実占有高。従来は 24 のハードコードだったが、実測は
       * 内容24px + margin-bottom 6px = 30px で【6px 過小】＝その分だけ表が用紙をはみ出す方向に
       * 効いていた（2026-07-24 の原因調査で判明）。印刷時の書式は @media print にしか無いため、
       * 計測の間だけ printsim を当てて実測する（printsim 側へ同じ書式を同期済み）。 */
      var titleH = this.printTitleH_();
      if (useSim) {
        Grid.render(this.gridCtx(), true);               /* 1パス目: 既定幅で行高を測る */
        table = document.querySelector('#gridWrap table.sheet');
        document.body.classList.add('printsim');
        var hgt0 = table.scrollHeight;
        document.body.classList.remove('printsim');
        var wantW = pxW * hgt0 / (pxH - titleH);         /* この行高でA3横を埋める表幅 */
        var dcw = Math.round((wantW - 156) / Math.max(1, this.days));   /* 156=氏名100+区分56 */
        if (dcw < 44) dcw = 44; if (dcw > 220) dcw = 220;   /* 上限220: 31名×3区分行など背の高い表でも横を埋める */
        Grid.render(this.gridCtx(), true, dcw);          /* 2パス目: 算出した日付列幅で再レンダ */
        table = document.querySelector('#gridWrap table.sheet');
      }
      var zoom = 1, w = 1, hgt = 1;
      if (table) {
        if (useSim) document.body.classList.add('printsim'); /* 印刷時と同じ寸法(padding等)で実測 */
        w = table.scrollWidth; hgt = table.scrollHeight;
        if (useSim) document.body.classList.remove('printsim');
        /* 行政提出の画面は、1枚目に表の下の指標・人員基準・利用者数の欄も載る（2026-10-16 様式1の形）。
         * 1つ目の表だけで高さを決めると、職員が多い月に下の欄が2枚目へ送られる（反証レビュー指摘・31名で実測）。
         * 縮むのは表（zoom は表にだけ掛かる）なので、表の合計の高さと、表でない部分の高さを分けて勘定する。
         * シフト記号表（.offsym）は2枚目なので数えない。下の欄が無い時・職員が少ない時は今までどおり（幅で決まる） */
        var pageH = pxH - titleH, tabH = hgt;
        /* 紙に刷る時、ブラウザは行ごとの高さを切り上げてページに割り付ける（行の多い表で合わせて1行分ほど伸び、
         * 最後の職員が2枚目へ送られていた・2026-12-02 本人の報告「あと1行分はみ出る」）。行の数×PRINT_ROW_ROUND_PX を先に引いておく */
        var rowRound = useSim ? table.querySelectorAll('tr').length * (this.PRINT_ROW_ROUND_PX || 0) : 0;
        pageH -= rowRound;
        if (!useSim) {
          var offEl = document.getElementById('officialTable'), symEl = offEl ? offEl.querySelector('.offsym') : null;
          if (offEl) {
            var allTabs = offEl.querySelectorAll('table'), sumTab = 0;
            for (var ti = 0; ti < allTabs.length; ti++) { if (!symEl || !symEl.contains(allTabs[ti])) sumTab += allTabs[ti].offsetHeight; }
            var firstPageH = symEl ? (symEl.getBoundingClientRect().top - offEl.getBoundingClientRect().top) : offEl.scrollHeight;
            var nonTab = Math.max(0, firstPageH - sumTab);
            if (sumTab > 0 && nonTab < pageH * 0.6) { pageH = pageH - nonTab; tabH = sumTab; }
          }
        }
        /* 等方zoomで用紙へフィット（列幅を広げてあるので横も埋まる）。上限1.6で拡大も許可。 */
        zoom = Math.min(1.6, pxW / w, pageH / tabH) * 0.99;
      }
      var z = zoom.toFixed(3);
      /* ★実寸検算（2026-07-24 追加）: 上の zoom は「高さ×倍率」という【計算値】でしかない。
       * 実測では zoom 適用後の実描画高が計算値より最大 +46px 大きくなり、31名(93区分行)で
       * A3横の印字域を 35px 超過して最終行が2枚目へ送られた（10〜25名は ±26px 以内で顕在化しない）。
       * 原因は行高・文字metricsが zoom 後に行ごとへ丸められ、行数ぶん誤差が積み上がること。
       * ここで【実際に zoom を当てて測り、収まるまで縮める】＝計算値を信じない。
       * 収まっている場合は初回測定で確定＝従来の倍率のまま（既存の印刷結果は変わらない）。
       * 収束ロジックは PF.shrinkZoomToFit（純粋関数・単体テスト済）が正。
       * ※ official ビューは printsim を使わず実寸経路が別のため対象外（従来どおり）。 */
      if (useSim && table) {
        document.body.classList.add('printsim');
        /* 測り方の実装差は visualProbe_ が吸収し、それでも収束しない時は床(既定=計算値の85%)で止める */
        var fitRes = PF.shrinkZoomToFit(zoom, this.visualProbe_(table, 'height'),
          pxH - titleH - rowRound, 8, this.shrinkFloor_(zoom));
        table.style.zoom = '';            /* 画面表示へ影響を残さない（印刷指定は下の fitStyle が担う） */
        document.body.classList.remove('printsim');
        zoom = fitRes.zoom;
        z = zoom.toFixed(3);
        if (fitRes.floored) {
          this.toast('⚠ 印刷倍率の自動調整が下限で止まりました。用紙からはみ出す可能性があります（職員数が多い・行が高い場合）');
        }
        /* 横の余りを日付列の幅で埋める（2026-12-03 本人の報告「まだ1枚に収まらない」）。
         * 高さで倍率が決まると表は紙の横幅より細く（縦長ぎみに）なる。印刷の画面で用紙が A4 などA3 より小さいと、
         * Chrome は表を紙の横幅に合わせて縮めるため、縦長ぎみの表は下がはみ出した（用紙 A4・余白「最小」で2行）。
         * 倍率（字と行の高さ）は変えずに列だけ広げ、表の形を紙の形にそろえる。広げて高さか幅が超える時は元の幅に戻す。 */
        if (!fitRes.floored && dcw) {
          var limitH = pxH - titleH - rowRound;
          document.body.classList.add('printsim');
          var natW = table.scrollWidth;
          var add = Math.floor((pxW * 0.99 / zoom - natW) / Math.max(1, this.days));
          var dcw2 = Math.min(220, dcw + add);
          document.body.classList.remove('printsim');
          if (add >= 1 && dcw2 > dcw) {
            Grid.render(this.gridCtx(), true, dcw2);
            table = document.querySelector('#gridWrap table.sheet');
            document.body.classList.add('printsim');
            var okW = this.visualProbe_(table, 'width')(zoom) <= pxW;
            var okH = this.visualProbe_(table, 'height')(zoom) <= limitH;
            table.style.zoom = '';
            document.body.classList.remove('printsim');
            if (!(okW && okH)) {
              Grid.render(this.gridCtx(), true, dcw);
              table = document.querySelector('#gridWrap table.sheet');
            }
          }
        }
      }
      /* 用紙に出す前の最終検算（2026-08-13 追加）: A3横は最大構成（31日×日付列220px）でも 0.22、
       * 縦方向も 100名規模で 0.2 程度までしか下がらない。0.10 未満は計測が壊れた時にしか起こらない値で、
       * そのまま刷ると「用紙の左上に潰れた黒い塊」が出て紙が無駄になる。読める大きさで刷って知らせる。 */
      if (!(zoom >= 0.10)) {
        this.toast('⚠ 印刷倍率を正しく計算できませんでした。読める大きさで印刷します（複数ページになる場合があります）');
        zoom = 0.10;
        z = zoom.toFixed(3);
      }
      var tableSel = (this.view === 'official') ? '#officialTable table' : '#gridWrap table.sheet';
      /* zoom はレイアウトboxごと縮尺＝印刷エンジンの用紙合わせによる二重縮小・白紙化を回避。
       * transform:none で全体表示(fitscreen)のインライン transform を打ち消し二重縮尺を防ぐ。 */
      fit.textContent = '@media print {' +
        ' ' + sel + ' { overflow: visible; max-height: none; }' +
        ' ' + tableSel + ' { zoom: ' + z + ' !important; transform: none !important; }' +
        '}';
    },

    /* A3縦・前半後半分割の印刷フィット（グリッドビュー専用・既存A3横ロジックに非干渉）。
     * 1枚目=氏名+1〜15日 / 2枚目=氏名+16〜末日 を各A3縦ページへ個別zoomで最大化し、2枚目に改ページ。
     * afterprint の rerender() で通常DOM（単一テーブル・全列）へ自動復帰する。 */
    applyPrintFitSplit: function () {
      var style = document.getElementById('pageStyle');
      if (!style) { style = document.createElement('style'); style.id = 'pageStyle'; document.head.appendChild(style); }
      style.textContent = '@page { size: A3 portrait; margin: 5mm; }';
      var fit = document.getElementById('fitStyle');
      if (!fit) { fit = document.createElement('style'); fit.id = 'fitStyle'; document.head.appendChild(fit); }
      /* A3縦の印字域(px)。横297mm・縦420mm − 余白5mm×2。 */
      var pxW = (297 - 10) * 96 / 25.4;
      var pxH = (420 - 10) * 96 / 25.4;
      var margin = 24;   /* 安全マージン（landscapeと同係数） */
      /* 1パス目: 既定幅で2表を出し行高を測る（両表は同一行集合＝高さほぼ同じ）。後半=最大列(days-15)
       * を基準に、A3縦の幅を埋める日付列幅 dcw を行高から逆算（landscapeと同方式・歪まず最大化）。 */
      Grid.renderSplit(this.gridCtx(), 52);
      document.body.classList.add('printsim');
      var t0 = document.querySelector('#gridWrap table.sheet');
      var hgt0 = t0 ? t0.scrollHeight : 1;
      document.body.classList.remove('printsim');
      var colsMax = Math.max(15, this.days - 15);
      var wantW = pxW * hgt0 / (pxH - margin);
      var dcw = Math.round((wantW - 156) / Math.max(1, colsMax));   /* 156=氏名100+区分56 */
      if (dcw < 44) dcw = 44; if (dcw > 220) dcw = 220;
      /* 2パス目: 算出幅で再描画し、各表を個別に実測→各ページに個別zoom（前半/後半で列数が違うため）。 */
      Grid.renderSplit(this.gridCtx(), dcw);
      /* printsim は #toolbar・.layerbar・.pcol 等を display:none にする計測専用クラス。
       * 途中で例外が出たまま抜けると【ツールバーが消えた分割用DOMのまま画面が固まる】ため
       * 必ず解除する（finally）。分割用DOMは bind() を通しておらず編集もできない状態になる。 */
      var ra, rb;
      document.body.classList.add('printsim');
      try {
        ra = this.fitZoom_(document.querySelector('#gridWrap .psplit-a table.sheet'), pxW, pxH, margin);
        rb = this.fitZoom_(document.querySelector('#gridWrap .psplit-b table.sheet'), pxW, pxH, margin);
      } finally {
        document.body.classList.remove('printsim');
      }
      var za = ra.z, zb = rb.z;
      /* 縮小の反復上限に達しても収まらなかった場合。「必ず2枚」が要件なので黙って刷らせない。 */
      if (!ra.fits || !rb.fits) {
        this.toast('⚠ 用紙に収まりきりませんでした。3枚目が出る可能性があります（職員数が多すぎるか、行が高すぎます）');
      }
      fit.textContent = '@media print {' +
        ' #gridWrap { overflow: visible; max-height: none; }' +
        ' #gridWrap .psplit-a table.sheet { zoom: ' + za + ' !important; transform: none !important; }' +
        ' #gridWrap .psplit-b table.sheet { zoom: ' + zb + ' !important; transform: none !important; }' +
        ' #gridWrap .psplit-b { break-before: page; page-break-before: always; }' +
        '}';
    },
    /* 表を印字域(pxW×pxH−margin)へ収める等方zoom倍率(文字列・上限1.6/0.99係数)。表が無ければ '1.000'。
     *
     * ★実寸検算（2026-08-03 追加・A3横 applyPrintFit と同じ考え方）:
     * 計算値 min(pxW/w, avail/h) は「高さ×倍率」でしかなく、CSS zoom は行高・文字metricsを行ごとに
     * 丸めるため実描画高と一致しない。A3横では31名(93区分行)で実測が計算値より46px大きくなり、
     * 最終行が次ページへ送られた実績がある(2026-07-24)。分割印刷は【必ず2枚】が要件で、しかも
     * 人数確認欄3行を足して余裕が減ったため、ここでも「実際に当てて測り、収まるまで縮める」。
     * 収まっている場合は初回測定で確定＝倍率は計算値のまま（既存の印刷結果は変わらない）。
     *
     * 高さと幅の【両方】を検算する。印刷時は #gridWrap を overflow:visible にしているため、
     * 横にはみ出すとブラウザは横方向にもページを作る＝「必ず2枚」が崩れる。等方zoomなので
     * 幅で縮めれば高さも収まったままになる（順序は高さ→幅で、幅の回で更に縮むことはあっても戻らない）。
     * 収束は PF.shrinkZoomToFit（純粋関数・単体テスト済）に委ね、測る対象だけを差し替える。
     *
     * 返り値 { z: 倍率(文字列), fits: 収まったか }。fits=false は用紙超過＝呼び出し側が現場へ知らせる。
     * ※呼び出し側が printsim を当てた状態で呼ぶこと（印刷と同一寸法で測るため）。 */
    fitZoom_: function (table, pxW, pxH, margin) {
      if (!table) return { z: '1.000', fits: true };
      var w = table.scrollWidth, hgt = table.scrollHeight;
      if (!(w > 0) || !(hgt > 0)) return { z: '1.000', fits: true };
      var availH = pxH - margin;
      var z = Math.min(1.6, pxW / w, availH / hgt) * 0.99;
      /* PF が読めない環境では検算を諦めて計算値を返す（従来挙動）。ここで投げると
       * 呼び出し側の printsim 解除に到達せず、画面がツールバーごと消えたまま固まる。 */
      if (!PF || typeof PF.shrinkZoomToFit !== 'function') return { z: z.toFixed(3), fits: true };
      var fits = true;
      /* 床は「計算値の85%」で固定する（高さ→幅の2段でも合計85%までしか縮まない）。
       * 測り方が壊れた端末で倍率が潰れて用紙の隅に印刷される事故を防ぐ（2026-08-13） */
      var floor = this.shrinkFloor_(z);
      try {
        var rh = PF.shrinkZoomToFit(z, this.visualProbe_(table, 'height'), availH, 8, floor);
        /* 幅は高さで確定した倍率から検算する。既に収まっていれば0回＝倍率は変わらない */
        var rw = PF.shrinkZoomToFit(rh.zoom, this.visualProbe_(table, 'width'), pxW, 8, floor);
        z = rw.zoom;
        fits = rh.fits && rw.fits;
      } catch (e) {
        fits = true;   /* 測れない＝計算値のまま（従来挙動）。警告は出さない */
      }
      table.style.zoom = '';   /* 画面表示へ影響を残さない（印刷指定は fitStyle が担う） */
      return { z: z.toFixed(3), fits: fits };
    },

    /* ── ダイアログ ── */
    bindDialogs: function () {
      var self = this;
      this._confirmCb = null;
      this._confirmCbNo = null;
      document.getElementById('dlgConfirmYes').addEventListener('click', function () {
        document.getElementById('dlgConfirm').close();
        var cb = self._confirmCb; self._confirmCb = null; self._confirmCbNo = null;
        if (cb) cb();
      });
      document.getElementById('dlgConfirmNo').addEventListener('click', function () {
        var cbNo = self._confirmCbNo;
        self._confirmCb = null; self._confirmCbNo = null;
        document.getElementById('dlgConfirm').close();
        /* 「はい／いいえ」で別々の処理が必要な選択（例: この端末の版で置き換える／サーバー版を採用）用。
         * 省略時は従来どおり「閉じるだけ」＝既存の呼び出しは挙動不変。 */
        if (cbNo) cbNo();
      });
    },
    /* 2択ダイアログのボタンを既定（キャンセル／OK）へ戻す。
     * 「開く直前」に必ず通す＝Escで閉じた場合も含め、前回のラベルが次の確認へ漏れない。 */
    resetConfirmButtons_: function () {
      var no = document.getElementById('dlgConfirmNo');
      var yes = document.getElementById('dlgConfirmYes');
      var row = document.getElementById('dlgConfirmBtns');
      if (no) { no.textContent = 'キャンセル'; no.className = 'act ghost'; }
      if (yes) { yes.textContent = 'OK'; yes.className = 'act'; }
      if (row) row.classList.remove('wide2');
    },
    /* opts（省略可）= {yesLabel, noLabel, danger}。指定時だけ「同じ大きさの横長ボタン2つ」に切り替える。
     * 本文を読まなくてもラベルだけで選べる確認（例: 閲覧モード維持／強制引継）用。 */
    confirm: function (title, msg, cb, cbNo, opts) {
      this.resetConfirmButtons_();
      document.getElementById('dlgConfirmTitle').textContent = title;
      document.getElementById('dlgConfirmMsg').textContent = msg;
      document.getElementById('dlgConfirmNo').style.display = '';
      if (opts) {
        var no = document.getElementById('dlgConfirmNo');
        var yes = document.getElementById('dlgConfirmYes');
        var row = document.getElementById('dlgConfirmBtns');
        if (opts.noLabel && no) no.textContent = opts.noLabel;
        if (opts.yesLabel && yes) yes.textContent = opts.yesLabel;
        /* 既定側（青）はキャンセル相当の No に置く＝取り返しのつく方を押しやすくする */
        if (no) no.className = 'act';
        if (yes && opts.danger) yes.className = 'act danger2';
        if (row) row.classList.add('wide2');
      }
      this._confirmCb = cb;
      this._confirmCbNo = cbNo || null;
      document.getElementById('dlgConfirm').showModal();
    },
    confirmInfo: function (title, msg) {
      this.resetConfirmButtons_();
      document.getElementById('dlgConfirmTitle').textContent = title;
      document.getElementById('dlgConfirmMsg').textContent = msg;
      document.getElementById('dlgConfirmNo').style.display = 'none';
      this._confirmCb = null;
      this._confirmCbNo = null;
      document.getElementById('dlgConfirm').showModal();
    },

    /* 手動保存（💾ボタン / Ctrl・Cmd+S）。編集中セルを確定→localStorageは即保存済み→クラウドへ即時flush。
     * 同期先未設定でも端末には保存される（その旨を表示）。 */
    manualSave: function () {
      var self = this;
      /* 編集中の入力を確定（blurで各ハンドラがStore.setを呼ぶ＝確実に保存対象へ） */
      try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e0) {}
      var btn = document.getElementById('btnSave');
      function flash(msg) {
        if (!btn) return;
        if (self._saveFlashT) clearTimeout(self._saveFlashT);
        btn.textContent = msg;
        btn.classList.add('saving');
        self._saveFlashT = setTimeout(function () {
          btn.textContent = btn.getAttribute('data-label') || '💾 保存';
          btn.classList.remove('saving');
        }, 1800);
      }
      /* 閲覧モードでは端末にもサーバにも書かない＝「保存しました」と言ってはいけない（誤解が事故になる） */
      if (!Store.editMode) {
        flash('👁 閲覧モード');
        try { if (this.openBarForHint_) this.openBarForHint_(); } catch (eB) {}
        this.toast('👁 閲覧モードのため送信されません（右上の「✎ 編集」をオンにしてください）');
        return;
      }
      var p = Store.pushQueued();
      if (p && p.then) {
        p.then(function (r) {
          if (r === 'viewonly') { flash('👁 閲覧モード'); return; }
          if (r === 'leasecheck') { flash('⟳ 編集権を確認中'); return; }
          if (r === 'locklost') { flash('⚠ 編集権を確認してください'); return; }
          flash(r === 'nosync' ? '✓ 端末に保存' : '✓ 保存しました');
        }, function () { flash('✓ 端末に保存'); });
      } else {
        flash('✓ 保存しました');
      }
    },

    /* ══════════════════════════════════════════════════════════════
     * 編集モード（サーバー発行の編集権リース・2026-08-17）
     * 同時に書けるのは1台だけ。閲覧端末はアップロードせず、60秒ごとに取得だけする。
     * サーバー未対応（旧GAS）では「共有ロックなしの劣化モード」で従来どおり動く。
     * ══════════════════════════════════════════════════════════════ */

    /* タブ固有ID（sessionStorage＝タブを閉じれば消える）。同一端末の2タブ同時編集を防ぐ鍵。
     * 使えない環境（プライベートモード等）では都度乱数＝編集を止めない（安全側は排他サーバーが担う）。 */
    tabId_: function () {
      try {
        var id = sessionStorage.getItem('shiftapp:tabId');
        if (!id) {
          id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
          sessionStorage.setItem('shiftapp:tabId', id);
        }
        return id;
      } catch (e) {
        return 't' + Math.random().toString(36).slice(2, 8);
      }
    },

    /* 閲覧モードの編集ガード（lockGuard と同型: true が返ったら呼び出し側は処理を中止する）。 */
    leaseGuard: function () {
      if (!Store.editMode) {
        try { if (this.openBarForHint_) this.openBarForHint_(); } catch (eB) {}   /* 畳んだ帯の中の「✎ 編集」を見せる（2026-12-16） */
        this.toast('👁 閲覧モードです。編集するには右上の「✎ 編集」をオンにしてください');
        return true;
      }
      /* 編集の入口はほぼ全てここを通る＝編集操作そのものを「無操作タイマー」の操作として数える。
       * 月の未取得より先に数える＝バナーと格闘している最中に無操作30分の自動解除が走らない。 */
      this.markActivity_();
      /* 表示中の月をサーバから取得できていない間は編集させない（古い/空の内容でサーバを上書きしない）。
       * マスタ画面（職員・記号・設定・freee）は月別キーを書かないので巻き添えにしない。 */
      if (this.view !== 'master' && !this.monthReady_(this.ym, this.layer)) {
        this.notReadyToast_();
        return true;
      }
      return false;
    },

    /* ── 無操作での自動解除（2026-08-18）──
     * 従来は「タブを表示していれば無期限に延長」だったため、席を離れた端末が編集権を持ち続けた。
     * 最終操作からの経過で判定する（判定そのものは editlock.js の idleState＝純関数）。 */

    /* 最終操作時刻の更新。編集モード中だけ記録する（閲覧中は解除するものが無い）。 */
    markActivity_: function () {
      if (!Store.editMode) return;
      this._lastActivityAt = Date.now();
      this._idleWarned = false;   /* 操作があった＝予告はやり直せる */
    },

    /* 操作の検出。mousemove は含めない（通りすがりのポインタで延長されると30分が形骸化する）。
     * wheel/scroll は連続発火するため1秒に1回へ間引く。capture＝途中で止められる経路でも拾う。 */
    bindActivity_: function () {
      var self = this;
      if (this._activityBound) return;
      this._activityBound = true;
      if (typeof document === 'undefined' || !document.addEventListener) return;
      function mark() { self.markActivity_(); }
      var throttled = false;
      function markThrottled() {
        if (throttled) return;
        throttled = true;
        setTimeout(function () { throttled = false; }, 1000);
        self.markActivity_();
      }
      /* Pointer Events 非対応の旧Safari（iOS12以前のiPad等）ではタップを拾えないため、
       * その端末に限り mousedown/touchstart で代替する（対応端末では二重に数えない）。 */
      if (typeof window !== 'undefined' && window.PointerEvent) {
        document.addEventListener('pointerdown', mark, true);
      } else {
        document.addEventListener('mousedown', mark, true);
        document.addEventListener('touchstart', mark, true);
      }
      document.addEventListener('keydown', mark, true);
      /* options オブジェクト非対応の旧ブラウザでは truthy＝capture として解釈される（passive が効かないだけ） */
      document.addEventListener('wheel', markThrottled, { capture: true, passive: true });
      document.addEventListener('scroll', markThrottled, { capture: true, passive: true });
    },

    /* 無操作の監視。戻り値 true＝解除処理に入った（呼び出し側はリース延長を行わない）。 */
    idleTick_: function () {
      if (!Store.editMode) return false;
      var EL = window.ShiftEditLock;
      if (!EL || typeof EL.idleState !== 'function') return false;   /* 判定できない＝従来どおり延長する */
      /* 印刷中・印刷シミュレーション中は予告も解除もしない。用紙の測定中に閲覧モードへ落ちると
       * 再描画が走り、印刷物と画面が食い違う。次のtickへ持ち越す。 */
      if (this._printing) return false;
      if (typeof document !== 'undefined' && document.body && document.body.classList &&
          document.body.classList.contains('printsim')) return false;
      if (this._idleReleasing) return true;                          /* 解除処理が進行中＝二重に走らせない */
      if (!this._lastActivityAt) this._lastActivityAt = Date.now();  /* 起点が無い（編集モード復元直後等）＝ここから測る */
      var st = EL.idleState(this._lastActivityAt, Date.now());
      if (st === 'active') { this._idleWarned = false; return false; }
      if (st === 'warn') {
        if (!this._idleWarned) {
          this._idleWarned = true;
          this.toast('まもなく編集モードを解除します（続けるには画面を操作してください）');
        }
        return false;
      }
      this.idleRelease_();
      return true;
    },

    /* 無操作30分での自動解除。未送信を送り切れた時だけ編集権を返す。
     * 送れないまま閲覧モードへ落とすと、厳格モードのサーバーでは以後この端末から送信できず
     * 未送信の編集が行き場を失う＝データ保全を優先して編集モードを維持する。 */
    idleRelease_: function () {
      var self = this;
      var tog = document.getElementById('togEdit');
      this._idleReleasing = true;
      if (tog) tog.disabled = true;
      /* 入力途中のセルを確定させてから送る（打ちかけの内容を取り残さない） */
      try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
      function finish() {
        Store.editMode = false;
        self._offlineEdit = false;
        self._idleReleasing = false;
        self._idleWarned = false;
        if (tog) tog.disabled = false;
        self.setEditModeUI_(false);
        /* 自分が手放した＝「◯◯が編集中」は消す（実際の保持者は取り直して反映する） */
        self.afterSelfRelease_();
        self.toast('無操作が30分続いたため編集モードを解除しました');
      }
      function keep(msg) {
        self._idleReleasing = false;
        self._idleWarned = false;
        self._lastActivityAt = Date.now();   /* 次の判定まで間を置く＝毎分の再試行で通信が張り付かない */
        if (tog) { tog.disabled = false; tog.checked = true; }
        self.toast(msg);
      }
      /* 過渡状態（編集権の確認中・別の送信が進行中）。まだ「未送信が残っている」と判断できないので、
       * 理由を語らずフラグだけ戻して次のtick（60秒後）にやり直す。無操作の起点は動かさない
       * ＝ここで起点を更新すると、確認が済んだ頃には解除の機会が30分先へ流れてしまう。 */
      function pending() {
        self._idleReleasing = false;
        if (tog) { tog.disabled = false; tog.checked = true; }
      }
      /* 送信中に他端末が引き継いだ: 退避・降格・通知は handleLockLost が行う（重ねて通知しない）。
       * こちらはフラグだけ戻す（releaseLease 側の locklost 分岐と同型）。 */
      function detach() {
        self._idleReleasing = false;
        self._idleWarned = false;
        if (tog) tog.disabled = false;
      }
      /* 送り切れたか。nosync（同期未設定）・readonly（閲覧専用トークン）は送る相手がいないため送信済み扱い。 */
      function sentAll_(r) {
        if (r === 'nosync' || r === 'readonly') return true;
        if (r !== 'ok' && r !== 'empty') return false;
        if (!Store.queue) return true;
        /* 止めたキーは2種類ある（どちらも _guardBlocked）。
         * データ保護で止めたキーは内容を退避済み＝この端末から送るものは無い。これを「未送信」として数えると
         * 自動解除が永久に完了せず、編集権が返らないまま他端末が強制引継しか選べなくなるので数えない。
         * 保存先が受け付けずに止めたキー（badkey・rejectedQueuedKeys）は退避しておらず、内容はこの端末にしか無い
         * ＝未送信として数え、残っている間は編集権を返さない（本人が編集モードを切る時に退避の確認へ進む）。 */
        var rej = Store.rejectedQueuedKeys ? Store.rejectedQueuedKeys() : [];
        if (rej.length) return false;
        var ks = Store.queue.keys(), qi;
        for (qi = 0; qi < ks.length; qi++) {
          if (Store._guardBlocked && Store._guardBlocked[ks[qi]]) continue;
          return false;
        }
        return true;
      }
      /* 送るものが無い時は push を撃たない。リースがローカル失効している状態で push を通すと、
       * 送信前の編集権チェックが空きリースを取り直し、離席した端末がロックを握り直す
       * ＝この機能の目的と逆になる（未送信がある時だけは、送信のために取り直す必要がある）。 */
      var hasQueued = !!(Store.queue && Store.queue.size() > 0);
      return (hasQueued ? Store.pushQueued() : Promise.resolve('empty')).then(function (r) {
        if (r === 'leasecheck' || r === 'busy') { pending(); return null; }
        if (r === 'locklost') { detach(); return null; }
        if (!sentAll_(r)) {
          var rejK = Store.rejectedQueuedKeys ? Store.rejectedQueuedKeys() : [];
          keep(rejK.length ? '保存先が受け付けない変更が端末に残っているため編集モードを維持しています（管理者に知らせてください）'
            : (r === 'forbidden' ? 'この端末のアカウントでは保存できない変更が残っているため編集モードを維持しています（管理者に知らせてください）'
              : '未送信があるため編集モードを維持しています（通信状況を確認してください）'));
          return null;
        }
        if (Store.lockCapable !== true || !Store.lease) { finish(); return null; }   /* 劣化モード＝返すリースが無い */
        return Store.releaseLease().then(function (rr) {
          if (rr && !rr.ok && String(rr.error) === 'locklost') {
            /* すでに他端末へ引き継がれていた＝退避・降格・通知は handleLockLost に任せる（重ねて通知しない） */
            self._idleReleasing = false;
            self._idleWarned = false;
            if (tog) tog.disabled = false;
            return Store.handleLockLost();
          }
          if (rr && !rr.ok) self.toast('編集権の返却に失敗しました（30分で自動的に失効します）');
          finish();
          return null;
        });
      }).catch(function () {
        keep('未送信があるため編集モードを維持しています（通信状況を確認してください）');
      });
    },

    bindEditLock: function () {
      var self = this;
      if (this._editLockBound) return;   /* 二重束縛防止（bindToolbar と同じ流儀） */
      this._editLockBound = true;
      var tog = document.getElementById('togEdit');
      if (tog) {
        tog.addEventListener('change', function (e) {
          if (e.target.checked) self.enableEdit_(); else self.disableEdit_();
        });
      }
      /* 遮断し切れていない編集入口の可視化。3秒に1回だけ通知＝連続操作で埋もれない。 */
      Store.onBlockedWrite = function () {
        var now = Date.now();
        if (self._blockedT && (now - self._blockedT) < 3000) return;
        self._blockedT = now;
        try { if (self.openBarForHint_) self.openBarForHint_(); } catch (eB) {}
        self.toast('👁 閲覧モードのため保存しませんでした（右上の「✎ 編集」をオンにしてください）');
      };
      /* 編集権を失った時（他端末が引き継いだ・厳格モードで券なし）。
       * 退避の前に編集中セルを確定させる＝入力途中の内容も退避対象に入れる。 */
      Store.onLockLostStart = function () {
        try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
        /* 退避〜採用のあいだは触らせない（この間の入力は保存先が無い）。完了・失敗で必ず外す。 */
        self.setBlockingOverlay_(true);
      };
      Store.onLockLost = function (n) {
        self._offlineEdit = false;
        self.setBlockingOverlay_(false);
        self.setEditModeUI_(false);
        self.reloadFromStore();
        /* 誰が持っているかを確かめてから知らせる（「移りました」だけでは次の行動が決まらない） */
        Store.probeLockSupport().then(function (holder) {
          self._lockHolder = holder;
          self.updateModeBadge();
          var who = (holder && holder.name) ? holder.name + ' が編集モードになりました。' : '他の端末が編集モードになりました。';
          self.confirmInfo('編集権が他の端末へ移りました',
            who + '\n' +
            (n ? ('この端末の未送信の編集 ' + n + '件は端末内に退避し、サーバの最新版を表示しました。\n' +
                  '必要な編集は［✎ 編集］をオンにしてやり直してください（退避した内容は［マスタ→設定→バックアップ→退避データ一覧］から取り出せます）。')
               : 'この端末は閲覧モードに切り替わりました。最新の内容を表示しています。'));
        });
      };
      Store.onLockLostFail = function (keys) {
        self.setBlockingOverlay_(false);
        self.confirmInfo('⚠ この端末の編集を保全できませんでした',
          '他の端末が編集モードになりましたが、この端末の未送信の編集を端末内へ退避できませんでした。\n' +
          'そのため何も変更していません（' + keys.join(', ') + '）。\n' +
          BACKUP_HINT_ + 'でこの端末の内容を保存してから、画面を再読み込みしてください。');
      };
      /* 失効後に同じ端末で取り直した時は、編集を続ける前に最新を取り込む。
       * 不在の間に他の端末が「取得→編集→解放」していた場合、古い表示のまま編集を続けると、
       * その後の編集（現行世代の刻印つき）が競合時にローカル優先となり相手の編集を丸ごと消せる。 */
      Store.onLeaseReacquired = function (gap) { return self.refreshAfterLease_(gap); };
      /* サーバのデータ保護で書き込みが拒否された時の案内（キーごとセッション1回だけダイアログ・以後はトースト）。
       * 「何が起きたか＋次にどうすればよいか」を日本語で示す。件数は本人の次の行動を変えないので出さない。 */
      Store.onServerGuard = function (key, err) {
        var why = {
          schedwipe: 'この月の勤務表が大きく減る内容でした。',
          staffshrink: '職員名簿の人数が大きく減る内容でした。',
          defaultsoverwrite: '初期設定として送ろうとした内容でした（サーバーには設定済みの内容があります）。',
          backupoverwrite: 'この端末の古いバックアップからの復元でした。'
        }[String(err)] || '';
        var body = why + '\n' +
          'サーバー側のデータを守るため、この端末の変更は保留しました。内容はこの端末に退避してあります' +
          '（［マスタ→設定→バックアップ→退避データ一覧］から取り出せます）。\n' +
          '画面はサーバーの最新版に更新しました。';
        if (!self._guardAlerted) self._guardAlerted = {};
        if (self._guardAlerted[key]) {
          self.toast('サーバー側のデータを守るため、この端末の変更を保留しました（' + self.keyLabel_(key) + '）');
          return;
        }
        self._guardAlerted[key] = true;
        self.confirmInfo('この端末の変更を保留しました（' + self.keyLabel_(key) + '）', body);
      };
      /* 保存先がそのキーを受け付けない時（badkey）の案内。データ保護の案内と同じく
       * キーごとセッション1回だけダイアログ・以後はトースト。内容は退避もサーバ版の取り込みもせず端末に残っている。
       * 管理者が原因を追えるよう、キーの名前（氏名は含まない）も添える。 */
      Store.onKeyReject = function (key, err) {
        var name = self.keyLabel_(key) + '・' + key;
        if (!self._rejectAlerted) self._rejectAlerted = {};
        if (self._rejectAlerted[key]) {
          self.toast('このキーは保存先が受け付けない形です（' + name + '）。端末に残しています');
          return;
        }
        self._rejectAlerted[key] = true;
        self.confirmInfo('この端末の変更を送信できません（' + self.keyLabel_(key) + '）',
          'このキーは保存先が受け付けない形です（' + name + '）。\n' +
          '内容はこの端末に残しています。' + (String(err) === 'badkey' ? 'ほかの変更は通常どおり送信しています。' : '') + '\n' +
          '管理者に知らせてください。');
      };
      /* この端末のアカウント（役割）では保存できない時（forbidden）の案内。Store が送れるようになるまでに1回だけ呼ぶ。
       * 送り直しは自動ではしない（役割は待っても戻らない）。変更はキューごと端末に残っている。 */
      Store.onAccountReject = function () {
        self.confirmInfo('この端末のアカウントでは勤務表を保存できません',
          'この端末のアカウントでは勤務表を保存できません（役割）。\n' +
          '変更はこの端末に残しています。管理者に知らせてください。');
      };
      /* 件数ガード（勤務表の一括減少・名簿の大幅減）で拒否された時だけ、件数を示して本人に選ばせる。
       * 承認されたら Store が1回だけ force を付けて送り直す＝サーバが用意した唯一の迂回路を使う。
       * これが無いと「自動作成の取り消し」「編集用の確定」「バックアップの取り込み」が
       * 1.5秒後に必ず巻き戻り、利用者には前へ進む手立てが1つも無くなる。
       * 既定値の投入・端末バックアップからの復元では呼ばれない（Store 側で対象外にしてある）。 */
      Store.onGuardConfirm = function (key, err, detail) {
        var was = (detail && typeof detail.was === 'number') ? detail.was : null;
        var now = (detail && typeof detail.now === 'number') ? detail.now : null;
        var isStaff = (String(err) === 'staffshrink');
        var unit = isStaff ? '名' : 'マス';
        var counts = (was === null || now === null) ? ''
          : ('サーバー側は ' + was + unit + '、今回の保存は ' + now + unit + 'です。\n');
        return new Promise(function (resolve) {
          function answer_(v) {
            if (!self._guardPending) return;
            self._guardPending = null;
            resolve(v);
          }
          self._guardPending = answer_;
          self.confirm((isStaff ? '職員名簿' : 'この月の勤務表') + 'が大きく減ります（' + self.keyLabel_(key) + '）',
            counts +
            '意図して減らした場合（自動作成の取り消し・編集用の確定・バックアップの取り込みなど）は［置き換える］を選んでください。\n' +
            '取りやめると、この端末の変更は端末内に退避し、画面はサーバーの最新版に戻ります。',
            function () { answer_(true); },
            function () { answer_(false); },
            { noLabel: '取りやめる', yesLabel: '置き換える', danger: true });
        });
      };
      /* Esc で閉じられた時も必ず答えを返す（返さないと送信チェーンが待ち続けて固まる）。 */
      if (!this._guardCloseBound) {
        this._guardCloseBound = true;
        var dlgC = document.getElementById('dlgConfirm');
        if (dlgC && dlgC.addEventListener) {
          dlgC.addEventListener('close', function () {
            if (self._guardPending) self._guardPending(false);
          });
        }
      }
      /* 強制送信が通った時の手応え（黙って終わると「置き換えたのか」が分からない）。 */
      Store.onGuardForced = function (key) {
        self.toast('サーバー側を、この端末の内容で置き換えました（' + self.keyLabel_(key) + '）');
      };
      var bRetry = document.getElementById('staleRetry');
      if (bRetry) bRetry.addEventListener('click', function () { self.retryMonthPull_(); });
      var bSend = document.getElementById('pendingSend');
      if (bSend) bSend.addEventListener('click', function () { self.resolvePendingSend_(); });
      var bDiscard = document.getElementById('pendingDiscard');
      if (bDiscard) bDiscard.addEventListener('click', function () { self.resolvePendingDiscard_(); });
      this.setEditModeUI_(!!Store.editMode);
      this.updateEditToggleEnabled_();
    },

    /* 入力遮断オーバーレイ（既存 #overlay を流用＝新しい重ね順を作らない）。
     * 編集権の喪失処理中など「触らせてはいけない一瞬」に使う。 */
    setBlockingOverlay_: function (on) {
      var ov = document.getElementById('overlay');
      if (!ov) return;
      if (on) ov.classList.add('on'); else ov.classList.remove('on');
    },

    /* 画面表示をモードへ追従させる（帯の色・チェック状態・バッジ・保存ボタン・移行バナー）。 */
    setEditModeUI_: function (on) {
      document.body.classList.toggle('edit-mode', !!on);
      /* 編集モードに入った時点を無操作タイマーの起点にする（取得・復元・劣化モードの全経路を通る） */
      if (on) { this._lastActivityAt = Date.now(); this._idleWarned = false; }
      /* 編集モードに入った時（オンにした・再読み込みで戻った・劣化モードの全経路）にタイミーの数の調整を動かす。
       * 再読み込みで戻る道は描き直さないため、描き直しの頭の呼び出しだけでは動かなかった（2026-12-10 本人の確かめで判明） */
      var tog = document.getElementById('togEdit');
      if (tog) tog.checked = !!on;
      this.updateModeBadge();
      this.updateSaveButton_();
      this.updatePendingBanner_();
      /* 「モードで押せる/押せない」が変わる入力欄（バックアップ取込）も一緒に更新する */
      if (window.ShiftMaster && window.ShiftMaster.syncBackupImportUI) {
        try { window.ShiftMaster.syncBackupImportUI(); } catch (e) {}
      }
    },

    updateModeBadge: function () {
      var el = document.getElementById('modeBadge');
      if (!el) return;
      var edit = !!Store.editMode;
      el.className = 'noprint ' + (edit ? 'edit' : 'view');
      var txt, tip;
      if (edit) {
        txt = '✎ 編集モード';
        tip = (Store.lockCapable === true) ? 'この端末が編集権を持っています（表示中は自動で延長します）'
                                           : '共有ロックなしで編集中です（サーバー更新後に排他が有効になります）';
        if (this._offlineEdit) {
          txt += '（オフライン編集中）';
          tip = 'サーバーに届いていません。30分でロックが失効し、他の端末が引き継げる状態になります';
        }
      } else {
        txt = '👁 閲覧モード';
        if (this._lockHolder && this._lockHolder.name) txt += '（' + this._lockHolder.name + 'が編集中）';
        tip = (Store.lockCapable === false) ? '共有ロックはサーバー更新後に有効になります'
                                            : '編集するには「✎ 編集」をオンにしてください';
      }
      /* 端末名は textContent で入れる＝HTMLとして解釈されない（innerHTML 経路の ShiftEsc.esc は不要・
       * ここで ShiftEsc.esc を通すと「&」等がそのまま文字として見えてしまう）。 */
      el.textContent = txt;
      el.title = tip;
    },

    updateSaveButton_: function () {
      var b = document.getElementById('btnSave');
      if (!b) return;
      var view = !Store.editMode;
      b.disabled = view;
      b.title = view ? '閲覧モードでは送信しません（右上の「✎ 編集」をオンにしてください）'
                     : '今すぐ保存＋クラウド同期 (Ctrl+S / Cmd+S)';
    },

    /* 閲覧専用トークン端末は編集モードに入れない（理由を title で示す）。 */
    updateEditToggleEnabled_: function () {
      var lab = document.getElementById('editToggle');
      var tog = document.getElementById('togEdit');
      if (!tog) return;
      if (Store.readOnly) {
        tog.disabled = true;
        tog.checked = false;
        if (lab) { lab.classList.add('disabled'); lab.title = '閲覧専用の合言葉のため編集モードは使えません'; }
        return;
      }
      tog.disabled = false;
      if (lab) {
        lab.classList.remove('disabled');
        lab.title = (Store.lockCapable === false)
          ? '共有ロックはサーバー更新後に有効になります（今は排他なしで編集します）'
          : '編集モードに切り替えます（同時に編集できるのは1台だけ・他端末は閲覧のまま自動更新されます）';
      }
    },

    /* 保持者表示の記録（2026-08-18 修正）。自分が持っている編集権は「他端末が編集中」ではないので記録しない。
     * 記録すると、この端末が編集をやめた瞬間にバッジへ自分の古い端末名が「◯◯が編集中」として残る。
     * サーバーの保持者情報に端末IDは含まれない（GAS は変更しない）ため、期限の一致で自分かどうかを見る
     * ＝取得・延長の応答で受け取った expiresAt をそのまま保持しているのは自分だけ。 */
    setLockHolder_: function (lock) {
      var mine = !!(lock && Store.lease && typeof lock.expiresAt === 'number' &&
                    lock.expiresAt === Store.lease.expiresAt);
      this._lockHolder = (lock && !mine) ? lock : null;
      this.updateModeBadge();
    },

    /* 自分が編集権を手放した直後の後始末。先に保持者表示を消してから、実際の保持者を1回だけ取り直す。
     * 消すのが先＝通信できなくても自分の古い端末名がバッジに残らない（クリアを優先する）。 */
    afterSelfRelease_: function () {
      var self = this;
      this._lockHolder = null;
      this.updateModeBadge();
      if (Store.lockCapable !== true) return Promise.resolve(null);   /* 劣化モード＝取り直す相手がいない */
      return Store.probeLockSupport().then(function (holder) {
        self.setLockHolder_(holder);   /* 直後に他端末が取っていれば、その名前を出す */
        return holder;
      }, function () {
        self._lockHolder = null;       /* 取り直せなくても古い名前は戻さない */
        self.updateModeBadge();
        return null;
      });
    },

    /* サーバーの編集リース対応を確認（1回）。保持者情報はバッジに出す。 */
    probeLock_: function () {
      var self = this;
      this._lockProbeInFlight = true;   /* 60秒 tick の再判定が重ねて撃たないための印（呼び出し元は問わない） */
      return Store.probeLockSupport().then(function (holder) {
        self._lockProbeInFlight = false;
        self.setLockHolder_(holder);
        self.updateEditToggleEnabled_();
        return holder;
      }, function (e) { self._lockProbeInFlight = false; throw e; });
    },

    /* 再読み込み後の編集モード復帰（dev-principles 原則11）。
     * ローカルのリースが未失効・このタブのもので、かつサーバー検証(renew)が通った時だけ復元する。
     * 通信できない時は復元しない（他端末が引き継いでいる可能性があるため閲覧のまま）。 */
    restoreEditMode_: function () {
      var self = this;
      var EL = window.ShiftEditLock;
      if (!EL || Store.lockCapable !== true || Store.readOnly) return;
      var rec = Store.getLocal('editLease', null);
      var now = Date.now();
      if (!EL.isLeaseValid(EL.normalizeLease(rec), now)) return;
      if (!EL.canEnableEditInThisTab(rec, this._tabId, now)) return;
      Store.verifyLease().then(function (r) {
        /* reacquired＝前回の編集権が失効していたが誰も編集していなかった（同じ端末で取り直せた）。
         * lost=handleLockLost が処理／network・その他=閲覧のまま。 */
        if (r !== 'ok' && r !== 'reacquired') return null;
        /* 再読み込み後の復帰も「最新を取得できている」ことを条件にする。
         * リースだけ生きていて取得に失敗している状態で復帰すると、古い表示のまま編集できてしまう。 */
        return self.ensureFresh_().then(function (fresh) {
          if (!fresh) {
            self.toast('最新を取得できないため閲覧モードのままにしました（通信状況を確認してください）');
            return null;
          }
          Store.editMode = true;
          self._offlineEdit = false;
          self.setEditModeUI_(true);
          /* 再読み込みで編集モードに戻った道だけは描き直しが無く、月を開いた時のタイミーの数の調整が動かなかった（2026-12-10 本人の確かめで判明）。
           * オンにした道（afterAcquire_）と同じく、最新を読み直して描き直す（その中で調整が動く） */
          self.toast('✎ 編集モードを復元しました');
          try { self.reloadFromStore(); } catch (eR) {}
          return null;
        });
      });
    },

    /* 編集モードON。旧サーバーは劣化モード、対応サーバーは pull→取得→rev再確認の順。 */
    enableEdit_: function () {
      var self = this;
      var tog = document.getElementById('togEdit');
      var EL = window.ShiftEditLock;
      function revert() { if (tog) { tog.disabled = false; tog.checked = !!Store.editMode; } }
      if (Store.readOnly) {
        revert();
        this.confirmInfo('編集モードは使えません', '閲覧専用の合言葉で接続しているため、この端末からは編集できません。');
        return;
      }
      /* 同期先が無い（この端末だけで使う写し・2026-11-05）: 確かめる相手のサーバーが無いので、断ってから端末だけで編集する。
       * 以前はサーバーの対応を確かめに行き、相手が無いため必ず「サーバーに接続できない」で止まっていた。 */
      var cfgS = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (!cfgS || !cfgS.url) {
        revert();
        this.confirm('この端末だけで編集します',
          'この画面は同期先が設定されていないため、内容はこの端末（このブラウザ）の中だけに保存されます。\n' +
          'ほかの端末やサーバーには送られません。\n編集モードにしますか？',
          function () {
            Store.editMode = true;
            self._offlineEdit = false;
            self.setEditModeUI_(true);
            self.reloadFromStore();
            self.afterEditOn_();
          });
        return;
      }
      if (tog) tog.disabled = true;
      /* ①-a 対応可否が未確定（起動直後・前回の probe が通信失敗）: ここで1回だけ確かめる。
       * 未確定のまま劣化モードへ入れると、厳格モードのサーバーで全 push が拒否され、
       * 誤って退避・降格に至る（未確定＝旧サーバー、ではない）。 */
      if (Store.lockCapable === null) {
        this.probeLock_().then(function () {
          if (tog) tog.disabled = false;
          if (Store.lockCapable === null) {
            revert();
            self.confirmInfo('編集モードにできません',
              'サーバーに接続できないため、編集権を確認できませんでした。\n通信状況を確認して、もう一度お試しください。');
            return;
          }
          self.enableEdit_();   /* 判定できたので通常のフローへ入り直す */
        });
        return;
      }
      /* ①-b 前に「未対応」と判定されていても、劣化モードを勧める前に1回だけ確かめ直す（2026-09-24）。
       * 判定が古いまま（開いた後にサーバーが更新された等）だと、厳格モードのサーバーで送信が拒否され
       * 「OK を押しても編集できない」になる。対応していれば通常のフローへ、通信できなければ①-a と同じ案内。 */
      if (Store.lockCapable === false && !this._lockReprobed) {
        /* probe は通信失敗で判定を据え置く＝false のままでは「未対応」と「通信失敗」を見分けられない。
         * 未判定(null)にしてから確かめ、通信失敗で null のままなら元の false に戻す（状態は変えない）。 */
        Store.lockCapable = null;
        this.probeLock_().then(function () {
          if (tog) tog.disabled = false;
          if (Store.lockCapable === null) {
            Store.lockCapable = false;
            self.updateModeBadge();
            self.updateEditToggleEnabled_();
            revert();
            self.confirmInfo('編集モードにできません',
              'サーバーに接続できないため、編集権を確認できませんでした。\n通信状況を確認して、もう一度お試しください。');
            return;
          }
          self._lockReprobed = true;   /* 入り直した1回では確かめ直さない（未対応のままなら①-b へ進む） */
          self.enableEdit_();
          self._lockReprobed = false;
        });
        return;
      }
      /* ①-b サーバー未対応が確定: 排他なしで編集する（同期の挙動は従来どおり）。必ず本人に断ってから入る。 */
      if (Store.lockCapable !== true) {
        revert();
        this.confirm('共有ロックなしで編集します',
          'サーバーの更新前のため、他の端末との排他ができません（従来と同じ動作です）。\n' +
          '同時に他の端末で編集すると、あとから保存した内容で上書きされることがあります。\n' +
          'このまま編集モードにしますか？',
          function () {
            /* 劣化モード（旧サーバー）も「最新を取得できている」ことを条件にする。
             * この経路だけ pullAll を通らないため、開けたままにすると第1層に穴が残る
             * ＝起動時プルに失敗した端末が、メモリ上の既定記号・古い名簿のまま編集モードに入り、
             * 最初のマスタ保存でそれを（由来の印も付かない通常の編集として）サーバへ送ってしまう。
             * 取得できたら必ず読み直す＝メモリの既定値/古いバックアップをサーバ版で置き換える。 */
            self.ensureFresh_().then(function (fresh) {
              if (!fresh) {
                self.confirmInfo('最新を取得できないため編集モードにできません',
                  'サーバーから最新の内容を取得できませんでした。通信状況を確認して、もう一度お試しください。\n' +
                  '（取得できないまま編集すると、この端末の古い内容でサーバーを上書きしてしまいます）');
                return;
              }
              Store.editMode = true;
              self._offlineEdit = false;
              self.setEditModeUI_(true);
              self.reloadFromStore();
              self.afterEditOn_();
            });
          });
        return;
      }
      /* ② 同一端末の別タブが編集中なら入らせない（期限切れなら canEnableEditInThisTab が true＝引き継げる） */
      var rec = Store.getLocal('editLease', null);
      var now0 = Date.now();
      if (EL && !EL.canEnableEditInThisTab(rec, this._tabId, now0)) {
        revert();
        this.confirmInfo('この端末の別タブが編集モードです',
          '同じ端末の別のタブが編集モードになっています。そのタブで編集するか、タブを閉じてください。\n' +
          '（閉じた後は、編集権の期限が切れた時点でこのタブから引き継げます）');
        return;
      }
      /* 期限切れの「別タブの記録」が残っている＝前のタブが閉じられた／クラッシュした可能性。
       * 黙って奪うと、生きている別タブの編集が突然止まったように見えるので確認を挟む。 */
      if (rec && rec.tabId && rec.tabId !== this._tabId && !this._tabTakeoverOk) {
        revert();
        this.confirm('前回の編集タブが残っています',
          'この端末の別のタブが編集モードのまま残っています（編集権の期限は切れています）。\n' +
          'このタブで編集を引き継ぎますか？（別タブが開いたままの場合、そちらでは保存できなくなります）',
          function () {
            self._tabTakeoverOk = true;   /* 二重確認にしない（このタブでは以後聞かない） */
            self.enableEdit_();
          });
        return;
      }
      /* ③ 端末名（他端末に「誰が編集中か」を出すための表示名。氏名ではなく端末の呼び名を入れる） */
      /* 端末に書けなかった時も、この画面で入れた名前で続ける（入り直しで同じ窓を出し続けない） */
      var name = Store.getLocal('deviceName', '') || this._deviceNameTyped || '';
      if (!name) {
        /* 窓を出している間に入り直されても2枚出さない */
        if (this._askingDeviceName) return;
        this._askingDeviceName = true;
        suPrompt_('この端末の名前を入力してください（他の端末に「◯◯が編集中」と表示されます）', '事務所PC', function (input) {
          self._askingDeviceName = false;
          if (input === null) { revert(); return; }
          var nm = String(input).trim();
          if (!nm) { revert(); return; }
          Store.setLocal('deviceName', nm);
          self._deviceNameTyped = nm;
          /* 窓の間に別タブ・サーバーの様子が変わっていることがある＝名前を控えた上で、最初の確かめから入り直す */
          self.enableEdit_();
        });
        return;
      }
      /* ④ 取得前に最新を取り込む→編集権を取得→取得の隙に他端末が書いた分を rev で再確認。
       * pullAll は失敗しても reject せず 'offline' を resolve するため、必ず戻り値で分岐する。
       * 最新を取得できないまま編集モードに入ると、この端末の古い/空の内容でサーバを上書きしてしまう。 */
      Store.pullAll(this.recentSyncKeys_()).then(function (pr) {
        if (pr !== 'ok' && pr !== 'nosync') {
          revert();
          self.confirmInfo('最新を取得できないため編集モードにできません',
            'サーバーから最新の内容を取得できませんでした。通信状況を確認して、もう一度お試しください。\n' +
            '（取得できないまま編集すると、この端末の古い内容でサーバーを上書きしてしまいます）');
          return null;   /* 中止のセンチネル。acquireLease は必ず {ok:…} を返し null を返さない */
        }
        return Store.acquireLease(name, false, self._tabId);
      }).then(function (r) {
        if (r === null) return null;   /* ④で中止済み＝二重ダイアログを出さない */
        if (r && r.ok) return self.afterAcquire_();
        var err = r ? String(r.error) : '';
        if (err !== 'lockheld') {
          revert();
          self.confirmInfo('編集モードに切り替えられません',
            (err === 'nodevice' ? '端末IDを送れませんでした。画面を再読み込みしてください。'
             : err === 'badresponse' ? 'サーバーの応答を解釈できませんでした。［マスタ→設定→接続テスト］で確認してください。'
             : /[ぁ-んァ-ヶ一-龥]/.test(err) ? 'サーバーと通信できませんでした（' + err + '）。通信状況を確認して、もう一度お試しください。'
             : Store.staffNetMsgOnce_(err)));   /* 英語の文（timeout・HTTP 500・Failed to fetch など）はそのまま出さず、職員向けの1文にする（2026-12-05） */
          return null;
        }
        /* 他端末が保持中: 保持者名と期限は acquire の応答から取れないため lockStatus で取り直す */
        return Store.probeLockSupport().then(function (holder) {
          self._lockHolder = holder;
          revert();
          self.updateModeBadge();
          var who = (holder && holder.name) ? holder.name : '他の端末';
          var until = (holder && holder.expiresAt) ? fmtClock(holder.expiresAt) : '';
          /* 選択肢はボタンのラベルで語らせる（本文の［キャンセル］［OK］解説は廃止・2026-08-18）。
           * 引き継ぎは相手の作業を止める操作なので、赤いボタン＋二段確認で扱う。 */
          self.confirm('他の端末が編集中です',
            who + ' が編集モードです' + (until ? '（' + until + 'まで）' : '') + '。\n' +
            '引き継ぐと相手は閲覧モードになり、送信前の編集は相手の端末内に退避されます。',
            function () {
              self.confirm('本当に引き継ぎますか？',
                who + ' の編集を引き継ぎます。相手の画面は閲覧モードに切り替わります。\n' +
                '相手がまだ送信していない編集は、相手の端末内に退避されます（相手側で復元できます）。',
                function () { self.takeover_(name); }, null,
                { noLabel: 'やめる', yesLabel: '引き継ぐ', danger: true });
            }, null,
            { noLabel: '閲覧モード維持', yesLabel: '強制引継', danger: true });
          return null;
        });
      }).catch(function () {
        revert();
        self.toast('編集モードに切り替えられませんでした（通信を確認してください）');
      });
    },

    /* 強制引き継ぎ（二段確認の後だけ呼ぶ） */
    takeover_: function (name) {
      var self = this;
      var tog = document.getElementById('togEdit');
      if (tog) tog.disabled = true;
      /* 強制引き継ぎも「最新を取得できている」ことを条件にする（この経路は pullAll を通らないため、
       * ここを開けたままにすると第1層に穴が残る）。取得済みなら通信は増えない。 */
      this.ensureFresh_().then(function (fresh) {
        if (!fresh) {
          if (tog) { tog.disabled = false; tog.checked = !!Store.editMode; }
          self.confirmInfo('最新を取得できないため引き継げません',
            'サーバーから最新の内容を取得できませんでした。通信状況を確認して、もう一度お試しください。');
          return null;
        }
        return self.takeoverAcquire_(name);
      });
    },
    /* 編集に必要な端末共通キー（名簿・記号・設定）をサーバから確認できているか。
     * dataFresh は月別pullの成功でも true になるため、これだけを鮮度の根拠にすると
     * 名簿を一度も取得できていない端末が編集モードへ復帰してしまう（その後の
     * 最初の手動保存が、端末内の古い名簿を印なしでサーバへ送る）。 */
    editKeysSeen_: function () {
      return this.serverSeen_('staff') && this.serverSeen_('symbols') && this.serverSeen_('settings');
    },
    /* 最新を取得できているか。取得済み（直近のpullが成功＋編集に必要なキーを確認済み）なら追加の通信をしない。
     * 判定できない/失敗している時だけ、この場で1回取りに行く（enableEdit_ ④ と同じ窓）。 */
    ensureFresh_: function () {
      var self = this;
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (!cfg || !cfg.url) return Promise.resolve(true);          /* 同期未設定＝単独運用（従来どおり） */
      if (Store.dataFresh === true && this.editKeysSeen_()) return Promise.resolve(true);
      if (typeof Store.dataFresh === 'undefined') return Promise.resolve(true);   /* 旧 store＝従来動作へ倒す */
      /* 起動時プルが進行中なら、その結果を待つ（同じ窓をもう一度取りに行かない） */
      if (this._bootPullPending && this._bootPull && this._bootPull.then) {
        return this._bootPull.then(function (r0) { return (r0 === 'ok' || r0 === 'nosync'); });
      }
      return Store.pullAll(this.recentSyncKeys_()).then(function (r) {
        self.updateMonthReadyUI_();
        return (r === 'ok' || r === 'nosync');
      });
    },
    takeoverAcquire_: function (name) {
      var self = this;
      var tog = document.getElementById('togEdit');
      return Store.acquireLease(name, true, this._tabId).then(function (r) {
        if (r && r.ok) return self.afterAcquire_();
        if (tog) { tog.disabled = false; tog.checked = false; }
        self.confirmInfo('引き継げませんでした', 'サーバーと通信できませんでした。もう一度お試しください。');
        return null;
      }).catch(function () {
        if (tog) { tog.disabled = false; tog.checked = false; }
        self.toast('引き継げませんでした（通信を確認してください）');
      });
    },

    /* 編集権を取った直後: 版を確かめて取り込み、確かめたキーのほかは「確かめ済み」を外す（ほかの月・ほかの編集用は開いた時に取り直す）。
     * 返値 true＝最新を確かめられた。確かめられない時は、全端末で共通の4つのほかを外す。
     * gap … 切れた編集権を編集中に取り直した時の世代の差。1＝その間にほかの端末は取っていない（手元が最新のまま）ので、確かめられなくても続けられる。
     *   ほかは、読めるまで直せない帯を出して自動で取り直す（帯も無いまま入力だけ捨てない） */
    refreshAfterLease_: function (gap) {
      var self = this, common = ['staff', 'symbols', 'settings', 'freee'];
      return this.checkRevsAndPull_().then(function (r) { return r === 'ok' || r === 'nochange'; }, function () { return false; }).then(function (ok) {
        self._leaseFresh = ok || gap === 1;
        if (!ok && gap === 1) return true;
        Store.keepSeenOnly_(ok ? self.recentSyncKeys_().concat(self.openDraftKeys_()) : common);
        self._pulledYM = {};
        if (!ok && gap !== undefined) {
          if (self._pullFailedAt) delete self._pullFailedAt[self.ym];
          self.maybePullMonth_(self.ym);
          self.updateMonthReadyUI_();
          self.toast('✎ 編集権を取り直しましたが、最新をまだ読み込めていません。読み込めるまで直せません（自動で取り直します）');   /* どの道から取り直しても出す */
        }
        return ok;
      });
    },
    /* 取得成功後: rev を再確認して取り込み（取得の隙の着地を排除）→ 編集モードON */
    afterAcquire_: function () {
      var self = this;
      return this.refreshAfterLease_().then(function (ok) {
        if (!ok) {
          /* 最新を確かめられないまま編集すると、古い内容で上書きしうる（2026-12-24）。編集権を返して閲覧のままにする */
          return Store.releaseLease().then(function () {
            Store.editMode = false;
            self.setEditModeUI_(false);
            var t0 = document.getElementById('togEdit');
            if (t0) { t0.disabled = false; t0.checked = false; }
            self.maybePullMonth_(self.ym);
            self.updateMonthReadyUI_();
            self.confirmInfo('最新を取得できないため編集モードにできません',
              'サーバーから最新の内容を取得できませんでした。通信状況を確認して、もう一度お試しください。');
          });
        }
        Store.editMode = true;
        self._offlineEdit = false;
        self.setEditModeUI_(true);
        self.toast('✎ 編集モードになりました（この端末だけが編集できます）');
        self.reloadFromStore();
        var tog = document.getElementById('togEdit');
        if (tog) tog.disabled = false;
        self.afterEditOn_();
      });
    },
    /* 編集モードに入った直後の後処理（移行バナーからの導線をここで続ける） */
    afterEditOn_: function () {
      /* 施設情報の初回セットアップが未完了なら、この時点で従来どおりウィザードを出す
       * （閲覧モードでは自動起動しない＝編集権を取れた端末だけで案内する） */
      if (window.ShiftFacility && window.ShiftFacility.init) {
        try { window.ShiftFacility.init(this); } catch (e2) {}
      }
      if (this._pendingAfterEnable) {
        this._pendingAfterEnable = false;
        this.resolvePendingKeys_();
      }
    },

    /* 編集モードOFF: 未送信を送り切ってから編集権を返す（送れないうちは勝手に手放さない）。 */
    disableEdit_: function () {
      var self = this;
      var tog = document.getElementById('togEdit');
      if (tog) tog.disabled = true;
      function finish() {
        Store.editMode = false;
        self._offlineEdit = false;
        if (tog) tog.disabled = false;
        self.setEditModeUI_(false);
      }
      if (Store.lockCapable !== true || !Store.lease) { finish(); return; }   /* 劣化モード＝返すリースが無い */
      /* 編集権の返却は2経路（通常のOFF／退避して解除）から呼ぶので1か所にまとめる。
       * 返せなかった時に黙って閲覧へ落とすと、他端末に「まだ誰かが編集中」と出続ける理由が分からない。 */
      function release_() {
        return Store.releaseLease().then(function (rr) {
          /* すでに引き継がれていた場合は handleLockLost に任せる（未送信は上で処理済み・保持者名は相手のものが正しい） */
          if (rr && !rr.ok && String(rr.error) === 'locklost') return Store.handleLockLost();
          if (rr && !rr.ok) self.toast('編集権の返却に失敗しました（30分で自動的に失効します）');
          /* 自分が手放した＝「◯◯が編集中」は消す。バッジのクリアは afterSelfRelease_ の冒頭で
           * 同期的に済むので、実際の保持者を取り直す1往復は待たない（自動解除側と同じ順序＝
           * 閲覧モードへの切り替えを通信で遅らせない）。 */
          self.afterSelfRelease_();
          return null;
        });
      }
      Store.pushQueued().then(function (r) {
        /* 保存先が受け付けずに止めたキー（badkey）は送り終わっても端末にだけ残る＝送れていないので確認へ回す。
         * データ保護で止めたキー（退避済み）は従来どおり数えない（rejectedQueuedKeys に入らない）。 */
        var rej = (Store.rejectedQueuedKeys ? Store.rejectedQueuedKeys() : []);
        if ((r === 'ok' || r === 'empty' || r === 'nosync' || r === 'readonly') && !rej.length) {
          return release_().then(function () { finish(); return null; });
        }
        /* 送信できていない: 編集権を放すと、この端末の内容だけ取り残される。本人に選ばせる。 */
        if (tog) { tog.disabled = false; tog.checked = true; }
        self.confirm('未送信の編集が残っています',
          'サーバへ送信できていない編集が ' + Store.queue.size() + '件あります（' +
          (rej.length ? '保存先が受け付けない形のキー: ' + rej.join(', ')
            : (r === 'forbidden' ? 'この端末のアカウントでは保存できません' : '通信状況を確認してください')) + '）。\n' +
          '［OK］この端末内に退避して閲覧モードにする（サーバの最新版を表示します）\n' +
          '［キャンセル］編集モードのままにして送信を待つ',
          function () {
            Store.resolveHeldDiscard().then(function (res) {
              return release_().then(function () {
                finish();
                self.reloadFromStore();
                self.confirmInfo('閲覧モードに切り替えました',
                  (res.kept && res.kept.length)
                    ? '一部は退避できなかったため、この端末に残しています（' + res.kept.join(', ') + '）。' + BACKUP_HINT_ + 'で保全してください。'
                    : '未送信の編集は端末内に退避しました（［マスタ→設定→バックアップ→退避データ一覧］から取り出せます）。');
              });
            });
          });
        return null;
      }).catch(function () {
        if (tog) { tog.disabled = false; tog.checked = true; }
        self.toast('送信できませんでした。編集モードのままにします');
      });
    },

    /* ── ハートビート／閲覧の自動更新（60秒・タブ表示中のみ） ── */
    startLeaseTimers_: function () {
      var self = this;
      if (this._leaseTimer) return;
      this._leaseTimer = setInterval(function () { self.leaseTick_(); }, 60000);
      this.bindActivity_();   /* 無操作タイマーの操作検出（編集モード中のみ記録する） */
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          if (!document.hidden) self.onTabVisible_();
        });
      }
    },
    leaseTick_: function () {
      if (typeof document !== 'undefined' && document.hidden) return;   /* 隠れているタブは通信しない */
      if (Store.editMode) {
        /* 無操作30分の解除が先。解除に入ったら延長はしない（延長すると解除の意味が消える） */
        if (this.idleTick_()) return;
        if (Store.lockCapable !== true) return;                          /* 劣化モード＝延長するリースが無い */
        var EL = window.ShiftEditLock;
        if (!EL || !EL.shouldRenew(Store.lease, Date.now())) return;      /* 残りTTLが十分なら通信しない */
        this.renewTick_();
        return;
      }
      /* 起動時の判定が一時的な失敗（404・通信断）で未判定(null)のままだと、pollView_ は動かず
       * 開きっぱなしの端末の自動更新が止まる（タブを切り替えるまで戻らない）。tick ごとに1回だけ
       * 判定し直し、判定できたら次の tick から通常の自動更新に戻る。判定済み(true/false)では通信を増やさない。 */
      if (Store.lockCapable === null) {
        var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
        if (!cfg || !cfg.url) return;                 /* 同期未設定＝沈黙（従来どおり） */
        if (this._lockProbeInFlight) return;          /* 前の判定がまだ返っていない＝重ねない */
        this.probeLock_();
        return;
      }
      this.pollView_();
    },
    renewTick_: function () {
      var self = this;
      return Store.verifyLease().then(function (r) {
        if (r === 'lost') return r;                 /* handleLockLost が退避・降格・通知まで行う */
        if (r === 'reacquired') {
          /* 失効していたが空いていた＝同じ端末で取り直せた。編集を続け、未送信を送る。
           * 世代差が1を超える＝不在の間に別の端末が編集権を取っていた（最新は取り込み済み）。 */
          self._offlineEdit = false;
          self.updateModeBadge();
          if (self._leaseFresh !== false) self.toast((Store.lastReacquireGap > 1)
            ? '✎ 編集権を取り直しました（不在の間に他の端末が編集した可能性があります。最新を取得しました）'
            : '✎ 編集権を取り直しました（他の端末は編集していません）');
          Store.pushQueued();
          return r;
        }
        self._offlineEdit = (r !== 'ok');           /* 通信不能でも編集は続けられる（失効しうる旨を表示） */
        self.updateModeBadge();
        return r;
      });
    },
    /* 閲覧中の自動更新: revを1往復で確認し、進んだキーだけ取得して表示を更新する。 */
    pollView_: function () {
      var self = this;
      if (Store.editMode || Store.lockCapable === null) return;   /* 未判定のうちは動かさない（probe 完了後に開始） */
      if (this._printing || (document.body && document.body.classList.contains('printsim'))) return;
      var cfg = Store.getSyncConfig ? Store.getSyncConfig() : null;
      if (!cfg || !cfg.url) return;                               /* 同期未設定＝沈黙（従来どおり） */
      if (this._pollInFlight) return;
      var last = (Store.meta && Store.meta.lastSync) ? Store.meta.lastSync : 0;
      if (last && (Date.now() - last) < 10000) return;            /* 直近の取得から10秒以内はスキップ */
      this._pollInFlight = true;
      /* 結果はそのまま返す（'nochange'/'ok'/'error'）＝呼び出し側とテストで挙動を確かめられるように */
      return this.checkRevsAndPull_().then(function (r) { self._pollInFlight = false; return r; },
                                          function () { self._pollInFlight = false; return 'error'; });
    },
    onTabVisible_: function () {
      var self = this;
      if (Store.editMode) {
        /* 隠れている間は tick が走らない＝復帰時に無操作を測り直す（既に30分超なら解除へ） */
        if (this.idleTick_()) return;
        if (Store.lockCapable === true) this.renewTick_();
        return;
      }
      /* サーバー更新後に開きっぱなしだったタブを取り込む（未対応判定のままにしない） */
      if (Store.lockCapable !== true) {
        this.probeLock_().then(function () {
          /* サーバー更新後に対応が判明した場合、未復元なら編集モードの復元も試す（boot の1回で終わらせない） */
          if (Store.lockCapable === true && !Store.editMode) self.restoreEditMode_();
          self.pollView_();
        });
        return;
      }
      if (!Store.editMode) this.restoreEditMode_();
      this.pollView_();
    },

    /* サーバーの rev を1往復で確認し、進んでいるキーだけ pull して画面を更新する。
     * 対応サーバーは shiftStatus（rev索引1読み＝軽い／保持者名も返る）、旧サーバーは既存 head へフォールバック。
     * 'unknown action' を受けたら未対応へ降格し、以後はタブ復帰時に再判定する。 */
    checkRevsAndPull_: function () {
      var self = this;
      var useStatus = (Store.lockCapable === true);
      /* 開いている編集用の本体も確かめる（2026-12-24）: 入っていなかったため、ほかの端末が直した編集用を古いまま開いて直していた。
       * 開いていない編集用は、編集権を取った時に「確かめ済み」を外し、開いた時に取り直す（まとめて取りに行かない） */
      var keys = this.recentSyncKeys_().concat(this.openDraftKeys_());
      return Store.api(useStatus ? { action: 'shiftStatus', keys: keys } : { action: 'head', keys: keys })
        .then(function (res) {
          if (useStatus) {
            self.setLockHolder_((res && res.lock) ? res.lock : null);
          }
          var revs = (res && res.revs) ? res.revs : {};
          /* rev を確認できた＝そのキーはサーバの状態が分かった（進んでいるキーは中身を持たないので除く） */
          if (Store.noteRevsSeen_) Store.noteRevsSeen_(revs);
          var changed = [], k, sv;
          for (k in revs) {
            if (!Object.prototype.hasOwnProperty.call(revs, k)) continue;
            sv = (typeof revs[k] === 'number') ? revs[k] : 0;
            if (sv > (Store.meta.revs[k] || 0)) changed.push(k);
          }
          if (!changed.length) {
            /* 全キーが一致＝この端末は最新を持っていると確定できた。バッジのオフライン固着を解く。 */
            Store.dataFresh = true;
            Store.updateStatus();
            self.updateMonthReadyUI_();
            return 'nochange';
          }
          return Store.pullAll(changed).then(function (r) {
            if (r !== 'ok') return r;
            /* 印刷中（プレビュー表示中）に再描画すると、用紙に出る内容が途中で入れ替わる。
             * データの取り込みは済ませ、画面への反映だけ印刷終了後へ回す。 */
            if (self._printing) { self._pendingReload = true; return 'ok'; }
            self.reloadFromStore();      /* 表示中のタブ・月は維持される（rerender は現在地を変えない） */
            /* 編集用の一覧が動いた時も、まとめ先読みはしない（起動時と同じ理由）。
             * ただし【表示中のドラフト】だけは取り直す＝他端末の編集が画面に反映されなくならないように。 */
            var draftsMoved_ = false;
            for (var i = 0; i < changed.length; i++) {
              if (changed[i].indexOf('drafts:') === 0) { draftsMoved_ = true; break; }
            }
            self.maybePullDraftBody_(draftsMoved_);
            self.updatePendingBanner_();
            return 'ok';
          });
        })
        .catch(function (err) {
          var msg = String(err && err.message ? err.message : err);
          if (msg === 'unknown action') {
            /* 旧サーバー: 以後は head フォールバック（ポーラーは動かし続ける）。接続先は切り替えない。 */
            Store.lockCapable = false;
            self.updateModeBadge();
            self.updateEditToggleEnabled_();
          }
          return 'error';
        });
    },

    /* ── 移行バナー（旧版で溜まった未送信の扱い） ── */
    updatePendingBanner_: function () {
      var el = document.getElementById('lockBanner2');
      if (!el) return;
      var held = Store.getHeldConflicts ? Store.getHeldConflicts() : [];
      var n = Store.queue ? Store.queue.size() : 0;
      var cfgP = Store.getSyncConfig ? Store.getSyncConfig() : null;
      /* 同期先が無い画面には送る相手が無い＝「送信できていない」とは出さない（2026-11-05） */
      var show = !!(cfgP && cfgP.url) && !Store.editMode && (n > 0 || held.length > 0);
      el.style.display = show ? '' : 'none';
      if (!show) return;
      var txt = document.getElementById('pendingText');
      if (txt) {
        txt.textContent = '⚠ この端末に送信できていない編集が ' + Math.max(n, held.length) + '件残っています' +
          (held.length ? '（うち ' + held.length + '件はサーバー側が新しい版です）' : '') + '。';
      }
    },
    resolvePendingSend_: function () {
      this._pendingAfterEnable = true;   /* ONフロー完了後に afterEditOn_ が続きを実行する */
      this.enableEdit_();
    },
    resolvePendingDiscard_: function () {
      var self = this;
      this.confirm('この端末の未送信の編集を破棄します',
        'この端末に残っている未送信の編集を端末内へ退避し、サーバの最新版を取得して表示します。\n' +
        '退避した内容は［マスタ→設定→バックアップ→退避データ一覧］から取り出せます。よろしいですか？',
        function () {
          Store.resolveHeldDiscard().then(function (res) {
            self.reloadFromStore();
            self.updatePendingBanner_();
            self.confirmInfo('最新の内容を表示しました',
              (res.kept && res.kept.length)
                ? '一部は退避できなかったため、この端末に残しています（' + res.kept.join(', ') + '）。' + BACKUP_HINT_ + 'で保全してください。'
                : (res.adopted ? res.adopted + '件を取り直しました。' : '取り直す対象はありませんでした。'));
          });
        });
    },
    /* サーバー側が新しい版のキーを1件ずつ本人に確認して解決する（残りは通常の送信に任せる）。 */
    resolvePendingKeys_: function () {
      var self = this;
      if (!Store.editMode) return;
      var list = Store.getHeldConflicts();
      if (!list.length) {
        Store.pushQueued().then(function () { self.updatePendingBanner_(); });
        return;
      }
      var item = list[0];
      this.confirm('未送信の編集の扱い（' + this.keyLabel_(item.key) + '）',
        this.keyLabel_(item.key) + ' は、サーバー側がこの端末より新しい版です。\n' +
        '（この端末が元にした版: ' + item.baseRev + ' ／ サーバー: ' + item.serverRev + '）\n' +
        '［OK］この端末の版で置き換える（サーバー側の版は端末内に退避されます）\n' +
        '［キャンセル］サーバー版を採用する（この端末の版は端末内に退避されます）',
        function () {
          Store.resolveHeldKeep(item.key);
          self.resolvePendingKeys_();
        },
        function () {
          Store.resolveHeldAdopt(item.key).then(function () {
            self.reloadFromStore();
            self.resolvePendingKeys_();
          });
        });
    },
    /* キーの日本語名（確認ダイアログ用。「sched:2026-08:plan」では現場が判断できない） */
    keyLabel_: function (key) {
      var k = String(key), m;
      m = k.match(/^sched:(\d{4}-\d{2}):(.+)$/);
      if (m) {
        if (m[2].indexOf('draft:') === 0) return m[1] + ' 編集用';
        return m[1] + ' ' + (LAYER_NAMES[m[2]] || m[2]);
      }
      m = k.match(/^req:(\d{4}-\d{2})$/);
      if (m) return m[1] + ' 希望休';
      m = k.match(/^drafts:(\d{4}-\d{2})$/);
      if (m) return m[1] + ' 編集用の一覧';
      var fixed = { staff: '職員マスタ', symbols: 'シフト記号', settings: '設定', freee: 'freee設定' };
      return fixed[k] || k;
    },

    /* ── 同期UI ── */
    bindSync: function () {
      var self = this;
      var badge = document.getElementById('syncBadge');
      this._storeErrorShown = false;
      var prevStatus = null;
      var pushWaited = false;   /* 保存の応答待ちの知らせ（「未送信あり」）を出した後か（2026-11-01） */
      Store.onChange(function (status, detail) {
        /* 取得・保存が終わった時（同期中→同期済み）に「最終更新」を読み直す（2026-10-27）。
         * 保存の応答待ちの知らせの後に応答が届いて同期済みになった時も読み直す（2026-11-01） */
        if (status === 'dirty' && Store._pushWaitNotice) pushWaited = true;
        if (self.lastUpdateDue_(status, prevStatus, pushWaited)) self.refreshLastUpdateOnSync_(pushWaited);
        if (status !== 'dirty' && status !== 'syncing') pushWaited = false;
        prevStatus = status;
        badge.className = status;
        var t = { nosync: '同期未設定', synced: '✓ 同期済み', dirty: '● 未送信あり', syncing: '⟳ 同期中…',
          offline: '⚠ オフライン', conflict: '⚠ 競合', storeerror: '⚠ 保存失敗', readonly: '👁 閲覧専用' };
        badge.textContent = t[status] || status;
        badge.title = detail || 'クリックで今すぐ同期';
        /* 保存失敗は黙って見過ごされると致命的なので、1回だけ明示ダイアログで警告 */
        if (status === 'storeerror' && !self._storeErrorShown) {
          self._storeErrorShown = true;
          self.confirmInfo('⚠ 端末への保存に失敗しました', detail ||
            '端末の保存容量の上限に達した可能性があります。データが失われる前に' + BACKUP_HINT_ + 'で保全してください。');
        }
        if (status !== 'storeerror') self._storeErrorShown = false;
        /* 閲覧専用トークンが判明したら編集トグルを無効化（理由は title に出す） */
        self.updateEditToggleEnabled_();
        self.updatePendingBanner_();
      });
      badge.addEventListener('click', function () {
        /* 表示月の窓に絞った keyed pull（全量pull は他アプリのファイルまで取り込む・manualSync_ 参照） */
        self.manualSync_();
      });
      /* 競合が全件解決したらUIを再読込（adoptServerの非同期pull完了後に呼ばれる） */
      /* 競合はモーダルを出さず Store 側で自動解決（編集中のローカルを優先）。
       * サーバ版を採用した場合のみUI再読込が必要なので onResolved を渡す。 */
      Store.onResolved = function () { self.reloadFromStore(); };
      Store.updateStatus();
    }
  };

  /* 行（施設・訪問・通所）が全部隠れている＝表に1行も出ない（grid.js staffRows と同じ読み方・2026-12-02） */
  function allRowsHidden_(st) {
    var h = (st && st.hiddenDivisions) || [];
    return h.indexOf('施設') >= 0 && h.indexOf('訪問') >= 0 && h.indexOf('通所') >= 0;
  }
  function validGroup_(g) { return (g || 'visit') === 'night' || (g || 'visit') === 'visit' || (g || 'visit') === 'day'; }
  function groupLabel_(g) { return { night: '夜勤専従', visit: '施設訪問職員', day: 'デイサービス' }[g || 'visit'] || String(g || ''); }
  function hasAny(obj) { for (var k in obj) { if (obj[k] !== '') return true; } return false; }
  /* ★引用符もエスケープする。この関数の戻り値は title="…" 属性にも入れており、
     " を素通しすると、編集用シフトの名称（prompt の自由入力）に " を含めるだけで
     属性が閉じて任意のイベントハンドラを注入できてしまう。
     テキストノードで使う場合も &quot; / &#39; は表示時に復号されるため見た目は変わらない。 */
  function fmtDateTime(iso) {
    if (!iso) return '';
    try {
      var d = new Date(iso);
      var p = function (n) { return n < 10 ? '0' + n : '' + n; };
      return d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) +
        ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    } catch (e) { return String(iso); }
  }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  /* epochミリ秒 → HH:MM（編集権の期限表示用。数値でなければ空文字＝表示しない） */
  function fmtClock(ms) {
    if (typeof ms !== 'number' || !isFinite(ms) || ms <= 0) return '';
    try {
      var d = new Date(ms);
      return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    } catch (e) { return ''; }
  }
  /* 'YYYY-MM' 生成: 基準(y,m)から delta ヶ月ずらした月を返す。月インデックス演算で1月/12月跨ぎを正しく処理。 */
  function ymShift_(y, m, delta) {
    var idx = y * 12 + (m - 1) + delta;
    var ny = Math.floor(idx / 12);
    var nm = idx - ny * 12 + 1;
    return ny + '-' + pad2(nm);
  }
  function reportMsgs(report) {
    var out = [];
    for (var i = 0; i < report.length && i < 12; i++) out.push(report[i].msg);
    if (report.length > 12) out.push('…ほか ' + (report.length - 12) + '件');
    return out;
  }

  /* 旧Safari対策: 初期化が失敗しても白画面で固まらせない */
  try {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { App.boot(); });
    } else {
      App.boot();
    }
  } catch (e) {
    try {
      document.body.insertAdjacentHTML('afterbegin',
        '<div style="background:#c0392b;color:#fff;padding:10px">画面を起動できませんでした。ページを読み込み直してください。</div>');   /* 中の例外の文（英語のことがある）は出さず記録に残す（2026-12-05） */
      if (window.SUErrors) window.SUErrors.note('シフト作成の起動', String(e && e.message || e), 'boot');
    } catch (e2) {}
  }

  window.ShiftApp = App;
  /* テスト用にAppをCommonJSでも公開（ブラウザ動作には影響しない：module未定義時はスキップ） */
  if (typeof module !== 'undefined' && module.exports) module.exports = { App: App };
})();
/* この部品が最後まで動いた印（次の部品と画面の確かめが見る） */
(window.ShiftAppParts = window.ShiftAppParts || {}).grid = '83002e48ff03';
