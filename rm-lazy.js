/* rm-lazy.js — 入居者マスタ：開いた直後の一覧と詳細に要らない窓の部品を、その窓を開いた時だけ読む（2026-12-13 本人指示）
 *
 * 対象の窓（部品の名前・版はこの下の FILES の表だけに書く。版は受診連絡の画面など、同じ部品を読むほかの画面と同じにする）:
 *   hvmed   … 「🏥 受診の結果の薬」の窓（hv-med-calc.js → hv-med-alert.js → rm-hvmed.js）
 *   genofam … 「👪 家族構成図からの直しの候補」の窓（geno-fam-calc.js → rm-genofam.js）
 *   ins     … 「🪪 証の期限」の窓（res-ins-calc.js・su-doc-live.js → rm-ins.js・本人依頼 2026-12-20）。入口は共通 DB（統合 0238）の数だけの口
 *             res_ins_count を引数なしで聞き、口がある時は件数が0でも出す（窓は負担割合証の確かめの入口でもあるため）。口が無い時は静かに出さない。
 *             su-doc-live.js（証の写しの添付）は読めなくても窓を開く（期限の記録だけ使える）
 *   event   … 「📅 出来事を入れる」の窓（res-event-calc.js・su-res-event.js・連絡の順番の箱 fam-contact-pick.js → rm-event.js・本人指示 2026-12-23）。入口は
 *             共通 DB（統合 0249）の数だけの口 res_event_due を引数なしで聞き、口がある時は0件でも出す。詳細の「📅 出来事を入れる」（btn2）はその方を選んで開く
 *   svc     … 「💴 自費サービス」の窓（res-svc-calc.js → rm-svc.js・2026-12-25 代表者の指示）。入口は共通 DB（統合 0260）の数だけの口 res_svc_count を
 *             引数なしで聞く。使えるのは事務所・管理者（統合 0262・2026-12-25 代表者の指示「事務所まで出す形で」）。画面に戻った時・別のタブでログインが変わった時は refresh で確かめ直す（resident-master-boot.js）
 *   paper   … 「📁 書類の台帳」の窓（res-ins-calc.js・res-paper-calc.js → rm-paper.js・2026-12-26 本人の依頼）。入口は共通 DB（統合 0268）の数だけの口 res_paper_count を
 *             引数なしで聞き、口がある時は0件でも出す。メニューの「今日やること」から来た時（?open=paper）は、入口が出た時に1回だけ窓を開く
 *   cert    … 「認定の申請」の窓（res-ins-calc.js・res-cert-calc.js → rm-cert.js・本人指示 2026-12-30）。入口は共通 DB（統合 0278）の数だけの口 res_cert_app_count を
 *             引数なしで聞き、口がある時は0件でも出す。メニューの「今日やること」から来た時（?open=cert）は、入口が出た時に1回だけ窓を開く
 * 開いた時に読む前と同じ形で入口のボタンを出すため、入口（ボタン・反映待ちの件数・window.RmHvMed／window.RmGenoFam の gate・purge・
 * isOpen・close）はこの部品が最初から持つ。件数を聞く関数・出す条件（事務所PCで事務所・管理者としてログインしている時だけ・現場の端末では
 * 読まない・出さない・端末の用途が変わった時（devGen）は捨てる）は、窓の部品が持っていた入口と同じ。ボタンを押すと窓の部品を読み、
 * 読み終えた時に端末の用途が変わっていなければ窓を開く。読めなかった時は職員に分かる文で知らせ、もう一度押せば読み直す
 * （読めた部品は読み直さない・同じ部品を2回動かさない）。
 * 読んだ候補・家族の欄はこれまでどおり窓の部品のメモリだけ（この部品は件数と、反映に添えるログインのメールだけを持つ・端末に残さない）。
 * 入居者マスタの画面の部品（resident-master-*.js）の名前（devGen・getDeviceRole・mcHasLogin_・msAuthLoad_・toast）を使う。最後の部品（resident-master-boot.js）の後に読む。
 */
