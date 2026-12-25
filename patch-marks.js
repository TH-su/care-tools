/* patch-marks.js — 貼り薬カレンダーの「貼った印」の欄・予定日を過ぎても印の無い方の帯・未実施の一覧の印刷（2026-12-12 本人指示）
 * ════════════════════════════════════════════════════════════════
 * 代表者「推奨どおり」（2026-12-12）: 印は画面に新設して共通 DB（統合 0205）へ残す・数えるのは前日以前・札は現場の端末にも人数だけ。
 *   文・位置・並び・印刷の形は仮置き。
 * ・印を付ける・読むのはログインしている時だけ（現場・事務所・管理者）。役割はデータベースが決める（ここでは決めない）。
 *   印は通信がつながっている時だけ残す。送れなかった時は「残せませんでした」と出し、端末に送信待ちを作らない（新しい種類の送信待ちは作らない）。
 * ・数えるのはデータベース（patch_due_list）。ここは答えの形を確かめて（patch-due-calc.js）氏名を付けて出すだけ。
 * ・氏名は名簿から付ける。事務所PCは入居者マスタが書く共有名簿（su_residents_common・読むだけ）、無い時と現場の端末は
 *   SUResRead の名簿の口（officeOnly・現場は在籍者の7項目だけ）をメモリだけで読む（端末に残さない）。Google へは読みに行かない。
 *   名簿の口で読めない時（現場の端末の事務所・管理者のアカウントなど）は、印の欄に出る方の番号・氏名・居室だけの口
 *   （統合 0206 の patch_names）をメモリだけで読む。口が無い・断られた時は人数だけ（2026-12-12 本人指示）。
 *   現場の端末は姓だけで出す（切れ目は空白だけ・推測しない）。名簿に無い方は氏名を出さず人数だけ。
 * ・氏名は帯・印の欄・印刷の紙の中だけ（メニューの札は人数だけ・su-patch-due-badge.js）。氏名・印を端末に残さない。
 * ・遅れて届いた答えは世代（pmGen）で捨てる。端末の用途が変わった時も世代を進める。
 * ・口が無い（0205 の前）・ログインしていない時は欄ごと出さない（カレンダーと設定は今までどおり）。例外を外に出さない。
 */
