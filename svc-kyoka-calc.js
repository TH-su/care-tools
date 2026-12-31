/* svc-kyoka-calc.js — 通所介護のサービス提供体制強化加算の「介護福祉士の割合」の純関数（2026-12-31 本人指示）
 *
 * 目的: 届出の根拠になる「介護職員の総数（常勤換算）・うち介護福祉士（常勤換算）・割合」を、職員マスタの資格と取得日・
 *   勤怠の締めた月の実績から月ごとに数える。DOM に触れない・通信しない・時計を持たない（今日は呼ぶ側が渡す）。
 * ★氏名は持たない（職員マスタの id だけ）。紙に出す中身（sheetRows）には id も入れない。
 *
 * 数え方（一次資料で確かめた分・2026-12-31 確認）
 *   ・区分の線: 加算（Ⅰ）70%以上・（Ⅱ）50%以上・（Ⅲ）40%以上。勤続年数の要件はこの部品では数えない。分母は介護職員の総数
 *   ・前年度（3月を除く＝4月〜2月の11か月）の常勤換算の平均。前年度の実績が6か月に満たない時は届出の月の前3か月で、その後も直近3か月の割合を毎月守る
 *   ・介護福祉士は、各月の前月の末日時点で資格を取得している者
 *   ・熊本市の参考様式5: 暦月ごとの勤務延時間数 ÷ 常勤の職員が勤務すべき時間数、小数点第2位以下を切り捨て。1人の時間は常勤の時間が上限
 *   ・常勤の方の有休は勤務とみなす・非常勤の方の有休は入れない（平成14年 Q&A の通則）
 *
 * 仮置き（原文に無い・当社の材料の都合）
 *   ・常勤の時間は週40時間×月分の日数÷7（週の時間は staff-actual-calc.js の DEF.weekHours を使う）
 *   ・割合は小数第1位まで・切り捨て。届出の割合（pctForm）は、市の参考計算書（別紙7-2・手元の控えの式で 2027-01-01 に確かめた）と同じく、
 *     合計÷月数を小数第1位で切り捨てた平均どうしで割る。「合計どうしの比」と「月ごとの割合の平均」は参考に出す
 *   ・材料は勤怠の締めた月。締めの期間が暦の月と違う月は印（period）を付けるだけで、暦の月には直さない
 *   ・職種を兼ねる方（管理者・生活相談員など）は、通所の時間を全部、介護職員として数えて人数を出す
 *   ・freee から取り込んだ月は実働が全部主の事業所に入っているので、印（noSplit）と人数を付ける
 *   ・職種・勤務形態・主の事業所は職員マスタの今の値（月ごとの履歴が無いため）
 *   ・見張るのは割合にいちばん近い線。線から5ポイント以内を「近い」とし、線の上でも下でも知らせる（届け出た区分の設定が無いため。同じ近さの時は届いている線）
 *   ・ヘルパー・ケアワーカーという職種は介護職員に数えない
 *
 * 手で入れる月（2027-01-01 本人指示・置き方と文は仮置き）
 *   ・勤怠の締めた月がアプリに無い月は、人が「介護職員の常勤換算・うち介護福祉士の常勤換算」の2つの数字と、決まった出どころ（HAND_SRC）を入れられる（handNorm・handCheck・fiscal の hand）
 *   ・手で入れた月は印（source:'hand'）を付け、表と紙の材料の欄に「手で入れた月」と出す。締めた月もある時は手の数字を使い、注意に出す
 *   ・直近の続いた3か月の見張り（monitor・メニューの札）には、手で入れた月を使わない
 *
 * ★区分の線（70・50・40%）を直すのは、下の TIERS の1か所だけ。画面の文・紙・札はここから作る（メニューの index.html は線の数字を持たない）。
 *   直す時期は改定の予定の表 kaitei-plan.js の項目 TIERS_PLAN（'taisei-kyoka'）が持つ。告示が出るまで新しい値を入れない。
 *   直した PR で、その項目の done を true にする（つながりは svc_kyoka_calc_test.js が見張る）
 *
 * 過去シフト分析（shift-parse.js の qualMinByDivision・fteStdByDivision）との違い
 *   (a) あちらの介護福祉士割合は訪問介護だけで、実働の分の割合（常勤換算ではない）
 *   (b) あちらは資格を今持っているかだけで、取得日を見ない
 *   (c) あちらの常勤換算（標準様式1）は常勤・専従を実人数で1人と数える。こちらは参考様式5 に合わせ、全員を時間で換算し、月の合計で1回だけ切り捨てる
 *   (d) あちらの材料はシフト。こちらは勤怠の締めた月
 *   そろえた所: 1人の上限は常勤の時間・小数第2位以下は切り捨て・常勤の週の時間
 *
 * 試験: check/unit/svc_kyoka_calc_test.js
 */
