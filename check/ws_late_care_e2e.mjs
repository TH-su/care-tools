/* check/ws_late_care_e2e.mjs — ワークスケジュール: ロックした後に週間計画へ入れた方の支援が、その日の盤面に出ること・手で作った短い札が消えないこと（2026-12-24・本人指示）
 *
 *   node check/ws_late_care_e2e.mjs [--html <確かめる work-schedule.html>]
 *
 * 2台のパソコン（窓口2つ）で同じ日を開き、1つの偽物のサーバーへ保存させて通す。偽物のサーバーは、本番と同じ所で断る
 * （ロック中の盤面へのロックなしの上書き＝locked・版の食い違い＝conflict）。
 *   1 今日の盤面を作ってロックする → 週間計画に、新しい方の訪問を2つ足す
 *   2 開いたままの画面で、未配置トレイに2枚入る（担当の列・ほかの札・ロックの印は変わらない・サーバーへ1回で届く）
 *   3 もう1台で開いても、増えない・書き直さない
 *   4 2台とも開いている間に3つ目の訪問を足す → 2台が同時に足しても1枚
 *   5 片方で列へ置く → もう片方が版を確かめ直した後も、列に残る（未配置へ戻らない）
 *   6 A でメモを書いた後に4つ目が足され、B がそれを列へ置き、A がそれを受け取る前にメモを取り消す → 4つ目は B が置いた列に残る
 *   7 列へ置いた札を「消去」で消す → 2台とも、その日には戻らない
 *   8 手で作った19分の札（支援以外）が、もう1台で開いた後・そこから保存した後も残る
 *   9 ロックしたことの無い日は、今までどおり列へ自動で入る
 * 通信は全部偽物・データは全部架空。15秒ごとの確認を待つので、通しで4分ほどかかる。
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
const SHOT = args.shot ? path.resolve(args.shot) : null;

const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 900))); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 45000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) return null;
    await sleep(250);
  }
}
const ymd = (n) => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const dowOf = (s) => (new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7;   /* 0=月..6=日（週間計画と同じ） */
const TODAY = ymd(0), NEXT = ymd(1), KEY = 'wsday_' + TODAY, KEY2 = 'wsday_' + NEXT;
const WHO = '見本 花子';   /* 週間計画に予定の無い方（名簿には居る） */

/* 偽物のサーバー: 版の食い違いと、ロック中の盤面への上書きを、本番と同じ所で断る */
const care = F.careDb(), sd = wsSeed(), seedKv = { care_schedule_v2: care, ws_weekly_master_v1: F.wsMaster(care) };
for (const k of Object.keys(sd)) if (k === 'staff' || k.startsWith('sched:')) seedKv[k] = sd[k];
const base = F.createKv(JSON.parse(JSON.stringify(seedKv))), master = F.createMaster();
const puts = [];
function kvRespond(b, who) {
  if (b.action !== 'put' || !/^wsday_/.test(b.key)) return base.respond(b);
  const e = base.kv.get(b.key), was = e && e.data && e.data.meta, now = b.data && b.data.meta;
  let r;
  if (was && was.locked === true && !(now && now.locked === true) && !b.force && !b.lockOverride) r = { ok: false, error: 'locked', rev: e.rev };
  else if (!b.force && (b.rev || 0) !== (e ? e.rev : 0)) r = { ok: false, conflict: true, rev: e ? e.rev : 0 };
  else r = base.respond(b);
  puts.push({ who, key: b.key, ans: r.ok ? 'ok' : (r.error || 'conflict') });
  return r;
}
const dayOf = (k) => { const e = base.kv.get(k); return e ? e.data : null; };
const revOf = (k) => { const e = base.kv.get(k); return e ? e.rev : 0; };
const cards = (k, who) => ((dayOf(k) || {}).tasks || []).filter((x) => x.kind === 'care' && x.residentName === who);
const okPuts = (k) => puts.filter((p) => p.key === k && p.ans === 'ok').length;
/* 比べる時に外す物（版・時刻だけの違い）を除いた札の中身 */
const others = (k) => JSON.stringify(((dayOf(k) || {}).tasks || []).filter((x) => x.residentName !== WHO));
function addVisit(id, dow, st, en, detail) {
  const e = base.kv.get('care_schedule_v2'), d = JSON.parse(JSON.stringify(e.data));
  d.residents.find((r) => r.name === WHO).events.push({ id, dayOfWeek: dow, serviceType: 'visit', category: '身体０１', startTime: st, endTime: en, detail, notes: '', units: 0, bathing: false });
  base.kv.set('care_schedule_v2', { data: d, rev: e.rev + 1 });
}

