/* kintai-enroll.js — 勤怠の管理画面（kintai.html）の「スマホの登録の進み具合」（2026-12-31 代表者の決定・care-backend 統合 0293・文と位置は仮置き）
 *
 * ・「職員と番号」のいちばん上に、登録済み n／打刻の画面に出している職員 m・確かめ待ち・30日使っていない人の数と、1人1行の一覧（道・登録した日・最後に使った日）を出す。
 * ・打刻のタブレットで登録したスマホは、事務所が「本人に確かめた」を押すまで給与明細を開けない（止めるのはデータベース）。押せるのは給与を見てよい人（管理者と総務・2段階認証）だけで、答えの can_confirm で決まる。
 * ・氏名は勤怠管理の画面の中だけ（紙・端末・住所・ほかの画面に出さない）。文字列に入れる外の値は、渡された esc を必ず通す。
 * ・読むのは kintai.js の kintai_self_devices（全員分・5分の控え・メモリだけ）。この部品は通信しない。
 * 試験: check/unit/kintai_enroll_test.js
 */
(function (root) {
  'use strict';
  var DAY = 86400000, IDLE_DAYS = 30;
  function ms(v) { var t = Date.parse(v); return isNaN(t) ? null : t; }
  /* 数える。staff＝勤怠の職員・devices＝kintai_self_devices の devices・now＝今。
     対象（m）は「在籍で、打刻の画面に名前を出している人」。登録済み（n）はそのうち使えるスマホが1台以上ある人 */
  function tally(staff, devices, now) {
    var by = {}, idx = {}, wait = [];
    (Array.isArray(devices) ? devices : []).forEach(function (d) {
      if (!d || typeof d.staff_id !== 'string' || d.state !== 'active' || d.revoked_at) return;
      (by[d.staff_id] = by[d.staff_id] || []).push(d);
    });
    var rows = (Array.isArray(staff) ? staff : []).filter(function (s) { return s && s.active !== false; }).map(function (s) {
      var l = by[s.staff_id] || [], last = null, first = null;
      l.forEach(function (d) {
        var u = ms(d.last_used_at), c = ms(d.created_at);
        if (u !== null && (last === null || u > last)) last = u;
        if (c !== null && (first === null || c > first)) first = c;
      });
      var r = { sid: s.staff_id, staff: s, target: s.clock_visible !== false, n: l.length, made: first, last: last,
        tablet: l.some(function (d) { return d.via === 'tablet'; }), wait: l.filter(function (d) { return d.confirmed === false; }),
        idle: l.length > 0 && last !== null && now - last >= IDLE_DAYS * DAY };
      idx[s.staff_id] = r;
      r.wait.forEach(function (d) { wait.push({ id: String(d.id), sid: s.staff_id, staff: s, at: ms(d.created_at), many: l.length > 1 }); });
      return r;
    });
    var tg = rows.filter(function (r) { return r.target; });
    return { rows: rows.filter(function (r) { return r.target || r.n; }), wait: wait.sort(function (a, b) { return (b.at || 0) - (a.at || 0); }), target: tg.length,
      done: tg.filter(function (r) { return r.n > 0; }).length, idle: rows.filter(function (r) { return r.idle; }).length,
      other: rows.filter(function (r) { return !r.target && r.n; }).length };
  }
  function idOk(v) { return /^[0-9]{1,18}$/.test(String(v || '')); }
  function dayTxt(t) { if (t === null || t === undefined) return ''; var d = new Date(t + 9 * 3600000); return d.getUTCFullYear() + '/' + (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); }
  function timeTxt(t) { if (t === null || t === undefined) return ''; var d = new Date(t + 9 * 3600000), m = d.getUTCMinutes(); return dayTxt(t) + ' ' + d.getUTCHours() + ':' + (m < 10 ? '0' : '') + m; }
  /* 1台の「どの道で登録したか・確かめたか」の文（スマホの一覧の窓も使う） */
  function viaTxt(d) {
    if (!d || d.via === undefined) return '';
    if (d.via !== 'tablet') return '管理者の QR';
    return '打刻のタブレット（' + (d.confirmed ? '確かめ済み' + (d.confirmed_at ? ' ' + dayTxt(ms(d.confirmed_at)) : '') : '確かめ待ち') + '）';
  }

  var picked = {}, shown = {}, open = false;   /* ✔︎と一覧の開き閉じ（画面のメモリだけ） */
  /* 同じ人のスマホは1台ずつ確かめる（ほかの人が先に登録していた時に、一緒に通さない・反証レビュー 2026-12-31） */
  function pick(id, on) {
    if (!idOk(id)) return;
    if (!on) { delete picked[id]; return; }
    Object.keys(picked).forEach(function (k) { if (shown[k] && shown[id] && shown[k].sid === shown[id].sid) delete picked[k]; });
    picked[id] = true;
  }
  function pickedText(name) { return pickedIds().map(function (k) { var w = shown[k]; return w ? '・' + name(w.staff) + ' さん（' + timeTxt(w.at) + ' に登録' + (w.many ? '・この人のスマホは2台あります' : '') + '）' : ''; }).filter(Boolean).join('\n'); }
  function pickedIds() { return Object.keys(picked).filter(idOk); }
  function clear() { picked = {}; }
  function setOpen(v) { open = !!v; }
  /* 「職員と番号」のいちばん上の枠。c: { esc, name(s), office(code), staff, st:{ devices, canConfirm, has }|null, now } */
  function html(c) {
    var e = c.esc, h = '<section class="cd no-print" id="g-enr" aria-labelledby="g-enr-h"><h2 id="g-enr-h" style="font-size:16px;margin:0 0 8px">スマホの登録の進み具合（自分の勤怠）</h2>';
    if (!c.st) return h + '<p class="empty">読み込んでいます…</p></section>';
    if (!c.st.has || !Array.isArray(c.st.devices)) return h + '<div class="band warn" role="status">スマホの登録を読めませんでした。<button type="button" class="btn sm" data-act="enr-reload">もう一度読む</button></div></section>';
    var t = tally(c.staff, c.st.devices, c.now), live = {};
    shown = {};
    t.wait.forEach(function (w) { live[w.id] = 1; shown[w.id] = w; });
    Object.keys(picked).forEach(function (k) { if (!live[k]) delete picked[k]; });   /* もう確かめた・取り消したスマホの✔︎を残さない */
    h += '<div class="enr-n"><p><b>' + t.done + '</b> 人／' + t.target + ' 人<span>登録済み／打刻の画面に出している職員</span></p>' +
      '<p' + (t.wait.length ? ' class="on"' : '') + '><b>' + t.wait.length + '</b> 台<span>本人への確かめ待ち</span></p>' +
      '<p><b>' + t.idle + '</b> 人<span>登録したが30日使っていない</span></p></div>' +
      (t.other ? '<p class="help">ほかに、打刻の画面に出していない人が ' + t.other + ' 人登録しています。</p>' : '');
    if (t.wait.length) {
      h += '<h3 class="enr-h">確かめ待ち（打刻のタブレットで登録したスマホ）</h3><p class="help">「この日時に、自分のスマホを登録しましたか」と本人に聞いてから✔︎を付けます。「2台あります」と出る人は、どちらの時刻も本人に確かめてください（ほかの人のスマホが混ざっていないかを見るためです）。確かめるまで、そのスマホでは給与明細だけが開きません。本人に覚えが無い時は「スマホの一覧」から取り消し、「はじめのパスコードに戻す」も押してください。</p>' +
        '<div class="tw"><table><thead><tr>' + (c.st.canConfirm ? '<th>確かめた</th>' : '') + '<th>氏名</th><th>事業所</th><th>登録した日時</th><th></th></tr></thead><tbody>' + t.wait.map(function (w) {
          return '<tr>' + (c.st.canConfirm ? '<td><label class="enr-ck"><input type="checkbox" data-enr="' + e(w.id) + '"' + (picked[w.id] ? ' checked' : '') + ' aria-label="' + e(c.name(w.staff)) + ' さんに確かめた"></label></td>' : '') +
            '<td>' + e(c.name(w.staff)) + (w.many ? '<span class="tag rv">この人は2台あります</span>' : '') + '</td><td>' + e(c.office(w.staff.office)) + '</td><td>' + e(timeTxt(w.at)) + '</td><td><button type="button" class="btn sm k5" data-act="sp-list" data-sid="' + e(w.sid) + '">スマホの一覧</button></td></tr>';
        }).join('') + '</tbody></table></div>' +
        (c.st.canConfirm ? '<div class="row"><button type="button" class="btn pri" id="g-enr-go" data-act="enr-go"' + (pickedIds().length ? '' : ' disabled') + '>✔︎を付けた人を「本人に確かめた」にする</button></div>'
          : '<p class="help">「本人に確かめた」にできるのは、管理者と総務（ログインの画面で2段階認証まで済ませた人）だけです。給与明細が開くようになるためです。</p>');
    }
    h += '<details id="g-enr-all"' + (open ? ' open' : '') + '><summary>全員の一覧（' + t.rows.length + ' 人）</summary><div class="tw"><table><thead><tr><th>氏名</th><th>事業所</th><th>スマホ</th><th>登録した日</th><th>最後に使った日</th><th></th></tr></thead><tbody>' +
      t.rows.map(function (r) {
        return '<tr><td>' + e(c.name(r.staff)) + '</td><td>' + e(c.office(r.staff.office)) + '</td><td>' + (r.n ? '登録済み' + (r.n > 1 ? '（' + r.n + ' 台）' : '') + (r.wait.length ? '<span class="tag rv">確かめ待ち</span>' : '') : '<span class="raw">まだ</span>') + '</td><td>' + e(dayTxt(r.made)) + '</td><td>' + e(dayTxt(r.last)) + (r.idle ? '<span class="tag rv">30日以上前</span>' : '') + '</td>' +
          '<td>' + (r.n ? '<button type="button" class="btn sm k5" data-act="sp-list" data-sid="' + e(r.sid) + '">スマホの一覧</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div></details>' +
      '<p class="help">職員は、打刻のタブレットで出勤・退勤を押した後の「スマホに登録」から、自分で登録できます。職員に配る紙は<a href="help.html?sec=kintai-self#self-sheet">使い方の「自分のスマホで見られること」</a>から印刷できます。<button type="button" class="btn sm" data-act="enr-reload">読み直す</button></p>';
    return h + '</section>';
  }
  /* ホームの箱（確かめ待ちがある時だけ） */
  function homeBox(c) {
    if (!c.st || !c.st.has) return null;
    var n = tally(c.staff, c.st.devices, c.now).wait.length;
    return n ? { key: 'enroll', title: 'スマホの登録の確かめ待ち', count: n, level: 'warn', rows: [], note: '打刻のタブレットで登録した人です。本人に確かめてください。' } : null;
  }

  var api = { tally: tally, viaTxt: viaTxt, html: html, homeBox: homeBox, pick: pick, pickedIds: pickedIds, pickedText: pickedText, clear: clear, setOpen: setOpen, IDLE_DAYS: IDLE_DAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KintaiEnroll = api;
})(typeof window !== 'undefined' ? window : this);
