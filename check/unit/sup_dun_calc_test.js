/* 消耗品管理のお支払いのご連絡の下書き・使った日の記録・回収率（sup-dun-calc.js・2026-12-15 本人指示）。架空データだけ。
   実行: node check/unit/sup_dun_calc_test.js
   守りたいこと:
     1. DB の答え（統合 0223）は形を確かめて揃え、崩れた行は捨てる。答え全体が崩れていれば null
     2. 期日内の入金: 予定日があり、予定日を過ぎたか入金を確かめた請求書だけを数える。予定日の当日の入金は期日内。
        額の足りない入金・予定日の後の入金は数えるが入金に入れない。予定日なし・まだ先の未入金は数えない
     3. 連絡の後の入金: 使った日の記録がある請求書だけを数え、最初に使った日以後に全額を確かめた分。記録を読めない時は null（「—」）
     4. 割合の文: 数える通数が0なら「—」（0% と言わない）
     5. 下書き: 1回目・2回目とも、氏名・対象の月・金額・振込先（ある時だけ）・問い合わせ先が入り、期限を切らず、行き違いの一文がある。
        避ける語（全角ダッシュ2つ・先日・平仮名の「よろしく」）を使わない
     6. 使った日の記録の前の確かめは DB と同じ規則 */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'sup-dun-calc.js'));
const P = require(path.join(__dirname, '..', '..', 'sup-pay-calc.js'));
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
const TODAY = '2026-12-15';

console.log('— 1. DB の答えを揃える —');
const RAW = { ok: true, rows: [
  { id: 1, ym: '2026-10', resident: 'T001', kind: 1, on: '2026-11-25', by: '架空 事務所' },
  { id: 2, ym: '2026-10', resident: 'T001', kind: 2, on: '2026-12-02', by: '' },
  { id: 3, ym: '2026-10', resident: 'T004', kind: 1, on: '2026-11-25', by: '' },
  { id: 4, ym: '2026-10', resident: '架空', kind: 1, on: '2026-11-25' },
  { id: 5, ym: '2026-10', resident: 'T005', kind: 3, on: '2026-11-25' },
  { id: 6, ym: '2026-10', resident: 'T005', kind: 1, on: '2026-02-30' },
  { id: '7', ym: '2026-10', resident: 'T005', kind: 1, on: '2026-11-25' },
  { id: 8, ym: '2026-11', resident: 'T002', kind: 1, on: '2026-12-14', by: '' }
] };
const R = C.normList(RAW);
t('形の違う4行を捨て、4行が残る', R && R.length === 4 && R.map(r => r.id).join() === '1,2,3,8', R);
t('崩れた答えは null', C.normList(null) === null && C.normList({ ok: false, rows: [] }) === null && C.normList({ ok: true, rows: 'x' }) === null);
const B = C.byInvoice(R);
t('請求書ごとにまとめ、いちばん早い使った日を first にする', B['2026-10|T001'].first === '2026-11-25' && B['2026-10|T001'].list.length === 2 && !B['2026-10|T002']);

