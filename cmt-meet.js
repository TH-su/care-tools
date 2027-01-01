/* cmt-meet.js — 職員マスタの委員会タブの「会議と議事録」（2026-12-25 新設・本人指示）
 * ・委員会・係ごとに、会議の予定・開催した会議の議事録・開催していない期間の記録を、見る・書く・直す・印刷する
 * ・次回の開催期限・次の議題の案・係の割り振りの案は cmt-meet-calc.js の決まった規則で作る（外部の AI へは送らない）
 * ・保存先は共通 DB（統合 0259 の cmt_meet_list・cmt_meet_put）だけ。事務所・管理者のログインの時だけ。端末には何も残さない
 * ・係の割り振り・入れ替えは、職員マスタの今ある保存の口（bulkSave）を通す（この部品は保存の口を持たない）
 * ・読み込めなくても職員マスタの今までの画面は動く（staff-master.js は window.CmtMeet がある時だけ呼ぶ）
 * ・試験: check/cmt_meet_e2e.mjs・check/cmt_meet_e2e.mjs（架空の職員だけ） */
(function (root) {
  'use strict';
  var X = null;                                   /* staff-master.js から受け取る道具（init） */
  var M = { state: 'idle', rows: [], err: '', gen: 0, busy: false };
  var ED = null;                                  /* 編集の窓の今の記録 { rec, isNew, snap } */
  function C() { return root.CmtMeetCalc; }
  function $(id) { return document.getElementById(id); }
  function txt(v) { return (v === null || v === undefined) ? '' : String(v); }
  function h(tag, opt, kids) { return X.h(tag, opt, kids); }
  function note(e) { try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('会議と議事録', String((e && e.message) || e), 'cmt-meet.js'); } catch (x) { /* 記録できなくても続ける */ } }

  /* ── 読み書き（共通 DB） ── */
  function client() {
    try { return (root.SUAuth && typeof root.SUAuth.client === 'function') ? root.SUAuth.client() : null; } catch (e) { return null; }
  }
  function errKind(error) {
    var code = txt(error && error.code), msg = txt(error && error.message);
    if (code === 'PGRST202' || code === '42883' || /could not find the function/i.test(msg)) return 'notyet';
    if (code === '42501' || /事務所・管理者だけ/.test(msg)) return 'role';
    return 'net';
  }
  var ERR_TEXT = {
    login: ['ログインすると使えます', '会議と議事録は、事務所・管理者としてログインしている時だけ読み書きできます。'],
    notyet: ['会議と議事録は、まだ使えません', '保存先の準備が済むと使えるようになります。委員会の一覧・構成図・印刷は今までどおり使えます。'],
    role: ['このアカウントでは使えません', '会議と議事録は、事務所・管理者だけが読み書きできます。'],
    net: ['会議の記録を読み込めませんでした', '通信の状態を確かめて、「読み直す」を押してください。']
  };
  function load(force) {
    if (M.state === 'loading' || M.busy) return;
    if (M.state !== 'idle' && !force) return;                    /* 読めなかった後は「読み直す」を押すまで読み直さない */
    var sb = client();
    if (!sb) { M.state = 'err'; M.err = 'login'; return; }
    var gen = ++M.gen;
    M.state = 'loading';
    sb.rpc('cmt_meet_list').then(function (r) {
      if (gen !== M.gen) return;
      if (r && r.error) { M.state = 'err'; M.err = errKind(r.error); }
      else if (r && r.data && r.data.ok === true && Array.isArray(r.data.rows)) {
        M.rows = r.data.rows.map(normRow).filter(Boolean);
        M.state = 'ok'; M.err = '';
      } else { M.state = 'err'; M.err = 'net'; }
      redraw();
    }, function (e) {
      if (gen !== M.gen) return;
      note(e); M.state = 'err'; M.err = 'net'; redraw();
    });
  }
  function normRow(r) {
    if (!r || !txt(r.id) || !txt(r.code)) return null;
    return { id: txt(r.id), code: txt(r.code), status: txt(r.status), date: txt(r.date), body: C().normBody(r.body), rev: Number(r.rev) || 0, at: txt(r.at) };
  }
  /* 1件保存する。答え: {ok:true, rec} か {ok:false, why} */
  function put(rec, isVoid) {
    var sb = client();
    if (!sb) return Promise.resolve({ ok: false, why: ERR_TEXT.login[0] });
    return sb.rpc('cmt_meet_put', {
      p_id: rec.id, p_code: rec.code, p_status: rec.status, p_date: rec.date || '',
      p_body: C().normBody(rec.body), p_rev: rec.rev || 0, p_void: !!isVoid
    }).then(function (r) {
      if (r && r.error) return { ok: false, why: ERR_TEXT[errKind(r.error)][0] };
      var d = r && r.data;
      if (d && d.ok === true) {
        var next = { id: rec.id, code: rec.code, status: rec.status, date: rec.date || '', body: C().normBody(rec.body), rev: Number(d.rev) || (rec.rev || 0) + 1, at: txt(d.at) };
        M.rows = M.rows.filter(function (x) { return x.id !== rec.id; });
        if (!isVoid) M.rows.push(next);
        if (M.state === 'loading') { M.gen++; M.state = 'idle'; }   /* 保存の前に出した一覧の答えは古いので捨て、後で読み直す */
        return { ok: true, rec: next };
      }
      if (d && d.error === 'conflict') return { ok: false, conflict: true, why: 'ほかの端末がこの記録を先に保存しています。「読み直す」を押してから、もう一度お願いします（この変更は保存していません）。' };
      return { ok: false, why: '保存できませんでした（形が合いません）。日付と中身を確かめてください。' };
    }, function (e) { note(e); return { ok: false, why: '保存できませんでした。通信の状態を確かめてください。' }; });
  }

  /* 会議の箱だけを描き直す（委員会の表と構成図は描き直さない＝構成図の欄の打ちかけを消さない）。箱がまだ出ていない時だけ全体に任せる */
  function redraw() {
    var card = $('cmtMeetCard');
    if (!card || card.hidden) { X.rerender(); return; }
    renderSum(); renderOrg();
  }
  var CFG_DRAFT = {};                                             /* 周期・記録を始める月の選びかけ（委員会ごと・メモリだけ） */

  /* ── 委員会ごとの読み方 ── */
  function meetsOf(code) { return M.rows.filter(function (r) { return r.code === code && r.status !== 'cfg'; }); }
  function cfgRec(code) { var id = C().cfgId(code), out = null; M.rows.forEach(function (r) { if (r.id === id && r.status === 'cfg') out = r; }); return out; }
  function viewOf(code) {
    var def = X.defOf(code) || {}, cr = cfgRec(code), cfg = cr ? cr.body : null, today = X.today();
    var months = C().cycleOf(code, cfg), start = C().startOf(cfg, def), meets = meetsOf(code);
    var noSite = !(Array.isArray(def.sites) && def.sites.length);
    if (noSite && !(cfg && typeof cfg.months === 'number')) months = 0;
    if (def.inactive) months = 0;                                              /* 対象外にした係は期限・開催していない期間を数えない */         /* 対象の事業所が無い係は、設定するまで期限を数えない */
    var ps = C().periods(start, months, today, meets);
    return { code: code, def: def, months: months, start: start, meets: meets, periods: ps, due: C().nextDue(months, start, today, meets),
      missed: C().missed(ps), cfgRec: cr };
  }
  function lastHeld(meets, before) {
    var out = null;
    meets.forEach(function (m) { if (m.status === 'held' && (!before || m.date < before) && (!out || m.date > out.date)) out = m; });
    return out;
  }
  function draftAgenda(v, date) {
    return C().agendaText({ code: v.code, date: date, prev: lastHeld(v.meets, null), missed: v.missed });
  }
  function membersAsAtt(code) {
    var out = X.membersOf(code).map(function (m) { return { id: txt(m.row && m.row.id), name: txt(m.row && m.row.name), role: txt(m.role) }; });
    X.externalsOf(code).forEach(function (e) { out.push({ id: '', name: txt(e && e.name), role: 'ext' }); });
    return out.filter(function (a) { return !!a.name; });
  }
  function roleLabel(r) { return r === 'ext' ? '外部委員' : X.roleLabel(r); }

  /* ── 上のカード（全部の委員会の期限） ── */
  var DUE_CLS = { over: 'cmtm-over', soon: 'cmtm-soon', ok: 'cmtm-ok', none: '' };
  function stateBox(box) {
    if (M.state === 'loading' || M.state === 'idle') { box.appendChild(h('p', { cls: 'muted', text: '会議の記録を読み込んでいます…' })); return false; }
    if (M.state === 'err') {
      var t = ERR_TEXT[M.err] || ERR_TEXT.net;
      box.appendChild(h('p', { cls: 'cmtm-warn' }, [h('b', { text: t[0] }), ' ' + t[1]]));
      box.appendChild(h('button', { type: 'button', cls: 'btn', text: '読み直す', onclick: function () { M.state = 'idle'; load(true); redraw(); } }));
      return false;
    }
    return true;
  }
  function renderSum() {
    var card = $('cmtMeetCard'), box = $('cmtMeetSum');
    if (!card || !box || !X) return;
    card.hidden = false;
    X.clearNode(box);
    load(false);
    if (!stateBox(box)) return;
    var views = X.master().filter(function (d) { return d && !d.inactive; }).map(function (d) { return viewOf(txt(d.code)); });
    var over = 0, soon = 0, miss = 0;
    views.forEach(function (v) { if (v.due.state === 'over') over++; if (v.due.state === 'soon') soon++; v.missed.forEach(function (p) { if (p.state === 'none') miss++; }); });
    box.appendChild(h('p', { cls: 'muted' }, '期限を過ぎている会議 ' + over + '件・30日以内 ' + soon + '件・記録の無い開催していない期間 ' + miss + '件。委員会名を押すと、その委員会の「会議と議事録」が開きます。'));
    var tb = h('tbody');
    views.forEach(function (v) {
      if (!(v.months > 0)) return;
      var held = lastHeld(v.meets, null);
      tb.appendChild(h('tr', { cls: DUE_CLS[v.due.state] }, [
        h('td', null, h('button', { type: 'button', cls: 'cmtm-link', text: X.labelOf(v.code), onclick: function () { X.open(v.code); } })),
        h('td', { text: v.months + 'か月に1回' }),
        h('td', { text: held ? C().jp(held.date) : '記録なし' }),
        h('td', null, [h('b', { text: v.due.state === 'over' ? '期限を過ぎています ' : (v.due.state === 'soon' ? 'もうすぐ ' : '') }), C().dueText(v.due)]),
        h('td', { text: v.due.plan ? C().jp(v.due.plan) : '—' }),
        h('td', { text: String(v.missed.length) + '期間' + (v.missed.some(function (p) { return p.state === 'none'; }) ? '（記録なしあり）' : '') })
      ]));
    });
    box.appendChild(h('div', { cls: 'tbl-wrap cmtm-wrap' }, h('table', { cls: 'small-tbl cmtm-tbl' }, [
      h('caption', { cls: 'sr-only', text: '委員会ごとの会議の期限' }),
      h('thead', null, h('tr', null, ['委員会・係', '周期', '前回の開催', '次回の期限', '次の予定', '開催していない期間'].map(function (t) { return h('th', { scope: 'col', text: t }); }))),
      tb
    ])));
    var can = X.canEdit();
    box.appendChild(h('div', { cls: 'row cmtm-acts' }, [
      h('button', { type: 'button', cls: 'btn', id: 'cmtAsgBtn', text: '係を職員マスタから割り振る（案を見る）', disabled: (!can || M.busy) ? true : null, onclick: openAssign }),
      h('button', { type: 'button', cls: 'btn', id: 'cmtSkipAllBtn', text: '開催していない期間の記録をまとめて作る（' + miss + '件）', disabled: (!miss || M.busy) ? true : null, onclick: function () { skipAll(views); } }),
      h('button', { type: 'button', cls: 'btn', text: '読み直す', disabled: M.busy ? true : null, onclick: function () { if (M.busy) return; M.state = 'idle'; load(true); redraw(); } })
    ]));
    box.appendChild(sampleBar(views));
    box.appendChild(planLink('年間の予定と、研修・訓練の記録は「委員会・研修・訓練」にあります（会議の記録は、この画面と同じ物です）。'));
  }

  /* ── 見本の議事録（書き方の手本）: 保存しない・その場で組んで印刷するだけ。星つき・出席者は役の名前（cmt-meet-calc.js の sample） ── */
  function sampleSheets(v) {
    var counts = { chair: 0, officer: 0, member: 0, ext: 0 }, today = X.today(), out = [], no = 0;
    membersAsAtt(v.code).forEach(function (a) { if (counts[a.role] !== undefined) counts[a.role]++; });
    v.periods.forEach(function (p) {
      var m = C().sample({ code: v.code, label: txt(v.def.label) || v.code, period: p, no: no + 1, counts: counts, today: today, months: v.months, roleLabel: roleLabel });
      if (!m) return;
      no++;
      var o = sheetOpt(v, no); o.star = true; o.attText = m.attText;
      out.push(C().sheet(m, o));
    });
    return out;
  }
  function sampleCount(v) { var n = 0, t = X.today(); v.periods.forEach(function (p) { if (C().sampleDate(p, t)) n++; }); return n; }
  function rosterHtml(views) {
    var order = ['chair', 'officer', 'member', 'ext'];
    return C().rosterSheet(views.map(function (v) {
      var by = {}; membersAsAtt(v.code).forEach(function (a) { (by[a.role] = by[a.role] || []).push(a.name); });
      return { label: txt(v.def.label) || v.code, alias: txt(v.def.alias), rows: order.map(function (r) { return { role: roleLabel(r), names: by[r] || [] }; }) };
    }), { facility: X.facilityName(), printedOn: X.today(), asOf: typeof X.asOf === 'function' ? X.asOf() : X.today() });
  }
  /* 「委員会・研修・訓練」へのリンク（2027-01-01）。会議の記録は同じ物（cmt_meet）を2つの画面が読む。新しいタブで開き、この画面は残す */
  function planLink(lead) {
    return h('p', { cls: 'cmtm-jump' }, [h('span', { text: lead }),
      h('a', { href: 'annual-plan.html?tab=plan', target: '_blank', rel: 'noopener', text: '委員会・研修・訓練を開く（新しいタブ）' })]);
  }
  function sampleBar(views) {
    var all = 0; views.forEach(function (v) { all += sampleCount(v); });
    var kids = [h('span', { cls: 'cmtm-sample-ttl', text: '★ 見本の議事録（書き方の手本。保存しません・開催の記録には数えません）' })];
    kids.push(h('button', { type: 'button', cls: 'btn', id: 'cmtSampleAllBtn', text: '全部の委員会の見本を印刷（' + all + '回ぶん）', disabled: all ? null : true, onclick: function () { printHtml(function () { return views.map(function (v) { return sampleSheets(v).join(''); }).join(''); }); } }));
    kids.push(h('button', { type: 'button', cls: 'btn', id: 'cmtRosterBtn', text: '別紙：担当の一覧を印刷', onclick: function () { printHtml(function () { return rosterHtml(views); }); } }));
    return h('div', { cls: 'row cmtm-acts cmtm-sample' }, kids);
  }

  /* 記録の無い開催していない期間に、「開催していない」という記録を作る（開催した事にはしない） */
  var SKIP_TAKEN = {};
  async function skipAll(views) {
    var todo = [];
    views.forEach(function (v) { v.missed.forEach(function (p) { if (p.state === 'none') todo.push({ code: v.code, p: p }); }); });
    if (!todo.length || M.busy) return;
    if (!(await X.confirm('記録の無い開催していない期間 ' + todo.length + '件に、「この期間は開催していません」という記録を作ります。\n開催した事にはなりません。理由と今後の対応は、後から1件ずつ書けます。よろしいですか？'))) return;
    M.busy = true; redraw();
    var ok = 0, had = 0, ng = '';
    for (var i = 0; i < todo.length; i++) {
      var sid = C().skipId(todo[i].code, todo[i].p.from);
      var id = SKIP_TAKEN[sid] ? C().newId() : sid;                 /* 前に同じ番号が使われていて（消した記録など）今も記録なしの時だけ、新しい番号で作る */
      var r = await put({ id: id, code: todo[i].code, status: 'skip', date: todo[i].p.to, rev: 0, body: { from: todo[i].p.from, to: todo[i].p.to } }, false);
      if (r.ok) ok++;
      else if (r.conflict) { had++; SKIP_TAKEN[sid] = true; }     /* ほかの端末が同じ期間の記録を先に作った */
      else { ng = r.why; break; }
    }
    M.busy = false;
    X.toast(ok + '件の記録を作りました' + (ng ? '（途中で止まりました）' : ''));
    if (had) { M.state = 'idle'; load(true); }                    /* 先に作られた分を読み直す */
    redraw();
    if (ng) X.setState('cmtState', 'err', '途中で保存できませんでした', ng);
    else X.setState('cmtState', 'ok', '開催していない期間の記録を ' + ok + '件作りました', had ? 'ほかの端末が先に作っていた ' + had + '件は、二重に作っていません。' : '');
  }

  /* ── 構成図の下の「会議と議事録」（開いている委員会） ── */
  function renderOrg() {
    var box = $('cmtMeet');
    if (!box || !X) return;
    X.clearNode(box);
    var code = X.selected();
    if (!code) return;
    box.appendChild(h('h4', { cls: 'cmtm-h', text: '会議と議事録' }));
    load(false);
    if (!stateBox(box)) return;
    var v = viewOf(code), can = !M.busy;
    /* 設定（周期・記録を始める月） */
    var selM = h('select', { id: 'cmtmMonths', 'aria-label': '開催の周期' });
    selM.appendChild(h('option', { value: '0' }, '会議の定めなし'));
    for (var i = 1; i <= C().CYCLE_MAX; i++) selM.appendChild(h('option', { value: String(i) }, i + 'か月に1回'));
    var dr = CFG_DRAFT[code] || null;
    selM.value = String(dr ? dr.months : v.months);
    var inpS = h('input', { type: 'month', id: 'cmtmStart', 'aria-label': '記録を始める月', min: '2015-01', val: dr ? dr.start : v.start });
    var keep = function () { CFG_DRAFT[code] = { months: Number(selM.value), start: txt(inpS.value) }; };
    selM.addEventListener('change', keep); inpS.addEventListener('change', keep); inpS.addEventListener('input', keep);
    box.appendChild(h('div', { cls: 'row cmtm-cfg' }, [
      h('label', { 'for': 'cmtmMonths', text: '開催の周期' }), selM,
      h('label', { 'for': 'cmtmStart', text: '記録を始める月' }), inpS,
      h('button', { type: 'button', cls: 'btn', text: '設定を保存', disabled: can ? null : true, onclick: function () { saveCfg(v, Number(selM.value), txt(inpS.value)); } })
    ]));
    if (!(v.months > 0)) {
      box.appendChild(h('p', { cls: 'muted', text: 'この係は会議の定めがありません。会議を開く運用にする時は、開催の周期を選んで「設定を保存」を押してください。' }));
    } else {
      box.appendChild(h('p', { cls: 'cmtm-due ' + DUE_CLS[v.due.state] }, [h('b', { text: '次回の開催期限：' }), C().dueText(v.due),
        v.due.plan ? '　次の予定：' + C().jp(v.due.plan) : '　次の予定はまだありません']));
    }
    box.appendChild(h('div', { cls: 'row cmtm-acts' }, [
      h('button', { type: 'button', cls: 'btn pri', id: 'cmtmPlanBtn', text: '次回の会議を予定する（議題の案つき）', disabled: can ? null : true, onclick: function () { openEdit(newRec(v, 'plan'), true); } }),
      h('button', { type: 'button', cls: 'btn', id: 'cmtmHeldBtn', text: '開催した会議を記録する', disabled: can ? null : true, onclick: function () { openEdit(newRec(v, 'held'), true); } }),
      h('button', { type: 'button', cls: 'btn', text: '開催の記録の一覧を印刷', disabled: v.months > 0 ? null : true, onclick: function () { printHtml(function () { return C().listSheet(v.periods, sheetOpt(v, 0)); }); } }),
      h('button', { type: 'button', cls: 'btn', id: 'cmtFromSampleBtn', text: '見本を元に、開催した会議を記録する', disabled: can ? null : true, onclick: function () { openEdit(newFromSample(v), true); } }),
      h('button', { type: 'button', cls: 'btn', id: 'cmtSampleOneBtn', text: '★ 見本の議事録を印刷（' + sampleCount(v) + '回ぶん）', disabled: sampleCount(v) ? null : true, onclick: function () { printHtml(function () { return sampleSheets(v).join(''); }); } })
    ]));
    box.appendChild(planLink('この委員会の予定と開催の記録は、「委員会・研修・訓練」の年間の表にも同じ物が出ます。'));
    /* 一覧: 予定 → 期間ごと（新しい順） */
    var tb = h('tbody');
    function line(when, st, cls, head, btns) {
      tb.appendChild(h('tr', { cls: cls || null }, [h('td', { text: when }), h('td', { text: st }), h('td', { cls: 'cmtm-head', text: head }), h('td', { cls: 'act' }, btns)]));
    }
    function openBtn(m) { return h('button', { type: 'button', cls: 'btn', text: '開く', 'aria-label': C().jp(m.date) + ' の記録を開く', onclick: function () { openEdit(m, false); } }); }
    function printBtn(m) { return h('button', { type: 'button', cls: 'btn', text: '印刷', 'aria-label': C().jp(m.date) + ' の記録を印刷', onclick: function () { printHtml(function () { return C().sheet(m, sheetOpt(v, noOf(v, m))); }); } }); }
    function first(s) { var t = txt(s).split(/\r?\n/)[0]; return t.length > 46 ? t.slice(0, 46) + '…' : t; }
    v.meets.filter(function (m) { return m.status === 'plan'; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (m) {
      line(C().jp(m.date), '予定', 'cmtm-plan', first(m.body.agenda), [openBtn(m), printBtn(m)]);
    });
    var inPeriod = {};
    v.periods.slice().reverse().forEach(function (p) {
      p.held.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (m) {
        inPeriod[m.id] = true;
        line(C().jp(m.date), '開催', 'cmtm-held', first(m.body.decide || m.body.discuss || m.body.agenda), [openBtn(m), printBtn(m)]);
      });
      (p.skips || []).forEach(function (m, k) {
        inPeriod[m.id] = true;
        if (k > 0) line(p.label, '未開催の記録（同じ期間の2件目）', 'cmtm-skip', first(m.body.reason) || '理由はまだ書いていません', [openBtn(m), printBtn(m)]);
      });
      if (p.state === 'skip') line(p.label, '未開催（記録あり）', 'cmtm-skip', first(p.skip.body.reason) || '理由はまだ書いていません', [openBtn(p.skip), printBtn(p.skip)]);
      else if (p.state === 'none') line(p.label, '未開催（記録なし）', 'cmtm-none', '', [h('button', { type: 'button', cls: 'btn', text: '未開催の記録を書く', disabled: can ? null : true,
        onclick: function () { openEdit({ id: C().newId(), code: v.code, status: 'skip', date: p.to, rev: 0, body: { from: p.from, to: p.to } }, true); } })]);
      else if (p.state === 'cur') line(p.label, 'この期間はまだ開催していません', 'cmtm-cur', '', []);
    });
    v.meets.filter(function (m) { return m.status !== 'plan' && !inPeriod[m.id]; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }).forEach(function (m) {
      line(C().jp(m.date), m.status === 'held' ? '開催（期間の外）' : '未開催の記録（期間の外）', '', first(m.body.decide || m.body.discuss || m.body.reason), [openBtn(m), printBtn(m)]);
    });
    if (!tb.childNodes.length) tb.appendChild(h('tr', null, h('td', { colspan: '4', cls: 'muted', text: 'まだ記録がありません。' })));
    box.appendChild(h('div', { cls: 'tbl-wrap cmtm-wrap' }, h('table', { cls: 'small-tbl cmtm-tbl' }, [
      h('caption', { cls: 'sr-only', text: X.labelOf(code) + ' の会議の記録' }),
      h('thead', null, h('tr', null, ['日付・期間', '状況', '内容', ''].map(function (t) { return h('th', { scope: 'col', text: t }); }))),
      tb
    ])));
  }
  function noOf(v, m) {
    if (m.status !== 'held') return 0;
    return v.meets.filter(function (x) { return x.status === 'held' && x.date <= m.date; }).length;
  }
  function sheetOpt(v, no) {
    return { label: txt(v.def.label) || v.code, alias: txt(v.def.alias), facility: X.facilityName(), printedOn: X.today(), roleLabel: roleLabel, no: no || 0,
      months: v.months, due: v.months > 0 ? '次回の開催期限：' + C().dueText(v.due) : '' };
  }
  function newRec(v, status) {
    var today = X.today(), date = today, body = {};
    if (status === 'plan') {
      date = (v.months > 0 && v.due.due && v.due.due > today) ? v.due.due : C().addDays(today, 14);
      body.agenda = draftAgenda(v, date);
      body.attendees = membersAsAtt(v.code);
    } else {
      var plan = null;
      v.meets.forEach(function (m) { if (m.status === 'plan' && (!plan || Math.abs(Date.parse(m.date) - Date.parse(today)) < Math.abs(Date.parse(plan.date) - Date.parse(today)))) plan = m; });
      body.agenda = plan ? txt(plan.body.agenda) : draftAgenda(v, today);
      if (plan) { body.place = txt(plan.body.place); body.time = txt(plan.body.time); }
    }
    return { id: C().newId(), code: v.code, status: status, date: date, rev: 0, body: body };
  }
  /* 見本を元に、開催した会議の記録を書き起こす: 議題だけを入れ、ほかは実際の内容を人が入れる（話し合った事・決まった事は例を薄い字で見せるだけ） */
  function newFromSample(v) {
    var held = 0; v.meets.forEach(function (m) { if (m.status === 'held') held++; });
    var st = C().sampleText({ code: v.code, label: txt(v.def.label) || v.code, no: held + 1 });
    var rec = newRec(v, 'held');
    rec.body = { agenda: st.agenda };
    rec.hint = { discuss: st.discuss, decide: st.decide };
    return rec;
  }
  async function saveCfg(v, months, start) {
    if (M.busy) return;
    if (!C().isYm(start)) { X.setState('cmtState', 'warn', '記録を始める月を入れてください', '年と月を選んでください。'); return; }
    M.busy = true; redraw();
    var body = { months: months, start: start };
    var r = await put({ id: C().cfgId(v.code), code: v.code, status: 'cfg', date: '', rev: v.cfgRec ? v.cfgRec.rev : 0, body: body }, false);
    M.busy = false;
    redraw();
    if (r.ok) { delete CFG_DRAFT[v.code]; X.toast('設定を保存しました'); X.setState('cmtState', 'ok', '開催の周期と記録を始める月を保存しました', ''); }
    else X.setState('cmtState', 'err', '設定を保存できませんでした', r.why);
  }

  /* ── 編集の窓 ── */
  var F = ['Status', 'Date', 'Time', 'Place', 'Others', 'Absent', 'Agenda', 'Discuss', 'Decide', 'Notify', 'Carry', 'Next', 'From', 'To', 'Reason', 'Action', 'Writer'];
  function fld(id, label, node, span, grp) {
    return h('div', { cls: 'fld ' + (span || 's12'), 'data-grp': grp || null }, [h('label', { 'for': id, text: label }), node]);
  }
  function ta(id, rows, max) { return h('textarea', { id: id, rows: String(rows), maxlength: String(max) }); }
  function buildDlg() {
    if ($('cmtMeetDlg')) return;
    var sel = h('select', { id: 'cmeStatus' }, [h('option', { value: 'plan' }, '予定'), h('option', { value: 'held' }, '開催した'), h('option', { value: 'skip' }, '開催していない期間の記録')]);
    var dlg = h('dialog', { id: 'cmtMeetDlg', cls: 'fdlg cmtm-dlg', 'aria-labelledby': 'cmeTtl' }, [
      h('div', { cls: 'fd-head' }, [h('h2', { id: 'cmeTtl', text: '会議の記録' }), h('button', { type: 'button', cls: 'btn', id: 'cmeClose', text: '閉じる' })]),
      h('div', { id: 'cmeState', cls: 'state', role: 'status', hidden: true }),
      h('div', { cls: 'form' }, [
        fld('cmeStatus', '種類', sel, 's4'),
        fld('cmeDate', '日付', h('input', { type: 'date', id: 'cmeDate' }), 's4'),
        fld('cmeTime', '時間（任意）', h('input', { type: 'text', id: 'cmeTime', maxlength: '20', placeholder: '14:00〜14:40', autocomplete: 'off' }), 's4', 'ph'),
        fld('cmeFrom', '期間の始まり', h('input', { type: 'date', id: 'cmeFrom' }), 's4', 's'),
        fld('cmeTo', '期間の終わり', h('input', { type: 'date', id: 'cmeTo' }), 's4', 's'),
        fld('cmePlace', '場所（任意）', h('input', { type: 'text', id: 'cmePlace', maxlength: '60', autocomplete: 'off' }), 's12', 'ph'),
        h('div', { cls: 'fld s12', 'data-grp': 'ph' }, [h('span', { cls: 'lbl', id: 'cmeAttLbl', text: '出席者' }), h('div', { id: 'cmeAtt', cls: 'cmtm-att', role: 'group', 'aria-labelledby': 'cmeAttLbl' })]),
        fld('cmeOthers', 'そのほかの出席者（委員でない方・任意）', h('input', { type: 'text', id: 'cmeOthers', maxlength: '400', autocomplete: 'off' }), 's12', 'ph'),
        fld('cmeAbsent', '欠席者（任意）', h('input', { type: 'text', id: 'cmeAbsent', maxlength: '400', autocomplete: 'off' }), 's12', 'h'),
        h('div', { cls: 'fld s12', 'data-grp': 'ph' }, [h('label', { 'for': 'cmeAgenda', text: '議題' }), ta('cmeAgenda', 8, 4000),
          h('div', { cls: 'row' }, [h('button', { type: 'button', cls: 'btn', id: 'cmeAgendaBtn', text: '議題の案を入れ直す' }), h('span', { cls: 'muted grow', text: '案は決まった型から作ります。会議に合わせて直してください。' })])]),
        fld('cmeDiscuss', '話し合った事', ta('cmeDiscuss', 8, 8000), 's12', 'h'),
        fld('cmeDecide', '決まった事', ta('cmeDecide', 5, 4000), 's12', 'h'),
        fld('cmeNotify', '職員への周知の方法', ta('cmeNotify', 2, 1000), 's12', 'h'),
        fld('cmeCarry', '次回への持ち越し（1行に1つ。次の議題の案に入ります）', ta('cmeCarry', 3, 2000), 's12', 'h'),
        fld('cmeNext', '次回の予定日（入れると、次回の予定を議題の案つきで作ります）', h('input', { type: 'date', id: 'cmeNext' }), 's6', 'h'),
        fld('cmeReason', '開催できなかった理由', ta('cmeReason', 3, 1000), 's12', 's'),
        fld('cmeAction', '今後の対応', ta('cmeAction', 3, 2000), 's12', 's'),
        fld('cmeWriter', '記録した人', h('input', { type: 'text', id: 'cmeWriter', maxlength: '40', autocomplete: 'off' }), 's6')
      ]),
      h('p', { cls: 'muted', id: 'cmeNote', text: '「開催した」の記録は、実際に開いた会議だけを書いてください。開いていない期間は「開催していない期間の記録」で残します。' }),
      h('div', { cls: 'row' }, [
        h('button', { type: 'button', cls: 'btn pri', id: 'cmeSave', text: '保存' }),
        h('button', { type: 'button', cls: 'btn', id: 'cmePrint', text: '印刷（A4縦）' }),
        h('span', { cls: 'grow' }),
        h('button', { type: 'button', cls: 'btn cmtm-del', id: 'cmeDel', text: 'この記録を消す' })
      ])
    ]);
    document.body.appendChild(dlg);
    $('cmeClose').addEventListener('click', function () { closeEdit(false); });
    dlg.addEventListener('cancel', function (ev) { ev.preventDefault(); closeEdit(false); });
    /* Esc を続けて押すとブラウザが確かめなしで閉じる。書きかけを捨てないよう、閉じる手順を通っていない時は開き直す */
    dlg.addEventListener('close', function () { if (ED && !PRINTING && typeof dlg.showModal === 'function') { try { dlg.showModal(); } catch (e) { note(e); } } });
    $('cmeStatus').addEventListener('change', function () {
      /* 予定を「開催した」に変えた時は、出席の予定を出席者に写さない（実際に出た方を人が選ぶ） */
      if (txt($('cmeStatus').value) === 'held' && ED && ED.from !== 'held') {
        Array.prototype.forEach.call($('cmeAtt').querySelectorAll('input[type="checkbox"]'), function (c) { c.checked = false; });
        X.setState('cmeState', 'warn', '実際に出席した方にチェックを入れてください', '出席の予定は写していません。');
      } else if (ED && ED.hinted) { ED.hinted = false; X.setState('cmeState', '', '', ''); }   /* 見本から開いた窓の案内は、種類を変えたら消す */
      syncGroups();
    });
    $('cmeAgendaBtn').addEventListener('click', onAgendaDraft);
    $('cmeSave').addEventListener('click', onSave);
    $('cmePrint').addEventListener('click', function () { var m = collect(); var v = viewOf(m.code); printHtml(function () { return C().sheet(m, sheetOpt(v, noOf(v, m))); }); });
    $('cmeDel').addEventListener('click', onDelete);
  }
  function syncGroups() {
    var st = txt($('cmeStatus').value), key = st === 'plan' ? 'p' : (st === 'held' ? 'h' : 's');
    Array.prototype.forEach.call($('cmtMeetDlg').querySelectorAll('[data-grp]'), function (n) { n.hidden = n.getAttribute('data-grp').indexOf(key) < 0; });
    var lab = $('cmtMeetDlg').querySelector('label[for="cmeDate"]');
    if (lab) lab.textContent = st === 'plan' ? '予定日' : (st === 'held' ? '開催日' : '記録の日付（期間の終わり）');
    $('cmeAttLbl').textContent = st === 'plan' ? '出席を予定する方' : '出席者';
    $('cmeWriter').parentNode.querySelector('label').textContent = st === 'plan' ? '連絡する人（任意）' : '記録した人';
  }
  function fillAtt(code, chosen) {
    var box = $('cmeAtt'), list = membersAsAtt(code), seen = {};
    X.clearNode(box);
    (chosen || []).forEach(function (a) {                       /* 記録に残っている方で、今は委員でない方も出す（消さない） */
      var hit = list.some(function (x) { return (a.id && x.id === a.id) || (!a.id && !x.id && x.name === a.name); });
      if (!hit) list.push({ id: a.id, name: a.name, role: a.role });
    });
    list.forEach(function (a, i) {
      var key = a.id || ('n:' + a.name);
      if (seen[key]) return; seen[key] = true;
      var on = (chosen || []).some(function (x) { return (a.id && x.id === a.id) || (!a.id && !x.id && x.name === a.name); });
      var id = 'cmeAtt' + i;
      var cb = h('input', { type: 'checkbox', id: id, 'data-id': a.id, 'data-name': a.name, 'data-role': a.role });
      cb.checked = on;
      box.appendChild(h('span', { cls: 'chkwrap' }, [cb, h('label', { 'for': id, text: a.name + '（' + roleLabel(a.role) + '）' })]));
    });
    if (!list.length) box.appendChild(h('span', { cls: 'muted', text: 'この係にはまだ構成員がいません。上の構成図で登録するか、「そのほかの出席者」に書いてください。' }));
  }
  function openEdit(rec, isNew) {
    if (M.busy) return;
    buildDlg();
    var b = C().normBody(rec.body);
    ED = { rec: { id: rec.id, code: rec.code, status: rec.status, date: rec.date, rev: rec.rev || 0, body: b }, isNew: !!isNew, snap: '', from: (!isNew && rec.status === 'held') ? 'held' : rec.status };
    $('cmeTtl').textContent = (isNew ? '新しい記録 — ' : '会議の記録 — ') + X.labelOf(rec.code);
    $('cmeStatus').value = rec.status;
    $('cmeDate').value = txt(rec.date);
    $('cmeTime').value = txt(b.time); $('cmePlace').value = txt(b.place); $('cmeOthers').value = txt(b.others); $('cmeAbsent').value = txt(b.absent);
    $('cmeAgenda').value = txt(b.agenda); $('cmeDiscuss').value = txt(b.discuss); $('cmeDecide').value = txt(b.decide); $('cmeNotify').value = txt(b.notify);
    $('cmeCarry').value = txt(b.carry); $('cmeNext').value = txt(b.nextDate); $('cmeFrom').value = txt(b.from); $('cmeTo').value = txt(b.to);
    $('cmeReason').value = txt(b.reason); $('cmeAction').value = txt(b.action); $('cmeWriter').value = txt(b.writer);
    fillAtt(rec.code, b.attendees || []);
    var hint = rec.hint || {};                                  /* 見本から書き起こす時だけ: 書き方の例を薄い字で出す（欄の中身ではない・保存されない） */
    $('cmeDiscuss').placeholder = hint.discuss ? '書き方の例（このままでは保存されません）\n' + hint.discuss : '';
    $('cmeDecide').placeholder = hint.decide ? '書き方の例（このままでは保存されません）\n' + hint.decide : '';
    $('cmeDel').hidden = !!isNew;
    X.setState('cmeState', hint.discuss ? 'warn' : '', hint.discuss ? '議題だけ見本から入れました' : '', hint.discuss ? '日付・出席した方・話し合った事・決まった事は、実際の内容を入れてください。' : '');
    ED.hinted = !!hint.discuss;
    syncGroups();
    ED.snap = isNew ? '' : JSON.stringify(collect());
    var dlg = $('cmtMeetDlg');
    if (!dlg.open) { if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', ''); }
    $('cmeStatus').focus();
  }
  function collect() {
    var st = txt($('cmeStatus').value), b = {};
    function put1(k, id) { var v = txt($(id).value).trim(); if (v) b[k] = v; }
    put1('writer', 'cmeWriter');
    if (st === 'plan' || st === 'held') {
      put1('time', 'cmeTime'); put1('place', 'cmePlace'); put1('others', 'cmeOthers'); put1('agenda', 'cmeAgenda');
      b.attendees = Array.prototype.filter.call($('cmeAtt').querySelectorAll('input[type=checkbox]'), function (c) { return c.checked; })
        .map(function (c) { return { id: txt(c.getAttribute('data-id')), name: txt(c.getAttribute('data-name')), role: txt(c.getAttribute('data-role')) }; });
    }
    if (st === 'held') { put1('absent', 'cmeAbsent'); put1('discuss', 'cmeDiscuss'); put1('decide', 'cmeDecide'); put1('notify', 'cmeNotify'); put1('carry', 'cmeCarry'); put1('nextDate', 'cmeNext'); }
    if (st === 'skip') { put1('from', 'cmeFrom'); put1('to', 'cmeTo'); put1('reason', 'cmeReason'); put1('action', 'cmeAction'); }
    return { id: ED.rec.id, code: ED.rec.code, status: st, date: txt($('cmeDate').value), rev: ED.rec.rev, body: C().normBody(b) };
  }
  async function onAgendaDraft() {
    if (!ED) return;
    var cur = txt($('cmeAgenda').value).trim();
    if (cur && !(await X.confirm('今の議題を消して、議題の案に入れ直します。よろしいですか？'))) return;
    $('cmeAgenda').value = draftAgenda(viewOf(ED.rec.code), txt($('cmeDate').value));
    if (ED.hinted) { ED.hinted = false; X.setState('cmeState', '', '', ''); }                       /* 議題が見本でなくなったら、見本の案内を消す */
  }
  async function closeEdit(force) {
    var dlg = $('cmtMeetDlg');
    if (!dlg || !ED) return;
    if (M.busy && !force) return;
    if (!force && JSON.stringify(collect()) !== ED.snap && !(await X.confirm('保存していない変更があります。保存せずに閉じますか？'))) return;
    ED = null;
    if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
  }
  async function onSave() {
    if (!ED || M.busy) return;
    var m = collect(), today = X.today();
    var why = C().checkMeet({ status: m.status, date: m.date, body: m.body, today: today });
    if (!why && m.status === 'skip' && m.body.from && m.body.to && m.body.from > m.body.to) why = '期間の始まりと終わりを確かめてください';
    if (why) { X.setState('cmeState', 'warn', why, ''); return; }
    var was = ED.rec, wb = was.body || {};
    if (!ED.isNew && was.status === 'held' && m.status !== 'held' && (txt(wb.discuss) || txt(wb.decide)) &&
      !(await X.confirm('種類を「開催した」から変えると、話し合った事・決まった事はこの記録から外れます。よろしいですか？'))) return;
    if (!ED || M.busy) return;
    var nextChanged = ED.isNew || was.status !== 'held' || txt(wb.nextDate) !== txt(m.body.nextDate);
    M.busy = true; $('cmeSave').disabled = true;
    X.setState('cmeState', '', '保存中…', '');
    var r = await put(m, false), extra = '';
    if (r.ok && nextChanged && m.status === 'held' && m.body.nextDate && m.body.nextDate > today) {
      /* 次回の予定を議題の案つきで作る（同じ日の予定が既にあれば作らない） */
      var v = viewOf(m.code);
      if (!v.meets.some(function (x) { return x.status === 'plan' && x.date === m.body.nextDate; })) {
        var r2 = await put({ id: C().newId(), code: m.code, status: 'plan', date: m.body.nextDate, rev: 0,
          body: { agenda: draftAgenda(v, m.body.nextDate), attendees: membersAsAtt(m.code), place: txt(m.body.place) } }, false);
        extra = r2.ok ? '次回（' + C().jp(m.body.nextDate) + '）の予定も、議題の案つきで作りました。' : '次回の予定は作れませんでした（' + r2.why + '）。';
      }
    }
    M.busy = false; $('cmeSave').disabled = false;
    if (!r.ok) { X.setState('cmeState', 'err', '保存できませんでした', r.why); return; }
    X.toast('保存しました');
    await closeEdit(true);
    redraw();
    X.setState('cmtState', 'ok', '会議の記録を保存しました', extra);
  }
  async function onDelete() {
    if (!ED || ED.isNew || M.busy) return;
    if (!(await X.confirm('この記録を消します。一覧から見えなくなります。よろしいですか？'))) return;
    M.busy = true;
    var r = await put(ED.rec, true);
    M.busy = false;
    if (!r.ok) { X.setState('cmeState', 'err', '消せませんでした', r.why); return; }
    X.toast('記録を消しました');
    await closeEdit(true);
    redraw();
  }

  /* ── 印刷（A4 縦）。紙は押した時だけ作り、印刷の後に空にする ── */
  var PRINTING = false;
  function printHtml(make) {
    var dlg0 = $('cmtMeetDlg'), where = (dlg0 && dlg0.open) ? 'cmeState' : 'cmtState';
    var go = function () { printNow(make()); };
    var ng = function (msg) { X.setState(where, 'warn', txt(msg) || '施設情報が読めません', '少し待ってから、もう一度印刷を押してください。'); };
    if (root.SUPrint && typeof root.SUPrint.facGate === 'function') root.SUPrint.facGate(go, ng); else go();
  }
  function printNow(html) {
    var box = $('cmtmeet-print');
    if (!box || !html) return;
    var dlg = $('cmtMeetDlg'), reopen = !!(dlg && dlg.open);
    box.innerHTML = html;                                         /* 中身は cmt-meet-calc.js が全部エスケープして組む */
    document.body.classList.add('cmtmeet-print');
    var cleaned = false;
    var done = function () {
      if (cleaned) return; cleaned = true;
      document.body.classList.remove('cmtmeet-print'); box.textContent = '';
      root.removeEventListener('afterprint', done); clearTimeout(tm);
    };
    var tm = setTimeout(done, 60000);
    root.addEventListener('afterprint', done);
    try { root.print(); } catch (e) { done(); X.setState(reopen ? 'cmeState' : 'cmtState', 'err', '印刷を開けませんでした', ''); }
  }

  /* ── 係の割り振りの案 ── */
  function activeRows() { return X.rows().filter(function (r) { return r && X.statusOf(r) === 'active'; }); }
  function nameOf(r) { var sub = [txt(r.position), txt(r.jobTitle)].filter(Boolean).join('／'); return (txt(r.name) || '（氏名未入力）') + (sub ? '（' + sub + '）' : ''); }
  function buildAsgDlg() {
    if ($('cmtAsgDlg')) return;
    var dlg = h('dialog', { id: 'cmtAsgDlg', cls: 'fdlg cmtm-dlg', 'aria-labelledby': 'cmaTtl' }, [
      h('div', { cls: 'fd-head' }, [h('h2', { id: 'cmaTtl', text: '係の割り振りの案' }), h('button', { type: 'button', cls: 'btn', id: 'cmaClose', text: '閉じる' })]),
      h('p', { cls: 'muted', text: '空いている役だけに、在職中の職員から案を出しています（今いる方は動かしません）。管理する立場・職種・資格・所属の事業所・今の担当の数で選んでいます。人は選び直せます。外したい行はチェックを外してください。' }),
      h('div', { id: 'cmaState', cls: 'state', role: 'status', hidden: true }),
      h('div', { cls: 'tbl-wrap cmtm-wrap' }, h('table', { cls: 'small-tbl cmtm-tbl' }, [
        h('thead', null, h('tr', null, ['登録', '委員会・係', '役', '職員', '選んだ理由'].map(function (t) { return h('th', { scope: 'col', text: t }); }))),
        h('tbody', { id: 'cmaBody' })
      ])),
      h('div', { cls: 'row' }, [h('button', { type: 'button', cls: 'btn pri', id: 'cmaDo', text: 'チェックした案を登録する' }), h('span', { cls: 'muted grow', text: '所属は職員の記録に書き込みます。登録した後も、構成図で入れ替え・外すができます。' })])
    ]);
    document.body.appendChild(dlg);
    $('cmaClose').addEventListener('click', function () { if (!M.busy) dlg.close(); });
    $('cmaDo').addEventListener('click', doAssign);
  }
  function openAssign() {
    if (M.busy || !X.canEdit()) return;
    buildAsgDlg();
    var props = C().assign(X.rows(), { committees: X.master(), statusOf: X.statusOf, listOf: X.listOf, maxPerStaff: X.maxPerStaff });
    var tb = $('cmaBody'), act = activeRows().slice().sort(function (a, b) { return txt(a.kana || a.name).localeCompare(txt(b.kana || b.name), 'ja'); });
    X.clearNode(tb);
    props.forEach(function (p, i) {
      var sel = h('select', { 'aria-label': X.labelOf(p.code) + ' の ' + X.roleLabel(p.role), 'data-code': p.code, 'data-role': p.role });
      act.forEach(function (r) { if (!X.roleOf(r, p.code) || txt(r.id) === p.id) sel.appendChild(h('option', { value: r.id }, nameOf(r))); });
      sel.value = p.id;
      var cb = h('input', { type: 'checkbox', id: 'cmaChk' + i, 'aria-label': X.labelOf(p.code) + ' の ' + X.roleLabel(p.role) + ' を登録する' });
      cb.checked = true;
      tb.appendChild(h('tr', null, [h('td', null, cb), h('td', { text: X.labelOf(p.code) }), h('td', { text: X.roleLabel(p.role) }), h('td', null, sel), h('td', { text: p.why })]));
    });
    $('cmaDo').disabled = !props.length;
    if (!props.length) X.setState('cmaState', 'ok', '空いている役はありません', 'どの係も、決まった役に人が入っています。入れ替えは構成図の「入れ替え」で行えます。');
    else X.setState('cmaState', '', '', '');
    var dlg = $('cmtAsgDlg');
    if (!dlg.open) { if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', ''); }
  }
  function doAssign() {
    if (M.busy) return;
    var picks = [], dup = {}, bad = '';
    Array.prototype.forEach.call($('cmaBody').querySelectorAll('tr'), function (tr) {
      var cb = tr.querySelector('input[type=checkbox]'), sel = tr.querySelector('select');
      if (!cb || !cb.checked || !sel || !txt(sel.value)) return;
      var code = sel.getAttribute('data-code'), key = code + '|' + sel.value;
      if (dup[key]) bad = '同じ係に同じ方が2回選ばれています。選び直してください。';
      dup[key] = true;
      picks.push({ code: code, role: sel.getAttribute('data-role'), id: txt(sel.value) });
    });
    if (bad) { X.setState('cmaState', 'warn', bad, ''); return; }
    if (!picks.length) { X.setState('cmaState', 'warn', '登録する案にチェックを入れてください', ''); return; }
    var lists = {}, changes = [];
    picks.forEach(function (p) {
      var row = X.byId(p.id); if (!row) return;
      var base = Object.prototype.hasOwnProperty.call(lists, p.id) ? { committeesJson: lists[p.id] } : row;
      lists[p.id] = X.withRole(base, p.code, p.role);
    });
    Object.keys(lists).forEach(function (id) { changes.push({ id: id, list: lists[id] }); });
    var why = X.saveMany(changes, picks.length + '件の役に、' + changes.length + '人を登録しました');
    if (typeof why === 'string' && why) { X.setState('cmaState', 'warn', '保存していません', why); return; }   /* 選び直した案を残す */
    $('cmtAsgDlg').close();
  }

  /* ── 入れ替え（構成図のカードの「入れ替え」） ── */
  var SW = null;
  function buildSwapDlg() {
    if ($('cmtSwapDlg')) return;
    var dlg = h('dialog', { id: 'cmtSwapDlg', cls: 'fdlg', 'aria-labelledby': 'cmsTtl' }, [
      h('div', { cls: 'fd-head' }, [h('h2', { id: 'cmsTtl', text: '入れ替え' }), h('button', { type: 'button', cls: 'btn', id: 'cmsClose', text: '閉じる' })]),
      h('p', { cls: 'muted', id: 'cmsNote' }),
      h('div', { id: 'cmsState', cls: 'state', role: 'status', hidden: true }),
      h('div', { cls: 'form' }, [fld('cmsPerson', '代わりに入る職員（在職中）', h('select', { id: 'cmsPerson' }), 's12')]),
      h('div', { cls: 'row' }, [h('button', { type: 'button', cls: 'btn pri', id: 'cmsDo', text: '入れ替える' })])
    ]);
    document.body.appendChild(dlg);
    $('cmsClose').addEventListener('click', function () { dlg.close(); });
    $('cmsDo').addEventListener('click', function () {
      var id = txt($('cmsPerson').value), nw = X.byId(id);
      if (!SW || !nw) { X.setState('cmsState', 'warn', '職員を選んでください', ''); return; }
      var old = X.byId(SW.id);
      if (!old) { dlg.close(); return; }
      var changes = [{ id: old.id, list: X.withRole(old, SW.code, '') }, { id: nw.id, list: X.withRole(nw, SW.code, SW.role) }];
      var msg = (txt(old.name) || 'この方') + ' を ' + (txt(nw.name) || 'この方') + ' に入れ替えました';
      var why = X.saveMany(changes, msg);
      if (typeof why === 'string' && why) { X.setState('cmsState', 'warn', '保存していません', why); return; }
      dlg.close();
    });
  }
  function swap(code, row) {
    if (!X || !row || !X.canEdit()) return;
    buildSwapDlg();
    var role = X.roleOf(row, code);
    SW = { code: code, id: txt(row.id), role: role };
    $('cmsNote').textContent = X.labelOf(code) + ' の ' + X.roleLabel(role) + '「' + (txt(row.name) || 'この方') + '」を、別の方に入れ替えます。';
    var sel = $('cmsPerson');
    X.clearNode(sel);
    sel.appendChild(h('option', { value: '' }, '— 選んでください'));
    activeRows().slice().sort(function (a, b) { return txt(a.kana || a.name).localeCompare(txt(b.kana || b.name), 'ja'); })
      .forEach(function (r) { if (!X.roleOf(r, code)) sel.appendChild(h('option', { value: r.id }, nameOf(r))); });
    X.setState('cmsState', '', '', '');
    var dlg = $('cmtSwapDlg');
    if (!dlg.open) { if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', ''); }
    sel.focus();
  }

  root.CmtMeet = {
    init: function (ctx) { X = ctx; },
    renderSum: function () { try { renderSum(); } catch (e) { note(e); } },
    renderOrg: function () { try { renderOrg(); } catch (e) { note(e); } },
    swap: function (code, row) { try { swap(code, row); } catch (e) { note(e); } },
    reset: function () { M.gen++; M.state = 'idle'; M.rows = []; M.err = ''; }
  };
})(typeof window !== 'undefined' ? window : this);
