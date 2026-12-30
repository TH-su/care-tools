/* 訪問 週間俯瞰を全支援 週間俯瞰の「訪問だけ」（support-overview.html?view=visit）へ統合した形の試験（本人指示 2026-12-05）
   1. 前の URL（visit-overview.html）は転送だけのページで、#t=（時刻の位置）を数字の時だけ渡して「訪問だけ」へ replace で移る
   2. 全支援俯瞰の頭の1行は ?view=visit の時だけ印（data-ov-mode="visit"）と題を変え、ほかの値・無い時は何もしない（端末に残さない）
   3. 本文は2つの盤面の部品を template に持ち、印に合う方だけを置く。部品の id はそれぞれの template の中で1回ずつ
   4. 全支援の処理は訪問の盤面では動かず、訪問の処理（visit-overview.js）は全支援の盤面では動かない
   5. 見出しの「訪問｜全支援」の切り替えは両方の盤面で同じ行き先（転送のページを通さない）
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
const VO = read('visit-overview.html');
const GO = read('visit-overview-go.js');
const VJS = read('visit-overview.js');
const GI = read('.gitignore');

console.log('\n— 1. 前の URL は転送だけ —');
{
  t('visit-overview.html は visit-overview-go.js だけを読み、直書きのスクリプトを持たない',
    /<script src="visit-overview-go\.js\?v=[^"]+"><\/script>/.test(VO) && !/<script>/.test(VO) && (VO.match(/<script\b/g) || []).length === 1);
  t('自動で移らない時のために「訪問だけ」へのリンクがある', /<a id="ovGo" href="support-overview\.html\?view=visit">/.test(VO));
  t('転送のページは氏名も業務の処理も持たない（盤面の部品が無い）', VO.indexOf('id="board"') < 0 && VO.indexOf('care_schedule_v2') < 0);
  const go = (hash) => {
    let to = null;
    const ctx = { location: { hash: hash, replace(u) { to = u; } }, String };
    vm.runInNewContext(GO, ctx);
    return to;
  };
  t('#t= が無い時は「訪問だけ」へ', go('') === 'support-overview.html?view=visit');
  t('#t=数字 は渡す（行き来しても同じ時刻）', go('#t=630') === 'support-overview.html?view=visit#t=630');
  t('数字でない・長すぎる・ほかの値は渡さない', go('#t=abc') === 'support-overview.html?view=visit' && go('#t=12345') === 'support-overview.html?view=visit'
    && go('#x=<b>') === 'support-overview.html?view=visit' && go('#t=6&evil=1') === 'support-overview.html?view=visit');
  t('location が例外を出しても外に出さない', (() => { try { vm.runInNewContext(GO, { location: { get hash() { throw new Error('x'); } }, String }); return true; } catch (e) { return false; } })());
  t('公開の許可に visit-overview.js と visit-overview-go.js がある', /^!\/visit-overview\.js$/m.test(GI) && /^!\/visit-overview-go\.js$/m.test(GI) && /^!\/visit-overview\.html$/m.test(GI));
}

console.log('\n— 2. 頭の1行（?view=visit の時だけ） —');
const HEAD = (SO.match(/<script>(\/\* 「訪問だけ」[\s\S]*?)<\/script>/) || [])[1] || '';
t('頭の1行が <title> の直後にある（盤面を描く前・CSS より前に印が付く）', HEAD !== '' && SO.indexOf('<title>全支援 週間俯瞰</title>\n<script>/* 「訪問だけ」') >= 0 && SO.indexOf(HEAD) < SO.indexOf('<style id="ovCss">'));   // 見た目の塊は 2026-12-06 に左右比較を取り込んだ時に id を付けた
function head(search) {
  const attrs = {};
  const doc = { title: '全支援 週間俯瞰', documentElement: { setAttribute(k, v) { attrs[k] = v; } } };
  const ctx = { document: doc, location: { search: search }, URLSearchParams, localStorage: { setItem() { throw new Error('端末に残した'); } } };
  vm.runInNewContext(HEAD, ctx);
  return { mode: attrs['data-ov-mode'] || null, title: doc.title };
}
{
  const v = head('?view=visit');
  t('?view=visit で印 visit・題は「訪問 週間俯瞰」', v.mode === 'visit' && v.title === '訪問 週間俯瞰', v);
  for (const q of ['', '?view=support', '?view=VISIT', '?view=visit2', '?x=visit', '?view=<b>']) {
    const r = head(q);
    t('「' + q + '」では何もしない（全支援の盤面・題もそのまま）', r.mode === null && r.title === '全支援 週間俯瞰', r);
  }
  t('?view=visit&view=support のように重ねても最初の値だけ（visit）', head('?view=visit&view=support').mode === 'visit');
  t('頭の1行は端末に何も残さない（localStorage を呼ばない）', !/localStorage/.test(HEAD));
}

console.log('\n— 3. 2つの盤面の部品 —');
const tpl = (id) => { const m = SO.match(new RegExp('<template id="' + id + '">([\\s\\S]*?)</template>')); return m ? m[1] : ''; };
const TS = tpl('ovTplSupport'), TV = tpl('ovTplVisit');
{
  t('template が2つある', TS !== '' && TV !== '');
  const outside = SO.replace(/<template id="ovTpl\w+">[\s\S]*?<\/template>/g, '');
  const ids = ['boardWrap', 'board', 'bHeads', 'bCanvas', 'btnPrint', 'btnRefresh', 'btnRefresh2', 'segFac', 'segExt', 'syncState', 'srcState', 'hdrSub', 'printTitleTx', 'emptyMsg', 'emptyCsLink', 'toast', 'copyBand', 'ovZoom'];
  for (const id of ids) {
    const n = (s) => (s.match(new RegExp('id="' + id + '"', 'g')) || []).length;
    t('id「' + id + '」はそれぞれの template に1回ずつで、外には無い', n(TS) === 1 && n(TV) === 1 && n(outside) === 0, [n(TS), n(TV), n(outside)]);
  }
  t('重ね週数は全支援の盤面だけ', TS.indexOf('id="nWeeks"') >= 0 && TV.indexOf('id="nWeeks"') < 0);
  t('訪問の盤面の見出しは「訪問 週間俯瞰」・使い方は訪問の節・訪問が今の画面', /<span class="hdr-title">訪問 週間俯瞰<\/span>/.test(TV)
    && /href="help\.html\?sec=visit-overview"/.test(TV) && /<a class="ovsw-btn is-visit" href="support-overview\.html\?view=visit" aria-current="page">訪問<\/a>/.test(TV));
  t('全支援の盤面の見出しは「全支援 週間俯瞰」・使い方は全支援の節・全支援が今の画面', /<span class="hdr-title">全支援 週間俯瞰<\/span>/.test(TS)
    && /href="help\.html\?sec=support-overview"/.test(TS) && /<a class="ovsw-btn is-support" href="support-overview\.html" aria-current="page">全支援<\/a>/.test(TS));
  t('切り替えは両方の盤面で同じ行き先（転送のページ visit-overview.html を通さない）',
    TS.indexOf('href="support-overview.html?view=visit">訪問</a>') >= 0 && TV.indexOf('<a class="ovsw-btn is-support" href="support-overview.html">全支援</a>') >= 0
    && SO.indexOf('href="visit-overview.html"') < 0);
  // 置く1行：印に合う template の中身を body に足す
  const PLACE = (SO.match(/<script>(\(function \(\) \{ var m = document\.documentElement\.getAttribute\('data-ov-mode'\); var t = document\.getElementById\([\s\S]*?)<\/script>/) || [])[1] || '';   // 2026-12-06 から比較の盤面を含む3つから選ぶ（ov_compare_mode_test）
  t('置く1行は2つの template の直後にある', PLACE !== '' && SO.indexOf(PLACE) > SO.indexOf('<template id="ovTplVisit">'));
  const place = (mode) => {
    const added = [];
    const doc = {
      documentElement: { getAttribute(k) { return k === 'data-ov-mode' ? mode : null; } },
      getElementById(id) { return { content: { cloneNode() { return { from: id }; } } }; },
      body: { appendChild(c) { added.push(c.from); } },
    };
    vm.runInNewContext(PLACE, { document: doc });
    return added;
  };
  t('印 visit の時は訪問の部品だけを置く', JSON.stringify(place('visit')) === '["ovTplVisit"]');
  t('印が無い時は全支援の部品だけを置く', JSON.stringify(place(null)) === '["ovTplSupport"]');
  t('知らない印でも全支援の部品を置く', JSON.stringify(place('support')) === '["ovTplSupport"]');
}

console.log('\n— 4. それぞれの処理はもう片方の盤面で動かない —');
{
  t('全支援の起動（init）は訪問の盤面では呼ばない（印の無い全支援の盤面だけ・2026-12-06 に比較の盤面を足して印の有無で分けた）', /\nif \(!document\.documentElement\.hasAttribute\('data-ov-mode'\)\) init\(\);/.test(SO) && !/\ninit\(\);\n/.test(SO));
  t('全支援のリンクキットは訪問の盤面では最初に戻る', /var ROLE = 'support';/.test(SO) && /if \(document\.documentElement\.hasAttribute\('data-ov-mode'\)\) return;[^\n]*\n  var ROLE = 'support';/.test(SO));
  t('訪問の処理は全支援の処理の後に読む', SO.indexOf('<script src="visit-overview.js?v=') > SO.lastIndexOf("var ROLE = 'support';"));
  // 全支援の盤面で visit-overview.js を動かしても、何も読まない・置かない・例外を出さない
  const touched = [];
  const doc = new Proxy({ documentElement: { getAttribute() { return null; } } }, {
    get(o, k) { if (k in o) return o[k]; touched.push(String(k)); return () => null; },
  });
  let err = null;
  try { vm.runInNewContext(VJS, { document: doc, window: {}, localStorage: { getItem(k) { touched.push('ls:' + k); return null; } }, setInterval() { touched.push('setInterval'); } }); } catch (e) { err = e; }
  t('全支援の盤面では visit-overview.js は何もしない（document・端末の控え・時計に触れない）', !err && touched.length === 0, err ? String(err) : touched);
  t('visit-overview.js の1本目は関数の中（全支援の処理と名前がぶつからない）・厳格モードのまま',
    /^\/\*[\s\S]*?\*\/\n\(function \(\) \{\n'use strict';\nif \(document\.documentElement\.getAttribute\('data-ov-mode'\) !== 'visit'\) return;\n/.test(VJS));
  t('訪問の盤面では window.toast を訪問の toast に置き直す（su-errors.js の知らせ・統合の前と同じ）', /return;\n\/\*[^\n]*\*\/\nwindow\.toast = toast;\n/.test(VJS) && /\nfunction toast\(msg, isNg\) \{/.test(VJS));
  t('visit-overview.js のリンクキットは役割 visit のまま（左右比較の連動）', /if \(document\.documentElement\.getAttribute\('data-ov-mode'\) !== 'visit'\) return;\n  var ROLE = 'visit';/.test(VJS));
  t('訪問の端末の控えの名前は統合の前のまま（vov_view＝施設／外部・care_schedule_v2 は読むだけ）', /const VIEW_KEY = 'vov_view';/.test(VJS) && /const LS_KEY  = 'care_schedule_v2';/.test(VJS));
  t('報告の画面名は頭で決めた題を使う（data-tool を書かない）', /<script defer src="su-report\.js\?v=[^"]+"><\/script>/.test(SO) && !/su-report\.js[^>]*data-tool/.test(SO));
}

console.log('\n— 5. 左右比較とメニュー —');
{
  const OC = require('./ov-view').ovView(ROOT, 'compare');   // 左右比較は 2026-12-06 に全支援俯瞰の「左右比較」へ統合した。比較の盤面を組み直して読む
  t('左右比較は転送のページを通さず「訪問だけ」を開く', OC.indexOf('visit-overview.html') < 0 && OC.indexOf('src="support-overview.html?view=visit"') >= 0);
  const IDX = read('index.html');
  t('メニューのボタンは前の URL のまま（ブックマークと同じ・転送で「訪問だけ」へ移る）', /"href": "visit-overview\.html"/.test(IDX));
}

console.log('\n— 6. 速さの記録と不具合の報告の画面名（2026-12-06） —');
{
  const ctxOf = (path, mode) => ({ location: { pathname: path }, document: { documentElement: { getAttribute: (k) => (k === 'data-ov-mode' ? mode : null) } } });
  const PERF = read('su-perf.js');
  const m = /\n  function appName\(\) \{[\s\S]*?\n  \}\n/.exec(PERF);
  t('su-perf.js の画面名の関数が見つかる', !!m);
  const appName = (path, mode) => vm.runInNewContext(m[0] + '\nappName();', ctxOf(path, mode));
  t('速さの記録：訪問の盤面は visit-overview.html', appName('/care-tools/support-overview.html', 'visit') === 'visit-overview.html');
  t('速さの記録：全支援の盤面は support-overview.html のまま', appName('/care-tools/support-overview.html', null) === 'support-overview.html');
  t('速さの記録：ほかの画面は印があっても変えない', appName('/care-tools/care-schedule.html', 'visit') === 'care-schedule.html');
  const REP = read('su-report.js');
  const r = /\n  var FILE = [^\n]*\n  \/\*[^\n]*\*\/\n  try \{[^\n]*\n/.exec(REP);
  t('su-report.js の画面名の行が見つかる', !!r);
  const file = (path, mode) => vm.runInNewContext(r[0] + '\nFILE;', ctxOf(path, mode));
  t('不具合の報告：訪問の盤面は visit-overview.html（自動報告の間引きも分かれる）', file('/care-tools/support-overview.html', 'visit') === 'visit-overview.html');
  t('不具合の報告：全支援の盤面は support-overview.html のまま', file('/care-tools/support-overview.html', null) === 'support-overview.html');
  t('不具合の報告：ほかの画面は印があっても変えない', file('/care-tools/index.html', 'visit') === 'index.html');
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
