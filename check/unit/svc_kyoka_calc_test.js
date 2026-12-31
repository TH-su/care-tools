/* 通所のサービス提供体制強化加算の「介護福祉士の割合」の純関数（svc-kyoka-calc.js）の試験（2026-12-31）
   実行: node check/unit/svc_kyoka_calc_test.js
   ★架空の id と値だけ。期待値は決まり（前月の末日・常勤の時間が上限・月の合計で1回だけ切り捨て・3月を除く11か月）から手で出した数 */
'use strict';
const A = require('../../staff-actual-calc.js');
const C = require('../../svc-kyoka-calc.js');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); } }
const cw = (d) => [{ code: 'jitsumu', acquiredOn: '2010-01-01' }, { code: 'cw', acquiredOn: d }];

console.log('— 資格をいつの時点で見るか（各月の前月の末日） —');
t('前月の末日ちょうどに取った方は、その月から数える', C.qualAt(cw('2025-03-31'), '2025-04') === 'yes');
t('月の1日に取った方は、その月は数えず次の月から数える', C.qualAt(cw('2025-04-01'), '2025-04') === 'no' && C.qualAt(cw('2025-04-01'), '2025-05') === 'yes');
t('うるう年の2月29日・年をまたぐ月', C.qualAt(cw('2024-02-29'), '2024-03') === 'yes' && C.qualAt(cw('2025-12-31'), '2026-01') === 'yes' && C.qualAt(cw('2026-01-01'), '2026-01') === 'no');
t('取得日が無い・崩れた日付・実在しない日は「未確認」', [undefined, '', '2020', '2020/04/01', '2025-02-30', '2025-13-01'].every((d) => C.qualAt(cw(d), '2026-01') === 'unknown'));
t('介護福祉士の印が無い方・資格の欄が無い方は数えない', C.qualAt([{ code: 'jitsumu', acquiredOn: '2010-01-01' }], '2026-01') === 'no' && C.qualAt(null, '2026-01') === 'no' && C.qualAt([null], '2026-01') === 'no');

t('資格の行が2つある時は、読める取得日のいちばん早い物を使う（並び順によらない・読めない行は飛ばす）', C.qualAt(cw('2025-06-01').concat(cw('2020-04-01')), '2025-05') === 'yes' && C.qualAt(cw('').concat(cw('2020-04-01')), '2025-05') === 'yes' && C.qualAt(cw('').concat(cw('')), '2025-05') === 'unknown');
console.log('— 職種 —');
const role = (s) => { const r = C.careRole(s); return (r.care ? 'care' : '-') + (r.multi ? '+multi' : ''); };
t('介護職員は数える', ['介護職員', '介護リーダー', '介護職員（介護福祉士）', '介護福祉士・介護職員'].every((s) => role(s) === 'care'));
t('ほかの職種に添えた「介護福祉士」は資格の名前で、介護職員の根拠にしない', ['生活相談員（介護福祉士）', '生活相談員・介護福祉士', '看護職員（介護福祉士）', '介護福祉士・事務'].every((s) => role(s) === '-'), role('生活相談員（介護福祉士）'));
t('職種の欄が「介護福祉士」だけの方は介護職員に数える（本人指示 2026-12-31）', ['介護福祉士', '主任介護福祉士', '介護福祉士（常勤）', '介護福祉士　パート'].every((s) => role(s) === 'care'), role('介護福祉士'));
t('常勤・非常勤・パート・リーダー・主任・正社員・兼務は、ほかの職種に数えない', ['常勤', '非常勤', 'パート', 'リーダー', '主任', '正社員', '兼務'].every((s) => role('介護職員（' + s + '）') === 'care' && role(s + '・介護職員') === 'care' && role(s) === '-'));
t('全角と半角のカンマ・アンド・プラスでも分ける', ['，', ',', '＆', '&', '＋', '+'].every((s) => role('介護職員' + s + '生活相談員') === 'care+multi'), role('介護職員，生活相談員'));
t('介護支援専門員・ケアマネは介護職員に数えない', role('介護支援専門員') === '-' && role('主任介護支援専門員') === '-' && role('ケアマネージャー') === '-' && role('看護職員') === '-' && role('') === '-' && role(null) === '-');
t('ほかの職種と並ぶ時は「兼ねる」', ['管理者・介護職員', '生活相談員／介護職員', '介護職員/機能訓練指導員', '介護職員、看護職員', '管理者　介護職員', '介護支援専門員・介護職員'].every((s) => role(s) === 'care+multi'));
t('介護の語だけが並ぶ時は「兼ねる」にしない', role('介護職員・介護福祉士') === 'care');

