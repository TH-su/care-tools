/* 月の請求の下書きの純関数（month-bill-calc.js）の試験（2026-12-26 新設・本人指示「提案書の残り（未着手）から進めて」2026-12-26）
   実行: node check/unit/month_bill_calc_test.js
   守ること: 施設の利用料は収支の見通し（revenue-calc.js）の「お金が入る月」の額と1円も違わない／自費は res-svc-calc.js・消耗品は supplies-calc.js の額と同じ／
            前の月の請求にあって消えた項目を必ず出す／読めていない物を0円と言わない／2か月分の消耗品が重なる方を知らせる
   ★データはすべて架空・金額も架空。出力に console を使わない。 */
'use strict';
const path = require('path');
const at = (f) => require(path.join(__dirname, '..', '..', f));
const R = at('revenue-calc.js'), V = at('res-svc-calc.js'), P = at('supplies-calc.js'), Y = at('sup-pay-calc.js'), B = at('month-bill-calc.js');

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

const FEES = { '要介護1': 100000, '要介護2': 99000, '要介護3': 98000 }, STOP = { meal: 30000, utility: 9000 };
const RATES = [{ from: '2000-01', ex: 1000, me: 2000, ti: 3000, unit: 100, tax: 10, rev: 1 }];
const ITEMS = [{ id: 'a', name: '架空おむつ', billType: 'unit', taxRate: 10 }, { id: 'b', name: '架空パッド', billType: 'unit', taxRate: 10 }];
const res = (key, o) => Object.assign({ key, name: '架空 ' + key, careLevel: '要介護1', admit: '2025-01-15', leave: '', absences: [] }, o || {});
let seq = 0;
const out = (rid, date, itemId, amount) => ({ id: 'm' + (++seq), type: 'out', residentId: rid, date, itemId, qty: 1, amount });
const svcRow = (rid, from, o) => Object.assign({ rid, from, ex: false, me: false, ti: false, mi: 0, to: null, ty: 0, rev: 1 }, o);
const pay = (l) => Y.normList({ ok: true, invoices: l.map((x) => Object.assign({ handedOn: '2026-11-10', pay: null }, x)), orphans: [], due: [] });
const run = (o) => B.build(Object.assign({ ym: '2026-12', today: '2026-12-26', residents: [], names: {}, fees: FEES, stop: STOP, svc: { rates: RATES, rows: [] }, sup: { items: ITEMS, prices: {}, closed: ['2026-10', '2026-11'], moves: [] }, pay: pay([]) }, o), { R, V, P, Y });
const row = (b, k) => b.rows.find((r) => r.key === k);
const lab = (r) => r.lines.map((l) => l.label);

