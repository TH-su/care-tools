/* ho-sum.js — 申送ビューアの「AI要約（1人ずつ）」の箱と通信（2026-12-07 本人指示）
 *
 * 入居者別の画面で、選んでいる1人の記録だけを AI の中継（su-ai・用途 ho_summary）へ送り、
 * 文ごとに元の記録の日時へ戻れる印（ボタン）を付けて出す。計算（材料・伏せ字・確かめ）は ho-sum-calc.js。
 *
 * 約束:
 *   - 押した時だけ1人分を送る（先読み・自動の要約はしない。1日の回数は計画書・薬効と共用のため）
 *   - 現場の端末では箱を出さない。送れるのは事務所・管理者としてログインしている時だけ（最後は su-ai と DB が確かめる）
 *   - 確かめ（HoSumCalc.verify）に1つでも通らない時は、要約を丸ごと出さず、職員向けの1文だけを出す
 *   - 要約・送った文はメモリにだけ持ち、端末に残さない。console に出さない。別の方・別の期間へ移った後に届いた答えは捨てる
 *   - 画面は textContent だけで組む。印刷には出さない（noprint）
 */
(function (root) {
  'use strict';
  var C = root.HoSumCalc;
  var AI_MS = 150000;
  var ST = null;       // { key, stamp, status:'busy'|'done'|'ng', items, msg }
  var GEN = 0;         // 送った回の番号（答えが届いた時に、今の回かを見る）
  var CUR = null;      // 今出している箱の ctx（key・stamp）
  var EL = null;       // 今出している箱（状態が変わった時に、この箱だけを描き直す＝記録の並びと位置を動かさない）

  function refresh() {
    if (!CUR || !EL || !EL.parentNode) return;
    var n = build(CUR);
    if (n) { EL.parentNode.replaceChild(n, EL); EL = n; }
  }

  function role() { try { return root.localStorage.getItem('su_device_role'); } catch (e) { return null; } }
  function note(where, e) { try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('AI要約（' + where + '）', e); } catch (x) { /* 記録できなくても止めない */ } }

  /* ログインの部品を読み込む（su-ho-read.js の loadAuth と同じ考え・この画面は最初から読まないため） */
  function hasTag(name) {
    try {
      var ss = root.document.scripts;
      for (var i = 0; i < ss.length; i++) if (String(ss[i].getAttribute('src') || '').split('?')[0].split('/').pop() === name) return true;
    } catch (e) { /* 何もしない */ }
    return false;
  }
  function waitFor(test, ms) {
    return new Promise(function (ok, ng) {
      var t0 = Date.now();
      (function poll() { if (test()) ok(); else if (Date.now() - t0 > ms) ng(new Error('load')); else setTimeout(poll, 100); })();
    });
  }
  function loadScript(src) {
    return new Promise(function (ok, ng) {
      var s = root.document.createElement('script');
      s.src = src; s.async = true;
      s.onload = function () { ok(); };
      s.onerror = function () { ng(new Error('load')); };
      root.document.head.appendChild(s);
    });
  }
  function loadAuth() {
    if (root.SUAuth) return Promise.resolve(root.SUAuth);
    if (hasTag('su-auth.js')) return waitFor(function () { return !!root.SUAuth; }, 8000).then(function () { return root.SUAuth; });
    var p = root.supabase ? Promise.resolve()
      : (hasTag('supabase-js-2.112.4.js') ? waitFor(function () { return !!root.supabase; }, 8000) : loadScript('supabase-js-2.112.4.js'));
    return p.then(function () {
      if (root.SUAuth) return null;
      if (hasTag('su-auth.js')) return waitFor(function () { return !!root.SUAuth; }, 8000);
      return loadScript('su-auth.js?v=2026-11-21');
    }).then(function () { return root.SUAuth || null; });
  }

  var FAIL_MSG = {
    login: '事務所・管理者としてログインしてから押してください。',
    ai_forbidden: '事務所・管理者としてログインしてから押してください。',
    ai_limit: '今日の AI の回数の上限に達しました。明日もう一度押してください。',
    ai_name_found: '氏名が残っていたため、AI へ送りませんでした。',
    ai_no_key: 'AI の設定がまだ済んでいません。施設の管理者に伝えてください。',
    ai_bad_request: 'この施設では、まだ AI要約を使えません（AI の中継が対応していません）。',
    network: 'AI に届きませんでした。通信を確かめて、もう一度押してください。',
    timeout: 'AI の答えが時間内に届きませんでした。期間を短くしてもう一度押してください。',
    answer: 'AI が答えませんでした。時間をおいてもう一度押してください。'
  };

  /* su-ai へ送る。答えは {ok, status, data|detail} か {ok:false, error}。届かない時は例外（code 付き） */
  function send(body) {
    return loadAuth().then(function (A) {
      if (!A) { var e0 = new Error('noauth'); e0.code = 'network'; throw e0; }
      return Promise.resolve(A.check()).then(function (st) {
        if (!st || st.status !== A.STATUS.OK || (st.role !== 'admin' && st.role !== 'office')) return { ok: false, error: 'login' };
        var tm = null;
        var timer = new Promise(function (ok) { tm = setTimeout(function () { ok({ timeout: true }); }, AI_MS); });
        var call = Promise.resolve(A.client().functions.invoke('su-ai', { body: { purpose: C.PURPOSE, body: body } }));
        return Promise.race([call, timer]).then(function (r) {
          clearTimeout(tm);
          if (r && r.timeout) { var e1 = new Error('timeout'); e1.code = 'timeout'; throw e1; }
          if (r && r.error) {
            var ctx = r.error.context;
            return Promise.resolve(ctx && typeof ctx.json === 'function' ? ctx.json().catch(function () { return null; }) : null).then(function (d) {
              if (d && typeof d === 'object' && d.ok === false && typeof d.error === 'string') return d;
              var e2 = new Error('relay'); e2.code = 'network'; throw e2;
            });
          }
          return r ? r.data : null;
        });
      });
    });
  }

  function sameCtx(ctx) { return CUR && ctx && CUR.key === ctx.key && CUR.stamp === ctx.stamp; }

  function run(ctx) {
    var built = C.buildRequest({ key: ctx.key, name: ctx.name, kana: ctx.kana, alias: ctx.alias, dup: ctx.dup }, ctx.rows, ctx.others, ctx.staff);
    var my = ++GEN;
    if (!built.ok) {
      ST = { key: ctx.key, stamp: ctx.stamp, status: 'ng', msg: C.BUILD_MSG[built.error] || C.BUILD_MSG.mixed };
      refresh();
      return;
    }
    ST = { key: ctx.key, stamp: ctx.stamp, status: 'busy' };
    refresh();
    send(built.body).then(function (res) {
      if (my !== GEN || !sameCtx(ctx)) return;                 // 別の方・別の期間へ移った後の答えは捨てる
      var msg = null, items = null;
      if (!res || typeof res !== 'object') msg = FAIL_MSG.answer;
      else if (res.ok === false) msg = FAIL_MSG[res.error] || FAIL_MSG.answer;
      else if (!(res.status >= 200 && res.status < 300)) msg = FAIL_MSG.answer;
      else {
        var got = C.parseReply(res);
        var v = got ? C.verify(got, built.refs, built.dict) : { ok: false, reason: 'shape' };
        if (v.ok) items = v.items; else msg = C.REASON_MSG[v.reason] || C.REASON_MSG.shape;
      }
      ST = items ? { key: ctx.key, stamp: ctx.stamp, status: 'done', items: items }
                 : { key: ctx.key, stamp: ctx.stamp, status: 'ng', msg: msg };
      refresh();
    }, function (e) {
      if (my !== GEN || !sameCtx(ctx)) return;
      note(String(e && e.code || 'error'), e);
      ST = { key: ctx.key, stamp: ctx.stamp, status: 'ng', msg: FAIL_MSG[e && e.code] || FAIL_MSG.network };
      refresh();
    });
  }

  function md(d) { var p = String(d || '').split('-'); return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : ''; }

  /* 箱を作る。ctx = { key, name, kana, alias, dup, rows, others, staff（記入者の名前の文字列だけ）, stamp, nodeOf(row) } */
  function panel(ctx) {
    if (!C || !ctx || !ctx.key || role() === 'field') return null;
    if (!sameCtx(ctx)) { GEN++; }                               // 前の方の答えを待っていれば捨てる
    CUR = ctx;
    if (ST && (ST.key !== ctx.key || ST.stamp !== ctx.stamp)) ST = null;
    EL = build(ctx);
    return EL;
  }
  function build(ctx) {
    var w = root.document.createElement('section');
    w.className = 'sum hsum noprint';
    w.setAttribute('aria-label', 'AI要約');
    var lb = root.document.createElement('div');
    lb.className = 'lbl';
    lb.appendChild(root.document.createTextNode('AI要約（この方の記録だけで作る）'));
    var acts = root.document.createElement('div');
    acts.className = 'acts';
    var b = root.document.createElement('button');
    b.type = 'button';
    b.className = 'hsum-go';
    b.textContent = ST && ST.status === 'done' ? '作り直す' : 'この方の記録を要約する';
    b.disabled = !!(ST && ST.status === 'busy');
    b.addEventListener('click', function () { run(ctx); });
    acts.appendChild(b);
    lb.appendChild(acts);
    w.appendChild(lb);

    var bd = root.document.createElement('div');
    bd.className = 'body';
    if (!ST) {
      bd.className = 'body muted';
      bd.textContent = '押すと、この期間のこの方の記録だけを、氏名を伏せて AI へ送ります。文の後ろの日時を押すと元の記録へ移ります。';
    } else if (ST.status === 'busy') {
      bd.setAttribute('role', 'status');
      bd.textContent = '要約を作っています…';
    } else if (ST.status === 'ng') {
      bd.className = 'body hsum-ng';
      bd.setAttribute('role', 'alert');
      bd.textContent = ST.msg;
    } else {
      var ul = root.document.createElement('ul');
      ul.className = 'hsum-list';
      ST.items.forEach(function (it) {
        var li = root.document.createElement('li');
        li.appendChild(root.document.createTextNode(it.text));
        it.refs.forEach(function (r) {
          var jb = root.document.createElement('button');
          jb.type = 'button';
          jb.className = 'hsum-ref';
          var lab = (md(r.date) || '日付不明') + (r.time ? ' ' + r.time : '');
          jb.textContent = lab;
          jb.setAttribute('aria-label', lab + ' の元の記録へ移る');
          jb.addEventListener('click', function () {
            var n = ctx.nodeOf ? ctx.nodeOf(r.row) : null;
            if (!n) return;
            try { n.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { n.scrollIntoView(); }
            n.classList.remove('hsum-hit'); void n.offsetWidth; n.classList.add('hsum-hit');
            if (!n.hasAttribute('tabindex')) n.setAttribute('tabindex', '-1');
            try { n.focus({ preventScroll: true }); } catch (e2) { /* 焦点を移せなくても止めない */ }
          });
          li.appendChild(root.document.createTextNode(' '));
          li.appendChild(jb);
        });
        ul.appendChild(li);
      });
      bd.appendChild(ul);
      var nt = root.document.createElement('p');
      nt.className = 'muted hsum-note';
      nt.textContent = 'AI が作った要約です。日付・時刻・数値・薬の名前は元の記録と照らし合わせてあります。判断は元の記録で行ってください。';
      bd.appendChild(nt);
    }
    w.appendChild(bd);
    return w;
  }

  root.HoSum = { panel: panel, _state: function () { return ST; } };
})(typeof window !== 'undefined' ? window : this);
