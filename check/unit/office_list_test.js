/* 給与明細一覧・賞与明細一覧（payroll-list.js）と勤怠一覧・シフト表（kintai-list.js）の試験（2026-11-28 本人指示）
   実行: node check/unit/office_list_test.js
   守りたいこと:
     1. 純関数: 前月比の文字・納付の期限（翌月10日）・住民税と所得税の合計・絞り込み・ページ・勤怠一覧の数字（法定内＝所定内＋所定超の法定内）・シフトの升
     2. 部品が無くても今の画面のまま（payroll.js・kintai.js は部品があるか確かめてから使う）
     3. 端末に残さない（localStorage・sessionStorage を使わない）・console を使わない・innerHTML を使わない（画面の HTML は payroll.js・kintai.js が入れる）
     4. 画面の読み込み（.gitignore の公開・?v=・payroll-list.js は payroll.js より前・kintai-list.js は kintai.js より前） */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }
function load(f) { const w = {}; vm.runInNewContext(read(f), { window: w, document: { addEventListener() {} }, Blob: function () {}, URL: {}, setTimeout }); return w; }
const PL = load('payroll-list.js').PayrollList, KL = load('kintai-list.js').KintaiList;

console.log('\n— 1. 給与明細一覧の純関数 —');
t('前月比: 0 は ±0・増は +・減は -・前月なしは空', PL.diffText(0) === '±0' && PL.diffText(3571) === '+3,571' && PL.diffText(-39430) === '-39,430' && PL.diffText(null) === '');
t('納付の期限: 支給日の翌月10日（12月は翌年1月）', PL.dueDate('2026-11-27') === '2026-12-10' && PL.dueDate('2026-12-25') === '2027-01-10' && PL.dueDate('x') === null);
const ts = PL.taxSums([{ gross: 300000, lines: [{ sec: 'deduct', code: 'income_tax', amount: 5000 }, { sec: 'deduct', code: 'tax_adjust', amount: -1000 }, { sec: 'deduct', code: 'resident_tax', amount: 9000 }, { sec: 'pay', code: 'resident_tax', amount: 1 }] }, { gross: 100000, lines: [] }]);
const tc = PL.taxSums([{ staff_id: 'a', gross: 1, lines: [{ sec: 'deduct', code: 'resident_tax', amount: 9000 }] }, { staff_id: 'b', gross: 1, lines: [{ sec: 'deduct', code: 'resident_tax', amount: 3000 }] }, { staff_id: 'c', gross: 1, lines: [{ sec: 'deduct', code: 'resident_tax', amount: 1000 }] }, { staff_id: 'd', gross: 1, lines: [] }], (sid) => ({ a: { name: '見本市', code: '999999' }, b: { name: '見本市', code: '999999' } })[sid] || null);
t('住民税の市町村ごとの内訳: 同じ納め先は1行に足す・未設定は鍵 ""・住民税の無い人は数えない（統合 0143）', tc.byCity['見本市\u0000999999'].n === 2 && tc.byCity['見本市\u0000999999'].amount === 12000 && tc.byCity[''].n === 1 && tc.byCity[''].amount === 1000 && Object.keys(tc.byCity).length === 2, tc.byCity);
t('住民税・所得税の合計（精算を足す・支給の行は数えない）・人数', ts.resident === 9000 && ts.residentN === 1 && ts.income === 4000 && ts.incomeN === 1 && ts.gross === 400000 && ts.n === 2, ts);
const rows = [{ name: '見本 一郎', code: 'A001', pt: 'monthly', of: 'f', warn: 0 }, { name: '見本 二子', code: 'A002', pt: 'hourly', of: 'v', warn: 2 }];
t('絞り込み: 氏名の一部（空白を無視）・従業員番号・給与形態・事業所・警告', PL.filterRows(rows, { q: '本一' }).length === 1 && PL.filterRows(rows, { q: 'a002' })[0].code === 'A002' && PL.filterRows(rows, { pt: 'hourly' }).length === 1 && PL.filterRows(rows, { of: 'f' }).length === 1 && PL.filterRows(rows, { warnOnly: true }).length === 1 && PL.filterRows(rows, {}).length === 2);
t('ページ: 34件を50件で 1 - 34 / 34・120件を50件の3ページ目は 101 - 120・全件・0件', PL.pageOf(34, 50, 0).label === '1 - 34 / 34' && PL.pageOf(120, 50, 2).label === '101 - 120 / 120' && PL.pageOf(120, 50, 9).page === 2 && PL.pageOf(120, 0, 0).label === '1 - 120 / 120' && PL.pageOf(0, 50, 0).label === '0 - 0 / 0');

