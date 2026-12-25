/* check/ws_task_ctx_e2e.mjs — ワークスケジュール: 枠の右クリックのメニュー（2026-12-25 本人指示）
 *
 *   node check/ws_task_ctx_e2e.mjs [--html <確かめる work-schedule.html>] [--shot <メニューの絵の保存先.png>]
 *
 * 本物のブラウザで盤面を開き、枠を右クリックして、メニューの各項目が今あるボタンと同じ結果になることを通す。
 *   1 右クリックでメニューが出る・その枠だけが選ばれる・編集の窓は開かない・実施チェックは変わらない
 *   2 Esc・外側の押下で閉じる。左クリックの選択と、続けて2回押して編集の窓を開く動きは今までどおり
 *   3 同じ列の2枚を選んで右クリック → グループ化固定 → 同じグループの枠を選択 → グループ化解除（サーバーへ届く）
 *   4 複製（未配置トレイへ1枚）・取り消し1回で戻る
 *   5 コピー → 貼り付け（支援以外は未配置トレイへ・1回の取り消しで戻る／同じ方の同じ時刻の支援も貼れる）
 *   8b 複製・貼り付けで足した支援は、読み込み直しても1枚にまとめられて消えない
 *   6 未配置トレイの枠の右クリック（グループの項目は出ない・編集の窓は開かない）・トレイの空いた所の右クリックで貼り付け
 *   7 未配置トレイへ戻す・消去（確かめの窓の後に消え、サーバーからも消える）
 *   8 Mac の Ctrl+クリック・指の長押しの直後・編集の窓が出ている間はメニューを出さない
 *   9 印刷の紙にはメニューが出ない・現場の端末ではメニューを出さない
 * 通信は全部偽物・データは全部架空。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import * as F from './fixtures/flow.mjs';
import { seed as wsSeed } from './fixtures/work-schedule.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const HTML = fs.readFileSync(args.html ? path.resolve(args.html) : path.join(repoDir, 'work-schedule.html'), 'utf8');

const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 900))); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 30000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) return null;
    await sleep(200);
  }
}
const ymd = (n) => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const TODAY = ymd(0), KEY = 'wsday_' + TODAY;

const care = F.careDb(), sd = wsSeed(), seedKv = { care_schedule_v2: care, ws_weekly_master_v1: F.wsMaster(care) };
for (const k of Object.keys(sd)) if (k === 'staff' || k.startsWith('sched:')) seedKv[k] = sd[k];
/* 今日の曜日に、列へ自動で入る訪問を3つ足す（架空の方） */
const DOW = (new Date(TODAY + 'T00:00:00Z').getUTCDay() + 6) % 7;
[['架空 花子', '10:00', '10:30'], ['見本 花子', '10:40', '11:10'], ['試験 花子', '13:00', '13:30']].forEach(([n, st, en], i) => {
  care.residents.find((r) => r.name === n).events.push({ id: 'ctx' + i, dayOfWeek: DOW, serviceType: 'visit', category: '身体０１', startTime: st, endTime: en, detail: '更衣介助', notes: '', units: 0, bathing: false });
});
seedKv.ws_weekly_master_v1 = F.wsMaster(care);
const kv = F.createKv(JSON.parse(JSON.stringify(seedKv))), master = F.createMaster();
const dayOf = () => { const e = kv.kv.get(KEY); return e ? e.data : null; };
const taskOf = (id) => ((dayOf() || {}).tasks || []).find((x) => x.id === id) || null;

const srv = await startServer(repoDir);
const browser = await chromium.launch();
const errors = [];
async function open(role) {
  const context = await browser.newContext({ deviceScaleFactor: args.shot ? 2 : 1, viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  await context.addInitScript(({ s }) => {
    try {
      if (localStorage.getItem('__seeded') === '1') return;
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
      localStorage.setItem('__seeded', '1');
    } catch (e) { /* 控えが使えない時は何もしない */ }
  }, { s: F.storage(role) });
  const gas = (respond) => (route) => {
    const req = route.request();
    let b = {};
    try { b = req.method() === 'GET' ? Object.fromEntries(new URL(req.url()).searchParams) : JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(b)) });
  };
  const sb = F.supabase({ sb: [] }, role);
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url + '/')) {
      const p = u.slice(srv.url.length).split('?')[0];
      if (p === '/work-schedule.html') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML });
      if (p === '/su-backend.json') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(F.FLAGS_OFF) });
      return route.continue();
    }
    if (u.startsWith(F.MASTER_URL)) return gas(master.respond)(route);
    if (u.startsWith(F.SYNC_URL)) return gas(kv.respond)(route);
    if (u.startsWith(F.SB + '/')) return sb(route);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(role + ': ' + String(e && e.message).slice(0, 300)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(role + ' console: ' + m.text().slice(0, 300)); });
  await page.goto(srv.url + '/work-schedule.html', { waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => document.querySelectorAll('#board .b-task').length > 0).catch(() => false), 25000);
  return page;
}

