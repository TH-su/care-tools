/*
 * help-stats.js — 写しの見比べ（管理者の画面）の「使い方で探した回数」（2026-12-06 本人指示・位置と文は仮置き）
 * ════════════════════════════════════════════════════════════════
 * ★ボタンを押した時だけ、共通 DB の help_counts_get（統合 0166・管理者＋2段階認証だけ）を読み、
 *   言葉のまとまりごとの「見つかった回数」と「見つからなかった回数」を表にする。読むのは印と回数だけで、打った言葉は DB にも無い。
 *   まとまりの見出しは help-find-calc.js の TOPICS から引く（知らない印は印のまま・word は「まとまりに無い言葉」）。
 * ★文字は textContent で入れる。端末に何も残さない。読めない時は理由を1文で出す。例外を外に出さない。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function label(t) {
    if (t === 'word') return 'まとまりに無い言葉（探した言葉で直接見つかった）';
    var C = window.HelpFindCalc, tp = C && C.topicById(t);
    return tp ? tp.label : '（この版に無いまとまり）';   // 知らない印は字のまま出さない（反証レビュー）
  }
  /* 答え（{ok, days, from, to, rows:[{kind, topic, n}]}）から出す形を作る（純関数・試験 check/unit/help_find_test.js） */
  function shape(resp) {
    if (!resp || resp.ok !== true || !Array.isArray(resp.rows)) return null;
    var hits = [], miss = 0, hitN = 0, other = null, C = window.HelpFindCalc;
    resp.rows.forEach(function (r) {
      var n = Math.max(0, Math.floor(Number(r && r.n) || 0));
      if (!n) return;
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
      missRate: all ? Math.round(miss * 100 / all) : 0 };
  }
  window.HelpStats = { shape: shape };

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
        render(shape(r ? r.data : null), 'other');
      }).catch(function () { render(null, 'other'); }).then(function () { b.disabled = false; });
    } catch (e) { b.disabled = false; render(null, 'other'); }
  }
  function start() {
    var b = $('b-hfs');
    if (!b) return;
    b.addEventListener('click', load);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
