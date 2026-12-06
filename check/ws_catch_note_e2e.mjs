/* check/ws_catch_note_e2e.mjs — ワークスケジュールの空だった catch を記録つきにした前後で、画面の動きが同じかを通して比べる（2026-12-05・本人指示）
 *
 *   node check/ws_catch_note_e2e.mjs [--new <置き換えた後の work-schedule.html>] [--old <置き換える前>]
 *
 * 置き換えた後（既定はこのリポジトリの work-schedule.html）と、置き換える前（既定は後の版から記録の1文を取り除いた版。
 * CSP の指紋はその中身で作り直す）を、同じ偽物の通信・同じ架空のデータ（業務の流れの試験 (3) と同じ材料）で開き、次を比べる。
 *   盤面の札の文字・サーバー（偽物）に保存された盤面・送った要求の種類と数・端末の控え（localStorage）・画面のエラー・確認の窓
 * 場面（どれも前と後で同じでなければ失敗）:
 *   A ふつう: 開いて今日の盤面を作り、保存し、開き直す
 *   B 端末の保存が失敗する: 補助の控え（診断・送った記録・名簿の写し・予備の写し・同期の印）への書き込みが毎回 QuotaExceededError になる
 *     （盤面は描かれたまま catch の道を通す。鍵で決めるので前と後で同じ所が失敗する）
 *   C 記録の部品が無い: su-errors.js が読めない端末（B の失敗も重ねて catch の道を通す）
 *   D 記録の部品が壊れている: SUErrors.note が毎回例外を出す（B の失敗も重ねる）
 * あわせて、置き換えた後の A・B で「空のcatch」の記録が場所の名前（ws:c.…）だけで届いたこと・例外の文を渡していないことを確かめる。
 * 時刻・乱数の番号は比べる前にそろえる（同じ版を2回開いても違う所）。通信は全部偽物・データは全部架空。
 * 不具合報告の受け口へ送った数も前後で比べ、「空のcatch」を送っていないことを確かめる（架空のログインの印があるので送る道は開いている）。
 * 動きで比べられるのは、この場面で実際に通る catch（B・D で4か所ほど）だけ。ほかの catch は、正本の試験（tests/catch-note.test.js）の
 * 字句の比較（足した1文を除けば置き換える前と同じ）で確かめる。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadPlaywright, startServer, parseArgs } from './lib.mjs';
import * as F from './fixtures/flow.mjs';
import { seed as wsSeed } from './fixtures/work-schedule.mjs';
import { withMeta } from './csp.mjs';

const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = parseArgs(process.argv.slice(2));
const NEW = fs.readFileSync(args.new ? path.resolve(args.new) : path.join(repoDir, 'work-schedule.html'), 'utf8');

/* 記録の1文の取り除き方は check/ws-catch-note-strip.cjs（正本の tests/strip-catch-note.js と同じ） */
const { stripCatchNote } = createRequire(import.meta.url)('./ws-catch-note-strip.cjs');
const OLD = args.old ? fs.readFileSync(path.resolve(args.old), 'utf8') : withMeta(stripCatchNote(NEW));
const SITES = (NEW.match(/wsCatchNote_\('c\./g) || []).length;

const { chromium } = loadPlaywright();
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + JSON.stringify(info).slice(0, 1500))); }
}

const srv = await startServer(repoDir);
const browser = await chromium.launch();

