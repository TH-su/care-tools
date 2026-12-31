/*
 * haken-slot.js — シフト分析の「派遣の枠」: 派遣で埋めている勤務の回数・時間・費用の見込みと、多い曜日・時間帯、直接雇用で置き換える求人の条件の案（本人指示 2026-12-31）
 * ════════════════════════════════════════════════════════════════
 * 使い方: 画面に <section id="hakenSlots"> を置き、この1本を読むだけ（シフト分析は別の正本から配るので、画面の側は入れ物と読み込みの2行だけ）。
 * ★金額が出るので、2段階認証まで済ませた管理者だけ。「派遣の枠を見る」を押すまで通信も部品の読み込みもしない。最後に決めるのは共通 DB（統合 0297・ほかは断る）。
 *   現場の端末（su_device_role が field）では何も出さず、聞かない。途中で用途・ログインが変わったら中身を捨てて閉じる。
 * ★答えに氏名・職員の番号は無い（日付・事業所・時刻・資格の区分だけ）。枠・金額はメモリだけで、端末・URL に残さない。外部の AI へ送らない。
 *   採用管理へ渡すのは URL の「案の記号と、もとにする月」だけ（採用管理が共通 DB から読み直して同じ計算で組む）。
 * 数え方・案の組み方は haken-calc.js。読めない・口が無い時は、シフト分析のほかの動きに触れずに文だけを出す。
 * 試験は check/unit/haken_calc_test.js・check/unit/haken_page_test.js・check/haken_e2e.mjs
 */
