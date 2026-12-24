/* 勤怠管理の有給（kintai-leave.js）の純関数の試験（2026-11-20 新設・凍結した仕様書 ~/Claude/Work/勤怠管理アプリ/ROOT-v4-master-leave.md の L1〜L8）
   実行: node check/unit/kintai_leave_test.js（環境変数 KINTAI_LEAVE で別の版を当てられる）
   守りたいこと:
     1. 付与の表（6か月で10日・以後1年ごと 11・12・14・16・18・20日・6年6か月以降20日）
     2. 比例付与（週4/3/2/1日・週30時間未満の時だけ。片方が空・30時間以上・週5日は通常の付与）
     3. 入職の6か月後は同じ日（無い日は月末）。付与日は毎回入職日から数える（月末に丸めた日を次の起点にしない）
     4. 期限は付与日から2年（2年後の前日まで使える・その日が無い時は月末＝民法143条2項）・FIFO（使用の日に使える古い付与から）・半日・使える付与の無い使用
     5. 年5日の色（届いた・黄・期限まで60日以内の赤・10日未満や移行の残りは対象外）
     6. 移行日（opening_date より前の自動の付与は数えない）・付与しない日（skip_grants）
     7. シフトの有休と手入力が同じ日にあれば手入力を正にし、二重に数えない（computeMonth の結果から作る）
     8. 端末の時刻帯で日がずれない（別の時刻帯の node で同じ答え）
   ★職員は架空（試験 甲・試験 乙）。 */
