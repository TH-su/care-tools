/* 担当者会議の記録：期限を過ぎた会議の数と、月ごとの「期限内に開いた割合」（care-meeting-calc.js の lateSummary・dueEvents・monthlyOnTime・lateMap）の試験（2026-12-12 本人指示）
   実行: node check/unit/care_meeting_late_test.js
   守りたいこと:
     1. 期限を過ぎた数は次回の候補日（nextCandidates）と同じ数え方（選ぶ画面の行・方を開いた画面と食い違わない）
     2. 理由を記録しても数から外さない（そのうち理由あり・照会で代えたを別に数える）。退居した方は数えない
     3. 遅れの記録は決まった語だけを読み、形の違う行は捨てる（照会で代えたは照会の日が要る）
     4. 月ごとの割合は期限の日の月で数え、期限内・遅れて・まだ開いていない・照会で代えたを分ける。照会は割合に足さない
     5. 最初の確定した会議より前の期限・今日より先の期限・退去した日より後の期限は数えない。区分変更は1回を1件に数える
   7. 札の一覧（overdueOf）と月ごとの表（dueEvents）で、まだ開いていない期限の根拠と日がそろう（理由を記録した鍵が表にも効く）
     6. メニューの控えには人数だけを足す（形が違えば足さない）
   ★番号・日付はすべて架空。氏名は扱わない。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(process.env.CARE_MEETING_CALC || path.join(ROOT, 'care-meeting-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const J = (x) => JSON.stringify(x);

const TODAY = '2026-12-12';
// 架空の方
const A = { id: '1', active: true, hospitalized: false, careCertStart: '2026-04-01', careCertEnd: '2027-03-31', careChange: '', certStarts: ['2026-04-01'], stateLog: [], held: ['2026-03-20', '2026-05-01'] };   // 6か月の期限 2026-11-01 を過ぎた
const B = { id: '2', active: true, hospitalized: false, careCertStart: '2026-01-01', careCertEnd: '2026-12-31', careChange: '', certStarts: [], stateLog: [], held: ['2026-09-01'] };   // 期限はまだ（2026-12-31 の更新・2027-03-01 の6か月）
const Cq = { id: '3', active: false, hospitalized: false, careCertStart: '2025-01-01', careCertEnd: '2025-12-31', careChange: '', certStarts: [], stateLog: [], held: ['2025-01-10'] };   // 退居（数えない）
const D = { id: '4', active: true, hospitalized: false, careCertStart: '2026-10-01', careCertEnd: '2027-09-30', careChange: '', certStarts: [], stateLog: [], held: ['2026-08-01'] };   // 認定の更新 2026-09-30 を過ぎた

console.log('1. 期限を過ぎた数（次回の候補日と同じ数え方）');
{
  const s = C.lateSummary([A, B, Cq, D], [], TODAY);
  t('過ぎた方は2名（在籍の1と4）', s.n === 2 && J(s.list.map((p) => p.id)) === '["4","1"]', s);
  t('1の根拠は前回から6か月（期限 2026-11-01・41日過ぎ）', J(s.list[1].items.map((i) => [i.kind, i.date, i.left])) === J([['interval', '2026-11-01', -41]]), s.list[1]);
  t('4の根拠は認定の更新（期限 2026-09-30）', s.list[0].items[0].kind === 'cert' && s.list[0].items[0].date === '2026-09-30', s.list[0]);
  const nx = C.nextCandidates({ today: TODAY, meetings: A.held.map((d) => ({ heldDate: d, status: 'final' })), careCertStart: A.careCertStart, careCertEnd: A.careCertEnd, hospitalized: false });
  t('nextCandidates の過ぎた候補と同じ', J(nx.list.filter((c) => c.date && c.left < 0).map((c) => c.date)) === J(C.overdueOf(A, TODAY).map((c) => c.date)));
  t('入院中は6か月を数えない', C.lateSummary([Object.assign({}, A, { hospitalized: true })], [], TODAY).n === 0);
  const dis = Object.assign({}, B, { id: '5', stateLog: [{ field: 'hospitalized', ts: '2026-11-01T01:00:00.000Z', val: true }, { field: 'hospitalized', ts: '2026-11-20T01:00:00.000Z', val: false }] });
  const sd = C.lateSummary([dis], [], TODAY);
  t('退院した後に会議が無ければ退院の日が期限', sd.n === 1 && sd.list[0].items[0].kind === 'discharge' && sd.list[0].items[0].date === '2026-11-20', sd);
  const ch = Object.assign({}, B, { id: '6', careChange: '2026-11-10' });
  const sc = C.lateSummary([ch], [], TODAY);
  t('区分変更を記録した後に会議が無ければ区分変更の日が期限', sc.n === 1 && sc.list[0].items[0].kind === 'change' && sc.list[0].items[0].date === '2026-11-10', sc);
  t('形の違う材料は null・壊れた行は飛ばす', C.lateSummary(null, [], TODAY) === null && C.lateSummary([null, { id: {} }, A], [], TODAY).n === 1);
  t('今日の日付が違えば null', C.lateSummary([A], [], '2026/12/12') === null);
}

console.log('2. 理由を記録しても数から外さない');
{
  const recs = [{ id: '1', kind: 'interval', due: '2026-11-01', reason: 'family', alt: '', altDate: '' },
    { id: '4', kind: 'cert', due: '2026-09-30', reason: 'inquiry', alt: 'inquiry', altDate: '2026-10-05' }];
  const s = C.lateSummary([A, B, D], recs, TODAY);
  t('数は2名のまま', s.n === 2);
  t('理由の記録2名・照会で代えた1名', s.reasoned === 2 && s.inquiry === 1, s);
  t('記録は根拠と期限の日で結ぶ（ちがう期限には付かない）', C.lateSummary([A], [{ id: '1', kind: 'interval', due: '2026-10-31', reason: 'family' }], TODAY).reasoned === 0);
}

console.log('3. 遅れの記録の形');
{
  const m = C.lateMap([
    { id: '1', kind: 'cert', due: '2026-01-01', reason: 'hospital', alt: '', altDate: '' },
    { id: '2', kind: 'cert', due: '2026-01-01', reason: '自由な文', alt: '' },
    { id: '3', kind: 'six', due: '2026-01-01', reason: 'family' },
    { id: '4', kind: 'cert', due: '2026-02-30', reason: 'family' },
    { id: '5', kind: 'cert', due: '2026-01-01', reason: 'inquiry', alt: 'inquiry', altDate: '' },
    { id: '6', kind: 'cert', due: '2026-01-01', reason: 'family', alt: 'inquiry', altDate: '2026-01-03' },
    null, 'x'
  ]);
  t('決まった語・形の正しい行だけ', J(Object.keys(m).sort()) === J(['1|cert|2026-01-01', '6|cert|2026-01-01']), m);
  t('照会の日のある照会は残す', m['6|cert|2026-01-01'].alt === 'inquiry' && m['6|cert|2026-01-01'].altDate === '2026-01-03');
  t('理由の語は6つ', J(C.LATE_REASONS.map((r) => r.label)) === J(['入院中', 'ご家族の都合', '照会で代えた', 'ご本人の体調', '関係者の日程が合わない', 'その他']));
  t('危ない値も文字のまま扱う（鍵に入れても壊れない）', C.lateKey('<b>', 'cert', '2026-01-01') === '<b>|cert|2026-01-01');
}

console.log('4. 月ごとの「期限内に開いた割合」');
{
  // 6か月: 2025-01-10 → 2025-07-10 期限、次 2025-07-01（期限内）→ 2026-01-01 期限、次 2026-02-01（遅れ）→ 2026-08-01 期限、無い（まだ）
  const P = { id: '7', active: true, careCertStart: '', careCertEnd: '', held: ['2025-01-10', '2025-07-01', '2026-02-01'], stateLog: [] };
  const ev = C.dueEvents(P, TODAY);
  t('期限の並び', J(ev.map((e) => [e.kind, e.due, e.status])) === J([['interval', '2025-07-10', 'ontime'], ['interval', '2026-01-01', 'late'], ['interval', '2026-08-01', 'open']]), ev);
  const ms = C.monthlyOnTime([P], [{ id: '7', kind: 'interval', due: '2026-08-01', reason: 'inquiry', alt: 'inquiry', altDate: '2026-08-03' }], TODAY, 12);
  t('今月から12か月を新しい順', ms.length === 12 && ms[0].ym === '2026-12' && ms[11].ym === '2026-01');
  const by = Object.fromEntries(ms.map((m) => [m.ym, m]));
  t('2026-01 は遅れ1・割合0%', by['2026-01'].total === 1 && by['2026-01'].late === 1 && by['2026-01'].rate === 0, by['2026-01']);
  t('2026-08 はまだ1・照会で代えた1・割合0%（照会は足さない）', by['2026-08'].open === 1 && by['2026-08'].inquiry === 1 && by['2026-08'].rate === 0, by['2026-08']);
  t('期限の無い月は割合 null', by['2026-03'].total === 0 && by['2026-03'].rate === null);
  const ms24 = C.monthlyOnTime([P], [], TODAY, 24);
  t('24か月なら 2025-07 も入り期限内1で100%', ms24.find((m) => m.ym === '2025-07').rate === 100);
  t('割合は切り捨て（3つのうち1つ＝33%）', C.monthlyOnTime([
    { id: 'a', held: ['2026-01-01', '2026-06-30'] }, { id: 'b', held: ['2026-01-02', '2026-07-05'] }, { id: 'c', held: ['2026-01-03'] }
  ], [], TODAY, 12).find((m) => m.ym === '2026-07').rate === 33);
  t('形の違う材料は null', C.monthlyOnTime(null, [], TODAY) === null && C.monthlyOnTime([], [], 'x') === null);
}

console.log('5. 数えない期限');
{
  const P = { id: '8', careCertStart: '2025-04-01', careCertEnd: '2026-03-31', certStarts: ['2024-04-01', '2025-04-01'], held: ['2025-03-15', '2026-03-10'] };
  const ev = C.dueEvents(P, TODAY);
  t('最初の確定した会議より前の認定（2024-04-01）は数えない', !ev.some((e) => e.due === '2024-03-31'), ev);
  t('2025-04-01 の始まりは前日が期限・3/15 の会議で期限内', ev.some((e) => e.kind === 'cert' && e.due === '2025-03-31' && e.status === 'ontime'), ev);
  t('2026-04-01（終わりの翌日）の更新は 3/10 で期限内', ev.some((e) => e.kind === 'cert' && e.due === '2026-03-31' && e.status === 'ontime'), ev);
  t('今日より先の期限は数えない', ev.every((e) => e.due <= TODAY));
  const H = { id: '9', held: ['2026-01-10'], stateLog: [{ field: 'hospitalized', ts: '2026-06-20T01:00:00.000Z', val: true }, { field: 'hospitalized', ts: '2026-08-01T01:00:00.000Z', val: false }] };
  const eh = C.dueEvents(H, TODAY);
  /* 入院の期間の中に来た6か月も数える（一覧＝nextCandidates が退院の後に過ぎた期限として出すのとそろえる・反証レビュー 2026-12-12 で数えない形から改めた） */
  t('入院の期間の中に来た6か月（2026-07-10）も、一覧と同じく数える', eh.some((e) => e.kind === 'interval' && e.due === '2026-07-10' && e.status === 'open')
    && J(C.overdueOf(Object.assign({ active: true }, H), TODAY).map((c) => c.kind + '|' + c.date).sort()) === J(eh.map((e) => e.kind + '|' + e.due).sort()), eh);
  t('退院（2026-08-01）は数え、会議が無いのでまだ', eh.some((e) => e.kind === 'discharge' && e.due === '2026-08-01' && e.status === 'open'), eh);
  t('会議が1つも無い方は過去の期限を数えない', C.dueEvents({ id: 'x', careCertStart: '2026-01-01', held: [] }, TODAY).length === 0);
  const CC = { id: 'y', careCertStart: '2026-06-01', careCertEnd: '2027-05-31', careChange: '2026-05-20', held: ['2026-01-05', '2026-05-25'] };
  const ec = C.dueEvents(CC, TODAY);
  t('区分変更に合わせた始まりは認定の更新として数えず区分変更として数える', !ec.some((e) => e.kind === 'cert' && e.due === '2026-05-31') && ec.some((e) => e.kind === 'change' && e.due === '2026-05-20' && e.status === 'late'), ec);
}

