/* 勤怠管理の「シフトの読み込みで変わった予定」（kintai-sched-hist.js）の純関数の試験（2026-12-17 新設・本人指示）
   実行: node check/unit/kintai_sched_hist_test.js（TZ=UTC と TZ=Asia/Tokyo のどちらでも同じ結果になること）
   守りたいこと:
     1. 1行の言い方: 「早 7:00〜16:00（休憩60分）」「有休 8時間」「予定なし」・日本時間・日をまたぐ終わりは「翌8:00」
     2. 1日の前後の比べ: 予定の時間（終わり−始まり−休憩）が短くなった日は short（メモの文）・短くなった分を有休で埋めた日は covered・
        休みになった・無くなった・増えた・長くなった・有休の分
     3. 読み込みの回（at と by が同じ）ごとのまとめ・新しい回から・回の中は日と職員の順
     4. 全部が「予定なし→あり」で、どの行の暦の月にも前の記録が無い回（候補）が合わせて20件を超えると「初めての取り込み」（first）・
        20件ちょうどは違う・1件でも前のある行が混ざれば違う・同じ暦の月に前の回がある（月の途中で職員を足した）回は違う・
        読みきれなかった（more）時は付けない・締め日が15日の月分は1回の読み込みが暦の月ごとの2つの回に分かれても両方 first
     5. 帯の件数（見た印 seen より大きい id・初めての取り込みの回は数えない・自動の反映の回は数える）・「新」の札・最大の id
     6. 崩れた値（null・壊れた日付・知らない kind・配列でない before・読めない時刻）でも例外を出さない
     7. 画面の読み込み（kintai.html が kintai.js の前に読む・preload・公開の許可・kintai.js がこの部品を使う所）
   ★職員は架空の番号だけ（sX01 など）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const H = require(process.env.KINTAI_SCHED_HIST || path.join(ROOT, 'kintai-sched-hist.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }
function noThrow(n, f) { try { f(); t(n, true); } catch (e) { t(n, false, String(e && e.stack || e)); } }

/* 日本時間の時刻（DB の to_jsonb と同じく UTC の +00:00 で書く） */
const iso = (d, hm, addDay) => {
  const [h, m] = hm.split(':').map(Number);
  const ms = Date.parse(d + 'T00:00:00Z') + (addDay ? 86400000 : 0) + (h * 60 + m) * 60000 - 9 * 3600000;
  return new Date(ms).toISOString().replace('.000Z', '+00:00');
};
const W = (d, s, e, br, sym, seq, nextDay) => ({ seq: seq || 0, kind: 'work', symbol: sym === undefined ? '早' : sym, start_at: iso(d, s), end_at: iso(d, e, nextDay), break_min: br, paid_min: 0, office: 'facility' });
const N = (d) => ({ seq: 0, kind: 'night', symbol: '夜', start_at: iso(d, '21:00'), end_at: iso(d, '07:00', true), break_min: 120, paid_min: 0, office: 'facility' });
const P = (min, sym) => ({ seq: 1, kind: 'paid', symbol: sym === undefined ? '有' : sym, start_at: null, end_at: null, break_min: 0, paid_min: min, office: null });

