/* freee の月の集計の取り込み（kintai-freee-import.js・kintai-calc.js の取り込みの置き換え・給与への通し）の試験（2026-11-23 新設・凍結仕様 ~/Claude/Work/勤怠管理アプリ/ROOT-freee-month-import.md）
   実行: node check/unit/kintai_freee_import_test.js（環境変数 KINTAI_CALC で別の版の kintai-calc.js を当てられる）
   守りたいこと:
     1. 読み口: 見出しの別名（日本語・API の名前）・「時:分」・見出しに「分」のある列の整数の分・全角・BOM・CRLF・引用符・表題の行・空の欄は 0・
        小数の時間・形の分からない値はその行の誤り・必要な列が無い／同じ意味の列が2つはファイルの誤り・API の月の集計（入れ子の日数と時間・複数時給）
     2. toImport: 従業員コードの照合（A901→0901）・法定外＝所定外（freee の所定外は法定内残業を含まない）・60時間超・4つの和が合わない行は取り込まない・
        当てはめ方の決まっていない欄（特別休暇・代休・振休・有休の時間・みなし・不足時間・所定内法定外・知らない欄）が 0 でない人は取り込まない・
        警告（休日・深夜・欠勤・遅刻早退・予定の働く日の数の違い）・同じ番号の行が2つ／同じ従業員コードの職員が2人は取り込まない・freee に無い職員・氏名は ok の行に入らない
     3. computeMonth の置き換え: 取り込んだ人の合計＝取り込みの値・要確認 0（要確認の一覧にも出ない）・勤務中／まだ出勤していないの印を外す・
        予定から数える鍵（所定日数・記号ごとの回数・夜勤の回数）・休暇の記録や手入力の有休を上乗せしない・勤怠なし（none）の人・形の違う取り込みは使わない・
        取り込みの無い人の結果は取り込みのある人がいてもいなくても1バイトも変わらない・別の月分の取り込みは使わない・月全体の合計・締めの控えの imported
     4. 給与との通し（受入条件1）: 架空の3人（時給・月給・夜勤のある月給）で、取り込み → 勤怠の画面の数え方で締めの控え → 控えと月の読み出しを JSON で1往復 →
        給与の画面（payroll.js）の verifyKintai と同じ数え直し（締めた時の設定・別の時刻・DB の並び）→ attFromKintai・attSame で控えと同じ・att が仕様の表どおり
   ★職員は架空（試験 甲〜戊・従業員コード 9901〜9905）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const C = require(process.env.KINTAI_CALC || path.join(ROOT, 'kintai-calc.js'));
const F = require(path.join(ROOT, 'kintai-freee-import.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const J = (x) => JSON.stringify(x);

console.log('\n— 1. 読み口（CSV・API） —');
{
  /* 払いに効く列（法定休日・深夜・欠勤・有休日数・遅刻早退）は必ず要る（チーフの決定 2026-11-23）。短い見本の CSV は末尾に PAY の5列を足す */
  const PAYH = ',法定休日労働時間,深夜労働時間,欠勤日数,有休日数,遅刻早退時間', PAYV = ',0:00,0:00,0,0,0:00';
  const csv = '﻿勤怠の月の集計（見本）\r\n従業員番号,氏名,勤務日数,総労働時間(分),所定内労働時間,所定外労働時間,法定内残業時間,深夜労働時間,有休日数,法定休日労働時間,欠勤日数,遅刻早退時間,特別休暇日数,備考\r\n' +
    'A901,"試験 甲",２０,"9600",１５０:００,10:00,2:00,0:00,1.5,0:00,0,0:00,,見本\r\n0902,試験 乙,10,4800,80:00,0:00,0:00,1:00,0,0:00,0,0:00,0,\r\n';
  const p = F.parseFreeeMonthCsv(csv);
  t('表題の行を飛ばし、従業員番号の見出しの行を見つける・誤り 0・2行', p.errors.length === 0 && p.rows.length === 2, p.errors);
  const r0 = p.rows[0];
  t('全角の数字・「時:分」・見出しに（分）のある列の整数・必須でない列（特別休暇）の空は 0・日数の 1.5', r0.code === '0901' && r0.src.work_days === 20 && r0.src.total_work_mins === 9600 && r0.src.total_normal_work_mins === 9000
    && r0.src.total_overtime_except_normal_work_mins === 600 && r0.src.total_overtime_within_statutory_work_mins === 120 && r0.src.total_latenight_work_mins === 0 && r0.src.num_paid_holidays === 1.5 && r0.src.num_special_holidays_used === 0 && !r0.err, r0);
  t('氏名は読むが src に入れない・使わなかった列は unknown', r0.name === '試験 甲' && !('name' in r0.src) && J(p.unknown) === J(['備考']), [r0, p.unknown]);
  const bad = F.parseFreeeMonthCsv('従業員番号,勤務日数,総労働時間,所定内労働時間,所定外労働時間,法定内残業時間' + PAYH + '\n9901,20,9600,150.5,0:00,0:00' + PAYV + '\n9902,20,160:00,160:00,0:00,0:00' + PAYV + '\n9903,0.3,0:00,0:00,0:00,0:00' + PAYV + '\n9904,20,1:2,0:00,0:00,0:00' + PAYV + '\n');
  t('分の書いていない見出しの整数（9600）・時間の小数（150.5）・日数の 0.3・「1:2」はその行の誤り（ほかの行は読める）',
    /総労働時間「9600」/.test(bad.rows[0].err) && /所定内労働時間「150.5」/.test(bad.rows[0].err) && !bad.rows[1].err && /勤務日数「0.3」/.test(bad.rows[2].err) && /総労働時間「1:2」/.test(bad.rows[3].err), bad.rows.map((x) => x.err || ''));
  const miss = F.parseFreeeMonthCsv('従業員コード,勤務日数,総労働時間\n9901,1,8:00\n');
  t('必要な列が無ければファイルの誤り（所定内・所定外・法定内残業と払いに効く5列＝8つ）', miss.errors.length === 8 && miss.rows.length === 0, miss.errors);
  const payMiss = F.parseFreeeMonthCsv('従業員番号,勤務日数,総労働時間,所定内労働時間,所定外労働時間,法定内残業時間,深夜労働時間,有休日数\n9901,1,8:00,8:00,0:00,0:00,0:00,0\n');
  t('払いに効く列（法定休日・欠勤・遅刻早退）が無ければファイルの誤りで、どの列が無いかを出す（取り込む行を作らない）',
    payMiss.rows.length === 0 && J(payMiss.errors) === J(['必要な列「法定休日労働時間」が見つかりません。', '必要な列「欠勤日数」が見つかりません。', '必要な列「遅刻早退時間」が見つかりません。']), payMiss.errors);
  t('休暇の種類などの列（特別休暇・代休・振休・有休の時間・みなし・不足時間・所定休日・所定内法定外）は無くても読めて、missing で知らせる（0 として扱う・仮置き）・API の名前の見出しの CSV は missing 0',
    p.errors.length === 0 && ['代休日数', '振休日数', '有休時間', '不足時間', 'みなし外の法定内残業時間', 'みなし外の時間外労働時間', '所定休日労働時間', '所定内法定外労働時間'].every((x) => p.missing.indexOf(x) >= 0)
    && ['欠勤日数', '法定休日労働時間', '深夜労働時間', '有休日数', '遅刻早退時間'].every((x) => p.missing.indexOf(x) < 0)
    && F.parseFreeeMonthCsv(F.toCanonicalCsv([{ code: '9901', src: {} }])).missing.length === 0, [p.missing, F.parseFreeeMonthCsv(F.toCanonicalCsv([{ code: '9901', src: {} }])).missing]);
  t('従業員番号の列が無い・空のファイルは誤り', F.parseFreeeMonthCsv('氏名,勤務日数\n試験,1\n').errors.length === 1 && F.parseFreeeMonthCsv('').errors.length === 1);
  const dupc = F.parseFreeeMonthCsv('従業員番号,総労働時間,総勤務時間,勤務日数,所定内労働時間,所定外労働時間,法定内残業時間' + PAYH + '\n9901,1:00,1:00,1,1:00,0:00,0:00' + PAYV + '\n');
  t('同じ意味の列が2つ（総労働時間・総勤務時間）は誤り', dupc.errors.some((e) => /同じ意味の列/.test(e)), dupc.errors);
  const lf = F.parseFreeeMonthCsv('従業員番号,勤務日数,総労働時間,所定内労働時間,所定外労働時間,法定内残業時間,特別休暇日数' + PAYH + '\n"99,01",1,8:00,8:00,0:00,0:00,1' + PAYV + '\n');
  /* ── 反証レビュー（2026-11-23）の4件 ── */
  const H10 = '従業員番号,氏名,勤務日数,総労働時間,所定内労働時間,所定外労働時間,法定内残業時間' + PAYH;
  const blankRows = F.parseFreeeMonthCsv(H10 + '\n0002,架空二\n0003,,,,,,,,,,,\n0004,架空四,1,8:00,8:00,0:00,0:00,-,0:00,0,0,0:00\n,,,,,,,,,,,,\n0005,架空五,1,8:00,8:00,0:00,0:00' + PAYV + '\n');
  const br = blankRows.rows;
  t('必須の列の値が欠けた行（「0002,架空二」だけ）・全部空の行・「-」の行はその行の誤りで、どの列かを出す（0 にしない）',
    br.length === 4 && /必要な列の値が空です（勤務日数・総労働時間・所定内労働時間・所定外労働時間・法定内残業時間・法定休日労働時間・深夜労働時間・欠勤日数・有休日数・遅刻早退時間）/.test(br[0].err)
    && /必要な列の値が空です（勤務日数/.test(br[1].err) && /必要な列の値が空です（法定休日労働時間）/.test(br[2].err) && !br[3].err, br.map((x) => x.code + ':' + (x.err || '')));
  const blankImp = F.toImport(br, [{ staff_id: 'sB2', emp_code: '0002' }, { staff_id: 'sB3', emp_code: '0003' }, { staff_id: 'sB4', emp_code: '0004' }, { staff_id: 'sB5', emp_code: '0005' }]);
  t('欠けた行は取り込まない（理由つき）・そろった行だけ取り込む・何も無い行は数えない', blankImp.ok.length === 1 && blankImp.ok[0].staff_id === 'sB5' && blankImp.refused.length === 3
    && blankImp.refused.every((x) => /必要な列の値が空です/.test(x.why)), blankImp);
  const kw = F.parseFreeeMonthCsv(H10 + ',特別休暇取得日数,代休取得日数,振替休日取得日数,謎の列,育児休暇日数\n0006,架空六,1,8:00,8:00,0:00,0:00' + PAYV + ',2,1,1,5,0\n0007,架空七,1,8:00,8:00,0:00,0:00' + PAYV + ',0,0,0,5,0\n0008,架空八,1,8:00,8:00,0:00,0:00' + PAYV + ',0,0,0,0,1\n');
  const kwImp = F.toImport(kw.rows, [{ staff_id: 'sK6', emp_code: '0006' }, { staff_id: 'sK7', emp_code: '0007' }, { staff_id: 'sK8', emp_code: '0008' }]);
  t('休暇の種類の別名（特別休暇取得日数・代休取得日数・振替休日取得日数）に 2・1・1 がある人は取り込まない', kw.errors.length === 0 && kw.rows[0].src.num_special_holidays_used === 2 && kw.rows[0].src.num_compensatory_holidays_used === 1 && kw.rows[0].src.num_substitute_holidays_used === 1
    && kwImp.refused.some((x) => x.staff_id === 'sK6' && /特別休暇の日数/.test(x.why) && /代休の日数/.test(x.why) && /振休の日数/.test(x.why)), kwImp.refused);
  t('知らない列「謎の列」は値があっても取り込みを止めない（使わなかった列に出す）', J(kw.unknown) === J(['謎の列']) && kwImp.ok.some((x) => x.staff_id === 'sK7'), [kw.unknown, kwImp.ok.map((x) => x.staff_id)]);
  t('名前に休暇などの語がある知らない列（育児休暇日数）は、値が 0 でない人を取り込まない（知らない列「…」に値があります）', J(kw.watch) === J(['育児休暇日数'])
    && kwImp.refused.some((x) => x.staff_id === 'sK8' && /知らない列「育児休暇日数」に値があります/.test(x.why)) && !kwImp.ok.some((x) => x.staff_id === 'sK8'), kwImp.refused);
  const PER0 = { from: '2026-11-16', to: '2026-12-15' };
  const pcsv = (a, b) => F.parseFreeeMonthCsv('従業員番号,開始日,締め日,勤務日数,総労働時間,所定内労働時間,所定外労働時間,法定内残業時間' + PAYH + '\n9901,' + a + ',' + b + ',1,8:00,8:00,0:00,0:00' + PAYV + '\n');
  const pOk = F.toImport(pcsv('2026/11/16', '2026年12月15日').rows, [{ staff_id: 'sP1', emp_code: '9901' }], { period: PER0 });
  const pNg = F.toImport(pcsv('2026-11-01', '2026-11-30').rows, [{ staff_id: 'sP1', emp_code: '9901' }], { period: PER0 });
  t('CSV の期間の列（開始日・締め日）がこの月分の期間と同じなら取り込む・違えばファイルの誤り（1人も取り込まない）',
    pOk.ok.length === 1 && !pOk.periodError && pNg.ok.length === 0 && /ファイルの期間（2026-11-01〜2026-11-30）が、この月分の期間（2026-11-16〜2026-12-15）と違います/.test(pNg.periodError), [pOk, pNg]);
  t('期間の列の日付が読めなければその行の誤り', /開始日「11月16日」/.test(pcsv('11月16日', '2026-12-15').rows[0].err || ''));
  const apiP = F.fromApiSummaries([{ num: '9901', summary: Object.assign({ start_date: '2026-11-01', end_date: '2026-11-30' }, { work_days: 1, total_work_mins: 480, total_normal_work_mins: 480, total_overtime_except_normal_work_mins: 0,
    total_overtime_within_statutory_work_mins: 0, total_holiday_work_mins: 0, total_latenight_work_mins: 0, num_absences: 0, num_paid_holidays: 0, total_lateness_and_early_leaving_mins: 0 }) }]);
  t('API の start_date・end_date がこの月分の期間と違えばファイルの誤り', /ファイルの期間/.test(F.toImport(apiP, [{ staff_id: 'sP1', emp_code: '9901' }], { period: PER0 }).periodError || '') && !apiP[0].err);
  /* 10月分の本物の集計で見つけた型（2026-11-23）: 有休を使い過ぎた人の残りは freee が負の値で出す。使わない欄なので行を断らない */
  const apiNeg = F.fromApiSummaries([{ num: '9902', summary: { work_days: 1, total_work_mins: 480, total_normal_work_mins: 480, total_overtime_except_normal_work_mins: 0,
    total_overtime_within_statutory_work_mins: 0, total_holiday_work_mins: 0, total_latenight_work_mins: 0, num_absences: 0, num_paid_holidays: 1, total_lateness_and_early_leaving_mins: 0,
    num_paid_holidays_left: -1, num_paid_holidays_and_hours_left: { days: -1, hours: 0 }, total_excess_statutory_work_mins: 0 } }]);
  const impNeg = F.toImport(apiNeg, [{ staff_id: 'sP2', emp_code: '9902' }], {});
  t('API: 有休の残りが負の人も取り込める（使わない欄は読まない・src にも入れない）', !apiNeg[0].err && impNeg.ok.length === 1 && impNeg.refused.length === 0
    && !('num_paid_holidays_left' in apiNeg[0].src) && !('num_paid_holidays_and_hours_left.days' in apiNeg[0].src), [apiNeg[0].err, impNeg.refused]);
  const csvNeg = F.parseFreeeMonthCsv('従業員番号,勤務日数,総労働時間,所定内労働時間,所定外労働時間,法定内残業時間,法定休日労働時間,深夜労働時間,欠勤日数,有休日数,遅刻早退時間,有休残日数\r\n9902,1,8:00,8:00,0:00,0:00,0:00,0:00,0,1,0:00,-1\r\n');
  t('CSV: 有休残日数が負でもその行の誤りにしない', csvNeg.rows.length === 1 && !csvNeg.rows[0].err, csvNeg.rows[0]);
  t('API の行に必須の欄が無ければその行の誤り',/欄が無い: .*num_absences/.test(F.fromApiSummaries([{ num: '9901', summary: { work_days: 1 } }])[0].err || ''));
  const sc = F.srcClean(Object.assign({ ['x'.repeat(61)]: 1, Bad: 1, big: 2000000, ok_a: 1 }, ...Array.from({ length: 70 }, (_, i) => ({ ['k' + String(i).padStart(2, '0')]: i }))));
  t('srcClean: DB が受ける形だけ残す（60字以下・英小文字の名前・0〜1000000・60欄まで）・捨てた数を返す', Object.keys(sc.src).length === 60 && !('Bad' in sc.src) && !('big' in sc.src) && !(('x'.repeat(61)) in sc.src) && sc.dropped === 74 - 60, [Object.keys(sc.src).length, sc.dropped]);
  t('LF だけの改行・引用符の中のカンマ・特別休暇の列の別名', lf.rows.length === 1 && lf.rows[0].code === '99,01' && lf.rows[0].src.num_special_holidays_used === 1, lf.rows);
  /* API の名前の見出し（toCanonicalCsv）と行き来しても同じ */
  const api = F.fromApiSummaries([
    { num: 'A903', summary: { year: 2026, month: 12, start_date: '2026-11-16', end_date: '2026-12-15', work_days: 21, total_work_mins: 10200, total_normal_work_mins: 9600,
      total_overtime_except_normal_work_mins: 600, total_overtime_within_statutory_work_mins: 0, total_excess_statutory_work_mins: 600, total_holiday_work_mins: 0,
      total_latenight_work_mins: 0, num_absences: 0, num_paid_holidays: 0.5, num_paid_holidays_and_hours: { days: 0.5, hours: 0 }, num_paid_holidays_left: 9.5,
      num_paid_holidays_and_hours_left: { days: 9, hours: 4 }, num_special_holidays_and_hours_used: { days: 0, hours: 0 }, total_lateness_and_early_leaving_mins: 0,
      multi_hourly_wages: [], work_records: [{ date: '2026-11-16' }], total_shortage_work_mins: 0 } },
    { num: '9904', summary: { work_days: -1 } },
    { num: '9905', summary: null },
  ]);
  t('API: 入れ子の日数と時間は「親.子」・複数時給は行の数・日ごとの勤怠と日付は読まない', api[0].code === '0903' && api[0].src['num_paid_holidays_and_hours.hours'] === 0 && !('num_paid_holidays_and_hours_left.hours' in api[0].src) /* ★2026-11-23: 使わない欄（有休の残り）は読まない形に変えた（負の値で行を断らないため）。前は 4 を読んでいた */
    && api[0].src['multi_hourly_wages.count'] === 0 && !('work_records' in api[0].src) && !('start_date' in api[0].src) && !('year' in api[0].src) && !api[0].err, api[0]);
  t('API: 負の数・集計の無い人はその行の誤り', /work_days/.test(api[1].err) && /月の集計がありません/.test(api[2].err), [api[1].err, api[2].err]);
  const canon = F.toCanonicalCsv([api[0]]);
  t('toCanonicalCsv: 見出しは num・期間（start_date・end_date）と API の名前・氏名は無い・CRLF', /^num,start_date,end_date,work_days,total_work_mins,/.test(canon) && /\r\n/.test(canon) && !/name/.test(canon.split('\r\n')[0]));
  const back = F.parseFreeeMonthCsv(canon);
  t('toCanonicalCsv → parseFreeeMonthCsv で同じ src（数の欄は全部）', back.errors.length === 0 && back.rows.length === 1 && back.rows[0].code === '0903'
    && Object.keys(api[0].src).every((k) => back.rows[0].src[k] === api[0].src[k]), [back.errors, back.rows[0] && back.rows[0].src]);
}