function todayYmd() {
  const d = new Date(Date.now() + 9 * 3600e3);
  return d.toISOString().slice(0, 10);
}
/* 時刻・乱数の番号をそろえる（前後で違ってよい所） */
function norm(x) {
  return JSON.stringify(x)
    .replace(/\b1[6-9]\d{11}\b/g, '<時刻>')
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?/g, '<時刻>')
    .replace(/\b\d{1,2}:\d{2}:\d{2}\b/g, '<時刻>')
    .replace(/(\\*"ms\\*":)\d+/g, '$1<ms>')
    /* 中身の指紋（長さ:指紋:指紋）は時刻を含んだ中身から作るので、長さだけを比べる */
    .replace(/(\\*"fp\\*":\\*")(\d+):[0-9a-f]+:[0-9a-f]+/g, '$1$2:<指紋>')
    .replace(/\b(t|a|n|alt|r|id)_[0-9a-z]{4,}(_[0-9a-z]+)*\b/g, '$1_<番号>')
    .replace(/\b([a-z]{1,4})_[0-9a-z]{6,}_[0-9a-z]{3,}(_[0-9a-z]+)*\b/g, '$1_<番号>');
}

/* 架空のデータは1回だけ作り、毎回その写しを使う（材料の番号に乱数が入るため・前と後で同じ材料にする） */
const SEED = (() => {
  const care = F.careDb();
  const sd = wsSeed();
  const kv = { care_schedule_v2: care, ws_weekly_master_v1: F.wsMaster(care) };
  for (const k of Object.keys(sd)) if (k === 'staff' || k.startsWith('sched:')) kv[k] = sd[k];
  return JSON.stringify(kv);
})();
async function run(html, scene) {
  const kvSeed = JSON.parse(SEED);
  const st = { kv: F.createKv(kvSeed), master: F.createMaster(), req: [], errors: [], dialogs: [], ext: [], sb: [] };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Asia/Tokyo', locale: 'ja-JP' });
  await context.addInitScript(({ s }) => {
    try {
      if (localStorage.getItem('__seeded') === '1') return;
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
      localStorage.setItem('__seeded', '1');
    } catch (e) { /* 控えが使えない時は何もしない */ }
  }, { s: { ...F.storage('office'), su_backend_flags: JSON.stringify(F.FLAGS_OFF) } });
  /* 乱数を決まった並びにする（起動の後の補助の通信を散らす待ち時間・札の番号が、前と後で同じになるように） */
  await context.addInitScript(() => {
    let x = 20261205;
    Math.random = function () { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  });
  /* 記録を受け取る（前後とも同じ受け手）。D は note が毎回例外を出す */
  await context.addInitScript(({ broken }) => {
    window.__notes = [];
    let se;
    Object.defineProperty(window, 'SUErrors', { configurable: true, get() { return se; }, set(v) {
      const orig = v && v.note;
      if (v) v.note = function (kind, msg, where) {
        window.__notes.push({ kind: String(kind), msg: typeof msg === 'string' ? msg : (msg && msg.name ? 'obj:' + msg.name : typeof msg), where: String(where) });
        if (broken) throw new Error('壊れた記録の部品');
        return orig && orig.apply(this, arguments);
      };
      se = v;
    } });
  }, { broken: scene === 'D' });
  if (scene !== 'A') await context.addInitScript(() => {
    const set = Storage.prototype.setItem;
    /* 補助の控え（診断・記録・名簿の写し・予備の写し・同期の印）だけを、毎回失敗させる。鍵で決めるので、書く順が揺れても前と後で同じ所が失敗する */
    const FAIL = /^(ws_net_diag_v1|ws_reserve_diag|ws_pushlog_v1|ws_roster_snapshot|care_schedule_v2_backup_ws|su_sync_lkg|ws_retention_default_v1|ws_sync_seal_v1|ws_seeded_v1|ws_sync_revs)$/;
    Storage.prototype.setItem = function (k, v) {
      if (FAIL.test(String(k))) throw new DOMException('架空の容量不足', 'QuotaExceededError');
      return set.call(this, k, v);
    };
  });
  const gas = (to, respond) => (route) => {
    const req = route.request();
    let b = {};
    try { b = req.method() === 'GET' ? Object.fromEntries(new URL(req.url()).searchParams) : JSON.parse(req.postData() || '{}'); } catch (e) { b = {}; }
    st.req.push(to + ':' + b.action);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(respond(b)) });
  };
  const sbBase = F.supabase(st, 'office');
  /* 不具合報告の受け口（su-report）へ送った本文を控える（前後で数を比べ、「空のcatch」が送られていないことを確かめる） */
  st.reports = [];
  const sbHandle = (route) => {
    const req = route.request();
    if (req.method() === 'POST' && /\/functions\/v1\/su-report$/.test(new URL(req.url()).pathname)) st.reports.push(String(req.postData() || ''));
    return sbBase(route);
  };
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(srv.url + '/')) {
      const p = u.slice(srv.url.length).split('?')[0];
      if (p === '/work-schedule.html') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
      if (p === '/su-backend.json') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(F.FLAGS_OFF) });
      if (scene === 'C' && p === '/su-errors.js') return route.fulfill({ status: 404, body: '' });
      return route.continue();
    }
    if (u.startsWith(F.MASTER_URL)) return gas('master', st.master.respond)(route);
    if (u.startsWith(F.SYNC_URL)) return gas('sync', st.kv.respond)(route);
    if (u.startsWith(F.SB + '/')) return sbHandle(route);
    st.ext.push(route.request().method() + ' ' + u.slice(0, 160));
    return route.abort();
  });
  context.on('page', (page) => {
    page.on('pageerror', (e) => st.errors.push(String(e && e.message).slice(0, 200)));
    page.on('dialog', (d) => { st.dialogs.push(d.type() + ': ' + d.message().slice(0, 120)); d.dismiss().catch(() => {}); });
  });
  const key = 'wsday_' + todayYmd();
  const out = { notes: [] };
  try {
    for (let round = 1; round <= 2; round++) {
      const page = await context.newPage();
      await page.goto(srv.url + '/work-schedule.html', { waitUntil: 'load' });
      /* 盤面に札が並び、保存（put）が届くまで待つ（B は端末に書けないが、サーバーへは送る） */
      const t0 = Date.now();
      while (Date.now() - t0 < 25000) {
        const d = (st.kv.kv.get(key) || {}).data;
        const n = await page.evaluate(() => document.querySelectorAll('#board .b-task').length).catch(() => 0);
        if (d && Array.isArray(d.tasks) && d.tasks.length && n) break;
        await page.waitForTimeout(250);
      }
      await page.waitForTimeout(3000);   /* 遅れて走る保存・同期の見張りを1回りさせる */
      out['board' + round] = await page.evaluate(() => Array.from(document.querySelectorAll('#board .b-task')).map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
      out['ls' + round] = await page.evaluate(() => {
        const o = {};
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (/^(su_perf|su_report_auto|su_silent_)/.test(k)) continue;   /* 記録の控え（回数を送る部品 su-silent.js の控えは、置き換えた版にだけできる＝下で別に確かめる） */
          let v = localStorage.getItem(k);
          /* 縮めて書いた控え（頭が \u0001）は広げて比べる（縮めた文字は中身の時刻1つの違いで全体が変わるため） */
          if (v && v.charCodeAt(0) === 1 && window.LZString) { try { v = 'lz:' + window.LZString.decompressFromUTF16(v.slice(1)); } catch (e) { v = 'lz:（広げられない）'; } }
          o[k] = v;
        }
        return Object.keys(o).sort().map((k) => [k, o[k]]);
      });
      /* 控えへ書くのは5秒ごとか画面を隠す時なので、隠した印（visibilitychange）を送ってから読む（反証レビュー2回目の指摘3） */
      out['sq' + round] = await page.evaluate(() => {
        try { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); } catch (e) { /* 試験の道具 */ }
        return localStorage.getItem('su_silent_q');
      });   /* 回数の控え（su-silent.js・統合 0161） */
      out.notes.push(...(await page.evaluate(() => window.__notes)));
      await page.close();
    }
  } finally {
    await context.close();
  }
  const kv = {};
  for (const [k, v] of st.kv.kv) kv[k] = v && v.data;
  /* 送った要求は、書く要求（put など）は回数まで、読む要求（getRoster・get・pull・stateRev・ping）は送ったかどうかだけを比べる。
     読む要求は画面の見張りが時間で読み直すので、同じ版を2回開いても回数が1つずれる（getRoster×2／×3・CI で実測 2026-12-06）。
     書く回数・読んだ種類が変わった時は今までどおり違いとして出す */
  const READ = /^(?:master|sync):(?:get[A-Za-z]*|pull|stateRev|ping)$/;
  const reqCount = {};
  st.req.forEach((r) => { reqCount[r] = READ.test(r) ? 1 : (reqCount[r] || 0) + 1; });
  return {
    cmp: { board1: out.board1, board2: out.board2, ls1: out.ls1, ls2: out.ls2, server: Object.keys(kv).sort().map((k) => [k, kv[k]]),
      req: Object.keys(reqCount).sort().map((k) => (READ.test(k) ? k + '（読んだ）' : k + '×' + reqCount[k])), errors: st.errors, dialogs: st.dialogs, ext: st.ext,
      reports: st.reports.length },
    reportBodies: st.reports,
    silentQ: [out.sq1, out.sq2],
    notes: out.notes
  };
}

