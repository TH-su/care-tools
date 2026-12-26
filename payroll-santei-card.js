/* payroll-santei-card.js — 6月に支給した給与を確定した後、「確定後の手続き」に出す「算定基礎届（定時決定）」の札（2026-12-26 本人指示・位置と文は仮置き）
 *
 * ・見つけて知らせるだけ。給与の設定（標準報酬）は書き換えない・届は作らない・外へ送らない。計算・保存・確定の動きは変えない。
 * ・数え方は「定時決定」のタブと同じ部品（payroll-santei.js・7月の随時改定は payroll-zuiji.js）をそのまま呼ぶ。ここに別の決まりを書かない（札とタブの人数を食い違わせないため）。
 *   数え方の設定・人ごとの手直し・控えの CSV・等級の変更はタブだけで行い、札はタブを開くボタンを置く。
 * ・材料は payroll.js がカードを開いた時に読んだ、その年の2〜7月分の給与（読むだけ・メモリだけ）。この部品は通信しない。
 * ・7月からの随時改定に当たる人は、その年の算定基礎届が要らないので分けて出す（日本年金機構「定時決定（算定基礎届）」・2026-12-26 に確かめた）。
 * ・summary は純関数。試験は check/unit/payroll_santei_card_test.js（架空の職員だけ）
 */
