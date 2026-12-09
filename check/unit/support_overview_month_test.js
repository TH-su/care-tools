/* 全支援 週間俯瞰：事業所の名前と並びを施設情報から読み、直近4週を週ごとに A3 横1枚で刷る（2026-12-09・仮置き）の試験。
 * 実物の HTML から関数を切り出して動かす（写経しない）。施設情報は偽物・架空の値だけ。
 * 確かめること:
 *   1. 区分の名前は施設情報の事業所の名前（施設・訪問）。夜勤は「夜勤」。施設情報が無い・読めない時は今までの呼び名
 *   2. 区分の並びは施設情報の事業所の並び（夜勤は施設のすぐ後ろ）。0枠の区分は出さない
 *   3. 4週の紙は、週ごとにその週に置かれた時刻のまま・古い週から並べ、今の表示（施設／外部）に合わせる。データの無い曜日を見分ける
 *   4. いつもの「印刷」は A3 縦のまま。4週の紙は印 data-so-print="month" の時だけ A3 横（名前のある頁）で、いつもの印刷は印を外して刷る
 *   5. ボタンと紙の置き場は全支援の盤面にだけあり、訪問・左右比較の盤面には無い */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ovView } = require('./ov-view.js');
const ROOT = process.env.SO_ROOT ? path.resolve(process.env.SO_ROOT) : path.resolve(__dirname, '..', '..');
let ok = 0, ng = 0;
function t(name, cond, extra) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }

function cut(src, head) {
  const at = src.indexOf(head);
  if (at < 0) return null;
  let i = src.indexOf('{', at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
  }
  return null;
}
const SO = fs.readFileSync(path.join(ROOT, 'support-overview.html'), 'utf8');
const parts = ['function soZoneName_(', 'function soZoneOrder_(', 'function soZoneLine_(', 'function soMonthModel_('].map((h) => cut(SO, h));
t('0 関数を切り出せる', parts.every(Boolean));
if (!parts.every(Boolean)) { console.log('ok ' + ok + ' / ng ' + ng); process.exit(1); }

function mk(fac) {
  const ctx = { window: { SUFacility: fac }, Object, Array, String, Set, Map };
  vm.createContext(ctx);
  vm.runInContext(parts.join('\n') + '\nthis.api={soZoneName_,soZoneOrder_,soZoneLine_,soMonthModel_};', ctx);
  return ctx.api;
}
const FAC = {
  ready: () => true,
  nameOf: (k) => ({ '施設': '架空ホームあおば', '訪問': '架空ヘルパーみどり' })[k] || '',
  officeName: (k) => ({ '施設': '架空ホームあおば', '訪問': '架空ヘルパーみどり' })[k] || '一般名',
  get: () => ({ offices: [{ kind: '施設' }, { kind: '訪問' }, { kind: '通所' }] })   // 施設情報の部品は決まった順にそろえて渡す（実物と同じ形）
};

// 1 名前
{
  const a = mk(FAC);
  t('1a 施設の区分は施設情報の名前', a.soZoneName_('facility') === '架空ホームあおば');
  t('1b 訪問の区分は施設情報の名前', a.soZoneName_('visit') === '架空ヘルパーみどり');
  t('1c 夜勤は夜勤', a.soZoneName_('night') === '夜勤');
  const b = mk(undefined);
  t('1d 施設情報が無い時は今までの呼び名', b.soZoneName_('facility') === '施設' && b.soZoneName_('visit') === '訪問');
  const c = mk({ ready: () => false, officeName: () => 'x', get: () => null });
  t('1e 施設情報がまだ読めていない時も今までの呼び名', c.soZoneName_('facility') === '施設');
  const e = mk({ ready: () => true, nameOf: () => '', officeName: (k) => (k === '訪問' ? '訪問介護' : '施設'), get: () => ({ offices: [] }) });
  t('1g 名前が空の時は一般名（訪問介護）にせず今までの呼び名', e.soZoneName_('visit') === '訪問' && e.soZoneName_('facility') === '施設');
  const d = mk({ ready: () => true, nameOf: () => { throw new Error('壊れた'); }, officeName: () => { throw new Error('壊れた'); }, get: () => { throw new Error('壊れた'); } });
  t('1f 施設情報が壊れていても例外を外に出さない', d.soZoneName_('visit') === '訪問' && JSON.stringify(d.soZoneOrder_()) === JSON.stringify(['facility', 'night', 'visit']));
}