const srv = await startServer(repoDir);
const browser = await chromium.launch();
const errors = [], ext = [];
const held = { A: null };   /* 値（約束）がある間、その PC の盤面の通信の返事を待たせる＝ほかの PC の変更をまだ受け取っていない間を作る */
async function pc(name) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  await context.addInitScript(({ s }) => {
    try {
      if (localStorage.getItem('__seeded') === '1') return;
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
      localStorage.setItem('__seeded', '1');
    } catch (e) { /* 控えが使えない時は何もしない */ }
  }, { s: F.storage('office') });
  const gas = (respond) => (route) => {
    const req = route.request();
    let b = {};
    try { b = req.method() === 'GET' ? Object.fromEntries(new URL(req.url()).searchParams) : JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(b)) });
  };
  const sb = F.supabase({ sb: [] }, 'office');
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url + '/')) {
      const p = u.slice(srv.url.length).split('?')[0];
      if (p === '/work-schedule.html') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML });
      if (p === '/su-backend.json') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(F.FLAGS_OFF) });
      return route.continue();
    }
    if (u.startsWith(F.MASTER_URL)) return gas(master.respond)(route);
    if (u.startsWith(F.SYNC_URL)) return Promise.resolve(held[name]).then(() => gas((b) => kvRespond(b, name))(route));
    if (u.startsWith(F.SB + '/')) return sb(route);
    ext.push(u.slice(0, 160));
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(name + ': ' + String(e && e.message).slice(0, 200)));
  page.on('dialog', (d) => d.accept().catch(() => {}));
  await page.goto(srv.url + '/work-schedule.html', { waitUntil: 'load' });
  await waitFor(() => page.evaluate(() => document.querySelectorAll('#board .b-task').length > 0).catch(() => false), 25000);
  return page;
}
const tray = (page) => page.evaluate(() => Array.from(document.querySelectorAll('#trayItems .chip')).map((c) => c.innerText.replace(/\s+/g, ' ').trim()));
const synced = (page) => page.evaluate(() => { const b = document.querySelector('#badgeSync'); return b ? b.textContent.trim() : ''; });

