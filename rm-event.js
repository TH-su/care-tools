/* rm-event.js — 入居者マスタ：「📅 出来事を入れる」の窓（入院・退院・外泊・外泊からの帰り・退去・ご逝去・区分変更の結果・2026-12-23 本人指示・文と位置は仮置き）
 *
 * 1. 「入れる」: どなたの・種類・日・戻る予定の日（入院・外泊だけ）を入れて［入れる］を押すと、共通 DB（統合 0249 の res_event_add）に1件残る。
 *    ★入れただけでは、この画面も含めてどの画面の値も変わらない（入院の印も変わらない）。関係する画面に「出来事から届いた変更」の帯が出る。
 * 2. 「この画面で確定する分」: 入居者マスタの届け先（入院の印・ワークスケジュールと食事と見守りの確かめ・ご家族への連絡）を1つずつ［確定］／［見送り］する。
 *    入院の印の確定は、今ある setState の道（🏥 ボタンと同じ保存の口）で付ける・外す。ご家族への連絡は、連絡の順番の箱（fam-contact-pick.js）を開ける。
 *    退去・ご逝去の確定は、編集画面の［保存］と同じ口（saveResident・更新時刻の照合つき）で、在籍状態と退去日・ご逝去日だけを変える（直前に読み直した記録のほかの項目はそのまま送り返す）。
 * 3. 「画面ごとの状況」: 出来事ごとに、どの画面がまだ確定していないか・誰がいつ決めたか。記録の取り消し・戻る予定の日の変更・出来事の取り消しもここ。
 *    ★記録や出来事を取り消しても、画面で確定した変更（入院の印・デイの休みなど）は戻らない（文で出す）。
 * ★届け先の表と文は res-event-calc.js、確定の順番（読み直す→今の値→保存の口→記録）は su-res-event.js の decide。
 * ★氏名は画面の中（DOM）だけ。名簿（roster）から番号で引き、localStorage・sessionStorage・URL・console・共通 DB へ出さない。端末に何も残さない。
 *   外部の AI へ送らない。現場の端末では読まない・出さない。印刷しない。
 * ★端末の用途が変わった時（devGen）と、遅れて届いた答えは捨てる。purge（resident-master-boot.js の applyDeviceGuard）は確かめなしで全部捨てる。
 * 入口のボタンと件数は rm-lazy.js が最初から持ち、この部品はボタンを押した時に rm-lazy.js が読む。
 * 入居者マスタの画面の部品の名前（devGen・getDeviceRole・msAuthLoad_・apiPost・apiGet・rmAccessToken_・rmWho_・saveStampSame_・normRosterRow・bkMarkStale_・roster・curResident・saveRosterCache・writeCommonRoster・
 * renderView・renderRoster・navEnter・navLeave・toast）を使う。試験は check/res_event_e2e.mjs
 */
