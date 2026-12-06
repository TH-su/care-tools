/* 申送ビューアの AI要約（1人ずつ）の純関数（ho-sum-calc.js）の試験（2026-12-07 本人指示）
   実行: node check/unit/ho_sum_calc_test.js
   守りたいこと:
     1. 送る材料は1人の行だけで作る。別の方の行・氏名の無い行・施設全体の連絡が混ざれば作らない（mixed）
     2. ほかの方の記録の中身（目印の語）は、送る文に1字も出ない（構造上、ほかの方の行を受け取らない）
     3. 氏名は伏せる（姓名・空白あり／なし・姓だけ・名だけ・ひらがな／カタカナのヨミ・全角英数）。本人は〔本人〕、ほかの方は〔他の方〕
     4. 記入者・居室・入居者の番号は送らない。記録の番号は 1,2,3… の連番
     5. 答えの文ごとに元の記録の番号があり、元の日時へ戻せる
     6. 元の記録に無い日付・時刻・数値・薬名らしい語・範囲外の番号・番号なし・氏名入りの答えは、要約を丸ごと出さない
     7. 大きすぎる材料は送らずに断る（黙って切らない）
   ★氏名・記録はすべて架空（記号的な名前）。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'ho-sum-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const SELF = { key: '甲野一郎', name: '甲野 一郎', kana: 'こうの いちろう', dup: 1 };
const OTHERS = [{ name: '乙山 花子', kana: 'オツヤマ ハナコ' }, { name: '丙川太郎', kana: '' }];
const row = (o) => Object.assign({ kind: 'resident', name: '甲野 一郎', shift: 'day', reporter: '記入者丁', facility: '2階' }, o);
const ROWS = [
  row({ date: '2026-12-01', time: '14:05', body: '14時5分 KT37.8℃。カロナール200mg 1錠服用。甲野さん「寒い」と。' }),
  row({ date: '2026-12-02', time: '09:00', body: '朝食8割摂取。乙山さんと談笑。コウノイチロウ様の居室で転倒なし。' }),
  row({ date: '2026-12-03', time: '22:30', shift: 'night', body: '夜間トイレ2回。ﾅｰｽｺｰﾙ あり。芍薬甘草湯 服用。' })
];
// ほかの方の行（目印の語つき）。buildRequest には渡さない＝構造上入らないことを確かめるために作る
const OTHER_ROW = { kind: 'resident', name: '乙山 花子', date: '2026-12-01', time: '10:00', shift: 'day', body: '目印ゼータ九九九 嘔吐あり' };

console.log('1. 1人の行だけで作る');
{
  const r = C.buildRequest(SELF, ROWS, OTHERS);
  t('1人の行だけなら作れる', r.ok === true, r.error);
  t('別の方の行が1つでも混ざれば作らない', C.buildRequest(SELF, ROWS.concat([OTHER_ROW]), OTHERS).error === 'mixed');
  t('氏名の無い行が混ざれば作らない', C.buildRequest(SELF, ROWS.concat([row({ name: '', date: '2026-12-04', body: 'x' })]), OTHERS).error === 'mixed');
  t('施設全体の連絡が混ざれば作らない', C.buildRequest(SELF, ROWS.concat([row({ kind: 'notice', date: '2026-12-04', body: 'x' })]), OTHERS).error === 'mixed');
  t('person の氏名とキーが食い違えば作らない', C.buildRequest({ key: '甲野一郎', name: '乙山 花子' }, ROWS, OTHERS).error === 'mixed');
  t('行が無ければ作らない', C.buildRequest(SELF, [], OTHERS).error === 'empty');
  t('敬称つきの記録の氏名も同じ方として読む', C.buildRequest(SELF, [row({ name: '甲野一郎様', date: '2026-12-01', body: 'a' })], OTHERS).ok === true);
  const s = JSON.stringify(r.body);
  t('ほかの方の記録の目印の語は送る文に出ない', s.indexOf('ゼータ') < 0 && s.indexOf('嘔吐') < 0);
  t('呼び出しは messages 1本だけ', r.body.messages.length === 1);
  t('許可されたモデルと用途', r.body.model === 'claude-sonnet-5' && C.PURPOSE === 'ho_summary');
}

console.log('2. 氏名を伏せる・送らない物');
{
  const r = C.buildRequest(SELF, ROWS, OTHERS);
  const s = r.body.messages[0].content + r.body.system;
  ['甲野', '一郎', '甲野一郎', '甲野 一郎', 'こうの', 'いちろう', 'コウノイチロウ', '乙山', '花子', 'オツヤマ', '丙川太郎'].forEach((w) => t('「' + w + '」が出ない', s.indexOf(w) < 0));
  t('本人は〔本人〕になる', s.indexOf('〔本人〕さん') >= 0 && s.indexOf('〔本人〕様') >= 0);
  t('ほかの方は〔他の方〕になる', s.indexOf('〔他の方〕さんと談笑') >= 0);
  t('記入者は送らない', s.indexOf('記入者丁') < 0);
  t('居室（facility）は送らない', s.indexOf('2階') < 0);
  t('記録の番号は連番（記録1〜3）', /【記録1】2026-12-01 14:05/.test(s) && /【記録3】2026-12-03 22:30 夜勤/.test(s) && s.indexOf('【記録4】') < 0);
  t('半角カナも全角へ直して送る', s.indexOf('ナースコール') >= 0);
  // 1字の姓・名は伏せない（推測で切らない・ほかの語を壊さない）が、姓名続きは伏せる
  const d = C.maskDict({ name: '林 一' }, []);
  t('1字の姓・名だけでは辞書に入れない', !d.some((x) => x.w === '林' || x.w === '一'));
  t('全角英数の氏名も伏せる', C.maskText('ＡＢ　ＣＤさん', C.maskDict({ name: 'AB CD' }, [])) === '〔本人〕さん');
}

console.log('3. 答えの確かめ（通る形）');
const R = C.buildRequest(SELF, ROWS, OTHERS);
const ok = (items) => C.verify(items, R.refs, R.dict);
{
  const v = ok([
    { text: '12/1 14:05にKT37.8℃の発熱があり、カロナール200mgを1錠服用した。', refs: [1] },
    { text: '12月2日の朝食は8割摂取。', refs: [2] },
    { text: '夜間トイレ2回、ナースコールあり。芍薬甘草湯を服用。', refs: [3] },
    { text: '〔本人〕は寒さを訴えた。', refs: [1] }
  ]);
  t('元の記録にある値だけの答えは通る', v.ok === true, v);
  t('文ごとに元の記録の日時へ戻せる', v.ok && v.items[0].refs[0].date === '2026-12-01' && v.items[0].refs[0].time === '14:05' && v.items[0].refs[0].row === ROWS[0]);
  t('14時（時だけ）は同じ時の記録なら通る', ok([{ text: '14時ごろ発熱。', refs: [1] }]).ok === true);
  t('漢数字も元の記録の数と照らす（二回＝2回）', ok([{ text: '夜間トイレ二回。', refs: [3] }]).ok === true);
}

console.log('4. 答えの確かめ（止める形）');
{
  const reason = (items) => { const v = ok(items); return v.ok ? 'ok' : v.reason; };
  t('作り話の数値（38.5℃）', reason([{ text: 'KT38.5℃の発熱。', refs: [1] }]) === 'num');
  t('別の記録の数値（8割を記録1に付けた）', reason([{ text: '朝食8割。', refs: [1] }]) === 'num');
  t('ずれた時刻（14:50）', reason([{ text: '14:50に発熱。', refs: [1] }]) === 'time');
  t('ずれた時刻（15時）', reason([{ text: '15時に発熱。', refs: [1] }]) === 'time');
  t('元に無い日付（12/5）', reason([{ text: '12/5に発熱。', refs: [1] }]) === 'date');
  t('別の記録の日付（12月3日を記録1に付けた）', reason([{ text: '12月3日に発熱。', refs: [1] }]) === 'date');
  t('元に無い薬名（ロキソニン）', reason([{ text: 'ロキソニンを服用。', refs: [1] }]) === 'word');
  t('元に無い漢方（葛根湯）', reason([{ text: '葛根湯を服用。', refs: [3] }]) === 'word');
  t('元に無い英字の略語（BP）', reason([{ text: 'BP低下。', refs: [1] }]) === 'word');
  t('元に無い英字と数字（SpO2）は止まる', reason([{ text: 'SpO2低下。', refs: [1] }]) !== 'ok');
  t('日付の数を回数に使えない（3回を12/3の記録に付けた）', reason([{ text: 'トイレ3回。', refs: [3] }]) === 'num');
  t('元に無い漢数字の数（三回）', reason([{ text: '夜間トイレ三回。', refs: [3] }]) === 'num');
  t('範囲外の記録の番号', reason([{ text: '発熱。', refs: [9] }]) === 'ref');
  t('記録の番号なし', reason([{ text: '発熱。', refs: [] }]) === 'ref');
  t('小数の記録の番号', reason([{ text: '発熱。', refs: [1.5] }]) === 'ref');
  t('氏名入り（本人）', reason([{ text: '甲野さんが発熱。', refs: [1] }]) === 'name');
  t('氏名入り（ほかの方・ヨミ）', reason([{ text: 'オツヤマさんと談笑。', refs: [2] }]) === 'name');
  t('形が違う（items が空）', reason([]) === 'shape');
  t('形が違う（text が無い）', reason([{ refs: [1] }]) === 'shape');
  const mixed = ok([{ text: '朝食8割摂取。', refs: [2] }, { text: 'KT39℃。', refs: [1] }]);
  t('1文でも止まれば、要約を丸ごと出さない（items を返さない）', mixed.ok === false && mixed.items === undefined);
}

console.log('5. 大きさ・答えの読み取り');
{
  const many = []; for (let i = 0; i < C.MAX_ROWS + 1; i++) many.push(row({ date: '2026-12-01', body: 'a' }));
  t('記録が多すぎる時は送らない（黙って切らない）', C.buildRequest(SELF, many, OTHERS).error === 'too_long');
  const long = [row({ date: '2026-12-01', body: 'あ'.repeat(C.MAX_CHARS + 10) })];
  t('文が長すぎる時は送らない', C.buildRequest(SELF, long, OTHERS).error === 'too_long');
  t('su-ai の答えから items を読む', JSON.stringify(C.parseReply({ ok: true, status: 200, data: { content: [{ type: 'text', text: '{"items":[{"text":"a","refs":[1]}]}' }] } })) === '[{"text":"a","refs":[1]}]');
  t('JSON でない答えは読まない', C.parseReply({ ok: true, status: 200, data: { content: [{ type: 'text', text: 'こんにちは' }] } }) === null);
  t('断りの答えは読まない', C.parseReply({ ok: false, error: 'ai_limit' }) === null);
  t('理由ごとの職員向けの文がある', ['shape', 'ref', 'name', 'date', 'time', 'num', 'word'].every((k) => typeof C.REASON_MSG[k] === 'string'));
}

console.log('6. 反証レビューの指摘（伏せ方・同姓同名・番号の数・数と単位・漢数字・薬の種類・相対の日付・時半）');
{
  // 空白の無い氏名の姓だけ・1字の姓・名簿に無い呼び方は、敬称の前を〔ある方〕に伏せる
  const S2 = { key: '甲野一郎', name: '甲野一郎', kana: '', dup: 1 };
  const r2 = C.buildRequest(S2, [row({ name: '甲野一郎', date: '2026-12-01', time: '10:00', body: '甲野さん発熱。丙さんと談笑。記入者戊田看護師さんへ報告。娘さん来所。昨日乙村様来所。様子観察。同様。氏名確認。' })], []);
  const c2 = r2.ok ? r2.body.messages[0].content : '';
  t('空白の無い氏名の姓だけも伏せる', r2.ok && c2.indexOf('甲野') < 0, r2.error);
  t('1字の姓（敬称つき）も伏せる', c2.indexOf('丙さん') < 0 && c2.indexOf('〔ある方〕さんと談笑') >= 0);
  t('職種の前の名前は伏せ、職種は残す', c2.indexOf('戊田') < 0 && c2.indexOf('〔ある方〕看護師さん') >= 0);
  t('続き柄（娘さん）は伏せない', c2.indexOf('娘さん来所') >= 0);
  t('時の語（昨日）は残して名前だけ伏せる', c2.indexOf('昨日〔ある方〕様来所') >= 0 && c2.indexOf('乙村') < 0);
  t('「様子」「同様」「氏名」は敬称として読まない', c2.indexOf('様子観察') >= 0 && c2.indexOf('同様') >= 0 && c2.indexOf('氏名確認') >= 0);
  t('中で始まる姓の「中」を残さない（1字の語は剥がさない）', C.maskHonor('中乙さん').text === '〔ある方〕さん');
  // 名簿と申し送りの別の表記（alias）も本人として伏せる
  const r3 = C.buildRequest({ key: '甲野一郎', name: '甲野一郎', kana: '', alias: ['甲野 一郎'], dup: 1 }, [row({ name: '甲野一郎', date: '2026-12-01', body: '一郎は元気。' })], []);
  t('名簿の表記（空白あり）から名だけも伏せる', r3.ok && r3.body.messages[0].content.indexOf('一郎') < 0);
  // 同姓同名
  t('名簿に同じお名前の方が2人以上なら送らない', C.buildRequest(Object.assign({}, SELF, { dup: 2 }), ROWS, OTHERS).error === 'dup');
  t('1人なら送れる', C.buildRequest(Object.assign({}, SELF, { dup: 1 }), ROWS, OTHERS).ok === true);
  t('同姓同名の断りの文がある', typeof C.BUILD_MSG.dup === 'string');
  const reason = (items) => { const v = ok(items); return v.ok ? 'ok' : v.reason; };
  // 番号の数
  t('1文の番号は3つまで（4つは止める）', reason([{ text: '発熱。', refs: [1, 2, 3] }]) === 'ok' && reason([{ text: '発熱。', refs: [1, 2, 3, 1] }]) === 'ref');
  // 数と単位
  t('数と単位を入れ替えると止まる（2回→2割）', reason([{ text: '夜間トイレ2割。', refs: [3] }]) === 'num');
  t('℃と度は同じに読む', reason([{ text: 'KT37.8度。', refs: [1] }]) === 'ok');
  // 日付・時刻の数は数値の材料にしない（日付を抜いた後の文から取る）
  const R4 = C.buildRequest(SELF, [row({ date: '2026-12-01', time: '09:00', body: '12/3に受診予定。' })], OTHERS);
  t('元の記録の日付の数（3）は回数に使えない', C.verify([{ text: '3回受診。', refs: [1] }], R4.refs, R4.dict).reason === 'num');
  // 漢数字
  t('一時的・十分は数にしない', C.kanjiNum('一時的に十分休む') === '一時的に十分休む');
  t('三十八度・三八度・二百ml・三七・五度を読む', C.kanjiNum('三十八度') === '38度' && C.kanjiNum('三八度') === '38度' && C.kanjiNum('二百ml') === '200ml' && C.kanjiNum('三七・五度') === '37.5度');
  t('作り話の「一時的」で時刻が止まらない', reason([{ text: '〔本人〕は一時的に寒さを訴えた。', refs: [1] }]) === 'ok');
  // 薬の種類の語
  t('元に無い薬の種類の語（眠剤）は止まる', reason([{ text: '眠剤を服用。', refs: [3] }]) === 'word');
  // 相対の日付・年
  t('元に無い「昨日」は止まる', reason([{ text: '昨日発熱。', refs: [1] }]) === 'date');
  t('元に無い曜日は止まる', reason([{ text: '月曜に発熱。', refs: [1] }]) === 'date');
  t('違う年の日付は止まる', reason([{ text: '2025年12月1日に発熱。', refs: [1] }]) === 'date');
  t('同じ年の日付は通る', reason([{ text: '2026年12月1日に発熱。', refs: [1] }]) === 'ok');
  // 時半
  const R5 = C.buildRequest(SELF, [row({ date: '2026-12-01', time: '14:00', body: '発熱。' })], OTHERS);
  t('「14時半」は 14:00 の記録で止まる', C.verify([{ text: '14時半に発熱。', refs: [1] }], R5.refs, R5.dict).reason === 'time');
  t('「午後2時」は 14:00 の記録で通る', C.verify([{ text: '午後2時に発熱。', refs: [1] }], R5.refs, R5.dict).ok === true);
  // 血圧は日付にしない
  const R6 = C.buildRequest(SELF, [row({ date: '2026-12-01', time: '09:00', body: 'BP130/80。' })], OTHERS);
  t('血圧 130/80 は日付として扱わない', C.verify([{ text: 'BP130/80。', refs: [1] }], R6.refs, R6.dict).ok === true);
  t('答えに敬称つきの名前があれば止まる', reason([{ text: '丁原さんと談笑。', refs: [2] }]) === 'name');
}

console.log('7. 2回目の反証レビューの指摘（単位の組・医療の語と続き柄・かな2字の名・職種の後置・日数・名簿）');
{
  const one = (body, date) => C.buildRequest(SELF, [row({ date: date || '2026-12-01', time: '09:00', body })], OTHERS);
  const rv = (R, text) => { const v = C.verify([{ text, refs: [1] }], R.refs, R.dict); return v.ok ? 'ok' : v.reason; };
  // 1. 単位のある数は同じ単位の組だけで照らす
  t('SpO2 の「2」で「2錠」は通らない', rv(one('SpO2 96%。眠剤1錠服用。'), '眠剤2錠服用。') === 'num');
  t('SpO2 96% はそのまま書けば通る', rv(one('SpO2 96%。眠剤1錠服用。'), 'SpO2 96%。眠剤1錠服用。') === 'ok');
  t('血圧の80で「80単位」は通らない', rv(one('インスリン8単位。BP130/80。'), 'インスリン80単位。') === 'num');
  t('排便2回の2で「2単位」は通らない', rv(one('インスリン8単位。排便2回。'), 'インスリン2単位。') === 'num');
  t('8単位はそのまま書けば通る', rv(one('インスリン8単位。排便2回。'), 'インスリン8単位。') === 'ok');
  t('血圧の組を入れ替えると止まる', rv(one('BP130/80。'), 'BP130/90。') === 'num');
  t('KT37.5 を37.5度と書くのは通る', rv(one('KT37.5'), '37.5度。') === 'ok');
  t('μg・カプセルも単位として読む', rv(one('1カプセル服用。'), '2カプセル服用。') === 'num');
  // 5. 「2日間」は日付の日ではない
  t('記録の日付の3日で「3日間」は通らない', rv(one('2日間排便なし。', '2026-12-03'), '3日間排便なし。') === 'num');
  t('記録の日付の3日で「3日に」は通る', rv(one('受診。', '2026-12-03'), '3日に受診。') === 'ok');
  // 2. 医療の語・続き柄・職種は名前として伏せない
  const keep = ['水様便あり', 'タール様便', '右殿部に発赤', '長女さん来所', '長男様より電話', '次女さん', '義母さん', 'ご主人様', '訪看さん', '訪問看護師さん', '歯医者さん受診', '訪問歯科さん来所', '薬局さん', '夜勤者さん', '摂氏37度', '主治医師', '担当ケアマネ', 'みなさん', 'おばあさん', 'ご本人様', '担当者様', '施設長さん', '栄養士さん', '同室者さん'];
  keep.forEach(w => t('「' + w + '」はそのまま送る', C.maskText(w, []) === w, C.maskText(w, [])));
  t('文の頭の場面の語は残して名前だけ伏せる', C.maskText('夕食後甲さん来所', []) === '夕食後〔ある方〕さん来所' && C.maskText('トイレ介助時甲さん', []) === 'トイレ介助時〔ある方〕さん');
  t('元の記録にある「水様便」「長女さん」を答えに書いても止まらない', rv(one('水様便あり。長女さん来所。'), '水様便あり、長女さん来所。') === 'ok');
  // 4. 職種の後置・空白・かな混じり・並びの名前も伏せる
  const hide = [['記入者戊田みちこさんへ報告', '戊田'], ['乙川 様来所', '乙川'], ['乙川先生往診', '乙川'], ['乙川医師', '乙川'], ['戊田看護師へ報告', '戊田'], ['乙川Nsへ報告', '乙川'], ['乙川CMさん', '乙川'], ['乙川・丙山さんと談笑', '乙川']];
  hide.forEach(([s, w]) => t('「' + s + '」の名前を伏せる', C.maskText(s, []).indexOf(w) < 0, C.maskText(s, [])));
  t('答えに「〇〇先生」があれば止まる', rv(one('往診あり。'), '乙川先生の往診あり。') === 'name');
  // 3. かな2字の名は単独では伏せない（敬称つきだけ伏せる）
  const D3 = C.maskDict({ name: '甲野一郎' }, [{ name: '乙川 なか', kana: 'おとかわ なか' }]);
  t('「おなか」は伏せない', C.maskText('おなかが張る。', D3) === 'おなかが張る。', C.maskText('おなかが張る。', D3));
  t('「なかさん」は伏せる', C.maskText('なかさんと口論', D3).indexOf('なか') < 0, C.maskText('なかさんと口論', D3));
  t('かな2字の名でも「おなか」の答えは止まらない', (() => { const R = C.buildRequest(SELF, [row({ date: '2026-12-01', body: 'おなかが張る。' })], [{ name: '乙川 なか', kana: '' }]); return C.verify([{ text: 'おなかが張る。', refs: [1] }], R.refs, R.dict).ok; })());
  // 6. 名簿で確かめられない時は送らない
  t('名簿の人数が無い時は送らない', C.buildRequest({ key: '甲野一郎', name: '甲野 一郎' }, ROWS, OTHERS).error === 'no_roster');
  t('名簿の人数が0の時は送らない', C.buildRequest(Object.assign({}, SELF, { dup: 0 }), ROWS, OTHERS).error === 'no_roster');
  t('名簿で確かめられない時の断りの文がある', typeof C.BUILD_MSG.no_roster === 'string');
  // 7. 2回目の反証レビュー: ふつうの文を伏せない・並び・漢数字の単位・単位を足した答え・体温と日付の例外
  const plain = ['発熱があり医師に報告した', '血圧高く医師へ報告', '転倒あり看護師が確認', '右膝に痛みあり医師の診察', '眠剤を医師に相談', '吸引後SpO2低下し医師へ', '嘔吐ありNs報告', '食事量低下にてケアマネへ連絡', '嚥下評価ST来訪', '血圧・体温を看護師へ報告', '食事たくさん摂取', '同じ様に', '痛がる様な', 'お疲れ様', '家族とケアマネに連絡', '受診時に医師より指示あり', '症状を医師に報告'];
  plain.forEach(w => t('「' + w + '」はそのまま送る', C.maskText(w, []) === w, C.maskText(w, [])));
  plain.forEach(w => t('「' + w + '」をそのまま書いた答えは通る', rv(one(w), w) === 'ok', rv(one(w), w)));
  const D7 = C.maskDict({ name: '甲野一郎' }, [{ name: '乙山 二郎', kana: '' }]);
  [['丁川・乙山さんと談笑', '丁川'], ['丁川・甲野さんと談笑', '丁川'], ['丙川と丁山さんと談笑', '丙川']].forEach(([s, w]) =>
    t('並びの「' + s + '」の前の名前も伏せる', C.maskText(s, D7).indexOf(w) < 0, C.maskText(s, D7)));
  t('家族と〔本人〕さんの「家族」は残す', C.maskText('家族と甲野一郎さん', D7) === '家族と〔本人〕さん', C.maskText('家族と甲野一郎さん', D7));
  t('漢数字の「二単位」は数として照らす', rv(one('インスリン4単位。'), 'インスリン二単位。') === 'num');
  t('漢数字の「二カプセル」は数として照らす', rv(one('1カプセル服用。'), '二カプセル服用。') === 'num');
  t('SpO2 96 を96%と書くのは通る', rv(one('SpO2 96'), 'SpO2 96%。') === 'ok');
  t('P72 を72回と書くのは通る', rv(one('P72'), '脈拍72回。') === 'ok');
  t('「3日間」を「3日」と書くのは通る', rv(one('3日間排便なし。'), '排便が3日ない。') === 'ok');
  t('脈の38を38度とは書けない', rv(one('脈38'), '38度の発熱。') === 'num');
  t('記録の日付の5日で「排便なし5日」は通らない', rv(one('排便なし3日目。', '2026-12-05'), '排便なし5日。') === 'num');
  // 8. 3回目の反証レビュー: 職種の前の語の頭・かなの名・測定の種類
  [['訪看甲田Ns来所、褥瘡処置', '甲田'], ['主治医丙山Dr往診', '丙山'], ['嚥下評価乙川STより', '乙川'], ['甲田花子Nsより連絡', '甲田'], ['甲田あき先生に報告', '甲田'], ['丙山ゆみ看護師より指示', '丙山'], ['丙山さとみNsが処置', '丙山'], ['長女の乙川としさんが面会', '乙川'], ['乙川ひろしさんより電話あり', '乙川'], ['乙川けんさん来訪', '乙川'], ['乙川まことさん来訪', '乙川']].forEach(([s, w]) =>
    t('「' + s + '」の名前を伏せる', C.maskText(s, []).indexOf(w) < 0, C.maskText(s, [])));
  t('訪看の名前を伏せても「訪看」は残す', C.maskText('訪看甲田Ns来所', []) === '訪看〔ある方〕Ns来所', C.maskText('訪看甲田Ns来所', []));
  t('答えに「乙川まことさん」があれば止まる', rv(one('来訪あり。'), '乙川まことさんが来訪。') === 'name');
  const V8 = 'BP148/82 P88 SpO2 95 KT36.8';
  t('脈の88を「SpO2 88%」とは書けない', rv(one(V8), 'SpO2 88%と低下。') === 'num');
  t('SpO2の95を「脈拍95回」とは書けない', rv(one(V8), '脈拍95回。') === 'num');
  t('「50m」を「50回」とは書けない', rv(one('歩行練習 50m実施。'), '歩行練習を50回実施。') === 'num');
  t('「5日分」を「排便なし5日」とは書けない', rv(one('抗生剤5日分処方。排便なし2日。'), '排便なし5日。') === 'num');
  t('「3日間」を「3日に受診」とは書けない', rv(one('下痢が3日間続いている。'), '3日に受診。') === 'num');
  // 9. 4回目の反証レビュー: 「〜のため」「〜ので」の後の職種・訓練の語・より で終わる名・読点・空白の姓・かな混じりの名・主任など
  const plain9 = ['念のため医師へ報告', '痛みのため看護師へ連絡', '熱が高いので医師へ報告', '眠前薬について医師に相談', '発熱しており医師へ報告', '様子見とのこと医師より', '病院では医師より説明', '夕方には看護師が来る', '機能訓練PT介入', '歩行訓練PT実施', '嚥下訓練ST', '口腔ケアST', '訪問リハPT来所', '地域包括CMへ連絡', '嚥下ST来訪', '居宅CMへ連絡', '整形Drより指示', '准看護師が対応', '美容師さん来所', '仏様に手を合わせる', '看護主任へ報告', '介護リーダーへ報告'];
  plain9.forEach(w => t('「' + w + '」はそのまま送る', C.maskText(w, []) === w, C.maskText(w, [])));
  t('「発熱のため医師へ報告」と書いた答えは通る', rv(one('37.8度発熱あり。医師へ報告。'), '発熱のため医師へ報告。') === 'ok');
  t('読点の前の「本日」「21時」は伏せない', C.maskText('本日、甲野一郎さんより訴えあり', D7) === '本日、〔本人〕さんより訴えあり' && C.maskText('21時、甲野一郎さんが転倒', D7) === '21時、〔本人〕さんが転倒', [C.maskText('本日、甲野一郎さんより訴えあり', D7), C.maskText('21時、甲野一郎さんが転倒', D7)]);
  [['乙川さよりさん来所', 'さより'], ['乙川ひよりさん面会', 'ひより'], ['乙川 二郎さん来所', '乙川'], ['丙田 三郎先生往診', '丙田'], ['乙川ちよ子さん来所', '乙川'], ['長女の乙川かよ子さんより電話', '乙川'], ['甲田主任へ報告', '甲田'], ['丁田師長より指示あり', '丁田'], ['甲田リーダーに報告', '甲田'], ['家族と甲田さん', '甲田']].forEach(([s, w]) =>
    t('「' + s + '」の名前を伏せる', C.maskText(s, []).indexOf(w) < 0, C.maskText(s, [])));
  t('「家族と甲田さん」の「家族と」は残す', C.maskText('家族と甲田さん', []) === '家族と〔ある方〕さん', C.maskText('家族と甲田さん', []));
}

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
