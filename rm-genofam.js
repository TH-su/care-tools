/* rm-genofam.js — 入居者マスタ：家族構成図から届いた家族の人の「直しの候補」を、確かめてから家族の欄へ反映する窓（2026-12-12 本人指示）
 *
 * 家族構成図（genogram.html・geno-fam.js）が共通 DB の geno_fam_proposals（統合 0199）へ渡した候補を一覧にし、
 * 事務所が1件ずつ確かめてから家族の欄へ反映する。自動では書き換えない。
 *  - 当てる決まりは geno-fam-calc.js（applyToFamily）。反映の直前に家族の欄を読み直し、直す前の値と今の行が同じ件だけ当てる
 *    （入居者マスタの方が先に直っている・氏名の行が無い・同じ氏名が2行の件は当てずに理由を出す）。当てない行と、
 *    間柄・住所・緊急連絡の項目はそのまま
 *  - 書くのは今の保存の口（savePartial の family・新しい保存先へ切り替えた後はその保存先）。書いた後に読み直して確かめる
 *  - 反映した・見送ったは共通 DB に残す（反映した人・時刻はログインで DB が決める）。見比べた版と違えば決めない
 *  - 事務所PCで事務所・管理者としてログインしている時だけ出す。現場の端末では読まない・出さない
 *  - 読んだ候補・家族の欄はメモリだけ（端末に残さない）。端末の用途が変わった時（devGen）は捨てる
 * 入居者マスタの画面の部品（resident-master-*.js）の名前（$・esc・devGen・apiGet・apiPostRaw・msAuthLoad_・mcHasLogin_・navEnter・navLeave・famCmp_・
 * refreshRoster・openResident・curResident）を使う。最後の部品（resident-master-boot.js）の後に読む。
 */
