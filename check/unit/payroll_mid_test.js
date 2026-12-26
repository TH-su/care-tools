/* 給与の入職・退職の月の時給と期間の途中の改定の試験（2026-12-21 新設・事務職員の要望の聞き取り）
   実行: node check/unit/payroll_mid_test.js
   守りたいこと:
     1. 期間の途中の時給の改定: 改定日の前日までは旧い時給、改定日からは新しい時給。残業・深夜の割増もその区切りの単価
     2. 期間の途中の手当の改定: 月額の手当は区切りの所定労働日数の比で按分し、改定の無い月給は合計が月額ちょうど
     3. 入職の月・退職の月（代表者の決定 2026-12-21: 時給＝(月給＋毎月の手当)÷月平均所定労働時間を切り上げ・×働いた時間・残業の単価は裁量手当を外した額から（本人指示 2026-12-23）・裁量手当の含む時間は日割り）。入職日・退職日は職員マスタの日を先に使う
     4. 同じ月に2回の改定、改定日が期間の初日（分けない）、形の違う区切りは計算しない
     5. 既定（2つの設定が切）では区切りを渡しても初日の版のまま数え、知らせだけを出す
     6. 控除は期間の初日の版のまま（途中の版で変えた社会保険は知らせる）・総支給は支給の行の和
   ★期待値は手で数えた数字。職員は架空。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'payroll-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }
function eq(n, a, b) { t(n + '（' + b + '）', a === b, a); }

const PERIOD = { from: '2026-11-16', to: '2026-12-15' };
const ON = { mid_change: true };
const H8 = { prorate_mode: 'hourly8' };
/* 2026-12-26: 勤務も有休も無い月は月給を払わない決まりにした。勤怠を {} や一部の鍵だけで渡す場面は「ふつうに働いた月」のつもりなので、
   実働（workMin）を書いていない時だけ 9600分を補う（額の期待は変えない）。勤務の無い月の試験は payroll_nowork_test.js */
const CI = (o) => C.computeItem(o && o.att && o.att.workMin === undefined ? Object.assign({}, o, { att: Object.assign({ workMin: 9600 }, o.att) }) : o);
function run(profile, att, extra, settings) {
  return CI(Object.assign({ ym: '2026-12', period: PERIOD, payDate: '2026-12-25', settings: settings || {}, profile, allowanceDefs: [], att: att === undefined ? {} : att, adjustments: [] }, extra || {}));
}
const L = (it, code) => { const l = it.lines.find((x) => x.code === code && x.sec !== 'att'); return l ? l.amount : undefined; };
const LB = (it, code) => { const l = it.lines.find((x) => x.code === code && x.sec !== 'att'); return l ? l.basis || '' : ''; };
const W = (it, code) => it.warnings.some((w) => w.code === code);
const payOf = (it) => it.lines.filter((l) => l.sec === 'pay').reduce((s, l) => s + l.amount, 0);
const NOINS = { ins: {}, tax: { col: 'none' } };
const HR = (base, o) => Object.assign({ pay_type: 'hourly', base }, NOINS, o || {});
const MO = (base, o) => Object.assign({ pay_type: 'monthly', base, avg_month_hours: 160 }, NOINS, o || {});
const seg = (from, to, profile, att) => ({ from, to, profile, att });

