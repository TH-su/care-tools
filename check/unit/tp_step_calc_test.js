/* 個別機能訓練計画書の「作業の流れ」（tp-step-calc.js・training-plan.html・2026-12-22 本人指示）
   実行: node check/unit/tp_step_calc_test.js
   守りたいこと:
     1. 段の名前は代表者が決めた5つ
     2. 期の中身から、済みの段・次にする段・次にすることの1行が決まる（未確定の AI の案がある時は 4 を済みにしない）
     3. 画面は5つの段を1段ずつ出す。どの欄も必ずどれか1つの段に入り、保存はどの段からでも押せる
     4. 欄へ移る前に、その欄のある段を出す（隠れた欄へ移ろうとして何も起きない、を作らない）
     5. 端末に残さない・console に出さない・押す所は 44px 以上
   ★材料はすべて架空。 */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const CALC = fs.readFileSync(path.join(ROOT, 'tp-step-calc.js'), 'utf8');
const HTML = fs.readFileSync(path.join(ROOT, 'training-plan.html'), 'utf8');
const box = {}; new Function('window', CALC)(box);
const S = box.TPStep;
const full = { hasPlan: true, planner: '見本 職員', periodFrom: '2026-01-01', periodTo: '2026-03-31' };

console.log('1. 段の名前');
t('5つの段の名前は決めたとおり', JSON.stringify(S.NAMES) === JSON.stringify(['期を選ぶ・作る', '基本事項を入れる', '本人の様子を選んで AI に案を作らせる', '案を確かめて確定し、内容を直す', '保存して印刷し、説明と署名を記録する']));

console.log('2. 済みの段と次にする段');
{
  let s = S.stateOf({ hasPlan: false });
  t('期が無い時は 1 から。済みの段は無い', s.next === 1 && s.done.every((d) => !d) && /この日付で計画を追加/.test(s.msg));
  s = S.stateOf({ hasPlan: true, status: 'none' });
  t('期はあるが計画期間・作成者が空なら 2', s.next === 2 && s.done[0] && !s.done[1]);
  s = S.stateOf(Object.assign({}, full, { status: 'none' }));
  t('基本事項が入っていて未作成なら 3（ボタンの名前は端末で変わるので、見出しの文で案内する）', s.next === 3 && /傾向は必須/.test(s.msg) && /「AIに文案を作らせる」/.test(s.msg) && !/次期を生成/.test(s.msg) && HTML.includes('>AIに文案を作らせる</span>'));
  t('手で書く時の進み方も案内する', /5 で状態を「確認・修正済」/.test(s.msg));
  s = S.stateOf({ hasPlan: true, status: 'signed' });
  t('確かめの済んだ期は、計画期間・作成者が空でも 2 へ戻さない', s.next === 0 && s.done[1]);
  s = S.stateOf({ hasPlan: true, status: 'none', planner: '　 ', periodFrom: '2026-01-01', periodTo: '2026-03-31' });
  t('空白だけの作成者は入っていないと読む', s.next === 2);
  s = S.stateOf(Object.assign({}, full, { status: 'none', pending: true }));
  t('案の件数が分からない・0件の時は「閉じる」の案内', s.next === 4 && /違う所はありませんでした/.test(s.msg) && /「閉じる」/.test(s.msg));
  s = S.stateOf(Object.assign({}, full, { status: 'none', pending: true, pendingCount: 3 }));
  t('未確定の AI の案がある時は 3 を済みにして 4（採る／採らないの案内）', s.next === 4 && s.done[2] && !s.done[3] && /「採る」「採らない」/.test(s.msg) && /確定する/.test(s.msg));
  s = S.stateOf(Object.assign({}, full, { status: 'reviewed', pending: true }));
  t('確認・修正済でも、未確定の案が残っていれば 4 は済みにしない', s.next === 4 && !s.done[3]);
  s = S.stateOf(Object.assign({}, full, { status: 'draft_ai' }));
  t('AI生成のままなら 4（確かめて直す）', s.next === 4 && /確認・修正済/.test(s.msg));
  s = S.stateOf(Object.assign({}, full, { status: 'reviewed' }));
  t('確認・修正済なら 5（保存して印刷）', s.next === 5 && /印刷プレビューへ/.test(s.msg));
  s = S.stateOf(Object.assign({}, full, { status: 'printed' }));
  t('印刷済で説明日が空なら、先に説明日', s.next === 5 && s.msg === '説明日を入れてください。');
  s = S.stateOf(Object.assign({}, full, { status: 'printed', signOn: '2026-01-10' }));
  t('印刷済で受領日だけある時も、先に説明日（説明日が無いと家族署名受領済にできない）', /説明日を入れて/.test(s.msg));
  s = S.stateOf(Object.assign({}, full, { status: 'printed', explainedDate: '2026-01-05' }));
  t('説明日があって受領日が空なら、署名の受領日', /署名の受領日を入れて/.test(s.msg));
  s = S.stateOf(Object.assign({}, full, { status: 'printed', explainedDate: '2026-01-05', signOn: '2026-01-10' }));
  t('印刷済で説明日と受領日があれば、状態を家族署名受領済へ', s.next === 5 && /家族署名受領済/.test(s.msg));
  s = S.stateOf(Object.assign({}, full, { status: 'signed' }));
  t('署名まで済んだ期は全部済み（次の期を作る案内）', s.next === 0 && s.done.every(Boolean) && /次の期を作る/.test(s.msg));
  s = S.stateOf(Object.assign({}, full, { status: 'へんな値' }));
  t('知らない状態は未作成として読む', s.next === 3);
  t('空の入力でも落ちない', S.stateOf().next === 1 && S.stateOf(null).next === 1);
  t('開く段: 次にする段。全部済みは fallback', S.openStep(Object.assign({}, full, { status: 'reviewed' }), 1) === 5 && S.openStep(Object.assign({}, full, { status: 'signed' }), 4) === 4 && S.openStep(Object.assign({}, full, { status: 'signed' }), 9) === 1);
  t('段の番号は 1〜5 の整数だけ', S.clampStep(0) === 1 && S.clampStep(6) === 1 && S.clampStep('3') === 3 && S.clampStep(2.5) === 1 && S.clampStep('x') === 1);
}

