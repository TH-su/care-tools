/* 担当者会議の記録：前回決めて反映されていない変更（care-meeting-calc.js の carry*）と月ごとの反映率（reflectRate）の試験（2026-12-16 本人指示）
   実行: node check/unit/care_meeting_carry_test.js
   守りたいこと:
     1. 並べるのは、その方の「反映されていない」変更のうち、人の記録が無いか反映しなかった理由が「その他」の物だけ
        （反映を確かめた・ほかの理由・確かめる日がまだ・決め直した・確かめられない・反映された変更は並べない）
     2. 会議で決めたこと（続ける・やめる・形を変える）は it.carry に付き、並びには残る。札の数 n からは外れて decided に数える
     3. 会議で決めたことの記録の形が違う行は捨てる（決まった語・日付・番号の形）
     4. 議題の1行は前回の会議の日と変更の中身と「続ける・やめる・形を変えるを決める」だけで、氏名・原文を入れない
     5. 月ごとの反映率は確かめる日の月で数え、wait・replaced・確かめられない変更を入れない。「反映を確かめた」の記録は反映に数える。
        会議で決めたことは決めた日の月で件数だけを並べ、割合に入れない
     6. carryRows を渡さない reflectSummary は今までと同じ数を返す
   ★番号・日付はすべて架空。氏名は扱わない。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(process.env.CARE_MEETING_CALC || path.join(ROOT, 'care-meeting-calc.js'));
const MP = require(path.join(ROOT, 'meeting-plan-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const J = (x) => JSON.stringify(x);

const TODAY = '2026-12-16';
const ev = (id, dow, st, cat, s, e, b) => ({ id, dayOfWeek: dow, serviceType: st, category: cat, startTime: s, endTime: e, bathing: !!b });
/* 方1: 通所の追加（反映されていない）と訪問の追加（反映されていない）・方2: 訪問の中止（反映された）・方3: まだ・方4: 反映されていない（理由「ご家族の希望」） */
function src() {
  return {
    meetings: [
      { mid: 'm1', id: '1', held: '2026-09-20', conclusion: '通所介護を 月 9:00〜16:00 で追加 2026/10/1から\n・訪問介護（身体１）を 火 10:00〜10:30 で追加 2026/10/1から' },
      { mid: 'm2', id: '2', held: '2026-10-10', conclusion: '訪問介護（生活２）の 金 14:00〜14:45 を中止' },
      { mid: 'm3', id: '3', held: '2026-11-25', conclusion: '通所介護を 金 9:00〜16:00 で追加 12月1日から' },
      { mid: 'm5', id: '5', held: '2026-08-01', conclusion: '訪問介護（身体１）を 水 10:00〜10:30 で追加 2026/8/1から' }
    ],
    plan: { rateMaster: null, office: null, residents: [
      { id: 'r1', mid: '1', careLevel: '', planFrom: '2026-10-01', events: [], next: [] },
      { id: 'r2', mid: '2', careLevel: '', events: [], next: [] },
      { id: 'r5', mid: '5', careLevel: '', events: [], next: [] }
    ] },
    day: {}
  };
}
function build(recs, carry) {
  const items = C.reflectItems(src(), MP, TODAY, {});
  const sum = C.reflectSummary(items, recs || [], carry);
  return { items, sum };
}
const key = (items, mid, st) => items.find((i) => i.mid === mid && (!st || i.cand.serviceType === st)).key;

