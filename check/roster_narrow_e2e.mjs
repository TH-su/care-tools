/* check/roster_narrow_e2e.mjs — 入居者マスタとフェイスシートの一覧の「標準」の行を、幅の狭いスマホで通す（代表者の決定 2026-12-27 案A）。
 *
 *   node check/roster_narrow_e2e.mjs [--shots <置き場所>]
 *
 * 通信は全部横取りし、外へは出ない。入居者はここで作る架空の12名（入院中1名・長い氏名1名・ふりがなの長い方1名を含む）。
 * 確かめること:
 *   A. 320・340px: ふつうの行は2段（居室・氏名・札・介護度／ふりがな・生年月日・体重）で、一覧が画面の左右の端まで広がる
 *   B. 341・360px: 行の並び（grid）と左右の余白は前のまま
 *   C. どの幅でも、項目が全部出る・横はみ出し0・字の重なり0・字15px 以上・行の高さ44px 以上（188px と字200% を含む）
 *   D. 行を押すと詳細が開く
 */
import fs from 'node:fs';
import path from 'node:path';
import { startServer, loadPlaywright } from './lib.mjs';
import * as RM from './fixtures/resident-master.mjs';
import * as FS from './fixtures/facesheet.mjs';

const { chromium } = loadPlaywright();
const si = process.argv.indexOf('--shots'), SHOTS = si > 0 ? process.argv[si + 1] : '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 700) : '')); } };
const NAMES = [['架空 一郎', 'カクウ イチロウ'], ['見本 花子', 'ミホン ハナコ'], ['試験 二郎', 'シケン ジロウ'], ['仮名 春子', 'カメイ ハルコ'], ['例示 三四郎', 'レイジ サンシロウ'], ['模擬 秋子', 'モギ アキコ'],
  ['見本川 桜子', 'ミホンガワ サクラコ'], ['架空見本試験 長名太郎左衛門', 'カクウミホンシケン ナガナタロウザエモン'], ['架空 二郎', 'カクウ ジロウ'], ['見本 春子', 'ミホン ハルコ'], ['試験 四郎', 'シケン シロウ'], ['仮名 秋子', 'カメイ アキコ']];
const HOSP = 'R04', LONG = 'R08', WIDE = 'R07';
const pad = (n) => String(n).padStart(2, '0');
const people = NAMES.map(([name, kana], i) => ({ id: 'R' + pad(i + 1), masterId: 'R' + pad(i + 1), name, kana, room: String(i < 6 ? 101 + i : 195 + i), gender: i % 2 ? '女' : '男', careLevel: '要介護' + (1 + i % 5), active: true, hospitalized: 'R' + pad(i + 1) === HOSP,
  updatedAt: '2026-01-01T09:00:00+09:00', birthDate: '19' + (28 + i) + '-' + pad(1 + (i * 5 + 9) % 12) + '-' + pad(10 + i), height: String(150 + i), dischargeDate: '', family: [] }));
const wt = { residents: people.map((r, i) => ({ id: 'w' + i, masterId: r.id, name: '' })), records: people.map((r, i) => ({ id: 'k' + i, residentId: 'w' + i, yearMonth: '2026-01', measuredOn: '2026-01-05', weight: i === 9 ? 102.5 : 38.4 + i, recordedAt: '2026-01-05T01:00:00.000Z' })) };
const respond = (b) => {
  if (b.action === 'getRoster' || b.action === 'getRosterSafe') return { ok: true, roster: people, stateRev: 1 };
  if (b.action === 'getBulk' || b.action === 'getListFull' || b.action === 'getMealList') return { ok: true, rows: people };
  if (b.action === 'getResident') return { ok: true, record: people.find((r) => r.id === String(b.id)) };
  return b.action === 'stateRev' ? { ok: true, rev: 1 } : { ok: true };
};
const srv = await startServer(process.cwd(), 0);
const browser = await chromium.launch();

