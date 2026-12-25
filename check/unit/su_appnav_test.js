/* アプリ切替の浮かぶメニュー（su-appnav.js・su-appnav.css・2026-12-26 本人指示）の試験。架空の window で動かす（外へは通信しない）。
   守ること:
     1. 一覧はメニュー（index.html の #menuDef と su-menu.js）と同じ物を同じ絞り込みで出す（役割なし・確かめ中・管理者・事務所・現場・現場の端末）
     2. 開く先の形（go の2つの形・形の違う go は href・javascript: は捨てる）／今の画面は1枚だけ／名前の差し替え／丸をずらす量
     3. 載せる29画面に1本ずつ・版は1種類・su-report.js より前・載せない画面に無い・載せる画面の CSP は同じサイトの読み取りを許す
        （accounts.html は同じサイトの読み取りを許さないので、印 data-list="menu" つきで載せる）
     4. 部品の決まり（端末に書かない・HTML を文字で入れない・メニューの書く関数を呼ばない・見た目の名前と印刷）
   実行: node check/unit/su_appnav_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 600) : '')); } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const JS = read('su-appnav.js'), CSS = read('su-appnav.css'), INDEX = read('index.html');
const def = JSON.parse(/<script type="application\/json" id="menuDef">([\s\S]*?)<\/script>/.exec(INDEX)[1]);

/* 枠の中（top と self が違う）の形で読む＝純関数だけが出て、画面には触らない */
function loadPart(file, win) {
  const ctx = vm.createContext(Object.assign({ window: win, document: {}, localStorage: { length: 0, key: () => null, getItem: () => null } }));
  vm.runInContext(read(file), ctx);
  return win;
}
const M = loadPart('su-menu.js', {}).SUMenu;
const frameWin = { self: 1, top: 2 };
const A = loadPart('su-appnav.js', frameWin).SUAppNav;
t('枠の中では画面に触らず、純関数だけを出す', !!A && typeof A.pick === 'function' && A._open === undefined);

