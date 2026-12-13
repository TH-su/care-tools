/* rm-hvmed.js — 入居者マスタ：受診の結果の薬の変更を、確かめてから定期薬へ反映する窓（2026-12-05 本人指示）
 *
 * 受診連絡（hospital-visit.html）が「反映の候補」として渡した受診前・受診後の薬（共通 DB の hv_med_handoffs・統合 0158）を一覧にし、
 * 今の定期薬から直し案を作って（HvMedCalc.plan）、人が確かめてから反映する。自動では書かない。
 *  - 反映は薬の変更候補と同じ受け口（medCand 'apply'・srcKind '受診'）。前後の照合（conflict）・二重の反映（already）・同じ日（sameDay）・
 *    定期薬の変更履歴・反映記録（確かめたメール・日時）は受け口が持つ。反映記録は「薬情の見直し」の一覧に「受診の結果の反映」として出る
 *  - 反映・見送りができるのは、管理者が「アプリの使える人」の「薬の見直し」で許した方（看護職・薬剤師）と管理者だけ（受け口と共通 DB が確かめる）
 *  - 事務所PCで事務所・管理者としてログインしている時だけ出す。現場の端末では読まない・出さない
 *  - 読んだ候補・定期薬はメモリだけ（端末に残さない）。端末の用途が変わった時（devGen）は捨てる
 * 入口のボタンと反映待ちの件数は rm-lazy.js が最初から持ち、この部品はボタンを押した時に rm-lazy.js が読む（2026-12-13・開いた直後を軽くするため）。
 * 入居者マスタの画面の部品（resident-master-*.js）の名前（$・esc・toast・devGen・apiPostRaw・apiGetRetry・rmAccessToken_ など）を使う。最後の部品（resident-master-boot.js）の後に読む。
 */