console.log('\n— 1d. 所得税徴収高計算書（納付書の欄・休日をずらした納期限・2026-11-29） —');
{
  const FSL = require(path.join(ROOT, 'payroll-freee-slips.js')), KHO = require(path.join(ROOT, 'kintai-holiday.js'));
  const nat = PL.holidayFn(KHO);
  t('期限のずらし: 2027-01-10（日）→ 01-11（成人の日）→ 01-12', PL.shiftDue('2027-01-10', nat) === '2027-01-12' && nat('2027-01-11') === true && nat('2027-01-12') === false);
  t('期限のずらし: 12/29〜12/31・1/1〜1/3 は年末年始で次の日へ（2026-12-29 → 2027-01-04）', PL.shiftDue('2026-12-29', nat) === '2027-01-04' && PL.shiftDue('2026-12-31', nat) === '2027-01-04' && PL.shiftDue('2027-01-03', nat) === '2027-01-04', [PL.shiftDue('2026-12-29', nat)]);
  t('期限のずらし: 土曜（2026-11-07）→ 月曜 11-09・土曜の次の月曜が祝日（2026-10-10 → スポーツの日 10-12 の次の 10-13）・平日（2026-12-10 木）はそのまま', PL.shiftDue('2026-11-07', nat) === '2026-11-09' && PL.shiftDue('2026-10-10', nat) === '2026-10-13' && PL.shiftDue('2026-12-10', nat) === '2026-12-10');
  t('期限のずらし: 祝日の暦が無い時も土日と年末年始はずらす（2027-01-10 → 01-11）・形の違う日付は null', PL.shiftDue('2027-01-10', null) === '2027-01-11' && PL.shiftDue('2027-01-02', null) === '2027-01-04' && PL.shiftDue('x', nat) === null && PL.holidayFn(null) === null);
  t('期限のずらし: 祝日の続き（2026-05-03〜05-06 の連休 → 05-07）', PL.shiftDue('2026-05-03', nat) === '2026-05-07');
  t('納期の特例: 1〜6月の支払分は7月10日・7〜12月は翌年1月20日', PL.specialDue('2026-06-30') === '2026-07-10' && PL.specialDue('2026-07-01') === '2027-01-20' && PL.specialDue('2026-12-25') === '2027-01-20' && PL.specialDue('') === null);
  /* 架空の明細（payroll-calc.js の item の形）: 通勤手当 10000 のうち非課税 10000・非課税の調整 3000 */
  const it = (sid, gross, taxable, lines) => ({ staff_id: sid, gross, taxable, lines });
  const L = (code, amount) => ({ sec: 'deduct', code, amount });
  const list = [
    it('s-1', 263000, 250000, [{ sec: 'pay', code: 'base', amount: 250000 }, { sec: 'pay', code: 'commute', amount: 10000 }, { sec: 'pay', code: 'adj_nontax:0', amount: 3000 }, L('income_tax', 5000), L('tax_adjust', 3000), L('resident_tax', 9000)]),
    it('s-2', 120000, 120000, [L('income_tax', 1000), L('tax_adjust', -5000)]),
    it('s-3', 8000, 0, [{ sec: 'pay', code: 'commute', amount: 8000 }]),
    it('s-4', 0, 0, [])];
  const sal = PL.salaryTax(list, FSL.itemToYtd);
  t('俸給の支給額: 課税の支給の合計（非課税の通勤手当・非課税の調整を除く 250000＋120000）', sal.pay === 370000, sal);
  t('俸給の人員: 課税の支給が0より大きい人だけ（非課税の通勤手当だけの人・0円の人は数えない）', sal.n === 2, sal);
  t('俸給の税額: 所得税（income_tax）の行だけ（精算は入れない）', sal.tax === 6000, sal);
  t('年末調整: 人ごとの正負で分ける（不足 3000・超過 5000。合計の符号で相殺しない）', sal.short === 3000 && sal.shortN === 1 && sal.over === 5000 && sal.overN === 1, sal);
  const sal2 = PL.salaryTax([it('s-1', 263000, undefined, [L('income_tax', 5000)]), it('s-2', 120000, 120000, [])], FSL.itemToYtd);
  t('課税の支給を持たない明細は総支給で代えず unknown に数える（支給額に入れない）', sal2.unknown === 1 && sal2.pay === 120000 && sal2.tax === 5000, sal2);
  t('itemToYtd が無い時は全員 unknown（総支給で代えない）', PL.salaryTax(list, null).unknown === 4 && PL.salaryTax(list, null).pay === 0);
  /* 賞与: 同じ暦月・確定（confirmed・exported）の回だけ */
  const bi = (sid, gross, taxable, tax) => ({ staff_id: sid, gross, taxable, tax, ins: {} });
  const runs = [
    { status: 'confirmed', pay_date: '2026-12-01', items: [bi('s-1', 300000, 300000, 12000), bi('s-2', 0, 0, 0)] },
    { status: 'exported', pay_date: '2026-12-31', items: [bi('s-1', 50000, 50000, 2000), bi('s-3', 100000, 100000, 4000)] },
    { status: 'draft', pay_date: '2026-12-20', items: [bi('s-9', 999999, 999999, 99999)] },
    { status: 'confirmed', pay_date: '2027-01-01', items: [bi('s-8', 1, 1, 1)] },
    { status: 'confirmed', pay_date: '2026-11-30', items: [bi('s-7', 1, 1, 1)] }];
  const bsum = PL.bonusSums(runs, '2026-12-25', FSL.bonusToYtd);
  t('賞与: 給与の支払日と同じ暦月の確定した回だけ（月末 12-31 は入れ・翌年 1-01 と前月 11-30・下書きは数えない）', bsum.runs === 2 && bsum.pay === 450000 && bsum.tax === 18000 && bsum.date === '2026-12-31', bsum);
  t('賞与の人員: 総支給0の人は数えず、回をまたいで同じ人は1人', bsum.n === 2, bsum);
  t('賞与: 年をまたいだ支払日（給与 2027-01-15）では 2027-01-01 の回だけ', PL.bonusSums(runs, '2027-01-15', FSL.bonusToYtd).runs === 1 && PL.bonusSums(runs, '2027-01-15', FSL.bonusToYtd).pay === 1);
  t('賞与: 支払日・数え方の関数が無い時は 0', PL.bonusSums(runs, 'x', FSL.bonusToYtd).runs === 0 && PL.bonusSums(runs, '2026-12-25', null).runs === 0);
  t('本税＝給与の税額＋賞与の税額＋不足−超過', PL.honzei({ tax: 6000, short: 3000, over: 5000 }, 18000).total === 22000 && PL.honzei({ tax: 6000, short: 3000, over: 5000 }, 18000).carry === 0);
  { const z = PL.honzei({ tax: 1000, short: 0, over: 5000 }, 0);
    t('超過額はその月に徴収した税額まで還付: 俸給の税額 1,000・超過 5,000 → 超過税額の欄 1,000・本税 0・残り 4,000（縦に足して合う）', z.over === 1000 && z.total === 0 && z.carry === 4000 && 1000 + 0 - z.over === z.total, z); }
  { const z = PL.honzei({ tax: 1000, short: 500, over: 5000 }, 2000);
    t('還付の限度は給与の税額＋賞与の税額＋不足税額（3,500）・限度に届かない時は全額（超過 2,000 → 欄 2,000・本税 1,500）', z.over === 3500 && z.total === 0 && z.carry === 1500 && PL.honzei({ tax: 1000, short: 500, over: 2000 }, 2000).over === 2000 && PL.honzei({ tax: 1000, short: 500, over: 2000 }, 2000).total === 1500 && PL.honzei({ tax: 1000, short: 500, over: 2000 }, 2000).carry === 0, z); }
  t('本税が負の時は 0・引き切れない超過額を carry に', PL.honzei({ tax: 1000, short: 0, over: 5000 }, 0).total === 0 && PL.honzei({ tax: 1000, short: 0, over: 5000 }, 0).carry === 4000);
  /* カードの描画（架空の明細・祝日の暦あり） */
  const w2 = { KintaiHoliday: KHO }; vm.runInNewContext(read('payroll-list.js'), { window: w2, document: { addEventListener() {} }, setTimeout });
  const P2 = w2.PayrollList; let asked = [];
  const ctx = (tb, pay, lst) => ({ ym: '2026-12', frozen: true, canExport: true, list: lst || list, profOf: () => null, payDate: () => pay || '2026-12-25',
    slipOf: (x) => ({ data: FSL.itemToYtd(x), settle: FSL.fromItem(x).settle }), taxBonus: () => tb, wantTax: (n) => asked.push(n) });
  const h1 = P2.afterHtml(ctx({ state: 'ok', sums: bsum }));
  const card = h1.slice(h1.indexOf('data-plo="tax"'));
  t('カード: 俸給・賞与・不足・超過・本税の行と値（本税 6000＋18000＋3000−5000＝22,000）', /俸給、給料等<\/th><td>2026年12月25日<\/td><td class="num">2 人<\/td><td class="num">370,000 円<\/td><td class="num">6,000 円/.test(card) && /賞与<\/th><td>2026年12月31日<\/td><td class="num">2 人<\/td><td class="num">450,000 円<\/td><td class="num">18,000 円/.test(card) && /年末調整による不足税額<\/th><td colspan="3"><\/td><td class="num">3,000 円/.test(card) && /年末調整による超過税額<\/th><td colspan="3"><\/td><td class="num">5,000 円/.test(card) && /本税（納める額）<\/th><td colspan="3"><\/td><td class="num"><b>22,000 円<\/b>/.test(card), card.slice(0, 1500));
  t('カード: 12月25日支払の期限は 1/10（日）→ 1/11（成人の日）→ 1月12日・特例は翌年1月20日・住民税の札も同じ日', /<span class="pl-due">1月12日まで<\/span>/.test(card) && /期限は翌年1月20日です/.test(card) && /data-plo="res"[^]*?<span class="pl-due">1月12日まで<\/span>/.test(h1) && !/祝日の暦を読めなかった/.test(card));
  t('カード: 書き出し・コピーのボタンを足さない（カードの中に button も data-act も無い）', !/<button|data-act=/.test(card.slice(0, card.indexOf('</details>'))));
  const h2 = P2.afterHtml(ctx({ state: 'err', sums: null })), c2 = h2.slice(h2.indexOf('data-plo="tax"'));
  t('賞与を読めない時: 賞与の行に「読めませんでした」・ほかの行は出す・本税は賞与を除いた額と添える', /賞与<\/th><td colspan="4">賞与を読めませんでした。/.test(c2) && /370,000 円/.test(c2) && /賞与を除いた額<\/td><td class="num"><b>4,000 円<\/b>/.test(c2) && /本税は賞与の分を除いた額です/.test(c2), c2.slice(0, 1500));
  const c3 = (() => { const h = P2.afterHtml(ctx({ state: 'nodb', sums: null })); return h.slice(h.indexOf('data-plo="tax"')); })();
  t('賞与の関数の無い DB: 「読めませんでした（賞与はまだ使えません）」', /賞与を読めませんでした（賞与はまだ使えません）/.test(c3));
  const c4 = (() => { const h = P2.afterHtml(ctx(null)); return h.slice(h.indexOf('data-plo="tax"')); })();
  t('賞与を読んでいる間: 「読んでいます」・本税は言い切らない（—）', /賞与を読んでいます…/.test(c4) && /本税（納める額）<\/th><td colspan="3">賞与を読んだ後に出します<\/td><td class="num"><b>—<\/b>/.test(c4));
  const c5 = (() => { const h = P2.afterHtml(ctx({ state: 'ok', sums: PL.bonusSums([], '2026-12-25', FSL.bonusToYtd) }, '2026-12-25', [it('s-2', 120000, 120000, [L('income_tax', 1000), L('tax_adjust', -5000)])])); return h.slice(h.indexOf('data-plo="tax"')); })();
  t('還付しきれない時: 超過税額の欄は還付できた 1,000 円・本税 0 円・「還付しきれない超過額 4,000 円は、翌月以降に徴収する税額から還付します」・賞与なしの一言（2026-11-29 直し）', /年末調整による超過税額<\/th><td colspan="3"><\/td><td class="num">1,000 円/.test(c5) && /<b>0 円<\/b>/.test(c5) && /還付しきれない超過額 4,000 円は、翌月以降に徴収する税額から還付します。/.test(c5) && /この月に支払った確定済みの賞与はありません。/.test(c5), c5.slice(0, 1500));
  { const one = [it('s-2', 120000, 120000, [L('income_tax', 1000), L('tax_adjust', -5000)])];
    const cl = (() => { const h = P2.afterHtml(ctx(null, '2026-12-25', one)); return h.slice(h.indexOf('data-plo="tax"')); })();
    const ce = (() => { const h = P2.afterHtml(ctx({ state: 'err', sums: null }, '2026-12-25', one)); return h.slice(h.indexOf('data-plo="tax"')); })();
    t('賞与を読んでいる間は、限度の効く超過税額の欄を言い切らない（—）・読めない時は賞与を除いた限度（1,000 円）で出す', /年末調整による超過税額<\/th><td colspan="3"><\/td><td class="num">—/.test(cl) && !/還付しきれない/.test(cl) && /年末調整による超過税額<\/th><td colspan="3"><\/td><td class="num">1,000 円/.test(ce) && /還付しきれない超過額 4,000 円/.test(ce) && /賞与を除いた額<\/td><td class="num"><b>0 円/.test(ce), [cl.slice(0, 900), ce.slice(0, 900)]); }
  const xs = '<img src=x onerror=1>';
  const c6 = (() => { const h = P2.afterHtml(ctx({ state: xs, sums: null }, xs)); return h.slice(h.indexOf('data-plo="tax"')); })();
  t('危険な値（壊れた支払日・知らない状態）でも生の HTML を出さない', !/<img/.test(c6));
  const w3 = {}; vm.runInNewContext(read('payroll-list.js'), { window: w3, document: { addEventListener() {} }, setTimeout });
  const c7 = (() => { const h = w3.PayrollList.afterHtml(ctx({ state: 'ok', sums: bsum })); return h.slice(h.indexOf('data-plo="tax"')); })();
  t('祝日の暦の部品が無い時: 土日と年末年始だけでずらし（1月11日）、そう添える', /<span class="pl-due">1月11日まで<\/span>/.test(c7) && /祝日の暦を読めなかったので、期限は土日と年末年始だけでずらしています。/.test(c7));
  const r7 = (() => { const h = w3.PayrollList.afterHtml(ctx({ state: 'ok', sums: bsum })); return h.slice(h.indexOf('data-plo="res"'), h.indexOf('data-plo="tax"')); })();
  t('祝日の暦の部品が無い時: 住民税の振込の札の中にも同じ一言を出す・暦がある時はどちらにも出さない（反証レビュー 2026-11-29）', /祝日の暦を読めなかったので、期限は土日と年末年始だけでずらしています。/.test(r7) && !/祝日の暦を読めなかった/.test(P2.afterHtml(ctx({ state: 'ok', sums: bsum }))));
  t('前月の残りの注意書きはいつも出す・還付しきれない時は翌月の納付書の欄に足す文（反証レビュー 2026-11-29・仮置き）', /前月に還付しきれなかった超過額がある時は、その額をこの月の『年末調整による超過税額』の欄に足し、本税から引いてください（この画面は数えていません）。/.test(card) && /前月に還付しきれなかった超過額がある時は/.test(c2) && /還付しきれない超過額 4,000 円は、翌月以降に徴収する税額から還付します。翌月の納付書では、この額を『年末調整による超過税額』の欄に足して書いてください（この画面は前月の残りを数えません）。/.test(c5) && !/還付しきれない超過額/.test(card));
  t('未確定の月はカードを出さない', P2.afterHtml(Object.assign(ctx(null), { frozen: false })) === '');
}