say('— 施設の利用料 —');
{
  const L = [res('ふつう'), res('入居', { admit: '2026-12-10' }), res('入院', { absences: [{ from: '2026-11-11', to: '2026-11-21' }] }), res('退去', { leave: '2026-12-10' }), res('退去予定', { leave: '2027-01-10' }), res('来月入居', { admit: '2027-01-05' }), res('前に退去', { leave: '2026-11-20', absences: [{ from: '2026-11-15', to: '2026-11-21' }] })];
  const b = run({ residents: L });
  const M = R.compute({ residents: L, start: '2026-12', months: 1, fees: FEES, absentStop: STOP }).months[0];
  t('収支の見通しの「12月に入る施設の利用料」と、1人ずつも合計も一致する', M.rows.every((r) => (row(b, r.key) || { fac: 0, off: 0 }).fac + (row(b, r.key) || { off: 0 }).off === r.facility) && b.sums.fac + b.sums.off === M.facility && b.total === M.facility, { b: b.sums, m: M.facility });
  const P1 = R.compute({ residents: L, start: '2026-11', months: 1, fees: FEES, absentStop: STOP }).months[0];
  t('前の月の請求も、11月に入る額と一致する', b.prevTotal === P1.facility, [b.prevTotal, P1.facility]);
  t('ふつうの方は翌月分だけ', lab(row(b, 'ふつう')).join() === '施設の利用料 1月分' && row(b, 'ふつう').total === 100000 && !row(b, 'ふつう').check);
  t('月の途中の入居は、当月の日割りと翌月分を一緒に', lab(row(b, '入居')).join() === '施設の利用料 12月分,施設の利用料 1月分' && row(b, '入居').lines[0].yen === Math.round(100000 * 22 / 31) && row(b, '入居').status === 'new' && /12\/10 入居/.test(row(b, '入居').notes.join()));
  t('入院の日数分の食費・光熱費を差し引く', row(b, '入院').off === -13000 && /11月の入院 10日分/.test(row(b, '入院').lines[1].detail), row(b, '入院'));
  t('退去した月は請求が無くなり、返す分を知らせる（合計には入れない）', row(b, '退去').status === 'gone' && row(b, '退去').total === 0 && row(b, '退去').notes.join().includes(R.yen(100000 - Math.round(100000 * 10 / 31)) + '円を返す分'), row(b, '退去'));
  t('翌月の退去は退去日までの日割り', row(b, '退去予定').total === Math.round(100000 * 10 / 31) && /1\/10 退去の予定/.test(row(b, '退去予定').notes.join()));
  t('翌月に入居する方は、まだ請求しない', !row(b, '来月入居'));
}
{
  const b = run({ residents: [res('度なし', { careLevel: '' }), res('額なし', { careLevel: '要介護5' }), res('生保', { welfare: true }), res('日なし', { admit: '' })] });
  t('介護度・額・入居日が無い方と生活保護の方を、額を推測せずに知らせる', b.noLevel === 1 && b.noFee === 1 && ['度なし', '額なし', '生保', '日なし'].every((k) => row(b, k) && row(b, k).check), b.rows);
}

say('— 自費サービスと消耗品 —');
{
  const o = { residents: [res('A'), res('B'), res('C', { admit: '2026-12-01' })],
    svc: { rates: RATES, rows: [svcRow('A', '2000-01', { ex: true, mi: 40, to: true, ty: 1500 }), svcRow('B', '2000-01', { me: true }), svcRow('B', '2026-11', {}), svcRow('C', '2000-01', { ex: true })] },
    sup: { items: ITEMS, prices: {}, closed: ['2026-10'], moves: [out('A', '2026-11-02', 'a', 500), out('A', '2026-11-09', 'a', 500), out('A', '2026-10-09', 'a', 700), out('A', '2026-10-09', 'b', 300), out('B', '2026-11-09', 'b', null), out('', '2026-11-09', 'b', 80), out('Z', '2026-11-09', 'b', 90), Object.assign(out('A', '2026-11-20', 'b', 999), { voided: true }), out('A', '2026-12-02', 'b', 999)] }, names: { Z: '架空 前の方' } };
  const b = run(o), a = row(b, 'A'), s = V.monthTotal(o.svc.rows[0], RATES[0]);
  t('自費は1項目ずつ、res-svc-calc と同じ額', a.svc === s.total && a.lines.filter((l) => l.group === 'svc').length === 3 && /1か月 40分/.test(JSON.stringify(a.lines)), a.lines);
  t('消耗品は前の月に使った分だけを品目ごとに（取り消し・今月の分は入れない）', a.sup === 1000 && a.lines.filter((l) => l.group === 'sup').length === 1 && /2回/.test(a.lines[a.lines.length - 1].detail));
  t('前の月にあって消えた品目を出す', a.gone.length === 1 && a.gone[0].label === '架空パッド' && a.gone[0].prev === 300 && /消えた項目：架空パッド/.test(B.words(a).join()), a.diffs);
  t('増えた品目は、前の月の額とこの月の額が並ぶ', a.diffs.some((x) => x.kind === 'up' && x.label === '架空おむつ' && x.prev === 700 && x.cur === 1000), a.diffs);
  t('使うのをやめた自費も「消えた」に出る', row(b, 'B').gone.some((x) => x.label === '食事サポートパック'), row(b, 'B'));
  t('入居する前の月の自費は入れない', row(b, 'C').svc === 0);
  t('金額の無い記録・共用の分・対象に居ない方の記録を数えて知らせる', b.noAmount === 1 && b.shared === 1 && /金額の分からない記録が1回/.test(row(b, 'B').notes.join()) && row(b, 'Z').name === '架空 前の方' && row(b, 'Z').sup === 90, b);
  t('締めていない月の消耗品だと分かる', b.open === true && run({}).open === false);
  t('合計は1人ずつの合計・区分ごとの合計と一致する', b.total === b.rows.reduce((n, r) => n + r.total, 0) && b.total === b.sums.fac + b.sums.off + b.sums.svc + b.sums.sup && b.rows.every((r) => r.total === r.lines.reduce((n, l) => n + l.yen, 0)));
  const n = run(Object.assign({}, o, { svc: null, sup: null, pay: null }));
  t('読めていない物は0円と言わず、名前を返す', n.missing.join() === '自費サービス・トロミ代,消耗品' && !n.open && row(n, 'A').gone.length === 0, n.missing);
  const r0 = run(Object.assign({}, o, { svc: { rates: [], rows: o.svc.rows } }));
  t('自費の単価が無い時は、額を出さずに知らせる', r0.noRate === true && row(r0, 'A').svc === 0);
}

