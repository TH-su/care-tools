/* kintai-visits.js — 勤怠管理（kintai.html）の「支援の時間」のタブ（本人指示 2026-12-10・care-backend 統合 0193）
 *   施設の外へ支援に行く職員（設定「手当の単価と対象」で「移動距離の申請」に✔︎の人）が自分のスマホで残した支援の開始・終了を、
 *   月分ごとに 人ごとの合計 → 日ごとの合計 → 1件ずつ の順で見せる。押し間違いは理由をつけて取り消せる（消さない・締めた月分は断る。終わっていない行は締めた月分でも取り消せる）。
 *   ・タブは常に出す（許可を全員から外した後も、前の記録・CSV・終わっていない行の取り消しに届くように）
 *   ・数えた時間は記録と確かめだけで、月の集計・手当・給与へは足さない
 *   ・読んだ行はメモリだけ（月分ごとに1つ）。端末に残さない。画面だけで印刷しない（印 no-print）
 *   ・データベースに関数が無い（流す前）時は「まだ使えません」と出す
 *   純関数は kintai-visit-calc.js（試験は check/unit/kintai_visit_test.js）
 */
(function (root) {
  'use strict';
  var V = root.KintaiVisitCalc;
  var st = null;   /* { ym, rows } か { ym, err:'nodb'|'net'|'ng', msg } か { ym, busy:true } */
  var openSid = null;
  function isTab(t) { return t === 'visit'; }
  /* ✔︎の人がいるか（設定 allowStaff の distOk が真偽の true） */
  function anyAllowed(cfg) {
    var s = cfg && cfg.allowStaff, k;
    if (!s || typeof s !== 'object') return false;
    for (k in s) if (s[k] && s[k].distOk === true) return true;
    return false;
  }
  /* タブはいつも出す（許可を全員から外した後も、前の記録・CSV・終わっていない行の取り消しに届くように・反証レビュー 2026-12-10） */
  function on(cfg, ym) { return !!V; }
  function syncTabs(show, tab) {
    var nav = document.querySelector('.tabs'); if (!nav) return;
    var b = nav.querySelector('button[data-tab="visit"]');
    if (!show) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('data-tab', 'visit'); b.textContent = '支援の時間';
      nav.insertBefore(b, nav.querySelector('button[data-tab="close"]') || null);
    }
    b.setAttribute('aria-selected', tab === 'visit' ? 'true' : 'false');
  }
  function drop() { st = null; openSid = null; }
  function load(ctx, force) {
    var ym = ctx.ym;
    if (!ym || (!force && st && st.ym === ym)) return;
    var mine = st = { ym: ym, busy: true };
    ctx.rpc('kintai_visits_list', { p_ym: ym }).then(ctx.okOr).then(function (r) {
      if (st !== mine) return;
      st = { ym: ym, rows: Array.isArray(r.rows) ? r.rows : [], truncated: r.truncated === true };
      ctx.repaint();
    })['catch'](function (e) {
      if (st !== mine) return;
      st = { ym: ym, err: ctx.noDb(e) ? 'nodb' : ctx.isNetErr(e) ? 'net' : 'ng', msg: ctx.msgOf(e) };
      if (st.err !== 'nodb') ctx.note('支援の時間の読み込み', e);
      ctx.repaint();
    });
  }
  function md(d) { return (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)); }
  function paint(ctx) {
    var esc = ctx.esc, h = '<section class="no-print vs-office"><h2>支援の時間（外の支援）</h2>' +
      '<p class="muted">「手当の単価と対象」で「移動距離の申請」に✔︎を付けた職員が、自分のスマホで残した支援の開始と終了です。合計は確かめるためのもので、勤怠の集計・手当・給与には足していません。</p>';
    if (!st || st.ym !== ctx.ym || st.busy) { load(ctx, false); return h + '<p class="muted">読んでいます…</p></section>'; }
    if (st.err === 'nodb') return h + '<p class="warn">支援の時間はまだ使えません（データベースの準備中です）。</p></section>';
    if (st.err) return h + '<p class="warn">' + esc(st.msg) + '</p><div class="row"><button type="button" class="btn sm" data-act="vs-reload">読み直す</button></div></section>';
    var people = V.byStaff(st.rows);
    h += '<div class="row"><button type="button" class="btn sm" data-act="vs-reload">読み直す</button> <button type="button" class="btn sm k5" data-act="vs-csv"' + (st.rows.length ? '' : ' disabled') + '>CSV（支援の時間）</button></div>';
    if (st.truncated) h += '<p class="warn">記録が多すぎるため、この月分の後ろの日が欠けています。合計と CSV は少なく出ています。</p>';
    if (!people.length) return h + '<p class="muted">この月分の記録はありません。</p></section>';
    h += '<table class="tbl"><thead><tr><th>職員</th><th>合計</th><th>件数</th><th>日数</th><th>知らせ</th><th></th></tr></thead><tbody>';
    people.forEach(function (p) {
      var warn = [];
      if (p.open) warn.push('終了の無い支援 ' + p.open + ' 日');
      if (p.voided.length) warn.push('取り消し ' + p.voided.length + ' 件');
      var isOpen = openSid === p.staff_id;
      h += '<tr><td>' + esc(p.name) + '</td><td class="num"><b>' + esc(V.dur(p.total)) + '</b></td><td class="num">' + p.count + '</td><td class="num">' + p.days + '</td><td>' +
        (warn.length ? '<span class="tag rv">' + esc(warn.join('・')) + '</span>' : '') + '</td><td><button type="button" class="btn sm" data-act="vs-open" data-sid="' + esc(p.staff_id) + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '">' + (isOpen ? '閉じる' : '日ごとを見る') + '</button></td></tr>';
      if (!isOpen) return;
      h += '<tr><td colspan="6"><table class="tbl vs-days"><thead><tr><th>日付</th><th>支援の時間（開始〜終了）</th><th>日の合計</th></tr></thead><tbody>';
      p.list.forEach(function (d) {
        var items = d.rows.map(function (r) {
          var fin = r.end_min != null;
          return '<span class="vs-it">' + esc(V.hm(r.start_min)) + '〜' + (fin ? esc(V.hm(r.end_min)) + '（' + esc(V.dur(V.len(r))) + '）' : '<span class="tag ng">終了なし</span>') +
            (r.src === 'manual' ? '<span class="tag">手入力</span>' : '') +
            ((ctx.locked() && fin) ? '' : ' <button type="button" class="btn sm" data-act="vs-void" data-id="' + esc(r.id) + '" aria-label="' + esc(md(d.date) + ' ' + V.hm(r.start_min) + ' からの支援を取り消す') + '">取り消す</button>') + '</span>';
        }).join('');
        h += '<tr><td>' + esc(md(d.date)) + '（' + esc(ctx.wd(d.date)) + '）</td><td>' + items + '</td><td class="num">' + esc(V.dur(d.total)) + '</td></tr>';
      });
      if (p.voided.length) {
        h += '<tr><td colspan="3"><details><summary>取り消した記録（' + p.voided.length + ' 件）</summary><ul>' + p.voided.map(function (r) {
          return '<li>' + esc(md(r.work_date)) + ' ' + esc(V.hm(r.start_min)) + '〜' + (r.end_min != null ? esc(V.hm(r.end_min)) : '終了なし') + '・' + (r.voided_by === 'self' ? '本人' : '事務所') + (r.void_reason ? '（' + esc(r.void_reason) + '）' : '') + '</li>';
        }).join('') + '</ul></details></td></tr>';
      }
      h += '</tbody></table></td></tr>';
    });
    return h + '</tbody></table></section>';
  }
  function act(a, b, ctx) {
    if (a === 'vs-reload') { st = null; load(ctx, true); ctx.repaint(); return; }
    if (a === 'vs-open') { var sid = b.getAttribute('data-sid'); openSid = openSid === sid ? null : sid; ctx.repaint(); return; }
    if (a === 'vs-csv') {
      if (!st || !st.rows || !st.rows.length) return;
      var blob = new Blob([V.toCsv(st.rows)], { type: 'text/csv;charset=utf-8' }), a0 = document.createElement('a');
      a0.href = URL.createObjectURL(blob); a0.download = '勤怠_' + st.ym + '_支援の時間.csv';
      document.body.appendChild(a0); a0.click();
      setTimeout(function () { URL.revokeObjectURL(a0.href); a0.remove(); }, 1000);
      return;
    }
    if (a === 'vs-void') {
      if (ctx.busy()) return;
      var id = b.getAttribute('data-id'), why = root.prompt('取り消す理由を入れてください（200字まで）', '');
      if (why == null) return;
      if (!why.trim()) { ctx.toast('理由を入れてください'); return; }
      var restore = ctx.pressBusy(b, '取り消しています…');
      ctx.rpc('kintai_visit_void', { p_id: id, p_reason: why.trim().slice(0, 200) }).then(ctx.okOr).then(function () {
        restore(); ctx.toast('取り消しました'); st = null; load(ctx, true); ctx.repaint();
      })['catch'](function (e) { restore(); ctx.toast(ctx.msgOf(e)); st = null; load(ctx, true); ctx.repaint(); });
    }
  }
  root.KintaiVisits = { isTab: isTab, on: on, anyAllowed: anyAllowed, syncTabs: syncTabs, paint: paint, act: act, drop: drop };
})(typeof window !== 'undefined' ? window : this);
