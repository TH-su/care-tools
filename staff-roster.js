/* staff-roster.js — 職員マスタの「労働者名簿」（freee 人事労務の労働者名簿 PDF と同じ枠・A4 縦・1人1枚・2026-12-25 新設・本人指示）
 * ・一覧に読み込んである職員の行だけを使う純関数と、印刷の1つの口（print）。通信・保存・端末への控えはしない
 * ・紙は押した時だけ #roster-print に組み、印刷の後に空にする
 * ・アプリに無い項目（退職の事由・途中の履歴）は空欄にし、印刷してから書き足す。履歴は「入職日 ~ 職種」の1行（freee の紙と同じ書き方）
 * ・試験: check/unit/staff_roster_test.js・check/staff_roster_e2e.mjs（架空の職員だけ） */
(function (root) {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function parts(d) { var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(d || '').replace(/\//g, '-')); return m ? [+m[1], +m[2], +m[3]] : null; }
  function wide(n) { return n < 10 ? ' ' + n : String(n); }
  function dateJa(d) { var p = parts(d); return p ? p[0] + '年' + wide(p[1]) + '月' + wide(p[2]) + '日' : ''; }
  function dateShort(d) { var p = parts(d); return p ? p[0] + '年' + p[1] + '月' + p[2] + '日' : ''; }
  function iso(d) { var p = parts(d); return p ? p[0] + '-' + (p[1] < 10 ? '0' : '') + p[1] + '-' + (p[2] < 10 ? '0' : '') + p[2] : ''; }
  /* who: 'in' 在職（今日より前に退職した人を除く）| 'all' 全員 | 職員ID。並びは職員No の順（無い人は後ろ） */
  function pick(rows, who, today) {
    return (rows || []).filter(function (r) { if (!r) return false; if (who === 'all') return true; if (who === 'in') { var e = iso(r.retireDate); return !e || e >= today; } return String(r.id) === String(who); })
      .slice().sort(function (a, b) { var x = String(a.legacyNo || ''), y = String(b.legacyNo || ''); if (!!x !== !!y) return x ? -1 : 1; return x.localeCompare(y, 'ja', { numeric: true }); });
  }
  function job(o, r) { return o && o.jobOf ? o.jobOf(r) : r.jobTitle || ''; }
  function page(r, o) {
    var j = job(o, r), addr = esc(r.address), g = o && o.genderOf ? o.genderOf(r) : r.gender;
    return '<section class="rst"><h1>労働者名簿</h1><div class="rst-b">' +
      '<div class="r r-n"><b>氏名</b><span><small>' + esc(r.kana) + '</small><em>' + esc(r.name) + '</em>' + (r.legacyNo ? '<i>(従業員番号: ' + esc(r.legacyNo) + ')</i>' : '') + '</span></div>' +
      '<div class="r"><b>性別</b><span class="c g">' + esc(g) + '</span><span class="c k">従事する業務の種類</span><span>' + esc(j) + '</span></div>' +
      '<div class="r"><b>住民票住所</b><span>' + (o && o.sameAddr ? addr : '') + '</span></div><div class="r"><b>現住所</b><span>' + addr + '</span></div>' +
      '<div class="r"><b>生年月日</b><span class="c d">' + esc(dateJa(r.birthDate)) + '</span><span class="c h">雇入れ年月日</span><span class="c">' + esc(dateJa(r.hireDate)) + '</span></div>' +
      '<div class="r r-e"><b>退職又は死亡<small>（退職の事由が解雇の場合にあっては、その理由を含む。）</small></b><div><div class="r"><span class="c s">年月日</span><span>' + esc(dateJa(r.retireDate)) + '</span></div><div class="r r-j"><span class="c s">事由</span><span></span></div></div></div>' +
      '<div class="r r-h"><b>履歴</b><span>' + (r.hireDate ? esc(dateShort(r.hireDate) + ' ~ ' + j) : '') + '</span></div><div class="r r-m"><b>備考</b><span></span></div></div></section>';
  }
  function html(rows, o) { return (rows || []).map(function (r) { return page(r, o); }).join(''); }
  /* 印刷。afterprint の来ない端末のために、印刷の前に60秒の片付けを張る */
  function print(rows, o, onErr) {
    var box = document.getElementById('roster-print'); if (!box || !rows.length) return false;
    box.innerHTML = html(rows, o); document.body.classList.add('roster-print');
    var done = function () { document.body.classList.remove('roster-print'); box.textContent = ''; root.removeEventListener('afterprint', done); clearTimeout(tm); };
    var tm = setTimeout(done, 60000);
    root.addEventListener('afterprint', done);
    try { root.print(); } catch (e) { done(); if (onErr) onErr(e); return false; }
    return true;
  }
  var api = { pick: pick, html: html, print: print, dateJa: dateJa };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') root.StaffRoster = api;
})(typeof window !== 'undefined' ? window : this);