console.log('1. 期間の途中の時給の改定（12/1 から 1000円→1100円）');
{
  const a = { schedInMin: 4800, legalOverMin: 60, nightMin: 120, schedDays: 10 }, b = { schedInMin: 4200, legalOverMin: 120, nightMin: 0, schedDays: 11 };
  const full = { schedInMin: 9000, legalOverMin: 180, nightMin: 120, schedDays: 21 };
  const it = run(HR(1000), full, { segments: [seg('2026-11-16', '2026-11-30', HR(1000), a), seg('2026-12-01', '2026-12-15', HR(1100), b)] }, ON);
  eq('基本給＝1000×80時間＋1100×70時間', L(it, 'basic'), 157000);
  eq('時間外＝1000×1.25×1時間＋1100×1.25×2時間', L(it, 'ot_out'), 4000);
  eq('深夜の上乗せ＝旧い時給の区切りだけ 1000×0.25×2時間', L(it, 'ot_night'), 500);
  t('基本給の根拠に区切りごとの内訳（11/16〜11/30 と 12/1〜12/15）', /11\/16〜11\/30/.test(LB(it, 'basic')) && /12\/1〜12\/15/.test(LB(it, 'basic')), LB(it, 'basic'));
  eq('総支給は支給の行の和', it.gross, payOf(it));
  t('区切りの知らせは出ない（形は正しい）', !W(it, 'seg_bad') && !W(it, 'mid_ignored'), it.warnings);
  /* 既定（切）: 区切りを渡しても初日の版で数え、知らせだけ */
  const off = run(HR(1000), full, { segments: [seg('2026-11-16', '2026-11-30', HR(1000), a), seg('2026-12-01', '2026-12-15', HR(1100), b)] });
  eq('設定が切の時は初日の版の時給 1000×150時間', L(off, 'basic'), 150000);
  t('設定が切の時は「途中の改定を使う設定が切」の知らせ', W(off, 'mid_ignored'));
}

console.log('2. 期間の途中の手当の改定（資格手当 10000円→16000円・月給は変えない）');
{
  const DEF = { code: 'q', name: '資格手当', sec: 'pay', calc: 'fixed', order: 1, attrs: {} };
  const p1 = MO(200000, { allowances: [{ code: 'q', amount: 10000 }] }), p2 = MO(200000, { allowances: [{ code: 'q', amount: 16000 }] });
  const it = run(p1, { schedDays: 22 }, { allowanceDefs: [DEF], segments: [seg('2026-11-16', '2026-11-30', p1, { schedDays: 10 }), seg('2026-12-01', '2026-12-15', p2, { schedDays: 12 })] }, ON);
  eq('基本給は月額ちょうど（90909＋109091）', L(it, 'basic'), 200000);
  eq('資格手当＝10000×10÷22（4545）＋（10000×10＋16000×12）÷22 の残り（8727）', L(it, 'fq'), 13272);
  t('手当の根拠に「所定10日÷22日」と「所定12日÷22日」', /所定10日÷22日/.test(LB(it, 'fq')) && /所定12日÷22日/.test(LB(it, 'fq')), LB(it, 'fq'));
  eq('総支給', it.gross, 213272);
  /* 所定日数を渡さない時は暦の平日で数える（11/16〜11/30 は11日・12/1〜12/15 は11日） */
  const it2 = run(p1, {}, { allowanceDefs: [DEF], segments: [seg('2026-11-16', '2026-11-30', p1, {}), seg('2026-12-01', '2026-12-15', p2, {})] }, ON);
  eq('平日の比 11:11 で 5000＋8000', L(it2, 'fq'), 13000);
}

console.log('2b. 途中の改定の月に「その月だけの調整」の支給もある時は二重払いを知らせる（額は変えない）');
{
  const a = { schedInMin: 4800 }, b = { schedInMin: 4200 };
  const segs = [seg('2026-11-16', '2026-11-30', HR(1000), a), seg('2026-12-01', '2026-12-15', HR(1100), b)];
  const adjP = [{ kind: 'pay', name: '昇給の差額', amount: 7000, reason: '見本' }];
  const w = run(HR(1000), { schedInMin: 9000 }, { segments: segs, adjustments: adjP }, ON);
  t('調整の支給があると mid_adjust の知らせ', W(w, 'mid_adjust'), w.warnings);
  eq('額は変えない（基本給 1000×80＋1100×70）', L(w, 'basic'), 157000);
  const nw = run(HR(1000), { schedInMin: 9000 }, { segments: segs, adjustments: [{ kind: 'deduct', name: '立替', amount: 500 }] }, ON);
  t('控除の調整だけなら知らせない', !W(nw, 'mid_adjust'));
  const off = run(HR(1000), { schedInMin: 9000 }, { adjustments: adjP }, ON);
  t('区切りの無い月は調整があっても知らせない', !W(off, 'mid_adjust'));
}

