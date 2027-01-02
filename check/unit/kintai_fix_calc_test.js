/* 勤怠管理の「要確認の案」と「直しの件数」（kintai-fix-calc.js）の純関数の試験（2027-01-02 新設・本人指示）
 * 架空のデータだけ。node check/unit/kintai_fix_calc_test.js */
'use strict';
const path = require('path'), fs = require('fs'), ROOT = path.join(__dirname, '..', '..');
const F = require(path.join(ROOT, 'kintai-fix-calc.js')), C = require(path.join(ROOT, 'kintai-calc.js'));
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? ' → ' + JSON.stringify(e) : '')); } };
const at = (d, h) => Date.parse(d + 'T' + h + ':00+09:00'), D = '2026-12-21';
/* 実際の計算（computeMonth）の塊で確かめる */
let id = 0;
function month(punches, days, sch, cfg) {
  const S = [{ staff_id: 's1', name: '見本', active: true, office: 'facility' }];
  const sc = (sch || [['09:00', '18:00']]).map((x, i) => ({ staff_id: 's1', work_date: D, seq: i + 1, office: 'facility', start_at: new Date(at(D, x[0])).toISOString(), end_at: new Date(at(x[2] || D, x[1])).toISOString(), break_min: 60, kind: x[2] ? 'night' : 'work', symbol: '日', paid_min: 0 }));
  const ps = punches.map((p) => ({ id: 'p' + (++id), staff_id: 's1', kind: p[0], at: new Date(at(p[2] || D, p[1])).toISOString(), source: p[3] || 'tablet', voided_at: null }));
  return C.computeMonth({ ym: '2027-01', period: { from: '2026-12-16', to: '2027-01-15' }, staff: S, schedule: sc, punches: ps, days: days || [], config: Object.assign({ earlyAlertMin: 35, overtimeAlertMin: 25 }, cfg), now: at('2026-12-23', '12:00') });
}
const blk = (m) => (m.people[0].days.filter((d) => d.date === D)[0] || { blocks: [] }).blocks;
const prop = (ps, dn, reqs, sch) => F.propose(blk(month(ps, dn ? [Object.assign({ staff_id: 's1', work_date: D }, dn)] : [], sch))[0], dn || null, reqs || [], C.REVIEW);
const REQ = (kind, body, x) => Object.assign({ id: 7, rev: 2, kind, status: 'pending', staff_id: 's1', work_date: D, body }, x);

console.log('— 境目（残業25分・早出35分）—');
t('残業24分は要確認に出ない・25分は出る', C.reviewList(month([['in', '09:00'], ['out', '18:24']])).length === 0 && C.reviewList(month([['in', '09:00'], ['out', '18:25']])).length === 1);
t('早出34分は要確認に出ない・35分は出る', C.reviewList(month([['in', '08:26'], ['out', '18:00']])).length === 0 && C.reviewList(month([['in', '08:25'], ['out', '18:00']])).length === 1);

