/* 申送ビューアの AI要約への返事と、厳しい照合（ho-sum-calc.js・2026-12-12 本人指示）の試験
   実行: node check/unit/ho_sum_fb_test.js
   守りたいこと:
     1. 厳しくする種類を渡さない時の照合は、今までと全く同じ（同じ答えに同じ結果）
     2. 厳しい照合は止める道を足すだけ（厳しい側で通る答えは、ふつうの側でも必ず通る）
     3. 5つの種類（日時・数値・薬名・人名・その他）ごとに、ふつうは通り、その種類を厳しくすると止まる答えがある
        （ほかの4つを厳しくしても止まらない＝種類ごとに効く）
     4. 返事の送る形は、返事（good / wrong）と種類ごとの文の数だけ。文・番号・氏名は入らない。形の違う返事は作らない
     5. 共通 DB を読めない時は全部の種類を厳しくする。知らない種類の名前は捨てる
   ★記録・答えはすべて架空。 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const C = require(path.join(ROOT, 'ho-sum-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const KINDS = ['date', 'num', 'drug', 'person', 'other'];
const ref = (n, text, date, time) => ({ n, text, date: date || '2026-12-01', time: time || '09:00', row: { n } });
const only = k => { const s = {}; s[k] = true; return { strict: s }; };
const allBut = k => { const s = {}; KINDS.forEach(x => { if (x !== k) s[x] = true; }); return { strict: s }; };
const ALL = { strict: { date: true, num: true, drug: true, person: true, other: true } };
const V = (text, refs, opt) => C.verify([{ text, refs: [1] }], refs, [], opt);

console.log('1. 種類ごとに効く（ふつうは通る・その種類を厳しくすると止まる・ほかの4つでは止まらない）');
const CASES = [
  // 日時: 相対の語（元の記録にある）
  { k: 'date', what: '相対の語（昨日）', refs: [ref(1, '昨日から食欲があり、朝食を全量摂取。')], text: '昨日から食欲があり、朝食を全量摂取。' },
  // 日時: 時だけの時刻（元の記録は 14:05）
  { k: 'date', what: '時だけの時刻（14時）', refs: [ref(1, '14:05 検温し平熱。', '2026-12-01', '14:05')], text: '14時に検温し平熱。' },
  // 数値: 単位なしの数に % を付けた（SpO2 96 → 96%）
  { k: 'num', what: '単位なしの数に % を付けた', refs: [ref(1, '検温時 SpO2 96 で安定。')], text: '検温時 SpO2 96% で安定。' },
  // 数値: 体温の後の数を度と書いた（KT37.2 → 37.2度）
  { k: 'num', what: '体温の後の数を度と書いた', refs: [ref(1, '検温 KT37.2 で安定。')], text: '検温 KT37.2度 で安定。' },
  // 薬名: 「〜剤」の語が元の記録に無い（ふつうの照合はカタカナ3字以上・決まった種類の語だけを見る）
  { k: 'drug', what: '「〜剤」の語が元の記録に無い', refs: [ref(1, '整腸の薬を服用した。')], text: '整腸剤を服用した。' },
  // 薬名: カタカナ2字の語が元の記録に無い
  { k: 'drug', what: 'カタカナ2字の語が元の記録に無い', refs: [ref(1, '入浴後に皮膚の保湿をした。')], text: '入浴後に皮膚の保湿をし、ガゼを当てた。' },
  // 人名: 〔他の方〕を書いた（元の記録にある）
  { k: 'person', what: '〔他の方〕を書いた', refs: [ref(1, '〔他の方〕と談笑して過ごした。')], text: '〔他の方〕と談笑して過ごした。' },
  // 人名: 敬称の付いた語（元の記録にある）
  { k: 'person', what: '敬称の付いた語（元の記録にある）', refs: [ref(1, '担当の丁丁さんと談笑して過ごした。')], text: '担当の丁丁さんと談笑して過ごした。' },
  // その他: 言い回しが元の記録から大きく離れた
  { k: 'other', what: '言い回しが元の記録から大きく離れた', refs: [ref(1, 'トイレ誘導し排尿あり。')], text: '居室で転倒し打撲を確認。' }
];
CASES.forEach(c => {
  const plain = V(c.text, c.refs);
  const strict = V(c.text, c.refs, only(c.k));
  const others = V(c.text, c.refs, allBut(c.k));
  t(c.k + ' ' + c.what + ': ふつうは通る', plain.ok === true, plain);
  t(c.k + ' ' + c.what + ': ' + c.k + ' を厳しくすると止まる（厳しい照合の印つき）', strict.ok === false && strict.strict === 1, strict);
  t(c.k + ' ' + c.what + ': 止まった理由は ' + c.k + ' の種類', strict.ok === false && C.REASON_KIND[strict.reason] === c.k, strict);
  t(c.k + ' ' + c.what + ': ほかの4つを厳しくしても止まらない', others.ok === true, others);
});

console.log('2. 厳しくしても通る答え（元の記録どおりの文は止めない）');
{
  const refs = [ref(1, '12/1 14:05 KT37.8℃。カロナール200mg 1錠服用。', '2026-12-01', '14:05'), ref(2, '朝食8割摂取。', '2026-12-02', '09:00')];
  const items = [{ text: '12/1 14:05にKT37.8℃、カロナール200mgを1錠服用。', refs: [1] }, { text: '朝食8割摂取。', refs: [2] }];
  const r = C.verify(items, refs, [], ALL);
  t('全部の種類を厳しくしても、元の記録どおりの文は通る', r.ok === true, r);
}

console.log('3. 厳しくする種類を渡さない時は今までと同じ・厳しい側で通れば必ずふつうでも通る');
{
  const BANK = CASES.map(c => ({ text: c.text, refs: c.refs })).concat([
    { text: '12/1 14:05にKT37.8℃。', refs: [ref(1, '14:05 KT37.8℃。', '2026-12-01', '14:05')] },
    { text: 'KT39.2℃の発熱。', refs: [ref(1, 'KT37.8℃。')] },
    { text: '明日受診予定。', refs: [ref(1, '受診予定。')] },
    { text: 'ロキソニンを服用。', refs: [ref(1, '鎮痛の薬を服用。')] },
    { text: '甲野さんと談笑。', refs: [ref(1, '〔ある方〕と談笑。')] },
    { text: '3日に受診。', refs: [ref(1, '12/3 受診。', '2026-12-03')] },
    { text: '2日間排便なし。', refs: [ref(1, '2日 排便なし。')] },
    { text: '', refs: [ref(1, '朝食。')] }
  ]);
  let same = true, mono = true, sub = 0;
  BANK.forEach(b => {
    const base = JSON.stringify(V(b.text, b.refs));
    if (JSON.stringify(V(b.text, b.refs, undefined)) !== base || JSON.stringify(V(b.text, b.refs, {})) !== base
        || JSON.stringify(V(b.text, b.refs, { strict: {} })) !== base || JSON.stringify(V(b.text, b.refs, { strict: { date: 'yes', num: 1 } })) !== base) same = false;
    for (let m = 0; m < 32; m++) {
      const s = {}; KINDS.forEach((k, i) => { if (m & (1 << i)) s[k] = true; });
      const r = V(b.text, b.refs, { strict: s });
      sub++;
      if (r.ok && JSON.parse(base).ok !== true) mono = false;
      if (r.ok && JSON.stringify(r) !== base) mono = false;
    }
  });
  t('厳しくする種類を渡さない・空・true でない値の時は、今までと同じ結果（' + BANK.length + '件）', same);
  t('厳しい側（32通りの組み合わせ×' + BANK.length + '件＝' + sub + '回）で通った答えは、ふつうの側でも同じ形で通る', mono);
}

console.log('4. 返事の送る形');
{
  const g = C.fbPayload('good', null);
  t('役に立った: 返事と空の種類だけ', JSON.stringify(g) === JSON.stringify({ verdict: 'good', kinds: {} }));
  t('役に立った: 空の一覧でも同じ', JSON.stringify(C.fbPayload('good', [])) === JSON.stringify(g));
  t('役に立ったに種類を付けると作らない', C.fbPayload('good', ['num']) === null);
  const w = C.fbPayload('wrong', ['num', 'date', 'num', 'other']);
  t('違う所がある: 種類ごとの文の数', JSON.stringify(w) === JSON.stringify({ verdict: 'wrong', kinds: { num: 2, date: 1, other: 1 } }));
  t('送る形のキーは verdict と kinds だけ・kinds の値は数だけ', Object.keys(w).join() === 'verdict,kinds'
    && Object.keys(w.kinds).every(k => KINDS.includes(k)) && Object.values(w.kinds).every(v => typeof v === 'number'));
  t('知らない種類の名前（文の中身など）は作らない', C.fbPayload('wrong', ['num', '朝食8割摂取。']) === null && C.fbPayload('wrong', [1]) === null);
  t('違う文が0の時は作らない', C.fbPayload('wrong', []) === null && C.fbPayload('wrong', null) === null);
  t('要約の文の上限（30）までは作り、31文は作らない（共通 DB の上限 30 と同じ・反証レビュー指摘3）', C.fbPayload('wrong', new Array(31).fill('num')) === null && C.fbPayload('wrong', new Array(30).fill('num')).kinds.num === 30);
  t('返事の名前が違うと作らない', C.fbPayload('bad', ['num']) === null && C.fbPayload(undefined, null) === null);
}

console.log('5. 厳しくする種類の合わせ方');
{
  const all = C.strictSet(null, null);
  t('共通 DB を読めない時は全部の種類を厳しく', KINDS.every(k => all[k] === true));
  t('共通 DB が空の一覧なら厳しくしない', KINDS.every(k => C.strictSet([], null)[k] === false));
  const s = C.strictSet(['num', 'name', '__proto__', 'other'], { drug: true, date: 'yes' });
  t('共通 DB の種類とこの画面の種類を合わせる・知らない名前と true でない値は捨てる',
    s.num && s.other && s.drug && !s.date && !s.person && Object.keys(s).join() === KINDS.join());
}

console.log('6. 管理者に見せる1行');
{
  const line = C.countsLine({ good: 5, wrong: 2, date: 1, num: 3, drug: 0, person: 0, other: 1 }, 30);
  t('回数を1行で出す', line === '直近30日の返事: 役に立った 5件・違う所がある 2件（違うと言われた文: 日時 1・数値 3・薬名 0・人名 0・その他 1）', line);
  t('形が違う回数は出さない', C.countsLine({ good: 5 }, 30) === null && C.countsLine({ good: '5', wrong: 0, date: 0, num: 0, drug: 0, person: 0, other: 0 }, 30) === null
    && C.countsLine(null, 30) === null && C.countsLine({ good: -1, wrong: 0, date: 0, num: 0, drug: 0, person: 0, other: 0 }, 30) === null);
  t('種類の名前は 日時・数値・薬名・人名・その他', KINDS.map(k => C.FB_LABEL[k]).join('・') === '日時・数値・薬名・人名・その他');
}

console.log('7. 厳しくする種類は AI への指示にも足す（反証レビュー指摘4）');
{
  const SELF = { key: '甲野一郎', name: '甲野 一郎', kana: '', dup: 1 };
  const ROWS = [{ kind: 'resident', name: '甲野 一郎', date: '2026-12-01', time: '14:05', shift: 'day', body: '朝食8割摂取。' }];
  const b0 = C.buildRequest(SELF, ROWS, [], []);
  const b1 = C.buildRequest(SELF, ROWS, [], [], { strict: {} });
  t('厳しくする種類が無い時は指示を変えない', b0.ok && b0.body.system === C.SYSTEM && b1.body.system === C.SYSTEM);
  const b2 = C.buildRequest(SELF, ROWS, [], [], { strict: { date: true, person: true } });
  /* 指示の文面は毎月の定期タスク（monthly-ho-prompt）が直すので、種類ごとの文は systemFor から取る（文を二重に持たない） */
  const ruleOf = k => { const o = {}; o[k] = true; const m = /\n\d+\. ([^\n]*)$/.exec(C.systemFor({ strict: o })); return m ? m[1] : '\u0000'; };
  const has = k => b2.body.system.indexOf(ruleOf(k)) >= 0;
  t('日時・人名を厳しくする時は、その2つの書き方の決まりだけを足す', b2.ok && b2.body.system.indexOf(C.SYSTEM) === 0
    && has('date') && has('person') && !has('num') && !has('drug') && !has('other') && new Set(C.FB_KINDS.map(ruleOf)).size === C.FB_KINDS.length);
  t('足しても送る記録（messages）は同じ', JSON.stringify(b2.body.messages) === JSON.stringify(b0.body.messages) && JSON.stringify(b2.refs) === JSON.stringify(b0.refs));
  const b3 = C.buildRequest(SELF, ROWS, [], [], { strict: { date: true, num: true, drug: true, person: true, other: true } });
  t('日時の決まりは、記録を書いた時刻へ寄せる書き方を求めない（反証レビュー2回目の指摘1）',
    /記録を書いた時刻を出来事の時刻として書かない/.test(b2.body.system) && !/記録の「14:05」の形で書く/.test(b2.body.system));
  t('全部の種類の時は5つの決まり（7〜11番）', /\n7\. /.test(b3.body.system) && /\n11\. /.test(b3.body.system) && !/\n12\. /.test(b3.body.system));
}

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
