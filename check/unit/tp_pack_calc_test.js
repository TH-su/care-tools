/* tp_pack_calc_test.js — 個別機能訓練計画書の「書類一式」の並びと「あり／無し」（tp-pack-calc.js）の試験（2026-12-30 本人指示）
   守ること:
     A 期間（直近1年など）と、訓練の記録を読む区切り（1回200日までの口に収まる・すき間も重なりも無い）
     B 期間に掛かる期だけを古い順に並べる。期限どおりなら有るはずの期（計画書が無い期）も1行にする
     C 欠けている書類は「無し」（評価・説明の日・同意・居宅訪問）。評価の時期の前の期は「無し（評価の時期の前）」
     D 訓練の実施の記録の月ごとの回数。記録の無い月は「無し」、読めなかった月は「読めませんでした」（無しと取り違えない）
     E 綴じる順は 目次 → 期の古い順に計画書・評価 → 説明と同意の日・居宅訪問の記録 → 月ごとの回数
     F 欠けている書類の数の1行
   ★日付・文はすべて架空。
     node check/unit/tp_pack_calc_test.js */
'use strict';
const path = require('path');
const P = require(path.join(__dirname, '..', '..', 'tp-pack-calc.js'));

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
const day = (s) => Math.round(Date.parse(s + 'T00:00:00Z') / 86400000);
const due3 = (d) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 3); return x.toISOString().slice(0, 10); };
function plan(id, date, o) {
  return Object.assign({ planId: id, planDate: date, visitDate: '', status: 'reviewed',
    explained: { date: '', explainer: '' }, signature: { receivedOn: '', by: '' },
    shortAchievement: '', longAchievement: '', changes: '', issues: '' }, o || {});
}

console.log('A 期間と区切り');
{
  const r = P.rangeOf('y1', '2026-12-30');
  t('A1 直近1年＝1年前の月の初めの日から今日まで', r && r.from === '2025-12-01' && r.to === '2026-12-30' && r.label === '直近1年', r);
  const r6 = P.rangeOf('m6', '2026-08-31');
  t('A2 直近6か月（月の初めに寄せる）', r6 && r6.from === '2026-02-01' && r6.to === '2026-08-31', r6);
  const r2 = P.rangeOf('y2', '2026-03-01');
  t('A3 直近2年', r2 && r2.from === '2024-03-01', r2);
  t('A4 知らない鍵・日付でない今日は null', P.rangeOf('x', '2026-12-30') === null && P.rangeOf('y1', '2026-02-30') === null && P.rangeOf('y1', '') === null);
  const cs = P.chunksOf(r2 ? { from: '2024-03-02', to: '2026-03-01' } : null);
  let ok = cs.length >= 4 && cs[0].from === '2024-03-02' && cs[cs.length - 1].to === '2026-03-01';
  for (let i = 0; i < cs.length; i++) {
    if (day(cs[i].to) - day(cs[i].from) > 199) ok = false;                       /* 読む口の上限（200日）に収まる */
    if (i && day(cs[i].from) !== day(cs[i - 1].to) + 1) ok = false;              /* すき間も重なりも無い */
  }
  t('A5 区切りは200日以内・すき間も重なりも無く期間を覆う', ok, cs);
  t('A6 期間が無い・逆の時は区切り0', P.chunksOf(null).length === 0 && P.chunksOf({ from: '2026-02-01', to: '2026-01-01' }).length === 0);
  t('A7 選べる期間は3つで先頭が直近1年', P.RANGES.length === 3 && P.RANGES[0].k === 'y1' && P.RANGES[0].label === '直近1年');
}

