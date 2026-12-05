/* 試験の補助（試験そのものではない）：全支援 週間俯瞰（support-overview.html）は 2026-12-05 に訪問 週間俯瞰を「訪問だけ」（?view=visit）として
   取り込み、2つの盤面の部品を <template> に入れて、頭の印（data-ov-mode）に合う方だけを置く形にした（本人指示 2026-12-05）。
   ファイルの文字をそのまま読むと2つの盤面の部品が両方入っているので、ブラウザが実際に置く形に組み直して返す。
     ovView(ROOT, 'support') … 全支援の盤面：訪問の template を除いた support-overview.html
     ovView(ROOT, 'visit')   … 訪問の盤面：全支援の template と全支援の直書きのスクリプト（訪問の盤面では何もしない）を除き、
                               visit-overview.js（訪問の処理）を置き場の <script src> の直後に入れた support-overview.html
   ovFile(ROOT, name) は、試験が読んでいた名前（'visit-overview.html'・'support-overview.html'）を上の形に読み替え、ほかの名前はそのまま読む。 */
'use strict';
const fs = require('fs');
const path = require('path');

function cut(src, open, close) {
  const i = src.indexOf(open);
  if (i < 0) throw new Error('ov-view: 見つかりません: ' + open);
  const j = src.indexOf(close, i);
  if (j < 0) throw new Error('ov-view: 閉じが見つかりません: ' + open);
  return src.slice(0, i) + src.slice(j + close.length);
}

function ovView(ROOT, mode) {
  let s = fs.readFileSync(path.join(ROOT, 'support-overview.html'), 'utf8');
  if (mode === 'support') return cut(s, '<template id="ovTplVisit">', '</template>');
  if (mode !== 'visit') throw new Error('ov-view: mode は support か visit');
  s = cut(s, '<template id="ovTplSupport">', '</template>');
  // 全支援の直書きのスクリプト（'use strict' で始まる本体と、リンクキット）を除く。本体は訪問の盤面でも関数・定数の宣言までは動くが、起動（init）・読み上げの見張り・
  // リンクキットは印で止めてあり、画面に効くのは window.toast だけ（訪問の処理が置き直す・ov_visit_mode_test で確かめる）。ここでは訪問の処理だけを読む形にする
  s = s.replace(/<script>\n'use strict';[\s\S]*?<\/script>/, '<script></script>');
  s = s.replace(/<script>\n\/\* =+\n   週間俯瞰リンクキット[\s\S]*?<\/script>/, '<script></script>');
  const js = fs.readFileSync(path.join(ROOT, 'visit-overview.js'), 'utf8');
  const tag = /<script src="visit-overview\.js\?v=[^"]*"><\/script>/;
  if (!tag.test(s)) throw new Error('ov-view: visit-overview.js の読み込みが見つかりません');
  return s.replace(tag, (m) => m + '\n<script>\n' + js + '\n</script>');
}

function ovFile(ROOT, name) {
  if (name === 'visit-overview.html') return ovView(ROOT, 'visit');
  if (name === 'support-overview.html') return ovView(ROOT, 'support');
  return fs.readFileSync(path.join(ROOT, name), 'utf8');
}

module.exports = { ovView, ovFile };
