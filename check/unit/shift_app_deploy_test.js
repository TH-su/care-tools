/* シフト作成（shift-app.html）の配信の門（2026-12-06 本人指示）
   実行: node check/unit/shift_app_deploy_test.js
   shift-app.html は正本（シフト作成・管理アプリの src）から deploy.sh が組み立てて PR で配る。この試験は「構文と純関数の試験」の中で回るので、
   ここで落ちた配信の PR は取り込まれない（main の必須チェック）。確かめるのは次の3つ:
     1. 見出しが共通の型（class に hdr か topbar）を持つ（判定は商用の点の物差し check/score-calc.mjs の hdr と同じ）
     2. 画面の中のスクリプトに esc の定義がちょうど1つ（正本の src/logic/esc.js の1か所。画面ごとの包み esc・escText・別名・写しを数える）
     3. 商用の点（静的の項目だけ・check/score-calc.mjs）の合計が、前の配信の shift-app.html より下がらない
        前の配信: PR では取り込む先（origin/<GITHUB_BASE_REF>）の shift-app.html。手元で作業中の変更がある時は HEAD の shift-app.html。
        それ以外（main への送信の後など）は HEAD の1つ前（first-parent＝取り込む前の main）。PR と同じ相手と比べる（反証レビュー 2026-12-06）。
        両方を今の物差しと今の部品の大きさで採点して比べる（物差しや部品が変わっただけで落ちないように）。
        前の版が読めない時は、GitHub の上（CI）では落とし、手元では「未実施」と出して3だけ省く（黙って通さない）。
   ★画面の中身・エラーの文面は出さない（件数・点・項目名だけ）。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..', '..');
const PAGE = 'shift-app.html';
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}

/* esc の定義を数える（コメントは score-calc の stripJsComments で外した後）。数える形:
   function esc( ／ esc = …（var・let・const・代入・function 式・矢印）／ { esc(…) { の短い書き方 ／ esc: function・esc: (…)=>。
   escText（前の app.js の包み）も同じに数える。{ esc: esc } のように名前を渡すだけの所は数えない */