console.log('B 期間に掛かる期');
const RANGE = { from: '2025-12-31', to: '2026-12-30' }, TODAY = '2026-12-30';
const p0 = plan('P0', '2025-06-01', { visitDate: '2025-05-28', changes: '架空の変化', explained: { date: '2025-06-01', explainer: '見本 職員' }, signature: { receivedOn: '2025-06-03', by: '長女' } });
const p1 = plan('P1', '2025-12-01', { visitDate: '2025-11-27', shortAchievement: '一部', explained: { date: '2025-12-02', explainer: '見本 職員' }, signature: { receivedOn: '2025-12-05', by: '長女' } });
const p2 = plan('P2', '2026-03-01', { explained: { date: '2026-03-01', explainer: '' } });
const p3 = plan('P3', '2026-09-01', { status: 'signed', visitDate: '2026-08-30' });
const p4 = plan('P4', '2026-12-01', { visitDate: '2026-11-28' });
const PLANS = [p0, p1, p2, p3, p4];
const TL = [
  { kind: 'plan', date: '2025-06-01', planId: 'P0' }, { kind: 'missing', date: '2025-09-01' },
  { kind: 'plan', date: '2025-12-01', planId: 'P1' }, { kind: 'plan', date: '2026-03-01', planId: 'P2' },
  { kind: 'missing', date: '2026-06-01' }, { kind: 'plan', date: '2026-09-01', planId: 'P3' }, { kind: 'plan', date: '2026-12-01', planId: 'P4' }
];
const E = P.entriesOf(PLANS, TL, RANGE, TODAY, due3);
{
  t('B1 期間より前に終わった期（P0・その後の未作成の期）は入れない', E.rows.length === 5 && E.rows[0].plan === p1, E.rows.map((r) => r.date));
  t('B2 古い順・計画書が無い期も1行', E.rows.map((r) => r.kind + ':' + r.date).join(',') === 'plan:2025-12-01,plan:2026-03-01,missing:2026-06-01,plan:2026-09-01,plan:2026-12-01');
  t('B3 期が受け持つ日は次の期の前の日まで・最後の期は終わりなし', E.rows[0].end === '2026-02-28' && E.rows[2].end === '2026-08-31' && E.rows[4].end === '');
  const E2 = P.entriesOf(PLANS, TL, { from: '2026-01-01', to: '2026-02-10' }, TODAY, due3);
  t('B4 期間より後に始まる期は入れない', E2.rows.length === 1 && E2.rows[0].plan === p1, E2.rows.map((r) => r.date));
  const E3 = P.entriesOf([plan('X', ''), p1], [{ kind: 'plan', date: '2025-12-01', planId: 'P1' }], RANGE, TODAY, due3);
  t('B5 作成日の入っていない計画は入れず、数を返す', E3.rows.length === 1 && E3.undated === 1, E3);
  const E4 = P.entriesOf([], [], RANGE, TODAY, due3);
  t('B6 計画が1つも無い方は0行', E4.rows.length === 0 && E4.undated === 0);
  const E5 = P.entriesOf([p1], [{ kind: 'plan', date: '2025-12-01', planId: 'ZZ' }, { kind: 'plan', date: '2026-03-01', planId: 'NONE' }], RANGE, TODAY, due3);
  t('B7 年表にあって計画の見つからない行は作らない（番号が違っても作成日が同じなら当てる）', E5.rows.length === 1 && E5.rows[0].plan === p1, E5.rows.length);
  const same = [plan('S1', '2026-03-01'), plan('S2', '2026-03-01', { changes: '架空' })];
  const E6 = P.entriesOf(same, [{ kind: 'plan', date: '2026-03-01', planId: 'S1' }, { kind: 'plan', date: '2026-03-01', planId: 'S2' }], RANGE, TODAY, due3);
  t('B8 同じ作成日の期が2つあっても、どちらも落とさず別の計画を当てる', E6.rows.length === 2 && E6.rows[0].plan === same[0] && E6.rows[1].plan === same[1]);
  t('B9 壊れた入力でも落ちない', P.entriesOf(null, null, null, '', null).rows.length === 0 && P.entriesOf([null, 3], [null, { kind: 'x', date: '2026-01-01' }], RANGE, TODAY).rows.length === 0);
}