console.log('1. 1行の言い方');
t('勤務: 早 7:00〜16:00（休憩60分）', H.rowText(W('2026-11-03', '07:00', '16:00', 60), '2026-11-03') === '早 7:00〜16:00（休憩60分）', H.rowText(W('2026-11-03', '07:00', '16:00', 60), '2026-11-03'));
t('休憩0は書かない: 早 7:00〜12:00', H.rowText(W('2026-11-03', '07:00', '12:00', 0), '2026-11-03') === '早 7:00〜12:00');
t('有休: 有 有休 8時間（記号つき）', H.rowText(P(480), '2026-11-03') === '有 有休 8時間', H.rowText(P(480), '2026-11-03'));
t('有休: 記号が無ければ 有休 4時間30分', H.rowText(P(270, ''), '2026-11-03') === '有休 4時間30分', H.rowText(P(270, ''), '2026-11-03'));
t('夜勤: 夜 21:00〜翌7:00（休憩120分）', H.rowText(N('2026-11-03'), '2026-11-03') === '夜 21:00〜翌7:00（休憩120分）', H.rowText(N('2026-11-03'), '2026-11-03'));
t('日をまたぐ終わり: 翌8:00', H.rowText(W('2026-11-03', '22:00', '08:00', 0, '遅', 0, true), '2026-11-03') === '遅 22:00〜翌8:00');
t('日本時間の0時台（UTC では前の日）も日付をずらさない', H.rowText(W('2026-11-03', '00:30', '05:00', 0, '深'), '2026-11-03') === '深 0:30〜5:00');
t('予定なし（空・null・配列でない）', H.dayText([], '2026-11-03') === '予定なし' && H.dayText(null, '2026-11-03') === '予定なし' && H.dayText({ a: 1 }, '2026-11-03') === '予定なし');
t('1日に2行は seq の順で ／ でつなぐ', H.dayText([W('2026-11-03', '13:00', '17:00', 0, '後', 1), W('2026-11-03', '08:00', '12:00', 0, '前', 0)], '2026-11-03') === '前 8:00〜12:00／後 13:00〜17:00');
t('記号が無い勤務は「勤務」', H.rowText(W('2026-11-03', '09:00', '18:00', 60, ''), '2026-11-03') === '勤務 9:00〜18:00（休憩60分）');
t('小数の秒が6桁の時刻も読める', H.rowText({ kind: 'work', symbol: '早', start_at: '2026-11-02T22:00:00.123456+00:00', end_at: '2026-11-03T07:00:00+00:00', break_min: 60 }, '2026-11-03') === '早 7:00〜16:00（休憩60分）');

console.log('2. 1日の前後の比べ');
const D = '2026-11-03';
let c = H.compareDay([W(D, '07:00', '16:00', 60)], [W(D, '07:00', '12:00', 0)], D);
t('7-16 → 7-12 は short（予定の時間 480 → 300）', c.mark === 'short' && c.short && c.beforeMin === 480 && c.afterMin === 300, c);
t('short のメモは決まった文', c.note === '予定が短くなりました。早退・有休の分は有休や休暇を入れてください');
c = H.compareDay([W(D, '07:00', '16:00', 60)], [W(D, '07:00', '12:00', 0), P(240)], D);
t('7-16 → 7-12＋有休4時間は covered（短くなった3時間を有休4時間で埋めている・short にしない）', c.mark === 'covered' && !c.short && c.after === '早 7:00〜12:00／有 有休 4時間', c);
t('covered のメモは「早退の分は有休になっています」', c.note === '早退の分は有休になっています');
c = H.compareDay([W(D, '07:00', '16:00', 60)], [W(D, '07:00', '12:00', 0), P(180)], D);
t('有休がちょうど短くなった分（3時間）でも covered', c.mark === 'covered', c);
c = H.compareDay([W(D, '07:00', '16:00', 60)], [W(D, '07:00', '12:00', 0), P(60)], D);
t('有休が足りない（1時間）時は short（今の文）', c.mark === 'short' && c.short && c.note === '予定が短くなりました。早退・有休の分は有休や休暇を入れてください', c);
c = H.compareDay([W(D, '07:00', '16:00', 60), P(120)], [W(D, '07:00', '12:00', 0), P(240)], D);
t('前にも有休がある時は増えた分（2時間）で比べる（足りないので short）', c.mark === 'short', c);
c = H.compareDay([W(D, '07:00', '16:00', 60)], [P(480)], D);
t('勤務 → 1日の有休（有休の分が前の予定の時間以上）は paidday（この日は有休になっています）', c.mark === 'paidday' && !c.short && c.note === 'この日は有休になっています', c);
c = H.compareDay([W(D, '07:00', '16:00', 60)], [P(240)], D);
t('勤務 → 有休だけでも有休の分が足りない日は off のまま（休みになりました）', c.mark === 'off' && !c.short && c.note === '休みになりました', c);
c = H.compareDay([W(D, '07:00', '16:00', 60)], [{ seq: 0, kind: 'work', symbol: '休', start_at: null, end_at: null, break_min: 0, paid_min: 0 }], D);
t('勤務 → 休み（時刻なし・有休なし）は off のまま', c.mark === 'off', c);
c = H.compareDay([W(D, '07:00', '16:00', 60)], [], D);
t('勤務 → 予定なしは gone', c.mark === 'gone' && c.after === '予定なし', c);
c = H.compareDay([], [N(D)], D);
t('予定なし → 夜勤は added', c.mark === 'added' && c.before === '予定なし', c);
c = H.compareDay([W(D, '09:00', '15:00', 0)], [W(D, '09:00', '18:00', 60)], D);
t('9-15 → 9-18（休憩60）は longer', c.mark === 'longer', c);
c = H.compareDay([P(480)], [P(240)], D);
t('有休 8時間 → 4時間は paid', c.mark === 'paid', c);
c = H.compareDay([W(D, '07:00', '16:00', 60, '早')], [W(D, '07:00', '16:00', 60, '日')], D);
t('記号だけの違いは change', c.mark === 'change' && c.before !== c.after, c);
c = H.compareDay([W(D, '07:00', '16:00', 60)], [W(D, '07:00', '16:00', 90)], D);
t('休憩が増えて短くなった日も short', c.mark === 'short', c);