t('「兼」と括弧でも分ける', ['管理者兼介護職員', '介護職員（生活相談員）', '介護職員(運転手)', '介護職員 兼 看護職員'].every((s) => role(s) === 'care+multi') && role('介護職員（兼務）') === 'care');
t('介護事務・介護タクシー・介護保険の係は数えない・ヘルパーとケアワーカーも数えない', ['介護事務', '介護タクシー運転手', '介護保険担当', 'ヘルパー', 'ケアワーカー'].every((s) => role(s) === '-') && role('介護事務・介護職員') === 'care+multi');
console.log('— 1か月の値（28日の月: 常勤の時間は 40時間×4週＝9600分） —');
const M = (staff, days) => C.monthOf({ ym: '2026-02', days: days || 28, source: 'kintai', flags: {}, staff });
let m = M([
  { id: 'a', careMin: 9000, full: true, paidMin: 480, cw: 'yes', multi: false },     /* 9480 */
  { id: 'b', careMin: 4800, full: false, paidMin: 480, cw: 'no', multi: true },      /* 4800（非常勤の有休は入れない） */
  { id: 'c', careMin: 12000, full: false, paidMin: 0, cw: 'yes', multi: false },     /* 9600（上限） */
  { id: 'd', careMin: 0, full: false, paidMin: 600, cw: 'yes', multi: true },        /* 0 */
]);
t('常勤の有休は入り、非常勤の有休は入らず、1人の時間は常勤の時間まで', m.denMin === 23880 && m.numMin === 19080 && m.capped === 1, m);
t('換算 2.4875→2.4・1.9875→1.9・割合 79.16…→79.1', m.den === 2.4 && m.num === 1.9 && m.pct === 79.1, m);
t('時間が0の方は人数にも兼ねる方にも入れない', m.heads === 3 && m.cwHeads === 2 && m.multi === 1 && m.multiIds.join() === 'b', m);
m = M([{ id: 'a', careMin: 5280, cw: 'yes' }, { id: 'b', careMin: 5280, cw: 'yes' }]);
t('切り捨ては月の合計で1回だけ（0.55＋0.55＝1.1。1人ずつ切り捨てた 1.0 にしない）', m.den === 1.1 && m.num === 1.1 && m.pct === 100, m);
m = M([{ id: 'a', careMin: 4800, cw: 'unknown' }, { id: 'b', careMin: 4800, cw: 'yes' }, { id: 'c', careMin: 0, cw: 'unknown' }]);
t('取得日が未確認の方は総数だけに入り、人数に出る', m.den === 1 && m.num === 0.5 && m.pct === 50 && m.unknown === 1 && m.unknownIds.join() === 'a', m);
m = M([]);
t('誰もいない月は割合なし（0%と言わない）', m.den === 0 && m.pct === null && m.heads === 0, m);
m = M([{ id: 'a', careMin: -100, cw: 'yes' }, { id: 'b', careMin: NaN, cw: 'yes' }, { id: 'c', careMin: 960, cw: 'yes' }]);
t('負の数・数でない値は0', m.den === 0.1 && m.heads === 1, m);
m = M([{ id: 'a', careMin: 10285, cw: 'yes' }], 30);
t('30日の月の常勤の時間は 9600÷28×30（10285.7…分）', m.den === 0.9 && M([{ id: 'a', careMin: 20000, cw: 'yes' }], 30).den === 1, m);

