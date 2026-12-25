/* 入居者マスタの「💴 自費サービス」の入口（rm-lazy.js の RmSvc・resident-master-boot.js の svcRecheck_）の試験（2026-12-25 代表者の指示）
   実行: node check/unit/rm_svc_test.js
   守ること: 事務所・管理者の時だけ、数だけの口（res_svc_count）を聞いて入口を出す（2026-12-25 代表者の指示「事務所まで出す形で」）。現場・ログインなし・現場の端末では口も呼ばない。
     事務所・管理者でなくなった時は中身を捨てて入口を隠す。入口の文に額を出さない。窓の部品は端末に残す道・外部の AI への道・console を持たない。
   窓の中の動き（入力・保存・断り）は check/res_svc_e2e.mjs。★架空の数だけ。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const t = (n, ok, info) => { if (ok) { pass++; process.stdout.write('  ✓ ' + n + '\n'); } else { fail++; process.stdout.write('  ✗ ' + n + (info === undefined ? '' : ' → ' + JSON.stringify(info)) + '\n'); } };
const tick = () => new Promise((r) => setTimeout(r, 5));

function harness(o) {
  const rpcs = [], purged = [], els = {};
  for (const id of ['svcOpen', 'mSvc', 'rsvBody', 'insOpen', 'mIns', 'insBody', 'revTab']) {
    const s = new Set();
    els[id] = { id, hidden: true, textContent: '', innerHTML: '', classList: { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }, setAttribute() {}, removeAttribute() {} };
  }
  const ctx = {
    Promise, devGen: 0, setTimeout, clearTimeout, curView: 'std', who: Object.assign({ status: 'ok', role: 'admin' }, o.who || {}),
    getDeviceRole: () => o.dev || 'office', mcHasLogin_: () => o.login !== false, msAuthLoad_: () => Promise.resolve(), rmNote_() {}, setView() {},
    $: () => ({ querySelector: () => els.revTab }),
    document: { getElementById: (id) => els[id] || null, querySelector: () => null, addEventListener() {}, head: { appendChild() {} }, createElement: () => ({}) }
  };
  ctx.window = ctx;
  ctx.SUAuth = { STATUS: { OK: 'ok', ERROR: 'error', SIGNED_OUT: 'signed_out' }, check: () => Promise.resolve(ctx.who), client: () => ({ rpc: (n) => { rpcs.push(n); return Promise.resolve(o.none ? { error: { code: 'PGRST202' } } : { data: o.ans || { ok: true, ver: 1, n: 5 } }); } }) };
  vm.createContext(ctx);
  vm.runInContext(rd('rm-lazy.js'), ctx);
  /* 画面に戻った時の確かめ直し（svcRecheck_）だけを本物の文で動かす */
  const bs = rd('resident-master-boot.js'), a = bs.indexOf('function svcRecheck_()');
  ctx.rmGateOk_ = true;
  vm.runInContext(bs.slice(a, bs.indexOf('\n', a)), ctx);
  ctx.RmLazy.mount('svc', { open() {}, close: () => true, purge: () => purged.push(1) });
  return { ctx, els, rpcs, purged };
}
(async () => {
  let h;
  for (const role of ['admin', 'office']) {
    h = harness({ who: { role } }); h.ctx.RmSvc.gate(); await tick();
    t(role + ': 数だけの口を1回聞いて、入口を人数つきで出す', !h.els.svcOpen.hidden && h.els.svcOpen.textContent === '💴 自費サービス（5名）' && h.rpcs.join() === 'res_svc_count', [h.els.svcOpen.textContent, h.rpcs]);
    h.els.rsvBody.innerHTML = 'x'; h.els.mSvc.classList.add('on'); h.ctx.svcRecheck_(); await tick();
    t(role + ': 画面に戻った時の確かめ直しでは、入口も開いている窓も消さない', !h.els.svcOpen.hidden && h.purged.length === 0 && h.els.rsvBody.innerHTML === 'x' && h.els.mSvc.classList.contains('on'));
    h.ctx.who = { status: 'error' }; h.ctx.svcRecheck_(); await tick();
    t(role + ': 通信で確かめられなかっただけの時は、入口も中身もそのまま', !h.els.svcOpen.hidden && h.purged.length === 0);
    h.ctx.who = { status: 'ok', role: 'field' }; h.ctx.svcRecheck_(); await tick();
    t(role + ': ログインが現場に替わったら、窓を閉じて中身を捨て、入口を隠す', h.els.svcOpen.hidden && h.purged.length === 1 && h.els.rsvBody.innerHTML === '' && !h.els.mSvc.classList.contains('on'));
  }
  for (const [n, o] of [['現場のアカウント', { who: { role: 'field' } }], ['ログインしていない', { login: false }], ['現場の端末', { dev: 'field' }]]) {
    h = harness(o); h.ctx.RmSvc.gate(); await tick();
    t(n + '：入口を出さず、口も呼ばない', h.els.svcOpen.hidden && h.rpcs.length === 0, h.rpcs);
    h.ctx.svcRecheck_(); await tick();
    t(n + '：確かめ直しでも同じ', h.els.svcOpen.hidden && h.rpcs.length === 0, h.rpcs);
  }
  t('起動の時に入口を確かめ、ログインが替わった時・画面に戻った時に確かめ直す', /RmSvc\.gate\(\)/.test(rd('resident-master-boot.js')) && (rd('resident-master-boot.js').match(/svcRecheck_/g) || []).length === 3 && !/RmSvc/.test(rd('resident-master-revenue.js')));
  h = harness({ who: { role: 'office' } }); h.ctx.RmIns.gate(); await tick();
  t('証の期限の入口は今までどおり事務所でも聞く', h.rpcs.join() === 'res_ins_count', h.rpcs);
  h = harness({ none: true }); h.ctx.RmSvc.gate(); await tick();
  t('共通 DB に口が無い時は出さない', h.els.svcOpen.hidden);
  const L = h.ctx.RmLazy.svcLabel;
  t('入口の文: 0名は人数なし・形が違えば出さない', L({ ok: true, n: 0 }) === '💴 自費サービス' && [null, {}, { ok: false, n: 1 }, { ok: true, n: '1' }, { ok: true, n: -1 }, { ok: true, n: 1.5 }].every((d) => L(d) === null));
  const code = (rd('rm-svc.js') + rd('res-svc-calc.js')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
  t('窓の部品は端末に残さない・console・fetch・ほかの口を使わない', !/localStorage|sessionStorage|indexedDB|console\.|fetch\(|XMLHttpRequest|su-ai|history\./.test(code) && [...code.matchAll(/rpc\('([^']+)'/g)].map((m) => m[1]).sort().join() === 'res_svc_list,res_svc_put,res_svc_rates_put');
  t('公開の許可がある', /^!\/rm-svc\.js$/m.test(rd('.gitignore')) && /^!\/res-svc-calc\.js$/m.test(rd('.gitignore')));
  process.stdout.write('\n合格 ' + pass + ' / 不合格 ' + fail + '\n');
  process.exit(fail ? 1 : 0);
})();
