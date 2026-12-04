/* 部品の同時読み込みの指示（preload）を業務画面の頭に作る道具（2026-12-03）
 *
 *   node check/preload.mjs --write            対象の全画面の指示を作り直す（画面の部品の ?v= を上げたら必ず回す）
 *   node check/preload.mjs --write a.html     指定した画面だけ
 *   node check/preload.mjs --check            全画面の指示が今の <script src> と合っているかを確かめる（CI の試験 preload_sync_test も同じ判定）
 *   node check/preload.mjs --file <絶対パス>   別の正本から配る3画面の組み立て（build.sh）が、組み立てた画面に指示を入れる（2026-12-05）
 *
 * なぜ要るか:
 *   画面の頭に CSP の meta（道具の印 data-su-csp つき・手で書いた印の無いもの）があると、Chrome は先読み（preload scanner）を止め、
 *   本文の末尾の部品（script src）を1本読み終えるごとに次を取りに行く（1本ずつ順に読む）。
 *   部品が20〜36本ある画面では、開くたびに「部品の数 × 往復の時間」だけ待たされていた。
 *   メニュー（index.html）は 2026-10-29 から同じ指示を手で持っている（試験 menu_preload_test）。
 *   この道具は、メニューを除く CSP のある画面に、同じ指示を印つきの区画で入れる。別の正本から配る3画面は、組み立て（build.sh）が
 *   --file で入れる。区画が入った後の3画面は --write・--check でもほかの画面と同じに扱う（care-tools 側で版を直接上げた時に直せるように）。
 *
 * 決まり:
 *   ・区画は CSP の meta のすぐ後に置き、印 <!-- su-preload --> 〜 <!-- /su-preload --> の間だけを書き換える
 *   ・指示は下の <script src> と同じ住所（?v= まで同じ）・同じ並び・as="script"・crossorigin なし
 *     （同じ物として使い回され、二重に読まない。読む順番と中身は変わらない）
 *   ・HTML のコメントの中の <script> は数えない（ブラウザも読まない）
 *   ・画面の見た目・動き・印刷は変えない（link は head の中で、表示されない）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/* 対象から外す画面: メニューは手で持つ指示がある・ワークスケジュールとシフトの3画面は別の正本から配る（3画面は区画がある時だけ対象・SEP） */
export const EXCLUDE = ['index.html', 'work-schedule.html', 'shift-app.html', 'shift-analyzer.html'];
export const SEP = ['work-schedule.html', 'shift-app.html', 'shift-analyzer.html'];
const hasBlock = (html) => /<!-- su-preload:/.test(html);

const BEGIN = '<!-- su-preload: 部品を同時に読み始める指示。下の部品と同じ並び・同じ版（CSP の meta があると先読みが止まり1本ずつ読まれるため）。部品の版を上げたら check/preload.mjs で作り直す -->';
const END = '<!-- /su-preload -->';
/* 区画は全部外す（衝突の解き残しで2つになった・終わりの印が消えた区画も残さない・反証レビュー 2026-12-03） */
const BLOCK_RE = /\n?<!-- su-preload:[\s\S]*?<!-- \/su-preload -->/g;
const STRAY_RE = /\n?<!-- (?:su-preload:[^>]*|\/su-preload) -->/g;
const LINK_RE = /\n?<link rel="preload" as="script" href="[^"]*">/g;
/* CSP の meta: 道具が指紋を入れる印つき（data-su-csp）と、手で書いた印の無い CSP（スクリプトは同じサイトだけ）の両方（2026-12-05） */
const CSP_RE = /<meta\b[^>]*\b(?:data-su-csp\b|http-equiv="Content-Security-Policy")[^>]*>/;

export function scriptSrcs(html) {
  const h = html.replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  for (const m of h.matchAll(/<script\b([^>]*)>/g)) {
    const attrs = m[1];
    const src = (/\ssrc="([^"]+)"/.exec(attrs) || [])[1];
    if (!src) continue;
    if (/\stype="module"/.test(attrs)) continue;
    if (!out.includes(src)) out.push(src);
  }
  return out;
}

export function buildBlock(srcs) {
  return [BEGIN, ...srcs.map((s) => '<link rel="preload" as="script" href="' + s + '">'), END].join('\n');
}

export function render(html) {
  const csp = CSP_RE.exec(html);
  if (!csp) return null;
  const block = buildBlock(scriptSrcs(html));
  /* 道具が作る形の preload（区画の外に取り残された行も）を全部外してから1つだけ入れ直す */
  const without = html.replace(BLOCK_RE, '').replace(STRAY_RE, '').replace(LINK_RE, '');
  const m = CSP_RE.exec(without);
  const at = m.index + m[0].length;
  return without.slice(0, at) + '\n' + block + without.slice(at);
}

export function targets() {
  const files = execSync('git ls-files "*.html"', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
    .filter((f) => !f.includes('/') && (!EXCLUDE.includes(f) || SEP.includes(f)));
  return files.filter((f) => {
    const h = fs.readFileSync(path.join(ROOT, f), 'utf8');
    return CSP_RE.test(h) && (!SEP.includes(f) || hasBlock(h));
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  /* 組み立てた1枚に入れる（別の正本の build.sh 用）。CSP の meta が無い・読めない時は 1 で止める（組み立てを止める側に倒す） */
  if (args[0] === '--file') {
    const p = args[1];
    let html = null;
    try { html = fs.readFileSync(p, 'utf8'); } catch (e) { html = null; }
    const next = html === null ? null : render(html);
    if (next === null) { console.error('先読みの指示を入れられません（ファイルが無いか CSP の meta が無い）: ' + p); process.exit(1); }
    fs.writeFileSync(p, next);
    console.log('  ✎ ' + path.basename(p) + '（部品 ' + scriptSrcs(html).length + '本）');
    process.exit(0);
  }
  const write = args.includes('--write');
  const check = args.includes('--check');
  if (!write && !check) { console.error('使い方: node check/preload.mjs --write [画面.html …] | --check'); process.exit(2); }
  const named = args.filter((a) => a.endsWith('.html'));
  /* ファイル名を渡した時も対象外の画面には入れない（メニューは手で持つ指示・3画面は区画がまだ無い時は別の正本の組み立てに任せる・反証レビュー 2026-12-03・12-05） */
  const skipped = named.filter((f) => {
    const b = path.basename(f);
    if (!EXCLUDE.includes(b)) return false;
    if (!SEP.includes(b)) return true;
    try { return !hasBlock(fs.readFileSync(path.join(ROOT, f), 'utf8')); } catch (e) { return true; }
  });
  skipped.forEach((f) => console.log('  … ' + f + '（対象外の画面なので何もしない）'));
  const list = named.length ? named.filter((f) => !skipped.includes(f)) : targets();
  let bad = 0, changed = 0;
  for (const f of list) {
    const p = path.join(ROOT, f);
    const html = fs.readFileSync(p, 'utf8');
    const next = render(html);
    if (next === null) { console.log('  … ' + f + '（CSP の meta が無いので対象外）'); continue; }
    if (next === html) { console.log('  ✓ ' + f); continue; }
    if (write) { fs.writeFileSync(p, next); changed++; console.log('  ✎ ' + f + '（作り直した・部品 ' + scriptSrcs(html).length + '本）'); }
    else { bad++; console.log('  ✗ ' + f + '（指示が部品と合っていない → node check/preload.mjs --write ' + f + '）'); }
  }
  console.log(write ? '作り直した画面: ' + changed : (bad ? '合っていない画面: ' + bad : '全画面の指示が部品と合っています'));
  process.exit(bad ? 1 : 0);
}
