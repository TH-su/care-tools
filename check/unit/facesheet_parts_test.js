/* フェイスシートの画面のスクリプトを3つの部品（一覧・詳細・印刷）に分けたことの試験（2026-12-12 本人指示）。
   守ること:
     1. facesheet.html は facesheet-list.js → facesheet-detail.js → facesheet-print.js の順に、続けて・同じ版で読む
     2. 3つとも部品を同時に読み始める指示（su-preload）に、同じ住所（?v= まで同じ）で載っている
     3. 3つとも公開の一覧（.gitignore の !/名前）にある（足し忘れると公開されない）
     4. 試験の道具（check/facesheet-page.cjs）で戻すと、部品の読み込みも先読みの指示も残らず、大きな1本のスクリプトに戻る
     5. 戻した1本は3つの部品をそのまま順につないだもの（中身を変えずに移した）で、各部品は改行で終わる（つなぎ目で行が混ざらない）
   実行: node check/unit/facesheet_parts_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const { readFacesheet, facesheetPage, PARTS } = require('../facesheet-page.cjs');

const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };

const html = fs.readFileSync(path.join(ROOT, 'facesheet.html'), 'utf8');
const tags = [...html.matchAll(/<script src="(facesheet-(?:list|detail|print)\.js)\?v=([^"]+)"><\/script>/g)];
t('1 部品は一覧→詳細→印刷の順', tags.map((m) => m[1]).join() === PARTS.join());
t('1 3つは続けて読む（間に別のスクリプトを挟まない）', /<script src="facesheet-list\.js\?v=[^"]*"><\/script>\n<script src="facesheet-detail\.js\?v=[^"]*"><\/script>\n<script src="facesheet-print\.js\?v=[^"]*"><\/script>/.test(html));
t('1 3つとも同じ版', tags.length === 3 && new Set(tags.map((m) => m[2])).size === 1);

const block = (/<!-- su-preload:[\s\S]*?<!-- \/su-preload -->/.exec(html) || [''])[0];
t('2 3つとも先読みの指示に同じ住所で載る', tags.length === 3 && tags.every((m) => block.includes('<link rel="preload" as="script" href="' + m[1] + '?v=' + m[2] + '">')));

const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n');
t('3 3つとも公開の一覧にある', PARTS.every((p) => gi.includes('!/' + p)));
t('3 戻す道具も公開の一覧にある', gi.includes('!/check/facesheet-page.cjs'));

const back = readFacesheet(path.join(ROOT, 'facesheet.html'));
const parts = PARTS.map((p) => fs.readFileSync(path.join(ROOT, p), 'utf8'));
t('4 戻すと部品の読み込みが残らない', !/facesheet-(list|detail|print)\.js/.test(back));
t('5 戻した1本は3つの部品をそのまま順につないだもの', back.includes('<script>\n' + parts.join('') + '</script>'));
t('5 各部品は改行で終わる', parts.every((p) => p.endsWith('\n')));
t('5 分ける前の版（読み込みの札が無い）はそのまま返す', facesheetPage('<html><script>var a=1;</script></html>') === '<html><script>var a=1;</script></html>');

console.log('\n' + (fail ? '✗' : '✓') + ' フェイスシートの部品分け: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
