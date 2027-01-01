/* anp-win.js — 「委員会・研修・訓練」の各回の窓（2026-12-26 新設・本人指示）
 * 1 開催の案内 → 2 資料の下書き → 3 出席と欠席 → 4 議事録の下書き → 5 決めたこと を1つの窓にまとめる。
 * ・年間の表では画面いっぱいに、期限の順の一覧では右の列に、同じ窓を出す（Anp.win.render が入れ物に描く）
 * ・委員会の回は、職員マスタの「会議と議事録」と同じ記録（cmt_meet_put）。委員は職員マスタの今の委員会の欄から出す
 * ・研修・訓練の回は anp_put。対象者は職員マスタの在籍者から出し、共通 DB には職員の番号だけを置く（氏名は画面と紙の中だけ）
 * ・下書きは決まった表から組むだけ（外部の AI へ送らない）。入れるのは議題・内容の骨組みまでで、話し合った事・決めた事は人が書く
 * ・「開催した」の記録は人が保存を押した時だけ。開いていない回を、開いた記録として自動で作らない
 * ・事故防止の資料は、押した時だけ事故報告書の表から数に要る列を読む（氏名・本文の列は読まない。再発防止策の文と担当は読んだ直後に捨てる）
 * ・欠席した方の「後から受けた記録」は、資料と確かめの問い（3問）に全部合った時だけ残す */
