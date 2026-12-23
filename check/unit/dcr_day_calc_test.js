/* デイ利用表「当日の変更」の純関数（dcr-day-calc.js・2026-12-07 本人指示）。
   守りたいこと:
     A 日付: 日本時間の今日・曜日（0=月〜6=日）・選べる日は今日〜14日先・存在しない日を断る
     B その日の通所: 承認した変更（dcrDay）だけを当てる。休み＝来ない・時間の変更＝時刻だけ変える（入浴は曜日の予定のまま）・追加＝予定の無い方が来る
       崩れた変更・予定の無い曜日の休み・予定のある曜日の追加は当てない（共通 DB と同じ）。退去・入居前の方は出さない
     C 選べる方: 休み・時間の変更＝その曜日に予定のある方／追加＝無い方。id の無い方・同じ id が2人いる方は出さない（氏名で探さない）
     D 申し出の形: 共通 DB（統合 0180）の口が受ける鍵だけ（k・d・id・kind・s・e・b・note）。誰が・いつ・氏名は送らない
     E 断りの文は職員に分かる言葉（コード・英語を出さない）
     F 昼食薬の服薬の記録に当たる種類は無い（2026-12-06 の決定）
     G 同じ曜日の2件は後勝ち・予約の計画へ切り替わる日は申し出ない・置き換わった承認の印（検品の指摘 2026-12-07） */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'dcr-day-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

// A 日付
t('A1 日本時間の今日（UTC 15:00 は翌日）', C.todayJst(Date.UTC(2026, 11, 7, 15, 0)) === '2026-12-08' && C.todayJst(Date.UTC(2026, 11, 7, 14, 59)) === '2026-12-07');
t('A2 曜日は 0=月〜6=日（2026-12-07 は月・12-13 は日）', C.dowOf('2026-12-07') === 0 && C.dowOf('2026-12-13') === 6 && C.dowOf('2026-12-12') === 5);
t('A3 月・年をまたいで足す', C.addDays('2026-12-31', 1) === '2027-01-01' && C.addDays('2028-02-28', 1) === '2028-02-29');
t('A4 選べる日は今日〜14日先（15個）', C.dateChoices('2026-12-07').length === 15 && C.dateChoices('2026-12-07')[14] === '2026-12-21');
t('A5 存在しない日・形の違う日は日付でない', !C.isDate('2026-02-30') && !C.isDate('2026-1-01') && !C.isDate(null) && C.isDate('2028-02-29'));
t('A6 日付の見出し（今日・明日）', C.dateLabel('2026-12-07', '2026-12-07') === '12/7（月） 今日' && C.dateLabel('2026-12-08', '2026-12-07') === '12/8（火） 明日');
t('A7 時刻をそろえる', C.normTime('9:30') === '09:30' && C.normTime('24:00') === null && C.normTime('9:3') === null && C.normTime(' 10:05 ') === '10:05');

