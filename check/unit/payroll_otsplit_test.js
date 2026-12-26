'use strict';
/* 給与：残業の分け方（その月だけ・本人指示 2026-12-23）の試験。人・額・時間はすべて架空。
   本人が渡した計算のやり方を、架空の数字で1円まで押さえる:
   (1) 有休・シフトの調整の分は 1.0倍、残りは 1.25倍（別々に円へ切り上げ）
   (2) 固定残業代のある人は、払う残業（別に支給する分）の中から 1.0倍の分を取り分ける
   (3) 入社・退職の月の残業の単価は、固定残業の手当を外した額÷月平均所定労働時間の切り上げ
   (4) 期間の途中の改定の月は、改定日の前と後の単価で分ける。月額の手当は「半分ずつ」を選べる
   (5) 雇用保険料は 50銭以下切り捨て・50銭超切り上げ。交通費（pay_commute）は雇用保険の賃金に入る */
const C = require('../../payroll-calc.js');
let pass = 0, fail = 0;
const t = (n, ok, got) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (got !== undefined ? '  → ' + JSON.stringify(got) : '')); } };
const eq = (n, a, b) => t(n + '（' + b + '）', a === b, a);
const L = (it, code) => { const l = it.lines.find((x) => x.sec !== 'att' && x.code === code); return l ? l.amount : undefined; };
const LB = (it, code) => { const l = it.lines.find((x) => x.sec !== 'att' && x.code === code); return l ? l.basis : ''; };
const Q = (it, code) => { const l = it.lines.find((x) => x.sec === 'pay' && x.code === code); return l ? l.qty : undefined; };
const W = (it, code) => it.warnings.some((w) => w.code === code);
const PERIOD = { from: '2026-11-16', to: '2026-12-15' };
const NOINS = { health: { on: false }, pension: { on: false }, emp: { on: false } };
const MO = (base, o) => Object.assign({ pay_type: 'monthly', base, avg_month_hours: 160, day_hours: 8, allowances: [], ins: NOINS }, o || {});
const HR = (base, o) => Object.assign({ pay_type: 'hourly', base, day_hours: 8, allowances: [], ins: NOINS }, o || {});
/* 2026-12-26: 勤務も有休も無い月は月給を払わない決まりにした。勤怠を {} や一部の鍵だけで渡す場面は「ふつうに働いた月」のつもりなので、
   実働（workMin）を書いていない時だけ 9600分を補う（額の期待は変えない）。勤務の無い月の試験は payroll_nowork_test.js */
const CI = (o) => C.computeItem(o && o.att && o.att.workMin === undefined ? Object.assign({}, o, { att: Object.assign({ workMin: 9600 }, o.att) }) : o);
const run = (profile, att, more, set) => CI(Object.assign({ ym: '2026-12', period: PERIOD, payDate: '2026-12-25', settings: Object.assign({ absence_deduct: true }, set || {}), profile, allowanceDefs: [], att }, more || {}));
const OS = (o) => [Object.assign({ kind: 'ot_split', name: '残業の分け方', amount: 0, reason: '架空' }, o)];
const seg = (from, to, profile, att) => ({ from, to, profile, att });
const ON = { mid_change: true };

