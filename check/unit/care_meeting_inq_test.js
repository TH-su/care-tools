/* 担当者会議の記録：出席できない方への照会（care-meeting-calc.js の inq*・inquiryText・inquiryLayout）の試験（2026-12-20 本人指示）
   実行: node check/unit/care_meeting_inq_test.js
   守りたいこと:
     1. 相手の種類（事業所・主治医）の見当は所属か氏名の決まった語だけで決め、相手の印は「所属|氏名」から作る意味のない印（氏名を含まない・同じ相手は同じ印）
     2. 会議の目的の初めの文・回答の期限の既定（会議の3日前・今日より前なら今日・会議が過ぎていれば今日の7日後）
     3. 照会の文は決まった文言で1行ずつ組み、断りの文は決まった5つ。宛名は種類と所属・氏名の有無で4通り
     4. 回答の欄は lines に入れず、紙と PDF が枠を描く。PDF のファイル名に氏名・相手の名前を入れない
     5. PDF の指示は1通ごとにページを改め、長い議題は次のページへ続け、回答の欄の枠は紙の下まで（最低でも紙の高さの 1/4）
     6. 記録の中の照会の回答の行（【照会】YYYY-MM-DD 相手：要点）の往復・同じ行を2回足さない・上限・外す
     7. 照会の回答の行だけの「検討した項目」は空と数える（checkFinal・finalGaps）
     8. 台帳の行の形を確かめ、在籍でない方・期限の当日の照会は数えない。メニューの控えに足すのは数（inq）だけ
   ★氏名・所属・文はすべて架空。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(process.env.CARE_MEETING_CALC || path.join(ROOT, 'care-meeting-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const J = (x) => JSON.stringify(x);
const TODAY = '2026-12-20';

console.log('\n— 1. 相手の種類と印 —');
{
  t('INQ_KINDS は事業所・主治医の2つ', J(C.INQ_KINDS) === J([{ code: 'office', label: '事業所' }, { code: 'doctor', label: '主治医' }]));
  t('inqKindLabel', C.inqKindLabel('office') === '事業所' && C.inqKindLabel('doctor') === '主治医' && C.inqKindLabel('x') === '' && C.inqKindLabel() === '');
  const docs = [['架空医院', ''], ['', '架空 甲 医師'], ['主治医', '見本 乙'], ['架空クリニック', '見本 丙'], ['架空病院 内科', ''], ['架空診療所', ''], ['', 'Dr. 試験'], ['ＤＲ 見本', '']];
  t('Dr は大文字の D で始まる語の時だけ主治医（Andrew・children・Drive・dr は事業所・2026-12-20 反証レビュー）', [['Andrew 架空', ''], ['', 'children'], ['架空 Drive', ''], ['', 'dr 試験'], ['', 'ADR']].every((d) => C.inqKindGuess(d[0], d[1]) === 'office')
    && [['', 'Dr.試験'], ['架空 Dr', ''], ['', 'DR 見本']].every((d) => C.inqKindGuess(d[0], d[1]) === 'doctor'));
  t('医師・主治医・医院・クリニック・病院・診療所・Dr のどれかがあれば主治医（全角の Dr も）', docs.every((d) => C.inqKindGuess(d[0], d[1]) === 'doctor'), docs.map((d) => C.inqKindGuess(d[0], d[1])));
  t('ほかは事業所', ['架空訪問介護 サービス提供責任者', '架空デイ', '見本福祉用具', ''].every((r) => C.inqKindGuess(r, '見本 丁') === 'office'));
  const k1 = C.inqKey('架空訪問介護', '見本 甲');
  t('印は 0-9a-z の 4〜40 字', /^[0-9a-z]{4,40}$/.test(k1), k1);
  t('同じ相手は同じ印（全角・半角と空白の違いはそろえる）', C.inqKey('架空訪問介護 ', '見本　甲') === k1 && C.inqKey('架空訪問介護', '見本甲') === k1);
  t('所属と氏名の境目は印に効く（所属|氏名）', C.inqKey('架空訪問介護見本', '甲') !== k1);
  t('違う相手は違う印', C.inqKey('架空訪問介護', '見本 乙') !== k1 && C.inqKey('架空医院', '') !== C.inqKey('', '架空医院'));
  t('所属も氏名も空なら空', C.inqKey('', '') === '' && C.inqKey(' ', '　') === '' && C.inqKey() === '');
  t('印に氏名・所属の文字は入らない', !/[^\x00-\x7f]/.test(k1));
}

console.log('\n— 2. 会議の目的・回答の期限の既定 —');
{
  t('認定の更新', C.inqPurpose('認定の更新') === '要介護認定の更新に合わせて、ケアプランを見直すため');
  t('区分変更', C.inqPurpose('区分変更') === '要介護度の変更に合わせて、ケアプランを見直すため');
  t('退院・退所', C.inqPurpose('退院・退所') === '退院に合わせて、ケアプランを見直すため');
  t('新規', C.inqPurpose('新規') === 'ケアプランの原案について、ご意見を伺うため');
  t('状態の変化', C.inqPurpose('状態の変化') === '心身の状態の変化に合わせて、ケアプランを見直すため');
  t('6か月（理由が上のどれでもない時だけ）', C.inqPurpose('', true) === '前回の会議から6か月になるのに合わせて、ケアプランを評価し見直すため'
    && C.inqPurpose('その他', true) === '前回の会議から6か月になるのに合わせて、ケアプランを評価し見直すため' && C.inqPurpose('認定の更新', true) === '要介護認定の更新に合わせて、ケアプランを見直すため');
  t('ほか', C.inqPurpose('', false) === 'ケアプランについて、担当の皆様のご意見を伺うため' && C.inqPurpose('その他') === 'ケアプランについて、担当の皆様のご意見を伺うため');
  t('期限の既定は会議の3日前', C.inqDueDefault('2027-01-20', TODAY) === '2027-01-17');
  t('3日前が今日より前なら今日', C.inqDueDefault('2026-12-21', TODAY) === TODAY && C.inqDueDefault(TODAY, TODAY) === TODAY);
  t('3日前がちょうど今日', C.inqDueDefault('2026-12-23', TODAY) === TODAY);
  t('会議の日が今日より前・形が違う時は今日の7日後', C.inqDueDefault('2026-12-19', TODAY) === '2026-12-27' && C.inqDueDefault('2026/12/30', TODAY) === '2026-12-27' && C.inqDueDefault('', TODAY) === '2026-12-27' && C.inqDueDefault('2026-02-30', TODAY) === '2026-12-27');
  t('今日が日付でない時は空', C.inqDueDefault('2027-01-20', '') === '');
}

console.log('\n— 3. 照会の文 —');
const base = () => ({ facility: '架空の施設', sender: '見本 担当', resident: '架空 甲', to: { role: '架空訪問介護', name: '見本 乙', kind: 'office' },
  date: '2027-01-15', timeText: '14:00〜14:30', place: '架空の相談室', purpose: '要介護認定の更新に合わせて、ケアプランを見直すため',
  agenda: '・架空の議題1\n架空の議題2\n\n', ask: '夜間の様子\n\n入浴の回数', due: '2027-01-12', issued: TODAY });
{
  const r = C.inquiryText(base());
  const want = [
    '2026年12月20日',
    '架空訪問介護　見本 乙様',
    '',
    '架空の施設',
    '担当　見本 担当',
    '',
    'サービス担当者会議に係る照会（依頼）',
    '',
    'お世話になっております。',
    '架空 甲様のサービス担当者会議を、下記のとおり開きます。',
    'ご出席が難しいと伺っておりますので、書面でご意見をいただけますと幸いです。',
    'お忙しいところ恐れ入りますが、2027年1月12日（火）までに、下の回答の欄にご記入のうえお返しくださいますよう、どうぞ宜しくお願いいたします。',
    '',
    '記',
    '',
    '会議の日時　2027年1月15日（金）　14:00〜14:30',
    '場所　架空の相談室',
    '会議の目的　要介護認定の更新に合わせて、ケアプランを見直すため',
    '検討する項目',
    '　・架空の議題1',
    '　・架空の議題2',
    '特に伺いたいこと',
    '　夜間の様子',
    '　入浴の回数',
    '回答の期限　2027年1月12日（火）',
    '',
    '以上'
  ];
  t('文言は一字一句決まりどおり', r.ok && J(r.lines) === J(want), r.lines);
  t('題・題の行・作った日の行・宛名の行', r.title === 'サービス担当者会議に係る照会（依頼）' && r.lines[r.titleAt] === r.title && r.issuedAt === 0 && r.toAt === 1);
  t('回答の欄は lines に入れず別に返す', J(r.answer) === J({ title: '回答の欄', rows: ['回答日　　　　年　　　月　　　日', '所属（職種）・氏名', 'ご意見・サービスを行ううえで留意すること'] })
    && !r.lines.some((l) => /回答の欄$|回答日　/.test(l)));
  const o2 = Object.assign(base(), { facility: '', sender: '', issued: '', place: '', purpose: '', agenda: '', ask: '  ', timeText: '' });
  const r2 = C.inquiryText(o2);
  t('作った日・施設・担当・場所・目的・議題・伺いたいことが無い時', r2.ok && J(r2.lines.slice(0, 4)) === J(['架空訪問介護　見本 乙様', '', 'サービス担当者会議に係る照会（依頼）', ''])
    && r2.issuedAt === -1 && r2.toAt === 0 && r2.titleAt === 2
    && r2.lines.indexOf('場所　（決まり次第お知らせします）') >= 0 && r2.lines.indexOf('会議の目的　ケアプランについて、担当の皆様のご意見を伺うため') >= 0
    && r2.lines.indexOf('　・（決まり次第お知らせします）') >= 0 && r2.lines.indexOf('特に伺いたいこと') < 0 && r2.lines.indexOf('会議の日時　2027年1月15日（金）') >= 0, r2.lines);
  const r3 = C.inquiryText(Object.assign(base(), { facility: '架空の施設', sender: '' }));
  t('施設だけある時も空行を入れる', J(r3.lines.slice(1, 5)) === J(['架空訪問介護　見本 乙様', '', '架空の施設', '']));
  /* 宛名の4通り（×2種類） */
  const to = (role, name, kind) => C.inquiryText(Object.assign(base(), { to: { role, name, kind } })).lines[1];
  t('主治医: 所属と氏名', to('架空医院', '試験 甲', 'doctor') === '架空医院　試験 甲先生');
  t('主治医: 氏名が無い', to('架空医院', '', 'doctor') === '架空医院　主治医の先生');
  t('主治医: 所属が無い', to('', '試験 甲', 'doctor') === '試験 甲先生');
  t('事業所: 所属と氏名', to('架空デイ', '見本 丙', 'office') === '架空デイ　見本 丙様');
  t('事業所: 氏名が無い', to('架空デイ', '', 'office') === '架空デイ　ご担当者様');
  t('事業所: 所属が無い', to('', '見本 丙', 'office') === '見本 丙様');
  t('種類が無い時は見当（医院→主治医）', to('架空医院', '', '') === '架空医院　主治医の先生' && to('架空デイ', '', 'x') === '架空デイ　ご担当者様');
  /* 断り */
  const why = (o) => C.inquiryText(Object.assign(base(), o)).why;
  t('氏名なし', why({ resident: ' ' }) === '開いている方の氏名がありません');
  t('日付でない', why({ date: '2027/01/15' }) === '日付を入れてください（YYYY-MM-DD）' && why({ date: '2027-02-30' }) === '日付を入れてください（YYYY-MM-DD）');
  t('相手が空', why({ to: { role: ' ', name: '' } }) === '照会する相手を選んでください' && why({ to: null }) === '照会する相手を選んでください');
  t('期限が日付でない', why({ due: '' }) === '回答の期限を入れてください' && why({ due: '2027-1-12' }) === '回答の期限を入れてください');
  t('期限が出す日より前', why({ due: '2026-12-19' }) === '回答の期限が、出す日より前です' && C.inquiryText(Object.assign(base(), { due: TODAY })).ok === true);
  t('作った日が無い時は期限の前後を見ない', C.inquiryText(Object.assign(base(), { issued: '', due: '2026-01-01' })).ok === true);
  t('断りは ok:false と why だけ', J(Object.keys(C.inquiryText({}))) === J(['ok', 'why']));
}

