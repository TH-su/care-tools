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
t('1a 今使えるのは入院・退院・外泊・外泊からの帰り', K.kindsOn().join() === 'in,out,stay_out,stay_back');
t('1i 外泊は入院の印・週間計画・体重に届けない（週間計画の確定は入院以外を退院として扱う）', ['stay_out', 'stay_back'].every((k) => K.targetsOf(k).join() === 'work_schedule,daycare,meal,patch,medwatch,family'));
t('1b 依頼の届け先が入院に全部ある', ['care_schedule', 'work_schedule', 'daycare', 'meal', 'patch', 'medwatch', 'weight', 'family', 'visit', 'accident'].every((x) => K.targetsOf('in').includes(x)));
t('1c 表の届け先は全部名前があり、共通 DB が受け取れる形（英小文字と _）', Object.keys(K.KINDS).every((k) => K.KINDS[k].to.every((x) => K.TARGETS[x[0]] && /^[a-z_]{2,20}$/.test(x[0]) && x[1])));
t('1d 使えない種類は届け先なし・知らない種類も空', K.targetsOf('death').length === 0 && K.targetsOf('constructor').length === 0);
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
t('2d 形の違う入力は断る', !f({ id: '' }).ok && !f({ id: '<b>' }).ok && !f({ kind: 'death' }).ok && !f({ kind: '' }).ok && !f({ day: '' }).ok && !f({ day: '2026-10-01' }).ok && !f({ day: '2027-03-01' }).ok);

t('2e 外泊も戻る予定の日を送る・帰りは送らない', f({ kind: 'stay_out', back: '2026-12-26' }).p.p_back === '2026-12-26' && f({ kind: 'stay_back', back: '2026-12-26' }).p.p_back === null && /^外泊からの帰りの日/.test(f({ kind: 'stay_back', day: '' }).msg));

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
