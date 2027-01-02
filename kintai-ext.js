/* kintai-ext.js — 勤怠管理（kintai.html）の「支援の時間」のタブに出す「外の支援の予定の変更」と「外の支援の担当」（本人指示 2026-12-31・care-backend 統合 0289）
 *   外へ支援に行く職員が、自分のスマホの「予定と打刻」で使う予定は、ここで決めた担当の利用者の週間計画（訪問）から出る。
 *   ・担当: 職員ごとに、週間計画で「外部」の印の利用者を選ぶ。担当が1人でもいる職員の「自分の勤怠」に「予定と打刻」が出る
 *   ・予定の変更: 本人がその日の予定を変えた・中止にした・足した物を、前後と理由つきで出す。「確認した」で、まだ見ていない数が減る
 *   ・担当の抜け: 「外部」の印と訪問の予定があるのに、働いている担当の職員がいない方を、担当の欄の上に出す（本人指示 2027-01-02・統合 0301 の kintai_ext_gap_get・口が無い時は出さない）
 *   ・利用者の氏名は事務所のこの画面の中だけ（本人の画面は姓だけ）。読んだ物はメモリだけで、端末に残さない。画面だけで印刷しない（印 no-print）
 *   ・データベースに関数が無い（流す前）時は「まだ使えません」と出す。画面に入れる値は全部 esc を通す
 *   純関数は kintai-ext-calc.js（試験は check/unit/kintai_ext_calc_test.js）。文と位置は仮置き
 */
