/* kintai-timecard.js — 勤怠の管理画面（kintai.html）の「個人の月」を、タイムカードの並び（表示条件・期間・月別データの時間集計と日数集計・日別データ）で見せる（2026-11-30 本人指示）
 *
 * ・数え方は持たない。kintai.js が月の一覧と同じ数え方で作った1人の月（p.days・p.sum）を受け取り、並べるだけ。
 *   日の行の「予定内」は塊の 実働−予定を超えた時間（CSV の「所定内」と同じ引き算）、週の小計と表の合計は表の日の値を足しただけ。
 * ・画面だけ。紙（印刷・全員分の印刷）は今までの個人の月（kintai.js の personHtml）のまま（この部品の中身は no-print）。
 * ・生の打刻は必ず出す（出勤・退勤の欄はそのままの打刻、数えた時刻は別の欄）。
 * ・「週の小計」「打刻の無い日も出す」の選びは画面のメモリだけ（端末に残さない）。
 * ・この部品が読み込めない時は、kintai.js が今までの個人の月を出す。
 * ★純関数（dayRow・weekKey・addTo）は check/unit/kintai_timecard_test.js で確かめる。
 */
(function () {
  'use strict';
  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  var opt = { week: true, empty: true };
  var SUMK = ['inMin', 'otMin', 'nightMin', 'holMin', 'lateMin', 'earlyMin', 'breakMin', 'workMin'];
  var COLK = ['inMin', 'otMin', 'nightMin', 'holMin', 'lateMin', 'earlyMin', 'workMin'];

  function dow(date) { return new Date(Date.parse(date + 'T12:00:00+09:00')).getUTCDay(); }
  /* 週の始まりの日（start＝0 日曜〜6 土曜）を鍵にする */
  function weekKey(date, start) {
    var back = (dow(date) - ((start | 0) % 7) + 7) % 7, t = Date.parse(date + 'T12:00:00+09:00') - back * 86400000;
    return new Date(t + 9 * 3600000).toISOString().slice(0, 10);
  }
  /* 1日（または塊1つ）の行の数（塊の値を足すだけ） */
  function dayRow(d) {
    var r = { inMin: 0, otMin: 0, nightMin: 0, holMin: 0, lateMin: 0, earlyMin: 0, breakMin: 0, workMin: 0 };
    ((d && d.blocks) || []).forEach(function (b) {
      if (!b) return;
      var w = b.workMin || 0, ot = b.overtimeMin || 0;
      r.inMin += Math.max(0, w - ot); r.otMin += ot; r.nightMin += b.nightMin || 0; r.holMin += b.holidayMin || 0;
      r.lateMin += b.lateMin || 0; r.earlyMin += b.earlyLeaveMin || 0; r.breakMin += b.breakMin || 0; r.workMin += w;
    });
    return r;
  }
  function addTo(acc, r) { SUMK.forEach(function (k) { acc[k] = (acc[k] || 0) + ((r && r[k]) || 0); }); return acc; }
  function zero() { return addTo({}, null); }
  /* 打刻が「出・退」の順にそろっている時だけ出勤・退勤の欄に分ける（そろわない日は時刻の順に1つの欄へ） */
  function pairOk(b) {
    if (!b || !b.punches.length) return true;
    /* 出勤だけ・退勤だけの日は、それぞれの欄に入れる（退勤だけの打刻が出勤の欄に見えた・本人指示 2026-12-28） */
    if (b.punches.every(function (q) { return (q.kind === 'in') === (b.punches[0].kind === 'in'); })) return true;
    var ps = b.punches.slice().sort(function (x, y) { return Date.parse(x.at) - Date.parse(y.at); });
    for (var i = 0; i < ps.length; i++) if ((ps[i].kind === 'in') !== (i % 2 === 0)) return false;
    return true;
  }
  function sl(date) { return date.slice(5).replace('-', '/'); }

  function html(c) {
    var p = c.p, s = p.sum, esc = c.esc, fm = c.fm, hm = c.hm;
    var f = function (m) { return m ? fm(m) : ''; };
    var per = c.period(), lock = c.locked(), lh = c.legalHoliday, H = window.KintaiHoliday || null;
    var hol = {};
    if (H && per && per.from) {
      [per.from.slice(0, 4), per.to.slice(0, 4)].forEach(function (y) {
        try { H.nationalHolidays(+y).forEach(function (h) { hol[h.date] = h.name; }); } catch (e) { /* 祝日の暦が読めない時は色を付けないだけ */ }
      });
    }
    var byDate = {}; p.days.forEach(function (d) { byDate[d.date] = d; });
    var dates = c.dates().slice(); p.days.forEach(function (d) { if (dates.indexOf(d.date) < 0) dates.push(d.date); }); dates.sort();
    var rows = [], wk = null, wk0 = null, wsum = zero(), wn = 0, all = zero();
    /* 週40時間を当てる前（適用前）と後（適用後）の法定内・法定外（計算の部品の sum.weeks をそのまま出す・無い月分は出さない） */
    var weekRule = function (key) {
      var w = s.weeks && s.weeks[key];
      if (!w || typeof w.inMin !== 'number' || typeof w.overMin !== 'number') return '';
      var cap = typeof w.capMin === 'number' ? fm(w.capMin) : '40:00', lead = w.leadMin > 0 ? '（前の月分の日の ' + fm(w.leadMin) + ' を合わせて ' + fm(w.inMin + w.leadMin) + '）' : '';
      var txt = w.overMin > 0
        ? '適用前: 法定内 ' + fm(w.inMin) + lead + '　→　適用後: 法定内 ' + fm(Math.max(0, w.inMin - w.overMin)) + '・法定外 ' + fm(w.overMin) + '（週の上限 ' + cap + ' を超えた分）'
        : '適用前: 法定内 ' + fm(w.inMin) + lead + '　→　適用後: 同じ（週の上限 ' + cap + ' を超えていない）';
      return '<tr class="ktc-wk2"><td></td><td colspan="17">' + esc(txt) + '</td></tr>';
    };
    var flushWeek = function () {
      if (opt.week && wk && wn) rows.push('<tr class="ktc-wk"><td></td><td colspan="9">週の小計（' + esc(sl(wk0)) + ' からの週）</td>' +
        COLK.map(function (k) { return '<td class="num' + (k === 'workMin' ? ' ktc-tot' : '') + '">' + f(wsum[k]) + '</td>'; }).join('') + '<td></td></tr>' + weekRule(wk));
      wsum = zero(); wn = 0; wk0 = null;
    };
    dates.forEach(function (date) {
      var k = weekKey(date, c.weekStart);
      if (k !== wk) { flushWeek(); wk = k; }
      var d = byDate[date] || null, bl = d && d.blocks.length ? d.blocks : [null];
      var has = !!(d && (d.blocks.length || d.paidMin || d.absent || (d.absences && d.absences.length) || d.note)) || !!(c.freeText && c.freeText(date));
      if (!has && !opt.empty) return;
      var r = dayRow(d); addTo(wsum, r); addTo(all, r); wn++; if (!wk0) wk0 = date;
      var dw = dow(date), cls = (hol[date] || dw === 0) ? 'ktc-sun' : dw === 6 ? 'ktc-sat' : '';
      var worked = d && d.blocks.some(function (b) { return b && (b.sched || b.punches.length); });
      var kind = !d ? '' : (d.holidayMin > 0 && d.holidayMin >= (d.workMin || 0)) ? '法定休日' : d.holidayMin > 0 ? '平日（一部が法定休日）' : d.absent ? '欠勤' : (!d.blocks.length && d.paidMin) ? '有休' : worked ? (lh === dw ? '法定休日' : hol[date] ? '祝日' : '平日') : '';
      bl.forEach(function (b, i) {
        var ins = b ? b.punches.filter(function (q) { return q.kind === 'in'; }) : [], outs = b ? b.punches.filter(function (q) { return q.kind !== 'in'; }) : [];
        var pc = function (q) {
          var m = q.source === 'offline' ? ['控', '控えから送った打刻'] : q.source === 'office' ? ['事', '事務所が足した打刻'] : q.source === 'phone' ? ['ス', '本人のスマホの打刻'] : q.source === 'plan' ? ['予', '外の支援の予定からの打刻（本人のスマホ）'] : ['打', '打刻の端末'];
          return '<span class="ktc-pm" title="' + m[1] + '">' + m[0] + '</span>' + esc(hm(q.at));
        };
        var nt = '';
        if (i === 0 && d && d.note) nt = [d.note.early_ok ? '早出を認めた' : '', d.note.early_from ? '早出を ' + hm(d.note.early_from) + ' から認めた' : '', d.note.overtime_ok ? '残業を認めた' : '', d.note.ot_until ? '残業を ' + hm(d.note.ot_until) + ' まで認めた' : '', d.note.break_min != null ? '休憩を' + d.note.break_min + '分に' : '', d.note.note || ''].filter(Boolean).join('・');
        var ok = b && b.checked, appr = i === 0 && d && d.note && (d.note.early_ok || d.note.overtime_ok || d.note.early_from || d.note.ot_until);
        var br = b ? dayRow({ blocks: [b] }) : zero();
        rows.push('<tr' + (i ? ' class="ktc-cont"' : '') + '>' +
          '<td class="ktc-ed">' + (i === 0 ? '<button type="button" class="ktc-pen" data-act="edit" data-sid="' + esc(p.staff.staff_id) + '" data-date="' + esc(date) + '" aria-label="' + esc(sl(date)) + ' を直す" title="直す"></button>' + c.exBtn(date) : '') + '</td>' +
          '<td class="ktc-d' + (cls ? ' ' + cls : '') + '">' + (i === 0 ? esc(sl(date)) + '（' + WD[dw] + '）' + (hol[date] ? '<span class="ktc-hn">' + esc(hol[date]) + '</span>' : '') : '') + '</td>' +
          '<td class="ktc-c">' + (lock && i === 0 ? '<span title="締めてある月分">締</span>' : '') + '</td>' +
          '<td class="ktc-c">' + (ok ? '<span title="確認済み">✓</span>' : '') + (appr ? '<span title="早出・残業の承認あり">承</span>' : '') + '</td>' +
          '<td>' + (b ? c.schedText(b) : (d && d.paidMin ? '有休' : i === 0 && c.freeText && c.freeText(date) ? '<span class="raw">' + esc(c.freeText(date)) + '</span>' : i === 0 && c.offText ? c.offText(date) : '')) + '</td>' +
          '<td>' + (i === 0 ? esc(kind) : '') + '</td>' +
          (pairOk(b) ? '<td class="ktc-p">' + ins.map(pc).join('<br>') + '</td><td class="ktc-p">' + outs.map(pc).join('<br>') + '</td>'
            : '<td class="ktc-p ktc-mix" colspan="2">' + b.punches.slice().sort(function (x, y) { return Date.parse(x.at) - Date.parse(y.at); }).map(function (q) { return (q.kind === 'in' ? '出 ' : '退 ') + pc(q); }).join('　') + '</td>') +
          '<td class="raw">' + (b ? c.countText(b) : '') + '</td>' +
          '<td class="num">' + (b && b.breakMin ? b.breakMin + '分' : '') + '</td>' +
          COLK.map(function (k2) { return '<td class="num' + (k2 === 'workMin' ? ' ktc-tot' : '') + '">' + f(br[k2]) + '</td>'; }).join('') +
          '<td class="ktc-tg">' + (b ? c.flagTags(b.flags, b.checked) : '') + (nt ? '<span class="tag">' + esc(nt) + '</span>' : '') + (i === 0 && d ? c.absTags(d) : '') + (i === 0 ? c.exTags(date) : '') + '</td></tr>');
      });
    });
    flushWeek();

    var noLh = lh == null;
    var td = function (v, x) { return '<td class="num' + (x ? ' ' + x : '') + '">' + v + '</td>'; };
    var na = '<td class="num ktc-na" aria-label="なし">—</td>';
    var timeT = '<table class="ktc-sum"><thead><tr><th></th><th class="num" title="期間の法定の総枠（40時間×日数÷7）">労働基準時間</th><th class="num">所定内（法定内）</th><th class="num">法定内残業</th><th class="num">法定外</th><th class="num">休日労働</th><th class="num">予定を超えた時間</th><th class="num">深夜</th><th class="num">遅刻</th><th class="num">早退</th><th class="num">休憩</th><th class="num">労働合計</th></tr></thead><tbody>' +
      '<tr><th scope="row">平日</th><td class="num" rowspan="2">' + (s.legalFrameMin > 0 ? fm(s.legalFrameMin) : '<span class="ktc-na">—</span>') + '</td>' + td(f(s.schedInMin)) + td(f(s.legalInOverMin)) + td(f(s.legalOverMin)) + na +
      '<td class="num" rowspan="2">' + f(s.overtimeMin) + '</td><td class="num" rowspan="2">' + f(s.nightMin) + '</td><td class="num" rowspan="2">' + f(s.lateMin) + '</td><td class="num" rowspan="2">' + f(s.earlyLeaveMin) + '</td><td class="num" rowspan="2">' + f(all.breakMin) + '</td><td class="num ktc-tot" rowspan="2">' + fm(s.workMin) + '</td></tr>' +
      '<tr><th scope="row">法定休日</th>' + na + na + na + td(noLh ? '<span class="ktc-na">決めていない</span>' : f(s.holidayMin)) + '</tr></tbody></table>';
    var dayCols = [['出勤', s.workDays + ' 日'], ['休日出勤', (s.holidayWorkDays || 0) + ' 日'], ['遅刻', s.lateCount + ' 回'], ['早退', s.earlyLeaveCount + ' 回'], ['有休', s.paidDays + ' 日・' + fm(s.paidMin)]];
    if (s.hourlyPaidMin > 0) dayCols.push([s.imported ? '時間単位の有休（freee の集計の値）' : '時間単位の有休（有休の時間に含む）', fm(s.hourlyPaidMin)]);   /* 取り込んだ月分は paidMin に足していない（反証レビュー 2026-12-21・文は仮置き） */
    if (s.specialPaidDays > 0) dayCols.push(['特別休暇（有給）', s.specialPaidDays + ' 日・' + fm(s.specialPaidMin || 0)]);
    if (s.specialUnpaidDays > 0) dayCols.push(['特別休暇（無給）', s.specialUnpaidDays + ' 日']);
    if (s.compDays > 0) dayCols.push(['代休', s.compDays + ' 日']);
    dayCols = dayCols.concat([['欠勤', s.absentDays + ' 日'], ['打刻なし', s.noPunchDays + ' 日'], ['要確認', s.reviewCount + ' 件'], ['夜勤', (s.nightShiftCount || 0) + ' 回']]);
    var daysT = '<table class="ktc-sum ktc-days"><thead><tr>' + dayCols.map(function (x) { return '<th class="num">' + esc(x[0]) + '</th>'; }).join('') + '</tr></thead><tbody><tr>' +
      dayCols.map(function (x) { return '<td class="num' + (x[0] === '要確認' && s.reviewCount ? ' ktc-rv' : '') + '">' + esc(x[1]) + '</td>'; }).join('') + '</tr></tbody></table>';

    var pl = per && per.from ? esc(per.from.replace(/-/g, '/')) + '<small>（' + WD[dow(per.from)] + '）</small> 〜 ' + esc(per.to.replace(/-/g, '/')) + '<small>（' + WD[dow(per.to)] + '）</small>' : '';
    var ix = c.ids.indexOf(p.staff.staff_id);
    return '<div class="ktc no-print">' +
      '<div class="ktc-cond"><div class="ktc-cl">表示条件</div><div class="ktc-cg">' +
      '<span class="ktc-k">従業員</span><span class="ktc-v">' + esc(c.officeLabel) + '</span>' + c.sel +
      '<button type="button" class="btn sm" data-ktc="prev"' + (ix > 0 ? '' : ' disabled') + '>‹ 前の人</button><button type="button" class="btn sm" data-ktc="next"' + (ix >= 0 && ix < c.ids.length - 1 ? '' : ' disabled') + '>次の人 ›</button>' +
      '<span class="ktc-k">オプション</span><label class="ktc-ck"><input type="checkbox" data-ktc="week"' + (opt.week ? ' checked' : '') + '> 週の小計</label><label class="ktc-ck"><input type="checkbox" data-ktc="empty"' + (opt.empty ? ' checked' : '') + '> 打刻の無い日も出す</label>' +
      '</div></div>' +
      '<div class="ktc-ph"><h2 class="ktc-per">' + pl + '</h2><span class="ktc-pl">' + esc(c.perLabel) + (lock ? '・締め済み' : '') + '</span></div>' +
      '<div class="ktc-acts">' + c.acts + '</div>' +
      (c.warns.length ? '<div class="band warn">' + c.warns.map(esc).join('<br>') + '</div>' : '') +
      '<h3 class="ktc-h">月別データ</h3>' +
      '<h4 class="ktc-h4">時間集計</h4><div class="tw">' + timeT + '</div>' +
      '<p class="help">労働基準時間は、この期間の法定の総枠（40時間×日数÷7・分の端数は切り捨て）です' + (c.variableMonth ? '（1か月単位の変形労働時間制で、これを超えた分が法定外）。' : '（変形を使わない設定なので参考の値。法定外は1日8時間と週40時間で決まる）。') + '所定内（法定内）・法定内残業・法定外・休日労働の4つを足すと労働合計です（法定外は1日8時間・週40時間・変形の総枠を超えた分）。予定を超えた時間は実働から予定の実働を引いた分で（早出・予定の無い勤務も入る）、4つとは別の数え方です。' + (noLh ? '法定休日を決めていないため、休日労働は数えていません（設定のタブで決めます）。' : '') + '打刻のうち丸めで数えなかった時間は ' + esc(fm(s.uncountedMin)) + '。</p>' +
      '<h4 class="ktc-h4">日数集計</h4><div class="tw">' + daysT + '</div>' +
      '<p class="help">事業所別の実働: ' + esc(c.offices) + '</p>' +
      '<h3 class="ktc-h">日別データ</h3>' +
      '<div class="tw ktc-tw"><table class="ktc-day"><thead><tr><th class="ktc-ed">直す</th><th>日付</th><th class="ktc-c" title="締め">締</th><th class="ktc-c" title="確認済み・承認">認</th><th>予定</th><th>勤務日種別</th><th>出勤</th><th>退勤</th><th>数えた時刻</th><th class="num">休憩</th><th class="num">予定内</th><th class="num">予定超え</th><th class="num">深夜</th><th class="num">休日</th><th class="num">遅刻</th><th class="num">早退</th><th class="num">労働合計</th><th>印・直し</th></tr></thead><tbody>' +
      (rows.join('') || '<tr><td colspan="18" class="empty">この月の予定・打刻はありません</td></tr>') +
      '</tbody><tfoot><tr class="ktc-all"><td></td><td colspan="9">表の合計</td>' + COLK.map(function (k) { return '<td class="num' + (k === 'workMin' ? ' ktc-tot' : '') + '">' + f(all[k]) + '</td>'; }).join('') + '<td></td></tr></tfoot></table></div>' +
      '<p class="help">週の小計の下の行は、週の上限を当てる前（適用前）と後（適用後）の法定内と法定外です（1日8時間を超えた分と法定休日は除いた値）。' + (c.variableMonth ? '週の上限は、その週の予定の実働と40時間（期間の端の短い週は日割り）の多い方です。' : '週の上限は40時間で、期間の初日をまたぐ週は前の月分の日も合わせて数えます。') + '出勤・退勤はそのままの打刻（打＝打刻の端末・控＝控えから送った打刻・事＝事務所が足した打刻。出・退の順がそろわない日は時刻の順に並べる）。「予定内」は CSV の「所定内」と同じ（実働−予定超え）で、上の所定内（法定内）とは違います。日の行は塊の値を足したもので、上の時間集計は週40時間・変形の総枠・月の丸めまで数えた値です（食い違うことがあります）。</p>' +
      '</div>';
  }

  /* 職員の前後（kintai.js の #g-staff の change に任せる）と、表示の選び（メモリだけ） */
  function bind(repaint) {
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest && e.target.closest('button[data-ktc]');
      if (!b || b.disabled) return;
      var sel = document.getElementById('g-staff');
      if (!sel) return;
      var i = sel.selectedIndex + (b.getAttribute('data-ktc') === 'next' ? 1 : -1);
      if (i < 0 || i >= sel.options.length) return;
      sel.selectedIndex = i;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
    document.addEventListener('change', function (e) {
      var t = e.target, k = t && t.getAttribute && t.getAttribute('data-ktc');
      if (k !== 'week' && k !== 'empty') return;
      opt[k] = !!t.checked;
      try { repaint(); } catch (er) { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('勤怠の個人の月', String(er && er.message || er), 'kintai-timecard'); }
    });
  }

  window.KintaiTimecard = { html: html, bind: bind, dayRow: dayRow, weekKey: weekKey, addTo: addTo };
})();
