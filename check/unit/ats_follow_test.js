/* ats_follow_test.js — 採用管理の定着面談（入職から1か月・3か月・2026-12-12 本人指示）の純関数の試験
   実行: node check/unit/ats_follow_test.js（環境変数 ATS_CALC で別の版を当てられる）
   守りたいこと:
     1. 予定は入職日から数えるだけ（＋1か月・＋3か月・月末は丸める）。対象は職員IDのある入職完了の方だけ（取り込みの過去の採用者は外す）
     2. 状態: 記録あり＝済み／期限より前に退職＝不要／始めた日より前の期限＝対象外／期限を過ぎた／今日から14日以内＝期限が近い／予定
     3. メニューの札に残すのは、まだの面談の期日だけ（氏名・番号なし・500件まで）
     4. 実施率: 期限が来た面談のうち済みの割合。退職を確かめられない方は「確かめられない」に分ける。集計（sourceYield）の行と合計に足す
     5. 記録の確かめ（面談の日・4項目・所見200字）と、聞いてはいけない事項に当たりそうな語の確かめ
   ★日付・番号はすべて架空。氏名は使わない。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(process.env.ATS_CALC || path.join(ROOT, 'ats-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const J = JSON.stringify;

const TODAY = '2027-03-10';
const ap = (id, start, extra) => Object.assign({ id, stage: 'hired', staff_id: 'S-' + id, start_on: start, sources: ['Indeed'], received_on: '2026-12-01' }, extra || {});
const rec = (id, kind, held) => ({ id: 'r-' + id + kind, applicantId: id, kind, heldOn: held, work: 'good', people: 'mid', health: 'good', intent: 'stay', note: '', rev: 1 });

console.log('\n— 1. 予定と対象 —');
{
  const p = C.followPlan(ap('a1', '2027-01-31'), {}, { 'S-a1': '' }, TODAY);
  t('入職日＋1か月・＋3か月（月末は丸める）', J(p.map((x) => x.due)) === J(['2027-02-28', '2027-04-30']), p.map((x) => x.due));
  t('対象でない方は予定を作らない（選考中・職員IDなし・取り込みの過去の採用者・入職日なし）',
    [ap('b', '2027-01-01', { stage: 'offer' }), ap('c', '2027-01-01', { staff_id: '' }), ap('d', '2027-01-01', { legacy_hired: true }), ap('e', '')]
      .every((a) => C.followPlan(a, {}, {}, TODAY).length === 0));
  t('今日の形が違えば作らない', C.followPlan(ap('a1', '2027-01-31'), {}, {}, '2027/03/10').length === 0);
}

console.log('\n— 2. 状態 —');
{
  const sm = { 'S-a': '', 'S-b': '', 'S-c': '2027-02-01', 'S-d': '', 'S-e': '' };
  const st = (a, recs) => C.followPlan(a, recs || {}, sm, TODAY).map((x) => x.state).join(',');
  t('期限を過ぎた・予定', st(ap('a', '2027-01-20')) === 'over,later', st(ap('a', '2027-01-20')));
  t('今日から14日以内は期限が近い（今日と14日目を含む・15日目は予定）',
    st(ap('b', '2027-02-10')) === 'soon,later' && st(ap('b', '2027-02-24')) === 'soon,later' && st(ap('b', '2027-02-25')) === 'later,later',
    [st(ap('b', '2027-02-10')), st(ap('b', '2027-02-24')), st(ap('b', '2027-02-25'))]);
  t('記録があれば済み（期限の前でも）', st(ap('d', '2027-02-20'), C.normFollowRows([rec('d', 'm1', '2027-03-05')])) === 'done,later');
  t('期限より前に退職した分は不要・退職より前の期限はそのまま数える', st(ap('c', '2026-12-20')) === 'over,left', st(ap('c', '2026-12-20')));
  t('始めた日（' + C.FOLLOW_START + '）より前の期限は対象外', st(ap('e', '2026-10-01')) === 'before,over', st(ap('e', '2026-10-01')));
  const unk = C.followPlan(ap('z', '2027-01-20'), {}, { 'S-z': '?' }, TODAY);
  t('職員マスタの退職日が読めない方は staffKnown=false でも期限は出す', unk[0].state === 'over' && unk[0].staffKnown === false);
  t('職員マスタを読めていない時（null）も出す', C.followPlan(ap('z', '2027-01-20'), {}, null, TODAY)[0].state === 'over');
}

console.log('\n— 3. 一覧・数・メニューの札 —');
{
  const apps = [ap('a', '2027-01-20'), ap('b', '2027-02-15'), ap('d', '2027-02-20'), ap('x', '2027-01-01', { stage: 'offer' })];
  const recs = C.normFollowRows([rec('d', 'm1', '2027-03-05')]);
  const sm = { 'S-a': '', 'S-b': '', 'S-d': '' };
  const L = C.followList(apps, recs, sm, TODAY);
  t('並びは 期限を過ぎた→期限が近い→予定→済み', J(L.map((x) => x.state)) === J(['over', 'soon', 'later', 'later', 'later', 'done']), L.map((x) => x.state));
  t('数を数える', J(C.followCounts(L)) === J({ over: 1, soon: 1, later: 3, done: 1 }), C.followCounts(L));
  const md = C.followMenuDates(L);
  t('札に残すのはまだの面談の期日だけ（日付の文字だけ・昇順）', md.length === 5 && md.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) && J(md) === J(md.slice().sort()), md);
  t('札の控えに番号・氏名を入れない', !/S-|"a"|id/.test(J(md)));
  const many = Array.from({ length: 600 }, (_, i) => ({ state: 'later', due: '2027-05-01' }));
  t('札の日付は500件まで', C.followMenuDates(many).length === 500);
  t('形の違う記録の行は捨てる', Object.keys(C.normFollowRows([{ applicantId: 'q', kind: 'm2', heldOn: '2027-01-01' }, Object.assign(rec('q', 'm1', '2027-01-01'), { work: 'great' }), null, 'x'])).length === 0);
}

console.log('\n— 4. 実施率 —');
{
  const recs = C.normFollowRows([rec('a', 'm1', '2027-02-20'), rec('b', 'm1', '2027-02-25')]);
  const sm = { 'S-a': '', 'S-b': '', 'S-c': '' };
  t('期限が来た面談のうち済み（期限の前に済ませた分も入れる・予定は入れない）',
    J(C.followTally(ap('a', '2027-01-20'), recs, sm, TODAY)) === J({ due: 1, done: 1, unk: 0 }) &&
    J(C.followTally(ap('c', '2027-01-20'), recs, sm, TODAY)) === J({ due: 1, done: 0, unk: 0 }) &&
    J(C.followTally(ap('b', '2027-02-20'), recs, sm, TODAY)) === J({ due: 1, done: 1, unk: 0 }));
  t('退職を確かめられない方の期限を過ぎた分は「確かめられない」', J(C.followTally(ap('c', '2027-01-20'), {}, null, TODAY)) === J({ due: 0, done: 0, unk: 1 }));
  const rs = C.normFollowRows([rec('u', 'm1', '2027-02-20')]);
  t('退職を確かめられない方は、済みの回も率に入れない（100%に寄らない）', J(C.followTally(ap('u', '2027-01-20'), rs, null, TODAY)) === J({ due: 0, done: 0, unk: 1 })
    && J(C.followTally(ap('u', '2026-11-20'), rs, { 'S-u': '?' }, TODAY)) === J({ due: 0, done: 0, unk: 2 }), C.followTally(ap('u', '2026-11-20'), rs, { 'S-u': '?' }, TODAY));
  t('不要・対象外は入れない', J(C.followTally(ap('c', '2026-12-20'), {}, { 'S-c': '2027-01-01' }, TODAY)) === J({ due: 0, done: 0, unk: 0 }));
  const apps = [ap('a', '2027-01-20', { follow: { due: 1, done: 1, unk: 0 } }), ap('c', '2027-01-20', { follow: { due: 1, done: 0, unk: 1 }, sources: ['紹介'] })];
  const y = C.sourceYield(apps, { today: TODAY, range: { from: '', to: '' }, staffMap: sm });
  const row = (s) => y.rows.find((r) => r.source === s);
  t('集計の経路の行と合計に実施を足す', row('Indeed').fDue === 1 && row('Indeed').fDone === 1 && row('紹介').fUnk === 1 && y.tot.fDue === 2 && y.tot.fDone === 1 && y.tot.fUnk === 1,
    { r: y.rows.map((r) => [r.source, r.fDue, r.fDone, r.fUnk]), tot: [y.tot.fDue, y.tot.fDone, y.tot.fUnk] });
  const y0 = C.sourceYield([ap('a', '2027-01-20')], { today: TODAY, range: { from: '', to: '' }, staffMap: sm });
  t('実施の数が無い方は0（前の画面から呼んでも壊れない）', y0.tot.fDue === 0 && y0.tot.fDone === 0 && y0.tot.fUnk === 0);
}

console.log('\n— 5. 記録の確かめと注意 —');
{
  const ok = { heldOn: '2027-02-20', work: 'good', people: 'mid', health: 'bad', intent: 'unsure', note: '覚えることが多いと話していた' };
  t('そろっていれば送ってよい', C.followCheck(ok, '2027-01-20', TODAY).length === 0, C.followCheck(ok, '2027-01-20', TODAY));
  t('面談の日が無い・今日より先・入職日より前は止める',
    C.followCheck(Object.assign({}, ok, { heldOn: '' }), '2027-01-20', TODAY).length === 1 &&
    C.followCheck(Object.assign({}, ok, { heldOn: '2027-03-11' }), '2027-01-20', TODAY)[0] === '面談の日が今日より先です' &&
    C.followCheck(Object.assign({}, ok, { heldOn: '2027-01-19' }), '2027-01-20', TODAY)[0] === '面談の日が入職日より前です');
  t('4項目のどれかが無い・違う値は止める', C.followCheck(Object.assign({}, ok, { intent: '', work: 'great' }), '2027-01-20', TODAY).length === 2);
  t('所見は200字まで', C.followCheck(Object.assign({}, ok, { note: 'あ'.repeat(201) }), '2027-01-20', TODAY).length === 1 && C.followCheck(Object.assign({}, ok, { note: 'あ'.repeat(200) }), '2027-01-20', TODAY).length === 0);
  t('所見を整える（改行は空白・200字に切る）', C.normFollowNote(' 一行目\n二行目 ') === '一行目 二行目' && C.normFollowNote('あ'.repeat(250)).length === 200);
  t('項目は 仕事・人間関係・体調・続ける意向', J(C.FOLLOW_ITEMS.map((x) => x.label)) === J(['仕事', '人間関係', '体調', '続ける意向']));
  t('注意の文に聞かない事項を書いている', ['病名', '家族', '結婚', '本籍', '宗教'].every((w) => C.FOLLOW_HINT.indexOf(w) >= 0));
  t('当たりそうな語: 病名・通院・家族・妊娠・宗教', C.followNgHits('通院していると話した').length === 1 && C.followNgHits('妊娠の予定').length >= 1 && C.followNgHits('宗教の話').length >= 1);
  t('体調の欄の言葉（体調・疲れ）や仕事の話は当てない', C.followNgHits('体調は良い。疲れはあるが仕事は覚えてきた').length === 0 && C.followNgHits('').length === 0);
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
