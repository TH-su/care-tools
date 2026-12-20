/*
 * res-ins-calc.js — 入居者マスタの「証の期限」の決まり（純関数・本人依頼 2026-12-20・文と区切りは仮置き）
 * ════════════════════════════════════════════════════════════════
 * 入居者ごとに3つの証（認定＝介護保険の被保険者証・負担割合証・医療保険証／資格確認書）の期限を数え、
 * 60日前・30日前・期限切れの数と、負担割合証の毎年7月の確かめの一覧・請求の担当へ知らせる1行を作る。
 * ★今日は必ず引数で渡す（この部品は時計を読まない）。日付は YYYY-MM-DD だけを読む（new Date('YYYY-MM-DD') は使わない）。
 * ★日数の数え方は入居者マスタの certExpiryClass と同じ（満了日−今日・満了日の当日は期限内＝0日）。
 *   区分: over（0より前）・d30（0〜30）・d60（31〜60）・later（61〜）・none（期限が無い・読めない）。
 *   医療の行があり対象外でなく期限が空の方（マイナ保険証など）は nolimit（期限なし・数えない・並びは later と none の間）。
 *   介護保険の被保険者証を対象外にした方で認定期間が無い時は、認定の行を na（対象外）と出す（数え方は変えない）。
 * ★数え方（counts）は共通 DB（統合 0238 の res_ins_count）と同じ:
 *   (a) 認定: careCertEnd が日付の形の時
 *   (b) 負担割合証: その方の負担割合証の行のうち期限がいちばん先の行が対象外（na）でなければ、その期限（行が無ければ数えない）
 *   (c) 医療: 行があり、対象外でなく、期限がある時
 * ★負担割合証の期は 8/1〜翌7/31（期の名前は終わりの 7/31）。確かめの一覧が見る期は「今日＋61日」の期（6/1 から次の期）。
 * ★氏名はこの部品に持たない。氏名を受け取るのは noticeLine の nameOf だけ（請求の担当へ知らせる1行は画面の中で組むだけ・外部の AI へ送らない）。
 *   使う所: 入居者マスタの「🪪 証の期限」の窓（rm-ins.js）とメニューの札（su-ins-badge.js の badgeText）
 * 試験: check/unit/res_ins_calc_test.js
 */