// B その日の通所（2026-12-07＝月＝dow 0）
const DAY = '2026-12-07';
const dc = (dow, s, e, b) => ({ id: 'e' + dow + s, serviceType: 'daycare', dayOfWeek: dow, startTime: s, endTime: e, bathing: !!b });
const R = [
  { id: 'r1', name: '見本 一郎', kana: 'あ', events: [dc(0, '9:30', '16:00', true)] },
  { id: 'r2', name: '見本 二郎', kana: 'い', events: [dc(0, '9:30', '16:00')], dcrDay: [{ d: DAY, k: 'absent', rq: 'q2' }] },
  { id: 'r3', name: '見本 三郎', kana: 'う', events: [dc(0, '9:30', '16:00', true)], dcrDay: [{ d: DAY, k: 'time', s: '10:15', e: '15:00', rq: 'q3' }] },
  { id: 'r4', name: '見本 四郎', kana: 'え', events: [dc(1, '9:30', '16:00')], dcrDay: [{ d: DAY, k: 'extra', s: '10:00', e: '15:30', b: true, rq: 'q4' }] },
  { id: 'r5', name: '見本 五郎', kana: 'お', events: [{ serviceType: 'visit', dayOfWeek: 0, startTime: '10:00', endTime: '10:30' }] },
  { id: 'r6', name: '見本 六郎', kana: 'か', events: [dc(1, '9:30', '16:00')], dcrDay: [{ d: DAY, k: 'absent' }] },           // 予定の無い曜日の休み（当てない・出さない）
  { id: 'r7', name: '見本 七郎', kana: 'き', events: [dc(0, '9:30', '16:00')], dcrDay: [{ d: DAY, k: 'extra', s: '10:00', e: '11:00' }] },   // 予定のある曜日の追加（当てない）
  { id: 'r8', name: '見本 八郎', kana: 'く', events: [dc(0, '9:30', '16:00')], dcrDay: [{ d: DAY, k: 'time', s: '15:00', e: '10:00' }, { d: '2026-12-08', k: 'absent' }] },   // 崩れた時刻・ほかの日
  { id: 'r9', name: '見本 九郎', kana: 'け', movedOut: true, events: [dc(0, '9:30', '16:00')] },
  { id: 'r10', name: '見本 十郎', kana: 'こ', preAdmitted: true, events: [dc(0, '9:30', '16:00')] },
  { id: 'r11', name: '見本 十一', kana: 'さ', events: [dc(0, '9:30', '16:00')], dcrDay: 'こわれた' }
];
const v = C.dayView(R, DAY);
const by = id => v.filter(x => x.id === id)[0];
t('B1 予定どおりの方はそのまま（入浴も）', by('r1') && !by('r1').chg && by('r1').eff.s === '09:30' && by('r1').eff.b === true);
t('B2 休みの方は来ない（eff null）', by('r2') && by('r2').chg.k === 'absent' && by('r2').eff === null);
t('B3 時間の変更は時刻だけ変え、入浴は曜日の予定のまま', by('r3') && by('r3').eff.s === '10:15' && by('r3').eff.e === '15:00' && by('r3').eff.b === true);
t('B4 追加の方は予定が無くても来る（入浴も）', by('r4') && by('r4').base === null && by('r4').eff.s === '10:00' && by('r4').eff.b === true);
t('B5 通所の予定も変更も無い方は出さない', !by('r5'));
t('B6 予定の無い曜日の休みは当てない（出さない）', !by('r6'));
t('B7 予定のある曜日の追加は当てない（予定どおり）', by('r7') && !by('r7').chg && by('r7').eff.s === '09:30');
t('B8 崩れた時刻の変更・ほかの日の変更は当てない', by('r8') && !by('r8').chg);
t('B9 退去・入居前の方は出さない', !by('r9') && !by('r10'));
t('B10 dcrDay が崩れていても予定どおり', by('r11') && !by('r11').chg);
t('B11 並びはふりがなの順', v.map(x => x.id).join() === 'r1,r2,r3,r4,r7,r8,r11');
t('B12 中身を書き換えない（読むだけ）', JSON.stringify(R[1].dcrDay) === JSON.stringify([{ d: DAY, k: 'absent', rq: 'q2' }]) && !('lunchMed' in R[0]));

// C 選べる方
const RC = R.concat([{ id: 'dup', name: '見本 同', events: [] }, { id: 'dup', name: '見本 同二', events: [] }, { name: '番号なし', events: [] }]);
const ca = C.candidates(RC, DAY, 'absent').map(x => x.id);
const ce = C.candidates(RC, DAY, 'extra').map(x => x.id);
t('C1 休み・時間の変更はその曜日に予定のある方だけ', ca.join() === 'r1,r2,r3,r7,r8,r11', ca);
t('C2 追加は予定の無い方だけ（退去・入居前・id 無し・同じ id の2人は出さない）', ce.join() === 'r4,r5,r6', ce);
t('C3 時間の変更の候補は曜日の予定の時刻を持つ', C.candidates(RC, DAY, 'time')[0].base.s === '09:30');

