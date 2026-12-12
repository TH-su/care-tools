/* フェイスシートの画面の文字を、スクリプトを分ける前（2026-12-12 より前）と同じ形に戻して読む道具（試験が使う・画面は使わない）。
 *
 * 2026-12-12 に facesheet.html の中の大きなスクリプトを、並びも中身も変えずに3つの部品へ移した（本人指示）。
 *   facesheet-list.js    一覧（接続設定・名簿・一覧の画面・誕生日と食形態の一覧とその印刷）
 *   facesheet-detail.js  詳細（1人分を開く・体重・薬・経過・様式の表・デイ利用日）
 *   facesheet-print.js   印刷（印刷の前の確かめ・紙の組み立て・全体を印刷・接続設定の窓・起動）
 * HTML の文字を読んで確かめる試験は、ここで「説明の1行＋読み込みの札3つ」を移す前の1本の <script> に戻してから読む
 * （戻した文字は、移す前の HTML と CSP の meta の1行だけが違う＝移した大きなスクリプトの指紋が無い。ほかは1字も違わない。確かめる中身は変えない）。
 *
 *   const { readFacesheet, facesheetPage } = require('../facesheet-page.cjs');
 *   readFacesheet(file)        … file を読み、分けた形なら同じフォルダの3つの部品を使って戻す（分ける前の版のファイルはそのまま返す）
 *   facesheetPage(html, parts) … 文字だけで戻す（parts を省くとリポジトリの3つの部品を読む）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PARTS = ['facesheet-list.js', 'facesheet-detail.js', 'facesheet-print.js'];
const TAG_RE = /<!-- 画面のスクリプトは3つの部品（一覧・詳細・印刷）に分けた。[^\n]*-->\n<script src="facesheet-list\.js\?v=[^"]*"><\/script>\n<script src="facesheet-detail\.js\?v=[^"]*"><\/script>\n<script src="facesheet-print\.js\?v=[^"]*"><\/script>/;
const PRELOAD_RE = /\n<link rel="preload" as="script" href="facesheet-(?:list|detail|print)\.js\?v=[^"]*">/g;

function facesheetPage(html, parts) {
  const src = String(html);
  const m = TAG_RE.exec(src);
  if (!m) return src;   // 分ける前の版
  const code = (parts || PARTS.map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'))).map(String).join('');
  const head = src.slice(0, m.index).replace(PRELOAD_RE, '');
  return head + '<script>\n' + code + '</script>' + src.slice(m.index + m[0].length);
}

function readFacesheet(file) {
  const f = file || path.join(ROOT, 'facesheet.html');
  const html = fs.readFileSync(f, 'utf8');
  if (!TAG_RE.test(html)) return html;
  return facesheetPage(html, PARTS.map((p) => fs.readFileSync(path.join(path.dirname(f), p), 'utf8')));
}

module.exports = { facesheetPage, readFacesheet, PARTS };
