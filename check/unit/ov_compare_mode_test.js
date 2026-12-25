/* 訪問／全支援 左右比較を全支援 週間俯瞰の「左右比較」（support-overview.html?view=compare）へ統合した形の試験（本人指示 2026-12-06）
   1. 前の URL（overview-compare.html）は転送だけのページで、何も渡さず「左右比較」へ replace で移る
   2. 全支援俯瞰の頭の1行は、最上位の窓で ?view=compare の時だけ印（data-ov-mode="compare"）と題を変える。枠（iframe）の中では受けない（入れ子にしない）
   3. 本文は3つの盤面の部品を template に持ち、印に合う1つだけを置く。比較の部品は統合の前の左右比較の本文と一字一句同じ
   4. 見た目: 比較の盤面では全支援・訪問の見た目（ovCss）を外し、比較の見た目（ovCmpCss・統合の前の左右比較の指定と一字一句同じ）を効かせる。ほかの盤面では比較の見た目は効かない
   5. 処理: 全支援の処理（起動・読み上げの見張り・リンクキット）は印の無い全支援の盤面だけで動き、比較の処理（overview-compare.js）は比較の盤面だけで動く。
      訪問の処理（visit-overview.js）は比較の盤面では動かない
   6. 見出しの「⇄ 比較」は転送のページを通さず ?view=compare へ。比較の盤面の左右の枠は今までどおり「訪問だけ」と全支援を開く
   7. 初回の案内・速さの記録・不具合の報告は、比較の盤面を前の左右比較の名前で扱う
   架空のデータも通信も使わない（ファイルの文字と、小さな偽の document だけ）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

const SO = read('support-overview.html');
const OC = read('overview-compare.html');
const GO = read('overview-compare-go.js');
const CJS = read('overview-compare.js');
const GI = read('.gitignore');

console.log('\n— 1. 前の URL は転送だけ —');
{
  t('overview-compare.html は overview-compare-go.js だけを読み、直書きのスクリプトを持たない',
    /<script src="overview-compare-go\.js\?v=[^"]+"><\/script>/.test(OC) && !/<script>/.test(OC) && (OC.match(/<script\b/g) || []).length === 1);
  t('自動で移らない時のために「左右比較」へのリンクがある', /<a id="ovGo" href="support-overview\.html\?view=compare">/.test(OC));
  t('転送のページは盤面・枠・業務の処理を持たない', OC.indexOf('id="board"') < 0 && OC.indexOf('<iframe') < 0 && OC.indexOf('ocmp_') < 0);
  const go = (hash) => { let to = null, n = 0; vm.runInNewContext(GO, { location: { hash: hash, replace(u) { to = u; n++; } }, String }); return { to, n }; };
  t('「左右比較」へ replace で1回だけ移る', go('').to === 'support-overview.html?view=compare' && go('').n === 1);
  t('#以降は何も渡さない', ['#t=630', '#x=<b>', '#t=6&evil=1'].every((h) => go(h).to === 'support-overview.html?view=compare'));
  t('location が例外を出しても外に出さない', (() => { try { vm.runInNewContext(GO, { location: { replace() { throw new Error('x'); } }, String }); return true; } catch (e) { return false; } })());
  t('公開の許可に overview-compare.js と overview-compare-go.js と overview-compare.html がある',
    /^!\/overview-compare\.js$/m.test(GI) && /^!\/overview-compare-go\.js$/m.test(GI) && /^!\/overview-compare\.html$/m.test(GI));
}

console.log('\n— 2. 頭の1行（最上位の窓で ?view=compare の時だけ） —');
const HEAD = (SO.match(/<script>(\/\* 「訪問だけ」[\s\S]*?)<\/script>/) || [])[1] || '';
t('頭の1行が全支援・訪問の見た目より前にある', HEAD !== '' && SO.indexOf(HEAD) < SO.indexOf('<style id="ovCss">'));
function head(search, isTop) {
  const attrs = {};
  const doc = { title: '全支援 週間俯瞰', documentElement: { setAttribute(k, v) { attrs[k] = v; } } };
  const win = {};
  win.self = win; win.top = isTop ? win : {};
  const ctx = { document: doc, location: { search: search }, URLSearchParams, window: win, localStorage: { setItem() { throw new Error('端末に残した'); } } };
  vm.runInNewContext(HEAD, ctx);
  return { mode: attrs['data-ov-mode'] || null, title: doc.title };
}
{
  const c = head('?view=compare', true);
  t('?view=compare（最上位の窓）で印 compare・題は「訪問／全支援 左右比較」', c.mode === 'compare' && c.title === '訪問／全支援 左右比較', c);
  const f = head('?view=compare', false);
  t('枠の中では ?view=compare を受けない（全支援の盤面・入れ子にしない）', f.mode === null && f.title === '全支援 週間俯瞰', f);
  t('top を読めない時（ほかのサイトの枠の中）も受けない', (() => {
    const attrs = {}; const doc = { title: 'x', documentElement: { setAttribute(k, v) { attrs[k] = v; } } };
    const win = {}; win.self = win; Object.defineProperty(win, 'top', { get() { throw new Error('cross'); } });
    vm.runInNewContext(HEAD, { document: doc, location: { search: '?view=compare' }, URLSearchParams, window: win });
    return !attrs['data-ov-mode'];
  })());
  t('?view=visit は今までどおり訪問（枠の中でも）', head('?view=visit', false).mode === 'visit' && head('?view=visit', true).mode === 'visit');
  for (const q of ['?view=COMPARE', '?view=compare2', '?x=compare', '?view=<b>']) {
    const r = head(q, true);
    t('「' + q + '」では何もしない', r.mode === null && r.title === '全支援 週間俯瞰', r);
  }
}

console.log('\n— 3. 盤面の部品（3つの template から1つだけ置く） —');
const OLD = (() => { try { return require('child_process').execSync('git show origin/main~0:overview-compare.html', { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch (e) { return ''; } })();
const tpl = (id) => { const m = new RegExp('<template id="' + id + '">\\n([\\s\\S]*?)\\n</template>').exec(SO); return m ? m[1] : null; };
const TC = tpl('ovTplCompare'), TS = tpl('ovTplSupport'), TV = tpl('ovTplVisit');
t('3つの template がある', !!TC && !!TS && !!TV);
t('比較の部品に左右の枠・連動・タブがある', /id="fVisit"[^>]*src="support-overview\.html\?view=visit"/.test(TC) && /id="fSupport"[^>]*src="support-overview\.html"/.test(TC)
  && TC.indexOf('id="syncOn"') >= 0 && TC.indexOf('id="cmpTabs"') >= 0);
t('比較の部品は盤面（board）を持たない（集計を描かない）', TC.indexOf('id="board"') < 0 && TC.indexOf('id="boardWrap"') < 0);
{
  const CH = (SO.match(/<script>(\(function \(\) \{ var m = document\.documentElement\.getAttribute\('data-ov-mode'\);[^\n]*)<\/script>/) || [])[1] || '';
  const pick = (mode) => { let got = null; const doc = { documentElement: { getAttribute: () => mode }, getElementById: (id) => { got = id; return { content: { cloneNode: () => ({}) } }; }, body: { appendChild() {} } }; vm.runInNewContext(CH, { document: doc }); return got; };
  t('置く盤面: compare→比較・visit→訪問・無い/ほか→全支援', pick('compare') === 'ovTplCompare' && pick('visit') === 'ovTplVisit' && pick(null) === 'ovTplSupport' && pick('x') === 'ovTplSupport');
}
if (OLD && /<iframe id="fVisit"/.test(OLD)) {
  const body = OLD.slice(OLD.indexOf('<body>\n') + 7, OLD.indexOf('<!-- 画面が黙って壊れないようにする')).replace(/^\n+|\n+$/g, '');
  t('比較の部品は統合の前の左右比較の本文と一字一句同じ（main と比べる）', TC === body);
  const css = OLD.slice(OLD.indexOf('<style>\n') + 8, OLD.indexOf('</style>'));
  t('比較の見た目は統合の前の左右比較の指定と一字一句同じ（main と比べる）', SO.indexOf('<style id="ovCmpCss" media="not all">\n' + css + '</style>') >= 0);
  const old = OLD.match(/<script>\n'use strict';\n[\s\S]*?<\/script>/g) || [];
  const now = require('./ov-view').ovView(ROOT, 'compare').match(/<script>\n'use strict';\n[\s\S]*?<\/script>/g) || [];
  t('比較の処理は、盤面の印の確かめの1行を除けば統合の前の2つの処理と一字一句同じ（main と比べる）', old.length === 2 && old.every((s) => now.indexOf(s) >= 0));
} else {
  console.log('  （main がすでに統合済みのため、統合の前との一字一句の比べは飛ばす）');
}

console.log('\n— 4. 見た目の切り替え —');
{
  const SW = (SO.match(/<script>(\(function \(\) \{ if \(document\.documentElement\.getAttribute\('data-ov-mode'\) !== 'compare'\) return; document\.getElementById\('ovCss'\)[^\n]*)<\/script>/) || [])[1] || '';
  t('見た目を切り替える1行が、比較の見た目の直後にある', SW !== '' && SO.indexOf(SW) > SO.indexOf('<style id="ovCmpCss" media="not all">'));
  const run = (mode) => { const el = { ovCss: { media: '' }, ovCmpCss: { media: 'not all' } }; vm.runInNewContext(SW, { document: { documentElement: { getAttribute: () => mode }, getElementById: (id) => el[id] } }); return el; };
  const c = run('compare');
  t('比較の盤面: 全支援・訪問の見た目を外し、比較の見た目を効かせる', c.ovCss.media === 'not all' && c.ovCmpCss.media === 'all');
  for (const m of [null, 'visit']) { const r = run(m); t((m || '全支援') + 'の盤面: 見た目は今のまま・比較の見た目は効かない', r.ovCss.media === '' && r.ovCmpCss.media === 'not all'); }
  t('全支援・訪問の見た目の塊は1つ（id="ovCss"）で、ほかに <style> を持たない', (SO.match(/<style\b/g) || []).length === 2);
}

console.log('\n— 5. 処理がどの盤面で動くか —');
{
  t('全支援の起動は印の無い全支援の盤面だけ', /\nif \(!document\.documentElement\.hasAttribute\('data-ov-mode'\)\) init\(\);/.test(SO));
  t('全支援の読み上げの見張り・リンクキットも印の無い時だけ', (SO.match(/\n  if \(document\.documentElement\.hasAttribute\('data-ov-mode'\)\) return;/g) || []).length === 2);
  t('「訪問でなければ全支援」の分かれ道が残っていない', !/getAttribute\('data-ov-mode'\) !== 'visit'\) init\(\)/.test(SO) && !/\n  if \(document\.documentElement\.getAttribute\('data-ov-mode'\) === 'visit'\) return;/.test(SO));
  const VJS = read('visit-overview.js');
  t('訪問の処理は visit の時だけ（比較の盤面では動かない）', /\nif \(document\.documentElement\.getAttribute\('data-ov-mode'\) !== 'visit'\) return;\n/.test(VJS));
  t('overview-compare.js の3つの処理（接続先の帯を出さない・左右の連動・タブ）は、それぞれ頭で compare の時だけ動く', (CJS.match(/\n\(function \(\) \{\n  if \(document\.documentElement\.getAttribute\('data-ov-mode'\) !== 'compare'\) return;/g) || []).length === 3
    && (CJS.match(/\n\(function \(\) \{\n/g) || []).length === 3);
  t('比較の盤面では「接続先が入っていません」の帯を外に出さない（統合の前は部品を読んでいなかった）', (() => {
    let q = 0; const win = { SUCfgHint: { quiet() { q++; } } };
    try { vm.runInNewContext(CJS, { document: { documentElement: { getAttribute: () => 'compare' }, getElementById: () => null }, window: win, localStorage: { getItem: () => null, setItem() {} } }); } catch (e) { /* 偽の部品が無いので途中で止まる */ }
    return q === 1;
  })());
  const runC = (mode) => {
    let touched = 0;
    const doc = { documentElement: { getAttribute: () => mode }, getElementById() { touched++; return null; } };
    try { vm.runInNewContext(CJS, { document: doc, window: {}, localStorage: { getItem() { touched++; return null; }, setItem() { touched++; } } }); } catch (e) { if (mode !== 'compare') throw e; }   // 比較の盤面では偽の部品が無いので途中で止まってよい（動き出したかだけを見る）
    return touched;
  };
  t('全支援・訪問の盤面では overview-compare.js は何も読まない・残さない', runC(null) === 0 && runC('visit') === 0);
  t('比較の盤面では overview-compare.js が動く', runC('compare') > 0);
  t('overview-compare.js は訪問の処理の後・初回の案内の前に読む（統合の前と同じ順）',
    SO.indexOf('<script src="visit-overview.js') < SO.indexOf('<script src="overview-compare.js') && SO.indexOf('<script src="overview-compare.js') < SO.indexOf('<script src="su-intro.js'));
}

