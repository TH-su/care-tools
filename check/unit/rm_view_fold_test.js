/* check/unit/rm_view_fold_test.js — 入居者マスタのスマホで「見る」「帳票」のタブの段を2つのボタンに畳む形（案B・代表者の決定 2026-12-27）の決まりを守る試験
 *   node check/unit/rm_view_fold_test.js
 * 確かめること: タブは1組だけで全部が畳む段の中にある・ボタンは段を指す・見た目は 640px 以下の画面だけ（641px 以上と紙に効かない）・
 *               ボタンの字をタブから写す・開け閉めの受け口。動きは check/rm_view_fold_e2e.mjs（本物の画面）。 */
'use strict';
const fs = require('fs'), path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x === undefined ? '' : '  → ' + JSON.stringify(x).slice(0, 400))); } };
const HTML = read('resident-master.html').replace(/<!--[\s\S]*?-->/g, ''), CSS = read('resident-master.css'), JS = read('resident-master-boot.js');
const VIEWS = [...HTML.matchAll(/class="vtab[^"]*"\s+data-v="([a-z0-9]+)"/g)].map((m) => m[1]);
const row = (id) => { const a = HTML.indexOf('id="' + id + '"'); return a < 0 ? '' : HTML.slice(a, HTML.indexOf('</div>', a)); };
const inRow = (id) => [...row(id).matchAll(/data-v="([a-z0-9]+)"/g)].map((m) => m[1]);

console.log('■ 画面の形');
t('タブは1組だけ（同じ表示の選択肢が2つ無い）', VIEWS.length >= 17 && new Set(VIEWS).size === VIEWS.length, VIEWS);
t('全部のタブが「見る」か「帳票」の段の中にある（段の外に足すと、スマホで押せなくなる）', inRow('vfSee').concat(inRow('vfRep')).join() === VIEWS.join(), [inRow('vfSee'), inRow('vfRep')]);
t('タブの段は2つだけで、どちらも畳む印（id）を持つ', (HTML.match(/class="vt-row"/g) || []).length === 2 && (HTML.match(/class="vt-row" id="vf(See|Rep)"/g) || []).length === 2);
t('収支の見通しは初めは隠したまま（管理者と確かめてから出す）', /data-v="rev"[^>]*\shidden>/.test(row('vfSee')));
for (const [b, r] of [['vfSeeBtn', 'vfSee'], ['vfRepBtn', 'vfRep']]) {
  t(b + ': 本物のボタンで、閉じた形から始まり、開く段を指す', new RegExp('<button type="button" class="vf-btn" id="' + b + '" aria-expanded="false" aria-controls="' + r + '"').test(HTML));
}
t('「？」は読み上げの名前を持ち、初めは隠す', /<button type="button" class="vf-q" id="vfQ" aria-label="[^"]+" aria-expanded="false" aria-controls="rosterKeys" hidden>/.test(HTML));

console.log('■ 見た目');
const a = CSS.indexOf('/* VFOLD-BEGIN'), z = CSS.indexOf('/* VFOLD-END */');
const cut = a > 0 && z > a ? CSS.slice(a, z).replace(/\/\*[\s\S]*?\*\//g, '') : '';
const out = cut.slice(0, cut.indexOf('@media')).trim(), med = cut.slice(cut.indexOf('@media')).trim();
t('広い幅と紙に効くのは「出さない」の1行だけ', out === '.vf-bar,.vf-q{display:none}', out);
let d = 0, end = -1; for (let i = 0; i < med.length; i++) { if (med[i] === '{') d++; else if (med[i] === '}' && --d === 0) { end = i; break; } }
t('残りは全部、画面の 640px 以下の中（紙には効かない）', med.startsWith('@media screen and (max-width:640px){') && end === med.length - 1, med.slice(end + 1, end + 80));
t('vf- の名前は VFOLD の外に書いていない', !/\.vf-|#vf/.test(CSS.slice(0, a) + CSS.slice(z)));
t('ボタンと「？」は 44px 以上', /\.vf-btn\{min-height:44px/.test(med) && /\.vf-q:not\(\[hidden\]\)\{[^}]*width:44px; min-height:44px/.test(med));
t('隠したタブを出す指定が無い（権限で隠したタブが畳んだ中に出ない）', /\.vtab\[hidden\]\{display:none !important\}/.test(CSS) && !/\.vtab[^{]*\{[^}]*display:(?!none)/.test(med));

console.log('■ 動きの受け口');
const f = JS.slice(JS.indexOf('function vfInit_('), JS.indexOf('/* ═══════════ 初期化'));
t('起動の時に1回だけ用意する', (JS.match(/vfInit_\(\);/g) || []).length === 1 && JS.indexOf('vfInit_();') < JS.indexOf('paintTabs(); paintBdayBar()'));
t('境目は見た目と同じ 640px', /matchMedia\('\(max-width:640px\)'\)/.test(f));
t('ボタンの字は、タブの点灯・隠す・名前が変わるたびに写し直す', /new MutationObserver\(paint\)\.observe\(vt,\{subtree:true,childList:true,attributes:true,attributeFilter:\['aria-selected','hidden','aria-label'\]\}\)/.test(f));
t('一覧へ戻った時に「？」を測り直す（隠れている間は幅が0で測れない）', /new MutationObserver\(legend\)\.observe\(sc,\{attributes:true,attributeFilter:\['class'\]\}\)/.test(f));
t('表示の切り替え（setView）を自分で呼ばない・端末に何も残さない', !/setView\(|curView|localStorage|sessionStorage/.test(f));
t('Esc・別の所を押す・焦点が外へ移る・幅が変わる、で閉じる受け口がある', /'Escape'/.test(f) && /\['pointerdown','click','focusin'\]/.test(f) && /window\.innerWidth!==wide/.test(f));
t('外を押した1回は閉じるだけ（押した先を動かさない）・スマホ幅だけ・送った時は忘れる・鍵の操作は止めない', /eat=!!\(mq\.matches&&openNow\(\)/.test(f) && /'pointercancel',function\(\)\{ eat=false; \}/.test(f) && /if\(e\.detail===0\) return;\s*e\.preventDefault\(\); e\.stopPropagation\(\);/.test(f));
t('画面に文字を入れるのは textContent だけ', !/innerHTML/.test(f));

console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
