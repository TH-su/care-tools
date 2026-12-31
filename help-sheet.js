/*
 * help-sheet.js — 使い方の頁（help.html）の中の「書き込む表」だけを刷るボタン（2026-12-31 本人指示・文と位置は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 今は打刻のタブレットの「iPad の実機で確かめる表」（#kclock-check）だけ。頁の残りは紙に出さない（su-print.js が外側を隠す）。
 * ★頁をそのまま印刷（Ctrl+P・⌘P）した時は今までどおり。この部品が刷るのはボタンを押した時だけ（when の印）。
 * ★紙の右上に施設名と印刷日を出すので、施設情報を最大3秒待ち、読めなければ知らせを出して刷らない（SUPrint.facGate）。
 * ★端末に何も残さない・通信しない・表に書いた事は紙だけ（画面には書き込めない）。印刷の部品が読めない時はボタンを出さない。
 */
(function () {
  'use strict';
  var P = window.SUPrint, b = document.getElementById('kclock-check-print'), m = document.getElementById('kclock-check-msg'), on = false;
  if (!P || !b || !document.getElementById('kclock-check')) return;
  P.define('kclock-check', {
    label: 'iPad の実機で確かめる表', paper: 'A4 portrait', margin: 10, root: '#kclock-check',
    fit: { mode: 'none' },   /* 文字を縮めない（A4 2枚ほど・手で書く欄と読みやすさを優先） */
    clearDelay: 60000,   /* iPad は印刷の画面を開いている間も動き続けるので、3秒で用紙の指定を外さない */
    when: function () { return on; },
    after: function () { on = false; }
  });
  b.hidden = false;
  b.addEventListener('click', function () {
    m.textContent = '';
    P.facGate(function () { on = true; P.print('kclock-check'); }, function (msg) { m.textContent = msg; });
  });
})();
