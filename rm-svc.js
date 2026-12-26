/* rm-svc.js — 入居者マスタの「💴 自費サービス」の窓（2026-12-25 代表者の指示「自費サービスやとろみ代を入力する欄は、入居者マスタに機能付与すること」）
 *
 * 何をする: 在籍者全員の一覧で、3つのパック（排泄ケア・食事サポート・定時支援）の使用・自費支援の1か月の量（回か分）・トロミの使用と月額を入れ、いつの月分からかを選んで、
 *   まとめて保存する。上に施設の単価（税別）と、今月の人数と合計（税込）を出す。
 *   入れた後で内容が変わった時は「◯月分から変わる」（前の月はそのまま残る）か「入れ間違いを直す」を選ぶ。前の月の数字が後の直しで変わらないようにするため。
 * だれに: 事務所PCで、事務所か管理者がログインしている時だけ（2026-12-25 代表者の指示「事務所まで出す形で機能を付与すること」・統合 0262）。
 *   現場のアカウントと現場の端末にはボタンも中身も出さず、口も呼ばない。入口と条件は rm-lazy.js（RmSvc）・ログインが替わった時に捨てるのは resident-master-boot.js の svcRecheck_。
 * 保存先: 共通 DB（統合 0260）の res_svc_list・res_svc_put・res_svc_rates_put だけ。送るのは入居者の番号と使用・額・月だけ（氏名は送らない）。
 * 端末に残さない: 額・使用・氏名はメモリだけ（localStorage・sessionStorage・URL・console に出さない）。外部の AI へ送らない。印刷しない。
 * 断られた時に「保存しました」と出さない。確かめられない時はそう書く。
 * 計算は res-svc-calc.js（先に読む）。画面の部品の名前（getDeviceRole・devGen・msAuthLoad_・roster・navEnter・navLeave）を使う。試験は check/unit/rm_svc_test.js。 */
