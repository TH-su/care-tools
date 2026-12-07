/* tp_ai_diff_test.js — 個別機能訓練計画書の AI の案（前回との違い）を作る・決める・確定する純関数（tp-ai-diff-calc.js）の試験。
   守りたいこと（2026-12-07 本人指示）:
   1. 案は今の欄と違う所だけ（AI が「変えた」と言ったかでは決めない）。空の返事で今の値を消す案は出さない
   2. 理由は欄ごと（evalPrev.〜 は前の期の報告書欄 base・evalSelf.〜 はこの期の報告書欄 self に対応させる）
   3. 前の期の報告書欄は、今が空の欄だけを案にする
   4. 初めはどれも決めていない。全部決めるまで確定できない。印刷済・署名済の期には書かない。作った後に直された欄は書かない
   5. 全部「採らない」なら計画は1バイトも変わらない
   6. 保存してあった案・記録は、知らない欄・形の違う行を捨てて読み直す
   ★名前はすべて記号的な架空のもの。実在の利用者名を書かないこと。
     node check/unit/tp_ai_diff_test.js */
'use strict';
const path = require('path');
const D = require(path.join(__dirname, '..', '..', 'tp-ai-diff-calc.js'));

let pass = 0, fail = 0;
function t(n, c, e) {
  if (c) { pass++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); }
}
const clone = (o) => JSON.parse(JSON.stringify(o));

function plan(over) {
  const p = {
    planId: 'P2', status: 'draft_ai',
    hopeSelf: '歩いて買い物に行きたい', hopeFamily: '転ばずに過ごしてほしい',
    socialParticipation: '週2回のデイに通っている', homeEnvironment: '段差あり',
    shortGoalFunction: '（機能）下肢の筋力を保つ', shortGoalActivity: '（活動）見守りで歩く', shortGoalParticipation: '（参加）体操に参加する',
    longGoalFunction: '（機能）立ち上がりを安定させる', longGoalActivity: '（活動）屋内を一人で歩く', longGoalParticipation: '（参加）行事に参加する',
    homeExercise: '足の体操', remarks: '',
    programs: [{ content: '歩行練習' }, { content: '体操' }, { content: '' }, { content: '' }],
    shortAchievement: '', longAchievement: '', changes: '', issues: ''
  };
  return Object.assign(p, over || {});
}
function basePlan(over) {
  return Object.assign(plan({ planId: 'P1', status: 'signed', changes: '', issues: '既に書いた課題', shortAchievement: '達成', longAchievement: '達成' }), over || {});
}

