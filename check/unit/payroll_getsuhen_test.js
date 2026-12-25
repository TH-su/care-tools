/* 給与: 社会保険の等級の見直し（随時改定・payroll-getsuhen.js）の試験（2026-12-26 本人指示）
   架空の職員と架空の金額だけ。決まりの出典は日本年金機構「随時改定（月額変更届）」 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const G = require(path.join(ROOT, 'payroll-getsuhen.js')), R = require(path.join(ROOT, 'payroll-rates.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let ok = 0, ng = 0;
const t = (n, c, e) => { if (c) { ok++; console.log('  ✓ ' + n); } else { ng++; console.log('  ✗ ' + n + (e !== undefined ? ' → ' + JSON.stringify(e) : '')); } };

console.log('— 1. 固定の賃金の変化 —');
const D = { qual: { code: 'qual', name: '資格手当', sec: 'pay', attrs: {} }, dist: { code: 'dist', name: '移動', sec: 'pay', attrs: { social_ins: false } }, out: { code: 'out', name: '賃金控除', sec: 'deduct', attrs: { wage_out: true } }, meal: { code: 'meal', name: '食事代', sec: 'deduct', attrs: {} } };
const P = (o) => Object.assign({ pay_type: 'monthly', base: 200000, allowances: [], deductions: [], commute: { monthly: 5000 } }, o);
const fd = (a, b) => G.fixedDiff(P(a), P(b), D);
t('変わらない', fd({}, {}).dir === 0 && fd({}, {}).items.length === 0);
t('基本給が上がった', fd({}, { base: 210000 }).dir === 1);
t('手当が無くなった（下がった）・名前は定義から', (() => { const x = fd({ allowances: [{ code: 'qual', amount: 5000 }] }, {}); return x.dir === -1 && x.items[0].name === '資格手当' && x.items[0].d === -5000; })());
t('通勤手当の変化も固定の賃金', fd({}, { commute: { monthly: 8000 } }).dir === 1);
t('上がった物と下がった物がある時は向きを決めない', fd({}, { base: 210000, commute: { monthly: 0 } }).dir === null);
t('勤怠の手当（kt_）・社会保険の対象でない手当・ふつうの控除は見ない', fd({}, { allowances: [{ code: 'kt_night', amount: 1 }, { code: 'dist', amount: 9 }], deductions: [{ code: 'meal', amount: 3000 }] }).dir === 0);
t('賃金から外す控除が増えたら下がった', fd({}, { deductions: [{ code: 'out', amount: 3000 }] }).dir === -1);
t('給与形態が変わったら向きを決めない', fd({}, { pay_type: 'hourly', base: 1200 }).dir === null);
t('時給の人の1日の時間が変わったら向きを決めない・月給の人は見ない', G.fixedDiff(P({ pay_type: 'hourly', base: 1100, day_hours: 8 }), P({ pay_type: 'hourly', base: 1100, day_hours: 6 }), D).dir === null && fd({ day_hours: 8 }, { day_hours: 7 }).dir === 0);
t('役員は役員報酬を比べる', G.fixedDiff({ pay_type: 'board', board_pay: 300000 }, { pay_type: 'board', board_pay: 250000 }, D).dir === -1);

console.log('— 2. 報酬と日数 —');
const L = (code, amount, sec) => ({ sec: sec || 'pay', code, amount });
t('非課税の調整・社会保険の対象でない手当・控除を除き、通勤手当とマイナスの行は入れる', G.pay({ lines: [L('base', 200000), L('fqual', 5000), L('fdist', 700), L('commute', 8000), L('d:out', -1000), L('adj_nontax:0', 900), L('adj_commute', 100), L('health', 9999, 'deduct')] }, D).amount === 212100);
t('支給の調整があれば印', G.pay({ lines: [L('base', 1), L('adj:0', 5)] }, D).adj === true && G.pay({ lines: [L('base', 1)] }, D).adj === false);
const per = { from: '2026-12-16', to: '2027-01-15' };
t('月給: 暦の日数（欠勤なし）', G.baseDays(P({}), { workDays: 20 }, per) === 31);
t('月給: 欠勤があれば 予定の日数−欠勤（無給の休み・代休も引く）', G.baseDays(P({}), { schedDays: 21, absentDays: 3, specialUnpaidDays: 1, compDays: 1 }, per) === 16);
t('月給: 欠勤があるのに予定の日数が無ければ分からない', G.baseDays(P({}), { absentDays: 3 }, per) === null);
t('月給: 勤怠の控えが無ければ分からない・勤怠を使わない人と役員は暦の日数', G.baseDays(P({}), null, per) === null && G.baseDays(P({ no_attendance: true }), null, per) === 31 && G.baseDays({ pay_type: 'board' }, null, per) === 31);
t('途中の入社・退職は在籍の間だけ', G.baseDays(P({ entry_date: '2027-01-06' }), {}, per) === 10 && G.baseDays(P({ retire_date: '2026-12-31' }), {}, per) === 16);
t('時給: 出勤した日＋働いていない日の有休・取り込みの月分は労働日数に有休が入っている', G.baseDays({ pay_type: 'hourly' }, { workDays: 15, paidOffDays: 2, paidDays: 3 }, per) === 17 && G.baseDays({ pay_type: 'hourly' }, { workDays: 17, paidDays: 2, imported: { source: 'freee' } }, per) === 17);

console.log('— 3. 等級の差 —');
const S = (k, a, b) => { const s = G.step(R, k, a, b); return s && [s.d, s.hit, s.ask].join(); };
t('2等級上・下は対象の差', S('health', 260000, 290000) === '2,true,false' && S('health', 260000, 229999) === '-2,true,false');
t('1等級の差は対象でない', S('health', 260000, 289999) === '1,false,false');
t('厚年 31等級→665,000円以上で対象・未満は対象でない', S('pension', 620000, 665000) === '1,true,false' && S('pension', 620000, 664999) === '1,false,false');
t('厚年 2等級→83,000円未満で対象', S('pension', 98000, 82999) === '-1,true,false' && S('pension', 98000, 83000) === '-1,false,false');
t('健保 49等級→1,415,000円以上・2等級→53,000円未満で対象', S('health', 1330000, 1415000) === '1,true,false' && S('health', 1330000, 1414999) === '1,false,false' && S('health', 68000, 52999) === '-1,true,false' && S('health', 68000, 53000) === '-1,false,false');
t('いちばん下から1つ上・いちばん上から1つ下は、前の報酬を確かめる', S('pension', 88000, 93000) === '1,true,true' && S('pension', 650000, 634999) === '-1,true,true' && S('health', 58000, 63000) === '1,true,true' && S('health', 1390000, 1354999) === '-1,true,true');
t('表に無い標準報酬は数えない', G.step(R, 'health', 261000, 300000) === null);

console.log('— 4. 判定 —');
const YM = ['2026-12', '2027-01', '2027-02', '2027-03'];
const INS = (h) => ({ health: { on: true, std: h }, pension: { on: true, std: h } });
/* profs: 4か月分の設定の差分、pays: 4か月分の支給 */
function mk(profs, pays, o) {
  o = o || {};
  return YM.map((ym, i) => ({ ym, period: { from: G.shiftYm(ym, -1) + '-16', to: ym + '-15' }, defs: D, profiles: profs[i] ? { a: P(Object.assign({ ins: INS(260000) }, profs[i])) } : {}, names: { a: '見本 一郎' },
    items: o.ytd && o.ytd[i] != null ? null : pays[i] == null ? {} : { a: { lines: [L('base', pays[i])].concat(o.adj === i ? [L('adj:0', 1000)] : []) } }, ytd: o.ytd && o.ytd[i] != null ? { a: o.ytd[i] } : null,
    rows: { a: (o.rows && o.rows[i]) || { workDays: 20, schedDays: 21, absentDays: 0 } } }));
}
const J = (m, o) => G.judge(m, Object.assign({ rates: R, siMonth: 'next' }, o));
const up = [{}, { base: 240000 }, { base: 240000 }, { base: 240000 }];
let r = J(mk(up, [0, 290000, 290000, 290001]));
t('昇給から3か月・2等級上 → 対象・平均は円未満を切り捨て', r.done.length === 1 && r.done[0].state === 'target' && r.done[0].avg === 290000 && r.off.length === 0 && r.wait.length === 0, r);
t('改定は4か月目・翌月徴収ならその次の支給から・適用開始日は期間の始まり', r.revise === '2027-04' && r.payYm === '2027-05' && r.applyFrom === '2027-04-16', r);
t('当月徴収なら改定の月の支給から', (() => { const x = J(mk(up, [0, 1, 1, 1]), { siMonth: 'current' }); return x.payYm === '2027-04' && x.applyFrom === '2027-03-16'; })());
t('1等級の差 → 対象外（none）', J(mk(up, [0, 280000, 280000, 280000])).done[0].state === 'none');
t('昇給したのに等級が下がった → 対象外の一覧', (() => { const x = J(mk(up, [0, 220000, 220000, 220000])); return x.done.length === 0 && x.off.length === 1 && /逆/.test(x.off[0].why[0]); })());
t('固定の賃金が変わらず2等級上がった（残業）→ 対象外の一覧', (() => { const x = J(mk([{}, {}, {}, {}], [0, 300000, 300000, 300000])); return x.done.length === 0 && /変わっていません/.test(x.off[0].why[0]); })());
t('17日に届かない月 → 対象外', /17日/.test(J(mk(up, [0, 300000, 300000, 300000], { rows: [null, { schedDays: 21, absentDays: 6 }] })).off[0].why[0]));
t('日数が分からない・支給の調整・上げ下げの混在 → 確かめる', ['rows', 'adj'].every((k) => J(mk(up, [0, 300000, 300000, 300000], k === 'rows' ? { rows: [null, { absentDays: 1 }] } : { adj: 2 })).done[0].state === 'check')
  && J(mk([{}, { base: 240000, commute: { monthly: 0 } }, { base: 240000, commute: { monthly: 0 } }, { base: 240000, commute: { monthly: 0 } }], [0, 300000, 300000, 300000])).done[0].state === 'check');
