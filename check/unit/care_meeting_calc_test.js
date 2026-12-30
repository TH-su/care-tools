/* 担当者会議の記録（care-meeting-calc.js）の純関数の試験（2026-10-23）
   実行: node check/unit/care_meeting_calc_test.js（環境変数 CARE_MEETING_CALC で別の版を当てられる）
   守りたいこと:
     1. 「◆欄名：」の印だけで欄を分ける。本文の中の【CM】【施設】などの小見出し・一語の呼び方では分けない
     2. 黙って捨てない（知らない印・もう出た欄の印は今の欄の本文に残して知らせる。印より前の文章・印が無い時も知らせる）
     3. 日付・時刻・回数・開催の理由は形を確かめ、読めない時は空にして知らせる
     4. 利用者名が開いている方と合わない・同じ名前の方が2人いる時は確定させない
     5. 上限を超える欄・出席者は切り詰めない（保存の前に止める）
     6. 期限の知らせは確定した会議だけを数える。認定の始まりは30日前から数える。退院・区分変更・入院中も知らせる
     8. 印の無い議事録は見出しから欄の候補を出すだけで、人が選んだ候補だけを欄へ入れる。どの行も捨てない（2026-11-13）
     9. ほかの形の表の取り込みは、表を読む・列の候補・1行の記録の形・行ごとの判定まで。名簿の1名にだけ一致し、開催日が読めて先の日付でなく、
        上限に収まり、同じ表の中で重ならない行だけを送る候補にする。行の順で答えが変わらない。危ない値は文字のまま（2026-11-17）
   ★文章・氏名はすべて架空。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(process.env.CARE_MEETING_CALC || path.join(ROOT, 'care-meeting-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const FULL = [
  '◆利用者名：架空 太郎 様',
  '◆開催の理由：認定の更新',
  '◆作成担当者：架空 花子',
  '◆作成年月日：2026/10/20',
  '◆開催日：2026年10月16日（金）',
  '◆開催場所：架空ホーム 相談室',
  '◆開催時間：14:00〜14:45',
  '◆開催回数：3回目',
  '◆出席者：',
  '・介護支援専門員／架空 花子',
  '・施設 介護職員／架空 一郎',
  '・訪問介護 サービス提供責任者／架空 二郎',
  '◆検討した項目：',
  '1. 夜間の排泄の支援',
  '2. 入浴の回数',
  '◆検討内容：',
  '【CM】夜間のトイレ誘導の時間を見直したい。',
  '【施設】2時と5時の誘導で失敗が減った。',
  '【家族】週2回の入浴を続けてほしい。',
  '◆結論：',
  '夜間の誘導を2時と5時にする。入浴は週2回を続ける。',
  '◆残された課題：',
  '日中の水分量の記録の付け方',
  '◆次回の開催時期：2027年4月ごろ（認定更新時）'
].join('\n');

console.log('\n— 1. 振り分けの基本 —');
{
  const r = C.parse(FULL);
  t('利用者名（議事録の名前）・作成担当者を欄に入れる', r.fields.sourceName === '架空 太郎 様' && r.fields.author === '架空 花子', r.fields);
  t('開催の理由を入れる', r.fields.kind === '認定の更新', r.fields);
  t('日付を YYYY-MM-DD にそろえる（曜日のかっこは無視）', r.fields.createdDate === '2026-10-20' && r.fields.heldDate === '2026-10-16', r.fields);
  t('開催時間・開催回数をそろえる', r.fields.timeText === '14:00〜14:45' && r.fields.count === '3', r.fields);
  t('出席者を所属（職種）と氏名に分ける（3名）', r.attendees.length === 3 && r.attendees[2].role === '訪問介護 サービス提供責任者' && r.attendees[2].name === '架空 二郎', r.attendees);
  t('★本文の中の【CM】【施設】【家族】で欄を分けない（検討内容に3行とも入る）', r.fields.content.split('\n').length === 3 && /^【CM】/.test(r.fields.content) && /【家族】/.test(r.fields.content), r.fields.content);
  t('複数行の欄は行をそのまま残す', r.fields.items === '1. 夜間の排泄の支援\n2. 入浴の回数', r.fields.items);
  t('全欄が入れば知らせは無い', r.warns.length === 0 && r.missing.length === 0, r.warns.concat(r.missing));
  const nk = C.parse(FULL.replace('◆開催の理由：認定の更新\n', ''));
  t('開催の理由の行は無くてもよい（知らせない）', nk.warns.length === 0 && nk.missing.length === 0 && nk.fields.kind === undefined, nk.warns.concat(nk.missing));
}

console.log('\n— 2. 黙って捨てない —');
{
  const u = C.parse('◆開催日：2026/10/16\n◆検討内容：本文\n◆感想：とても良い会議だった\n◆結論：続ける');
  t('★知らない印は区切りにせず、今の欄の本文のまま残す', u.fields.content === '本文\n◆感想：とても良い会議だった' && !('感想' in u.fields), u.fields);
  t('★知らない印は、どの欄の中にあったかを添えて知らせる', u.unknown.length === 1 && u.unknown[0].label === '感想' && u.unknown[0].in === 'content' && u.warns.some(w => /「検討内容」の中に知らない印「感想」/.test(w)), u);
  t('知らない印の後ろの印は、普通に欄を分ける', u.fields.heldDate === '2026-10-16' && u.fields.conclusion === '続ける', u.fields);
  const d = C.parse('◆結論：一つ目\n◆残された課題：なし\n◆結論：二つ目');
  t('★もう出た欄の印は、今の欄の本文のまま残して知らせる（前の欄を書き換えない）', d.fields.conclusion === '一つ目' && d.fields.issues === 'なし\n◆結論：二つ目' && d.warns.some(w => /「残された課題」の中にもう一度「結論」/.test(w)), d);
  const p = C.parse('今日の会議のまとめです。\n◆結論：続ける');
  t('★最初の印より前の文章は、知らせと一緒に返す', p.preamble === '今日の会議のまとめです。' && p.warns.some(w => /より前に文章/.test(w)), p);
  const pu = C.parse('◆感想：はじめに\n◆結論：続ける');
  t('★最初の印が知らない印なら、印より前の文章として返す', pu.preamble === '◆感想：はじめに' && pu.fields.conclusion === '続ける' && pu.unknown[0].in === '', pu);
  const n = C.parse('会議のメモ。印はありません。');
  t('★印が1つも無い時は、知らせて何も入れない', Object.keys(n.fields).length === 0 && n.warns.some(w => /印が見つかりません/.test(w)), n);
  const m = C.parse('◆結論：続ける');
  t('入っていない欄を missing で返す', m.missing.indexOf('heldDate') >= 0 && m.missing.indexOf('attendees') >= 0 && m.missing.indexOf('conclusion') < 0, m.missing);
  const e = C.parse('◆結論：\n◆検討内容：本文\n◆開催日：来週');
  t('★印はあるが中身が空の欄・読めずに空にした欄も missing に入れる', e.missing.indexOf('conclusion') >= 0 && e.missing.indexOf('heldDate') >= 0 && e.missing.indexOf('content') < 0, e.missing);
  const a = C.parse('◆会議出席者：\n看護師／架空 三郎\n◆検討項目：入浴');
  t('別の呼び方（会議出席者・検討項目）も同じ欄に入れる', a.attendees.length === 1 && a.fields.items === '入浴', a);
  const one = C.parse('◆検討内容：本文\n◆場所：居室で\n◆時間：10分\n◆次回：様子を見る');
  t('★一語の呼び方（場所・時間・次回）では欄を分けない（本文に残す）', one.fields.content === '本文\n◆場所：居室で\n◆時間：10分\n◆次回：様子を見る' && one.fields.place === undefined && one.fields.nextText === undefined, one.fields);
  const h = C.parse('◆検討内容\n【CM】本文の1行目');
  t('コロンの無い印の行も欄名として読む', h.fields.content === '【CM】本文の1行目', h.fields);
  const w = C.parse('◇結論：続ける');
  t('◇ の印も読む', w.fields.conclusion === '続ける', w.fields);
  const md = C.parse('## ◆開催日：2026/10/16\n**◆結論：** 続ける\n- ◆残された課題：なし\n◆**検討内容**：本文\n> ◆開催場所：相談室');
  t('★Markdown の飾り（# ** - > と欄名の太字）が付いた印も読む', md.fields.heldDate === '2026-10-16' && md.fields.conclusion === '続ける' && md.fields.issues === 'なし' && md.fields.content === '本文' && md.fields.place === '相談室', md.fields);
  const star = C.parse('◆検討内容：本文\n' + '*'.repeat(5000) + 'x');
  t('★飾りの記号が長く続く行でも止まらずに読む', star.fields.content.length > 5000);
  const big = C.parse('◆結論：' + 'あ'.repeat(3001));
  t('上限を超える欄は知らせる（切り詰めない）', big.warns.some(x => /3000 字を超えています/.test(x)) && big.fields.conclusion.length === 3001, big.warns);
  const huge = C.parse('◆結論：' + 'あ'.repeat(30001));
  t('★貼り付けが3万字を超える時は振り分けずに知らせる', huge.tooLong === true && Object.keys(huge.fields).length === 0 && huge.warns.some(x => /30000 字を超えています/.test(x)), huge.warns);
}

console.log('\n— 3. 日付・時刻・回数・開催の理由の形 —');
{
  const cases = [['2026/10/23', '2026-10-23'], ['2026-10-23', '2026-10-23'], ['2026年10月3日', '2026-10-03'], ['令和8年10月23日', '2026-10-23'],
    ['R8.10.23', '2026-10-23'], ['令和元年5月1日', '2019-05-01'], ['２０２６／１０／２３', '2026-10-23'], ['2026/02/30', ''], ['2026/13/01', ''], ['10月23日', ''], ['', '']];
  cases.forEach(([i, o]) => t('日付「' + i + '」→「' + o + '」', C.normDate(i) === o, C.normDate(i)));
  const tm = C.normTime('14時〜15時30分');
  t('時刻「14時〜15時30分」→ 14:00〜15:30', tm && tm.text === '14:00〜15:30', tm);
  t('時刻「9:05-10:00」→ 09:05〜10:00', (C.normTime('9:05-10:00') || {}).text === '09:05〜10:00');
  t('時刻が1つだけでも読む', (C.normTime('14:00') || {}).text === '14:00');
  t('★終わりが始まりより前の時刻は読まない', C.normTime('15:00〜14:00') === null);
  t('★あり得ない時刻は読まない', C.normTime('25:00〜26:00') === null && C.normTime('14:75') === null);
  t('回数「3回目」「第3回」「3」→ 3', C.normCount('3回目') === '3' && C.normCount('第3回') === '3' && C.normCount('３') === '3');
  t('回数が読めない時は空', C.normCount('毎月') === '' && C.normCount('0') === '');
  const r = C.parse('◆開催日：来週の金曜\n◆開催時間：午後\n◆開催回数：たぶん3回');
  t('★読めない日付・時刻・回数は空にして知らせ、元の文字は raw に残す', r.fields.heldDate === '' && r.fields.timeText === '' && r.fields.count === '' && r.warns.length === 3 && r.raw.heldDate === '来週の金曜', r);
  const kinds = [['新規', '新規'], ['認定の更新', '認定の更新'], ['更新認定に伴う会議', '認定の更新'], ['区分変更申請', '区分変更'], ['退院／退所', '退院・退所'],
    ['退院時カンファレンス', '退院・退所'], ['入居時', '新規'], ['ADLの低下', '状態の変化'], ['その他', 'その他']];
  kinds.forEach(([i, o]) => t('開催の理由「' + i + '」→「' + o + '」', C.normKind(i).kind === o, C.normKind(i)));
  t('★2つ以上に当てはまる理由は決めない（退院に伴う状態の変化）', C.normKind('退院に伴う状態の変化').kind === '' && C.normKind('退院に伴う状態の変化').hits.length === 2);
  t('「認定更新」「区分の変更」も読む', C.normKind('認定更新').kind === '認定の更新' && C.normKind('介護度の区分の変更').kind === '区分変更');
  t('★「要介護状態区分の変更」は区分変更と状態の変化の両方に当たるので決めない', C.normKind('要介護状態区分の変更').kind === '' && C.normKind('要介護状態区分の変更').hits.join() === '区分変更,状態の変化', C.normKind('要介護状態区分の変更'));
  t('★「認定」の語の無い「更新」（ケアプランの更新・目標の期間の更新）は認定の更新にしない', C.normKind('ケアプランの更新').kind === '' && C.normKind('短期目標の期間の更新').kind === '', [C.normKind('ケアプランの更新'), C.normKind('短期目標の期間の更新')]);
  const k1 = C.parse('◆開催の理由：退院に伴う状態の変化');
  t('★決められない理由は空にして、候補を添えて知らせる', k1.fields.kind === '' && k1.raw.kind === '退院に伴う状態の変化' && k1.warns.some(w => /2つ以上に当てはまります（退院・退所・状態の変化）/.test(w)), k1);
  const k2 = C.parse('◆開催の理由：定例');
  t('★当てはまらない理由は空にして知らせる', k2.fields.kind === '' && k2.warns.some(w => /当てはめられません/.test(w)), k2);
  t('別の呼び方（開催理由）も同じ欄に入れる', C.parse('◆開催理由：区分変更').fields.kind === '区分変更');
}

console.log('\n— 4. 出席者 —');
{
  const a = C.parseAttendees('1. 看護師／架空 一郎\n2）介護職員 / 架空 二郎\n● 家族：架空 三子\n\n架空 四郎');
  t('番号・記号を外し、／・/・：で分ける', a.list.length === 4 && a.list[0].role === '看護師' && a.list[1].name === '架空 二郎' && a.list[2].role === '家族', a.list);
  t('★所属（職種）の無い人は知らせる（氏名は残す）', a.list[3].name === '架空 四郎' && a.list[3].role === '' && a.warns.some(w => /所属（職種）がありません/.test(w)), a);
  const ten = C.parseAttendees(Array.from({ length: 10 }, (_, i) => '職種' + i + '／架空 ' + i).join('\n'));
  t('9名を超えても印刷は2段組みで全員刷れるので、印刷の知らせは出さない（2026-12-06 本人指示）', ten.list.length === 10 && !ten.warns.some(w => /印刷/.test(w)), ten.warns);
  const many = C.parseAttendees(Array.from({ length: 22 }, (_, i) => '職種／架空 ' + i).join('\n'));
  t('★20名を超える時は切り詰めずに知らせる', many.list.length === 22 && many.warns.some(w => /20 名まで/.test(w)), many.warns);
  const long = C.parseAttendees('職種／' + 'あ'.repeat(41));
  t('★40字を超える氏名は切り詰めずに知らせる', long.list[0].name.length === 41 && long.warns.some(w => /40 字を超えています/.test(w)), long);
}

console.log('\n— 5. 利用者名の照らし合わせ —');
{
  t('空白・「様」の違いは同じとみなす', C.residentMatch('架空 太郎 様', { name: '架空太郎' }).ok === true);
  t('全角・半角の空白も同じとみなす', C.residentMatch('架空　太郎', { name: '架空 太郎' }).ok === true);
  t('★別の名前は一致にしない', C.residentMatch('架空 次郎', { name: '架空 太郎' }).reason === 'mismatch');
  t('★1字違い（前後に字が足りない）も一致にしない', C.residentMatch('架空 太', { name: '架空 太郎' }).ok === false);
  t('文章に利用者名が無い時は empty', C.residentMatch('', { name: '架空 太郎' }).reason === 'empty');
  const roster = [{ name: '架空 太郎' }, { name: '架空 次郎' }, { name: '架空　太郎' }];
  const dp = C.residentMatch('架空 太郎', { name: '架空 太郎' }, roster);
  t('★同じ名前の方が名簿に2人いる時は一致にしない（どちらの方か分からない）', dp.ok === false && dp.reason === 'dupe' && dp.dupes === 2, dp);
  t('名簿に1人だけなら一致にする', C.residentMatch('架空 次郎', { name: '架空 次郎' }, roster).ok === true);
}

console.log('\n— 6. 保存できるか・確定できるか —');
{
  const ok = { heldDate: '2026-10-16', attendees: [{ role: '看護師', name: '架空 一郎' }], items: '入浴', content: '本文', conclusion: '続ける', issues: 'なし', place: '相談室', createdDate: '2026-10-20', kind: '認定の更新' };
  const c0 = C.checkFinal(ok, { today: '2026-10-23', residentOk: true });
  t('全部そろえば確定できる', c0.stop === '' && c0.warns.length === 0, c0);
  const stopIf = (name, mut, ctx, re) => { const r = Object.assign({}, ok); mut(r); const c = C.checkFinal(r, Object.assign({ today: '2026-10-23', residentOk: true }, ctx || {})); t('★' + name, !!c.stop && re.test(c.stop), c.stop); };
  stopIf('利用者名が合わなければ確定しない', () => {}, { residentOk: false }, /利用者名/);
  stopIf('利用者名の確かめが無ければ確定しない', () => {}, { residentOk: undefined }, /利用者名/);
  stopIf('開催日が無ければ確定しない', r => { r.heldDate = ''; }, null, /開催日を入れて/);
  stopIf('開催日が今日より後なら確定しない', r => { r.heldDate = '2026-10-24'; }, null, /今日より後/);
  stopIf('今日の日付が読めなければ確定しない', () => {}, { today: '' }, /今日の日付/);
  stopIf('出席者がいなければ確定しない', r => { r.attendees = [{ role: '看護師', name: ' ' }]; }, null, /出席者/);
  stopIf('検討した項目が空なら確定しない', r => { r.items = ' '; }, null, /検討した項目/);
  stopIf('検討内容が空なら確定しない', r => { r.content = ''; }, null, /検討内容/);
  stopIf('結論が空なら確定しない', r => { r.conclusion = ''; }, null, /結論/);
  stopIf('上限を超える欄があれば確定しない', r => { r.content = 'あ'.repeat(5001); }, null, /5000 字/);
  stopIf('出席者の氏名が40字を超えれば確定しない', r => { r.attendees = [{ role: '看護師', name: 'あ'.repeat(41) }]; }, null, /40 字まで/);
  const w = C.checkFinal(Object.assign({}, ok, { issues: '', place: '', createdDate: '2026-10-01', kind: '' }), { today: '2026-10-23', residentOk: true });
  t('残された課題・開催場所・開催の理由が空・作成日が開催日より前は、止めずに知らせる', w.stop === '' && w.warns.length === 4, w.warns);
  t('下書きの保存は、中身が空でも止めない', C.checkSave({}).stop === '' && C.checkSave({ heldDate: '' }).stop === '');
  t('★保存の前に、上限を超える欄を止める（欄の名前を出す）', /「検討内容」が 5000 字/.test(C.checkSave({ content: 'あ'.repeat(5001) }).stop));
  t('★保存の前に、21名以上の出席者を止める', /20 名まで/.test(C.checkSave({ attendees: Array.from({ length: 21 }, () => ({ role: 'a', name: 'b' })) }).stop));
  t('★保存の前に、40字を超える出席者を止める', /40 字まで/.test(C.checkSave({ attendees: [{ role: 'あ'.repeat(41), name: 'b' }] }).stop));
  t('★保存の前に、表の形でない出席者を止める', /形が違います/.test(C.checkSave({ attendees: ['架空 一郎'] }).stop) && /形が違います/.test(C.checkSave({ attendees: '架空' }).stop) && /形が違います/.test(C.checkSave({ attendees: [['看護師', '架空 一郎']] }).stop));
  t('★保存の前に、決まりにない開催の理由を止める', /開催の理由/.test(C.checkSave({ kind: '定例' }).stop));
  t('★保存の前に、あり得ない日付を止める', /開催日の形/.test(C.checkSave({ heldDate: '2026-02-30' }).stop) && /作成年月日の形/.test(C.checkSave({ createdDate: '2026/10/20' }).stop));
}

console.log('\n— 7. 期限の知らせ —');
{
  const M = (d, s, del) => ({ heldDate: d, status: s || 'final', deleted: !!del });
  const kinds = a => a.map(x => x.kind).join(',');
  const T = '2026-10-23';
  t('記録が無ければ「記録がありません」', kinds(C.dueAlerts({ today: T, meetings: [] })) === 'none');
  const a1 = C.dueAlerts({ today: T, meetings: [M('2026-07-01')], careCertStart: '2026-09-01', careCertEnd: '2027-08-31' });
  t('★今の認定期間に向けた会議が無ければ知らせる（臨時の会議の理由は「認定の更新」）', kinds(a1) === 'certStart' && a1[0].level === 'high' && a1[0].reason === '認定の更新', a1);
  const a1b = C.dueAlerts({ today: T, meetings: [M('2026-08-05')], careCertStart: '2026-09-01', careCertEnd: '2027-08-31' });
  t('★認定の始まりの30日前より後の会議は、更新の会議として数える（代表者の決定）', kinds(a1b) === '', a1b);
  const a1c = C.dueAlerts({ today: T, meetings: [M('2026-08-01')], careCertStart: '2026-09-01', careCertEnd: '2027-08-31' });
  t('★始まりの31日前の会議は数えない（境目）', kinds(a1c) === 'certStart', a1c);
  const a1d = C.dueAlerts({ today: T, meetings: [M('2026-07-01')], careCertStart: '2026-11-10', careCertEnd: '2027-11-09' });
  t('★始まりが先の時は、30日前に入ってから「間もなく」で知らせる', kinds(a1d) === 'certStart' && a1d[0].level === 'mid', a1d);
  const a1e = C.dueAlerts({ today: T, meetings: [M('2026-07-01')], careCertStart: '2026-11-30', careCertEnd: '2027-11-29' });
  t('始まりの30日前より前なら、まだ知らせない', kinds(a1e) === '', a1e);
  const a2 = C.dueAlerts({ today: T, meetings: [M('2026-09-10')], careCertStart: '2026-09-01', careCertEnd: '2026-12-01' });
  t('★認定期間の終わりの60日前に入り、その間に会議が無ければ知らせる', kinds(a2) === 'certEnd' && /あと 39 日/.test(a2[0].text), a2);
  const a2b = C.dueAlerts({ today: T, meetings: [M('2026-09-10')], careCertStart: '2026-09-01', careCertEnd: '2026-12-22' });
  t('終わりのちょうど60日前から知らせる（境目）', kinds(a2b) === 'certEnd' && /あと 60 日/.test(a2b[0].text), a2b);
  const a3 = C.dueAlerts({ today: '2026-11-10', meetings: [M('2026-09-10'), M('2026-11-05')], careCertStart: '2026-09-01', careCertEnd: '2026-12-01' });
  t('次の認定の始まりの30日前より後に会議があれば、終わりの知らせは出さない', kinds(a3) === '', a3);
  const a3b = C.dueAlerts({ today: '2026-11-10', meetings: [M('2026-09-10'), M('2026-10-20')], careCertStart: '2026-09-01', careCertEnd: '2026-12-01' });
  t('★終わりの60日前に入っても、次の始まりの30日前より前の会議は更新の会議と数えない', kinds(a3b) === 'certEnd', a3b);
  const oldR = C.dueAlerts({ today: '2026-12-10', meetings: [M('2026-11-15')], careCertStart: '2026-01-01', careCertEnd: '2026-12-31' });
  const newR = C.dueAlerts({ today: '2026-12-10', meetings: [M('2026-11-15')], careCertStart: '2027-01-01', careCertEnd: '2027-12-31' });
  t('★名簿が前の認定のままでも、次の認定を入れた後でも、同じ会議の数え方で知らせる', kinds(oldR) === 'certEnd' && kinds(newR) === 'certStart', [oldR, newR]);
  const a4 = C.dueAlerts({ today: T, meetings: [M('2026-04-20')], careCertStart: '2026-04-01', careCertEnd: '2027-03-31' });
  t('★前回から6か月を過ぎたら知らせる', kinds(a4) === 'interval' && a4[0].level === 'high' && /過ぎています/.test(a4[0].text) && /2026-10-20/.test(a4[0].text), a4);
  const a4b = C.dueAlerts({ today: T, meetings: [M('2026-04-23')], careCertStart: '2026-04-01', careCertEnd: '2027-03-31' });
  t('★ちょうど6か月の日は「今日で6か月」と知らせる', kinds(a4b) === 'interval' && a4b[0].level === 'high' && /今日で 6 か月/.test(a4b[0].text), a4b);
  const a5 = C.dueAlerts({ today: T, meetings: [M('2026-05-10')], careCertStart: '2026-04-01', careCertEnd: '2027-03-31' });
  t('6か月まで30日を切ったら「間もなく」で知らせる', kinds(a5) === 'interval' && a5[0].level === 'mid' && /あと 18 日/.test(a5[0].text), a5);
  const a5b = C.dueAlerts({ today: T, meetings: [M('2026-05-23')], careCertStart: '2026-04-01', careCertEnd: '2027-03-31' });
  t('6か月まで31日あれば、まだ知らせない（境目）', kinds(a5b) === '', a5b);
  const a6 = C.dueAlerts({ today: T, meetings: [M('2026-10-01', 'draft'), M('2026-10-02', 'final', true)], careCertStart: '2026-09-01' });
  t('★下書きと取り消した会議は数えない', kinds(a6) === 'certStart,none', a6);
  const a7 = C.dueAlerts({ today: T, meetings: [M('2026-10-01', 'consented')], careCertStart: '2026-09-01', careCertEnd: '2026-10-01' });
  t('★確定のほかの状態（以前の「同意済み」など）は数えない', kinds(a7) === 'certStart,certEnded,none', a7);
  t('今日が読めなければ何も出さない（推測で出さない）', C.dueAlerts({ today: '', meetings: [] }).length === 0 && C.dueAlerts({ today: '2026-02-30', meetings: [] }).length === 0);
  const a8 = C.dueAlerts({ today: T, meetings: [M('2026-01-01')], careCertStart: '2026-09-01' });
  t('強い知らせ（high）を先に並べる', a8.length === 2 && a8[0].level === 'high' && a8[1].level === 'high', a8);
  t('月末の6か月後は、その月の末日にそろえる（うるう年も）', C.addMonths('2026-08-31', 6) === '2027-02-28' && C.addMonths('2026-03-31', 6) === '2026-09-30' && C.addMonths('2027-08-31', 6) === '2028-02-29');
  t('最終開催日は確定のいちばん新しい日', C.lastHeld([M('2026-03-01'), M('2026-09-01', 'draft'), M('2026-06-01')]) === '2026-06-01');
  /* 臨時の会議（区分変更・退院・入院中） */
  const LOG = (...xs) => xs.map(([ts, val]) => ({ ts, src: 'master', field: 'hospitalized', val }));
  const base = { today: T, careCertStart: '2026-04-01', careCertEnd: '2027-03-31' };
  const h1 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-06-01')], stateLog: LOG(['2026-10-10T01:00:00.000Z', false], ['2026-09-20T01:00:00.000Z', true]) }));
  t('★退院した後に会議が無ければ知らせる（臨時の会議の理由は「退院・退所」）', kinds(h1) === 'discharge' && h1[0].level === 'high' && h1[0].reason === '退院・退所' && /2026-10-10/.test(h1[0].text), h1);
  const h2 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-06-01'), M('2026-10-05')], stateLog: LOG(['2026-10-10T01:00:00.000Z', false], ['2026-09-20T01:00:00.000Z', true]) }));
  t('入院中に開いた会議（退院の前の会議）があれば、退院の知らせは出さない', kinds(h2) === '', h2);
  const h3 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-04-01')], stateLog: LOG(['2026-09-20T01:00:00.000Z', true]) }));
  t('★入院中は6か月の知らせを止めて「入院中です」と出す', kinds(h3) === 'inHospital' && h3[0].level === 'info', h3);
  const h4 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-04-01')], hospitalized: true }));
  t('入院の印（hospitalized）でも入院中とみなす', kinds(h4) === 'inHospital', h4);
  const h6 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-06-01')], stateLog: LOG(['2026-10-10T01:00:00.000Z', false]) }));
  t('★入院した日が分からない（記録が退院だけ）時は、退院の知らせを出さない', kinds(h6) === '', h6);
  const h5 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-06-01')], stateLog: [{ ts: '2026-10-10T01:00:00.000Z', field: 'hospitalized', val: false }, { ts: '2026-09-20T01:00:00.000Z', field: 'hospitalized', val: true }].reverse() }));
  t('入院の記録の並びが古い順でも、時刻で並べ直して読む', kinds(h5) === 'discharge', h5);
  t('退院の日は日本時間で数える（夜の9時より後の記録は翌日）', C.hospitalState(LOG(['2026-10-09T15:30:00.000Z', false])).discharged === '2026-10-10');
  const c1 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-06-01')], careLevelHistory: [{ value: '要介護2', changedAt: '2026-10-01', note: '区分変更（自動記録）' }, { value: '要介護1', changedAt: '2025-10-01', note: '更新認定（自動記録）' }] }));
  t('★区分変更の前後に会議が無ければ知らせる（臨時の会議の理由は「区分変更」）', kinds(c1) === 'careChange' && c1[0].reason === '区分変更' && /2026-10-01/.test(c1[0].text), c1);
  const c2 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-09-10')], careLevelHistory: [{ changedAt: '2026-10-01', note: '区分変更（自動記録）' }] }));
  t('区分変更の30日前より後の会議（変更の前の会議）があれば知らせない', kinds(c2) === '', c2);
  const c3 = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-06-01')], careLevelHistory: [{ changedAt: '2026-10-01', note: '更新認定（自動記録）' }] }));
  t('区分変更でない履歴（更新認定）では知らせない', kinds(c3) === '', c3);
  const any = C.dueAlerts(Object.assign({}, base, { meetings: [M('2026-04-01'), M('2026-10-12')], stateLog: LOG(['2026-10-10T01:00:00.000Z', false], ['2026-09-20T01:00:00.000Z', true]) }));
  t('★どの理由の会議でも6か月を数え直す（臨時の会議の後は6か月の知らせが消える）', kinds(any) === '', any);
  t('今日（日本時間）を数える', C.todayJST(Date.UTC(2026, 9, 22, 15, 0)) === '2026-10-23' && C.todayJST(Date.UTC(2026, 9, 22, 14, 59)) === '2026-10-22');
}

