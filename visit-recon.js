/* visit-recon.js — 全支援 週間俯瞰の「実績と照合」の窓（2026-12-26 新設・本人の決定「入力はすぐろくのまま、突き合わせだけ作る」）
 *
 * ワイズマンの実績の一覧（1日分のエクセル出力・何日分かまとめて選べる・貼り付けてもよい）を、ワークスケジュールの日ごとの盤面と突き合わせ、
 * 違う訪問だけを一覧にする。決まり（列の探し方・組の作り方・違いの種類）は visit-recon-calc.js の純関数だけに置く。
 *
 *   ・使えるのは全支援の盤面を単独で開いた時の、事務所の端末だけ（氏名を全部出すため。現場の端末・左右比較の枠の中ではボタンを出さない）
 *   ・選んだファイルと結果はメモリだけ。端末に残さず、どこにも送らない。窓を閉じたら捨てる
 *   ・盤面は画面の fetchWeek（読むだけ）で読む。盤面もワイズマンも直さない。印刷しない
 *   ・氏名は textContent でだけ出す
 *   ・在宅（週間計画で「外部」の印）の方には、外へ行く職員の打刻・変更・中止も並べる（2027-01-02 本人の決定・care-backend 統合 0300 の kintai_ext_visits_get）。
 *     読めるのは勤怠の管理を許された人だけ。口が無い・断られた・読めない時は、今までどおり予定と実績だけを比べる。答えは番号・時刻・区分・状態だけで、
 *     名前は週間計画の利用者から画面の中で引く。端末に残さず、どのデータも直さない
 */
