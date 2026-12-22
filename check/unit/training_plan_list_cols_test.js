/* 個別機能訓練計画書の一覧の表（training-plan.html・2026-12-22 本人指示）
   実行: node check/unit/training_plan_list_cols_test.js
   守りたいこと:
     1. 見出しの行（氏名・入居日…）は、縦に送っても画面の見出しのすぐ下に残る
     2. 作成済（過去の記録の数）と未作成（不足する数）が並び、合計が一覧の上の行に出る
     3. 幅821px以上で、横に送らずに全部の列が入る（列の幅の見積もり）
     4. 820px以下の並びは変えない */
'use strict';
const fs = require('fs'), path = require('path');
const HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'training-plan.html'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const fn = (name) => { const m = HTML.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}')); return m ? m[0] : ''; };

console.log('1. 見出しの行が残る');
t('見出しの行は上に張り付く（画面の見出しの高さの下）', /\.lrow\.head\{position:sticky;top:var\(--tp-hdr-h,56px\);z-index:5/.test(HTML));
t('高さは画面の見出しを測って入れる', /querySelector\('\.hdr'\)/.test(fn('tpHeadTop')) && /setProperty\('--tp-hdr-h'/.test(fn('tpHeadTop')));
t('一覧を描く時・画面を切り替えた時・幅が変わった時に測り直す', /saveMenuDue\(\);\s*tpHeadTop\(\);/.test(fn('renderList')) && /tpHeadTop\(\);/.test(fn('showScreen')) && /addEventListener\('resize', function \(\) \{\s*tpHeadTop\(\);/.test(HTML));
t('見出しの行は横に送る箱（listBox）の外にある（箱の中では張り付かない）', /<div class="lrow head" aria-hidden="true">[\s\S]*?<\/div>\s*<div id="listBox"><\/div>/.test(HTML));

console.log('2. 作成済と未作成');
const head = (HTML.match(/<div class="lrow head" aria-hidden="true">([\s\S]*?)<\/div>\s*<div id="listBox">/) || [])[1] || '';
const cols = (head.match(/<div>[^<]*<\/div>/g) || []).map((x) => x.replace(/<\/?div>/g, ''));
t('見出しは10列（氏名・入居日・要介護度・次回期限・期限まで・状態・作成済・未作成・抜け・ずれ・開く）', cols.join('|') === '氏名|入居日|要介護度|次回期限|期限まで|状態|作成済|未作成|抜け・ずれ|', cols);
const RL = fn('renderList');
const order = ["cell('入居日'", "cell('要介護度'", "cell('次回期限'", "'data-label', '期限まで'", "'data-label', '状態'", "'data-label', '作成済'", "'data-label', '未作成'", "cell('抜け・ずれ'", "el('div', 'act')"].map((k) => RL.indexOf(k));
t('行の中身は見出しと同じ順', order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), order);
t('作成済は一覧の情報の期の数（読めていない時は —）', /IDX_OK \? \(row\.count \+ '期'\) : '—'/.test(RL));
t('合計を一覧の上の行に出す（読めていない時は出さない）', /IDX_OK \? '　計画の記録：作成済 ' \+ listTotal\(rows, 'count'\) \+ '期・未作成 ' \+ listTotal\(rows, 'missingCount'\) \+ '期'/.test(RL));
{
  const listTotal = new Function(fn('listTotal') + '; return listTotal;')();
  t('合計は数だけを足す（数でない値は 0）', listTotal([{ count: 3, missingCount: 1 }, { count: '2' }, { count: 'x' }, {}], 'count') === 5 && listTotal([], 'count') === 0);
}
t('抜け・ずれは短く出し、くわしい名前は説明と読み上げに出す', /notes\.push\('抜け' \+ row\.gapCount\)/.test(RL) && /full\.push\('原本の抜け'/.test(RL) && /full\.push\('前回作成日のずれ'/.test(RL) && /setAttribute\('title', full\.join/.test(RL) && /el\('span', 'lr-full', full\.join/.test(RL) && /ns\.setAttribute\('aria-hidden', 'true'\)/.test(RL) && !/aria-label', full/.test(RL));
t('くわしい名前は表の並びでは読み上げにだけ出し、820px以下では見せる', /\.lrow \.lr-full\{position:absolute;width:1px;height:1px/.test(HTML) && /\.lrow \.lr-short\{display:none\}\s*\.lrow \.lr-full\{position:static/.test(HTML));
t('値は文字として入れる（innerHTML を使わない）', !/innerHTML/.test(RL));

console.log('3. 横に送らずに入る幅');
{
  const g = (HTML.match(/\.lrow\{display:grid;grid-template-columns:([^;]+);\s*gap:var\(--sp-1\)/) || [])[1] || '';
  const parts = g.match(/minmax\([^)]*\)|[\d.]+rem|auto/g) || [];
  t('★列の幅に auto を使わない（見出しの行と中身の行で列の位置がずれるため）', parts.length > 0 && parts.indexOf('auto') < 0, parts);
  const stMin = parseFloat(((parts[5] || '').match(/minmax\(([\d.]+)rem/) || [])[1]);
  t('状態の列は「AI下書き 12期」の札が入る幅（6.2rem 以上）', stMin >= 6.2, stMin);
  t('列の幅の指定は10個', parts.length === 10, parts);
  /* いちばん狭い時の幅（rem）: minmax は下限・すき間 4px×9・行の左右 8px×2・箱と画面の余白 約40px */
  const min = parts.reduce((a, x) => a + (x === 'auto' ? 3.5 : parseFloat((x.match(/minmax\(([\d.]+)rem/) || x.match(/([\d.]+)rem/))[1])), 0);
  const px = min * 16 + 4 * 9 + 16 + 40;
  t('★幅821pxで全部の列が入る見積もり（' + Math.round(px) + 'px）', px <= 821, px);
}

console.log('4. せまい画面');
t('820px以下は今までどおり縦の並び（見出しの行は出さない・項目名を値の前に出す）', /@media \(max-width:820px\)\{\s*\.lrow\{grid-template-columns:1fr auto;[^}]*\}\s*\.lrow\.head\{display:none\}/.test(HTML) && /\.lrow>\[data-label\]::before\{content:attr\(data-label\) "："/.test(HTML));

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