console.log('3. 入職の月（代表者の決定 2026-12-21「入職月の時給」: 時給＝(月給＋毎月の手当)÷月平均所定労働時間を切り上げ×働いた時間・職員マスタの入職日を先に）');
{
  const p = MO(200000, { entry_date: '2026-11-20' });
  const it = run(p, { schedInMin: 4800, paidMin: 480 }, { master: { entry_date: '2026-12-01' } }, H8);
  eq('時給1250（200000÷160）×（所定内80時間＋有休8時間）', L(it, 'basic'), 110000);
  t('根拠に「時給1250」と働いた時間「5280分」', /時給1250/.test(LB(it, 'basic')) && /5280分/.test(LB(it, 'basic')), LB(it, 'basic'));
  t('入職日が職員マスタと違う知らせ', W(it, 'entry_differs'));
  const big = run(p, { schedInMin: 12000 }, { master: { entry_date: '2026-12-01' } }, H8);
  eq('働いた時間で決まるので月給で頭打ちにしない 1250×200時間', L(big, 'basic'), 250000);
  /* 既定（'days'）は今までどおり給与の設定の入社日・平均所定労働日数で数える（職員マスタは読まない） */
  const d = run(p, { schedDays: 18 }, { master: { entry_date: '2026-12-01' } });
  eq('既定の日割り 200000÷21.75×18日（165517.24…→切り捨て）', L(d, 'basic'), 165517);
  t('既定では職員マスタとの違いを知らせない', !W(d, 'entry_differs'));
  /* 毎月の定額の手当は時給に含めて払い、手当の行は 0 */
  const DEF = { code: 'q', name: '資格手当', sec: 'pay', calc: 'fixed', order: 1, attrs: { prorate: true } };
  const pa = MO(200000, { entry_date: '2026-12-01', allowances: [{ code: 'q', amount: 10000 }] });
  const ia = run(pa, { schedInMin: 4800 }, { allowanceDefs: [DEF] }, H8);
  eq('資格手当の行は 0（時給に含めた）', L(ia, 'fq'), 0);
  eq('基本給 1313（210000÷160＝1312.5→切り上げ）×80時間', L(ia, 'basic'), 105040);
  /* 裁量手当（固定残業代）: 時給に含める。残業の単価は裁量手当を外した額から出す（本人指示 2026-12-23・200000÷160＝1250・それまでは同じ時給 1438）。含む時間は出勤した日数の比で日割りし（出勤の日数が無い時は在籍の平日の数）、超えた分だけ払う。遅刻・早退は引かない */
  const DISC = { code: 'disc', name: '裁量手当', sec: 'pay', calc: 'fixed', order: 2, attrs: { overtime_base: false } };   /* ふつうの月は残業の単価に入れない（代表者の決定 2026-12-21） */
  const pd = MO(200000, { entry_date: '2026-12-01', allowances: [{ code: 'disc', amount: 30000 }], fixed_ot: { allowance_code: 'disc', covered_min: 600, checked: true } });
  const id = run(pd, { schedInMin: 4800, legalOverMin: 900, lateMin: 60 }, { allowanceDefs: [DISC] }, H8);
  eq('基本給 1438（230000÷160＝1437.5→切り上げ）×80時間', L(id, 'basic'), 115040);
  eq('残業代 1250（裁量手当を外した 200000÷160）×1.25×（900−含む時間600×11日÷22日＝300）分÷60', L(id, 'ot_out'), 15625);
  eq('裁量手当の行は 0', L(id, 'fdisc'), 0);
  /* 出勤した日数で日割り（代表者の決定 2026-12-21）: 平日の数（11日）でなく、土日に出た日も数える */
  const cov = (att, o) => run(Object.assign({}, pd, o || {}), Object.assign({ schedInMin: 4800, legalOverMin: 900 }, att), { allowanceDefs: [DISC] }, H8);
  const ot = (min) => Math.ceil(1250 * 1.25 * min / 60);
  const cv = cov({ workDays: 13 });
  eq('出勤13日: 含む時間 600×13÷22＝354 → 残業代 546分', L(cv, 'ot_out'), ot(546));
  t('根拠に日割りの式が出る', LB(cv, 'ot_out').indexOf('含む 354分（月600分×出勤13日÷平日22日）を引いた後') >= 0, LB(cv, 'ot_out'));
  eq('働いていない有休の日も数える（出勤9日＋有休1.5日＋特別休暇0.5日＝11日）', L(cov({ workDays: 9, paidDays: 2, paidOffDays: 1.5, specialPaidOffDays: 0.5 }), 'ot_out'), ot(600));
  eq('時間単位の有休だけで丸1日休んだ日も数える（出勤10日＋480分÷8時間＝11日）', L(cov({ workDays: 10, hourlyPaidOffMin: 480 }, { day_hours: 8 }), 'ot_out'), ot(600));
  eq('時間単位の有休が半日に満たない時は数えない（出勤11日＋180分）', L(cov({ workDays: 11, hourlyPaidOffMin: 180 }, { day_hours: 8 }), 'ot_out'), ot(600));
  const rt = cov({}, { entry_date: null, retire_date: '2026-11-30' });
  t('退職の月で出勤の日数が無い時は、退職日までの平日（11日）で数える', LB(rt, 'ot_out').indexOf('含む 300分（月600分×出勤11日÷平日22日）') >= 0, LB(rt, 'ot_out'));
  eq('古い控え（paidOffDays が無い）は有休の日数で数える', L(cov({ workDays: 9, paidDays: 2 }), 'ot_out'), ot(600));
  eq('freee の取り込みの労働日数は有休の日を含むので足さない', L(cov({ imported: true, workDays: 11, paidDays: 2 }), 'ot_out'), ot(600));
  eq('期間の平日の数を超えても、含む時間は月の分まで', L(cov({ workDays: 25 }), 'ot_out'), ot(300));
  eq('別に支給する残業は含む時間から引かない', L(cov({ workDays: 11, sepOverMin: 700 }), 'ot_out'), ot(700));
  /* 入職の月の途中で改定もある人: 含む時間は月全体の日数の比で1回だけ（区切りごとの比にしない） */
  const sgs = [seg('2026-11-16', '2026-12-07', pd, { schedInMin: 2400, legalOverMin: 500, workDays: 5 }), seg('2026-12-08', '2026-12-15', pd, { schedInMin: 2400, legalOverMin: 400, workDays: 6 })];
  const im = run(pd, { schedInMin: 4800, legalOverMin: 900, workDays: 11 }, { allowanceDefs: [DISC], segments: sgs }, Object.assign({}, H8, ON));
  eq('区切りがある時も含む時間は 300 分だけ（200分＋400分を払う）', L(im, 'ot_out'), ot(200) + ot(400));
  t('区切りの説明は、月全体の含む時間のうちいくら使ったかを書く', LB(im, 'ot_out').indexOf('含む 0分（月全体の 300分＝月600分×出勤11日÷平日22日 のうち）') >= 0, LB(im, 'ot_out'));
  t('入職の月は遅刻・早退を引かない（働いた時間で払っている）', L(id, 'late') === undefined, id.lines.map((l) => l.code));
  /* 同じ人の入職の月でない月（設定が入でも）は今までどおり（裁量手当は満額・含む時間は 600 分のまま） */
  const pn = MO(200000, { entry_date: '2025-04-01', allowances: [{ code: 'disc', amount: 30000 }], fixed_ot: { allowance_code: 'disc', covered_min: 600, checked: true } });
  const inn = run(pn, { schedInMin: 9600, legalOverMin: 900 }, { allowanceDefs: [DISC] }, H8);
  eq('ふつうの月の基本給は月給のまま', L(inn, 'basic'), 200000);
  eq('ふつうの月の残業代 1250×1.25×（900−600）分÷60（裁量手当を残業の単価に入れない）', L(inn, 'ot_out'), 7813);
}

