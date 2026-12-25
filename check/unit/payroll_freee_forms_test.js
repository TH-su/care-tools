/* 給与の「帳票（freee と同じ形）」（payroll-freee-forms.js）の試験（2026-12-25 新設）
   実行: node check/unit/payroll_freee_forms_test.js
   守りたいこと:
     1. freee の写しと自社の明細が同じ形の1人1回分になる（通勤の課税・非課税・残業代・会社負担・合計）
     2. 賃金台帳の CSV は freee の実物の形（1列目が項目・人の境目が総合計）で、今ある読み手（payroll-freee-slips.js）で読み返すと元の額になる
     3. 行の並びが freee の実物と同じ・総合計・分からない項目は空欄（0 と書かない）
     4. 一覧表は人が横・項目が縦・15人ごとに分ける・会社負担は小数4けた
     5. 外から来た値は esc・CSV は式として読まれない・画面は payroll.js の守り（隠す時に捨てる）につながっている
   ★架空の職員と架空の金額だけ */
'use strict';
const fs = require('fs'), path = require('path'), ROOT = path.join(__dirname, '..', '..');
const F = require(path.join(ROOT, 'payroll-freee-forms.js')), A = require(path.join(ROOT, 'payroll-freee-archive.js')), FS = require(path.join(ROOT, 'payroll-freee-slips.js')), C = require(path.join(ROOT, 'payroll-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const raw = (o) => Object.assign({ name: '見本 一', emp_num: 'X001', fixed: true, start_date: '2026-10-16', closing_date: '2026-11-15', gross: 215000, taxable: 205000, deduct: 36000, net: 179000, transfer: 179000,
  payments: [{ name: '役員報酬', amount: 0 }, { name: '基本給', amount: 200000 }, { name: '早遅手当', amount: 3000 }, { name: '残業代', amount: 5000 }, { name: '遅刻早退控除', amount: -3000 }, { name: '非課税通勤手当(変動)', amount: 10000 }],
  deductions: [{ name: '健康保険料', amount: 10000 }, { name: '厚生年金保険料', amount: 18000 }, { name: '雇用保険料', amount: 1000 }, { name: '所得税', amount: 3000 }, { name: '住民税', amount: 4000 }],
  employer: [{ name: '健康保険料(会社負担分)', amount: 10000.5 }], attendances: [{ name: '遅刻・早退', time: 90, amount: 3000 }, { name: '欠勤', time: 0, amount: 0 }],
  overtime: [{ name: '時間外労働', time: 195, amount: 5000, code: '' }, { name: '法定内残業', time: 0, amount: 0, code: '' }], remark: '' }, o || {});
const mk = (kind, pd, o, id) => F.slipOfFreee(kind, pd, A._test.normSlip(id || 1, raw(o)));

console.log('\n— 1. 1人1回分の形 —');
const s1 = mk('salary', '2026-11-27');
t('通勤（非課税）・残業代・遅刻早退控除・手当を分ける', s1.v.commute === 10000 && s1.v.otTotal === 5000 && s1.v.late === -3000 && s1.allow.length === 1 && s1.allow[0].name === '早遅手当', s1);
t('課税・非課税・社保の合計・課税対象額', s1.v.taxable === 205000 && s1.v.nontax === 10000 && s1.v.si === 29000 && s1.v.taxBase === 176000);
t('freee の写しに無い項目は値を作らない', s1.v.workDays === undefined && s1.v.workMin === undefined && s1.v.stdH === undefined);
const ct = mk('salary', '2026-11-27', { payments: [{ name: '基本給', amount: 200000 }, { name: '通勤手当', amount: 15000 }], taxable: 205000 });
t('「通勤手当」だけの行は非課税の合計で課税と分ける', ct.v.commute === 10000 && ct.v.commuteTax === 5000, ct.v);
const it = Object.assign(C.computeItem({ ym: '2027-01', period: { from: '2026-12-16', to: '2027-01-15' }, payDate: '2027-01-27', settings: { avg_month_hours_default: 172 },
  profile: { pay_type: 'monthly', base: 200000, gender: 'F', birth_date: '1990-02-03', entry_date: '2020-04-01', freee_emp_num: 'X001', avg_month_hours: 172, ins: { emp: { on: true } }, tax: { col: 'kou', dependents: 0, dependents_checked: true }, commute: { monthly: 4200 }, allowances: [{ code: 'q', amount: 10000 }] },
  allowanceDefs: [{ code: 'q', sec: 'pay', name: '資格手当', calc: 'fixed', order: 1 }], att: { workDays: 21, workMin: 10200, schedInMin: 10080, legalOverMin: 120, paidDays: 1 }, adjustments: [] }), { staff_id: 's-1', name: '見本 一' });