console.log('C 欠けている書類は「無し」');
{
  const c = E.rows.map((r) => P.cellsOf(r));
  t('C1 そろっている期: あり・日付', c[0].plan === 'あり' && c[0].eval === 'あり' && c[0].explained === '2025/12/2' && c[0].signed === '2025/12/5' && c[0].visit === '2025/11/27' && c[0].explainer === '見本 職員' && c[0].signedBy === '長女', c[0]);
  t('C2 評価・同意・居宅訪問・説明者が無い期は「無し」', c[1].plan === 'あり' && c[1].eval === '無し' && c[1].signed === '無し' && c[1].visit === '無し' && c[1].explainer === '無し' && c[1].explained === '2026/3/1', c[1]);
  t('C3 計画書が無い期は全部「無し」・予定日を出す', c[2].plan === '無し' && c[2].eval === '無し' && c[2].explained === '無し' && c[2].signed === '無し' && c[2].visit === '無し' && /計画書が無い期（予定日 2026\/6\/1）/.test(c[2].period), c[2]);
  t('C4 状態だけ署名受領済で日付が無い期は、そう書く（日付を作らない）', /^受領済/.test(c[3].signed) && /無し/.test(c[3].signed) && c[3].explained === '無し', c[3]);
  t('C5 最後の期で次回の期限が先なら「無し（評価の時期の前）」', c[4].eval === '無し（評価の時期の前）' && E.rows[4].docs.evalWait === true, c[4]);
  const late = P.entriesOf([p4], [{ kind: 'plan', date: '2026-12-01', planId: 'P4' }], { from: '2026-12-01', to: '2027-03-01' }, '2027-03-01', due3);
  t('C6 最後の期でも次回の期限が来ていれば、ただの「無し」', P.cellsOf(late.rows[0]).eval === '無し' && late.rows[0].docs.evalWait === false);
  const f = P.cellsOf(E.rows[0], (d) => '和暦:' + d);
  t('C7 日付の書き方は渡した関数で（紙は和暦）', f.period === '和暦:2025-12-01 作成' && f.visit === '和暦:2025-11-27', f);
  t('C8 評価の有無は4つの欄のどれかに字があるか（空白だけは無し）', P.hasEval({ issues: '架空' }) && P.hasEval({ longAchievement: '達成' }) && !P.hasEval({ changes: ' 　' }) && !P.hasEval(null));
  const bad = P.entriesOf([plan('B', '2026-03-01', { visitDate: '3/1', explained: { date: 'x' }, signature: { receivedOn: '2026-13-01' } })], [{ kind: 'plan', date: '2026-03-01', planId: 'B' }], RANGE, TODAY, due3);
  const cb = P.cellsOf(bad.rows[0]);
  t('C9 日付の形でない値は「無し」（そのまま紙に出さない）', cb.visit === '無し' && cb.explained === '無し' && cb.signed === '無し', cb);
}

