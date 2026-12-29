/* デイ利用表「当日の変更」のタブ（2026-12-07 本人指示）。
   現場の端末から当日の変更（休み・追加の利用・送迎の時間の変更）を申し出として送り、事務所・管理者が承認した時だけ
   週間計画のその日の予定（利用者の dcrDay）に入る。自動では反映しない。申し出と承認の記録（誰が・いつ）は共通 DB（統合 0180）が持つ。
   ★使えるのは、ログインしていて、週間計画を新しい保存先へ切り替えた後だけ（それ以外は理由だけを出す・Google へは送らない）。
   ★承認・却下のボタンは共通 DB が「決められる人」（事務所・管理者）と答えた時だけ出す。決めるかどうかはいつも共通 DB が確かめる。
   ★端末に残すのは何も無い（申し出・一覧はメモリだけ・送れなかった申し出は控えない＝正直に断る）。氏名は共通 DB へ送らない（利用者の id だけ）。
   ★昼食薬の服薬の記録は足さない（2026-12-06 の決定）。
   ★既存の5タブ・紙・昼食薬・非表示・同姓の目印には触らない。このタブは印刷しない。
   画面の本体（daycare-roster.html）は window.DcrDayHost で入口を渡し、描き直しの時に DcrDay.render()、タブを開いた時に DcrDay.shown() を呼ぶ。 */
