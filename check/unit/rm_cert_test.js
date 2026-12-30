/* 入居者マスタの「認定の申請」の入口（rm-lazy.js の RmCert・resident-master-boot.js の svcRecheck_）と窓の部品の決まりの試験（本人指示 2026-12-30）
   実行: node check/unit/rm_cert_test.js
   守ること: 事務所・管理者の時だけ、数だけの口（res_cert_app_count）を聞いて入口を出す。現場・ログインなし・現場の端末では口も呼ばない。
     事務所・管理者でなくなった時は中身を捨てて入口を隠す。窓の部品は端末に残す道・外部への道・console を持たない。
   窓の中の動き（入力・保存・断り）は check/res_cert_e2e.mjs。★架空の数だけ。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const t = (n, ok, info) => { if (ok) { pass++; process.stdout.write('  ✓ ' + n + '\n'); } else { fail++; process.stdout.write('  ✗ ' + n + (info === undefined ? '' : ' → ' + JSON.stringify(info)) + '\n'); } };
const tick = () => new Promise((r) => setTimeout(r, 5));

function harness(o) {
  const rpcs = [], purged = [], opened = [], urls = [], els = {};
  for (const id of ['certOpen', 'mCert', 'caBody', 'paperOpen', 'mPaper', 'ppBody', 'svcOpen', 'mSvc', 'rsvBody', 'revTab']) {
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
  ctx.SUAuth = { STATUS: { OK: 'ok', ERROR: 'error', SIGNED_OUT: 'signed_out' }, check: () => Promise.resolve(ctx.who), client: () => ({ rpc: (n) => { rpcs.push(n); return Promise.resolve(o.none ? { error: { code: 'PGRST202' } } : { data: o.ans || { ok: true, ver: 1, todo: 2, late: 1, due: 0, teikyo: 0, n: 5 } }); } }) };
  vm.createContext(ctx);
  vm.runInContext(rd('rm-lazy.js'), ctx);
  /* 画面に戻った時の確かめ直し（svcRecheck_）だけを本物の文で動かす */
  const bs = rd('resident-master-boot.js'), a = bs.indexOf('function svcRecheck_()');
  ctx.rmGateOk_ = true;
  vm.runInContext(bs.slice(a, bs.indexOf('\n', a)), ctx);
  ctx.RmLazy.mount('cert', { open() { opened.push(1); }, close: () => true, purge: () => purged.push(1) });
  return { ctx, els, rpcs, purged, opened, urls };
}
const only = (a) => a.filter((x) => x === 'res_cert_app_count').length;
(async () => {
  let h;
  for (const role of ['admin', 'office']) {
    h = harness({ who: { role } }); h.ctx.RmCert.gate(); await tick();
    t(role + ': 数だけの口を1回聞いて、入口を数つきで出す・窓は勝手に開かない', !h.els.certOpen.hidden && h.els.certOpen.textContent === '認定の申請（まだ2・30日結果なし1）' && only(h.rpcs) === 1 && !h.opened.length, [h.els.certOpen.textContent, h.rpcs]);
    h.els.caBody.innerHTML = 'x'; h.els.mCert.classList.add('on'); h.ctx.svcRecheck_(); await tick();
    t(role + ': 画面に戻った時の確かめ直しでは、入口も開いている窓も消さない', !h.els.certOpen.hidden && !h.purged.length && h.els.caBody.innerHTML === 'x');
    h.ctx.who = { status: 'ok', role: 'field' }; h.ctx.svcRecheck_(); await tick();
    t(role + ': ログインが現場に替わったら、窓を閉じて中身を捨て、入口を隠す', h.els.certOpen.hidden && h.purged.length === 1 && h.els.caBody.innerHTML === '' && !h.els.mCert.classList.contains('on'));
  }
  for (const [n, o] of [['現場のアカウント', { who: { role: 'field' } }], ['ログインしていない', { login: false }], ['現場の端末', { dev: 'field' }]]) {
    h = harness(Object.assign({ search: '?open=cert' }, o)); h.ctx.RmCert.gate(); await tick(); h.ctx.svcRecheck_(); await tick();
    t(n + '：入口を出さず、口も呼ばず、住所で指しても開かない', h.els.certOpen.hidden && !h.rpcs.length && !h.opened.length, h.rpcs);
  }
  h = harness({ none: true }); h.ctx.RmCert.gate(); await tick();
  t('共通 DB に口が無い時は出さない', h.els.certOpen.hidden);
  h = harness({ search: '?id=5&open=cert' }); h.ctx.RmCert.gate(); await tick(); h.ctx.RmCert.refresh(); await tick();
  t('メニューから窓を指して来た時は、入口が出た時に1回だけ開き、印は住所から外す（ほかの印は残す）', h.opened.length === 1 && h.urls.join() === '/resident-master.html?id=5', [h.opened, h.urls]);
  const bt = rd('resident-master-boot.js');
  t('起動の時に入口を確かめ、端末の用途が変わった時は捨てる', /RmCert\.gate\(\)/.test(bt) && /RmCert\.purge\(\)/.test(bt));
  const code = (rd('rm-cert.js') + rd('res-cert-calc.js')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/.*$/gm, '$1');
  t('窓の部品は端末に残さない・console・fetch・外部への道を使わない', !/localStorage|sessionStorage|indexedDB|console\.|fetch\(|XMLHttpRequest|su-ai|history\./.test(code));
  t('書く口は res_cert_app_put だけ・ほかは読む口だけ', [...code.matchAll(/rpc\('([^']+)'/g)].map((m) => m[1]).sort().join() === 'res_cert_app_list,res_cert_app_put');
  t('送るのは番号・種類・日付・決まった語だけ（氏名・居室を送る項目が無い）', !/name|room|氏名/.test((/function toSend[\s\S]*?\n  \}/.exec(rd('res-cert-calc.js')) || [''])[0]) && /var F = \['by', 'applied', 'survey', 'doctor', 'result', 'lv', 'start', 'end'\]/.test(rd('res-cert-calc.js')));
  t('履歴へ入れる時は自動で保存しない（編集画面に入れるだけ）', !/saveResident|savePartial|apiPost/.test(code) && /openEdit\(cur\)/.test(code) && /renderCareHistRows\(\)/.test(code));
  t('印刷しない', /@media print\{#mCert,#certOpen\{display:none !important\}\}/.test(rd('resident-master.css')));
  process.stdout.write('\n合格 ' + pass + ' / 不合格 ' + fail + '\n');
  process.exit(fail ? 1 : 0);
})();