console.log('\n— 1b. 前月比更新レポートの項目ごとの差（2026-11-29） —');
{
  const prev = [{ sec: 'pay', code: 'base', name: '基本給', amount: 200000 }, { sec: 'pay', code: 'al_a', name: '見本手当', amount: 5000 }, { sec: 'pay', code: 'over', name: '時間外', amount: 12000 },
    { sec: 'deduct', code: 'health', name: '健康保険', amount: 10000 }, { sec: 'deduct', code: 'income_tax', name: '源泉所得税', amount: 4000 }, { sec: 'deduct', code: 'resident_tax', name: '住民税', amount: 9000 },
    { sec: 'att', code: 'overMin', name: '時間外（分）', qty: 600 }, { sec: 'att', code: 'workDays', name: '出勤日数', qty: 20 }];
  const cur = [{ sec: 'pay', code: 'base', name: '基本給', amount: 200000 }, { sec: 'pay', code: 'over', name: '時間外', amount: 15000 }, { sec: 'pay', code: 'al_b', name: '新しい見本手当', amount: 3000 },
    { sec: 'deduct', code: 'health', name: '健康保険', amount: 10000 }, { sec: 'deduct', code: 'income_tax', name: '源泉所得税', amount: 4200 }, { sec: 'deduct', code: 'resident_tax', name: '住民税', amount: 9000 },
    { sec: 'deduct', code: 'meal', name: '食事代', amount: 500 }, { sec: 'deduct', code: 'meal', name: '食事代', amount: 300 },
    { sec: 'att', code: 'overMin', name: '時間外（分）', qty: 750 }, { sec: 'att', code: 'workDays', name: '出勤日数', qty: 20 }];
  const d = PL.lineDiffs(prev, cur);
  const row = (sec, code) => { const s = d.secs.find((x) => x.sec === sec); return s ? s.rows.find((r) => r.code === code) : null; };
  t('変わった行だけ: 同じ金額の基本給・健康保険・住民税・出勤日数は出ない', !row('pay', 'base') && !row('deduct', 'health') && !row('deduct', 'resident_tax') && !row('att', 'workDays'), d);
  t('片方にしか無い行は 0 と比べる（無くなった手当は -・増えた手当は +）・名前は今月の行、無ければ前月の行', row('pay', 'al_a').prev === 5000 && row('pay', 'al_a').cur === 0 && row('pay', 'al_a').d === -5000 && row('pay', 'al_a').name === '見本手当' && row('pay', 'al_b').d === 3000 && row('pay', 'al_b').name === '新しい見本手当', d);
  t('同じ区分・同じ code の行は足してから比べる（食事代 500＋300）', row('deduct', 'meal').cur === 800 && row('deduct', 'meal').prev === 0);
  const da = PL.lineDiffs([{ sec: 'deduct', code: 'adj:0', name: '見本の控除A', amount: 500 }, { sec: 'pay', code: 'adj:1', name: '見本の支給', amount: 100 }], [{ sec: 'deduct', code: 'adj:0', name: '見本の控除B', amount: 300 }, { sec: 'pay', code: 'adj:0', name: '見本の支給', amount: 100 }]);
  const dn = PL.lineDiffs([{ sec: 'pay', code: 'adj_nontax:0', name: '見本の非課税A', amount: 1000 }, { sec: 'pay', code: 'adj:0', name: '見本の同名', amount: 200 }], [{ sec: 'pay', code: 'adj_nontax:0', name: '見本の非課税B', amount: 400 }, { sec: 'pay', code: 'adj_nontax:1', name: '見本の同名', amount: 200 }]);
  t('非課税の調整（adj_nontax:番号）も名前で組み、調整の種類（adj と adj_nontax）が違えば同じ名前でも別の行（反証レビュー 2026-11-29）', dn.n === 4 && dn.secs[0].rows.map((r) => r.name + r.d).join() === '見本の非課税B400,見本の同名200,見本の非課税A-1000,見本の同名-200', dn);
  t('調整の行（adj:番号）は名前で組む: 名前の違う adj:0 は別の行・番号が違っても同じ名前なら同じ行', da.n === 2 && da.secs[0].sec === 'deduct' && da.secs[0].rows.map((r) => r.name + r.d).join() === '見本の控除B300,見本の控除A-500', da);
  t('勤怠は数量（qty）で比べる・支給と控除は金額で比べる', row('att', 'overMin').prev === 600 && row('att', 'overMin').cur === 750 && row('att', 'overMin').d === 150 && row('pay', 'over').d === 3000 && row('deduct', 'income_tax').d === 200);
  t('区分の並びは支給・控除・勤怠・数は変わった行の合計', d.secs.map((x) => x.sec).join() === 'pay,deduct,att' && d.secs.map((x) => x.label).join() === '支給,控除,勤怠' && d.n === 6, d.secs.map((x) => x.sec));
  const sum = (sec) => (d.secs.find((x) => x.sec === sec) || { rows: [] }).rows.reduce((a, r) => a + r.d, 0);
  const tot = (ls, sec) => ls.filter((l) => l.sec === sec).reduce((a, l) => a + l.amount, 0);
  t('支給の差の合計＝総支給の差・控除の差の合計＝総控除の差', sum('pay') === tot(cur, 'pay') - tot(prev, 'pay') && sum('deduct') === tot(cur, 'deduct') - tot(prev, 'deduct'));
  t('同じ明細なら差は0件・壊れた行（null・区分の無い行）でも止まらない', PL.lineDiffs(prev, prev).n === 0 && PL.lineDiffs(null, [null, 1, { sec: 'x' }, { sec: 'pay', code: 'base', amount: 'x' }]).n === 0 && PL.lineDiffs(undefined, undefined).secs.length === 0);
  t('code の無い行は名前で組む', PL.lineDiffs([{ sec: 'pay', name: '見本', amount: 1 }], [{ sec: 'pay', name: '見本', amount: 3 }]).secs[0].rows[0].d === 2);

  /* 描いた物: 前月が確定している時は人ごとの閉じた行（変わった項目の数）・前月が未確定・読めない時は今の3項目の表に一言 */
  const it1 = { staff_id: 's1', name: '見本 一郎', gross: 220000, deduct: 23700, net: 196300, lines: cur, warnings: [], adjustments: [] };
  const it2 = { staff_id: 's2', name: '見本 二子', gross: 100000, deduct: 0, net: 100000, lines: [{ sec: 'pay', code: 'base', name: '基本給', amount: 100000 }], warnings: [], adjustments: [] };
  const it3 = { staff_id: 's3', name: '見本 三太<b>', gross: 1, deduct: 0, net: 1, lines: [], warnings: [], adjustments: [] };
  const pv = { s1: { gross: 217000, net: 194000 }, s2: { gross: 100000, net: 100000 } };
  const mk = (state, calls) => ({ ym: '2026-12', list: [it1, it2, it3], frozen: false, status: 'draft', dirty: false, run: {}, openSid: null, warnOnly: false, canExport: false,
    payDate: () => '2026-12-25', period: () => null, periodText: () => '2026年12月分', at: () => '', itemBody: () => '', sumHtml: '', warnFilterHtml: '',
    profOf: () => null, prevOf: (sid) => pv[sid] || null, staffOf: () => null, officeName: () => '',
    wantPrev: (n) => calls.push(n), prevLines: () => state ? { state, of: (sid) => (state === 'ok' ? ({ s1: prev, s2: [{ sec: 'pay', code: 'base', name: '基本給', amount: 100000 }] })[sid] || null : null) } : null,
    qtyText: (l) => (/Min$/.test(l.code) ? Math.floor(l.qty / 60) + ':' + String(l.qty % 60).padStart(2, '0') : String(l.qty)), lineName: (l) => String(l.name).replace('（分）', '') });
  /* レポートを開いた状態にする（ボタンの受け口を偽の document で押す） */
  const w2 = {}, hs = {};
  vm.runInNewContext(read('payroll-list.js'), { window: w2, document: { addEventListener(n, f) { (hs[n] = hs[n] || []).push(f); }, querySelector: () => null, getElementById: () => null }, setTimeout, clearTimeout });
  const P2 = w2.PayrollList, calls = [];
  P2.listHtml(mk('loading', calls));   /* 月分を合わせる */
  let paints = 0; P2.bind(() => { paints++; });
  const press = (act) => hs.click.forEach((f) => f({ target: { closest: () => ({ disabled: false, getAttribute: () => act }) } }));
  press('pl-rep');
  const hOk = P2.listHtml(mk('ok', calls));
  t('開いた時に前月の行を読みに行く（開いた回の番号を渡す）', calls.length === 1 && calls[0] === 1, calls);
  t('前月が確定: 変わった人だけを閉じた行で並べ、変わった項目の数を出す（同じ金額の人は出さない）', (hOk.match(/<details class="pl-rp"/g) || []).length === 1 && hOk.indexOf('data-plo="rp:s1"') > 0 && hOk.indexOf('変わった項目 6') > 0 && hOk.indexOf('rp:s2') < 0 && !/<details class="pl-rp"[^>]* open/.test(hOk), hOk.slice(hOk.indexOf('pl-rep'), hOk.indexOf('pl-rep') + 900));
  t('前月が確定: 項目／前月／今月／差の表・区分の見出し・勤怠は時:分・差の符号は diffText と同じ', hOk.indexOf('<th>項目</th><th class="num">前月</th><th class="num">今月</th><th class="num">差</th>') > 0 && /scope="colgroup">支給<\/th>/.test(hOk) && /scope="colgroup">控除<\/th>/.test(hOk) && /scope="colgroup">勤怠<\/th>/.test(hOk) && hOk.indexOf('<td>時間外</td><td class="num">10:00</td><td class="num">12:30</td><td class="num">+2:30</td>') > 0 && hOk.indexOf('<td class="num neg">-5,000</td>') > 0 && hOk.indexOf('<td class="num">+200</td>') > 0);
  t('前月が確定: 見出しに比べる相手「前月の確定した給与」', hOk.indexOf('比べる相手: 前月の確定した給与') > 0 && hOk.indexOf('freee') < 0);
  t('前月が確定: 3項目の差は人の行に出す・前月の確定した明細が無い人は名前だけ（esc を通す）', hOk.indexOf('差引 +2,300・総支給 +3,000・総控除 +700') > 0 && hOk.indexOf('前月の確定した明細が無い人: 見本 三太&lt;b&gt;') > 0 && hOk.indexOf('三太<b>') < 0);
  const hUn = P2.listHtml(mk('unconfirmed', calls)), hErr = P2.listHtml(mk('err', calls)), hLd = P2.listHtml(mk('loading', calls)), hNo = P2.listHtml(mk('none', calls));
  t('前月が未確定: 決まった一言を出し、今の3項目の差の表はそのまま', hUn.indexOf('前月の給与がまだ確定していないので、項目ごとの差は出せません。') > 0 && hUn.indexOf('<th class="num">差引支給額</th><th class="num">総支給額</th><th class="num">総控除額</th>') > 0 && hUn.indexOf('pl-rp"') < 0);
  t('読めない・読んでいる・前月の回が無い: 一言と今の3項目の表', hErr.indexOf('前月の明細を読めなかったので') > 0 && hErr.indexOf('差引支給額') > 0 && hLd.indexOf('前月の明細を読んでいます…') > 0 && hNo.indexOf('前月の給与の記録が無いので') > 0);
  t('描き直しのたびに読みに行っても、開いた回の番号は同じ（読む側が1回にまとめる）', calls.every((n) => n === 1) && calls.length === 5, calls);
  press('pl-rep'); const hClosed = P2.listHtml(mk('ok', calls)); press('pl-rep'); P2.listHtml(mk('ok', calls));
  t('閉じている間は読みに行かない・開き直すと番号が進む', hClosed.indexOf('class="pl-rep"') < 0 && calls.length === 6 && calls[5] === 2, calls);
  hs.toggle.forEach((f) => f({ target: { classList: { contains: () => false }, getAttribute: (k) => (k === 'data-plo' ? 'rp:s1' : null), open: true } }));
  t('人の行を開くと描き直しても開いたまま（メモリだけ）', /<details class="pl-rp" data-plo="rp:s1" open>/.test(P2.listHtml(mk('ok', calls))));
  const c2 = mk('ok', calls); c2.ym = '2027-01';
  t('月分を変えるとレポートは閉じ、人の行の開け閉めも戻る', P2.listHtml(c2).indexOf('class="pl-rep"') < 0);
}