console.log('D 訓練の実施の記録の月ごとの回数');
{
  const rg = { from: '2026-01-15', to: '2026-04-10' };
  const ch = [
    { from: '2026-01-15', to: '2026-02-28', ok: true, sessions: [{ d: '2026-01-20', res: 'done' }, { d: '2026-01-27', res: 'partial' }, { d: '2026-01-29', res: 'cancelled' }, { d: '2026-01-10', res: 'done' }, { d: '2026-01-20', res: 'done' }] },
    { from: '2026-03-01', to: '2026-04-10', ok: true, sessions: [{ d: '2026-04-02', res: 'done' }, { d: '2026-04-03', res: 'zzz' }] }
  ];
  const m = P.monthTable(rg, ch);
  t('D1 月の並び（期間の月を全部）', m.map((r) => r.ym).join(',') === '2026-01,2026-02,2026-03,2026-04');
  t('D2 回数＝完了＋一部・中止は別・期間の外と同じ日の2件目と知らない結果は数えない', m[0].n === 2 && m[0].done === 1 && m[0].partial === 1 && m[0].cancelled === 1 && m[3].n === 1, m);
  t('D3 記録の無い月は「無し」', m[1].state === 'none' && P.monthText(m[1]) === '無し' && m[2].state === 'none');
  t('D4 字: 回数と中止', P.monthText(m[0]) === '2回（ほかに中止 1回）' && P.monthText(m[3]) === '1回');
  t('D5 期間に全部入っていない月は入っている日を添える', P.monthLabel(m[0]) === '2026年1月（1/15〜1/31）' && P.monthLabel(m[1]) === '2026年2月' && P.monthLabel(m[3]) === '2026年4月（4/1〜4/10）');
  const bad = P.monthTable(rg, [ch[0], { from: '2026-03-01', to: '2026-04-10', ok: false, why: 'EV_LOGIN' }]);
  t('D6 読めなかった区切りに掛かる月は「読めませんでした」（無しと取り違えない）', bad[0].state === 'has' && bad[1].state === 'none' && bad[2].state === 'unread' && bad[3].state === 'unread' && P.monthText(bad[2]) === '読めませんでした');
  const gap = P.monthTable(rg, [ch[0]]);
  t('D7 区切りが足りず覆われていない月も「読めませんでした」', gap[1].state === 'none' && gap[2].state === 'unread' && gap[3].state === 'unread', gap.map((r) => r.state));
  const none = P.monthTable(rg, []);
  t('D8 区切りが1つも無ければ全部「読めませんでした」', none.every((r) => r.state === 'unread'));
  const cut = P.monthTable(rg, [ch[0], { from: '2026-03-01', to: '2026-04-10', ok: true, sessions: [{ d: '2026-02-10', res: 'done' }] }]);
  t('D9 区切りの外の日付の記録は数えない', cut[1].state === 'none' && cut[1].n === 0);
  const only = P.monthTable({ from: '2026-05-01', to: '2026-05-31' }, [{ from: '2026-05-01', to: '2026-05-31', ok: true, sessions: [{ d: '2026-05-07', res: 'cancelled' }] }]);
  t('D10 中止だけの月は「無し」にしない（0回・中止1回）', only[0].state === 'has' && P.monthText(only[0]) === '0回（ほかに中止 1回）' && only[0].part === false);
  const y = P.monthTable(P.rangeOf('y1', '2026-12-30'), []);
  t('D11 直近1年は13の月（最初の月は丸ごと・今月だけ一部）', y.length === 13 && !y[0].part && y[12].part && !y[5].part, y.length);
  t('D12 壊れた入力でも落ちない', P.monthTable(null, null).length === 0 && P.monthTable(rg, [null, { ok: true }, { from: '2026-01-15', to: '2026-04-10', ok: true, sessions: [null, { d: 'x' }] }]).length === 4);
}

console.log('E 綴じる順');
{
  const o = P.orderOf(E.rows).map((x) => x.t + (x.i === undefined ? '' : x.i));
  t('E1 目次が1枚目・期の古い順に計画書とその期の評価・最後に一覧2枚', o.join(',') === 'toc,plan0,eval0,plan1,plan3,plan4,dates,months', o);
  t('E2 計画が無くても目次と一覧は出す', P.orderOf([]).map((x) => x.t).join(',') === 'toc,dates,months');
}

console.log('F 欠けている書類の数');
{
  const months = P.monthTable({ from: '2026-01-01', to: '2026-03-31' }, [{ from: '2026-01-01', to: '2026-02-28', ok: true, sessions: [{ d: '2026-01-05', res: 'done' }] }]);
  const l = P.lackOf(E.rows, months);
  t('F1 数え方', l.periods === 5 && l.plan === 1 && l.eval === 3 && l.wait === 1 && l.explained === 3 && l.signed === 3 && l.visit === 2 && l.month === 1 && l.unread === 1, l);
  const tx = P.lackText(l, 2);
  t('F2 1行の文', /「無し」の書類：計画書 1期・3か月ごとの評価 3期・説明の日 3期・同意（家族の署名） 3期・居宅訪問の記録 2期・訓練の実施の記録 1か月/.test(tx) && /評価の時期の前の期 1期/.test(tx) && /読めなかった月 1か月（無しとは数えていません）/.test(tx) && /作成日の入っていない計画 2件/.test(tx), tx);
  const full = P.entriesOf([p1], [{ kind: 'plan', date: '2025-12-01', planId: 'P1' }], { from: '2025-12-01', to: '2025-12-31' }, '2027-01-01', due3);
  const l2 = P.lackOf(full.rows, P.monthTable({ from: '2025-12-01', to: '2025-12-31' }, [{ from: '2025-12-01', to: '2025-12-31', ok: true, sessions: [{ d: '2025-12-08', res: 'done' }] }]));
  t('F3 全部そろえば「無し」の書類はありません', l2.total === 0 && P.lackText(l2, 0) === '「無し」の書類はありません', P.lackText(l2, 0));
  t('F4 期が1つも無い時は、計画書が無しと書く', /この期間に掛かる計画書は無し/.test(P.lackText(P.lackOf([], []), 0)));
}