/* 違いを項目ごとに（端末の控え・サーバーの盤面は鍵ごとに）出す。違う文字の最初の所の前後だけを見せる */
function firstDiff(x, y) {
  let i = 0; while (i < x.length && x[i] === y[i]) i++;
  return { 前: x.slice(Math.max(0, i - 80), i + 160), 後: y.slice(Math.max(0, i - 80), i + 160) };
}
function diffKeys(a, b) {
  const out = [];
  for (const k of Object.keys(a)) {
    if (norm(a[k]) === norm(b[k])) continue;
    if (Array.isArray(a[k]) && a[k].every((r) => Array.isArray(r) && r.length === 2) && Array.isArray(b[k])) {
      const ma = new Map(a[k]), mb = new Map(b[k]);
      for (const key of new Set([...ma.keys(), ...mb.keys()])) {
        const x = norm(ma.has(key) ? ma.get(key) : '（無い）'), y = norm(mb.has(key) ? mb.get(key) : '（無い）');
        if (x !== y) out.push(Object.assign({ 項目: k + ' / ' + key }, firstDiff(x, y)));
      }
      continue;
    }
    out.push(Object.assign({ 項目: k }, firstDiff(norm(a[k]), norm(b[k]))));
  }
  return out;
}

try {
  console.log('\n— 置き換えた catch: ' + SITES + ' か所（置き換える前の版は記録の1文を取り除いて作る）—');
  t('置き換える前の版には記録の呼び出しが残っていない', !/wsCatchNote_\('c\./.test(OLD), null);
  t('置き換えた後の版は記録つきの catch を 407 か所以上持つ', SITES >= 407, SITES);
  /* 同じ版を2回開いて、そろえた後に違いが無い（比べ方が揺れない）ことを先に確かめる */
  const a1 = await run(NEW, 'A'), a2 = await run(NEW, 'A');
  const noise = diffKeys(a1.cmp, a2.cmp);
  t('比べ方の確かめ: 置き換えた後の版を2回開くと、そろえた後は同じ', noise.length === 0, noise);
  t('A: 盤面に札が並び、サーバーに今日の盤面が保存される', a1.cmp.board1.length > 0 && a1.cmp.server.some(([k, v]) => k === 'wsday_' + todayYmd() && v && v.tasks && v.tasks.length), { board: a1.cmp.board1.length });
  const LABEL = { A: 'ふつう', B: '端末の保存が失敗する', C: '記録の部品が無い＋保存の失敗', D: '記録の部品が壊れている＋保存の失敗' };
  for (const sc of ['A', 'B', 'C', 'D']) {
    const before = await run(OLD, sc), after = sc === 'A' ? a1 : await run(NEW, sc);
    const d = diffKeys(before.cmp, after.cmp);
    t(sc + '（' + LABEL[sc] + '）: 盤面・サーバーの盤面・送った要求・端末の控え・画面のエラー・窓が前と後で同じ', d.length === 0, d);
    t(sc + '（' + LABEL[sc] + '）: 不具合報告に「空のcatch」を送っていない（送った報告 ' + after.reportBodies.length + ' 件）', after.reportBodies.every((b) => b.indexOf('空のcatch') < 0), after.reportBodies.slice(0, 2));
    t(sc + '（' + LABEL[sc] + '）: 盤面に札が並ぶ（比べる中身がある）', after.cmp.board1.length > 0 && after.cmp.board2.length > 0, { b1: after.cmp.board1.length, b2: after.cmp.board2.length });
    t(sc + '（' + LABEL[sc] + '）: 画面のエラーなし・横取りしていない通信なし', after.cmp.errors.length === 0 && after.cmp.ext.length === 0, { errors: after.cmp.errors, ext: after.cmp.ext });
    const mine = after.notes.filter((n) => n.kind === '空のcatch');
    console.log('    （参考: ' + sc + ' の記録 ' + after.notes.length + ' 件・種類 ' + [...new Set(after.notes.map((n) => n.kind))].join('・') + '）');
    if (sc === 'D') t('D: 壊れた記録の部品にも「空のcatch」が渡った（渡した後の例外は外へ出ていない）', mine.length > 0, mine.length);
    if (sc === 'B') {
      t('B: 置き換えた後は「空のcatch」の記録が届く（場所は ws:c.… だけ・中身は例外の名前だけ）', mine.length > 0 && mine.every((n) => /^ws:c\.[A-Za-z0-9_$]+\.\d+$/.test(n.where) && /^[A-Za-z]+$|^例外$/.test(n.msg)),
        [...new Set(mine.map((n) => n.where + ' ' + n.msg))].slice(0, 20));
      if (/src="su-silent\.js/.test(NEW)) {
        let q = {};
        try { q = JSON.parse(after.silentQ[1] || '{}'); } catch (e) { q = { 崩れた控え: after.silentQ[1] }; }
        const ks = Object.keys(q);
        t('B: 回数の控え（su-silent.js）は 日|ws|場所の名前 と回数だけ', ks.length > 0 && ks.every((k) => /^\d{4}-\d{2}-\d{2}\|ws\|c\.[A-Za-z0-9_$]+\.\d+$/.test(k) && Number.isInteger(q[k]) && q[k] > 0), q);
      }
      console.log('    （参考: B で記録された場所 ' + [...new Set(mine.map((n) => n.where))].length + ' 種類: ' + [...new Set(mine.map((n) => n.where))].slice(0, 12).join('・') + '）');
    }
    if (sc === 'A' || sc === 'B') t(sc + ': 置き換える前の版は「空のcatch」を記録しない', before.notes.every((n) => n.kind !== '空のcatch'), before.notes.filter((n) => n.kind === '空のcatch').slice(0, 3));
    if (sc === 'A') console.log('    （参考: A で記録された「空のcatch」 ' + mine.length + ' 件・場所 ' + [...new Set(mine.map((n) => n.where))].join('・').slice(0, 300) + '）');
  }
} catch (e) {
  fail++;
  console.log('  ✗ 試験の道具が途中で止まりました  → ' + String(e && e.stack || e).slice(0, 800));
} finally {
  await browser.close();
  await srv.close();
}
console.log(`\n合計: ${pass} 件成功 / ${fail} 件失敗`);
process.exit(fail ? 1 : 0);