console.log('\n— 1c. 前月の確定した回が無い時は年の累計（freee から取り込んだ行）と比べる（2026-11-29 追加） —');
{
  const FS = require(path.join(ROOT, 'payroll-freee-slips.js'));
  const yrows = [
    { staff_id: 's1', pay_date: '2026-11-27', kind: 'salary', source: 'freee', data: { gross: 250000, nontax: 10000, taxable: 240000, si_health: 12000, si_care: 0, si_pension: 22000, si_support: 300, si_emp: 1500, si_other: 0, income_tax: 5000, resident_tax: 9000 } },
    { staff_id: 's1', pay_date: '2026-11-10', kind: 'salary', source: 'freee', data: { gross: 1 } },
    { staff_id: 's1', pay_date: '2026-11-27', kind: 'bonus', source: 'freee', data: { gross: 99 } },
    { staff_id: 's2', pay_date: '2026-10-27', kind: 'salary', source: 'freee', data: { gross: 5 } },
    { staff_id: 's3', pay_date: '2026-11-27', kind: 'salary', source: 'freee', data: null },
    { staff_id: 's4', pay_date: '2026-11-27', kind: 'salary', source: 'freee', data: { gross: 100000, taxable: 'x' } }];
  const pk = PL.pickPrevYtd(yrows, '2026-11', null), pk2 = PL.pickPrevYtd(yrows, '2026-11', '2026-11-10');
  t('累計の相手: 前月の支給日が分からなければ前月の中で最も新しい支給日・給与（salary）の行だけ・前月の外と data の無い行は使わない', pk.date === '2026-11-27' && pk.by.s1.gross === 250000 && !pk.by.s2 && !pk.by.s3 && pk.by.s4.gross === 100000 && pk.by.s4.taxable === 0 && pk2.date === '2026-11-10' && pk2.by.s1.gross === 1 && PL.pickPrevYtd([], '2026-11', null).date === null, pk);
  const pk3 = PL.pickPrevYtd(yrows, '2026-11', '2026-11-26');
  t('前月の回の支給日に累計の行が1行も無い時は、前月の中で最も新しい支給日へ落とす（反証レビュー 2026-11-29）', pk3.date === '2026-11-27' && pk3.by.s1.gross === 250000, pk3);
  const pk4 = PL.pickPrevYtd([{ staff_id: 'm1', pay_date: '2026-11-28', kind: 'salary', source: 'manual', data: { gross: 7 } }, { staff_id: 'a1', pay_date: '2026-11-29', kind: 'salary', source: 'app', data: { gross: 8 } }, { staff_id: 'f1', pay_date: '2026-11-27', kind: 'salary', source: 'freee', data: { gross: 9 } }], '2026-11', null);
  t('source が freee の行だけを拾う（手で足した manual・自社の app は拾わず、支給日の選びにも使わない・仮置き）', pk4.date === '2026-11-27' && Object.keys(pk4.by).join() === 'f1' && PL.pickPrevYtd([{ staff_id: 'm1', pay_date: '2026-11-28', kind: 'salary', source: 'manual', data: { gross: 7 } }], '2026-11', null).date === null, pk4);
  const curItem = { gross: 262000, taxable: 252000, si_total: 35800, deduct: 54000, net: 208000, lines: [
    { sec: 'pay', code: 'base', amount: 252000 }, { sec: 'pay', code: 'commute', amount: 10000 },
    { sec: 'deduct', code: 'health', amount: 12000 }, { sec: 'deduct', code: 'pension', amount: 22000 }, { sec: 'deduct', code: 'support', amount: 300 }, { sec: 'deduct', code: 'emp', amount: 1500 },
    { sec: 'deduct', code: 'income_tax', amount: 5300 }, { sec: 'deduct', code: 'resident_tax', amount: 9000 }, { sec: 'deduct', code: 'tax_adjust', amount: -2000 }] };
  const cd = FS.itemToYtd(curItem), dy = PL.ytdDiffs(pk.by.s1, cd);
  const ry = (k) => dy.secs.flatMap((x) => x.rows).find((r) => r.code === k);
  t('累計の粒で比べる: 総支給・課税・源泉所得税が変わり、非課税・社保・住民税は同じ（今月の明細は itemToYtd で寄せる・精算は源泉所得税に入れない）', ry('gross').d === 12000 && ry('taxable').d === 12000 && ry('income_tax').d === 300 && !ry('nontax') && !ry('si_health') && !ry('resident_tax') && dy.n === 3, dy);
  t('累計の粒の名前と並び（支給: 総支給・非課税・課税／控除: 健康保険…住民税）', dy.secs.map((x) => x.label).join() === '支給,控除' && ry('gross').name === '総支給' && ry('income_tax').name === '源泉所得税' && PL.ytdDiffs({}, { si_care: 1, si_support: 2, si_other: 3 }).secs[0].rows.map((r) => r.name).join() === '介護保険,子育て支援金,その他の社保');
  t('累計の無い鍵・壊れた値は 0 と比べる', PL.ytdDiffs({ gross: 'x' }, { gross: 5 }).secs[0].rows[0].prev === 0 && PL.ytdDiffs(null, null).n === 0);
  const w3 = {}, hs3 = {};
  vm.runInNewContext(read('payroll-list.js'), { window: w3, document: { addEventListener(n, f) { (hs3[n] = hs3[n] || []).push(f); }, querySelector: () => null, getElementById: () => null }, setTimeout, clearTimeout });
  const P3 = w3.PayrollList;
  const it1 = Object.assign({ staff_id: 's1', name: '見本 一郎', warnings: [], adjustments: [] }, curItem), it2 = { staff_id: 's9', name: '見本 九郎', gross: 1, deduct: 0, net: 1, lines: [], warnings: [], adjustments: [] };
  const cx = (slip) => ({ ym: '2026-12', list: [it1, it2], frozen: false, status: 'draft', dirty: false, run: {}, openSid: null, warnOnly: false, canExport: false,
    payDate: () => '2026-12-25', period: () => null, periodText: () => '2026年12月分', at: () => '', itemBody: () => '', sumHtml: '', warnFilterHtml: '',
    profOf: () => null, prevOf: () => null, staffOf: () => null, officeName: () => '', wantPrev: () => {},
    prevLines: () => ({ state: 'ok', mode: 'ytd', date: '2026-11-27', of: (sid) => pk.by[sid] || null }),
    slipOf: slip ? (it) => ({ data: FS.itemToYtd(it), settle: FS.fromItem(it).settle }) : undefined });
  P3.listHtml(cx(true)); P3.bind(() => {});
  hs3.click.forEach((f) => f({ target: { closest: () => ({ disabled: false, getAttribute: () => 'pl-rep' }) } }));
  const hy = P3.listHtml(cx(true));
  t('累計と比べた時: 見出しに比べる相手「freee の前月の明細（取り込んだ累計）」（支給日は後ろに別に）・変わった項目の数・精算は別に一言', hy.indexOf('比べる相手: freee の前月の明細（取り込んだ累計）<span class="pl-rpdt">2026年11月27日支給の分</span>') > 0 && hy.indexOf('変わった項目 3') > 0 && hy.indexOf('<td>源泉所得税</td><td class="num">5,000</td><td class="num">5,300</td><td class="num">+300</td>') > 0 && hy.indexOf('所得税の精算（年末調整） -2,000 円') > 0, hy.slice(hy.indexOf('class="pl-rep"'), hy.indexOf('class="pl-rep"') + 700));
  t('累計の行も前月の回も無い人は「前月の明細がありません」・3項目の差は出さない', hy.indexOf('前月の明細がありません: 見本 九郎') > 0 && hy.indexOf('差引 ') < 0);
  const cxSame = Object.assign(cx(true), { list: [it2] });
  const hs9 = P3.listHtml(cxSame);
  t('変わった人がいなくても前月の明細が無い人がいる時は「前月と同じ金額です。」を出さない（元と同じ条件・反証レビュー 2026-11-29）', hs9.indexOf('前月と同じ金額です。') < 0 && hs9.indexOf('前月の明細がありません: 見本 九郎') > 0 && hs9.indexOf('変わった人 ') < 0, hs9.slice(hs9.indexOf('class="pl-rep"'), hs9.indexOf('class="pl-rep"') + 500));
  t('寄せる部品が無ければ比べない（前月の明細がありません に入れる）', P3.listHtml(cx(false)).indexOf('前月の明細がありません: 見本 一郎、見本 九郎') > 0);
}