'use strict';
const path = require('path');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..', '..');
const LV = process.env.KINTAI_LEAVE || path.join(ROOT, 'kintai-leave.js');
const L = require(LV);
const C = require(path.join(ROOT, 'kintai-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const dates = (list) => list.map((g) => g.grant_date).join(',');
const daysOf = (list) => list.map((g) => g.days).join(',');

console.log('\n— 1. 付与の表 —');
{
  const g = L.autoGrants('2019-04-01', null, '2027-12-31');
  t('入職 2019/4/1 → 2019/10/1 から1年ごと', dates(g) === '2019-10-01,2020-10-01,2021-10-01,2022-10-01,2023-10-01,2024-10-01,2025-10-01,2026-10-01,2027-10-01', dates(g));
  t('日数 10・11・12・14・16・18・20・以後20', daysOf(g) === '10,11,12,14,16,18,20,20,20', daysOf(g));
  t('期限は付与日の2年後の前日', g[0].expires === '2021-09-30' && g[6].expires === '2027-09-30', [g[0].expires, g[6].expires]);
  t('6か月より前は付与なし', L.autoGrants('2026-06-01', null, '2026-11-30').length === 0);
  t('入職日が無い・壊れている時は付与なし（回り続けない）', L.autoGrants(null, null, '2026-11-30').length === 0 && L.autoGrants('2026-02-30', null, '2026-11-30').length === 0);
  const ng = L.nextGrant('2019-04-01', null, '2026-11-20');
  t('次の付与（今日より後の最初）', ng && ng.grant_date === '2027-10-01' && ng.days === 20, ng);
  t('付与日の当日は「次」に入れない', L.nextGrant('2019-04-01', null, '2026-10-01').grant_date === '2027-10-01');
}

console.log('\n— 2. 比例付与 —');
{
  const row = (wd, wh) => daysOf(L.autoGrants('2019-04-01', { weekly_days: wd, weekly_hours: wh }, '2027-12-31'));
  t('週4日・20時間 → 7,8,9,10,12,13,15（以後15）', row(4, 20) === '7,8,9,10,12,13,15,15,15', row(4, 20));
  t('週3日 → 5,6,6,8,9,10,11', row(3, 18) === '5,6,6,8,9,10,11,11,11', row(3, 18));
  t('週2日 → 3,4,4,5,6,6,7', row(2, 10) === '3,4,4,5,6,6,7,7,7', row(2, 10));
  t('週1日 → 1,2,2,2,3,3,3', row(1, 4) === '1,2,2,2,3,3,3,3,3', row(1, 4));
  t('週の所定時間が空 → 通常の付与（そろった時だけ比例）', row(4, null) === '10,11,12,14,16,18,20,20,20', row(4, null));
  t('週の所定日数が空 → 通常の付与', row(null, 20) === '10,11,12,14,16,18,20,20,20');
  t('週4日でも30時間以上 → 通常の付与', row(4, 30) === '10,11,12,14,16,18,20,20,20', row(4, 30));
  t('週5日・20時間 → 通常の付与', row(5, 20) === '10,11,12,14,16,18,20,20,20');
  t('文字の数（DB の numeric）でも同じ', row('3', '18.0') === '5,6,6,8,9,10,11,11,11');
  t('比例付与の印', L.autoGrants('2019-04-01', { weekly_days: 2, weekly_hours: 10 }, '2020-01-01')[0].proportional === true && L.summary({ hireDate: '2019-04-01', profile: { weekly_days: 2, weekly_hours: 10 }, asOf: '2026-01-01' }).proportional === true);
}

console.log('\n— 3. 入職の6か月後の月末の扱い —');
{
  t('入職 8/31 → 2/28（平年）', L.autoGrants('2025-08-31', null, '2026-12-31')[0].grant_date === '2026-02-28');
  const g = L.autoGrants('2025-08-31', null, '2030-12-31');
  t('次の年も入職日から数える（2/28 を起点にしない）・閏年は 2/29', dates(g) === '2026-02-28,2027-02-28,2028-02-29,2029-02-28,2030-02-28', dates(g));
  t('入職 3/31 → 9/30・次も 9/30', dates(L.autoGrants('2026-03-31', null, '2027-12-31')) === '2026-09-30,2027-09-30');
  t('入職 8/29 → 閏年の 2/29、翌年は 2/28', dates(L.autoGrants('2023-08-29', null, '2025-12-31')) === '2024-02-29,2025-02-28');
  t('入職 4/1 → 10/1（同じ日）', L.autoGrants('2026-04-01', null, '2026-12-31')[0].grant_date === '2026-10-01');
  /* ★反証レビュー（2026-11-20）: 前の期待「2/27」は誤り。応当日（2/29）が無い年は、その月の末日（2/28）で満了する（民法143条2項）ので期待を直した */
  t('閏日の付与の期限は、2年後に 2/29 が無いので 2月末日（民法143条2項）', L.expiresOf('2024-02-29') === '2026-02-28' && L.expiresOf('2028-02-29') === '2030-02-28', [L.expiresOf('2024-02-29'), L.expiresOf('2028-02-29')]);
  t('応当日がある時は前日（10/1 → 2年後の 9/30・3/31 → 3/30）', L.expiresOf('2026-10-01') === '2028-09-30' && L.expiresOf('2026-03-31') === '2028-03-30');
  t('閏日の付与の年5日の期間の終わりは翌年の 2/28', L.obligation5([{ grant_date: '2028-02-29', days: 10, kind: 'auto' }], [], '2028-03-01').end === '2029-02-28');
}

console.log('\n— 4. 期限2年・FIFO・半日 —');
{
  const G = [{ grant_date: '2024-10-01', days: 10, kind: 'auto' }, { grant_date: '2025-10-01', days: 11, kind: 'auto' }];
  const b1 = L.balance(G, [{ use_date: '2025-11-10', days: 1 }, { use_date: '2025-11-11', days: 1 }, { use_date: '2025-11-12', days: 1 }], '2025-12-01');
  t('FIFO: 古い付与（2024/10/1）から減る', b1.lots[0].used === 3 && b1.lots[1].used === 0 && b1.remain === 18, b1.lots);
  t('期限の近い分: 2024/10/1 の残り7日（2026/9/30 まで）', b1.soon && b1.soon.days === 7 && b1.soon.expires === '2026-09-30', b1.soon);
  const b2 = L.balance(G, [], '2026-09-30');
  t('期限の当日（2年後の前日）まではまだ使える', b2.remain === 21 && b2.lots[0].state === 'valid');
  const b3 = L.balance(G, [], '2026-10-01');
  t('期限の翌日に古い付与は消える', b3.remain === 11 && b3.lots[0].state === 'expired', b3.remain);
  const b4 = L.balance(G, [{ use_date: '2026-10-05', days: 2 }], '2026-11-01');
  t('期限が切れた後の使用は新しい付与から（切れた付与を食わない）', b4.lots[0].used === 0 && b4.lots[1].used === 2 && b4.remain === 9, b4.lots);
  const b5 = L.balance(G, [{ use_date: '2025-09-20', days: 1 }], '2025-12-01');
  t('付与日より前の使用は、その時に使えた付与からだけ', b5.lots[0].used === 1 && b5.lots[1].used === 0);
  const b6 = L.balance(G, [{ use_date: '2025-11-10', days: 0.5 }, { use_date: '2025-11-11', days: 0.5 }, { use_date: '2025-11-12', days: 0.5 }], '2025-12-01');
  t('半日3回で1.5日・残り19.5日', b6.used === 1.5 && b6.remain === 19.5 && b6.lots[0].remain === 8.5, [b6.used, b6.remain]);
  const b7 = L.balance([{ grant_date: '2025-10-01', days: 1, kind: 'auto' }], [{ use_date: '2025-11-01', days: 1 }, { use_date: '2025-11-02', days: 0.5 }, { use_date: '2024-01-01', days: 1 }], '2025-12-01');
  t('使える付与の無い使用は「付与の無い使用」に数え、残りを負にしない', b7.over === 1.5 && b7.remain === 0, b7);
  const b8 = L.balance(G, [{ use_date: '2025-11-10', days: 1 }, { use_date: '2026-01-10', days: 1, voided_at: '2026-01-01T00:00:00Z' }, { use_date: '2026-02-01', days: 1 }], '2025-12-01');
  t('取り消した使用は数えない・この先の使用は予定に分ける', b8.used === 1 && b8.planned === 1 && b8.remain === 20, b8);
  const b9 = L.balance([{ grant_date: '2025-10-01', days: 5, kind: 'opening' }, { grant_date: '2025-10-01', days: 11, kind: 'auto' }], [{ use_date: '2025-10-02', days: 6 }], '2025-10-03');
  t('同じ付与日なら移行の残りから先に減らす', b9.lots[0].kind === 'opening' && b9.lots[0].used === 5 && b9.lots[1].used === 1);
}

console.log('\n— 5. 年5日の取得義務 —');
{
  const G = [{ grant_date: '2025-10-01', days: 10, kind: 'auto' }];
  const u2 = [{ use_date: '2025-12-01', days: 1 }, { use_date: '2026-01-05', days: 1 }];
  const y = L.obligation5(G, u2, '2026-05-01');
  t('2日・期限まで60日より前 → 黄（あと3日・2026/9/30 まで）', y.state === 'yellow' && y.used === 2 && y.need === 3 && y.end === '2026-09-30', y);
  const r = L.obligation5(G, u2, '2026-08-01');
  t('2日・期限まで60日 → 赤', r.state === 'red' && r.daysLeft === 60, r);
  t('期限まで61日 → 黄', L.obligation5(G, u2, '2026-07-31').state === 'yellow');
  const u5 = u2.concat([{ use_date: '2026-02-01', days: 1 }, { use_date: '2026-03-01', days: 1 }, { use_date: '2026-03-02', days: 0.5 }, { use_date: '2026-03-03', days: 0.5 }]);
  t('5日（半日2回を含む）に届いた → 届いた', L.obligation5(G, u5, '2026-08-01').state === 'ok');
  t('期間の前の使用は数えない', L.obligation5(G, [{ use_date: '2025-09-30', days: 5 }], '2026-05-01').used === 0);
  t('この先の使用は予定（届いたことにしない）', (() => { const o = L.obligation5(G, [{ use_date: '2026-09-01', days: 5 }], '2026-05-01'); return o.state === 'yellow' && o.planned === 5 && o.used === 0; })());
  t('10日未満の付与（比例付与の7日）は対象外', L.obligation5([{ grant_date: '2025-10-01', days: 7, kind: 'auto' }], [], '2026-05-01').state === 'none');
  t('移行の残り（opening）は10日以上でも対象外', L.obligation5([{ grant_date: '2025-10-01', days: 12, kind: 'opening' }], [], '2026-05-01').state === 'none');
  t('手で足した10日以上の付与は対象', L.obligation5([{ grant_date: '2025-10-01', days: 10, kind: 'manual' }], [], '2026-05-01').state === 'yellow');
  t('付与しない日にした付与は対象外', L.obligation5([{ grant_date: '2025-10-01', days: 10, kind: 'auto', status: 'skip' }], [], '2026-05-01').state === 'none');
  t('新しい付与があればその日から数え直す', L.obligation5([...G, { grant_date: '2026-10-01', days: 11, kind: 'auto' }], u5, '2026-10-02').used === 0);
}

console.log('\n— 6. 移行日・付与しない日 —');
{
  const g = L.autoGrants('2019-04-01', { opening_date: '2026-04-01' }, '2026-12-31');
  t('移行日より前の自動の付与は「移行日より前」で数えない', g.filter((x) => x.status === 'opening').length === 7 && g[g.length - 1].grant_date === '2026-10-01' && g[g.length - 1].status === 'ok', g.map((x) => x.status));
  const sm = L.summary({ hireDate: '2019-04-01', profile: { opening_date: '2026-04-01' }, grants: [
    { id: 'g1', grant_date: '2024-10-01', days: 3, kind: 'opening' }, { id: 'g2', grant_date: '2025-10-01', days: 18, kind: 'opening' },
    { id: 'g3', grant_date: '2025-10-01', days: 5, kind: 'opening', voided_at: '2026-05-01T00:00:00Z' }], uses: [{ use_date: '2026-05-10', days: 4 }], asOf: '2026-11-20' });
  t('移行: 前年分3日＋今年分18日＋自動20日、取り消した行は数えない', sm.lots.length === 3 && sm.balance.remain === 37, [sm.lots.map((x) => x.kind + x.days), sm.balance.remain]);
  t('移行の残りの前年分（2024/10/1・期限 2026/9/30）は期限切れ、使用4日は前年分3日＋今年分1日から', sm.balance.lots[0].used === 3 && sm.balance.lots[1].used === 1 && sm.balance.lots[0].state === 'expired', sm.balance.lots);
  const sk = L.autoGrants('2019-04-01', { skip_grants: ['2025-10-01', 'bad'] }, '2026-12-31');
  const so = L.summary({ hireDate: '2019-04-01', profile: { opening_date: '2026-11-01' }, grants: [{ id: 'g9', grant_date: '2026-10-01', days: 20, kind: 'opening' }], uses: [], asOf: '2026-11-20' });
  t('移行した人も年5日を出す（基準日は移行日より前の自動の付与 2026/10/1・残りには数えない）・移行日より前の使用が無い印', so.obligation.state === 'yellow' && so.obligation.grant_date === '2026-10-01' && so.obligation.beforeOpening === '2026-11-01' && so.balance.remain === 20, [so.obligation, so.balance.remain]);
  t('移行日より後の付与が基準日なら印を付けない', !L.summary({ hireDate: '2019-04-01', profile: { opening_date: '2026-04-01' }, asOf: '2026-11-20' }).obligation.beforeOpening);
  /* 反証レビュー（2026-11-20）の high: 移行の残りは移行日の時点の残りなので、移行日より前の使用で二重に減らさない */
  const sp = L.summary({ hireDate: '2025-10-01', profile: { opening_date: '2026-11-20' }, grants: [{ id: 'o1', grant_date: '2026-04-01', days: 5, kind: 'opening' }], uses: [{ use_date: '2026-10-10', days: 1, src: 'shift' }, { use_date: '2026-10-11', days: 1, src: 'shift' }], asOf: '2026-11-20' });
  t('移行日より前の使用は移行の残りから引かない（入職 2025/10/1・移行日 2026/11/20・移行の残り5日・10/10〜11 の有休 → 残り5）', sp.balance.remain === 5 && sp.balance.used === 0, sp.balance);
  t('移行日の当日からの使用は引く', L.summary({ hireDate: '2025-10-01', profile: { opening_date: '2026-11-20' }, grants: [{ id: 'o1', grant_date: '2026-04-01', days: 5, kind: 'opening' }], uses: [{ use_date: '2026-11-20', days: 1 }], asOf: '2026-11-21' }).balance.remain === 4);
  t('balance の移行日（openingDate）を渡さない時は今までどおり', L.balance([{ grant_date: '2026-04-01', days: 5, kind: 'opening' }], [{ use_date: '2026-10-10', days: 1 }], '2026-11-20').remain === 4);
  /* medium: 移行の残りがあるのに移行日が空 → 最も遅い移行の残りの付与日の翌日を移行日とみなし、自動の付与と二重に数えない（仮置き） */
  const sm2 = L.summary({ hireDate: '2019-04-01', profile: {}, grants: [{ id: 'a', grant_date: '2024-10-01', days: 3, kind: 'opening' }, { id: 'b', grant_date: '2025-10-01', days: 18, kind: 'opening' }, { id: 'c', grant_date: '2025-12-01', days: 9, kind: 'opening', voided_at: '2026-01-01T00:00:00Z' }], uses: [], asOf: '2026-09-01' });
  t('移行日が空でも、移行の残りの付与日（最も遅い 2025/10/1 の翌日）を移行日とみなし、同じ日の自動の付与を数えない（残り 3＋18＝21・取り消した行は見ない）', sm2.openingMissing === true && sm2.opening === '2025-10-02' && sm2.balance.remain === 21 && sm2.lots.every((l) => l.kind === 'opening'), [sm2.opening, sm2.balance.remain, sm2.lots.map((l) => l.kind)]);
  t('移行日が空で移行の残りも無ければ、みなさない', !L.summary({ hireDate: '2019-04-01', profile: {}, asOf: '2026-09-01' }).openingMissing && L.openingOf({ opening_date: '2026-01-01' }, [{ grant_date: '2025-10-01', kind: 'opening' }]).date === '2026-01-01');
  t('付与しない日（skip_grants）は「付与しない」で数えない', sk.find((x) => x.grant_date === '2025-10-01').status === 'skip' && sk.filter((x) => x.status === 'skip').length === 1);
  const s2 = L.summary({ hireDate: '2019-04-01', profile: { skip_grants: ['2025-10-01'] }, asOf: '2025-12-01' });
  t('付与しない日の分は残りに入らない（2024/10/1 の18日だけ）', s2.balance.remain === 18, s2.balance.remain);
  t('次の付与が付与しない日なら印が付く', L.nextGrant('2019-04-01', { skip_grants: ['2027-10-01'] }, '2026-11-20').status === 'skip');
  t('有給の設定の入職日が職員マスタの入職日より優先', L.summary({ hireDate: '2019-04-01', profile: { hire_date: '2022-04-01' }, asOf: '2026-11-20' }).hire === '2022-04-01' && L.hireOf('2019-04-01', null) === '2019-04-01' && L.hireOf(null, { hire_date: '' }) === null);
  t('パート・臨時で週の所定日数が空なら注意', L.needsWeekly('part', null) === true && L.needsWeekly('temp', {}) === true && L.needsWeekly('part', { weekly_days: 3 }) === false && L.needsWeekly('full', null) === false);
}

console.log('\n— 7. シフトの有休と手入力（二重に数えない） —');
{
  const K_STAFF = [{ staff_id: 'sT01', name: '試験 甲', office: 'facility', emp_code: '9001' }, { staff_id: 'sT02', name: '試験 乙', office: 'visit', emp_code: '9002' }];
  const paid = (sid, d, min) => ({ staff_id: sid, work_date: d, seq: 9, kind: 'paid', start_at: null, end_at: null, break_min: 0, paid_min: min, office: 'facility', symbol: '有' });
  const manual = [
    { id: 'u1', staff_id: 'sT01', use_date: '2026-12-03', days: 1 },                 /* シフトの有休もある日 */
    { id: 'u2', staff_id: 'sT01', use_date: '2026-12-10', days: 0.5 },               /* 手入力だけ */
    { id: 'u3', staff_id: 'sT02', use_date: '2026-12-11', days: 1, voided_at: '2026-12-12T00:00:00Z' }   /* 取り消した */
  ];
  const m = C.computeMonth({ ym: '2026-12', staff: K_STAFF, schedule: [paid('sT01', '2026-12-03', 480), paid('sT01', '2026-12-05', 240), paid('sT02', '2026-12-11', 480)], punches: [], days: [], leave_uses: manual, config: {}, now: Date.parse('2027-01-10T12:00:00+09:00') });
  const us = L.usesFromMonth(m, manual);
  const k = (u) => u.staff_id + '|' + u.use_date + '|' + u.days + '|' + u.src;
  t('同じ日のシフトと手入力は手入力の1件（二重に数えない）', us.filter((u) => u.use_date === '2026-12-03').length === 1 && us.find((u) => u.use_date === '2026-12-03').src === 'manual' && us.find((u) => u.use_date === '2026-12-03').alsoShift === true);
  t('一覧: シフトの半日（12/5）・手入力の半日（12/10）・取り消した手入力の日はシフトの1日（12/11）', us.map(k).join() === 'sT01|2026-12-03|1|manual,sT01|2026-12-05|0.5|shift,sT01|2026-12-10|0.5|manual,sT02|2026-12-11|1|shift', us.map(k));
  const s1 = L.summary({ hireDate: '2019-04-01', grants: [], uses: us.filter((u) => u.staff_id === 'sT01'), asOf: '2026-12-31' });
  t('残りの計算でも 1＋0.5＋0.5＝2日だけ減る', s1.balance.used === 2, s1.balance.used);
  t('月の計算の側は、シフトの有休がある日に手入力を足さない（12/3 は1日・12/10 は手入力の半日）', m.people[0].sum.paidDays === 2 && m.people[0].sum.paidMin === 480 + 240 + 240, [m.people[0].sum.paidDays, m.people[0].sum.paidMin]);
  const two = L.usesFromMonth([m, m], manual);
  t('同じ月を2回渡しても同じ日を2回数えない', two.length === us.length);
  const out = L.usesFromMonth(Object.assign({}, m, { period: { from: '2026-12-04', to: '2026-12-31' } }), []);
  t('月分の期間の外の日はシフトから数えない', !out.some((u) => u.use_date === '2026-12-03'));
}

console.log('\n— 8. 端末の時刻帯で日がずれない —');
{
  const code = `const L=require(${JSON.stringify(LV)});process.stdout.write(JSON.stringify([L.autoGrants('2025-08-31',null,'2030-12-31'),L.expiresOf('2024-02-29'),L.addDays('2026-03-08',1),L.addDays('2026-11-01',-1),L.diffDays('2026-03-01','2026-04-01')]));`;
  const outs = ['Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'UTC'].map((tz) => spawnSync(process.execPath, ['-e', code], { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' }).stdout);
  t('東京・ロサンゼルス・キリティマティ・UTC で同じ答え', outs[0] && outs.every((o) => o === outs[0]), outs.map((o) => (o || '').slice(0, 60)));
  t('夏時間の切り替わりの日も1日ずつ', JSON.parse(outs[1])[2] === '2026-03-09' && JSON.parse(outs[1])[3] === '2026-10-31' && JSON.parse(outs[1])[4] === 31);
}