console.log('1. 1.0倍で数える残業（有休・シフトの調整の分）');
{
  /* 208000÷160＝1300。残業10時間のうち4時間は1.0倍 */
  const p = MO(208000), a = { legalOverMin: 600, schedInMin: 9600 };
  const no = run(p, a), it = run(p, a, { adjustments: OS({ flat: 240 }) });
  eq('分け方が無い時は今までどおり 1300×1.25×10h', L(no, 'ot_out'), 16250);
  t('分け方が無い時は法定内残業の行なし・知らせなし', L(no, 'ot_in') === undefined && !no.warnings.some((w) => /^ot_/.test(w.code)), no.warnings);
  eq('1.25倍の分 1300×1.25×6h', L(it, 'ot_out'), 9750);
  eq('1.0倍の分 1300×1.0×4h', L(it, 'ot_in'), 5200);
  t('行の分 360・240', Q(it, 'ot_out') === 360 && Q(it, 'ot_in') === 240, [Q(it, 'ot_out'), Q(it, 'ot_in')]);
  t('根拠に 1.0倍で数えた分を書く', /1倍で数える 240分を除く/.test(LB(it, 'ot_out')) && /1倍で数える 240分を含む/.test(LB(it, 'ot_in')), [LB(it, 'ot_out'), LB(it, 'ot_in')]);
  t('分け方は支給・控除の行にならない（金額を持たない）', !it.lines.some((l) => /^adj/.test(l.code)) && it.gross === 208000 + 9750 + 5200, it.gross);
  /* 端数は行ごとに切り上げる（全部1.25倍から引く形だと1円ずれる）: 1097×1.25×27h＝37023.75→37024・1097×1h */
  const o2 = run(HR(1097), { legalOverMin: 1680 }, { adjustments: OS({ flat: 60 }) });
  eq('行ごとに切り上げ 1097×1.25×27h＝37023.75', L(o2, 'ot_out'), 37024);
  eq('1097×1h', L(o2, 'ot_in'), 1097);
  /* 前からある法定内残業と足す */
  const o3 = run(HR(1000), { legalOverMin: 600, legalInOverMin: 60 }, { adjustments: OS({ flat: 120 }) });
  eq('前からある法定内残業1h＋1.0倍の2h', L(o3, 'ot_in'), 3000);
  eq('残り8h', L(o3, 'ot_out'), 10000);
  /* 多すぎる時は、ある分だけ・知らせる */
  const o4 = run(HR(1000), { legalOverMin: 60 }, { adjustments: OS({ flat: 120 }) });
  t('払う残業より長い時は、ある分だけ（1時間）・ot_flat_over', L(o4, 'ot_in') === 1000 && L(o4, 'ot_out') === undefined && W(o4, 'ot_flat_over'), [o4.lines, o4.warnings]);
  /* 60時間超の上乗せは、法定の時間外でない分（1.0倍）を除いて数える */
  const o5 = run(HR(1000), { legalOverMin: 3720, over60Min: 120 }, { adjustments: OS({ flat: 60 }) });
  eq('60時間超の上乗せ 120分−60分＝60分×0.25', L(o5, 'ot_over60'), 250);
  eq('1.25倍の分 61時間', L(o5, 'ot_out'), 76250);
  const o6 = run(HR(1000), { legalOverMin: 3720, over60Min: 120 }, { adjustments: OS({ flat: 600 }) });
  t('1.0倍の分が60時間超の分より長ければ、上乗せの行なし', L(o6, 'ot_over60') === undefined && L(o6, 'ot_out') === 65000, o6.lines);
  /* 2件目は使わない */
  const o7 = run(HR(1000), { legalOverMin: 600 }, { adjustments: OS({ flat: 60 }).concat(OS({ flat: 120 })) });
  t('2件あれば1件目だけ・知らせる', L(o7, 'ot_in') === 1000 && W(o7, 'ot_split_twice'), o7.warnings);
}

console.log('2. 固定残業代（裁量手当）のある人');
{
  const DISC = { code: 'disc', name: '裁量手当', sec: 'pay', calc: 'fixed', order: 2, attrs: { overtime_base: false } };
  const p = MO(208000, { allowances: [{ code: 'disc', amount: 10000 }], fixed_ot: { allowance_code: 'disc', covered_min: 300, checked: true } });
  /* 残業9.5時間を全部、手当と別に支給。うち8時間は1.0倍・1.5時間は1.25倍 */
  const it = run(p, { legalOverMin: 570, sepOverMin: 570 }, { allowanceDefs: [DISC], adjustments: OS({ flat: 480 }) });
  eq('1.25倍 1300×1.25×1.5h＝2437.5', L(it, 'ot_out'), 2438);
  eq('1.0倍 1300×8h', L(it, 'ot_in'), 10400);
  eq('裁量手当は満額', L(it, 'fdisc'), 10000);
  /* 別に支給する印が無い時は、含む分（300分）を引いた後の残業（270分）から取り分ける */
  const i2 = run(p, { legalOverMin: 570 }, { allowanceDefs: [DISC], adjustments: OS({ flat: 120 }) });
  eq('含む分を引いた 270分−1.0倍の120分＝150分×1.25', L(i2, 'ot_out'), 4063);
  eq('1.0倍の120分', L(i2, 'ot_in'), 2600);
  t('含む分に入った残業は1.0倍で払い直さない', W(run(p, { legalOverMin: 240 }, { allowanceDefs: [DISC], adjustments: OS({ flat: 120 }) }), 'ot_flat_over'));
}