console.log('\n— 2. 勤怠一覧・シフト表の純関数 —');
const r = KL.rowOf({ workDays: 20, workMin: 10000, schedInMin: 8000, legalInOverMin: 500, legalOverMin: 900, holidayMin: 600, nightMin: 30, absentDays: 1, lateMin: 10, earlyLeaveMin: 5, reviewCount: 2 });
t('勤怠一覧: 法定内＝所定内＋所定超の法定内・時間外＝法定外・法定内＋時間外＋法定休日＝総勤務・遅刻早退は和', r.inMin === 8500 && r.overMin === 900 && r.holMin === 600 && r.inMin + r.overMin + r.holMin === r.workMin && r.lateEarlyMin === 15 && r.review === 2, r);
t('勤怠一覧: 壊れた集計でも 0 で止まらない', KL.rowOf(null).workMin === 0 && KL.rowOf({ workMin: 'x' }).workMin === 0);
const hm = (v) => String(v);
t('シフトの升: 予定は時刻・2つはつなぐ・予定の分を足す・有休・所定休日', KL.shiftCell({ blocks: [{ schedStart: '9:00', schedEnd: '18:00', schedWork: 480 }] }, hm).text === '9:00-18:00' && KL.shiftCell({ blocks: [{ schedStart: 'a', schedEnd: 'b', schedWork: 60 }, { schedStart: 'c', schedEnd: 'd', schedWork: 60 }] }, hm).min === 120 && KL.shiftCell({ blocks: [], paidMin: 480 }, hm).kind === 'paid' && KL.shiftCell(null, hm).text === '所定休日');
t('タブは勤怠一覧（list）とシフト表（shift）だけ', KL.isTab('list') && KL.isTab('shift') && !KL.isTab('grid'));

