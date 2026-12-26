/* anp-tabs.js — 「委員会・研修・訓練」の、年間計画のほかの3つのタブ（2026-12-26 新設・本人指示）
 * ・研修の受講: 職員マスタの在籍者ごとに、研修を受けた日を並べる。「まだ」を押すと資料と確かめの問い（3問）で後から受けた記録を残せる。
 *   新しく入った方には、要る研修を入職日からの期限つきで並べる
 * ・過去の記録: 紙や Word で残っている記録を、日付・種類・添付だけで後から入れる（中身は書き起こさない）
 * ・ひな形と回数: 事業所ごとの回数と予定の月・年度の始まり・期限の日数・事業所で足す研修と訓練を画面から直す。一次資料の URL と確かめた日を出す
 * 氏名は画面と紙の中だけ。共通 DB には職員の番号だけを置く。外部の AI へは送らない */
(function (root) {
  'use strict';
  var X = root.Anp, A = X.A, C = X.C, S = X.S, h = X.h, txt = X.txt;
  var PAPER = '紙・ファイルで保管している記録のとおり（「委員会・研修・訓練」の画面の添付を参照）';
  var T = { pastSel: '', pastDraft: { item: '', date: '', note: '' }, extra: { type: 't', label: '' }, g: null };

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
  function isPaperMeet(m) { return m.status === 'held' && txt(m.body.discuss).indexOf(PAPER) === 0; }
  function pastList() {
    var out = [], labelOf = function (code) { var it = X.itemOf(code); return it ? it.label : code; };
    S.recs.forEach(function (r) { if (r.kind === 'past') out.push({ id: r.id, date: r.date, label: labelOf(r.item), note: txt(r.body.note), sites: r.body.sites || [], rec: r, cmt: false }); });
    S.meets.forEach(function (m) { if (isPaperMeet(m)) out.push({ id: m.id, date: m.date, label: labelOf('c_' + m.code), note: txt(m.body.discuss).slice(PAPER.length).replace(/^\n/, ''), sites: [], rec: m, cmt: true }); });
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
        h('td', { class: 'l' }, it.words || '—'), nCell, mCell, h('td', { class: 'sub' }, FROM[it.from] || '')]));
    });
    main.appendChild(h('div', { class: 'scroll' }, h('table', { class: 't', id: 'anp-cfg', 'aria-label': X.siteLabel(site) + 'のひな形と回数' }, [
      h('colgroup', null, [h('col', { style: 'width:4rem' }), h('col', { class: 'n' }), h('col'), h('col', { class: 'c' }), h('col', { class: 'm' }), h('col', { class: 'o' })]),
      h('thead', null, h('tr', null, [h('th', { class: 'l', scope: 'col' }, '種別'), h('th', { class: 'l', scope: 'col' }, '名前と根拠'), h('th', { class: 'l', scope: 'col' }, '基準の言い方'),
        h('th', { scope: 'col' }, 'この事業所の回数'), h('th', { scope: 'col' }, '1回目の月'), h('th', { scope: 'col' }, '回数の出どころ')])), body])));
    main.appendChild(h('div', { class: 'foot' }, [h('span', null, '委員会の周期と委員は、職員マスタの「委員会」で直します（同じ記録を使うため、ここでは直せません）'), h('a', { href: 'staff-master.html' }, '職員マスタを開く')]));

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
    var num = function (key, max, label) { return h('label', { class: 'f' }, [label, h('input', { type: 'text', inputmode: 'numeric', value: g[key], style: 'width:6rem', oninput: function (e) { g[key] = e.target.value; } })]); };
    main.appendChild(h('section', { class: 'sec' }, h('div', { class: 'bd' }, [h('div', { class: 'frow' }, [
      h('label', { class: 'f' }, ['年度の始まりの月', h('select', { onchange: function (e) { g.start = +e.target.value; } }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) { return h('option', { value: m, selected: m === g.start }, m + '月'); }))]),
      h('label', { class: 'f' }, ['見張りを始める日（これより前の期限は数えない）', h('input', { type: 'date', value: g.watchFrom, oninput: function (e) { g.watchFrom = e.target.value; } })]),
      num('lateDays', 180, '欠席した方が後から受ける期限（日）'), num('hireDays', 365, '新しく入った方の研修の期限（日）'),
      h('button', { type: 'button', class: 'btn pri', disabled: S.noDb, onclick: function () {
        var ld = Number(g.lateDays), hd = Number(g.hireDays);
        if (!A.isDate(g.watchFrom)) { gMsg.className = 'msg warn'; gMsg.textContent = '見張りを始める日を入れてください'; return; }
        if (!(ld >= 1 && ld <= 180 && Math.floor(ld) === ld) || !(hd >= 1 && hd <= 365 && Math.floor(hd) === hd)) { gMsg.className = 'msg warn'; gMsg.textContent = '期限は、後から受ける方が1〜180日、新しく入った方が1〜365日で入れてください'; return; }
        X.saveCfg({ start: g.start, watchFrom: g.watchFrom, lateDays: ld, hireDays: hd }).then(function (r) { if (r.ok) { S.fy = X.nowFy(); T.g = null; } saved(r, '年度と期限を直しました。'); });
      } }, '保存')]), gMsg])));

    /* 一次資料 */
    main.appendChild(h('h2', { class: 'h' }, 'ひな形のもとにした資料（確かめた日 ' + A.jp(A.CHECKED) + '）'));
    main.appendChild(h('table', { class: 't srcs', 'aria-label': 'ひな形のもとにした資料' }, [h('colgroup', null, [h('col'), h('col', { style: 'width:46%' })]), h('tbody', null, A.sources(muni).map(function (s) {
      return h('tr', null, [h('td', { class: 'l' }, [s.title, s.other ? h('span', { class: 'msg warn' }, '　※ ' + s.loc + 'の資料です。所在地の市の資料を確かめてください') : null]),
        h('td', { class: 'l' }, h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.url))]);
    }))]));
    main.appendChild(h('div', { class: 'foot' }, h('span', null, '基準が変わった時は、この一覧の資料を確かめ直して、回数を直してください。「定期的に」とだけ書かれている物の回数は、当事業所で決めた回数です')));
  }

  X.tabs = { staff: staffTab, past: pastTab, cfg: cfgTab };
  X.PAPER = PAPER;
})(window);