t('自社の確定した回が無い月は freee の総支給で数えて印', (() => { const x = J(mk(up, [0, null, 290000, 290000], { ytd: [null, 290000] })).done[0]; return x.state === 'target' && x.ytd === true && x.avg === 290000; })());
t('支給がそろわない月がある → 確かめる', (() => { const x = J(mk(up, [0, null, 300000, 300000])).done[0]; return x.state === 'check' && /そろって/.test(x.why[0]); })());
t('途中の人（開いた月・前の月に変わった）は待つ一覧・判定する月', (() => { const x = J(mk([{}, {}, { base: 240000 }, { base: 240000 }], [0, 255000, 300000, 300000])).wait; return x.length === 1 && x[0].start === '2027-02' && x[0].end === '2027-04' && x[0].hint === true && x[0].n === 2; })());
t('前の月に設定の無い人（入社）は変わったと数えない', (() => { const x = J(mk([null, { base: 240000 }, { base: 240000 }, { base: 240000 }], [0, 255000, 255000, 255000])); return !x.done.length && !x.wait.length && !x.off.length; })());
t('社会保険に入っていない人・計算から外す人は出さない', [{ ins: {} }, { exclude: true }].every((z) => { const x = J(mk(up.map((u) => Object.assign({}, u, z)), [0, 300000, 300000, 300000])); return !x.done.length && !x.off.length; }));
t('4か月そろわない・率の部品が無い時は空', J([]).done.length === 0 && G.judge(mk(up, [0, 1, 1, 1]), {}).done.length === 0);
t('年をまたぐ月と、月末の無い日のずらし', G.shiftYm('2026-11', 3) === '2027-02' && G.shiftYm('2026-01', -1) === '2025-12' && G.shiftDate('2026-10-31', 4) === '2027-02-28');