(function (root) {
  'use strict';
  var TIERS = [{ code: '1', pct: 70 }, { code: '2', pct: 50 }, { code: '3', pct: 40 }];
  var TIERS_PLAN = 'taisei-kyoka';   /* 線を直す時期を持つ、kaitei-plan.js の項目の id */
  var TIER_NAME = { '1': '加算（1）', '2': '加算（2）', '3': '加算（3）' };
  var LINES = TIERS.map(function (t) { return t.pct; }), LOWEST = TIERS[TIERS.length - 1];
  var DEF = { weekHours: 40, nearPt: 5, monitorMonths: 3, readMonths: 12, staleMonths: 2 };   /* weekHours は staff-actual-calc.js の値が無い時だけ使う・staleMonths は直近と言ってよい月の古さ */
  var MIN_MONTHS = 6;          /* 前年度の実績がこれに満たない時は、届出の月の前3か月で数える */
  var DUE_DAYS = 45;           /* メニューの札の控えを出してよい日数（仮置き） */
  /* 手で入れた月の出どころ（決まった語だけ。自由な文を持たせない＝氏名が残らない） */
  var HAND_SRC = [{ code: 'plus', name: '勤怠管理Plusの書き出し' }, { code: 'freee', name: 'freee人事労務の書き出し' }, { code: 'shift', name: '勤務表（シフト）' },
    { code: 'form', name: '勤務形態一覧表の控え' }, { code: 'other', name: 'そのほかの記録' }];
  var YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
  function pos(v) { return Math.max(0, num(v)); }
  function str(v) { return v === null || v === undefined ? '' : String(v); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function floor1(x) { return Math.floor(x * 10 + 1e-9) / 10; }
  /* 小数第1位までの数を10倍の整数で持つ（線ちょうど・5ポイントちょうどの判定を小数の誤差で動かさない） */
  function tenths(x) { return Math.round(num(x) * 10); }
  function pct10(num10, den10) { return den10 > 0 ? Math.floor(num10 * 1000 / den10) : null; }
  function back(t) { return t === null ? null : t / 10; }

  /* YYYY-MM-DD の通し番号。実在しない日・形の違う文字は null */
  function dayNo(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
    if (!m) return null;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]), d = new Date(t);
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? Math.round(t / 86400000) : null;
  }
  function monthEnd(ym) { return ym + '-' + pad2(new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()); }

  /* その月に介護福祉士と数えるか。'yes' 数える・'no' 数えない・'unknown' 資格の印はあるが取得日が無い・読めない */
  function qualAt(quals, ym) {
    var list = (Array.isArray(quals) ? quals : []).filter(function (q) { return q && q.code === 'cw'; });
    if (!list.length) return 'no';
    /* 行が2つ以上ある時は、読める取得日のいちばん早い物 */
    var got = list.reduce(function (a, q) { var n = dayNo(q.acquiredOn); return n === null || (a !== null && a <= n) ? a : n; }, null);
    if (got === null || !YM_RE.test(str(ym))) return 'unknown';
    return got < dayNo(ym + '-01') ? 'yes' : 'no';      /* 前の月の末日まで＝その月の1日より前 */
  }

  /* 職種の自由文から、介護職員か・ほかの職種を兼ねているか */
  /* 「介護福祉士」は資格の名前なので取り除いてから読む（生活相談員（介護福祉士）を介護職員にしない）。働き方と役の語は職種に数えない */
  var NOT_JOB = ['常勤', '非常勤', 'パート', 'リーダー', '主任', '正社員', '兼務'];
  function careRole(jobTitle) {
    var raw = str(jobTitle).split(/(?:兼務|[・／\/、，,＆&＋+\s兼（）()])+/).filter(function (w) { return w && NOT_JOB.indexOf(w) < 0; });
    /* 職種の欄が「介護福祉士」だけの方は介護職員に数える（本人指示 2026-12-31）。ほかの職種に添えた「介護福祉士」は資格の名前として根拠にしない */
    var words = raw.map(function (w) { return w.split('介護福祉士').join(''); }).filter(function (w) { return w && NOT_JOB.indexOf(w) < 0; });
    if (raw.length && !words.length && raw.some(function (w) { return w.indexOf('介護福祉士') >= 0; })) return { care: true, multi: false };
    var care = words.filter(function (w) { return w.indexOf('介護') >= 0 && !/介護支援専門員|ケアマネ|事務|タクシー|保険/.test(w); });
    return { care: care.length > 0, multi: care.length > 0 && words.length > care.length };
  }

  /* 1か月の値 */
  function monthOf(o) {
    var week = num(o.weekHours) > 0 ? o.weekHours : DEF.weekHours, frame = week * 60 * pos(o.days) / 7;
    var r = { ym: o.ym, den: 0, num: 0, pct: null, denMin: 0, numMin: 0, heads: 0, ids: [], weekHours: week, cwHeads: 0, unknown: 0, unknownIds: [],
      multi: 0, multiIds: [], capped: 0, source: str(o.source), flags: o.flags || {} };
    if (!(frame > 0)) return r;
    (Array.isArray(o.staff) ? o.staff : []).forEach(function (s) {
      var raw = pos(s.careMin) + (s.full ? pos(s.paidMin) : 0), m = Math.min(raw, frame);
      if (!(m > 0)) return;
      r.heads++; r.ids.push(s.id); r.denMin += m;
      if (raw > frame) r.capped++;
      if (s.cw === 'yes') { r.cwHeads++; r.numMin += m; }
      else if (s.cw === 'unknown') { r.unknown++; r.unknownIds.push(s.id); }
      if (s.multi) { r.multi++; r.multiIds.push(s.id); }
    });
    r.den = floor1(r.denMin / frame);
    r.num = Math.min(r.den, floor1(r.numMin / frame));
    r.pct = back(pct10(tenths(r.num), tenths(r.den)));
    return r;
  }

  /* 勤怠の締めた月（StaffActualCalc.normalize の答え）と職員マスタの行から、月の配列（新しい順）
     各月に足す数: skipped 通所の分があるのに介護職員でないので数えなかった人数・orphan 通所の分があるのに職員マスタに行の無い人数・
     noOffice どの事業所の分か分からない勤務がある介護職員の人数（どれも割合に入れていない人・分を黙って捨てないための数） */
  function fromActuals(norm, staffRows, opt) {
    var A = opt && opt.actual;
    if (!A || typeof A.splitMonth !== 'function' || !norm || !Array.isArray(norm.months) || !norm.byMaster) return null;
    var byId = {};
    (Array.isArray(staffRows) ? staffRows : []).forEach(function (s) { if (s && s.id) byId[s.id] = s; });
    return norm.months.map(function (mo) {
      var staff = [], anyImp = false, imported = 0, skippedIds = [], orphan = 0, noOffice = 0;
      Object.keys(norm.byMaster).forEach(function (id) {
        /* 同じ方に結んだ勤怠の行が同じ月に2つある時は、足してから上限を当てる */
        var day = 0, lost = 0, paid = 0, imp = false, any = false;
        norm.byMaster[id].forEach(function (r) {
          if (r.ym !== mo.ym) return;
          var sp = A.splitMonth(r);
          any = true; day += pos(sp.day); lost += pos(sp['']); paid += pos(r.paidMin);
          if (r.imported) imp = true;
        });
        if (!any) return;
        var s = byId[id];
        if (!s) { if (day > 0) orphan++; return; }
        var role = careRole(s.jobTitle), full = s.workStyle === 'full_ded' || s.workStyle === 'full_con';
        if (!role.care) { if (day > 0) skippedIds.push(id); return; }
        var add = full && s.primarySite === 'day' ? paid : 0;
        if (imp) { anyImp = true; if (day + add > 0) imported++; }      /* 人数は、その月に通所で数えた方だけ */
        if (lost >= 1) noOffice++;
        staff.push({ id: id, careMin: day, full: full, paidMin: add,
          cw: qualAt(s.qualsJson, mo.ym), multi: role.multi });
      });
      var flags = {};
      if (anyImp) { flags.noSplit = true; flags.importedHeads = imported; }
      if (mo.from !== mo.ym + '-01' || mo.to !== monthEnd(mo.ym)) flags.period = true;
      flags.from = mo.from; flags.to = mo.to;
      var r = monthOf({ ym: mo.ym, days: mo.days, source: 'kintai', flags: flags, staff: staff, weekHours: A.DEF && A.DEF.weekHours });
      r.skipped = skippedIds.length; r.skippedIds = skippedIds; r.orphan = orphan; r.noOffice = noOffice;
      return r;
    });
  }

  function tierOf(p10) {
    if (p10 === null) return null;
    for (var i = 0; i < TIERS.length; i++) if (p10 >= TIERS[i].pct * 10) return TIERS[i];
    return null;
  }
  function maxOf(list, k) { return list.reduce(function (a, m) { return Math.max(a, num(m[k])); }, 0); }

  /* ── 手で入れた月 ── */
  function handSrcName(code) { var g = HAND_SRC.filter(function (x) { return x.code === code; })[0]; return g ? g.name : ''; }
  function tenthOk(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v < 1000 && Math.abs(v * 10 - Math.round(v * 10)) < 1e-6; }
  /* 控えの中身を確かめ直す。形の違う月は捨てる。{ 'YYYY-MM': { den, num, src } } */
  function handNorm(o) {
    var out = {};
    if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
    Object.keys(o).forEach(function (ym) {
      var v = o[ym];
      if (!YM_RE.test(ym) || !v || !tenthOk(v.den) || !tenthOk(v.num) || !(v.den > 0) || v.num > v.den || !handSrcName(v.src)) return;
      out[ym] = { den: tenths(v.den) / 10, num: tenths(v.num) / 10, src: v.src };
    });
    return out;
  }
  /* 欄の文字を確かめる。{ v } ／ { empty } ／ { wait: 文 } ／ { err: 文 } */
  function handCheck(sd, sn, src, bad) {
    sd = str(sd).trim(); sn = str(sn).trim(); src = str(src);
    function ng(x) { return x !== '' && !/^\d{1,3}(\.\d)?$/.test(x); }
    if (bad || ng(sd) || ng(sn)) return { err: '常勤換算は、小数第1位までの数字で入れてください（第2位以下は切り捨て）' };
    if (!sd && !sn) return { empty: true };
    if (sd && !(+sd > 0)) return { err: '介護職員の常勤換算は、0より大きい数字で入れてください' };
    if (sd && sn && +sn > +sd) return { err: '介護福祉士の数字が、介護職員の数字より大きくなっています' };
    if (!sd || !sn || !handSrcName(src)) return { wait: '2つの数字と出どころがそろうと残します（まだ残していません）' };
    return { v: { den: +sd, num: +sn, src: src } };
  }
  /* 手で入れられる月か: 年度の11か月のうち、終わった月で、締めた月が無い・介護職員が0・事業所の内訳が無い・もう手で入れてある、のどれか */
  function handSlots(fis, today) {
    if (dayNo(today) === null) return [];
    return fis.slots.filter(function (m) { return m.ym < today.slice(0, 7) && (m.missing || m.source === 'hand' || !(m.den > 0) || !!(m.flags && m.flags.noSplit)); }).map(function (m) { return m.ym; });
  }

  /* 年度（4月の属する西暦）の 4月〜翌2月の11か月。hand は手で入れた月（handNorm の形・あれば締めた月より先に使う） */
  function fiscal(months, fy, hand) {
    var by = {}, man = handNorm(hand), slots = [], i, ym, all = (Array.isArray(months) ? months : []).filter(function (m) { return m && m.ym; });
    all.forEach(function (m) { by[m.ym] = m; });
    /* 受け口が返す上限まで届いた時だけ、いちばん古い月より前は「締めていない」か「読めていない」か分からない */
    var oldest = all.length >= DEF.readMonths ? Object.keys(by).sort()[0] : '';
    for (i = 0; i < 11; i++) {
      ym = i < 9 ? fy + '-' + pad2(i + 4) : (fy + 1) + '-' + pad2(i - 8);
      var hv = man[ym];
      slots.push(hv ? { ym: ym, den: hv.den, num: hv.num, pct: back(pct10(tenths(hv.num), tenths(hv.den))), source: 'hand', hand: hv.src, over: !!by[ym], flags: {} }
        : by[ym] || { ym: ym, missing: true, out: ym < oldest });
    }
    /* 介護職員の常勤換算が0の月は、割合が無いので「ある月」に数えない */
    var have = slots.filter(function (s) { return !s.missing && s.den > 0; }), n = have.length, d = 0, u = 0;
    have.forEach(function (m) { d += tenths(m.den); u += tenths(m.num); });
    var total = pct10(u, d), t = tierOf(total);
    var mean = n ? Math.floor(have.reduce(function (a, m) { return a + tenths(m.pct); }, 0) / n) : null;
    return { fy: fy, slots: slots, n: n, hands: slots.filter(function (s) { return s.source === 'hand'; }).map(function (s) { return s.ym; }), empty: slots.filter(function (s) { return !s.missing && !(s.den > 0); }).length, complete: n === slots.length, short: n < MIN_MONTHS,
      sumDen: d / 10, sumNum: u / 10, avgDen: n ? Math.floor(d / n) / 10 : 0, avgNum: n ? Math.floor(u / n) / 10 : 0,
      pctForm: back(pct10(n ? Math.floor(u / n) : 0, n ? Math.floor(d / n) : 0)), pctTotal: back(total), pctMean: back(mean), unknownMax: maxOf(have, 'unknown'), tierTotal: t ? t.code : '' };
  }

  function monthNo(ym) { return +ym.slice(0, 4) * 12 + +ym.slice(5, 7); }
  /* 直近の続いた3か月の割合と、いちばん近い線までの差。side: 'over' 線の上（ちょうどを含む）・'under' 線の下。
     続いていない・いちばん新しい月が今日の月から2か月より前（か先）の時は ok:false */
  function monitor(months, today) {
    var closed = (Array.isArray(months) ? months : []).filter(function (m) { return m && !m.missing; })
      .sort(function (a, b) { return a.ym < b.ym ? 1 : a.ym > b.ym ? -1 : 0; });
    function has(m) { return m.pct !== null && m.pct !== undefined; }
    var list = closed.filter(has).slice(0, DEF.monitorMonths);
    var res = { ok: false, pct: null, line: null, gap: null, side: '', near: false, yms: list.map(function (m) { return m.ym; }) };
    if (list.length < DEF.monitorMonths || !has(closed[0]) || dayNo(today) === null) return res;   /* いちばん新しい締めた月の介護職員が0なら、前の3か月で代えない */
    var top = monthNo(list[0].ym), age = monthNo(today) - top;
    if (age < 0 || age > DEF.staleMonths || list.some(function (m, i) { return monthNo(m.ym) !== top - i; })) return res;
    var d = 0, u = 0;
    list.forEach(function (m) { d += tenths(m.den); u += tenths(m.num); });
    var p = pct10(u, d), got, line, dist;
    if (p === null) return res;
    function far(l) { return Math.abs(p - l * 10); }
    got = tierOf(p);
    line = LINES.reduce(function (a, l) { return a === null || far(l) < far(a) || (far(l) === far(a) && p >= l * 10) ? l : a; }, null);
    dist = far(line);
    res.near = !got || dist <= DEF.nearPt * 10;           /* どの線にも届かない時はいつも知らせる */
    if (!res.near) { line = got.pct; dist = far(line); }  /* 近い線が無い時は、届いている線からの差 */
    res.ok = true; res.pct = back(p); res.line = line; res.gap = dist / 10; res.side = p >= line * 10 ? 'over' : 'under';
    return res;
  }

  /* 今日の時点の前年度（1〜3月は西暦−2・4〜12月は西暦−1）。日付でなければ null */
  function fyDefault(today) {
    if (dayNo(today) === null) return null;
    return +today.slice(0, 4) - (+today.slice(5, 7) <= 3 ? 2 : 1);
  }
  /* 出す年度の既定: 前年度と今年度のうち、割合を数えられた月が多い方（同じ数なら前年度） */
  function fyPick(months, today, hand) {
    var fy = fyDefault(today);
    return fy === null ? null : fiscal(months, fy + 1, hand).n > fiscal(months, fy, hand).n ? fy + 1 : fy;
  }
  function fyLabel(fy) {
    var r = fy - 2018;
    return '令和' + (r === 1 ? '元' : r) + '年度（' + fy + '年4月〜' + (fy + 1) + '年2月）';
  }

  function lineText(line, gap, side, near) {
    if (+gap === 0) return line + '%の線ちょうど';
    return line + '%の線を' + (side === 'under' ? gap + 'ポイント下回っています' : near ? '上回るのは' + gap + 'ポイントだけ' : gap + 'ポイント上回っています');
  }
  /* メニューの札の控え（数だけ。氏名も id も入れない） */
  function menuDue(mon, today) {
    if (!mon || mon.ok !== true || typeof mon.pct !== 'number' || dayNo(today) === null) return null;
    return { v: 2, stf: true, day: today, pct: mon.pct, line: mon.line, gap: mon.gap, side: mon.side, near: mon.near === true };
  }
  /* 控えから札の文。index.html の dueText の stf の枝と同じ文（メニューは計算の部品を読まない・同じである事は menu_due_badge_test.js が確かめる） */
  function badgeText(d, today) {
    if (!d || typeof d !== 'object' || d.v !== 2 || d.stf !== true || d.near !== true) return '';
    var a = dayNo(d.day), b = dayNo(today);
    if (a === null || b === null || a > b || b - a > DUE_DAYS) return '';
    if (typeof d.line !== 'number' || Math.floor(d.line) !== d.line || d.line < 1 || d.line > 99 || (d.side !== 'over' && d.side !== 'under') || typeof d.gap !== 'number' || !(d.gap >= 0 && d.gap <= 100)) return '';
    return '介護福祉士の割合 ' + lineText(d.line, d.gap, d.side, true);
  }

  /* ── 画面と紙に出す文（氏名・id なし） ── */
  function f1(x) { return x === null || x === undefined ? '—' : x.toFixed(1); }
  function md(s) { return +s.slice(5, 7) + '/' + +s.slice(8, 10); }
  function ymJa(ym) { return ym.slice(0, 4) + '年' + +ym.slice(5, 7) + '月'; }
  /* 続いた月は「2025年4月〜11月」のようにまとめる（年をまたぐ時は年も書く） */
  function spanJa(yms) {
    var out = [], i = 0, j;
    for (; i < yms.length; i = j + 1) {
      for (j = i; j + 1 < yms.length && monthNo(yms[j]) + 1 === monthNo(yms[j + 1]); j++) { /* 続く所まで進む */ }
      out.push(ymJa(yms[i]) + (j > i ? '〜' + (yms[j].slice(0, 4) === yms[i].slice(0, 4) ? +yms[j].slice(5, 7) + '月' : ymJa(yms[j])) : ''));
    }
    return out.join('・');
  }
  function tierText(p) { var t = tierOf(p === null ? null : tenths(p)); return t ? t.pct + '%以上＝' + TIER_NAME[t.code] + 'の線に届いています' : LOWEST.pct + '%＝' + TIER_NAME[LOWEST.code] + 'の線に届いていません'; }
  function sourceText(m) {
    if (m.source === 'hand') return '★手で入れた月（' + handSrcName(m.hand) + '）';
    if (m.missing) return m.out ? '読める範囲の外' : '無い';
    var f = m.flags || {}, out = ['勤怠の締めた月' + (f.from && f.to ? '（' + md(f.from) + '〜' + md(f.to) + '）' : '')];
    if (f.period) out.push('暦月でない');
    if (f.noSplit) out.push('事業所の内訳なし' + (f.importedHeads ? ' ' + f.importedHeads + '人' : ''));
    return out.join('・');
  }
  var HEAD = ['月', '介護職員（常勤換算）', 'うち介護福祉士（常勤換算）', '割合（%）', '数えた人数', '取得日が未確認', '職種を兼ねる方', '材料'];

  /* 返す配列の1件: {kind:'head'|'row'|'sum'|'avg', cells:[8つの文字]} か {kind:'warn'|'line'|'note', text}（kind:'row' の材料の無い月は missing:true） */
  function sheetRows(fis, mon) {
    var out = [{ kind: 'head', cells: HEAD.slice() }], have = fis.slots.filter(function (m) { return !m.missing; });
    function add(kind, text) { out.push({ kind: kind, text: text }); }
    fis.slots.forEach(function (m) {
      out.push(m.missing ? { kind: 'row', missing: true, cells: [ymJa(m.ym), '—', '—', '—', '—', '—', '—', sourceText(m)] }
        : m.source === 'hand' ? { kind: 'row', hand: true, cells: [ymJa(m.ym), f1(m.den), f1(m.num), f1(m.pct), '—', '—', '—', sourceText(m)] }
        : { kind: 'row', cells: [ymJa(m.ym), f1(m.den), f1(m.num), f1(m.pct), String(m.heads), String(m.unknown), String(m.multi), sourceText(m)] });
    });
    out.push({ kind: 'sum', cells: ['合計', fis.n ? f1(fis.sumDen) : '—', fis.n ? f1(fis.sumNum) : '—', '', '', '', '', fis.n + 'か月分'] });
    out.push({ kind: 'avg', cells: ['1月あたりの平均', fis.n ? f1(fis.avgDen) : '—', fis.n ? f1(fis.avgNum) : '—', '', '', '', '', ''] });

    var care = fis.unknownMax > 0 || have.some(function (m) { return m.flags && Object.keys(m.flags).some(function (k) { return m.flags[k]; }); });
    if (fis.complete) add('copy', '届出へ写す値（11か月の平均）：介護職員 ' + f1(fis.avgDen) + '人・うち介護福祉士 ' + f1(fis.avgNum) + '人・割合 ' + f1(fis.pctForm) + '%（常勤換算）' + (care ? '。下の注意を確かめてから写してください' : ''));
    if (fis.hands.length) add('warn', '手で入れた月が' + fis.hands.length + 'か月あります（' + spanJa(fis.hands) + '）。元の記録と一緒に残してください。');
    var over = fis.slots.filter(function (m) { return m.over; });
    if (over.length) add('warn', '勤怠の締めた月もある月に、手で入れた数字を使っています（' + spanJa(over.map(function (m) { return m.ym; })) + '）。');
    if (!fis.complete) add('warn', fis.slots.length + 'か月のうち' + fis.n + 'か月分だけの値です。届出には使えません。');
    if (fis.short) add('warn', '前年度の実績が6か月に満たない時は、届出の月の前3か月で数えます（新しく始めた事業所などの決まりです。ここに勤怠の締めた月が無いだけの時は、無い月を手で入れてください）。');
    if (fis.empty) add('warn', '介護職員を1人も数えられない月があります（' + fis.empty + 'か月）。その月は合計と平均に入れていません。');
    if (fis.unknownMax > 0) add('warn', '介護福祉士の取得日が入っていない方がいます（多い月で' + fis.unknownMax + '人）。介護福祉士の数に入れていないので、割合は低めに出ています。');
    if (have.some(function (m) { return m.flags && m.flags.noSplit; })) add('warn', '「事業所の内訳なし」の月は、freee から取り込んだ勤怠です。働いた時間が全部、主の事業所に入っているので、兼務の方の通所の時間は正しく分かれていません。');

    if (fis.pctTotal !== null) {
      var ways = [fis.pctForm, fis.pctTotal, fis.pctMean].map(function (p) { var w = tierOf(p === null ? null : tenths(p)); return w ? w.code : ''; });
      if (fis.complete && (ways[1] !== ways[0] || ways[2] !== ways[0])) add('warn', '割合の出し方で、加算の線をまたぎます。どの出し方で届け出るかを、写す前に市に確かめてください。');
      add('line', '届出の出し方（切り捨てた平均どうしの比）：' + f1(fis.pctForm) + '%（' + tierText(fis.pctForm) + '）');
      add('line', '参考：合計どうしの比 ' + f1(fis.pctTotal) + '%・月ごとの割合の平均 ' + f1(fis.pctMean) + '%');
    }
    if (mon && mon.ok) {
      add(mon.near ? 'warn' : 'line', '直近' + mon.yms.length + 'か月（' + ymJa(mon.yms[mon.yms.length - 1]) + '〜' + ymJa(mon.yms[0]) + '）の割合：' + f1(mon.pct) + '%。' +
        lineText(mon.line, f1(mon.gap), mon.side, mon.near) + (mon.near && mon.side === 'over' ? 'です。' : '。'));
    } else add('line', '直近の続いた' + DEF.monitorMonths + 'か月がそろっていません。');

    var multi = maxOf(have, 'multi'), skipped = maxOf(have, 'skipped'), orphan = maxOf(have, 'orphan'), lost = maxOf(have, 'noOffice');
    if (multi) add('note', '職種を兼ねる方（多い月で' + multi + '人）は、通所の時間を全部、介護職員として数えています（仮の数え方）。');
    if (skipped) add('note', '通所で働いていても、職員マスタの職種が介護職員でない方（多い月で' + skipped + '人）は数えていません。');
    if (orphan) add('note', '通所の勤怠があるのに職員マスタに見つからない方（多い月で' + orphan + '人）は数えていません。');
    if (lost) add('note', 'どの事業所の勤務か分からない時間がある介護職員（多い月で' + lost + '人）は、その時間を数えていません。');
    if (have.some(function (m) { return m.flags && m.flags.period; })) add('note', '「暦月でない」の月は、勤怠の締めの期間のまま数えています。届出の様式は暦の月（1日〜末日）で数えます。');
    if (fis.slots.some(function (m) { return m.out; })) add('note', '「読める範囲の外」の月は、締めていてもここでは読めません（読めるのは新しい方から' + DEF.readMonths + 'か月）。');
    notes(maxOf(have, 'weekHours')).forEach(function (s) { add('note', s); });
    return out;
  }
  function notes(week) { return [
    '区分の線は、' + TIERS.map(function (t) { return TIER_NAME[t.code] + t.pct + '%以上'; }).join('・') + 'です（様式ではローマ数字の1・2・3）。勤続年数の要件は、ここでは数えていません。',
    '割合は、前年度の4月〜2月（3月を除く11か月）の常勤換算の平均で見ます。介護福祉士は、各月の前の月の末日までに資格を取った方だけです。',
    '常勤換算は、1人ずつの働いた時間（常勤の時間が上限）を足し、常勤の時間で割って、小数第2位以下を切り捨てます。常勤の時間は週' + (num(week) > 0 ? week : DEF.weekHours) + '時間（仮）です。有休は、常勤の方の分だけ勤務に入れます。',
    '常勤で主の事業所が通所の方の有休は、全部を通所に入れています（仮の数え方）。',
    '勤怠で職員マスタと結んでいない方は、ここには出ません。勤怠管理の名簿で確かめてください。',
    '職種・勤務形態・主の事業所は、職員マスタの今の値で数えています。途中で変わった方は、その月の値と違うことがあります。',
    '届出の割合は、市の参考計算書（別紙7-2）と同じ出し方です。割合の端数の扱い（ここでは小数第1位までで切り捨て）は、市に確かめてください。',
    '過去シフト分析の介護福祉士割合とは数え方が違います（あちらは訪問介護だけ・シフトの時間の割合・取得日を見ません）。'
  ]; }

  var api = { TIERS: TIERS, TIERS_PLAN: TIERS_PLAN, HAND_SRC: HAND_SRC, handNorm: handNorm, handCheck: handCheck, handSlots: handSlots, DEF: DEF, floor1: floor1, qualAt: qualAt, careRole: careRole, monthOf: monthOf, fromActuals: fromActuals, fiscal: fiscal,
    monitor: monitor, fyDefault: fyDefault, fyPick: fyPick, fyLabel: fyLabel, menuDue: menuDue, badgeText: badgeText, sheetRows: sheetRows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SvcKyokaCalc = api;
})(typeof window !== 'undefined' ? window : this);