console.log('1. 並べる変更');
{
  const { items } = build();
  t('材料の変更は5件（照らせる行だけ）', items.length === 5, items.map((i) => i.mid + ':' + i.status));
  t('方1の2件は反映されていない', items.filter((i) => i.id === '1').every((i) => i.status === 'ng'));
  t('方2の中止は反映された', items.find((i) => i.mid === 'm2').status === 'ok');
  t('方3は確かめる日がまだ', items.find((i) => i.mid === 'm3').status === 'wait');
  const c1 = C.carryItems(items, '1');
  t('方1は2件並ぶ', c1.length === 2, c1.map((i) => i.cand.serviceType));
  t('番号は文字でも数でもよい', C.carryItems(items, 1).length === 2);
  t('方2（反映された）・方3（まだ）は並ばない', C.carryItems(items, '2').length === 0 && C.carryItems(items, '3').length === 0);
  t('ほかの方の変更は並ばない', C.carryItems(items, '9').length === 0);
  t('items が無い時は空', J(C.carryItems(null, '1')) === '[]');
}
{
  const its = C.reflectItems(src(), MP, TODAY, {});
  const kd = key(its, 'm1', 'daycare'), kv = key(its, 'm1', 'visit'), k5 = key(its, 'm5');
  const recs = [
    { id: '1', mid: 'm1', key: kd, state: 'reason', reason: 'other', date: '2026-12-01' },
    { id: '1', mid: 'm1', key: kv, state: 'ok', reason: '', date: '2026-12-01' },
    { id: '5', mid: 'm5', key: k5, state: 'reason', reason: 'family', date: '2026-12-01' }
  ];
  const { items } = build(recs);
  const c1 = C.carryItems(items, '1');
  t('理由「その他」は並ぶ', c1.length === 1 && c1[0].key === kd);
  t('「反映を確かめた」は並ばない', !c1.some((i) => i.key === kv));
  t('「その他」以外の理由は並ばない', C.carryItems(items, '5').length === 0);
  const { items: i2 } = build([]);
  t('記録の無い方5は並ぶ', C.carryItems(i2, '5').length === 1);
  const c2 = C.carryItems(build([]).items, '1');
  t('並びは前回の会議の開催日の古い順・確かめる日の順', c2.every((x, i) => i === 0 || c2[i - 1].held <= x.held));
}

console.log('2. 会議で決めたこと');
{
  const its = C.reflectItems(src(), MP, TODAY, {});
  const kd = key(its, 'm1', 'daycare'), k5 = key(its, 'm5');
  const carry = [{ id: '1', mid: 'm1', key: kd, decision: 'keep', date: '2026-12-10', at: 'x' }];
  const base = build([]).sum;
  const { items, sum } = build([], carry);
  const c1 = C.carryItems(items, '1');
  t('決めた変更も並びに残る', c1.length === 2);
  t('it.carry に決めたことが付く', J(c1.find((i) => i.key === kd).carry) === J({ decision: 'keep', date: '2026-12-10' }));
  t('決めていない変更は carry が null', c1.find((i) => i.key !== kd).carry === null);
  t('札の数から外れて decided に数える', sum.n === base.n - 1 && sum.decided === 1, { n: sum.n, base: base.n, d: sum.decided });
  t('carryRows を渡さない時は今までと同じ数（decided 0）', base.decided === 0 && base.n === 3, base);
  const sum3 = C.reflectSummary(C.reflectItems(src(), MP, TODAY, {}), [], [{ id: '5', mid: 'm5', key: k5, decision: 'stop', date: '2026-12-01' },
    { id: '1', mid: 'm1', key: kd, decision: 'change', date: '2026-12-01' }]);
  t('やめる・形を変えるも n から外れる', sum3.n === 1 && sum3.decided === 2, sum3);
  t('決めた語', C.carryDecisionLabel('keep') === '続ける' && C.carryDecisionLabel('stop') === 'やめる' && C.carryDecisionLabel('change') === '形を変える' && C.carryDecisionLabel('ok') === '');
  t('語は3つだけ', J(C.CARRY_DECISIONS.map((d) => d.code)) === J(['keep', 'stop', 'change']));
}

