/* check/shift_direct_e2e.mjs — シフト作成：確定版（予定）を直接直しても、編集用タブの中身が変わらないことの通し試験（2026-12-30 本人指示）
 *   node check/shift_direct_e2e.mjs [--root <画面の置き場>]（書かなければこのリポジトリ）
 * 本物の Chromium で shift-app.html を開き（外へは通信しない・同期先なし・架空の職員2名だけ）、
 *   1 確定版を直しても、編集用タブ（確定に使ったタブ・後から作ったタブ）は、開く・行き来する・読み直す・「元に戻す」で1字も変わらない。
 *     編集用の説明に「入れていないマスの数」だけが出る
 *   2 確定を押すと、確定版の直しを全部並べて聞く。「編集用のままにする」→ 編集用は変わらず、確定版が編集用の内容になる（前の予定は控えに残る）
 *   3 「確定版の直しを入れる」→ 人が選んだ時だけ編集用へ入り、確定版にも残る。ほかの編集用タブは変わらない
 *   4 窓を選ばずに閉じると、確定しない・どちらも変わらない
 *   5 確定版を直していない時は、今までどおり1回の確かめで確定できる
 *   6 「編集用のままにする」を選んでから確定をやめた時は、編集用へ何も書かず（見た印も）、もう一度押すと、もう一度聞く
 *   7 確定版に手で入れたタイミーの数が、その日の人数から決まる数と同じでも、聞かずに消さない
 *   8 確定版で職員を直してタイミーの数が自動で変わった時も、編集用は開いても変わらない。「確定版の直しを入れる」で確定版と同じになる
 *   9 手で入れたタイミーの数と同じ日に、デイの人数に関係ない職員の直しがあっても、タイミーの数を聞かずに消さない
 * を確かめる。編集用タブは編集の履歴でもあるので、確定版の直しを編集用へ自動では入れない（.claude/rules/shift.md）。
 * 画面は別の正本から配るので、落ちた時は正本（src/ui/app.js の askDirectClash_・loadMonth・applySnap）を直す。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = parseArgs(process.argv.slice(2));
const ROOT = args.root ? path.resolve(String(args.root)) : path.join(HERE, '..');
const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };

const srv = await startServer(ROOT);
const browser = await chromium.launch();

async function openPage() {
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const pg = await ctx.newPage(), errs = [];
  pg.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  await pg.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());   /* 外へは出ない */
  await pg.goto(srv.url + '/shift-app.html');
  await pg.waitForFunction(() => window.ShiftApp && window.ShiftApp.sched, null, { timeout: 20000 });
  return { pg, errs, close: () => ctx.close() };
}

