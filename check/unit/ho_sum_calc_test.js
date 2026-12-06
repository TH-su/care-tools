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

const SELF = { key: '甲野一郎', name: '甲野 一郎', kana: 'こうの いちろう' };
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
  const S2 = { key: '甲野一郎', name: '甲野一郎', kana: '' };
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
  const r3 = C.buildRequest({ key: '甲野一郎', name: '甲野一郎', kana: '', alias: ['甲野 一郎'] }, [row({ name: '甲野一郎', date: '2026-12-01', body: '一郎は元気。' })], []);
  t('名簿の表記（空白あり）から名だけも伏せる', r3.ok && r3.body.messages[0].content.indexOf('一郎') < 0);
  // 同姓同名
  t('名簿に同じお名前の方が2人以上なら送らない', C.buildRequest(Object.assign({ dup: 2 }, SELF), ROWS, OTHERS).error === 'dup');
  t('1人なら送れる', C.buildRequest(Object.assign({ dup: 1 }, SELF), ROWS, OTHERS).ok === true);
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

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
