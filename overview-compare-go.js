/* 左右比較の前の URL（overview-compare.html）から、全支援 週間俯瞰の「左右比較」（?view=compare）へ移る（本人指示 2026-12-06）。
   左右比較は URL に何も付けないので、何も渡さない。戻るボタンで転送のページに戻らないよう replace で移る */
(function () {
  try { location.replace('support-overview.html?view=compare'); } catch (e) {}
})();