(function (g) {
  'use strict';

  var KINDS = ['kaigo', 'futan', 'iryo'];
  var SUBS = ['hokensho', 'shikaku', 'myna'];
  var KIND_LABEL = { cert: '認定（介護保険の被保険者証）', kaigo: '介護保険の被保険者証', futan: '負担割合証', iryo: '医療保険証・資格確認書' };
  var SUB_LABEL = { hokensho: '保険証', shikaku: '資格確認書', myna: 'マイナ保険証' };
  var BUCKET_LABEL = { over: '期限切れ', d30: '30日以内', d60: '60日以内', later: '', nolimit: '期限なし', none: '未登録', na: '対象外' };
  var ORDER = { over: 0, d30: 1, d60: 2, later: 3, nolimit: 4, none: 5, na: 6 };
  /* 証ごとの名前（窓の欄・写しの種類・ファイル名に使う・この1か所だけ） */
  var CARD_LABEL = { kaigo: KIND_LABEL.kaigo, futan: KIND_LABEL.futan, iryo: KIND_LABEL.iryo };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function pad4(n) { var s = String(n); while (s.length < 4) s = '0' + s; return s; }
  /* 年・月（0から）・日の UTC の時刻。Date.UTC は 0〜99年を 1900年代に読むので、年は setUTCFullYear で入れる */
  function utcOf(y, m0, d) { var t = new Date(0); t.setUTCFullYear(y, m0, d); return t.getTime(); }
  /* YYYY-MM-DD だけを読む → {y, m, d}。存在しない日（2月30日など）・形の違う値は null。
     読める年は共通 DB の日付の読み方（統合 0200 の private.cs_lv_date＝頭10字が YYYY-MM-DD で、date に直せる日）と同じ 0001〜9999年（0000年は読まない） */
  function ymd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (y < 1 || mo < 1 || mo > 12 || d < 1) return null;
    var last = new Date(utcOf(y, mo, 0)).getUTCDate();
    if (d > last) return null;
    return { y: y, m: mo, d: d };
  }
  function iso(o) { return o ? pad4(o.y) + '-' + pad(o.m) + '-' + pad(o.d) : ''; }
  function isYmd(s) { return !!ymd(s); }
  /* 画面で打つ日付の確かめ（確かめた日・期限）。読める日付のうち 1900〜2200年だけ通す（年を2桁で打った「0026-12-20」を保存させない・3回目の検品）。
     読む側（共通 DB から来た日付・認定の終わり）は isYmd の広い読み方のまま */
  function isInputYmd(s) { var o = ymd(s); return !!(o && o.y >= 1900 && o.y <= 2200); }
  function utc(o) { return utcOf(o.y, o.m - 1, o.d); }
  /* 期限 − 今日 の日数（負＝超過）。どちらかが読めなければ null */
  function days(end, today) {
    var e = ymd(end), t = ymd(today);
    if (!e || !t) return null;
    return Math.round((utc(e) - utc(t)) / 86400000);
  }
  function bucket(n) {
    if (typeof n !== 'number' || !isFinite(n)) return 'none';
    if (n < 0) return 'over';
    if (n <= 30) return 'd30';
    if (n <= 60) return 'd60';
    return 'later';
  }
  function addDays(today, n) {
    var t = ymd(today);
    if (!t) return '';
    var d = new Date(utc(t) + n * 86400000);
    return pad4(d.getUTCFullYear()) + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  /* 今日を含む負担割合証の期の終わり（8月以降なら翌年 7/31・7月までなら今年 7/31） */
  function termEnd(today) {
    var t = ymd(today);
    if (!t) return '';
    return pad4(t.m >= 8 ? t.y + 1 : t.y) + '-07-31';
  }
  /* 確かめの一覧が見る期の終わり（今日＋61日の期＝6/1 から次の期に切り替わる） */
  function listTermEnd(today) { return termEnd(addDays(today, 61)); }
  /* 期の始まり（終わりの前の年の 8/1） */
  function termStart(end) { var e = ymd(end); return e ? pad4(e.y - 1) + '-08-01' : ''; }
  function prevTermEnd(end) { var e = ymd(end); return e ? pad4(e.y - 1) + '-07-31' : ''; }

  function rateOf(v) { var n = typeof v === 'string' && /^[123]$/.test(v) ? +v : v; return n === 1 || n === 2 || n === 3 ? n : null; }

  /* 答え（res_ins_list）の1人・1行の形を確かめる。形の違う物は捨てる（受け取った値を信じない） */
  function normPeople(people) {
    var out = [], seen = {};
    (Array.isArray(people) ? people : []).forEach(function (p) {
      if (!p || typeof p !== 'object' || typeof p.rid !== 'string' || !p.rid || p.rid.length > 40 || seen[p.rid]) return;
      seen[p.rid] = 1;
      var ce = typeof p.certEnd === 'string' ? p.certEnd.slice(0, 10) : '';
      out.push({ rid: p.rid, certEnd: isYmd(ce) ? ce : '', copay: rateOf(p.copay) ? String(rateOf(p.copay)) : '' });
    });
    return out;
  }
  function normRows(rows) {
    var out = [];
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || typeof r.rid !== 'string' || !r.rid || KINDS.indexOf(r.kind) < 0) return;
      if (typeof r.id !== 'number' || !isFinite(r.id) || typeof r.rev !== 'number' || !isFinite(r.rev)) return;
      var vt = r.validTo == null ? '' : r.validTo, ck = r.checkedOn == null ? '' : r.checkedOn;
      if ((vt && !isYmd(vt)) || (ck && !isYmd(ck))) return;
      if (r.kind === 'futan' && !/-07-31$/.test(vt)) return;
      out.push({ id: r.id, rid: r.rid, kind: r.kind, validTo: vt, checkedOn: ck, rate: r.kind === 'futan' ? rateOf(r.rate) : null,
        sub: r.kind === 'iryo' && SUBS.indexOf(r.sub) >= 0 ? r.sub : '', na: r.na === true, rev: r.rev });
    });
    return out;
  }
  function rowsOf(rows, rid, kind) { return rows.filter(function (r) { return r.rid === rid && r.kind === kind; }); }
  /* 負担割合証の行を数える下限（統合 0238 の res_ins_list・res_ins_count と同じ）: 今日の年−3 年の7月31日より後の期限の行だけ。
     それより前の行しか無い方は未登録として数える */
  function futanFloor(today) { return isYmd(today) ? pad4(Number(today.slice(0, 4)) - 3) + '-07-31' : ''; }
  function latestFutan(rows, rid, today) {
    var best = null, fl = futanFloor(today);
    rowsOf(rows, rid, 'futan').forEach(function (r) { if (r.validTo > fl && (!best || r.validTo > best.validTo)) best = r; });
    return best;
  }
  function futanAt(rows, rid, end) {
    var f = rowsOf(rows, rid, 'futan');
    for (var i = 0; i < f.length; i++) if (f[i].validTo === end) return f[i];
    return null;
  }
  function one(end, today, counted) {
    var n = counted ? days(end, today) : null;
    return { end: counted ? end : '', days: n, bucket: counted ? bucket(n) : 'none' };
  }

  /* 1人ごとの3つの証。氏名は入れない（番号 rid だけ）。
     cert: 認定（careCertEnd・読むだけ）・kaigoRow: 介護保険の被保険者証の行（確かめた日・対象外）
     futan: 期限のいちばん先の行で数える・cur: 今の期（termEnd(今日)）の行・mismatch: 今の期の割合と入居者マスタの負担割合が違う
       （6/1〜7/31 は、次の期の行が対象外でなく割合が入居者マスタの負担割合と同じなら食い違いにしない＝請求の前にマスタを先に直した方）
       early: その「先に直した方」の印（mismatch の代わりに知らせを出す）・curRate: その時の今の期の行の割合（early の時だけ）
     iryo: 行（種類・期限・確かめた日・対象外） */
  function items(people, rows, today) {
    var P = normPeople(people), R = normRows(rows), cur = termEnd(today);
    return P.map(function (p) {
      var kaigo = rowsOf(R, p.rid, 'kaigo')[0] || null;
      var iryo = rowsOf(R, p.rid, 'iryo')[0] || null;
      var fl = latestFutan(R, p.rid, today), fc = futanAt(R, p.rid, cur);
      /* 6/1〜7/31（確かめの一覧が次の期を見ている間）は、入居者マスタの負担割合を次の期の割合へ先に直した方を食い違いにしない（反証 M1） */
      var lend = listTermEnd(today), fn = lend !== cur ? futanAt(R, p.rid, lend) : null;
      var nextSame = !!(fn && !fn.na && fn.rate && p.copay && String(fn.rate) === p.copay);
      var cert = one(p.certEnd, today, !!p.certEnd);
      var fu = one(fl ? fl.validTo : '', today, !!(fl && !fl.na));
      fu.row = fl; fu.na = !!(fl && fl.na); fu.none = !fl;
      fu.cur = fc;
      var base = !!(fc && !fc.na && fc.rate && p.copay && String(fc.rate) !== p.copay);
      fu.mismatch = base && !nextSame;
      /* ⚠ の代わりに出す知らせ: 入居者マスタの負担割合が次の期（8月から）の割合になっている（7月分までは今の期の割合・3回目の検品） */
      fu.early = base && nextSame;
      fu.curRate = base ? fc.rate : null;
      var ir = one(iryo ? iryo.validTo : '', today, !!(iryo && !iryo.na && iryo.validTo));
      ir.row = iryo; ir.na = !!(iryo && iryo.na); ir.none = !iryo;
      if (iryo && !iryo.na && !iryo.validTo) ir.bucket = 'nolimit';   // マイナ保険証など期限の無い証（数えない）
      return { rid: p.rid, copay: p.copay, cert: cert, kaigo: kaigo, futan: fu, iryo: ir };
    });
  }
  /* 期限切れ・30日以内・60日以内の数（SQL の res_ins_count と同じ） */
  function counts(people, rows, today) {
    var c = { over: 0, d30: 0, d60: 0 };
    items(people, rows, today).forEach(function (it) {
      [it.cert, it.futan, it.iryo].forEach(function (x) { if (x.end && c.hasOwnProperty(x.bucket)) c[x.bucket]++; });
    });
    return c;
  }
  /* 期限の近い順の行（1人の証ごとに1行）。切れ→30日→60日→それより先→期限なし→未登録→対象外。同じ区分は日数の短い順・番号の順 */
  function lines(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (it) {
      out.push({ rid: it.rid, kind: 'cert', end: it.cert.end, days: it.cert.days,
        bucket: !it.cert.end && it.kaigo && it.kaigo.na ? 'na' : it.cert.bucket, checkedOn: it.kaigo ? it.kaigo.checkedOn : '' });
      out.push({ rid: it.rid, kind: 'futan', end: it.futan.end || (it.futan.row ? it.futan.row.validTo : ''), days: it.futan.days,
        bucket: it.futan.na ? 'na' : it.futan.bucket, checkedOn: it.futan.row ? it.futan.row.checkedOn : '', mismatch: it.futan.mismatch,
        early: it.futan.early, curRate: it.futan.curRate });
      out.push({ rid: it.rid, kind: 'iryo', end: it.iryo.end || (it.iryo.row ? it.iryo.row.validTo : ''), days: it.iryo.days,
        bucket: it.iryo.na ? 'na' : it.iryo.bucket, checkedOn: it.iryo.row ? it.iryo.row.checkedOn : '', sub: it.iryo.row ? it.iryo.row.sub : '' });
    });
    out.sort(function (a, b) {
      var oa = ORDER[a.bucket], ob = ORDER[b.bucket];
      if (oa !== ob) return oa - ob;
      var da = a.days == null ? 0 : a.days, db = b.days == null ? 0 : b.days;
      if (da !== db) return da - db;
      return a.rid < b.rid ? -1 : a.rid > b.rid ? 1 : 0;
    });
    return out;
  }
  /* あと何日・何日超過の文 */
  function daysText(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    if (n < 0) return (-n) + '日超過';
    if (n === 0) return '今日まで';
    return 'あと' + n + '日';
  }

  /* 負担割合証の確かめの一覧（在籍の全員）。prev: 前の期の割合（前の期の行が無ければ入居者マスタの負担割合）・
     prevNa: 前の期の行があり対象外・now: 一覧の期の割合・na: 一覧の期は対象外・done: 一覧の期を確かめた（確かめた日があり、割合か対象外）・
     changed: (a) prev と now が両方あり違う (b) prev があり一覧の期が対象外 (c) 前の期が対象外で now がある のどれか
       （対象外と割合ありの間の変化も知らせる1行に載せる・本人指示 2026-12-20。前の情報が無い・対象外→対象外・一覧の期の行がまだ無い方は載せない） */
  function julyList(people, rows, today) {
    var P = normPeople(people), R = normRows(rows), end = listTermEnd(today), pend = prevTermEnd(end);
    return P.map(function (p) {
      var pr = futanAt(R, p.rid, pend), nw = futanAt(R, p.rid, end);
      var prev = pr ? (pr.na ? null : pr.rate) : rateOf(p.copay);
      var now = nw && !nw.na ? nw.rate : null, prevNa = !!(pr && pr.na), nowNa = !!(nw && nw.na);
      var changed = !!((prev && now && prev !== now) || (prev && nowNa) || (prevNa && now));
      return { rid: p.rid, prev: prev, prevNa: prevNa, prevFrom: pr ? 'row' : (prev ? 'master' : ''), now: now, na: nowNa,
        checkedOn: nw ? nw.checkedOn : '', row: nw, changed: changed,
        done: !!(nw && nw.checkedOn && (nw.na || nw.rate)) };
    });
  }
  function julySummary(list) {
    var L = Array.isArray(list) ? list : [];
    return { done: L.filter(function (x) { return x && x.done; }).length, all: L.length,
      changed: L.filter(function (x) { return x && x.changed; }).length };
  }
  /* 和暦（令和）の年月日。2019-05-01 より前は西暦のまま */
  function wareki(s) {
    var o = ymd(s);
    if (!o) return '';
    if (utc(o) < Date.UTC(2019, 4, 1)) return o.y + '年' + o.m + '月' + o.d + '日';
    var n = o.y - 2018;
    return '令和' + (n === 1 ? '元' : n) + '年' + o.m + '月' + o.d + '日';
  }
  /* 請求の担当へ知らせる1行（画面の中で組むだけ）。nameOf(rid) は画面の名簿の氏名を返す関数。start は期の始まり（YYYY-08-01） */
  function noticeLine(list, nameOf, start) {
    var L = (Array.isArray(list) ? list : []).filter(function (x) { return x && typeof x === 'object'; });
    var head = '負担割合証の切り替え（' + (wareki(start) || '—') + 'から）：';
    var sm = julySummary(L), left = sm.all - sm.done;
    var tail = left > 0 ? 'まだ確かめていない方が ' + left + '名 います。' : '';
    var ch = L.filter(function (x) { return x.changed; });
    if (!ch.length) return head + '割合が変わった方はいません（確かめ済み ' + sm.done + '名／全 ' + sm.all + '名）。' + tail;
    var names = ch.map(function (x) {
      var nm = '';
      try { nm = typeof nameOf === 'function' ? String(nameOf(x.rid) || '') : ''; } catch (e) { nm = ''; }
      return (nm || '（氏名を読めない方）') + ' 様 ' + (x.prevNa ? '対象外' : x.prev + '割') + '→' + (x.na ? '対象外' : x.now + '割');   // 対象外は「割」を付けない
    });
    var mo = (ymd(start) || { m: 8 }).m;
    return head + '割合が変わった方 ' + ch.length + '名（' + names.join('、') + '）。' + mo + '月分の請求の前に、入居者マスタの負担割合を直してください。' + tail;
  }

  /* メニューの札の文（res_ins_count の答え）。0の区分は省く・全部0・形の崩れた答えは '' */
  function badgeText(d) {
    if (!d || typeof d !== 'object' || d.ok !== true) return '';
    var ks = [['over', '切れ'], ['d30', '30日'], ['d60', '60日']], parts = [];
    for (var i = 0; i < ks.length; i++) {
      var v = d[ks[i][0]];
      if (typeof v !== 'number' || !isFinite(v) || v < 0 || Math.floor(v) !== v) return '';
      if (v > 0) parts.push(ks[i][1] + v);
    }
    return parts.length ? '証 ' + parts.join('・') : '';
  }

  var api = {
    KINDS: KINDS, SUBS: SUBS, KIND_LABEL: KIND_LABEL, CARD_LABEL: CARD_LABEL, SUB_LABEL: SUB_LABEL, BUCKET_LABEL: BUCKET_LABEL,
    ymd: ymd, iso: iso, isYmd: isYmd, isInputYmd: isInputYmd, days: days, bucket: bucket, addDays: addDays, daysText: daysText,
    termEnd: termEnd, listTermEnd: listTermEnd, futanFloor: futanFloor, termStart: termStart, prevTermEnd: prevTermEnd, rateOf: rateOf,
    normPeople: normPeople, normRows: normRows, items: items, counts: counts, lines: lines,
    julyList: julyList, julySummary: julySummary, wareki: wareki, noticeLine: noticeLine, badgeText: badgeText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (g) g.ResInsCalc = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