const kt = (u, a) => [{ sec: 'pay', code: 'fkt_commute', name: '通勤手当（距離）', unit: u, amount: a || 9000 }];
const mkt = (u0, u1, n0) => { const m = mk([{}, {}, {}, {}], [240000, 291000, 291000, 291000]); m.forEach((x, i) => { x.items.a.lines = x.items.a.lines.concat(kt(i ? u1 : u0)); }); if (n0) m[0].items = null; return m; };
t('勤怠で数える手当の単価が上がった → 固定の賃金の変化に数えて対象', (() => { const x = J(mkt(300, 450)).done[0]; return x && x.state === 'target' && x.change.items[0].name === '通勤手当（距離）の単価' && x.change.items[0].d === 150; })());
t('単価が同じなら変化に数えない・前の月と比べられない時は「確かめて」と添える', !/勤怠で数える/.test(J(mkt(300, 300)).off[0].why[0]) && /勤怠で数える手当/.test(J(mkt(300, 300, true)).off[0].why[0]));
t('設定で固定の賃金にしていない定額の手当の変化は、対象と言い切らず確かめる', (() => { D.loose = { code: 'loose', name: '調整手当', sec: 'pay', calc: 'fixed', attrs: { fixed_wage: false } }; const n = { allowances: [{ code: 'loose', amount: 40000 }] }; const x = J(mk([{}, n, n, n], [0, 300000, 300000, 300000])).done[0]; return x.state === 'check' && /固定の賃金にしていない/.test(x.why[0]); })());
t('取り込みの印は true の形（payroll.js が直した形）でも読む', G.baseDays({ pay_type: 'hourly' }, { workDays: 16, paidDays: 3, imported: true }, per) === 16);
t('健保だけ2等級の時、厚年は「改定なし」と出す', (() => { const m = mk(up, [0, 82000, 82000, 82000]); m.forEach((x) => { x.profiles.a.ins = { health: { on: true, std: 68000 }, pension: { on: true, std: 88000 } }; }); return /健保 68,000 → <b>78,000|健保 68,000（改定なし）/.test(G.cardHtml({ state: 'ok', res: J(m) }, true)) && /厚年 88,000（改定なし）/.test(G.cardHtml({ state: 'ok', res: J(m) }, true)); })());

