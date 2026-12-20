/* メニューの「入居者マスタ」のタイルの、証の期限の札（su-ins-badge.js・本人依頼 2026-12-20）の試験（薬の見守りの札の試験と同じ型）
   実行: node check/unit/su_ins_badge_test.js
   守ること: 事務所・管理者としてログインしている事務所の端末でだけ共通 DB（統合 0236 の res_ins_count）を聞き、数だけを受け取る。
     氏名・番号は答えにも札にも無い。端末に残さない。
     .due を付けない（札の付け直し・今日やることの帯に拾われない）。読めない・断られた・形が違う・0件は出さない。
   ★データはすべて架空。出力に console を使わない。 */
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

const SRC = read('su-ins-badge.js');
const TB = read('su-tile-badge.js');   /* 札の共通の作り */
const CALC = read('res-ins-calc.js');

function fakeRoot() {
  const mk = (href) => { const a = { href, kids: [], getAttribute: (k) => (k === 'href' ? href : null), appendChild(c) { c.parentNode = a; a.kids.push(c); } }; return a; };
  const tiles = [mk('resident-master.html'), mk('hospital-visit.html')];
  tiles.forEach((a) => { a.removeChild = (c) => { a.kids = a.kids.filter((k) => k !== c); }; });
  return {
    tiles,
    querySelectorAll(sel) {
      if (sel === 'a.tile') return tiles;
      if (sel === 'a.tile .insdue') { const out = []; tiles.forEach((a) => a.kids.forEach((k) => { if (k.className === 'insdue') { k.parentNode = { removeChild: (c) => a.removeChild(c) }; out.push(k); } })); return out; }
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
    client: () => ({ rpc: (name, args) => { calls.push({ rpc: name, args }); return Promise.resolve(o.res || { data: { ok: true, over: 2, d30: 1, d60: 3 } }); } })
  };
  vm.createContext(ctx);
  if (o.calc !== false) vm.runInContext(CALC, ctx);
  if (o.tb !== false) vm.runInContext(TB, ctx);
  vm.runInContext(SRC, ctx);
  const root = fakeRoot();
  return { ctx, calls, root, badge: () => root.tiles[0].kids.filter((k) => k.className === 'insdue').map((k) => k.textContent), other: () => root.tiles[1].kids.length };
}

(async () => {
  say('■ 札の文（res-ins-calc.js の badgeText）');
  const T = harness().ctx.SUInsBadge.text;
  t('数を「証 切れn・30日n・60日n」と書く（0の区分は省く）', T({ ok: true, over: 2, d30: 1, d60: 3 }) === '証 切れ2・30日1・60日3' && T({ ok: true, over: 0, d30: 0, d60: 4 }) === '証 60日4');
  t('全部0・断られた・形の違う答えは出さない', [{ ok: true, over: 0, d30: 0, d60: 0 }, { ok: false, error: 'denied' }, null, { ok: true, over: '1', d30: 0, d60: 0 }, { ok: true, over: 1 }].every((d) => T(d) === ''));
  t('計算の部品が無い時は出さない', harness({ calc: false }).ctx.SUInsBadge.text({ ok: true, over: 2, d30: 1, d60: 3 }) === '');

  say('■ 動き');
  {
    const h = harness();
    h.ctx.SUInsBadge.start(h.root); await tick();
    t('事務所としてログイン: 数だけの口を引数なしで呼び、入居者マスタのタイルにだけ札を付ける',
      h.calls.some((c) => c.rpc === 'res_ins_count' && c.args === undefined) && h.badge().join() === '証 切れ2・30日1・60日3' && h.other() === 0, h.calls);
    h.ctx.SUInsBadge.apply(h.root); h.ctx.SUInsBadge.apply(h.root);
    t('組み立て直した後に付け直しても札は1つ（通信しない）', h.badge().length === 1 && h.calls.filter((c) => c.rpc).length === 1);
    t('端末に何も書かない', !h.calls.some((c) => c.set));
  }
  {
    const h = harness({ role: 'admin' });
    h.ctx.SUInsBadge.start(h.root); await tick();
    t('管理者にも出す', h.badge().length === 1);
  }
  {
    const h = harness({ res: { data: { ok: false, error: 'denied' } } });
    h.ctx.SUInsBadge.start(h.root); await tick();
    t('断られた時（denied）は出さない', h.badge().length === 0 && h.calls.some((c) => c.rpc === 'res_ins_count'));
  }
  {
    const h = harness({ res: { error: { code: 'PGRST202' } } });
    h.ctx.SUInsBadge.start(h.root); await tick();
    t('口がまだ無い（0236 の前）時は出さない', h.badge().length === 0);
  }
  {
    const h = harness({ res: { data: { ok: true, over: 0, d30: 0, d60: 0 } } });
    h.ctx.SUInsBadge.start(h.root); await tick();
    t('全部0件は出さない', h.badge().length === 0);
  }
  for (const [name, o] of [['現場のアカウント', { role: 'field' }], ['現場の端末', { store: { su_device_role: 'field' } }], ['ログインしていない端末', { login: false }]]) {
    const h = harness(o);
    h.ctx.SUInsBadge.start(h.root); await tick();
    t(name + 'では聞かない・出さない', h.badge().length === 0 && !h.calls.some((c) => c.rpc));
  }

  say('■ 置き方');
  const code = (SRC + '\n' + TB).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  t('端末に保存しない・console・innerHTML を使わない', !/localStorage\.setItem|sessionStorage|indexedDB/.test(code) && !/console\./.test(code) && !/innerHTML/.test(code));
  t('札は .due を付けない', /cls: 'insdue',/.test(SRC) && !/due: true/.test(SRC) && /s\.className = o\.due \? 'due ' \+ o\.cls : o\.cls;/.test(TB));
  const IX = read('index.html');
  const v = (/src="su-ins-badge\.js\?v=([^"]+)"/.exec(IX) || [])[1];
  const vc = (/src="res-ins-calc\.js\?v=([^"]+)"/.exec(IX) || [])[1];
  t('メニューが部品と計算の部品を読み、先読みの版もそろえる（計算の部品が先）', !!v && !!vc && IX.indexOf('<link rel="preload" as="script" href="su-ins-badge.js?v=' + v + '">') >= 0
    && IX.indexOf('<link rel="preload" as="script" href="res-ins-calc.js?v=' + vc + '">') >= 0 && IX.indexOf('src="res-ins-calc.js') < IX.indexOf('src="su-ins-badge.js'));
  t('計算の部品の版は入居者マスタの窓（rm-lazy.js の FILES）と同じ', read('rm-lazy.js').indexOf("'res-ins-calc.js?v=" + vc + "'") >= 0);
  t('メニューが start と、組み立て直した時の apply を呼ぶ', /SUInsBadge\.start\(main\)/.test(IX) && /function foApply\(\) \{[\s\S]{0,1200}SUInsBadge\.apply\(main\)/.test(IX));
  t('札は薬の見守りの札と同じ見た目（明るい・暗い・大きい字）', /\.tile \.insdue \{ font-size: 0\.6875rem; color: var\(--due-tx\); font-weight: 700; line-height: 1\.4; \}/.test(IX)
    && /\.tile \.insdue \{ color: var\(--tc-danger\); \}/.test(IX) && /\.tile \.insdue \{ font-size: 0\.9375rem; \}/.test(IX));
  t('公開するファイルに入っている（.gitignore）', /^!\/su-ins-badge\.js$/m.test(read('.gitignore')) && /^!\/res-ins-calc\.js$/m.test(read('.gitignore')) && /^!\/su-tile-badge\.js$/m.test(read('.gitignore')));
  {
    const tv = (/src="su-tile-badge\.js\?v=([^"]+)"/.exec(IX) || [])[1];
    t('メニューが共通の作りを札の部品より前に読み、先読みの版もそろえる', !!tv && IX.indexOf('<link rel="preload" as="script" href="su-tile-badge.js?v=' + tv + '">') >= 0
      && IX.indexOf('src="su-tile-badge.js') < IX.indexOf('src="su-ins-badge.js'));
    const h = harness({ tb: false });
    t('共通の作りが読めない時は札の部品を作らない（例外を外に出さない）', !h.ctx.SUInsBadge);
  }

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