console.log('3・4. 読み込みの回のまとめと初めての取り込み');
const A1 = '2026-11-20T01:00:00.123456+00:00', A2 = '2026-11-25T03:30:00+00:00';
const row = (id, at, by, sid, d, before, after) => ({ id, at, by, staff_id: sid, work_date: d, before, after });
let rows = [];
for (let i = 1; i <= 25; i++) rows.push(row(i, A1, 'auto', 'sX0' + (i % 5), '2026-11-' + String(i).padStart(2, '0'), [], [W('2026-11-' + String(i).padStart(2, '0'), '07:00', '16:00', 60)]));
rows.push(row(100, A2, 'office@example.invalid', 'sX02', '2026-11-03', [W(D, '07:00', '16:00', 60)], [W(D, '07:00', '12:00', 0)]));
rows.push(row(101, A2, 'office@example.invalid', 'sX01', '2026-11-03', [W(D, '07:00', '16:00', 60)], [P(480)]));
rows.push(row(102, A2, 'other@example.invalid', 'sX01', '2026-11-04', [], [W('2026-11-04', '07:00', '16:00', 60)]));
let g = H.groups(rows);
t('回は3つ（at と by の組）', g.length === 3, g.map((x) => [x.at, x.by, x.items.length]));
t('新しい回から（A2 の2つが先・A1 が最後）', g[0].atMs >= g[1].atMs && g[2].at === A1);
const gOff = g.find((x) => x.by === 'office@example.invalid');
t('回の中は日・職員の順', gOff.items.map((r) => r.staff_id).join(',') === 'sX01,sX02');
t('回の short の数', gOff.shortN === 1 && gOff.items.find((r) => r.staff_id === 'sX02').short === true);
t('25件が全部「予定なし→あり」の回は first', g[2].first === true && g[2].items.length === 25 && g[2].auto === true);
t('読みきれなかった（more）時は first を付けない', H.groups(rows, { more: true }).every((x) => x.first === false));
t('回の最大の id', gOff.maxId === 101 && g[2].maxId === 25);
{
  /* 月の途中で職員を足した回: 前の回（1件）の後に、新しい職員の22日分が全部「予定なし→あり」で入った回はまとめない */
  const rr = [row(1, A1, 'auto', 'sX01', '2026-11-01', [], [W('2026-11-01', '07:00', '16:00', 60)])];
  for (let i = 1; i <= 22; i++) rr.push(row(10 + i, A2, 'auto', 'sX09', '2026-11-' + String(i).padStart(2, '0'), [], [W('2026-11-' + String(i).padStart(2, '0'), '07:00', '16:00', 60)]));
  const gg = H.groups(rr);
  t('前の回がある回（月の途中で職員を足した）は first でない', gg[0].items.length === 22 && gg[0].first === false, gg.map((x) => [x.items.length, x.first]));
}
{
  /* 締め日が15日の月分（11/16〜12/15）: 画面は暦の月ごとに入れ替えるので、1回の読み込みが 11/16〜30 の回と 12/1〜15 の回に分かれる（at が数秒違う） */
  const T1 = '2026-11-20T01:00:00+00:00', T2 = '2026-11-20T01:00:02+00:00', T3 = '2026-11-25T01:00:00+00:00';
  const rr = [];
  let id = 1;
  for (const sid of ['sX01', 'sX02']) {
    for (let i = 16; i <= 30; i++) { const d = '2026-11-' + i; rr.push(row(id++, T1, 'auto', sid, d, [], [W(d, '07:00', '16:00', 60)])); }
    for (let i = 1; i <= 15; i++) { const d = '2026-12-' + String(i).padStart(2, '0'); rr.push(row(id++, T2, 'auto', sid, d, [], [W(d, '07:00', '16:00', 60)])); }
  }
  let gg = H.groups(rr);
  t('締め日15日: 2つの回（11月分の日と12月分の日）がどちらも first', gg.length === 2 && gg.every((x) => x.first === true), gg.map((x) => [x.at, x.items.length, x.first]));
  t('締め日15日: 帯の件数は 0', H.countUnseen(gg, 0) === 0);
  /* 1人だけの小さい施設（11月 15件・12月 15件）でも、合わせて20件を超えれば両方 first */
  gg = H.groups(rr.filter((r) => r.staff_id === 'sX01'));
  t('締め日15日・1人（15件＋15件）: 合わせて20件を超えるので両方 first', gg.every((x) => x.first === true) && H.countUnseen(gg, 0) === 0, gg.map((x) => [x.items.length, x.first]));
  /* その後に12月分の1日を変えた回は、12月に前の記録があるので first でなく、帯に数える */
  rr.push(row(500, T3, 'o@example.invalid', 'sX01', '2026-12-03', [W('2026-12-03', '07:00', '16:00', 60)], [W('2026-12-03', '07:00', '12:00', 0)]));
  gg = H.groups(rr);
  t('締め日15日: 後の変わりは first でなく帯に1件', gg[0].first === false && H.countUnseen(gg, 0) === 1, gg.map((x) => [x.items.length, x.first]));
  /* 後の回で、前の記録の無い暦の月（1月）に新しい職員の行だけが入っても、前の回の暦の月（12月）が混ざれば first でない */
  rr.push(row(501, T3, 'o@example.invalid', 'sX09', '2026-12-04', [], [W('2026-12-04', '07:00', '16:00', 60)]));
  gg = H.groups(rr);
  t('同じ暦の月に前の記録がある行が混ざる回は first でない', gg[0].first === false, gg.map((x) => [x.items.length, x.first]));
}
t('2件の回は first でない', gOff.first === false);
rows = []; for (let i = 1; i <= 20; i++) rows.push(row(i, A1, 'auto', 'sX01', '2026-11-' + String(i).padStart(2, '0'), [], [W('2026-11-01', '07:00', '16:00', 60)]));
t('20件ちょうどは first でない（20件を超える回だけ）', H.groups(rows)[0].first === false);
rows.push(row(21, A1, 'auto', 'sX01', '2026-11-21', [], [W('2026-11-21', '07:00', '16:00', 60)]));
t('21件で first', H.groups(rows)[0].first === true);
rows.push(row(22, A1, 'auto', 'sX02', '2026-11-21', [W('2026-11-21', '07:00', '16:00', 60)], [W('2026-11-21', '07:00', '12:00', 0)]));
t('前のある行が1件でも混ざれば first でない', H.groups(rows)[0].first === false);