console.log('\n— 2. toImport（突き合わせ・取り込まない・警告） —');
const SRC = (o) => Object.assign({ work_days: 20, total_work_mins: 9600, total_normal_work_mins: 9000, total_overtime_except_normal_work_mins: 480, total_overtime_within_statutory_work_mins: 120 }, o || {});
{
  const staff = [{ staff_id: 'sF1', emp_code: '0901', schedDays: 20 }, { staff_id: 'sF2', emp_code: 'A902', schedDays: 19 }, { staff_id: 'sF3', emp_code: '9903', schedDays: 5 },
    { staff_id: 'sF4', emp_code: '9904', schedDays: 0 }, { staff_id: 'sF5', emp_code: '9905', schedDays: 3 }, { staff_id: 'sF6', emp_code: '9905', schedDays: 3 }];
  const rows = [
    { code: F.codeNorm('A901'), name: '試験 甲', src: SRC() },
    { code: '0902', src: SRC({ total_holiday_work_mins: 0, total_latenight_work_mins: 90, num_absences: 1, total_lateness_and_early_leaving_mins: 25 }) },
    { code: '9905', src: SRC() },
    { code: '9999', src: SRC() },
  ];
  const r = F.toImport(rows, staff);
  const o1 = r.ok.find((x) => x.staff_id === 'sF1');
  t('A901 と 0901 を同じ人として結ぶ・vals は仕様の表どおり（法定外＝所定外・freee の所定外は法定内残業を含まない・2026-12-05 に直した）', o1 && J(o1.vals) === J({ workDays: 20, workMin: 9600, schedInMin: 9000, legalInOverMin: 120, legalOverMin: 480, holidayMin: 0, nightMin: 0, over60Min: 0, absentDays: 0, lateMin: 0, paidDays: 0 }), o1);
  t('ok の行に氏名が入らない・src は数だけ', o1 && !J(o1).includes('試験') && Object.values(o1.src).every((v) => typeof v === 'number'));
  const o2 = r.ok.find((x) => x.staff_id === 'sF2');
  t('深夜・欠勤・遅刻早退は取り込んで警告（給与の払い方は未検証）・予定の働く日の数の違いも警告', o2 && o2.vals.nightMin === 90 && o2.vals.absentDays === 1 && o2.vals.lateMin === 25
    && r.warn.filter((w) => w.staff_id === 'sF2').length === 4 && r.warn.some((w) => w.staff_id === 'sF2' && /予定の働く日（19日）と freee の勤務日数（20日）/.test(w.why)), r.warn);
  t('勤怠の職員に同じ従業員コードの人が2人いれば取り込まない', r.refused.some((x) => x.code === '9905' && /2人以上/.test(x.why)), r.refused);
  t('勤怠の職員に無い番号は unmatched', J(r.unmatched) === J(['9999']));
  t('freee に無い職員＝予定のある人だけ（予定の無い sF4・同じコードで断った sF5・sF6 は入れない）', J(r.missingStaff) === J(['sF3']), r.missingStaff);
  const dup = F.toImport([{ code: '9903', src: SRC() }, { code: '9903', src: SRC() }], staff);
  t('同じ番号の行が2つは両方とも取り込まない', dup.ok.length === 0 && dup.refused.length === 2 && dup.refused.every((x) => /2つ以上/.test(x.why)) && dup.missingStaff.indexOf('sF3') < 0, dup);
  const ref = (o) => F.toImport([{ code: '9903', src: SRC(o) }], staff);
  const refuseKeys = ['num_special_holidays_used', 'num_compensatory_holidays_used', 'num_substitute_holidays_used', 'num_paid_holidays_and_hours.hours',
    'total_shortage_work_mins', 'total_deemed_paid_overtime_within_statutory_work_mins', 'total_deemed_paid_overtime_except_normal_work_mins', 'total_deemed_paid_excess_statutory_work_mins',
    'total_overtime_within_normal_work_mins', 'multi_hourly_wages.count', 'num_special_holidays_and_hours_used.hours'];
  t('特別休暇・代休・振休・有休の時間・不足時間・みなし・所定内法定外・複数時給が 0 でない人は取り込まない（理由つき）',
    refuseKeys.every((k) => { const x = ref({ [k]: 1 }); return x.ok.length === 0 && x.refused.length === 1 && x.refused[0].staff_id === 'sF3'; }),
    refuseKeys.filter((k) => ref({ [k]: 1 }).ok.length));
  t('同じ欄が 0 なら取り込む（当てはめないだけ）', refuseKeys.every((k) => ref({ [k]: 0 }).ok.length === 1));
  t('知らない API の欄が 0 でなければ取り込まない・0 なら取り込む', ref({ total_new_kind_mins: 30 }).refused.length === 1 && /total_new_kind_mins/.test(ref({ total_new_kind_mins: 30 }).refused[0].why) && ref({ total_new_kind_mins: 0 }).ok.length === 1);
  t('法定外の欄（excess_statutory）・有休の残りは使わない（0 でなくても取り込む）', ref({ total_excess_statutory_work_mins: 480, num_paid_holidays_left: 10 }).ok.length === 1);
  const mis = ref({ total_work_mins: 9500 });
  t('4つの和（所定内＋法定内残業＋法定外＋法定休日）が総労働と合わない行は取り込まない', mis.ok.length === 0 && /総労働/.test(mis.refused[0].why), mis.refused);
  const hol = ref({ total_work_mins: 10080, total_holiday_work_mins: 480 });
  t('法定休日の労働は holidayMin（4つの和に入る）・警告2つ（払い方・法定休日に働いた日の数）', hol.ok.length === 1 && hol.ok[0].vals.holidayMin === 480 && hol.warn.filter((w) => /法定休日/.test(w.why)).length === 2, hol);
  const big = ref({ total_work_mins: 9000 + 120 + 4000, total_overtime_except_normal_work_mins: 4000 });
  const half = ref({ work_days: 20.5 });
  t('勤務日数の半日（20.5）は取り込まない（給与の attFromKintai が整数に丸めて freee の値と違ってしまうため）', half.ok.length === 0 && /勤務日数が整数ではありません/.test(half.refused[0].why), half.refused);
  t('60時間超＝法定外−3600', big.ok.length === 1 && big.ok[0].vals.legalOverMin === 4000 && big.ok[0].vals.over60Min === 400, big.ok[0] && big.ok[0].vals);
  const neg = ref({ total_overtime_except_normal_work_mins: 0 });
  t('所定外が足りない（4つの和が総労働より少ない）は断る', neg.ok.length === 0 && neg.refused.length === 1);
  /* 本番の形（2026-12-05）: 法定内残業と所定外の両方がある人。総労働＝所定内＋法定内残業＋所定外。前の読み方では所定外から法定内残業を引いて4つの和が合わず断っていた */
  const both = ref({ total_work_mins: 9000 + 90 + 930, total_overtime_within_statutory_work_mins: 90, total_overtime_except_normal_work_mins: 930 });
  t('法定内残業と所定外の両方がある人を取り込む（法定内残業＝90・法定外＝所定外の930のまま）', both.ok.length === 1 && both.ok[0].vals.legalInOverMin === 90 && both.ok[0].vals.legalOverMin === 930 && both.ok[0].vals.workMin === 10020, both);
  const rng = F.toImport([{ code: '9903', src: SRC({ total_work_mins: 50000, total_normal_work_mins: 49400 }) }], staff);
  t('分が 31日×24時間を超える値は取り込まない', rng.ok.length === 0 && /範囲/.test(rng.refused[0].why), rng.refused);
  const er = F.toImport([{ code: '9903', src: {}, err: '読めない値があります（見本）' }, { code: '', src: {} }], staff);
  t('読めない値の行・番号が空の行は取り込まない', er.ok.length === 0 && er.refused.length === 2 && er.refused[0].why === '読めない値があります（見本）');
  t('zeroVals は全部 0 で valsWhy を通る・valsWhy は知らない鍵を断る', F.valsWhy(F.zeroVals()) === null && /知らない鍵/.test(F.valsWhy(Object.assign(F.zeroVals(), { paidMin: 0 }))));
  t('empNorm は kintai-calc.js と同じ規則（A001→0001・A12→0012・ほかはそのまま）', F.empNorm('A001') === '0001' && F.empNorm('A12') === '0012' && F.empNorm('9001') === '9001' && F.empNorm('B001') === 'B001' && F.empNorm('A00001') === 'A00001');
}

