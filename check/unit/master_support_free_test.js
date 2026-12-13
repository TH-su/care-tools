/* master_support_free_test.js — 入居者マスタの「支援経過（自由記載）」と、全項目を印刷の紙の薬剤情報の脚注（2026-12-08 本人指示）
 *
 * 固定する約束:
 *   1 保存: 項目 supportFree を保存のホワイトリスト（ALLOWED_KEYS）に入れる（入れないと保存の最後で落ちる）
 *   2 編集画面: 支援経過の直後に、日付も型も無い1つの空欄（textarea data-k="supportFree"）を置く。
 *     書いたまま残す（先頭の字下げは消さない・末尾の空白と改行だけ外す）
 *   3 詳細画面（全項目を印刷）: 支援経過の直後・医療支援経過の前に「支援経過（自由記載）」の欄を置き、文はエスケープして出す
 *   4 印刷の選択: 「印刷しない欄」の表（PRINT_SECS）に supportFree を足し、見出しの文字を詳細画面の欄と同じにする。
 *     フェイスシートの PRINT_SECS とは逐語同一
 *   5 薬剤情報の脚注: 画面は「＊＝薬剤師が未確認の効能」のまま、紙では出さず「＊ 最新情報はお薬手帳等を確認してください」を出す
 * 実物の画面のソースから切り出して確かめる。値はすべて架空。
 */
'use strict';
const fs = require('fs');
const { readFacesheet } = require('../facesheet-page.cjs');
const path = require('path');
const vm = require('vm');
const { readMaster, withStyle } = require('../master-page.cjs');

