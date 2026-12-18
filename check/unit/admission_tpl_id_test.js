/* 入居申込・調整（admission-flow.html）── 標準タスクの変わらない番号（tplId）の試験（2026-12-07 本人指示）
   実行: node check/unit/admission_tpl_id_test.js
   守ること:
     1. 番号の一覧は決めた値のまま（数・重なりなし・形）。飛び先の表の鍵は全部その中にある
     2. 番号の無い古いタスクは、起票した時の件名（{{訪問}} のまま・名前入り・名前なし）から同じ番号に結び付く。分類が違う・手で書いた件名には付けない
     3. 施設名が変わっても（起票した時と今で件名が違っても）「まだ終わっていないこと」に未起票として出ない
     4. 読み込みで番号を付けても時刻（updatedAt）を進めない・2台で同じ番号・知らない番号は消さない
     5. 古いタブ（番号なし）と新しいタブ（番号あり）の統合の後も、全部のタスクに番号がある
     6. 標準タスクの追加は番号で選び、番号を付けて起票する／要記入の欄も番号で決まる
   ★氏名・事業所名は全て架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(process.env.AF_HTML || path.join(ROOT, 'admission-flow.html'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
function cutF(name) {
  const h = SRC.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つかりません: ' + name);
  let i = SRC.indexOf('{', h), d = 0;
  for (; i < SRC.length; i++) { if (SRC[i] === '{') d++; else if (SRC[i] === '}') { d--; if (d === 0) return SRC.slice(h, i + 1); } }
}
const line = re => { const m = re.exec(SRC); if (!m) throw new Error('行が見つかりません: ' + re); return m[0]; };
/* 標準タスクの表から tplIdOf までの区間（表・番号の引き・件名の形）をそのまま切り出す */
function tplBlock() {
  const a = SRC.indexOf('var TEMPLATES = [');
  const b = SRC.indexOf('function tplIdOf(');
  if (a < 0 || b < 0) throw new Error('標準タスクの区間が見つかりません');
  return SRC.slice(a, b) + cutF('tplIdOf');
}
function box(facName) {
  const b = { window: { SUFacility: { nameOf: k => (facName && facName[k]) || '' } }, Date, String, Math, Array, Object, JSON, Number, RegExp };
  vm.createContext(b);
  vm.runInContext([line(/var DB_V = [^\n]*/), line(/var STAGES = \[[\s\S]*?\];/), line(/var STAGE_MIGRATE = [^\n]*/),
    line(/var CLEAR_META = \{[\s\S]*?\};/), line(/var CLEAR_MARK_RE = [^\n]*/), line(/var UNDO_ARRAY_KEYS = [^\n]*/),
    line(/var FAC_TOKEN_RE = [^\n]*/), tplBlock(), line(/var TODO_TARGETS = \{[\s\S]*?\n\};/),
    ...['newId', 'nowIso', 'isObj', 'asObj', 'asArr', 'asStr', 'stageIdx', 'isBlankVal', 'clearHash', 'parseClearMark', 'pickClearMark', 'reviveMark',
        'applyCleared', 'famLegacyKey_', 'famLegacyId_', 'famEnsureIds_', 'famStamp_', 'famSaveMerge_', 'famLive_', 'normalizeCand', 'normalizeDb',
        'mergeById', 'mergeShallowPreferFilled', 'mergeAssess', 'mergeCand', 'mergeDb', 'facFill', 'rcAdmit_', 'tplOn_', 'stageTodo', 'todoTarget',
        'todoFieldEmpty_', 'todoNeedIds'].map(cutF)].join('\n'), b);
  /* 施設情報を読めた後の件名（画面の applyFacilityNames と同じ差し込み） */
  b.fill = () => vm.runInContext('TEMPLATES.forEach(function (t) { t[1] = facFill(t[1]); });', b);
  return b;
}
const T0 = '2026-12-07T01:00:00.000Z', T1 = '2026-12-07T02:00:00.000Z';
const clone = o => JSON.parse(JSON.stringify(o));
const cand = (tasks, stage) => ({ id: 'c1', name: '架空 太郎', stage: stage || 'decided', stageDates: {}, contacts: [], tasks: tasks, log: [], nudges: [],
  assess: {}, family: [], deleted: false, updatedAt: T0 });
