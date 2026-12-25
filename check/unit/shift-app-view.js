/* 試験の補助（試験そのものではない）：シフト作成（shift-app.html）は 2026-12-07 から、画面の中の大きなスクリプトを機能ごとの部品
   （shift-app-symbols.js 記号・shift-app-sync.js 同期・shift-app-print.js 印刷・shift-app-grid.js 勤務表）へ出し、
   画面は <script src="shift-app-<名前>.js?v=…"> で読む形になった（本人指示 2026-12-07「部品を同時に読み始める指示に載せる」）。
   部品の中も組み立ての区切り「/* ===== src/… ===== *\/」をそのまま持つ。
     shiftAppView(ROOT[, html]) … 画面が読む shift-app-*.js を、その <script src> の位置へ <script> の中身として戻した shift-app.html
                                   （前の1枚の形と同じ形。部品の無い前の形はそのまま返す＝どちらの形でも試験が通る）
     shiftAppParts(html)         … 画面が読む shift-app-*.js の名前の一覧（読む順）
   画面が読まない shift-app-*.js は戻さない（読まない部品の中身で「在る」と数えない）。読めない部品があれば例外にする（黙って欠けた形で試験しない）。 */
'use strict';
const fs = require('fs');
const path = require('path');

const PART_TAG = /<script src="(shift-app-[a-z]+\.js)\?v=[0-9A-Za-z._-]+"( defer)?><\/script>/g;

function shiftAppParts(html) {
  const h = String(html).replace(/<!--[\s\S]*?-->/g, '');
  return [...h.matchAll(PART_TAG)].map((m) => m[1]);
}

function shiftAppView(ROOT, html) {
  const src = html == null ? fs.readFileSync(path.join(ROOT, 'shift-app.html'), 'utf8') : String(html);
  return src.replace(PART_TAG, (tag, name) => {
    const f = path.join(ROOT, name);
    if (!fs.existsSync(f)) throw new Error('shift-app.html が読む部品がありません: ' + name);
    return '<script>\n' + fs.readFileSync(f, 'utf8') + '\n</script>';
  });
}

module.exports = { shiftAppView, shiftAppParts };
