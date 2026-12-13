/* 消耗品管理の渡した請求書の入金の記録・月ごとの表・freee の入金の CSV の当て（sup-pay-calc.js・2026-12-13 本人指示）。架空データだけ。
   実行: node check/unit/sup_pay_calc_test.js
   守りたいこと:
     1. DB の答え（統合 0216）は形を確かめて揃え、崩れた行は捨てる。答え全体が崩れていれば null
     2. 状態: 確かめ済み（額が足りる・足りない）・予定日を過ぎた・まだ先・予定日なし。予定日の当日は「過ぎた」に数えない
     3. 月ごとの表: 請求額は渡した時の額・入金額は確かめた額（控えを取り消した後に残った入金も入れる）・未入金は1通ごとに足りない分だけ
     4. メニューの札の控えは予定日の日付と数えた日だけ（氏名・番号・額を入れない）
     5. 記録の前の確かめは DB と同じ規則
     6. CSV: UTF-8・Shift_JIS・引用符・入金の行だけ・出金と0円を捨てる・見出しの語で列を当てる
     7. 当て: 金額と日付だけ。同じ額の方が2人いれば2人とも候補（自動で決めない）・確かめ済みは当てない・1行は1件にだけ */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'sup-pay-calc.js'));
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
const TODAY = '2026-12-13';
const DB = {
  ok: true,
  invoices: [
    { ym: '2026-11', resident: 'T001', billed: 5000, handedOn: '2026-12-01', handMethod: 'hand', pay: { due: '2026-12-10', paid: null, method: null, amount: null, src: 'hand', by: '架空 事務所' } },
    { ym: '2026-11', resident: 'T002', billed: 3000, handedOn: '2026-12-01', handMethod: 'mail', pay: { due: '2026-12-13', paid: null, method: null, amount: null, src: 'hand', by: '' } },
    { ym: '2026-11', resident: 'T003', billed: 3000, handedOn: '2026-12-02', handMethod: 'hand', pay: null },
    { ym: '2026-10', resident: 'T001', billed: 4000, handedOn: '2026-11-01', handMethod: 'hand', pay: { due: '2026-11-20', paid: '2026-11-18', method: 'debit', amount: 4000, src: 'csv', by: '' } },
    { ym: '2026-10', resident: 'T002', billed: 2000, handedOn: '2026-11-01', handMethod: 'hand', pay: { due: null, paid: '2026-11-19', method: 'cash', amount: 1500, src: 'hand', by: '' } },
    { ym: '2026-10', resident: '架空', billed: 1, handedOn: '2026-11-01', pay: null },
    { ym: '2026-10', resident: 'T009', billed: 1, handedOn: '2026-11-01', pay: { paid: '2026-11-01', method: 'card', amount: 1 } }
  ],
  orphans: [{ ym: '2026-10', resident: 'T004', pay: { due: null, paid: '2026-11-05', method: 'transfer', amount: 700, src: 'hand', by: '' } }],
  due: ['2026-12-10', '2026-12-13']
};

console.log('— 1. DB の答えを揃える —');
const L = C.normList(DB);
t('形の違う2行を捨て、5通が残る', L && L.invoices.length === 5 && L.bad === 2, L && L.bad);
t('orphans・due を受け取る', L.orphans.length === 1 && L.due.join() === '2026-12-10,2026-12-13');
t('崩れた答えは null', C.normList(null) === null && C.normList({ ok: false }) === null && C.normList({ ok: true, invoices: 'x' }) === null);
t('due が崩れていれば due だけ null（札を書かない）', C.normList({ ok: true, invoices: [], due: ['2026-13-01'] }).due === null);
t('確かめた日があるのに方法・額の無い行は捨てる', C.normList({ ok: true, invoices: [{ ym: '2026-11', resident: 'T1', billed: 1, pay: { paid: '2026-12-01', method: 'cash' } }] }).invoices.length === 0);
t('同じ月・同じ方の2行目は捨てる', C.normList({ ok: true, invoices: [DB.invoices[0], DB.invoices[0]] }).invoices.length === 1);

