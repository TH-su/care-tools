/* rm-vacancy.js — 入居者マスタ「💴 収支の見通し（管理者機能）」の中の「空室と案件」の節（2026-12-25 新設・本人指示「ゴール：」2026-12-25）
 *
 * 空いている部屋・入院で減っている収入・入居調整の案件を、金額でつないで毎朝見られるようにする。数え方は vacancy-calc.js（純関数）に1つだけ置く。
 * ★管理者（2段階認証まで済ませたログイン）だけ。門は収支の見通しと同じ revOk_()。resident-master-revenue.js が、門を通った後にだけこの部品を読む
 *   （事務所・現場では、この部品も入居調整の台帳も出来事の一覧も読まない）。
 * ★読むだけ。入居者マスタ・入居調整・出来事には書かない。請求の中身には使わない。
 * ★案件の名前・金額・出来事は、この画面のメモリの中だけに持つ。端末・住所・記録（console・su-errors）に残さない。revPurge_ が捨てる。
 * ★入居調整の台帳は、共通 DB の受け口（adm-write）の読み取りだけを使う。Google には取りに行かない。開いた記録の画面名は収支の見通しの物（resident-master-rev）。
 * ★出来事（退去・入院など）は、確定する前から見通しに重ねる。出来事の窓を閉じた時・画面に戻った時・開いたまま時間がたった時・日が変わった時に読み直す。
 *
 * 入居者マスタの画面の部品の名前（REV・revOk_・revToday_・revFees_・revWelfare_・revSvcOf_・revSvcIn_・bulkTruthy・revLimits_・revScope_・revLoadStates_・bkOf・bkStale_・bkEnsure・roomPlanData・roster・
 * devGen・msAuthLoad_・esc・$・_ymd・curView・RmLazy）を使う。
 */
