/* メニューの「話して残す」のタイルの、30分を超えて文字になっていない録音・文字にできなかった録音の札（su-voice-badge.js・本人指示 2026-12-31）の試験
   実行: node check/unit/su_voice_badge_test.js
   守ること: 管理者としてログインしている事務所の端末でだけ共通 DB（統合 0295 の vn_badge）を聞き、数だけを受け取る。端末に残さない。
     .due を付けない。読めない・断られた・形が違う・0件は出さない。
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

const SRC = read('su-voice-badge.js');
const TB = read('su-tile-badge.js');   /* 札の共通の作り */

function fakeRoot() {
  const mk = (href) => { const a = { href, kids: [], getAttribute: (k) => (k === 'href' ? href : null), appendChild(c) { c.parentNode = a; a.kids.push(c); } }; return a; };
  const tiles = [mk('voice-note.html'), mk('hospital-visit.html')];
  tiles.forEach((a) => { a.removeChild = (c) => { a.kids = a.kids.filter((k) => k !== c); }; });
  return {
    tiles,
    querySelectorAll(sel) {
      if (sel === 'a.tile') return tiles;
      if (sel === 'a.tile .vndue') { const out = []; tiles.forEach((a) => a.kids.forEach((k) => { if (k.className === 'vndue') { k.parentNode = { removeChild: (c) => a.removeChild(c) }; out.push(k); } })); return out; }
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
    check: () => Promise.resolve({ status: o.status || 'ok', role: o.role || 'admin' }),
    client: () => ({ rpc: (name, args) => { calls.push({ rpc: name, args }); return Promise.resolve(o.res || { data: { ok: true, late: 1, failed: 2 } }); } })
  };
  vm.createContext(ctx);
  if (o.tb !== false) vm.runInContext(TB, ctx);
  vm.runInContext(SRC, ctx);
  const root = fakeRoot();
  return { ctx, calls, root, badge: () => root.tiles[0].kids.filter((k) => k.className === 'vndue').map((k) => k.textContent), other: () => root.tiles[1].kids.length };
}

(async () => {
  say('■ 札の文');
  const T = harness().ctx.SUVoiceBadge.text;
  t('数を書く（0の方は省く）', T({ ok: true, late: 1, failed: 2 }) === '録音の文字待ち30分超え1本・文字にできなかった録音2本' && T({ ok: true, late: 0, failed: 1 }) === '文字にできなかった録音1本' && T({ ok: true, late: 3, failed: 0 }) === '録音の文字待ち30分超え3本');
  t('全部0・断られた・形の違う答えは出さない', [{ ok: true, late: 0, failed: 0 }, { ok: false }, null, { ok: true, late: '1', failed: 0 }, { ok: true, late: 1 }, { ok: true, late: -1, failed: 1.5 }].every((d) => T(d) === ''));

  say('■ 動き');
  {
    const h = harness(); h.ctx.SUVoiceBadge.start(h.root); await tick();
    t('管理者: 数だけの口を引数なしで呼び、話して残すのタイルにだけ札を付ける', h.calls.some((c) => c.rpc === 'vn_badge' && c.args === undefined) && h.badge().join() === '録音の文字待ち30分超え1本・文字にできなかった録音2本' && h.other() === 0, h.calls);
    h.ctx.SUVoiceBadge.apply(h.root); h.ctx.SUVoiceBadge.apply(h.root);
    t('付け直しても札は1つ（通信しない）・端末に何も書かない', h.badge().length === 1 && h.calls.filter((c) => c.rpc).length === 1 && !h.calls.some((c) => c.set));
  }
  for (const [name, res] of [['口がまだ無い（0295 の前）', { error: { code: 'PGRST202' } }], ['断られた', { error: { code: '42501' } }], ['0件', { data: { ok: true, late: 0, failed: 0 } }]]) {
    const h = harness({ res }); h.ctx.SUVoiceBadge.start(h.root); await tick();
    t(name + '時は出さない', h.badge().length === 0 && h.calls.some((c) => c.rpc === 'vn_badge'));
  }
  for (const [name, o] of [['事務所のアカウント', { role: 'office' }], ['現場のアカウント', { role: 'field' }], ['現場の端末', { store: { su_device_role: 'field' } }], ['ログインしていない端末', { login: false }]]) {
    const h = harness(o); h.ctx.SUVoiceBadge.start(h.root); await tick();
    t(name + 'では聞かない・出さない', h.badge().length === 0 && !h.calls.some((c) => c.rpc));
  }

  say('■ 置き方');
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, ''), IX = read('index.html');
  t('端末に保存しない・console・innerHTML を使わない・.due を付けない', !/setItem|sessionStorage|indexedDB|console\.|innerHTML|due: true/.test(code) && /cls: 'vndue'/.test(code));
  const v = (/src="su-voice-badge\.js\?v=([^"]+)"/.exec(IX) || [])[1];
  t('メニューが共通の作りの後に読み、先読みの版もそろえる', !!v && IX.indexOf('<link rel="preload" as="script" href="su-voice-badge.js?v=' + v + '">') >= 0 && IX.indexOf('<script src="su-tile-badge.js') < IX.indexOf('<script src="su-voice-badge.js'));
  t('メニューが start と、組み立て直した時の apply を呼ぶ', /SUVoiceBadge\.start\(main\)/.test(IX) && /function foApply\(\) \{[\s\S]{0,3000}SUVoiceBadge\.apply\(main\)/.test(IX));
  t('ほかの札と同じ見た目（明るい・暗い・大きい字）', /\.tile \.vndue \{ font-size: 0\.6875rem; color: var\(--due-tx\); font-weight: 700; line-height: 1\.4; \}/.test(IX) && /\.tile \.vndue \{ color: var\(--tc-danger\); \}/.test(IX) && /\.tile \.vndue \{ font-size: 0\.9375rem; \}/.test(IX));
  t('公開するファイルに入っている', /^!\/su-voice-badge\.js$/m.test(read('.gitignore')));
  say('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
