/* geno-fam-calc.js — 家族構成図の家族の人と、入居者マスタの家族の欄を照らす純関数（2026-12-12 本人指示）
 *
 * 家族構成図（genogram.html・geno-fam.js）と入居者マスタ（rm-genofam.js）の両方が読む。DOM・通信・端末の控えに触れない。
 *  - 入居者マスタの家族の欄が正本。図の人とは氏名で結び付ける（家族の行に番号が無いため）。図の人には結び付けた時の
 *    入居者マスタの氏名（famLink）を持たせ、図で氏名を直した後も同じ人として結び付く
 *  - 本人（IP）は結び付けない。亡くなった方は、入居者マスタの同じ氏名の行と結び付けて「図にいない方」に並べないが、
 *    違いにも候補にもしない（図にしかいない人は図の側だけに残す）
 *  - 図の人にキーパーソンの印（kp）が無い（一度も触っていない）時は、入居者マスタの値と同じとみなす（今ある図で違いを作らない）。
 *    印を外した時は kp=false を図に持つ
 *  - 図にしかいない人・入居者マスタにしかいない人は、追加・削除の候補にしない（入居者マスタにしかいない人は一覧で見せるだけ）
 *  - 直しの候補は1件ずつ「直す前（入居者マスタで読んだ値）→ 直した後（図の値）」。入居者マスタは直す前と今の行が
 *    同じ時だけ反映する（applyToFamily）。形は共通 DB の 0199（geno_fam_propose）と同じ
 */
