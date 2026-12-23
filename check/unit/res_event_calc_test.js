/* 出来事の届け先の表・文・数え方の純関数（res-event-calc.js・2026-12-23 本人指示）の試験。番号は架空
 *   node check/unit/res_event_calc_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const K = require(path.join(ROOT, 'res-event-calc.js'));
let ok = 0, ng = 0;
const t = (n, c, i) => { if (c) ok++; else { ng++; console.log('  ✗ ' + n + (i === undefined ? '' : ' → ' + JSON.stringify(i).slice(0, 300))); } };
const T = '2026-12-23';
const mk = (o) => Object.assign({ id: 1, rid: '1001', kind: 'in', day: T, back: null, targets: K.targetsOf('in'), sup: false, who: '職員甲', at: '2026-12-23T00:05:00Z', marks: {} }, o);
const list = (...r) => K.normList({ ok: true, ver: 1, today: T, rows: r });

/* 表 */
t('1a 今使える種類', K.kindsOn().join() === 'in,out,stay_out,stay_back,leave,death,care_change');
t('1i 外泊は入院の印・週間計画・体重に届けない（週間計画の確定は入院以外を退院として扱う）', ['stay_out', 'stay_back'].every((k) => K.targetsOf(k).join() === 'work_schedule,daycare,meal,patch,medwatch,family'));
t('1b 依頼の届け先が入院に全部ある', ['care_schedule', 'work_schedule', 'daycare', 'meal', 'patch', 'medwatch', 'weight', 'family', 'visit', 'accident'].every((x) => K.targetsOf('in').includes(x)));
t('1c 表の届け先は全部名前があり、共通 DB が受け取れる形（英小文字と _）', Object.keys(K.KINDS).every((k) => K.KINDS[k].to.every((x) => K.TARGETS[x[0]] && /^[a-z_]{2,20}$/.test(x[0]) && x[1])));
t('1d 知らない種類は届け先なし', K.targetsOf('zzz').length === 0 && K.targetsOf('constructor').length === 0);
t('1e 通所の無い施設ではデイ利用表へ届けない', !K.targetsOf('in', { noDaycare: true }).includes('daycare') && K.targetsOf('in').includes('daycare'));
t('1f 画面が自分の今の値を出さない届け先には「今」の文がある', K.kindsOn().every((k) => K.KINDS[k].to.every((x) => K.TARGETS[x[0]].self || (x[2] && x[2].now))));
/* 帯を置いた画面と表の page が合う（届いたのに出る所が無い、を作らない） */
for (const pg of new Set(Object.values(K.TARGETS).map((x) => x.page))) {
  const s = fs.readFileSync(path.join(ROOT, pg === 'resident-master' ? 'rm-event.js' : pg + '.html'), 'utf8');
  t('1g ' + pg + ' に置き場所がある', pg === 'resident-master' ? /pageItems\(S\.list, 'resident-master'\)/.test(s) : new RegExp("page: '" + pg + "'").test(s));
}
const sql = 'res_event_';
t('1h 種類の名前は共通 DB の7つと同じ', Object.keys(K.KINDS).join() === 'in,out,stay_out,stay_back,leave,death,care_change', sql);

/* 入力 */
const f = (o) => K.buildAdd(Object.assign({ id: '1001', kind: 'in', day: T, back: '', key: 'ev-a1' }, o), T);
t('2a 入院', f({}).ok && f({}).p.p_back === null && f({}).p.p_targets.length === 11);
t('2b 戻る予定の日', f({ back: '2026-12-30' }).p.p_back === '2026-12-30' && !f({ back: '2026-12-22' }).ok && !f({ back: '2026-02-30' }).ok);
t('2c 退院は戻る予定の日を送らない', f({ kind: 'out', back: '2026-12-30' }).p.p_back === null);
t('2d 形の違う入力は断る', !f({ id: '' }).ok && !f({ id: '<b>' }).ok && !f({ kind: 'zzz' }).ok && !f({ kind: '' }).ok && !f({ day: '' }).ok && !f({ day: '2026-10-01' }).ok && !f({ day: '2027-03-01' }).ok);

