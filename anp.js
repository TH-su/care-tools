/* anp.js — 「委員会・研修・訓練」（annual-plan.html）の画面の土台と「年間計画」のタブ（2026-12-26 新設・本人指示）
 * ・事務所PCで、事務所・管理者としてログインしている時だけ開く（su-app-gate.js の annual-plan）。現場の端末では何も読まない
 * ・読む物: 共通 DB の anp_list（研修・訓練の記録・設定・添付の台帳）・anp_staff（職員マスタの要る列だけ・氏名は画面と紙の中だけ）・
 *   cmt_meet_list（委員会の会議＝職員マスタの「会議と議事録」と同じ記録）。事故防止委員会の資料の数は、回の窓を開いた時だけ事故報告書の表を読む
 * ・書く物: anp_put（研修・訓練の記録・設定・見張りの控え＝日付と数だけ）・cmt_meet_put（委員会の会議）。端末に残すのは表示の選び（anp_view）だけ
 * ・計算は anp-calc.js・cmt-meet-calc.js・staff-master-calc.js・accident-report-calc.js。外部の AI へは送らない
 * ・年間計画の表示は「年間の表」（既定）と「期限の順の一覧」を選べる（本人の決定 2026-12-26）
 * ・開催が必要になった日より後で、見張りを始める日より前の、記録の無い回は（未記録）と出す（表示だけ・札の数にも紙にも入れない・押すと「過去の記録」へ。2027-01-01 本人指示）
 * ・回の窓は anp-win.js、ほかのタブ（研修の受講・過去の記録・ひな形と回数）は anp-tabs.js
 * ・試験: check/unit/anp_page_test.js・check/annual_plan_e2e.mjs（架空の職員だけ） */