(function () {
  'use strict';
  var C = window.GenoFamCalc;
  var st = null, gen = 0, countGen = 0, opener = null;
  var SKIP_WHY = ['ご家族に確かめた結果、直さない', '家族構成図の書き間違い', 'ほかの記録で直し済み', 'そのほか'];

  function el(id) { return document.getElementById(id); }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function rpc(name, args) {
    return msAuthLoad_().then(function () { return window.SUAuth.client().rpc(name, args || {}); }).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883' || c === 'PGRST205' || c === '42P01'; }
  function when(at) {
    var d = at ? new Date(at) : null;
    return d && !isNaN(d) ? d.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('家族構成図からの直しの候補: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }

  /* ── 入口のボタン（事務所・管理者としてログインした事務所PCで、反映待ちがある時だけ） ── */
  function hideBtn() { var b = el('gfmOpen'); if (b) b.hidden = true; }
  function gate() {
    hideBtn();
    if (!C || !live() || typeof mcHasLogin_ !== 'function' || !mcHasLogin_() || typeof Promise === 'undefined') { purge(); return; }
    var dg = devGen, my = ++countGen;
    msAuthLoad_().then(function () { return window.SUAuth.check(); }).then(function (s) {
      if (dg !== devGen || my !== countGen || !live()) return;
      if (!(s && s.status === window.SUAuth.STATUS.OK && (s.role === 'admin' || s.role === 'office'))) { purge(); return; }
      return rpc('geno_fam_list', { p_resident: null }).then(function (d) {
        if (dg !== devGen || my !== countGen || !live() || !d || d.ok !== true) return;
        paintBtn((Array.isArray(d.rows) ? d.rows : []).length);
      });
    }).catch(function () { /* 聞けない・共通 DB にまだ無い時は出さない */ });
  }
  function paintBtn(n) {
    var b = el('gfmOpen'); if (!b) return;
    b.textContent = '👪 家族構成図からの直しの候補' + (n ? '（反映待ち ' + n + '）' : '');
    b.hidden = !n && !(el('mGenoFam') && el('mGenoFam').classList.contains('on'));
  }
  function purge() {
    gen++; countGen++; st = null;
    try { var m = el('mGenoFam'); if (m) m.classList.remove('on'); var b = el('gfmBody'); if (b) b.innerHTML = ''; hideBtn(); } catch (e) { /* そのまま */ }
  }

  /* ── 窓 ── */
  function open() {
    if (!live()) return;
    var m = el('mGenoFam'); if (!m) return;
    opener = document.activeElement;
    st = { rows: [], cur: null, msg: '', loading: true };
    m.classList.add('on'); navEnter();
    try { el('mGenoFamH').focus(); } catch (e) { /* 焦点を移せない時もそのまま */ }
    load();
  }
  function close(fromPop) {
    var m = el('mGenoFam'); if (!m || !m.classList.contains('on')) return true;
    if (st && st.cur && st.cur.writing) return false;   /* 反映・見送りを送っている間は閉じない */
    gen++; st = null; m.classList.remove('on'); el('gfmBody').innerHTML = '';
    if (!fromPop && el('sc-list') && el('sc-list').classList.contains('on')) navLeave();
    try { if (opener && opener.focus && document.contains(opener)) opener.focus(); } catch (e) { /* そのまま */ }
    gate();
    return true;
  }
  function load() {
    var S = st, my = ++gen, dg = devGen;
    if (!S) return;
    S.loading = true; paint();
    rpc('geno_fam_list', { p_resident: null }).then(function (d) {
      if (my !== gen || dg !== devGen || st !== S) return;
      if (!d || d.ok !== true) throw new Error('bad');
      S.rows = (Array.isArray(d.rows) ? d.rows : []).map(C.normRow).filter(Boolean);   // 反映・見送りの後の文（S.msg）は残す（読み直すボタンと開き直しで消す）
      paintBtn(S.rows.length);
    }).catch(function (e) {
      if (my !== gen || dg !== devGen || st !== S) return;
      S.msg = noFn(e) ? 'まだ使えません（共通のデータベースの更新が要ります）。管理者に知らせてください。' : '一覧を読めませんでした。「読み直す」を押してください。';
    }).then(function () { if (st === S) { S.loading = false; paint(); } });
  }
  /* 1件を開く: 今の家族の欄を読み、どの件を当てられるかを出す */
  function famOf(id) {
    return apiGet({ action: 'getSection', id: id, section: 'family' }, 25000).then(function (d) {
      var sec = d && d.section;
      if (!sec || String(sec.id) !== String(id)) throw new Error('この方の記録を読めませんでした');
      return { name: String(sec.name || ''), family: Array.isArray(sec.family) ? sec.family : [] };
    });
  }
  function pick(id) {
    var S = st; if (!S || (S.cur && S.cur.writing)) return;
    var row = S.rows.filter(function (r) { return r.id === String(id); })[0];
    if (!row) return;
    var cur = { row: row, loaded: false, busy: true, msg: '家族の欄を読んでいます…', picks: row.items.map(function (_, i) { return i; }), why: '', whyMore: '' };
    S.cur = cur; paint();
    var my = gen, dg = devGen;
    famOf(row.rid).then(function (f) {
      if (my !== gen || dg !== devGen || st !== S || S.cur !== cur) return;
      cur.name = f.name; cur.family = f.family; cur.loaded = true; cur.msg = '';
      var sk = C.applyToFamily(f.family, row.items).skipped.filter(function (x) { return x.why !== 'done'; }).map(function (x) { return x.i; });
      cur.picks = cur.picks.filter(function (i) { return sk.indexOf(i) < 0; });   // 当てられない件は初めから外す
    }).catch(function (e) {
      if (my !== gen || dg !== devGen || st !== S || S.cur !== cur) return;
      note('家族の欄を読む', e);
      cur.msg = '家族の欄を読み込めませんでした。通信とログインを確かめて「一覧へ戻る」から開き直してください。';
    }).then(function () { if (st === S && S.cur === cur) { cur.busy = false; paint(); } });
  }
  function back() { var S = st; if (!S || !S.cur || S.cur.writing) return; S.cur = null; paint(); }
  function editingOpen() {
    return (el('sc-edit') && el('sc-edit').classList.contains('on')) || (el('mBulk') && el('mBulk').classList.contains('on'));
  }
  /* 反映: 読み直した家族の欄に当て、当てられた件だけ書く（書き込みは再試行しない） */
  function apply() {
    var S = st, cur = S && S.cur;
    if (!cur || cur.busy || !cur.loaded) return;
    if (editingOpen()) { cur.msg = '編集画面・一括編集を閉じてから反映してください'; paint(); return; }
    if (!cur.picks.length) { cur.msg = '反映する方に✔を入れてください'; paint(); return; }
    var dg0 = devGen, g0 = gen;
    SUDialog.confirm((cur.name || cur.row.name) + ' 様の家族の欄を、✔を入れた ' + cur.picks.length + '件のとおりに直します。'
      + '\n直す前の値と今の家族の欄が違う件は直しません。\nほかの端末でこの方の編集画面・一括編集を開いている場合は、先に閉じてください。\nよろしいですか？').then(function (ok) {
      if (!ok || dg0 !== devGen || g0 !== gen || st !== S || S.cur !== cur || cur.busy) return;
      cur.busy = true; cur.writing = true; cur.msg = '家族の欄を読み直しています…'; paint();
      var rid = cur.row.rid, plan = null;
      return freshRow(cur).then(function (why) {
        if (why) throw Object.assign(new Error(why), { staff: true });
        return famOf(rid);
      }).then(function (f) {
        if (dg0 !== devGen || st !== S || S.cur !== cur) throw Object.assign(new Error('gone'), { gone: true });
        cur.family = f.family;
        plan = C.applyToFamily(f.family, cur.row.items, cur.picks);
        plan.all = C.applyToFamily(f.family, cur.row.items).skipped;   // ✔を外した件の本当の理由（添え書きに使う）
        /* 家族の欄はもう直した後の値（前に書けて印だけ残せなかった等）: 書かずに反映の印だけ残す */
        var dn = plan.skipped.filter(function (x) { return x.why === 'done'; });
        if (!plan.applied.length && dn.length && dn.length === cur.picks.length) { plan.onlyDone = dn.length; return { ok: true, onlyDone: true }; }
        if (!plan.applied.length) throw Object.assign(new Error('当てられる件がありません（' + plan.skipped.map(function (s) { return C.whyText(s.why); }).join('・') + '）。家族の欄は書き換えていません。'), { staff: true });
        cur.msg = '家族の欄を書いています…'; paint();
        var keep = plan.family.filter(function (x) { return x && (x.name || x.phone || x.address); });
        plan.keep = keep;
        /* 連絡の順番（1〜3）が2人に重なる・氏名の無い人に番号がある時は書かない（2026-12-13・fam-contact-calc.js） */
        var fcErr = window.FamContactCalc ? window.FamContactCalc.check(keep) : [];
        if (fcErr.length) throw Object.assign(new Error('この候補を当てると、' + fcErr.join('') + ' 入居者マスタの編集画面で家族の連絡の順番を直してから反映してください。家族の欄は書き換えていません。'), { staff: true });
        /* 氏名を添える（一括編集と同じ。開いてから別の方に変わっていたらサーバーが中止する） */
        return apiPostRaw({ action: 'savePartial', changes: [{ id: rid, name: f.name || undefined, fields: { family: keep } }] }, 60000);
      }).then(function (d) {
        if (d && d.onlyDone) return null;
        if (!d || d.ok !== true) throw Object.assign(new Error('家族の欄を書けませんでした' + (d && d.error ? '（' + String(d.error).slice(0, 80) + '）' : '') + '。家族の欄は書き換えていません。'), { staff: true });
        return famOf(rid);
      }).then(function (f) {
        if (f && JSON.stringify(famCmp_(f.family)) !== JSON.stringify(famCmp_(plan.keep))) {
          throw Object.assign(new Error('書いた後に読み直すと、家族の欄が直した内容と違います。この方の家族の欄を開いて確かめてください（候補は反映待ちのまま残します）。'), { staff: true });
        }
        cur.msg = '反映の印を残しています…'; paint();
        var cnt = plan.onlyDone || (plan.applied.length + plan.skipped.filter(function (x) { return x.why === 'done'; }).length);
        var all = cur.row.items.length;
        /* 一部だけの時は、送られた件のうち何件か・残りの理由を添える（家族構成図にも出る） */
        var rest = cur.row.items.map(function (_, i) { return i; }).filter(function (i) { return plan.applied.indexOf(i) < 0 && !plan.skipped.some(function (x) { return x.i === i && x.why === 'done'; }); });
        var why = rest.map(function (i) {
          var sk = plan.skipped.filter(function (x) { return x.i === i; })[0] || (plan.all || []).filter(function (x) { return x.i === i && x.why !== 'done'; })[0];
          return cur.row.items[i].before.name + '：' + (sk ? C.whyText(sk.why) : '反映しないことにした');
        });
        var nt = cnt < all ? (all + '件のうち ' + cnt + '件を反映。' + why.join('／')).slice(0, 200) : null;
        return rpc('geno_fam_done', { p_id: cur.row.id, p_state: 'applied', p_note: nt, p_count: cnt, p_rev: cur.row.rev });
      }).then(function (d) {
        if (!d || d.ok !== true) {
          note('反映の印', d && d.error);
          return { warn: '家族の欄は直しましたが、反映の印を残せませんでした（' + (d && d.error === 'stale' ? '開いている間に家族構成図から送り直されました' : '受け付けられませんでした') + '）。一覧に残っている時は、開いてもう一度「✔を入れた件を反映する」を押すと、印だけを残します。' };
        }
        return {};
      }).then(function (res) {
        if (st !== S) return;
        var sk2 = plan.skipped.filter(function (x) { return x.why !== 'done'; });
        var skip = sk2.length ? '\n直さなかった件: ' + sk2.map(function (s) { return C.whyText(s.why); }).join('・') : '';
        try { if (typeof refreshRoster === 'function') refreshRoster(); } catch (e) { note('名簿の取り直し', e); }
        try { if (typeof curResident !== 'undefined' && curResident && String(curResident.id) === rid && typeof openResident === 'function') openResident(rid); } catch (e) { note('開き直し', e); }
        cur.writing = false; cur.busy = false; S.cur = null;
        S.msg = (cur.name || cur.row.name) + ' 様の家族の欄を ' + (plan.onlyDone ? 'もう直してあったため、反映の印だけ残しました。' : plan.applied.length + '件直しました。') + (res && res.warn ? res.warn : '') + skip;
        load();
      }).catch(function (e) {
        if (st !== S || S.cur !== cur) return;
        if (!(e && (e.staff || e.gone))) note('反映', e);
        cur.writing = false; cur.busy = false;
        cur.msg = e && e.staff ? e.message : '反映できませんでした（通信とログインを確かめてください）。書けたか分からない時は、この方の家族の欄を開いて確かめてください。';
        paint();
      });
    });
  }
  /* 送る直前に候補を読み直す（開いている間に家族構成図から送り直された・ほかの方が決めた時は書かない）。同じなら ''、違えば職員向けの文 */
  function freshRow(cur) {
    return rpc('geno_fam_list', { p_resident: cur.row.rid }).then(function (d) {
      var rows = (d && d.ok === true && Array.isArray(d.rows) ? d.rows : []).map(C.normRow).filter(Boolean);
      var now = rows.filter(function (r) { return r.id === cur.row.id; })[0];
      if (!now) return 'この候補が見つかりません。一覧を読み直してください。';
      if (now.state !== 'pending') return 'この候補はほかの方が先に' + (now.state === 'applied' ? '反映' : '見送り') + 'しました。';
      if (now.rev !== cur.row.rev) return '開いている間に家族構成図から送り直されました。一覧へ戻って開き直してください。';
      return '';
    });
  }
  function skip() {
    var S = st, cur = S && S.cur;
    if (!cur || cur.busy) return;
    var w = cur.why || '', more = String(cur.whyMore || '').trim();
    if (!w) { cur.msg = '見送る理由を選んでください'; paint(); return; }
    var reason = (w + (more ? '・' + more : '')).slice(0, 200);
    cur.busy = true; cur.writing = true; cur.msg = '見送りを残しています…'; paint();
    rpc('geno_fam_done', { p_id: cur.row.id, p_state: 'skipped', p_note: reason, p_count: null, p_rev: cur.row.rev }).then(function (d) {
      if (st !== S || S.cur !== cur) return;
      cur.writing = false; cur.busy = false;
      if (!d || d.ok !== true) { cur.msg = d && d.error === 'stale' ? '開いている間に家族構成図から送り直されました。一覧へ戻って開き直してください。' : '見送りを残せませんでした（' + String(d && d.error || '') + '）'; paint(); return; }
      S.cur = null; S.msg = '見送りを残しました（家族の欄は書き換えていません）。'; load();
    }).catch(function (e) {
      if (st !== S || S.cur !== cur) return;
      note('見送り', e); cur.writing = false; cur.busy = false; cur.msg = '見送りを残せませんでした。通信とログインを確かめてください。'; paint();
    });
  }

  /* ── 描く ── */
  function paint() {
    var S = st, box = el('gfmBody'); if (!box || !S) return;
    var h = '';
    if (S.msg) h += '<p class="yr-note" role="status">' + esc(S.msg).replace(/\n/g, '<br>') + '</p>';
    if (S.loading) { box.innerHTML = h + '<p class="yr-note">読み込んでいます…</p>'; return; }
    var cur = S.cur;
    if (!cur) {
      h += '<p class="yr-note">家族構成図で家族の方（氏名・続柄・連絡先・キーパーソン）を直した時に届きます。開いて確かめてから家族の欄へ反映します（自動では書き換えません）。</p>';
      if (!S.rows.length) h += '<p class="yr-note">反映待ちの候補はありません。</p>';
      S.rows.forEach(function (r) {
        h += '<div class="gfm-row"><div><b>' + esc(r.name || ('利用者No ' + r.rid)) + ' 様</b>　' + r.items.length + '人分<br><span class="yr-note">' + esc(when(r.sentAt)) + (r.sentBy ? '・' + esc(r.sentBy) : '') + '</span></div>'
          + '<button type="button" class="btn btn-sec" data-gfm-pick="' + esc(r.id) + '">開く</button></div>';
      });
      box.innerHTML = h; return;
    }
    h += '<p><b>' + esc(cur.name || cur.row.name) + ' 様</b>（' + esc(when(cur.row.sentAt)) + (cur.row.sentBy ? '・' + esc(cur.row.sentBy) : '') + ' に家族構成図から）</p>';
    if (cur.msg) h += '<p class="yr-note" role="status">' + esc(cur.msg) + '</p>';
    var plan = cur.loaded ? C.applyToFamily(cur.family, cur.row.items) : null;
    cur.row.items.forEach(function (it, i) {
      var sk = plan ? plan.skipped.filter(function (s) { return s.i === i; })[0] : null;
      var fs = C.diffFields(it.before, it.after);
      h += '<fieldset class="gfm-item"><legend><label class="gfm-chk"><input type="checkbox" data-gfm-i="' + i + '"' + (cur.picks.indexOf(i) >= 0 ? ' checked' : '') + ((sk && sk.why !== 'done') || cur.busy ? ' disabled' : '') + '> '
        + esc(it.before.name) + '</label></legend><ul class="gfm-diffs">';
      fs.forEach(function (f) {
        h += '<li><span class="gfm-f">' + esc(C.fieldLabel(f)) + '</span>今：<b>' + esc(C.show(it.before, f)) + '</b> → 直す後：<b>' + esc(C.show(it.after, f)) + '</b></li>';
      });
      h += '</ul>' + (sk ? (sk.why === 'done' ? '<p class="gfm-why">もう直した後の値です（反映すると、家族の欄は書かずに反映の印だけ残します）。</p>' : '<p class="gfm-why">直せません：' + esc(C.whyText(sk.why)) + '</p>') : '') + '</fieldset>';
    });
    var dis = (!cur.loaded || cur.busy) ? ' disabled' : '';
    h += '<div class="yj-actions"><button type="button" class="btn btn-gray" data-gfm="back"' + (cur.writing ? ' disabled' : '') + '>← 一覧へ戻る</button>'
      + '<button type="button" class="btn" data-gfm="apply"' + dis + '>✔を入れた件を反映する</button></div>';
    h += '<div class="hvm-skip"><label class="yr-note" for="gfmWhy">反映しない時は理由を残す（家族構成図に「見送り」と出ます）</label><div class="yj-actions">'
      + '<select id="gfmWhy"><option value="">（理由を選ぶ）</option>' + SKIP_WHY.map(function (w) { return '<option' + (cur.why === w ? ' selected' : '') + '>' + esc(w) + '</option>'; }).join('') + '</select>'
      + '<input type="text" id="gfmWhyMore" maxlength="150" placeholder="補足（任意）" aria-label="見送る理由の補足" value="' + esc(cur.whyMore || '') + '">'
      + '<button type="button" class="btn btn-sec" data-gfm="skip"' + (cur.busy ? ' disabled' : '') + '>見送る</button></div></div>';
    box.innerHTML = h;
  }

  /* ── つなぐ ── */
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#gfmOpen,#gfmClose,#gfmReload,[data-gfm],[data-gfm-pick]') : null;
    if (!t) return;
    if (t.id === 'gfmOpen') return open();
    if (t.id === 'gfmClose') return close(false);
    if (t.id === 'gfmReload') { if (st && !(st.cur && st.cur.writing)) { st.cur = null; st.msg = ''; load(); } return; }
    if (t.hasAttribute('data-gfm-pick')) return pick(t.getAttribute('data-gfm-pick'));
    var a = t.getAttribute('data-gfm');
    if (a === 'back') return back();
    if (a === 'apply') return apply();
    if (a === 'skip') return skip();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    var m = el('mGenoFam'); if (!m || !m.classList.contains('on') || !ev.target || !m.contains(ev.target)) return;
    close(false);
  });
  document.addEventListener('change', function (ev) {
    var t = ev.target; if (!t || !st || !st.cur) return;
    if (t.hasAttribute && t.hasAttribute('data-gfm-i')) {
      var i = +t.getAttribute('data-gfm-i'), p = st.cur.picks.filter(function (x) { return x !== i; });
      if (t.checked) p.push(i);
      st.cur.picks = p.sort(function (a, b) { return a - b; });
    }
    if (t.id === 'gfmWhy') st.cur.why = String(t.value || '');
  });
  document.addEventListener('input', function (ev) {
    var t = ev.target; if (!t || !st || !st.cur) return;
    if (t.id === 'gfmWhyMore') st.cur.whyMore = String(t.value || '');
  });

  window.RmGenoFam = { gate: gate, purge: purge, isOpen: function () { var m = el('mGenoFam'); return !!(m && m.classList.contains('on')); }, close: close };
})();