async function boot(timee) {
  const o = await openPage(), pg = o.pg;
  await pg.evaluate((timee) => {
    const a = ShiftApp, S = ShiftStore;
    S.editMode = true; a.setEditModeUI_(true);
    a.addStaff({ id: 's_a', name: '見本 一郎', group: 'day', mainDivision: '施設', status: 'active' });
    a.addStaff({ id: 's_b', name: '見本 花子', group: 'day', mainDivision: '施設', status: 'active' });
    if (timee) {   /* 通所の職員1名と、タイミーの枠（その日の人数から数が決まる行） */
      a.addStaff({ id: 's_d', name: '見本 通子', group: 'day', mainDivision: '通所', status: 'active' });
      a.addStaff({ id: 's_t', name: 'タイミー介', group: 'day', mainDivision: '通所', status: 'active' });
    }
    a.reloadFromStore ? a.reloadFromStore() : a.loadMonth();
    window.__w = (sid, day, v) => { a.writeCells([{ sid: sid, day: day, isMain: true, div: a.findMonthStaff_(sid).mainDivision }], v); };
    window.__raw = (layer) => JSON.stringify(a.getSched(layer));
    window.__cells = (layer) => JSON.stringify(a.getSched(layer).cells);
    window.__dlg = () => { const d = document.getElementById('dlgConfirm'); return d.open ? { title: document.getElementById('dlgConfirmTitle').textContent, msg: document.getElementById('dlgConfirmMsg').textContent, yes: document.getElementById('dlgConfirmYes').textContent, no: document.getElementById('dlgConfirmNo').textContent } : null; };
  }, !!timee);
  o.w = (sid, day, v) => pg.evaluate(([s, d, x]) => __w(s, d, x), [sid, day, v]);
  o.raw = (l) => pg.evaluate((x) => __raw(x), l);
  o.cells = (l) => pg.evaluate((x) => JSON.parse(__cells(x)), l);
  o.dlg = () => pg.evaluate(() => __dlg());
  /* 窓に並ぶマスの月は、画面が開いている月（試験を回す日で変わる。12月と決め打ちにすると月が変わった日から落ちる） */
  o.mo = await pg.evaluate(() => Number(String(ShiftApp.ym).slice(5)));
  o.go = (l) => pg.evaluate((x) => ShiftApp.gotoLayer(x), l);
  o.yes = async () => { await pg.click('#dlgConfirmYes', { timeout: 2000 }); await pg.waitForTimeout(80); };
  o.no = async () => { await pg.click('#dlgConfirmNo', { timeout: 2000 }); await pg.waitForTimeout(80); };
  o.mk = async (label) => { await pg.evaluate((x) => ShiftApp.createDraftAs_(x), label); return pg.evaluate(() => ShiftApp.layer.slice(6)); };
  o.stamp = () => pg.evaluate(() => document.getElementById('confirmStamp').textContent);
  /* 確定を押し、窓が出るまで待つ */
  o.confirm = async (id) => { await pg.evaluate((x) => ShiftApp.confirmDraft(x), id); await pg.waitForFunction(() => document.getElementById('dlgConfirm').open, null, { timeout: 12000 }); };
  /* 最初の確定まで: 予定に入力 → 編集用「予定(初期)」を作って確定 → 編集用「勤務変更」を作る */
  o.setup = async () => {
    await o.w('s_a', 1, '早'); await o.w('s_a', 2, '日1'); await o.w('s_b', 1, '日2');
    const d1 = await o.mk('予定(初期)');
    await o.confirm(d1); let g = 0; while (await o.dlg() && g++ < 5) await o.yes();
    const d2 = await o.mk('勤務変更');
    await o.w('s_b', 5, '早');            /* 編集用だけの直し */
    await o.go('plan');
    return { d1, d2 };
  };
  return o;
}