// 2 並び
{
  const a = mk(FAC);
  t('2a 並びは施設情報の事業所の並び（夜勤は施設の後ろ）', JSON.stringify(a.soZoneOrder_()) === JSON.stringify(['facility', 'night', 'visit']), a.soZoneOrder_());
  const v = mk({ ready: () => true, nameOf: () => '', get: () => ({ offices: [{ kind: '訪問' }, { kind: '施設' }] }) });
  t('2a2 並びは offices の順に従う（部品が並びを渡す形になった時もそのまま効く）', JSON.stringify(v.soZoneOrder_()) === JSON.stringify(['visit', 'facility', 'night']));
  const byDow = [[{ zone: 'facility' }, { zone: 'visit' }], [{ zone: 'visit' }, { zone: 'night' }], [], [], [], [], [{ zone: 'facility' }]];
  const line = a.soZoneLine_(byDow, a.soZoneName_, a.soZoneOrder_());
  t('2b 1行は並びどおり「名前 n枠」', line === '架空ホームあおば 2枠・夜勤 1枠・架空ヘルパーみどり 2枠', line);
  const line0 = a.soZoneLine_([[{ zone: 'visit' }], [], [], [], [], [], []], a.soZoneName_, a.soZoneOrder_());
  t('2c 0枠の区分は出さない', line0 === '架空ヘルパーみどり 1枠', line0);
  const b = mk(undefined);
  t('2d 施設情報が無い時は 施設→夜勤→訪問', b.soZoneLine_(byDow, b.soZoneName_, b.soZoneOrder_()) === '施設 2枠・夜勤 1枠・訪問 2枠');
}

// 3 4週の紙のもと
{
  const a = mk(FAC);
  const agg = new Map();
  agg.set('k1', { dow: 0, name: '架空 一郎', code: '身体1', cls: 'phys', zone: 'visit', ext: false, occ: [{ w: 0, s: 540, e: 570 }, { w: 2, s: 545, e: 575 }] });
  agg.set('k2', { dow: 3, name: '架空 二郎', code: '生活2', cls: 'life', zone: 'facility', ext: false, occ: [{ w: 1, s: 600, e: 600 }] });
  agg.set('k3', { dow: 3, name: '架空 外部', code: '身体1', cls: 'phys', zone: 'visit', ext: true, occ: [{ w: 1, s: 700, e: 730 }] });
  const weeks = [0, 1, 2, 3, 4].map((w) => ['d' + w + '0', 'd' + w + '1', 'd' + w + '2', 'd' + w + '3', 'd' + w + '4', 'd' + w + '5', 'd' + w + '6']);
  const observed = [new Set([0, 1, 2, 3]), new Set([1]), new Set(), new Set([1]), new Set(), new Set(), new Set()];
  const raw = { agg, observed, weeks };
  const m = a.soMonthModel_(raw, 'fac', 4);
  t('3a 4週ぶん', m.length === 4, m.length);
  t('3b 古い週から（3週前→今週）', m.map((w) => w.wi).join(',') === '3,2,1,0');
  t('3c その週に置かれた時刻のまま描く', m[1].byDow[0].length === 1 && m[1].byDow[0][0].s === 545 && m[3].byDow[0][0].s === 540);
  t('3d 置かれていない週には出さない', m[0].byDow[0].length === 0);
  t('3e 終わりが始まりと同じ時は短い枠にする（描けない枠にしない）', m[2].byDow[3].length === 1 && m[2].byDow[3][0].e > m[2].byDow[3][0].s);
  t('3f 施設の表示に外部の方を混ぜない', m[2].byDow[3].every((c) => c.name !== '架空 外部'));
  const mx = a.soMonthModel_(raw, 'ext', 4);
  t('3g 外部の表示は外部の方だけ', mx[2].byDow[3].length === 1 && mx[2].byDow[3][0].name === '架空 外部' && mx[3].byDow[0].length === 0);
  t('3h データの無い曜日を見分ける', m[2].observed[1] === true && m[3].observed[1] === false && m[0].observed[0] === true);
  t('3i 週の日付は集計の時の週', m[0].days[0] === 'd30' && m[3].days[6] === 'd06');
  const short = a.soMonthModel_({ agg, observed, weeks: weeks.slice(0, 2) }, 'fac', 4);
  t('3j 集計した週が4週より少なければある分だけ', short.length === 2);
}

