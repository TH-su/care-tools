/* 担当者会議の記録：確定した記録のサービスの変更が1か月後の週間計画と実施の記録に反映されたか（care-meeting-calc.js の reflect*）の試験（2026-12-15 本人指示）
   実行: node check/unit/care_meeting_reflect_test.js
   守りたいこと:
     1. 結論の文から取り出す変更は meeting-plan-calc.js の extract と同じ（読めない行・理由つきの行は照らさない）
     2. 確かめる日（開始日・無ければ開催日の1か月後）がまだの変更は数えない。後の会議で同じサービスを決め直した変更は数えない
     3. 週間計画は確かめる日に効いている版（予約の開始日が確かめる日以前ならその予約）で照らし、追加・変更は書いた曜日ごとに
        同じ種類・区分・時間・入浴の予定があり受け口の単位が 0 より大きい時だけ「反映」。単位が無い時は「確かめられない」
     4. 中止は外す条件に合う予定が残っていれば「反映されていない」
     5. 通所介護は実施の記録（デイの名簿と出欠）で、書いた曜日に来た日があるか（中止は来ていないか）を照らす。記録の無い期間は照らさない
     6. 訪問介護は実施の記録が無いので週間計画だけで照らす
     7. 札の数は「反映されていない」のうち人の記録（反映を確かめた・理由）の無い数。理由・確かめた数は別に数える。形の違う記録は捨てる
     8. 変更の印は中身だけで決まり、原文・氏名を入れない。受け口へ送る本文は番号・介護度・負担割合・福祉用具と予定の7項目だけ
   ★番号・日付はすべて架空。氏名は扱わない。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(process.env.CARE_MEETING_CALC || path.join(ROOT, 'care-meeting-calc.js'));
const MP = require(path.join(ROOT, 'meeting-plan-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const J = (x) => JSON.stringify(x);

const TODAY = '2026-12-15';
const ev = (id, dow, st, cat, s, e, b) => ({ id, dayOfWeek: dow, serviceType: st, category: cat, startTime: s, endTime: e, bathing: !!b });
function src(extra) {
  return Object.assign({
    meetings: [
      // 方1: 通所介護を月・水に追加（10/1 から → 確かめる日 11/1）
      { mid: 'm1', id: '1', held: '2026-09-20', conclusion: '通所介護（入浴あり）を 月・水 9:00〜16:00 で追加 2026/10/1から\n・訪問介護（身体１）を 火 10:00〜10:30 で追加 2026/10/1から\n状態は安定。継続' },
      // 方2: 訪問介護の中止（開始日なし → 開催日 10/10 の1か月後 11/10）
      { mid: 'm2', id: '2', held: '2026-10-10', conclusion: '訪問介護（生活２）の 金 14:00〜14:45 を中止' },
      // 方3: 確かめる日がまだ（12/1 から → 2027/1/1）
      { mid: 'm3', id: '3', held: '2026-11-25', conclusion: '通所介護を 金 9:00〜16:00 で追加 12月1日から' },
      // 方4: 9月に決めた通所の追加を、11月の会議で変更し直した（9月の分は数えない）
      { mid: 'm4a', id: '4', held: '2026-09-01', conclusion: '通所介護を 火 9:00〜16:00 で追加 2026/9/1から' },
      { mid: 'm4b', id: '4', held: '2026-11-01', conclusion: '通所介護を 木 9:00〜16:00 に変更 2026/11/1から' }
    ],
    plan: { rateMaster: { unitPrice: 10.27 }, office: null, residents: [
      { id: 'r1', mid: '1', careLevel: '', copayRate: 1, welfareEquipUnits: 0, planFrom: '2026-10-01',
        events: [ev('a1', 0, 'daycare', '', '09:00', '16:00', true), ev('a2', 2, 'daycare', '', '09:00', '16:00', true), ev('a3', 1, 'visit', '身体１', '10:00', '10:30')], next: [] },
      { id: 'r2', mid: '2', careLevel: '', events: [ev('b1', 4, 'visit', '生活２', '14:00', '14:45')], next: [] },
      { id: 'r4', mid: '4', careLevel: '', events: [ev('d1', 3, 'daycare', '', '09:00', '16:00')], next: [] }
    ] },
    day: {
      '1': [ { d: '2026-10-05', s: '09:00', e: '16:00', b: true, roster: true, att: 'in' },        // 月
             { d: '2026-10-07', s: '09:00', e: '16:00', b: true, roster: true, att: 'in' },        // 水（来た）
             { d: '2026-10-12', s: '', e: '', b: false, roster: false, att: 'absent' } ],
      '4': [ { d: '2026-11-05', s: '09:00', e: '16:00', b: false, roster: true, att: 'absent' } ]  // 木だが休み
    }
  }, extra || {});
}
const UNITS_OK = { '1@2026-11-01': { a1: 900, a2: 900, a3: 293 }, '4@2026-12-01': { d1: 700 } };

console.log('1. 取り出しと確かめる日');
{
  const items = C.reflectItems(src(), MP, TODAY, UNITS_OK);
  t('照らす変更は読めた行だけ（継続の行は数えない）', items.length === 6, items.map((i) => i.mid));
  const a = items.find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare');
  t('開始日の1か月後が確かめる日', a.start === '2026-10-01' && a.check === '2026-11-01');
  const b = items.find((i) => i.mid === 'm2');
  t('開始日の無い変更は開催日から数える', b.start === '2026-10-10' && b.check === '2026-11-10');
  t('確かめる日がまだの変更は wait', items.find((i) => i.mid === 'm3').status === 'wait');
  t('後の会議で同じサービスを決め直した変更は replaced', items.find((i) => i.mid === 'm4a').status === 'replaced' && items.find((i) => i.mid === 'm4b').status !== 'replaced');
  t('読めない材料は null', C.reflectItems(null, MP, TODAY) === null && C.reflectItems(src(), null, TODAY) === null && C.reflectItems(src(), MP, 'x') === null);
}

console.log('2. 週間計画（受け口の単位）');
{
  const items = C.reflectItems(src(), MP, TODAY, UNITS_OK);
  const a = items.find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare');
  t('通所の追加: 書いた曜日の予定があり単位がある → 反映', a.plan.state === 'ok' && a.status === 'ok', a);
  const v = items.find((i) => i.mid === 'm1' && i.cand.serviceType === 'visit');
  t('訪問の追加は週間計画だけで照らす（実施は none）', v.plan.state === 'ok' && v.exec.state === 'none' && v.status === 'ok');
  const n0 = C.reflectItems(src(), MP, TODAY, {});
  t('単位がまだ無い時は確かめられない（unknown）', n0.find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare').status === 'unknown');
  const zero = C.reflectItems(src(), MP, TODAY, { '1@2026-11-01': { a1: 0, a2: 900, a3: 293 } });
  const z = zero.find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare');
  t('単位が 0 の曜日は確かめられない（要支援の通所などを反映されていないにしない・2026-12-15 に決まりを改めた）', z.status === 'unknown' && /月/.test(z.plan.why), z.plan);
  const s2 = src(); s2.plan.residents[0].events = s2.plan.residents[0].events.filter((e) => e.id !== 'a2');
  const m = C.reflectItems(s2, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare');
  t('予定の無い曜日は反映されていない（曜日を出す）', m.status === 'ng' && m.plan.why === '水の予定が週間計画にありません', m.plan);
  const s3 = src(); s3.plan.residents[0].events[1] = ev('a2', 2, 'daycare', '', '09:00', '16:00', false);
  t('入浴を書いた変更は入浴も合う予定だけ', C.reflectItems(s3, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare').status === 'ng');
  const s4 = src(); s4.plan.residents[0].events = []; s4.plan.residents[0].next = [{ from: '2026-10-15', events: src().plan.residents[0].events }];
  t('確かめる日以前に始まる予約の計画で照らす', C.reflectItems(s4, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare').plan.state === 'ok');
  const s5 = src(); s5.plan.residents[0].next = [{ from: '2026-11-02', events: [] }];
  t('確かめる日より後の予約は使わない', C.reflectItems(s5, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare').plan.state === 'ok');
  const s6 = src(); s6.plan = null;
  t('週間計画を読めない時は確かめられない', C.reflectItems(s6, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare').status === 'unknown');
}

console.log('3. 中止');
{
  const items = C.reflectItems(src(), MP, TODAY, UNITS_OK);
  const b = items.find((i) => i.mid === 'm2');
  t('中止した予定が残っている → 反映されていない', b.status === 'ng' && /残っています/.test(b.plan.why), b.plan);
  const s = src(); s.plan.residents[1].events = [];
  t('外した → 反映', C.reflectItems(s, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm2').status === 'ok');
}

console.log('4. 実施の記録（通所）');
{
  const s = src(); s.day['1'] = [{ d: '2026-10-05', s: '09:00', e: '16:00', b: true, roster: true, att: 'in' }];
  const a = C.reflectItems(s, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare');
  t('書いた曜日に来た日の無い曜日がある → 反映されていない', a.status === 'ng' && a.exec.why === '水にデイへ来た記録がありません', a.exec);
  const m4 = C.reflectItems(src(), MP, TODAY, UNITS_OK).find((i) => i.mid === 'm4b');
  t('休みの日は来た日に数えない', m4.exec.state === 'ng' && m4.status === 'ng', m4.exec);
  const s2 = src(); s2.day = {};
  t('記録の無い期間は照らさない（週間計画で決める）', C.reflectItems(s2, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare').exec.state === 'none');
  const s3 = src(); s3.day['1'].push({ d: '2026-11-02', s: '09:00', e: '16:00', b: true, roster: true, att: '' });
  t('確かめる日より後の記録は使わない（期間は開始日〜確かめる日の前日）', C.reflectItems(s3, MP, TODAY, UNITS_OK).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare').status === 'ok');
  const st = { meetings: [{ mid: 'x1', id: '5', held: '2026-10-01', conclusion: '通所介護の 月 9:00〜16:00 を中止' }],
    plan: { residents: [{ id: 'r5', mid: '5', events: [] }] }, day: { '5': [{ d: '2026-10-12', roster: true, att: 'in' }] } };
  const x = C.reflectItems(st, MP, TODAY, {})[0];
  t('中止の後も来た日がある → 反映されていない', x.status === 'ng' && /来た日があります/.test(x.exec.why), x);
  st.day['5'][0].d = '2026-10-13';
  t('中止した曜日でない日は数えない', C.reflectItems(st, MP, TODAY, {})[0].status === 'ok');
}

console.log('5. 札の数と人の記録');
{
  const items = C.reflectItems(src(), MP, TODAY, UNITS_OK);
  const s0 = C.reflectSummary(items, []);
  t('札の数は反映されていない変更の数（m2・m4b）', s0.n === 2 && s0.ok === 2 && s0.wait === 1 && s0.replaced === 1, s0);
  const m2 = items.find((i) => i.mid === 'm2'), m4 = items.find((i) => i.mid === 'm4b');
  const rows = [
    { id: '2', mid: 'm2', key: m2.key, state: 'reason', reason: 'family', date: '2026-12-01' },
    { id: '4', mid: 'm4b', key: m4.key, state: 'ok', reason: '', date: '2026-12-02' },
    { id: '1', mid: 'm1', key: 'zzzz', state: 'reason', reason: '家族', date: '2026-12-01' },
    { id: '1', mid: 'm1', key: 'yyyy', state: 'ok', date: '2026/12/01' }, null, 'x'
  ];
  const s1 = C.reflectSummary(C.reflectItems(src(), MP, TODAY, UNITS_OK), rows);
  t('理由を残した変更・確かめた変更は札に数えない（別に数える）', s1.n === 0 && s1.reasoned === 1 && s1.checked === 1, s1);
  t('形の違う記録は捨てる', Object.keys(C.reflectRecMap(rows)).length === 2);
  t('理由の語は決まった6つ', C.REFLECT_REASONS.map((r) => r.label).join('・') === 'ご家族の希望・ご本人の希望・ご本人の体調・入院中・計画を見直した・その他' && C.reflectReasonLabel('health') === 'ご本人の体調' && C.reflectReasonLabel('x') === '');
  t('一覧は確かめる日の古い順・wait と replaced は一覧に出さない', s1.list.length === 4 && s1.list.every((i, k, a) => !k || a[k - 1].check <= i.check));
  t('形の違う一覧は null', C.reflectSummary(null, []) === null);
}

console.log('6. 印と受け口へ送る本文');
{
  const c = MP.normCand({ op: 'add', serviceType: 'daycare', bathing: true, days: [0, 2], start: '09:00', end: '16:00', from: '2026-10-01' });
  const k = C.reflectKey(c);
  t('印は英小文字と数字16字（共通 DB の形）', /^[0-9a-z]{16}$/.test(k), k);
  t('同じ中身なら同じ印・違えば違う印', k === C.reflectKey(Object.assign({}, c)) && k !== C.reflectKey(Object.assign({}, c, { days: [0] })));
  const items = C.reflectItems(src(), MP, TODAY, {});
  const req = C.reflectUnitsReq(items, src());
  t('確かめる日の月ごとに1回（11月・12月）', req.map((r) => r.ym).join(',') === '2026-11,2026-12', req.map((r) => r.ym));
  const r1 = req[0].body.residents[0];
  t('送るのは番号・介護度・負担割合・福祉用具と予定の7項目だけ', J(Object.keys(r1).sort()) === J(['careLevel', 'copayRate', 'events', 'id', 'masterId', 'welfareEquipUnits'])
    && J(Object.keys(r1.events[0]).sort()) === J(['bathing', 'category', 'dayOfWeek', 'endTime', 'id', 'serviceType', 'startTime']) && r1.id === '1@2026-11-01' && r1.masterId === '1');
  t('中止だけの方・確かめる日がまだの方は送らない', !req.some((r) => r.body.residents.some((x) => x.masterId === '2' || x.masterId === '3')));
  t('本文に原文・氏名は入らない', !/継続|安定|name|room/.test(J(req)));
  const u = C.reflectUnitsOf({ ok: true, residents: { '1@2026-11-01': { ok: true, events: { a1: { units: 900 }, a2: { units: null } } }, bad: { ok: false } } });
  t('受け口の答えから単位の表を作る（形の違う値は捨てる）', J(u) === J({ '1@2026-11-01': { a1: 900 } }), u);
  t('受け口の答えが失敗の時は空', J(C.reflectUnitsOf({ ok: false })) === '{}' && J(C.reflectUnitsOf(null)) === '{}');
  const rg = C.reflectRange(TODAY);
  t('照らす会議の期間は今日から1年前まで', rg.from === '2025-12-15' && rg.to === TODAY && C.reflectRange('x') === null);
}

console.log('8. 反証レビュー（2026-12-15）で見つかった誤りの場面');
{
  const one = (s, mid, st) => C.reflectItems(s, MP, TODAY, UNITS_OK).find((i) => i.mid === mid && (!st || i.cand.serviceType === st));
  /* 要支援の通所など、受け口が単位を 0 と返す時は「反映されていない」にしない */
  const z = C.reflectItems(src(), MP, TODAY, { '1@2026-11-01': { a1: 0, a2: 0, a3: 293 } }).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare');
  t('単位が 0 の予定は「確かめられない」（反映されていないにしない）', z.plan.state === 'unknown' && z.status === 'unknown', z.plan);
  /* 今の計画が確かめる日より後に始まり、効く予約も無い時は確かめられない */
  const st = src(); st.plan.residents[0].planFrom = '2026-12-01'; st.plan.residents[0].events = [ev('x1', 2, 'daycare', '', '09:00', '16:00', true)];
  const sa = one(st, 'm1', 'daycare');
  t('確かめる日より後に直した計画とは比べない（stale は確かめられない）', sa.plan.state === 'unknown' && sa.status !== 'ng', sa.plan);
  /* 別の曜日を足しただけの後の会議では、前の変更を外さない */
  const rp = src(); rp.meetings = [
    { mid: 'p1', id: '7', held: '2026-06-01', conclusion: '通所介護を 月 9:00〜16:00 で追加 2026/6/1から' },
    { mid: 'p2', id: '7', held: '2026-11-01', conclusion: '通所介護を 金 9:00〜16:00 で追加 2026/11/1から' },
    { mid: 'p3', id: '7', held: '2026-11-10', conclusion: '通所介護を 水 9:00〜16:00 に変更 2026/11/10から' } ];
  const ri = C.reflectItems(rp, MP, TODAY, {});
  const rp2 = src(); rp2.meetings = rp.meetings.slice(0, 2);
  const ri2 = C.reflectItems(rp2, MP, TODAY, {});
  t('後の会議が別の曜日を足しただけなら、前の追加は照らし続ける', ri2.find((i) => i.mid === 'p1').status !== 'replaced', ri2.map((i) => i.mid + ':' + i.status));
  t('後の会議の「変更」は同じ種類の前の変更を決め直したとみなす', ri.find((i) => i.mid === 'p1').status === 'replaced' && ri.find((i) => i.mid === 'p2').status === 'replaced', ri.map((i) => i.mid + ':' + i.status));
  /* 名簿だけ（出欠の無い日）は来た日に数えない */
  const rs = src(); rs.day['1'] = [{ d: '2026-10-05', s: '09:00', e: '16:00', b: true, roster: true, att: '' }, { d: '2026-10-07', s: '09:00', e: '16:00', b: true, roster: true, att: '' }];
  t('名簿だけで出欠の無い期間は実施を照らさない', one(rs, 'm1', 'daycare').exec.state === 'none');
  const rs2 = src(); rs2.day['1'] = [{ d: '2026-10-05', s: '', e: '', b: false, roster: true, att: 'absent' }, { d: '2026-10-07', s: '09:00', e: '16:00', b: true, roster: true, att: '' }];
  t('名簿にあっても出欠が「来た」でない曜日は来ていない', one(rs2, 'm1', 'daycare').exec.state === 'ng');
  /* 変更で元の予定が残っていれば反映されていない */
  const ch = src(); ch.meetings = [{ mid: 'c1', id: '4', held: '2026-09-01', conclusion: '通所介護を 木 9:00〜16:00 に変更 2026/9/1から' }];
  ch.plan.residents[2].events = [ev('d1', 3, 'daycare', '', '09:00', '16:00'), ev('d0', 0, 'daycare', '', '09:00', '16:00')];
  const ci = C.reflectItems(ch, MP, TODAY, { '4@2026-10-01': { d1: 700, d0: 700 } }).find((i) => i.mid === 'c1');
  t('変更の前の予定が残っていれば反映されていない', ci.plan.state === 'ng' && /変更の前の予定/.test(ci.plan.why), ci.plan);
  /* 週間計画にこの方がいない時の追加は反映されていない（材料が無い時は確かめられない） */
  const np = src(); np.meetings = [{ mid: 'n1', id: '9', held: '2026-09-01', conclusion: '通所介護を 月 9:00〜16:00 で追加 2026/9/1から' }];
  t('週間計画にこの方がいない時の追加は反映されていない', one(np, 'n1').status === 'ng' && /この方の予定がありません/.test(one(np, 'n1').plan.why));
  np.plan = null;
  t('週間計画の材料が無い時は確かめられない', one(np, 'n1').status === 'unknown');
  t('反映されていないと分かった変更は受け口へ送らない', C.reflectUnitsReq(C.reflectItems(ch, MP, TODAY, {}), ch).length === 0);
}

