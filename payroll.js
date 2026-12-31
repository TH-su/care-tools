/* payroll.js — 給与の画面（2026-11-19 新設・凍結仕様 ~/Claude/Work/勤怠管理アプリ/給与/ROOT-payroll.md の D と v2 改訂・契約 CONTRACT-payroll-v1.md §5）
 * ════════════════════════════════════════════════════════════════
 * ・正本は共通のデータベース（payroll_* の表）。読み書きは関数（rpc）だけ。誰が使えるか（管理者＋給与の名簿の人・二段階のログイン）は
 *   データベースの関数が決める。画面は SUAppGate.run('payroll') の後に payroll_bootstrap を呼び、42501 なら覆いの画面を出す
 * ・計算は payroll-calc.js（PayrollCalc.computeItem・純関数）、書き出しは payroll-export.js（PayrollExport）。画面は呼ぶだけ
 * ・確定は「押した時に読み直して数え直し、窓の数字と同じ時だけ確定」（review 9 の案3）。DB が指紋を照合して stale と言えば、
 *   自動で読み直して計算し直すが、確定し直しはしない（人がもう一度確かめる）
 * ・端末に残すのは開いていたタブだけ（payroll_tab・原則11）。月分・金額・氏名・口座は残さない。console に出さない
 * ・15分操作が無ければ金額を画面から消す（隠すのではなく描いた物を捨てる）。窓と紙の用意も捨てる
 * ・口座の全桁は全銀のボタンを押した時だけ payroll_bank_export で受け取り、ファイルを作ったらすぐ捨てる
 * ・遅れて届いた応答は世代（gen）で捨てる
 * ・データベースの口の形は care-backend の統合 0102（payroll_*）が正。指紋は bootstrap が返す値に率と計算の版（rates_ver・calc_ver）を足すだけで、
 *   画面で作らない。明細は {staff_id, item, adjustments} の形で送る（item に氏名・口座を入れない）
 * ・勤怠は締めた時の控え（kintai_months.snapshot の rows）を attFromKintai で計算の入力（契約 §2 の att）にする
 * ・全銀の書き出しは給与の設定 zengin_enabled が true の時だけ出す（既定は使わない・管理者が「設定」で変える・DB も payroll_bank_export で同じ印を見て zengin_off で断る）
 * ・止めて知らせる窓は画面の中の窓（su-dialog.js の SUDialog）。窓が出ている間も15分で金額を隠し、隠した後の答えは「やめる」にする
 * ・勤怠は締めの控えをそのまま正にせず、kintai_month_get の生の行を kintai-calc.js の computeMonth で数え直して控えと比べる（食い違えば止める）
 */
(function () {
  'use strict';
  var TABS = ['run', 'slip', 'export', 'bonus', 'profile', 'yearend', 'santei', 'freee', 'forms', 'settings'];   /* 'bonus' は賞与（2026-11-23 足した・統合 0121）・'yearend' は年末調整（2026-11-23・中身は payroll-yearend-ui.js）・'santei' は定時決定と随時改定（2026-12-26・中身は payroll-santei-ui.js）・'freee' は過去の明細（freee）（2026-12-19・中身は payroll-freee-archive.js・読むだけ）・'forms' は帳票（freee と同じ形）（2026-12-25・中身は payroll-freee-forms.js・読むだけ） */
  var LS_TAB = 'payroll_tab';
  var IDLE_MS = 15 * 60 * 1000;
  var gen = 0, view = 'boot', tab = 'run', ym = null, bs = null, role = null, loadErr = null, payAdmin = false;   /* payAdmin: 給与の管理者の印（0226・payroll_pin_status の admin・メモリだけ） */
  var calc = null, adjEdits = {}, dirty = false, busy = false, masked = false, lastAct = Date.now();
  var openSid = null, slipSid = null, importRows = null, importErr = null, members = null, zcheck = null, notice = null, audit = null;
  var printList = null, dlgCtx = null, yePrint = null;
  var $ = function (id) { return document.getElementById(id); };

  function note(where, e) { try { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('給与', e, 'payroll:' + where); } catch (_) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* HTML を入れる所はここだけ（値は全部 esc を通してから組む） */
  function put(el, html) { if (!el) return; fileKeep(el); if (el) el.innerHTML = html; filePlace(el); }   /* 代入の文は点検表（xss_census）の形のまま */
  /* ファイルの欄は描き直しで作り直さない（2026-11-27）。描く HTML には欄の代わりに入れ物（fileSlot）だけを置き、本物の欄は1つの id に1つだけ作って、
     描き直しの前に画面の外の隠れた置き場へ移し、描いた後に入れ物へ同じ部品のまま戻す。前は描き直すたびに欄を作り直していたので、
     ファイルを選ぶ窓を開いている間に読み直し・締めた勤怠の確かめの答えで描き直されると、選んだファイルが外れた古い欄に入り、何も起きなかった */
  var FILES = {}, fileLot = null;
  function fileSlot(id, multiple, maxw, accept) {   /* accept: 選べるファイルの種類（既定は CSV のまま・過去の明細（freee）の取り込みだけ .json・2026-12-19） */
    return '<span data-file-slot="' + esc(id) + '" data-accept="' + esc(accept || '.csv,text/csv') + '"' + (multiple ? ' data-multiple="1"' : '') + (maxw ? ' data-maxw="1"' : '') + ' style="display:contents"></span>';
  }
  function fileKeep(el) {
    for (var id in FILES) {
      var f = FILES[id];
      if (f && f !== el && el.contains(f)) {
        if (!fileLot) { fileLot = document.createElement('div'); fileLot.hidden = true; fileLot.setAttribute('aria-hidden', 'true'); document.body.appendChild(fileLot); }
        fileLot.appendChild(f);
      }
    }
  }
  function filePlace(el) {
    var slots = el.querySelectorAll ? el.querySelectorAll('[data-file-slot]') : [];
    for (var i = 0; i < slots.length; i++) {
      var s = slots[i], id = s.getAttribute('data-file-slot');
      if (!/^[a-z][a-z0-9-]*$/.test(id || '')) continue;
      var f = FILES[id];
      if (!f) { f = document.createElement('input'); f.type = 'file'; f.id = id; FILES[id] = f; }
      f.accept = s.getAttribute('data-accept') || '';
      f.multiple = s.getAttribute('data-multiple') === '1';
      f.style.maxWidth = s.getAttribute('data-maxw') === '1' ? '100%' : '';
      s.appendChild(f);
    }
  }
  /* 置き場にいる（今の画面に入れ物が無い＝タブを変えた・覆い・鍵の後）欄に届いた選びは使わず、欄を空に戻す（前の名前を残さない） */
  function fileStray(el) {
    if (!el || !el.id || FILES[el.id] !== el) return false;
    var s = el.parentNode;
    if (s && s.getAttribute && s.hasAttribute('data-file-slot') && document.documentElement.contains(s)) return false;
    try { el.value = ''; } catch (_) {}
    return true;
  }
  function sync(t) { $('p-sync').textContent = t || ''; }
  function isField() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (_) { return false; } }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
  /* ログインの印（supabase-js の sb-…-auth-token）の利用者 id。読むだけ（書かない・残さない）。読めない時は '' */
  /* 給与が使う共通 DB（su-auth.js の接続先）のログインの印だけを見る。同じ公開元のほかのアプリ（厨房など）が別の Supabase に
     ログインした印（sb-<別の番号>-auth-token）は拾わない（反証レビュー 2026-11-28） */
  var SESS_KEY = 'sb-jhbernqawjrzqwrmqrih-auth-token', bootUid = null, leaving = false;
  function sessUid() {
    try {
      var o = JSON.parse(localStorage.getItem(SESS_KEY) || 'null');
      return o && o.user && o.user.id ? String(o.user.id) : '';
    } catch (_) {}
    return '';
  }
  /* ほかのアカウントに替わった時は読み込み直す（前の人の計算をメモリにも残さない・離れる時の確かめは出さない） */
  function swapReload() { leaving = true; location.reload(); }
  function swapped() { var u = sessUid(); return bootUid !== null && !!u && u !== bootUid; }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
  /* 勤怠管理との行き来（2026-11-25 本人指示）: 勤怠管理から ?ym=YYYY-MM で来た時だけ、その月分で開く（形で確かめ、違えば今月）。
     読んだら URL から消す。月分は端末に残さない（今までどおり再読み込みは今月で開く） */
  function hopYm() {
    var q = null; try { q = new URLSearchParams(location.search); } catch (_) { return null; }
    if (!q || !q.has('ym')) return null;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (_) {}
    var y = q.get('ym'); return isYm(y) ? y : null;
  }
  /* 勤怠管理の「締めて給与へ渡す」・締めた後のリンクから ?ym=YYYY-MM&from=kintai で来た印（2026-11-26）。
     起動の時に1回だけ読む。from は 'kintai' と完全に同じ時だけ・ym は hopYm と同じ形の確かめを通った時だけ使い、印は「その月分」の文字1つをメモリにだけ持つ
     （端末に残さない・鍵の画面を越えて残す）。from だけの URL からも from を外す（ym があれば hopYm が外す）。使った・使えないと決まった時に消す */
  var fromKin = null, kinBand = null, warnOnly = false, autoCalcRef = null;   /* autoCalcRef: 自動で計算しただけの結果（人が何も変えていない間は離れる時の確かめに数えない） */
  function hopFrom() {
    var q = null; try { q = new URLSearchParams(location.search); } catch (_) { return; }
    if (!q || !q.has('from')) return;
    var y = q.get('ym');
    if (q.get('from') === 'kintai' && isYm(y)) fromKin = y;
    if (!q.has('ym')) { try { history.replaceState(null, '', location.pathname + location.hash); } catch (_) {} }
  }
  /* 印がある時に、画面が開き bootstrap と締めた勤怠の確かめ（kcheck）が決まった後で1回だけ判定する。最初に通った時に必ず印を消す。
     自動で計算するのは: 勤怠が締めてある・kcheck が合う・確定していない・メモリに計算も未保存の編集も無い・計算の部品がある・下書きが無いか stale の時だけ。
     下書き保存と確定は自動でしない（人が押す） */
  function fromKinTry() {
    if (!fromKin) return;
    var y = fromKin; fromKin = null;
    if (y !== ym || !bs || view !== 'app' || masked) return;
    kinBand = null;
    if (!bs.kintai.locked) { kinBand = { cls: 'warn', text: '勤怠がまだ締められていないため、自動では計算していません。' }; paint(); return; }
    if (frozen()) { kinBand = { cls: 'warn', text: 'この月分は確定済みです（計算し直していません）。' }; paint(); return; }
    if (kintaiBlock()) return;   /* 勤怠の確かめが合わない・読めない時は今の止めの文が出る */
    if (calc || isDirty() || !C()) return;
    if (status() === 'draft' && !(bs.run && bs.run.stale)) { kinBand = { cls: 'warn', text: '保存した下書きがあります（計算し直していません）。' }; paint(); return; }
    doCompute(true);
    if (!calc) return;
    if (!calc.items.length) { autoUndo(); return; }   /* 計算できる人が0人の時は結果を残さず帯も出さない（反証レビュー 2026-11-26） */
    autoCalcRef = calc;
    var n = calc.items.length, m = totals(calc.items).warn;
    kinBand = { cls: 'ok', text: '勤怠管理から ' + n + ' 人分の締めた勤怠を受け取り、計算しました（警告 ' + m + ' 件）。確かめてから「下書き保存」を押してください。' };
    paint();
  }
  /* 開いた時の自動の計算（2026-11-26 本人指示）: 勤怠管理からの印が無くても、今月の給与のタブで、締めた勤怠の確かめが決まった後に1回だけ判定する。
     走るのは: 勤怠が締めてある・確かめが合う・確定していない・メモリに計算も未保存の編集も無い・計算の部品がある・この月分に保存した物が無い時だけ。
     同じ読み込み（bs）では二度判定しない（autoBs）。ほかのタブ・覆い・鍵の画面では判定せず、今月の給与へ切り替えた時・読み直した後に判定する。
     stale の下書きの計算し直しと、走らせなかった理由の帯は、印がある時だけ（fromKinTry）。下書き保存と確定は人が押す */
  var autoBs = null;
  function autoTry() {
    if (!bs || view !== 'app' || masked || tab !== 'run' || autoBs === bs) return;
    if (!bs.kcheck || bs.kcheck.state === 'checking') return;
    if (fromKin) { fromKinTry(); if (calc) { autoBs = bs; return; } }
    autoBs = bs;
    if (!bs.kintai.locked || frozen() || kintaiBlock() || calc || isDirty() || !C() || status()) return;
    doCompute(true);
    if (!calc) return;
    if (!calc.items.length) { autoUndo(); return; }   /* 計算できる人が0人の時は結果を残さず帯も出さない（反証レビュー 2026-11-26） */
    autoCalcRef = calc;
    var n = calc.items.length, m = totals(calc.items).warn;
    kinBand = { cls: 'ok', text: '締めた勤怠 ' + n + ' 人分を読み込み、計算しました（警告 ' + m + ' 件）。確かめてから「下書き保存」を押してください。' };
    paint();
  }
  function autoUndo() { calc = null; dirty = false; autoCalcRef = null; kinBand = null; paint(); }
  function kinBandHtml() { return kinBand ? '<div class="band ' + esc(kinBand.cls) + ' kin-band" role="status">' + esc(kinBand.text) + '</div>' : ''; }
  /* 今月の給与の主ボタン（2026-11-26）: 塗り（pri）は次に押す1つだけ。文言・data-act・並び・押せる条件は変えない */
  function nextAct() {
    if (calc && dirty && bs.kintai.locked) return 'save';
    if (bs.run && bs.run.stale) return 'compute';
    if (status() === 'draft' && !dirty) return 'confirm';
    return 'compute';
  }
  /* 一覧の「警告のある人だけ」（2026-11-26・メモリだけ・月分を変えたら戻す）。警告が0件の時は出さず、絞りも効かせない */
  function warnN(list) { return list.filter(function (it) { return arr(it.warnings).length > 0; }).length; }
  function warnFilterHtml(list) {
    var n = warnN(list);
    if (!n) return '';
    return '<div class="row wfilt"><button type="button" class="btn" data-act="warn-only" aria-pressed="' + (warnOnly ? 'true' : 'false') + '">警告のある人だけ（' + n + '）</button></div>';
  }
  /* 頭の「勤怠管理へ」: 今見ている月分の「締めと出力」のタブで開く */
  function kintaiHref() { return 'kintai.html?ym=' + encodeURIComponent(ym || '') + '&tab=close'; }
  function paintHop() { var a = $('p-to-kin'); if (a) a.href = kintaiHref(); }
  function isYm(v) { return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v); }
  function isDate(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v); }
  function shiftYm(v, n) { var y = +v.slice(0, 4), m = +v.slice(5) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + (m < 9 ? '0' : '') + (m + 1); }
  function todayYm() { var d = new Date(Date.now() + 9 * 3600000); return d.toISOString().slice(0, 7); }
  function addDay(d, n) { var t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
  function md(d) { return isDate(d) ? (+d.slice(5, 7)) + '/' + (+d.slice(8)) : ''; }
  function jdate(d) { return isDate(d) ? d.slice(0, 4) + '年' + (+d.slice(5, 7)) + '月' + (+d.slice(8)) + '日' : ''; }
  function ymText(v) { return isYm(v) ? v.slice(0, 4) + '年' + (+v.slice(5)) + '月分' : ''; }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function yen(n) { n = Math.round(num(n)); return (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('ja-JP'); }
  function at(v) { if (!v) return ''; var t = Date.parse(v); if (isNaN(t)) return ''; var d = new Date(t + 9 * 3600000).toISOString(); return d.slice(0, 10).replace(/-/g, '/') + ' ' + d.slice(11, 16); }
  /* 管理者として操作できるか: アカウントが管理者か、給与の名簿の事務所で「給与の管理者」の印がある人（統合 0226・答えは payroll_pin_status の admin）。
     印の人は給与の画面の中だけ管理者と同じ（設定・手当の定義・名簿・暗証番号を消す・確定の取り消し）。最後に決めるのはデータベース */
  function isAdmin() { return role === 'admin' || (role === 'office' && payAdmin); }
  /* アカウントが管理者の人だけ（freee の取り込み・操作の記録・給与の管理者の印を付ける・外す）（統合 0226 でもアカウントの管理者のまま） */
  function isAcctAdmin() { return role === 'admin'; }
  function C() { return window.PayrollCalc && typeof window.PayrollCalc.computeItem === 'function' && window.PayrollRates ? window.PayrollCalc : null; }
  function calcVer() { var c = window.PayrollCalc; return String((c && (c.VERSION || c.CALC_VER)) || 'unknown').slice(0, 40); }
  function ratesVer() { var r = window.PayrollRates; return String((r && r.VERSION) || 'unknown').slice(0, 40); }
  function X() { return window.PayrollExport || null; }
  function cfg() { return (bs && bs.settings && bs.settings.config) || {}; }
  /* 全銀の書き出しを使うか（給与の設定 zengin_enabled・既定は使わない・管理者だけが変える。DB も payroll_bank_export で同じ印を見て断る） */
  function zenginOn() { return cfg().zengin_enabled === true; }
  /* 確定した月は、DB が明細に写した期間・設定（frozen）があればそれを使い、今の値から取らない（無い DB の版では今の値） */
  function frozenOf(k) { if (!frozen()) return null; var it = arr(bs.items).filter(function (x) { return x && x[k]; })[0]; return it ? it[k] : null; }
  function period() { return frozenOf('frozen_period') || (bs && (bs.period || (bs.kintai && bs.kintai.period))) || null; }
  function paperCfg() { return frozenOf('frozen_cfg') || cfg(); }
  function status() { return (bs && bs.run && bs.run.status) || null; }
  function frozen() { var s = status(); return s === 'confirmed' || s === 'exported'; }
  function corpName() {
    var c = paperCfg().company_name;
    if (c) return String(c);
    try { var f = window.SUFacility && window.SUFacility.get && window.SUFacility.get(); return (f && (f.corpName || f.facilityName)) || ''; } catch (_) { return ''; }
  }
  /* 支給日: 確定した月は明細に写した支給日（pay_date）を使い、今の設定から取り直さない */
  function payDate() {
    if (frozen()) { var f = arr(bs.items).filter(function (it) { return isDate(it.pay_date); })[0]; if (f) return f.pay_date; }
    var c = window.PayrollCalc; try { return c && typeof c.payDate === 'function' ? (c.payDate(ym, cfg()) || '') : ''; } catch (e) { note('支給日', e); return ''; }
  }
  function periodText() { var p = period(); return p && isDate(p.from) && isDate(p.to) ? ymText(ym) + '（' + md(p.from) + '〜' + md(p.to) + '）' : ymText(ym); }

  /* 止めて知らせる窓は画面の中の窓（su-dialog.js）。ブラウザの窓と違って画面の動きを止めないので、窓が出ている間も15分で金額を隠す処理が動く。
     答えが来た時に金額を隠していた・覆いに変わっていた時は「やめる」として扱う（maskGen） */
  var maskGen = 0;
  function say(msg) { try { return window.SUDialog ? window.SUDialog.alert(msg) : Promise.resolve(window.alert(msg)); } catch (e) { note('知らせの窓', e); return Promise.resolve(); } }
  function ask(msg) {
    var mg = maskGen;
    var pr; try { pr = window.SUDialog ? window.SUDialog.confirm(msg) : Promise.resolve(window.confirm(msg)); } catch (e) { note('確かめの窓', e); pr = Promise.resolve(false); }
    return pr.then(function (ok) { return !!ok && mg === maskGen && !masked && view === 'app'; });
  }
  /* 保存の後の読み直し（load(false)）は、保存していない「その月だけの調整」を捨てる。調整がある時だけ先に確かめる（残すなら先に下書き保存してもらう・月分を変える時の確かめと同じ作法） */
  function adjAsk() {
    if (!Object.keys(adjEdits).length) return Promise.resolve(true);
    return ask('保存していない「その月だけの調整」があります。ここで保存すると読み直すので、その調整は捨てます。よろしいですか？\n（調整を残す時は「キャンセル」を押し、先に今月の給与で「下書き保存」をしてください）');
  }
  var toastT = null;
  function toast(t) {
    var el = $('p-toast'); if (!el) return;
    el.textContent = t; el.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(function () { el.hidden = true; el.textContent = ''; }, 4500);
  }
  function hold(btn, text) {
    var label = btn ? btn.textContent : null; busy = true;
    if (btn) { btn.disabled = true; btn.textContent = text || '送っています…'; }
    return function () { busy = false; if (btn && label != null) { btn.disabled = false; btn.textContent = label; } };
  }

  /* ── データベースの窓口 ── */
  /* 打ち切りとやり直し（2026-12-26 総点検）: 前は打ち切りが無く、通信が途切れると「保存しています…」のまま押せなくなっていた。
     ・読むだけの関数（RPC_READ）は 25秒で打ち切り、つながらなかった時だけ1回、自動で読み直す（打ち切った時は読み直さない＝待ちを倍にしない）
     ・書く関数は 60秒で打ち切り、自動では送り直さない（届いていたかもしれないため）。つながらなかった・打ち切った時は error に unsure を付け、
       下書き保存・確定・確定の取り消しは読み直して結果を確かめる（afterUnsure）。ほかの書き込みは「読み直して確かめる」文を出す（friendly） */
  var RPC_READ = /^(payroll_(bootstrap|pin_status|profile_mid|profile_hist|ytd_get|yearend_check|bonus_bootstrap|members_get|audit_get|freee_slips_months)|kintai_(month_get|master_list))$/;
  var RPC_MS = { read: 25000, write: 60000 }, RPC_RETRY_MS = 700;
  /* 通信の失敗か: データベースの答え（code が5桁か PGRST…）なら失敗と決まっている。それ以外で、つながらない（status 0）・途中の中継の失敗（5xx）・途中で切れた文の時 */
  function isNet(e, status) {
    if (!e || e.payroll) return false;
    if (e.timedOut === true || e.net === true) return true;
    if (/^[0-9A-Z]{5}$|^PGRST/.test(String(e.code || ''))) return false;
    return status === 0 || status >= 500 || /failed to fetch|network ?error|network request|load failed|fetch failed|network connection|unexpected end of json|abort/i.test(String(e.message || ''));
  }
  function rpcOnce(name, args, ms) {
    return new Promise(function (res, rej) {
      var ac = typeof AbortController === 'function' ? new AbortController() : null, over = false;
      var tm = setTimeout(function () {
        over = true; var e = new Error('timeout'); e.timedOut = true; rej(e);
        if (ac) try { ac.abort(); } catch (_) {}
      }, ms);
      Promise.resolve().then(function () {
        var q = window.SUAuth.client().rpc(name, args || {});
        return ac && q && typeof q.abortSignal === 'function' ? q.abortSignal(ac.signal) : q;
      }).then(function (r) {
        clearTimeout(tm); if (over) return;
        if (r && r.error) { rej(isNet(r.error, r.status) ? Object.assign(new Error(String(r.error.message || 'network error')), { net: true }) : r.error); return; }
        res(r ? r.data : null);
      }, function (e) { clearTimeout(tm); if (!over) rej(e); });
    });
  }
  function rpc(name, args) {
    var rd = RPC_READ.test(name);
    return rpcOnce(name, args, rd ? RPC_MS.read : RPC_MS.write)['catch'](function (e) {
      if (!isNet(e)) throw e;
      if (rd && e.timedOut !== true) return new Promise(function (ok) { setTimeout(ok, RPC_RETRY_MS); }).then(function () { return rpcOnce(name, args, RPC_MS.read); });
      if (!rd) { var u = new Error(String(e.message || 'network')); u.unsure = true; u.timedOut = e.timedOut === true; throw u; }
      throw e;
    });
  }
  function noDb(e) { var c = e && e.code; return c === '42P01' || c === 'PGRST205' || c === 'PGRST202'; }
  function isAal(e) { return !!e && (e.payroll === 'aal2' || /aal2|mfa/i.test(String(e.message || ''))); }
  var NG = {
    stale: '勤怠・職員の給与設定・給与の設定のどれかが、計算した後に変わりました。読み直して計算し直したので、数字を確かめてからもう一度保存・確定してください。',
    conflict: '別の人が先に保存しました。読み直してから、もう一度行ってください。',
    confirmed: 'この月はもう確定しています。直す時は、管理者が確定を取り消してください。',
    notlocked: 'この月分の勤怠がまだ締められていません。勤怠管理で締めてから保存してください。',
    notconfirmed: 'この月はまだ確定していません。確定してから書き出してください。',
    reason: '理由を書いてください。', badshape: '送った値の形が違いました。読み直してください。', badym: '月分の形が違います。',
    baddate: '日付の形が違います（設定を変える日は、月分の期間の初日だけ選べます）。', badbank: '口座の番号の形が違います（銀行4桁・支店3桁・口座7桁まで）。',
    notfound: '見つかりませんでした。読み直してください。', aal2: '二段階のログイン（認証アプリの6桁）を済ませてから使ってください。',
    toobig: '送る量が大きすぎます。',
    /* 統合 0102 の断りの名前（文は仮置き 2026-11-19） */
    norun: 'この月分はまだ下書き保存していません。「今月の給与」で計算して下書き保存してから行ってください。',
    badsum: '保存した明細の合計が合いません。「計算する」で計算し直して、下書き保存からやり直してください。',
    empty: '中身が空のため保存しませんでした。',
    noprofile: '給与の設定が無い職員が入っています。「職員の給与設定」で設定してから、計算し直してください。',
    nostaff: 'シフトの職員に見つからない人です。読み直してください。',
    badfrom: '設定を変える日は、月分の期間の初日だけ選べます（設定の「期間の途中の改定」を入れた時は期間の途中の日も選べます。確定・書き出し済みの月分の途中の日は選べません）。',
    notoffice: '給与の名簿に載せられるのは、同じ事業者の事務所のアカウントだけです（「使える人の管理」で役割を確かめてください）。',
    notsoumu: '給与を使えるのは、管理者と、区分が「総務」の人だけです（「アプリの使える人」で区分を確かめてください）。',
    badrange: '期間の形が違います（400日まで）。',
    zengin_off: '振込データ（全銀形式）の書き出しは、管理者が「設定」で使うようにするまで使えません。',
    /* 統合 0118 の断りの名前（文は仮置き 2026-11-21） */
    blockwarn: '確定できない警告（率表・税額表・標準報酬が無い月）が残っているので、確定できません。設定を直してから計算し直してください。',
    exported: 'この月の振込データはもう書き出していました。読み直したので、もう一度作る時は「振込データ」をもう一度押し、出てくる確かめの窓で「OK」を押してください（確かめてから10分以内）。',
    notexported: 'この月の振込データはまだ書き出していません。読み直してください。',
    bankstale: '確定した後に振込先の口座が直されました。振込データは作りません。管理者が確定を取り消して、確かめ直してから確定し直してください。'
  };
  function friendly(e) {
    var code = e && e.code, m = String((e && e.message) || e || '');
    if (code === '42501' || /permission denied/i.test(m)) return 'この操作をする権限がありません（確定の取り消し・設定・取り込みは管理者だけです）。';
    if (noDb(e)) return '共通のデータベースに給与の仕組みがまだありません（データベースの更新が必要です）。管理者に知らせてください。';
    if (e && e.unsure) return '通信が途中で切れました。保存できたか分からないので、読み直して今の状態を確かめてから、もう一度行ってください。';
    if ((e && (e.net || e.timedOut)) || /failed to fetch|network|load failed|timeout/i.test(m)) return '通信できませんでした。電波・Wi-Fi を確かめてから、もう一度試してください。';
    return 'うまくいきませんでした。少し待ってから、もう一度試してください。';
  }
  function okOr(r) { if (r && r.ok === true) return r; var err = new Error((r && r.error) || 'ng'); err.payroll = (r && r.error) || 'ng'; throw err; }
  function msgOf(e) { return e && e.payroll ? (NG[e.payroll] || 'うまくいきませんでした（' + e.payroll + '）。') : friendly(e); }

  /* 受け取った形を確かめる（壊れた値で画面を止めない・原則10） */
  function arr(v) { return Array.isArray(v) ? v : []; }
  function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
  /* 勤怠の月の結果から計算の入力（契約 §2 の att）を作る。受けるのは kintai-calc.js の computeMonth の1人ごとの集計（people[i].sum）か、
     締めた時の控え（snapshotOf の rows の1行）。鍵の名前は段A（統合 0101）の kintai-calc.js がもう出している名前のまま写す。
     0101 より前に締めた控えには鍵が欠けるので、欠けた鍵は 0 にして missing に名前を残す（computeAll が警告にする・0 を黙って信じない） */
  var ATT_KEYS = ['workDays', 'paidDays', 'paidMin', 'workMin', 'schedInMin', 'legalInOverMin', 'legalOverMin', 'over60Min', 'nightMin', 'holidayMin',
    'absentDays', 'lateMin', 'earlyLeaveMin', 'nightShiftCount', 'schedDays', 'reviewCount'];
  /* 勤怠 v5 段4（休暇の種類・統合 0113）の鍵。段4 より前の控えには無いのが正しい（休暇の種類が無かった）ので、無い時は 0 で missing に入れない。
     日数は半日きざみのまま持つ（丸めると半日の特別休暇・代休が1日になる）。hourlyPaidMin は paidMin の内数 */
  var ATT_LEAVE_KEYS = ['hourlyPaidMin', 'specialPaidMin', 'specialPaidDays', 'specialUnpaidDays', 'compDays',
    'hourlyPaidEffMin', 'hourlyPaidOffMin', 'specialPaidOffDays', 'absentPartMin'];   /* absentPartMin: 欠勤の印の日の休暇で埋まらない残り（分・再確認の反証 2026-11-20） */   /* 反証レビュー（2026-11-20）: 時間単位の有休の効く分・働いていない日の分（日給はこれで払う） */
  var ATT_OPT_KEYS = ['holidayWorkDays', 'noSchedWorkMin', 'paidNoSchedDays', 'paidNoSchedMin', 'paidOffDays', 'holidayDaysMin'];
  /* 手当と別に支給する残業（統合 0240・代表者の決定 2026-12-21）。この版より前の控えには無いのが正しい（印が無かった）ので、無い時は 0 で missing に入れない。
     attSame は無い控えを 0 と比べる（古い画面で締めた月分に印の日があれば食い違いで止まる＝黙って 0 で払わない） */
  var ATT_ZERO_KEYS = ['sepOverMin'];
  function attFromKintai(sum, locked) {
    sum = obj(sum);
    var a = { counts: {}, missing: [] };
    /* 欠勤の日数は半日きざみのまま持つ（欠勤の印の日に半日の休暇があると 0.5 日・再確認の反証 2026-11-20。整数の日は今までと同じ） */
    ATT_KEYS.forEach(function (k) { var n = Number(sum[k]); if (sum[k] == null || !isFinite(n)) { a[k] = 0; a.missing.push(k); } else a[k] = Math.max(0, k === 'absentDays' || k === 'paidDays' ? Math.round(n * 2) / 2 : Math.round(n)); });   /* 有休日数も半日きざみのまま（時給の有休を1日の所定時間で払う・2026-11-20。日給の額・勤怠の行の表示は整数に丸めて今と同じ） */
    var c = obj(sum.counts); Object.keys(c).forEach(function (k) { var n = Number(c[k]); if (isFinite(n) && n > 0) a.counts[k] = Math.round(n); });
    ATT_LEAVE_KEYS.forEach(function (k) { var n = Number(sum[k]); a[k] = sum[k] == null || !isFinite(n) ? 0 : Math.max(0, /Days$/.test(k) ? Math.round(n * 2) / 2 : Math.round(n)); });
    ATT_ZERO_KEYS.forEach(function (k) { var n = Number(sum[k]); a[k] = sum[k] == null || !isFinite(n) ? 0 : Math.max(0, Math.round(n)); });
    if (sum.holidayWorkDays != null && isFinite(Number(sum.holidayWorkDays))) a.holidayWorkDays = Math.max(0, Math.round(Number(sum.holidayWorkDays)));
    if (sum.noSchedWorkMin != null && isFinite(Number(sum.noSchedWorkMin))) a.noSchedWorkMin = Math.max(0, Math.round(Number(sum.noSchedWorkMin)));
    /* 反証レビュー（2026-11-21）: 予定の無い日の有休の日数・分、働いていない日の有休の日数（半日きざみ）、全部が法定休日の日ごとの実働。この版より前の控えには無い＝給与は今までどおりに払う */
    if (sum.paidNoSchedMin != null && isFinite(Number(sum.paidNoSchedMin))) a.paidNoSchedMin = Math.max(0, Math.round(Number(sum.paidNoSchedMin)));
    ['paidNoSchedDays', 'paidOffDays'].forEach(function (k) { if (sum[k] != null && isFinite(Number(sum[k]))) a[k] = Math.max(0, Math.round(Number(sum[k]) * 2) / 2); });
    if (Array.isArray(sum.holidayDaysMin)) a.holidayDaysMin = sum.holidayDaysMin.slice(0, 31).map(function (n) { n = Number(n); return isFinite(n) ? Math.max(0, Math.round(n)) : 0; });   /* 予定の無い勤務の実働（月給の警告・この版より前の控えには無い＝警告を出さない） */
    /* 勤怠の手当（2026-12-08・kintai-allow.js の stamp が締めの控えの行に足す allow）。形は KintaiAllow.readRow で確かめ、形が違う・部品が無い時は allowBad
       （給与の計算は勤怠の手当を払わず知らせる）。allow の無い行（この機能より前の控え・締めていない月の数え）は何も足さない（計算が allow_missing を知らせる） */
    if (sum.allow != null) {
      var KA = typeof window !== 'undefined' ? window.KintaiAllow : null, al = null;
      try { al = KA && typeof KA.readRow === 'function' ? KA.readRow(sum) : null; } catch (e) { note('勤怠の手当の控え', e); al = null; }
      if (al) a.allow = al; else { a.allow = null; a.allowBad = true; }
    }
    /* freee の月の集計を取り込んだ人（勤怠なし（0）を除く）の印。freee の労働日数は有休の日を含むので、計算が「出勤日数×単価」の日数から有休の日を除く（2026-12-17 本人指示） */
    if (sum.imported && typeof sum.imported === 'object' && sum.imported.source && sum.imported.source !== 'none') a.imported = true;
    if (locked === false) a.locked = false;
    return a;
  }
  /* 締めの控えの確かめ（review 9 の最後の段）: 控え（snapshot）をそのまま正にせず、勤怠の生の行（kintai_month_get）を kintai-calc.js の computeMonth で
     締めた時の設定のまま数え直し、計算する人（給与の設定があり、外さず、勤怠を使う人）で控えと食い違う人がいれば計算・保存・確定を止める。
     返す形: { state: 'ok'|'ng'|'err'|'skip', names: [食い違う人の氏名] }。読めない・部品が無い時は 'err'（止める側に倒す） */
  function attSame(a, b) {
    for (var i = 0; i < ATT_KEYS.length; i++) if (a[ATT_KEYS[i]] !== b[ATT_KEYS[i]]) return false;
    for (i = 0; i < ATT_LEAVE_KEYS.length; i++) if ((a[ATT_LEAVE_KEYS[i]] || 0) !== (b[ATT_LEAVE_KEYS[i]] || 0)) return false;   /* 段4: 休暇の種類（無い控えは 0 と同じ） */
    for (i = 0; i < ATT_ZERO_KEYS.length; i++) if ((a[ATT_ZERO_KEYS[i]] || 0) !== (b[ATT_ZERO_KEYS[i]] || 0)) return false;   /* 0240: 手当と別に支給する残業（無い控えは 0 と同じ） */
    /* 法定休日に働いた日の数・予定の無い勤務の実働（2026-11-20 に足した鍵）は、両方にある時だけ比べる（この版より前の控えには無い） */
    for (i = 0; i < ATT_OPT_KEYS.length; i++) { var ko = ATT_OPT_KEYS[i]; if (a[ko] != null && b[ko] != null && JSON.stringify(a[ko]) !== JSON.stringify(b[ko])) return false; }
    var ka = Object.keys(a.counts).sort(), kb = Object.keys(b.counts).sort();
    if (ka.join('\u0001') !== kb.join('\u0001')) return false;
    for (i = 0; i < ka.length; i++) if (a.counts[ka[i]] !== b.counts[ka[i]]) return false;
    return true;
  }
  /* pre: 読み込みと同時に出しておいた kintai_month_get の答え（load・待ち時間を縮める 2026-12-26）。
     その間に締め直されて締めた日時が bootstrap と違う時は、使わずに読み直す（古い締めで確かめて新しい締めを計算しない） */
  function verifyKintai(ymx, boot, pre) {
    var K = window.KintaiCalc;
    if (!boot || !boot.kintai.locked) return Promise.resolve({ state: 'skip', names: [] });
    if (!K || typeof K.computeMonth !== 'function' || typeof K.snapshotOf !== 'function') return Promise.resolve({ state: 'err', names: [] });
    var sameLock = function (d) { var a = Date.parse(obj(obj(d).month).locked_at || ''), b = Date.parse(boot.kintai.locked_at || ''); return a === b || (isNaN(a) && isNaN(b)); };
    return (pre ? pre.then(function (d) { return sameLock(d) ? d : rpc('kintai_month_get', { p_ym: ymx }); }) : rpc('kintai_month_get', { p_ym: ymx })).then(function (d) {
      if (!d || d.ok === false) throw new Error('kintai_month_get: ' + ((d && d.error) || 'ng'));
      var m = obj(d.month), snap = obj(m.snapshot);
      if (!m.locked_at) return { state: 'ng', names: [], unlocked: true };
      var month = K.computeMonth({ ym: ymx, period: d.period, staff: arr(d.staff), schedule: arr(d.schedule), punches: arr(d.punches), days: arr(d.days),
        leave_uses: arr(d.leave_uses), config: obj(snap.config), absences: arr(d.absences), schedEdits: arr(d.sched_edits), lockedAt: m.locked_at, now: Date.now() });   /* 勤怠 v5 段4: 休暇の種類（統合 0113）も渡す（渡さないと休暇を入れた月が控えと食い違って止まる） */
      var fresh = {}, saved = {};
      arr(K.snapshotOf(month).rows).forEach(function (r) { if (r && typeof r.staff_id === 'string') fresh[r.staff_id] = attFromKintai(r); });
      arr(snap.rows).forEach(function (r) { if (r && typeof r.staff_id === 'string') saved[r.staff_id] = attFromKintai(r); });
      /* 勤怠の手当（2026-12-08）: 控えの行に allow がある人は、締めた時の設定と固めた入力で数え直して比べる（KintaiAllow.sameAsSnapshot）。
         部品が無いのに allow のある行があれば確かめられないので 'err'（止める側に倒す） */
      var KA = window.KintaiAllow, snapRow = {}, person = {}, hasAllow = false;
      arr(snap.rows).forEach(function (r) { if (r && typeof r.staff_id === 'string') { snapRow[r.staff_id] = r; if (r.allow != null) hasAllow = true; } });
      if (hasAllow && (!KA || typeof KA.sameAsSnapshot !== 'function')) return { state: 'err', names: [] };
      arr(month.people).forEach(function (q) { if (q && q.staff && typeof q.staff.staff_id === 'string') person[q.staff.staff_id] = q; });
      var names = [];
      boot.profiles.forEach(function (p) {
        if (p.none || p.data.exclude === true || p.data.no_attendance === true) return;
        var a = fresh[p.staff_id], b = saved[p.staff_id], r = snapRow[p.staff_id];
        if (!a && !b) return;
        var ng = !a || !b || !attSame(a, b);
        if (!ng && r && r.allow != null) ng = !(person[p.staff_id] && KA.sameAsSnapshot(r, person[p.staff_id], snap.allowCfg));
        if (ng) names.push(p.name || p.staff_id);   /* 1人は1回だけ（勤怠と手当の両方が違っても） */
      });
      /* 期間の途中の改定で勤怠を分ける時（prepExtra）に、読んだ記録と締めた時の設定をメモリのまま渡す（端末に残さない） */
      return { state: names.length ? 'ng' : 'ok', names: names, raw: d, kcfg: obj(snap.config), lockedAt: m.locked_at };
    })['catch'](function (e) { note('勤怠の確かめ', e); return { state: 'err', names: [] }; });
  }
  function kintaiBlock() {
    var k = bs && bs.kcheck;
    if (!bs || !bs.kintai.locked) return null;
    if (!k || k.state === 'checking') return '締めた勤怠を確かめています。少し待ってから、もう一度押してください。';
    if (k.state === 'ng') return k.unlocked ? NG.notlocked : '締めた時の勤怠の控えと、今の勤怠の記録が合わない人がいます（' + k.names.join('、') + '）。勤怠管理で確かめて、締め直してから計算してください。';
    if (k.state === 'err') return '締めた勤怠を確かめられませんでした（通信か勤怠の部品）。読み直してください。直らない時は管理者に知らせてください。';
    var xt = bs.xtra;
    if (xt && xt.state === 'checking') return '期間の途中の改定・日割りの材料を読んでいます。少し待ってから、もう一度押してください。';
    if (xt && xt.state === 'err') return '期間の途中の改定・日割りの材料（給与の設定の版・職員マスタの入職日と退職日）を読めませんでした。読み直してください。直らない時は管理者に知らせてください。';
    return null;
  }
  /* ── 期間の途中の改定・日割りの材料（2026-12-21 事務職員の要望・推奨案で仮置き）──
     設定の mid_change が入の時: 期間の途中に始まる版（統合 0242 の payroll_profile_mid）を読み、その人の勤怠を改定日で区切りに分けて計算へ渡す（payroll-seg.js）。
     設定の prorate_mode が 'hourly8' の時: 職員マスタの入職日・退職日（kintai_master_list と勤怠の職員の master_id）を計算へ渡す。
     どちらも切なら何も読まない（今までと同じ）。読めない時は計算を止める（黙って初日の版・給与の設定の日で数えない）。読んだ物はメモリだけ（端末に残さない） */
  /* 途中の改定の版は、勤怠の確かめを待たずに先に読んでおく（要る時だけ・2026-12-26）。答えは prepExtra が使う */
  function preMid(b) {
    var c = obj(b.settings.config);
    return c.mid_change === true || typeof obj(b.fingerprint).profiles_mid === 'string' ? quiet(rpc('payroll_profile_mid', { p_ym: ym })) : null;
  }
  function quiet(p) { if (p) p.then(null, function () {}); return p; }   /* 先に出した読み込みの失敗は、使う所で受ける */
  function prepExtra(b, k, pre) {
    pre = pre || {};
    var midGet = function () { return pre.mid || rpc('payroll_profile_mid', { p_ym: ym }); };
    var c = obj(b.settings.config), mid = c.mid_change === true, h8 = c.prorate_mode === 'hourly8';
    var x = b.xtra = { state: 'ok', segs: {}, master: {}, noSeg: {} };
    /* 設定が切でも、期間の途中に始まる版がある月分（DB の指紋の profiles_mid）は、その人を止めて知らせる（黙って初日の版で払わない・反証レビュー 2026-12-21） */
    var offMid = !mid && typeof obj(b.fingerprint).profiles_mid === 'string';
    if (offMid && !h8) {
      x.state = 'checking';
      return midGet().then(function (r) {
        r = obj(r); if (r.ok !== true) throw new Error('payroll_profile_mid: ' + (r.error || 'ng'));
        arr(r.versions).forEach(function (v) { if (v && typeof v.staff_id === 'string') x.noSeg[v.staff_id] = 'off'; });
        x.state = 'ok'; return x;
      })['catch'](function (e) { note('途中の改定・日割りの材料', e); x.state = 'err'; return x; });
    }
    if (!mid && !h8) return Promise.resolve(x);
    x.state = 'checking';
    var PS = window.PayrollSeg, K = window.KintaiCalc;
    if (mid && (!PS || typeof PS.bounds !== 'function')) { x.state = 'err'; return Promise.resolve(x); }
    return Promise.all([
      k && k.raw ? k.raw : rpc('kintai_month_get', { p_ym: ym }),
      mid || offMid ? midGet() : null,
      h8 ? pre.master || rpc('kintai_master_list') : null
    ]).then(function (rs) {
      var d = obj(rs[0]);
      if (h8) {
        if (!rs[2] || rs[2].ok === false) throw new Error('kintai_master_list: ' + ((rs[2] && rs[2].error) || 'ng'));
        var mm = {};
        arr(rs[2].rows).forEach(function (r) { if (r && typeof r.master_id === 'string') mm[r.master_id] = r; });
        arr(d.staff).forEach(function (st) {
          if (!st || typeof st.staff_id !== 'string' || !st.master_id || !mm[st.master_id]) return;
          var r = mm[st.master_id], o = {};
          if (isYmd(r.hire_date)) o.entry_date = r.hire_date.slice(0, 10);
          if (isYmd(r.retire_date)) o.retire_date = r.retire_date.slice(0, 10);
          x.master[st.staff_id] = o;
        });
      }
      if (offMid) {
        var mo = obj(rs[1]); if (mo.ok !== true) throw new Error('payroll_profile_mid: ' + (mo.error || 'ng'));
        arr(mo.versions).forEach(function (v) { if (v && typeof v.staff_id === 'string') x.noSeg[v.staff_id] = 'off'; });
      }
      if (mid) {
        var mr = obj(rs[1]);
        if (mr.ok !== true) throw new Error('payroll_profile_mid: ' + (mr.error || 'ng'));
        var per = b.period, by = {}, tails = {};
        arr(mr.versions).forEach(function (v) { if (v && typeof v.staff_id === 'string') (by[v.staff_id] = by[v.staff_id] || []).push({ effective_from: v.effective_from, data: obj(v.data), rev: num(v.rev) }); });
        var tailAt = function (cut) {
          if (!tails[cut]) tails[cut] = PS.tailRows(K, k.raw, ym, cut, per, k.kcfg, k.lockedAt);
          return tails[cut];
        };
        b.profiles.forEach(function (p) {
          if (p.none || p.data.exclude === true || !by[p.staff_id]) return;
          var bd = PS.bounds(per, p.data, by[p.staff_id]);
          if (!bd) { x.noSeg[p.staff_id] = 'many'; return; }
          var n = bd.length, atts = bd.map(function () { return null; }), full = b.kintai.summary_by_staff[p.staff_id] || null;
          if (p.data.no_attendance !== true && full) {
            if (!k || k.state !== 'ok' || !k.raw || !K || typeof K.computeMonth !== 'function') { x.noSeg[p.staff_id] = 'unlocked'; return; }
            var ts = bd.slice(1).map(function (sg) { var r = tailAt(sg.from)[p.staff_id]; return r ? attFromKintai(r) : {}; });
            /* 予定の所定日数の比（期間の初日からの数えも作り、差で区切りごとの所定日数を出す）。予定が全く無い時は暦の日数の比（反証レビュー 2026-12-21） */
            var ratioW = function () {
              var r0 = tailAt(per.from)[p.staff_id], all = [r0 ? num(attFromKintai(r0).schedDays) : 0].concat(ts.map(function (t) { return num(t.schedDays); }));
              var w = all.map(function (v, i) { return Math.max(0, v - (i + 1 < all.length ? all[i + 1] : 0)); });
              if (!w.some(function (v) { return v > 0; })) w = bd.map(function (sg) { return Math.round((Date.parse(sg.to + 'T00:00:00Z') - Date.parse(sg.from + 'T00:00:00Z')) / 86400000) + 1; });
              return w;
            };
            /* freee の取り込みの人は日ごとの記録が無いので比で分ける。日ごとの記録の人も、区切りの和が月と合わない時（変形労働の総枠など）は比で分ける */
            atts = full.imported ? null : PS.split(full, ts, n);
            if (!atts) atts = PS.splitByRatio(full, ratioW());
          }
          x.segs[p.staff_id] = bd.map(function (sg, i) { return { from: sg.from, to: sg.to, profile: sg.profile, att: atts[i] }; });
        });
      }
      x.state = 'ok';
      return x;
    })['catch'](function (e) { note('途中の改定・日割りの材料', e); x.state = 'err'; return x; });
  }
  /* 締めた時の控え（snapshot）→ staff_id ごとの att。
     勤怠の手当（反証レビュー 2026-12-09）: 締めた日時（lockedAt・配信より前に締めた月分の見分け）と、控えの allowCfg.unsaved（手当の設定を保存しないまま締めた）を計算へ渡す */
  function attMap(snap, locked, lockedAt) {
    var out = {}, unsaved = obj(obj(snap).allowCfg).unsaved === true;
    arr(obj(snap).rows).forEach(function (r) {
      if (!r || typeof r.staff_id !== 'string') return;
      var a = attFromKintai(r, locked);
      if (lockedAt) a.lockedAt = String(lockedAt);
      if (unsaved && a.allow) a.allowUnsaved = true;
      out[r.staff_id] = a;
    });
    return out;
  }
  /* 明細の行（DB の {staff_id, name, item, adjustments, gross, deduct, net}）を画面の形（item の中身＋staff_id・name・adjustments）にする */
  function flatItem(x) {
    x = obj(x);
    var it = Object.assign({}, obj(x.item));
    it.staff_id = x.staff_id; it.name = String(x.name || ''); it.adjustments = arr(x.adjustments);
    it.lines = arr(it.lines); it.warnings = arr(it.warnings);
    /* DB が保存の時に写した期間・設定（返す版の DB だけ） */
    var fr = obj(x.frozen), fp = obj(fr.period || x.period), fc = obj(obj(fr.settings).config);
    if (isDate(fp.from) && isDate(fp.to)) it.frozen_period = { from: fp.from, to: fp.to };
    if (Object.keys(fc).length) it.frozen_cfg = fc;
    if (isDate(fr.pay_date)) it.pay_date = fr.pay_date;
    if (Array.isArray(fr.bank_last4)) it.bank_last4 = fr.bank_last4.filter(function (b) { return b && typeof b === 'object'; });   /* 確定の時の口座（紙と振込の件数はこれ） */
    ['gross', 'deduct', 'net'].forEach(function (k) { if (x[k] != null) it[k] = num(x[k]); });
    return it;
  }
  /* 受け取った形を確かめる（壊れた値で画面を止めない・原則10）。形は統合 0102 の payroll_bootstrap */
  function normBoot(r) {
    r = obj(r);
    var st = obj(r.settings), k = obj(r.kintai), rp = obj(r.period), kp = obj(k.period);
    var per = isDate(rp.from) && isDate(rp.to) ? { from: rp.from, to: rp.to } : (isDate(kp.from) && isDate(kp.to) ? { from: kp.from, to: kp.to } : null);
    var locked = k.locked === true;
    var profiles = arr(r.profiles).filter(function (p) { return p && typeof p.staff_id === 'string'; }).map(function (p) {
      return { staff_id: p.staff_id, name: String(p.name || ''), rev: num(p.rev), effective_from: isDate(p.effective_from) ? p.effective_from : null,
        data: obj(p.data), bank_last4: arr(p.bank_last4).filter(function (b) { return b && typeof b === 'object'; }),
        versions: arr(p.versions).filter(function (v) { return v && isDate(v.effective_from); }).map(function (v) { return { effective_from: v.effective_from, rev: num(v.rev), updated_at: v.updated_at || null, updated_by: v.updated_by || null, reason: v.reason || null }; }),
        none: false };
    });
    /* 給与の設定がまだ無いシフトの職員（在籍の人と、在籍でなくてもこの月分の勤怠に働いた記録がある人）も並べる。計算・保存には入れない（DB が noprofile で断るため）。
       在籍でない人は、退職した月の給与を払うために設定を作れるよう、働いた月分にだけ出す（本人指示 2026-12-19・出す条件は仮置き） */
    /* 勤怠の締めの控え（summary_by_staff）は { rows: [{ staff_id, workMin, … }] } の形（attMap と同じ読み方） */
    var kRows = {}; arr(obj(k.summary_by_staff).rows).forEach(function (row) { if (row && typeof row === 'object' && typeof row.staff_id === 'string') kRows['k:' + row.staff_id] = row; });
    function workedHere(sid) {
      var m = Object.prototype.hasOwnProperty.call(kRows, 'k:' + sid) ? obj(kRows['k:' + sid]) : null; if (!m) return false;
      var im = m.imported && typeof m.imported === 'object' ? m.imported : null;
      return Number(m.workMin) > 0 || Number(m.workDays) > 0 || Number(m.paidDays) > 0 || !!(im && im.source && im.source !== 'none');
    }
    /* 統合 0107: 名前は勤怠の表示名（無ければシフトの名前）。freee の取り込みの照合のため、シフトの名前（shift_name）も持たせる */
    var shiftNm = {}; arr(r.staff).forEach(function (x) { if (x && typeof x.staff_id === 'string' && typeof x.shift_name === 'string') shiftNm[x.staff_id] = x.shift_name; });
    profiles.forEach(function (p) { p.shift_name = shiftNm[p.staff_id] || ''; });
    var have = {}; profiles.forEach(function (p) { have[p.staff_id] = 1; });
    arr(r.staff).forEach(function (x) {
      if (!x || typeof x.staff_id !== 'string' || have[x.staff_id] || (x.active === false && !workedHere(x.staff_id))) return;
      profiles.push({ staff_id: x.staff_id, name: String(x.name || ''), shift_name: shiftNm[x.staff_id] || '', rev: 0, effective_from: null, data: {}, bank_last4: [], versions: [], none: true, inactive: x.active === false });
    });
    return {
      period: per,
      fingerprint: obj(r.fingerprint),
      settings: { config: obj(st.config), rev: num(st.rev) },
      allowances: arr(r.allowances).filter(function (a) { return a && typeof a.code === 'string'; }).map(function (a) {
        return Object.assign({}, obj(a.def), { code: a.code, rev: num(a.rev) });
      }),
      profiles: profiles,
      kintai: { locked: locked, locked_at: k.locked_at || null, period: per, summary_by_staff: attMap(k.summary_by_staff, locked, k.locked_at || null) },
      run: r.run && typeof r.run === 'object' ? { status: r.run.status, rev: num(r.run.rev), stale: r.run.stale === true, saved_at: r.run.saved_at || null, saved_by: r.run.saved_by || null,
        confirmed_at: r.run.confirmed_at || null, confirmed_by: r.run.confirmed_by || null, exported_at: r.run.exported_at || null, totals: obj(r.run.totals) } : null,
      items: arr(r.items).filter(function (it) { return it && typeof it.staff_id === 'string'; }).map(flatItem),
      prev_items: arr(r.prev_items).filter(function (it) { return it && typeof it.staff_id === 'string'; }),
      /* 一覧の従業員番号・事業所（payroll-list.js・2026-11-28）。画面に出すだけ */
      staff_info: arr(r.staff).reduce(function (m, x) { if (x && typeof x.staff_id === 'string') m[x.staff_id] = { emp_code: typeof x.emp_code === 'string' ? x.emp_code : '', office: typeof x.office === 'string' ? x.office : '' }; return m; }, {})
    };
  }
  function profOf(sid) { var ps = bs ? bs.profiles : []; for (var i = 0; i < ps.length; i++) if (ps[i].staff_id === sid) return ps[i]; return null; }
  function prevOf(sid) { var ps = bs ? bs.prev_items : []; for (var i = 0; i < ps.length; i++) if (ps[i].staff_id === sid) return { gross: num(ps[i].gross), net: num(ps[i].net) }; return null; }
  /* 前月比更新レポートの項目ごとの差（2026-11-29）: 前月の確定した明細の行（sec・code・name・amount・qty だけ）。
     レポートを開いた時に payroll_bootstrap を前月で1回だけ呼ぶ（読むだけの関数・今の月の bs は書き換えない）。メモリだけに持ち、
     金額を隠す・鍵の画面・覆いで捨てる。待つ間に月分を変えた・隠した・鍵や覆いに変わった時は答えを捨てる（2125行の書き出しと同じ確かめ） */
  var prevL = null;   /* { ym, state: 'loading'|'ok'|'unconfirmed'|'none'|'err', mode: 'app'（前月の確定した回）|'ytd'（年の累計）, at: 開いた回の番号, lines: { staff_id: [...] }, ytd: { staff_id: data }, date: 累計の支給日 } */
  function prevYmOf(y) { var a = /^(\d{4})-(\d{2})$/.exec(String(y || '')); if (!a) return null; var yy = +a[1], mm = +a[2] - 1; if (mm < 1) { mm = 12; yy--; } return yy + '-' + (mm < 10 ? '0' : '') + mm; }
  function prevLinesReq(openN) {
    if (!bs || view !== 'app' || masked || !ym) return;
    if (prevL && prevL.ym === ym && !(prevL.state === 'err' && prevL.at !== openN)) return;
    var py = prevYmOf(ym); if (!py) return;
    var my = ym, mg = maskGen, pg = pinGen, tok = prevL = { ym: my, state: 'loading', at: openN, lines: {} };
    function stale() { return prevL !== tok || my !== ym || masked || view !== 'app' || mg !== maskGen || pg !== pinGen; }
    function repaint() {
      prevPaint(function () { if (prevL === tok && view === 'app' && tab === 'run' && !masked) prevPaintNow(); });
    }
    rpc('payroll_bootstrap', { p_ym: py }).then(function (r) {
      if (stale()) { if (prevL === tok) prevL = null; return null; }
      if (r && r.ok === false) { var e = new Error(r.error || 'ng'); e.payroll = r.error; throw e; }
      var b = normBoot(r), s = b.run && b.run.status;
      if (s === 'confirmed' || s === 'exported') {
        b.items.forEach(function (it) {
          tok.lines[it.staff_id] = arr(it.lines).filter(function (l) { return l && typeof l === 'object'; }).map(function (l) { return { sec: l.sec, code: l.code, name: l.name, amount: l.amount, qty: l.qty }; });
        });
        tok.mode = 'app'; tok.state = 'ok';
        repaint(); return null;
      }
      /* 前月の確定した回が無い: 年の累計（freee から取り込んだ行・統合 0122）の前月の支給日の行と比べる（2026-11-29 追加）。
         同じ確かめ（月分・隠す・鍵・覆い）で答えを捨てる。累計の口が無い DB・読めない時は今の一言のまま */
      var st0 = b.run ? 'unconfirmed' : 'none', pd = isDate(obj(obj(r).run).pay_date) ? obj(r).run.pay_date : null, P = window.PayrollList;
      b = null; r = null;
      if (!P || typeof P.pickPrevYtd !== 'function' || !FS() || typeof FS().itemToYtd !== 'function') { tok.state = st0; repaint(); return null; }
      return rpc('payroll_ytd_get', { p_year: +py.slice(0, 4) }).then(function (g) {
        if (stale()) { if (prevL === tok) prevL = null; return; }
        var pk = g && g.ok !== false ? P.pickPrevYtd(arr(g.rows), py, pd) : { by: {} };
        if (Object.keys(pk.by).length) { tok.ytd = pk.by; tok.date = pk.date; tok.mode = 'ytd'; tok.state = 'ok'; } else tok.state = st0;
        repaint();
      }, function (e) {
        if (stale()) { if (prevL === tok) prevL = null; return; }
        if (!bonusNoDb(e) && !(e && e.code === '42501')) note('前月の累計', e);
        tok.state = st0; repaint();
      });
    })['catch'](function (e) {
      if (stale()) { if (prevL === tok) prevL = null; return; }
      note('前月の明細', e);
      tok.state = 'err'; tok.lines = {}; tok.ytd = null;
      repaint();
    });
  }
  /* 前月の答えが届いた時の描き直し（反証レビュー 2026-11-29）: 画面の中の入力欄に焦点がある間（打っている・変換の途中）と、
     ポインタを押している間は描き直さず待つ。入力欄から直接ほかのボタンを押した時は、押したボタンの click とその後の開け閉め（toggle）の処理が済んでから描き直す
     （先に描き直すと押したボタンが差し替わり、押した操作が空振りするため）。描き直した後は、焦点のあった部品（id か data-act）へ焦点を戻す */
  var prevPtr = false, prevWait = null, prevHooked = false;
  function prevBusy() {
    var a = document.activeElement, main = $('p-main');
    return prevPtr || !!(a && main && main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }
  function prevKick() {
    if (!prevWait) return;
    /* 少し待つ: click の後に来る出来事（details の開け閉めの toggle など）の処理が済んでから描き直す */
    setTimeout(function () { if (!prevWait || prevBusy()) return; var f = prevWait; prevWait = null; f(); }, 60);
  }
  function prevPaint(f) {
    if (!prevHooked) {
      prevHooked = true;
      document.addEventListener('pointerdown', function () { prevPtr = true; }, true);
      document.addEventListener('pointercancel', function () { prevPtr = false; prevKick(); }, true);
      /* 押して離した後は click の処理を待つ（click が来ない時＝ボタンの外で離した時も少し後に描き直す） */
      document.addEventListener('pointerup', function () { setTimeout(function () { prevPtr = false; prevKick(); }, 250); }, true);
      document.addEventListener('click', function () { prevPtr = false; prevKick(); });
      document.addEventListener('focusout', prevKick, true);
    }
    if (prevBusy()) { prevWait = f; return; }
    prevWait = null; f();
  }
  function prevPaintNow() {
    var a = document.activeElement, id = a && a.id, act = a && a.getAttribute ? a.getAttribute('data-act') : null, k = a && a.getAttribute ? a.getAttribute('data-k') : null;
    paint();
    var main = $('p-main'), n = null;
    if (!main) return;
    if (id) n = document.getElementById(id);
    else if (act && /^[\w-]+$/.test(act)) n = main.querySelector('[data-act="' + act + '"]' + (k && /^[\w-]+$/.test(k) ? '[data-k="' + k + '"]' : ''));
    else if (a && a.tagName === 'SUMMARY' && a.parentNode && a.parentNode.getAttribute && /^[\w:-]+$/.test(a.parentNode.getAttribute('data-plo') || '')) n = main.querySelector('details[data-plo="' + a.parentNode.getAttribute('data-plo') + '"] > summary');   /* 開け閉めの見出し（所得税徴収高計算書など）に焦点があった時も戻す（2026-11-29） */
    if (n && n !== document.activeElement && main.contains(n) && typeof n.focus === 'function') { try { n.focus(); } catch (_) {} }
  }
  function prevLinesState() {
    var p = prevL && prevL.ym === ym ? prevL : null;
    if (!p) return null;
    var src = p.mode === 'ytd' ? (p.ytd || {}) : p.lines;
    return { state: p.state, mode: p.mode || 'app', date: p.date || null, of: function (sid) { return p.state === 'ok' && Object.prototype.hasOwnProperty.call(src, sid) ? src[sid] : null; } };
  }
  /* 所得税徴収高計算書の賞与の行（2026-11-29 本人指示）: カードを開いた時に1回だけ、賞与の回の一覧（payroll_bonus_bootstrap・読むだけの関数）を読み、
     この給与の支払日と同じ暦月に支払った確定（確定・書き出し済み）の回だけを1回ずつ読んで、合計（人員・課税の支給・税額・最後の支払日）だけをメモリに持つ（明細は捨てる）。
     賞与のタブの状態（bb・bSel・bGen）には触らない。金額を隠す・鍵の画面・覆い・月分を変えた時に捨て、待つ間に月分・支払日を変えた・隠した・鍵や覆いに変わった・
     開き直した時は答えを捨てる（前月比更新レポートの prevLinesReq と同じ確かめ）。賞与の関数の無い DB は 'nodb'、読めない時は 'err'（su-errors の記録に残す） */
  var taxB = null;   /* { ym, pd: 給与の支払日, at: 開いた回の番号, gen: 賞与の変わった世代, state: 'loading'|'ok'|'err'|'nodb', sums } */
  /* 賞与の回を確定・確定の取り消し・削除した時は合計を捨て、世代を上げる（反証レビュー 2026-11-29）。読んでいる途中の答えも捨て、
     給与のタブへ戻って開いたままのカードを描き直した時（afterHtml の wantTax）に読み直す */
  var taxBGen = 0;
  function taxBDrop() { taxBGen++; taxB = null; }
  function bonusTaxReq(openN) {
    if (!bs || view !== 'app' || masked || !ym) return;
    var pd = payDate(); if (!isDate(pd)) return;
    if (taxB && taxB.ym === ym && taxB.pd === pd && taxB.at === openN && taxB.gen === taxBGen) return;
    var P = window.PayrollList, F = FS();
    var my = ym, mg = maskGen, pg = pinGen, tok = taxB = { ym: my, pd: pd, at: openN, gen: taxBGen, state: 'loading', sums: null };
    function stale() { return taxB !== tok || tok.gen !== taxBGen || my !== ym || pd !== payDate() || masked || view !== 'app' || mg !== maskGen || pg !== pinGen; }
    function repaint() { prevPaint(function () { if (taxB === tok && view === 'app' && tab === 'run' && !masked) prevPaintNow(); }); }
    function fail(e) {
      if (stale()) { if (taxB === tok) taxB = null; return; }
      if (bonusNoDb(e)) tok.state = 'nodb';
      else { if (!(e && e.code === '42501')) note('所得税徴収高計算書の賞与', e); tok.state = 'err'; }
      repaint();
    }
    if (!P || typeof P.bonusSums !== 'function' || !F || typeof F.bonusToYtd !== 'function') { tok.state = 'err'; setTimeout(repaint, 0); return; }   /* 描いている途中（afterHtml の中）から呼ばれた時に描き直しを入れ子にしない */
    rpc('payroll_bonus_bootstrap', { p_bonus_id: null }).then(function (r) {
      if (stale()) { if (taxB === tok) taxB = null; return null; }
      if (r && r.ok === false && r.error === 'norun') r = {};
      if (r && r.ok === false) { var e = new Error(r.error || 'ng'); e.payroll = r.error; throw e; }
      var b = bonusNorm(r), got = [];
      var want = b.runs.filter(function (x) { return (x.status === 'confirmed' || x.status === 'exported') && x.pay_date.slice(0, 7) === pd.slice(0, 7); });
      var cur = b.run, curItems = b.items; b = null; r = null;
      /* 同じ暦月の回を1回ずつ順に読む（一覧の答えに選んだ回の明細があれば使い回す）。読んだ回の状態・支払日は読んだ答えの方で確かめる */
      return want.reduce(function (pr, x) {
        return pr.then(function () {
          if (stale()) return null;
          if (cur && cur.bonus_id === x.bonus_id) { got.push({ status: cur.status, pay_date: cur.pay_date, items: curItems }); return null; }
          return rpc('payroll_bonus_bootstrap', { p_bonus_id: x.bonus_id }).then(function (q) {
            if (stale()) return null;
            if (q && q.ok === false) { var e2 = new Error(q.error || 'ng'); e2.payroll = q.error; throw e2; }
            var n = bonusNorm(q);
            if (n.run && n.run.bonus_id === x.bonus_id) got.push({ status: n.run.status, pay_date: n.run.pay_date, items: n.items });
            return null;
          });
        });
      }, Promise.resolve()).then(function () {
        if (stale()) { if (taxB === tok) taxB = null; return null; }
        tok.sums = P.bonusSums(got, pd, F.bonusToYtd); tok.state = 'ok'; got = null; cur = null; curItems = null;
        repaint(); return null;
      });
    })['catch'](fail);
  }
  /* 社会保険の等級の見直し（随時改定・2026-12-26・位置と文は仮置き）: カードを開いた時に1回だけ、前の3か月の給与（payroll_bootstrap・読むだけ）と、
     自社の確定した回が無い月があれば年の累計（payroll_ytd_get の freee の行）を読み、payroll-getsuhen.js で判定する。判定の結果だけをメモリに持ち、上と同じ所で捨てる */
  var shB = null;   /* { ym, state: 'loading'|'ok'|'err', at, res } */
  function shMonth(b, y) {
    var o = { ym: y, period: b.period || null, defs: {}, profiles: {}, names: {}, from: {}, items: null, ytd: null, rows: {} }, s = b.run && b.run.status;
    arr(b.allowances).forEach(function (a) { var d = a && a.def ? a.def : a; if (d && typeof d.code === 'string') o.defs[d.code] = d; });
    b.profiles.forEach(function (p) { if (p.none) return; o.profiles[p.staff_id] = p.data; o.names[p.staff_id] = p.name; o.from[p.staff_id] = p.effective_from; });
    if (s === 'confirmed' || s === 'exported') { o.items = {}; b.items.forEach(function (it) { o.items[it.staff_id] = { lines: arr(it.lines) }; }); }
    o.rows = obj(b.kintai.summary_by_staff);   /* normBoot が { staff_id: 勤怠の数 } に直した形（attMap） */
    return o;
  }
  function getsuhenReq(openN) {
    if (!bs || view !== 'app' || masked || !ym || !frozen()) return;
    if (shB && shB.ym === ym && !(shB.state === 'err' && shB.at !== openN)) return;
    var G = window.PayrollGetsuhen, P = window.PayrollList, my = ym, mg = maskGen, pg = pinGen, tok = shB = { ym: my, state: 'loading', at: openN, res: null };
    function stale() { return shB !== tok || my !== ym || masked || view !== 'app' || mg !== maskGen || pg !== pinGen; }
    function repaint() { prevPaint(function () { if (shB === tok && view === 'app' && tab === 'run' && !masked) prevPaintNow(); }); }
    var ys = [-3, -2, -1].map(function (n) { return shiftYm(my, n); });
    Promise.all(ys.map(function (y) { return rpc('payroll_bootstrap', { p_ym: y }).then(function (r) { if (!r || r.ok === false) throw new Error((r && r.error) || 'ng'); return { m: shMonth(normBoot(r), y), pd: obj(r.run).pay_date }; }); })).then(function (g) {
      if (stale()) return null;
      var need = {}; g.slice(1).forEach(function (x) { if (!x.m.items) need[x.m.ym.slice(0, 4)] = 1; });
      return Promise.all(Object.keys(need).map(function (y) { return rpc('payroll_ytd_get', { p_year: +y }).then(function (r) { if (!r || r.ok === false) throw new Error((r && r.error) || 'ng'); return arr(r.rows); }); })).then(function (rs) {
        if (stale()) return;
        var rows = [].concat.apply([], rs);
        g.slice(1).forEach(function (x) {
          if (x.m.items) return;
          var by = P.pickPrevYtd(rows, x.m.ym, isDate(x.pd) ? x.pd : null).by; x.m.ytd = {};
          Object.keys(by).forEach(function (k) { x.m.ytd[k] = num(by[k].gross); });
        });
        tok.res = G.judge(g.map(function (x) { return x.m; }).concat([shMonth(bs, my)]), { rates: window.PayrollRates, siMonth: cfg().si_month === 'current' ? 'current' : 'next' });
        tok.state = 'ok'; repaint();
      });
    })['catch'](function (e) {
      if (stale()) { if (shB === tok) shB = null; return; }
      if (!(e && e.code === '42501')) note('社会保険の等級の見直し', e);
      tok.state = 'err'; repaint();
    });
  }
  function getsuhenState() { return shB && shB.ym === ym ? shB : null; }
  /* 算定基礎届（定時決定・2026-12-26・位置と文は仮置き）: 6月に支給した月のカードを開いた時に1回だけ、その年の2〜7月分の給与（payroll_bootstrap・読むだけ）を読み、
     payroll-santei-card.js（数え方は「定時決定」のタブと同じ部品）で数える。結果だけをメモリに持ち、上と同じ所で捨てる */
  var tkB = null;   /* { ym, state: 'loading'|'ok'|'err', at, res } */
  function santeiCardReq(openN) {
    if (!bs || view !== 'app' || masked || !ym || !frozen()) return;
    if (tkB && tkB.ym === ym && !(tkB.state === 'err' && tkB.at !== openN)) return;
    var K = window.PayrollSanteiCard, y = K ? K.yearOf(payDate()) : null; if (!y) return;
    var my = ym, mg = maskGen, pg = pinGen, tok = tkB = { ym: my, state: 'loading', at: openN, res: null };
    function stale() { return tkB !== tok || my !== ym || masked || view !== 'app' || mg !== maskGen || pg !== pinGen; }
    function repaint() { prevPaint(function () { if (tkB === tok && view === 'app' && tab === 'run' && !masked) prevPaintNow(); }); }
    Promise.all(K.months(y).map(function (m) { return rpc('payroll_bootstrap', { p_ym: m }).then(function (r) { if (!r || r.ok === false) throw new Error((r && r.error) || 'ng'); return r; }); })).then(function (boots) {
      if (stale()) { if (tkB === tok) tkB = null; return; }
      tok.res = K.summary(boots, { year: y, siMonth: cfg().si_month === 'current' ? 'current' : 'next' });
      tok.state = 'ok'; repaint();
    })['catch'](function (e) {
      if (stale()) { if (tkB === tok) tkB = null; return; }
      if (!(e && e.code === '42501')) note('算定基礎届の札', e);
      tok.state = 'err'; repaint();
    });
  }
  function santeiCardState() { return tkB && tkB.ym === ym ? tkB : null; }
  function bonusTaxState() { var p = taxB && taxB.ym === ym && taxB.pd === payDate() ? taxB : null; return p ? { state: p.state, sums: p.state === 'ok' ? p.sums : null } : null; }
  function savedOf(sid) { var ps = bs ? bs.items : []; for (var i = 0; i < ps.length; i++) if (ps[i].staff_id === sid) return ps[i]; return null; }
  function adjOf(sid) { if (adjEdits[sid]) return adjEdits[sid]; var s = savedOf(sid); return s ? arr(s.adjustments).slice() : []; }
  /* 今見せる行: 確定済みは保存した（凍結した）行、計算した後は計算した行、それ以外は保存した下書き */
  function items() { if (frozen()) return bs.items; if (calc) return calc.items; return bs ? bs.items : []; }
  function bankText(v) {
    if (Array.isArray(v)) return v.map(function (b) { return (b && b.bank_name ? b.bank_name + ' ' : '') + (b && b.last4 ? '＊＊＊' + String(b.last4).replace(/\D/g, '').slice(-4) : ''); }).filter(Boolean).join('／');
    if (v && typeof v === 'object') return bankText([v]);
    return v ? '＊＊＊' + String(v).replace(/\D/g, '').slice(-4) : '';
  }

  /* ── 計算 ── */
  /* 指紋: DB が bootstrap で返した今の値（payroll_fp）に、率と計算の版だけを足す。DB は rates_ver・calc_ver を除いて今の値と比べる */
  function fingerprint() {
    var f = Object.assign({}, bs ? bs.fingerprint : {}, { rates_ver: ratesVer(), calc_ver: calcVer() }), pd = payDate();
    if (isDate(pd)) f.pay_date = pd;   /* 支給日（DB は照合から外して月に控える・統合 0102） */
    return f;
  }
  /* 1人分の計算の入力（computeAll と freee と比べる時の数え直し whatIf で同じ物を使う） */
  function inputOf(p, adjs) {
    var a = p.data.no_attendance === true ? null : (bs.kintai.summary_by_staff[p.staff_id] || null);
    var o = { ym: ym, period: period(), payDate: payDate(), settings: cfg(), profile: p.data, allowanceDefs: bs.allowances,
      att: a, adjustments: adjs, prevItem: prevOf(p.staff_id),
      profile_rev: p.rev, settings_rev: bs.settings.rev };
    /* 勤怠を使わない人にオンコールの回数がある時は、払わないことを知らせる（2026-12-22） */
    var oa = p.data.no_attendance === true ? obj(obj(obj(obj(bs.kintai.summary_by_staff)[p.staff_id]).allow).items).oncall : null;
    if (oa && num(oa.amt) > 0) o.oncallNoAtt = num(oa.amt);
    /* 期間の途中の改定の区切りと職員マスタの入職日・退職日（prepExtra が読んだ時だけ・2026-12-21） */
    var xt = bs.xtra;
    if (xt && xt.state === 'ok') {
      if (xt.segs[p.staff_id]) o.segments = xt.segs[p.staff_id];
      if (xt.master[p.staff_id]) o.master = xt.master[p.staff_id];
    }
    return o;
  }
  /* freee と比べる時だけ: 画面の明細に調整を足してメモリの中で数え直す（保存しない・確定した月と、今の設定で数えた額が画面の明細と違う時は null） */
  function whatIf(it, extra) {
    var c = C(); if (!c || !bs || frozen() || !it) return null;
    var p = bs.profiles.filter(function (x) { return x.staff_id === it.staff_id && !x.none && x.data.exclude !== true; })[0];
    if (!p) return null;
    var base = arr(it.adjustments);
    var b = c.computeItem(inputOf(p, base));
    if (!b || num(b.gross) !== num(it.gross) || num(b.deduct) !== num(it.deduct) || num(b.net) !== num(it.net)) return null;
    var w = c.computeItem(inputOf(p, base.concat(arr(extra))));
    return w ? Object.assign({}, w, { staff_id: it.staff_id, name: it.name }) : null;
  }
  function computeAll() {
    var c = C(); if (!c || !bs) return null;
    var pd = payDate(), out = [];
    bs.profiles.forEach(function (p) {
      if (p.none || p.data.exclude === true) return;
      var a = p.data.no_attendance === true ? null : (bs.kintai.summary_by_staff[p.staff_id] || null);
      var input = inputOf(p, adjOf(p.staff_id));
      var it;
      try { it = c.computeItem(input); } catch (e) { note('計算', e); it = { lines: [], gross: 0, deduct: 0, net: 0, warnings: [{ code: 'calcerr', msg: '計算できませんでした（設定の形を確かめてください）' }] }; }
      it = Object.assign({}, it, { staff_id: p.staff_id, name: p.name, adjustments: adjOf(p.staff_id), bank_last4: p.bank_last4, pay_date: isDate(pd) ? pd : null });
      if (!bs.kintai.locked) it.warnings = arr(it.warnings).concat([{ code: 'unlocked', msg: '勤怠が未締めです' }]);
      if (a && a.missing.length) it.warnings = arr(it.warnings).concat([{ code: 'att_old', msg: '締めた時の勤怠の控えに無い数字がありました（0として数えています・勤怠を締め直すと入ります）' }]);
      var ns = bs.xtra && bs.xtra.noSeg[p.staff_id];
      if (ns) it.warnings = arr(it.warnings).concat([{ code: 'mid_noseg', msg: ns === 'off' ? '期間の途中に始まる給与の設定（改定）がありますが、設定の「期間の途中の改定を使う」が切なので、期間の初日の版で数えました。設定を入にするか、改定の版を確かめてください' : ns === 'many' ? '期間の途中の改定が多すぎて分けられません（期間の初日の版で数えました）' : '勤怠が締まっていないので、期間の途中の改定で分けられません（期間の初日の版で数えました）' }]);
      out.push(it);
    });
    return out;
  }
  function doCompute(auto) {
    if (frozen() || (!auto && held())) return;
    if (!auto) { kinBand = null; autoCalcRef = null; }   /* 人が計算し直した・調整を変えた時は受け取りの帯を消し、普通の未保存に戻す（2026-11-26） */
    var kb = kintaiBlock(); if (kb) { say(kb); return; }
    if (!C()) { toast('計算の部品を読み込めませんでした。ページを読み込み直してください。'); return; }
    var list = computeAll();
    calc = { items: list || [], at: Date.now() };
    calc.fp = fingerprint();
    dirty = true; notice = null;
    paint();
    if (!auto) toast(calc.items.length + '人分を計算しました。確かめてから「下書き保存」を押してください。');   /* 自動の時は受け取りの帯だけ */
  }
  function figures(list) { return arr(list).map(function (it) { return it.staff_id + ':' + num(it.gross) + ':' + num(it.deduct) + ':' + num(it.net); }).sort().join('|'); }
  function totals(list) {
    var t = { n: 0, gross: 0, deduct: 0, net: 0, warn: 0 };
    arr(list).forEach(function (it) { t.n++; t.gross += num(it.gross); t.deduct += num(it.deduct); t.net += num(it.net); t.warn += arr(it.warnings).length; });
    return t;
  }
  /* 保存する形（統合 0102 の payroll_item_err）: {staff_id, item, adjustments}。item に入れてよい鍵だけを写す（氏名・口座は入れない） */
  var ITEM_KEYS = ['lines', 'gross', 'taxable', 'si_total', 'emp_ins_base', 'tax_base', 'deduct', 'net', 'buckets', 'warnings', 'fingerprint_inputs', 'pay_date'];
  function toSave(it) {
    var o = {};
    ITEM_KEYS.forEach(function (k) { if (it[k] !== undefined) o[k] = it[k]; });
    o.warnings = arr(o.warnings).slice(0, 100).map(function (w) { return { code: String((w && w.code) || 'warn').slice(0, 40), msg: String((w && w.msg) || '').slice(0, 300) }; });
    return { staff_id: it.staff_id, item: o, adjustments: arr(it.adjustments) };
  }

  /* ── 職員の並び（勤怠と同じ入職順・2026-11-20 代表者の指示）──
     勤怠の staffSorted と同じ決まり: 事業所に関係なく、結んだ職員マスタの入職日の古い順。入職日の分からない人は最後に打刻の番号の順。
     有給の設定の入職日の上書きは使わない。入職日は勤怠の職員（kintai_month_get の master_id・code）と職員マスタ（kintai_master_list）から読む。
     読めない時は今の並び（職員ID の順）のまま（画面は止めない）。読んだ並びはメモリにだけ持つ */
  var hireRank = null, hireBusy = false;
  function isYmd(x) { return typeof x === 'string' && /^\d{4}-\d{2}-\d{2}/.test(x); }
  function loadHire(pre) {
    if (hireBusy || !ym) return;
    hireBusy = true;
    Promise.all([pre && pre.month || rpc('kintai_month_get', { p_ym: ym }), pre && pre.master || rpc('kintai_master_list')]).then(function (rs) {
      var staff = arr(rs[0] && rs[0].staff), mrows = arr(rs[1] && rs[1].rows), hire = {};
      mrows.forEach(function (m) { if (m && typeof m.master_id === 'string' && isYmd(m.hire_date)) hire[m.master_id] = m.hire_date.slice(0, 10); });
      var list = staff.filter(function (x) { return x && typeof x.staff_id === 'string'; }).map(function (x) { return { sid: x.staff_id, h: x.master_id ? hire[x.master_id] || null : null, code: String(x.code || '') }; });
      list.sort(function (a, b) {
        if (a.h && b.h && a.h !== b.h) return a.h < b.h ? -1 : 1;
        if (!!a.h !== !!b.h) return a.h ? -1 : 1;
        return a.code < b.code ? -1 : a.code > b.code ? 1 : 0;
      });
      var rk = {}; list.forEach(function (x, i) { rk[x.sid] = i; });
      hireRank = rk; hireBusy = false;
      if (bs) { orderBs(); if (view === 'app' && !masked) paint(); }
    }, function (e) { hireBusy = false; note('職員の並び', e); });
  }
  /* 勤怠の職員の並びにそろえる（勤怠にいない人は後ろに、元の並びのまま） */
  function orderStaff(list, sidOf) {
    if (!hireRank || !Array.isArray(list)) return list;
    var get = sidOf || function (x) { return x && x.staff_id; };
    var out = list.map(function (x, i) { return { x: x, i: i, r: hireRank[get(x)] }; }).sort(function (a, b) {
      var ra = a.r == null ? Infinity : a.r, rb = b.r == null ? Infinity : b.r;
      return ra !== rb ? (ra < rb ? -1 : 1) : a.i - b.i;
    }).map(function (o) { return o.x; });
    /* 取り込みの表の「見出しから読めた項目」（cols）は並べ直しても残す（入職順を読めた後に消えていた・2026-11-21） */
    if (list.cols) out.cols = list.cols;
    return out;
  }
  function orderBs() {
    if (!bs) return;
    bs.profiles = orderStaff(bs.profiles); bs.items = orderStaff(bs.items);
    if (calc && Array.isArray(calc.items)) calc.items = orderStaff(calc.items);
    if (importRows && Array.isArray(importRows)) importRows = orderStaff(importRows);
  }

  /* ── 読み込み ── */
  var lockSeen = {};   /* 月分ごとに、前に読んだ時に締めてあって未確定だったか（メモリだけ・先に勤怠を読むかを決めるだけ） */
  function load(keepCalc) {
    var my = ++gen;
    if (keepCalc && calc && autoCalcRef && calc === autoCalcRef) keepCalc = false;   /* 自動で計算しただけの結果は読み直しで持ち越さない（その間に別の人が保存した下書きを古い計算で上書きしないため・読み直した後は autoTry が判定し直す・反証レビュー 2026-11-26） */
    shB = null; tkB = null;   /* 社会保険の等級の見直し: 確定をやり直した後に、前の判定を出さない */
    kinBand = null;   /* 受け取りの帯は読み直す・保存する・鍵の後・月分を変えた時に消す（2026-11-26） */
    sync('読み込んでいます…');
    if (!bs) paint();
    /* 勤怠の月の記録は、給与の読み込みと同時に出す（2026-12-26 総点検・前は給与の答えの後に、並びのためと確かめのために2回読んでいた）。
       出すのは、並びをまだ読んでいない時（必ず要る）と、この月分が締めてあると分かっている時だけ（要らない読み込みを増やさない） */
    var pre = {}, needHire = !hireRank && !hireBusy;
    if (needHire || lockSeen[ym]) pre.month = quiet(rpc('kintai_month_get', { p_ym: ym }));
    if (needHire) pre.master = quiet(rpc('kintai_master_list'));
    return rpc('payroll_bootstrap', { p_ym: ym }).then(function (r) {
      if (my !== gen) return null;
      if (r && r.ok === false) { var e = new Error(r.error || 'ng'); e.payroll = r.error; throw e; }
      tkB = null; bs = normBoot(r); shB = null; loadErr = null; lockSeen[ym] = bs.kintai.locked && !frozen();
      orderBs(); if (!hireRank) loadHire(needHire ? pre : null);   /* 職員の並びは勤怠と同じ入職順（読めるまでは職員ID の順） */
      bs.kcheck = { state: bs.kintai.locked ? 'checking' : 'skip', names: [] };
      if (!keepCalc) { calc = null; adjEdits = {}; dirty = false; autoCalcRef = null; }
      sync(''); paint();
      var b0 = bs;
      b0.xtra = { state: 'checking', segs: {}, master: {}, noSeg: {} };
      pre.mid = preMid(b0);
      return verifyKintai(ym, b0, pre.month).then(function (k) { return prepExtra(b0, k, pre).then(function () { return k; }); }).then(function (k) { if (my === gen && bs === b0) { bs.kcheck = k; paint(); autoTry(); } return bs; });
    }, function (e) {
      if (my !== gen) return null;
      sync('');
      if (e && e.code === '42501' && !isAal(e) && pinRecheck()) return null;   /* 鍵がかかった（0110）か、名簿から外されたかを確かめ直す */
      if ((e && e.code === '42501') || (e && e.payroll === 'denied')) { showGate(isAal(e) ? 'mfa' : 'denied'); return null; }
      if (isAal(e)) { showGate('mfa'); return null; }
      note('読み込み', e);
      loadErr = msgOf(e); bs = null; paint();
      return null;
    });
  }
  function handleStale() {
    notice = { cls: 'warn', text: NG.stale };
    return load(true).then(function (b) {
      if (!b) return;
      if (!frozen() && C()) { calc = { items: computeAll() || [], at: Date.now() }; calc.fp = fingerprint(); dirty = true; }
      paint();
    });
  }
  function fail(e, where) {
    if (e && e.payroll === 'stale') return handleStale();
    if (e && (e.code === '42501') && isAal(e)) { showGate('mfa'); return null; }
    /* 名簿から外された・役割が変わった（42501）: 描いた物を消して覆いに倒す。管理者だけの操作を名簿の人が押した時は知らせだけ */
    if (e && e.code === '42501' && pinRecheck()) return null;   /* 鍵がかかった（0110）か、名簿から外されたかを確かめ直す */
    if (e && e.code === '42501') {
      if (isAdmin() || !/管理者/.test(String(e.message || ''))) { showGate('denied'); return null; }
    }
    if (!(e && e.payroll)) note(where, e);
    say(msgOf(e));
    return null;
  }

  /* ── 下書き保存・確定・取り消し ── */
  /* 通信が途中で切れた時（unsure）と、その後に押し直して「別の人が先に保存した」（conflict）と言われた時に、読み直して自分の保存が届いていたかを確かめる
     （2026-12-26 総点検）。同じと言えるのは、下書きで・保存する前の版の次の版で・全員の金額とその月だけの調整が送った物と同じ時だけ */
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canon(v[k]); }).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  function sentFp(list) { return arr(list).map(function (it) { return it.staff_id + ':' + num(it.gross) + ':' + num(it.deduct) + ':' + num(it.net) + ':' + canon(arr(it.adjustments)); }).sort().join('|'); }
  var lostSave = null;   /* 送ったが届いたか分からないままの下書き保存 { ym, rev, fp }。押し直して conflict になった時に、自分の保存だったと言えるのはこれと同じ時だけ */
  var RECHECK_MS = 1500;   /* 切れた直後はデータベースの処理が終わっていないことがあるので、少し置いてから読む */
  function later(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function held() { if (!busy) return false; toast('保存・確定の答えを待っています。終わってから、もう一度押してください。'); return true; }
  function checkSaved(y, rev0, fp, e) {
    if (e.unsure) lostSave = { ym: y, rev: rev0, fp: fp };
    var mine = !!lostSave && lostSave.ym === y && lostSave.rev === rev0 && lostSave.fp === fp;
    return later(e.unsure ? RECHECK_MS : 0).then(function () { return rpc('payroll_bootstrap', { p_ym: y }); }).then(function (r) {
      if (y !== ym || view !== 'app') return null;
      if (!r || r.ok === false) throw new Error('ng');
      var b = normBoot(r), st = b.run && b.run.status, rev = b.run ? b.run.rev : 0;
      if (st === 'draft' && rev === rev0 + 1 && sentFp(b.items) === fp) {
        lostSave = null;
        toast(mine ? '通信が途中で切れましたが、下書きは保存できていました。' : '別の人が同じ内容の下書きを先に保存していました。'); return load(false);
      }
      if (e.unsure && rev === rev0) { say('通信が途中で切れたため、下書きは保存できていません。計算した内容は画面に残っています。もう一度「下書き保存」を押してください。'); return null; }
      return fail(e.unsure ? Object.assign(new Error('conflict'), { payroll: 'conflict' }) : e, '下書き保存');
    })['catch'](function (e2) {
      if (y !== ym || view !== 'app') return null;
      if (e2 && e2.code === '42501') return fail(e2, '下書き保存');
      note('保存の確かめ', e2);
      say(e.unsure ? '通信が途中で切れ、保存できたかを確かめられませんでした。計算した内容は画面に残っています。通信が戻ったら、もう一度「下書き保存」を押してください（二重には保存されません）。' : msgOf(e));
      return null;
    });
  }
  function saveDraft(btn) {
    if (!calc || busy || frozen()) return;
    if (!bs.kintai.locked) { say(NG.notlocked); return; }
    if (!calc.items.length) { say('計算した人がいません。「職員の給与設定」を確かめてください。'); return; }
    var kb = kintaiBlock(); if (kb) { say(kb); return; }
    var done = hold(btn, '保存しています…'), y0 = ym, rev0 = bs.run ? bs.run.rev : 0, fp0 = sentFp(calc.items);
    rpc('payroll_run_save', { p_ym: ym, p_items: calc.items.map(toSave), p_fingerprint: calc.fp, p_rev: bs.run ? bs.run.rev : 0 }).then(okOr).then(function () {
      lostSave = null; done(); toast('下書きを保存しました。'); return load(false);
    })['catch'](function (e) {
      if (e && (e.unsure || e.payroll === 'conflict')) return checkSaved(y0, rev0, fp0, e).then(function (x) { done(); return x; });
      done(); return fail(e, '下書き保存');
    });
  }
  function changedList() {
    var p0 = period(), out = [];
    bs.profiles.forEach(function (p) { if (p0 && p.effective_from === p0.from) out.push({ name: p.name, what: '給与の設定（' + md(p.effective_from) + 'から）' }); });
    items().forEach(function (it) { arr(it.adjustments).forEach(function (a) { out.push({ name: it.name, what: 'その月だけ：' + (a.kind === 'ot_split' ? '残業の分け方 ' + osText(a) : (a.name || '') + ' ' + yen(a.amount) + '円') + '（' + (a.reason || '') + '）' }); }); });
    return out;
  }
  /* 確定できない警告（2026-11-21）: 率表・税額表・標準報酬が無い月は保険料・所得税を0円などで数えているので確定させない（最低賃金の未設定のような毎月の警告とは分ける） */
  var BLOCK_WARN = { rate_missing: 1, emp_rate_missing: 1, tax_table_missing: 1, std_missing: 1 };
  /* 画面だけの止め（代表者の決定 2026-12-04）: 通勤手当（月の額）の手段か車の片道の距離が空の人は確定させない。
     DB の確定は止めない（下書きの明細に残るだけ）ので BLOCK_WARN（DB と同じ4つ）とは分けて持つ */
  var UI_BLOCK_WARN = { commute_input_missing: 1, allow_unsaved: 1, allow_missing: 1, imported_hourly_paid: 1, mid_noseg: 1, seg_bad: 1, oncall_def_missing: 1 };   /* mid_noseg・seg_bad: 期間の途中の改定で分けられなかった人・区切りの形が違う人（0円の明細）を確定させない（反証レビュー 2026-12-21） */   /* imported_hourly_paid: freee から取り込んだ月分の時間単位の有休のある時給・日給の人（行の無い明細で確定させない・統合 0241・代表者の決定 2026-12-21・文は仮置き） */   /* 勤怠の手当: 設定を保存しないまま締めた月分・手当の無い控え（配信より後に締めた月分）も画面だけで止める（反証レビュー 2026-12-09・文は仮置き） */
  function isBlockWarn(w) { return !!(w && (BLOCK_WARN[w.code] || UI_BLOCK_WARN[w.code])); }
  function blockWarns(list) { var out = []; list.forEach(function (it) { arr(it.warnings).forEach(function (w) { if (isBlockWarn(w)) out.push(it.name + '：' + (w.msg || w.code)); }); }); return out; }
  /* 止めの文の出し分け: 率表などの止めがある時だけ今の文・通勤の止めがある時だけ通勤の文（文は仮置き 2026-12-04） */
  function blockKinds(list) { var k = { db: false, cm: false, al: false, hp: false, oc: false }; arr(list).forEach(function (it) { arr(it.warnings).forEach(function (w) { if (w && BLOCK_WARN[w.code]) k.db = true; if (w && UI_BLOCK_WARN[w.code]) { if (w.code === 'commute_input_missing') k.cm = true; else if (w.code === 'imported_hourly_paid') k.hp = true; else if (w.code === 'oncall_def_missing') k.oc = true; else k.al = true; } }); }); return k; }
  var BLOCK_CM_TEXT = '通勤手当の手段か片道の距離が空の人は、職員の給与設定で入れてから計算し直してください。';
  var BLOCK_AL_TEXT = '勤怠の手当の控えに止める知らせがある月分は、勤怠管理で締め直してから計算し直してください。';   /* 文は仮置き（2026-12-09） */
  var BLOCK_HP_TEXT = '時間単位の有休のある時給・日給の人は、freee から取り込んだ月分では計算できません。勤怠管理で取り込みを直してから計算し直してください。';   /* 統合 0241・文は仮置き（2026-12-21） */
  var BLOCK_OC_TEXT = '管理者が設定の「手当・控除の定義」でオンコール手当の定義を作ってから（隠してある時は「隠す」を外してから）、計算し直してください。';   /* 文は仮置き（2026-12-22） */
  function blockSay(list, notice) {
    var k = blockKinds(list), al = (k.al ? BLOCK_AL_TEXT : '') + (k.hp ? BLOCK_HP_TEXT : '') + (k.oc ? BLOCK_OC_TEXT : '');
    if (k.oc && !k.al && !k.hp && !k.cm && !k.db) return (notice ? '確定していません。確定できない警告（オンコール手当の定義）が残っています。' : '確定できない警告（オンコール手当の定義）が残っているので、確定できません。') + al;
    var alName = k.al && k.hp ? '勤怠の手当の控え・時間単位の有休' : k.al ? '勤怠の手当の控え' : '時間単位の有休';   /* 時間単位の有休（統合 0241）も勤怠の手当と同じ出し分け・勤怠の手当だけの時の文は今のまま */
    if ((k.al || k.hp) && !k.cm && !k.db) return (notice ? '確定していません。確定できない警告（' + alName + '）が残っています。' : '確定できない警告（' + alName + '）が残っているので、確定できません。') + al;
    if (k.cm && !k.db) return (notice ? '確定していません。確定できない警告（通勤手当の手段か片道の距離が空）が残っています。' : '確定できない警告（通勤手当の手段か片道の距離が空）が残っているので、確定できません。') + BLOCK_CM_TEXT + al;
    return (notice ? '確定していません。確定できない警告（率表・税額表・標準報酬が無い月）が残っています。設定を直してから計算し直してください。' : '確定できない警告（率表・税額表・標準報酬が無い月）が残っているので、確定できません。設定を直してから計算し直してください。') + (k.cm ? BLOCK_CM_TEXT : '') + al;
  }
  function openConfirm() {
    if (busy || !bs || status() !== 'draft' || dirty) return;
    var list = items(), t = totals(list), ch = changedList(), h = '';
    var blk = blockWarns(list);
    var warns = []; list.forEach(function (it) { arr(it.warnings).forEach(function (w) { if (!isBlockWarn(w)) warns.push(it.name + '：' + (w.msg || w.code)); }); });
    h += '<p>' + esc(periodText()) + 'の給与を確定します。確定すると、この月の明細と書き出しはこの数字で固まります。</p>';
    h += '<div class="kv"><span>人数</span><b>' + esc(t.n) + ' 人</b><span>総支給の合計</span><b>' + esc(yen(t.gross)) + ' 円</b><span>控除の合計</span><b>' + esc(yen(t.deduct)) + ' 円</b><span>差引の合計</span><b>' + esc(yen(t.net)) + ' 円</b><span>支給日</span><b>' + esc(jdate(payDate()) || '（未定）') + '</b></div>';
    var bk = blockKinds(list);
    if (blk.length) h += '<div class="band ng" role="alert"><b>確定できない警告（' + esc(blk.length) + ' 件）</b><ul>' + blk.map(function (w) { return '<li>⛔ ' + esc(w) + '</li>'; }).join('') +
      '</ul>' + (bk.db ? '率表・税額表・標準報酬が足りないので、保険料や所得税を正しく数えられていません。管理者が設定（率表・職員の給与設定）を直してから、計算し直してください。' : '') + (bk.cm ? esc(BLOCK_CM_TEXT) : '') + (bk.al ? esc(BLOCK_AL_TEXT) : '') + (bk.hp ? esc(BLOCK_HP_TEXT) : '') + (bk.oc ? esc(BLOCK_OC_TEXT) : '') + '</div>';
    h += '<h3>残っている警告（' + esc(warns.length) + ' 件）</h3>' + (warns.length ? '<ul>' + warns.map(function (w) { return '<li>⚠ ' + esc(w) + '</li>'; }).join('') + '</ul>' : '<p>ありません。</p>');
    h += '<h3>今月変わった設定と調整（' + esc(ch.length) + ' 件）</h3>' + (ch.length ? '<ul>' + ch.map(function (c) { return '<li>' + esc(c.name) + '：' + esc(c.what) + '</li>'; }).join('') + '</ul>' : '<p>ありません。</p>');
    if (warns.length && !blk.length) h += '<p><label><input type="checkbox" id="c-ack"> 警告を確かめました</label></p>';
    h += '<p class="help">「確定する」を押すと、もう一度データベースから読み直して数え直し、この窓の数字と同じ時だけ確定します。</p>';
    openDlg('給与を確定する', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="confirm-go"' + (blk.length ? ' disabled' : '') + '>確定する</button>', { mode: 'confirm', shown: figures(list), warn: warns.length, block: blk.length });
  }
  function confirmGo(btn) {
    if (busy || !dlgCtx || dlgCtx.mode !== 'confirm') return;
    if (dlgCtx.block || blockWarns(items()).length) { say(blockSay(items(), false)); return; }
    if (dlgCtx.warn && !($('c-ack') && $('c-ack').checked)) { say('警告を確かめたら「警告を確かめました」に印を入れてください。'); return; }
    var shown = dlgCtx.shown, done = hold(btn, '確かめています…'), my = gen, yStop = false;
    /* 年末調整の精算を payroll_yearend_check で確かめ、この月分を精算する月分にした確定済みの人に stale・diff があれば確定しない
       （2026-11-23・月分に関係なく毎回・DB の確定の関数は置き換えない）。読み直し → 勤怠の数え直し → 確定 の並びはこの後のまま */
    (YEU() ? YEU().beforeConfirm(yeCtx()) : Promise.resolve(null)).then(function (yng) {
      if (my !== gen) { yStop = true; done(); return null; }
      if (yng) { yStop = true; done(); closeDlg(); notice = { cls: 'ng', text: '確定していません。' + yng }; paint(); return null; }
      return rpc('payroll_bootstrap', { p_ym: ym });
    }).then(function (r) {
      if (yStop) return null;
      if (my !== gen) { done(); return null; }
      if (r && r.ok === false) okOr(r);
      var fresh = normBoot(r), keep = bs;
      return verifyKintai(ym, fresh).then(function (k) { return prepExtra(fresh, k).then(function () { return k; }); }).then(function (k) {
      if (my !== gen) { done(); return null; }
      fresh.kcheck = k;
      bs = fresh;
      var kb = kintaiBlock();
      if (kb) { done(); closeDlg(); calc = null; dirty = false; notice = { cls: 'ng', text: '確定していません。' + kb }; paint(); return null; }
      var now = C() ? computeAll() : null;
      if (!bs.run || bs.run.status !== 'draft') {
        /* 窓を開いている間に別の人が確定・取り消し・下書きの入れ替えをした。読み直した状態を見せるだけ */
        done(); closeDlg(); if (!bs.run && !keep.run) bs = keep;
        calc = null; adjEdits = {}; dirty = false;
        notice = { cls: 'warn', text: '別の人が先にこの月の給与を確定したか、下書きを変えました。読み直したので、今の状態を確かめてください。' };
        paint(); return null;
      }
      if (!now || figures(now) !== shown || figures(bs.items) !== shown) {
        done(); closeDlg();
        if (now) { calc = { items: now, at: Date.now() }; calc.fp = fingerprint(); dirty = true; }
        notice = { cls: 'warn', text: '読み直したら数字が変わっていました。確定していません。数字を確かめて、下書き保存してからもう一度確定してください。' };
        paint(); return null;
      }
      /* 止めた時も数え直した結果を今の計算にする（上の「数字が変わっていました」と同じ）。止めの前に保存した下書き（警告が古いコード）でも、
         一覧と次の窓が数え直した止めの警告を出し、押せる窓→断る→同じ窓の繰り返しにしない（反証レビュー 2026-12-04） */
      if (blockWarns(now).length) { done(); closeDlg(); notice = { cls: 'ng', text: blockSay(now, true) };
        calc = { items: now, at: Date.now() }; calc.fp = fingerprint(); dirty = true; paint(); return null; }
      return rpc('payroll_run_confirm', { p_ym: ym, p_rev: bs.run.rev }).then(okOr).then(function () {
        done(); closeDlg(); toast('確定しました。'); return load(false);
      });
      });
    })['catch'](function (e) { closeDlg(); if (e && e.unsure) return afterUnsure('確定').then(done); done(); return fail(e, '確定'); });
  }
  /* 確定・確定の取り消しの途中で通信が切れた時: 読み直して、今の状態をそのまま知らせる（2026-12-26 総点検） */
  function afterUnsure(what) {
    var y = ym;
    return later(RECHECK_MS).then(function () { return y === ym && view === 'app' ? load(false) : null; }).then(function (b) {
      if (y !== ym || view !== 'app') return null;
      if (!b && !loadErr) return null;   /* 鍵・覆いへ変わる途中（その画面が知らせる） */
      if (!b) { say('通信が途中で切れ、' + what + 'できたかを確かめられませんでした。通信が戻ったら「読み直す」を押して、状態を確かめてください。'); return null; }
      notice = frozen() ? { cls: 'ok', text: '通信が途中で切れたので読み直しました。この月の給与は、いま確定済みです。' }
        : { cls: 'warn', text: '通信が途中で切れたので読み直しました。この月の給与は、いま確定していません。' };
      paint(); return null;
    });
  }
  function openUnconfirm() {
    if (!isAdmin() || !frozen()) return;
    var ex = status() === 'exported';
    var h = (ex ? '<div class="band ng">⚠ この月はもう振込データを書き出しています。取り消して直しても、銀行へ渡した振込は変わりません。振込の後の直しは、原則として翌月の調整で行ってください。</div>' : '') +
      '<p>確定を取り消すと、下書きに戻り、計算し直せるようになります。取り消したことと理由は記録に残ります。</p><label for="u-reason">理由（必ず書く）</label><br><textarea id="u-reason" rows="3" style="width:100%" maxlength="200"></textarea>';
    openDlg('確定を取り消す（管理者）', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn ng" data-act="unconfirm-go">取り消す</button>', { mode: 'unconfirm' });
  }
  function unconfirmGo(btn) {
    var r = $('u-reason') ? $('u-reason').value.trim() : '';
    if (!r) { say(NG.reason); return; }
    var done = hold(btn, '取り消しています…');
    rpc('payroll_run_unconfirm', { p_ym: ym, p_reason: r }).then(okOr).then(function () { done(); closeDlg(); toast('確定を取り消しました。'); return load(false); })['catch'](function (e) { closeDlg(); if (e && e.unsure) return afterUnsure('確定の取り消し').then(done); done(); return fail(e, '確定の取り消し'); });
  }

  /* ── その月だけの調整 ── */
  var ADJ = [['pay', '支給（課税）'], ['pay_nontax', '支給（非課税）'], ['pay_commute', '支給（非課税・雇用保険に数える＝交通費）'], ['deduct', '控除'], ['deduct_si', '社会保険料として扱う控除'], ['tax_adjust', '所得税の精算']];
  function adjName(k) { for (var i = 0; i < ADJ.length; i++) if (ADJ[i][0] === k) return ADJ[i][1]; return k; }
  /* 残業の分け方（その月だけ・調整の kind 'ot_split'・統合 0254・本人指示 2026-12-23・文と位置は仮置き）: 1.0倍で数える残業の時間と、期間の途中の改定の月の「改定日の後」の時間。
     金額は持たず（0）、計算の部品（payroll-calc.js）が時間の分け方だけに使う */
  function osFmt(n) { n = Math.max(0, Math.round(num(n))); var h = Math.floor(n / 60), r = n % 60; return (h || !r ? h + '時間' : '') + (r ? r + '分' : ''); }
  /* 時間の欄: 16・1.5・1:30・1時間30分・90分 を読む。空は null・読めなければ NaN */
  function osMin(raw) {
    var s = han(String(raw == null ? '' : raw)).replace(/[\s,，]/g, '').replace(/：/g, ':'), r;
    if (!s) return null;
    if ((r = /^(\d{1,3}):([0-5]\d)$/.exec(s))) return +r[1] * 60 + +r[2];
    if ((r = /^(\d{1,3}(?:\.\d{1,2})?)(?:時間)?$/.exec(s))) { var v = Math.round(+r[1] * 60 * 100) / 100; return v === Math.round(v) ? v : NaN; }
    if ((r = /^(?:(\d{1,3})時間)?(\d{1,4})分$/.exec(s))) return (+r[1] || 0) * 60 + +r[2];
    return NaN;
  }
  function osRate() { var r = obj(cfg().ot_rates)['in']; return typeof r === 'number' && isFinite(r) ? r : 1; }
  function osTimes() { var r = osRate(); return (r === Math.round(r) ? r + '.0' : String(r)) + '倍'; }
  function osText(x) {
    var o = [];
    if (x.flat != null) o.push(osTimes() + 'で数える残業 ' + osFmt(x.flat));
    if (x.after != null) o.push('改定日の後の残業 ' + osFmt(x.after));
    if (x.flat_after != null) o.push('改定日の後の' + osTimes() + 'の残業 ' + osFmt(x.flat_after));
    if (x.work_after != null) o.push('改定日の後の所定内 ' + osFmt(x.work_after));
    return o.length ? o.join('・') : '分けない';
  }
  function adjText(x) { return x.kind === 'ot_split' ? '残業の分け方：' + osText(x) : adjName(x.kind) + '：' + x.name + ' ' + yen(x.amount) + ' 円'; }
  function osOf(sid) { return adjOf(sid).filter(function (x) { return x && x.kind === 'ot_split'; })[0] || null; }
  function osSeg(sid) { var s = bs && bs.xtra && bs.xtra.state === 'ok' ? bs.xtra.segs[sid] : null; return s && s.length === 2 ? s : null; }
  function openSplit(sid) {
    if (frozen()) return;
    var p = profOf(sid); if (!p) return;
    /* 改定の材料を読んでいる間・読めない時は開かない（改定日の欄が出ず、入れてあった時間を落とすため・反証レビュー 2026-12-23） */
    var kb = kintaiBlock(); if (kb) { say(kb); return; }
    var a = obj(obj(bs.kintai.summary_by_staff)[sid]), x = osOf(sid) || {}, sg = osSeg(sid), hr = p.data.pay_type === 'hourly', day = sg ? md(sg[1].from) : '', segMany = !sg && bs.xtra && arr(obj(bs.xtra.segs)[sid]).length > 2;
    function f(id, label, v) { return '<label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" autocomplete="off" placeholder="例 16・1.5・1:30" value="' + esc(v == null ? '' : v % 60 ? Math.floor(v / 60) + ':' + ('0' + v % 60).slice(-2) : String(v / 60)) + '">'; }
    var h = '<p>' + esc(p.name) + ' さんの ' + esc(ymText(ym)) + ' だけの、残業の数え方を入れます（翌月には持ち越しません・勤怠の時間は変わりません）。</p>' +
      '<p class="help">この月の時間外 ' + esc(osFmt(a.legalOverMin)) + '・有休 ' + esc(num(a.paidDays)) + '日・時間単位の有休 ' + esc(osFmt(a.hourlyPaidMin)) + '</p>' +
      '<div class="kv">' + f('os-flat', osTimes() + 'で数える残業（時間' + (sg ? '・改定日 ' + day + ' の前の分' : '') + '）', x.flat) +
      (sg ? f('os-after', '改定日 ' + day + ' からの残業（時間）', x.after) + f('os-fafter', 'そのうち' + osTimes() + 'で数える残業（時間）', x.flat_after) + (hr ? f('os-wafter', '改定日 ' + day + ' からの所定内の勤務（時間）', x.work_after) : '') : '') +
      '<label for="os-reason">理由（必ず書く）</label><input id="os-reason" maxlength="200" autocomplete="off" value="' + esc(x.reason || '') + '"></div>' +
      '<p class="help">' + esc(osTimes()) + 'で数えられるのは、有休を使った分や、シフトの調整で多く出た分など、法定の時間の中に収まる残業だけです。入れた分は「法定内残業」の行で払い、残りを時間外の倍率で払います。無い月は 0 と入れると、有休の知らせが消えます。' +
      (sg ? '改定日からの残業は、新しい時給・手当の単価で払います。空のままなら予定の日数の比で分けます。' : segMany ? 'この月は改定が2回以上あるので、' + osTimes() + 'の分は前の区切りから順に当てます。' : '') + '</p>';
    openDlg('残業の分け方', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="split-go">入れて計算し直す</button>', { mode: 'split', sid: sid, dirtyCheck: true });
  }
  function splitGo() {
    if (held()) return;
    var sid = dlgCtx && dlgCtx.sid; if (!sid || frozen()) return;
    var kb = kintaiBlock(); if (kb) { say(kb); return; }
    var sg = osSeg(sid), keep = !!(bs.xtra && obj(bs.xtra.noSeg)[sid]), old = osOf(sid) || {};
    var o = { kind: 'ot_split', name: '残業の分け方' + (sg ? '（改定日 ' + md(sg[1].from) + '）' : ''), amount: 0, reason: $('os-reason').value.trim() }, n = 0, bad = null;
    [['os-flat', 'flat'], ['os-after', 'after'], ['os-fafter', 'flat_after'], ['os-wafter', 'work_after']].forEach(function (k) {
      var el = $(k[0]); if (!el) { if (keep && old[k[1]] != null) { o[k[1]] = old[k[1]]; n++; } return; }   /* 改定日で分けられていない間（締めていない月分など）は、欄の出ない時間を前の値のまま残す。改定が無くなった月は落とす */
      el.removeAttribute('aria-invalid');
      var v = osMin(el.value);
      if (v === null) return;
      if (v !== v || v > 60000) { el.setAttribute('aria-invalid', 'true'); bad = bad || el; return; }
      o[k[1]] = v; n++;
    });
    if (bad) { try { bad.focus(); } catch (_) {} say('時間は 16・1.5・1:30 のように書いてください。'); return; }
    if (!n) { say('時間を1つ以上入れてください（' + osTimes() + 'で数える残業が無い月は 0・分け方をやめる時は、窓を閉じて一覧の「外す」）。'); return; }
    if (o.flat_after > 0 && !(o.after >= o.flat_after)) { say('「そのうち' + osTimes() + 'で数える残業」は、改定日からの残業より長くできません。'); return; }
    if (!o.reason) { say(NG.reason); return; }
    var list = adjOf(sid).filter(function (x) { return !x || x.kind !== 'ot_split'; }); list.push(o);
    adjEdits[sid] = list; openSid = sid; closeDlg(); doCompute();
  }
  function openAdj(sid) {
    if (frozen()) return;
    var p = profOf(sid); if (!p) return;
    var h = '<p>' + esc(p.name) + ' さんの ' + esc(ymText(ym)) + ' だけの調整を足します（翌月には持ち越しません）。</p>' +
      '<div class="kv"><label for="a-kind">種類</label><select id="a-kind">' + ADJ.map(function (a) { return '<option value="' + esc(a[0]) + '">' + esc(a[1]) + '</option>'; }).join('') + '</select>' +
      '<label for="a-name">名前</label><input id="a-name" maxlength="40" autocomplete="off">' +
      '<label for="a-amt">金額（円・マイナスも可）</label><input id="a-amt" inputmode="numeric" autocomplete="off">' +
      '<label for="a-reason">理由（必ず書く）</label><input id="a-reason" maxlength="200" autocomplete="off"></div>' +
      '<p class="help">交通費・通勤手当の差は「支給（非課税・雇用保険に数える＝交通費）」を選びます（雇用保険料の計算に入ります）。立て替えたお金の精算は「支給（非課税）」です。</p>';
    openDlg('その月だけの調整を足す', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="adj-go">足して計算し直す</button>', { mode: 'adj', sid: sid, dirtyCheck: true });
  }
  function adjGo() {
    var sid = dlgCtx && dlgCtx.sid; if (!sid || held()) return;
    var kind = $('a-kind').value, name = $('a-name').value.trim(), amt = $('a-amt').value.replace(/[,，\s円]/g, '').replace(/[−ー－]/g, '-'), reason = $('a-reason').value.trim();
    if (!name) { say('名前を書いてください。'); return; }
    if (!/^-?\d{1,8}$/.test(amt)) { say('金額は円の整数で書いてください（例 5000・-3000）。'); return; }
    if (!reason) { say(NG.reason); return; }
    var list = adjOf(sid).slice(); list.push({ kind: kind, name: name, amount: parseInt(amt, 10), reason: reason });
    adjEdits[sid] = list; openSid = sid; closeDlg(); doCompute();
  }
  function adjDel(sid, i) {
    if (frozen() || held()) return;
    var list = adjOf(sid).slice(); if (!list[i]) return;
    ask('「' + list[i].name + '」の調整を外して計算し直しますか？（下書き保存するまでデータベースは変わりません）').then(function (ok) {
      if (!ok || frozen() || held()) return;
      list.splice(i, 1); adjEdits[sid] = list; openSid = sid; doCompute();
    });
  }

  /* ── 窓 ── */
  function openDlg(title, body, foot, ctx) {
    var d = $('p-dlg');
    $('p-dlg-h').textContent = title; put($('p-dlg-b'), body); put($('p-dlg-f'), foot);
    dlgCtx = ctx || {};
    try { if (!d.open) d.showModal(); } catch (_) { d.setAttribute('open', ''); }
    var f = $('p-dlg-b').querySelector('input,select,textarea'); if (f) f.focus();
    dlgCtx.init = formState();
  }
  function formState() { var s = []; Array.prototype.forEach.call($('p-dlg-b').querySelectorAll('input,select,textarea'), function (e) { s.push(e.type === 'checkbox' ? e.checked : e.value); }); return JSON.stringify(s); }
  function dlgDirty() { return !!(dlgCtx && dlgCtx.dirtyCheck && $('p-dlg').open && formState() !== dlgCtx.init); }
  function closeDlg() { var d = $('p-dlg'); try { d.close(); } catch (_) { d.removeAttribute('open'); } put($('p-dlg-b'), ''); put($('p-dlg-f'), ''); dlgCtx = null; }
  function isDirty() { return (dirty && !(autoCalcRef && calc === autoCalcRef)) || dlgDirty() || !!importRows; }   /* 自動で計算しただけの間は未保存に数えない（下書き保存の押せる条件・帯は dirty のまま・2026-11-26） */

  /* ── 描く ── */
  function bandsHtml() {
    var h = '';
    if (notice && tab !== 'freee') h += '<div class="band ' + esc(notice.cls) + '" role="status">' + esc(notice.text) + '</div>';
    return h;
  }
  function paint() {
    if (view !== 'app') return;
    var tb = document.querySelectorAll('.tabs [data-tab]');
    for (var i = 0; i < tb.length; i++) {
      var t = tb[i].getAttribute('data-tab');
      if (t === 'settings') tb[i].hidden = !isAdmin();
      tb[i].setAttribute('aria-selected', t === tab ? 'true' : 'false');
      tb[i].tabIndex = t === tab ? 0 : -1;
    }
    $('p-app').classList.toggle('fz-on', tab === 'freee' || tab === 'forms');   /* 過去の明細のタブでは月分の並び・帯を隠す（payroll.html の CSS・月分と関係ないため） */
    $('p-period').textContent = bs ? periodText() : '';
    if (masked) { paintMasked(); return; }
    var h;
    if (tab === 'bonus') h = bonusHtml();   /* 賞与は月の給与の読み込み（bs）と別に読む */
    else if (tab === 'freee') h = FZ() ? FZ().html(fzCtx()) : '<div class="band ng" role="alert">過去の明細の部品が読み込めていません。ページを読み込み直してください。</div>';   /* 過去の明細（freee）も月の給与の読み込み（bs）と別に読む（2026-12-19） */
    else if (tab === 'forms') h = FF() ? FF().html(ffCtx()) : '<div class="band ng" role="alert">帳票の部品が読み込めていません。ページを読み込み直してください。</div>';   /* 帳票（freee と同じ形）も bs と別に読む（2026-12-25） */
    else if (!bs) h = loadErr ? '<div class="band ng" role="alert">' + esc(loadErr) + '</div><button type="button" class="btn" data-act="reload">もう一度読む</button>' : '<div class="cd" aria-busy="true"><span class="skel w8"></span><span class="skel w6"></span><span class="skel w8"></span><span class="skel w4"></span></div>';
    else if (tab === 'run') h = runHtml();
    else if (tab === 'slip') h = slipTabHtml();
    else if (tab === 'export') h = exportHtml();
    else if (tab === 'profile') h = profileHtml();
    else if (tab === 'yearend') h = YEU() ? YEU().html(yeCtx()) : '<div class="band ng" role="alert">計算の部品が読み込めていません。ページを読み込み直してください。</div>';
    else if (tab === 'santei') h = STU() ? STU().html(stCtx()) : '<div class="band ng" role="alert">計算の部品が読み込めていません。ページを読み込み直してください。</div>';
    else h = isAdmin() ? settingsHtml() : '';
    put($('p-main'), pinMissHtml() + (tab === 'bonus' ? '' : bandsHtml()) + h);
  }

  /* 手順の段階（2026-11-26・見せるだけ。計算・保存・確定の動きは変えない）: 勤怠の締め → 計算 → 下書き保存 → 確定。
     済んだ段は done、最初のまだの段を cur にする。dirty（保存していない計算・調整、または保存の後に設定が変わった stale）の間は「下書き保存」を済みにしない。
     振込・書き出しは段に入れない（全銀は既定で使わず、確定し直した月の書き出しの印と食い違うため・反証レビュー 2026-11-26） */
  var FLOW = ['勤怠の締め', '計算', '下書き保存', '確定'];
  function flowSteps(o) {
    var s = o && o.status, fz = s === 'confirmed' || s === 'exported';
    var done = [!!(o && o.locked) || fz, fz || s === 'draft' || !!(o && o.hasCalc), fz || (s === 'draft' && !(o && o.dirty)), fz];
    var cur = done.indexOf(false);
    return FLOW.map(function (name, i) { return { name: name, state: done[i] ? 'done' : (i === cur ? 'cur' : 'todo') }; });
  }
  function flowHtml() {
    var st = flowSteps({ locked: bs.kintai.locked, hasCalc: !!calc, status: status(), dirty: dirty || !!(bs.run && bs.run.stale) });
    return '<ol class="su-steps" aria-label="給与の手順">' + st.map(function (x) {
      return '<li class="' + x.state + '"' + (x.state === 'cur' ? ' aria-current="step"' : '') + '>' + esc(x.name) + '<span class="su-st-s">' + (x.state === 'done' ? '済み' : x.state === 'cur' ? '次はここ' : 'まだ') + '</span></li>';
    }).join('') + '</ol>' + kinBandHtml();
  }
  function statusText() {
    var s = status(), r = bs.run;
    if (s === 'confirmed') return '<span class="tag ok">✓ 確定済み</span> ' + esc(at(r.confirmed_at));
    if (s === 'exported') return '<span class="tag ok">✓ 確定済み・書き出し済み</span> ' + esc(at(r.exported_at || r.confirmed_at));
    if (s === 'draft') return '<span class="tag warn">下書き</span> 保存 ' + esc(at(r.saved_at));
    if (calc) return '<span class="tag warn">計算済み・まだ保存していません</span>';   /* 手順の段階（計算 済み）と食い違わないように（2026-11-26） */
    return '<span class="tag">まだ計算していません</span>';
  }
  function sumHtml(list) {
    var t = totals(list);
    return '<div class="sumbar"><div>人数<b>' + esc(t.n) + ' 人</b></div><div>総支給の合計<b>' + esc(yen(t.gross)) + ' 円</b></div><div>控除の合計<b>' + esc(yen(t.deduct)) + ' 円</b></div><div>差引の合計<b>' + esc(yen(t.net)) + ' 円</b></div><div>警告<b>' + esc(t.warn) + ' 件</b></div></div>';
  }
  function linesTable(list, title) {
    if (!list.length) return '<p class="help">' + esc(title) + 'はありません。</p>';
    return '<table><caption class="help" style="text-align:left">' + esc(title) + '</caption><thead><tr><th>項目</th><th class="num">数量</th><th class="num">金額（円）</th><th>根拠</th></tr></thead><tbody>' +
      list.map(function (l) { return '<tr><td>' + esc(lineName(l)) + '</td><td class="num">' + esc(qtyText(l)) + '</td><td class="num">' + esc(l.sec === 'att' ? '' : yen(l.amount)) + '</td><td>' + esc(l.basis || '') + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  /* 数量の見せ方: 計算の部品の qty は、勤怠の行と「分÷60」の行は分、それ以外は日数・回数（unit は単価の数なので並べて書かない・単価は根拠に出る） */
  function hm(min) { min = Math.max(0, Math.round(num(min))); var m = min % 60; return Math.floor(min / 60) + ':' + (m < 10 ? '0' : '') + m; }
  function qtyText(l) {
    if (!l || l.qty == null || l.qty === '') return '';
    var c = String(l.code || '');
    if (l.sec === 'att') return /Min$/.test(c) ? hm(l.qty) : String(num(l.qty)) + (/Count$/.test(c) ? '回' : '日');
    if (/分÷60|労働時間×単価/.test(String(l.basis || ''))) return hm(l.qty);
    if (c === 'fkt_sunday_h') return hm(l.qty);   /* 勤怠の手当の日曜出勤（時間）は数が分（2026-12-08） */
    return String(num(l.qty));
  }
  /* 勤怠の行の名前の「（分）」は、数量を時:分で出すので見せない（保存した名前は変えない） */
  function lineName(l) { return l && l.sec === 'att' && /Min$/.test(String(l.code || '')) ? String(l.name || '').replace('（分）', '') : String((l && l.name) || ''); }
  function bySec(it, sec) { return arr(it.lines).filter(function (l) { return l && l.sec === sec; }); }
  /* 給与明細一覧の並び（payroll-list.js・2026-11-28 本人指示）: 部品が無い時は今の一覧のまま */
  function PLI() { var u = window.PayrollList; return u && typeof u.listHtml === 'function' ? u : null; }
  function plCtx(list) {
    return { ym: ym, list: list, frozen: frozen(), status: status(), dirty: dirty, run: bs.run, openSid: openSid, warnOnly: warnOnly && warnN(list) > 0, canExport: !!X(),
      payDate: payDate, period: period, periodText: periodText, at: at, itemBody: itemBody, sumHtml: sumHtml(list), warnFilterHtml: warnFilterHtml(list),
      profOf: profOf, prevOf: prevOf, wantPrev: prevLinesReq, prevLines: prevLinesState, wantTax: bonusTaxReq, taxBonus: bonusTaxState, wantSh: getsuhenReq, sh: getsuhenState, wantTk: santeiCardReq, tk: santeiCardState, slipOf: function (it) { var f = FS(); if (!f || typeof f.itemToYtd !== 'function' || typeof f.fromItem !== 'function') return null; return { data: f.itemToYtd(it), settle: f.fromItem(it).settle }; }, qtyText: qtyText, lineName: lineName, staffOf: function (sid) { return (bs.staff_info || {})[sid] || null; },
      officeName: function (code) { var d = window.KintaiCalc && window.KintaiCalc.OFFICE_DIV && window.KintaiCalc.OFFICE_DIV[code]; if (!d) return ''; try { return window.SUFacility ? (window.SUFacility.officeName(d) || d) : d; } catch (_) { return d; } } };
  }
  function runHtml() {
    var c = C(), pli = PLI(), h = '<div class="cd">' + (pli ? pli.headHtml(plCtx(items())) : '<h2>' + esc(periodText()) + '</h2>') + flowHtml() + '<div class="row">';
    h += bs.kintai.locked ? '<span class="tag ok">✓ 勤怠は締めてあります</span>' + esc(at(bs.kintai.locked_at)) : '<span class="tag ng">⚠ 勤怠が未締め</span><span class="help">勤怠管理で締めるまで、計算はできますが保存・確定はできません。</span><a class="btn" href="' + esc(kintaiHref()) + '">🕒 勤怠管理でこの月分を締める</a>';
    h += '</div><div class="row">状態: ' + statusText() + '</div>';
    if (bs.run && bs.run.stale && !frozen()) h += '<div class="band warn">⚠ 保存した後に勤怠・給与の設定が変わりました。「計算する」で計算し直してください。</div>';
    var kb0 = !frozen() && bs.kcheck && bs.kcheck.state !== 'checking' ? kintaiBlock() : null;
    if (kb0) h += '<div class="band ng" role="alert">⚠ ' + esc(kb0) + '</div>';
    if (!c) h += '<div class="band ng" role="alert">計算の部品を読み込めませんでした。ページを読み込み直してください。</div>';
    /* 都道府県が未設定の時は、今までどおり熊本県の料率・最低賃金で数える（計算の部品の既定）ことを知らせる。ほかの都道府県の事業所が黙って熊本の料率で数えないように（全体の見直し 2026-12-03・文は仮置き） */
    if (!frozen() && !cfg().prefecture) h += '<div class="band warn">⚠ 給与の設定で都道府県を選んでいません。いまは熊本県の社会保険料率・最低賃金で数えています。' + (isAdmin() ? '「設定」のタブで事業所の都道府県を選んでください。' : '管理者に「設定」のタブで都道府県を選んでもらってください。') + '</div>';
    if (YEU()) h += YEU().runBand(yeCtx());   /* 年末調整の精算を入れる（精算する月分だけ・2026-11-23） */
    if (dirty && calc && !(kinBand && kinBand.cls === 'ok')) h += '<div class="band warn">計算した結果はまだ保存していません。「下書き保存」を押すまで、ほかの人には見えません。</div>';
    h += '<div class="row">';
    if (!frozen()) {
      var na = nextAct(), pr = function (k) { return na === k ? 'btn pri' : 'btn'; };
      h += '<button type="button" class="' + pr('compute') + '" data-act="compute"' + (c ? '' : ' disabled') + '>計算する</button>';
      h += '<button type="button" class="' + pr('save') + '" data-act="save"' + (calc && dirty && bs.kintai.locked ? '' : ' disabled') + '>下書き保存</button>';
      h += '<button type="button" class="' + pr('confirm') + '" data-act="confirm"' + (status() === 'draft' && !dirty ? '' : ' disabled') + '>確定する</button>';
    } else {
      if (pli) h += '<button type="button" class="btn pl-pc" data-act="exp" data-k="journal"' + (X() ? '' : ' disabled') + '>会計連携（仕訳の CSV）</button>';
      if (isAdmin()) h += '<button type="button" class="btn ng" data-act="unconfirm">確定を取り消す（管理者）</button>';
    }
    h += '</div>' + (pli && items().length ? pli.afterHtml(plCtx(items())) : '') + '</div>';
    var list = items();
    if (!list.length) return h + '<div class="cd empty">' + (frozen() ? '確定した明細がありません。' : 'まだ計算していません。「計算する」を押してください。') + '</div>';
    if (pli) return h + pli.listHtml(plCtx(list));
    var wOnly = warnOnly && warnN(list) > 0;
    h += '<div class="cd">' + sumHtml(list) + warnFilterHtml(list) + '<div class="ihd" aria-hidden="true"><span>氏名</span><span>総支給</span><span>控除</span><span>差引</span><span>前月差</span><span>警告</span></div>';
    list.forEach(function (it) {
      if (wOnly && !arr(it.warnings).length) return;   /* 警告のある人だけ（2026-11-26） */
      var pv = prevOf(it.staff_id), diff = pv ? num(it.net) - pv.net : null, w = arr(it.warnings);
      h += '<details class="it" data-sid="' + esc(it.staff_id) + '"' + (openSid === it.staff_id ? ' open' : '') + '><summary><span class="nm">' + esc(it.name) + '</span>' +
        '<span class="num" aria-label="総支給" data-l="総支給">' + esc(yen(it.gross)) + '</span><span class="num" aria-label="控除" data-l="控除">' + esc(yen(it.deduct)) + '</span><span class="num" aria-label="差引" data-l="差引"><b>' + esc(yen(it.net)) + '</b></span>' +
        '<span class="num" aria-label="前月差" data-l="前月差">' + esc(diff == null ? '—' : (diff > 0 ? '+' : '') + yen(diff)) + '</span>' +
        (w.length ? '<span class="tag warn">⚠ 警告 ' + esc(w.length) + '</span>' : '<span class="tag ok">✓</span>') + '</summary>';
      if (openSid === it.staff_id) h += itemBody(it);
      h += '</details>';
    });
    return h + '</div>';
  }
  function itemBody(it) {
    var w = arr(it.warnings), a = arr(it.adjustments), h = '<div style="padding:8px 4px">';
    if (w.length) h += '<div class="band warn"><b>警告</b><ul>' + w.map(function (x) { return '<li>⚠ ' + esc(x.msg || x.code) + '</li>'; }).join('') + '</ul></div>';
    h += '<div class="split"><div class="tw">' + linesTable(bySec(it, 'pay'), '支給') + '</div><div class="tw">' + linesTable(bySec(it, 'deduct'), '控除') + '</div></div>';
    h += '<div class="tw">' + linesTable(bySec(it, 'att'), '勤怠の根拠') + '</div>';
    h += '<h3 style="font-size:16px">その月だけの調整</h3>';
    h += a.length ? '<ul>' + a.map(function (x, i) { return '<li>' + esc(adjText(x)) + '（理由: ' + esc(x.reason) + '）' + (frozen() ? '' : ' <button type="button" class="btn" data-act="adj-del" data-sid="' + esc(it.staff_id) + '" data-i="' + esc(i) + '">外す</button>') + '</li>'; }).join('') + '</ul>' : '<p class="help">ありません。</p>';
    if (!frozen()) h += '<button type="button" class="btn" data-act="adj" data-sid="' + esc(it.staff_id) + '">＋ その月だけの調整を足す</button>' + (obj((profOf(it.staff_id) || {}).data).pay_type !== 'board' ? ' <button type="button" class="btn" data-act="split" data-sid="' + esc(it.staff_id) + '">' + (a.some(function (x) { return x.kind === 'ot_split'; }) ? '残業の分け方を直す' : '残業の分け方を入れる') + '</button>' : '');
    return h + '</div>';
  }

  /* ── 給与明細 ── */
  function slipHtml(it, paper) {
    var p = profOf(it.staff_id), draft = !frozen();
    var att = bySec(it, 'att'), pay = bySec(it, 'pay'), ded = bySec(it, 'deduct');
    function tbl(list, cap, money) {
      return '<table><thead><tr><th colspan="2">' + esc(cap) + '</th></tr></thead><tbody>' + (list.length ? list.map(function (l) { return '<tr><td>' + esc(lineName(l)) + '</td><td class="num">' + esc(money ? yen(l.amount) : qtyText(l)) + '</td></tr>'; }).join('') : '<tr><td colspan="2">—</td></tr>') + '</tbody></table>';
    }
    var bank = bankText(it.bank_last4 != null ? it.bank_last4 : (p && p.bank_last4));
    return '<section class="slip"' + (paper ? '' : ' aria-label="給与明細の見本"') + '><div class="su-print-head-host"><h3>給与明細　' + esc(ymText(ym)) + (draft ? '<span class="sl-draft">下書き（確定前）</span>' : '') + '</h3>' +
      '<span class="su-print-head su-print-head-abs" data-su-print-head="name date"></span></div>' +
      '<p class="sl-meta">' + esc(corpName()) + '　期間 ' + esc(period() ? md(period().from) + '〜' + md(period().to) : '') + '　支給日 ' + esc(jdate(payDate())) + '</p>' +
      '<p class="sl-meta"><b style="font-size:1.2em">' + esc(it.name) + '</b> 様</p>' +
      '<div class="sl-grid"><div>' + tbl(att, '勤怠', false) + '</div><div>' + tbl(pay, '支給', true) + '</div><div>' + tbl(ded, '控除', true) + '</div><div><table class="sl-tot"><tbody>' +
      '<tr><td>総支給額</td><td class="num">' + esc(yen(it.gross)) + '</td></tr><tr><td>控除の合計</td><td class="num">' + esc(yen(it.deduct)) + '</td></tr><tr><td>差引支給額</td><td class="num">' + esc(yen(it.net)) + '</td></tr>' +
      '<tr><td>振込先</td><td>' + esc(bank || '（口座なし）') + '</td></tr></tbody></table></div></div></section>';
  }
  function slipTabHtml() {
    var list = items();
    if (!list.length) return '<div class="cd empty">この月分の明細はまだありません。「今月の給与」で計算してください。<p class="no-print"><button type="button" class="btn pri" data-tab="run">今月の給与を開く</button></p></div>';
    if (!slipSid || !list.some(function (it) { return it.staff_id === slipSid; })) slipSid = list[0].staff_id;
    var cur = list.filter(function (it) { return it.staff_id === slipSid; })[0];
    var h = (dirty && calc ? '<div class="band warn no-print" role="status">この明細は、まだ保存していない計算の数字です。「今月の給与」で下書き保存をしてから印刷・配布してください。</div>' : '') +   /* 反証レビュー 2026-11-26・文は仮置き */
      '<div class="cd"><h2>給与明細（' + esc(periodText()) + '）</h2>';
    if (!frozen()) h += '<div class="band warn">⚠ まだ確定していません。紙にも「下書き（確定前）」と出ます。</div>';
    h += '<div class="row"><label for="s-who">職員</label><select id="s-who">' + list.map(function (it) { return '<option value="' + esc(it.staff_id) + '"' + (it.staff_id === slipSid ? ' selected' : '') + '>' + esc(it.name) + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="btn" data-act="print-one">この人の明細を印刷</button><button type="button" class="btn pri" data-act="print-all">全員分を印刷（' + esc(list.length) + '枚）</button></div>' +
      '<p class="help">A4 縦・1人1枚。口座は下4桁だけを刷ります。印刷したことは記録に残ります。</p></div>';
    return h + slipHtml(cur, false);
  }
  function doPrint(list) {
    if (!list || !list.length) return;
    if (!window.SUPrint) { toast('印刷の部品を読み込めていません。ページを読み込み直してください。'); return; }
    var go = function () {
      printList = list;
      try { window.SUPrint.print('slips'); } catch (e) { note('明細の印刷', e); }
      if (!document.body.classList.contains('su-printing')) printList = null;
    };
    rpc('payroll_export_log', { p_ym: ym, p_kind: 'payslip' }).then(okOr).then(function () {
      if (!window.SUPrint.facGate) { go(); return; }
      window.SUPrint.facGate(go, function (msg) { toast(msg); });
    })['catch'](function (e) { fail(e, '印刷の記録'); });
  }
  function definePrint() {
    if (!window.SUPrint || definePrint.done) return;
    definePrint.done = true;
    window.SUPrint.define('slips', { label: '給与明細', paper: 'A4 portrait', margin: 12, root: '#p-print', allowUser: [],
      when: function () { return !!printList && view === 'app' && !masked; },
      pagesOf: function () { return printList ? printList.length : 1; },
      before: function () { put($('p-print'), (printList || []).map(function (it) { return slipHtml(it, true); }).join('')); },
      after: function () { put($('p-print'), ''); printList = null; } });
    /* 源泉徴収票（年末調整のタブ・A4 に2人分。紙の中身は PayrollWithholdingSlip.slipHtml） */
    window.SUPrint.define('ye-slips', { label: '源泉徴収票', paper: 'A4 portrait', margin: 10, root: '#p-print', allowUser: [],
      when: function () { return !!yePrint && view === 'app' && !masked; },
      pagesOf: function () { return yePrint ? yePrint.pages : 1; },
      before: function () { put($('p-print'), yePrint ? yePrint.html : ''); },
      after: function () { put($('p-print'), ''); yePrint = null; } });
    /* 帳票（freee と同じ形）: 賃金台帳・給与と賞与の明細一覧表（A4 横・ページは部品が分ける） */
    window.SUPrint.define('freee-forms', { label: '帳票（freee と同じ形）', paper: 'A4 landscape', margin: 5, root: '#p-print', allowUser: [],
      when: function () { return !!ffPrint && view === 'app' && !masked; },
      pagesOf: function () { return ffPrint ? ffPrint.pages : 1; },
      before: function () { put($('p-print'), ffPrint ? ffPrint.html : ''); },
      after: function () { put($('p-print'), ''); ffPrint = null; } });
    window.SUPrint.setActive(null);
  }

  function printYe(html, pages) {
    if (!html) return;
    if (!window.SUPrint) { toast('印刷の部品を読み込めていません。ページを読み込み直してください。'); return; }
    var go = function () {
      yePrint = { html: html, pages: Math.max(1, pages || 1) };
      try { window.SUPrint.print('ye-slips'); } catch (e) { note('源泉徴収票の印刷', e); }
      if (!document.body.classList.contains('su-printing')) yePrint = null;
    };
    if (!window.SUPrint.facGate) { go(); return; }
    window.SUPrint.facGate(go, function (msg) { toast(msg); });
  }

  /* ── 年末調整のタブ（payroll-yearend-ui.js）への受け渡し（2026-11-23）。ここは今ある関数を渡すだけで、計算・保存の流れは変えない ── */
  function YEU() { var u = window.PayrollYearEndUI; return u && typeof u.html === 'function' ? u : null; }
  function yeReset() { try { if (YEU()) YEU().reset(); } catch (e) { note('年末調整を捨てる', e); } }
  /* ── 過去の明細（freee）のタブ（payroll-freee-archive.js）への受け渡し（2026-12-19）。読むだけの写しで、月の給与の読み込み（bs）・計算・確定とは別 ── */
  function FZ() { var u = window.PayrollFreeeArchive; return u && typeof u.html === 'function' ? u : null; }
  function fzReset() { try { if (FZ()) FZ().reset(); } catch (e) { note('過去の明細を捨てる', e); } }
  /* ── 帳票（freee と同じ形）のタブ（payroll-freee-forms.js）への受け渡し（2026-12-25）。読むだけで、計算・保存・確定にはつながない ── */
  var ffPrint = null;
  function FF() { var u = window.PayrollFreeeForms; return u && typeof u.html === 'function' ? u : null; }
  function ffReset() { ffPrint = null; try { if (FF()) FF().reset(); } catch (e) { note('帳票を捨てる', e); } }
  function ffCtx() {
    if (bs) try { FF().seed(null, bs); } catch (e) { note('帳票の職員', e); }
    return { rpc: rpc, normBoot: normBoot, bonusNorm: bonusNorm, corp: corpName, download: download, fail: function (e, w) { if (e && e.code === '42501' || isAal(e)) fail(e, w); else note(w, e); },
      ym: function () { return ym; }, payDateOf: function (y) { var c = window.PayrollCalc; try { return c.payDate(y, cfg()) || y + '-27'; } catch (e) { note('支給日', e); return y + '-27'; } },
      officeName: function (code) { try { return code ? plCtx([]).officeName(code) || '' : ''; } catch (e) { return ''; } },
      paint: function () { if (tab === 'forms') paint(); }, live: function () { return view === 'app' && !masked && tab === 'forms'; }, print: printFf };
  }
  function printFf(html, pages) {
    if (!html) return;
    if (!window.SUPrint) { toast('印刷の部品を読み込めていません。ページを読み込み直してください。'); return; }
    ffPrint = { html: html, pages: Math.max(1, pages || 1) };
    try { window.SUPrint.print('freee-forms'); } catch (e) { note('帳票の印刷', e); }
    if (!document.body.classList.contains('su-printing')) ffPrint = null;
  }
  function fzCtx() {
    /* 部品の描き直しは、過去の明細のタブを開いている時だけ（送っている途中にほかのタブへ移っても、そのタブの欄を描き直して消さない） */
    return { rpc: rpc, esc: esc, yen: yen, paint: function () { if (tab === 'freee') paint(); }, toast: toast, note: note, fail: fail, isAcctAdmin: isAcctAdmin, fileSlot: fileSlot,
      live: function () { return view === 'app' && !masked && tab === 'freee'; } };
  }
  function yeCtx() {
    return { rpc: rpc, esc: esc, yen: yen, bs: bs, calc: calc, items: bs ? items() : [], whatIf: whatIf, ym: ym, paint: paint, toast: toast, openDlg: openDlg, closeDlg: closeDlg, isAdmin: isAdmin, note: note,
      parseCsv: parseCsv, decode: decode, put: put, fileSlot: fileSlot, say: say, ask: ask, fail: fail, noDb: noDb, download: download,
      frozen: !!bs && frozen(), runRev: bs && bs.run ? bs.run.rev : 0, payDate: bs ? payDate() : '', corpName: corpName(),
      adjOf: adjOf, setAdj: function (sid, list) { if (!frozen()) adjEdits[sid] = list; }, compute: doCompute, printSlips: printYe };
  }

  /* ── 定時決定のタブ（payroll-santei-ui.js）への受け渡し（2026-11-26）。今ある関数を渡すだけで、月の給与の計算・保存の流れは変えない ── */
  function STU() { var u = window.PayrollSanteiUI; return u && typeof u.html === 'function' ? u : null; }
  function stReset() { try { if (STU()) STU().reset(); } catch (e) { note('定時決定を捨てる', e); } }
  function stCtx() {
    return { rpc: rpc, esc: esc, yen: yen, bs: bs, ym: ym, paint: paint, toast: toast, openDlg: openDlg, closeDlg: closeDlg, isAdmin: isAdmin, note: note,
      say: say, ask: ask, fail: fail, noDb: noDb, download: download, reloadMain: function () { if (!isDirty()) load(false); } };
  }

  /* ── 振込と書き出し ── */
  function bankOf(it) { var p = profOf(it.staff_id), b = it.bank_last4 != null ? it.bank_last4 : (p && p.bank_last4); return arr(b); }
  function hasBank(it) { return bankOf(it).length > 0; }
  /* 振込の件数は全銀のデータの件数（口座を分けた人は口座ごとに1件）。要約の amount_or_rest に書き出しと同じ分け方（PayrollExport.splitAccounts）を当てる */
  function transferParts(it) {
    var x = X(), b = bankOf(it);
    if (!b.length || !(num(it.net) > 0)) return 0;
    try { return x && typeof x.splitAccounts === 'function' ? x.splitAccounts(num(it.net), b).parts.length : 1; } catch (e) { note('振込の件数', e); return 1; }
  }
  var zcheck0 = { count: 0, total: 0 };
  /* 画面の振込する分（差引が0より大きく口座がある人の差引の和と、口座ごとの件数） */
  function transferWant() { var w = { total: 0, parts: 0 }; items().forEach(function (it) { var n = transferParts(it); if (n > 0) { w.total += num(it.net); w.parts += n; } }); return w; }
  function exportHtml() {
    var list = items(), x = X(), h = '<div class="cd"><h2>振込と書き出し（' + esc(periodText()) + '）</h2>';
    if (!frozen()) return h + '<div class="band warn">確定した月だけ書き出せます。「今月の給与」で確定してから開いてください。</div></div>';
    if (!x) h += '<div class="band ng" role="alert">書き出しの部品を読み込めませんでした。ページを読み込み直してください。</div>';
    var t = totals(list), tr = 0, trn = 0, trp = 0, cash = [];
    list.forEach(function (it) { var n = transferParts(it); if (n > 0) { tr += num(it.net); trn++; trp += n; } else cash.push(it); });
    h += '<h3 style="font-size:16px">総額の照合</h3><div class="tw"><table><tbody>' +
      '<tr><th>差引の合計（' + esc(t.n) + '人）</th><td class="num">' + esc(yen(t.net)) + ' 円</td></tr>' +
      '<tr><th>振込する分（口座あり・差引が0より大きい ' + esc(trn) + '人・振込 ' + esc(trp) + '件）</th><td class="num">' + esc(yen(tr)) + ' 円</td></tr>' +
      '<tr><th>振込しない分（口座なし・差引0以下 ' + esc(cash.length) + '人）</th><td class="num">' + esc(yen(t.net - tr)) + ' 円' + (cash.length ? '<br><span class="help">' + esc(cash.map(function (c) { return c.name; }).join('、')) + '</span>' : '') + '</td></tr>';
    if (zcheck && zcheck.ym === ym) h += '<tr><th>全銀ファイルの合計（' + esc(zcheck.count) + '件）</th><td class="num">' + esc(yen(zcheck.total)) + ' 円 ' + (zcheck.total === tr && zcheck.count === trp ? '<span class="tag ok">✓ 振込する分と一致</span>' : '<span class="tag ng">⚠ 振込する分と合いません。ファイルを使わず管理者に知らせてください</span>') + '</td></tr>';
    h += '</tbody></table></div>';
    h += '<h3 style="font-size:16px">書き出す</h3><div class="row">';
    if (zenginOn()) h += '<button type="button" class="btn pri" data-act="exp" data-k="zengin"' + (x ? '' : ' disabled') + '>振込データ（全銀形式）</button>';
    if (YEU()) h += YEU().exportBadge(yeCtx());   /* この月分を freee と比べて差があった時の印（止めない・2026-11-23） */
    h += '<button type="button" class="btn" data-act="exp" data-k="journal"' + (x ? '' : ' disabled') + '>仕訳の CSV</button>' +
      '<button type="button" class="btn" data-act="exp" data-k="ledger"' + (x ? '' : ' disabled') + '>賃金台帳の CSV</button>' +
      '<button type="button" class="btn" data-act="exp" data-k="list"' + (x ? '' : ' disabled') + '>明細一覧の CSV</button></div>';
    if (!zenginOn()) h += '<p class="help">振込データ（全銀形式）は、管理者が「設定」の「振込データ（全銀形式）の書き出しを使う」に印を入れるまで出しません。</p>';
    h += '<div class="band warn"><b>書き出したファイルの扱い</b><ul><li>ファイルはこのパソコンの「ダウンロード」フォルダに入ります。氏名と金額（振込データは口座の番号も）が入っています。</li>' +
      '<li>銀行・会計ソフトに取り込んだら、Finder の「ダウンロード」でそのファイルを選び、ごみ箱へ入れて「ごみ箱を空にする」まで行ってください。</li>' +
      '<li>メール・チャット・共有のフォルダには入れないでください。書き出したことは記録に残ります。</li></ul></div></div>';
    return h;
  }
  var EXP = { zengin: '振込データ', journal: '仕訳の CSV', ledger: '賃金台帳の CSV', list: '明細一覧の CSV' };
  /* 記録（payroll_export_log）の種類の名前は統合 0102 の決まり（zengin・journal・ledger・payslip・csv） */
  var EXP_LOG = { zengin: 'zengin', journal: 'journal', ledger: 'ledger', list: 'csv' };
  function download(res) {
    var blob = res.bytes ? new Blob([res.bytes], { type: 'text/plain' }) : new Blob(['﻿' + String(res.text || '')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a'), u = URL.createObjectURL(blob);
    a.href = u; a.download = String(res.name || 'payroll.csv').replace(/[^\w.-]/g, '_');
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(u); }, 1500);
  }
  /* 書き出しの知らせの1行（どの職員か＝明細の表示名を添える・2026-11-21） */
  var EXP_WHERE = { name: '口座の名義', bank_name: '銀行名', branch_name: '支店名', number: '口座番号', bank_code: '銀行コード', branch_code: '支店コード', type: '預金種目' };
  function expMsg(e) {
    if (!e || !e.msg) return '';
    var f = /^record\d+\.(\w+)$/.exec(String(e.where || '')), w = f && EXP_WHERE[f[1]] ? EXP_WHERE[f[1]] + '：' : '';
    return (e.who ? e.who + ' さん：' : '') + w + e.msg;
  }
  function exportGo(kind, btn) {
    var x = X();
    if (busy || !frozen() || !x || !EXP[kind] || typeof x[kind] !== 'function') return;
    if (kind === 'zengin' && !zenginOn()) return;
    /* 書き出しの設定: 振込元（bank_from）・全銀の種別と文字コード（zengin）・仕訳の科目（journal）は今の設定（賃金の中身ではないため）。
       明細の金額・期間・支給日・事業者名は確定の写しのまま（period()・payDate()・paperCfg()） */
    var base = { ym: ym, period: period(), payDate: payDate(), settings: Object.assign({}, cfg(), { company_name: paperCfg().company_name }), items: items(), profiles: bs.profiles };
    /* 振込元の設定の不備は、口座の全桁を受け取る前（月が書き出し済みになる前）に止める */
    if (kind === 'zengin') {
      var pre = x.zengin(Object.assign({}, base, { rows: [] }));
      if (!pre || pre.ok === false) {
        var w0 = arr(pre && pre.errors).slice(0, 5).map(function (e) { return (e && e.msg) || ''; }).filter(Boolean);
        say('振込元の設定に足りない所があるので、振込データを作りません。' + (w0.length ? '\n' + w0.join('\n') : '') + '\n管理者が「設定」の振込元を直してください。');
        return;
      }
    }
    /* 書き出し済みの月の振込データをもう一度作る時は、二重に振り込まないよう確かめ、確かめたことを記録してから受け取る（統合 0118・文は仮置き 2026-11-21） */
    /* 前に書き出した月（確定を取り消して確定し直した月も・exported_at が残る）は確かめる（反証レビュー 2026-11-21） */
    var again = kind === 'zengin' && (status() === 'exported' || !!(bs.run && bs.run.exported_at));
    if (again) busy = true;   /* 確かめの窓の間に2回押されない */
    (again ? ask('この月の振込データは ' + at(bs.run && bs.run.exported_at) + ' にもう書き出しています。\n銀行へもう渡していれば、もう一度渡すと二重に振り込まれます。\n前のファイルを作れなかった・なくした時だけ、もう一度作ってください。\nもう一度書き出しますか？') : Promise.resolve(true)).then(function (go) {
    busy = false;
    if (!go) return;
    var done = hold(btn, '作っています…');
    rpc('payroll_export_log', { p_ym: ym, p_kind: again ? 'zengin_again' : EXP_LOG[kind] }).then(okOr).then(function () {
      if (kind !== 'zengin') return x[kind](base);
      return rpc('payroll_bank_export', { p_ym: ym }).then(function (r) {
        /* 確定の後に口座が直された（stale）は、計算し直しの stale と別の知らせにする */
        if (r && r.ok === false && r.error === 'stale') { var e = new Error('bankstale'); e.payroll = 'bankstale'; throw e; }
        if (r && r.ok === false && r.error === 'zengin_off') { var e2 = new Error('zengin_off'); e2.payroll = 'zengin_off'; throw e2; }
        /* 画面が古い（別のタブ・別の人が先に書き出した・前の応答が届かなかった）: 読み直して、次に押すと確かめの窓が出るようにする（反証レビュー 2026-11-21） */
        if (r && r.ok === false && r.error === 'exported') { done(); say(NG.exported); return load(true).then(function () { return null; }); }
        return okOr(r);
      }).then(function (r) {
        if (!r) return null;   /* exported で断って読み直した（知らせは出した） */
        var res = x.zengin(Object.assign({}, base, { rows: arr(r.rows) }));
        r.rows = null; r = null;
        zcheck = res.ok ? { ym: ym, count: num(res.count), total: num(res.total) } : null;
        zcheck0 = { count: num(res.count), total: num(res.total) };
        return res;
      });
    }).then(function (res) {
      done();
      if (!res) return;
      var ws = arr(res.warnings).map(expMsg).filter(Boolean);   /* 書き出しの知らせ（下で出す） */
      if (res.ok !== false && kind === 'zengin') {
        var want = transferWant();
        if (num(res.total) !== want.total || num(res.count) !== want.parts) {
          res = null; zcheck = null;
          say('振込データの合計（' + yen(zcheck0.total) + '円・' + zcheck0.count + '件）が、画面の振込する分（' + yen(want.total) + '円・' + want.parts + '件）と合いません。ファイルは作っていません。管理者に知らせてください。');
          return load(true);
        }
      }
      if (res.ok === false) {
        var why = arr(res.errors).slice(0, 5).map(expMsg).filter(Boolean);
        res = null;
        say(EXP[kind] + 'を作れませんでした（ファイルは作っていません）。' + (why.length ? '\n' + why.join('\n') : '') + '\n設定（振込元・仕訳の科目）と口座を確かめてください。');
        return load(true);
      }
      download(res); res = null;
      toast(EXP[kind] + 'を書き出しました。使い終わったら消してください。');
      /* 書き出しの知らせ（名義などを桁で切った所）。ファイルは作ったので、確かめてもらう所だけを出す（2026-11-21） */
      if (ws.length) say(EXP[kind] + 'を書き出しました。次の所を確かめてください（' + ws.length + ' 件）。\n' + ws.slice(0, 10).join('\n') + (ws.length > 10 ? '\nほか ' + (ws.length - 10) + ' 件' : ''));
      return load(true);
    })['catch'](function (e) { done(); fail(e, '書き出し'); });
    });
  }

  /* ── 賞与（2026-11-23 足した・賞与の計算 v1 §4・統合 0121・文言と位置は仮置き）──
     ・回の一覧 →「新しい賞与」→ 回を開く: 1人ずつの賞与額・前月の給与・計算の結果・警告 → 下書き保存 → 確定 → 明細の印刷・振込データ（全銀 種別12）・賞与支払届に写す値の CSV
     ・月の給与の状態（bs・calc・ym）とは別に持ち、月の給与の関数（items・frozen・payDate・slipHtml・fail の stale）は呼ばない
     ・計算は PayrollCalc.computeBonus。保存は 0121 の payroll_bonus_item_err が許す鍵だけに写す（bonusToSave）
     ・前月の給与は DB の自社の確定した明細（bootstrap の prev）＞ 年末調整の記録（payroll_ytd_get・無い DB では黙って飛ばす）＞ 手入力。
       DB の確定は「自社の明細の P が無いのに prev_manual が無い」を自分で止めるので、記録から取った P も prev_manual に入れて送る
     ・関数の無い DB（0121 の前）では「賞与はまだ使えません（データベースの準備中）」と出して何もしない
     ・端末に残すのはタブ（payroll_tab の 'bonus'）だけ。金額・氏名は残さない */
  var bb = null, bErr = null, bNoDb = false, bSel = null, bIn = {}, bCfgIn = null, bCalc = null, bDirty = false, bCfgDirty = false, bGen = 0, bLoading = false;
  var bYtd = null, bNotice = null, bPrint = null, bSlipSid = null, bCfgOpen = false;
  /* freee と比べた結果（bCmp）と、確定した明細を年末調整の累計へ入れた結果（bYtdPut）。どちらも画面のメモリの中だけ（端末にもファイルにも残さない・2026-11-23） */
  var bCmp = null, bYtdPut = null, bYtdPending = null, BONUS_CMP_MAX = 2 * 1024 * 1024;   /* bYtdPending: 確定の直後に累計へ入れている回（その間は開いた時の確かめをしない） */
  /* 年末調整の記録の答え（届いた・失敗・無い）が決まるまで「下書き保存」「確定」を押させない（記録が届く前に保存すると、その人が前月の給与なしで数えられるため） */
  var bYtdWait = false, BONUS_YTD_MS = 10000;   /* 記録の答えを待つのは10秒まで（過ぎたら読めなかった扱いで解く・仮置き） */
  var bCfgBase = null, bCfgConflict = false;   /* 回の設定の欄を作った時の DB の値（読み直しで、ほかの人の変更と人の直しがぶつかったかを見る） */
  /* 関数の無い DB: PostgREST の「関数が見つからない」（PGRST202）・Postgres の 42883、表の無い DB（42P01・PGRST205） */
  function bonusNoDb(e) { var c = e && e.code; return c === '42883' || c === 'PGRST202' || c === '42P01' || c === 'PGRST205'; }
  var BNG = {
    stale: '計算した後に給与の設定・手当・前月の給与・ほかの賞与の回のどれかが変わりました。読み直したので「計算する」で計算し直し、下書き保存からやり直してください。',
    conflict: '別の人が先に保存しました。読み直してから、もう一度行ってください。',
    confirmed: 'この賞与はもう確定しています。直す時は、管理者が確定を取り消してください。',
    notconfirmed: 'この賞与はまだ確定していません。確定してから書き出してください。',
    norun: 'この賞与の回が見つかりません。読み直してください。',
    badshape: '送った値の形が違いました。読み直してください。',
    baddate: '支給日の形が違います。',
    badsum: '保存した明細の合計が合いません。「計算する」で計算し直して、下書き保存からやり直してください。',
    empty: '明細がありません。賞与額を入れて計算し、下書き保存してから確定してください。',
    toobig: '送る量が大きすぎます。',
    noprofile: '給与の設定が無い職員が入っています。「職員の給与設定」で設定してから、計算し直してください。',
    nostaff: 'シフトの職員に見つからない人です。読み直してください。',
    full: '同じ支給日の賞与の回は9回までです。',
    order: '同じ年度に、この回より後の支給日の賞与がもう確定しています。先に後の回の確定を取り消してください。',
    cfgconflict: '回の設定がほかの人に変えられました。読み直してください（入れかけの回の設定は捨てます）。',
    blockwarn: '確定できない警告（前月の給与・率表・税額表・雇用保険の率・給与の設定）が残っているので、確定できません。直してから計算し直してください。',
    reason: '理由を書いてください。',
    exported: 'この賞与の振込データはもう書き出していました。読み直したので、もう一度作る時は「振込データ」をもう一度押し、出てくる確かめの窓で「OK」を押してください（確かめてから10分以内）。',
    notexported: 'この賞与の振込データはまだ書き出していません。読み直してください。',
    zengin_off: '振込データ（全銀形式）の書き出しは、管理者が「設定」で使うようにするまで使えません。',
    bankstale: '確定した後に振込先の口座が直されました。振込データは作りません。管理者が確定を取り消して、確かめ直してから確定し直してください。'
  };
  var BONUS_STATUS = { draft: '下書き', confirmed: '確定済み', exported: '確定済み・書き出し済み' };
  function bonusMsg(e) { return e && e.payroll ? (BNG[e.payroll] || 'うまくいきませんでした（' + e.payroll + '）。') : friendly(e); }
  /* 賞与の断りは先にここで受け、権限（42501）と二段階のログインだけを月の給与と同じ fail に渡す（fail の stale は月の給与を読み直すため渡さない） */
  function bonusFail(e, where) {
    if (e && e.payroll === 'stale') { bNotice = { cls: 'warn', text: BNG.stale }; return bonusLoad(true); }
    if (e && e.code === '42501') return fail(e, where);
    if (isAal(e)) return fail(e, where);
    if (bonusNoDb(e)) { bNoDb = true; bb = null; paint(); return null; }
    if (!(e && e.payroll)) note(where, e);
    say(bonusMsg(e));
    return null;
  }
  function bonusDirty() { return bDirty || bCfgDirty; }
  function bonusClear() { bb = null; bCalc = null; bIn = {}; bCfgIn = null; bDirty = false; bCfgDirty = false; bPrint = null; bYtd = null; bNotice = null; bSlipSid = null; bYtdWait = false; bCfgBase = null; bCfgConflict = false; bBulk = { mode: 'flat', v: '', over: false }; bCmp = null; bYtdPut = null; bYtdPending = null; }
  /* 受け取った形を確かめる（壊れた値で画面を止めない）。形は統合 0121 の payroll_bonus_bootstrap */
  function bonusNorm(r) {
    r = obj(r);
    var st = obj(r.settings), run = r.run && typeof r.run === 'object' ? r.run : null, pv = obj(r.prev), ctx = obj(r.ctx);
    var nmap = {}, act = [], inact = []; arr(r.staff).forEach(function (x) { if (x && typeof x.staff_id === 'string') { nmap[x.staff_id] = String(x.name || ''); if (x.active !== false) act.push(x.staff_id); else inact.push(x.staff_id); } });
    var idOk = function (v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}#[1-9]$/.test(v); };
    var numMap = function (m) { var o = {}; m = obj(m); Object.keys(m).forEach(function (k) { var n = Number(m[k]); if (isFinite(n)) o[k] = n; }); return o; };
    var pitems = {}; obj(pv.items) && Object.keys(obj(pv.items)).forEach(function (k) { var x = obj(pv.items[k]); pitems[k] = { gross: typeof x.gross === 'number' ? x.gross : null, P: typeof x.P === 'number' && isFinite(x.P) ? x.P : null }; });
    var out = {
      runs: arr(r.runs).filter(function (x) { return x && idOk(x.bonus_id); }).map(function (x) {
        return { bonus_id: x.bonus_id, pay_date: isDate(x.pay_date) ? x.pay_date : x.bonus_id.slice(0, 10), title: String(x.title || ''), status: BONUS_STATUS[x.status] ? x.status : 'draft',
          rev: num(x.rev), count: num(x.count), gross: num(x.gross), stale: x.stale === true };
      }),
      settings: { config: obj(st.config), rev: num(st.rev) },
      allowances: arr(r.allowances).filter(function (a) { return a && typeof a.code === 'string'; }).map(function (a) { return Object.assign({}, obj(a.def), { code: a.code, rev: num(a.rev) }); }),
      names: nmap, active: act, inactive: inact,
      run: run && idOk(run.bonus_id) ? { bonus_id: run.bonus_id, pay_date: isDate(run.pay_date) ? run.pay_date : run.bonus_id.slice(0, 10), title: String(run.title || ''),
        status: BONUS_STATUS[run.status] ? run.status : 'draft', rev: num(run.rev), config: obj(run.config), totals: obj(run.totals), stale: run.stale === true,
        saved_at: run.saved_at || null, confirmed_at: run.confirmed_at || null, exported_at: run.exported_at || null } : null,
      profiles: arr(r.profiles).filter(function (p) { return p && typeof p.staff_id === 'string'; }).map(function (p) {
        return { staff_id: p.staff_id, name: String(p.name || nmap[p.staff_id] || ''), rev: num(p.rev), data: obj(p.data), bank_last4: arr(p.bank_last4).filter(function (b) { return b && typeof b === 'object'; }) };
      }),
      items: arr(r.items).filter(function (x) { return x && typeof x.staff_id === 'string' && x.item && typeof x.item === 'object'; }).map(function (x) {
        var it = Object.assign({}, x.item), fr = obj(x.frozen);
        it.staff_id = x.staff_id; it.name = String(x.name || nmap[x.staff_id] || ''); it.lines = arr(it.lines); it.warns = arr(it.warns);
        it.std = obj(it.std); it.ins = obj(it.ins);
        it.prev_manual = x.prev_manual && typeof x.prev_manual === 'object' ? x.prev_manual : null;
        ['gross', 'deduct', 'net', 'social', 'tax'].forEach(function (k) { if (x[k] != null) it[k] = num(x[k]); });
        if (Array.isArray(fr.bank_last4)) it.bank_last4 = fr.bank_last4.filter(function (b) { return b && typeof b === 'object'; });
        if (fr.company_name) it.company_name = String(fr.company_name);
        return it;
      }),
      prev: { state: pv.state === 'ok' || pv.state === 'draft' ? pv.state : 'none', ym: isYm(pv.ym) ? pv.ym : null, items: pitems },
      ctx: { fy_std: numMap(ctx.fy_std), month_std: numMap(ctx.month_std), count_12m: numMap(ctx.count_12m) },
      fingerprint: typeof r.fingerprint === 'string' ? r.fingerprint : null
    };
    /* 確定を取り消した下書きにも DB は確定の時の写し（口座の下4桁・事業者名）を返す（0121 は写しを消さない）。下書きの間は今の値を使う */
    if (!out.run || (out.run.status !== 'confirmed' && out.run.status !== 'exported')) out.items.forEach(function (it) { delete it.bank_last4; delete it.company_name; });
    return out;
  }
  /* 年末調整の記録（payroll_ytd_get・統合 0122 の設計 ROOT-yearend.md A の形・実物はまだ無い＝形は防御的に確かめる）から、
     前月の給与の P・この年度に他所で払った標準賞与額・過去12か月の他所の回の数を人ごとに作る（純関数）
       P: 支給日の前の暦月に払った kind 'salary' の行（いちばん遅い1行）の taxable −（si_health＋si_care＋si_support＋si_pension＋si_emp＋si_other）。
          taxable が数でない行は使わない（0 として「前月なし」に落とさない）。社保の鍵が無ければ 0（設計の「無い鍵は 0 扱い」）
       fy: 同じ年度（4/1〜）で支給日より前の kind 'bonus'・source が app でない行の gross の千円未満切り捨ての和
       cnt: 支給日の12か月前の日より後〜支給日より前の、kind 'bonus'・source が app でない・gross が1円以上の行の数（仮置き） */
  function bonusYtd(rows, payDate) {
    var out = { P: {}, fy: {}, cnt: {} };
    if (!isDate(payDate)) return out;
    var pm = shiftYm(payDate.slice(0, 7), -1), y = +payDate.slice(0, 4), m = +payDate.slice(5, 7);
    var fyFrom = (m >= 4 ? y : y - 1) + '-04-01', from12 = (y - 1) + payDate.slice(4);
    var latest = {};
    var yen0 = function (v) { return typeof v === 'number' && isFinite(v) ? v : (v == null ? 0 : NaN); };
    arr(rows).forEach(function (r) {
      if (!r || typeof r.staff_id !== 'string' || !isDate(r.pay_date)) return;
      var d = obj(r.data), sid = r.staff_id;
      if (r.kind === 'salary' && r.pay_date.slice(0, 7) === pm) {
        if (typeof d.taxable !== 'number' || !isFinite(d.taxable)) return;
        var si = ['si_health', 'si_care', 'si_support', 'si_pension', 'si_emp', 'si_other'].reduce(function (a, k) { return a + yen0(d[k]); }, 0);
        if (!isFinite(si)) return;
        if (!latest[sid] || r.pay_date > latest[sid]) { latest[sid] = r.pay_date; out.P[sid] = Math.floor(d.taxable - si); }
      } else if (r.kind === 'bonus' && r.source !== 'app' && typeof d.gross === 'number' && isFinite(d.gross) && r.pay_date < payDate) {
        if (r.pay_date >= fyFrom) out.fy[sid] = (out.fy[sid] || 0) + Math.max(0, Math.floor(d.gross / 1000) * 1000);
        if (r.pay_date > from12 && d.gross > 0) out.cnt[sid] = (out.cnt[sid] || 0) + 1;
      }
    });
    return out;
  }
  /* 前月の給与の決め方（設計 §2-8・追記）: 自社の確定した明細（db）＞ 年末調整の記録（ytd）＞ 手入力（manual・「前月なし」は none）。純関数。
     返す: { kind（computeBonus の prev.kind）, P, manualP, send（保存する prev_manual・無ければ null）, prev_kind（保存する item の prev_kind・0121 の集合）, src, dbBlock（DB が確定で止める印） }
     manual: { none:true, source } か { P:数, source } か null（入っていない・形が違う） */
  function bonusPrevOf(prev, sid, manual, ytdP) {
    prev = obj(prev);
    var m = manual && typeof manual === 'object' ? manual : null, mP = m && !m.none && typeof m.P === 'number' && isFinite(m.P) ? Math.floor(m.P) : null;
    var src = m && m.source ? String(m.source).slice(0, 20) : null;
    var mSend = m ? (m.none ? { P: null, none: true, source: src } : (mP !== null ? { P: mP, none: false, source: src } : null)) : null;
    if (prev.state === 'draft') return { kind: 'unconfirmed', P: null, manualP: mP, send: mSend, prev_kind: 'unconfirmed', src: 'unconfirmed', dbBlock: 'prev_unconfirmed' };
    var di = prev.state === 'ok' ? obj(obj(prev.items)[sid]) : {};
    if (typeof di.P === 'number' && isFinite(di.P)) return { kind: 'db', P: di.P, manualP: mP, send: mSend, prev_kind: 'ok', src: 'db', dbBlock: null };
    if (typeof ytdP === 'number' && isFinite(ytdP)) return { kind: 'ytd', P: ytdP, manualP: mP, send: { P: Math.floor(ytdP), none: false, source: 'ytd' }, prev_kind: 'manual', src: 'ytd', dbBlock: null };
    if (m && m.none) return { kind: 'none', P: null, manualP: null, send: mSend, prev_kind: 'none', src: 'manual', dbBlock: null };
    if (mP !== null) return { kind: 'manual', P: mP, manualP: mP, send: mSend, prev_kind: 'manual', src: 'manual', dbBlock: null };
    return { kind: 'missing', P: null, manualP: null, send: null, prev_kind: null, src: 'missing', dbBlock: 'prev_missing' };
  }
  /* 保存する形（統合 0121 の payroll_bonus_item_err）: {staff_id, item, prev_manual}。computeBonus の出力をそのまま送らず、許された鍵だけを写す。
     T → tax_base、std は health・pension だけ（raw は落とす）、warns は code・msg だけ（stop は落とす） */
  var BONUS_LINE_KEYS = ['sec', 'code', 'name', 'amount', 'basis'];
  function bonusToSave(out, sid, pv) {
    out = obj(out); pv = obj(pv);
    var yenI = function (v) { var n = Number(v); return isFinite(n) ? Math.round(n) : 0; };
    var ins = obj(out.ins), std = obj(out.std), er = {};
    Object.keys(obj(out.employer)).forEach(function (k) { if (/^[A-Za-z_]{1,30}$/.test(k)) { var n = Number(out.employer[k]); er[k] = isFinite(n) ? n : null; } });
    var item = {
      gross: yenI(out.gross), deduct: yenI(out.deduct), net: yenI(out.net), social: yenI(out.social), tax: yenI(out.tax),
      lines: arr(out.lines).slice(0, 300).map(function (l) {
        var o = {}; BONUS_LINE_KEYS.forEach(function (k) { if (l && l[k] !== undefined) o[k] = l[k]; });
        o.code = String(o.code == null ? '' : o.code).slice(0, 48); o.name = String(o.name == null ? '' : o.name).slice(0, 60); o.basis = String(o.basis == null ? '' : o.basis).slice(0, 300);
        if (o.sec === 'pay' || o.sec === 'deduct') o.amount = yenI(o.amount);
        return o;
      }),
      std: { health: yenI(std.health), pension: yenI(std.pension) },
      ins: { health: yenI(ins.health), care: yenI(ins.care), support: yenI(ins.support), pension: yenI(ins.pension), emp: yenI(ins.emp) },
      warns: arr(out.warns).slice(0, 100).map(function (w) { return { code: String((w && w.code) || 'warn').slice(0, 40), msg: String((w && w.msg) || '').slice(0, 300) }; }),
      ver: String(out.ver || 'unknown').slice(0, 40),
      taxable: out.taxable == null ? null : yenI(out.taxable),
      tax_base: out.T == null ? null : yenI(out.T),
      P: typeof out.P === 'number' && isFinite(out.P) ? Math.round(out.P) : null,
      employer: er,
      taxMethod: out.taxMethod === 'rate' || out.taxMethod === 'monthly_none' || out.taxMethod === 'monthly_10x' ? out.taxMethod : null,
      rate: typeof out.rate === 'number' && isFinite(out.rate) && out.rate >= 0 && out.rate <= 100 ? out.rate : null,
      prev_kind: ['none', 'ok', 'unconfirmed', 'manual'].indexOf(pv.prev_kind) >= 0 ? pv.prev_kind : null
    };
    return { staff_id: sid, item: item, prev_manual: pv.send && typeof pv.send === 'object' ? pv.send : null };
  }
  /* 確定できない警告（画面の止め）: 明細の警告のうち computeBonus の止め（BONUS_BLOCK）と、DB が確定で自分で確かめる前月の給与の止め（源泉の区分に依らない）。
     読み直した明細には stop の印が無いので、code で引き直す。返すのは「氏名：文」の一覧（純関数） */
  var BONUS_DB_MSG = { prev_missing: '前月の給与（社会保険料等を引いた後）が入っていません（無い時は「前月の給与なし」を選んでください）', prev_unconfirmed: '前月の給与がまだ確定していません' };
  /* 賞与額が空の人（代表者の答え 2026-11-23「定額であっても全員に払う前提・誰も外さない」）: その回の対象（支給日に給与の設定がある職員）のうち明細が無い人。
     いれば確定させない（払わない人は 0 を入れて明細にする）。返すのは知らせの文の一覧（0件か1件・純関数） */
  function bonusBlankMsg(profiles, items) {
    var have = {}; arr(items).forEach(function (it) { if (it && it.staff_id) have[it.staff_id] = 1; });
    var nm = arr(profiles).filter(function (p) { return p && p.staff_id && !have[p.staff_id]; }).map(function (p) { return p.name || p.staff_id; });
    return nm.length ? ['賞与額が空の人がいます（' + nm.length + '人）：' + nm.join('、') + '。払わない人は 0 を入れてください'] : [];
  }
  /* 空の止めの対象（反証レビュー 2026-11-23）: 回の一覧の人のうち、職員の一覧で在籍でない人（active が false）と、給与の設定の退職日が支給日より前の人は外す。
     外した人も一覧には出し、額を入れれば計算する（求めないだけ）。給与の側の仮の ID（p:）で職員の一覧にいない人は在籍として数える（純関数） */
  function bonusBlankTargets(b) {
    b = obj(b); var pd = b.run && b.run.pay_date, off = {};
    arr(b.inactive).forEach(function (sid) { off[sid] = 1; });
    return arr(b.profiles).filter(function (p) { var rd = obj(p && p.data).retire_date; return p && !off[p.staff_id] && !(isDate(rd) && isDate(pd) && rd < pd); });
  }
  /* 職員の一覧にいて在籍なのに、支給日に給与の設定が無い人（賞与の一覧に出ない）。知らせだけ（仮置き・純関数） */
  function bonusNoProfile(b) {
    b = obj(b); var have = {}; arr(b.profiles).forEach(function (p) { if (p && p.staff_id) have[p.staff_id] = 1; });
    return arr(b.active).filter(function (sid) { return !have[sid]; }).map(function (sid) { return obj(b.names)[sid] || sid; });
  }
  function bonusBlocks(list, prev, block) {
    var B = block || (window.PayrollCalc && window.PayrollCalc.BONUS_BLOCK) || {}, out = [];
    arr(list).forEach(function (it) {
      var seen = {};
      arr(it.warns).forEach(function (w) { if (w && B[w.code] && !seen[w.code]) { seen[w.code] = 1; out.push((it.name || it.staff_id) + '：' + (w.msg || w.code)); } });
      var dbHasP = obj(prev).state === 'ok' && typeof obj(obj(obj(prev).items)[it.staff_id]).P === 'number';
      var code = obj(prev).state === 'draft' ? 'prev_unconfirmed' : (!dbHasP && !(it.prev_manual && typeof it.prev_manual === 'object') ? 'prev_missing' : null);
      if (code && !seen[code]) out.push((it.name || it.staff_id) + '：' + BONUS_DB_MSG[code]);
    });
    return out;
  }
  function bonusProf(sid) { var ps = bb ? bb.profiles : []; for (var i = 0; i < ps.length; i++) if (ps[i].staff_id === sid) return ps[i]; return null; }
  function bonusFrozen() { var s = bb && bb.run && bb.run.status; return s === 'confirmed' || s === 'exported'; }
  function bonusItems() { if (bonusFrozen()) return bb.items; if (bCalc) return bCalc.items; return bb ? bb.items : []; }
  function bonusCfgOf() { return (bb && bb.settings && bb.settings.config) || {}; }
  function bonusYtdP(sid) { return bYtd && bb && bb.run && bYtd.pay_date === bb.run.pay_date && Object.prototype.hasOwnProperty.call(bYtd.v.P, sid) ? bYtd.v.P[sid] : null; }
  /* 入力（メモリだけ）: bIn[sid] = { amt: 文字, pm: ''|'P'|'none', pP: 文字, psrc: 'freee'|'paper'|'other' }。保存した明細から初めの値を作る */
  function bonusInitIn() {
    bIn = {};
    arr(bb && bb.items).forEach(function (it) {
      var a = arr(it.lines).filter(function (l) { return l && l.sec === 'pay'; }).reduce(function (s, l) { return s + num(l.amount); }, 0);
      var m = it.prev_manual, src = m && m.source && m.source !== 'ytd' ? String(m.source) : 'freee';
      bIn[it.staff_id] = { amt: String(a),   /* 0 を入れて保存した人は 0 のまま見せる */ pm: m && m.source !== 'ytd' ? (m.none ? 'none' : (typeof m.P === 'number' ? 'P' : '')) : '', pP: m && m.source !== 'ytd' && typeof m.P === 'number' ? String(m.P) : '', psrc: src };
    });
    bonusInitCfg();
  }
  /* 回の設定の欄を DB の値で作る */
  function bonusInitCfg() {
    var c = obj(bb && bb.run && bb.run.config);
    bCfgBase = JSON.stringify(c); bCfgConflict = false;
    bCfgIn = { fy: {}, cnt: {}, months: num(c.bonus_period_months) > 6 ? '12' : '6' };
    Object.keys(obj(c.fy_prior_std)).forEach(function (k) { bCfgIn.fy[k] = String(c.fy_prior_std[k]); });
    Object.keys(obj(c.prior_count_12m)).forEach(function (k) { bCfgIn.cnt[k] = String(c.prior_count_12m[k]); });
  }
  function bonusAmt(s) { s = String(s == null ? '' : s).replace(/[,，\s円]/g, '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); if (s === '') return null; return /^\d{1,9}$/.test(s) ? parseInt(s, 10) : NaN; }
  function bonusManual(sid) {
    var x = bIn[sid]; if (!x) return null;
    if (x.pm === 'none') return { none: true, source: x.psrc || null };
    if (x.pm === 'P') { var s = String(x.pP || '').replace(/[,，\s円]/g, ''); return /^-?\d{1,9}$/.test(s) ? { P: parseInt(s, 10), none: false, source: x.psrc || null } : null; }
    return null;
  }
  function bonusLoad(keepIn) {
    var my = ++bGen;
    bLoading = true; bErr = null;
    sync('読み込んでいます…');
    paint();
    return rpc('payroll_bonus_bootstrap', { p_bonus_id: bSel || null }).then(function (r) {
      if (my !== bGen) return null;
      bLoading = false; sync('');
      if (r && r.ok === false && r.error === 'norun' && bSel) { bSel = null; return bonusLoad(false); }
      if (r && r.ok === false) { var e = new Error(r.error || 'ng'); e.payroll = r.error; throw e; }
      bNoDb = false;
      bb = bonusNorm(r);
      bb.profiles = orderStaff(bb.profiles); bb.items = orderStaff(bb.items);
      if (!keepIn || !bonusDirty()) { bonusInitIn(); bDirty = false; bCfgDirty = false; bCalc = null; }
      else {
        bCalc = null;
        /* 入力を残す読み直し: 回の設定の欄は、人が直していなければ DB の新しい値で作り直す。直していて DB の値が変わっていれば、保存を止めて知らせる（仮置き） */
        if (!bCfgDirty) bonusInitCfg();
        else if (bCfgBase !== JSON.stringify(obj(bb.run && bb.run.config))) bCfgConflict = true;
      }
      paint();
      /* 確定した回を開いた時は、年末調整の累計に入っているかを読んで確かめる（確定の直後に入れ損ねても、ここで知らせる・送らない） */
      if (bb.run && bonusFrozen() && bYtdPending !== bb.run.bonus_id) bonusYtdPut(null, 'check');
      bYtdWait = !!(bb.run && !bonusFrozen() && isDate(bb.run.pay_date));
      if (bYtdWait) { paint(); bonusLoadYtd(bb.run.pay_date, my); }
      return bb;
    }, function (e) {
      if (my !== bGen) return null;
      bLoading = false; sync('');
      if (bonusNoDb(e)) { bNoDb = true; bb = null; paint(); return null; }
      if (e && e.code === '42501') { bb = null; return fail(e, '賞与の読み込み'); }
      if (isAal(e)) return fail(e, '賞与の読み込み');
      note('賞与の読み込み', e);
      bErr = bonusMsg(e); bb = null; paint();
      return null;
    });
  }
  /* 年末調整の記録を読む（0122 の前の DB・断られた時は黙って飛ばす＝手入力で進める）。読んだ値はメモリだけ */
  function bonusLoadYtd(pd, my) {
    if (!isDate(pd)) return;
    var y = +pd.slice(0, 4), rows = [], any = false, settled = false;
    var one = function (yr) {
      return rpc('payroll_ytd_get', { p_year: yr }).then(function (r) { if (settled) return; if (r && r.ok !== false) { any = true; rows = rows.concat(arr(r.rows)); } }, function (e) { if (!bonusNoDb(e) && !(e && e.code === '42501')) note('年末調整の記録', e); });
    };
    var finish = function (timedOut) {
      if (settled) return; settled = true;
      if (my !== bGen || !bb || !bb.run || bb.run.pay_date !== pd) return;
      if (timedOut) { any = false; note('年末調整の記録', new Error('timeout')); }
      bYtd = any ? { pay_date: pd, v: bonusYtd(rows, pd) } : null;
      rows = null; bYtdWait = false;
      if (any) {
        bCalc = null;
        /* 記録が届いて前月の給与の欄が札に変わる人は、入れかけの選びを外す（見えない欄の形の違いで止め続けない） */
        Object.keys(bYtd.v.P).forEach(function (sid) { var x = bIn[sid]; if (x && x.pm && bonusPrevOf(bb.prev, sid, null, bYtd.v.P[sid]).kind === 'ytd') { x.pm = ''; x.pP = ''; } });
      }
      paint();
    };
    setTimeout(function () { finish(true); }, BONUS_YTD_MS);
    Promise.all([one(y - 1), one(y)]).then(function () { finish(false); });
  }
  function bonusOpen(id) {
    if (bonusDirty()) { ask('保存していない賞与の入力があります。捨ててほかの回を開きますか？').then(function (ok) { if (ok) { bDirty = false; bCfgDirty = false; bSel = id; bonusLoad(false); } }); return; }
    bSel = id; bYtd = null; bNotice = null; bSlipSid = null; bCmp = null; bYtdPut = null; bonusLoad(false);
  }
  /* 1人分の計算の入力を作り、computeBonus を呼ぶ（入力は今の画面の値・config は保存した回の値） */
  function bonusComputeOne(p, amount, manual) {
    var c = window.PayrollCalc, run = bb.run, rc = obj(run.config), sid = p.staff_id;
    var pv = bonusPrevOf(bb.prev, sid, manual, bonusYtdP(sid));
    var fy = obj(rc.fy_prior_std), cnt = obj(rc.prior_count_12m);
    var input = { bonus: { pay_date: run.pay_date, lines: [{ code: 'bonus', amount: amount }] },
      settings: Object.assign({}, bonusCfgOf(), { bonus_period_months: num(rc.bonus_period_months) || 6 }), profile: p.data, allowanceDefs: bb.allowances,
      prev: { kind: pv.kind, P: pv.P, manualP: pv.manualP }, fyStdSum: num(bb.ctx.fy_std[sid]), fyPriorStd: Object.prototype.hasOwnProperty.call(fy, sid) ? num(fy[sid]) : null,
      monthStdSum: num(bb.ctx.month_std[sid]), count12: num(bb.ctx.count_12m[sid]), count12Other: num(cnt[sid]) };
    var out;
    try { out = c.computeBonus(input); } catch (e) { note('賞与の計算', e); out = { gross: 0, deduct: 0, net: 0, lines: [], warns: [{ code: 'calc_error', msg: '計算できませんでした' }] }; }
    /* DB が確定で止める前月の給与（源泉の区分に依らない）を画面でも警告にする。computeBonus が同じ code を出していれば重ねない */
    if (pv.dbBlock && !arr(out.warns).some(function (w) { return w && w.code === pv.dbBlock; })) out.warns = arr(out.warns).concat([{ code: pv.dbBlock, msg: BONUS_DB_MSG[pv.dbBlock], stop: true }]);
    return { out: out, pv: pv };
  }
  function bonusCompute(silent) {
    if (!bb || !bb.run || bonusFrozen()) return null;
    if (!window.PayrollCalc || typeof window.PayrollCalc.computeBonus !== 'function') { toast('計算の部品を読み込めませんでした。ページを読み込み直してください。'); return null; }
    if (bCfgDirty) { say('回の設定（他所で払った標準賞与額・回の数・算定期間）を先に保存してください。'); return null; }
    var bad = [], list = [];
    bb.profiles.forEach(function (p) {
      var x = bIn[p.staff_id], a = x ? bonusAmt(x.amt) : null;
      if (a !== a) { bad.push(p.name); return; }
      if (a === null) return;   /* 空は計算しない（確定は止める）。0 は総支給0の明細にする */
      var k0 = bonusPrevOf(bb.prev, p.staff_id, null, bonusYtdP(p.staff_id)).kind;
      if (x.pm === 'P' && k0 !== 'db' && k0 !== 'ytd' && !bonusManual(p.staff_id)) { bad.push(p.name + '（前月の給与）'); return; }
      var r = bonusComputeOne(p, a, bonusManual(p.staff_id));
      list.push(Object.assign({}, r.out, { staff_id: p.staff_id, name: p.name, prev_kind: r.pv.prev_kind, prev_src: r.pv.src, prev_P: r.pv.P, prev_manual: r.pv.send, _pv: r.pv, bank_last4: p.bank_last4 }));
    });
    if (bad.length) { say('数の形が違う欄があります：' + bad.join('・') + '（半角の数字で書いてください）'); return null; }
    bCalc = { items: list, fp: bb.fingerprint, rev: bb.run.rev };
    bDirty = true; bNotice = null;
    paint();
    if (!silent) toast(list.length + '人分を計算しました。確かめてから「下書き保存」を押してください。');
    return bCalc;
  }
  function bonusSave(btn) {
    if (busy || !bb || !bb.run || bonusFrozen() || bYtdWait) return;
    var c = bonusCompute(true); if (!c) return;
    if (!c.items.length) { say('賞与額を入れた人がいません。'); return; }
    var payload = c.items.map(function (it) { return bonusToSave(it, it.staff_id, it._pv); });
    var done = hold(btn, '保存しています…');
    rpc('payroll_bonus_save', { p_bonus_id: bb.run.bonus_id, p_items: payload, p_fingerprint: c.fp, p_rev: c.rev }).then(okOr).then(function () {
      payload = null; done(); bDirty = false; toast('下書き保存しました。'); return bonusLoad(false);
    })['catch'](function (e) { payload = null; done(); return bonusFail(e, '賞与の下書き保存'); });
  }
  function bonusCfgSave(btn) {
    if (busy || !bb || !bb.run || bonusFrozen() || !bCfgIn) return;
    if (bCfgConflict) { say(BNG.cfgconflict); return; }
    var bad = [], cfgO = { fy_prior_std: {}, prior_count_12m: {}, bonus_period_months: bCfgIn.months === '12' ? 12 : 6 };
    bb.profiles.forEach(function (p) {
      var f = bonusAmt(bCfgIn.fy[p.staff_id]), n = bonusAmt(bCfgIn.cnt[p.staff_id]);
      if (f !== f || (f != null && f % 1000 !== 0)) bad.push(p.name + '（標準賞与額は千円の倍数）');
      else if (f != null) cfgO.fy_prior_std[p.staff_id] = f;
      if (n !== n || (n != null && n > 12)) bad.push(p.name + '（回の数は0〜12）');
      else if (n != null) cfgO.prior_count_12m[p.staff_id] = n;
    });
    if (bad.length) { say('形の違う欄があります：' + bad.join('・')); return; }
    var done = hold(btn, '保存しています…');
    rpc('payroll_bonus_config_put', { p_bonus_id: bb.run.bonus_id, p_config: cfgO, p_rev: bb.run.rev }).then(okOr).then(function () {
      done(); bCfgDirty = false; toast('回の設定を保存しました。「計算する」で計算し直してください。'); return bonusLoad(true);
    })['catch'](function (e) { done(); return bonusFail(e, '賞与の回の設定'); });
  }
  /* 年末調整の記録から、他所で払った標準賞与額・回の数を入力欄に埋める（保存は「回の設定を保存」） */
  function bonusCfgFill() {
    if (!bYtd || !bCfgIn || bonusFrozen()) return;
    var n = 0;
    bb.profiles.forEach(function (p) {
      var sid = p.staff_id;
      if (bYtd.v.fy[sid] != null) { bCfgIn.fy[sid] = String(bYtd.v.fy[sid]); n++; }
      if (bYtd.v.cnt[sid] != null) bCfgIn.cnt[sid] = String(Math.min(12, bYtd.v.cnt[sid]));
    });
    bCfgDirty = true; paint();
    toast(n ? n + '人分を年末調整の記録から埋めました。確かめてから「回の設定を保存」を押してください。' : '年末調整の記録に、この年度に他所で払った賞与はありませんでした。');
  }
  function bonusNew() {
    var d0 = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
    openDlg('新しい賞与', '<div class="kv"><label for="bn-date">支給日</label><input id="bn-date" type="date" value="' + esc(d0) + '">' +
      '<label for="bn-title">題（40字まで）</label><input id="bn-title" maxlength="40" value="' + esc(d0.slice(0, 4) + '年' + (+d0.slice(5, 7)) + '月 賞与') + '" autocomplete="off"></div>' +
      '<p class="help">同じ支給日に2回目を作る時も、ここから作ります。</p>',
      '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="b-new-go">作る</button>', { mode: 'bonus-new', dirtyCheck: true });
  }
  function bonusNewGo(btn) {
    if (busy) return;
    var d = v('bn-date'), t = v('bn-title');
    if (!isDate(d)) { say(BNG.baddate); return; }
    if (!t || t.length > 40) { say('題を1〜40字で書いてください。'); return; }
    var done = hold(btn, '作っています…');
    rpc('payroll_bonus_create', { p_pay_date: d, p_title: t }).then(okOr).then(function (r) {
      done(); closeDlg(); toast('賞与の回を作りました。'); bSel = r.bonus_id; bonusClear(); return bonusLoad(false);
    })['catch'](function (e) { done(); return bonusFail(e, '賞与の回の作成'); });
  }
  function bonusDelete(btn) {
    if (busy || !bb || !bb.run || bonusFrozen()) return;
    if (bb.run.exported_at) { say('一度振込データを書き出した回は消せません。'); return; }
    ask('この賞与の回（' + bb.run.title + '・下書き）を消しますか？　入れた賞与額と下書きの明細も消えます。').then(function (ok) {
      if (!ok) return;
      var done = hold(btn, '消しています…');
      rpc('payroll_bonus_delete', { p_bonus_id: bb.run.bonus_id, p_rev: bb.run.rev }).then(okOr).then(function () {
        done(); taxBDrop(); toast('賞与の回を消しました。'); bSel = null; bonusClear(); return bonusLoad(false);
      })['catch'](function (e) { done(); return bonusFail(e, '賞与の回の削除'); });
    });
  }
  function bonusFigures(list) { return arr(list).map(function (it) { return it.staff_id + ':' + num(it.gross) + ':' + num(it.deduct) + ':' + num(it.net); }).sort().join('|'); }
  function bonusTotals(list) { var t = { n: 0, gross: 0, deduct: 0, net: 0, warn: 0 }; arr(list).forEach(function (it) { t.n++; t.gross += num(it.gross); t.deduct += num(it.deduct); t.net += num(it.net); t.warn += arr(it.warns).length; }); return t; }
  function bonusOpenConfirm() {
    if (busy || !bb || !bb.run || bb.run.status !== 'draft' || bonusDirty() || bYtdWait) return;
    var list = bb.items, t = bonusTotals(list), blk = bonusBlocks(list, bb.prev);
    blk = bonusBlankMsg(bonusBlankTargets(bb), list).concat(blk);
    var B = (window.PayrollCalc && window.PayrollCalc.BONUS_BLOCK) || {};
    var warns = []; list.forEach(function (it) { arr(it.warns).forEach(function (w) { if (w && !B[w.code]) warns.push(it.name + '：' + (w.msg || w.code)); }); });
    var h = '<div class="sumbar"><div>人数<b>' + esc(t.n) + ' 人</b></div><div>総支給の合計<b>' + esc(yen(t.gross)) + ' 円</b></div><div>控除の合計<b>' + esc(yen(t.deduct)) + ' 円</b></div><div>差引の合計<b>' + esc(yen(t.net)) + ' 円</b></div></div>' +
      '<p>支給日 ' + esc(jdate(bb.run.pay_date)) + '　' + esc(bb.run.title) + '</p>';
    if (blk.length) h += '<div class="band ng" role="alert"><b>確定できない警告（' + esc(blk.length) + ' 件）</b><ul>' + blk.map(function (w) { return '<li>⛔ ' + esc(w) + '</li>'; }).join('') + '</ul>直してから計算し直し、下書き保存してください。</div>';
    h += '<h3>残っている警告（' + esc(warns.length) + ' 件）</h3>' + (warns.length ? '<ul>' + warns.map(function (w) { return '<li>⚠ ' + esc(w) + '</li>'; }).join('') + '</ul><label><input type="checkbox" id="bc-ack"> 警告を確かめました</label>' : '<p>ありません。</p>');
    openDlg('賞与を確定しますか？', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="b-confirm-go"' + (blk.length ? ' disabled' : '') + '>確定する</button>',
      { mode: 'bonus-confirm', warn: warns.length > 0, shown: bonusFigures(list), id: bb.run.bonus_id });
  }
  /* 「確定する」: 読み直して、保存した入力で数え直し、窓の数字と同じ時だけ確定（月の給与と同じ・自動で保存し直さない） */
  function bonusConfirmGo(btn) {
    var ctx = dlgCtx;
    if (busy || !ctx || ctx.mode !== 'bonus-confirm') return;
    if (ctx.warn && !($('bc-ack') && $('bc-ack').checked)) { say('警告を確かめたら「警告を確かめました」に印を入れてください。'); return; }
    var done = hold(btn, '確かめています…'), my = ++bGen;
    rpc('payroll_bonus_bootstrap', { p_bonus_id: ctx.id }).then(function (r) {
      if (my !== bGen) { done(); return null; }
      if (r && r.ok === false) { var e0 = new Error(r.error || 'ng'); e0.payroll = r.error; throw e0; }
      var fresh = bonusNorm(r);
      if (!fresh.run || fresh.run.status !== 'draft') { var e1 = new Error('confirmed'); e1.payroll = 'confirmed'; throw e1; }
      var prevBb = bb; bb = fresh;
      var now = [];
      fresh.items.forEach(function (it) {
        var p = bonusProf(it.staff_id), a = arr(it.lines).filter(function (l) { return l && l.sec === 'pay'; }).reduce(function (s, l) { return s + num(l.amount); }, 0);
        if (!p) { now.push({ staff_id: it.staff_id, gross: -1, deduct: 0, net: 0 }); return; }
        /* 保存した前月の給与（年末調整の記録から送った P も手入力として）で数え直す。DB に自社の確定した明細が増えていればそちらが先＝数字が変われば確定しない */
        var x = bonusComputeOne(p, a, it.prev_manual);
        now.push({ staff_id: it.staff_id, gross: x.out.gross, deduct: x.out.deduct, net: x.out.net });
      });
      var blk = bonusBlocks(fresh.items, fresh.prev);
      blk = bonusBlankMsg(bonusBlankTargets(fresh), fresh.items).concat(blk);
      if (fresh.run.stale || bonusFigures(now) !== ctx.shown || bonusFigures(fresh.items) !== ctx.shown || blk.length) {
        done(); closeDlg(); bb = prevBb;
        bNotice = { cls: 'warn', text: blk.length ? '確定できない警告が残っています。確定していません。' : '読み直したら数字が変わっていました。確定していません。「計算する」で計算し直し、下書き保存してから確定し直してください。' };
        return bonusLoad(false);
      }
      return rpc('payroll_bonus_confirm', { p_bonus_id: fresh.run.bonus_id, p_rev: fresh.run.rev }).then(okOr).then(function () {
        done(); closeDlg(); taxBDrop(); toast('賞与を確定しました。');
        /* 確定した明細を年末調整の累計（source='app'・kind='bonus'）へ入れる。確定は済んでいるので、ここが断られても確定は戻さない（画面に出してやり直せる） */
        var pbid = fresh.run.bonus_id, shown = null; bYtdPending = pbid;
        /* 送っている途中に読み直された時は送った結果が捨てられるので、終わった後に帯が出ていなければ確かめ直す（送らない） */
        var after = function () {
          if (bYtdPending !== pbid) return;
          bYtdPending = null;
          if (bb && bb.run && bb.run.bonus_id === pbid && bonusFrozen() && bYtdPut === shown) bonusYtdPut(null, 'check');
        };
        return Promise.resolve(bonusLoad(false)).then(function () { shown = bYtdPut; return bonusYtdPut(null); })
          .then(function (x) { after(); return x; }, function (e) { after(); throw e; });
      });
    })['catch'](function (e) { done(); closeDlg(); return bonusFail(e, '賞与の確定'); });
  }
  function bonusOpenUnconfirm() {
    if (!isAdmin() || !bonusFrozen()) return;
    var ex = bb.run.status === 'exported' || !!bb.run.exported_at;
    openDlg('賞与の確定を取り消す（管理者）', (ex ? '<div class="band ng" role="alert">⚠ この賞与はもう振込データを書き出しています。銀行へ渡した後なら、取り消して作り直すと二重に振り込まれる恐れがあります。</div>' : '') +
      '<label for="bu-reason">取り消す理由（必ず書く）</label><textarea id="bu-reason" rows="3" maxlength="200" style="width:100%"></textarea>',
      '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn ng" data-act="b-unconfirm-go">確定を取り消す</button>', { mode: 'bonus-unconfirm', dirtyCheck: true });
  }
  function bonusUnconfirmGo(btn) {
    if (busy || !dlgCtx || dlgCtx.mode !== 'bonus-unconfirm' || !bb || !bb.run) return;
    var r = v('bu-reason'); if (!r) { say(BNG.reason); return; }
    var done = hold(btn, '取り消しています…');
    rpc('payroll_bonus_unconfirm', { p_bonus_id: bb.run.bonus_id, p_reason: r }).then(okOr).then(function () { done(); closeDlg(); taxBDrop(); toast('賞与の確定を取り消しました。'); return bonusLoad(false); })['catch'](function (e) { done(); closeDlg(); return bonusFail(e, '賞与の確定の取り消し'); });
  }

  /* 賞与の明細（画面の見本と紙）。今の月の明細と同じ型（.slip）に「賞与明細」の見出し。紙は A4 縦・1人1ページ（SUPrint の 'bonus-slips'・root #p-print） */
  function bonusCorp(it) {
    var c = (it && it.company_name) || bonusCfgOf().company_name;
    if (c) return String(c);
    try { var f = window.SUFacility && window.SUFacility.get && window.SUFacility.get(); return (f && (f.corpName || f.facilityName)) || ''; } catch (_) { return ''; }
  }
  function bonusSlipHtml(it, paper) {
    var run = bb.run, draft = !bonusFrozen(), p = bonusProf(it.staff_id), std = obj(it.std);
    var pay = arr(it.lines).filter(function (l) { return l && l.sec === 'pay'; }), ded = arr(it.lines).filter(function (l) { return l && l.sec === 'deduct'; });
    function tbl(list, cap) { return '<table><thead><tr><th colspan="2">' + esc(cap) + '</th></tr></thead><tbody>' + (list.length ? list.map(function (l) { return '<tr><td>' + esc(l.name || '') + '</td><td class="num">' + esc(yen(l.amount)) + '</td></tr>'; }).join('') : '<tr><td colspan="2">—</td></tr>') + '</tbody></table>'; }
    var basis = [['標準賞与額（健康保険）', yen(std.health)], ['標準賞与額（厚生年金）', yen(std.pension)], ['課税対象額', it.tax_base == null && it.T == null ? '—' : yen(it.tax_base != null ? it.tax_base : it.T)],
      ['所得税の率', it.rate == null ? (it.taxMethod ? '月額表の方法' : '—') : it.rate + '%']];
    var bank = bankText(it.bank_last4 != null ? it.bank_last4 : (p && p.bank_last4));
    return '<section class="slip"' + (paper ? '' : ' aria-label="賞与明細の見本"') + '><div class="su-print-head-host"><h3>賞与明細　' + esc(run.title) + (draft ? '<span class="sl-draft">下書き（確定前）</span>' : '') + '</h3>' +
      '<span class="su-print-head su-print-head-abs" data-su-print-head="name date"></span></div>' +
      '<p class="sl-meta">' + esc(bonusCorp(it)) + '　支給日 ' + esc(jdate(run.pay_date)) + '</p>' +
      '<p class="sl-meta"><b style="font-size:1.2em">' + esc(it.name) + '</b> 様</p>' +
      '<div class="sl-grid"><div><table><thead><tr><th colspan="2">計算の根拠</th></tr></thead><tbody>' + basis.map(function (b) { return '<tr><td>' + esc(b[0]) + '</td><td class="num">' + esc(b[1]) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      '<div>' + tbl(pay, '支給') + '</div><div>' + tbl(ded, '控除') + '</div><div><table class="sl-tot"><tbody>' +
      '<tr><td>総支給額</td><td class="num">' + esc(yen(it.gross)) + '</td></tr><tr><td>控除の合計</td><td class="num">' + esc(yen(it.deduct)) + '</td></tr><tr><td>差引支給額</td><td class="num">' + esc(yen(it.net)) + '</td></tr>' +
      '<tr><td>振込先</td><td>' + esc(bank || '（口座なし）') + '</td></tr></tbody></table></div></div></section>';
  }
  function bonusPrint(list) {
    if (!list || !list.length || !bb || !bb.run) return;
    if (!window.SUPrint) { toast('印刷の部品を読み込めていません。ページを読み込み直してください。'); return; }
    bonusDefinePrint();
    var go = function () {
      bPrint = list;
      try { window.SUPrint.print('bonus-slips'); } catch (e) { note('賞与明細の印刷', e); }
      if (!document.body.classList.contains('su-printing')) bPrint = null;
    };
    rpc('payroll_bonus_export_log', { p_bonus_id: bb.run.bonus_id, p_kind: 'slip' }).then(okOr).then(function () {
      if (!window.SUPrint.facGate) { go(); return; }
      window.SUPrint.facGate(go, function (msg) { toast(msg); });
    })['catch'](function (e) { bonusFail(e, '賞与明細の印刷の記録'); });
  }
  function bonusDefinePrint() {
    if (!window.SUPrint || bonusDefinePrint.done) return;
    bonusDefinePrint.done = true;
    window.SUPrint.define('bonus-slips', { label: '賞与明細', paper: 'A4 portrait', margin: 12, root: '#p-print', allowUser: [],
      when: function () { return !!bPrint && view === 'app' && !masked; },
      pagesOf: function () { return bPrint ? bPrint.length : 1; },
      before: function () { put($('p-print'), (bPrint || []).map(function (it) { return bonusSlipHtml(it, true); }).join('')); },
      after: function () { put($('p-print'), ''); bPrint = null; } });
    window.SUPrint.setActive(null);
  }
  /* 振込データ（全銀 種別12・振込指定日＝支給日）。種別は設定の写しで 12 に上書きし、月の給与の設定は変えない */
  function bonusTransferWant(list) { var x = X(), w = { total: 0, parts: 0 }; arr(list).forEach(function (it) { var b = arr(it.bank_last4); if (!b.length || !(num(it.net) > 0)) return; var n = 1; try { n = x && typeof x.splitAccounts === 'function' ? x.splitAccounts(num(it.net), b).parts.length : 1; } catch (e) { note('振込の件数', e); } w.total += num(it.net); w.parts += n; }); return w; }
  function bonusZenginBase() {
    var c = bonusCfgOf(), list = bb.items, co = list.filter(function (it) { return it.company_name; })[0];
    return { ym: bb.run.pay_date.slice(0, 7), period: null, payDate: bb.run.pay_date,
      settings: Object.assign({}, c, { zengin: Object.assign({}, obj(c.zengin), { kind: '12' }), company_name: co ? co.company_name : c.company_name }),
      items: list, profiles: bb.profiles.map(function (p) { return { staff_id: p.staff_id, data: p.data }; }) };
  }
  function bonusZengin(btn) {
    var x = X();
    if (busy || !bb || !bb.run || !bonusFrozen() || !x || typeof x.zengin !== 'function' || bonusCfgOf().zengin_enabled !== true) return;
    var base = bonusZenginBase(), id = bb.run.bonus_id;
    var pre = x.zengin(Object.assign({}, base, { rows: [] }));
    if (!pre || pre.ok === false) {
      var w0 = arr(pre && pre.errors).slice(0, 5).map(function (e) { return (e && e.msg) || ''; }).filter(Boolean);
      say('振込元の設定に足りない所があるので、振込データを作りません。' + (w0.length ? '\n' + w0.join('\n') : '') + '\n管理者が「設定」の振込元を直してください。');
      return;
    }
    var again = bb.run.status === 'exported' || !!bb.run.exported_at;
    if (again) busy = true;
    (again ? ask('この賞与の振込データは ' + at(bb.run.exported_at) + ' にもう書き出しています。\n銀行へもう渡していれば、もう一度渡すと二重に振り込まれます。\n前のファイルを作れなかった・なくした時だけ、もう一度作ってください。\nもう一度書き出しますか？') : Promise.resolve(true)).then(function (go) {
      busy = false;
      if (!go) return;
      var done = hold(btn, '作っています…');
      rpc('payroll_bonus_export_log', { p_bonus_id: id, p_kind: again ? 'zengin_again' : 'zengin' }).then(okOr).then(function () {
        return rpc('payroll_bonus_bank_export', { p_bonus_id: id });
      }).then(function (r) {
        if (r && r.ok === false && r.error === 'stale') { var e = new Error('bankstale'); e.payroll = 'bankstale'; throw e; }
        if (r && r.ok === false && r.error === 'exported') { done(); say(BNG.exported); return bonusLoad(true).then(function () { return null; }); }
        return okOr(r);
      }).then(function (r) {
        if (!r) return null;
        var res = x.zengin(Object.assign({}, base, { rows: arr(r.rows) }));
        r.rows = null; r = null;
        done();
        var want = bonusTransferWant(base.items);
        if (res.ok !== false && (num(res.total) !== want.total || num(res.count) !== want.parts)) {
          var got = { total: num(res.total), count: num(res.count) }; res = null;
          say('振込データの合計（' + yen(got.total) + '円・' + got.count + '件）が、画面の振込する分（' + yen(want.total) + '円・' + want.parts + '件）と合いません。ファイルは作っていません。管理者に知らせてください。');
          return bonusLoad(true);
        }
        if (res.ok === false) {
          var why = arr(res.errors).slice(0, 5).map(expMsg).filter(Boolean); res = null;
          say('振込データを作れませんでした（ファイルは作っていません）。' + (why.length ? '\n' + why.join('\n') : '') + '\n設定（振込元）と口座を確かめてください。');
          return bonusLoad(true);
        }
        var ws = arr(res.warnings).map(expMsg).filter(Boolean);
        res.name = 'payroll-zengin-bonus-' + base.payDate + '.txt';
        download(res); res = null;
        toast('賞与の振込データを書き出しました。使い終わったら消してください。');
        if (ws.length) say('振込データを書き出しました。次の所を確かめてください（' + ws.length + ' 件）。\n' + ws.slice(0, 10).join('\n') + (ws.length > 10 ? '\nほか ' + (ws.length - 10) + ' 件' : ''));
        return bonusLoad(true);
      })['catch'](function (e) { done(); bonusFail(e, '賞与の振込データ'); });
    });
  }
  /* 賞与支払届に写す値の CSV（設計 §4: 氏名・生年月日・支給日・賞与額・千円未満切り捨ての額・70歳以上の印・同じ月の合算の印。個人番号・基礎年金番号は出さない）。純関数。
     載せるのは、その回で賞与を払った人の全員（届は支払った人の全員のため・標準賞与額が0の人も・仮置き）。
     千円未満切り捨ての額は、上限（年度・同じ月）をかける前の額＝総支給の千円未満切り捨て（std は上限の後のため使わない・仮置き）。
     70歳以上の印は、支給日に70歳に達している（誕生日の前日を過ぎた）人。
     同じ月の合算の印は、同じ年月に支給日のある別の回（下書きを除く・先の回も後の回も）がある時に付ける。回の一覧には人ごとの明細が無いので、その時は全員に付ける（仮置き） */
  function bonusShoyoCsv(list, profiles, payDate, runs, bonusId) {
    var x = X(), cell = x && typeof x.csvCell === 'function' ? x.csvCell : function (v) { return String(v == null ? '' : v); };
    var pm = {}; arr(profiles).forEach(function (p) { if (p && p.staff_id) pm[p.staff_id] = obj(p.data); });
    var reach = window.PayrollCalc && window.PayrollCalc.reachDate;
    var same = isDate(payDate) && arr(runs).some(function (r) { return r && r.bonus_id !== bonusId && r.status !== 'draft' && isDate(r.pay_date) && r.pay_date.slice(0, 7) === payDate.slice(0, 7); });
    var rows = [['氏名', '生年月日', '支給日', '賞与額', '千円未満切り捨ての額', '70歳以上の印', '同じ月の合算の印']];
    arr(list).filter(function (it) { return it && num(it.gross) > 0; }).forEach(function (it) {   /* 総支給0の人は載せない（仮置き） */
      var d = pm[it.staff_id] || {}, b = isDate(d.birth_date) ? d.birth_date : '';
      var r70 = b && typeof reach === 'function' ? reach(b, 70) : null;
      rows.push([it.name || '', b, payDate, num(it.gross), Math.max(0, Math.floor(num(it.gross) / 1000) * 1000), r70 && r70 <= payDate ? '1' : '', same ? '1' : '']);
    });
    return rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n') + '\r\n';
  }
  function bonusShoyo(btn) {
    if (busy || !bb || !bb.run || !bonusFrozen()) return;
    var done = hold(btn, '作っています…'), run = bb.run;
    rpc('payroll_bonus_export_log', { p_bonus_id: run.bonus_id, p_kind: 'shoyo_csv' }).then(okOr).then(function () {
      done();
      var text = bonusShoyoCsv(bb.items, bb.profiles, run.pay_date, bb.runs, run.bonus_id);
      download({ name: 'payroll-shoyo-' + run.pay_date + '.csv', text: text }); text = null;
      toast('賞与支払届に写す値の CSV を書き出しました。使い終わったら消してください。');
    })['catch'](function (e) { done(); bonusFail(e, '賞与支払届の CSV'); });
  }

  /* ── 賞与のタブを描く ── */
  /* ── freee と比べる（年末調整の画面の compareHtml・compareFile と同じ形・2026-11-23）──
     比べる自社の明細は今の画面の物（確定した回は確定の明細・下書きは保存した明細か、保存前の計算）。金額は画面のメモリの中だけ */
  function FS() { var f = window.PayrollFreeeSlips; return f && typeof f.compareSlips === 'function' && typeof f.pickByDate === 'function' ? f : null; }
  function bonusCmpFp() { return (bb && bb.run ? bb.run.bonus_id : '') + '|' + bonusFigures(bonusItems()); }
  function bonusCmpWhat() { return bonusFrozen() ? '確定した明細' : (bCalc && bDirty ? '保存前の計算' : '下書き保存した明細'); }
  function bonusCmpFile(f) {
    bCmp = null;
    if (!f || !bb || !bb.run) { paint(); return; }
    var bid = bb.run.bonus_id, pd = bb.run.pay_date, my = bGen;
    if (f.size > BONUS_CMP_MAX) { bCmp = { bid: bid, err: 'ファイルが大きすぎます（2MB まで）。' }; paint(); return; }
    var F = FS();
    if (!F) { bCmp = { bid: bid, err: '比べる部品を読み込めませんでした。ページを読み込み直してください。' }; paint(); return; }
    f.arrayBuffer().then(function (buf) {
      if (my !== bGen || !bb || !bb.run || bb.run.bonus_id !== bid) return;
      var p = F.parse(decode(buf), { kind: 'bonus' }); buf = null;
      if (p.refused) { bCmp = { bid: bid, err: '読めなかった見出し: ' + arr(p.cols.required).join('・') + '。freee の賞与の明細の CSV を選んでください（見出しの候補は payroll-freee-slips.js の表にあり、足せば読めます）。' }; paint(); return; }
      var staff = bb.profiles.map(function (q) { return { staff_id: q.staff_id, name: q.name, emp_num: obj(q.data).freee_emp_num }; });
      var m = F.match(p.rows, staff);
      var pk = F.pickByDate(m.matched.concat(m.unmatched.map(function (u) { return u.row; })), pd);
      if (pk.off) { bCmp = { bid: bid, err: pk.why === 'baddate' ? '支給日の読めない行が ' + pk.baddate + ' 行あります（どの回の賞与か分からないので比べません）。freee の賞与の明細の CSV を選び直してください。' : 'この CSV の支給日（' + pk.dates.join('・') + '）に、この回の支給日（' + pd + '）がありません。この回の賞与の明細の CSV を選んでください（夏と冬を取り違えないため、比べません）。' }; paint(); return; }
      /* 賞与額0円の人も明細になる（#660）。freee に行の無い0円の人は比べる対象から外し、人数だけ出す（freee に0円の行があれば比べる） */
      var inF = {}; pk.rows.forEach(function (r) { if (r.staff_id) inF[r.staff_id] = 1; });
      var zero = 0;
      var ours = bonusItems().filter(function (it) { if (num(it.gross) === 0 && !inF[it.staff_id]) { zero++; return false; } return true; })
        .map(function (it) { var q = bonusProf(it.staff_id); return Object.assign({}, it, { emp_num: q ? obj(q.data).freee_emp_num : null }); });
      if (!ours.length && !zero) { bCmp = { bid: bid, err: 'この回の計算がまだありません。賞与額を入れて「計算する」を押してから比べてください。' }; paint(); return; }
      bCmp = { bid: bid, fp: bonusCmpFp(), what: bonusCmpWhat(), missing: p.cols.missing.slice(), nodate: pk.nodate, zero: zero, res: F.compareSlips(ours, pk.rows, 'bonus') };
      paint();
    })['catch'](function (e) { note('賞与を freee と比べる', e); bCmp = { bid: bid, err: '読めませんでした。freee の賞与の明細の CSV を選んでください。' }; paint(); });
  }
  function bonusCmpHtml() {
    var F = FS(), UI = window.PayrollYearEndUI;
    var h = '<div class="cd"><h2>freee と比べる</h2><p class="help">freee から書き出したこの回（支給日 ' + esc(jdate(bb.run.pay_date)) + '）の賞与の明細の CSV を選ぶと、この画面の明細と人×項目で比べます。ファイルは画面の中だけで読み、どこにも保存しません。' +
      '従業員番号が ' + esc(F ? F.EXCLUDE_PREFIX : 'A9') + ' で始まる人は freee に登録が無いので比べません（差の数に入れず、人数だけ出します）。★賞与の CSV の見出しは、事務担当が書き出した実物でまだ確かめていません（未検証）。</p>' +
      '<div class="row"><label for="b-cmpfile">この回の CSV</label>' + fileSlot('b-cmpfile', false, true) + '</div>';
    var c = bCmp;
    if (!c || c.bid !== bb.run.bonus_id) return h + '</div>';
    if (c.err) return h + '<div class="band ng" role="alert">' + esc(c.err) + '</div></div>';
    if (c.fp !== bonusCmpFp()) return h + '<div class="band warn" role="status">比べた後にこの回の明細が変わりました。もう一度 CSV を選んで比べ直してください。</div><div class="row"><button type="button" class="btn" data-act="b-cmp-clear">比べた結果を消す</button></div></div>';
    var r = c.res;
    h += '<p class="help">比べたのは' + esc(c.what) + 'です。' + (c.what === '確定した明細' ? '' : '振込の前に、確定してからもう一度比べてください。') + (c.nodate ? '⚠ 支給日の列の無い行 ' + esc(c.nodate) + ' 行は、この回の分として比べました（この回の CSV かどうかは人が確かめてください）。' : '') + (c.zero ? '賞与額0円で freee に行の無い ' + esc(c.zero) + ' 人は比べていません。' : '') + '</p>';
    if (c.missing.length) h += '<p class="help">読めなかった見出し（0円として比べます）: ' + esc(c.missing.join('・')) + '</p>';
    h += UI && typeof UI.cmpBand === 'function' ? UI.cmpBand(esc, r) : '<div class="band warn" role="status">判定の部品を読み込めませんでした。ページを読み込み直してください。</div>';
    h += '<div class="tw"><table><caption class="help" style="text-align:left">項目ごとの合計</caption><thead><tr><th>項目</th><th class="num">自社</th><th class="num">freee</th><th class="num">差</th><th class="num">一致の人数</th><th class="num">差ありの人数</th></tr></thead><tbody>' +
      F.ITEMS.filter(function (x) { return r.totals[x[0]]; }).map(function (x) {
        var tt = r.totals[x[0]], k = r.counts[x[0]];
        return '<tr><td>' + esc(x[1]) + '</td><td class="num">' + esc(yen(tt.app)) + '</td><td class="num">' + esc(yen(tt.freee)) + '</td><td class="num"' + (tt.diff ? ' style="color:var(--ng);font-weight:700"' : '') + '>' + esc((tt.diff ? '⚠ ' : '') + yen(tt.diff)) + '</td><td class="num">' + esc(k.same) + '</td><td class="num">' + esc(k.diff) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    var nm = function (sid, fb) { var q = sid ? bonusProf(sid) : null; return q ? q.name : (sid && bb.names[sid]) || fb || ''; };
    if (r.unmatched.length) h += '<div class="band warn"><b>片方だけにいる人・照合できない行</b><ul>' + r.unmatched.map(function (u) {
      return '<li>' + esc(u.excluded ? '自社だけ（freee に登録の無い人・比べる対象外）：' + nm(u.staff_id, u.name_short) : u.side === 'ours' ? '自社だけ：' + nm(u.staff_id, u.name_short) : u.staff_id ? 'freee だけ：' + nm(u.staff_id, u.name_short) : '照合できません（職員に結べない freee の行）：' + u.name_short) + '</li>'; }).join('') +
      '</ul>職員に結べない行は、従業員番号（「職員の給与設定」の取り込みで入ります）か、同じ氏名がちょうど1人の時だけ結びます。</div>';
    var rows = r.rows.filter(function (x) { return x.diff !== 0; });
    h += rows.length ? '<div class="tw"><table><thead><tr><th>氏名</th><th>項目</th><th class="num">自社</th><th class="num">freee</th><th class="num">差</th></tr></thead><tbody>' + rows.map(function (x) {
      return '<tr><td class="nm">' + esc(nm(x.staff_id, x.name_short)) + '</td><td>' + esc(x.item) + '</td><td class="num">' + esc(yen(x.ours)) + '</td><td class="num">' + esc(x.bad ? '⚠ 読めない値' : yen(x.freee)) + '</td><td class="num" style="color:var(--ng);font-weight:700">' + esc(x.bad ? '⚠ 読めない値' : '⚠ ' + yen(x.diff)) + '</td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="help">差のある行はありません。</p>';
    return h + '<div class="row"><button type="button" class="btn" data-act="b-cmp-clear">比べた結果を消す</button></div></div>';
  }
  /* ── 確定した明細を年末調整の累計へ入れる（統合 0124・source='app'・kind='bonus'）──
     同じ支給日の確定した回が他にもあれば、その明細も読んで人ごとに合算する（DB も合算と照らす）。年末調整を確定した人・同じ値が入っている人は送らない */
  var BYTD_NG = {
    mismatch: '確定した賞与の明細と合いませんでした。「読み直す」を押してから、もう一度「年末調整の累計に入れる」を押してください。',
    final: 'その人の年末調整はもう確定しているので、累計を変えられません。年末調整の確定を管理者が取り消してから入れてください。',
    conflict: 'ほかの人が先に累計を直しました。もう一度「年末調整の累計に入れる」を押してください。',
    badshape: 'データベースがまだ賞与を累計に入れる形になっていません（準備中）。年末調整のタブの「累計に1回分を手で足す」で入れてください。',
    nostaff: 'シフトにも給与の設定にも見つからない人がいます。読み直してください。',
    badyear: '支給日の年が違います。'
  };
  function bonusYtdPut(btn, mode) {
    var F = FS(), check = mode === 'check';
    if (!bb || !bb.run || !bonusFrozen() || !F || typeof F.planBonusYtd !== 'function') return null;
    if (btn && busy) return null;
    var run = bb.run, bid = run.bonus_id, pd = run.pay_date, yr = +String(pd).slice(0, 4), my = bGen, items = bb.items.slice();
    var nm = function (sid) { var q = bonusProf(sid); return q ? q.name : (bb && bb.names[sid]) || sid; };
    var others = bb.runs.filter(function (r) { return r.bonus_id !== bid && r.pay_date === pd && (r.status === 'confirmed' || r.status === 'exported'); });
    var done = btn ? hold(btn, '入れています…') : function () {};
    var set = function (cls, text, extra) { if (my !== bGen || !bb || !bb.run || bb.run.bonus_id !== bid) return; bYtdPut = Object.assign({ bid: bid, cls: cls, text: text }, extra || {}); paint(); };
    return Promise.all(others.map(function (r) {
      return rpc('payroll_bonus_bootstrap', { p_bonus_id: r.bonus_id }).then(function (x) {
        if (x && x.ok === false) { var e = new Error(x.error || 'ng'); e.payroll = x.error; throw e; }
        var n = bonusNorm(x);
        return n.run && (n.run.status === 'confirmed' || n.run.status === 'exported') && n.run.pay_date === pd ? n.items : [];
      });
    })).then(function (lists) {
      lists.forEach(function (l) { items = items.concat(l); });
      return rpc('payroll_ytd_get', { p_year: yr });
    }).then(function (g) {
      if (!g || g.ok === false) { var e = new Error((g && g.error) || 'ng'); e.payroll = (g && g.error) || 'ng'; throw e; }
      var plan = F.planBonusYtd(items, pd, g); items = null;
      var fin = plan.final.length ? '年末調整を確定しているので入れなかった人: ' + plan.final.map(nm).join('、') + '。' : '';
      /* 今の明細では支給が無いのに、累計に前の確定の行が残っている人（送り直しでは直らない） */
      var stale = plan.stale.length ? '⚠ この賞与の支給が無いのに、年末調整の累計に前の確定の行が残っている人: ' + plan.stale.map(nm).join('、') + '。下の「累計の残っている行を消す」で消してください。' : '';
      /* 消す時に要る版（rev）。画面のメモリだけ */
      var staleRows = arr(g.rows).filter(function (r) { return r && r.kind === 'bonus' && r.pay_date === pd && r.source === 'app' && plan.stale.indexOf(r.staff_id) >= 0; })
        .map(function (r) { return { staff_id: r.staff_id, rev: num(r.rev) }; });
      var sx = staleRows.length ? { staleRows: staleRows, year: yr, pay_date: pd } : {};
      if (check) {
        done();
        if (plan.rows.length) set('ng', '⚠ 年末調整の累計に、この賞与がまだ入っていない人（値の違う人を含む）が ' + plan.rows.length + ' 人います。下の「年末調整の累計に入れる」を押してください。' + stale + fin, Object.assign({ retry: true }, sx));
        else if (stale) set('ng', stale + fin, Object.assign({ retry: true }, sx));
        else set(plan.final.length ? 'warn' : 'ok', '✓ 年末調整の累計には、この賞与が入っています（' + plan.same.length + ' 人）。' + fin);
        return null;
      }
      if (!plan.rows.length) { done(); set(stale ? 'ng' : plan.final.length ? 'warn' : 'ok', (plan.same.length ? '✓ 年末調整の累計には、この賞与がもう入っています（' + plan.same.length + ' 人）。' : '累計に入れる人がいません。') + stale + fin, stale ? Object.assign({ retry: true }, sx) : null); return null; }
      var rows = plan.rows;
      return rpc('payroll_ytd_put', { p_year: yr, p_rows: rows }).then(function (r) {
        done(); rows = null;
        if (r && r.ok === true) {
          set(stale ? 'ng' : plan.final.length ? 'warn' : 'ok', '✓ 年末調整の累計に入れました（足した ' + num(r.added) + ' 人・置き換えた ' + num(r.replaced) + ' 人' + (plan.same.length ? '・もう入っていた ' + plan.same.length + ' 人' : '') + '）。' +
            (plan.replace.length ? '手で足した行・freee の行を置き換えた人: ' + plan.replace.map(function (x) { return nm(x.staff_id); }).join('、') + '。' : '') + stale + fin, stale ? Object.assign({ retry: true }, sx) : null);
          return null;
        }
        var code = (r && r.error) || 'ng';
        set('ng', '⚠ 確定はできましたが、年末調整の累計には入っていません：' + (BYTD_NG[code] || 'うまくいきませんでした（' + code + '）。') + (r && r.staff_id ? '（' + nm(r.staff_id) + '）' : '') + stale, { retry: true });
        return null;
      });
    })['catch'](function (e) {
      done(); items = null;
      if (check) { if (!(e && e.payroll) && !bonusNoDb(e)) note('賞与の年末調整の累計の確かめ', e); set('ng', '⚠ 年末調整の累計に入っているかを確かめられませんでした（' + (bonusNoDb(e) ? 'データベースの準備中' : e && e.payroll ? (BYTD_NG[e.payroll] || e.payroll) : '通信') + '）。「年末調整の累計に入れる」を押すか、読み直してください。', { retry: true }); return null; }
      if (e && (e.code === '42501' || isAal(e))) { set('ng', '⚠ 確定はできましたが、年末調整の累計には入っていません（給与の権限・二段階のログインを確かめてください）。', { retry: true }); return fail(e, '賞与を年末調整の累計へ'); }
      if (bonusNoDb(e)) { set('ng', '⚠ 確定はできましたが、年末調整の累計には入っていません：' + BYTD_NG.badshape, { retry: true }); return null; }
      if (!(e && e.payroll)) note('賞与を年末調整の累計へ', e);
      set('ng', '⚠ 確定はできましたが、年末調整の累計には入っていません：' + (e && e.payroll ? (BYTD_NG[e.payroll] || bonusMsg(e)) : friendly(e)), { retry: true });
      return null;
    });
  }
  /* 累計に残った前の確定の賞与の行（今の明細では支給が無い人）を消す（payroll_ytd_delete・理由つき・消したことは記録に残る） */
  function bonusYtdDel(btn) {
    var y = bYtdPut, bid = bb && bb.run && bb.run.bonus_id;
    if (busy || !y || y.bid !== bid || !arr(y.staleRows).length) return;
    var list = y.staleRows.slice(), nm = function (sid) { var q = bonusProf(sid); return q ? q.name : (bb && bb.names[sid]) || sid; };
    ask(y.pay_date + ' の賞与の累計の行を消しますか？（' + list.map(function (r) { return nm(r.staff_id); }).join('、') + '・この回の明細では支給がありません。消したことと理由は記録に残ります）').then(function (ok) {
      if (!ok) return null;
      var done = hold(btn, '消しています…'), ng = [];
      return list.reduce(function (pr, r) {
        return pr.then(function () {
          return rpc('payroll_ytd_delete', { p_year: y.year, p_staff_id: r.staff_id, p_pay_date: y.pay_date, p_kind: 'bonus', p_rev: r.rev, p_reason: '賞与の確定し直しで支給が無くなった（賞与のタブ）' })
            .then(function (x) { if (!x || x.ok !== true) ng.push(nm(r.staff_id) + '（' + ((x && x.error) || 'ng') + '）'); });
        });
      }, Promise.resolve()).then(function () {
        done();
        if (ng.length) say('消せなかった行があります：' + ng.join('、') + '。読み直してからもう一度押してください。');
        else toast('累計の残っていた行を消しました。');
        return bonusYtdPut(null, 'check');
      });
    })['catch'](function (e) { busy = false; if (e && (e.code === '42501' || isAal(e))) return fail(e, '賞与の累計の行を消す'); note('賞与の累計の行を消す', e); say(friendly(e)); return null; });
  }
  function bonusYtdHtml() {
    var y = bYtdPut && bYtdPut.bid === bb.run.bonus_id ? bYtdPut : null;
    return '<div class="cd"><h2>年末調整の累計</h2><p class="help">確定した賞与は、年末調整の累計（その年に払った給与・賞与）に自動で入ります（同じ支給日の確定した回は人ごとに合算）。入らなかった時や、確定を取り消して確定し直した時は、下のボタンを押してください（何度押しても同じ値なら変わりません）。</p>' +
      (y ? '<div class="band ' + esc(y.cls) + '" role="status">' + esc(y.text) + '</div>' : '') +
      '<div class="row"><button type="button" class="btn' + (y && y.retry ? ' pri' : '') + '" data-act="b-ytd-put">年末調整の累計に入れる</button>' +
      (y && arr(y.staleRows).length ? '<button type="button" class="btn ng" data-act="b-ytd-del">累計の残っている行を消す（' + esc(y.staleRows.length) + ' 人）</button>' : '') + '</div></div>';
  }
  function bonusHtml() {
    if (bNoDb) return '<div class="cd"><h2>賞与</h2><div class="band warn" role="status">賞与はまだ使えません（データベースの準備中）。</div></div>';
    if (!bb) {
      if (!bLoading && !bErr && view === 'app' && !masked) Promise.resolve().then(function () { if (!bb && !bLoading && tab === 'bonus' && view === 'app') bonusLoad(true); });
      return bErr ? '<div class="band ng" role="alert">' + esc(bErr) + '</div><button type="button" class="btn" data-act="b-reload">もう一度読む</button>' : '<div class="cd" aria-busy="true"><span class="skel w8"></span><span class="skel w6"></span><span class="skel w4"></span></div>';
    }
    var h = bNotice ? '<div class="band ' + esc(bNotice.cls) + '" role="status">' + esc(bNotice.text) + '</div>' : '';
    if (!bb.run) return h + bonusListHtml();
    return h + bonusRunHtml();
  }
  function bonusListHtml() {
    var h = '<div class="cd"><h2>賞与の回</h2><p class="help">賞与は月分の選びと関係なく、回ごとに作ります。上の月分は月の給与のタブだけに使います。</p><div class="row"><button type="button" class="btn pri" data-act="b-new">＋ 新しい賞与</button></div>';
    if (!bb.runs.length) return h + '<p class="empty">賞与の回はまだありません。</p></div>';
    h += '<div class="tw"><table><thead><tr><th>支給日</th><th>題</th><th>状態</th><th class="num">人数</th><th class="num">総支給の合計（円）</th><th>開く</th></tr></thead><tbody>';
    bb.runs.forEach(function (r) {
      h += '<tr><td class="nm">' + esc(jdate(r.pay_date)) + '</td><td>' + esc(r.title) + '</td><td>' + esc(BONUS_STATUS[r.status]) + (r.stale ? ' <span class="tag warn">⚠ 計算し直しが要る</span>' : '') + '</td>' +
        '<td class="num">' + esc(r.count) + '</td><td class="num">' + esc(yen(r.gross)) + '</td><td><button type="button" class="btn" data-act="b-open" data-bid="' + esc(r.bonus_id) + '">開く</button></td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }
  var PSRC = [['freee', 'freee の明細'], ['paper', '紙の明細'], ['other', 'そのほか']];
  function bonusPrevCell(p, i, fz) {
    var sid = p.staff_id, x = bIn[sid] || {};
    if (fz) {
      var it = bb.items.filter(function (y) { return y.staff_id === sid; })[0], k = it && it.prev_kind, m = it && it.prev_manual;
      if (!it) return '—';
      if (k === 'ok') return '給与の記録（確定）';
      if (m && m.source === 'ytd') return '年末調整の記録 ' + esc(yen(m.P)) + ' 円';
      if (m && m.none) return '前月の給与なし';
      return m && typeof m.P === 'number' ? '手入力 ' + esc(yen(m.P)) + ' 円' : '—';
    }
    var pv = bonusPrevOf(bb.prev, sid, bonusManual(sid), bonusYtdP(sid));
    if (pv.kind === 'unconfirmed') return '<span class="tag ng">⛔ 前月（' + esc(ymText(bb.prev.ym)) + '）の給与がまだ確定していません</span>';
    if (pv.kind === 'db') return '<span class="tag ok">給与の記録</span> ' + esc(yen(pv.P)) + ' 円';
    if (pv.kind === 'ytd') return '<span class="tag ok">年末調整の記録</span> ' + esc(yen(pv.P)) + ' 円';
    var o = function (val, lab) { return '<option value="' + val + '"' + ((x.pm || '') === val ? ' selected' : '') + '>' + lab + '</option>'; };
    return '<div class="row"><label for="b-pm-' + i + '" class="help">前月の給与</label><select id="b-pm-' + i + '" data-bsid="' + esc(sid) + '" data-bk="pm">' + o('', '（まだ入れていない）') + o('P', '金額を入れる') + o('none', '前月の給与なし') + '</select>' +
      (x.pm === 'P' ? '<input id="b-pp-' + i + '" data-bsid="' + esc(sid) + '" data-bk="pP" inputmode="numeric" aria-label="' + esc(p.name) + ' さんの前月の給与（社会保険料等を引いた後・円）" value="' + esc(x.pP || '') + '" style="max-width:9em" autocomplete="off">' : '') +
      (x.pm ? '<select id="b-ps-' + i + '" data-bsid="' + esc(sid) + '" data-bk="psrc" aria-label="' + esc(p.name) + ' さんの前月の給与の出どころ">' + PSRC.map(function (s) { return '<option value="' + s[0] + '"' + ((x.psrc || 'freee') === s[0] ? ' selected' : '') + '>' + s[1] + '</option>'; }).join('') + '</select>' : '') + '</div>';
  }
  /* 賞与の入れる表の探す欄（payroll-list.js・氏名・従業員番号の一部・メモリだけ） */
  /* まとめて入れる（表示中の人だけ・2026-11-28）: 同じ額・月給の基本給×倍率（円未満切り捨て）・空にする。入っている欄は印がある時だけ書き換える */
  function bonusBulk() {
    if (busy || !bb || !bb.run || bonusFrozen()) return;   /* 保存の通信中は入れない（保存の後の読み直しで黙って消えるため・反証レビュー 2026-11-28） */
    var mode = v('b-bulk-mode'), raw = v('b-bulk-v'), over = on('b-bulk-over'), shown = bonusShown();
    /* 回の対象（在籍・支給日より前に退職していない人＝空の止めと同じ）だけに入れる。空にするは表示中の全員 */
    var tg = {}; bonusBlankTargets(bb).forEach(function (p) { tg[p.staff_id] = 1; });
    var list = mode === 'clear' ? shown : shown.filter(function (p) { return tg[p.staff_id]; }), skipOut = shown.length - list.length;
    bBulk = { mode: mode, v: raw, over: over };   /* 描き直しても選んだ方式・値を残す（メモリだけ） */
    var amt = null, k1000 = null;
    if (mode === 'flat') { amt = bonusAmt(raw); if (amt === null || amt !== amt) { say('まとめて入れる額を半角の数字で書いてください（例 100000）。'); return; } }
    else if (mode === 'mult') {
      var r = han(raw).replace(/\s/g, '');
      if (!/^\d{1,2}(\.\d{1,3})?$/.test(r) || !(Number(r) > 0) || Number(r) > 20) { say('倍率は 0 より大きく 20 までの数で書いてください（例 1.5）。'); return; }
      k1000 = Math.round(Number(r) * 1000);
    } else if (mode !== 'clear') return;
    var go = mode === 'clear' ? ask('表示中の ' + list.length + ' 人の賞与額を空にしますか？') : Promise.resolve(true);
    go.then(function (ok) {
      if (!ok || busy || !bb || bonusFrozen()) return;
      var n = 0, skipFilled = 0, skipType = 0;
      list.forEach(function (p) {
        var sid = p.staff_id, x = bIn[sid] = bIn[sid] || { amt: '', pm: '', pP: '', psrc: 'freee' };
        if (mode === 'clear') { if (x.amt !== '') { x.amt = ''; n++; } return; }
        if (x.amt !== '' && !over) { skipFilled++; return; }
        var val = amt;
        if (mode === 'mult') {
          var d = obj(p.data), base = Number(d.base);
          if (d.pay_type !== 'monthly' || !(base > 0) || Math.floor(base) !== base) { skipType++; return; }
          val = Math.floor(base * k1000 / 1000);   /* 基本給は円の整数・倍率は 1000 倍の整数にして浮動小数の誤差を出さない */
        }
        x.amt = String(val); n++;
      });
      if (n) bDirty = true;
      paint();
      if (mode === 'clear') { toast(n + '人の賞与額を空にしました'); return; }
      toast(n + '人に入れました' + (skipFilled ? '・入っていた ' + skipFilled + '人はそのまま' : '') + (skipType ? '・月給でない ' + skipType + '人には入れていません' : '') + (skipOut ? '・退職した・在籍でない ' + skipOut + '人には入れていません' : '') + (n ? '。「計算する」を押してください' : ''));
    });
  }
  /* 1人だけ計算し直す（2026-11-28）: 計算した結果があればその人の行だけ差し替える。まだ計算していなければ全員を計算する */
  function bonusComputeRow(sid) {
    if (busy || !bb || !bb.run || bonusFrozen()) return;
    if (!bCalc) { if (bonusCompute(true)) toast('まだ計算していなかったので、全員を計算しました。確かめてから「下書き保存」を押してください。'); return; }
    if (!window.PayrollCalc || typeof window.PayrollCalc.computeBonus !== 'function') { toast('計算の部品を読み込めませんでした。ページを読み込み直してください。'); return; }
    if (bCfgDirty) { say('回の設定（他所で払った標準賞与額・回の数・算定期間）を先に保存してください。'); return; }
    var p = bonusProf(sid); if (!p) return;
    var x = bIn[sid], a = x ? bonusAmt(x.amt) : null;
    if (a !== a) { say('数の形が違う欄があります：' + p.name + '（半角の数字で書いてください）'); return; }
    var k0 = bonusPrevOf(bb.prev, sid, null, bonusYtdP(sid)).kind;
    if (a !== null && x.pm === 'P' && k0 !== 'db' && k0 !== 'ytd' && !bonusManual(sid)) { say('数の形が違う欄があります：' + p.name + '（前月の給与）（半角の数字で書いてください）'); return; }
    var items = bCalc.items.filter(function (it) { return it.staff_id !== sid; });
    if (a !== null) {
      var r = bonusComputeOne(p, a, bonusManual(sid)), row = Object.assign({}, r.out, { staff_id: sid, name: p.name, prev_kind: r.pv.prev_kind, prev_src: r.pv.src, prev_P: r.pv.P, prev_manual: r.pv.send, _pv: r.pv, bank_last4: p.bank_last4 });
      /* 並びは給与の設定の並び（全員の計算と同じ） */
      var order = {}; bb.profiles.forEach(function (q, i) { order[q.staff_id] = i; });
      items.push(row); items.sort(function (m, n2) { return order[m.staff_id] - order[n2.staff_id]; });
    }
    bCalc = { items: items, fp: bCalc.fp, rev: bCalc.rev };
    bDirty = true; bNotice = null;
    paint();
    /* ほかに額を打ち直したのに計算し直していない人がいれば知らせる（合計はその人の前の額のまま・保存は全員を計算し直す） */
    var calcBy = {}; items.forEach(function (it) { calcBy[it.staff_id] = it; });
    var stale = bb.profiles.filter(function (q) { if (q.staff_id === sid) return false; var y = bIn[q.staff_id], av = y ? bonusAmt(y.amt) : null, it = calcBy[q.staff_id]; return av === av && (av === null ? !!it : !it || num(it.gross) !== av); }).length;
    toast(p.name + ' さんを' + (a === null ? '結果から外しました（賞与額が空）' : '計算し直しました') + '。' + (stale ? 'ほかに額を変えて計算し直していない人が ' + stale + '人います（合計はその人の前の額のまま・「計算する」で全員を計算し直せます）。' : '') + '確かめてから「下書き保存」を押してください。');
  }
  var bBulk = { mode: 'flat', v: '', over: false };
  function bonusShown() {
    var P = PLI(); if (!P || !P.bonusQuery) return bb.profiles;
    var q = P.bonusQuery(bb.run ? bb.run.bonus_id : null); if (!q) return bb.profiles;
    return P.filterRows(bb.profiles.map(function (p) { var si = (bs && bs.staff_info && bs.staff_info[p.staff_id]) || {}; return { p: p, name: p.name, code: si.emp_code || '' }; }), { q: q }).map(function (r) { return r.p; });
  }
  function bonusRunHtml() {
    var run = bb.run, fz = bonusFrozen(), c = window.PayrollCalc && typeof window.PayrollCalc.computeBonus === 'function';
    var h = '<div class="cd"><div class="row"><button type="button" class="btn" data-act="b-list">← 賞与の回の一覧</button></div>' +
      (PLI() ? '<div class="pl-ttl pl-bhd"><h2>' + esc(run.title) + '</h2><p class="pl-meta"><span><small>確定日</small> ' + esc(run.confirmed_at ? at(run.confirmed_at).slice(0, 10) : '—') + '</span><span><small>支払日</small> ' + esc(jdate(run.pay_date)) + '</span></p></div>' : '<h2>' + esc(run.title) + '（支給日 ' + esc(jdate(run.pay_date)) + '）</h2>') +
      '<div class="row">状態: <span class="tag ' + (fz ? 'ok' : 'warn') + '">' + (fz ? '✓ ' : '') + esc(BONUS_STATUS[run.status]) + '</span> ' +
      esc(at(fz ? (run.exported_at || run.confirmed_at) : run.saved_at)) + '</div>';
    var np = bonusNoProfile(bb);
    if (np.length && !fz) h += '<div class="band warn" role="status">給与の設定が無いので賞与の一覧に出ていない職員: ' + esc(np.join('、')) + '（賞与の対象なら職員の給与の設定を先に入れてください）</div>';
    if (run.stale && !fz) h += '<div class="band warn">⚠ 保存した後に給与の設定・前月の給与・ほかの回が変わりました。「計算する」で計算し直してください。</div>';
    if (!c) h += '<div class="band ng" role="alert">計算の部品を読み込めませんでした。ページを読み込み直してください。</div>';
    /* 賞与も都道府県の料率で引く。未設定の時は熊本県で数えていると知らせる（計算のタブと同じ文・反証レビュー 2026-12-03） */
    if (!fz && !bonusCfgOf().prefecture) h += '<div class="band warn">⚠ 給与の設定で都道府県を選んでいません。いまは熊本県の社会保険料率で数えています。' + (isAdmin() ? '「設定」のタブで事業所の都道府県を選んでください。' : '管理者に「設定」のタブで都道府県を選んでもらってください。') + '</div>';
    if (bDirty && bCalc) h += '<div class="band warn">計算した結果はまだ保存していません。「下書き保存」を押すまで、ほかの人には見えません。</div>';
    if (bYtdWait && !fz) h += '<div class="band warn" role="status">年末調整の記録を確かめています。終わるまで「下書き保存」と「確定する」は押せません。</div>';
    if (bCfgConflict && !fz) h += '<div class="band ng" role="alert">' + esc(BNG.cfgconflict) + '</div>';
    if (bCfgDirty) h += '<div class="band warn">回の設定を変えました。「回の設定を保存」を押してから計算してください。</div>';
    h += '<div class="row">';
    if (!fz) {
      h += '<button type="button" class="btn pri" data-act="b-compute"' + (c && !bCfgDirty ? '' : ' disabled') + '>計算する</button>';
      h += '<button type="button" class="btn" data-act="b-save"' + (c && !bCfgDirty && !bYtdWait ? '' : ' disabled') + '>下書き保存</button>';
      var blk = bonusBlocks(bb.items, bb.prev);
      blk = bonusBlankMsg(bonusBlankTargets(bb), bb.items).concat(blk);
      h += '<button type="button" class="btn" data-act="b-confirm"' + (bb.items.length && !bonusDirty() && !run.stale && !blk.length && !bYtdWait ? '' : ' disabled') + '>確定する</button>';
      if (!run.exported_at) h += '<button type="button" class="btn ng" data-act="b-delete">この回を消す（下書き）</button>';
      if (!bonusDirty() && blk.length) h += '</div><div class="band ng" role="alert"><b>確定できない警告（' + esc(blk.length) + ' 件）</b><ul>' + blk.map(function (w) { return '<li>⛔ ' + esc(w) + '</li>'; }).join('') + '</ul></div><div class="row">';
    } else if (isAdmin()) h += '<button type="button" class="btn ng" data-act="b-unconfirm">確定を取り消す（管理者）</button>';
    h += '</div></div>';
    /* 入れる表（下書きの時だけ入力欄） */
    h += '<div class="cd"><h2>1人ずつの賞与額と前月の給与</h2>' + (fz ? '' : '<p class="help">賞与額を入れた人だけを計算・保存します。前月の給与は、給与の記録（確定した明細）・年末調整の記録が無い人だけ入れてください（社会保険料等を引いた後の額）。</p>' +
      /* まとめて入れる（2026-11-28・表示中の人だけ・入れた値はメモリだけ） */
      '<div class="row" id="b-bulk"><label for="b-bulk-mode">まとめて入れる</label><select id="b-bulk-mode">' + [['flat', '同じ額'], ['mult', '月給の基本給×倍率'], ['clear', '空にする']].map(function (o) { return '<option value="' + o[0] + '"' + (bBulk.mode === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<input id="b-bulk-v" inputmode="decimal" aria-label="まとめて入れる額か倍率" placeholder="額か倍率" value="' + esc(bBulk.v) + '" style="max-width:9em;text-align:right" autocomplete="off">' +
      '<label><input type="checkbox" id="b-bulk-over"' + (bBulk.over ? ' checked' : '') + '> 入っている欄も書き換える</label><button type="button" class="btn" data-act="b-bulk">表示中の人に入れる</button></div>' +
      '<p class="help">「同じ額」は円、「月給の基本給×倍率」は 1.5 のように入れます（円未満は切り捨て・月給でない人には入れません）。探す欄で絞った時は、表示中の人だけに入れます。入れた後は「計算する」を押してください。</p>') +
      '@@BTOOL@@' +
      '<div class="tw"><table class="pl-btab"><thead><tr><th>氏名</th>' + (PLI() ? '<th class="pl-pc">従業員番号</th><th class="pl-pc">事業所</th>' : '') + '<th class="num">賞与額（円）</th>' + (PLI() ? '<th class="num pl-pc">差引支給額</th><th class="num pl-pc">総支給額</th><th class="num pl-pc">総控除額</th><th class="pl-pc">ステータス</th>' : '') + '<th>前月の給与</th>' + (fz ? '' : '<th>この人だけ</th>') + '</tr></thead><tbody>';
    var bRes = {}; if (PLI()) bonusItems().forEach(function (y) { bRes[y.staff_id] = y; });
    var bShow = {}; bonusShown().forEach(function (p) { bShow[p.staff_id] = 1; });
    var bAll = 0, bN = 0;
    bb.profiles.forEach(function (p, i) {
      var x = bIn[p.staff_id] || {}, it = fz ? bb.items.filter(function (y) { return y.staff_id === p.staff_id; })[0] : null;
      if (fz && !it) return;
      bAll++;
      if (!bShow[p.staff_id]) return;
      bN++;   /* 探す欄で絞った時（入れた値は bIn に残る） */
      var si = (bs && bs.staff_info && bs.staff_info[p.staff_id]) || {}, rs = bRes[p.staff_id];
      if (rs && !fz && bonusAmt(x.amt) !== num(rs.gross)) rs = null;   /* 比べる額は計算と同じ読み方（桁区切り・全角も） */   /* 計算・保存の後に額を打ち直した人は、古い結果を並べない（反証レビュー 2026-11-28） */
      var rw = rs ? arr(rs.warns) : [];
      h += '<tr><td class="nm">' + esc(p.name) + '</td>' + (PLI() ? '<td class="pl-pc">' + esc(si.emp_code || '—') + '</td><td class="pl-pc">' + esc(si.office ? (plCtx([]).officeName(si.office) || si.office) : '—') + '</td>' : '') +
        '<td class="num">' + (fz ? esc(yen(it.gross)) : '<input id="b-amt-' + i + '" data-bsid="' + esc(p.staff_id) + '" data-bk="amt" inputmode="numeric" aria-label="' + esc(p.name) + ' さんの賞与額（円）" value="' + esc(x.amt || '') + '" style="max-width:10em;text-align:right" autocomplete="off">') + '</td>' +
        (PLI() ? '<td class="num pl-pc"><b>' + esc(rs ? yen(rs.net) : '') + '</b></td><td class="num pl-pc">' + esc(rs ? yen(rs.gross) : '') + '</td><td class="num pl-pc">' + esc(rs ? yen(rs.deduct) : '') + '</td><td class="pl-pc">' +
          (rs ? '<span class="tag pl-st' + (fz ? ' ok' : '') + '">' + (fz ? '確定済み' : bCalc ? '計算完了' : '保存済み') + '</span>' + (rw.length ? '<span class="tag warn">⚠ ' + esc(rw.length) + '</span>' : '') : '') + '</td>' : '') +
        '<td>' + bonusPrevCell(p, i, fz) + '</td>' +
        (fz ? '' : '<td><button type="button" class="btn" data-act="b-one" data-bsid="' + esc(p.staff_id) + '"' + (c && !bCfgDirty ? '' : ' disabled') + ' aria-label="' + esc(p.name) + ' さんだけ計算し直す">計算し直す</button></td>') + '</tr>';
    });
    h += '</tbody></table></div></div>';
    var btool = PLI() ? PLI().bonusTool(bAll, bN, run.bonus_id) : '';
    h = h.replace('@@BTOOL@@', function () { return btool; });   /* 探す文字の $ を置き換えの印として読まない（反証レビュー 2026-11-28） */
    /* 回の設定（他所で払った標準賞与額・回の数・算定期間） */
    h += '<details class="cd" id="b-cfg"' + (bCfgOpen || bCfgDirty ? ' open' : '') + '><summary><b>回の設定（他所で払った標準賞与額・過去12か月の他所の回の数・算定期間）</b></summary>' +
      '<p class="help">この年度（4月から）に freee など他所で払った賞与の標準賞与額（健康保険・千円の倍数）と、過去12か月に他所で払った賞与の回の数を人ごとに入れます。入れていない人は 0 として数え、知らせを出します。</p>';
    if (!fz) h += '<div class="row">' + (bYtd ? '<button type="button" class="btn" data-act="b-cfg-fill">年末調整の記録から埋める</button>' : '<span class="help">年末調整の記録が無いので、手で入れてください。</span>') +
      '<label for="b-months">算定期間</label><select id="b-months" data-bk="months">' + [['6', '6か月以内'], ['12', '6か月を超える']].map(function (o) { return '<option value="' + o[0] + '"' + (bCfgIn && bCfgIn.months === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="btn pri" data-act="b-cfg-save"' + (bCfgDirty && !bCfgConflict ? '' : ' disabled') + '>回の設定を保存</button></div>';
    h += '<div class="tw"><table><thead><tr><th>氏名</th><th class="num">他所で払った標準賞与額（この年度・円）</th><th class="num">過去12か月の他所の回の数</th></tr></thead><tbody>';
    bb.profiles.forEach(function (p, i) {
      var f = bCfgIn ? bCfgIn.fy[p.staff_id] : '', n = bCfgIn ? bCfgIn.cnt[p.staff_id] : '';
      h += '<tr><td class="nm">' + esc(p.name) + '</td>' + (fz ? '<td class="num">' + esc(f == null || f === '' ? '—' : yen(f)) + '</td><td class="num">' + esc(n == null || n === '' ? '—' : n) + '</td>' :
        '<td class="num"><input id="b-fy-' + i + '" data-bsid="' + esc(p.staff_id) + '" data-bk="fy" inputmode="numeric" aria-label="' + esc(p.name) + ' さんの他所で払った標準賞与額" value="' + esc(f == null ? '' : f) + '" style="max-width:10em;text-align:right" autocomplete="off"></td>' +
        '<td class="num"><input id="b-cn-' + i + '" data-bsid="' + esc(p.staff_id) + '" data-bk="cnt" inputmode="numeric" aria-label="' + esc(p.name) + ' さんの過去12か月の他所の回の数" value="' + esc(n == null ? '' : n) + '" style="max-width:5em;text-align:right" autocomplete="off"></td>') + '</tr>';
    });
    h += '</tbody></table></div></details>';
    /* 計算の結果 */
    var list = bonusItems();
    if (!list.length) return h + '<div class="cd empty">' + (fz ? '確定した明細がありません。' : 'まだ計算していません。賞与額を入れて「計算する」を押してください。') + '</div>';
    var t = bonusTotals(list);
    h += '<div class="cd"><h2>計算の結果' + (bCalc && !fz ? '（まだ保存していません）' : '') + '</h2><div class="sumbar"><div>人数<b>' + esc(t.n) + ' 人</b></div><div>総支給の合計<b>' + esc(yen(t.gross)) + ' 円</b></div><div>控除の合計<b>' + esc(yen(t.deduct)) + ' 円</b></div><div>差引の合計<b>' + esc(yen(t.net)) + ' 円</b></div><div>警告<b>' + esc(t.warn) + ' 件</b></div></div>';
    var B = (window.PayrollCalc && window.PayrollCalc.BONUS_BLOCK) || {};
    list.forEach(function (it) {
      var w = arr(it.warns), stop = w.some(function (x) { return x && B[x.code]; });
      h += '<details class="bit"><summary class="row"><span class="nm"><b>' + esc(it.name) + '</b></span><span class="num">総支給 ' + esc(yen(it.gross)) + '</span><span class="num">控除 ' + esc(yen(it.deduct)) + '</span><span class="num">差引 <b>' + esc(yen(it.net)) + '</b></span>' +
        (stop ? '<span class="tag ng">⛔ 確定できない警告</span>' : (w.length ? '<span class="tag warn">⚠ 警告 ' + esc(w.length) + '</span>' : '<span class="tag ok">✓</span>')) + '</summary>';
      if (w.length) h += '<div class="band ' + (stop ? 'ng' : 'warn') + '"><ul>' + w.map(function (x) { return '<li>' + (B[x.code] ? '⛔ ' : '⚠ ') + esc(x.msg || x.code) + '</li>'; }).join('') + '</ul></div>';
      h += '<div class="split"><div class="tw">' + linesTable(arr(it.lines).filter(function (l) { return l && l.sec === 'pay'; }), '支給') + '</div><div class="tw">' + linesTable(arr(it.lines).filter(function (l) { return l && l.sec === 'deduct'; }), '控除') + '</div></div>' +
        '<p class="help">標準賞与額 健康保険 ' + esc(yen(obj(it.std).health)) + ' 円・厚生年金 ' + esc(yen(obj(it.std).pension)) + ' 円／課税対象額 ' + esc(it.tax_base != null ? yen(it.tax_base) : (it.T != null ? yen(it.T) : '—')) + ' 円' +
        (it.rate != null ? '／率 ' + esc(it.rate) + '%' : (it.taxMethod ? '／月額表の方法' : '')) + '</p></details>';
    });
    h += '</div>';
    h += bonusCmpHtml();
    if (fz) h += bonusYtdHtml();
    /* 明細・振込・CSV（確定した回だけ。明細の見本と印刷は下書きでも出す＝紙に「下書き（確定前）」） */
    var saved = (fz ? bb.items : (bDirty ? [] : bb.items)).filter(function (it) { return num(it.gross) > 0; });   /* 総支給0の人は明細・振込・CSV に出さない（仮置き） */
    if (saved.length) {
      if (!bSlipSid || !saved.some(function (it) { return it.staff_id === bSlipSid; })) bSlipSid = saved[0].staff_id;
      var cur = saved.filter(function (it) { return it.staff_id === bSlipSid; })[0];
      h += '<div class="cd"><h2>賞与明細・振込・書き出し</h2>' + (fz ? '' : '<div class="band warn">⚠ まだ確定していません。紙にも「下書き（確定前）」と出ます。振込データと CSV は確定してから出せます。</div>') +
        '<div class="row"><label for="b-who">職員</label><select id="b-who">' + saved.map(function (it) { return '<option value="' + esc(it.staff_id) + '"' + (it.staff_id === bSlipSid ? ' selected' : '') + '>' + esc(it.name) + '</option>'; }).join('') + '</select>' +
        '<button type="button" class="btn" data-act="b-print-one">この人の明細を印刷</button><button type="button" class="btn pri" data-act="b-print-all">全員分を印刷（' + esc(saved.length) + '枚）</button></div>';
      if (fz) {
        h += '<div class="row">' + (bonusCfgOf().zengin_enabled === true ? '<button type="button" class="btn pri" data-act="b-zengin"' + (X() ? '' : ' disabled') + '>振込データ（全銀形式・賞与）</button>' : '') +
          '<button type="button" class="btn" data-act="b-shoyo">賞与支払届に写す値の CSV</button></div>';
        if (bonusCfgOf().zengin_enabled !== true) h += '<p class="help">振込データ（全銀形式）は、管理者が「設定」の「振込データ（全銀形式）の書き出しを使う」に印を入れるまで出しません。</p>';
        var w2 = bonusTransferWant(saved);
        h += '<p class="help">振込する分（口座あり・差引が0より大きい人）: ' + esc(yen(w2.total)) + ' 円・' + esc(w2.parts) + ' 件。振込指定日は支給日（' + esc(jdate(run.pay_date)) + '）です。CSV には個人番号・基礎年金番号は入れません。</p>' +
          '<div class="band warn"><b>書き出したファイルの扱い</b><ul><li>ファイルはこのパソコンの「ダウンロード」フォルダに入ります。氏名と金額（振込データは口座の番号も）が入っています。</li><li>使い終わったら、Finder の「ダウンロード」でそのファイルを選び、ごみ箱へ入れて「ごみ箱を空にする」まで行ってください。</li><li>メール・チャット・共有のフォルダには入れないでください。書き出したことは記録に残ります。</li></ul></div>';
      }
      h += '</div>' + bonusSlipHtml(cur, false);
    }
    return h;
  }
  /* 賞与の画面の操作（bind の click から呼ぶ） */
  function bonusAct(a, b) {
    if (a === 'b-reload') { if (bonusDirty()) { ask('保存していない賞与の入力があります。捨てて読み直しますか？').then(function (ok) { if (ok) { bErr = null; bonusLoad(false); } }); return; } bErr = null; bonusLoad(false); }
    else if (a === 'b-new') bonusNew();
    else if (a === 'b-new-go') bonusNewGo(b);
    else if (a === 'b-open') bonusOpen(b.getAttribute('data-bid'));
    else if (a === 'b-list') { if (bonusDirty()) { ask('保存していない賞与の入力があります。捨てて一覧へ戻りますか？').then(function (ok) { if (ok) { bSel = null; bonusClear(); bonusLoad(false); } }); return; } bSel = null; bonusClear(); bonusLoad(false); }
    else if (a === 'b-compute') bonusCompute(false);
    else if (a === 'b-bulk') bonusBulk();
    else if (a === 'b-one') bonusComputeRow(b.getAttribute('data-bsid'));
    else if (a === 'b-save') bonusSave(b);
    else if (a === 'b-confirm') bonusOpenConfirm();
    else if (a === 'b-confirm-go') bonusConfirmGo(b);
    else if (a === 'b-unconfirm') bonusOpenUnconfirm();
    else if (a === 'b-unconfirm-go') bonusUnconfirmGo(b);
    else if (a === 'b-delete') bonusDelete(b);
    else if (a === 'b-cfg-save') bonusCfgSave(b);
    else if (a === 'b-cfg-fill') bonusCfgFill();
    else if (a === 'b-print-one') bonusPrint(bb.items.filter(function (it) { return it.staff_id === bSlipSid && num(it.gross) > 0; }));
    else if (a === 'b-print-all') bonusPrint(bb.items.filter(function (it) { return num(it.gross) > 0; }));
    else if (a === 'b-zengin') bonusZengin(b);
    else if (a === 'b-shoyo') bonusShoyo(b);
    else if (a === 'b-cmp-clear') { bCmp = null; paint(); }
    else if (a === 'b-ytd-put') bonusYtdPut(b);
    else if (a === 'b-ytd-del') bonusYtdDel(b);
  }
  /* 入力欄はメモリ（bIn・bCfgIn）にだけ写す。描き直さない（打っている欄の手元を失わない）。前月の給与の選びを変えた時だけ描き直す */
  function bonusBind() {
    /* 回の設定の開け閉めを覚える（描き直しで閉じない） */
    document.addEventListener('toggle', function (e) { if (e.target && e.target.id === 'b-cfg') bCfgOpen = !!e.target.open; }, true);
    /* まとめて入れるの欄は、打った・選んだ時にメモリへ写す（描き直しで前の値に戻さない・反証レビュー 2026-11-28） */
    function bulkSync(e) { var el = e.target, id = el && el.id; if (id === 'b-bulk-mode') bBulk.mode = String(el.value || 'flat'); else if (id === 'b-bulk-v') bBulk.v = String(el.value || ''); else if (id === 'b-bulk-over') bBulk.over = !!el.checked; }
    document.addEventListener('input', bulkSync, true);
    document.addEventListener('change', bulkSync, true);
    document.addEventListener('input', function (e) {
      var el = e.target, k = el && el.getAttribute && el.getAttribute('data-bk'), sid = el && el.getAttribute('data-bsid');
      if (!k || !bb || tab !== 'bonus') return;
      if (k === 'amt' || k === 'pP') { bIn[sid] = bIn[sid] || { amt: '', pm: '', pP: '', psrc: 'freee' }; bIn[sid][k] = String(el.value || ''); bDirty = true; }
      else if ((k === 'fy' || k === 'cnt') && bCfgIn) { bCfgIn[k][sid] = String(el.value || ''); if (!bCfgDirty) { bCfgDirty = true; var sb = document.querySelector('[data-act="b-cfg-save"]'); if (sb) sb.disabled = false; } }
    }, true);
    document.addEventListener('change', function (e) {
      var el = e.target, k = el && el.getAttribute && el.getAttribute('data-bk'), sid = el && el.getAttribute('data-bsid');
      if (el && el.id === 'b-who') { bSlipSid = el.value; paint(); return; }
      if (fileStray(el)) return;   /* 今の画面に欄が無い時に届いた選びは使わない（2026-11-27） */
      if (el && el.id === 'b-cmpfile') { if (tab === 'bonus') bonusCmpFile(el.files && el.files[0]); el.value = ''; return; }
      if (!k || !bb || tab !== 'bonus') return;
      if (k === 'pm' || k === 'psrc') { bIn[sid] = bIn[sid] || { amt: '', pm: '', pP: '', psrc: 'freee' }; bIn[sid][k] = String(el.value || ''); bDirty = true; if (k === 'pm') { paint(); var f = $(el.id.replace('b-pm-', 'b-pp-')) || $(el.id); if (f) f.focus(); } }
      else if (k === 'months' && bCfgIn) { bCfgIn.months = el.value === '12' ? '12' : '6'; bCfgDirty = true; paint(); }
    }, true);
  }

  /* ── 職員の給与設定 ── */
  var PAY_TYPE = { monthly: '月給', hourly: '時給', daily: '日給', board: '役員報酬' };
  function missingOf(p) {
    var d = p.data, ins = obj(d.ins), m = [];
    if (p.none) return ['給与の設定'];
    if (d.exclude === true) return m;
    if (!PAY_TYPE[d.pay_type]) m.push('給与形態');
    else if (d.pay_type === 'board' ? !num(d.board_pay) : !num(d.base)) m.push(d.pay_type === 'hourly' ? '時給' : d.pay_type === 'daily' ? '日給' : d.pay_type === 'board' ? '役員報酬' : '基本給');
    if (!isDate(d.birth_date)) m.push('生年月日');
    if (obj(ins.health).on && !num(obj(ins.health).std)) m.push('健保の標準報酬');
    if (obj(ins.pension).on && !num(obj(ins.pension).std)) m.push('厚年の標準報酬');
    if (!obj(d.tax).col) m.push('源泉の区分');
    if (!bankText(p.bank_last4)) m.push('口座');
    return m;
  }
  function profileHtml() {
    var h = '';
    if (isAcctAdmin()) h += importHtml();   /* freee の取り込みはアカウントの管理者だけ（p: の人を作れるため・統合 0226 でも変えない） */
    h += '<div class="cd"><h2>職員の給与設定</h2><p class="help">' + (cfg().mid_change === true ? '設定の変更は、月分の期間の初日か、期間の途中の改定日から効きます（改定日の前日までを前の版、改定日からを新しい版で数えて1つの給与にします）。' : '設定の変更は、月分の期間の初日から効きます（期間の途中の昇給などは、その月だけの調整で払います）。') + '口座は下4桁だけを出します。</p>';
    /* 項目を選んで書き出す（2026-11-28・選んだ項目はこの画面の中だけ・端末に残さない） */
    if (bs.profiles.some(function (p) { return !p.none; })) h += '<div class="row"><button type="button" class="btn" data-act="empcsv">項目を選んで書き出す（CSV）</button></div>';
    if (!bs.profiles.length) return h + '<p class="empty">職員がいません。給与の名簿・シフトの職員を確かめてください。</p></div>';
    h += '<div class="tw"><table><thead><tr><th>氏名</th><th>形態</th><th class="num">基本給・時給など</th><th>標準報酬（健保／厚年）</th><th>源泉</th><th>口座</th><th>抜け</th><th>操作</th></tr></thead><tbody>';
    bs.profiles.forEach(function (p) {
      var d = p.data, ins = obj(d.ins), tx = obj(d.tax), miss = missingOf(p);
      h += '<tr><td class="nm">' + esc(p.name) + (d.exclude === true ? ' <span class="tag">計算から外す</span>' : '') + (p.none ? ' <span class="tag warn">給与の設定なし</span>' : '') +
        /* 遅刻・早退の控除の札は月給の人だけ（計算が月給だけに効くため・反証レビュー 2026-12-19） */
        (d.pay_type !== 'monthly' ? '' : d.late_deduct === 'on' ? ' <span class="tag">遅刻早退の控除：する</span>' : d.late_deduct === 'off' ? ' <span class="tag">遅刻早退の控除：しない</span>' : '') + '</td><td>' + esc(PAY_TYPE[d.pay_type] || '—') + '</td><td class="num">' + esc(d.pay_type === 'board' ? yen(d.board_pay) : (d.base != null ? yen(d.base) : '—')) + '</td>' +
        '<td>' + esc((obj(ins.health).std ? yen(ins.health.std) : '—') + '／' + (obj(ins.pension).std ? yen(ins.pension.std) : '—')) + '</td><td>' + esc(tx.col === 'kou' ? '甲・扶養' + num(tx.dependents) : tx.col === 'otsu' ? '乙' : tx.col === 'none' ? 'なし' : '—') + ((tx.col === 'kou' || tx.col === 'otsu') && tx.dependents_checked !== true ? ' <span class="tag warn">⚠ 扶養が未確認</span>' : '') + (d.fixed_ot && typeof d.fixed_ot === 'object' && d.fixed_ot.checked !== true ? ' <span class="tag warn">⚠ 固定残業の時間が未確認</span>' : '') + '</td>' +
        '<td>' + esc(bankText(p.bank_last4) || '—') + '</td><td>' + (miss.length ? '<span class="tag ng">⚠ 抜け：' + esc(miss.join('・')) + '</span>' : '<span class="tag ok">✓ なし</span>') + '</td>' +
        '<td class="nm"><button type="button" class="btn" data-act="prof" data-sid="' + esc(p.staff_id) + '">直す</button> <button type="button" class="btn" data-act="bank" data-sid="' + esc(p.staff_id) + '">口座</button></td></tr>';
    });
    return h + '</tbody></table></div></div>';
  }
  /* ── 従業員の項目を選んで書き出す（PayrollExport.empCsv・2026-11-28）。選んだ項目はメモリだけ（端末に残さない・開いていたタブだけを残す決まり） ── */
  var empSel = null;
  var EMP_DEF = ['code', 'name', 'pay_type', 'base', 'health_std', 'pension_std'];
  function empCols() { var x = X(); return x && typeof x.empColumns === 'function' ? x.empColumns(bs.allowances, bs.profiles) : []; }
  function openEmpCsv() {
    /* 書き出したことは月分の給与の回に記録するので、回の無い月分では先に知らせる（反証レビュー 2026-11-28・仮置き） */
    if (!bs.run) { say(ymText(ym) + 'の給与の回がまだ無いので、書き出したことを記録できません。「今月の給与」で一度計算して保存してから押してください（前の月分に切り替えても書き出せます）。'); return; }
    var cols = empCols(); if (!cols.length) { say('書き出しの部品を読み込めませんでした。ページを読み込み直してください。'); return; }
    var sel = empSel || EMP_DEF, groups = [], byG = {};
    cols.forEach(function (c) { if (!byG[c.group]) { byG[c.group] = []; groups.push(c.group); } byG[c.group].push(c); });
    var h = '<p>書き出す項目に✔︎を付けてください（左上から順に列になります）。口座は書き出しません。</p>' +
      '<div class="row"><button type="button" class="btn" data-act="empcsv-all">すべて選ぶ</button><button type="button" class="btn" data-act="empcsv-none">すべて外す</button></div>' +
      '<div class="band warn" id="empcsv-msg" role="alert" hidden></div>';
    groups.forEach(function (g) {
      h += '<fieldset><legend>' + esc(g) + '</legend><div class="row">' + byG[g].map(function (c) {
        return '<label class="chk"><input type="checkbox" data-empcol="' + esc(c.key) + '"' + (sel.indexOf(c.key) >= 0 ? ' checked' : '') + '> ' + esc(c.label) + '</label>';
      }).join(' ') + '</div></fieldset>';
    });
    h += '<p class="help">' + esc(ymText(ym)) + 'の画面の設定（その月分の期間の初日に効く版）を書き出します。住民税はこの月分の給与で引く額（支給日の月の額）です。回数・時間で額が変わる手当は単価を出します。CSV には氏名と金額が入ります。使い終えたら、Finder の「ダウンロード」でそのファイルを選び、ごみ箱へ入れて「ごみ箱を空にする」まで行ってください。書き出したことは記録に残ります。</p>';
    openDlg('項目を選んで書き出す', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="empcsv-go">書き出す</button>');
  }
  function empChecks() { return Array.prototype.slice.call(document.querySelectorAll('#p-dlg input[data-empcol]')); }
  function empCsvGo(btn) {
    var x = X(); if (busy || !x || typeof x.empCsv !== 'function') return;
    var keys = empChecks().filter(function (e) { return e.checked; }).map(function (e) { return e.getAttribute('data-empcol'); });
    var msg = document.getElementById('empcsv-msg');
    if (!keys.length) { if (msg) { msg.hidden = false; msg.textContent = '書き出す項目を1つ以上選んでください。'; } return; }
    if (msg) msg.hidden = true;
    empSel = keys;
    /* 住民税は計算と同じく支給日の月の額・事業所は名前で（反証レビュー 2026-11-28） */
    var pd = payDate(), oc = plCtx([]);
    var res = x.empCsv({ ym: ym, taxYm: isDate(pd) ? pd.slice(0, 7) : ym, profiles: bs.profiles, staffInfo: bs.staff_info, defs: bs.allowances, keys: keys,
      officeName: function (code) { try { return (oc && oc.officeName(code)) || code; } catch (e) { return code; } } });
    if (!res || res.ok === false) { say('書き出す項目を1つ以上選んでください。'); return; }
    var done = hold(btn, '作っています…'), my = ym, mg = maskGen, pg = pinGen;
    rpc('payroll_export_log', { p_ym: ym, p_kind: 'csv' }).then(function (r) {
      done();
      /* 待つ間に月分を変えた・金額を隠した・鍵の画面や覆いに変わった時は書き出さない（反証レビュー 2026-11-28） */
      if (my !== ym || masked || view !== 'app' || mg !== maskGen || pg !== pinGen) { res = null; return; }
      if (r && r.ok === false && r.error === 'norun') { say(ymText(ym) + 'の給与の回がまだ無いので、書き出したことを記録できません。「今月の給与」で一度計算して保存してから押してください。'); return; }
      okOr(r);
      download(res); res = null;
      closeDlg();
      toast('職員の項目の CSV を書き出しました（' + keys.length + '項目・ダウンロードのフォルダ）');
    }).catch(function (e) { done(); fail(e, '職員の項目の書き出し'); });
  }
  function fiscalMonths() {
    var pd = payDate() || (ym + '-01'), y = +pd.slice(0, 4), m = +pd.slice(5, 7), s = m >= 6 ? y : y - 1, out = [];
    for (var i = 0; i < 12; i++) out.push(shiftYm(s + '-06', i));
    return out;
  }
  function inp(id, label, val, attrs) { return '<label for="' + esc(id) + '">' + esc(label) + '</label><input id="' + esc(id) + '" value="' + esc(val == null ? '' : val) + '" autocomplete="off"' + (attrs || '') + '>'; }
  function chk(id, label, on) { return '<label><input type="checkbox" id="' + esc(id) + '"' + (on ? ' checked' : '') + '> ' + esc(label) + '</label>'; }
  function sel(id, label, val, opts) { return '<label for="' + esc(id) + '">' + esc(label) + '</label><select id="' + esc(id) + '">' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(val == null ? '' : val) === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>'; }
  var NUMA = ' inputmode="numeric"';
  /* 改定の履歴（2026-12-21 事務職員の要望・推奨案で仮置き）: 窓を開く前に、その人の版を中身つきで読む（統合 0243 の payroll_profile_hist）。
     読めない時（古い DB・通信）は今までの窓（期間の初日の版から・履歴は日付だけ）で開く。読んだ版はメモリだけ（窓の間） */
  function openProfile(sid) {
    var p = profOf(sid); if (!p) return;
    var my = gen;
    rpc('payroll_profile_hist', { p_staff_id: sid }).then(function (r) {
      return r && r.ok === true ? arr(r.versions).filter(function (x) { return x && isDate(x.effective_from) && x.data && typeof x.data === 'object'; }) : null;
    }, function (e) { if (!(e && e.code === '42501')) note('改定の履歴', e); return null; }).then(function (hv) {
      if (my !== gen || masked || view !== 'app' || !profOf(sid)) return;
      openProfileNow(sid, hv);
    });
  }
  /* 版の要点（「時給1,100円」など）。金額は画面の中だけ */
  function payBrief(dt) {
    dt = obj(dt);
    var t = { monthly: '月給', hourly: '時給', daily: '日給', board: '役員報酬' }[dt.pay_type] || '給与形態なし';
    var v = dt.pay_type === 'board' ? dt.board_pay : dt.base;
    var al = arr(dt.allowances).filter(function (a) { return a && a.code && a.amount != null && num(a.amount) > 0; }).map(function (a) {
      var def = arr(bs && bs.allowances).filter(function (x) { return x.code === a.code; })[0];
      return ((def && def.name) || a.code) + ' ' + yen(num(a.amount)) + '円';
    });
    return t + (v != null && v !== '' ? ' ' + yen(num(v)) + '円' : '') + (al.length ? '（' + al.join('・') + '）' : '');
  }
  function openProfileNow(sid, hv) {
    var p = profOf(sid); if (!p) return;
    var p0x = period(), midOn = cfg().mid_change === true, base = null;
    /* 期間の途中の改定を使う時は、この月分の末日までに始まるいちばん新しい版から始める（途中の版を直す時にその版の中身が出る） */
    if (hv && midOn && p0x) base = hv.filter(function (x) { return x.effective_from <= p0x.to; })[0] || null;
    if (base && base.effective_from === p.effective_from) base = null;
    var d = base ? obj(base.data) : p.data, ins = obj(d.ins), tx = obj(d.tax), cm = obj(d.commute), rt = obj(d.resident_tax), rc = obj(d.resident_city), p0 = period();
    var froms = p0 ? [p0.from, addDay(p0.to, 1)] : [];
    var gLate = cfg().late_deduct !== false;   /* 全体の設定（設定のタブの「遅刻・早退の控除をする」・計算の fillSettings と同じ既定） */
    var h = '<p>' + esc(p.name) + ' さん（今の版: ' + esc(p.effective_from ? md(p.effective_from) + 'から' : 'まだありません') + (base ? '・下の欄は ' + md(base.effective_from) + ' からの版' : '') + '）</p>';
    h += '<fieldset><legend>いつから</legend><div class="kv">' + sel('f-from', '設定を変える日（期間の初日）', froms[0], froms.map(function (f, i) { return [f, jdate(f) + (i === 0 ? '（この月分から）' : '（次の月分から）')]; })) +
      (midOn ? inp('f-fromd', '期間の途中の日から（改定日・使う時だけ）', '', ' type="date"') : '') + '</div>' +
      (midOn ? '<p class="help">期間の途中の日を入れると、その日からの版になります（上の「設定を変える日」より先に使います）。その月分は、改定日の前日までを前の版、改定日からを新しい版で数えて1つの給与にします。先の日付も入れておけます。確定した月分の途中の日は選べません。</p>' : '') + '</fieldset>';
    /* 改定の履歴（新しい順・「◯月◯日〜 時給◯円」） */
    if (hv && hv.length) {
      var today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
      h += '<fieldset><legend>改定の履歴（新しい順）</legend><ul class="help" style="margin:0;padding-left:1.2em">' + hv.map(function (x) {
        return '<li>' + esc(jdate(x.effective_from).replace(/^\d{4}年/, x.effective_from.slice(0, 4) === today.slice(0, 4) ? '' : '$&')) + '〜 ' + esc(payBrief(x.data)) + (x.effective_from > today ? '（これから）' : '') + '</li>';
      }).join('') + '</ul></fieldset>';
    }
    h += '<fieldset><legend>給与</legend><div class="kv">' + sel('f-type', '給与形態', d.pay_type, [['', '（選ぶ）'], ['monthly', '月給'], ['hourly', '時給'], ['daily', '日給'], ['board', '役員報酬']]) +
      inp('f-base', '基本給・時給・日給（円）', d.base, NUMA) + inp('f-board', '役員報酬（円）', d.board_pay, NUMA) +
      inp('f-amh', '月平均所定労働時間', d.avg_month_hours, ' inputmode="decimal"') + inp('f-amd', '月平均所定労働日数', d.avg_month_days, ' inputmode="decimal"') + inp('f-dh', '1日の所定時間（日給）', d.day_hours, ' inputmode="decimal"') +
      /* 遅刻・早退の控除を人ごとに決める（統合 0235・代表者の決定 2026-12-19・欄の位置と文は仮置き）。窓は給与形態を変えても描き直さないので、欄はいつも出して月給だけに効くと添える */
      sel('f-late', '遅刻・早退の控除', d.late_deduct === 'on' || d.late_deduct === 'off' ? d.late_deduct : '', [['', '全体の設定に従う（いまは ' + (gLate ? 'する' : 'しない') + '）'], ['on', 'する'], ['off', 'しない']]) + '</div>' +
      '<p class="help">遅刻・早退の控除は月給の人だけに効きます（時給・日給・役員報酬の人からは引きません）。「全体の設定に従う」は、設定のタブの「遅刻・早退の控除をする」のとおりにします。</p>';
    var pays = bs.allowances.filter(function (a) { return a.sec === 'pay' && !a.hidden; }), deds = bs.allowances.filter(function (a) { return a.sec === 'deduct' && !a.hidden; });
    function amtOf(list, code) { var x = arr(list).filter(function (a) { return a && a.code === code; })[0]; return x ? x.amount : ''; }
    /* 勤怠の手当（kt_・2026-12-08）は額を勤怠の設定の単価で数えるので金額の欄を出さず、下の月の上限の欄だけを出す（欄の番号は pays の並びのまま） */
    var amtPays = pays.map(function (a, i) { return { a: a, i: i }; }).filter(function (o) { return !isKtDef(o.a); });
    if (amtPays.length) h += '<p class="help">手当（月の額・空欄は無し）</p><div class="kv">' + amtPays.map(function (o) { return inp('f-al' + o.i, o.a.name || o.a.code, amtOf(d.allowances, o.a.code), NUMA); }).join('') + '</div>';
    /* 回数・日数・時間で額が決まる手当の月の上限（統合 0146・freee の通勤手当（日額・月の上限）を写す・2026-11-28・欄の位置と文は仮置き） */
    function capOf(code) { var x = arr(d.allowances).filter(function (a) { return a && a.code === code; })[0]; return x && x.cap != null ? x.cap : ''; }
    var ktPays = pays.map(function (a, i) { return { a: a, i: i }; }).filter(function (o) { return isKtDef(o.a); });
    if (ktPays.length) h += '<p class="help">勤怠の手当（額は勤怠管理の設定の単価で数えます）</p><div class="kv">' + ktPays.map(function (o) { return inp('f-alk' + o.i, (o.a.name || o.a.code) + 'の月の上限（円・空は上限なし）', capOf(o.a.code), NUMA); }).join('') + '</div>';
    var capPays = pays.map(function (a, i) { return { a: a, i: i }; }).filter(function (o) { return (o.a.calc || 'fixed') !== 'fixed' && !isKtDef(o.a); });
    if (capPays.length) h += '<p class="help">月の上限（回数・日数・時間で額が決まる手当だけ。上の額は単価。空欄は上限なし）</p><div class="kv">' + capPays.map(function (o) { return inp('f-alc' + o.i, (o.a.name || o.a.code) + 'の月の上限（円）', capOf(o.a.code), NUMA); }).join('') + '</div>';
    if (deds.length) h += '<p class="help">固定の控除（月の額・空欄は無し）</p><div class="kv">' + deds.map(function (a, i) { return inp('f-de' + i, a.name || a.code, amtOf(d.deductions, a.code), NUMA); }).join('') + '</div>';
    h += '<div class="kv">' + inp('f-cm', '通勤手当（月の額・円）', cm.monthly, NUMA) + sel('f-cmm', '通勤の手段', cm.means, [['', '（選ぶ）'], ['public', '公共交通'], ['car', '車・自転車'], ['mixed', '併用']]) + inp('f-cmd', '片道の距離（km）', cm.distance_km, ' inputmode="decimal"') +
      inp('f-cmp', '駐車場の料金（本人が負担・月・円）', cm.parking_monthly, NUMA) + '</div>' +
      '<p class="help">駐車場の料金は、車・自転車で片道2km以上の人だけ、令和8年4月1日以後に払う分の非課税の上限に月5,000円まで足します（空欄は無し）。</p>';
    /* 固定残業代（手当・含む時間（分）・確かめた）。手当を選ばなければ固定残業代なし（代表者の決定 2026-11-19・欄の位置は仮置き） */
    var fo = obj(d.fixed_ot);
    h += '<p class="help">固定残業代（手当に含む時間外の分。含む分を時間外から先に引き、超えた分だけを残業代として払います）</p><div class="kv">' +
      sel('f-fot', '固定残業代の手当', fo.allowance_code || '', [['', '（なし）']].concat(pays.map(function (a) { return [a.code, a.name || a.code]; }))) +
      inp('f-fotmin', '含む時間（分）', fo.covered_min, NUMA) + '</div>' + chk('f-fotok', '含む時間を確かめた（freee の画面か雇用契約書で）', fo.checked === true) + '</fieldset>';
    h += '<fieldset><legend>本人</legend><div class="kv">' + inp('f-birth', '生年月日', d.birth_date, ' type="date"') + sel('f-gender', '性別（賃金台帳）', d.gender === 'male' ? 'M' : d.gender === 'female' ? 'F' : d.gender, [['', '（選ぶ）'], ['M', '男'], ['F', '女']]) +
      inp('f-entry', '入社日', d.entry_date, ' type="date"') + inp('f-retire', '退職日', d.retire_date, ' type="date"') +
      inp('f-emp', '従業員番号（freee の番号）', d.freee_emp_num, ' maxlength="20" spellcheck="false" autocapitalize="characters"') + '</div>' +
      '<p class="help">従業員番号は freee の明細と比べる時の結び付けに使います。freee に登録の無い人（契約社員など）は ' + esc(EXC()) + ' で始まる番号（例 ' + esc(EXC()) + '01）を入れてください。freee に登録の無い人として、比べる対象から外して人数だけ数えます。</p></fieldset>';
    h += '<fieldset><legend>社会保険・雇用保険</legend><div class="row">' + chk('f-h-on', '健康保険に入る', obj(ins.health).on) + chk('f-p-on', '厚生年金に入る', obj(ins.pension).on) + chk('f-e-on', '雇用保険に入る', obj(ins.emp).on) + chk('f-care-ex', '介護保険の対象外', ins.care_exempt === true) + '</div>' +
      '<div class="kv">' + inp('f-h-std', '健保の標準報酬月額（円）', obj(ins.health).std, NUMA) + inp('f-p-std', '厚年の標準報酬月額（円）', obj(ins.pension).std, NUMA) + '</div></fieldset>';
    h += '<fieldset><legend>税</legend><div class="kv">' + sel('f-col', '源泉の区分', tx.col, [['', '（選ぶ）'], ['kou', '甲欄'], ['otsu', '乙欄'], ['none', '対象外']]) + inp('f-deps', '扶養親族等の数', tx.dependents, NUMA) + '</div>' + chk('f-depok', '甲乙・扶養の数を確かめた（freee の画面か本人の申告書で）', tx.dependents_checked === true) +
      '<p class="help">住民税（特別徴収・月の額）</p><div class="kv">' + fiscalMonths().map(function (m, i) { return inp('f-rt' + i, (+m.slice(5)) + '月（' + m.slice(0, 4) + '年）', rt[m], NUMA); }).join('') + '</div>' +
      '<div class="kv">' + inp('f-rc-name', '住民税の納め先（市町村の名前）', rc.name, ' maxlength="40"') + inp('f-rc-code', '納め先の団体コード（6桁・任意）', rc.code, ' inputmode="numeric" maxlength="6" spellcheck="false"') + '</div>' +
      '<p class="help">納め先は、今月の給与の「住民税の振込」で市町村ごとに合計を出すのに使います（住民税の決定通知書の市町村）。</p></fieldset>';
    h += '<fieldset><legend>そのほか</legend><div class="row">' + chk('f-noatt', '勤怠を使わない（役員・固定給）', d.no_attendance === true) + chk('f-excl', '計算から外す（休職・支給なし）', d.exclude === true) + '</div></fieldset>';
    h += '<div class="kv"><label for="f-reason">直す理由（必ず書く）</label><input id="f-reason" maxlength="200" autocomplete="off"></div>';
    var hist = p.versions;
    h += '<h3 style="font-size:16px">履歴（設定の版）</h3>' + (hist.length ? '<div class="tw"><table><thead><tr><th>いつから</th><th class="num">直した回数</th><th>最後に直した日時</th><th>直した人</th><th>理由</th></tr></thead><tbody>' + hist.map(function (x) { return '<tr><td>' + esc(jdate(x.effective_from)) + '</td><td class="num">' + esc(x.rev) + '</td><td>' + esc(at(x.updated_at)) + '</td><td>' + esc(x.updated_by || '') + '</td><td>' + esc(x.reason || '') + '</td></tr>'; }).join('') + '</tbody></table></div><p class="help">だれがいつ・なぜ直したかは、管理者が「設定」のタブの「操作の記録」で見られます。</p>' : '<p class="help">履歴はまだありません。</p>');
    openDlg('職員の給与設定を直す', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="prof-go">保存する</button>', { mode: 'prof', sid: sid, pays: pays, deds: deds, months: fiscalMonths(), dirtyCheck: true, base: base ? obj(base.data) : null, baseFrom: base ? base.effective_from : null, hist: hv || [] });
  }
  function v(id) { var e = $(id); return e ? String(e.value || '').trim() : ''; }
  /* freee に登録の無い人の従業員番号の頭（payroll-freee-slips.js の EXCLUDE_PREFIX・部品が無ければ 'A9'） */
  function EXC() { var f = window.PayrollFreeeSlips; return f && typeof f.EXCLUDE_PREFIX === 'string' ? f.EXCLUDE_PREFIX : 'A9'; }
  function on(id) { var e = $(id); return !!(e && e.checked); }
  /* 全角の数字・小数点を半角へ（「２７」「２．５」も受ける・2026-11-24） */
  function han(x) { return String(x == null ? '' : x).replace(/[０-９．]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); }); }
  function nOr(id, keep) { var s = han(v(id)).replace(/[,，\s円]/g, ''); if (s === '') return keep === undefined ? null : keep; return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; }
  function profGo(btn) {
    var c = dlgCtx, p = c && profOf(c.sid); if (!p) return;
    var reason = v('f-reason'); if (!reason) { say(NG.reason); return; }
    var bad = [];
    function n(id, label) { var x = nOr(id); if (x !== x) bad.push(label); return x; }
    /* 今の data を写してから上書きする（画面に無い項目・知らない項目を消さない） */
    var d = JSON.parse(JSON.stringify(c.base || p.data));   /* 途中の版から開いた時はその版の中身（2026-12-21） */
    d.pay_type = v('f-type');
    if (!d.pay_type) { say('給与形態を選んでください。'); return; }
    d.base = n('f-base', '基本給'); d.board_pay = n('f-board', '役員報酬');
    d.avg_month_hours = n('f-amh', '月平均所定労働時間'); d.avg_month_days = n('f-amd', '月平均所定労働日数'); d.day_hours = n('f-dh', '1日の所定時間');
    /* 遅刻・早退の控除（統合 0235）: 「する」「しない」を選んだ時だけ on・off を送り、「全体の設定に従う」は鍵ごと外す（DB は null を断る・0235 より前の DB は知らない鍵を断るので、触っていない人には足さない） */
    var ldIn = v('f-late');
    if (ldIn === 'on' || ldIn === 'off') d.late_deduct = ldIn; else delete d.late_deduct;
    var keepA = arr(d.allowances).filter(function (a) { return !c.pays.some(function (x) { return x.code === a.code; }); });
    c.pays.forEach(function (a, i) {
      /* 勤怠の手当（kt_・2026-12-08）: 上限を入れた時だけ { code, amount: 0, cap } を残す。空にした時は行を外す（上の keepA で外してある）。額は計算で使わない */
      if ($('f-alk' + i)) {
        var kc = n('f-alk' + i, (a.name || a.code) + 'の月の上限');
        if (kc != null && kc === kc) {
          if (kc % 1 || kc < 0) bad.push((a.name || a.code) + 'の月の上限（円・0以上の整数）');
          var kold = arr(p.data.allowances).filter(function (o) { return o.code === a.code; })[0];
          keepA.push(Object.assign({}, kold || {}, { code: a.code, amount: 0, cap: kc }));
        }
        return;
      }
      var x = n('f-al' + i, a.name || a.code); if (x != null && x === x) { var old = arr(p.data.allowances).filter(function (o) { return o.code === a.code; })[0]; var row = Object.assign({}, old || {}, { code: a.code, amount: x });
      /* 月の上限は、欄がある手当で、入れた時と前に値があった時だけ送る（空の人に鍵を足さない・統合 0146 より前の DB は知らない鍵を断るため） */
      if ($('f-alc' + i)) { var cx = n('f-alc' + i, (a.name || a.code) + 'の月の上限'); if (cx != null && cx === cx && cx % 1) bad.push((a.name || a.code) + 'の月の上限（円・整数）'); if (cx != null) row.cap = cx; else if ('cap' in row) row.cap = null; }
      keepA.push(row); } });
    d.allowances = keepA;
    var keepD = arr(d.deductions).filter(function (a) { return !c.deds.some(function (x) { return x.code === a.code; }); });
    c.deds.forEach(function (a, i) { var x = n('f-de' + i, a.name || a.code); if (x != null && x === x) keepD.push({ code: a.code, amount: x }); });
    d.deductions = keepD;
    d.commute = Object.assign({}, obj(d.commute), { monthly: n('f-cm', '通勤手当'), means: v('f-cmm') || null, distance_km: n('f-cmd', '片道の距離') });
    /* 駐車場の料金は、入れた時と前に値があった時だけ送る（空の人に鍵を足さない・統合 0118 より前の DB は知らない鍵を断るため） */
    var pkv = n('f-cmp', '駐車場の料金');
    if (pkv != null || 'parking_monthly' in obj(p.data.commute)) d.commute.parking_monthly = pkv;
    if (d.commute.parking_monthly != null && d.commute.parking_monthly === d.commute.parking_monthly && d.commute.parking_monthly % 1) bad.push('駐車場の料金（円・整数）');
    var fot = v('f-fot'), fotMin = n('f-fotmin', '含む時間（分）');
    if (!fot) delete d.fixed_ot;
    else if (fotMin == null || fotMin !== fotMin || fotMin % 1 || fotMin < 0) bad.push('含む時間（分・0以上の整数）');
    else d.fixed_ot = { allowance_code: fot, covered_min: fotMin, checked: on('f-fotok') };
    ['birth_date:f-birth', 'entry_date:f-entry', 'retire_date:f-retire'].forEach(function (s) { var k = s.split(':'); var x = v(k[1]); if (x && !isDate(x)) bad.push('日付'); d[k[0]] = x || null; });
    d.gender = v('f-gender') || null;   /* 'M'・'F'（統合 0102） */
    var ins = obj(d.ins);
    var empKeep = {}; ['from', 'to'].forEach(function (k) { if (obj(ins.emp)[k] !== undefined) empKeep[k] = ins.emp[k]; });   /* 雇保は on・from・to だけ（std は持たない） */
    d.ins = Object.assign({}, ins, { health: Object.assign({}, obj(ins.health), { on: on('f-h-on'), std: n('f-h-std', '健保の標準報酬') }),
      pension: Object.assign({}, obj(ins.pension), { on: on('f-p-on'), std: n('f-p-std', '厚年の標準報酬') }), emp: Object.assign(empKeep, { on: on('f-e-on') }), care_exempt: on('f-care-ex') });
    var tax = Object.assign({}, obj(d.tax), { dependents_checked: on('f-depok') }), deps = n('f-deps', '扶養親族等の数');
    if (v('f-col')) tax.col = v('f-col'); else delete tax.col;   /* 区分・扶養の数は空を送れない（統合 0102）ので、空の時は鍵ごと外す */
    if (deps == null) delete tax.dependents; else if (deps !== deps || deps % 1 || deps > 30) bad.push('扶養親族等の数'); else tax.dependents = deps;
    d.tax = tax;
    var rt = Object.assign({}, obj(d.resident_tax));
    c.months.forEach(function (m, i) { var x = n('f-rt' + i, '住民税'); if (x == null) delete rt[m]; else rt[m] = x; });
    /* 今の年度（6月〜翌5月）と前の年度だけを残す（DB は24か月まで・古い月の鍵を外す） */
    var rtMin = shiftYm(c.months[0], -12), rtMax = c.months[c.months.length - 1];
    Object.keys(rt).forEach(function (m) { if (!isYm(m) || m < rtMin || m > rtMax) delete rt[m]; });
    d.resident_tax = rt;
    /* 住民税の納め先（統合 0143・2026-11-28）: 名前だけ・名前と団体コード6桁。空なら、前に値があった時だけ空に戻す */
    var rcN = v('f-rc-name'), rcC = v('f-rc-code').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    if (rcC && !/^[0-9]{6}$/.test(rcC)) bad.push('納め先の団体コード（6桁）');
    if (rcN.length > 40) bad.push('住民税の納め先（40字まで）');
    if (rcN) d.resident_city = rcC ? { name: rcN, code: rcC } : { name: rcN };
    else if (rcC) { say('住民税の納め先は、市町村の名前を入れてから団体コードを入れてください。'); return; }
    else if ('resident_city' in obj(p.data)) d.resident_city = null;
    d.no_attendance = on('f-noatt'); d.exclude = on('f-excl');
    /* 従業員番号（freee の番号・20字まで）。空なら、前に値があった時だけ空に戻す（空の人に鍵を足さない） */
    var empIn = v('f-emp');
    if (empIn.length > 20) bad.push('従業員番号（20字まで）');
    else if (empIn) d.freee_emp_num = empIn;
    else if ('freee_emp_num' in obj(p.data)) d.freee_emp_num = null;
    var empEx = !!(empIn && window.PayrollFreeeSlips && typeof window.PayrollFreeeSlips.excluded === 'function' && window.PayrollFreeeSlips.excluded(empIn));
    if (p.staff_id.indexOf('p:') === 0 && !d.name) d.name = p.name;
    if (bad.length) { say('数の形が違う欄があります：' + bad.filter(function (x, i) { return bad.indexOf(x) === i; }).join('・') + '（半角の数字で書いてください）'); return; }
    var c0 = dlgCtx;
    adjAsk().then(function (go) {
    if (!go || dlgCtx !== c0) return;
    var done = hold(btn, '保存しています…');
    /* 同じ日付の版があれば今の版で上書き、無ければ新しい版（rev 0）で足す（統合 0102 の payroll_profile_put） */
    var from = v('f-fromd') || v('f-from'), same = p.versions.filter(function (x) { return x.effective_from === from; })[0];
    if (!isDate(from)) { done(); say('設定を変える日の形が違います。'); return; }
    /* 窓に出ている版（途中の版から開いた時はその版）と違う版を、その中身で上書きしない・前の日へ写さない（反証レビュー 2026-12-21・文は仮置き） */
    var shown = c0.baseFrom || p.effective_from;
    var other = (same && from !== shown) || arr(c0.hist).some(function (x) { return x.effective_from === from && from !== shown; });
    if (isDate(shown) && (from < shown || other)) {
      done();
      say(from < shown ? 'この窓の中身は ' + jdate(shown) + ' からの版です。それより前の日（' + jdate(from) + '）には保存できません。改定日に ' + jdate(shown) + ' 以降の日を入れてください。'
        : jdate(from) + ' からの版はすでにあり、この窓には出ていません（窓の中身は ' + jdate(shown) + ' からの版です）。上書きしないよう保存しませんでした。');
      return;
    }
    rpc('payroll_profile_put', { p_staff_id: p.staff_id, p_effective_from: from, p_data: d, p_rev: same ? same.rev : 0, p_reason: reason }).then(okOr).then(function () {
      done(); closeDlg(); toast('給与の設定を保存しました。計算し直してください。' + (empEx ? '従業員番号が ' + EXC() + ' で始まるので、freee に登録の無い人として比べる対象から外します。' : '')); return load(false);
    })['catch'](function (e) { done(); fail(e, '給与の設定の保存'); });
    });
  }
  function openBank(sid) {
    var p = profOf(sid); if (!p) return;
    var h = '<p>' + esc(p.name) + ' さんの振込先（今: ' + esc(bankText(p.bank_last4) || 'なし') + '）。入れた番号は画面に残しません。保存すると前の振込先と置き換わります。</p>';
    for (var i = 0; i < 3; i++) {
      h += '<fieldset><legend>口座 ' + (i + 1) + (i ? '（使う時だけ）' : '') + '</legend><div class="kv">' + inp('b-bk' + i, '銀行コード（4桁）', '', NUMA + ' maxlength="4"') + inp('b-br' + i, '支店コード（3桁）', '', NUMA + ' maxlength="3"') +
        sel('b-ty' + i, '種目', '1', [['1', '普通'], ['2', '当座'], ['4', '貯蓄']]) + inp('b-no' + i, '口座番号（7桁まで）', '', NUMA + ' maxlength="7"') + inp('b-kn' + i, '名義（カナ）', '', ' maxlength="30"') +
        (i ? inp('b-am' + i, 'この口座へ送る額（円）', '', NUMA) : '<span>この口座へ送る額</span><span>残り全部</span>') + '</div></fieldset>';
    }
    h += '<div class="kv"><label for="b-reason">理由（必ず書く）</label><input id="b-reason" maxlength="200" autocomplete="off"></div>';
    openDlg('口座を入れる（下4桁だけ表示）', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="bank-go">保存する</button>', { mode: 'bank', sid: sid, dirtyCheck: true });
  }
  /* 口座の名義（カナ）を、振込データと同じ字の直し（PayrollExport.zenginText）で確かめる。使えない字がある・半角にして30字を超える時は文を返す（保存しない・2026-11-21）。
     保存するのは入れたままの名義（書き出しの時に同じ直しを通す） */
  function kanaCheck(kn) {
    var x = X();
    if (!x || typeof x.zenginText !== 'function') return '名義（カナ）を確かめられませんでした（部品が読めません）。読み直してください。';
    var z = x.zenginText(kn);
    if (z.bad.length) return '名義（カナ）に振込で使えない字があります（' + z.bad.join(' ') + '）。カタカナ・英数字と ( ) - . / , で書いてください。';
    if (z.text.length > 30) return '名義（カナ）が長すぎます（半角にして ' + z.text.length + ' 字・30字まで）。通帳の名義のとおりに、30字に収まる形で書いてください。';
    return '';
  }
  function bankGo(btn) {
    var p = dlgCtx && profOf(dlgCtx.sid); if (!p) return;
    var reason = v('b-reason'); if (!reason) { say(NG.reason); return; }
    var acc = [], bad = false;
    for (var i = 0; i < 3; i++) {
      var bk = v('b-bk' + i), br = v('b-br' + i), no = v('b-no' + i), kn = v('b-kn' + i);
      if (!bk && !br && !no && !kn) continue;
      if (!/^\d{4}$/.test(bk) || !/^\d{3}$/.test(br) || !/^\d{1,7}$/.test(no) || !kn) { bad = true; break; }
      var am = i ? v('b-am' + i).replace(/[,，\s円]/g, '') : 'rest';
      if (i && !/^\d{1,8}$/.test(am)) { bad = true; break; }
      acc.push({ bank_code: bk, branch_code: br, type: v('b-ty' + i), number: ('0000000' + no).slice(-7), name_kana: kn, amount_or_rest: i ? parseInt(am, 10) : 'rest' });
    }
    if (bad) { say(NG.badbank + '（2つ目からは送る額も書きます）'); return; }
    for (i = 0; i < acc.length; i++) { var kq = kanaCheck(acc[i].name_kana); if (kq) { say('口座 ' + (i + 1) + ' の' + kq); return; } }
    if (!acc.length && !bankOf({ staff_id: p.staff_id }).length) { say('口座を1つ以上入れてください。'); return; }
    var go = function () {
    var done = hold(btn, '保存しています…');
    rpc('payroll_bank_put', { p_staff_id: p.staff_id, p_accounts: acc, p_reason: reason }).then(okOr).then(function () {
      var gone = !acc.length; acc = null; done(); closeDlg(); toast(gone ? '口座を消しました（振込しない人になりました）。' : '口座を保存しました。'); return load(true);
    })['catch'](function (e) { acc = null; done(); fail(e, '口座の保存'); });
    };
    if (acc.length) go();
    else ask(p.name + ' さんの口座を全部消して「口座なし（振込しない）」にしますか？').then(function (ok) { if (ok && dlgCtx && dlgCtx.mode === 'bank') go(); });
  }

  /* ── freee の書き出しを取り込む（管理者・ファイルは保存しない） ──
     見出しは候補の並びで探す（前から順に・最初に当たった列）。freee 公式ヘルプ（2026-11-20 確認）の
     「従業員情報の出力」の項目名 → 「一括登録テンプレート」の見出し → 前の仮置きの名前 の順。
     見出しは空白（全角・半角）を除き、コロン・括弧・数字の全角半角をそろえて比べる（normHead） */
  var HEAD = {
    emp: ['従業員番号', '社員番号'],
    name: ['氏名'], sei: ['姓'], mei: ['名'], disp: ['freee人事労務での表示名'],
    pay_type: ['給与方式', '給与形態'],
    base: ['基本給'], hourly: ['時給'], daily: ['日給'], board: ['役員報酬'],
    birth: ['生年月日'], gender: ['性別'], entry: ['入社日'], retire: ['退職日'],
    hstd: ['健康保険標準報酬月額', '健康保険・標準報酬月額', '健康保険の標準報酬月額'],
    pstd: ['厚生年金保険標準報酬月額', '厚生年金保険・標準報酬月額', '厚生年金保険の標準報酬月額'],
    emp_ins: ['雇用保険に加入しているか', '雇用保険加入', '雇用保険'],
    hins: ['健康保険に加入しているか', '健康保険加入', '健康保険'],
    pins: ['厚生年金保険に加入しているか', '厚生年金保険加入', '厚生年金保険', '厚生年金'],
    tax_col: ['所得税納税者区分', '納税者区分', '税額表の区分'],
    deps: ['所得税法上の扶養親族等の数', '扶養親族等の数'],
    commute: ['通勤費の金額', '通勤手当の金額・単価', '通勤手当'],
    bank: ['振込先口座1：金融機関コード', '銀行コード'], branch: ['振込先口座1：支店コード', '支店コード'],
    acct_type: ['振込先口座1：預金種類', '口座種別'], acct_no: ['振込先口座1：口座番号', '口座番号'],
    kana: ['振込先口座1：口座名義（カナ）', '口座名義'],
    bank_one: ['振込先口座']
  };
  /* 取り込みの画面の上の1行で「読めなかった」と知らせる主な項目（自前の名前だけ・CSV の見出しの文字も値も出さない） */
  var HEAD_MAIN = [['従業員番号', ['emp']], ['氏名', ['name']], ['給与方式', ['pay_type']], ['基本給', ['base']], ['標準報酬', ['hstd', 'pstd']],
    ['加入', ['emp_ins', 'hins', 'pins']], ['納税者区分', ['tax_col']], ['扶養', ['deps']], ['口座', ['bank', 'branch', 'acct_no', 'kana']]];
  function normHead(s) {
    return String(s == null ? '' : s).replace(/^﻿/, '').replace(/[\s　]/g, '').replace(/：/g, ':').replace(/（/g, '(').replace(/）/g, ')')
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  }
  /* 見出しの行 → 項目ごとの列の番号（無ければ -1）・読めた項目の数・読めなかった主な項目・2つ目以降の口座の列（DOM にも bs にも依らない） */
  function importCols(headRow) {
    var head = (headRow || []).map(normHead), col = {}, k, i;
    for (k in HEAD) {
      col[k] = -1;
      for (i = 0; i < HEAD[k].length && col[k] < 0; i++) col[k] = head.indexOf(normHead(HEAD[k][i]));
    }
    var nameOk = col.name >= 0 || (col.sei >= 0 && col.mei >= 0) || col.disp >= 0;
    var found = Object.keys(HEAD).filter(function (x) { return col[x] >= 0 && ['name', 'sei', 'mei', 'disp', 'bank_one'].indexOf(x) < 0; }).length + (nameOk ? 1 : 0);
    var missing = HEAD_MAIN.filter(function (m) { return m[0] === '氏名' ? !nameOk : m[1].some(function (x) { return col[x] < 0; }); }).map(function (m) { return m[0]; });
    var more = [];
    head.forEach(function (h, j) { if (/^振込先口座([2-9]|\d{2,}):/.test(h)) more.push(j); });
    return { col: col, nameOk: nameOk, found: found, missing: missing, more: more };
  }
  function parseCsv(text) {
    var rows = [], row = [], f = '', q = false, i, ch;
    for (i = 0; i < text.length; i++) {
      ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (c) { return c !== ''; }); });
  }
  function decode(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, ''); } catch (_) { return new TextDecoder('shift_jis').decode(buf); }
  }
  function normName(s) { return String(s || '').replace(/[\s　]/g, ''); }
  function toDate(s) { s = String(s || '').trim().replace(/\//g, '-'); var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s); return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : null; }
  /* 加入の列（加入・あり・○ など／未加入・なし・× など）。分からない値は null */
  function yesNo(s) {
    s = String(s == null ? '' : s).trim();
    if (/^(加入|加入する|加入している|あり|有|有り|対象|○|〇|◯|はい|する|1|true)$/i.test(s)) return true;
    if (/^(未加入|加入しない|加入していない|なし|無|無し|対象外|×|✕|いいえ|しない|0|false)$/i.test(s)) return false;
    return null;
  }
  function toNum(s) { s = String(s || '').replace(/[,，\s円]/g, ''); return /^\d+$/.test(s) ? parseInt(s, 10) : null; }
  /* 給与方式の値（freee の 月給・時給・日給、「〜制」、日給月給は月給、前の仮置きの 役員） */
  var PAY_IN = { '月給': 'monthly', '月給制': 'monthly', '日給月給': 'monthly', '時給': 'hourly', '時給制': 'hourly', '日給': 'daily', '日給制': 'daily', '役員': 'board', '役員報酬': 'board' };
  /* 預金種類（全銀の種目: 普通1・当座2・貯蓄4） */
  /* 納税者区分（甲欄・乙欄。丙欄は対象外） */
  var TAX_IN = { '甲': 'kou', '甲欄': 'kou', '乙': 'otsu', '乙欄': 'otsu' };
  var ACCT_IN = { '普通': '1', '普通預金': '1', '当座': '2', '当座預金': '2', '貯蓄': '4', '貯蓄預金': '4' };
  /* 読んだ行 → 違いの表の行。profs は今の職員の設定（bs.profiles）、from は今の月分の始まり（DOM にも bs にも依らない・試験から呼ぶ） */
  function buildImport(rows, profs, from) {
    if (rows.length < 2) throw new Error('行がありません');
    var cm = importCols(rows[0]), col = cm.col;
    if (!cm.nameOk && col.emp < 0) throw new Error('見出しに「従業員番号」（社員番号）か「氏名」（姓・名）がありません');
    profs = profs || [];
    var out = [];
    rows.slice(1).forEach(function (r) {
      function cell(key) { return col[key] >= 0 ? String(r[col[key]] == null ? '' : r[col[key]]).trim() : ''; }
      /* 氏名は「氏名」→「姓」＋「名」→ freee人事労務での表示名 の順（照合は normName で空白を除いて比べる） */
      function g(key) {
        if (key !== 'name') return cell(key);
        var sm = [cell('sei'), cell('mei')].filter(function (x) { return x; }).join(' ');
        return cell('name') || sm || cell('disp');
      }
      var emp = g('emp'), nm = g('name'), p = null;
      profs.forEach(function (x) { if (emp && String(x.data.freee_emp_num || '') === emp) p = x; });
      if (!p && nm) { var hit = profs.filter(function (x) { return normName(x.name) === normName(nm) || (!!x.shift_name && normName(x.shift_name) === normName(nm)); });   /* 表示名かシフトの名前のどちらかで当たる（統合 0107） */ /* 同じ名前が2人以上の時は、働いた月分にだけ並べた在籍でない人（設定なし）を除いて1人に決まればその人（今までと同じ当たり方を保つ・2026-12-19） */ if (hit.length > 1) { var live = hit.filter(function (x) { return !(x.none && x.inactive); }); if (live.length === 1) hit = live; } if (hit.length === 1) p = hit[0]; }
      /* 氏名で当たった人に別の従業員番号があり、CSV の番号と違えば当てない（同名の別人に上書きしない） */
      var empNg = !!(p && emp && String(p.data.freee_emp_num || '') !== '' && String(p.data.freee_emp_num) !== emp);
      if (empNg) p = null;
      var pt = PAY_IN[g('pay_type')] || null;
      /* 時給・日給の人は専用の列（前の仮置き）に値があればそれ、無ければ基本給の列（freee の書き出しには専用の列が無い） */
      var wage = function (k2) { var x = toNum(g(k2)); return x != null ? x : toNum(g('base')); };
      var patch = {}, ch = [];
      if (empNg) ch.push('⚠ 従業員番号が違うので当てません');
      function setv(key, val, label, show) {
        if (val == null || val === '') return;
        var old = p ? key.split('.').reduce(function (o, k2) { return o == null ? null : o[k2]; }, p.data) : null;
        if (String(old == null ? '' : old) === String(val)) return;
        patch[key] = val; ch.push(label + '：' + (show ? show(old) : (old == null || old === '' ? '（空）' : old)) + ' → ' + (show ? show(val) : val));
      }
      var money = function (x) { return x == null || x === '' ? '（空）' : yen(x) + '円'; };
      setv('freee_emp_num', emp || null, '従業員番号');
      setv('pay_type', pt, '給与形態', function (x) { return PAY_TYPE[x] || '（空）'; });
      setv('base', pt === 'hourly' ? wage('hourly') : pt === 'daily' ? wage('daily') : toNum(g('base')), '基本給・時給など', money);
      setv('board_pay', toNum(g('board')), '役員報酬', money);
      setv('birth_date', toDate(g('birth')), '生年月日');
      /* 性別の「未選択」（freee の取込の値）は空と同じ（変えない） */
      setv('gender', { '男': 'M', '男性': 'M', '女': 'F', '女性': 'F' }[g('gender')] || null, '性別');
      setv('entry_date', toDate(g('entry')), '入社日'); setv('retire_date', toDate(g('retire')), '退職日');
      setv('ins.health.std', toNum(g('hstd')), '健保の標準報酬', money); setv('ins.pension.std', toNum(g('pstd')), '厚年の標準報酬', money);
      /* 加入の印（ins.*.on）: 加入の列があればそれ、無ければ標準報酬が入っていれば加入（仮置き 2026-11-19）。どちらも無ければ決めない（計算の部品が ins_unset で知らせる） */
      var onTxt = function (x) { return x === true ? '加入' : x === false ? '加入しない' : '（空）'; };
      var hon = yesNo(g('hins')), pon = yesNo(g('pins')), eon = yesNo(g('emp_ins'));
      if (hon === null && toNum(g('hstd')) > 0) hon = true;
      if (pon === null && toNum(g('pstd')) > 0) pon = true;
      setv('ins.health.on', hon, '健康保険の加入', onTxt); setv('ins.pension.on', pon, '厚生年金の加入', onTxt); setv('ins.emp.on', eon, '雇用保険の加入', onTxt);
      setv('tax.col', TAX_IN[g('tax_col')] || null, '源泉の区分');
      /* 丙欄（日雇い）は今の甲乙の計算の対象外なので設定しない（今の値のまま） */
      if (/^丙/.test(g('tax_col'))) ch.push('⚠ 丙欄は取り込みません');
      /* 甲・乙・丙のどれでもない値は読めないと知らせ、甲乙・扶養は「未確認」にする（扶養の数が空の行は次の行で入る） */
      var taxNg = !!g('tax_col') && !TAX_IN[g('tax_col')] && !/^丙/.test(g('tax_col'));
      if (taxNg) ch.push('⚠ 納税者区分が読めません');
      if (taxNg && toNum(g('deps')) != null) setv('tax.dependents_checked', false, '甲乙・扶養の確かめ', function (x) { return x === true ? '確かめた' : x === false ? '未確認' : '（空）'; });
      setv('tax.dependents', toNum(g('deps')), '扶養親族等の数');
      /* 扶養・甲乙の列が無い（空の）行は「未確認」で入れる（列から読めた時は今の印のまま・代表者の決定 2026-11-19） */
      if (!g('tax_col') || toNum(g('deps')) == null) setv('tax.dependents_checked', false, '甲乙・扶養の確かめ', function (x) { return x === true ? '確かめた' : x === false ? '未確認' : '（空）'; });
      setv('commute.monthly', toNum(g('commute')), '通勤手当', money);
      var bank = null;
      if (g('bank') || g('acct_no')) {
        var no = g('acct_no').replace(/\D/g, '');
        bank = { bank_code: g('bank').replace(/\D/g, ''), branch_code: g('branch').replace(/\D/g, ''), type: ACCT_IN[g('acct_type')] || '1', number: ('0000000' + no).slice(-7), name_kana: g('kana'), amount_or_rest: 'rest' };
        if (!/^\d{4}$/.test(bank.bank_code) || !/^\d{3}$/.test(bank.branch_code) || !/^\d{1,7}$/.test(no)) { ch.push('⚠ 口座の形が違うので送りません'); bank = null; }
        else if (!bank.name_kana) { ch.push('⚠ 口座名義が無いので送りません'); bank = null; }
        /* 名義は振込データと同じ字の直しで確かめる（使えない字・半角で30字を超える時は送らない・2026-11-21） */
        else if (kanaCheck(bank.name_kana)) { ch.push('⚠ 口座名義に振込で使えない字があるか、半角にして30字を超えるので、口座は送りません（口座の画面で入れてください）'); bank = null; }
        /* 預金種類の値があって分からない時は送らない（空・列なしは今のとおり普通） */
        else if (g('acct_type') && !ACCT_IN[g('acct_type')]) { ch.push('⚠ 預金種類が分からないので送りません'); bank = null; }
        else ch.push('口座：＊＊＊' + no.slice(-4));
      }
      /* 口座は分かれた列（振込先口座1：…）だけ使う。書き出しの「振込先口座」1列は中の形が分からないので推測して分けない */
      else if (col.bank < 0 && col.acct_no < 0 && g('bank_one')) ch.push('⚠ 口座は1列の形なので取り込みません（口座の画面で入れてください）');
      if (cm.more.some(function (j) { return String(r[j] == null ? '' : r[j]).trim() !== ''; })) ch.push('⚠ 2つ目以降の口座は取り込みません');
      var data = p ? applyPatch(p, patch) : null;
      if (p && !data.pay_type) ch.push('⚠ 給与形態が無いので設定は送りません');
      out.push({ name: nm || emp, staff_id: p ? p.staff_id : null, pname: p ? p.name : '', patch: patch, data: data && data.pay_type ? data : null, bank: bank, changes: ch,
        hasNow: !!(p && from && p.versions.some(function (x) { return x.effective_from === from; })), hasBank: !!(p && p.bank_last4.length) });
    });
    /* 同じ職員に2行以上当たったら、その全部の行を送らない（後の行が前の行を黙って上書きしない） */
    var seen = {};
    out.forEach(function (r) { if (r.staff_id) seen[r.staff_id] = (seen[r.staff_id] || 0) + 1; });
    out.forEach(function (r) { if (r.staff_id && seen[r.staff_id] > 1) { r.data = null; r.bank = null; r.changes.push('⚠ 同じ職員に2行当たったので送りません'); } });
    /* 画面の上の1行に出す数（項目の名前だけ・値は持たない）。importRows と一緒に捨てる */
    out.cols = { found: cm.found, missing: cm.missing };
    return out;
  }
  /* 今の設定に違いを当てた全体（取り込みは足すだけなので、送るのは全体） */
  function applyPatch(p, patch) {
    var d = JSON.parse(JSON.stringify(p.data || {}));
    Object.keys(patch).forEach(function (k) {
      var path = k.split('.'), o = d;
      for (var i = 0; i < path.length - 1; i++) { if (!o[path[i]] || typeof o[path[i]] !== 'object') o[path[i]] = {}; o = o[path[i]]; }
      o[path[path.length - 1]] = patch[k];
    });
    if (p.staff_id.indexOf('p:') === 0 && !d.name) d.name = p.name;
    return d;
  }
  function importHtml() {
    var h = '<div class="cd"><h2>freee の書き出しを取り込む（管理者）</h2><p class="help">freee 人事労務から書き出した従業員の CSV を選ぶと、画面の中だけで読み、今の設定との違いを見せます。ファイルはどこにも保存しません。「送る」を押すまでデータベースは変わりません。取り込みは足すだけで、この月分の版がもうある人の設定と、口座がもうある人の口座は書き換えません（直す時は「直す」「口座」から）。</p>';
    h += '<div class="row"><label for="i-file">CSV のファイル</label>' + fileSlot('i-file', false, false) + '</div>';
    if (importErr) h += '<div class="band ng" role="alert">' + esc(importErr) + '</div>';
    if (importRows) {
      var ok = importRows.filter(importable), ic = importRows.cols;
      if (ic) h += '<p class="help">見出しから読めた項目：' + esc(ic.found) + '個' + (ic.missing.length ? '（読めなかった主な項目：' + esc(ic.missing.join('・')) + '）' : '（主な項目はすべて読めました）') + '</p>';
      h += '<div class="tw"><table><thead><tr><th>CSV の氏名</th><th>この画面の職員</th><th>違い</th></tr></thead><tbody>' + importRows.map(function (r) {
        var keep = [];
        if (r.staff_id && r.data && r.hasNow) keep.push('この月分の版がもうあるので設定は書き換えません');
        if (r.staff_id && r.bank && r.hasBank) keep.push('口座がもうあるので口座は書き換えません');
        return '<tr><td>' + esc(r.name) + '</td><td>' + (r.staff_id ? esc(r.pname) : '<span class="tag ng">⚠ 見つかりません（送りません）</span>') + '</td><td>' + (r.changes.length ? esc(r.changes.join('／')) : '違いなし') + (keep.length ? ' <span class="tag warn">' + esc(keep.join('・')) + '</span>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
      h += '<div class="row"><button type="button" class="btn" data-act="imp-cancel">やめる</button><button type="button" class="btn pri" data-act="imp-go"' + (ok.length ? '' : ' disabled') + '>' + esc(ok.length) + '人分を送る</button></div>';
    }
    return h + '</div>';
  }
  function importFile(file) {
    importRows = null; importErr = null;
    if (!file) { paint(); return; }
    if (file.size > 2 * 1024 * 1024) { importErr = 'ファイルが大きすぎます（2MB まで）。'; paint(); return; }
    var my = gen;
    file.arrayBuffer().then(function (buf) {
      if (my !== gen) return;
      try { var p1 = period(); importRows = orderStaff(buildImport(parseCsv(decode(buf)), bs ? bs.profiles : [], p1 ? p1.from : null)); } catch (e) { importErr = '読めませんでした：' + (e && e.message ? e.message : '形が違います') + '。freee の従業員の CSV を選んでください。'; }
      buf = null; paint();
    }, function (e) { note('取り込みの読み込み', e); importErr = 'ファイルを読めませんでした。'; paint(); });
  }
  function importable(r) { return !!r.staff_id && ((r.data && Object.keys(r.patch).length > 0) || !!r.bank); }
  function importGo(btn) {
    if (!importRows || !isAcctAdmin()) return;
    var p0 = period(); if (!p0) { say('月分の期間が分かりません。読み直してください。'); return; }
    var rows = importRows.filter(importable);
    if (!rows.length) return;
    var payload = { profiles: [], banks: [] };
    rows.forEach(function (r) {
      if (r.data && Object.keys(r.patch).length) payload.profiles.push({ staff_id: r.staff_id, effective_from: p0.from, data: r.data });
      if (r.bank) payload.banks.push({ staff_id: r.staff_id, accounts: [r.bank] });
    });
    if (!payload.profiles.length) delete payload.profiles;
    if (!payload.banks.length) delete payload.banks;
    adjAsk().then(function (go) { return go ? ask(rows.length + '人分の設定（口座を含む）を送ります。よろしいですか？') : false; }).then(function (ok) {
    if (!ok || !importRows) { payload = null; return; }
    var done = hold(btn, '送っています…');
    rpc('payroll_import_put', { p_payload: payload }).then(okOr).then(function (r) {
      payload = null; rows = null; importRows = null; done();
      var pr = obj(r.profiles), bk = obj(r.banks);
      toast('取り込みました（設定 ' + num(pr.added) + '人・口座 ' + num(bk.added) + '人を足しました。もうあったので書き換えなかったのは 設定 ' + num(pr.skipped) + '人・口座 ' + num(bk.skipped) + '人）。計算し直してください。');
      return load(false);
    })['catch'](function (e) { payload = null; rows = null; done(); fail(e, '取り込み'); });
    });
  }

  /* ── 設定（管理者だけ） ──
     形は統合 0102 の payroll_settings_ok（知らない鍵・空の文字・null の数は断られる）。空の欄は鍵ごと外して送る（計算の部品の既定で動く） */
  /* 都道府県の選択肢（コードは JIS の都道府県コード・社会保険料率と最低賃金の表の鍵・2026-12-03）。
     料率表（payroll-rates.js）に入っている都道府県だけを並べる（数えられない県を選ばせない）。料率表に都道府県を足す時は、ここにも1行足す
     （試験 payroll_prefecture_test が、選択肢と料率表がそろっていることを確かめる） */
  var PREF_OPTS = [['', '未設定（熊本県の料率で数える）'], ['43', '熊本県']];
  function settingsHtml() {
    var c = cfg(), ot = obj(c.ot_rates), rd = obj(c.round), bf = obj(c.bank_from), zg = obj(c.zengin);
    var RND = [['ceil', '切り上げ'], ['floor', '切り捨て'], ['round', '四捨五入']];
    var h = '<div class="cd"><h2>給与の設定（管理者だけ）</h2><p class="help">締め日は勤怠管理の設定が正本です（ここでは変えません）。空の欄は既定の値で計算します。</p>';
    h += '<fieldset><legend>事業所の都道府県</legend><div class="kv">' + sel('s-pref', '都道府県（社会保険料率・最低賃金を選ぶ元）', c.prefecture || '', PREF_OPTS) + '</div>' +
      '<p class="help">未設定の間は熊本県の料率で数えます。選べるのは料率表に入っている都道府県だけです（ほかの都道府県は料率表を足すと選べるようになります）。</p></fieldset>';
    h += '<fieldset><legend>支給日・徴収</legend><div class="kv">' + inp('s-payday', '支給日（毎月 何日）', c.pay_day != null ? c.pay_day : 27, NUMA) + sel('s-shift', '土日・休みの日の時', c.pay_day_shift || 'before', [['before', '前の営業日'], ['after', '後の営業日'], ['none', '寄せない']]) +
      sel('s-si', '社会保険の徴収', c.si_month || 'next', [['next', '翌月徴収'], ['current', '当月徴収']]) + sel('s-tax', '所得税の出し方', c.tax_method || 'table', [['table', '税額表'], ['computer', '電算機の特例']]) +
      sel('s-night', '深夜の割増', c.night_premium || 'included', [['included', '夜勤手当に含む（不足は警告）'], ['pay', '別に払う']]) + '</div>' +
      '<label for="s-hol">支給日を寄せる休みの日（祝日など・1行に1日・例 2026-11-23）</label><br><textarea id="s-hol" rows="3" style="width:100%" autocomplete="off">' + esc(arr(c.holidays).join('\n')) + '</textarea></fieldset>';
    h += '<fieldset><legend>割増率・所定時間</legend><div class="kv">' + inp('s-ot-in', '法定内残業（倍）', ot['in'], ' inputmode="decimal"') + inp('s-ot-out', '時間外（倍）', ot.out, ' inputmode="decimal"') + inp('s-ot-60', '60時間超の上乗せ', ot.over60, ' inputmode="decimal"') +
      inp('s-ot-night', '深夜の上乗せ', ot.night, ' inputmode="decimal"') + inp('s-ot-hol', '法定休日（倍）', ot.holiday, ' inputmode="decimal"') +
      inp('s-amh', '月平均所定労働時間（既定）', c.avg_month_hours_default, ' inputmode="decimal"') + inp('s-amd', '月平均所定労働日数（既定）', c.avg_month_days_default, ' inputmode="decimal"') + '</div>' +
      '<div class="row">' + chk('s-abs', '欠勤控除をする', c.absence_deduct !== false) + chk('s-late', '遅刻・早退の控除をする', c.late_deduct !== false) + '</div></fieldset>';
    /* 日割りと期間の途中の改定（2026-12-21 事務職員の要望・統合 0242・既定は切＝今までと同じ額・文と位置は仮置き） */
    h += '<fieldset><legend>日割りと期間の途中の改定</legend><div class="kv">' +
      sel('s-pro', '入社・退社の月の月給の日割り', c.prorate_mode === 'hourly8' ? 'hourly8' : 'days', [['days', '月給÷月平均所定労働日数×所定日数（今まで）'], ['hourly8', '時給（(月給＋毎月の手当)÷月平均所定労働時間・切り上げ）×働いた時間（入職日・退職日は職員マスタ）']]) + '</div>' +
      '<div class="row">' + chk('s-mid', '期間の途中の改定を使う（時給・手当・月給を改定日から変える）', c.mid_change === true) + '</div>' +
      '<div class="kv">' + sel('s-midf', '改定の月の、月給・月額の手当の分け方', c.mid_fixed === 'half' ? 'half' : 'days', [['days', '所定労働日数の比（今まで）'], ['half', '半分ずつ（改定が1回の月・入社と退職の月を除く・昇給1,000円なら500円）']]) + '</div>' +
      '<p class="help">入社・退社の月だけ、(月給＋裁量手当を含む毎月の手当)÷月平均所定労働時間を円に切り上げた時給で、働いた時間（有休を含む）を払います。残業の単価は、裁量手当（固定残業の手当）を外した額÷月平均所定労働時間（切り上げ）です。裁量手当に含む残業の時間は日割りにし、超えた分だけを払います。' +
      '「期間の途中の改定を使う」を入れると、職員の給与設定で期間の途中の日（改定日）から新しい版を作れます。その月分は、改定日の前日までを前の時給・手当、改定日からを新しい時給・手当で数えて1つの給与にし、明細の根拠に期間ごとの内訳を出します。月額の手当・月給は、上で選んだ分け方（所定労働日数の比か、半分ずつ）で分けます。社会保険・税・控除はその月分の初日の版で数えます。' +
      '入れる前に、試算（計算だけして保存しない）で額を確かめてください。</p></fieldset>';
    h += '<fieldset><legend>端数</legend><div class="kv">' + sel('s-r-hu', '1時間あたりの賃金', rd.hour_unit || 'ceil', RND) + sel('s-r-pr', '割増賃金', rd.premium || 'ceil', RND) + sel('s-r-ra', '日割り', rd.prorate || 'floor', RND) +
      sel('s-r-du', '控除の1時間あたり', rd.deduct_unit || 'floor', RND) + sel('s-r-de', '控除の額', rd.deduct || 'floor', RND) + '</div></fieldset>';
    h += '<fieldset><legend>振込元・全銀</legend><div class="kv">' + inp('s-bf-cc', '委託者コード（10桁）', bf.consignor_code, NUMA) + inp('s-bf-ck', '委託者名（カナ）', bf.consignor_kana) +
      inp('s-bf-bk', '振込元の銀行コード（4桁）', bf.bank_code, NUMA) + inp('s-bf-bkk', '振込元の銀行名（カナ）', bf.bank_kana) + inp('s-bf-br', '支店コード（3桁）', bf.branch_code, NUMA) + inp('s-bf-brk', '支店名（カナ）', bf.branch_kana) +
      sel('s-bf-ty', '種目', String(bf.type || '1'), [['1', '普通'], ['2', '当座']]) + inp('s-bf-no', '口座番号（7桁まで）', bf.number, NUMA) +
      sel('s-zk', '振込の種別', zg.kind || '21', [['21', '総合振込'], ['11', '給与振込']]) + inp('s-co', '明細に刷る事業者名', c.company_name) + '</div>' +
      chk('s-zen', '振込データ（全銀形式）の書き出しを使う', c.zengin_enabled === true) + '</fieldset>';
    h += '<div class="row"><button type="button" class="btn pri" data-act="set-go">設定を保存する</button></div></div>';
    h += allowancesHtml();
    h += '<div class="cd"><h2>給与の名簿（給与の画面を使える人）</h2><p class="help">管理者のほかに使える人のメールを入れます。名簿に入れられるのは「アプリの使える人」の区分が「総務」の人だけです。二段階のログインを済ませている時だけ使えます（データベースが確かめます）。</p>';
    if (members === null) h += '<button type="button" class="btn" data-act="mem-load">名簿を読む</button>';
    else {
      h += members.length ? '<ul>' + members.map(function (m, i) { return '<li>' + esc(m.email) + (m.isAdmin ? ' <span class="tag">給与の管理者</span>' : '') + (m.active === false || (m.role && m.role !== 'office') ? ' <span class="tag warn">⚠ 事務所の有効なアカウントではありません（使えません）</span>' : '') + ' <button type="button" class="btn ng" data-act="mem-del" data-i="' + esc(i) + '">外す</button>' + (pinOn && (isAcctAdmin() || !m.isAdmin) ? ' <button type="button" class="btn" data-act="pin-reset" data-i="' + esc(i) + '">暗証番号を消す（忘れた人用）</button>' : '') +
        (isAcctAdmin() && m.isAdmin !== null ? ' <button type="button" class="btn" data-act="mem-adm" data-i="' + esc(i) + '">' + (m.isAdmin ? '給与の管理者を外す' : '給与の管理者にする') + '</button>' : '') + '</li>'; }).join('') + '</ul>' : '<p class="help">名簿に人はいません（管理者だけが使えます）。</p>';
      if (isAcctAdmin() && members.some(function (m) { return m.isAdmin !== null; })) h += '<p class="help">「給与の管理者」にした人は、給与の画面の中だけ管理者と同じ操作（この設定のタブ・手当の定義・名簿・暗証番号を消す・確定の取り消し）ができます。freee の取り込み・操作の記録を読む・給与の管理者にする・外す・管理者と給与の管理者の暗証番号を消すのは、アカウントの管理者だけです。</p>';
      h += '<div class="row"><label for="m-add">メール</label><input id="m-add" type="email" inputmode="email" autocomplete="off"><button type="button" class="btn" data-act="mem-add">名簿に足す</button></div>';
    }
    h += '</div>';
    return h + (isAcctAdmin() ? auditHtml() : '');
  }
  function settingsGo(btn) {
    if (!isAdmin()) return;
    var bad = [];
    function n(id, label) { var x = nOr(id); if (x !== x) bad.push(label); return x; }
    function setNum(o, k, x) { if (x == null || x !== x) delete o[k]; else o[k] = x; }
    function setTxt(o, k, x) { if (x) o[k] = x; else delete o[k]; }
    var c = JSON.parse(JSON.stringify(cfg()));
    c.zengin_enabled = on('s-zen');   /* 真偽・既定は使わない（DB の payroll_settings_ok が受ける） */
    /* 支給日: 空と形の違いを分けて言い、欄へ移って赤枠にする（「27日」「２７」も 27 と読む・2026-11-24） */
    var pdEl = $('s-payday'), pdRaw = han(v('s-payday')).replace(/[\s日]/g, ''), pd = /^\d+$/.test(pdRaw) ? Number(pdRaw) : NaN;
    if (pdEl) pdEl.removeAttribute('aria-invalid');
    if (!(pd >= 1 && pd <= 31)) {
      if (pdEl) { pdEl.setAttribute('aria-invalid', 'true'); try { pdEl.focus(); } catch (_) {} }
      say(pdRaw === '' ? '支給日が空です。毎月の支給日を 1〜31 の数で入れてください（例: 27）。' : '支給日は 1〜31 の数で入れてください（例: 27）。今の値:「' + v('s-payday') + '」');
      return;
    }
    c.pay_day = pd;
    setTxt(c, 'prefecture', /^(0[1-9]|[1-3][0-9]|4[0-7])$/.test(v('s-pref')) ? v('s-pref') : '');   /* 空は鍵ごと外す（計算の部品の既定＝熊本）・形は DB の payroll_settings_ok と同じ */
    c.pay_day_shift = v('s-shift'); c.si_month = v('s-si'); c.tax_method = v('s-tax'); c.night_premium = v('s-night');
    var hol = v('s-hol').split(/[\s,、]+/).filter(Boolean);
    if (hol.some(function (d) { return !isDate(d) || isNaN(Date.parse(d + 'T00:00:00Z')) || new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) !== d; })) bad.push('休みの日（YYYY-MM-DD）');
    c.holidays = hol.filter(function (d, i) { return hol.indexOf(d) === i; }).sort();
    var ot = Object.assign({}, obj(c.ot_rates));
    [['in', 's-ot-in', '法定内残業'], ['out', 's-ot-out', '時間外'], ['over60', 's-ot-60', '60時間超'], ['night', 's-ot-night', '深夜'], ['holiday', 's-ot-hol', '法定休日']].forEach(function (x) {
      var r = n(x[1], x[2]); if (r != null && r === r && r > 3) bad.push(x[2] + '（3倍まで）'); setNum(ot, x[0], r);
    });
    c.ot_rates = ot;
    setNum(c, 'avg_month_hours_default', n('s-amh', '月平均所定労働時間')); setNum(c, 'avg_month_days_default', n('s-amd', '月平均所定労働日数'));
    c.absence_deduct = on('s-abs'); c.late_deduct = on('s-late');
    /* 切の時は鍵を外す（鍵の無い設定は今までと同じ・2026-12-21） */
    if (on('s-mid')) c.mid_change = true; else delete c.mid_change;
    if (v('s-pro') === 'hourly8') c.prorate_mode = 'hourly8'; else delete c.prorate_mode;
    if (v('s-midf') === 'half') c.mid_fixed = 'half'; else delete c.mid_fixed;   /* 半分ずつの時だけ鍵を持つ（2026-12-23） */
    c.round = Object.assign({}, obj(c.round), { hour_unit: v('s-r-hu'), premium: v('s-r-pr'), prorate: v('s-r-ra'), deduct_unit: v('s-r-du'), deduct: v('s-r-de') });
    var bf = Object.assign({}, obj(c.bank_from));
    [['consignor_code', 's-bf-cc', /^\d{10}$/, '委託者コード（10桁）'], ['bank_code', 's-bf-bk', /^\d{4}$/, '振込元の銀行コード（4桁）'], ['branch_code', 's-bf-br', /^\d{3}$/, '支店コード（3桁）'],
      ['number', 's-bf-no', /^\d{1,7}$/, '口座番号（7桁まで）']].forEach(function (x) {
      var val = v(x[1]).replace(/\s/g, '');
      if (val && !x[2].test(val)) bad.push(x[3]);
      if (x[0] === 'number' && val) val = ('0000000' + val).slice(-7);
      setTxt(bf, x[0], val);
    });
    setTxt(bf, 'consignor_kana', v('s-bf-ck')); setTxt(bf, 'bank_kana', v('s-bf-bkk')); setTxt(bf, 'branch_kana', v('s-bf-brk')); bf.type = v('s-bf-ty');
    c.bank_from = bf;
    c.zengin = Object.assign({}, obj(c.zengin), { kind: v('s-zk') });
    setTxt(c, 'company_name', v('s-co'));
    if (bad.length) { say('形の違う欄があります：' + bad.filter(function (x, i) { return bad.indexOf(x) === i; }).join('・')); return; }
    adjAsk().then(function (go) {
    if (!go || !bs) return;
    var done = hold(btn, '保存しています…');
    rpc('payroll_settings_put', { p_config: c, p_rev: bs.settings.rev }).then(okOr).then(function () { done(); toast('設定を保存しました。'); return load(false); })['catch'](function (e) { done(); fail(e, '設定の保存'); });
    });
  }

  /* 手当・控除の定義（管理者だけ・統合 0102 の payroll_allowance_put。消さずに「隠す」） */
  var CALC_KIND = [['fixed', '定額（月）'], ['count', '回数×単価'], ['night_shift', '夜勤の回数×単価'], ['day', '出勤日数×単価'], ['hour', '労働時間×単価']];
  var ATTRS = [['income_tax', '所得税の対象'], ['social_ins', '社会保険の対象（控除は「社会保険料として扱う」）'], ['labor_ins', '労働保険の対象'], ['overtime_base', '割増の基礎に入れる'],
    ['attendance_base', '欠勤・遅刻の控除の基礎に入れる'], ['fixed_wage', '固定的賃金'], ['min_wage', '最低賃金の判定に入れる'], ['prorate', '入社・退社の月は日割り'], ['includes_night_premium', '深夜の割増を含む（夜勤手当）'], ['wage_out', '控除だけ: 賃金から外す（支給のマイナスにする・選択制の確定拠出年金の掛金など・iDeCo には付けない）']];
  function kindName(list, k) { for (var i = 0; i < list.length; i++) if (list[i][0] === k) return list[i][1]; return k || '—'; }
  function allowancesHtml() {
    var list = bs.allowances.slice().sort(function (a, b) { return num(a.order) - num(b.order) || (a.code < b.code ? -1 : 1); });
    var h = '<div class="cd"><h2>手当・控除の定義（管理者だけ）</h2><p class="help">職員の給与設定で金額を入れる手当・控除の種類です。消さずに「隠す」で使わないようにします。直した時は、その月の給与を計算し直してください。</p>';
    h += list.length ? '<div class="tw"><table><thead><tr><th>コード</th><th>名前</th><th>区分</th><th>数え方</th><th class="num">並び</th><th>操作</th></tr></thead><tbody>' + list.map(function (a) {
      return '<tr><td>' + esc(a.code) + '</td><td class="nm">' + esc(a.name || '') + (a.hidden ? ' <span class="tag">隠す</span>' : '') + '</td><td>' + esc(a.sec === 'deduct' ? '控除' : '支給') + '</td><td>' + esc(isKtDef(a) ? '勤怠の手当' : kindName(CALC_KIND, a.calc)) + '</td><td class="num">' + esc(num(a.order)) + '</td>' +
        '<td><button type="button" class="btn" data-act="alw" data-code="' + esc(a.code) + '">直す</button></td></tr>';
    }).join('') + '</tbody></table></div>' : '<p class="help">まだありません。</p>';
    h += '<div class="row"><button type="button" class="btn" data-act="alw">＋ 手当・控除を足す</button>' + (isAdmin() ? ' <button type="button" class="btn" data-act="kt-make">勤怠の手当の定義をまとめて作る</button>' : '') + (isAdmin() && !alwOf('kt_oncall') ? ' <button type="button" class="btn" data-act="kt-make" data-code="kt_oncall">オンコール手当の定義を作る</button>' : '') + '</div>';
    if (isAdmin()) h += '<p class="help">勤怠の手当（夜勤・早遅・通勤の距離・年末年始・日曜・移動距離・オンコール）は、勤怠管理の設定の単価で数えた額を、締めた勤怠の控えからそのまま払います。対象外の人・夜勤専従の人は勤怠の設定で決めます。まとめて作る時の所得税・社会保険・労働保険の扱いは仮の値です。それぞれの定義の「直す」で変えられます。</p>';
    return h + '</div>';
  }
  /* 勤怠の手当の定義（2026-12-08・名前と扱いは仮置き）。code は 'kt_' ＋勤怠の手当の code・数え方は回数（額は勤怠の締めの控えから・payroll-calc.js の ktCodeOf） */
  var KT_TAX = { income_tax: true, social_ins: true, labor_ins: true, overtime_base: true, attendance_base: false, fixed_wage: false, min_wage: false, prorate: false, includes_night_premium: false };
  /* 夜勤手当（回数）の既定は今の夜勤手当の定義にそろえて「深夜の割増を含む」・割増の基礎に入れない（反証レビュー 2026-12-09・ほかの扱いは KT_TAX のまま） */
  var KT_NIGHT = Object.assign({}, KT_TAX, { includes_night_premium: true, overtime_base: false });
  /* 早遅手当・日曜出勤手当・日曜出勤 割増分は割増（残業代）の単価の基礎に入れない（freee の残業代の単価と同じ・社員は（基本給＋基礎に入る手当）÷月平均所定労働時間、パートは時給のまま・本人指示 2026-12-16） */
  var KT_NOBASE = Object.assign({}, KT_TAX, { overtime_base: false });
  var KT_DEFS = [
    ['kt_night', '夜勤手当（回数）', KT_NIGHT], ['kt_hayaoso', '早遅手当', KT_NOBASE],
    ['kt_commute', '通勤手当（距離）', { income_tax: false, social_ins: true, labor_ins: true, overtime_base: false, attendance_base: false, fixed_wage: false, min_wage: false, prorate: false, includes_night_premium: false }],
    ['kt_newyear', '年末年始手当', KT_NOBASE], ['kt_sunday', '日曜出勤手当', KT_NOBASE], ['kt_sunday_h', '日曜出勤 割増分', KT_NOBASE],
    ['kt_dist', '移動距離手当', { income_tax: false, social_ins: false, labor_ins: false, overtime_base: false, attendance_base: false, fixed_wage: false, min_wage: false, prorate: false, includes_night_premium: false }],
    ['kt_oncall', 'オンコール手当', KT_NOBASE]   /* 交通費込みの1回の額なので全額を課税（仮置き 2026-12-22） */
  ];
  function isKtDef(a) { var C0 = window.PayrollCalc; return !!(C0 && typeof C0.ktCodeOf === 'function' && C0.ktCodeOf(a)); }
  function ktMissing(one) { return KT_DEFS.filter(function (x) { return !alwOf(x[0]) && (!one || x[0] === one); }); }
  function ktSameName(x) { var sq = function (v) { return String(v || '').replace(/[\s\u3000]+/g, ''); }; return bs.allowances.some(function (a) { return a.code !== x[0] && sq(a.name) === sq(x[1]); }); }   /* 空白は全部除いて比べる（計算の dup_allow と同じ見方・再審査 2026-12-09） */
  function ktMake(btn) {
    if (!isAdmin() || busy || !bs) return;
    /* 同じ名前の定義が別の code で既にある時は作らない（二重に払わない・反証レビュー 2026-12-09・文は仮置き） */
    var one = btn && btn.getAttribute ? btn.getAttribute('data-code') : null;   /* 1つだけ作る（オンコール手当・2026-12-22）。無い時は足りない分を全部 */
    var sameNm = [], miss = ktMissing(one).filter(function (x) { if (ktSameName(x)) { sameNm.push(x[1]); return false; } return true; });
    var skipTx = sameNm.length ? '同じ名前の定義があるため作りませんでした: ' + sameNm.join('、') : '';
    if (!miss.length && one === 'kt_oncall' && skipTx) { say(skipTx + '。前の「オンコール手当」を職員の給与設定の手当から外し、「直す」で名前を変えて隠してから、もう一度押してください（両方あると二重に払うため）。'); return; }   /* 次にすることを出す（反証レビュー 2026-12-23・文は仮置き） */
    if (!miss.length) { say(skipTx || '勤怠の手当の定義は、もう全部あります。'); return; }
    ask('次の手当の定義を作ります（支給・数え方は勤怠の手当）。\n' + miss.map(function (x) { return '・' + x[1] + '（' + x[0] + '）'; }).join('\n') + (skipTx ? '\n\n' + skipTx : '') +
      '\n\n所得税・社会保険・労働保険の扱いは仮の値です。作った後に、それぞれの「直す」で確かめてください。作りますか？').then(function (ok) {
      if (!ok || !bs) return null;
      var ord = bs.allowances.reduce(function (m, a) { return Math.max(m, num(a.order)); }, 0), made = 0, my = gen;
      var done = hold(btn, '作っています…');
      return miss.reduce(function (p, x) {
        return p.then(function () {
          if (my !== gen || alwOf(x[0])) return null;   /* 待つ間に読み直した・ほかの人が作った時は作らない */
          if (ktSameName(x)) { if (skipTx.indexOf(x[1]) < 0) skipTx = (skipTx ? skipTx + '、' : '同じ名前の定義があるため作りませんでした: ') + x[1]; return null; }
          ord += 1;
          var d = { code: x[0], name: x[1], sec: 'pay', calc: 'count', order: ord, round: 'none', hidden: false, attrs: Object.assign({}, x[2]) };
          return rpc('payroll_allowance_put', { p_def: d, p_rev: 0 }).then(okOr).then(function () { made++; });
        });
      }, Promise.resolve()).then(function () {
        done(); toast(made + '件の勤怠の手当の定義を作りました。計算し直してください。'); if (skipTx) say(skipTx); return load(true);
      })['catch'](function (e) { done(); var r = fail(e, '勤怠の手当の定義を作る'); if (made && view === 'app') { toast(made + '件は作りました。'); load(true); } return r; });
    });
  }
  function alwOf(code) { for (var i = 0; i < bs.allowances.length; i++) if (bs.allowances[i].code === code) return bs.allowances[i]; return null; }
  function openAlw(code) {
    if (!isAdmin()) return;
    var a = code ? alwOf(code) : null, at = obj(a && a.attrs), C0 = window.PayrollCalc, def = C0 && C0.attrsOf ? C0.attrsOf(a || {}) : {};
    var h = '<div class="kv">' + (a ? '<span>コード</span><b>' + esc(a.code) + '</b>' : inp('w-code', 'コード（英数字・「_」「-」・40字まで）', '', ' maxlength="40"')) +
      inp('w-name', '名前', a ? a.name : '', ' maxlength="40"') + sel('w-sec', '区分', a ? a.sec : 'pay', [['pay', '支給'], ['deduct', '控除']]) + sel('w-calc', '数え方', a ? a.calc : 'fixed', CALC_KIND) +
      inp('w-order', '並び（小さい順）', a ? num(a.order) : '', NUMA) + sel('w-round', '回数・時間で数える時の端数', a && a.round ? a.round : 'ceil', [['ceil', '切り上げ'], ['floor', '切り捨て'], ['round', '四捨五入']]) + '</div>';
    h += '<fieldset><legend>扱い（印の無い所は計算の既定）</legend><div class="row">' + ATTRS.map(function (x) { return chk('w-a-' + x[0], x[1], typeof at[x[0]] === 'boolean' ? at[x[0]] : !!def[x[0]]); }).join('') + '</div></fieldset>';
    h += '<div class="row">' + chk('w-hidden', '隠す（職員の給与設定に出さない）', !!(a && a.hidden)) + '</div>';
    openDlg(a ? '手当・控除を直す' : '手当・控除を足す', h, '<button type="button" class="btn" data-act="dlg-close">やめる</button><button type="button" class="btn pri" data-act="alw-go">保存する</button>', { mode: 'alw', code: code || null, dirtyCheck: true });
  }
  function alwGo(btn) {
    if (!isAdmin() || !dlgCtx || dlgCtx.mode !== 'alw') return;
    var a = dlgCtx.code ? alwOf(dlgCtx.code) : null, code = a ? a.code : v('w-code'), name = v('w-name');
    if (!a && !/^[A-Za-z0-9_-]{1,40}$/.test(code)) { say('コードは英数字と「_」「-」で40字までにしてください。'); return; }
    if (!a && alwOf(code)) { say('同じコードがもうあります。'); return; }
    if (!name) { say('名前を書いてください。'); return; }
    var ord = nOr('w-order'); if (ord !== ord || (ord != null && ord % 1)) { say('並びは整数で書いてください。'); return; }
    /* 今の定義を写してから上書きする（画面に無い鍵 unit・freee_id などを消さない） */
    var d = a ? JSON.parse(JSON.stringify(a)) : {};
    delete d.rev;
    d.code = code; d.name = name; d.sec = v('w-sec'); d.calc = v('w-calc'); d.order = ord == null ? 0 : ord; d.round = v('w-round'); d.hidden = on('w-hidden');
    var at = Object.assign({}, obj(d.attrs)); ATTRS.forEach(function (x) { at[x[0]] = on('w-a-' + x[0]); });
    /* wage_out は統合 0157 より前の DB が知らない印なので、付けた時と前に値があった時だけ送る（手当の月の上限 cap と同じ守り・2026-12-05） */
    if (at.wage_out === false && !('wage_out' in obj(d.attrs))) delete at.wage_out;
    d.attrs = at;
    var done = hold(btn, '保存しています…');
    rpc('payroll_allowance_put', { p_def: d, p_rev: a ? a.rev : 0 }).then(okOr).then(function () { done(); closeDlg(); toast('手当・控除の定義を保存しました。計算し直してください。'); return load(true); })['catch'](function (e) { done(); fail(e, '手当の定義の保存'); });
  }

  /* 操作の記録（管理者だけ・統合 0102 の payroll_audit_get・直近30日）。前と後の中身は出さず、何を・いつ・だれが・理由だけ */
  var ACT_NAME = { run_save: '下書き保存', run_confirm: '確定', run_unconfirm: '確定の取り消し', run_stale: '確定の断り（入力が変わった）', profile_put: '職員の給与設定', bank_put: '口座', bank_export: '振込データの口座の受け取り',
    bank_export_stale: '振込データの断り（口座が直された）', settings_put: '給与の設定', allowance_put: '手当・控除の定義', member_add: '名簿に足す', member_remove: '名簿から外す', member_auto_remove: '名簿から自動で外す', import: 'freee からの取り込み',
    export_zengin: '振込データの書き出し', export_journal: '仕訳の書き出し', export_ledger: '賃金台帳の書き出し', export_payslip: '明細の印刷', export_csv: '明細一覧の書き出し',
    export_zengin_again: '振込データをもう一度書き出す確かめ', bank_export_again_ng: '振込データの断り（もう一度の書き出しの確かめが無い）',
    freee_slips_put: '過去の明細（freee）の取り込み', freee_slips_view: '過去の明細（freee）の回を見た', freee_slips_person: '過去の明細（freee）を人で見た' };
  function auditHtml() {
    var h = '<div class="cd"><h2>操作の記録（直近30日・管理者だけ）</h2><p class="help">確定・取り消し・設定や口座の変更・書き出しの記録です。口座は記録にも下4桁しか残りません。</p>';
    if (audit === null) return h + '<button type="button" class="btn" data-act="aud-load">記録を読む</button></div>';
    if (!audit.length) return h + '<p class="help">この30日の記録はありません。</p><button type="button" class="btn" data-act="aud-load">読み直す</button></div>';
    var nameOf = {}; bs.profiles.forEach(function (p) { nameOf[p.staff_id] = p.name; });
    return h + '<div class="tw"><table><thead><tr><th>日時</th><th>操作</th><th>月分</th><th>職員</th><th>した人</th><th>理由</th></tr></thead><tbody>' + audit.map(function (r) {
      return '<tr><td>' + esc(at(r.at)) + '</td><td>' + esc(ACT_NAME[r.action] || r.action) + '</td><td>' + esc(isYm(r.ym) ? ymText(r.ym) : '') + '</td><td>' + esc(r.staff_id ? (r.action === 'freee_slips_person' ? 'freee の従業員（番号 ' + r.staff_id + '）' : (nameOf[r.staff_id] || '（今の名簿にいない人）')) : '') + '</td><td>' + esc(r.by || '') + '</td><td>' + esc(r.reason || '') + '</td></tr>';
    }).join('') + '</tbody></table></div><button type="button" class="btn" data-act="aud-load">読み直す</button></div>';
  }
  function audLoad(btn) {
    if (!isAcctAdmin()) return;
    var done = hold(btn, '読んでいます…'), to = new Date(Date.now() + 60000), from = new Date(to.getTime() - 30 * 86400000), my = gen;
    rpc('payroll_audit_get', { p_from: from.toISOString(), p_to: to.toISOString() }).then(okOr).then(function (r) {
      done(); if (my !== gen || view !== 'app') return;
      audit = arr(r.rows).filter(function (x) { return x && typeof x.action === 'string'; }).map(function (x) { return { at: x.at, action: x.action, ym: x.ym, staff_id: x.staff_id, by: x.by, reason: x.reason }; });
      paint();
    })['catch'](function (e) { done(); fail(e, '記録の読み込み'); });
  }

  function memLoad() {
    rpc('payroll_members_get', {}).then(okOr).then(function (r) {
      members = arr(r.members).filter(function (m) { return m && typeof m.email === 'string'; }).map(function (m) { return { email: m.email, role: m.role || null, active: m.active !== false, isAdmin: typeof m.is_admin === 'boolean' ? m.is_admin : null }; });   /* isAdmin が null＝0226 の前の DB（印のボタンを出さない） */
      paint();
    })['catch'](function (e) { fail(e, '名簿の読み込み'); });
  }
  /* 1人ずつ足す・外す（統合 0102 の payroll_members_put(p_email, p_on)） */
  function memPut(email, onv, btn) {
    var done = hold(btn, '保存しています…');
    rpc('payroll_members_put', { p_email: email, p_on: onv }).then(okOr).then(function () { done(); toast('給与の名簿を保存しました。'); memLoad(); })['catch'](function (e) { done(); fail(e, '名簿の保存'); });
  }

  /* 給与の管理者の印を付ける・外す（統合 0226 の payroll_members_admin_put・アカウントの管理者だけ） */
  function memAdmPut(email, onv, btn) {
    if (!isAcctAdmin()) return;
    var done = hold(btn, '保存しています…');
    rpc('payroll_members_admin_put', { p_email: email, p_on: onv }).then(okOr).then(function () { done(); toast(onv ? '給与の管理者にしました。次に給与の画面を開いた時から効きます。' : '給与の管理者を外しました。'); memLoad(); })['catch'](function (e) {
      done(); if (noDb(e)) { toast('この機能はまだ使えません（データベースの準備中）。'); return; } fail(e, '給与の管理者の保存');
    });
  }

  /* ── 15分操作が無ければ金額を消す ── */
  function mask() {
    if (masked || view !== 'app') return;
    masked = true; maskGen++; closeDlg(); importRows = null; printList = null; audit = null; put($('p-print'), '');
    bPrint = null;   /* 賞与の紙の用意も捨てる（2026-11-23） */
    yePrint = null; yeReset(); stReset();   /* 年末調整の申告・累計・取り込み・紙も捨てる（2026-11-23） */
    prevL = null; taxB = null; shB = null; tkB = null;   /* 前月比更新レポートの前月の行と、所得税徴収高計算書の賞与の合計も捨てる（2026-11-29） */ fzReset(); ffReset();   /* 過去の明細（freee）の読んだ明細・取り込みも捨てる（2026-12-19） */
    paint();
  }
  function paintMasked() {
    put($('p-main'), '<div class="cd masked" role="status"><h2>金額を隠しました</h2><p>15分のあいだ操作が無かったため、給与の金額を画面から消しました（席を離れた時の覗き見を防ぐため）。保存していない計算は残っています。</p><button type="button" class="btn pri" data-act="unmask">金額を表示する</button></div>');
  }
  function unmask(btn) {
    var done = hold(btn, '確かめています…');
    Promise.resolve().then(function () { return window.SUAuth.check({ fresh: true }); }).then(function (st) {
      done();
      if (swapped()) { swapReload(); return; }   /* 隠している間にほかのアカウントに替わった */
      if (!st || st.status !== window.SUAuth.STATUS.OK || st.role !== role || st.aal !== 'aal2') { location.reload(); return; }
      masked = false; lastAct = Date.now();
      /* 隠している間に名簿から外された・権限が変わったかを DB に確かめ直す（42501 なら覆いに倒れる）。計算した物は読み直しで捨てない */
      return load(true);
    }, function () { done(); toast('ログインを確かめられませんでした。通信を確かめてから、もう一度押してください。'); });
  }
  function idleCheck() { if (view === 'app' && !masked && Date.now() - lastAct > IDLE_MS) { if (pinOn) pinLockNow('idle'); else mask(); } }

  /* ── 給与専用の暗証番号（統合 0110・2026-11-20 代表者の指示）──
     開いた時・15分さわらない時・「鍵をかける」で鍵の画面を出し、番号が合った時だけ中身を読む。鍵の行の期限はデータベースが決め（15分・統合 0248）、
     画面はさわった時に1分ごとに延ばす。番号は画面の入力欄にだけあり、端末にも記録にも残さない。
     データベースに暗証番号の関数がまだ無い時（0110 の前）は、今までどおり開く（pinOn=false） */
  var pinOn = false, pinSt = null, pinMsg = '', lastTouch = 0, pinGen = 0, PIN_RE = /^[0-9]{4,6}$/;
  /* 開けた時に、前に開けてから違えられた回数（統合 0144 の missed・2026-11-28 代表者の決定）。1以上の整数の時だけ帯に出し、鍵の画面に戻ったら消す。
     missed の無い古い DB・形の違う値では 0（何も出さない）。数はメモリだけ（端末に残さない） */
  var pinMissN = 0;
  function pinMissOf(r) { var m = r && r.missed; return typeof m === 'number' && isFinite(m) && m >= 1 && Math.floor(m) === m ? m : 0; }
  function pinMissHtml() { return pinMissN ? '<div class="band warn" role="status">' + esc('前に開けてから ' + pinMissN + ' 回、暗証番号が違えられていました。心当たりがなければ管理者に知らせてください。') + '</div>' : ''; }
  /* 同じブラウザのタブどうしで「鍵をかけた」を知らせ合う（同じログインは開いた時刻を分け合うため。番号・中身は送らない） */
  var pinCh = null; try { if (window.BroadcastChannel) pinCh = new window.BroadcastChannel('su-payroll-pin'); } catch (_) { pinCh = null; }
  var PIN_NG = {
    badpin: '暗証番号は4〜6桁の数字で入れてください。',
    wrong: '暗証番号が違います。',
    oldpin: '今の暗証番号が違います。',
    notset: '暗証番号がまだ決まっていません。',
    admin_target: '管理者と給与の管理者の暗証番号は、アカウントの管理者だけが消せます。',   /* 0226・文は仮置き */
    nosession: 'ログインを確かめられませんでした。ログインの画面からログインし直してください。',
    reason: '理由を書いてください（200字まで）。',
    badshape: 'メールの形が違います。',
    self: '自分の暗証番号はここでは消せません。ほかの管理者に消してもらってください。'
  };
  function pinHm(t) { var d = new Date(t); return isNaN(d.getTime()) ? '' : d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }
  function pinErr(r) {
    var e = r && r.error;
    if (e === 'locked') return '暗証番号を5回続けて間違えたため、' + (r.until ? pinHm(r.until) + ' まで' : 'しばらく') + '止めています。時間をおいてから入れてください。';
    if ((e === 'wrong' || e === 'oldpin') && r.left != null) return PIN_NG[e] + '（あと ' + r.left + ' 回間違えるとしばらく止めます）';   /* 止める長さは回ごとに延びる（0110）・DB は次の長さを返さないので分数を書かない */
    return PIN_NG[e] || 'うまくいきませんでした（' + String(e || '') + '）。';
  }
  /* 起動の時: 状態を読み、開いていても一度鍵をかけてから鍵の画面を出す（読み込み直しのたびに番号を入れる） */
  /* 給与の管理者の印（0226）は鍵の状態の答え（admin）で受け取る。真偽でない・無い時は印なし（0226 の前の DB では事務所の人は偽） */
  function payAdminFrom(r) { payAdmin = !!(r && r.admin === true); }
  function pinStart() {
    return rpc('payroll_pin_status').then(function (r) {
      /* 開いたままのログインでも、開くたびに番号を入れる（鍵はこの画面だけにかけ、データベースの鍵はかけない＝ほかのタブを巻き込まない） */
      /* 給与の管理者の印（0226）を受け取る。読み込み直す前に「設定」のタブを見ていた給与の管理者は、印が分かった今そのタブへ戻す（起動の時はまだ印が分からず今月の給与にしてある） */
      payAdminFrom(r); if (isAdmin() && !fromKin && tab === 'run' && lsGet(LS_TAB) === 'settings') tab = 'settings';
      pinOn = true; pinSt = r; showLock(''); return null;
    }, function (e) {
      if (noDb(e)) { pinOn = false; view = 'app'; $('p-app').hidden = false; return load(false); }   /* 0110 の前の DB: 今までどおり */
      if (e && e.code === '42501') { showGate(isAal(e) ? 'mfa' : 'denied'); return null; }
      note('暗証番号の状態', e); showGate('error'); return null;
    });
  }
  function pinStatusThen(msg) {
    var my = pinGen;   /* 答えの前に開いた・別の鍵の画面に変わった時は捨てる */
    return rpc('payroll_pin_status').then(function (r) { if (my !== pinGen) return null; pinSt = r; payAdminFrom(r); if (tab === 'settings' && !isAdmin()) tab = 'run'; showLock(msg || ''); return null; }, function (e) {
      if (my !== pinGen) return null;
      if (e && e.code === '42501') { showGate(isAal(e) ? 'mfa' : 'denied'); return null; }
      note('暗証番号の状態', e);
      /* 通信の失敗では覆いに倒さない（保存していない計算を消さない）。鍵の画面のまま知らせる */
      if (pinSt) { showLock(msg || ''); pinSay('通信できませんでした。電波・Wi-Fi を確かめて、もう一度入れてください。'); return null; }
      showGate('error'); return null;
    });
  }
  /* 鍵の画面。保存していない計算は画面のメモリに残す（番号が合えば続きから使える）。金額・明細・窓・印刷は消す */
  function showLock(msg) {
    view = 'lock'; pinGen++; masked = false; maskGen++; closeDlg(); bs = null; kinBand = null; importRows = null; printList = null; audit = null; members = null;
    bb = null; bGen++; bLoading = false; bPrint = null;   /* 賞与の読んだ物も捨てる（入れた賞与額はメモリに残す・2026-11-23） */
    yePrint = null; yeReset(); stReset();   /* 年末調整の物も捨てる（2026-11-23） */
    prevL = null; taxB = null; shB = null; tkB = null;   /* 前月比更新レポートの前月の行と、所得税徴収高計算書の賞与の合計も捨てる（2026-11-29） */ fzReset(); ffReset();   /* 過去の明細（freee）の読んだ明細・取り込みも捨てる（2026-12-19） */
    pinMsg = msg || ''; pinMissN = 0;   /* 0144: 違えられた回数の帯は鍵の画面に戻ったら消す */
    $('p-app').hidden = true; put($('p-main'), ''); put($('p-print'), '');
    var st = pinSt || {}, g = $('p-gate'); g.hidden = false;
    var pinIn = function (id, label) {
      /* パスワードの欄にしない（共有の PC のブラウザに番号を覚えさせない）。文字は ● で隠す */
      return '<div class="row"><label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" class="pin" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore aria-describedby="p-pin-msg"></div>';
    };
    var h;
    if (!st.set) {
      h = '<h2>給与の暗証番号を決めてください</h2><p>給与の画面は、開くたびにあなただけが知る暗証番号（4〜6桁の数字）を入れて使います。事務所の PC を使ったほかの職員が、給与を開いてしまわないためです。</p>' +
        pinIn('p-pin1', '暗証番号（4〜6桁）') + pinIn('p-pin2', 'もう一度') +
        '<div class="row"><button type="button" class="btn pri" data-act="pin-set">決めて開く</button></div>';
    } else {
      h = '<h2>給与の暗証番号を入れてください</h2><p>' + (msg === 'idle' ? '15分のあいだ操作が無かったため、鍵をかけました。' : msg === 'manual' ? '鍵をかけました。' : msg === 'manual-other' ? 'ほかのタブで鍵をかけました。' : msg === 'expired' ? '鍵がかかっています。' : msg === 'account' ? 'ほかのタブでログインが変わったため、鍵をかけました。' : '') +
        '給与の画面を開くには、あなたの暗証番号を入れてください。</p>' + pinIn('p-pin', '暗証番号') +
        '<div class="row"><button type="button" class="btn pri" data-act="pin-open">開く</button></div>' +
        (st.admin && isAcctAdmin() ? '<p class="help">番号を忘れた時は、ほかの管理者に「設定」のタブで消してもらってください（管理者が1人の時は、代表者の手順で消します）。</p>' :
          '<p class="help">番号を忘れた時は、管理者に「設定」のタブで暗証番号を消してもらってください。</p>');
      if (st.locked_until) msg = 'locked';
    }
    h += '<p id="p-pin-msg" class="help" role="alert">' + (st.locked_until ? esc(pinErr({ error: 'locked', until: st.locked_until })) : (msg && !/^(idle|manual|manual-other|expired|account)$/.test(msg) ? esc(msg) : '')) + '</p>' +
      '<p><a class="btn" href="index.html">メニューへ戻る</a></p>';
    put(g, h);
    var f = $('p-pin1') || $('p-pin'); if (f) try { f.focus(); } catch (_) {}
  }
  function pinVal(id) { var el = $(id); var x = el ? String(el.value || '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).trim() : ''; if (el) el.value = ''; return x; }
  function pinSay(t) { var el = $('p-pin-msg'); if (el) el.textContent = t; }
  function pinOpened() {
    if (swapped()) { swapReload(); return Promise.resolve(null); }   /* 鍵の画面の間にほかのアカウントに替わった */
    view = 'app'; pinGen++; $('p-gate').hidden = true; put($('p-gate'), ''); $('p-app').hidden = false;
    lastAct = Date.now(); lastTouch = Date.now(); paintLockBtn();
    return load(true);
  }
  function pinSetGo(btn) {
    var a = pinVal('p-pin1'), b2 = pinVal('p-pin2');
    if (!PIN_RE.test(a)) { pinSay(PIN_NG.badpin); return; }
    if (a !== b2) { pinSay('2回入れた番号が違います。もう一度入れてください。'); return; }
    var done = hold(btn, '決めています…');
    rpc('payroll_pin_set', { p_pin: a, p_old: null }).then(function (r) {
      done();
      if (!r || r.ok !== true) { pinSay(pinErr(r)); return null; }
      toast('暗証番号を決めました。次からは開くたびにこの番号を入れてください。');
      return r.unlocked ? pinOpened() : pinStatusThen();
    }, function (e) { done(); pinFail(e); });
  }
  function pinOpenGo(btn) {
    var a = pinVal('p-pin');
    if (!PIN_RE.test(a)) { pinSay(PIN_NG.badpin); return; }
    var done = hold(btn, '確かめています…');
    rpc('payroll_pin_unlock', { p_pin: a }).then(function (r) {
      done();
      if (!r || r.ok !== true) { pinSay(pinErr(r)); return null; }
      pinMissN = pinMissOf(r);   /* 0144: 前に開けてから違えられた回数（帯は描き直しのたびに出す） */
      return pinOpened();
    }, function (e) { done(); pinFail(e); });
  }
  function pinFail(e) {
    if (e && e.code === '42501') { showGate(isAal(e) ? 'mfa' : 'denied'); return; }
    note('暗証番号', e); pinSay('通信できませんでした。電波・Wi-Fi を確かめて、もう一度押してください。');
  }
  /* 設定のタブ（管理者）: 名簿の人の番号を消す */
  function pinReset(email, btn) {
    var reason = '';
    var p = window.SUDialog && window.SUDialog.prompt ? window.SUDialog.prompt(email + ' の暗証番号を消します。消した人は、次に給与を開く時に番号を決め直します。理由を書いてください。', '')
      : Promise.resolve(window.prompt(email + ' の暗証番号を消します。理由を書いてください。', ''));
    var mg = maskGen;
    p.then(function (x) {
      if (x == null || mg !== maskGen || view !== 'app') return null;   /* 窓の間に鍵がかかった・金額を隠した時は送らない */
      reason = String(x).trim(); if (!reason) { say('理由を書いてください。'); return null; }
      var done = hold(btn, '消しています…');
      return rpc('payroll_pin_reset', { p_email: email, p_reason: reason }).then(function (r) {
        done();
        if (r && r.ok === true) { toast(email + ' の暗証番号を消しました。'); return null; }
        say(r && r.error === 'notset' ? 'この人はまだ暗証番号を決めていません。' : pinErr(r));
        return null;
      }, function (e) { done(); fail(e, '暗証番号を消す'); });
    });
  }
  /* 鍵をかける（ボタン・15分さわらない時）。保存していない計算は残す */
  function pinLockNow(why) {
    if (!pinOn || view !== 'app') return;
    var w = why || 'manual';
    /* 「鍵をかける」はデータベースの鍵もかけ、同じブラウザのほかのタブにも知らせる。15分さわらない・ほかのタブの知らせは、この画面だけ鍵の画面にする */
    if (w === 'manual') {
      rpc('payroll_pin_lock').then(function () { return null; }, function (e) { note('鍵をかける', e); });
      try { if (pinCh) pinCh.postMessage('lock'); } catch (_) {}
    }
    pinSt = pinSt || { set: true }; pinSt.set = true; pinSt.locked_until = null;
    showLock(w);
  }
  /* さわった時に1分ごとに延ばす。延ばせなかった（期限が切れた）時は鍵の画面へ */
  function pinTouch() {
    if (!pinOn || view !== 'app' || Date.now() - lastTouch < 60000) return;
    lastTouch = Date.now();
    rpc('payroll_pin_touch').then(function (r) {
      if (view === 'app' && r && r.unlocked === false) pinRecheck();
    }, function (e) { if (e && e.code === '42501') pinRecheck(); else note('鍵の延長', e); });
  }
  /* 断られた（42501）時: 鍵がかかっただけなら鍵の画面、名簿から外されたなら覆い */
  function pinRecheck() { if (!pinOn) return false; if (view === 'lock') return true; pinStatusThen('expired'); return true; }   /* 鍵の画面の間に届いた断りでは描き直さない */
  function paintLockBtn() { var b = $('p-lock'); if (b) b.hidden = !pinOn; }

  /* ── 覆い ── */
  var GATE = {
    mfa: ['二段階のログインを済ませてください', '給与の画面は、二段階のログイン（認証アプリの6桁）を済ませた時だけ開けます。ログインの画面で6桁を入れてから開き直してください。'],
    denied: ['給与の画面は開けません', 'このアカウントは給与の名簿に入っていません（または区分が「総務」ではありません）。給与の金額を見られるのは、管理者と、区分が「総務」で給与の名簿に入った人だけです。必要な時は管理者に伝えてください。'],
    nocalc: ['画面の部品を読み込めませんでした', 'ページを読み込み直してください。直らない時は管理者に知らせてください。'],
    error: ['ログインを確かめられませんでした', '電波・Wi-Fi を確かめてから、ページを読み込み直してください。']
  };
  function showGate(why) {
    view = 'gate'; masked = false; closeDlg(); bs = null; calc = null; importRows = null; audit = null; members = null;
    bGen++; bLoading = false; bonusClear();   /* 賞与も捨てる（2026-11-23） */
    yePrint = null; yeReset(); stReset();   /* 年末調整も捨てる（2026-11-23） */
    prevL = null; taxB = null; shB = null; tkB = null;   /* 前月比更新レポートの前月の行と、所得税徴収高計算書の賞与の合計も捨てる（2026-11-29） */ fzReset(); ffReset();   /* 過去の明細（freee）の読んだ明細・取り込みも捨てる（2026-12-19） */
    $('p-app').hidden = true; put($('p-main'), ''); put($('p-print'), '');
    var g = GATE[why] || GATE.denied, gt = $('p-gate'); gt.hidden = false;
    put(gt, '<h2>' + esc(g[0]) + '</h2><p>' + esc(g[1]) + '</p><p><a class="btn pri" href="login.html?next=payroll.html">ログインの画面へ</a> <a class="btn" href="index.html">メニューへ戻る</a></p>');
  }
  function showField() {
    view = 'field';
    var g = $('p-gate'); g.hidden = false;
    put(g, '<h2>この画面は事務所のパソコンで使います</h2><p>この端末は「現場」として設定されているため、給与の画面は開きません。</p><p><a class="btn" href="index.html">メニューへ戻る</a></p>');
  }

  /* ── 操作 ── */
  function setTab(t) {
    if (TABS.indexOf(t) < 0 || (t === 'settings' && !isAdmin())) t = 'run';
    if (t !== tab) fromKin = null;   /* 来た印はタブを変えたら使わない（2026-11-26） */
    tab = t; lsSet(LS_TAB, t); paint();
    if (t === 'run') autoTry();   /* ほかのタブで開いていた時は、今月の給与へ切り替えた時に判定する（2026-11-26） */
    var b = document.querySelector('.tabs [data-tab="' + t + '"]'); if (b && document.activeElement && document.activeElement.closest && document.activeElement.closest('.tabs')) b.focus();
  }
  function setYm(nv) {
    if (!isYm(nv) || nv === ym || held()) { $('p-ym').value = ym; return; }   /* 保存・確定の答えを待つ間は月分を変えない（結果を知らせられなくなるため・2026-12-26） */
    if (isDirty()) {
      $('p-ym').value = ym;
      ask('保存していない計算・調整があります。月分を変えると捨てます。よろしいですか？').then(function (ok) { if (ok) { dirty = false; adjEdits = {}; importRows = null; calc = null; setYm(nv); } });
      return;
    }
    fromKin = null; warnOnly = false;   /* 来た印・警告の絞りは月分を変えたら捨てる（2026-11-26） */
    ym = nv; $('p-ym').value = nv; paintHop(); if (STU()) STU().onYm(); bs = null; prevL = null; taxB = null; shB = null; tkB = null; calc = null; adjEdits = {}; dirty = false; openSid = null; slipSid = null; importRows = null; zcheck = null; notice = null; loadErr = null;
    load(false);
  }
  function bind() {
    bonusBind();
    if (PLI()) PLI().bind(function () { if (view === 'app' && (tab === 'run' || tab === 'bonus') && !masked) paint(); });
    document.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button') : null;
      if (!b || b.disabled) return;
      var t = b.getAttribute('data-tab');
      if (t) { if (b.hasAttribute('data-st-teiji') && STU() && typeof STU().teiji === 'function') STU().teiji(); setTab(t); return; }
      var a = b.getAttribute('data-act'), sid = b.getAttribute('data-sid');
      if (!a) return;
      if (a === 'dlg-close') { if (busy) return; if (!dlgDirty()) closeDlg(); else { var c0 = dlgCtx; ask('入れた内容を捨てて閉じますか？').then(function (ok) { if (ok && dlgCtx === c0) closeDlg(); }); } }
      else if (a === 'reload') load(false);
      else if (a === 'compute') doCompute();
      else if (a === 'warn-only') { warnOnly = !warnOnly; paint(); }
      else if (a === 'save') saveDraft(b);
      else if (a === 'confirm') openConfirm();
      else if (a === 'confirm-go') confirmGo(b);
      else if (a === 'unconfirm') openUnconfirm();
      else if (a === 'unconfirm-go') unconfirmGo(b);
      else if (a === 'adj') openAdj(sid);
      else if (a === 'adj-go') adjGo();
      else if (a === 'split') openSplit(sid);
      else if (a === 'split-go') splitGo();
      else if (a === 'adj-del') adjDel(sid, +b.getAttribute('data-i'));
      else if (a === 'print-one') doPrint(items().filter(function (it) { return it.staff_id === slipSid; }));
      else if (a === 'print-all') doPrint(items().slice());
      else if (a === 'exp') exportGo(b.getAttribute('data-k'), b);
      else if (a === 'prof') openProfile(sid);
      else if (a === 'empcsv') openEmpCsv();
      else if (a === 'empcsv-go') empCsvGo(b);
      else if (a === 'empcsv-all' || a === 'empcsv-none') empChecks().forEach(function (e) { e.checked = a === 'empcsv-all'; });
      else if (a === 'prof-go') profGo(b);
      else if (a === 'bank') openBank(sid);
      else if (a === 'bank-go') bankGo(b);
      else if (a === 'imp-cancel') { importRows = null; importErr = null; paint(); }
      else if (a === 'imp-go') importGo(b);
      else if (a === 'set-go') settingsGo(b);
      else if (a === 'mem-load') memLoad();
      else if (a === 'mem-add') {
        var em = v('m-add').toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { say('メールの形が違います。'); return; }
        if (members.some(function (m) { return m.email === em; })) return;
        memPut(em, true, b);
      }
      else if (a === 'mem-del') {
        var m0 = members[+b.getAttribute('data-i')]; if (!m0) return;
        ask(m0.email + ' を給与の名簿から外しますか？').then(function (ok) { if (ok) memPut(m0.email, false, b); });
      }
      else if (a === 'alw') openAlw(b.getAttribute('data-code'));
      else if (a === 'alw-go') alwGo(b);
      else if (a === 'kt-make') ktMake(b);
      else if (a === 'aud-load') audLoad(b);
      else if (a === 'unmask') unmask(b);
      else if (a === 'pin-set') pinSetGo(b);
      else if (a === 'pin-open') pinOpenGo(b);
      else if (a === 'pin-lock') pinLockNow('manual');
      else if (a === 'mem-adm') {
        var m2 = members && members[+b.getAttribute('data-i')]; if (!m2 || m2.isAdmin === null) return;
        var on2 = !m2.isAdmin;
        ask(on2 ? m2.email + ' を「給与の管理者」にしますか？給与の設定・手当の定義・名簿・確定の取り消しなど、給与の画面の中で管理者と同じ操作ができるようになります。' : m2.email + ' の「給与の管理者」を外しますか？').then(function (ok) { if (ok) memAdmPut(m2.email, on2, b); });
      }
      else if (a === 'pin-reset') { var m1 = members && members[+b.getAttribute('data-i')]; if (m1) pinReset(m1.email, b); }
      else if (/^ye-/.test(a) && YEU() && view === 'app' && !masked) YEU().onClick(yeCtx(), a, b);
      else if (/^st-/.test(a) && STU() && view === 'app' && !masked) STU().onClick(stCtx(), a, b);   /* 定時決定（2026-11-26） */
      else if (/^fz-/.test(a)) { if (FZ() && view === 'app' && !masked && tab === 'freee') FZ().onClick(fzCtx(), a, b); }   /* 過去の明細（freee）（2026-12-19） */
      else if (/^ff-/.test(a)) { if (FF() && view === 'app' && !masked && tab === 'forms') FF().onClick(ffCtx(), a, b); }   /* 帳票（freee と同じ形）（2026-12-25） */
      else if (a.indexOf('b-') === 0) bonusAct(a, b);   /* 賞与（2026-11-23） */
    });
    document.addEventListener('toggle', function (e) {
      var d = e.target;
      if (!d || !d.classList || !d.classList.contains('it')) return;
      var sid = d.getAttribute('data-sid');
      var ch = false;
      if (d.open && openSid !== sid) { openSid = sid; ch = true; }
      else if (!d.open && openSid === sid) { openSid = null; ch = true; }
      if (!ch) return;
      paint();
      /* 描き直した後も、押した行の見出しに手元（フォーカス）を戻す（キーボード・読み上げで迷わない） */
      var all = document.querySelectorAll('details.it');
      for (var i = 0; i < all.length; i++) if (all[i].getAttribute('data-sid') === sid) { var sm = all[i].querySelector('summary'); if (sm) sm.focus(); break; }
    }, true);
    document.addEventListener('change', function (e) {
      var id = e.target && e.target.id;
      if (fileStray(e.target)) return;   /* 今の画面に欄が無い時に届いた選びは使わない（2026-11-27） */
      if (id === 'p-ym') setYm(e.target.value);
      else if (id === 's-who') { slipSid = e.target.value; paint(); }
      else if (id === 'i-file') { var f = e.target.files && e.target.files[0]; importFile(f); e.target.value = ''; }
      else if (id === 'fz-year' || id === 'fz-file') { if (FZ() && view === 'app' && !masked && tab === 'freee' && (id !== 'fz-file' || isAcctAdmin())) FZ().onChange(fzCtx(), e.target); else if (id === 'fz-file') e.target.value = ''; }   /* 過去の明細（freee）の年と取り込みのファイル（取り込みはアカウントの管理者だけ・2026-12-19） */
      else if (/^ff-/.test(id || '')) { if (FF() && view === 'app' && !masked && tab === 'forms') FF().onChange(ffCtx(), e.target); }
      else if (YEU() && view === 'app' && !masked && (/^ye-/.test(id || '') || (e.target.getAttribute && e.target.getAttribute('data-ye-pick')))) YEU().onChange(yeCtx(), e.target);
      else if (STU() && view === 'app' && !masked && (/^st-/.test(id || '') || (e.target.getAttribute && e.target.getAttribute('data-st-cc') !== null))) STU().onChange(stCtx(), e.target);   /* 定時決定（2026-11-26） */
    });
    /* 過去の明細（freee）の探す欄（描き直さず行を隠すだけ・打った文字はメモリだけ・2026-12-19） */
    document.addEventListener('input', function (e) { if (e.target && e.target.id === 'fz-q' && FZ() && view === 'app' && !masked && tab === 'freee') FZ().onInput(fzCtx(), e.target); });
    document.querySelector('.tabs').addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var vis = TABS.filter(function (t) { return t !== 'settings' || isAdmin(); }), i = vis.indexOf(tab);
      setTab(vis[(i + (e.key === 'ArrowRight' ? 1 : vis.length - 1)) % vis.length]); e.preventDefault();
    });
    $('p-prev').addEventListener('click', function () { setYm(shiftYm(ym, -1)); });
    $('p-next').addEventListener('click', function () { setYm(shiftYm(ym, 1)); });
    $('p-reload').addEventListener('click', function () {
      if (tab === 'freee') { if (FZ() && view === 'app' && !masked) FZ().reload(fzCtx()); return; }   /* 過去の明細（freee）のタブはその明細だけ読み直す（2026-12-19） */
      if (tab === 'forms') { ffReset(); paint(); return; }
      if (tab === 'bonus') { if (!bonusDirty()) { bonusLoad(false); return; } ask('保存していない賞与の入力を捨てて読み直しますか？').then(function (ok) { if (ok) bonusLoad(false); }); return; }   /* 賞与のタブは賞与だけ読み直す */
      if (!isDirty()) { load(false); return; } ask('保存していない計算・調整を捨てて読み直しますか？').then(function (ok) { if (ok) load(false); });
    });
    $('p-dlg').addEventListener('cancel', function (e) {
      if (busy) { e.preventDefault(); return; }
      if (!dlgDirty()) { closeDlg(); return; }
      e.preventDefault();
      var c0 = dlgCtx; ask('入れた内容を捨てて閉じますか？').then(function (ok) { if (ok && dlgCtx === c0) closeDlg(); });
    });
    ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input'].forEach(function (ev) { document.addEventListener(ev, function () { if (!masked && view === 'app') { lastAct = Date.now(); pinTouch(); } }, { passive: true, capture: true }); });
    /* 鍵の画面の欄で Enter を押したら、決める・開くを押したのと同じにする（かな漢字の変換中は除く） */
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing || view !== 'lock' || !e.target || !e.target.classList || !e.target.classList.contains('pin')) return;
      if (e.target.id === 'p-pin1' && $('p-pin2')) { e.preventDefault(); $('p-pin2').focus(); return; }   /* 1つ目の欄の Enter は次の欄へ */
      var b = document.querySelector('#p-gate [data-act="pin-set"], #p-gate [data-act="pin-open"]');
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
    });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) idleCheck(); });
    window.addEventListener('focus', idleCheck);
    setInterval(idleCheck, 15000);
    window.addEventListener('beforeunload', function (e) { if (!leaving && (isDirty() || bonusDirty())) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('beforeunload', function (e) { if (!leaving && FZ() && FZ().busy()) { e.preventDefault(); e.returnValue = ''; } });   /* 過去の明細を送っている途中（2026-12-19） */
    /* 別のタブでログアウトした・別のアカウントでログインした時は、確かめの答えを待たずにすぐ鍵の画面（暗証番号の無い DB では金額を隠す）にする。
       門番（su-app-gate.js）は開けるアカウントに戻ると覆いを外すため、前の人の金額が番号なしで見えた（反証レビュー）。
       同じ人のログインの印の更新（期限の延長）では何もしない。ほかの人に替わった時は読み込み直す */
    window.addEventListener('storage', function (e) {
      if (!e || !(e.key === null || e.key === SESS_KEY)) return;
      var u = sessUid();
      if (u && u === bootUid) return;
      if (view === 'app') { if (pinOn) pinLockNow('account'); else mask(); }
      if (swapped()) swapReload();
    });
    window.addEventListener('storage', function (e) { if (e.key === 'su_device_role' && isField()) location.reload(); });
    window.addEventListener('pageshow', function (e) { if (e && e.persisted && isField()) location.reload(); else if (e && e.persisted && pinOn && view === 'app') pinLockNow('expired'); });   /* 戻るボタンで戻った時は鍵の画面から */
    if (pinCh) pinCh.onmessage = function (e) { if (e && e.data === 'lock' && pinOn && view === 'app') pinLockNow('manual-other'); };
  }

  function boot() {
    if (isField()) { showField(); return; }
    if (!window.SUAppGate) { showGate('nocalc'); return; }
    window.SUAppGate.run('payroll', { dirty: function () { return isDirty() || bonusDirty(); } }).then(function (ok) {
      if (!ok) { view = 'gate'; return null; }
      return window.SUAuth.check().then(function (st) {
        var S = window.SUAuth.STATUS;
        if (!st || st.status === S.ERROR) { showGate('error'); return null; }
        if (st.status !== S.OK) { showGate('denied'); return null; }
        if (st.aal !== 'aal2') { showGate('mfa'); return null; }
        role = st.role; bootUid = sessUid();   /* 開いた時のアカウント（替わったら鍵・読み込み直し） */
        /* 鍵（暗証番号）が決まるまで中身の帯を出さない・押させない（0110 の前の DB では pinStart が出す） */
        view = 'boot';
        $('p-app').hidden = true;
        var t = lsGet(LS_TAB); tab = TABS.indexOf(t) >= 0 && (t !== 'settings' || isAdmin()) ? t : 'run';
        hopFrom(); if (fromKin) tab = 'run';   /* 勤怠管理から来た時は今月の給与のタブで開く（端末のタブより先・payroll_tab は書かない・2026-11-26） */
        ym = hopYm() || todayYm(); $('p-ym').value = ym; paintHop();   /* 勤怠管理から来た時はその月分（2026-11-25） */
        bind(); definePrint();
        try { if (window.SUPerf) window.SUPerf.ready(); } catch (_) {}
        return pinStart();
      });
    })['catch'](function (e) { note('起動', e); showGate('error'); });
  }
  var go = function () { try { boot(); } catch (e) { note('起動', e); } };
  if (window.SUFacility && typeof window.SUFacility.onReady === 'function') window.SUFacility.onReady(go); else go();
  /* 試験だけが読む（画面の動きには使わない） */
  window.__payrollTest = { osMin: osMin, osFmt: osFmt, osText: osText, adjText: adjText, attSame: attSame, normBoot: normBoot, figures: figures, totals: totals, parseCsv: parseCsv, decode: decode, importCols: importCols, buildImport: buildImport, missingOf: missingOf, attFromKintai: attFromKintai, verifyKintai: verifyKintai, KT_DEFS: KT_DEFS, isBlockWarn: isBlockWarn, toSave: toSave, qtyText: qtyText, TABS: TABS, IDLE_MS: IDLE_MS,
    flowSteps: flowSteps, bonusNorm: bonusNorm, bonusYtd: bonusYtd, bonusPrevOf: bonusPrevOf, bonusToSave: bonusToSave, bonusBlocks: bonusBlocks, bonusShoyoCsv: bonusShoyoCsv, bonusNoDb: bonusNoDb, bonusBlankMsg: bonusBlankMsg, bonusNoProfile: bonusNoProfile, bonusBlankTargets: bonusBlankTargets };
})();