// 4・5 印刷の形（ブラウザが置く形で読む）
{
  const sup = ovView(ROOT, 'support'), vis = ovView(ROOT, 'visit'), cmp = ovView(ROOT, 'compare');
  t('4a いつもの紙は A3 縦のまま', /@page\s*\{\s*size:\s*A3 portrait;\s*margin:\s*8mm;\s*\}/.test(SO));
  t('4b 4週の紙は名前のある頁で A3 横', /@page soMonth\s*\{\s*size:\s*A3 landscape;/.test(SO));
  t('4c 名前のある頁は印 data-so-print="month" の時だけ', /:root\[data-so-print="month"\] body\s*\{\s*page:\s*soMonth;\s*\}/.test(SO) && !/(^|[;{\s])body\s*\{[^}]*page:\s*soMonth/.test(SO.replace(/:root\[data-so-print="month"\] body/g, '')));
  t('4d 紙の置き場はふだん出さない', /\.so-month\s*\{\s*display:\s*none;\s*\}/.test(SO));
  const iRm = SO.indexOf("$('btnPrint').addEventListener('click', function () { document.documentElement.removeAttribute('data-so-print'); });");
  const iPn = SO.indexOf("$('btnPrint').addEventListener('click', printNow);");
  t('4e いつもの印刷は印を外してから刷る（印刷のボタンで先に外す）', iRm > 0 && iPn > iRm);
  t('4f 刷り終えたら印を外す', /addEventListener\('afterprint',\s*function \(\) \{ document\.documentElement\.removeAttribute\('data-so-print'\); \}\)/.test(SO));
  const pm = cut(SO, 'function printMonth_(');
  t('4g 集計していない時は刷らずに知らせる', !!pm && /if \(!RAW \|\| !MASKS\) \{ toast\(/.test(pm));
  t('4g2 集計中・最新の集計に失敗した後・盤面が空の時・今日でない集計では刷らない', !!pm && /if \(busy\) \{ toast\(/.test(pm) && /if \(lastFetchFailed \|\| soMonthStale_\(\) \|\| \$\('boardEmpty'\)\.classList\.contains\('on'\)\) \{ toast\(/.test(pm)
    && SO.indexOf('RAW.day = todayKey();') > 0 && /RAW\.day !== todayKey\(\)/.test(cut(SO, 'function soMonthStale_(') || ''));
  t('4g4 印刷の見た目を一度見た後の false だけで外す・時間の保険は重ねない', !!pm && /if \(e\.matches\) \{ seen = true; return; \} if \(!seen\) return;/.test(pm) && pm.indexOf('clearTimeout(soMonthTimer_);') >= 0);
  t('4g5 左右比較の部品の版を上げた（中身を変えたため）', (SO.match(/overview-compare\.js\?v=2026-12-09/g) || []).length === 2);
  t('4g3 afterprint が来ない端末の保険（印刷の見た目を抜けた時・時間・ページを離れる時）', !!pm && pm.indexOf("matchMedia('print')") >= 0 && /setTimeout\(soMonthClear_, \d+\)/.test(pm) && SO.indexOf("window.addEventListener('pagehide', soMonthClear_);") >= 0);
  t('4i いつもの紙の表題は変えない（事業所ごとの枠の数を足さない）', SO.indexOf("$('printTitleTx').textContent = '全支援 週間俯瞰（' + viewLabel + '・月〜日・複数週の標準パターン）';") >= 0 && (SO.match(/\$\('printTitleTx'\)\.textContent =/g) || []).length === 1);
  t('4h 施設情報を待ってから刷る（facGate）', !!pm && pm.indexOf('SUPrint.facGate(go') >= 0);
  t('5a 全支援の盤面にボタンと置き場がある', sup.indexOf('id="btnPrintMonth"') >= 0 && sup.indexOf('id="soMonth"') >= 0);
  t('5b 訪問の盤面には無い', vis.indexOf('id="btnPrintMonth"') < 0 && vis.indexOf('id="soMonth"') < 0);
  t('5c 左右比較の盤面には無い', cmp.indexOf('id="btnPrintMonth"') < 0 && cmp.indexOf('id="soMonth"') < 0);
  const OC = fs.readFileSync(path.join(ROOT, 'overview-compare.js'), 'utf8');
  t('5c2 左右比較の枠の中の全支援の盤面では「4週を1枚」も閉じる', /getElementById\('btnPrintMonth'\); if \(pm\) pm\.style\.display = 'none';/.test(OC));
  const ib = cut(SO, 'function soMonthBuild_(');
  t('5d 紙は文字として入れる（innerHTML を使わない）', !!ib && ib.indexOf('innerHTML') < 0);
  t('5e 紙は通信しない・端末に残さない', !!ib && !/gasCall|fetch\(|localStorage|sessionStorage/.test(ib));
}

console.log('ok ' + ok + ' / ng ' + ng);
process.exit(ng ? 1 : 0);
