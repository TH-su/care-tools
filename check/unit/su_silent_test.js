/* su_silent_test.js — 空だった catch の回数を共通 DB へ送る部品（su-silent.js・統合 0161・2026-12-05 本人指示）
   実行: node check/unit/su_silent_test.js
   守ること:
     1. 数えるのは SUSilent.hit(場所) の1回ごと（記録の間引きの前）で、場所の名前が「画面:c.<名前>.<番号>」の時だけ。氏名らしい場所は数えない。
        回数はメモリで足して5秒ごと・送る前・画面を隠す時に端末へ書く
     2. 控えは {日|画面|場所の名前: 回数} だけ。300組まで・回数は10000まで・先の日と9日以上前の日は捨てる
     3. 送るのはログインしている時だけ（SUAuth が無い・ログインしていない時は送らずに控えたまま）。送る本文は種類・画面・場所の名前・日・回数だけ
     4. 送れた分だけ控えから引く（送っている間に増えた分は残る）。断られた・届かない時は控えたまま
     5. 自分の失敗は種類「su-silent」で記録し、「空のcatch」にしない。データベースの口が無い（PGRST202）時は記録しない。捨てた行があれば記録する
     7. 送っている間の印は自分の印だけを外す。答えを待つ間は20秒ごとに印を立て直し、遅れて届いた成功でも控えから引く。5分答えが無ければ諦める
     6. ワークスケジュールは su-errors.js の後に読み込む
   ★値はすべて架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const S = require(path.join(ROOT, 'su-silent.js'));
const SRC = fs.readFileSync(path.join(ROOT, 'su-silent.js'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}

const NOW = Date.parse('2026-12-05T03:00:00Z');   /* 日本時間 2026-12-05 12:00 */
const DAY = 86400000;

console.log('— 1. 純関数 —');
t('日本時間の日（UTC の15時は次の日）', S.jstDay(Date.parse('2026-12-05T15:00:00Z')) === '2026-12-06' && S.jstDay(NOW) === '2026-12-05');
t('場所の名前を読む', JSON.stringify(S.parseWhere('ws:c.boot.3')) === '["ws","c.boot.3"]' && JSON.stringify(S.parseWhere('ws:c.a$b_1.12')) === '["ws","c.a$b_1.12"]');
t('形の違う場所は読まない（氏名らしい値・空白・区切り・画面の大文字）',
  ['ws:見本 太郎', 'ws:c.boot.3 x', 'ws:c.boot', 'WS:c.boot.3', 'ws:sync', 'c.boot.3', 'ws:c.boot.12345', null, 3].every((w) => S.parseWhere(w) === null));
let q = {};
q = S.bump(q, 'ws:c.boot.3', NOW); q = S.bump(q, 'ws:c.boot.3', NOW); q = S.bump(q, 'ws:c.wire.1', NOW); q = S.bump(q, 'ws:見本 太郎', NOW);
t('足す: 同じ日・場所は回数を足し、形の違う場所は足さない', JSON.stringify(q) === '{"2026-12-05|ws|c.boot.3":2,"2026-12-05|ws|c.wire.1":1}', q);
let big = {};
for (let i = 0; i < 300; i++) big['2026-12-05|ws|c.f.' + i] = 1;
const big2 = S.bump(big, 'ws:c.new.1', NOW);
t('300組の後は新しい組を足さない・今ある組は足せる', big2['2026-12-05|ws|c.new.1'] === undefined && S.bump(big, 'ws:c.f.1', NOW)['2026-12-05|ws|c.f.1'] === 2);
t('回数は10000で止まる', S.bump({ '2026-12-05|ws|c.boot.3': 10000 }, 'ws:c.boot.3', NOW)['2026-12-05|ws|c.boot.3'] === 10000);
const cl = S.clean({ '2026-12-05|ws|c.a.1': 3, '2026-12-06|ws|c.a.1': 1, '2026-11-27|ws|c.a.1': 1, '2026-11-26|ws|c.a.1': 1,
  '2026-12-05|ws|見本': 1, '2026-12-05|ws|c.a.2': 0, '2026-12-05|ws|c.a.3': 1.5, '2026-12-05|ws|c.a.4': '2', 'x': 1 }, NOW);