console.log('5. 帯の件数');
g = H.groups([...Array.from({ length: 25 }, (_, i) => row(i + 1, A1, 'auto', 'sX01', '2026-11-' + String(i + 1).padStart(2, '0'), [], [W(D, '07:00', '16:00', 60)])),
  row(100, A2, 'o@example.invalid', 'sX02', D, [W(D, '07:00', '16:00', 60)], [W(D, '07:00', '12:00', 0)]),
  row(101, A2, 'o@example.invalid', 'sX03', D, [W(D, '07:00', '16:00', 60)], [W(D, '07:00', '12:00', 0)])]);
t('見た印 0 なら、初めての取り込みの回を除いた2件', H.countUnseen(g, 0) === 2);
t('見た印 100 なら1件（101 だけ）', H.countUnseen(g, 100) === 1);
t('見た印 101 なら0', H.countUnseen(g, 101) === 0);
t('見た印が読めない（null・NaN・負・文字）時は0', H.countUnseen(g, null) === 0 && H.countUnseen(g, NaN) === 0 && H.countUnseen(g, -1) === 0 && H.countUnseen(g, 'x') === 0 && H.countUnseen(null, 0) === 0);
t('自動の反映（auto）の回も数える', H.countUnseen(H.groups([row(5, A2, 'auto', 'sX02', D, [W(D, '07:00', '16:00', 60)], [W(D, '07:00', '12:00', 0)])]), 0) === 1);
t('「新」の札: 見た印より新しい回に付き、初めての取り込みの回には付かない', H.unseen(g[0], 0) === true && H.unseen(g[0], 101) === false && H.unseen(g[1], 0) === false && g[1].first === true && H.unseen(g[0], null) === false);
t('最大の id（初めての取り込みの回も含む）', H.maxId(g) === 101 && H.maxId([]) === 0 && H.maxId(null) === 0);
t('id が正の整数でない行は 0（帯に数えない）', H.normRow({ id: 'x', staff_id: 'sX01', work_date: D, at: A1, before: [], after: [] }).id === 0 && H.normRow({ id: '12', staff_id: 'sX01', work_date: D, at: A1, before: [], after: [] }).id === 12);
t('日時の言い方（日本時間）', H.atText(Date.parse('2026-11-25T03:30:00Z')) === '2026/11/25 12:30');
t('した人の言い方（auto はシフトの自動の反映）', H.byText('auto') === 'シフトの自動の反映' && H.byText('auto:shift-sync') === 'シフトの自動の反映' && H.byText('') === 'シフトの自動の反映' && H.byText('o@example.invalid') === 'o@example.invalid');