console.log('3. 入社の月の残業の単価（固定残業の手当を外す・基本給の時給は今までどおり）');
{
  const DISC = { code: 'disc', name: '裁量手当', sec: 'pay', calc: 'fixed', order: 2, attrs: { overtime_base: false } };
  const SK = { code: 'sk', name: '資格手当', sec: 'pay', calc: 'fixed', order: 1 };
  const p = MO(190000, { avg_month_hours: 172, entry_date: '2026-12-01', allowances: [{ code: 'sk', amount: 12000 }, { code: 'disc', amount: 10000 }], fixed_ot: { allowance_code: 'disc', covered_min: 440, checked: true } });
  const it = run(p, { imported: true, workDays: 10, schedInMin: 4800, legalOverMin: 350 }, { allowanceDefs: [SK, DISC] }, { prorate_mode: 'hourly8' });
  eq('基本給の時給 212000÷172＝1232.5…→1233×80h', L(it, 'basic'), 98640);
  /* 含む時間 440×10日÷22日＝200分 → 350分のうち150分を払う。単価 202000÷172＝1174.4…→1175 */
  eq('残業の単価 202000÷172→1175×1.25×2.5h＝3671.875', L(it, 'ot_out'), 3672);
  const nf = run(Object.assign({}, p, { fixed_ot: undefined }), { imported: true, workDays: 10, schedInMin: 4800, legalOverMin: 350 }, { allowanceDefs: [SK, DISC] }, { prorate_mode: 'hourly8' });
  eq('固定残業代の設定が無い人は今までどおり同じ時給 1233×1.25×350分', L(nf, 'ot_out'), 8991);
}

console.log('4. 期間の途中の改定（改定日の前と後）');
{
  const YK = { code: 'yk', name: '役職手当', sec: 'pay', calc: 'fixed', order: 1 };
  const p1 = MO(187000, { avg_month_hours: 172 }), p2 = Object.assign({}, p1, { allowances: [{ code: 'yk', amount: 6000 }] });
  const sg = () => [seg('2026-11-16', '2026-11-30', p1, { schedDays: 10, legalOverMin: 700, estimated: true }), seg('2026-12-01', '2026-12-15', p2, { schedDays: 11, legalOverMin: 740, estimated: true })];
  const full = { imported: true, schedDays: 21, legalOverMin: 1440 };
  /* 前 187000÷172→1088・後 193000÷172→1123。前15h（うち1hは1.0倍）・後9h */
  const it = run(p1, full, { allowanceDefs: [YK], segments: sg(), adjustments: OS({ flat: 60, after: 540 }) }, Object.assign({ mid_fixed: 'half' }, ON));
  eq('残業 1088×1.25×14h＋1123×1.25×9h（12633.75→12634）', L(it, 'ot_out'), 19040 + 12634);
  eq('1.0倍 1088×1h', L(it, 'ot_in'), 1088);
  eq('役職手当は半分（6000÷2）', L(it, 'fyk'), 3000);
  eq('変わらない月給は満額のまま', L(it, 'basic'), 187000);
  t('根拠に「半分」', /半分/.test(LB(it, 'fyk')) && /半分/.test(LB(it, 'basic')), [LB(it, 'fyk'), LB(it, 'basic')]);
  t('渡した区切りの勤怠を書き換えない', JSON.stringify(sg()) === JSON.stringify((() => { const s = sg(); run(p1, full, { allowanceDefs: [YK], segments: s, adjustments: OS({ after: 540 }) }, ON); return s; })()));
  const dd = run(p1, full, { allowanceDefs: [YK], segments: sg() }, ON);
  eq('選ばない時は今までどおり所定労働日数の比 6000×11÷21', L(dd, 'fyk'), 3142);
  eq('改定日の後の時間を入れない時は今までの分け方 1088×1.25×700分＋1123×1.25×740分', L(dd, 'ot_out'), Math.ceil(1088 * 1.25 * 700 / 60) + Math.ceil(1123 * 1.25 * 740 / 60));
  /* 改定日の後の分のうちの1.0倍 */
  const f2 = run(p1, full, { allowanceDefs: [YK], segments: sg(), adjustments: OS({ after: 540, flat_after: 120 }) }, ON);
  eq('後の1.0倍 1123×2h', L(f2, 'ot_in'), 2246);
  eq('前15h＋後7h', L(f2, 'ot_out'), 1088 * 1.25 * 15 + Math.ceil(1123 * 1.25 * 7));
  /* 月給の昇給 1000円は半月で500円 */
  const r2 = run(p1, full, { segments: [seg('2026-11-16', '2026-11-30', p1, { schedDays: 10 }), seg('2026-12-01', '2026-12-15', MO(188000, { avg_month_hours: 172 }), { schedDays: 11 })] }, Object.assign({ mid_fixed: 'half' }, ON));
  eq('月給の昇給 1000円は 500円', L(r2, 'basic'), 187500);
  /* 時給の人: 上げた分×改定日の後の時間 */
  const h = run(HR(1000), { imported: true, schedInMin: 6000 }, { segments: [seg('2026-11-16', '2026-11-30', HR(1000), { schedInMin: 2800, estimated: true }), seg('2026-12-01', '2026-12-15', HR(1015), { schedInMin: 3200, estimated: true })], adjustments: OS({ work_after: 3600 }) }, ON);
  eq('時給の人 1000×40h＋1015×60h', L(h, 'basic'), 40000 + 60900);
  /* 60時間超は時の順（前から積む） */
  const o6 = run(HR(1000), { legalOverMin: 4200, over60Min: 600 }, { segments: [seg('2026-11-16', '2026-11-30', HR(1000), { legalOverMin: 100 }), seg('2026-12-01', '2026-12-15', HR(1100), { legalOverMin: 4100, over60Min: 600 })], adjustments: OS({ after: 500 }) }, ON);
  eq('前3700分のうち60時間を超えた100分＋後の500分', L(o6, 'ot_over60'), Math.ceil(1000 * 0.25 * 100 / 60) + Math.ceil(1100 * 0.25 * 500 / 60));
  /* 使えない形 */
  const three = run(HR(1000), { legalOverMin: 600 }, { segments: [seg('2026-11-16', '2026-11-24', HR(1000), { legalOverMin: 200 }), seg('2026-11-25', '2026-12-04', HR(1050), { legalOverMin: 200 }), seg('2026-12-05', '2026-12-15', HR(1100), { legalOverMin: 200 })], adjustments: OS({ after: 60 }) }, ON);
  t('改定が2回の月は「改定日の後」を使わず知らせる', W(three, 'ot_split_many') && L(three, 'ot_out') === Math.ceil(1000 * 1.25 * 200 / 60) + Math.ceil(1050 * 1.25 * 200 / 60) + Math.ceil(1100 * 1.25 * 200 / 60), three.warnings);
  const non = run(HR(1000), { legalOverMin: 600 }, { adjustments: OS({ flat: 60, after: 120 }) });
  t('改定の無い月に「改定日の後」があれば使わず知らせる（1.0倍の分は使う）', W(non, 'ot_split_noseg') && L(non, 'ot_in') === 1000 && L(non, 'ot_out') === 11250, non.warnings);
  const ov = run(p1, full, { allowanceDefs: [YK], segments: sg(), adjustments: OS({ after: 9999 }) }, ON);
  t('改定日の後がその月の残業より長ければ、ある分だけ・知らせる', W(ov, 'ot_split_over') && L(ov, 'ot_out') === Math.ceil(1123 * 1.25 * 1440 / 60), [L(ov, 'ot_out'), ov.warnings]);
}