const a1 = F.slipOfApp(it, { kind: 'salary', pay_date: '2027-01-27', period: { from: '2026-12-16', to: '2027-01-15' }, profile: { pay_type: 'monthly', gender: 'F', birth_date: '1990-02-03', entry_date: '2020-04-01', freee_emp_num: 'X001', ins: { health: { on: true, std: 200000 } } } });
t('自社: 基本給・手当・通勤・残業・勤怠・標準報酬', a1.v.basic === 200000 && a1.allow[0].name === '資格手当' && a1.v.commute === 4200 && a1.v.otTotal > 0 && a1.v.workDays === 21 && a1.v.workMin === 10200 && a1.v.stdH === 200000 && a1.gender === '女性' && a1.pay_type === '月給', a1);
const paySum = (s) => s.v.basic + (s.v.board || 0) + (s.v.otTotal || 0) + (s.v.commute || 0) + (s.v.commuteTax || 0) + (s.v.absence || 0) + (s.v.late || 0) + s.allow.reduce((x, y) => x + y.amount, 0);
t('支給の行の和＝総支給（自社・freee）', paySum(a1) === a1.v.gross && paySum(s1) === s1.v.gross, [paySum(a1), a1.v.gross]);
t('同じ従業員番号の freee と自社は同じ人になる', a1.key === s1.key);
const b1 = mk('bonus', '2026-12-10', { gross: 100000, taxable: 100000, deduct: 7500, net: 92500, transfer: undefined, payments: [{ name: '賞与', amount: 100000 }], deductions: [{ name: '健康保険料', amount: 5000 }, { name: '雇用保険料', amount: 500 }, { name: '所得税', amount: 2000 }], attendances: [], overtime: [] });

console.log('\n— 2. 賃金台帳 —');
const two = mk('salary', '2026-11-27', { name: '見本 二', emp_num: 'X010', taxable: 203000, payments: [{ name: '基本給', amount: 203000 }, { name: '=危険', amount: 0 }, { name: '非課税通勤手当', amount: 12000 }] }, 2);
const all = [b1, a1, s1, two];
const defs = F.ledgerDefs(all).map((d) => d[0]);
const real = ['生年月日', '性別', '給与形態', '健康保険-標準報酬月額', '厚生年金-標準報酬月額', '賃金計算期間', '支給月日', '労働日数', '有休取得日数', '所定労働時間', '法定内残業時間', 'みなし外の法定内残業時間', '時間外労働時間', 'みなし外の時間外労働時間', '法定休日労働時間', '深夜労働時間', '60時間超時間外労働時間', '総勤務時間', '欠勤日数', '遅刻早退時間', '不足時間', '役員報酬', '基本給', '資格手当', '割増賃金合計', '課税通勤手当', '欠勤控除', '遅刻早退控除', '不足時間控除', '非課税通勤手当', '賞与', '課税支給額合計', '非課税支給額合計', '総支給額', '住民税', '健康保険料', '健康保険料(退職月分)', '介護保険料', '介護保険料(退職月分)', '厚生年金保険料', '厚生年金保険料(退職月分)', '雇用保険料', '社会保険料控除合計', '課税対象額', '所得税', '年末調整精算', '控除合計', '差引支給金額', '総振込額'];
t('行の並びは freee の実物と同じ（手当の名前と子ども・子育て支援金の行だけ増える）', JSON.stringify(defs.filter((d) => real.includes(d))) === JSON.stringify(real), defs);
const rounds = F.roundsOf(all);
t('列は給与（支給日の順）→賞与', rounds.map((r) => r.kind + r.pay_date).join() === 'salary2026-11-27,salary2027-01-27,bonus2026-12-10', rounds);
const ps = F.peopleOf(all), tb = F.ledgerTable(ps[0], rounds, F.ledgerDefs(all)), row = (n) => tb.find((r) => r[0] === n);
t('従業員番号の順・生年月日などは分かる回の値を全部の回に出す', ps[0].emp_num === 'X001' && row('生年月日').slice(1).join() === '1990/02/03,1990/02/03,1990/02/03,', row('生年月日'));
t('時間は「3時間15分」・総合計は和', row('時間外労働時間').join('|') === '時間外労働時間|3時間15分|2時間00分||5時間15分', row('時間外労働時間'));
t('賃金計算期間の書き方', row('賃金計算期間')[1] === '2026年10月16日〜2026年11月15日');
t('分からない項目は空欄・総合計は分かる回だけ', row('労働日数').join('|') === '労働日数||21||21', row('労働日数'));
const text = F.ledgerCsv(all), back = FS.parse(text);
t('CSV を今ある読み手で読み返せる（回は4つ・総合計は読まない）', !back.refused && back.rows.length === 4, back.rows && back.rows.length);
const r1 = back.rows.find((r) => r.name === '見本 一' && r.pay_date === '2026-11-27'), rb = back.rows.find((r) => r.kind === 'bonus');
t('読み返した額が元と同じ（総支給・課税・非課税・控除・差引・手当・マイナスの行）', r1 && r1.gross === 215000 && r1.taxable === 205000 && r1.nontax === 10000 && r1.deduct_total === 36000 && r1.net === 179000 && r1.income_tax === 3000 && r1.items['早遅手当'] === 3000 && r1.items['遅刻早退控除'] === -3000, r1);
t('読み返した賞与の額が元と同じ', rb && rb.gross === 100000 && rb.net === 92500 && rb.pay_date === '2026-12-10', rb);
t('式として読まれない（=危険 は無害化）', text.indexOf("\n'=危険") > 0);
const lh = F.ledgerHtml(all.concat(mk('salary', '2026-11-27', { name: '<b>x</b>', emp_num: 'X011' }, 3)), {}, { from: '2026-11', to: '2027-01', corp: '見本の事業者' });
t('紙は1人1ページ・見出しは freee と同じ書き方・esc', lh.pages === 3 && lh.html.indexOf('2026年11月〜2027年01月 賃金台帳 見本の事業者 従業員名：見本 一　従業員番号：X001　入社日：2020-04-01') > 0 && lh.html.indexOf('<b>x</b>') < 0 && lh.html.indexOf('1 / 3') > 0);

