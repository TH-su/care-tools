/* 薬の見守りの「見る点を付ける」処理（su-medwatch-sweep.js・2026-12-15 本人指示）の試験
   実行: node check/unit/med_watch_sweep_test.js
   守ること: med_watch_list(21) → MedWatch.needClassify の行だけ med_watch_classify を1件ずつ（最大20件）。見た変わった行（p_changes）を添える。
     changed の断りは飛ばして次回に付け直す。口が無い・断られた時も例外を外に出さない。同時に2本走らせず、走っている間の呼び出しは終わった後に1回だけ走り直す。途中で alive() が false ならやめる。
   ★データはすべて架空（架空の薬の名前は一般の薬の名前だけ・入居者の情報なし）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 500) : '')); } }

function load() {
  const notes = [];
  const ctx = { Promise, JSON, Object, Array, String, Number, Math };
  ctx.window = ctx;
  ctx.SUErrors = { note: (w) => notes.push(w) };
  vm.createContext(ctx);
  vm.runInContext(read('med-watch-table.js'), ctx);
  vm.runInContext(read('med-watch-calc.js'), ctx);
  vm.runInContext(read('su-medwatch-sweep.js'), ctx);
  return { ctx, notes, S: ctx.SUMedWatchSweep, M: ctx.MedWatch };
}
const row = (id, o) => Object.assign({ id, rid: 'K' + id, name: '見本 甲', room: '101', active: true, on: '2026-12-13', changes: { add: ['ゾルピデム錠5mg 1錠 寝る前'], del: [], chg: [] },
  kinds: ['add'], points: null, version: null, d3: null, d7: null }, o || {});

(async () => {
  {
    const { S, M } = load();
    const calls = [];
    const rows = [row(1), row(2, { points: ['ふらつき', '眠気', '転倒'], version: M.VERSION }), row(3, { changes: { add: [], del: [], chg: [{ from: 'アムロジピン錠2.5mg', to: 'アムロジピン錠5mg' }] } })];
    const rpc = (n, a) => { calls.push({ n, a }); return Promise.resolve(n === 'med_watch_list' ? { ok: true, ver: 1, today: '2026-12-15', rows, can_decide: false } : { ok: true, written: true }); };
    const v = await S.run(rpc, () => true);
    const cl = calls.filter((c) => c.n === 'med_watch_classify');
    t('一覧は p_days 21 で1回だけ読む', calls.filter((c) => c.n === 'med_watch_list').length === 1 && calls[0].a.p_days === 21);
    t('★needClassify の行だけ付ける（付いて版も同じ行は呼ばない）', cl.map((c) => c.a.p_id).join() === '1,3', cl);
    t('★見る点・版・見た変わった行をそのまま渡す', JSON.stringify(cl[0].a) === JSON.stringify({ p_id: 1, p_points: ['ふらつき', '眠気', '転倒'], p_version: M.VERSION, p_changes: rows[0].changes })
      && JSON.stringify(cl[1].a.p_points) === JSON.stringify(['ふらつき', '血圧', '転倒']), cl);
    t('答えに付けた数と一覧（付けた行の見る点は付けた値）', v.ok === true && v.todo === 2 && v.done === 2 && v.data.rows[0].points.join() === 'ふらつき,眠気,転倒');
  }
  {
    const { S } = load();
    const calls = [];
    const rows = Array.from({ length: 25 }, (_, i) => row(i + 1));
    const rpc = (n, a) => { calls.push({ n, a }); return Promise.resolve(n === 'med_watch_list' ? { ok: true, ver: 1, today: '2026-12-15', rows } : { ok: true }); };
    const v = await S.run(rpc);
    t('★1回に付けるのは20件まで', calls.filter((c) => c.n === 'med_watch_classify').length === 20 && v.todo === 20);
  }
  {
    const { S, notes } = load();
    const calls = [];
    const rpc = (n, a) => { calls.push({ n, a }); return Promise.resolve(n === 'med_watch_list' ? { ok: true, ver: 1, today: '2026-12-15', rows: [row(1), row(2)] } : (a.p_id === 1 ? { ok: false, error: 'changed' } : { ok: true })); };
    const v = await S.run(rpc);
    t('changed の断りは飛ばして次へ（文に残さない）', v.ok && v.done === 1 && calls.filter((c) => c.n === 'med_watch_classify').length === 2 && notes.length === 0, notes);
  }
  {
    /* 統合 0224: この画面の表より新しい版で付けた行がある時は oldversion で断られる。残りも同じ答えなので、その回は付けずに終える（2026-12-16） */
    const { S, notes } = load();
    const calls = [];
    const rpc = (n, a) => { calls.push({ n, a }); return Promise.resolve(n === 'med_watch_list' ? { ok: true, ver: 1, today: '2026-12-15', rows: [row(1), row(2), row(3)] } : { ok: false, error: 'oldversion' }); };
    const v = await S.run(rpc);
    t('oldversion の断りを受けたら、その回の残りは付けずに終える（文に残さない・例外なし）', v.ok && v.done === 0 && calls.filter((c) => c.n === 'med_watch_classify').length === 1 && notes.length === 0, { calls: calls.length, notes });
  }
  {
    const { S } = load();
    let alive = true; const calls = [];
    const rpc = (n, a) => { calls.push({ n }); if (n === 'med_watch_classify') alive = false; return Promise.resolve(n === 'med_watch_list' ? { ok: true, ver: 1, today: '2026-12-15', rows: [row(1), row(2), row(3)] } : { ok: true }); };
    await S.run(rpc, () => alive);
    t('alive() が false になったら途中でやめる（用途が変わった時）', calls.filter((c) => c.n === 'med_watch_classify').length === 1);
  }
  {
    const { S } = load();
    const v = await S.run(() => Promise.reject({ code: 'PGRST202' }));
    t('口が無い時は { ok:false, none:true }（例外を外に出さない）', v.ok === false && v.none === true);
    const v2 = await S.run(() => Promise.resolve({ ok: true, ver: 2, rows: [] }));
    t('形の違う一覧は付けない', v2.ok === false);
    const v3 = await S.run(() => { throw new Error('x'); });
    t('呼び出しが投げても外に出さない', v3.ok === false);
  }
  {
    /* 走っている間の呼び出し（2026-12-15 の審査で「同じ約束を返す」から「終わったらもう1回」へ改めた） */
    const { S } = load();
    let n = 0;
    const waits = [], cls = [];
    const rpc = (name, a) => {
      if (name === 'med_watch_list') { n++; return new Promise((r) => { waits.push(r); }); }
      cls.push(a.p_id); return Promise.resolve({ ok: true });
    };
    let alive1 = true;
    const lists = [];
    const p1 = S.run(rpc, () => alive1, (d) => lists.push('1:' + d.rows.length));
    const p2 = S.run(rpc, () => true, (d) => lists.push('2:' + d.rows.length));
    const p3 = S.run(rpc, () => true, (d) => lists.push('3:' + d.rows.length));
    await new Promise((r) => setImmediate(r));
    t('★走っている間は一覧を読み直さない（1本だけ）', n === 1 && waits.length === 1);
    t('走っている間の2回目・3回目は同じ走り直しの約束', p2 === p3 && p1 !== p2);
    waits[0]({ ok: true, ver: 1, today: '2026-12-15', rows: [row(1), row(2)] });
    const v1 = await p1;
    t('★先の回は後の呼び出しで途中で止まらない（2件とも付ける）', v1.ok === true && v1.done === 2 && cls.join() === '1,2', { v1, cls });
    await new Promise((r) => setImmediate(r));
    t('★終わった後に1回だけ走り直す（一覧の2回目）', n === 2 && waits.length === 2);
    waits[1]({ ok: true, ver: 1, today: '2026-12-15', rows: [row(5)] });
    const v2 = await p2;
    t('走り直しの答えを返し、最後の呼び出しの onList を使う', v2.ok === true && v2.done === 1 && lists.join() === '1:2,3:1', { v2, lists });
    await new Promise((r) => setImmediate(r));
    t('走り直しの後はもう走らない', n === 2);
  }
  {
    const { S } = load();
    const order = [];
    const rpc = (name) => {
      if (name === 'med_watch_list') return Promise.resolve({ ok: true, ver: 1, today: '2026-12-15', rows: [row(1)] });
      order.push('classify'); return new Promise((r) => setTimeout(() => r({ ok: true }), 5));
    };
    await S.run(rpc, () => true, () => order.push('onList'));
    t('★onList は一覧を読めたらすぐ（見る点を付け終えるのを待たない）', order.join() === 'onList,classify', order);
    const r2 = await S.run(rpc, () => true, () => { throw new Error('x'); });
    t('onList が投げても止まらない', r2.ok === true && r2.done === 1);
    const r3 = await S.run((name) => name === 'med_watch_list' ? Promise.resolve({ ok: true, ver: 1, today: '2026-12-15', rows: [row(1, { on: '2026-12-01' })] }) : Promise.resolve({ ok: true }), () => true);
    t('★確定した日が今日−9日より前の行は付けない（帯に出ない）', r3.ok === true && r3.todo === 0);
  }
  const code = read('su-medwatch-sweep.js').replace(/\/\*[\s\S]*?\*\//g, '');
  t('端末に保存しない・console を使わない', !/localStorage|sessionStorage|indexedDB|console\./.test(code));
  t('公開するファイルに入っている（.gitignore）', /^!\/su-medwatch-sweep\.js$/m.test(read('.gitignore')));

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
