/* シフト作成・シフト分析 ── 常勤換算と特定事業所加算の判定の写しが、2つの画面で一字一句同じこと（2026-10-22 新設・改善プロンプト第3弾の13）
   実行: node check/unit/shift_fte_copy_same_test.js

   shift-app.html（シフト作成）と shift-analyzer.html（シフト分析）は、行政に出す数字（常勤換算・特定事業所加算の人の要件・サービス提供責任者の経験年数）を
   同じ関数の写しで計算している。片方だけ直すと、2つの画面で数字が食い違う。
   守ること:
     1 floor1 から svcMgrCheck までのひとかたまりが、2つの画面で一字一句同じ
     2 その中の関数（floor1・fteStdByDivision・tkFinishDen・fullYears・svcMgrCheck ほか）が、それぞれ一字一句同じで、各画面に1回だけある
   ★片方を直したら、もう片方も同じ文面に戻す（CLAUDE.md §3「逐語同一の共有モジュール」）。氏名は使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
/* シフト作成は画面のスクリプトを部品（shift-app-*.js）へ出したので、部品を元の位置へ戻した形で見る（部品の中に写しが紛れても見逃さない・2026-12-07 反証レビュー） */
const APP = require('./shift-app-view.js').shiftAppView(ROOT);
const ANA = fs.readFileSync(path.join(ROOT, 'shift-analyzer.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}

/* 関数の本体を、文字列・コメントの中の括弧を数えずに切り出す */
function cut(src, name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) return null;
  let d = 0, i = src.indexOf('{', h), q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i + 2) + 1; continue; }
    if (c === '{') d++; else if (c === '}') { d--; if (d === 0) return src.slice(h, i + 1); }
  }
  return null;
}
function block(src) {
  const st = src.indexOf('function floor1(');
  const last = cut(src, 'svcMgrCheck');
  if (st < 0 || !last) return null;
  return src.slice(st, src.indexOf(last) + last.length);
}
const count = (src, name) => src.split('function ' + name + '(').length - 1;

/* 2026-12-05 から、この写しは2つの画面の中ではなく共通の部品 shift-parse.js に1本だけある（本人指示「二重の解析を共通の部品にまとめる」）。
   2つの画面が両方とも部品を読む形なら、「同じ版の部品を読む」「部品の中にひとかたまりが1回だけある」を確かめる。
   片方だけが部品を読む形（配る途中）は、数字が食い違いうるので落とす。 */
const verOf = src => { const m = /<script src="shift-parse\.js\?v=([0-9a-f]{12})"><\/script>/.exec(src); return m ? m[1] : null; };
const vApp = verOf(APP), vAna = verOf(ANA);
let SRC_APP = APP, SRC_ANA = ANA;
if (vApp || vAna) {
  t('2つの画面が両方とも共通の部品 shift-parse.js を読む（片方だけではない）', !!vApp && !!vAna, { app: vApp, analyzer: vAna });
  t('2つの画面が同じ版の部品を読む', vApp === vAna, { app: vApp, analyzer: vAna });
  t('画面の1枚の中に写しが残っていない', block(APP) === null && block(ANA) === null);
  const P = fs.readFileSync(path.join(ROOT, 'shift-parse.js'), 'utf8');
  const crypto = require('crypto');
  t('公開中の部品の中身が、画面の読む版（中身の指紋）と同じ', crypto.createHash('sha256').update(P).digest('hex').slice(0, 12) === vApp, vApp);
  SRC_APP = SRC_ANA = P;
}
const A = block(SRC_APP), B = block(SRC_ANA);
t('2つの画面に floor1〜svcMgrCheck のひとかたまりがある', !!A && !!B && A.length > 5000);
t('ひとかたまりが一字一句同じ（シフト作成とシフト分析）', A !== null && A === B, A && B ? { app: A.length, analyzer: B.length } : null);

const MUST = ['floor1', 'fteStdByDivision', 'tkFinishDen', 'fullYears', 'svcMgrCheck'];
const inBlock = A ? [...A.matchAll(/(?:^|\n)\s*function (\w+)\(/g)].map(m => m[1]) : [];
t('かたまりの中に、決めた5つの関数がそろっている', MUST.every(n => inBlock.includes(n)), inBlock);
for (const n of inBlock) {
  t(n + ': 各画面に1回だけあり、一字一句同じ', count(SRC_APP, n) === 1 && count(SRC_ANA, n) === 1 && cut(SRC_APP, n) === cut(SRC_ANA, n),
    { app: count(SRC_APP, n), analyzer: count(SRC_ANA, n) });
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
