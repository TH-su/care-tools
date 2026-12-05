/* 業務画面の同時読み込みの指示（preload）の試験（2026-12-03）
   実行: node check/unit/preload_sync_test.js
   守ること:
     ・CSP の meta（道具の印 data-su-csp つき・手で書いた印の無いもの）がある画面は、メニューと別の正本から配る3画面を除き、頭に印つきの区画（su-preload）を持つ
       （CSP の meta があると Chrome の先読みが止まり、部品が1本ずつ順に読まれて開くのが遅くなるため）
     ・区画の指示は、その画面の <script src> と1本ずつ同じ住所（?v= まで同じ）・同じ並び・as="script"・crossorigin なし
       （部品の版を上げて片方だけ直すと、同じ部品を二重に読む・先読みが無駄になるので落とす）
     ・区画は CSP の meta の後、最初のスクリプトより前
   直し方: node check/preload.mjs --write
   画面のコードは書き換えず、ソースを読むだけ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const EXCLUDE = ['index.html', 'work-schedule.html', 'shift-app.html', 'shift-analyzer.html'];
/* 別の正本から配る3画面は、組み立ての道具（build.sh が node check/preload.mjs --file を呼ぶ）が区画を入れる（2026-12-05）。
   2026-12-05 に3画面とも区画つきで配った。以後は区画が必ずあること（古い組み立て・手で直した写しから配って消えた時に落とす・反証レビュー 2026-12-05）と、
   ほかの画面と同じ決まりを確かめる */
const SEP = ['work-schedule.html', 'shift-app.html', 'shift-analyzer.html'];
/* CSP の meta: 道具が指紋を入れる印つき（data-su-csp）と、手で書いた印の無い CSP（スクリプトは同じサイトだけ）の両方（2026-12-05） */
const CSP_RE = /<meta\b[^>]*\b(?:data-su-csp\b|http-equiv="Content-Security-Policy")[^>]*>/;

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}

function scriptSrcs(html) {
  const h = html.replace(/<!--[\s\S]*?-->/g, '');
  const out = [];
  for (const m of h.matchAll(/<script\b([^>]*)>/g)) {
    const src = (/\ssrc="([^"]+)"/.exec(m[1]) || [])[1];
    if (!src || /\stype="module"/.test(m[1])) continue;
    if (!out.includes(src)) out.push(src);
  }
  return out;
}

let files;
try {
  files = execSync('git ls-files "*.html"', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && !f.includes('/'));
} catch (e) {
  files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
}
const csp = files.filter((f) => CSP_RE.test(fs.readFileSync(path.join(ROOT, f), 'utf8')));
const targets = csp.filter((f) => !EXCLUDE.includes(f));

console.log('業務画面の同時読み込みの指示');
t('0 対象の画面が20以上ある（CSP の meta のある画面を見つけられている）', targets.length >= 20, targets.length);

const sepWith = csp.filter((f) => SEP.includes(f));
t('0b 別の正本から配る3画面がそろっている（CSP の meta つき）', sepWith.length === SEP.length, sepWith);
for (const f of targets.concat(sepWith)) {
  const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const blk = /<!-- su-preload:[\s\S]*?<!-- \/su-preload -->/.exec(html);
  if (!blk) {
    const how = SEP.includes(f) ? 'この画面は別の正本から配る。正本の build.sh（care-tools の check/preload.mjs --file を呼ぶ）で組み立てて配り直す' : 'node check/preload.mjs --write ' + f;
    t(f + ': 区画がある（' + how + '）', false, '区画なし'); continue;
  }
  const links = [...blk[0].matchAll(/<link\b[^>]*>/g)].map((m) => m[0]);
  const hrefs = links.map((l) => (/\shref="([^"]+)"/.exec(l) || [])[1]);
  const srcs = scriptSrcs(html);
  const cspAt = CSP_RE.exec(html).index;
  const firstScript = html.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length)).search(/<script\b/);
  t(f + ': 指示と部品が同じ住所・同じ並び（' + srcs.length + '本）', JSON.stringify(hrefs) === JSON.stringify(srcs), { pre: hrefs, srcs });
  t(f + ': どれも preload・as="script"・crossorigin なし',
    links.length > 0 && links.every((l) => /\srel="preload"/.test(l) && /\sas="script"/.test(l) && !/crossorigin/.test(l)), links);
  const nBegin = (html.match(/<!-- su-preload:/g) || []).length, nEnd = (html.match(/<!-- \/su-preload -->/g) || []).length;
  const allPre = (html.match(/<link\b[^>]*\brel="preload"[^>]*\bas="script"[^>]*>/g) || []).length;
  t(f + ': 区画は1つだけ（始まりと終わりの印が1つずつ）・区画の外にスクリプトの preload が無い', nBegin === 1 && nEnd === 1 && allPre === links.length, { nBegin, nEnd, allPre, inBlock: links.length });
  t(f + ': 区画は CSP の meta の後・最初のスクリプトより前', blk.index > cspAt && (firstScript < 0 || blk.index < firstScript), { blk: blk.index, cspAt, firstScript });
}

/* メニューに道具の区画を入れていない（メニューは手で持つ指示） */
for (const f of EXCLUDE.filter((x) => files.includes(x) && !SEP.includes(x))) {
  const html = fs.readFileSync(path.join(ROOT, f), 'utf8');
  t(f + ': 道具の区画を入れていない（対象外の画面）', !/<!-- su-preload:/.test(html), '');
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