console.log('\n— 4. PDF のファイル名・描く指示 —');
{
  t('ファイル名は会議の日だけ', C.inqFileName('2027-01-15') === '担当者会議の照会_20270115.pdf' && C.inqFileName('x') === '担当者会議の照会_nodate.pdf');
  const meas = (s, size) => Array.from(String(s)).length * size;
  const r = C.inquiryText(base());
  const L1 = C.inquiryLayout([r], meas);
  t('A4 縦 150dpi・1通は1ページ', L1.w === 1240 && L1.h === 1754 && L1.pages.length === 1, L1.pages.length);
  const ops = L1.pages[0], tx = ops.filter((o) => o.t === 'text');
  const title = tx.find((o) => o.text === r.title);
  t('題は中央・太字', title && title.al === 'c' && title.b === true && title.x === 620);
  t('日付と以上は右寄せ・記は中央', tx.find((o) => o.text === '2026年12月20日').al === 'r' && tx.find((o) => o.text === '以上').al === 'r' && tx.find((o) => o.text === '記').al === 'c');
  t('回答の欄の題と3行', ['回答の欄', '回答日　　　　年　　　月　　　日', '所属（職種）・氏名', 'ご意見・サービスを行ううえで留意すること'].every((s) => tx.some((o) => o.text === s)));
  const ansT = tx.find((o) => o.text === '回答の欄');
  const lines = ops.filter((o) => o.t === 'line');
  const bottom = Math.max.apply(null, lines.map((o) => Math.max(o.y1, o.y2)));
  const top = Math.min.apply(null, lines.filter((o) => o.y1 === o.y2 && o.y1 > ansT.y).map((o) => o.y1));
  t('回答の欄の枠は紙の下まで・高さは紙の 1/4 以上', bottom === 1754 - 100 && bottom - top >= 1754 / 4, { top, bottom });
  t('枠は4辺', lines.filter((o) => o.x1 === o.x2).length >= 2);
  t('文字は紙の中（左右の余白の内・下の余白より上）', tx.every((o) => o.y <= 1654 && o.x >= 0 && o.x <= 1240));
  const two = C.inquiryLayout([r, C.inquiryText(Object.assign(base(), { to: { role: '架空医院', name: '', kind: 'doctor' } }))], meas);
  t('2通は2ページ（1通ごとに改める）', two.pages.length === 2 && two.pages[1].some((o) => o.text === '架空医院　主治医の先生') && !two.pages[0].some((o) => o.text === '架空医院　主治医の先生'));
  const long = C.inquiryText(Object.assign(base(), { agenda: Array.from({ length: 40 }, (_, i) => '架空の長い議題' + (i + 1) + 'あ'.repeat(50)).join('\n') }));
  const LL = C.inquiryLayout([long], meas);
  t('長い議題は次のページへ続ける（続きの頭）', LL.pages.length >= 2 && LL.pages[1].some((o) => o.t === 'text' && /（続き）$/.test(o.text)), LL.pages.length);
  t('続いた時も文字は紙の下からはみ出さない', LL.pages.every((p) => p.filter((o) => o.t === 'text').every((o) => o.y <= 1654)));
  t('長い議題の行は折り返し、続きの行は「・」の後ろにそろえる', (function () {
    const all = [].concat.apply([], LL.pages).filter((o) => o.t === 'text');
    const first = all.find((o) => /^　・架空の長い議題1あ/.test(o.text)), i = all.indexOf(first), nx = all[i + 1];
    return first && nx && !/^　/.test(nx.text) && nx.x > first.x;
  })());
  const lastP = LL.pages[LL.pages.length - 1];
  const lb = Math.max.apply(null, lastP.filter((o) => o.t === 'line').map((o) => o.y2));
  t('長い時も回答の欄の枠は最後の紙の下まで', lb === 1654 && lastP.some((o) => o.text === '回答の欄'));
  t('ok でない文は描かない', C.inquiryLayout([{ ok: false, why: 'x' }, null], meas).pages.length === 0);
  t('op の形は text・line だけ（med-trace と同じ形）', [].concat.apply([], LL.pages).every((o) => (o.t === 'text' && typeof o.s === 'number' && typeof o.al === 'string') || (o.t === 'line' && typeof o.w === 'number')));
}