console.log('\n— 6. 行き先 —');
{
  t('見出しの「⇄ 比較」は2つの盤面とも ?view=compare へ（転送のページを通さない）',
    (SO.match(/<a class="hdr-btn ovcmp" href="support-overview\.html\?view=compare"/g) || []).length === 2 && SO.indexOf('href="overview-compare.html"') < 0);
  t('比較の盤面の「訪問だけ」「全支援だけ」は今までどおり', /href="support-overview\.html\?view=visit" aria-label="訪問 週間俯瞰を単独で開く"/.test(TC) && /href="support-overview\.html" aria-label="全支援 週間俯瞰を単独で開く"/.test(TC));
  t('比較の盤面の「使い方」は左右比較の節へ', TC.indexOf('href="help.html?sec=overview-compare"') >= 0);
}

console.log('\n— 7. 初回の案内・速さの記録・不具合の報告の名前 —');
{
  const ctxOf = (p, mode) => ({ location: { pathname: p }, document: { documentElement: { getAttribute: (k) => (k === 'data-ov-mode' ? mode : null) } } });
  const PERF = read('su-perf.js');
  const m = /\n  function appName\(\) \{[\s\S]*?\n  \}\n/.exec(PERF);
  const appName = (p, mode) => vm.runInNewContext(m[0] + '\nappName();', ctxOf(p, mode));
  t('速さの記録：比較の盤面は overview-compare.html', appName('/care-tools/support-overview.html', 'compare') === 'overview-compare.html');
  t('速さの記録：ほかの画面は印があっても変えない', appName('/care-tools/care-schedule.html', 'compare') === 'care-schedule.html');
  const REP = read('su-report.js');
  t('不具合の報告：比較の盤面は overview-compare.html の名前', /if \(FILE === 'support-overview\.html' && document\.documentElement\.getAttribute\('data-ov-mode'\) === 'compare'\) FILE = 'overview-compare\.html';/.test(REP));
  const INTRO = read('su-intro.js');
  t('初回の案内：比較の盤面は左右比較の文と閉じた印', /if \(ID === 'support-overview' && document\.documentElement\.getAttribute\('data-ov-mode'\) === 'compare'\) ID = 'overview-compare';/.test(INTRO));
  t('報告の画面名は頭で決めた題（比較は「訪問／全支援 左右比較」）', /document\.title = '訪問／全支援 左右比較'/.test(SO) && !/su-report\.js[^>]*data-tool/.test(SO));
}

console.log('\n— 結果 — 合格 ' + pass + '・不合格 ' + fail);
process.exit(fail ? 1 : 0);
