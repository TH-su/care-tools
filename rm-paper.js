/* rm-paper.js — 入居者マスタの「📁 書類の台帳」の窓（2026-12-26 本人の依頼・提案書の3番「書類と期限の台帳」・文と位置は仮置き）
 *
 * 何をする: 入居者ごとにあるべき書類のうち、届いていない物・期限の近い物・そろっていない物だけを出す。4つの表示:
 *   動く書類     … 期限の30日前から。証の期限と個別機能訓練計画書の期限も、それぞれの口を読んで並べるだけ（ここでは直さない）。下に居宅へ聞く文の下書き
 *   提供票       … 月ごと・居宅ごとに「届いた」を押す（居宅の分をまとめて押せる）
 *   書類ごとに入れる … ケアプラン・モニタリング・契約書などを、全員の表で入れてまとめて保存する
 *   全員の表     … 入居者×書類の見るだけの表
 * だれに: 事務所PCで、事務所か管理者がログインしている時だけ。現場のアカウントと現場の端末にはボタンも中身も出さず、口も呼ばない（入口と条件は rm-lazy.js の RmPaper）。
 * 保存先: 共通 DB（統合 0268）の res_paper_list・res_paper_put だけ。送るのは入居者の番号・書類の種類・月・日付・状態だけ（氏名・居宅の名前は送らない）。
 *   読むだけの口: res_ins_list（証の期限）・carelog_training_due_index（計画書の期限）。読めなくても台帳は使える（読めないと出す）。
 * 端末に残さない: 氏名・居宅・日付はメモリだけ（localStorage・sessionStorage・URL・console に出さない）。外部の AI へ送らない。印刷しない。
 *   居宅へ聞く文は画面の中で決まった文を組むだけで、送るのは人（［写す］はクリップボードへ写すだけ）。
 * 断られた時に「保存しました」と出さない。確かめられない時はそう書く。
 * 決まりは res-paper-calc.js（先に読む）。画面の部品の名前（getDeviceRole・devGen・msAuthLoad_・roster・navEnter・navLeave・toast）を使う。
 * 試験は check/unit/rm_paper_test.js・check/res_paper_e2e.mjs。 */
