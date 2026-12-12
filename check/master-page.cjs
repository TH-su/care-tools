/* 入居者マスタの画面の文字を、スクリプトを分ける前（2026-11-13 より前）と同じ形に戻して読む道具（試験が使う・画面は使わない）。
 *
 * 2026-11-13 に resident-master.html の中の大きなスクリプトを resident-master.js へ移した（代表者の決定 2026-11-12「1. スクリプトを分ける」）。
 * 2026-12-12 に resident-master.js を、並びも中身も変えずに13の部品（下の PARTS・resident-master-core.js〜resident-master-boot.js）へ分けた（本人指示）。
 * 薬の変更候補の判定の区間（MC-JUDGE-BEGIN〜END）だけは、朝回診の定期タスクが HTML から取り出すため HTML の中に残している。
 * HTML の文字を読んで確かめる試験は、ここで「区間＋説明の1行＋部品の読み込みの札」を移す前の1本の <script> に戻してから読む
 * （戻した文字は移す前の HTML と、部品の先読みの指示（su-preload の行）が無いことだけが違う。確かめる中身は変えない）。
 *
 *   const { readMaster, masterPage, masterJs, PARTS } = require('../master-page.cjs');
 *   readMaster(file)   … file を読み、分けた形なら同じフォルダの部品を使って戻す（分ける前の版のファイルはそのまま返す）
 *   masterPage(html, js) … 文字だけで戻す（js を省くとリポジトリの部品をつないで使う）
 *   masterJs(dir)      … 部品を順につないだ1本（分ける前の resident-master.js と同じ文字）。dir を省くとリポジトリの根
 * facesheet.html を渡した時は、フェイスシートの戻す道具（facesheet-page.cjs の readFacesheet）で戻す（2026-12-12・画面の一覧を回して読む試験のため）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
/* 画面が読む順（並べ替えない。足す・外す時は resident-master.html の札・.gitignore・試験 master_parts_test も同じに直す） */
const PARTS = ['resident-master-core.js', 'resident-master-sheets.js', 'resident-master-meds.js', 'resident-master-medcand.js', 'resident-master-yakujo.js', 'resident-master-yjphoto.js', 'resident-master-detail.js',
  'resident-master-yjreview.js', 'resident-master-view.js', 'resident-master-edit.js', 'resident-master-revenue.js', 'resident-master-a4.js', 'resident-master-boot.js'];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TAG_RE = new RegExp('<!-- 薬の変更候補の判定の区間。[\\s\\S]*?-->\\n<script>\\n(\\/\\* ==== 薬の変更候補の判定ここから（MC-JUDGE-BEGIN）[\\s\\S]*?\\/\\* ==== 薬の変更候補の判定ここまで（MC-JUDGE-END） ==== \\*\\/\\n)<\\/script>\\n' +
  '<!-- 画面のスクリプトは13の部品に[^\\n]*-->\\n' + PARTS.map((p) => '<script src="' + esc(p) + '\\?v=[^"]*"><\\/script>').join('\\n'));
const PRELOAD_RE = new RegExp('\\n<link rel="preload" as="script" href="(?:' + PARTS.map(esc).join('|') + ')\\?v=[^"]*">', 'g');
const ANCHOR = '/* 開ける候補すべて（変更らしい候補＋畳んだ候補） */\nfunction mcAll_';

function masterJs(dir) {
  return PARTS.map((p) => fs.readFileSync(path.join(dir || ROOT, p), 'utf8')).join('');
}

function masterPage(html, js) {
  const src = String(html);
  const m = TAG_RE.exec(src);
  if (!m) return src;   // 分ける前の版
  const code = js != null ? String(js) : masterJs();
  const at = code.indexOf(ANCHOR);
  if (at < 0 || code.indexOf(ANCHOR, at + 1) >= 0) throw new Error('入居者マスタの部品に区間を戻す目印が1つだけ見つかりません');
  const whole = code.slice(0, at) + m[1] + code.slice(at);
  const head = src.slice(0, m.index).replace(PRELOAD_RE, '');
  return head + '<script>\n' + whole + '</script>' + src.slice(m.index + m[0].length);
}

function readMaster(file) {
  const f = file || path.join(ROOT, 'resident-master.html');
  if (path.basename(f) === 'facesheet.html') return require('./facesheet-page.cjs').readFacesheet(f);
  const html = fs.readFileSync(f, 'utf8');
  if (!TAG_RE.test(html)) return html;
  return masterPage(html, masterJs(path.dirname(f)));
}

module.exports = { masterPage, readMaster, masterJs, PARTS };