(function (root) {
  'use strict';
  var C = root.KintaiExtCalc;
  var ch = null;    /* 変更の一覧: { ym, rows, unseen } か { ym, err, msg } か { ym, busy } */
  var as = null;    /* 担当: { staff, residents, assign, live } か { err, msg } か { busy } */
  var gap = null;   /* 担当の抜け: { ids } か { busy } か { err }（読めない時だけ文を出す・口が無い時は出さない） */
  var pick = '', draft = null, badgeN = null, badgeBusy = false;   /* draft: 保存する前の✔︎（{ sid, ids }・描き直しで失わない） */
  function drop() { ch = null; as = null; gap = null; pick = ''; draft = null; badgeN = null; badgeBusy = false; }
  function tabText(n) {
    var b = document.querySelector('.tabs button[data-tab="visit"]');
    if (b) b.textContent = '支援の時間' + (n > 0 ? '（変更 ' + n + '）' : '');
  }
  /* タブの名前に、まだ見ていない変更の数を出す（1回だけ読む・読めない時は何も出さない） */
  function badge(ctx) {
    if (!C) return;
    if (badgeN != null) { tabText(badgeN); return; }
    if (badgeBusy || !ctx.ym) return;
    badgeBusy = true;
    ctx.rpc('kintai_ext_changes_get', { p_ym: ctx.ym }).then(ctx.okOr).then(function (r) {
      badgeBusy = false; badgeN = typeof r.unseen === 'number' ? r.unseen : 0; tabText(badgeN);
    })['catch'](function () { badgeBusy = false; badgeN = 0; });   /* 関数が無い・読めない時は札を出さないだけ（タブを開けば理由が出る） */
  }
  function fail(ctx, e, what) {
    var o = { err: ctx.noDb(e) ? 'nodb' : ctx.isNetErr(e) ? 'net' : 'ng', msg: ctx.msgOf(e) };
    if (o.err !== 'nodb') ctx.note(what, e);
    return o;
  }
  function loadCh(ctx, force) {
    var ym = ctx.ym;
    if (!ym || (!force && ch && ch.ym === ym)) return;
    var mine = ch = { ym: ym, busy: true };
    ctx.rpc('kintai_ext_changes_get', { p_ym: ym }).then(ctx.okOr).then(function (r) {
      if (ch !== mine) return;
      ch = { ym: ym, rows: Array.isArray(r.rows) ? r.rows : [], unseen: typeof r.unseen === 'number' ? r.unseen : 0 };
      badgeN = ch.unseen; ctx.repaint();
    })['catch'](function (e) { if (ch !== mine) return; ch = fail(ctx, e, '外の支援の予定の変更の読み込み'); ch.ym = ym; ctx.repaint(); });
  }
  function loadAs(ctx, force) {
    if (!force && as) return;
    var mine = as = { busy: true };
    ctx.rpc('kintai_ext_assign_get', {}).then(ctx.okOr).then(function (r) {
      if (as !== mine) return;
      as = { live: r.live === true, staff: Array.isArray(r.staff) ? r.staff : [], residents: Array.isArray(r.residents) ? r.residents : [], assign: Array.isArray(r.assign) ? r.assign : [] };
      ctx.repaint();
    })['catch'](function (e) { if (as !== mine) return; as = fail(ctx, e, '外の支援の担当の読み込み'); ctx.repaint(); });
  }
  function loadGap(ctx) {
    if (gap) return;
    var mine = gap = { busy: true };
    ctx.rpc('kintai_ext_gap_get', {}).then(ctx.okOr).then(function (r) {
      if (gap !== mine) return;
      gap = { ids: Array.isArray(r.ids) ? r.ids.map(String) : [] };
      if (gap.ids.length) ctx.repaint();
    })['catch'](function (e) { if (gap !== mine) return; gap = fail(ctx, e, '外の支援の担当の抜けの読み込み'); if (gap.err !== 'nodb') ctx.repaint(); });
  }
  function gapHtml(ctx) {
    loadGap(ctx);
    if (gap.err && gap.err !== 'nodb') return '<p class="warn">担当の抜けを確かめられませんでした。［読み直す］を押してください。 <button type="button" class="btn sm" data-act="xt-as-reload">読み直す</button></p>';
    if (!gap.ids || !gap.ids.length) return '';
    return '<p class="warn">訪問の予定があるのに、担当の職員がいない方が ' + gap.ids.length + ' 人います：' + ctx.esc(gap.ids.map(resName).join('、')) + '。下で職員を選び、その方に✔︎を付けて保存してください。</p>';
  }
  function resOf(sid) { return as.assign.filter(function (a) { return a.staff_id === sid; }).map(function (a) { return a.res_id; }); }
  function resName(id) { var i; for (i = 0; i < as.residents.length; i++) if (as.residents[i].id === id) return as.residents[i].name; return '（週間計画にいない方）'; }
  function staffName(id) { var i; for (i = 0; i < as.staff.length; i++) if (as.staff[i].id === id) return as.staff[i].name; return ''; }

  function paintCh(ctx) {
    var esc = ctx.esc, h = '<section class="no-print ex-office"><h2>外の支援の予定の変更</h2>' +
      '<p class="muted">外へ支援に行く職員が、自分のスマホの「予定と打刻」で、その日の予定を変えた・中止にした・足した記録です（週間計画の元の計画は変わっていません）。確かめたら「確認した」を押してください。</p>';
    if (!ch || ch.ym !== ctx.ym || ch.busy) { loadCh(ctx, false); return h + '<p class="muted">読んでいます…</p></section>'; }
    if (ch.err === 'nodb') return h + '<p class="warn">外の支援の予定はまだ使えません（データベースの準備中です）。</p></section>';
    if (ch.err) return h + '<p class="warn">' + esc(ch.msg) + '</p><div class="row"><button type="button" class="btn sm" data-act="xt-reload">読み直す</button></div></section>';
    var rows = ch.rows.filter(function (r) { return r && (r.mv === true || r.st === 'skip'); });
    var un = rows.filter(function (r) { return r.seen !== true; });
    h += '<div class="row"><button type="button" class="btn sm" data-act="xt-reload">読み直す</button> <button type="button" class="btn sm k5" data-act="xt-seen-all"' + (un.length ? '' : ' disabled') + '>この月分の ' + un.length + ' 件を全部「確認した」にする</button></div>';
    if (ch.unseen > un.length) h += '<p class="muted">ほかの月分に、まだ確認していない変更が ' + (ch.unseen - un.length) + ' 件あります。</p>';
    if (!rows.length) return h + '<p class="muted">この月分の変更はありません。</p></section>';
    h += '<table class="tbl"><thead><tr><th>職員</th><th>利用者</th><th>変更の中身</th><th>理由</th><th>打刻</th><th>確認</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr><td>' + esc(r.staff || '') + '</td><td>' + esc(r.name || '（週間計画にいない方）') + '</td><td>' + esc(C.changeText(r)) + '</td><td>' + esc(r.why || '') + '</td><td>' +
        (r.st === 'done' ? '済' : r.st === 'skip' ? '—' : 'まだ') + '</td><td>' +
        (r.seen === true ? '<span class="muted">確認済み</span>' : '<span class="tag rv">未確認</span> <button type="button" class="btn sm" data-act="xt-seen" data-id="' + esc(r.id) + '">確認した</button>') + '</td></tr>';
    });
    return h + '</tbody></table></section>';
  }
  function paintAs(ctx) {
    var esc = ctx.esc, h = '<section class="no-print ex-office"><h2>外の支援の担当</h2>' +
      '<p class="muted">職員ごとに、担当する外部の利用者（週間計画で「外部」の印の方）を選びます。担当が1人でもいる職員の「自分の勤怠」に「予定と打刻」が出て、担当の方の訪問の予定がカレンダーに出ます。本人の画面に出る名前は姓だけです（担当の中に同じ姓の方がいる時は名の1文字目まで）。</p>';
    if (!as || as.busy) { loadAs(ctx, false); return h + '<p class="muted">読んでいます…</p></section>'; }
    if (as.err === 'nodb') return h + '<p class="warn">外の支援の担当はまだ使えません（データベースの準備中です）。</p></section>';
    if (as.err) return h + '<p class="warn">' + esc(as.msg) + '</p><div class="row"><button type="button" class="btn sm" data-act="xt-as-reload">読み直す</button></div></section>';
    if (!as.live) h += '<p class="warn">週間計画が新しい保存先にありません。予定はカレンダーに出ません。</p>';
    h += gapHtml(ctx);
    var have = as.staff.filter(function (s) { return resOf(s.id).length > 0; });
    if (have.length) {
      h += '<table class="tbl"><thead><tr><th>職員</th><th>担当の利用者</th><th></th></tr></thead><tbody>';
      have.forEach(function (s) {
        h += '<tr><td>' + esc(s.name) + (s.active === false ? '（退職・休止）' : '') + '</td><td>' + esc(resOf(s.id).map(resName).join('、')) + '</td><td><button type="button" class="btn sm" data-act="xt-pick" data-sid="' + esc(s.id) + '">変える</button></td></tr>';
      });
      h += '</tbody></table>';
    } else h += '<p class="muted">担当を決めた職員はまだいません。</p>';
    h += '<div class="row"><label>担当を決める職員 <select id="xt-staff" data-chg="xt-staff"><option value="">選んでください</option>' +
      as.staff.filter(function (s) { return s.active !== false || resOf(s.id).length; }).map(function (s) { return '<option value="' + esc(s.id) + '"' + (pick === s.id ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') + '</select></label></div>';
    if (pick && staffName(pick)) {
      var mine = draft && draft.sid === pick ? draft.ids : resOf(pick);
      h += '<fieldset data-xt-set="' + esc(pick) + '"><legend>' + esc(staffName(pick)) + ' さんの担当</legend>';
      if (!as.residents.length) h += '<p class="muted">週間計画に「外部」の印の利用者がいません。週間計画でその方に「外部」の印を付けてから選んでください。</p>';
      as.residents.forEach(function (r) {
        h += '<div><label><input type="checkbox" data-xt-res="' + esc(r.id) + '"' + (mine.indexOf(r.id) >= 0 ? ' checked' : '') + '> ' + esc(r.name) +
          (r.external === false ? '<span class="muted">（今は外部の印がありません）</span>' : '') +
          (r.split === false ? '<span class="muted">（姓と名の間に空白が無いため、本人の画面に氏名がそのまま出ます。週間計画で姓と名の間に空白を入れると姓だけになります）</span>' : '') + '</label></div>';
      });
      h += '<div class="row"><button type="button" class="btn sm k5" data-act="xt-as-save">この担当で保存する</button> <button type="button" class="btn sm" data-act="xt-pick" data-sid="">やめる</button></div></fieldset>';
    }
    return h + '</section>';
  }
  /* 描き直す前に、画面に出ている保存前の✔︎をメモリへ写す（一覧の読み直し・「確認した」で✔︎を黙って戻さない） */
  function keep() {
    var f = typeof document !== 'undefined' && document.querySelector ? document.querySelector('fieldset[data-xt-set]') : null;
    if (!f || !pick || f.getAttribute('data-xt-set') !== pick) return;
    draft = { sid: pick, ids: Array.prototype.map.call(f.querySelectorAll('input[data-xt-res]:checked'), function (x) { return x.getAttribute('data-xt-res'); }) };
  }
  function paint(ctx) { if (!C) return ''; keep(); return paintCh(ctx) + paintAs(ctx); }
  function seen(ctx, ids, b) {
    if (ctx.busy() || !ids.length) return;
    var restore = ctx.pressBusy(b, '記録しています…');
    ctx.rpc('kintai_ext_seen_put', { p_ids: ids }).then(ctx.okOr).then(function () {
      restore(); ctx.toast('確認済みにしました'); ch = null; loadCh(ctx, true); ctx.repaint();
    })['catch'](function (e) { restore(); ctx.toast(ctx.msgOf(e)); });
  }
  function act(a, b, ctx) {
    if (a === 'xt-reload') { ch = null; loadCh(ctx, true); ctx.repaint(); return; }
    if (a === 'xt-as-reload') { as = null; gap = null; loadAs(ctx, true); ctx.repaint(); return; }
    if (a === 'xt-seen') { seen(ctx, [b.getAttribute('data-id')], b); return; }
    if (a === 'xt-seen-all') {
      if (!ch || !ch.rows) return;
      seen(ctx, ch.rows.filter(function (r) { return r && r.seen !== true && (r.mv === true || r.st === 'skip'); }).map(function (r) { return r.id; }), b);
      return;
    }
    if (a === 'xt-pick') { pick = b.getAttribute('data-sid') || ''; draft = null; ctx.repaint(); return; }
    if (a === 'xt-staff') { pick = b.value || ''; draft = null; ctx.repaint(); return; }
    if (a === 'xt-as-save') {
      if (ctx.busy() || !pick) return;
      var ids = Array.prototype.map.call(document.querySelectorAll('input[data-xt-res]:checked'), function (x) { return x.getAttribute('data-xt-res'); });
      var restore = ctx.pressBusy(b, '保存しています…'), sid = pick;
      ctx.rpc('kintai_ext_assign_put', { p_staff: sid, p_res: ids }).then(ctx.okOr).then(function (r) {
        restore(); ctx.toast(r.unchanged === true ? '変わっていません' : '担当を保存しました'); pick = ''; draft = null; as = null; gap = null; loadAs(ctx, true); ctx.repaint();
      })['catch'](function (e) {
        restore();
        ctx.toast(e && e.kintai === 'nores' ? '週間計画にいない利用者が入っていました。読み直してからやり直してください。' : e && e.kintai === 'nostaff' ? 'この職員は勤怠の名簿にいません。' : e && e.kintai === 'toomany' ? '担当は80人までです。' : ctx.msgOf(e));
      });
    }
  }
  root.KintaiExt = { paint: paint, act: act, drop: drop, badge: badge };
})(typeof window !== 'undefined' ? window : this);
