/* メニューの「入居者マスタ」のタイルの、書類の台帳の札（su-paper-badge.js・2026-12-26 本人の依頼）の試験（証の期限の札の試験と同じ型）
   実行: node check/unit/su_paper_badge_test.js
   守ること: 事務所の端末で、事務所・管理者としてログインしていると確かめられた時だけ、数だけの口（res_paper_count）を聞く。氏名・番号は扱わない。端末に残さない。
     「今日やること」の帯には、ほかの札と別の1行として出し、押すと台帳の窓を開く。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 400) : '')); } }
const tick = (n) => new Promise((r) => { let i = n || 6; const go = () => (--i <= 0 ? r() : setImmediate(go)); setImmediate(go); });

const SRC = read('su-paper-badge.js');
const TB = read('su-tile-badge.js');   /* 札の共通の作り */
const CALC = read('res-paper-calc.js'), ICALC = read('res-ins-calc.js');

function fakeRoot() {
  const mk = (href) => { const a = { href, kids: [], getAttribute: (k) => (k === 'href' ? href : null), appendChild(c) { c.parentNode = a; a.kids.push(c); } }; return a; };
  const tiles = [mk('resident-master.html'), mk('hospital-visit.html')];
  tiles.forEach((a) => { a.removeChild = (c) => { a.kids = a.kids.filter((k) => k !== c); }; });
  return {
    tiles,
    querySelectorAll(sel) {
      if (sel === 'a.tile') return tiles;
      if (sel === 'a.tile .paperdue') { const out = []; tiles.forEach((a) => a.kids.forEach((k) => { if (k.className === 'paperdue') { k.parentNode = { removeChild: (c) => a.removeChild(c) }; out.push(k); } })); return out; }
      return [];
    }
  };
}
function harness(o) {
  o = o || {};
  const calls = [], store = Object.assign({}, o.store || {});
  const ctx = {
    setTimeout: () => 0,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { calls.push({ set: k }); store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    document: { readyState: 'complete', createElement: () => ({ className: '', textContent: '' }), addEventListener() {} },
    addEventListener() {},
    Date, Promise
  };
  ctx.window = ctx;
  ctx.SUMenu = { hasLogin: () => o.login !== false, loadAuth: () => Promise.resolve() };
  ctx.SUAuth = {
    STATUS: { OK: 'ok' },
    check: () => Promise.resolve({ status: o.status || 'ok', role: o.role || 'office' }),
    client: () => ({ rpc: (name, args) => { calls.push({ rpc: name, args }); return Promise.resolve(o.res || { data: { ok: true, due: 3, teikyo: 12 } }); } })
  };
  vm.createContext(ctx);
  if (o.calc !== false) vm.runInContext(ICALC, ctx); if (o.calc !== false) vm.runInContext(CALC, ctx);
  if (o.tb !== false) vm.runInContext(TB, ctx);
  vm.runInContext(SRC, ctx);
  const root = fakeRoot();
  return { ctx, calls, root, badge: () => root.tiles[0].kids.filter((k) => k.className === 'paperdue').map((k) => k.textContent), other: () => root.tiles[1].kids.length };
}

const h0 = harness();
(async () => {
  say('■ 動き');
  {
    const h = harness(); let n = 0;
    h.ctx.SUPaperBadge.start(h.root, () => { n++; }); await tick();
    t('事務所としてログイン: 数だけの口を引数なしで呼び、入居者マスタのタイルにだけ札を付け、帯の組み直しを1回呼ぶ',
      h.calls.some((c) => c.rpc === 'res_paper_count' && c.args === undefined) && h.badge().join() === '今週動く書類3・提供票まだ12' && h.other() === 0 && n === 1, [h.calls, h.badge(), n]);
    h.ctx.SUPaperBadge.apply(h.root); h.ctx.SUPaperBadge.apply(h.root);
    t('組み立て直した後に付け直しても札は1つ（通信しない・端末に書かない）', h.badge().length === 1 && h.calls.filter((c) => c.rpc).length === 1 && !h.calls.some((c) => c.set) && n === 1);
  }
  for (const [name, o, ask] of [['断られた時', { res: { data: { ok: false } } }, true], ['口がまだ無い時', { res: { error: { code: 'PGRST202' } } }, true], ['0件の時', { res: { data: { ok: true, due: 0, teikyo: 0 } } }, true],
    ['計算の部品が無い時', { calc: false }, true], ['現場のアカウント', { role: 'field' }, false], ['現場の端末', { store: { su_device_role: 'field' } }, false], ['ログインしていない端末', { login: false }, false]]) {
    const h = harness(o); h.ctx.SUPaperBadge.start(h.root); await tick();
    t(name + 'は札を出さない' + (ask ? '' : '・聞かない'), h.badge().length === 0 && h.calls.some((c) => c.rpc) === ask, h.calls);
  }
  t('共通の作りが読めない時は札の部品を作らない（例外を外に出さない）', !harness({ tb: false }).ctx.SUPaperBadge);

  say('■ 置き方');
  const IX = read('index.html'), RL = read('rm-lazy.js');
  const v = (/src="su-paper-badge\.js\?v=([^"]+)"/.exec(IX) || [])[1], vc = (/src="res-paper-calc\.js\?v=([^"]+)"/.exec(IX) || [])[1];
  t('メニューが部品を読み、先読みの版もそろえる（証の計算 → 台帳の計算 → 札）', !!v && !!vc && IX.includes('href="su-paper-badge.js?v=' + v + '"') && IX.includes('href="res-paper-calc.js?v=' + vc + '"')
    && IX.indexOf('src="res-ins-calc.js') < IX.indexOf('src="res-paper-calc.js') && IX.indexOf('src="res-paper-calc.js') < IX.indexOf('src="su-paper-badge.js') && IX.indexOf('src="su-tile-badge.js') < IX.indexOf('src="su-paper-badge.js'));
  t('計算の部品の版は入居者マスタの窓と同じ', RL.includes("'res-paper-calc.js?v=" + vc + "'"));
  t('入口の文と札の文は同じ数え方', (() => { const c = { window: {}, document: { addEventListener() {}, getElementById() { return null; } }, location: { search: '' }, URLSearchParams }; c.window = c; vm.createContext(c); vm.runInContext(RL, c); const L = c.RmLazy.paperLabel, B = h0.ctx.ResPaperCalc.badgeText;
    return [{ ok: true, due: 3, teikyo: 12 }, { ok: true, due: 0, teikyo: 1 }, { ok: true, due: 1, teikyo: 0 }].every((d) => L(d) === '📁 書類の台帳（' + B(d) + '）') && L({ ok: true, due: 0, teikyo: 0 }) === '📁 書類の台帳' && [null, {}, { ok: true, due: 1.5, teikyo: 0 }, { ok: true, due: '1', teikyo: 0 }].every((d) => L(d) === null); })());
  t('組み立て直した時の付け直しと、届いた時の帯の組み直しをつなぐ', /SUPaperBadge\.start\(main, drawToday\)/.test(IX) && /function foApply\(\) \{[\s\S]{0,1400}SUPaperBadge\.apply\(main\)/.test(IX));
  t('帯では別の1行にして、台帳の窓を指す', /querySelector\('\.paperdue'\);\s*if \(pp\) items\.push\(\{ k: 'rm_paper_due', nm: '書類の台帳', txt: pp\.textContent, legal: '', go: 'resident-master\.html\?open=paper' \}\)/.test(IX) && /urlOpen: 'paper'/.test(RL));
  t('札の見た目（明るい・暗い・大きい字）と公開の許可', /\.tile \.paperdue \{ font-size: 0\.6875rem; color: var\(--due-tx\)/.test(IX) && /\.tile \.paperdue \{ color: var\(--tc-danger\); \}/.test(IX) && /\.tile \.paperdue \{ font-size: 0\.9375rem; \}/.test(IX)
    && ['su-paper-badge.js', 'res-paper-calc.js', 'rm-paper.js'].every((f) => read('.gitignore').split('\n').includes('!/' + f)));
  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
