/* 訪問 週間俯瞰の前の URL（visit-overview.html）から、全支援 週間俯瞰の「訪問だけ」へ移る（本人指示 2026-12-05）。
   渡すのは #t=（時刻の位置）だけ。戻るボタンで転送のページに戻らないよう replace で移る */
(function () {
  try {
    var h = String(location.hash || '');
    if (!/^#t=\d{1,4}$/.test(h)) h = '';
    location.replace('support-overview.html?view=visit' + h);
  } catch (e) {}
})();