const task = (id, cat, title, extra) => Object.assign({ id: id, cat: cat, title: title, dir: 'ask', due: '', st: 'todo', doneAt: '', note: '', updatedAt: T0 }, extra || {});

const PIN = ['apply', 'contract', 'cost', 'items', 'keyperson', 'cm-answer', 'cm-facesheet', 'cm-meeting', 'cm-handover',
  'hp-ref-ask', 'hp-ref-get', 'hp-summary', 'hp-conf', 'hp-doctor', 'rx-notebook', 'rx-handover', 'rx-mgmt',
  'gov-insurance', 'gov-address', 'gov-welfare', 'eq-bed', 'eq-deliver', 'fc-judge', 'fc-room', 'fc-care', 'fc-dayof',
  'kt-diet', 'kt-start', 'hc-plan', 'hc-start', 'dc-adjust', 'dc-start',
  /* 2026-12-18 に足した記録の完成度の項目の6件（試験は admission_rc_task_test.js） */
  'rc-cert', 'rc-doctor', 'rc-meds', 'rc-famorder', 'rc-photoconsent', 'rc-disclosure'];

console.log('\n— 1. 番号の一覧 —');
{
  const b = box();
  const ids = vm.runInContext('TEMPLATES.map(function (t) { return t[5]; })', b);
  t('番号は決めた38件のまま（並び・値とも）', JSON.stringify(ids) === JSON.stringify(PIN), ids);
  t('番号は重ならない', new Set(ids).size === ids.length, '');
  t('番号の形は英小文字・数字・ハイフン', ids.every(x => b.TPL_ID_RE.test(x)), ids);
  const keys = vm.runInContext('Object.keys(TODO_TARGETS)', b);
  t('飛び先の表の鍵は全部番号（件名を鍵にしない）', keys.length === 9 && keys.every(k => ids.indexOf(k) >= 0), keys);
  t('知らない番号・壊れた番号は引けない', b.tplById('nope') === null && b.tplById('') === null && b.tplById('__proto__') === null && b.tplById('constructor') === null, '');
}

console.log('\n— 2. 番号の無い古いタスクを件名から結び付ける —');
{
  const b = box();
  t('{{訪問}} のまま起票した件名', b.tplIdOf(task('t1', 'homecare', '訪問介護（{{訪問}}）の計画作成依頼')) === 'hc-plan', '');
  t('名前なしで起票した件名（括弧ごと消えた形）', b.tplIdOf(task('t1', 'homecare', '訪問介護の計画作成依頼')) === 'hc-plan', '');
  t('デイの（該当時）つきの件名（名前なし・{{通所}} のまま）', b.tplIdOf(task('t1', 'daycare', 'デイの利用調整（該当時）')) === 'dc-adjust'
    && b.tplIdOf(task('t1', 'daycare', 'デイ（{{通所}}）の利用調整（該当時）')) === 'dc-adjust', '');
  t('名前の無い件名', b.tplIdOf(task('t1', 'family', '入居申込書の受領')) === 'apply', '');
  t('分類が違えば結び付けない', b.tplIdOf(task('t1', 'gov', '入居申込書の受領')) === '', '');
  t('手で書いた件名には付けない', b.tplIdOf(task('t1', 'family', '入居申込書の受領（再送）')) === '' && b.tplIdOf(task('t1', 'family', '')) === '', '');
  t('番号を持つタスクは番号が先（件名が違っても）', b.tplIdOf(task('t1', 'family', '書き換わった件名', { tplId: 'apply' })) === 'apply', '');
  t('知らない番号は件名で決め直す', b.tplIdOf(task('t1', 'family', '入居申込書の受領', { tplId: 'zz-future' })) === 'apply', '');
  /* 反証レビュー 2026-12-07: 括弧の中を広く当てると、手で書いた似た件名に番号が付いて外せなくなる */
  const named = box({ '訪問': '架空ヘルパー', '通所': '架空デイ' });
  t('今の施設名を差し込んだ件名', named.tplIdOf(task('t1', 'homecare', '訪問介護（架空ヘルパー）の計画作成依頼')) === 'hc-plan'
    && named.tplIdOf(task('t1', 'daycare', 'デイ（架空デイ）の利用調整（該当時）')) === 'dc-adjust', '');
  t('手で書いた似た件名（括弧の中だけ違う）には付けない',
    ['訪問介護（夜間追加）の計画作成依頼', '訪問介護（再）の計画作成依頼'].every(x => named.tplIdOf(task('t1', 'homecare', x)) === '')
    && named.tplIdOf(task('t1', 'daycare', 'デイ（変更）の利用調整（該当時）')) === '', '');
  /* 施設名に全角の括弧があっても、今の名前の件名なら結び付く（直す前と同じ） */
  const paren = box({ '訪問': '架空（本店）' });
  t('施設名に全角の括弧がある件名', paren.tplIdOf(task('t1', 'homecare', '訪問介護（架空（本店））の計画作成依頼')) === 'hc-plan', '');
}