t('2e 外泊も戻る予定の日を送る・帰りは送らない', f({ kind: 'stay_out', back: '2026-12-26' }).p.p_back === '2026-12-26' && f({ kind: 'stay_back', back: '2026-12-26' }).p.p_back === null && /^外泊からの帰りの日/.test(f({ kind: 'stay_back', day: '' }).msg));

/* 区分変更の結果 */
const cc = (o) => f(Object.assign({ kind: 'care_change' }, o)), CA = (r, d, p) => K.careCheck(r, d, p);
t('11a 届け先・通所の無い施設では計画書を外す', K.targetsOf('care_change').join() === 'care_level,cs_level,billing,care_mgr,meeting,training,ins,family' && !K.targetsOf('care_change', { noDaycare: true }).includes('training'));
t('11b 先の日は断る・60日より前は編集画面へ案内・日の欄の名前', cc({}).ok && !cc({ day: '2026-12-24' }).ok && /編集画面/.test(cc({ day: '2026-10-01' }).msg) && /^新しい認定期間の開始の日/.test(cc({ day: '' }).msg) && K.dayLabel('in') === '入院の日');
t('11c 1行の文', K.evText({ kind: 'care_change', day: '2026-12-01', back: '' }) === '📋 12/1（火）からの区分変更の結果');
const cE = mk({ kind: 'care_change', day: '2026-12-01', targets: K.targetsOf('care_change') });
t('11d 入院・外泊・退去と重なってもよい（どちらを先に入れても）', K.conflict(list(mk({})), { id: '1001', kind: 'care_change', day: T }, true) === '' && ['in', 'out', 'stay_out', 'leave', 'death'].every((k) => K.conflict(list(cE), { id: '1001', kind: k, day: '2026-12-20' }, false) === ''));
t('11e 体重の対象・戻った日の数え方に入らない', Object.keys(K.weightOff(list(cE))).length === 0 && K.homeAfter(list(mk({ day: '2026-11-20' }), Object.assign({}, cE, { id: 2 })), mk({ day: '2026-11-20' })) === '');
const cf = (o) => K.careForm(Object.assign({ level: '要介護3', end: '2027-11-30', cert: '' }, o), '2026-12-01', T);
t('11f 入れる物の確かめ', cf({}).ok && cf({ cert: '2026-12-20' }).v.cert === '2026-12-20' && !cf({ level: '' }).ok && !cf({ level: '自立' }).ok && !cf({ end: '' }).ok && !cf({ end: '2026-12-01' }).ok && !cf({ end: '2036-12-01' }).ok && !cf({ cert: '2026-11-30' }).ok && !cf({ cert: '2026-12-24' }).ok);
const cr = { careLevel: '要介護2', careCertStart: '2026-04-01', careCertEnd: '2027-03-31' };
t('11g 今の期間より後の日だけ入れられる・同じ日で同じ介護度なら記録だけ・違えば止める', !CA(cr, '2026-12-01').block && !CA(cr, '2026-12-01').same && !!CA(cr, '2026-03-01').block && CA(cr, '2026-04-01').same === true && CA(cr, '2026-04-01', { level: '要介護2' }).same === true && !!CA(cr, '2026-04-01', { level: '要介護3' }).block);
t('11h 初めての認定は入れられる・日付の形でない物と、前の期間の片方が空の方は止める', !CA({}, T).block && !CA({}, T).same && !!CA({ careCertStart: '令和8年' }, T).block && /開始/.test(CA(Object.assign({}, cr, { careCertStart: '' }), T).block) && /終了/.test(CA(Object.assign({}, cr, { careCertEnd: '' }), T).block) && CA({ careLevel: '要介護1', careCertStart: '2026/12/23', careCertEnd: '2027/12/31' }, T).same === true);
t('11j 同じ日・同じ介護度でも、終了・認定日が違えば「入っている」と言わない', !!CA(cr, '2026-04-01', { level: '要介護2', end: '2028-03-31' }).block && !!CA(cr, '2026-04-01', { level: '要介護2', cert: '2026-04-10' }).block);
t('11k 前の版の画面が「退院」と取り違えないよう、入院の印の届け先の名前を使わない', !K.targetsOf('care_change').some((x) => K.targetsOf('out').includes(x) && K.TARGETS[x].self));
t('11l 担当は、要介護と要支援をまたぐ時だけ変わる・分からない時は決めない', (() => { const g = K.careMgr; const a = g('要支援2', '要介護1'), b = g('要介護1', '要支援1'), c = g('要介護2', '要介護3'), d = g('要支援1', '要支援2');
  return a.cross && a.from === '地域包括支援センター' && a.to === '居宅介護支援事業所' && b.cross && b.from === a.to && b.to === a.from && c.known && !c.cross && d.known && !d.cross && ['', null, '自立', '未申請'].every((x) => !g(x, '要介護1').known && !g(x, '要介護1').cross && !g('要介護1', x).known); })());
