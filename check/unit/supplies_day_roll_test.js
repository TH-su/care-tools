/* 消耗品管理：開いたまま日が変わった時の入出庫の日付（2026-12-23）の試験。supplies.html の rollMoveDate_ を切り出し、架空の document で動かす。
 * 確かめること: 画面が入れた日付のままなら今日へ進む・人が選んだ日は動かない・カレンダーの上限は必ず今日・送る直前にも確かめる */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'supplies.html'), 'utf8');
let ok = 0, ng = 0;
function t(name, cond, extra) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }
const a = SRC.indexOf("var autoDay_ = '';"), b = SRC.indexOf('function submitMove() {');
t('切り出せる', a > 0 && b > a);
function world() {
  let day = '2026-12-31', n = 0;
  const mk = (v) => ({ value: v, attrs: {}, setAttribute(k, x) { this.attrs[k] = x; } });
  const els = { mvDate: mk('2026-12-31'), recentTo: mk('2026-12-31') };
  const ctx = { $: (id) => els[id], txt: (v) => v == null ? '' : String(v), ST: { busy: false, retryMove: null }, SPL: () => ({ today: () => day }), renderPreview: () => { n++; } };
  vm.createContext(ctx); vm.runInContext(SRC.slice(a, b), ctx);
  ctx.rollMoveDate_();
  return { els, ST: ctx.ST, roll: ctx.rollMoveDate_, set: (d) => { day = d; }, n: () => n };
}
{ const w = world(); t('開いた日は動かない・上限は今日', w.els.mvDate.value === '2026-12-31' && w.els.mvDate.attrs.max === '2026-12-31' && w.n() === 0);
  w.set('2027-01-01'); w.roll();
  t('年をまたぐと日付・上限・最近の記録の終了日が今日になる', w.els.mvDate.value === '2027-01-01' && w.els.mvDate.attrs.max === '2027-01-01' && w.els.recentTo.value === '2027-01-01' && w.n() === 1);
  w.set('2027-01-02'); w.roll(); t('次の日もまた進む', w.els.mvDate.value === '2027-01-02'); }
{ const w = world(); w.els.mvDate.value = '2026-12-20'; w.els.recentTo.value = '2026-12-25'; w.set('2027-01-01'); w.roll();
  t('人が選んだ日は動かさない（上限だけ今日へ）', w.els.mvDate.value === '2026-12-20' && w.els.recentTo.value === '2026-12-25' && w.els.mvDate.attrs.max === '2027-01-01' && w.n() === 0); }
{ const w = world(); w.ST.retryMove = { fp: 'x', id: 'mv_1' }; w.set('2027-01-01'); w.roll();
  t('★送れなかった記録の控えがある間は進めない（押し直しが2件目にならない）', w.els.mvDate.value === '2026-12-31' && w.els.mvDate.attrs.max === '2027-01-01');
  w.ST.retryMove = null; w.ST.busy = true; w.roll(); t('送っている間も進めない', w.els.mvDate.value === '2026-12-31');
  w.ST.busy = false; w.roll(); t('控えが片付いたら今日へ進む', w.els.mvDate.value === '2027-01-01'); }
t('送る直前に確かめる', /function submitMove\(\) \{\n  rollMoveDate_\(\);/.test(SRC));
t('画面に戻った時と1分ごとに確かめる', /setInterval\(function \(\) \{ if \(!document\.hidden\) rollMoveDate_\(\); \}, 60000\)/.test(SRC) && /if \(!document\.hidden\) rollMoveDate_\(\); \}\);/.test(SRC));
console.log('\n結果: ' + ok + ' OK / ' + ng + ' NG'); process.exit(ng ? 1 : 0);
