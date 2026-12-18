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
 *
 * 返事（2026-12-12 本人指示）:
 *   - 出した要約の下に「役に立った」「違う所がある」を置く。違う所がある時は、文ごとに違う種類（日時・数値・薬名・人名・その他）を選んで送る
 *   - 共通 DB（統合 0196・ho_sum_fb_put）へ送るのは、返事と種類ごとの文の数だけ。文・文の番号・入居者・記録の日付は送らない。1つの要約に1回だけ
 *   - 照合を厳しくする種類は、共通 DB の「直近30日に違うと言われた種類」（ho_sum_fb_get）と、この画面で違うと返した種類（メモリだけ）を合わせる。
 *     共通 DB を読めない時（15秒の時間切れを含む）は全部の種類を厳しくする（甘い側に倒さない）。厳しくする種類は AI への指示にも足す（HoSumCalc.buildRequest の opt）
 *   - 違うと返した時は（送れなくても）、出ている要約をその種類を厳しくしてもう一度確かめ、通らなければ要約を下げる
 *   - 管理者には、返事の回数（直近30日）を箱の中に1行で出す
 *
 * 元を必ず読む・元を開いた割合（2026-12-18 本人指示）:
 *   - 元の記録に決まった語（転倒・発熱・受診・薬の変更など・HoSumCalc.mustRead）があれば、要約の上に「元を必ず読む」の印と、その記録へ移るボタンを出す
 *   - 印の記録を全部開くまで、この要約は「未読」のまま（既読はメモリだけ・端末に残さない）
 *   - 要約を出した回数・元を開いた回数（要約ごとに1回）・印のあった回数・そのうち既読になった回数を、端末の中で月ごとに数える
 *     （鍵 hosum_open_stats・残すのは「年-月」と数だけ・氏名・番号・記録の日付・要約の文は残さない・どこへも送らない）
 *   - 管理者（ログインの役割が admin）にだけ、この端末の月ごとの数を箱の中に出す
 */
