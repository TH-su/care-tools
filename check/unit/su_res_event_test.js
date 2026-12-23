/* 帯の部品（su-res-event.js）の decide ＝「読み直す→今の値→画面の保存の口→記録」の順番の試験（2026-12-23 本人指示）。番号は架空。画面の中の動きは check/res_event_e2e.mjs
 *   node check/unit/su_res_event_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..', '..');
const K = require(path.join(ROOT, 'res-event-calc.js'));
let ok = 0, ng = 0;
const t = (n, c, i) => { if (c) ok++; else { ng++; console.log('  ✗ ' + n + (i === undefined ? '' : ' → ' + JSON.stringify(i).slice(0, 300))); } };
const store = {};
const ctx = { ResEventCalc: K, localStorage: { getItem: (k) => (k in store ? store[k] : null), key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } }, document: { scripts: [] }, setTimeout, clearTimeout, Promise };
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(ROOT, 'su-res-event.js'), 'utf8'), ctx);
const E = ctx.SUResEvent;
const T = '2026-12-23';
function world(o) {
  o = Object.assign({ marks: {}, value: false, want: true }, o);
  const w = { log: [], value: o.value, marks: o.marks, alive: true };
  const row = () => ({ id: 7, rid: '1001', kind: 'in', day: o.day || T, back: null, targets: ['care_schedule', 'meal'], sup: !!o.sup, who: '職員甲', at: '', marks: w.marks });
  w.go = (what, target) => E.decide({
    alive: () => w.alive,
    reload: () => { w.log.push('list'); if (o.listFail) return Promise.reject(new Error('x')); if (o.dieAfterList) w.alive = false; return Promise.resolve(K.normList({ ok: true, ver: 1, today: T, rows: o.gone ? [] : [row()] })); },
    rpc: (n, a) => { w.log.push('mark:' + a.p_target + ':' + a.p_state); if (o.markFail) { o.markFail = false; return Promise.reject(new Error('x')); } return Promise.resolve(o.markAns || { ok: true }); },
    adapters: { care_schedule: { fresh: o.fresh === undefined ? undefined : () => { w.log.push('fresh'); return Promise.resolve(o.fresh); }, state: () => { w.log.push('state'); return { now: '', same: w.value === o.want, block: o.block }; }, apply: () => { w.log.push('apply'); if (o.applyThrow) return Promise.reject(new Error('x')); if (o.applyFail) return Promise.resolve({ ok: false, msg: '保存できません' }); w.value = o.want; if (o.dieInApply) w.alive = false; return Promise.resolve({ ok: true }); } } }
  }, 7, target || 'care_schedule', what || 'done');
  return w;
}
(async () => {
  let w = world(), r = await w.go();
  t('1 確定は 読み直す→今の値→保存→記録 の順', r.ok && w.log.join() === 'list,state,apply,mark:care_schedule:done', w.log);
  w = world(); r = await w.go('skip');
  t('2 見送りは値を見ない・変えない', r.ok && w.log.join() === 'list,mark:care_schedule:skip' && w.value === false, w.log);
  w = world({ value: true }); await w.go();
  t('3 もう候補のとおりなら記録だけ（二重に変えない）', w.log.join() === 'list,state,mark:care_schedule:done', w.log);
  w = world(); r = await w.go('done', 'meal');
  t('4 今の値を持たない届け先は記録だけ', r.ok && w.log.join() === 'list,mark:meal:done');
  for (const [n, o] of [['取り消された', { gone: true }], ['ほかの方が確定済み', { marks: { care_schedule: { s: 'done', who: '職員乙', at: '' } } }], ['後の出来事で不要', { sup: true }], ['まだその日でない', { day: '2026-12-25' }], ['今は確定できない', { block: '試算中' }], ['一覧を読めない', { listFail: true }]]) {
    w = world(o); r = await w.go();
    t('5 ' + n + ' 時は、変えない・記録しない・理由を出す', !r.ok && !!r.msg && !w.log.some((x) => /apply|mark/.test(x)), [w.log, r]);
  }
  for (const o of [{ applyFail: true }, { applyThrow: true }]) { w = world(o); r = await w.go(); t('6 画面の保存に失敗したら記録しない', !r.ok && !!r.msg && !w.log.some((x) => /mark/.test(x)), w.log); }
  w = world({ markFail: true }); r = await w.go();
  t('7a 保存できて記録だけ失敗した時は、そう出す', !r.ok && /画面の変更は済みましたが/.test(r.msg) && w.value === true, r);
  w.log.length = 0; r = await w.go();
  t('7b もう一度押すと記録だけ残る', r.ok && w.log.join() === 'list,state,mark:care_schedule:done', w.log);
  w = world({ markAns: { ok: false, error: 'decided', who: '職員乙', state: 'skip' } }); r = await w.go();
  t('7c 記録を断られた時も、画面の変更が済んだことを出す', !r.ok && /済みましたが/.test(r.msg) && /職員乙/.test(r.msg), r);
  w = world({ fresh: false }); r = await w.go();
  t('7d 今の値を取り直せない時は、変えない・記録しない', !r.ok && /何も変えていません/.test(r.msg) && w.log.join() === 'list,fresh', w.log);
  w = world({ fresh: true }); r = await w.go(); t('7e 取り直してから今の値を見る', r.ok && w.log.join() === 'list,fresh,state,apply,mark:care_schedule:done', w.log);
  w = world({ dieAfterList: true }); r = await w.go();
  t('8a 用途が変わったら、変えない', !r.ok && w.log.join() === 'list');
  w = world({ dieInApply: true }); r = await w.go();
  t('8b 変えた後に用途が変わっても、記録まで済ませる', w.log.includes('mark:care_schedule:done'));
  store['sb-abc-auth-token'] = '{}'; store.su_device_role = 'field';
  t('9 現場の端末では確かめもしない', (await E.check(() => { throw new Error('読んではいけない'); })).st === 'no');
  console.log('出来事の帯の確定の順番: 合格 ' + ok + ' / 不合格 ' + ng);
  process.exit(ng ? 1 : 0);
})();