t('読み直し: 先の日・9日以上前・形の違う組・回数の違う組を捨てる（8日前は残す）', JSON.stringify(cl) === '{"2026-12-05|ws|c.a.1":3,"2026-11-27|ws|c.a.1":1}', cl);
t('読み直し: 配列・null は空', JSON.stringify(S.clean([1], NOW)) === '{}' && JSON.stringify(S.clean(null, NOW)) === '{}');
const it = S.items(q);
t('送る行は種類・画面・場所の名前・日・回数だけ', JSON.stringify(it) === '[{"k":"catch","a":"ws","w":"c.boot.3","d":"2026-12-05","n":2},{"k":"catch","a":"ws","w":"c.wire.1","d":"2026-12-05","n":1}]', it);
t('送る行は100行まで', S.items(big).length === 100);
t('送れた分だけ引く（増えた分は残る）', JSON.stringify(S.subtract({ '2026-12-05|ws|c.boot.3': 5, '2026-12-05|ws|c.wire.1': 1 }, it)) === '{"2026-12-05|ws|c.boot.3":3}');

/* 画面の中で動かす（偽の localStorage・SUErrors・SUAuth・時計） */
function boot(opt) {
  const store = {};
  const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const hooks = [], notes = [], calls = [], timers = [], listeners = {};
  const win = {
    localStorage: ls,
    SUErrors: { onReport: (f) => hooks.push(f), note: (k, e) => notes.push(k) },
    setTimeout: (f, ms) => { timers.push([f, ms]); return timers.length; }, setInterval: () => 0,
    addEventListener: (ev, f) => { listeners[ev] = f; },
    document: { visibilityState: 'visible', addEventListener: (ev, f) => { listeners['doc:' + ev] = f; } },
    Promise
  };
  if (opt.auth) {
    win.SUAuth = { client: () => ({
      auth: { getSession: () => Promise.resolve({ data: { session: opt.signedIn ? { x: 1 } : null } }) },
      rpc: (name, args) => { calls.push([name, JSON.parse(JSON.stringify(args))]); return opt.hang ? new Promise(() => {}) : Promise.resolve(opt.answer(args, store)); }
    }) };
  }
  class FakeDate extends Date { static now() { return NOW; } }
  win.Date = FakeDate;
  const box = { window: win, Date: FakeDate, Promise, JSON, Object, Math, Number, String, Array, isFinite, Error, setTimeout: win.setTimeout, setInterval: win.setInterval };
  vm.createContext(box);
  vm.runInContext(SRC.replace(/typeof window !== 'undefined' \? window : this/, 'window'), box);
  const runSave = () => timers.filter((x) => x[1] === 5000).forEach((x) => x[0]());
  return { win, store, hooks, notes, calls, timers, listeners, runSave,
    fire: (k, w, src) => { if (src === 'note' && k === '空のcatch') win.SUSilent.hit(w); hooks.forEach((h) => h(k, '短い文', w, src)); } };
}
const tick = () => new Promise((r) => setImmediate(r));