(function (root) {
  'use strict';
  var X = root.Anp, A = X.A, C = X.C, S = X.S, h = X.h, txt = X.txt;
  var W = null;                                                        /* 開いている回の下書き（保存するまで画面の中だけ） */
  var ACC_SEL = 'id,resident_id,occurred_on,report_kind,report_no,submit_date,prev_id,updated_at,cancelled_at,kind:data->kind,place:data->place,careLevel:data->careLevel,occurHour:data->occurHour,sent:data->sent,sentOn:data->sentOn,measures:data->measures,severity:data->severity,consult:data->consult,diag:data->diag,deathDate:data->deathDate';
  var ACC_CMT = { accident: 1, safety: 1 };
  var CONFLICT = 'ほかの端末がこの記録を先に保存しています';

  function memberKey(m) { return m.id || ('n:' + m.name); }
  function splitNames(v) { return txt(v).split(/[・、,\n]/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function prevHeld(w) {
    var ref = (w.d.date || w.slot.from), best = null;
    if (w.isCmt) X.meetsOf(w.it.cmt).forEach(function (m) { if (m.status === 'held' && m.id !== w.id && m.date < ref && (!best || m.date > best.date)) best = m; });
    else S.recs.forEach(function (r) { if (r.item === w.it.code && r.kind === 'held' && r.id !== w.id && !r.body.solo && r.date < ref && (!best || r.date > best.date)) best = r; });
    return best;
  }
  function missedOf(w) {
    if (!w.isCmt) return [];
    return X.rowsFor(w.site).filter(function (r) { return r.it.code === w.it.code; }).reduce(function (a, r) {
      return a.concat(r.slots.filter(function (s) { return s.state === 'over' && s.from !== w.slot.from; }).map(function (s) { return { label: A.jpYm(s.from.slice(0, 7)) + '〜' + A.jpYm(s.to.slice(0, 7)) }; }));
    }, []);
  }
  function loadMembers(w, keep) {
    var pick = {}, list, prev = keep ? w.pick : null;
    if (w.isCmt) {
      list = X.cmtMembers(w.it.cmt);
      var b = w.orig ? w.orig.body : {}, abs = splitNames(b.absent), known = {};
      (b.attendees || []).forEach(function (a) {
        var k = memberKey(a);
        if (!list.some(function (m) { return memberKey(m) === k; })) list.push({ id: a.id, name: a.name, role: a.role });   /* 当時の出席者（今は委員でない方）も残す */
        pick[k] = w.orig.status === 'held' ? 'att' : '';
      });
      list.forEach(function (m) { known[m.name] = 1; if (abs.indexOf(m.name) >= 0) pick[memberKey(m)] = 'abs'; });
      w.absExtra = abs.filter(function (n) { return !known[n]; });
    } else {
      var ob = w.orig ? w.orig.body : {}, date = A.isDate(w.d.date) && w.d.date <= S.today ? w.d.date : S.today;
      var saved = !!(w.orig && w.orig.kind === 'held' && Array.isArray(ob.tg) && ob.tg.length);   /* 対象者を保存してある回は、その時の対象者のまま */
      var ids = saved ? ob.tg.slice() : A.targets(S.staff, w.d.sites, date, X.exemptOf(w.it.code));
      (ob.att || []).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
      list = ids.map(function (id) { return { id: id, name: X.nameOf(id), role: '' }; });
      list.sort(function (a, b) { var ka = (S.byId[a.id] || {}).kana || a.name, kb = (S.byId[b.id] || {}).kana || b.name; return ka < kb ? -1 : (ka > kb ? 1 : 0); });
      (ob.att || []).forEach(function (id) { pick[id] = 'att'; });
      if (saved) list.forEach(function (m) { if (!pick[m.id]) pick[m.id] = 'abs'; });
      if (prev) list.forEach(function (m) { if (prev[m.id]) pick[m.id] = prev[m.id]; });   /* 日付・事業所を変えて数え直した時は、選んだ出欠を引き継ぐ */
    }
    w.members = list; w.pick = pick;
  }

  function open(o) {
    var it = o.it, isCmt = !!it.cmt, slot = o.slot, rec = o.rec || (slot.held && slot.held[0]) || slot.plan || null;
    var w = { key: o.key, site: o.site, it: it, slot: slot, isCmt: isCmt, orig: rec, id: rec ? rec.id : (isCmt ? C.newId() : A.newId()), rev: rec ? rec.rev : 0,
      isNew: !rec, dirty: false, busy: false, msg: null, acc: null, d: {}, members: [], pick: {}, absExtra: [] };
    var b = rec ? rec.body : {};
    w.held = !!rec && (isCmt ? rec.status === 'held' : rec.kind === 'held');
    w.d = { date: rec ? rec.date : '', time: txt(b.time), place: txt(b.place), lead: txt(b.lead), writer: txt(b.writer), others: txt(b.others), discuss: txt(b.discuss), decide: txt(b.decide) };
    if (isCmt) {
      w.d.agenda = txt(b.agenda); w.d.notify = txt(b.notify); w.d.carry = txt(b.carry); w.d.nextDate = txt(b.nextDate);
    } else {
      w.d.sites = Array.isArray(b.sites) && b.sites.length ? b.sites.slice() : [o.site];
      w.d.content = txt(b.content); w.d.mat = txt(b.mat);
      w.d.quiz = (b.quiz && b.quiz.length ? b.quiz : (rec ? [] : A.quizDraft(it.code))).map(function (q) { return [q[0], q[1]]; });
      while (w.d.quiz.length < A.QUIZ_N) w.d.quiz.push(['', 1]);
      if (!rec) w.d.content = A.contentDraft(it.code);
    }
    W = w; S.win = w;
    if (!rec && isCmt) w.d.agenda = C.agendaText({ code: it.cmt, date: '', prev: prevHeld(w), missed: missedOf(w) });
    loadMembers(w);
  }
  function close() { W = null; S.win = null; }
  function touch() { if (W) { W.dirty = true; W.edits = (W.edits || 0) + 1; } }
  function canLeave() {
    if (!W || !W.dirty) { return Promise.resolve(true); }
    return X.confirm('保存していない入力があります。捨てて移りますか？').then(function (yes) { if (yes && W) W.dirty = false; return yes; });
  }

  /* ── 画面の今の入力を、保存する形にまとめる ── */
  function collect(asHeld) {
    var w = W, d = w.d, att = w.members.filter(function (m) { return w.pick[memberKey(m)] === 'att'; }), abs = w.members.filter(function (m) { return w.pick[memberKey(m)] === 'abs'; });
    if (w.isCmt) {
      var body = { time: d.time, place: d.place, others: d.others, agenda: d.agenda, writer: d.writer };
      if (asHeld) {
        body.attendees = att.map(function (m) { return { id: m.id, name: m.name, role: m.role }; });
        body.absent = abs.map(function (m) { return m.name; }).concat(w.absExtra).join('・');
        body.discuss = d.discuss; body.decide = d.decide; body.notify = d.notify; body.carry = d.carry; body.nextDate = d.nextDate;
      } else body.attendees = w.members.filter(function (m) { return w.pick[memberKey(m)] !== 'abs'; }).map(function (m) { return { id: m.id, name: m.name, role: m.role }; });
      return { id: w.id, code: w.it.cmt, status: asHeld ? 'held' : 'plan', date: d.date, rev: w.rev, body: C.normBody(body) };
    }
    var ob = w.orig ? w.orig.body : {};
    var bd = { sites: d.sites, time: d.time, place: d.place, lead: d.lead, content: d.content, mat: d.mat, writer: d.writer, quiz: d.quiz.filter(function (q) { return txt(q[0]).trim(); }) };
    if (asHeld) {
      bd.tg = w.members.map(function (m) { return m.id; }); bd.att = att.map(function (m) { return m.id; });
      bd.others = d.others; bd.discuss = d.discuss; bd.decide = d.decide;
      if (ob.late) bd.late = ob.late.filter(function (x) { return bd.att.indexOf(x.id) < 0; });
    }
    return { id: w.id, kind: asHeld ? 'held' : 'plan', item: w.it.code, date: d.date, rev: w.rev, body: A.normBody(bd) };
  }
  function say(cls, text) { if (!W) return; W.msg = text ? { cls: cls, text: text } : null; var m = X.$('anp-win-msg'); if (m) { m.className = 'msg ' + cls; m.textContent = text || ''; } }
  function save(asHeld) {
    var w = W;
    if (!w || w.busy) return;
    var rec = collect(asHeld);
    var why = w.isCmt ? C.checkMeet({ status: rec.status, date: rec.date, body: rec.body, today: S.today }) : A.checkRec({ kind: rec.kind, date: rec.date, today: S.today, body: rec.body });
    if (why) { say('warn', why); return; }
    var mark = w.edits || 0;
    var go = function () {
      w.busy = true; say('', '保存しています…');
      var p = w.isCmt ? X.putMeet(rec, false) : X.putAnp(rec, false);
      return p.then(function (r) {
        w.busy = false;
        if (W !== w) return;
        if (!r.ok) { say('err', r.why); if (r.conflict) X.setMsg('warn', CONFLICT + '。「読み直す」を押してください。'); return; }
        var typed = (w.edits || 0) !== mark;                             /* 保存の通信の間に打った入力は、まだ保存していない */
        w.orig = r.rec; w.rev = r.rec.rev; w.isNew = false; w.dirty = typed; w.held = asHeld;
        var extra = '';
        var next = Promise.resolve();
        if (w.isCmt && asHeld && rec.body.nextDate && rec.body.nextDate > S.today &&
          !X.meetsOf(rec.code).some(function (m) { return m.status === 'plan' && m.date === rec.body.nextDate; })) {
          next = X.putMeet({ id: C.newId(), code: rec.code, status: 'plan', date: rec.body.nextDate, rev: 0,
            body: { agenda: C.agendaText({ code: rec.code, date: rec.body.nextDate, prev: r.rec, missed: [] }), place: txt(rec.body.place),
              attendees: X.cmtMembers(rec.code).map(function (m) { return { id: m.id, name: m.name, role: m.role }; }) } }, false)
            .then(function (r2) { extra = r2.ok ? '次回（' + A.jp(rec.body.nextDate) + '）の予定も、議題の案つきで作りました。' : '次回の予定は作れませんでした。'; });
        }
        return next.then(function () {
          if (W !== w) return;
          w.msg = { cls: typed ? 'warn' : 'ok', text: (asHeld ? '開催した記録を保存しました。' : '予定を保存しました。') + extra + (typed ? '保存の間に入れた分は、まだ保存していません。もう一度保存してください。' : '') };
          if (!typed) loadMembers(w);
          X.render();
        });
      });
    };
    if (!asHeld && w.held) {                                             /* 開催した記録を予定に戻す時は、中身に関わらず必ず確かめる（出欠・後から受けた記録が外れるため） */
      w.busy = true;
      X.confirm('「開催した」の記録を予定に戻すと、出欠・後から受けた記録・話し合った事・決めた事はこの記録から外れます。よろしいですか？').then(function (yes) {
        w.busy = false;
        if (yes && W === w) go();
      });
    } else go();
  }
  function remove() {
    var w = W;
    if (!w || w.isNew || w.busy) return;
    if (X.filesOf(w.id).length) { say('warn', 'この回に付けたファイルが残っています。先にファイルを消してから、取り消してください。'); return; }
    X.confirm('この回の記録を取り消します。一覧から見えなくなります（保存の履歴は残ります）。よろしいですか？').then(function (yes) {
      if (!yes || W !== w) return;
      w.busy = true;
      (w.isCmt ? X.putMeet(w.orig, true) : X.putAnp(w.orig, true)).then(function (r) {
        w.busy = false;
        if (!r.ok) { say('err', r.why); return; }
        close(); X.setMsg('ok', '記録を取り消しました。'); X.render();
      });
    });
  }
  function printRec() {
    var w = W, rec = collect(w.held);
    X.printHtml(function () {
      if (w.isCmt) return C.sheet(rec, { label: w.it.label, alias: w.it.alias, facility: X.facilityName(), printedOn: S.today, roleLabel: X.roleLabel });
      var full = { id: rec.id, kind: rec.kind, item: rec.item, date: rec.date, body: rec.body };
      return A.recSheet({ it: w.it, rec: full, att: A.attendance(full, S.staff, X.exemptOf(w.it.code)), nameOf: X.nameOf, files: X.filesOf(w.id).map(function (f) { return f.name; }),
        facility: X.facilityName(), printedOn: S.today, siteText: (rec.body.sites || [w.site]).map(X.siteLabel).join('・') });
    });
  }

  /* ── 事故報告書の件数（押した時だけ読む。氏名・本文は読まない） ── */
  function loadAcc() {
    var w = W, AC = root.AccidentReportCalc;
    if (!w || !AC || (w.acc && w.acc.state === 'loading')) return;
    w.acc = { state: 'loading' }; X.render();
    var rows = [], page = function (from) {
      return Promise.resolve().then(function () { return X.db().from('acc_reports').select(ACC_SEL).order('occurred_on', { ascending: false, nullsFirst: false }).order('id', { ascending: true }).range(from, from + 999); })
        .then(function (r) {
          if (r && r.error) throw r.error;
          var d = (r && r.data) || [];
          /* 再発防止策は、期限と実施の日付を数えるためだけに読む。文と担当は読んだ直後に印（'1'）へ置き換えて持たない */
          d.forEach(function (row) {
            if (!Array.isArray(row.measures)) return;
            row.measures = row.measures.map(function (m) {
              var o = {};
              if (m && typeof m === 'object' && !Array.isArray(m)) Object.keys(m).forEach(function (k) { var v = m[k]; o[k] = (typeof v === 'string' && !A.isDate(v)) ? (v ? '1' : '') : v; });
              return o;
            });
          });
          rows = rows.concat(d);
          return (d.length === 1000 && rows.length < 5000) ? page(from + 1000) : null;
        });
    };
    page(0).then(function () {
      if (W !== w) return;
      var to = (w.slot.to < S.today ? w.slot.to : S.today).slice(0, 7), from = w.slot.from.slice(0, 7);
      if (to < from) { from = A.addMonthsYm(from, -(w.it.months || 1)); to = A.addMonthsYm(w.slot.from.slice(0, 7), -1); }   /* 期間がまだ始まっていない時は、前の期間を数える */
      var ps = AC.periodStats(AC.chainsOf(rows, S.today), from, to, { cap: 0, today: S.today, hy: { state: 'ng' } });
      w.acc = { state: 'ok', text: A.accidentLines(ps) || '（この期間の事故報告書はありません）' };
      X.render();
    })['catch'](function (e) { X.note('事故の件数', e); if (W === w) { w.acc = { state: 'err' }; X.render(); } });
  }
  function copyText(text, btn) {
    var done = function (ok) { var t = btn.textContent; btn.textContent = ok ? '写しました' : '写せませんでした'; setTimeout(function () { btn.textContent = t; }, 1600); };
    try { root.navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); }); } catch (e) { done(false); }
  }

  /* ── 部品 ── */
  function field(label, el, grow) { return h('label', { class: 'f', style: grow ? 'flex:1 1 12rem' : null }, [label, el]); }
  function input(key, type, ph, onChange) {
    return h('input', { type: type || 'text', value: W.d[key], placeholder: ph || null, oninput: function (e) { W.d[key] = e.target.value; touch(); if (onChange) onChange(); } });
  }
  function area(key, ph, cls) {
    return h('textarea', { class: cls || '', placeholder: ph || null, oninput: function (e) { W.d[key] = e.target.value; touch(); } }, W.d[key]);
  }
  function sec(no, title, src, ops, body, flush) {
    return h('section', { class: 'sec' }, [h('header', null, [h('h3', null, no + ' ' + title), src ? h('span', { class: 'src' }, src) : null, ops && ops.length ? h('span', { class: 'ops' }, ops) : null]),
      h('div', { class: 'bd' + (flush ? ' flush' : '') }, body)]);
  }
  function noticeText() {
    var w = W, d = w.d, n = w.members.filter(function (m) { return w.pick[memberKey(m)] !== 'abs'; }).length;
    var target = w.isCmt ? w.members.map(function (m) { return m.name; }).join('・') : (d.sites.map(X.siteLabel).join('・') + 'の職員（' + n + '名）');
    return A.notice({ type: w.it.type, label: w.it.label, date: d.date, time: d.time, place: d.place, lead: d.lead, content: w.isCmt ? d.agenda : d.content, targetText: target });
  }
  function attTable() {
    var w = W, rows = w.members.map(function (m) {
      var k = memberKey(m), cur = w.pick[k] || '';
      var btn = function (v, label) {
        return h('button', { type: 'button', 'aria-pressed': cur === v ? 'true' : 'false', 'aria-label': m.name + ' ' + label, onclick: function () { w.pick[k] = (w.pick[k] === v ? '' : v); touch(); X.render(); } }, label);
      };
      return h('tr', null, [h('th', { class: 'l', scope: 'row' }, m.name), h('td', { class: 'l sub' }, w.isCmt ? X.roleLabel(m.role) : ((S.byId[m.id] || {}).jobTitle || '')),
        h('td', null, h('span', { class: 'pick' }, [btn('att', '出席'), btn('abs', '欠席')]))]);
    });
    if (!rows.length) rows.push(h('tr', null, h('td', { colspan: 3, class: 'l sub' }, w.isCmt ? '職員マスタの委員会の欄に、この委員会の委員がまだいません。職員マスタで委員を入れると、ここに並びます。' : (S.staffState ? '職員の名簿を読めないため、対象者を出せません。' : 'この事業所に、対象の職員がいません。'))));
    return h('table', { class: 't', 'aria-label': '出席と欠席' }, [h('colgroup', null, [h('col'), h('col', { style: 'width:8rem' }), h('col', { style: 'width:9rem' })]), h('tbody', null, rows)]);
  }
  function lateBox() {
    var w = W;
    if (w.isCmt || w.it.type !== 't' || !w.orig || w.orig.kind !== 'held') return null;
    var a = A.attendance(w.orig, S.staff, X.exemptOf(w.it.code)), due = A.addDays(w.orig.date, X.lateDays());
    if (!a.absent.length && !a.late.length) return null;
    var rows = a.late.map(function (x) { return h('tr', null, [h('th', { class: 'l', scope: 'row' }, X.nameOf(x.id)), h('td', { class: 'l num' }, [X.icon('ok'), A.md(x.on) + ' に後から受けた']), h('td')]); })
      .concat(a.absent.filter(function (id) { return !!S.byId[id]; }).map(function (id) {
        return h('tr', { class: due < S.today ? 'late' : '' }, [h('th', { class: 'l', scope: 'row' }, X.nameOf(id)), h('td', { class: 'l num' }, 'まだ（期限 ' + A.md(due) + '）'),
          h('td', null, h('button', { type: 'button', class: 'tdbtn', onclick: function () { openLate(w.orig, id); } }, '資料と問いで受ける'))]);
      }));
    return sec('', '欠席した方（後から受けた記録）', '期限は開いた日から' + X.lateDays() + '日', null,
      h('table', { class: 't' }, [h('colgroup', null, [h('col'), h('col', { style: 'width:12rem' }), h('col', { style: 'width:10rem' })]), h('tbody', null, rows)]), true);
  }

  /* ── 窓を描く ── box: 入れ物。opt.wide: 画面いっぱい（年間の表から開いた時） */
  function render(box, opt) {
    var w = W;
    if (!w) return;
    var d = w.d, it = w.it, prev = prevHeld(w), canSave = !S.noDb && (w.isCmt ? S.meetsOk : true);
    var nAtt = w.members.filter(function (m) { return w.pick[memberKey(m)] === 'att'; }).length;
    var steps = [['開催の案内', A.isDate(d.date)], ['資料の下書き', !!txt(w.isCmt ? d.agenda : d.content).trim()], ['出席と欠席', nAtt > 0], ['議事録の下書き', !!txt(d.discuss).trim()], ['決めたこと', !!txt(d.decide).trim()]];
    var stateText = w.held ? A.jp(w.orig.date) + ' に開いた' : (w.slot.state === 'over' ? '期限（' + A.md(w.slot.due) + '）を過ぎて開いていない' : '期限 ' + A.md(w.slot.due));
    box.appendChild(h('div', { class: 'crumb' }, [
      opt.wide ? h('button', { type: 'button', class: 'btn ghost', onclick: function () { X.go(close); } }, '← 年間の表へ') : null,
      h('h2', { id: 'anp-win-h' }, (it.alias && it.alias !== it.label ? it.alias + '（' + it.label + '）' : it.label)),
      h('span', null, A.TYPE_LABEL[it.type] + '・' + X.siteLabel(w.site) + '・' + A.jpYm(w.slot.from.slice(0, 7)) + '〜' + A.jpYm(w.slot.to.slice(0, 7)) + ' の回'),
      h('span', { class: w.slot.state === 'over' && !w.held ? 'msg err' : '' }, stateText),
      h('span', { class: 'ops' }, [
        h('button', { type: 'button', class: 'btn ghost', onclick: printRec }, '刷る（A4）'),
        w.isNew ? null : h('button', { type: 'button', class: 'btn ghost dg', onclick: remove }, '取り消す'),
        h('button', { type: 'button', class: 'btn', disabled: !canSave, onclick: function () { save(false); } }, '予定として保存'),
        h('button', { type: 'button', class: 'btn pri', disabled: !canSave, onclick: function () { save(true); } }, '開催した記録として保存')])]));
    box.appendChild(h('ol', { class: 'steps', 'aria-label': 'この回の進み' }, steps.map(function (s, i) { return h('li', { class: s[1] ? 'ok' : '' }, [h('span', { class: 'n' }, i + 1), s[0]]); })));
    box.appendChild(h('p', { class: 'msg ' + (w.msg ? w.msg.cls : ''), id: 'anp-win-msg', role: 'status' }, w.msg ? w.msg.text : ''));

    /* 1 開催の案内 */
    var draft = h('div', { class: 'draft', id: 'anp-notice' }, noticeText());
    var redraft = function () { draft.textContent = noticeText(); };
    var s1 = sec('1', '開催の案内', '下の文は、入れた日付・場所から組みます', [h('button', { type: 'button', class: 'btn', onclick: function (e) { copyText(noticeText(), e.currentTarget); } }, '文を写す')], [
      h('div', { class: 'frow' }, [
        field('日付', h('input', { type: 'date', value: d.date, oninput: function (e) { d.date = e.target.value; touch(); redraft(); },
          onchange: function () { if (!w.isCmt && !w.held) { loadMembers(w, true); X.render(); } } })),   /* 開く前の回は、日付を変えたらその日の在籍者で対象者を数え直す */ field('時間', input('time', 'text', '例 14:00〜14:30', redraft)),
        field('場所', input('place', 'text', '例 会議室', redraft), true),
        w.isCmt ? null : field('講師・進行', input('lead', 'text', '', redraft), true)]),
      w.isCmt ? null : (X.sites().length > 1 ? h('div', { class: 'frow' }, [h('span', { class: 'sub' }, '行う事業所')].concat(X.sites().map(function (s) {
        return h('label', { class: 'chk' }, [h('input', { type: 'checkbox', checked: d.sites.indexOf(s) >= 0, onchange: function (e) {
          d.sites = X.sites().filter(function (x) { return x === s ? e.target.checked : d.sites.indexOf(x) >= 0; });
          if (!d.sites.length) d.sites = [w.site];
          touch(); if (!w.held) loadMembers(w, true); X.render();
        } }), X.siteLabel(s)]);
      }))) : null),
      draft]);

    /* 2 資料の下書き */
    var kids2 = [];
    if (w.isCmt) {
      kids2.push(field('議題（案を入れてあります。直せます）', area('agenda', '', 'tall')));
      if (ACC_CMT[it.cmt]) {
        kids2.push(h('div', { class: 'frow' }, [h('button', { type: 'button', class: 'btn', onclick: loadAcc, disabled: !!(w.acc && w.acc.state === 'loading') }, '事故報告書の件数を読む'),
          h('span', { class: 'sub' }, 'この回の期間の件数だけを数えます（氏名・本文は読みません）')]));
        if (w.acc && w.acc.state === 'ok') kids2.push(h('div', { class: 'draft' }, w.acc.text), h('div', { class: 'frow' }, h('button', { type: 'button', class: 'btn ghost', onclick: function (e) { copyText(w.acc.text, e.currentTarget); } }, '件数の文を写す')));
        if (w.acc && w.acc.state === 'loading') kids2.push(h('p', { class: 'sub' }, '読んでいます…'));
        if (w.acc && w.acc.state === 'err') kids2.push(h('p', { class: 'msg err' }, '事故報告書を読めませんでした。'));
      }
    } else {
      kids2.push(field((it.type === 'd' ? '訓練の内容' : (it.type === 'c' ? '議題・報告する事' : '研修の内容')) + '（骨組みを入れてあります。直せます）', area('content', '', 'tall')));
      kids2.push(field(it.type === 't' ? '資料の文（欠席した方が後から読む文。配る資料は下にファイルで付けられます）' : '資料の文（配る資料は下にファイルで付けられます）', area('mat', it.type === 't' ? '例：研修で使った資料の要点を、ここに書くか貼ります' : '')));
    }
    var pl = prev ? A.prevLines({ date: prev.date, decide: prev.body.decide, carry: prev.body.carry }) : '';
    kids2.push(h('h2', { class: 'h' }, '前回の記録から'));
    kids2.push(pl ? h('div', { class: 'draft' }, pl) : h('p', { class: 'sub' }, prev ? '前回（' + A.jp(prev.date) + '）の記録に、決めた事の記入がありません。' : 'この項目の、前に開いた記録はまだありません。'));
    kids2.push(h('h2', { class: 'h' }, '指針・マニュアル（この項目でいつも使う資料）'));
    kids2.push(X.fileBox('doc_' + it.code, true, null, 'まだ付けていません。指針の PDF や Word を付けておくと、毎回ここから開けます。'));
    kids2.push(h('h2', { class: 'h' }, 'この回の資料・記録のファイル'));
    kids2.push(X.fileBox(w.id, !w.isNew, null, 'この回に付けたファイルはありません'));
    var s2 = sec('2', '資料の下書き', it.clause ? '根拠 ' + it.clause : '', null, kids2);

    /* 3 出席と欠席 */
    var s3 = sec('3', '出席と欠席', w.isCmt ? '委員は、職員マスタの今の委員会の欄から' : '対象は、職員マスタの在籍者から（' + w.members.length + '名）', [
      w.isCmt && it.cmt ? h('a', { class: 'btn ghost', href: 'staff-master.html?scr=cmt&cmt=' + encodeURIComponent(it.cmt), target: '_blank', rel: 'noopener' }, '職員マスタの委員会を開く（新しいタブ）') : null,
      h('button', { type: 'button', class: 'btn ghost', onclick: function () { w.members.forEach(function (m) { w.pick[memberKey(m)] = 'att'; }); touch(); X.render(); } }, '全員を出席にする')],
      [attTable(), h('div', { class: 'bd' }, field('そのほかの出席者（外部の方など）', input('others', 'text', '')))], true);

    /* 4 議事録の下書き・5 決めたこと */
    var s4 = sec('4', '議事録の下書き', '議題までは下書き。話し合った事は、開いた後に人が書きます', null, [
      w.isCmt ? h('div', { class: 'draft' }, d.agenda || '（議題は 2 で入れます）') : null,
      field(w.isCmt ? '話し合った事' : (it.type === 'd' ? '行った事・気づき' : '行った事・出た意見'), area('discuss', '開いた後に、実際に話し合った事・行った事を書きます', 'tall'))]);
    var s5 = sec('5', '決めたこと', '', null, [
      field(w.isCmt ? '決まった事' : '決めた事・次に生かす事', area('decide', '開いた後に、実際に決めた事を書きます')),
      w.isCmt ? field('職員への周知', area('notify', '例：申し送りで伝える・掲示する')) : null,
      w.isCmt ? field('次回への持ち越し', area('carry', '')) : null,
      h('div', { class: 'frow' }, [w.isCmt ? field('次回の予定日', input('nextDate', 'date')) : null, field('記録した人', input('writer', 'text', ''))])]);

    var quizSec = null;
    if (!w.isCmt && it.type === 't') {
      quizSec = sec('', '確かめの問い（3問・欠席した方が後から受ける時に使います）', '○か×で答える問い', null, h('ol', { class: 'quiz' }, d.quiz.map(function (q, i) {
        return h('li', null, [h('input', { type: 'text', value: q[0], 'aria-label': '問い ' + (i + 1), placeholder: '問い ' + (i + 1), oninput: function (e) { q[0] = e.target.value; touch(); } }),
          h('span', { class: 'pick' }, [['○', 1], ['×', 0]].map(function (o) {
            return h('button', { type: 'button', 'aria-pressed': q[1] === o[1] ? 'true' : 'false', 'aria-label': '問い ' + (i + 1) + ' の答えは ' + o[0], onclick: function () { q[1] = o[1]; touch(); X.render(); } }, o[0]);
          }))]);
      })));
    }
    /* 幅の広い時は左に 1・3・4・5、右に 2 と問い。1列の時（一覧の右の列・狭い画面）は 1〜5 の順に並べる */
    var lb = lateBox();
    if (opt.wide && !(window.matchMedia && window.matchMedia('(max-width: 899px)').matches)) box.appendChild(h('div', { class: 'cols' }, [h('div', null, [s1, s3, s4, s5]), h('div', null, [s2, quizSec, lb])]));
    else box.appendChild(h('div', { class: 'cols one' }, h('div', null, [s1, s2, s3, s4, s5, quizSec, lb])));
  }

  /* ── 後から受けた記録（資料と確かめの問い 3問） ── rec: 開いた研修の記録 / null（1人で受ける時は item を渡す） */
  function openLate(rec, id, item) {
    var dlg = X.$('anp-dlg'), it = X.itemOf(rec ? rec.item : item) || { label: '', code: rec ? rec.item : item, type: 't' };
    var b = rec ? rec.body : {}, quiz = (b.quiz && b.quiz.length >= 1) ? b.quiz : A.quizDraft(it.code), ans = [], on = S.today;
    var mat = txt(b.mat) || txt(b.content) || A.contentDraft(it.code), msg = h('p', { class: 'msg', role: 'status' });
    X.clear(dlg);
    var done = function () { try { dlg.close(); } catch (e) { dlg.removeAttribute('open'); } X.clear(dlg); };
    var qs = h('ol', { class: 'quiz' });
    var paintQ = function () {
      X.clear(qs);
      quiz.forEach(function (q, i) {
        qs.appendChild(h('li', null, [h('span', null, (i + 1) + '. ' + q[0]), h('span', { class: 'pick' }, [['○', 1], ['×', 0]].map(function (o) {
          return h('button', { type: 'button', 'aria-pressed': ans[i] === o[1] ? 'true' : 'false', 'aria-label': '問い ' + (i + 1) + ' に ' + o[0], onclick: function () { ans[i] = o[1]; paintQ(); } }, o[0]);
        }))]));
      });
    };
    paintQ();
    var files = X.filesOf(rec ? rec.id : '').concat(X.filesOf('doc_' + it.code));
    var dateIn = h('input', { type: 'date', value: on, max: S.today, oninput: function (e) { on = e.target.value; } });
    var saveBtn = h('button', { type: 'button', class: 'btn pri', onclick: function () {
      if (quiz.length < A.QUIZ_N) { msg.className = 'msg warn'; msg.textContent = '確かめの問いが3問そろっていません。回の窓で問いを入れてから、もう一度お願いします。'; return; }
      if (!A.isDate(on) || on > S.today || (rec && on < rec.date)) { msg.className = 'msg warn'; msg.textContent = '受けた日は、研修を開いた日から今日までの日付で入れてください。'; return; }
      var g = A.gradeQuiz(quiz, ans);
      if (!g.ok) { msg.className = 'msg warn'; msg.textContent = '合っていない問いがあります（' + g.wrong.map(function (i) { return i + 1; }).join('・') + '問目）。資料を読み直して、もう一度答えてください。'; return; }
      saveBtn.disabled = true;
      var put = rec ? { id: rec.id, kind: rec.kind, item: rec.item, date: rec.date, rev: rec.rev, body: A.withLate(rec.body, id, on) }
        : { id: A.newId(), kind: 'held', item: it.code, date: on, rev: 0, body: { solo: 1, att: [id], tg: [id], content: mat, quiz: quiz, how: '資料と確かめの問い' } };
      X.putAnp(put, false).then(function (r) {
        saveBtn.disabled = false;
        if (!r.ok) { msg.className = 'msg err'; msg.textContent = r.why; return; }
        done();
        if (W && rec && W.id === rec.id) { W.orig = r.rec; W.rev = r.rec.rev; }
        X.setMsg('ok', X.nameOf(id) + ' さんの受けた記録を残しました。'); X.render();
      });
    } }, '全部合ったら、受けた記録を残す');
    dlg.appendChild(h('header', null, h('h2', { id: 'anp-dlg-h' }, X.nameOf(id) + ' さん：' + it.label + (rec ? '（' + A.jp(rec.date) + ' の回を後から受ける）' : '（1人で受ける）'))));
    dlg.appendChild(h('div', { class: 'bd' }, [
      h('h2', { class: 'h' }, '1 資料を読む'), h('div', { class: 'draft' }, mat || '（資料の文がまだありません。回の窓の「資料の文」に入れてください）'),
      files.length ? h('ul', { class: 'li' }, files.map(function (f) { return h('li', null, '添付：' + f.name + '（回の窓から開けます）'); })) : null,
      h('h2', { class: 'h' }, '2 確かめの問いに答える（○か×）'), quiz.length ? qs : h('p', { class: 'sub' }, '問いがまだありません。'),
      h('h2', { class: 'h' }, '3 受けた日'), h('label', { class: 'f' }, ['受けた日', dateIn]), msg]));
    dlg.appendChild(h('footer', null, [h('button', { type: 'button', class: 'btn', onclick: done }, 'やめる'), saveBtn]));
    try { dlg.showModal(); } catch (e) { dlg.setAttribute('open', ''); }
  }

  /* 「読み直す」の後に呼ぶ。開いている窓を、読み直した記録に合わせる（版が古いままだと、何度保存しても断られるため） */
  function refresh() {
    var w = W;
    if (!w || w.isNew) return;
    var list = w.isCmt ? X.meetsOf(w.it.cmt) : S.recs, fresh = null;
    list.forEach(function (r) { if (r.id === w.id) fresh = r; });
    if (!fresh) {
      if (!w.dirty) { close(); X.setMsg('warn', '開いていた回の記録は、ほかの端末で取り消されていました。'); }
      else w.msg = { cls: 'warn', text: 'この記録は、ほかの端末で取り消されています。入力はそのまま残していますが、保存はできません。' };
      return;
    }
    if (fresh.rev === w.rev) return;
    if (!w.dirty) {
      open({ site: w.site, it: w.it, slot: w.slot, rec: fresh, key: w.key });
      W.msg = { cls: '', text: 'ほかの端末で保存された内容を読み込みました。' };
    } else {
      w.orig = fresh; w.rev = fresh.rev;
      w.msg = { cls: 'warn', text: 'ほかの端末がこの記録を先に保存していました。入力はそのまま残しています。このまま保存すると、この画面の内容で書き換えます。' };
    }
  }

  X.win = { open: open, close: close, render: render, canLeave: canLeave, dirty: function () { return !!(W && W.dirty); }, openLate: openLate, refresh: refresh };
})(window);