console.log('3. 形の違う記録は捨てる');
{
  const m = C.carryRecMap([
    { id: '1', mid: 'm1', key: 'abcd', decision: 'keep', date: '2026-12-01' },
    { id: 2, mid: 'm2', key: 'abcd', decision: 'stop', date: '2026-12-01' },
    { id: '3', mid: 'm3', key: 'abcd', decision: '続ける', date: '2026-12-01' },
    { id: '4', mid: 'm4', key: 'abcd', decision: 'keep', date: '2026/12/01' },
    { id: '5', mid: 5, key: 'abcd', decision: 'keep', date: '2026-12-01' },
    { id: null, mid: 'm6', key: 'abcd', decision: 'keep', date: '2026-12-01' },
    null, 'x'
  ]);
  t('形の正しい2行だけ', J(Object.keys(m).sort()) === J(['1|m1|abcd', '2|m2|abcd']), Object.keys(m));
  t('配列でない時は空', J(C.carryRecMap(null)) === '{}');
}

console.log('4. 議題の1行');
{
  const { items } = build([]);
  const it = C.carryItems(items, '1').find((i) => i.cand.serviceType === 'daycare');
  const line = C.carryAgendaLine(it, MP);
  t('前回の日と中身と決めること', line === '前回（9月20日）決めて反映されていない変更：' + MP.summary(it.cand) + '（続ける・やめる・形を変えるを決める）', line);
  t('原文の行をそのまま入れない', line.indexOf('で追加 2026/10/1から') < 0);
  t('形の違う物は空', C.carryAgendaLine(null, MP) === '' && C.carryAgendaLine({ cand: {}, held: '' }, MP) === '');
}

console.log('5. 月ごとの反映率');
{
  const its = C.reflectItems(src(), MP, TODAY, {});
  const kd = key(its, 'm1', 'daycare'), kv = key(its, 'm1', 'visit');
  const recs = [{ id: '1', mid: 'm1', key: kv, state: 'ok', reason: '', date: '2026-12-01' }];
  const carry = [{ id: '1', mid: 'm1', key: kd, decision: 'keep', date: '2026-12-10' },
    { id: '5', mid: 'm5', key: key(its, 'm5'), decision: 'change', date: '2026-11-03' }];
  const r = C.reflectRate(its, recs, carry, TODAY, 6);
  t('今月を含めて6か月・新しい月から', r.length === 6 && r[0].ym === '2026-12' && r[5].ym === '2026-07', r.map((x) => x.ym));
  const nov = r.find((x) => x.ym === '2026-11'), sep = r.find((x) => x.ym === '2026-09'), dec = r.find((x) => x.ym === '2026-12');
  /* 11月: 方1の通所（ng）・方1の訪問（ng だが「反映を確かめた」→反映）・方2の中止は確かめる日 11/10（ok） */
  t('11月は3件・反映2・反映されていない1・66%', nov.total === 3 && nov.ok === 2 && nov.ng === 1 && nov.rate === 66, nov);
  t('9月（方5の確かめる日 9/1）は1件・0%', sep.total === 1 && sep.ng === 1 && sep.rate === 0, sep);
  t('確かめる日がまだの変更は数えない（12月は0件で null）', dec.total === 0 && dec.rate === null, dec);
  t('会議で決めたことは決めた日の月で数える', dec.keep === 1 && nov.change === 1 && nov.stop === 0);
  t('会議で決めたことは割合に入れない', nov.total === 3);
  t('既定は12か月', C.reflectRate(its, [], [], TODAY).length === 12);
  t('items が無い・日付が違う時は null', C.reflectRate(null, [], [], TODAY, 6) === null && C.reflectRate(its, [], [], '2026/12/16', 6) === null);
  const unk = C.reflectRate([{ id: '1', mid: 'x', key: 'k', status: 'unknown', check: '2026-11-05' }], [], [], TODAY, 2);
  t('確かめられない変更は数えない', unk[1].total === 0, unk);
  const rep = C.reflectRate([{ id: '1', mid: 'x', key: 'k', status: 'replaced', check: '2026-11-05' }], [], [], TODAY, 2);
  t('決め直した変更は数えない', rep[1].total === 0);
  t('氏名を持たない（番号・月・数だけ）', !/見本|様|さん/.test(J(r)));
}

console.log('\n' + (fail ? '✗ ' + fail + ' 件失敗' : '✓ すべて合格') + '（' + pass + ' 件）');
process.exit(fail ? 1 : 0);
