/* ログインしていない端末の帯（su-login-band.js）が受け口 device-seen へ送る「配った接続先を受け取った版」cfg の試験（統合 0164・2026-12-06 本人指示）。架空のデータだけ。
   1. ログインしていて SUDevCfg.ver() が日時の形なら、端末の印・用途・ログインの有無に cfg を足して送る（接続先・合言葉・系統の名前は送らない）
   2. 形の違う版・部品が無い・ログインしていない時は cfg を付けない（今までどおり3つだけ）
   3. 同じ日に同じ版なら2回目は送らない／版が変わったら同じ日でも送る
   4. スイッチ device_seen が切なら送らない
   5. cfg を知らない古い受け口に断られた（400）時は、cfg を外して3つで送り直す（最後に開いた日を止めない）
   実行: node check/unit/login_band_cfg_test.js
   ★出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'su-login-band.js'), 'utf8');
let ok = 0, ng = 0, finished = false;
process.on('exit', () => { if (!finished) { process.stdout.write('\n試験が終わる前に止まりました\n'); process.exitCode = 1; } });
const say = (m) => process.stdout.write(m + '\n');
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }

const KEY = '0123456789abcdef0123456789abcdef';
function run(opt) {
  const ls = new Map(Object.entries(Object.assign({ su_device_key: KEY }, opt.ls || {})));
  const sent = [];
  const win = { addEventListener() {} };
  if (opt.status) win.SUAuth = { check: () => Promise.resolve({ status: opt.status }) };
  if (opt.ver !== undefined) win.SUDevCfg = { ready: () => Promise.resolve(), ver: () => opt.ver };
  const ctx = {
    window: win, Promise, JSON, Object, Array, String, Error, RegExp, Math, Date, Uint8Array,
    setTimeout: (f) => setImmediate(f),
    location: { pathname: '/facesheet.html' },
    crypto: { getRandomValues: (a) => a },
    localStorage: {
      get length() { return ls.size; }, key: (i) => [...ls.keys()][i] || null,
      getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k)
    },
    document: { readyState: 'complete', scripts: [], head: { appendChild() {} }, getElementById: () => null, addEventListener() {}, hidden: false },
    fetch(u, o) {
      if (/su-backend\.json/.test(u)) return Promise.resolve({ ok: true, json: () => Promise.resolve({ supabase: { device_seen: opt.flag !== false } }) });
      const b = JSON.parse(o.body);
      sent.push(b);
      if (opt.oldEndpoint && 'cfg' in b) return Promise.resolve({ ok: false, status: 400 });   // cfg を知らない古い受け口は本文の形で断る
      return Promise.resolve({ ok: true, status: 200 });
    }
  };
  Object.assign(ctx, win); ctx.window = ctx;   /* ブラウザと同じく window と大域を同じものにする（部品は SUAuth を裸の名前でも読む） */
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx, { filename: 'su-login-band.js' });
  return { sent, ls, win: ctx, again: () => ctx.SULoginBand.recheck() };
}
const settle = () => new Promise((r) => setTimeout(r, 150));
const SESS = { 'sb-kakuu-auth-token': '{}' };
const V1 = '2026-12-01T09:00:00.123456+00:00', V2 = '2026-12-03T10:00:00+00:00';

(async () => {
  say('\n— 1. 版を添える —');
  {
    const x = run({ ls: SESS, status: 'ok', ver: V1 });
    await settle();
    t('1回送る', x.sent.length === 1, x.sent.length);
    const b = x.sent[0] || {};
    t('送るのは k・role・login・cfg の4つだけ', Object.keys(b).sort().join() === 'cfg,k,login,role', Object.keys(b));
    t('cfg は受け取った版の日時の文字そのまま', b.cfg === V1 && b.k === KEY && b.login === true && b.role === 'office', b);
    t('控えの印に版を含める', String(x.ls.get('su_seen_sent') || '').endsWith('|' + V1));
  }
  say('\n— 2. 版を付けない時 —');
  for (const [label, o] of [
    ['形の違う版', { ls: SESS, status: 'ok', ver: 'kakuu<script>' }],
    ['40字を超える版', { ls: SESS, status: 'ok', ver: '2026-12-01T09:00:00.123456+00:00' + 'x'.repeat(10) }],
    ['受け取っていない（null）', { ls: SESS, status: 'ok', ver: null }],
    ['部品が無い', { ls: SESS, status: 'ok' }]
  ]) {
    const x = run(o);
    await settle();
    t(label + ' は cfg を付けず3つだけ送る', x.sent.length === 1 && Object.keys(x.sent[0]).sort().join() === 'k,login,role', x.sent[0]);
  }
  {
    const x = run({ ls: {}, ver: V1 });
    await settle();
    t('ログインしていない端末は版を付けない（login:false の3つだけ）', x.sent.length === 1 && x.sent[0].login === false && !('cfg' in x.sent[0]), x.sent[0]);
  }
  say('\n— 3. 送る回数 —');
  {
    const x = run({ ls: SESS, status: 'ok', ver: V1 });
    await settle();
    x.again(); await settle();
    t('同じ日・同じ版の2回目は送らない', x.sent.length === 1, x.sent.length);
    x.win.SUDevCfg.ver = () => V2;
    x.again(); await settle();
    t('版が変わったら同じ日でも送る', x.sent.length === 2 && x.sent[1].cfg === V2, x.sent.map((s) => s.cfg));
  }
  say('\n— 4. スイッチ —');
  {
    const x = run({ ls: SESS, status: 'ok', ver: V1, flag: false });
    await settle();
    t('device_seen が切なら送らない', x.sent.length === 0);
  }
  say('\n— 5. 古い受け口 —');
  {
    const x = run({ ls: SESS, status: 'ok', ver: V1, oldEndpoint: true });
    await settle();
    t('断られたら cfg を外して1回だけ送り直す', x.sent.length === 2 && 'cfg' in x.sent[0] && Object.keys(x.sent[1]).sort().join() === 'k,login,role', x.sent);
    t('送り直しが通ったら控えの印を書く（同じ日はもう送らない）', String(x.ls.get('su_seen_sent') || '').endsWith('|' + V1));
  }
  t('部品は接続先・合言葉を送る文を持たない', !/body\.(url|token|items)\s*=/.test(SRC));

  finished = true;
  say('\n成功 ' + ok + ' 件／失敗 ' + ng + ' 件');
  process.exitCode = ng ? 1 : 0;
})();
