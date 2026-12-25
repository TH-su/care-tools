/* メニューの「入居者マスタ」のタイルの、薬の見守りで「気になる」の札（su-medwatch-badge.js・2026-12-15 本人指示）の試験
   実行: node check/unit/med_watch_badge_test.js
   守ること: 数を返すかは共通 DB（統合 0222 の med_watch_count・確かめられる方＝看護職・薬剤師・管理者だけ）が決める。
     画面は事務所・管理者としてログインしている事務所の端末でだけ聞き、数と日付だけを受け取る。端末に残さない。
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

const SRC = read('su-medwatch-badge.js');
const TB = read('su-tile-badge.js');   /* 4つの札の共通の作り（2026-12-16 共通化） */
const CALC = read('med-watch-table.js') + '\n' + read('med-watch-calc.js');   /* 表は別のファイル（2026-12-16 に分けた） */

function fakeRoot() {
  const mk = (href) => { const a = { href, kids: [], getAttribute: (k) => (k === 'href' ? href : null), appendChild(c) { c.parentNode = a; a.kids.push(c); } }; return a; };
  const tiles = [mk('resident-master.html'), mk('hospital-visit.html')];
  tiles.forEach((a) => { a.removeChild = (c) => { a.kids = a.kids.filter((k) => k !== c); }; });
  return {
    tiles,
    querySelectorAll(sel) {
      if (sel === 'a.tile') return tiles;
      if (sel === 'a.tile .mwdue') { const out = []; tiles.forEach((a) => a.kids.forEach((k) => { if (k.className === 'mwdue') { k.parentNode = { removeChild: (c) => a.removeChild(c) }; out.push(k); } })); return out; }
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
    client: () => ({ rpc: (name, args) => { calls.push({ rpc: name, args }); return Promise.resolve(o.res || { data: { ok: true, ver: 1, today: '2026-12-15', concern: 2 } }); } })
  };
  vm.createContext(ctx);
  if (o.calc !== false) vm.runInContext(CALC, ctx);
  if (o.tb !== false) vm.runInContext(TB, ctx);
  vm.runInContext(SRC, ctx);
  const root = fakeRoot();
  return { ctx, calls, root, badge: () => root.tiles[0].kids.filter((k) => k.className === 'mwdue').map((k) => k.textContent), other: () => root.tiles[1].kids.length };
}

(async () => {
  say('■ 札の文（med-watch-calc.js の countText）');
  const T = harness().ctx.SUMedWatchBadge.text;
  t('数を「見守りで気になるn件」と書く', T({ ok: true, ver: 1, today: '2026-12-15', concern: 2 }) === '見守りで気になる2件');
  t('0件・断られた・形の違う答えは出さない', [{ ok: true, ver: 1, today: '2026-12-15', concern: 0 }, { ok: false, error: 'denied' }, null,
    { ok: true, ver: 2, today: '2026-12-15', concern: 1 }, { ok: true, ver: 1, today: 'x', concern: 1 }, { ok: true, ver: 1, today: '2026-12-15', concern: '1' }].every((d) => T(d) === ''));
  t('計算の部品が無い時は出さない', harness({ calc: false }).ctx.SUMedWatchBadge.text({ ok: true, ver: 1, today: '2026-12-15', concern: 2 }) === '');

  say('■ 動き');
  {
    const h = harness();
    h.ctx.SUMedWatchBadge.start(h.root); await tick();
    t('事務所としてログイン: 数だけの口を引数なしで呼び、入居者マスタのタイルにだけ札を付ける',
      h.calls.some((c) => c.rpc === 'med_watch_count' && c.args === undefined) && h.badge().join() === '見守りで気になる2件' && h.other() === 0, h.calls);
    h.ctx.SUMedWatchBadge.apply(h.root); h.ctx.SUMedWatchBadge.apply(h.root);
    t('組み立て直した後に付け直しても札は1つ（通信しない）', h.badge().length === 1 && h.calls.filter((c) => c.rpc).length === 1);
    t('端末に何も書かない', !h.calls.some((c) => c.set));
  }
  {
    const h = harness({ role: 'admin' });
    h.ctx.SUMedWatchBadge.start(h.root); await tick();
    t('管理者にも出す', h.badge().length === 1);
  }
  {
    const h = harness({ res: { data: { ok: false, error: 'denied' } } });
    h.ctx.SUMedWatchBadge.start(h.root); await tick();
    t('確かめられない事務所の方（denied）には出さない', h.badge().length === 0 && h.calls.some((c) => c.rpc === 'med_watch_count'));
  }
  {
    const h = harness({ res: { error: { code: 'PGRST202' } } });
    h.ctx.SUMedWatchBadge.start(h.root); await tick();
    t('口がまだ無い（0222 の前）時は出さない', h.badge().length === 0);
  }
  {
    const h = harness({ res: { data: { ok: true, ver: 1, today: '2026-12-15', concern: 0 } } });
    h.ctx.SUMedWatchBadge.start(h.root); await tick();
    t('0件は出さない', h.badge().length === 0);
  }
  for (const [name, o] of [['現場のアカウント', { role: 'field' }], ['現場の端末', { store: { su_device_role: 'field' } }], ['ログインしていない端末', { login: false }]]) {
    const h = harness(o);
    h.ctx.SUMedWatchBadge.start(h.root); await tick();
    t(name + 'では聞かない・出さない', h.badge().length === 0 && !h.calls.some((c) => c.rpc));
  }

  say('■ 置き方');
  const code = (SRC + '\n' + TB).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  t('端末に保存しない・console・innerHTML を使わない', !/localStorage\.setItem|sessionStorage|indexedDB/.test(code) && !/console\./.test(code) && !/innerHTML/.test(code));
  t('札は .due を付けない', /cls: 'mwdue',/.test(SRC) && !/due: true/.test(SRC) && /s\.className = o\.due \? 'due ' \+ o\.cls : o\.cls;/.test(TB));
  const IX = read('index.html');
  const v = (/src="su-medwatch-badge\.js\?v=([^"]+)"/.exec(IX) || [])[1];
  t('メニューが部品を読み、先読みの版もそろえる', !!v && IX.indexOf('<link rel="preload" as="script" href="su-medwatch-badge.js?v=' + v + '">') >= 0);
  t('メニューが start と、組み立て直した時の apply を呼ぶ', /SUMedWatchBadge\.start\(main\)/.test(IX) && /function foApply\(\) \{[\s\S]{0,400}SUMedWatchBadge\.apply\(main\)/.test(IX));
  t('札は受診の薬の確定待ちの札と同じ見た目（明るい・暗い・大きい字）', /\.tile \.mwdue \{ font-size: 0\.6875rem; color: var\(--due-tx\); font-weight: 700; line-height: 1\.4; \}/.test(IX)
    && /\.tile \.hvdue, \.tile \.mwdue, \.tile \.stale \{ color: var\(--tc-danger\); \}/.test(IX) && /\.tile \.hvdue, \.tile \.mwdue, \.tile \.stale, \.tile \.hlbad \{ font-size: 0\.9375rem; \}/.test(IX));
  t('公開するファイルに入っている（.gitignore）', /^!\/su-medwatch-badge\.js$/m.test(read('.gitignore')) && /^!\/su-tile-badge\.js$/m.test(read('.gitignore')));
  {
    const tv = (/src="su-tile-badge\.js\?v=([^"]+)"/.exec(IX) || [])[1];
    t('メニューが共通の作りを札の部品より前に読み、先読みの版もそろえる', !!tv && IX.indexOf('<link rel="preload" as="script" href="su-tile-badge.js?v=' + tv + '">') >= 0
      && IX.indexOf('src="su-tile-badge.js') < IX.indexOf('src="su-patch-due-badge.js') && IX.indexOf('src="su-tile-badge.js') < IX.indexOf('src="su-medwatch-badge.js'));
    const h = harness({ tb: false });
    t('共通の作りが読めない時は札の部品を作らない（例外を外に出さない）', !h.ctx.SUMedWatchBadge);
  }

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