try {
  const P = await open('office');
  t('今日の盤面ができて、サーバーに届く', await waitFor(() => dayOf() && dayOf().tasks.length > 0));
  await sleep(3500);

  const S = {
    menu: () => P.evaluate(() => { const m = document.getElementById('taskCtxMenu'); return m ? Array.from(m.querySelectorAll('.tctx-it')).map((b) => (b.disabled ? '×' : '') + b.getAttribute('data-k')) : null; }),
    sel: () => P.evaluate(() => Array.from(document.querySelectorAll('#board .b-task.selected')).map((e) => e.getAttribute('data-id')).sort()),
    grouped: () => P.evaluate(() => Array.from(document.querySelectorAll('#board .b-task.grouped')).map((e) => e.getAttribute('data-id')).sort()),
    trayN: () => P.evaluate(() => document.querySelectorAll('#trayItems .chip').length),
    boardN: () => P.evaluate(() => document.querySelectorAll('#board .b-task').length),
    editor: () => P.evaluate(() => !!document.querySelector('#mEdit.on')),
    toast: () => P.evaluate(() => { const x = document.getElementById('toast'); return x && /\bon\b/.test(x.className) ? x.textContent : ''; }),
    closeEditor: () => P.evaluate(() => { const b = document.querySelector('#mEdit.on .modal-close, #mEdit.on [data-close]'); if (b) b.click(); else { document.querySelectorAll('.modal.on, .modal-bg.on').forEach((e) => e.classList.remove('on')); } }),
  };
  const box = (id) => P.evaluate((i) => { const e = document.querySelector('#board .b-task[data-id="' + i + '"]'); if (!e) return null; e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + Math.min(12, r.width / 2), y: r.top + Math.min(6, r.height / 2), w: r.width, h: r.height }; }, id);
  const click = async (id, o) => { const b = await box(id); await P.mouse.move(b.x, b.y); if (o && o.mod) await P.keyboard.down(o.mod); await P.mouse.down({ button: (o && o.button) || 'left' }); await P.mouse.up({ button: (o && o.button) || 'left' }); if (o && o.mod) await P.keyboard.up(o.mod); await sleep(120); };
  const rclick = (id) => click(id, { button: 'right' });
  const pick = async (k) => { await P.click('#taskCtxMenu .tctx-it[data-k="' + k + '"]'); await sleep(250); };

  /* 列に置かれた支援 a と、同じ職員の列の別の枠 b（種類は問わない）、別の支援以外の枠 fac を選ぶ */
  const day0 = dayOf();
  const tall = (x) => x.staffId && x.end - x.start >= 20;
  const a = day0.tasks.filter((x) => tall(x) && x.kind === 'care').find((x) => day0.tasks.some((y) => y.id !== x.id && tall(y) && y.staffId === x.staffId));
  t('材料: 列に置かれた支援と、同じ列の別の枠がある', !!a, day0.tasks.map((x) => [x.kind, x.staffId, x.start, x.end]));
  const b = day0.tasks.find((y) => y.id !== a.id && tall(y) && y.staffId === a.staffId);
  const fac = day0.tasks.find((x) => tall(x) && x.kind !== 'care' && x.id !== b.id && x.end - x.start >= 30);
  t('材料: 列に置かれた支援以外の枠がある', !!fac);

  console.log('\n— 1 右クリックでメニューが出る —');
  const checks0 = JSON.stringify(day0.tasks.map((x) => [x.id, x.checks, x.done]));
  await rclick(a.id);
  const m1 = await S.menu();
  t('メニューが出る（1枚: 編集・グループ化固定は押せない・複製・コピー・貼り付けは押せない・未配置へ戻す・消去・選択を解除）', JSON.stringify(m1) === JSON.stringify(['edit', '×group', '×ungroup', 'dup', 'copy', '×paste', 'unassign', 'del', 'clear']), m1);
  t('右クリックした枠だけが選ばれる', JSON.stringify(await S.sel()) === JSON.stringify([a.id]), await S.sel());
  t('編集の窓は開かない', !(await S.editor()));
  t('メニューは画面の中に収まる', await P.evaluate(() => { const r = document.getElementById('taskCtxMenu').getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.width > 150; }));
  /* 実施チェックの上の右クリックでも反転しない */
  const cb = await P.evaluate(() => { const e = document.querySelector('#board .b-task .t-cb'); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  if (cb) { await P.mouse.move(cb.x, cb.y); await P.mouse.down({ button: 'right' }); await P.mouse.up({ button: 'right' }); await sleep(3500); }
  t('実施チェックの上を右クリックしても、チェック・実施の印は変わらない', JSON.stringify(dayOf().tasks.map((x) => [x.id, x.checks, x.done])) === checks0, cb);

  console.log('\n— 2 閉じ方と、今までの左クリック —');
  await rclick(a.id); await P.keyboard.press('Escape'); await sleep(100);
  t('Esc で閉じる', (await S.menu()) === null);
  await rclick(a.id); await P.mouse.click(5, 300); await sleep(150);
  t('外側の押下で閉じる', (await S.menu()) === null);
  await sleep(600);
  await click(b.id);
  t('左クリックの選択は今までどおり', JSON.stringify(await S.sel()) === JSON.stringify([b.id]), await S.sel());
  await sleep(600);
  await rclick(a.id); await sleep(100); await rclick(a.id); await sleep(200);
  t('続けて2回右クリックしても編集の窓は開かない', !(await S.editor()) && (await S.menu()) !== null);
  await P.keyboard.press('Escape'); await sleep(600);
  await click(a.id); await sleep(60); await click(a.id); await sleep(400);
  t('続けて2回の左クリックで編集の窓が開く（今までどおり）', await S.editor());
  await rclick(b.id);
  t('編集の窓が出ている間は、メニューを出さない', (await S.menu()) === null);
  await S.closeEditor(); await sleep(700);

  console.log('\n— 3 グループ化固定・同じグループの枠を選択・グループ化解除 —');
  await P.mouse.click(5, 300); await sleep(500);
  await click(a.id); await sleep(500); await click(b.id, { mod: 'Control' }); await sleep(300);
  t('2枚を選べる', JSON.stringify(await S.sel()) === JSON.stringify([a.id, b.id].sort()), await S.sel());
  await rclick(b.id);
  const m3 = await S.menu();
  t('選んだ枠の上の右クリックでは選択が変わらず、グループ化固定が押せる（編集・未配置へ戻すは出ない）', JSON.stringify(await S.sel()) === JSON.stringify([a.id, b.id].sort()) && JSON.stringify(m3) === JSON.stringify(['group', '×ungroup', 'dup', 'copy', '×paste', 'del', 'clear']), m3);
  if (args.shot) { const r = await P.evaluate(() => { const q = document.getElementById('taskCtxMenu').getBoundingClientRect(); return { x: Math.max(0, q.left - 330), y: Math.max(0, q.top - 150), width: 700, height: 480 }; }); await P.screenshot({ path: path.resolve(args.shot), clip: r }); }
  await pick('group');
  t('2枚がグループになる', JSON.stringify(await S.grouped()) === JSON.stringify([a.id, b.id].sort()), await S.grouped());
  t('グループがサーバーへ届く（同じ印・人が付けた印）', await waitFor(() => { const x = taskOf(a.id), y = taskOf(b.id); return x && y && x.groupId && x.groupId === y.groupId && /^g_/.test(x.groupId); }, 12000), [taskOf(a.id), taskOf(b.id)].map((x) => x && x.groupId));
  await sleep(500);
  await rclick(a.id);
  const m3b = await S.menu();
  t('グループの1枚を右クリック: 同じグループの枠を選択・グループ化解除が押せる', m3b && m3b.includes('selgroup') && m3b.includes('ungroup'), m3b);
  await pick('selgroup');
  t('同じグループの2枚が選ばれる', JSON.stringify(await S.sel()) === JSON.stringify([a.id, b.id].sort()), await S.sel());
  await sleep(500);
  await rclick(a.id); await pick('ungroup');
  t('グループが解ける', (await S.grouped()).length === 0, await S.grouped());
  t('解除がサーバーへ届く', await waitFor(() => { const x = taskOf(a.id), y = taskOf(b.id); return x && y && !x.groupId && !y.groupId; }, 12000));
  await P.click('#btnUndo'); await sleep(300);
  t('取り消し1回でグループに戻る', (await S.grouped()).length === 2);
  await P.click('#btnUndo'); await sleep(300);
  t('もう1回の取り消しでグループの前に戻る', (await S.grouped()).length === 0);

  console.log('\n— 4 複製 —');
  await P.mouse.click(5, 300); await sleep(500);
  const tray0 = await S.trayN(), board0 = await S.boardN();
  await rclick(fac.id); await pick('dup');
  t('支援以外の枠の複製が未配置トレイへ1枚入る', (await S.trayN()) === tray0 + 1 && (await S.boardN()) === board0, [tray0, await S.trayN()]);
  await P.click('#btnUndo'); await sleep(300);
  t('取り消し1回で戻る', (await S.trayN()) === tray0);

  console.log('\n— 5 コピー → 貼り付け —');
  await sleep(500);
  await rclick(fac.id); await pick('copy');
  t('コピーの知らせが出る', /1件をコピーしました/.test(await S.toast()), await S.toast());
  t('コピーだけでは盤面もトレイも変わらない', (await S.trayN()) === tray0 && (await S.boardN()) === board0);
  await sleep(500);
  await rclick(a.id);
  const m5 = await S.menu();
  t('コピーの後は貼り付けが押せる', m5 && m5.includes('paste'), m5);
  await pick('paste');
  t('貼り付けで未配置トレイへ1枚入る', (await S.trayN()) === tray0 + 1, await S.trayN());
  const pasted = await waitFor(() => { const d = dayOf(); const x = d && d.tasks.filter((q) => !q.staffId && q.kind === fac.kind && q.start === fac.start && q.end === fac.end && q.id !== fac.id); return x && x.length === 1 && x[0]; }, 12000);
  t('貼った枠がサーバーへ届く（新しい番号・未配置・グループなし・実施なし・手で未配置へ出した印）', pasted && pasted.staffId === null && !pasted.groupId && !pasted.done && pasted.parkedByHand === true, pasted);
  await P.click('#btnUndo'); await sleep(300);
  t('貼り付けは取り消し1回で戻る', (await S.trayN()) === tray0);
  await sleep(500);
  await click(a.id); await sleep(500); await click(fac.id, { mod: 'Control' }); await sleep(300);
  await rclick(a.id); await pick('copy');
  t('2枚（支援と支援以外）をコピー', /2件をコピーしました/.test(await S.toast()), await S.toast());
  await sleep(500);
  await rclick(a.id); await pick('paste');
  t('同じ方の同じ時刻の支援も一緒に、2枚とも貼る', (await S.trayN()) === tray0 + 2 && /2件を貼り付けました/.test(await S.toast()), [await S.trayN(), await S.toast()]);

  console.log('\n— 6 未配置トレイの枠・トレイの空いた所 —');
  await sleep(600);
  const chip = async () => P.evaluate(() => { const c = document.querySelector('#trayItems .chip'); const r = c.getBoundingClientRect(); return { x: r.left + 8, y: r.top + 8, id: c.getAttribute('data-id') }; });
  const c1 = await chip();
  await click(a.id); await sleep(500);
  const sel6 = JSON.stringify(await S.sel());
  await P.mouse.move(c1.x, c1.y); await P.mouse.down({ button: 'right' }); await P.mouse.up({ button: 'right' }); await sleep(250);
  const m6 = await S.menu();
  t('トレイの枠の右クリック: グループの項目・未配置へ戻す・選択を解除は出ない', JSON.stringify(m6) === JSON.stringify(['edit', 'dup', 'copy', 'paste', 'del']), m6);
  t('トレイの枠の右クリックでは、盤面の選択は変わらない', JSON.stringify(await S.sel()) === sel6, [sel6, await S.sel()]);
  await P.keyboard.press('Escape'); await sleep(200);
  const trayK = await S.trayN();
  await P.mouse.click(5, 300); await sleep(300); await P.keyboard.press('Delete'); await sleep(300);
  t('トレイの枠を右クリックして閉じた後に Delete キーを押しても、トレイの枠は消えない（見えない選択を残さない）', (await S.trayN()) === trayK, [trayK, await S.trayN()]);
  await sleep(400);
  await P.mouse.move(c1.x, c1.y); await P.mouse.down({ button: 'right' }); await P.mouse.up({ button: 'right' }); await sleep(250);
  t('トレイの枠の右クリックでは編集の窓は開かない', !(await S.editor()));
  const tray6 = await S.trayN();
  await pick('del'); await sleep(1700);
  t('消去は確かめの窓が出る', await P.evaluate(() => !!document.querySelector('.sud-msg')));
  await P.click('.sud-btn.pri'); await sleep(400);
  t('OK の後にトレイの枠が1枚消える', (await S.trayN()) === tray6 - 1, [tray6, await S.trayN()]);
  const head = await P.evaluate(() => { const h = document.querySelector('#tray .tray-head span'); const r = h.getBoundingClientRect(); return { x: r.left + 3, y: r.top + 3 }; });
  await P.mouse.move(head.x, head.y); await P.mouse.down({ button: 'right' }); await P.mouse.up({ button: 'right' }); await sleep(250);
  t('トレイの空いた所の右クリック: 貼り付けだけが出る', JSON.stringify(await S.menu()) === JSON.stringify(['paste']), await S.menu());
  await pick('paste');
  t('そこから貼れる（コピーした2枚）', (await S.trayN()) === tray6 + 1, [tray6, await S.trayN()]);
  await P.click('#btnUndo'); await sleep(300);

  console.log('\n— 7 未配置トレイへ戻す・消去 —');
  await sleep(500);
  const trayB = await S.trayN();
  await rclick(b.id); await pick('unassign');
  t('未配置トレイへ戻す: 1枚がトレイへ移る', (await S.trayN()) === trayB + 1 && /トレイへ戻しました/.test(await S.toast()), [trayB, await S.trayN(), await S.toast()]);
  t('戻したことがサーバーへ届く（担当なし・手で戻した印）', await waitFor(() => { const x = taskOf(b.id); return x && x.staffId === null && x.parkedByHand === true; }, 12000), taskOf(b.id));
  await P.click('#btnUndo'); await sleep(300);
  t('取り消しで列に戻る', (await S.trayN()) === trayB);
  await sleep(500);
  await rclick(fac.id); await pick('del'); await sleep(1700);
  t('消去: 確かめの窓の文に内訳が出る', await P.evaluate(() => { const m = document.querySelector('.sud-msg'); return !!m && /1件.*を消去しますか/.test(m.textContent); }));
  await P.click('.sud-btn.pri'); await sleep(400);
  t('OK の後に盤面から消える', await P.evaluate((i) => !document.querySelector('#board .b-task[data-id="' + i + '"]'), fac.id));
  t('サーバーからも消える', await waitFor(() => dayOf() && !taskOf(fac.id), 12000));

  console.log('\n— 7b メニューを出したままのキー —');
  await sleep(500);
  const tray7 = await S.trayN();
  await rclick(a.id); await P.keyboard.press('ArrowDown'); await P.keyboard.press('ArrowDown');
  t('↓ で項目を移れる（閉じない）', await P.evaluate(() => { const x = document.activeElement; return !!x && x.classList.contains('tctx-it') && !x.disabled; }));
  await P.keyboard.press('Tab'); await sleep(100);
  t('Tab で閉じる', (await S.menu()) === null);
  await rclick(a.id); await P.keyboard.press('Home'); await P.keyboard.press('Enter'); await sleep(400);
  t('Home → Enter で先頭の項目（編集）が動く', await S.editor());
  await S.closeEditor(); await sleep(700);
  await rclick(a.id); await P.keyboard.press('Control+z'); await sleep(200);
  t('取り消しのキーを押すと、メニューは閉じる（盤面が変わっても対象がずれない）', (await S.menu()) === null);
  await P.keyboard.press('Control+Shift+z'); await sleep(300);
  /* 左ボタンでつかんでいる間の右ボタン: メニューを出さず、ドラッグを残さない */
  const g0 = await box(a.id);
  await P.mouse.move(g0.x, g0.y); await P.mouse.down(); await P.mouse.move(g0.x + 30, g0.y + 40, { steps: 4 });
  await P.mouse.down({ button: 'right' }); await P.mouse.up({ button: 'right' }); await sleep(150);
  t('左ボタンでつかんでいる間は、右ボタンを押してもメニューを出さない', (await S.menu()) === null);
  await P.keyboard.press('Escape'); await P.mouse.up(); await sleep(300);
  t('つかんだ枠の影が残らない', await P.evaluate(() => !document.querySelector('.ghost, .drag-chip')));
  t('（トレイの件数は変わっていない）', (await S.trayN()) === tray7, [tray7, await S.trayN()]);

  console.log('\n— 8 出さない時 —');
  await sleep(500);
  const bb = await box(a.id);
  await P.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ctrlKey: true })); }, bb);
  t('Mac の Ctrl+クリック（左ボタンの contextmenu）では出さない', (await S.menu()) === null);
  const prevented = await P.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: x, clientY: y, button: 0 })); const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }); el.dispatchEvent(ev); el.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' })); return ev.defaultPrevented; }, bb);
  t('指の長押しの直後の contextmenu では出さず、今までどおりにする', (await S.menu()) === null && prevented === false, prevented);
  await P.keyboard.press('Escape'); await sleep(1700);

  console.log('\n— 8b 複製した支援は、読み込み直しても消えない —');
  await P.keyboard.press('Escape'); await sleep(600);
  const same = () => { const d = dayOf(); return d ? d.tasks.filter((q) => q.kind === 'care' && q.residentName === a.residentName && q.start === a.start) : []; };
  const n8 = same().length;
  await rclick(a.id); await pick('dup');
  const got8 = await waitFor(() => same().length === n8 + 1 && same(), 12000);
  const dup8 = got8 && got8.find((q) => q.dupByHand && !q.staffId && !got8.some((z) => z !== q && z.id === q.id) && q.id !== a.id);
  t('複製した支援がサーバーへ届き、人が足した印が付く', !!dup8 && dup8.dupByHand === true && !dup8.weeklyRef, got8 && got8.map((q) => [q.id, q.staffId, q.dupByHand]));
  await P.reload(); await P.waitForSelector('#board .b-task', { timeout: 20000 }); await sleep(18000);
  await P.waitForSelector('#board .b-task[data-id="' + a.id + '"]', { timeout: 20000 });   /* 描き直しの途中で次の確かめへ進まない */
  t('読み込み直して15秒の確認を過ぎても、同じ方・同じ開始の支援は減らない（サーバー）', same().length === n8 + 1, [n8, same().length]);
  t('読み込み直した画面の未配置トレイに、複製した支援が残っている', dup8 && await P.evaluate((id) => !!document.querySelector('#trayItems .chip[data-id="' + id + '"]'), dup8.id));
  t('元の支援は列に残っている', await P.evaluate((id) => !!document.querySelector('#board .b-task[data-id="' + id + '"]'), a.id));

  console.log('\n— 9 印刷・現場の端末 —');
  await rclick(a.id);
  t('（画面では出ている）', (await S.menu()) !== null);
  await P.emulateMedia({ media: 'print' });
  t('印刷の紙にはメニューが出ない', await P.evaluate(() => getComputedStyle(document.getElementById('taskCtxMenu')).display === 'none'));
  await P.emulateMedia({ media: 'screen' });
  await P.keyboard.press('Escape');

  const Fd = await open('field');
  const fid = await Fd.evaluate(() => { const e = document.querySelector('#board .b-task'); return e ? e.getAttribute('data-id') : null; });
  if (fid) {
    const fb = await Fd.evaluate((i) => { const e = document.querySelector('#board .b-task[data-id="' + i + '"]'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + 8, y: r.top + 4 }; }, fid);
    await Fd.mouse.move(fb.x, fb.y); await Fd.mouse.down({ button: 'right' }); await Fd.mouse.up({ button: 'right' }); await sleep(300);
    t('現場の端末ではメニューを出さない', await Fd.evaluate(() => !document.getElementById('taskCtxMenu')));
  } else t('現場の端末ではメニューを出さない（盤面が出ないので右クリックする枠が無い）', true);

  t('画面のエラーが出ていない', errors.length === 0, errors);
} catch (e) {
  fail++; console.log('  ✗ 途中で止まった → ' + String(e && e.stack || e).slice(0, 1200));
} finally {
  await browser.close(); await srv.close();
}
console.log('\n枠の右クリックのメニュー: ' + pass + ' 合格 / ' + fail + ' 失敗');
process.exit(fail ? 1 : 0);