// D 申し出の形
const T = '2026-12-07';
const ok1 = C.buildRequest({ k: 'dd-0a1b', d: T, id: 'r1', kind: 'absent', s: '10:00', e: '11:00', b: true, note: '  体調不良 ' }, T);
t('D1 休みは時刻・入浴を送らない・理由は前後の空白を除く', ok1.ok && JSON.stringify(ok1.p) === JSON.stringify({ k: 'dd-0a1b', d: T, id: 'r1', kind: 'absent', note: '体調不良' }), ok1);
const ok2 = C.buildRequest({ k: 'dd-1', d: '2026-12-08', id: 'r4', kind: 'extra', s: '9:00', e: '15:00', b: true }, T);
t('D2 追加は時刻（そろえる）と入浴を送る', ok2.ok && ok2.p.s === '09:00' && ok2.p.b === true && !('note' in ok2.p), ok2);
const ok3 = C.buildRequest({ k: 'dd-2', d: T, id: 'r3', kind: 'time', s: '10:15', e: '15:00', b: true }, T);
t('D3 時間の変更は入浴を送らない', ok3.ok && !('b' in ok3.p) && ok3.p.e === '15:00', ok3);
t('D4 送る鍵は共通 DB が受ける物だけ（誰が・氏名・いつを送らない）',
  [ok1, ok2, ok3].every(r => Object.keys(r.p).every(k => ['k', 'd', 'id', 'kind', 's', 'e', 'b', 'note'].indexOf(k) >= 0)));
t('D5 過ぎた日・15日先は断る', !C.buildRequest({ k: 'dd-3', d: '2026-12-06', id: 'r1', kind: 'absent' }, T).ok && !C.buildRequest({ k: 'dd-3', d: '2026-12-22', id: 'r1', kind: 'absent' }, T).ok);
t('D6 終わり≦始めは断る', /後に/.test(C.buildRequest({ k: 'dd-4', d: T, id: 'r1', kind: 'time', s: '15:00', e: '10:00' }, T).msg));
t('D7 時刻が無いと断る', !C.buildRequest({ k: 'dd-5', d: T, id: 'r1', kind: 'extra', s: '', e: '15:00' }, T).ok);
t('D8 理由は40字まで・< > { } は不可', !C.buildRequest({ k: 'dd-6', d: T, id: 'r1', kind: 'absent', note: 'あ'.repeat(41) }, T).ok
  && !C.buildRequest({ k: 'dd-6', d: T, id: 'r1', kind: 'absent', note: '<b>' }, T).ok && C.buildRequest({ k: 'dd-6', d: T, id: 'r1', kind: 'absent', note: 'あ'.repeat(40) }, T).ok);
t('D9 利用者・種類・印が無いと断る', !C.buildRequest({ k: 'dd-7', d: T, id: '', kind: 'absent' }, T).ok
  && !C.buildRequest({ k: 'dd-7', d: T, id: 'r1', kind: 'lunch' }, T).ok && !C.buildRequest({ k: 'DD 7', d: T, id: 'r1', kind: 'absent' }, T).ok);

// 一覧の行・文
const row = C.normRow({ id: 'q1', d: T, res: 'r1', kind: 'extra', s: '10:00', e: '15:30', b: true, note: null, status: 'approved',
  req_who: 'field1', req_at: '2026-12-07T00:05:00Z', dec_who: 'office1', dec_at: '2026-12-07T01:10:00Z', mine: true, reflected: false });
t('D10 一覧の行をそろえる（時刻は日本時間）', row && row.reqAt === '12/7 09:05' && row.decAt === '12/7 10:10' && row.reflected === false && row.mine === true, row);
t('D11 崩れた行は捨てる', C.normRow({ id: 'q', d: 'x', kind: 'absent', status: 'pending' }) === null && C.normRow({ id: 'q', d: T, kind: 'absent', status: 'done' }) === null && C.normRow(null) === null);
t('D12 変更の文', C.changeText('absent') === '休み' && C.changeText('extra', '10:00', '15:30', true) === '追加の利用 10:00〜15:30（入浴）' && C.changeText('time', '10:15', '15:00') === '送迎の時間の変更 10:15〜15:00');

