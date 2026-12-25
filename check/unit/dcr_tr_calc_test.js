/* デイ利用表「送迎表」の純関数（dcr-tr-calc.js・2026-12-08 本人指示）。架空のデータだけを使う。
   守りたいこと:
     A 施設情報の daycareTransport: { use: false } の時だけ送迎なし。書いていない・崩れている時は送迎あり
     B その日の乗る方: 承認した当日の変更（休み・時間の変更・追加）を当てた時刻。迎え＝来る時刻・送り＝帰る時刻
       非表示・入居前・退去・入院中・休み・送迎の無い方（施設の入居者の既定）・同じ id が2人の方は乗らない
       予約の計画へ切り替わった日は、その計画の曜日の型で数える
     C 並びの合わせ方: 保存の並びを元に、乗らない方を外し、増えた方は「まだ便に入れていない方」へ（黙って便へ入れない）。
       保存が無ければ同じ曜日の前の並び（seed）、それも無ければ時刻ごとに1便
     D 並べ替え: 上下・便を移す・便を足す・空の便だけ消す。元の形は書き換えない。上限を超えない
     E 保存の形: 便10・1便20人・同じ方は1回だけ。氏名・住所を持たない
     F 印刷の形: 住所は印刷の時に渡した分だけ。読めなかった時は「住所を読めませんでした」・車と運転手が無ければ「未定」
     G 設定（車・運転手）と1人の設定の入力の確かめ・断りの文は職員の言葉 */
