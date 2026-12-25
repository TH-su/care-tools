/*
 * help-alias.js — 使い方の「困っていることから探す」の節の言い換え（2026-12-08 本人の決定 1）
 * ════════════════════════════════════════════════════════════════
 * ★[語, 節の印（help.html?sec= と同じ値）] の並び。打った言葉がこの語を含む時は、その節の困りごとを全部当てる（help-find-calc.js の search）。
 * ★毎週の定期タスク（check/routine/weekly-help-alias.md）が、前の週に「見つからなかった」語の一覧（help-vocab.js）の語の上位10語を足す PR を作る。
 *   足せるのは help-vocab.js にある語で、氏名・病名に当たりうる語（help-find-calc.js の denyWord）ではなく、節が help-sec.js にあるものだけ。
 *   足した語が本物の help.html で「見つかった」に入ることは check/unit/help_alias_test.js が確かめる。
 * ★手で足してもよい（同じ決まりで試験が確かめる）。1行に1組・語の五十音順でなくてよい（足した順）。
 */
(function (root) {
  'use strict';
  var A = [
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = A;
  else if (root && !root.HelpAlias) root.HelpAlias = A;
})(typeof window !== 'undefined' ? window : this);