console.log('— 勤怠の締めた月から —');
const STAFF = [
  { id: 'S1', jobTitle: '介護職員', workStyle: 'full_ded', primarySite: 'day', qualsJson: cw('2020-04-01') },
  { id: 'S2', jobTitle: '介護職員', workStyle: 'full_con', primarySite: 'facility', qualsJson: [] },
  { id: 'S3', jobTitle: '看護職員', workStyle: 'part_ded', primarySite: 'day', qualsJson: [] },
  { id: 'S4', jobTitle: '生活相談員・介護職員', workStyle: 'part_con', primarySite: 'day', qualsJson: cw('') },
];
const row = (ym, id, office, workMin, paidMin, byOffice, imported) => ({ ym, master_id: id, office, workMin, paidMin, byOffice: byOffice || {}, imported: !!imported });
const norm = A.normalize({ ok: true,
  months: [{ ym: '2026-01', from: '2025-12-16', to: '2026-01-15' }, { ym: '2026-02', from: '2026-02-01', to: '2026-02-28' }],
  rows: [
    row('2026-02', 'S1', 'day', 9120, 480), row('2026-02', 'S2', 'facility', 9600, 480, { facility: 4800, day: 4800 }),
    row('2026-02', 'S3', 'day', 4800, 0), row('2026-02', 'S4', 'day', 4800, 480), row('2026-02', 'S9', 'day', 4800, 0), row('2026-02', 'S8', 'facility', 4800, 0),
    row('2026-01', 'S1', 'day', 9600, 0, {}, true),
  ] });
let ms = C.fromActuals(norm, STAFF, { actual: A });
t('新しい順に並ぶ', ms.map((x) => x.ym).join() === '2026-02,2026-01', ms.map((x) => x.ym));
/* S1 9120+480=9600・S2 通所の分 4800 だけ（主が通所でないので有休は足さない）・S4 4800（非常勤の有休なし）＝19200÷9600＝2.0 */
t('通所の分だけを数える（ほかの事業所の分と、主が通所でない方の有休は入れない）', ms[0].denMin === 19200 && ms[0].den === 2 && ms[0].num === 1 && ms[0].pct === 50 && ms[0].heads === 3, ms[0]);
t('介護職員でない方・職員マスタに無い方（通所の分がある方だけ）は数えずに人数を出す', ms[0].skipped === 1 && ms[0].orphan === 1, ms[0]);
t('暦の月ちょうどの月には印が無く、締めの期間が違う月には印と期間', !ms[0].flags.period && ms[1].flags.period === true && ms[1].flags.from === '2025-12-16' && ms[1].flags.to === '2026-01-15', ms.map((x) => x.flags));
t('取り込みの月だけに「事業所の内訳なし」の印と人数', !ms[0].flags.noSplit && ms[1].flags.noSplit === true && ms[1].flags.importedHeads === 1, ms.map((x) => x.flags));
t('資格はその月の時点で見る（2月に取った方は2月は数えず…同じ方の1月も数えない）', C.fromActuals(norm, [Object.assign({}, STAFF[0], { qualsJson: cw('2025-12-31') })], { actual: A }).map((x) => x.cwHeads).join() === '1,1'
  && C.fromActuals(norm, [Object.assign({}, STAFF[0], { qualsJson: cw('2026-01-31') })], { actual: A }).map((x) => x.cwHeads).join() === '1,0');
const twice = A.normalize({ ok: true, months: [{ ym: '2026-02', from: '2026-02-01', to: '2026-02-28' }], rows: [row('2026-02', 'S1', 'day', 6000, 0), row('2026-02', 'S1', 'day', 6000, 0)] });
ms = C.fromActuals(twice, STAFF, { actual: A });
t('同じ方の行が2つある月も1人と数え、上限は足した後に当てる', ms[0].heads === 1 && ms[0].den === 1 && ms[0].capped === 1, ms[0]);
const lost = A.normalize({ ok: true, months: [{ ym: '2026-02', from: '2026-02-01', to: '2026-02-28' }], rows: [row('2026-02', 'S1', null, 6000, 0)] });
t('どの事業所の勤務か分からない分は数えず、人数を出す', C.fromActuals(lost, [Object.assign({}, STAFF[1])].concat(STAFF[0]), { actual: A })[0].noOffice === 1 && C.fromActuals(lost, STAFF, { actual: A })[0].denMin === 0);
t('計算の部品・勤怠の答えが無い時は null、職員の一覧が配列でない時は誰も数えない', C.fromActuals(norm, STAFF, {}) === null && C.fromActuals(null, STAFF, { actual: A }) === null && C.fromActuals(norm, null, { actual: A })[0].heads === 0);