t('11m 記録から前後の介護度を取り出す（履歴の並びに頼らない・後の期間は見ない）', (() => {
  const H = [{ value: '要介護1', certStart: '2024-01-01' }, null, { value: '要支援2', certStart: '2026/01/01' }, { value: '', certStart: '2026-05-01' }, { value: '要支援1', certStart: '令和8年' }];
  const a = K.careTurn({ careLevel: '要介護1', careCertStart: '2026-12-01', careLevelHistory: H }, '2026-12-01');
  const b = K.careTurn({ careLevel: '要介護4', careCertStart: '2027-06-01', careLevelHistory: H.concat({ value: '要介護1', certStart: '2026-12-01' }) }, '2026-12-01');
  const c = K.careTurn({ careLevel: '要支援2', careCertStart: '2026-01-01' }, '2026-12-01');
  return a.prev === '要支援2' && a.next === '要介護1' && a.cross && b.prev === '要支援2' && b.next === '要介護1' && b.cross && c.prev === '要支援2' && !c.known && !K.careTurn(null, T).known && !K.careTurn({ careLevelHistory: 'x' }, T).known; })());
t('11n 前の期間より新しい側にある開始の読めない期間・同じ開始の期間に、担当の種類が違う物があれば決めつけない', (() => {
  const N = { value: '', careLevel: '要介護1', careCertStart: '2026-12-01' }, o = (h) => K.careTurn(Object.assign({}, N, { careLevelHistory: h }), '2026-12-01');
  const a = o([{ value: '要支援2', certStart: '' }, { value: '要介護1', certStart: '2024-01-01' }]), b = o([{ value: '要支援2', certStart: '2026/4/1' }, { value: '要介護1', certStart: '2024-01-01' }]);
  const c = o([{ value: '要介護2', certStart: '2026-01-01' }, { value: '要支援2', certStart: '2026-01-01' }]), d = o([{ value: '要介護2', certStart: '2026-01-01' }, { value: '要支援2', certStart: '2025-01-01' }, { value: '要介護1', certStart: '' }]), e = o([]), g = o([{ value: '要支援2', certStart: '2026-01-01' }, { value: '要介護1', certStart: '' }]);
  return g.cross && g.prev === '要支援2' && [a, b, c].every((x) => !x.known && x.vague && !x.first) && d.known && !d.cross && e.first && !e.known && e.next === '要介護1'; })());
t('11i 履歴に先に入れた期間を最初の値にする', K.careDraft({ careLevelHistory: [null, { value: '要介護4', certStart: '2026-12-01', certEnd: '2027-05-31' }] }, '2026-12-01').level === '要介護4' && K.careDraft({}, T) === null);

/* 一覧の形 */
t('3a 版・日付・形の違う答えは使わない', [null, {}, { ok: true, ver: 2, today: T, rows: [] }, { ok: true, ver: 1, today: 'x', rows: [] }, { ok: true, ver: 1, today: T }].every((x) => K.normList(x) === null));
t('3b 形の違う行と知らない届け先を捨てる', (() => { const l = list(mk({ targets: ['master', 'zzz'] }), mk({ id: 'x' }), mk({ id: 2, rid: '<i>' }), mk({ id: 3, kind: 'nope' })); return l.rows.length === 1 && l.rows[0].targets.join() === 'master'; })());

