/* check/help-alias-pick.mjs — 毎週の定期タスク（check/routine/weekly-help-alias.md）が、見つからなかった語の上位から節の言い換えを選んで足す道具（2026-12-08 本人の決定 1）
 *
 *   node check/help-alias-pick.mjs --rows <回数のJSON> [--top 10] [--skip <外す語のファイル>] [--apply] [--date YYYY-MM-DD]
 *
 *   <回数のJSON>: [{"v": "v-…", "n": 回数}, …]（共通 DB の help_miss_words を語の印ごとに足したもの・多い順でなくてよい）
 *   出力（標準出力の JSON）: { picked: [{w, v, n, sec}], skipped: [{w|v, n, why}] }
 *     why: unknown（今の語の一覧に無い印）・deny（氏名・病名に当たりうる語・ひらがなで始まる語）・already（もう言い換えにある）・
 *          skip（--skip のファイルに書いた語か語の印＝入居者の氏名の指紋に当たった語・人が氏名・病名と見た語・前に代表者が閉じた PR の語）・
 *          no-sec（使い方に節のある画面に出ない語＝節の文を足す候補）・multi-sec（節のある画面の2つ以上に出る語＝どの節か決められない）・
 *          overlap（この語を含むほかの語が別の画面の語で、足すとその語まで別の節に当たってしまう）・not-hit（足しても見つからない）
 *   ★「語だけで探せばもう見つかる」語も外さない。回数は「入居者マスタを見たい」のような長い言葉の中の語に付くので、
 *     語だけで当たっても長い言葉は見つかっていない（反証レビュー 2026-12-08）。
 *   --apply: picked を help-alias.js の末尾に足し、help.html の help-alias.js の ?v= を --date（既定は今日・日本時間）に上げる。
 *            同じ日にもう上げてあれば .2 を付ける。足した後に、本物の help.html で全部「見つかった」に入るかを確かめ、入らない語は足さない。
 *
 * 語は回数の多い順に、上の理由で外したものを飛ばして --top 語まで選ぶ（足せる語が少なければ少ないまま）。
 * 外へは通信しない。氏名・病名の最後の止め（入居者の氏名の指紋で照らす）は指示書の手順でこの道具の後に行う。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const C = require(path.join(ROOT, 'help-find-calc.js'));
const args = parseArgs(process.argv.slice(2));
const TOP = Math.max(1, Math.min(20, Number(args.top) || 10));
const fresh = (f) => { const p = path.join(ROOT, f); delete require.cache[p]; return require(p); };
const V = fresh('help-vocab.js');
const ALIAS = fresh('help-alias.js');
const H = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8');

if (!args.rows || !fs.existsSync(args.rows)) { console.error('--rows <回数のJSON> が要ります'); process.exit(2); }
let rows;
try { rows = JSON.parse(fs.readFileSync(args.rows, 'utf8')); } catch (e) { console.error('回数のJSONが読めません'); process.exit(2); }
if (!Array.isArray(rows)) { console.error('回数のJSONは配列にしてください'); process.exit(2); }

/* help.html の索引（help-find.js と同じ範囲） */
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const RAW = [];
for (const m of H.matchAll(/<section class="cd(?: hs)?" id="sec-([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/section>/g)) {
  const key = m[1], body = m[2];
  const screen = strip((/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(body) || [])[1] || '');
  const dls = [...body.matchAll(/<dl class="hs-faq">([\s\S]*?)<\/dl>/g)].map((x) => x[1])
    .concat([...body.matchAll(/<details[\s\S]*?<\/details>/g)].flatMap((d) => [...d[0].matchAll(/<dl class="sup">([\s\S]*?)<\/dl>/g)].map((x) => x[1])));
  for (const dl of dls) for (const p of dl.matchAll(/<dt(?: id="[a-z0-9-]+")?>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) RAW.push({ sec: key, screen, title: strip(p[1]), text: strip(p[2]) });
}
const IDX = C.prep(RAW);
const SECS = new Set(IDX.map((e) => e.sec));

const byId = new Map(V.map((p) => [C.vocabId(p[0]), p]));
const sum = new Map();
for (const r of rows) {
  const v = r && typeof r.v === 'string' ? r.v : '', n = Math.floor(Number(r && r.n) || 0);
  if (!/^v-[0-9a-z]{1,7}$/.test(v) || n < 1) continue;
  sum.set(v, (sum.get(v) || 0) + n);
}
const order = [...sum.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
const have = new Set(ALIAS.map((p) => C.norm(p[0])));
const skipSet = new Set(args.skip && fs.existsSync(args.skip) ? fs.readFileSync(args.skip, 'utf8').split('\n').map((x) => C.norm(x)).filter(Boolean) : []);
/* 語ごとの画面（節）。足す語を含むほかの語が、その節に無い画面の語なら overlap */
const secsOf = (p) => (p[1] || '').split(' ').filter(Boolean);
if (args.skip && !fs.existsSync(args.skip)) { console.error('--skip のファイルがありません'); process.exit(2); }
const picked = [], skipped = [];
for (const [v, n] of order) {
  if (picked.length >= TOP) break;
  const p = byId.get(v);
  if (!p) { skipped.push({ v, n, why: 'unknown' }); continue; }
  const w = p[0];
  if (C.denyWord(w)) { skipped.push({ w, n, why: 'deny' }); continue; }
  if (/^[ぁ-ゟー]/.test(w)) { skipped.push({ w, n, why: 'deny' }); continue; }
  if (skipSet.has(w) || skipSet.has(v)) { skipped.push({ v, n, why: 'skip' }); continue; }
  if (have.has(w)) { skipped.push({ w, n, why: 'already' }); continue; }
  const secs = secsOf(p).filter((s) => SECS.has(s));
  if (!secs.length) { skipped.push({ w, n, why: 'no-sec' }); continue; }
  if (secs.length > 1) { skipped.push({ w, n, why: 'multi-sec' }); continue; }
  const sec = secs[0];
  if (V.some((q) => q[0] !== w && q[0].includes(w) && !secsOf(q).includes(sec))) { skipped.push({ w, n, why: 'overlap' }); continue; }
  const r = C.search(IDX, w, '', ALIAS.concat([[w, sec]])), k = C.countKey(w, r);
  if (!k || k.k !== 'hit') { skipped.push({ w, n, why: 'not-hit' }); continue; }
  picked.push({ w, v, n, sec });
}

if (args.apply === 'true' && picked.length) {
  const af = path.join(ROOT, 'help-alias.js');
  let src = fs.readFileSync(af, 'utf8');
  const m = /(  var A = \[\n)([\s\S]*?)(\n?  \];)/.exec(src);
  if (!m) { console.error('help-alias.js の並びの形が読めません'); process.exit(2); }
  const cur = m[2].trim();
  const add = picked.map((x) => '    ' + JSON.stringify([x.w, x.sec])).join(',\n');
  const body = cur ? m[2].replace(/\s+$/, '') + ',\n' + add : add;
  src = src.slice(0, m.index) + m[1] + body + '\n  ];' + src.slice(m.index + m[0].length);
  fs.writeFileSync(af, src);
  /* help.html の ?v= を上げる */
  const day = args.date && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : C.jstDay(Date.now());
  const hp = path.join(ROOT, 'help.html');
  let h = fs.readFileSync(hp, 'utf8');
  const mv = /help-alias\.js\?v=([0-9-]+(?:\.\d+)?)/.exec(h);
  if (!mv) { console.error('help.html に help-alias.js の読み込みがありません'); process.exit(2); }
  let next = day;
  if (mv[1].startsWith(day)) { const k = /\.(\d+)$/.exec(mv[1]); next = day + '.' + (k ? Number(k[1]) + 1 : 2); }
  h = h.split('help-alias.js?v=' + mv[1]).join('help-alias.js?v=' + next);
  fs.writeFileSync(hp, h);
  /* 足した後に確かめる */
  const after = fresh('help-alias.js');
  const bad = picked.filter((x) => { const k = C.countKey(x.w, C.search(IDX, x.w, '', after)); return !k || k.k !== 'hit'; });
  if (bad.length) { console.error('足した後に見つからない語があります: ' + bad.length + '語'); process.exit(1); }
}
console.log(JSON.stringify({ picked, skipped }, null, 2));
