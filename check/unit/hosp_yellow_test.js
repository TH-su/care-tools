/* 「入院中」の札・印の黄色を、どの画面でも同じ値にする試験（2026-12-26 本人指示「ほかの画面の『入院中』も同じ黄色にそろえて」）
   実行: node check/unit/hosp_yellow_test.js
   守ること:
     1 色の値は su-theme.css の --hosp-bg・--hosp-tx・--hosp-line（入居者マスタ・フェイスシートの一覧の塊も同じ値）。ほかの画面は値を直に書かない
     2 週間計画の利用者の一覧・デイ利用表の（入院）と当日の変更・全支援と訪問の俯瞰の斜線が、その名前を使う
     3 画面だけ（紙の指定は元のまま）
     4 字と地の差は 4.5:1 以上
   画面のコードは書き換えず、ソースを読むだけ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 400))); }
}
/* @media screen の塊の中身だけをつなげる・残り（紙にも効く所）を別に返す */
function split(css) {
  let scr = '', rest = '', k = 0;
  for (;;) {
    const m = /@media screen\b[^{]*\{/g; m.lastIndex = k; const x = m.exec(css);
    if (!x) { rest += css.slice(k); return { scr, rest }; }
    rest += css.slice(k, x.index);
    let d = 1, i = x.index + x[0].length; const s = i;
    for (; i < css.length && d; i++) { if (css[i] === '{') d++; else if (css[i] === '}') d--; }
    scr += css.slice(s, i - 1) + '\n'; k = i;
  }
}
const styles = (html) => (html.match(/<style[^>]*>[\s\S]*?<\/style>/g) || []).join('\n');
const TH = split(read('su-theme.css')), CS = read('care-schedule.html'), DC = read('daycare-roster.html'), OV = read('support-overview.html'), DD = read('dcr-day.js');
const val = (css, n) => ((new RegExp('--' + n + ':\\s*(#[0-9A-Fa-f]{6})')).exec(css) || [])[1];
const NAMES = ['hosp-bg', 'hosp-tx', 'hosp-line'];

console.log('1 色の値は1つ');
for (const f of ['resident-master.css', 'facesheet.html']) t(f + ' と su-theme.css の値が同じ', NAMES.every((n) => val(TH.scr, n) && val(TH.scr, n).toUpperCase() === String(val(read(f), n)).toUpperCase()), NAMES.map((n) => [val(TH.scr, n), val(read(f), n)]));
t('su-theme.css の値は画面だけ', !/hosp-/.test(TH.rest));
for (const [n, s] of [['週間計画', CS], ['デイ利用表', DC], ['俯瞰', OV], ['当日の変更', DD]]) t(n + ' は値を直に書かず、名前を作り直さない', !/#FFE600|#2B2100/i.test(s) && !/--hosp-(bg|tx|line)\s*:/.test(s));
for (const f of ['care-schedule.html', 'daycare-roster.html', 'support-overview.html']) t(f + ' は su-theme.css を読み、印を持つ', /<html[^>]*data-su-theme/.test(read(f)) && /su-theme\.css\?v=/.test(read(f)));

console.log('2・3 各画面が使う・画面だけ');
t('札の型（.hosp-y）は地・字とも共通の名前', /:root\[data-su-theme\] \.hosp-y \{ background: var\(--hosp-bg\) !important; color: var\(--hosp-tx\) !important;/.test(TH.scr));
t('週間計画の利用者の一覧の（入院中）', /<span class="hosp-y" style="[^"]*">（入院中）<\/span>/.test(CS) && (CS.match(/>（入院中）</g) || []).length === 1);
t('当日の変更の表の「入院中」（文字は同じ）', /if \(inHosp\) td\.appendChild\(el\('span', 'hosp-y', '入院中'\)\)/.test(DD));
const dc = split(styles(DC)), ov = split(styles(OV));
t('デイ利用表の（入院）: 画面は黄色・紙は元の赤い字', /body:not\(\.su-printing\) \.hosp-tag \{ background: var\(--hosp-bg\); color: var\(--hosp-tx\);/.test(dc.scr) && !/--hosp-/.test(dc.rest) && /\.hosp-tag \{ color: var\(--ng\);/.test(dc.rest));
t('全支援の俯瞰の斜線: 画面は黄色・紙は元の灰色', /\.b-task\.is-hosp \{ background-image: repeating-linear-gradient\(45deg, var\(--hosp-bg\) 0 5px, transparent 5px 12px\); \}/.test(ov.scr) && !/--hosp-/.test(ov.rest) && /\.b-task\.is-hosp \{ background-image: repeating-linear-gradient\(45deg, rgba\(0,0,0,\.10\) 0 5px, transparent 5px 12px\); \}/.test(ov.rest));
t('訪問の俯瞰の斜線: 画面は黄色（灰色にする指定を外す）・紙は元のまま', /\[data-ov-mode="visit"\] \.b-task\.hosp \{\s*opacity: 1; filter: none;[^}]*var\(--hosp-bg\) 0 5px, transparent 5px 12px/.test(ov.scr) && /opacity: \.5; filter: grayscale\(1\)/.test(ov.rest));

console.log('4 字の読みやすさ');
const L = (x) => { const c = [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) / 255).map((k) => (k <= 0.03928 ? k / 12.92 : Math.pow((k + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const R = (x, y) => { const p = [L(x), L(y)].sort((m, n) => n - m); return (p[0] + 0.05) / (p[1] + 0.05); };
/* 俯瞰の枠の字は、氏名＝画面の藍（--g9）・支援コード＝--g8。黄色の線の上でも読める */
const rs = [val(TH.scr, 'hosp-tx'), val(TH.scr, 'g9'), val(OV, 'g8')].map((x) => +R(val(TH.scr, 'hosp-bg'), x).toFixed(1));
t('黄色の地と、入院中・氏名・支援コードの字の差が 4.5:1 以上（' + rs.join('・') + '）', rs.every((x) => x >= 4.5), rs);

console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
