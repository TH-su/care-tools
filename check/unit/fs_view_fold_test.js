/* check/unit/fs_view_fold_test.js — フェイスシートのスマホで、タブの段を「表示：〇〇」のボタン1つに畳む形（代表者の決定 2026-12-28）の決まりを守る試験
 *   node check/unit/fs_view_fold_test.js
 * 確かめること: タブは1組だけで全部が畳む段の中にある・並び順と名前は前のまま・見た目は 640px 以下の画面だけ（641px 以上と紙に効かない）・
 *               開け閉めの動きが入居者マスタと一字一句同じ。動きは check/fs_view_fold_e2e.mjs（本物の画面）。 */
'use strict';
const fs = require('fs'), path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 400))); } };
const RAW = read('facesheet.html'), HTML = RAW.replace(/<!--[\s\S]*?-->/g, ''), LIST = read('facesheet-list.js'), PRINT = read('facesheet-print.js'), RM = read('resident-master-boot.js');

console.log('■ 画面の形');
const tabs = (s) => [...s.matchAll(/class="vtab[^"]*"[^>]*data-v="([a-z0-9]+)">([^<]*)</g)].map((m) => m[1] + ':' + m[2]).join();
const a0 = HTML.indexOf('id="vfSee"'), row = HTML.slice(a0, HTML.indexOf('</div>', a0));
t('タブの名前と並び順は前のまま', tabs(HTML) === 'std:標準,fl2:階別,fl4:階別4列,kana:五十音,bday:🎂 誕生日,meal:🍚 食形態一覧', tabs(HTML));
t('タブは1組だけで、全部が畳む段の中にある（段の外に足すと、スマホで押せなくなる）', a0 > 0 && tabs(row) === tabs(HTML), tabs(row));
t('ボタンは本物のボタンで、閉じた形から始まり、開く段を指す', /<button type="button" class="vf-btn" id="vfSeeBtn" aria-expanded="false" aria-controls="vfSee"/.test(HTML));
t('「？」は読み上げの名前を持ち、初めは隠す', /<button type="button" class="vf-q" id="vfQ" aria-label="[^"]+" aria-expanded="false" aria-controls="rosterKeys" hidden>/.test(HTML));

console.log('■ 見た目');
const a = RAW.indexOf('/* VFOLD-BEGIN'), z = RAW.indexOf('/* VFOLD-END */');
const cut = a > 0 && z > a ? RAW.slice(a, z).replace(/\/\*[\s\S]*?\*\//g, '') : '';
const out = cut.slice(0, cut.indexOf('@media')).trim(), med = cut.slice(cut.indexOf('@media')).trim();
t('広い幅と紙に効くのは「出さない」と「段の箱を無いものとして並べる」の2行だけ', out === '.vf-bar,.vf-q{display:none}\n.vt-row{display:contents}', out);
let d = 0, end = -1; for (let i = 0; i < med.length; i++) { if (med[i] === '{') d++; else if (med[i] === '}' && --d === 0) { end = i; break; } }
t('残りは全部、画面の 640px 以下の中（紙には効かない）', med.startsWith('@media screen and (max-width:640px){') && end === med.length - 1, med.slice(end + 1, end + 80));
t('ボタンと「？」は 44px 以上', /\.vf-btn\{min-height:44px/.test(med) && /\.vf-q:not\(\[hidden\]\)\{[^}]*width:44px; min-height:44px/.test(med));
t('隠したタブ（現場の端末の誕生日・食形態一覧）を出す指定が無い', !/\.vtab[^{]*\{[^}]*display:/.test(med));

console.log('■ 動きの受け口');
const fn = (s, e) => { const i = s.indexOf('function vfInit_('); return i < 0 ? '' : s.slice(i, s.indexOf('\n}\n', i) + 3); };
const F = fn(LIST), R = fn(RM), K = '  groups.forEach(function(g){\n    g.btn.addEventListener(';
const same = (s) => { const i = s.indexOf(K); return i < 0 ? '' : s.slice(i); };
t('開け閉めの動き（VF-SAME から後ろ）が入居者マスタと一字一句同じ', same(F).length > 2500 && same(F) === same(R) && F.indexOf('/* VF-SAME') > 0 && F.indexOf('/* VF-SAME') < F.indexOf(K), [same(F).length, same(R).length]);
t('起動の時に1回だけ用意する', (PRINT.match(/vfInit_\(\);/g) || []).length === 1 && !/vfInit_\(\);/.test(LIST));
t('境目は見た目と同じ 640px', /matchMedia\('\(max-width:640px\)'\)/.test(F));
t('隠したタブは、鍵で回る先に入れない', /b\.style\.display!=='none'/.test(F));
t('表示の切り替え（setView）を自分で呼ばない・端末に何も残さない', F.length > 0 && !/setView\(|curView|localStorage|sessionStorage/.test(F));
t('画面に文字を入れるのは textContent だけ', !/innerHTML/.test(F));

console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
