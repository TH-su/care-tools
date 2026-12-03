/* 名簿が届く前の病名・定期薬の取得（fullEnsure）の試験（2026-12-03 全体の見直し）
   実行: node check/unit/full_ensure_wait_roster_test.js
   守ること: 名簿をまだ一度も受け取っていない（rosterFetchedAt_ が空で控えも無い）間は「在籍者が居ません」と出さない。
     名簿を受け取った後に在籍者が0人なら、今までどおり「在籍者が居ません」。
     家族一覧・病歴・薬効辞書・写真つき一覧のまま開いた時は、名簿が届いた所（refreshRoster）で1回呼び直す。
   画面のコードは書き換えず、fullEnsure を切り出して動かす。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', '..', 'resident-master.js'), 'utf8');
const i = src.indexOf('var fullMap=null, fullLoading=false');
const j = src.indexOf('\nfunction ', src.indexOf('function fullEnsure(force){') + 10);
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
function run(fetchedAt) {
  const box = { roster: [], rosterFetchedAt_: fetchedAt, paints: 0,
    getDeviceRole: () => 'office', rmOn_: () => true, shBase: () => [], paintShBars() { box.paints++; },
    apiGet: () => Promise.reject(new Error('呼ばれないはず')) };
  vm.createContext(box);
  vm.runInContext('var roster=[]; var rosterFetchedAt_=' + JSON.stringify(fetchedAt) + ';' + src.slice(i, j) + '\nfullEnsure();', box);
  return { err: vm.runInContext('fullErr', box), loading: vm.runInContext('fullLoading', box), paints: box.paints };
}
console.log('名簿が届く前の病名・定期薬の取得');
const a = run('');
t('1 名簿をまだ受け取っていない間は「在籍者が居ません」と出さない（取りにも行かない）', a.err === '' && a.loading === false && a.paints === 1, a);
const b = run('2026-12-03T00:00:00.000Z');
t('2 名簿を受け取った後に在籍者が0人なら「在籍者が居ません」', b.err === '在籍者が居ません', b);
console.log('\n名簿が届いた所での呼び直し（refreshRoster）');
const ln = src.split('\n').find(l => /^\s*if\(\(curView==='fam'.*fullEnsure\(false\);\s*$/.test(l));
t('3 名簿の受け取りに呼び直しの1行がある', !!ln);
function call(view, st) {
  const box = Object.assign({ curView: view, fullMap: null, fullLoading: false, fullErr: '', n: 0, shBase: () => [{ id: 1 }] }, st || {});
  box.fullEnsure = () => { box.n++; };
  vm.createContext(box); vm.runInContext(ln || '', box); return box.n;
}
t('4 家族一覧のまま名簿が届くと1回呼び直す', call('fam') === 1);
t('5 薬効辞書・病歴・写真つき一覧でも呼び直す', call('md') === 1 && call('hist') === 1 && call('pho') === 1);
t('6 ほかの表・取得済み・取得中・知らせがある・在籍者0人の時は呼ばない',
  call('list') === 0 && call('fam', { fullMap: {} }) === 0 && call('fam', { fullLoading: true }) === 0 &&
  call('fam', { fullErr: 'x' }) === 0 && call('fam', { shBase: () => [] }) === 0);
console.log('\n名簿待ちの時の帯の文（shLoadNote）');
{
  const a0 = src.indexOf('function fullWaitRoster_(');
  const a1 = src.indexOf('\n}', src.indexOf('function shLoadNote(){')) + 2;
  t('7 名簿待ちの判定と帯の文を切り出せる', a0 > 0 && a1 > a0);
  const note = (fetchedAt, rosterN) => {
    const box = {};
    vm.createContext(box);
    vm.runInContext('var roster=' + JSON.stringify(Array.from({ length: rosterN }, (_, k) => ({ id: k }))) + '; var rosterFetchedAt_=' + JSON.stringify(fetchedAt) +
      '; var fullLoading=false, fullErr="", fullMap=null, fullBad=null, fullDone=0, fullTotal=0, bkErr="", bkRows=[], bkLoading=false, mdErr="", mdDict={}, mdLoading=false;' +
      src.slice(a0, a1) + '\nvar out=shLoadNote();', box);
    return vm.runInContext('out', box);
  };
  t('8 名簿をまだ受け取っていない時は、名簿待ちだと出す', /名簿をまだ受け取っていません/.test(note('', 0)), note('', 0));
  t('9 名簿を受け取った後・控えがある時は今までどおり「未取得」', note('2026-12-03T00:00:00.000Z', 0) === '未取得' && note('', 2) === '未取得');
}
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