async function open(page, w, h, zoom) {
  const fx = page === 'resident-master.html' ? RM : FS, errs = [];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', serviceWorkers: 'block' });
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url) || /^(data|blob):/.test(u)) return route.continue();
    if (u.startsWith('https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/')) {
      let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) { /* 本文の無い要求 */ }
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(respond(b)) });
    }
    if (u.includes('.supabase.co/')) return fx.routes[0].handle(route);
    return route.abort();
  });
  await ctx.addInitScript((s) => { for (const k of Object.keys(s)) localStorage.setItem(k, s[k]); }, { ...fx.storage, su_device_role: 'office', wtmgr_v1: JSON.stringify(wt) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(String(e && e.message).slice(0, 200)));
  p.on('console', (m) => { if (/Content Security Policy/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await p.clock.setFixedTime(new Date('2026-01-14T10:00:00+09:00'));
  await p.goto(srv.url + '/' + page);
  await p.waitForFunction((n) => document.querySelectorAll('#rosterBox .rrow').length === n, people.length, { timeout: 20000 });
  await p.evaluate((z) => { const b = document.querySelector('.sui-band'), x = b && [...b.querySelectorAll('button')].pop(); if (x) x.click(); if (z) document.documentElement.style.fontSize = '200%'; }, zoom);
  await p.waitForTimeout(400);
  return { ctx, p, errs };
}
/* 行ごとに、字のある四角から段の数・はみ出し・重なり・字の大きさを測る */
const measure = (p) => p.evaluate(() => {
  const bad = [], W = document.documentElement.clientWidth, rows = {};
  if (document.documentElement.scrollWidth > W) bad.push('横はみ出し ' + document.documentElement.scrollWidth);
  for (const r of document.querySelectorAll('#rosterBox .rrow')) {
    const b = r.getBoundingClientRect(), id = r.dataset.id, all = [], mid = {};
    for (const e of r.querySelectorAll('.rr-room,.nm,.kn,.rr-lv,.rr-st,.rr-bd,.rr-kg,.rr-rc')) {
      if (!e.getClientRects().length) { bad.push(id + ' 出ていない ' + e.className); continue; }
      const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.data.trim() || !n.parentElement.getClientRects().length) continue;
        if (parseFloat(getComputedStyle(n.parentElement).fontSize) < 15) bad.push(id + ' 字が15px 未満 ' + e.className);
        const g = document.createRange(); g.selectNodeContents(n);
        for (const q of g.getClientRects()) { all.push([e.className, q]); const c = e.className.split(' ')[0]; if (mid[c] === undefined) mid[c] = (q.top + q.bottom) / 2; }
      }
    }
    for (const [c, q] of all) {
      if (q.left < b.left - .5 || q.right > b.right + .5 || q.left < 0 || q.right > W + .5 || q.bottom > b.bottom + 1) bad.push(id + ' 行の外 ' + c);
      for (const [c2, q2] of all) if (c < c2 && Math.min(q.right, q2.right) - Math.max(q.left, q2.left) > 1 && Math.min(q.bottom, q2.bottom) - Math.max(q.top, q2.top) > .3 * Math.min(q.height, q2.height)) bad.push(id + ' 重なり ' + c + '×' + c2);
    }
    if (b.height < 44) bad.push(id + ' 行が低い ' + b.height);
    const ys = []; for (const m of all.map(([, q]) => (q.top + q.bottom) / 2).sort((x, y) => x - y)) if (!ys.length || m - ys[ys.length - 1] > 8) ys.push(m);
    const on = (...c) => c.every((x) => mid[x] === undefined || Math.abs(mid[x] - mid[c[0]]) < 6);
    rows[id] = { n: ys.length, h: +b.height.toFixed(1), left: b.left, right: b.right, disp: getComputedStyle(r).display, one: on('rr-room', 'nm', 'rr-lv'), two: on('kn', 'rr-bd', 'rr-kg'), down: mid.kn > mid.nm + 10, st: on('nm', 'rr-st'), rcLast: mid['rr-rc'] > mid.kn + 10 };
  }
  return { bad: bad.slice(0, 8), rows };
});

try {
  for (const [page, nm] of [['resident-master.html', '入居者マスタ'], ['facesheet.html', 'フェイスシート']]) {
    const rm = page === 'resident-master.html';
    console.log('■ ' + nm);
    for (const [w, h, zoom] of [[320, 568], [340, 640], [341, 640], [360, 740], [188, 406], [320, 568, 1], [340, 640, 1]]) {
      const { ctx, p, errs } = await open(page, w, h, zoom), m = await measure(p), at = nm + ' ' + w + 'px' + (zoom ? ' 字200%' : '');
      t(at + ': 項目が全部出て、横はみ出し・字の重なり・15px 未満の字・44px 未満の行が無い', !m.bad.length, m.bad);
      const R = m.rows, plain = Object.keys(R).filter((k) => ![HOSP, LONG].includes(k)).map((k) => R[k]);
      if (!zoom && (w === 320 || w === 340)) {
        const two = plain.filter((r) => r.n === 2 && r.h <= 54 && r.one && r.two && r.down);
        t(at + ': 長い氏名と入院中を除く' + plain.length + '名が全員2段（1段目 居室・氏名・介護度／2段目 ふりがな・生年月日・体重）・高さ54px 以下', two.length === plain.length, plain);
        t(at + ': ふりがなが9文字の方も2段', R[WIDE].n === 2, R[WIDE]);
        t(at + ': 入院中の方は' + (rm ? '3段で、欠けが3段目' : '2段') + '・「入院中」は氏名と同じ段', R[HOSP].st && R[HOSP].n === (rm ? 3 : 2) && (!rm || R[HOSP].rcLast), R[HOSP]);
        t(at + ': 長い氏名の方は折り返し、4段までに収まる', R[LONG].n <= 4 && R[LONG].h <= 92, R[LONG]);
        t(at + ': 一覧が画面の左右の端まで広がる', Object.values(R).every((r) => r.left === 0 && r.right === w), [R.R01.left, R.R01.right]);
        if (SHOTS) await p.screenshot({ path: path.join(SHOTS, 'roster-narrow-' + (rm ? 'rm-' : 'fs-') + w + '.png'), fullPage: true });
      }
      if (w > 340) t(at + ': 行の並びと左右の余白は前のまま', Object.values(R).every((r) => r.disp === 'grid' && r.left === (rm ? 12 : 14) && r.right === w - (rm ? 12 : 14)), R.R01);
      if (!zoom && w === 320) {
        await p.tap('#rosterBox .rrow >> nth=1'); await p.waitForTimeout(500);
        t(at + ': 行を押すと詳細が開く', await p.evaluate(() => !document.querySelector('#sc-list').classList.contains('on')));
      }
      if (errs.length) t(at + ': 画面のエラー・CSP の違反 0', false, errs);
      await ctx.close();
    }
  }
} catch (e) { fail++; console.log('  ✗ 途中で止まりました: ' + (e && e.stack || e)); }
await browser.close(); srv.close && srv.close();
console.log('\n' + (fail ? '✗' : '✓') + ' 一覧の行（幅の狭いスマホ）: 成功 ' + pass + '／失敗 ' + fail);
process.exit(fail ? 1 : 0);
