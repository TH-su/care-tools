/* tp_eval_calc_test.js — 個別機能訓練計画書の「3か月ごとの評価の下書き」の試験（2026-12-17 本人指示）
   実行: node check/unit/tp_eval_calc_test.js
   守ること:
     A 評価の日が近い（14日以内・過ぎた）かと、記録の期間（作成日〜評価の日と今日の早い方・200日まで）
     B 共通 DB の答えは形を確かめ、期間の外・形の違う行は数えない。答え全体の形が違えば「読めない」
     C 回数・内容の決まった語（ケアログの選ぶ語）・中止の理由を数え、決まった語の無い内容は「そのほか」で回数だけ
     D 見立ては空けて出し（□）、選ぶまで確定できない。Ⅲへ入れる文は200字まで。本人の様子の自由な文は文へ写さない
     E 下書きに使った記録の期間と件数を必ず出す。読めなかった時は「読めませんでした」と出し、0件と取り違えない
     F 画面: 部品を読み、窓は画面だけ（印刷で隠す）・氏名は textContent・端末に残さない・外部の AI を呼ばない・console に出さない
   ★日付・氏名・番号・文はすべて架空。 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const E = require(path.join(ROOT, 'tp-eval-calc.js'));
const TPH = fs.readFileSync(path.join(ROOT, 'training-plan.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
const J = (o) => JSON.stringify(o);

console.log('\n— A. 評価の日が近いか・記録の期間 —');
t('14日後は近い', J(E.nearOf('2026-12-31', '2026-12-17')) === J({ days: 14, near: true, over: false }));
t('15日後は近くない', E.nearOf('2027-01-01', '2026-12-17').near === false);
t('過ぎた日は近い・過ぎています', J(E.nearOf('2026-12-10', '2026-12-17')) === J({ days: -7, near: true, over: true }));
t('崩れた日付は null', E.nearOf('2026-02-30', '2026-12-17') === null && E.nearOf('', '2026-12-17') === null);
t('期間は作成日〜評価の日（評価の日が今日より前）', J(E.periodOf('2026-09-01', '2026-11-30', '2026-12-17')) === J({ from: '2026-09-01', to: '2026-11-30', days: 91, clipped: false }));
t('評価の日が先なら今日まで', E.periodOf('2026-09-20', '2026-12-20', '2026-12-17').to === '2026-12-17');
t('評価の日が分からない時も今日まで', E.periodOf('2026-09-20', '', '2026-12-17').to === '2026-12-17');
const longP = E.periodOf('2025-01-01', '', '2026-12-17');
t('200日を超える時は終わりから200日に縮める（共通 DB が受ける長さ）', longP.from === '2026-05-31' && longP.clipped === true && longP.days === 201, longP);
t('作成日が無い・今日より先なら null', E.periodOf('', '', '2026-12-17') === null && E.periodOf('2026-12-20', '', '2026-12-17') === null);

const KP = [['2026-06-01', '2026-08-31', '2026-05-25', '2026-06-03', 1], ['2026-09-01', '2026-11-30', '', '', 0]];
t('評価の日は最新の期の次回の期限（居宅訪問日が無くても作成日にしない）', E.evalDateOf(KP, '') === '2026-11-30' && E.evalDateOf(KP, '', '2026-09-01') === '2026-11-30');
t('手で上書きした次回期限が早い時はそちら', E.evalDateOf(KP, '2026-11-20', '2026-09-01') === '2026-11-20' && E.evalDateOf(KP, '2026-12-20', '2026-09-01') === '2026-11-30');
t('開いている期と作成日が違えば空（前の期の評価の日を使わない）', E.evalDateOf(KP, '', '2026-11-25') === '' && E.evalDateOf(KP, '', '2026-06-01') === '');
t('崩れた kp・期限が作成日以前は空', E.evalDateOf(null, '') === '' && E.evalDateOf([], '') === '' && E.evalDateOf([['x']], '') === '' && E.evalDateOf([['2026-09-01', '2026-09-01']], '') === '');

console.log('\n— B. 共通 DB の答えの確かめ —');
const P = E.periodOf('2026-09-01', '2026-11-30', '2026-12-17');
const RAW = {
  ok: true,
  sessions: [
    { d: '2026-09-02', min: 20, res: 'done', why: '', prog: '歩行・立ち上がり' },
    { d: '2026-09-04', min: 15, res: 'done', why: '', prog: '歩行' },
    { d: '2026-09-09', min: 10, res: 'partial', why: '', prog: '関節の運動' },
    { d: '2026-09-11', min: null, res: 'cancelled', why: 'condition', prog: '歩行' },
    { d: '2026-09-16', min: null, res: 'cancelled', why: 'refused', prog: '歩行' },
    { d: '2026-09-18', min: 20, res: 'done', why: '', prog: '架空の体操' },
    { d: '2026-08-30', min: 20, res: 'done', why: '', prog: '期間の外' },
    { d: '2026-09-20', min: 20, res: 'finished', why: '', prog: '形の違う結果' },
    { d: '2026-09-23', min: 999, res: 'done', why: '', prog: '形の違う時間' },
    'こわれた行'
  ],
  notes: [
    { d: '2026-09-02', t: '架空：歩く距離が少し伸びた' },
    { d: '2026-09-04', t: '　 ' },
    { d: '2026-12-01', t: '期間の外' }
  ],
  att: { in: 10, absent: 2 }
};
const S = E.normSrc(RAW, P);
t('形の正しい行だけ6件（期間の外・結果・時間・こわれた行は捨てる）', S.sessions.length === 6 && S.bad === 4 + 2, S && { n: S.sessions.length, bad: S.bad });
t('空の様子・期間の外の様子は捨てる', J(S.notes) === J([{ d: '2026-09-02', t: '架空：歩く距離が少し伸びた' }]));
t('出欠の日数', J(S.att) === J({ in: 10, absent: 2 }));
t('答え全体の形が違えば null（読めない＝0件と取り違えない）',
  E.normSrc(null, P) === null && E.normSrc({ ok: false, error: 'shadow' }, P) === null &&
  E.normSrc({ ok: true, sessions: [], notes: [] }, P) === null && E.normSrc({ ok: true, sessions: {}, notes: [], att: { in: 0, absent: 0 } }, P) === null &&
  E.normSrc({ ok: true, sessions: [], notes: [], att: { in: -1, absent: 0 } }, P) === null);
t('同じ日の2行目は捨てる', E.normSrc({ ok: true, sessions: [RAW.sessions[0], RAW.sessions[0]], notes: [], att: { in: 0, absent: 0 } }, P).sessions.length === 1);
t('知らない中止の理由は空にする・中止でない行の理由は持たない',
  E.normSrc({ ok: true, sessions: [{ d: '2026-09-02', min: null, res: 'cancelled', why: 'xyz', prog: '' }, { d: '2026-09-03', min: 5, res: 'done', why: 'time', prog: '' }], notes: [], att: { in: 0, absent: 0 } }, P)
    .sessions.map((x) => x.why).join() === ',');

console.log('\n— C. 回数・内容の決まった語・中止の理由 —');
const SUM = E.summarize(S);
t('回数（完了3・一部1・中止2）', SUM.n === 6 && SUM.done === 3 && SUM.partial === 1 && SUM.cancelled === 2, SUM);
t('実施した時間の合計は中止を入れない', SUM.minutes === 65, SUM.minutes);
t('決まった語はケアログの選ぶ語だけ（中止の回は数えない）', SUM.terms['歩行'] === 2 && SUM.terms['立ち上がり'] === 1 && SUM.terms['関節の運動'] === 1 && SUM.terms['バランス'] === 0, SUM.terms);
t('決まった語の無い内容は「そのほか」で回数だけ', SUM.other === 1);
t('多い順に並べ、そのほかは最後', E.termsText(SUM, true) === '歩行2回・立ち上がり1回・関節の運動1回・そのほか1回', E.termsText(SUM, true));
t('中止の理由', E.whyText(SUM) === '体調不良1・本人の希望1', E.whyText(SUM));
t('回数の1行', E.countText(SUM) === '実施の記録 6件（完了3・一部1・中止2）');
t('選ぶ語はケアログ（care-log の TRAINING_PROGRAM_CHIPS）と同じ6語', E.TERMS.join() === '立ち上がり,歩行,筋力,バランス,関節の運動,手指の運動');
t('自由な文（内容の「架空の体操」）は語として数えない', E.termsText(SUM, false).indexOf('架空') < 0);

console.log('\n— D. 見立ては空けて出し、選ぶまで確定できない —');
const PLAN = { shortGoalFunction: '架空：立ち上がりが安定する', shortGoalActivity: '架空：居室からトイレまで歩く', shortGoalParticipation: '',
  longGoalFunction: '架空：下肢の筋力を保つ', longGoalActivity: '', longGoalParticipation: '架空：行事に参加する' };
const G = E.goalsOf(PLAN);
t('空でない目標だけ4つ・見立ては空', G.length === 4 && G.every((g) => g.look === '') && G.map((g) => g.k).join() === 'shortGoalFunction,shortGoalActivity,longGoalFunction,longGoalParticipation');
const T0 = E.textOf(G, SUM, P, true);
t('下書きの文は見立てを□で空ける', /短期目標の機能：□、活動：□/.test(T0) && /長期目標の機能：□、参加：□/.test(T0), T0);
t('下書きの文に期間と回数と決まった語', T0.indexOf('評価（9/1〜11/30・機能訓練4回・中止2回）') === 0 && /主な内容は歩行2回・立ち上がり1回・関節の運動1回。$/.test(T0), T0);
t('本人の様子の自由な文は写さない', T0.indexOf('距離') < 0 && T0.indexOf('架空') < 0, T0);
t('見立てを選ばないと確定できない', E.confirmProblems(G, T0).some((m) => /見立てを選んでいない目標/.test(m)) && E.confirmProblems(G, T0).some((m) => /□/.test(m)));
const G2 = G.map((g, i) => Object.assign({}, g, { look: E.LOOKS[i % 3] }));
const T1 = E.textOf(G2, SUM, P, true);
t('選んだ見立てが文に入る', /短期目標の機能：近づいた、活動：変わらない。長期目標の機能：遠のいた、参加：近づいた。/.test(T1), T1);
t('選んで文があれば確定できる', E.confirmProblems(G2, T1).length === 0, E.confirmProblems(G2, T1));
t('200字を超えると確定できない', E.confirmProblems(G2, 'あ'.repeat(201)).some((m) => /201字/.test(m)) && E.confirmProblems(G2, 'あ'.repeat(200)).length === 0);
t('文が空なら確定できない', E.confirmProblems(G2, '　').some((m) => /空/.test(m)));
t('目標が1つも無ければ確定できない', E.confirmProblems([], '文').some((m) => /目標が1つも/.test(m)));
t('見立ての語は3つだけ', E.LOOKS.join() === '近づいた,変わらない,遠のいた');
t('記録を読めない時は記録の部分を書かない', E.textOf(G2, E.summarize(null), P, false) === '評価（9/1〜11/30）。短期目標の機能：近づいた、活動：変わらない。長期目標の機能：遠のいた、参加：近づいた。', E.textOf(G2, E.summarize(null), P, false));
t('6つ全部の目標でも文は200字に収まる（目標の文は写さない）',
  E.textOf(E.goalsOf({ shortGoalFunction: 'あ', shortGoalActivity: 'あ', shortGoalParticipation: 'あ', longGoalFunction: 'あ', longGoalActivity: 'あ', longGoalParticipation: 'あ' })
    .map((g) => Object.assign(g, { look: '変わらない' })), SUM, P, true).length <= E.TEXT_MAX);

console.log('\n— E. 下書きに使った記録の期間と件数 —');
const F1 = E.footOf(P, SUM, true, '');
t('期間・日数・件数・様子・出欠', F1 === '下書きに使った記録：2026/9/1〜2026/11/30（91日間）・実施の記録 6件（完了3・一部1・中止2）・機能訓練のようす 1件・出欠 来た10日・休み2日', F1);
const F2 = E.footOf(P, E.summarize(null), false, '通信できませんでした');
t('読めなかった時は「読めませんでした」と出し、0件と書かない', /読めませんでした（通信できませんでした）。件数は数えていません$/.test(F2) && F2.indexOf('0件') < 0, F2);
t('縮めた期間はそう出す', /終わりから200日に縮めています/.test(E.footOf(longP, SUM, true, '')));
t('期間が無い時', /期間を決められません/.test(E.footOf(null, SUM, true, '')));

console.log('\n— F. 画面 —');
const blockStart = TPH.indexOf('3か月ごとの評価の下書き（2026-12-17 本人指示）═══');
const blockEnd = TPH.indexOf('/* ── 本人の様子（AIへの依頼のもと）── */', blockStart);
const BLOCK = TPH.slice(blockStart, blockEnd);
t('部品を読み込む（版つき）', /<script src="tp-eval-calc\.js\?v=\d{4}-\d{2}-\d{2}(\.\d+)?"><\/script>/.test(TPH));
t('窓と入口は印刷で隠す', /@media print\{#evalPop,#evalDraftBox,\.due-ev\{display:none !important\}\}/.test(TPH));
t('窓の処理が見つかる', blockStart > 0 && blockEnd > blockStart && BLOCK.length > 2000);
t('共通 DB の口 tp_eval_src だけを読む', /rpc\('tp_eval_src', \{ p_mid: s_\(mid\), p_from: period\.from, p_to: period\.to \}\)/.test(BLOCK));
t('innerHTML を使わない（氏名・様子は textContent・el）', !/innerHTML/.test(BLOCK));
t('端末に残さない（localStorage・sessionStorage を触らない）', !/localStorage|sessionStorage|lsSet|lsGet/.test(BLOCK));
t('外部の AI を呼ばない', !/aiRun|su-ai|aiCall|fetch\(/.test(BLOCK));
t('console に出さない', !/console\./.test(BLOCK));
t('遅れた答えは捨てる（世代と開いている方の照合）', /EV\.seq !== seq \|\| !tpSame_\(EV\.hold\)/.test(BLOCK));
t('確定はⅢ（changes）へ入れて今ある保存の道（markDirty・saveNow）', /p\.changes = text;[\s\S]*markDirty\(\);[\s\S]*saveNow\(true\)/.test(BLOCK));
t('達成度（達成・一部・未達）は書き換えない', !/Achievement\s*=/.test(BLOCK));
t('文が入っているⅢは確かめてから置き換える', /もう文が入っています/.test(BLOCK));
t('現場の端末では入口を出さない', /isFieldDevice\(\)\) return;/.test(BLOCK));
t('最新の期だけ', /evLatest_\(p\)/.test(BLOCK));
t('窓のいちばん下に期間と件数（footOf）', /\$\('evFoot'\)\.textContent = [^;]*TPEval\.footOf/.test(BLOCK) && /<p class="muted ev-foot" id="evFoot"><\/p>\s*<\/div>\s*<\/div>/.test(TPH));
t('編集画面を描く時に入口を描く', /renderMoveEvalBox\(\);\n  renderEvalDraftBox\(\);/.test(TPH));
t('期限の一覧の評価の行に「評価の下書き」', /it\.kind === 'eval' && window\.TPEval[\s\S]{0,400}'評価の下書き'/.test(TPH));
t('Escape でも閉じる', /closeFieldPop\(\);\n    if \(EV\) closeEvalPop\(false\);/.test(TPH));
t('見立ての選ぶ欄に名前（label for）', /lab\.setAttribute\('for', 'evLook' \+ i\)/.test(BLOCK) && /sel\.id = 'evLook' \+ i/.test(BLOCK));

console.log('\n' + (fail ? '✗' : '✓') + ' tp_eval_calc_test: ' + pass + ' 合格 / ' + fail + ' 不合格');
if (fail) process.exit(1);