console.log('— 案 —');
let p = prop([['in', '09:00'], ['out', '18:40']]);
t('申請も指示も無い残業: 認めない・理由は決まった文', p && p.type === 'day' && p.ot === 40 && p.early === 0 && JSON.stringify(p.patch) === '{"ot_ng":"指示・申請が無い"}' && JSON.stringify(p.undo) === '{"ot_ng":null}', p);
p = prop([['in', '08:20'], ['out', '18:40']]);
t('早出と残業の両方: 1つの案で両方を決める', p && p.early === 40 && p.ot === 40 && !!p.patch.early_ng && !!p.patch.ot_ng, p);
{
  const a = month([['in', '08:20'], ['out', '18:40']]), b = month([['in', '08:20'], ['out', '18:40']], [Object.assign({ staff_id: 's1', work_date: D }, p.patch)]);
  t('案のとおりにすると要確認が消え、実働は変わらない', C.reviewList(a).length === 1 && C.reviewList(b).length === 0 && a.people[0].sum.workMin === b.people[0].sum.workMin);
}
t('119分は案を出す・120分は出さない（早出も同じ）', !!prop([['in', '09:00'], ['out', '19:59']]) && prop([['in', '09:00'], ['out', '20:00']]) === null && prop([['in', '07:00'], ['out', '18:00']]) === null);
p = prop([['in', '09:00'], ['out', '18:40']], null, [REQ('overtime', { ot_until: '2026-12-21T18:30:00+09:00' })]);
t('残業の申請がある日: 申請の承認が案（認めない案は出さない）', p && p.type === 'req' && p.id === '7' && p.rev === 2, p);
t('早出だけの申請がある日の残業は、案を出さない（窓で決める）', prop([['in', '09:00'], ['out', '18:40']], null, [REQ('overtime', { early_from: '2026-12-21T08:00:00+09:00' })]) === null);
t('承認待ちでない申請は見ない', prop([['in', '09:00'], ['out', '18:40']], null, [REQ('overtime', { ot_until: '2026-12-21T18:30:00+09:00' }, { status: 'rejected' })]).type === 'day');
t('指示の時刻を先に入れた日は要確認に出ない（案も要らない）', C.reviewList(month([['in', '09:00'], ['out', '19:30']], [{ staff_id: 's1', work_date: D, ot_until: '2026-12-21T19:00:00+09:00' }])).length === 0);
p = prop([['in', '09:02']]);
t('退勤の押し忘れ: 予定の終わりの時刻で退勤を足す', p && p.type === 'punch' && p.kind === 'out' && p.at === '2026-12-21T18:00:00+09:00', p);
p = prop([['out', '18:01']]);
t('出勤の押し忘れ: 予定の開始の時刻で出勤を足す', p && p.type === 'punch' && p.kind === 'in' && p.at === '2026-12-21T09:00:00+09:00', p);
p = prop([['in', '16:58']], null, [], [['17:00', '09:00', '2026-12-22']]);
t('夜勤の退勤の押し忘れ: 翌日の時刻で足す', p && p.at === '2026-12-22T09:00:00+09:00', p);
p = prop([['in', '09:02']], null, [REQ('punch', { kind: 'out', at: '2026-12-21T18:20:00+09:00' })]);
t('打刻の直しの申請がある日: 申請の承認が案（予定の時刻で足さない）', p && p.type === 'req', p);
t('控えの打刻・打刻なし・予定なし・確認済みには案を出さない', prop([['in', '09:00', D, 'offline'], ['out', '18:40']]) === null && prop([]) === null && F.propose(blk(month([['in', '09:00'], ['out', '12:00']], [], []))[0], null, [], C.REVIEW) === null &&
  prop([['in', '09:00'], ['out', '18:40']], { day_mark: 'checked' }) === null);
t('別に支給の印・法定外休日の印がある日には案を出さない', prop([['in', '09:00'], ['out', '18:40']], { ot_sep: true }) === null && prop([['in', '09:00'], ['out', '18:40']], { hol_out: true }) === null);
t('指示の時刻がもう入っている日は、要確認に出ても「指示が無い」の案を出さない', (() => { const B = { sched: true, flags: ['overtime'], schedStart: at(D, '09:00'), schedEnd: at(D, '18:00'), punches: [{ kind: 'in', at: at(D, '09:00') }, { kind: 'out', at: at(D, '18:40') }] };
  return F.propose(B, null, [], C.REVIEW).type === 'day' && F.propose(B, { ot_until: D + 'T18:20:00+09:00' }, [], C.REVIEW) === null && F.propose(B, { overtime_ok: true }, [], C.REVIEW) === null && F.propose(B, { early_from: D + 'T08:00:00+09:00' }, [], C.REVIEW).type === 'day'; })());

console.log('— 指示を先に入れる —');
const A = { schedStart: at(D, '09:00'), schedEnd: at(D, '18:00') }, N = { schedStart: at(D, '17:00'), schedEnd: at('2026-12-22', '09:00') };
t('早出と残業の時刻を日の行の形にする', JSON.stringify(F.instruct(A, A, null, '08:00', '19:00')) === '{"patch":{"early_from":"2026-12-21T08:00:00+09:00","ot_until":"2026-12-21T19:00:00+09:00"}}', F.instruct(A, A, null, '08:00', '19:00'));
t('夜勤の残業は翌日・日をまたぐ残業は翌日の0時台', F.instruct(N, N, null, '', '10:00').patch.ot_until === '2026-12-22T10:00:00+09:00' && F.instruct({ schedStart: 0, schedEnd: at(D, '23:00') }, { schedStart: 0, schedEnd: at(D, '23:00') }, null, '', '00:30').patch.ot_until === '2026-12-22T00:30:00+09:00');
t('認めないにしてあった日は、認めないを外して入れる', F.instruct(A, A, { ot_ng: 'x' }, '', '19:00').patch.ot_ng === null);
t('断る時: 予定なし・時刻なし・予定の中の時刻・全部認めてある日', F.instruct(null, null, null, '', '19:00').err === 'nosched' && F.instruct(A, A, null, '', '').err === 'none' && F.instruct(A, A, null, '10:00', '').err === 'early' && F.instruct(A, A, null, '', '17:00').err === 'ot' &&
  F.instruct(A, A, { overtime_ok: true }, '', '19:00').err === 'all_o' && F.instruct(A, A, { early_ok: true }, '08:00', '').err === 'all_e');

