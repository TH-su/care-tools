/* 入居申込・調整（admission-flow.html）── 入居者マスタの記録の完成度で入居の時に埋める項目を標準タスクに出す試験（2026-12-18 本人指示）
   実行: node check/unit/admission_rc_task_test.js
   守ること:
     1. 記録の項目のタスク（番号 rc-）は、施設情報の recordComplete の admission で入居の時に埋める項目だけ出す（既定は決まった6項目）
     2. 担当の名前（施設情報の owners・既定）を追加の窓に出し、起票したタスクのメモに残す
     3. 計算の部品が読めない時は記録の項目のタスクを出さない（ほかの標準タスクは今のまま）
     4. 「まだ終わっていないこと」も同じ決まりで数える（入居の時に埋めない項目・入居済の案件には求めない）
     5. 計算の部品を読み、公開する（版は入居者マスタ・メニューとそろえる）
   ★氏名は全て架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = read('admission-flow.html');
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
const line = (re) => { const m = re.exec(SRC); if (!m) throw new Error('行が見つかりません: ' + re); return m[0]; };
function box(o) {
  o = o || {};
  const b = { window: {}, Date, String, Math, Array, Object, JSON, Number, RegExp };
  b.window.SUFacility = { nameOf: () => '', section: (n) => (n === 'recordComplete' ? (o.sec || null) : null) };
  vm.createContext(b);
  if (!o.noCalc) { vm.runInContext(read('rec-complete-calc.js'), b); }
  const a = SRC.indexOf('var TEMPLATES = ['), z = SRC.indexOf('function tplIdOf(');
  vm.runInContext([line(/var STAGES = \[[\s\S]*?\];/), line(/var FAC_TOKEN_RE = [^\n]*/), SRC.slice(a, z),
    ...['tplIdOf', 'asArr', 'asStr', 'stageIdx', 'facFill', 'rcAdmit_', 'tplOn_', 'stageTodo'].map(cutF)].join('\n'), b);
  return b;
}
const cand = (stage, tasks) => ({ id: 'c1', name: '架空 太郎', stage: stage, tasks: tasks || [] });
const rcIds = (arr) => arr.map((tp) => tp[5]).filter((k) => /^rc-/.test(k));

console.log('— 1. どの項目を出すか —');
{
  const b = box();
  t('既定: 決まった6項目を担当つきで出す', JSON.stringify(b.rcAdmit_()) === JSON.stringify({ 'rc-cert': '事務所', 'rc-doctor': '看護職', 'rc-meds': '看護職', 'rc-famorder': '事務所', 'rc-photoconsent': '事務所', 'rc-disclosure': '管理者' }), b.rcAdmit_());
  const b2 = box({ sec: { admission: ['famOrder', 'disclosure'], owners: { famOrder: 'nurse' }, extra: [{ field: 'bloodType', label: '血液型' }] } });
  t('施設情報の admission で絞り、owners で担当を変える（足した項目は出さない）', JSON.stringify(b2.rcAdmit_()) === JSON.stringify({ 'rc-famorder': '看護職', 'rc-disclosure': '管理者' }), b2.rcAdmit_());
  t('数える項目（items）から外した項目は出さない', JSON.stringify(box({ sec: { items: ['cert'] } }).rcAdmit_()) === JSON.stringify({ 'rc-cert': '事務所' }));
  const b3 = box({ noCalc: true });
  t('計算の部品が読めない時は記録の項目を出さない', JSON.stringify(b3.rcAdmit_()) === '{}');
  t('ほかの標準タスクは常に出す', b3.tplOn_(['family', 'x', 'get', true, 'applied', 'apply'], {}) === true && b3.tplOn_(['internal', 'x', 'do', true, 'contracted', 'rc-cert'], {}) === false);
}

console.log('— 2. まだ終わっていないこと —');
{
  const b = box({ sec: { admission: ['famOrder'] } });
  const td = b.stageTodo(cand('contracted'));
  t('契約の段階で入居の時の項目だけ求める', JSON.stringify(rcIds(td.missing)) === '["rc-famorder"]', rcIds(td.missing));
  t('契約より前の段階では求めない', rcIds(box().stageTodo(cand('decided')).missing).length === 0);
  const done = b.stageTodo(cand('contracted', [{ id: 't1', tplId: 'rc-famorder', cat: 'internal', title: '入居者マスタへ記録：家族の連絡の順番', st: 'todo' }]));
  t('起票済みで終わっていなければ「終わっていない」に出す', rcIds(done.missing).length === 0 && done.undone.length >= 1 && done.undone.some((x) => x.tplId === 'rc-famorder'));
  t('入居済の案件（過去の案件を含む）には記録の項目を求めない（入居の後は入居者マスタで見る）', rcIds(box().stageTodo(cand('movedin')).missing).length === 0 && box().stageTodo(cand('movedin')).missing.length > 0);
  t('部品が読めない時は記録の項目を求めない', rcIds(box({ noCalc: true }).stageTodo(cand('contracted')).missing).length === 0);
}

console.log('— 3. 追加の窓と起票 —');
{
  const modal = cutF('openTplModal');
  t('窓は tplOn_ で絞り、担当の名前を出す', /tplOn_\(t, adm\)/.test(modal) && /'・担当：' \+ esc\(adm\[t\[5\]\]\)/.test(modal));
  const add = SRC.slice(SRC.indexOf("$('tplAddBtn').addEventListener"), SRC.indexOf('/* ═══════════ 連絡の記録'));
  t('起票したタスクのメモに担当を残す（氏名は入れない）', /var note = adm\[t\[5\]\] \? '担当：' \+ adm\[t\[5\]\] \+ '（入居者マスタの記録の完成度）' : '';/.test(add) && /note: note,/.test(add));
}

console.log('— 4. 部品の読み込みと公開 —');
{
  const v = (f) => (/rec-complete-calc\.js\?v=([0-9.-]+)/.exec(read(f)) || [])[1];
  t('入居申込・調整が計算の部品を読む（施設情報の部品の後）', SRC.indexOf('src="su-facility.js') < SRC.indexOf('src="rec-complete-calc.js'));
  t('版は入居者マスタ・メニューとそろう', v('admission-flow.html') && v('admission-flow.html') === v('resident-master.html') && v('index.html') === v('resident-master.html'));
  t('計算の部品は公開する（.gitignore）', /^!\/rec-complete-calc\.js$/m.test(read('.gitignore')));
}

console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
