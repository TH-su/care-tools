/* su-res-event.js — 各画面の「出来事から届いた変更 n件」の帯と、確定・見送りの記録（2026-12-23 本人指示・文と位置は仮置き）
 *
 * 入居者マスタの「📅 出来事を入れる」の窓（rm-event.js）で入れた出来事（入院・退院）を共通 DB（統合 0249）から読み、
 * この画面に届いた変更の候補を「今」と「候補」を並べて出す。［確定］は画面の今ある保存の口で値を変えてから記録し、［見送り］は記録だけ残す。
 * どの出来事をどの画面に届けるか・候補の文は res-event-calc.js の表（ここには書かない）。
 *
 *   SUResEvent.mount({
 *     page: 'care-schedule',            // res-event-calc.js の TARGETS の page
 *     after: 要素,                       // 帯を置く場所（この要素のすぐ後）
 *     who: function (rid) { return { name, room } か null },   // 画面の名簿（メモリ）から氏名を引く
 *     adapters: { 届け先: { fresh: function (ev) → 約束（true／false）,       // 無くてもよい。［確定］を押した時に、今の値を保存先から取り直す（false なら変えない）
 *                           state: function (ev, list) → { now, want, same, block } か約束,   // same＝もう候補のとおり・block＝今は確定できない理由
 *                           apply: function (ev, list) → 約束（{ ok, msg }） } },              // 画面の今ある保存の口を呼ぶ。無い届け先は「確かめた」の記録だけ
 *     auth: function () → 約束（ログインの部品を読み終えたら終わる）,                      // 無ければこの部品が読む
 *     dock: true,                       // 画面全体が固定の並び（週間計画）では、左下に浮かせて出す（盤面・見出しの位置を変えない）
 *     jump: true,                       // この画面の住所に番号を付けて、その方を開くリンクを出す（受診連絡・事故報告書）
 *     onList: function (list) {…}       // 一覧を読めた・読み直した時（体重の量る対象など）。読めない・使えない時は null
 *   }) → { refresh, repaint, list }
 *
 * ★自動では書き換えない。値が変わるのは人が［確定］を押した時だけ。同じ確定を2回押しても二重に変えない（押すたびに今の値を見る）。
 * ★画面の変更が成功してから記録する。変更に失敗したら記録しない。記録だけ失敗した時は「記録だけ残せていません」と出し、もう一度押せる。
 * ★押す直前に一覧を読み直し、取り消された・ほかの方が決めた・後の出来事で不要になった分は変更しない。
 * ★使うのは事務所の端末で、事務所・管理者としてログインしていると確かめられた時だけ（最後の判定は共通 DB）。現場の端末では読まない・出さない。
 * ★氏名は画面の中だけ（共通 DB とやり取りするのは番号・種類・日付・届け先・確定／見送りだけ）。端末・URL・console に残さない。外部の AI へ送らない。
 * ★口がまだ無い（0249 の前）・読めない時は帯を出さないだけで、画面の動きは変えない。例外を外に出さない。画面だけで印刷しない（su-res-event.css）。
 * 試験は check/unit/su_res_event_test.js・check/res_event_e2e.mjs
 */
