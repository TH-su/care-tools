/* cs-recon-calc.js — 週間計画の「請求の照合」の純関数（2026-12-18 新設・本人指示）
 *
 * 国保連へ出した請求の CSV（介護給付費の明細・提供月ごと）と、受け口 cs-units が週間計画の予定から数えた単位を、
 * 利用者ごと・サービス（訪問・通所・総合事業）ごとに突き合わせ、違いを「介護度・回数・加算・減算・日割り」の5つに分ける。
 *
 * 約束:
 *   1. DOM・通信・時計・端末の控えに触れない。引数を書き換えない。形の崩れた入力で例外を外へ出さない
 *   2. CSV の行の読み方（実際の請求の CSV で確かめた列・仮置き）:
 *        7131（介護）・71R1（総合事業）の明細の行で、4列目が 01＝基本（17列目が介護度の符号）・02＝明細・10＝集計
 *        5列目＝提供年月（YYYYMM）・7列目＝保険者番号・8列目＝被保険者番号
 *        02 の行: 9列目＝サービスの種類（11 訪問・15 通所・A2/A6 総合事業）・10列目＝サービスの項目の符号（4桁）・
 *                 12列目＝日数・回数・16列目＝サービスの単位数（合計）
 *   3. 予定の側は、受け口の答えの1コマごとの内訳（breakdown）に、その月のその曜日の日数を掛ける（週の単位 × 4.3 は使わない）
 *   4. 項目の符号の分け方（実際の請求の CSV にあった符号で確かめた・仮置き）:
 *        処遇改善 6183・6184・6107・6275 ／ 同一建物減算 4114・5611（と単位が負の行）／
 *        訪問: 4xxx・61xx〜63xx は加算・そのほか（68xx など）は基本 ／ 通所: 1xxx・2xxx は基本・5xxx・6xxx は加算 ／ 総合事業: 1xxx は基本（月の定額）・4xxx・6xxx は加算
 *        どれにも当たらない符号は「分けられない」と数え、5つの種類には入れない
 *   5. 週間計画は見込み（実績ではない）なので額のずれだけで誤りとしない: 回数は回数で、加算は1回あたりの単位で種類ごとに
 *      付いているかを、減算は率で、処遇改善は付いているかどうかだけを比べる（compareOne の頭書き・仮置き）
 *   6. 返すのは数と種類と過誤申立の1行だけ。被保険者番号は照らし合わせの鍵にだけ使い、答えには入れない
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-18';
  var KINDS = ['level', 'count', 'kasan', 'gensan', 'hiwari'];
  var KIND_LABEL = { level: '介護度', count: '回数', kasan: '加算', gensan: '減算', hiwari: '日割り' };
  var SVC_OF = { '11': 'visit', '15': 'day', 'A2': 'sogo', 'A6': 'sogo' };
  var SVC_LABEL = { visit: '訪問', day: '通所', sogo: '総合事業' };
  var LEVEL_OF = { '21': '要介護1', '22': '要介護2', '23': '要介護3', '24': '要介護4', '25': '要介護5',
    '12': '要支援1', '13': '要支援2', '06': '事業対象者' };
  var SHOGU = { '6183': 1, '6184': 1, '6107': 1, '6275': 1 };   /* 処遇改善（実際の請求の CSV にあった符号・6xxx のほかの区分は名前の分かる符号を足す・仮置き） */
  var DOKATSU = { '4114': 1, '5611': 1 };

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function int(v) { var s = String(v == null ? '' : v).replace(/"/g, '').trim(); if (!/^-?\d+$/.test(s)) return 0; return parseInt(s, 10); }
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

  /* 項目の符号を種類に分ける: base・kasan・gensan・shogu・unknown */
  function codeKind(svc, code, total) {
    if (SHOGU[code]) return 'shogu';
    if (DOKATSU[code] || total < 0) return 'gensan';
    if (!/^\d{4}$/.test(code)) return 'unknown';
    var d = code.charAt(0);
    if (svc === 'visit') return (d === '4' || /^6[1-3]/.test(code)) ? 'kasan' : 'base';   /* 表に無い 61xx〜63xx（サービス提供体制強化など）は加算・68xx などは基本 */
    if (svc === 'day') return (d === '1' || d === '2') ? 'base' : ((d === '5' || d === '6') ? 'kasan' : 'unknown');
    if (svc === 'sogo') return d === '1' ? 'base' : ((d === '4' || d === '6') ? 'kasan' : 'unknown');
    return 'unknown';
  }
  function emptySvc() { return { baseCount: 0, baseUnits: 0, kasan: 0, gensan: 0, shogu: 0, unknown: 0, codes: [] }; }

  /* 請求の CSV（文字に直した物）を読む。答え: {ok, months:[YYYY-MM], people:{鍵: {insuredNo, level, svcs:{visit|day|sogo: …}}}, rows, error}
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
      if (!p) p = people[key] = { ym: m, insurer: cell(r, 6), insuredNo: ins, level: '', svcs: {} };
      var sub = cell(r, 3);
      if (sub === '01') {
        var lv = cell(r, 16);
        if (lv) p.level = own(LEVEL_OF, lv) ? LEVEL_OF[lv] : '（符号' + lv + '）';
      } else if (sub === '02') {
        var svc = SVC_OF[cell(r, 8)];
        if (!svc) return;
        var code = cell(r, 9), count = int(cell(r, 11)), total = int(cell(r, 15));
        var s = p.svcs[svc] || (p.svcs[svc] = emptySvc());
        var k = codeKind(svc, code, total);
        var per = int(cell(r, 10));
        if (!per && count) per = Math.round(total / count);
        s.codes.push({ code: code, kind: k, count: count, units: total, per: per });
        if (k === 'base') { s.baseCount += count; s.baseUnits += total; }
        else s[k] += total;
      }
    });
    if (!seen) return { ok: false, error: 'notbilling' };
    return { ok: true, months: Object.keys(months).sort(), people: people };
  }

  /* その月の曜日ごとの日数（0=月 … 6=日・週間計画の dayOfWeek と同じ） */
  function weekdayCounts(ym) {
    var out = [0, 0, 0, 0, 0, 0, 0];
    if (!isYm(ym)) return out;
    var y = +ym.slice(0, 4), mo = +ym.slice(5, 7);
    var dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    for (var d = 1; d <= dim; d++) { var w = new Date(Date.UTC(y, mo - 1, d)).getUTCDay(); out[(w + 6) % 7]++; }
    return out;
  }
  function monthEnd(ym) {
    if (!isYm(ym)) return '';
    return ym + '-' + pad2(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate());
  }

  /* 予定の側: 受け口の1人分の答え（answer）と予定（events）から、サービスごとの見込みを作る。
     答え: {ok, levels:[名前], unsure, svcs:{visit|day|sogo: {baseCount, baseUnits, kasan, gensan, shogu, occ, kasanMax, gensanMax}}}
     unsure: 週間計画の予定から単位を決められない予定（要支援の通所＝算定対象外など）がある＝比べられない */
  function expectOf(ym, events, answer) {
    if (!isObj(answer) || answer.ok !== true || !isObj(answer.events)) return { ok: false };
    var wd = weekdayCounts(ym), svcs = {}, sogoSeen = {}, unsure = false;
    (Array.isArray(events) ? events : []).forEach(function (ev) {
      if (!isObj(ev) || (typeof ev.id !== 'string' && typeof ev.id !== 'number')) return;
      if (ev.serviceType !== 'visit' && ev.serviceType !== 'daycare') return;   /* 単位の付く種類は訪問と通所だけ */
      var a = answer.events[ev.id];
      if (!isObj(a) || !Array.isArray(a.breakdown) || !a.breakdown.length) { unsure = true; return; }   /* 受け口が数えられなかった予定がある＝比べられない */
      var rows = a.breakdown.filter(isObj);
      if (rows.some(function (r) { return String(r.label || '') === '算定対象外'; })) { unsure = true; return; }
      var dow = Number(ev.dayOfWeek);
      var occ = (dow >= 0 && dow <= 6 && Math.floor(dow) === dow) ? wd[dow] : 0;
      var first = rows[0] || {};
      var isSogo = ev.serviceType === 'visit' && (/^【A/.test(String(first.label || '')) || /^A\d/.test(String(ev.category || '')));
      var svc = isSogo ? 'sogo' : (ev.serviceType === 'visit' ? 'visit' : 'day');
      var s = svcs[svc] || (svcs[svc] = { baseCount: 0, baseUnits: 0, kasan: 0, gensan: 0, shogu: 0, occ: 0, kasanMax: 0, gensanMax: 0, kasanPer: {} });
      if (isSogo) {
        var lb0 = String(first.label || '');
        if (sogoSeen[lb0]) return;   /* 総合事業は月の定額（同じ区分は月に1回） */
        sogoSeen[lb0] = 1;
        s.baseCount += 1; s.baseUnits += Number(first.units) || 0; s.occ += 1;
        return;
      }
      if (!occ) return;
      s.occ += occ;
      var k1 = 0, g1 = 0;
      rows.forEach(function (row, i) {
        var u = Number(row.units) || 0, lb = String(row.label || '');
        if (i === 0) { s.baseCount += occ; s.baseUnits += u * occ; }
        else if (row.outsideLimit === true || lb.indexOf('処遇改善') >= 0) s.shogu += u * occ;
        else if (lb.indexOf('減算') >= 0 || u < 0) { s.gensan += u * occ; g1 += Math.abs(u); }
        else { s.kasan += u * occ; k1 += u; if (u > 0) s.kasanPer[u] = (s.kasanPer[u] || 0) + occ; }   /* 加算は1回あたりの単位ごとに回数を数える（請求の符号と1回あたりの単位で照らす） */
      });
      if (k1 > s.kasanMax) s.kasanMax = k1;
      if (g1 > s.gensanMax) s.gensanMax = g1;
    });
    var levels = Array.isArray(answer.levels) ? answer.levels.map(function (x) { return isObj(x) ? String(x.level || '') : ''; }).filter(Boolean) : [];
    if (!levels.length && typeof answer.level === 'string' && answer.level) levels = [answer.level];
    return { ok: true, levels: levels, unsure: unsure, svcs: svcs };
  }

  /* 1人分を比べる。bill: 請求の1人分（無ければ null）。exp: expectOf の答え。only: 比べるサービスの種類（CSV に入っていた種類・無ければ全部）。
     opt.partial: この月の途中で入居・退去した（総合事業は日割りになるはず）
     週間計画は見込み（実績ではない）なので、額のずれだけで請求の誤りとしない:
       ・回数が違う時は「回数」。回数のずれで動く額は比べない
       ・加算は種類ごとに「付いているか」を、1回あたりの単位で請求の符号と照らす（入浴を断った日・休んだ日で回数が減っても違いにしない。
         予定にある加算が請求に1回も無い＝付け忘れ・予定に無い加算が請求にある＝確かめる文）
       ・減算は率で比べる（訪問は基本の単位に対する率・通所は1回あたり）。処遇改善は付いているかどうかだけ
       ・回数が同じで基本の単位だけ違う時は、時間区分・サービス区分の違い（実績で変わる）として確かめる文にする。介護度の違いがあれば介護度
     答え: {kinds:[種類], items:[{svc, kind, bill, plan, soft}], unknownCodes, soft} */
  function compareOne(bill, exp, only, opt) {
    var o = isObj(opt) ? opt : {};
    var kinds = {}, items = [], unknown = 0, hard = {};
    function add(svc, kind, b, p, soft) { kinds[kind] = 1; if (!soft) hard[kind] = 1; items.push({ svc: svc, kind: kind, bill: b, plan: p, soft: !!soft }); }
    var bs = bill && isObj(bill.svcs) ? bill.svcs : {};
    var ps = exp && isObj(exp.svcs) ? exp.svcs : {};
    var lv = bill && typeof bill.level === 'string' ? bill.level : '';
    if (/^要(介護|支援)[1-5]$/.test(lv) && exp && Array.isArray(exp.levels) && exp.levels.length === 1 && exp.levels[0] !== lv) {
      add('', 'level', lv, exp.levels[0]);
    }
    var names = {};
    Object.keys(bs).forEach(function (k) { names[k] = 1; });
    Object.keys(ps).forEach(function (k) { names[k] = 1; });
    Object.keys(names).sort().forEach(function (svc) {
      if (isObj(only) && !only[svc]) return;   /* この CSV に入っていない種類は比べない */
      var b = isObj(bs[svc]) ? bs[svc] : emptySvc();
      var p = isObj(ps[svc]) ? ps[svc] : { baseCount: 0, baseUnits: 0, kasan: 0, gensan: 0, shogu: 0, occ: 0, kasanPer: {} };
      var codes = (Array.isArray(b.codes) ? b.codes : []).filter(isObj);
      unknown += codes.filter(function (c) { return c.kind === 'unknown'; }).length;
      var bc = b.baseCount | 0, pc = p.baseCount | 0;
      if (svc === 'sogo') {
        if (!!bc !== !!pc) add(svc, 'count', bc, pc);
        else if (bc && o.partial && b.baseUnits >= p.baseUnits) add(svc, 'hiwari', b.baseUnits, p.baseUnits);   /* 月の途中の入居・退去なのに定額のまま */
        else if (bc && !o.partial && b.baseUnits !== p.baseUnits) add(svc, 'hiwari', b.baseUnits, p.baseUnits);
        /* 総合事業: 予定の側は処遇改善・初回加算を作らない。請求にだけある加算は確かめる文にする */
        if (bc && pc && b.kasan > 0 && !(p.kasan > 0)) add(svc, 'kasan', b.kasan, p.kasan, true);
        return;
      }
      if (!bc || !pc) { if (bc !== pc) add(svc, 'count', bc, pc); return; }   /* 片方が0回は回数だけ */
      if (bc !== pc) add(svc, 'count', bc, pc);
      else if (b.baseUnits !== p.baseUnits) {
        if (kinds.level && svc === 'day') add(svc, 'level', b.baseUnits, p.baseUnits);
        else add(svc, 'kasan', b.baseUnits, p.baseUnits, true);   /* 時間区分・サービス区分の違い（早退・区分の変更など実績で変わる） */
      }
      /* 加算: 1回あたりの単位で種類ごとに照らす */
      var bk = codes.filter(function (c) { return c.kind === 'kasan'; });
      var perB = {};
      bk.forEach(function (c) { var u = Number(c.per) || 0; if (u > 0) perB[u] = (perB[u] || 0) + (Number(c.count) || 0); });
      var perP = isObj(p.kasanPer) ? p.kasanPer : {};
      var lost = Object.keys(perP).filter(function (u) { return !perB[u]; });
      var extra = Object.keys(perB).filter(function (u) { return !perP[u]; });
      if (lost.length) add(svc, 'kasan', b.kasan, p.kasan);   /* 予定にある加算が請求に1回も無い＝付け忘れ */
      else if (extra.length) add(svc, 'kasan', b.kasan, p.kasan, true);   /* 予定に無い加算が請求にある（初回加算・実績で付く加算など） */
      /* 減算: 率で比べる */
      if ((b.gensan < 0) !== (p.gensan < 0)) add(svc, 'gensan', b.gensan, p.gensan);
      else if (b.gensan < 0) {
        var off = svc === 'visit'
          ? Math.abs(b.gensan / Math.max(1, b.baseUnits) - p.gensan / Math.max(1, p.baseUnits)) > 0.01
          : Math.abs(b.gensan / bc - p.gensan / pc) > 1;
        if (off) add(svc, 'gensan', b.gensan, p.gensan);
      }
      /* 処遇改善は付いているかどうかだけ（請求は月の合計に率を掛けるので額は全員ずれる） */
      if ((b.shogu > 0) !== (p.shogu > 0)) add(svc, 'kasan', b.shogu, p.shogu);
    });
    var ks = KINDS.filter(function (k) { return kinds[k]; });
    /* 週間計画の加算・減算は事業所の設定を全員に付けた見込みで、方ごとの対象かどうか（個別機能訓練の計画・認知症・入浴の区分・同一建物・
       サービスの開始日）を持たない。だから「当たる見込み」と言い切るのは介護度の違いだけにし、加算・減算・日割りは確かめる文にする（3回目の反証レビュー） */
    return { kinds: ks, items: items, unknownCodes: unknown, hard: KINDS.filter(function (k) { return hard[k]; }),
      soft: !kinds.level && ks.some(function (k) { return k !== 'count'; }) };
  }

  /* 過誤申立に当たるかの1行（仮置き）。kinds: compareOne の種類。ym: 提供月。missing: 請求に無い方。soft: 違いが確かめるだけの加算と回数だけ */
  function kagoLine(kinds, ym, missing, soft) {
    var ks = Array.isArray(kinds) ? kinds : [];
    var nx = '';
    if (isYm(ym)) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) + 1; if (m > 12) { m = 1; y++; } nx = m + '月'; }
    var when = '（' + (nx ? nx + '請求の' : '') + '審査の決定の知らせが届いた後に、保険者（市区町村）へ明細書の取り下げを頼み、正しい内容で出し直す）';
    if (missing) return '過誤申立には当たらない見込み：請求に入っていません。実績があれば月遅れで請求します（取り下げは要りません）';
    if (!ks.length) return '';
    if (ks.indexOf('level') >= 0) return '過誤申立に当たる見込み：請求の介護度が入居者マスタの認定と違います。認定を確かめ、請求が誤りなら申し立てます' + when;
    if (soft) return '過誤申立に当たるかは週間計画では決められません：' + ks.filter(function (k) { return k !== 'count'; }).map(function (k) { return KIND_LABEL[k]; }).join('・') +
      'は方ごとの算定の条件（対象かどうか・区分・サービスの開始日）で変わります。提供の記録と届け出た体制で確かめ、請求が誤りの時だけ申し立てます';
    var bill = ks.filter(function (k) { return k !== 'count'; });
    if (bill.length) {
      return '過誤申立に当たる見込み：' + bill.map(function (k) { return KIND_LABEL[k]; }).join('・') +
        'の付け方が違います。提供の記録と届け出た体制を確かめ、請求が誤りなら申し立てます' + when;
    }
    return '過誤申立には当たらない見込み：回数の違いは休み・入院・臨時の利用など実績の違いのことが多いです。提供の記録と請求の回数が合っていれば申し立ては要りません';
  }

  /* 複数の CSV（訪問・通所・総合事業・月遅れはファイルが分かれる）を1つにまとめる。list: parseCsv の答えの並び */
  function mergeBills(list) {
    var months = Object.create(null), people = Object.create(null), svcsIn = Object.create(null), any = false, from = Object.create(null), dup = 0;
    (Array.isArray(list) ? list : []).forEach(function (b, fi) {
      if (!isObj(b) || b.ok !== true || !isObj(b.people)) return;
      any = true;
      (Array.isArray(b.months) ? b.months : []).forEach(function (m) { if (isYm(m)) months[m] = 1; });
      Object.keys(b.people).forEach(function (k) {
        var p = b.people[k];
        if (!isObj(p) || !isYm(p.ym)) return;
        var q = people[k] || (people[k] = { ym: p.ym, insurer: p.insurer || '', insuredNo: p.insuredNo, level: '', svcs: {} });
        if (p.level && !q.level) q.level = p.level;
        else if (p.level && q.level && p.level !== q.level) q.levelClash = 1;   /* ファイルごとに介護度が違う */
        Object.keys(isObj(p.svcs) ? p.svcs : {}).forEach(function (s) {
          var a = p.svcs[s]; if (!isObj(a)) return;
          /* 同じ方・同じ月・同じサービスが別のファイルにもある（同じファイルを2回選んだ・出し直し）時は、先のファイルだけを使う */
          var fk = k + '|' + s;
          if (own(from, fk) && from[fk] !== fi) { dup++; return; }
          from[fk] = fi;
          var t = q.svcs[s] || (q.svcs[s] = emptySvc());
          ['baseCount', 'baseUnits', 'kasan', 'gensan', 'shogu', 'unknown'].forEach(function (f) { t[f] += Number(a[f]) || 0; });
          t.codes = t.codes.concat(Array.isArray(a.codes) ? a.codes : []);
          (svcsIn[p.ym] || (svcsIn[p.ym] = {}))[s] = 1;
        });
      });
    });
    if (!any) return { ok: false, error: 'notbilling' };
    /* その月の請求の本体＝方のいちばん多い提供月（同じ数ならあとの月）。ほかの月は月遅れの分とみなす */
    var cnt = {};
    Object.keys(people).forEach(function (k) { var m = people[k].ym; cnt[m] = (cnt[m] || 0) + 1; });
    var main = Object.keys(cnt).sort().reduce(function (a, m) { return !a || cnt[m] >= cnt[a] ? m : a; }, '');
    return { ok: true, months: Object.keys(months).sort(), people: people, svcsIn: svcsIn, main: main, dup: dup };
  }

  /* 全体の照合。
     in: {ym, bill: parseCsv か mergeBills の答え, late: 月遅れの月（請求に無い方を出さない）,
          residents:[{id, name, insuredNo, events, planFrom, away}], answers:{id: 受け口の1人分}}
       away: 退去・入居前・入院中・外部の方など、この月に請求が無くてよい方
     答え: {ok, ym, people:[{id, name, kinds, items, kago, missing}], counts:{種類: 人数}, compared, nomatch, cannot, noIns, unknownCodes, same, svcs} */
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
    var first = ym + '-01', last = monthEnd(ym);
    /* この月の CSV に入っていたサービスの種類（mergeBills の svcsIn・無ければ請求の行から集める） */
    var only = isObj(bill.svcsIn) && isObj(bill.svcsIn[ym]) ? bill.svcsIn[ym] : null;
    if (!only) { only = {}; Object.keys(bill.people).forEach(function (k) { var p = bill.people[k]; if (isObj(p) && p.ym === ym && isObj(p.svcs)) Object.keys(p.svcs).forEach(function (s) { only[s] = 1; }); }); }
    /* 請求の側: 被保険者番号ごと。別の保険者の同じ番号があれば、その番号は照らさない */
    var byIns = Object.create(null), clash = Object.create(null);
    Object.keys(bill.people).forEach(function (k) {
      var p = bill.people[k];
      if (!isObj(p) || p.ym !== ym) return;
      var n = normIns(p.insuredNo); if (!n) return;
      if (byIns[n]) clash[n] = 1;
      else byIns[n] = { p: p, used: false };
    });
    /* その月の請求が2名以下なら、月遅れ・出し直しの分とみなして請求に無い方を出さない（月遅れのファイルだけを選んだ時に全員を並べないため・仮置き） */
    var bySvc = {};
    var few = Object.keys(byIns).length + Object.keys(clash).length < 3;
    /* 週間計画の側: 同じ被保険者番号の方が2人以上いれば、全員照らさない（取り違えないため） */
    var list = (Array.isArray(q.residents) ? q.residents : []).filter(function (r) { return isObj(r) && r.id != null; });
    var seen = Object.create(null);
    list.forEach(function (r) { var n = normIns(r.insuredNo); if (n) seen[n] = (seen[n] || 0) + 1; });
    var out = [], counts = {}, compared = 0, cannot = 0, same = 0, unknown = 0, noIns = 0;
    KINDS.forEach(function (k) { counts[k] = 0; });
    list.forEach(function (r) {
      var ins = normIns(r.insuredNo);
      var b = ins && byIns[ins] ? byIns[ins] : null;
      var ans = answers[String(r.id)];
      var exp = isObj(ans) && ans.ok === true ? expectOf(ym, r.events, ans) : { ok: false };
      var planned = exp.ok && Object.keys(exp.svcs).some(function (s) { return only[s] && exp.svcs[s].baseCount > 0; });
      if (ins && (seen[ins] > 1 || clash[ins])) { if (b) b.used = true; if (b || planned) cannot++; return; }
      if (!ins) { if (planned) noIns++; return; }
      var pf = typeof r.planFrom === 'string' ? r.planFrom : '';
      var why = '';
      if (pf && pf > first) why = 'plan';                       /* 今の計画がこの月の途中から後に始まった */
      else if (!exp.ok) why = 'answer';
      else if (exp.unsure) why = 'unsure';                      /* 要支援の通所など、予定から単位を決められない */
      else if (exp.levels.length > 1) why = 'levels';           /* 月の途中で介護度が変わった（予定の内訳は月末の介護度だけ） */
      if (why) { if (b) b.used = true; if (b || planned) cannot++; return; }
      if (!b) {
        if (!planned) return;
        if (q.late || few || r.away) { cannot++; return; }   /* 月遅れの月・この月に請求が無くてよい方は、請求に無いことを違いにしない */
        compared++;
        counts.count++;
        out.push({ id: String(r.id), name: String(r.name || ''), kinds: ['count'], missing: true,
          items: [{ svc: '', kind: 'count', bill: 0, plan: Object.keys(exp.svcs).reduce(function (t, s) { return t + (only[s] ? exp.svcs[s].baseCount : 0); }, 0), soft: false }],
          kago: kagoLine(['count'], ym, true) });
        return;
      }
      b.used = true;
      if (b.p.levelClash) { cannot++; return; }   /* ファイルごとに請求の介護度が違う＝どれと比べるか決められない */
      compared++;
      KEYS_SVC.forEach(function (s) { if (only[s] && isObj(exp.svcs[s]) && exp.svcs[s].baseCount > 0) bySvc[s] = (bySvc[s] || 0) + 1; });
      var c = compareOne(b.p, exp, only, { partial: inMonth(r.admissionDate, first, last, true) || inMonth(r.dischargeDate, first, last, false) });
      unknown += c.unknownCodes;
      if (!c.kinds.length) { same++; return; }
      c.kinds.forEach(function (k) { counts[k]++; });
      out.push({ id: String(r.id), name: String(r.name || ''), kinds: c.kinds, items: c.items, missing: false, hard: c.hard, kago: kagoLine(c.kinds, ym, false, c.soft) });
    });
    var nomatch = 0;
    Object.keys(byIns).forEach(function (k) { if (!byIns[k].used) nomatch++; });
    /* 同じサービスの同じ種類の違い（加算・減算・日割り）が、そのサービスを比べた方の6割以上（3名以上）に出た時は、
       一人ずつの誤りより事業所情報・報酬マスタの設定の違いの見込みが高いので窓で知らせる。一人ずつの1行は替えない（本当の誤りを隠さない・仮置き） */
    var systemic = [];
    ['kasan', 'gensan', 'hiwari'].forEach(function (k) {
      KEYS_SVC.forEach(function (sv) {
        var n = out.filter(function (p) { return (p.items || []).some(function (it) { return it.kind === k && it.svc === sv; }); }).length;
        if (n >= 3 && n >= (bySvc[sv] || 0) * 0.6 && systemic.indexOf(k) < 0) systemic.push(k);
      });
    });
    out.forEach(function (p) { delete p.hard; });
    return { ok: true, ym: ym, people: out, counts: counts, compared: compared, same: same, nomatch: nomatch, cannot: cannot, noIns: noIns,
      unknownCodes: unknown, asOf: last, systemic: systemic, svcs: KEYS_SVC.filter(function (s) { return only[s]; }) };
  }
  var KEYS_SVC = ['visit', 'day', 'sogo'];
  /* 月の途中の入居（2日〜末日）・退去（1日〜末日の前日）か */
  function inMonth(d, first, last, isIn) { return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && (isIn ? (d > first && d <= last) : (d >= first && d < last)); }
  function normIns(v) { var s = String(v == null ? '' : v).replace(/[\s\u3000-]/g, '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); return /^[0-9A-Za-z]{1,10}$/.test(s) ? s : ''; }

  /* 端末に残す控え（月・件数・種類だけ。氏名・番号・単位は入れない） */
  function summaryOf(res, today) {
    if (!isObj(res) || res.ok !== true) return null;
    var k = {};
    KINDS.forEach(function (x) { k[x] = Number(res.counts && res.counts[x]) || 0; });
    return { v: 1, ym: res.ym, on: typeof today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : '',
      compared: res.compared | 0, diff: (res.people || []).length, kinds: k, nomatch: res.nomatch | 0, cannot: res.cannot | 0 };
  }
  /* 控えを読み直す（形が違えば null） */
  function readSummary(raw) {
    var o = null;
    try { o = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
    if (!isObj(o) || o.v !== 1 || !isYm(o.ym) || !isObj(o.kinds)) return null;
    var keys = Object.keys(o).sort().join(',');
    if (keys !== 'cannot,compared,diff,kinds,nomatch,on,v,ym') return null;
    var ok = KINDS.every(function (x) { return typeof o.kinds[x] === 'number' && o.kinds[x] >= 0; }) && Object.keys(o.kinds).length === KINDS.length;
    if (!ok) return null;
    if (!['compared', 'diff', 'nomatch', 'cannot'].every(function (x) { return typeof o[x] === 'number' && o[x] >= 0; })) return null;
    return o;
  }

  var api = { VERSION: VERSION, KINDS: KINDS, KIND_LABEL: KIND_LABEL, SVC_LABEL: SVC_LABEL, splitCsv: splitCsv, codeKind: codeKind,
    parseCsv: parseCsv, weekdayCounts: weekdayCounts, monthEnd: monthEnd, expectOf: expectOf, compareOne: compareOne, mergeBills: mergeBills,
    kagoLine: kagoLine, reconcile: reconcile, summaryOf: summaryOf, readSummary: readSummary, normIns: normIns };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  root.CsReconCalc = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