(function () {
  'use strict';
  if (window.RmVacancy) return;

  var CALL_MS = 25000, EV_MS = 5 * 60000, CASE_MS = 30 * 60000, BACK_MS = 60000;
  var LIBS = ['vacancy-calc.js?v=2026-12-26', 'admission-kpi-calc.js?v=2026-12-17'];
  var S = fresh(), gen = 0, lastHtml = '';
  function fresh() { return { lib: '', cases: null, caseSt: '', caseAt: 0, events: null, evSt: '', evAt: 0, day: '', open: {}, again: {}, bkSig: '', bkAt: 0 }; }

  function note(where, e) {
    /* 渡すのは失敗の種類だけ（中身・名前は渡さない） */
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('空室と案件: ' + where, e && (e.code || e.name) || 'error'); } catch (x) { /* 記録できなくても止めない */ }
  }
  function live(g, dg) { return g === gen && dg === devGen && revOk_(); }
  function withTime(p) {
    var tm;
    return Promise.race([Promise.resolve(p), new Promise(function (ok, ng) { tm = setTimeout(function () { var e = new Error('時間切れ'); e.code = 'timeout'; ng(e); }, CALL_MS); })])
      .then(function (r) { clearTimeout(tm); return r; }, function (e) { clearTimeout(tm); throw e; });
  }
  function client() { return msAuthLoad_().then(function () { return window.SUAuth.client(); }); }

  /* ── 読む ── */
  function libs() {
    if (S.lib === 'ok' || S.lib === 'wait') return;
    S.lib = 'wait';
    var g = gen, dg = devGen, ev = window.RmLazy.FILES.event.deps.filter(function (x) { return /^(res-event-calc|su-res-event)\.js/.test(x); });
    Promise.all(LIBS.concat(ev).map(function (x) { return window.RmLazy.loadFile(x); })).then(function () {
      if (!live(g, dg)) return;
      S.lib = 'ok'; load(false); redraw();
      try { if (window.SUFacility && SUFacility.onReady) SUFacility.onReady(function () { if (live(g, dg)) paint(); }); } catch (e) { note('施設情報', e); }   /* 間取りが後から届いた時 */
    }, function (e) { note('部品', e); if (live(g, dg)) { S.lib = 'err'; paint(); } });
  }
  function readCases() {
    if (S.caseSt === 'wait') return;
    var g = gen, dg = devGen; S.caseSt = 'wait'; S.caseAt = Date.now();
    withTime(client().then(function (c) { return c.functions.invoke('adm-write', { body: { action: 'get', key: 'admission_flow_v1', screen: 'resident-master-rev' } }); })).then(function (r) {
      if (!live(g, dg)) return;
      if (r && r.error) throw r.error;
      var d = r && r.data;
      if (!d || d.ok !== true || !d.data || !Array.isArray(d.data.candidates)) { var e = new Error('shape'); e.code = d && d.code || 'shape'; throw e; }
      /* 使う項目だけを持つ（連絡先・病名・書類などはここで捨てる） */
      S.cases = d.data.candidates.filter(function (c) { return c && typeof c === 'object'; }).map(function (c) {
        return { id: c.id, name: c.name, stage: c.stage, stageDates: c.stageDates, careLevel: c.careLevel, welfare: !!(c.assess && c.assess.welfare === '有'), desiredDate: c.desiredDate, room: c.room, masterId: c.masterId, deleted: c.deleted };
      });
      S.caseSt = 'ok'; redraw();
    }).then(null, function (e) { note('入居調整', e); if (live(g, dg)) { S.caseSt = 'err'; redraw(); } });
  }
  function readEvents() {
    if (S.evSt === 'wait') { S.evMore = true; return; }
    var g = gen, dg = devGen; S.evSt = 'wait'; S.evMore = false; S.evAt = Date.now();
    window.SUResEvent.rpc(msAuthLoad_)('res_event_list').then(function (d) {
      if (!live(g, dg)) return;
      var l = window.ResEventCalc.normList(d);
      if (!l) { var e = new Error('shape'); e.code = 'shape'; throw e; }
      S.events = l; S.evSt = 'ok'; redraw();
    }).then(null, function (e) { note('出来事', e); if (live(g, dg)) { S.evSt = 'err'; redraw(); } })
      .then(function () { if (live(g, dg) && S.evMore) readEvents(); });
  }
  /* 要る分だけ読む。force＝「最新に取り直す」 */
  function load(force) {
    if (!revOk_() || S.lib !== 'ok') return;
    var now = Date.now(), t = revToday_(), turned = S.day && S.day !== t;
    S.day = t;
    freshBk();
    if (force || turned || now - S.caseAt > CASE_MS) readCases();
    if (force || turned || now - S.evAt > EV_MS) readEvents();
  }

  /* 入居日・退去日の控え（bkRows）は、収支を開いただけでは読み直されない。名簿が変わっていれば読み直す（同じ中身では1回だけ・続けては5分あける） */
  function freshBk() {
    if (!roster || !roster.length) return;
    var sig = bkStaleSeq_ + '|' + roster.map(function (r) { return r ? r.id + ':' + r.updatedAt + ':' + r.active : ''; }).join(',');
    if (bkLoading) { S.bkSig = sig; return; }
    if (sig === S.bkSig || !(bkStale_ || Date.now() - S.bkAt > EV_MS)) return;
    S.bkSig = sig; S.bkAt = Date.now(); bkEnsure(true);
  }

  /* ── 数える ── */
  function residents() {
    return (roster || []).filter(Boolean).map(function (r) {
      var b = bkOf(r), id = String(r.id), s = REV.st && REV.st[id], hz = 'hospitalized' in r ? !!r.hospitalized : !!(s && s.hz), off = r.active === false;
      /* 名簿の入院の印と、先に読んだ入院の記録が違う時は、その方の記録を1回だけ読み直す */
      if (s && s.hz !== hz && S.again[id] !== hz) { S.again[id] = hz; REV.stRedo[id] = 1; S.reread = true; }   /* 届くまでは前の記録のまま */
      return { key: id, name: r.name || '', room: r.room || '', level: r.careLevel || b.careLevel || '', admit: _ymd(b.admissionDate),
        leave: off ? (_ymd(r.dischargeDate) || _ymd(b.dischargeDate)) : _ymd(b.dischargeDate), welfare: bulkTruthy(b.welfare), svc: revSvcOf_(id), active: !off, hospitalized: hz && !off, known: !!s,
        absences: s ? s.ab.map(function (a) { return { from: a.from, to: a.to || (hz ? '' : revToday_()) }; }) : [] };
    });
  }
  function calc() {
    var L = revLimits_(), P = REV.params;
    return window.VacancyCalc.build({ today: revToday_(), rooms: window.VacancyCalc.roomsOf(roomPlanData()), noted: window.VacancyCalc.roomsOf(roomPlanData(), true) || [], residents: residents(), cases: S.cases, events: S.events,
      price: { limits: L.limits, fees: revFees_().fees, absentStop: revStop_().stop, welfareFee: revWelfare_(), svc: revSvcIn_(), feePerUnit: L.feePerUnit, deductUnits: P.deduct, cutoffDay: P.cutoff } },
      { R: window.RevenueCalc, A: window.AdmKpiCalc, E: window.ResEventCalc });
  }

  /* ── 描く ── */
  function yen(v) { return v == null ? '—' : window.RevenueCalc.yen(v) + '円'; }
  function day(v) { return v ? (+v.slice(5, 7)) + '/' + (+v.slice(8, 10)) : '—'; }
  function dayY(v) { return v ? v.slice(0, 4) + '/' + day(v) : '—'; }
  function lv(v) { return v ? v.replace('要介護', '介護').replace('要支援', '支援') : ''; }
  function tile(k, v, unit, s) { return '<div class="rev-tile"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '<small>' + esc(unit) + '</small></div><div class="s">' + esc(s) + '</div></div>'; }
  /* tx: 字の列の番号（左にそろえる。ほかは数の列＝右）。5列以上の表は、iPhone の幅では1行を「項目：値」の縦並びにする（右側が切れないように・見出しは data-h・本人指示 2026-12-26） */
  function table(cap, heads, rows, foot, tx) {
    function c1(i) { return (tx || []).indexOf(i) >= 0 ? ' class="tx"' : ''; }
    return '<div class="rev-tw"><table class="rev-tbl vac-tbl' + (heads.length > 4 ? ' vac-stack' : '') + '"><caption>' + esc(cap) + '</caption><thead><tr>' + heads.map(function (h, i) { return '<th scope="col"' + c1(i) + '>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>'
      + rows.map(function (r) { return '<tr>' + r.map(function (c, i) { return i ? '<td' + c1(i) + ' data-h="' + esc(heads[i]) + '">' + esc(c) + '</td>' : '<th scope="row">' + esc(c) + '</th>'; }).join('') + '</tr>'; }).join('') + '</tbody>'
      + (foot ? '<tfoot><tr>' + foot.map(function (c, i) { return i ? '<td' + c1(i) + '>' + esc(c) + '</td>' : '<th scope="row">' + esc(c) + '</th>'; }).join('') + '</tr></tfoot>' : '') + '</table></div>';
  }
  function fold(key, title, body) {
    return '<details class="rev-prem vac-fold" data-vac="' + key + '"' + (S.open[key] ? ' open' : '') + '><summary id="vacSum-' + key + '">' + esc(title) + '</summary>' + body + '</details>';
  }
  function p(t) { return '<p class="rev-note">' + esc(t) + '</p>'; }
  function msgs(a) { return a.length ? '<div class="rev-warn" role="note"><b>⚠ 確かめてください</b><ul>' + a.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' : ''; }

  function body() {
    if (S.lib === 'err') return '<p class="rev-note">空室と案件の部品を読めませんでした。電波・Wi-Fi を確かめてから「最新に取り直す」を押してください。</p>';
    if (S.lib !== 'ok' || !window.VacancyCalc) return '<p class="rev-note">読み込み中…</p>';
    if (!roster || !roster.length) return '<p class="rev-note">入居者の名簿をまだ読めていません。読めると、ここに出ます。</p>';
    if (!bkRows && !bkErr) return '<p class="rev-note">入居日・退去日を読んでいます…</p>';
    var o = calc(), h = '', w = [], stop = revStop_().stop;
    if (S.caseSt === 'err') w.push('入居調整の案件を読めませんでした' + (S.cases ? '（前に読めた時の案件で出しています）' : '') + '。「最新に取り直す」を押してください');
    if (S.evSt === 'err') w.push('退去・入院の出来事を読めませんでした' + (S.events ? '（前に読めた時の出来事で出しています）' : '（名簿に入っている分だけで数えています）'));
    if (!bkRows) w.push('入居日・退去日を読めなかったため、空いた日数と先の予定が正しく出ないことがあります');
    if (!o.rooms) w.push('施設情報に間取りが無いため、空いている部屋を数えられません');
    else {
      if (o.rooms.noRoom) w.push('居室の入っていない方が' + o.rooms.noRoom + '名います（その分、空室が多く数えられています）');
      if (o.rooms.outside) w.push('間取りに無い居室の方が' + o.rooms.outside + '名います（空室の数には入れていません）');
    }
    if (o.unused) w.push('決めていない古い出来事が' + o.unused + '件あり、名簿の方が新しいので使っていません。「📅 出来事を入れる」の「画面ごとの状況」で決めてください');
    if (o.oddLeave) w.push('在籍のまま退去日が過ぎている方が' + o.oddLeave + '名います（部屋は空いたと数えています）');
    if (o.avg.skipped) w.push('介護度が分からない・利用料の表に額が無い方が' + o.avg.skipped + '名います（平均に入れていません）');
    h += msgs(w);

    var E = o.rooms ? o.rooms.empty : [], nStuck = o.stuck.length, noCase = !o.cases;
    var loading = S.caseSt === 'wait' ? '読み込み中…' : '読めていません';
    h += '<div class="rev-kpi">'
      + tile('今の空室', o.rooms ? String(E.length) : '—', '室', o.rooms ? '居室 ' + o.rooms.total + '室のうち' + (o.rooms.noted ? '（用途の決まった' + o.rooms.noted + '室は除く）' : '') + (E.length && o.avg.day != null ? '・1日 約' + yen(o.avg.day * E.length) : '') : '数えられません')
      + tile('1室1日の減収', o.avg.day == null ? '—' : window.RevenueCalc.yen(o.avg.day), '円', o.avg.day == null ? '計算できません' : '見込み・今の入居者' + o.avg.n + '名の平均・1か月 約' + yen(o.avg.month))
      + tile('入院中の減収', window.RevenueCalc.yen(o.hosp.day), '円／日', '見込み・入院中 ' + o.hosp.n + '名' + (o.hosp.skipped ? '（うち' + o.hosp.skipped + '名は介護度が無く0円）' : '') + (o.hosp.unread && REV.stLoading ? '・今月の分は読み込み中' : '・今月これまでに ' + yen(o.hosp.soFar) + (o.hosp.unread ? '以上（' + o.hosp.unread + '名の記録を読めていません）' : '')))
      + tile('止まっている案件', noCase ? '—' : String(nStuck), '件', noCase ? loading : '進行中 ' + o.total.n + '件のうち、' + window.AdmKpiCalc.STUCK_DAYS + '日以上動きなし')
      + '</div>';

    /* 段階ごとの件数と合計 */
    if (noCase) h += p('入居調整の案件：' + loading);
    else {
      h += '<h3>案件が決まった時の月の収入（見込み）</h3>'
        + table('入居調整の進行中の案件・段階ごと。確度は掛けていません', ['段階', '件数', 'うち金額あり', '月の合計'],
          o.stages.map(function (s) { return [s.label, s.n + '件', s.priced + '件', s.priced ? yen(s.month) : '—']; }), ['合計', o.total.n + '件', o.total.priced + '件', o.total.priced ? yen(o.total.month) : '—']);
      if (o.total.n > o.total.priced) h += p('介護度が決まっていない（または利用料の表に額が無い）案件が' + (o.total.n - o.total.priced) + '件あり、合計に入れていません。');
      if (o.inMaster) h += p('このうち' + o.inMaster + '件は、もう入居者マスタに登録済みの方です。');
      h += fold('cases', '案件ごとの見込み（' + o.total.n + '件）', table('月の収入は1か月まるごと居た月の額', ['案件', '段階', '介護度', '入居の予定日', '月の収入の見込み', '入居した月の分'],
        o.cases.slice().sort(function (a, b) { return stageNo(b.stage) - stageNo(a.stage) || (a.day || '9999').localeCompare(b.day || '9999'); }).map(function (c) {
          return [c.name || '（名前なし）', stageName(c.stage), (lv(c.level) || c.rawLevel || '未定') + (c.welfare ? '・生活保護' : ''), c.day ? dayY(c.day) + (c.late ? '（過ぎています）' : '') : '未定', c.why ? (c.why === 'fee' ? '料金表に額なし' : '介護度が未定') : yen(c.month), c.first == null ? '—' : yen(c.first)];
        }), null, [1, 2, 3]));
    }

    /* 空室の日数と、止まっている案件 */
    h += '<div class="vac-two"><div><h3>空いている部屋</h3>';
    if (!o.rooms) h += p('数えられません。');
    else if (!E.length) h += p('今、空いている部屋はありません。');
    else h += table('最後の退去日の翌日から数えた日数', ['居室', '空いた日数', '最後の退去日', '次の入居'],
      E.map(function (e) { return [e.room, e.days == null ? '記録なし' : e.days + '日' + (e.undated ? '以内' : ''), e.left ? dayY(e.left) : '—', e.next ? day(e.next) : '—']; })) + p('施設の中で移って空いた部屋は、空いた日数が長めに出ます。');   /* 表の説明は1行に収める（右の表と見出しの行の高さをそろえる・本人指示 2026-12-26） */
    h += '</div><div><h3>止まっている案件</h3>';
    if (noCase) h += p(loading);
    else if (!nStuck) h += p('止まっている案件はありません。');
    else {
      h += table('長く止まっている順', ['案件', '止まった日数', '1週間早く決まると', '段階', '予定の居室'],
        o.stuck.map(function (c) { return [c.name || '（名前なし）', c.stop + '日', c.week == null ? '—' : '約 ' + yen(c.week) + (c.weekByAvg ? '（平均で）' : ''), stageName(c.stage), c.room ? c.room + (c.roomEmpty ? (c.roomEmpty.days == null ? '（空室）' : '（空いて' + c.roomEmpty.days + '日）') : o.rooms ? '（今は空室でない）' : '') : '未定']; }), null, [3, 4]);
      if (o.rooms && !E.length) h += p('今は空室が無いので、早く決まっても、部屋が空くまで収入は増えません。');
      else if (o.rooms && nStuck > E.length) h += p('空いている部屋は' + E.length + '室なので、案件の金額を全部足した額にはなりません。');
      if (o.stuck.some(function (c) { return c.weekByAvg; })) h += p('「平均で」は、介護度が決まっていないため今の入居者の平均で出した額です。');
    }
    if (o.stuckNoDate) h += p('段階の日付が無く、止まった日数を数えられない案件が' + o.stuckNoDate + '件あります。');
    h += '<p class="rev-note"><a class="rev-btn vac-link" href="admission-flow.html">🤝 入居申込・調整を開く</a></p></div></div>';

    /* これからの空室 */
    h += '<h3>これからの空室（退去・入院の出来事と、決まった入居から）</h3>';
    if (!o.plan.length) h += p('今日から先の入居・退去・入院の予定は入っていません。');
    else h += table('退去した部屋は、退去日の翌日から空室に数えます', ['日付', '出入り', 'どなた', '居室', '空室の数'],
      o.plan.map(function (x) {
        var nm = { leave: '退去', death: 'ご逝去', admit: '入居', 'case': '入居（案件）', 'in': '入院', out: '退院' }[x.type];
        return [dayY(x.day), nm + (x.fromEvent ? '（出来事・確定前）' : ''), x.name || '（名前なし）', x.room || '未定',
          x.type === 'in' ? '変わらず（1日 −' + yen(x.lost) + '）' : x.type === 'out' ? '変わらず' : x.empty == null ? '—' : (x.eff !== x.day ? day(x.eff) + 'から ' : '') + x.empty + '室' + (x.over ? '（部屋が足りません）' : '')];
      }), null, [1, 2, 3]);
    if (o.sureNoDate || o.sureLate) h += p('入居決定・契約済のうち、' + [o.sureNoDate ? '予定日の無い案件が' + o.sureNoDate + '件' : '', o.sureLate ? '予定日を過ぎた案件が' + o.sureLate + '件' : ''].filter(Boolean).join('、') + 'あり、上の空室の数に入れていません。');

    h += fold('lv', '介護度ごとの見込み', o.levels.length ? table('1室が空くと減る収入（施設の利用料＋介護報酬）', ['介護度', '1日', '1か月', '今の人数'],
      o.levels.map(function (x) { return [x.level, yen(x.day), yen(x.month), x.now + '名']; })) : p('施設の利用料の表に額がありません。'));
    h += fold('how', '数え方（仮置き）', '<ul><li>収入は、下の「計算の前提」と同じ数え方です。1か月まるごと居た月の額を、今月の日数（' + o.md + '日）で割って1日の額にしています。</li>'
      + '<li>確定した入院・退院の出来事は、印を付けた日ではなく出来事の日で数えます。</li>'
      + '<li>入院で減るのは、介護報酬と、入院した日から止まる食費・光熱費です（家賃と管理費は減りません）。' + (stop && !stop.missing.length ? '' : '今は' + (stop ? stop.missing.join('・') : '食費・光熱費') + 'の額が入っていないため、実際の減りはこれより大きくなります。下の「入院中に止まる分」に入れてください。') + '</li>'
      + '<li>入院中・外泊の方の部屋は、空室に数えません。居室を移った後の部屋は、最後に退去した方の日から数えます（移った日の記録が無いため）。</li>'
      + '<li>入居の予定日は、入居調整の「入居済」の日付、無ければ「希望入居時期」です。</li>'
      + '<li>生活保護の方と、入居申込・調整で生活保護が「有」の案件は、下の「生活保護の方の利用料」の額で数えます' + (revWelfare_() ? '' : '（今は額が入っていないので、ほかの方と同じ利用料で数えています）') + '。</li>'
      + '<li>自費サービスは「1室1日の減収」の平均と「入院中の減収」に入れ、案件の額と介護度ごとの表には入れていません（これから使う分が分からないため）。</li>'
      + '<li>1週間早く決まると＝1日の額 × 7日。</li>'
      + '<li>「これからの空室」に入れるのは、入居決定と契約済の案件だけです。</li></ul>');
    return h;
  }
  function stageNo(k) { var a = window.VacancyCalc.STAGES; for (var i = 0; i < a.length; i++) if (a[i][0] === k) return i; return -1; }
  function stageName(k) { var i = stageNo(k); return i < 0 ? '' : window.VacancyCalc.STAGES[i][1]; }

  function paint() {
    var box = $('revVac'); if (!box) return;
    if (!revOk_()) { box.textContent = ''; lastHtml = ''; return; }
    if (REV.ptrDown) { REV.mainPending = true; return; }   /* 押している間は差し替えない（離した後に revRedrawMain_ が呼ぶ） */
    S.reread = false;
    var h;
    try { h = '<h2 id="revVacH">🛏️ 空室と案件</h2><p class="rev-note"><b>見込みの数字です。請求には使いません。</b></p>' + body(); }
    catch (e) { note('描く', e); h = '<h2 id="revVacH">🛏️ 空室と案件</h2><p class="rev-note">空室と案件を計算できませんでした。「最新に取り直す」を押してください。</p>'; }
    if (h !== lastHtml || !box.firstChild) {
      var a = document.activeElement, id = a && box.contains(a) ? a.id : '';
      box.innerHTML = h; lastHtml = h;
      if (id && $(id)) $(id).focus();
      Array.prototype.forEach.call(box.querySelectorAll('details[data-vac]'), function (d) {
        d.addEventListener('toggle', function () { S.open[d.getAttribute('data-vac')] = d.open; });
      });
    }
    if (S.reread) revLoadStates_();
  }

  /* 案件・出来事が届いた時は、下の収支の見通しの本体も数え直す（本体が描き直すと、この節も描き直される） */
  function redraw() { if (REV.ui.auto && curView === 'rev' && $('revMain')) revRedrawMain_(); else paint(); }

  window.RmVacancy = {
    /* 収支の見通しの本体へ、出来事と決まった案件を重ねた並びを返す（部品がまだ・数えられない時は null） */
    forecast: function (list) {
      if (!revOk_() || S.lib !== 'ok') return null;
      try { return window.VacancyCalc.forecast(list, { today: revToday_(), events: S.events, cases: S.cases }, { R: window.RevenueCalc, A: window.AdmKpiCalc, E: window.ResEventCalc }); }
      catch (e) { note('見通しへ重ねる', e); return null; }
    },
    state: function () { return S.lib === 'err' || S.caseSt === 'err' || S.evSt === 'err' ? 'err' : S.lib === 'ok' && S.cases && S.events ? 'ok' : 'wait'; },
    /* 収支の見通しを開いた時・数字を描き直した時に呼ばれる */
    show: function (force) { if (!revOk_()) return; if (S.lib === 'err' && !force) { paint(); return; } libs(); load(!!force); paint(); },
    /* 出来事の窓を閉じた時（退去・入院などを入れた・確定した後） */
    refresh: function () { if (!revOk_() || S.lib !== 'ok') return; readEvents(); freshBk(); },
    /* 画面に戻って、管理者だと確かめ直せた後（revGate_） */
    back: function () { if (!revOk_() || S.lib !== 'ok' || curView !== 'rev') return; if (Date.now() - S.evAt > BACK_MS) readEvents(); load(false); paint(); },
    purge: function () { gen++; S = fresh(); lastHtml = ''; var b = $('revVac'); if (b) b.textContent = ''; }
  };
  /* 開いたままでも、時間がたった分・日が変わった分を更新する（表示している間だけ・要る時だけ読む） */
  setInterval(function () { if (!document.hidden && curView === 'rev' && revOk_() && S.lib === 'ok') { load(false); paint(); } }, 60000);
})();
