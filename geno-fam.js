/* geno-fam.js — 家族構成図：入居者マスタの家族の欄を正本として読み、図の上で直した家族の人を
 *               入居者マスタへ「直しの候補」として送る（2026-12-12 本人指示）
 *
 * genogram.html の本体が渡す口（window.GenoFamHost: 図の状態・beforeChange・render・showProperties・currentNode・addNode・flashStatus・
 * 図とこの方の結び付け・ログインの部品の読み込み）と SUDialog を使う。genogram.html の本体のスクリプトの後に読む。照らす決まりは geno-fam-calc.js（純関数）。
 *  - 読むのは、入居者マスタから ?resident= で開いた方の図（文書名がその方の氏名と同じ時だけ・suGenoMasterIdFor）を、
 *    事務所の端末で事務所・管理者としてログインし、入居者マスタを新しい保存先へ切り替えた後（SUResRead.liveReady）の時だけ。
 *    現場の端末・ログインしていない・確かめられない時は何もしない（ボタンも出さない・Google へは読みに行かない）
 *  - 読んだ家族の欄と、画面で直した連絡先はメモリだけ（端末の控え・図の文書に書かない）。図の文書に足すのは
 *    キーパーソンの印（kp・図に描く）と、氏名を直した人の結び付けの印（famLink・入居者マスタの氏名）だけ
 *  - 開いただけでは図を書き換えない。違いは「入居者マスタの家族」の窓に出し、人が選んだ時だけ図を合わせる・候補を送る
 *  - 候補はその場で1回だけ送る（送信待ちの控えは作らない）。送れなかった時は図はそのままで、もう一度送れる
 *  - 図にしかいない人（本人・亡くなった方を含む）は送らない。入居者マスタにしかいない人は一覧で見せ、押した時だけ図に足す
 *  - 開いている図・方が変わった（世代が違う）答えは捨てる
 */
