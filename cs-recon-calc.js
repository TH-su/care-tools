/* cs-recon-calc.js — 週間計画の「請求の照合」の純関数（2026-12-18 新設・本人指示／2026-12-19 介護度だけに絞る・代表者の決定）
 *
 * 国保連へ出した請求の CSV（介護給付費の明細・提供月ごと）の介護度と、受け口 cs-units が入居者マスタの認定期間から決めた
 * その月の介護度を、被保険者番号で突き合わせる。週間計画は実績ではないので、回数・加算・減算・日割りは比べない
 * （実績（ケアログ）と照らす別の機能で作り直す）。
 *
 * 約束:
 *   1. DOM・通信・時計・端末の控えに触れない。引数を書き換えない。形の崩れた入力で例外を外へ出さない
 *   2. CSV の行の読み方（実際の請求の CSV で確かめた列・仮置き）:
 *        7131（介護）・71R1（総合事業）の明細の行で、4列目が 01＝基本（17列目が介護度の符号）
 *        5列目＝提供年月（YYYYMM）・7列目＝保険者番号・8列目＝被保険者番号
 *   3. 「介護度の違い」は、請求の介護度が要介護1〜5・要支援1〜2 の形で、受け口の答えたその月の介護度が1つでそれと違う時だけ。
 *      月の途中で介護度が変わった・受け口が答えなかった・被保険者番号が重なる・ファイルごとに請求の介護度が違う・
 *      請求の介護度が事業対象者など形の違う方は「比べられない」として数だけ返す
 *   4. 返すのは数と、違いのある方の氏名・2つの介護度・過誤申立の1行だけ。被保険者番号は照らし合わせの鍵にだけ使い、答えには入れない
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-19';
  var KINDS = ['level'];
  var LEVEL_OF = { '21': '要介護1', '22': '要介護2', '23': '要介護3', '24': '要介護4', '25': '要介護5',
    '12': '要支援1', '13': '要支援2', '06': '事業対象者' };

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function cell(r, i) { return r && r.length > i ? String(r[i] == null ? '' : r[i]).replace(/^"|"$/g, '').trim() : ''; }
  function isYm(s) { return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ── CSV の1行を区切る（"…" の中のカンマ・"" を扱う） ── */
  function splitCsv(text) {
    var rows = [], row = [], f = '', q = false, i, c, s = String(text == null ? '' : text);
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    for (i = 0; i < s.length; i++) {
      c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(f); f = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = [];
      } else f += c;
    }
    row.push(f); if (row.length > 1 || row[0] !== '') rows.push(row);
    return rows;
  }

  /* 請求の CSV（文字に直した物）を読む。答え: {ok, months:[YYYY-MM], people:{鍵: {ym, insurer, insuredNo, level}}, error}
     鍵は 提供年月|保険者番号|被保険者番号。ym を渡すとその提供月だけ */
  function parseCsv(text, ym) {
    var rows;
    try { rows = splitCsv(text); } catch (e) { return { ok: false, error: 'csv' }; }
    var months = Object.create(null), people = Object.create(null), seen = 0;
    rows.forEach(function (r) {
      var rt = cell(r, 2);
      if (rt !== '7131' && rt !== '71R1') return;
      var t = cell(r, 4);
      if (!/^\d{6}$/.test(t)) return;
      var m = t.slice(0, 4) + '-' + t.slice(4, 6);
      if (!isYm(m)) return;
      seen++;
      months[m] = 1;
      if (ym && m !== ym) return;
      var ins = cell(r, 7);
      if (!/^[0-9A-Za-z]{1,10}$/.test(ins)) return;
      var key = m + '|' + cell(r, 6) + '|' + ins;
      var p = people[key];
      if (!p) p = people[key] = { ym: m, insurer: cell(r, 6), insuredNo: ins, level: '' };
      if (cell(r, 3) === '01') {
        var lv = cell(r, 16);
        if (lv) {
          var nm = own(LEVEL_OF, lv) ? LEVEL_OF[lv] : '（符号' + lv + '）';
          if (p.level && p.level !== nm) p.levelClash = 1;   /* 同じファイルの中で介護度が違う（行の順で答えを変えない） */
          else p.level = nm;
          if (!Array.isArray(p.levels)) p.levels = [];
          if (p.levels.indexOf(nm) < 0) p.levels.push(nm);
        }
      }
    });
    if (!seen) return { ok: false, error: 'notbilling' };
    return { ok: true, months: Object.keys(months).sort(), people: people };
  }

  function monthEnd(ym) {
    if (!isYm(ym)) return '';
    return ym + '-' + pad2(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate());
  }

  /* 受け口の1人分の答えから、その月の介護度の並びを取る（答えが無い・形が違えば null）。
     空の介護度（認定の無い日）も1つとして数える（空を落とすと、月の一部だけ介護度のある方を「1つ」と取り違えるため） */
  function levelsOf(answer) {
    if (!isObj(answer) || answer.ok !== true) return null;
    var levels = Array.isArray(answer.levels) ? answer.levels.map(function (x) { return isObj(x) && typeof x.level === 'string' ? x.level : ''; }) : [];
    if (!levels.length && typeof answer.level === 'string') levels = [answer.level];
    /* 受け口は、認定の期間の外の日・認定の日付の無い日・認定の無い日を今の介護度で埋めて答える（notices の outside・nocert・none）。
       その月の認定とは言えないので、比べられない方にする（偽の「当たる見込み」を出さない） */
    var unsure = Array.isArray(answer.notices) && answer.notices.some(function (n) { return isObj(n) && (n.kind === 'outside' || n.kind === 'nocert' || n.kind === 'none' || n.kind === 'nomaster'); });
    return unsure ? [] : levels;
  }

  /* 過誤申立の1行（介護度の違いの時だけ・仮置き）。ym: 提供月 */
  function kagoLine(ym) {
    /* 入居者マスタの介護度だけを直して認定期間の日付を直していない方・区分変更の結果をまだマスタに入れていない方は、
       請求が正しくても違いに出る。だから言い切らず、先に認定を確かめる文にする（請求月は月遅れで変わるので書かない） */
    return '過誤申立に当たるかは、先に入居者マスタの認定（介護度と認定期間の日付・区分変更の結果）を確かめて決めます：マスタが正しく請求が誤りの時は、' +
      'その請求の審査の決定の知らせが届いた後に、保険者（市区町村）へ明細書の取り下げを頼み、正しい内容で出し直します';
  }

  /* 複数の CSV（訪問・通所・総合事業・月遅れはファイルが分かれる）を1つにまとめる。list: parseCsv の答えの並び。
     同じ方・同じ月が2つのファイルにある時は1人にまとめ、ファイルごとに介護度が違えば levelClash の印を付ける（選ぶ順で答えを変えない） */
  function mergeBills(list) {
    var months = Object.create(null), people = Object.create(null), any = false;
    (Array.isArray(list) ? list : []).forEach(function (b) {
      if (!isObj(b) || b.ok !== true || !isObj(b.people)) return;
      any = true;
      (Array.isArray(b.months) ? b.months : []).forEach(function (m) { if (isYm(m)) months[m] = 1; });
      Object.keys(b.people).forEach(function (k) {
        var p = b.people[k];
        if (!isObj(p) || !isYm(p.ym)) return;
        var q = people[k] || (people[k] = { ym: p.ym, insurer: p.insurer || '', insuredNo: p.insuredNo, level: '', levels: [] });
        if (p.levelClash) q.levelClash = 1;
        if (p.level && !q.level) q.level = p.level;
        else if (p.level && q.level && p.level !== q.level) q.levelClash = 1;   /* ファイルごとに介護度が違う */
        (Array.isArray(p.levels) ? p.levels : (p.level ? [p.level] : [])).forEach(function (x) { if (typeof x === 'string' && x && q.levels.indexOf(x) < 0) q.levels.push(x); });
      });
    });
    if (!any) return { ok: false, error: 'notbilling' };
    /* その月の請求の本体＝方のいちばん多い提供月（同じ数ならあとの月）。ほかの月は月遅れの分とみなす */
    var cnt = {};
    Object.keys(people).forEach(function (k) { var m = people[k].ym; cnt[m] = (cnt[m] || 0) + 1; });
    var main = Object.keys(cnt).sort().reduce(function (a, m) { return !a || cnt[m] >= cnt[a] ? m : a; }, '');
    return { ok: true, months: Object.keys(months).sort(), people: people, main: main };
  }

  /* 全体の照合。
     in: {ym, bill: parseCsv か mergeBills の答え, residents:[{id, name, insuredNo}], answers:{id: 受け口の1人分}}
     答え: {ok, ym, people:[{id, name, billLevel, certLevel, kago}], counts:{level: 人数}, compared, same, cannot, nomatch, noIns} */
  function reconcile(input) {
    try { return reconcile_(input); } catch (e) { return { ok: false, error: 'internal' }; }
  }
  function reconcile_(input) {
    var q = isObj(input) ? input : {};
    var ym = q.ym;
    if (!isYm(ym)) return { ok: false, error: 'ym' };
    var bill = isObj(q.bill) && q.bill.ok === true && isObj(q.bill.people) ? q.bill : null;
    if (!bill) return { ok: false, error: 'bill' };
    var answers = isObj(q.answers) ? q.answers : {};
    /* 請求の側: 被保険者番号ごと。別の保険者の同じ番号があれば、その番号は照らさない */
    var byIns = Object.create(null), clash = Object.create(null);
    Object.keys(bill.people).forEach(function (k) {
      var p = bill.people[k];
      if (!isObj(p) || p.ym !== ym) return;
      var n = normIns(p.insuredNo); if (!n) return;
      if (byIns[n]) clash[n] = 1;
      else byIns[n] = { p: p, used: false };
    });
    /* 週間計画の側: 同じ被保険者番号の方が2人以上いれば、全員照らさない（取り違えないため） */
    var list = (Array.isArray(q.residents) ? q.residents : []).filter(function (r) { return isObj(r) && r.id != null; });
    var seen = Object.create(null);
    list.forEach(function (r) { var n = normIns(r.insuredNo); if (n) seen[n] = (seen[n] || 0) + 1; });
    var out = [], compared = 0, cannot = 0, same = 0, noIns = 0;
    list.forEach(function (r) {
      var ins = normIns(r.insuredNo);
      if (!ins) { noIns++; return; }   /* 入居者マスタに被保険者番号が無い（数だけ・仮置き） */
      var b = byIns[ins] || null;
      if (seen[ins] > 1 || clash[ins]) { if (b) { b.used = true; cannot++; } return; }
      if (!b) return;                    /* この月の請求に居ない方は数えない（実績と照らさないと請求が要るかを決められない） */
      b.used = true;
      var lv = typeof b.p.levelClash === 'undefined' && typeof b.p.level === 'string' ? b.p.level : '';
      var levels = levelsOf(answers[String(r.id)]);
      /* 請求の中で介護度が食い違う方: 認定が1つに決まっていれば、少なくとも片方の請求は違うので氏名を出す */
      if (b.p.levelClash && levels && levels.length === 1 && /^要(介護|支援)[1-5]$/.test(levels[0])) {
        var bl = (Array.isArray(b.p.levels) ? b.p.levels : []).filter(function (x) { return typeof x === 'string' && x; }).sort();
        if (bl.length > 1) { compared++; out.push({ id: String(r.id), name: String(r.name || ''), billLevel: bl.join('・'), certLevel: levels[0], mixed: true, kago: kagoLine(ym) }); return; }
      }
      /* 比べられない: ファイルごとに請求の介護度が違う・請求の介護度が事業対象者など形の違う物・受け口が答えなかった・月の途中で介護度が変わった */
      if (!/^要(介護|支援)[1-5]$/.test(lv) || !levels || levels.length !== 1 || !/^要(介護|支援)[1-5]$/.test(levels[0])) { cannot++; return; }   /* 認定の側が申請中などの文字の時も比べない */
      compared++;
      if (levels[0] === lv) { same++; return; }
      out.push({ id: String(r.id), name: String(r.name || ''), billLevel: lv, certLevel: levels[0], mixed: false, kago: kagoLine(ym) });
    });
    var nomatch = 0;
    Object.keys(byIns).forEach(function (k) { if (!byIns[k].used) nomatch++; });
    return { ok: true, ym: ym, people: out, counts: { level: out.length }, compared: compared, same: same, nomatch: nomatch, cannot: cannot, noIns: noIns };
  }
  function normIns(v) { var s = String(v == null ? '' : v).replace(/[\s\u3000-]/g, '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); if (!/^[0-9A-Za-z]{1,10}$/.test(s)) return ''; return /^\d+$/.test(s) ? (s.replace(/^0+/, '') || '0') : s; }   /* 数字だけの番号は頭の0の有無で別人にしない */

  /* 端末に残す控え（月・件数・種類だけ。氏名・番号・介護度は入れない） */
  function summaryOf(res, today) {
    if (!isObj(res) || res.ok !== true) return null;
    var k = {};
    KINDS.forEach(function (x) { k[x] = Number(res.counts && res.counts[x]) || 0; });
    return { v: 2, ym: res.ym, on: typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : '',
      compared: res.compared | 0, diff: (res.people || []).length, kinds: k, nomatch: res.nomatch | 0, cannot: res.cannot | 0 };
  }
  /* 控えを読み直す（形が違えば null・前の版（v:1）の控えも読まない） */
  function readSummary(raw) {
    var o = null;
    try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
    if (!isObj(o) || o.v !== 2 || !isYm(o.ym) || !isObj(o.kinds)) return null;
    var keys = Object.keys(o).sort().join(',');
    if (keys !== 'cannot,compared,diff,kinds,nomatch,on,v,ym') return null;
    var ok = KINDS.every(function (x) { return typeof o.kinds[x] === 'number' && o.kinds[x] >= 0; }) && Object.keys(o.kinds).length === KINDS.length;
    if (!ok) return null;
    if (!['compared', 'diff', 'nomatch', 'cannot'].every(function (x) { return typeof o[x] === 'number' && o[x] >= 0; })) return null;
    return o;
  }

  var api = { VERSION: VERSION, KINDS: KINDS, splitCsv: splitCsv, parseCsv: parseCsv, monthEnd: monthEnd, mergeBills: mergeBills,
    kagoLine: kagoLine, reconcile: reconcile, summaryOf: summaryOf, readSummary: readSummary, normIns: normIns };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.CsReconCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
