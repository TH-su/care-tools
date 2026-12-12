/* 入居者マスタの画面のスクリプト（もとの resident-master.js）を13の部品に分けたことの試験（2026-12-12 本人指示）。
   守ること:
     1. resident-master.html は部品を PARTS の順に、続けて・同じ版で読む（間に別のスクリプトを挟まない）
     2. 部品は薬の変更候補の判定の区間（MC-JUDGE）の後、受診の結果の薬・家族構成図の直しの候補の部品より前に読む
     3. 全部の部品が、部品を同時に読み始める指示（su-preload）に同じ住所（?v= まで同じ）で載っている
     4. 全部の部品が公開の一覧（.gitignore の !/名前）にあり、分ける前の resident-master.js は公開の一覧にも画面にも残っていない
     5. 試験の道具（check/master-page.cjs）で戻すと、部品の読み込みも先読みの指示も残らず、大きな1本のスクリプトに戻る
     6. 戻した1本は部品をそのまま順につないだもので、各部品は改行で終わる（つなぎ目で行が混ざらない）。判定の区間を戻す目印は1つだけ
   実行: node check/unit/master_parts_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const { readMaster, masterPage, masterJs, PARTS } = require('../master-page.cjs');

const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const html = fs.readFileSync(path.join(ROOT, 'resident-master.html'), 'utf8');
const tags = [...html.matchAll(/<script src="(resident-master-[a-z0-9]+\.js)\?v=([^"]+)"><\/script>/g)].filter((m) => PARTS.includes(m[1]));
t('1 部品は決まった順', tags.map((m) => m[1]).join() === PARTS.join());
t('1 部品は続けて読む（間に別のスクリプトを挟まない）', new RegExp(PARTS.map((p) => '<script src="' + esc(p) + '\\?v=[^"]*"><\\/script>').join('\\n')).test(html));
t('1 部品はすべて同じ版', tags.length === PARTS.length && new Set(tags.map((m) => m[2])).size === 1);

const first = html.indexOf('src="' + PARTS[0]), last = html.indexOf('src="' + PARTS[PARTS.length - 1]);
t('2 部品は判定の区間の後に読む', html.indexOf('（MC-JUDGE-END）') >= 0 && html.indexOf('（MC-JUDGE-END）') < first);
t('2 部品は受診の結果の薬・家族構成図の直しの候補の部品より前に読む', last >= 0 && last < html.indexOf('src="rm-hvmed.js') && last < html.indexOf('src="rm-genofam.js'));

const block = (/<!-- su-preload:[\s\S]*?<!-- \/su-preload -->/.exec(html) || [''])[0];
t('3 部品はすべて先読みの指示に同じ住所で載る', tags.length === PARTS.length && tags.every((m) => block.includes('<link rel="preload" as="script" href="' + m[1] + '?v=' + m[2] + '">')));

const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n');
t('4 部品はすべて公開の一覧にある', PARTS.every((p) => gi.includes('!/' + p)));
t('4 戻す道具も公開の一覧にある', gi.includes('!/check/master-page.cjs'));
t('4 分ける前の resident-master.js は公開の一覧に残っていない', !gi.includes('!/resident-master.js'));
t('4 分ける前の resident-master.js を画面が読まない', !/src="resident-master\.js|href="resident-master\.js/.test(html));
t('4 分ける前の resident-master.js のファイルが残っていない（残すと、直接読む試験が古い文字を読んで黙って通る）', !fs.existsSync(path.join(ROOT, 'resident-master.js')));

const back = readMaster(path.join(ROOT, 'resident-master.html'));
const parts = PARTS.map((p) => fs.readFileSync(path.join(ROOT, p), 'utf8'));
t('5 戻すと部品の読み込みが残らない', !new RegExp('src="(?:' + PARTS.map(esc).join('|') + ')').test(back));
t('5 戻すと部品の先読みの指示が残らない', !new RegExp('href="(?:' + PARTS.map(esc).join('|') + ')').test(back));
const joined = parts.join('');
t('6 masterJs は部品をそのまま順につないだもの', masterJs() === joined);
t('6 各部品は改行で終わる', parts.every((p) => p.endsWith('\n')));
const ANCHOR = '/* 開ける候補すべて（変更らしい候補＋畳んだ候補） */\nfunction mcAll_';
t('6 判定の区間を戻す目印は1つだけ（薬の変更候補の部品の中）', joined.split(ANCHOR).length === 2 && fs.readFileSync(path.join(ROOT, 'resident-master-medcand.js'), 'utf8').includes(ANCHOR));
const mc = /\/\* ==== 薬の変更候補の判定ここから（MC-JUDGE-BEGIN）[\s\S]*?（MC-JUDGE-END） ==== \*\/\n/.exec(html)[0];
t('6 戻した1本は、部品をつないだ文字の目印の前に判定の区間を入れたもの', back.includes('<script>\n' + joined.replace(ANCHOR, mc + ANCHOR) + '</script>'));
t('6 分ける前の版（読み込みの札が無い）はそのまま返す', masterPage('<html><script>var a=1;</script></html>') === '<html><script>var a=1;</script></html>');

console.log('\n' + (fail ? '✗' : '✓') + ' 入居者マスタの部品分け: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