console.log('\n— 3. 一覧表 —');
const bt = F.listTable('bonus', [b1]).map((r) => r[0]);
t('賞与明細一覧表の行は freee の実物と同じ並び', bt.join() === '従業員名,従業員番号,賞与,総支給額,健康保険料,介護保険料,子ども・子育て支援金,厚生年金保険料,雇用保険料,社会保険料等控除合計,課税対象額,所得税,月次減税額（所得税の定額減税）,年末調整精算,控除合計,差引支給金額,健康保険料(会社負担分),介護保険料(会社負担分),子ども・子育て支援金(会社負担分),厚生年金保険料(会社負担分),子ども・子育て拠出金,雇用保険料(会社負担分)', bt);
t('会社負担は小数4けた・無い金額は 0', F.listTable('bonus', [b1]).find((r) => r[0] === '健康保険料(会社負担分)')[1] === '10,000.5000' && F.listTable('bonus', [b1]).find((r) => r[0] === '介護保険料')[1] === '0');
const lt = F.listTable('salary', [two, s1]);
t('給与明細一覧表: 人は従業員番号の順に横・勤怠の分からない項目は 0 にせず空欄', lt[0].join() === '従業員名,見本 一,見本 二' && lt.find((r) => r[0] === '労働日数')[1] === '' && lt.find((r) => r[0] === '時間外労働時間数（分）')[1] === '195');
const many = Array.from({ length: 31 }, (_, i) => mk('salary', '2026-11-27', { emp_num: 'X' + (100 + i) }, i + 1));
const mh = F.listHtml('salary', many, { ym: '2026-11', corp: '見本' });
t('15人ごとに分ける（31人＝3ページ）・題', mh.pages === 3 && (mh.html.match(/<section/g) || []).length === 3 && mh.html.indexOf('2026年11月分 給与明細一覧表 見本') > 0);

console.log('\n— 4. 画面とのつながり —');
const J = fs.readFileSync(path.join(ROOT, 'payroll.js'), 'utf8'), SRC = fs.readFileSync(path.join(ROOT, 'payroll-freee-forms.js'), 'utf8');
t('金額を隠す・鍵・覆いの3か所で捨てる', (J.match(/fzReset\(\); ffReset\(\);/g) || []).length === 3);
t('端末に残さない・console に出さない・HTML を直接入れない', !/localStorage|sessionStorage|console\.|innerHTML/.test(SRC));
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
