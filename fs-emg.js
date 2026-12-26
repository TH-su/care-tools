/* fs-emg.js — フェイスシートの「病院・救急隊用」の紙（A4 1枚）を刷る画面の部品（本人指示 2026-12-21・文と位置と紙の並びは仮置き）
 * ════════════════════════════════════════════════════════════════
 * 何をするか:
 *   ・現場の端末: 一覧の1人ずつの札の下に「🚑 病院・救急隊用」を置く。押す → 確かめの窓の OK の2押しで刷る
 *   ・事務所の端末: 詳細の画面の「渡す相手」で「病院・救急隊用」を選ぶ → 確かめの窓の OK で刷る（選びはすぐ社内用へ戻す）
 *   ・OK の後にだけ、共通 DB（統合 0245 の fs_emg_get）からその方1人分を読む。読んだ時に、刷った日時・相手の種類・読んだ人の
 *     控えが共通 DB に残る（画面からは番号だけを送る・日時はデータベースが決める）
 * 決まり:
 *   ・読んだ中身は紙の箱（#fsEmgPaper・画面には出さない＝印刷の時だけ見える）とメモリだけ。端末（localStorage・sessionStorage）・
 *     URL に置かない。刷り終わった時・別の操作に移った時・端末の用途が変わった時・10分たった時に捨てる。外部の AI へは送らない
 *   ・ログインしていない端末・口がまだ無い時は読まず、職員に分かる文で知らせる（Google へは流さない）
 *   ・遅れて届いた答え（押した後に端末の用途が変わった・別の方を押し直した）は捨てる
 *   ・紙は文字の大きさ（CSS 変数 --fe-fs）だけで A4 1枚に収める（zoom・transform:scale は使わない）
 *   ・今ある3つの部品（一覧・詳細・印刷）の関数は変えない。読むのは isField・devGen・roster・toast・fsAuthLoad_・$ だけ
 *   ・画面の文字は createElement と textContent だけで組む（innerHTML を使わない）
 * ★読み込めなくても画面は今までどおり動く（ボタンが出ないだけ）。例外を外に出さない
 */