console.log('\n— 3. computeMonth の置き換え —');
const YM = '2026-12', PER = { from: '2026-11-16', to: '2026-12-15' };
const iso = (d, hm) => d + 'T' + hm + ':00+09:00';
const addD = (d, n) => C.addDays(d, n);
const dates = []; for (let d = PER.from; d <= PER.to; d = addD(d, 1)) dates.push(d);
const dow = (d) => new Date(d + 'T12:00:00+09:00').getUTCDay();
/* 架空の5人: 甲（時給・平日日勤）・乙（月給・平日日勤）・丙（月給・夜勤のある）・丁（取り込みなし・打刻あり）・戊（freee に無い＝勤怠なし） */
const STAFF = [
  { staff_id: 'sQ1', name: '試験 甲', code: '9901', office: 'facility', emp_code: '9901', active: true },
  { staff_id: 'sQ2', name: '試験 乙', code: '9902', office: 'visit', emp_code: '9902', active: true },
  { staff_id: 'sQ3', name: '試験 丙', code: '9903', office: 'facility', emp_code: '9903', active: true },
  { staff_id: 'sQ4', name: '試験 丁', code: '9904', office: 'day', emp_code: '9904', active: true },
  { staff_id: 'sQ5', name: '試験 戊', code: '9905', office: 'facility', emp_code: '9905', active: true },
];
const SCHED = [];
let pid = 0;
const PUN = [];
dates.concat([addD(PER.to, 1)]).forEach((d) => {
  const w = dow(d);
  if (w !== 0 && w !== 6) {
    ['sQ1', 'sQ2', 'sQ4', 'sQ5'].forEach((sid) => SCHED.push({ staff_id: sid, work_date: d, seq: 1, office: STAFF.find((s) => s.staff_id === sid).office, start_at: iso(d, '09:00'), end_at: iso(d, '18:00'), break_min: 60, kind: 'work', symbol: '日', paid_min: 0 }));
    if (d <= PER.to) { PUN.push({ id: 'p' + (++pid), staff_id: 'sQ4', kind: 'in', at: iso(d, '09:00'), source: 'tablet', created_at: iso(d, '09:00') }, { id: 'p' + (++pid), staff_id: 'sQ4', kind: 'out', at: iso(d, '18:00'), source: 'tablet', created_at: iso(d, '18:00') }); }
  }
  /* 丙: 月・木は夜勤（17時〜翌9時・休憩2時間）・火・水・金は日勤 */
  if (w === 1 || w === 4) SCHED.push({ staff_id: 'sQ3', work_date: d, seq: 1, office: 'facility', start_at: iso(d, '17:00'), end_at: iso(addD(d, 1), '09:00'), break_min: 120, kind: 'night', symbol: '夜', paid_min: 0 });
  else if (w === 2 || w === 3 || w === 5) SCHED.push({ staff_id: 'sQ3', work_date: d, seq: 1, office: 'facility', start_at: iso(d, '09:00'), end_at: iso(d, '18:00'), break_min: 60, kind: 'work', symbol: '日', paid_min: 0 });
});
/* 甲の有休の行（シフトの「有」）と、休暇の記録（時間単位の有休）・手入力の有休を1つずつ（取り込んだ人には上乗せしない） */
SCHED.push({ staff_id: 'sQ1', work_date: '2026-11-21', seq: 1, office: 'facility', start_at: null, end_at: null, break_min: 0, kind: 'paid', symbol: '有', paid_min: 480 });
const ABS = [{ id: 'ab1', staff_id: 'sQ1', date: '2026-11-18', kind: 'hourly_paid', minutes: 60, paid: true, type_code: null, link_date: null }];
const LEAVE = [{ id: 'lu1', staff_id: 'sQ2', use_date: '2026-11-19', days: 1 }];
const nWork = (sid) => new Set(SCHED.filter((r) => r.staff_id === sid && (r.kind === 'work' || r.kind === 'night') && r.work_date >= PER.from && r.work_date <= PER.to).map((r) => r.work_date)).size;
const nNight = SCHED.filter((r) => r.staff_id === 'sQ3' && r.kind === 'night' && r.work_date >= PER.from && r.work_date <= PER.to).length;
const VALS = {
  sQ1: { workDays: nWork('sQ1'), workMin: 9000 + 300 + 0, schedInMin: 9000, legalInOverMin: 300, legalOverMin: 0, holidayMin: 0, nightMin: 0, over60Min: 0, absentDays: 0, lateMin: 10, paidDays: 1 },
  sQ2: { workDays: nWork('sQ2'), workMin: 9600 + 0 + 600, schedInMin: 9600, legalInOverMin: 0, legalOverMin: 600, holidayMin: 0, nightMin: 0, over60Min: 0, absentDays: 0, lateMin: 0, paidDays: 0 },
  sQ3: { workDays: nWork('sQ3') + 1, workMin: 9000 + 120 + 240, schedInMin: 9000, legalInOverMin: 120, legalOverMin: 240, holidayMin: 0, nightMin: 2520, over60Min: 0, absentDays: 0, lateMin: 0, paidDays: 0 },
};
const MI = (sid, src, id) => ({ id: id || ('mi-' + sid), ym: YM, period: { from: PER.from, to: PER.to }, vals: VALS[sid], source: src || 'freee_csv', created_at: '2026-12-16T10:00:00+09:00' });
const staffWith = (imp) => STAFF.map((s) => imp[s.staff_id] ? Object.assign({}, s, { month_import: imp[s.staff_id] }) : Object.assign({}, s));
const NOW_LOCK = Date.parse('2026-12-16T10:00:00+09:00');
const CFG = { legal_holiday: 0, hourlyPaidLeave: true, breakThresholdH: 6, breakH: 1, nightBreakH: 2 };
const calc = (staff, extra) => C.computeMonth(Object.assign({ ym: YM, period: PER, staff, schedule: SCHED, punches: PUN, days: [], leave_uses: LEAVE, absences: ABS, config: CFG, now: NOW_LOCK }, extra || {}));
{
  const base = calc(staffWith({}));
  const m = calc(staffWith({ sQ1: MI('sQ1'), sQ2: MI('sQ2'), sQ3: MI('sQ3'), sQ5: { id: 'mi-sQ5', ym: YM, period: { from: PER.from, to: PER.to }, vals: F.zeroVals(), source: 'none', created_at: '2026-12-16T10:00:00+09:00' } }));
  const P = (mm, sid) => mm.people.find((p) => p.staff.staff_id === sid);
  t('前提: 取り込みの無い時は、打刻の無い甲・乙・丙・戊に要確認がある（締められない）', ['sQ1', 'sQ2', 'sQ3', 'sQ5'].every((s) => P(base, s).sum.reviewCount > 0) && P(base, 'sQ4').sum.reviewCount === 0);
  ['sQ1', 'sQ2', 'sQ3'].forEach((sid) => {
    const s = P(m, sid).sum;
    t(sid + ': 合計の表の鍵が取り込みの値と同じ・要確認 0・earlyLeaveMin 0・imported', Object.keys(VALS[sid]).every((k) => s[k] === VALS[sid][k]) && s.reviewCount === 0 && s.earlyLeaveMin === 0
      && J(s.imported) === J({ source: 'freee_csv', id: 'mi-' + sid }), Object.keys(VALS[sid]).filter((k) => s[k] !== VALS[sid][k]));
  });
  const s1 = P(m, 'sQ1').sum, s2 = P(m, 'sQ2').sum, s3 = P(m, 'sQ3').sum, s5 = P(m, 'sQ5').sum;
  t('休暇の記録・手入力の有休・シフトの有休の分を上乗せしない（paidMin・時間単位の有休・予定の無い日の有休は 0）', s1.paidMin === 0 && s1.hourlyPaidMin === 0 && s1.hourlyPaidEffMin === 0 && s1.paidNoSchedDays === 0 && s1.paidNoSchedMin === 0 && s1.paidOffDays === 0 && s2.paidMin === 0 && s2.paidDays === 0,
    [s1.paidMin, s1.hourlyPaidMin, s1.paidNoSchedDays, s2.paidMin, s2.paidDays]);
  t('予定から数える: 所定日数は今の数え方（予定の働く日＋有休の日）・記号ごとの回数は予定どおり働いた数＋有休の記号',
    s1.schedDays === P(base, 'sQ1').sum.schedDays && s1.counts['日'] === nWork('sQ1') && s1.counts['有'] === 1 && s2.counts['日'] === nWork('sQ2'), [s1.schedDays, s1.counts, s2.counts]);
  t('予定から数える: 夜勤の回数＝予定の夜勤の塊（打刻なしでも）・記号「夜」「日」の回数', s3.nightShiftCount === nNight && nNight > 0 && s3.counts['夜'] === nNight && s3.counts['日'] === nWork('sQ3') - nNight, [s3.nightShiftCount, nNight, s3.counts]);
  t('予定の働く日と freee の勤務日数が違えば警告（丙は1日多い）・同じなら警告なし', s3.warnings.some((w) => /予定の働く日（\d+日）と、freee から取り込んだ勤務日数/.test(w)) && !s1.warnings.some((w) => /予定の働く日/.test(w)), [s1.warnings, s3.warnings]);
  t('仮置きの鍵: overtimeMin＝法定内残業＋法定外・byOffice＝主事業所に総労働・36協定の丸めの前の値＝取り込みの値', s1.overtimeMin === 300 && s2.overtimeMin === 600 && J(s2.byOffice) === J({ visit: VALS.sQ2.workMin }) && s2.legalOverRawMin === 600 && s2.holidayRawMin === 0);
  t('勤怠なし（none）: 全部 0・要確認 0・記号の回数は有休だけ・夜勤 0・予定の働く日の警告', s5.workMin === 0 && s5.workDays === 0 && s5.reviewCount === 0 && J(s5.counts) === '{}' && s5.nightShiftCount === 0
    && s5.warnings.some((w) => /勤怠なし（0）として取り込みました。予定の働く日が \d+ 日あります/.test(w)) && J(s5.imported) === J({ source: 'none', id: 'mi-sQ5' }), s5);
  t('要確認の一覧に取り込んだ人が出ない（丁は打刻どおりで要確認なし）', C.reviewList(m).length === 0, C.reviewList(m).slice(0, 3));
  t('取り込んだ人の塊は確認済み・取り込みの印・日の一覧はそのまま（打刻は作らない）', P(m, 'sQ1').days.length === P(base, 'sQ1').days.length && P(m, 'sQ1').days.every((d) => d.blocks.every((b) => b.checked && b.imported && !b.working && b.punches.length === 0)));
  t('取り込みの無い人（丁）の結果は、ほかの人の取り込みがあっても1バイトも変わらない', J(P(m, 'sQ4')) === J(P(base, 'sQ4')));
  t('月全体の合計は置き換えた後の値（総労働・要確認）', m.totals.workMin === VALS.sQ1.workMin + VALS.sQ2.workMin + VALS.sQ3.workMin + P(base, 'sQ4').sum.workMin && m.totals.reviewCount === 0, m.totals);
  const other = calc(staffWith({ sQ1: Object.assign(MI('sQ1'), { ym: '2026-11' }) }));
  const core = (mm) => J({ people: mm.people.map((p) => ({ sid: p.staff.staff_id, days: p.days, sum: p.sum })), totals: mm.totals });   /* staff の行は渡した行のまま（month_import の鍵も見える）なので比べない */
  t('別の月分の取り込み（ym が違う）は使わない＝取り込みの無い時と日・合計・月の合計が1バイトも同じ', core(other) === core(base));
  const broken = calc(staffWith({ sQ1: Object.assign(MI('sQ1'), { vals: Object.assign({}, VALS.sQ1, { workMin: 1 }) }), sQ2: Object.assign(MI('sQ2'), { source: 'excel' }), sQ3: 'x' }));
  t('形の違う取り込み（4つの和が合わない・知らない source・オブジェクトでない）は使わず、警告を出して要確認を残す（締めない側）',
    ['sQ1', 'sQ2', 'sQ3'].every((s) => P(broken, s).sum.reviewCount === P(base, s).sum.reviewCount && !P(broken, s).sum.imported && P(broken, s).sum.warnings.some((w) => /形か期間が違うため使っていません/.test(w))));
  const perOff = calc(staffWith({ sQ1: Object.assign(MI('sQ1'), { period: { from: '2026-12-01', to: '2026-12-31' } }), sQ2: Object.assign(MI('sQ2'), { period: undefined }) }));
  t('取り込んだ時の期間が今の期間と違う（締め日を変えた）・期間が無い取り込みは使わない（要確認が残る・警告）',
    ['sQ1', 'sQ2'].every((s0) => !P(perOff, s0).sum.imported && P(perOff, s0).sum.reviewCount === P(base, s0).sum.reviewCount && P(perOff, s0).sum.warnings.some((w) => /形か期間が違うため使っていません/.test(w))));
  const halfDay = calc(staffWith({ sQ1: Object.assign(MI('sQ1'), { vals: Object.assign({}, VALS.sQ1, { workDays: 20.5 }) }) }));
  t('勤務日数が整数でない取り込みも使わない（給与が整数に丸めるため・DB と同じ決まり）', !P(halfDay, 'sQ1').sum.imported && P(halfDay, 'sQ1').sum.reviewCount > 0);
  const snap = C.snapshotOf(m);
  t('締めの控え: 取り込んだ人の行だけに imported（取り込みの無い丁の行は今の形のまま）', J(snap.rows.find((r) => r.staff_id === 'sQ1').imported) === J({ source: 'freee_csv', id: 'mi-sQ1' })
    && !('imported' in snap.rows.find((r) => r.staff_id === 'sQ4')) && J(snap.rows.find((r) => r.staff_id === 'sQ4')) === J(C.snapshotOf(base).rows.find((r) => r.staff_id === 'sQ4')));
  /* 期間の末日に夜勤の予定があり、翌朝（まだ終わっていない）に締めの窓を開いても、取り込んだ人の塊は「まだ出勤していない」にしない */
  const lastNight = SCHED.concat([{ staff_id: 'sQ3', work_date: PER.to, seq: 2, office: 'facility', start_at: iso(PER.to, '22:00'), end_at: iso(addD(PER.to, 1), '07:00'), break_min: 60, kind: 'night', symbol: '夜', paid_min: 0 }]);
  const early = C.computeMonth({ ym: YM, period: PER, staff: staffWith({ sQ3: MI('sQ3') }), schedule: lastNight, punches: [], days: [], config: CFG, now: Date.parse(addD(PER.to, 1) + 'T06:00:00+09:00') });
  t('末日の夜勤の翌朝: 取り込んだ人の塊に「勤務中」「まだ出勤していない」の印が残らない', P(early, 'sQ3').days.every((d) => d.blocks.every((b) => !b.working && b.flags.indexOf('not_in_yet') < 0 && b.flags.indexOf('working') < 0)));
}