'use strict';
const path = require('path');
const DC = require(path.join(__dirname, '..', '..', 'dcr-day-calc.js'));
const PC = require(path.join(__dirname, '..', '..', 'care-plan-calc.js'));
const C = require(path.join(__dirname, '..', '..', 'dcr-tr-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const O = { dayCalc: DC, planCalc: PC };

// A
t('A1 書いていない・崩れている時は送迎あり', C.enabledOf(undefined) && C.enabledOf(null) && C.enabledOf({}) && C.enabledOf({ use: 'false' }) && C.enabledOf({ use: false, x: 1 }) && C.enabledOf([]));
t('A2 { use: false } の時だけ送迎なし・{ use: true } はあり', C.enabledOf({ use: false }) === false && C.enabledOf({ use: true }) === true);

// B（2026-12-07＝月＝dow 0）
const DAY = '2026-12-07';
const dc = (dow, s, e) => ({ id: 'e' + dow + s, serviceType: 'daycare', dayOfWeek: dow, startTime: s, endTime: e });
const R = [
  { id: 'x1', name: '見本 一郎', kana: 'あ', external: true, events: [dc(0, '9:30', '16:00')] },
  { id: 'x2', name: '見本 二郎', kana: 'い', external: true, events: [dc(0, '9:00', '15:30')], dcrDay: [{ d: DAY, k: 'time', s: '10:15', e: '15:00', rq: 'q' }] },
  { id: 'x3', name: '見本 三郎', kana: 'う', external: true, events: [dc(0, '9:30', '16:00')], dcrDay: [{ d: DAY, k: 'absent', rq: 'q' }] },
  { id: 'x4', name: '見本 四郎', kana: 'え', external: true, events: [dc(1, '9:30', '16:00')], dcrDay: [{ d: DAY, k: 'extra', s: '10:00', e: '15:30', rq: 'q' }] },
  { id: 'i1', name: '見本 五郎', kana: 'お', events: [dc(0, '9:30', '16:00')] },                                  // 施設の入居者（既定は送迎なし）
  { id: 'i2', name: '見本 六郎', kana: 'か', events: [dc(0, '9:30', '16:00')] },                                  // 施設の入居者だが送迎ありに設定
  { id: 'x5', name: '見本 七郎', kana: 'き', external: true, dcrHidden: true, events: [dc(0, '9:30', '16:00')] },
  { id: 'x6', name: '見本 八郎', kana: 'く', external: true, events: [dc(0, '9:30', '16:00')] },                  // 入院中
  { id: 'x7', name: '見本 九郎', kana: 'け', external: true, movedOut: true, events: [dc(0, '9:30', '16:00')] },
  { id: 'x8', name: '見本 十郎', kana: 'こ', external: true, preAdmitted: true, events: [dc(0, '9:30', '16:00')] },
  { id: 'dd', name: '見本 十一', kana: 'さ', external: true, events: [dc(0, '9:30', '16:00')] },
  { id: 'dd', name: '見本 十二', kana: 'し', external: true, events: [dc(0, '9:30', '16:00')] },
  { id: 'x9', name: '見本 十三', kana: 'す', external: true, events: [dc(0, '9:30', '16:00')] },                  // 迎えだけ
  { id: 'np', name: '見本 十四', kana: 'せ', external: true, events: [dc(0, '9:30', '16:00')],
    nextPlans: [{ id: 'p1', from: '2026-12-05', events: [dc(0, '13:00', '17:00')] }] },
  { id: 'nr', name: '見本 十六', kana: 'た', external: true, events: [dc(0, '9:30', '16:00')],                  // 承認の後に予約を作った方（承認した休みは残す）
    nextPlans: [{ id: 'p3', from: '2026-12-05', events: [dc(0, '13:00', '17:00')] }], dcrDay: [{ d: DAY, k: 'absent', rq: 'q' }] },
  { id: 'nt', name: '見本 十七', kana: 'ち', external: true, events: [dc(0, '9:30', '16:00')],                  // 承認の後に予約を作った方（承認した時間の変更は残す）
    nextPlans: [{ id: 'p4', from: '2026-12-05', events: [dc(0, '13:00', '17:00')] }], dcrDay: [{ d: DAY, k: 'time', s: '11:00', e: '14:00', rq: 'q' }] },
  { id: 'nq', name: '見本 十五', kana: 'そ', external: true, events: [dc(0, '9:30', '16:00')],
    nextPlans: [{ id: 'p2', from: '2026-12-05', events: [dc(2, '13:00', '17:00')] }] }                           // 切り替わった計画ではこの曜日に来ない
];
const people = { i2: { pick: true, drop: true, hasAddr: true }, x1: { pick: true, drop: true, hasAddr: true }, x9: { pick: true, drop: false } };
const rd = C.riders(R, DAY, Object.assign({ people, hosp: { x6: true } }, O));
const ids = (l) => l.map((r) => r.id).sort().join(',');
t('B1 迎え: 外部の方・送迎ありにした入居者・時間の変更・追加・切り替わった計画の方', ids(rd.pick) === ['i2', 'np', 'nt', 'x1', 'x2', 'x4', 'x9'].sort().join(','), ids(rd.pick));
t('B2 送り: 迎えだけの方は入らない', ids(rd.drop) === ['i2', 'np', 'nt', 'x1', 'x2', 'x4'].sort().join(','), ids(rd.drop));
const P = (l, id) => l.find((r) => r.id === id);
t('B3 時刻: 迎え＝来る時刻・送り＝帰る時刻（当日の変更を当てる）', P(rd.pick, 'x2').t === '10:15' && P(rd.drop, 'x2').t === '15:00' && P(rd.pick, 'x1').t === '09:30' && P(rd.drop, 'x4').t === '15:30');
t('B4 当日の変更の印（時間の変更・追加）', P(rd.pick, 'x2').chg === 'time' && P(rd.pick, 'x4').chg === 'extra' && P(rd.pick, 'x1').chg === '');
t('B5 休み・非表示・入居前・退去は乗らない', !P(rd.pick, 'x3') && !P(rd.pick, 'x5') && !P(rd.pick, 'x7') && !P(rd.pick, 'x8'));
t('B6 入院中は数だけ・同じ id が2人の方は出さず数える', rd.hosp === 1 && !P(rd.pick, 'x6') && rd.dup === 1 && !P(rd.pick, 'dd'));
t('B7 施設の入居者は設定が無ければ乗らない（数える）', !P(rd.pick, 'i1') && rd.noRide === 1);
t('B7b 乗らない方の一覧（［送迎の設定］の入口）は番号と名前だけ', rd.noRideList.length === 1 && rd.noRideList[0].id === 'i1' && Object.keys(rd.noRideList[0]).sort().join(',') === 'id,kana,name');
t('B8 予約の計画へ切り替わった日はその計画の時刻', P(rd.pick, 'np').t === '13:00' && P(rd.drop, 'np').t === '17:00');
t('B8b 切り替わった日も承認した当日の変更は当てる（休みは乗らない・時間の変更はその時刻・当日の変更のタブと同じ）', !P(rd.pick, 'nr') && P(rd.pick, 'nt').t === '11:00' && P(rd.drop, 'nt').t === '14:00' && P(rd.pick, 'nt').chg === 'time');
t('B9 切り替わった計画でこの曜日に来ない方は乗らない', !P(rd.pick, 'nq'));
t('B10 住所の有無は印だけ（hasAddr）', P(rd.pick, 'x1').hasAddr === true && P(rd.pick, 'x2').hasAddr === false && !('addr' in P(rd.pick, 'x1')));
t('B11 崩れた入力で例外を出さない', C.riders(null, DAY, O).pick.length === 0 && C.riders([null, 3, 'a', { id: '' }], DAY, O).pick.length === 0);
t('B12 元の週間計画を書き換えない', R.find((r) => r.id === 'np').events[0].startTime === '9:30' && Array.isArray(R.find((r) => r.id === 'nr').dcrDay) && R.find((r) => r.id === 'nr').dcrDay.length === 1);

// C 並びの合わせ方
const L = [{ id: 'a', name: 'A', kana: 'あ', t: '09:00' }, { id: 'b', name: 'B', kana: 'い', t: '09:30' }, { id: 'c', name: 'C', kana: 'う', t: '09:00' }, { id: 'd', name: 'D', kana: 'え', t: '10:00' }];
const m0 = C.merge(null, null, L);
t('C1 保存も前の並びも無い日は時刻ごとに1便（早い順・同じ時刻はふりがな順）', m0.from === 'auto' && JSON.stringify(m0.trips.map((x) => x.ids)) === '[["a","c"],["b"],["d"]]' && m0.unplaced.length === 0, m0);
const saved = [{ car: 'car-1', driver: '運転 太郎', ids: ['d', 'zz', 'a'] }, { car: '', driver: '', ids: ['b'] }];
const m1 = C.merge(saved, null, L);
t('C2 保存の並びのまま・乗らない方（zz）は外す', m1.from === 'saved' && JSON.stringify(m1.trips[0].ids) === '["d","a"]' && m1.trips[0].car === 'car-1' && m1.trips[0].driver === '運転 太郎' && m1.dropped === 1, m1);
t('C3 増えた方（c）は便へ入れず「まだ便に入れていない方」', JSON.stringify(m1.unplaced) === '["c"]');
const m2 = C.merge(null, saved, L);
t('C4 保存の無い日は同じ曜日の前の並び（seed）を元にする', m2.from === 'seed' && JSON.stringify(m2.trips[0].ids) === '["d","a"]' && JSON.stringify(m2.unplaced) === '["c"]');
const m3 = C.merge(null, [{ car: '', driver: '', ids: ['zz'] }, { car: '', driver: '', ids: ['b'] }], L);
t('C5 前の並びで空になった便は落とす', m3.trips.length === 1 && m3.trips[0].ids[0] === 'b');
t('C6 崩れた保存（同じ方が2回）は使わず前の並びへ', C.merge([{ ids: ['a', 'a'] }], saved, L).from === 'seed' && C.merge('x', 'y', L).from === 'auto');
const m4 = C.merge([], null, L);
t('C7 空の保存（全部外した）は保存として扱い、全員「まだ便に入れていない方」', m4.from === 'saved' && m4.trips.length === 0 && m4.unplaced.length === 4);

// D 並べ替え
const s0 = { trips: [{ car: '', driver: '', ids: ['a', 'b', 'c'] }, { car: '', driver: '', ids: [] }], unplaced: ['d'] };
const s1 = C.step(s0, 'b', -1);
t('D1 1つ上へ・元は書き換えない', JSON.stringify(s1.trips[0].ids) === '["b","a","c"]' && JSON.stringify(s0.trips[0].ids) === '["a","b","c"]');
t('D2 端では動かない（同じものを返す）', C.step(s0, 'a', -1) === s0 && C.step(s0, 'c', 1) === s0 && C.step(s0, 'd', 1) === s0);
const s2 = C.move(s0, 'd', 1);
t('D3 まだ便に入れていない方を便へ移す', JSON.stringify(s2.trips[1].ids) === '["d"]' && s2.unplaced.length === 0);
const s3 = C.move(s0, 'a', -1);
t('D4 便から外す', JSON.stringify(s3.unplaced) === '["d","a"]' && s3.trips[0].ids.indexOf('a') < 0);
t('D5 空の便だけ消せる', C.removeTrip(s0, 0) === null && C.removeTrip(s0, 1).trips.length === 1);
let big = { trips: [], unplaced: [] }; for (let i = 0; i < C.MAX_TRIPS; i++) big = C.addTrip(big);
t('D6 便は10まで', big.trips.length === 10 && C.addTrip(big) === null);
const full = { trips: [{ car: '', driver: '', ids: Array.from({ length: 20 }, (_, i) => 'p' + i) }], unplaced: ['q'] };
t('D7 1便20人を超えて移せない', C.move(full, 'q', 0) === null);
t('D8 車・運転手を決める', C.setTrip(s0, 0, 'car', 'car-2').trips[0].car === 'car-2' && C.setTrip(s0, 0, 'driver', '運転 花子').trips[0].driver === '運転 花子' && C.setTrip(s0, 0, 'ids', 'x') === s0);

// E 保存の形
const b1 = C.buildPlan(s1);
t('E1 保存の形は car・driver・ids だけ（氏名・住所を持たない）', b1.ok && JSON.stringify(Object.keys(b1.trips[0]).sort()) === '["car","driver","ids"]');
t('E2 同じ方が2回・上限超えは送らない', !C.buildPlan({ trips: [{ ids: ['a'] }, { ids: ['a'] }] }).ok && !C.buildPlan({ trips: full.trips.concat([]).map((x) => ({ ids: x.ids.concat(['z']) })) }).ok);
t('E3 変わったかを見る', C.sameTrips(s0.trips, C.step(C.step(s0, 'b', -1), 'b', 1).trips) && !C.sameTrips(s0.trips, s1.trips));

// F 印刷の形
const byLeg = { pick: { a: { name: 'A', t: '09:00', chg: '' }, b: { name: 'B', t: '09:30', chg: 'time' }, c: { name: 'C', t: '09:00', chg: '' }, d: { name: 'D', t: '10:00', chg: '' } } };
const pm = C.printModel({ pick: { trips: [{ car: 'car-1', driver: '', ids: ['a', 'b'] }, { car: '', driver: '', ids: [] }], unplaced: ['c'] } }, byLeg,
  [{ id: 'car-1', name: '1号車' }], { a: { addr: '架空県見本市1-2-3', place: '玄関前' } }, true);
t('F1 便の車・運転手（無ければ未定）・時刻の幅・順番', pm.length === 1 && pm[0].label === '迎え' && pm[0].trips.length === 1 && pm[0].trips[0].car === '1号車' && pm[0].trips[0].driver === '未定' && pm[0].trips[0].times === '09:00〜09:30' && pm[0].trips[0].rows[1].n === 2);
t('F2 住所は渡した分だけ・無い方は「住所なし」', pm[0].trips[0].rows[0].addr === '架空県見本市1-2-3' && pm[0].trips[0].rows[0].place === '玄関前' && pm[0].trips[0].rows[1].addr === '（住所なし）');
t('F3 まだ便に入れていない方も紙に出す', pm[0].unplaced.length === 1 && pm[0].unplaced[0].name === 'C');
const pm2 = C.printModel({ pick: { trips: [{ car: '', driver: '', ids: ['a'] }], unplaced: [] } }, byLeg, [], { a: { addr: '架空' } }, false);
t('F4 住所を読めなかった時は「住所を読めませんでした」（中身を出さない）', pm2[0].trips[0].rows[0].addr === '（住所を読めませんでした）');

// G 設定・入力の確かめ
const bs = C.buildSettings([{ id: 'car-1', name: ' 1号車 ' }, { id: 'car-2', name: 'ワゴン' }], ['運転 太郎', '運転 花子']);
t('G1 車・運転手の一覧（前後の空白を除く）', bs.ok && bs.p.cars[0].name === '1号車' && bs.p.drivers.length === 2);
t('G2 同じ名前・長すぎる名前・< > は断る', !C.buildSettings([{ id: 'a', name: 'X' }, { id: 'b', name: 'X' }], []).ok && !C.buildSettings([], ['あいうえおかきくけこさしす']).ok && !C.buildSettings([{ id: 'a', name: '<b>' }], []).ok);
t('G3 共通 DB の設定の崩れた所を捨てる', JSON.stringify(C.normSettings({ cars: [{ id: 'c1', name: '1号車' }, { id: 'C!', name: 'x' }, null], drivers: ['A', 'A', 5, ''], rev: 3 })) === JSON.stringify({ cars: [{ id: 'c1', name: '1号車' }], drivers: ['A'], rev: 3 }));
t('G4 住所80字・メモ30字まで・< > を断る', C.checkPerson({ addr: 'あ'.repeat(80) }).ok && !C.checkPerson({ addr: 'あ'.repeat(81) }).ok && !C.checkPerson({ place: 'い'.repeat(31) }).ok && !C.checkPerson({ addr: '<x>' }).ok);
t('G5 送迎の既定: 外部の方はあり・入居者はなし・設定があればそれ', C.rideOf({ external: true }).pick && !C.rideOf({}).pick && C.rideOf({}, { pick: true, drop: false }).pick && !C.rideOf({ external: true }, { pick: false, drop: false }).drop);
const words = ['conflict', 'baddate', 'badinput', 'toomany', 'badname', 'badaddr', 'other'].map(C.errText);
t('G6 断りの文は日本語（英字・コードを出さない）', words.every((w) => !/[A-Za-z]/.test(w) && w.length > 5), words);

console.log((fail ? '✗' : '✓') + ' dcr_tr_calc: ' + pass + ' 合格 / ' + fail + ' 不合格');
process.exit(fail ? 1 : 0);