console.log('— 2. 状態 —');
const st = L.invoices.map(i => i.rid + i.ym + ':' + C.status(i, TODAY)).join(' ');
t('過ぎた・当日はまだ・予定日なし・確かめ済み・足りない', st === 'T0012026-11:over T0022026-11:wait T0032026-11:nodue T0012026-10:paid T0022026-10:part', st);
t('予定日を過ぎたのは1通（当日は数えない）', C.overdue(L, TODAY).length === 1 && C.overdue(L, TODAY)[0].rid === 'T001');
t('翌日になれば当日の分も過ぎた', C.overdue(L, '2026-12-14').length === 2);

console.log('— 3. 月ごとの表 —');
const M = C.months(L, '2026-10', '2026-11', TODAY);
const nov = M.rows[0], oct = M.rows[1];
t('新しい月が上', nov.ym === '2026-11' && oct.ym === '2026-10');
t('11月: 3通・請求 11000・入金 0・未入金 11000・過ぎた1', nov.n === 3 && nov.billed === 11000 && nov.received === 0 && nov.unpaid === 11000 && nov.over === 1, nov);
t('10月: 2通・請求 6000・入金 4000+1500+取り消し後の700・未入金は足りない500だけ', oct.n === 2 && oct.billed === 6000 && oct.received === 6200 && oct.unpaid === 500 && oct.orphan === 1, oct);
t('合計', M.total.billed === 17000 && M.total.received === 6200 && M.total.unpaid === 11500 && M.total.over === 1, M.total);
t('範囲の誤りは null・記録の無い月は0の行', C.months(L, '2026-11', '2026-10', TODAY) === null && C.months(L, '2026-09', '2026-09', TODAY).rows[0].n === 0);
t('年をまたぐ月の並び', C.months(L, '2025-12', '2026-01', TODAY).rows.map(r => r.ym).join() === '2026-01,2025-12');

console.log('— 4. メニューの札の控え —');
const md = C.menuDue(L.due, TODAY);
t('日付と数えた日だけ', JSON.stringify(md) === '{"v":1,"at":"2026-12-13","sup":true,"due":["2026-12-10","2026-12-13"]}', md);
t('形が違えば null', C.menuDue(['x'], TODAY) === null && C.menuDue(null, TODAY) === null && C.menuDue([], 'x') === null);

console.log('— 5. 記録の前の確かめ —');
const base = { ym: '2026-11', rid: 'T001', due: '2026-12-20', paid: '', method: '', amount: null, src: 'hand' };
t('予定日だけは良い', C.checkPay(base, TODAY) === '');
t('確かめた日には方法と額が要る', C.checkPay(Object.assign({}, base, { paid: '2026-12-10' }), TODAY) === 'badmethod'
  && C.checkPay(Object.assign({}, base, { paid: '2026-12-10', method: 'transfer' }), TODAY) === 'badamount'
  && C.checkPay(Object.assign({}, base, { paid: '2026-12-10', method: 'transfer', amount: 5000 }), TODAY) === '');
t('確かめた日は明日まで・予定日は400日後まで', C.checkPay(Object.assign({}, base, { paid: '2026-12-15', method: 'cash', amount: 1 }), TODAY) === 'badpaid'
  && C.checkPay(Object.assign({}, base, { due: '2028-12-01' }), TODAY) === 'baddue');
t('番号・月・どこから', C.checkPay(Object.assign({}, base, { rid: '架空' }), TODAY) === 'badresident'
  && C.checkPay(Object.assign({}, base, { ym: '2026-13' }), TODAY) === 'badym' && C.checkPay(Object.assign({}, base, { src: 'api' }), TODAY) === 'badsrc');