console.log('\n— 4. 給与との通し（受入条件1） —');
{
  /* 給与の画面（payroll.js）を payroll_page_test.js と同じやり方で読む（DOM は偽物・通信なし） */
  const PJ = fs.readFileSync(path.join(ROOT, 'payroll.js'), 'utf8');
  const els = {};
  const el = () => ({ hidden: true, textContent: '', value: '', set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h || ''; }, addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, setAttribute() {} });
  const doc = { getElementById: (id) => (els[id] = els[id] || el()), addEventListener() {}, querySelector: () => el(), querySelectorAll: () => [], body: { classList: { contains: () => false } } };
  const store = { su_device_role: 'field' };
  const win = { localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = String(v); } }, addEventListener() {}, document: doc };
  win.window = win;
  vm.runInNewContext(PJ, Object.assign(win, { setInterval() {}, setTimeout() {}, clearTimeout() {}, Promise, JSON, Math, Date, Object, Array, String, Number, RegExp, Error, isNaN, isFinite, parseInt }));
  const PT = win.__payrollTest;
  t('payroll.js の attFromKintai・attSame を読めた', !!(PT && PT.attFromKintai && PT.attSame));
  /* freee の CSV（API の名前の見出し）→ 読む → 突き合わせ（画面と同じ職員の一覧） */
  const srcOf = (v) => ({ work_days: v.workDays, total_work_mins: v.workMin, total_normal_work_mins: v.schedInMin, total_overtime_within_statutory_work_mins: v.legalInOverMin,
    total_overtime_except_normal_work_mins: v.legalOverMin, total_holiday_work_mins: v.holidayMin, total_latenight_work_mins: v.nightMin, num_absences: v.absentDays,
    total_lateness_and_early_leaving_mins: v.lateMin, num_paid_holidays: v.paidDays });
  const csv = F.toCanonicalCsv([{ code: '9901', src: srcOf(VALS.sQ1) }, { code: '9902', src: srcOf(VALS.sQ2) }, { code: '9903', src: srcOf(VALS.sQ3) }]);
  const before = calc(staffWith({}));
  const list = before.people.map((p) => ({ staff_id: p.staff.staff_id, emp_code: p.staff.emp_code, schedDays: p.days.filter((d) => d.schedWorkMin > 0).length }));
  const ti = F.toImport(F.parseFreeeMonthCsv(csv).rows, list);
  t('取り込む3人・取り込まない 0・freee に無い職員は丁と戊', ti.ok.length === 3 && ti.refused.length === 0 && J(ti.missingStaff.sort()) === J(['sQ4', 'sQ5']), ti);
  /* DB（0123）がする形: kintai_month_get の staff の行に month_import（{id, ym, vals, source, created_at}）・staff の並びは staff_id 順 */
  const dbStaff = STAFF.slice().sort((a, b) => (a.staff_id < b.staff_id ? -1 : 1)).map((s) => {
    const o = ti.ok.find((x) => x.staff_id === s.staff_id);
    if (o) return Object.assign({}, s, { month_import: { id: 'mi-' + s.staff_id, ym: YM, period: { from: PER.from, to: PER.to }, vals: o.vals, source: 'freee_csv', created_at: '2026-12-16T10:00:00+09:00' } });
    /* 戊は画面で「この月は勤怠なし（0）として取り込む」を選んだ人（丁は freee に無いが打刻があるので選ばない） */
    if (s.staff_id === 'sQ5') return Object.assign({}, s, { month_import: { id: 'mi-sQ5', ym: YM, period: { from: PER.from, to: PER.to }, vals: F.zeroVals(), source: 'none', created_at: '2026-12-16T10:00:00+09:00' } });
    return Object.assign({}, s);
  });
  const monthGet = JSON.parse(JSON.stringify({ ok: true, period: PER, staff: dbStaff, schedule: SCHED, punches: PUN, days: [], leave_uses: LEAVE, absences: ABS, settings: { config: { legal_holiday: 0, hourlyPaidLeave: true } } }));
  /* 締める側（kintai.js の recompute と同じ: 設定＋シフトの休憩の決まり・並びは画面の並び（ここでは逆順）・今の時刻は期間の翌日） */
  const lockCfg = Object.assign({}, monthGet.settings.config, { breakThresholdH: 6, breakH: 1, nightBreakH: 2 });
  const atLock = C.computeMonth({ ym: YM, period: monthGet.period, staff: monthGet.staff.slice().reverse(), schedule: monthGet.schedule, punches: monthGet.punches, days: monthGet.days, leave_uses: monthGet.leave_uses, config: lockCfg, absences: monthGet.absences, lockedAt: null, now: NOW_LOCK });
  t('締める時: 要確認 0（受入条件2）', atLock.totals.reviewCount === 0, atLock.people.filter((p) => p.sum.reviewCount).map((p) => p.staff.staff_id));
  const snapshot = JSON.parse(JSON.stringify(C.snapshotOf(atLock)));   /* kintai_month_lock に送って DB に残る控え（JSON の1往復） */
  t('控え: 要確認の残る行が無い（DB の 0120 の締めが断らない）', snapshot.rows.every((r) => r.reviewCount === 0));
  /* 給与の側（payroll.js の verifyKintai と同じ数え直し: 月の読み出しの staff の並び・締めた時の設定・締めた時刻・別の今の時刻） */
  const lockedAt = '2026-12-16T10:05:00+09:00';
  const fresh = C.computeMonth({ ym: YM, period: monthGet.period, staff: monthGet.staff, schedule: monthGet.schedule, punches: monthGet.punches, days: monthGet.days,
    leave_uses: monthGet.leave_uses, config: snapshot.config, absences: monthGet.absences, lockedAt: lockedAt, now: Date.parse('2026-12-24T15:00:00+09:00') });
  const fr = {}, sv = {};
  C.snapshotOf(fresh).rows.forEach((r) => { fr[r.staff_id] = PT.attFromKintai(r); });
  snapshot.rows.forEach((r) => { sv[r.staff_id] = PT.attFromKintai(r); });
  const same = STAFF.map((s) => s.staff_id).filter((sid) => fr[sid] && sv[sid] && PT.attSame(fr[sid], sv[sid]));
  t('verifyKintai の照合: 5人とも控えと数え直しが同じ（ok）', same.length === 5, STAFF.map((s) => s.staff_id).filter((sid) => same.indexOf(sid) < 0));
  /* 給与の下書きの保存の入力（attFromKintai）が freee の値と同じ（仕様の表） */
  ['sQ1', 'sQ2', 'sQ3'].forEach((sid) => {
    const a = sv[sid], v = VALS[sid];
    t(sid + ': att が仕様の表どおり（表の鍵＝freee の値・paidMin 0・earlyLeaveMin 0・reviewCount 0・欠けた鍵なし）', a.missing.length === 0 && Object.keys(v).every((k) => a[k] === v[k]) && a.paidMin === 0 && a.earlyLeaveMin === 0 && a.reviewCount === 0
      && a.hourlyPaidMin === 0 && a.specialPaidMin === 0 && a.holidayWorkDays === 0, Object.keys(v).filter((k) => a[k] !== v[k]).concat(a.missing));
  });
  t('丙: att の夜勤の回数と記号の回数は予定から（夜勤手当・回数の手当の入力）', sv.sQ3.nightShiftCount === nNight && sv.sQ3.counts['夜'] === nNight, [sv.sQ3.nightShiftCount, sv.sQ3.counts]);
  t('丁（取り込みなし）: att は打刻どおり（総労働＝平日×8時間）', sv.sQ4.workMin === nWork('sQ4') * 480 && sv.sQ4.reviewCount === 0, sv.sQ4.workMin);
  t('att の取り込みの印（2026-12-17）: freee から取り込んだ人だけ imported（出勤日数×単価の日数から有休の日を除く印）・勤怠なし（0）と打刻の人は付けない・照合（attSame）は変わらない',
    sv.sQ1.imported === true && sv.sQ2.imported === true && sv.sQ3.imported === true && sv.sQ4.imported === undefined && sv.sQ5.imported === undefined && PT.attSame(sv.sQ1, Object.assign({}, sv.sQ1, { imported: undefined })),
    ['sQ1', 'sQ2', 'sQ3', 'sQ4', 'sQ5'].map((k) => sv[k].imported));
  /* 取り込みを取り消した後（DB が month_import を返さない）は控えと食い違う＝給与の照合が止まる側 */
  const voided = JSON.parse(JSON.stringify(monthGet)); voided.staff.forEach((s) => { delete s.month_import; });
  const fr2 = C.computeMonth({ ym: YM, period: voided.period, staff: voided.staff, schedule: voided.schedule, punches: voided.punches, days: voided.days, leave_uses: voided.leave_uses, config: snapshot.config, absences: voided.absences, lockedAt: lockedAt, now: Date.now() });
  const ng = C.snapshotOf(fr2).rows.filter((r) => !PT.attSame(PT.attFromKintai(r), sv[r.staff_id])).map((r) => r.staff_id).sort();
  t('取り込みが無くなった月を数え直すと、取り込んだ4人（勤怠なしの戊も）が控えと食い違う（給与は止まる側）', J(ng) === J(['sQ1', 'sQ2', 'sQ3', 'sQ5']), ng);
}