(async () => {
  console.log('\n— 2. 数える —');
  {
    const b = boot({});
    const hit = (w, n) => { for (let i = 0; i < n; i++) b.win.SUSilent.hit(w); };
    hit('ws:c.boot.3', 250);                                   /* 1回の描画でまとめて起きても1回ずつ数える（間引きの前） */
    hit('ws:見本 太郎', 3); hit('ws:sync', 2);
    t('数えた直後は端末へ書かない（5秒ごとにまとめて書く）', !('su_silent_q' in b.store) && b.timers.filter((x) => x[1] === 5000).length === 1, b.timers.map((x) => x[1]));
    b.runSave();
    t('1回ごとに数え、形の違う場所は数えない', b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":250}', b.store);
    hit('ws:c.boot.3', 2); hit('ws:c.wire.1', 1);
    b.listeners['doc:visibilitychange'] && (b.win.document.visibilityState = 'hidden', b.listeners['doc:visibilitychange']());
    t('画面を隠す時に書き、前の分に足す', b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":252,"2026-12-05|ws|c.wire.1":1}', b.store);
    t('端末に控えるのは回数の控えだけ（ほかの鍵は書かない）', Object.keys(b.store).join(',') === 'su_silent_q', Object.keys(b.store));
    t('閉じる時（pagehide）にも書く', typeof b.listeners.pagehide === 'function');
    b.fire('保存・同期の失敗', 'ws:c.boot.5', 'note'); b.runSave();
    t('ほかの種類の記録は数えない', b.store.su_silent_q.indexOf('c.boot.5') < 0);
  }

  console.log('\n— 3・4. 送る —');
  {
    const b = boot({});
    b.fire('空のcatch', 'ws:c.boot.3', 'note');
    b.win.SUSilent.flush(); await tick(); await tick();
    t('ログインの部品が無い時は送らず控えたまま（送る前にメモリの分を書く）', b.calls.length === 0 && b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":1}', b.store);
  }
  {
    const b = boot({ auth: true, signedIn: false, answer: () => ({ data: { ok: true } }) });
    b.fire('空のcatch', 'ws:c.boot.3', 'note');
    b.win.SUSilent.flush(); for (let i = 0; i < 5; i++) await tick();
    t('ログインしていない時は送らず控えたまま・印は外す', b.calls.length === 0 && b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":1}' && !('su_silent_lock' in b.store));
  }
  {
    let during = null;
    const b = boot({ auth: true, signedIn: true, answer: () => { during(); return { data: { ok: true, kept: 2, dropped: 0 } }; } });
    b.fire('空のcatch', 'ws:c.boot.3', 'note'); b.fire('空のcatch', 'ws:c.boot.3', 'note'); b.fire('空のcatch', 'ws:c.wire.1', 'note');
    during = () => { b.win.SUSilent.hit('ws:c.boot.3'); b.runSave(); };   /* 送っている間に1回増える */
    b.win.SUSilent.flush(); for (let i = 0; i < 6; i++) await tick();
    t('ログインしている時に送る・本文は種類・画面・場所の名前・日・回数だけ',
      b.calls.length === 1 && b.calls[0][0] === 'silent_note'
      && JSON.stringify(b.calls[0][1]) === '{"p_items":[{"k":"catch","a":"ws","w":"c.boot.3","d":"2026-12-05","n":2},{"k":"catch","a":"ws","w":"c.wire.1","d":"2026-12-05","n":1}]}', b.calls);
    t('送れた分だけ引き、送っている間に増えた分は残る・自分の印を外す', b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":1}' && !('su_silent_lock' in b.store), b.store);
    t('捨てた行が無ければ記録しない', b.notes.length === 0, b.notes);
  }
  {
    const b = boot({ auth: true, signedIn: true, answer: () => ({ data: { ok: true, kept: 0, dropped: 1 } }) });
    b.fire('空のcatch', 'ws:c.boot.3', 'note');
    b.win.SUSilent.flush(); for (let i = 0; i < 6; i++) await tick();
    t('データベースが捨てた行があれば種類「su-silent」で記録し、控えからは引く', JSON.stringify(b.notes) === '["su-silent"]' && !('su_silent_q' in b.store), { n: b.notes, s: b.store });
  }
  {
    const b = boot({ auth: true, signedIn: true, answer: () => ({ error: { code: '42501' } }) });
    b.fire('空のcatch', 'ws:c.boot.3', 'note');
    b.win.SUSilent.flush(); for (let i = 0; i < 6; i++) await tick();
    t('断られた時は控えたまま・自分の失敗は種類「su-silent」で記録する', b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":1}' && JSON.stringify(b.notes) === '["su-silent"]', b.notes);
  }
  {
    const b = boot({ auth: true, signedIn: true, answer: () => ({ error: { code: 'PGRST202' } }) });
    b.fire('空のcatch', 'ws:c.boot.3', 'note');
    b.win.SUSilent.flush(); for (let i = 0; i < 6; i++) await tick();
    t('データベースの口がまだ無い時は記録せず控えたまま', b.notes.length === 0 && b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":1}');
  }
  {
    const b = boot({ auth: true, signedIn: true, answer: () => ({ data: { ok: true } }) });
    b.fire('空のcatch', 'ws:c.boot.3', 'note');
    b.store.su_silent_lock = 'othertab01:' + (NOW - 1000);           /* 別のタブが送っている */
    b.win.SUSilent.flush(); for (let i = 0; i < 4; i++) await tick();
    t('別のタブが送っている間（30秒）は送らず、その印を外さない', b.calls.length === 0 && b.store.su_silent_lock === 'othertab01:' + (NOW - 1000));
    b.store.su_silent_lock = 'othertab01:' + (NOW - 31000);          /* 30秒を過ぎた印 */
    b.win.SUSilent.flush(); for (let i = 0; i < 6; i++) await tick();
    t('30秒を過ぎた別のタブの印なら送る', b.calls.length === 1);
  }
  {
    /* 答えが遅れる便: 20秒ごとに印を立て直し、遅れて届いた成功でも控えから引く（送り直して二重に数えない） */
    let release = null;
    const b = boot({ auth: true, signedIn: true, answer: () => ({}) });
    b.win.SUAuth.client = () => ({
      auth: { getSession: () => Promise.resolve({ data: { session: { x: 1 } } }) },
      rpc: (name, args) => { b.calls.push([name, args]); return new Promise((r) => { release = () => r({ data: { ok: true, kept: args.p_items.length, dropped: 0 } }); }); }
    });
    b.fire('空のcatch', 'ws:c.boot.3', 'note');
    b.win.SUSilent.flush(); for (let i = 0; i < 4; i++) await tick();
    t('答えを待っている間は印を立てている', /^[0-9]+:/.test(b.store.su_silent_lock || ''), b.store);
    b.store.su_silent_lock = String(b.store.su_silent_lock).replace(/:.*/, ':' + (NOW - 25000));   /* 印が古くなりかけた */
    b.timers.filter((x) => x[1] === 20000).forEach((x) => x[0]());   /* 20秒が過ぎた */
    t('20秒たつと印を立て直す（別のタブに送り直させない）', String(b.store.su_silent_lock).endsWith(':' + NOW), b.store);
    b.win.SUSilent.flush(); for (let i = 0; i < 4; i++) await tick();
    t('答えを待つ間は同じタブから送り直さない', b.calls.length === 1, b.calls.length);
    release(); for (let i = 0; i < 6; i++) await tick();
    t('遅れて届いた成功でも控えから引き、印を外す', !('su_silent_q' in b.store) && !('su_silent_lock' in b.store), b.store);
  }
  {
    /* 答えがいつまでも来ない便: 立て直し15回（5分）で諦めて印を外し、次の便で送れる */
    const b = boot({ auth: true, signedIn: true, hang: true, answer: () => ({}) });
    b.fire('空のcatch', 'ws:c.boot.3', 'note');
    b.win.SUSilent.flush(); for (let i = 0; i < 4; i++) await tick();
    for (let k = 0; k < 14; k++) { const ts = b.timers.filter((x) => x[1] === 20000); ts[ts.length - 1][0](); }
    t('5分たつ前は印を外さない', 'su_silent_lock' in b.store, b.store);
    { const ts = b.timers.filter((x) => x[1] === 20000); ts[ts.length - 1][0](); }
    t('5分答えが無ければ控えたまま印を外す', !('su_silent_lock' in b.store) && b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":1}', b.store);
    b.win.SUSilent.flush(); for (let i = 0; i < 4; i++) await tick();
    t('諦めた後は次の便を送る', b.calls.length === 2, b.calls.length);
  }
  {
    const b = boot({});
    b.store.su_silent_q = 'こわれた{';
    b.fire('空のcatch', 'ws:c.boot.3', 'note'); b.runSave();
    t('崩れた控えは捨てて数え直す（例外を外に出さない）', b.store.su_silent_q === '{"2026-12-05|ws|c.boot.3":1}', b.store);
    t('読み込みの15秒後に送る', b.timers.some((x) => x[1] === 15000));
  }

  console.log('\n— 6. 読み込み —');
  {
    const ws = fs.readFileSync(path.join(ROOT, 'work-schedule.html'), 'utf8');
    const iE = ws.indexOf('src="su-errors.js'), iS = ws.indexOf('src="su-silent.js');
    t('ワークスケジュールは su-errors.js の後に su-silent.js を読み込む（まだ配っていない時は確かめない）', iS < 0 || (iE >= 0 && iE < iS), { iE, iS });
  }

  console.log('\n結果: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
  process.exit(fail ? 1 : 0);
})();