console.log('\n— 3. 施設名が変わっても未起票に出ない —');
{
  /* 起票した時は「架空ヘルパー」、今は「架空ケア」。番号を持って起票したタスクは、件名が古い名前のままでも番号で合う */
  const b = box({ '訪問': '架空ケア', '通所': '架空デイ' }); b.fill();
  t('今の件名は新しい名前で差し込まれている', b.tplById('hc-plan')[1] === '訪問介護（架空ケア）の計画作成依頼', b.tplById('hc-plan')[1]);
  const c = b.normalizeCand(cand([task('t1', 'homecare', '訪問介護（架空ヘルパー）の計画作成依頼', { tplId: 'hc-plan' })]));
  const td = b.stageTodo(c);
  t('起票済みの件は未起票（missing）に出ない', !td.missing.some(tp => tp[5] === 'hc-plan'), td.missing.map(tp => tp[5]));
  t('終わっていない件として（undone に）出る', td.undone.some(x => x.id === 't1'), td.undone.map(x => x.id));
  c.tasks[0].st = 'done';
  t('完了にすれば残りから消える', !b.stageTodo(c).undone.some(x => x.id === 't1') && !b.stageTodo(c).missing.some(tp => tp[5] === 'hc-plan'), '');
  /* 施設名が読めた後でも、名前なし・{{訪問}} のままで起票した古いタスクは結び付く */
  const c3 = b.normalizeCand(cand([task('t1', 'homecare', '訪問介護の計画作成依頼'), task('t2', 'daycare', 'デイ（{{通所}}）の利用調整（該当時）')]));
  t('施設名が読めた後も、名前なしの古い件名は番号が付く', c3.tasks[0].tplId === 'hc-plan' && c3.tasks[1].tplId === 'dc-adjust', c3.tasks);
  /* 同じ番号が2件（終わった方と終わっていない方）→ 終わっていない方を残す */
  const c2 = b.normalizeCand(cand([task('t1', 'homecare', '訪問介護の計画作成依頼', { st: 'wait' }), task('t2', 'homecare', '訪問介護（架空ケア）の計画作成依頼', { st: 'done' })]));
  t('同じ番号が2件の時は終わっていない方を出す', b.stageTodo(c2).undone.some(x => x.id === 't1'), b.stageTodo(c2).undone.map(x => x.id));
}

