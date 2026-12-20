/* rm-ins.js — 入居者マスタ：証の期限（介護保険の被保険者証・負担割合証・医療保険証／資格確認書）と負担割合証の毎年7月の確かめ（本人依頼 2026-12-20・文と位置は仮置き）
 *
 * 1. 「期限の近い順」: 在籍の方の3つの証（認定＝入居者マスタの認定期間・負担割合証・医療保険証／資格確認書）を1行ずつ、
 *    切れ→30日→60日→それより先→未登録→対象外の順に並べる（区分は色だけでなく文字でも出す・決まりは res-ins-calc.js）。
 *    氏名を押すとその方の3つの証を直す欄と、証の写しの欄が開く。保存は証ごと（共通 DB 統合 0238 の res_ins_put）。
 *    認定の期限は読むだけ（正本は入居者マスタの認定期間）。負担割合の請求の正本は入居者マスタの負担割合で、自動では書き換えない。
 * 2. 「負担割合証の確かめ（◯年8月から）」: 在籍の全員の一覧（前の割合・今回の割合・確かめた日・状態）と、請求の担当へ知らせる1行（画面の中で組むだけ・
 *    ［写す］はクリップボードへ写すだけ）。6月・7月は窓を開いた時にこちらを先に出す。
 * 3. 証の写し: 添付の口の種類 res（su-doc-live.js・最初から新しい保存先だけ・Google ドライブへは写し返さない）。口がまだ無い時は
 *    「証の写しは、準備ができてから付けられます。」と出して写しの欄だけ使えなくする（期限の記録は使える）。ファイル名は「証の種類_日付」に置き換えて送る。
 * ★氏名は画面の中（DOM）だけ。名簿（roster）から番号で引き、localStorage・sessionStorage・URL・console・共通 DB へ出さない。端末に何も残さない
 *   （窓の切り替えの状態も残さない）。外部の AI へ送らない。現場の端末では読まない・出さない。印刷しない。
 * ★保存できなかった時は「保存しました」と出さず、欄の値を残して理由を出す。ほかの人が先に直した（conflict）時はその証だけ読み直す
 *   （ほかの証の保存していない入力は残す）。保存していない入力がある時は、閉じる・別の方を開く・戻る・頁を離れる前に確かめる。
 * ★端末の用途が変わった時（devGen）と、遅れて届いた答えは捨てる。purge（resident-master-boot.js の applyDeviceGuard）は確かめなしで全部捨てる。
 * ★負担割合証の今選んでいる期の記録は「この期の記録を取り消す」で取り消せる（期を取り違えた時の道・統合 0238 の res_ins_del・口が無い時は出さない）。
 * ★7月の一覧は1行保存しても全件を読み直さず、その行と上の数・下の1行だけを描き直す（全件の読み直しは［読み直す］と conflict の時だけ）。
 * ★保存・取り消しが「確かめられませんでした」（時間切れ・通信の失敗）で終わった時は送った値をメモリに控え、次の読み直しで行が送った値どおりなら版を取り直す
 *   （settle・別の方を開く・一覧へ戻る・閉じる・purge で捨てる）。画面で打つ日付は 1900〜2200年だけ通す（ResInsCalc.isInputYmd・読む側は広いまま）。
 * 入口のボタンと件数は rm-lazy.js が最初から持ち、この部品はボタンを押した時に rm-lazy.js が読む。窓を閉じた時はボタンを隠さず件数の文だけ直す。
 * 入居者マスタの画面の部品の名前（devGen・getDeviceRole・msAuthLoad_・navEnter・navLeave・toast・roster）を使う。試験は check/unit/rm_ins_test.js
 */