console.log('5b. 退去・区分変更・退院の押し直し（反証レビュー 2026-12-12）');
{
  const L = { id: 'L', active: false, careCertStart: '2025-10-01', careCertEnd: '2026-09-30', held: ['2026-04-01'], leftDate: '2026-06-15' };
  const el = C.dueEvents(L, TODAY);
  t('退去した日より後の期限（認定の終わり 2026-09-30・6か月 2026-10-01）は数えない', el.every((e) => e.due <= '2026-06-15'), el);
  const ms = C.monthlyOnTime([L], [], TODAY, 12);
  t('退去した方の後の月の割合を下げない', ms.find((m) => m.ym === '2026-09').total === 0 && ms.find((m) => m.ym === '2026-10').total === 0);
  const L2 = { id: 'L2', active: false, careCertEnd: '2026-09-30', held: ['2026-04-01'] };
  t('退去の日が無い退去した方は、最後の確定した会議より後の期限を数えない', C.dueEvents(L2, TODAY).length === 0, C.dueEvents(L2, TODAY));
  t('退去した日までの期限は数える', C.dueEvents({ id: 'L3', active: false, held: ['2025-10-01'], leftDate: '2026-06-15' }, TODAY).some((e) => e.kind === 'interval' && e.due === '2026-04-01'));
  /* (a) 区分変更の後に更新が来ても、区分変更の会議を2件の遅れにしない */
  const A2 = { id: 'A2', careCertStart: '2026-04-01', careCertEnd: '2027-03-31', careChange: '2025-11-20', certStarts: ['2026-04-01'], changes: [{ at: '2025-11-20', start: '2025-11-01' }], held: ['2025-06-01', '2025-11-25', '2026-03-20'] };
  const ea = C.dueEvents(A2, TODAY);
  t('区分変更の期間の始まり（2025-11-01）は認定の更新として数えず、区分変更の1件だけ', !ea.some((e) => e.kind === 'cert' && e.due === '2025-10-31') && ea.filter((e) => e.kind === 'change').length === 1, ea);
  /* (b) 区分変更を記録した日が始まりの30日前より古く、その後に会議が無い時は、一覧と同じく区分変更だけ */
  const B2 = { id: 'B2', careCertStart: '2026-06-01', careCertEnd: '2027-05-31', careChange: '2026-04-15', changes: [{ at: '2026-04-15', start: '2026-06-01' }], held: ['2026-01-10'] };
  const eb = C.dueEvents(B2, TODAY).filter((e) => e.status === 'open');
  const ob = C.overdueOf(Object.assign({ active: true }, B2), TODAY);
  t('一覧に出ない認定の更新を表だけで数えない', !eb.some((e) => e.kind === 'cert') && eb.some((e) => e.kind === 'change') && !ob.some((c) => c.kind === 'cert'), [eb, ob]);
  /* (c) 区分変更が2回あっても、古い区分変更を認定の更新として数えない */
  const C2 = { id: 'C2', careCertStart: '2026-07-01', careCertEnd: '2027-06-30', careChange: '2026-06-20', certStarts: [], changes: [{ at: '2025-12-10', start: '2026-01-01' }, { at: '2026-06-20', start: '2026-07-01' }], held: ['2025-06-01', '2025-12-15', '2026-06-25'] };
  const ec = C.dueEvents(C2, TODAY);
  t('区分変更2回は区分変更2件（認定の更新に数えない）', ec.filter((e) => e.kind === 'change').length === 2 && !ec.some((e) => e.kind === 'cert' && (e.due === '2025-12-31' || e.due === '2026-06-30')), ec);
  /* 退院の押し直し: 一覧（hospitalState）と表で退院の日をそろえる */
  const R2 = { id: 'R2', active: true, held: ['2026-09-01'], stateLog: [{ field: 'hospitalized', ts: '2026-11-01T01:00:00.000Z', val: true }, { field: 'hospitalized', ts: '2026-11-20T01:00:00.000Z', val: false }, { field: 'hospitalized', ts: '2026-11-22T01:00:00.000Z', val: false }] };
  const or2 = C.overdueOf(R2, TODAY).filter((c) => c.kind === 'discharge').map((c) => c.date);
  const er2 = C.dueEvents(R2, TODAY).filter((e) => e.kind === 'discharge').map((e) => e.due);
  t('退院の押し直しでも、一覧と表の退院の日は同じ（いちばん新しい退院の日）', J(or2) === '["2026-11-22"]' && J(er2) === '["2026-11-22"]', [or2, er2]);
  const rec = [{ id: 'R2', kind: 'discharge', due: '2026-11-22', reason: 'inquiry', alt: 'inquiry', altDate: '2026-11-25' }];
  t('一覧で残した照会は、表の「照会で代えた」に入る', C.monthlyOnTime([R2], rec, TODAY, 1)[0].inquiry === 0 && C.monthlyOnTime([R2], rec, TODAY, 2)[1].inquiry === 1);
}