/* 状態 */
const st = (o, x) => K.stateOf(list(mk(o)).rows[0], x, T);
t('4a まだ・確定・見送り・不要', st({}, 'master') === 'open' && st({ marks: { master: { s: 'done', who: 'a', at: '' } } }, 'master') === 'done' && st({ marks: { master: { s: 'skip' } } }, 'master') === 'skip' && st({ sup: true }, 'master') === 'sup');
t('4b 先の日の入院: 入院の印は待つ・デイの休みと食事とご家族は先に決められる', st({ day: '2026-12-25' }, 'master') === 'wait' && ['daycare', 'meal', 'family', 'visit'].every((x) => st({ day: '2026-12-25' }, x) === 'open'));
t('4c 決めた分は、後の出来事で不要になっても決めた形のまま', st({ sup: true, marks: { master: { s: 'done' } } }, 'master') === 'done');
const L = list(mk({ id: 1, day: '2026-12-20' }), mk({ id: 2, rid: '1002', day: '2026-12-19', marks: { care_schedule: { s: 'done' } } }), mk({ id: 3, rid: '1003', kind: 'out', targets: K.targetsOf('out') }));
t('5a 帯は画面の分だけ・日の早い順', K.pageItems(L, 'care-schedule').map((x) => x.ev.id).join() === '1,3');
t('5b 入居者マスタの分は表の順', K.pageItems(L, 'resident-master').filter((x) => x.ev.id === 1).map((x) => x.target).join() === 'master,work_schedule,meal,medwatch,family');
const B = K.board(list(mk({ id: 1, targets: ['master'], marks: { master: { s: 'done' } } }), mk({ id: 2, rid: '1002', targets: ['master', 'meal'], marks: { master: { s: 'skip' } } })));
t('5c 状況はまだの分がある出来事が先・残りの数', B.map((x) => x.ev.id + ':' + x.left).join() === '2:1,1:0');

/* 体重の対象 */
const W = (...r) => Object.keys(K.weightOff(list(...r))).join();
const d = { weight: { s: 'done' } };
t('6a 入院の体重を確定した方だけ外す', W(mk({ marks: d }), mk({ id: 2, rid: '1002' }), mk({ id: 3, rid: '1003', marks: { weight: { s: 'skip' } } })) === '1001');
t('6b 退院の体重を確定すると戻る', W(mk({ marks: d, day: '2026-12-01' }), mk({ id: 2, kind: 'out', targets: ['weight'], marks: d })) === '');
t('6c 同じ日なら後に入れた方', W(mk({ id: 5, marks: d }), mk({ id: 4, kind: 'out', targets: ['weight'], marks: d })) === '1001');

t('6d 退院を見送っていても、前の入院の確定は効かない・先の日付の退院ではまだ戻さない', W(mk({ marks: d, day: '2026-12-01' }), mk({ id: 2, kind: 'out', targets: ['weight'], marks: { weight: { s: 'skip' } } })) === '' && W(mk({ marks: d }), mk({ id: 2, kind: 'out', day: '2026-12-26', targets: ['weight'] })) === '1001');
t('6e 前の入院を確定・今回はまだ → 外さない', W(mk({ marks: d, day: '2026-12-01' }), mk({ id: 2 })) === '');

t('6f 後から外泊を入れても、入院で確定した体重の対象は変わらない', W(mk({ marks: d, day: '2026-12-01' }), mk({ id: 2, kind: 'stay_out', targets: K.targetsOf('stay_out') })) === '1001');
const A = list(mk({ id: 1, kind: 'out', day: '2026-12-25', targets: ['daycare'] }), mk({ id: 2, kind: 'stay_out', day: '2026-12-30', back: '2027-01-02', targets: ['daycare'] }), mk({ id: 3, rid: '1002', kind: 'stay_out', day: '2026-12-26', targets: ['daycare'] }));
const O = A.rows.find((x) => x.id === 1);
t('6g 次の外泊の間の日だけ真・ほかの方の外泊は関係しない', ['2026-12-29', '2026-12-30', '2027-01-01', '2027-01-02'].map((x) => K.awayOn(A, O, x)).join() === 'false,true,true,false' && K.awayOn(null, O, T) === false);

