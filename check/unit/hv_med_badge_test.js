/* メニューの「入居者マスタ」のタイルの、受診の結果の薬の確定待ち（3日以上）の札（su-hvmed-badge.js・2026-12-14 本人指示）の試験
   実行: node check/unit/hv_med_badge_test.js
   守ること: 数を返すかは共通 DB（統合 0218 の hv_med_stale_count・決められる方＝看護職・薬剤師・管理者だけ）が決める。
     画面は事務所・管理者としてログインしている事務所の端末でだけ聞き、数と日付だけを受け取る。端末に残さない。
     .due を付けない（札の付け直し・今日やることの帯に拾われない）。読めない・断られた・形が違う時は出さない。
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

const SRC = read('su-hvmed-badge.js');
const TB = read('su-tile-badge.js');   /* 4つの札の共通の作り（2026-12-16 共通化） */

/* 小さな偽の DOM（タイルの a と札の span だけ） */
function fakeRoot() {
  const mk = (href) => { const a = { href, kids: [], getAttribute: (k) => (k === 'href' ? href : null), appendChild(c) { c.parentNode = a; a.kids.push(c); } }; return a; };
  const tiles = [mk('resident-master.html'), mk('hospital-visit.html')];
  tiles.forEach((a) => { a.removeChild = (c) => { a.kids = a.kids.filter((k) => k !== c); }; });
  return {
    tiles,
    querySelectorAll(sel) {
      if (sel === 'a.tile') return tiles;
      if (sel === 'a.tile .hvdue') { const out = []; tiles.forEach((a) => a.kids.forEach((k) => { if (k.className === 'hvdue') { k.parentNode = { removeChild: (c) => a.removeChild(c) }; out.push(k); } })); return out; }
      return [];
    }
  };
}
function harness(o) {
  o = o || {};
  const calls = [], store = Object.assign({}, o.store || {});
  const ctx = {
    setTimeout: (f) => 0,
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
    client: () => ({ rpc: (name, args) => { calls.push({ rpc: name, args }); return Promise.resolve(o.res || { data: { ok: true, ver: 1, today: '2026-12-14', n: 2, wait: 5 } }); } })
  };
  vm.createContext(ctx);
  vm.runInContext(TB, ctx);
  vm.runInContext(SRC, ctx);
  const root = fakeRoot();
  return { ctx, calls, root, store, badge: () => root.tiles[0].kids.filter((k) => k.className === 'hvdue').map((k) => k.textContent), other: () => root.tiles[1].kids.length };
}

(async () => {
  say('■ 札の文（純関数）');
  const H0 = harness();
  const T = H0.ctx.SUHvMedBadge.text;
  t('3日以上の数を「受診の薬の確定待ち（3日以上）n件」と書く', T({ ok: true, ver: 1, today: '2026-12-14', n: 2, wait: 5 }) === '受診の薬の確定待ち（3日以上）2件');
  t('0件は出さない', T({ ok: true, ver: 1, today: '2026-12-14', n: 0, wait: 5 }) === '');
  t('断られた（決められない方）・形の違う答えは出さない',
    [{ ok: false, error: 'denied' }, null, 'x', { ok: true, ver: 2, today: '2026-12-14', n: 1, wait: 1 }, { ok: true, ver: 1, today: '2026/12/14', n: 1, wait: 1 },
      { ok: true, ver: 1, today: '2026-12-14', n: 3, wait: 2 }, { ok: true, ver: 1, today: '2026-12-14', n: -1, wait: 2 }, { ok: true, ver: 1, today: '2026-12-14', n: 1.5, wait: 2 },
      { ok: true, ver: 1, today: '2026-12-14', n: '1', wait: 2 }].every((d) => T(d) === ''));

  say('■ 動き');
  {
    const h = harness({ role: 'office' });
    h.ctx.SUHvMedBadge.start(h.root); await tick();
    t('事務所としてログイン: 数だけの口を引数なしで呼び、入居者マスタのタイルにだけ札を付ける',
      h.calls.some((c) => c.rpc === 'hv_med_stale_count' && c.args === undefined) && h.badge().join() === '受診の薬の確定待ち（3日以上）2件' && h.other() === 0, h.calls);
    h.ctx.SUHvMedBadge.apply(h.root); h.ctx.SUHvMedBadge.apply(h.root);
    t('組み立て直した後に付け直しても札は1つ（通信しない）', h.badge().length === 1 && h.calls.filter((c) => c.rpc).length === 1);
    t('端末に何も書かない', !h.calls.some((c) => c.set));
  }
  {
    const h = harness({ role: 'admin' });
    h.ctx.SUHvMedBadge.start(h.root); await tick();
    t('管理者にも出す（決められる方）', h.badge().length === 1);
  }
  {
    const h = harness({ res: { data: { ok: false, error: 'denied' } } });
    h.ctx.SUHvMedBadge.start(h.root); await tick();
    t('決められない事務所の方（共通 DB が denied）には出さない', h.badge().length === 0 && h.calls.some((c) => c.rpc === 'hv_med_stale_count'));
  }
  {
    const h = harness({ res: { error: { code: 'PGRST202' } } });
    h.ctx.SUHvMedBadge.start(h.root); await tick();
    t('口がまだ無い（0218 の前）時は出さない', h.badge().length === 0);
  }
  {
    const h = harness({ role: 'field' });
    h.ctx.SUHvMedBadge.start(h.root); await tick();
    t('現場のアカウントでは聞かない・出さない', h.badge().length === 0 && !h.calls.some((c) => c.rpc));
  }
  {
    const h = harness({ store: { su_device_role: 'field' } });
    h.ctx.SUHvMedBadge.start(h.root); await tick();
    t('現場の端末では聞かない・出さない', h.badge().length === 0 && !h.calls.some((c) => c.rpc));
  }
  {
    const h = harness({ login: false });
    h.ctx.SUHvMedBadge.start(h.root); await tick();
    t('ログインしていない端末では聞かない', !h.calls.some((c) => c.rpc) && h.badge().length === 0);
  }

  say('■ 置き方');
  const code = (SRC + '\n' + TB).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  t('端末に保存しない・console を使わない・innerHTML を使わない', !/localStorage\.setItem|sessionStorage|indexedDB/.test(code) && !/console\./.test(code) && !/innerHTML/.test(code));
  t('札は .due を付けない（札の付け直し・今日やることの帯に拾われない）', /cls: 'hvdue',/.test(SRC) && !/due: true/.test(SRC) && /s\.className = o\.due \? 'due ' \+ o\.cls : o\.cls;/.test(TB));
  const IX = read('index.html');
  const v = (/src="su-hvmed-badge\.js\?v=([^"]+)"/.exec(IX) || [])[1];
  t('メニューが部品を読み、先読みの版もそろえる', !!v && IX.indexOf('<link rel="preload" as="script" href="su-hvmed-badge.js?v=' + v + '">') >= 0);
  t('メニューが start と、組み立て直した時の apply を呼ぶ', /SUHvMedBadge\.start\(main\)/.test(IX) && /function foApply\(\) \{[^\n]*\n\s*try \{ if \(window\.SUHvMedBadge\) SUHvMedBadge\.apply\(main\);/.test(IX));
  t('札は .due と同じ見た目', /\.tile \.hvdue \{ font-size: 0\.6875rem; color: var\(--due-tx\); font-weight: 700; line-height: 1\.4; \}/.test(IX) && /\.tile \.due:not\(\.legal\), \.tile \.fodue, \.tile \.hvdue,/.test(IX));
  t('公開するファイルに入っている（.gitignore）', /^!\/su-hvmed-badge\.js$/m.test(read('.gitignore')));

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