console.log('5c. 一覧と表がそろう（2回目の反証レビュー 2026-12-12）');
{
  /* 区分変更を記録した日より後に始まる期間で、間に会議が1回だけ: 一覧も表も認定の更新に数えない */
  const M1 = { id: 'M1', active: true, careCertStart: '2026-04-01', careCertEnd: '2027-03-31', careChange: '2026-03-20', changes: [{ at: '2026-03-20', start: '2026-04-01' }], held: ['2025-09-01', '2026-02-25'] };
  t('区分変更の行の始まりは、一覧でも認定の更新として過ぎた期限にしない', !C.overdueOf(M1, '2026-05-10').some((c) => c.kind === 'cert'), C.overdueOf(M1, '2026-05-10'));
  /* 在籍のまま古い退去日が残っている方は、表も止めない */
  const M2 = { id: 'M2', active: true, careCertStart: '2025-04-01', careCertEnd: '2026-03-31', leftDate: '2025-12-01', held: ['2025-06-01', '2026-02-01'] };
  const o2 = C.overdueOf(M2, TODAY).map((c) => c.kind + '|' + c.date).sort();
  const e2 = C.dueEvents(M2, TODAY).filter((e) => e.status === 'open').map((e) => e.kind + '|' + e.due).sort();
  t('在籍の方の古い退去日では表を止めない（一覧と同じ期限）', o2.length > 0 && J(o2) === J(e2), [o2, e2]);
  /* 区分変更を後で記録しても、期限内に開いた前の認定の更新を表から消さない（新しい形の答え） */
  const M3 = { id: 'M3', active: true, careCertStart: '2026-04-01', careCertEnd: '2027-03-31', careChange: '2026-09-01', certStarts: ['2026-04-01'], changes: [{ at: '2026-09-01', start: '' }], held: ['2025-10-01', '2026-03-20', '2026-09-20'] };
  t('期限内に開いた認定の更新は、後の区分変更で表から消えない', C.dueEvents(M3, TODAY).some((e) => e.kind === 'cert' && e.due === '2026-03-31' && e.status === 'ontime'), C.dueEvents(M3, TODAY));
  /* 今も入院中の方のまだ開いていない6か月は、一覧と同じく表でも数えない */
  const M4 = { id: 'M4', active: true, hospitalized: true, held: ['2026-01-10'], stateLog: [{ field: 'hospitalized', ts: '2026-11-01T01:00:00.000Z', val: true }] };
  t('今も入院中の方のまだ開いていない6か月は表でも数えない', !C.dueEvents(M4, TODAY).some((e) => e.kind === 'interval' && e.status === 'open') && C.overdueOf(M4, TODAY).length === 0);
  /* 架空の方を多数つくり、一覧（overdueOf）の過ぎた期限と、表（dueEvents）のまだ開いていない期限が同じ根拠・同じ日になることを確かめる */
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const day = (base, off) => { const d = new Date(Date.parse(base + 'T00:00:00Z') + off * 86400000); return d.toISOString().slice(0, 10); };
  let bad = [], cases = 0;
  for (let k = 0; k < 600; k++) {
    const held = [], first = day('2024-01-01', rnd(500));
    let cur = first; held.push(cur);
    for (let j = rnd(4); j > 0; j--) { cur = day(cur, 60 + rnd(260)); if (cur < TODAY) held.push(cur); }
    const start = rnd(4) ? day('2024-06-01', rnd(800)) : '';
    const end = start && rnd(5) ? day(start, 364 + rnd(400)) : '';
    let cc = '', changes = [];
    if (start && !rnd(3)) { cc = day(start, -rnd(60)); changes = [{ at: cc, start: start }]; }
    const log = [];
    if (!rnd(3)) { const a = day('2025-01-01', rnd(650)); log.push({ field: 'hospitalized', ts: a + 'T01:00:00.000Z', val: true }); if (rnd(3)) log.push({ field: 'hospitalized', ts: day(a, 5 + rnd(40)) + 'T01:00:00.000Z', val: false }); }
    const inH = log.length === 1 && log[0].ts.slice(0, 10) <= TODAY;
    const r = { id: 'P' + k, active: true, hospitalized: inH, careCertStart: start, careCertEnd: end, careChange: cc, certStarts: start ? [start] : [], changes, stateLog: log, held: held.filter((d) => d <= TODAY) };
    const o = C.overdueOf(r, TODAY).map((c) => c.kind + '|' + c.date).sort();
    const e = C.dueEvents(r, TODAY).filter((x) => x.status === 'open' && x.due < TODAY).map((x) => x.kind + '|' + x.due).sort();
    cases++;
    /* 一覧の過ぎた期限はすべて表のまだ開いていない期限にある（理由の鍵が表に効く） */
    if (!o.every((x) => e.indexOf(x) >= 0)) bad.push({ r, o, e });
  }
  t('架空の方 ' + cases + ' 人で、一覧の過ぎた期限は必ず表のまだ開いていない期限にある', bad.length === 0, bad.slice(0, 2));
}