(function () {
  'use strict';
  var D = window.PatchDue;
  var box = document.getElementById('pmBox');
  if (!D || !box || typeof Promise === 'undefined') return;
  var $ = function (id) { return document.getElementById(id); };
  var band = $('pmBand'), list = $('pmList'), msg = $('pmMsg'), sumE = $('pmSum'), prBtn = $('pmPrintBtn'), sheet = $('pmSheet');
  var ROSTER_KEY = 'su_residents_common';
  var REFRESH_MS = 5 * 60 * 1000, CALL_MS = 15000, CLEAR_MS = 3000;   /* CLEAR_MS: afterprint が来ない端末（iOS）の後片づけ。su-print.js の既定と同じ */
  var pmGen = 0, cur = null, busy = false, roster = null, rosterField = null, rosterKeep = false;

  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }
  function timeout(p, ms) {
    return Promise.race([p, new Promise(function (ok) { setTimeout(function () { ok({ late: true }); }, ms); })]);
  }
  function has(re) { return Array.prototype.some.call(document.scripts, function (sc) { return re.test(sc.getAttribute('src') || ''); }); }
  function load(src) {
    return new Promise(function (ok, ng) {
      var sc = document.createElement('script');
      sc.src = src; sc.onload = function () { ok(); }; sc.onerror = function () { ng(new Error('load')); };
      document.head.appendChild(sc);
    });
  }
  function wait(ready) {
    return new Promise(function (ok, ng) { var n = 0; (function tick() { if (ready()) return ok(); if (++n > 100) return ng(new Error('timeout')); setTimeout(tick, 100); })(); });
  }
  /* ログインの部品を読み込む（貼り薬カレンダーの記録者の確かめ pcAuthLoad と同じ版・同じ読み方） */
  function auth() {
    if (window.SUAuth) return Promise.resolve(window.SUAuth);
    var p = window.supabase ? Promise.resolve()
      : (has(/^supabase-js-/) ? wait(function () { return !!window.supabase; }) : load('supabase-js-2.112.4.js'));
    return p.then(function () {
      if (window.SUAuth) return;
      return has(/^su-auth\.js/) ? wait(function () { return !!window.SUAuth; }) : load('su-auth.js?v=2026-11-21');
    }).then(function () { return window.SUAuth || null; });
  }
  function hasLogin() {
    try { for (var i = 0; i < localStorage.length; i++) if (/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i) || '')) return true; } catch (e) { /* 読めなければ無い */ }
    return false;
  }
  /* ログインして現場・事務所・管理者の時だけ、データベースの口を呼ぶ部品を返す。
   * 答え: { c } 使える／{ off } ログインしていない・使えない役割（欄を出さない）／{ ng } 通信などで確かめられない（少し前の表示のまま）。
   * 確かめ全体を CALL_MS で打ち切る（返らないまま押せなくならないように）。 */
  function client() {
    if (!hasLogin()) return Promise.resolve({ off: true });
    return timeout(auth().then(function (A) {
      if (!A || !A.STATUS) return { off: true };
      return Promise.resolve(A.check()).then(function (st) {
        if (!st || st.status === A.STATUS.ERROR) return { ng: true };
        var ok = st.status === A.STATUS.OK && ['field', 'office', 'admin'].indexOf(st.role) >= 0;
        return ok ? { c: A.client() } : { off: true };
      });
    }), CALL_MS).then(function (x) { return x && !x.late && (x.c || x.off || x.ng) ? x : { ng: true }; }, function () { return { ng: true }; });
  }
  function noFn(err) {
    var c = String(err && err.code || ''), m = String(err && err.message || '');
    return c === 'PGRST202' || c === '42883' || /Could not find the function/.test(m);
  }

  /* ── 名簿（メモリだけ）── */
  function rosterLocal() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(ROSTER_KEY) || 'null'); } catch (e) { o = null; }
    var src = o && Array.isArray(o.residents) ? o.residents : [];
    return toRoster(src.map(function (r) { return r && { id: r.masterId, name: r.name, room: r.room, active: r.active }; }));
  }
  function toRoster(src) {
    var out = [], seen = {};
    (src || []).forEach(function (r) {
      if (!r || typeof r !== 'object' || r.active === false) return;
      var id = r.id == null ? '' : String(r.id).trim(), name = r.name == null ? '' : String(r.name).trim();
      if (!id || !name || id.length > 40 || seen[id]) return;
      seen[id] = true;
      out.push({ id: id, name: name, room: r.room == null ? '' : String(r.room).trim() });
    });
    out.sort(function (a, b) {
      var ra = parseInt(a.room, 10), rb = parseInt(b.room, 10);
      if (isFinite(ra) && isFinite(rb) && ra !== rb) return ra - rb;
      return a.room < b.room ? -1 : (a.room > b.room ? 1 : 0);
    });
    return out;
  }
  /* 名簿は端末の用途ごとに1回だけ読み、ページを開いている間メモリに置く（storage の出来事で捨てる）。共有名簿は毎回読む（端末の中だけ） */
  function loadRoster(gen) {
    var field = isField();
    var local = field ? [] : rosterLocal();
    if (local.length) { roster = local; rosterField = field; rosterKeep = true; return Promise.resolve(local); }
    if (roster && rosterKeep && rosterField === field) return Promise.resolve(roster);
    /* Google へは読みに行かない（読めなければ氏名なしで人数だけ出す） */
    var noGas = function () { return Promise.resolve(null); };
    var viaRead = (!window.SUResRead || typeof window.SUResRead.call !== 'function') ? Promise.resolve([]) :
      timeout(Promise.resolve(window.SUResRead.call({ action: 'getRoster' }, noGas, { screen: 'patch-calendar', officeOnly: true })), CALL_MS)
        .then(function (j) { return j && !j.late && Array.isArray(j.roster) ? toRoster(j.roster) : []; }, function () { return []; });
    return viaRead.then(function (rs) {
      if (gen !== pmGen || isField() !== field) return [];
      /* 名簿の口で読めない時（現場の端末の事務所・管理者のアカウント・切り替える前の施設など）は、印の欄に出る方の
         番号・氏名・居室だけの口（統合 0206 の patch_names）で読む。口が無い・断られた時は今までどおり人数だけ（2026-12-12 本人指示） */
      if (rs.length) { roster = rs; rosterField = field; rosterKeep = true; return rs; }
      /* 氏名だけの口は「読んだ時点で貼り薬の設定がある方」だけなので控えに置かず、読み直すたびに読む
         （開いたまま新しく設定した方が「名簿で見つからない方」のまま残らないように・反証レビュー 2026-12-12） */
      return namesRoster(gen, field).then(function (ns) {
        if (gen !== pmGen || isField() !== field) return [];
        if (ns.length) { roster = ns; rosterField = field; rosterKeep = false; }
        return ns;
      });
    });
  }
  function namesRoster(gen, field) {
    return client().then(function (x) {
      if (!x || !x.c || gen !== pmGen || isField() !== field) return [];
      return timeout(Promise.resolve(x.c.rpc('patch_names')), CALL_MS).then(function (r) {
        if (!r || r.late || r.error || !r.data || r.data.ok !== true || !Array.isArray(r.data.rows)) return [];
        return toRoster(r.data.rows);
      });
    }).catch(function () { return []; });
  }

  /* ── 描く ── */
  function txt(tag, cls, s) { var n = document.createElement(tag); if (cls) n.className = cls; if (s != null) n.textContent = s; return n; }
  function who(it) { return (it.room ? it.room + '　' : '') + it.label; }
  function days(a) { return a.map(D.md).join('・'); }
  function show(text, ng, undo) {
    msg.textContent = text || '';
    msg.className = 'msg' + (ng ? ' ng' : '');
    if (text && undo) msg.appendChild(btn(undo.label, false, undo.fn));
    msg.hidden = !text;
  }
  function drawBand(p) {
    var n = p.late.length + p.lateUnknown;
    band.textContent = '';
    band.className = 'hint warn pmband noprint';
    if (!n) { band.hidden = true; return; }
    band.appendChild(document.createTextNode('貼り替えの予定日を過ぎても印の無い方が ' + n + '人 います：'));
    var parts = p.late.map(function (it) { return who(it) + '（' + days(it.miss) + '）'; });
    if (p.lateUnknown) parts.push('名簿で見つからない方 ' + p.lateUnknown + '人');
    band.appendChild(document.createTextNode(parts.join('、')));
    band.hidden = false;
  }
  function btn(label, pri, fn) {
    var b = txt('button', 'btn' + (pri ? ' pri' : ''), label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function drawList(p) {
    list.textContent = '';
    var rows = p.todo.concat(p.done, p.stop, p.later, p.untracked).filter(function (it, i, a) { return a.indexOf(it) === i; });
    var order = {};
    p.late.concat(rows).forEach(function (it) { order[it.id] = it; });
    var all = Object.keys(order).map(function (k) { return order[k]; });
    var pos = {};
    (roster || []).forEach(function (r, i) { pos[r.id] = i; });
    all.sort(function (a, b) { return (pos[a.id] || 0) - (pos[b.id] || 0); });
    all.forEach(function (it) {
      var li = txt('li', 'pm-row');
      li.appendChild(txt('span', 'pm-nm', who(it)));
      var st = it.today === 'done' ? '今日：貼った' : (it.today === 'stop' ? '貼るのをやめています'
        : (it.today === 'notyet' ? '開始日がまだ先です（数えていません）' : '今日：まだ'));
      if (it.miss.length) st += '／印の無い日：' + days(it.miss);
      if (!it.tracked && it.today !== 'notyet') st += '（まだ数えていません）';
      li.appendChild(txt('span', 'pm-st' + (it.miss.length ? ' late' : ''), st));
      var bs = txt('span', 'pm-bs');
      var today = cur.today;
      if (it.today === 'done') bs.appendChild(btn('今日の印を取り消す', false, function () { put(it, today, 'undo'); }));
      else bs.appendChild(btn(it.today === 'stop' ? '今日 貼った（また数える）' : '今日 貼った', true, function () { put(it, today, 'done'); }));
      /* 取り消した貼った日（undoneDays）も付け直せる。数え始めの日・やめた後の日を取り消すと印なしに出ないため（統合 0207） */
      it.miss.concat(it.undoneDays.filter(function (d) { return it.miss.indexOf(d) < 0; })).sort().forEach(function (d) {
        bs.appendChild(btn(D.md(d) + ' 貼った', false, function () { put(it, d, 'done'); }));
      });
      /* 前の日の「貼った」の印も7日前まで後から取り消せる（統合 0207 の doneDays・押した後に「元に戻す」を1回出す・本人指示 2026-12-12） */
      if (it.doneDays.length) {
        var pg = txt('span', 'pm-past', '前の日の貼った印を取り消す：');
        it.doneDays.forEach(function (d) {
          var b = btn(D.md(d), false, function () { put(it, d, 'undo'); });
          b.setAttribute('aria-label', D.md(d) + ' の貼った印を取り消す');
          pg.appendChild(b);
        });
        bs.appendChild(pg);
      }
      /* やめた印は、印の無い最初の日から付けられる（入院に後から気づいた時・その日から次に貼るまで数えない） */
      /* 今日すでに貼った方には「やめた」を出さない（今日の貼った印を上書きしないため。やめる時は今日の印を取り消してから） */
      if (it.today !== 'stop' && it.today !== 'done') {
        var from = it.miss.length ? it.miss[0] : today;
        bs.appendChild(btn(from === today ? '貼るのをやめた' : D.md(from) + ' から貼るのをやめた', false, function () { put(it, from, 'stop'); }));
      } else if (it.stopDay) {
        var sd = it.stopDay;
        bs.appendChild(btn((sd === today ? '今日' : D.md(sd)) + ' のやめた印を取り消す', false, function () { put(it, sd, 'undo'); }));
      }
      if (busy) Array.prototype.forEach.call(bs.querySelectorAll('button'), function (b) { b.disabled = true; });
      li.appendChild(bs);
      list.appendChild(li);
    });
    var unk = cur ? cur.rows.filter(function (x) { return !all.some(function (it) { return it.id === x.id; }); }).length : 0;
    if (unk) list.appendChild(txt('li', 'pm-row pm-unk', '名簿で見つからない方が ' + unk + '人 います（氏名が分からないため、ここでは印を付けられません）。'));
    if (!all.length && !unk) list.appendChild(txt('li', 'pm-row pm-unk', '貼り替えの設定がある方はいません。'));
    sumE.textContent = '今日まだ ' + (p.todo.length + p.todoUnknown) + '人・予定日を過ぎて印なし ' + (p.late.length + p.lateUnknown) + '人';
  }
  function draw() {
    if (!cur) return;
    var p = D.plan(cur, roster || [], isField());
    drawBand(p);
    drawList(p);
    box.hidden = false;
    return p;
  }

  function bandNg() {
    band.textContent = '';
    band.className = 'hint warn pmband noprint';
    band.appendChild(document.createTextNode('貼った印を読めませんでした（通信を確かめてください）。'));
    band.appendChild(btn('読み直す', false, function () { if (!busy && !printing) refresh(); }));
    band.hidden = false;
  }

  /* ── 読む ── */
  function fetchList(gen) {
    return client().then(function (x) {
      if (gen !== pmGen) return { stale: true };
      if (!x.c) return x;
      return timeout(Promise.resolve(x.c.rpc('patch_due_list')), CALL_MS).then(function (r) {
        if (gen !== pmGen) return { stale: true };
        if (!r || r.late) return { ng: true };
        if (r.error) return noFn(r.error) ? { off: true } : { ng: true };
        var l = D.normList(r.data);
        return l ? { list: l } : { ng: true };
      });
    }).catch(function () { return { ng: true }; });
  }
  function refresh() {
    var gen = ++pmGen;
    return fetchList(gen).then(function (x) {
      if (x.stale || gen !== pmGen) return false;
      if (x.off) { cur = null; box.hidden = true; band.hidden = true; return false; }
      if (x.ng) {
        if (cur) show('今の印を読み直せませんでした。少し前の表示です。', true);
        else bandNg();   /* 初めの読み込みが通信で失敗した時は、欄の代わりに帯で知らせて読み直せるようにする */
        return false;
      }
      cur = x.list;
      return loadRoster(gen).then(function () {
        if (gen !== pmGen) return false;
        draw();
        if (!busy) show('');
        return true;
      });
    });
  }

  /* ── 印を付ける（通信がつながっている時だけ・送信待ちは作らない）── */
  var ERR = {
    noplan: 'この方は貼り替えの設定がまだ共通の保存先にありません。事務所PCで開始日を保存してから付けてください。',
    badday: 'この日の印は付けられません（今日と7日前までだけ付けられます）。画面を読み込み直してください。'
  };
  function put(it, day, state, isBack) {
    if (busy || !cur || printing) return;
    busy = true;
    Array.prototype.forEach.call(list.querySelectorAll('button'), function (b) { b.disabled = true; });
    show('送っています…');
    var asked = cur.today;
    client().then(function (x) {
      if (x.off) return { error: 'login' };
      if (!x.c) return null;
      return timeout(Promise.resolve(x.c.rpc('patch_mark_put', { p_id: it.id, p_day: day, p_state: state })), CALL_MS);
    }).catch(function () { return null; }).then(function (r) {
      var d = r && !r.late && !r.error ? r.data : null;
      var ok = d && d.ok === true;
      var text = ok ? (isBack === 'redo' ? D.md(day) + ' の印を元に戻しました。'
        : isBack && state !== 'undo' ? D.md(day) + ' の印を取り消し、前の印に戻しました。'
        : state === 'undo' ? D.md(day) + ' の印を取り消しました。'
          : (state === 'stop' ? D.md(day) + ' から貼るのをやめた印を残しました。' : D.md(day) + ' の貼った印を残しました。'))
        : (r && r.error === 'login' ? 'ログインしてから印を付けてください。'
          : (d && ERR[d.error]) || '印を残せませんでした。通信を確かめて、もう一度押してください（この端末には控えていません）。');
      /* 日付が変わってから前の日の画面で［今日］を押した時は、前の日の印になったことをそのまま知らせる */
      if (ok && day === asked && typeof d.today === 'string' && d.today !== asked) text += '（日付が変わっていました。今日の分はもう一度押してください）';
      /* 押し間違えた時にすぐ戻せるように、残した印の取り消しを1回だけ出す */
      /*   戻す先は、その日にもともとあった印（prev）。無ければ取り消し。その日の前の印まで消さない */
      var back = ok && (d.prev === 'done' || d.prev === 'stop') ? d.prev : 'undo';
      /*   取り消した時も、取り消す前の印（prev）があれば「元に戻す」を1回出す（前の日の取り消しの押し間違いを戻せるように） */
      var undo = !ok || d.unchanged || isBack ? null
        : state !== 'undo' ? { label: '取り消す', fn: function () { put(it, day, back, true); } }
          : (d.prev === 'done' || d.prev === 'stop') ? { label: '元に戻す', fn: function () { put(it, day, d.prev, 'redo'); } } : null;
      return refresh().then(function () { busy = false; if (cur) draw(); show(text, !ok, undo); });
    }).then(null, function () { busy = false; if (cur) draw(); show('印を残せませんでした。もう一度押してください。', true); });
  }

  /* ── 未実施の一覧の印刷（その日の終わり用）── */
  function row(cells, head) {
    var tr = document.createElement('tr');
    cells.forEach(function (c) { tr.appendChild(txt(head ? 'th' : 'td', null, c)); });
    return tr;
  }
  function section(title, heads, items) {
    var f = document.createDocumentFragment();
    f.appendChild(txt('h3', null, title));
    if (!items.length) { f.appendChild(txt('p', 'pm-none', 'いません')); return f; }
    var t = document.createElement('table');
    t.appendChild(row(heads, true));
    items.forEach(function (c) { t.appendChild(row(c)); });
    f.appendChild(t);
    return f;
  }
  function buildSheet(p) {
    var body = $('pmSheetBody');
    body.textContent = '';
    var tm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cur.today);
    $('pmSheetDay').textContent = tm ? (+tm[1]) + '年' + (+tm[2]) + '月' + (+tm[3]) + '日' : '';
    body.appendChild(section('今日まだ貼った印の無い方（' + D.md(cur.today) + '）', ['居室', '氏名', '確認'],
      p.todo.map(function (it) { return [it.room, it.label, '□']; })));
    if (p.todoUnknown) body.appendChild(txt('p', 'pm-none', 'ほかに名簿で見つからない方 ' + p.todoUnknown + '人'));
    body.appendChild(section('貼り替えの予定日を過ぎても印の無い方', ['居室', '氏名', '印の無い日'],
      p.late.map(function (it) { return [it.room, it.label, days(it.miss)]; })));
    if (p.lateUnknown) body.appendChild(txt('p', 'pm-none', 'ほかに名簿で見つからない方 ' + p.lateUnknown + '人'));
    if (p.stop.length) body.appendChild(txt('p', 'pm-none', '貼るのをやめている方 ' + p.stop.length + '人（この一覧には数えていません）'));
    var t = new Date();
    body.appendChild(txt('p', 'pm-foot', t.getHours() + '時' + ('0' + t.getMinutes()).slice(-2) + '分 の共通の保存先の印で作りました。印刷した後に付けた印は入っていません。'));
  }
  var printing = false;
  function printList() {
    if (printing || busy) return;
    printing = true;
    show('今の印を読み直しています…');
    refresh().then(function (ok) {
      if (!ok || !cur) { printing = false; show('今の印を読めなかったため、印刷を止めました。通信を確かめて、もう一度押してください。', true); return; }
      var p = D.plan(cur, roster || [], isField());
      buildSheet(p);
      var go = function () {
        printing = false;
        show('');
        document.documentElement.classList.add('pm-printing');
        stopSync();   /* 現場の端末の印刷の止めの印を外す（beforeprint が来ない端末でも一覧が白紙にならないように） */
        try { if (window.SUPrint && SUPrint.fillHeads) SUPrint.fillHeads(sheet); } catch (e) { /* 施設名が入らなくても一覧は刷れる */ }
        window.print();
        clearTimeout(endTimer);
        endTimer = setTimeout(endPrint, CLEAR_MS);
      };
      var ng = function (m) { printing = false; show(m || '施設情報が読めないため、印刷を止めました。', true); };
      if (window.SUPrint && typeof SUPrint.facGate === 'function') SUPrint.facGate(go, ng); else go();
    }).then(null, function () { printing = false; });
  }
  /* 貼り薬カレンダーの印刷の止め（pcFieldStopSync）を、一覧の印を付け外しした後に付け直す */
  function stopSync() { try { if (typeof window.pcFieldStopSync === 'function') window.pcFieldStopSync(); } catch (e) { /* 止めの印は印刷の前後でも付け直される */ } }
  var endTimer = 0;
  function endPrint() {
    var h = document.documentElement;
    if (!h.classList.contains('pm-printing')) return;
    h.classList.remove('pm-printing');
    stopSync();
  }
  window.addEventListener('afterprint', endPrint);
  prBtn.addEventListener('click', printList);

  /* ── 読み直しのきっかけ ── */
  refresh();
  setInterval(function () { if (!document.hidden && !busy && !printing) refresh(); }, REFRESH_MS);
  /* 画面に戻った時は名簿も読み直す（その間に入居した方を出すため） */
  document.addEventListener('visibilitychange', function () { if (!document.hidden && !busy && !printing) { roster = null; refresh(); } });
  window.addEventListener('storage', function (e) {
    if (!e || e.key === null || e.key === 'su_device_role' || e.key === ROSTER_KEY || /^sb-[a-z0-9]+-auth-token$/.test(String(e.key))) { roster = null; if (!busy && !printing) refresh(); }
  });
  /* 出来事から届いた変更の帯（su-res-event.js）が氏名を引く口（メモリの名簿だけ・2026-12-23） */
  function whoOf(id) { var h = null; (roster || []).forEach(function (r) { if (r.id === String(id)) h = r; }); return h ? { name: h.name, room: h.room } : null; }
  window.PatchMarks = { refresh: refresh, who: whoOf, _plan: function () { return cur && D.plan(cur, roster || [], isField()); } };
})();
