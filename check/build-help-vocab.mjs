/* check/build-help-vocab.mjs — 使い方の「見つからなかった言葉」を数える語の一覧（help-vocab.js）を作る（2026-12-08 本人の決定 1）
 *
 *   node check/build-help-vocab.mjs            … help-vocab.js を書き直す
 *   node check/build-help-vocab.mjs --check    … 書き直さず、今の help-vocab.js と同じかだけを見る（違えば終了コード 1）
 *   node check/build-help-vocab.mjs --bump YYYY-MM-DD … 書き直して中身が変わった時だけ、読み込む画面（help.html・shadow-check.html）の
 *                                                      help-vocab.js の ?v= をその日に上げる（同じ日にもう上げてあれば .2 …）
 *
 * 拾うのは、公開している直下の画面（git で追跡している *.html。使い方の頁 help.html と移転の案内 kotowaza-jiten.html を除く）の
 * ボタン・見出し・表の見出し・ラベル・開閉の見出し・枠の見出し・表の題の文だけ。
 * 選択肢（option）・入力の見本（placeholder）・スクリプトの中の文・使い方の頁の架空の見本は拾わない（氏名・病名・薬の名前が入りうるため）。
 * 文を区切り記号で切り、正規化（help-find-calc.js の norm と同じ）した 2〜12 字の語のうち、
 * 氏名・病名に当たりうる語（help-find-calc.js の denyWord）・漢字もカタカナも無い語（決まった英字の語 ASCII_OK を除く）・
 * 実名の一覧（check/.names.local がある時）に当たる語は入れない。
 * 入居者の氏名の指紋（代表者の Mac の ~/.claude/scripts/lib/resident_fp.py・名簿そのものは置かない）がある時は、全部の語を照らし、当たった語は入れない
 * （語は出さず、外した数だけを出す）。--require-fp を付けると、照らせない時は書かずに止める（終了コード 3・毎週の定期タスクが使う）。
 * 語の印（vocabId）は語だけから決まるので、一覧を作り直しても同じ語の印は変わらない。印が重なったら止める（終了コード 1）。
 * 外へは通信しない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const C = require(path.join(ROOT, 'help-find-calc.js'));
const OUT = path.join(ROOT, 'help-vocab.js');
const CHECK = process.argv.includes('--check');
const bi = process.argv.indexOf('--bump'), BUMP = bi > 0 && /^\d{4}-\d{2}-\d{2}$/.test(process.argv[bi + 1] || '') ? process.argv[bi + 1] : '';
if (bi > 0 && !BUMP) { console.error('--bump の後に YYYY-MM-DD を書いてください'); process.exit(2); }

/* 節のある画面（help-sec.js の SEC の鍵） */
const secSrc = fs.readFileSync(path.join(ROOT, 'help-sec.js'), 'utf8');
const SEC = new Set([...secSrc.matchAll(/^\s*'([a-z0-9-]+)':\s*'h-/gm)].map((m) => m[1]));

const pages = execFileSync('git', ['ls-files', '*.html'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
  .filter((f) => f && !f.includes('/') && f !== 'help.html' && f !== 'kotowaza-jiten.html').sort();

let names = [];
const nameFile = process.env.SU_NAME_GUARD_FILE || path.join(ROOT, 'check', '.names.local');
if (fs.existsSync(nameFile)) names = fs.readFileSync(nameFile, 'utf8').split('\n').map((s) => C.norm(s)).filter((s) => s.length >= 2);

/* 英字だけの語で拾うもの（職員が打ちそうな決まった語だけ。コードの名前は拾わない） */
const ASCII_OK = new Set(['pdf', 'csv', 'qr', 'a3', 'a4', 'excel', 'zip', 'heic', 'jpeg', 'jpg', 'png', 'url', 'google', 'line', 'wifi', 'ipad', 'iphone']);
const TAGS = ['button', 'h1', 'h2', 'h3', 'h4', 'th', 'label', 'summary', 'legend', 'caption'];
const SPLIT = /[\s　、。・,，.．:：;；/／|｜（）()「」『』【】［］[\]<>〈〉《》→←↑↓⇒▾▸▶◀▲▼◆◇■□●○★☆✓✔✕×＋+＝=…~〜!！?？"'“”‘’#＃%％&＆*＊@＠^｀`_＿\\—–-]+/;
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)));

const found = new Map();   // 語 → Set(節)
for (const f of pages) {
  let html = fs.readFileSync(path.join(ROOT, f), 'utf8');
  html = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<template[\s\S]*?<\/template>/gi, ' ').replace(/<select[\s\S]*?<\/select>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const sec = SEC.has(f.replace(/\.html$/, '')) ? f.replace(/\.html$/, '') : '';
  for (const tag of TAGS) {
    const re = new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '>', 'gi');
    for (const m of html.matchAll(re)) {
      const text = decode(m[1].replace(/<[^>]+>/g, ' ')).replace(/[\u{1F000}-\u{1FFFF}☀-➿️]/gu, ' ');
      for (const frag of text.split(SPLIT)) {
        const w = C.norm(frag);
        if (w.length < 2 || w.length > 12) continue;
        if (C.denyWord(w)) continue;
        if (/^[ぁ-ゟー]+$/.test(w)) continue;          // ひらがなだけの語は一般の言い回しなので拾わない
        if (/[${}]/.test(w)) continue;
        if (!/[\u30a0-\u30ff\u3400-\u9fff]/.test(w) && !ASCII_OK.has(w)) continue;   // 漢字・カタカナを含む語と、決まった英字の語だけ
        if (names.some((n) => w.includes(n) || n.includes(w))) continue;
        if (!found.has(w)) found.set(w, new Set());
        if (sec) found.get(w).add(sec);
      }
    }
  }
}

/* 入居者の氏名の指紋で照らす（当たった語は外す・語は出さない） */
const FP_LIB = process.env.RESIDENT_FP_LIB || path.join(process.env.HOME || '', '.claude', 'scripts', 'lib');
const REQUIRE_FP = process.argv.includes('--require-fp');
let fpNote = '氏名の指紋なし（未実施）';
if (fs.existsSync(path.join(FP_LIB, 'resident_fp.py'))) {
  const py = 'import sys,json\nsys.path.insert(0, sys.argv[1])\nimport resident_fp\nws = json.load(sys.stdin)\nout = []\nbad = 0\n' +
    'for i, w in enumerate(ws):\n    st, n = resident_fp.scan(w)\n    if st == "hit": out.append(i)\n    elif st != "clean": bad += 1\n' +
    'print(json.dumps({"hit": out, "bad": bad}))\n';
  const all = [...found.keys()];
  const r = spawnSync('python3', ['-c', py, FP_LIB], { input: JSON.stringify(all), encoding: 'utf8' });
  let res = null;
  try { res = JSON.parse(r.stdout); } catch (e) { res = null; }
  if (!res || r.status !== 0 || res.bad) {
    fpNote = '氏名の指紋で照らせなかった';
    if (REQUIRE_FP) { console.error('入居者の氏名の指紋で照らせませんでした（一覧・鍵が無いか古い）。一覧は書いていません。'); process.exit(3); }
  } else {
    res.hit.forEach((i) => found.delete(all[i]));
    fpNote = '氏名の指紋で照らし、' + res.hit.length + '語を外した';
  }
} else if (REQUIRE_FP) { console.error('入居者の氏名の指紋の道具がありません。一覧は書いていません。'); process.exit(3); }

const words = [...found.keys()].sort();
const ids = new Map();
for (const w of words) {
  const id = C.vocabId(w);
  if (ids.has(id)) { console.error('語の印が重なりました（' + id + '）。help-find-calc.js の vocabId を見直してください。'); process.exit(1); }
  ids.set(id, w);
}
const rows = words.map((w) => '    ' + JSON.stringify([w, [...found.get(w)].sort().slice(0, 4).join(' ')]));
const body = `/*
 * help-vocab.js — 使い方の「見つからなかった言葉」を数える、決まった語の一覧（2026-12-08 本人の決定 1）
 * ════════════════════════════════════════════════════════════════
 * ★この文書は check/build-help-vocab.mjs が作る（手で直さない）。公開している画面のボタン・見出し・表の見出し・ラベルの語だけで、
 *   氏名・病名に当たりうる語は入れていない。[語, 語が出る画面（使い方の節の印・空白区切り）] の並び。
 * ★見つからなかった言葉がこの一覧の語を含む時だけ、その語の印（help-find-calc.js の vocabId）を数える。一覧に無い言葉は数えない。
 */
(function (root) {
  'use strict';
  var V = [
${rows.join(',\n')}
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = V;
  else if (root && !root.HelpVocab) root.HelpVocab = V;
})(typeof window !== 'undefined' ? window : this);
`;
if (CHECK) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (cur !== body) { console.log('help-vocab.js が画面と合っていません（node check/build-help-vocab.mjs で作り直す）'); process.exit(1); }
  console.log('help-vocab.js は画面と同じです（' + words.length + '語）');
} else {
  const before = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  fs.writeFileSync(OUT, body);
  if (BUMP && before !== body) {
    for (const f of ['help.html', 'shadow-check.html']) {
      const fp = path.join(ROOT, f);
      let h = fs.readFileSync(fp, 'utf8');
      const mv = /help-vocab\.js\?v=([0-9-]+(?:\.\d+)?)/.exec(h);
      if (!mv) continue;
      let next = BUMP;
      if (mv[1].startsWith(BUMP)) { const k = /\.(\d+)$/.exec(mv[1]); next = BUMP + '.' + (k ? Number(k[1]) + 1 : 2); }
      h = h.split('help-vocab.js?v=' + mv[1]).join('help-vocab.js?v=' + next);
      fs.writeFileSync(fp, h);
    }
    console.log('中身が変わったので、help-vocab.js の ?v= を上げました');
  }
  console.log('help-vocab.js を作りました（' + words.length + '語・' + pages.length + '画面' + (names.length ? '・実名の一覧で照らした' : '・実名の一覧なし（未実施）') + '・' + fpNote + '）');
}
