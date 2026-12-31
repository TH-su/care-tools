/* check/live-check.mjs — 公開した後の本番の画面（打刻・自分の勤怠・勤怠管理・給与）を自動で開いて確かめる（2026-12-26 新設・本人指示）
 *
 *   node check/live-check.mjs                … 公開サイトを開いて確かめる（公開サイトへつながる所で。ふだんは GitHub の「公開後の画面の確かめ」が公開のたびに回す）
 *   node check/live-check.mjs --local        … 手元の画面で同じ確かめを回す（この道具を直した時）
 *   node check/live-check.mjs --same warn    … 公開中の中身がリポジトリと違っても、知らせるだけで不合格にしない（この道具の PR の回だけ）
 *   ほかに --base <住所>・--wait <公開が行き渡るのを待つ秒数・既定 720>・--shots <絵の保存先>
 *
 * 確かめること:
 *   1. 公開サイトが、公開した版の中身を配っている（4つの画面と、画面が読む部品の1つずつを、リポジトリのファイルと1バイトずつ比べる）・施設情報が読める
 *   2. ログインしていない時: 打刻・勤怠管理・給与は覆いが出て中身を出さない・自分の勤怠は登録の画面が出る
 *   3. 打刻: 氏名を選ぶ→パスコード→出勤が1回だけ送られ、完了の画面が出る
 *   4. 自分の勤怠: 登録→暗証番号→タイムカードに打刻と実働が出る
 *   5. 勤怠管理: 出ているタブを全部開ける　6. 給与: 出ているタブを全部開け、計算して下書き保存までできる
 *   7. どの画面でも、画面のエラー・CSP の止め・読めない部品が0件で、横にはみ出さない
 *
 * ★画面と部品は公開サイトの本物を開くが、データベースの答えは架空データの偽物（check/fixtures）。本番のデータは読まない・書かない・打刻もしない。
 *   公開サイトのほかへの通信は全部止める。だから、本番のデータベースとのつながりと実際のログインは、ここでは確かめていない。
 *   施設情報（facility-profile.json）は読めることだけを確かめ、中身は出さない（画面には見本を渡す＝絵に施設名が入らない）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadPlaywright, startServer, parseArgs, ensureDir } from './lib.mjs';
import * as KF from './fixtures/kintai.mjs';
import * as PF from './fixtures/payroll.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
/* 手元でも、公開サイトと同じくフォルダの下の住所（/care-tools/）で配る（頭からの住所で書いた部品の間違いに気づけるように） */
const srv = args.local ? await startServer(path.dirname(ROOT)) : null;
const BASE = String(srv ? srv.url + '/' + encodeURIComponent(path.basename(ROOT)) : args.base || 'https://th-su.github.io/care-tools').replace(/\/+$/, '');
const WARN = args.same === 'warn';
const WAIT = Number(args.wait || 720);
const SHOTS = ensureDir(path.resolve(String(args.shots || path.join(ROOT, 'check/out/live'))));
const PAGES = ['kintai-clock.html', 'kintai-self.html', 'kintai.html', 'payroll.html'];
const SB = KF.URL, PROFILE = 'facility-profile.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0, differs = false;   /* differs: 公開中の中身がこの版と違う */
/* 場面は同時に回すので、行の頭に画面の名前を付ける */
const tester = (where) => (n, c, e) => { if (c) pass++; else fail++; console.log((c ? '  ✓ ' : '  ✗ ') + where + ': ' + n + (!c && e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); };

/* ── 1. 公開中の中身 ── */
const repoFile = (rel) => { const f = path.join(ROOT, rel); return f.startsWith(ROOT + path.sep) && fs.existsSync(f) ? fs.readFileSync(f) : null; };
const checked = new Map();   /* ファイル → 同じか */
const compare = (rel, body) => { const mine = repoFile(rel), ok = !!mine && mine.equals(body); checked.set(rel, ok && checked.get(rel) !== false); return ok; };
const get = async (rel) => {
  try { const r = await fetch(BASE + '/' + rel, { cache: 'no-store', signal: AbortSignal.timeout(20000) }); return { status: r.status, body: Buffer.from(await r.arrayBuffer()) }; } catch (e) { return { status: 0, body: Buffer.alloc(0) }; }
};
/* 画面が頭から読む部品（後から読む部品は、画面を開いた時に responses で比べる） */
const partsOf = (html) => [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^":#]+\.(?:js|css)(?:\?[^"]*)?)"/g)].map((m) => m[1]);
async function waitPublished() {
  const t = tester('公開中の中身'), end = Date.now() + (srv || WARN ? 0 : WAIT * 1000);
  const list = [...new Set(PAGES.concat(PAGES.flatMap((p) => partsOf(String(repoFile(p))))))];
  let bad = list;
  for (;;) {
    const rs = [];
    for (let i = 0; i < bad.length; i += 10) rs.push(...await Promise.all(bad.slice(i, i + 10).map(async (rel) => ({ rel, r: await get(rel) }))));
    bad = rs.filter(({ rel, r }) => !(r.status === 200 && repoFile(rel.split('?')[0]).equals(r.body))).map((x) => x.rel);
    if (!bad.length || Date.now() > end) break;
    console.log('  … 公開した版がまだ行き渡っていません（' + bad.length + ' 件）。15秒後にもう一度見ます');
    await sleep(15000);
  }
  if (bad.length) differs = true;
  if (bad.length && WARN) console.log('  ⚠ 公開中の中身がこの版と違います（知らせるだけ）: ' + bad.join('、'));
  else t('4つの画面と部品 ' + list.length + ' 件が、公開した版と1バイトも違わない', !bad.length, bad);
  if (srv) return;   /* 本番の施設情報はリポジトリに無い */
  const p = await get(PROFILE);
  let ok = false; try { const v = JSON.parse(String(p.body)); ok = p.status === 200 && !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0 && !p.body.equals(repoFile('facility-profile.sample.json')); } catch (e) { ok = false; }
  t('施設情報が読め、見本のままでない（中身は出さない）', ok, p.status);
}