console.log('\n— 9. 残りの直し（統合 0257・2026-12-24）—');
{
  const G = [{ id: 'g1', grant_date: '2025-04-01', days: 10, kind: 'opening' }, { id: 'g2', grant_date: '2026-04-01', days: 11, kind: 'opening' }];
  const uses = [{ use_date: '2026-05-01', days: 3 }, { use_date: '2026-06-01', days: 9 }];
  const A = (id, gid, gd, days, at, o) => Object.assign({ id, grant_kind: gid ? 'opening' : 'auto', grant_id: gid, grant_date: gd, days, adj_date: at, created_at: at + 'T01:00:00Z' }, o);
  const run = (adjusts, asOf, u) => L.balance(G, u || uses, asOf || '2026-07-10', { adjusts });
  const base = run([]);
  t('直しが無い時は今までと同じ（古い 0・新しい 9）', base.remain === 9 && base.lots.map((l) => l.remain).join() === '0,9' && base.adjMiss.length === 0 && base.adjShort === 0, base);
  const up = run([A('a1', 'g1', '2025-04-01', 2, '2026-07-01')]);
  t('使い切った古い付与を2日増やすと、その付与に2日残る（前の使用を付け替えない）', up.lots.map((l) => l.remain).join() === '2,9' && up.lots[0].adj === 2 && up.lots[0].days === 10, up.lots);
  const after = run([A('a1', 'g1', '2025-04-01', 2, '2026-07-01')], '2026-07-10', uses.concat([{ use_date: '2026-07-05', days: 1 }]));
  t('直した後の使用は、期限の近い付与の増えた分から減る', after.lots.map((l) => l.remain).join() === '1,9', after.lots);
  t('直した日より前の時点では当てない', run([A('a1', 'g1', '2025-04-01', 2, '2026-07-01')], '2026-06-30').remain === 9);
  t('直した当日の使用は、直しの前に引く', run([A('a1', 'g2', '2026-04-01', -4, '2026-06-01')]).lots[1].remain === 5);
  const dn = run([A('a1', 'g2', '2026-04-01', -9.5, '2026-07-01')]);
  t('残りより多く減らす直しは 0 で止め、引けなかった 0.5 日を出す', dn.remain === 0 && dn.adjShort === 0.5, dn);
  t('取り消した直し・日数の無い直しは数えない', run([A('a1', 'g2', '2026-04-01', 5, '2026-07-01', { voided_at: 'x' }), A('a2', 'g2', '2026-04-01', 0, '2026-07-01')]).remain === 9);
  const ms = run([A('a1', null, '2026-04-01', 5, '2026-07-01'), A('a2', 'g9', '2026-04-01', 5, '2026-07-01')]);
  t('当たる付与が無い直しは数えず、印を出す（自動と移行の残りを取り違えない）', ms.remain === 9 && ms.adjMiss.join() === 'a1,a2', ms);
  const s = L.summary({ hireDate: '2019-04-01', profile: {}, grants: [], uses: [], adjusts: [A('a1', null, '2026-10-01', -11, '2026-10-05')], asOf: '2026-11-20' });
  t('自動の付与の残りも直せる・付与した日数と年5日の取得義務は変わらない', s.balance.lots.find((l) => l.grant_date === '2026-10-01').remain === s.balance.lots.find((l) => l.grant_date === '2026-10-01').days - 11 && s.obligation.state === 'yellow' && s.obligation.grant_date === '2026-10-01', s);
  const f = L.balance([{ id: 'g', grant_date: '2026-04-01', days: 8.4, kind: 'opening' }], [{ use_date: '2026-05-01', days: 0.5 }], '2026-07-01');
  t('0.1日きざみの残りを半日に丸めない（8.4 − 0.5 ＝ 7.9）', f.remain === 7.9 && f.lots[0].days === 8.4, f);
  /* 反証レビュー 2026-12-24: 直した後に記録された、直した日以前の使用は、直した後の残りから引く（base_uses＝直した時に数えていた使用） */
  const one = [{ id: 'g', grant_date: '2026-04-01', days: 2, kind: 'opening' }], u0 = [{ use_date: '2026-05-01', days: 1 }, { use_date: '2026-06-01', days: 1 }], T = '2026-07-01';
  const B = (id, days, us, o) => Object.assign({ id, grant_kind: 'opening', grant_id: 'g', grant_date: '2026-04-01', days, adj_date: T, created_at: T + 'T0' + id.slice(1) + ':00:00Z', base_uses: L.baseUses(us, '2026-04-01', T) }, o);
  const u1 = u0.concat([{ use_date: T, days: 1 }]), late = L.balance(one, u1, T, { adjusts: [B('b1', 2, u0)] });
  t('0日から2日へ直した後に、今日の有休を1日足すと残り1日（付与の無い使用にしない）', late.remain === 1 && late.over === 0 && late.used === 3, late);
  t('直した時にもう数えていた今日の有休は、二重に引かない', L.balance(one, u1, T, { adjusts: [B('b1', 2, u1)] }).remain === 2);
  const cut = L.balance([{ id: 'g', grant_date: '2026-04-01', days: 3, kind: 'opening' }], u1, T, { adjusts: [B('b1', -0.5, u0)] });
  t('1日から0.5日へ直した後に1日足すと、残り0・付与の無い使用0.5日（引けない直しとは言わない）', cut.remain === 0 && cut.over === 0.5 && cut.adjShort === 0, cut);
  const twice = L.balance(one, u0.concat([{ use_date: '2026-05-01', days: 0.5 }, { use_date: '2026-06-20', days: 1 }]), T, { adjusts: [B('b1', 2, u0), B('b2', 3, u0.concat([{ use_date: '2026-05-01', days: 0.5 }]))] });
  t('同じ日に2回直し、その間と後に使用を足した時も、記録した順に引く（2 − 0.5 ＋ 3 − 1 ＝ 3.5）', twice.remain === 3.5 && twice.over === 0, twice);
  const two = [{ id: 'g', grant_date: '2025-04-01', days: 10, kind: 'opening' }, { id: 'h', grant_date: '2026-04-01', days: 10, kind: 'opening' }], v0 = [{ use_date: '2025-06-10', days: 6 }, { use_date: '2026-06-10', days: 3 }];
  const sw = L.balance(two, v0.concat([{ use_date: '2026-03-15', days: 1 }]), T, { adjusts: [{ id: 'c', grant_kind: 'opening', grant_id: 'g', grant_date: '2025-04-01', days: -1, adj_date: T, base_uses: L.baseUses(v0, '2025-04-01', T) }] });
  t('古い付与を0日へ直した後に、新しい付与より前の使用を足したら、後の使用を新しい付与へ回して引く（残り 9・付与の無い使用 0）', sw.remain === 9 && sw.over === 0 && sw.lots.map((l) => l.remain).join() === '0,9' && !('log' in sw.lots[0]), sw);
  /* 乱数: 使用を足す・残りを直すを記録した順に行い、直した直後は入れた残りどおり・足した使用の分だけ減ることを確かめる */
  let seed = 7, bad = null; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let k = 0; k < 1500 && !bad; k++) {
    const gs = [{ id: 'g', grant_date: '2025-08-01', days: 10, kind: 'opening' }, { id: 'h', grant_date: '2026-04-01', days: 11, kind: 'opening' }], us = [], ad = [], dm = [360, 420, 480][rnd(3)];
    let day = 1;
    for (let j = 0; j < 9 && !bad; j++) {
      day = Math.min(28, day + rnd(5)); const now = '2026-07-' + String(day).padStart(2, '0'), b0 = L.balance(gs, us, now, { adjusts: ad });
      if (rnd(3)) {
        const n = [0.5, 1, 60 / dm, 120 / dm][rnd(4)]; us.push({ use_date: '2026-0' + (4 + rnd(3)) + '-1' + rnd(10), days: n });
        const b1 = L.balance(gs, us, now, { adjusts: ad }), want = Math.max(0, b0.remain - n);
        if (Math.abs(b1.remain - want) > 2e-3) bad = { k, j, us, ad, b0: b0.remain, b1: b1.remain, want };
      } else {
        const l = b0.lots[rnd(2)], to = rnd(13) + rnd(6) * 60 / dm, dx = L.fine(to - l.remain); if (!dx) continue;
        ad.push({ id: 'a' + j, grant_kind: 'opening', grant_id: l.id, grant_date: l.grant_date, days: dx, adj_date: now, created_at: '2026-07-01T00:00:0' + j + 'Z', base_uses: L.baseUses(us, l.grant_date, now) });
        const b1 = L.balance(gs, us, now, { adjusts: ad }), m = b1.lots.find((x) => x.id === l.id);
        if (Math.abs(m.remain - to) > 2e-3 || Math.abs(b1.remain - (b0.remain + dx)) > 2e-3) bad = { k, j, us, ad, to, got: m.remain };
      }
    }
  }
  t('乱数 1500 組: 直した直後は入れた残りどおり・後から足した使用の分だけ減る', !bad, bad);
  t('直した後の残り → 増減（日と時間・人ごとの1日の時間）', L.adjustDays(9, 7, 3, 360) === -1.5 && L.adjustDays(0, 0, 1, 420) === 0.142857 && L.adjustDays(8.4, '10', '', 480) === 1.6);
  t('差が無い・負の数・1日以上の時間・文字は null', [L.adjustDays(9, 9, 0, 480), L.adjustDays(9, -1, 0, 480), L.adjustDays(9, 1, 8, 480), L.adjustDays(9, 'x', 0, 480), L.adjustDays(9, 1, 1, 0)].every((v) => v === null));
  t('残りを日と時間の欄に分け、そのまま送ると差が無い', JSON.stringify([L.splitDays(9, 480), L.splitDays(8.4, 480), L.splitDays(9.875, 480), L.splitDays(0.142857, 420)]) === '[{"days":9,"hours":0},{"days":8.4,"hours":0},{"days":9,"hours":7},{"days":0,"hours":1}]' &&
    [[9.875, 480], [8.275, 480], [0.142857, 420], [3.333333, 360], [1.619048, 420]].every(([v, m]) => { const p = L.splitDays(v, m); return L.adjustDays(v, p.days, p.hours, m) === null; }));
}