console.log('6. メニューの控え');
{
  const rs = [{ masterId: '1', active: true }];
  const sm = { 1: { lastHeld: '2026-05-01' } };
  const o = C.menuDueSummary(rs, sm, TODAY, undefined, { n: 3, reasoned: 1 });
  t('late・lateR を足す', o.late === 3 && o.lateR === 1, o);
  t('渡さない時は足さない', !('late' in C.menuDueSummary(rs, sm, TODAY)));
  t('形が違えば足さない', !('late' in C.menuDueSummary(rs, sm, TODAY, undefined, { n: 1, reasoned: 2 })) && !('late' in C.menuDueSummary(rs, sm, TODAY, undefined, { n: -1, reasoned: 0 })) && !('late' in C.menuDueSummary(rs, sm, TODAY, undefined, { n: '3', reasoned: 0 })));
  t('控えに氏名・番号は入れない', !/"1"|masterId|name/.test(J(o)), o);
}

console.log('8. 期限内に開いた割合の一覧（A4 縦の紙・onTimeReport・2026-12-12 本人指示）');
{
  /* 架空の方 E: 期限内に開いた6か月・遅れた6か月・まだ開いていない6か月 */
  const E = { id: '8', active: true, hospitalized: false, careCertStart: '', careCertEnd: '', careChange: '', certStarts: [], stateLog: [], held: ['2025-09-01', '2026-02-20', '2026-09-10'] };
  const recs = [{ id: '8', kind: 'interval', due: '2026-08-20', reason: 'family', alt: 'inquiry', altDate: '2026-08-25' }];
  const r12 = C.onTimeReport([A, B, Cq, D, E], recs, TODAY, 12);
  const m12 = C.monthlyOnTime([A, B, Cq, D, E], recs, TODAY, 12);
  t('期間は今月を含めて12か月（2026-01-01 から今日まで）・月は古い順', r12.from === '2026-01-01' && r12.to === TODAY && r12.byMonth.length === 12 && r12.byMonth[0].ym === '2026-01' && r12.byMonth[11].ym === '2026-12', [r12.from, r12.byMonth.map((m) => m.ym)]);
  const sum = (k) => m12.reduce((a, m) => a + m[k], 0);
  t('合計は月ごとの表（monthlyOnTime）の合計とそろう', ['total', 'ontime', 'late', 'open', 'inquiry'].every((k) => r12[k] === sum(k)), [r12, sum('total')]);
  t('割合は期限内 ÷ 期限の数（小数を切り捨て）', r12.rate === Math.floor(r12.ontime * 100 / r12.total), r12);
  t('方ごとの行の数は期限の数とそろう', r12.people.reduce((a, p) => a + p.items.length, 0) === r12.total);
  const e = r12.people.find((p) => p.id === '8');
  t('Eは期限内（2026-02-20）・遅れて（2026-09-10・理由と照会の日つき）', e && J(e.items.map((i) => [i.label, i.due, i.held, i.statusLabel, i.reason, i.altDate])) === J([['前回から6か月', '2026-03-01', '2026-02-20', '期限内', '', ''], ['前回から6か月', '2026-08-20', '2026-09-10', '遅れて開いた', 'ご家族の都合', '2026-08-25']]), e);
  const d = r12.people.find((p) => p.id === '4');
  t('根拠の名前は 認定の更新・前回から6か月・退院・区分変更', C.dueKindLabel('cert') === '認定の更新' && C.dueKindLabel('interval') === '前回から6か月' && C.dueKindLabel('discharge') === '退院' && C.dueKindLabel('change') === '区分変更' && (!d || d.items.every((i) => i.label)));
  const r6 = C.onTimeReport([A, B, Cq, D, E], recs, TODAY, 6);
  t('6か月は 2026-07-01 から・期限は期間の中だけ', r6.from === '2026-07-01' && r6.byMonth.length === 6 && r6.people.every((p) => p.items.every((i) => i.due >= '2026-07-01' && i.due <= TODAY)), r6);
  t('6・12 以外の期間は6か月にする', C.onTimeReport([A], [], TODAY, 24).months === 6 && C.onTimeReport([A], [], TODAY).months === 6);
  t('期限内の行には遅れた理由・照会の日を出さない', r12.people.every((p) => p.items.every((i) => i.status !== 'ontime' || (!i.reason && !i.altDate))));
  t('氏名・居室は持たない（番号と日付と決まった語だけ）', !/name|room|居室/.test(J(r12)));
  t('期限が1件も無い時は割合を出さない（null）', C.onTimeReport([B], [], TODAY, 6).rate === null);
  t('形が違う材料は null', C.onTimeReport(null, [], TODAY, 6) === null && C.onTimeReport([], [], 'x', 6) === null);
}

console.log('\n' + (fail ? '✗ ' + fail + ' 件失敗 / ' : '✓ ') + pass + ' 件合格');
process.exit(fail ? 1 : 0);
