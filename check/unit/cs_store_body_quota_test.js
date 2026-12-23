/* 週間計画：端末が満杯の時の本体の保存（2026-12-23）の試験。care-schedule.html の csStoreBody_ と控えの部品を切り出し、容量のある偽物の localStorage で動かす。
 * 確かめること: 満杯なら1世代の控え→古い世代の順に空けて本体を書く・最新の世代は残す・空けても書けなければ控えを元へ戻して断る・容量以外の失敗では控えに触れない */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'care-schedule.html'), 'utf8');
let ok = 0, ng = 0;
function t(name, cond, extra) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }
function cut(a, b) { const i = SRC.indexOf(a), j = SRC.indexOf(b, i); if (i < 0 || j < 0) throw new Error('切り出せない: ' + a); return SRC.slice(i, j); }
const code = cut('function csReadGens_() {', 'function csTrimGens_(') + cut('function csIsQuota_(e)', 'function saveDB() {');
function world(cap, seed, other) {
  const s = Object.assign({}, seed);
  const used = (x) => Object.keys(s).reduce((n, k) => n + (k === x ? 0 : k.length + s[k].length), 0);
  const ls = { getItem: (k) => (k in s ? s[k] : null), removeItem: (k) => { delete s[k]; },
    setItem: (k, v) => { if (other && k === 'body') throw new Error('別の失敗'); if (used(k) + k.length + String(v).length > cap) { const e = new Error('q'); e.name = 'QuotaExceededError'; throw e; } s[k] = String(v); } };
  const ctx = { localStorage: ls, LS_KEY: 'body', CS_RESIDENT_BACKUP_KEY: 'one', CS_GENS_KEY: 'gens', CS_GENS_DAYS: 7, csNote_() {}, JSON, Array, Object, Error };
  vm.createContext(ctx); vm.runInContext(code, ctx);
  return { s, put: (j) => { try { ctx.csStoreBody_(j); return true; } catch (e) { return e.name; } } };
}
const G = (day, at) => ({ at, day, json: 'x'.repeat(100) });
const gens = [G('d1', 1), G('d1', 2), G('d2', 3), G('d3', 4)], gj = JSON.stringify(gens);
{ const w = world(5000, { body: 'a', one: 'o'.repeat(100), gens: gj }); t('空きがあれば控えに触れない', w.put('b'.repeat(50)) === true && w.s.gens === gj && w.s.one.length === 100); }
const full = 4 + 1 + 3 + 100 + 4 + gj.length;
{ const w = world(full, { body: 'a', one: 'o'.repeat(100), gens: gj }); t('まず1世代の控えだけを空ける', w.put('b'.repeat(80)) === true && w.s.body.length === 80 && !('one' in w.s) && w.s.gens === gj); }
{ const w = world(full, { body: 'a', one: 'o'.repeat(100), gens: gj }); const r = w.put('b'.repeat(200)); const g = JSON.parse(w.s.gens);
  t('足りなければ世代を剪定と同じ順で空ける（その日の最初でない物から）', r === true && w.s.body.length === 200 && g.length === 3 && g.map((x) => x.at).join() === '1,3,4', g.map((x) => x.at)); }
{ const w = world(full, { body: 'a', one: 'o'.repeat(100), gens: gj }); const r = w.put('b'.repeat(420)); const g = JSON.parse(w.s.gens);
  t('最新の世代は必ず残す', r === true && g[g.length - 1].at === 4, g.map((x) => x.at)); }
{ const w = world(full, { body: 'a', one: 'o'.repeat(100), gens: gj }); const r = w.put('b'.repeat(5000));
  t('空けても書けない時は断り、控えも本体も元のまま', r === 'QuotaExceededError' && w.s.body === 'a' && w.s.gens === gj && w.s.one.length === 100, r); }
{ const w = world(120, { body: 'a', one: 'o'.repeat(100) }); const r = w.put('b'.repeat(80));
  t('世代の控えが無い端末では、1世代の控えを捨てない', r === 'QuotaExceededError' && w.s.one.length === 100); }
{ const w = world(full, { body: 'a', one: 'o', gens: gj }, true); t('容量以外の失敗では控えに触れない', w.put('b') === 'Error' && w.s.gens === gj && w.s.one === 'o'); }
t('保存の2つの入口が使う', (SRC.match(/    csStoreBody_\(json\);/g) || []).length === 2);
t('1世代の控えが無い時は最新の世代から戻す', /if \(!bk\) \{[\s\S]{0,260}last_ && last_\.json/.test(SRC));
console.log('\n結果: ' + ok + ' OK / ' + ng + ' NG'); process.exit(ng ? 1 : 0);