/* 重なり（反証レビュー 2026-12-23） */
const all = (k, s) => Object.fromEntries(K.targetsOf(k).map((x) => [x, { s: s || 'done' }]));
const C = (rows, x, h) => K.conflict(list(...rows), Object.assign({ id: '1001', kind: 'stay_out', day: T }, x), h);
const outEv = (o) => mk(Object.assign({ id: 1, kind: 'out', day: '2026-12-20', targets: K.targetsOf('out') }, o));
t('9a 退院のまだの分がある方に外泊・帰りを入れさせない・全部決めれば入る', /まだ決めていない/.test(C([outEv()], {})) && /まだ決めていない/.test(C([outEv()], { kind: 'stay_back' })) && C([outEv({ marks: all('out') })], {}) === '');
t('9b 入院の印が付いている方には入れさせない・入院と退院は今までどおり', /入院の印が付いている/.test(C([], {}, true)) && C([], { kind: 'out' }, true) === '' && C([mk({ day: '2026-12-20' })], { kind: 'out' }, true) === '');
t('9c もっと先の入院の予定・ほかの方は関係しない', C([mk({ day: '2027-01-05' })], {}) === '' && C([outEv({ rid: '1002' })], {}) === '');
const S1 = mk({ id: 2, kind: 'stay_out', day: '2026-12-20', back: '2026-12-25', targets: K.targetsOf('stay_out') }), B1 = mk({ id: 3, kind: 'stay_back', day: '2026-12-25', targets: K.targetsOf('stay_back') });
t('9d 後の日付の帰りがある方の入院は、先に帰りを取り消してもらう・外泊中の入院は入る', /取り消して/.test(C([S1, B1], { kind: 'in' })) && C([S1], { kind: 'in' }) === '');
t('9e 戻る予定より後の帰りを先に入れる時は、戻る予定を先に変えてもらう', /より後です/.test(C([S1], { kind: 'stay_back', day: '2026-12-29' })) && C([S1], { kind: 'stay_back', day: '2026-12-25' }) === '');
t('9f 帰った日に次の外泊がもうある時は、帰りを先に入れてもらう・日帰りは入る', /同じ日に、次の外泊/.test(C([S1, mk({ id: 4, kind: 'stay_out', day: T, back: '2026-12-30', targets: K.targetsOf('stay_out') })], { kind: 'stay_back' })) && C([mk({ id: 4, kind: 'stay_out', day: T, back: T, targets: K.targetsOf('stay_out') })], { kind: 'stay_back' }) === '');
t('9g 入院の終わりは退院だけ・外泊は帰りの日が戻る予定より先に効く', K.homeAfter(list(mk({ id: 1 }), B1), list(mk({ id: 1 })).rows[0]) === '' && K.endOf(list(S1, B1), list(mk({ id: 2, kind: 'stay_out', day: '2026-12-20', back: '2026-12-24', targets: ['daycare'] })).rows[0]) === '2026-12-25');

