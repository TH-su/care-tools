/* cs-recon.js — 週間計画の「🧾 請求の照合」の窓（2026-12-18 新設・本人指示／2026-12-19 介護度だけに絞る・代表者の決定）
 *
 * 国保連へ出した請求の CSV を選ぶと、請求の介護度を、その提供月の受け口 cs-units の答えた介護度（入居者マスタの認定期間から決まる）と突き合わせる。
 * 回数・加算・減算は確かめない（週間計画は実績ではないため）。
 * 決まり（照らし方・過誤申立の1行）は cs-recon-calc.js の純関数だけに置く。この部品は読み込み・呼び出し・描き方だけ。
 *
 *   ・使えるのは、受け口 cs-units と同じ時だけ（新しい保存先の道・事務所の端末・事務所か管理者としてログイン＝週間計画の csUCan_）。
 *     試算・予約の編集・過去の計画を見る間は使わない（盤面が本物の予定でないため）
 *   ・CSV はメモリだけ（端末に残さない・送らない）。窓を閉じたら捨てる。受け口へ送るのは今までと同じ番号・介護度・福祉用具・負担割合と予定の7項目だけ
 *   ・被保険者番号は入居者マスタの一覧（SUResRead の getBulk・新しい保存先だけ・Google へは流さない）から番号と被保険者番号だけを拾い、照らし合わせの鍵にだけ使う
 *   ・氏名は介護度の違いのある方だけ窓の中に出す。請求にあって週間計画に居ない方・比べられない方は数だけ
 *   ・端末に残すのは月・件数・種類だけ（localStorage の cs_recon_last・cs-recon-calc.js の summaryOf）
 *   ・画面だけで印刷しない（窓 #mk-recon は週間計画の @media print の隠す並びに入れてある）
 *   ・請求の CSV は訪問・通所・総合事業・月遅れでファイルが分かれるので、まとめて選べる（cs-recon-calc.js の mergeBills）
 *   ・週間計画の大域の関数（csPlanModal_・csPlanEl_・csPlanBtn_・csUCan_・csUWhyText_・csUResBody_・csUInvoke_・csProfileUnitPrice_・
 *     suGetDeviceRole・showToast・csNote_）と DB・SIM_ON を使う。画面の後ろで読む
 */