console.log('\n— 8. 印の無い議事録の見出しから欄の候補を出す（2026-11-13 代表者の指示） —');
{
  const keys = (g) => g.cands.map((c) => c.key).join(',');
  const nonEmpty = (s) => String(s).split('\n').map((l) => l.trim()).filter(Boolean);
  /* どの行も失わない（空でない行は、どれか1つの候補の元の文か、最初の見出しより前の文に1回だけ入る） */
  const keepsAll = (src, g) => {
    const got = nonEmpty([g.rest].concat(g.cands.map((c) => c.src)).join('\n'));
    const want = nonEmpty(src);
    return got.length === want.length && got.every((l, i) => l === want[i]);
  };
  /* (1) 見出しが【】の形 */
  const A = [
    '担当者会議の記録（架空）',
    '【利用者名】甲野 太郎 様',
    '【開催日】2026年10月16日（金）',
    '【開催場所】架空の相談室',
    '【出席者】',
    '介護支援専門員／乙野 花子',
    '介護職員／丙野 一郎',
    '【検討した項目】',
    '1. 夜間の排泄の支援',
    '2. 入浴の回数',
    '【検討内容】',
    '【CM】夜間の誘導の時間を見直したい。',
    '【施設】2時と5時の誘導で失敗が減った。',
    '【結論】',
    '夜間の誘導を2時と5時にする。',
    '【今後の課題】なし'
  ].join('\n');
  t('(1) 印の無い議事録は parse では何も入れない（今の振り分けのまま）', Object.keys(C.parse(A).fields).length === 0 && C.parse(A).found.length === 0);
  const ga = C.guess(A);
  t('★(1)【】の見出しを欄の候補にする（本文の【CM】【施設】は候補にしない）', keys(ga) === 'sourceName,heldDate,place,attendees,items,content,conclusion,issues', keys(ga));
  t('(1) 候補の本文は次の見出しの前まで（同じ行の後ろの文も入れる）', ga.cands[0].body === '甲野 太郎 様' && ga.cands[5].body === '【CM】夜間の誘導の時間を見直したい。\n【施設】2時と5時の誘導で失敗が減った。' &&
    ga.cands[7].head === '今後の課題' && ga.cands[7].body === 'なし', ga.cands);
  t('(1) 最初の見出しより前の文は「振り分けられなかった文」として返す', ga.rest === '担当者会議の記録（架空）', ga.rest);
  t('★(1) どの行も捨てない', keepsAll(A, ga));
  const none = C.guessApply(ga, []);
  t('★(1) 人が選ばない限り、どの欄にも入れない', none.chosen === 0 && Object.keys(none.fields).length === 0 && none.found.length === 0 && none.attendees.length === 0, none);
  t('(1) 選ばない時は全部の文を「振り分けられなかった文」に返す', keepsAll(A, { rest: none.rest, cands: [] }), none.rest);
  const ch = ga.cands.map((c) => (c.key === 'conclusion' || c.key === 'heldDate' || c.key === 'attendees' ? c.key : ''));
  const pa = C.guessApply(ga, ch);
  t('★(1) 選んだ見出しだけを欄へ入れる（日付・出席者は parse と同じ形の確かめを通る）', pa.chosen === 3 && pa.fields.conclusion === '夜間の誘導を2時と5時にする。' && pa.fields.heldDate === '2026-10-16' &&
    pa.attendees.length === 2 && pa.attendees[0].name === '乙野 花子' && !('content' in pa.fields) && !('sourceName' in pa.fields), pa);
  t('(1) 選ばなかった見出しは見出しの行ごと「振り分けられなかった文」に残す', /【検討内容】\n【CM】/.test(pa.rest) && /^担当者会議の記録（架空）/.test(pa.rest) && pa.rest.indexOf('夜間の誘導を2時と5時にする') < 0, pa.rest);
  const other = C.guessApply(ga, ga.cands.map((c) => (c.key === 'issues' ? 'conclusion' : '')));
  t('(1) 人が入れる欄を変えた時はその欄へ入れる（今後の課題 → 結論）', other.fields.conclusion === 'なし' && !('issues' in other.fields), other.fields);
  const bad = C.guessApply(ga, ga.cands.map(() => 'nosuchfield'));
  t('知らない欄の名前を渡しても、欄に入れない', bad.chosen === 0 && Object.keys(bad.fields).length === 0, bad);

  /* (2) 見出しが「〜：」の形 */
  const B = [
    '利用者：甲野 次郎',
    '開催日：令和8年10月20日',
    '開催時間：10時〜10時30分',
    '参加者：',
    '・介護支援専門員／乙野 花子',
    '検討事項：歩行の見守り',
    '協議内容：',
    '甲野：転ばないか心配です。',
    '乙野：結論としては見守りを続けたいと思います。',
    '決定事項：日中の見守りを続ける。',
    '課題：夜間の様子を見る。',
    '次回：6か月後'
  ].join('\n');
  const gb = C.guess(B);
  t('★(2)「語：」の見出しを欄の候補にする（「甲野：」「結論としては…」は候補にしない）', keys(gb) === 'sourceName,heldDate,timeText,attendees,items,content,conclusion,issues,nextText', keys(gb));
  t('(2) 話した人の行は検討内容の本文に残る', gb.cands[5].body === '甲野：転ばないか心配です。\n乙野：結論としては見守りを続けたいと思います。', gb.cands[5].body);
  t('★(2) どの行も捨てない', keepsAll(B, gb) && gb.rest === '');
  const pb = C.guessApply(gb, gb.cands.map((c) => c.key));
  t('(2) 全部選ぶと、和暦の日付・時刻も parse と同じに読む', pb.fields.heldDate === '2026-10-20' && pb.fields.timeText === '10:00〜10:30' && pb.fields.conclusion === '日中の見守りを続ける。' &&
    pb.fields.nextText === '6か月後' && pb.fields.sourceName === '甲野 次郎' && pb.rest === '', pb.fields);

  /* (3) 箇条書きの形（■・番号・見出しの語だけの行） */
  const C3 = [
    '架空の会議のメモ',
    '■検討内容',
    '・入浴の時間を夕方にしたい（丁野）',
    '1. 結論',
    '入浴は夕方にする。',
    '・残された課題',
    '・まとめの時に見守りの人数を決める',
    '# 次回の開催予定',
    '状態が変わった時',
    '★結論',
    '週2回を続ける。'
  ].join('\n');
  const gc = C.guess(C3);
  t('★(3) 箇条書きの見出し（■・番号・中黒・#）を欄の候補にする（文の中の語は候補にしない）', keys(gc) === 'content,conclusion,issues,nextText,conclusion', keys(gc));
  t('(3) 箇条書きの本文の中黒の行は本文に残す', gc.cands[2].body === '・まとめの時に見守りの人数を決める', gc.cands[2].body);
  t('★(3) どの行も捨てない', keepsAll(C3, gc) && gc.rest === '架空の会議のメモ');
  const pc = C.guessApply(gc, gc.cands.map((c) => c.key));
  t('(3) 同じ欄に2つ選んだ時は、見出しの順につないで知らせる', pc.fields.conclusion === '入浴は夕方にする。\n週2回を続ける。' && pc.warns.some((w) => /「結論」の欄に 2 つの見出しの文をつないで/.test(w)), pc);
  const pc1 = C.guessApply(gc, gc.cands.map((c, i) => (i === 0 ? c.key : '')));
  t('(3) 1つだけ選ぶと、その欄だけに入る', Object.keys(pc1.fields).join(',') === 'content' && pc1.fields.content === '・入浴の時間を夕方にしたい（丁野）', pc1.fields);

  /* 印のある議事録・長すぎる・飾りだけの長い行 */
  const gf = C.guess(FULL);
  t('★印のある議事録では候補を出さない（今の振り分けのまま）', gf.marked === true && gf.cands.length === 0);
  const gt = C.guess('a'.repeat(C.INPUT_MAX + 1));
  t('長すぎる文章では候補を出さない', gt.tooLong === true && gt.cands.length === 0);
  const t0 = Date.now(), gl = C.guess('*'.repeat(29000) + '結論');
  t('飾りだけの長い行でも時間がかからない（1秒未満）', Date.now() - t0 < 1000 && Array.isArray(gl.cands), Date.now() - t0);
  const gm = C.guess('【結論】◆開催日：2026/10/1');
  const pm = C.guessApply(gm, gm.cands.map((c) => c.key));
  t('★見出しの後ろが「◆欄名：」の形の行は見出しにしない（選んでいない欄に入らない）', gm.cands.length === 0 && pm.chosen === 0 && Object.keys(pm.fields).length === 0 && gm.rest === '【結論】◆開催日：2026/10/1', [gm, pm.fields]);
  /* 形を確かめる1行の欄（日付・時刻・回数・開催の理由）を選んだ時、続く行も読めなかった値も消さない（反証レビューの指摘 2026-11-13） */
  const lost = (src, res) => nonEmpty(src).filter((l) => !/^(?:開催日|開催時間|開催回数|開催の理由|結論)：/.test(l)).filter((l) => {
    const inFields = Object.keys(res.fields).some((k) => String(res.fields[k]).indexOf(l) >= 0);
    return !inFields && String(res.rest).indexOf(l) < 0;
  });
  [
    ['開催日', 'heldDate', '2026年11月1日', '2026-11-01'],
    ['開催時間', 'timeText', '14:00〜14:30', '14:00〜14:30'],
    ['開催回数', 'count', '3回目', '3'],
    ['開催の理由', 'kind', '認定の更新', '認定の更新']
  ].forEach(([lab, key, val, want]) => {
    const src = lab + '：' + val + '\n本日は架空の話し合いをした。\nご本人は架空の希望を話した。\n結論：現状維持';
    const g = C.guess(src), r = C.guessApply(g, g.cands.map((c) => c.key));
    t('★' + lab + 'を選ぶと、見出しの行の値だけを欄に入れ、続く行は「振り分けられなかった文」に残す', r.fields[key] === want && r.fields.conclusion === '現状維持' &&
      /本日は架空の話し合いをした。\nご本人は架空の希望を話した。/.test(r.rest) && lost(src, r).length === 0, [r.fields, r.rest]);
    const bad = lab + '：来週のどこか\n続きの架空の文。';
    const gb2 = C.guess(bad), rb = C.guessApply(gb2, gb2.cands.map((c) => c.key));
    t(lab + 'の値を読めない時は、欄を空にし、読めなかった値と続く行を「振り分けられなかった文」に残す', !rb.fields[key] && /来週のどこか/.test(rb.rest) && /続きの架空の文。/.test(rb.rest) && rb.warns.length > 0, [rb.fields, rb.rest]);
  });
  const sep = C.guess('【開催日】\n2026年11月2日\n補足の架空の文'), rs = C.guessApply(sep, ['heldDate']);
  t('見出しだけの行の時は、次の行を値として入れ、その後ろの行は残す', rs.fields.heldDate === '2026-11-02' && rs.rest === '補足の架空の文', [rs.fields, rs.rest]);
  const ch2 = C.guess('【結論】\n1行目\n2行目'), rc = C.guessApply(ch2, ['conclusion']);
  t('文の欄（結論など）は今までどおり続く行も全部入れる', rc.fields.conclusion === '1行目\n2行目' && rc.rest === '', rc);
  t('見出しの語の言い換えは parse の区切りにしない（「◆課題：」は今も知らない印）', C.parse('◆結論：続ける\n◆課題：なし').unknown.length === 1 && C.parse('◆結論：続ける\n◆課題：なし').fields.conclusion === '続ける\n◆課題：なし');

  /* (4) 一般の会議の言い方（2026-11-14 代表者の決定）。入れる欄は今の表の並びにそろえる */
  const G = [
    '架空の会議のメモ（一般の書き方）',
    '本日の議題：歩行の見守り',
    '参加メンバー：',
    '・介護支援専門員／乙野 花子',
    '話し合い：',
    '甲野：転ばないか心配です。',
    '今後の方針：日中の見守りを続ける。',
    '次回まで：',
    '・夜間の様子を記録する',
    '宿題：福祉用具の見積りを取る',
    '次回の日程：6か月後'
  ].join('\n');
  const gg = C.guess(G);
  t('★(4) 議題・メンバー・話し合い・方針・次回まで・宿題・日程を、今の表の欄の候補にする', keys(gg) === 'items,attendees,content,conclusion,issues,issues,nextText', keys(gg));
  t('★(4) どの行も捨てない', keepsAll(G, gg) && gg.rest === '架空の会議のメモ（一般の書き方）', gg.rest);
  const pg0 = C.guessApply(gg, []);
  t('★(4) 一般の言い方でも、人が選ばない限りどの欄にも入れない', pg0.chosen === 0 && Object.keys(pg0.fields).length === 0, pg0.fields);
  const pg = C.guessApply(gg, gg.cands.map((c) => c.key));
  t('(4) 全部選ぶと、次回まで・宿題は残された課題に見出しの順でつなぐ', pg.fields.issues === '・夜間の様子を記録する\n福祉用具の見積りを取る' && pg.fields.conclusion === '日中の見守りを続ける。' &&
    pg.fields.items === '歩行の見守り' && pg.fields.nextText === '6か月後' && pg.attendees.length === 1 && pg.fields.content === '甲野：転ばないか心配です。', pg.fields);
  const g4 = C.guess(['【決めたこと】', '週2回の入浴を続ける。', '■持ち帰り事項', '主治医に相談する。', '1. 各職種の意見', '架空の意見。'].join('\n'));
  t('(4) 【】・■・番号の見出しでも一般の言い方を候補にする', keys(g4) === 'conclusion,issues,content', keys(g4));
  t('★(4) 一般の言い方は parse の区切りにしない（「◆宿題：」は今も知らない印・印のある議事録の振り分けは変えない）', C.parse('◆結論：続ける\n◆宿題：なし').unknown.length === 1 &&
    C.parse('◆結論：続ける\n◆宿題：なし').fields.conclusion === '続ける\n◆宿題：なし' && C.guess(FULL).marked === true);
  t('(4) 文の中の「話し合いの結果…」「次回までに…」は見出しにしない', C.guess('話し合いの結果、架空の支援を続けることになりました。今後もご家族と相談しながら進めます。\n次回までに架空の書類をそろえる予定ですが、まだ日程は決まっていません。').cands.length === 0);
  t('(4) 「日時」は開催日の候補にしない（日付と時刻の1行を開催日の形で読めないため）', C.guess('日時：2026年11月1日 10:00〜10:30').cands.length === 0);
  /* 使い方（help.html の担当者会議の節）の見本は、そのまま貼れば全部の欄に入る形であること */
  {
    const H = require('fs').readFileSync(path.join(ROOT, 'help.html'), 'utf8');
    const at = H.indexOf('id="sec-care-meeting"'), end = H.indexOf('</section>', at);
    const ex = /<pre class="ex">([\s\S]*?)<\/pre>/.exec(at >= 0 ? H.slice(at, end) : '');
    const src = ex ? ex[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : '';
    const r = C.parse(src);
    t('★使い方の見本はそのまま振り分けられる（知らない印・知らせが無く、開催日・出席者も読める）', !!ex && r.found.length >= 8 && r.unknown.length === 0 && r.warns.length === 0 &&
      r.fields.heldDate === '2026-11-14' && r.attendees.length === 2, [r.found, r.unknown, r.warns]);
  }
}

console.log('\n— メニューの札の件数（前回から6か月だけ・2026-11-13 代表者の決定・台帳 CM-02） —');
{
  const D = '2026-11-13';
  const rs = [{ masterId: '1', active: true }, { masterId: '2', active: true }, { masterId: '3', active: true }, { masterId: '4', active: false },
    { masterId: '5', active: true, hospitalized: true }, { masterId: '6', active: true }, { masterId: '7', active: true }];
  const sum = { 1: { lastHeld: '2026-04-01' }, 2: { lastHeld: '2026-05-13' }, 3: { lastHeld: '2026-06-01' }, 4: { lastHeld: '2025-01-01' },
    5: { lastHeld: '2025-01-01' }, 6: { lastHeld: '2026-10-01' }, 7: { lastHeld: '壊れ' } };
  const r = C.menuDueSummary(rs, sum, D);
  t('過ぎた・今日で6か月は期限切れ、30日以内は30日以内（在籍・入院していない方・確定の日付がある方だけ）', r && r.overdue === 2 && r.soon === 1 && r.v === 1 && r.cm === true && r.at === D, r);
  t('戻り値は件数と日付だけ', r && Object.keys(r).sort().join(',') === 'at,cm,overdue,soon,v', r);
  t('1人ずつの知らせ（dueAlerts の interval）と同じ数え方', ['1', '2', '3', '6'].every((id) => {
    const a = C.dueAlerts({ today: D, meetings: [{ heldDate: sum[id].lastHeld, status: 'final' }], hospitalized: false }).filter((x) => x.kind === 'interval');
    const lv = a.length ? a[0].level : '';
    return (lv === 'high') === ['1', '2'].includes(id) && (lv === 'mid') === (id === '3');
  }));
  t('記録の無い方・認定の期限は数えない', C.menuDueSummary([{ masterId: '1', active: true }], {}, D).overdue === 0 && C.menuDueSummary([{ masterId: '1', active: true }], {}, D).soon === 0);
  t('今日が日付でない・名簿や要約の形が違う時は null', C.menuDueSummary(rs, sum, '2026/11/13') === null && C.menuDueSummary(null, sum, D) === null && C.menuDueSummary(rs, null, D) === null);
}

console.log('\n— 9. ほかの形の表から取り込む（2026-11-17 代表者の決定・台帳 CM-03） —');
{
  /* 9-1 表を読む */
  const tb = C.impTable('﻿氏名,開催日,内容\r\n甲野 一郎,2024/4/1,"1行目\r\n2行目、""引用"",と区切り"\r\n\r\n,,\r\n乙野 花子,2024/5/2,');
  t('1-1 カンマの表を読む（BOM を落とす・CRLF・空の行は飛ばす）', tb.ok && tb.sep === ',' && tb.header.join('|') === '氏名|開催日|内容' && tb.rows.length === 2, tb);
  t('1-2 引用符の中の改行・区切り・"" を読む', tb.ok && tb.rows[0][2] === '1行目\n2行目、"引用",と区切り', tb.ok && tb.rows[0][2]);
  t('1-3 最後の空のセルも数える（列の数がそろう）', tb.ok && tb.rows[1].length === 3 && tb.rows[1][2] === '' && tb.ragged === 0, tb.ok && tb.rows[1]);
  const tt = C.impTable('氏名\t開催日\t場所\n甲野 一郎\t2024/4/1\t相談室,1\r乙野 花子\t2024/5/2\t"居室\n前"');
  t('1-4 1行目にタブがあればタブで分ける（カンマはセルの中身・CR だけの改行も行の終わり）', tt.ok && tt.sep === '\t' && tt.rows.length === 2 && tt.rows[0][2] === '相談室,1' && tt.rows[1][2] === '居室\n前', tt);
  const tq = C.impTable('氏名,開催日\n甲野 a"b,2024/4/1');
  t('1-5 引用符で始まらないセルの途中の " は文字のまま', tq.ok && tq.rows[0][0] === '甲野 a"b', tq);
  const tr = C.impTable('a,b,c\n1,2\n1,2,3,4');
  t('1-6 列の数が見出しと違う行は読み、数だけ知らせる', tr.ok && tr.rows.length === 2 && tr.ragged === 2, tr);
  const uq = C.impTable('氏名,内容\n甲野 一郎,"閉じない\n乙野 花子,2024/5/2');
  t('1-7 引用符が閉じないまま終われば読まない（残りを1セルに飲み込まない・例外を出さない）', uq.ok === false && uq.reason === 'quote' && !!uq.message, uq);
  t('1-8 空・空白だけは読まない', C.impTable('').reason === 'empty' && C.impTable('\n , \n').reason === 'empty' && C.impTable(null).reason === 'empty');
  const many = 'h\n' + Array.from({ length: 2001 }, (_, i) => 'r' + i).join('\n');
  const fit = 'h\n' + Array.from({ length: 2000 }, (_, i) => 'r' + i).join('\n');
  t('1-9 見出しを除いて 2,000 行までは読み、超えたら止める', C.impTable(fit).ok && C.impTable(fit).rows.length === 2000 && C.impTable(many).ok === false && C.impTable(many).reason === 'tooMany' && C.IMP_ROWS_MAX === 2000, C.impTable(many).reason);
  const big = 'h\n' + 'あ'.repeat(Math.ceil(2 * 1024 * 1024 / 3) + 1);
  t('1-10 2MB（UTF-8 のバイト数）を超えたら止める', C.impTable(big).ok === false && C.impTable(big).reason === 'tooBig' && C.IMP_BYTES_MAX === 2 * 1024 * 1024, C.impTable(big).reason);
  t('1-11 上限は limits で変えられる', C.impTable('h\n1\n2\n3', { rows: 2 }).reason === 'tooMany' && C.impTable('h\n1', { bytes: 2 }).reason === 'tooBig');
  const slow = Date.now(); C.impTable('"' + '""'.repeat(200000) + '"\n' + ',"'.repeat(50000) + '"');
  t('1-12 引用符の多い表でも時間がかからない（1秒未満）', Date.now() - slow < 1000, Date.now() - slow);
  const lead = C.impTable('\n \r\n氏名\t開催日\n甲野 一郎\t2024/4/1');
  t('1-13 先頭に空の行がある貼り付けでも、見出しの行で区切りを決める', lead.ok && lead.sep === '\t' && lead.header.join('|') === '氏名|開催日' && lead.rows[0][1] === '2024/4/1', lead);

  /* 9-2 文字コード（採用管理の decodeCsv と同じ答え） */
  const A = require(path.join(ROOT, 'ats-calc.js'));
  const dec = (l) => new TextDecoder(l);
  const u8 = new TextEncoder().encode('氏名,開催日\n甲野 一郎,2024/4/1');
  const bom = Uint8Array.from([0xEF, 0xBB, 0xBF, ...u8]);
  const sj = Uint8Array.from([0x8E, 0x81, 0x96, 0xBC, 0x2C, 0x41]);  // 「氏名,A」の Shift_JIS
  const same = (b) => JSON.stringify(C.impDecode(b, dec)) === JSON.stringify(A.decodeCsv(b, dec));
  t('2-1 UTF-8 はそのまま読む', C.impDecode(u8, dec).enc === 'UTF-8' && C.impDecode(u8, dec).text.startsWith('氏名'));
  t('2-2 Shift_JIS は読み直す', C.impDecode(sj, dec).enc === 'Shift_JIS' && C.impDecode(sj, dec).text === '氏名,A', C.impDecode(sj, dec));
  t('2-3 UTF-8・BOM つき・Shift_JIS・空で decodeCsv と同じ答え', same(u8) && same(bom) && same(sj) && same(new Uint8Array(0)));
  const bomT = C.impTable(C.impDecode(bom, dec).text);
  t('2-4 BOM つきを読んでも見出しの1列目は「氏名」', bomT.ok && bomT.header[0] === '氏名', bomT.header);
  const broken = (l) => { if (l === 'shift_jis') throw new Error('x'); return new TextDecoder(l); };
  t('2-5 Shift_JIS を作れない時も decodeCsv と同じ', JSON.stringify(C.impDecode(sj, broken)) === JSON.stringify(A.decodeCsv(sj, broken)));

  /* 9-3 見出しから欄の候補 */
  const g = C.impGuessCols(['氏名', '開催年月日', '場所', '参加者', '検討項目', '内容', '結論', '課題', '次回', '開催時間', '回数', '作成者', '作成日']);
  t('3-1 一般の語の見出しを欄に当てる', g.map.join(',') === 'sourceName,heldDate,place,attendees,items,content,conclusion,issues,nextText,timeText,count,author,createdDate', g.map);
  t('3-2 様式の欄の名前・ALIASES も当たる（全角・空白・かっこは無視）', C.impGuessCols(['利用者名', '会議出席者', '次回開催予定', '（開催日）', 'ｹﾝﾄｳ']).map.slice(0, 4).join(',') === 'sourceName,attendees,nextText,heldDate');
  const gd = C.impGuessCols(['氏名', '利用者氏名', '開催日', '備考']);
  t('3-3 同じ欄に2列が当たれば両方「入れない」にして知らせる', gd.map.join(',') === ',,heldDate,' && gd.cols[0].why === 'dup' && gd.cols[1].why === 'dup' && gd.warns.some((w) => /2 つ/.test(w)), gd);
  t('3-4 どれにも当たらない列は「入れない」にして知らせる', gd.cols[3].why === 'none' && gd.warns.some((w) => /備考/.test(w)), gd.cols[3]);
  const gk = C.impGuessCols(['開催の理由', '開催理由', '会議の目的', '']);
  t('3-5 開催の理由の列は当てない（知らせる）・空の見出しは入れない', gk.map.every((k) => k === '') && gk.cols.slice(0, 3).every((c) => c.why === 'kind') && gk.cols[3].why === 'empty' && gk.warns.filter((w) => /開催の理由/.test(w)).length === 3, gk);
  t('3-6 一語の呼び方（場所）は parse の区切りにならないまま（ALIASES は今のまま）', C.parse('◆利用者名：甲野 一郎\n◆場所：相談室').unknown.length === 1 && C.parse('◆開催年月日：2026/10/1').fields.heldDate === '2026-10-01');

  /* 9-4 取り込みの日付 */
  t('4-1 normDate で読める形はそのまま', ['2024/4/1', '2024-04-01', '2024年4月1日', '令和6年4月1日', 'R6.4.1', '2024/4/1（月）'].every((s) => C.impDate(s) === '2024-04-01'));
  t('4-2 平成・H を読む（元年も）', C.impDate('平成31年4月30日') === '2019-04-30' && C.impDate('H30.4.1') === '2018-04-01' && C.impDate('h30/4/1') === '2018-04-01' && C.impDate('平成元年1月8日') === '1989-01-08');
  t('4-3 平成の外の日付は読まない', C.impDate('平成31年5月1日') === '' && C.impDate('平成元年1月7日') === '' && C.impDate('平成32年1月1日') === '');
  t('4-4 後ろの時刻を外して読む（秒つき・T 区切りも）', C.impDate('2024/4/1 0:00') === '2024-04-01' && C.impDate('2024/04/01 14:30:00') === '2024-04-01' && C.impDate('2024-04-01T09:00') === '2024-04-01' && C.impDate('令和6年4月1日 14:00') === '2024-04-01');
  t('4-5 8桁の数字を読む（ない日は読まない）', C.impDate('20240401') === '2024-04-01' && C.impDate('20240230') === '' && C.impDate('20241301') === '');
  t('4-6 Excel の通し番号・月日の順が分からない形・「4月」・空は読まない', ['45383', '1/2/2024', '4/1', '4月', '2024年4月', '', null, '   ', '2024/4/1 25:00x'].every((s) => C.impDate(s) === ''));
  t('4-7 normDate の答えは今のまま（平成・時刻つき・8桁は読まない）', C.normDate('平成30年4月1日') === '' && C.normDate('2024/4/1 0:00') === '' && C.normDate('20240401') === '' && C.normDate('2024/4/1') === '2024-04-01');
  t('4-8 数字の間に空白が残る形は読まない（4月12日と読み違えない）・区切りの前後の空白は読む', C.impDate('2024/4/1 2') === '' && C.impDate('2024 4 1') === '' && C.impDate('2024 / 4 / 1') === '2024-04-01' && C.impDate('令和6年 4月 1日') === '2024-04-01');

  /* 9-5 1行を記録の形に */
  const map = ['sourceName', 'heldDate', 'place', 'timeText', 'count', 'attendees', 'attendees', 'content', 'content', 'kind', ''];
  const r1 = C.impRow([' 甲野 一郎 ', '2024/4/1 0:00', '相談室', '14:00〜14:30', '第2回', '介護支援専門員／丙野 三郎、看護師／丁野 四郎', '家族／甲野 花子;介護職員／戊野 五郎', '前半', '後半', '新規', '捨てる列'], map);
  t('5-1 欄の名前は今の保存の形（FIELDS の key）', Object.keys(r1.rec).sort().join(',') === C.FIELDS.map((f) => f.key).sort().join(','), Object.keys(r1.rec));
  t('5-2 前後の空白を除き、日付・時間・回数をそろえる', r1.rec.sourceName === '甲野 一郎' && r1.rec.heldDate === '2024-04-01' && r1.rec.timeText === '14:00〜14:30' && r1.rec.count === '2' && r1.rec.place === '相談室', r1.rec);
  t('5-3 出席者は「、」「;」で分け、複数の列もまとめる', r1.rec.attendees.length === 4 && r1.rec.attendees[0].role === '介護支援専門員' && r1.rec.attendees[3].name === '戊野 五郎', r1.rec.attendees);
  t('5-4 同じ欄に当てた複数の列は改行でつなぐ', r1.rec.content === '前半\n後半', r1.rec.content);
  t('5-5 開催の理由は入れない（列を当てても空）・「入れない」の列は捨てる', r1.rec.kind === '' && !JSON.stringify(r1.rec).includes('捨てる列'), r1.rec.kind);
  t('5-6 全部読めれば知らせは無い', r1.warns.length === 0, r1.warns);
  const r2 = C.impRow(['乙野 花子', '1/2/2024', '', '昼ごろ', '多数', '丙野 三郎', '', '', '', '', ''], map);
  t('5-7 読めない日付・時間・回数は空にして知らせ、元の文字は raw に残す', r2.rec.heldDate === '' && r2.rec.timeText === '' && r2.rec.count === '' && r2.raw.heldDate === '1/2/2024' && r2.raw.timeText === '昼ごろ' &&
    r2.warns.filter((w) => /開催日|開催時間|開催回数/.test(w)).length === 3, r2);
  t('5-8 所属の無い出席者は知らせる（parseAttendees と同じ）', r2.rec.attendees.length === 1 && r2.warns.some((w) => /所属/.test(w)), r2.warns);
  const r3 = C.impRow(['甲野 一郎', '2024/4/1', 'x'.repeat(150)], ['sourceName', 'heldDate', 'place']);
  t('5-9 長い欄は切り詰めない', r3.rec.place.length === 150, r3.rec.place.length);
  t('5-10 セルが足りない行・map が無い時も例外を出さない', C.impRow(['甲野 一郎'], map).rec.heldDate === '' && C.impRow(null, null).rec.sourceName === '');
  t('5-11 セルの中の CRLF は LF にそろえる', C.impRow(['a\r\nb'], ['content']).rec.content === 'a\nb');

  /* 9-6 行ごとの判定（名簿5名・同名2名・退去1名を含む・すべて架空） */
  const roster = [
    { masterId: '101', name: '甲野 一郎', active: true },
    { masterId: '102', name: '乙野 花子', active: true },
    { masterId: '103', name: '乙野 花子', active: true },
    { masterId: '104', name: '丙野 三郎', active: false },
    { masterId: '105', name: '丁野 四郎', active: true }
  ];
  const TODAY = '2026-11-17';
  const rec = (name, held, extra) => Object.assign(C.impRow([name, held], ['sourceName', 'heldDate']).rec, extra || {});
  const rows = [
    C.impRow(['甲野　一郎 様', '2024/4/1'], ['sourceName', 'heldDate']),      // 0 new（全角空白・様は除く）
    { rec: rec('丙野 三郎', '2023-01-10') },                                    // 1 new（退去した方も数える）
    { rec: rec('乙野 花子', '2024-05-01') },                                    // 2 ambiguous（同名2名）
    { rec: rec('戊野 五郎', '2024-05-01') },                                    // 3 unmatched
    { rec: rec('', '2024-05-01') },                                             // 4 unmatched（空）
    { rec: rec('丁野 四郎', '1/2/2024') },                                      // 5 baddate
    { rec: rec('丁野 四郎', '2026-11-18') },                                    // 6 future
    { rec: rec('丁野 四郎', '2026-11-17') },                                    // 7 new（今日は先の日付でない）
    { rec: rec('甲野 一郎', '2024-06-01', { content: 'あ'.repeat(5001) }) },    // 8 toolong
    { rec: rec('甲野 一郎', '2024-07-01') },                                    // 9 infile
    { rec: rec('甲野 一郎', '2024-07-01', { place: '別の行' }) },               // 10 infile
    { rec: rec('丁野 四郎', '2024-08-01') },                                    // 11 infile（12 が上限超えでも重なりは数える）
    { rec: rec('丁野 四郎', '2024-08-01', { items: 'い'.repeat(2001) }) },      // 12 toolong
    { rec: rec('甲野 一郎', '2024-04-02', { attendees: Array.from({ length: 21 }, () => ({ role: 'a', name: 'b' })) }) } // 13 toolong（出席者 21 名）
  ];
  const want = ['new', 'new', 'ambiguous', 'unmatched', 'unmatched', 'baddate', 'future', 'new', 'toolong', 'infile', 'infile', 'infile', 'toolong', 'toolong'];
  const p = C.impPlan(rows, roster, TODAY);
  t('6-1 行ごとの判定', p && p.items.map((x) => x.status).join(',') === want.join(','), p && p.items.map((x) => x.status));
  t('6-2 送る候補には番号・名簿の氏名・送信の印が付く（退去した方は active:false）', p.items[0].id === '101' && p.items[0].name === '甲野 一郎' && p.items[0].key === 'impc-101-20240401' &&
    p.items[1].id === '104' && p.items[1].active === false && p.items[1].key === 'impc-104-20230110', [p.items[0], p.items[1]]);
  t('6-3 送る候補でない行には送信の印が無い', p.items.filter((x) => x.status !== 'new').every((x) => x.key === ''));
  const roster2 = roster.map((r) => r.masterId === '103' ? Object.assign({}, r, { active: false }) : r);
  t('6-4 同名2名は片方が退去でも入れない', p.items[2].status === 'ambiguous' && p.items[2].id === '' && C.impPlan([rows[2]], roster2, TODAY).items[0].status === 'ambiguous');
  t('6-5 上限超えは checkSave の理由を返し、切り詰めない', /5000 字/.test(p.items[8].stop) && p.items[8].rec.content.length === 5001 && /20 名/.test(p.items[13].stop), [p.items[8].stop, p.items[13].stop]);
  t('6-6 件数', JSON.stringify(p.counts) === JSON.stringify({ new: 3, unmatched: 2, ambiguous: 1, baddate: 1, future: 1, toolong: 3, infile: 3 }), p.counts);
  const order = rows.map((_, i) => i).reverse();
  const order2 = [5, 12, 0, 9, 3, 13, 1, 11, 7, 2, 10, 6, 4, 8];
  const same2 = (ord) => { const q = C.impPlan(ord.map((i) => rows[i]), roster, TODAY); return ord.every((orig, j) => q.items[j].status === p.items[orig].status && q.items[j].key === p.items[orig].key); };
  t('6-7 行の順を変えても、元の行ごとの判定は同じ', same2(order) && same2(order2));
  t('6-8 名簿の順を変えても同じ', C.impPlan(rows, roster.slice().reverse(), TODAY).items.map((x) => x.status).join(',') === want.join(','));
  t('6-9 rec をそのまま渡してもよい', C.impPlan([rec('甲野 一郎', '2024-04-01')], roster, TODAY).items[0].status === 'new');
  t('6-10 今日が日付でない・形が違う時は null', C.impPlan(rows, roster, '2026/11/17') === null && C.impPlan(null, roster, TODAY) === null && C.impPlan(rows, null, TODAY) === null);
  t('6-11 番号の形が違う方は送る候補にしない', C.impPlan([rec('甲野 一郎', '2024-04-01')], [{ masterId: 'a b<', name: '甲野 一郎' }], TODAY).items[0].status === 'unmatched');
  t('6-12 名簿の氏名の無い行は数えない', C.impPlan([rec('甲野 一郎', '2024-04-01')], roster.concat([{ masterId: '106', name: '' }, null]), TODAY).items[0].status === 'new');
  t('6-13 行の知らせ（impRow の warns）は引き継ぐ', C.impPlan([C.impRow(['甲野 一郎', '2024/4/1', '昼'], ['sourceName', 'heldDate', 'timeText'])], roster, TODAY).items[0].warns.length === 1);

  /* 9-7 送信の印 */
  t('7-1 impc-<利用者No>-<YYYYMMDD>', C.impKey('101', '2024-04-01') === 'impc-101-20240401' && C.impKey(7, '2026-01-31') === 'impc-7-20260131');
  t('7-2 番号・日付の形が違えば空', C.impKey('', '2024-04-01') === '' && C.impKey('1 0', '2024-04-01') === '' && C.impKey('101', '2024/4/1') === '' && C.impKey('101', '2024-02-30') === '' && C.impKey(null, null) === '' && C.impKey('x'.repeat(33), '2024-04-01') === '');

  /* 9-8 危ない値は文字のまま入る（実行しない・欄の引き当てで関数を返さない） */
  const evil = '<img src=x onerror=alert(1)>';
  const et = C.impTable('氏名,内容\n"' + evil + '","<script>alert(1)</script>"');
  t('8-1 表の中の山かっこはそのまま文字', et.ok && et.rows[0][0] === evil && et.rows[0][1] === '<script>alert(1)</script>');
  const er = C.impRow([evil, '2024/4/1', '=CMD()', evil], ['sourceName', 'heldDate', 'content', 'attendees']);
  t('8-2 記録の形にしても文字のまま（式の印 = も変えない）', er.rec.sourceName === evil && er.rec.content === '=CMD()' && er.rec.attendees[0].name === evil, er.rec);
  t('8-3 危ない氏名は名簿と照合できない', C.impPlan([er], roster, TODAY).items[0].status === 'unmatched');
  const eg = C.impGuessCols(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']);
  t('8-4 見出しが constructor・__proto__ などでも欄に当てない', eg.map.every((k) => k === '') && eg.cols.every((c) => c.why === 'none'), eg.map);
  const ep = C.impRow(['甲野 一郎', '2024/4/1'], ['__proto__', 'constructor']);
  t('8-5 map に変な名前があっても入れない', ep.rec.sourceName === '' && ep.rec.heldDate === '' && Object.getPrototypeOf(ep.rec) === Object.prototype);
  t('8-6 番号に危ない値が入った名簿では送信の印を作らない', C.impKey('<x>', '2024-04-01') === '' && C.impKey('101-20240401"', '2024-04-01') === '');
}

console.log('— 9. 審査の指摘（2026-11-17）の直し —');
{
  const a1 = C.impRow(['家族:長女,ケアマネ:丙野 三郎'], ['attendees']).rec.attendees;
  const a2 = C.impRow(['家族／甲野 花子，介護職員／戊野 五郎'], ['attendees']).rec.attendees;
  t('9-1 出席者の1セルを半角・全角のカンマで並べた時も1名ずつに分ける', a1.length === 2 && a1[1].name === '丙野 三郎' && a2.length === 2 && a2[0].role === '家族' && a2[1].name === '戊野 五郎', [a1, a2]);
  const s1 = C.impTable('"氏\n名"\t開催日\n甲野 一郎\t2024/4/1');
  const s2 = C.impTable('"氏\t名",開催日\n甲野 一郎,2024/4/1');
  t('9-2 区切りは引用符の中のタブ・改行を数えずに決める', s1.ok && s1.sep === '\t' && s1.header.length === 2 && s2.ok && s2.sep === ',' && s2.header.length === 2, [s1.sep, s1.header, s2.sep, s2.header]);
  const w1 = C.impRow(['2024/4/1 10:00'], ['heldDate']), w2 = C.impRow(['2024/4/1 10:00', '10:00〜11:00'], ['heldDate', 'timeText']), w3 = C.impRow(['2024/4/1'], ['heldDate']);
  const timeWarn = (r) => r.warns.some((w) => /開催日」の列の時刻/.test(w));
  t('9-3 開催日の列に時刻があり開催時間が空の時だけ知らせる', w1.rec.heldDate === '2024-04-01' && timeWarn(w1) && !timeWarn(w2) && !timeWarn(w3), [w1.warns, w2.warns, w3.warns]);
  const dupRoster = [{ masterId: '101', name: '甲野 一郎' }, { masterId: '101', name: '甲野 一郎', active: false }];
  const twoRoster = [{ masterId: '101', name: '甲野 一郎' }, { masterId: '102', name: '甲野 一郎', active: false }];
  const row = [{ rec: { sourceName: '甲野 一郎', heldDate: '2024-04-01' } }];
  t('9-4 名簿に同じ番号の方が2回あっても1名に数え、番号の違う同名2名は今までどおり入れない',
    C.impPlan(row, dupRoster, '2026-11-17').items[0].status === 'new' && C.impPlan(row, twoRoster, '2026-11-17').items[0].status === 'ambiguous');
}

console.log('\n— 10. 確定に足りない欄・手順・紙の2段組み・まとめての取り消し（2026-12-06 本人指示） —');
{
  const today = '2026-12-06';
  const full = { heldDate: '2026-12-01', createdDate: '2026-12-02', place: '架空の会議室', kind: '新規', attendees: [{ role: '介護支援専門員', name: '架空 担当' }],
    items: '架空の項目', content: '架空の内容', conclusion: '架空の結論', issues: 'なし', sourceName: '架空 一郎' };
  const g0 = C.finalGaps(full, { today, residentOk: true });
  t('10-1 全部そろった記録は足りない欄も確かめてほしい欄も無い', g0.need.length === 0 && g0.warn.length === 0, g0);
  const g1 = C.finalGaps({ items: '架空' }, { today, residentOk: false });
  t('10-1 足りない欄を全部並べる（利用者名・開催日・出席者・検討内容・結論）', JSON.stringify(g1.need.map((x) => x.key)) === JSON.stringify(['sourceName', 'heldDate', 'attendees', 'content', 'conclusion']), g1.need);
  t('10-1 確かめてほしい欄（残された課題・開催場所・開催の理由）は need に入れない', JSON.stringify(g1.warn.map((x) => x.key)) === JSON.stringify(['issues', 'place', 'kind']));
  t('10-1 開催日が今日より後・形の違いは理由を分ける', C.finalGaps(Object.assign({}, full, { heldDate: '2026-12-07' }), { today, residentOk: true }).need[0].why === '今日より後の日付です' &&
    C.finalGaps(Object.assign({}, full, { heldDate: '2026/12/01' }), { today, residentOk: true }).need[0].why === '形が違います（YYYY-MM-DD）');
  t('10-1 字数の超え・21名の出席者・40字を超える出席者も欄で示す', C.finalGaps(Object.assign({}, full, { content: 'あ'.repeat(5001) }), { today, residentOk: true }).need[0].key === 'content' &&
    C.finalGaps(Object.assign({}, full, { attendees: Array.from({ length: 21 }, (_, i) => ({ role: 'r', name: 'n' + i })) }), { today, residentOk: true }).need[0].key === 'attendees' &&
    C.finalGaps(Object.assign({}, full, { attendees: [{ role: 'あ'.repeat(41), name: '架空' }] }), { today, residentOk: true }).need[0].key === 'attendees');
  t('10-1 今日の日付が読めない時は欄の無い1件で止める', C.finalGaps(full, { today: '', residentOk: true }).need.some((x) => x.key === '' && /今日の日付/.test(x.why)));
  /* ★足りない欄が無い ⇔ checkFinal で止まらない（でたらめな記録 3000 件で確かめる） */
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  let agree = 0, warnAgree = 0, n = 3000, bad = null;
  for (let i = 0; i < n; i++) {
    const r = {
      heldDate: pick(['', '2026-12-01', '2026-12-07', '2026-13-01', '2026/12/01', today]),
      createdDate: pick(['', '2026-11-30', '2026-12-03', 'x']),
      kind: pick(['', '新規', 'でたらめ']), place: pick(['', '架空']),
      attendees: pick([[], [{ role: 'r', name: '' }], [{ role: 'r', name: '架空' }], Array.from({ length: 21 }, () => ({ role: 'r', name: 'n' })), [{ role: 'あ'.repeat(41), name: 'n' }], 'x']),
      items: pick(['', ' ', '架空']), content: pick(['', '架空', 'あ'.repeat(5001)]), conclusion: pick(['', '架空']), issues: pick(['', 'なし']),
      nextText: pick(['', 'あ'.repeat(201)])
    };
    const ctx = { today: pick([today, today, '']), residentOk: pick([true, true, false]) };
    const cf = C.checkFinal(r, ctx), gp = C.finalGaps(r, ctx);
    if ((cf.stop === '') === (gp.need.length === 0)) agree++; else if (!bad) bad = { r, ctx, cf, gp };
    if (JSON.stringify(cf.warns) === JSON.stringify(gp.warn.map((w) => w.label === '残された課題' ? '「残された課題」が空です（無ければ「なし」と書いてください）' : w.label === '開催場所' ? '「開催場所」が空です' : w.label === '開催の理由' ? '「開催の理由」が選ばれていません' : '作成年月日が開催日より前です'))) warnAgree++;
  }
  t('10-2 ★足りない欄が無い時だけ checkFinal で止まらない（でたらめな記録 3000 件で全部一致）', agree === n, bad);
  t('10-2 確かめてほしい欄は checkFinal の warns と同じ並び（3000 件）', warnAgree === n);
  t('10-2 同じ欄は need に1回だけ', [C.finalGaps({ heldDate: '2026/12/01', content: 'あ'.repeat(5001) }, { today, residentOk: true })].every((g) => new Set(g.need.map((x) => x.key)).size === g.need.length));
  const fs = (o) => C.flowSteps(o).map((x) => x.state).join(',');
  t('10-3 手順の状態（開いていない → 1が今ここ／足りない欄あり → 2／無し → 3／確定 → 全部済み）',
    fs({ opened: false, need: 3 }) === 'now,todo,todo' && fs({ opened: true, need: 2 }) === 'done,now,todo' && fs({ opened: true, need: 0 }) === 'done,done,now' && fs({ final: true }) === 'done,done,done' && fs() === 'now,todo,todo');
  const A = (k) => Array.from({ length: k }, (_, i) => ({ role: 'r' + i, name: 'n' + i }));
  const p0 = C.printAttRows([]), p9 = C.printAttRows(A(9)), p10 = C.printAttRows(A(10)), p11 = C.printAttRows(A(11)), p20 = C.printAttRows(A(20)), p22 = C.printAttRows(A(22));
  t('10-4 9名までは様式の3組×3段（0名も3段）', p0.mode === '3x3' && p0.rows.length === 3 && p0.rows.every((r) => r.length === 3 && r.every((x) => x === null)) && p9.mode === '3x3' && p9.rows[2][2].name === 'n8' && p9.rows[0][1].name === 'n1');
  t('10-4 10名から2段組み（左右2組）。左の段を上から先に埋める', p10.mode === '2col' && p10.rows.length === 5 && p10.rows[0][0].name === 'n0' && p10.rows[0][1].name === 'n5' && p10.rows[4][1].name === 'n9');
  t('10-4 奇数の時は右の段の最後が空', p11.rows.length === 6 && p11.rows[5][0].name === 'n5' && p11.rows[5][1] === null && p11.rows[4][1].name === 'n10');
  t('10-4 20名は10段に全員入る', p20.rows.length === 10 && p20.rows.flat().filter(Boolean).length === 20 && p20.rows[9][1].name === 'n19');
  t('10-4 保存できる人数を超えた分は表に入れない（画面が表の下に続ける）', p22.rows.flat().filter(Boolean).length === 20);
  const list = [
    { meetingId: 'M1', status: 'final', heldDate: '2026-04-01' }, { meetingId: 'M2', status: 'draft', heldDate: '2026-06-01' },
    { meetingId: 'M3', status: 'final', heldDate: '2026-05-01' }, { meetingId: 'M4', status: 'final', heldDate: '2026-03-01', deleted: true }, null ];
  const bt = C.bulkRemoveTargets(list, ['M1', 'M2', 'M3', 'M3', 'M4', 'M9', '', null]).map((m) => m.meetingId);
  t('10-5 まとめて取り消すのは確定で取り消されていない記録だけ・開催日の新しい順・同じ番号は1回', JSON.stringify(bt) === JSON.stringify(['M3', 'M1']), bt);
  t('10-5 選んでいない・形の違う入力では空', C.bulkRemoveTargets(list, []).length === 0 && C.bulkRemoveTargets(null, ['M1']).length === 0 && C.bulkRemoveTargets(list, 'M1').length === 0);
}

/* 11. 次回の担当者会議の候補日・招集の文・メニューの札（2026-12-09 本人指示） */
{
  const D = '2026-12-09';
  const nc = (o) => C.nextCandidates(Object.assign({ today: D }, o));
  let r = nc({ lastHeld: '2026-07-01', careCertStart: '2026-04-01', careCertEnd: '2027-01-31' });
  t('11-1 6か月と認定の更新の2つを日付の早い順に出す（6か月＝前回の6か月後・認定＝終わりの日）',
    r.list.length === 2 && r.list[0].kind === 'interval' && r.list[0].date === '2027-01-01' && r.list[0].left === 23
    && r.list[1].kind === 'cert' && r.list[1].date === '2027-01-31' && r.list[1].reason === '認定の更新' && r.next.kind === 'interval', r);
  r = nc({ lastHeld: '2027-01-10', careCertStart: '2026-04-01', careCertEnd: '2027-01-31', today: '2027-01-15' });
  t('11-2 次の認定の始まりの30日前から後に会議があれば認定の候補は出さない', !r.list.some((x) => x.kind === 'cert'), r);
  r = nc({ lastHeld: '2026-11-20', careCertStart: '2027-01-01', careCertEnd: '2027-12-31' });
  t('11-3 認定の始まりが先の日付の時はその前日を出す（30日前より前の会議は数えない）', r.list.some((x) => x.kind === 'cert' && x.date === '2026-12-31'), r);
  r = nc({ lastHeld: '2026-12-05', careCertStart: '2027-01-01', careCertEnd: '2027-12-31' });
  t('11-3b 始まりの30日前から後に会議があれば、次の終わりの日へ進む', r.list.some((x) => x.kind === 'cert' && x.date === '2027-12-31'), r);
  r = nc({ lastHeld: '2026-02-01', careCertStart: '2026-06-01', careCertEnd: '2027-05-31' });
  t('11-4 今の認定期間にまだ会議が無い時は始まりの前日（過ぎた日・left が負）', r.list.some((x) => x.kind === 'cert' && x.date === '2026-05-31' && x.left < 0), r);
  r = nc({ lastHeld: '2026-07-01', hospitalized: true });
  t('11-5 入院中は6か月を出さず、退院の予定日が無ければ日付なしで知らせる', !r.list.some((x) => x.kind === 'interval') && r.list.length === 1 && r.list[0].kind === 'discharge' && r.list[0].date === '' && r.next === null, r);
  r = nc({ lastHeld: '2026-07-01', hospitalized: true, dischargePlan: '2026-12-20' });
  t('11-6 退院の予定日を入れると、その日を開催の理由「退院・退所」の候補日にする', r.next && r.next.kind === 'discharge' && r.next.date === '2026-12-20' && r.next.reason === '退院・退所' && r.next.left === 11, r);
  t('11-6b 予定日の形が違えば日付なし', nc({ hospitalized: true, dischargePlan: '2026/12/20' }).list[0].date === '');
  const log = [{ field: 'hospitalized', val: true, ts: '2026-11-01T01:00:00Z' }, { field: 'hospitalized', val: false, ts: '2026-11-20T01:00:00Z' }];
  r = nc({ meetings: [{ heldDate: '2026-10-01', status: 'final' }], stateLog: log, hospitalized: false });
  t('11-7 退院した後に会議が無い時は退院した日（過ぎた日）', r.list.some((x) => x.kind === 'discharge' && x.date === '2026-11-20' && x.left < 0), r);
  r = nc({ meetings: [{ heldDate: '2026-11-25', status: 'final' }], stateLog: log, hospitalized: false });
  t('11-7b 退院した後に会議があれば退院の候補は出さない', !r.list.some((x) => x.kind === 'discharge'), r);
  r = nc({ meetings: [{ heldDate: '2026-07-01', status: 'final' }, { heldDate: '2026-12-01', status: 'draft' }, { heldDate: '2026-11-01', status: 'final', deleted: true }] });
  t('11-8 下書き・取り消しは数えない（確定した会議だけ）', r.next && r.next.date === '2027-01-01', r);
  t('11-9 記録も認定も無い・今日が日付でない時は候補なし', nc({}).list.length === 0 && C.nextCandidates({ today: 'x', lastHeld: '2026-07-01' }).list.length === 0);

  const base = { facility: '架空の家', resident: '架空 太郎', date: '2027-01-05', timeText: '14:00〜14:30', place: '1階 相談室',
    agenda: C.agendaDraft('認定の更新', '入浴の回数'), invitees: [{ role: 'ケアマネージャー（架空居宅）', name: '架空 花子' }, { role: 'ご家族（長女）', name: '架空 春子' }, { role: '訪問介護', name: '架空 一郎' }],
    sender: '架空 次郎', reason: '認定の更新', issued: '2026-12-09' };
  const iv = C.inviteText(base), txt = iv.lines.join('\n');
  t('11-10 招集の文に日時（曜日つき）・場所・議題の案・出席をお願いする方（ケアマネ・家族・事業所）を書く',
    iv.ok && txt.includes('日時　2027年1月5日（火）　14:00〜14:30') && txt.includes('場所　1階 相談室') && txt.includes('議題（案）')
    && txt.includes('要介護認定の更新に伴うケアプランの見直し') && txt.includes('前回の残された課題の確かめ')
    && txt.includes('・ケアマネージャー（架空居宅）　架空 花子\u69d8') && txt.includes('・ご家族（長女）　架空 春子\u69d8') && txt.includes('・訪問介護　架空 一郎\u69d8'), txt);
  t('11-11 表題・作った日・宛名・施設名・担当の行の位置を返す', iv.lines[iv.titleAt] === 'サービス担当者会議の開催のご案内' && iv.lines[iv.issuedAt] === '2026年12月9日'
    && iv.lines.includes('関係者各位') && iv.lines.includes('架空の家') && iv.lines.includes('担当　架空 次郎') && iv.lines[iv.lines.length - 1] === '以上', iv.lines);
  t('11-12 避ける語を使わない（ご無沙汰・昨今・さしあげ・平仮名のよろしく・ダッシュ2つ）', !/ご無沙汰|昨今|さしあげ|よろしく|——/.test(txt));
  t('11-13 日付が無い・氏名が無い・出席をお願いする方が0人の時は作らない',
    !C.inviteText(Object.assign({}, base, { date: '' })).ok && !C.inviteText(Object.assign({}, base, { resident: ' ' })).ok && !C.inviteText(Object.assign({}, base, { invitees: [{ role: ' ', name: '' }] })).ok);
  const iv2 = C.inviteText(Object.assign({}, base, { place: '', agenda: '', timeText: '', facility: '', sender: '', issued: '', reason: '', interval: true })), tx2 = iv2.lines.join('\n');
  t('11-14 場所・議題が空の時は「決まり次第お知らせします」・6か月の候補からなら6か月の理由・作った日なし', iv2.ok && tx2.includes('場所　（決まり次第お知らせします）') && tx2.includes('前回の会議から6か月') && iv2.issuedAt === -1 && iv2.lines[0] === '関係者各位', tx2);
  t('11-15 議題の案は理由ごと・残された課題が「なし」なら足さない・6か月の議題は6か月の候補の時だけ', C.agendaDraft('退院・退所', 'なし').split('\n').length === 2 && C.agendaDraft('退院・退所', '').includes('退院後の生活') && C.agendaDraft('', '', true).includes('6か月'));
  /* 反証レビュー 2026-12-09: 理由の空（開催の理由を選んでいない下書き）と「前回から6か月」を分ける */
  const ivBlank = C.inviteText(Object.assign({}, base, { reason: '' })).lines.join('\n');
  t('11-15b 開催の理由を選んでいない時は、文に6か月と言い切らない・議題にも6か月と書かない', !/6か月/.test(ivBlank) && !/6か月/.test(C.agendaDraft('', '')) && !/6か月/.test(C.agendaDraft('新規', '')), ivBlank);
  t('11-15c 区分変更・新規・状態の変化はそれぞれの議題、区分変更は理由の文も出す',
    C.agendaDraft('区分変更', '').includes('要介護度の変更') && C.agendaDraft('新規', '').includes('原案') && C.agendaDraft('状態の変化', '').includes('状態の変化')
    && C.inviteText(Object.assign({}, base, { reason: '区分変更' })).lines.join('\n').includes('要介護度の変更に合わせて開く'));
  /* 区分変更で認定期間の始まりが動いた方は「認定の更新」と呼ばない（画面の期限の知らせと同じ条件） */
  const ccN = C.nextCandidates({ today: '2026-12-09', meetings: [{ heldDate: '2026-10-01', status: 'final' }], careCertStart: '2026-11-15', careCertEnd: '2027-11-30',
    careLevelHistory: [{ note: '区分変更', changedAt: '2026-11-20' }] });
  t('11-15d 区分変更を記録した後に会議が無い方は、今の認定期間の始まりを区分変更として出し、その始まりを「認定の更新」とは呼ばない（次の更新は出す）',
    ccN.list.some((c) => c.kind === 'change' && c.reason === '区分変更' && c.date === '2026-11-20') && !ccN.list.some((c) => c.kind === 'cert' && c.date === '2026-11-14') && ccN.list.some((c) => c.kind === 'cert' && c.date === '2027-11-30'), ccN.list);
  const ccDone = C.nextCandidates({ today: '2026-12-09', meetings: [{ heldDate: '2026-11-25', status: 'final' }], careCertStart: '2026-11-15', careCertEnd: '2027-11-30',
    careLevelHistory: [{ note: '区分変更', changedAt: '2026-11-20' }] });
  t('11-15e 区分変更の後に確定した会議があれば区分変更の候補は出さない', !ccDone.list.some((c) => c.kind === 'change'), ccDone.list);
  const iv3 = C.inviteText(Object.assign({}, base, { resident: '<b>架空</b>', place: '"><img src=x>' }));
  t('11-16 危ない値は文字のまま（組むだけで HTML にしない）', iv3.lines.join('\n').includes('"><img src=x>') && iv3.lines.join('\n').includes('<b>架空</b>様'));

  const rs = [{ masterId: '1', active: true }, { masterId: '2', active: true }, { masterId: '3', active: true, hospitalized: true }, { masterId: '4', active: false }, { masterId: '5', active: true }];
  const sum = { '1': { lastHeld: '2026-06-15' }, '2': { lastHeld: '2026-11-01' }, '3': { lastHeld: '2026-01-01' }, '4': { lastHeld: '2026-01-01' }, '5': { lastHeld: '2026-11-01' } };
  const certs = { '2': { careCertStart: '2025-12-01', careCertEnd: '2026-12-31' }, '3': { careCertStart: '2026-02-01', careCertEnd: '2027-01-20' }, '4': { careCertEnd: '2026-12-10' } };
  const m = C.menuDueSummary(rs, sum, D, certs);
  t('11-17 認定期間を渡すと次回の候補日が過ぎた人数・30日以内の人数を足す（入院中は認定だけ・退去は数えない）',
    m.cand === true && m.cOver === 1 && m.cSoon === 2 && m.overdue === 0 && m.soon === 1, m);
  t('11-18 控えは件数と日付だけ（氏名・番号・日付の並びを入れない）', Object.keys(m).sort().join(',') === 'at,cOver,cSoon,cand,cm,overdue,soon,v', Object.keys(m));
  const m0 = C.menuDueSummary(rs, sum, D);
  t('11-19 認定期間を渡さない時は今までどおり（cand を足さない）', m0.cand === undefined && m0.cOver === undefined && m0.soon === 1, m0);
  t('11-20 認定期間の形が違う時も今までどおり', C.menuDueSummary(rs, sum, D, []).cand === undefined && C.menuDueSummary(rs, sum, D, 'x').cand === undefined);
}

/* 12 認定の申請の記録（入居者マスタの「認定の申請」・統合 0278）を候補日に反映する（本人指示 2026-12-30）。★架空の番号と日付だけ */
{
  const T = '2027-04-10', base = { today: T, lastHeld: '2027-03-01', careCertStart: '2026-06-01', careCertEnd: '2027-05-31' };
  const nc = (o) => C.nextCandidates(Object.assign({}, base, o));
  const plain = JSON.stringify(nc({}));
  t('12-1 記録を渡さない・空・形の違う記録は、前と同じ結果', [undefined, null, [], 'x', [{ kind: 'x', applied: '2027-04-01' }], [{ kind: 'renew', applied: 'x' }], [null]].every((a) => JSON.stringify(nc({ certApps: a })) === plain) && JSON.stringify(nc({ certTodo: false })) === plain);
  const cert = (o) => nc(o).list.find((c) => c.kind === 'cert');
  t('12-2 更新の候補の日付は変えず、注記に「申請がまだ」「申請中」「結果が届いています」を足す', cert({}).date === '2027-05-31' && cert({ certTodo: true }).date === '2027-05-31' && /2027-06-01 から・更新の申請がまだ/.test(cert({ certTodo: true }).label)
    && /・更新を申請中/.test(cert({ certApps: [{ kind: 'renew', applied: '2027-04-01', result: '', inHist: false }] }).label)
    && /・結果が届いています/.test(cert({ certApps: [{ kind: 'renew', applied: '2027-04-01', result: '2027-04-08', inHist: false }] }).label)
    && cert({ certApps: [{ kind: 'renew', applied: '2027-04-01', result: '2027-04-08', inHist: true }] }).label === cert({}).label, cert({ certTodo: true }));
  const ch = (o) => nc(o).list.filter((c) => c.kind === 'change');
  t('12-3 区分変更を申請中の時は、日付なしの知らせを出す', ch({ certApps: [{ kind: 'change', applied: '2027-04-01', result: '' }] }).length === 1 && ch({ certApps: [{ kind: 'change', applied: '2027-04-01', result: '' }] })[0].date === '' && /申請中/.test(ch({ certApps: [{ kind: 'change', applied: '2027-04-01', result: '' }] })[0].label));
  const got = ch({ certApps: [{ kind: 'change', applied: '2027-03-20', result: '2027-04-05', inHist: false }] });
  t('12-4 区分変更の結果が届き、履歴にまだ無い時は、結果が届いた日を候補に出す', got.length === 1 && got[0].date === '2027-04-05' && /結果が届いた/.test(got[0].label), got);
  t('12-5 履歴に入った後は、申請の記録からは出さない（履歴の記録を読む）', ch({ certApps: [{ kind: 'change', applied: '2027-03-20', result: '2027-04-05', inHist: true }] }).length === 0);
  t('12-6 結果の後に会議を開いていれば出さない', ch({ lastHeld: '2027-04-07', certApps: [{ kind: 'change', applied: '2027-03-20', result: '2027-04-05', inHist: false }] }).length === 0);
  const M = C.certAppsMap({ ok: true, ver: 1, today: T, rows: [{ rid: 'a', kind: 'change', applied: '2027-04-01', result: null, start: null, inHist: false }, { rid: 'a', kind: 'renew', applied: '2027-03-01', result: '2027-04-01', start: '2027-06-01', inHist: true }, { rid: '', kind: 'renew', applied: '2027-03-01' }, { rid: 'b', kind: 'zz', applied: '2027-03-01' }, { rid: 'c', kind: 'renew', applied: '2027-03-01', name: '出さない' }], todo: ['d', '', 5] });
  t('12-7 共通 DB の答えを番号ごとに分ける（形の違う行は捨てる・氏名などほかの項目は持たない）', M.a.apps.length === 2 && M.a.todo === false && !M.b && M.d.todo === true && M.d.apps.length === 0 && JSON.stringify(Object.keys(M.c.apps[0]).sort()) === '["applied","inHist","kind","result"]', M);
  t('12-8 読めない答えは null', [null, {}, { ok: false }, { ok: true, ver: 2, rows: [], todo: [] }, { ok: true, ver: 1, rows: [] }].every((d) => C.certAppsMap(d) === null));
  const rs = [{ masterId: 'a', name: '架空 一', hospitalized: false }], sum = { a: { lastHeld: '2027-03-01' } }, certs = { a: { careCertStart: '2026-06-01', careCertEnd: '2027-05-31' } };
  const s0 = JSON.stringify(C.menuDueSummary(rs, sum, T, certs));
  certs.a.apps = []; certs.a.todo = false;
  t('12-9 メニューの札の数え方は、記録が空なら前と同じ', JSON.stringify(C.menuDueSummary(rs, sum, T, certs)) === s0);
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