{
  const imp = A.normalize({ ok: true, months: [{ ym: '2026-02', from: '2026-02-01', to: '2026-02-28' }], rows: [row('2026-02', 'S1', 'day', 4800, 0, {}, true), row('2026-02', 'S2', 'facility', 9600, 480, {}, true)] });
  const x = C.fromActuals(imp, STAFF, { actual: A })[0];
  t('「事業所の内訳なし」の人数は、その月に通所で数えた方だけ（通所0分の方を入れない）', x.flags.noSplit === true && x.flags.importedHeads === 1 && x.heads === 1, x);
  const B = Object.assign({}, A, { DEF: Object.assign({}, A.DEF, { weekHours: 38 }) });
  const y = C.fromActuals(imp, STAFF, { actual: B })[0];      /* 週38時間 → 28日の月は 9120分。4800÷9120＝0.52… */
  t('常勤の週の時間は staff-actual-calc.js の値を使い、注記にも同じ値が出る', y.den === 0.5 && JSON.stringify(C.sheetRows(C.fiscal([y], 2025), C.monitor([y], '2026-03-01'))).includes('常勤の時間は週38時間'), y);
}
console.log('— 年度（4月〜翌2月） —');
const mv = (ym, den, num, more) => Object.assign({ ym, den, num, pct: den > 0 ? Math.floor(num / den * 1000 + 1e-6) / 10 : null, unknown: 0, flags: {} }, more || {});
let f = C.fiscal([mv('2025-04', 2, 1), mv('2025-05', 4, 3, { unknown: 2 }), mv('2026-03', 9, 9), mv('2025-03', 9, 9)], 2025);
t('枠は4月から翌年2月の11か月で、3月は入らない', f.slots.map((s) => s.ym).join() === '2025-04,2025-05,2025-06,2025-07,2025-08,2025-09,2025-10,2025-11,2025-12,2026-01,2026-02', f.slots.map((s) => s.ym));
t('材料の無い月は missing・数えるのはある月だけ', f.n === 2 && f.slots.filter((s) => s.missing).length === 9 && !f.complete && f.short === true, f);
/* 合計 6.0 と 4.0 → 66.6%。月ごと 50.0% と 75.0% の平均 → 62.5% */
t('合計どうしの比と、月ごとの割合の平均は別の値', f.sumDen === 6 && f.sumNum === 4 && f.pctTotal === 66.6 && f.pctMean === 62.5 && f.avgDen === 3 && f.avgNum === 2, f);
t('届いている線は50%（加算（2））・未確認の多い月の人数', f.tierTotal === '2' && f.unknownMax === 2, f);
const eleven = f.slots.map((s) => mv(s.ym, 1.1, 0.7));
f = C.fiscal(eleven, 2025);
t('11か月そろえば complete。小数の足し算の誤差を残さない（1.1×11＝12.1・0.7×11＝7.7）', f.complete && !f.short && f.sumDen === 12.1 && f.sumNum === 7.7 && f.avgDen === 1.1 && f.avgNum === 0.7 && f.pctTotal === 63.6, f);
t('5か月は short・6か月は short でない', C.fiscal(eleven.slice(0, 5), 2025).short === true && C.fiscal(eleven.slice(0, 6), 2025).short === false);
f = C.fiscal([], 2025);
t('1か月も無い時は割合なし', f.n === 0 && f.pctTotal === null && f.pctMean === null && f.tierTotal === '' && f.short === true, f);

