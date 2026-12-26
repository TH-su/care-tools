/* month-bill-calc.js — 入居者マスタ「💴 収支の見通し」の中の「月の請求の下書き」の純関数（2026-12-26 新設・本人指示「提案書の残り（未着手）から進めて」2026-12-26）
 *
 * 施設の利用料・自費サービス・トロミ代・消耗品を、入居者ごとに1枚の下書きにまとめ、前の月の請求と比べて「増えた・減った・消えた・新しい」項目を出す。
 * 画面・通信・端末の控えには触らない。数え方は今ある部品のまま使い、ここで作り直さない:
 *   施設の利用料（前払い・日割り・入院の差し引き）＝ revenue-calc.js、自費サービスとトロミ代 ＝ res-svc-calc.js、消耗品の明細 ＝ supplies-calc.js の billRows、入金の状態 ＝ sup-pay-calc.js
 * 「M月の請求」に入れる物（月の置き方は仮置き）:
 *   ・施設の利用料: 翌月分。M月に入居した方は、M月の日割りと翌月分を一緒に
 *   ・入院で止まった食費・光熱費: 前の月（M−1）に入院した日の分を差し引く
 *   ・自費サービス・トロミ代・消耗品: 前の月（M−1）に使った分。パックは1日でも居れば1か月分、自費支援とトロミ代は居ない日と入院の日を引く（収支の見通しと同じ）
 * 読めていない物は 0円と数えない（missing に入れ、画面が「入っていません」と出す）。
 * 前の月の請求も、今の記録から同じ数え方で作り直した額（実際に出した請求書の額ではない）。
 * 試験は check/unit/month_bill_calc_test.js。 */