console.log('\n— 1. メニューと同じ一覧 —');
/* メニュー（index.html の build）の決まりを素直に書いた期待値 */
const GO1 = /^[a-z0-9-]+\.html(\?[a-z0-9=&-]+)?$/, GO2 = /^\.\.\/[a-z0-9-]+\/(?:[a-z0-9-]+\.html)?(?:#\/[a-z0-9\/-]+)?$/;
function menuShows(role, config, apps, absent, field) {
  const v = M.view(def, config, role, apps, absent), out = [];
  for (const s of v.sections) for (const x of s.tiles) {
    if (field && (s.officeOnly || x.officeOnly)) continue;
    out.push([x.href, typeof x.go === 'string' && (GO1.test(x.go) || GO2.test(x.go)) ? x.go : x.href]);
  }
  return out;
}
const flags = {};
def.sections.forEach((s) => s.tiles.forEach((x) => { flags[x.href] = { office: !!(s.officeOnly || x.officeOnly), admin: !!x.adminOnly }; }));
const LOC = { file: 'kari.html', search: '' };
const cfg = { ver: 1, order: {}, hide: { office: ['genogram.html'] }, secs: ['sec-resident', 'sec-staff'],
  add: [{ href: 'https://example.com/kakuu', nm: '架空の足したタイル', sec: 'sec-staff' }, { href: 'supplies.html?tab=x', nm: '架空 事務用', sec: 'sec-help', officeOnly: true }] };
const CASES = [
  ['役割なし（控えもログインも無い）', null, null, null, [], 'office'],
  ['確かめ中（pending）', 'pending', null, null, [], 'office'],
  ['管理者の控え', 'admin', null, null, [], 'office'],
  ['事務所の控え', 'office', null, null, [], 'office'],
  ['現場の控え', 'field', null, null, [], 'office'],
  ['現場の端末・役割なし', null, null, null, [], 'field'],
  ['現場の端末・管理者', 'admin', null, null, [], 'field'],
  ['管理者・並び替えと足したタイル', 'admin', cfg, null, [], 'office'],
  ['事務所・非表示あり', 'office', cfg, null, [], null],
  ['現場の端末・足したタイルの事務所専用', 'admin', cfg, null, [], 'field'],
  ['施設のアプリで絞る', 'admin', null, ['ws', 'master'], [], 'office'],
  ['訪問も通所も無い施設', 'admin', null, null, ['訪問', '通所'], 'office'],
];
for (const [name, role, config, apps, absent, dev] of CASES) {
  const got = A.pick(def, { menu: M, deviceRole: dev, role, config, apps, absent, loc: LOC, fill: null });
  const flat = got.flatMap((s) => s.tiles.map((x) => [x.key, x.to])), want = menuShows(role, config, apps, absent, dev === 'field');
  t(name + ': メニューと同じ並び（' + want.length + '枚）', want.length > 3 && same(flat, want), { got: flat.map((x) => x[0]), want: want.map((x) => x[0]) });
  t(name + ': 空の区分を出さない', got.every((s) => s.tiles.length > 0 && s.title));
  if (dev === 'field' || role === 'field' || role === 'pending') t(name + ': 事務所専用が1枚も無い', flat.every(([k]) => !(flags[k] && flags[k].office)) && !flat.some(([k]) => k === 'supplies.html?tab=x'));
  if (role !== 'admin') t(name + ': 管理者専用が1枚も無い', flat.every(([k]) => !(flags[k] && flags[k].admin)));
}
{
  const got = A.pick(def, { menu: M, deviceRole: null, role: 'office', config: cfg, apps: null, absent: [], loc: LOC, fill: null }).flatMap((s) => s.tiles.map((x) => x.key));
  t('管理者が隠したタイルを出さない・足したタイルを出す', got.indexOf('genogram.html') < 0 && got.indexOf('https://example.com/kakuu') >= 0, got);
}

console.log('\n— 2. 開く先・今の画面・名前・ずらす量 —');
t('go（同じサイト）', A.goOf({ href: 'visit-overview.html', go: 'support-overview.html?view=visit' }, M) === 'support-overview.html?view=visit');
t('go（兄弟のアプリ）', A.goOf({ href: 'https://example.com/a/', go: '../care-log/#/record/daycare' }, M) === '../care-log/#/record/daycare');
t('形の違う go は href', A.goOf({ href: 'help.html', go: 'https://example.com/x' }, M) === 'help.html' && A.goOf({ href: 'help.html', go: 'javascript:alert(1)' }, M) === 'help.html');
t('javascript: などの href は捨てる', ['javascript:alert(1)', ' javascript:alert(1)', 'JaVaScript:alert(1)', 'data:text/html,x', '//example.com/x', 'http://example.com/', '', null].every((h) => A.goOf({ href: h }, M) === ''));
t('https の href は su-menu.js の決まりに合う時だけ', A.goOf({ href: 'https://example.com/x' }, M) === 'https://example.com/x' && A.goOf({ href: 'https://example.com/x' }, null) === '');
{
  const d2 = { sections: [{ id: 's', title: '架空', tiles: [{ href: 'javascript:alert(1)', nm: '架空' }, null, { href: 'help.html', nm: '使い方' }] }] };
  const idM = { view: (d) => d, tileHrefOk: M.tileHrefOk };
  const r = A.pick(d2, { menu: idM, role: null, loc: LOC });
  t('合わないタイルは飛ばして残りを出す', r.length === 1 && r[0].tiles.length === 1 && r[0].tiles[0].to === 'help.html', r);
}
function curs(file, search) {
  return A.pick(def, { menu: M, role: 'admin', deviceRole: null, config: null, apps: null, absent: [], loc: { file, search }, fill: null }).flatMap((s) => s.tiles.filter((x) => x.cur).map((x) => x.to));
}
t('support-overview.html?view=visit は「?view=visit」の1枚だけ', same(curs('support-overview.html', '?view=visit'), ['support-overview.html?view=visit']), curs('support-overview.html', '?view=visit'));
t('?view= の無い全支援俯瞰では「?view=visit」を今の画面にしない', same(curs('support-overview.html', ''), []));
t('入居者マスタの誕生日一覧は値の多い方', same(curs('resident-master.html', '?view=bday&x=1'), ['resident-master.html?view=bday']) && same(curs('resident-master.html', ''), ['resident-master.html']));
t('メニュー（index.html）には今の画面の行が無い', same(curs('index.html', ''), []) && same(curs('', ''), []));
t('ほかのサイト・兄弟のアプリは今の画面にしない', same(curs('haiben-record.html', ''), []));
{
  const F = {}; /* SUFacility.fill の代わり */
  F.fill = (s) => s.replace(/\{\{通所\}\}/g, '見本デイ');
  t('施設情報があればその名前', A.facName('デイ {{通所}}', F.fill) === 'デイ 見本デイ');
  t('無い時・例外の時は一般名', A.facName('デイ {{通所}}', null) === 'デイ 通所介護' && A.facName('{{訪問}}と{{施設}}', () => { throw new Error('x'); }) === '訪問介護と施設' && A.facName(null, null) === '');
}
t('ずらす量: 当たり無しは 0', A.shiftFor(240, 8, () => 0) === 0);
t('ずらす量: 上だけ当たる時はその下', A.shiftFor(240, 8, (n) => (n < 50 ? 2 : 0)) === 56);
t('ずらす量: 空きが無い時は押せる部品を避けた最初の所', A.shiftFor(240, 8, (n) => (n < 30 ? 2 : 1)) === 32);
t('ずらす量: どこも押せる部品なら元の所', A.shiftFor(240, 8, () => 2) === 0);
{ let max = 0; A.shiftFor(100, 8, (n) => { max = Math.max(max, n); return 2; }); t('ずらす量: 上限を超えて探さない', max <= 100, max); }
{
  /* 置く所（seek）: 上限ごとに、すぐそば（外周）にも押せる部品が無い所 → 無ければ外周を見ない所 */
  const no = () => false, top = (n) => (n < 40 ? 2 : 0);
  t('置く所: 外周に当たりが無ければ、ずらす量と同じ', A.seek([240, 480], 8, top, no) === 40 && A.seek([240, 480], 8, () => 0, no) === 0);
  t('置く所: 外周で当たる所は、当たらなくなるまで下げる', A.seek([240, 480], 8, top, (n) => n < 50) === 56);
  t('置く所: 外周まで空いた所が無い時は、外周を見ない所（今より悪くしない）', A.seek([240, 480], 8, top, () => true) === 40);
  t('置く所: 外周のために、遠い方の上限までは探さない', A.seek([240, 480], 8, top, (n) => n < 300) === 40);
  t('置く所: 近い上限が押せる部品だけの時は、遠い上限で外周から', A.seek([240, 480], 8, (n) => (n < 300 ? 2 : 0), (n) => n < 310) === 312);
  t('置く所: 遠い上限でも外周まで空かなければ、外周を見ない所', A.seek([240, 480], 8, (n) => (n < 300 ? 2 : 0), () => true) === 304);
  t('置く所: 外周まで空けると字の上になり、外周を見なければ何も無い所がある時は、字を隠さない', A.seek([240, 480], 8, (n) => (n === 0 ? 1 : n === 104 ? 0 : 2), (n) => n === 104) === 104);
  t('置く所: どこも字の上なら、外周の空いた字の上', A.seek([240, 480], 8, () => 1, (n) => n < 16) === 16);
  t('置く所: どこも押せる部品なら元の所', A.seek([240, 480], 8, () => 2, no) === 0);
  const seenN = {}; A.seek([240, 480], 8, (n) => { seenN[n] = (seenN[n] || 0) + 1; return 2; }, no);
  t('置く所: 同じ所の当たりは1回だけ見る', Object.values(seenN).every((n) => n === 1), seenN);
}

{
  /* index.html（メニューの build と起動時）の決まりと同じ物か。index.html だけが変わった時もここで落ちる */
  const go = /if \(typeof t\.go === 'string' && \((\/\^.*?\$\/)\.test\(t\.go\) \|\| (\/\^.*?\$\/)\.test\(t\.go\)\)\)/.exec(INDEX);
  const mine = [/var GO_SITE = (\/.*\/);/.exec(JS), /var GO_SIB = (\/.*\/);/.exec(JS)].map((x) => x && x[1]);
  t('開く先の2つの形は index.html の本文と同じ', !!go && go[1] === mine[0] && go[2] === mine[1], { index: go && [go[1], go[2]], mine });
  t('試験の期待値の形も index.html の本文と同じ', !!go && go[1] === String(GO1) && go[2] === String(GO2));
  const flat = (s) => s.replace(/\s+/g, '');
  const role = /\brole = (cache \? cache\.role : \([^\n;]*\));/, a = role.exec(INDEX), b = role.exec(JS), inn = /loggedIn = !!\(window\.SUMenu && (SUMenu\.hasLogin\(\))\);/.exec(INDEX);
  t('役割の決め方は index.html の起動時と同じ', !!a && !!b && !!inn && flat(a[1]).replace('loggedIn', 'M.hasLogin()') === flat(b[1]), [a && a[1], b && b[1]]);
}
t('新しいタブが無い表示は navigator.standalone が true の時だけ', A.oneWindow({ standalone: true }) === true && [{ standalone: false }, {}, null, undefined, { standalone: 'true' }, { get standalone() { throw new Error('x'); } }].every((n) => A.oneWindow(n) === false));
t('display-mode を見ない', !/matchMedia|display-mode:/.test(JS));

console.log('\n— 3. 各画面の1行 —');
const PAGES = ('accident-report admission-flow app-access ats care-meeting care-schedule connection-settings daycare-roster equip-log facesheet genogram help hospital-visit ' +
  'kintai-clock kintai menu-settings moushiokuri-viewer patch-calendar payroll perf-report resident-master shadow-check staff-master supplies support-overview training-plan unsent voice-note weight-record').split(' ').map((x) => x + '.html');
const NOT = ['index', 'login', 'enroll', 'visit-overview', 'overview-compare', 'kotowaza-jiten', 'kintai-self'].map((x) => x + '.html');
const SEP = ['work-schedule.html', 'shift-app.html', 'shift-analyzer.html'];   // 別の正本から配る（あっても無くてもよい）
t('載せる画面は29', PAGES.length === 29);
const vers = new Set();
for (const p of PAGES) {
  const s = read(p), m = [...s.matchAll(/<script src="su-appnav\.js\?v=([0-9A-Za-z._-]+)"><\/script>/g)];
  m.forEach((x) => vers.add(x[1]));
  const at = m.length ? m[0].index : -1, rep = s.lastIndexOf('<script src="su-report.js');
  const csp = [...s.matchAll(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/g)].map((x) => x[0]);
  t(p + ': 1本だけ・su-report.js より前・CSP が全部 connect-src に \'self\' を持つ', m.length === 1 && (rep < 0 ? at < s.lastIndexOf('</body>') : at < rep) &&
    csp.length > 0 && csp.every((c) => /connect-src[^;"]*'self'/.test(c)), { n: m.length, at, rep, csp: csp.length });
}
t('版は1種類で、部品の VERSION と同じ', vers.size === 1 && vers.has(A.VERSION), [...vers]);
t('CSS の版も部品と同じ', JS.indexOf("'su-appnav.css?v=" + A.VERSION + "'") > 0);
for (const p of NOT) t(p + ': 載せない', read(p).indexOf('su-appnav') < 0);
{
  /* 使える人の管理: CSP は緩めず（connect-src に 'self' が無いまま）、一覧を読まない印を付けて載せる */
  const s = read('accounts.html'), m = [...s.matchAll(/<script src="su-appnav\.js\?v=([0-9A-Za-z._-]+)" data-list="menu"><\/script>/g)];
  const csp = [...s.matchAll(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/g)].map((x) => x[0]);
  t('accounts.html: 印つきで1本だけ・版は同じ・</body> の直前', m.length === 1 && m[0][1] === A.VERSION && (s.match(/<script src="su-appnav/g) || []).length === 1 && /^\s*<\/body>/.test(s.slice(m[0].index + m[0][0].length)));
  t('accounts.html: CSP は同じサイトの読み取りを許さないまま', csp.length === 2 && csp.some((c) => !/connect-src[^;"]*'self'/.test(c)));
  t('印の付いた画面は accounts.html だけ', PAGES.every((p) => read(p).indexOf('data-list="menu"') < 0));
}
{
  const { execFileSync } = require('child_process');
  let all = null;
  try { all = execFileSync('git', ['-C', ROOT, 'ls-files', '*.html'], { encoding: 'utf8' }).split('\n').filter((f) => f && f.indexOf('/') < 0); } catch (e) { all = null; }
  const rest = (all || []).filter((f) => PAGES.indexOf(f) < 0 && NOT.indexOf(f) < 0 && f !== 'accounts.html' && SEP.indexOf(f) < 0);
  t('新しい画面は、載せるか載せないかをこの表に書く', rest.length === 0, rest);
}

console.log('\n— 4. 部品の決まり —');
for (const w of ['localStorage.setItem', 'sessionStorage', 'innerHTML', 'insertAdjacentHTML', 'document.write', 'console.log', 'bumpFreq', 'bumpToday', 'setBall', 'loadAuth', "createElement('style')"]) t('su-appnav.js に ' + w + ' が無い', JS.indexOf(w) < 0);
{
  /* 役割の確かめ（startSync）は、窓を開いた時の1か所だけ。ログインの部品がもうある画面で、成功・ログインなしの後は呼ばず、失敗した時だけ次に窓を開いた時に（3回まで） */
  const code = JS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s\/\/ .*$/gm, ''), fn = /function askRole\(\) \{[\s\S]*?\n    \}/.exec(code);
  t('SUMenu.startSync を呼ぶのは askRole の1か所だけ・SUAuth がある時だけ・成功とログインなしの後は呼ばない', !!fn && (code.match(/\.startSync\(/g) || []).length === 1 && /\.startSync\(/.test(fn[0]) && /if \(synced \|\| !window\.SUAuth \|\|/.test(fn[0]) && (code.match(/askRole\(\)/g) || []).length === 2 && /synced = true;/.test(fn[0]));
  const op = /function open\(e\) \{[\s\S]*?\n    \}/.exec(code);
  t('もう一度確かめるのは、失敗した後に窓を開いた時だけ・3回まで', !!op && /if \(failed && asked < ASK_MAX\) synced = false;/.test(op[0]) && /\bASK_MAX = 3;/.test(code) && (code.match(/synced = false/g) || []).length === 2 && (code.match(/failed = (?!false)/g) || []).length === 2 && /failed = sync === 'error'/.test(fn[0]));
}
t('su-appnav.js にアプリの表を持たない（index.html と su-menu.js のほかの画面の名前が無い）', !/['"][a-z0-9-]+\.html/.test(JS.replace(/'index\.html'/g, '')));
{
  /* 規則を1つずつ読む（@media・@supports は中へ入る・@keyframes は飛ばす） */
  const src = CSS.replace(/\/\*[\s\S]*?\*\//g, ''), rules = [];
  (function walk(s, ats) {
    let i = 0;
    while (i < s.length) {
      const o = s.indexOf('{', i);
      if (o < 0) break;
      let d = 1, e = o + 1;
      for (; e < s.length && d; e++) { if (s[e] === '{') d++; else if (s[e] === '}') d--; }
      const head = s.slice(i, o).trim(), inner = s.slice(o + 1, e - 1);
      if (/^@(media|supports)/.test(head)) walk(inner, ats.concat(head));
      else if (!/^@keyframes su-apn-/.test(head)) rules.push({ sel: head, ats, inner });
      i = e;
    }
  })(src, []);
  t('規則を読めた', rules.length > 25, rules.length);
  const bad = rules.filter((r) => !r.sel.split(',').every((x) => /^(dialog)?\.su-apn(?![a-z0-9_])/.test(x.trim())));
  t('名前は全部 .su-apn か dialog.su-apn-panel で始まる', bad.length === 0, bad.map((r) => r.sel));
  const out = rules.filter((r) => !r.ats.some((a) => /^@media (screen|print)$/.test(a)));
  t('@media screen と print の外は [hidden] の1行だけ', out.length === 1 && out[0].sel === '.su-apn[hidden]', out.map((r) => r.sel));
  const pr = rules.filter((r) => r.ats.indexOf('@media print') >= 0);
  t('印刷では丸も窓も消す', pr.length === 1 && /\.su-apn,\s*\.su-apn-panel/.test(pr[0].sel) && /display:\s*none\s*!important/.test(pr[0].inner));
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