console.log('6. 崩れた値でも例外を出さない');
const BAD = [null, undefined, 0, 'x', [], {}, { staff_id: 1 }, { staff_id: 'sX01', work_date: '2026-13-45', at: A1 }, { staff_id: 'sX01', work_date: '2026-02-30', at: A1 },
  { staff_id: 'sX01', work_date: D, at: 'きのう' }, { staff_id: 'sX01', work_date: D, at: A1, before: 'not array', after: { kind: 'work' } },
  { staff_id: 'sX01', work_date: D, at: A1, before: [null, 1, 'x', { kind: 'zzz', start_at: 'bad', end_at: 5, break_min: 'a', paid_min: null }], after: [{ kind: 'night', start_at: A1, end_at: null }] }];
noThrow('groups は崩れた行を捨てて例外を出さない', () => {
  const gg = H.groups(BAD);
  if (gg.length !== 1 || gg[0].items.length !== 2) throw new Error('読めた行は2つのはず: ' + JSON.stringify(gg.map((x) => x.items.length)));
});
noThrow('groups に配列でない物', () => { H.groups(null); H.groups('x'); H.groups({ length: 3 }); });
noThrow('rowText・dayText・compareDay に崩れた値', () => {
  [null, undefined, 1, 'x', [], {}, { kind: 'zzz' }, { kind: 'work', start_at: 'bad', end_at: 'bad' }, { kind: 'paid', paid_min: 'x' }].forEach((r) => { H.rowText(r, D); H.rowText(r, null); });
  [null, 'x', [null], [{}], { a: 1 }].forEach((a) => { H.dayText(a, D); H.compareDay(a, a, 'bad'); H.minutes(a); });
});
t('知らない kind は「予定」と出す（例外にしない）', H.rowText({ kind: 'zzz', symbol: '', start_at: iso(D, '09:00'), end_at: iso(D, '10:00'), break_min: 0 }, D) === '予定 9:00〜10:00');
t('時刻が無い知らない kind は種類が分からないと出す', H.rowText({ kind: 'zzz' }, D) === '予定（種類が分かりません）');
t('読めない時刻は ?', H.rowText({ kind: 'work', symbol: '早', start_at: 'bad', end_at: iso(D, '16:00'), break_min: 0 }, D) === '早 ?〜16:00');
t('normRow は壊れた日付（2026-02-30）を捨てる', H.normRow({ staff_id: 'sX01', work_date: '2026-02-30', at: A1, before: [], after: [] }) === null);
t('normRow は読めない at を捨てる', H.normRow({ staff_id: 'sX01', work_date: D, at: 'x', before: [], after: [] }) === null);