(function (root) {
  'use strict';
  var SVC = [['ex', '排泄ケアパック'], ['me', '食事サポートパック'], ['ti', '定時支援パック'], ['mi', '自費支援'], ['to', 'トロミ代']];

  function mon(ym) { return (+ym.slice(5, 7)) + '月'; }
  function md(ymd) { return (+ymd.slice(5, 7)) + '/' + (+ymd.slice(8, 10)); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* 請求の月 M に関わる月 */
  function monthsOf(ym, R) { return { ym: ym, next: R.addMonths(ym, 1), use: R.addMonths(ym, -1), prev: R.addMonths(ym, -1), prevUse: R.addMonths(ym, -2) }; }

  /* 消耗品の明細を、人ごと・品目ごとに合わせる。共用（入居者の無い行）は数だけ */
  function supBy(rows, ym) {
    var o = { by: {}, shared: 0, noAmount: 0 };
    (rows || []).forEach(function (r) {
      if (!r || String(r.date).slice(0, 7) !== ym) return;
      if (!r.residentId) { o.shared++; return; }
      var p = own(o.by, r.residentId) ? o.by[r.residentId] : (o.by[r.residentId] = {}), k = String(r.itemId || '');
      var x = own(p, k) ? p[k] : (p[k] = { name: r.itemName || '名前の無い品目', yen: 0, n: 0, bad: 0 });
      x.n++;
      if (typeof r.amount === 'number' && isFinite(r.amount)) x.yen += r.amount; else { x.bad++; o.noAmount++; }
    });
    return o;
  }

  /* 自費サービスの1か月分。パックは1日でも居れば1か月分、自費支援とトロミ代は居ない日と入院の日を日割りで引く（収支の見通し＝revenue-calc.js の selfPay と同じ・合計も1円まで一致させる） */
  function selfOf(t, u) {
    var here = u.stay - u.absent;
    if (here <= 0) return { ex: 0, me: 0, ti: 0, mi: 0, to: 0 };
    var by = Math.round((t.mi + t.to) * here / u.md), mi = Math.min(by, Math.round(t.mi * here / u.md));
    if (!t.to) mi = by;
    return { ex: t.ex, me: t.me, ti: t.ti, mi: mi, to: by - mi };
  }

  /* 1回の請求（bill 月）の、1人分の行。fac(ym) はその月の収支の行 */
  function linesOf(bill, x, fac, svc, sup, d) {
    var R = d.R, use = R.addMonths(bill, -1), next = R.addMonths(bill, 1), L = [];
    function add(key, group, label, detail, yen) { L.push({ key: key, group: group, label: label, detail: detail, yen: yen }); }
    var c = fac(bill), n = fac(next), u = fac(use), after = fac(R.addMonths(next, 1));
    /* その月の利用料（入院の差し引きの前）＝ 差し引いた後の額 ＋ 翌月に差し引く額 */
    function full(row, nx) { return row ? row.facilityAccrual + (nx ? nx.facilityLostAbsent : 0) : 0; }
    function part(row) { return row.stay < row.md ? '日割り ' + row.stay + '日／' + row.md + '日' : '1か月分'; }
    if (c && c.admitHere && full(c, n)) add('fac0', 'fac', '施設の利用料 ' + mon(bill) + '分', part(c), full(c, n));
    if (n && !n.admitHere && full(n, after)) add('fac', 'fac', '施設の利用料 ' + mon(next) + '分', part(n), full(n, after));
    if (c && c.facilityLostAbsent) add('off', 'off', '入院で止まった食費・光熱費', mon(use) + 'の入院 ' + c.facilityAbsentDays + '日分', -c.facilityLostAbsent);
    if (svc && u && u.stay) {
      var s = d.V.at(svc.rows[x.key], use), t = s && d.V.using(s) ? d.V.monthTotal(s, d.V.at(svc.rates, use)) : null;
      if (t) {
        var y = selfOf(t, u), here = u.stay - u.absent, days = here < u.md ? '日割り ' + here + '日／' + u.md + '日' : '';
        SVC.forEach(function (k) { var dd = k[0] === 'mi' || k[0] === 'to'; if (y[k[0]]) add('svc-' + k[0], 'svc', k[1] + ' ' + mon(use) + '分', (k[0] === 'mi' ? '1か月 ' + s.mi + '分' : dd && days ? '' : '1か月分') + (dd && days ? (k[0] === 'mi' ? '・' : '') + days : ''), y[k[0]]); });
      }
      else if (s && d.V.using(s)) L.noRate = true;
    }
    if (sup && own(sup.by, x.key)) Object.keys(sup.by[x.key]).forEach(function (k) {
      var it = sup.by[x.key][k];
      add('sup-' + k, 'sup', it.name + ' ' + mon(use) + '分', it.n + '回' + (it.bad ? '（うち' + it.bad + '回は金額なし）' : ''), it.yen);
    });
    return L;
  }
  function sum(L, g) { return L.reduce(function (n, l) { return n + (!g || l.group === g ? l.yen : 0); }, 0); }

  /* 前の月の請求との違い（項目ごと）。利用料は「当月の日割り＋翌月分」を1つの項目として比べる */
  function diffOf(cur, prev) {
    function pack(L) { var o = {}, keys = []; L.forEach(function (l) { var k = l.group === 'fac' ? 'fac' : l.key; if (!own(o, k)) { o[k] = { yen: 0, label: k === 'fac' ? '施設の利用料' : l.label.replace(/ \d+月分$/, ''), group: l.group }; keys.push(k); } o[k].yen += l.yen; }); return { o: o, keys: keys }; }
    var a = pack(prev), b = pack(cur), out = [];
    a.keys.concat(b.keys.filter(function (k) { return !own(a.o, k); })).forEach(function (k) {
      var p = own(a.o, k) ? a.o[k] : null, c = own(b.o, k) ? b.o[k] : null;
      if (p && c && p.yen === c.yen) return;
      out.push({ kind: !p ? 'new' : !c ? 'gone' : c.yen > p.yen ? 'up' : 'down', group: (c || p).group, label: (c || p).label, prev: p ? p.yen : null, cur: c ? c.yen : null });
    });
    return out;
  }

  /* 本体
     o: { ym, today, residents:[{key,name,careLevel,admit,leave,absences,welfare,planned}], names:{番号:氏名}, fees, stop, welfareFee: 生活保護の方の月額（無ければ null＝ほかの方と同じ表で数えて知らせる）,
          noLeave: 退去の印だけで退去日の無い方 [{key,name}]（日割りが分からないので計算には入れず、使った記録がある時だけ知らせる）,
          svc: {rates:[…], rows:[{rid,…}]} か null, sup: {items, prices, closed:[…], moves:[…]} か null, pay: SupPayCalc.normList の答え か null }
     d: { R: RevenueCalc, V: ResSvcCalc, P: SuppliesCalc, Y: SupPayCalc } */
  function build(o, d) {
    var R = d.R, m = monthsOf(o.ym, R);
    var cp = R.compute({ residents: o.residents, start: m.prevUse, months: 5, fees: o.fees, absentStop: o.stop, welfareFee: o.welfareFee });
    var wfee = R.normWelfare(o.welfareFee);
    if (!cp.ok) return null;
    var fx = {};
    cp.months.forEach(function (M) { fx[M.ym] = {}; M.rows.forEach(function (r) { fx[M.ym][r.key] = r; }); });
    var svc = null;
    if (o.svc) { svc = { rates: o.svc.rates, rows: {} }; o.svc.rows.forEach(function (r) { if (r && r.rid != null) (own(svc.rows, r.rid) ? svc.rows[r.rid] : (svc.rows[r.rid] = [])).push(r); }); }
    var all = o.sup ? d.P.billRows({ moves: o.sup.moves, items: o.sup.items, prices: o.sup.prices, roster: [] }) : null;
    var supC = all ? supBy(all, m.use) : null, supP = all ? supBy(all, m.prevUse) : null;
    var inv = {}, handed = {};
    if (o.pay) o.pay.invoices.forEach(function (v) { handed[v.ym] = (handed[v.ym] || 0) + 1; (own(inv, v.rid) ? inv[v.rid] : (inv[v.rid] = {}))[v.ym] = v; });

    var people = o.residents.slice(), seen = {};
    people.forEach(function (x) { seen[x.key] = 1; });
    /* 収支の対象に居ない方（退去から長くたった方など）に消耗品の記録がある時も、落とさずに出す */
    [supC, supP].forEach(function (s) { if (s) Object.keys(s.by).forEach(function (k) { if (!seen[k]) { seen[k] = 1; people.push({ key: k, name: own(o.names || {}, k) ? o.names[k] : '', stray: true }); } }); });
    if (svc) (o.noLeave || []).forEach(function (x) { if (!seen[x.key] && d.V.using(d.V.at(svc.rows[x.key], m.use))) { seen[x.key] = 1; people.push({ key: x.key, name: x.name, noLeave: true }); } });
    /* 入金の記録（確かめた日・予定日）を1件も使っていない施設で、全員を「入金がまだ」と言わない */
    var payUsed = !!o.pay && o.pay.invoices.some(function (v) { return v.pay && (v.pay.paid || v.pay.due); });
    if (payUsed) Object.keys(inv).forEach(function (k) {   /* 退去した方の未入金も落とさない */
      if (seen[k] || !Object.keys(inv[k]).some(function (y) { return y < m.use && d.Y.status(inv[k][y], o.today) !== 'paid'; })) return;
      seen[k] = 1; people.push({ key: k, name: own(o.names || {}, k) ? o.names[k] : '', stray: true });
    });

    var out = { months: m, rows: [], total: 0, prevTotal: 0, sums: { fac: 0, off: 0, svc: 0, sup: 0 }, gone: 0, gonePeople: 0, check: 0, noRate: false, noLevel: 0, welfareN: 0, noFee: 0, shared: supC ? supC.shared : 0, noAmount: supC ? supC.noAmount : 0,
      open: !!o.sup && o.sup.closed.indexOf(m.use) < 0, payUsed: payUsed, notHandedKnown: !!(o.pay && handed[m.prevUse]) };
    people.forEach(function (x) {
      function fac(ym) { return fx[ym] && own(fx[ym], x.key) ? fx[ym][x.key] : null; }
      var cur = linesOf(o.ym, x, fac, svc, supC, d), prev = linesOf(m.prev, x, fac, svc, supP, d), c = fac(o.ym), u = fac(m.use), n = fac(m.next), notes = [];
      if (cur.noRate) out.noRate = true;
      var lv = R.normLevel(x.careLevel), here = (c && c.stay) || (n && n.stay), wf = x.welfare && wfee, fee = wf ? wf.fee : (lv && o.fees && o.fees[lv] != null ? o.fees[lv] : null);
      if (here && x.welfare) out.welfareN++;
      if (here && !lv && !wf) { out.noLevel++; notes.push('介護度が分からないため、施設の利用料が入っていません'); }
      else if (here && fee == null) { out.noFee++; notes.push('利用料の表に' + lv + 'の額が無いため、施設の利用料が入っていません'); }
      if (here && x.welfare && !wf) notes.push('生活保護の方です。生活保護の方の利用料が登録されていないため、ほかの方と同じ利用料で数えています');
      if (here && !x.admit) notes.push('入居日が入っていません（月の途中の入居なら日割りになっていません）');
      if (x.noLeave) notes.push('退去日が入っていません。自費サービスと入院の差し引きは、下書きに入っていません');
      if (x.active !== false && x.leave && x.leave < o.ym + '-01') notes.push('在籍のまま退去日（' + x.leave.slice(0, 4) + '/' + md(x.leave) + '）が過ぎています。在籍中なら、利用料が入っていません');
      if (c && c.admitHere) notes.push(md(x.admit) + ' 入居' + (c.leaveHere ? '・' + md(x.leave) + ' 退去。居た日数の日割りです' : '。' + mon(o.ym) + '分と' + mon(m.next) + '分を一緒に入れています'));
      if (c && c.leaveHere && !c.admitHere && fee != null) {
        var back = fee - (c.facilityAccrual + (n ? n.facilityLostAbsent : 0));
        if (back > 0) notes.push(md(x.leave) + ' 退去。' + mon(o.ym) + '分を1か月分受け取っている時は、' + R.yen(back) + '円を返す分があります（合計には入れていません）');
      }
      if (n && n.leaveHere) notes.push(md(x.leave) + ' 退去の予定。' + mon(m.next) + '分は退去日までの日割りです');
      if (svc && u && u.stay && u.absent >= u.stay && d.V.using(d.V.at(svc.rows[x.key], m.use))) notes.push(mon(m.use) + 'は居た日がすべて入院のため、自費サービスは入れていません');
      if (u && u.absent && cur.some(function (l) { return /^svc-(ex|me|ti)$/.test(l.key); })) notes.push(mon(m.use) + 'に入院が' + u.absent + '日あります。自費サービスのパックは1か月分のままです');
      if (u && u.admitHere && u.stay < u.md && cur.some(function (l) { return /^svc-(ex|me|ti)$/.test(l.key); })) notes.push(mon(m.use) + 'は途中からの入居です。自費サービスのパックは1か月分のままです');
      if (svc && u && u.stay) { var sv = d.V.at(svc.rows[x.key], m.use); if (sv && sv.to === true && !(sv.ty > 0)) notes.push('トロミ代の月額が入っていません'); }
      if (x.stray) notes.push(x.name ? '今の対象の方ではありませんが、消耗品の記録があります' : '名簿に無い番号の消耗品の記録です');
      var bad = supC && own(supC.by, x.key) ? Object.keys(supC.by[x.key]).reduce(function (s, k) { return s + supC.by[x.key][k].bad; }, 0) : 0;
      if (bad) notes.push('消耗品に金額の分からない記録が' + bad + '回あります');
      /* 消耗品の請求の遅れ（2か月分が重なって引き落とせない、を防ぐ） */
      var late = [];
      if (payUsed && own(inv, x.key)) Object.keys(inv[x.key]).sort().forEach(function (y) {
        if (y >= m.use) return;
        var v = inv[x.key][y], st = d.Y.status(v, o.today), left = Math.max(v.billed - (v.pay && v.pay.paid && v.pay.amount != null ? v.pay.amount : 0), 0);
        if (left) late.push({ ym: y, yen: left, over: st === 'over' });
      });
      if (late.length) notes.push(late.map(function (l) { return mon(l.ym) + '分 ' + R.yen(l.yen) + '円'; }).join('・') + ' の消耗品の入金をまだ確かめていません' + (sum(cur, 'sup') ? '（' + mon(m.use) + '分と重なります）' : '') + (late.some(function (l) { return l.over; }) ? '。予定日を過ぎています' : ''));
      var pv = sum(prev, 'sup');
      if (out.notHandedKnown && pv > 0 && !(own(inv, x.key) && inv[x.key][m.prevUse])) notes.push(mon(m.prevUse) + '分の消耗品 ' + R.yen(pv) + '円の請求書を渡した記録がありません' + (sum(cur, 'sup') ? '（' + mon(m.use) + '分と重なります）' : ''));
      if (!cur.length && !prev.length && !notes.length) return;
      var df = diffOf(cur, prev), left = x.leave || '';
      /* 退去で止まった分は「消えた項目」に数えない（利用料は翌月の前・使った物は使った月の前に退去していれば当たり前に無くなる） */
      var gone = df.filter(function (z) { return z.kind === 'gone' && z.group !== 'off' && !(left && left < (z.group === 'fac' ? m.next : m.use) + '-01'); });
      var row = { key: x.key, name: x.name || '', planned: !!x.planned, lines: cur, prevLines: prev, total: sum(cur), prevTotal: sum(prev), fac: sum(cur, 'fac'), off: sum(cur, 'off'), svc: sum(cur, 'svc'), sup: sum(cur, 'sup'),
        diffs: df, gone: gone, fresh: prev.length && cur.length ? df.filter(function (z) { return z.kind === 'new' && z.group !== 'off'; }) : [],
        left: !!left, status: !prev.length && cur.length ? 'new' : prev.length && !cur.length ? 'gone' : 'both', notes: notes };
      row.check = !!(notes.length || gone.length || (row.status === 'gone' && !left));
      out.rows.push(row);
      out.total += row.total; out.prevTotal += row.prevTotal;
      ['fac', 'off', 'svc', 'sup'].forEach(function (g) { out.sums[g] += row[g]; });
      if (gone.length) { out.gone += gone.length; out.gonePeople++; }
      if (row.check) out.check++;
    });
    out.missing = [!o.svc ? '自費サービス・トロミ代' : '', !o.sup ? '消耗品' : ''].filter(Boolean);
    return out;
  }

  /* 表計算に貼れる形（タブ区切り）。先頭の = + - @ は式と読まれないように引用符を付ける */
  function tsv(b) {
    function c(v) { var s = String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' '); return typeof v !== 'number' && /^[=+\-@]/.test(s) ? "'" + s : s; }
    var no = b.missing, noSvc = no.length && no[0] !== '消耗品', noSup = no.indexOf('消耗品') >= 0;   /* 読めなかった物は 0 と写さない */
    var h = ['氏名', '施設の利用料', '入院の差し引き', '自費サービス', '消耗品', '合計' + (no.length ? '（' + no.join('・') + 'を除く）' : ''), '前の月の合計', '差', '確かめる所'];
    return [h].concat(b.rows.map(function (r) { return [r.name || r.key, r.fac, r.off, noSvc ? '未読' : r.svc, noSup ? '未読' : r.sup, r.total, r.prevTotal, r.total - r.prevTotal, words(r).join('／')]; })).map(function (r) { return r.map(c).join('\t'); }).join('\n');
  }
  /* 確かめる所の文（消えた項目が先） */
  function words(r) {
    var w = [];
    if (r.status === 'gone' && !r.left) w.push('前の月は請求があり、この月は請求がありません');
    if (r.gone.length) w.push('消えた項目：' + r.gone.map(function (z) { return z.label; }).join('、'));
    return w.concat(r.notes);
  }

  var api = { build: build, monthsOf: monthsOf, words: words, tsv: tsv, SVC: SVC };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MonthBillCalc = api;
})(typeof window !== 'undefined' ? window : this);