/* 使用を数え始める日（2026-12-24・24か月より古い有休が欠けて残りが増えないように、画面がここまで月分を読む） */
{
  const gr = (d, kind, v) => ({ grant_date: d, days: 10, kind, voided_at: v || null });
  t('数え始める日: 移行日があればその日（入職日・付与日より先に決める）', L.countFrom('2019-04-01', { opening_date: '2026-12-16' }, [gr('2026-04-01', 'opening')]) === '2026-12-16');
  t('数え始める日: 移行日が空でも移行の残りがあれば、残りの計算と同じ「みなした移行日」', L.countFrom('2019-04-01', {}, [gr('2026-04-01', 'opening')]) === '2026-04-02' && L.summary({ hireDate: '2019-04-01', profile: {}, grants: [gr('2026-04-01', 'opening')], asOf: '2026-09-01' }).opening === '2026-04-02');
  t('数え始める日: 無ければ入職日（設定の上書きが先）と手入力の付与日の早い方・取り消した付与は見ない', L.countFrom('2019-04-01', { hire_date: '2020-05-01' }, [gr('2021-04-01', 'manual')]) === '2020-05-01' && L.countFrom('2021-05-01', null, [gr('2021-04-01', 'manual'), gr('2018-04-01', 'manual', 'x')]) === '2021-04-01' && L.countFrom(null, null, [gr('2021-04-01', 'manual')]) === '2021-04-01');
  t('数え始める日: 入職日も付与も分からなければ null', L.countFrom(null, null, []) === null && L.countFrom('', {}, null) === null);
}

console.log(`\n${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