(function () {
  'use strict';
  var FILES = {
    hvmed: { deps: ['hv-med-calc.js?v=2026-12-05', 'hv-med-alert.js?v=2026-12-12'], main: 'rm-hvmed.js?v=2026-12-14',
      opt: ['hv-med-alert.js?v=2026-12-12'] },   // 知らせの印の部品は読めなくても窓を開く（前と同じ・印を出さないだけ）
    genofam: { deps: ['geno-fam-calc.js?v=2026-12-13.2'], main: 'rm-genofam.js?v=2026-12-13.2', opt: [] },
    ins: { deps: ['res-ins-calc.js?v=2026-12-20', 'su-doc-live.js?v=2026-12-20'], main: 'rm-ins.js?v=2026-12-20',
      opt: ['su-doc-live.js?v=2026-12-20'] },   // 添付の部品は読めなくても窓を開く（写しの欄だけ使えない）
    event: { deps: ['res-event-calc.js?v=2026-12-23.5', 'su-res-event.js?v=2026-12-23.4', 'fam-contact-pick.js?v=2026-12-13'], main: 'rm-event.js?v=2026-12-25',
      opt: ['fam-contact-pick.js?v=2026-12-13'] },   // 連絡の順番の箱は読めなくても窓を開く（箱だけ出ない）
    svc: { deps: ['res-svc-calc.js?v=2026-12-26'], main: 'rm-svc.js?v=2026-12-26.2', opt: [] },
    paper: { deps: ['res-ins-calc.js?v=2026-12-20', 'res-paper-calc.js?v=2026-12-26'], main: 'rm-paper.js?v=2026-12-26', opt: [] },
    cert: { deps: ['res-ins-calc.js?v=2026-12-20', 'res-cert-calc.js?v=2026-12-30'], main: 'rm-cert.js?v=2026-12-30', opt: [] }
  };
  var LOAD_MS = 20000;   // 押した1回を待つ時間の上限（過ぎたら知らせる。差し込んだ部品はそのまま読み続け、押し直すと同じ読み込みを待つ）
  var files = {};        // 住所 → 読んでいる・読めた約束（読めなかった時だけ消す）
  var impl = {};         // 窓の部品が mount で渡した {open, close, purge}
  var openSeq = 0;       // 最後に押した窓の番号（読み終えた時に、後から別の窓を押していれば開かない）

  function el(id) { return document.getElementById(id); }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('入居者マスタの窓の部品: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }

  /* 1本を読む。読めた住所は覚えて2回目は読まない。読めなかった（onerror）時だけタグを外して覚えを消し、次に押した時に読み直す。
     時間切れでタグを外しても読み込みは止まらず、後から動いて2回動くので、時間切れでは外さない（待つのをやめるだけ） */
  function loadFile(src) {
    if (!files[src]) {
      var p = new Promise(function (ok, ng) {
        var s = document.createElement('script');
        s.src = src; s.async = false;
        s.onload = function () { ok(); };
        s.onerror = function () {
          try { if (s.parentNode) s.parentNode.removeChild(s); } catch (x) { /* そのまま */ }
          if (files[src] === p) delete files[src];
          ng(new Error('load'));
        };
        document.head.appendChild(s);
      });
      p['catch'](function () { /* 待つ側が受ける */ });
      files[src] = p;
    }
    var w = files[src];
    return new Promise(function (ok, ng) {
      var t = setTimeout(function () { ng(new Error('timeout')); }, LOAD_MS);
      w.then(function () { clearTimeout(t); ok(); }, function (e) { clearTimeout(t); ng(e); });
    });
  }
  /* 窓の部品を読む: 先に計算の部品（同時に読む・並べた順に動く）、読み終えてから窓の部品。opt の部品は読めなくても進む */
  function load(key) {
    var f = FILES[key];
    if (!f) return Promise.reject(new Error('unknown'));
    if (impl[key]) return Promise.resolve(impl[key]);
    return Promise.all(f.deps.map(function (src) {
      return loadFile(src)['catch'](function (e) { if ((f.opt || []).indexOf(src) >= 0) { note('読めなかった知らせの部品', e); return null; } throw e; });
    })).then(function () { return loadFile(f.main); }).then(function () {
      if (!impl[key]) { delete files[f.main]; throw new Error('mount'); }   // 読めたのに入口を渡さなかった時は、次に押した時に読み直す
      return impl[key];
    });
  }
  /* 1つの窓につき1回だけ受ける（同じ部品が2回動いても、先に渡した方を使う） */
  function mount(key, api) { if (FILES[key] && !impl[key] && api && typeof api.open === 'function') impl[key] = api; }
  function has(key) { return !!impl[key]; }
  function anyOpen() { try { return !!document.querySelector('.modal.on'); } catch (e) { return false; } }

  /* 渡してから3日（72時間）以上たった候補の数（共通 DB 統合 0218 の hv_med_stale_count と同じ数え方・渡した時刻 handed_at で数える）。
     時刻を読めない候補は数えない。now は試験のために渡せる */
  function staleOf(rows, now) {
    if (!Array.isArray(rows)) return 0;
    var t = typeof now === 'number' ? now : Date.now(), n = 0;
    for (var i = 0; i < rows.length; i++) {
      var h = rows[i] && rows[i].handed_at ? Date.parse(rows[i].handed_at) : NaN;
      if (isFinite(h) && t - h >= 3 * 86400000) n++;
    }
    return n;
  }
  /* 証の期限の入口の文（res_ins_count の答え・メニューの札の res-ins-calc.js の badgeText と同じ数え方・0の区分は省く）。形が違えば null（出さない） */
  function insLabel(d) {
    if (!d || typeof d !== 'object' || d.ok !== true) return null;
    var ks = [['over', '切れ'], ['d30', '30日'], ['d60', '60日']], parts = [];
    for (var i = 0; i < ks.length; i++) {
      var v = d[ks[i][0]];
      if (typeof v !== 'number' || !isFinite(v) || v < 0 || Math.floor(v) !== v) return null;
      if (v > 0) parts.push(ks[i][1] + v);
    }
    return '🪪 証の期限' + (parts.length ? '（' + parts.join('・') + '）' : '');
  }
  /* 出来事の入口の文（res_event_due の答え・res-event-calc.js の dueCount と同じ読み方・0件は件数を付けない）。形が違えば null（出さない） */
  function eventLabel(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || typeof d.n !== 'number' || !isFinite(d.n) || d.n < 0 || Math.floor(d.n) !== d.n) return null;
    return '📅 出来事を入れる' + (d.n ? '（未確定 ' + d.n + '件）' : '');
  }
  /* 自費サービスの入口の文（res_svc_count の答え・今月に使っている方の数・0名は数を付けない）。形が違えば null（出さない） */
  function svcLabel(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || typeof d.n !== 'number' || !isFinite(d.n) || d.n < 0 || Math.floor(d.n) !== d.n) return null;
    return '💴 自費サービス' + (d.n ? '（' + d.n + '名）' : '');
  }
  /* 書類の台帳の入口の文（res_paper_count の答え・メニューの札の res-paper-calc.js の badgeText と同じ文・0の分は省く）。形が違えば null（出さない） */
  function paperLabel(d) {
    if (!d || typeof d !== 'object' || d.ok !== true) return null;
    var ks = [['due', '今週動く書類'], ['teikyo', '提供票まだ']], parts = [];
    for (var i = 0; i < ks.length; i++) {
      var v = d[ks[i][0]];
      if (typeof v !== 'number' || !isFinite(v) || v < 0 || Math.floor(v) !== v) return null;
      if (v > 0) parts.push(ks[i][1] + v);
    }
    return '📁 書類の台帳' + (parts.length ? '（' + parts.join('・') + '）' : '');
  }
  /* 認定の申請の入口の文（res_cert_app_count の答え・メニューの札の res-cert-calc.js の countText と同じ文・0の分は省く）。形が違えば null（出さない） */
  function certLabel(d) {
    if (!d || typeof d !== 'object' || d.ok !== true) return null;
    var ks = [['todo', 'まだ'], ['late', '30日結果なし']], parts = [];
    for (var i = 0; i < ks.length; i++) {
      var v = d[ks[i][0]];
      if (typeof v !== 'number' || !isFinite(v) || v < 0 || Math.floor(v) !== v) return null;
      if (v > 0) parts.push(ks[i][1] + v);
    }
    return '認定の申請' + (parts.length ? '（' + parts.join('・') + '）' : '');
  }
  /* 入口（ボタン・件数）。窓の部品にあった gate・paintBtn・hideBtn と同じ動き。
     cfg.label が関数の窓（証の期限）は、数だけの口を引数なしで聞き、答えの形が合えば件数が0でも出す */
  function front(cfg) {
    var countGen = 0, email = '', busy = null, want = 0, fromUrl = false;
    /* メニューの「今日やること」から窓を指して来た時（?open=paper）。印は住所からすぐ外す（読み込み直しで何度も開かない） */
    try {
      var q = cfg.urlOpen ? new URLSearchParams(location.search) : null;
      if (q && q.get('open') === cfg.urlOpen) {
        fromUrl = true; q['delete']('open');
        history.replaceState(history.state, '', location.pathname + (q.toString() ? '?' + q.toString() : '') + location.hash);
      }
    } catch (e) { /* 読めない時は入口のボタンだけ */ }
    function modal() { return el(cfg.modal); }
    function isOpen() { var m = modal(); return !!(m && m.classList.contains('on')); }
    function hideBtn() { [cfg.btn, cfg.btn2].forEach(function (id) { var b = id ? el(id) : null; if (b) b.hidden = true; }); }
    /* n: 反映待ちの数・rows: 候補（cfg.stale の窓だけ・渡してから3日以上の数を「うち3日以上 m」と足す・2026-12-14 本人指示） */
    function paintBtn(n, rows) {
      var b = el(cfg.btn); if (!b) return;
      var m = cfg.stale ? staleOf(rows) : 0;
      b.textContent = cfg.label + (n ? '（反映待ち ' + n + (m ? '・うち3日以上 ' + m : '') + '）' : '');
      b.hidden = !n && !isOpen();
    }
    function purge() {
      countGen++; email = '';
      if (impl[cfg.key]) { try { impl[cfg.key].purge(); } catch (e) { note('捨てる', e); } }
      try { var m = modal(); if (m) m.classList.remove('on'); var b = el(cfg.body); if (b) b.innerHTML = ''; hideBtn(); } catch (e) { /* そのまま */ }
    }
    /* keep: 窓を閉じた後の読み直し（証の期限だけ）。ボタンを隠さず、読めた時だけ件数の文を直し、読めなければ前の文のまま */
    function gate(keep) {
      if (!keep) hideBtn();
      if (!live() || typeof mcHasLogin_ !== 'function' || !mcHasLogin_() || typeof Promise === 'undefined') { purge(); return; }
      var dg = devGen, my = ++countGen;
      msAuthLoad_().then(function () { return window.SUAuth.check(); }).then(function (s) {
        if (dg !== devGen || my !== countGen || !live()) return;
        /* keep（窓を閉じた後の読み直し）で、通信などで確かめられなかった（error）時は捨てずに、入口のボタンと前の文のまま（構造 2）。
           捨てるのは、ログインしていない・使えない・現場の役割・現場の端末と分かった時だけ */
        if (keep && s && s.status === window.SUAuth.STATUS.ERROR) return;
        if (!(s && s.status === window.SUAuth.STATUS.OK && (s.role === 'admin' || s.role === 'office'))) { purge(); return; }
        email = String(s.email || '');
        if (typeof cfg.label === 'function') {
          return window.SUAuth.client().rpc(cfg.list).then(function (r) {
            var d = r && !r.error ? r.data : null;
            if (dg !== devGen || my !== countGen || !live()) return;
            var t = cfg.label(d), b = el(cfg.btn);
            if (t === null || !b) return;   // 口が無い・断られた・形が違う時は出さない（keep の時は前の文のまま）
            b.textContent = t; b.hidden = false;
            var b2 = cfg.btn2 ? el(cfg.btn2) : null; if (b2) b2.hidden = false;
            if (fromUrl) { fromUrl = false; if (!anyOpen()) open(); }   // メニューから窓を指して開いた時の1回だけ
          });
        }
        return window.SUAuth.client().rpc(cfg.list, { p_resident: null }).then(function (r) {
          var d = r && !r.error ? r.data : null;
          if (dg !== devGen || my !== countGen || !live() || !d || d.ok !== true) return;
          var rows = Array.isArray(d.rows) ? d.rows : [];
          paintBtn(rows.length, rows);
        });
      }).catch(function () { /* 聞けない・共通 DB にまだ無い時は出さない */ });
    }
    function close(fromPop) { return impl[cfg.key] ? impl[cfg.key].close(fromPop) : true; }
    function open(arg) {   // arg: 2つ目の入口（詳細）から渡す方の番号（窓の部品の open へそのまま渡す）
      if (!live()) return;
      want = ++openSeq;   // この窓を最後に押した番号（読んでいる間に同じボタンを押し直しても開く）
      if (impl[cfg.key]) return impl[cfg.key].open(arg);
      if (busy) return;
      var dg = devGen, b = el(cfg.btn);
      if (b) b.setAttribute('aria-busy', 'true');
      if (typeof toast === 'function') toast(cfg.title + 'の画面を読み込んでいます…');
      busy = load(cfg.key).then(function (api) {
        if (dg !== devGen || !live()) return;   // 読んでいる間に端末の用途が変わった時は開かない
        if (want !== openSeq || anyOpen()) return; // 読んでいる間に別の窓を開いた時は重ねて開かない（もう一度押せばすぐ開く）
        api.open(arg);
      }, function (e) {
        note('読み込み', e);
        if (dg !== devGen) return;
        if (typeof toast === 'function') toast(cfg.title + 'の画面を読み込めませんでした。通信を確かめて、もう一度押してください。');
      }).then(function () { busy = null; if (b) b.removeAttribute('aria-busy'); });
    }
    document.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('#' + cfg.btn) : null;
      if (t && t.id === cfg.btn) open();
      if (!cfg.btn2 || !ev.target || !ev.target.closest) return;
      var t2 = ev.target.closest('#' + cfg.btn2);
      if (t2 && t2.id === cfg.btn2) open(cfg.arg2 ? cfg.arg2() : undefined);
    });
    var api = { gate: function () { gate(false); }, purge: purge, isOpen: isOpen, close: close, paintBtn: paintBtn, email: function () { return email; } };
    if (typeof cfg.label === 'function') api.refresh = function () { gate(true); };
    return api;
  }

  /* loadFile: 窓を開いた後に、読めなくても開いた部品（証の期限の su-doc-live.js）をもう一度読みに行く口（rm-ins.js の写しの欄・構造 3） */
  window.RmLazy = { load: load, mount: mount, has: has, loadFile: loadFile, FILES: FILES, staleOf: staleOf, insLabel: insLabel, eventLabel: eventLabel, svcLabel: svcLabel, paperLabel: paperLabel, certLabel: certLabel };
  window.RmHvMed = front({ key: 'hvmed', btn: 'hvmOpen', modal: 'mHvMed', body: 'hvmBody', list: 'hv_med_list', label: '🏥 受診の結果の薬', title: '受診の結果の薬', stale: true });
  window.RmGenoFam = front({ key: 'genofam', btn: 'gfmOpen', modal: 'mGenoFam', body: 'gfmBody', list: 'geno_fam_list', label: '👪 家族構成図からの直しの候補', title: '家族構成図からの直しの候補' });
  window.RmIns = front({ key: 'ins', btn: 'insOpen', modal: 'mIns', body: 'insBody', list: 'res_ins_count', label: insLabel, title: '証の期限' });
  window.RmEvent = front({ key: 'event', btn: 'evOpen', btn2: 'evDetBtn', arg2: function () { return typeof curResident !== 'undefined' && curResident && curResident.id != null ? String(curResident.id) : undefined; },
    modal: 'mEvent', body: 'evBody', list: 'res_event_due', label: eventLabel, title: '出来事' });
  window.RmSvc = front({ key: 'svc', btn: 'svcOpen', modal: 'mSvc', body: 'rsvBody', list: 'res_svc_count', label: svcLabel, title: '自費サービス' });
  window.RmPaper = front({ key: 'paper', btn: 'paperOpen', modal: 'mPaper', body: 'ppBody', list: 'res_paper_count', label: paperLabel, title: '書類の台帳', urlOpen: 'paper' });
  window.RmCert = front({ key: 'cert', btn: 'certOpen', modal: 'mCert', body: 'caBody', list: 'res_cert_app_count', label: certLabel, title: '認定の申請', urlOpen: 'cert' });
})();