console.log('\n— 5. 記録の中の照会の回答の行 —');
{
  t('印', C.INQ_MARK === '【照会】');
  const a = C.inqLine({ date: '2027-01-10', who: '  架空医院　試験 甲\n先生 ', gist: '夜間の見守りを\n続けてください' });
  t('行の形', a.ok && a.line === '【照会】2027-01-10 架空医院　試験 甲 先生：夜間の見守りを 続けてください', a);
  t('相手の「：」は「:」に替える', C.inqLine({ date: '2027-01-10', who: '架空デイ：見本 乙', gist: '要点：ある' }).line === '【照会】2027-01-10 架空デイ:見本 乙：要点：ある');
  t('日付がない', C.inqLine({ date: '', who: 'x', gist: 'y' }).why === '回答の日を入れてください' && C.inqLine({ date: '2027-02-30', who: 'x', gist: 'y' }).why === '回答の日を入れてください');
  t('相手が空', C.inqLine({ date: '2027-01-10', who: ' \n ', gist: 'y' }).why === '相手を入れてください');
  t('相手は80字まで', C.inqLine({ date: '2027-01-10', who: 'あ'.repeat(80), gist: 'y' }).ok === true && C.inqLine({ date: '2027-01-10', who: 'あ'.repeat(81), gist: 'y' }).why === '相手は80字までです');
  t('要点が空', C.inqLine({ date: '2027-01-10', who: 'x', gist: '\n' }).why === '要点を入れてください');
  t('要点は300字まで', C.inqLine({ date: '2027-01-10', who: 'x', gist: 'い'.repeat(300) }).ok === true && C.inqLine({ date: '2027-01-10', who: 'x', gist: 'い'.repeat(301) }).why === '要点は300字までです');
  /* 往復 */
  const items = '\n架空の項目1\n' + a.line + '\n架空の項目2\n  【照会】読めない行\n\n';
  const sp = C.inqSplit(items);
  t('往復（inqLine → inqSplit）', sp.list.length === 2 && sp.list[0].date === '2027-01-10' && sp.list[0].who === '架空医院　試験 甲 先生' && sp.list[0].gist === '夜間の見守りを 続けてください' && sp.list[0].raw === a.line, sp);
  t('読めない行は date・who を空にし、印を除いた残りを要点にする', sp.list[1].date === '' && sp.list[1].who === '' && sp.list[1].gist === '読めない行' && sp.list[1].raw === '  【照会】読めない行');
  t('ほかの行は順のまま rest（前後の空行は落とす）', sp.rest === '架空の項目1\n架空の項目2', sp.rest);
  t('照会の行が無い時は list が空で rest は前後の空行を落とした元の文', J(C.inqSplit('a\n\nb').list) === '[]' && C.inqSplit('a\n\nb').rest === 'a\n\nb' && C.inqSplit(null).rest === '');
  t('日付の形でも実在しない日は読めない行', C.inqSplit('【照会】2027-02-30 架空：x').list[0].date === '');
  t('行の頭が印でない行は照会の行にしない', C.inqSplit('メモ【照会】2027-01-10 架空：x').list.length === 0);
  /* 足す・重ねない・上限 */
  const ap = C.inqAppend('架空の項目1', a.line);
  t('末尾に改行で続ける', ap.ok && !ap.dup && ap.items === '架空の項目1\n' + a.line);
  t('空の時はその行だけ', C.inqAppend('', a.line).items === a.line && C.inqAppend('x\n', a.line).items === 'x\n' + a.line);
  const ap2 = C.inqAppend(ap.items, '  ' + a.line.replace(' ', '  ') + ' ');
  t('同じ行（空白をそろえて比べる）は2回足さない', ap2.ok && ap2.dup === true && ap2.items === ap.items, ap2);
  const big = 'あ'.repeat(1990);
  t('上限（既定 2000）を超える時は断る', C.inqAppend(big, a.line).why === '「検討した項目」が上限の文字数を超えるため、入れられません（今の文を短くしてください）'
    && C.inqAppend('x', a.line, 10).ok === false && C.inqAppend('x', a.line, 200).ok === true);
  /* 外す */
  t('その行を1つだけ外す', C.inqRemove('a\n' + a.line + '\nb\n' + a.line, a.line) === 'a\nb\n' + a.line && C.inqRemove('a', 'zz') === 'a');
}