console.log('— 件数 —');
const E = (action, x) => Object.assign({ staff_id: 's1', work_date: D, action, reason: '見本', before: null, after: null }, x);
const ed = [
  E('day_put', { before: { ot_ng: null }, after: { ot_ng: 'x', early_ng: 'x' } }), E('day_put', { after: { overtime_ok: false, early_ok: true } }), E('day_put', { after: { break_min: 30 } }), E('day_put', { after: { day_mark: 'checked' } }), E('day_put', { after: { note: 'x' } }),
  E('day_put', { after: { ot_ng: 'x' }, reason: F.PLAN + ': 見本' }), E('day_put', { before: { ot_ng: 'x' }, after: { ot_ng: null }, reason: F.UNDO }), E('day_put', { after: { ot_until: 'x' }, reason: '申請から: 見本' }),
  E('punch_void', { before: { kind: 'out', at: '2026-12-21T18:00:00+09:00' } }), E('punch_add', { after: { kind: 'out', at: '2026-12-21T19:00:00+09:00' } }), E('punch_add', { after: { kind: 'in', at: '2026-12-21T09:00:00+09:00' } }), E('punch_void_self', { before: { kind: 'in', at: '2026-12-21T09:00:00+09:00' } }),
  E('sched_set'), E('absence_add'), E('settings_put', { work_date: null }), E('month_import'), E('sched_set', { work_date: '2027-01-16' }), E('sched_set', { work_date: '2026-12-15' }),
];
const st = F.stats(ed, '2026-12-16', '2027-01-15');
t('種類ごと（1件に2つある時は残業）・時刻の直しは取り消しと足しの2件・本人の取り消しは取り消し', JSON.stringify(st.hand) === JSON.stringify({ ot: 1, early: 1, sched: 1, mark: 1, leave: 1, add: 1, fix: 2, brk: 1, void: 1, other: 1 }), st.hand);
t('案のとおりと申請の承認は分けて数え、元に戻した分・設定・取り込み・期間の外は数えない', st.handTotal === 11 && st.planTotal === 2 && st.plan.ot === 2, st);

console.log('— 締めの日数 —');
const H = [{ action: 'lock', at: '2026-11-26T01:00:00Z' }, { action: 'unlock', at: '2026-11-27T01:00:00Z' }, { action: 'lock', at: '2026-12-20T01:00:00Z' }];
t('最初の締め11日・最後35日・解除1回', JSON.stringify(F.closing(H, '2026-11-15', '2027-01-02')) === '{"first":11,"last":35,"unlocks":1,"locked":true,"wait":null}', F.closing(H, '2026-11-15', '2027-01-02'));
t('日本時間で数える（UTC の前の日の夜は翌日）', F.closing([{ action: 'lock', at: '2026-12-20T16:00:00Z' }], '2026-12-15', '2027-01-02').first === 6);
t('まだ締めていない: 締め日の前は null・後は日数', F.closing([], '2027-01-15', '2027-01-02').wait === null && F.closing([], '2027-01-15', '2027-01-18').wait === 3);

console.log('— 置き方 —');
const K = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8'), HT = fs.readFileSync(path.join(ROOT, 'kintai.html'), 'utf8'), S = fs.readFileSync(path.join(ROOT, 'kintai-fix-calc.js'), 'utf8');
t('部品は kintai.js の前に読む・公開の許可がある', HT.indexOf('<script src="kintai-fix-calc.js?v=') > 0 && HT.indexOf('<script src="kintai-fix-calc.js?v=') < HT.indexOf('<script src="kintai.js?v=') && /^!\/kintai-fix-calc\.js$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')));
t('部品は DOM・通信・端末の控えに触れない', !/document\.|fetch\(|localStorage|sessionStorage|rpc\(/.test(S.replace(/\/\*[\s\S]*?\*\//g, '')));
t('まとめて決めるボタンを作らない（案の保存は押した1件だけ・代表者 2026-11-21）', (K.match(/fxGo\(/g) || []).length === 2 && !/fx-all/.test(K));
console.log('\n結果: ' + pass + ' 合格 / ' + fail + ' 不合格');
process.exit(fail ? 1 : 0);
