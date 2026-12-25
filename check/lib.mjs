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
 * （本番の記録に、試験のブラウザからの device_config_get の 502 と、device-seen への事前確認が残っていた）。
 * 止めは2段:
 *   1 横取り … この部品から開くブラウザの全部の窓口（newContext・newPage・launchPersistentContext）に、いちばん最初の横取りとして
 *     「Supabase（*.supabase.co）と GAS（script.google.com・script.googleusercontent.com）への通信は止める」を置く。
 *     横取りは後から足したものが先に効くので、各試験の偽物の答えは今までどおり先に答え、どこも答えなかった（fallback した）通信だけが来る。
 *     止めた通信は標準エラーに「本番へ出かけた通信を止めました」と出す（GAS は住所を伏せて「…」だけ・Supabase は関数名まで・本文は出さない）。
 *   2 名前の引き当て … ページを閉じる・読み込み直す最中（pagehide の sendBeacon・keepalive の fetch）の要求と WebSocket は横取りを通らないため、
 *     ブラウザの起動の引数 --host-resolver-rules で同じ相手の名前を「無い」にする（横取りした偽物の答えは名前を引かないので今までどおり）。
 *     通信が中継（環境変数 HTTPS_PROXY）を通る所では、名前を中継の側で引くため、この止めだけでは要求が中継まで出ていた（2026-12-23 に実測）。
 *     そこで起動の引数 --proxy-server=direct:// を足し、試験のブラウザは環境の中継を使わない（中継の無い所での動きは変わらない）。
 *     --no-proxy-server は、軽い版のブラウザ（headless shell）に効かないので使わない（2026-12-23 に実測）。
 *     自分で中継を渡した試験（proxy・--proxy-server など）には足さない。
 * 本物へ出す必要のある道具だけ、環境変数 SU_CHECK_LIVE_NET=1 で外せる。 */
const LIVE_RE = /^https:\/\/([a-z0-9-]+\.supabase\.co|script\.google\.com|script\.googleusercontent\.com)\//i;
const LIVE_DNS = 'MAP *.supabase.co ~NOTFOUND, MAP script.google.com ~NOTFOUND, MAP script.googleusercontent.com ~NOTFOUND';
export const liveNetHits = [];
export const __liveLaunchArgs = [];   /* 試験（live_net_guard_test.js）が起動の引数を確かめるため */
function liveWhere(u) {
  const x = new URL(u);
  if (/supabase\.co$/i.test(x.hostname)) return x.origin + x.pathname;
  return x.origin + '/…';   /* GAS はデプロイの番号・ドメインを含むので住所を出さない */
}
function liveGuard(route) {
  const where = liveWhere(route.request().url());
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
/* 起動の引数に、名前の引き当ての止め（呼んだ側が同じ引数を渡していれば、その後ろに足す）と、環境の中継を使わない印を足す */
function withDns(opts) {
  const o = Object.assign({}, opts || {});
  const args = Array.isArray(o.args) ? o.args.slice() : [];
  const i = args.findIndex((a) => String(a).startsWith('--host-resolver-rules='));
  if (i >= 0) args[i] = args[i] + ', ' + LIVE_DNS;
  else args.push('--host-resolver-rules=' + LIVE_DNS);
  if (!o.proxy && !args.some((a) => /^--(proxy-server|proxy-pac-url|proxy-auto-detect)/.test(String(a)))) args.push('--proxy-server=direct://');
  o.args = args;
  __liveLaunchArgs.push(...args.filter((a) => /^--(host-resolver-rules|proxy-server)=/.test(String(a))));
  return o;
}
function guardLiveNet(pw) {
  if (!pw || pw.__suLiveGuard || process.env.SU_CHECK_LIVE_NET === '1') return pw;
  const bt = pw.chromium;
  if (bt && typeof bt.launch === 'function') {
    const l = bt.launch.bind(bt);
    bt.launch = (opts) => l(withDns(opts)).then(guardBrowser);
    if (typeof bt.launchPersistentContext === 'function') {
      const lp = bt.launchPersistentContext.bind(bt);
      bt.launchPersistentContext = (dir, opts) => lp(dir, withDns(opts)).then(guardContext);
    }
  }
  /* 止めは chromium だけに置いているので、ほかのブラウザでは開かせない */
  for (const k of ['firefox', 'webkit']) {
    const o = pw[k];
    if (o) o.launch = o.launchPersistentContext = () => Promise.reject(new Error('試験のブラウザは chromium だけを使ってください（本番への通信の止めが ' + k + ' には無いため）'));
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
