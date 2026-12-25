/* 消耗品管理（supplies.html）の明細の適格請求書の欄と振込先（2026-12-08 本人指示）。架空データだけ。
   実行: node check/unit/supplies_invoice_test.js
   守りたいこと:
     1. 税率ごとの合計（税込）と消費税額は、1枚の紙・税率ごとに1回だけ切り捨てる（行ごとに丸めない）。税率の分からない行は 10% に混ぜない
     2. 登録番号（施設情報の invoiceNo）が無い施設では、内訳も ※ も出さない（紙は今のまま）。有る施設だけ出し、8% の品目に ※ を付ける
     3. 振込先（施設情報の bankTransfer）は有る時だけ「お振込先」を1行出す。無ければ出さない。文字は textContent で入れる
     4. 1枚続きと入居者ごとの両方の紙に入る（入居者ごとの時は1枚続きの欄を隠す） */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'supplies-calc.js'));
const src = fs.readFileSync(path.join(ROOT, 'supplies.html'), 'utf8');
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
function cut(name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つからない: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}

console.log('— 1. 税率ごとの合計と消費税額 —');
{
  const rows = [{ amount: 1100, taxRate: 10 }, { amount: 555, taxRate: 10 }, { amount: 433, taxRate: 8 }, { amount: 433, taxRate: 8 }, { amount: 433, taxRate: 8 }];
  const s = C.taxSummary(rows);
  t('税率の高い順に並ぶ', s.length === 2 && s[0].rate === 10 && s[1].rate === 8, s);
  t('10% は合計 1655・消費税 150（1655×10÷110 を1回だけ切り捨て）', s[0].total === 1655 && s[0].tax === 150, s[0]);
  t('8% は合計 1299・消費税 96（行ごとに丸めると 32×3=96 とは限らない式を1回だけ）', s[1].total === 1299 && s[1].tax === Math.floor(1299 * 8 / 108), s[1]);
  const per = [{ amount: 105, taxRate: 10 }, { amount: 105, taxRate: 10 }];
  t('行ごとに丸めない（105+105=210 → 19。行ごとなら 9+9=18）', C.taxSummary(per)[0].tax === 19, C.taxSummary(per));
  const u = C.taxSummary([{ amount: 500, taxRate: null }, { amount: 300 }, { amount: 1100, taxRate: 10 }]);
  t('税率の分からない行は 10% に混ぜず、最後に rate:null でまとめる', u.length === 2 && u[0].rate === 10 && u[0].total === 1100 && u[1].rate === null && u[1].total === 800 && u[1].tax === null, u);
  t('金額の無い行は足さない・空や壊れた入力は空の一覧', C.taxSummary([{ amount: null, taxRate: 10 }]).length === 0 && C.taxSummary(null).length === 0 && C.taxSummary('x').length === 0);
  t('明細の行（billRows）は品目の税率を持つ（内訳の材料）', /taxRate: \(it && isNum\(it\.taxRate\)\) \? it\.taxRate : null/.test(fs.readFileSync(path.join(ROOT, 'supplies-calc.js'), 'utf8')));
}

/* 画面の関数を取り出して、施設情報の有無で動かす */
function box(fac) {
  const mk = (tag) => ({ tag, children: [], hidden: false, textContent: '', cls: '', appendChild(c) { this.children.push(c); } });
  const els = {};
  const ctx = {
    window: { SUFacility: fac }, SUFacility: fac,
    txt: (v) => (v == null ? '' : String(v)),
    yen: (v) => Number(v).toLocaleString('ja-JP') + '円',
    SPL: () => C,
    clearNode: (n) => { if (n) n.children = []; },
    h: (tag, o) => { const e = mk(tag); if (o && o.text != null) e.textContent = String(o.text); if (o && o.cls) e.cls = o.cls; return e; },
    $: (id) => (els[id] = els[id] || mk('div')),
    els
  };
  vm.createContext(ctx);
  vm.runInContext(['billInvoiceOn', 'billReducedMark', 'billTaxBox', 'billBankText', 'billBankBox'].map(cut).join('\n'), ctx);
  return ctx;
}
const textOf = (e) => (e.textContent || '') + e.children.map(textOf).join('');
const ROWS = [{ amount: 3000, taxRate: 10 }, { amount: 1299, taxRate: 8 }];
const BANK = { bankName: '架空銀行', branchName: '見本支店', accountType: '普通', accountNo: '0000001', holder: 'カ）カクウ' };