console.log('5. 雇用保険料の端数と、交通費の調整');
{
  /* 率は表の値（令和8年度の一般の事業・本人分）を使い、端数の境目だけを賃金の側で作る */
  const EMP = { health: { on: false }, pension: { on: false }, emp: { on: true } };
  const e = (w, adj) => run(MO(w, { ins: EMP }), {}, { adjustments: adj || [] });
  const base = 200000, r = L(e(base), 'emp') / base;   /* 200000 は率の刻みで割り切れる */
  t('率は 0.5% か 0.55% か 0.6% のどれか', [0.005, 0.0055, 0.006].indexOf(r) >= 0, r);
  const exp = (w) => { const v = Math.round(w * r * 10000), f = Math.floor(v / 10000); return (v - f * 10000) * 2 > 10000 ? f + 1 : f; };
  [200099, 200100, 200101, 200140, 200199, 231895, 231955].forEach((w) => eq('賃金' + w + ' の本人分', L(e(w), 'emp'), exp(w)));
  if (r === 0.005) { eq('50銭ちょうどは切り捨て（200100×0.005＝1000.5）', L(e(200100), 'emp'), 1000); eq('50銭超は切り上げ（200101×0.005＝1000.505）', L(e(200101), 'emp'), 1001); }
  const nt = e(200000, [{ kind: 'pay_nontax', name: '立替', amount: 8000, reason: '架空' }]), cm = e(200000, [{ kind: 'pay_commute', name: '交通費', amount: 8000, reason: '架空' }]);
  eq('立替（非課税）は雇用保険の賃金に入らない', L(nt, 'emp'), exp(200000));
  eq('交通費（非課税・雇用保険に数える）は賃金に入る', L(cm, 'emp'), exp(208000));
  t('どちらも課税の支給は同じ・総支給も同じ', nt.taxable === cm.taxable && nt.gross === cm.gross && cm.taxable === 200000, [nt.taxable, cm.taxable]);
}