function countEscDefs(js) {
  const pats = [
    /\bfunction\s+esc(?:Text)?\s*\(/g,
    /(?:^|[^\w.$])esc(?:Text)?\s*=(?![=>])/g,
    /\b(?:window|self|globalThis)\.esc(?:Text)?\s*=(?![=>])/g,
    /\{[^{}=]*(?<=[{\s,])esc(?:Text)?\s*(?=[,}])[^{}=]*\}\s*=(?![=>])/g,
    /[{,]\s*esc(?:Text)?\s*\([^()]*\)\s*\{/g,
    /(?:^|[^\w.$])esc(?:Text)?\s*:\s*(?:function\b|\([^()]*\)\s*=>|[\w$]+\s*=>)/g,
  ];
  return pats.reduce((n, re) => n + (js.match(re) || []).length, 0);
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 });
}
/* 前の配信の shift-app.html。{ html, from } か { html: null, why }（その版に shift-app.html が無い時は html: '' で「比べる相手なし」）
   PR と main への送信で同じものを比べる（取り込む前の main と、取り込んだ後の版）。git のどの失敗も「読めない」にし、比べる相手なしにしない */
function previousDeploy(current) {
  const exists = (rev) => { try { git(['cat-file', '-e', rev + '^{commit}']); return true; } catch (e) { return false; } };
  const read = (rev, label) => {
    if (!exists(rev)) return { html: null, why: label + ' が読めない（履歴が浅い・取り込む先が無い）' };
    let has = true;
    try { git(['cat-file', '-e', rev + ':' + PAGE]); } catch (e) { has = false; }
    if (!has) return { html: '', from: label };
    try { return { html: git(['show', rev + ':' + PAGE]), from: label }; } catch (e) { return { html: null, why: label + ' の shift-app.html が読めない' }; }
  };
  const baseRef = process.env.GITHUB_BASE_REF;
  if (baseRef) return read('origin/' + baseRef, '取り込む先 origin/' + baseRef);
  const head = read('HEAD', 'HEAD');
  if (head.html == null) return head;
  if (head.html !== current) return { html: head.html, from: 'HEAD（手元で作業中の変更と比べる）' };
  /* main への送信・手元で変更の無い時: 取り込んだコミット（HEAD）と、その1つ前（first-parent＝取り込む前の main）を比べる。
     PR の時の「取り込む先」と同じ相手になる。HEAD で shift-app.html が変わっていなければ同じものどうしで合格 */
  return read('HEAD^1', 'HEAD^1（取り込む前の main）');
}

(async () => {
  const S = await import(pathToFileURL(path.join(ROOT, 'check', 'score-calc.mjs')).href);
  const file = path.join(ROOT, PAGE);
  if (!fs.existsSync(file)) { say('shift-app.html がありません'); process.exit(1); }
  const html = fs.readFileSync(file, 'utf8');

  function readLocal(rel) {
    const f = path.normalize(path.join(ROOT, String(rel).replace(/^\.?\//, '')));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return null;
    return f;
  }
  /* check/score.mjs と同じ材料で採点する（動的の項目は測らない＝未測定で点から外す） */
  function score(h) {
    const assets = S.localAssets(h);
    const css = {}, sizes = {}, scripts = {};
    for (const c of assets.css) { const f = readLocal(c); if (f) css[path.basename(f)] = fs.readFileSync(f, 'utf8'); }
    for (const s of assets.scripts) {
      const f = readLocal(s);
      if (!f) continue;
      sizes[path.basename(f)] = fs.statSync(f).size;
      if (S.isOwnScript(PAGE, f)) scripts[path.basename(f)] = fs.readFileSync(f, 'utf8');
    }
    return S.scorePage(PAGE, h, { css, sizes, scripts, dynamic: {} });
  }
  const itemOf = (r, id) => { for (const a of Object.values(r.axes)) for (const it of a.items) if (it.id === id) return it; return null; };

  say('\n— 1. 見出しの型 —');
  const now = score(html);
  const hdr = itemOf(now, 'hdr');
  t('見出しが共通の型（class に hdr か topbar）を持つ', hdr && hdr.status === '合格', hdr && hdr.status);

  say('\n— 2. esc の定義は1つ —');
  /* 画面の中のスクリプトと、画面が読む部品 shift-app-*.js（2026-12-07 から画面のスクリプトはここにある）を合わせて数える */
  const parts = S.splitHtml(require('./shift-app-view.js').shiftAppView(ROOT, html));
  const js = parts.scripts.filter((s) => S.parseAttrs(s.attrs).src == null).map((s) => S.stripJsComments(s.body)).join('\n;\n');
  const n = countEscDefs(js);
  t('画面の中のスクリプトと画面の部品（shift-app-*.js）の esc の定義がちょうど1つ', n === 1, n + '個');
  /* 数え方の見本（架空の小さい文） */
  t('見本: 包み・別名・写し・短い書き方・矢印を数える',
    countEscDefs('function esc(s){} var esc = X.esc; f.esc2=1; let escText=(t)=>t; o={esc(s){return s}}; p={esc: function(){}}; q={esc: (s)=>s}; window.esc = 1; var { esc } = ShiftEsc; var {a, esc} = Y;') === 9);
  t('見本: 名前を渡すだけ・比べるだけ・呼ぶだけは数えない',
    countEscDefs('var api = { esc: esc }; if (esc === y) {} ShiftEsc.esc(a); x.esc = 1; h(esc(b));') === 0);

  say('\n— 3. 商用の点が前の配信より下がらない —');
  const prev = previousDeploy(html);
  if (prev.html == null) {
    if (process.env.CI || process.env.GITHUB_ACTIONS) t('前の配信の shift-app.html を読める', false, prev.why);
    else say('  ⏸ 省略 未実施: 前の配信の shift-app.html が読めない（' + prev.why + '）。GitHub の上では落とす');
  } else if (prev.html === '') {
    say('  ⏸ 省略 前の配信に shift-app.html が無い（' + prev.from + '）＝比べる相手なし');
  } else {
    const before = score(prev.html);
    const ok = now.total != null && before.total != null && now.total >= before.total - 1e-9;
    const dropped = [];
    for (const it of S.ITEMS) {
      const a = itemOf(before, it.id), b = itemOf(now, it.id);
      if (a && b && a.frac != null && b.frac != null && b.frac < a.frac - 1e-9) dropped.push(it.label);
    }
    say('  前の配信（' + prev.from + '）: ' + before.total + '点 → 今: ' + now.total + '点');
    if (dropped.length) say('  下がった項目: ' + dropped.join('・'));
    t('商用の点（静的）の合計が前の配信より下がらない', ok, { before: before.total, now: now.total });
  }

  say('\n結果: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('試験が動きませんでした'); process.exit(1); });