console.log('— 2. 登録番号の無い施設では出さない・有る施設だけ出す —');
{
  const none = box({ invoiceNo: () => '', bankTransfer: () => null });
  const b0 = none.billTaxBox(ROWS);
  t('登録番号が無い時は内訳を出さない（隠す）', b0.hidden === true && b0.children.length === 0);
  t('登録番号が無い時は ※ を付けない', none.billReducedMark({ taxRate: 8 }) === false);
  const nofac = box(undefined);
  t('施設情報の部品が無い時も出さない（例外を出さない）', nofac.billTaxBox(ROWS).hidden === true && nofac.billBankText() === '');
  const on = box({ invoiceNo: () => 'T0000000000001', bankTransfer: () => null });
  const b1 = on.billTaxBox(ROWS);
  const tx = textOf(b1);
  t('有る時は 10% と 8%（軽減税率）の合計と消費税を出す', !b1.hidden && /10%対象3,000円（うち消費税 272円）/.test(tx) && /8%対象（軽減税率）1,299円（うち消費税 96円）/.test(tx), tx);
  t('金額は税込であることと ※ の意味を書く', /金額は税込です。※は軽減税率（8%）の対象品目です。/.test(tx), tx);
  t('8% の品目にだけ ※ を付ける', on.billReducedMark({ taxRate: 8 }) === true && on.billReducedMark({ taxRate: 10 }) === false && on.billReducedMark(null) === false);
  const only10 = textOf(on.billTaxBox([{ amount: 1100, taxRate: 10 }]));
  t('8% が無ければ ※ の説明を出さない', !/※/.test(only10) && /10%対象1,100円（うち消費税 100円）/.test(only10), only10);
  const unk = textOf(on.billTaxBox([{ amount: 500, taxRate: null }]));
  t('税率の入っていない品目は別の行で出す（10% と書かない）', /税率の入っていない品目500円/.test(unk) && !/10%/.test(unk), unk);
  const el = on.$('billTaxFlat'); on.billTaxBox(ROWS, el); on.billTaxBox([], el);
  t('同じ欄を描き直すと前の中身を消す・行が無ければ隠す', el.hidden === true && el.children.length === 0);
}

console.log('— 3. 振込先 —');
{
  const on = box({ invoiceNo: () => '', bankTransfer: () => BANK });
  const bk = on.billBankBox();
  t('有る時は「お振込先」を1行で出す（登録番号が無くても出す）', !bk.hidden && bk.textContent === 'お振込先：架空銀行　見本支店　普通　0000001　口座名義：カ）カクウ', bk.textContent);
  const off = box({ invoiceNo: () => 'T0000000000001', bankTransfer: () => null });
  const bk2 = off.billBankBox(off.$('billBankFlat'));
  t('無い時は出さない', bk2.hidden === true && bk2.textContent === '');
}

console.log('— 4. 紙への置き方 —');
{
  t('1枚続きの紙は表のすぐ下に内訳と振込先の欄を持ち、初めは隠す', /<\/table>\s*<div class="btax" id="billTaxFlat" hidden><\/div>\s*<div class="bbank" id="billBankFlat" hidden><\/div>/.test(src));
  t('1枚続きを描く時に内訳と振込先を描く', /billTaxBox\(rows, \$\('billTaxFlat'\)\);\s*billBankBox\(\$\('billBankFlat'\)\);/.test(cut('renderBill')));
  t('入居者ごとの紙はその人の行だけで内訳を作り、各人の紙に入れる', /var tx = billTaxBox\(list\);\s*if \(!tx\.hidden\) sec\.appendChild\(tx\);\s*var bk = billBankBox\(\);\s*if \(!bk\.hidden\) sec\.appendChild\(bk\);/.test(cut('renderBillByResident')));
  t('入居者ごとの時は1枚続きの欄を隠す', /if \(!on\) \{ \$\('billTaxFlat'\)\.hidden = true; \$\('billBankFlat'\)\.hidden = true; \}/.test(cut('setBillFlat')));
  t('品目名の ※ は登録番号のある施設の 8% だけ（billReducedMark）', /billReducedMark\(r\) \? ' ※' : ''/.test(cut('billItemTd')));
  const ready = (src.match(/SUFacility\.onReady\(function \(\) \{[\s\S]*?\n  \}\);/) || [''])[0];
  t('施設情報が後から届いたら、1枚続きの紙も読み込んだ明細を描き直す（内訳・※・振込先が欠けた紙を刷らない・反証レビュー）', /if \(ST\.billMoves\) renderBill\(\);\s*else if \(ST\.billPage !== 'byResident'\) renderIssuer\('billIssuer'\);/.test(ready), ready.slice(0, 80));
  t('印刷で内訳と振込先の欄をページの境目で割らない', /@media print\{\n  \.hdr,\.bnav,#toast,dialog\{display:none !important\}\n  #billSheet \.btax,#billSheet \.bbank\{break-inside:avoid;page-break-inside:avoid\}/.test(src));
  t('innerHTML を使わない（文字は textContent）', !/innerHTML/.test(['billTaxBox', 'billBankBox', 'billBankText'].map(cut).join('\n')));
}

console.log('\n' + pass + ' 件通過 / ' + fail + ' 件失敗');
if (fail) process.exit(1);
