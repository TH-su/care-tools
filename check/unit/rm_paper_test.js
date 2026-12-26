/* 入居者マスタの「📁 書類の台帳」の入口（rm-lazy.js の RmPaper・resident-master-boot.js の svcRecheck_）と窓の部品の決まりの試験（2026-12-26 本人の依頼）
   実行: node check/unit/rm_paper_test.js
   守ること: 事務所・管理者の時だけ、数だけの口（res_paper_count）を聞いて入口を出す。現場・ログインなし・現場の端末では口も呼ばない。
     事務所・管理者でなくなった時は中身を捨てて入口を隠す。窓の部品は端末に残す道・外部への道・console を持たない。
   窓の中の動き（入力・保存・断り）は check/res_paper_e2e.mjs。★架空の数だけ。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const t = (n, ok, info) => { if (ok) { pass++; process.stdout.write('  ✓ ' + n + '\n'); } else { fail++; process.stdout.write('  ✗ ' + n + (info === undefined ? '' : ' → ' + JSON.stringify(info)) + '\n'); } };
const tick = () => new Promise((r) => setTimeout(r, 5));

function harness(o) {
  const rpcs = [], purged = [], opened = [], urls = [], els = {};
  for (const id of ['paperOpen', 'mPaper', 'ppBody', 'svcOpen', 'mSvc', 'rsvBody', 'revTab']) {
    const s = new Set();
    els[id] = { id, hidden: true, textContent: '', innerHTML: '', classList: { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) }, setAttribute() {}, removeAttribute() {} };
  }
  const ctx = {
    URLSearchParams, location: { search: o.search || '', pathname: '/resident-master.html', hash: '' }, history: { state: null, replaceState: (a, b, u) => urls.push(u) },
    Promise, devGen: 0, setTimeout, clearTimeout, curView: 'std', who: Object.assign({ status: 'ok', role: 'admin' }, o.who || {}),
    getDeviceRole: () => o.dev || 'office', mcHasLogin_: () => o.login !== false, msAuthLoad_: () => Promise.resolve(), rmNote_() {}, setView() {},
    $: () => ({ querySelector: () => els.revTab }),
    document: { getElementById: (id) => els[id] || null, querySelector: () => null, addEventListener() {}, head: { appendChild() {} }, createElement: () => ({}) }
  };
  ctx.window = ctx;
  ctx.SUAuth = { STATUS: { OK: 'ok', ERROR: 'error', SIGNED_OUT: 'signed_out' }, check: () => Promise.resolve(ctx.who), client: () => ({ rpc: (n) => { rpcs.push(n); return Promise.resolve(o.none ? { error: { code: 'PGRST202' } } : { data: o.ans || { ok: true, ver: 1, due: 2, teikyo: 7, n: 5 } }); } }) };
  vm.createContext(ctx);
  vm.runInContext(rd('rm-lazy.js'), ctx);
  /* 画面に戻った時の確かめ直し（svcRecheck_）だけを本物の文で動かす */
  const bs = rd('resident-master-boot.js'), a = bs.indexOf('function svcRecheck_()');
  ctx.rmGateOk_ = true;
  vm.runInContext(bs.slice(a, bs.indexOf('\n', a)), ctx);
  ctx.RmLazy.mount('paper', { open() { opened.push(1); }, close: () => true, purge: () => purged.push(1) });
  return { ctx, els, rpcs, purged, opened, urls };
}
const only = (a) => a.filter((x) => x === 'res_paper_count').length;
(async () => {
  let h;
  for (const role of ['admin', 'office']) {
    h = harness({ who: { role } }); h.ctx.RmPaper.gate(); await tick();
    t(role + ': 数だけの口を1回聞いて、入口を数つきで出す・窓は勝手に開かない', !h.els.paperOpen.hidden && h.els.paperOpen.textContent === '📁 書類の台帳（今週動く書類2・提供票まだ7）' && only(h.rpcs) === 1 && !h.opened.length, [h.els.paperOpen.textContent, h.rpcs]);
    h.els.ppBody.innerHTML = 'x'; h.els.mPaper.classList.add('on'); h.ctx.svcRecheck_(); await tick();
    t(role + ': 画面に戻った時の確かめ直しでは、入口も開いている窓も消さない', !h.els.paperOpen.hidden && !h.purged.length && h.els.ppBody.innerHTML === 'x');
    h.ctx.who = { status: 'ok', role: 'field' }; h.ctx.svcRecheck_(); await tick();
    t(role + ': ログインが現場に替わったら、窓を閉じて中身を捨て、入口を隠す', h.els.paperOpen.hidden && h.purged.length === 1 && h.els.ppBody.innerHTML === '' && !h.els.mPaper.classList.contains('on'));
  }
  for (const [n, o] of [['現場のアカウント', { who: { role: 'field' } }], ['ログインしていない', { login: false }], ['現場の端末', { dev: 'field' }]]) {
    h = harness(Object.assign({ search: '?open=paper' }, o)); h.ctx.RmPaper.gate(); await tick(); h.ctx.svcRecheck_(); await tick();
    t(n + '：入口を出さず、口も呼ばず、住所で指しても開かない', h.els.paperOpen.hidden && !h.rpcs.length && !h.opened.length, h.rpcs);
  }
  h = harness({ none: true }); h.ctx.RmPaper.gate(); await tick();
  t('共通 DB に口が無い時は出さない', h.els.paperOpen.hidden);
  h = harness({ search: '?id=5&open=paper' }); h.ctx.RmPaper.gate(); await tick(); h.ctx.RmPaper.refresh(); await tick();
  t('メニューから窓を指して来た時は、入口が出た時に1回だけ開き、印は住所から外す（ほかの印は残す）', h.opened.length === 1 && h.urls.join() === '/resident-master.html?id=5', [h.opened, h.urls]);
  const bt = rd('resident-master-boot.js');
  t('起動の時に入口を確かめ、端末の用途が変わった時は捨てる', /RmPaper\.gate\(\)/.test(bt) && /RmPaper\.purge\(\)/.test(bt));
  const code = (rd('rm-paper.js') + rd('res-paper-calc.js')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
  t('窓の部品は端末に残さない・console・fetch・外部への道を使わない', !/localStorage|sessionStorage|indexedDB|console\.|fetch\(|XMLHttpRequest|su-ai|history\./.test(code));
  t('書く口は res_paper_put だけ・ほかは読む口だけ', [...code.matchAll(/(?:rpc|side)\('([^']+)'/g)].map((m) => m[1]).sort().join() === 'carelog_training_due_index,res_ins_list,res_paper_list,res_paper_put');
  t('印刷しない', /@media print\{#mPaper,#paperOpen\{display:none !important\}\}/.test(rd('resident-master.css')));
  process.stdout.write('\n合格 ' + pass + ' / 不合格 ' + fail + '\n');
  process.exit(fail ? 1 : 0);
})();