f = C.fiscal([mv('2025-04', 2, 1), mv('2025-05', 0, 0)], 2025);
t('介護職員の換算が0の月は「ある月」に数えず、平均にも入れない', f.n === 1 && f.empty === 1 && f.avgDen === 2 && f.pctMean === 50 && JSON.stringify(C.sheetRows(f, C.monitor([], '2026-03-01'))).includes('介護職員を1人も数えられない月があります'), f);
t('10か月＋0の月は complete にならない', C.fiscal(eleven.slice(0, 10).concat(mv('2026-02', 0, 0)), 2025).complete === false);
{
  const yms = ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].map((ym) => mv(ym, 2, 1));
  const src = (list) => C.sheetRows(C.fiscal(list, 2025), C.monitor(list, '2026-10-01')).filter((x) => x.kind === 'row').map((x) => x.cells[7]);
  t('12か月まで読めた時は、いちばん古い月より前を「読める範囲の外」と出す', src(yms).slice(0, 7).join() === '読める範囲の外,読める範囲の外,読める範囲の外,読める範囲の外,読める範囲の外,読める範囲の外,勤怠の締めた月', src(yms));
  t('12か月に満たない時（全部読めている）は「無い」のまま', src(yms.slice(1))[0] === '無い', src(yms.slice(1)));
  t('先に出す年度は、数えられた月が多い方（前年度5か月・今年度6か月 → 今年度）', C.fyPick(yms, '2026-10-01') === 2026);
  t('同じ数・1か月も無い時は前年度', C.fyPick(yms.slice(0, 5).concat(yms.slice(6, 11)), '2026-10-01') === 2025 && C.fyPick([], '2026-10-01') === 2025);
}
console.log('— 直近の続いた3か月 —');
const NOW = '2026-12-31', mon = (list, today) => C.monitor(list, today || NOW);
const three = (den, num) => [mv('2026-10', den, num), mv('2026-12', den, num), mv('2026-11', den, num)];
const at = (p) => { const x = mon(three(100, p)); return [x.pct, x.line, x.side, x.gap, x.near].join(); };
let w = mon(three(10, 5));
t('線ちょうど50.0%は線の上・差0・近い', at(50) === '50,50,over,0,true' && w.ok, at(50));
t('新しい順の3か月', w.yms.join() === '2026-12,2026-11,2026-10', w.yms);
w = mon(three(1, 0.7));
t('70.0%ちょうど（0.7÷1.0）を69.9%と読まない', w.line === 70 && w.side === 'over' && w.gap === 0, w);
t('線＋5.0ポイントは「近い」・＋5.1ポイントは「近い」でない', at(55) === '55,50,over,5,true' && at(55.1) === '55.1,50,over,5.1,false', [at(55), at(55.1)]);
t('線の下も5.0ポイントまで「近い」（48%は50%の線の下・65%は70%の線の下）', at(48) === '48,50,under,2,true' && at(65) === '65,70,under,5,true', [at(48), at(65)]);
t('どの線からも5ポイントより遠い時は、届いている線からの差（64.9%は50%の線の上14.9）', at(64.9) === '64.9,50,over,14.9,false' && at(90) === '90,70,over,20,false', [at(64.9), at(90)]);
t('40%と50%のちょうど真ん中（45%）は、届いている40%の線で見る', at(45) === '45,40,over,5,true', at(45));
t('40%に届かない時は、遠くてもいつも知らせる', at(39) === '39,40,under,1,true' && at(20) === '20,40,under,20,true', [at(39), at(20)]);
t('割合を数えられる月が3か月に足りない', ((x) => x.ok === false && x.pct === null && x.near === false)(mon([mv('2026-12', 1, 1), mv('2026-11', 0, 0), mv('2026-10', 1, 1)])));
t('間が1か月抜けた3つは「直近の続いた3か月」にしない', mon([mv('2026-12', 1, 1), mv('2026-11', 1, 1), mv('2026-09', 1, 1)]).ok === false);
t('いちばん新しい締めた月の介護職員が0の時は、その前の3か月で見張らない', ((x) => x.ok === false && x.pct === null && C.menuDue(x, NOW) === null)(mon([mv('2026-12', 0, 0), mv('2026-11', 10, 5), mv('2026-10', 10, 5), mv('2026-09', 10, 5)])));
t('締めた月の無い（材料の無い）月が新しい側にあるだけなら、その前の3か月で見張る', mon([{ ym: '2026-12', missing: true, pct: null }, mv('2026-11', 10, 5), mv('2026-10', 10, 5), mv('2026-09', 10, 5)]).ok === true);
t('年をまたいで続く3か月は数える', mon([mv('2027-01', 1, 1), mv('2026-12', 1, 1), mv('2026-11', 1, 1)], '2027-02-01').ok === true);
t('いちばん新しい月が今日の月から2か月前までは数え、3か月前・先の月・今日が分からない時は数えない', mon(three(10, 5), '2027-02-28').ok === true && mon(three(10, 5), '2027-03-01').ok === false && mon(three(10, 5), '2026-11-30').ok === false && C.monitor(three(10, 5)).ok === false);
w = mon([mv('2026-12', 10, 9), mv('2026-11', 10, 9), mv('2026-10', 10, 9), mv('2026-09', 10, 0)]);
t('4か月前は入れない', w.pct === 90, w);

