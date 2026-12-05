/* check/lib.mjs — 検証道具の共通部品（2026-10-04 新設）
 *
 * ・playwright は check/node_modules → /opt/node-tools（クラウドの作業環境）→ NODE_PATH の順で探す
 * ・静的サーバーは Node 標準の http だけで立てる（依存を増やさない）
 * ・画面の一覧 PAGES は「公開ホワイトリストにある HTML」から機械的に作る（移転案内の kotowaza は除く）
 */
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);

export function loadPlaywright() {
  const c = ['playwright', '/opt/node-tools/node_modules/playwright'];
  for (const p of (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)) c.push(path.join(p, 'playwright'));
  for (const name of c) { let pw = null; try { pw = require(name); } catch (e) { /* 次を試す */ } if (pw) return guardLiveNet(pw); }
  throw new Error('playwright が見つかりません。check/ で `npm install` を実行するか、NODE_PATH を設定してください。');
}

/* 本番へ出かける通信の止め（2026-12-05）。
 * 試験が偽のログイン（sb-…-auth-token）を入れたまま、横取りしていない Supabase の関数を呼ぶと、本物の共通 DB に届いていた
 * （本番の記録に、試験のブラウザからの device_config_get の 502 が2件残っていた）。
 * そこで、この部品から開くブラウザの全部の窓口（newContext・newPage）に、いちばん最初の横取りとして
 * 「Supabase（*.supabase.co）と GAS（script.google.com・script.googleusercontent.com）への通信は止める」を置く。
 * 横取りは後から足したものが先に効くので、各試験の偽物の答えは今までどおり先に答え、どこも答えなかった（fallback した）通信だけがここへ来る。
 * 止めた通信は1回ずつ標準エラーに「本番へ出かけた通信を止めました」と住所（関数名まで・本文は出さない）を出す。
 * 止めるのは本番への通信だけで、同じサイトのファイル・偽の住所（CHECK-FIXTURE-DUMMY など）は今までどおり。
 * 本物へ出す必要のある道具だけ、環境変数 SU_CHECK_LIVE_NET=1 で外せる。 */
const LIVE_RE = /^https:\/\/([a-z0-9-]+\.supabase\.co|script\.google\.com|script\.googleusercontent\.com)\//i;
export const liveNetHits = [];
function liveGuard(route) {
  const u = route.request().url();
  if (/\/macros\/s\/CHECK-FIXTURE-/.test(u)) return route.fallback();
  const where = u.split('?')[0].replace(/\/macros\/s\/[^/]+/, '/macros/s/…');
  liveNetHits.push(where);
  process.stderr.write('本番へ出かけた通信を止めました: ' + route.request().method() + ' ' + where + '\n');
  return route.abort('blockedbyclient');
}
function guardContext(ctx) {
  if (!ctx || ctx.__suLiveGuard) return Promise.resolve(ctx);
  ctx.__suLiveGuard = true;
  return ctx.route(LIVE_RE, liveGuard).then(() => ctx);
}
function guardBrowser(b) {
  if (!b || b.__suLiveGuard) return b;
  b.__suLiveGuard = true;
  const nc = b.newContext.bind(b), np = b.newPage.bind(b);
  b.newContext = (...a) => nc(...a).then(guardContext);
  b.newPage = (...a) => np(...a).then((p) => guardContext(p.context()).then(() => p));
  return b;
}
function guardLiveNet(pw) {
  if (!pw || pw.__suLiveGuard || process.env.SU_CHECK_LIVE_NET === '1') return pw;
  for (const k of ['chromium', 'firefox', 'webkit']) {
    const bt = pw[k];
    if (!bt || typeof bt.launch !== 'function') continue;
    const l = bt.launch.bind(bt);
    bt.launch = (...a) => l(...a).then(guardBrowser);
    if (typeof bt.launchPersistentContext === 'function') {
      const lp = bt.launchPersistentContext.bind(bt);
      bt.launchPersistentContext = (...a) => lp(...a).then(guardContext);
    }
  }
  pw.__suLiveGuard = true;
  return pw;
}

/* 検証の対象にする画面。ホワイトリスト（.gitignore の !/xxx.html）から読む */
export function listPages(repoDir) {
  const gi = fs.readFileSync(path.join(repoDir, '.gitignore'), 'utf8');
  const pages = [];
  for (const line of gi.split('\n')) {
    const m = line.match(/^!\/([A-Za-z0-9_.-]+\.html)\s*$/);
    if (m && m[1] !== 'kotowaza-jiten.html') pages.push(m[1]);
  }
  return pages.sort();
}

export function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = (i + 1 < argv.length && !argv[i + 1].startsWith('--')) ? argv[++i] : 'true';
      out[k] = v;
    } else out._.push(a);
  }
  return out;
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };

/* 配布物をそのまま配る静的サーバー。GitHub Pages と同じく「ファイルがあれば返す・無ければ 404」だけ
   opts.facilityProfile（2026-11-02・施設の差し替えの試験 facility-swap.mjs）: 施設情報（オブジェクトか JSON の文字）を渡すと、
   /facility-profile.json の要求にはそれをメモリから返す（ファイルは書かない）。渡さない時は今までどおり */
export function startServer(dir, port = 0, opts = {}) {
  const root = path.resolve(dir);
  const fpBody = opts && opts.facilityProfile != null
    ? (typeof opts.facilityProfile === 'string' ? opts.facilityProfile : JSON.stringify(opts.facilityProfile)) : null;
  const server = http.createServer((req, res) => {
    try {
      let p = decodeURIComponent((req.url || '/').split('?')[0]);
      if (p.endsWith('/')) p += 'index.html';
      if (fpBody != null && p === '/facility-profile.json') {
        res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
        res.end(fpBody);
        return;
      }
      let file = path.normalize(path.join(root, p));
      /* 本番の施設情報（facility-profile.json）は公開リポジトリに無い（2026-10-14〜・配信の時だけ置く）。
         撮影・手元の確かめの道具に限り、無ければ架空の見本を返す＝CI でも毎回同じ見本で撮れる。本番の画面は見本を読まない */
      if (p === '/facility-profile.json' && !fs.existsSync(file)) file = path.join(root, 'facility-profile.sample.json');
      if (!(file === root || file.startsWith(root + path.sep)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    } catch (e) { res.writeHead(500); res.end('error'); }
  });
  return new Promise((ok) => {
    server.listen(port, '127.0.0.1', () => {
      const url = 'http://127.0.0.1:' + server.address().port;
      ok({ url, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

/* PDF のページ数。pdfinfo があればそれを使い、無ければ /Type /Page の数を数える（Chromium の PDF は非圧縮で数えられる） */
export function pdfPages(file) {
  try {
    const out = execFileSync('pdfinfo', [file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(/Pages:\s+(\d+)/);
    if (m) return Number(m[1]);
  } catch (e) { /* pdfinfo が無い */ }
  const buf = fs.readFileSync(file, 'latin1');
  const n = (buf.match(/\/Type\s*\/Page(?![s])/g) || []).length;
  return n || null;
}

export function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }
export function readJson(f, fallback = null) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return fallback; } }
export function writeJson(f, obj) { fs.writeFileSync(f, JSON.stringify(obj, null, 2)); }

/* 画面の時計を止める日時（スクリーンショットの「印刷日」「今日」が走らないように） */
export const FIXED_TIME = new Date('2026-01-14T09:00:00+09:00');