try {
  console.log('\n— 1 今日の盤面（' + TODAY + '）を作ってロックする —');
  const A = await pc('A');
  t('A: 今日の盤面ができて、サーバーに届く', await waitFor(() => dayOf(KEY) && dayOf(KEY).tasks.length > 0));
  await A.click('#lockLabel');
  t('A: ロックがサーバーに届く', await waitFor(() => dayOf(KEY).meta.locked === true), dayOf(KEY).meta);
  await sleep(3000);
  const before = others(KEY), rev0 = revOf(KEY), puts0 = okPuts(KEY);
  t('まだ ' + WHO + ' の札は無い', cards(KEY, WHO).length === 0);

  console.log('\n— 2 週間計画に、新しい方の訪問を2つ足す（別の画面で入力した形）—');
  addVisit('late1', dowOf(TODAY), '07:40', '07:59', '更衣介助');
  addVisit('late2', dowOf(TODAY), '18:20', '18:39', '更衣介助');
  const two = await waitFor(() => cards(KEY, WHO).length === 2 && cards(KEY, WHO));
  t('A: 開いたままの画面で、2枚とも盤面に入ってサーバーに届く', two && two.map((x) => x.start).sort((a, b) => a - b).join() === '460,1100', { cards: cards(KEY, WHO), puts: puts.slice(-6) });
  t('担当の列には入れない（未配置）', two && two.every((x) => x.staffId === null), two);
  t('ほかの札は1文字も変わらない', others(KEY) === before);
  t('ロックの印はそのまま', dayOf(KEY).meta.locked === true);
  t('未配置トレイに「（週間計画から追加）」つきで2枚出る', (await tray(A)).filter((x) => x.includes(WHO) && x.includes('（週間計画から追加）')).length === 2, await tray(A));
  await sleep(20000);
  t('足した後は、書き直しを繰り返さない（サーバーへ届いた回数 ' + (okPuts(KEY) - puts0) + '・版 ' + rev0 + '→' + revOf(KEY) + '）', okPuts(KEY) - puts0 <= 2, puts.slice(-8));
  if (SHOT) await A.screenshot({ path: SHOT.replace(/\.png$/, '') + '-A.png' });

  console.log('\n— 3 もう1台で同じ日を開く —');
  const r3 = revOf(KEY);
  const B = await pc('B');
  await sleep(20000);
  t('B: 同じ2枚が出る', (await tray(B)).filter((x) => x.includes(WHO)).length === 2, await tray(B));
  t('B: 開いただけでは、盤面を書き直さない', revOf(KEY) === r3 && cards(KEY, WHO).length === 2, { r3, now: revOf(KEY), puts: puts.slice(-5) });

  console.log('\n— 4 2台とも開いている間に、3つ目の訪問を足す —');
  addVisit('late3', dowOf(TODAY), '13:05', '14:00', '入浴介助');
  t('2台が同時に足しても1枚', (await waitFor(() => cards(KEY, WHO).length >= 3)) && (await sleep(25000), cards(KEY, WHO).length === 3), { cards: cards(KEY, WHO).map((x) => [x.id, x.start]), puts: puts.slice(-8) });
  t('ほかの札は変わらない・ロックもそのまま', others(KEY) === before && dayOf(KEY).meta.locked === true);
  t('A・B とも未送信が残らない', /同期済み/.test(await synced(A)) && /同期済み/.test(await synced(B)), { A: await synced(A), B: await synced(B) });

  /* 未配置トレイの札（開始 hhmm）を担当の列へ引いて置き、サーバーに届いた札を返す。勤務の中は自動の施設業務で埋まり、同じ方を同じ時刻へは
     置けない（どちらも画面が断る）ので、画面に見えている列の空いている所を広い順に試す。
     同じ方のほかの札（トレイの札も）と開始が近い所は避ける。同じ時刻に当たると、同じ支援の重なりとして1枚に畳まれ、確かめたい事と関係なく落ちる
     （空きの場所は曜日で変わる・2026-12-25 の金曜に当たった） */
  async function place(page, hhmm) {
    const chip = () => page.evaluate(([w, at]) => { const c = Array.from(document.querySelectorAll('#trayItems .chip')).find((x) => x.innerText.includes(w) && x.innerText.includes(at)); if (!c) return null; c.scrollIntoView({ block: 'center', inline: 'center' }); const r = c.getBoundingClientRect(); return { id: c.getAttribute('data-id'), x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 }; }, [WHO, hhmm]);
    let from = await chip(), id = from && from.id;
    for (let k = 0; from && k < 12; k++) {
      const at = dayOf(KEY).tasks.map((x) => [x.id, x.start]), avoid = cards(KEY, WHO).filter((x) => x.id !== id).map((x) => x.start);
      const to = await page.evaluate(([n, at, avoid]) => {
        /* 盤面の札2枚の位置から、縦の位置を時刻（分）に読み替える */
        const pts = at.map(([i, m]) => { const e = document.querySelector('#board .b-task[data-id="' + i + '"]'); return e && { m, y: e.getBoundingClientRect().top }; }).filter(Boolean).sort((p, q) => p.m - q.m);
        const a = pts[0], z = pts[pts.length - 1], near = (y) => { const m = a.m + (y - a.y) * (z.m - a.m) / (z.y - a.y); return avoid.some((v) => Math.abs(v - m) < 40); };
        const busy = Array.from(document.querySelectorAll('#board .b-task')).map((e) => e.getBoundingClientRect()), out = [];
        for (const l of document.querySelectorAll('#board .b-lane')) {
          const r = l.getBoundingClientRect(), x = r.left + r.width / 2, end = Math.min(r.bottom, innerHeight - 20);
          if (r.width <= 20 || r.left <= 0 || r.right >= innerWidth) continue;
          let y = Math.max(r.top, 130);
          for (const b of busy.filter((q) => q.left < x && q.right > x).sort((p, q) => p.top - q.top).concat([{ top: end, bottom: end }])) {
            const to = Math.min(b.top, end);
            if (to - y >= 40 && !near((y + to) / 2)) out.push({ x, y: (y + to) / 2, h: to - y });
            y = Math.max(y, b.bottom);
          }
        }
        return out.sort((p, q) => q.h - p.h)[n] || null;
      }, [k, at, avoid]);
      if (!to) return null;
      await page.mouse.move(from.x, from.y); await page.mouse.down();
      await page.mouse.move(from.x + 12, from.y + 12, { steps: 3 }); await page.mouse.move(to.x, to.y, { steps: 12 });
      await sleep(200); await page.mouse.up();
      await sleep(600);
      from = await chip();   /* トレイに残っていれば、断られた＝次の空きへ */
    }
    if (from || !id) return null;
    return waitFor(() => { const c = cards(KEY, WHO).find((x) => x.id === id); return c && c.staffId ? { ...c } : null; }, 15000);
  }
  const now = (c) => (c ? cards(KEY, WHO).find((x) => x.id === c.id) : null) || {};

  console.log('\n— 5 B で1枚を担当の列へ置く —');
  const put5 = await place(B, '13:05');
  t('B: 列へ置いた札がサーバーに届く', !!put5, { tray: await tray(B) });
  if (put5) await sleep(35000);
  t('A・B が版を確かめ直した後も、列に残っている', !!put5 && now(put5).staffId === put5.staffId, now(put5));
  t('A の画面でも、トレイから減っている', !!put5 && (await tray(A)).filter((x) => x.includes(WHO)).length === 2, await tray(A));

  console.log('\n— 6 A でメモを書く → 4つ目の訪問が足される → B が列へ置く → A がそれを受け取る前にメモを取り消す —');
  const memoId = dayOf(KEY).tasks.find((x) => x.kind === 'care' && x.staffId && x.residentName !== WHO).id;
  const memo = () => (dayOf(KEY).tasks.find((x) => x.id === memoId) || {}).memo;
  const onBoard = (page, id) => page.evaluate((v) => document.querySelector('#board .b-task[data-id="' + v + '"]').scrollIntoView({ block: 'center', inline: 'center' }), id);
  await onBoard(A, memoId);
  await A.dblclick('#board .b-task[data-id="' + memoId + '"]');
  await A.fill('#edMemo', '見本のメモ');
  await A.click('#edSave');
  t('A: メモがサーバーに届く', await waitFor(() => memo() === '見本のメモ'), memo());
  await sleep(20000);   /* B も受け取る */
  /* 4つ目は A に先に足させる。B が先に足して A がそれを受け取ると、A の「取り消し」の履歴は（今までどおり）空になり、この場面を作れない */
  let goB; held.B = new Promise((r) => { goB = r; });
  addVisit('late4', dowOf(TODAY), '15:10', '15:29', '更衣介助');
  t('A が4つ目を先に足す', await waitFor(() => cards(KEY, WHO).some((x) => x.start === 910)), cards(KEY, WHO).map((x) => x.start));
  held.B = null; goB();
  const has4 = async (page) => (await tray(page)).some((x) => x.includes(WHO) && x.includes('15:10'));
  t('A・B の未配置トレイに4つ目が入る', await waitFor(async () => (await has4(A)) && (await has4(B))), { A: await tray(A), B: await tray(B) });
  await sleep(3000);
  let release; held.A = new Promise((r) => { release = r; });
  const put6 = await place(B, '15:10');
  t('B: 列へ置いた4つ目がサーバーに届く', !!put6, { tray: await tray(B) });
  const undoOk = await A.evaluate(() => { const b = document.querySelector('#btnUndo'); if (b.disabled) return false; b.click(); return true; });
  held.A = null; release();
  t('A: 受け取る前に、メモを取り消せる', undoOk);
  t('A: メモの取り消しがサーバーに届く', await waitFor(() => !memo()), memo());
  await sleep(20000);
  t('4つ目は、B が置いた列に残る', !!put6 && now(put6).staffId === put6.staffId && cards(KEY, WHO).length === 4, cards(KEY, WHO).map((x) => [x.start, x.staffId]));

  console.log('\n— 7 B で、列へ置いた札を「消去」で消す —');
  if (put6) {
    await onBoard(B, put6.id);
    await B.click('#board .b-task[data-id="' + put6.id + '"]');
    await B.click('#btnSelDel');
    const msg = await waitFor(() => B.evaluate(() => { const m = document.querySelector('.sud-msg'); return m ? m.textContent : ''; }), 5000);
    t('確かめの窓に「この日だけ」と出る', /この日だけ/.test(msg || ''), msg);
    await sleep(1500);   /* 窓が開いた直後の押し間違いは、窓の側が受け取らない */
    await B.click('.sud-btn.pri');
  }
  t('B: 消した札がサーバーから消える', !!put6 && !!(await waitFor(() => !now(put6).id, 15000)), cards(KEY, WHO).map((x) => x.start));
  await sleep(35000);
  t('A・B が版を確かめ直した後も、消した支援は戻らない', !!put5 && !!put6 && cards(KEY, WHO).map((x) => x.start).sort((x, y) => x - y).join() === [460, 1100, put5.start].sort((x, y) => x - y).join(), cards(KEY, WHO).map((x) => [x.start, x.staffId]));

  console.log('\n— 8 手で作った19分の札 —');
  const e6 = base.kv.get(KEY), d6 = JSON.parse(JSON.stringify(e6.data));
  const col = d6.tasks.find((x) => x.staffId && x.kind === 'care').staffId;
  const mk = (id, st, src) => ({ id, kind: 'free', label: '見本の手作りの札', contents: [], comment: '', memo: '', start: st, end: st + 19, staffId: col, src, facManual: src === 'facwork', tags: [], checks: {} });
  d6.tasks.push(mk('t_hand19a', 1280, 'manual'), mk('t_hand19b', 1310, 'facwork'));
  base.kv.set(KEY, { data: d6, rev: e6.rev + 1 });
  const C = await pc('C');
  await sleep(8000);
  await C.evaluate(() => { const b = document.querySelector('#btnSave'); if (b) b.click(); });
  await sleep(20000);
  const left = (dayOf(KEY).tasks || []).filter((x) => /^t_hand19/.test(x.id)).map((x) => x.id);
  t('もう1台で開いて保存した後も、2枚とも残る', left.length === 2, { left, puts: puts.slice(-6) });

  console.log('\n— 9 ロックしたことの無い日（' + NEXT + '）—');
  addVisit('next1', dowOf(NEXT), '10:10', '10:29', '更衣介助');
  await A.click('#btnNext');
  const auto = await waitFor(() => cards(KEY2, WHO).find((x) => x.start === 610));
  t('今までどおり、列へ自動で入る', auto && auto.staffId !== null, { auto, n: (dayOf(KEY2) || { tasks: [] }).tasks.length });

  t('画面のエラーなし・横取りしていない通信なし', errors.length === 0 && ext.length === 0, { errors, ext });
} catch (e) {
  fail++;
  console.log('  ✗ 試験の道具が途中で止まりました  → ' + String(e && e.stack || e).slice(0, 900));
} finally {
  await browser.close();
  await srv.close();
}
console.log(`\n合計: ${pass} 件成功 / ${fail} 件失敗`);
process.exit(fail ? 1 : 0);