console.log('— 年度の既定と名前 —');
t('1〜3月は西暦−2・4〜12月は西暦−1', C.fyDefault('2027-01-15') === 2025 && C.fyDefault('2027-03-31') === 2025 && C.fyDefault('2027-04-01') === 2026 && C.fyDefault('2026-12-31') === 2025 && C.fyDefault('x') === null);
t('年度の名前', C.fyLabel(2025) === '令和7年度（2025年4月〜2026年2月）', C.fyLabel(2025));

console.log('— メニューの札の控えと文 —');
const due = (p) => C.menuDue(mon(three(100, p)), NOW), d = due(53.4);
t('控えは数と日付だけ', JSON.stringify(d) === '{"v":2,"stf":true,"day":"2026-12-31","pct":53.4,"line":50,"gap":3.4,"side":"over","near":true}', d);
t('数えられない時・日付が崩れている時は控えを作らない', C.menuDue(mon([]), NOW) === null && C.menuDue(null, NOW) === null && C.menuDue(mon(three(10, 5)), '') === null);
t('札の文（線の上・線の下・40%に届かない）', C.badgeText(d, NOW) === '介護福祉士の割合 50%の線を上回るのは3.4ポイントだけ' && C.badgeText(due(48), NOW) === '介護福祉士の割合 50%の線を2ポイント下回っています' && C.badgeText(due(20), NOW) === '介護福祉士の割合 40%の線を20ポイント下回っています', [C.badgeText(d, NOW), C.badgeText(due(48), NOW), C.badgeText(due(20), NOW)]);
t('線ちょうど（差0）の札の文', C.badgeText(due(50), NOW) === '介護福祉士の割合 50%の線ちょうど' && C.badgeText(due(70), NOW) === '介護福祉士の割合 70%の線ちょうど', C.badgeText(due(50), NOW));
t('線ちょうど（差0）の窓と紙の文', C.sheetRows(C.fiscal([], 2026), mon(three(100, 50))).some((x) => x.kind === 'warn' && x.text === '直近3か月（2026年10月〜2026年12月）の割合：50.0%。50%の線ちょうどです。'), C.sheetRows(C.fiscal([], 2026), mon(three(100, 50))));
t('数えて45日までは出し、46日で出さない・先の日付は出さない', C.badgeText(d, '2027-02-14') !== '' && C.badgeText(d, '2027-02-15') === '' && C.badgeText(d, '2026-12-30') === '');
t('どの線からも近くない時は出さない', C.badgeText(due(60), NOW) === '' && C.badgeText(due(90), NOW) === '');
t('形が違う時・前の版（v:1）の控えは出さない', [null, 'x', {}, Object.assign({}, d, { v: 1 }), Object.assign({}, d, { stf: 1 }), Object.assign({}, d, { near: 'true' }), Object.assign({}, d, { line: 0 }), Object.assign({}, d, { line: 50.5 }), Object.assign({}, d, { line: '50' }), Object.assign({}, d, { side: '' }), Object.assign({}, d, { gap: '3' }), Object.assign({}, d, { gap: -1 }), Object.assign({}, d, { day: '2026-02-30' })].every((x) => C.badgeText(x, NOW) === ''));

console.log('— 紙に出す中身 —');
const src = C.fromActuals(norm, STAFF, { actual: A });
const items = C.sheetRows(C.fiscal(src, 2025), C.monitor(src, '2026-03-01'));
const rows = items.filter((x) => x.kind === 'row');
t('11行で、無い月は「無い」と「—」', rows.length === 11 && rows[0].cells.join('|') === '2025年4月|—|—|—|—|—|—|無い', rows[0]);
t('ある月の行（換算・割合・人数・未確認・兼ねる・材料）', rows[10].cells.join('|') === '2026年2月|2.0|1.0|50.0|3|1|1|勤怠の締めた月（2/1〜2/28）', rows[10]);
t('材料の印（暦月でない・内訳なし）', rows[9].cells[7] === '勤怠の締めた月（12/16〜1/15）・暦月でない・事業所の内訳なし 1人', rows[9]);
const text = JSON.stringify(items);
t('11か月に満たない時は届出に使えないと出す', text.includes('11か月のうち2か月分だけの値です。届出には使えません') && text.includes('届出の月の前3か月で数えます'));
t('職員の id を入れない', !/S[1-9]/.test(text));
const full = JSON.stringify(C.sheetRows(C.fiscal(eleven, 2025), C.monitor(eleven, '2026-03-01')));
t('11か月そろった時は「使えません」を出さず、2つの出し方と線を出す', !full.includes('使えません') && full.includes('届出の出し方（切り捨てた平均どうしの比）：63.6%（50%以上＝加算（2）の線に届いています）') && full.includes('参考：合計どうしの比 63.6%・月ごとの割合の平均 63.6%') && full.includes('直近3か月（2025年12月〜2026年2月）の割合：63.6%。50%の線を13.6ポイント上回っています。'), full);
t('直近の続いた3か月がそろわない時の文', text.includes('直近の続いた3か月がそろっていません'));

