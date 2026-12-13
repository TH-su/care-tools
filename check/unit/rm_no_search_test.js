/* 入居者マスタ：一覧の札に利用者Noを出し、検索欄で利用者Noでも探せるようにする（2026-12-07 本人指示）
   実行: node check/unit/rm_no_search_test.js
   守ること:
     1. 検索語が番号の形（122・No122・No.122・№122・全角数字）の時だけ番号を返す。ほかの語は ''（rmNoQuery_）
     2. 番号は完全一致で引く（12 で 112・120 を拾わない）。氏名・ふりがな・居室の部分一致は今のまま（renderRoster）
     3. 札の末尾に「No.番号」を出し、既存の札（居室・介護度・退去…）の並びは変えない（rcardHtml）
     4. 番号の札は画面だけ（@media print で隠す）
   ★氏名・居室・番号は全て架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readMaster, withStyle } = require('../master-page.cjs');

const ROOT = path.join(__dirname, '..', '..');
const RM = readMaster(path.join(ROOT, 'resident-master.html'));
const HTML = withStyle(fs.readFileSync(path.join(ROOT, 'resident-master.html'), 'utf8'))   /* 頭の CSS は resident-master.css へ移した（2026-12-13）。元の位置へ戻して読む */;
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
function cutF(src, name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つかりません: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}

const b = { String, parseInt, weightIdx: {}, fmtJDate: (s) => s,
  esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])) };
vm.createContext(b);
vm.runInContext([cutF(RM, 'rmNoQuery_'), cutF(RM, 'rcardHtml')].join('\n'), b);

console.log('1. 番号の形を読む');
[['122', '122'], ['no122', '122'], ['no.122', '122'], ['no 122', '122'], ['№122', '122'], ['１２２', '122'],
 ['ｎｏ．１２２', '122'], ['利用者no122', '122'], ['0122', '122']].forEach(([q, e]) => t(q + ' → ' + e, b.rmNoQuery_(q) === e, b.rmNoQuery_(q)));
['架空', 'かくう', '122号', '1-22', '', 'no'].forEach((q) => t('「' + q + '」は番号ではない', b.rmNoQuery_(q) === '', b.rmNoQuery_(q)));

console.log('2. 絞り込みは番号の完全一致を足すだけ');
const rr = cutF(RM, 'renderRoster');
t('qNo を検索語から作る', /var qNo=rmNoQuery_\(q\);/.test(rr));
t('氏名・ふりがな・居室の部分一致は今のまま・番号は完全一致', /hay\.indexOf\(q\)<0&&!\(qNo&&String\(r\.id\)===qNo\)/.test(rr));
/* 同じ判定を架空の名簿で回す */
const roster = [{ id: 12, name: '架空 一郎', kana: 'かくう いちろう', room: '201' }, { id: 112, name: '架空 二郎', kana: 'かくう じろう', room: '112' },
  { id: 120, name: '架空 三郎', kana: 'かくう さぶろう', room: '205' }, { id: 122, name: '架空 四郎', kana: 'かくう しろう', room: '210' }];
function hit(q0) {
  const q = q0.trim().toLowerCase(), qNo = b.rmNoQuery_(q);
  return roster.filter((r) => { const hay = (r.name + ' ' + r.kana + ' ' + r.room).toLowerCase(); return !(hay.indexOf(q) < 0 && !(qNo && String(r.id) === qNo)); }).map((r) => r.id);
}
t('「No.122」は No122 の方だけ', JSON.stringify(hit('No.122')) === '[122]', hit('No.122'));
t('「12」は No12 の方と居室 112 の方（番号は完全一致・居室は部分一致のまま）', JSON.stringify(hit('12')) === '[12,112]', hit('12'));
t('「かくう」は今までどおり全員', hit('かくう').length === 4);

console.log('3. 札');
const card = b.rcardHtml({ id: 122, name: '架空 四郎', kana: 'かくう しろう', room: '210', careLevel: '要介護2', active: false });
t('札の末尾に No.122', /<span class="tag no">No\.122<\/span><\/div><\/div>$/.test(card), card);
t('居室・介護度・退去の並びは今のまま', card.indexOf('tag room') < card.indexOf('tag care') && card.indexOf('tag care') < card.indexOf('tag out') && card.indexOf('tag out') < card.indexOf('tag no'));
t('番号の無い方は札を出さない', b.rcardHtml({ id: '', name: '架空' }).indexOf('tag no') < 0);
t('番号はエスケープを通す', b.rcardHtml({ id: '<b>', name: '架空' }).indexOf('No.&lt;b&gt;') >= 0);

console.log('4. 紙には出さない・検索欄の文言');
t('番号の札は @media print で隠す', /@media print\{\.tag\.no\{display:none !important\}\}/.test(HTML));
t('検索欄に「利用者No」と出す', HTML.indexOf('placeholder="氏名・ふりがな・居室・利用者Noで検索"') >= 0);

console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
if (fail) process.exit(1);