console.log('— 2・3. 期日内の入金と連絡の後の入金 —');
const L = P.normList({ ok: true, invoices: [
  // 10月: T001 予定日 11/20・12/05 に全額（遅れ・連絡 11/25 の後）／T002 予定日 11/20・当日に全額（期日内）
  //       T003 予定日 11/20・11/18 に一部（数えるが入金でない）／T004 予定日 11/20・未入金（連絡あり）／T006 予定日なし・入金あり（数えない）
  { ym: '2026-10', resident: 'T001', billed: 4000, handedOn: '2026-11-01', pay: { due: '2026-11-20', paid: '2026-12-05', method: 'transfer', amount: 4000, src: 'hand', by: '' } },
  { ym: '2026-10', resident: 'T002', billed: 2000, handedOn: '2026-11-01', pay: { due: '2026-11-20', paid: '2026-11-20', method: 'debit', amount: 2000, src: 'hand', by: '' } },
  { ym: '2026-10', resident: 'T003', billed: 3000, handedOn: '2026-11-01', pay: { due: '2026-11-20', paid: '2026-11-18', method: 'cash', amount: 1000, src: 'hand', by: '' } },
  { ym: '2026-10', resident: 'T004', billed: 1500, handedOn: '2026-11-01', pay: { due: '2026-11-20', paid: null, method: null, amount: null, src: 'hand', by: '' } },
  { ym: '2026-10', resident: 'T006', billed: 1500, handedOn: '2026-11-01', pay: { due: null, paid: '2026-11-10', method: 'cash', amount: 1500, src: 'hand', by: '' } },
  // 11月: T002 予定日 12/20（まだ先・未入金＝数えない）／T005 予定日 12/20・12/01 に全額（期日内）／T007 予定日 12/10・未入金（過ぎた）
  { ym: '2026-11', resident: 'T002', billed: 2500, handedOn: '2026-12-01', pay: { due: '2026-12-20', paid: null, method: null, amount: null, src: 'hand', by: '' } },
  { ym: '2026-11', resident: 'T005', billed: 900, handedOn: '2026-12-01', pay: { due: '2026-12-20', paid: '2026-12-01', method: 'transfer', amount: 900, src: 'hand', by: '' } },
  { ym: '2026-11', resident: 'T007', billed: 800, handedOn: '2026-12-01', pay: { due: '2026-12-10', paid: null, method: null, amount: null, src: 'hand', by: '' } },
  { ym: '2026-11', resident: 'T008', billed: 800, handedOn: '2026-12-01', pay: null }
], orphans: [], due: [] });
const X = C.rates(L, R, '2026-09', '2026-11', TODAY);
const m10 = X.rows.find(r => r.ym === '2026-10'), m11 = X.rows.find(r => r.ym === '2026-11'), m09 = X.rows.find(r => r.ym === '2026-09');
t('新しい月が上', X.rows.map(r => r.ym).join() === '2026-11,2026-10,2026-09');
t('10月の期日内: 4通を数え、当日の全額の1通だけが期日内（遅れ・一部・未入金は入金に入れない・予定日なしは数えない）', m10.ontime.n === 1 && m10.ontime.d === 4, m10.ontime);
t('11月の期日内: 予定日がまだ先の未入金は数えない（2通のうち1通）', m11.ontime.n === 1 && m11.ontime.d === 2, m11.ontime);
t('10月の連絡の後: 連絡のある2通のうち、最初の連絡の後に全額の1通', m10.after.n === 1 && m10.after.d === 2, m10.after);
t('11月の連絡の後: 連絡した T002 はまだ未入金で 0/1', m11.after.n === 0 && m11.after.d === 1, m11.after);
t('記録の無い月は 0/0', m09.ontime.d === 0 && m09.after.d === 0);
t('合計', X.total.ontime.n === 2 && X.total.ontime.d === 6 && X.total.after.n === 1 && X.total.after.d === 3, X.total);
const X2 = C.rates(L, [{ id: 9, ym: '2026-10', rid: 'T001', kind: 1, on: '2026-12-06' }], '2026-10', '2026-10', TODAY);
t('最初の連絡より前の入金は「連絡の後」に入れない', X2.rows[0].after.n === 0 && X2.rows[0].after.d === 1, X2.rows[0].after);
const X3 = C.rates(L, [{ id: 9, ym: '2026-10', rid: 'T001', kind: 1, on: '2026-12-05' }], '2026-10', '2026-10', TODAY);
t('連絡と同じ日の入金は「連絡の後」に入れる', X3.rows[0].after.n === 1, X3.rows[0].after);
const LP = P.normList({ ok: true, invoices: [
  { ym: '2026-11', resident: 'T009', billed: 5000, handedOn: '2026-12-01', pay: { due: '2026-12-31', paid: '2026-12-10', method: 'transfer', amount: 3000, src: 'hand', by: '' } }
], orphans: [], due: [] });
t('予定日がまだ先の一部の入金は、予定日を過ぎるまで数えない（反証レビュー指摘4）', C.rates(LP, [], '2026-11', '2026-11', TODAY).rows[0].ontime.d === 0
  && C.rates(LP, [], '2026-11', '2026-11', '2027-01-05').rows[0].ontime.d === 1);
const X4 = C.rates(L, null, '2026-10', '2026-11', TODAY);
t('使った日を読めない時は連絡の後を null（期日内は出す）', X4.rows[0].after === null && X4.total.after === null && X4.total.ontime.d === 6);
t('月の形が違えば null', C.rates(L, R, '2026-13', '2026-11', TODAY) === null && C.rates(L, R, '2026-11', '2026-10', TODAY) === null);
t('sup-pay-calc の月ごとの表は変わらない（同じ答えに足しただけ）', P.months(L, '2026-10', '2026-11', TODAY).total.n === 9);