(function (root) {
  'use strict';
  var MAX_ITEMS = 20, NAME_MAX = 60, REL_MAX = 40, PHONE_MAX = 40;
  /* 連絡の順番・つながりやすい時間帯・連絡の方法（2026-12-13 本人指示）。図には書かず、連絡先と同じく画面のメモリだけで直す */
  var CONTACT = ['contactOrder', 'contactTime', 'contactMethod'], TIME_MAX = 40, METHOD_MAX = 20;
  var BASE = ['name', 'relation', 'phone', 'kp'];
  var FIELDS = BASE.concat(CONTACT);
  var LABEL = { name: '氏名', relation: '続柄', phone: '連絡先', kp: 'キーパーソン',
    contactOrder: '連絡の順番', contactTime: 'つながりやすい時間帯', contactMethod: '連絡の方法' };

  function txt(v) { return (v == null ? '' : String(v)).replace(/[\s　]+/g, ' ').trim(); }
  /* 結び付けの鍵: 空白（半角・全角）を全部落とした氏名 */
  function key(v) { return (v == null ? '' : String(v)).replace(/[\s　]+/g, ''); }
  function truthy(v) { return v === true || v === 1 || v === '1' || v === 'true' || v === 'TRUE' || v === 'True'; }
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function order(v) { var o = txt(v); return /^[123]$/.test(o) ? o : ''; }
  /* 入居者マスタの家族の1行・図の人を、比べる7項目にそろえる（連絡の順番は 1〜3 のほかは空） */
  function person(f) {
    f = (f && typeof f === 'object') ? f : {};
    return { name: txt(f.name), relation: txt(f.relation), phone: txt(f.phone), kp: truthy(f.kp),
      contactOrder: order(f.contactOrder), contactTime: txt(f.contactTime), contactMethod: txt(f.contactMethod) };
  }
  /* 比べる項目（fs を省くと7項目） */
  function same(a, b, fs) {
    fs = fs || FIELDS;
    for (var i = 0; i < fs.length; i++) if (a[fs[i]] !== b[fs[i]]) return false;
    return true;
  }
  function diffFields(a, b, fs) {
    fs = fs || FIELDS;
    var out = [];
    for (var i = 0; i < fs.length; i++) if (a[fs[i]] !== b[fs[i]]) out.push(fs[i]);
    return out;
  }
  /* 候補の1件が連絡の3項目を持つか（0215 より前に送った候補は4項目だけ＝連絡の3項目は比べない・書かない） */
  function hasContact(it) {
    if (!it || typeof it !== 'object') return false;
    if (it.cx === true) return true;
    if (it.cx === false) return false;
    return CONTACT.some(function (k) { return own(it.before, k) || own(it.after, k); });
  }
  /* 結び付ける図の人か（本人・氏名も結び付けも無い人は除く。亡くなった方は結び付けるが、違いにも候補にもしない） */
  function linkable(n) {
    return !!n && typeof n === 'object' && !n.isIP && !!(key(n.name) || key(n.famLink));
  }
  /* 入居者マスタの家族の欄（配列）を読む。氏名の無い行は結び付けに使わない。崩れた値は空の配列 */
  function famList(raw) {
    var a = Object.prototype.toString.call(raw) === '[object Array]' ? raw : [], out = [];
    for (var i = 0; i < a.length; i++) {
      var p = person(a[i]);
      if (!key(p.name)) continue;
      out.push({ idx: i, p: p });
    }
    return out;
  }

  /* 図の人と入居者マスタの家族を結び付ける。
   * 返す: pairs [{nodeId, idx, m}]（m は入居者マスタの4項目）、famOnly [{idx, m, dup}]（図に結び付く人がいない）、
   *       graphOnly（結び付かなかった図の人の数・本人と亡くなった方を除く）、dupNames（入居者マスタで同じ氏名が2行以上＝結び付けない） */
  function link(nodes, famRaw) {
    var fam = famList(famRaw), byKey = {}, i;
    for (i = 0; i < fam.length; i++) { var k = key(fam[i].p.name); (byKey[k] = byKey[k] || []).push(fam[i]); }
    var claims = {};   // idx → [{nodeId, strong}]
    var ns = Object.prototype.toString.call(nodes) === '[object Array]' ? nodes : [], cand = [];
    for (i = 0; i < ns.length; i++) {
      var n = ns[i];
      if (!linkable(n)) continue;
      var hit = null, strong = false, kl = key(n.famLink), kn = key(n.name);
      if (kl && byKey[kl] && byKey[kl].length === 1) { hit = byKey[kl][0]; strong = true; }
      else if (kn && byKey[kn] && byKey[kn].length === 1) hit = byKey[kn][0];
      cand.push({ n: n, hit: hit, dead: !!n.deceased });
      if (hit) (claims[hit.idx] = claims[hit.idx] || []).push({ nodeId: String(n.id), strong: strong, dead: !!n.deceased });
    }
    /* 同じ家族の行を2人以上が指す時は、結び付けの印（famLink）で指した1人だけ。それでも決められなければ存命の方が1人だけの時はその方
       （亡くなった方と同じ氏名の存命の方を結び付けるため）。決められなければ誰も結び付けない */
    var winner = {};
    Object.keys(claims).forEach(function (idx) {
      var c = claims[idx];
      if (c.length === 1) { winner[idx] = c[0].nodeId; return; }
      var st = c.filter(function (x) { return x.strong; });
      if (st.length === 1) { winner[idx] = st[0].nodeId; return; }
      var alive = c.filter(function (x) { return !x.dead; });
      if (alive.length === 1) winner[idx] = alive[0].nodeId;
    });
    var pairs = [], used = {}, graphOnly = 0;
    for (i = 0; i < cand.length; i++) {
      var h = cand[i].hit, id = String(cand[i].n.id);
      if (h && winner[h.idx] === id) { pairs.push({ nodeId: id, idx: h.idx, m: h.p, dead: cand[i].dead }); used[h.idx] = true; }
      else if (!cand[i].dead) graphOnly++;
    }
    var famOnly = [], dupNames = [];
    for (i = 0; i < fam.length; i++) {
      if (used[fam[i].idx]) continue;
      var dup = byKey[key(fam[i].p.name)].length > 1;
      famOnly.push({ idx: fam[i].idx, m: fam[i].p, dup: dup });
      if (dup && dupNames.indexOf(fam[i].p.name) < 0) dupNames.push(fam[i].p.name);
    }
    return { pairs: pairs, famOnly: famOnly, graphOnly: graphOnly, dupNames: dupNames };
  }

  /* 図の人の今の値（連絡先は図に保存しないので、画面のメモリの値 phones[nodeId] があればそれ・無ければ入居者マスタの値。
   * 連絡の3項目も同じく、メモリの値 contacts[nodeId][項目] があればそれ・無ければ入居者マスタの値。
   * キーパーソンの印が図に無い時は入居者マスタの値） */
  function graphVal(n, m, phones, contacts) {
    var id = String(n && n.id), c = own(contacts, id) && contacts[id] && typeof contacts[id] === 'object' ? contacts[id] : {};
    return {
      name: txt(n && n.name), relation: txt(n && n.relation),
      phone: own(phones, id) ? txt(phones[id]) : m.phone, kp: own(n, 'kp') ? truthy(n.kp) : m.kp,
      contactOrder: own(c, 'contactOrder') ? order(c.contactOrder) : m.contactOrder,
      contactTime: own(c, 'contactTime') ? txt(c.contactTime) : m.contactTime,
      contactMethod: own(c, 'contactMethod') ? txt(c.contactMethod) : m.contactMethod
    };
  }
  /* 候補として送れる形か（共通 DB の 0199 と同じ決まり）。'' なら送れる */
  function itemWhy(before, after) {
    if (!key(before.name) || !key(after.name)) return 'noname';
    if (before.name.length > NAME_MAX || after.name.length > NAME_MAX) return 'toolong';
    if (before.relation.length > REL_MAX || after.relation.length > REL_MAX) return 'toolong';
    if (before.phone.length > PHONE_MAX || after.phone.length > PHONE_MAX) return 'toolong';
    if ((before.contactTime || '').length > TIME_MAX || (after.contactTime || '').length > TIME_MAX) return 'toolong';
    if ((before.contactMethod || '').length > METHOD_MAX || (after.contactMethod || '').length > METHOD_MAX) return 'toolong';
    if (same(before, after)) return 'same';
    return '';
  }
  /* 違いのある人の一覧。action の既定は、この画面で直した人（edited[nodeId]）は 'send'（入居者マスタへ候補を送る）、
   * それ以外は 'match'（図を入居者マスタに合わせる・入居者マスタが正本） */
  function rows(nodes, famRaw, phones, edited, contacts) {
    var L = link(nodes, famRaw), byId = {}, out = [];
    (Object.prototype.toString.call(nodes) === '[object Array]' ? nodes : []).forEach(function (n) { if (n) byId[String(n.id)] = n; });
    L.pairs.forEach(function (pr) {
      if (pr.dead) return;   // 亡くなった方は図の側だけ
      var n = byId[pr.nodeId], g = graphVal(n, pr.m, phones, contacts);
      if (same(g, pr.m)) return;
      var why = itemWhy(pr.m, g);
      out.push({ nodeId: pr.nodeId, idx: pr.idx, before: pr.m, after: g, fields: diffFields(pr.m, g),
        action: (own(edited, pr.nodeId) && edited[pr.nodeId] && !why) ? 'send' : 'match', why: why });
    });
    return { rows: out, famOnly: L.famOnly, graphOnly: L.graphOnly, dupNames: L.dupNames, pairs: L.pairs };
  }
  /* 送る候補（action が 'send' で形の合うものだけ・20件まで） */
  function items(rs) {
    var out = [];
    (rs || []).forEach(function (r) {
      if (!r || r.action !== 'send' || itemWhy(r.before, r.after)) return;
      if (out.length < MAX_ITEMS) out.push({ before: r.before, after: r.after });
    });
    return out;
  }
  /* 送る件に、反映待ちの同じ方の直しを引き継ぐ: 今回の窓で直していない項目（直す前と同じ項目）は、反映待ちの件の直した後の値を使う。
   * 反映待ちの件の直す前が今の入居者マスタと違う時は引き継がない（入居者マスタが先に直った）。返すのは新しい after */
  function mergeAfter(before, after, pend) {
    var out = {}, i;
    for (i = 0; i < FIELDS.length; i++) out[FIELDS[i]] = after[FIELDS[i]];
    var fs = hasContact(pend) ? FIELDS : BASE;   // 前の形の反映待ちは4項目だけを比べて引き継ぐ
    if (!pend || !pend.before || !pend.after || !same(person(pend.before), before, fs)) return out;
    var pb = person(pend.before), pa = person(pend.after);
    for (i = 0; i < fs.length; i++) {
      var f = fs[i];
      if (after[f] === before[f] && pa[f] !== pb[f]) out[f] = pa[f];
    }
    return out;
  }
  /* 共通 DB へ送る形。前の形の反映待ち（連絡の3項目を持たない件）を送り直す時は4項目だけにする
   * （空の3項目を足すと、入居者マスタで後から決めた連絡の順番と食い違い、反映できなくなるため） */
  function wire(it) {
    var b = person(it && it.before), a = person(it && it.after), ob = {}, oa = {};
    /* 連絡の3項目が前も後も空の件は4項目で送る（0215 を戻した共通 DB でも氏名などの直しを送れるように・2026-12-13） */
    var fs = hasContact(it) && CONTACT.some(function (k) { return b[k] || a[k]; }) ? FIELDS : BASE;
    for (var i = 0; i < fs.length; i++) { ob[fs[i]] = b[fs[i]]; oa[fs[i]] = a[fs[i]]; }
    return { before: ob, after: oa };
  }
  /* 図を入居者マスタに合わせる時に、図の人へ入れる値（連絡先は図に入れない） */
  function matchPatch(m) { return { name: m.name, relation: m.relation, kp: !!m.kp, famLink: m.name }; }
  /* 入居者マスタにしかいない人を図に足す時の人の値 */
  function addPatch(m) { return { name: m.name, relation: m.relation, kp: !!m.kp, famLink: m.name }; }

  /* ── 入居者マスタの側: 候補を家族の欄へ当てる ──
   * family: 今の家族の欄（反映の直前に読み直した値）。its: 候補の items。pick: 当てる件の番号の配列（省くと全部）。
   * 返す: {family: 新しい配列（当てた件だけ直す・role・address・emergency と、当てない行はそのまま）, applied: [件の番号], skipped: [{i, why}]}
   *   why: 'missing'（直す前の氏名の行が無い）／'dup'（同じ氏名が2行以上）／'changed'（入居者マスタが先に直っている）／
   *        'done'（もう直した後の値になっている）／'dupname'（直した後の氏名がほかの行と同じ）／'bad'（形が崩れている）
   * 1件ずつ判定する（当てられる件だけ当てる）。同じ行を2件が直す時は後の件を 'changed' にする。
   * 書くのは直す前と後で違う項目だけ（ほかの項目は元の文字のまま・書き方をそろえ直さない） */
  function applyToFamily(family, its, pick) {
    var src = Object.prototype.toString.call(family) === '[object Array]' ? family : [];
    var fam = src.map(function (f) { return (f && typeof f === 'object') ? JSON.parse(JSON.stringify(f)) : f; });
    var list = Object.prototype.toString.call(its) === '[object Array]' ? its : [];
    var applied = [], skipped = [], touched = {};
    for (var i = 0; i < list.length; i++) {
      if (pick && pick.indexOf(i) < 0) continue;
      var it = list[i];
      if (!it || typeof it !== 'object' || !it.before || !it.after) { skipped.push({ i: i, why: 'bad' }); continue; }
      var b = person(it.before), a = person(it.after), fs = hasContact(it) ? FIELDS : BASE;
      if (itemWhy(b, a)) { skipped.push({ i: i, why: 'bad' }); continue; }
      var hits = [], done = [];
      for (var j = 0; j < fam.length; j++) if (fam[j] && key(fam[j].name) === key(b.name)) hits.push(j);
      if (!hits.length && key(a.name) !== key(b.name)) {
        for (j = 0; j < fam.length; j++) if (fam[j] && key(fam[j].name) === key(a.name)) done.push(j);
        if (done.length === 1 && same(person(fam[done[0]]), a, fs)) { skipped.push({ i: i, why: 'done' }); continue; }
      }
      if (!hits.length) { skipped.push({ i: i, why: 'missing' }); continue; }
      if (hits.length > 1) { skipped.push({ i: i, why: 'dup' }); continue; }
      var at = hits[0];
      if (!touched[at] && same(person(fam[at]), a, fs)) { skipped.push({ i: i, why: 'done' }); continue; }
      if (touched[at] || !same(person(fam[at]), b, fs)) { skipped.push({ i: i, why: 'changed' }); continue; }
      var clash = false;
      for (j = 0; j < fam.length; j++) if (j !== at && fam[j] && key(fam[j].name) === key(a.name)) clash = true;
      if (clash) { skipped.push({ i: i, why: 'dupname' }); continue; }
      var row = (fam[at] && typeof fam[at] === 'object') ? fam[at] : {};
      diffFields(b, a, fs).forEach(function (f) { row[f] = a[f]; });
      fam[at] = row; touched[at] = true; applied.push(i);
    }
    return { family: fam, applied: applied, skipped: skipped };
  }
  /* 共通 DB から読んだ候補の行を、画面が使う形にそろえる（崩れた行は null） */
  function normRow(r) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !/^[0-9A-Za-z_-]{1,32}$/.test(String(r.resident_id || ''))) return null;
    var its = Object.prototype.toString.call(r.items) === '[object Array]' ? r.items : null;
    if (!its || !its.length) return null;
    return { id: r.id, rid: String(r.resident_id), name: txt(r.resident_name), state: String(r.state || ''),
      items: its.map(function (it) { return { before: person(it && it.before), after: person(it && it.after), cx: hasContact(it) }; }),
      sentAt: r.sent_at || '', sentBy: txt(r.sent_by), doneAt: r.done_at || '', doneBy: txt(r.done_by),
      doneNote: txt(r.done_note), doneCount: r.done_count == null ? null : +r.done_count, rev: r.rev == null ? null : +r.rev };
  }
  var WHY = { missing: '入居者マスタにこの氏名の方がいません', dup: '入居者マスタに同じ氏名の方が2人以上います',
    changed: '入居者マスタの方が先に直っています', done: 'もう直した後の値になっています', dupname: '直した後の氏名がほかの方と同じです', bad: '候補の形が読めません',
    noname: '氏名が空です', toolong: '長すぎます（氏名60字・続柄40字・連絡先40字・時間帯40字・方法20字まで）', same: '違いがありません' };
  function whyText(w) { return WHY[w] || ''; }
  function fieldLabel(f) { return LABEL[f] || f; }
  function show(p, f) {
    if (f === 'kp') return p.kp ? 'KP' : '（なし）';
    if (f === 'contactOrder') return p.contactOrder ? p.contactOrder + '番' : '（決めていない）';
    return p[f] || '（空）';
  }

  var api = { key: key, person: person, same: same, diffFields: diffFields, linkable: linkable, famList: famList, link: link,
    graphVal: graphVal, itemWhy: itemWhy, rows: rows, items: items, matchPatch: matchPatch, addPatch: addPatch, mergeAfter: mergeAfter,
    applyToFamily: applyToFamily, normRow: normRow, whyText: whyText, fieldLabel: fieldLabel, show: show,
    hasContact: hasContact, wire: wire, FIELDS: FIELDS, BASE: BASE, CONTACT: CONTACT, MAX_ITEMS: MAX_ITEMS };
  root.GenoFamCalc = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