(function () {
  'use strict';
  if (window.FsEmg) return;
  var C = window.FsEmgCalc;
  if (!C || typeof C.sheet !== 'function') return;

  var seq = 0;          /* 押すたびに進める（遅れた答えを捨てる） */
  var live = null;      /* {seq, gen, timer} 紙を出している間だけ */
  var busy = false;
  var KEEP_MS = 10 * 60 * 1000;
  var RPC_MS = 20000;   /* 答えを待つ長さ（電波の悪い夜でも、押せないままにしない） */

  function $id(id) { return document.getElementById(id); }
  function field() { try { return typeof isField === 'function' && isField(); } catch (e) { return false; } }
  function gen() { try { return typeof devGen === 'number' ? devGen : 0; } catch (e) { return 0; } }
  function say(m, ms) { try { if (typeof toast === 'function') toast(m, ms || 6000); } catch (e) { note('知らせ', e); } }
  function note(what, e) { try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('病院・救急隊用', what, e); } catch (e2) { /* 記録できなくても続ける */ } }
  function hasLogin() {
    try { for (var i = 0; i < localStorage.length; i++) if (/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i) || '')) return true; }
    catch (e) { note('ログインの印', e); }
    return false;
  }
  /* 今どの画面のどの方を開いているか（待つ間に一覧の種類・画面・方が変わったら、答えを捨てる） */
  function where() {
    var v = '', on = false, id = '';
    try { v = typeof curView === 'undefined' ? '' : String(curView); } catch (e) { v = ''; }
    try { var sc = $id('sc-view'); on = !!(sc && sc.classList.contains('on')); } catch (e2) { on = false; }
    try { id = (on && typeof duCurId_ === 'function') ? String(duCurId_() || '') : ''; } catch (e3) { id = ''; }
    return v + '|' + (on ? 'view' : 'list') + '|' + id;
  }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function nameOf(id) {
    try {
      var list = (typeof roster !== 'undefined' && Array.isArray(roster)) ? roster : [];
      for (var i = 0; i < list.length; i++) if (String(list[i].masterId) === String(id)) return String(list[i].name || '');
    } catch (e) { note('名簿', e); }
    return '';
  }
  function rpc(name, args) {
    return Promise.resolve().then(function () { return typeof fsAuthLoad_ === 'function' ? fsAuthLoad_() : null; }).then(function () {
      if (!window.SUAuth || typeof window.SUAuth.client !== 'function') return { kind: 'line' };
      var late = new Promise(function (res) { setTimeout(function () { res({ kind: 'line' }); }, RPC_MS); });
      return Promise.race([Promise.resolve(window.SUAuth.client().rpc(name, args)).then(function (r) { return C.rpcKind(r); }), late]);
    }).catch(function (e) { note(name, e); return { kind: 'line' }; });
  }
  function ask(msg) {
    try { if (window.SUDialog && typeof window.SUDialog.confirm === 'function') return Promise.resolve(window.SUDialog.confirm(msg)); }
    catch (e) { note('確かめの窓', e); }
    return Promise.resolve(window.confirm(msg));
  }

  /* ── 紙を組む（textContent だけ）── */
  function kv(box, k, v) {
    var r = el('div', 'fe-kv');
    r.appendChild(el('span', 'fe-k', k));
    r.appendChild(el('span', v ? 'fe-v' : 'fe-v fe-none', v || C.NONE));
    box.appendChild(r);
  }
  function sec(paper, key, cls) {
    var s = el('section', 'fe-sec fe-' + key + (cls ? ' ' + cls : ''));
    s.appendChild(el('h2', 'fe-h', C.SEC_LABEL[key]));
    paper.appendChild(s);
    return s;
  }
  function para(box, text, cls) { box.appendChild(el('p', 'fe-p' + (cls ? ' ' + cls : ''), text)); }
  function build(s) {
    var p = el('div', 'fe-sheet');
    var head = el('header', 'fe-head');
    var fac = '';
    try { var F = window.SUFacility; fac = (F && typeof F.ready === 'function' && F.ready() && typeof F.nameOf === 'function') ? String(F.nameOf('施設名') || '') : ''; } catch (e) { fac = ''; }
    head.appendChild(el('div', 'fe-stamp', C.stampText(s) + (fac ? '　' + fac : '')));
    var w = s.who, age = C.ageOn(w.birthDate, s.today);
    var nm = el('h1', 'fe-name');
    if (w.kana) nm.appendChild(el('span', 'fe-kana', w.kana));
    nm.appendChild(el('span', 'fe-nm', w.name + ' 様'));
    head.appendChild(nm);
    var bits = [];
    if (w.gender) bits.push(w.gender);
    if (w.birthDate) bits.push(w.birthDate.replace(/^(\d{4})-(\d{2})-(\d{2})$/, function (m, y, mo, da) { return y + '年' + (+mo) + '月' + (+da) + '日生'; }) + (age ? '（' + age + '歳）' : ''));
    if (w.room) bits.push(w.room + '号室');
    if (w.careLevel) bits.push(w.careLevel);
    if (w.bloodType) bits.push('血液型 ' + w.bloodType);
    if (w.height) bits.push(w.height + 'cm');
    if (w.weight) bits.push(w.weight + 'kg');
    if (w.hospitalized) bits.push('入院中');
    head.appendChild(el('div', 'fe-bits', bits.join('　')));
    p.appendChild(head);

    /* DNAR などの意向は、見落とさないよう氏名のすぐ下の帯にも出す（節は下にもある） */
    var top = el('div', 'fe-top');
    top.appendChild(el('span', 'fe-top-k', 'DNAR'));
    top.appendChild(el('span', s.wish.dnar ? 'fe-top-v' : 'fe-top-v fe-none', s.wish.dnar || C.NONE));
    top.appendChild(el('span', 'fe-top-k', 'アレルギー'));
    var algLine = [s.alg.allergy].concat(s.alg.allergens.length ? ['食物: ' + s.alg.allergens.join('・')] : []).filter(Boolean).join('／');
    top.appendChild(el('span', algLine ? 'fe-top-v' : 'fe-top-v fe-none', algLine || C.NONE));
    p.appendChild(top);

    var cols = el('div', 'fe-cols'), L = el('div', 'fe-col'), R = el('div', 'fe-col');
    cols.appendChild(L); cols.appendChild(R); p.appendChild(cols);

    var a = sec(L, 'meds');
    a.appendChild(el('h3', 'fe-h3', '定期薬'));
    if (s.meds.regular.length) { var ol = el('ol', 'fe-list'); s.meds.regular.forEach(function (l) { ol.appendChild(el('li', null, l)); }); a.appendChild(ol); }
    else para(a, C.NONE, 'fe-none');
    a.appendChild(el('h3', 'fe-h3', '頓服'));
    if (s.meds.prn.length) { var ul = el('ul', 'fe-list'); s.meds.prn.forEach(function (l) { ul.appendChild(el('li', null, l)); }); a.appendChild(ul); }
    else para(a, C.NONE, 'fe-none');
    if (s.meds.sleep) kv(a, '睡眠薬', s.meds.sleep);
    if (s.meds.highRisk) kv(a, '注意の要る薬', s.meds.highRisk);
    if (s.meds.sideEffects) kv(a, '副作用歴', s.meds.sideEffects);
    if (s.meds.notes) kv(a, '薬の備考', s.meds.notes);

    var b = sec(R, 'alg');
    kv(b, 'アレルギー', s.alg.allergy);
    kv(b, '食物アレルゲン', s.alg.allergens.join('・'));
    if (s.alg.forbidden) kv(b, '禁食', '選択あり（' + s.alg.forbidden + '件・食形態の一覧を確認）');
    if (s.alg.infections) kv(b, '感染症', s.alg.infections);
    if (s.alg.medicalCare) kv(b, '医療的ケア', s.alg.medicalCare);

    var h = sec(R, 'hist');
    if (s.hist.diseases.length) {
      var hl = el('ul', 'fe-list');
      s.hist.diseases.forEach(function (x) { hl.appendChild(el('li', null, x.name + ([x.onset, x.hospital].filter(Boolean).length ? '（' + [x.onset, x.hospital].filter(Boolean).join('・') + '）' : ''))); });
      if (s.hist.more) hl.appendChild(el('li', null, 'ほか ' + s.hist.more + ' 件（入居者マスタを確認）'));
      h.appendChild(hl);
    }
    if (s.hist.current) kv(h, '現病', s.hist.current);
    if (s.hist.past) kv(h, '既往', s.hist.past);
    if (s.hist.psych) kv(h, '精神疾患の既往', s.hist.psych);
    if (!s.hist.diseases.length && !s.hist.current && !s.hist.past && !s.hist.psych) para(h, C.NONE, 'fe-none');

    var ad = sec(R, 'adl');
    kv(ad, '寝たきり度', [s.adl.adl, s.adl.bedriddenRank].filter(function (x, i, arr) { return x && arr.indexOf(x) === i; }).join('／'));
    kv(ad, '移動', [s.adl.mobility, s.adl.moveAid].filter(Boolean).join('／'));
    kv(ad, '食事・嚥下', [s.adl.mealForm, s.adl.swallow, s.adl.thickener ? 'とろみ ' + s.adl.thickener : '', s.adl.denture ? '義歯 ' + s.adl.denture : ''].filter(Boolean).join('／'));
    kv(ad, '排泄', s.adl.excreteWay);
    if (s.adl.vision || s.adl.hearing) kv(ad, '視力・聴力', [s.adl.vision, s.adl.hearing].filter(Boolean).join('／'));
    kv(ad, '認知症', [s.cog.dementia ? '自立度 ' + s.cog.dementia : '', s.cog.exists, s.cog.type, s.cog.score].filter(Boolean).join('／'));
    kv(ad, '意思疎通', [s.cog.commLevel, s.cog.communicate, s.cog.decision].filter(Boolean).join('／'));

    var wk = sec(p, 'week', 'fe-wide');
    var tb = el('table', 'fe-tbl'), th = el('tr');
    ['日', 'バイタル（体温・血圧・脈拍・SpO2）', '食事（主/副・10が全量）', '目印'].forEach(function (t) { th.appendChild(el('th', null, t)); });
    tb.appendChild(th);
    var any = false;
    C.weekRows(s).forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', 'fe-d', r.md));
      tr.appendChild(el('td', null, r.vitals.join('　｜　')));
      tr.appendChild(el('td', null, r.meals.join('　')));
      tr.appendChild(el('td', null, r.flags.join('・')));
      if (r.vitals.length || r.meals.length) any = true;
      tb.appendChild(tr);
    });
    wk.appendChild(tb);
    if (!any) para(wk, 'この7日の記録はありません。', 'fe-none');

    var low = el('div', 'fe-cols'), LL = el('div', 'fe-col'), LR = el('div', 'fe-col');
    low.appendChild(LL); low.appendChild(LR); p.appendChild(low);
    var f = sec(LL, 'fam');
    if (s.fam.length) {
      s.fam.forEach(function (x) {
        var fl = C.famLine(x), row = el('div', 'fe-famrow');
        row.appendChild(el('span', 'fe-fam-h', fl.head));
        row.appendChild(el('span', x.phone ? 'fe-fam-p' : 'fe-fam-p fe-none', fl.phone));
        if (fl.tail) row.appendChild(el('span', 'fe-fam-t', '（' + fl.tail + '）'));
        f.appendChild(row);
      });
    } else para(f, C.NONE, 'fe-none');
    var wi = sec(LR, 'wish');
    kv(wi, 'DNAR', s.wish.dnar);
    kv(wi, 'そのほかの意向', s.wish.acp);
    var dc = sec(LR, 'doc');
    kv(dc, 'かかりつけ医', [s.doc.hospital, s.doc.doctor].filter(Boolean).join('　') + (s.doc.hospitalTel ? '　' + s.doc.hospitalTel : ''));
    if (s.doc.emergencyHospital || s.doc.emergencyHospitalTel) kv(dc, '緊急時の病院', [s.doc.emergencyHospital, s.doc.emergencyHospitalTel].filter(Boolean).join('　'));
    if (s.doc.pharmacy || s.doc.pharmacyTel) kv(dc, '薬局', [s.doc.pharmacy, s.doc.pharmacyTel].filter(Boolean).join('　'));

    var foot = el('footer', 'fe-foot');
    var ml = C.missLabels(s.miss);
    if (ml.length) foot.appendChild(el('div', 'fe-miss', '記載なしの項目: ' + ml.join('・') + '（施設に記録がありません。「該当なし」とは限りません）'));
    foot.appendChild(el('div', 'fe-cav', 'この紙は印刷した時点の施設の記録です。処方はお薬手帳・薬剤情報提供書でもご確認ください。'));
    p.appendChild(foot);
    return p;
  }

  /* ── A4 1枚に収める（文字の大きさだけを下げる）── */
  var FS_STEPS = [10.5, 10, 9.5, 9, 8.5, 8, 7.5, 7, 6.5, 6];
  function fit(paper) {
    var root = document.documentElement;
    root.classList.add('fs-emg-measure');
    var probe = el('div', 'fe-probe');
    paper.appendChild(probe);
    var limit = probe.offsetHeight;   /* 紙の中身の高さ（mm → px は CSS が決める） */
    paper.removeChild(probe);
    var sheet = paper.firstElementChild, used = FS_STEPS[FS_STEPS.length - 1], ok = false;
    for (var i = 0; i < FS_STEPS.length; i++) {
      paper.style.setProperty('--fe-fs', FS_STEPS[i] + 'pt');
      if (limit > 0 && sheet.offsetHeight <= limit) { used = FS_STEPS[i]; ok = true; break; }
    }
    if (!ok) paper.style.setProperty('--fe-fs', used + 'pt');
    root.classList.remove('fs-emg-measure');
    return { pt: used, fits: ok || !(limit > 0) };
  }

  function paperBox() {
    var p = $id('fsEmgPaper');
    if (!p) { p = el('div'); p.id = 'fsEmgPaper'; p.setAttribute('aria-hidden', 'true'); document.body.appendChild(p); }
    return p;
  }
  function wipe() {
    try {
      if (live && live.timer) clearTimeout(live.timer);
      live = null;
      document.documentElement.classList.remove('fs-emg-on', 'fs-emg-measure');
      var p = $id('fsEmgPaper');
      if (p) { p.textContent = ''; p.style.removeProperty('--fe-fs'); }
    } catch (e) { note('紙を捨てる', e); }
  }

  /* ── 押してから刷るまで ── */
  function start(id, opts) {
    if (busy) { say('「' + C.LABEL + '」の紙を用意しています。少しお待ちください。', 4000); return Promise.resolve(false); }
    id = String(id == null ? '' : id);
    if (!C.idOk(id)) { say('この方は番号の形が違うため、「' + C.LABEL + '」の紙を刷れません。事務所に伝えてください。'); return Promise.resolve(false); }
    if (!hasLogin()) { say(C.LOGIN_MSG, 9000); return Promise.resolve(false); }
    wipe();
    var my = ++seq, g = gen(), wasField = field();
    busy = true;
    var at = where();
    /* 押した回・用途の世代・用途・開いている画面と方が、押した時のままの時だけ進む */
    var fresh = function () { return my === seq && g === gen() && wasField === field() && at === where(); };
    /* 事務所の端末だけ、前に刷った控えを確かめの窓に添える（現場のアカウントは控えの一覧を読めない） */
    var pre = wasField ? Promise.resolve([]) : rpc('fs_emg_log', { p_resident_id: id }).then(function (x) { return x.kind === 'ok' ? C.logLines(x.data) : []; });
    return pre.then(function (lines) {
      if (!fresh()) return false;
      return ask(C.confirmText((opts && opts.name) || nameOf(id), lines)).then(function (yes) {
        if (!yes || !fresh()) return false;
        say('「' + C.LABEL + '」の紙を用意しています…', 4000);
        return rpc('fs_emg_get', { p_resident_id: id }).then(function (x) {
          if (!fresh()) return false;   /* 遅れて届いた答えは捨てる（中身を紙に入れない） */
          if (x.kind !== 'ok') { say(C.failText(x), 9000); return false; }
          var s = C.sheet(x.data, id);
          if (!s) { say(C.failText({ kind: 'fail', code: 'shape' }), 9000); return false; }
          var paper = paperBox();
          paper.textContent = '';
          paper.appendChild(build(s));
          var ft = fit(paper);
          live = { seq: my, gen: g, at: at, armed: true, t: Date.now(), timer: setTimeout(wipe, KEEP_MS) };
          document.documentElement.classList.add('fs-emg-on');
          if (!ft.fits) say('書いてある量が多いため、2枚目に続くことがあります。', 7000);
          try { window.print(); } catch (e) { note('印刷', e); wipe(); say('この端末では印刷の画面を開けませんでした。', 8000); return false; }
          return true;
        });
      });
    }).catch(function (e) { note('刷る', e); wipe(); say(C.failText(null), 8000); return false; })
      .then(function (r) { busy = false; return r; });
  }

  /* ── 現場の端末: 一覧の札の下にボタンを置く（札の中身・押した時の動きは変えない）── */
  function decorate() {
    try {
      var box = $id('rosterBox');
      if (!box) return;
      var on = field();
      Array.prototype.forEach.call(box.querySelectorAll('.rcard,.rrow'), function (card) {
        var wrap = card.parentElement && card.parentElement.classList.contains('fsemg-cell') ? card.parentElement : null;
        if (!on) { if (wrap) { wrap.parentElement.insertBefore(card, wrap); wrap.parentElement.removeChild(wrap); } return; }
        if (wrap) return;
        var id = card.getAttribute('data-id') || '';
        if (!C.idOk(id)) return;
        wrap = el('div', 'fsemg-cell');
        card.parentElement.insertBefore(wrap, card);
        wrap.appendChild(card);
        var b = el('button', 'fsemg-btn', '🚑 ' + C.LABEL);
        b.type = 'button';
        b.setAttribute('data-fsemg-id', id);
        var nm = card.querySelector('.nm');
        b.setAttribute('aria-label', (nm ? nm.textContent + ' ' : '') + '「' + C.LABEL + '」の紙を刷る');
        b.addEventListener('click', function (ev) { ev.stopPropagation(); start(id, { name: nm ? nm.textContent : '' }); });
        wrap.appendChild(b);
      });
    } catch (e) { note('一覧の札', e); }
  }

  function boot() {
    try {
      var box = $id('rosterBox');
      if (box && window.MutationObserver) new MutationObserver(function () { decorate(); }).observe(box, { childList: true });
      decorate();
      /* 事務所の端末: 「渡す相手」で選んだ時（選びは残さず、すぐ社内用へ戻す） */
      var sel = $id('fsAud');
      if (sel) sel.addEventListener('change', function () {
        if (sel.value !== C.KIND) return;
        var id = '';
        try { id = typeof duCurId_ === 'function' ? String(duCurId_() || '') : ''; } catch (e) { id = ''; }
        sel.value = 'staff';
        try { if (typeof fsAudNotePaint_ === 'function') fsAudNotePaint_(); } catch (e2) { note('渡す相手を戻す', e2); }
        if (field() || !id) return;
        start(id);
      });
      /* この部品が始めた印刷の1回だけ紙を出す。その1回は、画面のほかの印刷の前処理（用紙の向き・余白の印・知らせ）を通さない。
         それ以外の印刷（ブラウザのメニュー・ほかのボタン・2回目）が始まる時は、先に紙を捨てる（前の方の紙を次の印刷に出さない） */
      window.addEventListener('beforeprint', function (ev) {
        if (live && live.armed && live.gen === gen() && live.at === where()) { live.armed = false; try { ev.stopImmediatePropagation(); } catch (e) { note('印刷の前', e); } return; }
        if (live || document.documentElement.classList.contains('fs-emg-on')) wipe();
      }, true);
      window.addEventListener('afterprint', wipe);
      /* afterprint が来ない端末の保険: 印刷の見た目に入った後、画面の見た目へ戻った時に捨てる */
      try {
        var mq = window.matchMedia ? window.matchMedia('print') : null, seen = false;
        var mqFn = function (e) { if (e.matches) { seen = true; return; } if (!seen) return; seen = false; wipe(); };
        if (mq && mq.addEventListener) mq.addEventListener('change', mqFn); else if (mq && mq.addListener) mq.addListener(mqFn);
      } catch (e) { note('印刷の見張り', e); }
      /* 画面に戻った時・ほかの所を押した時にも捨てる（印刷の窓が閉じた後に紙を残さない） */
      var stale = function () { return !!live && (!live.armed || Date.now() - live.t > 3000); };   /* 印刷の前の出来事が来ない端末でも、3秒より後は捨てる */
      document.addEventListener('visibilitychange', function () { if (document.hidden && stale()) wipe(); });
      document.addEventListener('click', function () { if (stale()) wipe(); }, true);
      window.addEventListener('pagehide', wipe);
      /* 端末の用途が変わった時: 札のボタンを付け直し、出していた紙を捨てる */
      window.addEventListener('storage', function (ev) { if (!ev || ev.key === 'su_device_role' || ev.key === null) { if (live && live.gen !== gen()) wipe(); decorate(); } });
    } catch (e) { note('起動', e); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  window.FsEmg = { start: start, wipe: wipe, decorate: decorate, _build: build, _fit: fit };
})();