(function () {
  'use strict';
  var C = window.DcrDayCalc;
  var H = function () { return window.DcrDayHost || null; };
  var WAIT_MS = 20000;
  var POLL_MS = 60000;

  var st = {
    day: null,            // 見ている日（'YYYY-MM-DD'）。端末に残さない
    all: null,            // 今日から14日先までの一覧（normRow の形）。null＝まだ読んでいない
    rows: null,           // all のうち見ている日の分
    canDecide: false,
    loadErr: '',          // 一覧を読めなかった理由（職員向けの文）
    loading: false,
    gen: 0,               // 一覧を読みに行った世代（日を変えた・読み直した後に遅れて届いた答えを捨てる）
    busy: false,          // 送っている間（二重押しを止める）
    form: { kind: 'absent', id: '', s: '', e: '', b: false, note: '', key: '' },   // key＝送り直しにも同じ印を使う（共通 DB が同じ行を返す）
    from: '',             // 一覧を読んだ期間の頭（日付が変わったら読み直す）
    refetched: {},        // 承認済みで手元の週間計画に無かった申し出の id → 取り直しを頼んだ回数と時刻（30秒あけて3回まで）
    later: false,         // 入力中で描き直しを後に回した
    pollTm: null,
    rest: null,           // ケアログで今日休みの記録がある方（C.restMap の形・番号だけ）。null＝出さない。端末に残さない
    restBusy: false,      // 聞いている間（一覧の読み込みが重なっても、重ねて聞かない）
    restOff: false,       // 口がまだ無い時は、読み込み直すまで聞かない（断られた時は次に読む時にまた聞く＝ログインの切れ目で止まったままにしない）
    restErr: false,       // 読めなかった（通信など）
    shownOnce: false
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
  function note(where, e) { try { if (window.SUErrors && typeof SUErrors.note === 'function') SUErrors.note(where, e, 'daycare-roster'); } catch (x) { /* 記録できなくても続ける */ } }
  function toast(msg, ng) { var h = H(); try { if (h && h.toast) h.toast(msg, ng); } catch (e) { note('当日の変更の知らせ', e); } }
  function db() { var h = H(); try { return h && h.db ? h.db() : null; } catch (e) { return null; } }
  function residents() { var d = db(); return (d && Array.isArray(d.residents)) ? d.residents : []; }
  /* 入院中の方（入居者マスタの入院の印を重ねた名簿から・送迎表と同じ読み方）。読めない時は空＝誰も外さない */
  function hospIds() {
    var h = H(), out = {};
    try {
      var d = h && typeof h.dbView === 'function' ? h.dbView() : null;
      (d && Array.isArray(d.residents) ? d.residents : []).forEach(function (r) { if (r && r.hospitalized && r.id != null) out[String(r.id)] = true; });
    } catch (e) { note('当日の変更の入院の印', e); }
    return out;
  }
  function hasDb() { var d = db(); return !!(d && Array.isArray(d.residents)); }
  function isField() { var h = H(); try { return !!(h && h.isField && h.isField()); } catch (e) { return false; } }
  /* 決めるボタンを出すか: 共通 DB が決められる人と答え、この端末が現場の端末でない時だけ（現場の端末は見るだけの決まり・CLAUDE.md §2-5） */
  function canDecide() { return st.canDecide && !isField(); }
  function today() { return C.todayJst(Date.now()); }

  /* 使えるか: {ok} か {ok:false, msg, login} */
  function gate() {
    var h = H();
    if (!C || !h) return { ok: false, msg: '部品を読み込めませんでした。画面を読み込み直してください' };
    var routed = false; try { routed = !!h.routed(); } catch (e) { routed = false; }
    if (!routed) return { ok: false, msg: '週間計画が新しい保存先へ切り替わるまで、当日の変更の申し出は使えません。変更は事務所へ口頭で伝えてください' };
    var a = ''; try { a = h.auth(); } catch (e) { a = 'no'; }
    if (a === 'wait') return { ok: false, msg: 'ログインを確かめています…' };
    if (a !== 'ok') return { ok: false, msg: 'ログインすると当日の変更を申し出られます（申し出た人・承認した人をログインのアカウントで残すため）', login: true };
    return { ok: true };
  }

  function rpc(name, args) {
    var h = H();
    return Promise.resolve().then(function () { return h.client(); }).then(function (sb) {
      if (!sb || typeof sb.rpc !== 'function') throw new Error('ログインの部品を読めませんでした');
      var tm = null;
      var late = new Promise(function (ok, ng) { tm = setTimeout(function () { var e = new Error('timeout'); e.dcTimeout = true; ng(e); }, WAIT_MS); });
      return Promise.race([Promise.resolve(sb.rpc(name, args)), late]).then(function (r) {
        clearTimeout(tm);
        if (r && r.error) { var e = new Error(String(r.error.message || '')); e.code = r.error.code; throw e; }
        return r ? r.data : null;
      }, function (e) { clearTimeout(tm); throw e; });
    });
  }
  function callErr(e) {
    var code = (e && e.code) ? String(e.code) : '';
    if (code === '42501') return 'このアカウントではできません。ログインし直してください';
    if (code === 'PGRST202' || code === '42883') return '当日の変更の口がまだ用意されていません。事務所に連絡してください';
    if (e && e.dcTimeout) return '通信がうまくいきませんでした。つながってからもう一度押してください';
    return '通信がうまくいきませんでした。もう一度押してください';
  }
  function newKey() {
    var a = new Uint8Array(8);
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); }
    return 'dd-' + Array.prototype.map.call(a, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');
  }

  function nameOf(id) {
    var list = residents(), hit = null, n = 0;
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id != null && String(list[i].id) === id) { hit = list[i]; n++; }
    return n === 1 ? String(hit.name || '（無名）') : '（週間計画に見つからない方）';
  }

  /* ── 一覧を読む ── */
  function load() {
    var g = gate();
    if (!g.ok) { render(); return Promise.resolve(); }
    var gen = ++st.gen, from = today(), to = C.addDays(from, C.AHEAD);
    st.loading = true; st.loadErr = '';
    render();
    loadRest();
    return rpc('dcr_day_req_list', { p_from: from, p_to: to }).then(function (res) {
      if (gen !== st.gen) return;
      if (!res || res.ok !== true || !Array.isArray(res.rows)) { st.all = null; st.loadErr = C.errText(res && res.error); return; }
      st.all = res.rows.map(C.normRow).filter(Boolean);
      st.from = from;
      st.canDecide = res.can_decide === true;
      needPlan();
    }, function (e) {
      if (gen !== st.gen) return;
      note('当日の変更の一覧', e);
      st.all = null; st.loadErr = callErr(e);
    }).then(function () { if (gen === st.gen) { st.loading = false; pick(); render(); } });
  }
  /* ケアログで押した今日の休みを読む（読むだけ・週間計画も申し出も変えない・2026-12-23）。一覧とは別に読み、読めなくても申し出は止めない */
  function loadRest() {
    if (st.restOff || st.restBusy || !gate().ok) return;
    var d = today();
    st.restBusy = true;
    rpc('daycare_rest_list', { p_day: d }).then(function (res) {
      var m = C.restMap(res);
      st.rest = m ? { day: d, map: m } : null; st.restErr = false;
    }, function (e) {
      var code = (e && e.code) ? String(e.code) : '';
      st.rest = null;
      if (code === 'PGRST202' || code === '42883') { st.restOff = true; st.restErr = false; }   // 口がまだ無い（何も出さない）
      else if (code === '42501') st.restErr = false;   // 断られた（何も出さず、次に読む時にまた聞く）
      else { st.restErr = true; note('ケアログの休み', e); }
    }).then(function () { st.restBusy = false; render(); });
  }
  function pick() { st.rows = st.all ? st.all.filter(function (x) { return x.d === st.day; }) : null; }

  /* 承認済み（置き換わっていない・共通 DB では載っている）のに手元の週間計画に無い分があれば、週間計画を取り直す。
     ほかの端末で承認した分・承認の後の取り直しが保存中で飛んだ分を拾う。同じ申し出で頼むのは1回だけ（取り直しても無い時に繰り返さない） */
  function needPlan() {
    if (!hasDb() || !st.all) return;
    var have = {};
    residents().forEach(function (r) { (r && Array.isArray(r.dcrDay) ? r.dcrDay : []).forEach(function (x) { if (x && typeof x.rq === 'string') have[x.rq] = true; }); });
    var now = Date.now();
    var miss = st.all.filter(function (x) {
      var t = st.refetched[x.id];
      return x.status === 'approved' && !x.superseded && x.reflected === true && !have[x.id] && (!t || (t.n < 3 && now - t.at > 30000));
    });
    if (!miss.length) return;
    /* 本体の取り直しは保存中・取得中だと何もせず戻る（終わったかは分からない）ので、30秒あけて3回まで頼む */
    miss.forEach(function (x) { var t = st.refetched[x.id]; st.refetched[x.id] = { n: (t ? t.n : 0) + 1, at: now }; });
    var h = H(); try { if (h && h.refresh) h.refresh(); } catch (e) { note('当日の変更の後の取り直し', e); }
  }

  function afterWrite(res, okMsg, reloadPlan) {
    if (res && res.ok === true) {
      toast(okMsg);
      if (reloadPlan) { var h = H(); try { if (h && h.refresh) h.refresh(); } catch (e) { note('当日の変更の後の取り直し', e); } }
    } else {
      toast(C.errText(res && res.error), true);
    }
    return load();
  }

  function send() {
    if (st.busy) return;
    var g = gate(); if (!g.ok) { toast(g.msg, true); return; }
    var f = st.form;
    if (!f.key) f.key = newKey();   // 時間切れの後の押し直しは同じ印（共通 DB が同じ行を返す＝二重にならない）
    var b = C.buildRequest({ k: f.key, d: st.day, id: f.id, kind: f.kind, s: f.s, e: f.e, b: f.b, note: f.note }, today());
    if (!b.ok) { toast(b.msg, true); return; }
    st.busy = true; render(true);
    rpc('dcr_day_req_add', { p: b.p }).then(function (res) {
      if (res && res.ok === true && res.again && res.status !== 'pending' && res.status !== 'approved') {
        f.key = '';   // 同じ印の申し出はもう取り下げ・却下された（次は新しい申し出として送る）
        toast('同じ申し出はもう' + (res.status === 'rejected' ? '却下' : '取り下げ') + 'されています。もう一度送ると新しい申し出になります', true);
        return load();
      }
      if (res && res.ok === true) { st.form = { kind: f.kind, id: '', s: '', e: '', b: false, note: '', key: '' }; }
      return afterWrite(res, res && res.again ? '申し出は届いていました（事務所が承認すると週間計画に入ります）' : '申し出を送りました（事務所が承認すると週間計画に入ります）', false);
    }, function (e) { note('当日の変更の申し出', e); toast('申し出を送れませんでした（' + callErr(e) + '）。届いているかもしれないので、一覧を確かめてください', true); return load(); })
      .then(function () { st.busy = false; render(true); });
  }

  function decide(row, ok) {
    if (st.busy) return;
    var what = nameOf(row.res) + ' さん　' + C.dateLabel(row.d) + '　' + C.changeText(row.kind, row.s, row.e, row.b);
    var again = row.status === 'approved';
    var q = again ? ('週間計画にもう一度反映しますか？\n' + what)
      : ok ? ('承認して、週間計画のこの日の予定に入れますか？\n' + what) : ('却下しますか？（週間計画は変わりません）\n' + what);
    if (!window.confirm(q)) return;
    st.busy = true; render(true);
    rpc('dcr_day_req_decide', { p_id: row.id, p_ok: !!ok }).then(function (res) {
      /* 承認できた時は、もう載っていた（unchanged）時も週間計画を取り直す（時間切れの後の押し直しで、手元が古いままにしない） */
      return afterWrite(res, ok ? (res && res.unchanged ? '週間計画にもう入っています' : again ? '週間計画にもう一度反映しました' : '承認して、週間計画に入れました') : '却下しました', ok && res && res.ok === true);
    }, function (e) { note('当日の変更の承認', e); toast('決められませんでした（' + callErr(e) + '）。一覧を読み直しました', true); return load(); })
      .then(function () { st.busy = false; render(true); });
  }

  function withdraw(row) {
    if (st.busy) return;
    if (!window.confirm('この申し出を取り下げますか？\n' + nameOf(row.res) + ' さん　' + C.changeText(row.kind, row.s, row.e, row.b))) return;
    st.busy = true; render(true);
    rpc('dcr_day_req_withdraw', { p_id: row.id }).then(function (res) {
      return afterWrite(res, '取り下げました', false);
    }, function (e) { note('当日の変更の取り下げ', e); toast('取り下げられませんでした（' + callErr(e) + '）。一覧を読み直しました', true); return load(); })
      .then(function () { st.busy = false; render(true); });
  }

  /* ── 描く ── */
  function btn(txt, cls, fn, label) {
    var b = el('button', 'dd-btn' + (cls ? ' ' + cls : ''), txt);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    b.disabled = st.busy;
    b.addEventListener('click', fn);
    return b;
  }

  function renderDayHead(box) {
    var t = today();
    if (!st.day || st.day < t || st.day > C.addDays(t, C.AHEAD)) st.day = t;
    /* 日付が変わった（0時を過ぎた）ら、前の期間の一覧を捨てて読み直す（遅れて届いた答えも世代で捨てる） */
    if (st.all && st.from && st.from !== t) { st.all = null; st.rows = null; st.gen++; st.loading = false; }
    var wait = {};
    (st.all || []).forEach(function (x) { if (x.status === 'pending') wait[x.d] = (wait[x.d] || 0) + 1; });
    var head = el('div', 'dd-head');
    var lab = el('label', 'dd-lab', '日付');
    var sel = el('select', 'dd-sel'); sel.id = 'ddDay';
    lab.htmlFor = 'ddDay';
    sel.disabled = st.busy;
    C.dateChoices(t).forEach(function (d) { var o = el('option', null, C.dateLabel(d, t) + (wait[d] ? '　承認待ち' + wait[d] : '')); o.value = d; if (d === st.day) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', function () { st.day = sel.value; st.form.key = ''; pick(); render(true); });   // 14日分はもう読んである（日で絞るだけ）
    head.appendChild(lab); head.appendChild(sel);
    head.appendChild(btn('一覧を読み直す', null, function () { load(); }, 'この日の申し出の一覧を読み直す'));
    box.appendChild(head);
  }

  /* 画面上部の「入院中の表示」がオンか。読めない時はオン（今までどおり出す） */
  function hospShown() {
    try { var h = window.DcrDayHost; return !(h && typeof h.hospShown === 'function' && h.hospShown() === false); } catch (e) { note('入院中の表示のスイッチ', e); return true; }
  }

  function renderPlan(box) {
    var sec = el('section', 'dd-sec');
    sec.appendChild(el('h2', 'dd-h', 'この日の通所（承認した変更を反映）'));
    if (!hasDb()) { sec.appendChild(el('p', 'dd-empty', '週間計画を読み込んでいます…（出ない時は画面の［更新］を押してください）')); box.appendChild(sec); return; }
    /* 数え方は送迎表と同じ（その日までに予約の計画へ切り替わる方はその計画の曜日で出す・入院中の方は人数に入れない・2026-12-23） */
    var T = window.DcrTrCalc, list = residents(), hosp = hospIds();
    if (T && typeof T.onDay === 'function') list = list.map(function (r) { return r && typeof r === 'object' ? T.onDay(r, st.day) : r; });
    /* 送迎表（DcrTrCalc.riders）と同じ方を外す: 非表示の方・同じ番号が2人いる方 */
    var seen = {}, dup = {};
    list = list.filter(function (r) { return r && typeof r === 'object' && r.id != null && r.id !== '' && !r.dcrHidden; });
    list.forEach(function (r) { var k = String(r.id); if (seen[k]) dup[k] = true; seen[k] = true; });
    list = list.filter(function (r) { return !dup[String(r.id)]; });
    var nDup = Object.keys(dup).length;
    if (nDup) sec.appendChild(el('p', 'dd-sum', '週間計画で同じ番号の方が' + nDup + '組いるため外しています（週間計画で確かめてください）'));
    var v = C.dayView(list, st.day), nHosp = 0;
    if (!v.length) { sec.appendChild(el('p', 'dd-empty', 'この日の通所の予定はありません')); box.appendChild(sec); return; }
    /* 画面上部の「入院中の表示」がオフの間は、入院中の方の行も人数の文も出さない（来る方の人数は元から数えていない・2026-12-29 本人指示） */
    var showHosp = hospShown();
    if (!showHosp) v = v.filter(function (p) { return !(p.id && hosp[p.id]); });
    if (!v.length) { sec.appendChild(el('p', 'dd-empty', 'この日に出す方はいません（画面上部のスイッチで隠している方がいます）')); box.appendChild(sec); return; }
    var tb = el('table', 'dd-tbl'); tb.setAttribute('aria-label', 'この日の通所');
    var hr = el('tr'); ['氏名', '週間計画の予定', 'この日の変更', 'この日'].forEach(function (x) { var th = el('th', null, x); th.scope = 'col'; hr.appendChild(th); });
    var th0 = el('thead'); th0.appendChild(hr); tb.appendChild(th0);
    var body = el('tbody'); var nIn = 0, nRest = 0;
    var rest = st.rest && st.rest.day === st.day ? st.rest.map : null;   // 今日の分だけ（ほかの日を見ている時は出さない）
    v.forEach(function (p) {
      var inHosp = !!(p.eff && p.id && hosp[p.id]);   /* 休みの方は休みとして出す（送迎表と同じ順） */
      if (inHosp) nHosp++;
      var tr = el('tr', p.chg ? 'dd-chg' : null);
      tr.appendChild(el('td', 'dd-nm', p.name));
      tr.appendChild(el('td', null, p.base ? (p.base.s + '〜' + p.base.e + (p.base.b ? '（入浴）' : '')) : '―'));
      tr.appendChild(el('td', null, p.chg ? '◆ ' + C.changeText(p.chg.k, p.chg.s, p.chg.e, p.chg.b) : ''));
      var here = p.eff && !inHosp, tEff = p.eff ? (p.eff.s + '〜' + p.eff.e + (p.eff.b ? '（入浴）' : '')) : '';
      var td = el('td', here ? null : 'dd-off', inHosp ? null : p.eff ? tEff : '来ない');
      if (inHosp) td.appendChild(el('span', 'hosp-y', '入院中'));   /* ほかの画面と同じ黄色（su-theme.css・画面だけ・2026-12-26 本人指示） */
      if (here && C.restShown(p, rest)) {   /* ケアログで休み: 休みを先に出し、週間計画の時刻は「予定」と添える（読むだけ） */
        nRest++;
        td.textContent = '';
        td.appendChild(el('span', 'dd-rest', 'ケアログで休み'));
        td.appendChild(el('span', 'dd-plan', '予定 ' + tEff));
      }
      tr.appendChild(td);
      if (p.eff && !inHosp) nIn++;
      body.appendChild(tr);
    });
    tb.appendChild(body); sec.appendChild(tb);
    sec.appendChild(el('p', 'dd-sum', '来る方 ' + nIn + '名' + (nHosp ? '（入院中の ' + nHosp + '名は外しています）' : '') + (nRest ? '（うち ' + nRest + '名はケアログで休みのため、来るのは ' + (nIn - nRest) + '名）' : '') + '（◆＝承認した当日の変更・週間計画の曜日の予定と帳票の5つのタブは変わりません）'));
    if (nRest) sec.appendChild(el('p', 'dd-sum', '「ケアログで休み」は、ケアログの今日の画面で休みになっている方です。週間計画は変わっていません。変える時は、下の「変更を申し出る」から休みを送ってください'));
    if (st.restErr && st.day === today()) sec.appendChild(el('p', 'dd-sum', 'ケアログの休みは読めませんでした。［一覧を読み直す］で読み直せます'));
    box.appendChild(sec);
  }

  function renderList(box) {
    var sec = el('section', 'dd-sec');
    sec.appendChild(el('h2', 'dd-h', 'この日の申し出'));
    if (st.loading && !st.all) { sec.appendChild(el('p', 'dd-empty', '読み込んでいます…')); box.appendChild(sec); return; }
    if (st.loadErr) { var p = el('p', 'dd-err', '⚠ 一覧を読めませんでした（' + st.loadErr + '）'); p.setAttribute('role', 'alert'); sec.appendChild(p); box.appendChild(sec); return; }
    if (!st.rows || !st.rows.length) { sec.appendChild(el('p', 'dd-empty', 'この日の申し出はありません')); box.appendChild(sec); return; }
    var ul = el('ul', 'dd-list');
    st.rows.forEach(function (r) {
      var li = el('li', 'dd-item dd-' + r.status);
      var top = el('div', 'dd-row1');
      top.appendChild(el('span', 'dd-badge dd-b-' + r.status, C.STATUS_LABEL[r.status]));
      top.appendChild(el('span', 'dd-who', nameOf(r.res) + ' さん'));
      top.appendChild(el('span', 'dd-what', C.changeText(r.kind, r.s, r.e, r.b)));
      li.appendChild(top);
      if (r.note) li.appendChild(el('div', 'dd-note', '理由: ' + r.note));
      var rec = '申し出: ' + r.reqWho + '　' + r.reqAt;
      if (r.decWho) rec += '　／　' + (r.status === 'approved' ? '承認' : r.status === 'rejected' ? '却下' : '取り下げ') + ': ' + r.decWho + '　' + r.decAt;
      li.appendChild(el('div', 'dd-rec', rec));
      if (r.status === 'approved' && r.superseded) {
        li.appendChild(el('div', 'dd-rec', '同じ日に後から承認した申し出に置き換わりました'));
      } else if (r.status === 'approved' && r.reflected === false) {
        var w = el('div', 'dd-err', '⚠ 週間計画にこの変更が載っていません（ほかの端末の古い保存で戻った可能性があります）');
        li.appendChild(w);
      }
      var acts = el('div', 'dd-acts');
      if (canDecide() && r.status === 'pending') {
        acts.appendChild(btn('承認して反映', 'dd-pri', function () { decide(r, true); }, nameOf(r.res) + ' さんの申し出を承認して週間計画に入れる'));
        acts.appendChild(btn('却下', null, function () { decide(r, false); }, nameOf(r.res) + ' さんの申し出を却下する'));
      }
      if (canDecide() && r.status === 'approved' && r.reflected === false && !r.superseded) {
        acts.appendChild(btn('もう一度反映', 'dd-pri', function () { decide(r, true); }, nameOf(r.res) + ' さんの承認済みの変更を週間計画にもう一度入れる'));
      }
      if (r.status === 'pending' && (r.mine || canDecide())) {
        acts.appendChild(btn('取り下げ', null, function () { withdraw(r); }, nameOf(r.res) + ' さんの申し出を取り下げる'));
      }
      if (acts.childNodes.length) li.appendChild(acts);
      ul.appendChild(li);
    });
    sec.appendChild(ul);
    if (!canDecide() && st.rows.some(function (r) { return r.status === 'pending'; })) sec.appendChild(el('p', 'dd-sum', st.canDecide ? '承認・却下は事務所PCで行います（この端末は現場用）' : '承認待ちの申し出は、事務所が承認すると週間計画に入ります'));
    box.appendChild(sec);
  }

  function renderForm(box) {
    var f = st.form;
    var sec = el('section', 'dd-sec'); sec.id = 'ddForm';
    sec.appendChild(el('h2', 'dd-h', '変更を申し出る'));
    if (!hasDb()) { sec.appendChild(el('p', 'dd-empty', '週間計画を読み込んでから申し出られます')); box.appendChild(sec); return; }
    var kinds = el('div', 'dd-kinds'); kinds.setAttribute('role', 'radiogroup'); kinds.setAttribute('aria-label', '変更の種類');
    C.KINDS.forEach(function (k) {
      var lab = el('label', 'dd-radio');
      var r = el('input'); r.type = 'radio'; r.name = 'ddKind'; r.value = k; r.checked = f.kind === k; r.disabled = st.busy;
      r.addEventListener('change', function () { if (r.checked) { f.kind = k; f.id = ''; f.s = ''; f.e = ''; f.b = false; f.key = ''; render(true); } });
      lab.appendChild(r); lab.appendChild(document.createTextNode(C.KIND_LABEL[k]));
      kinds.appendChild(lab);
    });
    sec.appendChild(kinds);
    var cand = C.candidates(residents(), st.day, f.kind);
    if (!hospShown()) { var hp = hospIds(); cand = cand.filter(function (c) { return !hp[String(c.id)]; }); }   // 入院中の表示がオフの間は選ぶ欄にも出さない（2026-12-29）
    if (f.id && !cand.some(function (c) { return c.id === f.id; })) { f.id = ''; f.key = ''; }
    var row = el('div', 'dd-field');
    var lab = el('label', 'dd-lab', '利用者'); lab.htmlFor = 'ddRes';
    var sel = el('select', 'dd-sel'); sel.id = 'ddRes'; sel.disabled = st.busy;
    var o0 = el('option', null, cand.length ? '選んでください' : (f.kind === 'extra' ? 'この曜日に予定の無い方がいません' : 'この曜日に通所の予定のある方がいません')); o0.value = ''; sel.appendChild(o0);
    cand.forEach(function (c) { var o = el('option', null, c.name + (c.base ? '（' + c.base.s + '〜' + c.base.e + '）' : '')); o.value = c.id; if (c.id === f.id) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', function () {
      f.id = sel.value; f.key = '';
      var c = cand.filter(function (x) { return x.id === f.id; })[0];
      if (f.kind === 'time' && c && c.base) { f.s = c.base.s; f.e = c.base.e; }
      render(true);
    });
    row.appendChild(lab); row.appendChild(sel); sec.appendChild(row);
    if (f.kind !== 'absent') {
      var tr = el('div', 'dd-field dd-times');
      [['s', f.kind === 'time' ? '迎え（来る時刻）' : '来る時刻'], ['e', f.kind === 'time' ? '送り（帰る時刻）' : '帰る時刻']].forEach(function (x) {
        var l = el('label', 'dd-lab', x[1]); l.htmlFor = 'ddT' + x[0];
        var i = el('input', 'dd-in'); i.type = 'time'; i.id = 'ddT' + x[0]; i.value = f[x[0]] || ''; i.disabled = st.busy; i.step = 300;
        var keep = function () { if (f[x[0]] !== i.value) { f[x[0]] = i.value; f.key = ''; } };
        i.addEventListener('input', keep); i.addEventListener('change', keep);
        var w = el('span', 'dd-tw'); w.appendChild(l); w.appendChild(i); tr.appendChild(w);
      });
      sec.appendChild(tr);
      if (f.kind === 'extra') {
        var bl = el('label', 'dd-check');
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!f.b; cb.disabled = st.busy;
        cb.addEventListener('change', function () { f.b = cb.checked; f.key = ''; });
        bl.appendChild(cb); bl.appendChild(document.createTextNode('入浴あり'));
        sec.appendChild(bl);
      }
    }
    var nr = el('div', 'dd-field');
    var nl = el('label', 'dd-lab', '理由（任意・' + C.NOTE_MAX + '字まで）'); nl.htmlFor = 'ddNote';
    var ni = el('input', 'dd-in dd-note-in'); ni.type = 'text'; ni.id = 'ddNote'; ni.maxLength = C.NOTE_MAX; ni.value = f.note || ''; ni.disabled = st.busy;
    ni.setAttribute('autocomplete', 'off');
    ni.addEventListener('input', function () { f.note = ni.value; f.key = ''; });
    nr.appendChild(nl); nr.appendChild(ni); sec.appendChild(nr);
    var go = btn(st.busy ? '送っています…' : '申し出を送る', 'dd-pri dd-send', send);
    sec.appendChild(go);
    sec.appendChild(el('p', 'dd-sum', '送るだけでは週間計画は変わりません。事務所が承認した時に、この日の予定に入ります'));
    box.appendChild(sec);
  }

  /* 申し出の窓の入力欄（選ぶ・時刻・理由）に焦点がある間か（この間の裏の描き直しは後に回す＝入れかけ・選びかけ・かな変換を切らない） */
  function inForm() {
    var f = $('ddForm'), a = document.activeElement;
    return !!(f && a && f.contains(a) && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName));
  }

  /* force＝自分の操作（押した・選んだ）による描き直し。それ以外（一覧の読み直し・本体の描き直し）は入力中なら後に回す */
  function render(force) {
    var box = $('dcrDayBox');
    if (!box || !C) return;
    if (!force && inForm()) { st.later = true; updateTab(); return; }
    st.later = false;
    if (!st.hooked) {
      st.hooked = true;
      box.addEventListener('focusout', function () { setTimeout(function () { if (st.later && !inForm()) { try { render(true); } catch (e) { note('当日の変更の描き直し', e); } } }, 0); });
    }
    var keep = document.activeElement && box.contains(document.activeElement) ? document.activeElement.id : '';
    box.textContent = '';
    if (!st.day) st.day = today();
    var g = gate();
    renderDayHead(box);
    if (!g.ok) {
      var m = el('p', 'dd-gate', g.msg); m.setAttribute('role', 'status'); box.appendChild(m);
      if (g.login) { var a = el('a', 'dd-btn dd-pri', 'ログインの画面を開く'); a.href = 'login.html'; box.appendChild(a); }
      renderPlan(box);
      updateTab();
      return;
    }
    renderPlan(box);
    renderList(box);
    renderForm(box);
    updateTab();
    /* 開いている間にログインが確かめ終わった・切り替わった時は、まだ読んでいなければ一覧を読む（失敗の後は［一覧を読み直す］まで読まない＝繰り返さない） */
    if (isShown() && st.all === null && !st.loading && !st.loadErr) setTimeout(load, 0);
    if (keep && $(keep)) { try { $(keep).focus(); } catch (e) { /* 焦点を戻せなくても描画は続ける */ } }
  }

  function updateTab() {
    var b = document.querySelector('.tnav button[data-sc="sc-today"]');
    if (!b) return;
    var n = (st.all || []).filter(function (r) { return r.status === 'pending'; }).length;   // 今日から14日先までの承認待ち
    b.textContent = n ? ('当日の変更（承認待ち' + n + '）') : '当日の変更';
  }

  function isShown() { var s = $('sc-today'); return !!(s && s.classList.contains('on')); }
  function poll() {
    if (st.pollTm) clearInterval(st.pollTm);
    st.pollTm = setInterval(function () { if (isShown() && !document.hidden && !st.busy) load(); }, POLL_MS);
  }

  window.DcrDay = {
    render: function () { try { render(); } catch (e) { note('当日の変更の描画', e); } },
    shown: function () {
      try {
        if (!st.shownOnce) { st.shownOnce = true; poll(); document.addEventListener('visibilitychange', function () { if (!document.hidden && isShown()) load(); }); }
        load();   // load が描く（先に描くと読みに行く予約が重なり、一覧を2回読む）
      } catch (e) { note('当日の変更を開く', e); }
    }
  };
  window.DcrDay.render();
  if (isShown()) window.DcrDay.shown();
})();