/* 取り込み済みの人は「freee に無い職員」に出さない（1人分だけの CSV で足す時に、0 で上書きできる✔︎を並べない・2026-12-17） */
{
  const K = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8');
  const i = K.indexOf('function fiStaffList()'), j = K.indexOf('\n  }\n', i);
  const src = K.slice(i, j + 4);
  const month = { people: [
    { staff: { staff_id: 'sA', emp_code: '0901' }, sum: { imported: { source: 'freee_api' } }, days: [{ schedWorkMin: 480 }] },
    { staff: { staff_id: 'sB', emp_code: '' }, sum: {}, days: [{ schedWorkMin: 480 }, { schedWorkMin: 0 }] },
    { staff: { staff_id: 'sC', emp_code: '' }, sum: { imported: { source: 'none' } }, days: [{ schedWorkMin: 480 }] }
  ] };
  const nd = (() => { const i2 = K.indexOf('function fiNoDone('); return K.slice(i2, K.indexOf('\n  }\n', i2) + 4); })();
  const list = new Function('month', src + '; return fiStaffList();')(month);
  const res = new Function('month', 'F', src + nd + '; return fiNoDone(F.toImport([], fiStaffList(), {}));')(month, F);
  t('1人分の CSV: 取り込み済み（freee）の人は「freee に無い職員」に出さず、取り込みの無い人と勤怠なし（0）の人は出す・予定の日数はそのまま渡す',
    J(res.missingStaff.slice().sort()) === J(['sB', 'sC']) && list.find((x) => x.staff_id === 'sB').schedDays === 1 && list.find((x) => x.staff_id === 'sA').schedDays === 1, [list, res.missingStaff]);
}