(function (root) {
  'use strict';
  var C = root.HoSumCalc;
  var AI_MS = 150000;
  var ST = null;       // { key, stamp, status:'busy'|'done'|'ng', items, msg }
  var GEN = 0;         // 送った回の番号（答えが届いた時に、今の回かを見る）
  var CUR = null;      // 今出している箱の ctx（key・stamp）
  var EL = null;       // 今出している箱（状態が変わった時に、この箱だけを描き直す＝記録の並びと位置を動かさない）
  var LOCAL = {};      // この画面で違うと返した種類（{氏名の正規化キー: {date:true, …}}・メモリだけ・端末に残さない）
  var FB_DAYS = 30;
  var RPC_MS = 15000;  // 返事の読み書きの時間切れ（返らない時に要約・ボタンが止まったままにならないように）
  var ADMIN = null;    // ログインの役割が管理者か（null=まだ確かめていない）。数を出すかだけに使う
  var ROLE_BUSY = false;
  var STATS_OPEN = false; // 管理者の数の欄を開いているか（メモリだけ）

  function refresh() {
    if (!CUR || !EL || !EL.parentNode) return;
    var n = build(CUR);
    if (n) { EL.parentNode.replaceChild(n, EL); EL = n; }
  }

  function role() { try { return root.localStorage.getItem('su_device_role'); } catch (e) { return null; } }
  /* 月ごとの数に1つ足す（端末の中だけ・数だけ）。書けなくても止めない */
  function bump(month, field) {
    if (role() === 'field') return;
    try {
      var ls = root.localStorage;
      var next = C.statsAdd(ls.getItem(C.STATS_KEY), month, field);
      if (next) ls.setItem(C.STATS_KEY, next);
    } catch (e) { note('元を開いた数', e); }
  }
  function statsRaw() { try { return root.localStorage.getItem(C.STATS_KEY); } catch (e) { return null; } }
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
        ADMIN = !!(st && st.status === A.STATUS.OK && st.role === 'admin');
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

  /* 返事の関数を呼ぶ（事務所・管理者としてログインしている時だけ）。→ data か例外 */
  function rpc(name, args) {
    return loadAuth().then(function (A) {
      if (!A) throw new Error('noauth');
      return Promise.resolve(A.check()).then(function (st) {
        if (!st || st.status !== A.STATUS.OK || (st.role !== 'admin' && st.role !== 'office')) throw new Error('login');
        var tm = null;
        var timer = new Promise(function (ok) { tm = setTimeout(function () { ok({ timeout: true }); }, RPC_MS); });   // 断らずに印で返す（後から残る例外を作らない）
        return Promise.race([Promise.resolve(A.client().rpc(name, args)), timer]).then(function (r) {
          clearTimeout(tm);
          if (r && r.timeout) { var e0 = new Error('timeout'); e0.code = 'timeout'; throw e0; }
          if (!r || r.error || !r.data || typeof r.data !== 'object' || r.data.ok !== true) {
            var e = new Error('rpc'); e.code = r && r.data && typeof r.data.error === 'string' ? r.data.error : 'rpc'; throw e;
          }
          return r.data;
        });
      });
    });
  }
  /* 厳しくする種類と管理者の回数を読む。読めない時は strict を null（全部の種類を厳しく）にして返す（例外は外に出さない） */
  function fbGet() {
    return rpc('ho_sum_fb_get', { p_days: FB_DAYS }).then(function (d) {
      var strict = Array.isArray(d.strict) ? d.strict.filter(function (k) { return !!C.FB_LABEL[k]; }) : null;
      var line = d.counts ? C.countsLine(d.counts, d.days) : null;
      return { strict: strict, line: line };
    }, function (e) { note('返事の読み取り', e); return { strict: null, line: null }; });
  }
  function strictNames(set) { return C.FB_KINDS.filter(function (k) { return set[k]; }).map(function (k) { return C.FB_LABEL[k]; }); }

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
    var fb = null, set = null;
    /* 先に厳しくする種類を読み（時間切れあり・読めない時は全部厳しく）、AI への指示にも同じ種類を足してから送る */
    fbGet().then(function (f) {
      if (my !== GEN || !sameCtx(ctx)) return null;
      fb = f; set = C.strictSet(fb.strict, LOCAL[ctx.key]);
      built = C.buildRequest({ key: ctx.key, name: ctx.name, kana: ctx.kana, alias: ctx.alias, dup: ctx.dup }, ctx.rows, ctx.others, ctx.staff, { strict: set });
      if (!built.ok) return { ok: false, error: 'build', why: built.error };
      return send(built.body);
    }).then(function (res) {
      if (my !== GEN || !sameCtx(ctx)) return;                 // 別の方・別の期間へ移った後の答えは捨てる
      var msg = null, items = null;
      if (res && res.ok === false && res.error === 'build') {
        ST = { key: ctx.key, stamp: ctx.stamp, status: 'ng', msg: C.BUILD_MSG[res.why] || C.BUILD_MSG.mixed };
        refresh();
        return;
      }
      if (!res || typeof res !== 'object') msg = FAIL_MSG.answer;
      else if (res.ok === false) msg = FAIL_MSG[res.error] || FAIL_MSG.answer;
      else if (!(res.status >= 200 && res.status < 300)) msg = FAIL_MSG.answer;
      else {
        var got = C.parseReply(res);
        var v = got ? C.verify(got, built.refs, built.dict, { strict: set }) : { ok: false, reason: 'shape' };
        if (v.ok) items = v.items;
        else msg = (C.REASON_MSG[v.reason] || C.REASON_MSG.shape) + (v.strict ? (Array.isArray(fb.strict) ? STRICT_TAIL : STRICT_TAIL_ALL) : '');
      }
      ST = items ? { key: ctx.key, stamp: ctx.stamp, status: 'done', items: items, got: got, refs: built.refs, dict: built.dict,
                     strict: set, srvOk: Array.isArray(fb.strict), line: fb.line, fb: null, picks: [],
                     must: C.mustRead(ctx.rows), mustOpen: [], opened: false, mustDone: false, month: C.monthOf(new Date()) }
                 : { key: ctx.key, stamp: ctx.stamp, status: 'ng', msg: msg };
      if (items) { bump(ST.month, 's'); if (ST.must.length) bump(ST.month, 'ms'); }
      refresh();
    }, function (e) {
      if (my !== GEN || !sameCtx(ctx)) return;
      note(String(e && e.code || 'error'), e);
      ST = { key: ctx.key, stamp: ctx.stamp, status: 'ng', msg: FAIL_MSG[e && e.code] || FAIL_MSG.network };
      refresh();
    });
  }

  var STRICT_TAIL = '（前に「違う所がある」と返された種類のため、照合を厳しくしています）';
  var STRICT_TAIL_ALL = '（返事の記録を読めなかったため、全部の種類で照合を厳しくしています）';

  /* 返事を送る。verdict 'good' | 'wrong'。送る前に形を確かめ、違う時は送らない */
  function sendFb(ctx, verdict) {
    var cur = ST;
    if (!cur || cur.status !== 'done' || cur.fb === 'sending' || cur.fb === 'sent') return;
    var picks = verdict === 'wrong' ? cur.picks.filter(function (k) { return !!k; }) : [];
    var pl = C.fbPayload(verdict, verdict === 'wrong' ? picks : null);
    if (!pl) { cur.fbMsg = '違う文を1つ以上選び、違う種類を選んでから「送る」を押してください。'; refresh(); return; }
    cur.fbKind = verdict;
    if (verdict === 'wrong') {                                  // 送れなくても、この画面では次から厳しくする（甘い側に倒さない）
      var lc = LOCAL[ctx.key] || (LOCAL[ctx.key] = {});
      picks.forEach(function (k) { lc[k] = true; });
    }
    cur.fb = 'sending'; cur.fbMsg = null; refresh();
    var my = GEN;
    rpc('ho_sum_fb_put', { p_verdict: pl.verdict, p_kinds: pl.kinds }).then(function () {
      return fbGet().then(function (fb) { return fb; }, function () { return null; });
    }).then(function (fb) {
      if (my !== GEN || ST !== cur) return;
      cur.fb = 'sent';
      if (fb && fb.line) cur.line = fb.line;
      if (verdict === 'wrong') recheck(ctx, cur, fb);
      refresh();
    }, function (e) {
      if (my !== GEN || ST !== cur) return;
      note('返事の送信', e);
      cur.fb = verdict === 'wrong' ? 'pick' : null;
      cur.fbMsg = e && e.message === 'login' ? '返事は、事務所・管理者としてログインしている時だけ送れます。'
        : e && e.code === 'limit' ? '今日の返事の回数の上限に達しました。明日もう一度押してください。'
        : '返事を送れませんでした。通信を確かめて、もう一度押してください。';
      // 送れなくても、出ている要約は厳しくして確かめ直す（反証レビュー指摘2）。下げた時は返事の欄が消えるので、「もう一度押して」を含まない文を渡す
      if (verdict === 'wrong') recheck(ctx, cur, null, e && e.message === 'login' ? '返事は送れませんでした（事務所・管理者としてのログインが要ります）。'
        : e && e.code === 'limit' ? '今日の返事の回数の上限に達したため、返事は送れませんでした。'
        : '通信できず、返事を送れませんでした。');
      refresh();
    });
  }
  /* 違うと返した後: 出ている要約を、違うと言われた種類を厳しくしてもう一度確かめ、通らなければ下げる */
  function recheck(ctx, cur, fb, failMsg) {
    var set = C.strictSet(fb && Array.isArray(fb.strict) ? fb.strict : (cur.srvOk ? [] : null), LOCAL[ctx.key]);
    C.FB_KINDS.forEach(function (k) { if (cur.strict && cur.strict[k]) set[k] = true; });
    var v = C.verify(cur.got, cur.refs, cur.dict, { strict: set });
    cur.strict = set;
    if (!v.ok) {
      ST = { key: cur.key, stamp: cur.stamp, status: 'ng',
             msg: (failMsg ? failMsg + ' この画面では、' : '返事を受け取りました。')
               + '違うと返された種類の照合を厳しくしてもう一度確かめたところ通らなかったため、要約を下げました。もう一度押すと、厳しい照合で作り直します。' };
    }
  }

  /* 元の記録へ移る。移れた時だけ、要約ごとに1回「元を開いた」と数え、印の記録なら開いた印を付ける */
  function openRow(ctx, row) {
    var n = ctx.nodeOf ? ctx.nodeOf(row) : null;
    if (!n) return false;
    try { n.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { n.scrollIntoView(); }
    n.classList.remove('hsum-hit'); void n.offsetWidth; n.classList.add('hsum-hit');
    if (!n.hasAttribute('tabindex')) n.setAttribute('tabindex', '-1');
    try { n.focus({ preventScroll: true }); } catch (e2) { /* 焦点を移せなくても止めない */ }
    var cur = ST;
    if (cur && cur.status === 'done' && sameCtx(ctx)) {
      var ch = false;
      if (!cur.opened) { cur.opened = true; bump(cur.month, 'o'); }
      (cur.must || []).forEach(function (m, i) { if (m.row === row && !cur.mustOpen[i]) { cur.mustOpen[i] = true; ch = true; } });
      if (ch && !cur.mustDone && cur.must.length && cur.must.every(function (m, i) { return !!cur.mustOpen[i]; })) {
        cur.mustDone = true; bump(cur.month, 'md');
      }
      if (ch) refresh();
    }
    return true;
  }
  function mustLeft(cur) { var k = 0; (cur.must || []).forEach(function (m, i) { if (!cur.mustOpen[i]) k++; }); return k; }
  /* 要約の上の「元を必ず読む」の印。色だけにせず、文字で「未読」「既読」を出す */
  function mustBox(ctx) {
    var cur = ST;
    var f = root.document.createElement('div');
    f.className = 'hsum-must';
    var labels = [];
    cur.must.forEach(function (m) { m.labels.forEach(function (l) { if (labels.indexOf(l) < 0) labels.push(l); }); });
    var h = root.document.createElement('p');
    h.className = 'hsum-must-h';
    h.textContent = '⚠ 元を必ず読む（' + labels.join('・') + '）';
    f.appendChild(h);
    var left = mustLeft(cur);
    var s = root.document.createElement('p');
    s.className = 'hsum-must-st';
    s.setAttribute('role', 'status');
    s.textContent = left ? '未読: 次の記録は要約ではなく元の記録で読んでください。全部開くまで、この要約は既読になりません（あと ' + left + ' 件）。'
      : '既読: 印の記録を全部開きました。';
    f.appendChild(s);
    var row = root.document.createElement('div');
    row.className = 'hsum-must-list';
    cur.must.forEach(function (m, i) {
      var b = root.document.createElement('button');
      b.type = 'button';
      b.className = 'hsum-must-go';
      var lab = (md(m.date) || '日付不明') + (m.time ? ' ' + m.time : '') + ' ' + m.labels.join('・');
      b.textContent = (cur.mustOpen[i] ? '✓ 開いた ' : '開く ') + lab;
      b.setAttribute('aria-label', lab + ' の元の記録を開く' + (cur.mustOpen[i] ? '（開いた）' : '（まだ開いていない）'));
      b.addEventListener('click', function () { openRow(ctx, m.row); });
      row.appendChild(b);
    });
    f.appendChild(row);
    return f;
  }
  /* 管理者にだけ出す、この端末の月ごとの数 */
  function statsBox() {
    var rows = C.statsRows(statsRaw());
    var d = root.document.createElement('details');
    d.className = 'hsum-stats';
    if (STATS_OPEN) d.setAttribute('open', '');                 // 描き直しても開いたまま（印のボタンを押すたびに閉じないように）
    var sm = root.document.createElement('summary');
    var mk = root.document.createElement('span');
    mk.className = 'hsum-stats-mk';
    mk.setAttribute('aria-hidden', 'true');
    mk.textContent = STATS_OPEN ? '▾ ' : '▸ ';
    sm.appendChild(mk);
    sm.appendChild(root.document.createTextNode('管理者向け: 要約の後に元の記録を開いた割合（この端末の分・月ごと）'));
    d.appendChild(sm);
    d.addEventListener('toggle', function () { STATS_OPEN = !!d.open; mk.textContent = STATS_OPEN ? '▾ ' : '▸ '; });
    if (!rows.length) {
      var e = root.document.createElement('p');
      e.className = 'muted hsum-note';
      e.textContent = 'この端末では、まだ要約を出していません。';
      d.appendChild(e);
    } else {
      var ul = root.document.createElement('ul');
      ul.className = 'hsum-stats-list';
      rows.forEach(function (r) { var li = root.document.createElement('li'); li.textContent = r.text; ul.appendChild(li); });
      d.appendChild(ul);
    }
    var nt = root.document.createElement('p');
    nt.className = 'muted hsum-note';
    nt.textContent = '数はこの端末の中だけで数えています（氏名・記録は残していません・どこへも送っていません）。「元を開いた」は、要約の日時のボタンか「元を必ず読む」のボタンで元の記録へ移った回数です（要約ごとに1回）。'
      + '作り直した要約・照合で下げた要約も1回と数え、ボタンを使わずに下の記録を読んだ分は数えないため、元を開いた割合と既読の回数は、実際より少なめに出ることがあります。';
    d.appendChild(nt);
    return d;
  }
  /* 箱を出すたびに、ログインの部品が既に読み込まれていれば役割を確かめ直す（部品を新しく読みには行かない・同時には1本だけ）。
     別のタブでアカウントを替えた・2段階認証を済ませた時も、次に箱を出した時に合わせる。確かめられない時は出さない側に倒す */
  function askRole() {
    if (ROLE_BUSY || !root.SUAuth) return;
    ROLE_BUSY = true;
    var done = function (v) { ROLE_BUSY = false; var ch = ADMIN !== v; ADMIN = v; if (ch) refresh(); };
    try {
      var A = root.SUAuth;
      Promise.resolve(A.check()).then(function (st) {
        done(!!(st && A.STATUS && st.status === A.STATUS.OK && st.role === 'admin'));
      }, function (e) { note('役割の確かめ', e); done(false); });
    } catch (e) { note('役割の確かめ', e); done(false); }
  }

  function md(d) { var p = String(d || '').split('-'); return p.length === 3 ? Number(p[1]) + '/' + Number(p[2]) : ''; }

  /* 箱を作る。ctx = { key, name, kana, alias, dup, rows, others, staff（記入者の名前の文字列だけ）, stamp, nodeOf(row) } */
  function panel(ctx) {
    if (!C || !ctx || !ctx.key || role() === 'field') return null;
    if (!sameCtx(ctx)) { GEN++; }                               // 前の方の答えを待っていれば捨てる
    CUR = ctx;
    if (ST && (ST.key !== ctx.key || ST.stamp !== ctx.stamp)) ST = null;
    EL = build(ctx);
    askRole();
    return EL;
  }
  /* 返事の欄。違う所がある時は、文ごとに種類を選ぶ欄を ul の各行へ足す */
  function fbBox(ctx, ul) {
    var cur = ST;
    var f = root.document.createElement('div');
    f.className = 'hsum-fb';
    if (cur.fb === 'sent') {
      f.setAttribute('role', 'status');
      f.textContent = '返事を受け取りました。返事は回数だけを数え、要約の文は送っていません。'
        + (C.FB_KINDS.some(function (k) { return LOCAL[ctx.key] && LOCAL[ctx.key][k]; }) ? '違うと返された種類は、次から照合を厳しくします。' : '');
      return f;
    }
    if (cur.fb === 'pick' || (cur.fb === 'sending' && cur.fbKind === 'wrong')) {
      Array.prototype.forEach.call(ul.children, function (li, i) {
        var sel = root.document.createElement('select');
        sel.className = 'hsum-pick';
        sel.setAttribute('aria-label', (i + 1) + '番目の文の違う所');
        [['', '合っている']].concat(C.FB_KINDS.map(function (k) { return [k, C.FB_LABEL[k] + 'が違う']; })).forEach(function (o) {
          var op = root.document.createElement('option');
          op.value = o[0]; op.textContent = o[1];
          if ((cur.picks[i] || '') === o[0]) op.selected = true;
          sel.appendChild(op);
        });
        sel.value = cur.picks[i] || '';
        sel.disabled = cur.fb === 'sending';
        sel.addEventListener('change', function () { cur.picks[i] = C.FB_LABEL[sel.value] ? sel.value : ''; });
        li.appendChild(root.document.createTextNode(' '));
        li.appendChild(sel);
      });
      var hint = root.document.createElement('p');
      hint.className = 'hsum-fb-q';
      hint.textContent = '違う文の右で、違う種類を選んでから「送る」を押してください。送るのは種類ごとの数だけです。';
      f.appendChild(hint);
      f.appendChild(fbBtn('送る', cur.fb === 'sending', function () { sendFb(ctx, 'wrong'); }));
      f.appendChild(fbBtn('やめる', cur.fb === 'sending', function () { cur.fb = null; cur.picks = []; cur.fbMsg = null; refresh(); }));
    } else if (cur.fb === 'sending') {
      f.setAttribute('role', 'status');
      f.textContent = '返事を送っています…';
    } else {
      var q = root.document.createElement('span');
      q.className = 'hsum-fb-q';
      q.textContent = 'この要約は:';
      f.appendChild(q);
      f.appendChild(fbBtn('役に立った', false, function () { sendFb(ctx, 'good'); }));
      f.appendChild(fbBtn('違う所がある', false, function () { cur.fb = 'pick'; cur.fbKind = 'wrong'; cur.picks = []; cur.fbMsg = null; refresh(); }));
    }
    if (cur.fbMsg) {
      var m = root.document.createElement('p');
      m.className = 'hsum-ng';
      m.setAttribute('role', 'alert');
      m.textContent = cur.fbMsg;
      f.appendChild(m);
    }
    return f;
  }
  function fbBtn(label, disabled, onClick) {
    var b = root.document.createElement('button');
    b.type = 'button';
    b.className = 'hsum-fb-btn';
    b.textContent = label;
    b.disabled = !!disabled;
    b.addEventListener('click', onClick);
    return b;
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
      if (ST.must && ST.must.length) bd.appendChild(mustBox(ctx));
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
          jb.addEventListener('click', function () { openRow(ctx, r.row); });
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
      var on = strictNames(ST.strict || {});
      if (!ST.srvOk || on.length) {
        var sn = root.document.createElement('p');
        sn.className = 'muted hsum-note hsum-strict';
        sn.textContent = !ST.srvOk ? '返事の記録を読めなかったため、全部の種類（日時・数値・薬名・人名・その他）で照合を厳しくしています。'
          : '前に「違う所がある」と返された種類（' + on.join('・') + '）は、照合を厳しくしています。';
        bd.appendChild(sn);
      }
      bd.appendChild(fbBox(ctx, ul));
      if (ST.line) {
        var al = root.document.createElement('p');
        al.className = 'muted hsum-note hsum-admin';
        al.textContent = '管理者向け: ' + ST.line;
        bd.appendChild(al);
      }
    }
    w.appendChild(bd);
    if (ADMIN) w.appendChild(statsBox());
    return w;
  }

  root.HoSum = { panel: panel, _state: function () { return ST; }, _local: function () { return LOCAL; }, _admin: function () { return ADMIN; } };
})(typeof window !== 'undefined' ? window : this);