/* 退去・ご逝去（2026-12-23） */
t('10a ご逝去は先の日付で入れられない・退去は入れられる・戻る予定は送らない', !f({ kind: 'death', day: '2026-12-24' }).ok && f({ kind: 'death' }).ok && f({ kind: 'leave', day: '2026-12-30', back: '2027-01-05' }).p.p_back === null);
t('10b 退去の日までは在籍を変えられず、手紙・ご家族・厨房は先に決められる', st({ kind: 'leave', day: '2026-12-30', targets: K.targetsOf('leave') }, 'master') === 'wait' && ['family', 'meal', 'daycare', 'patch', 'medwatch', 'visit'].every((x) => st({ kind: 'leave', day: '2026-12-30', targets: K.targetsOf('leave') }, x) === 'open'));
const LV = (o) => mk(Object.assign({ id: 8, kind: 'leave', day: T, targets: K.targetsOf('leave') }, o));
t('10c 退去のまだの分がある方に、後の入院・ご逝去を入れさせない・全部決めれば入る', /まだ決めていない/.test(C([LV()], { kind: 'in' })) && /まだ決めていない/.test(C([LV()], { kind: 'death' })) && C([LV({ marks: all('leave') })], { kind: 'in' }) === '');
t('10d 後の日付の出来事が残っていれば、先に取り消してもらう', /後の日付/.test(C([LV({ day: '2026-12-30' })], { kind: 'death' })) && /後の日付/.test(C([mk({ day: '2026-12-30' })], { kind: 'leave' })) && C([LV({ day: '2026-12-30' })], { kind: 'in' }) === '');
t('10e 入院中・外泊中の退去とご逝去は入る', C([mk({ day: '2026-12-20' })], { kind: 'death' }, true) === '' && C([mk({ kind: 'stay_out', day: '2026-12-20', targets: ['daycare'] })], { kind: 'leave' }) === '');
t('10f 届け先の名前は種類で変わる・入居者マスタの分は在籍が最後（ワークスケジュールの前）', K.labelOf('death', 'master') === '入居者マスタ（在籍・ご逝去日）' && K.labelOf('in', 'master') === K.TARGETS.master.label && K.pageItems(list(LV()), 'resident-master').map((x) => x.target).join() === 'family,meal,medwatch,master,work_schedule');
t('10g 退去は体重の対象の外し方に関係しない・isGone は2つだけ', W(mk({ marks: d, day: '2026-12-20' }), LV()) === '1001' && Object.keys(K.KINDS).filter(K.isGone).join() === 'leave,death' && !K.isGone('constructor'));

/* 文・札・住所 */
t('7a 文', K.evText(list(mk({ back: '2026-12-30' })).rows[0]) === '🏥 12/23（水） 入院（戻る予定 12/30（水））', K.evText(list(mk({ back: '2026-12-30' })).rows[0]));
t('7b 時刻は日本時間', K.stamp('2026-12-23T00:05:00Z') === '12/23 9:05' && K.stamp('x') === '');
t('7c 札', K.badgeText({ ok: true, n: 2 }) === '出来事の未確定2件' && K.badgeText({ ok: true, n: 0 }) === '' && K.badgeText({ ok: true, n: '2' }) === '' && K.badgeText(null) === '');
t('7d 住所に入れるのは番号だけ', K.linkOf('visit', '1001') === 'hospital-visit.html?resident=1001' && K.linkOf('care_schedule', '1001') === 'care-schedule.html' && K.linkOf('meal', '1') === '');
t('7e 断りの文に記号の語が出ない', ['dup', 'decided', 'superseded', 'void', 'missing', 'baddate', 'badback', 'badkey', 'zzz'].every((e) => !/[a-z]{3}/.test(K.errText({ error: e, who: '職員甲', state: 'done' }))));
const src = ['res-event-calc.js', 'res-event-pages.js', 'su-res-event.js', 'su-event-badge.js', 'rm-event.js'].map((x) => fs.readFileSync(path.join(ROOT, x), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')).join('\n');
t('8 端末に残さない・console・innerHTML・外部の AI の口が無い', !/setItem|sessionStorage|indexedDB|console\.|innerHTML|su-ai|functions\.invoke|fetch\(/.test(src));
t('8b 帯と窓の CSS は接頭辞つきの名前だけ', [...fs.readFileSync(path.join(ROOT, 'su-res-event.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((x) => !x.startsWith('@')).every((x) => x.split(',').every((y) => /^(\.(sue|rev)-|#mEvent)/.test(y.trim()))));
console.log('出来事の届け先の表と純関数: 合格 ' + ok + ' / 不合格 ' + ng);
process.exit(ng ? 1 : 0);