console.log('6. 目安の知らせ（時間単位の有休と残業がある人・取り込みの月にも打刻の月にも出す）');
{
  const a = { imported: true, legalOverMin: 600, hourlyPaidMin: 60, schedInMin: 9600 };
  t('分け方が無ければ知らせる', W(run(MO(208000), a), 'ot_flat_hint'));
  t('分け方があれば（0 でも）知らせない', !W(run(MO(208000), a, { adjustments: OS({ flat: 0 }) }), 'ot_flat_hint'));
  t('残業が無い・時間単位の有休が無い月は知らせない', !W(run(MO(208000), Object.assign({}, a, { legalOverMin: 0 })), 'ot_flat_hint') && !W(run(MO(208000), Object.assign({}, a, { hourlyPaidMin: 0 })), 'ot_flat_hint'));
  /* 代表者の決定 2026-12-24: 打刻で数えた月にも出す・1日や半日の有休では出さない（それまでの「打刻の月は知らせない」を改めた） */
  const pu = Object.assign({}, a); delete pu.imported;
  const msg = (r) => (r.warnings.filter((w) => w.code === 'ot_flat_hint')[0] || {}).msg || '';
  t('打刻の月（取り込みの印が無い・false）にも知らせる', W(run(MO(208000), pu), 'ot_flat_hint') && W(run(MO(208000), Object.assign({}, a, { imported: false })), 'ot_flat_hint'));
  t('打刻の月も、分け方があれば（0 でも）知らせない', !W(run(MO(208000), pu, { adjustments: OS({ flat: 0 }) }), 'ot_flat_hint'));
  t('1日・半日の有休だけでは知らせない（取り込みの月も打刻の月も）', [pu, a].every((x) => [0.5, 1, 11].every((d) => !W(run(MO(208000), Object.assign({}, x, { hourlyPaidMin: 0, paidDays: d, paidMin: d * 480 })), 'ot_flat_hint'))));
  t('時間外が無く法定内残業だけの月は知らせない', !W(run(MO(208000), Object.assign({}, pu, { legalOverMin: 0, legalInOverMin: 60 })), 'ot_flat_hint'));
  t('知らせの文は取り込みの月と打刻の月で同じ', msg(run(MO(208000), pu)) === msg(run(MO(208000), a)) && /時間単位の有休が60分.*残業の分け方/.test(msg(run(MO(208000), pu))), msg(run(MO(208000), pu)));
  /* 人の種類（反証レビュー 2026-12-24: 一部の人だけ外しても通る穴をふさぐ） */
  t('打刻の月は時給・日給の人にも知らせる', W(run(HR(1300), pu), 'ot_flat_hint') && W(run(HR(10400, { pay_type: 'daily' }), pu), 'ot_flat_hint'));
  const FX = [{ code: 'fx', name: '裁量手当', sec: 'pay', calc: 'fixed', order: 1, attrs: { overtime_base: false } }], fx = (m) => MO(208000, { allowances: [{ code: 'fx', amount: 10000 }], fixed_ot: { allowance_code: 'fx', covered_min: m, checked: true } });
  t('固定残業代に全部含まれて払う残業が無い人には知らせず、超えて払う人には知らせる', !W(run(fx(600), pu, { allowanceDefs: FX }), 'ot_flat_hint') && W(run(fx(300), pu, { allowanceDefs: FX }), 'ot_flat_hint'));
  t('役員には知らせない', !W(run({ pay_type: 'board', board_pay: 300000, allowances: [], ins: NOINS }, pu), 'ot_flat_hint'));
  const sg = run(HR(1000), pu, { segments: [seg('2026-11-16', '2026-12-10', HR(1000), { imported: undefined, legalOverMin: 300, hourlyPaidMin: 60, schedInMin: 8000 }), seg('2026-12-11', '2026-12-15', HR(1100), { legalOverMin: 300, schedInMin: 1600 })] }, ON);
  t('期間の途中の改定で分けた月にも1回だけ知らせる', sg.warnings.filter((w) => w.code === 'ot_flat_hint').length === 1, sg.warnings);
  { const x = run(MO(208000), pu), y = run(MO(208000), pu, { adjustments: OS({ flat: 0 }) });
    t('知らせが出ても額は変わらない（0 と入れた時と同じ）', x.gross === y.gross && x.net === y.net && L(x, 'ot_out') === L(y, 'ot_out') && L(x, 'ot_out') > 0, [x.gross, y.gross]); }
}