(function () {
  'use strict';
  if (window.SUResEvent) return;
  var CALL_MS = 20000, AGAIN_MS = 60000;

  function C() { return window.ResEventCalc; }
  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return true; } }
  function hasLogin() {
    try { for (var i = 0; i < localStorage.length; i++) if (/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i) || '')) return true; } catch (e) { /* 読めなければ無い */ }
    return false;
  }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('出来事の変更: ' + where, e && (e.code || e.message) || e); } catch (x) { /* 記録できなくても止めない */ }
  }
  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883' || c === 'PGRST205' || c === '42P01'; }
  function el(tag, cls, s) { var n = document.createElement(tag); if (cls) n.className = cls; if (s != null) n.textContent = s; return n; }

  /* ログインの部品を読む（貼り薬カレンダーの patch-marks.js と同じ形。読み込み中の札があれば待つ・2重に読まない） */
  function has(re) { return Array.prototype.some.call(document.scripts, function (s) { return re.test(s.getAttribute('src') || ''); }); }
  function load(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = function () { ok(); }; s.onerror = function () { ng(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  function wait(ready) {
    return new Promise(function (ok, ng) { var n = 0; (function tick() { if (ready()) return ok(); if (++n > 100) return ng(new Error('timeout')); setTimeout(tick, 100); })(); });
  }
  function authLoad() {
    if (window.SUAuth) return Promise.resolve();
    var p = window.supabase ? Promise.resolve() : (has(/^supabase-js-/) ? wait(function () { return !!window.supabase; }) : load('supabase-js-2.112.4.js'));
    return p.then(function () {
      if (window.SUAuth) return null;
      return has(/^su-auth\.js/) ? wait(function () { return !!window.SUAuth; }) : load('su-auth.js?v=2026-11-21');
    });
  }
  function withTime(p) {
    var tm = null;
    return Promise.race([Promise.resolve(p), new Promise(function (ok, ng) { tm = setTimeout(function () { var e = new Error('時間切れ'); e.code = 'timeout'; ng(e); }, CALL_MS); })])
      .then(function (r) { clearTimeout(tm); return r; }, function (e) { clearTimeout(tm); throw e; });
  }
  /* 共通 DB の口を呼ぶ道具。auth はログインの部品を読む約束を返す関数（無ければこの部品の物） */
  function maker(auth) {
    return function (name, args) {
      return withTime(Promise.resolve((auth || authLoad)()).then(function () { return window.SUAuth.client().rpc(name, args || {}); })).then(function (r) {
        if (r && r.error) throw r.error;
        return r ? r.data : null;
      });
    };
  }
  /* 使ってよいか: 'ok'（事務所・管理者）・'no'（使えない）・'ng'（確かめられない）。admin かも返す */
  function check(auth) {
    if (isField() || !hasLogin()) return Promise.resolve({ st: 'no' });
    return withTime(Promise.resolve((auth || authLoad)()).then(function () { return window.SUAuth.check(); })).then(function (s) {
      var A = window.SUAuth;
      if (isField()) return { st: 'no' };
      if (!s || s.status === A.STATUS.ERROR) return { st: 'ng' };
      return s.status === A.STATUS.OK && (s.role === 'office' || s.role === 'admin') ? { st: 'ok', admin: s.role === 'admin' } : { st: 'no' };
    });
  }

  function whoText(who, rid, ev) {
    var w = null; try { w = who ? who(rid) : null; } catch (e) { note('名簿', e); }
    /* 退去にした後は、画面の名簿（在籍の方だけ）から外れる（先の日付の退去では、まだ在籍のことがある） */
    if ((!w || !w.name) && ev && C().isGone(ev.kind)) return '（この画面の名簿にいない方・No.' + rid + '。氏名は入居者マスタで見られます）';
    if (!w || !w.name) return '（名簿で見つかりません・No.' + rid + '）';
    return (w.room ? w.room + '　' : '') + w.name;
  }

  /* 1つの届け先を決める（帯と入居者マスタの窓が使う）。
     o: { rpc, alive(), adapters, reload()→一覧（ResEventCalc.normList の形）の約束 }
     答え { ok, msg, list }。変更は「一覧の読み直し → 今の値 → 画面の保存の口 → 記録」の順 */
  function decide(o, evId, target, what) {
    var K = C(), changed = false, cur = null;
    var gone = { ok: false, msg: '' };
    function stop(msg, extra) { var r = { ok: false, msg: msg, list: cur }; if (extra) r.noted = extra; return r; }
    return o.reload().then(function (list) {
      cur = list;
      if (!o.alive()) return gone;
      if (!list) return stop('確かめられませんでした。通信を確かめて、もう一度押してください。');
      var ev = null; list.rows.forEach(function (r) { if (r.id === evId) ev = r; });
      if (!ev || ev.targets.indexOf(target) < 0) return stop('この出来事は取り消されています。');
      var s = K.stateOf(ev, target, list.today);
      if (s === 'done' || s === 'skip') return stop(K.errText({ error: 'decided', who: ev.marks[target].who, state: s }));
      if (s === 'sup' && what === 'done') return stop(K.errText({ error: 'superseded' }));
      if (s === 'wait' && what === 'done') return stop('まだ確定できません。' + K.md(ev.day) + 'になったら押せます。');
      var ad = o.adapters && o.adapters[target];
      var step = Promise.resolve(null);
      if (what === 'done' && ad) {
        step = Promise.resolve(ad.fresh ? ad.fresh(ev) : true).then(function (f) {
          return f === true ? ad.state(ev, list) : { block: '今の値を読み直せませんでした。何も変えていません。通信を確かめて、もう一度押してください。' };
        }).then(function (v) {
          if (!o.alive()) return { __stop: gone };
          if (v && v.block) return { __stop: stop(v.block) };
          if (v && (v.same || v.rec)) return null;   // rec＝この画面では値を変えず、確かめた記録だけ
          return Promise.resolve(ad.apply(ev, list)).then(function (r) {
            if (!r || r.ok !== true) return { __stop: stop(r && r.msg || '変更できませんでした。もう一度押してください。') };
            changed = true;
            return null;
          });
        });
      }
      return step.then(function (x) {
        if (x && x.__stop) return x.__stop;
        /* 画面の値を変えた後は、端末の用途が変わっていても記録まで済ませる（変えたのに記録が無い、を作らない） */
        if (!changed && !o.alive()) return gone;
        return o.rpc('res_event_mark', { p_event: evId, p_target: target, p_state: what }).then(function (d) {
          if (d && d.ok === true) return { ok: true, msg: K.labelOf(ev.kind, target) + 'を「' + K.MARKS[what] + '」にしました。', list: cur };
          return stop((changed ? '画面の変更は済みましたが、記録は残せていません。' : '') + K.errText(d));
        }, function (e) {
          note('記録', e);
          return stop(changed ? '画面の変更は済みましたが、記録だけ残せていません。もう一度押してください（同じ変更は二重になりません）。'
            : '記録を残せませんでした。通信を確かめて、もう一度押してください。');
        });
      });
    }).then(null, function (e) {
      note('確定', e);
      return stop('変更できませんでした。通信を確かめて、もう一度押してください。');
    });
  }

  /* 変更の候補の行を並べる（帯と入居者マスタの窓が同じ見た目で使う）。
     o: { items, who, adapters, today, busy, onAct(evId, target, what), extra(item) → 要素か null, links: 開く画面を出すか } */
  function drawItems(box, o) {
    var K = C(), jobs = [];
    var ul = el('ul', 'sue-list');
    o.items.forEach(function (it) {
      var ev = it.ev, t = it.target, wait = it.state === 'wait';
      var li = el('li', 'sue-row'); li.setAttribute('data-ev', String(ev.id)); li.setAttribute('data-target', t);
      var hd = el('div', 'sue-hd');
      hd.appendChild(el('b', 'sue-who', whoText(o.who, ev.rid, ev)));
      hd.appendChild(el('span', 'sue-ev', K.evText(ev)));
      hd.appendChild(el('span', 'sue-tg', K.labelOf(ev.kind, t)));
      li.appendChild(hd);
      var cmp = el('div', 'sue-cmp');
      var a = el('p', 'sue-now'); a.appendChild(el('span', 'sue-k', '今')); var av = el('span', 'sue-v', '…'); a.appendChild(av);
      var b = el('p', 'sue-want'); b.appendChild(el('span', 'sue-k', '候補')); var bv = el('span', 'sue-v', K.wantText(ev, t)); b.appendChild(bv);
      cmp.appendChild(a); cmp.appendChild(b); li.appendChild(cmp);
      var ft = el('div', 'sue-ft');
      var ok = el('button', 'sue-btn sue-ok', '確定'), no = el('button', 'sue-btn', '見送り');
      var nm = whoText(o.who, ev.rid, ev) + ' ' + K.KINDS[ev.kind].label + ' ' + K.labelOf(ev.kind, t);
      [[ok, 'done', '確定'], [no, 'skip', '見送り']].forEach(function (x) {
        x[0].type = 'button'; x[0].disabled = !!o.busy || (x[1] === 'done' && wait);
        x[0].setAttribute('aria-label', x[2] + '：' + nm); x[0].setAttribute('data-act', x[1]);
        x[0].addEventListener('click', function () { o.onAct(ev.id, t, x[1]); });
      });
      ft.appendChild(ok); ft.appendChild(no);
      var href = o.links || o.jump ? K.linkOf(t, ev.rid) : '';
      if (href && o.jump) { var jp = el('a', 'sue-link', 'この方の' + K.TARGETS[t].label + 'を開く'); jp.href = href; ft.appendChild(jp); }
      else if (href) { var ln = el('a', 'sue-link', K.TARGETS[t].label + 'を開く'); ln.href = href; ln.target = '_blank'; ln.rel = 'noopener'; ft.appendChild(ln); }
      if (wait) ft.appendChild(el('span', 'sue-wait', K.md(ev.day) + 'になったら確定できます'));
      li.appendChild(ft);
      var ex = null; try { ex = o.extra ? o.extra(it) : null; } catch (e) { note('行の足し', e); }
      if (ex && ex.getAttribute('data-before')) li.insertBefore(ex, ft); else if (ex) li.appendChild(ex);   // 先に入れてから押す欄は、ボタンの上に置く
      ul.appendChild(li);
      /* 今の値は画面の名簿・予定から（通信が要る届け先は後から入る） */
      var ad = o.adapters && o.adapters[t];
      if (!ad) { av.textContent = K.nowText(ev, t) || '画面を開いて確かめてください'; return; }
      jobs.push(Promise.resolve().then(function () { return ad.state(ev, o.list); }).then(function (v) {
        av.textContent = v && v.now || '—';
        if (v && v.want) bv.textContent = v.want;
        if (v && v.same) { li.className += ' sue-same'; bv.textContent += v.sameText || '（もう候補のとおりです。［確定］で確かめた記録だけ残ります）'; }
        if (v && v.block) { ok.disabled = true; ft.appendChild(el('span', 'sue-wait', v.block)); }
      }, function (e) { note('今の値', e); av.textContent = '読めませんでした'; }));
    });
    box.appendChild(ul);
    return Promise.all(jobs);
  }

  function mount(o) {
    var none = { refresh: function () { return Promise.resolve(null); }, repaint: function () {}, list: function () { return null; } };
    if (!o || !o.after || !o.after.parentNode || !C()) return none;
    var gen = 0, list = null, open = false, busy = false, msg = '', ngMsg = false, lastAt = 0, running = null, later = '';
    var rpc = maker(o.auth);
    var box = el('section', o.dock ? 'sue-band sue-dock' : 'sue-band'); box.id = 'suResEvent'; box.hidden = true; box.setAttribute('aria-label', '出来事から届いた変更');
    o.after.parentNode.insertBefore(box, o.after.nextSibling);

    function tell(l) { try { if (o.onList) o.onList(l); } catch (e) { note('一覧の後', e); } }
    function purge() { gen++; list = null; busy = false; msg = ''; open = false; running = null; paint(); tell(null); }

    function paint() {
      try {
        var K = C(), items = list && !isField() ? K.pageItems(list, o.page) : [];
        var act = document.activeElement, keep = act && box.contains(act) ? { ev: act.closest('.sue-row') && act.closest('.sue-row').getAttribute('data-ev'), top: act.classList.contains('sue-tgl') } : null;
        box.textContent = '';
        /* 固定の並びの画面で［あとで］を押した分は、このページの間は隠す（新しい変更が届いたらまた出す・端末に残さない） */
        var sig = items.map(function (x) { return x.ev.id + ':' + x.target + ':' + x.state; }).join();
        if ((!items.length && !msg) || (later && later === sig && !busy)) { box.hidden = true; return; }
        box.hidden = false;
        var hd = el('div', 'sue-top');
        hd.appendChild(el('b', 'sue-ttl', items.length ? '📅 出来事から届いた変更 ' + items.length + '件' : '📅 出来事から届いた変更は全部決まりました'));
        if (items.length) {
          var tg = el('button', 'sue-btn sue-tgl', open ? '閉じる' : '見比べる'); tg.type = 'button';
          tg.setAttribute('aria-expanded', open ? 'true' : 'false'); tg.setAttribute('aria-controls', 'suResEventBody');
          tg.addEventListener('click', function () { open = !open; msg = ''; paint(); });
          hd.appendChild(tg);
          if (o.dock) {
            var lt = el('button', 'sue-btn sue-later', 'あとで'); lt.type = 'button'; lt.disabled = busy;
            lt.setAttribute('aria-label', '出来事から届いた変更をあとで見る（この画面を開き直すと、また出ます）');
            lt.addEventListener('click', function () { later = sig; open = false; msg = ''; paint(); });
            hd.appendChild(lt);
          }
        } else {
          var x = el('button', 'sue-btn sue-tgl', '閉じる'); x.type = 'button';
          x.addEventListener('click', function () { msg = ''; paint(); });
          hd.appendChild(x);
        }
        box.appendChild(hd);
        var st = el('p', 'sue-msg' + (ngMsg ? ' sue-ng' : ''), busy ? '変更しています…' : msg); st.setAttribute('role', 'status'); st.hidden = !(busy || msg);
        box.appendChild(st);
        if (items.length && open) {
          var bd = el('div', 'sue-body'); bd.id = 'suResEventBody';
          drawItems(bd, { items: items, list: list, who: o.who, adapters: o.adapters, busy: busy, onAct: act_, jump: o.jump === true });
          box.appendChild(bd);
        }
        if (keep) {
          var f = keep.ev ? box.querySelector('.sue-row[data-ev="' + keep.ev + '"] .sue-btn:not(:disabled)') : null;
          f = f || box.querySelector('.sue-tgl');
          if (f && f.focus) f.focus();
        }
      } catch (e) { note('描く', e); }
    }

    function fetchList() {
      return rpc('res_event_list').then(function (d) { return C().normList(d); });
    }
    /* 使えるかを確かめて一覧を読む。読めない時は前の一覧のまま（初めてなら帯を出さない） */
    function refresh() {
      if (busy) return Promise.resolve(list);
      if (running) return running;
      if (isField() || !hasLogin()) { if (list) purge(); return Promise.resolve(null); }
      var my = ++gen; lastAt = Date.now();
      running = check(o.auth).then(function (s) {
        if (my !== gen) return null;
        if (s.st === 'ng') return list;
        if (s.st !== 'ok') { running = null; if (list) purge(); return null; }
        return fetchList().then(function (l) {
          if (my !== gen || isField()) return null;
          if (l) { list = l; if (!busy) paint(); tell(l); }
          return list;
        });
      }).then(null, function (e) { if (!noFn(e)) note('一覧', e); return list; }).then(function (v) { if (my === gen) running = null; return v; });
      return running;
    }

    function act_(evId, target, what) {
      if (busy || isField()) return;
      busy = true; msg = ''; ngMsg = false; gen++; running = null;
      var my = gen;
      paint();
      decide({ rpc: rpc, adapters: o.adapters, reload: fetchList, alive: function () { return my === gen && !isField(); } }, evId, target, what).then(function (r) {
        if (my !== gen) return;
        busy = false; msg = r.msg; ngMsg = !r.ok;
        if (r.list) list = r.list;
        paint();
        refresh();
      });
    }

    window.addEventListener('storage', function (e) {
      if (e.key === null || e.key === 'su_device_role' || /^sb-[a-z0-9]+-auth-token$/.test(e.key || '')) { if (isField() || !hasLogin()) purge(); else if (!busy) refresh(); }
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && !busy && Date.now() - lastAt > AGAIN_MS) refresh(); });
    window.addEventListener('pageshow', function (e) { if (e.persisted && !busy) refresh(); });
    refresh();
    return { refresh: refresh, repaint: function () { if (!busy) paint(); }, list: function () { return list; } };
  }

  window.SUResEvent = { mount: mount, decide: decide, drawItems: drawItems, rpc: maker, check: check, isField: isField, noFn: noFn, whoText: whoText };
})();