console.log('7. 画面の読み込み');
const HTML = fs.readFileSync(path.join(ROOT, 'kintai.html'), 'utf8');
const JS = fs.readFileSync(path.join(ROOT, 'kintai.js'), 'utf8');
const iS = HTML.indexOf('<script src="kintai-sched-hist.js?v=2026-12-17"></script>'), iK = HTML.search(/<script src="kintai\.js\?v=/);
t('kintai.html が kintai-sched-hist.js?v=2026-12-17 を kintai.js の前に読む', iS > 0 && iK > iS);
t('preload にも同じ版がある', HTML.indexOf('<link rel="preload" as="script" href="kintai-sched-hist.js?v=2026-12-17">') > 0);
t('公開の許可（.gitignore の !/kintai-sched-hist.js）', /^!\/kintai-sched-hist\.js$/m.test(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8')));
t('kintai.js は読む口 kintai_sched_hist_get を呼び、部品 window.KintaiSchedHist を使う', JS.indexOf("rpc('kintai_sched_hist_get'") > 0 && JS.indexOf('window.KintaiSchedHist') > 0);
t('kintai.js は関数が無い時（noDb）に知らせ（note）を出さない', /if \(noDb\(e\)\) \{ shhNoDb = true;/.test(JS));
t('kintai.js は開いている月分の見た印をサーバーへ送り（kintai_sched_hist_seen_put の p_ym）、端末の時計で比べない（shhSince・countSince を使わない）',
  JS.indexOf("var sym = st.ym, prev = shhSent[sym];") > 0 && JS.indexOf("rpc('kintai_sched_hist_seen_put', { p_ym: sym, p_id: mx })") > 0 && JS.indexOf('shhSince') < 0 && JS.indexOf('countSince') < 0);
t('kintai.js は月の読み込みのたびに読む（loadShh() を条件なしで呼ぶ）', /\n      loadShh\(\);/.test(JS));
t('帯とカードは紙に出さない（no-print）', /<div class="band warn no-print" role="status">シフトを読み込み直したところ、/.test(JS) && /<div class="cd no-print" id="g-shist">/.test(JS));
t('帯の文とボタン', JS.indexOf('件の予定が変わりました。') > 0 && JS.indexOf('>変わった予定を見る</button>') > 0);
t('カードは「直しの履歴」のカードの前', JS.indexOf('shistHtml()') > 0 && JS.indexOf('shistHtml()') < JS.indexOf('<div class="cd pr-edits-cd">'));
t('新しい部品は console.log を使わない', fs.readFileSync(path.join(ROOT, 'kintai-sched-hist.js'), 'utf8').indexOf('console.log') < 0);

console.log('\n' + (fail ? '✗' : '✓') + ' kintai_sched_hist_test: ' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