console.log('7. 反証レビュー（2026-12-23）の場面');
{
  const HF = { mid_change: true, mid_fixed: 'half' }, DY = { mid_change: true };
  const M2 = (b, o) => MO(b, Object.assign({ avg_month_hours: 168, avg_month_days: 21 }, o || {}));
  const two = (p1, p2, a1, a2, cut, set, more) => run(p1, Object.assign({}, Object.keys(Object.assign({}, a1, a2)).reduce((o, k) => { o[k] = (Number(a1[k]) || 0) + (Number(a2[k]) || 0); return o; }, {})),
    Object.assign({ segments: [seg('2026-11-16', cut[0], p1, a1), seg(cut[1], '2026-12-15', p2, a2)] }, more || {}), set);
  /* (1) 入社の月は半分ずつにしない（日割りが半分で頭打ちにならない） */
  const jo = { entry_date: '2026-11-17' };   /* 日割り（days）は給与の設定の入社日で数える */
  const j1 = two(M2(210000, jo), M2(211000, jo), { schedDays: 19, workDays: 19 }, { schedDays: 2, workDays: 2 }, ['2026-12-13', '2026-12-14'], HF);
  const j0 = two(M2(210000, jo), M2(211000, jo), { schedDays: 19, workDays: 19 }, { schedDays: 2, workDays: 2 }, ['2026-12-13', '2026-12-14'], DY);
  t('(1) 入社の月に改定があっても、半分ずつの設定で額が減らない（日数の比の設定と同じ・210,095円）', L(j1, 'basic') === L(j0, 'basic') && L(j1, 'basic') === 210095, [L(j1, 'basic'), L(j0, 'basic')]);
  /* (2) 欠勤・無給の休暇・代休の控除がある月（月給の人）は、半分ずつの設定でも日数の比と同じ額にして知らせる（控除と釣り合わせる） */
  const off = (b, x1, x2, D1, D2, more) => { const f = (set) => two(M2(210000), M2(b), Object.assign({ schedDays: D1 }, x1), Object.assign({ schedDays: D2 }, x2), ['2026-12-10', '2026-12-11'], Object.assign({ absence_deduct: true }, set, more || {})); return [f(HF), f(DY)]; };
  const cs = [[211000, { absentDays: 12 }, {}, 18, 3], [211000, { absentDays: 10 }, {}, 10, 9], [211000, { absentDays: 5, compDays: 3 }, {}, 8, 8], [211000, {}, { absentPartMin: 60 }, 11, 11], [100000, { absentDays: 20 }, {}, 20, 2], [100000, { absentDays: 20 }, { absentDays: 2 }, 20, 2], [211000, {}, { specialUnpaidDays: 1 }, 11, 11]];
  const rs = cs.map((c) => off(...c));
  t('(2) 休みの控除がある月は、総支給・控除とも日数の比の設定と同じ（7場面）', rs.every(([h, d]) => h.gross === d.gross && L(h, 'absence') === L(d, 'absence') && L(h, 'basic') === L(d, 'basic')), rs.map(([h, d]) => [h.gross, d.gross]));
  t('(2) その時だけ知らせる', rs.every(([h, d]) => W(h, 'mid_half_absence') && !W(d, 'mid_half_absence')));
  eq('(2) 欠勤12日の控除は 120,000 円まで引く（半分で頭打ちにならない）', L(rs[0][0], 'absence'), -120000);
  t('(2) 減給の月に前の20日を休んでも、後ろの2日の分（100,000円の22分の2＝9,090円か9,091円）が残る・全部休めば 0', [9090, 9091].indexOf(rs[4][0].gross) >= 0 && rs[5][0].gross === 0, [rs[4][0].gross, rs[5][0].gross]);
  const [n1] = off(211000, {}, {}, 18, 3), [n2] = off(211000, { absentDays: 2 }, {}, 18, 3, { absence_deduct: false }), [n3] = off(211000, { lateMin: 60 }, {}, 18, 3, { late_deduct: true });
  t('(2) 休みが無い月・欠勤を引かない設定・遅刻だけの月は半分ずつ（210,500円）・知らせなし', L(n1, 'basic') === 210500 && L(n2, 'basic') === 210500 && L(n3, 'basic') === 210500 && L(n3, 'late') === -1250 && ![n1, n2, n3].some((x) => W(x, 'mid_half_absence')), [L(n1, 'basic'), L(n2, 'basic'), L(n3, 'basic'), L(n3, 'late')]);
  /* (3) 1.0倍の分は改定日の前・60時間を超えた分は後ろ: 上乗せから引く */
  const o60 = two(HR(1000), HR(1000), { legalOverMin: 1800, schedDays: 11 }, { legalOverMin: 1920, over60Min: 120, schedDays: 11 }, ['2026-11-30', '2026-12-01'], DY, { adjustments: OS({ flat: 120 }) });
  t('(3) 1.0倍の2時間を除いた残業がちょうど60時間なら、上乗せの行なし・合計 77,000（分けない時と同じ）', L(o60, 'ot_over60') === undefined && L(o60, 'ot_in') + L(o60, 'ot_out') === 77000, o60.lines.filter((l) => /^ot_/.test(l.code)));
  /* (4) 手当と別に支給する残業が改定日の後にある: 記録と同じ値を入れても額が変わらない */
  const FD = [{ code: 'fx', name: '裁量手当', sec: 'pay', calc: 'fixed', order: 1, attrs: { overtime_base: false } }], fp = (b) => M2(b, { allowances: [{ code: 'fx', amount: 10000 }], fixed_ot: { allowance_code: 'fx', covered_min: 300, checked: true } });
  const s4 = (more) => two(fp(168000), fp(174720), { legalOverMin: 300, schedDays: 11 }, { legalOverMin: 180, sepOverMin: 180, schedDays: 11 }, ['2026-11-30', '2026-12-01'], DY, Object.assign({ allowanceDefs: FD }, more));
  t('(4) 別に支給する残業は、改定日の後の単価のまま（1040×1.25×3h＝3,900）', L(s4({}), 'ot_out') === 3900 && L(s4({ adjustments: OS({ after: 180 }) }), 'ot_out') === 3900, [L(s4({}), 'ot_out'), L(s4({ adjustments: OS({ after: 180 }) }), 'ot_out')]);
  /* (5) 改定日の後の所定内を入れると、労働時間×単価の手当も動く: 25h×50＋75h×100 */
  const TD = [{ code: 'tk', name: '時間手当', sec: 'pay', calc: 'hour', order: 1 }], tp = (u) => HR(1000, { allowances: [{ code: 'tk', amount: u }] });
  const s5 = two(tp(50), tp(100), { schedInMin: 3000, workMin: 3000, schedDays: 10, estimated: true }, { schedInMin: 3000, workMin: 3000, schedDays: 10, estimated: true }, ['2026-11-30', '2026-12-01'], DY, { allowanceDefs: TD, adjustments: OS({ work_after: 4500 }) });
  eq('(5) 時間手当 25h×50＋75h×100', L(s5, 'ftk'), 8750);
  /* (6) 改定が2回以上: 1.0倍の分を前の区切りから順に当てる */
  const sg3 = (f) => run(HR(1000), { legalOverMin: 540 }, { adjustments: OS({ flat: f }), segments: [seg('2026-11-16', '2026-11-25', HR(1000), { legalOverMin: 180, schedDays: 7 }), seg('2026-11-26', '2026-12-05', HR(1000), { legalOverMin: 180, schedDays: 7 }), seg('2026-12-06', '2026-12-15', HR(1000), { legalOverMin: 180, schedDays: 7 })] }, DY);
  const s6 = sg3(420);
  t('(6) 3区切りでも 1.0倍の420分を全部当てる（分けない時と同じ 7h×1000＋2h×1250＝9,500）・知らせなし', L(s6, 'ot_in') + L(s6, 'ot_out') === 9500 && Q(s6, 'ot_in') === 420 && !W(s6, 'ot_flat_over'), s6.lines.filter((l) => /^ot_/.test(l.code)));
  const s6b = sg3(660);
  t('(6) 3区切りで月の残業より長い時は、月の時間（540分）を書いて1回だけ知らせる', s6b.warnings.filter((w) => w.code === 'ot_flat_over').length === 1 && /660分/.test(s6b.warnings.find((w) => w.code === 'ot_flat_over').msg) && /540分/.test(s6b.warnings.find((w) => w.code === 'ot_flat_over').msg), s6b.warnings);
  /* (7) 交通費の調整が非課税の限度を超える時は知らせる（額は変えない）。車・片道3km の限度 4,200円 */
  const cp = HR(1000, { commute: { monthly: 4000, means: 'car', distance_km: 3 } });
  const c7 = (v) => run(cp, { schedInMin: 6000 }, { adjustments: [{ kind: 'pay_commute', name: '交通費', amount: v, reason: '架空' }] });
  t('(7) 限度を超えたら知らせる（非課税のまま）・超えなければ知らせない', W(c7(5000), 'commute_adj_over') && c7(5000).buckets.nontax === 9000 && !W(c7(200), 'commute_adj_over'), [c7(5000).warnings, c7(5000).buckets]);
  /* 再レビュー: 給与形態が変わる月は半分ずつにしない・改定日を動かした時の知らせ・交通費の知らせの抜け */
  const jm = [M2(210000), HR(1000), { schedDays: 19, schedInMin: 9120 }, { schedDays: 2, schedInMin: 960 }, ['2026-12-13', '2026-12-14']];
  t('(再1) 月給から時給に変わる月は、半分ずつの設定でも日数の比と同じ（206,000円）', two(...jm, HF).gross === two(...jm, DY).gross && two(...jm, HF).gross === 206000, [two(...jm, HF).gross, two(...jm, DY).gross]);
  const dm = (nm) => two(HR(1000), HR(1200), { legalOverMin: 600, schedDays: 11 }, { legalOverMin: 240, schedDays: 11 }, ['2026-12-09', '2026-12-10'], DY, { adjustments: OS({ name: nm, after: 240 }) });
  t('(再5) 前の改定日で入れた時間が残っていれば知らせる・同じ改定日と印の無い名前は知らせない', W(dm('残業の分け方（改定日 12/1）'), 'ot_split_day') && !W(dm('残業の分け方（改定日 12/10）'), 'ot_split_day') && !W(dm('残業の分け方'), 'ot_split_day'), dm('残業の分け方（改定日 12/1）').warnings);
  const cm = run(HR(1000, { commute: { monthly: 9000, means: 'car', distance_km: 3 } }), { schedInMin: 6000 }, { adjustments: [{ kind: 'pay_commute', name: '交通費', amount: -3000, reason: '架空' }] });
  t('(再4) マイナスの交通費の調整で、通勤手当に課税の分がある時は知らせる', W(cm, 'commute_adj_minus') && !W(cm, 'commute_adj_over'), cm.warnings);
  const kd = [{ code: 'kt_commute', name: '通勤手当', sec: 'pay', calc: 'count', order: 1, attrs: { income_tax: false } }];
  const kc = run(HR(1000, { commute: { monthly: 0, means: 'car', distance_km: 3 } }), { schedInMin: 6000, allow: { items: { commute: { qty: 20, unit: 200, amt: 4000 } } } }, { allowanceDefs: kd, adjustments: [{ kind: 'pay_commute', name: '交通費', amount: 3000, reason: '架空' }] });
  const dd = [{ code: 'tsukin', name: '通勤手当（日額）', sec: 'pay', calc: 'day', order: 1, attrs: { income_tax: false } }, { code: 'kt_dist', name: '移動距離手当', sec: 'pay', calc: 'count', order: 2, attrs: { income_tax: false } }];
  const c8 = run(HR(1000, { allowances: [{ code: 'tsukin', amount: 200 }], commute: { monthly: 0, means: 'car', distance_km: 3 } }), { schedInMin: 6000, workDays: 20 }, { allowanceDefs: dd, adjustments: [{ kind: 'pay_commute', name: '交通費', amount: 3000, reason: '架空' }] });
  const c9 = run(HR(1000, { commute: { monthly: 0, means: 'car', distance_km: 3 } }), { schedInMin: 6000, allow: { items: { dist: { qty: 20, unit: 200, amt: 4000 } } } }, { allowanceDefs: dd, adjustments: [{ kind: 'pay_commute', name: '交通費', amount: 3000, reason: '架空' }] });
  t('(再4) 出勤日数×日額の通勤手当も数える・移動距離手当は数えない', L(c8, 'ftsukin') === 4000 && W(c8, 'commute_adj_over') && L(c9, 'fkt_dist') === 4000 && !W(c9, 'commute_adj_over'), [L(c8, 'ftsukin'), c8.warnings, L(c9, 'fkt_dist'), c9.warnings]);
  t('(再4) 勤怠の手当で払う通勤手当 4,000円も非課税の分に数える（＋3,000円で限度 4,200円を超える）', L(kc, 'fkt_commute') === 4000 && W(kc, 'commute_adj_over'), [L(kc, 'fkt_commute'), kc.warnings]);
  /* (13) 役員 */
  const b1 = run({ pay_type: 'board', board_pay: 300000, allowances: [], ins: NOINS }, null, { adjustments: OS({ flat: 60 }) });
  t('(13) 役員に入れても額は変わらず、使っていないことを知らせる', b1.gross === 300000 && W(b1, 'ot_split_board'), b1.warnings);
}

console.log('\n' + (fail ? '✗' : '✓') + ' 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