console.log('\n【1】違う所だけを案にする');
{
  const p = plan(), b = basePlan({ shortAchievement: '' });
  const out = {
    plan: Object.assign({}, p, { shortGoalFunction: '（機能）下肢の筋力を高める', remarks: '', homeEnvironment: '',
      programs: [{ content: '歩行練習' }, { content: '体操を毎回行う' }] }),
    evalPrev: { shortAchievement: '', longAchievement: '一部', changes: '起き上がりが安定した', issues: '新しい課題' },
    reasons: [{ field: 'plan.shortGoalFunction', why: '達成のため一段先へ' }, { field: 'evalPrev.changes', why: '本人の様子に安定とある' },
      { field: 'plan.programs.1.content', why: '目標に合わせた' }, { field: 'plan.hopeSelf', why: '変えていない欄の理由' }, 'x', { field: '', why: 'a' }]
  };
  delete out.plan.planId; delete out.plan.status;
  const prop = D.buildProposal({ mode: 'next', out, plan: p, base: b, at: '2026-12-07T00:00:00Z', model: 'm', by: '職員甲', basePlanId: 'P1' });
  const keys = prop.items.map((x) => x.part + '.' + x.f);
  t('変えた欄だけが案になる（目標・プログラム2行目・前の期の空欄）',
    JSON.stringify(keys) === JSON.stringify(['plan.shortGoalFunction', 'plan.programs.1.content', 'base.shortAchievement', 'base.changes']), keys);
  t('★空で返った欄（居宅の環境）は今の値を消す案にしない', keys.indexOf('plan.homeEnvironment') < 0);
  t('★前の期の報告書欄は空の欄だけ（書いてある課題・達成度は案にしない）', keys.indexOf('base.issues') < 0 && keys.indexOf('base.longAchievement') < 0);
  t('前の期の達成度が空で返ったら「一部」の案にする', prop.items.find((x) => x.f === 'shortAchievement').after === '一部');
  t('★理由は欄ごと（evalPrev.〜 は前の期の報告書欄に付く）',
    prop.items.find((x) => x.f === 'changes').why === '本人の様子に安定とある' && prop.items[0].why === '達成のため一段先へ' &&
    prop.items[1].why === '目標に合わせた', prop.items.map((x) => x.why));
  t('理由が無い欄は空のまま（画面が「理由の記載なし」と出す）', prop.items.find((x) => x.f === 'shortAchievement').why === '');
  t('★初めはどれも決めていない', prop.items.every((x) => x.d === ''));
  t('前回の値（before）は書く先の今の値', prop.items[0].before === '（機能）下肢の筋力を保つ' && prop.items[3].before === '');
  t('案の頭（版・作った時刻・前の期の番号）', prop.v === 1 && prop.mode === 'next' && prop.at === '2026-12-07T00:00:00Z' && prop.basePlanId === 'P1' && prop.by === '職員甲');
  t('返ってこなかったプログラムの行（3・4行目）は案にしない', keys.indexOf('plan.programs.2.content') < 0 && keys.indexOf('plan.programs.3.content') < 0);
}
{
  const p = plan();
  const prop = D.buildProposal({ mode: 'next', out: { plan: {}, evalPrev: {}, reasons: [] }, plan: p, base: basePlan() });
  t('★空の返事では案が0件（何も消さない・前の期の達成度も埋まっている時）', prop.items.length === 0, prop.items);
  const pa = D.buildProposal({ mode: 'next', out: { plan: {}, evalPrev: {} }, plan: p, base: basePlan({ shortAchievement: '' }) });
  t('前の期の達成度が空の時だけ「一部」の案を出す（今の applyEvalPrevToBase の既定と同じ）', pa.items.length === 1 && pa.items[0].f === 'shortAchievement' && pa.items[0].after === '一部', pa.items);
  const r = D.reasonMap([{ field: 'evalSelf.changes', why: 'a' }, { field: 'evalPrev.issues', why: 'b' }, { field: 'evalSelf.changes', why: '二重' }]);
  t('理由の名前を案の部分の名前にそろえる（evalSelf→self・evalPrev→base・同じ欄は最初の1件）', r['self.changes'] === 'a' && r['base.issues'] === 'b', r);
  const fe = D.buildProposal({ mode: 'fill_eval', out: { evalSelf: { changes: '変化あり', issues: '', shortAchievement: '達成', longAchievement: '' } }, plan: p, base: basePlan() });
  t('Ⅲだけ埋める時はこの期の報告書欄（self）だけ・前の期の番号は空', fe.items.every((x) => x.part === 'self') && fe.basePlanId === '' &&
    fe.items.map((x) => x.f).join() === 'shortAchievement,longAchievement,changes', fe.items.map((x) => x.f));
  const bf = D.buildProposal({ mode: 'backfill', out: { plan: { remarks: '備考を足した' }, evalSelf: { changes: '間の期の変化' }, evalPrev: {} }, plan: p, base: basePlan() });
  t('間の期は計画書欄とこの期の報告書欄の両方', bf.items.some((x) => x.part === 'plan') && bf.items.some((x) => x.part === 'self' && x.f === 'changes'));
}

console.log('\n【2】決める・確定の見通し');
{
  const p = plan(), b = basePlan();
  const out = { plan: { shortGoalFunction: '（機能）下肢の筋力を高める', remarks: '備考の案' }, evalPrev: { changes: '起き上がりが安定した' } };
  const prop = D.buildProposal({ mode: 'next', out, plan: p, base: b, basePlanId: 'P1' });
  t('案は3件', prop.items.length === 3, prop.items.map((x) => x.f));
  t('まだ決めていないのは3件', D.undecided(prop) === 3);
  const pl0 = D.plan(prop, p, b);
  t('★決めていない案がある時は確定できない（undecided）', pl0.ok === false && pl0.why === 'undecided');
  t('範囲外の番号は決められない', D.decide(prop, 9, 'take') === false);
  D.decide(prop, 0, 'take'); D.decide(prop, 1, 'skip'); D.decide(prop, 2, 'take');
  t('全部決めた', D.undecided(prop) === 0);
  D.decide(prop, 1, 'x');
  t('知らない値は「決めていない」に戻す', prop.items[1].d === '' && D.undecided(prop) === 1);
  D.decide(prop, 1, 'skip');
  /* この期が印刷済なら、この期の欄を採る案がある確定は止める */
  const locked = Object.assign(clone(p), { status: 'printed' });
  const pl1 = D.plan(prop, locked, b);
  t('★この期が印刷済なら止める（locked）', pl1.ok === false && pl1.why === 'locked');
  t('locked は印刷済・家族署名受領済だけ', D.locked({ status: 'printed' }) && D.locked({ status: 'signed' }) && !D.locked({ status: 'reviewed' }) && !D.locked(null));
  const lockedBefore = JSON.stringify(locked);
  const ra = D.apply(prop, locked, b);
  t('★止めた時は何も書かない', ra.ok === false && JSON.stringify(locked) === lockedBefore);
  /* 前の期が署名済でも、空欄の報告書欄には書ける（期末に報告書欄を埋める運用） */
  const p2 = clone(p), b2 = clone(b);
  p2.shortGoalFunction = '職員が直した文';   /* 案を作った後に直された */
  const res = D.apply(prop, p2, b2);
  t('★作った後に直された欄は書かない（stale）', res.ok && res.stale.length === 1 && prop.items[res.stale[0]].f === 'shortGoalFunction' && p2.shortGoalFunction === '職員が直した文', res);
  t('★前の期の報告書欄は空なら書く（署名済の期でも）', res.base.join() === 'changes' && b2.changes === '起き上がりが安定した');
  t('採らない案は書かない', p2.remarks === '');
  const b3 = clone(b); b3.changes = '別の端末で書いた';
  const p3 = clone(p);
  const res3 = D.apply(prop, p3, b3);
  t('★前の期の欄が今は空でなければ書かない（stale）', res3.base.length === 0 && b3.changes === '別の端末で書いた' && res3.stale.length === 1);
  t('この期の欄は今の値が前回の値のままなら書く', res3.self.join() === 'shortGoalFunction' && p3.shortGoalFunction === '（機能）下肢の筋力を高める');
  const res4 = D.apply(prop, clone(p), null);
  t('前の期が見つからない案は書かない（stale）', res4.base.length === 0 && res4.stale.length === 1);
}