console.log('3b. freee から取り込んだ入職の月は、有休の日数×1日の所定時間を働いた時間に足す（反証レビュー 2026-12-21）');
{
  const p = MO(200000, { entry_date: '2026-12-01', day_hours: 8 });
  const it = run(p, { imported: true, schedInMin: 4800, paidDays: 2, paidMin: 0 }, {}, H8);
  eq('1250×（所定内80時間＋有休2日×8時間）', L(it, 'basic'), 120000);
}

console.log('4. 退職の月（職員マスタの退職日）');
{
  const p = MO(200000, { avg_month_hours: 173.8 });
  const it = run(p, { schedInMin: 3840 }, { master: { retire_date: '2026-11-30' } }, H8);
  eq('時給1151（200000÷173.8＝1150.74…→切り上げ）×64時間', L(it, 'basic'), 73664);
  t('退職日だけ職員マスタにあり給与の設定に無い時は違いの知らせを出さない', !W(it, 'retire_differs'));
  const noMs = run(p, { schedInMin: 3840 }, {}, H8);
  eq('職員マスタも給与の設定も退職日が無ければ満額', L(noMs, 'basic'), 200000);
}

console.log('5. 同じ月に2回の改定（11/25 から 1050円・12/5 から 1100円）');
{
  const it = run(HR(1000), { schedInMin: 5400 }, { segments: [
    seg('2026-11-16', '2026-11-24', HR(1000), { schedInMin: 1200 }), seg('2026-11-25', '2026-12-04', HR(1050), { schedInMin: 2400 }), seg('2026-12-05', '2026-12-15', HR(1100), { schedInMin: 1800 })] }, ON);
  eq('1000×20時間＋1050×40時間＋1100×30時間', L(it, 'basic'), 95000);
  const bs = LB(it, 'basic');
  t('根拠に3つの区切り', /11\/16〜11\/24/.test(bs) && /11\/25〜12\/4/.test(bs) && /12\/5〜12\/15/.test(bs), bs);
  t('基本給の行は1つにまとまる', it.lines.filter((l) => l.code === 'basic').length === 1);
}