console.log('— 6. CSV —');
const csv1 = '﻿"取引日","入金額","出金額","摘要"\r\n"2026/12/05","5,000","","ﾌﾘｺﾐ ｶｸｳ ﾀﾛｳ"\r\n2026/12/06,,1200,電気代\r\n2026/12/07,3000,,"ｶｸｳ ""ﾊﾅｺ"""\r\n2026/12/08,0,,\r\n';
const tb = C.parseCsv(csv1);
t('引用符・BOM・CRLF', tb.length === 5 && tb[1][1] === '5,000' && tb[3][3] === 'ｶｸｳ "ﾊﾅｺ"', tb);
const cols = C.guessCols(tb[0]);
t('見出しの語で列を当てる', cols.date === 0 && cols.inAmt === 1 && cols.outAmt === 2 && cols.memo === 3, cols);
const rs = C.csvRows(tb, cols);
t('入金の行だけ（出金・0円を捨てる）', rs.ok && rs.rows.length === 2 && rs.skip.out === 1 && rs.skip.zero === 1 && rs.rows[0].amount === 5000 && rs.rows[0].date === '2026-12-05', rs);
const tb2 = C.parseCsv('収支区分,発生日,決済日,取引先,金額\n収入,2026-12-01,2026-12-09,架空 次郎,3000\n支出,2026-12-01,2026-12-09,架空商店,900\n');
const c2 = C.guessCols(tb2[0]);
t('区分の列と「金額」の形（決済日を日付に使う）', c2.date === 2 && c2.amount === 4 && c2.dir === 0 && c2.memo === 3, c2);
const r2 = C.csvRows(tb2, c2);
t('支出を捨てる', r2.rows.length === 1 && r2.rows[0].date === '2026-12-09' && r2.skip.out === 1, r2);
t('日付・金額の列が無ければ止める', C.csvRows(tb2, { date: -1, amount: 4 }).reason === 'nocol');
t('引用符が閉じていなければ null', C.parseCsv('a,"b\n') === null);
t('全角の数字・円・和暦でない年月日', C.amtOf('５,０００円') === 5000 && C.dateOf('2026年12月5日') === '2026-12-05' && C.dateOf('2026/02/30') === '');
const sj = C.decode(Buffer.from([0x83, 0x65, 0x83, 0x58, 0x83, 0x67]), l => new TextDecoder(l));
t('UTF-8 で読めなければ Shift_JIS（テスト）', sj.enc === 'Shift_JIS' && sj.text === 'テスト', sj);
t('UTF-8 はそのまま（BOM を外す）', C.decode(Buffer.from('﻿日付', 'utf8'), l => new TextDecoder(l)).text === '日付');

console.log('— 7. 当て —');
const mt = C.match(rs.rows, L, TODAY);
t('5000円の行は T001 の11月だけ（10月は確かめ済み）', mt[0].cands.length === 1 && mt[0].cands[0].rid === 'T001' && mt[0].cands[0].ym === '2026-11', mt[0]);
t('3000円の行は同じ額の2人とも候補（自動で決めない）', mt[1].cands.length === 2 && mt[1].cands.map(c => c.rid).sort().join() === 'T002,T003', mt[1]);
t('近い方が先（入金 12/07: T003 は渡した日 12/02 から5日・T002 は予定日 12/13 まで6日）', mt[1].cands[0].rid === 'T003' && mt[1].cands[0].gap === 5, mt[1].cands);
const far = C.match([{ i: 1, date: '2027-08-01', amount: 5000, memo: '' }], L, TODAY);
t('渡した日から180日を過ぎた入金は候補にしない', far[0].cands.length === 0);
const early = C.match([{ i: 1, date: '2026-11-20', amount: 5000, memo: '' }], L, TODAY);
t('渡した日より8日以上前の入金は候補にしない', early[0].cands.length === 0);
t('1行を2件に・1件を2行に当てると止める', C.checkPicks([{ i: 1, ym: '2026-11', rid: 'T002' }, { i: 2, ym: '2026-11', rid: 'T002' }]).length === 1
  && C.checkPicks([{ i: 1, ym: '2026-11', rid: 'T002' }, { i: 2, ym: '2026-11', rid: 'T003' }]).length === 0);

console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
