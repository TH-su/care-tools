/* help-sheet.js — 使い方の頁の「自分のスマホで見られること」（職員へ配る紙・A4 1枚）を、その紙だけ印刷する（2026-12-31 代表者の指示・文と位置は仮置き）
 * ・押した時だけ、紙の写しを body の直下に置いて印刷し、終わったら消す。画面・ほかの節の印刷・端末には何も残さない。
 * ・氏名・施設名・登録の番号は紙に載せない（誰に渡しても同じ紙）。
 * 試験: check/unit/help_sheet_test.js */
(function () {
  'use strict';
  var out = null, tm = null;
  function done() {
    if (tm) { clearTimeout(tm); tm = null; }
    document.documentElement.classList.remove('hs-paper-on');
    if (out && out.parentNode) out.parentNode.removeChild(out);
    out = null;
  }
  function go() {
    var src = document.getElementById('self-paper');
    if (!src) return;
    done();
    out = src.cloneNode(true);
    out.id = 'self-paper-out';
    document.body.appendChild(out);
    document.documentElement.classList.add('hs-paper-on');
    tm = setTimeout(done, 60000);   /* 印刷の終わりの知らせが来ない端末の保険 */
    window.print();
  }
  var b = document.getElementById('b-self-paper');
  if (b) b.addEventListener('click', go);
  window.addEventListener('afterprint', done);
})();
