/* check/unit/resident_rows_test.js — 入居者マスタとフェイスシートの一覧「標準」の行（案B・スマホは案A）と「入院中」の札（本人指示 2026-12-26）
 *   node check/unit/resident_rows_test.js
 * 確かめること: 行に出す項目・危険な文字のエスケープ・現場の端末で出さない項目・箱の札の位置・黄色と字の差・2つの画面の CSS が同じこと。架空データだけ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const t = (n, ok, x) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x === undefined ? '' : '  → ' + String(x).slice(0, 500))); } };
function cutF(src, name) {
  const h = src.indexOf('function ' + name + '('); if (h < 0) throw new Error('関数が見つかりません: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}
const cutV = (src, name) => new RegExp('^var ' + name + '=.*$', 'm').exec(src)[0];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const FS = read('facesheet-list.js'), RM = read('resident-master-core.js');
class D extends Date { constructor(...a) { super(...(a.length ? a : ['2026-12-26T03:00:00Z'])); } }
function env(src, extra) {
  const c = Object.assign({ String, parseInt, Object, Date: D, esc, fmtJDate: (s) => s, weightIdx: { 7: { weight: 41.5, on: '2026-12-18' } }, isField: () => false, rcOf_: () => null, rcTagHtml_: () => '' }, extra || {});
  vm.createContext(c);
  vm.runInContext([cutV(src, 'RR_IC_H'), /var RR_IC_L=/.test(src) ? cutV(src, 'RR_IC_L') : '', cutF(src, 'rrDay_'), cutF(src, 'rrowHtml'), cutF(src, 'rcardHtml')].join('\n'), c);
  return c;
}
const P = { id: '7', masterId: '7', name: '架空 四郎', kana: 'かくう しろう', room: '210', careLevel: '要介護2', active: true, birthDate: '1940-01-02', height: '150', hospitalized: true };
const EVIL = '<img src=x onerror=1>"\'';
for (const [nm, src] of [['入居者マスタ', RM], ['フェイスシート', FS]]) {
  console.log('■ ' + nm);
  const e = env(src);
  let h = e.rrowHtml(P);
  t('行に居室・氏名・ふりがな・介護度・生年月日・体重（測った日）・身長・入院中を出す', ['210', '架空 四郎', 'かくう しろう', '要介護2', '1940-01-02', '41.5kg', '（12/18）', '150cm', '入院中'].every((x) => h.indexOf(x) >= 0), h);
  t('入院中の行に黄色の印（wn）・入院していない方には付けない', /class="rrow wn/.test(h) && !/ wn|入院中/.test(e.rrowHtml(Object.assign({}, P, { hospitalized: false }))));
  t('退去の方は「退去」と出す', /rr-out">退去</.test(e.rrowHtml(Object.assign({}, P, { active: false, hospitalized: false }))));
  h = e.rrowHtml({ id: EVIL, masterId: EVIL, name: EVIL, kana: EVIL, room: EVIL, careLevel: EVIL, birthDate: EVIL, height: EVIL, active: true });
  t('危険な文字は文字のまま出す', !/<img/.test(h) && !/"'/.test(h), h);
  h = e.rrowHtml({ id: '8', masterId: '8', name: '架空', active: true });
  t('値の無い項目は「—」（体重・身長は項目の名前つき）', /体重 —/.test(h) && /身長 —/.test(h) && /rr-room">—/.test(h), h);
  t('11か月より前の体重には年を付ける', e.rrDay_('2025-12-18') === '2025/12' && e.rrDay_('2026-03-01') === '3/1' && e.rrDay_('2026-11') === '11月' && e.rrDay_('') === '', [e.rrDay_('2025-12-18'), e.rrDay_('2026-03-01')]);
  const c = e.rcardHtml(P);
  t('箱の「入院中」は氏名と同じ行（nmr の中・meta より前）に1つだけ・絵文字なし', (c.match(/入院中<\/span>/g) || []).length === 1 && /class="nmr">.*架空 四郎.*<span class="tag hosp">入院中<\/span><\/(div|span)><(div|span) class="meta">/.test(c) && !/🏥/.test(c), c);
  t('入院していない方の箱は前の形のまま（nmr を作らない）', !/nmr|hosp/.test(e.rcardHtml(Object.assign({}, P, { hospitalized: false }))));
  t('行も箱も、押すと同じ openResident', /querySelectorAll\('\.rcard,\.rrow'\)/.test(src) && /html=stdHtml_\(list\);/.test(src));
}
console.log('■ 画面ごとの決まり');
{
  const f = env(FS, { isField: () => true }), h = f.rrowHtml(P);
  t('フェイスシートの現場の端末: 生年月日・体重・身長・入院中を行に出さない（箱と同じ）', !/1940|kg|cm|入院中|wn/.test(h) && /要介護2/.test(h), h);
  t('フェイスシートの行は本物のボタン・中に div を置かない・読み上げに入院中を入れる', /^<button type="button" class="rrow/.test(h) && !/<div/.test(h) && /aria-label="架空 四郎　210号室　入院中 のフェイスシートを開く"/.test(env(FS).rrowHtml(P)));
  const low = env(RM, { rcOf_: () => ({ pct: 80, low: true, title: '欠け：見本' }) }).rrowHtml(P);
  t('入居者マスタ: No. と記録の欠け（入院中と両方ある時は st2）', /No\.7/.test(low) && /欠け 80%/.test(low) && / st st2"/.test(low), low);
}
console.log('■ 見た目');
{
  const cut = (s) => { const a = s.indexOf('/* RROW-BEGIN'), b = s.indexOf('/* RROW-END */'); return a > 0 && b > a ? s.slice(a, b) : null; };
  const a = cut(read('resident-master.css')), b = cut(read('facesheet.html'));
  t('2つの画面の CSS（RROW-BEGIN〜END）は一字一句同じ', !!a && a === b);
  const v = (n) => new RegExp('--' + n + ':(#[0-9A-Fa-f]{6})').exec(a)[1];
  const L = (x) => { const c = [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) / 255).map((k) => (k <= 0.03928 ? k / 12.92 : Math.pow((k + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const R = (x, y) => { const p = [L(x), L(y)].sort((m, n) => n - m); return (p[0] + 0.05) / (p[1] + 0.05); };
  const th = read('su-theme.css'), g = (n) => new RegExp('--' + n + ': (#[0-9A-Fa-f]{6})').exec(th)[1];
  const rs = [v('hosp-tx'), g('g9'), g('g6'), g('ng')].map((x) => +R(v('hosp-bg'), x).toFixed(1));
  t('黄色の地と、入院中・氏名・薄い字・欠けの赤 の差がどれも 4.5:1 以上（' + rs.join('・') + '）', rs.every((x) => x >= 4.5), rs);
  /* 幅340px 以下（代表者の決定 2026-12-27 案A）: 画面だけの1つの区画に閉じ、広い幅と紙に漏れない */
  const css = a.replace(/\/\*[\s\S]*?\*\//g, ''), head = '@media screen and (max-width:340px){', i0 = css.indexOf(head);
  let d = 0, i1 = i0; for (let i = i0; i >= 0 && i < css.length; i++) { if (css[i] === '{') d++; else if (css[i] === '}' && --d === 0) { i1 = i + 1; break; } }
  const nar = css.slice(i0, i1), rest = css.slice(0, i0) + css.slice(i1);
  t('340px 以下: 画面だけの区画が1つあり、一覧を左右の端まで広げる', i0 > 0 && css.split(head).length === 2 && /\.rr-wrap\{margin-left:calc\(-1 \* var\(--rr-out,12px\)\)/.test(nar), nar);
  t('340px 以下: 並びは 居室・氏名・札・介護度／ふりがな・生年月日・体重。入院中の方の欠けは最後', ['rr-room{order:1', 'nm{order:2', 'rr-rc{order:3', 'rr-lv{order:4', 'kn{order:6', 'rr-bd{order:7', 'rr-kg{order:8', 'st2 .rr-rc{order:9'].every((x) => nar.includes(x)) && /::after\{content:""; order:5; flex:0 0 100%/.test(nar), nar);
  t('340px 以下: 項目を隠さず、字の大きさを変えない', !/display:none|font-size|visibility|content:"[^"]/.test(nar), nar);
  t('340px 以下の並べ替えと広げる指定は、341px 以上と紙に漏れていない', !/[;{ ]order:\d|--rr-out|\.rrow::after/.test(rest));
  const pad = (s) => /\.scr\{display:none; padding:(\d+)px;/.exec(s)[1], fsH = read('facesheet.html');
  t('広げる幅は、それぞれの画面の左右の余白と同じ', pad(read('resident-master.css')) === '12' && new RegExp('\\.rr-wrap\\{--rr-out:' + pad(fsH) + 'px\\}').test(fsH));
  t('No.・記録は紙に出さない（箱の札と同じ）', /@media print\{\.rrow \.rr-no,\.rrow \.rr-rc/.test(a));
}
console.log('■ 人数の欄とタブの列');
for (const [nm, html, src] of [['入居者マスタ', read('resident-master.html'), RM], ['フェイスシート', read('facesheet.html'), FS]]) {
  t(nm + ': 人数の欄（aria-live）に入れるのは「n名」だけ・行の意味の一言は読み上げない別の要素', /<div id="rosterKeys" class="rr-keys" hidden><\/div>/.test(html) && !/cntEl\.(innerHTML|appendChild)|_\(cntEl/.test(src) && /var el=\$\('rosterKeys'\)/.test(src));
}
t('フェイスシート: 検索・タブ・絞り込みの段は「標準」でも 980px の中央寄せ（左右14pxの余白つき）', /\.scr\{display:none; padding:14px; max-width:980px;/.test(read('facesheet.html')) && /--rr-side:max\(0px,calc\(\(100% - 952px\) \/ 2\)\)/.test(read('facesheet.html')));
{
  const V = read('resident-master-view.js'), F = read('facesheet-detail.js'), y = /@media screen\{\.hosp-y\{background:var\(--hosp-bg\) !important; color:var\(--hosp-tx\) !important; border-color:var\(--hosp-line\) !important\}\}/;
  t('詳細の画面の「入院中」の札（入居者マスタ2か所・フェイスシート1か所）も一覧と同じ黄色の変数を使う・画面だけ（紙の色は元の指定）',
    (V.match(/hosp-y[^>]*>🏥 入院中</g) || []).length === 2 && (V.match(/>🏥 入院中</g) || []).length === 2 && (F.match(/hosp-y[^>]*>🏥 入院中</g) || []).length === 1 && y.test(read('resident-master.css')) && y.test(read('facesheet.html')));
}
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
