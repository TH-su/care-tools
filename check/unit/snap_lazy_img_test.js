/* 画素の見比べの撮る道具が、後から読む絵（loading="lazy"）を先に読み込んでから撮ることの試験（2026-12-30 新設）。
   守りたいこと:
     A check/snap.mjs の open() が、後から読む絵を先に読み込む形へ替え、読み終わりを上限つきで待つ
     B 読み終わらないまま撮る時は撮影の失敗にし、読めなかった絵は画面のエラーに残す（黙って空の枠で撮らない）
     C 使い方の画面の絵は全部、幅と高さを持つ（絵が写っても画面の高さが変わらない＝区切りの数が回ごとに変わらない）
     D 撮る時だけ「見えていない所の並びを後にする」指定を外す処理が残っている
   実行: node check/unit/snap_lazy_img_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const S = fs.readFileSync(path.join(ROOT, 'check', 'snap.mjs'), 'utf8');
const a = S.indexOf('async function open('), b = S.indexOf('\n}\n', a);
const OPEN = S.slice(a, b);
t('A open() の中で、後から読む絵を選び、先に読み込む形へ替える', a > 0 && /querySelectorAll\('img\[loading="lazy"\]'\)/.test(OPEN) && /im\.loading = 'eager'/.test(OPEN));
t('A 読み終わり（load・error）と絵の展開（decode）を待ち、上限（8秒）がある', /addEventListener\('load'/.test(OPEN) && /addEventListener\('error'/.test(OPEN) && /im\.decode\(\)/.test(OPEN) && /setTimeout\(r, 8000\)/.test(OPEN));
t('B 読み終わらないまま撮る時は「撮影: 」で始まるエラーを足す（撮影の失敗になる）', /errors\.push\('撮影: 絵 '/.test(OPEN) && /\/\^\(開けない\|撮影\|PDF\): \//.test(S));
t('B 読めなかった絵は画面のエラーに残す', /naturalWidth === 0/.test(OPEN) && /errors\.push\('絵: '/.test(OPEN));
const H = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
const imgs = H.match(/<img\b[^>]*>/g) || [];
const noSize = imgs.filter((x) => !(/\swidth="\d+"/.test(x) && /\sheight="\d+"/.test(x)));
t('C 使い方の画面に絵があり、全部が幅と高さを持つ（' + imgs.length + '枚）', imgs.length > 0 && noSize.length === 0, noSize.slice(0, 3));
t('D 撮る時だけ「見えていない所の並びを後にする」指定を外す', /contentVisibility === 'auto'/.test(OPEN) && /setProperty\('content-visibility', 'visible', 'important'\)/.test(OPEN));
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
