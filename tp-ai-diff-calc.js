/* tp-ai-diff-calc.js — 個別機能訓練計画書（training-plan.html）の AI の下書きを「前回との違い」で出し、
 * 職員が違いごとに「採る／採らない」を決めて確定するための純関数（2026-12-07 本人指示）。
 *
 * 画面（training-plan.html）と試験（check/unit/tp_ai_diff_test.js）が使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も読まない・書かない）。
 *
 * 約束:
 *   1. AI の返事はすぐ欄に入れない。今の欄の値と比べて「違う所だけ」を案（aiProposal）にして期に持つ。
 *      違いを決めるのはこの部品（機械で比べる）で、AI が「変えた」と言ったかどうかでは決めない。
 *   2. 案の1件＝1つの欄。part は 'plan'（この期の計画書欄）・'self'（この期の報告書欄）・'base'（前の期の報告書欄）
 *   3. 理由は AI が返した reasons（欄ごと）。無い時は空のまま（画面が「理由の記載なし」と出す）
 *   4. 空で返った欄は案にしない（今の値を消す案は出さない）。前の期の報告書欄は、作った時に空だった欄だけを案にする
 *      達成度が空で返った時に「一部」の案にするのは、今の値も空の時だけ
 *   5. 採る・採らないは職員が1件ずつ決める。初めはどちらも選んでいない（d:''）
 *   6. 確定の時に、もう一度確かめてから書く:
 *        ・この期が印刷済・家族署名受領済なら、この期の欄には書かない（全部止める）
 *        ・この期の欄は、今の値が案を作った時の値（before）のままの時だけ書く（違えば「作った後に直された」＝書かない）
 *        ・前の期の報告書欄は、今も空の時だけ書く
 *   7. 採る案が1件も無い確定では、欄・状態・来歴を何も変えない（記録の行だけ足す）
 *   8. 2つの端末で重なった時: 確定の記録（aiReviewLog）は和集合、案（aiProposal）は基準と比べた3方向で選ぶ（mergeProposal）
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-07';
  var PLAN_KEYS = ['hopeSelf', 'hopeFamily', 'socialParticipation', 'homeEnvironment',
    'shortGoalFunction', 'shortGoalActivity', 'shortGoalParticipation',
    'longGoalFunction', 'longGoalActivity', 'longGoalParticipation',
    'homeExercise', 'remarks'];
  var PROG_KEYS = ['programs.0.content', 'programs.1.content', 'programs.2.content', 'programs.3.content'];
  var EVAL_KEYS = ['shortAchievement', 'longAchievement', 'changes', 'issues'];
  var ACH_KEYS = { shortAchievement: 1, longAchievement: 1 };
  var PARTS = ['plan', 'self', 'base'];
  var MAX_TEXT = 4000, MAX_WHY = 400, MAX_ITEMS = 40, MAX_LOG = 30;
  var MODES = ['next', 'backfill', 'fill_eval'];

  function s_(v) { return v == null ? '' : String(v); }
  function isObj(o) { return !!o && typeof o === 'object' && Object.prototype.toString.call(o) !== '[object Array]'; }
  function isArr(a) { return Object.prototype.toString.call(a) === '[object Array]'; }
  function norm(v) { return s_(v).replace(/\r\n?/g, '\n'); }
  function getPath(obj, path) {
    var parts = s_(path).split('.'), cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return '';
      cur = cur[parts[i]];
    }
    return cur == null ? '' : cur;
  }
  function setPath(obj, path, val) {
    var parts = s_(path).split('.'), cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (cur[parts[i]] == null) cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = val;
  }
  function fieldsOf(part) { return part === 'plan' ? PLAN_KEYS.concat(PROG_KEYS) : EVAL_KEYS.slice(); }
  function knownField(part, f) { return PARTS.indexOf(part) >= 0 && fieldsOf(part).indexOf(f) >= 0; }
  function locked(p) { return !!p && (p.status === 'printed' || p.status === 'signed'); }

  /* AI の reasons（[{field:'plan.hopeSelf', why:'…'}]）を { 'plan.hopeSelf': '…' } にする。
     形の違う行は捨てる。programs は 'plan.programs.0.content' の形 */
  function reasonMap(list) {
    var o = {};
    if (!isArr(list)) return o;
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!isObj(r)) continue;
      var k = s_(r.field).trim(), w = norm(r.why).trim();
      /* AI は返事の項目の名前（evalPrev・evalSelf）で書く。案の部分の名前（base・self）にそろえる */
      if (k.indexOf('evalPrev.') === 0) k = 'base.' + k.slice(9);
      else if (k.indexOf('evalSelf.') === 0) k = 'self.' + k.slice(9);
      if (!k || !w || Object.prototype.hasOwnProperty.call(o, k)) continue;
      o[k] = w.slice(0, MAX_WHY);
    }
    return o;
  }

  /* 1つの部分（plan・self・base）の案を作る。
     src＝AI が返したその部分（plan・evalSelf・evalPrev）、target＝書く先の期の今の値、
     onlyEmpty＝前の期の報告書欄（今が空の欄だけ）、achDefault＝達成度が空で返った時に「一部」にする */
  function partItems(part, src, target, reasons, out, opts) {
    if (!isObj(src) || !target) return;
    var keys = fieldsOf(part), i;
    for (i = 0; i < keys.length; i++) {
      var f = keys[i], after;
      if (f.indexOf('programs.') === 0) {
        var n = Number(f.split('.')[1]);
        var pg = isArr(src.programs) ? src.programs : [];
        if (n >= pg.length) continue;                 /* 返ってこなかった行は今のまま（案にしない） */
        after = norm(isObj(pg[n]) ? pg[n].content : '');
      } else {
        after = norm(src[f]);
      }
      var before = norm(getPath(target, f));
      if (opts.onlyEmpty && before !== '') continue;
      if (after === '' && before === '' && ACH_KEYS[f] && (part === 'self' || part === 'base')) after = '一部';
      if (after === '') continue;                     /* 空の返事で今の値を消す案は出さない（約束4） */
      if (after === before) continue;
      out.push({
        part: part, f: f, before: before.slice(0, MAX_TEXT), after: after.slice(0, MAX_TEXT),
        why: s_(reasons[part + '.' + f] || reasons[f] || ''), d: ''
      });
    }
  }

  /* AI の返事（out）から案を作る。
     q = { mode, out, plan（この期）, base（前の期・fill_eval では不要）, at, model, by, basePlanId }
     戻り: 案（items が0件でも返す。画面が「前回と違う所はありませんでした」と出す） */
  function buildProposal(q) {
    q = q || {};
    var mode = MODES.indexOf(q.mode) >= 0 ? q.mode : 'next';
    var o = isObj(q.out) ? q.out : {};
    var reasons = reasonMap(o.reasons);
    var items = [];
    if (mode === 'fill_eval') {
      partItems('self', o.evalSelf, q.plan, reasons, items, {});
    } else {
      partItems('plan', o.plan, q.plan, reasons, items, {});
      if (mode === 'backfill') partItems('self', o.evalSelf, q.plan, reasons, items, {});
      if (q.base) partItems('base', o.evalPrev, q.base, reasons, items, { onlyEmpty: true });
    }
    return {
      v: 1, mode: mode, at: s_(q.at), model: s_(q.model), by: s_(q.by),
      basePlanId: (mode === 'fill_eval' || !q.base) ? '' : s_(q.basePlanId || (q.base && q.base.planId)),
      items: items.slice(0, MAX_ITEMS)
    };
  }

  /* 保存してあった案を確かめてはめ直す（知らない欄・形の違う行は捨てる）。案として使えなければ null */
  function normProposal(src) {
    if (!isObj(src) || src.v !== 1) return null;
    var mode = MODES.indexOf(s_(src.mode)) >= 0 ? s_(src.mode) : '';
    if (!mode) return null;
    var items = [], seen = {}, list = isArr(src.items) ? src.items : [], i;
    for (i = 0; i < list.length && items.length < MAX_ITEMS; i++) {
      var it = list[i];
      if (!isObj(it)) continue;
      var part = s_(it.part), f = s_(it.f);
      if (!knownField(part, f) || seen[part + '.' + f]) continue;
      seen[part + '.' + f] = 1;
      var d = s_(it.d);
      items.push({
        part: part, f: f, before: s_(it.before).slice(0, MAX_TEXT), after: s_(it.after).slice(0, MAX_TEXT),
        why: s_(it.why).slice(0, MAX_WHY), d: (d === 'take' || d === 'skip') ? d : ''
      });
    }
    return { v: 1, mode: mode, at: s_(src.at), model: s_(src.model), by: s_(src.by), basePlanId: s_(src.basePlanId), items: items };
  }

  /* 採る・採らないを決める（i 番目の案に d を入れる）。d は 'take' | 'skip' | ''（取り消し） */
  function decide(prop, i, d) {
    if (!prop || !isArr(prop.items) || !prop.items[i]) return false;
    prop.items[i].d = (d === 'take' || d === 'skip') ? d : '';
    return true;
  }
  /* まだ決めていない案の数 */
  function undecided(prop) {
    if (!prop || !isArr(prop.items)) return 0;
    var n = 0;
    for (var i = 0; i < prop.items.length; i++) if (prop.items[i].d !== 'take' && prop.items[i].d !== 'skip') n++;
    return n;
  }

  /* 案の1件が今も入れられるか（今の値が案を作った時から変わっていないか）。
     この期の欄は今の値＝before の時、前の期の報告書欄は今も空の時だけ true。書く先が無ければ false */
  function isFresh(it, p, base) {
    if (!it) return false;
    var tgt = it.part === 'base' ? base : p;
    if (!tgt) return false;
    var cur = norm(getPath(tgt, it.f));
    return it.part === 'base' ? cur === '' : cur === norm(it.before);
  }

  /* 計画に案を当てた仮の形（写し）。parts＝当てる部分（既定は計画書欄 'plan' だけ）。
     例: 自分の報告書欄の案も当てる時は ['plan', 'self']、次の期の案が書く前の期の報告書欄を当てる時は ['base']。
     「採らない」と決めた案は当てない。案と確定の記録は写さない（AI へ送る形を変えないため） */
  function virtual(p, prop, parts) {
    if (!isObj(p)) return p;
    var use = isArr(parts) && parts.length ? parts : ['plan'];
    var v = JSON.parse(JSON.stringify(p));
    delete v.aiProposal; delete v.aiReviewLog;
    var items = (prop && isArr(prop.items)) ? prop.items : [];
    for (var j = 0; j < items.length; j++) {
      if (use.indexOf(items[j].part) >= 0 && items[j].d !== 'skip') setPath(v, items[j].f, items[j].after);
    }
    return v;
  }

  /* 言い直しの返事を案に入れる（計画書欄の1つ）。cur＝その欄の今の値・nv＝言い直した文・why＝足す理由。
     戻り: 'kept'（もう採る／採らないを選んでいた＝変えない）・'left'（空・同じ文＝入れない）・'done'（入れた） */
  function rewordItem(prop, f, nv, cur, why) {
    if (!prop || !isArr(prop.items)) return 'left';
    var idx = -1, k;
    for (k = 0; k < prop.items.length; k++) if (prop.items[k].part === 'plan' && prop.items[k].f === f) idx = k;
    if (idx >= 0 && prop.items[idx].d !== '') return 'kept';
    nv = norm(nv);
    if (!nv) return 'left';
    if (idx >= 0) {
      var it = prop.items[idx];
      if (nv === norm(it.before) || nv === it.after) return 'left';
      it.after = nv.slice(0, MAX_TEXT);
      it.why = it.why ? (it.why + '／' + s_(why)) : s_(why);
      return 'done';
    }
    if (!knownField('plan', f) || prop.items.length >= MAX_ITEMS) return 'left';
    if (nv === norm(cur)) return 'left';
    prop.items.push({ part: 'plan', f: f, before: norm(cur).slice(0, MAX_TEXT), after: nv.slice(0, MAX_TEXT), why: s_(why), d: '' });
    return 'done';
  }

  /* 確定の前の見通し（書かずに見るだけ）。plan＝この期・base＝前の期（無ければ null）
     戻り: { ok, why, take:[i…], skip:[i…], stale:[i…] }
       ok:false の why: 'undecided'（決めていない案がある）・'locked'（この期が印刷済・署名済で、この期の欄を採る案がある） */
  function plan(prop, p, base) {
    var res = { ok: true, why: '', take: [], skip: [], stale: [] };
    if (!prop || !isArr(prop.items)) return res;
    if (undecided(prop)) { res.ok = false; res.why = 'undecided'; return res; }
    var i, it;
    for (i = 0; i < prop.items.length; i++) {
      it = prop.items[i];
      if (it.d === 'skip') { res.skip.push(i); continue; }
      if (it.part !== 'base' && locked(p)) { res.ok = false; res.why = 'locked'; }
      if (!isFresh(it, p, base)) { res.stale.push(i); continue; }
      res.take.push(i);
    }
    return res;
  }

  /* 確定する。採る案（今も確かめが通るものだけ）を欄に書く。
     戻り: { ok, why, self:[欄名…（この期に書いた）], base:[欄名…（前の期に書いた）], take:[i…], skip:[i…], stale:[i…] }
     ok:false の時は何も書かない */
  function apply(prop, p, base) {
    var pl = plan(prop, p, base);
    var res = { ok: pl.ok, why: pl.why, self: [], base: [], take: pl.take, skip: pl.skip, stale: pl.stale };
    if (!pl.ok) return res;
    for (var i = 0; i < pl.take.length; i++) {
      var it = prop.items[pl.take[i]];
      if (it.part === 'base') { setPath(base, it.f, it.after); res.base.push(it.f); }
      else { setPath(p, it.f, it.after); res.self.push(it.f); }
    }
    return res;
  }

  /* 確定の記録の1行（期に残す・欄の名前と数だけ。文は残さない） */
  function logEntry(prop, res, at, by) {
    function names(list) {
      var o = [];
      for (var i = 0; i < list.length; i++) { var it = prop.items[list[i]]; if (it) o.push(it.part + '.' + it.f); }
      return o;
    }
    return { at: s_(at), by: s_(by), mode: s_(prop && prop.mode), model: s_(prop && prop.model),
      take: names(res.take || []), skip: names(res.skip || []), stale: names(res.stale || []) };
  }
  /* 確定の後に「元に戻す」を押した記録の1行（記録は消さず、戻した印を足す） */
  function undoEntry(at, by) {
    return { at: s_(at), by: s_(by), mode: '', model: '', take: [], skip: [], stale: [], act: 'undo' };
  }
  function normEntry(e) {
    var pick = function (a) {
      return (isArr(a) ? a : []).map(s_).filter(function (k) {
        var j = k.indexOf('.'); return j > 0 && knownField(k.slice(0, j), k.slice(j + 1));
      });
    };
    var o = { at: s_(e.at), by: s_(e.by), mode: s_(e.mode), model: s_(e.model),
      take: pick(e.take), skip: pick(e.skip), stale: pick(e.stale) };
    if (s_(e.act) === 'undo') o.act = 'undo';
    return o;
  }
  function normLog(src) {
    if (!isArr(src)) return [];
    var out = [], i;
    for (i = 0; i < src.length; i++) if (isObj(src[i])) out.push(normEntry(src[i]));
    return out.slice(-MAX_LOG);
  }
  /* 2つの端末の確定の記録を合わせる（和集合・同じ行は1つ・時刻の古い順・新しい方から MAX_LOG 件）。消失より復活 */
  function unionLog(a, b) {
    var all = normLog(isArr(a) ? a : []).concat(normLog(isArr(b) ? b : [])), have = {}, out = [], i;
    for (i = 0; i < all.length; i++) {
      var k = JSON.stringify(all[i]);
      if (have[k]) continue;
      have[k] = 1;
      out.push(all[i]);
    }
    /* 時刻で並べる（同じ時刻は元の並びのまま） */
    var idx = out.map(function (e, j) { return { e: e, j: j }; });
    idx.sort(function (x, y) { return x.e.at < y.e.at ? -1 : (x.e.at > y.e.at ? 1 : x.j - y.j); });
    return idx.map(function (x) { return x.e; }).slice(-MAX_LOG);
  }
  /* 確定の記録に、その案（作った時刻 at）より後の確定の行があるか（＝その案は使い終わった）。「戻した」の行は数えない */
  function usedAfter(log, at) {
    if (!s_(at)) return false;
    var l = normLog(isArr(log) ? log : []);
    for (var i = 0; i < l.length; i++) if (l[i].act !== 'undo' && l[i].at && l[i].at >= s_(at)) return true;
    return false;
  }
  /* 2つの端末で重なった時の案（aiProposal）の選び方。mine＝この端末・theirs＝サーバー・base＝読み込んだ時の値。
     hasBase＝基準の期があるか。log＝和集合にした後の確定の記録（任意）。
     戻り: { val（案または null＝無し）, both（両方が変えていた） }
       ・この端末に案が無く基準にはある＝この端末で使い終わった案（確定・取り消し）。相手の案は、作り直した（at が基準と違う）時だけ残す
       ・この端末が基準から変えていなければ相手を採る（相手で消えていれば消えたまま）
       ・相手が変えていなければこの端末のまま
       ・両方が変えていれば相手を採る（both:true＝画面が知らせる）
       ・最後に、確定の記録に案の at 以降の確定の行があれば、その案は使い終わったとみなして残さない */
  function mergeProposal(mine, theirs, base, hasBase, log) {
    var m = normProposal(mine), t = normProposal(theirs), key = function (x) { return JSON.stringify(x); };
    var r;
    if (key(m) === key(t)) r = { val: m, both: false };
    else if (hasBase) {
      var b = normProposal(base);
      if (!m && b) r = (t && t.at !== b.at) ? { val: t, both: true } : { val: null, both: false };
      else if (key(m) === key(b)) r = { val: t, both: false };
      else if (key(t) === key(b)) r = { val: m, both: false };
      else r = { val: t, both: true };
    } else if (!m) r = { val: t, both: false };
    else if (!t) r = { val: m, both: false };
    else r = { val: t, both: true };
    if (r.val && usedAfter(log, r.val.at)) r = { val: null, both: r.both };
    return r;
  }

  /* AI に返してもらう形（json_schema）に足す reasons。件数・文字数の制限は書かない（受け付けられないため） */
  function reasonsSchema() {
    return {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['field', 'why'],
        properties: { field: { type: 'string' }, why: { type: 'string' } } }
    };
  }

  var api = {
    VERSION: VERSION, PLAN_KEYS: PLAN_KEYS, PROG_KEYS: PROG_KEYS, EVAL_KEYS: EVAL_KEYS, MAX_LOG: MAX_LOG,
    reasonMap: reasonMap, buildProposal: buildProposal, normProposal: normProposal,
    decide: decide, undecided: undecided, isFresh: isFresh, virtual: virtual, rewordItem: rewordItem,
    plan: plan, apply: apply,
    logEntry: logEntry, undoEntry: undoEntry, normLog: normLog, unionLog: unionLog, usedAfter: usedAfter, mergeProposal: mergeProposal,
    reasonsSchema: reasonsSchema, locked: locked
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TPDiff = api;
})(typeof window !== 'undefined' ? window : this);