const ROOT = path.join(__dirname, '..', '..');
const SRC = readMaster(process.env.MASTER_HTML || path.join(ROOT, 'resident-master.html'));
const FS = readFacesheet(path.join(ROOT, 'facesheet.html'));

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(String(info).slice(0, 400)) : '')); }
}
function grabFn(src, name) {
  const start = src.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('関数が見つかりません: ' + name);
  let depth = 0, seen = false, q = null;
  for (let i = start; i < src.length; i++) {
    const c = src[i], p = src[i - 1];
    if (q) { if (c === q && p !== '\\') q = null; continue; }
    if (c === "'" || c === '"') { q = c; continue; }
    if (c === '{') { depth++; seen = true; }
    else if (c === '}') { depth--; if (seen && depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('関数の終わりが見つかりません: ' + name);
}
function grabLine(src, re) { const m = re.exec(src); if (!m) throw new Error('見つかりません: ' + re); return m[0]; }

say('— 1. 保存 —');
const allowed = grabLine(SRC, /\nvar ALLOWED_KEYS=\[[\s\S]*?\];/);
t('ALLOWED_KEYS に supportFree がある', /'supportFree'/.test(allowed));

say('\n— 2. 編集画面 —');
const edit = grabFn(SRC, 'openEdit');
const iSupAdd = edit.indexOf('id="supportAdd"');
const iFreeTa = edit.indexOf('data-k="supportFree"');
const iMedLog = edit.indexOf('医療支援経過（訪問診療）');
t('支援経過の直後・医療支援経過の前に自由記載の空欄（textarea）を置く', iSupAdd > 0 && iFreeTa > iSupAdd && iFreeTa < iMedLog, [iSupAdd, iFreeTa, iMedLog]);
t('入力欄は textarea で、見出しは「支援経過（自由記載）」', /<h3>支援経過（自由記載）<\/h3>/.test(edit) && /<textarea data-k="supportFree"/.test(edit));
t('既存の値はエスケープして入れる', /esc\(r\.supportFree==null\?'':r\.supportFree\)/.test(edit));
/* collectForm の自由記載の1行を切り出して動かす */
const cfLine = grabLine(SRC, /if\(k==='supportFree'\)\{[^\n]*\}/);
const box = { String };
vm.createContext(box);
vm.runInContext(grabLine(SRC, /var SFREE_MAX=\d+;/), box);
const run = (v) => { box.v = v; box.rec = {}; vm.runInContext('(function(k){' + cfLine.replace(/return\}$/, '}') + '})("supportFree")', box); return box.rec.supportFree; };
t('先頭の字下げと途中の空行は残す', run('　一行目\n  二行目\n\n三行目') === '　一行目\n  二行目\n\n三行目', run('　一行目\n  二行目\n\n三行目'));
t('末尾の空白・改行だけ外す', run('文\n\n  \n') === '文', run('文\n\n  \n'));
t('空は空のまま', run('') === '');
t('上限（SFREE_MAX＝5000字）を超える分は送らない', run('あ'.repeat(5010)).length === 5000);
t('入力欄の頭に改行を1つ置く（開き直しで1行目の空行が詰まらない）', /maxlength="'\+SFREE_MAX\+'">\\n'\+esc\(r\.supportFree/.test(edit));

say('\n— 3. 詳細画面（全項目を印刷）—');
const view = grabFn(SRC, 'renderView');
const iSup = view.indexOf('<div class="sec-lbl">支援経過</div>');
const iFree = view.indexOf('<div class="sec-lbl">支援経過（自由記載）</div>');
const iMed = view.indexOf('<div class="sec-lbl">医療支援経過</div>');
t('支援経過の直後・医療支援経過の前に欄を置く', iSup > 0 && iFree > iSup && iFree < iMed, [iSup, iFree, iMed]);
t('文はエスケープし、改行のまま出す（.fulltext）', /<div class="fulltext">'\+esc\(r\.supportFree\|\|'　'\)\+'<\/div>/.test(view));

say('\n— 4. 印刷の選択 —');
const psM = grabLine(SRC, /\nvar PRINT_SECS=\[[\s\S]*?\];/);
const psF = grabLine(FS, /\nvar PRINT_SECS=\[[\s\S]*?\];/);
t('PRINT_SECS に支援経過（自由記載）がある（支援経過の直後）', psM.indexOf("['support','支援経過'],['supportFree','支援経過（自由記載）'],['medSupport','医療支援経過']") > 0, psM);
t('フェイスシートの PRINT_SECS と逐語同一', psM === psF);
/* applyPrintHide は見出しの文字で欄を引く。見出しが表と同じなら伏せられる */
const lab = /\['supportFree','([^']+)'\]/.exec(psM);
t('表の見出しと詳細画面の欄の見出しが同じ文字', lab && view.indexOf('<div class="sec-lbl">' + lab[1] + '</div>') > 0);
t('編集画面の「印刷しない欄」は PRINT_SECS から作る（新しい欄も選べる）', /PRINT_SECS\.map\(function\(p\)\{[\s\S]{0,600}data-psec=/.test(edit));

say('\n— 5. 薬剤情報の脚注 —');
t('画面の凡例は変えない', /var MEDS_MARK_NOTE='＊＝薬剤師が未確認の効能';/.test(SRC));
t('紙の文は指示どおり', /var MEDS_MARK_PRINT_NOTE='＊ 最新情報はお薬手帳等を確認してください';/.test(SRC));
const cell = grabFn(SRC, 'medsRegularCell');
t('脚注に画面の文と紙の文を両方置く（＊がある時だけ）', /mark\?\('<div class="meds2-ft"><span class="meds2-ft-scr">'\+esc\(MEDS_MARK_NOTE\)\+'<\/span><span class="meds2-ft-prt">'\+esc\(MEDS_MARK_PRINT_NOTE\)\+'<\/span><\/div>'\):''/.test(cell));
const html = withStyle(fs.readFileSync(path.join(ROOT, 'resident-master.html'), 'utf8'))   /* 頭の CSS は resident-master.css へ移した（2026-12-13）。元の位置へ戻して読む */;
t('画面では紙の文を隠す', /\n\.meds2-ft-prt\{display:none\}/.test(html));
const pm = /@media print\{\n  \.mlink[\s\S]*?\n\}/.exec(html);
t('紙では画面の凡例を消し、紙の文を出す', !!pm && /\.meds2-ft-scr\{display:none !important\}/.test(pm[0]) && /\.meds2-ft-prt\{display:inline !important\}/.test(pm[0]), pm && pm[0]);
t('病歴・薬一覧の紙の凡例は変えない（MEDS_MARK_NOTE のまま）', /anyMark\?MEDS_MARK_NOTE:''/.test(SRC));

say('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