console.log('3. 画面は1段ずつ出す');
{
  const a = HTML.indexOf('<section id="scr-edit"'), b = HTML.indexOf('</section>', a);
  const ED = HTML.slice(a, b);
  t('★段の印は部品が読めた時に JS が付ける（HTML に直書きしない＝部品が読めない時は全部の欄が出る）', !/<section id="scr-edit"[^>]*data-tps-cur/.test(ED) && /if \(typeof TPStep !== 'object' \|\| !TPStep\) return;[\s\S]{0,400}setAttribute\('data-tps-cur'/.test(HTML));
  const steps = (ED.match(/data-tps="(\d)"/g) || []).map((x) => x.slice(10, 11));
  t('5つの段の箱が全部ある', ['1', '2', '3', '4', '5'].every((n) => steps.includes(n)), steps);
  for (let n = 1; n <= 5; n++) t(n + ' の段だけを出す決まりがある', new RegExp('#scr-edit\\[data-tps-cur="' + n + '"\\] \\[data-tps\\]:not\\(\\[data-tps="' + n + '"\\]\\)').test(HTML));
  /* 欄がどの段の箱に入っているか（箱の始まりの位置で切って確かめる） */
  const cuts = []; const re = /<div[^>]*data-tps="(\d)"[^>]*>/g; let m;
  while ((m = re.exec(ED))) cuts.push({ at: m.index, n: m[1] });
  const navAt = ED.indexOf('class="cd tps-nav"');
  /* 箱の終わりまでを数える（箱の外＝どの段でも出る） */
  const endOf = (at) => { let d = 0; const r = /<div\b|<\/div>/g; r.lastIndex = at; let x; while ((x = r.exec(ED))) { d += x[0] === '</div>' ? -1 : 1; if (d === 0) return x.index; } return ED.length; };
  cuts.forEach((c) => { c.end = endOf(c.at); });
  const stepOf = (id) => { const at = ED.indexOf('id="' + id + '"'); if (at < 0) return 'なし'; for (const c of cuts) if (c.at <= at && at < c.end) return c.n; return '全部'; };
  const want = { planSel: '1', fPlanDate: '1', btnAddAt: '1', planTimeline: '1', trashCard: '1', stopCard: '1',
    btnPullMaster: '2', fPeriodFrom: '2', fPlanner: '2', fDiagnosis: '2',
    sTrend: '3', btnGenNext: '3', btnGenEval: '3',
    evalDraftBox: '全部', moveEvalBox: '全部', aiErr: '全部', aiNotes: '全部', genState: '全部', btnAiUndo: '全部',
    aiProposal: '4', editView: '4', cmpBox: '4', fieldsBox: '4',
    fExplainedDate: '5', fExplainer: '5', fSignOn: '5', fSignBy: '5', fStatus: '5', statusHint: '5',
    btnSave: '全部', btnToPrint: '全部', saveState: '全部', editBanners: '全部', nameFixBar: '全部' };
  const bad = Object.keys(want).filter((id) => stepOf(id) !== want[id]).map((id) => id + '=' + stepOf(id));
  t('欄はそれぞれ決めた段に入っている・保存はどの段でも出る', bad.length === 0, bad);
  t('氏名と「この方の画面」と流れの帯は、どの段でも出る', ED.indexOf('id="edName"') < cuts[0].at && ED.indexOf('id="tpHop"') < cuts[0].at && ED.indexOf('id="tpsBar"') < cuts[0].at);
  t('同じ id を2つ置いていない', ['btnPullMaster', 'fExplainedDate', 'fExplainer', 'fSignOn', 'fSignBy', 'fStatus', 'statusHint', 'aiProposal', 'moveEvalBox', 'evalDraftBox'].every((id) => HTML.split('id="' + id + '"').length === 2));
  t('部品を読む（版つき）・先読みも同じ版', /<script src="tp-step-calc\.js\?v=([0-9.-]+)"><\/script>/.test(HTML) && HTML.includes('<link rel="preload" as="script" href="tp-step-calc.js?v=' + HTML.match(/<script src="tp-step-calc\.js\?v=([0-9.-]+)"/)[1] + '">'));
}

console.log('4. 欄へ移る前に段を出す・段を移る時');
{
  const fn = (name) => { const m = HTML.match(new RegExp('function ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}')); return m ? m[0] : ''; };
  ['fExplainedDate', 'fSignBy', 'sTrend'].forEach((id) => {
    const all = HTML.split("$('" + id + "').focus()").length - 1, ok = HTML.split("tpsReveal($('" + id + "')); $('" + id + "').focus()").length - 1;
    t(id + ' へ移る所は全部、先にその段を出す', all > 0 && all === ok, [all, ok]);
  });
  t('期を選び直したら、その期の次にする段を出す（1 の段で選び直している間は動かさない）', /renderEdit\(\);\s*if \(TPS_CUR !== 1\) tpsAuto\(4\);/.test(fn('switchPlan')));
  t('利用者を開いたら、最新の期の次にする段を出す（位置は動かさない）', /renderEdit\(\);\s*tpsAuto\(1, \{ stay: true \}\);/.test(HTML));
  t('期を作ったら基本事項の段へ', /if \(opts\.silent !== true\) tpsGo\(2\);/.test(HTML));
  t('AI の案ができたら、案を選ぶ段へ（違いが無い時も）', /if \(!quiet\) \{\s*renderEdit\(\);\s*tpsGo\(4\);/.test(HTML));
  t('4 の段を出した時に様式の幅を合わせ直す', /if \(TPS_CUR === 4 && editMode\(\) === 'sheet'\) \{[^\n]*fitCmp\(\);[^\n]*scheduleCmpFit\(\);/.test(fn('tpsGo')));
  t('見出しの高さを測ってその下へ出す・帯のボタンで移った時はいまの段のボタンへ戻す', /querySelector\('\.hdr'\)/.test(fn('tpsGo')) && /aria-current="step"/.test(fn('tpsGo')) && /\.focus\(/.test(fn('tpsGo')));
  t('中身が変わった時だけ帯を描き直す', /if \(key === TPS_KEY && host\.firstChild\) return;/.test(fn('tpsRender')));
  t('★案はこの期に置いてある物だけを数える（次の期の案の分で「案があります」と出さない）', /pending: !!pr,/.test(fn('tpsInput')) && !/tpdPendingOf_/.test(fn('tpsInput')));
  t('描き直しのたびに流れの帯を描く', /tpsRender\(\);\s*\}$/.test(fn('renderEdit')) && /tpsRender\(\)/.test(fn('markDirty')));
  t('案が無い時は案の箱を出さない（案を描く所でも合わせる）', /c\.hidden = !h\.firstChild;/.test(fn('tpsPropSync')) && /renderAiProposal\(p\);[^\n]*\n\s*tpsPropSync\(\);/.test(HTML) && /tpsPropSync\(\);/.test(fn('tpsRender')));
  t('流れの帯は innerHTML を使わない', !/innerHTML/.test(fn('tpsRender')));
}

console.log('5. 残さない・出さない・押しやすさ');
{
  const blk = HTML.slice(HTML.indexOf('var TPS_CUR = 1,'), HTML.indexOf('function loadServerGuards'));
  t('段の位置を端末に残さない', blk.length > 500 && !/localStorage|sessionStorage|lsSet|lsGet/.test(blk) && !/localStorage|sessionStorage|document|console/.test(CALC.replace(/\/\*[\s\S]*?\*\//g, '')));
  t('console に出さない', !/console\./.test(blk));
  t('段のボタンは押す所の高さの下限つき', /\.tps-step\{[^}]*min-height:var\(--tap-min\)/.test(HTML));
  t('流れの帯の CSS は tps- の名前だけ', (HTML.match(/^\.(tps-[a-z-]+)/gm) || []).length >= 6);
  t('せまい画面では段を番号だけにし、いまの段の名前を1行で出す（名前は読み上げに残す）', /\.tps-cur\{display:none/.test(HTML) && /@media \(max-width:899px\)\{[\s\S]*?\.tps-step \.tps-tx\{position:absolute;width:1px;height:1px[\s\S]*?\.tps-cur\{display:block\}/.test(HTML) && !/\.tps-tx\{[^}]*display:none/.test(HTML));
}

console.log('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