console.log('\n— 6. 照会の行だけの「検討した項目」は空と数える —');
{
  const rec = { heldDate: '2026-12-10', attendees: [{ role: '介護支援専門員', name: '見本 担当' }], items: '【照会】2026-12-01 架空医院：架空の要点', content: '架空の内容', conclusion: '架空の結論', issues: 'なし', place: 'x', kind: '認定の更新' };
  const ctx = { today: TODAY, residentOk: true };
  t('checkFinal は今の文で止める', C.checkFinal(rec, ctx).stop === '「検討した項目」が空です', C.checkFinal(rec, ctx));
  const g = C.finalGaps(rec, ctx);
  t('finalGaps も items を need に出す', g.need.length === 1 && g.need[0].key === 'items' && g.need[0].why === '空です', g);
  const rec2 = Object.assign({}, rec, { items: '架空の項目\n【照会】2026-12-01 架空医院：架空の要点' });
  t('ほかの行があれば確定できる（need が空 ⇔ stop が空）', C.checkFinal(rec2, ctx).stop === '' && C.finalGaps(rec2, ctx).need.length === 0);
}

console.log('\n— 7. 台帳 —');
{
  const ok = (o) => Object.assign({ id: '901', date: '2026-12-25', key: 'abcd1234abcd1234', kind: 'office', state: 'sent', sent: '2026-12-10', due: '2026-12-19', ans: '', at: '2026-12-10T01:00:00Z' }, o);
  const ans = { ok: true, today: TODAY, rows: [ok(), ok({ id: 902, key: 'k2k2k2k2', kind: 'doctor', state: 'answered', ans: '2026-12-18' }),
    ok({ id: 'bad id' }), ok({ date: '2026-02-30' }), ok({ key: 'ABC' }), ok({ kind: 'x' }), ok({ state: '' }), ok({ sent: '' }), ok({ due: 'x' }), ok({ state: 'answered', ans: '' }), null, 'x'] };
  const rows = C.inqRows(ans);
  t('形の合う行だけ', rows.length === 2 && rows[1].id === '902' && rows[1].ans === '2026-12-18' && rows[0].ans === '', rows);
  t('行の項目は id・date・key・kind・state・sent・due・ans だけ', J(Object.keys(rows[0])) === J(['id', 'date', 'key', 'kind', 'state', 'sent', 'due', 'ans']));
  t('sent の時の ans は空にそろえる', C.inqRows({ ok: true, rows: [ok({ ans: '2026-12-01' })] })[0].ans === '');
  t('ok:true の rows でなければ null', C.inqRows(null) === null && C.inqRows({ ok: false, rows: [] }) === null && C.inqRows({ ok: true }) === null && J(C.inqRows({ ok: true, rows: [] })) === '[]');
  const R = [
    ok({ id: '901', date: '2026-12-01', key: 'aaaa1111', due: '2026-12-05' }),
    ok({ id: '901', date: '2027-01-15', key: 'bbbb2222', due: '2027-01-12' }),
    ok({ id: '901', date: '2026-11-01', key: 'cccc3333', state: 'answered', due: '2026-10-28', ans: '2026-10-27' }),
    ok({ id: '901', date: '2026-09-01', key: 'dddd4444', state: 'answered', due: '2026-08-28', ans: '2026-08-27' }),
    ok({ id: '901', date: '2026-12-15', key: 'eeee5555', due: TODAY }),
    ok({ id: '902', date: '2026-12-01', key: 'ffff6666', due: '2026-12-02' }),
    ok({ id: '903', date: '2026-12-01', key: 'gggg7777', due: '2026-11-01' })
  ];
  const mine = C.inqOf(R, 901, TODAY);
  t('その方の行: 回答待ちを先・会議の日の新しい順', J(mine.map((r) => r.key)) === J(['bbbb2222', 'eeee5555', 'aaaa1111', 'cccc3333']), mine.map((r) => r.key));
  t('回答ありは会議の日が90日前より新しい分だけ', !mine.some((r) => r.key === 'dddd4444'));
  t('over は回答待ちで期限が今日より前の時の過ぎた日数（当日は 0）', mine.find((r) => r.key === 'aaaa1111').over === 15 && mine.find((r) => r.key === 'eeee5555').over === 0
    && mine.find((r) => r.key === 'bbbb2222').over === 0 && mine.find((r) => r.key === 'cccc3333').over === 0);
  t('ほかの方の行は入らない', C.inqOf(R, '902', TODAY).length === 1 && C.inqOf(null, '901', TODAY).length === 0);
  const res = [{ masterId: '901', active: true }, { masterId: 902 }, { masterId: '903', active: false }];
  const s = C.inqSummary(R, res, TODAY);
  t('在籍でない方・期限の当日・まだの照会・回答ありは数えない', s.n === 2 && J(s.list.map((x) => x.key)) === J(['ffff6666', 'aaaa1111']), s);
  t('list は過ぎた日数の多い順・項目は番号・日付・印・種類だけ', s.list[0].over === 18 && J(Object.keys(s.list[0])) === J(['id', 'date', 'key', 'kind', 'sent', 'due', 'over']));
  t('名簿に無い方は数えない', C.inqSummary(R, [], TODAY).n === 0);
  t('rows か今日が無い時は null', C.inqSummary(null, res, TODAY) === null && C.inqSummary(R, res, '') === null);
}