console.log('— 4. 割合の文 —');
t('3/4（75%）', C.rateText({ n: 3, d: 4 }) === '3/4（75%）');
t('1/3（33%）', C.rateText({ n: 1, d: 3 }) === '1/3（33%）');
t('0件・null は「—」', C.rateText({ n: 0, d: 0 }) === '—' && C.rateText(null) === '—');
t('0/2 は 0%（数える通数がある時）', C.rateText({ n: 0, d: 2 }) === '0/2（0%）');

console.log('— 5. 下書き —');
const O = { name: '見本 甲乙', ym: '2026-11', amount: 12345, due: '2026-12-10', facility: '見本ホーム', tel: '000-0000-0000', staff: '事務担当',
  bank: 'お振込先：見本銀行　本店　普通　1234567　口座名義：ミホン', firstOn: '2026-12-12' };
const d1 = C.draft(1, O), d2 = C.draft(2, O);
[['1回目', d1], ['2回目', d2]].forEach(([k, d]) => {
  t(k + ': 氏名・対象の月・金額が入る', d.indexOf('見本 甲乙様') >= 0 && d.indexOf('2026年11月分') >= 0 && d.indexOf('12,345円') >= 0, d);
  t(k + ': 振込先と問い合わせ先が入る', d.indexOf('お振込先：見本銀行') >= 0 && d.indexOf('見本ホーム（TEL 000-0000-0000・担当：事務担当）までご連絡ください') >= 0, d);
  t(k + ': 行き違いの一文がある', d.indexOf('行き違いでお手続きいただいておりましたら') >= 0);
  t(k + ': 期限を切らない（ご都合の良い際に・「まで」に日付を付けない）', d.indexOf('ご都合の良い際に') >= 0 && !/\d+日まで/.test(d), d);
  t(k + ': 避ける語を使わない', !/——|先日|よろしく|とはいっても|昨今/.test(d), d);
  t(k + ': 締めは「宜しく」', /どうぞ宜しくお願いいたします。$/.test(d));
});
t('1回目は予定日を書く', d1.indexOf('お支払いのご予定日（12月10日）を過ぎておりますが') >= 0, d1);
t('2回目は1回目の日を書き、ご相談と電話へつなぐ', d2.indexOf('12月12日にもご連絡さしあげました') >= 0 && d2.indexOf('ご相談させていただきます') >= 0 && d2.indexOf('事業所へお電話') >= 0, d2);
const d3 = C.draft(2, Object.assign({}, O, { firstOn: '', bank: '', staff: '' }));
t('1回目の記録が無い2回目は「前回も」・振込先が無ければ行を出さない・担当が無ければ書かない',
  d3.indexOf('前回もご連絡さしあげました') >= 0 && d3.indexOf('お振込先') < 0 && d3.indexOf('（TEL 000-0000-0000）') >= 0, d3);
const d4 = C.draft(1, { ym: '2026-11', amount: 10, due: '2026-12-10' });
t('氏名・施設情報が無くても崩れない（ご入居者様・問い合わせの行を出さない）', d4.indexOf('ご入居者様の2026年11月分') >= 0 && d4.indexOf('ご不明な点') < 0 && d4.indexOf('undefined') < 0, d4);
t('知らない回は空', C.draft(3, O) === '');

console.log('— 6. 使った日の記録の前の確かめ —');
const U = { ym: '2026-11', rid: 'T001', kind: 1, on: TODAY };
t('良ければ空', C.checkUse(U, TODAY) === '');
t('月・番号・回・日の形', C.checkUse(Object.assign({}, U, { ym: '2026-13' }), TODAY) === 'badym'
  && C.checkUse(Object.assign({}, U, { rid: '架空甲' }), TODAY) === 'badresident'
  && C.checkUse(Object.assign({}, U, { kind: 3 }), TODAY) === 'badkind'
  && C.checkUse(Object.assign({}, U, { on: '2026-12-17' }), TODAY) === 'badon'
  && C.checkUse(Object.assign({}, U, { on: '2019-12-31' }), TODAY) === 'badon'
  && C.checkUse(Object.assign({}, U, { on: '2026-12-16' }), TODAY) === '');

console.log('\n' + pass + ' 件合格・' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
