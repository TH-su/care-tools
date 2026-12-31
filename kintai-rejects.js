/* kintai-rejects.js — 勤怠の管理画面（kintai.html）の「記録されていない打刻」の知らせ（2026-12-26 新設・本人指示「打刻のデータが確実に残る状態に」・文と位置は仮置き）
 *
 * ・打刻の画面が、通信できない時などに端末へ控えた打刻は、後で送った時に断られることがある（パスコード違い・72時間より古いなど）。
 *   断られた分はデータベースに残る（統合 0263）ので、ここで1件ずつ出し、「この打刻を足す」か「足さない（確かめた）」で片付ける。無い時は何も出さない。
 * ・使えるのは勤怠の管理の人だけ。決めるのはデータベース（kintai_rejects_get・kintai_reject_done）で、足す時は今の打刻を足す口と同じ止め（締めた月分）と履歴を通る。
 * ・読むのは画面を開いた時・5分ごと・画面に戻った時。名前は画面のメモリだけで、端末に残さない。表示は textContent と createElement だけ（代入0か所）。印刷しない。
 */
(function () {
  'use strict';
  var WAIT_MS = 12000, EVERY_MS = 5 * 60000, AGAIN_MS = 60000;
  var WHY = { mismatch: 'パスコードが、選んだ名前と合いませんでした（打刻の後にパスコードを変えた時も出ます）', stale: '届くまでに72時間を過ぎました（または端末の時計が進んでいます）', notfound: '打刻の番号が見つかりませんでした', many: '同じ番号の人が2人以上います', clientid: 'ほかの人の打刻と控えの番号が重なりました' };
  var host = null, opt = {}, rows = [], errs = {}, msg = '', busyId = null, off = false, shut = 0, reading = false, readAt = 0, seq = 0;

  function rpc(name, args) {
    var call = Promise.resolve().then(function () { return window.SUAuth.client().rpc(name, args || {}); });
    return Promise.race([call, new Promise(function (_, ng) { setTimeout(function () { ng(new Error('timeout')); }, WAIT_MS); })]).then(function (r) {
      if (r && r.error) throw r.error;
      var d = r ? r.data : null;
      if (!d || d.ok !== true) { var e = new Error('ng'); e.kintai = (d && d.error) || 'ng'; throw e; }
      return d;
    });
  }
  function isNet(e) { return !(e && e.kintai) && (navigator.onLine === false || /failed to fetch|network|load failed|timeout/i.test(String((e && e.message) || ''))); }
  function closed(e) { var c = e && e.code; return c === '42501' || c === 'PGRST202' || c === '42883'; }   /* 許可が無い・まだ無い仕組み: 何も出さない（続けて3回なら聞くのをやめる・ログインの切れ目の1回では止めない） */
  function note(w, e) { try { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('記録されていない打刻: ' + w, e); } catch (_) { /* 記録できなくても続ける */ } }
  function msgOf(e) {
    var k = e && e.kintai;
    if (k === 'locked') return '締めた月分なので足せません。足す時は、先に「締めと出力」で締めを解除してください。';
    if (k === 'lead') return '後ろの締めた月分の計算に使う日なので足せません。先に締めを解除してください。';
    if (k === 'badtime') return '端末の時刻が分からないか、先の時刻なので足せません。「個人の月」から正しい時刻で足してください。';
    if (e && e.code === '42501') return 'このアカウントでは操作できません。';
    if (isNet(e)) return '通信できませんでした。もう一度押してください（2回押しても打刻は1件です）。';
    return 'うまくいきませんでした。少し待ってから、もう一度押してください。';
  }
  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function when(iso, timeOnly) {
    var ms = Date.parse(iso); if (isNaN(ms)) return '時刻が分かりません';
    var d = new Date(ms + 9 * 3600000), t = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
    return timeOnly ? t : (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日（' + '日月火水木金土'.charAt(d.getUTCDay()) + '）' + t;
  }
  function kindOf(r) { return r.kind === 'in' ? '出勤' : '退勤'; }
  function clean(d) {
    return (Array.isArray(d.rows) ? d.rows : []).filter(function (r) { return r && r.id != null && (r.kind === 'in' || r.kind === 'out'); });
  }

  function paint() {
    if (!host) return;
    host.textContent = '';
    host.hidden = !rows.length && !msg;
    if (host.hidden) return;
    if (msg) { var m = el('p', 'band ok kr-ok', msg); m.setAttribute('role', 'status'); host.appendChild(m); }
    if (!rows.length) return;
    var box = el('div', 'band warn kr-box'); box.setAttribute('role', 'group'); box.setAttribute('aria-labelledby', 'kr-h');
    var h = el('p', 'kr-h', 'まだ記録されていない打刻が ' + rows.length + ' 件あります'); h.id = 'kr-h'; box.appendChild(h);
    box.appendChild(el('p', 'kr-lead', '打刻の端末に控えた打刻が、後で送った時に受け付けられませんでした。本人に確かめて、どちらかを押してください。'));
    var ul = el('ul', 'kr-list');
    rows.forEach(function (r) {
      var li = el('li'), tx = el('div', 'kr-tx'), g = el('div', 'kr-act'), nm = r.staff_id ? (r.name || r.staff_id) + ' さん' : 'だれの打刻か分かりません';
      tx.appendChild(el('b', '', nm + '　' + kindOf(r) + '　' + when(r.client_at)));
      tx.appendChild(el('span', 'kr-why', (WHY[r.why] || '受け付けられませんでした') + '。' + (r.staff_id ? '' : '本人が分かったら「個人の月」から足してください。')));
      if (r.near) tx.appendChild(el('span', 'kr-near', '同じ頃の' + kindOf(r) + 'が ' + when(r.near, true) + ' に記録されています（押し直した後なら、足さなくて大丈夫です）。'));
      if (errs[r.id]) { var er = el('span', 'kr-err', errs[r.id]); er.setAttribute('role', 'alert'); tx.appendChild(er); }
      if (r.staff_id) {
        var a = btn('btn' + (r.near ? '' : ' pri'), 'この打刻を足す'); a.disabled = busyId !== null;
        a.setAttribute('aria-label', nm + ' ' + kindOf(r) + ' ' + when(r.client_at) + ' の打刻を足す');
        a.addEventListener('click', function () { done(r, true, nm); }); g.appendChild(a);
      }
      var b = btn('btn', '足さない（確かめた）'); b.disabled = busyId !== null;
      b.setAttribute('aria-label', nm + ' ' + kindOf(r) + ' ' + when(r.client_at) + ' は足さない');
      b.addEventListener('click', function () {
        if (confirm(nm + '\n' + kindOf(r) + ' ' + when(r.client_at) + '\n\nこの打刻は足さずに、知らせを消します。よろしいですか？')) done(r, false, nm);
      });
      g.appendChild(b); li.appendChild(tx); li.appendChild(g); ul.appendChild(li);
    });
    box.appendChild(ul); host.appendChild(box);
  }

  function drop(r, text) { rows = rows.filter(function (x) { return x.id !== r.id; }); delete errs[r.id]; msg = text; }
  function done(r, add, nm) {
    if (busyId !== null) return;
    busyId = r.id; delete errs[r.id]; msg = ''; seq++; paint();
    rpc('kintai_reject_done', { p_id: r.id, p_add: add, p_reason: add ? '打刻の端末の控えを確かめて足した（' + (WHY[r.why] || '受け付けられなかった') + '）' : null }).then(function () {
      drop(r, nm + 'の' + kindOf(r) + ' ' + when(r.client_at) + (add ? ' を記録しました。' : ' は、足さずに片付けました。'));
      if (add && opt.onAdded) try { opt.onAdded(); } catch (e) { note('画面への反映', e); }
    })['catch'](function (e) {
      if (e && (e.kintai === 'already' || e.kintai === 'notfound')) { drop(r, 'この打刻は、もう片付いています。'); if (opt.onAdded) try { opt.onAdded(); } catch (_) { /* 次の読み直しで出る */ } return; }
      if (!(e && e.kintai) && !isNet(e)) note('片付け', e);
      errs[r.id] = msgOf(e);
    }).then(function () { busyId = null; paint(); });
  }

  function read() {
    if (off || reading || busyId !== null || document.visibilityState === 'hidden') return Promise.resolve();
    reading = true; readAt = Date.now();
    var my = seq;
    return rpc('kintai_rejects_get').then(function (d) {
      shut = 0;
      if (my !== seq) return;   /* 読んでいる間に片付けた: 古い一覧を出さない（次の回に読む） */
      var next = clean(d), same = JSON.stringify(next) === JSON.stringify(rows);
      if (same) return;   /* 同じなら描き直さない（押そうとしたボタンを動かさない） */
      rows = next; msg = ''; paint();
    })['catch'](function (e) { if (closed(e)) off = ++shut >= 3; else if (!isNet(e)) note('読み込み', e); }).then(function () { reading = false; });
  }
  /* 始める。o.onAdded: 打刻を足した後に呼ぶ（画面の読み直し） */
  function start(h, o) {
    if (host || !h) return;
    host = h; opt = o || {};
    setInterval(read, EVERY_MS);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && Date.now() - readAt >= AGAIN_MS) read(); });
    read();
  }
  window.KintaiRejects = { start: start, read: read };
})();