(function () {
  'use strict';
  if (document.documentElement.hasAttribute('data-ov-mode') || window.top !== window) return;
  var btn = document.getElementById('btnRecon'), V = window.VisitRecon;
  function field() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }
  if (!btn || !V || typeof HTMLDialogElement !== 'function' || field()) return;
  btn.hidden = false;

  var dlg = null, gen = 0, res = null, kind = '', out, dateIn, fileIn, pasteIn;
  var WHY = { size: 'ファイルが大きすぎます。1日分の実績の一覧を選んでください。', old: '古い形のエクセル（.xls）は読めません。エクセルで開いて表をコピーし、下の「コピーした表を貼る」に貼ってください。',
    zip: 'エクセルのファイルとして読めませんでした。', big: 'ファイルの中身が大きすぎます。1日分の実績の一覧を選んでください。', nodec: 'このブラウザではエクセルを開けません。表をコピーして、下の「コピーした表を貼る」に貼ってください。' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function add(p) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) p.appendChild(arguments[i]); return p; }
  function button(text, cls, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function dayText(k) { return +k.slice(5, 7) + '月' + +k.slice(8) + '日（' + '日月火水木金土'[dateObj(k).getDay()] + '）'; }

  function build() {
    dlg = el('dialog'); dlg.id = 'vrDlg'; dlg.setAttribute('aria-labelledby', 'vrTitle');
    var h = el('h2', '', '実績と照合'); h.id = 'vrTitle';
    var body = el('div', 'vr-bd'), drop = el('div', 'vr-drop'), row = el('div', 'vr-row'), lb = el('label', '', '何日の実績か '), fl = el('label', '', '実績のファイル（.xlsx・.csv） ');
    dateIn = el('input'); dateIn.type = 'date'; dateIn.id = 'vrDate'; dateIn.max = todayKey(); dateIn.value = shiftDate(todayKey(), -1);
    fileIn = el('input'); fileIn.type = 'file'; fileIn.id = 'vrFile'; fileIn.multiple = true; fileIn.accept = '.xlsx,.xls,.csv,.txt';
    add(lb, dateIn); add(fl, fileIn); add(row, lb);
    add(drop, fl, el('p', '', 'ファイルの名前が 1225 のような日付なら、その日として読みます。何日分でもまとめて選べます。'));
    drop.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('on'); });
    drop.addEventListener('dragleave', function () { drop.classList.remove('on'); });
    drop.addEventListener('drop', function (e) { e.preventDefault(); drop.classList.remove('on'); if (e.dataTransfer) files(e.dataTransfer.files); });
    fileIn.addEventListener('change', function () { files(fileIn.files); fileIn.value = ''; });
    var dt = el('details'); pasteIn = el('textarea'); pasteIn.id = 'vrPaste'; pasteIn.setAttribute('aria-label', 'エクセルからコピーした実績の表');
    add(dt, el('summary', '', 'コピーした表を貼る'), el('p', '', '見出しの行（利用者・開始・終了）から一番下までをコピーして貼ってください。'), pasteIn,
      button('この表で照合', '', function () { if (pasteIn.value.trim()) run([{ label: '貼った表', date: dateIn.value, read: function () { return Promise.resolve([V.splitText(pasteIn.value)]); } }], []); }));
    out = el('div'); out.setAttribute('aria-live', 'polite');
    add(body, el('p', '', 'ワイズマンの「全利用者実績」の一覧と、ワークスケジュールの予定を比べ、違う訪問だけを出します。ファイルはこの端末の中だけで読み、残しません。'), row, drop, dt, out);
    add(dlg, add(el('div', 'vr-hd'), h, button('閉じる', '', function () { dlg.close(); })), body);
    dlg.addEventListener('close', function () { gen++; res = null; kind = ''; pasteIn.value = ''; out.textContent = ''; });
    document.body.appendChild(dlg);
  }

  async function readFile(f) {
    if (f.size > 8 * 1024 * 1024) throw new Error('size');
    var u = new Uint8Array(await f.arrayBuffer());
    if ((u[0] === 0x50 && u[1] === 0x4B) || (u[0] === 0xD0 && u[1] === 0xCF)) return V.readXlsx(u);
    var s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(u); } catch (e) { s = new TextDecoder('shift_jis').decode(u); }
    return [V.splitText(s)];
  }
  function files(list) {
    var a = Array.from(list || []), jobs = [], notes = [], seen = {};
    if (!a.length) return;
    a.forEach(function (f) {
      var d = V.dateOf(f.name, todayKey()) || (a.length === 1 ? dateIn.value : '');
      if (/予定/.test(f.name) && !/実績/.test(f.name)) notes.push(f.name + '：名前が「予定」なので読みませんでした。実績のファイルを選んでください。');
      else if (!d) notes.push(f.name + '：何日の実績か分からないので読みませんでした。1つだけ選び、上で日付を選んでください。');
      else if (d > todayKey()) notes.push(f.name + '：先の日付なので読みませんでした。');
      else if (seen[d]) notes.push(f.name + '：同じ日のファイルが2つあるので、先の1つだけ読みました。');
      else { seen[d] = 1; jobs.push({ label: f.name, date: d, read: function () { return readFile(f); } }); }
    });
    run(jobs, notes);
  }

  /* 外の支援の打刻を読む。戻り: { residents, rows, assign } か null（在宅の方がいない・ログインしていない・口が無い）。断られた・読めない時は why を付ける */
  async function loadPunch(dates) {
    var j = null, rs, i, o;
    try { j = await gasCall({ action: 'get', key: CARE_KEY, token: TARGET.token }); } catch (e) { return { why: 'net' }; }
    rs = (j && j.data && Array.isArray(j.data.residents) ? j.data.residents : []).filter(function (r) { return r && r.id != null && r.name; })
      .map(function (r) { return { id: String(r.id), name: String(r.name), external: r.external === true }; });
    if (!rs.some(function (r) { return r.external; }) || !window.SUAuth || typeof SUAuth.client !== 'function' || !SUAuth.client()) return null;
    o = { residents: rs, rows: [], assign: [] };
    for (i = 0; i < dates.length; i += 31) {
      var r = null;
      try { r = await SUAuth.client().rpc('kintai_ext_visits_get', { p_days: dates.slice(i, i + 31) }); } catch (e) { return { why: 'net' }; }
      if (r.error) return r.error.code === 'PGRST202' || r.error.code === '42883' ? null : { why: r.error.code === '42501' ? 'role' : 'net' };
      if (!r.data || r.data.ok !== true || !Array.isArray(r.data.rows) || !Array.isArray(r.data.assign)) return { why: 'net' };
      var old = dates.slice(0, i);   // 日をまたいで動かした行は、前の区切りでもう受け取っている
      o.rows = o.rows.concat(r.data.rows.filter(function (x) { return old.indexOf(x.d) < 0 && old.indexOf(x.pd) < 0; })); o.assign = o.assign.concat(r.data.assign);
    }
    return o;
  }

  async function run(jobs, notes) {
    var g = ++gen, days = [], i;
    kind = ''; res = null; out.textContent = '';
    if (jobs.length) out.appendChild(el('p', '', '照合しています…'));
    for (i = 0; i < jobs.length; i++) {
      var j = jobs[i], tb = null;
      if (!j.date) { notes.push('何日の実績か、日付を選んでください。'); continue; }
      try { (await j.read()).some(function (r) { var x = V.readTable(r); if (x.ok) tb = x; return x.ok; }); }
      catch (e) { if (g !== gen) return; notes.push(j.label + '：' + (WHY[e && e.message] || '読めませんでした。')); continue; }
      if (g !== gen) return;
      if (!tb) notes.push(j.label + '：見出し（利用者・開始・終了）が見つかりませんでした。実績の一覧のファイルか確かめてください。');
      else if (!tb.rows.length) notes.push(j.label + '：訪問の行がありませんでした。');
      else days.push({ date: j.date, act: tb });
    }
    days.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    TARGET = syncTarget();
    var px = null, pw = days.length ? loadPunch(days.map(function (d) { return d.date; }))['catch'](function () { return { why: 'net' }; }) : null;
    for (i = 0; i < days.length; i += 7) {
      var part = days.slice(i, i + 7), r = null;
      try { r = await fetchWeek(part.map(function (d) { return d.date; })); } catch (e) { /* 下で「読めなかった」と出す */ }
      if (i === 0) px = await pw;
      if (g !== gen) return;
      part.forEach(function (d) {
        var b = r && r.gotResponse ? r.data[d.date] : null;
        if (!b) { d.err = r && r.gotResponse && !r.hadError ? 'この日のワークスケジュールがありません。' : 'ワークスケジュールを読めませんでした。ログインと通信を確かめて、もう一度選んでください。'; return; }
        var p = V.planOf(b); d.loose = p.loose; d.fresh = r.fresh === true; d.r = px && !px.why ? V.withPunch(p.rows, d.act.rows, d.date, px) : V.compare(p.rows, d.act.rows);
      });
    }
    if (px && px.why) notes.push(px.why === 'role' ? '在宅の方の打刻は、勤怠の管理を許された人だけが見られるため、並べていません。予定と実績だけを比べました。' : '在宅の方の打刻を読めなかったので、並べていません。予定と実績だけを比べました。');
    var tw = days.filter(function (d) { return d.r && d.r.twins; })[0];
    if (tw) notes.push('同じ名前の方が2人以上いるため、打刻を並べられない在宅の方が' + tw.r.twins + '人います。');
    res = { days: days, notes: notes, punch: !!px && !px.why }; draw();
  }

  function cellOf(x, o) {   // o＝比べる相手（違う所だけ太い赤）
    var td = el('td'); if (!x) { td.textContent = '—'; return td; }
    var tm = V.hm(x.s) + '〜' + V.hm(x.e % 1440 === 0 ? 1440 : x.e > 1440 ? x.e - 1440 : x.e), k1 = V.svcKey(x.svc), k2 = o ? V.svcKey(o.svc) : '';
    add(td, el(o && (x.s !== o.s || x.e !== o.e) ? 'b' : 'span', o && (x.s !== o.s || x.e !== o.e) ? 'vr-d' : '', tm), document.createTextNode('　'),
      el(k1 && k2 && k1 !== k2 ? 'b' : 'span', k1 && k2 && k1 !== k2 ? 'vr-d' : '', x.svc || ''), el('br'),
      el(o && x.staff && o.staff && !V.sameStaff(x.staff, o.staff) ? 'b' : 'span', o && x.staff && o.staff && !V.sameStaff(x.staff, o.staff) ? 'vr-d' : '', x.staff || '職員の記載なし'));
    return td;
  }
  function md(k) { return +k.slice(5, 7) + '/' + +k.slice(8); }
  function punchCell(x) {
    var p = x.punch, td = el('td'); if (!p) { td.textContent = '—'; return td; }
    if (p.st === 'none' || p.st === 'out' || p.st === 'over') { td.textContent = p.st === 'none' ? '打刻なし' : p.st === 'out' ? '対象外（担当の職員なし）' : '対象外（日をまたぐ訪問）'; return td; }
    if (p.st === 'away') { td.textContent = md(p.to) + 'へ変更'; return td; }
    if (p.st === 'skip') { td.textContent = '中止'; return td; }
    var far = x.act && !x.act.stop && (p.s !== x.act.s || p.e !== x.act.e), k1 = V.svcKey(p.svc), k2 = x.act ? V.svcKey(x.act.svc) : '', bad = p.st === 'done' && k1 && k2 && k1 !== k2;
    add(td, el(far ? 'b' : 'span', far ? 'vr-d' : '', V.hm(p.s) + '〜' + V.hm(p.e)), document.createTextNode('　'), el(bad ? 'b' : 'span', bad ? 'vr-d' : '', p.svc || ''), el('br'),
      el('span', '', (p.st === 'done' ? '打刻済み' : '打刻なし') + (p.from ? '・' + md(p.from) + 'から変更' : p.mv ? '・予定を変更' : '')));
    return td;
  }
  function tableOf(list, first, kinds) {
    var tb = el('table'), hr = el('tr'), bd = el('tbody');
    (first ? ['日'] : []).concat(['入居者'], kinds ? ['違い'] : [], ['予定（ワークスケジュール）', '実績（ワイズマン）'], res.punch ? ['打刻（在宅の方だけ）'] : []).forEach(function (t) { var th = el('th', '', t); th.scope = 'col'; hr.appendChild(th); });
    list.forEach(function (x) {
      var tr = el('tr'), td = el('td');
      if (first) tr.appendChild(el('td', '', dayText(x.day)));
      tr.appendChild(el('td', '', (x.plan || x.act || x).name));
      if (kinds) { x.kinds.forEach(function (k) { td.appendChild(el('span', 'vr-k' + (/実績がない$|予定にない|のに/.test(k) ? ' ng' : ''), k)); }); tr.appendChild(td); }
      add(tr, cellOf(x.plan, x.act), cellOf(x.act, x.plan), res.punch ? punchCell(x) : null);
      bd.appendChild(tr);
    });
    return add(el('div', 'vr-sc'), add(tb, add(el('thead'), hr), bd));
  }
  function draw() {
    out.textContent = '';
    var same = 0, n = 0, cnt = {}, un = 0, loose = 0, stale = false;
    res.days.forEach(function (d) { if (!d.r) return; same += d.r.same; n += d.r.diffs.length; un += d.r.unread; loose += d.loose; if (!d.fresh) stale = true; d.r.diffs.forEach(function (x) { x.kinds.forEach(function (k) { cnt[k] = (cnt[k] || 0) + 1; }); }); });
    res.notes.forEach(function (t) { out.appendChild(el('p', 'vr-warn', t)); });
    if (!res.days.length) return;
    if (stale) out.appendChild(el('p', 'vr-warn', 'ワークスケジュールを Google から読みました。最新でないことがあります。'));
    if (res.days.some(function (d) { return d.r; })) out.appendChild(el('p', 'vr-sum', n ? '違う訪問が' + n + '件あります（合っている訪問 ' + same + '件）' : '違いはありません（合っている訪問 ' + same + '件）'));
    var chips = el('div', 'vr-row'), ks = Object.keys(cnt);
    if (ks.length > 1) [''].concat(ks).forEach(function (k) { var b = button(k ? k + ' ' + cnt[k] : 'すべて ' + n, '', function () { kind = k; draw(); }); b.setAttribute('aria-pressed', String(kind === k)); chips.appendChild(b); });
    if (chips.firstChild) out.appendChild(chips);
    res.days.forEach(function (d) {
      var list = d.r ? d.r.diffs.filter(function (x) { return !kind || x.kinds.indexOf(kind) >= 0; }) : [];
      if (d.r && !list.length) return;
      out.appendChild(el('h3', '', dayText(d.date) + (d.r ? '　' + list.length + '件' : '')));
      if (d.err) { out.appendChild(el('p', 'vr-warn', d.err)); return; }
      out.appendChild(tableOf(list, false, true));
    });
    var soft = []; res.days.forEach(function (d) { if (d.r && d.r.soft) d.r.soft.forEach(function (x) { x.day = d.date; soft.push(x); }); });
    if (soft.length && !kind) add(out, el('h3', 'vr-soft', '打刻がない訪問 ' + soft.length + '件（押し忘れかもしれません）'),
      el('p', '', '在宅の方の訪問で、予定と実績は合っていて、担当の職員の打刻だけが無いものです。事務所が打刻の修正で入れた分は、どの方の訪問か分からないため、ここに残ります。上の「違う訪問」には数えていません。'), tableOf(soft, true, false));
    var bad = res.days.reduce(function (s, d) { return s + d.act.bad; }, 0), tail = [];
    if (un) tail.push('区分を比べられなかった訪問 ' + un + '件（総合事業・自費など）');
    if (loose) tail.push('職員が決まっていない予定 ' + loose + '件は比べていません');
    if (bad) tail.push('時刻が読めなかった実績 ' + bad + '行は比べていません');
    if (tail.length) out.appendChild(el('p', 'vr-warn', tail.join('。') + '。'));
  }

  btn.addEventListener('click', function () { if (field()) { btn.hidden = true; return; } if (!dlg) build(); dlg.showModal(); });
})();