console.log('9. 本物の単位の計算（cs-units-calc.js・受け口と同じ部品）に実際の本文を通す');
{
  const CS = require(path.join(ROOT, 'cs-units-calc.js'));
  const items0 = C.reflectItems(src(), MP, TODAY, {});
  const reqs = C.reflectUnitsReq(items0, src());
  /* 受け口（handler.ts）と同じ形に直す: 介護度は共通 DB が番号から返す（ここでは架空の要介護2）・月の全部の日を1つの区切りに */
  const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return ym + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0'); };
  const unitsBy = {};
  reqs.forEach((q) => {
    const out = CS.compute({ ym: q.body.ym, asOf: q.body.asOf, rateMaster: null, office: null,
      residents: q.body.residents.map((r) => ({ id: r.id, events: r.events, copayRate: r.copayRate, welfareEquipUnits: r.welfareEquipUnits,
        spans: [{ from: q.body.ym + '-01', to: monthEnd(q.body.ym), level: '要介護2', src: 'cert' }] })) });
    Object.assign(unitsBy, C.reflectUnitsOf(out));
  });
  t('答えを reflectUnitsOf が読める（方×確かめる日ごとに予定の単位）', unitsBy['1@2026-11-01'] && unitsBy['1@2026-11-01'].a1 > 0 && unitsBy['1@2026-11-01'].a3 > 0, unitsBy);
  const it = C.reflectItems(src(), MP, TODAY, unitsBy).find((i) => i.mid === 'm1' && i.cand.serviceType === 'daycare');
  t('本物の単位で照らすと通所の追加は反映', it.status === 'ok', it.plan);
}

console.log('7. メニューの控え（menuDueSummary の refl）');
{
  const RS = [{ masterId: '1', active: true }];
  const o = C.menuDueSummary(RS, {}, TODAY, undefined, undefined, { n: 2, reasoned: 1 });
  t('refl と reflR だけを足す', o.refl === 2 && o.reflR === 1 && !('late' in o), o);
  t('渡さない・形が違う時は足さない', !('refl' in C.menuDueSummary(RS, {}, TODAY)) && !('refl' in C.menuDueSummary(RS, {}, TODAY, undefined, undefined, { n: -1, reasoned: 0 })) && !('refl' in C.menuDueSummary(RS, {}, TODAY, undefined, undefined, { n: 1 })));
}

console.log('\n' + (fail ? '✗ ' + fail + ' 件失敗 / ' : '✓ ') + pass + ' 件合格');
process.exit(fail ? 1 : 0);
