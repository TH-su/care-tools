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

console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