/* 退職などで勤怠の職員にいない人を、勤怠の職員に足して freee の値で取り込む（本人指示 2026-12-17） */
{
  const K = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8');
  const fn = (name) => { const i = K.indexOf('function ' + name + '('); const j = K.indexOf('\n  }\n', i); return K.slice(i, j + 4); };
  const one = (name) => { const i = K.indexOf('function ' + name + '('); return K.slice(i, K.indexOf('\n', i)); };
  const csv = '従業員番号,氏名,労働日数,総勤務時間,所定内労働時間,所定外労働時間,法定内残業時間,法定休日労働時間,深夜労働時間,欠勤日数,遅刻早退時間,有休日数\nA901,架空 一郎,10,40:00,40:00,0:00,0:00,0:00,0:00,0,0:00,0\nA902,,5,20:00,20:00,0:00,0:00,0:00,0:00,0,0:00,0\n';
  const parsed = F.parseFreeeMonthCsv(csv);
  const res = F.toImport(parsed.rows, [{ staff_id: 'sX', emp_code: '0001', schedDays: 0 }], {});
  const month = { people: [{ staff: { staff_id: 'fr0903' } }] };
  const fiSt = { parsed: parsed, res: res, add: { '0901': true, '0902': true, '0903': true } };
  const out = new Function('month', 'fiSt', one('fiAddId') + '\n' + one('fiNm') + '\n' + fn('fiSameNameNoCode') + fn('fiAddable') + fn('fiAddList') + '; return { list: fiAddList(), ok3: fiAddable("0903"), ok1: fiAddable("0901") };')(month, fiSt);
  const month2 = { people: [{ staff: { staff_id: 's77', name: '架空\u3000一郎', emp_code: '' } }] };
  const out2 = new Function('month', 'fiSt', one('fiAddId') + '\n' + one('fiNm') + '\n' + fn('fiSameNameNoCode') + fn('fiAddable') + fn('fiAddList') + '; return fiAddList();')(month2, fiSt);
  t('従業員コードの無い職員に同じ氏名（空白の違いは同じ）の人がいる時は足さない（二重に足さない）', J(out2) === J([]), out2);
  t('足す人: 氏名のある勤怠にいない番号だけ（氏名の無い行・番号の重なる人は足さない）・番号は fr＋コード',
    J(out.list) === J([{ code: '0901', staff_id: 'fr0901', name: '架空 一郎' }]) && out.ok3 === false && out.ok1 === true, out);
  const add = F.toImport(parsed.rows.filter((x) => x.code === '0901'), [{ staff_id: 'fr0901', emp_code: '0901', schedDays: 0 }], {});
  t('足す人の行は、足した職員として取り込める形になる（freee の値のまま）', add.ok.length === 1 && add.ok[0].staff_id === 'fr0901' && add.ok[0].vals.workDays === 10 && add.ok[0].vals.workMin === 2400, add);
  const go = fn('fiGo');
  t('取り込みの順: 取り込める形を先に確かめ、勤怠の職員に足す（打刻の画面に出さない active:false）→ 月の集計を取り込む',
    !/throw new Error\('月分が変わった/.test(go) && /p_file_sha: st0\.sha/.test(go) && go.indexOf('addRes.refused.length') > 0 && go.indexOf('addRes.refused.length') < go.indexOf("rpc('kintai_staff_sync'") && go.indexOf("rpc('kintai_staff_sync'") < go.indexOf("rpc('kintai_month_import_put'") && /active: false/.test(go));
  t('✔︎の欄は「勤怠の職員に足し」の文で、変えると描き直す', /name="fi-add"/.test(K) && /e\.target\.name === 'fi-add' && fiSt && !busy\) \{ fiSt\.add\[e\.target\.value\] = !!e\.target\.checked; paint\(\); \}/.test(K));
}

console.log('\n— 5. 任意の鍵 sepOverMin（裁量手当とは別に支給する残業）・hourlyPaidMin（時間単位の有休）（2026-12-21 代表者の決定・DB 統合 0241） —');
{
  const V = (o) => Object.assign({ workDays: 20, workMin: 10290, schedInMin: 9600, legalInOverMin: 0, legalOverMin: 690, holidayMin: 0, nightMin: 0, over60Min: 0, absentDays: 0, lateMin: 0, paidDays: 1 }, o || {});
  const mi = (vals, src) => ({ id: 'mi-x', ym: YM, period: { from: PER.from, to: PER.to }, vals, source: src || 'freee_csv' });
  /* importOf は外へ出していないので、computeMonth で取り込みが効いたか（sum.imported）で見る */
  const io = (vals, src) => ({ ok: !!calc(staffWith({ sQ2: mi(vals, src) })).people.find((p) => p.staff.staff_id === 'sQ2').sum.imported });
  t('鍵11個の行は今までどおり通る（valsWhy・importOf）', F.valsWhy(V()) === null && io(V()).ok === true);
  t('sepOverMin つき（0・法定外と同じ・途中）と hourlyPaidMin つきは3か所の2つ（valsWhy・importOf＝computeMonth）で通る',
    [V({ sepOverMin: 0 }), V({ sepOverMin: 690 }), V({ sepOverMin: 100 }), V({ hourlyPaidMin: 120 }), V({ sepOverMin: 60, hourlyPaidMin: 0 })].every((v) => F.valsWhy(v) === null && io(v).ok === true));
  const BAD = [V({ sepOverMin: 691 }), V({ sepOverMin: -1 }), V({ sepOverMin: 1.5 }), V({ sepOverMin: '60' }), V({ sepOverMin: null }), V({ hourlyPaidMin: -60 }), V({ hourlyPaidMin: 0.5 }),
    V({ hourlyPaidMin: 31 * 1440 + 1 }), V({ hourlyPaidMin: '120' })];
  t('範囲の外・負・小数・文字・空（null）は valsWhy も importOf も断る', BAD.every((v) => F.valsWhy(v) !== null && io(v).ok === false), BAD.map((v) => [F.valsWhy(v), io(v)]));
  t('知らない鍵は valsWhy が今までどおり断る（importOf は前から知らない鍵を見ない）', /知らない鍵/.test(F.valsWhy(V({ paidMin: 0 })) || ''));
  const Z = F.zeroVals();
  t('勤怠なし（none）は 0 だけ通る（sepOverMin・hourlyPaidMin が 0 でなければ断る）', io(Object.assign({}, Z, { sepOverMin: 0, hourlyPaidMin: 0 }), 'none').ok === true
    && io(Object.assign({}, Z, { hourlyPaidMin: 60 }), 'none').ok === false && io(Object.assign({}, Z, { sepOverMin: 1 }), 'none').ok === false);
  t('valsOf は sepOverMin を作らない（freee の値ではない）・時間単位の有休が無い人は鍵を足さない（今と同じ11個）', J(Object.keys(F.valsOf(SRC())).sort()) === J(F.VAL_KEYS.slice().sort()));
  /* computeMonth: 取り込みの値が合計に入る・日の印 ot_sep の分は足さない・締めの控えへ通る */
  const vS = Object.assign({}, VALS.sQ2, { sepOverMin: 300, hourlyPaidMin: 120 });
  const mS = calc(staffWith({ sQ2: { id: 'mi-s', ym: YM, period: { from: PER.from, to: PER.to }, vals: vS, source: 'freee_csv' } }), { days: [{ staff_id: 'sQ2', work_date: '2026-11-18', overtime_ok: true, ot_sep: true }] });
  const sS = mS.people.find((p) => p.staff.staff_id === 'sQ2').sum, rowS = C.snapshotOf(mS).rows.find((r) => r.staff_id === 'sQ2');
  t('取り込みの sepOverMin・hourlyPaidMin が合計に入る（日の印があっても取り込みの値だけ）・払いに効く paidMin・hourlyPaidEffMin・hourlyPaidOffMin は 0 のまま',
    sS.sepOverMin === 300 && sS.hourlyPaidMin === 120 && sS.paidMin === 0 && sS.hourlyPaidEffMin === 0 && sS.hourlyPaidOffMin === 0 && sS.legalOverMin === 600, [sS.sepOverMin, sS.hourlyPaidMin, sS.paidMin]);
  t('締めの控えの行にも sepOverMin・hourlyPaidMin が通る', rowS.sepOverMin === 300 && rowS.hourlyPaidMin === 120, rowS);
  const m0 = calc(staffWith({ sQ2: MI('sQ2') })), m0b = calc(staffWith({ sQ2: MI('sQ2') }), { days: [{ staff_id: 'sQ2', work_date: '2026-11-18', overtime_ok: true, ot_sep: true }] });
  t('鍵の無い取り込み（今までの形）は sepOverMin・hourlyPaidMin が 0（日の印があっても 0）', ['sepOverMin', 'hourlyPaidMin'].every((k) => m0.people.find((p) => p.staff.staff_id === 'sQ2').sum[k] === 0 && m0b.people.find((p) => p.staff.staff_id === 'sQ2').sum[k] === 0));
  t('sepOverMin が法定外を超える取り込みは使わない（形の違う取り込み＝要確認が残る側）', (() => { const mm = calc(staffWith({ sQ2: { id: 'mi-b', ym: YM, period: { from: PER.from, to: PER.to }, vals: Object.assign({}, VALS.sQ2, { sepOverMin: 601 }), source: 'freee_csv' } })); const s0 = mm.people.find((p) => p.staff.staff_id === 'sQ2').sum; return !s0.imported && s0.warnings.some((w) => /取り込んだ値の形/.test(w)); })());
  const K = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8');
  t('画面: 法定外のある「取り込む」行と、足して取り込む人の行に数の欄（aria-label つき・値は esc）を出し、取り込む時に vals の写しへ足す（0 は鍵を付けない）・範囲の外は止める',
    /name="fi-sep" data-sid="' \+ esc\(sid\) \+ '"/.test(K) && /aria-label="' \+ esc\(name\) \+ ' の、うち裁量手当とは別に支給する残業/.test(K) && /value="' \+ esc\(fiSepVal\(sid\)\) \+ '"/.test(K)
    && /fiSepHtml\(o\.staff_id, v\.legalOverMin/.test(K) && /fiSepHtml\(fiAddId\(c\), aw\.ok\[0\]\.vals\.legalOverMin/.test(K) && /if \(n > 0\) v\.sepOverMin = n;/.test(K) && /Object\.assign\(\{\}, o\.vals\)/.test(K) && /if \(sepBad\.length\)/.test(K)
    && !/localStorage[^\n]*fi-sep|sessionStorage[^\n]*fiSt\.sep/.test(K) && /e\.target\.validity && e\.target\.validity\.badInput \? '\?' : e\.target\.value/.test(K));
  /* 画面の値の読み（fiSepNum）: 空は 0・0〜法定外の整数だけ・全角の数字も読む */
  const fn = (name) => { const i = K.indexOf('function ' + name + '('); const j = K.indexOf('\n  }\n', i); return K.slice(i, j + 4); };
  const one = (name) => { const i = K.indexOf('function ' + name + '('); return K.slice(i, K.indexOf('\n', i)); };
  const mkN = (sep, prev) => new Function('fiSt', 'fiRow', one('fiSepPrev') + '\n' + one('fiSepVal') + '\n' + fn('fiSepNum') + '; return fiSepNum;')({ sep }, () => prev ? { sum: { imported: { source: 'freee_csv' }, sepOverMin: prev } } : null);
  const N = (v, lo) => mkN({ a: v })('a', lo);
  t('欄の読み: 数でない入力の印（?）は null・空は 0・「120」は 120・全角「１２０」も 120・法定外を超える・小数・負・文字は null（止める）・法定外が 0 の人は 0',
    N('?', 600) === null && N('', 600) === 0 && N('120', 600) === 120 && N('１２０', 600) === 120 && N('601', 600) === null && N('1.5', 600) === null && N('-1', 600) === null && N('abc', 600) === null && N('50', 0) === 0);
  t('取り込み直し: 書いていない時は前の取り込みの値を初めの値にする（黙って消えない）・書いた値が勝つ', mkN({}, 240)('a', 600) === 240 && mkN({ a: '' }, 240)('a', 600) === 0 && mkN({}, 0)('a', 600) === 0);
  /* 時間単位の有休の取り込み（num_paid_holidays_and_hours） */
  const st = [{ staff_id: 'sH', emp_code: '9911', schedDays: 20 }];
  const H = (o) => F.toImport([{ code: '9911', src: SRC(Object.assign({ num_paid_holidays: 1.25, 'num_paid_holidays_and_hours.days': 1, 'num_paid_holidays_and_hours.hours': 2 }, o || {})) }], st, {});
  const h1 = H();
  t('時間単位の有休のある人を取り込む: paidDays は日の部分・hourlyPaidMin＝時間×60・気になる所「時間単位の有休 n時間（月給の人だけ払えます）」',
    h1.ok.length === 1 && h1.ok[0].vals.paidDays === 1 && h1.ok[0].vals.hourlyPaidMin === 120 && h1.warn.some((w) => w.why === '時間単位の有休 2時間（月給の人だけ払えます）'), h1);
  t('日の部分が 0 で時間だけの人（合算 0.125）も取り込める', (() => { const r = H({ num_paid_holidays: 0.125, 'num_paid_holidays_and_hours.days': 0, 'num_paid_holidays_and_hours.hours': 1 }); return r.ok.length === 1 && r.ok[0].vals.paidDays === 0 && r.ok[0].vals.hourlyPaidMin === 60; })());
  t('時間が整数でない・日の部分の欄が無い・日＋時間÷8 が合算と合わない時は取り込まない（理由を出す）',
    /整数ではありません/.test((H({ 'num_paid_holidays_and_hours.hours': 1.5, num_paid_holidays: 1.1875 }).refused[0] || {}).why)
    && /日の部分）の欄がありません/.test((F.toImport([{ code: '9911', src: SRC({ num_paid_holidays: 1.25, 'num_paid_holidays_and_hours.hours': 2 }) }], st, {}).refused[0] || {}).why)
    && /和と合いません/.test((H({ 'num_paid_holidays_and_hours.days': 0 }).refused[0] || {}).why));
  t('時間が 0 の人は今までどおり有休日数（半日きざみ）で、鍵を足さない・半日きざみでない有休日数は取り込まない',
    (() => { const r = H({ num_paid_holidays: 1.5, 'num_paid_holidays_and_hours.days': 1.5, 'num_paid_holidays_and_hours.hours': 0 }); return r.ok.length === 1 && r.ok[0].vals.paidDays === 1.5 && !('hourlyPaidMin' in r.ok[0].vals); })()
    && H({ num_paid_holidays: 1.25, 'num_paid_holidays_and_hours.hours': 0 }).refused.length === 1);
  t('半日きざみでない有休日数の断りは職員に分かる文（内部の名前 paidDays を出さない・反証レビュー 2026-12-21・文は仮置き）',
    (() => { const w = (H({ num_paid_holidays: 1.25, 'num_paid_holidays_and_hours.hours': 0 }).refused[0] || {}).why || ''; const w2 = (F.toImport([{ code: '9911', src: SRC({ num_paid_holidays: 1.25 }) }], st, {}).refused[0] || {}).why || '';
      return w === '有休日数（1.25）が半日きざみではありません（時間単位の有休の列が CSV に無い時など）' && w2 === w && !/paidDays/.test(w + w2); })());
  const pc = F.parseFreeeMonthCsv('従業員番号,労働日数,総勤務時間,所定内労働時間,所定外労働時間,法定内残業時間,法定休日労働時間,深夜労働時間,欠勤日数,遅刻早退時間,有休日数,有休時間,num_paid_holidays_and_hours.days\n9911,20,160:00,150:00,8:00,2:00,0:00,0:00,0,0:00,1.25,2,1\n9912,20,160:00,150:00,8:00,2:00,0:00,0:00,0,0:00,0,1:30,0\n9913,20,160:00,150:00,8:00,2:00,0:00,0:00,0,0:00,0,0:00,0\n9914,20,160:00,150:00,8:00,2:00,0:00,0:00,0,0:00,0.25,2:00,0\n');
  t('CSV: 有休日数の合算（1.25）・有休時間（整数）・日の部分（API の名前の見出し）を読む・有休時間の「0:00」「2:00」は時間として読み、分のある「1:30」はその行の誤り',
    !pc.rows[0].err && pc.rows[0].src.num_paid_holidays === 1.25 && pc.rows[0].src['num_paid_holidays_and_hours.hours'] === 2 && pc.rows[0].src['num_paid_holidays_and_hours.days'] === 1 && /有休時間「1:30」/.test(pc.rows[1].err || '')
    && !pc.rows[2].err && pc.rows[2].src['num_paid_holidays_and_hours.hours'] === 0 && !pc.rows[3].err && pc.rows[3].src['num_paid_holidays_and_hours.hours'] === 2, pc.rows);
  const api = F.fromApiSummaries([{ num: '9911', summary: { work_days: 20, total_work_mins: 9600, total_normal_work_mins: 9000, total_overtime_except_normal_work_mins: 480, total_overtime_within_statutory_work_mins: 120, total_holiday_work_mins: 0, total_latenight_work_mins: 0, num_absences: 0, total_lateness_and_early_leaving_mins: 0, num_paid_holidays: 1.25, num_paid_holidays_and_hours: { days: 1, hours: 2 } } }]);
  t('API: 入れ子の日の部分と時間を読み、取り込める', api[0].src['num_paid_holidays_and_hours.days'] === 1 && F.toImport(api, st, {}).ok[0].vals.hourlyPaidMin === 120, api[0]);
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
