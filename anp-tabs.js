/* anp-tabs.js — 「委員会・研修・訓練」の、年間計画のほかの3つのタブ（2026-12-26 新設・本人指示）
 * ・研修の受講: 職員マスタの在籍者ごとに、研修を受けた日を並べる。「まだ」を押すと資料と確かめの問い（3問）で後から受けた記録を残せる。
 *   新しく入った方には、要る研修を入職日からの期限つきで並べる
 * ・過去の記録: 紙や Word で残っている記録を、日付・種類・添付だけで後から入れる（中身は書き起こさない）。
 *   表計算から貼ってまとめて入れる口は、貼った行を一覧で見せ、人が確かめて✔︎を付けた行だけを入れる（貼った文字はメモリだけ・自動では入れない）
 * ・ひな形と回数: 事業所ごとの回数と予定の月・年度の始まり・期限の日数・事業所で足す研修と訓練を画面から直す。一次資料の URL と確かめた日を出す。
 *   見張りを始める日は、決める前と後の「未開催・未受講」の数を並べて出す（数えるだけ・保存するまで変わらない）
 * 氏名は画面と紙の中だけ。共通 DB には職員の番号だけを置く。外部の AI へは送らない */
(function (root) {
  'use strict';
  var X = root.Anp, A = X.A, C = X.C, S = X.S, h = X.h, txt = X.txt;
  var PAPER = A.PAPER;
  var T = { pastSel: '', pastDraft: { item: '', date: '', note: '' }, extra: { type: 't', label: '' }, g: null, paste: { text: '', res: null, site: '', on: {}, busy: false, note: null } };

  function kanaSort(a, b) { var ka = a.kana || a.name, kb = b.kana || b.name; return ka < kb ? -1 : (ka > kb ? 1 : 0); }
  function closeDlg() { var d = X.$('anp-dlg'); try { d.close(); } catch (e) { d.removeAttribute('open'); } X.clear(d); }
  function showDlg(title, body, foot) {
    var d = X.$('anp-dlg');
    X.clear(d);
    d.appendChild(h('header', null, h('h2', { id: 'anp-dlg-h' }, title)));
    d.appendChild(h('div', { class: 'bd' }, body));
    d.appendChild(h('footer', null, foot));
    try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
  }
  function saved(r, okText) { if (r.ok) X.setMsg('ok', okText); else X.setMsg(r.conflict ? 'warn' : 'err', r.why); X.render(); }

  /* ── 研修の受講 ── */
  function trainItems(site) { return A.itemsFor(site, { sec: S.sec, cfg: S.cfg, cmtDefs: [], cmtMonths: null }).filter(function (it) { return it.type === 't'; }); }
  /* その回を欠席していて、まだ受けていない研修の記録（年度の中でいちばん新しい回） */
  function absentRec(code, id, fr, site) {
    var best = null;
    S.recs.forEach(function (r) {
      if (r.item !== code || r.kind !== 'held' || r.body.solo || r.date < fr.from || r.date > fr.to || !A.coversSite(r, site)) return;
      if (A.attendance(r, S.staff, X.exemptOf(code)).absent.indexOf(id) >= 0 && (!best || r.date > best.date)) best = r;
    });
    return best;
  }
  /* 1ます。答え: { kind: 'na'|'done'|'miss'|'none', text, rec } */
  function cellOf(it, row, fr, site) {
    if (X.exemptOf(it.code).indexOf(row.id) >= 0) return { kind: 'na', text: '対象外', ex: true };
    if (it.once) {
      if (A.hasCareQual(row)) return { kind: 'na', text: '—' };
      var d1 = A.receivedOn(S.recs, it.code, row.id, '', '');
      return d1 ? { kind: 'done', text: A.md(d1) + '（' + d1.slice(0, 4) + '）' } : { kind: 'miss', text: 'まだ', once: true };
    }
    var d = A.receivedOn(S.recs, it.code, row.id, fr.from, fr.to);
    if (d) return { kind: 'done', text: A.md(d) };
    var rec = absentRec(it.code, row.id, fr, site);
    if (rec) return { kind: 'miss', text: 'まだ', rec: rec };
    /* 過去の記録（紙・ファイル）として入れた回は、出欠が紙の側にあるので「紙の記録」と出す（受けていないとは数えない） */
    var paper = S.recs.some(function (r) { return r.item === it.code && r.kind === 'past' && r.date >= fr.from && r.date <= fr.to && A.coversSite(r, site); });
    if (paper) return { kind: 'paper', text: '紙の記録' };
    var held = S.recs.some(function (r) { return r.item === it.code && r.kind === 'held' && !r.body.solo && r.date >= fr.from && r.date <= fr.to && A.coversSite(r, site); });
    return { kind: 'none', text: held ? '対象でない回' : '未開催' };
  }
  /* 1人で受けた日を入れる窓（外で受けた研修・認知症介護基礎研修など）。対象外にもできる */
  function openMark(row, it) {
    var on = S.today, how = '', msg = h('p', { class: 'msg', role: 'status' });
    var save = h('button', { type: 'button', class: 'btn pri', onclick: function () {
      if (!A.isDate(on) || on > S.today) { msg.className = 'msg warn'; msg.textContent = '受けた日は、今日までの日付で入れてください。'; return; }
      save.disabled = true;
      X.putAnp({ id: A.newId(), kind: 'held', item: it.code, date: on, rev: 0, body: { solo: 1, att: [row.id], tg: [row.id], content: it.label, how: how || '外部の研修' } }, false).then(function (r) {
        save.disabled = false;
        if (!r.ok) { msg.className = 'msg err'; msg.textContent = r.why; return; }
        closeDlg(); saved(r, row.name + ' さんの受けた日を残しました。');
      });
    } }, '受けた日を残す');
    var ex = h('button', { type: 'button', class: 'btn', onclick: function () {
      closeDlg();
      X.confirm(row.name + ' さんを「' + it.label + '」の対象外にします。受けていない数に数えなくなります（表の「対象外」を押すと戻せます）。よろしいですか？').then(function (yes) {
        if (!yes) return;
        var e = JSON.parse(JSON.stringify(S.cfg.exempt));
        e[it.code] = (e[it.code] || []).filter(function (x) { return x !== row.id; }).concat([row.id]);
        X.saveCfg({ exempt: e }).then(function (r) { saved(r, row.name + ' さんを「' + it.label + '」の対象外にしました。'); });
      });
    } }, 'この研修の対象外にする');
    showDlg(row.name + ' さん：' + it.label, [
      h('p', { class: 'lead' }, it.once ? '外の研修（eラーニングなど）で受けた日を入れます。修了証は、過去の記録か回の窓にファイルで付けられます。資格があって受けなくてよい方は「対象外にする」を押します。' : '外で受けた・個別に受けた日を入れます。'),
      h('div', { class: 'frow' }, [h('label', { class: 'f' }, ['受けた日', h('input', { type: 'date', value: on, max: S.today, oninput: function (e) { on = e.target.value; } })]),
        h('label', { class: 'f', style: 'flex:1 1 12rem' }, ['受けた形（任意）', h('input', { type: 'text', placeholder: '例 eラーニング', oninput: function (e) { how = e.target.value; } })])]), msg],
      [h('button', { type: 'button', class: 'btn', onclick: closeDlg }, 'やめる'), ex, save]);
  }
  /* 対象外にした方を対象に戻す（押し間違えた時に戻せるように） */
  function unExempt(row, it) {
    X.confirm(row.name + ' さんを「' + it.label + '」の対象に戻します。よろしいですか？').then(function (yes) {
      if (!yes) return;
      var e = JSON.parse(JSON.stringify(S.cfg.exempt));
      e[it.code] = (e[it.code] || []).filter(function (x) { return x !== row.id; });
      X.saveCfg({ exempt: e }).then(function (r) { saved(r, row.name + ' さんを「' + it.label + '」の対象に戻しました。'); });
    });
  }
  /* 期限の日付。今年でない時は年も書く（1人1回の研修の期限は入職の1年後） */
  function dueText(d) { return String(d || '').slice(0, 4) === String(S.today).slice(0, 4) ? A.md(d) : A.jp(d); }
  function staffTab(sum, main) {
    var fr = X.fyr(), site = S.site, items = trainItems(site);
    var rows = S.staff.filter(function (r) { return A.onAt(r, S.today) && A.sitesOfStaff(r).indexOf(site) >= 0; }).sort(kanaSort);
    var miss = 0, table = [];
    rows.forEach(function (r) {
      var cells = items.map(function (it) { return cellOf(it, r, fr, site); });
      if (cells.some(function (c) { return c.kind === 'miss'; })) miss++;
      table.push({ row: r, cells: cells });
    });
    var nc = S.staffState ? [] : X.newcomers().filter(function (n) { var r = S.byId[n.id]; return r && A.sitesOfStaff(r).indexOf(site) >= 0; });
    sum.appendChild(X.siteSeg());
    sum.appendChild(h('ul', { class: 'counts' }, [h('li', { class: miss ? 'dg' : '' }, ['受けていない研修がある職員', h('b', null, miss), '人']), h('li', null, ['在籍', h('b', null, rows.length), '人']), h('li', null, ['入職から1年以内', h('b', null, nc.length), '人'])]));
    sum.appendChild(h('div', { class: 'ops' }, h('button', { type: 'button', class: 'btn', onclick: function () {
      X.printHtml(function () {
        return A.staffSheet({ fyr: fr, title: X.siteLabel(site), facility: X.facilityName(), printedOn: S.today, items: items.map(function (it) { return { code: it.code, label: it.label }; }),
          rows: table.map(function (t) { var c = {}; items.forEach(function (it, i) { var x = t.cells[i]; c[it.code] = x.kind === 'miss' ? '未' : (x.kind === 'na' ? '—' : x.text); }); return { name: t.row.name, cells: c }; }) });
      });
    } }, '受講の一覧を刷る（A4）')));
    if (S.staffState) { main.appendChild(h('p', { class: 'empty' }, '職員の名簿を読めないため、受講の表を出せません。')); return; }

    var head = h('tr', null, [h('th', { class: 'l', scope: 'col' }, '氏名'), h('th', { class: 'l', scope: 'col' }, '入職')].concat(items.map(function (it) {
      return h('th', { scope: 'col' }, [it.label.replace(/の研修$/, ''), h('small', null, it.once ? '1人1回' : '年' + it.n + '回')]);
    })));
    var body = h('tbody', null, table.map(function (t) {
      return h('tr', null, [h('th', { class: 'l nm', scope: 'row' }, h('b', null, t.row.name)), h('td', { class: 'l num sub' }, A.isDate(t.row.hireDate) ? t.row.hireDate.slice(0, 7).replace('-', '/') : '')].concat(t.cells.map(function (c, i) {
        var it = items[i];
        if (c.kind === 'miss') return h('td', { class: 'miss' }, h('button', { type: 'button', class: 'tdbtn', 'aria-label': t.row.name + ' ' + it.label + ' まだ', onclick: function () { if (c.rec) X.win.openLate(c.rec, t.row.id); else openMark(t.row, it); } }, 'まだ'));
        if (c.kind === 'done') return h('td', { class: 'num' }, [X.icon('ok'), c.text]);
        if (c.kind === 'na' && c.ex) return h('td', { class: 'na' }, h('button', { type: 'button', class: 'cell', disabled: S.noDb, 'aria-label': t.row.name + ' ' + it.label + ' 対象外（押すと対象に戻せます）', onclick: function () { unExempt(t.row, it); } }, '対象外'));
        if (c.kind === 'na') return h('td', { class: 'na' }, '—');
        return h('td', { class: 'na' }, h('button', { type: 'button', class: 'cell', 'aria-label': t.row.name + ' ' + it.label + ' 受けた日を入れる', onclick: function () { openMark(t.row, it); } }, c.text || '未開催'));
      })));
    }));
    if (!table.length) body.appendChild(h('tr', null, h('td', { colspan: items.length + 2, class: 'l sub' }, 'この事業所に在籍している職員がいません。')));
    main.appendChild(h('div', { class: 'scroll' }, h('table', { class: 't', id: 'anp-staff', 'aria-label': X.siteLabel(site) + 'の研修の受講' }, [
      h('colgroup', null, [h('col', { class: 'n' }), h('col', { class: 'h' })].concat(items.map(function () { return h('col'); }))), h('thead', null, head), body])));
    main.appendChild(h('div', { class: 'foot' }, [h('span', null, '「まだ」を押すと、資料と確かめの問い（3問）で後から受けた記録を残せます'), h('span', null, fr.label + '（' + fr.when + '）に受けた日。「紙の記録」は、出欠を紙で残している回です。日付の無い「未開催」は、この年度にまだ開いていない研修です（押すと、個別に受けた日を入れられます）'), h('span', null, '—＝対象外')]));

    main.appendChild(h('h2', { class: 'h' }, '新しく入った方に要る研修（入職から1年以内の方）'));
    if (!nc.length) { main.appendChild(h('p', { class: 'empty' }, '入職から1年以内の方はいません。')); return; }
    var nb = h('tbody');
    nc.forEach(function (n) {
      var r = S.byId[n.id];
      nb.appendChild(h('tr', { class: 'gh' }, h('th', { colspan: 4, scope: 'colgroup' }, r.name + '　' + A.jp(n.hire) + ' 入職')));
      n.list.forEach(function (x) {
        var it = X.itemOf(x.item) || { code: x.item, label: x.label, type: 't' };
        nb.appendChild(h('tr', { class: x.state === 'over' ? 'late' : '' }, [h('td', { class: 'l' }, x.label), h('td', { class: 'l sub' }, x.must ? '必ず' : '望ましい'),
          h('td', { class: 'l num' }, x.state === 'done' ? [X.icon('ok'), dueText(x.done) + ' に受けた'] : (x.state === 'over' ? [X.icon('ng'), '期限 ' + dueText(x.due) + ' を過ぎた'] : '期限 ' + dueText(x.due))),
          h('td', null, x.state === 'done' ? null : (x.once ? h('button', { type: 'button', class: 'btn', onclick: function () { openMark(r, it); } }, '受けた日を入れる')
            : h('button', { type: 'button', class: 'btn', onclick: function () { X.win.openLate(null, n.id, x.item); } }, '資料と問いで受ける')))]));
      });
    });
    main.appendChild(h('table', { class: 't', 'aria-label': '新しく入った方に要る研修' }, [h('colgroup', null, [h('col'), h('col', { style: 'width:6rem' }), h('col', { style: 'width:17rem' }), h('col', { style: 'width:12rem' })]),
      h('thead', null, h('tr', null, [h('th', { class: 'l', scope: 'col' }, '研修'), h('th', { class: 'l', scope: 'col' }, '区分'), h('th', { class: 'l', scope: 'col' }, '期限と状態'), h('th', { scope: 'col' }, '')])), nb]));
  }

  /* ── 過去の記録 ── */
  /* 年間の表の（未記録）を押した時に、入れる欄の種類を選んでおく。前の下書きの日付とメモは別の回の物なので空にする（日付は人が入れる） */
  X.pastPick = function (code) { if (T.pastDraft.item !== code) T.pastDraft = { item: code, date: '', note: '' }; };   /* 同じ種類の書きかけは残す（保存していない入力を黙って捨てない）。別の種類の日付とメモは持ち越さない */
  /* 開催が必要だった月で、記録の無い回（年度ごと・古い順）。並べるだけで、記録は作らない。年度は、いちばん古い「必要になった日」の年度から今の年度まで（新しい方から15年度） */
  function needBox(main) {
    var froms = X.itemsBySite()[S.site].map(function (it) { return it.since && it.since.from; }).filter(Boolean).sort(), now = X.nowFy(), body = h('tbody'), n = 0;
    for (var fy = froms.length ? Math.max(A.fyOf(froms[0], S.cfg.start), now - 14) : now + 1; fy <= now; fy++) (function (fy) {
      var fr = X.fyr(fy), list = A.needList(X.rowsFor(S.site, fr).filter(X.needOk)), by = {}, order = [];
      if (!list.length) return;
      n++;
      list.forEach(function (x) { if (!by[x.code]) { by[x.code] = { label: x.label, ms: [] }; order.push(x.code); } by[x.code].ms.push((+x.ym.slice(5, 7)) + '月'); });
      body.appendChild(h('tr', null, [h('th', { class: 'l num', scope: 'row' }, fr.label), h('td', { class: 'num' }, list.length + '回'),
        h('td', { class: 'l why' }, order.map(function (c) { return by[c].label + ' ' + by[c].ms.join('・'); }).join('、')),
        h('td', null, h('button', { type: 'button', class: 'btn', 'aria-label': fr.label + 'の表を開く', onclick: function () { X.go(function () { S.fy = fy; S.tab = 'plan'; S.mode = 'table'; S.win = null; S.msg = null; }); } }, 'この年度の表を開く'))]));
    })(fy);
    main.appendChild(h('section', { class: 'sec', id: 'anp-need' }, [h('header', null, [h('h3', null, '開催が必要だった月で、記録の無い回'), h('span', { class: 'src' }, '開催が必要になった日より後の回を、今の回数と予定の月で並べています。開いた記録があれば上の欄で入れ、開いていない回は入れないでください')]),
      h('div', { class: 'bd' + (n ? ' flush' : '') }, [X.cmtReadOk() ? null : h('p', { class: 'msg warn' }, '委員会の会議の記録か職員の名簿を読めていないため、委員会は出していません'),
        n ? h('div', { class: 'scroll' }, h('table', { class: 't', 'aria-label': '開催が必要だった月で、記録の無い回' }, [h('colgroup', null, [h('col', { class: 'y' }), h('col', { class: 'c' }), h('col'), h('col', { class: 'b' })]),
          h('thead', null, h('tr', null, [h('th', { class: 'l', scope: 'col' }, '年度'), h('th', { scope: 'col' }, '回数'), h('th', { class: 'l', scope: 'col' }, '内訳'), h('th', { scope: 'col' }, '')])), body]))
          : h('p', { class: 'sub' }, '記録の無い回はありません')])]));
  }
  var isPaperMeet = A.isPaperMeet;
  function pastList() {
    var out = [], labelOf = function (code) { var it = X.itemOf(code); return it ? it.label : code; };
    S.recs.forEach(function (r) { if (r.kind === 'past') out.push({ id: r.id, date: r.date, label: labelOf(r.item), note: txt(r.body.note), sites: r.body.sites || [], rec: r, cmt: false }); });
    S.meets.forEach(function (m) { if (isPaperMeet(m)) out.push({ id: m.id, date: m.date, label: labelOf('c_' + m.code), note: A.paperMeetText(m), sites: [], rec: m, cmt: true }); });
    return out.sort(function (a, b) { return a.date > b.date ? -1 : (a.date < b.date ? 1 : 0); });
  }
  function pastTab(sum, main) {
    var items = X.itemsBySite(true)[S.site], d = T.pastDraft, list = pastList();
    if (!items.some(function (it) { return it.code === d.item; })) d.item = items.length ? items[0].code : '';
    sum.appendChild(X.siteSeg());
    sum.appendChild(h('ul', { class: 'counts' }, h('li', null, ['入れた過去の記録', h('b', null, list.length), '件'])));
    var msg = h('p', { class: 'msg', role: 'status' });
    var add = h('button', { type: 'button', class: 'btn pri', disabled: S.noDb, onclick: function () {
      var it = X.itemOf(d.item);
      if (!it) { msg.className = 'msg warn'; msg.textContent = '種類を選んでください'; return; }
      var why = A.checkRec({ kind: 'past', date: d.date, today: S.today, body: {} });
      if (why) { msg.className = 'msg warn'; msg.textContent = why; return; }
      add.disabled = true;
      var p = it.cmt ? X.putMeet({ id: C.newId(), code: it.cmt, status: 'held', date: d.date, rev: 0, body: { others: '紙の記録のとおり', discuss: PAPER + (txt(d.note).trim() ? '\n' + txt(d.note).trim() : '') } }, false)
        : X.putAnp({ id: A.newId(), kind: 'past', item: it.code, date: d.date, rev: 0, body: { sites: [S.site], note: d.note } }, false);
      p.then(function (r) {
        add.disabled = false;
        if (!r.ok) { msg.className = 'msg err'; msg.textContent = r.why; return; }
        T.pastSel = r.rec.id; T.pastDraft = { item: d.item, date: '', note: '' };
        saved(r, A.jp(r.rec.date) + ' の記録を入れました。下の「ファイルを足す」で、紙を写した PDF や Word を付けてください。');
      });
    } }, '入れる');
    main.appendChild(h('section', { class: 'sec' }, [h('header', null, [h('h3', null, '過去の記録を入れる'), h('span', { class: 'src' }, X.siteLabel(S.site) + '。紙や Word で残っている記録は、日付と種類を入れてファイルを付けるだけで、年間の表に「開いた」として並びます')]), h('div', { class: 'bd' }, [
      h('div', { class: 'frow' }, [
        h('label', { class: 'f', style: 'flex:1 1 16rem' }, ['種類', h('select', { onchange: function (e) { d.item = e.target.value; } }, items.map(function (it) { return h('option', { value: it.code, selected: it.code === d.item }, A.TYPE_LABEL[it.type] + '：' + it.label); }))]),
        h('label', { class: 'f' }, ['開いた日', h('input', { type: 'date', value: d.date, max: S.today, oninput: function (e) { d.date = e.target.value; } })]),
        h('label', { class: 'f', style: 'flex:2 1 16rem' }, ['メモ（任意）', h('input', { type: 'text', value: d.note, placeholder: '例 紙の議事録は事務所の棚に保管', oninput: function (e) { d.note = e.target.value; } })]), add]), msg])]));

    pasteBox(main, items);
    needBox(main);

    main.appendChild(h('h2', { class: 'h' }, '入れた過去の記録'));
    if (!list.length) { main.appendChild(h('p', { class: 'empty' }, 'まだありません。')); return; }
    var body = h('tbody');
    list.forEach(function (p) {
      var sel = T.pastSel === p.id, n = X.filesOf(p.id).length;
      body.appendChild(h('tr', { class: sel ? 'sel' : '' }, [h('td', { class: 'l num' }, A.jp(p.date)), h('td', { class: 'l nm' }, [h('b', null, p.label), p.note ? h('small', null, p.note) : null]),
        h('td', { class: 'num' }, n ? n + '件' : h('span', { class: 'msg warn' }, 'なし')),
        h('td', null, h('span', { class: 'pick' }, [h('button', { type: 'button', 'aria-pressed': sel ? 'true' : 'false', 'aria-label': A.jp(p.date) + ' ' + p.label + ' の添付', onclick: function () { T.pastSel = sel ? '' : p.id; X.render(); } }, '添付'),
          h('button', { type: 'button', 'aria-label': A.jp(p.date) + ' ' + p.label + ' を取り消す', onclick: function () {
            if (n) { X.setMsg('warn', A.jp(p.date) + ' の「' + p.label + '」には、付けたファイルが ' + n + ' 件残っています。先に「添付」から消してから、取り消してください。'); return; }
            X.confirm(A.jp(p.date) + ' の「' + p.label + '」の記録を取り消します。よろしいですか？').then(function (yes) {
              if (!yes) return;
              (p.cmt ? X.putMeet(p.rec, true) : X.putAnp(p.rec, true)).then(function (r) { saved(r, '記録を取り消しました。'); });
            });
          } }, '取消')]))]));
      if (sel) body.appendChild(h('tr', null, h('td', { colspan: 4, class: 'l' }, X.fileBox(p.id, true, function () { X.render(); }, 'まだ付けていません'))));
    });
    main.appendChild(h('table', { class: 't', 'aria-label': '入れた過去の記録' }, [h('colgroup', null, [h('col', { style: 'width:11rem' }), h('col'), h('col', { style: 'width:6rem' }), h('col', { style: 'width:10rem' })]),
      h('thead', null, h('tr', null, [h('th', { class: 'l', scope: 'col' }, '開いた日'), h('th', { class: 'l', scope: 'col' }, '種類'), h('th', { scope: 'col' }, '添付'), h('th', { scope: 'col' }, '')])), body]));
  }

  /* ── 過去の記録を、表計算から貼ってまとめて入れる ──
     貼った文字と一覧はメモリだけ（端末・URL に残さない）。入れるのは、一覧で人が✔︎を付けて「入れる」を押した行だけ */
  function pasteExists(code, date, sts) {
    var it = X.itemOf(code);
    if (it && it.cmt) return S.meets.some(function (m) { return m.code === it.cmt && m.status === 'held' && m.date === date; });
    return S.recs.some(function (r) { return r.item === code && A.isHeld(r) && !r.body.solo && r.date === date && sts.some(function (s) { return A.coversSite(r, s); }); });
  }
  function pasteSingle(code) { var it = X.itemOf(code); return !!(it && it.cmt); }
  /* その行だけの、入れられない理由（種類を選び直すと変わる物）: 行の事業所に無い種類・委員会の会議の記録を読めていない時の委員会 */
  function pasteWhy(row) {
    var out = [], miss = A.siteMiss(row, X.itemsBySite(true));
    if (miss.length) out.push(miss.map(X.siteLabel).join('・') + ' に無い種類です');
    if (row.code && pasteSingle(row.code) && !S.meetsOk) out.push('委員会の会議の記録を読めていないため、委員会は入れられません（「読み直す」の後に）');
    return out;
  }
  function pasteCan(row) { return !row.errs.length && !!row.code && !row.dup && !pasteWhy(row).length; }
  function pasteRedup(res) { var seen = {}; res.rows.forEach(function (row) { A.markDup(row, seen, pasteExists, pasteSingle); }); }
  function pasteRead() {
    var P = T.paste, labels = {};
    X.sites().forEach(function (s) { labels[s] = X.siteLabel(s); });
    var by = X.itemsBySite(true);
    P.res = A.pasteRows(P.text, { items: by[S.site], itemsBySite: by, today: S.today, site: S.site, sites: X.sites(), siteLabels: labels, exists: pasteExists, single: pasteSingle });
    P.site = S.site; P.on = {}; P.note = null;
    /* 初めから✔︎を付けるのは、種類の名前がそのまま同じ行だけ。名前から選んだ行は、人が種類を確かめて✔︎を付ける */
    P.res.rows.forEach(function (row) { P.on[row.line] = pasteCan(row) && !row.guess; });
  }
  function pasteRec(row) {
    var it = X.itemOf(row.code), note = A.paperNote({ title: row.title, count: row.count, where: row.where });
    return it.cmt ? X.putMeet({ id: C.newId(), code: it.cmt, status: 'held', date: row.date, rev: 0, body: { others: '紙の記録のとおり', discuss: PAPER + (note ? '\n' + note : '') } }, false)
      : X.putAnp({ id: A.newId(), kind: 'past', item: it.code, date: row.date, rev: 0, body: { sites: row.sites, note: note } }, false, true);
  }
  function pasteRun() {
    var P = T.paste, res = P.res, todo = res.rows.filter(function (row) { return P.on[row.line] && pasteCan(row); }), done = 0, ng = 0;
    if (!todo.length || P.busy) return;
    X.confirm('✔︎を付けた ' + todo.length + ' 件を、貼った表のとおりの日付と種類で「開いた」記録として入れます。よろしいですか？').then(function (yes) {
      if (!yes) return;
      P.busy = true; X.render();
      var chain = Promise.resolve();
      todo.forEach(function (row) {
        chain = chain.then(function () {
          row.fail = '';
          if (!X.itemOf(row.code)) { row.fail = '種類を選び直してください'; ng++; return; }
          return pasteRec(row).then(function (r) { if (r.ok) { row.done = true; done++; } else { row.fail = '入れられませんでした：' + r.why; ng++; } });
        });
      });
      chain.catch(function (e) { X.note('貼った表を入れる', e); ng++; }).then(function () {
        P.busy = false;
        res.rows = res.rows.filter(function (row) { return !row.done; });
        res.rows.forEach(function (row) { P.on[row.line] = false; });
        pasteRedup(res);
        if (P.res === res && !res.rows.length) { P.res = null; P.text = ''; }
        else if (P.res === res && P.site !== S.site) P.res = null;   /* 入れている間に事業所を替えた時: 一覧は捨て、入れた知らせは残す */
        P.note = { cls: ng ? 'warn' : 'ok', text: done + ' 件を入れました。' + (ng ? ng + ' 件は入れられませんでした（下の一覧に理由があります）。' : '') + '紙を写したファイルは、下の一覧の「添付」から付けられます。' };
        X.syncWatch(); X.render();
      });
    });
  }
  function pasteBox(main, items) {
    var P = T.paste, msg = h('p', { class: 'msg' + (P.note ? ' ' + P.note.cls : ''), role: 'status' }, P.note ? P.note.text : '');
    if (P.res && P.site !== S.site && !P.busy) { P.res = null; P.note = null; msg.textContent = ''; }   /* 事業所を替えたら、読んだ一覧は捨てる（種類の表が違うため）。貼った文字は残す */
    var area = h('textarea', { class: 'tall', 'aria-label': '表計算から貼る所', placeholder: '開いた日\t種類\t題\t出席の人数\t記録のある場所\n2026/5/20\t消防訓練\t夜間を想定した避難\t12\t事務所の棚の青いファイル', oninput: function (e) { P.text = e.target.value; } });
    area.value = P.text;
    var copy = h('button', { type: 'button', class: 'btn', onclick: function () {
      var t = A.askSheetText(items, X.siteLabel(S.site));
      var ok = function () { msg.className = 'msg ok'; msg.textContent = '記入用の表（見出しと、決まった回数の分の行）を写しました。Excel などに貼って、開いた日・題・出席の人数・記録のある場所を書いてもらってください。開いていない回の行は消します。'; };
      var ng = function () { msg.className = 'msg warn'; msg.textContent = '写せませんでした。'; };
      try { root.navigator.clipboard.writeText(t).then(ok, ng); } catch (e) { ng(); }
    } }, '記入用の表を写す');
    var read = h('button', { type: 'button', class: 'btn pri', disabled: P.busy, onclick: function () {
      if (!txt(P.text).trim()) { msg.className = 'msg warn'; msg.textContent = '表を貼ってください'; return; }
      pasteRead();
      if (!P.res.rows.length) { P.res = null; msg.className = 'msg warn'; msg.textContent = '読める行がありませんでした'; return; }
      X.render();
    } }, '一覧で確かめる');
    var wipe = h('button', { type: 'button', class: 'btn', disabled: P.busy, onclick: function () { T.paste = { text: '', res: null, site: '', on: {}, busy: false, note: null }; X.render(); } }, '消す');
    var bd = [h('p', { class: 'lead' }, 'Excel などの表から、見出しの行ごと写して貼ります。列は 開いた日・種類・題・出席の人数・記録のある場所 の順（6列目に事業所を書くと、ほかの事業所の分も入ります。空なら ' + X.siteLabel(S.site) + ' の分）。貼っただけでは入りません。一覧で確かめて、✔︎を付けた行だけを入れます。'),
      area, h('div', { class: 'frow' }, [read, wipe, copy]), msg];
    if (P.res) {
      var rows = P.res.rows, nOk = rows.filter(pasteCan).length, nDup = rows.filter(function (r) { return r.dup; }).length, nOn = rows.filter(function (r) { return P.on[r.line] && pasteCan(r); }).length, nGuess = rows.filter(function (r) { return r.guess && pasteCan(r); }).length;
      bd.push(h('ul', { class: 'counts', id: 'anp-paste-sum' }, [h('li', null, ['読んだ行', h('b', null, rows.length), '件']), h('li', null, ['入れられる', h('b', null, nOk), '件', nGuess ? '（うち、種類を確かめる ' + nGuess + '件）' : '']),
        h('li', { class: rows.length - nOk - nDup ? 'dg' : '' }, ['直す所がある', h('b', null, rows.length - nOk - nDup), '件']), h('li', null, ['もう入っている', h('b', null, nDup), '件'])]));
      if (P.res.more) bd.push(h('p', { class: 'msg warn' }, '一度に読めるのは ' + A.PASTE_MAX + ' 行までです。残りの ' + P.res.more + ' 行は、分けて貼ってください。'));
      var tb = h('tbody');
      rows.forEach(function (row) {
        var can = pasteCan(row), why = row.errs.concat(pasteWhy(row));
        if (row.fail) why.push(row.fail);
        if (!row.code) why.push(row.rawKind ? '種類を選んでください（貼った名前：' + row.rawKind + '）' : '種類を選んでください');
        if (row.dup) why.push('同じ日の同じ種類が、もう入っています');
        var sel = h('select', { 'aria-label': row.line + '行目の種類', disabled: P.busy, onchange: function (e) { row.code = e.target.value; row.guess = false; row.fail = ''; pasteRedup(P.res); P.on[row.line] = pasteCan(row); X.render(); } },
          [h('option', { value: '', selected: !row.code }, '（選んでください）')].concat((X.itemsBySite(true)[row.sites[0]] || items).map(function (it) { return h('option', { value: it.code, selected: it.code === row.code }, A.TYPE_LABEL[it.type] + '：' + it.label); })));
        tb.appendChild(h('tr', { class: can ? '' : 'late' }, [
          h('td', null, h('input', { type: 'checkbox', 'aria-label': row.line + '行目を入れる', checked: !!(P.on[row.line] && can), disabled: !can || P.busy, onchange: function (e) { P.on[row.line] = e.target.checked; X.render(); } })),
          h('td', { class: 'num sub' }, row.line), h('td', { class: 'l num' }, row.date ? A.jp(row.date) : (row.rawDate || '—')), h('td', { class: 'l' }, sel),
          h('td', { class: 'l' }, row.title), h('td', { class: 'num' }, row.count ? row.count + '名' : ''), h('td', { class: 'l' }, row.where),
          h('td', { class: 'l sub' }, row.sites.map(X.siteLabel).join('・')),
          h('td', { class: 'l' }, why.length ? h('span', { class: 'msg warn' }, why.join('／')) : h('span', { class: 'msg' + (row.guess ? ' warn' : ' ok') }, row.guess ? '種類を名前から選びました（貼った名前：' + row.rawKind + '）。合っていれば✔︎を付けてください' : '入れられます'))]));
      });
      bd.push(h('div', { class: 'scroll' }, h('table', { class: 't', id: 'anp-paste', 'aria-label': '貼った表の一覧（入れる前の確かめ）' }, [
        h('colgroup', null, [h('col', { style: 'width:3rem' }), h('col', { style: 'width:3rem' }), h('col', { style: 'width:9.5rem' }), h('col', { style: 'width:19rem' }), h('col'), h('col', { style: 'width:4.5rem' }), h('col'), h('col', { style: 'width:8rem' }), h('col', { style: 'width:15rem' })]),
        h('thead', null, h('tr', null, [h('th', { scope: 'col' }, '入れる'), h('th', { scope: 'col' }, '行'), h('th', { class: 'l', scope: 'col' }, '開いた日'), h('th', { class: 'l', scope: 'col' }, '種類'), h('th', { class: 'l', scope: 'col' }, '題'),
          h('th', { scope: 'col' }, '出席'), h('th', { class: 'l', scope: 'col' }, '記録のある場所'), h('th', { class: 'l', scope: 'col' }, '事業所'), h('th', { class: 'l', scope: 'col' }, '確かめ')])), tb])));
      bd.push(h('div', { class: 'frow' }, [h('button', { type: 'button', class: 'btn pri', id: 'anp-paste-go', disabled: S.noDb || P.busy || !nOn, onclick: pasteRun }, P.busy ? '入れています…' : '✔︎を付けた ' + nOn + ' 件を入れる'),
        h('span', { class: 'sub' }, '直す所がある行は、表を直して貼り直すか、種類を選び直してください。入れた後は、下の一覧で取り消せます')]));
    }
    main.appendChild(h('section', { class: 'sec', id: 'anp-paste-sec' }, [h('header', null, [h('h3', null, '表計算から貼ってまとめて入れる'), h('span', { class: 'src' }, '今年度に開いた分を、まとめて入れる時に使います。1件ずつ入れる時は、上の欄を使います')]), h('div', { class: 'bd' }, bd)]));
  }

  /* ── 見張りを始める日を決める前と後の数（数えるだけ。保存するまで見張りは変わらない） ── */
  function watchPre(box, wf) {
    X.clear(box);
    if (!S.meetsOk || S.staffState) { box.appendChild(h('p', { class: 'msg warn' }, (S.meetsOk ? '職員の名簿' : '委員会の会議の記録') + 'を読めていないため、数を出せません。「読み直す」の後に確かめてください。')); return; }
    var cur = X.watchFrom(), a, b = null;
    try { a = X.watchCount(cur); if (A.isDate(wf) && wf !== cur) b = X.watchCount(wf); } catch (e) { X.note('見張りの数', e); box.appendChild(h('p', { class: 'msg warn' }, '数を出せませんでした。')); return; }
    var line = function (label, d, c) { return h('li', null, [label + '（' + A.jp(d) + ' から）：未開催', h('b', null, c.over), '回・未受講', h('b', null, c.staff), '人']); };
    var ul = h('ul', { class: 'counts' }, [line('今の見張り', cur, a)]);
    if (b) ul.appendChild(line('この日にすると', wf, b));
    box.appendChild(ul);
    if (!b) { box.appendChild(h('p', { class: 'sub' }, '日付を変えると、変えた後の数がここに並びます（保存するまで、見張りは変わりません）。数え方はメニューの札と同じで、同じ研修・訓練の同じ期限の回は、複数の事業所でも1回に数えます。')); return; }
    var df = A.overDiff(a.list, b.list), names = function (x) { return A.jp(x.due) + ' 期限　' + x.label + '（' + x.sites.map(X.siteLabel).join('・') + '）'; };
    var part = function (title, list) {
      if (!list.length) return;
      box.appendChild(h('p', { class: 'sub' }, title + ' ' + list.length + '回'));
      box.appendChild(h('ul', { class: 'files' }, list.slice(0, 12).map(function (x) { return h('li', null, h('span', null, names(x))); }).concat(list.length > 12 ? [h('li', { class: 'sub' }, 'ほか ' + (list.length - 12) + '回')] : [])));
    };
    part('新しく「未開催」に数える回', df.add); part('「未開催」に数えなくなる回', df.drop);
    if (!df.add.length && !df.drop.length) box.appendChild(h('p', { class: 'sub' }, '「未開催」に数える回は変わりません。'));
    box.appendChild(h('p', { class: 'sub' }, '保存するまで、見張りは変わりません。開いた記録を入れ終えた所まで日付を戻すと、その日より後の期限の回が「未開催」に数えられます。'));
  }

  /* ── ひな形と回数 ── */
  var FROM = { tpl: 'ひな形', fac: '施設情報', cfg: 'この画面', cmt: '職員マスタ' };
  function cfgTab(sum, main) {
    var site = S.site, items = X.itemsBySite(true)[site];
    var muni = ''; try { muni = txt(root.SUFacility.municipality()); } catch (e) { muni = ''; }
    sum.appendChild(X.siteSeg());
    sum.appendChild(h('p', null, 'ひな形は、運営基準・解釈通知・国と市の指針から作った目安です（確かめた日 ' + A.jp(A.CHECKED) + '）。回数は事業所の決まりに合わせて直せます'));
    var setN = function (it, v) {
      var put = function () { var n = JSON.parse(JSON.stringify(S.cfg.n)); n[it.code] = n[it.code] || {}; n[it.code][site] = v; X.saveCfg({ n: n }).then(function (r) { saved(r, '「' + it.label + '」の回数を直しました。'); }); };
      var nRec = v ? 0 : S.recs.filter(function (r) { return r.item === it.code && A.coversSite(r, site); }).length;
      if (!nRec) { put(); return; }
      /* 「行わない」にすると行が消え、入れた記録を開く所が無くなるので、先に確かめる */
      X.confirm('「' + it.label + '」を「行わない」にします。入れた記録が ' + nRec + ' 件あります。記録は残りますが、年間の表・受講の表・受けていない数には出なくなります（回数を戻すと、また出ます）。よろしいですか？').then(function (yes) { if (yes) put(); else X.render(); });
    };
    var setMon = function (it, v) { var m = JSON.parse(JSON.stringify(S.cfg.mon)); m[it.code] = v; X.saveCfg({ mon: m }).then(function (r) { saved(r, '「' + it.label + '」の予定の月を直しました。'); }); };
    var last = '', body = h('tbody');
    items.forEach(function (it) {
      var first = it.type !== last; last = it.type;
      var nCell, mCell;
      if (it.cmt) {
        nCell = h('td', { class: 'num' }, it.months ? (it.months === 1 ? '毎月' : it.months + 'か月に1回') : '行わない');
        mCell = h('td', { class: 'sub' }, '—');
      } else if (it.once) { nCell = h('td', { class: 'sub' }, '1人1回'); mCell = h('td', { class: 'sub' }, '—'); }
      else {
        nCell = h('td', null, h('select', { 'aria-label': it.label + ' の年の回数', disabled: S.noDb, onchange: function (e) { setN(it, +e.target.value); } },
          A.N_OK.map(function (n) { return h('option', { value: n, selected: n === it.n }, n ? (n === 12 ? '毎月' : '年' + n + '回') : '行わない'); })));
        mCell = h('td', null, h('select', { 'aria-label': it.label + ' の1回目の予定の月', disabled: S.noDb || !it.n, onchange: function (e) { setMon(it, +e.target.value); } },
          [h('option', { value: 0, selected: !it.mon }, '—')].concat([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) { return h('option', { value: m, selected: m === it.mon }, m + '月'); }))));
      }
      body.appendChild(h('tr', { class: first ? 'grp' : '' }, [h('th', { class: 'l kind' }, first ? A.TYPE_LABEL[it.type] : ''),
        h('th', { class: 'l nm', scope: 'row' }, [h('b', null, it.label), h('small', null, [it.clause, it.cond ? '（' + it.cond + '）' : '', it.note].filter(Boolean).join('　') || (it.extra ? '当事業所で足した項目' : ''))]),
        h('td', { class: 'l' }, it.words || '—'), h('td', { class: 'l' }, A.sinceText(it) || '—'), nCell, mCell, h('td', { class: 'sub' }, FROM[it.from] || '')]));
    });
    main.appendChild(h('div', { class: 'scroll' }, h('table', { class: 't', id: 'anp-cfg', 'aria-label': X.siteLabel(site) + 'のひな形と回数' }, [
      h('colgroup', null, [h('col', { style: 'width:4rem' }), h('col', { class: 'n' }), h('col'), h('col', { class: 'q' }), h('col', { class: 'c' }), h('col', { class: 'm' }), h('col', { class: 'o' })]),
      h('thead', null, h('tr', null, [h('th', { class: 'l', scope: 'col' }, '種別'), h('th', { class: 'l', scope: 'col' }, '名前と根拠'), h('th', { class: 'l', scope: 'col' }, '基準の言い方'), h('th', { class: 'l', scope: 'col' }, 'いつから必要か'),
        h('th', { scope: 'col' }, 'この事業所の回数'), h('th', { scope: 'col' }, '1回目の月'), h('th', { scope: 'col' }, '回数の出どころ')])), body])));
    main.appendChild(h('div', { class: 'foot' }, [h('span', null, '委員会の周期と委員は、職員マスタの「委員会」で直します（同じ記録を使うため、ここでは直せません）'), h('a', { href: 'staff-master.html?scr=cmt', target: '_blank', rel: 'noopener' }, '職員マスタの委員会を開く（新しいタブ）')]));

    /* 事業所で足す研修・訓練 */
    main.appendChild(h('h2', { class: 'h' }, '当事業所で足す研修・訓練'));
    var ex = T.extra, extraMsg = h('p', { class: 'msg', role: 'status' });
    var exBody = h('ul', { class: 'files' }, S.cfg.extra.map(function (x) {
      return h('li', null, [h('span', null, A.TYPE_LABEL[x.type] + '：' + x.label), h('button', { type: 'button', class: 'btn ghost', 'aria-label': x.label + ' を外す', onclick: function () {
        var nRec = S.recs.filter(function (r) { return r.item === x.code; }).length;
        X.confirm('「' + x.label + '」を一覧から外します。' + (nRec ? '入れた記録が ' + nRec + ' 件あります。記録は残りますが、年間の表・受講の表・受けていない数には出なくなり、同じ名前で足し直しても結び付きません。' : '') + 'よろしいですか？').then(function (yes) {
          if (yes) X.saveCfg({ extra: S.cfg.extra.filter(function (y) { return y.code !== x.code; }) }).then(function (r) { saved(r, '「' + x.label + '」を外しました。'); });
        });
      } }, '外す')]);
    }));
    if (!S.cfg.extra.length) exBody.appendChild(h('li', { class: 'sub' }, '足した項目はありません'));
    main.appendChild(h('section', { class: 'sec' }, h('div', { class: 'bd' }, [exBody, h('div', { class: 'frow' }, [
      h('label', { class: 'f' }, ['種別', h('select', { onchange: function (e) { ex.type = e.target.value; } }, [h('option', { value: 't', selected: ex.type === 't' }, '研修'), h('option', { value: 'd', selected: ex.type === 'd' }, '訓練')])]),
      h('label', { class: 'f', style: 'flex:1 1 16rem' }, ['名前（40字まで）', h('input', { type: 'text', value: ex.label, maxlength: 40, placeholder: '例 食中毒の予防の研修', oninput: function (e) { ex.label = e.target.value; } })]),
      h('button', { type: 'button', class: 'btn', disabled: S.noDb, onclick: function () {
        var label = txt(ex.label).trim();
        if (!label) { extraMsg.className = 'msg warn'; extraMsg.textContent = '名前を入れてください'; return; }
        if (S.cfg.extra.length >= A.EXTRA_MAX) { extraMsg.className = 'msg warn'; extraMsg.textContent = '足せるのは' + A.EXTRA_MAX + '件までです'; return; }
        var code = 'u_' + A.newId().slice(0, 8), n = JSON.parse(JSON.stringify(S.cfg.n));
        n[code] = {}; n[code][site] = 1;
        X.saveCfg({ extra: S.cfg.extra.concat([{ code: code, type: ex.type, label: label, hire: 0 }]), n: n }).then(function (r) { if (r.ok) T.extra = { type: 't', label: '' }; saved(r, '「' + label + '」を年1回で足しました。回数は上の表で直せます。'); });
      } }, '足す')]), extraMsg])));

    /* 年度と期限 */
    main.appendChild(h('h2', { class: 'h' }, '年度と期限'));
    /* 打ちかけの値は、上の表を直して描き直しても消えないように持っておく（保存したら捨てる） */
    var g = T.g || (T.g = { start: S.cfg.start, watchFrom: X.watchFrom(), lateDays: X.lateDays(), hireDays: S.cfg.hireDays || S.sec.hireDays || A.HIRE_DAYS }), gMsg = h('p', { class: 'msg', role: 'status' });
    var pre = h('div', { id: 'anp-watch-pre', role: 'status' });
    var num = function (key, max, label) { return h('label', { class: 'f' }, [label, h('input', { type: 'text', inputmode: 'numeric', value: g[key], style: 'width:6rem', oninput: function (e) { g[key] = e.target.value; } })]); };
    main.appendChild(h('section', { class: 'sec' }, h('div', { class: 'bd' }, [h('div', { class: 'frow' }, [
      h('label', { class: 'f' }, ['年度の始まりの月', h('select', { onchange: function (e) { g.start = +e.target.value; } }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) { return h('option', { value: m, selected: m === g.start }, m + '月'); }))]),
      h('label', { class: 'f' }, ['見張りを始める日（これより前の期限は数えない）', h('input', { type: 'date', id: 'anp-watch-from', value: g.watchFrom, oninput: function (e) { g.watchFrom = e.target.value; watchPre(pre, g.watchFrom); } })]),
      num('lateDays', 180, '欠席した方が後から受ける期限（日）'), num('hireDays', 365, '新しく入った方の研修の期限（日）'),
      h('button', { type: 'button', class: 'btn pri', disabled: S.noDb, onclick: function () {
        var ld = Number(g.lateDays), hd = Number(g.hireDays);
        if (!A.isDate(g.watchFrom)) { gMsg.className = 'msg warn'; gMsg.textContent = '見張りを始める日を入れてください'; return; }
        if (!(ld >= 1 && ld <= 180 && Math.floor(ld) === ld) || !(hd >= 1 && hd <= 365 && Math.floor(hd) === hd)) { gMsg.className = 'msg warn'; gMsg.textContent = '期限は、後から受ける方が1〜180日、新しく入った方が1〜365日で入れてください'; return; }
        X.saveCfg({ start: g.start, watchFrom: g.watchFrom, lateDays: ld, hireDays: hd }).then(function (r) { if (r.ok) { S.fy = X.nowFy(); T.g = null; } saved(r, '年度と期限を直しました。'); });
      } }, '保存')]), gMsg, pre])));
    watchPre(pre, g.watchFrom);

    /* 一次資料 */
    main.appendChild(h('h2', { class: 'h' }, 'ひな形のもとにした資料（確かめた日 ' + A.jp(A.CHECKED) + '）'));
    main.appendChild(h('table', { class: 't srcs', 'aria-label': 'ひな形のもとにした資料' }, [h('colgroup', null, [h('col'), h('col', { style: 'width:46%' })]), h('tbody', null, A.sources(muni).map(function (s) {
      return h('tr', null, [h('td', { class: 'l' }, [s.title, s.other ? h('span', { class: 'msg warn' }, '　※ ' + s.loc + 'の資料です。所在地の市の資料を確かめてください') : null]),
        h('td', { class: 'l' }, h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.url))]);
    }))]));
    main.appendChild(h('div', { class: 'foot' }, h('span', null, '基準が変わった時は、この一覧の資料を確かめ直して、回数を直してください。「定期的に」とだけ書かれている物の回数は、当事業所で決めた回数です')));
    main.appendChild(h('h2', { class: 'h' }, 'いつから必要かを確かめた資料（確かめた日 ' + A.jp(A.SINCE_CHECKED) + '）'));
    main.appendChild(h('table', { class: 't srcs', id: 'anp-since-src', 'aria-label': 'いつから必要かを確かめた資料' }, [h('colgroup', null, [h('col'), h('col', { style: 'width:46%' })]), h('tbody', null, A.sinceSources().map(function (s) {
      return h('tr', null, [h('td', { class: 'l' }, s.title), h('td', { class: 'l' }, h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.url))]);
    }))]));
    main.appendChild(h('div', { class: 'foot' }, h('span', null, '有料老人ホームは、省令ではなく国と市の指導指針の適用日です。市の指針に入った日は、国の指針の適用日と同じと見ています（市の当時の版は確かめていません）。事業所の指定がこの日より後の時は、指定の日からです')));
  }

  X.tabs = { staff: staffTab, past: pastTab, cfg: cfgTab };
  X.PAPER = PAPER;
})(window);