(function (root) {
  'use strict';
  var A = root.AnpCalc, C = root.CmtMeetCalc, SCc = root.StaffCalc;
  var CFG_ID = 'cfg0main', WATCH_ID = 'watch0main', VIEW_KEY = 'anp_view', BUCKET = 'anp-files';
  var KIND_JP = { facility: '施設', visit: '訪問', day: '通所' };
  var S = { gen: 0, state: 'idle', err: '', busy: false, today: '', fy: 0, site: 'facility', tab: 'plan', mode: 'table', staff: [], byId: {}, staffState: '',
    recs: [], files: [], meets: [], meetsOk: false, cfgRec: null, watchRec: null, cfg: null, sec: null, externals: {}, win: null, showDone: false, msg: null, noDb: false };

  function $(id) { return document.getElementById(id); }
  function txt(v) { return (v === null || v === undefined) ? '' : String(v); }
  function note(where, e) { try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('委員会・研修・訓練', where + ': ' + txt((e && (e.code || e.message)) || e).slice(0, 120), 'anp.js'); } catch (x) { /* 記録できなくても続ける */ } }
  /* 部品を組む。文字は必ず文字の部品で入れる（HTML の文字から部品を作らない） */
  function h(tag, at, kids) {
    var e = document.createElement(tag), k;
    if (at) for (k in at) {
      if (!Object.prototype.hasOwnProperty.call(at, k)) continue;
      var v = at[k];
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = txt(v);
      else if (k === 'value') e.value = txt(v);
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v);
    }
    (Array.isArray(kids) ? kids : (kids === undefined || kids === null ? [] : [kids])).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      e.appendChild(typeof c === 'object' ? c : document.createTextNode(txt(c)));
    });
    return e;
  }
  function clear(e) { while (e && e.firstChild) e.removeChild(e.firstChild); return e; }
  var ICON = { ok: ['M3 8.5l3.2 3.2L13 5'], ng: ['M8 2l6.5 11.5h-13z', 'M8 6.5v3.2M8 11.6v.1'] };
  function icon(name) {
    var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'mk'); s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true');
    ICON[name].forEach(function (d) { var p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); });
    return s;
  }
  function todayJST() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }
  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }
  function confirmAsk(m) { return root.SUDialog ? root.SUDialog.confirm(m) : Promise.resolve(false); }
  function setMsg(cls, text) { S.msg = text ? { cls: cls, text: text } : null; paintBand(); }

  /* ── 共通 DB の窓口 ── */
  function db() { return root.SUAuth.client(); }
  function rpc(name, args) {
    return Promise.resolve().then(function () { return db().rpc(name, args || {}); }).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  function errKind(e) {
    var code = txt(e && e.code), m = txt(e && e.message);
    if (code === 'PGRST202' || code === '42883' || code === '42P01' || /could not find the function/i.test(m)) return 'notyet';
    if (code === '42501' || /事務所・管理者だけ/.test(m)) return 'role';
    return 'net';
  }
  var WHY = { notyet: '保存先の準備がまだ済んでいません。管理者に知らせてください。', role: 'このアカウントでは保存できません（事務所・管理者だけ）。', net: '保存できませんでした。通信の状態を確かめてください。' };

  /* ── 事業所 ── */
  function F() { return root.SUFacility; }
  function sites() {
    var out = ['facility'];
    try { if (F().has('訪問')) out.push('visit'); if (F().has('通所')) out.push('day'); } catch (e) { note('事業所', e); }
    return out;
  }
  function siteLabel(s) { try { return txt(F().officeName(KIND_JP[s])) || A.SITE_KIND[s]; } catch (e) { return A.SITE_KIND[s]; } }
  function dayLocal() { try { return /地域密着/.test(txt(F().office('通所').type)); } catch (e) { return false; } }
  function facilityName() { try { return txt(F().nameOf('施設名')); } catch (e) { return ''; } }

  /* ── 委員会（職員マスタと同じ記録・同じ周期） ── */
  function cmtDefs() { try { return SCc.committees(); } catch (e) { return []; } }
  function cmtDef(code) { try { return SCc.committeeOf(code); } catch (e) { return null; } }
  function cmtCfg(code) { var id = C.cfgId(code), out = null; S.meets.forEach(function (r) { if (r.id === id && r.status === 'cfg') out = r; }); return out; }
  function cmtMonths(code) {
    var def = cmtDef(code) || {}, cr = cmtCfg(code), cfg = cr ? cr.body : null, m = C.cycleOf(code, cfg);
    if (!(Array.isArray(def.sites) && def.sites.length) && !(cfg && typeof cfg.months === 'number')) m = 0;
    if (def.inactive) m = 0;
    return m;
  }
  function meetsOf(code) { return S.meets.filter(function (r) { return r.code === code && r.status !== 'cfg'; }); }
  function cmtMembers(code) {
    var out = [];
    try {
      SCc.committeeMembers(S.staff, code, S.today).forEach(function (m) { out.push({ id: txt(m.row.id), name: txt(m.row.name), role: txt(m.role) }); });
    } catch (e) { note('委員', e); }
    (Array.isArray(S.externals[code]) ? S.externals[code] : []).forEach(function (x) { if (x && txt(x.name)) out.push({ id: '', name: txt(x.name), role: 'ext' }); });
    return out;
  }
  var ROLE = { chair: '委員長', officer: '担当者', member: '委員', ext: '外部委員' };
  function roleLabel(r) { return ROLE[r] || txt(r); }

  /* ── 年度と行 ── */
  function fyr(fy) { return A.fyRange(fy === undefined ? S.fy : fy, S.cfg.start); }
  function nowFy() { return A.fyOf(S.today, S.cfg.start); }
  function watchFrom() { return S.cfg.watchFrom || A.fyRange(nowFy(), S.cfg.start).from; }
  function ctx(all) { return { sec: S.sec, cfg: S.cfg, cmtDefs: cmtDefs(), cmtMonths: cmtMonths, dayLocal: dayLocal(), all: !!all }; }
  function itemsBySite(all) { var o = {}; sites().forEach(function (s) { o[s] = A.itemsFor(s, ctx(all)); }); return o; }
  /* 委員会の回。職員マスタの「始める月」が、必要になった月より後の時は、始める月を周期ずつ前へ戻して区切りを作り、（未記録）を置けるようにする。
     戻した分は、記録が無ければ off（未開催に数えない・札の数は変わらない）。開いた記録・開催していない期間の記録があれば、ほかの回と同じに並べて数える */
  function cmtRow(it, fr, wf) {
    var cr = cmtCfg(it.cmt), ms = meetsOf(it.cmt), start = C.startOf(cr ? cr.body : null, cmtDef(it.cmt)), from = it.since && it.since.from, ym = start, opt = from ? { needFrom: from } : null;
    if (from) {
      for (var i = 0; i < 240 && ym > from.slice(0, 7); i++) ym = A.addMonthsYm(ym, -it.months);
      if (ym !== start) opt.preBefore = start + '-01';
    }
    return A.cmtSlots(C.periods(ym, it.months, fr.to, ms), ms, fr, S.today, wf, opt);
  }
  /* wf: 見張りを始める日を仮に置き換えて数える時だけ渡す（「ひな形と回数」の、決める前と後の数） */
  function rowsFor(site, fr, wf) {
    fr = fr || fyr(); wf = wf || watchFrom();
    return A.itemsFor(site, ctx()).map(function (it) {
      return { it: it, slots: it.cmt ? cmtRow(it, fr, wf) : A.slotsOf(it, fr, S.recs, S.today, site, wf), site: site };
    });
  }
  function itemOf(code) {
    var out = null, by = itemsBySite(true);
    Object.keys(by).forEach(function (s) { by[s].forEach(function (it) { if (!out && it.code === code) out = it; }); });
    return out;
  }
  function typeOf(code) { var it = itemOf(code); return it && it.n ? it.type : ''; }   /* 外した項目・行わない項目は数えない */
  function exemptOf(code) { return S.cfg.exempt[code] || []; }
  function lateDays() { return S.cfg.lateDays || S.sec.lateDays || A.LATE_DAYS; }
  function hireDays() { return S.cfg.hireDays || S.sec.hireDays || 0; }
  function followups() { return A.followups(S.recs, S.staff, S.today, { lateDays: lateDays(), exemptOf: exemptOf, typeOf: typeOf }); }
  function newcomers(wf) { return A.newcomers(S.staff, itemsBySite(), S.recs, S.today, { since: A.addDays(S.today, -366), from: wf || watchFrom(), hireDays: hireDays(), exemptOf: exemptOf }); }
  function nameOf(id) { var r = S.byId[txt(id)]; return r ? (txt(r.name) || '（氏名未入力）') : '（職員マスタに無い方）'; }
  function filesOf(ref) { return S.files.filter(function (f) { return f.ref === ref; }); }

  /* ── 読み込み ── */
  function parseArr(v) { if (Array.isArray(v)) return v; try { var a = JSON.parse(txt(v) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  /* qmap: 選択肢で足した資格の 記号 → 名前（A.qualOptMap）。名前を付けてから持つ（受けなくてよい資格の判定が名前で見るため） */
  function normStaff(r, qmap) {
    if (!r || !txt(r.id)) return null;
    var quals = A.qualsNamed(parseArr(r.qualsJson), qmap);
    return { id: txt(r.id), name: txt(r.name), kana: txt(r.kana), hireDate: txt(r.hireDate), retireDate: txt(r.retireDate), onLeave: r.onLeave === true,
      employmentType: txt(r.employmentType), jobTitle: txt(r.jobTitle), position: txt(r.position),
      siteFacility: r.siteFacility === true, siteVisit: r.siteVisit === true, siteDay: r.siteDay === true, siteCm: r.siteCm === true, primarySite: txt(r.primarySite),
      quals: quals, committeesJson: parseArr(r.committeesJson) };
  }
  function normRec(r) {
    if (!r || !txt(r.id) || !txt(r.kind)) return null;
    var raw = r.kind === 'cfg' || r.kind === 'watch';
    return { id: txt(r.id), kind: txt(r.kind), item: txt(r.item), date: txt(r.date), body: raw ? (r.body && typeof r.body === 'object' ? r.body : {}) : A.normBody(r.body), rev: Number(r.rev) || 0, at: txt(r.at) };
  }
  function normMeet(r) {
    if (!r || !txt(r.id) || !txt(r.code)) return null;
    return { id: txt(r.id), code: txt(r.code), status: txt(r.status), date: txt(r.date), body: C.normBody(r.body), rev: Number(r.rev) || 0, at: txt(r.at) };
  }
  function takeList(d) {
    S.recs = []; S.cfgRec = null; S.watchRec = null;
    (Array.isArray(d.rows) ? d.rows : []).map(normRec).filter(Boolean).forEach(function (r) {
      if (r.kind === 'cfg') { if (r.id === CFG_ID) S.cfgRec = r; }
      else if (r.kind === 'watch') { if (r.id === WATCH_ID) S.watchRec = r; }
      else S.recs.push(r);
    });
    S.cfg = A.normCfg(S.cfgRec ? S.cfgRec.body : null);
    S.files = (Array.isArray(d.files) ? d.files : []).filter(function (f) { return f && txt(f.id) && txt(f.ref); })
      .map(function (f) { return { id: txt(f.id), ref: txt(f.ref), name: txt(f.name), mime: txt(f.mime), size: Number(f.size) || 0, path: txt(f.path), at: txt(f.at) }; });
  }
  function load() {
    var my = ++S.gen;
    S.today = todayJST();                                             /* 開いたまま日をまたいだ時のため、読み直すたびに取り直す */
    S.state = 'loading'; S.err = ''; render();
    var pList = rpc('anp_list').then(function (d) { if (!d || d.ok !== true) throw { message: 'bad answer' }; return d; });
    var pStaff = rpc('anp_staff').then(function (d) { return d; }, function (e) { note('職員の読み込み', e); return { ok: false, error: errKind(e) }; });
    var pMeet = rpc('cmt_meet_list').then(function (d) { return d; }, function (e) { note('会議の読み込み', e); return null; });
    return Promise.all([pList.then(function (d) { return { d: d }; }, function (e) { return { e: e }; }), pStaff, pMeet]).then(function (r) {
      if (my !== S.gen) return;
      S.noDb = false;
      if (r[0].e) {
        var k = errKind(r[0].e);
        note('一覧の読み込み', r[0].e);
        if (k === 'notyet') { S.noDb = true; takeList({ rows: [], files: [] }); }
        else { S.state = 'err'; S.err = k; render(); return; }
      } else takeList(r[0].d);
      var st = r[1];
      S.staff = []; S.byId = {}; S.externals = {}; S.staffState = '';
      if (st && st.ok === true && Array.isArray(st.rows)) {
        var qmap = A.qualOptMap(st.qualOpts);   /* 古い共通 DB は qualOpts を返さない＝空の表（前と同じ動き） */
        S.staff = st.rows.map(function (x) { return normStaff(x, qmap); }).filter(Boolean);
        S.staff.forEach(function (x) { S.byId[x.id] = x; });
        try { if (Array.isArray(st.committees) && st.committees.length) SCc.setCommittees(st.committees); } catch (e) { note('委員会の表', e); }
        if (st.externals && typeof st.externals === 'object' && !Array.isArray(st.externals)) S.externals = st.externals;
      } else S.staffState = st && st.error === 'notlive' ? 'notlive' : 'ng';
      var mt = r[2];
      S.meetsOk = !!(mt && mt.ok === true && Array.isArray(mt.rows));
      S.meets = S.meetsOk ? mt.rows.map(normMeet).filter(Boolean) : [];
      S.state = 'ok';
      if (sites().indexOf(S.site) < 0) S.site = 'facility';
      try { if (X.win && X.win.refresh) X.win.refresh(); } catch (e) { note('窓の読み直し', e); }
      render();
      syncWatch();
      try { if (root.SUPerf) root.SUPerf.ready(); } catch (e) { note('速さの記録', e); }
    });
  }

  /* ── 保存 ── 答え: { ok:true, rec } か { ok:false, why, conflict } */
  function putAnp(rec, isVoid, quiet) {
    if (S.noDb) return Promise.resolve({ ok: false, why: WHY.notyet });
    var raw = rec.kind === 'cfg' || rec.kind === 'watch', body = raw ? rec.body : A.normBody(rec.body);
    return rpc('anp_put', { p_id: rec.id, p_kind: rec.kind, p_item: rec.item, p_date: rec.date || '', p_body: body, p_rev: rec.rev || 0, p_void: !!isVoid }).then(function (d) {
      if (d && d.ok === true) {
        var next = { id: rec.id, kind: rec.kind, item: rec.item, date: rec.date || '', body: body, rev: Number(d.rev) || (rec.rev || 0) + 1, at: txt(d.at) };
        if (rec.kind === 'cfg') { S.cfgRec = isVoid ? null : next; S.cfg = A.normCfg(S.cfgRec ? S.cfgRec.body : null); }
        else if (rec.kind === 'watch') S.watchRec = isVoid ? null : next;
        else { S.recs = S.recs.filter(function (x) { return x.id !== rec.id; }); if (!isVoid) S.recs.push(next); }
        if (!quiet && rec.kind !== 'watch') syncWatch();
        return { ok: true, rec: next };
      }
      if (d && d.error === 'conflict') return { ok: false, conflict: true, why: 'ほかの端末がこの記録を先に保存しています。「読み直す」を押してから、もう一度お願いします（この変更は保存していません）。' };
      return { ok: false, why: '保存できませんでした（形が合いません）。日付と中身を確かめてください。' };
    }, function (e) { note('保存', e); return { ok: false, why: WHY[errKind(e)] }; });
  }
  function putMeet(rec, isVoid) {
    var body = C.normBody(rec.body);
    return rpc('cmt_meet_put', { p_id: rec.id, p_code: rec.code, p_status: rec.status, p_date: rec.date || '', p_body: body, p_rev: rec.rev || 0, p_void: !!isVoid }).then(function (d) {
      if (d && d.ok === true) {
        var next = { id: rec.id, code: rec.code, status: rec.status, date: rec.date || '', body: body, rev: Number(d.rev) || (rec.rev || 0) + 1, at: txt(d.at) };
        S.meets = S.meets.filter(function (x) { return x.id !== rec.id; });
        if (!isVoid) S.meets.push(next);
        syncWatch();
        return { ok: true, rec: next };
      }
      if (d && d.error === 'conflict') return { ok: false, conflict: true, why: 'ほかの端末がこの記録を先に保存しています。「読み直す」を押してから、もう一度お願いします（この変更は保存していません）。' };
      return { ok: false, why: '保存できませんでした（形が合いません）。日付と中身を確かめてください。' };
    }, function (e) { note('会議の保存', e); return { ok: false, why: WHY[errKind(e)] }; });
  }
  function saveCfg(patch) {
    var b = JSON.parse(JSON.stringify(S.cfgRec ? S.cfgRec.body : {}));
    Object.keys(patch).forEach(function (k) { b[k] = patch[k]; });
    if (!A.isDate(b.watchFrom)) b.watchFrom = watchFrom();          /* 初めて設定を保存した時に、見張りを始める日を決める（この年度の始まり） */
    return putAnp({ id: CFG_ID, kind: 'cfg', item: 'cfg', date: '', rev: S.cfgRec ? S.cfgRec.rev : 0, body: b }, false);
  }

  /* ── 見張りの控え（管理者の札の材料）。日付と数だけを共通 DB に置く。中身が変わった時だけ書く ── */
  var watchBusy = false, watchAgain = false;
  function watchRows(wf) {
    var by = {}, f0 = A.fyOf(wf || watchFrom(), S.cfg.start), f1 = nowFy();
    if (f1 - f0 > 3) f0 = f1 - 3;
    sites().forEach(function (s) {
      by[s] = [];
      for (var fy = f0; fy <= f1 + 1; fy++) by[s] = by[s].concat(rowsFor(s, fyr(fy), wf));   /* 次の年度の回も入れておく（年度が替わってから誰も開かなくても、期限を過ぎたら札に出るように） */
    });
    return by;
  }
  function watchNow(wf) {
    return A.watch({ rowsBySite: watchRows(wf), followups: S.staffState ? [] : followups(), newcomers: S.staffState ? [] : newcomers(wf).filter(function (n) { return n.watch; }), today: S.today });
  }
  /* 見張りを始める日を wf にした時の、札と同じ数え方の数（保存はしない・数えるだけ）。答え: { over, staff, list:[期限を過ぎて開いていない回] } */
  function watchCount(wf) {
    var w = watchNow(wf);
    return { over: w.over, staff: w.staff, list: A.overList(watchRows(wf)) };
  }
  function syncWatch() {
    if (S.state !== 'ok' || S.noDb || !S.meetsOk || S.staffState === 'ng') return;   /* 会議・名簿を読めなかった回は書かない（数を0で上書きしない） */
    if (watchBusy) { watchAgain = true; return; }
    var w, cur = S.watchRec ? S.watchRec.body : null;
    try { w = watchNow(); } catch (e) { note('見張り', e); return; }
    if (cur && JSON.stringify(cur.ses) === JSON.stringify(w.snap.ses) && JSON.stringify(cur.stf) === JSON.stringify(w.snap.stf)) return;
    watchBusy = true;
    putAnp({ id: WATCH_ID, kind: 'watch', item: 'watch', date: '', rev: S.watchRec ? S.watchRec.rev : 0, body: w.snap }, false, true).then(function (r) {
      watchBusy = false;
      if (!r.ok && r.conflict) return;                               /* ほかの端末が先に書いた時は、次に読み直した時に合わせる */
      if (watchAgain) { watchAgain = false; syncWatch(); }
    });
  }

  /* ── 添付（非公開の置き場 anp-files）── */
  var FILE_TYPES = { 'application/pdf': 1, 'image/jpeg': 1, 'image/png': 1, 'application/msword': 1, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 1,
    'application/vnd.ms-excel': 1, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 1 };
  var FILE_MAX = 10485760, FILE_ACCEPT = '.pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx';
  /* 答え: { done, ng:[文] } */
  function addFiles(ref, fileList) {
    var done = 0, ng = [], chain = Promise.resolve();
    Array.prototype.slice.call(fileList || []).forEach(function (file) {
      chain = chain.then(function () {
        var name = txt(file.name).slice(0, 200), mime = txt(file.type);
        if (!FILE_TYPES[mime]) { ng.push(name + ': PDF・JPEG・PNG・Word・Excel だけ付けられます'); return; }
        if (!(file.size > 0) || file.size > FILE_MAX) { ng.push(name + ': 10MB までです'); return; }
        return rpc('anp_file_add', { p_ref: ref, p_name: name, p_mime: mime, p_size: file.size }).then(function (d) {
          if (!d || d.ok !== true || !txt(d.path)) { ng.push(name + ': ' + (d && d.error === 'toomany' ? '1つの記録に付けられるのは20件までです' : '台帳に入れられませんでした')); return; }
          return Promise.resolve().then(function () { return db().storage.from(BUCKET).upload(d.path, file, { contentType: mime, upsert: false, cacheControl: '0' }); }).then(function (r) {
            if (r && r.error) throw r.error;
            done++; S.files.unshift({ id: txt(d.id), ref: ref, name: name, mime: mime, size: file.size, path: txt(d.path), at: '' });
          })['catch'](function (e) {
            note('添付を置く', e);
            return rpc('anp_file_remove', { p_id: d.id })['catch'](function (x) { note('添付の後片付け', x); }).then(function () { ng.push(name + ': 置けませんでした'); });
          });
        }, function (e) { note('添付の台帳', e); ng.push(name + ': ' + WHY[errKind(e)]); });
      });
    });
    return chain.then(function () { return { done: done, ng: ng }; });
  }
  function openFile(f) {
    var w = null;
    try { w = root.open('about:blank', '_blank'); if (w) w.opener = null; } catch (e) { w = null; }
    return Promise.resolve().then(function () { return db().storage.from(BUCKET).createSignedUrl(f.path, 120); }).then(function (r) {
      if (r && r.error) throw r.error;
      var url = r && r.data && r.data.signedUrl;
      if (!url || !/^https?:\/\//.test(txt(url))) throw new Error('nolink');
      if (w && !w.closed) { w.location.replace(url); return true; }
      return false;
    })['catch'](function (e) { note('添付を開く', e); try { if (w) w.close(); } catch (x) { /* 閉じられなくてもよい */ } return false; });
  }
  function removeFile(f) {
    return Promise.resolve().then(function () { return db().storage.from(BUCKET).remove([f.path]); }).then(function (r) {
      if (r && r.error) throw r.error;
      return rpc('anp_file_remove', { p_id: f.id });
    }).then(function (d) {
      if (d && d.ok === true) { S.files = S.files.filter(function (x) { return x.id !== f.id; }); return true; }
      return false;
    })['catch'](function (e) { note('添付を消す', e); return false; });
  }
  /* 添付の一覧と「ファイルを足す」。onChange: 足した・消した後に呼ぶ。can: 足せるか（まだ保存していない記録には足せない） */
  function fileBox(ref, can, onChange, emptyText) {
    var box = h('div', { class: 'filebox' }), list = h('ul', { class: 'files' }), msg = h('p', { class: 'msg', role: 'status' });
    var input = h('input', { type: 'file', multiple: true, accept: FILE_ACCEPT, hidden: true, 'aria-label': '付けるファイルを選ぶ' });
    function paint() {
      clear(list);
      var fs = filesOf(ref);
      if (!fs.length) list.appendChild(h('li', { class: 'sub' }, emptyText || '添付はありません'));
      fs.forEach(function (f) {
        list.appendChild(h('li', null, [h('span', { text: f.name }),
          h('button', { type: 'button', class: 'btn ghost', onclick: function () { openFile(f).then(function (ok) { if (!ok) { msg.className = 'msg warn'; msg.textContent = '開けませんでした。ブラウザでこの画面のポップアップを許可してから、もう一度押してください。'; } }); } }, '開く'),
          h('button', { type: 'button', class: 'btn ghost', 'aria-label': f.name + ' を消す', onclick: function () {
            confirmAsk('「' + f.name + '」を消します。よろしいですか？').then(function (yes) {
              if (!yes) return;
              removeFile(f).then(function (ok) { msg.className = 'msg ' + (ok ? 'ok' : 'err'); msg.textContent = ok ? '消しました' : '消せませんでした'; paint(); if (ok && onChange) onChange(); });
            });
          } }, '消す')]));
      });
    }
    input.addEventListener('change', function () {
      if (!input.files || !input.files.length) return;
      msg.className = 'msg'; msg.textContent = '置いています…';
      addFiles(ref, input.files).then(function (r) {
        input.value = '';
        msg.className = 'msg ' + (r.ng.length ? 'warn' : 'ok');
        msg.textContent = (r.done ? r.done + '件を付けました。' : '') + r.ng.join(' ／ ');
        paint(); if (r.done && onChange) onChange();
      });
    });
    var add = h('button', { type: 'button', class: 'btn', disabled: !can || S.noDb, onclick: function () { input.click(); } }, 'ファイルを足す');
    box.appendChild(list); box.appendChild(h('div', { class: 'frow' }, [add, input, can ? null : h('span', { class: 'sub' }, '先に保存すると、ファイルを付けられます')])); box.appendChild(msg);
    paint();
    return box;
  }

  /* ── 印刷（紙は押した時だけ作り、刷った後に空にする） ── */
  function printHtml(make) {
    var go = function () { printNow(make()); };
    var ng = function (m) { setMsg('warn', txt(m) || '施設情報が読めません。少し待ってから、もう一度印刷を押してください。'); };
    if (root.SUPrint && typeof root.SUPrint.facGate === 'function') root.SUPrint.facGate(go, ng); else go();
  }
  function printNow(html) {
    var box = $('anp-print');
    if (!box || !html) return;
    box.innerHTML = html;                                            /* 中身は anp-calc.js・cmt-meet-calc.js が全部エスケープして組む */
    document.body.classList.add('anp-printing');
    var cleaned = false, tm = 0;
    var done = function () {
      if (cleaned) return; cleaned = true;
      document.body.classList.remove('anp-printing'); box.textContent = '';
      root.removeEventListener('afterprint', done); clearTimeout(tm);
    };
    tm = setTimeout(done, 60000);
    root.addEventListener('afterprint', done);
    try { root.print(); } catch (e) { done(); setMsg('err', '印刷を開けませんでした'); }
  }
  function printYear() {
    printHtml(function () {
      var fr = fyr();
      return A.yearSheet({ fyr: fr, facility: facilityName(), printedOn: S.today,
        blocks: sites().map(function (s) { return { title: siteLabel(s) + '（' + A.SITE_KIND[s] + '）', rows: rowsFor(s, fr) }; }) });
    });
  }

  function muniName() { try { return txt(F().municipality()); } catch (e) { return ''; } }
  /* 年度の実施状況の一覧（A4 縦 1枚）。事業所ごと・種類ごとの 決まった回数・開いた回数・次の予定・記録の有無 と、根拠の条・一次資料を確かめた日 */
  function printStatus() {
    printHtml(function () {
      var fr = fyr();
      return A.statusSheet({ fyr: fr, today: S.today, facility: facilityName(), printedOn: S.today, muni: muniName(), nFiles: function (id) { return filesOf(id).length; },
        blocks: sites().map(function (s) { return { title: siteLabel(s) + '（' + A.SITE_KIND[s] + '）', rows: rowsFor(s, fr) }; }) });
    });
  }

  /* ── 描く ── */
  function paintBand() {
    var b = $('anp-band'), parts = [];
    if (!b) return;
    clear(b); b.className = 'anp-band';
    if (S.state === 'loading') parts.push(['', '読み込んでいます…']);
    if (S.state === 'err') parts.push(['err', S.err === 'role' ? 'このアカウントでは使えません（事務所・管理者だけ）。' : '読み込めませんでした。通信の状態を確かめて、「読み直す」を押してください。']);
    if (S.state === 'ok' && S.noDb) parts.push(['warn', '準備中：共通のデータベースに「委員会・研修・訓練」の仕組みがまだ入っていません。ひな形と予定は見られますが、保存はできません。']);
    if (S.state === 'ok' && !S.meetsOk) parts.push(['warn', '委員会の会議の記録を読めませんでした。委員会の行は、開いた記録が出ていません。']);
    if (S.state === 'ok' && S.staffState) parts.push(['warn', S.staffState === 'notlive' ? '職員マスタが新しい保存先に切り替わっていないため、職員の名簿を読めません。出席者と受講の記録は、切り替えた後に使えます。' : '職員の名簿を読めませんでした。出席者と受講の記録は使えません。']);
    if (S.msg) parts.push([S.msg.cls, S.msg.text]);
    b.hidden = !parts.length;
    parts.forEach(function (p, i) {
      if (p[0] && (b.className === 'anp-band' || p[0] === 'err')) b.className = 'anp-band ' + p[0];
      b.appendChild(h('span', null, (i ? '　' : '') + p[1]));
    });
    if (S.state === 'err' || (S.msg && /読み直す/.test(S.msg.text))) b.appendChild(h('button', { type: 'button', class: 'btn', onclick: function () { S.msg = null; load(); } }, '読み直す'));
  }
  function seg(label, opts, cur, pick) {
    return h('div', { class: 'seg', role: 'group', 'aria-label': label }, opts.map(function (o) {
      return h('button', { type: 'button', 'aria-pressed': o[0] === cur ? 'true' : 'false', onclick: function () { if (o[0] !== cur) pick(o[0]); } }, o[1]);
    }));
  }
  function leave() { return X.win && X.win.canLeave ? X.win.canLeave() : Promise.resolve(true); }
  function go(fn) { leave().then(function (ok) { if (ok) { fn(); render(); } }); }
  function siteSeg() { return seg('事業所', sites().map(function (s) { return [s, siteLabel(s)]; }), S.site, function (v) { go(function () { S.site = v; S.win = null; }); }); }

  function render() {
    var app = $('anp-app');
    if (!app || app.hidden) return;
    var fr = S.cfg ? fyr() : null;
    $('anp-yr').hidden = !fr; $('anp-tabs').hidden = !fr;
    if (fr) { $('anp-fy').textContent = fr.label; $('anp-when').textContent = fr.when; }
    Array.prototype.forEach.call($('anp-tabs').querySelectorAll('button'), function (b) {
      if (b.getAttribute('data-tab') === S.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    paintBand();
    /* 描き直しても、押していたボタンに戻れるようにする（読み上げ用の名前で探す） */
    var act = document.activeElement, keep = act && app.contains(act) ? act.getAttribute('aria-label') : '', y = root.scrollY;
    var sum = clear($('anp-sum')), main = clear($('anp-main'));
    if (S.state !== 'ok') { sum.hidden = true; return; }
    sum.hidden = false;
    if (S.tab === 'plan') renderPlan(sum, main);
    else if (X.tabs && X.tabs[S.tab]) X.tabs[S.tab](sum, main);
    if (keep) {
      var all = app.querySelectorAll('[aria-label]');
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute('aria-label') === keep) { try { all[i].focus({ preventScroll: true }); } catch (e) { /* 戻れなくてもよい */ } break; }
      try { root.scrollTo(0, y); } catch (e) { /* 位置を戻せなくてもよい */ }
    }
  }
  function staffOverIds(site) {
    var ids = {};
    if (S.staffState) return ids;
    var mine = function (id) { var r = S.byId[id]; return !!r && A.sitesOfStaff(r).indexOf(site) >= 0; };
    followups().forEach(function (f) { if (f.over && mine(f.id)) ids[f.id] = 1; });
    newcomers().forEach(function (n) { if (n.watch && mine(n.id) && n.list.some(function (x) { return x.state === 'over'; })) ids[n.id] = 1; });
    return ids;
  }
  function renderPlan(sum, main) {
    var fr = fyr(), rows = rowsFor(S.site, fr), ym = S.today.slice(0, 7), over = 0, now = 0;
    rows.forEach(function (r) { r.slots.forEach(function (s) { if (s.state === 'over') over++; if (s.ym === ym && (s.state === 'now' || s.state === 'plan')) now++; }); });
    var nStaff = Object.keys(staffOverIds(S.site)).length;
    sum.appendChild(siteSeg());
    sum.appendChild(h('ul', { class: 'counts' }, [
      h('li', { class: over ? 'dg' : '' }, ['期限を過ぎて開いていない', h('b', null, over), '回']),
      h('li', null, ['今月の予定', h('b', null, now), '回']),
      h('li', { class: nStaff ? 'dg' : '' }, ['受けていない職員', h('b', null, nStaff), '人'])]));
    sum.appendChild(h('div', { class: 'ops' }, [
      seg('表示', [['table', '年間の表'], ['list', '期限の順の一覧']], S.mode, function (v) { go(function () { S.mode = v; S.win = null; try { localStorage.setItem(VIEW_KEY, v); } catch (e) { note('表示の控え', e); } }); }),
      h('button', { type: 'button', class: 'btn', onclick: printYear }, '年度の一覧を刷る（A4）'),
      h('button', { type: 'button', class: 'btn', onclick: printStatus }, '実施状況の一覧を刷る（A4）')]));
    if (S.mode === 'table') {
      if (S.win) { X.win.render(main, { wide: true }); return; }
      main.appendChild(h('div', { class: 'scroll' }, yearTable(rows, fr)));
      if (rows.some(function (r) { return needOk(r) && r.slots.some(function (s) { return s.need; }); })) main.appendChild(h('div', { class: 'foot', id: 'anp-need-note' }, h('span', null, '（未記録）は、開催が必要になった日より後で、開いた記録が入っていない回です。過去の年度にも今の回数と予定の月を当てはめて置いているので、「定期的に」としか定めの無い物の月は当事業所の決めた月です。メニューの札の数には入りません。')));
      main.appendChild(h('div', { class: 'foot' }, [h('span', null, '今日は' + A.jp(S.today) + '。月の欄を押すと、その回の窓（案内・資料・出欠・議事録・決めたこと）が開きます'), h('span', null, '期限は、予定の月の末日（委員会は周期の終わりの日）。回数と予定の月は「ひな形と回数」で直せます')]));
      return;
    }
    var right = h('div', { id: 'anp-pane' });
    main.appendChild(h('div', { class: 'split' }, [h('div', null, listTable(rows)), right]));
    if (S.win) X.win.render(right, { wide: false });
    else right.appendChild(h('p', { class: 'empty' }, '左の一覧から回を選ぶと、ここに開きます。'));
  }
  /* 会議の記録か職員の名簿（委員会の表が一緒に届く）を読めていない時の委員会は、記録が無いのか読めないだけなのかが分からないので（未記録）と出さない */
  function cmtReadOk() { return S.meetsOk && !S.staffState; }
  function needOk(r) { return !r.it.cmt || cmtReadOk(); }
  /* （未記録）のますを押した時: 窓は開かず、種類を選んだ「過去の記録」へ移る。記録は作らない */
  function openNeed(r, s) {
    go(function () {
      if (X.pastPick) X.pastPick(r.it.code);
      S.tab = 'past'; S.win = null;
      S.msg = { cls: '', text: A.jpYm(s.ym) + 'に開催が必要だった「' + r.it.label + '」の記録がありません。開いた記録が紙などで残っていれば、下の欄に日付を入れてください。開いていない回は、入れないでください。' };
    });
  }
  function slotKey(r, s) { return r.site + '|' + r.it.code + '|' + s.from; }
  function openSlot(r, s, rec) {
    var first = rec || (s.held && s.held[0]) || null;
    if (first && first.kind === 'past') {                              /* 「過去の記録」で入れた回は、窓で開くと予定や開催の形に書き換わるので、入れた所で見る */
      go(function () { S.tab = 'past'; S.win = null; S.msg = { cls: '', text: A.jp(first.date) + ' の「' + r.it.label + '」は「過去の記録」で入れた回です。直す時は、下の一覧で取り消してから入れ直してください。' }; });
      return;
    }
    go(function () { X.win.open({ site: r.site, it: r.it, slot: s, rec: rec || null, key: slotKey(r, s) }); });
  }
  /* 表のますに置く物。答え: { 月: [{ slot, rec, cls, kids, label }] } */
  function cellsOf(r) {
    var by = {}, first = fyr().months[0], put = function (ymv, e) { (by[ymv] = by[ymv] || []).push(e); };
    r.slots.forEach(function (s) {
      if (s.state === 'held') { s.held.forEach(function (rec) { var m = rec.date.slice(0, 7), early = m < first; put(early ? first : m, { slot: s, rec: rec, cls: 'done', kids: [icon('ok'), (early ? (+rec.date.slice(0, 4)) + '/' : '') + A.md(rec.date)], label: A.jp(rec.date) + ' に開いた' }); }); return; }
      if (s.state === 'off') { if (s.need && needOk(r)) put(s.ym, { slot: s, cls: 'none', kids: ['（未記録）'], label: '開催が必要だった月・記録なし', need: true }); return; }
      if (s.state === 'over') put(s.ym, { slot: s, cls: 'late', kids: [icon('ng'), '未開催'], label: '期限を過ぎて開いていない' });
      else if (s.state === 'skip') put(s.ym, { slot: s, cls: 'skip', kids: ['記録あり'], label: '開催していない期間の記録あり' });
      else if (s.state === 'plan') put(s.ym, { slot: s, cls: 'plan' + (s.ym === S.today.slice(0, 7) ? ' now' : ''), kids: [h('span', { class: 'face num' }, [h('span', null, '予定'), h('span', null, A.md(s.plan.date))])], label: A.jp(s.plan.date) + ' の予定' });
      else if (s.state === 'now') put(s.ym, { slot: s, cls: 'now', kids: [h('span', { class: 'face' }, '今月')], label: '今月の予定' });
      else put(s.ym, { slot: s, cls: 'plan', kids: [h('span', { class: 'face' }, '予定')], label: '予定' });
    });
    return by;
  }
  function progCell(r, fr) {
    var sm = A.rowSum(r.slots), kids = [];
    if (r.it.once) {
      if (S.staffState) return h('td', { class: 'prog' });
      var tg = S.staff.filter(function (x) { return A.onAt(x, S.today) && A.sitesOfStaff(x).indexOf(r.site) >= 0 && !A.hasCareQual(x) && exemptOf(r.it.code).indexOf(x.id) < 0; });
      var done = tg.filter(function (x) { return !!A.receivedOn(S.recs, r.it.code, x.id, '', ''); }).length;
      return h('td', { class: 'prog num' }, h('span', { class: 'sub' }, '対象 ' + tg.length + '人・済み ' + done + '人'));
    }
    if (sm.all) kids.push(h('span', { class: 'ln' }, [sm.done + '／' + sm.all + '回', h('span', { class: 'meter' }, h('i', { style: 'width:' + Math.round(sm.done / sm.all * 100) + '%' }))]));
    if (r.it.type === 't' && sm.done && !S.staffState) {
      var ids = A.targets(S.staff, [r.site], S.today, exemptOf(r.it.code));
      var got = ids.filter(function (id) { return !!A.receivedOn(S.recs, r.it.code, id, fr.from, fr.to); }).length;
      kids.push(h('span', { class: 'sub' }, '受けた ' + got + '／' + ids.length + '人'));
    }
    return h('td', { class: 'prog num' }, kids);
  }
  function yearTable(rows, fr) {
    var ym = S.today.slice(0, 7), last = '';
    var head = h('tr', null, [h('th', { class: 'l', scope: 'col' }, '種別'), h('th', { class: 'l', scope: 'col' }, '名前と、要る回数')]
      .concat(fr.months.map(function (m) { return h('th', { scope: 'col', class: m === ym ? 'cur' : '' }, (+m.slice(5, 7)) + '月'); })).concat([h('th', { class: 'l', scope: 'col' }, '年度の進み')]));
    var body = h('tbody');
    rows.forEach(function (r) {
      var by = cellsOf(r), first = r.it.type !== last;
      last = r.it.type;
      var nm = h('th', { class: 'l nm', scope: 'row' }, [h('b', null, r.it.alias && r.it.alias !== r.it.label ? r.it.alias + '（' + r.it.label + '）' : r.it.label), h('small', null, [A.freqText(r.it), A.sinceShort(r.it) ? '　' : null, A.sinceShort(r.it) ? h('span', { class: 'since' }, A.sinceShort(r.it)) : null])]);
      var tr = h('tr', { class: first ? 'grp' : '' }, [h('th', { class: 'l kind' }, first ? A.TYPE_LABEL[r.it.type] : ''), nm]);
      fr.months.forEach(function (m) {
        var td = h('td');
        (by[m] || []).forEach(function (e) {
          td.appendChild(h('button', { type: 'button', class: 'cell ' + e.cls, 'aria-label': r.it.label + ' ' + (+m.slice(5, 7)) + '月 ' + e.label, onclick: function () { if (e.need) openNeed(r, e.slot); else openSlot(r, e.slot, e.rec); } }, e.kids));
        });
        tr.appendChild(td);
      });
      tr.appendChild(progCell(r, fr));
      body.appendChild(tr);
    });
    if (!rows.length) body.appendChild(h('tr', null, h('td', { colspan: 15, class: 'l sub' }, 'この事業所に当てはまる項目がありません。「ひな形と回数」で回数を入れると並びます。')));
    return h('table', { class: 't', id: 'anp-year', 'aria-label': siteLabel(S.site) + 'の年間計画' }, [
      h('colgroup', null, [h('col', { class: 'k' }), h('col', { class: 'n' })].concat(fr.months.map(function () { return h('col'); })).concat([h('col', { class: 'p' })])),
      h('thead', null, head), body]);
  }
  function listTable(rows) {
    var ym = S.today.slice(0, 7), G = { over: [], now: [], wait: [], done: [] };
    rows.forEach(function (r) {
      /* 始める月より前の、記録の無い区切りは（未記録）を置くためだけの物なので、何回目かに数えない */
      var list = r.slots.filter(function (s) { return !(s.pre && s.state === 'off'); });
      list.forEach(function (s, i) {
        var e = { r: r, s: s, no: i + 1, n: list.length };
        if (s.state === 'off') return;
        if (s.state === 'over') G.over.push(e);
        else if (s.state === 'held' || s.state === 'skip') G.done.push(e);
        else if (s.ym <= ym) G.now.push(e);
        else G.wait.push(e);
      });
    });
    var byDue = function (a, b) { return a.s.due < b.s.due ? -1 : (a.s.due > b.s.due ? 1 : 0); };
    var body = h('tbody');
    var group = function (title, list, cls) {
      if (!list.length) return;
      body.appendChild(h('tr', { class: 'gh' }, h('th', { colspan: 3, scope: 'colgroup' }, title + '（' + list.length + '回）')));
      list.sort(byDue).forEach(function (e) {
        var s = e.s, key = slotKey(e.r, s), sel = S.win && S.win.key === key;
        var st = s.state === 'over' ? [icon('ng'), '未開催'] : (s.state === 'held' ? [icon('ok'), '開いた'] : (s.state === 'skip' ? ['記録あり'] : [s.state === 'plan' ? '予定あり' : (s.ym === ym ? '今月' : '予定')]));
        var when = s.state === 'held' ? A.md(s.held[0].date) : (s.plan ? A.md(s.plan.date) + '・期限 ' + A.md(s.due) : (+s.ym.slice(5, 7)) + '月・期限 ' + A.md(s.due));
        body.appendChild(h('tr', { class: 'rowpick' + (cls ? ' ' + cls : '') + (sel ? ' sel' : ''), 'aria-selected': sel ? 'true' : 'false' }, [
          h('td', { class: 'l' }, st),
          h('td', { class: 'l nm' }, h('button', { type: 'button', class: 'rowbtn', onclick: function () { openSlot(e.r, s, s.held[0] || null); } }, [h('b', null, e.r.it.label), h('small', null, A.TYPE_LABEL[e.r.it.type] + (e.n > 1 ? '・' + e.no + '回目' : ''))])),
          h('td', { class: 'l num' }, when)]));
      });
    };
    group('期限を過ぎて開いていない', G.over, 'late');
    group('今月まで', G.now, '');
    group('これから', G.wait, '');
    if (S.showDone) group('済んだ回', G.done, '');
    if (!body.firstChild) body.appendChild(h('tr', null, h('td', { colspan: 3, class: 'l sub' }, G.done.length ? 'これから開く回はありません。' : 'この事業所に当てはまる回がありません。')));
    var tbl = h('table', { class: 't', id: 'anp-list', 'aria-label': '期限の順の一覧' }, [h('colgroup', null, [h('col', { class: 's' }), h('col'), h('col', { class: 'w' })]),
      h('thead', null, h('tr', null, [h('th', { class: 'l', scope: 'col' }, '状態'), h('th', { class: 'l', scope: 'col' }, '名前'), h('th', { class: 'l', scope: 'col' }, '予定')])), body]);
    var foot = h('div', { class: 'foot' }, G.done.length ? h('button', { type: 'button', class: 'btn ghost', onclick: function () { S.showDone = !S.showDone; render(); } }, S.showDone ? '済んだ回を隠す' : '済んだ回を見る（' + G.done.length + '回）') : null);
    return h('div', null, [tbl, foot]);
  }

  /* ── 起動 ── */
  function gateText(title, lines) {
    var g = $('anp-gate');
    clear(g); g.hidden = false; $('anp-app').hidden = true;
    g.appendChild(h('h2', null, title));
    lines.forEach(function (t) { g.appendChild(h('p', null, t)); });
    g.appendChild(h('p', null, h('a', { class: 'btn', href: 'index.html' }, 'メニューへ戻る')));
  }
  function start() {
    S.today = todayJST();
    S.cfg = A.normCfg(null);
    S.fy = nowFy();
    try { var v = localStorage.getItem(VIEW_KEY); if (v === 'list' || v === 'table') S.mode = v; } catch (e) { note('表示の控え', e); }
    try {
      var q = new URLSearchParams(location.search);
      if (q.get('view') === 'over') S.mode = 'list';
      if (['plan', 'staff', 'past', 'cfg'].indexOf(q.get('tab')) >= 0) S.tab = q.get('tab');
    } catch (e) { note('開き方', e); }
    $('anp-gate').hidden = true; $('anp-app').hidden = false;
    guardLeave();
    $('anp-prev').addEventListener('click', function () { go(function () { S.fy--; S.win = null; }); });
    $('anp-next').addEventListener('click', function () { go(function () { S.fy++; S.win = null; }); });
    Array.prototype.forEach.call($('anp-tabs').querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () { var t = b.getAttribute('data-tab'); if (t !== S.tab) go(function () { S.tab = t; S.win = null; S.msg = null; }); });
    });
    var begin = function () {
      try { S.sec = A.sectionOf(F() ? F().section('annualPlan') : null); } catch (e) { S.sec = A.sectionOf(null); }
      load().then(function () { S.fy = nowFy(); render(); });
    };
    S.sec = A.sectionOf(null);
    if (F() && typeof F().onReady === 'function') F().onReady(begin); else begin();
  }
  /* 保存していない入力がある時に、画面を離れる前に確かめる（再読み込み・タブを閉じる・見出しの「← メニュー」「使い方」）。
     iPad・iPhone は beforeunload の確かめを出さないので、見出しのリンクは押した時に聞く */
  var leaveOk = false;
  function hasUnsaved() { return !!(X.win && X.win.dirty && X.win.dirty()); }
  function guardLeave() {
    root.addEventListener('beforeunload', function (e) { if (leaveOk || !hasUnsaved()) return; e.preventDefault(); e.returnValue = ''; });
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('header.bar a[href]') : null;
      if (!a || !hasUnsaved() || leaveOk) return;
      e.preventDefault();
      confirmAsk('保存していない入力があります。移ると消えます。移りますか？').then(function (yes) {
        if (!yes) return;
        leaveOk = true; setTimeout(function () { leaveOk = false; }, 3000);
        location.href = a.href;
      });
    });
    document.addEventListener('visibilitychange', function () {       /* 開いたまま日をまたいだ時は、戻った時に今日を取り直して描き直す（入力中の窓はそのまま） */
      if (document.visibilityState !== 'visible' || S.state !== 'ok') return;
      var t = todayJST();
      if (t !== S.today) { S.today = t; if (!hasUnsaved()) render(); }
    });
  }
  function boot() {
    if (isField()) { gateText('この画面は事務所のパソコンで使います', ['この端末は「現場」として設定されているため、委員会・研修・訓練は開きません。']); return; }
    if (!root.SUAppGate || !A || !C || !SCc) { gateText('画面の部品を読み込めませんでした', ['ページを読み込み直してください。']); return; }
    root.SUAppGate.run('annual-plan', { dirty: function () { return !!(X.win && X.win.dirty && X.win.dirty()); } }).then(function (ok) { if (ok) start(); })
      ['catch'](function (e) { note('起動', e); gateText('「委員会・研修・訓練」を開けませんでした', ['ページを読み込み直してください。']); });
  }

  var X = root.Anp = { S: S, A: A, C: C, h: h, clear: clear, $: $, txt: txt, note: note, icon: icon, seg: seg, siteSeg: siteSeg, confirm: confirmAsk, setMsg: setMsg, render: render, load: load, go: go,
    rpc: rpc, putAnp: putAnp, putMeet: putMeet, saveCfg: saveCfg, sites: sites, siteLabel: siteLabel, facilityName: facilityName, fyr: fyr, nowFy: nowFy, watchFrom: watchFrom, watchCount: watchCount, syncWatch: syncWatch,
    rowsFor: rowsFor, itemsBySite: itemsBySite, itemOf: itemOf, typeOf: typeOf, exemptOf: exemptOf, lateDays: lateDays, followups: followups, newcomers: newcomers, nameOf: nameOf,
    cmtDef: cmtDef, cmtCfg: cmtCfg, cmtMonths: cmtMonths, meetsOf: meetsOf, cmtMembers: cmtMembers, roleLabel: roleLabel, filesOf: filesOf, fileBox: fileBox, printHtml: printHtml,
    openSlot: openSlot, slotKey: slotKey, needOk: needOk, cmtReadOk: cmtReadOk, db: db, win: null, tabs: {} };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
})(window);