console.log('\n【3】全部「採らない」なら計画は1バイトも変わらない');
{
  const p = plan(), b = basePlan();
  const prop = D.buildProposal({ mode: 'next', out: { plan: { shortGoalFunction: '新しい', remarks: '新しい備考', programs: [{ content: '新' }] }, evalPrev: { changes: '新しい変化', issues: 'x' } }, plan: p, base: b });
  prop.items.forEach((_, i) => D.decide(prop, i, 'skip'));
  const ps = JSON.stringify(p), bs = JSON.stringify(b);
  const res = D.apply(prop, p, b);
  t('★確定はできる（ok）が、何も書かない', res.ok && res.self.length === 0 && res.base.length === 0 && res.skip.length === prop.items.length);
  t('★この期も前の期も1バイトも変わらない', JSON.stringify(p) === ps && JSON.stringify(b) === bs);
  const log = D.logEntry(prop, res, '2026-12-07T01:00:00Z', '職員乙');
  t('記録は欄の名前と数だけ（文は残さない）', log.take.length === 0 && log.skip.length === prop.items.length && JSON.stringify(log).indexOf('新しい備考') < 0 && log.by === '職員乙', log);
}

console.log('\n【4】保存してあった案・記録を読み直す');
{
  t('形の違う案は使わない（null）', D.normProposal(null) === null && D.normProposal({ v: 2, mode: 'next' }) === null && D.normProposal({ v: 1, mode: 'adjust' }) === null);
  const src = { v: 1, mode: 'next', at: 'a', model: 'm', by: 'b', basePlanId: 'P1', extra: '捨てる', items: [
    { part: 'plan', f: 'shortGoalFunction', before: 'x', after: 'y', why: 'w', d: 'take' },
    { part: 'plan', f: 'health.diagnosis', before: 'x', after: '病名', why: '', d: '' },   /* AI に送らない欄は知らない欄として捨てる */
    { part: 'self', f: 'hopeSelf', before: '', after: 'z', why: '', d: '' },             /* 報告書欄でない欄を self で */
    { part: 'other', f: 'remarks', after: 'z' },
    { part: 'plan', f: 'shortGoalFunction', before: 'x', after: '二重', d: '' },
    { part: 'base', f: 'changes', before: '', after: 'c', d: 'maybe' },
    'x', null
  ] };
  const n = D.normProposal(src);
  t('★知らない欄・形の違う行・同じ欄の2件目を捨てる', n.items.length === 2 && n.items[0].f === 'shortGoalFunction' && n.items[1].f === 'changes', n.items);
  t('決めた値は take・skip だけを残す', n.items[0].d === 'take' && n.items[1].d === '');
  t('知らない鍵は残さない', !('extra' in n) && n.basePlanId === 'P1');
  const log = D.normLog([{ at: 'a', by: 'b', mode: 'next', model: 'm', take: ['plan.remarks', 'plan.health.diagnosis', 'base.changes'], skip: ['x'], stale: null }, 'x', null]);
  t('記録は知らない欄の名前を捨てる', log.length === 1 && log[0].take.join() === 'plan.remarks,base.changes' && log[0].skip.length === 0, log);
  const many = []; for (let i = 0; i < 40; i++) many.push({ at: String(i) });
  const cut = D.normLog(many);
  t('記録は新しい方から ' + D.MAX_LOG + '件まで', cut.length === D.MAX_LOG && cut[cut.length - 1].at === '39');
  t('記録でない物は空の配列', Array.isArray(D.normLog(null)) && D.normLog({}).length === 0);
}

console.log('\n【5】AI に返してもらう形');
{
  const s = D.reasonsSchema();
  t('reasons は {field, why} の配列（足りない・余分な鍵を許さない）', s.type === 'array' && s.items.additionalProperties === false &&
    s.items.required.join() === 'field,why');
  t('件数・文字数の制限は書かない（受け付けられないため）', JSON.stringify(s).indexOf('max') < 0);
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