console.log('\n— 4. 読み込みで番号を付ける —');
{
  const b1 = box(), b2 = box({ '訪問': '架空ケア' });
  const raw = cand([task('t1', 'family', '入居申込書の受領'), task('t2', 'homecare', '訪問介護の計画作成依頼'),
    task('t3', 'family', '手で書いたタスク'), task('t4', 'family', '入居申込書の受領', { tplId: 'zz-future' }),
    task('t5', 'homecare', '訪問介護（架空ケア）の計画作成依頼')]);
  const A = b1.normalizeCand(clone(raw)), B = b2.normalizeCand(clone(raw));
  t('古い標準タスクに番号が付く', A.tasks[0].tplId === 'apply' && A.tasks[1].tplId === 'hc-plan', A.tasks.map(x => x.tplId));
  t('手で書いたタスクには付けない', !('tplId' in A.tasks[2]), A.tasks[2]);
  t('知らない番号（後の版の番号）は消さずに残す', A.tasks[3].tplId === 'zz-future', A.tasks[3]);
  t('2台（施設名の読めた・読めない）で付けた番号は食い違わない（付けない側は空のまま）',
    A.tasks.every((x, i) => !x.tplId || !B.tasks[i].tplId || x.tplId === B.tasks[i].tplId) && B.tasks[4].tplId === 'hc-plan' && !('tplId' in A.tasks[4]),
    [A.tasks.map(x => x.tplId), B.tasks.map(x => x.tplId)]);
  t('時刻（updatedAt）を進めない', A.tasks.every(x => x.updatedAt === T0) && A.updatedAt === T0, A.tasks.map(x => x.updatedAt));
  t('件名は書き換えない', B.tasks[4].title === '訪問介護（架空ケア）の計画作成依頼', B.tasks[4].title);
  t('もう一度読んでも変わらない', JSON.stringify(b1.normalizeCand(clone(A))) === JSON.stringify(A), '');
}

console.log('\n— 5. 古いタブと新しいタブの統合 —');
{
  const b = box();
  const oldTab = cand([task('t1', 'family', '入居申込書の受領', { st: 'done', updatedAt: T1 }), task('t2', 'gov', '介護保険証・負担割合証の写しの受領')]);
  oldTab.updatedAt = T1;
  const newTab = b.normalizeCand(cand([task('t1', 'family', '入居申込書の受領'), task('t2', 'gov', '介護保険証・負担割合証の写しの受領')]));
  /* 古いタブは番号を知らない＝番号の無い行を送ってくる */
  const M = b.normalizeCand(b.mergeCand(newTab, clone(oldTab)));
  t('統合の後も全部のタスクに番号がある', M.tasks.length === 2 && M.tasks.every(x => !!x.tplId), M.tasks);
  t('古いタブの新しい直し（完了）は残る', M.tasks.filter(x => x.id === 't1')[0].st === 'done', M.tasks);
  const M2 = b.normalizeCand(b.mergeCand(clone(oldTab), newTab));
  t('統合の向きを変えても同じ', JSON.stringify(M2.tasks.map(x => [x.id, x.tplId, x.st])) === JSON.stringify(M.tasks.map(x => [x.id, x.tplId, x.st])), [M.tasks, M2.tasks]);
}

console.log('\n— 6. 追加の窓と要記入の欄も番号で決まる —');
{
  const modal = cutF('openTplModal');
  t('「追加済み」は番号で見る（件名で突き合わせない）', /have\[k\] = true/.test(modal) && /have\[t\[5\]\]/.test(modal) && !/t\.cat \+ '\|' \+ t\.title/.test(modal), '');
  t('チェックの印は番号（並びの位置にしない）', /data-tpl="' \+ esc\(t\[5\]\)/.test(modal) && !/TEMPLATES\.indexOf/.test(modal), '');
  const add = SRC.slice(SRC.indexOf("$('tplAddBtn').addEventListener"), SRC.indexOf("$('tplAddBtn').addEventListener") + 1200);
  t('起票は番号で引き、番号を付けて残す', /tplById\(i\.getAttribute\('data-tpl'\)\)/.test(add) && /tplId: t\[5\]/.test(add), '');
  t('件名で照合する書き方が残っていない', !/t\.cat \+ '\|' \+ t\.title|tp\[0\] \+ '\|' \+ tp\[1\]/.test(SRC), '');
  t('飛ぶボタンの印は番号', /data-todo="' \+ esc\(tplId\)/.test(SRC), '');
  const b = box({ '訪問': '架空ケア' }); b.fill();
  const c = b.normalizeCand(cand([task('t1', 'kitchen', '食事形態・アレルギー・禁忌の連絡')], 'decided'));
  const need = b.todoNeedIds(c);
  t('要記入の欄は番号から決まる（食事形態の欄）', need['a-mealType'] === '食事形態・アレルギーの欄', need);
  t('飛び先は番号で引ける', b.todoTarget('apply').to === 'files' && b.todoTarget('hc-plan').to === 'task' && b.todoTarget('入居申込書の受領').to === 'task', '');
}

console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
