/* 給与の都道府県の設定の試験（2026-12-03 全体の見直し）
   実行: node check/unit/payroll_prefecture_test.js
   守ること: 都道府県が未設定の時は、計算の部品の既定（熊本県）で数えていることを知らせる（他の都道府県の事業所が黙って熊本の料率で数えない）。
     設定の画面で 47 都道府県から選べ、保存の形は共通 DB の payroll_settings_ok（01〜47）と同じ。空は鍵ごと外す。
   画面のコードは書き換えず、ソースを読むだけ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'payroll.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
console.log('給与の都道府県の設定');
const m = /var PREF_OPTS = (\[[^\n]*\]);/.exec(src);
let opts = null; try { opts = m ? JSON.parse(m[1].replace(/'/g, '"')) : null; } catch (e) { opts = null; }
t('1 選択肢は「未設定」と 47 都道府県', !!opts && opts.length === 48 && opts[0][0] === '' && opts[43][0] === '43' && opts[43][1] === '熊本県' && opts[47][0] === '47', opts && opts.length);
t('2 コードは 01〜47 の2桁で重ならない', !!opts && opts.slice(1).every((o, i) => o[0] === String(i + 1).padStart(2, '0')));
t('3 保存は DB と同じ形（01〜47）だけを入れ、空は鍵ごと外す', /setTxt\(c, 'prefecture', \/\^\(0\[1-9\]\|\[1-3\]\[0-9\]\|4\[0-7\]\)\$\/\.test\(v\('s-pref'\)\) \? v\('s-pref'\) : ''\);/.test(src));
t('4 未設定の時は計算のタブに知らせを出す（確定済みの月には出さない）', /if \(!frozen\(\) && !cfg\(\)\.prefecture\) h \+= '<div class="band warn">⚠ 給与の設定で都道府県を選んでいません。/.test(src));
t('5 設定の画面に都道府県の欄がある', /sel\('s-pref', '都道府県（社会保険料率・最低賃金を選ぶ元）', c\.prefecture \|\| '', PREF_OPTS\)/.test(src));
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