(function () {
  'use strict';
  if (window.SUHakenSlot) return;
  var V_CALC = 'haken-calc.js?v=2026-12-31', V_CSS = 'haken-slot.css?v=2026-12-31';
  var gen = 0, el = null, data = null, base = '', span = 6, dirty = false, setMsg = null, busy = false;

  function note(where, e) { try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('保存・同期の失敗', e, 'haken:' + where); } catch (x) { /* 記録できなくても止めない */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }
  function todayYm() { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7); }   /* 日本時間の月 */
  function C() { return window.HakenCalc; }
  function $(id) { return document.getElementById(id); }

  function loadScript(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = src; s.onload = function () { ok(); }; s.onerror = function () { if (s.parentNode) s.parentNode.removeChild(s); ng(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  function loadParts() {
    if (!document.querySelector('link[data-hks]')) { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = V_CSS; l.setAttribute('data-hks', ''); document.head.appendChild(l); }
    var p = window.HakenCalc ? Promise.resolve() : loadScript(V_CALC);
    return p.then(function () { return window.supabase || window.SUAuth ? null : loadScript('supabase-js-2.112.4.js'); })
      .then(function () { return window.SUAuth ? null : loadScript('su-auth.js?v=2026-11-21'); });
  }

  function shell(body) {
    el.innerHTML = '<h2>派遣の枠</h2><div class="hks" id="hks-in">' + body + '</div>';
  }
  function closed(msg) {
    data = null; dirty = false; setMsg = null; busy = false;
    shell('<p>派遣で埋めている勤務の回数・時間と、直接雇用で置き換える求人の条件の案を出します。金額が出るため、2段階認証まで済ませた管理者だけが見られます。</p>' +
      '<p><button type="button" class="hks-btn primary" data-hks="open">派遣の枠を見る</button></p>' + (msg || ''));
  }
  function ng(text, link) { return '<p class="hks-msg hks-ng" role="alert">' + esc(text) + '</p>' + (link ? '<p><a class="hks-btn" href="login.html">ログインの画面を開く</a></p>' : ''); }

  function open() {
    var my = ++gen;
    shell('<p role="status">読み込んでいます…</p>');
    loadParts().then(function () {
      if (my !== gen) return null;
      return window.SUAuth.check();
    }).then(function (st) {
      if (my !== gen || !st) return null;
      var S = window.SUAuth.STATUS;
      if (st.status === S.OK && st.role === 'admin') return read(my);
      if (st.status === S.MFA_VERIFY || st.status === S.MFA_ENROLL) return closed(ng('2段階認証（認証アプリの6桁）を済ませてから、もう一度押してください。', true));
      if (st.status === S.SIGNED_OUT) return closed(ng('ログインしていません。管理者のアカウントでログインしてから、もう一度押してください。', true));
      if (st.status === S.OK || st.status === S.DENIED) return closed(ng('派遣の枠は、管理者だけが見られます。'));
      return closed(ng('ログインを確かめられませんでした。通信を確かめて、もう一度押してください。'));
    }).then(null, function (e) {
      if (my !== gen) return;
      note('開く', e);
      closed(ng('読み込めませんでした。通信を確かめて、もう一度押してください。'));
    });
  }
  function read(my) {
    var ym = todayYm();
    return window.SUAuth.client().rpc('haken_slots_get', { p_from: C().addYm(ym, 1 - span), p_to: C().addYm(ym, 1) }).then(function (r) {
      if (my !== gen) return;
      if (r && r.error) {
        var c = String(r.error.code || '');
        if (c === 'PGRST202' || c === '42883') return closed(ng('派遣の枠はまだ使えません（データベースの更新が必要です）。'));
        if (c === '42501') return closed(ng('派遣の枠は、2段階認証まで済ませた管理者だけが見られます。', true));
        throw new Error('rpc ' + c);
      }
      var d = C().read(r && r.data);
      if (!d) throw new Error('shape');
      /* 来月の予定がまだ無い時は、来月の列を出さない */
      if (d.months.length && !d.months[d.months.length - 1].sched) d.months.pop();
      data = d;
      var list = C().bases(d, ym);
      if (!list.some(function (b) { return b.id === base; })) base = C().baseDefault(list, ym);
      paint();
    });
  }

  function ymText(ym) { return ym.slice(0, 4) + '年' + (+ym.slice(5)) + '月'; }
  function monthsHtml() {
    var K = C(), now = todayYm(), rows = K.byMonth(data), rate = data.set.rate;
    var sumN = 0, sumM = 0, any = false;
    rows.forEach(function (m) { if (m.ym <= now && m.sched) { sumN += m.n; sumM += m.min; any = true; } });
    return '<h3>月ごと</h3><div class="hks-wrap" role="region" aria-label="派遣の枠の月ごとの表" tabindex="0"><table><thead><tr><th scope="col">月</th><th scope="col" class="hks-n">回数</th><th scope="col" class="hks-n">前の月との差</th><th scope="col" class="hks-n">時間</th><th scope="col" class="hks-n">費用の見込み</th><th scope="col" class="hks-n">人の決まっていない枠</th></tr></thead><tbody>' +
      rows.map(function (m) {
        var lab = '<th scope="row">' + esc(ymText(m.ym)) + (m.ym > now ? '（予定）' : '') + '</th>';
        if (!m.sched) return '<tr>' + lab + '<td colspan="5">勤務の予定の記録がありません</td></tr>';
        return '<tr>' + lab + '<td class="hks-n">' + esc(m.n) + '回</td><td class="hks-n' + (m.diff > 0 ? ' hks-up' : '') + '">' + (m.diff == null ? '—' : esc((m.diff > 0 ? '＋' : m.diff < 0 ? '−' : '±') + Math.abs(m.diff)) + '回') + '</td><td class="hks-n">' + esc(K.h1(m.min)) + '時間</td><td class="hks-n">' +
          (m.cost == null ? '—' : esc(K.yen(m.cost)) + '円') + '</td><td class="hks-n">' + (m.hold ? esc(m.hold) + '回' : '—') + '</td></tr>';
      }).join('') + (any ? '<tr><th scope="row">今月までの合計</th><td class="hks-n">' + esc(sumN) + '回</td><td></td><td class="hks-n">' + esc(K.h1(sumM)) + '時間</td><td class="hks-n">' + (rate == null ? '—' : esc(K.yen(sumM / 60 * rate)) + '円') + '</td><td></td></tr>' : '') +
      '</tbody></table></div>' +
      (rate == null ? '<p class="hks-msg">派遣の1時間あたりの費用がまだ入っていないため、費用と差は出していません。下の「費用と時給の目安」に入れると出ます。</p>' : '') +
      '<p class="hks-sub">回数は1人の1日を1回と数えます。時間は休憩を引き、同じ日に2つの区分が重なる所は1度だけ数えます。勤務の予定（シフトの確定版）から数えていて、打刻で確かめた時間ではありません。「人の決まっていない枠」は、氏名が「派遣」だけの仮の行で、回数・時間・費用に入れていません。</p>' +
      (data.bad ? '<p class="hks-msg hks-ng">時刻を読めない枠が ' + esc(data.bad) + '回あり、数えていません。</p>' : '');
  }
  function officeHtml(ss, div) {
    var K = C(), cells = K.byOffice(ss), rows = {}, keys = [], max = 0;
    cells.forEach(function (c) { var k = c.office + '|' + c.band; if (!rows[k]) { rows[k] = { o: c.office, b: c.band, d: {}, n: 0, min: 0 }; keys.push(k); } rows[k].d[c.dow] = c; rows[k].n += c.n; rows[k].min += c.min; max = Math.max(max, c.min); });
    if (!keys.length) return '';
    return '<div class="hks-wrap" role="region" aria-label="事業所・時間帯・曜日ごとの表" tabindex="0"><table><thead><tr><th scope="col">事業所</th><th scope="col">時間帯</th>' + K.DOW_ORDER.map(function (w) { return '<th scope="col" class="hks-n">' + K.DOW[w] + '</th>'; }).join('') + '<th scope="col" class="hks-n">合計</th></tr></thead><tbody>' +
      keys.map(function (k) {
        var r = rows[k];
        return '<tr><th scope="row">' + esc(K.OFFICE_LABEL[r.o]) + '</th><td>' + esc(K.BAND_LABEL[r.b]) + '</td>' + K.DOW_ORDER.map(function (w) {
          var c = r.d[w];
          return c ? '<td class="hks-n' + (c.min * 10 >= max * 7 ? ' hks-hot' : '') + '">' + esc(c.n) + '回<br>' + esc(K.h1(c.min)) + 'h</td>' : '<td class="hks-n hks-0">—</td>';
        }).join('') + '<td class="hks-n">' + esc(r.n) + '回<br>' + esc(K.h1(r.min)) + 'h</td></tr>';
      }).join('') + '</tbody></table></div><p class="hks-sub">' + (div > 1 ? div + 'か月分の合計です。' : '') + '回数は、その日にいちばん長くいた事業所に1回と数えます。時間は、応援に入った分を応援先に入れます（回数が0でも時間のある所は、応援の時間です）。色の付いた所は時間の多い所です。</p>';
  }
  function rankHtml(ss) {
    var K = C();
    return '<div class="hks-wrap" role="region" aria-label="多い順の曜日と時間帯" tabindex="0"><table><thead><tr><th scope="col" class="hks-n">順</th><th scope="col">曜日</th><th scope="col">時間帯</th><th scope="col">いちばん多い時刻</th><th scope="col" class="hks-n">回数</th><th scope="col" class="hks-n">時間</th></tr></thead><tbody>' +
      K.ranking(ss).slice(0, 10).map(function (r, i) { return '<tr><td class="hks-n">' + (i + 1) + '</td><th scope="row">' + K.DOW[r.dow] + '</th><td>' + esc(K.BAND_LABEL[r.band]) + '</td><td>' + esc(K.hm(r.time[0]) + '〜' + K.hm(r.time[1])) + '</td><td class="hks-n">' + esc(r.n) + '回</td><td class="hks-n">' + esc(K.h1(r.min)) + '時間</td></tr>'; }).join('') + '</tbody></table></div>';
  }
  function gain(label, w, x, even, miss) {
    var K = C();
    if (miss) return '<p class="hks-gain hks-none">' + esc(label) + '：' + esc(miss.map(function (o) { return K.OFFICE_LABEL[o]; }).join('・')) + 'の額も入れると出ます</p>';
    if (w == null) return '';
    if (!x) return '<p class="hks-gain hks-none">' + esc(label) + '（' + esc(K.yen(w)) + '円）：' + (even == null ? '会社の負担の率を入れると出ます' : '派遣が1時間 ' + esc(K.yen(even)) + '円より高ければ得になります') + '</p>';
    var m = x.month;
    return '<p class="hks-gain' + (m < 0 ? ' hks-loss' : '') + '">' + esc(label) + '（' + esc(K.yen(w)) + '円）：' + (m < 0 ? '月 ' + esc(K.yen(-m)) + '円の増（年 ' + esc(K.yen(-x.year)) + '円）' : '月 ' + esc(K.yen(m)) + '円の減（年 ' + esc(K.yen(x.year)) + '円）') + '</p>';
  }
  function one(v) { return String(Math.round(v * 10) / 10); }
  function plansHtml(b) {
    var K = C(), list = K.plans(data, b.yms), sk = K.skipped(data, b.yms), h = '';
    if (sk.n || sk.u) h += '<p class="hks-msg">' + (sk.n ? '看護師・サービス提供責任者が入った枠 ' + esc(sk.n) + '回' : '') + (sk.n && sk.u ? 'と、' : '') + (sk.u ? '資格の分からない枠 ' + esc(sk.u) + '回' : '') + 'は、介護職員で置き換えると人員配置の基準を割るおそれがあるため、案に入れていません。</p>';
    if (sk.gap) h += '<p class="hks-msg">途中で抜ける勤務の枠 ' + esc(sk.gap) + '回は、1つの勤務の時間にまとめられないため、案に入れていません。</p>';
    if (!list.length) return h + '<p class="hks-msg">この期間には、2日以上まとまって置き換えられる枠がありません。</p>';
    return h + '<div class="hks-plans">' + list.map(function (p) {
      return '<article class="hks-plan"><h4>案' + esc(p.id) + '：週' + p.days.length + '日（週' + esc(one(p.week / 60)) + '時間）</h4><dl>' +
        '<dt>曜日と時間</dt><dd>' + esc(K.daysText(p.days)) + '</dd><dt>働く所</dt><dd>' + esc(p.offices.map(function (o) { return K.OFFICE_LABEL[o]; }).join('・')) + '</dd><dt>要る資格</dt><dd>' + esc(p.qual) + '</dd>' +
        '<dt>埋まる枠</dt><dd>月 ' + esc(one(p.slots)) + '回・' + esc(K.h1(p.slotMin)) + '時間</dd><dt>派遣に残る枠</dt><dd>月 ' + esc(one(p.rest)) + '回</dd><dt>この方の勤務</dt><dd>月 ' + esc(K.h1(p.workMin)) + '時間' + (p.workMin > p.slotMin ? '（枠の無い週も働くため、埋まる枠より ' + esc(K.h1(p.workMin - p.slotMin)) + '時間多い）' : '') + '</dd>' +
        (p.haken == null ? '' : '<dt>今の派遣の費用</dt><dd>月 ' + esc(K.yen(p.haken)) + '円</dd>') + '</dl>' +
        gain('今の求人の時給', p.wage.job, p.job, p.evenJob, p.wage.miss.job) + gain('近隣の下の時給', p.wage.lo, p.lo, p.evenLo, p.wage.miss.lo) + gain('近隣の上の時給', p.wage.hi, p.hi, p.evenHi, p.wage.miss.hi) +
        (p.wage.job == null && p.wage.lo == null && p.wage.hi == null && !Object.keys(p.wage.miss).length ? '<p class="hks-gain hks-none">時給の目安が入っていないため、差を出していません。</p>' : '') +
        (p.wage.raised ? '<p class="hks-sub">最低賃金より低い目安は、最低賃金まで上げて数えています。</p>' : '') +
        (p.extra ? '<p class="hks-sub">深夜（22〜5時）と1日8時間を超える分は、時給の25%増しで数えています。</p>' : '') +
        (p.kaifuku ? '<p class="hks-sub">埋まる枠のうち月 ' + esc(one(p.kaifuku)) + '回は介護福祉士が入っています。介護福祉士でない方に替わると、介護福祉士の割合（加算の要件）が下がることがあります。</p>' : '') +
        '<p><a class="hks-btn hks-pri" href="ats.html?haken=' + esc(p.id) + '&amp;ym=' + esc(b.id) + '#job">この条件で求人の下書きを作る</a></p></article>';
    }).join('') + '</div>' +
      '<p class="hks-sub">差は「今の派遣の費用 − 直接雇用の費用（この方の勤務の時間 × 時給 × 会社の負担）」の見込みです。年は12倍しただけで、賞与・交通費・採用にかかる費用・有給休暇の分は入れていません。週20時間以上で雇用保険、週30時間以上で健康保険・厚生年金が目安のため、会社の負担の率は案によって変わります。</p>' +
      '<p class="hks-sub">案は、勤務の始まりから終わりまでを全部受け持てる枠だけを「埋まる枠」に数え、同じ曜日・同じ時間に人が減らないように組んでいます。派遣契約の期間や直接雇用の申し込みにかかわる判断は、社会保険労務士に確かめてください。</p>';
  }
  function setHtml() {
    var K = C(), s = data.set, v = function (x) { return x == null ? '' : esc(x); };
    var inp = function (id, val, lab) { return '<input type="text" inputmode="decimal" autocomplete="off" class="hks-num" id="hks-' + id + '" value="' + v(val) + '" aria-label="' + esc(lab) + '">'; };
    return '<details' + (s.rate == null || setMsg ? ' open' : '') + '><summary>費用と時給の目安（管理者だけ）</summary><div class="hks-bar">' +
      '<label class="hks-f">派遣の1時間あたりの費用（円）' + inp('rate', s.rate, '派遣の1時間あたりの費用（円）') + '</label><label class="hks-f">最低賃金（円）' + inp('min', s.min, '最低賃金（円）') + '</label><label class="hks-f">会社の負担の率（％）' + inp('burden', s.burden, '会社の負担の率（％）') + '</label></div>' +
      '<p class="hks-sub">派遣の費用は、派遣会社の請求書の合計額（交通費・消費税も入れる）を、請求書の時間で割った額を入れます。</p>' +
      '<div class="hks-wrap"><table><thead><tr><th scope="col">時給の目安（円）</th><th scope="col">今の求人</th><th scope="col">近隣の下</th><th scope="col">近隣の上</th></tr></thead><tbody>' +
      K.OFFICES.map(function (o) { return '<tr><th scope="row">' + esc(K.OFFICE_LABEL[o]) + '</th>' + [['job', '今の求人'], ['lo', '近隣の下'], ['hi', '近隣の上']].map(function (k) { return '<td>' + inp(o + '-' + k[0], s.wages[o][k[0]], K.OFFICE_LABEL[o] + 'の' + k[1] + 'の時給（円）') + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div><p><button type="button" class="hks-btn hks-pri" data-hks="save"' + (busy ? ' disabled' : '') + '>この額で計算する（保存）</button></p>' +
      '<p class="hks-msg' + (setMsg ? (setMsg.ok ? ' hks-ok' : ' hks-ng') : '') + '" id="hks-setmsg" role="status">' + esc(setMsg ? setMsg.text : '') + '</p></details>';
  }
  function paint() {
    var K = C(), list = K.bases(data, todayYm()), b = list.filter(function (x) { return x.id === base; })[0];
    var h = '<div class="hks-bar"><label class="hks-f">出す期間<select id="hks-span"><option value="6"' + (span === 6 ? ' selected' : '') + '>直近6か月</option><option value="11"' + (span === 11 ? ' selected' : '') + '>直近11か月</option></select></label>' +
      '<button type="button" class="hks-btn" data-hks="reload">読み直す</button><button type="button" class="hks-btn" data-hks="close">閉じる</button></div>' + monthsHtml() + setHtml();
    if (!b) h += '<p class="hks-msg">勤務の予定の記録がまだありません。</p>';
    else {
      h += '<h3>多い曜日と時間帯・求人の条件の案</h3><div class="hks-bar"><label class="hks-f">もとにする期間<select id="hks-base">' + list.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === base ? ' selected' : '') + '>' + esc(x.label) + '（' + esc(x.n) + '回）</option>'; }).join('') + '</select></label></div>';
      var ss = K.inMonths(data.slots, b.yms);
      h += ss.length ? officeHtml(ss, b.yms.length) + '<h3>多い順</h3>' + rankHtml(ss) + '<h3>直接雇用で置き換える求人の条件の案</h3>' + plansHtml(b) : '<p class="hks-msg">この期間に、派遣の枠はありません。</p>';
    }
    var f = document.activeElement && document.activeElement.id;
    shell(h);
    if (f && /^hks-/.test(f) && $(f)) $(f).focus();
  }

  /* 数の読み方: 全角・コンマ・「円」「%」を許す。空は null・読めなければ NaN */
  function num(id, dec) {
    var s = String($('hks-' + id).value).replace(/[０-９．]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/[,，\s円%％]/g, '');
    if (!s) return null;
    return (dec ? /^\d{1,2}(\.\d)?$/ : /^\d{1,5}$/).test(s) ? Number(s) : NaN;
  }
  function save() {
    if (busy || !data) return;
    var K = C(), bad = null, w = {};
    var get = function (id, dec, lo, hi) { var v = num(id, dec); if (v !== null && !(v >= lo && v <= hi) && !bad) bad = id; return v; };
    var rate = get('rate', false, 1, 20000), min = get('min', false, 1, 20000), bur = get('burden', true, 0, 50);
    K.OFFICES.forEach(function (o) {
      w[o] = { job: get(o + '-job', false, 1, 20000), lo: get(o + '-lo', false, 1, 20000), hi: get(o + '-hi', false, 1, 20000) };
      if (w[o].lo != null && w[o].hi != null && w[o].lo > w[o].hi && !bad) bad = o + '-hi';
    });
    if (bad) {
      var m = $('hks-setmsg'), i = $('hks-' + bad);
      m.className = 'hks-msg hks-ng'; m.textContent = '「' + i.getAttribute('aria-label') + '」を直してください（1〜20000の数・率は0〜50・近隣の上は下より高く）。保存していません。';
      i.focus(); return;
    }
    var my = gen; busy = true;
    var btn = el.querySelector('[data-hks="save"]'); if (btn) btn.disabled = true;
    window.SUAuth.client().rpc('haken_settings_put', { p_rate: rate, p_min: min, p_burden: bur, p_wages: w, p_rev: data.rev }).then(function (r) {
      if (r && r.error) throw r.error;
      return r && r.data;
    }).then(function (d) {
      if (my !== gen) return;
      busy = false;
      if (d && d.ok === true) {
        data.set = K.normSet({ rate: rate, min: min, burden: bur, wages: w }); data.rev = d.rev; dirty = false;
        setMsg = { ok: true, text: '保存しました。' }; paint(); setMsg = null; return;
      }
      fail(d && d.error === 'conflict' ? 'ほかの画面で先に直されていました。保存していません。「読み直す」を押してから入れ直してください。' : '保存できませんでした。入れた数を確かめてください。');
    }).then(null, function (e) {
      if (my !== gen) return;
      busy = false; note('設定の保存', e);
      fail('保存できたか確かめられませんでした。通信を確かめて「読み直す」を押し、入っているか確かめてください。');
    });
  }
  /* 失敗の時は入れた数を残す（描き直さない） */
  function fail(text) {
    var m = $('hks-setmsg'), b = el.querySelector('[data-hks="save"]');
    if (b) b.disabled = false;
    if (m) { m.className = 'hks-msg hks-ng'; m.textContent = text; }
  }
  /* 保存していない数がある時は、描き直す前に確かめる */
  function ask(go, back) {
    if (!dirty) return go();
    var text = '費用と時給の目安に、保存していない数があります。捨てて進みますか？';
    var p = window.SUDialog && typeof window.SUDialog.confirm === 'function' ? window.SUDialog.confirm(text) : Promise.resolve(window.confirm(text));
    var my = gen;
    Promise.resolve(p).then(function (ok) { if (my !== gen) return; if (ok) { dirty = false; go(); } else if (back) back(); });
  }

  function reset() { gen++; if (el) { if (isField()) { el.innerHTML = ''; el.hidden = true; data = null; } else { el.hidden = false; closed(''); } } }
  function start() {
    el = $('hakenSlots');
    if (!el) return;
    reset();
    el.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('[data-hks]') : null, k = b && b.getAttribute('data-hks');
      if (k === 'open') open();
      else if (k === 'reload') ask(open);
      else if (k === 'close') ask(function () { gen++; closed(''); });
      else if (k === 'save') save();
    });
    el.addEventListener('input', function (e) { if (e.target && e.target.classList && e.target.classList.contains('hks-num')) dirty = true; });
    el.addEventListener('change', function (e) {
      var t = e.target;
      if (t && t.id === 'hks-base') ask(function () { base = t.value; paint(); }, function () { t.value = base; });
      else if (t && t.id === 'hks-span') ask(function () { span = +t.value === 11 ? 11 : 6; open(); }, function () { t.value = String(span); });
    });
    window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('storage', function (e) { if (!e || e.key === null || e.key === 'su_device_role' || /^sb-[a-z0-9]+-auth-token$/.test(String(e.key)) && !e.newValue) reset(); });
    window.addEventListener('pageshow', function (e) { if (e && e.persisted) reset(); });
  }
  window.SUHakenSlot = { start: start };
  try { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start(); } catch (e) { note('起動', e); }
})();