(function () {
  'use strict';
  if (window.RmLazy && window.RmLazy.has && window.RmLazy.has('svc')) return;   // 2回目に動いた時は何もしない
  var C = window.ResSvcCalc;
  if (!C) return;
  var st = null, gen = 0, opener = null;
  var PACKS = [['ex', '排泄ケアパック'], ['me', '食事サポートパック'], ['ti', '定時支援パック']];
  var RATE_F = [['ex', '排泄ケアパック（月額・円）', C.MAX_YEN], ['me', '食事サポートパック（月額・円）', C.MAX_YEN], ['ti', '定時支援パック（月額・円）', C.MAX_YEN], ['unit', '自費支援（15分・円）', 100000], ['tax', '消費税（%）', 30]];

  function el(id) { return document.getElementById(id); }
  function h(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function dgNow() { return typeof devGen !== 'undefined' ? devGen : 0; }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('自費サービス: ' + where, e && (e.code || e.name) || 'error'); } catch (x) { /* 記録できなくても止めない */ }
  }
  /* 1回の通信に時計を付ける（返らない時に「保存しています…」のまま止まらないように・rm-ins.js と同じ） */
  var CALL_MS = 20000;
  function rpc(name, args) {
    var tm = null;
    var timer = new Promise(function (ok, ng) { tm = setTimeout(function () { var e = new Error('時間切れ'); e.name = 'AbortError'; ng(e); }, CALL_MS); });
    var p = msAuthLoad_().then(function () { return window.SUAuth.client().rpc(name, args || {}); });
    return Promise.race([p, timer]).then(function (r) { clearTimeout(tm); if (r && r.error) throw r.error; return r ? r.data : null; }, function (e) { clearTimeout(tm); throw e; });
  }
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
  function isOpen() { var m = el('mSvc'); return !!(m && m.classList.contains('on')); }
  function purge() { gen++; st = null; }
  function open() {
    if (!live() || isOpen()) return;
    var m = el('mSvc'); if (!m) return;
    opener = document.activeElement;
    st = { loading: true, msg: '', ready: false, unit: 'kai', rows: {}, order: [], people: {}, f: {}, err: {}, ok: {}, mine: {}, rates: [], rf: null, rmsg: null, saving: false, smsg: null, ym: '' };
    m.classList.add('on');
    try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ }
    try { el('mSvcH').focus(); } catch (e) { /* そのまま */ }
    load();
  }
  function blank() { return { ex: false, me: false, ti: false, mi: 0, to: null, ty: 0 }; }
  function lastOf(S, rid) { return C.last(S.rows[rid]); }
  /* いつからの月の選び: 前から・12か月前〜6か月後・今入っている月 */
  function months(S, cur) {
    var a = [C.BASE], i;
    for (i = -12; i <= 6; i++) a.push(C.ymAdd(S.ym, i));
    if (cur && a.indexOf(cur) < 0) a.push(cur);
    return a.sort();
  }
  /* 行 → 画面の入力（文字のまま持ち、保存と合計の時に読む） */
  function formOf(r) { return { ex: r.ex === true, me: r.me === true, ti: r.ti === true, mi: r.mi || 0, miTxt: null, to: r.to === true ? 'y' : r.to === false ? 'n' : '', ty: r.ty ? String(r.ty) : '', from: r.from || C.BASE, mode: '' }; }
  /* 自費支援は、打った時だけその文字を読む（分で入っている方を「回」で開いただけで端数が変わらないように） */
  function miOf(S, f) { if (f.miTxt === null) return f.mi; var n = C.num(f.miTxt, S.unit === 'kai' ? Math.floor(C.MAX_MI / 15) : C.MAX_MI); return n === null ? null : n * (S.unit === 'kai' ? 15 : 1); }
  function read(S, f) { return { ex: f.ex, me: f.me, ti: f.ti, mi: miOf(S, f), to: f.to === 'y' ? true : f.to === 'n' ? false : null, ty: f.to === 'y' ? C.num(f.ty, C.MAX_YEN) : 0 }; }
  function rowOf(S, rid) { return lastOf(S, rid) || blank(); }
  function changed(S, rid) { var v = read(S, S.f[rid]); return !!C.check(v) || !C.same(v, rowOf(S, rid)); }
  function dirty(S, rid) { var L = lastOf(S, rid); return changed(S, rid) || !!L && S.f[rid].from !== L.from; }
  /* 送る形: 行が無い方は足す。ある方は、内容が変わって「◯月分から変わる」の時だけ足し、ほかは今の行を直す */
  function isNew(S, rid) { return !lastOf(S, rid) || S.f[rid].mode === 'new'; }
  /* 内容を初めて変えた時の既定: 今月より前からの方は「今月分から変わる」・先に「いつから」を後の月へ動かした方は、その月から変わる
     （前の月の内容を黙って消さない）・この窓で今足したばかりの方と、これから始まる方は「直す」 */
  /* 「◯月分から変わる」を選んだ時に入る月（今の行より後で、できるだけ今月） */
  function nextFrom(S, L) { return !L || L.from < S.ym ? S.ym : C.ymAdd(L.from, 1); }
  function setMode(S, rid) {
    var f = S.f[rid], L = lastOf(S, rid);
    if (!L) return;
    if (!changed(S, rid)) { if (f.mode) { f.mode = ''; f.from = L.from; } return; }
    if (f.mode) return;
    if (f.from > L.from) f.mode = 'new';
    else if (!S.mine[rid] && L.from < S.ym && f.from === L.from) { f.mode = 'new'; f.from = S.ym; } else f.mode = 'edit';
  }
  function dirtyList(S) { return S.order.filter(function (rid) { return dirty(S, rid); }); }
  function rateDirty(S) { return !!S.rf && JSON.stringify(S.rf) !== JSON.stringify(rateForm(S)); }
  function dirtyAny(S) { return !!S && S.ready && (dirtyList(S).length > 0 || rateDirty(S)); }

  function shut(fromPop) {
    var m = el('mSvc'); if (!m) return true;
    gen++; st = null; m.classList.remove('on');
    var b = el('rsvBody'); if (b) b.innerHTML = '';
    try { if (!fromPop && el('sc-list') && el('sc-list').classList.contains('on') && typeof navLeave === 'function') navLeave(); } catch (e) { /* そのまま */ }
    try { var fb = (opener && opener.focus && document.contains(opener)) ? opener : el('svcOpen'); if (fb && fb.focus) fb.focus(); } catch (e) { /* そのまま */ }
    try { if (window.RmSvc && typeof window.RmSvc.refresh === 'function') window.RmSvc.refresh(); } catch (e) { note('件数', e); }
    try { if (typeof revSvcChanged_ === 'function') revSvcChanged_(); } catch (e) { note('収支の見通し', e); }   // 管理者の「収支の見通し」に、直した使用・単価を入れる
    return true;
  }
  var CLOSE_ASK = '保存していない入力があります。閉じると消えます。閉じますか？';
  function close(fromPop) {
    if (!isOpen()) return true;
    var S = st;
    if (S && S.saving) { S.smsg = { err: true, t: '保存しています。終わるまでお待ちください。' }; foot(S); if (fromPop) reEnter(); return false; }
    if (!dirtyAny(S)) return shut(fromPop);
    if (fromPop) { if (window.confirm(CLOSE_ASK)) return shut(true); reEnter(); return false; }   // 「戻る」はブラウザの窓で聞く（rm-ins.js と同じ）
    confirmAsk(CLOSE_ASK).then(function (ok) { if (ok && st === S) shut(false); });
    return false;
  }
  function reEnter() { try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ } }

  /* ── 読む ── */
  function load() {
    var S = st; if (!S || S.saving) return;
    var my = ++gen, dg = dgNow();
    S.loading = true; S.msg = ''; paint();
    rpc('res_svc_list').then(function (d) {
      if (st !== S || my !== gen || dg !== dgNow()) return;
      if (!d || d.ok !== true || d.ver !== 1 || !Array.isArray(d.people) || !Array.isArray(d.rows) || !Array.isArray(d.rates) || !/^20\d{2}-\d{2}$/.test(d.ym)) throw new Error('形');
      S.rows = {}; S.people = {}; S.f = {}; S.err = {}; S.ok = {}; S.mine = {}; S.smsg = null; S.rmsg = null; S.ym = d.ym;
      var out = {};
      d.rows.forEach(function (r) { var k = String(r.rid); (S.rows[k] = S.rows[k] || []).push(r); if (r.active !== true) out[k] = true; });
      S.order = d.people.map(function (p) { S.people[String(p.rid)] = p; return String(p.rid); });
      /* 退居した方は、入っている分だけを終わりに並べる（退居の後に間違いへ気づいた時に直せるように） */
      Object.keys(out).forEach(function (k) { if (!S.people[k]) { S.people[k] = { rid: k, tk: false, out: true }; S.order.push(k); } });
      S.order.sort(function (a, b) { var p = !!S.people[a].out, q = !!S.people[b].out; if (p !== q) return p ? 1 : -1; var x = who(a).room, y = who(b).room; return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0; });
      S.order.forEach(function (rid) { S.f[rid] = formOf(rowOf(S, rid)); });
      S.rates = d.rates.filter(C.ratesOk); S.rf = S.rates.length ? null : rateForm(S);
      S.loading = false; S.ready = true; paint();
    }).catch(function (e) {
      if (st !== S || my !== gen) return;
      note('読み込み', e);
      S.loading = false;
      S.msg = denied(e) ? '事務所か管理者のログインを確かめられませんでした。ログインし直してから、もう一度開いてください。' : '読み込めませんでした。通信を確かめて「読み直す」を押してください。';
      paint();
    });
  }
  function rateForm(S) { var r = C.last(S.rates), o = { from: r ? r.from : C.BASE, mode: r ? 'new' : '' }; if (r) o.from = nextFrom(S, r); RATE_F.forEach(function (x) { o[x[0]] = r ? String(r[x[0]]) : (x[0] === 'tax' ? '10' : ''); }); return o; }
  function reload() {
    var S = st; if (!S || S.saving || S.loading) return;
    if (!dirtyAny(S)) return load();
    confirmAsk('保存していない入力があります。読み直すと消えます。読み直しますか？').then(function (ok) { if (ok && st === S) load(); });
  }

  /* ── 保存（変えた方を1人ずつ順に送る。1人が断られても次の方へ進み、どの方が保存できたかを行ごとに出す）── */
  function putRow(S, rid) {
    var f = S.f[rid], v = read(S, f), nw = isNew(S, rid), bad = C.check(v) || fromBad(S.rows[rid], f.from, nw);
    if (bad) { S.err[rid] = bad; delete S.ok[rid]; return Promise.resolve('bad'); }
    return rpc('res_svc_put', { p_resident: rid, p_from: f.from, p_new: nw, p_ex: v.ex, p_me: v.me, p_ti: v.ti, p_mi: v.mi, p_to: v.to, p_ty: v.ty, p_ver: C.ver(S.rows[rid]) }).then(function (d) {
      if (d && d.ok === true) { done(S, rid, v, f.from, nw); return 'ok'; }
      var er = d && d.error;
      if (er === 'conflict' && Array.isArray(d.rows)) {
        var L = C.last(d.rows);
        S.rows[rid] = d.rows;
        if (L && L.from === f.from && C.same(v, L)) { S.f[rid] = formOf(L); delete S.err[rid]; S.ok[rid] = true; if (nw) S.mine[rid] = true; return 'ok'; }   // 前の保存が届いていた（答えだけ受け取れなかった）時
        if (L) f.mode = f.from > L.from ? 'new' : 'edit';
        S.err[rid] = 'ほかの画面で先に変わっていました（今の保存: ' + (L ? words(L) : 'なし') + '）。この入力で上書きする時は、もう一度保存を押してください。';
        delete S.ok[rid]; return 'ng';
      }
      S.err[rid] = er === 'notfound' ? '入居者マスタに見つかりません。「読み直す」を押してください。' : er === 'badmonth' ? '「いつから」の月を確かめてください。' : er === 'badrow' ? '数や額を確かめてください。' : '保存できませんでした。「読み直す」を押してください。';
      delete S.ok[rid]; return 'ng';
    });
  }
  function done(S, rid, v, from, nw) {
    var L = lastOf(S, rid), r = { rid: rid, from: from, ex: v.ex, me: v.me, ti: v.ti, mi: v.mi, to: v.to, ty: v.ty, rev: nw || !L ? 1 : L.rev + 1 };
    S.rows[rid] = (S.rows[rid] || []).filter(function (x) { return nw || x !== L; }).concat([r]);
    S.f[rid] = formOf(r); delete S.err[rid]; S.ok[rid] = true; if (nw) S.mine[rid] = true;   // 直しただけの方は、次の変更も「◯月分から変わる」を既定にする
  }
  /* 月の並びの確かめ（足す時はいちばん新しい行より後・直す時は1つ前の行より後） */
  function fromBad(rows, from, nw) {
    var L = C.last(rows), P = L ? C.last(rows.filter(function (x) { return x !== L; })) : null, m = nw ? L : P;
    return m && from <= m.from ? '「いつから」は、' + (m.from === C.BASE ? '「前から」' : C.ymTxt(m.from)) + 'より後の月を選んでください。' : '';
  }
  function words(r) {
    var a = PACKS.filter(function (p) { return r[p[0]] === true; }).map(function (p) { return p[1]; });
    if (r.mi) a.push('自費支援 ' + r.mi + '分'); if (r.to === true) a.push('トロミ ' + C.yen(r.ty || 0));
    return C.ymTxt(r.from) + ' ' + (a.length ? a.join('・') : '使用なし');
  }
  function save() {
    var S = st; if (!S || !S.ready || S.saving || S.loading) return;
    var list = dirtyList(S); if (!list.length) return;
    S.saving = true; S.smsg = { t: '保存しています…' }; S.ok = {}; S.err = {}; paint();
    var n = 0, ng = 0, stop = false, dg = dgNow();
    list.reduce(function (p, rid) {
      return p.then(function () {
        if (stop || st !== S || dg !== dgNow()) { stop = true; return; }
        return putRow(S, rid).then(function (r) { if (r === 'ok') n++; else ng++; }, function (e) {
          note('保存', e); ng++;
          S.err[rid] = denied(e) ? '事務所か管理者のログインを確かめられず、保存していません。' : '保存できたか確かめられませんでした。通信を確かめて、もう一度保存を押してください。';
          stop = true;   // 通信・ログインの失敗は次の方も同じなので、続けて送らない（送っていない方は入力が残る）
        });
      });
    }, Promise.resolve()).then(function () {
      if (st !== S) return;
      S.saving = false;
      var left = dirtyList(S).length;
      S.smsg = ng || left ? { err: true, t: (n ? n + '名を保存しました。' : '') + '残り ' + left + '名は保存していません。赤い文の行を確かめてください。' } : { t: n + '名を保存しました。' };
      paint();
      var first = S.order.filter(function (rid) { return S.err[rid]; })[0], fe = first ? el('rsvR_' + S.order.indexOf(first)) : null;
      try { if (fe && fe.scrollIntoView) fe.scrollIntoView({ block: 'center' }); } catch (e) { /* そのまま */ }
    });
  }
  function saveRates() {
    var S = st; if (!S || !S.rf || S.saving) return;
    var v = {}, bad = '', L = C.last(S.rates), nw = !L || S.rf.mode === 'new', from = S.rf.from;
    RATE_F.forEach(function (x) { var t = String(S.rf[x[0]]).trim(), n = t === '' ? null : C.num(t.replace(/[%％]$/, ''), x[2]); if (n === null && !bad) bad = '「' + x[1] + '」を数字で入れてください。'; v[x[0]] = n; });
    bad = bad || fromBad(S.rates, from, nw);
    if (bad) { S.rmsg = { err: true, t: bad }; paintRates(S); return; }
    S.saving = true; S.rmsg = { t: '保存しています…' }; paint();   // 入居者の行も押せなくする（保存の間に入れた分が黙って消えないように）
    rpc('res_svc_rates_put', { p_from: from, p_new: nw, p_ex: v.ex, p_me: v.me, p_ti: v.ti, p_unit: v.unit, p_tax: v.tax, p_ver: C.ver(S.rates) }).then(function (d) {
      if (st !== S) return;
      var N = d && d.error === 'conflict' && Array.isArray(d.rows) ? C.last(d.rows) : null, hit = !!N && N.from === from && RATE_F.every(function (x) { return N[x[0]] === v[x[0]]; });
      if (N) S.rates = d.rows;
      else if (d && d.ok === true) { v.from = from; v.rev = nw ? 1 : L.rev + (d.written === false ? 0 : 1); S.rates = S.rates.filter(function (x) { return nw || x !== L; }).concat([v]); }
      if (hit || d && d.ok === true) { S.rf = null; S.rmsg = { t: '単価を保存しました。' }; return; }
      if (N) { S.rf.mode = from > N.from ? 'new' : 'edit'; S.rmsg = { err: true, t: 'ほかの画面で先に単価が変わっていました（今の保存: ' + C.ymTxt(N.from) + ' ' + rateWords(N) + '）。この入力で上書きする時は、もう一度保存を押してください。' }; return; }
      S.rmsg = { err: true, t: '単価を保存できませんでした。「読み直す」を押してください。' };
    }).catch(function (e) {
      if (st !== S) return;
      note('単価の保存', e);
      S.rmsg = { err: true, t: denied(e) ? '事務所か管理者のログインを確かめられず、保存していません。' : '保存できたか確かめられませんでした。通信を確かめて、もう一度保存を押してください。' };
    }).then(function () { if (st !== S) return; S.saving = false; paint(); });
  }

  /* ── 描く ── */
  function msgHtml(m) { return m ? '<p class="rsv-msg' + (m.err ? ' err' : '') + '" role="' + (m.err ? 'alert' : 'status') + '">' + h(m.t) + '</p>' : ''; }
  function rateHtml(s) { return h(s).split('・').map(function (x) { return '<span class="rsv-nb">' + x + '</span>'; }).join('・<wbr>'); }
  function rateWords(r) { return '排泄ケア ' + C.yen(r.ex) + '・食事サポート ' + C.yen(r.me) + '・定時支援 ' + C.yen(r.ti) + '・自費支援15分 ' + C.yen(r.unit) + '・消費税 ' + r.tax + '%'; }
  function rateLine(S) {   // 今月の単価と、これから変わる単価
    var a = C.at(S.rates, S.ym), o = a ? rateWords(a) : '今月分はありません';
    S.rates.filter(function (x) { return x.from > S.ym; }).forEach(function (x) { o += '／' + C.ymTxt(x.from) + ' ' + rateWords(x); });
    return o;
  }
  function monthOpts(S, cur) { return months(S, cur).map(function (m) { return '<option value="' + h(m) + '"' + (m === cur ? ' selected' : '') + '>' + h(C.ymTxt(m)) + '</option>'; }).join(''); }
  /* 今ある内容を変えた時の選び（k: 'rate' か行の番号） */
  function modeHtml(k, mode, from, dis) {
    return '<span class="rsv-mode" role="radiogroup" aria-label="変え方">' + [['new', C.ymTxt(from).replace('分から', '分から変わる') + '（前の月はそのまま）'], ['edit', '入れ間違いを直す（前の月も直る）']].map(function (x) {
      return '<label class="rsv-chk"><input type="radio" name="rsvMode_' + k + '" value="' + x[0] + '"' + (mode === x[0] ? ' checked' : '') + (dis ? ' disabled' : '') + '> ' + h(x[1]) + '</label>'; }).join('') + '</span>';
  }
  function ratesHtml(S) {
    var o = '';
    if (!S.rf) o = '<p class="rsv-sub"><strong>単価（税別）</strong> ' + rateHtml(rateLine(S)) + ' <button type="button" class="btn btn-gray" id="rsvREdit">単価を直す</button></p>';
    else {
      o = '<div class="rsv-rates"><p class="rsv-sub"><strong>' + (S.rates.length ? '単価を直す（税別）' : '単価がまだ入っていません（税別で入れてください）') + '</strong></p><div class="rsv-rg">' +
        RATE_F.map(function (x) { return '<label class="rsv-f"><span>' + h(x[1]) + '</span><input type="text" inputmode="numeric" autocomplete="off" data-rsv-rate="' + x[0] + '" value="' + h(S.rf[x[0]]) + '"' + (S.saving ? ' disabled' : '') + '></label>'; }).join('') +
        '<label class="rsv-f"><span>いつから</span><select data-rsv-rfrom="1"' + (S.saving ? ' disabled' : '') + '>' + monthOpts(S, S.rf.from) + '</select></label></div>' +
        (S.rates.length ? modeHtml('rate', S.rf.mode, S.rf.mode === 'new' ? S.rf.from : nextFrom(S, C.last(S.rates)), S.saving) : '') + '<div class="rsv-act"><button type="button" class="btn btn-pri" id="rsvRSave"' + (S.saving ? ' disabled' : '') + '>単価を保存</button>' + (S.rates.length ? '<button type="button" class="btn btn-gray" id="rsvRCancel"' + (S.saving ? ' disabled' : '') + '>やめる</button>' : '') + '</div></div>';
    }
    return o + msgHtml(S.rmsg);
  }
  function paintRates(S) { var b = el('rsvRates'); if (st === S && b) b.innerHTML = ratesHtml(S); }
  function miTxt(S, f) { return f.miTxt !== null ? f.miTxt : f.mi ? String(S.unit === 'kai' ? Math.ceil(f.mi / 15) : f.mi) : ''; }
  function miSub(S, f) { var m = miOf(S, f); return m ? (S.unit === 'kai' ? '＝ ' + m + '分' + (m % 15 ? '（' + Math.ceil(m / 15) + '回で計算）' : '') : '＝ ' + Math.ceil(m / 15) + '回') : ''; }
  /* 行の下の知らせ（描き直さずに文だけ入れ替える所） */
  function stateHtml(S, rid) {
    var f = S.f[rid], v = read(S, f), L = lastOf(S, rid), bad = C.check(v) || (dirty(S, rid) ? fromBad(S.rows[rid], f.from, isNew(S, rid)) : ''), o = '';
    var md = L && f.mode && !C.check(v) ? modeHtml(S.order.indexOf(rid), f.mode, f.mode === 'new' ? f.from : nextFrom(S, L), S.saving) : '';
    if (S.err[rid]) return md + '<span class="rsv-err">' + h(S.err[rid]) + '</span>';
    if (bad) return md + '<span class="rsv-err">' + h(bad) + '</span>';
    if (dirty(S, rid)) o = '<span class="rsv-dirty">保存していません</span>';
    else if (S.ok[rid]) o = '<span class="rsv-ok">保存しました</span>';
    if (f.to === 'y' && !v.ty) o += '<span class="rsv-warn">トロミ代の月額がまだです</span>';
    else if (f.to === '' && S.people[rid] && S.people[rid].tk === true) o += '<span class="rsv-warn">食事・水分の欄にトロミの記載があります</span>';
    /* 今月の合計に入っている内容が、行に出ている内容と違う時・前の内容がある時に出す */
    (S.rows[rid] || []).filter(function (x) { return isNew(S, rid) || x !== L; }).forEach(function (x) { if (S.rows[rid].length > 1 || f.mode === 'new') o += '<span class="rsv-note">前の内容: ' + h(words(x)) + '</span>'; });
    /* 今の内容の始まりを後の月へ動かす時は、間の月がどうなるかを出す */
    if (L && !isNew(S, rid) && f.from > L.from) { var P = C.last(S.rows[rid].filter(function (x) { return x !== L; })), e = C.ymAdd(f.from, -1); o += '<span class="rsv-warn">' + h((L.from === C.BASE ? '' : C.ymTxt(L.from).replace('分から', '') + '〜') + C.ymTxt(e).replace('分から', '分') + 'までは' + (P ? '、1つ前の内容になります' : '使用なしになります')) + '</span>'; }
    if (!L && f.from === C.BASE && C.using(v)) o += '<span class="rsv-note">前の月にも入ります。使い始めた月が分かる方は「いつから」で選んでください</span>';
    if (f.from > S.ym && C.using(v)) o += '<span class="rsv-note">これから始まる分（今月の合計に入りません）</span>';
    return md + o;
  }
  function totalTxt(S, rid) { var v = read(S, S.f[rid]); if (C.check(v)) return '—'; var t = C.monthTotal(v, C.at(S.rates, S.f[rid].from > S.ym ? S.f[rid].from : S.ym)); return t ? C.yen(t.total) : '—'; }
  function zero(t) { return t === '0円' ? 'rsv-zero' : ''; }
  function rowHtml(S, rid, i) {
    var f = S.f[rid], w = who(rid), nm = nameOf(rid), dis = S.saving ? ' disabled' : '', a = ' data-rsv="' + h(rid) + '"';
    var L = function (s) { return h(nm + '・' + s); };
    return '<tr id="rsvR_' + i + '"' + (dirty(S, rid) ? ' class="rsv-chg"' : '') + '><th scope="row" class="rsv-nm"><span class="rsv-name">' + h(nm) + '</span>' + (w.room ? ' <span class="rsv-room">' + h(w.room) + '</span>' : '') + (S.people[rid].out ? ' <span class="rsv-room">（退居）</span>' : '') + '</th>' +
      PACKS.map(function (p) { return '<td class="rsv-pk"><label class="rsv-chk"><input type="checkbox"' + a + ' data-k="' + p[0] + '" aria-label="' + L(p[1]) + '"' + (f[p[0]] ? ' checked' : '') + dis + '><span class="rsv-lbl">' + p[1] + '</span></label></td>'; }).join('') +
      '<td class="rsv-mi"><span class="rsv-lbl">自費支援</span><span class="rsv-in"><input type="text" inputmode="numeric" autocomplete="off"' + a + ' data-k="mi" aria-label="' + L('自費支援の1か月の' + (S.unit === 'kai' ? '回数' : '分数')) + '" value="' + h(miTxt(S, f)) + '"' + dis + '> ' + (S.unit === 'kai' ? '回' : '分') + '</span><span class="rsv-note" id="rsvM_' + i + '">' + h(miSub(S, f)) + '</span></td>' +
      '<td class="rsv-to"><span class="rsv-lbl">トロミ</span><select' + a + ' data-k="to" aria-label="' + L('トロミの使用') + '"' + dis + '>' + [['', '未確認'], ['y', '使う'], ['n', '使わない']].map(function (o) { return '<option value="' + o[0] + '"' + (f.to === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></td>' +
      '<td class="rsv-ty"><span class="rsv-lbl">トロミ代（月・税込）</span><span class="rsv-in"><input type="text" inputmode="numeric" autocomplete="off"' + a + ' data-k="ty" id="rsvY_' + i + '" aria-label="' + L('トロミ代の月額（税込・円）') + '" value="' + h(f.ty) + '"' + (f.to === 'y' && !S.saving ? '' : ' disabled') + '> 円</span></td>' +
      '<td class="rsv-ym"><span class="rsv-lbl">いつから</span><select' + a + ' data-k="from" id="rsvF_' + i + '" aria-label="' + L('いつから') + '"' + dis + '>' + monthOpts(S, f.from) + '</select></td>' +
      '<td class="rsv-sum"><span class="rsv-lbl">月の合計</span><strong id="rsvT_' + i + '" class="' + zero(totalTxt(S, rid)) + '">' + h(totalTxt(S, rid)) + '</strong></td></tr>' +
      '<tr class="rsv-st"' + (stateHtml(S, rid) ? '' : ' hidden') + ' id="rsvSR_' + i + '"><td colspan="9" id="rsvS_' + i + '" role="status">' + stateHtml(S, rid) + '</td></tr>';
  }
  function headTxt(S) {
    /* 在籍の方の、入力中の分も入れた今月の合計（読めない入力の方は保存済みの内容で数える） */
    var z = C.sum(S.order.filter(function (rid) { return !S.people[rid].out; }).map(function (rid) {
      var v = read(S, S.f[rid]), L = lastOf(S, rid), rows = S.rows[rid] || [];
      if (C.check(v) || !dirty(S, rid)) return rows;
      v.from = S.f[rid].from; return rows.filter(function (x) { return isNew(S, rid) || x !== L; }).concat([v]);
    }), S.rates, S.ym);
    return '今月（' + S.ym.replace('-', '年').replace(/年0?/, '年') + '月）使う方 ' + z.n + '名・合計 ' + C.yen(z.total) + '（税込・1か月まるごと使った時の額）';
  }
  function foot(S) {
    if (st !== S) return;
    var n = S.ready ? dirtyList(S).length : 0, b = el('rsvSave'), m = el('rsvSMsg'), hd = el('rsvHead');
    if (b) { b.disabled = S.saving || !n; b.textContent = n ? '変えた ' + n + '名を保存' : '保存'; }
    if (m) { m.textContent = S.smsg ? S.smsg.t : n ? '保存していない入力があります。' : ''; m.className = 'rsv-msg' + (S.smsg && S.smsg.err ? ' err' : ''); }
    if (hd) hd.textContent = headTxt(S);
  }
  function paint() {
    var b = el('rsvBody'); if (!b || !st) return;
    var S = st, o = '';
    if (S.loading) o += '<p class="rsv-sub" role="status">読み込んでいます…</p>';
    if (S.msg) o += '<p class="rsv-msg err" role="alert">' + h(S.msg) + '</p>';
    if (S.ready && !S.loading && !S.msg) {
      o += '<p class="rsv-sub">使っている方にチェックを入れ、下の「保存」を押します。ここで入れた分を、収支ダッシュボードなどが読みます。事務所と管理者に出る画面です。</p>' +
        '<div id="rsvRates">' + ratesHtml(S) + '</div><p class="rsv-head" id="rsvHead" role="status"></p>';
      if (!S.order.length) o += '<p class="rsv-sub">在籍の方がいません。</p>';
      else {
        o += '<fieldset class="rsv-unit"><legend>自費支援の入れ方</legend>' + [['kai', '回数（1回＝15分）'], ['fun', '分数']].map(function (u) { return '<label class="rsv-chk"><input type="radio" name="rsvUnit" value="' + u[0] + '"' + (S.unit === u[0] ? ' checked' : '') + (S.saving ? ' disabled' : '') + '> ' + u[1] + '</label>'; }).join('') + '</fieldset>' +
          '<div class="rsv-tblw"><table class="rsv-tbl"><thead><tr><th scope="col">氏名・居室</th>' + PACKS.map(function (p) { return '<th scope="col">' + p[1].replace('パック', '<br>パック') + '</th>'; }).join('') +
          '<th scope="col">自費支援<br>（1か月）</th><th scope="col">トロミ</th><th scope="col">トロミ代<br>（月・税込）</th><th scope="col">いつから</th><th scope="col">月の合計<br>（税込）</th></tr></thead><tbody>' +
          S.order.map(function (rid, i) { return rowHtml(S, rid, i); }).join('') + '</tbody></table></div>' +
          '<div class="rsv-foot"><button type="button" class="btn btn-pri" id="rsvSave">保存</button><p class="rsv-msg" id="rsvSMsg" role="status"></p></div>';
      }
    }
    b.innerHTML = o;
    if (S.ready && !S.loading && !S.msg) foot(S);
  }
  /* 1行の合計・知らせだけを直す（入力中の欄・焦点を落とさない） */
  function touch(S, rid) {
    var i = S.order.indexOf(rid), t = el('rsvT_' + i), s = el('rsvS_' + i), sr = el('rsvSR_' + i), m = el('rsvM_' + i), y = el('rsvY_' + i), fr = el('rsvF_' + i), x = stateHtml(S, rid);
    if (t) { t.textContent = totalTxt(S, rid); t.className = zero(t.textContent); }
    /* 変え方の選びに焦点がある時は、描き直した後に同じ選びへ戻す */
    var ac = document.activeElement, back = ac && ac.type === 'radio' && s && s.contains(ac) ? ac.value : '';
    if (s) s.innerHTML = x;
    if (back) try { s.querySelector('input[value="' + back + '"]').focus(); } catch (e) { /* そのまま */ }
    if (sr) { sr.hidden = !x; var tr = el('rsvR_' + i); if (tr) tr.className = dirty(S, rid) ? 'rsv-chg' : ''; }
    if (m) m.textContent = miSub(S, S.f[rid]);
    if (fr) fr.value = S.f[rid].from;
    if (y) y.disabled = S.f[rid].to !== 'y';
    S.smsg = null; foot(S);
  }

  /* ── つなぐ ── */
  function onInput(ev) {
    var t = ev.target, S = st, m = el('mSvc');
    if (!t || !S || !S.ready || S.saving || !t.getAttribute || !m || !m.contains(t)) return;
    var k = t.getAttribute('data-k'), rid = t.getAttribute('data-rsv'), r = t.getAttribute('data-rsv-rate');
    if (r && S.rf) { S.rf[r] = String(t.value || ''); return; }
    if (S.rf && (t.hasAttribute('data-rsv-rfrom') || t.name === 'rsvMode_rate')) {
      if (ev.type !== 'change') return;
      var R0 = C.last(S.rates);
      if (t.name) { S.rf.mode = t.value === 'edit' ? 'edit' : 'new'; if (R0) S.rf.from = S.rf.mode === 'edit' ? R0.from : nextFrom(S, R0); } else S.rf.from = String(t.value);
      S.rmsg = null; paintRates(S);
      try { document.querySelector(t.name ? '#rsvRates input[value="' + S.rf.mode + '"]' : '#rsvRates select').focus(); } catch (e) { /* そのまま */ }
      return;
    }
    if (/^rsvMode_\d+$/.test(t.name || '')) {
      if (ev.type !== 'change') return;
      var id2 = S.order[+t.name.slice(8)], g = S.f[id2], L2 = lastOf(S, id2);
      if (!g || !L2) return;
      g.mode = t.value === 'edit' ? 'edit' : 'new'; g.from = g.mode === 'edit' ? L2.from : nextFrom(S, L2);
      delete S.err[id2]; touch(S, id2); return;
    }
    if (t.name === 'rsvUnit') {
      if (ev.type !== 'change' || (t.value !== 'kai' && t.value !== 'fun') || t.value === S.unit) return;
      /* 打った分を先に分へ直してから入れ方を替える。読めない数があれば、その文字を残したまま替える */
      S.order.forEach(function (id) { var f = S.f[id], n = miOf(S, f); if (n !== null) { f.mi = n; f.miTxt = null; } });
      S.unit = t.value; paint();
      try { var u = document.querySelector('#rsvBody input[name="rsvUnit"][value="' + S.unit + '"]'); if (u) u.focus(); } catch (e) { /* そのまま */ }
      return;
    }
    if (!rid || !S.f[rid] || !k) return;
    var f = S.f[rid];
    if (k === 'ex' || k === 'me' || k === 'ti') f[k] = !!t.checked;
    else if (k === 'mi') f.miTxt = String(t.value || '');
    else if (k === 'to') f.to = t.value === 'y' || t.value === 'n' ? t.value : '';
    else if (k === 'ty' || k === 'from') f[k] = String(t.value || '');
    else return;
    if (k !== 'from') setMode(S, rid);
    delete S.err[rid]; delete S.ok[rid];
    touch(S, rid);
  }
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#svcClose,#svcReload,#rsvSave,#rsvREdit,#rsvRSave,#rsvRCancel') : null, S = st;
    if (!t || !S) return;
    if (t.id === 'svcClose') { close(false); return; }
    if (t.id === 'svcReload') return reload();
    if (t.id === 'rsvSave') return save();
    if (t.id === 'rsvRSave') return saveRates();
    if (S.saving) return;
    if (t.id === 'rsvREdit' && S.rates.length) { S.rf = rateForm(S); S.rmsg = null; paintRates(S); try { document.querySelector('#rsvRates input').focus(); } catch (e) { /* そのまま */ } }
    if (t.id === 'rsvRCancel' && S.rates.length) { S.rf = null; S.rmsg = null; paintRates(S); try { el('rsvREdit').focus(); } catch (e) { /* そのまま */ } }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || !isOpen() || !ev.target || !el('mSvc').contains(ev.target)) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(false);
  });
  window.addEventListener('popstate', function () {
    if (!isOpen()) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(true);
  });
  window.addEventListener('beforeunload', function (ev) {
    if (!isOpen() || !(st && (st.saving || dirtyAny(st)))) return;
    try { ev.preventDefault(); ev.returnValue = ''; } catch (e) { /* そのまま */ }
  });

  if (window.RmLazy) window.RmLazy.mount('svc', { open: open, close: close, purge: purge });
})();