say('— 消耗品の請求の遅れ —');
{
  const sup = { items: ITEMS, prices: {}, closed: [], moves: ['A', 'B', 'C', 'D'].reduce((l, k) => l.concat([out(k, '2026-10-05', 'a', 400), out(k, '2026-11-05', 'a', 600)]), []) };
  const L = ['A', 'B', 'C', 'D'].map((k) => res(k)), paid = (n) => ({ due: '2026-11-27', paid: '2026-11-27', method: 'debit', amount: n, src: 'hand', by: '' });
  const b = run({ residents: L, sup, pay: pay([{ ym: '2026-10', resident: 'A', billed: 400, pay: { due: '2026-11-27', paid: null, method: null, amount: null, src: 'hand', by: '' } }, { ym: '2026-10', resident: 'B', billed: 400, pay: paid(400) }, { ym: '2026-10', resident: 'D', billed: 400, pay: paid(100) }]) });
  t('入金を確かめていない前の月の分があり、この月の分と重なる方を知らせる', /10月分 400円 の消耗品の入金をまだ確かめていません（11月分と重なります）。予定日を過ぎています/.test(row(b, 'A').notes.join()), row(b, 'A').notes);
  t('入金済みの方には出さない・足りない方は足りない分だけ', !row(b, 'B').check && /10月分 300円/.test(row(b, 'D').notes.join()));
  t('請求書を渡した記録が無い方を知らせる', /10月分の消耗品 400円の請求書を渡した記録がありません（11月分と重なります）/.test(row(b, 'C').notes.join()));
  const z = run({ residents: L, sup, names: { Q: '架空 退去済' }, pay: pay([{ ym: '2026-09', resident: 'Q', billed: 500, pay: { due: '2026-10-27', paid: null, method: null, amount: null, src: 'hand', by: '' } }]) });
  t('名簿の対象から外れた方の未入金も落とさない', !!row(z, 'Q') && row(z, 'Q').name === '架空 退去済' && /9月分 500円/.test(row(z, 'Q').notes.join()) && row(z, 'Q').total === 0);
  const y = run({ residents: L, sup, pay: pay([{ ym: '2026-10', resident: 'A', billed: 400 }]) });
  t('入金の記録を1件も使っていない時は、全員を「入金がまだ」と言わない', y.payUsed === false && !/入金をまだ/.test(JSON.stringify(y.rows)));
  const n = run({ residents: L, sup });
  t('渡した記録がその月に1件も無い時は、全員を「渡していない」と言わない', n.notHandedKnown === false && n.rows.every((r) => !/渡した記録/.test(r.notes.join())));
}

say('— 写す形 —');
{
  const x = B.tsv(run({ residents: [res('A', { name: '=架空\t名' }), res('B', { absences: [{ from: '2026-11-11', to: '2026-11-21' }] })] })).split('\n');
  t('見出しと人数分の行・列の数がそろう・式と読まれない・負の数はそのまま', x.length === 3 && x.every((l) => l.split('\t').length === 9) && x[1].startsWith("'=架空 名") && x[2].split('\t')[2] === '-13000', x);
}

say('\n' + pass + ' 合格 / ' + fail + ' 不合格');
process.exit(fail ? 1 : 0);