console.log('\n— 3. 守り —');
const PJ = read('payroll-list.js'), KJ = read('kintai-list.js');
for (const [f, j] of [['payroll-list.js', PJ], ['kintai-list.js', KJ]]) {
  t(f + ': 端末に残さない・console を使わない・innerHTML を使わない', !/localStorage|sessionStorage|console\.|innerHTML/.test(j.replace(/\/\*[\s\S]*?\*\//g, '')));
}
const PAY = read('payroll.js'), KIN = read('kintai.js');
t('payroll.js: 前月の行はレポートを開いた時に前月で1回だけ読み、隠す・鍵・覆い・月分を変えた時に捨てる・待つ間に変わったら答えを捨てる（2026-11-29）',
  /function prevLinesReq\(openN\)/.test(PAY) && /rpc\('payroll_bootstrap', \{ p_ym: py \}\)/.test(PAY) && /if \(prevL && prevL\.ym === ym && !\(prevL\.state === 'err' && prevL\.at !== openN\)\) return;/.test(PAY) &&
  /prevL !== tok \|\| my !== ym \|\| masked \|\| view !== 'app' \|\| mg !== maskGen \|\| pg !== pinGen/.test(PAY) &&
  /年末調整の申告・累計・取り込み・紙も捨てる（2026-11-23） \*\/\n    prevL = null;[^\n]*\n    paint\(\);/.test(PAY) && /view = 'lock';[^]*?年末調整の物も捨てる（2026-11-23） \*\/\n    prevL = null;/.test(PAY) && /view = 'gate';[^]*?年末調整も捨てる（2026-11-23） \*\/\n    prevL = null;/.test(PAY) && /ym = nv;[^\n]*prevL = null;/.test(PAY) &&
  /note\('前月の明細', e\)/.test(PAY) && (PAY.match(/rpc\('payroll_bootstrap', \{ p_ym: ym \}\)/g) || []).length === 2);
t('payroll.js: 前月の回が確定していない時だけ年の累計を前月の年で読み、同じ確かめ（月分・隠す・鍵・覆い）で答えを捨てる・読めない時は今の一言（2026-11-29 追加）',
  /return rpc\('payroll_ytd_get', \{ p_year: \+py\.slice\(0, 4\) \}\)\.then\(function \(g\) \{\n        if \(stale\(\)\) \{ if \(prevL === tok\) prevL = null; return; \}/.test(PAY) &&
  /function stale\(\) \{ return prevL !== tok \|\| my !== ym \|\| masked \|\| view !== 'app' \|\| mg !== maskGen \|\| pg !== pinGen; \}/.test(PAY) &&
  /if \(s === 'confirmed' \|\| s === 'exported'\) \{[^]*?tok\.mode = 'app'; tok\.state = 'ok';\n        repaint\(\); return null;/.test(PAY) && /note\('前月の累計', e\)/.test(PAY));
t('payroll.js: 前月の答えの描き直しは、入力欄に焦点がある間とポインタを押している間は待ち、click と開け閉めの処理の後に描き直して焦点を戻す（反証レビュー 2026-11-29）',
  /function prevBusy\(\) \{\n    var a = document\.activeElement, main = \$\('p-main'\);\n    return prevPtr \|\| /.test(PAY) && /if \(prevBusy\(\)\) \{ prevWait = f; return; \}/.test(PAY) &&
  /document\.addEventListener\('click', function \(\) \{ prevPtr = false; prevKick\(\); \}\);/.test(PAY) && /setTimeout\(function \(\) \{ if \(!prevWait \|\| prevBusy\(\)\) return; var f = prevWait; prevWait = null; f\(\); \}, 60\);/.test(PAY) && !/addEventListener\('blur'/.test(PAY.slice(PAY.indexOf('function prevLinesReq'), PAY.indexOf('function prevLinesState'))));
t('payroll.js: 部品が無い時は今の一覧（PLI() で確かめてから使う）', /function PLI\(\) \{ var u = window\.PayrollList; return u && typeof u\.listHtml === 'function' \? u : null; \}/.test(PAY) && /if \(pli\) return h \+ pli\.listHtml/.test(PAY));
t('kintai.js: 部品が無い時はタブを足さず、開こうとしたらホーム', /window\.KintaiList \|\| null/.test(KIN) && /else if \(tab === 'list' \|\| tab === 'shift'\) \{ tab = 'home'; paintTabs\(\); \}/.test(KIN));
const GI = read('.gitignore'), PH = read('payroll.html'), KH = read('kintai.html');
t('公開の許可（.gitignore）に3つ', ['!/payroll-list.js', '!/kintai-list.js', '!/office-list.css'].every((x) => GI.split('\n').indexOf(x) >= 0));
t('payroll.html: office-list.css と payroll-list.js（payroll.js より前）を ?v= つきで読む', /office-list\.css\?v=\d{4}-\d{2}-\d{2}/.test(PH) && PH.indexOf('payroll-list.js?v=') > 0 && PH.indexOf('payroll-list.js?v=') < PH.indexOf('payroll.js?v='));
t('kintai.html: office-list.css と kintai-list.js（kintai.js より前）を ?v= つきで読む', /office-list\.css\?v=\d{4}-\d{2}-\d{2}/.test(KH) && KH.indexOf('kintai-list.js?v=') > 0 && KH.indexOf('kintai-list.js?v=') < KH.indexOf('kintai.js?v='));
t('office-list.css は全部 @media screen の中（印刷の紙を変えない）', read('office-list.css').replace(/\/\*[\s\S]*?\*\//g, '').split(/@media screen[^{]*\{/).slice(1).length >= 4 && !/^\s*[.#a-z][^@{]*\{/m.test(read('office-list.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media screen[^{]*\{(?:[^{}]|\{[^{}]*\})*\}/g, '')));

{
  const BT = PAY.slice(PAY.indexOf('function bonusTaxReq(openN)'), PAY.indexOf('function bonusTaxState()'));
  t('payroll.js: 所得税徴収高計算書の賞与は開いた回の番号ごとに1回だけ読み、月分・支払日・隠す・鍵・覆い・開き直しで答えを捨てる（2026-11-29）',
    BT.length > 0 && /if \(taxB && taxB\.ym === ym && taxB\.pd === pd && taxB\.at === openN && taxB\.gen === taxBGen\) return;/.test(BT) &&
    /function stale\(\) \{ return taxB !== tok \|\| tok\.gen !== taxBGen \|\| my !== ym \|\| pd !== payDate\(\) \|\| masked \|\| view !== 'app' \|\| mg !== maskGen \|\| pg !== pinGen; \}/.test(BT) &&
    /rpc\('payroll_bonus_bootstrap', \{ p_bonus_id: null \}\)/.test(BT) && /rpc\('payroll_bonus_bootstrap', \{ p_bonus_id: x\.bonus_id \}\)/.test(BT) &&
    (BT.match(/if \(stale\(\)\)/g) || []).length >= 4 && /bonusNoDb\(e\)\) tok\.state = 'nodb'/.test(BT) && /note\('所得税徴収高計算書の賞与', e\)/.test(BT) &&
    !/\bbb = |\bbSel = |\bbGen\b/.test(BT));
  t('payroll.js: 賞与の回を確定・確定の取り消し・削除した時は合計を捨てて世代を上げる（読んでいる途中の答えも捨て、描き直しで読み直す・反証レビュー 2026-11-29）', /function taxBDrop\(\) \{ taxBGen\+\+; taxB = null; \}/.test(PAY) && /toast\('賞与を確定しました。'\)/.test(PAY) && /closeDlg\(\); taxBDrop\(\); toast\('賞与を確定しました。'\)/.test(PAY) && /closeDlg\(\); taxBDrop\(\); toast\('賞与の確定を取り消しました。'\)/.test(PAY) && /done\(\); taxBDrop\(\); toast\('賞与の回を消しました。'\)/.test(PAY));
  t('payroll.js: 賞与の合計は隠す・鍵・覆い・月分を変えた時に前月の行と一緒に捨てる', (PAY.match(/prevL = null; taxB = null;/g) || []).length === 4);
  t('payroll.js: 一覧の文脈に wantTax・taxBonus を渡す', /wantTax: bonusTaxReq, taxBonus: bonusTaxState/.test(PAY));
  t('payroll-list.js: 開いた時の合図は閉じていた→開いた時だけ（描き直しで open のまま入れ直した時は読み直さない）', /if \(k === 'tax' && d\.open && !was\) \{ st\.taxN\+\+;/.test(PJ));
  t('payroll.html: 祝日の暦（kintai-holiday.js）を勤怠管理と同じ版で payroll-list.js より前に読む', (() => { const v = /kintai-holiday\.js\?v=([\d.-]+)"/.exec(PH), k = /kintai-holiday\.js\?v=([\d.-]+)"/.exec(KH); return !!v && !!k && v[1] === k[1] && PH.indexOf('kintai-holiday.js?v=') < PH.indexOf('payroll-list.js?v='); })());
}

console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