console.log('— 5. 描く・決まり —');
const m5 = mk(up, [0, 290000, 290000, 290000]); m5[3].names.a = '<img src=x onerror=1>'; D.qual.name = '資格手当';
const h = G.cardHtml({ state: 'ok', res: J(m5) }, true);
t('氏名をエスケープする・人数と適用開始日を出す', !/<img/.test(h) && /&lt;img/.test(h) && /届け出の対象 1人/.test(h) && /2027年4月16日/.test(h) && /自動では直しません/.test(h));
t('読んでいる間・読めない時の文', /読んでいます/.test(G.cardHtml(null, false)) && /読めませんでした/.test(G.cardHtml({ state: 'err' }, true)));
const src = read('payroll-getsuhen.js'), PJ = read('payroll.js'), PH = read('payroll.html');
t('部品は通信しない・端末に残さない・console に出さない', !/fetch\(|\.rpc\(|localStorage|sessionStorage|console\./.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
t('公開の許可・payroll-list.js より前に読む', read('.gitignore').split('\n').includes('!/payroll-getsuhen.js') && PH.indexOf('<script src="payroll-getsuhen.js?v=') > 0 && PH.indexOf('<script src="payroll-getsuhen.js?v=') < PH.indexOf('<script src="payroll-list.js?v='));
t('判定の結果は、金額を隠す・鍵・覆い・月分の切り替えで捨てる（賞与の合計と同じ4か所）と、読み直しで捨てる', (PJ.match(/taxB = null; shB = null;/g) || []).length === 4 && /\n    shB = null;/.test(PJ.slice(PJ.indexOf('function load(keepCalc)'), PJ.indexOf('function fail(e, where)'))));
t('カードの読み込みは読むだけの関数だけ', (() => { const f = PJ.slice(PJ.indexOf('function getsuhenReq'), PJ.indexOf('function getsuhenState')); const n = [...f.matchAll(/rpc\('([a-z_]+)'/g)].map((x) => x[1]); return n.length === 2 && n.every((x) => ['payroll_bootstrap', 'payroll_ytd_get'].includes(x)); })());
console.log('\n' + ok + ' 件合格 / ' + ng + ' 件不合格'); process.exit(ng ? 1 : 0);