(function () {
  'use strict';
  var KEY = 'cs_recon_last';
  var st = { gen: 0, bill: null, ym: '', res: null, msg: '', ins: null, files: 0, bad: 0 };
  var WAIT = 15000;   /* 入居者マスタと受け口を待つ長さ（週間計画の CS_UNITS_WAIT_MS と同じ） */
  function C() { return window.CsReconCalc || null; }
  function el(tag, cls, text) { return csPlanEl_(tag, cls, text); }
  function note(where, e) { try { csNote_(where, e); } catch (x) { /* 記録できなくても止めない */ } }
  function ymText(ym) { return typeof ym === 'string' && /^\d{4}-\d{2}$/.test(ym) ? (+ym.slice(0, 4)) + '年' + (+ym.slice(5, 7)) + '月提供分' : ''; }
  function field() { try { return suGetDeviceRole() === 'field'; } catch (e) { return false; } }
  function simOn() { try { return typeof SIM_ON !== 'undefined' && !!SIM_ON; } catch (e) { return false; } }

  function lastSummary() {
    var c = C(); if (!c) return null;
    try { return c.readSummary(localStorage.getItem(KEY)); } catch (e) { return null; }
  }
  function saveSummary(res) {
    var c = C(); if (!c) return;
    try {
      var d = new Date(Date.now() + 9 * 3600000);
      var today = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
      var s = c.summaryOf(res, today);
      if (s) localStorage.setItem(KEY, JSON.stringify(s));
    } catch (e) { note('請求の照合の控え', e); }
  }
  function close() {
    st.gen++; st.bill = null; st.res = null; st.ym = ''; st.msg = ''; st.ins = null; st.files = 0; st.bad = 0;
    var mk = document.getElementById('mk-recon'); if (mk) { mk.classList.remove('open'); var md = mk.querySelector('.md'); if (md) md.textContent = ''; }
  }

  function render() {
    var mk = csPlanModal_('mk-recon', 'mk-recon-h');
    if (!mk.dataset.rcBound) {   /* 窓の外を押して閉じた時も CSV と結果をメモリから捨てる */
      mk.dataset.rcBound = '1';
      mk.addEventListener('click', function (e) { if (e.target === mk) close(); });
    }
    var md = mk.querySelector('.md');
    md.textContent = '';
    var hd = el('div', 'md-hd');
    var h = el('h2', '', '🧾 請求の照合'); h.id = 'mk-recon-h';
    var x = el('button', 'md-close', '✕');
    x.type = 'button'; x.setAttribute('aria-label', '閉じる'); x.title = '閉じる';
    x.addEventListener('click', close);
    hd.appendChild(h); hd.appendChild(x);
    md.appendChild(hd);
    var bd = el('div', 'cs-rc-bd');
    bd.appendChild(el('p', '', '国保連へ出した請求の CSV（介護給付費の明細・訪問・通所・総合事業のファイルをまとめて選べます）を選ぶと、請求の介護度が入居者マスタの認定と合っているかを確かめます。回数・加算・減算は確かめません（実績と照らす必要があるため）。'));
    bd.appendChild(el('p', 'cs-rc-note', 'CSV はこの画面のメモリの中だけで読み、端末には残しません。介護度の違いのある方だけ氏名を出します。'));
    var last = lastSummary();
    if (last && !st.res) {
      bd.appendChild(el('p', 'cs-rc-note', '前回の照合（' + last.on + '）：' + ymText(last.ym) + '・照らした ' + last.compared + '名・介護度の違い ' + last.diff + '名'));
    }
    var lab = el('label', 'cs-rc-pick', '請求の CSV を選ぶ（複数可） ');
    var inp = el('input'); inp.type = 'file'; inp.multiple = true; inp.accept = '.csv,text/csv'; inp.setAttribute('aria-label', '請求の CSV を選ぶ（複数可）');
    inp.addEventListener('change', function () { var fs = inp.files ? Array.prototype.slice.call(inp.files) : []; inp.value = ''; if (fs.length) readFiles(fs); });
    lab.appendChild(inp);
    bd.appendChild(lab);
    if (st.bill && st.bill.months.length > 1) {
      var sl = el('label', '', '提供月 ');
      var sel = el('select'); sel.setAttribute('aria-label', '照らす提供月');
      st.bill.months.forEach(function (m) { var o = el('option', '', ymText(m) + (m !== latest() ? '（月遅れの分）' : '')); o.value = m; if (m === st.ym) o.selected = true; sel.appendChild(o); });
      sel.addEventListener('change', function () { st.ym = sel.value; run(); });
      sl.appendChild(sel); bd.appendChild(sl);
    }
    if (st.msg) { var m = el('p', 'cs-rc-msg', st.msg); m.setAttribute('role', 'status'); bd.appendChild(m); }
    if (st.res) bd.appendChild(resultBox(st.res));
    md.appendChild(bd);
    var bs = el('div', 'cs-pl-btns');
    bs.appendChild(csPlanBtn_('閉じる', 'btn-line', close));
    md.appendChild(bs);
    mk.classList.add('open');
  }

  function resultBox(res) {
    var box = el('div', 'cs-rc-res');
    box.appendChild(el('p', 'cs-rc-note', '読んだ CSV：' + st.files + 'ファイル' + (st.bad ? '・読めなかったファイル ' + st.bad + '件' : '')));
    box.appendChild(el('p', '', ymText(res.ym) + '：照らした ' + res.compared + '名・同じ ' + res.same + '名・介護度の違いのある方 ' + res.people.length + '名'));
    var extra = [];
    if (res.nomatch) extra.push('請求にあって週間計画で見つからない方 ' + res.nomatch + '名');
    if (res.cannot) extra.push('比べられない方（月の途中で介護度が変わった・その月の認定の期間を確かめられない・単位の受け口が答えなかった・被保険者番号が重なる・ファイルごとに請求の介護度が違う・事業対象者など）' + res.cannot + '名');
    if (res.noIns) extra.push('入居者マスタに被保険者番号が無い方 ' + res.noIns + '名');
    if (extra.length) box.appendChild(el('p', 'cs-rc-note', extra.join('・') + '（氏名は出しません）'));
    res.people.forEach(function (p) {
      var d = el('div', 'cs-rc-one');
      d.appendChild(el('p', 'cs-rc-name', p.name));
      var ul = el('ul');
      ul.appendChild(el('li', '', '介護度：請求 ' + p.billLevel + (p.mixed ? '（請求の中で食い違っています）' : '') + ' ／ 入居者マスタの認定 ' + p.certLevel));
      d.appendChild(ul);
      d.appendChild(el('p', 'cs-rc-kago', p.kago));
      box.appendChild(d);
    });
    return box;
  }

  function decode(buf) {
    try { return new TextDecoder('shift_jis', { fatal: true }).decode(buf); } catch (e) { /* Shift_JIS でなければ UTF-8 */ }
    try { return new TextDecoder('utf-8').decode(buf); } catch (e) { return ''; }
  }
  /* 請求の本体の月（方のいちばん多い提供月）。ほかの月は月遅れの分 */
  function latest() { return st.bill && typeof st.bill.main === 'string' && st.bill.main ? st.bill.main : (st.bill && st.bill.months.length ? st.bill.months[st.bill.months.length - 1] : ''); }
  function readOne(f) {
    return new Promise(function (ok) {
      var fr = new FileReader();
      fr.onload = function () { ok(decode(fr.result)); };
      fr.onerror = function () { ok(null); };
      fr.readAsArrayBuffer(f);
    });
  }
  function readFiles(fs) {
    var g = ++st.gen;
    st.res = null; st.bill = null; st.msg = 'CSV を読んでいます…'; render();
    Promise.all(fs.slice(0, 20).map(readOne)).then(function (texts) {
      if (g !== st.gen) return;
      var c = C();
      var list = c ? texts.map(function (t) { return t == null ? null : c.parseCsv(t); }) : [];
      var bad = list.filter(function (b) { return !b || !b.ok; }).length;
      var b = c ? c.mergeBills(list) : { ok: false };
      if (!b.ok || !b.months.length) { st.msg = 'この CSV は請求の明細として読めませんでした。国保連へ出した請求の CSV（介護給付費の明細）を選んでください。'; render(); return; }
      st.bill = b; st.files = list.length - bad; st.ym = latest();
      st.bad = bad;
      run();
    }).catch(function (e) { if (g !== st.gen) return; note('請求の照合の読み込み', e); st.msg = 'ファイルを読めませんでした。もう一度選んでください。'; render(); });
  }

  /* 入居者マスタの一覧から {番号: 被保険者番号} だけを作る（ほかの項目は捨てる） */
  function insuredMap() {
    var R = window.SUResRead;
    if (!R || typeof R.call !== 'function') return Promise.reject(new Error('res-read'));
    return Promise.resolve(R.call({ action: 'getBulk' }, function () { return Promise.reject(new Error('gas')); }, { screen: 'care-schedule', officeOnly: true }))
      .then(function (d) {
        var rows = d && Array.isArray(d.rows) ? d.rows : null;
        if (!rows) throw new Error('shape');
        var m = Object.create(null);
        rows.forEach(function (r) { if (r && r.id != null && r.insuredNo != null && r.insuredNo !== '') m[String(r.id)] = String(r.insuredNo); });
        return m;
      });
  }
  /* 待つ長さを過ぎたら時間切れにする */
  function within(p, ms) {
    return new Promise(function (ok, ng) {
      var t = setTimeout(function () { ng(new Error('timeout')); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); ng(e); });
    });
  }

  /* 照合を回す。どこで失敗しても「確かめています…」のまま止めない */
  function run() {
    var g = st.gen + 1;
    return run_().catch(function (e) {
      note('請求の照合', e);
      if (g !== st.gen) return;
      st.res = null; st.msg = '照合できませんでした。読み込み直して、もう一度 CSV を選んでください。'; render();
    });
  }
  async function run_() {
    var c = C();
    if (!c || !st.bill || !st.ym) return;
    var g = ++st.gen, ym = st.ym, t0 = Date.now();
    st.res = null; st.msg = '確かめています…（ログイン・入居者マスタ・単位の受け口）'; render();
    var why = '';
    try { why = await within(csUCan_(), WAIT); } catch (e) { note('請求の照合の確かめ', e); why = 'error'; }
    if (g !== st.gen) return;
    if (why) { st.msg = csUWhyText_(why); render(); return; }
    if (simOn()) { st.msg = '試算・予約の編集を閉じてから照合してください。'; render(); return; }
    var left = WAIT - (Date.now() - t0);
    if (left < 500) { st.msg = '確かめが時間内に終わりませんでした。通信を確かめて、もう一度 CSV を選んでください。'; render(); return; }
    /* 送る時の予定を写しておき、照らす時も同じ写しを使う（待つ間に別タブの取り込みで予定が変わってもずれない） */
    var list = JSON.parse(JSON.stringify((DB.residents || []).filter(function (r) { return r && r.id != null && r.id !== ''; })));
    var pair = csURatePair_(DB, ym);   /* 提供月の1組（2026-12-31） */
    var body = { ym: ym, asOf: c.monthEnd(ym), rateMaster: pair.rateMaster, office: pair.office, baseUnitPrice: csProfileUnitPrice_(),
      residents: list.map(function (r) { return csUResBody_(r, {}); }) };
    /* 被保険者番号の対応は窓を閉じるまでメモリで使い回す（月を選び直すたびに入居者マスタを読み直さない） */
    var insP = st.ins ? Promise.resolve(st.ins) : within(insuredMap(), left).then(function (m) { return { ok: m }; }, function (e) { note('請求の照合の被保険者番号', e); return { err: e && e.message === 'timeout' ? 'timeout' : 'read' }; });
    var ansP = within(csUInvoke_(body), left).then(function (a) { return a; }, function (e) { note('請求の照合の単位', e); return null; });
    var both = await Promise.all([insP, ansP]);
    if (g !== st.gen) return;
    var got = both[0], answers = both[1];
    if (!st.ins && got && got.ok) st.ins = got;
    var ins = st.ins && st.ins.ok ? st.ins.ok : null;
    if (!ins) {
      st.msg = got && got.err === 'timeout' ? '入居者マスタの被保険者番号が時間内に届きませんでした。通信を確かめて、もう一度 CSV を選んでください。'
        : '入居者マスタの被保険者番号を読めませんでした。入居者マスタを新しい保存先へ切り替えた後に、事務所・管理者としてログインして使えます。';
      render(); return;
    }
    if (!answers) { st.msg = '単位の受け口から答えがありませんでした。通信を確かめて、もう一度 CSV を選んでください。'; render(); return; }
    var res = c.reconcile({ ym: ym, bill: st.bill, answers: answers,
      residents: list.map(function (r) {
        var mid = r.masterId != null && r.masterId !== '' ? String(r.masterId) : '';
        return { id: String(r.id), name: r.name, insuredNo: mid && typeof ins[mid] === 'string' ? ins[mid] : '' };
      }) });
    if (!res.ok) { st.msg = '照合できませんでした。'; render(); return; }
    st.res = res; st.msg = '';
    saveSummary(res);
    render();
  }

  function open() {
    if (field()) { showToast('請求の照合は、事務所の端末で使えます'); return; }
    if (simOn()) { showToast('試算・予約の編集を閉じてから照合してください'); return; }
    if (!C()) { showToast('照合の部品を読めませんでした。読み込み直してください'); return; }
    st.gen++; st.bill = null; st.res = null; st.ym = ''; st.msg = ''; st.ins = null; st.files = 0; st.bad = 0;
    render();
  }

  function boot() {
    var b = document.getElementById('btnRecon');
    if (!b) return;
    if (field()) return;   /* 現場の端末には出さない */
    b.hidden = false;
    b.addEventListener('click', function (e) { e.preventDefault(); try { open(); } catch (err) { note('請求の照合', err); } });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { var mk = document.getElementById('mk-recon'); if (mk && mk.classList.contains('open')) close(); } });
  }
  window.CsRecon = { open: open, close: close };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