(function () {
  'use strict';
  var C = window.GenoFamCalc;
  var RES_READ = 'su-res-read.js?v=2026-12-14';
  var S = null, gen = 0, opener = null;

  function el(id) { return document.getElementById(id); }
  /* 家族構成図の本体（genogram.html の包みの中）が渡す口。無い時は何もしない */
  function H() { return window.GenoFamHost || null; }
  function host(name) {
    var h = H(), f = h && h[name];
    return typeof f === 'function' ? f.apply(null, Array.prototype.slice.call(arguments, 1)) : undefined;
  }
  function st() { return host('state') || null; }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('家族構成図の家族: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }
  function field() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return false; } }
  function docName() {
    var s = st(); if (s && s.clientName) return String(s.clientName);
    var c = el('clientName'); return c ? String(c.value || '').trim() : '';
  }
  function residentId() {
    if (field() || !H() || !window._suMasterId) return '';
    return String(host('masterIdFor', docName(), window._suMasterId, window._suMasterName) || '');
  }
  function nodes() { var s = st(); return (s && s.doc && Array.isArray(s.doc.nodes)) ? s.doc.nodes : []; }
  /* 結び付けの印を、この画面で結び付けた分（メモリ）で補った人の一覧（図の文書は書き換えない） */
  function linkedNodes() {
    return nodes().map(function (n) {
      if (!n || n.famLink || !S || !S.links[String(n.id)]) return n;
      var c = {}; for (var k in n) if (Object.prototype.hasOwnProperty.call(n, k)) c[k] = n[k];
      c.famLink = S.links[String(n.id)]; return c;
    });
  }
  /* 今の図が読んだ方の図の時だけ照らす（まとめ反映が図を一時的に差し替えている間・別の図を開いた直後は照らさない） */
  function current() { return !!(S && S.status === 'ready' && C && tokenNow() === S.token); }
  function calc() { return current() ? C.rows(linkedNodes(), S.fam, S.phones, S.edited, S.contacts) : null; }

  /* ── 読み込み ── */
  var resReadLoading = null;
  function loadResRead() {
    if (window.SUResRead) return Promise.resolve();
    if (resReadLoading) return resReadLoading;
    resReadLoading = new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = RES_READ; s.onload = function () { ok(); }; s.onerror = function () { resReadLoading = null; ng(new Error('load')); };
      document.head.appendChild(s);
    });
    return resReadLoading;
  }
  function rpc(name, args) {
    var auth = host('authLoad') || Promise.resolve();
    return Promise.resolve(auth).then(function () {
      if (!window.SUAuth || typeof window.SUAuth.client !== 'function') throw Object.assign(new Error('noauth'), { code: 'noauth' });
      return window.SUAuth.client().rpc(name, args || {});
    }).then(function (r) { if (r && r.error) throw r.error; return r ? r.data : null; });
  }
  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883' || c === 'PGRST205' || c === '42P01'; }

  function tokenNow() { var rid = residentId(); return rid ? rid + '|' + (C ? C.key(docName()) : docName()) : ''; }
  /* 図を読み込んだ・新しくした・保存した時に genogram.html が呼ぶ。開いている方と図が同じなら何もしない */
  function onDoc() {
    var t = tokenNow();
    if (S && S.token === t) { paint(); return; }
    gen++;
    S = t ? { token: t, rid: t.split('|')[0], status: 'checking', fam: null, phones: {}, contacts: {}, edited: {}, links: {}, choice: {}, dropped: {}, server: '?', pending: null, last: null, sending: false } : null;
    if (!t) { closeModal(); paint(); return; }
    paint(); load();
  }
  function load() {
    var my = gen, rid = S.rid;
    loadResRead().then(function () {
      return window.SUResRead && typeof window.SUResRead.liveReady === 'function' ? window.SUResRead.liveReady() : false;
    }).then(function (ok) {
      if (my !== gen || !S) return;
      if (!ok || field()) { S.status = 'off'; paint(); return; }
      S.status = 'loading'; paint();
      return window.SUResRead.call({ action: 'getSection', id: rid, section: 'family' },
        function () { return Promise.reject(new Error('この画面は Google から読みません')); }, { screen: 'genogram' })
        .then(function (d) {
          if (my !== gen || !S || field()) return;
          var sec = d && d.section;
          if (!sec || typeof sec !== 'object' || String(sec.id) !== rid) throw new Error('shape');
          S.fam = Array.isArray(sec.family) ? sec.family : [];
          S.status = 'ready';
          var L = C.link(nodes(), S.fam);
          L.pairs.forEach(function (p) { S.links[p.nodeId] = p.m.name; });
          paint(); loadPending();
        });
    }).catch(function (e) {
      if (my !== gen || !S) return;
      note('読み込み', e); S.status = 'ng'; paint();
    });
  }
  function loadPending() {
    var my = gen, rid = S.rid;
    rpc('geno_fam_list', { p_resident: rid }).then(function (d) {
      if (my !== gen || !S) return;
      if (!d || d.ok !== true) throw new Error('shape');
      var rows = (Array.isArray(d.rows) ? d.rows : []).map(C.normRow).filter(Boolean);
      S.pending = rows.filter(function (r) { return r.state === 'pending'; })[0] || null;
      S.last = rows.filter(function (r) { return r.state !== 'pending'; })[0] || null;
      S.server = 'ok'; adoptPending(); paint();
    }).catch(function (e) {
      if (my !== gen || !S) return;
      S.server = noFn(e) ? 'nofn' : 'ng'; if (!noFn(e)) note('候補の一覧', e); paint();
    });
  }

  /* 反映待ちの候補に入っている方は、図を開き直した後も「送る」を既定にする（送る時は mergeAfter で反映待ちの直しを引き継ぐ。
     開き直した後に別の方だけ送って、前に送った直しを黙って消さないため） */
  function adoptPending() {
    if (!current() || !S.pending) return;
    var L = C.link(linkedNodes(), S.fam);
    S.pending.items.forEach(function (it) {
      var k = C.key(it.before.name);
      L.pairs.forEach(function (p) {
        if (p.dead || C.key(p.m.name) !== k || !C.same(p.m, it.before, C.hasContact(it) ? C.FIELDS : C.BASE)) return;
        if (!Object.prototype.hasOwnProperty.call(S.edited, p.nodeId)) S.edited[p.nodeId] = true;
      });
    });
  }
  /* 反映待ちの候補のうち、今回の窓で扱わない方（違いの一覧に出ていない方）の件。送る時に残す。
     この画面で「合わせる」にした方（dropped）は残さない（消えるより戻る方に倒すが、人が外した方は戻さない） */
  function carryOver(R) {
    if (!S.pending) return [];
    var seen = {};
    R.rows.forEach(function (r) { seen[C.key(r.before.name)] = true; });
    return S.pending.items.filter(function (it) { var k = C.key(it.before.name); return !seen[k] && !S.dropped[k]; });
  }
  function pendOf(r) {
    if (!S.pending) return null;
    return S.pending.items.filter(function (it) { return C.key(it.before.name) === C.key(r.before.name); })[0] || null;
  }
  /* 送る直前に反映待ちの一覧を読み直す（読めていない・古い一覧で差し替えて、前に送った件や見送られた件を取り違えないため）。読めれば true */
  async function refreshPending() {
    var my = gen;
    try {
      var d = await rpc('geno_fam_list', { p_resident: S.rid });
      if (my !== gen || !S) return false;
      if (!d || d.ok !== true) throw new Error('shape');
      var rows = (Array.isArray(d.rows) ? d.rows : []).map(C.normRow).filter(Boolean);
      S.pending = rows.filter(function (r) { return r.state === 'pending'; })[0] || null;
      S.last = rows.filter(function (r) { return r.state !== 'pending'; })[0] || null;
      S.server = 'ok';
      return true;
    } catch (e) {
      if (my !== gen || !S) return false;
      if (noFn(e)) { S.server = 'nofn'; return false; }
      note('候補の一覧', e); S.server = 'ng'; return false;
    }
  }
  /* まだ送っていない連絡先・連絡の順番・時間帯・方法の直しがあるか（閉じる・別の図を開く前の確かめに使う。どれも図に保存しない） */
  function unsent() {
    var R = calc(); if (!R) return false;
    return R.rows.some(function (r) {
      var mem = ['phone'].concat(C.CONTACT).filter(function (f) {
        if (r.fields.indexOf(f) < 0) return false;
        return f === 'phone' ? Object.prototype.hasOwnProperty.call(S.phones, r.nodeId)
          : !!(S.contacts[r.nodeId] && Object.prototype.hasOwnProperty.call(S.contacts[r.nodeId], f));
      });
      if (!mem.length) return false;
      var p = pendOf(r);   // 同じ値をもう送ってあれば数えない（メモリだけの項目だけを比べる）
      if (!p) return true;
      var pa = C.person(p.after);
      return mem.some(function (f) { return pa[f] !== r.after[f]; });
    });
  }
  /* 図を丸ごと差し替えた時（版の履歴で戻す・全部消す・別の方の図で空にする）に genogram.html が呼ぶ。前の図の印を捨てて読み直す */
  function reset() {
    /* 同じ方の図のままなら、結び付け・直した印・連絡先は引き継ぐ（全部消す・版で戻すの後に「元に戻す」で戻した時に、
       まだ保存していない氏名の直しの結び付けと、送っていない連絡先を失わないため） */
    var keep = S && S.token === tokenNow() ? { links: S.links, edited: S.edited, phones: S.phones, contacts: S.contacts } : null;
    S = null; onDoc();
    if (keep && S) { S.links = keep.links; S.edited = keep.edited; S.phones = keep.phones; S.contacts = keep.contacts; }
  }

  /* ── 人の欄（連絡先・キーパーソン）── */
  function pairOf(id) {
    if (!current()) return null;
    var L = C.link(linkedNodes(), S.fam);
    for (var i = 0; i < L.pairs.length; i++) if (L.pairs[i].nodeId === String(id)) return L.pairs[i];
    return null;
  }
  /* showProperties が人を選んだ時に呼ぶ */
  function panel(n) {
    var ph = el('pPhone'), kp = el('pKp'), hint = el('pFamHint');
    if (!ph || !kp) return;
    kp.checked = !!(n && n.kp);
    var pr = n ? pairOf(n.id) : null;
    var row = el('pPhoneRow');
    if (row) row.hidden = !pr || !!n.deceased;
    if (pr) ph.value = Object.prototype.hasOwnProperty.call(S.phones, String(n.id)) ? S.phones[String(n.id)] : pr.m.phone;
    else ph.value = '';
    ctPanel(n, pr);
    if (hint) {
      hint.hidden = !S || S.status !== 'ready' || !n || n.isIP;
      hint.textContent = !n ? '' : n.deceased ? '亡くなった方は図の側だけに残します（入居者マスタへは送りません）。'
        : pr ? '入居者マスタの家族の欄の方です。直した時は「入居者マスタの家族」から直しの候補を送れます（連絡先は図に保存しません）。'
        : '入居者マスタの家族の欄にいない方です（図の側だけに残します）。';
    }
  }
  /* 連絡の順番・時間帯・方法の欄（2026-12-13 本人指示）。値は入居者マスタの家族の欄の値か、この画面で直したメモリの値。図には書かない */
  function ctVal(id, pr, f) {
    var c = S && S.contacts[String(id)];
    return c && Object.prototype.hasOwnProperty.call(c, f) ? c[f] : pr.m[f];
  }
  function ctPanel(n, pr) {
    var row = el('pFamCtRow'), o = el('pCtOrder'), m = el('pCtMethod'), t = el('pCtTime');
    if (!row || !o || !m || !t) return;
    var F = window.FamContactCalc;
    row.hidden = !pr || !n || !!n.deceased || !F;
    if (row.hidden) return;
    o.innerHTML = '<option value="">（決めていない）</option>' + F.ORDERS.map(function (x) { return '<option value="' + x + '">' + x + '番</option>'; }).join('');
    o.value = ctVal(n.id, pr, 'contactOrder') || '';
    var mv = ctVal(n.id, pr, 'contactMethod') || '', ms = F.METHODS.slice();
    if (mv && ms.indexOf(mv) < 0) ms.push(mv);   // 選択肢に無い前の値も消さずに出す
    m.innerHTML = '<option value="">（決めていない）</option>' + ms.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('');
    m.value = mv;
    t.value = ctVal(n.id, pr, 'contactTime') || '';
  }
  function ctSet(f, v) {
    var n = host('currentNode'); if (!n || !S || !pairOf(n.id)) return;
    var id = String(n.id);
    (S.contacts[id] = S.contacts[id] || {})[f] = v; edited(n.id);
  }
  /* 氏名・続柄を直した時に genogram.html が呼ぶ */
  function edited(id) { if (S && id != null) { S.edited[String(id)] = true; delete S.choice[String(id)]; paint(); } }
  function bindPanel() {
    var kp = el('pKp'), ph = el('pPhone');
    if (kp) kp.addEventListener('change', function () {
      var n = host('currentNode'); if (!n) return;
      host('beforeChange');
      n.kp = !!kp.checked;   // 外した時も「外した」を図に持つ（印が無い＝触っていない＝入居者マスタのまま）
      edited(n.id); host('render');
    });
    if (ph) ph.addEventListener('input', function () {
      var n = host('currentNode'); if (!n || !S || !pairOf(n.id)) return;
      S.phones[String(n.id)] = ph.value; edited(n.id);
    });
    var co = el('pCtOrder'), cm = el('pCtMethod'), ct = el('pCtTime');
    if (co) co.addEventListener('change', function () { ctSet('contactOrder', co.value); });
    if (cm) cm.addEventListener('change', function () { ctSet('contactMethod', cm.value); });
    if (ct) ct.addEventListener('input', function () { ctSet('contactTime', ct.value); });
  }

  /* ── 見出しのボタン ── */
  function paint() {
    var b = el('btnFam'); if (!b) return;
    if (!S || S.status === 'off' || S.status === 'checking') { b.hidden = true; return; }
    b.hidden = false;
    var R = calc(), n = R ? R.rows.length : 0;
    b.textContent = S.status === 'loading' ? '入居者マスタの家族（読み込み中）'
      : S.status === 'ng' ? '入居者マスタの家族（読めません）'
      : '入居者マスタの家族' + (n ? '（違い ' + n + '）' : '');
    b.classList.toggle('fam-diff', n > 0);
    if (el('famModal') && !el('famModal').hidden) paintModal();
  }

  /* ── 窓 ── */
  function when(at) {
    var d = at ? new Date(at) : null;
    return d && !isNaN(d) ? d.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  }
  /* 送れない時（形が合わない・共通 DB に候補の仕組みがまだ無い）は「図を合わせる」に倒す（どちらも選ばれていない行を作らない） */
  function choiceOf(r) {
    var c = S.choice[r.nodeId]; if (c !== 'send' && c !== 'match') c = r.action;
    return c === 'send' && (r.why || S.server === 'nofn') ? 'match' : c;
  }
  function paintModal() {
    var box = el('famBody'); if (!box) return;
    if (!S) { box.innerHTML = '<p class="fam-note">この図では使えません。</p>'; return; }
    if (S.status === 'loading') { box.innerHTML = '<p class="fam-note">入居者マスタの家族の欄を読んでいます…</p>'; el('btnFamDo').disabled = true; return; }
    if (S.status !== 'ready') {
      box.innerHTML = '<p class="fam-note">入居者マスタの家族の欄を読めませんでした。通信とログインを確かめて、図を開き直してください（図はこのまま使えます）。</p>';
      el('btnFamDo').disabled = true; return;
    }
    var R = calc(), h = [];
    if (!R) { box.innerHTML = '<p class="fam-note">図を読み込んでいます。少し待ってから開き直してください。</p>'; el('btnFamDo').disabled = true; return; }
    h.push('<p class="fam-note">入居者マスタの家族の欄が正本です。違う方は、図を入居者マスタに合わせるか、入居者マスタへ「直しの候補」を送るかを選んでください。'
      + '入居者マスタは、事務所が確かめてから直します（自動では書き換えません）。</p>');
    if (S.server === 'nofn') h.push('<p class="fam-warn">入居者マスタへ候補を送る仕組みがまだ準備中のため、送れません（図を合わせることはできます）。</p>');
    if (S.pending) h.push('<p class="fam-state">反映待ちの候補があります（' + esc(when(S.pending.sentAt)) + '・' + S.pending.items.length + '人分）。もう一度送ると、この候補を差し替えます。</p>');
    else if (S.last) h.push('<p class="fam-state">前に送った候補は' + (S.last.state === 'applied'
        ? '入居者マスタへ反映されました' + (S.last.doneCount != null && S.last.doneCount < S.last.items.length ? '（' + S.last.items.length + '人分のうち ' + S.last.doneCount + '人分）' : '')
        : '見送られました') + '（' + esc(when(S.last.doneAt)) + (S.last.doneNote ? '・' + esc(S.last.doneNote) : '') + '）。</p>');
    if (!R.rows.length) h.push('<p class="fam-ok">図の家族と入居者マスタの家族の欄に違いはありません。</p>');
    R.rows.forEach(function (r, i) {
      var c = choiceOf(r), nm = r.after.name || r.before.name;
      h.push('<fieldset class="fam-row"><legend>' + esc(nm) + '</legend><ul class="fam-diffs">');
      r.fields.forEach(function (f) {
        h.push('<li><span class="fam-f">' + esc(C.fieldLabel(f)) + '</span>入居者マスタ：<b>' + esc(C.show(r.before, f)) + '</b>　図：<b>' + esc(C.show(r.after, f)) + '</b></li>');
      });
      h.push('</ul><label class="fam-opt"><input type="radio" name="famc' + i + '" value="match" data-node="' + esc(r.nodeId) + '"' + (c === 'match' ? ' checked' : '') + '> 図を入居者マスタに合わせる</label>');
      h.push('<label class="fam-opt"><input type="radio" name="famc' + i + '" value="send" data-node="' + esc(r.nodeId) + '"' + (c === 'send' ? ' checked' : '') + (r.why || S.server === 'nofn' ? ' disabled' : '') + '> 入居者マスタへ直しの候補を送る</label>');
      if (r.why) h.push('<p class="fam-why">送れません：' + esc(C.whyText(r.why)) + '</p>');
      /* 送る時に引き継ぐ反映待ちの直し（今回の図では直していない項目）を見せる */
      var mg = C.mergeAfter(r.before, r.after, pendOf(r)), keepF = C.diffFields(r.after, mg);
      if (keepF.length) h.push('<p class="fam-note">送る時は、反映待ちの直しも引き継ぎます：' + keepF.map(function (f) { return esc(C.fieldLabel(f)) + ' → ' + esc(C.show(mg, f)); }).join('・') + '</p>');
      h.push('</fieldset>');
    });
    var only = R.famOnly;
    if (only.length) {
      h.push('<h3 class="fam-h">入居者マスタにいて、図にいない方</h3><ul class="fam-only">');
      only.forEach(function (o) {
        h.push('<li><span>' + esc(o.m.name) + (o.m.relation ? '（' + esc(o.m.relation) + '）' : '') + (o.m.kp ? '・KP' : '') + '</span>'
          + (o.dup ? '<span class="fam-why">同じ氏名の方が2人以上いるため結び付けません</span>'
                   : '<button class="hbtn" data-famadd="' + o.idx + '">図に足す</button>') + '</li>');
      });
      h.push('</ul>');
    }
    if (R.graphOnly) h.push('<p class="fam-note">図にだけいる方が ' + R.graphOnly + '人います。入居者マスタへは送らず、図の側だけに残します（本人・亡くなった方は数えていません）。</p>');
    box.innerHTML = h.join('');
    var any = R.rows.length > 0;
    el('btnFamDo').disabled = !any || S.sending;
    Array.prototype.forEach.call(box.querySelectorAll('input[type=radio]'), function (x) {
      x.addEventListener('change', function () { if (x.checked) S.choice[x.getAttribute('data-node')] = x.value; });
    });
    Array.prototype.forEach.call(box.querySelectorAll('[data-famadd]'), function (b) {
      b.addEventListener('click', function () { addFromMaster(+b.getAttribute('data-famadd')); });
    });
  }
  function openModal() {
    if (!S || S.status === 'off' || S.status === 'checking') return;
    opener = document.activeElement;
    el('famModal').hidden = false;
    paintModal();
    if (S.status === 'ready' && S.server !== 'ok') loadPending();
    try { el('btnFamClose').focus(); } catch (e) { /* 焦点を移せない時もそのまま */ }
  }
  function closeModal() {
    var m = el('famModal'); if (!m || m.hidden) return;
    if (S && S.sending) return;   // 送っている間は閉じない
    m.hidden = true;
    try { if (opener && opener.focus) opener.focus(); } catch (e) { /* 戻せない時もそのまま */ }
  }
  /* 入居者マスタにしかいない方を図に足す（押した時だけ・連絡先は入れない） */
  function addFromMaster(idx) {
    if (!current() || !H()) return;
    var o = calc().famOnly.filter(function (x) { return x.idx === idx && !x.dup; })[0]; if (!o) return;
    host('addNode', 'unknown');
    var n = host('currentNode'); if (!n) return;
    var p = C.addPatch(o.m);
    n.name = p.name; n.relation = p.relation; if (p.kp) n.kp = true; n.famLink = p.famLink;
    S.links[String(n.id)] = p.famLink;
    host('render'); host('showProperties');
    paint();
    host('flashStatus', '「' + p.name + '」さんを図に足しました。位置と線を整えて保存してください');
  }
  /* 選んだとおりにする: 図を合わせる分は1回の変更として図へ（元に戻せる）、送る分は入居者マスタへ候補を1回送る */
  async function doIt() {
    if (!current() || S.sending) return;
    var my = gen, R = calc(), match = [], send = [];
    R.rows.forEach(function (r) { (choiceOf(r) === 'send' && !r.why ? send : match).push(r); });
    if (send.length && S.server === 'nofn') { await SUDialog.alert('入居者マスタへ候補を送る仕組みがまだ準備中です。「図を入居者マスタに合わせる」を選んでください。'); return; }
    /* 送る時と、反映待ちの方を合わせる時は、反映待ちの一覧を読み直してから決める（読めなければ何もしない） */
    if (send.length || S.pending) {
      S.sending = true;
      var fresh = await refreshPending();
      if (S) S.sending = false;
      if (my !== gen || !current()) return;
      if (!fresh) {
        paint();
        if (send.length || S.server !== 'nofn') {
          await SUDialog.alert('入居者マスタの反映待ちの候補を確かめられませんでした。通信とログインを確かめて、もう一度押してください（図はそのままです）。');
          return;
        }
      }
    }
    /* 反映待ちの同じ方の直し（今回直していない項目）を引き継ぐ */
    var its = C.items(send.map(function (r) { return { action: 'send', before: r.before, after: C.mergeAfter(r.before, r.after, pendOf(r)) }; }));
    /* 反映待ちの候補に入っている方を「合わせる」にした時は、その方を外した候補に差し替える（残りが無ければ事務所に見送ってもらう） */
    var pendHit = match.filter(function (r) { return !!pendOf(r); });
    var carry = (its.length || pendHit.length) ? carryOver(R) : [];
    its = its.concat(carry).slice(0, C.MAX_ITEMS);
    var names = function (rs) { return rs.map(function (r) { return r.before.name; }).join('・'); };
    var msg = its.length
      ? '入居者マスタへ ' + its.length + '人分の直しの候補を送ります。入居者マスタは事務所が確かめてから直します。'
        + (carry.length ? '\n反映待ちのまま一緒に送り直す方: ' + names(carry) : '')
        + (match.length ? '\n図を入居者マスタに合わせる方: ' + names(match) : '')
      : '図を入居者マスタに合わせます: ' + names(match)
        + (match.some(function (r) { return S.edited[r.nodeId]; }) ? '\nこの画面で直した値は元に戻ります（元に戻すで戻せます）。' : '')
        + (pendHit.length ? '\n反映待ちの候補に入っているこの方の直しは、入居者マスタの「家族構成図からの直しの候補」で見送ってください。' : '');
    if (!(await SUDialog.confirm(msg + '\nよろしいですか？'))) return;
    if (my !== gen || !current()) return;   // 確かめの間に別の図を開いた
    if (match.length) {
      host('beforeChange');
      var byId = {}; nodes().forEach(function (n) { if (n) byId[String(n.id)] = n; });
      match.forEach(function (r) {
        var n = byId[r.nodeId]; if (!n) return;
        var p = C.matchPatch(r.before);
        /* 違う項目だけ直す（同じ項目は図の文字のまま） */
        if (r.fields.indexOf('name') >= 0) n.name = p.name;
        if (r.fields.indexOf('relation') >= 0) n.relation = p.relation;
        if (r.fields.indexOf('kp') >= 0) { if (p.kp) n.kp = true; else delete n.kp; }
        if (n.famLink) n.famLink = p.famLink;
        S.links[r.nodeId] = p.famLink;
        delete S.phones[r.nodeId]; delete S.contacts[r.nodeId]; delete S.edited[r.nodeId]; delete S.choice[r.nodeId];
        if (pendOf(r)) S.dropped[C.key(r.before.name)] = true;   // この画面の間は送り直しに含めない
      });
      host('render'); host('showProperties');
    }
    if (!its.length) {
      paint(); closeModal();
      if (match.length) host('flashStatus', match.length + '人を入居者マスタに合わせました（保存すると図に残ります）');
      return;
    }
    /* 失敗の文: 合わせた方がいる時は図はもう合わせてある */
    var figNote = match.length ? '図は入居者マスタに合わせました（保存すると図に残ります）。入居者マスタへは送れていません。' : '図はそのままです。';
    S.sending = true; el('btnFamDo').disabled = true; el('btnFamDo').textContent = '送っています…';
    try {
      var d = await rpc('geno_fam_propose', { p_resident: S.rid, p_name: window._suMasterName || null, p_items: its.map(C.wire) });
      if (my !== gen || !S) return;
      if (!d || d.ok !== true) {
        await SUDialog.alert('入居者マスタへ候補を送れませんでした（' + (d && d.error === 'baditems' ? '候補の形が読めません' : '受け付けられませんでした') + '）。' + figNote);
        return;
      }
      var row = C.normRow(d.row); if (row) S.pending = row;
      send.forEach(function (r) { S.choice[r.nodeId] = 'send'; });
      host('flashStatus', '入居者マスタへ ' + its.length + '人分の直しの候補を送りました。事務所が確かめてから直します');
      S.sending = false; closeModal();
    } catch (e) {
      note('送る', e);
      if (my === gen && S) {
        S.server = noFn(e) ? 'nofn' : S.server;
        await SUDialog.alert(noFn(e) ? '入居者マスタへ候補を送る仕組みがまだ準備中です。' + figNote
          : '入居者マスタへ候補を送れませんでした。通信とログインを確かめて、もう一度押してください（送れたか分からない時は、窓を開き直すと反映待ちの候補が出ます）。' + figNote);
      }
    } finally {
      if (S) { S.sending = false; }
      var b = el('btnFamDo'); if (b) b.textContent = '選んだとおりにする';
      paint();
    }
  }
  /* 保存の前に genogram.html が呼ぶ: 図で氏名を直した人にだけ、結び付けの印（入居者マスタの氏名）を図に残す */
  function beforeSave() {
    if (!current()) return;
    nodes().forEach(function (n) {
      if (!n || n.isIP || n.deceased) return;
      var l = S.links[String(n.id)];
      if (l && !n.famLink && C.key(n.name) !== C.key(l)) n.famLink = l;
    });
  }
  /* 保存できた後に genogram.html が呼ぶ */
  function onSaved() {
    onDoc();
    var R = calc(); if (!R) return;
    var mine = R.rows.filter(function (r) { return S.edited[r.nodeId] && !r.why; });
    if (mine.length) {
      setTimeout(function () { try { host('flashStatus', '入居者マスタの家族と違う方が ' + mine.length + '人います。「入居者マスタの家族」から直しの候補を送れます'); } catch (e) { note('知らせ', e); } }, 4800);
    }
  }

  function init() {
    var b = el('btnFam'); if (b) b.addEventListener('click', openModal);
    var c = el('btnFamClose'); if (c) c.addEventListener('click', closeModal);
    var x = el('btnFamCancel'); if (x) x.addEventListener('click', closeModal);
    var d = el('btnFamDo'); if (d) d.addEventListener('click', function () { doIt().catch(function (e) { note('選んだとおりにする', e); }); });
    var m = el('famModal');
    if (m) m.addEventListener('click', function (e) { if (e.target === m) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && m && !m.hidden) closeModal(); });
    bindPanel();
    onDoc();
  }
  window.GenoFam = { onDoc: onDoc, onSaved: onSaved, beforeSave: beforeSave, panel: panel, edited: edited, unsent: unsent, reset: reset, _state: function () { return S; } };
  if (!C) return;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