(function () {
  'use strict';
  if (window.RmLazy && window.RmLazy.has && window.RmLazy.has('paper')) return;   // 2回目に動いた時は何もしない
  var C = window.ResPaperCalc, D = window.ResInsCalc;
  if (!C || !D) return;
  var st = null, gen = 0, opener = null;
  var TABS = [['due', '動く書類'], ['tei', '提供票'], ['in', '書類ごとに入れる'], ['all', '全員の表']];
  var INK = ['plan', 'mon'].concat(C.DEALS);

  function el(id) { return document.getElementById(id); }
  function h(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function dgNow() { return typeof devGen !== 'undefined' ? devGen : 0; }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('書類の台帳: ' + where, e && (e.code || e.name) || 'error'); } catch (x) { /* 記録できなくても止めない */ }
  }
  /* 1回の通信に時計を付ける（返らない時に「保存しています…」のまま止まらないように・rm-ins.js と同じ） */
  var CALL_MS = 20000;
  function rpc(name, args) {
    var tm = null;
    var timer = new Promise(function (ok, ng) { tm = setTimeout(function () { var e = new Error('時間切れ'); e.name = 'AbortError'; ng(e); }, CALL_MS); });
    var p = msAuthLoad_().then(function () { return window.SUAuth.client().rpc(name, args || {}); });
    return Promise.race([p, timer]).then(function (r) { clearTimeout(tm); if (r && r.error) throw r.error; return r ? r.data : null; }, function (e) { clearTimeout(tm); throw e; });
  }
  /* 端末の時計で見た日本の今日。窓を開いたまま日をまたいだかを見分けるためだけに使う（保存する日付は共通 DB の today） */
  function jst() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); }
  function denied(e) { var c = e && e.code; return c === '42501' || c === 'PGRST301' || (e && (e.status === 401 || e.status === 403)); }
  function who(rid) {
    var list = typeof roster !== 'undefined' && Array.isArray(roster) ? roster : [];
    for (var i = 0; i < list.length; i++) { var r = list[i]; if (r && r.id != null && String(r.id) === rid) return { name: String(r.name || ''), room: String(r.room == null ? '' : r.room) }; }
    return { name: '', room: '' };
  }
  function nameOf(rid) { return who(rid).name || '（名簿に無い方・No.' + rid + '）'; }
  function confirmAsk(msg) {
    try { if (window.SUDialog && typeof window.SUDialog.confirm === 'function') return Promise.resolve(window.SUDialog.confirm(msg)); } catch (e) { note('確かめの窓', e); }
    return Promise.resolve(window.confirm(msg));
  }

  /* ── 窓 ── */
  function isOpen() { var m = el('mPaper'); return !!(m && m.classList.contains('on')); }
  function purge() { gen++; st = null; }
  function open() {
    if (!live() || isOpen()) return;
    var m = el('mPaper'); if (!m) return;
    opener = document.activeElement;
    /* V: 読んだ台帳・cert／train: ほかの画面の期限（null＝読めない）・f: 直している入力（鍵→{f, rev}）・err: 1行の断り・busy: 保存中 */
    st = { loading: true, msg: '', V: null, cert: [], train: [], tab: 'due', kind: 'plan', ym: '', f: {}, err: {}, busy: false, smsg: null, tmsg: null, ask: '', day: '' };
    m.classList.add('on');
    try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ }
    try { el('mPaperH').focus(); } catch (e) { /* そのまま */ }
    load(false);
  }
  function shut(fromPop) {
    var m = el('mPaper'); if (!m) return true;
    gen++; st = null; m.classList.remove('on');
    var b = el('ppBody'); if (b) b.innerHTML = '';
    try { if (!fromPop && el('sc-list') && el('sc-list').classList.contains('on') && typeof navLeave === 'function') navLeave(); } catch (e) { /* そのまま */ }
    try { var fb = (opener && opener.focus && document.contains(opener)) ? opener : el('paperOpen'); if (fb && fb.focus) fb.focus(); } catch (e) { /* そのまま */ }
    try { if (window.RmPaper && typeof window.RmPaper.refresh === 'function') window.RmPaper.refresh(); } catch (e) { note('件数', e); }
    return true;
  }
  function reEnter() { try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ } }
  var CLOSE_ASK = '保存していない入力があります。閉じると消えます。閉じますか？';
  function close(fromPop) {
    if (!isOpen()) return true;
    var S = st;
    if (S && S.busy) { if (typeof toast === 'function') toast('保存しています。終わるまでお待ちください。'); if (fromPop) reEnter(); return false; }
    if (!S || !dirtyKeys(S).length) return shut(fromPop);
    if (fromPop) { if (window.confirm(CLOSE_ASK)) return shut(true); reEnter(); return false; }   // 「戻る」はブラウザの窓で聞く（rm-ins.js と同じ）
    confirmAsk(CLOSE_ASK).then(function (ok) { if (ok && st === S && !S.busy) shut(false); });
    return false;
  }

  /* ── 読む ── keep: 保存の後の読み直し（画面と入力を残す） */
  function load(keep) {
    var S = st; if (!S) return Promise.resolve(false);
    var my = ++gen, dg = dgNow(), day = jst();
    function ok() { return st === S && my === gen && dg === dgNow() && live(); }
    if (!keep) { S.loading = true; S.msg = ''; S.f = {}; S.err = {}; S.smsg = null; S.tmsg = null; paint(); }
    /* 証の期限・計画書の期限は、読めなくても台帳を出す */
    function side(name) { return rpc(name).then(function (d) { return d; }, function (e) { note(name, e); return null; }); }
    var jobs = [rpc('res_paper_list')].concat(keep ? [] : [side('res_ins_list'), side('carelog_training_due_index')]);
    return Promise.all(jobs).then(function (r) {
      if (!ok()) return false;
      var V = C.norm(r[0]);
      if (!V) throw new Error('形');
      sortPeople(V);
      if (keep) prune(S);   // 元に戻しただけの行は捨ててから替える（ほかの人の直しの後に「変えた」としてよみがえらないように）
      S.V = V; S.day = day;
      if (!keep) { S.cert = C.certItems(r[1]); S.train = C.trainItems(r[2], V); }
      if (C.months(V.today).indexOf(S.ym) < 0) S.ym = C.firstMonth(V.today);
      S.loading = false; paint();
      return true;
    }).catch(function (e) {
      if (st !== S || my !== gen) return false;
      note('読み込み', e);
      S.loading = false;
      if (keep) S[S.tab === 'tei' ? 'tmsg' : 'smsg'] = { err: true, t: ((S.tab === 'tei' ? S.tmsg : S.smsg) || { t: '' }).t + '一覧を新しくできませんでした。「読み直す」を押してください。' };
      else S.msg = denied(e) ? '事務所か管理者のログインを確かめられませんでした。ログインし直してから、もう一度開いてください。' : '読み込めませんでした。通信を確かめて「読み直す」を押してください。';
      paint();
      return false;
    });
  }
  function sortPeople(V) { V.people.sort(function (a, b) { var x = who(a.rid).room, y = who(b.rid).room; return x < y ? -1 : x > y ? 1 : a.rid < b.rid ? -1 : a.rid > b.rid ? 1 : 0; }); }
  /* 窓を開いたまま日をまたいだ時は、入力を残して読み直してから続ける（前の日の日付で保存しない） */
  function crossed(S) { return !!(S && S.V && S.day && !S.loading && !S.busy && S.day !== jst()); }
  function fresh(S, go) { if (!crossed(S)) return go(); load(true).then(function (ok) { if (ok && st === S && !S.busy) go(); }); }
  function reload() {
    var S = st; if (!S || S.busy || S.loading) return;
    if (!dirtyKeys(S).length) return load(false);
    confirmAsk('保存していない入力があります。読み直すと消えます。読み直しますか？').then(function (ok) { if (ok && st === S && !S.busy) load(false); });
  }

  /* ── 入力（書類ごとに入れる）── */
  function rowOf(S, kind, rid, ym) { return S.V.rows[C.key(rid, kind, ym || '')] || null; }
  function formOf(S, kind, rid) { var k = C.key(rid, kind, ''); return S.f[k] ? S.f[k].f : C.formOf(rowOf(S, kind, rid)); }
  /* 直し始めた時の版を持つ（後から読み直しても、ほかの人の直しを黙って上書きしない） */
  function edit(S, kind, rid) {
    var k = C.key(rid, kind, ''), r = rowOf(S, kind, rid);
    if (!S.f[k]) S.f[k] = { f: C.formOf(r), rev: r ? r.rev : null, kind: kind, rid: rid };
    return S.f[k];
  }
  function dirtyKeys(S) { return S.V ? Object.keys(S.f).filter(function (k) { var x = S.f[k]; return x.half || !C.same(x.kind, x.f, C.formOf(rowOf(S, x.kind, x.rid))); }) : []; }
  function prune(S) { var d = dirtyKeys(S); Object.keys(S.f).forEach(function (k) { if (d.indexOf(k) < 0) delete S.f[k]; }); }
  /* 日付が途中までの欄（ブラウザは空と答える）。空として保存すると記録が消えるので、前の日付に戻して知らせる */
  function halves(S) {
    var b = el('ppBody'); if (!b) return [];
    return Array.prototype.filter.call(b.querySelectorAll('input[type=date][data-pp-in]'), function (e) { return e.validity && e.validity.badInput; }).map(function (e) {
      var k = C.key(e.getAttribute('data-pp-in'), e.getAttribute('data-kd'), '');
      if (S.f[k]) S.f[k].half = false;
      S.err[k] = '日付が途中まででした。前の日付に戻したので、確かめて入れ直してください';
      return k;
    });
  }
  function setRow(S, kind, rid, ym, row) { var k = C.key(rid, kind, ym || ''); if (row) S.V.rows[k] = row; else delete S.V.rows[k]; }

  /* まとめて送る。items: [{rid, kind, ym?, …, rev}]。1件ずつの答えを each(i, 'ok'|'conflict'|'ng', 答え) へ渡す */
  function send(S, items, each) {
    var dg = dgNow(), i = 0;
    function next() {
      if (i >= items.length) return Promise.resolve();
      var part = items.slice(i, i + 200), at = i;
      i += part.length;
      return rpc('res_paper_put', { p_rows: part }).then(function (d) {
        if (st !== S || dg !== dgNow()) throw new Error('閉じた');
        if (!d || d.ok !== true || !Array.isArray(d.results) || d.results.length !== part.length) throw new Error('形');
        d.results.forEach(function (r, j) {
          var x = part[j];
          if (r && r.ok === true) {
            setRow(S, x.kind, x.rid, x.ym, x.del ? null : C.normRow({ rid: x.rid, kind: x.kind, ym: x.ym || '', got: x.got || '', until: x.until || '', st: x.st || '', na: x.na === true, rev: r.rev }));
            each(at + j, 'ok', r);
          } else if (r && x.del && r.error === 'notfound') { setRow(S, x.kind, x.rid, x.ym, null); each(at + j, 'ok', r); }   // もう無い行の取り消しは済み
          else if (r && r.error === 'conflict') { setRow(S, x.kind, x.rid, x.ym, C.normRow(r.row)); each(at + j, 'conflict', r); }
          else { note('保存', { code: r && r.error || '形' }); each(at + j, 'ng', r); }
        });
        return next();
      });
    }
    return next();
  }
  function sendFail(e) {
    note('保存', e);
    return denied(e) ? '事務所か管理者のログインを確かめられず、保存していません。' : '保存できたか確かめられませんでした。通信を確かめて、もう一度押してください。';
  }
  function save() {
    var S = st; if (!S || S.busy || !S.V) return;
    S.err = {};
    var half = halves(S), keys = dirtyKeys(S).filter(function (k) { return half.indexOf(k) < 0; }), bad = half.length, go = [];
    keys.forEach(function (k) { var w = C.check(S.f[k].kind, S.f[k].f, S.V.today); if (w) bad++; else go.push(k); });
    if (!go.length) { S.smsg = bad ? { err: true, t: '赤い字の所を直してください。' } : null; paint(); return; }
    var items = go.map(function (k) { var x = S.f[k], o = C.toSend(x.rid, x.kind, x.f); if (x.rev !== null) o.rev = x.rev; return o; });
    var done = 0, left = bad;
    S.busy = true; S.smsg = { t: '保存しています…' }; paint();
    send(S, items, function (i, how, r) {
      var k = go[i], x = S.f[k];
      if (how === 'ok') { delete S.f[k]; done++; return; }
      left++;
      if (how === 'conflict') { var n = rowOf(S, x.kind, x.rid); x.rev = n ? n.rev : null; S.err[k] = 'ほかの画面で先に変わっていました（今の保存: ' + (n ? C.cell(S.V, { rid: x.rid, care: true }, x.kind, '') : '記録なし') + '）。この入力で上書きする時は、もう一度保存を押してください'; }
      else S.err[k] = r && r.error === 'baddate' ? '日付を確かめてください' : r && r.error === 'notfound' ? '入居者マスタに見つかりません。「読み直す」を押してください' : '保存できませんでした。「読み直す」を押してください';
    }).then(function () {
      S.smsg = left ? { err: true, t: (done ? done + '件を保存しました。' : '') + '残り ' + left + '件は保存していません。赤い字を確かめてください。' } : { t: done + '件を保存しました。' };
      return true;
    }, function (e) { if (st !== S) return false; S.smsg = { err: true, t: (done ? done + '件を保存しました。' : '') + sendFail(e) }; return done > 0; }).then(function (re) {
      if (st !== S) return;
      S.busy = false; paint();
      if (re) load(true);   // 動く書類の並びを新しくする
    });
  }
  /* 提供票: 押した時にそのまま保存する。how: 'got' 届いた・'na' この月は要らない・'del' 取り消す */
  function tei(rids, how) {
    var S = st; if (!S || S.busy || !S.V) return;
    var ym = S.ym, items = rids.map(function (rid) {
      var r = rowOf(S, 'teikyo', rid, ym), o = { rid: rid, kind: 'teikyo', ym: ym };
      if (r) o.rev = r.rev;
      if (how === 'del') o.del = true; else if (how === 'na') o.na = true; else o.got = S.V.today;
      return o;
    });
    if (!items.length) return;
    var ng = 0, done = 0, act = document.activeElement, back = act && act.id && el('ppBody') && el('ppBody').contains(act) ? act.id : '';
    S.busy = true; S.tmsg = { t: '保存しています…' }; paint(back);
    send(S, items, function (i, how2) { if (how2 === 'ok') done++; else ng++; }).then(function () {
      S.tmsg = ng ? { err: true, t: 'ほかの画面で先に変わっていた分があり、' + ng + '件は保存していません。今の様子を確かめて、もう一度押してください。' } : { t: C.ymText(ym) + (how === 'del' ? 'を取り消しました。' : 'の ' + done + '名を保存しました。') };
      return true;
    }, function (e) { if (st !== S) return false; S.tmsg = { err: true, t: sendFail(e) }; return false; }).then(function (re) {
      if (st !== S) return;
      S.busy = false; paint(back);
      if (re) load(true);
    });
  }

  /* ── 描く ── */
  function msgHtml(m) { return m ? '<p class="pp-msg' + (m.err ? ' err' : '') + '" role="' + (m.err ? 'alert' : 'status') + '">' + h(m.t) + '</p>' : ''; }
  function nmHtml(rid) { var w = who(rid); return '<span class="pp-name">' + h(nameOf(rid)) + '</span>' + (w.room ? ' <span class="pp-room">' + h(w.room) + '</span>' : ''); }
  var LV = { over: '過ぎています', d7: '7日以内', d30: '30日以内', nodate: '予定日なし' };
  function dis(S) { return S.busy ? ' disabled' : ''; }

  function dueHtml(S) {
    var V = S.V, L = C.dueList(V, (S.cert || []).concat(S.train || [])), t = V.due.filter(function (x) { return x.kind === 'teikyo'; }), o = '';
    var yms = []; t.forEach(function (x) { if (yms.indexOf(x.ym) < 0) yms.push(x.ym); });
    yms.sort().forEach(function (ym) {
      o += '<p class="pp-line"><span><strong>' + h(C.ymText(ym)) + 'の提供票</strong> まだ届いていない方 ' + t.filter(function (x) { return x.ym === ym; }).length + '名</span> <button type="button" class="btn btn-gray" data-pp-ym="' + h(ym) + '">提供票を見る</button></p>';
    });
    if (L.length) {
      o += '<table class="pp-tbl pp-due"><thead><tr><th scope="col">いつまで</th><th scope="col">氏名・居室</th><th scope="col">書類</th><th scope="col"><span class="pp-sr">操作</span></th></tr></thead><tbody>' + L.map(function (x) {
        var btn = x.own ? '<button type="button" class="btn btn-gray" data-pp-go="' + h(x.kind) + '" data-pp-rid="' + h(x.rid) + '">入れる</button>'
          : x.kind === 'keikaku' ? '<a class="btn btn-gray" href="training-plan.html">計画書を開く</a>' : '<button type="button" class="btn btn-gray" data-pp-ins="1">証の期限を開く</button>';
        return '<tr class="pp-' + x.level + '"><td class="pp-c-end"><span class="pp-tag">' + LV[x.level] + '</span> ' + (x.end ? h(C.md(x.end)) + ' <span class="pp-note">' + h(D.daysText(x.days)) + '</span>' : '') + '</td>' +
          '<th scope="row" class="pp-c-nm">' + nmHtml(x.rid) + '</th><td class="pp-c-kd">' + h(C.LABEL[x.kind]) + (x.st ? ' <span class="pp-note">' + h(C.stText(x.st)) + '</span>' : '') + '</td><td class="pp-c-ac">' + btn + '</td></tr>';
      }).join('') + '</tbody></table>';
    } else if (!t.length) o += '<p class="pp-line">いま動く書類はありません。</p>';
    if (S.cert === null) o += '<p class="pp-warn">証の期限を読めませんでした。「読み直す」を押してください。</p>';
    if (S.train === null) o += '<p class="pp-warn">個別機能訓練計画書の期限を読めませんでした。計画書の画面で確かめてください。</p>';
    var B = C.blanks(V), noT = !Object.keys(V.rows).some(function (k) { return k.indexOf('teikyo|') === 0; });
    if (B.length || noT) {
      o += '<h3 class="pp-h">まだ記録が無い書類</h3><p class="pp-sub">1度入れると、期限の30日前からこの画面に出ます。</p><ul class="pp-blank">' + B.map(function (x) {
        return '<li><span>' + h(C.LABEL[x.kind]) + ' <strong>' + x.n + '名</strong></span> <button type="button" class="btn btn-gray" data-pp-go="' + h(x.kind) + '">入れる</button></li>';
      }).join('') + (noT ? '<li><span>提供票 <span class="pp-note">入れた月から毎月見張ります</span></span> <button type="button" class="btn btn-gray" data-pp-ym="' + h(S.ym) + '">入れる</button></li>' : '') + '</ul>';
    }
    return o + askHtml(S);
  }
  /* 居宅へ聞く文の下書き（送るのは人・［写す］だけ） */
  function askHtml(S) {
    var A = C.asks(S.V); if (!A.length) return '';
    var a = A.filter(function (x) { return x.key === S.ask; })[0] || A[0], me = '';
    try { if (window.SUFacility && SUFacility.ready()) { var fo = SUFacility.office('施設'); me = fo ? String(fo.formalName || fo.name || '') : ''; } } catch (e) { me = ''; }
    return '<h3 class="pp-h" id="ppAskH" tabindex="-1">居宅へ聞く文（下書き）</h3><p class="pp-sub">送りはしません。文を確かめて写し、メールやファックスで使ってください。</p>' +
      '<div class="pp-ask"><label class="pp-f"><span>居宅</span><select id="ppAsk">' + A.map(function (x) { return '<option value="' + h(x.key) + '"' + (x === a ? ' selected' : '') + '>' + h(x.name) + '（' + x.items.length + '件）</option>'; }).join('') + '</select></label>' +
      '<p class="pp-sub">' + (a.tel ? '電話 ' + h(a.tel) : '電話の登録なし') + '・' + (a.fax ? 'ファックス ' + h(a.fax) : 'ファックスの登録なし') + '</p>' +
      '<textarea id="ppAskT" rows="11" aria-label="居宅へ聞く文">' + h(C.askText(a, S.V, function (rid) { return who(rid).name; }, me)) + '</textarea><button type="button" class="btn btn-pri" id="ppCopy">写す</button></div>';
  }
  function teiHtml(S) {
    var G = C.offices(S.V, S.ym), all = 0, left = 0;
    G.forEach(function (o) { all += o.list.length; left += o.left; });
    var askable = Object.create(null); C.asks(S.V).forEach(function (a) { askable[a.key] = 1; });
    return '<div class="pp-tabs" role="group" aria-label="何月分">' + C.months(S.V.today).map(function (m) { return '<button type="button" class="pp-tab" data-pp-ym="' + h(m) + '" aria-pressed="' + (m === S.ym) + '"' + dis(S) + '>' + h(C.ymText(m)) + '</button>'; }).join('') + '</div>' +
      '<p class="pp-line" role="status"><strong>' + h(C.ymText(S.ym)) + '</strong> ' + (all ? (left ? 'まだ ' + left + '名／全 ' + all + '名' : '全 ' + all + '名 届きました') : '対象の方（要介護・要支援）がいません') + '</p>' + msgHtml(S.tmsg) +
      G.map(function (o, i) {
        var rest = o.list.filter(function (x) { return !x.row; }).length;
        return '<section class="pp-of' + (rest ? '' : ' pp-done') + '"><div class="pp-ofh"><h3>' + h(o.name || '居宅の登録が無い方') + ' <span class="pp-note">' + (rest ? 'まだ ' + rest + '名／' + o.list.length + '名' : o.list.length + '名 済み') + '</span></h3><span class="pp-act">' +
          (rest ? '<button type="button" class="btn btn-pri" id="ppAll_' + i + '" data-pp-all="' + h(o.key) + '"' + dis(S) + '>' + (rest === o.list.length ? '全員届いた' : '残り' + rest + '名も届いた') + '</button>' : '') +
          (rest && askable[o.key] ? '<button type="button" class="btn btn-gray" data-pp-ask="' + h(o.key) + '">聞く文</button>' : '') + '</span></div><ul>' +
          o.list.map(function (x, j) {
            var a = ' data-pp-rid="' + h(x.rid) + '"' + dis(S), id = 'ppT_' + i + '_' + j, nm = h(nameOf(x.rid));
            return '<li><span>' + nmHtml(x.rid) + '</span><span class="pp-act">' + (x.row ? '<span class="pp-ok">' + (x.row.na ? 'この月は要らない' : h(C.md(x.row.got)) + ' 届いた') + '</span><button type="button" class="btn btn-gray" id="' + id + '" data-pp-t="del"' + a + ' aria-label="' + nm + 'の記録を取り消す">取り消す</button>'
              : '<button type="button" class="btn btn-gray" id="' + id + '" data-pp-t="got"' + a + ' aria-label="' + nm + 'の提供票が届いた">届いた</button><button type="button" class="btn btn-gray" data-pp-t="na"' + a + ' aria-label="' + nm + 'はこの月は要らない">要らない</button>') + '</span></li>';
          }).join('') + '</ul></section>';
      }).join('');
  }
  function inPeople(S) { return S.V.people.filter(function (p) { return C.isDeal(S.kind) || p.care || rowOf(S, S.kind, p.rid); }); }
  function inRow(S, p, i) {
    var k = S.kind, f = formOf(S, k, p.rid), a = ' data-pp-in="' + h(p.rid) + '"' + dis(S), nm = nameOf(p.rid), deal = C.isDeal(k);
    function date(fld, label, off) { return '<td><span class="pp-lbl">' + label + '</span><input type="date" id="ppI_' + i + '_' + fld + '" data-k="' + fld + '" data-kd="' + k + '"' + a + (off ? ' disabled' : '') + ' aria-label="' + h(nm + '・' + label) + '" value="' + h(f[fld]) + '"></td>'; }
    var c = deal ? '<td><span class="pp-lbl">状態</span><select id="ppI_' + i + '_st" data-k="st"' + a + ' aria-label="' + h(nm + '・状態') + '">' + [['', '記録なし']].concat(C.ST, [['na', '対象外']]).map(function (x) { return '<option value="' + x[0] + '"' + (f.st === x[0] ? ' selected' : '') + '>' + h(x[1]) + '</option>'; }).join('') + '</select></td>' +
        date('until', '予定日', !f.st || f.st === 'done' || f.st === 'na')
      : date('got', k === 'plan' ? '届いた日' : 'いちばん新しく届いた日', f.na) + (k === 'plan' ? date('until', '目標の期間の終わり', f.na) : '') +
        '<td><label class="pp-chk"><input type="checkbox" id="ppI_' + i + '_na" data-k="na"' + a + (f.na ? ' checked' : '') + ' aria-label="' + h(nm + '・対象外') + '"> <span>対象外</span></label></td>';
    return '<tr id="ppR_' + i + '"><th scope="row" class="pp-c-nm">' + nmHtml(p.rid) + '</th>' + c + '<td class="pp-c-st" id="ppS_' + i + '" role="status">' + stHtml(S, p.rid) + '</td></tr>';
  }
  function stHtml(S, rid) {
    var k = C.key(rid, S.kind, ''), x = S.f[k];
    if (S.err[k]) return '<span class="pp-err">' + h(S.err[k]) + '</span>';
    if (x && x.half) return '<span class="pp-err">日付を最後まで入れてください</span>';
    if (!x || C.same(x.kind, x.f, C.formOf(rowOf(S, x.kind, rid)))) return '';
    var w = C.check(x.kind, x.f, S.V.today);
    return w ? '<span class="pp-err">' + h(w) + '</span>' : '<span class="pp-dirty">' + (C.toSend(rid, x.kind, x.f).del ? '保存すると、記録を取り消します' : '保存していません') + '</span>';
  }
  function inHtml(S) {
    var P = inPeople(S), k = S.kind, deal = C.isDeal(k), none = P.filter(function (p) { return !formOf(S, k, p.rid).st; }).length;
    var head = deal ? ['状態', '予定日（持参・署名）'] : k === 'plan' ? ['届いた日', '目標の期間の終わり', '<span class="pp-sr">対象外</span>'] : ['いちばん新しく届いた日', '<span class="pp-sr">対象外</span>'];
    return '<div class="pp-tabs" role="group" aria-label="書類の種類">' + INK.map(function (x) { return '<button type="button" class="pp-tab" data-pp-go="' + x + '" aria-pressed="' + (x === k) + '"' + dis(S) + '>' + h(C.LABEL[x]) + '</button>'; }).join('') + '</div>' +
      '<p class="pp-sub">' + (k === 'plan' ? '目標の期間の終わりは、ケアプランの第2表の短期目標か長期目標の終わりの日です。空のままなら、届いた日の1年後を期限にします。' : k === 'mon' ? '届いた日の6か月後を、次に届く目安にします。' : 'そろった方は「そろった」、足りない所がある方はその状態と、いつそろう予定かを入れます。') + '</p>' +
      (deal && none ? '<p class="pp-line"><span>記録の無い方 ' + none + '名</span> <button type="button" class="btn btn-gray" id="ppFill"' + dis(S) + '>まとめて「そろった」にする</button></p>' : '') +
      (P.length ? '<table class="pp-tbl pp-in"><thead><tr><th scope="col">氏名・居室</th>' + head.map(function (x) { return '<th scope="col">' + x + '</th>'; }).join('') + '<th scope="col"><span class="pp-sr">保存の様子</span></th></tr></thead><tbody>' + P.map(function (p, i) { return inRow(S, p, i); }).join('') + '</tbody></table>' : '<p class="pp-line">対象の方がいません。</p>') +
      '<div class="pp-foot"><button type="button" class="btn btn-pri" id="ppSave">保存</button><p class="pp-msg" id="ppSMsg" role="status"></p></div>';
  }
  function allHtml(S) {
    var V = S.V, ym = V.today.slice(0, 7), cols = C.KINDS;
    return '<p class="pp-sub">見るだけの表です。直す時は「書類ごとに入れる」か「提供票」で入れます。</p><div class="pp-scroll" tabindex="0" role="region" aria-label="全員の表"><table class="pp-tbl pp-all"><thead><tr><th scope="col">氏名・居室</th>' +
      cols.map(function (k) { return '<th scope="col">' + h(k === 'teikyo' ? C.ymText(ym) + 'の提供票' : C.LABEL[k]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      V.people.map(function (p) {
        return '<tr><th scope="row">' + nmHtml(p.rid) + '</th>' + cols.map(function (k) {
          var t = C.cell(V, p, k, k === 'teikyo' ? ym : ''), bad = V.due.some(function (x) { return x.rid === p.rid && x.kind === k && (k !== 'teikyo' || x.ym === ym); });
          return '<td class="' + (bad ? 'pp-bad' : t === '記録なし' || t === '－' || t === '対象外' ? 'pp-dim' : '') + '">' + h(t) + '</td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }
  function foot(S) {
    var b = el('ppSave'), m = el('ppSMsg'); if (st !== S || !b || !m) return;
    var n = dirtyKeys(S).length;
    b.disabled = S.busy || !n; b.textContent = n ? '変えた ' + n + '件を保存' : '保存';
    m.textContent = S.smsg ? S.smsg.t : n ? '保存していない入力があります。' : ''; m.className = 'pp-msg' + (S.smsg && S.smsg.err ? ' err' : '');
  }
  function paint(back) {
    var b = el('ppBody'), S = st, o = ''; if (!b || !S) return;
    halves(S);
    var ac = document.activeElement; back = back || (ac && ac.id && b.contains(ac) ? ac.id : '');
    if (S.loading) o = '<p class="pp-sub" role="status">読み込んでいます…</p>';
    else if (S.msg) o = '<p class="pp-msg err" role="alert">' + h(S.msg) + '</p>';
    else if (S.V) {
      o = '<div class="pp-tabs pp-main" role="group" aria-label="表示">' + TABS.map(function (t) { return '<button type="button" class="pp-tab" id="ppTab_' + t[0] + '" data-pp-tab="' + t[0] + '" aria-pressed="' + (S.tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        (S.tab === 'tei' ? teiHtml(S) : S.tab === 'in' ? inHtml(S) : S.tab === 'all' ? allHtml(S) : dueHtml(S));
    }
    b.innerHTML = o;
    S.noName = !!S.V && S.V.people.some(function (p) { return !who(p.rid).name; });
    foot(S);
    if (back && el(back)) try { el(back).focus({ preventScroll: true }); } catch (e) { /* そのまま */ }
  }

  /* ── つなぐ ── */
  function onInput(ev) {
    var t = ev.target, S = st, m = el('mPaper');
    if (!t || !S || !S.V || !t.getAttribute || !m || !m.contains(t)) return;
    if (t.id === 'ppAsk') { if (ev.type === 'change') { S.ask = String(t.value || ''); paint(); } return; }
    var rid = t.getAttribute('data-pp-in'), k = t.getAttribute('data-k');
    if (!rid || !k || S.busy) return;
    var x = edit(S, S.kind, rid);
    x.half = !!(t.type === 'date' && t.validity && t.validity.badInput);
    if (x.half) { /* 途中の日付は値にしない */ } else if (k === 'na') x.f.na = !!t.checked; else if (k === 'st' || k === 'got' || k === 'until') x.f[k] = String(t.value || ''); else return;
    if (k === 'na' && x.f.na) { x.f.got = ''; x.f.until = ''; }
    if (k === 'st' && (!x.f.st || x.f.st === 'done' || x.f.st === 'na')) x.f.until = '';
    delete S.err[C.key(rid, S.kind, '')]; S.smsg = null;
    var P = inPeople(S), i = 0;
    while (i < P.length && P[i].rid !== rid) i++;
    /* 入力中の欄と焦点を落とさないよう、その行の知らせと、使える・使えない欄だけを直す */
    var s = el('ppS_' + i); if (s) s.innerHTML = stHtml(S, rid);
    ['got', 'until'].forEach(function (f) { var e = el('ppI_' + i + '_' + f); if (!e || e === t) return; e.disabled = C.isDeal(S.kind) ? !x.f.st || x.f.st === 'done' || x.f.st === 'na' : x.f.na; if (e.disabled) e.value = ''; });
    if (!x.half && C.same(S.kind, x.f, C.formOf(rowOf(S, S.kind, rid)))) delete S.f[C.key(rid, S.kind, '')];   // 元に戻した行は、直していないのと同じ
    foot(S);
  }
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);
  function copyAsk() {
    var ta = el('ppAskT'); if (!ta) return;
    function done(msg) { try { ta.focus(); ta.select(); } catch (e) { /* そのまま */ } if (typeof toast === 'function') toast(msg); }
    var sel = '文字を選びました。「コピー」を押してください。';
    try { if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') { navigator.clipboard.writeText(ta.value).then(function () { done('写しました。居宅への連絡に貼り付けてください。'); }, function () { done(sel); }); return; } } catch (e) { /* 下で選ぶ */ }
    done(sel);
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#paperClose,#paperReload,#mPaper [data-pp-tab],#mPaper [data-pp-ym],#mPaper [data-pp-go],#mPaper [data-pp-all],#mPaper [data-pp-t],#mPaper [data-pp-ask],#mPaper [data-pp-ins],#ppSave,#ppFill,#ppCopy') : null, S = st;
    if (!t || !S) return;
    if (t.id === 'paperClose') { close(false); return; }
    if (t.id === 'paperReload') return reload();
    if (!S.V) return;
    if (t.id === 'ppSave') return fresh(S, save);
    if (t.id === 'ppCopy') return copyAsk();
    if (t.id === 'ppFill') { if (!S.busy) { inPeople(S).forEach(function (p) { if (!formOf(S, S.kind, p.rid).st) edit(S, S.kind, p.rid).f.st = 'done'; }); S.smsg = null; paint(); } return; }
    var v = function (a) { return t.getAttribute(a); };
    if (v('data-pp-tab')) { S.tab = v('data-pp-tab'); paint(); return; }
    if (v('data-pp-ym')) { if (S.busy) return; S.tab = 'tei'; S.ym = v('data-pp-ym'); S.tmsg = null; paint(); return; }
    if (v('data-pp-go')) {
      if (S.busy) return;
      var rid = v('data-pp-rid'); S.tab = 'in'; S.kind = v('data-pp-go'); paint();
      if (rid) { var i = inPeople(S).map(function (p) { return p.rid; }).indexOf(rid), e = el('ppI_' + i + (C.isDeal(S.kind) ? '_st' : '_got')); if (e) try { e.focus(); e.scrollIntoView({ block: 'center' }); } catch (x) { /* そのまま */ } }
      return;
    }
    if (v('data-pp-t')) { var one = v('data-pp-rid'), how = v('data-pp-t'); return fresh(S, function () { tei([one], how); }); }
    if (t.hasAttribute('data-pp-all')) return fresh(S, function () { var g = C.offices(S.V, S.ym).filter(function (o) { return o.key === v('data-pp-all'); })[0]; if (g) tei(g.list.filter(function (x) { return !x.row; }).map(function (x) { return x.rid; }), 'got'); });
    if (v('data-pp-ask')) { S.ask = v('data-pp-ask'); S.tab = 'due'; paint(); try { el('ppAskH').scrollIntoView(); el('ppAskH').focus({ preventScroll: true }); } catch (x2) { /* そのまま */ } return; }
    if (v('data-pp-ins')) {
      if (S.busy) return;
      var go = function () {
        /* 窓を閉じると履歴を1つ戻す。その「戻る」は少し遅れて届き、次の窓が受け取ると閉じてしまうので、届いてから開く */
        var done = false, next = function () {
          if (done) return; done = true; window.removeEventListener('popstate', later); clearTimeout(tm);
          if (!live() || document.querySelector('.modal.on')) return;
          var b = el('insOpen'); if (b && !b.hidden) b.click(); else if (typeof toast === 'function') toast('証の期限を開けませんでした。一覧の上の「証の期限」を押してください。');
        }, later = function () { setTimeout(next, 0); }, tm = setTimeout(next, 600);
        window.addEventListener('popstate', later);
        shut(false);
      };
      if (!dirtyKeys(S).length) return go();
      confirmAsk(CLOSE_ASK).then(function (ok) { if (ok && st === S && !S.busy) go(); });
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || !isOpen() || !ev.target || !el('mPaper').contains(ev.target)) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(false);
  });
  window.addEventListener('popstate', function () {
    if (!isOpen()) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(true);
  });
  /* 名簿が後から届いた時（窓を先に開いた・控えの無い端末）は、氏名と並びを直す */
  window.addEventListener('rm-roster', function () {
    var S = st; if (!isOpen() || !S || !S.V || S.busy || !S.noName) return;
    sortPeople(S.V); paint();
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && isOpen() && live() && crossed(st)) load(true); });
  window.addEventListener('beforeunload', function (ev) {
    if (!isOpen() || !st || !(st.busy || dirtyKeys(st).length)) return;
    try { ev.preventDefault(); ev.returnValue = ''; } catch (e) { /* そのまま */ }
  });

  if (window.RmLazy) window.RmLazy.mount('paper', { open: open, close: close, purge: purge });
})();