console.log('6. 改定日が期間の初日・形の違う区切り');
{
  /* 改定日が期間の初日なら、画面は区切りを作らず新しい版を初日の版として渡す（区切りが1つの時も分けない） */
  const one = run(HR(1100), { schedInMin: 600 }, { segments: [seg('2026-11-16', '2026-12-15', HR(1100), { schedInMin: 600 })] }, ON);
  eq('新しい時給 1100×10時間', L(one, 'basic'), 11000);
  t('区切りが1つの時は知らせなし・根拠に区切りの日を書かない', !W(one, 'seg_bad') && !W(one, 'mid_ignored') && !/〜/.test(LB(one, 'basic')), one.warnings);
  const gap = run(HR(1000), { schedInMin: 600 }, { segments: [seg('2026-11-16', '2026-11-29', HR(1000), {}), seg('2026-12-01', '2026-12-15', HR(1100), {})] }, ON);
  t('隙間のある区切りは計算しない（seg_bad・支給の行なし）', W(gap, 'seg_bad') && !gap.lines.some((l) => l.sec === 'pay'), gap.warnings);
  const late = run(HR(1000), { schedInMin: 600 }, { segments: [seg('2026-11-17', '2026-11-30', HR(1000), {}), seg('2026-12-01', '2026-12-15', HR(1100), {})] }, ON);
  t('期間の初日から始まらない区切りも計算しない', W(late, 'seg_bad'));
}

console.log('7. 控除は初日の版・通勤手当の按分');
{
  const INS = { health: { on: true, std: 200000 }, pension: { on: true, std: 200000 }, emp: { on: true } };
  const p1 = MO(200000, { ins: INS, birth_date: '1990-04-10', tax: { col: 'kou', dependents: 0 }, commute: { monthly: 6000 } });
  const p2 = Object.assign({}, p1, { base: 220000, ins: Object.assign({}, INS, { health: { on: true, std: 220000 } }), commute: { monthly: 9000 } });
  const ref = run(p1, { schedDays: 22 });
  const it = run(p1, { schedDays: 22 }, { segments: [seg('2026-11-16', '2026-11-30', p1, { schedDays: 11 }), seg('2026-12-01', '2026-12-15', p2, { schedDays: 11 })] }, ON);
  eq('月給の改定 200000×11÷22＋（200000×11＋220000×11）÷22 の残り', L(it, 'basic'), 210000);
  eq('通勤手当 3000＋4500', L(it, 'commute'), 7500);
  eq('健保は初日の版の標準報酬のまま', L(it, 'health'), L(ref, 'health'));
  t('途中の版で変えた社会保険の知らせ', W(it, 'mid_deduct_next'));
  eq('総支給は支給の行の和', it.gross, payOf(it));
}

console.log('\n' + (fail ? '✗' : '✓') + ' 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