/* ── 画面を開く ── */
const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const PC = { width: 1280, height: 900 }, PAD = { width: 1024, height: 768 }, PHONE = { width: 390, height: 844 };

const overBy = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function open(name, file, o) {
  const t = tester(name), errors = [], bad404 = [];
  const ctx = await browser.newContext({ viewport: o.vp, locale: 'ja-JP', timezoneId: 'Asia/Tokyo', hasTouch: o.vp.width < 900, serviceWorkers: 'block' });
  /* 公開サイトのほかへは出さない。偽物の答え（o.routes）は後から足すので先に効く */
  await ctx.route('**/*', (r) => (r.request().url().startsWith(BASE + '/') ? r.continue() : r.abort()));
  for (const r of o.routes || []) await ctx.route(r.match, r.handle);
  const sample = fs.readFileSync(path.join(ROOT, 'facility-profile.sample.json'));
  await ctx.route('**/' + PROFILE + '*', (r) => r.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: sample }));
  if (o.storage) await ctx.addInitScript((s) => { for (const k in s) localStorage.setItem(k, s[k]); }, o.storage);
  if (o.init) await ctx.addInitScript(o.init, o.initArg);
  const page = await ctx.newPage(), reads = [];
  if (o.time) { await page.clock.install({ time: o.time }); await page.clock.resume(); }
  page.on('pageerror', (e) => errors.push(String((e && e.message) || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });   /* CSP の止めはここに来る。読めない部品は下で数える */
  page.on('requestfailed', (r) => { const why = (r.failure() || {}).errorText; const u = new URL(r.url()), under = r.url().startsWith(BASE + '/');
    if (u.origin === new URL(BASE).origin && (!under || why !== 'net::ERR_ABORTED')) bad404.push(u.pathname + ' ' + (under ? why : '公開のフォルダの外の住所')); });
  page.on('response', (r) => {
    if (!r.url().startsWith(BASE + '/')) return;
    const rel = decodeURIComponent(new URL(r.url()).href.slice(BASE.length + 1).split(/[?#]/)[0]);
    if (rel === PROFILE) return;
    if (r.status() >= 400) { bad404.push(rel + ' ' + r.status()); return; }
    if (r.status() === 200) reads.push(r.body().then((b) => { compare(rel, b); }, () => {}));   /* 画面を閉じて読めなかった分は数えない（頭の部品は 1 で比べてある） */
  });
  const s = { name, t, page, ctx };
  s.shot = (n) => page.screenshot({ path: path.join(SHOTS, name + '_' + n + '.png') }).catch(() => {});
  s.end = async () => {
    const over = await overBy(page);
    t('横にはみ出さない', over <= 0, over);
    await Promise.all(reads);
    t('画面のエラー・CSP の止め 0件', !errors.length, errors);
    t('読めない部品 0件', !bad404.length, bad404);
  };
  try { await page.goto(BASE + '/' + file, { timeout: 45000 }); } catch (e) { await ctx.close(); throw e; }
  return s;
}
/* 場面を1つ回す。途中で止まったら失敗に数え、絵を残して次へ進む */
async function scene(name, file, o, fn) {
  let s = null;
  try { s = await open(name, file, o); await fn(s); await s.end(); await s.shot('終わり'); } catch (e) {
    tester(name)('途中で止まらない', false, String((e && e.message) || e).split('\n').slice(0, 4).join(' '));
    if (s) await s.shot('止まった所');
  } finally { if (s) await s.ctx.close().catch(() => {}); }
}

/* ── 架空のデータベースの答え ── */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
const fake = (fn) => (route) => {
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  let p = {}; try { p = JSON.parse(route.request().postData() || '{}'); } catch (e) { p = {}; }
  return route.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(fn(p, route.request().url())) });
};
const NOW = new Date('2026-01-14T09:00:00+09:00');
const STAFF = [['s1', '見本 一郎', 'facility'], ['s2', '見本 二美', 'visit']];
const clockRoute = (sent) => ({ match: /\/rest\/v1\/rpc\/kintai_clock_[a-z]+$/, handle: fake((p, u) => {
  const who = { name: STAFF[0][1], state: null, last_at: null }, ok = p.p_code === '1234', nm = /kintai_clock_([a-z]+)$/.exec(u)[1];
  if (nm === 'roster') return { ok: true, staff: STAFF.map(([id, name, office]) => ({ id, name, office })) };
  if (nm === 'recent') return { ok: true, items: [] };
  if (nm === 'check' || nm === 'lookup') return ok ? { ok: true, staff: who } : { ok: false, error: 'notfound' };
  if (nm === 'punch') { sent.push(p); return ok ? { ok: true, name: who.name, at: NOW.toISOString(), dup: false } : { ok: false, error: 'notfound' }; }
  return { ok: false, error: 'format' };
}) });
/* 勤怠管理のシフトの読み口は、確定済みの空のシフトを返す偽物（Google へは出ない） */
const fakeShift = (ym) => {
  let kv;
  Object.defineProperty(window, 'SUKv', { configurable: true, get() { return kv; }, set(v) {
    kv = v;
    if (v && typeof v === 'object') v.callShift = () => Promise.resolve({ ok: true, entries: { ['sched:' + ym + ':plan']: { data: { cells: {}, meta: { confirmedAt: ym + '-01T00:00:00+09:00' } } }, staff: { data: [] }, symbols: { data: [] }, settings: { data: {} } } });
  } });
};
const KEY = 'b'.repeat(64), OPEN = 'c'.repeat(64), D1 = '2026-01-01';
const selfRoute = (seen, view) => ({ match: SB + '/functions/v1/kintai-self', handle: fake((b) => {
  seen.push(b.op);
  if (b.op === 'redeem') return { ok: true, key: KEY };
  if (b.op === 'pin') return b.key === KEY && b.pin === '1357' ? { ok: true, open: OPEN, name: '見本 一郎', until: new Date(NOW.getTime() + 300000).toISOString(), req: true } : { ok: false, error: 'wrong', left: 3 };
  if (b.op === 'requests' || b.op === 'notices') return { ok: true, rows: [] };
  if (b.op === 'punch_state') return { ok: true, on: false, state: null, last_at: null, today: [], view: view === true };   /* view: 準備中の間もメニューとタイムカードを出す人か（統合 0294） */
  if (b.op !== 'month') return { ok: false, error: 'format' };
  const at = (hm) => D1 + 'T' + hm + ':00+09:00', punch = (id, kind, hm) => ({ id, staff_id: 's1', kind, at: at(hm), source: 'tablet', created_at: at(hm), voided_at: null });
  return { ok: true, period: { from: D1, to: '2026-01-31', lead_from: D1, close_day: 0 },
    staff: [{ staff_id: 's1', name: '見本 一郎', display_name: '見本 一郎', office: 'facility', employment: null, active: true }],
    punches: [punch('p1', 'in', '08:55'), punch('p2', 'out', '18:05')],
    schedule: [{ staff_id: 's1', work_date: D1, seq: 0, office: 'facility', start_at: at('09:00'), end_at: at('18:00'), break_min: 60, kind: 'work', symbol: '日', paid_min: 0 }],
    days: [], month: null, settings: { config: {} }, leave_uses: [] };
}) });

/* この道具を作った時（2026-12-26）に見つけた、前からある崩れ。画面を直したらここから外す（新しい崩れを通すために足さない）:
   勤怠管理の設定のタブは、iPhone の幅で休暇の種類の表が 19px はみ出す（設定は事務所の PC で使う） */
const KNOWN_WIDE = { '勤怠管理（iPhone） settings': 24 };   /* 許す幅（px）。これより広がったら不合格 */
/* 出ているタブを1つずつ開く。どのタブも中身が出て、読めない・エラーの知らせが無い */
async function walkTabs(s, main, sync) {
  const tabs = await s.page.evaluate(() => Array.from(document.querySelectorAll('nav.tabs [data-tab]')).filter((b) => !b.hidden).map((b) => b.dataset.tab));
  const ng = [], wide = [];
  for (const k of tabs) {
    await s.page.evaluate((x) => document.querySelector('nav.tabs [data-tab="' + x + '"]').click(), k);   /* 見た目の並び（PC の横の列・スマホの1列）によらず同じ道で開く */
    const ok = await s.page.waitForFunction(([x, m, y]) => {
      const b = document.querySelector('nav.tabs [data-tab="' + x + '"]'), e = document.querySelector(m);
      return b.getAttribute('aria-selected') === 'true' && !e.querySelector('.skel') && e.textContent.trim().length > 20 && !/中|…/.test(document.querySelector(y).textContent);
    }, [k, main, sync], { timeout: 15000 }).then(() => true, () => false);
    const band = await s.page.evaluate((m) => Array.from(document.querySelectorAll(m + ' .band.ng')).map((e) => e.textContent.trim()).filter((x) => /読めません|読み込めません|エラー|つながりません/.test(x)).join(' / '), main);
    const over = await overBy(s.page), known = over <= (KNOWN_WIDE[s.name + ' ' + k] || 0);
    if (over > 0 && known) console.log('  ⚠ ' + s.name + ': 「' + k + '」のタブが横に ' + over + 'px はみ出す（分かっている崩れ・知らせるだけ）'); else if (over > 0) wide.push(k + ' ' + over + 'px');
    if (!ok || band) { ng.push(k + (band ? '（' + band.slice(0, 80) + '）' : '（開かない）')); await s.shot('タブ_' + k); }
  }
  s.t('出ているタブ ' + tabs.length + ' つを全部開ける', tabs.length >= 5 && !ng.length, ng.length ? ng : tabs);
  await s.page.evaluate(() => document.querySelector('nav.tabs [data-tab]').click());   /* 終わりの確かめは最初のタブで */
  await sleep(300);
  s.t('どのタブも横にはみ出さない', !wide.length, wide);
}

console.log('— ' + BASE + ' —');
await waitPublished();
const gate = (app) => async (s) => {
  await s.page.waitForSelector('#su-app-gate', { timeout: 20000 });
  s.t('覆いが出て、中身を出さない', await s.page.evaluate((a) => { const e = document.querySelector(a), g = document.getElementById('su-app-gate').getBoundingClientRect(); return !!e && (e.hidden || getComputedStyle(e).display === 'none') && g.width >= innerWidth && g.height >= innerHeight; }, app));
};
const punch = async (s, sent) => {
  const p = s.page;
  await p.waitForSelector('#k-body:not([hidden])', { timeout: 20000 }); await sleep(1000);   /* 開いた直後の二度押しの止めと、名簿の読み込みを待つ */
  await p.click('#k-kinds [data-g="in"]');
  await p.waitForSelector('#k-panel [data-sid="s1"]', { timeout: 10000 }); await sleep(600);
  await p.click('#k-panel [data-sid="s1"]'); await p.waitForSelector('#k-panel [data-k="1"]'); await sleep(600);   /* 二度押しの止め（0.4秒）を過ぎてから */
  for (const c of '1234') { await p.click('#k-panel [data-k="' + c + '"]'); await sleep(60); }
  await sleep(500); await p.click('#k-panel [data-k="ok"]');
  await p.waitForSelector('#k-panel.tone-in .d-name', { timeout: 10000 });
  const txt = await p.textContent('#k-panel');
  s.t('氏名→パスコードで出勤すると、完了の画面に名前と「出勤」が出る', /見本 一郎/.test(txt) && /出勤/.test(txt), txt.slice(0, 120));
  s.t('送った打刻は出勤の1回だけ', sent.length === 1 && sent[0].p_kind === 'in', sent.map((x) => x.p_kind));
};
const sentPad = [], sentPhone = [], seen = [], seenV = [], payRoutes = PF.routesFor({ ym: '2026-11', now: new Date('2026-11-20T09:00:00+09:00'), tab: 'run', start: 'none' });
const kst = Object.assign({}, KF.storage, { kintai_tab: 'home', kintai_ym: '2025-12' });
const jobs = [
  () => scene('打刻（ログイン前）', PAGES[0], { vp: PAD }, gate('#k-body')),
  () => scene('勤怠管理（ログイン前）', PAGES[2], { vp: PC }, gate('#g-app')),
  () => scene('給与（ログイン前）', PAGES[3], { vp: PC }, gate('#p-app')),
  () => scene('打刻（iPad）', PAGES[0], { vp: PAD, time: NOW, storage: KF.storage, routes: [...KF.routes, clockRoute(sentPad)] }, (s) => punch(s, sentPad)),
  () => scene('打刻（iPhone）', PAGES[0], { vp: PHONE, time: NOW, storage: KF.storage, routes: [...KF.routes, clockRoute(sentPhone)] }, (s) => punch(s, sentPhone)),
  ...[['自分の勤怠', seen, false], ['自分の勤怠（メニューを出す人）', seenV, true]].map(([n, ops, view]) => () => scene(n, PAGES[1] + '#c=' + '0123456789'.repeat(4), { vp: PHONE, time: NOW, routes: [selfRoute(ops, view)] }, async (s) => {
    const p = s.page;
    await p.waitForSelector('#v-enroll:not([hidden])', { timeout: 20000 });
    s.t('登録の画面が出る', true);
    await p.fill('#in-pin1', '1357'); await p.fill('#in-pin2', '1357'); await p.click('#b-enroll');
    await p.waitForSelector('#v-app:not([hidden])', { timeout: 10000 });
    if (!view) {
      if (/\bvar MENU_OPEN = true;/.test(String(repoFile('kintai-self-calc.js')))) { s.t('タイムカードは出ない', !(await p.isVisible('#t-days'))); return; }
      /* 準備中の間（本人指示 2026-12-31）: メニューも中身も出ない・中身を読みに行かない */
      await p.waitForSelector('#prep-box', { state: 'visible', timeout: 10000 });
      const c = await p.locator('.tab:visible, .pane:visible, #b-top-menu:visible').count();
      s.t('登録しても準備中の文だけが出て、メニューと中身は出ない', c === 0 && ops.includes('redeem') && ops.every((x) => ['redeem', 'pin', 'punch_state'].includes(x)), [c, ops]);
      return;
    }
    s.t('有給の残りは出ない（確かめが済むまで・本人指示 2026-12-31）', /\bvar LEAVE_OPEN = true;/.test(String(repoFile('kintai-self-calc.js'))) || !(await p.isVisible('#t-leave')));
    await p.click('#t-days'); await p.waitForSelector('#days-list .day', { timeout: 10000 });
    const txt = await p.textContent('#days-list');
    s.t('登録→暗証番号→タイムカードに打刻と実働が出る', /08:55/.test(txt) && /18:05/.test(txt) && /実働 8:00/.test(txt) && ops.includes('redeem') && ops.includes('month'), txt.slice(0, 200));
  })),
  ...[['PC', PC], ['iPhone', PHONE]].map(([n, vp]) => () => scene('勤怠管理（' + n + '）', PAGES[2], { vp, time: NOW, storage: kst, routes: KF.routes, init: fakeShift, initArg: '2025-12' }, async (s) => {
    await s.page.waitForSelector('#g-main .hflow .hf-act > *', { timeout: 25000 });
    s.t('ホームが開き、この月分の進み具合が出る', true);
    await walkTabs(s, '#g-main', '#g-sync');
  })),
  () => scene('給与（PC）', PAGES[3], { vp: PC, time: new Date('2026-11-20T09:00:00+09:00'), storage: PF.storageFor({ tab: 'run' }), routes: payRoutes }, async (s) => {
    const p = s.page;
    await p.click('[data-act="compute"]', { timeout: 25000 });
    const n = await p.locator('details.it').count(), sum = await p.textContent('details.it[data-sid="s-01"] > summary');
    s.t('計算すると架空の職員の行と金額が出る', n > 0 && /\d{2,3},\d{3}/.test(sum), [n, sum.slice(0, 120)]);
    await p.click('[data-act="save"]');
    await p.waitForFunction(() => { const b = document.querySelector('[data-act="confirm"]'); return b && !b.disabled; }, null, { timeout: 15000 });
    s.t('下書き保存ができ、確定を押せるようになる', payRoutes.db.runs['2026-11'].status === 'draft');
    await walkTabs(s, '#p-main', '#p-sync');
  }),
];
/* 3場面ずつ同時に回す */
await Promise.all([0, 1, 2].map(async () => { while (jobs.length) await jobs.shift()(); }));
const diff = [...checked].filter(([, ok]) => !ok).map(([f]) => f);
if (diff.length) differs = true;
if (diff.length && WARN) console.log('  ⚠ 画面が読んだ物に、この版と違う物があります（知らせるだけ）: ' + diff.join('、'));
else tester('公開中の中身')('画面が実際に読んだファイル ' + checked.size + ' 件（後から読む部品を含む）も、公開した版と同じ', checked.size > PAGES.length && !diff.length, diff);

await browser.close(); if (srv) await srv.close();
const line = '合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗';
console.log('\n────────── ' + line + ' ──────────');
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, (fail ? '❌ ' : '✅ ') + '本番の画面（打刻・自分の勤怠・勤怠管理・給与）: ' + line + '（' + BASE + '）\n\nデータベースの答えは架空データの偽物。本番のデータベースとのつながりと実際のログインは確かめていない。\n');
if (fail && WARN && differs) { console.log('⚠ 公開中の画面はこの版より前の物なので、上の失敗は知らせるだけにします（合否は手元の画面の段で決めます）'); process.exit(0); }
/* 確かめている間に次の版が配られると、2つの版が混ざって落ちることがある。2分待って最初から1回だけやり直す
   （次の版の公開なら、その間にそちらの回が始まり、この回は取りやめになる）。やり直しでも落ちた時だけ不合格。1回目の失敗は上に残る */
if (fail && !srv && !WARN && !args.again) {
  console.log('\n⚠ 1回目は失敗がありました。2分待って、最初から1回だけやり直します');
  await sleep(120000);
  process.exit(spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2), '--again'], { stdio: 'inherit' }).status === 0 ? 0 : 1);
}
process.exit(fail ? 1 : 0);
