/*
 * help-stats.js — 写しの見比べ（管理者の画面）の「使い方で探した回数」（2026-12-06 本人指示・位置と文は仮置き）
 * ════════════════════════════════════════════════════════════════
 * ★ボタンを押した時だけ、共通 DB の help_counts_get（統合 0166・管理者＋2段階認証だけ）を読み、
 *   言葉のまとまりごとの「見つかった回数」と「見つからなかった回数」を表にする。読むのは印と回数だけで、打った言葉は DB にも無い。
 *   まとまりの見出しは help-find-calc.js の TOPICS から引く（知らない印は印のまま・word は「まとまりに無い言葉」）。
 * ★続けて help_miss_top（統合 0184・同じ門）を読み、見つからなかった言葉のうち決まった語の一覧（help-vocab.js）の語を多い順に10まで出す
 *   （2026-12-08 本人の決定 1）。語は印から一覧を引いて出す（一覧に無い印は出さない）。0184 の前は「準備の前」と1文だけ出す。
 * ★「最初の30分で覚える5つ」（help-start.js・2026-12-09 本人指示）を最後まで見た回数は、同じ表に印 s30-<役割> の hit として入る。
 *   探した回数（見つかった・見つからなかった・割合）には混ぜず、役割ごとの別の表にする（知らない役割の印は出さない）。
 * ★「ここで分からなかった」（help-start.js・2026-12-09 本人指示）の回数は印 s30q-<役割>-<番号>-<端末> の hit として入る。
 *   これも探した回数には混ぜず、手順ごとの表（多い順・端末の内訳つき）にする。数え方は help-start.js の stuckTable（月の見直しと同じ）。
 * ★かかった時間（help-start.js・2026-12-15 本人指示）は印 s30m-<役割>-<区切り> の hit。探した回数には混ぜず、役割×区切りの表にする（timeTable）。
 * ★通してもらう日の1行（2026-12-15 本人指示・形は仮置き）: 「始める前の数を控える」で7日の回数をこの画面のメモリにだけ控え、
 *   「終わった後の1行を作る」でもう一度読み、増えた分から役割ごとの1行を作る（dayLines）。控えは端末に残さない（画面を閉じると消える）。
 * ★文字は textContent で入れる。端末に何も残さない。読めない時は理由を1文で出す。例外を外に出さない。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function label(t) {
    if (t === 'word') return 'まとまりに無い言葉（探した言葉で直接見つかった）';
    if (t === 'alias') return '節の言い換えで見つかった（毎週足す言い換え）';
    var C = window.HelpFindCalc, tp = C && C.topicById(t);
    return tp ? tp.label : '（この版に無いまとまり）';   // 知らない印は字のまま出さない（反証レビュー）
  }
  /* 答え（{ok, days, from, to, rows:[{kind, topic, n}]}）から出す形を作る（純関数・試験 check/unit/help_find_test.js） */
  var S30 = { 's30-care': '介護職', 's30-nurse': '看護職', 's30-office': '事務所', 's30-admin': '管理者' };
  function shape(resp) {
    if (!resp || resp.ok !== true || !Array.isArray(resp.rows)) return null;
    var hits = [], miss = 0, hitN = 0, other = null, C = window.HelpFindCalc, s30 = {}, s30N = 0;
    resp.rows.forEach(function (r) {
      var n = Math.max(0, Math.floor(Number(r && r.n) || 0));
      if (!n) return;
      /* 「ここで分からなかった」の回数（探した回数には入れない・手順ごとの表は stuckTable で作る） */
      if (r.kind === 'hit' && typeof r.topic === 'string' && /^s30[qm]-/.test(r.topic)) return;   // 分からなかった・かかった時間は別の表
      /* 最初の30分の手順を最後まで見た回数（探した回数には入れない） */
      if (r.kind === 'hit' && typeof r.topic === 'string' && /^s30-/.test(r.topic)) {
        if (Object.prototype.hasOwnProperty.call(S30, r.topic)) { s30[r.topic] = (s30[r.topic] || 0) + n; s30N += n; }
        return;
      }
      if (r.kind === 'miss') miss += n;
      else if (r.kind === 'hit' && typeof r.topic === 'string') {
        hitN += n;
        /* 知らない印は1行にまとめる（同じ見出しの行を並べない・反証レビュー） */
        if (r.topic !== 'word' && !(C && C.topicById(r.topic))) {
          if (!other) { other = { topic: '-other', label: label(r.topic), n: 0 }; hits.push(other); }
          other.n += n;
        } else hits.push({ topic: r.topic, label: label(r.topic), n: n });
      }
    });
    hits.sort(function (a, b) { return b.n - a.n || (a.topic < b.topic ? -1 : 1); });
    var all = hitN + miss;
    return { from: String(resp.from || ''), to: String(resp.to || ''), days: Number(resp.days) || 0, hits: hits, hitN: hitN, miss: miss, all: all,
      missRate: all ? Math.round(miss * 100 / all) : 0,
      first: Object.keys(S30).map(function (k) { return { role: S30[k], n: s30[k] || 0 }; }), firstN: s30N,
      stuck: window.HelpStart && typeof window.HelpStart.stuckTable === 'function' ? window.HelpStart.stuckTable(resp.rows) : null,
      time: window.HelpStart && typeof window.HelpStart.timeTable === 'function' ? window.HelpStart.timeTable(resp.rows) : null };
  }
  /* 語の印ごとの回数（{ok, rows:[{v, n}]}）→ [{w, n}]（多い順10・一覧に無い印は出さない・純関数） */
  function shapeWords(resp, vocab) {
    if (!resp || resp.ok !== true || !Array.isArray(resp.rows)) return null;
    var C = window.HelpFindCalc, map = {};
    if (!C || typeof C.vocabId !== 'function') return null;
    (Array.isArray(vocab) ? vocab : []).forEach(function (p) { if (Array.isArray(p) && typeof p[0] === 'string') map[C.vocabId(p[0])] = p[0]; });
    var out = [];
    resp.rows.forEach(function (r) {
      var n = Math.max(0, Math.floor(Number(r && r.n) || 0)), w = r && typeof r.v === 'string' && Object.prototype.hasOwnProperty.call(map, r.v) ? map[r.v] : '';
      if (n && w) out.push({ w: w, n: n });
    });
    out.sort(function (a, b) { return b.n - a.n || (a.w < b.w ? -1 : 1); });
    return out.slice(0, 10);
  }
  window.HelpStats = { shape: shape, shapeWords: shapeWords };
  function renderWords(list, why) {
    var wrap = $('hfs-table');
    if (!wrap) return;
    if (!list) {
      wrap.appendChild(el('p', 'muted', why === 'missing' ? '見つからなかった言葉の語ごとの回数は、データベースの準備（0184）の前です。'
        : '見つからなかった言葉の語ごとの回数は読めませんでした。'));
      return;
    }
    if (!list.length) { wrap.appendChild(el('p', 'muted', '見つからなかった言葉のうち、決まった語の一覧の語はありません。')); return; }
    var tb = el('table', 'hl-t');
    tb.appendChild(el('caption', 'hl-cap', '見つからなかった言葉（決まった語の一覧の語・多い順に10まで）'));
    var thead = el('thead'), hd = el('tr');
    ['語', '回数'].forEach(function (h) { var th = el('th', null, h); th.scope = 'col'; hd.appendChild(th); });
    thead.appendChild(hd); tb.appendChild(thead);
    var body = el('tbody');
    list.forEach(function (x) {
      var tr = el('tr'), th = el('th', null, x.w); th.scope = 'row';
      tr.appendChild(th); tr.appendChild(el('td', 'num', x.n + '回'));
      body.appendChild(tr);
    });
    tb.appendChild(body);
    wrap.appendChild(tb);
  }

  function render(v, why) {
    var st = $('hfs-st'), wrap = $('hfs-table');
    wrap.textContent = '';
    if (!v) {
      st.className = 'msg warn';
      st.textContent = why === 'missing' ? '回数の記録の準備（データベースの 0166）がまだです。'
        : why === 'denied' ? '読めませんでした（管理者が2段階認証でログインしている時だけ読めます）。'
        : '読めませんでした。少し待ってから、もう一度押してください。';
      return;
    }
    st.className = 'msg ok';
    st.textContent = v.from + '〜' + v.to + '（' + v.days + '日）に探した回数は ' + v.all + '回。見つかった ' + v.hitN + '回・見つからなかった ' + v.miss + '回' + (v.all ? '（' + v.missRate + '%）' : '') + '。';
    renderFirst(v);
    renderStuck(v);
    renderTime(v);
    if (!v.hits.length) return;
    var tb = el('table', 'hl-t');
    tb.appendChild(el('caption', 'hl-cap', '見つかった回数（言葉のまとまりごと・多い順）'));
    var thead = el('thead'), hd = el('tr');
    ['言葉のまとまり', '回数'].forEach(function (h) { var th = el('th', null, h); th.scope = 'col'; hd.appendChild(th); });
    thead.appendChild(hd); tb.appendChild(thead);
    var body = el('tbody');
    v.hits.forEach(function (x) {
      var tr = el('tr'), th = el('th', null, x.label); th.scope = 'row';
      tr.appendChild(th); tr.appendChild(el('td', 'num', x.n + '回'));
      body.appendChild(tr);
    });
    tb.appendChild(body);
    wrap.appendChild(tb);
  }
  /* 最初の30分で覚える5つを最後まで見た回数（役割ごと・0回も出す） */
  function renderFirst(v) {
    var wrap = $('hfs-table');
    if (!wrap || !v || !v.first) return;
    var tb = el('table', 'hl-t');
    tb.appendChild(el('caption', 'hl-cap', '「最初の30分で覚える5つ」を最後まで見た回数（役割ごと・合わせて ' + v.firstN + '回）'));
    var thead = el('thead'), hd = el('tr');
    ['役割', '回数'].forEach(function (h) { var th = el('th', null, h); th.scope = 'col'; hd.appendChild(th); });
    thead.appendChild(hd); tb.appendChild(thead);
    var body = el('tbody');
    v.first.forEach(function (x) {
      var tr = el('tr'), th = el('th', null, x.role); th.scope = 'row';
      tr.appendChild(th); tr.appendChild(el('td', 'num', x.n + '回'));
      body.appendChild(tr);
    });
    tb.appendChild(body);
    wrap.appendChild(tb);
  }
  /* 「ここで分からなかった」を押された数（手順ごと・多い順・端末の内訳） */
  function renderStuck(v) {
    var wrap = $('hfs-table');
    if (!wrap || !v) return;
    if (!v.stuck) { wrap.appendChild(el('p', 'muted', '「ここで分からなかった」の数は、この画面の部品が読めず出せませんでした。')); return; }
    if (!v.stuck.length) { wrap.appendChild(el('p', 'muted', '「ここで分からなかった」は、この期間に押されていません。')); return; }
    var tb = el('table', 'hl-t');
    tb.appendChild(el('caption', 'hl-cap', '「最初の30分で覚える5つ」で「ここで分からなかった」が押された数（手順ごと・多い順）'));
    var thead = el('thead'), hd = el('tr');
    ['手順', '回数', 'スマートフォン', 'タブレット', 'PC'].forEach(function (h) { var th = el('th', null, h); th.scope = 'col'; hd.appendChild(th); });
    thead.appendChild(hd); tb.appendChild(thead);
    var body = el('tbody');
    v.stuck.forEach(function (x) {
      var tr = el('tr'), th = el('th', null, x.role + 'の' + x.s + '番目'); th.scope = 'row';
      tr.appendChild(th); tr.appendChild(el('td', 'num', x.n + '回'));
      ['phone', 'tablet', 'pc'].forEach(function (k) { tr.appendChild(el('td', 'num', x.dev[k] + '回')); });
      body.appendChild(tr);
    });
    tb.appendChild(body);
    wrap.appendChild(tb);
  }
  /* かかった時間（役割ごと・区切りごとの人数。最後まで見た時だけ数える） */
  function renderTime(v) {
    var wrap = $('hfs-table'), H = window.HelpStart;
    if (!wrap || !v || !v.time || !H) return;
    var tb = el('table', 'hl-t');
    tb.appendChild(el('caption', 'hl-cap', '「最初の30分で覚える5つ」を最後まで見るのにかかった時間（役割ごと・最後まで見た時だけ）'));
    var thead = el('thead'), hd = el('tr');
    ['役割'].concat(H.TBUCKETS.map(function (b) { return H.TLABEL[b]; })).forEach(function (h) { var th = el('th', null, h); th.scope = 'col'; hd.appendChild(th); });
    thead.appendChild(hd); tb.appendChild(thead);
    var body = el('tbody'), LB = { care: '介護職', nurse: '看護職', office: '事務所', admin: '管理者' };
    H.ROLES.forEach(function (r) {
      var tr = el('tr'), th = el('th', null, LB[r]); th.scope = 'row';
      tr.appendChild(th);
      H.TBUCKETS.forEach(function (b) { tr.appendChild(el('td', 'num', v.time[r][b] + '人')); });
      body.appendChild(tr);
    });
    tb.appendChild(body);
    wrap.appendChild(tb);
  }
  /* 通してもらう日の1行: 7日の回数を読む（行の配列か null） */
  var dayBefore = null;
  function read7() {
    var A = window.SUAuth;
    if (!A || typeof A.client !== 'function') return Promise.resolve(null);
    return Promise.resolve(A.client().rpc('help_counts_get', { p_days: 7 })).then(function (r) {
      var d = r && !r.error ? r.data : null;
      return d && d.ok === true && Array.isArray(d.rows) ? d.rows : null;
    }).catch(function () { return null; });
  }
  function dayMsg(t) { var m = $('hfs-day-st'); if (m) m.textContent = t; }
  function dayBeforeClick() {
    var b = $('b-hfs-day0');
    b.disabled = true; dayMsg('読んでいます…');
    read7().then(function (rows) {
      b.disabled = false;
      if (!rows) { dayMsg('回数を読めませんでした。少し待ってから、もう一度押してください。'); return; }
      dayBefore = rows;
      var t = new Date();
      dayMsg('始める前の数を控えました（' + t.getHours() + '時' + ('0' + t.getMinutes()).slice(-2) + '分）。この画面を閉じると控えは消えます。終わったら「終わった後の1行を作る」を押してください。');
      var a = $('b-hfs-day1'); if (a) a.disabled = false;
    });
  }
  function dayAfterClick() {
    var b = $('b-hfs-day1'), out = $('hfs-day-out'), H = window.HelpStart;
    if (!dayBefore || !H || typeof H.dayLines !== 'function') { dayMsg('先に「始める前の数を控える」を押してください。'); return; }
    b.disabled = true; dayMsg('読んでいます…');
    read7().then(function (rows) {
      b.disabled = false;
      if (!rows) { dayMsg('回数を読めませんでした。職員にメニューを開いて10秒ほどそのままにしてもらってから、もう一度押してください。'); return; }
      var t = new Date(), ym = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2);
      var lines = H.dayLines(dayBefore, rows, ym) || [];
      if (out) out.textContent = lines.join('\n');
      dayMsg(lines.length ? (lines.length > 1 ? '増えた役割が' + lines.length + 'つあります。ほかの職員が同じ時に使った分が混ざっていることがあります。' : '') + '下の1行を写して、使い方の頁の運用の節に残してください（名前は書きません）。'
        : 'まだ増えていません。職員にログインしたままメニューを開いて10秒ほどそのままにしてもらってから、もう一度押してください。');
    });
  }
  function load() {
    var b = $('b-hfs');
    try {
      var A = window.SUAuth;
      if (!A || typeof A.client !== 'function') { render(null, 'other'); return; }
      var days = Number(($('hfs-days') || {}).value) || 30;
      b.disabled = true;
      $('hfs-st').className = 'msg'; $('hfs-st').textContent = '読んでいます…';
      Promise.resolve(A.client().rpc('help_counts_get', { p_days: days })).then(function (r) {
        if (r && r.error) {
          var c = String(r.error.code || '');
          render(null, /^(PGRST202|42883)$/.test(c) ? 'missing' : c === '42501' ? 'denied' : 'other');
          return;
        }
        var v = shape(r ? r.data : null);
        render(v, 'other');
        if (!v) return;
        return Promise.resolve(A.client().rpc('help_miss_top', { p_days: days })).then(function (r2) {
          if (r2 && r2.error) { renderWords(null, /^(PGRST202|42883)$/.test(String(r2.error.code || '')) ? 'missing' : 'other'); return; }
          renderWords(shapeWords(r2 ? r2.data : null, window.HelpVocab), 'other');
        }).catch(function () { renderWords(null, 'other'); });
      }).catch(function () { render(null, 'other'); }).then(function () { b.disabled = false; });
    } catch (e) { b.disabled = false; render(null, 'other'); }
  }
  function start() {
    var b = $('b-hfs');
    if (!b) return;
    b.addEventListener('click', load);
    var d0 = $('b-hfs-day0'), d1 = $('b-hfs-day1');
    if (d0) d0.addEventListener('click', dayBeforeClick);
    if (d1) d1.addEventListener('click', dayAfterClick);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