(function (root) {
  'use strict';
  var isNode = typeof require !== 'undefined' && typeof window === 'undefined';
  function S() { return isNode ? require('./payroll-santei.js') : root.PayrollSantei; }
  function Z() { return isNode ? require('./payroll-zuiji.js') : root.PayrollZuiji; }
  function arr(v) { return Array.isArray(v) ? v : []; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function yen(v) { return Math.round(Number(v) || 0).toLocaleString('ja-JP'); }
  function ready() { var s = S(), z = Z(); return !!(s && typeof s.compute === 'function' && typeof s.fromItems === 'function' && z && typeof z.judge === 'function'); }

  /* 札を出す年: 支給日が6月の確定した月だけ（4〜6月の支給がそろう月）。ほかの月は null */
  function yearOf(payDate) { return typeof payDate === 'string' && /^\d{4}-06-\d{2}$/.test(payDate) ? +payDate.slice(0, 4) : null; }
  /* 読む月分: タブの定時決定と同じ3〜7月分と、4月に支給する分（翌月払いは3月分）の昇給を見るための前の月分 */
  function months(year) { return ['-02', '-03', '-04', '-05', '-06', '-07'].map(function (m) { return year + m; }); }

  /* boots: payroll_bootstrap の返り値（月分ごと）。opt: { year, siMonth: 'current'|'next' }
     返す: { year, file: [届に書く人], skip: [7月からの随時改定で届が要らない人], out: [入社・退職で届けない人], change: 等級が変わる人数, review: 確かめる人数, runYm: 新しい等級を置く月分 } */
  function summary(boots, opt) {
    var s = S(), y = opt.year, cur = opt.siMonth === 'current' ? 'current' : 'next';
    var src = s.fromItems({ payMonths: s.teijiMonths(y), boots: boots, curYm: y + (cur === 'current' ? '-06' : '-07') });
    var res = s.compute({ mode: 'teiji', year: y, applyYm: y + '-09', people: src.people });
    var z = Z().judge({ boots: boots, opts: { siMonth: cur } }), july = {};
    arr(z.people).forEach(function (p) { if (p.applyYm === y + '-07' && (p.status === 'hit' || p.status === 'done' || (p.status === 'review' && !(p.diffH === 0 && !p.diffP)))) july[p.staff_id] = p.status === 'review' ? 'ask' : 'yes'; });
    var o = { year: y, file: [], skip: [], out: [], change: 0, review: 0, runYm: s.applyRunYm(y + '-09', cur) };
    res.people.forEach(function (p) {
      if (p.status === 'out') {
        if (p.reason !== '健康保険に入っていない') { o.out.push({ name: p.name, why: p.reason }); return; }
        if (!p.pensionOn || !(p.cur && p.cur.pension)) return;
        o.file.push({ name: p.name, state: 'review', why: ['健康保険に入っていませんが、厚生年金に入っています（届が要るか年金事務所に確かめてください）'], avg: null, change: false, cur: p.cur, next: null, diff: null }); o.review++; return;
      }
      if (july[p.staff_id] === 'yes') { o.skip.push({ name: p.name }); return; }
      var why = p.status === 'ok' ? [] : [p.reason].filter(Boolean), ask = p.status === 'review';
      if (july[p.staff_id] === 'ask') { ask = true; why.push('7月からの随時改定に当たるかもしれません（当たる人は算定基礎届が要りません）'); }
      o.file.push({ name: p.name, state: ask ? 'review' : p.status, why: why, avg: p.avg, change: p.change, cur: p.cur, next: p.next, diff: p.diff });
      if (ask) o.review++;
      if (p.change) o.change++;
    });
    var ord = function (x) { return x.state === 'review' ? 0 : x.change ? 1 : 2; };
    o.file = o.file.map(function (x, i) { return { x: x, i: i }; }).sort(function (a, b) { return ord(a.x) - ord(b.x) || a.i - b.i; }).map(function (v) { return v.x; });
    return o;
  }

  /* ── 描く（payroll-list.js が置く）── */
  function ymJa(v) { return v.slice(0, 4) + '年' + (+v.slice(5, 7)) + '月'; }
  function mdJa(d) { return (+d.slice(5, 7)) + '月' + (+d.slice(8, 10)) + '日'; }
  function stdText(x) {
    var a = [['health', '健保'], ['pension', '厚年']].map(function (k) {
      var c = x.cur && x.cur[k[0]], n = x.next && x.next[k[0]]; if (!c && !n) return '';
      var same = c && n && c.std === n.std;
      return '<span>' + k[1] + ' ' + (c ? esc(yen(c.std)) : '—') + (!n ? '' : same ? '（変わらない）' : ' → <b>' + (n ? esc(yen(n.std)) : '—') + '</b>') + '</span>';
    }).filter(Boolean);
    return a.length ? a.join('<br>') : '—';
  }
  function bodyHtml(s, due) {
    if (!s || s.state === 'loading') return '<p class="help" role="status">4〜6月に支給した給与を読んでいます…</p>';
    if (s.state !== 'ok') return '<p class="help">給与の記録を読めませんでした。この札を閉じて開き直すと、もう一度読みます。</p>';
    var r = s.res;
    var h = '<p><b>届に書く人 ' + esc(r.file.length) + '人</b>（うち 等級が変わる ' + esc(r.change) + '人・確かめる ' + esc(r.review) + '人）</p>';
    h += '<p class="help">' + esc(r.year) + '年4・5・6月に支給した給与から数えました。算定基礎届は、7月1日に在籍している人の分を、7月1日から' + (due ? esc(mdJa(due)) : '7月10日') + 'までの間に年金事務所へ出します。新しい標準報酬は' + esc(r.year) + '年9月分からで、' + esc(ymJa(r.runYm)) + '分の給与から引く額が変わります（自動では直しません）。</p>';
    h += '<p><button type="button" class="btn pri" data-tab="santei" data-st-teiji>「定時決定」を開く（届の控え・直す・等級を変える）</button></p>';
    if (r.file.length) h += '<div class="tw"><table><thead><tr><th>氏名</th><th>状態</th><th class="num">報酬の平均</th><th>標準報酬</th></tr></thead><tbody>' + r.file.map(function (x) {
      return '<tr><th scope="row">' + esc(x.name) + '</th><td>' + (x.state === 'review' ? '<span class="tag warn">確かめる</span>' : '') + (x.state === 'review' && !x.change ? '' : x.change ? '<span class="tag ok">等級が変わる</span>' : '<span class="tag">変わらない</span>') + (x.why.length ? '<br><small>' + esc(x.why.join('。')) + '</small>' : '') + '</td><td class="num">' + (x.avg == null ? '—' : esc(yen(x.avg)) + ' 円') + '</td><td>' + stdText(x) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
    if (r.skip.length) h += '<p class="help">7月からの随時改定に当たるので、算定基礎届が要らない人（月額変更届を出します）: ' + esc(r.skip.map(function (x) { return x.name; }).join('、')) + '。「定時決定」の人数と控えには、この ' + esc(r.skip.length) + '人も入っています。</p>';
    if (r.out.length) h += '<p class="help">届けない人: ' + esc(r.out.map(function (x) { return x.name + '（' + x.why + '）'; }).join('、')) + '</p>';
    h += '<p class="help">健康保険にも厚生年金にも入っていない人は数えていません。70歳以上で厚生年金の加入の条件と同じ働き方の人は「70歳以上被用者」としての届が要るので（75歳以上の人も）、年金事務所に確かめてください。8月・9月から随時改定になる予定の人は、申し出れば算定基礎届を省けます。社会保険の「特定適用事業所」の短時間労働者（11日以上で数える人）は、「定時決定」の数え方の設定で数えてください。</p>';
    return h;
  }
  function cardHtml(s, open, due) {
    return '<details class="pl-card" data-plo="tk"' + (open ? ' open' : '') + '><summary><span class="pl-ci" aria-hidden="true">▥</span><b>算定基礎届（定時決定）</b><span class="pl-cd">4〜6月の給与から、届に書く人と9月分からの等級を確かめます。</span>' + (due ? '<span class="pl-due">' + esc(mdJa(due) + 'まで') + '</span>' : '') + '<span class="pl-go" aria-hidden="true">›</span></summary><div class="pl-cb">' + bodyHtml(s, due) + '</div></details>';
  }

  var api = { ready: ready, yearOf: yearOf, months: months, summary: summary, cardHtml: cardHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PayrollSanteiCard = api;
})(typeof window !== 'undefined' ? window : this);