// E 断りの文
const codes = ['dup', 'baddate', 'badtime', 'badnote', 'missing', 'noplan', 'already', 'notlive', 'decided', 'past', 'superseded', 'notfound', 'nodata', 'badinput', undefined, 'zzz'];
t('E1 断りの文はどれも日本語で、英字のコードを出さない', codes.every(c => { const m = C.errText(c); return typeof m === 'string' && m.length > 5 && !/[A-Za-z]{3,}/.test(m); }));

// G 検品の指摘（2026-12-07）: 本体と同じ数え方・予約の切り替え・置き換わった承認
t('G1 同じ曜日に通所が2件ある時は後の1件（デイ利用表の buildModel と同じ後勝ち）',
  JSON.stringify(C.baseOf({ events: [dc(0, '9:30', '12:00'), dc(0, '13:00', '16:00', true)] }, 0)) === JSON.stringify({ s: '13:00', e: '16:00', b: true }));
const NP = { id: 'np', name: '見本 七郎', events: [dc(0, '9:30', '16:00')], nextPlans: [{ id: 'p1', from: '2026-12-14', events: [] }] };
t('G2 予約の計画へ切り替わる日から後は申し出の候補に出さない（共通 DB の planswitch と同じ）',
  C.planSwitchBy(NP, '2026-12-14') && C.planSwitchBy(NP, '2026-12-21') && !C.planSwitchBy(NP, '2026-12-07')
  && C.candidates([NP], '2026-12-07', 'absent').length === 1 && C.candidates([NP], '2026-12-14', 'absent').length === 0);
t('G3 形の崩れた予約は切り替えと見なさない', !C.planSwitchBy({ nextPlans: [{ from: 'x' }, null] }, '2026-12-14') && !C.planSwitchBy({ nextPlans: 'x' }, '2026-12-14'));
t('G4 一覧の行の「置き換わった」印を読む', C.normRow({ id: 'q', d: T, kind: 'absent', status: 'approved', superseded: true, reflected: false }).superseded === true
  && C.normRow({ id: 'q', d: T, kind: 'absent', status: 'approved' }).superseded === false);
t('G5 予約の切り替えの断りも日本語', /予約の計画/.test(C.errText('planswitch')) && !/[A-Za-z]{3,}/.test(C.errText('planswitch')));

// H ケアログで休み（2026-12-23・共通 DB の daycare_rest_list の答え・読むだけ）
t('H1 旗が入の答えだけ、番号の対応にする（文字でない・空は捨てる）', JSON.stringify(C.restMap({ ok: true, on: true, rows: ['r1', '', 5, null, 'r2'] })) === JSON.stringify({ r1: true, r2: true }));
t('H2 旗が切・断り・形の崩れは null（何も出さない）', [null, undefined, {}, { ok: false, on: true, rows: [] }, { ok: true, on: false, rows: ['r1'] }, { ok: true, rows: ['r1'] }, { ok: true, on: true, rows: 'r1' }].every(x => C.restMap(x) === null));
const RM = C.restMap({ ok: true, on: true, rows: ['r1', 'r2', 'r3'] });
t('H3 承認済みの休みの方には出さない・時間の変更と追加の方には出す', C.restShown({ id: 'r1', chg: null }, RM) && C.restShown({ id: 'r2', chg: { k: 'time' } }, RM)
  && !C.restShown({ id: 'r3', chg: { k: 'absent' } }, RM) && !C.restShown({ id: 'r9', chg: null }, RM) && !C.restShown({ id: '', chg: null }, RM) && !C.restShown({ id: 'r1', chg: null }, null));

// F 昼食薬の服薬の記録は足さない
t('F1 種類は休み・追加・時間の変更の3つだけ', C.KINDS.join() === 'absent,extra,time');
t('F2 部品に服薬の記録の語が無い', !/服薬の記録|lunchMed|与薬/.test(require('fs').readFileSync(path.join(__dirname, '..', '..', 'dcr-day-calc.js'), 'utf8').replace(/★昼食薬の服薬の記録は[^\n]*/g, '')));

console.log(`\n合格 ${pass} / 不合格 ${fail}`);
process.exit(fail ? 1 : 0);