(function () {
  'use strict';
  if (window.RmLazy && window.RmLazy.has && window.RmLazy.has('hvmed')) return;   // 2回目に動いた時は何もしない（受け口を2組付けない）
  var C = window.HvMedCalc;
  var AL = window.HvMedAlert;   // 知らせの印（hv-med-alert.js・2026-12-07）。読めない時は印を出さないだけで、ほかは今までどおり
  var yj = { state: '', yjOf: null, text: '' };   // 薬価基準の一覧（成分コード）。''＝まだ／'wait'＝読んでいる／'ok'／'ng'
  var st = null;        // {rows, canDecide, server:'?'|'ok'|'old'|'ng', cur, msg, alRev}
  /* alRev: 注意の表を確かめた記録（共通 DB 統合 0194・2026-12-12）。undefined＝読めない・関数が無い（コードに書いた確かめで出す）。メモリだけ */
  var gen = 0, opener = null;
  var SKIP_WHY = ['医師・薬局に確かめた結果、変えない', '受診連絡の書き間違い', 'ほかの記録で反映済み', 'そのほか'];

  function el(id) { return document.getElementById(id); }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function rpc(name, args) {
    return msAuthLoad_().then(function () { return window.SUAuth.client().rpc(name, args || {}); }).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883' || c === 'PGRST205' || c === '42P01'; }
  function whenWho(at, by) {
    var d = at ? new Date(at) : null;
    var t = d && !isNaN(d) ? d.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    return [t, by ? String(by) : ''].filter(Boolean).join('・');
  }
  function md(iso) { var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(iso || '')); return m ? (+m[1]) + '/' + (+m[2]) : ''; }

  /* ── 入口のボタン（rm-lazy.js が最初から持つ・2026-12-13）。この部品は窓を開いた時に読まれる ── */
  var F = window.RmHvMed;
  function gate() { if (F) F.gate(); }
  function paintBtn(n, rows) { if (F) F.paintBtn(n, rows); }

  /* ── 窓 ── */
  function open() {
    if (!live()) return;
    var m = el('mHvMed'); if (!m) return;
    opener = document.activeElement;
    st = { rows: [], canDecide: false, server: '?', cur: null, msg: '', loading: true };
    m.classList.add('on'); navEnter();
    try { el('mHvMedH').focus(); } catch (e) { /* 焦点を移せない時もそのまま */ }
    load(); ping(); loadAlRev();
  }
  /* 注意の表の確かめた記録を読む（窓を開いた時だけ・読めない時はコードに書いた確かめで出す） */
  function loadAlRev() {
    var S = st, dg = devGen;
    if (!AL || !AL.VERSION) return;
    rpc('hv_alert_review_get', { p_version: AL.VERSION }).then(function (d) {
      if (st !== S || dg !== devGen) return;
      if (!d || d.ok !== true) throw new Error('bad');
      var l = d.latest && typeof d.latest === 'object' ? d.latest : null, o = d.other && typeof d.other === 'object' ? d.other : null;
      S.alRev = l || o;   // 今の版の行が無ければ、ほかの版の行（「表が新しくなりました」と出す）
    }).catch(function (e) {
      if (st !== S || dg !== devGen) return;
      if (!noFn(e)) S.alRevNg = true;   // 関数がまだ無い時は今までどおり（コードに書いた確かめ）
    }).then(function () { if (st === S && S.cur) paintAlert(); });
  }
  function close(fromPop) {
    var m = el('mHvMed'); if (!m || !m.classList.contains('on')) return true;
    if (st && st.cur && st.cur.writing) return false;   /* 反映・見送りを送っている間は閉じない */
    var finish = function () {
      gen++; st = null; m.classList.remove('on'); el('hvmBody').innerHTML = '';
      if (!fromPop && el('sc-list') && el('sc-list').classList.contains('on')) navLeave();
      try { if (opener && opener.focus && document.contains(opener)) opener.focus(); } catch (e) { /* そのまま */ }
      gate();
      return true;
    };
    if (st && st.cur && st.cur.edited) {
      if (fromPop) return window.confirm('直し案を直したまま閉じます（定期薬は書き換えていません）。閉じてよいですか？') ? finish() : false;
      return SUDialog.confirm('直し案を直したまま閉じます（定期薬は書き換えていません）。閉じてよいですか？').then(function (ok) { return ok ? finish() : false; });
    }
    return finish();
  }
  /* 捨てる（窓を閉じる・ボタンを隠すのは入口の purge が行う） */
  function purge() { gen++; st = null; }
  function load() {
    var S = st, my = ++gen, dg = devGen;
    if (!S) return;
    S.loading = true; paint();
    rpc('hv_med_list', { p_resident: null }).then(function (d) {
      if (my !== gen || dg !== devGen || st !== S) return;
      if (!d || d.ok !== true) throw new Error('bad');
      S.rows = Array.isArray(d.rows) ? d.rows : []; S.canDecide = d.can_decide === true; S.msg = '';
      paintBtn(S.rows.length, S.rows);
    }).catch(function (e) {
      if (my !== gen || dg !== devGen || st !== S) return;
      S.msg = noFn(e) ? 'まだ使えません（共通のデータベースの更新が要ります）。管理者に知らせてください。' : '一覧を読めませんでした。「読み直す」を押してください。';
    }).then(function () { if (st === S) { S.loading = false; paint(); } });
  }
  /* 受け口が「受診」の反映を受ける版か（貼り替えの前は反映できない） */
  function ping() {
    var S = st, dg = devGen;
    apiPostRaw({ action: 'medCand', op: 'ping' }, 20000).then(function (r) {
      if (st !== S || dg !== devGen) return;
      S.server = (r && r.ok !== false && /受診の結果/.test(String(r.build || ''))) ? 'ok' : 'old';
    }).catch(function (e) {
      if (st !== S || dg !== devGen) return;
      S.server = /不明なaction/.test(String(e && e.message || e)) ? 'old' : 'ng';
    }).then(function () { if (st === S) paint(); });
  }

  /* 1件を開く: 今の定期薬を読み、直し案を作る */
  function pick(vid, msgAfter) {
    var S = st; if (!S || (S.cur && S.cur.writing)) return;
    var row = null; S.rows.forEach(function (r) { if (String(r.visit_id) === String(vid)) row = r; });
    var src = row ? C.srcOf(row) : null;
    if (!row || !src) { S.msg = 'この候補は番号か日付の形が違うため開けません。'; paint(); return; }
    var cur = { row: row, src: src, loaded: false, busy: true, msg: '定期薬を読んでいます…', edited: false, ack: false };
    S.cur = cur; paint();
    var my = gen, dg = devGen;
    apiGetRetry({ action: 'getResident', id: src.id }, 25000).then(function (d) {
      if (my !== gen || dg !== devGen || st !== S || S.cur !== cur) return;
      var rec = (d && d.record) || d;
      if (!rec || String(rec.id) !== src.id || mcNorm_(rec.name) !== mcNorm_(row.resident_name)) throw new Error('この方の記録を読めませんでした（受診連絡の名前と入居者マスタの名前が合いません）');
      cur.name = String(rec.name || '');
      cur.before = String(rec.medsRegular == null ? '' : rec.medsRegular).replace(/\r\n?/g, '\n');
      cur.plan = C.plan(cur.before, row.med_before, row.med_after);
      cur.after = cur.plan.after; cur.loaded = true; cur.msg = msgAfter || '';
      needYj(function () { if (st === S && S.cur === cur) paintAlert(); });
    }).catch(function (e) {
      if (my !== gen || dg !== devGen || st !== S || S.cur !== cur) return;
      cur.msg = '読み込めませんでした: ' + (/記録を読めません/.test(String(e && e.message)) ? e.message : rmErrWords_(e, '定期薬の読み込み'));
    }).then(function () { if (st === S && S.cur === cur) { cur.busy = false; paint(); } });
  }
  function reload() {
    var S = st; if (!S || (S.cur && S.cur.writing)) return;
    var go = function () { if (st === S) { S.cur = null; S.msg = ''; load(); } };
    if (S.cur && S.cur.edited) return SUDialog.confirm('直し案を直したまま読み直します（直した所は消えます・定期薬は書き換えていません）。読み直しますか？').then(function (ok) { if (ok) go(); });
    go();
  }
  function back() {
    var S = st; if (!S || !S.cur || S.cur.writing) return;
    var go = function () { if (st === S) { S.cur = null; paint(); } };
    if (S.cur.edited) return SUDialog.confirm('直し案を直したまま一覧へ戻ります（定期薬は書き換えていません）。戻りますか？').then(function (ok) { if (ok) go(); });
    go();
  }

  /* 反映（送る値を固定する・書き込みは再試行しない） */
  function apply() {
    var S = st, cur = S && S.cur;
    if (!cur || cur.busy || !cur.loaded || !S.canDecide || S.server !== 'ok') return;
    if ((el('sc-edit') && el('sc-edit').classList.contains('on')) || (el('mBulk') && el('mBulk').classList.contains('on'))) {
      cur.msg = '編集画面・一括編集を閉じてから反映してください'; paint(); return;
    }
    var ta = el('hvmAfter'); if (ta) cur.after = String(ta.value || '').replace(/\r\n?/g, '\n');
    var doc = C.docRows(cur.before, cur.after);
    if (!doc) return probe(S, cur);
    var fixed = cur.after;
    var cnt = { '変える': 0, '足す': 0, '中止': 0 };
    doc.split('\n').forEach(function (l) { var k = l.split('｜')[0]; if (cnt[k] != null) cnt[k]++; });
    var dg0 = devGen, g0 = gen, nMark = marksOf(cur).marks.length;
    SUDialog.confirm(cur.name + ' 様の「薬剤情報（定期）」を直し案のとおりに書き換えます。\n変える ' + cnt['変える'] + '行・足す ' + cnt['足す'] + '行・中止 ' + cnt['中止'] + '行\n' +
      (nMark ? '知らせの印 ' + nMark + '件（重なり・飲み合わせ・腎機能）を見てから決めてください（印は知らせだけです）\n' : '') +
      cur.plan.warn.map(function (w) { return '⚠ ' + w; }).join('\n') + '\n\nほかの端末でこの方の編集画面・一括編集を開いている場合は、先に閉じてください。\nよろしいですか？').then(function (ok) {
      if (!ok) return false;
      if (!cnt['中止']) return true;
      return SUDialog.confirm('「中止」が ' + cnt['中止'] + '行あります。受診の結果どおりの中止で、飲んでいる薬を消していないことを確かめましたか？');
    }).then(function (ok) {
      if (!ok || dg0 !== devGen || g0 !== gen || st !== S || S.cur !== cur || cur.busy || !cur.loaded) return;
      cur.busy = true; cur.msg = '候補を確かめています…'; paint();
      return fresh(cur).then(function (why) {
        if (dg0 !== devGen || st !== S || S.cur !== cur) return;
        cur.busy = false;
        if (why) { cur.msg = why; paint(); return; }
        return send(S, cur, doc, fixed);
      });
    });
  }
  /* 送る直前に候補を共通 DB から読み直す（開いている間に受診連絡で渡し直された・取り消された・ほかの方が決めた時は送らない・反証レビュー 2026-12-05）。
     読めた・同じなら ''、違えば職員向けの文 */
  function fresh(cur) {
    var r0 = cur.row;
    return rpc('hv_med_list', { p_resident: String(r0.resident_id || '') }).then(function (d) {
      var now = null;
      ((d && d.ok === true && Array.isArray(d.rows)) ? d.rows : []).forEach(function (r) { if (String(r.visit_id) === String(r0.visit_id)) now = r; });
      if (!now) return 'この候補が見つかりません（受診連絡で取り消された可能性があります）。何も書いていません。「読み直す」を押してください。';
      if (now.cancelled === true) return 'この受診は受診連絡で取り消されました。何も書いていません。「読み直す」を押してください。';
      if (now.state !== 'pending') return 'この候補はほかの方が既に' + (now.state === 'applied' ? '反映' : '見送り') + 'にしています。何も書いていません。「読み直す」を押してください。';
      if (now.rev !== r0.rev || now.med_before !== r0.med_before || now.med_after !== r0.med_after)
        return '開いている間に受診連絡で渡し直されました。何も書いていません。「一覧に戻る」から開き直してください。';
      return '';
    }, function (e) { return '候補を確かめられませんでした（' + rmErrWords_(e, '候補の読み込み') + '）。何も書いていません。'; });
  }
  /* 直し案が今の定期薬と同じ時: 前に定期薬を書いた後で「反映済み」を残せなかった場合だけ、受け口が already を返すので記録だけを残し直す。
     受け口は already を中身の確かめより先に返し、同じ中身では何も書かない（med-cand.gs の _mcApply） */
  function probe(S, cur) {
    var dg = devGen, src = cur.src, row = cur.row;
    cur.busy = true; cur.writing = true; cur.msg = '確かめています…'; paint();
    return rmAccessToken_()['catch'](function () { return ''; }).then(function (at) {
      if (dg !== devGen) return;
      if (!at) { cur.msg = 'ログインし直してから押してください（何も書いていません）'; return; }
      return apiPostRaw({ action: 'medCand', op: 'apply', id: src.id, name: cur.name, srcKey: src.key, srcKind: '受診', srcDate: src.date,
        srcText: C.srcText(row), before: cur.before, after: cur.before, note: '', by: (F ? F.email() : ''), docRows: '（変更なし）', accessToken: at }, 40000).then(function (r) {
        if (dg !== devGen) return;
        if (r && r.already === '反映') return done(cur, 'applied', src.key, '', null, 'この受診の薬の変更は、既に反映されていました（記録を残し直しました）');
        if (r && r.denied) { cur.msg = String(r.error || '反映する許しがありません（何も書いていません）'); return; }
        cur.msg = '直し案が今の定期薬と同じです（反映するものがありません）。反映しない時は「見送る」で理由を残してください。';
      });
    }).catch(function () {
      if (dg !== devGen) return;
      cur.msg = '直し案が今の定期薬と同じです（反映するものがありません）。反映しない時は「見送る」で理由を残してください。';
    }).then(function () { cur.busy = false; cur.writing = false; if (st && st.cur === cur) paint(); });
  }
  function send(S, cur, doc, fixed) {
    {
      var dg = devGen, sent = fixed, before = cur.before, row = cur.row, src = cur.src;
      var body = { action: 'medCand', op: 'apply', id: src.id, name: cur.name, srcKey: src.key, srcKind: '受診', srcDate: src.date,
        srcText: C.srcText(row), before: before, after: sent, note: '', by: (F ? F.email() : ''), docRows: doc };
      if (cur.ack) body.ackSameDay = true;
      cur.busy = true; cur.writing = true; cur.msg = '反映しています…'; paint();
      return rmAccessToken_()['catch'](function () { return ''; }).then(function (at) {
        if (dg !== devGen) return;
        if (!at) { cur.msg = 'ログインし直してから反映してください（何も書いていません）'; return; }
        body.accessToken = at;
        return apiPostRaw(body, 40000).then(function (r) {
          if (dg !== devGen) return;
          if (r && r.ok === true) return done(cur, 'applied', src.key, '', sent, '✅ 定期薬を書き換えました（変更履歴と薬情の見直しにも残りました）');
          if (r && r.already === '反映') return done(cur, 'applied', src.key, '', null, 'この受診の薬の変更は、既に反映されていました');
          if (r && r.unverified) { cur.msg = 'ログインを確かめられませんでした。ログインし直してから反映してください（何も書いていません）'; return; }
          if (r && r.denied) { cur.msg = String(r.error || '反映する許しがありません（何も書いていません）'); return; }
          if (r && r.sameDay) { cur.sameDay = String(r.sameDay); cur.msg = '同じ日のこの方の記録から既に反映しています（何も書いていません）。変更履歴と見比べ、それでも反映する時は ✔ を付けてもう一度押してください'; return; }
          if (r && r.conflict) { cur.writing = false; cur.busy = false; pick(row.visit_id, '見比べている間に定期薬が変わりました（何も書いていません）。今の定期薬で直し案を作り直したので、もう一度見比べてください'); return; }
          if (r && r.unknown) { cur.loaded = false; cur.unsure = true; cur.msg = '反映できたか確かめられませんでした。閉じて、この方の定期薬と変更履歴を確かめてください（もう一度押さないでください）'; return; }
          cur.msg = '反映できませんでした: ' + String((r && r.error) || '不明な応答');
        });
      }).catch(function (e) {
        if (dg !== devGen) return;
        var m = String(e && e.message || e);
        if (mcNoWrite_(m)) { cur.msg = (/不明なaction/.test(m) ? ('まだ反映できません。' + RM_SRV_OLD) : '反映できませんでした（' + rmErrWords_(m, '定期薬の反映') + '）') + '（何も書いていません）'; return; }
        cur.loaded = false; cur.unsure = true;
        cur.msg = '反映できたか確かめられませんでした（' + rmErrWords_(m, '定期薬の反映') + '）。閉じて、この方の定期薬と変更履歴を確かめてください（もう一度押さないでください）';
      }).then(function () { cur.busy = false; cur.writing = false; if (st && st.cur === cur) paint(); });
    }
  }
  /* 反映・見送りを共通 DB の候補に残す。定期薬を書いた後に残せなかった時は、もう一度押すと受け口が already を返して残し直せる */
  function done(cur, state, key, note, sent, msg) {
    var S = st, dg = devGen;
    if (state === 'applied') {
      cur.wrote = true;   /* 定期薬を書いた（か既に書いてあった）候補は、記録を残せなくても見送らせない（反証レビュー2回目） */
      if (sent != null && typeof fullMap !== 'undefined' && fullMap && fullMap[cur.src.id]) fullMap[cur.src.id].medsRegular = sent;
      cur.edited = false;
      if (typeof curResident !== 'undefined' && curResident && String(curResident.id) === cur.src.id && el('sc-view') && el('sc-view').classList.contains('on')) openResident(cur.src.id);
      if (typeof refreshRoster === 'function') refreshRoster();
      if (typeof yrAfterApply_ === 'function') yrAfterApply_();
    }
    return rpc('hv_med_done', { p_id: cur.row.visit_id, p_state: state, p_key: key || null, p_note: note || null, p_rev: cur.row.rev == null ? null : cur.row.rev }).then(function (d) {
      if (dg !== devGen) return;
      if (d && d.ok === true) { toast(msg); if (st === S && S.cur === cur) S.cur = null; load(); return; }
      var why = { denied: '残す許しがありません。', reason: '見送る理由を書いてください。', applied: 'この候補は既に反映済みです。', notfound: 'この候補が見つかりません。',
        stale: '開いている間に受診連絡で渡し直されました。「一覧に戻る」から開き直してください。', cancelled: 'この受診は受診連絡で取り消されました。' }[d && d.error];
      if (d && d.error === 'applied') { if (st === S && S.cur === cur) S.cur = null; load(); toast(why); return; }
      if (state === 'applied' && d && (d.error === 'stale' || d.error === 'cancelled')) {
        /* 書いた後に受診連絡で渡し直された・取り消された: 押し直しても記録は残らないので、押させずに確かめを頼む */
        cur.loaded = false; cur.unsure = true;
        cur.msg = '定期薬は書き換えました。ただ、その間に受診連絡で' + (d.error === 'stale' ? '渡し直された' : '受診が取り消された') +
          'ため、受診連絡への「反映済み」の記録は残せませんでした。この方の定期薬と受診連絡の内容を見比べてください（もう一度押さないでください）。';
        return;
      }
      cur.msg = (state === 'applied' ? '定期薬は書き換えました。' : '') + (why || '記録を残せませんでした。') + (state === 'applied' ? 'もう一度「反映」を押すと、記録だけを残し直します。' : '');
    }, function (e) {
      if (dg !== devGen) return;
      cur.msg = (state === 'applied' ? '定期薬は書き換えました。受診連絡への「反映済み」の記録を残せませんでした（' + rmErrWords_(e, '記録') + '）。もう一度「反映」を押すと、記録だけを残し直します。' : '見送りを残せませんでした（' + rmErrWords_(e, '記録') + '）。');
    }).then(function () { if (st === S) paint(); });
  }
  function skip() {
    var S = st, cur = S && S.cur;
    if (!cur || cur.busy || !S.canDecide || cur.wrote || cur.unsure) return;
    var sel = el('hvmWhy'), inp = el('hvmWhyMore');
    var why = sel ? sel.value : '', more = inp ? String(inp.value || '').trim() : '';
    cur.why = why; cur.whyMore = inp ? String(inp.value || '') : '';
    if (!why) { cur.msg = '見送る理由を選んでください'; paint(); try { el('hvmWhy').focus(); } catch (e) { /* そのまま */ } return; }
    if (why === 'そのほか' && !more) { cur.msg = '「そのほか」の時は理由を書いてください'; paint(); return; }
    var note = (why + (more ? '：' + more : '')).slice(0, 200);
    var dg = devGen, src = cur.src;
    cur.busy = true; cur.writing = true; cur.msg = '反映済みでないかを確かめています…'; paint();
    /* 見送る前に、この候補（受診と渡した内容の印）が定期薬へ反映済みでないかを受け口に聞く。開き直した・読み直した後でも、
       反映済みの候補を「見送り」にしない（反証レビュー3回目）。中身は書かない問い合わせ（受診前と同じ文を送り、反映済みなら already が返る） */
    rmAccessToken_()['catch'](function () { return ''; }).then(function (at) {
      if (dg !== devGen) return;
      if (!at) { cur.msg = 'ログインし直してから押してください（何も残していません）'; return; }
      /* 受診連絡が渡した受診前の文を送る（今の定期薬が空・「（不明）」を含む時に、確かめの前で断られないように） */
      var before = String(cur.row.med_before || '');
      return apiPostRaw({ action: 'medCand', op: 'apply', id: src.id, name: cur.name || String(cur.row.resident_name || ''), srcKey: src.key, srcKind: '受診', srcDate: src.date,
        srcText: C.srcText(cur.row), before: before, after: before, note: '', by: (F ? F.email() : ''), docRows: '（変更なし）', accessToken: at }, 40000).then(function (r) {
        if (dg !== devGen) return;
        if (r && r.already === '反映') { cur.wrote = true; return done(cur, 'applied', src.key, '', null, 'この受診の薬の変更は、既に定期薬へ反映されていました。見送りにせず「反映済み」と残しました'); }
        if (r && (r.denied || r.unverified)) { cur.msg = String((r && r.error) || 'ログインを確かめられませんでした（何も残していません）'); return; }
        /* 受け口が「反映済みか」を見た後でしか返さない答え（今の定期薬と違う・同じ日・見送り済み・氏名や名簿・同じ）の時だけ見送りへ進む。
           混み合い・切り替えの断り・形の断りなど、確かめる前の断りでは見送りを残さない */
        var checked = r && r.ok === false && (r.conflict || r.sameDay || r.already === '見送り' || /今の定期薬と同じ|氏名が違います|名簿に見つかりません|退去済み/.test(String(r.error || '')));
        if (!checked) { cur.msg = '反映済みかを確かめられませんでした（何も残していません）。少し待ってもう一度押してください'; return; }
        return done(cur, 'skipped', null, note, null, '「見送り」を残しました（定期薬は書き換えていません）');
      });
    }).catch(function () {
      if (dg !== devGen) return;
      cur.msg = '反映済みかを確かめられませんでした（何も残していません）。通信を確かめてもう一度押してください';
    }).then(function () { cur.busy = false; cur.writing = false; if (st && st.cur === cur) paint(); });
  }

  /* 渡してから何日か（3日以上は ⚠・メニューの看護職の札と同じ72時間の数え方・2026-12-14 本人指示）。時刻を読めない時は '' */
  function waitDays(at, now) {
    var h = at ? Date.parse(at) : NaN; if (!isFinite(h)) return '';
    var d = Math.floor(((typeof now === 'number' ? now : Date.now()) - h) / 86400000);
    if (d < 0) d = 0;
    return d >= 3 ? '⚠ ' + d + '日（3日以上）' : d + '日';
  }
  /* 候補の行の横に出す知らせの印（2026-12-14 本人指示「注意の表に当たる組み合わせは候補の横に出す」）。
     印の箱（marksOf）と同じ結果を、受診後の行（to）か相手の行（other）の文が同じ行に当てる。直し案で量などを直した行は文が変わるので、
     文が同じ行が無い時は薬の名前（規格の前まで・hv-med-alert.js の nameOf と baseOf）で当てる。印は知らせだけで、直し案・送る中身には触れない */
  function lineKey(l) { return String(l == null ? '' : l).replace(/[\s\u3000]+/g, ' ').trim(); }
  function nameKey(l) {
    if (!AL || typeof AL.nameOf !== 'function' || typeof AL.baseOf !== 'function') return '';
    var n = ''; try { n = AL.baseOf(lineKey(AL.nameOf(l))); } catch (e) { n = ''; }
    return lineKey(n);
  }
  /* その印の中で、この行に当たる側（'line'・'other'）。当たらなければ '' */
  function sideOf(m, row) {
    var k = lineKey(row && row.to); if (!k) return '';
    if (lineKey(m.line) === k) return 'line';
    if (m.other && lineKey(m.other) === k) return 'other';
    var nk = nameKey(row.to); if (!nk) return '';
    if (nameKey(m.line) === nk) return 'line';
    if (m.other && nameKey(m.other) === nk) return 'other';
    return '';
  }
  function rowMarks(marks, row) {
    return marks.filter(function (m) { return sideOf(m, row) !== ''; });
  }
  function rowMarkHtml(ms, row) {
    if (!ms.length) return '';
    return ms.map(function (m) {
      var o = sideOf(m, row) === 'line' ? m.other : m.line;
      return '<span class="hvm-al-k">' + esc(AL && AL.KIND ? (AL.KIND[m.kind] || '') : '') + '</span>' + (o ? ' 「' + esc(o) + '」と' : '');
    }).join('<br>');
  }
  /* 扱い・受診前・受診後・直し案と、行の横の知らせの印の表（印の箱と同じ時に描き直す） */
  function rowsTable(cur) {
    var marks = [];
    if (AL) { var r0 = marksOf(cur); marks = r0 && !r0.err && Array.isArray(r0.marks) ? r0.marks : []; }
    return '<div style="overflow-x:auto"><table class="yr-tbl"><thead><tr><th>扱い</th><th>受診前</th><th>受診後</th><th>直し案</th><th>知らせ</th></tr></thead><tbody>' +
      cur.plan.rows.map(function (x) {
        var s = x.state === 'ok' ? (x.note ? '⚠ 入れた（' + x.note + '）' : '入れた') : (x.state === 'already' ? x.note : '⚠ ' + x.note);
        return '<tr' + (x.state === 'missing' ? ' class="yr-over"' : '') + '><td>' + esc(KIND[x.kind] || '') + '</td><td>' + esc(x.from || '') + '</td><td>' + esc(x.to || '') + '</td><td>' + esc(s) + '</td><td>' + rowMarkHtml(rowMarks(marks, x), x) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /* ── 描く ── */
  var KIND = { change: '変える', stop: '中止', add: '足す' };
  function paint() {
    var box = el('hvmBody'); if (!box || !st) return;
    var S = st, h = '';
    if (S.server === 'old') h += '<p class="yj-stop" role="status">まだ反映できません。' + esc(RM_SRV_OLD) + '</p>';
    if (S.server === 'ng') h += '<p class="yj-stop" role="status">入居者マスタの受け口に届きませんでした。通信を確かめて、閉じて開き直してください。</p>';
    if (!S.canDecide && !S.loading && !S.msg) h += '<p class="yr-note">反映・見送りは、管理者が「アプリの使える人」の「薬の見直し」で許した方（看護職・薬剤師）と管理者だけができます。見ることはできます。</p>';
    if (S.msg) h += '<p class="yj-stop" role="status">' + esc(S.msg) + '</p>';
    if (S.cur) { box.innerHTML = h + detail(S, S.cur); return; }
    if (S.loading) { box.innerHTML = h + '<p class="yr-note">読み込んでいます…</p>'; return; }
    h += '<p class="yr-note">受診連絡で「薬の変更を入居者マスタへ渡す」を押した受診です。開くと、今の定期薬から作った直し案を確かめて反映できます。自動では書き換えません。</p>';
    if (!S.rows.length) { box.innerHTML = h + '<p class="yr-note">反映待ちはありません。</p>'; return; }
    h += '<div style="overflow-x:auto"><table class="yr-tbl"><thead><tr><th>受診日</th><th>利用者</th><th>病院</th><th>渡した</th><th>確定待ち</th><th></th></tr></thead><tbody>' +
      S.rows.map(function (r) {
        return '<tr><td>' + esc(md(r.visit_date) || '日付なし') + '</td><td>' + esc(String(r.resident_name || '') + '（' + String(r.resident_id || '') + '）') + '</td><td>' + esc(r.hospital_name || '') +
          '</td><td>' + esc(whenWho(r.handed_at, r.handed_by)) + '</td><td>' + esc(waitDays(r.handed_at)) + '</td><td><button type="button" class="btn btn-sec" data-hvm-pick="' + esc(r.visit_id) + '">開く</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    box.innerHTML = h;
  }
  function detail(S, cur) {
    var r = cur.row, h = '<div class="hvm-cur">';
    h += '<p><b>' + esc(r.resident_name || '') + ' 様</b>　受診日 ' + esc(md(r.visit_date) || '日付なし') + '　' + esc(r.hospital_name || '') + '</p>';
    h += '<p class="yr-note">渡した: ' + esc(whenWho(r.handed_at, r.handed_by)) + '</p>';
    if (cur.msg) h += '<p class="' + (cur.loaded ? 'yj-warn' : 'yj-stop') + '" role="status">' + esc(cur.msg) + '</p>';
    if (!cur.loaded) return h + '<div class="yj-actions"><button type="button" class="btn btn-gray" data-hvm="back"' + (cur.writing ? ' disabled' : '') + '>一覧に戻る</button></div>' +
      (S.canDecide && !cur.busy && !cur.writing && !cur.unsure && !cur.wrote ? skipHtml(cur) : '') + '</div>';
    var p = cur.plan;
    p.warn.forEach(function (w) { h += '<p class="yj-warn">⚠ ' + esc(w) + '</p>'; });
    h += '<div id="hvmAlert" class="hvm-alert" role="region" aria-label="知らせの印">' + alertHtml(cur) + '</div>';
    /* 注意の表の全体（2026-12-09 本人「推奨で進めて」）。印の箱（描き直す所）の外に置き、初めは閉じておく。前の版の部品（tableRows が無い）では出さない */
    if (AL && typeof AL.tableRows === 'function') h += '<details class="hvm-al-all"><summary>注意の表を全部見る</summary><ul class="hvm-al-list">' +
      AL.tableRows().map(function (r) { return '<li><span class="hvm-al-k">' + esc(r.kind) + '</span> ' + esc(r.what) + '：' + esc(r.text) + '<br><span class="hvm-al-src">' + esc(r.src) + '</span></li>'; }).join('') +
      '</ul></details>';
    h += '<div id="hvmRows">' + rowsTable(cur) + '</div>';
    h += '<div class="hvm-cols"><div><label class="yr-note" for="hvmNow">今の定期薬（入居者マスタ）</label><textarea id="hvmNow" rows="10" readonly>' + esc(cur.before) + '</textarea></div>' +
      '<div><label class="yr-note" for="hvmAfter">直し案（ここで直せます）</label><textarea id="hvmAfter" rows="10" maxlength="5000"' + (S.canDecide ? '' : ' readonly') + '>' + esc(cur.after) + '</textarea></div></div>';
    if (cur.sameDay) h += '<label class="yj-chk yj-warn"><input type="checkbox" id="hvmAck"' + (cur.ack ? ' checked' : '') + '> 同じ日の記録（' + esc(cur.sameDay) + '）と見比べ、それでも反映する</label>';
    var can = S.canDecide && S.server === 'ok' && !cur.busy;
    h += '<div class="yj-actions"><button type="button" class="btn btn-pri" data-hvm="apply"' + (can && (!cur.sameDay || cur.ack) ? '' : ' disabled') + '>この直し案で定期薬に反映する</button>' +
      '<button type="button" class="btn btn-gray" data-hvm="back"' + (cur.writing ? ' disabled' : '') + '>一覧に戻る（反映しない）</button></div>';
    if (S.canDecide && !cur.wrote) h += skipHtml(cur);
    return h + '</div>';
  }
  /* ── 知らせの印（2026-12-07 本人指示）: 同じ成分・同じ働きの重なり・よく知られた飲み合わせ・腎機能で量に注意が要る薬。
     ★知らせだけ。直し案・送る中身・反映と見送りのボタンには触れない。印の元と確かめた日を1つずつ出す ── */
  function needYj(after) {
    if (yj.state === 'ok' || yj.state === 'wait') { if (yj.state === 'ok') after(); else yj.wait.push(after); return; }
    if (typeof yjYakka_ !== 'function' || !window.YakujoCalc || typeof Promise === 'undefined') { yj.state = 'ng'; after(); return; }
    yj.state = 'wait'; yj.wait = [after];
    var fin = function () { var w = yj.wait || []; yj.wait = []; w.forEach(function (f) { try { f(); } catch (e) { /* 描き直せない時はそのまま */ } }); };
    yjYakka_().then(function () {
      var t = window.MedsYakkaYJ && typeof window.MedsYakkaYJ.text === 'string' ? window.MedsYakkaYJ.text : '';
      var f = null;
      try { f = t && typeof window.YakujoCalc.yjLookup === 'function' ? window.YakujoCalc.yjLookup(t) : null; } catch (e) { f = null; }
      if (t && typeof f === 'function') { yj.text = t; yj.yjOf = f; yj.state = 'ok'; } else yj.state = 'ng';
    }, function () { yj.state = 'ng'; }).then(fin, function () { yj.state = 'ng'; fin(); });
  }
  function marksOf(cur) {
    if (!AL || !cur || !cur.loaded || !cur.plan) return { marks: [], newLines: [], byCode: false };
    /* 直し案に入らなかった受診の結果の行（今の定期薬に前の行が無かった変更）も見る。人が直し案から消した行は見ない */
    var inc = cur.plan.rows.filter(function (r) { return r.state === 'missing' && r.to; }).map(function (r) { return r.to; });
    try { return AL.alerts(cur.before, cur.after, inc, yj.state === 'ok' ? { yjOf: yj.yjOf, yjText: yj.text } : {}); }
    catch (e) { return { marks: [], newLines: [], byCode: false, err: true }; }
  }
  function alertHtml(cur) {
    var h = '<p class="hvm-al-h"><b>知らせの印</b>（反映するかどうかは看護職・薬剤師が決めてください）</p>';
    if (!AL) return h + '<p class="yr-note">印の部品を読み込めませんでした。印は出ていません。</p>';
    var r = marksOf(cur);
    if (r.err) return h + '<p class="yr-note">印を作れませんでした。印は出ていません。</p>';
    if (yj.state === 'wait') h += '<p class="yr-note">薬価基準の一覧を読んでいます…（読めるまでは名前だけで調べています）</p>';
    else if (yj.state === 'ng') h += '<p class="yr-note">薬価基準の一覧を読めなかったため、名前だけで調べました（名前の違う同じ成分の薬は見分けられません）。</p>';
    if (!r.newLines.length) h += '<p class="yr-note">新しく入る行はありません。</p>';
    else if (!r.marks.length) h += '<p class="yr-note">新しく入る ' + r.newLines.length + '行に印はありません。</p>';
    else h += '<ul class="hvm-al-list">' + r.marks.map(function (m) {
      return '<li><span class="hvm-al-k">' + esc(AL.KIND[m.kind] || '') + '</span> 「' + esc(m.line) + '」' + (m.other ? ' と 「' + esc(m.other) + '」' : '') +
        '：' + esc(m.text) + '<br><span class="hvm-al-src">' + esc(AL.srcLine(m.src)) + '</span>' +
        (m.src && m.src.url ? ' <a href="' + esc(m.src.url) + '" target="_blank" rel="noopener noreferrer">添付文書を開く</a>' : '') + '</li>';
    }).join('') + '</ul>';
    h += '<p class="yr-note">印は知らせだけです。印が無いことは、重なりや飲み合わせが無いことを意味しません。腎機能の印はその薬の性質の知らせで、この方の腎機能の値は見ていません。</p>';
    /* 表の版と確かめた日・確かめた人（2026-12-09 本人指示）。前の版の部品（reviewLine が無い）では出さない */
    if (typeof AL.reviewLine === 'function') h += '<p class="yr-note hvm-al-src">' + esc(st && st.alRevNg ? '注意の表：版 ' + AL.VERSION + '・確かめた記録を読めませんでした' : AL.reviewLine(st && st.alRev !== undefined ? st.alRev : undefined)) + '</p>';
    return h;
  }
  function paintAlert() {
    var b = el('hvmAlert'); if (b && st && st.cur) b.innerHTML = alertHtml(st.cur);
    var t = el('hvmRows'); if (t && st && st.cur && st.cur.loaded && st.cur.plan) t.innerHTML = rowsTable(st.cur);   /* 行の横の印も同じ時に描き直す（2026-12-14） */
  }

  /* 見送りの欄（定期薬を読めなかった時も出す＝名前が合わない方の候補も理由を残して閉じられる・反証レビュー 2026-12-05） */
  function skipHtml(cur) {
    var h = '';
    {
      h += '<div class="hvm-skip"><label class="yr-note" for="hvmWhy">反映しない時は理由を残す（受診連絡に「見送り」と出ます）</label><div class="yj-actions">' +
        '<select id="hvmWhy"><option value="">（理由を選ぶ）</option>' + SKIP_WHY.map(function (w) { return '<option' + (cur.why === w ? ' selected' : '') + '>' + esc(w) + '</option>'; }).join('') + '</select>' +
        '<input type="text" id="hvmWhyMore" maxlength="150" placeholder="補足（任意）" aria-label="見送る理由の補足" value="' + esc(cur.whyMore || '') + '">' +
        '<button type="button" class="btn btn-sec" data-hvm="skip"' + (cur.busy ? ' disabled' : '') + '>見送る</button></div></div>';
    }
    return h;
  }

  /* ── つなぐ ── */
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#hvmClose,#hvmReload,[data-hvm],[data-hvm-pick]') : null;
    if (!t) return;
    if (t.id === 'hvmClose') return close(false);
    if (t.id === 'hvmReload') return reload();
    if (t.hasAttribute('data-hvm-pick')) return pick(t.getAttribute('data-hvm-pick'));
    var a = t.getAttribute('data-hvm');
    if (a === 'back') return back();
    if (a === 'apply') return apply();
    if (a === 'skip') return skip();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    var m = el('mHvMed'); if (!m || !m.classList.contains('on') || !ev.target || !m.contains(ev.target)) return;
    close(false);
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target; if (!t || !st || !st.cur) return;
    if (t.id === 'hvmAfter') { st.cur.after = String(t.value || '').replace(/\r\n?/g, '\n'); st.cur.edited = st.cur.after !== st.cur.plan.after; paintAlert(); }
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || !st || !st.cur) return;
    if (t.id === 'hvmAck') { st.cur.ack = !!t.checked; var ta = el('hvmAfter'); if (ta) st.cur.after = String(ta.value || ''); paint(); }
  });

  if (window.RmLazy) window.RmLazy.mount('hvmed', { open: open, close: close, purge: purge });
})();