/* 1. 確定版を直接直しても、編集用タブ（確定に使ったタブ・後から作ったタブ）は1字も変わらない */
await (async () => { let o;
try {
  o = await boot(); const { d1, d2 } = await o.setup();
  const b1 = await o.raw('draft:' + d1), b2 = await o.raw('draft:' + d2);
  await o.w('s_a', 1, '日1');            /* 確定版の直し（変更） */
  await o.w('s_a', 3, '早');             /* 確定版の直し（追加） */
  await o.w('s_b', 1, '');               /* 確定版の直し（消す） */
  t('1-0 確定版は直っている', JSON.stringify((await o.cells('plan')).s_a) === JSON.stringify({ 1: '日1', 2: '日1', 3: '早' }), await o.cells('plan'));
  await o.go('draft:' + d1); await o.pg.waitForTimeout(100);
  t('1-1 確定に使った編集用タブを開いても、中身（控えの全文）が変わらない', (await o.raw('draft:' + d1)) === b1, await o.cells('draft:' + d1));
  const st1 = await o.stamp();
  t('1-2 開いた編集用タブに「まだ入っていない 3マス」と知らせる', /確定版で直した 3マスは、この編集用には入れていません。確定を押した時に、どちらを残すか選べます/.test(st1), st1);
  await o.go('draft:' + d2); await o.pg.waitForTimeout(100);
  t('1-3 後から作った編集用タブを開いても、中身が変わらない', (await o.raw('draft:' + d2)) === b2, await o.cells('draft:' + d2));
  await o.go('plan'); await o.go('draft:' + d1); await o.go('draft:' + d2); await o.go('plan');
  await o.pg.evaluate(() => ShiftApp.reloadFromStore());
  t('1-4 行き来・読み直しを繰り返しても、2つの編集用タブは変わらない', (await o.raw('draft:' + d1)) === b1 && (await o.raw('draft:' + d2)) === b2);
  /* 編集用タブで自分の直しをして「元に戻す」: 確定版の直しは入らない */
  await o.go('draft:' + d2); await o.w('s_b', 6, '日1');
  await o.pg.evaluate(() => ShiftApp.undo()); await o.pg.waitForTimeout(100);
  t('1-5 編集用タブで「元に戻す」を押しても、確定版の直しは入らない（自分の直しだけ戻る）', JSON.stringify(await o.cells('draft:' + d2)) === JSON.stringify(JSON.parse(b2).cells), await o.cells('draft:' + d2));
  t('1-6 画面のエラー 0', o.errs.length === 0, o.errs);
  await o.close();
} catch (e) { t('場面が最後まで進まない（1〜5）', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

/* 2. 確定を押した時は、確定版の直しを全部並べて聞く。「編集用のままにする」→ 編集用は変わらず、確定版が編集用の内容になる */
await (async () => { let o;
try {
  o = await boot(); const { d1, d2 } = await o.setup();
  await o.w('s_a', 1, '日1'); await o.w('s_a', 3, '早');
  const b2 = await o.cells('draft:' + d2);
  await o.go('draft:' + d2); await o.confirm(d2);
  let d = await o.dlg();
  t('2-1 確定の前に、確定版の直し 2マスを並べて聞く', !!d && d.title === '確定した後に、確定版でも直したマスがあります' && /確定版で直した 2マス/.test(d.msg) && d.msg.includes('・見本 一郎 ' + o.mo + '/1：確定版「日1」／編集用「早」') && d.msg.includes('・見本 一郎 ' + o.mo + '/3：確定版「早」／編集用「空」') && d.msg.split('\n').length === 3, d);
  t('2-2 ボタンは「確定版の直しを入れる」「編集用のままにする」', !!d && d.yes === '確定版の直しを入れる' && d.no === '編集用のままにする', d);
  t('2-3 聞いている間、編集用は変わっていない', JSON.stringify(await o.cells('draft:' + d2)) === JSON.stringify(b2));
  await o.no(); d = await o.dlg();
  t('2-4 続けて、いつもの確定の確かめが出る', !!d && d.title === '編集用を確定', d);
  await o.yes(); let g = 0; while (await o.dlg() && g++ < 5) await o.yes();
  t('2-5 編集用のマスは変わらない', JSON.stringify(await o.cells('draft:' + d2)) === JSON.stringify(b2), await o.cells('draft:' + d2));
  t('2-6 確定版は編集用の内容になる', JSON.stringify(await o.cells('plan')) === JSON.stringify(b2), await o.cells('plan'));
  const drafts = await o.pg.evaluate(() => ShiftApp.getDrafts().map((x) => x.label + (x.auto ? '*' : '')));
  t('2-7 確定前の予定は「確定前（自動退避）」に残る', drafts.some((x) => /\*$/.test(x)), drafts);
  t('2-8 画面のエラー 0', o.errs.length === 0, o.errs);
  await o.close();
} catch (e) { t('場面が最後まで進まない（1〜5）', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

/* 3. 「確定版の直しを入れる」→ 人が選んだ時だけ編集用へ入り、確定版にも残る。編集用だけの直しも残る */
await (async () => { let o;
try {
  o = await boot(); const { d1, d2 } = await o.setup();
  await o.w('s_a', 1, '日1'); await o.w('s_a', 3, '早');
  await o.go('draft:' + d2); await o.confirm(d2);
  await o.yes(); let d = await o.dlg();
  t('3-1 選んだ後に確定の確かめが出る', !!d && d.title === '編集用を確定', d);
  t('3-2 確かめの文に「入っていません」の残りが出ない', !!d && !/入っていません|違うマスが/.test(d.msg), d);
  await o.yes(); let g = 0; while (await o.dlg() && g++ < 5) await o.yes();
  const want = { s_a: { 1: '日1', 2: '日1', 3: '早' }, s_b: { 1: '日2', 5: '早' } };
  t('3-3 確定版に、確定版の直しと編集用だけの直しの両方が残る', JSON.stringify(await o.cells('plan')) === JSON.stringify(want), await o.cells('plan'));
  t('3-4 確定に使った編集用にも入る（人が選んだ時だけ）', JSON.stringify(await o.cells('draft:' + d2)) === JSON.stringify(want), await o.cells('draft:' + d2));
  t('3-5 もう1つの編集用タブ（予定(初期)）は確定した時のまま', JSON.stringify(await o.cells('draft:' + d1)) === JSON.stringify({ s_a: { 1: '早', 2: '日1' }, s_b: { 1: '日2' } }), await o.cells('draft:' + d1));
  t('3-6 画面のエラー 0', o.errs.length === 0, o.errs);
  await o.close();
} catch (e) { t('場面が最後まで進まない（1〜5）', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

/* 4. 窓を選ばずに閉じた（Esc）時は、確定しない・編集用も確定版も変わらない */
await (async () => { let o;
try {
  o = await boot(); const { d1, d2 } = await o.setup();
  await o.w('s_a', 1, '日1');
  const bp = await o.raw('plan'), b2 = await o.raw('draft:' + d2);
  await o.go('draft:' + d2); await o.confirm(d2);
  await o.pg.keyboard.press('Escape'); await o.pg.waitForTimeout(150);
  t('4-1 Esc で閉じると確定の確かめへ進まない', (await o.dlg()) === null, await o.dlg());
  t('4-2 確定版・編集用とも変わらない', (await o.raw('plan')) === bp && (await o.raw('draft:' + d2)) === b2);
  await o.close();
} catch (e) { t('場面が最後まで進まない（1〜5）', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

/* 5. 確定版を直していない時は、今までどおり1回の確かめで確定できる */
await (async () => { let o;
try {
  o = await boot(); const { d1, d2 } = await o.setup();
  await o.go('draft:' + d2); await o.confirm(d2);
  const d = await o.dlg();
  t('5-1 確定版の直しが無ければ、聞かずに確定の確かめが出る', !!d && d.title === '編集用を確定', d);
  await o.close();
} catch (e) { t('場面が最後まで進まない（1〜5）', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

/* 6. 「編集用のままにする」→ 続く確定の確かめをやめる → 編集用は控えの全文が変わらず、もう一度押すと、もう一度聞く */
await (async () => { let o;
try {
  o = await boot(); const { d1, d2 } = await o.setup();
  await o.w('s_a', 1, '日1'); await o.w('s_a', 3, '早');
  const bp = await o.raw('plan'), b2 = await o.raw('draft:' + d2);
  await o.go('draft:' + d2); await o.confirm(d2); await o.no();
  let d = await o.dlg();
  t('6-1 選んだ後に確定の確かめが出て、同じマスを二度は並べない', !!d && d.title === '編集用を確定' && !/入っていません/.test(d.msg), d);
  await o.no();
  t('6-2 確定をやめると、確定版も編集用も（見た印を含めて）1字も変わらない', (await o.raw('plan')) === bp && (await o.raw('draft:' + d2)) === b2);
  t('6-3 編集用の説明に「入れていない 2マス」が残る', /確定版で直した 2マスは、この編集用には入れていません/.test(await o.stamp()), await o.stamp());
  await o.confirm(d2); d = await o.dlg();
  t('6-4 もう一度確定を押すと、もう一度聞く', !!d && d.title === '確定した後に、確定版でも直したマスがあります' && /確定版で直した 2マス/.test(d.msg), d);
  await o.pg.keyboard.press('Escape'); await o.pg.waitForTimeout(100);
  await o.go('plan'); await o.go('draft:' + d2);
  t('6-5 タブを行き来しても、説明の数は消えない', /確定版で直した 2マスは/.test(await o.stamp()), await o.stamp());
  t('6-6 画面のエラー 0', o.errs.length === 0, o.errs);
  await o.close();
} catch (e) { t('場面6が最後まで進まない', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

/* 7. 確定版に手で入れたタイミーの数（その日の人数から決まる数と同じ値）を、聞かずに消さない */
await (async () => { let o;
try {
  o = await boot(true);
  await o.w('s_d', 1, '日1');
  const d1 = await o.mk('予定(初期)');
  await o.confirm(d1); let g = 0; while (await o.dlg() && g++ < 5) await o.yes();
  await o.go('plan');
  const auto = await o.pg.evaluate(() => { const x = ShiftApp.timeeAutoOf_(ShiftApp.getSched('plan'), 5); return x[Object.keys(x)[0]] || ''; });
  t('7-0 5日のタイミーの数は、人数から決まる数がある（試験の前提）', auto !== '', auto);
  await o.w('s_t', 5, auto);           /* 空のマスに、手で同じ数を入れる */
  t('7-1 確定版に入っている', ((await o.cells('plan')).s_t || {})[5] === auto, await o.cells('plan'));
  const b1 = await o.raw('draft:' + d1);
  await o.go('draft:' + d1);
  t('7-2 編集用を開いても変わらず、説明に 1マスと出る', (await o.raw('draft:' + d1)) === b1 && /確定版で直した 1マスは/.test(await o.stamp()), await o.stamp());
  await o.confirm(d1); let d = await o.dlg();
  t('7-3 確定の前に、タイミーの数のマスを並べて聞く', !!d && d.title === '確定した後に、確定版でも直したマスがあります' && /確定版で直した 1マス/.test(d.msg) && d.msg.includes('・タイミー介 ' + o.mo + '/5：確定版「' + auto + '」／編集用「空」') && d.msg.split('\n').length === 2, d);
  await o.yes(); g = 0; while (await o.dlg() && g++ < 5) await o.yes();
  t('7-4 「確定版の直しを入れる」で、確定版の数が残る', ((await o.cells('plan')).s_t || {})[5] === auto, await o.cells('plan'));
  t('7-5 画面のエラー 0', o.errs.length === 0, o.errs);
  await o.close();
} catch (e) { t('場面7が最後まで進まない', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

/* 8. 確定版で職員を直してタイミーの数が自動で変わった時: 編集用は開いても変わらない。聞くのは人が直したマスだけ。入れると確定版と同じになる */
await (async () => { let o;
try {
  o = await boot(true);
  await o.w('s_d', 1, '日1'); await o.w('s_d', 2, '日1');
  const d1 = await o.mk('予定(初期)');
  await o.confirm(d1); let g = 0; while (await o.dlg() && g++ < 5) await o.yes();
  await o.go('plan');
  const b1 = await o.raw('draft:' + d1);
  await o.w('s_d', 2, '休'); await o.w('s_d', 3, '日1');     /* 人の直し 2マス（タイミーの数は自動で変わる） */
  const planCells = JSON.stringify(await o.cells('plan'));
  await o.go('draft:' + d1); await o.pg.waitForTimeout(100);
  t('8-1 編集用を開いても、タイミーの数を含めて変わらない', (await o.raw('draft:' + d1)) === b1, await o.cells('draft:' + d1));
  t('8-2 説明の数は人が直した 2マスだけ（自動のタイミーの数は数えない）', /確定版で直した 2マスは/.test(await o.stamp()), await o.stamp());
  await o.confirm(d1); let d = await o.dlg();
  t('8-3 窓に並ぶのも人が直した 2マスだけ', !!d && /確定版で直した 2マス/.test(d.msg) && !/タイミー介/.test(d.msg), d);
  await o.yes(); g = 0; while (await o.dlg() && g++ < 5) await o.yes();
  t('8-4 「確定版の直しを入れる」の後、確定版は直す前の確定版と同じ（タイミーの数も）', JSON.stringify(await o.cells('plan')) === planCells, [planCells, await o.cells('plan')]);
  t('8-5 画面のエラー 0', o.errs.length === 0, o.errs);
  await o.close();
} catch (e) { t('場面8が最後まで進まない', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

/* 9. 確定版の同じ日に「手で入れたタイミーの数（人数から決まる数と同じ値）」と「デイの人数に数えない職員の直し」がある時も、数のマスを聞く */
await (async () => { let o;
try {
  o = await boot(true);
  await o.w('s_d', 1, '日1');
  const d1 = await o.mk('予定(初期)');
  await o.confirm(d1); let g = 0; while (await o.dlg() && g++ < 5) await o.yes();
  await o.go('plan');
  const auto = await o.pg.evaluate(() => { const x = ShiftApp.timeeAutoOf_(ShiftApp.getSched('plan'), 5); return x[Object.keys(x)[0]] || ''; });
  await o.w('s_t', 5, auto);          /* 手で入れた数（デイの人数は変わらない） */
  await o.w('s_b', 5, '早');          /* 同じ日の、施設の職員の直し（デイの人数に数えない） */
  await o.go('draft:' + d1);
  t('9-1 説明に 2マスと出る（タイミーの数も数える）', /確定版で直した 2マスは/.test(await o.stamp()), await o.stamp());
  await o.confirm(d1); const d = await o.dlg();
  t('9-2 窓に、職員のマスとタイミーの数のマスの両方が並ぶ', !!d && d.title === '確定した後に、確定版でも直したマスがあります' && /確定版で直した 2マス/.test(d.msg) && d.msg.includes('・タイミー介 ' + o.mo + '/5：確定版「' + auto + '」／編集用「空」') && d.msg.includes('・見本 花子 ' + o.mo + '/5：確定版「早」／編集用「空」') && d.msg.split('\n').length === 3, d);
  await o.yes(); g = 0; while (await o.dlg() && g++ < 5) await o.yes();
  const p = await o.cells('plan');
  t('9-3 「確定版の直しを入れる」で、どちらも確定版に残る', (p.s_t || {})[5] === auto && (p.s_b || {})[5] === '早', p);
  t('9-4 画面のエラー 0', o.errs.length === 0, o.errs);
  await o.close();
} catch (e) { t('場面9が最後まで進まない', false, String(e).split('\n')[0]); try { await o.close(); } catch (e2) {} }
})();

await browser.close();
await srv.close();
console.log('\nシフト作成：確定版の直しを編集用へ入れない … 合格 ' + pass + '・不合格 ' + fail);
process.exit(fail ? 1 : 0);