console.log('— 手で入れた月（2027-01-01） —');
{
  const H = (den, num, src) => ({ den, num, src: src || 'form' });
  const chk = (a, b, s, bad) => C.handCheck(a, b, s, bad);
  t('2つの数字と出どころがそろえば残す', JSON.stringify(chk(' 5.2', '3', 'plus').v) === '{"den":5.2,"num":3,"src":"plus"}', chk('5.2', '3', 'plus'));
  t('空は empty・足りない時と決まりに無い出どころは wait（残さない）', chk('', '', 'plus').empty === true && !!chk('5', '', 'plus').wait && !!chk('5', '3', '').wait && !!chk('5', '3', '見本 甲').wait);
  t('小数第2位・負・文字・数でない・総数0・介護福祉士の方が多い時は err', [['5.25', '3'], ['-1', '0'], ['a', '1'], ['0', '0'], ['3', '3.1'], ['1000', '1']].every((x) => !!chk(x[0], x[1], 'plus').err) && !!chk('5', '3', 'plus', true).err);
  t('控えの読み直しで、形の違う月と決まりに無い出どころは捨てる', JSON.stringify(C.handNorm({ '2025-04': H(5.2, 3), '2025-13': H(5, 3), '2025-05': H(3, 5), '2025-06': H(5, 3, '架空 乙'), '2025-07': H('5', 3), '2025-08': null, '2025-09': H(5.25, 3) })) === '{"2025-04":{"den":5.2,"num":3,"src":"form"}}' && JSON.stringify([C.handNorm(null), C.handNorm([1]), C.handNorm('x')]) === '[{},{},{}]');
  const yms = eleven.map((m) => m.ym), hand = {};
  yms.slice(0, 9).forEach((ym) => { hand[ym] = H(5, 3, 'plus'); });
  const two = [mv('2026-01', 4, 2, { source: 'kintai' }), mv('2026-02', 4, 2, { source: 'kintai' })], g = C.fiscal(two, 2025, hand);
  /* 5×9＋4×2＝53・3×9＋2×2＝31 → 58.49…%・平均 4.81…→4.8・2.81…→2.8 */
  t('手の9か月と締めた2か月で11か月がそろう', g.complete && g.n === 11 && g.sumDen === 53 && g.sumNum === 31 && g.pctTotal === 58.4 && g.avgDen === 4.8 && g.avgNum === 2.8 && g.hands.length === 9, g);
  const it2 = C.sheetRows(g, C.monitor(two, '2026-03-20')), r1 = it2.filter((x) => x.kind === 'row')[0];
  t('手で入れた月の行に印と出どころ・人数の欄は「—」', r1.hand === true && r1.cells.join('|') === '2025年4月|5.0|3.0|60.0|—|—|—|★手で入れた月（勤怠管理Plusの書き出し）', r1);
  t('そろったら「届出へ写す値」が出て、「使えません」は出ない', it2.filter((x) => x.kind === 'copy').map((x) => x.text).join() === '届出へ写す値（11か月の平均）：介護職員 4.8人・うち介護福祉士 2.8人・割合 58.3%（常勤換算）' && !JSON.stringify(it2).includes('使えません'));
  /* 4.9×11＝53.9→平均4.9・2.5×6＋2.4×5＝27.0→平均2.4（2.45…の切り捨て）。2.4÷4.9＝48.9%・合計どうしは 50.0% */
  const cross = {}; yms.forEach((ym, i) => { cross[ym] = H(4.9, i < 6 ? 2.5 : 2.4); });
  const cf = C.fiscal([], 2025, cross), cs = JSON.stringify(C.sheetRows(cf, C.monitor([], '2026-03-20')));
  t('届出の割合は紙に出した平均どうしの比（市の参考計算書と同じ）。出し方で線をまたぐ時は注意を出す', cf.pctForm === 48.9 && cf.pctTotal === 50 && cs.includes('うち介護福祉士 2.4人・割合 48.9%') && cs.includes('加算の線をまたぎます'), cs);
  t('取得日なし・内訳なし・暦月でない月がある時は「注意を確かめてから」を同じ行に添える', C.sheetRows(C.fiscal(yms.map((ym) => mv(ym, 5, 3, { flags: { noSplit: true } })), 2025), C.monitor([], '2026-03-20')).filter((x) => x.kind === 'copy')[0].text.endsWith('下の注意を確かめてから写してください'));
  t('そろわない時は「届出へ写す値」を出さない', !C.sheetRows(C.fiscal([], 2025, hand), C.monitor([], '2026-03-20')).some((x) => x.kind === 'copy'));
  const over = C.fiscal(two, 2025, { '2026-02': H(6, 3) });
  t('締めた月もある月は手の数字を使い、注意に出す', over.slots[10].den === 6 && over.slots[10].over === true && JSON.stringify(C.sheetRows(over, C.monitor(two, '2026-03-20'))).includes('勤怠の締めた月もある月に、手で入れた数字を使っています（2026年2月）'));
  const span = (yms) => { const o = {}; yms.forEach((ym) => { o[ym] = H(5, 3); }); return JSON.stringify(C.sheetRows(C.fiscal([], 2025, o), C.monitor([], '2026-03-20'))); };
  t('続いた月はまとめ、離れた月・年をまたぐ月は分かるように書く', span(['2025-04', '2025-06', '2025-07', '2025-12', '2026-01']).includes('5か月あります（2025年4月・2025年6月〜7月・2025年12月〜2026年1月）'));
  t('手を渡さない時は今までと同じ', JSON.stringify(C.sheetRows(C.fiscal(two, 2025), C.monitor(two, '2026-03-20'))) === JSON.stringify(C.sheetRows(C.fiscal(two, 2025, {}), C.monitor(two, '2026-03-20'))));
  t('手で入れた月が多い年度を先に出す', C.fyPick([], '2027-01-15', hand) === 2025 && C.fyPick([mv('2026-09', 1, 1)], '2027-01-15', hand) === 2025 && C.fyPick([mv('2026-09', 1, 1)], '2027-01-15') === 2026);
  const some = [mv('2026-01', 4, 2, { flags: { noSplit: true } }), mv('2025-12', 4, 2)];
  t('手で入れられるのは、終わった月で、無い月・内訳の無い月・入れてある月だけ（締めた月と今月・先の月は出さない）', C.handSlots(C.fiscal(some, 2025, { '2025-04': H(5, 3) }), '2026-02-10').join() === '2025-04,2025-05,2025-06,2025-07,2025-08,2025-09,2025-10,2025-11,2026-01' && C.handSlots(C.fiscal([], 2025), 'x').length === 0);
}
console.log('— 線を直す場所と、改定の予定の表 —');
{
  const fs = require('fs'), path = require('path'), read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
  const plan = require('../../kaitei-plan.js').ITEMS.filter((x) => x.id === C.TIERS_PLAN);
  t('線の改定の時期を持つ項目が、改定の予定の表に1つある', plan.length === 1 && plan[0].title.includes('svc-kyoka-calc.js の TIERS'), plan);
  t('対応が済むまで（done が false の間）は今の線（70・50・40%）のまま。線を変えたら、その項目の done も true にする', plan[0].done === true || JSON.stringify(C.TIERS.map((x) => x.pct)) === '[70,50,40]', [C.TIERS, plan]);
  t('メニュー・窓・画面は線の数字を持たない', !/70\s*,\s*50\s*,\s*40/.test(read('index.html') + read('staff-kyoka.js') + read('staff-master.js')) && !/(70|50|40)\s*%の線/.test(read('staff-kyoka.js')));
}

console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