console.log('\n— 8. メニューの控え（menuDueSummary の inq） —');
{
  const rs = [{ masterId: '901', active: true }];
  const sm = { 901: { lastHeld: '2026-10-01' } };
  const base0 = C.menuDueSummary(rs, sm, TODAY);
  t('inq を渡さない時は今までどおり（鍵を足さない）', !('inq' in base0) && J(Object.keys(base0)) === J(['v', 'at', 'cm', 'overdue', 'soon']));
  t('inq が {n} で数の時だけ足す（0 も）', C.menuDueSummary(rs, sm, TODAY, undefined, undefined, undefined, { n: 3, list: [] }).inq === 3
    && C.menuDueSummary(rs, sm, TODAY, undefined, undefined, undefined, { n: 0 }).inq === 0);
  t('形が違えば足さない', [null, 3, { n: -1 }, { n: 1.5 }, { n: '2' }, {}].every((q) => !('inq' in C.menuDueSummary(rs, sm, TODAY, undefined, undefined, undefined, q))));
  const all = C.menuDueSummary(rs, sm, TODAY, {}, { n: 1, reasoned: 0 }, { n: 2, reasoned: 1 }, { n: 4 });
  t('late・refl と並べても他の数は変えない', all.late === 1 && all.refl === 2 && all.inq === 4 && all.cand === true);
  t('控えに氏名・番号・印を入れない', !/901|abcd|架空/.test(J(all)));
}

console.log('\n' + (fail ? '✗ ' + fail + ' 件失敗' : '✓ すべて合格') + '（' + pass + ' 件）');
process.exit(fail ? 1 : 0);