(function () {
  'use strict';
  if (window.RmLazy && window.RmLazy.has && window.RmLazy.has('event')) return;   // 2回目に動いた時は何もしない
  var K = window.ResEventCalc, E = window.SUResEvent;
  if (!K || !E) return;
  var st = null, gen = 0, opener = null, tick = 0;
  var rpc = E.rpc(function () { return msAuthLoad_(); });

  function $e(id) { return document.getElementById(id); }
  function el(tag, cls, s) { var n = document.createElement(tag); if (cls) n.className = cls; if (s != null) n.textContent = s; return n; }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function dgNow() { return typeof devGen !== 'undefined' ? devGen : 0; }
  function note(where, e) { try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('出来事の窓: ' + where, e && (e.code || e.message) || e); } catch (x) { /* 記録できなくても止めない */ } }
  function rosterList() { return typeof roster !== 'undefined' && Array.isArray(roster) ? roster : []; }
  function person(rid) { var l = rosterList(); for (var i = 0; i < l.length; i++) if (l[i] && l[i].id != null && String(l[i].id) === String(rid)) return l[i]; return null; }
  function who(rid) { var r = person(rid); return r ? { name: String(r.name || ''), room: String(r.room == null ? '' : r.room) } : null; }
  function newKey() { return 'ev-' + Date.now().toString(36) + '-' + (++tick) + Math.random().toString(36).slice(2, 10); }
  function noDaycare() { try { return !!(window.SUFacility && typeof SUFacility.has === 'function' && SUFacility.has('daycare') === false); } catch (e) { return false; } }
  function ask(msg) {
    try { if (window.SUDialog && typeof window.SUDialog.confirm === 'function') return Promise.resolve(window.SUDialog.confirm(msg)); } catch (e) { note('確かめの窓', e); }
    return Promise.resolve(window.confirm(msg));
  }

  /* ── 入院の印（今ある setState の道）── */
  function setLocal(rid, on, at) {
    var r = person(rid); if (r) r.hospitalized = on;
    saveRosterCache(); writeCommonRoster();
    if (typeof curResident !== 'undefined' && curResident && String(curResident.id) === String(rid)) { curResident.hospitalized = on; curResident.hospitalizedAt = at || ''; renderView(curResident); }
    renderRoster();
  }
  function hospApply(want) {
    return function (ev) {
      var dg = dgNow();
      return apiPost({ action: 'setState', id: ev.rid, hospitalized: want, src: 'master' }).then(function (d) {
        if (!d || d.ok !== true || !!d.hospitalized !== want) throw new Error('更新できませんでした');
        if (dg === dgNow() && live()) setLocal(ev.rid, want, d.hospitalizedAt);
        return { ok: true };
      }).then(null, function (e) {
        /* 失敗と出ても書けていることがあるので、取り直して現物で決める（🏥 ボタンと同じ考え方） */
        if (dg !== dgNow() || !live()) return { ok: false, msg: '' };
        return apiGet({ action: 'getResident', id: ev.rid }, 25000).then(function (d) {
          var r = d && d.record;
          if (r && r.hospitalized === want) { if (dg === dgNow() && live()) setLocal(ev.rid, want, r.hospitalizedAt); return { ok: true }; }
          note('入院の印', e);
          return { ok: false, msg: '入院の印を変えられませんでした。通信を確かめて、もう一度押してください。' };
        }, function () { note('入院の印', e); return { ok: false, msg: '入院の印を変えられたか確かめられませんでした。一覧を更新して確かめてから、もう一度押してください。' }; });
      });
    };
  }
  /* ── 退去・ご逝去（今ある saveResident の口）── */
  function gone(ev) { return K.isGone(ev.kind); }
  /* 変える項目だけ。ご逝去は、名簿・ワークスケジュール・体重管理が見る「退去日」も同じ日にする（仮置き） */
  function goneFields(ev) { return ev.kind === 'death' ? { active: false, dischargeDate: ev.day, deathDate: ev.day } : { active: false, dischargeDate: ev.day }; }
  function dateOf(v) { return String(v == null ? '' : v).slice(0, 10).replace(/\//g, '-'); }
  function goneSame(r, ev) { var f = goneFields(ev); return r.active === false && dateOf(r.dischargeDate) === f.dischargeDate && (!f.deathDate || dateOf(r.deathDate) === f.deathDate); }
  function readRec(rid) {
    return apiGet({ action: 'getResident', id: rid }, 25000).then(function (d) {
      var r = d && d.record;
      return r && typeof r === 'object' && String(r.id) === String(rid) && String(r.name || '').trim() ? r : null;
    });
  }
  function recLocal(rec) {
    var row = normRosterRow(rec), l = rosterList(), i;
    for (i = 0; i < l.length; i++) if (l[i] && String(l[i].id) === String(row.id)) {
      if (!('hospitalized' in row) && 'hospitalized' in l[i]) row.hospitalized = l[i].hospitalized;
      l[i] = row; break;
    }
    saveRosterCache(); writeCommonRoster(); bkMarkStale_();
    if (typeof curResident !== 'undefined' && curResident && String(curResident.id) === String(rec.id)) { curResident = rec; renderView(rec); }
    renderRoster();
  }
  function goneState(ev) {
    var S = st;
    return (S && S.rec[ev.rid] ? Promise.resolve(S.rec[ev.rid]) : readRec(ev.rid)).then(function (r) {
      if (!r) return { now: '読めませんでした', block: 'この方の記録を読めません。一覧を更新してください' };
      if (st === S && S) S.rec[ev.rid] = r;
      var dd = dateOf(r.dischargeDate), de = dateOf(r.deathDate), diff = [];
      /* 日付の形でない値（移行で入った「未定」など）は、そのまま出す */
      function show(v, raw) { return K.md(v) || String(raw == null ? '' : raw).slice(0, 20); }
      if (dd && dd !== ev.day) diff.push('退去日 ' + show(dd, r.dischargeDate));
      if (ev.kind === 'death' && de && de !== ev.day) diff.push('ご逝去日 ' + show(de, r.deathDate));
      return { now: (r.active === false ? '退去になっています' : '在籍です') + (dd ? '・退去日 ' + show(dd, r.dischargeDate) : '・退去日は空です') + (ev.kind === 'death' ? (de ? '・ご逝去日 ' + show(de, r.deathDate) : '・ご逝去日は空です') : ''),
        same: goneSame(r, ev),
        want: K.wantText(ev, 'master') + '（' + (ev.kind === 'death' ? '退去日・ご逝去日とも ' : '') + K.md(ev.day) + (diff.length ? '。今入っている' + diff.join('・') + 'は、この日に変わります' : '') + '）' };
    });
  }
  /* 記録の一部だけを変えて、編集画面の［保存］と同じ口で書く。o: set(rec, 読んだ記録)・same(記録)＝望みの形か・label */
  function recApply(ev, o) {
    var S = st, dg = dgNow(), at = '', ng = function (m) { if (S) delete S.rec[ev.rid]; return { ok: false, msg: m }; };
    function alive() { return st === S && dg === dgNow() && live(); }
    function done(rec) { if (S) S.rec[ev.rid] = rec; if (dg === dgNow() && live()) recLocal(rec); return { ok: true }; }
    return readRec(ev.rid).then(function (r) {
      if (!alive()) return ng('');
      if (!r) return ng('この方の記録を読めませんでした。何も変えていません。もう一度押してください。');
      /* 更新時刻が読めない記録は、ほかの端末の保存を消したか確かめられないので、ここからは書かない */
      if (!isFinite(Date.parse(r.updatedAt))) return ng('この方の記録は更新時刻が読めないため、ここからは変えられません。編集画面で' + o.what + 'を入れて保存してください。');
      var base = String(r.updatedAt), rec = JSON.parse(JSON.stringify(r)), no = o.set(rec, r);
      if (no) return ng(no);
      /* 入院の3項目と定期薬の変更履歴は送らない（編集画面の保存と同じ。サーバーが保存の時点の値を残す） */
      ['hospitalized', 'hospitalizedAt', 'stateLog', 'medsHistory'].forEach(function (k) { delete rec[k]; });
      at = new Date().toISOString(); rec.updatedAt = at; rec.updatedBy = rmWho_(); rec.updatedByAt = at;
      var body = { action: 'saveResident', record: rec, baseUpdatedAt: base };
      return rmAccessToken_().then(function (tk) {
        if (!alive()) return ng('');
        if (tk) body.accessToken = tk;
        return apiPost(body).then(function (d) {
          var s = d && d.record || d;
          if (!s || String(s.id) !== String(ev.rid) || !o.same(s)) throw new Error('更新できませんでした');
          return done(s);
        }).then(null, function (e) {
          var m = String(e && e.message || e);
          if (m.indexOf('conflict') >= 0) return ng('ほかの端末がこの方を先に保存していました。何も変えていません。もう一度押すと、新しい中身を読み直して変えます。');
          if (m.indexOf('refused:') >= 0) return ng('保存が止められました（何も変えていません）。' + m.slice(m.indexOf('refused:') + 8).trim());
          note(o.label, e);
          /* 失敗と出ても書けていることがあるので、取り直して現物で決める（編集画面の保存と同じ考え方） */
          return readRec(ev.rid).then(function (g) {
            if (g && o.same(g) && Date.parse(g.updatedAt) >= Date.parse(at) - 999) return done(g);
            return ng(g && saveStampSame_(g.updatedAt, base) ? '変えられませんでした（前のままです）。通信を確かめて、もう一度押してください。' : '変えられたか確かめられませんでした。一覧を更新して確かめてから、もう一度押してください。');
          }, function () { return ng('変えられたか確かめられませんでした。一覧を更新して確かめてから、もう一度押してください。'); });
        });
      });
    });
  }
  function goneApply(ev) {
    var f = goneFields(ev);
    return recApply(ev, { label: '退去', what: '在籍状態と日付', set: function (rec) { Object.keys(f).forEach(function (k) { rec[k] = f[k]; }); }, same: function (r) { return goneSame(r, ev); } });
  }

  /* ── 区分変更の結果（今ある saveResident の口）── 新しい介護度・認定期間の終了・認定日は、確定の前にこの窓で入れる（メモリだけ） */
  function careText(r) { return (r.careLevel || '介護度は空') + '・認定期間 ' + (r.careCertStart || '？') + '〜' + (r.careCertEnd || '？'); }
  function careState(ev) {
    var S = st;
    return (S && S.rec[ev.rid] ? Promise.resolve(S.rec[ev.rid]) : readRec(ev.rid)).then(function (r) {
      if (!r) return { now: '読めませんでした', block: 'この方の記録を読めません。一覧を更新してください' };
      var p = S && S.care[ev.id], v = K.careCheck(r, ev.day, p), d;
      if (st === S && S) S.rec[ev.rid] = r;
      v.now = careText(r);
      if (v.same) v.sameText = '（この日からの期間は、もう入っています。被保険者証と同じか確かめてください。違う時は編集画面で直します。［確定］で確かめた記録だけ残ります）';
      if (p && p.box) {
        p.box.hidden = !!(v.same || (v.block && !p.level));
        if (!v.same && !v.block && !p.touched && (d = K.careDraft(r, ev.day))) { p.level = d.level; p.end = d.end; p.cert = d.cert; p.show(); }
      }
      return v;
    });
  }
  function careApply(ev) {
    var S = st, c = K.careForm(S && S.care[ev.id], ev.day, K.todayJst());
    if (!c.ok) return Promise.resolve({ ok: false, msg: 'まだ変えていません。' + c.msg + '。' });
    var v = c.v;
    return recApply(ev, {
      label: '区分変更', what: '介護度と認定期間',
      set: function (rec, r) {
        var x = K.careCheck(r, ev.day, { level: v.level });
        if (x.block || x.same) return x.block ? x.block + '。' : 'ほかの端末で、この日からの介護度がもう入りました。一覧を読み直してください。';
        var before = clhOf_(r), hist = Array.isArray(r.careLevelHistory) ? JSON.parse(JSON.stringify(r.careLevelHistory)) : [];
        rec.careLevel = v.level; rec.careCertStart = v.start; rec.careCertEnd = v.end; rec.certDate = v.cert;
        /* 前の分を履歴に1件残す（編集画面の保存 clhEntryFor_ と同じ形・同じ中身が先頭にあれば足さない） */
        if (!clhEmpty_(before) && !(hist.length && clhSame_(hist[0], before))) {
          hist.unshift({ value: before.value, certStart: before.certStart, certEnd: before.certEnd, certDate: before.certDate, changedAt: K.todayJst(), changedBy: rmWho_(),
            note: before.value !== v.level ? '区分変更（自動記録）' : '更新認定（自動記録）' });
        }
        rec.careLevelHistory = hist;
      },
      same: function (g) { var a = clhOf_(g); return a.value === v.level && a.certStart === v.start && a.certEnd === v.end && a.certDate === v.cert; }
    });
  }
  /* 新しい介護度を入れる欄。描き直しても入れた値が消えないよう、出来事ごとに同じ箱を使い回す */
  function careBox(S, ev) {
    if (S.care[ev.id]) return S.care[ev.id].box;
    var p = S.care[ev.id] = { level: '', end: '', cert: '', touched: false }, b = p.box = el('div', 'rev-form'), id = b.setAttribute('data-before', '1') || 'evCare' + ev.id + '-';
    var lv = el('select'); lv.id = id + 'lv'; lv.appendChild(new Option('選んでください', '')); K.LEVELS.forEach(function (x) { lv.appendChild(new Option(x, x)); });
    var en = el('input'), ce = el('input'); en.type = ce.type = 'date'; en.id = id + 'end'; ce.id = id + 'cert'; en.min = K.addDays(ev.day, 1); ce.min = ev.day; ce.max = K.todayJst();
    [[lv, 'level'], [en, 'end'], [ce, 'cert']].forEach(function (x) { x[0].addEventListener('change', function () { p[x[1]] = x[0].value; p.touched = true; }); });
    p.show = function () { lv.value = p.level; en.value = p.end; ce.value = p.cert; };
    b.appendChild(field('新しい介護度', lv)); b.appendChild(field('認定期間の終了の日（開始は ' + K.md(ev.day) + '）', en)); b.appendChild(field('認定日（分からなければ空のまま）', ce));
    return b;
  }

  /* 担当の引き継ぎ（記録だけ）。要介護と要支援をまたぐ時だけ、どこからどこへ引き継ぐかを出す。
     S.mgr＝今の行に出してある前後の介護度・S.mgrAsk＝［確定］を押した時に出ていた物（読み直した物と違えば、見せる前に記録しない） */
  function mgrRec(S, ev) {
    var r = S.rec[ev.rid];
    if (r && K.careTurn(r, ev.day).next) return Promise.resolve(r);
    /* 控えが無い・控えに新しい介護度が無い（ほかの端末で確定した）時は、1回だけ読む。描き直しても同じ読み取りを待つ（古い控えのまま描かない） */
    if (!S.mgrRe[ev.id]) S.mgrRe[ev.id] = readRec(ev.rid).then(function (n) { if (n && st === S) S.rec[ev.rid] = n; return n; }, function (e) { delete S.mgrRe[ev.id]; throw e; });
    return S.mgrRe[ev.id].then(function (n) { return S.rec[ev.rid] || n; });
  }
  function mgrState(ev, list) {
    var S = st, ask = S && S.mgrAsk && S.mgrAsk.go && S.mgrAsk.id === ev.id ? S.mgrAsk : null;
    if (!S) return Promise.resolve(null);
    var shown = S.mgr;   // 描き直すと別の物に替わる。前の行に遅れて届いた答えを「出ていた」と数えない
    if (ask) S.mgrAsk = null;
    if (K.isOpen(ev, 'care_level', list.today)) return Promise.resolve({ now: '新しい介護度がまだ決まっていません', block: '先に「' + K.TARGETS.care_level.label + '」を決めてください' });
    return (ask ? Promise.resolve(S.rec[ev.rid]) : mgrRec(S, ev)).then(function (r) {
      if (!r) return { now: '読めませんでした', block: 'この方の記録を読めません。一覧を更新してください' };
      var x = K.careTurn(r, ev.day), lv = (x.prev || '？') + ' → ' + (x.next || '？'), out = { rec: true };
      if (ask && ask.lv !== lv) return { now: lv, block: '前後の介護度が、まだ出ていなかったか、出した物と変わっていました。行を見直して、もう一度押してください。' };
      shown[ev.id] = lv;
      if (x.cross) {
        out.now = lv + '・入居者マスタの担当は「' + (String(r.careOffice || '').trim() || '空') + '」';
        out.want = '担当を、' + x.from + 'から' + x.to + 'へ引き継ぐ。市区町村への届け出と契約は、同じ事業所が続けて受け持つ時も、出し直しが要るかを確かめる。担当が変わったら編集画面の欄も直す（前の担当は「前の居宅」の欄へ）';
      } else if (x.known) {
        out.now = lv + '（担当の事業所の種類は変わりません）'; out.want = '引き継ぎは、ふつうは要りません。「見送り」を押します';
      } else if (x.next && x.first) {
        out.now = '前の介護度は入っていません（今度は' + x.next + '）'; out.want = '初めての認定の方・事業対象者だった方は、担当の事業所と、市区町村への届け出・契約を確かめる';
      } else out.now = '前か新しい介護度が、入居者マスタで分かりません。' + K.nowText(ev, 'care_mgr');
      return out;
    });
  }

  /* 退去・区分変更の確定の直前に、その方の記録を読み直して控える（メモリだけ） */
  function freshRec(ev) {
    var dg = dgNow(), S = st;
    return readRec(ev.rid).then(function (r) { if (!r || st !== S || !S || dg !== dgNow() || !live()) return false; S.rec[ev.rid] = r; return true; });
  }
  var adapters = {
    care_level: { fresh: freshRec, state: careState, apply: careApply },
    care_mgr: { fresh: function (ev) { return freshRec(ev).then(function (f) { if (f === true && st && st.mgrAsk) st.mgrAsk.go = true; return f; }); }, state: mgrState },
    master: {
      /* 押した時に、その方の今の印を保存先から取り直す（手元の名簿は1分ほど古いことがある） */
      fresh: function (ev) {
        var dg = dgNow(), S = st;
        if (gone(ev)) return freshRec(ev);
        return apiGet({ action: 'getResident', id: ev.rid }, 25000).then(function (d) {
          var r = d && d.record, p = person(ev.rid);
          if (!r || dg !== dgNow() || !live()) return false;
          if (p && !!p.hospitalized !== !!r.hospitalized) setLocal(ev.rid, !!r.hospitalized, r.hospitalizedAt);
          return true;
        });
      },
      state: function (ev) {
        if (gone(ev)) return goneState(ev);
        var r = person(ev.rid), want = K.KINDS[ev.kind].place === 'away';
        if (!r) return { now: '名簿に見つかりません', block: '名簿に見つからない方です。一覧を更新してください' };
        return { now: r.hospitalized ? '入院の印が付いています' : '入院の印は付いていません', same: !!r.hospitalized === want,
          want: want && !r.hospitalized && ev.day !== K.todayJst() ? K.wantText(ev, 'master') + '（印の日時は、確定した時になります）' : '' };
      },
      apply: function (ev) { return gone(ev) ? goneApply(ev) : hospApply(K.KINDS[ev.kind].place === 'away')(ev); }
    }
  };

  /* ── 窓 ── */
  function isOpen() { var m = $e('mEvent'); return !!(m && m.classList.contains('on')); }
  function purge() { gen++; st = null; opener = null; }
  function open(rid) {
    if (!live() || isOpen()) return;
    var m = $e('mEvent'); if (!m) return;
    opener = document.activeElement;
    var today = K.todayJst();
    st = { tab: 'add', list: null, admin: false, loading: true, busy: false, msg: '', ng: false, fam: {}, rec: {}, care: {}, mgr: {}, mgrRe: {}, mgrAsk: null, dirty: false, back: {},
      f: { id: rid == null ? '' : String(rid), kind: '', day: today, back: '', key: newKey() } };
    if (rid != null) { var r = person(rid); if (r) st.f.kind = r.hospitalized ? 'out' : 'in'; }
    m.classList.add('on');
    try { if (typeof navEnter === 'function') navEnter(); } catch (e) { note('戻るの段', e); }
    paint();
    try { $e('mEventH').focus(); } catch (e) { /* そのまま */ }
    load();
  }
  function shut(fromPop) {
    var m = $e('mEvent'); if (!m) return true;
    gen++; st = null; m.classList.remove('on');
    var b = $e('evBody'); if (b) b.textContent = '';
    try { if (!fromPop && $e('sc-list') && $e('sc-list').classList.contains('on') && typeof navLeave === 'function') navLeave(); } catch (e) { note('戻るの段', e); }
    try { var fb = opener && opener.focus && document.contains(opener) ? opener : $e('evOpen'); if (fb && fb.focus) fb.focus(); } catch (e) { /* そのまま */ }
    opener = null;
    try { if (window.RmEvent && typeof window.RmEvent.refresh === 'function') window.RmEvent.refresh(); } catch (e) { note('件数', e); }
    try { if (window.RmVacancy) window.RmVacancy.refresh(); } catch (e) { note('空室と案件', e); }   // 管理者の「空室と案件」の見通しを、入れた出来事で更新する
    return true;
  }
  var CLOSE_ASK = 'まだ入れていない出来事があります。閉じると入力が消えます。閉じますか？';
  /* 入れたまま確定していない介護度・認定期間があるか */
  function careLeft(S) {
    return !!S.list && S.list.rows.some(function (ev) { var p = S.care[ev.id]; return !!p && p.touched && !!(p.level || p.end || p.cert) && ev.targets.indexOf('care_level') >= 0 && K.isOpen(ev, 'care_level', S.list.today); });
  }
  function close(fromPop) {
    if (!isOpen()) return true;
    var S = st;
    if (S && S.busy) return false;   // 送っている間は閉じない（どの画面まで変わったかを見失わないように）
    var lost = S && careLeft(S), q = lost && !S.dirty ? 'まだ確定していない介護度・認定期間があります。閉じると入力が消えます。閉じますか？' : CLOSE_ASK;
    if (!S || !(S.dirty || lost)) return shut(fromPop);
    if (fromPop) return window.confirm(q) ? shut(true) : false;
    return ask(q).then(function (ok) { return st !== S ? true : (ok ? shut(false) : false); });
  }

  function fetchList() { return rpc('res_event_list').then(function (d) { return K.normList(d); }); }
  function load(keep) {
    var S = st, my = ++gen, dg = dgNow();
    if (!S) return Promise.resolve();
    S.loading = true; if (!keep) { S.rec = {}; S.mgrRe = {}; S.msg = ''; paint(); }
    return E.check(function () { return msAuthLoad_(); }).then(function (c) {
      if (my !== gen || dg !== dgNow()) return null;
      if (c.st !== 'ok') { S.loading = false; S.list = null; S.err = c.st === 'ng' ? 'ログインを確かめられませんでした。通信を確かめて［読み直す］を押してください。' : '事務所・管理者としてログインすると使えます。'; paint(); return null; }
      S.admin = c.admin;
      return fetchList().then(function (l) {
        if (my !== gen || dg !== dgNow()) return;
        S.loading = false; S.err = l ? '' : '読めませんでした。［読み直す］を押してください。'; if (l) S.list = l;
        paint();
      });
    }).then(null, function (e) {
      if (my !== gen || dg !== dgNow()) return;
      S.loading = false;
      if (E.noFn(e)) { S.list = null; S.err = '出来事の窓は準備中です（まだ使えません）。入院・退院は今までどおり「🏥 入院にする」で切り替えてください。'; }
      else { note('一覧', e); S.err = '読めませんでした。通信を確かめて［読み直す］を押してください。'; }
      paint();
    });
  }

  /* 1つの口を呼んで、答えの文を出して読み直す。okMsg は成功の文・ngMsg は失敗の文を変える時だけ */
  function run(name, args, okMsg, after, ngMsg) {
    var S = st; if (!S || S.busy) return;
    var dg = dgNow(); S.busy = true; S.msg = '送っています…'; S.ng = false; gen++; paint();
    rpc(name, args).then(function (d) {
      if (st !== S || dg !== dgNow()) return;
      S.busy = false;
      if (d && d.ok === true) { S.msg = okMsg; S.ng = false; if (after) after(d); } else { S.msg = ngMsg || K.errText(d); S.ng = true; }
      paint(); load(true);
    }, function (e) {
      if (st !== S || dg !== dgNow()) return;
      note(name, e); S.busy = false; S.ng = true;
      S.msg = ngMsg || '送れたか確かめられませんでした。通信を確かめて、もう一度押してください（同じ出来事は二重に入りません）。';
      paint(); load(true);
    });
  }
  function add() {
    var S = st; if (!S || S.busy) return;
    var b = K.buildAdd(S.f, S.list ? S.list.today : K.todayJst(), { noDaycare: noDaycare() });
    if (!b.ok) { S.msg = b.msg; S.ng = true; paint(); return; }
    var kind = S.f.kind, f = S.f, dg = dgNow();
    /* ほかの端末で入れた分とも重ならないよう、一覧を読み直して確かめてから入れる */
    S.busy = true; S.msg = '確かめています…'; S.ng = false; gen++; paint();
    fetchList().then(function (l) {
      if (st !== S || dg !== dgNow()) return;
      S.busy = false;
      if (!l) throw new Error('shape');
      S.list = l;
      var r = person(f.id), c = K.conflict(l, f, !!(r && r.hospitalized));
      if (c) { S.msg = 'まだ入れていません。' + c; S.ng = true; paint(); return; }
      send(S, b, kind);
    }).then(null, function (e) {
      if (st !== S || dg !== dgNow()) return;
      note('入れる前', e); S.busy = false; S.msg = 'まだ入れていません。通信を確かめて、もう一度［入れる］を押してください。'; S.ng = true; paint();
    });
  }
  function send(S, b, kind) {
    run('res_event_add', b.p, K.KINDS[kind].label + 'を入れました。まだどの画面も変えていません。下の変更を1つずつ確かめて［確定］を押してください。', function () {
      S.dirty = false; S.tab = 'here';
      S.f = { id: '', kind: '', day: S.list ? S.list.today : K.todayJst(), back: '', key: newKey() };
    });
  }
  /* 退去にする前に1回確かめる。退去にした後は新しく書き始められない画面（受診連絡・事故報告書）がまだなら、それも出す */
  function act(evId, target, what) {
    var S = st, ev = null; if (!S || S.busy) return;
    (S.list ? S.list.rows : []).forEach(function (r) { if (r.id === evId) ev = r; });
    if (ev && target === 'care_level' && what === 'done') { careAct(S, ev); return; }
    if (!ev || target !== 'master' || what !== 'done' || !gone(ev)) { actGo(evId, target, what); return; }
    var no = ['visit', 'accident'].filter(function (t) { return ev.targets.indexOf(t) >= 0 && K.isOpen(ev, t, S.list.today); }).map(function (t) { return K.TARGETS[t].label; });
    ask(E.whoText(who, ev.rid) + ' を「退去」にします（' + K.KINDS[ev.kind].label + 'の日 ' + K.md(ev.day) + '）。\n食事・薬の見守り・貼り薬の一覧から外れ、週間計画でも確定すると、デイ利用表・ワークスケジュールからも外れます。'
      + (ev.day === S.list.today ? '\n\n今日のワークスケジュールからも、この方の支援の札（実施の印やメモを入れた札も）が消えます。今日の支援が残っている時は、終わってから押してください。' : '')
      + (no.length ? '\n\nまだ決めていない画面があります: ' + no.join('・') + '\n退去にした後は、そこで新しく書き始められません。書く物がある時は、先に書いてください。' : '')
      + '\n\n退去にしますか？').then(function (ok) { if (ok && st === S) actGo(evId, target, what); });
  }
  function mgrText(g) { return g.prev + 'から' + g.next + 'へ変わるので、担当の事業所が、ふつうは' + g.from + 'から' + g.to + 'に変わります。'; }
  /* 介護度を変える前に1回確かめる。もう入っている時は、記録だけなのでそのまま進む */
  function careAct(S, ev) {
    var r = S.rec[ev.rid], p = S.care[ev.id];
    if (!r) { S.msg = 'まだ変えていません。この方の記録を読んでいます。少し待ってから、もう一度押してください。'; S.ng = true; paint(); return; }
    if (K.careCheck(r, ev.day, p).same) { actGo(ev.id, 'care_level', 'done', { ev: ev }); return; }
    var c = K.careForm(p, ev.day, S.list.today);
    if (!c.ok) { S.msg = 'まだ変えていません。' + c.msg + '。'; S.ng = true; paint(); return; }
    p.touched = true;   // 確かめの窓に出した値のまま保存する（履歴から入れ直さない）
    var g = K.careMgr(r.careLevel, c.v.level), has = ev.targets.indexOf('care_mgr') >= 0, off = has && K.isOpen(ev, 'care_mgr', S.list.today) && g.known && !g.cross;
    ask(E.whoText(who, ev.rid) + ' の介護度を変えます。\n\n今: ' + careText(r) + '\n新: ' + c.v.level + '・認定期間 ' + c.v.start + '〜' + c.v.end + (c.v.cert ? '・認定日 ' + c.v.cert : '')
      + (r.careLevel === c.v.level ? '\n\n介護度は前と同じです。期間だけが変わります。' : '')
      + (r.careCertEnd > c.v.end ? '\n\n⚠ 新しい期間は、前の期間（' + r.careCertEnd + 'まで）より先に終わります。終わる前に次の認定を入れないと、週間計画に「認定の期間の外の日」の知らせが出て、この新しい介護度のまま数えます。' : '')
      + (g.cross ? '\n\n⚠ ' + mgrText(g) + (has ? 'この後、「' + K.TARGETS.care_mgr.label + '」の行で確かめてください。' : '引き継ぎと、市区町村への届け出・契約を確かめてください。') : '')
      + (off ? '\n\n担当の事業所の種類は変わらないので、「' + K.TARGETS.care_mgr.label + '」は一緒に「見送り」にします。' : '')
      + '\n\n週間計画の単位と限度額は、この日にさかのぼって新しい介護度で数え直されます。前の分は「介護度の変更履歴」に残ります。\n\nこの内容で保存しますか？').then(function (ok) { if (ok && st === S) actGo(ev.id, 'care_level', 'done', { ev: ev, off: off }); });
  }
  /* 介護度を確定した後に、「担当」の行をどうするか。m: { ev, off＝確かめの窓で「一緒に見送り」と知らせた }。
     書いた後の記録で、またぐかをもう一度見る（窓の間に、ほかの端末が介護度を変えていることがある） */
  function mgrAfter(S, m, r) {
    var t = 'care_mgr', ev = m.ev, g = S.rec[ev.rid] ? K.careTurn(S.rec[ev.rid], ev.day) : {}, now = null, nm = '「' + K.TARGETS[t].label + '」';
    (r.list ? r.list.rows : []).forEach(function (x) { if (x.id === ev.id) now = x; });
    now = now || ev;
    if (now.targets.indexOf(t) < 0 || !live()) return Promise.resolve(r);
    if (!K.isOpen(now, t, S.list.today)) {
      if (g.cross && now.marks[t].s === 'skip') { r.msg += '⚠ ' + mgrText(g) + nm + 'はもう「見送り」になっています。「画面ごとの状況」で記録を取り消して、決め直してください。'; r.warn = true; }
      return Promise.resolve(r);
    }
    if (!m.off) return Promise.resolve(r);
    var left = nm + 'は「見送り」にできていません。下の行で決めてください。';
    if (!g.known || g.cross) { r.msg += (g.cross ? '⚠ ' + mgrText(g) : '') + left; r.warn = !!g.cross; return Promise.resolve(r); }
    return rpc('res_event_mark', { p_event: ev.id, p_target: t, p_state: 'skip' }).then(function (d) {
      r.msg += d && d.ok === true ? nm + 'は「見送り」にしました。' : left; return r;
    }, function (e) { note('担当の見送り', e); r.msg += left; return r; });
  }
  function actGo(evId, target, what, mgr) {
    var S = st; if (!S || S.busy) return;
    if (target === 'care_mgr') S.mgrAsk = { id: evId, lv: S.mgr[evId] || '' };
    var dg = dgNow(); S.busy = true; S.msg = '変更しています…'; S.ng = false; gen++; paint();
    E.decide({ rpc: rpc, adapters: adapters, reload: fetchList, alive: function () { return st === S && dg === dgNow() && live(); } }, evId, target, what).then(function (r) {
      if (st !== S || dg !== dgNow()) return null;
      return mgr && r.ok ? mgrAfter(S, mgr, r) : r;
    }).then(function (r) {
      if (!r || st !== S || dg !== dgNow()) return;
      S.busy = false; S.msg = r.msg; S.ng = !r.ok || !!r.warn; if (r.list) S.list = r.list;
      paint(); load(true);
    });
  }

  /* ── 描く ── */
  function btn(cls, text, fn, dis) { var b = el('button', cls, text); b.type = 'button'; b.disabled = !!dis; b.addEventListener('click', fn); return b; }
  function field(label, input) { var l = el('label', 'rev-f'); l.appendChild(el('span', '', label)); l.appendChild(input); return l; }
  function paint() {
    var S = st, body = $e('evBody'); if (!S || !body) return;
    if (!live()) { body.textContent = ''; return; }
    var a = document.activeElement, fid = a && body.contains(a) ? a.id : '', sc = body.parentNode ? body.parentNode.scrollTop : 0;
    body.textContent = ''; S.mgr = {};
    var here = S.list ? K.pageItems(S.list, 'resident-master') : [], bd = S.list ? K.board(S.list) : [];
    var left = bd.filter(function (r) { return r.left > 0; }).length;
    var tabs = el('div', 'rev-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', '出来事の窓の切り替え');
    [['add', '入れる'], ['here', 'この画面で確定する分' + (here.length ? '（' + here.length + '）' : '')], ['board', '画面ごとの状況' + (left ? '（未確定 ' + left + '件）' : '')]].forEach(function (t) {
      var b = btn('rev-tab', t[1], function () { S.tab = t[0]; S.msg = ''; paint(); }, S.busy);
      b.id = 'evTab-' + t[0]; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', S.tab === t[0] ? 'true' : 'false'); b.setAttribute('aria-controls', 'evPane');
      tabs.appendChild(b);
    });
    body.appendChild(tabs);
    var m = el('p', 'rev-msg' + (S.ng ? ' rev-ng' : ''), S.msg); m.setAttribute('role', 'status'); body.appendChild(m);
    if (S.err) body.appendChild(el('p', 'rev-msg rev-ng', S.err));
    var pane = el('div'); pane.id = 'evPane'; pane.setAttribute('role', 'tabpanel'); pane.setAttribute('aria-labelledby', 'evTab-' + S.tab); body.appendChild(pane);
    if (!S.list) { if (S.loading) pane.appendChild(el('p', 'rev-note', '読み込み中…')); }
    else if (S.tab === 'add') paneAdd(pane, S);
    else if (S.tab === 'here') paneHere(pane, S, here);
    else paneBoard(pane, S, bd);
    if (fid && $e(fid) && $e(fid).focus) $e(fid).focus();
    if (body.parentNode) body.parentNode.scrollTop = sc;
  }
  function paneAdd(p, S) {
    var f = S.f, form = el('div', 'rev-form');
    var sel = el('select'); sel.id = 'evWho'; sel.appendChild(new Option('選んでください', ''));
    rosterList().filter(function (r) { return r && r.id != null && r.active !== false; }).slice().sort(function (a, b) {
      return String(a.room == null ? '' : a.room).localeCompare(String(b.room == null ? '' : b.room), 'ja', { numeric: true });
    }).forEach(function (r) { sel.appendChild(new Option((r.room ? r.room + '　' : '') + String(r.name || '') + (r.hospitalized ? '（入院中）' : ''), String(r.id))); });
    sel.value = f.id; if (sel.value !== f.id) { f.id = ''; sel.value = ''; }
    sel.addEventListener('change', function () { f.id = sel.value; S.dirty = true; f.key = newKey(); paint(); });
    form.appendChild(field('どなたの', sel));
    var fs = el('fieldset', 'rev-kinds'); fs.appendChild(el('legend', '', '種類'));
    K.kindsOn().forEach(function (k) {
      var l = el('label', 'rev-kind'), i = el('input'); i.type = 'radio'; i.name = 'evKind'; i.id = 'evKind-' + k; i.value = k; i.checked = f.kind === k;
      i.addEventListener('change', function () { f.kind = k; S.msg = ''; S.ng = false; S.dirty = true; f.key = newKey(); paint(); });
      l.appendChild(i); l.appendChild(el('span', '', K.KINDS[k].icon + ' ' + K.KINDS[k].label)); fs.appendChild(l);
    });
    form.appendChild(fs);
    var kd = f.kind ? K.KINDS[f.kind] : null;
    var d = el('input'); d.type = 'date'; d.id = 'evDay'; d.value = f.day; d.min = K.addDays(S.list.today, -60); d.max = kd && kd.past ? S.list.today : K.addDays(S.list.today, 60);
    d.addEventListener('change', function () { f.day = d.value; S.dirty = true; f.key = newKey(); });
    form.appendChild(field(K.dayLabel(f.kind), d));
    if (kd && kd.back) {
      var b = el('input'); b.type = 'date'; b.id = 'evBack'; b.value = f.back;
      b.addEventListener('change', function () { f.back = b.value; S.dirty = true; f.key = newKey(); });
      form.appendChild(field('戻る予定の日（分からなければ空のまま）', b));
    }
    p.appendChild(form);
    var r = f.id ? person(f.id) : null;
    var cf = r && kd ? K.conflict(S.list, f, r.hospitalized === true) : '';
    if (cf) p.appendChild(el('p', 'rev-bad', '⚠ ' + cf));
    else if (r && kd && !K.isGone(f.kind) && K.targetsOf(f.kind).indexOf('master') >= 0 && !!r.hospitalized === (kd.place === 'away')) p.appendChild(el('p', 'rev-note', r.hospitalized ? 'この方には、もう入院の印が付いています。' : 'この方には、入院の印が付いていません。'));
    if (kd && kd.place === 'away' && K.targetsOf(f.kind).indexOf('master') < 0) p.appendChild(el('p', 'rev-note', '外泊では入院の印を付けません。週間計画の予定・ワークスケジュールの表示・厨房の人数は変わらないので、各担当へ伝えて［確定］を押します。'));
    if (kd && K.isCare(f.kind)) p.appendChild(el('p', 'rev-note', '日は、新しい被保険者証の「認定の有効期間」の始まりの日です（ふつうは申請した日）。新しい介護度は、次の画面の「入居者マスタ」で入れます。変更が認められず前の認定のままの時は、入れなくて構いません。「自立」（非該当）になった時は、編集画面で直してください。退去した方の分は、編集画面で直してください。'));
    if (kd && kd.place === 'gone') p.appendChild(el('p', 'rev-note', '入居者マスタの［確定］で「退去」になり、続けて週間計画でも［確定］すると、デイ利用表・ワークスケジュールなどから外れます。週間計画の予定と、これまでの記録は消えません。今日の支援が残っている時は、終わってから確定してください（今日のワークスケジュールの札も消えます）。'
      + (r && r.hospitalized ? '入院の印は付いたままで構いません。' : '')));
    if (kd) {
      p.appendChild(el('p', 'rev-note', '入れると、次の画面に「変更の候補」が届きます。入れただけでは何も変わりません。'));
      var ul = el('ul', 'rev-to');
      K.targetsOf(f.kind, { noDaycare: noDaycare() }).forEach(function (t) { ul.appendChild(el('li', '', K.labelOf(f.kind, t) + '：' + K.wantText({ kind: f.kind }, t))); });
      p.appendChild(ul);
    }
    var go = btn('sue-btn sue-ok', '入れる', add, S.busy || !kd || !f.id); go.id = 'evAdd'; p.appendChild(go);
  }
  /* ご家族への連絡の順番の箱。描き直しても読んだ候補が消えないよう、出来事ごとに同じ箱を使い回す（メモリだけ・閉じると捨てる） */
  function famBox(S, ev) {
    if (!window.FamContactPick || !window.FamContactCalc) return null;
    if (!S.fam[ev.id]) {
      var b = el('div'), my = S;
      window.FamContactPick.mount(b, {
        read: function (body) { return apiGet(body); }, residentId: function () { return st === my ? ev.rid : ''; }, field: function () { return !live(); },
        onPick: function () { my.msg = '連絡が終わったら、「ご家族への連絡」の［確定］を押してください。どなたに連絡したかは、ここには残りません。'; my.ng = false; paint(); },
        note: note, pickLabel: 'この方に連絡した'
      });
      S.fam[ev.id] = b;
    }
    return S.fam[ev.id];
  }
  function paneHere(p, S, items) {
    if (!items.length) { p.appendChild(el('p', 'rev-note', 'この画面で確定する変更はありません。ほかの画面の分は「画面ごとの状況」で見られます。')); return; }
    E.drawItems(p, { items: items, list: S.list, who: who, adapters: adapters, busy: S.busy, onAct: act, links: true, extra: function (it) { return it.target === 'family' ? famBox(S, it.ev) : it.target === 'care_level' ? careBox(S, it.ev) : null; } });
  }
  var S_TEXT = { open: 'まだ', wait: 'その日になったら', done: '確定', skip: '見送り', sup: '不要（後の出来事で）' };
  function paneBoard(p, S, rows) {
    p.appendChild(el('p', 'rev-note', '出来事ごとに、どの画面がまだ確定していないかを出します。確定の取り消しは記録だけで、画面で変えた値は戻りません。'));
    if (!rows.length) { p.appendChild(el('p', 'rev-note', '出来事はまだ入っていません。')); return; }
    rows.forEach(function (r) {
      var ev = r.ev, name = E.whoText(who, ev.rid), c = el('section', 'rev-card' + (r.left ? ' rev-left' : '')); c.setAttribute('data-ev', String(ev.id));
      var h = el('div', 'rev-ch'); h.appendChild(el('b', 'sue-who', name)); h.appendChild(el('span', 'sue-ev', K.evText(ev)));
      h.appendChild(el('b', '', r.left ? 'まだ確定していない画面 ' + r.left : '全部決まりました'));
      h.appendChild(el('span', 'rev-note', '入れた人 ' + ev.who + '　' + K.stamp(ev.at))); c.appendChild(h);
      var pr = person(ev.rid), mk = ev.marks.master, want = K.KINDS[ev.kind].place === 'away';
      if (pr && mk && mk.s === 'done' && !ev.sup && gone(ev)) { if (pr.active !== false) c.appendChild(el('p', 'rev-bad', '⚠ この端末の名簿では、在籍になっています。一覧を更新しても同じなら、確定した後に在籍へ戻されています。')); }
      else if (pr && mk && mk.s === 'done' && !ev.sup && K.KINDS[ev.kind].place && !!pr.hospitalized !== want) c.appendChild(el('p', 'rev-bad', '⚠ 確定した後に入院の印が変わっています（今は' + (pr.hospitalized ? '付いています' : '付いていません') + '）。'));
      var w = el('div', 'rev-tblw'), t = el('table', 'rev-tbl'), tb = el('tbody'), hr = el('tr');
      ['画面', '状態', '決めた人・時刻', ''].forEach(function (x) { var th = el('th', '', x); th.scope = 'col'; hr.appendChild(th); });
      var thd = el('thead'); thd.appendChild(hr); t.appendChild(thd);
      r.cells.forEach(function (x) {
        var tr = el('tr'); tr.setAttribute('data-target', x.target);
        tr.appendChild(el('td', '', x.label)); var s = el('td'); s.appendChild(el('span', 'rev-s rev-' + x.state, S_TEXT[x.state])); tr.appendChild(s);
        tr.appendChild(el('td', '', x.mark ? x.mark.who + '　' + K.stamp(x.mark.at) : ''));
        var o = el('td');
        if (x.mark) {
          var u = btn('sue-btn', '記録を取り消す', function () {
            var said = x.label + 'の記録を取り消しました。画面で変えた値は戻っていません。', mg = x.target === 'care_level' && ev.marks.care_mgr && ev.marks.care_mgr.s === 'skip';
            /* 介護度を決め直すと、またぐかも変わることがあるので、担当の見送りも一緒に「まだ」へ戻す */
            run('res_event_mark', { p_event: ev.id, p_target: x.target, p_state: 'undo' }, said, x.target === 'care_level' ? function () {
              delete S.care[ev.id];   // 前に入れた値を残すと、決め直しの時に「入れた内容と違う」で止まる
              if (mg) run('res_event_mark', { p_event: ev.id, p_target: 'care_mgr', p_state: 'undo' }, said + '「' + K.TARGETS.care_mgr.label + '」の見送りも取り消したので、介護度を決めた後にもう一度決めてください。', null, said + '「' + K.TARGETS.care_mgr.label + '」の見送りは残っています。その行も取り消してください。');
            } : null);
          }, S.busy);
          u.setAttribute('aria-label', x.label + 'の記録を取り消す：' + name); o.appendChild(u);
        } else if (x.state === 'open' || x.state === 'wait') {
          var href = K.linkOf(x.target, ev.rid);
          if (K.TARGETS[x.target].page === 'resident-master') o.appendChild(btn('sue-btn', 'ここで確定する', function () { S.tab = 'here'; S.msg = ''; paint(); }, S.busy));
          else if (href) { var a = el('a', 'sue-link', '開く'); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('aria-label', x.label + 'を開く'); o.appendChild(a); }
        }
        tr.appendChild(o); tb.appendChild(tr);
      });
      t.appendChild(tb); w.appendChild(t); c.appendChild(w);
      var ac = el('div', 'rev-acts');
      if (K.KINDS[ev.kind].back && !ev.sup) {
        var bi = el('input'); bi.type = 'date'; bi.id = 'evBk-' + ev.id; bi.min = ev.day; bi.value = Object.prototype.hasOwnProperty.call(S.back, ev.id) ? S.back[ev.id] : ev.back;
        bi.addEventListener('change', function () { S.back[ev.id] = bi.value; });
        ac.appendChild(field('戻る予定の日', bi));
        ac.appendChild(btn('sue-btn', '日を変える', function () {
          var h = K.homeAfter(S.list, ev), dcDone = ev.marks.daycare && ev.marks.daycare.s === 'done';
          if (h && (bi.value || '') !== h) { S.msg = K.md(h) + ' に戻る出来事（退院・外泊からの帰り）がもう入っています。戻る日を変える時は、そちらを先に取り消してください。'; S.ng = true; paint(); return; }
          run('res_event_back', { p_event: ev.id, p_back: bi.value || null }, '戻る予定の日を変えました。', function (d) {
            delete S.back[ev.id];
            /* デイの休みは前の日付で入れてあるので、記録だけ「まだ」に戻して、帯にもう一度出す（デイの休みそのものは変えない） */
            if (dcDone && !d.unchanged) run('res_event_mark', { p_event: ev.id, p_target: 'daycare', p_state: 'undo' }, '戻る予定の日を変えました。デイ利用表の帯にもう一度出したので、そこで［確定］を押すと足りない休みが入ります。早く戻る時の余った休みは、戻った時の［確定］で元に戻ります。');
          });
        }, S.busy));
      }
      ac.appendChild(btn('sue-btn', 'この出来事を取り消す', function () {
        var done = r.cells.filter(function (x) { return x.state === 'done'; }).map(function (x) { return x.label; });
        ask('この出来事（' + K.evText(ev) + '）を取り消しますか？' + (done.length ? '\nもう確定した画面（' + done.join('・') + '）の変更は戻りません。' + (gone(ev) && done.indexOf(K.labelOf(ev.kind, 'master')) >= 0 ? '在籍に戻す時は、この方の編集画面で在籍状態と日付を直してください。' : 'それぞれの画面で直してください。') : '')
            + (K.KINDS[ev.kind].place && !gone(ev) && ev.targets.indexOf('daycare') >= 0 ? '\nデイ利用表の「当日の変更」で、休みの日が合っているかも確かめてください。' : '')).then(function (ok) {
          if (ok && st === S) run('res_event_void', { p_event: ev.id }, '出来事を取り消しました。');
        });
      }, S.busy));
      c.appendChild(ac); p.appendChild(c);
    });
  }

  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#evClose,#evReload') : null;
    if (!t || !isOpen()) return;
    if (t.id === 'evClose') close(false); else if (st && !st.busy) load();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && isOpen() && !(window.SUDialog && typeof SUDialog.busy === 'function' && SUDialog.busy())) { ev.preventDefault(); close(false); }
  });

  window.RmLazy.mount('event', { open: open, close: close, purge: purge });
})();
