/*
 * res-paper-calc.js — 入居者マスタの「書類の台帳」の決まり（純関数・2026-12-26 本人の依頼・文と区切りは仮置き）
 * ════════════════════════════════════════════════════════════════
 * 入居者ごとに、外から届く書類（ケアプラン・モニタリング・提供票）と、交わす書類（契約書・重要事項説明書・同意書・福祉用具の書類）の
 * 「届いていない・切れそう・そろっていない」を並べ、居宅へ聞く文を組む。
 * ★動く書類の決まり（何日前から出すか・6か月後など）は共通 DB（統合 0268 の private.rp_due）の1か所だけ。ここでは数え直さず、答えの due を日数に直して並べるだけ。
 * ★今日は必ず答えの today を渡す（この部品は時計を読まない）。日付の道具は res-ins-calc.js（先に読む）。
 * ★氏名はこの部品に持たない。氏名を受け取るのは askText の nameOf だけ（画面の中で決まった文を組むだけ・外部の AI へ送らない）。
 *   使う所: 入居者マスタの「📁 書類の台帳」の窓（rm-paper.js）とメニューの札（su-paper-badge.js の badgeText）
 * 試験: check/unit/res_paper_calc_test.js
 */
(function (g) {
  'use strict';
  /* 日付の道具は使う時に取る（読み込みの順が入れ替わった・1本だけ読み直した時も使えるように） */
  function D_() { return g && g.ResInsCalc || (typeof require === 'function' ? require('./res-ins-calc.js') : null); }

  var KINDS = ['plan', 'mon', 'teikyo', 'keiyaku', 'juyo', 'doi', 'fukushi'];
  var DEALS = ['keiyaku', 'juyo', 'doi', 'fukushi'];
  var LABEL = { plan: 'ケアプラン', mon: 'モニタリング', teikyo: '提供票', keiyaku: '契約書', juyo: '重要事項説明書', doi: '同意書', fukushi: '福祉用具の書類',
    cert: '介護保険の認定', futan: '負担割合証', iryo: '医療保険証・資格確認書', keikaku: '個別機能訓練計画書' };
  var ST = [['todo', 'まだ'], ['blank', '空欄あり'], ['unsigned', '未署名'], ['bring', '持参待ち'], ['done', 'そろった']];
  function stText(s) { for (var i = 0; i < ST.length; i++) if (ST[i][0] === s) return ST[i][1]; return ''; }
  function isDeal(k) { return DEALS.indexOf(k) >= 0; }
  function needCare(lv) { return /^要(介護|支援)/.test(String(lv || '')); }

  /* ── 答え（res_paper_list）の形を確かめる。形の違う物は捨てる ── */
  function s_(v, n) { return typeof v === 'string' ? v.slice(0, n || 200) : ''; }
  function day_(v) { return typeof v === 'string' && D_().isYmd(v) ? v : ''; }
  function isYm(v) { return typeof v === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v); }
  function normRow(r) {
    if (!r || typeof r !== 'object' || typeof r.rid !== 'string' || !r.rid || KINDS.indexOf(r.kind) < 0 || typeof r.rev !== 'number' || !isFinite(r.rev)) return null;
    if ((r.kind === 'teikyo') !== isYm(r.ym)) return null;
    return { rid: r.rid, kind: r.kind, ym: r.kind === 'teikyo' ? r.ym : '', got: day_(r.got), until: day_(r.until), st: stText(r.st) ? r.st : '', na: r.na === true, rev: r.rev };
  }
  /* 読める答えなら {today, people, rows（鍵→行）, due}。読めなければ null */
  function norm(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1 || !D_().isYmd(d.today) || !Array.isArray(d.people) || !Array.isArray(d.rows) || !Array.isArray(d.due)) return null;
    var seen = Object.create(null), people = [], rows = Object.create(null), due = [];
    d.people.forEach(function (p) {
      if (!p || typeof p.rid !== 'string' || !p.rid || seen[p.rid]) return;
      seen[p.rid] = 1;
      people.push({ rid: p.rid, care: needCare(p.lv), adm: isYm(p.adm) ? p.adm : '', office: s_(p.office).trim(), cm: s_(p.cm).trim(), tel: s_(p.tel, 40).trim(), fax: s_(p.fax, 40).trim() });
    });
    d.rows.forEach(function (r) { var x = normRow(r); if (x) rows[key(x.rid, x.kind, x.ym)] = x; });
    d.due.forEach(function (x) {
      if (!x || !seen[x.rid] || KINDS.indexOf(x.kind) < 0) return;
      due.push({ rid: x.rid, kind: x.kind, ym: x.kind === 'teikyo' && isYm(x.ym) ? x.ym : '', end: day_(x.end) });
    });
    return { today: d.today, people: people, rows: rows, due: due };
  }
  function key(rid, kind, ym) { return kind + '|' + (ym || '') + '|' + rid; }

  /* ── 月 ── */
  function ymAdd(ym, n) { var t = +ym.slice(0, 4) * 12 + (+ym.slice(5, 7)) - 1 + n; return Math.floor(t / 12) + '-' + (t % 12 < 9 ? '0' : '') + (t % 12 + 1); }
  function ymText(ym) { return isYm(ym) ? +ym.slice(5, 7) + '月分' : ''; }
  function months(today) { var y = today.slice(0, 7); return [ymAdd(y, -1), y, ymAdd(y, 1)]; }
  /* 提供票の画面が初めに出す月: 25日からは来月分（来月分が届き始めるため）・それより前は今月分 */
  function firstMonth(today) { return ymAdd(today.slice(0, 7), +today.slice(8, 10) >= 25 ? 1 : 0); }
  function md(s) { var o = D_().ymd(s); return o ? o.y + '/' + o.m + '/' + o.d : ''; }
  function jp(s) { var o = D_().ymd(s); return o ? o.y + '年' + o.m + '月' + o.d + '日' : ''; }

  /* ── 動く書類の一覧（提供票を除く・ほかの画面が持つ証と計画書も並べる）── */
  function level(n) { return n === null ? 'nodate' : n < 0 ? 'over' : n <= 7 ? 'd7' : 'd30'; }
  var RANK = { over: 0, d7: 1, nodate: 2, d30: 3 };
  /* others: [{rid, kind, end}]（certItems・trainItems の答え） */
  function dueList(V, others) {
    var out = V.due.filter(function (x) { return x.kind !== 'teikyo'; }).map(function (x) {
      var r = V.rows[key(x.rid, x.kind, '')] || null;
      return { rid: x.rid, kind: x.kind, end: x.end, st: r ? r.st : '', own: true };
    }).concat((others || []).map(function (x) { return { rid: x.rid, kind: x.kind, end: x.end, st: '', own: false }; }));
    out.forEach(function (x) { x.days = x.end ? D_().days(x.end, V.today) : null; x.level = level(x.days); });
    out.sort(function (a, b) {
      return RANK[a.level] - RANK[b.level] || (a.days || 0) - (b.days || 0) || (a.rid < b.rid ? -1 : a.rid > b.rid ? 1 : 0) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0);
    });
    return out;
  }
  /* 証の期限（res_ins_list の答え）から、切れた物と30日以内の物だけ */
  function certItems(d) {
    if (!d || d.ok !== true || !D_().isYmd(d.today) || !Array.isArray(d.people)) return null;
    return D_().lines(D_().items(d.people, d.rows, d.today)).filter(function (x) { return x.bucket === 'over' || x.bucket === 'd30'; })
      .map(function (x) { return { rid: x.rid, kind: x.kind, end: x.end }; });
  }
  /* 個別機能訓練計画書の期限（carelog_training_due_index の答え）から、過ぎた物と30日以内の物だけ。通知を止めた方・計画の無い方・在籍でない方は入れない */
  function trainItems(d, V) {
    if (!d || d.ok !== true) return null;
    var rows = d.data && typeof d.data.rows === 'object' && d.data.rows || {}, out = [];
    V.people.forEach(function (p) {
      var r = Object.prototype.hasOwnProperty.call(rows, p.rid) ? rows[p.rid] : null;
      if (!r || !D_().isYmd(r.latestPlanDate) || !D_().isYmd(r.nextDue)) return;
      if (r.stop && D_().isYmd(r.stop.from) && r.stop.from <= V.today) return;
      if (D_().days(r.nextDue, V.today) <= 30) out.push({ rid: p.rid, kind: 'keikaku', end: r.nextDue });
    });
    return out;
  }
  /* まだ1度も記録していない書類の人数（提供票を除く） */
  function blanks(V) {
    return KINDS.filter(function (k) { return k !== 'teikyo'; }).map(function (k) {
      return { kind: k, n: V.people.filter(function (p) { return (isDeal(k) || p.care) && !V.rows[key(p.rid, k, '')]; }).length };
    }).filter(function (x) { return x.n > 0; });
  }

  /* ── 居宅ごと（提供票）。まだの人数の多い順・居宅の登録が無い方は最後 ── */
  function officeKey(s) { return String(s || '').replace(/[\s\u3000]+/g, ''); }
  /* 入居の月より前の月は対象から外す（共通 DB の private.rp_due と同じ・記録があれば出す）。all: 居宅の名前と連絡先を集める時だけ全員 */
  function before(V, p, ym) { return !!p.adm && p.adm > ym && !V.rows[key(p.rid, 'teikyo', ym)]; }
  function offices(V, ym, all) {
    var map = Object.create(null), keys = [];
    V.people.forEach(function (p) {
      if (!p.care || (!all && before(V, p, ym))) return;
      var k = officeKey(p.office);
      if (!map[k]) { map[k] = { key: k, name: p.office, cms: [], tel: '', fax: '', list: [], left: 0 }; keys.push(k); }
      var o = map[k], r = V.rows[key(p.rid, 'teikyo', ym)] || null;
      if (p.cm && o.cms.indexOf(p.cm) < 0) o.cms.push(p.cm);
      o.tel = o.tel || p.tel; o.fax = o.fax || p.fax;
      o.list.push({ rid: p.rid, row: r }); if (!r) o.left++;
    });
    return keys.map(function (k) { return map[k]; }).sort(function (a, b) {
      if (!a.key !== !b.key) return a.key ? -1 : 1;
      return b.left - a.left || String(a.name).localeCompare(String(b.name), 'ja');
    });
  }
  /* 居宅へ聞く物: 期限が近い・過ぎたケアプランとモニタリング、期限の来た提供票。居宅ごとに束ねる（居宅の登録が無い方は入れない） */
  function asks(V) {
    var of = Object.create(null), out = [];
    offices(V, V.today.slice(0, 7), true).forEach(function (o) { if (o.key) of[o.key] = o; });
    var by = Object.create(null);
    V.people.forEach(function (p) { by[p.rid] = officeKey(p.office); });
    V.due.forEach(function (x) {
      if (x.kind !== 'plan' && x.kind !== 'mon' && x.kind !== 'teikyo') return;
      var o = of[by[x.rid]]; if (!o) return;
      if (!o.items) { o.items = []; out.push(o); }
      o.items.push(x);
    });
    return out.sort(function (a, b) { return b.items.length - a.items.length || String(a.name).localeCompare(String(b.name), 'ja'); });
  }
  /* 居宅へ聞く文（下書き）。me は施設の名前（読めない時は書かない）・nameOf は画面の名簿の氏名 */
  function askText(o, V, nameOf, me) {
    var by = Object.create(null), rids = [];
    o.items.forEach(function (x) {
      var t;
      if (x.kind === 'teikyo') t = ymText(x.ym) + 'の提供票';
      else if (x.kind === 'mon') t = 'モニタリングの記録';
      else { var r = V.rows[key(x.rid, 'plan', '')]; t = '次のケアプラン' + (r && r.until ? '（今の目標の期間は ' + jp(r.until) + ' まで）' : ''); }
      if (!by[x.rid]) { by[x.rid] = []; rids.push(x.rid); }
      by[x.rid].push(t);
    });
    return o.name + '\n' + (o.cms.length === 1 ? o.cms[0] + ' 様' : 'ご担当者 様') + '\n\nいつもお世話になっております。' + (me ? me + 'です。' : '') +
      '\n次の書類を確かめたく、ご連絡しました。できあがりましたら、お送りいただけますでしょうか。\n\n' +
      rids.map(function (id) { return '・' + (nameOf(id) || '（氏名を読めない方）') + ' 様：' + by[id].join('、'); }).join('\n') +
      '\n\nすでにお送りいただいていましたら、申し訳ありません。どうぞよろしくお願いいたします。';
  }

  /* ── 入力 ── */
  function formOf(r) { return r ? { got: r.got, until: r.until, st: r.na ? 'na' : r.st, na: r.na } : { got: '', until: '', st: '', na: false }; }
  function empty(kind, f) { return isDeal(kind) ? !f.st : !f.na && !f.got && !f.until; }
  /* 送る1件（rev は後で足す）。何も入っていない時は取り消し */
  function toSend(rid, kind, f) {
    if (empty(kind, f)) return { rid: rid, kind: kind, del: true };
    var na = isDeal(kind) ? f.st === 'na' : f.na;
    if (na) return { rid: rid, kind: kind, na: true };
    var o = { rid: rid, kind: kind };
    if (isDeal(kind)) { o.st = f.st; if (f.until && f.st !== 'done') o.until = f.until; if (f.st === 'done' && f.got) o.got = f.got; }
    else { o.got = f.got; if (kind === 'plan' && f.until) o.until = f.until; }
    return o;
  }
  function same(kind, a, b) {
    var x = toSend('', kind, a), y = toSend('', kind, b);
    return ['del', 'na', 'st', 'got', 'until'].every(function (k) { return (x[k] || '') === (y[k] || ''); });
  }
  /* 直す所の文（無ければ ''） */
  function check(kind, f, today) {
    var x = toSend('', kind, f);
    if (x.del || x.na) return '';
    if (!isDeal(kind) && !x.got) return '届いた日も入れてください';
    if (x.got && (!D_().isInputYmd(x.got) || x.got < '2000-01-01')) return '届いた日を確かめてください';
    if (x.got > today) return '届いた日が先の日になっています';
    if (x.until && (!D_().isInputYmd(x.until) || x.until < '2000-01-01' || D_().days(x.until, today) > 3650)) return isDeal(kind) ? '予定日を確かめてください' : '目標の期間の終わりを確かめてください';
    if (kind === 'plan' && x.until && x.until < x.got) return '目標の期間の終わりが、届いた日より前になっています';
    return '';
  }

  /* 表の1マスの文（全員の表） */
  function cell(V, p, kind, ym) {
    if (!isDeal(kind) && !p.care || kind === 'teikyo' && before(V, p, ym)) return '－';
    var r = V.rows[key(p.rid, kind, ym || '')];
    if (!r) return kind === 'teikyo' ? 'まだ' : '記録なし';
    if (r.na) return '対象外';
    if (isDeal(kind)) return stText(r.st) + (r.until && r.st !== 'done' ? ' ' + md(r.until) : '');
    if (kind === 'plan' && r.until) return md(r.until) + 'まで';
    return md(r.got) + ' 届いた';
  }

  /* メニューの札・入口の文（res_paper_count の答え）。形が違えば null・全部0なら '' */
  function countText(d) {
    if (!d || typeof d !== 'object' || d.ok !== true) return null;
    var ok = [d.due, d.teikyo].every(function (v) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v; });
    if (!ok) return null;
    return [d.due ? '今週動く書類' + d.due : '', d.teikyo ? '提供票まだ' + d.teikyo : ''].filter(Boolean).join('・');
  }
  function badgeText(d) { return countText(d) || ''; }

  var api = { KINDS: KINDS, DEALS: DEALS, LABEL: LABEL, ST: ST, stText: stText, isDeal: isDeal, norm: norm, normRow: normRow, key: key, months: months, firstMonth: firstMonth, ymText: ymText, md: md,
    dueList: dueList, certItems: certItems, trainItems: trainItems, blanks: blanks, offices: offices, asks: asks, askText: askText,
    formOf: formOf, toSend: toSend, same: same, check: check, cell: cell, countText: countText, badgeText: badgeText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (g) g.ResPaperCalc = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