console.log('G 反証レビューで見つかった場面（2026-12-30）');
{
  const pA = plan('A', '2026-10-01');
  const mt = P.monthTable(P.rangeOf('y1', '2026-12-30'), [{ from: '2025-12-01', to: '2026-12-30', ok: true, sessions: [{ d: '2026-10-08', res: 'done' }, { d: '2026-11-05', res: 'done' }] }], { first: '2026-10-01' });
  t('G1 最初の計画書より前の月は「無し」にせず、欠けに数えない', mt.slice(0, 10).every((r) => r.state === 'pre') && P.monthText(mt[0]) === '—（最初の計画書の前）' && mt[10].state === 'has', mt.map((r) => r.state));
  const lk = P.lackOf(P.entriesOf([pA], [{ kind: 'plan', date: '2026-10-01', planId: 'A' }], P.rangeOf('y1', '2026-12-30'), '2026-12-30', due3).rows, mt);
  t('G2 終わっていない今月の「無し」は表に出すが、欠けには数えない', mt[12].state === 'none' && mt[12].part && P.monthText(mt[12]) === '無し' && lk.month === 0, lk);
  const pre = P.monthTable({ from: '2026-01-01', to: '2026-02-28' }, [{ from: '2026-01-01', to: '2026-02-28', ok: true, sessions: [{ d: '2026-01-08', res: 'done' }] }], { first: '2026-06-01' });
  t('G3 計画書より前でも記録がある月は回数を出す', pre[0].state === 'has' && pre[1].state === 'pre', pre.map((r) => r.state));
  const unr = P.monthTable({ from: '2026-01-01', to: '2026-01-31' }, [], { first: '2026-06-01' });
  t('G4 読めなかった月は、計画書より前でも「読めませんでした」のまま', unr[0].state === 'unread');
  const old = [plan('O', '2024-01-10')], tlO = [{ kind: 'plan', date: '2024-01-10', planId: 'O' }, { kind: 'missing', date: '2024-04-10' }];
  const st = P.entriesOf(old, tlO, P.rangeOf('y1', '2026-12-30'), '2026-12-30', due3, '2024-06-30');
  const noSt = P.entriesOf(old, tlO, P.rangeOf('y1', '2026-12-30'), '2026-12-30', due3, '');
  t('G5 計画の作成を止めた方の古い期は、止めた後の期間に入れない（止めていなければ入る）', st.rows.length === 0 && noSt.rows.length === 1 && noSt.rows[0].kind === 'missing', [st.rows.length, noSt.rows.length]);
  const post = P.monthTable({ from: '2024-06-01', to: '2024-08-31' }, [{ from: '2024-06-01', to: '2024-08-31', ok: true, sessions: [{ d: '2024-06-06', res: 'done' }] }], { first: '2024-01-10', stopEnd: '2024-06-30' });
  t('G6 止めた後の月は「—（計画の作成を止めた後）」で欠けに数えない', post[0].state === 'has' && post[1].state === 'post' && P.monthText(post[2]) === '—（計画の作成を止めた後）' && P.lackOf([], post).month === 0, post.map((r) => r.state));
  const fut = P.entriesOf([plan('N', '2026-11-01'), plan('F', '2027-01-05')], [{ kind: 'plan', date: '2026-11-01', planId: 'N' }, { kind: 'plan', date: '2027-01-05', planId: 'F' }], P.rangeOf('y1', '2026-12-30'), '2026-12-30', due3);
  t('G7 先の日付の計画が後ろにあっても、期限の前の期は「評価の時期の前」', fut.rows.length === 1 && fut.rows[0].docs.evalWait === true, fut.rows.map((r) => r.docs.evalWait));
}

console.log('\n' + pass + ' 件成功・' + fail + ' 件失敗');
process.exit(fail ? 1 : 0);