(function () {
  'use strict';
  if (window.RmLazy && window.RmLazy.has && window.RmLazy.has('ins')) return;   // 2回目に動いた時は何もしない
  var C = window.ResInsCalc;
  if (!C) return;
  var st = null, gen = 0, opener = null;
  var MAX_BYTES = 10 * 1024 * 1024;
  var CARD_KIND = C.CARD_LABEL;   // 証の名前は res-ins-calc.js の1か所から（検品 2026-12-20）
  var EXT = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };

  function el(id) { return document.getElementById(id); }
  function h(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function live() { return typeof getDeviceRole === 'function' && getDeviceRole() !== 'field'; }
  function dgNow() { return typeof devGen !== 'undefined' ? devGen : 0; }
  /* 1回の通信に時計を付ける（返らない時に「保存しています…」のまま止まらないように・su-doc-live.js の withTime と同じ形・反証 L4）。時間切れは AbortError */
  var CALL_MS = 20000;
  function withTime(p, ms) {
    var tm = null;
    var timer = new Promise(function (ok) { tm = setTimeout(function () { ok({ __timeout: true }); }, ms); });
    return Promise.race([Promise.resolve(p), timer]).then(function (r) {
      clearTimeout(tm);
      if (r && r.__timeout) { var e = new Error('時間切れ'); e.name = 'AbortError'; throw e; }
      return r;
    }, function (e) { clearTimeout(tm); throw e; });
  }
  function rpc(name, args) {
    return withTime(msAuthLoad_().then(function () { return window.SUAuth.client().rpc(name, args || {}); }), CALL_MS).then(function (r) {
      if (r && r.error) throw r.error;
      return r ? r.data : null;
    });
  }
  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883' || c === 'PGRST205' || c === '42P01'; }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('証の期限: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }
  function md(s) { var o = C.ymd(s); return o ? o.y + '/' + o.m + '/' + o.d : ''; }
  /* 端末の時計の東京の日付（窓を開いたまま日付が変わったかを見るだけ・今日の値は共通 DB の答えを使う） */
  function tokyoDay() { try { return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); } catch (e) { return ''; } }
  function dayChanged(S) { var d = tokyoDay(); return !!(S.loadDay && d && d !== S.loadDay); }
  /* 医療の期限の上限（共通 DB と同じ「今日の年に11を足した同じ月日」・2月29日は28日） */
  function iryoMax(today) {
    var t = C.ymd(today); if (!t) return '';
    var y = t.y + 11, last = new Date(Date.UTC(y, t.m, 0)).getUTCDate();
    return C.iso({ y: y, m: t.m, d: Math.min(t.d, last) });
  }
  /* 名簿（メモリ）から氏名と居室を番号で引く。名簿に居ない方は番号だけ */
  function who(rid) {
    var list = typeof roster !== 'undefined' && Array.isArray(roster) ? roster : [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r && r.id != null && String(r.id) === rid) return { name: String(r.name || ''), room: String(r.room == null ? '' : r.room) };
    }
    return { name: '', room: '' };
  }
  /* 氏名は姓と名の間でだけ折る（.ins-nm の keep-all） */
  function nameHtml(rid) { var w = who(rid); return '<span class="ins-nm">' + (w.name ? h(w.name) : '（名簿に無い方・No.' + h(rid) + '）') + '</span>'; }
  function confirmAsk(msg) {
    try { if (window.SUDialog && typeof window.SUDialog.confirm === 'function') return Promise.resolve(window.SUDialog.confirm(msg)); } catch (e) { note('確かめの窓', e); }
    return Promise.resolve(window.confirm(msg));
  }

  /* ── 窓 ── */
  function isOpen() { var m = el('mIns'); return !!(m && m.classList.contains('on')); }
  function purge() { gen++; st = null; }
  function open() {
    if (!live()) return;
    var m = el('mIns'); if (!m) return;
    if (isOpen()) return;
    opener = document.activeElement;
    st = { loading: true, msg: '', today: '', people: [], rows: [], tab: '', who: '', forms: {}, dirty: {}, busy: {}, fmsg: {},
      july: {}, jbusy: {}, jmsg: {}, docs: null, loadDay: '', delOk: undefined, pend: {}, dpend: null };
    m.classList.add('on');
    try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ }
    try { el('mInsH').focus(); } catch (e) { /* そのまま */ }
    load();
  }
  function dirtyAny(S) {
    if (!S) return false;
    var k;
    for (k in S.dirty) if (S.dirty[k]) return true;
    for (k in S.july) if (S.july[k] && S.july[k].dirty) return true;
    return !!(S.docs && S.docs.file);
  }
  function shut(fromPop) {
    var m = el('mIns'); if (!m) return true;
    gen++; st = null; m.classList.remove('on');
    var b = el('insBody'); if (b) b.innerHTML = '';
    try { if (!fromPop && el('sc-list') && el('sc-list').classList.contains('on') && typeof navLeave === 'function') navLeave(); } catch (e) { /* そのまま */ }
    try {
      var fb = (opener && opener.focus && document.contains(opener)) ? opener : el('insOpen');
      if (fb && fb.focus) fb.focus();
    } catch (e) { /* そのまま */ }
    /* 入口の件数を読み直す。ボタンは隠さず、読めた時だけ文を直す（読めなければ前の文のまま・検品 2026-12-20） */
    try { if (window.RmIns && typeof window.RmIns.refresh === 'function') window.RmIns.refresh(); } catch (e) { note('件数', e); }
    return true;
  }
  var CLOSE_ASK = '保存していない入力があります。閉じると消えます。閉じますか？';
  /* 閉じる。保存していない入力がある時は確かめる（やめたら開いたまま＝false） */
  function close(fromPop) {
    if (!isOpen()) return true;
    var S = st;
    if (!dirtyAny(S)) return shut(fromPop);
    /* 「戻る」から来た時は、ほかの窓（受診の結果の薬・薬の変更候補・編集画面）と同じくブラウザの窓で聞く。
       画面の中の窓だと、窓が出ている間にもう一度「戻る」を押せて、確かめなしでページごと消える（反証 M2） */
    if (fromPop) {
      if (window.confirm(CLOSE_ASK)) return shut(true);
      try { if (typeof navEnter === 'function') navEnter(); } catch (e) { /* そのまま */ }
      return false;
    }
    return confirmAsk(CLOSE_ASK).then(function (ok) {
      if (st !== S) return true;
      if (!ok) return false;
      return shut(false);
    });
  }

  /* 保存・取り消しが「確かめられませんでした」（時間切れ・通信の失敗）で終わった後の読み直しで、版（rev）を取り直す（3回目の検品）。
     控え（S.pend＝証ごとの送った値・S.dpend＝取り消した期と送った時の欄の形）はメモリだけ。見るのは確かめられなかった後に始めた読み直し（my が控えの after より後）だけ。
     S.pend は行が送った値と合った時・別の方を開く・一覧へ戻る・窓を閉じる・purge・同じ証をもう一度送る・取り消しを送る時に捨てる（合わない読み直しでは捨てない）。
     S.dpend は次の読み直しで1回見て捨てる（照合の検品） */
  function sigOf(kind, x) {   // 証の値を比べる形（'' と null・割合の数と文字・対象外の時の割合をそろえる）
    var na = !!x.na, o = { checkedOn: x.checkedOn || '', na: na };
    if (kind === 'futan') { o.validTo = x.validTo || ''; o.rate = na ? null : C.rateOf(x.rate); }
    if (kind === 'iryo') { o.validTo = x.validTo || ''; o.sub = x.sub || ''; }
    return JSON.stringify(o);
  }
  function settle(S, my) {
    if (!S.who) { S.pend = {}; S.dpend = null; return; }
    Object.keys(S.pend || {}).forEach(function (kind) {
      var p = S.pend[kind];
      if (!p || p.after >= my) return;   // 確かめられなくなる前に始めた読み直しの答えでは決めない
      if (p.rid !== S.who) { delete S.pend[kind]; return; }
      var r = rowOf(S, p.rid, kind, p.f.validTo), fm = S.forms[kind];
      if (!r || sigOf(kind, r) !== p.sig) return;   // 行が無い・送った値と違う時は今のまま（控えは残し、遅れて届いた保存を次の読み直しで見る）
      delete S.pend[kind];
      if (!fm || (kind === 'futan' && fm.validTo !== p.f.validTo)) return;   // 負担割合証の期を変えていたら、その欄の版には触らない
      /* 保存が届いたかは分からない（もともと同じ値・ほかの人が同じ値を入れた時もある）ので、事実だけを出す（照合の検品） */
      if (sigOf(kind, fm) === p.sig) { S.dirty[kind] = false; S.fmsg[kind] = { err: false, text: '入力と同じ内容で保存されています。' }; }   // 欄は fillForms が行の値と版で作り直す
      else fm.rev = r.rev;   // 入力がその後に変わっていれば、入力と「保存していない」の印は残して版だけ替える（次の保存が conflict にならない）
    });
    var dp = S.dpend;
    if (dp && dp.after < my) {
      S.dpend = null;
      var ff = S.forms.futan;
      if (dp.rid === S.who && !rowOf(S, dp.rid, 'futan', dp.end) && ff && ff.validTo === dp.end) {
        if (S.dirty.futan && sigOf('futan', ff) !== dp.fsig) {
          /* 取り消しを送った後に入れ直した入力は残す。行は無くなったので、新しい行として保存できる版（null）にする（照合の検品） */
          ff.rev = null; S.fmsg.futan = { err: false, text: '取り消せていました。保存していない入力は残しています。' };
        } else { S.dirty.futan = false; S.fmsg.futan = { err: false, text: '取り消せていました。' }; }   // 欄は fillForms が読み直した値（行なし）で作り直す
      }
    }
  }
  /* 一覧を読む。開いている方の欄は、保存していない証だけ読み直した値で作り直す */
  function load() {
    var S = st, my = ++gen, dg = dgNow();
    if (!S) return;
    if (S.jtop && S.jtop.shown) S.jtop = null;   // 「期が替わったため…」は7月の一覧に一度描かれた後の次の読み直しで消す（3回目の検品）
    S.loading = true; paint();
    rpc('res_ins_list').then(function (d) {
      if (my !== gen || dg !== dgNow() || st !== S || !live()) return;
      if (!d || d.ok !== true || !C.isYmd(d.today) || !Array.isArray(d.people) || !Array.isArray(d.rows)) throw new Error('bad');
      S.today = d.today; S.people = C.normPeople(d.people); S.rows = C.normRows(d.rows); S.msg = ''; S.loadDay = tokyoDay();
      if (!S.tab) { var mo = C.ymd(d.today).m; S.tab = (mo === 6 || mo === 7) ? 'july' : 'due'; }
      settle(S, my);
      if (S.who) fillForms(S, false);
      /* 7月の一覧の下書きは、作った時の期（listTermEnd）を持つ。読み直して見る期が替わった下書きは捨てて知らせる（構造 5） */
      var lend = C.listTermEnd(S.today), lost = false;
      Object.keys(S.july).forEach(function (rid) {
        var j = S.july[rid];
        if (j && j.dirty && j.term !== lend) { lost = true; delete S.july[rid]; delete S.jmsg[rid]; return; }
        if (j && !j.dirty) delete S.july[rid];
      });
      if (lost) S.jtop = { err: true, text: '期が替わったため、保存していない入力を消しました。' };
    }).catch(function (e) {
      if (my !== gen || dg !== dgNow() || st !== S) return;
      var denied = e && e.code === '42501';   // 断られた（事務所・管理者でない）時は記録に残さない（構造 4）
      S.msg = noFn(e) ? 'まだ使えません（共通のデータベースの更新が要ります）。管理者に知らせてください。' : denied ? DENIED_LIST : '読めませんでした。「読み直す」を押してください。';
      if (!noFn(e) && !denied) note('一覧', e);
    }).then(function () { if (st === S) { S.loading = false; paint(); } });
  }
  /* 負担割合証の記録の取り消しの口（統合 0238 の res_ins_del）があるかを1回だけ確かめる。
     無い番号（0）を送り、口が無い（noFn）時はボタンを出さない。答えが届けば出す（仮置き）。 */
  function probeDel(S) {
    if (!S || S.delOk !== undefined || S.delProbe || !live()) return;   // 現場の端末では聞かない
    var dg = dgNow(); S.delProbe = true;
    rpc('res_ins_del', { p_id: 0, p_rev: 0 }).then(function (d) {
      if (st !== S || dg !== dgNow()) return;
      S.delOk = !!(d && typeof d === 'object'); if (S.who) paint();
    }, function (e) {
      if (st !== S || dg !== dgNow()) return;
      S.delProbe = false;
      if (noFn(e) || (e && e.code === '42501')) S.delOk = false;   // 一時の失敗は、次に方を開いた時に確かめ直す
    });
  }

  /* ── 1人分の欄 ── */
  function rowOf(S, rid, kind, validTo) {
    for (var i = 0; i < S.rows.length; i++) {
      var r = S.rows[i];
      if (r.rid === rid && r.kind === kind && (kind !== 'futan' || r.validTo === validTo)) return r;
    }
    return null;
  }
  function formFrom(S, kind, futanEnd) {
    var rid = S.who;
    if (kind === 'futan') {
      var end = futanEnd || C.termEnd(S.today), r = rowOf(S, rid, 'futan', end);
      return { validTo: end, rate: r && r.rate ? String(r.rate) : '', checkedOn: r ? r.checkedOn : '', na: !!(r && r.na), rev: r ? r.rev : null };
    }
    var x = rowOf(S, rid, kind);
    if (kind === 'kaigo') return { checkedOn: x ? x.checkedOn : '', na: !!(x && x.na), rev: x ? x.rev : null };
    return { sub: x ? x.sub : '', validTo: x ? x.validTo : '', checkedOn: x ? x.checkedOn : '', na: !!(x && x.na), rev: x ? x.rev : null };
  }
  /* 欄を作り直す。all が偽なら保存していない証の欄は残す */
  function fillForms(S, all) {
    ['kaigo', 'futan', 'iryo'].forEach(function (k) {
      if (!all && S.dirty[k]) return;
      S.forms[k] = formFrom(S, k, k === 'futan' && S.forms.futan ? S.forms.futan.validTo : '');
      S.dirty[k] = false;
    });
  }
  function openWho(rid) {
    var S = st; if (!S || S.loading) return;
    var go = function () {
      if (st !== S) return;
      S.who = rid; S.forms = {}; S.dirty = {}; S.fmsg = {}; S.busy = {}; S.docs = null; S.pend = {}; S.dpend = null;
      fillForms(S, true); paint(); loadDocs(); probeDel(S);
      try { var x = el('insWhoH'); if (x) x.focus(); } catch (e) { /* そのまま */ }
    };
    if (S.who && (S.dirty.kaigo || S.dirty.futan || S.dirty.iryo || (S.docs && S.docs.file))) {
      confirmAsk('保存していない入力があります。別の方を開くと消えます。開きますか？').then(function (ok) { if (ok) go(); });
      return;
    }
    go();
  }
  function backToList() {
    var S = st; if (!S) return;
    var go = function () { if (st !== S) return; S.who = ''; S.forms = {}; S.dirty = {}; S.fmsg = {}; S.docs = null; S.pend = {}; S.dpend = null; paint(); };
    if (S.dirty.kaigo || S.dirty.futan || S.dirty.iryo || (S.docs && S.docs.file)) {
      confirmAsk('保存していない入力があります。一覧へ戻ると消えます。戻りますか？').then(function (ok) { if (ok) go(); });
      return;
    }
    go();
  }
  /* 保存する前に確かめる（共通 DB も同じ決まりで断る）。→ 断りの文 / '' */
  function checkForm(S, kind, f) {
    if (f.checkedOn && !C.isInputYmd(f.checkedOn)) return '確かめた日を正しく入れてください。';   // 1900〜2200年だけ（年を2桁で打った日を通さない・3回目の検品）
    if (f.checkedOn && f.checkedOn > S.today) return '確かめた日は今日までの日を入れてください。';
    if (kind === 'futan' && !f.na && !C.rateOf(f.rate)) return '負担の割合（1割・2割・3割）を選ぶか、「対象外」に✔を入れてください。';
    if (kind === 'iryo' && f.validTo) {
      if (!C.isInputYmd(f.validTo)) return '期限を正しく入れてください。';
      if (f.validTo < '2000-01-01' || f.validTo > iryoMax(S.today)) return '期限は 2000年から、今日の11年後までの日を入れてください。';
    }
    return '';
  }
  /* 一覧を読むのを断られた（42501）時の文（担当者会議の記録の readrole と同じ文・構造 4・仮置き） */
  var DENIED_LIST = 'このアカウントでは読めません。事務所・管理者のアカウントでログインし直してください。';
  var REFUSE = {
    badkind: '保存できませんでした。画面を読み込み直してから、もう一度入れてください。',
    badrow: '入れた値の組み合わせが正しくありません。割合・期限・対象外を確かめてください。',
    baddate: '日付が正しくありません（確かめた日は今日まで、期限は 2000年から今日の11年後まで）。',
    notfound: 'この方は入居者マスタに見つかりません。「読み直す」を押してください。',
    denied: 'このアカウントでは保存できません。管理者に知らせてください。'
  };
  function argsOf(S, kind, f, rid) {
    return { p_resident: rid, p_kind: kind,
      p_valid_to: kind === 'kaigo' ? null : (f.validTo || null),
      p_checked: f.checkedOn || null,
      p_rate: kind === 'futan' && !f.na ? C.rateOf(f.rate) : null,
      p_sub: kind === 'iryo' && f.sub ? f.sub : null,
      p_na: !!f.na, p_rev: f.rev == null ? null : f.rev };
  }
  /* 1つの証を保存する。done(ok, msg, conflict, 答え, 確かめられなかった) */
  function put(S, kind, f, rid, done) {
    var dg = dgNow(), my = gen;
    rpc('res_ins_put', argsOf(S, kind, f, rid)).then(function (d) {
      if (st !== S || dg !== dgNow() || !live()) return;
      /* 直すものが無い保存は written:false（統合 0238）。保存はできているので「変わっていません」と出す */
      if (d && d.ok === true && d.written === true) return done(true, '保存しました。', false, d);
      if (d && d.ok === true && d.written === false) return done(true, '前と同じ内容なので、変わっていません。', false, d);
      var c = d && typeof d.error === 'string' ? d.error : '';
      if (c === 'conflict') return done(false, 'ほかの人が先に直しました。読み直します。', true);
      if (!REFUSE[c]) note('保存', { message: 'ok:false ' + c });
      done(false, REFUSE[c] || '保存できませんでした。もう一度押してください。', false);
    }).catch(function (e) {
      if (st !== S || dg !== dgNow()) return;
      if (e && e.code === '42501') return done(false, REFUSE.denied, false);
      if (noFn(e)) return done(false, 'まだ使えません（共通のデータベースの更新が要ります）。管理者に知らせてください。', false);
      note('保存', e);
      done(false, '保存できたか確かめられませんでした。通信を確かめて、「読み直す」を押してから確かめてください。', false, null, true);
    });
    return my;
  }
  var DAY_MSG = '日付が変わったので読み直しました。内容を確かめて、もう一度保存してください。';
  function saveCard(kind) {
    var S = st; if (!S || !S.who || S.busy[kind]) return;
    var f = S.forms[kind], rid = S.who;
    if (dayChanged(S)) { S.fmsg[kind] = { err: true, text: DAY_MSG }; load(); return; }   // 入力は残る（fillForms は保存していない証を残す）
    var why = checkForm(S, kind, f);
    if (why) { S.fmsg[kind] = { err: true, text: why }; paint(); return; }
    S.busy[kind] = true; S.fmsg[kind] = { err: false, text: '保存しています…' }; paint();
    if (S.pend) delete S.pend[kind];   // 同じ証をもう一度送る時は、前の確かめられなかった控えを捨てる
    if (kind === 'futan') S.dpend = null;
    var sent = { validTo: f.validTo || '', sig: sigOf(kind, f) };   // 送った値の控え（f は入力で書き換わるので、送った時の形で持つ）
    put(S, kind, f, rid, function (ok, text, conflict, d, unknown) {
      if (st !== S) return;
      var same = S.who === rid;   // 押した時の方が今も開いている時だけ、欄の文と busy を書く
      if (same) S.busy[kind] = false;
      if (unknown && same) { S.pend = S.pend || {}; S.pend[kind] = { rid: rid, f: sent, sig: sent.sig, after: gen }; }
      if (ok || conflict) {
        if (same) {
          S.dirty[kind] = false;   // 保存できた証と、先に直された証だけ読み直した値にする（ほかの証の入力は残す）
          if (ok && d && typeof d.rev === 'number' && S.forms[kind]) S.forms[kind].rev = d.rev;   // 読み直せなくても次の保存が新しい版で送れる
          S.fmsg[kind] = { err: !ok, text: conflict ? text + '内容を確かめて、もう一度入れてください。' : text };
        }
        load();
        return;
      }
      if (same) { S.fmsg[kind] = { err: true, text: text }; paint(); }   // 欄の値は残す
    });
  }
  /* 負担割合証の今選んでいる期の記録を取り消す（期を取り違えて入れた時に直す道・統合 0238 の res_ins_del） */
  function delFutan() {
    var S = st; if (!S || !S.who || S.busy.futan || S.delOk !== true || !live()) return;
    var rid = S.who, end = S.forms.futan && S.forms.futan.validTo, r = rowOf(S, rid, 'futan', end), dg = dgNow();
    if (!r) return;
    var y = C.ymd(end).y;
    S.busy.futan = true; paint();   // 確かめを聞く前に止める（2回押しで窓が2つ積まれない）
    /* 負担割合証の欄に保存していない入力があれば、それも消えることを書き添える（反証 L2・構造 7） */
    confirmAsk((y - 1) + '年8月〜' + y + '年7月31日までの負担割合証の記録を取り消します。' + (S.dirty.futan ? '保存していない負担割合証の入力も消えます。' : '') + 'よろしいですか').then(function (ok) {
      if (st !== S || S.who !== rid || dg !== dgNow() || !live()) return null;   // 確かめている間に現場の端末へ変わったら送らない
      if (!ok) { S.busy.futan = false; paint(); return null; }
      S.fmsg.futan = { err: false, text: '取り消しています…' }; paint();
      if (S.pend) delete S.pend.futan;   // 取り消しを送る時は、負担割合証の保存と取り消しの控えを両方捨ててから置き直す（照合の検品）
      S.dpend = null;
      var fsig = sigOf('futan', S.forms.futan);   // 送った時の欄の形（読み直しの時に入れ直したかを見る）
      return rpc('res_ins_del', { p_id: r.id, p_rev: r.rev }).then(function (d) {
        if (st !== S || dg !== dgNow() || !live()) return;
        var same = S.who === rid;
        if (same) S.busy.futan = false;
        var c = d && typeof d.error === 'string' ? d.error : '';
        if (d && d.ok === true && d.deleted === true) {
          if (same) { S.dirty.futan = false; S.fmsg.futan = { err: false, text: '取り消しました。' }; }   // 期は今のまま、読み直した値で欄を作り直す
          load(); return;
        }
        if (c === 'conflict' || c === 'notfound') {
          if (same) { S.dirty.futan = false; S.fmsg.futan = { err: true, text: (c === 'conflict' ? 'ほかの人が先に直しました。' : 'この記録はもうありません。') + '読み直します。取り消してはいません。' }; }
          load(); return;
        }
        if (!REFUSE[c]) note('取り消し', { message: 'ok:false ' + c });
        var why = c === 'badkind' ? '取り消せませんでした。画面を読み込み直してから、もう一度押してください。' : c === 'denied' ? REFUSE.denied : '取り消せませんでした。もう一度押してください。';
        if (same) { S.fmsg.futan = { err: true, text: why }; paint(); }
      }, function (e) {
        if (st !== S || dg !== dgNow()) return;
        var same = S.who === rid;
        if (same) S.busy.futan = false;
        if (noFn(e)) S.delOk = false;
        else if (!(e && e.code === '42501')) { note('取り消し', e); if (same) S.dpend = { rid: rid, end: end, after: gen, fsig: fsig }; }   // 確かめられなかった: 次の読み直しで行が無ければ「取り消せていました」
        if (same) {
          S.fmsg.futan = { err: true, text: e && e.code === '42501' ? REFUSE.denied : noFn(e) ? 'まだ使えません（共通のデータベースの更新が要ります）。' : '取り消せたか確かめられませんでした。「読み直す」を押してから確かめてください。' };
          paint();
        }
      });
    });
  }

  /* ── 負担割合証の確かめ（7月）── */
  function julyDraft(S, x) {
    var j = S.july[x.rid];
    if (j) return j;
    return { rate: x.na ? 'na' : (x.now ? String(x.now) : ''), checkedOn: x.checkedOn || S.today, dirty: false, term: C.listTermEnd(S.today) };   // term: 作った時の期
  }
  /* 保存できた行を答えの版とその場の値で手元の行に入れる（全件は読み直さない） */
  function keepRow(S, rid, end, f, d) {
    var r = rowOf(S, rid, 'futan', end), rate = f.na ? null : C.rateOf(f.rate);
    if (r) {
      r.checkedOn = f.checkedOn || ''; r.rate = rate; r.na = !!f.na;
      if (d && typeof d.rev === 'number') r.rev = d.rev;
      return;
    }
    S.rows.push({ id: d && typeof d.id === 'number' ? d.id : -1, rid: rid, kind: 'futan', validTo: end, checkedOn: f.checkedOn || '', rate: rate, sub: '', na: !!f.na,
      rev: d && typeof d.rev === 'number' ? d.rev : null });
  }
  function saveJuly(rid) {
    var S = st; if (!S || S.jbusy[rid]) return;
    var end = C.listTermEnd(S.today);
    var x = C.julyList(S.people, S.rows, S.today).filter(function (y) { return y.rid === rid; })[0];
    if (!x) return;
    var j = julyDraft(S, x);
    if (dayChanged(S)) { S.july[rid] = j; S.jmsg[rid] = { err: true, text: DAY_MSG }; load(); return; }   // 入力中の行は残る
    var f = { validTo: end, rate: j.rate === 'na' ? '' : j.rate, na: j.rate === 'na', checkedOn: j.checkedOn, rev: x.row ? x.row.rev : null };
    var why = !j.rate ? '今回の割合を選んでください（証が無い方は「対象外」）。' : (!j.checkedOn ? '確かめた日を入れてください。' : checkForm(S, 'futan', f));
    if (why) { S.jmsg[rid] = { err: true, text: why }; paintJulyRow(S, rid); return; }
    S.july[rid] = j; S.jbusy[rid] = true; S.jmsg[rid] = { err: false, text: '保存しています…' }; paintJulyRow(S, rid);
    put(S, 'futan', f, rid, function (ok, text, conflict, d) {
      if (st !== S) return;
      S.jbusy[rid] = false;
      if (conflict) {   // 全件を読み直すのは［読み直す］と conflict の時だけ
        delete S.july[rid];
        S.jmsg[rid] = { err: true, text: text + '内容を確かめて、もう一度入れてください。' };
        load();
        return;
      }
      if (ok) {
        keepRow(S, rid, end, f, d);
        if (!S.july[rid] || S.july[rid] === j) delete S.july[rid];
        S.jmsg[rid] = { err: false, text: text };
      } else S.jmsg[rid] = { err: true, text: text };
      paintJulyRow(S, rid);
    });
  }
  function noticeText(S) {
    var L = C.julyList(S.people, S.rows, S.today);
    return C.noticeLine(L, function (rid) { return who(rid).name; }, C.termStart(C.listTermEnd(S.today)));
  }
  function copyNotice() {
    var ta = el('insNotice'); if (!ta) return;
    function sel(msg) { try { ta.focus(); ta.select(); } catch (e) { /* そのまま */ } if (typeof toast === 'function') toast(msg); }
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(ta.value).then(function () { sel('写しました。請求の担当へ渡してください。'); }, function () { sel('文字を選びました。「コピー」を押して、請求の担当へ渡してください。'); });
        return;
      }
    } catch (e) { /* 下で選ぶ */ }
    sel('文字を選びました。「コピー」を押して、請求の担当へ渡してください。');
  }

  /* ── 証の写し（su-doc-live.js の種類 res）── */
  function D() { return window.SUDocLive && typeof window.SUDocLive.res === 'function' ? window.SUDocLive : null; }
  function loadDocs() {
    var S = st; if (!S || !S.who) return;
    var rid = S.who, dg = dgNow();
    var keep = S.docs && S.docs.rid === rid ? S.docs : null;
    S.docs = { rid: rid, loading: true, files: [], msg: '', off: false, busy: false, kind: keep ? keep.kind : 'kaigo', file: keep ? keep.file : null, fmsg: keep ? keep.fmsg : null };
    var dd = S.docs;
    var L = D();
    if (L) return docsList(S, dd, rid, dg, L);
    /* 添付の部品（su-doc-live.js）を窓を開いた時に読めなかった時は、方を開くたびにもう一度読みに行く（構造 3） */
    var off = function () { if (st !== S || S.docs !== dd || dg !== dgNow()) return; dd.loading = false; dd.off = true; dd.msg = '証の写しの部品を読み込めませんでした。画面を読み込み直すと使えます。期限の記録は使えます。'; paint(); };
    paint();
    var R = window.RmLazy, src = R && R.FILES && R.FILES.ins && R.FILES.ins.opt && R.FILES.ins.opt[0];
    if (!R || typeof R.loadFile !== 'function' || !src) return off();
    R.loadFile(src).then(function () {
      if (st !== S || S.docs !== dd || dg !== dgNow()) return;
      var L2 = D();
      if (L2) docsList(S, dd, rid, dg, L2); else off();
    }, function (e) { note('写しの部品', e); off(); });
  }
  function docsList(S, dd, rid, dg, L) {
    if (typeof L.ownerOk === 'function' && !L.ownerOk(rid)) { dd.loading = false; dd.off = true; dd.msg = 'この方は写しを付けられません（番号の形）。'; paint(); return; }
    paint();
    Promise.resolve(L.res({ action: 'filesGet', owner: rid }, null, { liveOnly: true })).then(function (r) {
      if (st !== S || !S.docs || S.docs.rid !== rid || dg !== dgNow()) return;
      S.docs.loading = false;
      if (r && r.ok === true && Array.isArray(r.files)) { S.docs.files = r.files; S.docs.msg = ''; }
      else { S.docs.off = !!(r && (r.notyet || r.badowner)); S.docs.msg = String(r && r.error || '証の写しの一覧を読めませんでした。'); }
      paint();
    }, function (e) {
      if (st !== S || !S.docs || S.docs.rid !== rid || dg !== dgNow()) return;
      note('写しの一覧', e); S.docs.loading = false; S.docs.msg = '証の写しの一覧を読めませんでした。'; paint();
    });
  }
  function readB64(file) {
    return new Promise(function (ok, ng) {
      var fr = new FileReader();
      fr.onerror = function () { ng(new Error('read')); };
      fr.onload = function () { var s = String(fr.result || ''), i = s.indexOf(','); if (s.slice(0, 5) === 'data:' && i > 0) ok(s.slice(i + 1)); else ng(new Error('read')); };
      fr.readAsDataURL(file);
    });
  }
  function upload() {
    var S = st, L = D(); if (!S || !S.docs || !L || S.docs.busy || S.docs.off) return;
    var dd = S.docs, rid = dd.rid, f = dd.file, dg = dgNow();
    if (!f) { dd.fmsg = { err: true, text: '付けるファイルを選んでください。' }; paint(); return; }
    var mime = String(f.type || '').toLowerCase();
    if (!EXT[mime]) { dd.fmsg = { err: true, text: '付けられるのは PDF・JPEG・PNG だけです。' }; paint(); return; }
    if (f.size > MAX_BYTES) { dd.fmsg = { err: true, text: 'ファイルが大きすぎます（1つ 10MB まで）。' }; paint(); return; }
    var kind = CARD_KIND[dd.kind] ? dd.kind : 'kaigo';
    dd.busy = true; dd.fmsg = { err: false, text: '付けています…' }; paint();
    readB64(f).then(function (b64) {
      if (st !== S || S.docs !== dd || dg !== dgNow()) return null;
      /* ファイル名は「証の種類_日付」に置き換える（元のファイル名に氏名が入っていても共通 DB へ送らない） */
      return L.res({ action: 'uploadFile', owner: rid, name: CARD_KIND[kind] + '_' + S.today + EXT[mime], mime: mime, kind: kind, title: CARD_KIND[kind], dataB64: b64 }, null, { liveOnly: true });
    }, function () { return { ok: false, error: 'ファイルを読めませんでした。選び直してください。' }; }).then(function (r) {
      if (r === null || st !== S || S.docs !== dd) return;
      dd.busy = false;
      if (r && r.ok === true) { dd.file = null; dd.fmsg = { err: false, text: '付けました。' }; loadDocs(); return; }
      dd.fmsg = { err: true, text: String(r && r.error || '付けられませんでした。もう一度押してください。') }; paint();
    }, function (e) {
      if (st !== S || S.docs !== dd) return;
      note('写しを付ける', e); dd.busy = false; dd.fmsg = { err: true, text: '付けられたか確かめられませんでした。一覧を確かめてください。' }; loadDocs();
    });
  }
  function openDoc(fid) {
    var S = st, L = D(); if (!S || !S.docs || !L) return;
    var dd = S.docs, rid = dd.rid, dg = dgNow(), w = null;
    var gone = function () { return st !== S || S.docs !== dd || dg !== dgNow() || !live(); };
    var shutW = function () { try { if (w) w.close(); } catch (e) { /* そのまま */ } };
    try { w = window.open('', '_blank'); } catch (e) { w = null; }
    Promise.resolve(L.open('res', rid, fid)).then(function (r) {
      if (gone()) { shutW(); return; }   // 押した後に窓を閉じた・別の方へ移った・端末の用途が変わった時は、開いたタブを閉じる
      if (!r || !r.ok || !r.blob) {
        shutW();
        dd.fmsg = { err: true, text: String(r && r.error || '開けませんでした。もう一度押してください。') }; paint();
        return;
      }
      var url = URL.createObjectURL(r.blob);
      if (w) w.location.href = url;
      else { dd.fmsg = { err: true, text: '新しいタブを開けませんでした。ブラウザのポップアップの許可を確かめてください。' }; paint(); }
      setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* そのまま */ } }, 300000);
    }, function (e) { note('写しを開く', e); shutW(); });
  }
  function removeDoc(fid) {
    var S = st, L = D(); if (!S || !S.docs || !L || S.docs.busy) return;
    var dd = S.docs, rid = dd.rid;
    dd.busy = true; paint();   // 確かめを聞く前に止める（2回押しで確かめの窓が2つ積まれない）
    confirmAsk('この写しを消します。消した写しは画面から元に戻せません。消しますか？').then(function (ok) {
      if (st !== S || S.docs !== dd) return null;
      if (!ok) { dd.busy = false; paint(); return null; }
      dd.fmsg = { err: false, text: '消しています…' }; paint();
      return L.res({ action: 'removeFile', owner: rid, fid: fid }, null, { liveOnly: true });
    }).then(function (r) {
      if (r === null || r === undefined || st !== S || S.docs !== dd) return;
      dd.busy = false;
      if (r && r.ok === true) { dd.fmsg = { err: false, text: '消しました。' }; loadDocs(); return; }
      dd.fmsg = { err: true, text: String(r && r.error || '消せませんでした。もう一度押してください。') }; paint();
    }, function (e) { note('写しを消す', e); if (st === S && S.docs === dd) { dd.busy = false; dd.fmsg = { err: true, text: '消せたか確かめられませんでした。一覧を確かめてください。' }; loadDocs(); } });
  }

  /* ── 描く ── */
  function msgHtml(m) { return m && m.text ? '<p class="ins-msg' + (m.err ? ' err' : '') + '" role="' + (m.err ? 'alert' : 'status') + '">' + h(m.text) + '</p>' : ''; }
  function tag(b) { return C.BUCKET_LABEL[b] ? '<span class="ins-tag ins-' + h(b) + '">' + h(C.BUCKET_LABEL[b]) + '</span>' : ''; }
  function lineKind(x) {
    if (x.kind === 'iryo') return C.KIND_LABEL.iryo + (x.sub ? '（' + C.SUB_LABEL[x.sub] + '）' : '');
    return C.KIND_LABEL[x.kind];
  }
  /* 899px 以下は1行を縦のカードにする（resident-master.css）。.ins-lbl は狭い幅だけに出す項目の名前 */
  function lbl(t) { return '<span class="ins-lbl">' + t + ' </span>'; }
  /* 6/1〜7/31 に入居者マスタの負担割合を次の期の割合へ先に直した方の知らせ（⚠ の代わり・落ち着いた色の .ins-msg・3回目の検品）。〇割は今の期の行の割合 */
  function earlyText(rate) { return '入居者マスタの負担割合は8月からの割合になっています（7月分までは' + h(rate) + '割）。'; }
  function dueHtml(S) {
    var L = C.lines(C.items(S.people, S.rows, S.today));
    var c = C.counts(S.people, S.rows, S.today);
    var o = '<p class="ins-sub">期限切れ ' + c.over + '・30日以内 ' + c.d30 + '・60日以内 ' + c.d60 + '（認定の期限は入居者マスタの認定期間）。氏名を押すと、その方の証を直せます。</p>';
    o += '<div class="ins-tblw"><table class="ins-tbl ins-due"><thead><tr><th scope="col">氏名</th><th scope="col">居室</th><th scope="col">証</th><th scope="col">期限</th><th scope="col">あと／超過</th><th scope="col">確かめた日</th></tr></thead><tbody>';
    o += L.map(function (x) {
      var w = who(x.rid);
      return '<tr class="ins-r ins-r-' + h(x.bucket) + '"><td class="ins-c-nm"><button type="button" class="ins-who" data-ins-who="' + h(x.rid) + '">' + nameHtml(x.rid) + '</button></td>' +
        '<td class="ins-c-rm">' + (w.room ? lbl('居室') : '') + h(w.room) + '</td><td class="ins-c-kd">' + h(lineKind(x)) + (x.mismatch ? '<br><span class="ins-warn">⚠ 入居者マスタの負担割合と違います</span>' : '') + (x.early ? '<br><span class="ins-msg">' + earlyText(x.curRate) + '</span>' : '') + '</td>' +
        '<td class="ins-c-end">' + lbl('期限') + (x.end ? h(md(x.end)) : '—') + '</td><td class="ins-c-left">' + tag(x.bucket) + (x.days != null && x.bucket !== 'na' ? ' ' + h(C.daysText(x.days)) : '') + '</td>' +
        '<td class="ins-c-ck">' + lbl('確かめた日') + (x.checkedOn ? h(md(x.checkedOn)) : '—') + '</td></tr>';
    }).join('');
    return o + '</tbody></table></div>';
  }
  function dis(S, k) { return S.busy[k] ? ' disabled' : ''; }   // 保存の答えを待つ間は、その証の入力欄も止める
  function checkRow(id, label, f, k, d) {
    return '<label class="ins-f" for="' + id + '"><span>' + label + '</span><input type="date" id="' + id + '" data-ins-f="' + k + '" value="' + h(f.checkedOn || '') + '" max="' + h(st.today) + '"' + d + '></label>';
  }
  function naRow(id, f, k, d) {
    return '<label class="ins-chk" for="' + id + '"><input type="checkbox" id="' + id + '" data-ins-f="' + k + '.na"' + (f.na ? ' checked' : '') + d + '> 対象外（この証が無い方）</label>';
  }
  function saveBtn(S, k, extra) {
    return '<div class="ins-act"><button type="button" class="btn btn-pri" data-ins-save="' + k + '"' + dis(S, k) + '>' + h(CARD_KIND[k]) + 'を保存</button>' + (extra || '') +
      '<span class="ins-dirty" id="insDirty_' + k + '"' + (S.dirty[k] ? '' : ' hidden') + '>保存していない入力があります</span></div>' + msgHtml(S.fmsg[k]);
  }
  function whoHtml(S) {
    var rid = S.who, it = C.items(S.people, S.rows, S.today).filter(function (x) { return x.rid === rid; })[0];
    var w = who(rid);
    var o = '<div class="ins-whohead"><h3 id="insWhoH" tabindex="-1" class="ins-h">' + nameHtml(rid) + (w.room ? '<span class="ins-room">居室 ' + h(w.room) + '</span>' : '') + '</h3>' +
      '<button type="button" class="btn btn-gray" id="insBack">← 一覧へ戻る</button></div>';
    if (!it) return o + '<p class="ins-msg err" role="alert">この方は在籍の一覧にいません。「読み直す」を押してください。</p>';
    if (!S.forms.futan) fillForms(S, false);
    var fk = S.forms.kaigo, ff = S.forms.futan, fi = S.forms.iryo;
    var dk = dis(S, 'kaigo'), df = dis(S, 'futan'), di = dis(S, 'iryo');
    /* 介護保険の被保険者証（認定の期限は読むだけ） */
    o += '<section class="ins-card" aria-labelledby="insKH"><h4 id="insKH">介護保険の被保険者証</h4>' +
      '<p class="ins-sub">認定の期限: ' + (it.cert.end ? h(md(it.cert.end)) + ' ' + tag(it.cert.bucket) + ' ' + h(C.daysText(it.cert.days)) : (fk.na ? '対象外' : '未登録')) +
      '（入居者マスタの認定期間で直します）</p>' +
      '<div class="ins-grid">' + checkRow('insKC', '確かめた日', fk, 'kaigo.checkedOn', dk) + naRow('insKN', fk, 'kaigo', dk) + '</div>' + saveBtn(S, 'kaigo') + '</section>';
    /* 負担割合証（期を選ぶ・割合・確かめた日・対象外）。期の選択肢は重ねを外す */
    var ends = [];
    [C.termEnd(S.today), C.listTermEnd(S.today)].concat(S.rows.filter(function (r) { return r.rid === rid && r.kind === 'futan'; }).map(function (r) { return r.validTo; }))
      .forEach(function (e) { if (e && ends.indexOf(e) < 0) ends.push(e); });
    ends.sort().reverse();
    var has = !!rowOf(S, rid, 'futan', ff.validTo);
    var delBtn = has && S.delOk === true ? '<button type="button" class="btn btn-gray" data-ins-fdel="1"' + df + '>この期の記録を取り消す</button>' : '';
    o += '<section class="ins-card" aria-labelledby="insFH"><h4 id="insFH">負担割合証</h4>' +
      (it.futan.early ? '<p class="ins-msg" role="status">' + earlyText(it.futan.curRate) + '</p>' : '') +
      (it.futan.mismatch ? '<p class="ins-warn" role="status">⚠ 今の期の割合（' + h(it.futan.cur.rate) + '割）が入居者マスタの負担割合（' + h(it.copay) + '割）と違います。入居者マスタの編集画面で直してください（自動では直しません）。</p>' : '') +
      '<div class="ins-grid"><label class="ins-f" for="insFT"><span>期（いつまで）</span><select id="insFT" data-ins-f="futan.validTo"' + df + '>' +
      ends.map(function (e) { var y = C.ymd(e).y; return '<option value="' + h(e) + '"' + (ff.validTo === e ? ' selected' : '') + '>' + (y - 1) + '年8月〜' + y + '年7月31日まで</option>'; }).join('') + '</select></label>' +
      '<label class="ins-f" for="insFR"><span>負担の割合</span><select id="insFR" data-ins-f="futan.rate"' + df + '><option value="">（選ぶ）</option>' +
      ['1', '2', '3'].map(function (v) { return '<option value="' + v + '"' + (ff.rate === v ? ' selected' : '') + '>' + v + '割</option>'; }).join('') + '</select></label>' +
      checkRow('insFC', '確かめた日', ff, 'futan.checkedOn', df) + naRow('insFN', ff, 'futan', df) + '</div>' + saveBtn(S, 'futan', delBtn) + '</section>';
    /* 医療保険証・資格確認書 */
    o += '<section class="ins-card" aria-labelledby="insIH"><h4 id="insIH">医療保険証・資格確認書</h4><div class="ins-grid">' +
      '<label class="ins-f" for="insIS"><span>種類</span><select id="insIS" data-ins-f="iryo.sub"' + di + '><option value="">（選ぶ）</option>' +
      C.SUBS.map(function (v) { return '<option value="' + v + '"' + (fi.sub === v ? ' selected' : '') + '>' + h(C.SUB_LABEL[v]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="ins-f" for="insIV"><span>期限（無ければ空）</span><input type="date" id="insIV" data-ins-f="iryo.validTo" value="' + h(fi.validTo || '') + '"' + di + '></label>' +
      checkRow('insIC', '確かめた日', fi, 'iryo.checkedOn', di) + naRow('insIN', fi, 'iryo', di) + '</div>' + saveBtn(S, 'iryo') + '</section>';
    o += docsHtml(S);
    return o;
  }
  function docsHtml(S) {
    var dd = S.docs;
    var o = '<section class="ins-card" aria-labelledby="insDH"><h4 id="insDH">証の写し（PDF・JPEG・PNG）</h4>';
    if (!dd || dd.loading) return o + '<p class="ins-sub" role="status">読み込んでいます…</p></section>';
    if (dd.msg) o += '<p class="ins-msg' + (dd.off ? '' : ' err') + '" role="status">' + h(dd.msg) + '</p>';
    if (dd.off) return o + '</section>';
    o += dd.files.length ? '<ul class="ins-files">' + dd.files.map(function (f) {
      var k = CARD_KIND[f.kind] || '証';
      return '<li><span class="ins-fname">' + h(k) + '<span class="ins-room">' + h(md(String(f.addedAt || '').slice(0, 10))) + '</span></span>' +
        '<span class="ins-fbtn"><button type="button" class="btn btn-gray" data-ins-dopen="' + h(f.fid) + '">開く</button> ' +
        '<button type="button" class="btn btn-gray" data-ins-ddel="' + h(f.fid) + '"' + (dd.busy ? ' disabled' : '') + '>消す</button></span></li>';
    }).join('') + '</ul>' : '<p class="ins-sub">まだ写しはありません。</p>';
    o += '<div class="ins-grid"><label class="ins-f" for="insDK"><span>証の種類</span><select id="insDK" data-ins-dkind="1">' +
      Object.keys(CARD_KIND).map(function (k) { return '<option value="' + k + '"' + (dd.kind === k ? ' selected' : '') + '>' + h(CARD_KIND[k]) + '</option>'; }).join('') + '</select></label>' +
      '<label class="ins-f" for="insDF"><span>ファイル</span><input type="file" id="insDF" data-ins-dfile="1" accept="application/pdf,image/jpeg,image/png"></label></div>' +
      '<div class="ins-act"><button type="button" class="btn btn-pri" id="insDUp"' + (dd.busy ? ' disabled' : '') + '>写しを付ける</button>' +
      (dd.file ? '<span class="ins-dirty">選んだファイルをまだ付けていません</span>' : '') + '</div>' + msgHtml(dd.fmsg);
    return o + '</section>';
  }
  function julySorted(S) {
    return C.julyList(S.people, S.rows, S.today).slice().sort(function (a, b) { var ra = who(a.rid).room, rb = who(b.rid).room; return ra < rb ? -1 : ra > rb ? 1 : a.rid < b.rid ? -1 : a.rid > b.rid ? 1 : 0; });
  }
  function julySumHtml(S) {
    var sm = C.julySummary(C.julyList(S.people, S.rows, S.today)), y = C.ymd(C.listTermEnd(S.today)).y - 1;
    return '<strong>確かめ済み ' + sm.done + '／全 ' + sm.all + '</strong>（' + y + '年8月1日から ' + (y + 1) + '年7月31日までの負担割合証）。届いた証を見て、今回の割合と確かめた日を入れて保存します。';
  }
  function julyCells(S, x, i) {
    var j = julyDraft(S, x), w = who(x.rid), rid = h(x.rid), idr = 'insJR' + i, idc = 'insJC' + i, d = S.jbusy[x.rid] ? ' disabled' : '';
    var state = x.done ? (x.changed ? '⚠ 割合が変わった' : x.na ? '確かめ済み（対象外）' : '確かめ済み') : 'まだ';   // 対象外と割合ありの間の変化も「変わった」（本人指示 2026-12-20）
    return '<td class="ins-j-nm">' + nameHtml(x.rid) + '</td><td class="ins-j-rm">' + (w.room ? lbl('居室') : '') + h(w.room) + '</td>' +
      '<td class="ins-j-prev">' + lbl('前') + (x.prev ? h(x.prev) + '割' + (x.prevFrom === 'master' ? '<span class="ins-room">（入居者マスタ）</span>' : '') : x.prevNa ? h('対象外') : '—') + '<span class="ins-lbl"> →</span></td>' +
      '<td class="ins-j-now"><label class="ins-sr" for="' + idr + '">今回の割合</label><select id="' + idr + '" data-ins-jrate="' + rid + '"' + d + '><option value="">（選ぶ）</option>' +
      ['1', '2', '3'].map(function (v) { return '<option value="' + v + '"' + (j.rate === v ? ' selected' : '') + '>' + v + '割</option>'; }).join('') +
      '<option value="na"' + (j.rate === 'na' ? ' selected' : '') + '>対象外</option></select></td>' +
      '<td class="ins-j-dt">' + lbl('確かめた日') + '<label class="ins-sr" for="' + idc + '">確かめた日</label><input type="date" id="' + idc + '" data-ins-jdate="' + rid + '" value="' + h(j.checkedOn) + '" max="' + h(S.today) + '"' + d + '></td>' +
      '<td class="ins-j-st">' + h(state) + '<span class="ins-dirty" id="insJD_' + rid + '"' + (j.dirty ? '' : ' hidden') + '>保存していません</span>' + msgHtml(S.jmsg[x.rid]) + '</td>' +
      '<td class="ins-j-sv"><button type="button" class="btn btn-pri" data-ins-jsave="' + rid + '"' + d + '>保存</button></td>';
  }
  function julyHtml(S) {
    var L = julySorted(S);
    if (S.jtop) S.jtop.shown = true;
    var o = msgHtml(S.jtop) + '<p class="ins-sub" id="insJSum">' + julySumHtml(S) + '</p>';
    o += '<div class="ins-tblw"><table class="ins-tbl ins-july"><thead><tr><th scope="col">氏名</th><th scope="col">居室</th><th scope="col">前の割合</th><th scope="col">今回の割合</th><th scope="col">確かめた日</th><th scope="col">状態</th><th scope="col"><span class="ins-sr">保存</span></th></tr></thead><tbody>';
    o += L.map(function (x, i) { return '<tr id="insJRow_' + h(x.rid) + '" class="ins-jr' + (x.changed ? ' ins-r-chg' : '') + '">' + julyCells(S, x, i) + '</tr>'; }).join('');
    o += '</tbody></table></div>';
    o += '<div class="ins-notice"><label for="insNotice">請求の担当へ知らせる1行（写して渡してください）</label>' +
      '<textarea id="insNotice" readonly rows="4">' + h(noticeText(S)) + '</textarea>' +
      '<button type="button" class="btn btn-gray" id="insCopy">写す</button></div>';
    return o;
  }
  /* 7月の一覧の1行だけを描き直す（ほかの行の入力中の値・焦点を落とさない）。上の数と下の1行も直す。置き場が見つからなければ全体を描く */
  function paintJulyRow(S, rid) {
    if (st !== S) return;
    var L = julySorted(S), i = -1;
    for (var k = 0; k < L.length; k++) if (L[k].rid === rid) { i = k; break; }
    var tr = el('insJRow_' + rid), sum = el('insJSum'), ta = el('insNotice');
    if (S.tab !== 'july' || i < 0 || !tr || !sum || !ta) { paint(); return; }
    tr.className = 'ins-jr' + (L[i].changed ? ' ins-r-chg' : '');
    tr.innerHTML = julyCells(S, L[i], i);
    sum.innerHTML = julySumHtml(S);
    ta.value = noticeText(S);
  }
  function paint() {
    var b = el('insBody'); if (!b || !st) return;
    var S = st, o = '';
    if (S.loading && !S.today) o += '<p class="ins-sub" role="status">読み込んでいます…</p>';
    if (S.msg) o += '<p class="ins-msg err" role="alert">' + h(S.msg) + '</p>';
    if (S.today && !S.msg) {
      var y = C.ymd(C.listTermEnd(S.today)).y - 1;
      o += '<div class="ins-tabs" role="tablist" aria-label="表示">' +
        '<button type="button" role="tab" class="ins-tab' + (S.tab === 'due' ? ' on' : '') + '" aria-selected="' + (S.tab === 'due') + '" data-ins-tab="due">期限の近い順</button>' +
        '<button type="button" role="tab" class="ins-tab' + (S.tab === 'july' ? ' on' : '') + '" aria-selected="' + (S.tab === 'july') + '" data-ins-tab="july">負担割合証の確かめ（' + y + '年8月から）</button></div>';
      if (S.loading) o += '<p class="ins-sub" role="status">読み直しています…</p>';
      if (!S.people.length) o += '<p class="ins-sub">在籍の方がいません。</p>';
      else if (S.tab === 'july') o += julyHtml(S);
      else if (S.who) o += whoHtml(S);
      else o += dueHtml(S);
    }
    b.innerHTML = o;
  }

  /* ── つなぐ ── */
  function setForm(key, v) {
    var S = st; if (!S) return;
    var p = key.split('.'), k = p[0], f = S.forms[k];
    if (!f || !p[1]) return;
    if (k === 'futan' && p[1] === 'validTo') {   // 期を変えたら、その期の行の値を読む（入力があれば確かめてから）
      var swap = function () { if (st !== S) return; S.forms.futan = formFrom(S, 'futan', v); S.dirty.futan = false; S.fmsg.futan = null; paint(); };
      if (S.dirty.futan) { confirmAsk('負担割合証の保存していない入力が消えます。期を変えますか？').then(function (ok) { if (ok) swap(); else paint(); }); return; }
      return swap();
    }
    f[p[1]] = v; S.dirty[k] = true;
  }
  function onInput(ev) {
    var t = ev.target; if (!t || !st || !t.getAttribute) return;
    var m = el('mIns'); if (!m || !m.contains(t)) return;
    var S = st, a;
    if ((a = t.getAttribute('data-ins-f'))) {
      if (a === 'futan.validTo' && ev.type !== 'change') return;   // 期の切り替え（と確かめ）は change の時だけ（窓を2回出さない）
      var k0 = a.split('.')[0];
      setForm(a, t.type === 'checkbox' ? !!t.checked : String(t.value || ''));
      /* 「保存していない入力があります」の印は、描き直さずに出し入れする（input の後に change が来ても、焦点を落とさない） */
      var dm = el('insDirty_' + k0);
      if (dm) dm.hidden = !S.dirty[k0];
      else if (ev.type === 'change' && S.dirty[k0]) paint();
      return;
    }
    if ((a = t.getAttribute('data-ins-jrate')) || (a = t.getAttribute('data-ins-jdate'))) {
      var x = C.julyList(S.people, S.rows, S.today).filter(function (y) { return y.rid === a; })[0];
      if (!x) return;
      var j = S.july[a] = julyDraft(S, x);
      if (t.hasAttribute('data-ins-jrate')) j.rate = String(t.value || ''); else j.checkedOn = String(t.value || '');
      j.dirty = true;
      var jm = el('insJD_' + a);   // 「保存していません」の印も描き直さずに出す
      if (jm) jm.hidden = false;
      else if (ev.type === 'change') paint();
      return;
    }
    if (t.hasAttribute('data-ins-dkind') && S.docs) { S.docs.kind = String(t.value || 'kaigo'); return; }
    if (t.hasAttribute('data-ins-dfile') && S.docs && ev.type === 'change') { S.docs.file = t.files && t.files[0] ? t.files[0] : null; S.docs.fmsg = null; paint(); }
  }
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('#insClose,#insReload,#insBack,#insCopy,#insDUp,[data-ins-tab],[data-ins-who],[data-ins-save],[data-ins-fdel],[data-ins-jsave],[data-ins-dopen],[data-ins-ddel]') : null;
    if (!t || !st) return;
    if (t.id === 'insClose') return close(false);
    if (t.id === 'insReload') return load();
    if (t.id === 'insBack') return backToList();
    if (t.id === 'insCopy') return copyNotice();
    if (t.id === 'insDUp') return upload();
    if (t.hasAttribute('data-ins-tab')) { var v = t.getAttribute('data-ins-tab'); if (v === 'due' || v === 'july') { st.tab = v; paint(); } return; }
    if (t.hasAttribute('data-ins-who')) return openWho(t.getAttribute('data-ins-who'));
    if (t.hasAttribute('data-ins-save')) { var k = t.getAttribute('data-ins-save'); if (CARD_KIND[k]) saveCard(k); return; }
    if (t.hasAttribute('data-ins-fdel')) return delFutan();
    if (t.hasAttribute('data-ins-jsave')) return saveJuly(t.getAttribute('data-ins-jsave'));
    if (t.hasAttribute('data-ins-dopen')) return openDoc(t.getAttribute('data-ins-dopen'));
    if (t.hasAttribute('data-ins-ddel')) return removeDoc(t.getAttribute('data-ins-ddel'));
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    var m = el('mIns'); if (!m || !m.classList.contains('on') || !ev.target || !m.contains(ev.target)) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(false);
  });
  /* 「戻る」: 画面の戻るの受け口は一覧の上の窓を閉じないので、この窓は自分で閉じる（入力がある時は確かめ、やめたら段を積み直す） */
  window.addEventListener('popstate', function () {
    if (!isOpen()) return;
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) return;
    close(true);
  });
  /* 頁を離れる時: 保存していない入力があればブラウザの確かめを出す */
  window.addEventListener('beforeunload', function (ev) {
    if (!isOpen() || !dirtyAny(st)) return;
    try { ev.preventDefault(); ev.returnValue = ''; } catch (e) { /* そのまま */ }
  });

  if (window.RmLazy) window.RmLazy.mount('ins', { open: open, close: close, purge: purge });
})();
