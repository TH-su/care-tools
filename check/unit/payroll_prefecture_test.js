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
t('1 選択肢は「未設定」と、料率表に入っている都道府県（今は熊本県）', !!opts && opts[0][0] === '' && opts.some((o) => o[0] === '43' && o[1] === '熊本県'), opts);
const rates = fs.readFileSync(path.join(ROOT, 'payroll-rates.js'), 'utf8');
const healthPrefs = Array.from(new Set([...rates.matchAll(/\{ pref: '(\d{2})', from: '\d{4}-\d{2}', to: '\d{4}-\d{2}', health:/g)].map((m) => m[1])));
t('2 選択肢の都道府県と、料率表（社会保険料率）の都道府県がそろう（足し忘れ・数えられない県を選ばせない）', !!opts && JSON.stringify(opts.slice(1).map((o) => o[0]).sort()) === JSON.stringify(healthPrefs.sort()), { opts: opts && opts.map((o) => o[0]), healthPrefs });
t('3 保存は DB と同じ形（01〜47）だけを入れ、空は鍵ごと外す', /setTxt\(c, 'prefecture', \/\^\(0\[1-9\]\|\[1-3\]\[0-9\]\|4\[0-7\]\)\$\/\.test\(v\('s-pref'\)\) \? v\('s-pref'\) : ''\);/.test(src));
t('4 未設定の時は計算のタブに知らせを出す（確定済みの月には出さない）', /if \(!frozen\(\) && !cfg\(\)\.prefecture\) h \+= '<div class="band warn">⚠ 給与の設定で都道府県を選んでいません。/.test(src));
t('5 設定の画面に都道府県の欄がある', /sel\('s-pref', '都道府県（社会保険料率・最低賃金を選ぶ元）', c\.prefecture \|\| '', PREF_OPTS\)/.test(src));
t('6 賞与のタブにも未設定の知らせを出す（確定済みの回には出さない）', /if \(!fz && !bonusCfgOf\(\)\.prefecture\) h \+= '<div class="band warn">⚠ 給与の設定で都道府県を選んでいません。/.test(src));
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
